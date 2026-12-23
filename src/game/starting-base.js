'use strict';
// V14 (world update): RUINED STARTING BASE — the Command Center (unchanged, fully working) now stands in the remains of
// an earlier outpost: debris, scorch marks, abandoned equipment, broken perimeter wall sections with gaps, a damaged
// railway yard (broken track, a ruined Station Starter + Station Manager, a damaged train = locomotive + resource car +
// locomotive) and ONE working Resource Storage Depot connected to the HQ's network. Built once per new game
// (`this.startBase`, saved); older saves never receive one.
//
// RUINS (`ent.ruined`): finished player structures that do not work until restored — broken walls are not solid (no
// collision, no line-of-sight block, nobody mounts them), ruined track / stations / managers are left out of the rail
// index, a train with a ruined car is invalid (DAMAGED). The infected and bandits ignore ruins. Engineers (and
// mechanics) restore a ruin by an ordinary REPAIR order: on arrival the restoration is PAID once — walls / gates use
// the existing fortification repair rule (FORT_REPAIR cost from the missing HP, the 180 s repair cooldown, refused with
// enemies within 160 px), rail pieces cost RUIN.restoreMult of a new piece — directly from the storage network covering
// it, or as an engineer delivery (resource-logistics.js, action 'restore'); then the engineers bring it to full HP
// (RUIN.rate HP/s) and it becomes an ordinary working structure (intact art, upgradable, part of the network).

const RUIN = {
    wallHp: [0.08, 0.2],          // broken sections keep 8–20 % of their max HP
    standHp: [0.34, 0.55],        // a few sections still stand (solid, just battered)
    railHp: 0.22,                 // track / station / manager / cars
    restoreMult: 0.4,             // restoring a rail piece costs 40 % of a new one (Scrap and Oil)
    rate: 110,                    // HP/s an engineer or mechanic restores
    msgGap: 4                     // seconds between repeated "cannot restore" radio lines
};

RES_UPGRADE_ACTIONS.restore = {
    ok: (g, b) => !!b.ruined && !b.restorePaid && !b._removed,
    run: (g, b) => g.onRestorePaid(b)
};

// the base plan, relative to the HQ tile (hc, hr). Walls: [dc, dr, 'r' ruined | 's' standing]; runs keep gaps.
const START_BASE_PLAN = {
    depot: [[-6, 2], [-6, -2], [-6, 5], [5, 6]],
    railRows: [-6, -7, 6, 7],                 // candidate rows (offset) for the yard
    railSpan: [-9, 9],                        // track columns (offset); the station is centred on -6
    stationAt: -6, trainAt: [2, 3, 4], intact: [1, 5],
    walls: (() => {
        const out = [];
        const run = (c0, r0, c1, r1, pat) => { const n = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0)); for (let i = 0; i <= n; i++) { const c = c0 + Math.sign(c1 - c0) * i, r = r0 + Math.sign(r1 - r0) * i; out.push([c, r, pat[i % pat.length], c0 === c1 ? 'v' : 'h']); } };
        run(-11, -10, -8, -10, 'rrsr'); run(-3, -10, 1, -10, 'rsrrs'); run(7, -10, 12, -10, 'rrsrr');
        run(-11, -8, -11, -6, 'rsr'); run(-11, -1, -11, 3, 'rrsrr'); run(-11, 6, -11, 8, 'srr');
        run(-10, 8, -7, 8, 'rrsr'); run(-2, 8, 2, 8, 'rsrrs'); run(8, 8, 11, 8, 'rsrr');
        run(12, -8, 12, -5, 'srrr'); run(12, 0, 12, 3, 'rrsr'); run(12, 6, 12, 7, 'rr');
        return out;
    })(),
    decor: [['scorch', -3, -3], ['rubble', 3, -4], ['crates', -8, 3], ['truck', 7, -3, 0.25], ['tent', -4, 4], ['sandbags', 8, 2], ['tower', -9, -8, -0.4],
        ['barrels', 6, -8], ['oil', 0, 5], ['crater', -2, -8], ['rubble', 10, 5], ['wire', -6, -9], ['scorch', 9, -7], ['track_scrap', 4, -8, 0.2],
        ['rubble', -10, 4], ['crater', 4, 3], ['oil', -7, -4], ['wire', 9, 9, 1.57], ['scorch', -9, 7], ['barrels', -2, 6]]
};

