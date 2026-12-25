'use strict';
// Update 10: ENGINEER CONSTRUCTION REVAMP
// ---------------------------------------------------------------------------------------------------------------
// Placing a building now drops a BLUEPRINT (an unfinished structure: 10% HP, no function, no vision). Progress is
// made only by Combat Engineers standing within BUILD_REACH of it. Several engineers cooperate with diminishing
// returns (1 / 1.54 / 1.97 / 2.31 / 2.57 … capped at 4x). Progress is kept when every engineer leaves and resumes
// when one returns. Engineers hold at most one active site; queued sites (Shift) are built one after another.
defineGameMethods({
    constructionRate(n) {
        if (n <= 0) return 0;
        return Math.min(4, 1 + 0.6 * (n - 1) * Math.pow(0.9, n - 1));
    },

    buildReach(eng, bld) {
        return (bld.radius || 14) + (eng.radius || 10) + BUILD_REACH;
    },

    // Half extents (px) of a structure's footprint. Every structure is square (`size` tiles) except the 2x1 Station
    // Manager (owner request after the Formation System Revamp), which carries its footprint in tiles as fw x fh.
    bldHalfExt(e) {
        if (e && e.fw && e.fh) return { hx: e.fw * TILE_SIZE / 2, hy: e.fh * TILE_SIZE / 2 };
        const h = ((e && e.size) || 1) * TILE_SIZE / 2;
        return { hx: h, hy: h };
    },

    // Validate the worker list of a site and return how many engineers are actively working on it
    countActiveWorkers(bld) {
        if (!bld.workers) bld.workers = [];
        let w = 0;
        for (let i = 0; i < bld.workers.length; i++) {
            const id = bld.workers[i];
            const e = this.getEntityById(id);
            if (!e || e.type !== 'engineer' || e.state !== 'build' || e.targetId !== bld.id ||
                Math.hypot(e.x - bld.x, e.y - bld.y) > this.buildReach(e, bld) + 4) continue;
            bld.workers[w++] = id;
        }
        bld.workers.length = w;
        return w;
    },

    // Engineer side of a construction order (state 'build'). Returns true while the order is still running.
    updateEngineerBuild(ent, dt) {
        const bld = this.getEntityById(ent.targetId);
        if (!bld || bld.category !== 'building' || bld.faction !== 'player' || !bld.underConstruction) {
            ent.state = 'idle'; ent.targetId = null; ent.building = false;
            return false;
        }
        // V13 (resource storage): the site's materials have not arrived yet — fetch them (or wait for the carrier)
        if (bld.matJob) return this.engineerMatStep(ent, bld, dt);
        const d = Math.hypot(bld.x - ent.x, bld.y - ent.y);
        if (d <= this.buildReach(ent, bld)) {
            if (!bld.workers) bld.workers = [];
            if (!bld.workers.includes(ent.id)) bld.workers.push(ent.id);
            ent.building = true;
            ent.angle = Math.atan2(bld.y - ent.y, bld.x - ent.x);
            if (Math.random() < 0.08) this.spawnImpactParticles(bld.x + (Math.random() - 0.5) * bld.radius, bld.y + (Math.random() - 0.5) * bld.radius, '#f2cc60', 1);
            return true;
        }
        ent.building = false;
        // V13: walk to the nearest REACHABLE spot from which the site can be built (shortest walking route, walls &
        // gates respected) instead of the blueprint's centre — an engineer inside the base builds a wall section
        // outside it from behind the wall rather than walking out through the gate
        const spot = this.engineerWorkSpot(ent, bld);
        if (spot) this.moveEntityToward(ent, spot.x, spot.y, dt);
        else this.moveEntityToward(ent, bld.x, bld.y, dt);   // no reachable spot found (sealed off / too far): old behaviour
        return true;
    },

    // V13: WORK POSITION SEARCH. A bounded Dijkstra over the nav grid from the engineer's tile (8-way, no corner
    // cutting — the same moves the A* router makes) returns the first tile whose centre is within this engineer's
    // build reach of the site = the reachable working position with the SHORTEST actual walking route. Tiles inside the
    // site's own footprint are not used, and a tile already chosen by another engineer of the same site is only taken
    // when nothing else lies within a few tiles more, so a team spreads out. The result is cached on the engineer
    // (`_bspot`) and re-planned only when the site, the nav grid (walls / buildings) or the spot's passability change,
    // or every few seconds while walking (keeping the old spot unless the new one is clearly closer — no oscillation).
    // A search that finds nothing is remembered for a while, so an unreachable site is never re-searched every frame.
    engineerWorkSpot(ent, bld) {
        const W = ENGINEER_SPOT, now = this.elapsedTime;
        const navSig = String(this._navKey || '') + ':' + (this.wallVersion || 0);
        let s = ent._bspot;
        if (s && s.bid === bld.id && s.nav === navSig) {
            if (s.none) { if (now - s.at < W.failMemory) return null; }
            else if (now - s.at < W.refresh && this.navPassable(s.i, ent, false)) return s;
        }
        const res = this.findBuildSpot(ent, bld, s && s.bid === bld.id && !s.none ? s.i : -1);
        if (!res) { ent._bspot = { bid: bld.id, nav: navSig, at: now, none: true }; return null; }
        ent._bspot = { bid: bld.id, nav: navSig, at: now, i: res.i, x: res.x, y: res.y, d: res.d };
        return ent._bspot;
    },

    // -> { i, x, y, d } (global tile index, its centre, path length in tiles) or null
    findBuildSpot(ent, bld, keepI = -1) {
        if (!this.navBlocked) this.buildNavGrid(true);
        const W = ENGINEER_SPOT, cols = MAP_COLS, rows = MAP_ROWS;
        const reach = this.buildReach(ent, bld) - W.margin;
        const ext = this.bldHalfExt(bld);
        const sc = Math.floor(ent.x / TILE_SIZE), sr = Math.floor(ent.y / TILE_SIZE);
        if (sc < 0 || sr < 0 || sc >= cols || sr >= rows) return null;
        // tiles other engineers of this site already work from
        const claimed = new Set();
        for (const e of this.entities) {
            if (e === ent || e.type !== 'engineer' || e.faction !== 'player' || (e.state !== 'build' && e.state !== 'dismantle' && e.state !== 'repair') || e.targetId !== bld.id) continue;   // V13 fix: + dismantling crews (+ repair crews)
            if (e._bspot && e._bspot.bid === bld.id && !e._bspot.none) claimed.add(e._bspot.i);
            else claimed.add(Math.floor(e.y / TILE_SIZE) * cols + Math.floor(e.x / TILE_SIZE));
        }
        const isSpot = (c, r) => {
            const x = c * TILE_SIZE + 16, y = r * TILE_SIZE + 16;
            if (Math.abs(x - bld.x) < ext.hx && Math.abs(y - bld.y) < ext.hy) return false;   // not inside the footprint
            return Math.hypot(x - bld.x, y - bld.y) <= reach;
        };
        const pass = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && this.navPassable(r * cols + c, ent, false);
        // binary heap of [dist, index]
        const hd = [], hi = [];
        const push = (d, i) => { let k = hd.length; hd.push(d); hi.push(i); while (k > 0) { const p = (k - 1) >> 1; if (hd[p] <= d) break; hd[k] = hd[p]; hi[k] = hi[p]; k = p; } hd[k] = d; hi[k] = i; };
        const pop = () => {
            const td = hd[0], ti = hi[0], ld = hd.pop(), li = hi.pop();
            if (hd.length) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= hd.length) break; if (c + 1 < hd.length && hd[c + 1] < hd[c]) c++; if (hd[c] >= ld) break; hd[k] = hd[c]; hi[k] = hi[c]; k = c; } hd[k] = ld; hi[k] = li; }
            return [td, ti];
        };
        const dist = new Map(), done = new Set();
        const start = sr * cols + sc;
        dist.set(start, 0); push(0, start);
        const DC = [1, -1, 0, 0, 1, 1, -1, -1], DR = [0, 0, 1, -1, 1, -1, 1, -1];
        let fallback = null, expanded = 0, best = null;
        while (hd.length) {
            const [d, i] = pop();
            if (done.has(i)) continue;
            done.add(i);
            if (fallback && d > fallback.d + W.spreadTiles) break;
            const c = i % cols, r = (i - c) / cols;
            if (isSpot(c, r)) {
                const cand = { i, x: c * TILE_SIZE + 16, y: r * TILE_SIZE + 16, d };
                if (!claimed.has(i)) { best = cand; break; }
                if (!fallback) fallback = cand;
            }
            if (++expanded > W.maxExpand) break;
            for (let k = 0; k < 8; k++) {
                const nc = c + DC[k], nr = r + DR[k];
                if (!pass(nc, nr)) continue;
                if (k >= 4 && (!pass(nc, r) || !pass(c, nr))) continue;   // no corner cutting
                const ni = nr * cols + nc;
                if (done.has(ni)) continue;
                const nd = d + (k >= 4 ? 1.4142 : 1);
                const od = dist.get(ni);
                if (od !== undefined && od <= nd) continue;
                dist.set(ni, nd); push(nd, ni);
            }
        }
        const pick = best || fallback;
        if (!pick) return null;
        // hysteresis: keep walking to the previous spot unless the new one is clearly closer
        if (keepI >= 0 && keepI !== pick.i && dist.has(keepI) && !claimed.has(keepI)) {
            const kc = keepI % cols, kr = (keepI - kc) / cols;
            if (isSpot(kc, kr) && dist.get(keepI) <= pick.d + W.keepTiles) return { i: keepI, x: kc * TILE_SIZE + 16, y: kr * TILE_SIZE + 16, d: dist.get(keepI) };
        }
        return pick;
    },

    // Send the nearest free engineer to a site that was placed without an engineer selected (Airbase / Medic Tent)
    autoAssignEngineer(bld) {
        let best = null, bd = Infinity;
        for (const e of this.entities) {
            if (e.faction !== 'player' || e.type !== 'engineer' || e._removed) continue;
            if (e.state === 'build' && e.targetId === bld.id) return e;
            const busy = e.state !== 'idle' || (e.orders && e.orders.length) || e.holdPosition;
            const d = Math.hypot(e.x - bld.x, e.y - bld.y) + (busy ? 1e6 : 0);
            if (d < bd) { bd = d; best = e; }
        }
        if (!best) return null;
        if (bd >= 1e6) {
            // every engineer is busy: queue the site behind their current work
            this.issueOrders([best], { kind: 'build', bldId: bld.id }, true);
        } else {
            this.issueOrders([best], { kind: 'build', bldId: bld.id }, false);
        }
        return best;
    },

    // Idle engineers standing near a stalled site lend a hand (replaces the V4 passive "engineer nearby" bonus)
    engineerAutoJoin(ent) {
        ent._joinScan = (ent._joinScan || 0) - 0.05;
        if (ent._joinScan > 0) return false;
        ent._joinScan = 1.0;
        let best = null, bd = 150;
        this.forEachInRadius(ent.x, ent.y, 150 + MAX_ENTITY_RADIUS, (b) => {
            if (b.category !== 'building' || b.faction !== 'player' || !b.underConstruction) return;
            if (ent._autoBlock === b.id) return;   // V11.3: STOP cancelled this very site — it waits for a real order
            const d = Math.hypot(b.x - ent.x, b.y - ent.y);
            if (d < bd) { bd = d; best = b; }
        });
        if (!best) return false;
        ent.state = 'build'; ent.targetId = best.id; ent.targetPos = null;
        return true;
    },

    // When a site completes, anything standing inside its footprint steps out to the nearest open ground
    evictFromFootprint(bld) {
        this.buildNavGrid(true);   // the finished footprint must already count as solid when we look for open ground
        const ext = this.bldHalfExt(bld), hx = ext.hx - 2, hy = ext.hy - 2;
        const list = [];
        this.forEachInRadius(bld.x, bld.y, Math.max(hx, hy) + MAX_ENTITY_RADIUS, (e) => {
            if (e.isAir || e.onWall || (e.category !== 'unit' && e.category !== 'vehicle' && e.category !== 'zombie' && e.category !== 'merc' && e.category !== 'survivor' && e.category !== 'droid')) return;
            if (Math.abs(e.x - bld.x) <= hx && Math.abs(e.y - bld.y) <= hy) list.push(e);
        });
        for (const e of list) {
            const c = Math.floor(e.x / TILE_SIZE), r = Math.floor(e.y / TILE_SIZE);
            const i = this.navNearestPassable(c, r, e, this.navIsBig(e), 4);
            if (i >= 0) {
                e.x = (i % MAP_COLS) * TILE_SIZE + 16 + (Math.random() - 0.5) * 6;
                e.y = Math.floor(i / MAP_COLS) * TILE_SIZE + 16 + (Math.random() - 0.5) * 6;
            } else {
                const dx = e.x - bld.x, dy = e.y - bld.y, d = Math.max(1, Math.hypot(dx, dy));
                e.x += dx / d * (half + 14); e.y += dy / d * (half + 14);
            }
            e.vx = 0; e.vy = 0; e._fs = 0;
            if (e.nav) e.nav.path = null;
        }
    },

    // Cancel / dismantle refund: a fresh blueprint refunds everything, a finished structure 60% (V4 rule)
    dismantleRefund(bld) {
        const def = BUILDING_DEFS[bld.type];
        if (bld.matJob) return { scrap: 0, fuel: 0 };   // V13 (resource storage): materials never delivered = nothing was paid
        let frac = bld.wrecked ? TRAIN_DMG.wreckRefund : 0.6;   // V14 (train damage): a wreck is worth less
        if (bld.underConstruction) {
            const prog = bld.buildTime ? Math.max(0, Math.min(1, (bld.buildProgress || 0) / bld.buildTime)) : 1;
            frac = 0.6 + 0.4 * (1 - prog);
        }
        return { scrap: Math.floor((def.scrap || 0) * frac), fuel: Math.floor((def.fuel || 0) * frac) };
    },

    // Engineers currently working on / heading to a site go idle (their queues continue) — V13 fix: also a dismantling crew
    releaseSiteWorkers(bld) {
        for (const e of this.entities) {
            if (e.state === 'build' && e.targetId === bld.id) { e.state = 'idle'; e.targetId = null; e.building = false; }
            if (e.state === 'dismantle' && e.targetId === bld.id) { e.state = 'idle'; e.targetId = null; e.dismantling = false; }
        }
        if (bld.workers) bld.workers.length = 0;
        if (bld.dWorkers) bld.dWorkers.length = 0;
    }
});
