'use strict';
// Update 10: WALLS & FORTIFICATIONS — solid wall collision, connected wall pieces (corners / junctions), L-shaped
// drag placement, infantry positions on top of walls, wall-mounted turrets, wall destruction consequences.
// ---------------------------------------------------------------------------------------------------------------
// `wallTiles` (tile index -> wall / gate entity) is the single collision + line-of-sight index for finished player
// fortifications; `wallVis` also contains blueprints so unfinished sections already join up visually.
defineGameMethods({
    rebuildWallIndex() {
        const solid = this.wallTiles || (this.wallTiles = new Map());
        const vis = this.wallVis || (this.wallVis = new Map());
        solid.clear(); vis.clear();
        for (const e of this.entities) {
            if (e.category !== 'building' || e.faction !== 'player') continue;
            if (e.type !== 'wall' && e.type !== 'gate') continue;
            const i = Math.floor(e.y / TILE_SIZE) * MAP_COLS + Math.floor(e.x / TILE_SIZE);
            vis.set(i, e);
            if (!e.underConstruction) solid.set(i, e);
        }
        this.wallVersion = (this.wallVersion || 0) + 1;
    },

    // Is the tile at (tc,tr) a solid fortification for this mover? Open gates let everyone through.
    wallBlocksTile(ent, tc, tr) {
        if (!this.wallTiles || this.wallTiles.size === 0) return false;
        const w = this.wallTiles.get(tr * MAP_COLS + tc);
        if (!w) return false;
        if (w.type === 'gate' && w.isOpen) return false;
        return true;
    },

    // 4-bit neighbour mask for drawing (N=1, E=2, S=4, W=8); cached per wall until the fortification set changes
    wallMask(w) {
        if (w._maskV === this.wallVersion && w._mask !== undefined) return w._mask;
        const vis = this.wallVis;
        const c = Math.floor(w.x / TILE_SIZE), r = Math.floor(w.y / TILE_SIZE);
        let m = 0;
        if (vis && vis.size) {
            if (vis.has((r - 1) * MAP_COLS + c)) m |= 1;
            if (vis.has(r * MAP_COLS + c + 1)) m |= 2;
            if (vis.has((r + 1) * MAP_COLS + c)) m |= 4;
            if (vis.has(r * MAP_COLS + c - 1)) m |= 8;
        }
        w._mask = m; w._maskV = this.wallVersion;
        return m;
    },

    // 'h' or 'v': the way a section runs (from its neighbours, else from how it was placed)
    wallOrientation(w) {
        const m = this.wallMask(w);
        if (m === 1 || m === 4 || m === 5) return 'v';
        if (m === 2 || m === 8 || m === 10) return 'h';
        if (m === 0) return w.orient || ((w.rotation % 2) ? 'v' : 'h');
        return 'x'; // corner / junction
    },

    isMountableWall(e) {
        return !!e && e.category === 'building' && e.type === 'wall' && e.faction === 'player' && !e.underConstruction && !e.mountedTurret && !e._removed;
    },

    validateWallOccupants(w) {
        if (!w.occupants) w.occupants = [];
        let k = 0;
        for (const id of w.occupants) {
            const u = this.getEntityById(id);
            if (u && u.onWall === w.id) w.occupants[k++] = id;
        }
        w.occupants.length = k;
        return w.occupants.length;
    },

    wallFreeSlots(w, forUnit) {
        const n = this.validateWallOccupants(w);
        // units already walking to this wall also claim a slot
        let heading = 0;
        for (const e of this.entities) if (e.state === 'mount' && e.targetId === w.id && e !== forUnit && e.onWall !== w.id) heading++;
        return Math.max(0, WALL_SLOTS - n - heading);
    },

    // The two standing positions on a section sit on the walkway, spaced along the run (or on the pillar block)
    wallSlotPos(w, slot) {
        const o = this.wallOrientation(w);
        const k = slot === 0 ? -1 : 1;
        if (o === 'v') return { x: w.x, y: w.y + k * 7 };
        if (o === 'h') return { x: w.x + k * 7, y: w.y };
        return { x: w.x + k * 4, y: w.y + k * 4 };
    },

    // Keep a mounted soldier exactly on its walkway position (sections can change shape when neighbours are added)
    snapToWallSlot(u) {
        const w = this.getEntityById(u.onWall);
        if (!w || w._removed || w.type !== 'wall') { u.onWall = null; u.mountSlot = null; return false; }
        const p = this.wallSlotPos(w, u.mountSlot || 0);
        u.x = p.x; u.y = p.y;
        u.vx = 0; u.vy = 0; u._fs = 0;
        return true;
    },

    // Close enough to the barrier to grab the ladder: touching it from any side
    canClimbFrom(u, w) {
        return Math.abs(u.x - w.x) <= 16 + u.radius + 8 && Math.abs(u.y - w.y) <= 16 + u.radius + 8;
    },

    // Ground tiles around a wall from which a soldier can climb on (the ladder faces) — nearest to `from` first
    wallAccessPoints(w, from) {
        const c = Math.floor(w.x / TILE_SIZE), r = Math.floor(w.y / TILE_SIZE);
        const pts = [];
        for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
            const cc = c + dc, rr = r + dr;
            if (cc < 0 || rr < 0 || cc >= MAP_COLS || rr >= MAP_ROWS) continue;
            if (!this.isTileOpen(cc, rr)) continue;
            if (this.wallTiles && this.wallTiles.has(rr * MAP_COLS + cc)) continue;
            if (!this.navOpenAt(cc * TILE_SIZE + 16, rr * TILE_SIZE + 16)) continue;   // not inside another structure
            pts.push({ x: cc * TILE_SIZE + 16, y: rr * TILE_SIZE + 16 });
        }
        if (from) pts.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
        return pts;
    },

    // Spread a squad over the clicked wall and the sections connected to it; returns [{unit, wallId}]
    allocateWallSlots(units, wall) {
        const out = [];
        const seen = new Set([wall.id]);
        const queue = [wall];
        let ui = 0;
        while (queue.length && ui < units.length) {
            const w = queue.shift();
            let free = this.wallFreeSlots(w, null);
            while (free > 0 && ui < units.length) { out.push({ unit: units[ui++], wallId: w.id }); free--; }
            // connected neighbours
            const c = Math.floor(w.x / TILE_SIZE), r = Math.floor(w.y / TILE_SIZE);
            for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
                const n = this.wallTiles && this.wallTiles.get((r + dr) * MAP_COLS + c + dc);
                if (n && !seen.has(n.id) && this.isMountableWall(n)) { seen.add(n.id); queue.push(n); }
            }
            if (seen.size > 60) break;
        }
        return out;
    },

    // Order side: walk to an access tile, then climb (state 'mount'). Returns true while busy.
    updateMountOrder(u, dt) {
        const w = this.getEntityById(u.targetId);
        if (!this.isMountableWall(w) || this.wallFreeSlots(w, u) <= 0) { u.state = 'idle'; u.targetId = null; return false; }
        if (this.canClimbFrom(u, w)) { this.startClimb(u, w); return true; }
        const pts = this.wallAccessPoints(w, u);
        if (pts.length === 0) { u.state = 'idle'; u.targetId = null; this.showRadio(`⚠ ${u.name.toUpperCase()}: NO WAY UP ONTO THAT WALL (NO OPEN GROUND BESIDE IT).`); return false; }
        const a = pts[0];
        // stuck short of the access tile for a while (crowd in the way): still fine if we are touching the wall
        u._mountT = (u._mountT || 0) + dt;
        if (u._mountT > 6 && Math.hypot(w.x - u.x, w.y - u.y) < 60) { this.startClimb(u, w); return true; }
        this.moveEntityToward(u, a.x, a.y, dt);
        return true;
    },

    startClimb(u, w) {
        this.validateWallOccupants(w);
        let slot = 0;
        const taken = new Set(w.occupants.map(id => { const o = this.getEntityById(id); return o ? o.mountSlot : -1; }));
        while (taken.has(slot) && slot < WALL_SLOTS) slot++;
        if (slot >= WALL_SLOTS) { u.state = 'idle'; u.targetId = null; return false; }
        w.occupants.push(u.id);
        u.onWall = w.id;
        u.mountSlot = slot;
        u._mountT = 0;
        u.climbT = CLIMB_TIME;
        u.climbTotal = CLIMB_TIME;
        u.climbFrom = { x: u.x, y: u.y };
        u.climbTo = this.wallSlotPos(w, slot);
        u.angle = Math.atan2(u.climbTo.y - u.y, u.climbTo.x - u.x);
        u.state = 'idle'; u.targetId = null; u.targetPos = null;
        u.vx = 0; u.vy = 0; u._fs = 0;
        if (u.nav) u.nav.path = null;
        if (this.isWorldPointVisible(u.x, u.y)) sfx.playRadioAck('select');
        return true;
    },

    // Climbing up or down: the unit is carried between its two points (returns true while in transit)
    updateClimb(u, dt) {
        if (!(u.climbT > 0)) return false;
        u.climbT = Math.max(0, u.climbT - dt);
        const total = u.climbTotal || CLIMB_TIME;
        const k = 1 - u.climbT / total;
        if (u.climbFrom && u.climbTo) {
            u.x = u.climbFrom.x + (u.climbTo.x - u.climbFrom.x) * k;
            u.y = u.climbFrom.y + (u.climbTo.y - u.climbFrom.y) * k;
        }
        if (u.climbT === 0) { if (u.climbTo) { u.x = u.climbTo.x; u.y = u.climbTo.y; } u.climbFrom = null; u.climbTo = null; u.climbTotal = 0; return false; }
        return true;
    },

    // Step down from a wall onto the access tile nearest the place we are heading for
    dismountFromWall(u, toward) {
        const w = this.getEntityById(u.onWall);
        if (w && w.occupants) { const i = w.occupants.indexOf(u.id); if (i !== -1) w.occupants.splice(i, 1); }
        let pts = w ? this.wallAccessPoints(w, toward || u) : [];
        let dest = pts[0];
        if (!dest) {
            const c = Math.floor(u.x / TILE_SIZE), r = Math.floor(u.y / TILE_SIZE);
            const i = this.navNearestPassable(c, r, u, false, 3);
            dest = i >= 0 ? { x: (i % MAP_COLS) * TILE_SIZE + 16, y: Math.floor(i / MAP_COLS) * TILE_SIZE + 16 } : { x: u.x, y: u.y + 24 };
        }
        u.onWall = null; u.mountSlot = null;
        u.climbFrom = { x: u.x, y: u.y };
        u.climbTo = dest;
        u.climbTotal = CLIMB_TIME * 0.75;
        u.climbT = u.climbTotal;
    },

    // A wall section fell: anyone on it drops to the ground, a mounted turret collapses
    onWallDestroyed(w) {
        if (w.occupants && w.occupants.length) {
            const taken = [];
            for (const id of w.occupants.slice()) {
                const u = this.getEntityById(id);
                if (!u || u.onWall !== w.id) continue;
                u.onWall = null; u.mountSlot = null; u.climbT = 0; u.climbFrom = null; u.climbTo = null;
                const spot = this.findEjectSpot(w, taken, taken.length);
                taken.push(spot);
                u.x = spot.x; u.y = spot.y;
                u.hp = Math.max(1, u.hp - Math.round(u.maxHp * 0.1));
                this.spawnImpactParticles(u.x, u.y, '#8b949e', 4);
            }
            this.showRadio(`⚠ WALL SECTION DESTROYED — ${w.occupants.length} SOLDIER(S) FELL TO THE GROUND!`);
            w.occupants.length = 0;
        }
        if (w.mountedTurret) {
            const t = this.getEntityById(w.mountedTurret);
            w.mountedTurret = null;
            if (t && !t._removed) {
                this.showRadio('💥 WALL-MOUNTED TURRET COLLAPSED WITH ITS WALL!');
                this.killEntity(t, 'collapse');
            }
        }
        this._navCheckT = 0;
    },

    // A finished wall section under the cursor that can take a turret
    findMountableWallAt(wx, wy) {
        let best = null, bd = 18;
        this.forEachInRadius(wx, wy, 24 + MAX_ENTITY_RADIUS, (e) => {
            if (!this.isMountableWall(e)) return;
            if (this.validateWallOccupants(e) > 0) return;
            const d = Math.hypot(e.x - wx, e.y - wy);
            if (d < bd) { bd = d; best = e; }
        });
        return best;
    },

    // Drag path for walls / gates: straight along the dominant axis, with an L-bend when the drag clearly turned
    dragBuildPath(start, endX, endY) {
        const dx = endX - start.x, dy = endY - start.y;
        const nx = Math.round(Math.abs(dx) / TILE_SIZE), ny = Math.round(Math.abs(dy) / TILE_SIZE);
        const sx = dx >= 0 ? TILE_SIZE : -TILE_SIZE, sy = dy >= 0 ? TILE_SIZE : -TILE_SIZE;
        const horizFirst = nx >= ny;
        const major = Math.min(24, horizFirst ? nx : ny);
        const minor = (horizFirst ? ny : nx) >= 2 ? Math.min(24 - major, horizFirst ? ny : nx) : 0;
        const tiles = [];
        let x = start.x, y = start.y;
        tiles.push({ x, y, orient: horizFirst ? 'h' : 'v' });
        for (let i = 0; i < major; i++) {
            if (horizFirst) x += sx; else y += sy;
            tiles.push({ x, y, orient: horizFirst ? 'h' : 'v' });
        }
        if (minor > 0) tiles[tiles.length - 1].orient = 'x';
        for (let i = 0; i < minor; i++) {
            if (horizFirst) y += sy; else x += sx;
            tiles.push({ x, y, orient: horizFirst ? 'v' : 'h' });
        }
        return tiles;
    }
});
