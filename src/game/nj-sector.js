'use strict';
// ============================================================================
// V14 (New Jersey Sector): the second stage of the campaign on the island north-west of Manhattan (layout nyc4,
// geometry in src/data/layouts-nj.js). This file:
//   * map generation hook `generateNjSector(L)` — the island's buildings become ordinary city structures (V13 section
//     destruction, V14 rooftops), blocking decor closes its tiles, street props join cityProps
//   * new-game population `populateNjSector()` — exactly ONE hive (in Fort Meridian, flagged `njHive`), the infected,
//     the SAM network (sam-defense.js), the rich Oil deposits (`depot.rich`; a collector built on one is an Oil Rig —
//     it produces through the V13 storage networks like every collector, nothing is free) and two ordinary depots
//   * the persistent landmark NEW_JERSEY_LAB_COMPLEX (`getLandmark(id)`): its identity is the layout record + the
//     saved `njState.labFound`; its core sections can be battered but never destroyed (structCellCore)
//   * island-wide environmental radiation (NJ_RAD — its own profile on the V14 radiation framework: same ☢ markers,
//     card line, radiation-sickness damage source, but much slower; never on New York, never over water; no infected
//     buff, so nothing can stack), the "WARNING: ENTERING RADIOACTIVE TERRITORY" message (once per entry, throttled)
//   * rendering of the island's decor, radiation haze and destroyed SAM sites (render-only, culled to the view)
// Saved: `njState` ({ v, labFound, labFoundAt, samLost }) — everything else is rebuilt from the layout.
// ============================================================================
Object.assign(STRUCT_KIND, {
    oiltank: { hp: 650, mat: 'metal' }, refinery: { hp: 820, mat: 'metal' }, pumphouse: { hp: 520, mat: 'brick' },
    milbarracks: { hp: 600, mat: 'concrete' }, hangar: { hp: 720, mat: 'metal' }, milwarehouse: { hp: 620, mat: 'metal' },
    bunker: { hp: 1500, mat: 'concrete' }, milhq: { hp: 820, mat: 'concrete' }, comms: { hp: 600, mat: 'concrete' },
    guardpost: { hp: 420, mat: 'concrete' }, milwall: { hp: 760, mat: 'concrete' },
    lab: { hp: 1300, mat: 'concrete' }, labwing: { hp: 1000, mat: 'concrete' }, labsupport: { hp: 880, mat: 'metal' }
});
const NJ_LAB_CORE_FLOOR = 0.15;   // a landmark core section never drops below this share of its HP
const NJ_RAD = {
    check: 0.5,             // s between radiation ticks (one pass over the entity list)
    unitFrac: 0.0025,       // share of max HP per second for troops (~400 s from full health — medics keep up)
    vehicleFrac: 0.0008,    // ground / landed vehicles (~20 min)
    havocMult: 0.5,         // HAVOC suits filter half — and their energy shield soaks it while charged (regen never paused)
    warnEvery: 20           // s between "ENTERING RADIOACTIVE TERRITORY" messages
};
const NJ_POP = { perMult: 34, packMult: 0.2, birthCapMult: 44 };   // ambient infected = perMult × density; the hive births up to birthCapMult × density on the island
const NJ_ZONE_MIX = {
    1: { walker: 0.6, runner: 0.25, spitter: 0.1, brute: 0.05 },
    2: { walker: 0.5, runner: 0.25, spitter: 0.15, brute: 0.1 },
    3: { walker: 0.4, runner: 0.25, spitter: 0.15, brute: 0.2 }
};

