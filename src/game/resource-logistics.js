'use strict';
// V13 (resource storage): ENGINEER MATERIAL DELIVERIES, RESOURCE MODE TRUCKS & SALVAGE
// ---------------------------------------------------------------------------------------------------------------
// DELIVERY JOBS (`this.resJobs`, saved): a structure / upgrade that cannot be paid from a connected storage network is
// paid by an engineer who physically fetches the materials. A job = { id, kind 'build' | 'upg', shares: { [targetId]:
// { s, f, act, data } }, order: [targetIds], carrierId, legs: [{ src, s, f }], badSrc: [ids] }:
//   • LEGS reserve stock on a SOURCE (storage node or Resource Mode truck — resSources) until the carrier picks it up, so
//     two deliveries (or a production queue) can never spend the same Scrap twice (resReservedOn derives the
//     reservations from the legs, a finished / cancelled job can never leave stock locked).
//   • exactly ONE engineer carries for a job (`job.carrierId`, `ent.carryJob`); the materials it holds are its own
//     inventory (`ent.res`, counted in the totals). Other engineers on the same site wait — nobody pays twice.
//   • on arrival the target's share is consumed (and only then counted as spent); a blueprint with `matJob` set makes
//     no construction progress until its share has arrived; an upgrade is applied on delivery (RES_UPGRADE_ACTIONS).
//   • Stop releases the job (the engineer keeps the materials as FREE carry, which goes back into storage later);
//     death drops them as salvage; a lost / unreachable source is re-planned; nothing is ever created or deleted.
// RESOURCE MODE (supply trucks, `cargoMode 'resource'`): Scrap + Oil cargo, loaded / unloaded gradually at storage
// nodes, recovers salvage drops; supplies already aboard stay sealed in their own hold (never converted, never deleted).
// SALVAGE (`category 'resdrop'`): what a destroyed node / truck / carrier held, or a refund with no room. Not owned (not
// in the totals) until a Resource Mode truck recovers it.

// what a delivered upgrade does (saved jobs refer to these by key, never to closures)
const RES_UPGRADE_ACTIONS = {
    tier:      { ok: (g, b, d) => { const up = g.nextUpgradeFor(b); return !!up && up.tier === d.tier; },
                 run: (g, b, d) => { b.tier = d.tier; g.structureTierApply(b); } },
    fort:      { ok: (g, b, d) => !b.underConstruction && (b.tier || 0) + 1 === d.tier && d.tier <= g.fortUpgradeTable(b.type).length,
                 run: (g, b, d) => g.setWallTier(b, d.tier) },
    collector: { ok: (g, b, d) => !b.underConstruction && (b.level || 1) === d.level && (b.level || 1) < 3,
                 run: (g, b) => g.applyCollectorLevel(b) },
    turret:    { ok: (g, b, d) => g.canSpecializeTurret(b) && !!TURRET_SPECS[d.key],
                 run: (g, b, d) => { b.spec = d.key; g.applyTurretSpec(b, true); } }
};

