'use strict';
// ============================================================================
// owner request (V15): RIOT SHIELD BATTALION — 20 troopers with ballistic shields and spiked batons, and the SHIELD WALL.
//
// The trooper (UNIT_DEFS.riot): melee only (no ammunition). From the side or behind he is an ordinary soldier; in front
// (`riotBlocks`) his shield catches the blows. TWO MODES (`u.riotMode`, MODE [M], own sprites):
//   'shield' (default)  both hands on the big shield: the infected in front cannot hurt or infect him, gunfire −50%; no attack
//   'baton'             smaller shield in one hand, spiked baton in the other: he strikes while blocking, but 30% of every
//                       blow gets through, he covers a narrower arc, stops less gunfire and tires 60% faster
// FATIGUE 0..100 (`u.ftg` as of `u.ftgAt` = his last moment in combat; read it with `riotFatigue`, it is worked out lazily):
// rises with the damage blocked; above the threshold (`riotStats`) blows get through the shield and his morale drops fast
// (EXHAUSTED, veterancy-morale.js); it falls slowly once he has been out of combat for 10 s. RIOT.fat holds a Recruit's
// numbers, every rank improves all of them. Blocking earns experience (RIOT.xpBlock) just like striking.
//
// The shield wall = a record in `this.shieldWalls` (saved): { id, x, y, facing, ranks, auto, n }; members carry `u.sw` = id.
// (x, y) is the middle of the front rank. Its troops always stand shoulder to shoulder (15 px, formation-spacing.js), so
// nothing the size of an infected fits between two shields: `riotStopZombie` (movement-physics.js) never lets one step
// through a shield. A move order moves the wall as one block; losses are filled from the ranks behind (updateShieldWalls).
//
// Adding troops never disturbs the block — the slots are simply computed again for everybody (`joinShieldWall`):
//   • select any infantry and RIGHT-CLICK a trooper of the wall, or press JOIN WALL [G]
//   • select the wall, press ADD TROOPS [T] and click: everybody inside the circle joins (stays on for the next click)
//   • AUTO JOIN [K]: riot troopers trained at a Barracks walk to the wall by themselves
// Riot troopers fill the shield ranks, other soldiers line up right behind them.
// Taking troops out (`leaveShieldWall`), REMOVE [L]: with a part of the wall selected these men leave at once; with the
// whole wall selected every click on a soldier takes him out (`targetingMode 'wall_remove'`). They step back behind the
// wall as ordinary troops, the ranks close up.
// ============================================================================
const RIOT = {
    arc: 1.45,           // rad to either side of his front the shield covers (~83°)
    gunBlock: 0.5,       // share of frontal gunfire / blast damage the shield takes
    reach: 25,           // baton reach beyond the bodies (the second rank strikes over the first)
    strikeArc: 1.4,
    notice: 58,          // a trooper outside a wall turns to an infected this close
    shove: 75,           // px/s the baton throws an ordinary infected back
    bodyGap: 7,          // an infected's body never gets closer to a shield-bearer than its own radius + this
    sp: 15, rankGap: 15,
    ranks: 2, maxRanks: 4,
    addR: 90,            // ADD TROOPS: radius of the circle
    turnBack: 70,        // a move shorter than this keeps the wall's front
    morale: 26,
    // --- fatigue & modes (a Recruit's numbers; perRank = change per rank above that)
    fat: {
        gain: 0.06, gainRank: 0.08,      // fatigue per point of damage blocked (−8% per rank); one infected citizen ≈ 0.7/s
        maxBlow: 12,                     // … at most this much per blow
        at: 60, atRank: 4,               // the threshold
        fall: 2.5, fallRank: 0.2,        // recovery per second (+20% per rank)
        delay: 10, delayRank: 0.8,       // s out of combat before it starts to fall
        leak: 0.3, leakFull: 0.8, leakRank: 0.06,   // share of a blow that gets through at the threshold … at 100 (−6% per rank)
        morale: 50, moraleFull: 80, moraleFall: 4   // EXHAUSTED: morale level −50 … −80, and it falls 4x as fast
    },
    baton: { leak: 0.3, arc: 1.0, gunBlock: 0.25, gain: 1.6 },
    xpBlock: 1 / 20                      // XP per point of damage blocked (= VET.xpDmg)
};

