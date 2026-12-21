'use strict';
// V15 (new infected): THE CLIMBER — it goes over walls, gates and buildings instead of around them.
//
// Never instantly: every change of level is a climb that takes time (`z.climb`, about two seconds for a plain wall, longer
// for upgraded ones, three to five for a building), during which it does nothing else and can be shot. Its position is
// always a real one:
//   z.topWall = id of the wall / closed gate it stands on · z.roof = structKey of the building whose roof it walks on
//   (the V14 rooftop field, so falling with a collapsing section works like for soldiers) · neither = on the ground.
// `climberMove` is its locomotion (called from moveEntityToward): with a clear way, or marching in a horde, it walks like
// every other infected; otherwise it looks for a route in which walls and roofs are passable at a price (`climberRoute`).
// On top of a wall it fights the soldiers there; it follows soldiers onto a roof when they have given themselves away.

const CLIMBER = {
    wallUp: 2.1, tierUp: 0.35, gateUp: 0.3,   // s to climb a wall · per upgrade level · extra for a gate
    roofUp: 2.4, roofUpPer: 0.075,            // s to climb a building · per px of its drawn height (9–35 px)
    down: 0.5,                                // climbing down takes this share of the way up
    hop: 1.0,                                 // s between two roofs, or a roof and a wall, that touch
    wallCost: 7, roofCost: 0.85, flat: 1.15,  // route prices in tiles: a wall · per second of climbing a building · a tile on top
    maxExpand: 2600, perFrame: 2,             // search size · searches per frame (all climbers together)
    retry: 1.6, retryFail: 4,                 // s between two searches of one climber · after a search without a result
    fall: 0.2,                                // share of max HP lost when the wall under it goes
    wallLift: 7                               // px: drawn height of the walkway
};
// these two do not stop at fortifications: walls and gates are never their targets
const INFILTRATORS = new Set(['climber', 'burrower']);

