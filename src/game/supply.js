'use strict';
// Supply vehicles: cargo, resupply, HQ refill, vehicle-to-vehicle transfer
// V15: the cargo is ONE universal supply pool (sv.sup points) — see cargoWeight / supplyCost below and config.js
// Update 10: resupply is no longer instant. A supply vehicle runs up to SUPPLY_SLOTS.units (6) troop jobs and
// SUPPLY_SLOTS.vehicles (1) vehicle job at a time; each job hands its planned quantities over progressively,
// reserving them in the truck's stock so two jobs can never promise the same crate. A recipient counts as fully
// supplied only when every category it uses is actually at its maximum (fixes the false "FULLY STOCKED" report).
defineGameMethods({
    // ========================================================================
    // UPDATE 5: SUPPLY VEHICLE LOGISTICS
    // ========================================================================
    // V15: UNIVERSAL SUPPLY — a supply vehicle (ammunition car, Station Manager) holds ONE pool of supply points (`sv.sup`,
    // capacity `sv.cargoCapacity`); handing over one unit of type t costs AMMO_DEFS[t].supply points. `sv.supRes` = points
    // promised to running hand-overs (never promised twice).
    cargoWeight(sv) { return Math.max(0, +(sv && sv.sup) || 0); },
    supplyAvail(sv) { return Math.max(0, (+(sv && sv.sup) || 0) - (+(sv && sv.supRes) || 0)); },
    supplyCost(t) { return (AMMO_DEFS[t] && AMMO_DEFS[t].supply) || 1; },
    fmtSupply(n) { return Math.floor(n).toLocaleString('en-US'); },

    fillSupplyPlan(sv) { sv.sup = sv.cargoCapacity || 0; },

    // ---- what a recipient still needs, per supply type (ammo rounds to max, rations to 100% food, fuel to full) ----
    // Ammunition is counted as the TOTAL carried (reserve + loaded magazine), so reloading never changes the need.
    supplyNeeds(target, passive = false, out = {}) {
        if (target.ammoMax) {
            for (const t of Object.keys(target.ammoMax)) {
                if (t === 'bombs' && target.type === 'bomber') continue;   // V13: Bombers are rearmed only at an Airbase
                if (AMMO_DEFS[t] && AMMO_DEFS[t].noSupply) continue;        // V15: bombs / 30mm / Hydra stay Airbase-only
                if (passive && target.ammo[t] > target.ammoMax[t] * 0.85) continue;
                const need = Math.floor(target.ammoMax[t] - target.ammo[t]);
                if (need > 0) out[t] = (out[t] || 0) + need;
            }
        }
        if (target.food !== undefined && target.food <= 100 - RATION_FOOD * (passive ? 1 : 0.5)) {
            const rations = Math.max(1, Math.round((100 - target.food) / RATION_FOOD));
            out.food = (out.food || 0) + rations;
        }
        if (target.fuelMax && target.fuel < target.fuelMax * (passive ? 0.85 : 1)) {
            const need = Math.floor(target.fuelMax - target.fuel);
            if (need > 0) out.fuel = (out.fuel || 0) + need;
        }
        if (target.passengers) target.passengers.forEach(p => this.supplyNeeds(p, passive, out));
        return out;
    },

    // True only when every category the recipient (and its passengers) uses is at maximum
    isFullySupplied(target) {
        return Object.keys(this.supplyNeeds(target, false)).length === 0;
    },

    // Immediate hand-over of up to `plan` quantities (used by the progressive jobs and for the truck's own seats).
    // Only ammunition types the receiver actually uses are transferred; nothing exceeds the receiver's capacity.
    resupplyEntity(sv, target, summary, passive = false, plan = null) {
        const give = (t, n) => {
            if (n <= 0) return 0;
            const c = this.supplyCost(t);   // V15: paid from the universal supply pool
            let q = Math.min(n, Math.floor(((sv.sup || 0) + 1e-6) / c));
            if (plan) q = Math.min(q, Math.max(0, Math.floor(plan[t] || 0)));
            if (q <= 0) return 0;
            sv.sup = Math.max(0, (sv.sup || 0) - q * c);
            if (plan) plan[t] -= q;
            summary[t] = (summary[t] || 0) + q;
            return q;
        };
        let total = 0;
        if (target.ammoMax) {
            for (const t of Object.keys(target.ammoMax)) {
                if (t === 'bombs' && target.type === 'bomber') continue;   // V13: no bombs from supply vehicles / the HQ
                if (AMMO_DEFS[t] && AMMO_DEFS[t].noSupply) continue;        // V15: Airbase-only munitions
                if (passive && target.ammo[t] > target.ammoMax[t] * 0.85) continue;
                const need = Math.floor(target.ammoMax[t] - target.ammo[t]);
                const q = give(t, need);
                if (q > 0) { target.ammo[t] += q; total += q; target._ammoWarned = false; }
            }
        }
        if (target.food !== undefined && target.food <= 100 - RATION_FOOD * (passive ? 1 : 0.5)) {
            const rations = Math.max(1, Math.round((100 - target.food) / RATION_FOOD));
            const q = give('food', rations);
            if (q > 0) {
                target.food = Math.min(100, target.food + q * RATION_FOOD);
                target.starveTimer = 0;
                target._hungryWarned = false;
                total += q;
            }
        }
        if (target.fuelMax && target.fuel < target.fuelMax * (passive ? 0.85 : 1)) {
            const q = give('fuel', Math.floor(target.fuelMax - target.fuel));
            if (q > 0) { target.fuel = Math.min(target.fuelMax, target.fuel + q); target._emptyWarned = false; total += q; }
        }
        if (target.passengers) target.passengers.forEach(p => { total += this.resupplyEntity(sv, p, summary, passive, plan); });
        return total;
    },

    summarizeSupply(summary) {
        return Object.entries(summary).filter(([, q]) => q > 0).map(([t, q]) => t === 'supply' ? `+${this.fmtSupply(q)} SUPPLY` : `+${q} ${AMMO_DEFS[t].short}`).join(' ');
    },

    // ---- progressive jobs ----
    supplyJobFor(sv, id) { return (sv.jobs || []).find(j => j.id === id) || null; },

    supplySlotsFree(sv) {
        const jobs = sv.jobs || [];
        return { units: SUPPLY_SLOTS.units - jobs.filter(j => j.kind === 'unit').length, vehicles: SUPPLY_SLOTS.vehicles - jobs.filter(j => j.kind === 'vehicle').length };
    },

    // Plan a job: what the recipient needs, capped by the truck's un-reserved stock. Returns the job, or a reason.
    startSupplyJob(sv, target, passive = false, announce = false) {
        if (!sv.jobs) sv.jobs = [];
        if (typeof sv.supRes !== 'number') sv.supRes = 0;
        if (this.supplyJobFor(sv, target.id)) return { job: this.supplyJobFor(sv, target.id), why: 'running' };
        if (target._svJob && target._svJob !== sv.id) {
            const other = this.getEntityById(target._svJob);
            if (other && this.supplyJobFor(other, target.id)) return { job: null, why: 'busy' };
            target._svJob = null;
        }
        const kind = target.category === 'vehicle' ? 'vehicle' : 'unit';
        const free = this.supplySlotsFree(sv);
        if ((kind === 'unit' && free.units <= 0) || (kind === 'vehicle' && free.vehicles <= 0)) return { job: null, why: 'slots' };
        const needs = this.supplyNeeds(target, passive);
        if (Object.keys(needs).length === 0) return { job: null, why: 'full' };
        // V15: every need is paid from ONE pool — rations and fuel first, then ammunition in the recipient's order
        const plan = {};
        let pts = 0, lacking = false, avail = this.supplyAvail(sv);
        const order = Object.keys(needs).sort((a, b) => (a === 'food' ? 0 : a === 'fuel' ? 1 : 2) - (b === 'food' ? 0 : b === 'fuel' ? 1 : 2));
        for (const t of order) {
            const c = this.supplyCost(t);
            const q = Math.min(needs[t], Math.floor((avail + 1e-6) / c));
            if (q < needs[t]) lacking = true;
            if (q > 0) { plan[t] = q; pts += q * c; avail -= q * c; }
        }
        if (Object.keys(plan).length === 0) return { job: null, why: 'lacking' };
        sv.supRes = (sv.supRes || 0) + pts;
        const rate = kind === 'vehicle' ? SUPPLY_RATE.vehicle : SUPPLY_RATE.unit;
        const job = { id: target.id, kind, plan, total: Object.assign({}, plan), done: {}, t: 0, dur: Math.max(SUPPLY_MIN_TIME, pts / rate), lacking, announce: !!announce };
        sv.jobs.push(job);
        target._svJob = sv.id;
        return { job, why: 'started' };
    },

    releaseSupplyJob(sv, job) {
        let pts = 0;
        for (const t in job.plan) pts += Math.max(0, job.plan[t] || 0) * this.supplyCost(t);
        sv.supRes = Math.max(0, (sv.supRes || 0) - pts);   // V15: the job's unspent promise goes back to the pool
        const target = this.getEntityById(job.id);
        if (target && target._svJob === sv.id) target._svJob = null;
    },

    // Advance every job: deliver the share of each planned quantity that the elapsed time entitles the recipient to
    updateSupplyJobs(sv, dt) {
        if (!sv.jobs || sv.jobs.length === 0) return;
        for (let i = sv.jobs.length - 1; i >= 0; i--) {
            const job = sv.jobs[i];
            const target = this.getEntityById(job.id);
            const maxD = sv.radius + (target ? (target.radius || 10) : 0) + SUPPLY_ORDER_RADIUS * 0.6;
            if (!target || target.faction !== 'player' || target.hoistTimer > 0 || Math.hypot(target.x - sv.x, target.y - sv.y) > maxD) {
                this.releaseSupplyJob(sv, job);
                sv.jobs.splice(i, 1);
                continue;
            }
            job.t += dt;
            const f = Math.min(1, job.t / job.dur);
            const allow = {};
            for (const t in job.total) {
                const should = Math.floor(job.total[t] * f);
                const d = should - (job.done[t] || 0);
                if (d > 0) allow[t] = d;
            }
            if (Object.keys(allow).length) {
                const got = {};
                this.resupplyEntity(sv, target, got, false, allow);
                for (const t in got) {
                    job.done[t] = (job.done[t] || 0) + got[t];
                    job.plan[t] = Math.max(0, (job.plan[t] || 0) - got[t]);
                    sv.supRes = Math.max(0, (sv.supRes || 0) - got[t] * this.supplyCost(t));
                }
            }
            if (f >= 1) {
                this.releaseSupplyJob(sv, job);
                sv.jobs.splice(i, 1);
                this.finishSupplyJob(sv, target, job);
            }
        }
    },

    finishSupplyJob(sv, target, job) {
        const txt = this.summarizeSupply(job.done);
        const full = this.isFullySupplied(target);
        const vis = this.isWorldPointVisible(target.x, target.y);
        if (txt) {
            this.particles.push({ x: target.x - 10, y: target.y - 16, vy: -16, text: txt.length > 26 ? txt.slice(0, 26) + '…' : txt, color: '#f2cc60', life: 1.4, maxLife: 1.4 });
            this.particles.push({ x: target.x, y: target.y, radius: 4, expandRate: 50, color: '#f2cc60', life: 0.35, maxLife: 0.35 });
            if (vis) sfx.playResupply();
        }
        if (!full && (job.announce || job.lacking)) {
            const missing = Object.keys(this.supplyNeeds(target, false)).map(t => AMMO_DEFS[t].short).join(', ');
            this.particles.push({ x: target.x - 10, y: target.y - 28, vy: -12, text: `TRUCK SHORT: ${missing}`.slice(0, 30), color: '#ffa657', life: 1.4, maxLife: 1.4 });
            if (job.announce) this.showRadio(`📦 ${target.name.toUpperCase()} PARTIALLY RESUPPLIED — ${sv.name.toUpperCase()} RAN OUT OF SUPPLY (STILL NEEDS ${missing}).`);
        } else if (job.announce) {
            this.showRadio(`📦 ${target.name.toUpperCase()} RESUPPLIED: ${txt || 'NOTHING NEEDED'}${full ? ' — FULLY STOCKED.' : '.'}`);
        }
        target._svDone = this.elapsedTime;
        if (this.selectedIds.has(sv.id)) this.refreshLiveStatus();
    },

    // Enqueue every needy friendly in `radius`; free slots start at once, the rest wait in `pending`
    supplyPulse(sv, radius, announce) {
        if (!sv.jobs) sv.jobs = [];
        if (!sv.pending) sv.pending = [];
        const passive = !announce;
        const recipients = [];
        this.forEachInRadius(sv.x, sv.y, radius + MAX_ENTITY_RADIUS, (e) => {
            if (e === sv || e.faction !== 'player' || e.supply || e._removed) return;
            if (e.category !== 'unit' && e.category !== 'vehicle') return;
            if (e.hoistTimer > 0 || e.climbT > 0) return;
            if (Math.hypot(e.x - sv.x, e.y - sv.y) > radius + (e.radius || 0)) return;
            if (this.supplyJobFor(sv, e.id)) return;
            if (e._svJob && e._svJob !== sv.id) { const o = this.getEntityById(e._svJob); if (o && this.supplyJobFor(o, e.id)) return; e._svJob = null; }
            if (passive && e._svDone !== undefined && this.elapsedTime - e._svDone < 3) return;
            if (Object.keys(this.supplyNeeds(e, passive)).length === 0) return;
            recipients.push(e);
        });
        // Update 6: troops riding inside the supply vehicle itself are kept supplied too (they sit on the crates)
        if (sv.passengers && sv.passengers.length) {
            const summary = {};
            if (this.resupplyEntity(sv, { _seatProxy: true, x: sv.x, y: sv.y, passengers: sv.passengers }, summary, passive) > 0 && this.isWorldPointVisible(sv.x, sv.y)) sfx.playResupply();
        }
        // most depleted first, then nearest
        recipients.sort((a, b) => (this.ammoFraction(a) + (a.food !== undefined ? a.food / 100 : 1)) - (this.ammoFraction(b) + (b.food !== undefined ? b.food / 100 : 1)));
        let started = 0, queued = 0, lacking = 0;
        for (const e of recipients) {
            const r = this.startSupplyJob(sv, e, passive, announce);
            if (r.job && r.why === 'started') started++;
            else if (r.why === 'slots') { if (!passive && !sv.pending.includes(e.id)) { sv.pending.push(e.id); queued++; } }
            else if (r.why === 'lacking') lacking++;
        }
        if (announce) {
            if (started + queued > 0) {
                sfx.playRadioAck('confirm');
                this.showRadio(`📦 ${sv.name.toUpperCase()} RESUPPLYING ${started} UNIT(S)${queued ? ` — ${queued} WAITING FOR A FREE SLOT (${SUPPLY_SLOTS.units} TROOPS + ${SUPPLY_SLOTS.vehicles} VEHICLE AT A TIME)` : ''}.`);
            } else if (lacking > 0) {
                this.showRadio(`📦 ${lacking} UNIT(S) NEED SUPPLIES ${sv.name.toUpperCase()} HAS RUN OUT OF — REFILL AT HQ.`);
            } else {
                this.showRadio(`📦 NO FRIENDLY UNITS IN RANGE NEED SUPPLIES.`);
            }
            if (this.selectedIds.has(sv.id)) this.refreshLiveStatus();
        }
        return started;
    },

    // Serve the waiting list of an explicit RESUPPLY order as slots free up
    processSupplyPending(sv) {
        if (!sv.pending || sv.pending.length === 0) return;
        const free = this.supplySlotsFree(sv);
        if (free.units <= 0 && free.vehicles <= 0) return;
        for (let i = 0; i < sv.pending.length && (free.units > 0 || free.vehicles > 0);) {
            const e = this.getEntityById(sv.pending[i]);
            if (!e || e.faction !== 'player' || Math.hypot(e.x - sv.x, e.y - sv.y) > SUPPLY_ORDER_RADIUS + (e.radius || 0)) { sv.pending.splice(i, 1); continue; }
            const kind = e.category === 'vehicle' ? 'vehicle' : 'unit';
            if ((kind === 'unit' && free.units <= 0) || (kind === 'vehicle' && free.vehicles <= 0)) { i++; continue; }
            const r = this.startSupplyJob(sv, e, false, false);
            sv.pending.splice(i, 1);
            if (r.why === 'started') { if (kind === 'unit') free.units--; else free.vehicles--; }
        }
    },

    updateSupplyVehicle(sv, dt) {
        // V13 (resource storage): Resource Mode — Scrap / Oil haulage only; every supply behaviour (jobs, aura, HQ restock,
        // resupply runs, transfers) is off and the supplies aboard stay sealed
        if (sv.cargoMode === 'resource') return this.updateResTruck(sv, dt);
        if (!sv.jobs) sv.jobs = [];
        // V14 fix: a Supply Chinook over SAM-defended New Jersey hands nothing over (running hand-overs are released)
        if (sv.isAir && this.samAirBlock(sv)) {
            for (const j of sv.jobs.slice()) this.releaseSupplyJob(sv, j);
            if (sv.state === 'resupply' && sv.targetId) { const t = this.getEntityById(sv.targetId); if (t) { this.moveEntityToward(sv, t.x, t.y, dt); this.samAirBlock(sv, true); return true; } }
            return false;
        }
        this.updateSupplyJobs(sv, dt);
        this.processSupplyPending(sv);
        this.updateHqAutoResupply(sv, dt);   // V11.3: automatic top-up inside the Command Center's resupply radius
        sv.supplyPulseTimer -= dt;
        if (sv.supplyPulseTimer <= 0) {
            sv.supplyPulseTimer = 1.0;
            this.supplyPulse(sv, SUPPLY_PULSE_RADIUS, false);
        }
        // Targeted resupply run: drive over, start the hand-over, stay until it is complete
        if (sv.state === 'resupply' && sv.targetId) {
            const t = this.getEntityById(sv.targetId);
            if (!t || t.faction !== 'player') { sv.state = 'idle'; sv.targetId = null; return true; }
            if (Math.hypot(t.x - sv.x, t.y - sv.y) <= sv.radius + (t.radius || 10) + 50) {
                if (this.supplyJobFor(sv, t.id)) return true;     // hand-over in progress
                if (sv._runStarted === t.id) {                      // the job we started has finished
                    sv._runStarted = null; sv.state = 'idle'; sv.targetId = null;
                    if (this.selectedIds.has(sv.id)) this.refreshLiveStatus();
                    return true;
                }
                const r = this.startSupplyJob(sv, t, false, true);
                if (r.why === 'started') { sv._runStarted = t.id; return true; }
                if (r.why === 'slots') return true;                 // wait for a free slot
                this.showRadio(r.why === 'full' ? `📦 ${t.name.toUpperCase()} IS FULLY STOCKED — NOTHING TO HAND OVER.`
                    : (r.why === 'lacking' ? `📦 ${t.name.toUpperCase()} NEEDS ${Object.keys(this.supplyNeeds(t)).map(k => AMMO_DEFS[k].short).join(', ')} — ${sv.name.toUpperCase()} HAS NO SUPPLY LEFT. REFILL AT HQ.`
                    : `📦 ${t.name.toUpperCase()} IS BEING RESUPPLIED BY ANOTHER VEHICLE.`));
                this.particles.push({ x: t.x - 10, y: t.y - 16, vy: -16, text: r.why === 'full' ? 'FULLY STOCKED' : 'TRUCK EMPTY', color: r.why === 'full' ? '#f2cc60' : '#ffa657', life: 1.5, maxLife: 1.5 });
                sv.state = 'idle'; sv.targetId = null;
                if (this.selectedIds.has(sv.id)) this.refreshLiveStatus();
                return true;
            }
            this.moveEntityToward(sv, t.x, t.y, dt);
            return true;
        }
        // Driving over to another supply vehicle to transfer
        if (sv.state === 'gotransfer' && sv.targetId) {
            const t = this.getEntityById(sv.targetId);
            if (!t || !t.supply) { sv.state = 'idle'; sv.targetId = null; return true; }
            if (Math.hypot(t.x - sv.x, t.y - sv.y) <= 200) {
                sv.state = 'idle'; sv.targetId = null;
                this.openTransferModal(sv, t);
                return true;
            }
            this.moveEntityToward(sv, t.x, t.y, dt);
            return true;
        }
        return false;
    },

    getHqEntity() {
        return this.entities.find(e => e.faction === 'player' && e.type === 'hq') || null;
    },

    // Refill a supply vehicle at the Command Center toward its standard loadout; cheapest essentials first,
    // partially if the player can't afford everything. Missiles/rockets/bombs cost far more than bullets.
    // V11.3: `budget` (cargo-weight points) limits how much this call may load — the automatic refill hands the stock
    // over gradually at HQ_AUTO_REFILL.rate per second; the manual REFILL buttons pass no budget (instant, as before).
    // The HQ radius is hqResupplyRange() = 4 Rifleman weapon ranges for every refill path.
    refillSupplyVehicle(sv, quiet = false, budget = Infinity) {
        if (sv.cargoMode === 'resource') { if (!quiet) this.showRadio(`${sv.name.toUpperCase()} IS IN RESOURCE MODE — SWITCH TO SUPPLY MODE [G] TO REFILL SUPPLIES.`); return null; }   // V13
        const hq = this.getHqEntity();
        if (!hq || hq.underConstruction || Math.hypot(hq.x - sv.x, hq.y - sv.y) > this.hqResupplyRange()) {
            if (!quiet) this.showRadio(`${sv.name.toUpperCase()} MUST BE WITHIN ${Math.round(this.hqResupplyRange() / TILE_SIZE)} TILES OF THE COMMAND CENTER TO REFILL.`);
            return null;
        }
        // V15: the Command Center sells UNIVERSAL SUPPLY points (SUPPLY_COST each = the old standard loadout's average)
        const added = {};
        // fractions of a point owed from earlier automatic transfers: whole points are charged as they add up, so many small
        // transfers cost the same as one big one (rounding every transfer up overcharged)
        let costS = sv._hqOweS || 0, costF = sv._hqOweF || 0, short = false;
        const av = this.resAvailAt(hq);   // V13 (resource storage): paid from the Command Center's storage network
        const want = Math.floor((sv.cargoCapacity || 0) - (sv.sup || 0) + 1e-6);
        let q = Math.max(0, want);
        if (isFinite(budget)) q = Math.min(q, Math.floor(budget));
        const byS = SUPPLY_COST.scrap > 0 ? Math.floor(Math.max(0, av.scrap - costS) / SUPPLY_COST.scrap) : Infinity;
        const byF = SUPPLY_COST.fuel > 0 ? Math.floor(Math.max(0, av.fuel - costF) / SUPPLY_COST.fuel) : Infinity;
        const afford = Math.min(q, byS, byF);
        if (afford < q) short = true;
        q = Math.max(0, afford);
        if (q > 0) {
            sv.sup = (sv.sup || 0) + q;
            added.supply = q;
            costS += q * SUPPLY_COST.scrap;
            costF += q * SUPPLY_COST.fuel;
        }
        if (isFinite(budget)) {
            const s = costS, f = costF;
            costS = Math.floor(s + 1e-6); costF = Math.floor(f + 1e-6);
            sv._hqOweS = Math.max(0, s - costS); sv._hqOweF = Math.max(0, f - costF);
        } else {
            costS = Math.ceil(costS - 1e-6); costF = Math.ceil(costF - 1e-6);
            sv._hqOweS = 0; sv._hqOweF = 0;
        }
        if (costS > 0 || costF > 0) this.spendAt(hq, Math.min(costS, av.scrap), Math.min(costF, av.fuel));
        if (!quiet) {
            if (!q) {
                this.showRadio(short ? `INSUFFICIENT SCRAP/FUEL TO REFILL ${sv.name.toUpperCase()}.` : `${sv.name.toUpperCase()} IS ALREADY FULLY STOCKED.`);
            } else {
                sfx.playResupply();
                this.showRadio(`🏭 ${sv.name.toUpperCase()} REFILLED +${this.fmtSupply(q)} SUPPLY (−${costS} SCRAP, −${costF} FUEL)${short ? ' — PARTIAL, LOW RESOURCES' : ''}: ${this.fmtSupply(sv.sup)}/${this.fmtSupply(sv.cargoCapacity)}.`);
            }
        }
        if (this.selectedIds.has(sv.id)) this.refreshLiveStatus();
        return { added, costS, costF, short };
    },

    // is this supply vehicle short of a full load? (what the automatic HQ refill would top up)
    supplyVehicleNeedsRefill(sv) {
        return (sv.cargoCapacity || 0) - (sv.sup || 0) >= 1;
    },

    // V11.3: AUTOMATIC HQ RESUPPLY — a friendly supply vehicle inside the Command Center's resupply radius (4 Rifleman
    // ranges) refills toward its standard loadout by itself, gradually (HQ_AUTO_REFILL.rate cargo points per second),
    // paying the same Scrap & Fuel per item as the manual refill (free with Infinite Resources). It stops when the vehicle
    // leaves the radius, resumes when it is back and stock is missing, retries after a shortfall, and never re-announces
    // a completed top-up: once full, nothing happens until the vehicle has handed something out again. Several vehicles
    // refill independently — every item is paid for exactly once by whoever loads it. The vehicle keeps driving / serving
    // its own recipients meanwhile.
    updateHqAutoResupply(sv, dt) {
        if (!sv.supply || sv.faction !== 'player' || sv._removed) return;
        const hq = this.getHqEntity();
        const R = this.hqResupplyRange();
        if (!hq || hq.underConstruction || Math.hypot(hq.x - sv.x, hq.y - sv.y) > R) {
            if (sv._hqAuto) { sv._hqAuto = false; if (this.selectedIds.has(sv.id)) this.refreshLiveStatus(); }
            sv._hqT = 0;
            return;
        }
        sv._hqT = (sv._hqT || 0) - dt;
        if (sv._hqT > 0) return;
        sv._hqT = HQ_AUTO_REFILL.interval;
        if (!this.supplyVehicleNeedsRefill(sv)) {
            if (sv._hqAuto) { sv._hqAuto = false; this.showRadio(`🏭 ${sv.name.toUpperCase()} FULLY RESTOCKED BY THE COMMAND CENTER.`); if (this.selectedIds.has(sv.id)) this.refreshLiveStatus(); }
            return;
        }
        const r = this.refillSupplyVehicle(sv, true, HQ_AUTO_REFILL.rate * HQ_AUTO_REFILL.interval);
        if (r && Object.keys(r.added).length) {
            if (!sv._hqAuto) {
                sv._hqAuto = true;
                this.showRadio(`🏭 ${sv.name.toUpperCase()} INSIDE HQ RESUPPLY RANGE — RESTOCKING AUTOMATICALLY (SCRAP & FUEL PER ITEM).`);
                if (this.isWorldPointVisible(sv.x, sv.y)) sfx.playResupply();
            }
            sv._hqFx = (sv._hqFx || 0) + HQ_AUTO_REFILL.interval;
            if (sv._hqFx >= 1.5) { sv._hqFx = 0; this.particles.push({ x: sv.x - 8, y: sv.y - sv.radius - 6, vy: -14, text: '📦 +', color: '#f2cc60', life: 1.0, maxLife: 1.0 }); }
            if (!this.supplyVehicleNeedsRefill(sv)) { sv._hqAuto = false; this.showRadio(`🏭 ${sv.name.toUpperCase()} FULLY RESTOCKED BY THE COMMAND CENTER.`); }   // done this very tick
        } else {
            // the HQ could not provide anything right now (no Scrap / Fuel for the next item): try again in a while
            if (sv._hqAuto) { sv._hqAuto = false; this.showRadio(`🏭 ${sv.name.toUpperCase()}: HQ RESTOCK PAUSED — NOT ENOUGH SCRAP / FUEL FOR THE REMAINING ITEMS.`); }
            sv._hqT = HQ_AUTO_REFILL.retry;
        }
        if (this.selectedIds.has(sv.id)) this.refreshLiveStatus();
    },

    refillAllSupplyNearHQ() {
        const hq = this.getHqEntity();
        if (!hq) return;
        const svs = this.entities.filter(e => e.faction === 'player' && e.supply && Math.hypot(e.x - hq.x, e.y - hq.y) <= this.hqResupplyRange());
        if (svs.length === 0) {
            sfx.playRadioAck('alert');
            this.showRadio(`NO SUPPLY VEHICLES WITHIN ${Math.round(this.hqResupplyRange() / TILE_SIZE)} TILES OF THE COMMAND CENTER.`);
            return;
        }
        let s2 = 0, f2 = 0, n = 0;
        svs.forEach(sv => { const r = this.refillSupplyVehicle(sv, true); if (r && Object.keys(r.added).length) { n++; s2 += r.costS; f2 += r.costF; } });
        if (n > 0) sfx.playResupply();
        this.showRadio(n > 0 ? `🏭 REFILLED ${n} SUPPLY VEHICLE(S) AT THE COMMAND CENTER (−${s2} SCRAP, −${f2} FUEL).` : 'SUPPLY VEHICLES ARE FULL — OR NOT ENOUGH SCRAP/FUEL.');
        this.updateSelectionUI();
    },

    // Transfer chosen quantities between two supply vehicles (receiver capacity enforced, sender must have them;
    // Update 10: stock reserved for running hand-overs stays with the sender)
    transferSupplies(from, to, request) {
        const moved = {};
        if (from.cargoMode === 'resource' || to.cargoMode === 'resource') return moved;   // V13: sealed in Resource Mode
        // V15: universal supply points (`request.supply`); per-type requests (older callers) are converted at their cost
        let want = Math.floor(+request.supply || 0);
        for (const t of AMMO_ORDER) if (request[t] > 0) want += Math.floor(request[t]) * this.supplyCost(t);
        const q = Math.floor(Math.min(want, this.supplyAvail(from), Math.max(0, (to.cargoCapacity || 0) - (to.sup || 0))) + 1e-6);
        if (q <= 0) return moved;
        from.sup -= q;
        to.sup = (to.sup || 0) + q;
        moved.supply = q;
        return moved;
    },

    startTransferTo(from, to) {
        if (from.cargoMode === 'resource' || to.cargoMode === 'resource') { sfx.playRadioAck('alert'); this.showRadio('📦 TRANSFERS NEED BOTH TRUCKS IN SUPPLY MODE — SUPPLIES STAY SEALED IN RESOURCE MODE.'); return; }   // V13
        if (Math.hypot(from.x - to.x, from.y - to.y) <= 200) {
            this.openTransferModal(from, to);
        } else {
            from.state = 'gotransfer';
            from.targetId = to.id;
            from.targetPos = null;
            sfx.playRadioAck('confirm');
            this.showRadio(`🔁 ${from.name.toUpperCase()} DRIVING TO ${to.name.toUpperCase()} FOR TRANSFER.`);
        }
    },

    openTransferModal(from, to) {
        const modal = document.getElementById('transfer-modal');
        if (!modal) return;
        this.transferPair = { fromId: from.id, toId: to.id };
        const room = () => Math.max(0, Math.floor((to.cargoCapacity || 0) - (to.sup || 0)));
        // V15: one row — the universal supply pool
        const rows = `
            <tr>
                <td style="text-align:left">Universal Supply (ammunition · rations · fuel)</td>
                <td>${this.fmtSupply(this.supplyAvail(from))}</td>
                <td>${this.fmtSupply(to.sup || 0)}</td>
                <td><input type="number" min="0" max="${Math.floor(this.supplyAvail(from))}" value="0" data-type="supply" class="xfer-input"></td>
                <td><button class="form-btn xfer-max" data-type="supply">MAX</button></td>
            </tr>`;
        document.getElementById('xfer-title').textContent = `${from.name.toUpperCase()}  ➜  ${to.name.toUpperCase()}`;
        document.getElementById('xfer-cap').textContent =
            `Sender supply ${this.fmtSupply(from.sup || 0)}/${this.fmtSupply(from.cargoCapacity)} · Receiver supply ${this.fmtSupply(to.sup || 0)}/${this.fmtSupply(to.cargoCapacity)} (receiver capacity is enforced; supply promised to running hand-overs stays with the sender)`;
        document.getElementById('xfer-rows').innerHTML = rows;
        document.querySelectorAll('.xfer-max').forEach(b => b.addEventListener('click', () => {
            const inp = document.querySelector('.xfer-input[data-type="supply"]');
            inp.value = Math.max(0, Math.min(Math.floor(this.supplyAvail(from)), room()));
        }));
        modal.style.display = 'flex';
        sfx.playRadioAck('select');
    },

    executeTransferFromModal() {
        const pair = this.transferPair;
        const modal = document.getElementById('transfer-modal');
        if (!pair) { modal.style.display = 'none'; return; }
        const from = this.getEntityById(pair.fromId) || this.entities.find(e => e.id === pair.fromId);
        const to = this.getEntityById(pair.toId) || this.entities.find(e => e.id === pair.toId);
        if (!from || !to) { modal.style.display = 'none'; this.showRadio('TRANSFER ABORTED — VEHICLE LOST.'); return; }
        if (Math.hypot(from.x - to.x, from.y - to.y) > 260) { modal.style.display = 'none'; this.showRadio('TRANSFER ABORTED — VEHICLES TOO FAR APART.'); return; }
        const req = {};
        document.querySelectorAll('.xfer-input').forEach(inp => { req[inp.dataset.type] = parseInt(inp.value, 10) || 0; });
        const moved = this.transferSupplies(from, to, req);
        modal.style.display = 'none';
        this.transferPair = null;
        if (Object.keys(moved).length > 0) {
            sfx.playResupply();
            this.showRadio(`🔁 TRANSFERRED ${this.fmtSupply(moved.supply)} SUPPLY TO ${to.name.toUpperCase()}.`);
        } else {
            this.showRadio('🔁 NOTHING TRANSFERRED (EMPTY SELECTION, SENDER OUT OF STOCK, OR RECEIVER FULL).');
        }
        this.updateSelectionUI();
    }
});