defineGameMethods({
    // ------------------------------------------------------------------ queries ---------------------------------
    njLayout() { return (this.layout && this.layout.nj) || null; },
    inNjTile(c, r) { const NJ = this.layout && this.layout.nj; return !!NJ && NJ.isLand(c, r); },
    // a world point on the island's land (padTiles > 0: anything within that many tiles of it)
    inNjSector(x, y, padTiles = 0) {
        const NJ = this.layout && this.layout.nj;
        if (!NJ) return false;
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        if (NJ.isLand(c, r)) return true;
        if (!(padTiles > 0)) return false;
        const p = Math.ceil(padTiles);
        return NJ.isLand(c - p, r) || NJ.isLand(c + p, r) || NJ.isLand(c, r - p) || NJ.isLand(c, r + p) || NJ.isLand(c - p, r - p) || NJ.isLand(c + p, r + p) || NJ.isLand(c - p, r + p) || NJ.isLand(c + p, r - p);
    },
    // the island's defended airspace (land + NJ_SECTOR.airMargin tiles of water)
    inNjAirspace(x, y) { const NJ = this.layout && this.layout.nj; return !!NJ && NJ.inAir(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE)); },
    njZoneName(x, y) { const NJ = this.njLayout(); return NJ ? NJ_ZONE_NAMES[NJ.zoneAt(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE))] || '' : ''; },
    structCellCore(b, i) { const k = b.core; if (!k) return false; const cc = i % b.w, rr = Math.floor(i / b.w); return cc >= k.c0 && cc <= k.c1 && rr >= k.r0 && rr <= k.r1; },

    // ------------------------------------------------------------------ generation ------------------------------
    generateNjSector(L) {
        const NJ = L.nj, T = TILE_SIZE;
        for (const s of NJ.structs) {
            for (let rr = s.r; rr < s.r + s.h; rr++) for (let cc = s.c; cc < s.c + s.w; cc++) if (this.blockedGrid[rr]) this.blockedGrid[rr][cc] = true;
            const b = { c: s.c, r: s.r, w: s.w, h: s.h, x: s.c * T, y: s.r * T, pxW: s.w * T, pxH: s.h * T, kind: s.kind, label: s.label, wallCol: s.wall, roofCol: s.roof, heightPx: s.hPx, nj: true };
            if (s.landmark) { b.landmark = s.landmark; b.core = s.core; }
            if (s.landmarkPart) b.landmarkPart = s.landmarkPart;
            if (s.seg) b.seg = true;
            this.cityStructures.push(b);
        }
        for (const d of NJ.decor) {
            if (!d.block) continue;
            const w = d.w || 1, h = d.h || 1, c0 = d.t === 'radar' ? d.c - 1 : d.c, r0 = d.t === 'radar' ? d.r - 1 : d.r;
            for (let rr = r0; rr < r0 + h; rr++) for (let cc = c0; cc < c0 + w; cc++) if (this.blockedGrid[rr] && this.blockedGrid[rr][cc] !== undefined) this.blockedGrid[rr][cc] = true;
        }
        for (const p of NJ.props) this.cityProps.push({ type: p.type, x: p.c * T + (p.dx || 0), y: p.r * T + (p.dy || 0), rot: p.rot || 0 });
    },

    // new games on a layout with the island (called from startNewGame after New York's hives)
    populateNjSector() {
        const NJ = this.njLayout();
        if (!NJ) return;
        const T = TILE_SIZE;
        this.njState = { v: 1, labFound: false, labFoundAt: null, samLost: [] };
        // exactly ONE hive, deep inside Fort Meridian (its guards ring it as every hive's do)
        const ht = this.findOpenTileNear(NJ.hive.c, NJ.hive.r, 5) || { c: NJ.hive.c, r: NJ.hive.r };
        const hive = this.createHive(ht.c * T, ht.r * T, NJ.hive.type, NJ.hive.label);
        hive.njHive = true;
        // the SAM network
        for (const s of NJ.sams) this.createSamSite(s.c * T + 16, s.r * T + 16, s.name);
        // rich Oil deposits (a collector on one becomes an Oil Rig) and two ordinary depots in the city
        for (const [c, r, s, f] of NJ.oil) { const d = this.createSupplyDepot(c * T, r * T, s, f); d.rich = true; d.name = 'Rich Oil Deposit'; }
        for (const [c, r, s, f] of NJ.depots) this.createSupplyDepot(c * T, r * T, s, f);
        // the infected: the layout's packs, then scattered groups up to the island's own target
        const target = Math.round(NJ_POP.perMult * ZOMBIE_POP_MULT);
        let n = 0;
        const pickType = (c, r) => {
            const mix = NJ_ZONE_MIX[NJ.zoneAt(c, r)] || NJ_ZONE_MIX[1];
            let roll = Math.random();
            for (const [t, w] of Object.entries(mix)) { roll -= w; if (roll <= 0) return t; }
            return 'walker';
        };
        const spawnAt = (x, y, type) => {
            const c = Math.floor(x / T), r = Math.floor(y / T);
            if (!this.isTileOpen(c, r) || !NJ.isLand(c, r) || this.terrain[r][c] === 'bridge') return false;
            this.createZombie(this.strainType(type || pickType(c, r)), x, y, false);   // Infected strains
            n++;
            return true;
        };
        for (const p of NJ.packs) {
            let want = Math.max(3, Math.round(p.count * ZOMBIE_POP_MULT * NJ_POP.packMult)), tries = 0;
            while (want > 0 && tries++ < 60) if (spawnAt(p.c * T + 16 + (Math.random() - 0.5) * 150, p.r * T + 16 + (Math.random() - 0.5) * 150, p.mix[tries % p.mix.length])) want--;
        }
        const bb = NJ.bbox;
        for (let attempts = 0; n < target && attempts < 3000; attempts++) {
            const c = bb.c0 + Math.floor(Math.random() * (bb.c1 - bb.c0 + 1)), r = bb.r0 + Math.floor(Math.random() * (bb.r1 - bb.r0 + 1));
            if (!NJ.isLand(c, r) || !this.isTileOpen(c, r)) continue;
            const size = Math.min(target - n, 4 + Math.floor(Math.random() * 6));
            for (let i = 0; i < size; i++) spawnAt(c * T + 16 + (Math.random() - 0.5) * 110, r * T + 16 + (Math.random() - 0.5) * 110);
        }
    },

    // ------------------------------------------------------------------ landmark API (future-ready) --------------
    // getLandmark(NJ_LAB_ID) -> { id, name, sector, x, y (centre), c, r, w, h, discovered, discoveredAt, state, parts }
    // `state` = the main building's V13 destruction state; the core never falls, so the record always exists.
    getLandmark(id) {
        const NJ = this.njLayout();
        if (!NJ || id !== NJ.lab.id) return null;
        const L = NJ.lab, st = this.njState || {};
        const main = this.cityStructAtTile(L.c, L.r);
        const parts = this.cityStructures.filter(b => b.landmark === id || b.landmarkPart === id).map(b => ({ key: this.structKey(b), label: b.label, kind: b.kind, state: this.structStateOf(b) }));
        return {
            id, name: L.name, sector: NJ.name, base: NJ.base,
            c: L.c, r: L.r, w: L.w, h: L.h, x: (L.c + L.w / 2) * TILE_SIZE, y: (L.r + L.h / 2) * TILE_SIZE,
            discovered: !!st.labFound, discoveredAt: st.labFoundAt === undefined ? null : st.labFoundAt,
            state: main ? this.structStateOf(main) : 'intact', parts
        };
    },
    njCheckDiscovery() {
        const st = this.njState, NJ = this.njLayout();
        if (!st || !NJ || st.labFound) return;
        const L = NJ.lab;
        const probes = [[L.c + (L.w >> 1), L.r + (L.h >> 1)], [L.c, L.r], [L.c + L.w - 1, L.r], [L.c, L.r + L.h - 1], [L.c + L.w - 1, L.r + L.h - 1]];
        for (const [c, r] of probes) {
            if (this.fog[r] && this.fog[r][c] > 0) {   // the REAL fog (the No-Fog cheat is display only)
                st.labFound = true; st.labFoundAt = Math.round(this.elapsedTime);
                sfx.playRadioAck('alert');
                this.showRadio(`📍 LANDMARK LOCATED: ${L.name} — ${NJ.base}, ${NJ.name} (GRID ${this.formatGrid((L.c + L.w / 2) * TILE_SIZE, (L.r + L.h / 2) * TILE_SIZE)}).`);
                return;
            }
        }
    },

    // ------------------------------------------------------------------ per-frame --------------------------------
    updateNjSector(dt) {
        const NJ = this.njLayout();
        if (!NJ) return;
        if (!this.njState) this.njState = { v: 1, labFound: false, labFoundAt: null, samLost: [] };
        this._njT = (this._njT || 0) - dt;
        if (this._njT > 0) return;
        this._njT = NJ_RAD.check;
        if (this.njState.reactorFixed) {   // Story (lab): the reactor runs again — no more radiation on the island
            let nz = 0;
            for (const e of this.entities) if (e.category === 'zombie' && NJ.isLand(Math.floor(e.x / TILE_SIZE), Math.floor(e.y / TILE_SIZE))) nz++;
            this._njZ = nz; this._njExposed = 0; this._njIn = new Set(); this._njFirst = null;
            this.njCheckDiscovery();
            return;
        }
        const now = this.elapsedTime, T = TILE_SIZE, prev = this._njIn || new Set(), inside = new Set();
        let fresh = 0, lost = 0, exposed = 0, nz = 0, first = null;
        for (const e of this.entities) {
            if (e.category === 'zombie') { if (NJ.isLand(Math.floor(e.x / T), Math.floor(e.y / T))) nz++; continue; }
            if (e.faction !== 'player' || (e.category !== 'unit' && e.category !== 'vehicle')) continue;
            if (!NJ.isLand(Math.floor(e.x / T), Math.floor(e.y / T)) || !this.radiationVictim(e)) continue;   // aircraft aloft are above it
            inside.add(e.id);
            if (!prev.has(e.id)) fresh++;
            if (this.radZoneAt(e.x, e.y)) continue;   // inside an atomic zone that zone hurts it (never both)
            exposed++; if (!first) first = e;
            e.radHitAt = now;
            let dmg = this.njRadDps(e) * NJ_RAD.check;
            if (e.havoc) dmg = this.njHavocSoak(e, dmg);
            if (dmg > 0) this.damageEntity(e, dmg, 'radiation');
            if (e._removed || !(e.hp > 0)) lost++;
        }
        this._njIn = inside; this._njZ = nz; this._njExposed = exposed; this._njFirst = first ? first.id : null;
        if (fresh > 0 && now - (this._njWarnAt === undefined ? -999 : this._njWarnAt) > NJ_RAD.warnEvery) {
            this._njWarnAt = now;
            sfx.playRadioAck('alert');
            this.showRadio('☢ WARNING: ENTERING RADIOACTIVE TERRITORY — NEW JERSEY SECTOR. Troops and vehicles slowly lose health on the island (HAVOC shields absorb it).');
        }
        if (lost > 0) this.showRadio(`☢ ${lost} UNIT${lost === 1 ? '' : 'S'} LOST TO RADIATION SICKNESS IN THE ${NJ.name}.`);
        this.njCheckDiscovery();
    },
    njRadDps(e) {
        const base = (e.maxHp || e.hp || 100) * (e.category === 'vehicle' ? NJ_RAD.vehicleFrac : NJ_RAD.unitFrac);
        return e.havoc ? base * NJ_RAD.havocMult : base;
    },
    // the HAVOC energy shield takes environmental radiation without pausing its regeneration (it never runs dry)
    njHavocSoak(e, dmg) {
        const sh = this.havocShield(e);
        if (!(sh > 0)) return dmg;
        const t = Math.min(sh, dmg);
        e.shield = sh - t; e.shieldAt = this.elapsedTime;
        return dmg - t;
    },
    // how many infected the island's hive may still birth (its own cap — New York's pressure is unchanged)
    njHiveRoom() { return Math.max(0, Math.round(NJ_POP.birthCapMult * ZOMBIE_POP_MULT) - (this._njZ || 0)); },

    // ------------------------------------------------------------------ rendering --------------------------------
    // ground layer: radiation haze over explored island tiles, decor, destroyed SAM sites (all culled to the view)
    renderNjGround(ctx, reveal, x0, y0, x1, y1) {
        const NJ = this.njLayout();
        if (!NJ) return;
        const T = TILE_SIZE, bb = NJ.bbox;
        if (x1 < (bb.c0 - 2) * T || x0 > (bb.c1 + 3) * T || y1 < (bb.r0 - 2) * T || y0 > (bb.r1 + 3) * T) return;
        const seen = (c, r) => { const f = this.fog[r]; return !!f && (f[c] > 0 || (reveal && f[c] !== undefined)); };
        const c0 = Math.max(bb.c0, Math.floor(x0 / T)), c1 = Math.min(bb.c1, Math.floor(x1 / T));
        const r0 = Math.max(bb.r0, Math.floor(y0 / T)), r1 = Math.min(bb.r1, Math.floor(y1 / T));
        // 1. faint sickly haze (runs of explored land per row) — gone once the reactor runs again (Story)
        const radOn = !(this.njState && this.njState.reactorFixed);
        ctx.fillStyle = 'rgba(150, 190, 60, 0.06)';
        for (let r = r0; radOn && r <= r1; r++) {
            const a = Math.max(c0, NJ.spanW[r]), b = Math.min(c1, NJ.spanE[r]);
            if (NJ.spanW[r] < 0 || a > b) continue;
            let run = -1;
            for (let c = a; c <= b + 1; c++) {
                const on = c <= b && NJ.isLand(c, r) && seen(c, r);
                if (on && run < 0) run = c;
                else if (!on && run >= 0) { ctx.fillRect(run * T, r * T, (c - run) * T, T); run = -1; }
            }
        }
        // 2. decor (explored tiles only)
        const t = this.elapsedTime || 0;
        for (const d of NJ.decor) {
            if (d.x < x0 - 80 || d.x > x1 + 80 || d.y < y0 - 80 || d.y > y1 + 80) continue;
            if (!seen(d.c, d.r)) continue;
            this.drawNjDecor(ctx, d, t);
        }
        // 3. destroyed SAM sites stay as scorched ruins
        const st = this.njState;
        if (st && st.samLost && st.samLost.length) {
            const spr = SpriteBank.mstruct_samsite_ruin;
            for (const s of NJ.sams) {
                if (!st.samLost.includes(s.name)) continue;
                const x = s.c * T + 16, y = s.r * T + 16;
                if (x < x0 - 60 || x > x1 + 60 || y < y0 - 60 || y > y1 + 60 || !seen(s.c, s.r)) continue;
                if (spr) ctx.drawImage(spr, x - 48, y - 48);
            }
        }
        // 4. drifting motes over the explored island (deterministic, a few dozen in the view)
        ctx.fillStyle = 'rgba(215, 255, 106, 0.45)';
        for (let i = 0; radOn && i < 48; i++) {
            const h = v13Hash(i, 919, Math.floor(t / 9));
            const px = x0 + ((h & 2047) / 2047) * (x1 - x0) + Math.sin(t * 0.4 + i) * 12;
            const py = y0 + (((h >> 11) & 2047) / 2047) * (y1 - y0) - ((t * 7 + i * 17) % 40);
            const c = Math.floor(px / T), r = Math.floor(py / T);
            if (!NJ.isLand(c, r) || !seen(c, r) || ((t * 1.5 + i) | 0) % 4 === 0) continue;
            ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
        }
    },
    drawNjDecor(ctx, d, t) {
        if (d.t === 'wreck') {
            const spr = SpriteBank.wrecks && SpriteBank.wrecks[d.v];
            if (!spr) return;
            ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot || 0); ctx.drawImage(spr, -spr.width / 2, -spr.height / 2); ctx.restore();
            return;
        }
        if (d.t === 'pumpjack') { this.drawPumpjack(ctx, d.x, d.y, t * (d.sp || 1) + (d.ph || 0), d.flip); return; }
        if (d.t === 'derrick') { const s = SpriteBank.njd_derrick; if (s) ctx.drawImage(s, d.x - 32, d.y - 48); return; }
        if (d.t === 'radar') {
            const s = SpriteBank.njd_radar, dish = SpriteBank.njd_radardish;
            if (s) ctx.drawImage(s, d.x - 48, d.y - 48);
            if (dish) { ctx.save(); ctx.translate(d.x, d.y - 6); ctx.rotate(t * 0.35 + (d.s % 7)); ctx.drawImage(dish, -20, -8); ctx.restore(); }
            return;
        }
        if (d.t === 'towerruin') { const s = SpriteBank.njd_towerruin; if (s) ctx.drawImage(s, d.x - 16, d.y - 36); return; }
        const s = SpriteBank['njd_' + d.t];
        if (!s) return;
        if (d.rot) { ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot); ctx.drawImage(s, -s.width / 2, -s.height / 2); ctx.restore(); }
        else ctx.drawImage(s, Math.round(d.x - s.width / 2 + ((d.s % 9) - 4)), Math.round(d.y - s.height / 2 + (((d.s >> 4) % 7) - 3)));
    },
    // pumpjack: static skid + a walking beam that nods around the samson post (horse head over the wellhead)
    drawPumpjack(ctx, x, y, ph, flip) {
        const base = SpriteBank.njd_pumpjack;
        ctx.save();
        ctx.translate(x, y);
        if (flip) ctx.scale(-1, 1);
        if (base) ctx.drawImage(base, -32, -24);
        const a = 0.26 * Math.sin(ph);
        ctx.translate(0, -16);
        // crank & counterweight (turning) on the gearbox side
        const ca = ph;
        ctx.fillStyle = '#3d4144'; ctx.fillRect(-18 + Math.round(Math.cos(ca) * 4) - 3, 6 + Math.round(Math.sin(ca) * 4) - 3, 6, 6);
        ctx.rotate(a);
        ctx.fillStyle = '#2b2d2f'; ctx.fillRect(-20, -2, 46, 4);
        ctx.fillStyle = '#c0392b'; ctx.fillRect(-20, -2, 46, 1);
        ctx.fillStyle = '#5a6066'; ctx.fillRect(22, -5, 6, 10);   // horse head
        ctx.fillStyle = '#7d858b'; ctx.fillRect(22, -5, 6, 2);
        ctx.fillStyle = '#3d4144'; ctx.fillRect(-24, -3, 6, 7);   // equalizer
        ctx.restore();
        // polished rod (vertical, under the horse head)
        const hx = (flip ? -1 : 1) * 25, hy = y - 16 + Math.sin(a) * 25 + 4;
        ctx.fillStyle = '#9aa3a9'; ctx.fillRect(Math.round(x + hx), Math.round(hy), 1, Math.max(1, Math.round(y + 4 - hy)));
    },
    // Oil Rig collector idle animation (building-idle.js frame = the 64x64 sprite): the walking beam nods around
    // the samson post apex (32,32), the horse head works the polished rod over the wellhead, a valve lamp blinks
    idleOilRig(ctx, t, s) {
        const ph = t * 2.1 + s, a = 0.24 * Math.sin(ph);
        ctx.save();
        ctx.translate(32, 32);
        ctx.rotate(a);
        ctx.fillStyle = '#2b2d2f'; ctx.fillRect(-20, -2, 42, 4);
        ctx.fillStyle = '#c0392b'; ctx.fillRect(-20, -2, 42, 1);
        ctx.fillStyle = '#5a6066'; ctx.fillRect(18, -6, 6, 11);
        ctx.fillStyle = '#7d858b'; ctx.fillRect(18, -6, 6, 2);
        ctx.fillStyle = '#3d4144'; ctx.fillRect(-23, -3, 5, 7);
        ctx.restore();
        const hy = 32 + Math.sin(a) * 21 + 5;
        ctx.fillStyle = '#9aa3a9'; ctx.fillRect(53, Math.round(hy), 1, Math.max(1, Math.round(44 - hy)));
        ctx.fillStyle = '#3d4144'; ctx.fillRect(16 + Math.round(Math.cos(ph) * 3), 40 + Math.round(Math.sin(ph) * 3), 4, 4);   // crank weight
        this.idleBlink(ctx, 38, 9, t, s, '#7ee787', 1.6, 0.4, 2, 2);
        this.idlePuffs(ctx, 38, 8, t, s, '170,170,160');
    },
    // Tactical Map: the sector outline + name (always — geography is known), the radiation overlay (toggle,
    // explored island only) and the landmark once discovered. Outline / tint come from a cached 1-px-per-tile layer.
    renderTacNj(ctx, W, H, z) {
        const NJ = this.njLayout();
        if (!NJ) return;
        const T = TILE_SIZE, bb = NJ.bbox;
        const a = this.tacW2S(bb.c0 * T, bb.r0 * T), b = this.tacW2S((bb.c1 + 1) * T, (bb.r1 + 1) * T);
        if (b.x < 0 || a.x > W || b.y < 0 || a.y > H) return;
        const cols = bb.c1 - bb.c0 + 1, rows = bb.r1 - bb.r0 + 1;
        if (!this._tacNjCv || this._tacNjCv.width !== cols) {
            // coastline (land tiles touching water / outside), drawn once
            this._tacNjCv = createPixelCanvas(cols, rows, (g) => {
                g.fillStyle = 'rgba(255, 209, 102, 0.85)';
                for (let r = bb.r0; r <= bb.r1; r++) for (let c = bb.c0; c <= bb.c1; c++) {
                    if (!NJ.isLand(c, r)) continue;
                    if (!NJ.isLand(c - 1, r) || !NJ.isLand(c + 1, r) || !NJ.isLand(c, r - 1) || !NJ.isLand(c, r + 1)) g.fillRect(c - bb.c0, r - bb.r0, 1, 1);
                }
            });
        }
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        // radiation tint over explored land (rebuilt at most every 2 s while the map is open)
        if (this.tacShowRad !== false && !(this.njState && this.njState.reactorFixed)) {   // (Story: no radiation once the reactor runs)
            const now = this.elapsedTime || 0;
            if (!this._tacRadCv || this._tacRadCv.width !== cols || !(now - (this._tacRadAt || -99) < 2)) {
                this._tacRadAt = now;
                const reveal = this.fogRevealed();
                this._tacRadCv = createPixelCanvas(cols, rows, (g) => {
                    g.fillStyle = 'rgba(160, 210, 50, 1)';
                    for (let r = bb.r0; r <= bb.r1; r++) {
                        const f = this.fog[r]; if (!f) continue;
                        for (let c = bb.c0; c <= bb.c1; c++) if (NJ.isLand(c, r) && (f[c] > 0 || reveal)) g.fillRect(c - bb.c0, r - bb.r0, 1, 1);
                    }
                });
            }
            ctx.globalAlpha = 0.16 + 0.04 * Math.sin((this.elapsedTime || 0) * 1.5);
            ctx.drawImage(this._tacRadCv, Math.round(a.x), Math.round(a.y), Math.round(cols * z), Math.round(rows * z));
            ctx.globalAlpha = 1;
        }
        ctx.globalAlpha = z >= 2 ? 0.55 : 0.8;
        ctx.drawImage(this._tacNjCv, Math.round(a.x), Math.round(a.y), Math.round(cols * z), Math.round(rows * z));
        ctx.globalAlpha = 1;
        // V14 fix: the SAM-denied airspace (island + water margin) while any site stands — no aircraft survives inside it
        if (this.samNetworkActive()) {
            const M = NJ_SECTOR.airMargin + 1, c0 = bb.c0 - M, r0 = bb.r0 - M, aw = cols + 2 * M, ah = rows + 2 * M;
            if (!this._tacAirCv || this._tacAirCv.width !== aw) {
                const L = this.layout, inA = (c, r) => NJ.inAir(c, r) && !(L.land && L.land(c, r));
                this._tacAirCv = createPixelCanvas(aw, ah, (g) => {
                    g.fillStyle = 'rgba(255, 90, 90, 1)';
                    for (let r = r0; r < r0 + ah; r++) for (let c = c0; c < c0 + aw; c++)
                        if (inA(c, r) && (!inA(c - 1, r) || !inA(c + 1, r) || !inA(c, r - 1) || !inA(c, r + 1)) && ((c + r) % 3 !== 0)) g.fillRect(c - c0, r - r0, 1, 1);
                });
            }
            const p0 = this.tacW2S(c0 * T, r0 * T);
            ctx.globalAlpha = 0.75;
            ctx.drawImage(this._tacAirCv, Math.round(p0.x), Math.round(p0.y), Math.round(aw * z), Math.round(ah * z));
            ctx.globalAlpha = 1;
            ctx.font = `bold ${Math.max(10, Math.min(15, z * 2))}px VT323, monospace`;
            ctx.fillStyle = 'rgba(255, 123, 114, 0.95)';
            ctx.fillText('SAM AIRSPACE — AIRCRAFT ARE SHOT DOWN', Math.max(4, p0.x + 4), Math.max(14, Math.min(H - 6, p0.y + 12)));
        }
        // sector name
        ctx.font = `bold ${Math.max(11, Math.min(18, z * 2.4))}px VT323, monospace`;
        ctx.fillStyle = 'rgba(255, 209, 102, 0.9)';
        const lx = a.x + 4, ly = a.y + (b.y - a.y) * 0.5;
        ctx.fillText('NEW JERSEY SECTOR' + (this.tacShowRad !== false ? ' ☢' : ''), Math.max(4, lx), Math.max(14, Math.min(H - 6, ly)));
        // landmark (discovered only)
        const st = this.njState;
        if (st && st.labFound) {
            const L = NJ.lab, p = this.tacW2S((L.c + L.w / 2) * T, (L.r + L.h / 2) * T);
            ctx.fillStyle = '#79c0ff'; ctx.strokeStyle = '#07110c'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(p.x, p.y - 7); ctx.lineTo(p.x + 7, p.y); ctx.lineTo(p.x, p.y + 7); ctx.lineTo(p.x - 7, p.y); ctx.closePath(); ctx.fill(); ctx.stroke();
            if (z >= 2) { ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = '#a5d6ff'; ctx.fillText(L.name, p.x + 10, p.y + 4); }
        }
        ctx.restore();
    },
    // above-the-city overlay: the landmark tag once discovered (readable at any zoom)
    renderNjOverlay(ctx) {
        const NJ = this.njLayout(), st = this.njState;
        if (!NJ || !st || !st.labFound || st.swallowed) return;   // Main story: the lab is gone once the biomass is out
        const L = NJ.lab, x = (L.c + L.w / 2) * TILE_SIZE, y = L.r * TILE_SIZE - 30;
        if (!this.fxNearView(x, y, 200)) return;
        const z0 = this.cam.zoom || 1, fh = Math.round(Math.max(14, 14 / z0));
        ctx.font = `bold ${fh}px VT323, monospace`;
        const txt = '◆ ' + L.name;
        const w = ctx.measureText(txt).width;
        ctx.fillStyle = 'rgba(8, 14, 20, 0.8)'; ctx.fillRect(x - w / 2 - 5, y - fh + 1, w + 10, fh + 4);
        ctx.strokeStyle = '#79c0ff'; ctx.lineWidth = 1; ctx.strokeRect(x - w / 2 - 5, y - fh + 1, w + 10, fh + 4);
        ctx.fillStyle = '#a5d6ff'; ctx.fillText(txt, x - w / 2, y);
    },

    // ------------------------------------------------------------------ building art -----------------------------
    // roof textures of the island's structure kinds (called from paintStructRoof; W x H = the whole building)
    paintNjRoof(ctx, b, W, H, rnd, fill) {
        const R = b.roofCol, kind = b.kind;
        const seams = (step, col, vertical) => { if (vertical) for (let x = step; x < W; x += step) fill(col, x, 0, 1, H); else for (let y = step; y < H; y += step) fill(col, 0, y, W, 1); };
        const unit = (x, y, w, h) => { fill('#11161c', x + 1, y + 1, w, h); fill('#4b525c', x, y, w, h); fill('#6e7681', x, y, w, 1); fill('#22272e', x + 2, y + 2, w - 4, h - 4); };
        const rust = (n) => { for (let i = 0; i < n; i++) { ctx.globalAlpha = 0.4; fill('#7a4422', Math.floor(rnd() * (W - 8)), Math.floor(rnd() * (H - 5)), 3 + Math.floor(rnd() * 7), 2 + Math.floor(rnd() * 3)); ctx.globalAlpha = 1; } };
        if (kind === 'oiltank') {
            fill(v13Shade(R, -0.3), 0, 0, W, H);
            const cx = W / 2, cy = H / 2, rad = Math.min(W, H) / 2 - 2;
            ctx.fillStyle = v13Shade(R, -0.15); ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = R; ctx.beginPath(); ctx.arc(cx - 1, cy - 1, rad - 3, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = v13Shade(R, -0.2); ctx.lineWidth = 1;
            for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * (rad - 3), cy + Math.sin(a) * (rad - 3)); ctx.stroke(); }
            ctx.beginPath(); ctx.arc(cx, cy, rad * 0.55, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = v13Shade(R, 0.25); ctx.beginPath(); ctx.arc(cx - rad * 0.35, cy - rad * 0.35, rad * 0.3, 0, Math.PI * 2); ctx.fill();
            fill('#2d333b', cx - 3, cy - 3, 6, 6); fill('#c0392b', Math.round(cx + rad * 0.5), Math.round(cy - 2), 4, 4);
            for (let y = Math.round(cy); y < cy + rad - 2; y += 3) fill('#d8b62f', Math.round(cx + rad * 0.7), y, 3, 1);   // stair
            rust(3);
            return;
        }
        if (kind === 'refinery') {
            fill(v13Shade(R, -0.1), 0, 0, W, H);
            for (let y = 0; y < H; y += 4) for (let x = (y / 4) % 2 * 2; x < W; x += 4) fill(v13Shade(R, -0.22), x, y, 2, 2);   // grating
            for (let k = 0; k < 4; k++) {
                const cx = 16 + Math.floor(rnd() * (W - 32)), cy = 14 + Math.floor(rnd() * (H - 28)), r = 7 + Math.floor(rnd() * 6);
                ctx.fillStyle = '#11161c'; ctx.beginPath(); ctx.arc(cx + 2, cy + 2, r, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#7d858b'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#a2aab0'; ctx.beginPath(); ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.45, 0, Math.PI * 2); ctx.fill();
                fill('#2d333b', cx - 1, cy - 1, 3, 3);
            }
            for (let y = 10; y < H - 6; y += 18) { fill('#565d63', 4, y, W - 8, 3); fill('#7a4422', 4 + Math.floor(rnd() * (W - 12)), y, 4, 3); }
            fill('#1b1d1e', W - 14, 6, 6, 6); fill('#d9541e', W - 12, 5, 2, 2);   // flare stack
            rust(5);
            return;
        }
        if (kind === 'hangar') {
            // barrel-vault roof: bands lighter toward the ridge, skylight strip, tie-downs
            for (let y = 0; y < H; y++) { const k = 1 - Math.abs(y - H / 2) / (H / 2); fill(v13Shade(R, -0.2 + k * 0.28), 0, y, W, 1); }
            seams(6, v13Shade(R, -0.25), true);
            fill('#1b2733', 8, Math.floor(H / 2) - 2, W - 16, 4); ctx.globalAlpha = 0.35; fill('#58a6ff', 8, Math.floor(H / 2) - 2, W - 16, 4); ctx.globalAlpha = 1;
            rust(6);
            ctx.globalAlpha = 0.55; fill('#0d0e10', Math.floor(rnd() * (W - 30)), Math.floor(rnd() * (H - 20)), 18, 12); ctx.globalAlpha = 1;   // a burnt-through panel
            return;
        }
        if (kind === 'bunker') {
            // earth-covered: scrub on a mound, a concrete lip, vent stacks
            fill('#3a3a22', 0, 0, W, H);
            for (let i = 0; i < W * H / 10; i++) fill(['#45452a', '#30301c', '#4f4c2b'][Math.floor(rnd() * 3)], Math.floor(rnd() * W), Math.floor(rnd() * H), 2, 1);
            fill(v13Shade(R, -0.1), 0, H - 6, W, 6); fill(v13Shade(R, 0.1), 0, H - 6, W, 1);
            unit(Math.floor(W / 2) - 4, 8, 8, 8);
            return;
        }
        if (kind === 'milwall') {
            fill(R, 0, 0, W, H);
            for (let x = 0; x < W; x += 8) fill(v13Shade(R, -0.18), x, 0, 1, H);
            ctx.strokeStyle = '#a8b0b6'; ctx.lineWidth = 1; ctx.beginPath();
            for (let x = 0; x <= W; x += 4) ctx.lineTo(x, H / 2 + ((x / 4) % 2 ? -3 : 3));
            ctx.stroke();   // razor wire
            return;
        }
        if (kind === 'lab' || kind === 'labwing' || kind === 'labsupport') {
            fill(v13Shade(R, -0.05), 0, 0, W, H);
            seams(16, v13Shade(R, -0.14), true); seams(16, v13Shade(R, -0.14), false);
            if (kind === 'lab') {
                // the central glass atrium, a sealed quarantine hatch, a mechanical core, solar arrays, antenna mast
                const ax = Math.floor(W * 0.28), ay = Math.floor(H * 0.2), aw = Math.floor(W * 0.44), ah = Math.floor(H * 0.6);
                fill('#0d1620', ax - 2, ay - 2, aw + 4, ah + 4);
                fill('#1b3346', ax, ay, aw, ah);
                for (let x = ax; x < ax + aw; x += 8) fill('#3a6b8c', x, ay, 1, ah);
                for (let y = ay; y < ay + ah; y += 8) fill('#3a6b8c', ax, y, aw, 1);
                ctx.globalAlpha = 0.25; fill('#a5d6ff', ax + 2, ay + 2, Math.floor(aw / 3), Math.floor(ah / 2)); ctx.globalAlpha = 1;
                const hx = Math.floor(W * 0.12), hy = Math.floor(H * 0.55), hr = 11;
                ctx.fillStyle = '#151515'; ctx.beginPath(); ctx.arc(hx, hy, hr + 2, 0, Math.PI * 2); ctx.fill();
                for (let k = 0; k < 12; k++) { ctx.fillStyle = k % 2 ? '#151515' : '#d8b62f'; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.arc(hx, hy, hr, k * Math.PI / 6, (k + 1) * Math.PI / 6); ctx.fill(); }
                ctx.fillStyle = '#5b6266'; ctx.beginPath(); ctx.arc(hx, hy, hr - 4, 0, Math.PI * 2); ctx.fill();
                fill('#2d333b', hx - 1, hy - 5, 2, 10); fill('#2d333b', hx - 5, hy - 1, 10, 2);
                for (let k = 0; k < 3; k++) { const px = Math.floor(W * 0.78) + (k % 2) * 16, py = 12 + k * 22; fill('#11161c', px + 1, py + 1, 14, 18); fill('#1e3a5f', px, py, 14, 18); for (let yy = py + 2; yy < py + 18; yy += 4) fill('#2f5c8f', px + 1, yy, 12, 1); }
                unit(Math.floor(W * 0.05), 10, 22, 16);
                fill('#8b949e', W - 8, 4, 1, 16); fill('#f85149', W - 8, 3, 1, 1);
                // quarantine stripes along the parapet
                for (let x = 2; x < W - 2; x += 8) { fill('#d8b62f', x, 2, 4, 2); fill('#151515', x + 4, 2, 4, 2); }
            } else if (kind === 'labwing') {
                for (let y = 8; y < H - 6; y += 14) { fill('#1b3346', 6, y, W - 12, 5); for (let x = 8; x < W - 8; x += 6) fill('#3a6b8c', x, y, 1, 5); }
                unit(W - 22, H - 18, 14, 12);
            } else {
                for (let k = 0; k < 3; k++) { const cx = 14 + k * Math.floor((W - 28) / 2), cy = Math.floor(H / 2); ctx.fillStyle = '#11161c'; ctx.beginPath(); ctx.arc(cx + 2, cy + 2, 9, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#6b7378'; ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#1f2328'; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill(); }
                fill('#565d63', 4, 4, W - 8, 2);
            }
            return;
        }
        // barracks / warehouses / command / comms / guard posts / pump houses: olive or rusty decks with detail
        if (kind === 'milbarracks' || kind === 'milhq') {
            fill(v13Shade(R, 0.06), 0, 0, W, Math.floor(H / 2)); fill(v13Shade(R, -0.08), 0, Math.floor(H / 2), W, H - Math.floor(H / 2));   // pitched roof
            fill(v13Shade(R, 0.2), 0, Math.floor(H / 2) - 1, W, 1);
            seams(10, v13Shade(R, -0.18), true);
            for (let x = 10; x < W - 10; x += 28) unit(x, 6, 8, 6);
            if (kind === 'milhq') { fill('#8b949e', W - 10, 4, 1, 18); fill('#8b949e', W - 16, 6, 1, 12); fill('#f85149', W - 10, 3, 1, 1); }
            rust(3);
            return;
        }
        if (kind === 'comms') {
            fill(R, 0, 0, W, H);
            for (let k = 0; k < 2; k++) { const cx = 14 + k * (W - 28), cy = 14 + k * (H - 28); ctx.fillStyle = '#11161c'; ctx.beginPath(); ctx.arc(cx + 2, cy + 2, 10, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#c9d1d9'; ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#8b949e'; ctx.beginPath(); ctx.arc(cx + 2, cy + 2, 6, 0, Math.PI * 2); ctx.fill(); fill('#57606a', cx, cy - 1, 2, 2); }
            fill('#8b949e', Math.floor(W / 2), 6, 1, H - 12); fill('#f85149', Math.floor(W / 2), 5, 1, 1);
            return;
        }
        fill(R, 0, 0, W, H);
        seams(3, v13Shade(R, -0.1), true);
        if (kind === 'guardpost') { for (let x = 2; x < W - 2; x += 6) { fill('#7d6e4c', x, 1, 5, 3); fill('#7d6e4c', x, H - 4, 5, 3); } unit(Math.floor(W / 2) - 4, Math.floor(H / 2) - 4, 8, 8); return; }
        if (kind === 'pumphouse') { unit(6, 6, 12, 10); fill('#4f5559', 0, Math.floor(H / 2), W, 3); fill('#7a4422', Math.floor(W / 2), Math.floor(H / 2), 3, 3); rust(3); return; }
        for (let x = 12; x < W - 12; x += 22) unit(x, 8, 10, 8);   // milwarehouse
        rust(5);
    },
    // street-side facade strip of the island's kinds
    paintNjFacade(ctx, b, x, y, w, h, gx, rnd, fill) {
        const wall = b.wallCol, kind = b.kind;
        fill(wall, x, y, w, h);
        if (h < 3) return;
        if (kind === 'oiltank') {
            for (let xx = x; xx < x + w; xx++) { const f = ((gx + xx - x) % b.pxW) / b.pxW; fill(v13Shade(wall, 0.18 - Math.abs(f - 0.35) * 0.6), xx, y, 1, h); }
            for (let yy = y + 3; yy < y + h; yy += 4) fill(v13Shade(wall, -0.2), x, yy, w, 1);
            return;
        }
        if (kind === 'hangar') {
            fill(v13Shade(wall, -0.15), x, y, w, h);
            for (let yy = y + 1; yy < y + h; yy += 2) fill(v13Shade(wall, -0.28), x, yy, w, 1);   // the huge sliding door
            if ((gx / TILE_SIZE) % 3 === 0) fill('#0d0f12', x + 4, y + Math.floor(h / 3), 8, h - Math.floor(h / 3));   // a door left ajar
            return;
        }
        if (kind === 'lab' || kind === 'labwing' || kind === 'labsupport') {
            for (let yy = y + 1; yy < y + h - 1; yy += 4) {
                fill(v13Shade(wall, 0.15), x, yy - 1, w, 1);
                for (let xx = x; xx < x + w; xx += 4) { const r = rnd(); fill(r < 0.06 ? 'rgba(126, 231, 135, 0.4)' : (r < 0.25 ? '#050709' : '#1d3a52'), xx + 1, yy, 3, 2); }
            }
            if (h >= 6) { fill('#d8b62f', x, y + h - 2, w, 1); for (let xx = x; xx < x + w; xx += 6) fill('#151515', xx, y + h - 2, 3, 1); }
            return;
        }
        if (kind === 'bunker' || kind === 'milwall') {
            for (let xx = x; xx < x + w; xx += 8) fill(v13Shade(wall, -0.18), xx, y, 1, h);
            if (kind === 'bunker' && h >= 4) fill('#050709', x + 6, y + 1, w - 12, 2);   // firing slit
            return;
        }
        // military default: small barred windows, stencilled numbers, grime
        for (let yy = y + 1; yy < y + h - 2; yy += 5) for (let xx = x + 3; xx < x + w - 3; xx += 8) { fill(rnd() < 0.2 ? '#050709' : '#1b1f17', xx, yy, 4, 3); fill(v13Shade(wall, -0.3), xx + 1, yy, 1, 3); }
        if (rnd() < 0.3 && h >= 5) fill('#c9c39a', x + 4 + Math.floor(rnd() * Math.max(1, w - 10)), y + 1, 5, 2);
        for (let i = 0; i < 2; i++) { ctx.globalAlpha = 0.3; fill('#0d1117', x + Math.floor(rnd() * w), y, 1, Math.max(1, Math.floor(h * 0.6))); ctx.globalAlpha = 1; }
    }
});
