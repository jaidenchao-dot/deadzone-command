'use strict';
// Spatial grid queries and fog of war / enemy intel memory
defineGameMethods({
    // `real` = ignore the Fog of War cheat (used for what the player has genuinely seen: intel memory)
    isWorldPointVisible(x, y, real = false) {
        const tc = Math.floor(x / TILE_SIZE);
        const tr = Math.floor(y / TILE_SIZE);
        const row = this.fog[tr];
        if (!real && this.cheats && this.cheats.noFog) return !!(row && row[tc] !== undefined);   // V11.2: every generated tile
        return !!(row && row[tc] === 2);
    },

    // V11.2: Fog of War cheat active — rendering & UI show everything that exists in the generated world
    fogRevealed() { return !!(this.cheats && this.cheats.noFog); },

    // ========================================================================
    // UPDATE 4: SPATIAL GRID (performance for the 10x infestation)
    // ========================================================================
    buildSpatialGrid() {
        const cols = GRID_COLS, rows = GRID_ROWS;
        if (this.gridCells && this.gridCells.length !== cols * rows) { this.gridCells = null; this._usedCells = null; } // world size changed
        if (!this.gridCells || !this._gridNZ || this._gridNZ.length !== cols * rows) {
            this._usedCells = null;
            this.gridCells = [];
            for (let i = 0; i < cols * rows; i++) this.gridCells.push([]);
            // Optimization pass: a second grid of everything that is NOT of the infected's faction — an infected's target
            // scan (findZombieTarget) walks only these instead of its whole horde (same candidates, same order)
            this._gridNZ = [];
            for (let i = 0; i < cols * rows; i++) this._gridNZ.push([]);
            this._usedNZ = [];
            this.entityById = new Map();
        }
        // Update 7: only clear the cells used last frame
        if (this._usedCells) { for (const ci of this._usedCells) this.gridCells[ci].length = 0; this._usedCells.length = 0; }
        else for (let i = 0; i < this.gridCells.length; i++) this.gridCells[i].length = 0;
        const nz = this._gridNZ, usedNZ = this._usedNZ;
        for (const ci of usedNZ) nz[ci].length = 0;
        usedNZ.length = 0;
        const used = this._usedCells || (this._usedCells = []);
        this.entityById.clear();
        let zc = 0;
        for (const e of this.entities) {
            this.entityById.set(e.id, e);
            if (e.category === 'zombie') zc++;
            const cx = Math.max(0, Math.min(cols - 1, Math.floor(e.x / GRID_CELL)));
            const cy = Math.max(0, Math.min(rows - 1, Math.floor(e.y / GRID_CELL)));
            const ci = cy * cols + cx;
            const cell = this.gridCells[ci];
            if (cell.length === 0) used.push(ci);
            cell.push(e);
            if (e.faction !== 'zombie') { const c2 = nz[ci]; if (c2.length === 0) usedNZ.push(ci); c2.push(e); }
        }
        this.zombieCount = zc;
        this.gridBuilt = true;
        this.frameStamp = (this.frameStamp || 0) + 1;
    },

    // Visit every live entity whose grid cell overlaps the circle (callers still do exact distance checks)
    forEachInRadius(x, y, r, fn) {
        if (!this.gridBuilt) {
            for (const e of this.entities) fn(e);
            return;
        }
        const c0 = Math.max(0, Math.floor((x - r) / GRID_CELL)), c1 = Math.min(GRID_COLS - 1, Math.floor((x + r) / GRID_CELL));
        const r0 = Math.max(0, Math.floor((y - r) / GRID_CELL)), r1 = Math.min(GRID_ROWS - 1, Math.floor((y + r) / GRID_CELL));
        for (let cy = r0; cy <= r1; cy++) {
            for (let cx = c0; cx <= c1; cx++) {
                const cell = this.gridCells[cy * GRID_COLS + cx];
                for (let i = 0; i < cell.length; i++) {
                    const e = cell[i];
                    if (!e._removed) fn(e);
                }
            }
        }
    },

    // Optimization pass: forEachInRadius over the entities that are NOT of the infected's faction only (same visiting
    // order as forEachInRadius minus the infected — for scans that reject their own side anyway)
    forEachNonZombieInRadius(x, y, r, fn) {
        if (!this.gridBuilt || !this._gridNZ) { this.forEachInRadius(x, y, r, (e) => { if (e.faction !== 'zombie') fn(e); }); return; }
        const c0 = Math.max(0, Math.floor((x - r) / GRID_CELL)), c1 = Math.min(GRID_COLS - 1, Math.floor((x + r) / GRID_CELL));
        const r0 = Math.max(0, Math.floor((y - r) / GRID_CELL)), r1 = Math.min(GRID_ROWS - 1, Math.floor((y + r) / GRID_CELL));
        const grid = this._gridNZ;
        for (let cy = r0; cy <= r1; cy++) {
            for (let cx = c0; cx <= c1; cx++) {
                const cell = grid[cy * GRID_COLS + cx];
                for (let i = 0; i < cell.length; i++) {
                    const e = cell[i];
                    if (!e._removed) fn(e);
                }
            }
        }
    },

    // Optimization pass: every entity that is NOT of the infected's faction, in `entities` order (~1/8 of the list in a
    // big outbreak). Cached for the frame and rebuilt whenever the array changed (length or last element), so it is
    // always exactly entities.filter(e => e.faction !== 'zombie') — for the per-frame scans that look at player /
    // military / survivor entities only.
    nonZombieEntities() {
        const E = this.entities, n = E.length, last = n ? E[n - 1] : null;
        const c = this._nzList;
        if (c && c.frame === this.frameStamp && c.len === n && c.last === last && c.src === E) return c.list;
        const list = [];
        for (let i = 0; i < n; i++) { const e = E[i]; if (e.faction !== 'zombie') list.push(e); }
        this._nzList = { frame: this.frameStamp, len: n, last, src: E, list };
        return list;
    },

    getHqOrAnyPlayer() {
        if (!this._hqCache || this._hqCache._removed || this._hqCacheFrame !== this.frameStamp) {
            this._hqCache = this.entities.find(e => e.faction === 'player' && e.type === 'hq') ||
                            this.entities.find(e => e.faction === 'player') || null;
            this._hqCacheFrame = this.frameStamp;
        }
        return this._hqCache;
    },

    // Optimization pass: entities.find(x => x.id === id) through the frame's id map (falls back to the scan for anything
    // created, removed or re-added since the grid was built — same result as the scan)
    entityInList(id) {
        const m = this.entityById, e = m ? m.get(id) : undefined;
        if (e && !e._removed) return e;
        return this.entities.find(x => x.id === id);
    },

    getEntityById(id) {
        if (id === null || id === undefined) return null;
        const e = this.entityById ? this.entityById.get(id) : null;
        if (e) return e._removed ? null : e;
        // Created after this frame's grid rebuild (rare): fall back to a scan
        const f = this.entities.find(x => x.id === id);
        return f || null;
    },

    updateFogOfWar() {
        // Optimization pass: demote only the cells that are visible (indexOf skips the rest natively) and reveal each
        // viewer's circle as one span per row — the same tiles as the old per-tile Math.hypot test (tile centre within
        // the sight radius; the span ends are re-checked with the exact distance so rounding never adds or drops a tile)
        const fog = this.fog;
        for (let r = 0; r < MAP_ROWS; r++) {
            const row = fog[r];
            if (!row) continue;
            let i = row.indexOf(2);
            while (i >= 0) { row[i] = 1; i = row.indexOf(2, i + 1); }
        }

        const T = TILE_SIZE, lastC = MAP_COLS - 1;
        for (const ent of this.entities) {
            if (ent.faction !== 'player' || !ent.vision) continue;
            const vis = this.entityVision(ent);   // Update 10
            if (!(vis > 0)) continue;             // V13: a Bomber at maximum altitude reveals nothing
            const ex = ent.x, ey = ent.y;
            const c0 = Math.floor(ex / T);
            const r0 = Math.floor(ey / T);
            const tileRad = Math.ceil(vis / T);
            const cLo = Math.max(0, c0 - tileRad), cHi = Math.min(lastC, c0 + tileRad);
            const rHi = Math.min(MAP_ROWS - 1, r0 + tileRad);
            for (let r = Math.max(0, r0 - tileRad); r <= rHi; r++) {
                const dy = (r + 0.5) * T - ey;
                if (Math.abs(dy) > vis) continue;
                const half = Math.sqrt(Math.max(0, vis * vis - dy * dy));
                let a = Math.max(cLo, Math.ceil((ex - half) / T - 0.5) - 1);
                let b = Math.min(cHi, Math.floor((ex + half) / T - 0.5) + 1);
                while (a <= b && Math.hypot((a + 0.5) * T - ex, dy) > vis) a++;
                while (b >= a && Math.hypot((b + 0.5) * T - ex, dy) > vis) b--;
                if (a > b) continue;
                const row = fog[r];
                for (let c = a; c <= b; c++) row[c] = 2;
            }
        }
        this.refreshEnemyIntel();
    },

    // Update 10: sight range actually granted — an unfinished structure (e.g. a Watchtower blueprint) only sees its
    // immediate surroundings; infantry standing on a wall see further
    entityVision(ent) { const v = this.entityVisionBase(ent), m = this.fogRangeMult(ent); return m === 1 ? v : v * m; },   // Random events: Foggy Weather cuts the player's sight
    entityVisionBase(ent) {
        if (ent.category === 'building' && ent.underConstruction) return Math.min(ent.vision, 120);
        if (ent.onWall) return ent.vision * WALL_VISION_BONUS;
        if (ent.roof) return ent.vision * ROOF.visionBonus;   // V14 (world update): rooftop overwatch
        if (ent.type === 'bomber' && ent.category === 'vehicle' && ent.isAir) return this.bomberVision(ent);   // V13: altitude (16,000 m keeps ~1 tile)
        return ent.vision;
    },

    // ========================================================================
    // UPDATE 3: FOG-OF-WAR INFORMATION SYSTEM
    // ========================================================================
    // Static things remembered under grey fog: buildings, shelters, crates and parked abandoned vehicles
    isMemoryEntity(e) {
        return FOG_MEMORY_CATEGORIES.has(e.category) || (e.abandoned === true && e.faction === 'neutral');
    },

    isEntityVisible(ent, real = false) {
        if (!ent) return false;
        if (ent.faction === 'player') return true;
        if (this.isWorldPointVisible(ent.x, ent.y, real)) return true;
        const r = ent.radius || 0;
        if (r > 20) {
            const o = r * 0.6;
            return this.isWorldPointVisible(ent.x + o, ent.y, real) || this.isWorldPointVisible(ent.x - o, ent.y, real) ||
                   this.isWorldPointVisible(ent.x, ent.y + o, real) || this.isWorldPointVisible(ent.x, ent.y - o, real);
        }
        return false;
    },

    // Records what the player has actually SEEN. Structures keep their last-sighted state in grey fog;
    // memories of structures that no longer exist are cleared only when the spot is seen again.
    refreshEnemyIntel() {
        const liveIds = new Set();
        for (const e of this.entities) {
            if (!this.isMemoryEntity(e)) continue;
            liveIds.add(e.id);
            if (e.faction === 'player') continue;   // Optimization pass: the player's own structures were snapshotted here every frame and deleted again below
            if (this.isEntityVisible(e, true)) {   // V11.2: memory records only what was genuinely seen (never the cheat view)
                const snap = Object.assign({}, e);
                snap.isGhost = true;
                snap.muzzleFlash = 0;
                snap.recoilAt = null;   // Update 10.1: no recoil animation on a remembered ghost
                this.knownStructures.set(e.id, snap);
            }
        }
        for (const [id, snap] of this.knownStructures) {
            if (!liveIds.has(id) && this.isEntityVisible(snap, true)) this.knownStructures.delete(id);
        }
        // Commandeered vehicles are live player units now — drop their old memory
        if (this.knownStructures.size) for (const e of this.nonZombieEntities()) {
            if (e.faction === 'player' && this.knownStructures.has(e.id)) this.knownStructures.delete(e.id);
        }
        // Bandit camp status is only updated when the stronghold's site is in view
        for (const camp of this.mercCamps) {
            if (camp.knownAlive === undefined) camp.knownAlive = true;
            if (this.isWorldPointVisible(camp.x, camp.y, true)) camp.knownAlive = camp.alive;
        }
        // Blood, craters and acid stains appear only once the spot is seen
        for (const d of this.decals) {
            if (!d.revealed && this.isWorldPointVisible(d.x, d.y, true)) d.revealed = true;
        }
        // Non-player selections are dropped as soon as they leave live vision
        let dropped = false;
        for (const id of [...this.selectedIds]) {
            const e = this.entityInList(id);
            if (e && e.faction !== 'player' && e.category !== 'depot' && !this.isEntityVisible(e)) {
                this.selectedIds.delete(id);
                dropped = true;
            }
        }
        if (dropped) this.updateSelectionUI();
    }
});