defineGameMethods({
    // ------------------------------------------------------------------ targets ---------------------------------
    // Climbers & Burrowers never claw at fortifications: a horde sent at a gate has them go for what is behind it
    infiltratorTarget(z, target) {
        if (!target || !(target.type === 'wall' || target.type === 'gate' || target.solidWall || this.isElevatedTurret(target))) return target;
        let t = z.insideId ? this.getEntityById(z.insideId) : null;
        if (!t || this.elapsedTime - (z.insideAt || -99) > 4) {
            t = null;
            let bd = 620;
            this.forEachInRadius(target.x, target.y, 620, (e) => {
                if (e.faction !== target.faction || e.category !== 'building' || e.railFlat || e.ruined || e.type === 'wall' || e.type === 'gate' || e.mountedOn) return;
                const d = Math.hypot(e.x - target.x, e.y - target.y);
                if (d < bd) { bd = d; t = e; }
            });
            if (!t) t = this.getHqOrAnyPlayer();
            z.insideId = t ? t.id : null; z.insideAt = this.elapsedTime;
        }
        return t;
    },
    // can it strike from where it stands? (nobody on a wall is clawed from the street, nobody in the street from a roof)
    climberReaches(z, t) {
        if (t.onWall) return !!z.topWall;
        if (t.roof) return z.roof === t.roof;
        return !z.roof;
    },

    // ------------------------------------------------------------------ the climb itself ------------------------
    climbTimeWall(w) { return CLIMBER.wallUp + CLIMBER.tierUp * (w ? w.tier || 0 : 0) + (w && w.type === 'gate' ? CLIMBER.gateUp : 0); },
    climbTimeRoof(b) { return CLIMBER.roofUp + CLIMBER.roofUpPer * ((b && b.heightPx) || 12); },
    climberLevelHeight(lv, key) {
        if (lv === 1) return CLIMBER.wallLift;
        if (lv === 2) { const b = this.structByKey(key); return b ? this.roofOffOf(b) : 8; }
        return 0;
    },
    // start climbing from where it stands to the route point p { x, y, lv, key (roof), id (wall) }
    startClimberClimb(z, p) {
        const from = z.roof ? 2 : (z.topWall ? 1 : 0);
        let T;
        if (from === 0) T = p.lv === 1 ? this.climbTimeWall(this.getEntityById(p.id)) : this.climbTimeRoof(this.structByKey(p.key));
        else if (p.lv === 0) T = CLIMBER.down * (from === 1 ? this.climbTimeWall(this.getEntityById(z.topWall)) : this.climbTimeRoof(this.structByKey(z.roof)));
        else T = CLIMBER.hop;
        z.climb = { t: 0, T, fx: z.x, fy: z.y, tx: p.x, ty: p.y, lv: p.lv, key: p.key || null, id: p.id || null, up: p.lv > from, bld: from === 2 || p.lv === 2,
            h0: this.climberLevelHeight(from, z.roof), h1: this.climberLevelHeight(p.lv, p.key) };
        z.topWall = null; z.roof = null;
        if (z.nav) z.nav.path = null;
    },
    updateClimberClimb(z, dt) {
        const C = z.climb;
        C.t += dt;
        const k = Math.min(1, C.t / C.T);
        // most of the time it hangs on the face: to the foot, up, over the edge (mirrored on the way down)
        const pos = C.up ? (k < 0.15 ? k / 0.15 * 0.4 : (k < 0.85 ? 0.4 : 0.4 + (k - 0.85) / 0.15 * 0.6))
            : (k < 0.2 ? k / 0.2 * 0.6 : (k < 0.85 ? 0.6 : 0.6 + (k - 0.85) / 0.15 * 0.4));
        z.x = C.fx + (C.tx - C.fx) * pos; z.y = C.fy + (C.ty - C.fy) * pos;
        z.angle = Math.atan2(C.ty - C.fy, C.tx - C.fx) + (C.h1 < C.h0 ? Math.PI : 0);   // face to the wall, also on the way down
        z._mvFrame = this.frameStamp;
        if (Math.random() < dt * 5 && this.fxNearView(z.x, z.y, 20) && this.isWorldPointVisible(z.x, z.y))
            this.addParticle({ x: z.x, y: z.y - this.climberHeight(z), vx: (Math.random() - 0.5) * 20, vy: 14, size: 1.5, color: '#8b8a84', life: 0.4, maxLife: 0.4 });
        if (k < 1) return;
        z.climb = null;
        if (C.lv === 1) {
            const w = this.getEntityById(C.id);
            if (w && !(w.type === 'gate' && w.isOpen)) z.topWall = C.id;
            else if (!w) this.climberFall(z);                       // the section went down during the climb
        } else if (C.lv === 2) {
            const b = this.structByKey(C.key);
            if (b && this.roofCellAt(b, z.x, z.y) >= 0) z.roof = C.key; else this.climberFall(z);
        }
    },
    // is what it stands on still there? (every frame, from updateZombie; roofs: onRoofCellLost -> roofFall)
    climberFooting(z) {
        if (!z.topWall) return;
        const w = this.getEntityById(z.topWall);
        if (!w) this.climberFall(z);
        else if (w.type === 'gate' && w.isOpen) { z.topWall = null; z.croute = null; }   // the gate opened: it drops into the gateway
    },
    climberFall(z) {
        z.topWall = null; z.roof = null; z.climb = null; z.croute = null;
        const c = Math.floor(z.x / TILE_SIZE), r = Math.floor(z.y / TILE_SIZE);
        const w = this.wallAtPoint(z.x, z.y);
        if (!this.isTileOpen(c, r) || (w && !w._removed)) {
            let best = null, bd = Infinity;
            for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
                const x = (c + dc) * TILE_SIZE + 16, y = (r + dr) * TILE_SIZE + 16, d = dc * dc + dr * dr;
                if (d < bd && this.isTileOpen(c + dc, r + dr) && this.navOpenAt(x, y)) { bd = d; best = { x, y }; }
            }
            if (best) { z.x = best.x; z.y = best.y; }
        }
        this.spawnImpactParticles(z.x, z.y, '#8b949e', 5);
        this.damageEntity(z, z.maxHp * CLIMBER.fall, 'neutral');
    },
    // drawn height above the street
    climberHeight(z) {
        const C = z.climb;
        if (C) { const k = Math.min(1, C.t / C.T), e = Math.max(0, Math.min(1, (k - 0.12) / 0.76)); return C.h0 + (C.h1 - C.h0) * e; }
        if (z.topWall) return CLIMBER.wallLift;
        if (z.roof) { const b = this.structByKey(z.roof); return b ? this.roofOffOf(b) : 0; }
        return 0;
    },
    climberLift(z) {
        const h = this.climberHeight(z);
        return h ? { dx: z.roof || (z.climb && z.climb.bld) ? -h * 0.35 : 0, dy: -h } : null;
    },

    // ------------------------------------------------------------------ route -------------------------------------
    // level of a tile for a climber: 0 street · 1 wall / closed gate · 2 roof · −1 no way
    climbLevel(c, r) {
        if (c < 0 || r < 0 || c >= MAP_COLS || r >= MAP_ROWS) return -1;
        const i = r * MAP_COLS + c;
        const w = this.wallTiles.get(i);
        if (w) return w.type === 'gate' && w.isOpen ? 0 : 1;
        const v = this.navBlocked[i];
        if (v === 0) return 0;
        if (v !== 1) return -1;
        const b = this.cityStructAtTile(c, r);
        if (!b || b.seg) return -1;
        return !b.cells || b.cells[(r - b.r) * b.w + (c - b.c)] > 0 ? 2 : -1;
    },
    // A* over street, walls and roofs. tr = how close the target must be · want = the level it must be struck from (−1: any
    // but a roof). `down` = just the nearest street tile. -> route points [{ x, y, lv, id | key }] or null
    climberRoute(z, tx, ty, tr, want, roofKey, down) {
        const cols = MAP_COLS, T = TILE_SIZE;
        const sc = Math.floor(z.x / T), sr = Math.floor(z.y / T);
        const lv0 = z.roof ? 2 : (z.topWall ? 1 : 0);
        const A = this.infNav(), st = A.stamp, heap = A.heap;
        const gc = tx / T - 0.5, gr = ty / T - 0.5, slack = tr / T;
        const H = (c, r) => { if (down) return 0; const dx = Math.abs(c - gc), dy = Math.abs(r - gr); return Math.max(0, dx + dy - 0.5858 * Math.min(dx, dy) - slack); };
        const start = sr * cols + sc;
        A.g[start] = 0; A.seen[start] = st; A.from[start] = -1;
        heap.push(start, H(sc, sr));
        const DC = [1, -1, 0, 0, 1, 1, -1, -1], DR = [0, 0, 1, -1, 1, -1, 1, -1];
        let end = -1, n = 0;
        while (heap.n > 0) {
            const cur = heap.pop();
            if (A.closed[cur] === st) continue;
            A.closed[cur] = st;
            const cc = cur % cols, cr = (cur - cc) / cols;
            const lv = cur === start ? lv0 : this.climbLevel(cc, cr);
            if (down) { if (lv === 0) { end = cur; break; } }
            else if ((want < 0 ? lv !== 2 : lv === want) && Math.hypot(cc * T + 16 - tx, cr * T + 16 - ty) <= tr &&
                (want !== 2 || this.structKey(this.cityStructAtTile(cc, cr)) === roofKey)) { end = cur; break; }
            if (++n > CLIMBER.maxExpand) break;
            for (let k = 0; k < 8; k++) {
                const nc = cc + DC[k], nr = cr + DR[k], ni = nr * cols + nc;
                const nl = this.climbLevel(nc, nr);
                if (nl < 0 || A.closed[ni] === st) continue;
                let cost;
                if (k >= 4) {
                    if (lv !== 0 || nl !== 0 || this.climbLevel(nc, cr) !== 0 || this.climbLevel(cc, nr) !== 0) continue;
                    cost = 1.4142;
                } else if (lv === nl) {
                    cost = lv === 0 ? 1 : (lv === 1 || this.cityStructAtTile(cc, cr) === this.cityStructAtTile(nc, nr) ? CLIMBER.flat : 3);
                } else if (lv === 0) cost = 1 + (nl === 1 ? CLIMBER.wallCost + 0.6 * (this.wallTiles.get(ni).tier || 0) : CLIMBER.roofCost * this.climbTimeRoof(this.cityStructAtTile(nc, nr)));
                else if (nl === 0) cost = 1 + (lv === 1 ? 1.5 : CLIMBER.roofCost * CLIMBER.down * this.climbTimeRoof(this.cityStructAtTile(cc, cr)));
                else cost = 3;
                const ng = A.g[cur] + cost;
                if (A.seen[ni] === st && ng >= A.g[ni]) continue;
                A.seen[ni] = st; A.g[ni] = ng; A.from[ni] = cur;
                heap.push(ni, ng + H(nc, nr));
            }
        }
        if (end < 0) return null;
        const tiles = [];
        for (let i = end; i !== start && i >= 0; i = A.from[i]) tiles.push(i);
        tiles.reverse();
        const pts = tiles.map(i => {
            const c = i % cols, r = (i - c) / cols, lv = this.climbLevel(c, r), p = { x: c * T + 16, y: r * T + 16, lv };
            if (lv === 1) p.id = this.wallTiles.get(i).id;
            else if (lv === 2) p.key = this.structKey(this.cityStructAtTile(c, r));
            return p;
        });
        // straighten the stretches along the street
        const out = [];
        let ax = z.x, ay = z.y, lvA = lv0, i = 0;
        while (i < pts.length) {
            let far = i;
            if (lvA === 0 && pts[i].lv === 0) for (let j = i + 1; j < Math.min(pts.length, i + 12) && pts[j].lv === 0; j++) if (this.navLineClear(z, ax, ay, pts[j].x, pts[j].y)) far = j;
            out.push(pts[far]);
            ax = pts[far].x; ay = pts[far].y; lvA = pts[far].lv; i = far + 1;
        }
        return out;
    },

    // ------------------------------------------------------------------ locomotion ---------------------------------
    // from moveEntityToward. true = handled (on top of something, or following a climbing route)
    climberMove(z, tx, ty, dt) {
        if (z.climb) return true;                                    // the climb itself runs in updateZombie
        const up = !!(z.topWall || z.roof), now = this.elapsedTime;
        if (!up && z._keepRank) { z.croute = null; return false; }   // marching in a horde: like everyone else
        const t = this._climbGoal, want = t && t.onWall ? 1 : (t && t.roof ? 2 : -1);
        let R = z.croute;
        if (R && (Math.hypot(R.gx - tx, R.gy - ty) > 80 || R.want !== want)) R = z.croute = null;
        if (!R) {
            if (!up && now < (z._crAt || 0)) return false;
            if (!up && want < 0 && this.navLineClear(z, z.x, z.y, tx, ty)) { z._crAt = now + 0.5; return false; }
            if (this._crFrame !== this.frameStamp) { this._crFrame = this.frameStamp; this._crN = 0; }
            if (this._crN >= CLIMBER.perFrame) return up;
            this._crN++;
            z._crAt = now + CLIMBER.retry * (0.8 + Math.random() * 0.4);
            const reach = want >= 0 ? 24 : (t ? (t.radius || 10) + z.range : 24);
            let pts = this.climberRoute(z, tx, ty, reach, want, t && t.roof, false);
            if (!pts && up) pts = this.climberRoute(z, tx, ty, 0, 0, null, true);   // no way there from up here: down first
            if (!pts) { z._crAt = now + CLIMBER.retryFail; if (up) this.climberFall(z); return up; }
            if (!pts.length) return up;
            if (!up && !pts.some(p => p.lv > 0)) { z._crAt = now + 2.5; return false; }   // the street will do
            R = z.croute = { gx: tx, gy: ty, want, pts, i: 0, t: 0 };
        }
        const p = R.pts[R.i];
        if (!p) { z.croute = null; return up; }
        const lv = z.roof ? 2 : (z.topWall ? 1 : 0), d = Math.hypot(p.x - z.x, p.y - z.y);
        R.t += dt;
        if (p.lv !== lv || (lv === 2 && p.key !== z.roof)) {                       // the next step is a climb
            if (d > 44) {                                                          // pushed away from the foot: back to it
                if (lv === 0 && R.t < 3) { this.steerToward(z, p.x, p.y, dt); return true; }
                z.croute = null; z._crAt = 0; return true;
            }
            if (this.climbLevel(Math.floor(p.x / TILE_SIZE), Math.floor(p.y / TILE_SIZE)) !== p.lv) { z.croute = null; z._crAt = 0; return true; }   // it changed meanwhile
            this.startClimberClimb(z, p);
            R.i++; R.t = 0;
            return true;
        }
        if (d < (lv ? 4 : 12)) { if (lv === 1) z.topWall = p.id; R.i++; R.t = 0; return true; }
        if (R.t > 1.5 + d / Math.max(20, z.speed) * 2.5) { z.croute = null; z._crAt = 0; return true; }   // held up: think again
        if (lv === 0) { this.steerToward(z, p.x, p.y, dt); return true; }
        // on top: along the walkway / over the roof
        const s = Math.min(d, z.speed * 0.8 * dt);
        z.x += (p.x - z.x) / d * s; z.y += (p.y - z.y) / d * s;
        z.angle = Math.atan2(p.y - z.y, p.x - z.x);
        z._mvFrame = this.frameStamp;
        if (lv === 1) { const w = this.wallAtPoint(z.x, z.y); if (w) z.topWall = w.id; }
        return true;
    },

    // a soldier away from the roof's edge cannot fire into the street — but he does shoot a climber that is up there with him
    roofCloseTarget(u, range) {
        let best = null, bd = Math.min(range || 160, 160);
        this.forEachInRadius(u.x, u.y, bd, (e) => {
            if (e.category !== 'zombie' || !e.roof || e.roof !== u.roof || !(e.hp > 0)) return;
            const d = Math.hypot(e.x - u.x, e.y - u.y);
            if (d < bd) { bd = d; best = e; }
        });
        return best;
    }
});
