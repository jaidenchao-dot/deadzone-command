'use strict';
// V14: TRAINS — consists (two end locomotives + modules = ONE train), physical movement along the track graph with
// gradual acceleration / braking, track claims (trains never overlap), signal blocks + chain reservations, single-track
// section directions (no head-on meetings), train gates, re-routing and deadlock warnings.
//
// A train record (`this.trains`, saved): { id, name, cars: [car ids head -> tail], steps: [{ c, r, a, b }] (path; the
// body covers [pos - L, pos], steps after the head are the planned route), pos, v, mode 'idle' | 'auto' | 'goto',
// paused, dest (station id), routeDest, resv (route index reserved through signals), sched { stops, cur, repeat },
// dwell (at a station), status }. Cars are `category: 'traincar'` entities positioned from the path every frame.

defineGameMethods({
    // new game / before a load: no trains, no index (saves without railway state stay without railway)
    railReset() {
        this.trains = []; this._trainSeq = 0;
        this._railIdx = null; this._railDirty = true; this._railOcc = null; this._railHeld = null; this._railSec = null; this._railGates = [];
        this.railMenu = false; this._railDrag = null;
        if (this.railOpen) this.closeRailModal();
    },
    // after a load: drop records whose cars are gone, re-validate, rebuild claims from the saved positions
    railAfterLoad() {
        this.trains = Array.isArray(this.trains) ? this.trains.filter(t => t && Array.isArray(t.cars) && Array.isArray(t.steps)) : [];
        for (const t of this.trains) {
            delete t._occ; delete t._held; delete t._secs; delete t._claims;
            if (!t.sched || !Array.isArray(t.sched.stops)) t.sched = { stops: [], cur: 0, repeat: true };
            this.railValidate(t);
        }
        this.trains = this.trains.filter(t => t.cars.length);
        this._trainSeq = Math.max(0, ...this.trains.map(t => t.id));
        this._railIdx = null; this._railDirty = true; this._railOcc = null;
        for (const t of this.trains) this.railPoseCars(t);
    },
    // a train gate is wanted open while a train has called it (head approaching) or any car stands on its tile
    railGateWanted(g) {
        if ((g._trainCall || 0) > this.elapsedTime) return true;
        const o = this._railOcc ? this._railOcc.get(railKey(g.tc, g.tr)) : undefined;
        return o !== undefined && o >= 0;
    },
    railTrain(id) { return (this.trains || []).find(t => t.id === id) || null; },
    railTrainOfCar(car) {
        if (!car) return null;
        const t = car.trainId ? this.railTrain(car.trainId) : null;
        if (t && t.cars.includes(car.id)) return t;
        return (this.trains || []).find(x => x.cars.includes(car.id)) || null;
    },
    railCars(t) { return t.cars.map(id => this.getEntityById(id)).filter(e => e && !e._removed); },
    railLen(t) { return t.cars.length * 32; },
    railHeadIdx(t) { return Math.max(0, Math.min(t.steps.length - 1, Math.ceil(t.pos / 32 - 1e-6) - 1)); },
    railTailIdx(t) { return Math.max(0, Math.floor((t.pos - this.railLen(t)) / 32 + 1e-6)); },
    railStepTile(st) { return this.railIndex().tiles.get(railKey(st.c, st.r)) || null; },

    // ---- consists ----------------------------------------------------------------------------------------------
    railValidate(t) {
        const cars = this.railCars(t);
        t.cars = cars.map(c => c.id);
        const n = cars.length;
        const loco = (c) => c && c.type === 'locomotive';
        t.valid = n >= 3 && loco(cars[0]) && loco(cars[n - 1]) && cars.some(c => c.type !== 'locomotive');
        // V14 (track layer): the Track Layer is a complete train on its own (exempt from the two-locomotive rule) and
        // never runs in a consist
        const layers = cars.filter(c => c.type === 'tracklayer').length;
        if (layers) t.valid = n === 1;
        // V14 (world update): a car of the old base that has not been restored keeps the whole train out of service
        // V14 (train damage): so does a wreck (a wrecked locomotive makes the train inoperable — it is never split)
        const wrecks = cars.filter(c => c.wrecked);
        const broken = cars.filter(c => c.ruined && !c.wrecked).length;
        const okConsist = t.valid;
        if (wrecks.length) { t.valid = false; t.why = (wrecks.some(c => c.type === 'locomotive') ? 'LOCOMOTIVE WRECKED — TRAIN INOPERABLE' : `WRECKED — ${wrecks.length} CAR${wrecks.length > 1 ? 'S' : ''} DESTROYED`) + ' · RESTORE (ENGINEER REPAIR) OR DISMANTLE'; }
        else if (layers && n > 1) t.why = 'A TRACK LAYER RUNS ALONE — IT CANNOT BE COUPLED';
        else if (okConsist && broken) { t.valid = false; t.why = `DAMAGED — ENGINEERS MUST REPAIR ${broken} CAR${broken > 1 ? 'S' : ''}`; }
        else t.why = t.valid ? '' : (n < 3 ? 'INCOMPLETE TRAIN — NEEDS LOCOMOTIVE + MODULE + LOCOMOTIVE' : (!loco(cars[0]) || !loco(cars[n - 1]) ? 'INCOMPLETE TRAIN — A LOCOMOTIVE IS NEEDED AT BOTH ENDS' : 'INCOMPLETE TRAIN — ADD AT LEAST ONE MODULE'));
        const ends = [cars[0], cars[n - 1]].filter(loco);
        t.primary = (t.valid && ends.length) ? Math.min(...ends.map(c => c.id)) : (cars[0] ? cars[0].id : null);
        cars.forEach((c, i) => { c.trainId = t.id; c.flip = (c.type === 'locomotive' && i === n - 1 && n > 1); });
        if (!t.valid && (t.mode !== 'idle' || t.dest)) { t.mode = 'idle'; t.dest = null; t.dwell = null; }
        if (!t.valid) { t.lay = null; t.goTile = null; t.routeGo = null; }   // V14 (track layer): a wrecked / damaged layer drops its job
        if (!t.valid && (t.ins || t.insOf) && !wrecks.length) t.why = this.railInsertWhy(t) || t.why;   // owner request (V15 additions): a car being inserted
        return t.valid;
    },
    railNewTrain(fields) {
        if (!this.trains) this.trains = [];
        this._trainSeq = Math.max(this._trainSeq || 0, ...this.trains.map(t => t.id)) + 1;
        const t = Object.assign({ id: this._trainSeq, name: 'Train ' + this._trainSeq, cars: [], steps: [], pos: 0, v: 0, mode: 'idle', paused: false, dest: null, routeDest: null, resv: 0, sched: { stops: [], cur: 0, repeat: true }, dwell: null, status: '', blockedT: 0 }, fields);
        this.trains.push(t);
        return t;
    },
    // a finished module blueprint becomes a car: a 1-car "train", then couples with what touches it
    railMakeCar(bld) {
        const type = bld.type, def = BUILDING_DEFS[type];
        bld.category = 'traincar';
        bld.railFlat = false;
        bld.radius = 13;
        bld.underConstruction = false; bld.blueprint = false;
        bld.vision = type === 'locomotive' ? def.vision : 0;
        bld.tier = bld.tier || 0;
        bld.hp = Math.max(1, Math.min(bld.maxHp, bld.hp || bld.maxHp));
        if (type === 'locomotive' && bld.fuel === undefined) { bld.fuel = RAIL.fuelTank; bld.maxFuel = RAIL.fuelTank; }
        if (type === 'car_res' && !bld.res) bld.res = { scrap: 0, fuel: 0 };
        if (type === 'car_ammo') { if (typeof bld.sup !== 'number') bld.sup = 0; bld.cargoCapacity = RAIL_CAR_CAP.car_ammo[bld.tier].cargo; bld.supRes = 0; bld.jobs = []; }   // V15: universal supply pool
        if (type === 'car_unit') { if (!bld.passengers) bld.passengers = []; bld.capacity = RAIL.unitSeats; }
        if (type === 'tracklayer') { bld.vision = def.vision; if (bld.rails === undefined) bld.rails = TRACK_LAYER.cap; if (bld.autoRails === undefined) bld.autoRails = true; }   // V14 (track layer): 30 rails come with it
        const a = bld.axis === 'v' ? 0 : 3;
        const t = this.railNewTrain({ cars: [bld.id], steps: [{ c: bld.tc, r: bld.tr, a, b: railOpp(a) }], pos: 32 });
        bld.trainId = t.id;
        bld.angle = this.railStepPoint(t.steps[0], 0.5).ang;
        this.railValidate(t);
        this.railMergeAll();
        this.railMarkDirty();   // the module tile is no longer a parked module (index drops the obstruction)
        this._railOcc = null;
        return t;
    },
    railAligned(t) { return t.v === 0 && Math.abs(t.pos - Math.round(t.pos / 32) * 32) < 2.5 && !t.dwell; },
    railBodySteps(t) {
        const n = t.cars.length, end = Math.round(t.pos / 32);
        return t.steps.slice(Math.max(0, end - n), end).map(s => Object.assign({}, s));
    },
    railRevSteps(arr) { return arr.slice().reverse().map(s => ({ c: s.c, r: s.r, a: s.b, b: s.a })); },
    // owner request (V15 small additions): a "loose" consist = modules only (no locomotive, no Track Layer, no wreck /
    // ruin) — what an engineer just built next to a train
    railLooseModules(t) {
        const cars = this.railCars(t);
        return cars.length > 0 && cars.every(c => c.type !== 'locomotive' && c.type !== 'tracklayer' && !c.wrecked && !c.ruined);
    },
    // couple every pair of standing trains whose ends touch through a track connection
    // owner request (V15 small additions): a COMPLETE train is never coupled into an incomplete consist any more — it
    // only takes loose modules, which slot in INSIDE its end locomotive (the locomotive moves out to the new end), so
    // cars can be added to a finished train without dismantling it. `looseOnly` = the periodic pass (a train that
    // stopped against loose modules later): only pairs with a loose side.
    railMergeAll(looseOnly) {
        let changed = true, guard = 0;
        while (changed && guard++ < 50) {
            changed = false;
            const list = (this.trains || []).filter(t => this.railAligned(t) && t.cars.length && this.railBodySteps(t).length === t.cars.length && !t.cars.some(id => { const c = this.getEntityById(id); return c && c.type === 'tracklayer'; }));   // V14 (track layer): never couples
            outer: for (let i = 0; i < list.length; i++) for (let j = 0; j < list.length; j++) {
                if (i === j) continue;
                const A = list[i], B = list[j];
                const looseA = this.railLooseModules(A), looseB = this.railLooseModules(B);
                if (looseOnly && !looseA && !looseB) continue;
                // a complete train couples only with loose modules (never with a locomotive or another train)
                if ((A.valid && !looseB) || (B.valid && !looseA)) continue;
                const bodyA = this.railBodySteps(A), bodyB = this.railBodySteps(B);
                for (const ra of [false, true]) for (const rb of [false, true]) {
                    const sa = ra ? this.railRevSteps(bodyA) : bodyA, sb = rb ? this.railRevSteps(bodyB) : bodyB;
                    const h = sa[sa.length - 1], tl = sb[0];
                    if (h.c + RAIL_DC[h.b] !== tl.c || h.r + RAIL_DR[h.b] !== tl.r || tl.a !== railOpp(h.b)) continue;
                    const th = this.railTile(h.c, h.r);
                    if (!th || !(th.m & (1 << h.b))) continue;
                    const carsA = ra ? A.cars.slice().reverse() : A.cars.slice();
                    const carsB = rb ? B.cars.slice().reverse() : B.cars.slice();
                    // the complete train survives (its name, schedule and job); otherwise the record with a schedule
                    // (else the older one)
                    const keep = A.valid ? A : B.valid ? B : ((B.sched.stops.length > A.sched.stops.length || (B.sched.stops.length === A.sched.stops.length && B.id < A.id)) ? B : A);
                    const drop = keep === A ? B : A;
                    const grow = keep.valid;   // loose modules into a complete train
                    const wasAuto = grow && keep.mode === 'auto' && !keep.paused && keep.sched.stops.length > 0;
                    const before = new Map(this.railCars(A).concat(this.railCars(B)).map(c => [c.id, { x: c.x, y: c.y }]));
                    let merged = carsB.concat(carsA);
                    if (grow) {
                        // the end locomotive at the coupling moves out to the far side of the new modules
                        if (keep === A) { const loco = merged.splice(carsB.length, 1)[0]; merged.unshift(loco); }
                        else { const loco = merged.splice(carsB.length - 1, 1)[0]; merged.push(loco); }
                    }
                    keep.cars = merged;
                    keep.steps = sa.concat(sb);
                    keep.pos = keep.steps.length * 32;
                    keep.v = 0; keep.resv = 0; keep.dwell = null; keep.dest = null; keep.mode = 'idle';
                    if (drop.name && !/^Train \d+$/.test(drop.name) && /^Train \d+$/.test(keep.name)) keep.name = drop.name;
                    this.trains.splice(this.trains.indexOf(drop), 1);
                    this.railValidate(keep);
                    // owner request (V15 additions): the halves of a train a car was inserted into couple again
                    const insDone = (keep.ins || drop.ins || keep.insOf || drop.insOf) ? this.railInsertMerged(keep, drop, (k) => {
                        if (!k.sched.stops.length) return;
                        k.mode = 'auto'; k.paused = false;
                        k.sched.cur = Math.min(k.sched.cur, k.sched.stops.length - 1);
                        k.dest = k.sched.stops[k.sched.cur].st; k.routeDest = null;
                        this.railPlanRoute(k, true);
                    }) : false;
                    if (insDone) { /* reported */ } else if (grow) {
                        // render-only shunt: every car that changed place slides there instead of jumping
                        this.railPoseCars(keep);
                        for (const c of this.railCars(keep)) {
                            const b = before.get(c.id);
                            if (b && Math.hypot(b.x - c.x, b.y - c.y) > 1) c._shunt = { dx: b.x - c.x, dy: b.y - c.y, t0: this.elapsedTime };
                        }
                        // a train that was running its schedule carries on with it
                        if (wasAuto && keep.valid) {
                            keep.mode = 'auto';
                            keep.sched.cur = Math.min(keep.sched.cur, keep.sched.stops.length - 1);
                            keep.dest = keep.sched.stops[keep.sched.cur].st; keep.routeDest = null;
                            this.railPlanRoute(keep, true);
                        }
                        const added = drop.cars.length;
                        this.showRadio(`🚆 ${keep.name.toUpperCase()}: ${added} CAR${added > 1 ? 'S' : ''} ADDED — ${keep.cars.length} CARS${wasAuto ? ', SCHEDULE CONTINUES' : ' — READY (SCHEDULE [M])'}.`);
                    } else if (keep.valid) this.showRadio(`🚆 ${keep.name.toUpperCase()} COUPLED: ${keep.cars.length} CARS — READY (SCHEDULE [M]).`);
                    changed = true;
                    break outer;
                }
            }
        }
        this._railOcc = null;
    },
    // a car left the train (destroyed / dismantled): the cars in front and behind become separate trains
    railRemoveCar(car) {
        const t = this.railTrainOfCar(car);
        if (!t) return;
        const i = t.cars.indexOf(car.id);
        const front = t.cars.slice(0, i), back = t.cars.slice(i + 1);
        const parts = [];
        if (front.length) parts.push({ cars: front, pos: t.pos });
        if (back.length) parts.push({ cars: back, pos: t.pos - 32 * (i + 1) });
        const steps0 = t.steps.map(s => Object.assign({}, s));
        this.trains.splice(this.trains.indexOf(t), 1);
        let keeper = parts.find(p => p.cars.includes(t.primary)) || parts[0];
        for (const p of parts) {
            const rec = p === keeper ? Object.assign(t, { cars: p.cars, pos: p.pos }) : this.railNewTrain({ cars: p.cars, pos: p.pos, steps: [] });
            if (p === keeper) this.trains.push(rec);
            rec.steps = steps0.map(s => Object.assign({}, s));
            const ti = this.railTailIdx(rec);
            rec.steps = rec.steps.slice(ti, this.railHeadIdx(rec) + 1);
            rec.pos -= ti * 32;
            rec.v = 0; rec.resv = 0; rec.dwell = null;
            if (p !== keeper) { rec.mode = 'idle'; rec.dest = null; }
            this.railValidate(rec);
            if (!rec.valid) { rec.mode = 'idle'; rec.dest = null; }
        }
        this._railOcc = null;
    },
    // removed from the world by killEntity: cargo spills as salvage, passengers bail out, the train splits
    onTrainCarLost(car) {
        if (car._railLostDone) return;
        car._railLostDone = true;
        if (car.res && (car.res.scrap > 0 || car.res.fuel > 0)) { this.spawnResDrop(car.x, car.y, car.res.scrap, car.res.fuel); car.res.scrap = 0; car.res.fuel = 0; this.resBump(); }
        if (car.passengers && car.passengers.length) this.ejectPassengers(car);
        this.spawnExplosion(car.x, car.y, 26, 'vehicle');
        const t = this.railTrainOfCar(car);
        if (t) { this.showRadio(`💥 ${t.name.toUpperCase()}: ${BUILDING_DEFS[car.type].name.toUpperCase()} DESTROYED — TRAIN SPLIT.`); this.railRemoveCar(car); }
    },
    // finished modules that are not cars (just built, or a cancelled dismantle) become cars and couple
    railAdoptModules() {
        for (const e of this.entities.slice()) {
            if (e.category === 'building' && e.railModule && !e.underConstruction && !e.dismantle && !e._removed) {
                const occ = this._railOcc ? this._railOcc.get(railKey(e.tc, e.tr)) : undefined;
                if (occ !== undefined && occ >= 0) continue;   // a train is passing over it — later
                this.railMakeCar(e);
            }
        }
    },

    // ---- per-frame update --------------------------------------------------------------------------------------
    updateTrains(dt) {
        if (!this.trains) this.trains = [];
        if (this._railDirty || !this._railIdx) this.railRebuild();
        this._railAdoptT = (this._railAdoptT || 0) - dt;
        if (this._railAdopt !== this._railVer || this._railAdoptT <= 0) { this._railAdopt = this._railVer; this._railAdoptT = 1; this.railAdoptModules(); if (this.trains.some(t => this.railLooseModules(t))) this.railMergeAll(true); this.railInsertTick(); }   // + inserted cars whose blueprint vanished (rail-insert.js)   // owner request: loose modules also couple to a train that stops against them later
        if (!this._railOcc || this._railOccVer !== this._railVer) this.railResetOcc();
        // gates open / close smoothly
        for (const g of this._railGates || []) {
            if (g._removed) continue;
            const tgt = g.isOpen ? 1 : 0;
            g.openT = (g.openT || 0) + Math.sign(tgt - (g.openT || 0)) * Math.min(Math.abs(tgt - (g.openT || 0)), dt / RAIL.gateOpenTime);
        }
        const list = this.trains.slice().sort((a, b) => a.id - b.id);
        for (const t of list) {
            if (!t.cars.length) { this.trains.splice(this.trains.indexOf(t), 1); continue; }
            if (t.lay) this.trackLayerTick(t, dt);   // V14 (track layer): construction front / resupply job
            this.railTrainStep(t, dt);
            if (t.robbed) this.robberyTrainTick(t);   // Random events: robbed — stays until every car is repaired
        }
        this.railDeadlockCheck(dt);
        this.updateRailStations(dt);
        this._railModalT = (this._railModalT || 0) - dt;
        if (this.railOpen && this._railModalT <= 0) { this._railModalT = 0.5; this.refreshRailModal(); }
    },
    // occupancy (track claims), held blocks and section directions, rebuilt from the train bodies
    railResetOcc() {
        this._railOcc = new Map(); this._railHeld = new Map(); this._railSec = new Map();
        this._railOccVer = this._railVer;
        const idx = this.railIndex();
        this._railGates = [];
        for (const t of idx.tiles.values()) {
            if (t.mod) this._railOcc.set(t.k, -1);   // module blueprints / dismantling modules block the track
            if (t.gate) this._railGates.push(t.gate);
        }
        for (const t of this.trains || []) { t._claims = null; this.railOccupy(t, this.railHeadIdx(t)); }
    },
    railRelease(t) {
        const occ = this._railOcc, held = this._railHeld;
        for (const k of t._occ || []) if (occ.get(k) === t.id) occ.delete(k);
        for (const b of t._held || []) if (held.get(b) === t.id) held.delete(b);
        for (const s of t._secs || []) { const m = this._railSec.get(s); if (m) { m.delete(t.id); if (!m.size) this._railSec.delete(s); } }
        t._occ = []; t._held = []; t._secs = [];
    },
    // marks body + claimed steps (up to index `upto`) + reserved route as the train's
    railOccupy(t, upto) {
        const occ = this._railOcc, held = this._railHeld, idx = this.railIndex();
        t._occ = t._occ || []; t._held = t._held || []; t._secs = t._secs || [];
        const last = Math.min(t.steps.length - 1, Math.max(upto, t.resv || 0));
        for (let j = this.railTailIdx(t); j <= last; j++) {
            const st = t.steps[j], tile = idx.tiles.get(railKey(st.c, st.r));
            if (!tile) continue;
            if (j <= upto && occ.get(tile.k) === undefined) { occ.set(tile.k, t.id); t._occ.push(tile.k); }
            if (tile.block >= 0 && held.get(tile.block) === undefined) { held.set(tile.block, t.id); t._held.push(tile.block); }
            if (tile.sec >= 0 && j <= upto) {
                const dir = this.railStepDir(t.steps, j);
                let m = this._railSec.get(tile.sec);
                if (!m) { m = new Map(); this._railSec.set(tile.sec, m); }
                if (!m.has(t.id) || m.get(t.id) === 0) m.set(t.id, dir);
                t._secs.push(tile.sec);
            }
        }
    },
    railStepDir(steps, j) {
        const cur = this.railStepTile(steps[j]);
        if (!cur || cur.sec < 0) return 0;
        const nx = steps[j + 1] ? this.railStepTile(steps[j + 1]) : null;
        if (nx && nx.sec === cur.sec) return nx.spos > cur.spos ? 1 : -1;
        const pv = steps[j - 1] ? this.railStepTile(steps[j - 1]) : null;
        if (pv && pv.sec === cur.sec) return cur.spos > pv.spos ? 1 : -1;
        // a 1-tile view: leaving through the exit side towards a higher / lower position
        const n2 = this.railNeighbor(cur, steps[j].b);
        if (n2 && n2.sec === cur.sec) return n2.spos > cur.spos ? 1 : -1;
        const n1 = this.railNeighbor(cur, steps[j].a);
        if (n1 && n1.sec === cur.sec) return cur.spos > n1.spos ? 1 : -1;
        return 0;
    },
    railSecConflict(t, tile, dir) {
        if (tile.sec < 0 || !dir) return null;
        const m = this._railSec.get(tile.sec);
        if (!m) return null;
        for (const [id, d] of m) if (id !== t.id && d && d !== dir) return id;
        return null;
    },
    railPower(t) {
        if (!this.railFuelOn()) return 1;
        return this.railCars(t).some(c => c.type === 'locomotive' && c.fuel > 0) ? 1 : RAIL.lowPower;
    },
    railFuelOn() { return !this.settings || (this.settings.trainFuel !== false && this.settings.fuel !== false); },   // LOCOMOTIVE FUEL setting (and the general fuel rule)

    railTrainStep(t, dt) {
        if (!this._railOcc) this.railResetOcc();
        const idx = this.railIndex(), occ = this._railOcc, held = this._railHeld;
        this.railRelease(t);
        const L = this.railLen(t);
        const intent = t.valid && !t.paused && !t.dwell && (t.goTile ? t.routeGo === t.goTile.k : (t.dest != null && t.routeDest === t.dest)) && !this.trainRepairHold(t) && !t.robbed;   // V14 (train damage): a repair crew holds it; V14 (track layer): or a goal tile; Random events: a robbed train waits for its repairs
        let hi = this.railHeadIdx(t);
        // the blocks under the train's own body (a train may always move within them — tile claims keep spacing)
        const own = new Set();
        for (let j = this.railTailIdx(t); j <= hi; j++) { const tl = this.railStepTile(t.steps[j]); if (tl && tl.block >= 0) own.add(tl.block); }
        // walk the route ahead: claims, gates, sections, blocks and signals
        const look = t.v * t.v / (2 * RAIL.brake) + RAIL.claimMargin + 32;
        let D = Math.max(0, t.steps.length * 32 - t.pos), vlim = Infinity, claimIdx = hi, waitOn = null, broken = false;
        for (let j = hi + 1; j < t.steps.length; j++) {
            const startD = j * 32 - t.pos;
            if (startD > look) { D = startD; break; }
            const st = t.steps[j], tile = idx.tiles.get(railKey(st.c, st.r));
            const prevTile = this.railStepTile(t.steps[j - 1]);
            if (!tile || !tile.done || !prevTile || !(prevTile.m & (1 << t.steps[j - 1].b)) || !(tile.m & (1 << st.a)) || (st.b !== undefined && !(tile.m & (1 << st.b)) && j < t.steps.length - 1)) {
                D = startD; waitOn = 'TRACK'; broken = true; break;
            }
            const o = occ.get(tile.k);
            if (o !== undefined && o !== t.id) { D = startD; waitOn = o < 0 ? 'OBSTRUCTION' : o; break; }
            if (tile.gate && !tile.gate.underConstruction) {
                tile.gate._trainCall = this.elapsedTime + 0.6;
                if (!tile.gate.isOpen || (tile.gate.openT || 0) < 0.9) { D = startD; waitOn = 'GATE'; break; }
            }
            const dir = this.railStepDir(t.steps, j);
            const sc = this.railSecConflict(t, tile, dir);
            if (sc !== null) { D = startD; waitOn = sc; break; }
            if (tile.block >= 0 && !own.has(tile.block) && held.get(tile.block) !== t.id) {
                const h = held.get(tile.block);
                if (h !== undefined) { D = startD; waitOn = h; break; }
                if (tile.sig && !tile.sig.underConstruction) {
                    const r = this.railReserve(t, j);
                    if (!r.ok) { D = startD; waitOn = r.on; break; }
                } else { held.set(tile.block, t.id); t._held.push(tile.block); }
            }
            claimIdx = j;
            // a gate further ahead is called early so it is open in time
        }
        // far enough ahead that the gate is fully open before the train would have to start braking for it
        const callDist = Math.max(RAIL.gateCallDist, t.v * (RAIL.gateOpenTime + 0.6) + t.v * t.v / (2 * RAIL.brake) + 64);
        for (let j = claimIdx + 1; j < t.steps.length && j * 32 - t.pos < callDist; j++) {
            const tile = this.railStepTile(t.steps[j]);
            if (tile && tile.gate) tile.gate._trainCall = this.elapsedTime + 0.6;
        }
        // speed: gradual acceleration, braking to the end of the movement authority
        const vmax = this.railVmax(t);   // V14 (track layer): its own top speed
        const authV = Math.sqrt(2 * RAIL.brake * Math.max(0, D - 0.5));
        let brakeI = 0;
        if (intent) {
            const target = Math.min(vmax, vlim, authV);
            if (t.v < target) t.v = Math.min(target, t.v + RAIL.accel * dt);
            else if (t.v > target) { const dec = Math.min(RAIL.emergency, (t.v - target) / Math.max(1e-4, dt)); t.v = Math.max(target, t.v - dec * dt); brakeI = dec / RAIL.brake; }
        } else if (t.v > 0) {
            const dec = Math.min(RAIL.emergency, Math.max(RAIL.brake, t.v * t.v / (2 * Math.max(1, D))));
            t.v = Math.max(0, t.v - dec * dt); brakeI = dec / RAIL.brake;
        }
        let mv = t.v * dt;
        if (mv > D) { mv = Math.max(0, D); if (dt > 0) { brakeI = Math.max(brakeI, 2.2); } t.v = dt > 0 ? mv / dt : 0; }
        t.pos += mv;
        if (D - mv < 0.6 && t.v < 8) { t.pos += Math.max(0, Math.min(0.6, D - mv)); t.v = 0; }
        if (t.v < 0.5 && !intent) t.v = 0;
        const vBefore = t._vPrev || 0;
        t.brakeI = t.v > 12 ? brakeI : 0;
        this.railBrakeFx(t, t.brakeI, vBefore);
        t._vPrev = t.v;
        // fuel
        if (mv > 0 && this.railFuelOn()) for (const c of this.railCars(t)) if (c.type === 'locomotive' && c.fuel > 0) c.fuel = Math.max(0, c.fuel - mv / 32 * RAIL.fuelPerTile);
        if (mv > 0) t.odo = (t.odo || 0) + mv;
        // arrival at the destination platform end
        if (intent && t.pos >= t.steps.length * 32 - 0.6) { t.pos = t.steps.length * 32; t.v = 0; if (t.goTile) this.railGoArrive(t); else this.railArrive(t); }
        // trim the path behind the tail
        const ti = this.railTailIdx(t);
        if (ti > 0) { t.steps.splice(0, ti); t.pos -= ti * 32; t.resv = Math.max(0, (t.resv || 0) - ti); claimIdx -= ti; }
        hi = this.railHeadIdx(t);
        // a standing train without a destination drops the rest of its old route
        if (!intent && t.v === 0 && !t.dwell && t.steps.length > hi + 1 && (t.goTile ? t.routeGo !== t.goTile.k : (t.dest == null || t.routeDest !== t.dest))) { t.steps.length = hi + 1; claimIdx = Math.min(claimIdx, hi); t.resv = hi; }
        if ((t.resv || 0) < hi) t.resv = hi;
        this.railOccupy(t, Math.max(hi, claimIdx));
        t._claimIdx = Math.max(hi, claimIdx);
        // blocked bookkeeping: status, re-routing, deadlock detection
        if (intent && t.v < 1 && D < 2) {
            t.blockedT = (t.blockedT || 0) + dt;
            t.waitOn = waitOn;
            if (broken && (t.blockedT > 1.5) && this.elapsedTime - (t.replanAt || -99) > 3) { t.replanAt = this.elapsedTime; this.railPlanRoute(t, true); }
            else if (typeof waitOn === 'number' && t.blockedT > RAIL.signalReplan && this.elapsedTime - (t.replanAt || -99) > RAIL.signalReplan) { t.replanAt = this.elapsedTime; this.railPlanRoute(t, true); }   // held by another train: try a passing siding / other track
            else if (t.blockedT > RAIL.replanAfter && this.elapsedTime - (t.replanAt || -99) > RAIL.replanAfter) { t.replanAt = this.elapsedTime; this.railPlanRoute(t, true); }
        } else { t.blockedT = 0; t.waitOn = null; }
        this.railPoseCars(t);
        if (t.v > 3) this.railShoveAhead(t, vmax);
        for (const c of this.railCars(t)) if (c.wrecked || c.hp < c.maxHp * 0.4 || this.elapsedTime - (c._hitT || -9) < 0.05) this.trainDamageFx(c);   // V14 (train damage)
    },
    // reservation when entering a signal tile at route index j: a rail signal needs the block behind it; a chain
    // signal needs every block up to the next rail signal (or the destination) — all or nothing
    railReserve(t, j) {
        const held = this._railHeld, occ = this._railOcc;
        const first = this.railStepTile(t.steps[j]);
        const chain = first.sig.type === 'chain_signal';
        let end = j;
        if (!chain) end = Math.min(t.steps.length - 1, j + 1);
        else {
            // a chain signal looks through to the block the next rail signal protects (green only when the train can
            // also pass that signal) — so a train never stops inside a junction / loop entrance waiting for the far side
            let railAt = -1;
            for (let k = j + 1; k < t.steps.length; k++) {
                const tl = this.railStepTile(t.steps[k]);
                const sig = tl && tl.sig && !tl.sig.underConstruction ? tl.sig : null;
                if (railAt < 0 && sig && sig.type === 'rail_signal') railAt = k;
                else if (railAt >= 0 && sig) { end = k - 1; break; }
                end = k;
            }
        }
        // never stop inside a junction: past the last junction tile of the reservation the whole train must fit
        // (otherwise a train waiting at a loop exit would block the siding the other train needs)
        for (let pass = 0; pass < 6; pass++) {
            // the reservation always covers the whole last block it enters
            while (end + 1 < t.steps.length) {
                const a0 = this.railStepTile(t.steps[end]), a1 = this.railStepTile(t.steps[end + 1]);
                if (!a0 || !a1 || a0.block !== a1.block || a1.sig) break;
                end++;
            }
            let lastJ = -1;
            for (let k = j; k <= end; k++) { const tl = this.railStepTile(t.steps[k]); if (tl && railBits(tl.m) >= 3) lastJ = k; }
            const need = lastJ < 0 ? end : Math.min(t.steps.length - 1, lastJ + t.cars.length);
            if (need <= end) break;
            end = need;
        }
        const blocks = new Set();
        for (let k = j; k <= end; k++) {
            const tl = this.railStepTile(t.steps[k]);
            if (!tl) return { ok: false, on: 'TRACK' };
            const h = held.get(tl.block);
            if (h !== undefined && h !== t.id) return { ok: false, on: h };
            const o = occ.get(tl.k);
            if (o !== undefined && o !== t.id) return { ok: false, on: o < 0 ? 'OBSTRUCTION' : o };
            const sc = this.railSecConflict(t, tl, this.railStepDir(t.steps, k));
            if (sc !== null) return { ok: false, on: sc };
            blocks.add(tl.block);
        }
        for (const b of blocks) if (held.get(b) === undefined) { held.set(b, t.id); t._held.push(b); }
        t.resv = Math.max(t.resv || 0, end);
        return { ok: true };
    },
    railPoseCars(t) {
        const cars = this.railCars(t);
        cars.forEach((c, k) => {
            const p = this.railPathPoint(t.steps, t.pos - 16 - 32 * k);
            c.x = p.x; c.y = p.y; c.angle = p.ang + (c.flip ? Math.PI : 0);
            c.vx = 0; c.vy = 0;
        });
    },
    // ground units / zombies standing on the track ahead are pushed to the side (trains never run through units)
    // ground units / zombies standing on the track are pushed to the side — unless the train runs at (nearly) full
    // speed: then every person it runs into (soldiers, survivors, bandits, infected) is killed; vehicles are still shoved
    railShoveAhead(t, vmax) {
        const cars = this.railCars(t);
        const lethal = t.v >= RAIL.killSpeed * (vmax || RAIL.vmax);
        const hit = [];
        for (const car of cars) {
            const hx = Math.cos(car.angle), hy = Math.sin(car.angle);
            this.forEachInRadius(car.x, car.y, 24, (e) => {
                if (e === car || e._removed || e.category === 'traincar' || e.isAir) return;
                if (e.category !== 'unit' && e.category !== 'vehicle' && e.category !== 'zombie' && e.category !== 'survivor' && e.category !== 'merc' && e.category !== 'droid') return;
                if (e.onWall || e.hoistTimer > 0) return;
                const dx = e.x - car.x, dy = e.y - car.y;
                const lat = dx * -hy + dy * hx, need = 14 + (e.radius || 8) - Math.abs(lat);
                if (need <= 0) return;
                const lon = dx * hx + dy * hy;
                if (lethal && e.category !== 'vehicle' && Math.abs(lon) <= 16 + (e.radius || 8)) { if (!hit.includes(e)) hit.push(e); return; }
                const sgn = lat >= 0 ? 1 : -1;
                for (const s of [sgn, -sgn]) {
                    const nx = e.x + -hy * s * (need + 1), ny = e.y + hx * s * (need + 1);
                    if (this.navOpenAt(nx, ny)) { e.x = nx; e.y = ny; break; }
                }
            });
        }
        for (const e of hit) {
            if (e._removed || !(e.hp > 0)) continue;
            this.spawnImpactParticles(e.x, e.y, e.faction === 'zombie' ? '#8a2b2b' : '#b84242', 10);
            if (this.isWorldPointVisible(e.x, e.y)) sfx.at(e.x, e.y).playTrainHit();
            e.hp = 0;
            this.killEntity(e, 'player');   // the player's train: kill credit / bounty like any other player kill (never rises as a zombie)
            if (e.faction === 'player' || e.category === 'survivor') {
                const now = this.elapsedTime;
                if (now - (this._railKillMsg || -99) > 6) { this._railKillMsg = now; this.showRadio(`🚆 ${t.name.toUpperCase()} RAN OVER ${e.name ? e.name.toUpperCase() : 'A UNIT'} — KEEP TROOPS OFF THE TRACK.`); }
            }
        }
    },
    // braking: ONE wheel-squeal per braking period (not a new sound every frame), an air-brake release when the
    // train comes to a halt, and on HARD braking only a few tiny white-hot sparks right at the wheels on the rails —
    // no smoke, no orange glow (it used to look like the train was on fire)
    railBrakeFx(t, I, vBefore) {
        const cars = this.railCars(t);
        if (!cars.length) return;
        const lead = cars[0];
        const seen = this.isWorldPointVisible && this.isWorldPointVisible(lead.x, lead.y);
        const braking = I > 0.35 && t.v > 12;
        if (braking && !t._braking && seen && t.v > 40) {
            const dec = Math.max(RAIL.brake, I * RAIL.brake);
            sfx.at(lead.x, lead.y).playTrainBrake(Math.min(1, I / 2.4), Math.min(3.2, Math.max(0.6, t.v / dec)));
        }
        t._braking = braking;
        if (t.v > 40) t._hissArm = true;
        if (t._hissArm && t.v === 0) { t._hissArm = false; if (seen) sfx.at(lead.x, lead.y).playTrainHiss(); }
        if (!braking || I < 1.4 || !seen) return;
        if (Math.random() > Math.min(0.9, (I - 1.2) * 0.6)) return;
        const car = cars[Math.floor(Math.random() * cars.length)];
        if (!this.isWorldPointVisible(car.x, car.y)) return;
        const hx = Math.cos(car.angle), hy = Math.sin(car.angle);
        for (const side of [-1, 1]) {
            if (Math.random() < 0.45) continue;
            const along = (Math.random() < 0.5 ? -9 : 9);
            const px = car.x + hx * along + -hy * side * 7, py = car.y + hy * along + hx * side * 7;
            const back = (Math.random() * 40 + 30) * (t.v > 0 ? -1 : 1);
            this.addParticle({ x: px, y: py, vx: hx * back + (Math.random() - 0.5) * 14, vy: hy * back + (Math.random() - 0.5) * 14, radius: 0.7, color: Math.random() < 0.6 ? '#fffbe6' : '#ffe9a8', life: 0.12, maxLife: 0.12 });
        }
    },

    // ---- routing a train to its destination --------------------------------------------------------------------
    // keeps what is already claimed ahead (a moving train never jumps), plans the rest; a standing double-ended train
    // may reverse when that is shorter
    railPlanRoute(t, quiet) {
        if (t.goTile) return this.railPlanRouteTile(t, quiet);   // V14 (track layer)
        const dest = t.dest;
        if (dest == null) return false;
        const S = this.railStation(dest);
        if (!S || !S.len) { t.status = 'STATION REMOVED OR UNFINISHED'; return false; }
        if (t.cars.length > S.len) {
            t.status = `PLATFORM TOO SHORT (${S.len} < ${t.cars.length} CARS) — ${S.st.stationName.toUpperCase()}`;
            if (!quiet || !t._shortWarned) { t._shortWarned = true; this.showRadio(`🚆 ${t.name.toUpperCase()}: ${S.st.stationName.toUpperCase()} IS TOO SHORT FOR ${t.cars.length} CARS — EXTEND THE PLATFORM.`); }
            return false;
        }
        const tryFrom = (steps, pos, keep) => {
            const hs = steps[keep];
            const ht = this.railStepTile(hs);
            const platSet = new Set(S.tiles.map(x => x.k));
            // already standing at the far end of the platform, facing out
            if (ht && platSet.has(ht.k) && Math.abs(pos - (keep + 1) * 32) < 1) {
                const nx = this.railNeighbor(ht, hs.b);
                if ((!nx || !platSet.has(nx.k)) && hs.b === railOpp(hs.a)) return { steps: [], cost: 0 };
            }
            if (!ht || !(ht.m & (1 << hs.b))) return null;
            return this.railFindRoute({ c: hs.c + RAIL_DC[hs.b], r: hs.r + RAIL_DR[hs.b], a: railOpp(hs.b) }, dest, t);
        };
        const hi = this.railHeadIdx(t);
        const keep = Math.max(hi, Math.min(t.steps.length - 1, t._claimIdx || hi));
        let best = tryFrom(t.steps, t.pos, keep), rev = false;
        if (t.v === 0 && t.cars.length) {
            const ti = this.railTailIdx(t);
            const body = t.steps.slice(ti, hi + 1);
            const rs = this.railRevSteps(body);
            const L = this.railLen(t);
            const rpos = body.length * 32 - ((t.pos - L) - ti * 32);
            const alt = tryFrom(rs, rpos, rs.length - 1);
            if (alt && (!best || alt.cost + 3 < best.cost)) { best = alt; rev = { rs, rpos }; }
        }
        if (!best) {
            t.status = `NO ROUTE TO ${S.st.stationName.toUpperCase()} — CHECK TRACK CONNECTIONS`;
            if (!quiet) this.showRadio(`🚆 ${t.name.toUpperCase()}: NO ROUTE TO ${S.st.stationName.toUpperCase()} — THE TRACK IS DISCONNECTED (OR ONE-WAY SIGNALS POINT THE OTHER WAY).`);
            t.routeDest = null;
            return false;
        }
        if (rev) {
            t.steps = rev.rs.concat(best.steps);
            t.pos = rev.rpos;
            t.cars.reverse();
            this.railValidate(t);
            t.resv = this.railHeadIdx(t);
        } else {
            t.steps = t.steps.slice(0, keep + 1).concat(best.steps);
            t.resv = Math.min(t.resv || 0, keep);
        }
        t.routeDest = dest;
        t.status = '';
        t._shortWarned = false;
        if (this._railOcc) { this.railRelease(t); this.railOccupy(t, this.railHeadIdx(t)); }   // only this train's claims follow the new path
        return true;
    },
    // the graph changed: routes through removed / disconnected track are planned again
    onRailGraphChanged() {
        for (const t of this.trains || []) if ((t.dest != null || t.goTile) && !t.dwell) t._needPlan = true;
    },
    railDeadlockCheck(dt) {
        for (const t of this.trains || []) {
            if (t._needPlan && t.v === 0) { t._needPlan = false; this.railPlanRoute(t, true); }
            if (!(t.blockedT > RAIL.waitReport) || t.waitOn == null) { if (t.status && t.status.startsWith('WAITING')) t.status = ''; continue; }
            const on = typeof t.waitOn === 'number' ? this.railTrain(t.waitOn) : null;
            const wreckOn = on && this.railCars(on).some(c => c.wrecked);   // V14 (train damage)
            t.status = on ? (wreckOn ? `BLOCKED BY THE WRECK OF ${on.name.toUpperCase()}` : `WAITING FOR ${on.name.toUpperCase()}`) : (t.waitOn === 'GATE' ? 'WAITING FOR A TRAIN GATE (LOCKED SHUT?)' : (t.waitOn === 'OBSTRUCTION' ? 'TRACK OBSTRUCTED (MODULE OR BLUEPRINT ON THE TRACK)' : 'WAITING — TRACK DISCONNECTED'));
            if (!on || t.blockedT < RAIL.deadlockAfter) continue;
            // follow the wait chain; back to this train = deadlock
            const seen = new Set();
            let cur = on, cyc = false;
            for (let g = 0; g < 12 && cur; g++) {
                if (cur.id === t.id) { cyc = true; break; }
                if (seen.has(cur.id)) break;
                seen.add(cur.id);
                if (typeof cur.waitOn !== 'number' || !(cur.blockedT > 2)) break;
                cur = this.railTrain(cur.waitOn);
            }
            if (cyc) {
                t.status = 'DEADLOCK — ' + t.status;
                if (this.elapsedTime - (this._railDeadlockMsg || -999) > 90) {
                    this._railDeadlockMsg = this.elapsedTime;
                    sfx.playRadioAck('alert');
                    this.showRadio(`🚧 RAIL DEADLOCK: ${t.name.toUpperCase()} AND ${on.name.toUpperCase()} ARE BLOCKING EACH OTHER. ADD A PASSING SIDING, PUT CHAIN SIGNALS AT SINGLE-TRACK ENTRANCES AND JUNCTIONS, OR SEND ONE TRAIN ELSEWHERE.`);
                }
            }
        }
    }
});