defineGameMethods({
    // ------------------------------------------------------------------ the shield -------------------------------
    // is a blow from `src` (a point) caught by this trooper's shield?
    riotBlocks(ent, src) {
        if (!ent || ent.type !== 'riot' || ent.category !== 'unit' || !src) return false;
        if (ent.panic && ent.panic.k === 'flee') return false;   // he turned his back
        const dx = src.x - ent.x, dy = src.y - ent.y;
        if (Math.abs(dx) + Math.abs(dy) < 0.01) return true;
        return this.angleDiff(Math.atan2(dy, dx), ent.angle || 0) <= (ent.riotMode === 'baton' ? RIOT.baton.arc : RIOT.arc);
    },
    // his numbers at his rank and in his mode
    riotStats(ent) {
        const F = RIOT.fat, k = this.vetOf(ent).lv - 1, bat = ent.riotMode === 'baton', soft = 1 - F.leakRank * k;
        return {
            at: F.at + F.atRank * k, gain: F.gain * (1 - F.gainRank * k) * (bat ? RIOT.baton.gain : 1),
            fall: F.fall * (1 + F.fallRank * k), delay: F.delay - F.delayRank * k,
            base: bat ? RIOT.baton.leak * soft : 0, leak: F.leak * soft, leakFull: F.leakFull * soft,
            gunBlock: bat ? RIOT.baton.gunBlock : RIOT.gunBlock
        };
    },
    riotFatigue(ent) {
        if (!(ent.ftg > 0)) return 0;
        const S = this.riotStats(ent);
        return Math.max(0, ent.ftg - S.fall * Math.max(0, this.elapsedTime - (ent.ftgAt || 0) - S.delay));
    },
    // still in combat: the recovery clock starts again
    riotInCombat(ent) { ent.ftg = this.riotFatigue(ent); ent.ftgAt = this.elapsedTime; },
    // 0 = not exhausted, then 0.01 … 1 from the threshold to 100
    riotTired(ent) {
        const f = this.riotFatigue(ent), at = this.riotStats(ent).at;
        return f < at ? 0 : Math.max(0.01, Math.min(1, (f - at) / (100 - at)));
    },
    // share of a blocked blow that gets through the shield
    riotLeak(ent) {
        const S = this.riotStats(ent), t = this.riotTired(ent);
        return 1 - (1 - S.base) * (1 - (t > 0 ? S.leak + (S.leakFull - S.leak) * t : 0));
    },
    // tired enough to break? (morale only suffers while the fight is on, so he recovers once he is out of it)
    riotExhausted(ent, threat) {
        if (ent.type !== 'riot') return 0;
        const t = this.riotTired(ent);
        return t > 0 && (threat > 0 || this.elapsedTime - (ent.ftgAt || 0) < 3) ? t : 0;
    },
    setRiotMode(units, mode) {
        const l = units.filter(u => u.type === 'riot' && u.category === 'unit' && (u.riotMode || 'shield') !== mode);
        if (!l.length) return 0;
        l.forEach(u => { if (u.ftg > 0) { const f = this.riotFatigue(u); if (f < u.ftg) { u.ftg = f; u.ftgAt = this.elapsedTime - this.riotStats(u).delay; } } u.riotMode = mode; u.cooldown = Math.max(u.cooldown || 0, u.fireRate); });
        sfx.playRadioAck('confirm');
        this.showRadio(mode === 'baton' ? `🛡 ${l.length} TROOPER${l.length > 1 ? 'S' : ''}: BATONS OUT — THEY STRIKE, BUT THEIR SHIELDS NO LONGER STOP EVERYTHING.`
            : `🛡 ${l.length} TROOPER${l.length > 1 ? 'S' : ''}: SHIELDS UP — SOLID COVER, NO ATTACKS.`);
        this.updateSelectionUI(); this.updateCommandGrid();
        return l.length;
    },
    // the mode all shield-bearers of a wall share (null = mixed / none): newcomers take it over
    wallRiotMode(w) {
        const m = new Set(this.shieldWallMembers(w).filter(u => u.type === 'riot').map(u => u.riotMode || 'shield'));
        return m.size === 1 ? [...m][0] : null;
    },
    // damageEntity hook: what is left of the damage after the shield
    riotAbsorb(ent, amount, srcFaction) {
        const src = this._shieldSrc || this._hitFrom || this._blast;
        const foe = srcFaction === 'zombie' || srcFaction === 'merc';
        if (foe) this.riotInCombat(ent);
        if (!src || !foe || !this.riotBlocks(ent, src)) return amount;
        ent.shieldHitAt = this.elapsedTime;
        if (this.isWorldPointVisible(ent.x, ent.y)) sfx.at(ent.x, ent.y).playShieldHit();
        const S = this.riotStats(ent), leak = this.riotLeak(ent);
        const stopped = amount * (srcFaction === 'zombie' ? 1 : S.gunBlock) * (1 - leak);
        const was = this.riotTired(ent);
        ent.ftg = Math.min(100, ent.ftg + Math.min(RIOT.fat.maxBlow, amount * S.gain));
        if (!was && this.riotTired(ent) && this.elapsedTime - (this._swTiredAt === undefined ? -99 : this._swTiredAt) > 10) {
            this._swTiredAt = this.elapsedTime;
            sfx.playRadioAck('alert');
            this.showRadio('🛡 SHIELD-BEARERS ARE EXHAUSTED — BLOWS ARE GETTING THROUGH. PULL THEM OUT OF THE FIGHT TO REST.');
        }
        this.vetAddXp(ent, Math.min(stopped, 60) * RIOT.xpBlock);
        return amount - stopped;
    },
    // steerLegacy hook: the infected at `ent` wants to step to (nx, ny) — never closer to a shield-bearer than the gap
    riotStopZombie(ent, nx, ny, riots) {
        const D = (ent.radius || 10) + RIOT.bodyGap;
        let x = nx, y = ny;
        for (let pass = 0; pass < 2; pass++) for (const r of riots) {
            const d1 = Math.hypot(x - r.x, y - r.y);
            if (d1 >= D) continue;
            const d0 = Math.hypot(ent.x - r.x, ent.y - r.y), T = Math.min(D, d0);
            if (d1 >= T) continue;
            if (d1 < 0.01) { x = ent.x; y = ent.y; continue; }
            x = r.x + (x - r.x) / d1 * T; y = r.y + (y - r.y) / d1 * T;   // slides along the shields
        }
        for (const r of riots) if (Math.hypot(x - r.x, y - r.y) < Math.min(D, Math.hypot(ent.x - r.x, ent.y - r.y)) - 0.6) return { x: ent.x, y: ent.y };
        return { x, y };
    },

    // a marching shield-bearer pushes the infected in front of him back instead of walking through them (applyPhysicsStep)
    riotPush(ent) {
        this.forEachInRadius(ent.x, ent.y, ent.radius + MAX_ENTITY_RADIUS, (z) => {
            if (z.category !== 'zombie' || z.topWall || z.climb || z.roof || z._removed) return;
            const D = (z.radius || 10) + RIOT.bodyGap, dx = z.x - ent.x, dy = z.y - ent.y, d = Math.hypot(dx, dy);
            if (d >= D || d < 0.01) return;
            const x = ent.x + dx / d * D, y = ent.y + dy / d * D;
            if (!this.isWorldTileBlockedFor(z, x, y)) { z.x = x; z.y = y; }
        });
    },

    // ------------------------------------------------------------------ the baton --------------------------------
    // autoEngage hook. A trooper standing in a wall keeps facing its front and strikes what comes into reach; only with
    // nothing in front of him does he turn to an infected right behind him. Elsewhere he turns to whoever is close.
    riotEngage(ent, dt, canTurn) {
        const reach = (e) => ent.radius + RIOT.reach + (e.radius || 0);
        const w = canTurn && ent.state === 'idle' ? this.shieldWallOf(ent) : null;
        const front = w && ent.formSlot ? w.facing : (ent.angle || 0);
        let hit = null, hd = Infinity, near = null, nd = Infinity;
        this.forEachInRadius(ent.x, ent.y, Math.max(RIOT.notice, ent.radius + RIOT.reach) + MAX_ENTITY_RADIUS, (e) => {
            if (e.isAir || e._removed || !(e.hp > 0) || e.captive || e.samSite || e.biomass || !this.areHostile('player', e.faction)) return;
            if (e.category !== 'zombie' && e.category !== 'merc' && e.category !== 'hive' && e.category !== 'mercstruct') return;
            if ((e.roof || null) !== (ent.roof || null) || e.topWall || e.climb) return;
            const d = Math.hypot(e.x - ent.x, e.y - ent.y);
            if (ent.strictTargetId && e.id !== ent.strictTargetId) return;
            if (d <= reach(e)) {
                const inArc = d < 2 || this.angleDiff(Math.atan2(e.y - ent.y, e.x - ent.x), front) <= RIOT.strikeArc;
                if (inArc && d < hd) { hd = d; hit = e; }
            }
            if (d - (e.radius || 0) < nd) { nd = d - (e.radius || 0); near = e; }
        });
        if (w && ent.formSlot) {
            if (hit || !near || nd > ent.radius + RIOT.reach) ent.angle = this.rotateToward(ent.angle || 0, front, 9 * dt);
            else { hit = near; ent.angle = this.rotateToward(ent.angle || 0, Math.atan2(near.y - ent.y, near.x - ent.x), 9 * dt); }
        } else if (canTurn && near && nd <= RIOT.notice) {
            const t = hit || near;
            ent.angle = this.rotateToward(ent.angle || 0, Math.atan2(t.y - ent.y, t.x - ent.x), 9 * dt);
        }
        if (hit) this.riotStrike(ent, hit);
        return hit;
    },
    riotStrike(ent, t) {
        if (ent.riotMode !== 'baton') return false;   // both hands on the shield
        if (ent.cooldown > 0 || !t || t._removed || !(t.hp > 0)) return false;
        if (ent.panic && (ent.panic.k === 'flee' || ent.panic.k === 'cower')) return false;
        const d = Math.hypot(t.x - ent.x, t.y - ent.y);
        if (d > ent.radius + RIOT.reach + 4 + (t.radius || 0) || !this.hasFireLine(ent, t)) return false;
        ent.cooldown = ent.fireRate;
        ent.batonAt = this.elapsedTime;
        this.riotInCombat(ent);
        if (t.category === 'zombie') this.onZombieHit(t, { sx: ent.x, sy: ent.y, shooterId: ent.id, targetId: t.id });
        const prev = this._dmgBy; this._dmgBy = ent;   // Veterancy: his kill
        this.damageEntity(t, Math.round(ent.damage * this.vetDmgMult(ent)), 'player');
        this._dmgBy = prev;
        this.spawnImpactParticles(t.x, t.y, t.faction === 'zombie' ? '#8f2a2a' : '#c9d1d9', 3);
        if (this.isWorldPointVisible(ent.x, ent.y)) sfx.at(ent.x, ent.y).playBaton();
        // the blow throws ordinary infected back a step
        const m = t._removed ? 0 : this.knockbackMass(t);
        if (m > 0 && d > 0.5) {
            t.kbx = (t.kbx || 0) + (t.x - ent.x) / d * RIOT.shove * m; t.kby = (t.kby || 0) + (t.y - ent.y) / d * RIOT.shove * m;
            const q = Math.hypot(t.kbx, t.kby); if (q > 130) { t.kbx *= 130 / q; t.kby *= 130 / q; }
            if (!t._kbIn) { t._kbIn = true; (this.kbList || (this.kbList = [])).push(t); }
        }
        return true;
    },

    // ------------------------------------------------------------------ the wall: lookups ------------------------
    shieldWallById(id) { return (this.shieldWalls || []).find(w => w.id === id) || null; },
    shieldWallOf(u) { return u && u.sw ? this.shieldWallById(u.sw) : null; },
    shieldWallMembers(w) { return w ? this.entities.filter(e => e.sw === w.id && e.category === 'unit' && e.faction === 'player' && !e._removed) : []; },
    shieldWallUnits(units) { return this.shieldWalls && this.shieldWalls.length ? units.filter(u => u.sw && u.category === 'unit' && this.shieldWallById(u.sw)) : []; },
    nearestShieldWall(x, y) {
        let best = null, bd = Infinity;
        for (const w of this.shieldWalls || []) {
            const m = this.shieldWallMembers(w);
            if (!m.length) continue;
            const d = Math.min(...m.map(u => Math.hypot(u.x - x, u.y - y)));
            if (d < bd) { bd = d; best = w; }
        }
        return best;
    },
    canJoinWall(u) { return !!u && u.category === 'unit' && u.faction === 'player' && !u._removed && !u.downed && !u.storyVip && !u.roof && !(u.hoistTimer > 0) && !(u.rappelTimer > 0); },

    // ------------------------------------------------------------------ the wall: layout -------------------------
    // Slots for `units` with the middle of the front rank at (x, y): Map id → { x, y, row }. The ranks are as wide as the
    // trooper count needs; in a street too narrow for them they span it from house to house and grow deeper instead.
    shieldWallLayout(units, x, y, facing, ranks = RIOT.ranks) {
        const fx = Math.cos(facing), fy = Math.sin(facing), rx = -fy, ry = fx;
        const probe = { faction: 'player', radius: 10 };
        const open = (px, py) => {
            if (px < 136 || py < 72 || px > MAP_WIDTH - 136 || py > MAP_HEIGHT - 136) return false;
            return !this.navBlocked || this.navPassable(Math.floor(py / TILE_SIZE) * MAP_COLS + Math.floor(px / TILE_SIZE), probe, false);
        };
        x = Math.max(136, Math.min(MAP_WIDTH - 136, x)); y = Math.max(72, Math.min(MAP_HEIGHT - 136, y));
        if (!open(x, y)) {
            const i = this.navNearestPassable(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE), probe, false, 8);
            if (i >= 0) { x = (i % MAP_COLS) * TILE_SIZE + 16; y = Math.floor(i / MAP_COLS) * TILE_SIZE + 16; }
        }
        const sp = RIOT.sp;
        const riots = units.filter(u => u.type === 'riot'), rest = units.filter(u => u.type !== 'riot');
        const slots = [];   // rows: { row, pts: [{x, y, lat}] }
        const span = (dep, need) => {   // free width around the wall's centre line at this depth
            const cx = x + fx * dep, cy = y + fy * dep;
            if (!open(cx, cy)) return null;
            const lim = need * sp;
            let L = 0, R = 0;
            while (L < lim && open(cx - rx * (L + 4), cy - ry * (L + 4))) L += 4;
            while (R < lim && open(cx + rx * (R + 4), cy + ry * (R + 4))) R += 4;
            return { L, R };
        };
        let row = 0, dep = 0;
        const fill = (count, perRow) => {
            let left = count, guard = 0;
            while (left > 0 && guard++ < 60) {
                const s = span(dep, perRow);
                if (s) {
                    const k = Math.min(left, perRow, Math.floor((s.L + s.R) / sp + 0.001) + 1);
                    const half = (k - 1) / 2 * sp;
                    const c = half > s.R ? s.R - half : (half > s.L ? half - s.L : 0);
                    const pts = [];
                    for (let i = 0; i < k; i++) { const lat = c - half + i * sp; pts.push({ x: x + rx * lat + fx * dep, y: y + ry * lat + fy * dep, lat, row }); }
                    slots.push({ dep, pts });
                    left -= k; row++;
                }
                dep -= RIOT.rankGap;
            }
            while (left-- > 0) slots.push({ dep, pts: [{ x, y, lat: 0, row }] });   // no room at all (never on a street)
        };
        const nR = Math.max(1, Math.min(RIOT.maxRanks, ranks));
        if (riots.length) fill(riots.length, Math.ceil(riots.length / nR));
        const shieldRows = slots.length;
        if (rest.length) { if (riots.length) dep -= 5; fill(rest.length, Math.max(3, Math.min(rest.length, riots.length ? Math.ceil(riots.length / nR) : Math.ceil(rest.length / nR)))); }

        // who stands where: row by row from the front, each row taken by those who have the shortest way into it, then
        // sorted left to right so nobody crosses over
        const all = new Map();
        const mx = units.reduce((a, u) => a + u.x, 0) / units.length, my = units.reduce((a, u) => a + u.y, 0) / units.length;
        const far = Math.hypot(mx - x, my - y) > 130;
        const seat = (list, rows) => {
            let pool = list.slice();
            for (const R of rows) {
                const k = R.pts.length, c = (R.pts[0].lat + R.pts[k - 1].lat) / 2, half = (R.pts[k - 1].lat - R.pts[0].lat) / 2;
                const rate = (u) => {
                    const dx = u.x - x, dy = u.y - y, f = dx * fx + dy * fy, l = dx * rx + dy * ry;
                    return far ? -f : Math.abs(f - R.dep) + Math.max(0, Math.abs(l - c) - half);
                };
                const pick = pool.map(u => [rate(u), u]).sort((a, b) => a[0] - b[0] || a[1].id - b[1].id).slice(0, k).map(p => p[1]);
                const got = new Set(pick);
                pool = pool.filter(u => !got.has(u));
                const lat = (u) => (u.x - (far ? mx : x)) * rx + (u.y - (far ? my : y)) * ry;
                pick.sort((a, b) => lat(a) - lat(b) || a.id - b.id).forEach((u, i) => all.set(u.id, R.pts[i]));
            }
        };
        seat(riots, slots.slice(0, shieldRows));
        seat(rest, slots.slice(shieldRows));
        return { pos: all, x, y, depth: -dep };
    },
    // computeFormationPositions with shield-wall troops among the units: the wall at the point clicked, everybody else in
    // their own formation behind it
    formationWithShieldWall(units, wu, destX, destY, facing, meta) {
        const w0 = this.shieldWallOf(wu[0]);
        const ax = wu.reduce((s, u) => s + u.x, 0) / wu.length, ay = wu.reduce((s, u) => s + u.y, 0) / wu.length;
        const heading = typeof facing === 'number' ? facing :
            (w0 && Math.hypot(destX - ax, destY - ay) < RIOT.turnBack ? w0.facing : Math.atan2(destY - ay, destX - ax));
        const L = this.shieldWallLayout(wu, destX, destY, heading, w0 ? w0.ranks : RIOT.ranks);
        const rest = units.filter(u => !L.pos.has(u.id));
        const m2 = {};
        let rp = [];
        if (rest.length) {
            const back = L.depth + 30 + Math.min(90, rest.length * 6);
            rp = this.computeFormationPositions(rest, L.x - Math.cos(heading) * back, L.y - Math.sin(heading) * back, heading, m2);
        }
        if (meta) { meta.heading = heading; meta.def = m2.def || null; meta.info = m2.info || null; meta.sp = m2.sp; meta.sw = L; }
        const at = new Map(rest.map((u, i) => [u.id, rp[i]]));
        return units.map(u => { const p = L.pos.get(u.id) || at.get(u.id); return { x: p.x, y: p.y }; });
    },

    // ------------------------------------------------------------------ the wall: orders -------------------------
    newShieldWall(x, y, facing, ranks = RIOT.ranks, auto = false) {
        if (!this.shieldWalls) this.shieldWalls = [];
        const w = { id: this.nextShieldWallId = (this.nextShieldWallId || 0) + 1, x, y, facing, ranks, auto, n: 0 };
        this.shieldWalls.push(w);
        return w;
    },
    // issueFormationMove: which record the moving troops belong to. Part of a wall ordered away becomes a wall of its own
    // (the others close ranks); two walls ordered to one place become one.
    shieldWallForMove(L, units, heading) {
        const moving = units.filter(u => L.pos.has(u.id)), ids = new Set(moving.map(u => u.id));
        let w = null, src = null;
        for (const u of moving) {
            const q = this.shieldWallOf(u);
            if (!q) continue;
            src = src || q;
            if (this.shieldWallMembers(q).every(m => ids.has(m.id))) { w = q; break; }
        }
        if (!w) w = this.newShieldWall(L.x, L.y, heading, src ? src.ranks : RIOT.ranks);
        w.x = L.x; w.y = L.y; w.facing = heading; w.n = moving.length;
        moving.forEach(u => { u.sw = w.id; });
        return w;
    },
    shieldWallOrder(w, u, p, pace) {
        return { kind: 'move', x: p.x, y: p.y, sw: w.id, sp: RIOT.sp, form: { name: 'SHIELD WALL', stance: 'normal', face: w.facing, pace: pace > 0 && u.speed > pace ? pace : 0 } };
    },
    // everybody back into a tight block at the wall's place (losses, new troops, another number of ranks)
    reformShieldWall(w, members = this.shieldWallMembers(w).filter(u => !u.panic)) {
        if (!w || !members.length) return 0;
        const L = this.shieldWallLayout(members, w.x, w.y, w.facing, w.ranks);
        w.x = L.x; w.y = L.y; w.n = members.length;
        for (const u of members) {
            const p = L.pos.get(u.id);
            u.sw = w.id;
            if (u.state === 'idle' && u.formSlot && !u.onWall && Math.hypot(p.x - u.x, p.y - u.y) < 26) { u.formSlot = { x: p.x, y: p.y }; u.formTight = RIOT.sp; continue; }   // a sidestep, shield up
            this.issueOrders([u], this.shieldWallOrder(w, u, p, 0), false);
        }
        this._formCache = null;
        return members.length;
    },
    // SHIELD WALL [G]: the selected troops form up where they stand
    formShieldWall(units) {
        const list = units.filter(u => this.canJoinWall(u));
        if (list.length < 2) return null;
        const own = this.shieldWallOf(list[0]);
        const whole = own && this.shieldWallMembers(own).length === list.length && list.every(u => u.sw === own.id);
        const x = list.reduce((s, u) => s + u.x, 0) / list.length, y = list.reduce((s, u) => s + u.y, 0) / list.length;
        const f = own ? own.facing : Math.atan2(list.reduce((s, u) => s + Math.sin(u.angle || 0), 0), list.reduce((s, u) => s + Math.cos(u.angle || 0), 0));
        const w = whole ? own : this.newShieldWall(x, y, f, own ? own.ranks : RIOT.ranks);
        if (!whole) list.forEach(u => { u.sw = w.id; }); else { w.x = x; w.y = y; }
        this.reformShieldWall(w, list);
        this.shieldWallSquad(w);
        sfx.playRadioAck('confirm');
        this.showRadio(`🛡 SHIELD WALL — ${list.length} TROOPS, ${w.ranks} RANK${w.ranks > 1 ? 'S' : ''}, SHOULDER TO SHOULDER.`);
        this.updateSelectionUI(); this.syncFormationButtons();
        return w;
    },
    // the easy way to make a wall bigger: everybody gets a new slot, the block stays tight
    joinShieldWall(w, units) {
        const add = units.filter(u => this.canJoinWall(u) && u.sw !== w.id);
        if (!w || !add.length) { sfx.playRadioAck('alert'); this.showRadio('🛡 ONLY INFANTRY ON THE GROUND CAN JOIN A SHIELD WALL.'); return 0; }
        const mode = this.wallRiotMode(w);
        add.forEach(u => { u.sw = w.id; if (mode && u.type === 'riot') u.riotMode = mode; });
        const n = this.reformShieldWall(w);
        this.shieldWallSquad(w, add);
        this.pings.push({ x: w.x, y: w.y, color: '#79c0ff', life: 0.6 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🛡 ${add.length} SOLDIER${add.length > 1 ? 'S' : ''} JOINING THE SHIELD WALL (${n} STRONG).`);
        this.updateSelectionUI(); this.syncFormationButtons();
        return add.length;
    },
    // the wall's squad (keys 1–9 / SQUADS ▾) holds everybody in it; newcomers are added to it
    shieldWallSquad(w, add = null) {
        const mem = this.shieldWallMembers(w);
        for (const k of Object.keys(this.controlGroups || {})) {
            const l = this.controlGroups[k];
            if (!Array.isArray(l) || this.armyOfGroup(+k)) continue;
            const inWall = mem.filter(u => l.includes(u.id) && !(add && add.includes(u))).length;
            if (inWall && inWall >= (mem.length - (add ? add.length : 0)) * 0.6 && l.every(id => { const e = this.getEntityById(id); return !e || e.sw === w.id; })) {
                this.controlGroups[k] = mem.map(u => u.id); this.renderControlGroupsBar(); return +k;
            }
        }
        const g = this.nextFreeGroupSlot();
        if (g) { this.controlGroups[g] = mem.map(u => u.id); if (this.groupForms) delete this.groupForms[g]; this.renderControlGroupsBar(); }
        return g;
    },
    // owner request (V15): take soldiers out of their wall — they fall back behind it, everybody else closes ranks
    leaveShieldWall(units) {
        const out = this.shieldWallUnits(units);
        for (const w of new Set(out.map(u => this.shieldWallOf(u)))) {
            const mem = this.shieldWallMembers(w), men = out.filter(u => u.sw === w.id), stay = mem.filter(u => !men.includes(u));
            const cx = mem.reduce((s, u) => s + u.x, 0) / mem.length, cy = mem.reduce((s, u) => s + u.y, 0) / mem.length, fx = Math.cos(w.facing), fy = Math.sin(w.facing);
            // the wall's squad is the wall: they leave it too (a squad with other troops in it is the player's own, it stays)
            const ids = new Set(mem.map(u => u.id)), gone = new Set(men.map(u => u.id));
            if (stay.length) for (const k of Object.keys(this.controlGroups || {})) {
                const l = this.controlGroups[k];
                if (!Array.isArray(l) || this.armyOfGroup(+k) || !stay.some(u => l.includes(u.id)) || !l.every(id => ids.has(id) || !this.getEntityById(id))) continue;
                this.controlGroups[k] = l.filter(id => !gone.has(id));
            }
            men.forEach(u => { u.sw = null; u.formSlot = null; u.formTight = 0; });
            if (stay.length < 2) stay.forEach(u => { u.sw = null; });   // one man alone is no shield wall
            else this.reformShieldWall(w);
            if (stay.length) {
                const depth = Math.max(...mem.map(u => (cx - u.x) * fx + (cy - u.y) * fy)) + 48;
                this.issueFormationMove(men.filter(u => !u.onWall), cx - fx * depth, cy - fy * depth, false, w.facing);
            }
        }
        if (!out.length) return 0;
        sfx.playRadioAck('confirm');
        this.showRadio(`🛡 ${out.length} SOLDIER${out.length > 1 ? 'S' : ''} OUT OF THE SHIELD WALL — THE RANKS CLOSE UP.`);
        this.renderControlGroupsBar(); this.updateSelectionUI(); this.syncFormationButtons();
        return out.length;
    },
    startWallRemove(w) {
        if (this.targetingMode === 'wall_remove') { this.targetingMode = null; this._swAddId = null; this.updateCommandGrid(); return; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this.targetingMode = 'wall_remove'; this._swAddId = w.id;
        this.showRadio('🛡 CLICK THE SOLDIERS WHO SHALL LEAVE THE WALL. RIGHT-CLICK / Q WHEN DONE.');
        this.updateCommandGrid();
    },
    wallManAt(wx, wy) {
        let best = null, bd = 16;
        for (const u of this.shieldWallMembers(this.shieldWallById(this._swAddId))) { const d = Math.hypot(u.x - wx, u.y - wy); if (d < bd) { bd = d; best = u; } }
        return best;
    },
    confirmWallRemove(wx, wy) {
        const u = this.wallManAt(wx, wy);
        if (!u) { sfx.playRadioAck('alert'); this.showRadio('🛡 CLICK A SOLDIER OF THE SHIELD WALL.'); return; }
        const id = this._swAddId;
        this.selectedIds.delete(u.id);   // the wall stays selected
        this.leaveShieldWall([u]);
        if (!this.shieldWallMembers(this.shieldWallById(id)).length) { this.targetingMode = null; this._swAddId = null; }
        this.updateCommandGrid();
    },
    dissolveShieldWall(units) {
        let n = 0;
        units.forEach(u => { if (u.sw) { u.sw = null; n++; } });
        return n;
    },
    cycleWallRanks(units) {
        const w = this.shieldWallOf(this.shieldWallUnits(units)[0]);
        if (!w) return;
        w.ranks = w.ranks % RIOT.maxRanks + 1;
        this.reformShieldWall(w);
        sfx.playRadioAck('select');
        this.showRadio(`🛡 SHIELD WALL: ${w.ranks} RANK${w.ranks > 1 ? 'S' : ''} DEEP.`);
        this.updateSelectionUI(); this.updateCommandGrid();
    },

    // right-click with troops selected: on a trooper of a wall = join it; a wall sent at an enemy advances as a block
    shieldWallRightClick(wx, wy, queue) {
        if (!this.shieldWalls || !this.shieldWalls.length) return false;
        const sel = this.getSelectedMobileForces();
        if (!sel.length) return false;
        const at = this.entities.find(e => e.sw && e.category === 'unit' && e.faction === 'player' && !this.selectedIds.has(e.id) && Math.hypot(e.x - wx, e.y - wy) <= 10);
        if (at && !queue) {
            const w = this.shieldWallOf(at), inf = sel.filter(u => this.canJoinWall(u));
            const errand = sel.some(u => u.supply || u.canFly || (at.infected && this.isMedicUnit(u)));   // resupply / hoist / cure keep their meaning
            if (w && inf.length && !errand) { this.joinShieldWall(w, inf); return true; }
            return false;
        }
        const wall = this.shieldWallUnits(sel);
        if (!wall.length) return false;
        const foe = this.entities.find(e => typeof e.hp === 'number' && e.hp > 0 && this.areHostile('player', e.faction) && !e.isAir && this.isEntityVisible(e) && Math.hypot(e.x - wx, e.y - wy) <= (e.radius || 10) + 8);
        if (!foe) return false;
        const cx = wall.reduce((s, u) => s + u.x, 0) / wall.length, cy = wall.reduce((s, u) => s + u.y, 0) / wall.length;
        const a = Math.atan2(foe.y - cy, foe.x - cx), back = (foe.radius || 10) + 10 + RIOT.reach * 0.6;
        this.issueFormationMove(wall, foe.x - Math.cos(a) * back, foe.y - Math.sin(a) * back, queue, a);
        this.showRadio(wall.some(u => u.riotMode === 'baton') ? '🛡 SHIELD WALL ADVANCING ON THE TARGET.' : '🛡 SHIELD WALL ADVANCING — SHIELDS ONLY, THEY WILL NOT STRIKE (MODE [M] = BATONS).');
        const rest = sel.filter(u => !wall.includes(u));
        if (rest.length) {   // the others take the ordinary order
            const keep = new Set(this.selectedIds);
            this.selectedIds = new Set(rest.map(u => u.id));
            this.issueRightClickOrder(wx, wy, queue);
            this.selectedIds = keep;
        }
        return true;
    },

    // ADD TROOPS [T]
    startWallAdd(w) {
        if (this.targetingMode === 'wall_add') { this.targetingMode = null; this._swAddId = null; this.updateCommandGrid(); return; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this.targetingMode = 'wall_add'; this._swAddId = w.id;
        this.showRadio('🛡 CLICK SOLDIERS TO ADD THEM TO THE WALL — EVERYBODY INSIDE THE CIRCLE JOINS. RIGHT-CLICK / Q WHEN DONE.');
        this.updateCommandGrid();
    },
    wallAddCandidates(wx, wy) {
        return this.entities.filter(e => this.canJoinWall(e) && e.sw !== this._swAddId && Math.hypot(e.x - wx, e.y - wy) <= RIOT.addR);
    },
    confirmWallAdd(wx, wy) {
        const w = this.shieldWallById(this._swAddId);
        if (!w) { this.targetingMode = null; this._swAddId = null; this.updateCommandGrid(); return; }
        const c = this.wallAddCandidates(wx, wy);
        if (!c.length) { sfx.playRadioAck('alert'); this.showRadio('🛡 NO SOLDIERS INSIDE THE CIRCLE.'); return; }
        this.joinShieldWall(w, c);
        c.forEach(u => this.selectedIds.add(u.id));
        this.updateSelectionUI(); this.updateCommandGrid();
    },

    // ------------------------------------------------------------------ per frame --------------------------------
    updateShieldWalls(dt) {
        if (!this.shieldWalls || !this.shieldWalls.length) return;
        this._swT = (this._swT || 0) - dt;
        if (this._swT > 0) return;
        this._swT = 0.4;
        for (const w of this.shieldWalls.slice()) {
            const all = this.shieldWallMembers(w);
            if (!all.length) { this.shieldWalls = this.shieldWalls.filter(q => q !== w); continue; }
            const m = all.filter(u => !u.panic);
            if (w.halt) {   // STOP: the wall locks shields where it stands
                w.halt = false;
                if (m.length) {
                    const fx = Math.cos(w.facing), fy = Math.sin(w.facing);
                    w.x = m.reduce((s, u) => s + u.x, 0) / m.length + fx * 7; w.y = m.reduce((s, u) => s + u.y, 0) / m.length + fy * 7;
                    this.reformShieldWall(w, m);
                }
                continue;
            }
            // a gap (casualty, panic, somebody ordered away) or a man back in line: the ranks close up
            if (m.length && m.length !== w.n && m.every(u => u.state === 'idle' || (u.state === 'move' && !(u.orders && u.orders.length)))) this.reformShieldWall(w, m);
            else for (const u of m) if (u.state === 'idle' && !u.formSlot && !u.onWall && !(u.orders && u.orders.length) && !(u.climbT > 0)) { this.reformShieldWall(w, m); break; }
        }
    },
    resetShieldWalls() { this.shieldWalls = []; this.nextShieldWallId = 0; this._swAddId = null; this._swTiredAt = undefined; },

    // Battalion HQ: the battalion comes out already formed — 10 in front, 10 behind — beside the building
    spawnRiotBattalion(bld, def) {
        const n = def.composition.reduce((a, g) => a + g.count, 0);
        const hq = this.getHqEntity();
        const out = hq && Math.hypot(bld.x - hq.x, bld.y - hq.y) > 60 ? Math.atan2(bld.y - hq.y, bld.x - hq.x) : Math.PI / 2;
        const ghosts = Array.from({ length: n }, (_, i) => ({ id: -1 - i, type: 'riot', x: bld.x, y: bld.y }));
        let best = null;
        for (const R of [bld.radius + 34, bld.radius + 60, bld.radius + 100, bld.radius + 150]) for (let k = 0; k < 8; k++) {
            const a = out + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * Math.PI / 4;
            const L = this.shieldWallLayout(ghosts, bld.x + Math.cos(a) * R, bld.y + Math.sin(a) * R, a, RIOT.ranks);
            const P = [...L.pos.values()], front = P.filter(p => p.row === 0).length;
            const clash = P.filter(p => { let c = false; this.forEachInRadius(p.x, p.y, 60, (e) => { if (!c && !e._removed && e.category !== 'item' && !e.railFlat && !e.isAir && Math.hypot(e.x - p.x, e.y - p.y) < (e.radius || 8) + 8) c = true; }); return c; }).length;
            const score = Math.abs(front - n / RIOT.ranks) * 3 + clash + R / 100;
            if (!best || score < best.score) best = { score, L, a };
        }
        const w = this.newShieldWall(best.L.x, best.L.y, best.a);
        const men = [...best.L.pos.values()].map(p => {
            const u = this.createUnit('riot', p.x, p.y);
            u.angle = best.a; u.sw = w.id; u.formSlot = { x: p.x, y: p.y }; u.formTight = RIOT.sp;
            return u;
        });
        w.n = men.length;
        this.buildSpatialGrid();
        this.shieldWallSquad(w);
        if (bld.rallyPoint) this.issueFormationMove(men, bld.rallyPoint.x, bld.rallyPoint.y, false, null);
        this.showRadio(`BATTALION DEPLOYED: ${def.name.toUpperCase()} — SHIELD WALL FORMED, 10 IN FRONT, 10 BEHIND.`);
        return men;
    },
    // Barracks: a single trooper; with AUTO JOIN on he goes straight to the nearest such wall
    riotTrained(u) {
        const ws = (this.shieldWalls || []).filter(w => w.auto && this.shieldWallMembers(w).length);
        if (!ws.length) return false;
        ws.sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y));
        return this.joinShieldWall(ws[0], [u]) > 0;
    },

    // ------------------------------------------------------------------ interface --------------------------------
    riotCommandSlots(selected, place) {
        const inf = selected.filter(e => this.canJoinWall(e));
        if (!inf.length) return;
        const riots = inf.filter(u => u.type === 'riot'), inWall = this.shieldWallUnits(inf);
        const w = inWall.length ? this.shieldWallOf(inWall[0]) : null;
        const mem = w ? this.shieldWallMembers(w).length : 0;
        if (riots.length) {
            const nb = riots.filter(u => u.riotMode === 'baton').length, all = nb === riots.length, next = nb ? 'shield' : 'baton';
            place(3, {
                icon: all ? 'riot_baton' : 'riot_shield', cat: 'control', label: `MODE: ${all ? 'BATON' : (nb ? 'MIXED' : 'SHIELD')}`, hotkey: 'M', title: 'Shield only / Shield & Baton',
                cost: `Click: ${next === 'baton' ? 'SHIELD & BATON' : 'SHIELD ONLY'}`,
                desc: 'SHIELD ONLY: both hands on the big shield. Nothing the infected do from the front gets through until he is exhausted, but he does not attack. SHIELD & BATON: he strikes while he blocks, behind a smaller shield: 30% of every blow gets through, he covers less of his sides, stops less gunfire and tires 60% faster.',
                active: all, action: () => this.setRiotMode(riots, next)
            });
        }
        const loose = inf.filter(u => !u.sw || !this.shieldWallById(u.sw));
        if (loose.length) {
            const to = w || this.nearestShieldWall(loose[0].x, loose[0].y);
            if (to) place(3, {
                icon: 'wall_join', cat: 'control', label: 'JOIN WALL', hotkey: 'N', title: 'Join the Shield Wall',
                cost: `${loose.length} soldier${loose.length > 1 ? 's' : ''} → wall of ${this.shieldWallMembers(to).length} (or right-click the wall)`,
                desc: 'The selected soldiers walk to the shield wall and take a place in it. The whole wall is laid out again for its new strength and stays shoulder to shoulder: riot troopers fill the shield ranks, everybody else lines up right behind them.',
                action: () => this.joinShieldWall(to, loose)
            });
        }
        if (riots.length >= 2 || w) place(4, {
            icon: 'shield_wall', cat: 'control', label: w && !loose.length ? 'WALL: FORMED' : 'SHIELD WALL', hotkey: 'G', title: 'Form a Shield Wall',
            cost: w ? `${mem} troops · ${w.ranks} rank${w.ranks > 1 ? 's' : ''}` : `${inf.length} selected troops, shoulder to shoulder`,
            desc: 'The troops lock shields where they stand, as close together as they can: no infected fits between two shields. Right-click moves the wall as one block (hold R to choose its front), a right-click on an enemy advances the whole wall on it. LINE / WEDGE / BOX breaks it up again.',
            active: !!w && !loose.length, action: () => this.formShieldWall(inf)
        });
        if (!w) return;
        place(5, {
            icon: 'wall_ranks', cat: 'control', label: `RANKS: ${w.ranks}`, hotkey: 'F', title: 'Depth of the Shield Wall',
            cost: `${w.ranks} → ${w.ranks % RIOT.maxRanks + 1}`, desc: 'How many ranks deep the wall stands: 1 is the widest, 4 the deepest. In baton mode the first two ranks both reach the infected.',
            action: () => this.cycleWallRanks(inf)
        });
        place(6, {
            icon: 'wall_add', cat: 'control', label: 'ADD TROOPS', hotkey: 'T', title: 'Add Troops to the Wall',
            cost: 'Click soldiers on the map — everybody inside the circle joins',
            desc: 'Stays on until you right-click or press Q. Every soldier you add gets a place and the wall closes up again. You can also select soldiers and right-click the wall.',
            active: this.targetingMode === 'wall_add', action: () => this.startWallAdd(w)
        });
        const whole = [...new Set(inWall.map(u => u.sw))].every(id => this.shieldWallMembers(this.shieldWallById(id)).every(u => inWall.includes(u)));
        place(7, {
            icon: 'wall_remove', cat: 'control', label: whole ? 'REMOVE TROOPS' : 'LEAVE WALL', hotkey: 'L', title: 'Take Troops out of the Wall',
            cost: whole ? 'Click the soldiers who shall leave' : `${inWall.length} selected soldier${inWall.length > 1 ? 's' : ''} leave${inWall.length > 1 ? '' : 's'} at once`,
            desc: 'They fall back behind the wall and are ordinary troops again; the others close the ranks. With only some of the wall selected they leave at once. With the whole wall selected, click them one by one (right-click or Q when done).',
            active: this.targetingMode === 'wall_remove', action: () => whole ? this.startWallRemove(w) : this.leaveShieldWall(inWall)
        });
        place(8, {
            icon: 'wall_auto', cat: 'control', label: `AUTO JOIN: ${w.auto ? 'ON' : 'OFF'}`, hotkey: 'K', title: 'Auto Join',
            cost: 'Riot troopers trained at a Barracks', desc: 'ON: every riot trooper you train walks to this wall by himself and takes a place in it — queue troopers to replace losses and you are done.',
            active: !!w.auto, action: () => { w.auto = !w.auto; sfx.playRadioAck('select'); this.showRadio(`🛡 AUTO JOIN ${w.auto ? 'ON — NEW RIOT TROOPERS WALK TO THIS WALL' : 'OFF'}.`); this.updateCommandGrid(); }
        });
    },
    riotGridSig(e) {
        if (e.category !== 'unit') return '';
        const w = this.shieldWallOf(e), md = e.type === 'riot' ? (e.riotMode === 'baton' ? 'B' : 'S') : '';
        return md + (w ? `w${w.id}r${w.ranks}${w.auto ? 'a' : ''}${w.n}` : (this.shieldWalls && this.shieldWalls.length ? 'w0' : ''));
    },
    riotStatusParts(ent) {
        const p = [], w = ent.category === 'unit' ? this.shieldWallOf(ent) : null;
        if (w) p.push(`<span style="color:#79c0ff">🛡 SHIELD WALL · ${this.shieldWallMembers(w).length} TROOPS · ${w.ranks} RANK${w.ranks > 1 ? 'S' : ''}</span>`);
        if (ent.type === 'riot' && ent.category === 'unit') {
            const bat = ent.riotMode === 'baton', S = this.riotStats(ent), f = this.riotFatigue(ent), t = this.riotTired(ent), wait = S.delay - (this.elapsedTime - (ent.ftgAt || 0));
            p.push(`<span style="color:${bat ? '#ffa657' : '#79c0ff'}">${bat ? '🛡 SHIELD & BATON' : '🛡 SHIELD ONLY'}</span>`);
            p.push(`<span style="color:${this.riotFatigueColor(f, S.at)}">💧 FATIGUE ${Math.round(f)}/100${t ? ` — EXHAUSTED, ${Math.round(this.riotLeak(ent) * 100)}% OF EVERY BLOW GETS THROUGH` : ''}</span>`);
            p.push(`<span class="xd" style="color:#a5d6ff">EXHAUSTED ABOVE ${Math.round(S.at)} · ${f > 0 ? (wait > 0 ? `RESTS IN ${Math.ceil(wait)}s` : `RECOVERING ${S.fall.toFixed(1)}/s`) : `RECOVERS ${S.fall.toFixed(1)}/s AFTER ${Math.round(S.delay)}s OUT OF COMBAT`} · FRONTAL BLOWS −${Math.round((1 - this.riotLeak(ent)) * 100)}%, GUNFIRE −${Math.round(S.gunBlock * (1 - this.riotLeak(ent)) * 100)}% · SIDES AND BACK ARE OPEN</span>`);
        }
        return p;
    },
    riotFatigueColor(f, at) { return f >= at ? '#ff5a4f' : (f >= at * 0.6 ? '#e3b341' : '#79c0ff'); },
    // the fatigue meter over the trooper (just above his health bar); the notch is his threshold
    renderRiotFatigue(ctx, ent, lift, isSelected) {
        const f = this.riotFatigue(ent);
        if (!(f > 0.5 || isSelected) || !this.overlayOn('fatigue')) return;
        const at = this.riotStats(ent).at, x = ent.x - 6, y = ent.y - 20 - lift;   // 12 px wide: men stand 15 px apart, each meter stays readable
        ctx.fillStyle = '#0d1117'; ctx.fillRect(x - 1, y - 1, 14, 4);
        ctx.fillStyle = f >= at && Math.floor(this.elapsedTime * 4) % 2 ? '#ffb3ad' : this.riotFatigueColor(f, at);
        ctx.fillRect(x, y, 12 * f / 100, 2);
        ctx.fillStyle = '#f0f6fc'; ctx.fillRect(x + 12 * at / 100, y - 1, 1, 4);
    },

    // ------------------------------------------------------------------ drawing (render only) --------------------
    // the trooper in sprite space (facing +X): boots, body with shield, and the swinging baton
    drawRiotTrooper(ctx, ent) {
        const bat = ent.riotMode === 'baton', body = bat ? SpriteBank.unit_riot_baton_body : SpriteBank.unit_riot_body;
        if (!body) return false;
        const anim = (this.cam.zoom || 1) >= 0.7, moving = anim && this.isAnimMoving(ent);
        const ph = this.animPhase(ent), sw = moving ? Math.sin(ph) * 3 : 0;
        ctx.fillStyle = SOLDIER_BOOT.color;
        ctx.fillRect(-12 + SOLDIER_BOOT.x + sw, -12 + SOLDIER_BOOT.y1, 3, 3);
        ctx.fillRect(-12 + SOLDIER_BOOT.x - sw, -12 + SOLDIER_BOOT.y2, 3, 3);
        const k = Math.max(0, Math.min(1, (this.elapsedTime - (ent.batonAt === undefined ? -9 : ent.batonAt)) / 0.32));
        const push = k < 1 ? Math.sin(k * Math.PI) * 2.2 : 0;                                       // steps into the blow
        const jolt = ent.shieldHitAt !== undefined ? Math.max(0, 1 - (this.elapsedTime - ent.shieldHitAt) / 0.16) : 0;
        ctx.save();
        ctx.translate(push - jolt * 1.4 + (moving ? Math.sin(ph * 2) * 0.5 : 0), 0);
        // baton (SHIELD & BATON only): raised over the right shoulder, comes down past the edge of the shield
        if (bat) {
        const a = k < 1 ? -1.1 + Math.sin(Math.min(1, k * 1.5) * Math.PI / 2) * 1.75 * (k < 0.66 ? 1 : 1 - (k - 0.66) / 0.34 * 0.6) : -0.55;
        ctx.save();
        ctx.translate(1, 5); ctx.rotate(a);
        ctx.fillStyle = '#14181d'; ctx.fillRect(0, -1.5, 15, 3);
        ctx.fillStyle = '#4b545e'; ctx.fillRect(1, -1.5, 13, 1);
        ctx.fillStyle = '#c9d1d9'; for (let x = 8; x <= 14; x += 2) { ctx.fillRect(x, -2.6, 1, 1.2); ctx.fillRect(x, 1.4, 1, 1.2); }   // spikes
        ctx.fillStyle = '#6b4a2b'; ctx.fillRect(-1, -1.5, 3, 3);
        ctx.restore();
        }
        ctx.drawImage(body, -12, -12);
        if (jolt > 0) { ctx.fillStyle = `rgba(255, 244, 200, ${0.75 * jolt})`; ctx.fillRect(8, bat ? -8 : -6, 2, bat ? 6 : 12); }
        ctx.restore();
        return true;
    },
    renderShieldWallOverlay(ctx) {
        if (this.targetingMode === 'wall_remove') {
            const m = this.mouseWorld, at = this.wallManAt(m.x, m.y);
            ctx.save(); ctx.strokeStyle = '#ffa657'; ctx.lineWidth = 2;
            if (at) { ctx.beginPath(); ctx.arc(at.x, at.y, 11, 0, Math.PI * 2); ctx.stroke(); }
            ctx.font = 'bold 14px VT323, monospace'; ctx.fillStyle = at ? '#ffa657' : '#8b949e';
            ctx.fillText(at ? 'OUT OF THE WALL' : 'CLICK A SOLDIER OF THE WALL', m.x + 14, m.y - 12);
            ctx.restore();
        }
        if (this.targetingMode === 'wall_add') {
            const m = this.mouseWorld, c = this.wallAddCandidates(m.x, m.y);
            ctx.save();
            ctx.strokeStyle = c.length ? '#79c0ff' : '#8b949e'; ctx.fillStyle = 'rgba(88, 166, 255, 0.10)'; ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
            ctx.beginPath(); ctx.arc(m.x, m.y, RIOT.addR, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
            for (const u of c) { ctx.beginPath(); ctx.arc(u.x, u.y, 11, 0, Math.PI * 2); ctx.stroke(); }
            ctx.font = 'bold 14px VT323, monospace'; ctx.fillStyle = '#cfe6ff';
            ctx.fillText(`ADD ${c.length} SOLDIER${c.length === 1 ? '' : 'S'} TO THE WALL`, m.x - 78, m.y - RIOT.addR - 6);
            ctx.restore();
        }
        for (const w of this.shieldWalls || []) {
            const m = this.shieldWallMembers(w);
            if (!m.some(u => this.selectedIds.has(u.id))) continue;
            // the wall's front: a line ahead of the shields with an arrow
            const fx = Math.cos(w.facing), fy = Math.sin(w.facing), L = m.map(u => (u.x - w.x) * -fy + (u.y - w.y) * fx);
            const a = Math.max(-260, Math.min(...L)) - 8, b = Math.min(260, Math.max(...L)) + 8, o = 30, cx = w.x + fx * o, cy = w.y + fy * o, mid = (a + b) / 2;
            ctx.save();
            ctx.strokeStyle = 'rgba(121, 192, 255, 0.7)'; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(cx - fy * a, cy + fx * a); ctx.lineTo(cx - fy * b, cy + fx * b);
            const tx = cx - fy * mid, ty = cy + fx * mid;
            ctx.moveTo(tx, ty); ctx.lineTo(tx + fx * 12, ty + fy * 12);
            ctx.moveTo(tx + fx * 12, ty + fy * 12); ctx.lineTo(tx + fx * 6 - fy * 5, ty + fy * 6 + fx * 5);
            ctx.moveTo(tx + fx * 12, ty + fy * 12); ctx.lineTo(tx + fx * 6 + fy * 5, ty + fy * 6 - fx * 5);
            ctx.stroke(); ctx.restore();
        }
    }
});
