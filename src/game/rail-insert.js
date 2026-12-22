'use strict';
// owner request (V15 additions — "For adding carts to existing trains, make it so that when the player hovers the
// blueprint for the cart they want over the train, it slides the trains over to help them imagine the result and so
// the player can insert a train cart wherever they want."): INSERTING A CAR INTO A FINISHED TRAIN.
// ---------------------------------------------------------------------------------------------------------------
// • With a Resource / Unit Transport / Ammunition module selected for placement, hover over a car of a COMPLETE train
//   that stands still: the cars on one side of the cursor slide one tile apart (render-only preview, RAIL_INSERT.slide)
//   and the module's ghost appears in the gap. The front half of a car = insert in front of it, the back half = behind
//   it (never outside the end locomotives). The side with fewer cars moves, if the track beyond its end is free.
// • Click: the blueprint is placed in the gap (paid / delivered / built by engineers like any module) and the train is
//   really split there — the moved part stands one tile further on (`railInsertCar`). Both halves wait (incomplete) while
//   the engineers build. When the car is finished, `railMakeCar` → `railMergeAll` couples the three back into ONE train
//   (same record: name, schedule; a train that was running its schedule carries on — `t.ins.resume`).
// • The blueprint cancelled / destroyed before it was finished: the moved part slides back and the train couples again
//   (`railInsertTick`, from updateTrains).
// • Saved: `t.ins` { bld, moved, dir 'front' | 'back', gap step, resume, type } on the train that keeps the record,
//   `insOf` on the other half. Transient: `_railInsPv` (the preview).
const RAIL_INSERT = { slide: 0.22, back: 0.18 };

