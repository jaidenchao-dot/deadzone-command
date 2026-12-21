'use strict';
// V14 (world update): ROOFTOP COMBAT — infantry (and rooftop survivors) on the flat roofs of the city's buildings.
//
// A unit on a roof keeps its LOGICAL position on the roof tile it stands on (inside the building's footprint, which is
// blocked ground) and carries `ent.roof` = structKey(b). It is DRAWN at the roof's height (the roof art is offset up /
// left by `roofOff`), moves only over intact roof cells (`b.cells`, the V13 section damage), never pushes or is pushed
// by anything on the ground, and reaches the roof / the ground only through the building's ACCESS POINT: a stairwell
// hatch on a perimeter cell whose outside tile is open ground (cached per building and damage version — a hole blown
// in the roof opens new ways down into the rubble). Climbing is a short animated transition (`ent.roofClimb`), never a
// teleport.
//   * EDGE ZONE: a unit within ROOF.edgeIn px of the roof's real outline (outer edge or a destroyed cell) is at the edge;
//     it leaves it only beyond ROOF.edgeOut px (hysteresis). Only units at the edge fire (automatic and ordered) — an
//     ordered attack walks the unit to the nearest edge point first.
//   * CONCEALMENT: the infected never target anything on a roof (melee cannot reach it; Spitters cannot target or hit
//     it — acid splash and puddles skip roof units). Units at the edge or that fired in the last ROOF.revealT s are
//     EXPOSED: bandits may shoot them, and nearby hordes are drawn to the building below. Explosions, artillery,
//     bombs and collapse still harm roof units — they are not invulnerable.
//   * COLLAPSE: when the section under a unit is destroyed it falls (ROOF.fallDmg of max HP, once per fall) onto the
//     rubble of that tile (or the nearest walkable spot).
// Orders: right-click a roof with infantry = 'roof' order (Shift queues it; several units spread over the roof); any
// ground order makes a roof unit walk to an access point and climb down first; Stop works (a climb in progress is
// finished first, then the unit holds).

const ROOF = {
    climbTime: 1.3,          // seconds for a climb up or down
    edgeIn: 13,              // px from the outline: enters the edge zone
    edgeOut: 21,             // px: leaves it (hysteresis)
    revealT: 4,              // seconds a unit stays exposed after firing
    rangeBonus: 1.15,        // weapon range on a roof (like a wall, a little less)
    visionBonus: 1.25,
    fallDmg: 0.35,           // fraction of max HP lost in a fall (min 25)
    alertEvery: 1.2,         // seconds between "the horde hears the shooting" checks of an exposed unit
    alertRadius: 260
};