defineGameMethods({
    // ------------------------------------------------------------------ generation (once per new game) -----------
    sbGround(c, r, foot = 1) {
        for (let rr = r; rr < r + foot; rr++) for (let cc = c; cc < c + foot; cc++) {
            const t = this.terrain && this.terrain[rr] && this.terrain[rr][cc];
            if (!t || t === 'water' || t === 'bridge' || t === 'mainland' || t === 'checkpoint') return false;
            if (this.blockedGrid[rr] && this.blockedGrid[rr][cc]) return false;
            if (cc < 4 || rr < 2 || cc > MAP_COLS - 5 || rr > MAP_ROWS - 5) return false;
            if (this.bridgeBuildAllowed && !this.bridgeBuildAllowed(cc, rr)) return false;
        }
        const x = (c + foot / 2) * TILE_SIZE, y = (r + foot / 2) * TILE_SIZE, half = foot * TILE_SIZE / 2;
        for (const e of this.entities) {
            if (e._removed) continue;
            if (!(e.category === 'building' || e.category === 'hive' || e.category === 'depot' || e.category === 'mercstruct' || e.category === 'fort' || e.category === 'shelter' || e.category === 'traincar')) continue;
            const ext = e.category === 'building' ? this.bldHalfExt(e) : { hx: e.radius || 16, hy: e.radius || 16 };
            if (Math.abs(e.x - x) < half + ext.hx - 2 && Math.abs(e.y - y) < half + ext.hy - 2) return false;
        }
        return true;
    },
    // a finished structure of the old base (no cost, no statistics, no radio)
    sbPlace(type, x, y, fields = {}, rotation = 0) {
        const real = type === 'traingate' ? 'gate' : type;
        const b = this.createBuilding(real, x, y, true, rotation);
        Object.assign(b, fields);
        if (typeof RAIL_FLAT !== 'undefined' && RAIL_FLAT.has(type)) { b.railFlat = true; b.vision = 0; }
        if (typeof RAIL_MODULES !== 'undefined' && RAIL_MODULES.includes(type)) b.railModule = true;
        if (b.railFlat || b.railModule || type === 'stationmgr') { b.tc = Math.floor(x / TILE_SIZE); b.tr = Math.floor(y / TILE_SIZE); }
        b.oldBase = true;
        return b;
    },
    sbRuin(b, frac) {
        b.ruined = true;
        b.hp = Math.max(1, Math.round(b.maxHp * frac));
        return b;
    },
    // V15 (starting situations): `perimeter` false = without the broken walls (EASY / MEDIUM have intact ones, start-setup.js)
    buildStartingBase(hq, perimeter = true) {
        if (!hq || this.startBase) return;
        const T = TILE_SIZE, P = START_BASE_PLAN;
        const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
        // deterministic per HQ position (keeps the RNG stream of the rest of the start untouched)
        let seed = (hc * 73856093) ^ (hr * 19349663);
        const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        const rec = { v: 1, hc, hr, depotId: null, trainId: null, decor: [] };
        this.startBase = rec;
        // 1. one working Resource Storage Depot beside the HQ (empty: the starting stock stays in the HQ — nothing is duplicated)
        for (const [dc, dr] of P.depot) {
            const c0 = hc + dc - 1, r0 = hr + dr - 1;
            if (!this.sbGround(c0, r0, 2)) continue;
            const d = this.createBuilding('storage', (hc + dc) * T, (hr + dr) * T, true);
            rec.depotId = d.id;
            break;
        }
        this.resMarkDirty();
        // 2. the railway yard: the first candidate row with the whole span (+ the manager's footprint) on open ground
        const [s0, s1] = P.railSpan;
        let R = null;
        for (const dr of P.railRows) {
            const r = hr + dr, mr = dr < 0 ? r - 2 : r + 1;
            let ok = true;
            for (let c = hc + s0; c <= hc + s1 && ok; c++) if (!this.sbGround(c, r)) ok = false;
            for (let c = hc + P.stationAt - 1; c <= hc + P.stationAt && ok; c++) for (let rr = mr; rr < mr + 2; rr++) if (!this.sbGround(c, rr)) ok = false;
            if (ok) { R = { r, mgrUp: dr < 0 }; break; }
        }
        if (R) {
            const r = R.r, st = hc + P.stationAt;
            for (let c = hc + s0; c <= hc + s1; c++) {
                if (c >= st - 1 && c <= st + 1) continue;   // the platform tiles
                const conn = (c > hc + s0 ? 8 : 0) | (c < hc + s1 ? 2 : 0);
                const t = this.sbPlace('rail', c * T + 16, r * T + 16, { conn, axis0: 'h' });
                const intact = c >= hc + P.intact[0] && c <= hc + P.intact[1];
                if (!intact) this.sbRuin(t, RUIN.railHp);
            }
            const S = this.sbPlace('station', st * T + 16, r * T + 16, { axis: 'h', tilesOcc: [{ c: st - 1, r }, { c: st, r }, { c: st + 1, r }], len: 3, stationName: 'Liberty Yard' });
            S.radius = 40;
            this.sbRuin(S, RUIN.railHp);
            // the 2x1 manager on the row touching the platform's long side (owner request after the Formation System
            // Revamp; the ground check above still reserves the old 2x2 area, so the yard is placed exactly as before)
            const my = R.mgrUp ? (r - 1) * T + 16 : (r + 1) * T + 16;
            const M = this.sbPlace('stationmgr', st * T, my, Object.assign({ stationId: S.id, rcfg: this.railDefaultCfg(), sup: 0, cargoCapacity: RAIL.mgrAmmoCap }, this.stationMgrShape(2, 1, R.mgrUp ? 2 : 0)));
            this.sbRuin(M, RUIN.railHp);
            ['locomotive', 'car_res', 'locomotive'].forEach((type, i) => {
                const c = hc + P.trainAt[i];
                const car = this.sbPlace(type, c * T + 16, r * T + 16, { axis: 'h' });
                this.sbRuin(car, 0.18 + rnd() * 0.12);
                if (type === 'locomotive') { car.fuel = 0; car.maxFuel = RAIL.fuelTank; }   // drained tanks
            });
            this.railMarkDirty();
            this.railIndex();
            this.railAdoptModules();
            const tr = (this.trains || []).find(t => this.railCars(t).some(c => c.oldBase));
            if (tr) { tr.name = 'Liberty Freight'; rec.trainId = tr.id; }
        }
        // 3. the perimeter remnants (broken sections, a few still standing; gaps keep every approach open)
        for (const [dc, dr, k, o] of perimeter ? P.walls : []) {
            const c = hc + dc, r = hr + dr;
            if (!this.sbGround(c, r)) continue;
            if (this.railTile && this.railTile(c, r)) continue;
            const w = this.sbPlace('wall', c * T + 16, r * T + 16, {}, o === 'v' ? 1 : 0);
            const [a, b] = k === 's' ? RUIN.standHp : RUIN.wallHp;
            w.hp = Math.max(1, Math.round(w.maxHp * (a + rnd() * (b - a))));
            if (k !== 's') w.ruined = true;
        }
        this.rebuildWallIndex();
        // 4. decor: debris, scorch, abandoned equipment (visual only — never blocks movement or placement)
        for (const [k, dc, dr, rot] of P.decor) {
            const c = hc + dc, r = hr + dr;
            const t = this.terrain && this.terrain[r] && this.terrain[r][c];
            if (!t || t === 'water' || t === 'bridge' || t === 'mainland' || (this.blockedGrid[r] && this.blockedGrid[r][c])) continue;
            rec.decor.push({ k, x: c * T + 16 + Math.round((rnd() - 0.5) * 12), y: r * T + 16 + Math.round((rnd() - 0.5) * 12), a: rot !== undefined ? rot : (rnd() - 0.5) * 0.6 });
        }
        this._navCheckT = 0;
    },

    // ------------------------------------------------------------------ ruins: rules ---------------------------
    isRuin(e) { return !!(e && e.ruined && !e._removed); },
    ruinRestoreCost(e) {
        if (!e) return { scrap: 0, fuel: 0 };
        if (e.type === 'wall' || e.type === 'gate') { const c = this.fortRepairCost(e); return { scrap: c.scrap, fuel: c.fuel }; }
        const def = BUILDING_DEFS[e.railGate ? 'traingate' : e.type] || {};
        return { scrap: Math.ceil((def.scrap || 0) * RUIN.restoreMult), fuel: Math.ceil((def.fuel || 0) * RUIN.restoreMult) };
    },
    // why a ruin cannot be paid for right now ('' = it can)
    ruinRestoreBlock(e) {
        if (!this.isRuin(e)) return 'gone';
        if (e.restorePaid || e.matJob) return '';
        if (e.type === 'wall' || e.type === 'gate') {
            if (this.fortRepairCooldown(e) > 0) return 'cooldown';
            if (this.fortEnemyNear(e)) return 'enemies';
        }
        return '';
    },
    ruinStatusText(e) {
        if (!this.isRuin(e)) return '';
        const c = this.ruinRestoreCost(e);
        if (e.restorePaid) return `RESTORING — ENGINEERS AT WORK (${Math.round(e.hp / e.maxHp * 100)}%)`;
        if (e.matJob) return 'RESTORATION MATERIALS ON THE WAY';
        const why = this.ruinRestoreBlock(e);
        if (why === 'cooldown') return `DAMAGED — REPAIR AVAILABLE IN ${this.formatClock(this.fortRepairCooldown(e))}`;
        if (why === 'enemies') return 'DAMAGED — CANNOT REPAIR WHILE ENEMIES ARE NEARBY';
        return `${e.wrecked ? 'WRECKED' : 'DAMAGED'} — NOT FUNCTIONAL · RESTORE: ENGINEER REPAIR (${c.scrap} SCRAP${c.fuel ? ' / ' + c.fuel + ' OIL' : ''})`;
    },
    ruinSay(ent, msg) {
        if ((ent._ruinMsgAt || -99) + RUIN.msgGap > this.elapsedTime) return;
        ent._ruinMsgAt = this.elapsedTime;
        this.showRadio(msg);
    },
    // the repair state on a ruin (called from updateFriendlyMobile). Returns true when it handled the frame.
    ruinRepairStep(ent, target, dt) {
        if (!this.isRuin(target)) return false;
        if (target.matJob) { this.engineerMatStep(ent, target, dt); ent.repairing = false; return true; }
        const reach = ent.radius + (target.category === 'building' ? (target.size || 1) * TILE_SIZE / 2 : target.radius) + 18;
        const d = Math.hypot(target.x - ent.x, target.y - ent.y);
        if (d > reach) { ent.repairing = false; this.moveEntityToward(ent, target.x, target.y, dt); return true; }
        if (ent.velocity) { ent.velocity.x *= 0.5; ent.velocity.y *= 0.5; }
        ent.angle = Math.atan2(target.y - ent.y, target.x - ent.x);
        if (!target.restorePaid) {
            const why = this.ruinRestoreBlock(target);
            if (why === 'enemies') { ent.repairing = false; this.ruinSay(ent, '🧱 CANNOT REPAIR WHILE ENEMIES ARE NEARBY — CLEAR THE AREA FIRST.'); return true; }
            if (why === 'cooldown') { this.ruinSay(ent, `🧱 THAT SECTION WAS JUST REPAIRED — AVAILABLE AGAIN IN ${this.formatClock(this.fortRepairCooldown(target))}.`); ent.state = 'idle'; ent.targetId = null; ent.repairing = false; return true; }
            const c = this.ruinRestoreCost(target), batch = {};
            const r = this.payOrDeliver(target, c.scrap, c.fuel, 'restore', {}, batch);
            if (r === 'paid') this.onRestorePaid(target);
            else if (r === 'job') { this.ruinSay(ent, `🛠 RESTORING ${this.ruinName(target)} — ENGINEER DELIVERY OF ${c.scrap} SCRAP${c.fuel ? ' / ' + c.fuel + ' OIL' : ''} REQUIRED.`); return true; }
            else { this.ruinSay(ent, '🧱 ' + this.payFailText(batch, 'RESTORATION')); ent.state = 'idle'; ent.targetId = null; ent.repairing = false; return true; }
        }
        const before = target.hp;
        target.hp = Math.min(target.maxHp, target.hp + RUIN.rate * dt);
        ent.repairing = true;
        ent.repairFx = (ent.repairFx || 0) + (target.hp - before);
        if (ent.repairFx >= 60) { this.particles.push({ x: target.x + (Math.random() - 0.5) * 16, y: target.y - 14, vy: -18, text: `+${Math.round(ent.repairFx)}`, color: '#f2cc60', life: 0.8, maxLife: 0.8 }); ent.repairFx = 0; }
        if (Math.random() < 0.3) this.spawnImpactParticles(target.x, target.y, '#f2cc60', 1);
        if (target.hp >= target.maxHp) this.finishRestore(target);
        return true;
    },
    ruinName(e) { return ((BUILDING_DEFS[e.railGate ? 'traingate' : e.type] || {}).name || e.name || 'STRUCTURE').toUpperCase(); },
    onRestorePaid(b) {
        if (!this.isRuin(b) || b.restorePaid) return;
        b.restorePaid = true;
        if (b.type === 'wall' || b.type === 'gate') b.repairAt = this.elapsedTime;   // the ordinary 180 s repair cooldown starts
        if (this.selectedIds.has(b.id)) this.updateSelectionUI();
    },
    finishRestore(b) {
        if (!this.isRuin(b)) return;
        b.ruined = false; delete b.restorePaid; delete b.wrecked;   // V14 (train damage): a restored wreck is a working car again
        b.hp = b.maxHp;
        if (b.type === 'wall' || b.type === 'gate') b.repairAt = this.elapsedTime;   // the normal repair cooldown runs from the finished restoration
        this.spawnImpactParticles(b.x, b.y, '#3fb950', 12);
        if (b.type === 'wall' || b.type === 'gate') { this.rebuildWallIndex(); this._navCheckT = 0; }
        if (b.railFlat || b.type === 'stationmgr' || b.category === 'traincar' || b.railGate) this.railMarkDirty();
        if (b.category === 'traincar') {
            const t = this.railTrainOfCar(b);
            if (t) {
                const was = t.valid;
                this.railValidate(t);
                if (t.valid && !was) this.showRadio(`🚆 ${t.name.toUpperCase()} RESTORED — ALL CARS REPAIRED. READY (SCHEDULE [M]).`);
            }
        }
        this.resMarkDirty();
        if (b.type !== 'wall' && b.type !== 'gate' && b.type !== 'rail') this.showRadio(`🛠 ${this.ruinName(b)} RESTORED — FULLY OPERATIONAL.`);
        if (this.selectedIds.has(b.id)) { this.updateSelectionUI(); this.updateCommandGrid(); }
    },
    // selection card lines of this update (ruins here; rooftop / survivor parts are added by their own files)
    worldStatusParts(ent) {
        const out = [];
        if (this.isRuin(ent)) out.push(`<span style="color:#ffa657">🧱 ${this.ruinStatusText(ent)}</span>`);
        if (this.roofStatusParts) out.push(...this.roofStatusParts(ent));
        return out;
    },

    // ------------------------------------------------------------------ rendering ------------------------------
    renderBaseDecor(ctx) {
        const rec = this.startBase;
        if (!rec || !rec.decor || !rec.decor.length) return;
        for (const d of rec.decor) {
            const spr = BASE_DECOR_SPR[d.k];
            if (!spr) continue;
            if (!this.railInView(d.x, d.y, 60)) continue;
            const c = Math.floor(d.x / TILE_SIZE), r = Math.floor(d.y / TILE_SIZE);
            if (!this.cheatOn('noFog') && !(this.fog[r] && this.fog[r][c])) continue;
            if (!d.a) { ctx.drawImage(spr, d.x - spr.width / 2, d.y - spr.height / 2); continue; }   // Optimization pass: no state save for an unrotated piece
            ctx.save();
            ctx.translate(d.x, d.y);
            ctx.rotate(d.a);
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            ctx.restore();
        }
    },
    // soot / cracks over a ruined structure's own art (walls use their broken sprites instead)
    drawRuinOverlay(ctx, ent, w, h) {
        const ov = ruinOverlay(Math.round(w), Math.round(h), ent.id);
        ctx.save();
        ctx.translate(ent.x, ent.y);
        if (ent.category === 'traincar') ctx.rotate(ent.angle || 0);
        ctx.globalAlpha = 0.9;
        ctx.drawImage(ov, -w / 2, -h / 2);
        ctx.restore();
        // a thin wisp of smoke over badly damaged pieces (render-only)
        if (ent.hp / ent.maxHp < 0.4 && (this.cam.zoom || 1) >= 0.6) {
            const t = (this.elapsedTime + ent.id * 0.37) % 3;
            ctx.fillStyle = `rgba(60,60,60,${0.25 * (1 - t / 3)})`;
            ctx.beginPath(); ctx.arc(ent.x + t * 3, ent.y - 6 - t * 8, 3 + t * 2, 0, Math.PI * 2); ctx.fill();
        }
    },
    ruinWallSprite(ent, m) {
        const t3 = (ent.tier || 0) >= 3;
        if (m === 0) return this.wallOrientation(ent) === 'v' ? SpriteBank.wall_ruin_lone_v : SpriteBank.wall_ruin_lone_h;
        return (t3 ? SpriteBank.wall_ruin_t3 : SpriteBank.wall_ruin)[m];
    }
});