defineGameMethods({
    // exit side of a tile entered from side `from` (straight first, else its only other connection; -1 = ambiguous)
    railInsExit(m, from) {
        const st = railOpp(from);
        if (m & (1 << st)) return st;
        const others = [0, 1, 2, 3].filter(s => s !== from && (m & (1 << s)));
        return others.length === 1 ? others[0] : -1;
    },
    railInsFree(tile) {
        if (!tile || tile.mod) return false;
        const o = this._railOcc ? this._railOcc.get(tile.k) : undefined;
        return o === undefined;
    },
    // the free tile a standing train's body can move onto beyond its head (front) / behind its tail -> step or null
    railInsExt(body, front) {
        const idx = this.railIndex();
        if (front) {
            const h = body[body.length - 1];
            const th = idx.tiles.get(railKey(h.c, h.r));
            if (!th || !(th.m & (1 << h.b))) return null;
            const c = h.c + RAIL_DC[h.b], r = h.r + RAIL_DR[h.b], a = railOpp(h.b);
            const N = idx.tiles.get(railKey(c, r));
            if (!N || !N.m || !(N.m & (1 << a)) || !this.railInsFree(N)) return null;
            const b = this.railInsExit(N.m, a);
            return b < 0 ? null : { c, r, a, b };
        }
        const s = body[0];
        const ts = idx.tiles.get(railKey(s.c, s.r));
        if (!ts || !(ts.m & (1 << s.a))) return null;
        const c = s.c + RAIL_DC[s.a], r = s.r + RAIL_DR[s.a], b = railOpp(s.a);
        const P = idx.tiles.get(railKey(c, r));
        if (!P || !P.m || !(P.m & (1 << b)) || !this.railInsFree(P)) return null;
        const a = this.railInsExit(P.m, b);
        return a < 0 ? null : { c, r, a, b };
    },

    // placement check for a module over a standing train -> null (no train there) or { ok, why, insert, … }
    railInsertPlan(type, wx, wy) {
        if (!RAIL_MODULES.includes(type) || type === 'locomotive') return null;
        const c = Math.floor(wx / TILE_SIZE), r = Math.floor(wy / TILE_SIZE);
        const o = this._railOcc ? this._railOcc.get(railKey(c, r)) : undefined;
        if (o === undefined || o < 0) return null;
        const t = this.railTrain(o);
        if (!t) return null;
        const fail = (why) => ({ ok: false, why, tiles: [{ c, r }], c, r });
        const cars = this.railCars(t);
        if (cars.some(x => x.type === 'tracklayer')) return fail('A TRACK LAYER RUNS ALONE — IT TAKES NO CARS');
        if (t.ins || t.insOf) return fail('A CAR IS ALREADY BEING ADDED TO THIS TRAIN');
        if (!t.valid) return fail('CARS ARE INSERTED INTO COMPLETE, WORKING TRAINS ONLY');
        if (t.robbed) return fail('THE TRAIN IS BEING ROBBED');
        if (t.v !== 0 || Math.abs(t.pos - Math.round(t.pos / 32) * 32) >= 2.5) return fail('THE TRAIN MUST STAND STILL — PAUSE OR STOP IT FIRST');
        const body = this.railBodySteps(t), n = t.cars.length;
        if (body.length !== n) return fail('THE TRAIN MUST STAND STILL — PAUSE OR STOP IT FIRST');
        const j = body.findIndex(s => s.c === c && s.r === r);
        if (j < 0) return null;
        const k0 = n - 1 - j;                                  // car index (head = 0) under the cursor
        const P0 = this.railStepPoint(body[j], 0), P1 = this.railStepPoint(body[j], 1);   // P1 = toward the head
        const L2 = Math.max(1e-6, (P1.x - P0.x) ** 2 + (P1.y - P0.y) ** 2);
        const frac = ((wx - P0.x) * (P1.x - P0.x) + (wy - P0.y) * (P1.y - P0.y)) / L2;
        const g = Math.max(1, Math.min(n - 1, frac >= 0.5 ? k0 : k0 + 1));   // the new car goes between car g-1 and car g
        const opts = [];
        const fx = this.railInsExt(body, true), bx = this.railInsExt(body, false);
        if (fx) opts.push({ dir: 'front', cnt: g, ext: fx });
        if (bx) opts.push({ dir: 'back', cnt: n - g, ext: bx });
        if (!opts.length) return fail('NO FREE TRACK BEYOND EITHER END OF THE TRAIN TO MAKE ROOM');
        opts.sort((a, b) => a.cnt - b.cnt);
        const op = opts[0];
        let gap, moved, newSteps;
        if (op.dir === 'front') { gap = body[n - g]; moved = t.cars.slice(0, g); newSteps = body.slice(n - g + 1).concat([op.ext]); }
        else { gap = body[n - g - 1]; moved = t.cars.slice(g); newSteps = [op.ext].concat(body.slice(0, n - g - 1)); }
        if (railOpp(gap.a) !== gap.b) return fail('A CAR CAN ONLY BE INSERTED ON STRAIGHT TRACK');
        // where every moved car ends up (the preview slides them there)
        const targets = new Map(), L = newSteps.length * 32;
        moved.forEach((id, i) => {
            const car = this.getEntityById(id);
            const p = this.railPathPoint(newSteps, L - 16 - 32 * i);
            targets.set(id, { x: p.x, y: p.y, ang: p.ang + (car && car.flip ? Math.PI : 0) });
        });
        const axis = (gap.a === 1 || gap.a === 3) ? 'h' : 'v';
        return { ok: true, insert: true, train: t, g, dir: op.dir, gap: { c: gap.c, r: gap.r, a: gap.a, b: gap.b }, moved, newSteps, targets,
            tiles: [{ c: gap.c, r: gap.r }], c: gap.c, r: gap.r, axis, x: gap.c * TILE_SIZE + 16, y: gap.r * TILE_SIZE + 16 };
    },

    // the click: blueprint in the gap, train split, the moved part one tile further on
    railInsertCar(type, chk) {
        const t = chk.train, n = t.cars.length, body = this.railBodySteps(t);
        const res = this.railCreateBlueprint(type, chk.x, chk.y, { fields: { axis: chk.axis } });
        if (res.err) return res;
        const bld = res.bld;
        // where the moved cars are drawn right now (the preview may have slid them already)
        const pv = this.railInsertPreview(true);
        const before = new Map(this.railCars(t).map(c => {
            let x = c.x, y = c.y;
            const tg = pv && pv.trainId === t.id ? pv.targets.get(c.id) : null;
            if (tg) { x += (tg.x - x) * pv.k; y += (tg.y - y) * pv.k; }
            return [c.id, { x, y }];
        }));
        this._railInsPv = null;
        const wasAuto = t.mode === 'auto' && !t.paused && t.sched.stops.length > 0;
        const g = chk.g;
        let frontSteps = body.slice(n - g), backSteps = body.slice(0, n - g);
        if (chk.dir === 'front') frontSteps = chk.newSteps; else backSteps = chk.newSteps;
        const backCars = t.cars.slice(g);
        t.cars = t.cars.slice(0, g);
        t.steps = frontSteps.map(s => Object.assign({}, s)); t.pos = t.steps.length * 32;
        t.v = 0; t.resv = 0; t.dwell = null; t.dest = null; t.routeDest = null; t.mode = 'idle';
        const B = this.railNewTrain({ cars: backCars, steps: backSteps.map(s => Object.assign({}, s)), pos: backSteps.length * 32 });
        B.insOf = t.id;
        t.ins = { bld: bld.id, moved: chk.dir === 'front' ? t.id : B.id, dir: chk.dir, gap: chk.gap, resume: wasAuto, type };
        this.railValidate(t); this.railValidate(B);
        this.railPoseCars(t); this.railPoseCars(B);
        for (const c of this.railCars(t).concat(this.railCars(B))) {
            const b = before.get(c.id);
            if (b && Math.hypot(b.x - c.x, b.y - c.y) > 1) c._shunt = { dx: b.x - c.x, dy: b.y - c.y, t0: this.elapsedTime };
        }
        this._railOcc = null;
        this.railMarkDirty();
        return { bld, train: t };
    },

    // blueprints that vanished before they were finished: close the gap again (from updateTrains, once a second)
    railInsertTick() {
        for (const t of (this.trains || []).slice()) {
            if (!t.ins || t.ins.undo) continue;
            const b = this.getEntityById(t.ins.bld);
            if (b && !b._removed) continue;   // still a blueprint, or already a car waiting to couple
            this.railInsertUndo(t);
        }
        for (const t of this.trains || []) if (t.insOf && !this.railTrain(t.insOf)) delete t.insOf;
    },
    railInsertUndo(t) {
        const ins = t.ins;
        ins.undo = true;
        const M = this.railTrain(ins.moved);
        if (!M || M.v !== 0) return;
        const body = this.railBodySteps(M);
        if (body.length !== M.cars.length || !body.length) return;
        const before = new Map(this.railCars(M).map(c => [c.id, { x: c.x, y: c.y }]));
        M.steps = ins.dir === 'front' ? [Object.assign({}, ins.gap)].concat(body.slice(0, -1)) : body.slice(1).concat([Object.assign({}, ins.gap)]);
        M.pos = M.steps.length * 32;
        this.railPoseCars(M);
        for (const c of this.railCars(M)) { const b = before.get(c.id); if (b && Math.hypot(b.x - c.x, b.y - c.y) > 1) c._shunt = { dx: b.x - c.x, dy: b.y - c.y, t0: this.elapsedTime }; }
        this._railOcc = null;
        this.railMergeAll();
    },
    // from railMergeAll after a coupling: the insertion record follows the surviving train; once it is complete again
    // the job is over (schedule resumed when it was running one). Returns true when it reported the result itself.
    railInsertMerged(keep, drop, resumeFn) {
        if (drop.ins && !keep.ins) keep.ins = drop.ins;
        delete drop.ins;
        if (drop.insOf) delete drop.insOf;
        if (!keep.valid || !keep.ins) return false;
        const I = keep.ins;
        delete keep.ins; delete keep.insOf;
        if (I.resume) resumeFn(keep);
        const name = (BUILDING_DEFS[I.type] && BUILDING_DEFS[I.type].name) || 'CAR';
        this.showRadio(I.undo ? `🚆 ${keep.name.toUpperCase()}: CAR INSERTION CANCELLED — TRAIN COUPLED AGAIN${I.resume && keep.mode === 'auto' ? ', SCHEDULE CONTINUES' : ''}.`
            : `🚆 ${keep.name.toUpperCase()}: ${name.toUpperCase()} INSERTED — ${keep.cars.length} CARS${I.resume && keep.mode === 'auto' ? ', SCHEDULE CONTINUES' : ' — READY (SCHEDULE [M])'}.`);
        return true;
    },
    // status line for the halves while they wait
    railInsertWhy(t) {
        if (t.ins && !t.ins.undo) return 'A CAR IS BEING INSERTED — WAITING FOR THE ENGINEERS TO BUILD IT';
        if (t.insOf) return 'A CAR IS BEING INSERTED — WAITING FOR THE ENGINEERS TO BUILD IT';
        return '';
    },

    // render-only preview while a module is placed over a train: { trainId, targets, k } or null.
    // `peek` = read the current state only (no update).
    railInsertPreview(peek) {
        const now = performance.now() / 1000;
        let S = this._railInsPv;
        if (!peek) {
            const type = this.buildPlacementType;
            let plan = null;
            if (type && RAIL_MODULES.includes(type) && this.mouseWorld && !this.isDragBuilding) {
                const chk = this.railInsertPlan(type, this.mouseWorld.x, this.mouseWorld.y);
                if (chk && chk.ok) plan = chk;
            }
            const key = plan ? `${plan.train.id}:${plan.g}:${plan.dir}` : '';
            if (plan) {
                if (!S || S.key !== key) this._railInsPv = S = { key, trainId: plan.train.id, targets: plan.targets, t0: now, out: null };
                else { S.targets = plan.targets; S.out = null; }
            } else if (S && S.out === null) S.out = now;
        }
        if (!S) return null;
        let k = Math.min(1, (now - S.t0) / RAIL_INSERT.slide);
        if (S.out !== null) {
            const ko = 1 - (now - S.out) / RAIL_INSERT.back;
            if (ko <= 0) { if (!peek) this._railInsPv = null; return null; }
            k = Math.min(k, ko);
        }
        k = k * k * (3 - 2 * k);
        return { trainId: S.trainId, targets: S.targets, k };
    }
});
