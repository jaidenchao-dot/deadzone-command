'use strict';
// V13: CITY BUILDINGS — DETAILED ART & LOCALISED STRUCTURAL DESTRUCTION
// ---------------------------------------------------------------------------------------------------------------
// Applies ONLY to the city's own buildings (this.cityStructures: skyscrapers, offices, brownstones, warehouses).
// Player structures, the HQ, walls, gates, turrets, hives and bandit forts keep their existing destruction rules.
//
// • Sections: every footprint tile of a city building is one structural section with its own HP
//   (STRUCT_KIND[kind].hp). b.cells = array of remaining HP (null = never damaged). Damage states per section:
//   intact (> 80%) · lightly damaged (> 50%) · heavily damaged (> 0) · destroyed (0). The building as a whole reads
//   intact / lightly damaged / heavily damaged / partially destroyed / structurally collapsed (structStateOf).
// • Explosions: damageCityStructuresAt(x, y, R, dmg) is called from the real impact point of every heavy explosive
//   (shells, rockets, Hellfires, bombs, artillery, cruise missile) with the weapon's own damage & blast radius —
//   weapon stats are never changed. Each section within reach takes damage once per blast:
//   dmg × STRUCT_DESTRUCTION.dmgMult × falloff² (falloff = the V10.1 blastFalloff), so small blasts chip one corner
//   and big ones take out several sections.
// • Support: a section with no standing neighbour, or a heavily damaged one that lost two neighbours, collapses after a
//   short delay; once 70% of a building is gone the rest of the shell comes down in a staggered collapse. Each
//   section collapses at most once (pending set + HP check).
// • Collision & navigation: a destroyed section's tile is opened in blockedGrid and patched in the nav grid locally
//   (the tile + its 3x3 vehicle-clearance neighbourhood — never a full rebuild). Standing sections stay solid.
//   The rubble left behind is visual only and does not block.
// • Persistence: this.structDamage = { "c,r": [hp per section] } — plain arrays saved with the game state; the map
//   itself is regenerated from its layout / seed and the damage re-applied (standard map on load, Infinite Map Mode
//   whenever a chunk loads), so destroyed sections never reappear and nothing is duplicated.
// • Art: every building is painted once into a cached canvas (facades per kind with windows / brick / curtain wall /
//   corrugated metal, roofs with HVAC, water towers, skylights, helipads, weathering) and repainted only when its
//   damage changes: rubble piles in destroyed sections, exposed floor slabs where a neighbour is gone, jagged broken
//   roof edges with rebar, cracks / scorch / holes on damaged roofs. A small LRU keeps memory bounded.

const STRUCT_KIND = {
    skyscraper: { hp: 900, mat: 'glass' },
    office:     { hp: 700, mat: 'concrete' },
    brownstone: { hp: 520, mat: 'brick' },
    warehouse:  { hp: 600, mat: 'metal' }
};
const STRUCT_DESTRUCTION = {
    dmgMult: 1.6,          // structural effect per point of weapon damage (before falloff²)
    minCellDmg: 4,         // smaller nibbles are ignored
    light: 0.8, heavy: 0.5,
    collapseFrac: 0.7,     // share of destroyed sections after which the remaining shell collapses
    collapseDelay: 0.35,   // + up to 0.8 s random
    smolder: 28,           // seconds a freshly broken building keeps smoking
    cacheMax: 110,         // cached building canvases (LRU)
    buildsPerFrame: 5      // cache paints per frame (the rest draw the simple way until their turn)
};

