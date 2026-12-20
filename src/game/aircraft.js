'use strict';
// Helicopter landing / takeoff, rope pickup & rappelling, airbase storage
defineGameMethods({
    // ========================================================================
    // UPDATE 5: HELICOPTER LANDING / TAKEOFF / RAPPEL & AIRBASE STORAGE
    // ========================================================================
    canLandAt(x, y) {
        return this.isSpotWalkable(x, y, []);
    },

    startLanding(h) {
        if (!h.canFly || !HELI_TYPES.has(h.type) || h.landed || h.flightTransition > 0 || h.spinOut) return false;   // V15: no control while spinning out
        if (this.samAirBlock(h, true)) return false;   // V14 fix: no landing in SAM-defended New Jersey airspace
        if (!this.canLandAt(h.x, h.y)) {
            sfx.playRadioAck('alert');
            this.showRadio(`${h.name.toUpperCase()}: NO CLEAR LANDING ZONE (BUILDING/RUBBLE/WATER BELOW) — MOVE OVER OPEN GROUND.`);
            return false;
        }
        h.flightTransition = 1.2;
        h.flightDir = -1;
        h.state = 'idle';
        h.targetPos = null;
        h.targetId = null;
        h.rappelAll = false;
        if (this.isWorldPointVisible(h.x, h.y)) sfx.playRotorTransition(false);
        return true;
    },

    startTakeoff(h) {
        if (!h.canFly || !h.landed || h.flightTransition > 0) return false;
        // V11.6: an empty tank cannot lift off (it used to take off and crash the same frame)
        if (this.heliFuelEmpty(h)) {
            sfx.playRadioAck('alert');
            this.showRadio(`⛽ ${h.name.toUpperCase()} HAS NO FUEL — CANNOT TAKE OFF. SEND A SUPPLY VEHICLE.`);
            return false;
        }
        h.landed = false;
        h.isAir = true;
        h.flightTransition = 1.2;
        h.flightDir = 1;
        if (this.isWorldPointVisible(h.x, h.y)) sfx.playRotorTransition(true);
        return true;
    },

    heliFuelEmpty(h) { return !!(this.settings.fuel && h.fuelMax && h.fuel <= 0); },

    // V11.6: a normal move order given to a helicopter that is on the ground (or still setting down) lifts it off
    // automatically — the existing takeoff transition runs first (updateFlight keeps the aircraft in place meanwhile),
    // then the ordinary 'move' state flies it to the destination. A landing in progress is reversed from its current
    // altitude instead of finishing first. Returns false when the helicopter cannot fly (no fuel) — the order is then
    // refused and the helicopter simply stays landed. `_autoTakeoff` lets STOP set it back down if it is issued before
    // the takeoff has finished.
    ensureAirborneForMove(h) {
        if (!h || !h.canFly || !HELI_TYPES.has(h.type)) return !(h && h.landed);
        if (h.flightTransition > 0 && h.flightDir < 0) {
            if (this.heliFuelEmpty(h)) return false;
            h.flightDir = 1;
            h.flightTransition = Math.max(0.05, 1.2 - h.flightTransition);
            h.landed = false; h.isAir = true;
            h._autoTakeoff = true;
            if (this.isWorldPointVisible(h.x, h.y)) sfx.playRotorTransition(true);
            return true;
        }
        if (!h.landed) return true;
        if (!this.startTakeoff(h)) return false;
        h._autoTakeoff = true;
        return true;
    },

    // V11.6: STOP during an automatic takeoff (before it is airborne) sets the helicopter back down where it stood
    abortAutoTakeoff(h) {
        if (!h || !h._autoTakeoff || !(h.flightTransition > 0) || h.flightDir !== 1) return false;
        h._autoTakeoff = false;
        h.flightDir = -1;
        h.flightTransition = Math.max(0.05, 1.2 - h.flightTransition);
        if (this.isWorldPointVisible(h.x, h.y)) sfx.playRotorTransition(false);
        return true;
    },

    // ========================================================================
    // UPDATE 6: HELICOPTER ROPE PICKUP (one soldier at a time, helicopter stays airborne)
    // ========================================================================
    // Update 10.1 fix: seats taken by one passenger (a carried vehicle takes several) and by a whole passenger list
    // V13: a HAVOC Marine takes 2 seats (UNIT_DEFS seats); every other soldier 1
    passengerSlots(p) { return p && p.category === 'vehicle' ? (TRANSPORT_SLOTS[p.type] || 10) : ((p && UNIT_DEFS[p.type] && UNIT_DEFS[p.type].seats) || 1); },
    passengerLoad(veh) { let n = 0; if (veh && veh.passengers) for (const p of veh.passengers) n += this.passengerSlots(p); return n; },
    isTransportVehicle(v) { return !!(v && v.category === 'vehicle' && VEHICLE_DEFS[v.type] && VEHICLE_DEFS[v.type].transport); },

    heliSeatsFree(h) {
        const pending = (h.hoisting ? this.passengerSlots(this.getEntityById(h.hoisting.id)) : 0);   // V13: the soldier on the rope (2 for a HAVOC Marine)
        return Math.max(0, (h.capacity || 0) - this.passengerLoad(h) - pending);
    },

    orderHoistToHeli(infantry, h) {
        // V13: counted in seats (a HAVOC Marine needs 2)
        const heading = this.entities.filter(e => e.category === 'unit' && (e.state === 'hoist' || e.state === 'hoistwait') && e.targetId === h.id && !infantry.includes(e)).reduce((n, e) => n + this.passengerSlots(e), 0);
        let open = Math.max(0, this.heliSeatsFree(h) - heading);
        if (open <= 0) {
            sfx.playRadioAck('alert');
            this.showRadio(`${h.name.toUpperCase()} IS AT FULL CAPACITY (${this.passengerLoad(h)}/${h.capacity}).`);
            return;
        }
        const go = [];
        for (const u of infantry) { const s = this.passengerSlots(u); if (s <= open) { go.push(u); open -= s; } }
        if (!go.length) { sfx.playRadioAck('alert'); this.showRadio(`${h.name.toUpperCase()}: NOT ENOUGH FREE SEATS (${this.passengerLoad(h)}/${h.capacity}).`); return; }
        go.forEach(u => { u.state = 'hoist'; u.targetId = h.id; u.targetPos = null; u.holdPosition = false; });
        this.pings.push({ x: h.x, y: h.y, color: '#58a6ff', life: 0.6 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🪢 ${go.length} TROOP(S) MOVING UNDER ${h.name.toUpperCase()} — WINCHING UP ONE AT A TIME` + (infantry.length > go.length ? ` (${infantry.length - go.length} LEFT BEHIND — NO SEATS).` : '.'));
    },

    // Queue a specific soldier for pickup; the helicopter with a free seat closest to them flies over
    queueHoistPickup(helis, unit) {
        if (helis.some(h => h.pickupQueue && h.pickupQueue.includes(unit.id))) return;
        const queuedSeats = (h) => (h.pickupQueue || []).reduce((n, id) => n + this.passengerSlots(this.getEntityById(id)), 0);   // V13: seats, not heads
        const avail = helis.filter(h => !h.landed && this.heliSeatsFree(h) - queuedSeats(h) >= this.passengerSlots(unit));
        if (avail.length === 0) {
            sfx.playRadioAck('alert');
            const landed = helis.some(h => h.landed);
            this.showRadio(landed ? 'HELICOPTER IS LANDED — ORDER TROOPS TO BOARD IT, OR TAKE OFF [O] TO USE THE ROPE.' : 'NO FREE SEATS ON THE SELECTED HELICOPTER(S) — CAPACITY REACHED.');
            return;
        }
        avail.sort((a, b) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(b.x - unit.x, b.y - unit.y));
        const h = avail[0];
        h.pickupQueue = h.pickupQueue || [];
        h.pickupQueue.push(unit.id);
        if (h.state === 'move') { h.state = 'idle'; h.targetPos = null; }
        unit.state = 'hoistwait';
        unit.targetId = h.id;
        unit.targetPos = null;
        this.pings.push({ x: unit.x, y: unit.y, color: '#58a6ff', life: 0.6 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🪢 ${h.name.toUpperCase()} INBOUND TO WINCH UP ${unit.name.toUpperCase()} (${h.pickupQueue.length} IN QUEUE, ${h.passengers.length}/${h.capacity} ABOARD).`);
    },

    // Soldier side: walk under the helicopter (hoist) or hold still for it (hoistwait). Returns true while busy.
    updateHoistTrooper(u, dt) {
        const h = this.getEntityById(u.targetId);
        if (!h || !h.canFly || h._removed) { u.state = 'idle'; u.targetId = null; return false; }
        if (h.landed) {
            // the helicopter set down: fall back to ordinary boarding
            u.state = 'board';
            return false;
        }
        if (u.state === 'hoistwait') {
            if (!h.pickupQueue || !h.pickupQueue.includes(u.id)) { u.state = 'idle'; u.targetId = null; return false; }
            return true; // hold position so the pilot can find us
        }
        if (this.heliSeatsFree(h) <= 0 && !(h.hoisting && h.hoisting.id === u.id)) { u.state = 'idle'; u.targetId = null; return false; }
        const d = Math.hypot(h.x - u.x, h.y - u.y);
        if (d > 16) this.moveEntityToward(u, h.x, h.y, dt);
        return true;
    },

    // Helicopter side. Returns true while busy hovering for / flying to a pickup.
    updateHoist(h, dt) {
        if (!h.capacity || PLANE_TYPES.has(h.type)) return false;
        // V14 fix: no rope pickups in SAM-defended New Jersey airspace (a running winch is cut, the queue dropped)
        if (this.samAirBlock(h) && (h.hoisting || (h.pickupQueue && h.pickupQueue.length))) {
            const ids = (h.pickupQueue || []).concat(h.hoisting ? [h.hoisting.id] : []);
            ids.forEach(id => { const w = this.getEntityById(id); if (w && w.targetId === h.id) { w.state = 'idle'; w.targetId = null; w.hoistTimer = 0; } });
            h.hoisting = null; h.pickupQueue = [];
            this.samAirBlock(h, true);
            return false;
        }
        if (h.hoisting) {
            const u = this.getEntityById(h.hoisting.id);
            const lost = !u || u._removed || h.landed || h.flightTransition > 0 || Math.hypot(u.x - h.x, u.y - h.y) > 80;
            if (lost) {
                if (u) { u.hoistTimer = 0; u.state = 'idle'; u.targetId = null; }
                h.hoisting = null;
                return false;
            }
            h.hoisting.t -= dt;
            u.hoistTimer = Math.max(0.0001, h.hoisting.t);
            u.hoistFromX = h.x;
            u.hoistFromY = h.y;
            if (h.hoisting.t <= 0) this.completeHoist(h, u);
            return true; // hover in place while the winch runs
        }
        if (h.landed || h.flightTransition > 0) return false;
        // a player move / store order cancels outstanding rope pickups
        if (h.pickupQueue && h.pickupQueue.length && (h.state === 'move' || h.state === 'tostore')) {
            h.pickupQueue.forEach(id => { const w = this.getEntityById(id); if (w && w.state === 'hoistwait') { w.state = 'idle'; w.targetId = null; } });
            h.pickupQueue = [];
        }
        if (this.heliSeatsFree(h) <= 0) {
            if (h.pickupQueue && h.pickupQueue.length) {
                h.pickupQueue.forEach(id => { const w = this.getEntityById(id); if (w && w.targetId === h.id) { w.state = 'idle'; w.targetId = null; } });
                h.pickupQueue = [];
                this.showRadio(`${h.name.toUpperCase()} FULL (${this.passengerLoad(h)}/${h.capacity}) — REMAINING PICKUPS CANCELLED.`);
            }
            return false;
        }
        // player-chosen pickups first (in order)
        while (h.pickupQueue && h.pickupQueue.length) {
            const u = this.getEntityById(h.pickupQueue[0]);
            if (!u || u._removed || u.faction !== 'player' || u.category !== 'unit') { h.pickupQueue.shift(); continue; }
            if (this.heliSeatsFree(h) < this.passengerSlots(u)) { h.pickupQueue.shift(); if (u.targetId === h.id) { u.state = 'idle'; u.targetId = null; } continue; }   // V13: no room for a 2-seat Marine
            const d = Math.hypot(u.x - h.x, u.y - h.y);
            if (d <= 22) { h.pickupQueue.shift(); this.startHoist(h, u); return true; }
            this.moveEntityToward(h, u.x, u.y, dt);
            return true;
        }
        // soldiers who walked under the helicopter themselves
        let cand = null, cd = Infinity;
        this.forEachInRadius(h.x, h.y, h.radius + 22, (e) => {
            if (e.state !== 'hoist' || e.targetId !== h.id || e.hoistTimer > 0) return;
            if (this.heliSeatsFree(h) < this.passengerSlots(e)) return;   // V13
            const d = Math.hypot(e.x - h.x, e.y - h.y);
            if (d <= h.radius + 18 && d < cd) { cd = d; cand = e; }
        });
        if (cand) { this.startHoist(h, cand); return true; }
        return false;
    },

    startHoist(h, u) {
        h.hoisting = { id: u.id, t: HOIST_TIME };
        u.hoistTimer = HOIST_TIME;
        u.hoistFromX = h.x;
        u.hoistFromY = h.y;
        u.hoistStartX = u.x;
        u.hoistStartY = u.y;
        u.state = 'hoisting';
        u.targetId = h.id;
        if (this.isWorldPointVisible(h.x, h.y)) sfx.playRappel();
    },

    completeHoist(h, u) {
        h.hoisting = null;
        u.hoistTimer = 0;
        if (this.passengerLoad(h) + this.passengerSlots(u) > h.capacity || h.passengers.includes(u)) { u.state = 'idle'; u.targetId = null; return; }   // V13: seats of THIS soldier
        const idx = this.entities.indexOf(u);
        if (idx !== -1) this.entities.splice(idx, 1);
        u._removed = true;
        u.state = 'idle';
        u.targetId = null;
        u.targetPos = null;
        this.selectedIds.delete(u.id);
        h.passengers.push(u);
        this.particles.push({ x: h.x - 10, y: h.y - 22, vy: -14, text: `🪢 ${this.passengerLoad(h)}/${h.capacity}`, color: '#a5d6ff', life: 1.1, maxLife: 1.1 });
        this.recalcPopulation();
        if (this.selectedIds.has(h.id)) this.updateSelectionUI();
        else this.updateSelectionUI();
    },

    // Returns true while the aircraft is busy landing/taking off
    updateFlight(h, dt) {
        if (h.flightTransition > 0) {
            h.flightTransition = Math.max(0, h.flightTransition - dt);
            const k = h.flightTransition / 1.2;
            h.altitude = h.flightDir < 0 ? k : 1 - k;
            if (h.flightTransition === 0) {
                h._autoTakeoff = false;   // V11.6
                if (h.flightDir < 0) {
                    h.landed = true;
                    h.isAir = false;
                    h.altitude = 0;
                    this.showRadio(`🛬 ${h.name.toUpperCase()} LANDED — TROOPS CAN BOARD/EXIT. ENGINES IDLE (NO FUEL USE).`);
                } else {
                    h.altitude = 1;
                    this.showRadio(`🛫 ${h.name.toUpperCase()} AIRBORNE.`);
                }
                if (this.selectedIds.has(h.id)) this.updateSelectionUI();
            }
            return true;
        }
        if (h.rappelAll) {
            if (h.landed || h.passengers.length === 0) { h.rappelAll = false; }
            else if (this.samAirBlock(h, true)) { h.rappelAll = false; }   // V14 fix: no fast-roping over New Jersey
            else {
                h.rappelCooldown = (h.rappelCooldown || 0) - dt;
                if (h.rappelCooldown <= 0) {
                    h.rappelCooldown = 1.1;
                    this.rappelPassenger(h, 0);
                }
            }
        }
        // Update 6: rope pickups (never while fast-roping troops out)
        if (!h.rappelAll && this.updateHoist(h, dt)) return true;
        return false;
    },

    rappelPassenger(h, idx) {
        if (!h.passengers || idx < 0 || idx >= h.passengers.length) return;
        if (this.samAirBlock(h, true)) { h.rappelAll = false; return; }   // V14 fix
        // Update 10.1 fix: vehicles can't fast-rope — pick the next soldier instead, or stop if only vehicles are aboard
        if (h.passengers[idx].category === 'vehicle') {
            idx = h.passengers.findIndex(p => p.category !== 'vehicle');
            if (idx === -1) { h.rappelAll = false; this.showRadio(`🚁 ${h.name.toUpperCase()}: VEHICLES CAN ONLY BE UNLOADED ON THE GROUND — LAND [O] FIRST.`); return; }
        }
        const [p] = h.passengers.splice(idx, 1);
        const taken = this.entities.filter(e => e.category === 'unit' && Math.hypot(e.x - h.x, e.y - h.y) < 140).map(e => ({ x: e.x, y: e.y }));
        const spot = this.findEjectSpot(h, taken, idx + taken.length);
        p.x = spot.x;
        p.y = spot.y;
        p.rappelTimer = 1.0;
        p.rappelFromX = h.x;
        p.rappelFromY = h.y;
        p.state = 'idle';
        p.targetId = null;
        p.targetPos = null;
        p.orders = [];
        p._removed = false;
        this.entities.push(p);
        if (this.isWorldPointVisible(h.x, h.y)) sfx.playRappel();
        this.recalcPopulation();
        if (this.selectedIds.has(h.id)) this.updateSelectionUI();
    },

    airbaseSlotPos(ab, isPlane, i) {
        return isPlane ? { x: ab.x - 40 + 40 * i, y: ab.y + 34 } : { x: ab.x - 40 + 40 * i, y: ab.y - 30 };
    },

    airbaseReserved(ab, isPlane) {
        const stored = isPlane ? ab.storedPlanes.length : ab.storedHelis.length;
        const enRoute = this.entities.filter(e => e.state === 'tostore' && e.targetId === ab.id && PLANE_TYPES.has(e.type) === isPlane).length;
        return stored + enRoute;
    },

    orderStoreAircraft(aircraft, ab, queue = false) {
        let sent = 0, refused = 0;
        aircraft.forEach(a => {
            const isPlane = PLANE_TYPES.has(a.type);
            if (a.state === 'tostore' && a.targetId === ab.id) { sent++; return; }
            if (this.airbaseReserved(ab, isPlane) >= 3) { refused++; return; }
            // Update 10: goes through the command queue (Shift appends the store run)
            this.issueOrders([a], { kind: 'tostore', targetId: ab.id }, queue);
            sent++;
        });
        this.pings.push({ x: ab.x, y: ab.y, color: '#a5d6ff', life: 0.7 });
        sfx.playRadioAck(sent ? 'confirm' : 'alert');
        this.showRadio(`🛬 ${sent} AIRCRAFT RETURNING TO AIRBASE FOR STORAGE` + (refused ? ` — ${refused} REFUSED: ${ab.storedHelis.length >= 3 || ab.storedPlanes.length >= 3 ? 'STORAGE FULL' : 'NO FREE SLOT'} (MAX 3 HELICOPTERS + 3 PLANES).` : '.'));
    },

    updateStoreRun(a, dt) {
        const ab = this.getEntityById(a.targetId);
        if (!ab || ab.type !== 'airbase' || ab.underConstruction) { a.state = 'idle'; a.targetId = null; return; }
        if (a.landed) { this.startTakeoff(a); return; }
        if (a.flightTransition > 0) return;
        const isPlane = PLANE_TYPES.has(a.type);
        const list = isPlane ? ab.storedPlanes : ab.storedHelis;
        if (list.length >= 3) {
            a.state = 'idle'; a.targetId = null;
            this.showRadio(`AIRBASE ${isPlane ? 'RUNWAY' : 'HELIPADS'} FULL (3/3) — ${a.name.toUpperCase()} CANNOT BE STORED.`);
            return;
        }
        const pos = this.airbaseSlotPos(ab, isPlane, list.length);
        if (Math.hypot(pos.x - a.x, pos.y - a.y) > 14) {
            this.moveEntityToward(a, pos.x, pos.y, dt);
            return;
        }
        // Touchdown: disembark any passengers beside the base, then park the aircraft
        if (a.passengers && a.passengers.length) {
            const taken = [];
            a.passengers.forEach((p, i) => {
                const spot = this.findEjectSpot(ab, taken, i);
                taken.push(spot);
                p.x = spot.x; p.y = spot.y; p.state = 'idle'; p.targetId = null; p.targetPos = null; p.orders = []; p._removed = false;
                this.entities.push(p);
            });
            a.passengers = [];
        }
        this.removeEntityQuiet(a);
        a.state = 'stored';
        a.targetId = null;
        a.targetPos = null;
        a.landed = false;
        a.flightTransition = 0;
        a.burstLeft = 0;
        if (this.isBomber(a)) { a.volley = null; a.bombRun = null; a.orders = []; }   // V13: nothing is released on the runway
        list.push(a);
        if (this.isWorldPointVisible(ab.x, ab.y)) sfx.playRotorTransition(false);
        this.showRadio(`🅿 ${a.name.toUpperCase()} STORED AT AIRBASE (${isPlane ? 'RUNWAY' : 'HELIPAD'} ${list.length}/3) — REFUELING.`);
        this.recalcPopulation();
        this.updateSelectionUI();
    },

    deployStoredAircraft(ab, isPlane, i) {
        const list = isPlane ? ab.storedPlanes : ab.storedHelis;
        const a = list[i];
        if (!a) return;
        list.splice(i, 1);
        const pos = this.airbaseSlotPos(ab, isPlane, i);
        a.x = pos.x;
        a.y = pos.y;
        a.state = 'move';
        a.targetPos = { x: pos.x + (isPlane ? 140 : 0), y: pos.y - 110 };
        a.targetId = null;
        a.orders = [];
        a.orbit = null; a.run = null; a.bank = 0;
        a._removed = false;
        a.isAir = true;
        a.landed = false;
        if (HELI_TYPES.has(a.type)) { a.altitude = 0; a.flightTransition = 1.2; a.flightDir = 1; }
        else { a.altitude = 1; a.flightTransition = 0; }
        a._lowFuelWarned = false;
        // V13: a Bomber leaving mid-load keeps what is already in its racks; the rest stays in storage. It takes off
        // low and climbs to the standard cruising altitude
        if (this.isBomber(a)) {
            this.bomberCancelJob(ab, a, true);
            a.altM = BOMBER_ALT.min; a.altTgt = BOMBER_ALT.start; a.volley = null; a.bombRun = null;
            if (this.payloadOpen && this.payloadOpen.bomberId === a.id) this.closePayloadManager();
        }
        this.entities.push(a);
        if (this.isWorldPointVisible(ab.x, ab.y)) sfx.playRotorTransition(true);
        this.showRadio(`🛫 ${a.name.toUpperCase()} DEPLOYED FROM AIRBASE (FUEL ${Math.round(a.fuel / a.fuelMax * 100)}%).`);
        this.recalcPopulation();
        this.updateSelectionUI();
    },

    // ========================================================================
    // V13: AIRBASE SERVICING — refuel, rearm and FULL repair
    // ========================================================================
    // Valid service state (never an aircraft merely flying past):
    //   • STORED at the Airbase (helipads / runway — the existing store run, right-click the Airbase), or
    //   • a helicopter LANDED on the Airbase's apron (LAND right beside it — within padMargin of its footprint); landed helicopters use the free helipads — stored
    //     helicopters + serviced landed ones never exceed the 3 helipads (nearest first)
    // Every AIRBASE_SERVICE.tick seconds each aircraft in service gets fuel (the Airbase's existing refuel rate), a slice
    // of each of ITS OWN ammunition types (up to its own maximum — never a type it does not carry) and hull repair, until
    // it is at 100% fuel, full ammunition and 100% HP. Everything is paid from the player's Scrap / Fuel at the prices the
    // game already uses: fuel & rounds at their AMMO_DEFS price (the Command Center refill price), hull at the
    // fortification-repair price per 1000 HP (FORT_REPAIR). Fractions are carried on the Airbase (`_svcS`, `_svcF`) and
    // only whole points are charged, and nothing is added that cannot be paid for → partial service when resources run
    // short, no duplication, no over-charge, several aircraft share one budget in a fixed order. What was added stays
    // added if the aircraft leaves early. Infinite Resources: the normal charge (the cheat tops the pools up).
    airbaseServiceList(ab) {
        const list = ab.storedHelis.concat(ab.storedPlanes);
        const freePads = Math.max(0, 3 - ab.storedHelis.length);
        if (freePads > 0) {
            const R = (ab.size || 4) * TILE_SIZE / 2 + AIRBASE_SERVICE.padMargin, landed = [];
            this.forEachInRadius(ab.x, ab.y, R + MAX_ENTITY_RADIUS, (e) => {
                if (e.faction !== 'player' || e.category !== 'vehicle' || !HELI_TYPES.has(e.type) || !e.landed || e._removed || e.hp <= 0) return;
                if (e.flightTransition > 0) return;   // still touching down / lifting off
                const d = Math.hypot(e.x - ab.x, e.y - ab.y);
                if (d <= R) landed.push([e, d]);
            });
            landed.sort((a, b) => a[1] - b[1]);
            for (let i = 0; i < landed.length && i < freePads; i++) list.push(landed[i][0]);
        }
        return list;
    },

    // what an aircraft still needs: { fuel, hp, ammo: {type: rounds} } (all >= 0)
    aircraftServiceNeeds(a) {
        const out = { fuel: 0, hp: 0, ammo: {}, any: false };
        if (a.fuelMax) out.fuel = Math.max(0, a.fuelMax - (a.fuel || 0));
        out.hp = Math.max(0, (a.maxHp || 0) - (a.hp || 0));
        if (a.ammoMax) for (const t in a.ammoMax) {
            if (t === 'bombs' && this.isBomber(a) && !this.airbaseServicesBombs(a)) continue;   // V13: special payloads are loaded only through MANAGE PAYLOAD
            const m = Math.max(0, a.ammoMax[t] - Math.floor((a.ammo && a.ammo[t]) || 0)); if (m > 0) out.ammo[t] = m;
        }
        out.any = out.fuel > 0.01 || out.hp > 0.01 || Object.keys(out.ammo).length > 0;
        return out;
    },

    updateAirbaseService(ab, dt) {
        ab._svcT = (ab._svcT || 0) - dt;
        if (ab._svcT > 1e-6) return;
        const step = AIRBASE_SERVICE.tick;
        ab._svcT = Math.max(0, ab._svcT + step);   // keep the remainder: exactly one tick per `step` seconds
        const SV = AIRBASE_SERVICE;
        let owS = ab._svcS || 0, owF = ab._svcF || 0;
        // V13 (resource storage): paid from the storage network connected to this Airbase
        const av = this.resAvailAt(ab);
        // affordable amount of something priced (ps, pf) per unit, given what is already owed this tick
        const afford = (want, ps, pf) => {
            let q = want;
            if (ps > 0) q = Math.min(q, Math.max(0, (av.scrap - owS) / ps));
            if (pf > 0) q = Math.min(q, Math.max(0, (av.fuel - owF) / pf));
            return q;
        };
        for (const a of this.airbaseServiceList(ab)) {
            if (a._svcFrame === this.frameStamp) continue;   // one Airbase per aircraft per tick
            a._svcFrame = this.frameStamp;
            const need = this.aircraftServiceNeeds(a);
            if (!need.any) { if (a._svc && a._svc.active) { a._svc.active = false; a._svc.done = true; if (!a._removed) this.showRadio(`🛠 ${a.name.toUpperCase()} FULLY SERVICED AT THE AIRBASE — FUEL, AMMUNITION & HULL 100%.`); } continue; }
            let short = false, did = false;
            // fuel (same rate the Airbase always refuelled at)
            if (need.fuel > 0) {
                const want = Math.min(need.fuel, SV.fuelRate * step), q = afford(want, 0, AMMO_DEFS.fuel.fuel);
                if (q < want - 1e-6) short = true;
                if (q > 0) { a.fuel = Math.min(a.fuelMax, a.fuel + q); owF += q * AMMO_DEFS.fuel.fuel; a._lowFuelWarned = false; did = true; }
            }
            // ammunition: every type this aircraft carries, a share of its own capacity per tick (whole rounds)
            for (const t in need.ammo) {
                const def = AMMO_DEFS[t] || { scrap: 0, fuel: 0 };
                const per = Math.max(1, Math.ceil(a.ammoMax[t] * step / SV.rearmTime));
                let want = Math.min(need.ammo[t], per);
                // V13: default bombs already in THIS Airbase's storage are loaded first (free — they were paid once)
                if (t === 'bombs' && this.isBomber(a)) {
                    const st = this.airbaseBombStore(ab), fs = Math.min(want, Math.floor(st.standard || 0));
                    if (fs > 0) { st.standard -= fs; a.ammo.bombs = Math.floor(a.ammo.bombs || 0) + fs; want -= fs; did = true; }
                    if (want <= 0) continue;
                }
                const q = Math.floor(afford(want, def.scrap, def.fuel) + 1e-9);
                if (q < want) short = true;
                if (q > 0) { a.ammo[t] = Math.floor(a.ammo[t] || 0) + q; owS += q * def.scrap; owF += q * def.fuel; did = true; }
            }
            // hull: up to 100% of max HP (never beyond)
            if (need.hp > 0) {
                const want = Math.min(need.hp, a.maxHp * step / SV.repairTime);
                const q = afford(want, FORT_REPAIR.scrapPer1000 / 1000, FORT_REPAIR.fuelPer1000 / 1000);
                if (q < want - 1e-6) short = true;
                if (q > 0) { a.hp = Math.min(a.maxHp, a.hp + q); if (a.maxHp - a.hp < 0.05) a.hp = a.maxHp; owS += q * FORT_REPAIR.scrapPer1000 / 1000; owF += q * FORT_REPAIR.fuelPer1000 / 1000; did = true; }
            }
            a._svc = { active: true, at: this.elapsedTime, short: short && !did ? 'stalled' : (short ? 'partial' : ''), abId: ab.id };
            if (short && !did && (!ab._svcShortAt || this.elapsedTime - ab._svcShortAt > 20)) {
                ab._svcShortAt = this.elapsedTime;
                this.showRadio(`🛠 AIRBASE SERVICE PAUSED — NOT ENOUGH SCRAP / FUEL TO SERVICE ${a.name.toUpperCase()}.`);
            }
        }
        // charge whole points only; the fractions stay owed on this Airbase
        const cS = Math.floor(owS + 1e-6), cF = Math.floor(owF + 1e-6);
        if (cS > 0 || cF > 0) this.spendAt(ab, Math.min(cS, av.scrap), Math.min(cF, av.fuel));
        ab._svcS = Math.max(0, owS - cS); ab._svcF = Math.max(0, owF - cF);
    },

    // one-line service status for the selection panel (aircraft) — '' when not in service
    aircraftServiceStatus(a) {
        if (!a._svc || !a._svc.active || this.elapsedTime - a._svc.at > AIRBASE_SERVICE.tick * 3) return '';
        const n = this.aircraftServiceNeeds(a), parts = [];
        if (n.fuel > 0.01) parts.push(`FUEL ${Math.floor(a.fuel / a.fuelMax * 100)}%`);
        if (Object.keys(n.ammo).length) parts.push('REARMING');
        if (n.hp > 0.01) parts.push(`HULL ${Math.floor(a.hp / a.maxHp * 100)}%`);
        return `🛠 AIRBASE SERVICE${a._svc.short === 'stalled' ? ' PAUSED (RESOURCES)' : (a._svc.short ? ' (LOW RESOURCES)' : '')}: ${parts.join(' · ') || 'FINISHING'}`;
    },

    renderAirbaseStorage(ctx, ab) {
        const draw = (a, pos, isPlane) => {
            const spr = SpriteBank['veh_' + a.type];
            if (!spr) return;
            ctx.save();
            ctx.translate(pos.x, pos.y);
            ctx.rotate(isPlane ? 0 : -Math.PI / 2);
            ctx.scale(0.62, 0.62);
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            ctx.restore();
            const fp = a.fuelMax ? a.fuel / a.fuelMax : 1;
            ctx.fillStyle = '#0d1117';
            ctx.fillRect(pos.x - 14, pos.y + 13, 28, 4);
            ctx.fillStyle = fp < 0.999 ? '#58a6ff' : '#3fb950';
            ctx.fillRect(pos.x - 13, pos.y + 14, 26 * fp, 2);
            // V13: hull bar under the fuel bar while the aircraft is damaged (repairing)
            if (a.hp < a.maxHp) {
                const hp = Math.max(0, a.hp / a.maxHp);
                ctx.fillStyle = '#0d1117'; ctx.fillRect(pos.x - 14, pos.y + 17, 28, 4);
                ctx.fillStyle = '#f2cc60'; ctx.fillRect(pos.x - 13, pos.y + 18, 26 * hp, 2);
            }
        };
        ab.storedHelis.forEach((a, i) => draw(a, this.airbaseSlotPos(ab, false, i), false));
        ab.storedPlanes.forEach((a, i) => draw(a, this.airbaseSlotPos(ab, true, i), true));
        ctx.font = 'bold 13px VT323, monospace';
        ctx.fillStyle = '#a5d6ff';
        ctx.fillText(`H ${ab.storedHelis.length}/3 · P ${ab.storedPlanes.length}/3`, ab.x - 34, ab.y - 70);
    }
});