defineGameMethods({
    // ------------------------------------------------------------------ structure helpers ---------------------
    roofOffOf(b) { return Math.min(18, Math.floor((b.heightPx || 12) * 0.5)); },
    structByKey(key) {
        if (!key) return null;
        const k = String(key).split(','), c = +k[0], r = +k[1];
        const b = this.cityStructAtTile(c, r);
        return b && this.structKey(b) === key ? b : null;
    },
    roofCellIntact(b, i) { return i >= 0 && i < b.w * b.h && (!b.cells || b.cells[i] > 0); },
    // intact roof cell index under a LOGICAL point, or -1
    roofCellAt(b, x, y) {
        const cc = Math.floor(x / TILE_SIZE) - b.c, rr = Math.floor(y / TILE_SIZE) - b.r;
        if (cc < 0 || rr < 0 || cc >= b.w || rr >= b.h) return -1;
        const i = rr * b.w + cc;
        return this.roofCellIntact(b, i) ? i : -1;
    },
    roofCellCenter(b, i) { return { x: (b.c + (i % b.w) + 0.5) * TILE_SIZE, y: (b.r + Math.floor(i / b.w) + 0.5) * TILE_SIZE }; },
    roofHasIntact(b) { if (!b.cells) return true; for (const v of b.cells) if (v > 0) return true; return false; },
    // where a unit on this roof is drawn (the roof art is lifted by roofOff)
    roofLift(ent) {
        let b = null, k = 1;
        if (ent.roofClimb) { b = this.structByKey(ent.roofClimb.key); const t = Math.min(1, ent.roofClimb.t / ROOF.climbTime); k = ent.roofClimb.dir > 0 ? t : 1 - t; }
        else if (ent.roof) b = this.structByKey(ent.roof);
        if (!b) return null;
        const off = this.roofOffOf(b) * k;
        return { dx: -off * 0.35, dy: -off };
    },
    roofDrawPos(ent) { const l = (ent.roof || ent.roofClimb) ? this.roofLift(ent) : null; return l ? { x: ent.x + l.dx, y: ent.y + l.dy } : ent; },
    // the roof under a SCREEN-space world point (the click lands on the drawn, lifted roof) -> { b, i, x, y } (logical)
    roofAtPoint(wx, wy) {
        const T = TILE_SIZE;
        for (let dy = 0; dy <= 20; dy += 6) for (let dx = 0; dx <= 8; dx += 4) {
            const b = this.cityStructAtTile(Math.floor((wx + dx) / T), Math.floor((wy + dy) / T));
            if (!b || b.seg) continue;   // V14 (New Jersey Sector): a compound wall segment is not a roof
            const off = this.roofOffOf(b), lx = wx + off * 0.35, ly = wy + off;
            const i = this.roofCellAt(b, lx, ly);
            if (i >= 0) return { b, i, x: lx, y: ly };
        }
        return null;
    },

    // ------------------------------------------------------------------ access points ---------------------------
    // every perimeter (or hole-side) roof cell whose outside neighbour is open, walkable ground; cached per damage version
    roofAccessList(b) {
        const ver = (b._ver || 0) + ':' + (this.wallVersion || 0);
        if (b._acc && b._accV === ver) return b._acc;
        const out = [];
        const T = TILE_SIZE, sides = [[0, 1, 0], [1, 0, 1], [0, -1, 2], [-1, 0, 3]];   // south first: the front of the art
        for (let i = 0; i < b.w * b.h; i++) {
            if (!this.roofCellIntact(b, i)) continue;
            const cc = i % b.w, rr = Math.floor(i / b.w);
            for (const [dc, dr, pri] of sides) {
                const nc = cc + dc, nr = rr + dr;
                const inside = nc >= 0 && nr >= 0 && nc < b.w && nr < b.h;
                if (inside && this.roofCellIntact(b, nr * b.w + nc)) continue;
                const gc = b.c + nc, gr = b.r + nr;
                const row = this.blockedGrid[gr];
                if (!row || row[gc] === undefined || row[gc]) continue;
                const t = this.terrain[gr] && this.terrain[gr][gc];
                if (!t || t === 'water' || t === 'mainland' || t === 'checkpoint') continue;
                if (this.wallTiles && this.wallTiles.has(gr * MAP_COLS + gc)) continue;
                out.push({ i, gc, gr, gx: gc * T + 16, gy: gr * T + 16, rx: (b.c + cc + 0.5) * T, ry: (b.r + rr + 0.5) * T, pri: inside ? 4 : pri });
            }
        }
        out.sort((a, b2) => a.pri - b2.pri);
        b._acc = out; b._accV = ver;
        return out;
    },
    // the access point to use: from the ground, the one nearest the unit (stairwells on the front first);
    // from the roof, the one reachable over intact cells nearest along the roof
    roofAccessFor(b, x, y, fromCell = -1) {
        const list = this.roofAccessList(b);
        if (!list.length) return null;
        if (fromCell >= 0) {
            const dist = this.roofBfs(b, fromCell);
            let best = null, bd = Infinity;
            for (const a of list) { const d = dist[a.i]; if (d < 0) continue; const s = d * 32 + Math.hypot(a.gx - x, a.gy - y) * 0.15; if (s < bd) { bd = s; best = a; } }
            return best;
        }
        let best = null, bd = Infinity;
        for (const a of list) { const s = Math.hypot(a.gx - x, a.gy - y) + a.pri * 24; if (s < bd) { bd = s; best = a; } }
        return best;
    },
    // breadth-first distances over intact cells (small: a roof is at most a few dozen cells)
    roofBfs(b, from) {
        const N = b.w * b.h, dist = new Int16Array(N).fill(-1);
        if (!this.roofCellIntact(b, from)) return dist;
        const q = [from]; dist[from] = 0;
        for (let h = 0; h < q.length; h++) {
            const i = q[h], cc = i % b.w, rr = Math.floor(i / b.w);
            for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nc = cc + dc, nr = rr + dr;
                if (nc < 0 || nr < 0 || nc >= b.w || nr >= b.h) continue;
                const j = nr * b.w + nc;
                if (dist[j] >= 0 || !this.roofCellIntact(b, j)) continue;
                dist[j] = dist[i] + 1; q.push(j);
            }
        }
        return dist;
    },
    roofPath(b, from, to) {
        if (from === to) return [to];
        const N = b.w * b.h, prev = new Int16Array(N).fill(-1), seen = new Uint8Array(N);
        const q = [from]; seen[from] = 1;
        for (let h = 0; h < q.length; h++) {
            const i = q[h];
            if (i === to) break;
            const cc = i % b.w, rr = Math.floor(i / b.w);
            for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nc = cc + dc, nr = rr + dr;
                if (nc < 0 || nr < 0 || nc >= b.w || nr >= b.h) continue;
                const j = nr * b.w + nc;
                if (seen[j] || !this.roofCellIntact(b, j)) continue;
                seen[j] = 1; prev[j] = i; q.push(j);
            }
        }
        if (!seen[to]) return null;
        const path = [];
        for (let i = to; i !== from && i >= 0; i = prev[i]) path.push(i);
        return path.reverse();
    },

    // ------------------------------------------------------------------ movement ------------------------------
    // called from moveEntityToward for anything with ent.roof: walk over the roof, or to an access point and down
    roofMove(ent, tx, ty, dt) {
        const b = this.structByKey(ent.roof);
        if (!b) { this.roofFall(ent, null, true); return; }
        let cur = this.roofCellAt(b, ent.x, ent.y);
        if (cur < 0) { this.roofFall(ent, b); return; }
        const goal = this.roofCellAt(b, tx, ty);
        if (goal >= 0) { this.roofWalk(ent, b, cur, goal, tx, ty, dt); return; }
        // the target is on the ground (or another roof): the nearest way down first
        const acc = this.roofAccessFor(b, tx, ty, cur);
        if (!acc) { this.roofSay(ent, '🏢 NO WAY DOWN FROM THIS ROOF — THE STAIRWELLS ARE BLOCKED.'); return; }
        if (cur === acc.i && Math.hypot(acc.rx - ent.x, acc.ry - ent.y) < 7) { this.startRoofClimb(ent, b, acc, -1); return; }
        this.roofWalk(ent, b, cur, acc.i, acc.rx, acc.ry, dt);
    },
    roofWalk(ent, b, cur, goal, tx, ty, dt) {
        let p = ent._rpath;
        if (!p || p.ver !== (b._ver || 0) || p.goal !== goal || p.from !== cur) {
            const cells = this.roofPath(b, cur, goal);
            p = ent._rpath = { ver: b._ver || 0, goal, from: cur, cells: cells || [] };
        }
        let wx = tx, wy = ty;
        if (p.cells.length && cur !== goal) {
            const next = p.cells[0] === cur ? p.cells[1] : p.cells[0];
            if (next !== undefined && next !== goal) { const c = this.roofCellCenter(b, next); wx = c.x; wy = c.y; }
            else if (next === goal) { const c = goal === this.roofCellAt(b, tx, ty) ? { x: tx, y: ty } : this.roofCellCenter(b, goal); wx = c.x; wy = c.y; }
        }
        this.steerToward(ent, wx, wy, dt);
    },
    startRoofClimb(ent, b, acc, dir) {
        ent.roofClimb = dir > 0
            ? { dir: 1, t: 0, key: this.structKey(b), fx: ent.x, fy: ent.y, tx: acc.rx, ty: acc.ry }
            : { dir: -1, t: 0, key: this.structKey(b), fx: ent.x, fy: ent.y, tx: acc.gx, ty: acc.gy };
        if (dir < 0) ent.roof = null;   // on the ladder: no longer on the roof surface (the lift is drawn from the climb)
        ent.vx = 0; ent.vy = 0; ent._rpath = null; ent.atEdge = false;
        if (ent.nav) ent.nav.path = null;
    },
    updateRoofClimb(ent, dt) {
        const C = ent.roofClimb;
        C.t += dt;
        const k = Math.min(1, C.t / ROOF.climbTime);
        const e = k * k * (3 - 2 * k);
        ent.x = C.fx + (C.tx - C.fx) * e; ent.y = C.fy + (C.ty - C.fy) * e;
        ent.angle = Math.atan2(C.ty - C.fy, C.tx - C.fx);
        ent.vx = 0; ent.vy = 0;
        if (k < 1) return;
        ent.roofClimb = null;
        if (C.dir > 0) {
            const b = this.structByKey(C.key);
            if (b && this.roofCellAt(b, ent.x, ent.y) >= 0) { ent.roof = C.key; ent._roofEdgeT = 0; this.updateRoofEdge(ent, b); }
            else this.roofFall(ent, b, true);   // the hatch collapsed during the climb
        } else ent.roof = null;
        if (this.selectedIds.has(ent.id)) this.updateSelectionUI();
    },
    roofSay(ent, msg) {
        if ((ent._roofMsgAt || -99) + 4 > this.elapsedTime) return;
        ent._roofMsgAt = this.elapsedTime;
        if (ent.faction === 'player') this.showRadio(msg);
    },

    // ------------------------------------------------------------------ the 'roof' order ------------------------
    // state 'roofgo': ent.roofGo = { key, x, y } (logical point on that roof)
    updateRoofGo(ent, dt) {
        const g = ent.roofGo, b = g && this.structByKey(g.key);
        if (!b || !this.roofHasIntact(b)) { ent.state = 'idle'; ent.roofGo = null; this.roofSay(ent, '🏢 THAT ROOF IS GONE.'); return; }
        let ti = this.roofCellAt(b, g.x, g.y);
        if (ti < 0) { const any = b.cells ? b.cells.findIndex(v => v > 0) : 0; if (any < 0) { ent.state = 'idle'; ent.roofGo = null; return; } const c = this.roofCellCenter(b, any); g.x = c.x; g.y = c.y; ti = any; }
        if (ent.roof === g.key) {
            if (Math.hypot(g.x - ent.x, g.y - ent.y) < 6) { ent.state = 'idle'; ent.roofGo = null; this.coastEntity(ent, dt); return; }
            this.roofMove(ent, g.x, g.y, dt);
            return;
        }
        if (ent.roof) {   // on another roof: down first (roofMove climbs down toward the target building)
            this.roofMove(ent, b.x + b.pxW / 2, b.y + b.pxH + 16, dt);
            return;
        }
        const acc = this.roofAccessFor(b, ent.x, ent.y);
        if (!acc) { ent.state = 'idle'; ent.roofGo = null; this.roofSay(ent, '🏢 NO ROOF ACCESS — EVERY STAIRWELL OF THIS BUILDING IS BLOCKED.'); return; }
        if (Math.hypot(acc.gx - ent.x, acc.gy - ent.y) < 10) { this.startRoofClimb(ent, b, acc, 1); return; }
        this.moveEntityToward(ent, acc.gx, acc.gy, dt);
    },
    // who may go up: infantry on foot (not vehicles, aircraft, passengers, wall crews)
    canUseRoof(u) { return !!u && u.category === 'unit' && !u.isAir && !u.canFly && !u.onWall && u.faction === 'player'; },
    // right-click on a roof with infantry selected: one 'roof' order each, spread over the intact cells near the click
    issueRoofOrder(units, hit, queue) {
        const b = hit.b, key = this.structKey(b);
        const dist = this.roofBfs(b, hit.i);
        const cells = [];
        for (let i = 0; i < dist.length; i++) if (dist[i] >= 0) cells.push(i);
        cells.sort((a, c) => dist[a] - dist[c]);
        const offs = [[0, 0], [-8, -6], [8, 6], [8, -6], [-8, 6]];
        units.forEach((u, k) => {
            const cell = cells[Math.floor(k / offs.length) % Math.max(1, cells.length)];
            const c = cell === hit.i && k === 0 ? { x: hit.x, y: hit.y } : this.roofCellCenter(b, cell);
            const o = offs[k % offs.length];
            this.issueOrders([u], { kind: 'roof', key, x: c.x + (k ? o[0] : 0), y: c.y + (k ? o[1] : 0) }, queue);
        });
        this.pings.push({ x: hit.x - this.roofOffOf(b) * 0.35, y: hit.y - this.roofOffOf(b), color: '#f2cc60', life: 0.7 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🏢 ${units.length} UNIT(S) ${queue ? 'QUEUED' : 'MOVING'} TO THE ROOF OF ${String(b.label || 'THE BUILDING').toUpperCase()} — UP THE STAIRWELL.`);
    },

    // ------------------------------------------------------------------ per frame ------------------------------
    // edge status, exposure, horde attraction, integrity of the cell underfoot (players and rooftop survivors)
    updateRoofUnit(ent, dt) {
        if (ent.state === 'roofgo') { this.updateRoofGo(ent, dt); return true; }
        if (!ent.roof) return false;
        const b = this.structByKey(ent.roof);
        if (!b) { this.roofFall(ent, null, true); return false; }
        if (this.roofCellAt(b, ent.x, ent.y) < 0) { this.roofFall(ent, b); return false; }
        this.updateRoofEdge(ent, b);
        // an exposed shooter is heard: the hive mind pulls nearby infected to the building below
        if (this.roofExposed(ent)) {
            ent._roofAlertT = (ent._roofAlertT || 0) - dt;
            if (ent._roofAlertT <= 0) {
                ent._roofAlertT = ROOF.alertEvery;
                if ((ent._roofShotAt || -99) + ROOF.revealT > this.elapsedTime && this.raiseAlert) this.raiseAlert(ent.x, ent.y, 2);
            }
        }
        return false;
    },
    // distance from the unit to the roof's real outline (outer edge or a destroyed neighbour cell), with hysteresis
    roofEdgeDist(ent, b) {
        const T = TILE_SIZE;
        const cc = Math.floor(ent.x / T) - b.c, rr = Math.floor(ent.y / T) - b.r;
        const lx = ent.x - (b.c + cc) * T, ly = ent.y - (b.r + rr) * T;
        const open = (c, r) => c < 0 || r < 0 || c >= b.w || r >= b.h || !this.roofCellIntact(b, r * b.w + c);
        let d = Infinity;
        if (open(cc, rr - 1)) d = Math.min(d, ly);
        if (open(cc, rr + 1)) d = Math.min(d, T - ly);
        if (open(cc - 1, rr)) d = Math.min(d, lx);
        if (open(cc + 1, rr)) d = Math.min(d, T - lx);
        if (open(cc - 1, rr - 1)) d = Math.min(d, Math.hypot(lx, ly));
        if (open(cc + 1, rr - 1)) d = Math.min(d, Math.hypot(T - lx, ly));
        if (open(cc - 1, rr + 1)) d = Math.min(d, Math.hypot(lx, T - ly));
        if (open(cc + 1, rr + 1)) d = Math.min(d, Math.hypot(T - lx, T - ly));
        return d;
    },
    updateRoofEdge(ent, b) {
        const d = this.roofEdgeDist(ent, b);
        if (ent.atEdge) { if (d > ROOF.edgeOut) ent.atEdge = false; }
        else if (d <= ROOF.edgeIn) ent.atEdge = true;
        return ent.atEdge;
    },
    roofCanFire(ent) { return !ent.roof || !!ent.atEdge; },
    roofExposed(ent) { return !!ent.roof && (ent.atEdge || (ent._roofShotAt || -99) + ROOF.revealT > this.elapsedTime); },
    // may `src` detect / target `ent`? (only for things on a roof)
    roofTargetable(src, ent) {
        if (!ent.roof && !ent.roofClimb) return true;
        if (ent.category === 'zombie') return true;   // V15: a Climber up there is in plain sight
        if (ent.roofClimb) return src.category !== 'zombie' || ent.roofClimb.t < 0.35;   // a soldier at the foot of the ladder can still be grabbed
        if (src.type === 'climber' && ent.faction === 'player' && (src.roof === ent.roof || this.roofExposed(ent))) return true;   // V15: gave itself away, or met on the same roof
        if (src.category === 'zombie' || src.faction === 'zombie') return false;   // claws cannot reach it, Spitters cannot target it
        return this.roofExposed(ent);
    },
    // an ordered attack from a roof: walk to the edge point nearest the target first (only then the unit fires)
    roofSeekEdge(ent, target, dt) {
        const b = this.structByKey(ent.roof);
        if (!b) return false;
        if (ent.atEdge) return false;
        let best = null, bd = Infinity;
        for (let i = 0; i < b.w * b.h; i++) {
            if (!this.roofCellIntact(b, i)) continue;
            const c = this.roofCellCenter(b, i);
            const cc = i % b.w, rr = Math.floor(i / b.w);
            const edge = [[0, -1], [0, 1], [-1, 0], [1, 0]].some(([dc, dr]) => { const nc = cc + dc, nr = rr + dr; return nc < 0 || nr < 0 || nc >= b.w || nr >= b.h || !this.roofCellIntact(b, nr * b.w + nc); });
            if (!edge) continue;
            const s = Math.hypot(target.x - c.x, target.y - c.y);
            if (s < bd) { bd = s; best = { i, x: c.x, y: c.y }; }
        }
        if (!best) return false;
        // aim for the outer half of that cell, toward the target
        const a = Math.atan2(target.y - best.y, target.x - best.x);
        const px = best.x + Math.cos(a) * 9, py = best.y + Math.sin(a) * 9;
        this.roofMove(ent, this.roofCellAt(b, px, py) >= 0 ? px : best.x, this.roofCellAt(b, px, py) >= 0 ? py : best.y, dt);
        if (ent.faction === 'player' && !ent._edgeNote) { ent._edgeNote = true; this.particles.push({ x: ent.x, y: ent.y - 30, vy: -12, text: 'TO THE EDGE', color: '#f2cc60', life: 1.2, maxLife: 1.2 }); }
        return true;
    },
    // the section under a unit is gone (or the building is): it falls to the ground once, with damage
    roofFall(ent, b, quiet) {
        if (!ent || ent._removed) return;
        const wasRoof = ent.roof || (ent.roofClimb && ent.roofClimb.key);
        ent.roof = null; ent.roofClimb = null; ent.atEdge = false; ent._rpath = null;
        if (ent.state === 'roofgo') { ent.state = 'idle'; ent.roofGo = null; }
        if (!wasRoof) return;
        if (ent._fallAt === this.elapsedTime) return;   // one fall per frame, ever (no duplicate damage)
        ent._fallAt = this.elapsedTime;
        // land on the opened tile if it is walkable now, else the nearest walkable spot
        const tc = Math.floor(ent.x / TILE_SIZE), tr = Math.floor(ent.y / TILE_SIZE);
        const row = this.blockedGrid[tr];
        if (!row || row[tc] !== false) {
            const spot = this.findEjectSpot({ x: ent.x, y: ent.y, radius: 2 }, [], ent.id % 7);
            if (spot) { ent.x = spot.x; ent.y = spot.y; }
            else { const t = this.findOpenTileNear(tc, tr, 4); if (t) { ent.x = t.c * TILE_SIZE + 16; ent.y = t.r * TILE_SIZE + 16; } }
        }
        if (ent.nav) ent.nav.path = null;
        ent.vx = 0; ent.vy = 0;
        if (ent.category === 'survivor') { ent.postX = ent.x; ent.postY = ent.y; }   // stranded survivors wait where they landed
        if (quiet) return;
        const dmg = Math.max(25, (ent.maxHp || 100) * ROOF.fallDmg);
        this.spawnImpactParticles(ent.x, ent.y, '#8b8a84', 8);
        this.damageEntity(ent, dmg, 'neutral');
        if (ent.faction === 'player' && !ent._removed) this.roofSay(ent, '🏢 THE ROOF GAVE WAY — A SOLDIER FELL TO THE STREET.');
    },
    // destroyStructCell hook: everyone standing on that section falls; the access cache refreshes by version
    onRoofCellLost(b, i) {
        const key = this.structKey(b);
        const T = TILE_SIZE, tc = b.c + (i % b.w), tr = b.r + Math.floor(i / b.w);
        for (const e of this.entities) {
            if (e._removed) continue;
            if (e.roof === key && Math.floor(e.x / T) === tc && Math.floor(e.y / T) === tr) this.roofFall(e, b);
            else if (e.roofClimb && e.roofClimb.key === key && e.roofClimb.dir > 0 && Math.floor(e.roofClimb.tx / T) === tc && Math.floor(e.roofClimb.ty / T) === tr) this.roofFall(e, b);
        }
        b._acc = null;
    },
    // after a load: anything on a roof that no longer exists / is no longer intact comes down safely
    validateRoofUnits() {
        for (const e of this.entities) {
            if (e.roofClimb) { const C = e.roofClimb; e.x = C.tx; e.y = C.ty; e.roofClimb = null; if (C.dir > 0) e.roof = C.key; }
            if (!e.roof) continue;
            const b = this.structByKey(e.roof);
            if (!b) { this.roofFall(e, null, true); continue; }
            if (this.roofCellAt(b, e.x, e.y) < 0) this.roofFall(e, b, true);
        }
    },
    // selection card
    roofStatusParts(ent) {
        if (ent.roofClimb) return [`<span style="color:#f2cc60">🏢 ${ent.roofClimb.dir > 0 ? 'CLIMBING TO THE ROOF' : 'CLIMBING DOWN'}</span>`];
        if (!ent.roof) return ent.state === 'roofgo' ? ['<span style="color:#f2cc60">🏢 HEADING FOR THE ROOF ACCESS</span>'] : [];
        const b = this.structByKey(ent.roof);
        const name = b ? String(b.label || 'BUILDING').toUpperCase() : 'BUILDING';
        const exp = this.roofExposed(ent);
        return [`<span style="color:#f2cc60">🏢 ON THE ROOF OF ${name} · ${ent.atEdge ? 'AT THE EDGE — CAN FIRE' : 'AWAY FROM THE EDGE — CANNOT FIRE (MOVE TO THE EDGE)'}</span>`,
            `<span class="xd" style="color:${exp ? '#ffa657' : '#7ee787'}">${exp ? 'EXPOSED — BANDITS CAN SEE IT, NEARBY HORDES ARE DRAWN BELOW, CLIMBERS COME UP' : 'CONCEALED — THE INFECTED CANNOT DETECT IT'} · SPITTERS CANNOT TARGET ROOFTOPS · EXPLOSIONS & COLLAPSE STILL HURT</span>`];
    }
});