defineGameMethods({
    // ------------------------------------------------------------------ lookup --------------------------------
    structKey(b) { return b._key || (b._key = b.c + ',' + b.r); },
    structCellHp(b) { return (STRUCT_KIND[b.kind] || STRUCT_KIND.office).hp; },

    // tile index -> structure (rebuilt only when the structure list changes: generation, chunk load / unload)
    structIndex() {
        const list = this.cityStructures;
        if (this._sIdx && this._sIdxList === list && this._sIdxLen === list.length && this._sIdxCols === MAP_COLS) return this._sIdx;
        const m = new Map();
        for (const b of list) for (let rr = 0; rr < b.h; rr++) for (let cc = 0; cc < b.w; cc++) m.set((b.r + rr) * MAP_COLS + b.c + cc, b);
        this._sIdx = m; this._sIdxList = list; this._sIdxLen = list.length; this._sIdxCols = MAP_COLS;
        return m;
    },

    cityStructAtTile(c, r) { return this.structIndex().get(r * MAP_COLS + c) || null; },

    // V13: what an explosion at (x, y) hits — a city building's material, a player / bandit structure (metal), or the
    // ground (soil / asphalt / concrete / water). One tile lookup + one small radius query; visual use only.
    surfaceMaterialAt(x, y) {
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        if (this.cityStructures && this.cityStructures.length) {
            const b = this.cityStructAtTile(c, r);
            if (b) { const cell = b.cells ? b.cells[(r - b.r) * b.w + (c - b.c)] : 1; return cell > 0 ? (STRUCT_KIND[b.kind] || STRUCT_KIND.office).mat : 'concrete'; }
        }
        let structHit = false;
        if (this.gridBuilt) this.forEachInRadius(x, y, MAX_ENTITY_RADIUS, (e) => { if (!structHit && (e.category === 'building' || e.category === 'mercstruct' || e.category === 'fort') && Math.hypot(e.x - x, e.y - y) <= (e.radius || 16)) structHit = true; });
        if (structHit) return 'metal';
        const t = this.terrain && this.terrain[r] ? this.terrain[r][c] : null;
        if (t === 'water') return 'water';
        if (t === 'park' || t === 'mainland') return 'soil';
        if (t === 'road' || t === 'bridge') return 'asphalt';
        return 'concrete';
    },

    cellStateOf(b, i) {
        if (!b.cells) return 0;
        const f = b.cells[i] / this.structCellHp(b);
        return f <= 0 ? 3 : (f <= STRUCT_DESTRUCTION.heavy ? 2 : (f <= STRUCT_DESTRUCTION.light ? 1 : 0));
    },

    // 'intact' | 'light' | 'heavy' | 'partial' | 'collapsed'
    structStateOf(b) {
        if (!b.cells) return 'intact';
        let worst = 0, dead = 0;
        for (let i = 0; i < b.cells.length; i++) { const s = this.cellStateOf(b, i); if (s === 3) dead++; else worst = Math.max(worst, s); }
        if (dead === b.cells.length) return 'collapsed';
        if (dead > 0) return 'partial';
        return worst === 2 ? 'heavy' : (worst === 1 ? 'light' : 'intact');
    },

    // the damage record of a building (created on first damage, registered for saving)
    structCells(b) {
        if (b.cells) return b.cells;
        const max = this.structCellHp(b);
        b.cells = new Array(b.w * b.h).fill(max);
        (this.structDamage || (this.structDamage = {}))[this.structKey(b)] = b.cells;
        return b.cells;
    },

    // ------------------------------------------------------------------ damage --------------------------------
    // Called with the ACTUAL impact point and the weapon's own damage / blast radius. Returns sections damaged.
    damageCityStructuresAt(x, y, R, dmg) {
        if (!(R > 0) || !(dmg > 0) || !this.cityStructures || !this.cityStructures.length) return 0;
        const T = TILE_SIZE, reach = R + 12;
        const c0 = Math.floor((x - reach) / T), c1 = Math.floor((x + reach) / T);
        const r0 = Math.floor((y - reach) / T), r1 = Math.floor((y + reach) / T);
        const idx = this.structIndex();
        const seen = new Set();
        let n = 0;
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
            const b = idx.get(r * MAP_COLS + c);
            if (!b || seen.has(b)) continue;
            seen.add(b);   // every building — and so every section — is processed exactly once per blast
            n += this.blastStructure(b, x, y, R, dmg);
        }
        return n;
    },

    blastStructure(b, x, y, R, dmg) {
        const T = TILE_SIZE, max = this.structCellHp(b), reach = R + 12;
        const cc0 = Math.max(0, Math.floor((x - reach) / T) - b.c), cc1 = Math.min(b.w - 1, Math.floor((x + reach) / T) - b.c);
        const rr0 = Math.max(0, Math.floor((y - reach) / T) - b.r), rr1 = Math.min(b.h - 1, Math.floor((y + reach) / T) - b.r);
        const destroyed = [];
        let n = 0, chipX = 0, chipY = 0, chipN = 0;
        for (let rr = rr0; rr <= rr1; rr++) for (let cc = cc0; cc <= cc1; cc++) {
            const i = rr * b.w + cc;
            if (b.cells && b.cells[i] <= 0) continue;   // destroyed sections stay destroyed
            const cx = (b.c + cc + 0.5) * T, cy = (b.r + rr + 0.5) * T;
            const f = this.blastFalloff(Math.hypot(cx - x, cy - y), reach);
            if (f <= 0) continue;
            const amt = dmg * STRUCT_DESTRUCTION.dmgMult * f * f;
            if (amt < STRUCT_DESTRUCTION.minCellDmg) continue;
            const cells = this.structCells(b);
            const before = this.cellStateOf(b, i);
            cells[i] = Math.max(0, Math.round((cells[i] - amt) * 10) / 10);
            n++;
            if (cells[i] <= 0) destroyed.push(i);
            else if (this.cellStateOf(b, i) !== before) { chipX += cx; chipY += cy; chipN++; }
        }
        if (!n) return 0;
        b._ver = (b._ver || 0) + 1;
        // a section that cracked further sheds a few fragments toward the blast
        if (chipN && this.isWorldPointVisible(chipX / chipN, chipY / chipN)) this.spawnStructDebris(b, chipX / chipN, chipY / chipN, x, y, 'chip');
        for (const i of destroyed) this.destroyStructCell(b, i, x, y, false);
        if (destroyed.length) this.checkStructSupport(b);
        else if (b.cells.some(v => v <= 0)) this.checkStructSupport(b);   // a weakened section may no longer stand
        return n;
    },

    // a section is gone: open its tile, patch navigation locally, throw debris & dust from it
    destroyStructCell(b, i, sx, sy, collapse) {
        const cells = this.structCells(b);
        cells[i] = 0;
        b._ver = (b._ver || 0) + 1;
        this.onRoofCellLost(b, i);   // V14 (world update): whoever stood on that section falls; roof access refreshes
        if (b._pend) b._pend.delete(i);
        const tc = b.c + (i % b.w), tr = b.r + Math.floor(i / b.w);
        const row = this.blockedGrid[tr];
        if (row && row[tc] !== undefined && this.terrain[tr] && this.terrain[tr][tc] !== 'water') {
            row[tc] = false;
            this.structNavOpen(tc, tr);
        }
        const cx = (tc + 0.5) * TILE_SIZE, cy = (tr + 0.5) * TILE_SIZE;
        if (!b._smk) { b._smk = true; (this._smolderList || (this._smolderList = [])).push(b); }
        b._smolder = this.elapsedTime + STRUCT_DESTRUCTION.smolder;
        if (this.isWorldPointVisible(cx, cy)) {
            this.spawnStructDebris(b, cx, cy, sx, sy, collapse ? 'collapse' : 'blast');
            if (collapse && (this._collapseSfxT || 0) < this.elapsedTime) { this._collapseSfxT = this.elapsedTime + 0.6; sfx.at(cx, cy).playExplosion(0.45, 'building'); }
        }
    },

    // simplified structural support (never a full structural simulation)
    checkStructSupport(b) {
        const cells = b.cells;
        if (!cells) return;
        const W = b.w, H = b.h, N = W * H;
        let dead = 0;
        for (let i = 0; i < N; i++) if (cells[i] <= 0) dead++;
        if (dead === 0 || dead === N) return;
        const q = this._collapseQ || (this._collapseQ = []);
        const pend = b._pend || (b._pend = new Set());
        const queue = (i, extra) => {
            if (pend.has(i) || cells[i] <= 0) return;
            pend.add(i);
            q.push({ b, i, t: this.elapsedTime + STRUCT_DESTRUCTION.collapseDelay + Math.random() * 0.8 + extra });
        };
        if (dead / N >= STRUCT_DESTRUCTION.collapseFrac) {
            // the remaining shell cannot stand on its own: it comes down in a staggered collapse
            for (let i = 0; i < N; i++) if (cells[i] > 0) queue(i, Math.random() * 1.2);
            return;
        }
        const max = this.structCellHp(b);
        for (let i = 0; i < N; i++) {
            if (cells[i] <= 0) continue;
            const cc = i % W, rr = Math.floor(i / W);
            let alive = 0, gone = 0;
            const nb = [[cc - 1, rr], [cc + 1, rr], [cc, rr - 1], [cc, rr + 1]];
            for (const [x, y] of nb) {
                if (x < 0 || y < 0 || x >= W || y >= H) continue;
                if (cells[y * W + x] > 0) alive++; else gone++;
            }
            if (alive === 0) queue(i, 0);                                                    // free-standing pillar
            else if (cells[i] / max <= STRUCT_DESTRUCTION.heavy && gone >= 2) queue(i, 0.2);  // cracked and lost two supports
        }
    },

    // per frame: pending collapses, smouldering ruins (cheap when nothing is happening)
    updateCityDestruction(dt) {
        const q = this._collapseQ;
        if (q && q.length) {
            const now = this.elapsedTime, touched = new Set();
            for (let k = q.length - 1; k >= 0; k--) {
                const e = q[k];
                if (e.t > now) continue;
                q.splice(k, 1);
                if (e.b._pend) e.b._pend.delete(e.i);
                if (!e.b.cells || e.b.cells[e.i] <= 0) continue;   // already gone — never a second collapse event
                this.destroyStructCell(e.b, e.i, null, null, true);
                touched.add(e.b);
            }
            for (const b of touched) this.checkStructSupport(b);
        }
        const sm = this._smolderList;
        if (!sm || !sm.length) return;
        this._smolderT = (this._smolderT || 0) - dt;
        if (this._smolderT > 0) return;
        this._smolderT = 0.32;
        const budget = this.fxBudget();
        for (let k = sm.length - 1; k >= 0; k--) {
            const b = sm[k];
            if (this.elapsedTime > b._smolder || !b.cells) { b._smk = false; sm.splice(k, 1); continue; }
            if (budget < 0.4 || Math.random() < 0.35) continue;
            const i = Math.floor(Math.random() * b.cells.length);
            const st = this.cellStateOf(b, i);
            if (st < 2) continue;
            const cx = (b.c + (i % b.w) + 0.3 + Math.random() * 0.4) * TILE_SIZE, cy = (b.r + Math.floor(i / b.w) + 0.3 + Math.random() * 0.4) * TILE_SIZE;
            if (!this.isWorldPointVisible(cx, cy) || !this.fxNearView(cx, cy, 80)) continue;
            const life = 2 + Math.random() * 1.5;
            this.addParticle({ x: cx, y: cy - (st === 3 ? 0 : 10), vx: FX.WIND + (Math.random() - 0.5) * 6, vy: -14 - Math.random() * 10, smoke: true, pal: Math.random() < 0.5 ? 'smoke' : 'smokeGrey', alpha: 0.45,
                v: Math.floor(Math.random() * 4), radius: 5 + Math.random() * 5, expandRate: 9, life, maxLife: life });
            if (st === 3 && Math.random() < 0.3) this.addParticle({ x: cx, y: cy, vx: 0, vy: -8, fire: true, v: Math.floor(Math.random() * 3), drag: 1, radius: 2 + Math.random() * 2, grow: 4, life: 0.4, maxLife: 0.4 });
        }
    },

    // material debris & dust from a section. kind: 'chip' (cracked further) | 'blast' (blown out) | 'collapse'
    spawnStructDebris(b, cx, cy, sx, sy, kind) {
        if (!this.fxNearView(cx, cy, 120)) return;
        const budget = this.fxBudget();
        if (budget <= 0) return;
        const mat = FX.MATERIALS[(STRUCT_KIND[b.kind] || STRUCT_KIND.office).mat] || FX.MATERIALS.concrete;
        const cols = [b.wallCol, b.roofCol].concat(mat.debris);
        let away = Math.random() * Math.PI * 2;
        if (sx !== null && sx !== undefined) away = Math.atan2(cy - sy, cx - sx);
        const n = Math.round((kind === 'chip' ? 4 : (kind === 'blast' ? 12 : 10)) * budget);
        const height = Math.min(18, Math.floor(b.heightPx * 0.5));
        for (let i = 0; i < n; i++) {
            const a = kind === 'collapse' ? Math.random() * Math.PI * 2 : away + (Math.random() - 0.5) * 1.8;
            const sp = kind === 'collapse' ? 10 + Math.random() * 50 : 50 + Math.random() * (kind === 'chip' ? 90 : 170);
            this.addParticle({ x: cx + (Math.random() - 0.5) * 20, y: cy + (Math.random() - 0.5) * 20, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                z: kind === 'collapse' ? height + Math.random() * 10 : 4 + Math.random() * 8, vz: kind === 'collapse' ? -20 - Math.random() * 40 : 60 + Math.random() * 140, g: true, debris: true,
                size: 2 + Math.random() * (kind === 'chip' ? 2 : 3.5), color: cols[Math.floor(Math.random() * cols.length)], hi: mat.hi, life: 1 + Math.random() * 1, maxLife: 2 });
        }
        if (mat.glints) for (let i = 0; i < Math.round(5 * budget); i++) {
            const a = away + (Math.random() - 0.5) * 2.4, sp = 40 + Math.random() * 120;
            this.addParticle({ x: cx, y: cy - 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, z: 8, vz: 40 + Math.random() * 100, g: true, debris: true, glint: true, size: 1, color: '#c9e8ff', life: 1, maxLife: 1.2 });
        }
        if (mat.sparks > 1.5 && kind !== 'collapse') for (let i = 0; i < Math.round(5 * budget); i++) {
            const a = away + (Math.random() - 0.5) * 2, sp = 100 + Math.random() * 160;
            this.addParticle({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, spark: true, drag: 2.5, color: '#ffd166', life: 0.25, maxLife: 0.3 });
        }
        const nd = Math.round((kind === 'chip' ? 2 : (kind === 'blast' ? 5 : 8)) * budget);
        for (let i = 0; i < nd; i++) {
            const a = Math.random() * Math.PI * 2, sp = kind === 'collapse' ? 30 + Math.random() * 40 : 15 + Math.random() * 30;
            const life = (kind === 'collapse' ? 1.8 : 1.2) + Math.random() * 1.2;
            this.addParticle({ x: cx + (Math.random() - 0.5) * 24, y: cy + (Math.random() - 0.5) * 18, vx: Math.cos(a) * sp + FX.WIND, vy: Math.sin(a) * sp * 0.7 - 6, drag: 1.6, smoke: true, ground: true,
                pal: mat.dust, alpha: 0.55, v: Math.floor(Math.random() * 4), radius: 7 + Math.random() * 7, expandRate: 14, delay: Math.random() * 0.15, life, maxLife: life });
        }
    },

    // ------------------------------------------------------------------ collision & navigation ---------------
    // the structure entities (player buildings, hives, forts…) that still stamp this tile in the nav grid
    structureStampAt(c, r) {
        let v = 0;
        const tx = (c + 0.5) * TILE_SIZE, ty = (r + 0.5) * TILE_SIZE;
        if (!this.gridBuilt) return 0;
        this.forEachInRadius(tx, ty, 80, (e) => {
            if (!NAV_STRUCTURE_CATS.has(e.category)) return;
            this.navStampStructure(e, (cc, rr, val) => { if (cc === c && rr === r) v = val; });
        });
        return v;
    },

    // local nav patch for one opened tile: its own value + vehicle clearance of the 3x3 around it
    structNavOpen(c, r) {
        if (this.infinite) {
            const N = INF_CHUNK;
            const rt = this.chunkRT && this.chunkRT.get(this.chunkKey(Math.floor(c / N), Math.floor(r / N)));
            if (!rt) return;
            const li = (r % N) * N + (c % N);
            rt.base[li] = 0;
            rt.nb[li] = this.structureStampAt(c, r);
            this._navLastK = null;
        } else {
            if (!this.navBlocked) return;
            this.navBlocked[r * MAP_COLS + c] = this.structureStampAt(c, r);
        }
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) this.navRecalcClear(c + dc, r + dr);
        this.navVersion = (this.navVersion || 0) + 1;
    },

    navRecalcClear(c, r) {
        if (c < 0 || r < 0 || c >= MAP_COLS || r >= MAP_ROWS) return;
        let ok = true;
        for (let dr = -1; dr <= 1 && ok; dr++) for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc, rr = r + dr;
            if (cc < 0 || rr < 0 || cc >= MAP_COLS || rr >= MAP_ROWS) { ok = false; break; }
            const v = this.navV(rr * MAP_COLS + cc);
            if (v === 1 || v === 3) { ok = false; break; }
        }
        if (this.infinite) {
            const N = INF_CHUNK;
            const rt = this.chunkRT && this.chunkRT.get(this.chunkKey(Math.floor(c / N), Math.floor(r / N)));
            if (rt) rt.cl[(r % N) * N + (c % N)] = ok ? 1 : 0;
        } else if (this.navClear) this.navClear[r * MAP_COLS + c] = ok ? 1 : 0;
    },

    // ------------------------------------------------------------------ persistence ------------------------
    // a saved record is trusted only if it fits the building (length, numbers, range)
    validStructRecord(b, rec) {
        if (!Array.isArray(rec) || rec.length !== b.w * b.h) return null;
        const max = this.structCellHp(b);
        return rec.map(v => Math.max(0, Math.min(max, Number.isFinite(+v) ? +v : max)));
    },

    // re-applies saved damage to a (re)generated building: its record + opened tiles. Returns destroyed tile list.
    applyStructDamage(b) {
        const map = this.structDamage;
        if (!map) return [];
        const key = this.structKey(b);
        if (!map[key]) return [];
        const rec = this.validStructRecord(b, map[key]);
        if (!rec) { delete map[key]; return []; }
        map[key] = rec;
        b.cells = rec;
        b._ver = (b._ver || 0) + 1;
        const out = [];
        for (let i = 0; i < rec.length; i++) {
            if (rec[i] > 0) continue;
            const tc = b.c + (i % b.w), tr = b.r + Math.floor(i / b.w);
            if (this.blockedGrid[tr] && this.blockedGrid[tr][tc] !== undefined) this.blockedGrid[tr][tc] = false;
            out.push([tc, tr]);
        }
        return out;
    },

    // standard map, after the save state is in place and BEFORE the nav grid is rebuilt from blockedGrid
    restoreStructDamage() {
        if (!this.structDamage || typeof this.structDamage !== 'object' || Array.isArray(this.structDamage)) this.structDamage = {};
        if (this.infinite) return;   // chunks apply their own buildings' damage as they load
        for (const b of this.cityStructures) this.applyStructDamage(b);
        // a record that matches no building of this map (e.g. edited save) is dropped
        const keys = new Set(this.cityStructures.map(b => this.structKey(b)));
        for (const k of Object.keys(this.structDamage)) if (!keys.has(k)) delete this.structDamage[k];
    },

    // Infinite Map Mode: called by loadChunk for its freshly generated buildings (nb / base = the chunk's nav arrays)
    applyChunkStructDamage(rt) {
        if (!this.structDamage) return;
        const N = INF_CHUNK;
        for (const b of rt.structs) {
            for (const [tc, tr] of this.applyStructDamage(b)) {
                const li = (tr - rt.cy * N) * N + (tc - rt.cx * N);
                if (li >= 0 && li < N * N) { rt.nb[li] = 0; rt.base[li] = 0; }
            }
        }
    },

    resetCityDestruction() {
        this.structDamage = {};
        this._collapseQ = []; this._smolderList = [];
        this._sIdx = null; this._sIdxList = null;
        if (this._sCacheList) for (const b of this._sCacheList) { b._cv = null; }
        this._sCacheList = [];
    },

    // standing sections as rects (minimap / Tactical Map draw only what still stands)
    forEachStandingRun(b, fn) {
        if (!b.cells) { fn(b.c, b.r, b.w, b.h); return; }
        for (let rr = 0; rr < b.h; rr++) {
            let start = -1;
            for (let cc = 0; cc <= b.w; cc++) {
                const up = cc < b.w && b.cells[rr * b.w + cc] > 0;
                if (up && start < 0) start = cc;
                if (!up && start >= 0) { fn(b.c + start, b.r + rr, cc - start, 1); start = -1; }
            }
        }
    },

    // ------------------------------------------------------------------ rendering -------------------------
    renderCityStructure(ctx, b, z) {
        const ver = b._ver || 0;
        if (!b._cv || b._cvVer !== ver) {
            if (this._sBuildFrame !== this._rFrame) { this._sBuildFrame = this._rFrame; this._sBuilds = 0; }
            if (this._sBuilds < STRUCT_DESTRUCTION.buildsPerFrame || (b._cv && b._cvVer !== ver)) {
                this._sBuilds++;
                this.buildStructCanvas(b);
            }
        }
        if (b._cv) {
            b._cvUsed = this._rFrame || 0;
            ctx.drawImage(b._cv, b.x - b._cvOx, b.y - b._cvOy);
        } else this.renderCityStructureSimple(ctx, b);
        const roofOff = Math.min(18, Math.floor(b.heightPx * 0.5));
        const rx = b.x - roofOff * 0.35, ry = b.y - roofOff;
        // live details: aviation beacon on a standing skyscraper corner, landmark stencil
        if (b.kind === 'skyscraper' && (!b.cells || b.cells[0] > 0)) {
            ctx.fillStyle = (Math.floor(performance.now() / 600) % 2 === 0) ? '#f85149' : '#5a1e1e';
            ctx.fillRect(rx + 5, ry + 5, 4, 4);
        }
        if (z >= 0.75 && (!b.cells || b.cells[(b.h - 1) * b.w] > 0)) {
            ctx.font = '12px VT323, monospace';
            ctx.fillStyle = 'rgba(230, 237, 243, 0.42)';
            ctx.fillText(b.label, rx + 6, ry + b.pxH - 6);
        }
    },

    // the pre-V13 flat drawing, used for a frame or two while a building's detailed canvas is queued
    renderCityStructureSimple(ctx, b) {
        const roofOff = Math.min(18, Math.floor(b.heightPx * 0.5));
        if (b.cells) {
            this.forEachStandingRun(b, (c, r, w, h) => {
                ctx.fillStyle = b.wallCol; ctx.fillRect(c * TILE_SIZE, r * TILE_SIZE, w * TILE_SIZE, h * TILE_SIZE);
                ctx.fillStyle = b.roofCol; ctx.fillRect(c * TILE_SIZE - roofOff * 0.35, r * TILE_SIZE - roofOff, w * TILE_SIZE, h * TILE_SIZE);
            });
            return;
        }
        ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
        ctx.fillRect(b.x + 8, b.y + 8, b.pxW, b.pxH);
        ctx.fillStyle = b.wallCol;
        ctx.fillRect(b.x, b.y, b.pxW, b.pxH);
        ctx.fillStyle = b.roofCol;
        ctx.fillRect(b.x - roofOff * 0.35, b.y - roofOff, b.pxW, b.pxH);
        ctx.strokeStyle = '#161b22'; ctx.lineWidth = 2;
        ctx.strokeRect(b.x - roofOff * 0.35, b.y - roofOff, b.pxW, b.pxH);
    },

    cacheStructCanvas(b, cv) {
        const list = this._sCacheList || (this._sCacheList = []);
        if (!b._cvIn) { b._cvIn = true; list.push(b); }
        b._cv = cv;
        while (list.length > STRUCT_DESTRUCTION.cacheMax) {
            let oi = 0;
            for (let i = 1; i < list.length; i++) if ((list[i]._cvUsed || 0) < (list[oi]._cvUsed || 0)) oi = i;
            const old = list[oi];
            if (old === b) break;
            old._cv = null; old._cvIn = false;
            list.splice(oi, 1);
        }
    },

    buildStructCanvas(b) {
        const T = TILE_SIZE;
        const roofOff = Math.min(18, Math.floor(b.heightPx * 0.5));
        const sx = Math.round(roofOff * 0.35);
        const ox = sx + 2, oy = roofOff + 2;
        const W = b.pxW + ox + 14, H = b.pxH + oy + 14;
        let cv = b._cv;
        if (!cv || cv.width !== W || cv.height !== H) { cv = document.createElement('canvas'); cv.width = W; cv.height = H; }
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, W, H);
        const cells = b.cells;
        const alive = (cc, rr) => cc >= 0 && rr >= 0 && cc < b.w && rr < b.h && (!cells || cells[rr * b.w + cc] > 0);
        const inside = (cc, rr) => cc >= 0 && rr >= 0 && cc < b.w && rr < b.h;
        const seed = v13Hash(b.c, b.r, 1313);
        const fill = (col, x, y, w, h) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

        // 1. drop shadow (one path — no doubled alpha where sections meet)
        ctx.beginPath();
        for (let rr = 0; rr < b.h; rr++) for (let cc = 0; cc < b.w; cc++) if (alive(cc, rr)) ctx.rect(ox + cc * T + 8, oy + rr * T + 8, T, T);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
        ctx.fill();
        // 2. rubble in destroyed sections (ground level)
        if (cells) for (let rr = 0; rr < b.h; rr++) for (let cc = 0; cc < b.w; cc++) if (!alive(cc, rr)) this.paintStructRubble(ctx, b, cc, rr, ox + cc * T, oy + rr * T, v13Rng(v13Hash(seed, rr * b.w + cc, 7)));
        // 3. walls: interior mass, exterior facade on the building's south edge, east side faces, exposed floors
        const wallDark = v13Shade(b.wallCol, -0.25);
        for (let rr = 0; rr < b.h; rr++) for (let cc = 0; cc < b.w; cc++) {
            if (!alive(cc, rr)) continue;
            const x = ox + cc * T, y = oy + rr * T;
            fill(b.wallCol, x, y, T, T);
            const southOpen = !alive(cc, rr + 1), eastOpen = !alive(cc + 1, rr);
            if (southOpen) {
                if (inside(cc, rr + 1)) this.paintStructInterior(ctx, b, x, y + T - roofOff, T, roofOff, v13Rng(v13Hash(seed, rr * b.w + cc, 11)), false);
                else this.paintStructFacade(ctx, b, x, y + T - roofOff, T, roofOff, cc, v13Rng(v13Hash(seed, cc, 13)));
            }
            if (eastOpen && sx > 0) {
                if (inside(cc + 1, rr)) this.paintStructInterior(ctx, b, x + T - sx, y, sx, T, v13Rng(v13Hash(seed, rr * b.w + cc, 17)), true);
                else {
                    fill(wallDark, x + T - sx, y, sx, T);
                    for (let wy = y + 3; wy < y + T - 2; wy += 5) fill(v13Shade(wallDark, -0.3), x + T - sx + Math.max(0, Math.floor(sx / 2) - 1), wy, Math.min(2, sx), 2);
                }
            }
        }
        // 4. roof: full-building texture, clipped to the standing sections with jagged broken edges toward the gaps
        const roof = this.paintStructRoof(b, seed);
        const rx = ox - sx, ry = oy - roofOff;
        ctx.save();
        ctx.beginPath();
        const edges = [];
        for (let rr = 0; rr < b.h; rr++) for (let cc = 0; cc < b.w; cc++) {
            if (!alive(cc, rr)) continue;
            const x0 = rx + cc * T, y0 = ry + rr * T;
            const rnd = v13Rng(v13Hash(seed, rr * b.w + cc, 19));
            const jag = (open) => open ? Array.from({ length: T / 2 + 1 }, () => 1 + Math.floor(rnd() * 4)) : null;
            const jn = jag(inside(cc, rr - 1) && !alive(cc, rr - 1)), js = jag(inside(cc, rr + 1) && !alive(cc, rr + 1));
            const jw = jag(inside(cc - 1, rr) && !alive(cc - 1, rr)), je = jag(inside(cc + 1, rr) && !alive(cc + 1, rr));
            const pts = [];
            // top edge, left -> right
            for (let k = 0; k <= T / 2; k++) { const d = jn ? jn[k] : 0; pts.push([x0 + k * 2, y0 + d]); if (k < T / 2) pts.push([x0 + k * 2 + 2, y0 + d]); }
            // right edge, top -> bottom
            for (let k = 0; k <= T / 2; k++) { const d = je ? je[k] : 0; pts.push([x0 + T - d, y0 + k * 2]); if (k < T / 2) pts.push([x0 + T - d, y0 + k * 2 + 2]); }
            // bottom edge, right -> left
            for (let k = T / 2; k >= 0; k--) { const d = js ? js[k] : 0; pts.push([x0 + k * 2, y0 + T - d]); if (k > 0) pts.push([x0 + k * 2 - 2, y0 + T - d]); }
            // left edge, bottom -> top
            for (let k = T / 2; k >= 0; k--) { const d = jw ? jw[k] : 0; pts.push([x0 + d, y0 + k * 2]); if (k > 0) pts.push([x0 + d, y0 + k * 2 - 2]); }
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let p = 1; p < pts.length; p++) ctx.lineTo(pts[p][0], pts[p][1]);
            ctx.closePath();
            if (jn || js || jw || je) edges.push({ x0, y0, jn, js, jw, je });
        }
        ctx.clip();
        ctx.drawImage(roof, rx, ry);
        // damage on standing roof sections: cracks & scorch (light), holes into the floors below (heavy)
        if (cells) for (let rr = 0; rr < b.h; rr++) for (let cc = 0; cc < b.w; cc++) {
            if (!alive(cc, rr)) continue;
            const st = this.cellStateOf(b, rr * b.w + cc);
            if (st > 0) this.paintRoofDamage(ctx, b, rx + cc * T, ry + rr * T, st, v13Rng(v13Hash(seed, rr * b.w + cc, 23)));
        }
        ctx.restore();
        // broken edges: lighter fractured concrete along the cut + rebar sticking out into the gap
        for (const e of edges) {
            const rnd = v13Rng(v13Hash(e.x0, e.y0, 29));
            const edgePx = (x, y) => { fill(rnd() < 0.3 ? '#8b949e' : v13Shade(b.roofCol, 0.22), x, y, 1, 1); if (rnd() < 0.12) fill('#a35d29', x, y + 1, 1, 2); };
            for (let k = 0; k < T / 2; k++) {
                if (e.jn) { edgePx(e.x0 + k * 2, e.y0 + e.jn[k]); edgePx(e.x0 + k * 2 + 1, e.y0 + e.jn[k]); if (rnd() < 0.1) fill('#a35d29', e.x0 + k * 2, e.y0 + e.jn[k] - 2, 1, 2); }
                if (e.js) { edgePx(e.x0 + k * 2, e.y0 + T - e.js[k] - 1); if (rnd() < 0.12) fill('#a35d29', e.x0 + k * 2, e.y0 + T - e.js[k], 1, 2); }
                if (e.jw) { fill(v13Shade(b.roofCol, 0.22), e.x0 + e.jw[k], e.y0 + k * 2, 1, 2); if (rnd() < 0.12) fill('#a35d29', e.x0 + e.jw[k] - 2, e.y0 + k * 2, 2, 1); }
                if (e.je) { fill(v13Shade(b.roofCol, -0.15), e.x0 + T - e.je[k] - 1, e.y0 + k * 2, 1, 2); if (rnd() < 0.12) fill('#a35d29', e.x0 + T - e.je[k], e.y0 + k * 2, 2, 1); }
            }
        }
        b._cvOx = ox; b._cvOy = oy; b._cvVer = b._ver || 0;
        this.cacheStructCanvas(b, cv);
    },

    // roof texture of the whole (intact) building — pxW x pxH, parapet, weathering, rooftop equipment per kind
    paintStructRoof(b, seed) {
        const cv = document.createElement('canvas');
        cv.width = b.pxW; cv.height = b.pxH;
        const ctx = cv.getContext('2d');
        const W = b.pxW, H = b.pxH;
        const rnd = v13Rng(seed ^ 0x5bd1e995);
        const fill = (col, x, y, w, h) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };
        const R = b.roofCol;
        fill(R, 0, 0, W, H);
        // surface texture: gravel / tar speckle with broad weathering patches (low-frequency noise)
        for (let y = 0; y < H; y += 4) for (let x = 0; x < W; x += 4) {
            const n = v13Noise((b.c * 32 + x) / 40, (b.r * 32 + y) / 40, 31);
            if (n < 0.3) fill(v13Shade(R, -0.08), x, y, 4, 4);
            else if (n > 0.74) fill(v13Shade(R, 0.05), x, y, 4, 4);
        }
        for (let i = 0; i < W * H / 14; i++) fill(rnd() < 0.5 ? v13Shade(R, -0.16) : v13Shade(R, 0.1), Math.floor(rnd() * W), Math.floor(rnd() * H), 1, 1);
        const kind = b.kind;
        if (kind === 'skyscraper') {
            // curtain-wall crown, mechanical core, antenna, the odd helipad
            fill('#1c2530', 12, 12, W - 24, H - 24);
            ctx.strokeStyle = '#485666'; ctx.lineWidth = 1; ctx.strokeRect(12.5, 12.5, W - 25, H - 25);
            for (let x = 16; x < W - 14; x += 6) fill('#253242', x, 13, 1, H - 26);
            const heli = W >= 140 && H >= 128 && rnd() < 0.45;
            if (heli) {
                const cx = Math.floor(W / 2), cy = Math.floor(H / 2), r = 16;
                ctx.fillStyle = '#2d333b'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = '#d29922'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, r - 3, 0, Math.PI * 2); ctx.stroke();
                fill('#d0d7de', cx - 5, cy - 6, 2, 12); fill('#d0d7de', cx + 3, cy - 6, 2, 12); fill('#d0d7de', cx - 3, cy - 1, 6, 2);
            } else {
                const mw = Math.max(16, Math.floor(W * 0.3)), mh = Math.max(12, Math.floor(H * 0.25));
                const mx = 18 + Math.floor(rnd() * Math.max(1, W - 36 - mw)), my = 18 + Math.floor(rnd() * Math.max(1, H - 36 - mh));
                fill('#11161c', mx + 2, my + 2, mw, mh); fill('#3a4552', mx, my, mw, mh); fill('#4b5866', mx, my, mw, 2);
                for (let x = mx + 3; x < mx + mw - 3; x += 4) fill('#26303b', x, my + 4, 2, mh - 7);
            }
            fill('#8b949e', W - 20, 8, 1, 10); fill('#c9d1d9', W - 20, 7, 1, 1);
        } else if (kind === 'brownstone') {
            // row houses: party walls, tar patches, chimneys, bulkhead and the classic water tower
            const lot = 24 + Math.floor(rnd() * 12);
            for (let x = lot; x < W - 8; x += lot) { fill(v13Shade(R, 0.14), x, 0, 2, H); fill(v13Shade(R, -0.2), x + 2, 0, 1, H); }
            for (let i = 0; i < 4; i++) { const pw = 8 + Math.floor(rnd() * 14), ph = 6 + Math.floor(rnd() * 10); fill(v13Shade(R, -0.12), Math.floor(rnd() * (W - pw)), Math.floor(rnd() * (H - ph)), pw, ph); }
            for (let x = 6; x < W - 10; x += lot) { fill('#2b1a16', x + 3, 4, 5, 4); fill('#6b453c', x + 3, 3, 5, 1); fill('#0d0f12', x + 4, 5, 3, 2); }
            fill('#1a100d', 12, 12, 18, 14); fill('#3a241f', 10, 10, 18, 14); fill('#523229', 10, 10, 18, 2); fill('#1f1512', 14, 16, 6, 8);
            const tx = W - 18, ty = 18;
            fill('#0f0c0a', tx - 7, ty + 6, 2, 5); fill('#0f0c0a', tx + 5, ty + 6, 2, 5);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'; ctx.beginPath(); ctx.arc(tx + 3, ty + 3, 8, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#8c6239'; ctx.beginPath(); ctx.arc(tx, ty, 8, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#a87a4a'; ctx.beginPath(); ctx.arc(tx - 2, ty - 2, 4, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#5a3d22'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(tx, ty, 5.5, 0, Math.PI * 2); ctx.stroke();
        } else if (kind === 'warehouse') {
            // corrugated deck, sawtooth skylights, vents, rust
            for (let x = 0; x < W; x += 3) fill(v13Shade(R, -0.1), x, 0, 1, H);
            const rows = Math.max(1, Math.floor(H / 34));
            for (let k = 0; k < rows; k++) {
                const y = 10 + k * Math.floor((H - 20) / rows);
                fill('#141a21', 10, y, W - 20, 6); fill('#58a6ff', 10, y + 1, W - 20, 3);
                ctx.globalAlpha = 0.65; fill('#1c2530', 10, y + 1, W - 20, 3); ctx.globalAlpha = 1;
                fill(v13Shade(R, 0.18), 10, y + 6, W - 20, 1);
                for (let x = 14; x < W - 12; x += 12) fill('#0d1117', x, y + 1, 1, 3);
            }
            for (let i = 0; i < 3; i++) { const x = 8 + Math.floor(rnd() * (W - 20)), y = 8 + Math.floor(rnd() * (H - 20)); fill('#1f2328', x + 1, y + 1, 6, 6); fill('#4b525c', x, y, 6, 6); fill('#2d333b', x + 1, y + 1, 4, 4); }
            for (let i = 0; i < 5; i++) { ctx.globalAlpha = 0.45; fill('#7a4422', Math.floor(rnd() * (W - 10)), Math.floor(rnd() * (H - 6)), 4 + Math.floor(rnd() * 8), 2 + Math.floor(rnd() * 4)); ctx.globalAlpha = 1; }
        } else {
            // office: HVAC block, skylight band with mullions, roof drains, ponding stains
            fill('#11161c', 16, 16, 20, 14); fill('#2d333b', 14, 14, 20, 14); fill('#3a414b', 14, 14, 20, 2);
            for (let x = 16; x < 32; x += 3) fill('#1f242c', x, 18, 1, 8);
            ctx.fillStyle = '#1b2733'; ctx.fillRect(42, 16, Math.max(4, W - 56), 12);
            ctx.globalAlpha = 0.35; fill('#58a6ff', 42, 16, Math.max(4, W - 56), 12); ctx.globalAlpha = 1;
            for (let x = 46; x < W - 14; x += 7) fill('#2d333b', x, 16, 1, 12);
            for (let i = 0; i < 2 + Math.floor(rnd() * 3); i++) { const x = 10 + Math.floor(rnd() * (W - 30)), y = 34 + Math.floor(rnd() * Math.max(1, H - 46)); fill('#11161c', x + 1, y + 1, 10, 7); fill('#4b525c', x, y, 10, 7); fill('#6e7681', x, y, 10, 1); fill('#22272e', x + 3, y + 2, 4, 3); }
            for (let i = 0; i < 3; i++) { ctx.globalAlpha = 0.3; ctx.fillStyle = '#0d1117'; ctx.beginPath(); ctx.ellipse(10 + rnd() * (W - 20), 10 + rnd() * (H - 20), 5 + rnd() * 8, 3 + rnd() * 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
            fill('#0d1117', 4, H - 6, 2, 2); fill('#0d1117', W - 6, 4, 2, 2);
        }
        // parapet: dark outline, lit top / left lip, shaded bottom / right lip
        fill('#161b22', 0, 0, W, 1); fill('#161b22', 0, H - 1, W, 1); fill('#161b22', 0, 0, 1, H); fill('#161b22', W - 1, 0, 1, H);
        fill(v13Shade(R, 0.18), 1, 1, W - 2, 1); fill(v13Shade(R, 0.12), 1, 1, 1, H - 2);
        fill(v13Shade(R, -0.22), 1, H - 2, W - 2, 1); fill(v13Shade(R, -0.18), W - 2, 1, 1, H - 2);
        return cv;
    },

    // exterior facade strip (the building's street side): windows per kind, ground floor, grime
    paintStructFacade(ctx, b, x, y, w, h, cc, rnd) {
        const fill = (col, X, Y, W, H) => { ctx.fillStyle = col; ctx.fillRect(X, Y, W, H); };
        const wall = b.wallCol;
        fill(wall, x, y, w, h);
        if (h < 3) return;
        const kind = b.kind;
        const lit = 'rgba(242, 204, 96, 0.32)';
        const gx = (b.c + cc) * TILE_SIZE;   // global x keeps the window rhythm continuous across sections
        if (kind === 'skyscraper') {
            fill(v13Shade(wall, -0.18), x, y, w, h);
            for (let yy = y + 1; yy < y + h - 1; yy += 3) for (let xx = x; xx < x + w; xx += 4) {
                const r = rnd();
                fill(r < 0.08 ? lit : (r < 0.2 ? '#0b0e12' : (r < 0.5 ? '#2c3a4c' : '#24303e')), xx + 1, yy, 3, 2);
            }
            for (let xx = x + ((4 - (gx % 4)) % 4); xx < x + w; xx += 4) fill('#485666', xx, y, 1, h);
        } else if (kind === 'brownstone') {
            for (let yy = y; yy < y + h; yy += 2) for (let xx = x + (((yy - y) >> 1) % 2) * 2; xx < x + w; xx += 4) fill(v13Shade(wall, -0.1), xx, yy + 1, 3, 1);
            const off = (6 - (gx % 6) + 6) % 6;
            for (let yy = y + 1; yy < y + h - 4; yy += 5) for (let xx = x + off; xx < x + w - 2; xx += 6) {
                fill(v13Shade(wall, 0.25), xx - 1, yy - 1, 4, 1);
                fill(rnd() < 0.12 ? lit : (rnd() < 0.25 ? '#050709' : '#1b1412'), xx, yy, 2, 3);
            }
            fill(v13Shade(wall, 0.2), x, y, w, 1);
            if ((b.c + cc) % 3 === 1) { fill('#2a1a14', x + 12, y + h - 4, 5, 4); fill('#6b5a4a', x + 11, y + h - 1, 7, 1); }
        } else if (kind === 'warehouse') {
            for (let xx = x; xx < x + w; xx++) if ((gx + xx - x) % 3 === 0) fill(v13Shade(wall, -0.12), xx, y, 1, h);
            if (h >= 8) for (let xx = x + 3; xx < x + w - 3; xx += 9) fill('#1a222c', xx, y + 1, 5, 2);
            if ((b.c + cc) % 2 === 0) { const dw = 14, dx = x + 9; fill('#1f2328', dx, y + Math.max(2, h - 9), dw, Math.min(9, h - 2)); for (let yy = y + Math.max(2, h - 9); yy < y + h; yy += 2) fill('#3a3f47', dx, yy, dw, 1); }
            for (let i = 0; i < 3; i++) { ctx.globalAlpha = 0.5; fill('#7a4422', x + Math.floor(rnd() * w), y, 1, 2 + Math.floor(rnd() * Math.max(1, h - 2))); ctx.globalAlpha = 1; }
        } else {
            // office: concrete spandrels with ribbon windows
            for (let yy = y + 1; yy < y + h - 1; yy += 4) {
                fill(v13Shade(wall, 0.12), x, yy - 1, w, 1);
                for (let xx = x + 1; xx < x + w - 1; xx += 5) { const r = rnd(); fill(r < 0.1 ? lit : (r < 0.25 ? '#050709' : '#161c24'), xx, yy, 4, 2); }
            }
        }
        // ground floor & grime
        if (h >= 6) fill('rgba(0, 0, 0, 0.25)', x, y + h - 2, w, 2);
        for (let i = 0; i < 2; i++) { ctx.globalAlpha = 0.3; fill('#0d1117', x + Math.floor(rnd() * w), y, 1, Math.max(1, Math.floor(h * (0.4 + rnd() * 0.5)))); ctx.globalAlpha = 1; }
        if (rnd() < 0.18 && h >= 6) fill(['#b04a8a', '#3fb950', '#58a6ff', '#d29922'][Math.floor(rnd() * 4)], x + Math.floor(rnd() * (w - 5)), y + h - 4, 3 + Math.floor(rnd() * 3), 1);
    },

    // the cut face of a building where the neighbouring section is gone: floor slabs, rooms, broken edge
    paintStructInterior(ctx, b, x, y, w, h, rnd, side) {
        const fill = (col, X, Y, W, H) => { ctx.fillStyle = col; ctx.fillRect(X, Y, W, H); };
        fill('#16181c', x, y, w, h);
        const slab = v13Shade(mixHex(b.wallCol, '#8b949e', 0.45), 0.05);
        if (!side) {
            for (let yy = y + h - 1; yy >= y; yy -= 5) {
                for (let xx = x; xx < x + w; xx++) if (rnd() > 0.08) fill(slab, xx, yy, 1, 1);
                if (rnd() < 0.5) fill('#2b2f34', x + Math.floor(rnd() * w), Math.max(y, yy - 4), 1, 4);
                if (rnd() < 0.35) fill(rnd() < 0.5 ? '#3d342c' : '#2d333b', x + Math.floor(rnd() * (w - 3)), Math.max(y, yy - 2), 3, 2);
                if (rnd() < 0.08) fill('#d9541e', x + Math.floor(rnd() * w), Math.max(y, yy - 2), 1, 1);
            }
            for (let xx = x; xx < x + w; xx += 2) if (rnd() < 0.5) fill('#0d0f12', xx, y, 2, 1 + Math.floor(rnd() * 2));
        } else {
            for (let yy = y + 2; yy < y + h; yy += 5) fill(slab, x, yy, w, 1);
            for (let yy = y; yy < y + h; yy += 2) if (rnd() < 0.3) fill('#0d0f12', x + w - 1, yy, 1, 2);
        }
    },

    // a destroyed section: a mound of slabs, masonry and dust with rebar, spilling slightly past its tile
    paintStructRubble(ctx, b, cc, rr, x, y, rnd) {
        const T = TILE_SIZE;
        const fill = (col, X, Y, W, H) => { ctx.fillStyle = col; ctx.fillRect(X, Y, W, H); };
        const mat = FX.MATERIALS[(STRUCT_KIND[b.kind] || STRUCT_KIND.office).mat] || FX.MATERIALS.concrete;
        const cols = [b.wallCol, v13Shade(b.wallCol, 0.12), b.roofCol, v13Shade(b.roofCol, -0.15)].concat(mat.debris.slice(0, 3));
        ctx.globalAlpha = 0.55; fill('#121316', x - 1, y - 1, T + 2, T + 2); ctx.globalAlpha = 1;
        for (let i = 0; i < 26; i++) {
            const w = 2 + Math.floor(rnd() * 7), h = 2 + Math.floor(rnd() * 5);
            const px = x - 2 + Math.floor(rnd() * (T + 4 - w)), py = y - 2 + Math.floor(rnd() * (T + 4 - h));
            const c = cols[Math.floor(rnd() * cols.length)];
            fill('rgba(0, 0, 0, 0.45)', px + 1, py + 1, w, h);
            fill(c, px, py, w, h);
            fill(v13Shade(c, 0.18), px, py, w, 1);
        }
        // a couple of large tilted floor slabs
        for (let i = 0; i < 2; i++) {
            const w = 9 + Math.floor(rnd() * 8), h = 4 + Math.floor(rnd() * 3), px = x + Math.floor(rnd() * (T - w)), py = y + Math.floor(rnd() * (T - h));
            const c = v13Shade(mixHex(b.wallCol, '#8b949e', 0.45), (rnd() - 0.5) * 0.1);
            fill('rgba(0, 0, 0, 0.5)', px + 2, py + 2, w, h); fill(c, px, py, w, h); fill(v13Shade(c, 0.2), px, py, w, 1); fill(v13Shade(c, -0.25), px, py + h - 1, w, 1);
        }
        for (let i = 0; i < 4; i++) { const px = x + Math.floor(rnd() * (T - 6)), py = y + Math.floor(rnd() * (T - 6)); if (rnd() < 0.5) fill('#a35d29', px, py, 5 + Math.floor(rnd() * 3), 1); else fill('#a35d29', px, py, 1, 5); }
        for (let i = 0; i < 22; i++) fill(rnd() < 0.5 ? '#7d746b' : '#3a3632', x + Math.floor(rnd() * T), y + Math.floor(rnd() * T), 1, 1);
        if (mat.glints) for (let i = 0; i < 5; i++) fill('#a5d6ff', x + Math.floor(rnd() * T), y + Math.floor(rnd() * T), 1, 1);
    },

    // cracks, scorch and (heavy) holes punched through a standing roof section
    paintRoofDamage(ctx, b, x, y, st, rnd) {
        const T = TILE_SIZE;
        const fill = (col, X, Y, W, H) => { ctx.fillStyle = col; ctx.fillRect(X, Y, W, H); };
        // scorch
        ctx.globalAlpha = st === 2 ? 0.5 : 0.32;
        const sx = x + 6 + Math.floor(rnd() * 20), sy = y + 6 + Math.floor(rnd() * 20);
        for (let yy = -7; yy <= 7; yy++) for (let xx = -7; xx <= 7; xx++) if (xx * xx + yy * yy < 40 + rnd() * 20 && rnd() < 0.8) fill('#0d0e10', sx + xx, sy + yy, 1, 1);
        ctx.globalAlpha = 1;
        // cracks
        const nc = st === 2 ? 4 : 2;
        for (let k = 0; k < nc; k++) {
            let px = x + Math.floor(rnd() * T), py = y + Math.floor(rnd() * T);
            const dx = rnd() < 0.5 ? 1 : -1, dy = rnd() < 0.5 ? 1 : -1;
            for (let i = 0; i < 8 + Math.floor(rnd() * 10); i++) {
                fill('#0d0f12', px, py, 1, 1);
                if (rnd() < 0.3) fill(v13Shade(b.roofCol, 0.2), px + 1, py, 1, 1);
                if (rnd() < 0.6) px += dx; else py += dy;
            }
        }
        if (st < 2) return;
        // holes: the floors below show through, with a lighter fractured rim and rebar across
        const nh = 1 + (rnd() < 0.5 ? 1 : 0);
        for (let k = 0; k < nh; k++) {
            const hx = x + 8 + Math.floor(rnd() * 16), hy = y + 8 + Math.floor(rnd() * 16), r = 4 + Math.floor(rnd() * 4);
            for (let yy = -r - 1; yy <= r + 1; yy++) for (let xx = -r - 1; xx <= r + 1; xx++) {
                const d = Math.hypot(xx, yy) + (rnd() - 0.5) * 1.6;
                if (d < r) fill(((yy + r) % 4 === 0) ? '#2b2f34' : '#101215', hx + xx, hy + yy, 1, 1);
                else if (d < r + 1.2) fill(rnd() < 0.5 ? '#8b949e' : v13Shade(b.roofCol, 0.25), hx + xx, hy + yy, 1, 1);
            }
            fill('#a35d29', hx - r + 1, hy - 1 + Math.floor(rnd() * 3), r * 2 - 2, 1);
            if (rnd() < 0.6) fill('#a35d29', hx - 1 + Math.floor(rnd() * 3), hy - r + 1, 1, r * 2 - 2);
        }
    }
});