defineGameMethods({
    // ================================================================== trucks as inventories =====================
    isResTruck(e) { return !!(e && e.supply && e.category === 'vehicle' && e.faction === 'player' && e.cargoMode === 'resource' && !e._removed && e.hp > 0); },
    // resource space: the type's rating (a hold of its own — the sealed supplies keep theirs)
    truckResCap(sv) { return TRUCK_RES_CAP[sv.type] || 1000; },
    truckResLoad(sv) { return ((sv.res && sv.res.scrap) || 0) + ((sv.res && sv.res.fuel) || 0); },
    truckResRoom(sv) {
        if (!sv || sv.cargoMode !== 'resource') return 0;
        return Math.max(0, this.truckResCap(sv) - this.truckResLoad(sv));
    },

    // ================================================================== sources ===================================
    isResSource(e) { return this.isStorageNode(e) || this.isResTruck(e); },
    resSources(exclude) {
        const out = [];
        for (const e of this.entities) {
            if (e.faction !== 'player' || e._removed) continue;
            if (!this.isResSource(e)) continue;
            if (exclude && exclude.indexOf(e.id) !== -1) continue;
            out.push(e);
        }
        return out;
    },
    // everything engineers could still fetch: the sources' free stock minus what running deliveries have yet to find
    resGlobalAvail() {
        if (this.infiniteResources) return { scrap: Infinity, fuel: Infinity };
        const a = { scrap: 0, fuel: 0 };
        for (const e of this.resSources()) { a.scrap += this.holderAvail(e, 'scrap'); a.fuel += this.holderAvail(e, 'fuel'); }
        for (const j of (this.resJobs || [])) { const u = this.jobUnplanned(j); a.scrap -= u.scrap; a.fuel -= u.fuel; }
        a.scrap = Math.max(0, a.scrap); a.fuel = Math.max(0, a.fuel);
        return a;
    },
    // command-grid helpers: could a purchase be paid somewhere (connected network or a delivery) / by one of these buildings
    canPayAnywhere(s, f) {
        if (this.infiniteResources) return true;
        const g = this.resGlobalAvail();
        return g.scrap + 1e-6 >= (s || 0) && g.fuel + 1e-6 >= (f || 0);
    },
    canAffordAny(blds, s, f) { return (blds || []).some(b => this.canAffordAt(b, s, f)); },
    playerEngineers() { return this.entities.filter(e => e.type === 'engineer' && e.faction === 'player' && !e._removed && e.hp > 0); },

    // ================================================================== jobs ======================================
    resJob(id) { if (!id) return null; for (const j of (this.resJobs || [])) if (j.id === id) return j; return null; },
    jobNeed(job) {
        const n = { scrap: 0, fuel: 0 };
        for (const id of job.order) { const sh = job.shares[id]; if (sh) { n.scrap += sh.s || 0; n.fuel += sh.f || 0; } }
        return n;
    },
    jobCarrier(job) {
        const c = job && job.carrierId ? this.getEntityById(job.carrierId) : null;
        return (c && !c._removed && c.hp > 0 && c.type === 'engineer' && c.faction === 'player' && c.carryJob === job.id) ? c : null;
    },
    jobCarried(job) {
        const c = this.jobCarrier(job);
        return c && c.res ? { scrap: c.res.scrap || 0, fuel: c.res.fuel || 0 } : { scrap: 0, fuel: 0 };
    },
    jobPlanned(job) {
        const p = { scrap: 0, fuel: 0 };
        for (const l of job.legs) { p.scrap += l.s || 0; p.fuel += l.f || 0; }
        return p;
    },
    jobUnplanned(job) {
        const n = this.jobNeed(job), c = this.jobCarried(job), p = this.jobPlanned(job);
        return { scrap: Math.max(0, n.scrap - c.scrap - p.scrap), fuel: Math.max(0, n.fuel - c.fuel - p.fuel) };
    },

    createMatJob(kind) {
        if (!Array.isArray(this.resJobs)) this.resJobs = [];
        if (typeof this.nextResJobId !== 'number') this.nextResJobId = 1;
        const job = { id: this.nextResJobId++, kind, shares: {}, order: [], carrierId: null, legs: [], badSrc: [], warned: false, retryAt: 0, at: this.elapsedTime };
        this.resJobs.push(job);
        return job;
    },

    // a target joins a delivery: its share is reserved on the nearest sources at once
    addJobShare(job, target, s, f, act, data) {
        job.shares[target.id] = { s: Math.max(0, s || 0), f: Math.max(0, f || 0), act, data: data || null };
        if (job.order.indexOf(target.id) === -1) job.order.push(target.id);
        target.matJob = job.id;
        this.planMatLegs(job, target);
        this.resJobsChanged();
    },

    // reserve the job's still unplanned materials on sources (nearest to `from` first; one source that covers everything
    // is preferred so the engineer makes one stop). Returns true when the whole need is covered.
    planMatLegs(job, from) {
        this.trimJobLegs(job);
        const u = this.jobUnplanned(job);
        if (u.scrap <= 1e-6 && u.fuel <= 1e-6) return true;
        const fx = from ? from.x : 0, fy = from ? from.y : 0;
        const srcs = this.resSources(job.badSrc).map(e => ({ e, d: Math.hypot(e.x - fx, e.y - fy), s: this.holderAvail(e, 'scrap'), f: this.holderAvail(e, 'fuel') }))
            .filter(o => o.s > 1e-6 || o.f > 1e-6)
            .sort((a, b) => a.d - b.d || a.e.id - b.e.id);
        const addLeg = (src, s, f) => {
            if (s <= 1e-9 && f <= 1e-9) return;
            const leg = job.legs.find(l => l.src === src.id);
            if (leg) { leg.s += s; leg.f += f; } else job.legs.push({ src: src.id, s, f });
        };
        const one = srcs.find(o => o.s + 1e-6 >= u.scrap && o.f + 1e-6 >= u.fuel);
        if (one) addLeg(one.e, u.scrap, u.fuel);
        else {
            let rs = u.scrap, rf = u.fuel;
            for (const o of srcs) {
                if (rs <= 1e-6 && rf <= 1e-6) break;
                const ts = Math.min(rs, o.s), tf = Math.min(rf, o.f);
                addLeg(o.e, ts, tf);
                rs -= ts; rf -= tf;
            }
        }
        this.resJobsChanged();
        const left = this.jobUnplanned(job);
        if (left.scrap <= 1e-6 && left.fuel <= 1e-6) { this.noteLongDelivery(job, from); return true; }
        return false;
    },

    // reservations above the remaining need (a target was cancelled, the carrier already holds more) are released
    trimJobLegs(job) {
        const n = this.jobNeed(job), c = this.jobCarried(job);
        let overS = c.scrap, overF = c.fuel;
        for (const l of job.legs) { overS += l.s; overF += l.f; }
        overS -= n.scrap; overF -= n.fuel;
        let changed = false;
        for (let i = job.legs.length - 1; i >= 0 && (overS > 1e-6 || overF > 1e-6); i--) {
            const l = job.legs[i];
            const ts = Math.min(Math.max(0, overS), l.s), tf = Math.min(Math.max(0, overF), l.f);
            l.s -= ts; l.f -= tf; overS -= ts; overF -= tf;
            if (ts || tf) changed = true;
        }
        const before = job.legs.length;
        job.legs = job.legs.filter(l => l.s > 1e-6 || l.f > 1e-6);
        if (changed || before !== job.legs.length) this.resJobsChanged();
    },

    // walking distance estimate of a delivery (straight lines × 1.3): carrier / site -> each source -> site
    jobRouteLength(job, from) {
        const site = this.getEntityById(job.order[0]);
        let x = from ? from.x : (site ? site.x : 0), y = from ? from.y : (site ? site.y : 0), d = 0;
        for (const l of job.legs) { const s = this.getEntityById(l.src); if (!s) continue; d += Math.hypot(s.x - x, s.y - y); x = s.x; y = s.y; }
        if (site) d += Math.hypot(site.x - x, site.y - y);
        return d * 1.3;
    },
    noteLongDelivery(job, from) {
        if (job.warned || !job.legs.length) return;
        const tiles = this.jobRouteLength(job, from) / TILE_SIZE;
        if (tiles <= RES_LOGI.farTiles) return;
        job.warned = true;
        const site = this.getEntityById(job.order[0]);
        this.showRadio(`🚚 LONG DISTANCE DELIVERY: ~${Math.round(tiles)} TILES TO FETCH THE MATERIALS FOR ${site ? site.name.toUpperCase() : 'THE SITE'} — BUILD A RESOURCE STORAGE DEPOT NEARBY TO SAVE THE TRIP.`);
    },

    shareStillValid(sh, t) {
        if (!t || t._removed || t.faction !== 'player' || !(t.hp > 0)) return false;
        if (sh.act === 'build') return !!t.underConstruction;
        const A = RES_UPGRADE_ACTIONS[sh.act];
        return !!A && A.ok(this, t, sh.data || {});
    },

    // remove targets that are gone / no longer upgradable, sources that vanished, an invalid carrier. Returns the job or null.
    validateResJob(job) {
        if (!job) return null;
        let changed = false;
        for (const id of job.order.slice()) {
            const t = this.getEntityById(id), sh = job.shares[id];
            if (!sh || !this.shareStillValid(sh, t) || t.matJob !== job.id) { this.dropJobTarget(job, id, true); changed = true; }
        }
        if (!this.resJob(job.id)) return null;
        const before = job.legs.length;
        job.legs = job.legs.filter(l => { const s = this.getEntityById(l.src); return s && this.isResSource(s); });
        if (before !== job.legs.length) changed = true;
        if (job.carrierId && !this.jobCarrier(job)) { job.carrierId = null; changed = true; }
        if (changed) this.resJobsChanged();
        return job;
    },

    // one target leaves a delivery (cancelled blueprint, destroyed structure, upgrade no longer possible): its reservation
    // is released; materials already carried for it stay with the carrier (free once the job ends)
    dropJobTarget(job, id, quiet) {
        delete job.shares[id];
        job.order = job.order.filter(x => x !== id);
        const t = this.getEntityById(id);
        if (t && t.matJob === job.id) t.matJob = null;
        if (!job.order.length) { this.finishMatJob(job); return; }
        this.trimJobLegs(job);
        this.resJobsChanged();
    },

    finishMatJob(job) {
        const i = (this.resJobs || []).indexOf(job);
        if (i !== -1) this.resJobs.splice(i, 1);
        const c = job.carrierId ? this.getEntityById(job.carrierId) : null;
        if (c && c.carryJob === job.id) c.carryJob = null;   // leftovers become free carry (walked back to storage)
        if (c && c.state === 'matrun' && c.matJobId === job.id) { c.state = 'idle'; c.matJobId = null; c.targetId = null; }
        for (const id of job.order) { const t = this.getEntityById(id); if (t && t.matJob === job.id) t.matJob = null; }
        job.order = []; job.legs = [];
        this.resJobsChanged();
    },
    cancelMatJob(job) { if (job) this.finishMatJob(job); },

    // the materials for one target arrived
    deliverShare(job, t, ent) {
        const sh = job.shares[t.id];
        if (!sh) return;
        if (!this.shareStillValid(sh, t)) { this.dropJobTarget(job, t.id); return; }
        const r = this.resOf(ent);
        if (r.scrap + 1e-6 < sh.s || r.fuel + 1e-6 < sh.f) { this.planMatLegs(job, ent); return; }
        r.scrap = Math.max(0, r.scrap - sh.s); r.fuel = Math.max(0, r.fuel - sh.f);
        if (r.scrap < 1e-6) r.scrap = 0; if (r.fuel < 1e-6) r.fuel = 0;
        this.statSpend(sh.s, sh.f);
        this.statAdd('resTransported', sh.s + sh.f);
        delete job.shares[t.id];
        job.order = job.order.filter(x => x !== t.id);
        t.matJob = null;
        this.resBump();
        this.particles.push({ x: t.x - 20, y: t.y - (t.radius || 16) - 8, vy: -16, text: 'MATERIALS DELIVERED', color: '#7ee787', life: 1.5, maxLife: 1.5 });
        if (this.isWorldPointVisible(t.x, t.y)) sfx.playRadioAck('build');
        if (sh.act === 'build') {
            if (this.cheatOn('instantBuild')) { this.completeConstruction(t, true); this.recalcPopulation(); }
        } else {
            RES_UPGRADE_ACTIONS[sh.act].run(this, t, sh.data || {});
            this.statAdd('upgrades', 1);
            this.spawnImpactParticles(t.x, t.y, '#f2cc60', 10);
            this.showRadio(`⬆ ${t.name.toUpperCase()} UPGRADED — MATERIALS DELIVERED BY ${ent.name.toUpperCase()}.`);
        }
        if (!job.order.length) this.finishMatJob(job); else { this.trimJobLegs(job); this.resJobsChanged(); }
        if (this.selectedIds.has(t.id) || this.selectedIds.has(ent.id)) this.updateSelectionUI();
    },

    // an engineer becomes the job's carrier (its free carry counts towards the job; materials it carried for another job
    // are released from that job, which re-plans — never copied)
    claimMatJob(ent, job) {
        if (ent.carryJob && ent.carryJob !== job.id) {
            const other = this.resJob(ent.carryJob);
            ent.carryJob = null;
            if (other && other.carrierId === ent.id) other.carrierId = null;
        }
        job.carrierId = ent.id;
        ent.carryJob = job.id;
        ent._matWatch = null;
        this.trimJobLegs(job);
        this.resJobsChanged();
        return true;
    },

    // ================================================================== engineer side ============================
    // called from updateEngineerBuild while the site still waits for its materials
    engineerMatStep(ent, bld, dt) {
        const job = this.validateResJob(this.resJob(bld.matJob));
        if (!job || !job.shares[bld.id]) { bld.matJob = null; return true; }
        ent.building = false;
        let car = this.jobCarrier(job);
        if (!car) { this.claimMatJob(ent, job); car = ent; }
        if (car === ent) { this.updateMatRun(ent, job, dt, bld); return true; }
        // another engineer is fetching the materials: wait at the site
        if (Math.hypot(bld.x - ent.x, bld.y - ent.y) > this.buildReach(ent, bld)) this.matMove(ent, bld, dt, null);
        return true;
    },

    // state 'matrun': an engineer fetching / delivering materials for an upgrade job
    updateMatRunState(ent, dt) {
        const job = this.validateResJob(this.resJob(ent.matJobId));
        const car = job ? this.jobCarrier(job) : null;
        if (!job || (car && car !== ent)) { ent.state = 'idle'; ent.matJobId = null; ent.targetId = null; return false; }
        if (!car) this.claimMatJob(ent, job);
        this.updateMatRun(ent, job, dt, null);
        return true;
    },

    // the carrier's run: every leg (walk to the source, take exactly the reserved amount), then every target in order
    updateMatRun(ent, job, dt, siteHint) {
        const now = this.elapsedTime;
        let guard = 0;
        while (job.legs.length && guard++ < 8) {
            const leg = job.legs[0];
            const src = this.getEntityById(leg.src);
            if (!src || !this.isResSource(src)) { job.legs.shift(); this.resJobsChanged(); continue; }
            const reach = this.buildReach(ent, src) + (src.category === 'vehicle' ? 24 : 0);
            if (Math.hypot(src.x - ent.x, src.y - ent.y) > reach) {
                this.matMove(ent, src, dt, () => {
                    if (job.badSrc.indexOf(src.id) === -1) job.badSrc.push(src.id);
                    job.legs.shift(); this.resJobsChanged();
                    this.showRadio(`🚧 ${ent.name.toUpperCase()} CANNOT REACH ${src.name.toUpperCase()} — LOOKING FOR ANOTHER SOURCE.`);
                });
                return;
            }
            // pick up (the leg is removed first so the reservation does not block its own withdrawal)
            job.legs.shift(); this.resJobsChanged();
            const ts = this.holderTakeRaw(src, 'scrap', Math.min(leg.s, this.holderAvail(src, 'scrap')));
            const tf = this.holderTakeRaw(src, 'fuel', Math.min(leg.f, this.holderAvail(src, 'fuel')));
            const r = this.resOf(ent);
            r.scrap += ts; r.fuel += tf;
            ent._matWatch = null;
            this.resBump();
            if (ts > 0 || tf > 0) this.particles.push({ x: ent.x - 14, y: ent.y - 18, vy: -14, text: `-${Math.round(ts)}S -${Math.round(tf)}F`, color: '#f2cc60', life: 1.2, maxLife: 1.2 });
            if (this.selectedIds.has(ent.id)) this.refreshLiveStatus();
        }
        const u = this.jobUnplanned(job);
        if (u.scrap > 1e-6 || u.fuel > 1e-6) {
            if (now >= (job.retryAt || 0)) {
                job.retryAt = now + RES_LOGI.planRetry;
                if (!this.planMatLegs(job, ent) && !job.legs.length && !job.warnedShort) {
                    job.warnedShort = true;
                    const t = this.getEntityById(job.order[0]);
                    this.showRadio(`⚠ NOT ENOUGH REACHABLE SCRAP / OIL FOR ${t ? t.name.toUpperCase() : 'THE DELIVERY'} — ${ent.name.toUpperCase()} WAITS FOR STOCK.`);
                }
            }
            if (!job.legs.length) { ent.vx = 0; ent.vy = 0; }
            return;
        }
        job.warnedShort = false;
        // deliver: the site the engineer is building first, otherwise the next target in order
        const t = (siteHint && job.shares[siteHint.id]) ? siteHint : this.getEntityById(job.order[0]);
        if (!t) { this.validateResJob(job); return; }
        if (Math.hypot(t.x - ent.x, t.y - ent.y) <= this.buildReach(ent, t)) { this.deliverShare(job, t, ent); return; }
        this.matMove(ent, t, dt, () => {
            if (!job.warnedRoute) { job.warnedRoute = true; this.showRadio(`🚧 ${ent.name.toUpperCase()} CANNOT FIND A ROUTE TO ${t.name.toUpperCase()} WITH THE MATERIALS — STILL TRYING.`); }
        });
    },

    // walking to a source / site, with a progress watchdog (no route = the callback, then the watch restarts)
    matMove(ent, target, dt, onStuck) {
        const now = this.elapsedTime;
        const d = Math.hypot(target.x - ent.x, target.y - ent.y);
        const w = ent._matWatch;
        if (!w || w.id !== target.id) ent._matWatch = { id: target.id, best: d, at: now };
        else if (d < w.best - 24) { w.best = d; w.at = now; }
        else if (now - w.at > 12 && onStuck) { ent._matWatch = null; onStuck(); return; }
        if (target.category === 'building' && d < 700) {
            const spot = this.engineerWorkSpot(ent, target);
            if (spot) { this.moveEntityToward(ent, spot.x, spot.y, dt); return; }
        }
        this.moveEntityToward(ent, target.x, target.y, dt);
    },

    // free carry (after Stop / a finished job): walked back into the nearest storage node with room
    startMatReturn(ent, node) {
        const r = ent.res;
        if (!r || (r.scrap || 0) + (r.fuel || 0) < 0.5) return false;
        if (!node) {
            let bd = Infinity;
            for (const n of this.resNet().nodes) {
                if (!((r.scrap > 0 && this.holderRoom(n, 'scrap') > 0) || (r.fuel > 0 && this.holderRoom(n, 'fuel') > 0))) continue;
                const d = Math.hypot(n.x - ent.x, n.y - ent.y);
                if (d < bd) { bd = d; node = n; }
            }
        }
        if (!node) return false;
        ent.state = 'matreturn'; ent.targetId = node.id; ent.targetPos = null; ent._matWatch = null;
        return true;
    },
    updateMatReturn(ent, dt) {
        const node = this.getEntityById(ent.targetId);
        const r = ent.res || { scrap: 0, fuel: 0 };
        if (ent.carryJob || !node || !this.isStorageNode(node) || (r.scrap || 0) + (r.fuel || 0) < 1e-6) { ent.state = 'idle'; ent.targetId = null; return false; }
        if (Math.hypot(node.x - ent.x, node.y - ent.y) > this.buildReach(ent, node)) {
            this.matMove(ent, node, dt, () => { ent.state = 'idle'; ent.targetId = null; ent._retT = this.elapsedTime + RES_LOGI.returnRetry; });
            return true;
        }
        const ps = this.holderPut(node, 'scrap', r.scrap || 0), pf = this.holderPut(node, 'fuel', r.fuel || 0);
        r.scrap -= ps; r.fuel -= pf;
        if (r.scrap < 1e-6) r.scrap = 0; if (r.fuel < 1e-6) r.fuel = 0;
        if (ps + pf > 0) this.particles.push({ x: node.x - 14, y: node.y - 20, vy: -14, text: `+${Math.round(ps)}S +${Math.round(pf)}F`, color: '#7ee787', life: 1.2, maxLife: 1.2 });
        ent.state = 'idle'; ent.targetId = null;
        if (r.scrap + r.fuel >= 0.5 && !this.startMatReturn(ent)) ent._retT = this.elapsedTime + RES_LOGI.returnRetry;   // rest: next node with room, or later
        this.resBump();
        return true;
    },

    // ================================================================== events ===================================
    // STOP: the engineer drops out of its delivery (keeps the materials as free carry) and is left alone by the
    // dispatcher until it receives a new order; a truck's load / unload / salvage run simply ends
    onResStop(u) {
        if (u.carryJob) {
            const job = this.resJob(u.carryJob);
            if (job && job.carrierId === u.id) job.carrierId = null;
            u.carryJob = null;
            this.resJobsChanged();
        }
        if (u.type === 'engineer') u._resStop = true;
        u.matJobId = null;
        u._matWatch = null;
    },

    // an engineer / truck holding resources is destroyed or turned: its materials fall to the ground as salvage
    onResCarrierLost(ent) {
        if (!ent || ent._resDropped) return;
        if (ent.carryJob) {
            const job = this.resJob(ent.carryJob);
            if (job && job.carrierId === ent.id) job.carrierId = null;
            ent.carryJob = null;
            this.resJobsChanged();
        }
        const r = ent.res;
        if (r && ((r.scrap || 0) + (r.fuel || 0)) > 0.5) {
            ent._resDropped = true;
            this.spawnResDrop(ent.x, ent.y, r.scrap || 0, r.fuel || 0);
        }
        if (r) { r.scrap = 0; r.fuel = 0; }
        if (this.isResSource(ent) || ent.supply) this.onResSourceLost(ent);
        this.resBump();   // (passengers of a destroyed vehicle bail out alive and keep what they carry)
    },

    // deliveries that planned to fetch from `src` plan again (their need simply becomes unplanned)
    onResSourceLost(src) {
        let changed = false;
        for (const j of (this.resJobs || [])) {
            const n = j.legs.length;
            j.legs = j.legs.filter(l => l.src !== src.id);
            if (n !== j.legs.length) { changed = true; j.retryAt = 0; }
        }
        if (changed) this.resJobsChanged();
    },

    // ================================================================== dispatcher ===============================
    // every RES_LOGI.dispatch s: validate jobs, give carrier-less jobs the nearest free engineer, send idle carriers on,
    // walk free carry home. Runs from updateSimulation.
    updateResLogistics(dt) {
        this._resDispT = (this._resDispT || 0) - dt;
        if (this._resDispT > 0) return;
        this._resDispT = RES_LOGI.dispatch;
        const engs = this.playerEngineers();
        const free = (e) => e.state === 'idle' && !(e.orders && e.orders.length) && !e.holdPosition && !e.onWall && !(e.climbT > 0) && !e._resStop;
        for (const job of (this.resJobs || []).slice()) {
            if (!this.validateResJob(job)) continue;
            const car = this.jobCarrier(job);
            const first = job.order[0];
            if (car) {
                if (free(car)) this.sendToMatJob(car, job);
                continue;
            }
            // somebody already heading to one of its sites will claim it there
            if (job.kind === 'build' && engs.some(e => e.state === 'build' && job.shares[e.targetId])) continue;
            const site = this.getEntityById(first);
            if (!site) continue;
            let best = null, bd = Infinity;
            for (const e of engs) {
                if (!free(e) || e.carryJob || (e._autoBlock && job.shares[e._autoBlock])) continue;
                const d = Math.hypot(e.x - site.x, e.y - site.y);
                if (d < bd) { bd = d; best = e; }
            }
            if (best) this.sendToMatJob(best, job);
        }
        // free carry goes back into storage
        const now = this.elapsedTime;
        for (const e of engs) {
            if (!free(e) || e.carryJob || !e.res || (e.res.scrap || 0) + (e.res.fuel || 0) < 0.5) continue;
            if (e._retT && now < e._retT) continue;
            if (!this.startMatReturn(e)) e._retT = now + RES_LOGI.returnRetry;
        }
    },
    sendToMatJob(e, job) {
        if (job.kind === 'build') {
            const id = job.order.find(x => { const b = this.getEntityById(x); return b && b.underConstruction; });
            if (id) this.issueOrders([e], { kind: 'build', bldId: id }, false);
            e._resStop = false;
        } else {
            e.state = 'matrun'; e.matJobId = job.id; e.targetId = null; e.targetPos = null;
        }
    },

    // ================================================================== paying for things ========================
    // An upgrade (or another one-off purchase) for `target`: paid from the connected network when possible, otherwise
    // an engineer delivery is created (one delivery job per command: `batch.job`). -> 'paid' | 'job' | ''
    payOrDeliver(target, s, f, act, data, batch) {
        if (this.infiniteResources || (!(s > 0) && !(f > 0))) return 'paid';
        if (this.spendAt(target, s, f)) return 'paid';
        if (!this.playerEngineers().length) { if (batch) batch.why = 'noeng'; return ''; }
        const g = this.resGlobalAvail();
        if (g.scrap + 1e-6 < s || g.fuel + 1e-6 < f) { if (batch) batch.why = 'funds'; return ''; }
        let job = batch ? batch.job : null;
        if (!job) { job = this.createMatJob(act === 'build' ? 'build' : 'upg'); if (batch) batch.job = job; }
        this.addJobShare(job, target, s, f, act, data);
        if (batch) batch.delivered = (batch.delivered || 0) + 1;
        this._resDispT = 0;   // dispatch at once
        return 'job';
    },
    payFailText(batch, what) {
        if (batch && batch.why === 'noeng') return `NO ENGINEER AVAILABLE TO DELIVER THE MATERIALS FOR THE ${what}.`;
        return `INSUFFICIENT SCRAP OR OIL FOR THE ${what} (NONE IN THE CONNECTED NETWORK, NOT ENOUGH ANYWHERE FOR A DELIVERY).`;
    },

    // how a structure placed at (x, y) would be paid -> { mode: 'direct' | 'deliver' | '', why, far }
    planSitePayment(x, y, s, f, pad = 0) {
        if (this.infiniteResources || (!(s > 0) && !(f > 0))) return { mode: 'direct' };
        const at = { x, y, _pad: pad };
        if (this.canAffordAt(at, s, f)) return { mode: 'direct' };
        const g = this.resGlobalAvail();
        if (g.scrap + 1e-6 < s || g.fuel + 1e-6 < f) return { mode: '', why: 'funds' };
        if (!this.playerEngineers().length) return { mode: '', why: 'noeng' };
        let bd = Infinity;
        for (const e of this.resSources()) {
            if ((s > 0 && this.holderAvail(e, 'scrap') <= 0) && (f > 0 && this.holderAvail(e, 'fuel') <= 0)) continue;
            bd = Math.min(bd, Math.hypot(e.x - x, e.y - y));
        }
        return { mode: 'deliver', far: bd * 1.3 / TILE_SIZE > RES_LOGI.farTiles };
    },

    // placement feedback shown next to the cursor (cached per tile / stock version)
    placementResStatus(type, x, y) {
        const def = BUILDING_DEFS[type];
        if (!def) return null;
        const key = `${type}:${Math.floor(x / 16)},${Math.floor(y / 16)}:${this._resVer || 0}:${this._resNetVer || 0}:${this.infiniteResources ? 1 : 0}`;
        if (this._placeStat && this._placeStat.key === key) return this._placeStat.v;
        let v;
        if (this.infiniteResources) v = { text: '∞ INFINITE RESOURCES', color: '#a5d6ff' };
        else {
            const pad = (def.size || 1) * TILE_SIZE / 2;
            const p = this.planSitePayment(x, y, def.scrap || 0, def.fuel || 0, pad);
            if (p.mode === 'direct') v = { text: this.resConnected({ x, y, _pad: pad }) ? 'STORAGE CONNECTED' : 'FREE', color: '#3fb950' };
            else if (p.mode === 'deliver') v = { text: 'ENGINEER DELIVERY REQUIRED' + (p.far ? ' · LONG DISTANCE DELIVERY' : ''), color: p.far ? '#ffa657' : '#f2cc60' };
            else v = { text: p.why === 'noeng' ? 'NO ENGINEER FOR DELIVERY' : 'INSUFFICIENT RESOURCES', color: '#f85149' };
        }
        this._placeStat = { key, v };
        return v;
    },

    drawPlacementResLabel(ctx, rs, x, y) {
        const z = this.cam.zoom || 1;
        ctx.save();
        ctx.translate(x, y); ctx.scale(1 / z, 1 / z);
        ctx.font = 'bold 13px VT323, monospace';
        const w = ctx.measureText(rs.text).width;
        ctx.fillStyle = 'rgba(8, 12, 16, 0.82)';
        ctx.fillRect(-w / 2 - 5, -11, w + 10, 15);
        ctx.fillStyle = rs.color;
        ctx.fillText(rs.text, -w / 2, 0);
        ctx.restore();
    },

    // ================================================================== salvage ==================================
    spawnResDrop(x, y, s, f) {
        s = Math.max(0, s || 0); f = Math.max(0, f || 0);
        if (s + f < 0.5) return null;
        // merge into a drop already lying there
        for (const e of this.entities) {
            if (e.category !== 'resdrop' || e._removed) continue;
            if (Math.hypot(e.x - x, e.y - y) <= RES_LOGI.dropMerge) { e.res.scrap += s; e.res.fuel += f; return e; }
        }
        let px = x, py = y;
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        if (!this.isTileOpen(c, r)) { const t = this.findOpenTileNear(c, r, 6); if (t) { px = t.c * TILE_SIZE + 16; py = t.r * TILE_SIZE + 16; } }
        const drop = { id: this.nextEntityId++, category: 'resdrop', faction: 'neutral', type: 'resdrop', name: 'Salvaged Scrap & Oil',
            x: px, y: py, radius: 11, hp: 1, maxHp: 1, angle: 0, res: { scrap: s, fuel: f } };
        this.entities.push(drop);
        return drop;
    },
    renderResDrop(ctx, e) {
        const spr = SpriteBank.res_drop;
        if (spr) ctx.drawImage(spr, Math.round(e.x - spr.width / 2), Math.round(e.y - spr.height / 2));
        else { ctx.fillStyle = '#8b949e'; ctx.fillRect(e.x - 8, e.y - 6, 16, 12); }
    },

    // ================================================================== Resource Mode trucks ====================
    toggleCargoMode(trucks, confirmed) {
        const list = (trucks || []).filter(t => t && t.supply && t.faction === 'player');
        if (!list.length) return;
        const toRes = list.some(t => t.cargoMode !== 'resource');
        // V14 (cargo warning): Scrap / Oil still aboard no longer blocks the switch back — ask, then destroy it
        if (!toRes && !confirmed) {
            const loss = this.cargoLossLines(this.cargoLossTally(list, { res: true }));
            if (loss.length) {
                const ids = list.map(t => t.id);
                this.confirmCargoLoss(list.length === 1 ? `Return ${list[0].name} to Supply mode?` : `Return ${list.length} trucks to Supply mode?`,
                    'switch', loss, () => this.toggleCargoMode(ids.map(id => this.getEntityById(id)).filter(Boolean), true));
                return;
            }
        }
        let n = 0, refused = 0;
        for (const t of list) {
            if (toRes) {
                if (t.cargoMode === 'resource') continue;
                for (const j of (t.jobs || []).slice()) this.releaseSupplyJob(t, j);
                t.jobs = []; t.pending = []; t._runStarted = null; t._hqAuto = false;
                if (t.state === 'resupply' || t.state === 'gotransfer') { t.state = 'idle'; t.targetId = null; }
                t.cargoMode = 'resource';
                if (!t.res) t.res = { scrap: 0, fuel: 0 };
                if (!t.resMix) t.resMix = 'both';
                n++;
            } else {
                if (this.truckResLoad(t) >= 0.5) {
                    if (!confirmed) { refused++; continue; }
                    this.discardCargo(t, { res: true });   // V14 (cargo warning): the player confirmed
                }
                if (t.state === 'resload' || t.state === 'resunload' || t.state === 'respickup') { t.state = 'idle'; t.targetId = null; }
                t.cargoMode = 'supply';
                if (t.res) { t.res.scrap = 0; t.res.fuel = 0; }
                n++;
            }
        }
        sfx.playRadioAck(n ? 'select' : 'alert');
        if (toRes) this.showRadio(`🚚 ${n} TRUCK(S) IN RESOURCE MODE — HAULING SCRAP & OIL (SUPPLIES ABOARD STAY SEALED). LOAD [L] · UNLOAD [Y] AT A STORAGE NODE, RIGHT-CLICK SALVAGE TO RECOVER IT.`);
        else this.showRadio(refused ? `🚚 ${refused} TRUCK(S) STILL CARRY SCRAP / OIL — UNLOAD AT A STORAGE NODE BEFORE RETURNING TO SUPPLY MODE.${n ? ` ${n} SWITCHED.` : ''}`
                                    : `📦 ${n} TRUCK(S) BACK IN SUPPLY MODE.`);
        this.resBump();
        this.updateSelectionUI();
        this.updateCommandGrid();
    },
    cycleResMix(trucks) {
        const order = ['both', 'scrap', 'fuel'];
        const list = (trucks || []).filter(t => this.isResTruck(t));
        if (!list.length) return;
        const next = order[(order.indexOf(list[0].resMix || 'both') + 1) % order.length];
        for (const t of list) t.resMix = next;
        sfx.playRadioAck('select');
        this.showRadio(`🚚 LOADING: ${next === 'both' ? 'SCRAP & OIL' : (next === 'scrap' ? 'SCRAP ONLY' : 'OIL ONLY')}.`);
        this.updateSelectionUI(); this.updateCommandGrid();
    },
    // nearest node a truck can load from / unload into
    resTruckNode(t, unload) {
        let best = null, bd = Infinity;
        for (const n of this.resNet().nodes) {
            const ok = unload ? ((t.res.scrap > 0 && this.holderRoom(n, 'scrap') > 0) || (t.res.fuel > 0 && this.holderRoom(n, 'fuel') > 0))
                              : (this.holderAvail(n, 'scrap') > 0.5 || this.holderAvail(n, 'fuel') > 0.5);
            if (!ok) continue;
            const d = Math.hypot(n.x - t.x, n.y - t.y);
            if (d < bd) { bd = d; best = n; }
        }
        return best;
    },
    commandResTruck(trucks, kind, node, queue = false) {
        const list = (trucks || []).filter(t => this.isResTruck(t));
        if (!list.length) return 0;
        let n = 0;
        n = this.issueOrders(list, (t) => {
            const target = node || this.resTruckNode(t, kind === 'resunload');
            return target ? { kind, targetId: target.id } : null;
        }, queue);
        sfx.playRadioAck(n ? 'confirm' : 'alert');
        if (!n) this.showRadio(kind === 'resunload' ? '🚚 NOTHING TO UNLOAD, OR NO STORAGE NODE HAS ROOM.' : '🚚 NO STORAGE NODE HAS SCRAP / OIL TO LOAD (OR THE TRUCK IS FULL).');
        else this.showRadio(kind === 'resunload' ? `🚚 ${n} TRUCK(S) UNLOADING AT THE STORAGE NODE.` : `🚚 ${n} TRUCK(S) LOADING AT THE STORAGE NODE.`);
        return n;
    },

    // called from updateSupplyVehicle for a truck in Resource Mode (every supply behaviour is off). true = order running
    updateResTruck(sv, dt) {
        if (!sv.res) sv.res = { scrap: 0, fuel: 0 };
        if (sv.state === 'resload' || sv.state === 'resunload') {
            const node = this.getEntityById(sv.targetId);
            if (!node || !this.isStorageNode(node)) { sv.state = 'idle'; sv.targetId = null; return true; }
            const reach = sv.radius + (node.radius || 30) + RES_LOGI.truckReach;
            if (Math.hypot(node.x - sv.x, node.y - sv.y) > reach) { this.moveEntityToward(sv, node.x, node.y, dt); return true; }
            sv.vx = 0; sv.vy = 0; if (sv.speed !== undefined) sv.curSpeed = 0;
            const amt = RES_LOGI.truckRate * dt;
            let moved = 0;
            if (sv.state === 'resload') {
                const mix = sv.resMix || 'both';
                const keys = mix === 'both' ? RES_KEYS : [mix];
                const avail = {}; for (const k of keys) avail[k] = this.holderAvail(node, k);
                const live = keys.filter(k => avail[k] > 1e-6);
                for (const k of live) {
                    const q = Math.min(amt / live.length, avail[k], this.truckResRoom(sv));
                    if (q <= 0) continue;
                    const got = this.holderTakeRaw(node, k, q);
                    sv.res[k] += got; moved += got;
                }
                sv._resMoved = (sv._resMoved || 0) + moved;
                if (moved <= 1e-6) {
                    const full = this.truckResRoom(sv) < 0.5;
                    this.showRadio(`🚚 ${sv.name.toUpperCase()} LOADED — ${Math.round(sv.res.scrap)} SCRAP, ${Math.round(sv.res.fuel)} OIL ABOARD (${full ? 'TRUCK FULL' : 'NODE EMPTY'}).`);
                    sv.state = 'idle'; sv.targetId = null; sv._resMoved = 0;
                }
            } else {
                for (const k of RES_KEYS) {
                    const q = Math.min(amt / 2 + (sv.res[k === 'scrap' ? 'fuel' : 'scrap'] > 0 ? 0 : amt / 2), sv.res[k] || 0);
                    if (q <= 0) continue;
                    const put = this.holderPut(node, k, q);
                    sv.res[k] -= put; moved += put;
                    if (sv.res[k] < 1e-6) sv.res[k] = 0;
                }
                if (moved > 0) this.statAdd('resTransported', moved);
                if (moved <= 1e-6) {
                    const left = this.truckResLoad(sv);
                    this.showRadio(left >= 0.5 ? `🚚 ${sv.name.toUpperCase()}: STORAGE FULL — ${Math.round(sv.res.scrap)} SCRAP, ${Math.round(sv.res.fuel)} OIL STILL ABOARD.` : `🚚 ${sv.name.toUpperCase()} UNLOADED.`);
                    sv.state = 'idle'; sv.targetId = null;
                }
            }
            if (moved > 0) this.resBump();
            if (this.selectedIds.has(sv.id)) this.refreshLiveStatus();
            return true;
        }
        if (sv.state === 'respickup') {
            const drop = this.getEntityById(sv.targetId);
            if (!drop || drop._removed || drop.category !== 'resdrop') { sv.state = 'idle'; sv.targetId = null; return true; }
            if (Math.hypot(drop.x - sv.x, drop.y - sv.y) > sv.radius + drop.radius + 30) { this.moveEntityToward(sv, drop.x, drop.y, dt); return true; }
            sv.vx = 0; sv.vy = 0;
            const amt = RES_LOGI.truckRate * dt;
            let moved = 0;
            for (const k of RES_KEYS) {
                const q = Math.min(amt / 2 + ((drop.res[k === 'scrap' ? 'fuel' : 'scrap'] || 0) > 0 ? 0 : amt / 2), drop.res[k] || 0, this.truckResRoom(sv));
                if (q <= 0) continue;
                drop.res[k] -= q; sv.res[k] += q; moved += q;
                if (drop.res[k] < 1e-6) drop.res[k] = 0;
            }
            if (moved > 0) this.resBump();   // salvage was counted as collected when it first came in
            if ((drop.res.scrap || 0) + (drop.res.fuel || 0) < 0.5) {
                // crumbs under half a unit go with the last load
                sv.res.scrap += drop.res.scrap || 0; sv.res.fuel += drop.res.fuel || 0;
                drop.res.scrap = 0; drop.res.fuel = 0;
                this.removeEntityQuiet(drop);
                this.showRadio(`🚚 ${sv.name.toUpperCase()} RECOVERED THE SALVAGE — ${Math.round(sv.res.scrap)} SCRAP, ${Math.round(sv.res.fuel)} OIL ABOARD.`);
                sv.state = 'idle'; sv.targetId = null;
            } else if (moved <= 1e-6) {
                this.showRadio(`🚚 ${sv.name.toUpperCase()} IS FULL — UNLOAD AT A STORAGE NODE, THEN RECOVER THE REST.`);
                sv.state = 'idle'; sv.targetId = null;
            }
            if (this.selectedIds.has(sv.id)) this.refreshLiveStatus();
            return true;
        }
        return false;
    },

    // ================================================================== interface ===============================
    storageSpriteKey(b) { const t = b.tier || 0; return t >= 2 ? 'bld_storage_t2' : (t === 1 ? 'bld_storage_t1' : 'bld_storage'); },

    // live status lines (hud.js refreshLiveStatus): compact essentials + DETAILS (class xd)
    resStatusParts(ent) {
        const P = [], n = (v) => Math.floor(v || 0);
        if (!ent || ent.faction !== 'player') return P;
        // a storage node: its own stock / capacity, its network's totals, collectors, reservations
        if (this.isStorageNode(ent) && ent.type !== 'supplydepot') {   // owner request (V15): a Supply Storage Depot shows its supply instead (supply-economy.js)
            const cap = this.storageCap(ent), net = this.netOfNode(ent), T = net ? this.netTotals(net) : null;
            const resv = this.resReservedOn(ent);
            const tierTxt = ent.type === 'storage' ? this.tierChip(ent.tier || 0, STORAGE_UPGRADES.length) : '';
            P.push(`<span style="color:#f2cc60">📦 STORED ${n(ent.res && ent.res.scrap)}/${cap.scrap} SCRAP · ${n(ent.res && ent.res.fuel)}/${cap.fuel} OIL</span>` + tierTxt);
            if (ent.resReserve && (ent.resReserve.scrap > 0.5 || ent.resReserve.fuel > 0.5)) P.push(`<span style="color:#d2a8ff">🗄 RESERVE (OLD SAVE): ${n(ent.resReserve.scrap)} SCRAP · ${n(ent.resReserve.fuel)} OIL — SPENDABLE, NOT REFILLED</span>`);
            if (T) P.push(`<span style="color:#7ee787">🔗 NETWORK (${net.nodes.length} NODE${net.nodes.length > 1 ? 'S' : ''}): ${n(T.scrap)}/${T.capScrap} SCRAP · ${n(T.fuel)}/${T.capFuel} OIL</span>`);
            const cols = this.entities.filter(b => b.category === 'building' && b.faction === 'player' && this.isResourceProducer(b) && !b.underConstruction && net && this.resNetsAt(b.x, b.y, this.resPad(b)).includes(net));
            P.push(`<span class="cmp" style="color:#8b949e">⛏ ${cols.length} COLLECTOR${cols.length === 1 ? '' : 'S'}</span>`);
            P.push(`<span class="xd" style="color:#8b949e">⛏ ${cols.length} CONNECTED COLLECTOR${cols.length === 1 ? '' : 'S'} · RANGE ${Math.round(this.storageRange(ent) / TILE_SIZE)} TILES${T ? ` · NETWORK FREE TO SPEND: ${n(T.availScrap)} SCRAP, ${n(T.availFuel)} OIL` : ''}${resv.scrap > 0.5 || resv.fuel > 0.5 ? ` · RESERVED FOR DELIVERIES: ${n(resv.scrap)} SCRAP, ${n(resv.fuel)} OIL` : ''}${ent.type === 'storage' && (ent.tier || 0) < STORAGE_UPGRADES.length ? ` · UPGRADE [U]: ${STORAGE_UPGRADES[ent.tier || 0].name.toUpperCase()} (${STORAGE_UPGRADES[ent.tier || 0].capScrap} / ${STORAGE_UPGRADES[ent.tier || 0].capFuel})` : ''}</span>`);
        }
        // a producer: connection state
        if (ent.category === 'building' && this.isResourceProducer(ent) && !ent.underConstruction) {
            const st = this.producerLinkStatus(ent);
            P.push(st === 'ok' ? '<span style="color:#3fb950">🔗 STORAGE CONNECTED</span>' : (st === 'full' ? '<span style="color:#ffa657">⚠ STORAGE FULL — PRODUCTION PAUSED</span>' : '<span style="color:#f85149">⚠ NO STORAGE CONNECTION — NOT PRODUCING</span>'));
        }
        // anything waiting for an engineer delivery
        if (ent.category === 'building' && ent.matJob) {
            const job = this.resJob(ent.matJob), sh = job && job.shares[ent.id];
            if (sh) {
                const car = this.jobCarrier(job);
                const phase = !car ? 'WAITING FOR AN ENGINEER' : (job.legs.length ? `${car.name.toUpperCase()} FETCHING THE MATERIALS` : `${car.name.toUpperCase()} BRINGING THEM`);
                P.push(`<span style="color:#ffa657">🚚 ${ent.underConstruction ? 'MATERIALS' : 'UPGRADE MATERIALS'}: ${n(sh.s)} SCRAP${sh.f ? `, ${n(sh.f)} OIL` : ''} — ${phase}</span>`);
            }
        }
        // an engineer carrying materials
        if (ent.type === 'engineer' && ent.res && (ent.res.scrap > 0.5 || ent.res.fuel > 0.5 || ent.carryJob)) {
            const job = this.resJob(ent.carryJob);
            const t = job ? this.getEntityById(job.order[0]) : null;
            P.push(`<span style="color:#f2cc60">🎒 CARRYING ${n(ent.res.scrap)} SCRAP · ${n(ent.res.fuel)} OIL${job ? ` FOR ${t ? t.name.toUpperCase() : 'A DELIVERY'}${job.legs.length ? ` (${job.legs.length} PICK-UP${job.legs.length > 1 ? 'S' : ''} LEFT)` : ''}` : ' (SPARE — RETURNING TO STORAGE WHEN IDLE)'}</span>`);
        }
        if (ent.state === 'matrun') P.push('<span style="color:#ffa657">🚚 MATERIAL DELIVERY FOR AN UPGRADE</span>');
        if (ent.state === 'matreturn') P.push('<span style="color:#7ee787">↩ RETURNING SPARE MATERIALS TO STORAGE</span>');
        // supply trucks: the cargo mode
        if (ent.supply && ent.category === 'vehicle') {
            if (ent.cargoMode === 'resource') {
                const r = ent.res || { scrap: 0, fuel: 0 };
                const what = ent.state === 'resload' ? ' · LOADING' : (ent.state === 'resunload' ? ' · UNLOADING' : (ent.state === 'respickup' ? ' · RECOVERING SALVAGE' : ''));
                P.push(`<span style="color:#f2cc60">🚚 RESOURCE MODE: ${n(r.scrap)} SCRAP · ${n(r.fuel)} OIL (${n(r.scrap + r.fuel)}/${this.truckResCap(ent)})${what}</span>`);
                P.push(`<span class="xd" style="color:#8b949e">LOADS ${(ent.resMix || 'both') === 'both' ? 'SCRAP & OIL' : ((ent.resMix === 'scrap') ? 'SCRAP ONLY' : 'OIL ONLY')} · SUPPLIES ABOARD SEALED (${Math.round(this.cargoWeight(ent))}/${ent.cargoCapacity} SUPPLY) · ENGINEERS MAY TAKE MATERIALS FROM IT</span>`);
            } else P.push('<span class="cmp" style="color:#8b949e">📦 SUPPLY MODE</span>');
        }
        return P;
    },

    // right-click helpers (commands.js): a storage node / salvage / a truck under the cursor for the selected forces.
    // Returns true when the click was used.
    resRightClick(units, target, queue) {
        if (!target) return false;
        const trucks = units.filter(u => u.supply);
        const resTrucks = trucks.filter(u => this.isResTruck(u));
        if (target.category === 'resdrop') {
            if (resTrucks.length) {
                const n = this.issueOrders(resTrucks, { kind: 'respickup', targetId: target.id }, queue);
                sfx.playRadioAck('confirm');
                this.showRadio(`🚚 ${n} TRUCK(S) RECOVERING THE SALVAGE (${Math.round(target.res.scrap)} SCRAP, ${Math.round(target.res.fuel)} OIL).`);
                return true;
            }
            if (trucks.length) { sfx.playRadioAck('alert'); this.showRadio('🚚 SWITCH THE TRUCK TO RESOURCE MODE [G] TO RECOVER SALVAGE.'); return true; }
            this.showRadio('SALVAGE CAN ONLY BE RECOVERED BY A SUPPLY TRUCK IN RESOURCE MODE.');
            return false;   // the other units just move there
        }
        if (this.isStorageNode(target) && target.type !== 'supplydepot') {   // owner request (V15): a Supply Storage Depot holds no Scrap / Oil
            let used = false;
            if (resTrucks.length) {
                const unl = resTrucks.filter(t => this.truckResLoad(t) >= 0.5), load = resTrucks.filter(t => this.truckResLoad(t) < 0.5);
                if (unl.length) this.commandResTruck(unl, 'resunload', target, queue);
                if (load.length) this.commandResTruck(load, 'resload', target, queue);
                used = true;
            }
            const carriers = units.filter(u => u.type === 'engineer' && !u.carryJob && u.res && (u.res.scrap || 0) + (u.res.fuel || 0) >= 0.5);
            for (const e of carriers) { this.clearOrders(e); e._resStop = false; this.startMatReturn(e, target); used = true; }
            if (carriers.length) this.showRadio(`🏗 ${carriers.length} ENGINEER(S) RETURNING THEIR MATERIALS TO ${target.name.toUpperCase()}.`);
            return used;
        }
        return false;
    }
});
