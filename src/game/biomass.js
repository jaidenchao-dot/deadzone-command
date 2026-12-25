'use strict';
// =====================================================================================================================
// The containment breach & the biomass hive (owner request "main storyline missions" — code tagged `// Story (biomass)`)
// ---------------------------------------------------------------------------------------------------------------------
// OPEN CONTAINMENT in the Locked Laboratory (nj-lab.js) → `startLabBreach`:
//   CUTSCENE (`this.cutscene`, real time, `tickCutscene` from loop; the simulation waits): the camera locks on the lab,
//   letterbox + captions (`#cutscene`), the reactor goes up like an atomic bomb (a VISUAL atomic blast record —
//   `done: true`, so it damages nothing — plus the surrounding city blocks wrecked within a per-frame budget), the
//   biomass breaks out: every player troop / vehicle within LAB.swallowR of the laboratory is swallowed (only now, as it
//   emerges), the creep spreads from the crater, the heart appears, "STAGE TWO". SKIP (or Enter) jumps to the end.
//   THEN: a Bloodmoon (random-events.js) and PHASE TWO of the story.
// THE BIOMASS (`this.biomass`, saved; the creep grid itself is `_bioCells`, a Uint8Array saved as a run-length string):
//   • the HEART (`hive_biomass`, `biomass: true`) stands where the lab's doors were — invulnerable for now (stage two is
//     the owner's to design) and births infected like a hive (own cap, never New York's surges: `njHive`);
//   • GROWTHS (`hive_biomass_node`, `biomassNode: true`, 2400 HP) sprout on the edge of the creep every BIOMASS.nodeEvery
//     s — each one carries the creep BIOMASS.nodeReach tiles further, so it spreads for ever unless growths are killed;
//   • the creep only grows on open ground within reach of the heart or a growth; killing a growth lets the creep it alone
//     supported wither; heavy explosions and napalm burn creep away (it grows back if still supported);
//   • on the creep: the player's ground troops / vehicles are slowed (×BIOMASS.slow) and lose health, structures are
//     slowly eaten, the infected heal, nothing can be built.
// =====================================================================================================================
const BIOMASS = {
    heartR: 40, heartHp: 90000,
    heartReach: 22, nodeReach: 12,          // tiles of creep each source supports
    nodeHp: 2400, nodeR: 26,
    nodeEvery: 55, nodeMax: 80, nodeGap: 9, // s between growths, cap, min tiles between sources
    tick: 0.5,                              // s between growth / effect passes
    growBase: 5, growPerNode: 0.6,          // cells added per tick (+ per growth)
    decayPer: 8,                            // unsupported cells withering per tick
    seedR: 11,                              // tiles of creep at the breach
    unitFrac: 0.012, vehFrac: 0.005, bldFrac: 0.004, zHeal: 0.015,   // per second (fractions of max HP)
    slow: 0.65,
    burnShare: 0.6,                         // share of an explosion's radius that burns creep away
    heartPool: ['runner', 'walker', 'runner', 'brute', 'stalker'], heartInterval: 11,
    warnEvery: 25
};
const BREACH_CUT = { dur: 17, blastAt: 2.6, swallowAt: 5.2, heartAt: 6.5, growTo: 12, bannerAt: 12.5, blastR: 1100, wreckR: 720, buildsPerTick: 12 };
const BREACH_CAPTIONS = [
    { at: 0, cap: 'MERIDIAN LABORATORY · LOCKED LABORATORY', sub: 'Blast doors opening…' },
    { at: 1.3, cap: 'CONTAINMENT FIELD COLLAPSING', sub: 'REACTOR COOLANT PRESSURE CRITICAL' },
    { at: 2.6, cap: '', sub: '' },
    { at: 5.2, cap: 'SOMETHING IS COMING OUT OF THE CRATER', sub: 'Every unit near the laboratory is lost' },
    { at: 8.4, cap: 'THE BIOMASS IS LOOSE', sub: 'It is spreading over New Jersey' }
];
Object.assign(HIVE_ARCHETYPES, {
    hive_biomass: { name: 'The Meridian Biomass', hp: BIOMASS.heartHp, radius: BIOMASS.heartR, spawnInterval: BIOMASS.heartInterval, spawnPool: BIOMASS.heartPool,
        desc: 'The host colony of the Meridian strain, broken out of the laboratory vault. It spreads a living creep over the ground and calls every infected to it. Nothing you have can hurt its heart — yet.' },
    hive_biomass_node: { name: 'Biomass Growth', hp: BIOMASS.nodeHp, radius: BIOMASS.nodeR, spawnInterval: 1e9, spawnPool: ['walker'],
        desc: 'A pulsing growth on the edge of the biomass. It carries the creep further. Destroy it and the creep it fed withers.' }
});

defineGameMethods({
    // ================================================================== the breach ==============================
    startLabBreach() {
        const L = this.labInfo(), N = this.njState;
        if (!L || !N || N.breached) return false;
        N.breached = Math.max(1, Math.round(this.elapsedTime));
        N.breachStage = 'cutscene';
        this.closeLabModal(true);
        this.cancelPendingAction();
        if (this.closeConfirmDialog) this.closeConfirmDialog();
        // the story: the vault is open whatever part we were in (the last mission's Bloodmoon part follows)
        const S = this.storyState(), li = STORY_MISSIONS.findIndex(m => m.id === 'lab');
        if (li >= 0 && S.mi <= li) {
            const bi = STORY_MISSIONS[li].stages.findIndex(s => s.k === 'breach');
            if (S.mi < li || S.st < bi) {
                S.done = STORY_MISSIONS.slice(0, li).map(m => m.id);
                S.mi = li; S.st = bi; S.d = { at0: Math.round(this.elapsedTime * 10) / 10 }; S.retryAt = null;
            }
        }
        S.phase = 2;
        // the cutscene: the camera on the lab, the simulation waits
        this._csCam = { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom };
        this.cutscene = { t: 0, x: L.door.x, y: L.door.y, blast: false, swallowed: false, heart: false, banner: false, cap: -1, q: null };
        this.selectedIds.clear();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        this.setZoom(0.5);
        this.panCameraToWorld(L.x, L.y + 120);
        this.buildCutsceneDom();
        sfx.playRadioAck('alert');
        return true;
    },
    // real time, from loop (also while paused — the cutscene is not part of the simulation)
    tickCutscene(dt) {
        const C = this.cutscene;
        if (!C) return;
        if (!this.running || this.homeOpen) return;
        const t0 = C.t;
        C.t += dt;
        const t = C.t, B = BREACH_CUT;
        const L = this.labInfo();
        if (L) this.panCameraToWorld(L.x, L.y + 120);
        // alarms
        for (const a of [0.7, 1.4, 2.1]) if (t0 < a && t >= a) sfx.playRadioAck('alert');
        if (t >= 1.3 && t < B.blastAt) this.addShake(0.6, C.x, C.y);
        // the reactor goes up (a visual atomic blast) and the blocks around the lab are wrecked
        if (!C.blast && t >= B.blastAt) {
            C.blast = true;
            if (!this.atomicBlasts) this.atomicBlasts = [];
            const bl = { x: Math.round(L ? L.x : C.x), y: Math.round(L ? L.y : C.y), R: B.blastR, t: 0, fr: B.blastR, fb: B.blastR, bomberId: null, seed: (Math.random() * 1e9) >>> 0, done: true, breach: true };
            this.atomicBlasts.push(bl);
            C.blastRec = bl;
            sfx.playExplosion(2.4, 'missile');
            setTimeout(() => { try { sfx.playExplosion(1.8, 'missile'); } catch (e) {} }, 380);
            this.addShake(3.2, bl.x, bl.y);
            this.decals.push({ x: bl.x, y: bl.y + 60, radius: 220, color: 'rgba(10, 10, 9, 0.78)', k: 'cr', m: 'soil', v: 2 });
            while (this.decals.length > 140) this.decals.shift();
            C.q = this.breachWreckList(bl.x, bl.y, B.wreckR);
        }
        if (C.blastRec) C.blastRec.t += dt;   // the simulation (updateAtomicBlasts) waits: the cloud is advanced here
        if (C.q && C.q.length) {
            for (let n = 0; n < B.buildsPerTick && C.q.length; n++) { const s = C.q.shift(); this.blastStructure(s, C.blastRec.x, C.blastRec.y, B.wreckR, ATOMIC.structDmg); }
        }
        // the biomass breaks out
        if (!C.swallowed && t >= B.swallowAt) this.breachEmerge();
        if (C.swallowed) {
            C.reveal = (BIOMASS.seedR + 2) * TILE_SIZE * Math.min(1, (t - B.swallowAt) / (B.growTo - B.swallowAt));
            if (((t * 2) | 0) !== ((t0 * 2) | 0) && t < B.growTo) sfx.playZombieGroan();
        }
        if (!C.heart && t >= B.heartAt) { C.heart = true; this.addShake(1.4, C.x, C.y); }
        if (!C.banner && t >= B.bannerAt) { C.banner = true; sfx.playRadioAck('alert'); }
        this.refreshCutsceneDom();
        if (t >= B.dur) this.endCutscene();
    },
    // city buildings around the lab, nearest first (wrecked during the cutscene, a few per frame)
    breachWreckList(x, y, R) {
        const T = TILE_SIZE, out = [], seen = new Set(), idx = this.structIndex ? this.structIndex() : null;
        if (!idx) return out;
        const c0 = Math.floor((x - R) / T), c1 = Math.floor((x + R) / T), r0 = Math.floor((y - R) / T), r1 = Math.floor((y + R) / T);
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
            const s = idx.get(r * MAP_COLS + c);
            if (!s || seen.has(s)) continue;
            seen.add(s);
            out.push({ s, d: Math.hypot((s.c + s.w / 2) * T - x, (s.r + s.h / 2) * T - y) });
        }
        out.sort((a, b) => a.d - b.d);
        return out.map(o => o.s);
    },
    // the moment it emerges: troops near the lab are swallowed, the creep and the heart appear
    breachEmerge() {
        const C = this.cutscene, N = this.njState, L = this.labInfo();
        if (C) C.swallowed = true;
        if (N.swallowed) return;
        N.swallowed = true;
        const cx = L ? L.x : this.biomass.hx, cy = L ? L.y : this.biomass.hy;
        if (C && C.q) { for (const s of C.q) this.blastStructure(s, C.blastRec.x, C.blastRec.y, BREACH_CUT.wreckR, ATOMIC.structDmg); C.q = null; }
        // the laboratory itself becomes the hive: its main block (core included) caves in and the heart rises out of it
        this.labCollapseMain(true);
        // swallowed: vehicles first (their passengers die with them), then everyone left inside the radius
        let lost = 0;
        const inside = (e) => Math.hypot(e.x - cx, e.y - cy) <= LAB.swallowR + (e.radius || 0);
        for (const pass of ['vehicle', 'unit', 'droid']) {
            for (const e of this.entities.slice()) {
                if (e.faction !== 'player' || e.category !== pass || e._removed || !(e.hp > 0) || !inside(e)) continue;
                if (e.isAir && !e.landed) continue;   // aircraft aloft are above it
                if (e.passengers && e.passengers.length) { lost += e.passengers.length; e.passengers = []; }
                this.killEntity(e, 'biomass'); lost++;
            }
        }
        // structures in the blast are badly damaged (the creep finishes the job)
        for (const e of this.entities) if (e.faction === 'player' && e.category === 'building' && !e.railFlat && !e._removed && e.hp > 0 && inside(e)) this.damageEntity(e, e.maxHp * 0.6, 'biomass');
        this.recalcPopulation();
        this.createBiomass(cx, cy);
        if (lost) this.showRadio(`☣ ${lost} UNIT${lost > 1 ? 'S WERE' : ' WAS'} SWALLOWED BY THE BIOMASS AT THE LABORATORY.`);
        N.swallowLost = lost;
    },
    // the lab's main block loses its indestructible core and every section falls (also re-applied after loading)
    labCollapseMain(fx) {
        for (const b of this.cityStructures || []) {
            if (b.landmark !== NJ_LAB_ID) continue;
            b.core = null;
            if (!fx) continue;
            const cells = this.structCells(b);
            for (let i = 0; i < b.w * b.h; i++) if (cells[i] > 0) this.destroyStructCell(b, i, (b.c + b.w / 2) * TILE_SIZE, (b.r + b.h / 2) * TILE_SIZE, i % 3 === 0);
        }
    },
    endCutscene() {
        const C = this.cutscene;
        if (!C) return;
        if (!C.blast) { C.t = BREACH_CUT.blastAt; this.tickCutscene(0); }
        if (C.blastRec && C.blastRec.t < BREACH_CUT.dur - BREACH_CUT.blastAt) C.blastRec.t = BREACH_CUT.dur - BREACH_CUT.blastAt;
        if (!this.njState.swallowed) this.breachEmerge();
        this.cutscene = null;
        this.removeCutsceneDom();
        if (this._csCam) { this.cam.zoom = this._csCam.zoom; this._csCam = null; }
        this.finishBreach();
    },
    // after the cutscene (or straight away when a save was made in the middle of it): Bloodmoon + phase two
    finishBreach() {
        const N = this.njState;
        if (!N || N.breachStage === 'done') return;
        N.breachStage = 'done';
        if (!this.biomass) this.createBiomass(this.labInfo() ? this.labInfo().door.x : 0, this.labInfo() ? this.labInfo().door.y : 0);
        if (this.randomEvents && this.randomEvents.active) this.forceEndRandomEvent();
        if (this.randomEvents) { this.randomEvents.active = null; this.startRandomEvent('bloodmoon', true); }
        this.playDialogue('st_breach');
        const B = this.biomass;
        this.notify({ topic: 'story', key: 'story_breach', title: 'CONTAINMENT BREACH — STAGE TWO', x: B ? B.hx : null, y: B ? B.hy : null,
            text: 'The laboratory is gone. The Meridian Biomass broke out of the vault, swallowed everything near it and is spreading over New Jersey. A Bloodmoon follows: hold the base.',
            sub: 'Destroy Biomass Growths to stop the creep from spreading. Its heart cannot be harmed — new orders will follow.' });
        this.archiveDataLog('msg_story', 'CONTAINMENT BREACH', ['The Locked Laboratory was opened. The reactor exploded and the biomass broke out of containment.', 'Stage two of the war has begun.']);
        const hq = this.evBase();
        if (hq) this.panCameraToWorld(hq.x, hq.y);
        this._stSig = null;
    },
    // ---- the cutscene's DOM (letterbox, captions, banner, SKIP) ----
    buildCutsceneDom() {
        const wrap = document.getElementById('game-wrapper');
        if (!wrap) return;
        let el = document.getElementById('cutscene');
        if (!el) {
            el = document.createElement('div'); el.id = 'cutscene';
            el.innerHTML = '<div class="cs-bar top"></div><div class="cs-bar bot"></div><div class="cs-cap"><div class="cs-t"></div><div class="cs-s"></div></div><div class="cs-banner"><div class="cs-b1">STAGE TWO</div><div class="cs-b2">CONTAINMENT BREACH</div></div><button type="button" class="cs-skip">SKIP [ENTER]</button>';
            wrap.appendChild(el);
            el.querySelector('.cs-skip').addEventListener('click', (e) => { e.stopPropagation(); this.skipCutscene(); });
            el.addEventListener('mousedown', (e) => e.stopPropagation());
            el.addEventListener('contextmenu', (e) => e.preventDefault());
        }
        el.style.display = 'block';
        el.classList.remove('banner');
        this._csEl = el; this._csCap = -2;
    },
    refreshCutsceneDom() {
        const el = this._csEl, C = this.cutscene;
        if (!el || !C) return;
        let k = -1;
        for (let i = 0; i < BREACH_CAPTIONS.length; i++) if (C.t >= BREACH_CAPTIONS[i].at) k = i;
        if (k !== this._csCap) {
            this._csCap = k;
            const c = BREACH_CAPTIONS[k] || { cap: '', sub: '' };
            el.querySelector('.cs-t').textContent = c.cap;
            el.querySelector('.cs-s').textContent = c.sub;
            el.querySelector('.cs-cap').classList.toggle('off', !c.cap);
        }
        el.classList.toggle('banner', !!C.banner);
    },
    removeCutsceneDom() {
        const el = document.getElementById('cutscene');
        if (el) el.style.display = 'none';
        this._csEl = null;
    },
    skipCutscene() { if (this.cutscene) { sfx.playRadioAck('select'); this.endCutscene(); } },
    // new game / main menu: no cutscene, no biomass
    resetBiomass() {
        this.cutscene = null; this._csCam = null;
        this.removeCutsceneDom();
        this.biomass = null;
        this._bioCells = null; this._bioSup = null; this._bioEdge = null; this._bioDecay = null; this._bioSrcSig = null; this._bioMini = null; this._bioT = 0;
    },

    // ================================================================== the biomass =============================
    createBiomass(x, y) {
        if (this.biomass && this._bioCells) return;
        const T = TILE_SIZE;
        const t = this.findOpenTileNear(Math.floor(x / T), Math.floor(y / T), 10);
        const hx = t ? t.c * T + 16 : x, hy = t ? t.r * T + 16 : y;
        const heart = this.createHive(hx, hy, 'hive_biomass', 'THE MERIDIAN BIOMASS');
        Object.assign(heart, { biomass: true, njHive: true });
        this.biomassRemember(heart);   // everyone saw it come out
        this.biomass = { v: 1, hx, hy, heartId: heart.id, born: Math.round(this.elapsedTime), nextNodeAt: this.elapsedTime + BIOMASS.nodeEvery * 0.6, n: 0, ver: 0, rle: '' };
        this._bioCells = new Uint8Array(MAP_COLS * MAP_ROWS);
        this._bioSrcSig = null;
        this.biomassSupport(true);
        // the seed: open ground around the crater
        const R = BIOMASS.seedR, c0 = Math.floor(hx / T), r0 = Math.floor(hy / T);
        for (let r = r0 - R; r <= r0 + R; r++) for (let c = c0 - R; c <= c0 + R; c++) {
            const d = Math.hypot(c - c0, r - r0);
            if (d > R - (v13Hash(c, r, 5) % 3)) continue;
            if (this.biomassGrowOk(c, r)) this.biomassAdd(c, r);
        }
        this.biomassRebuildEdge();
    },
    biomassNodeCount() { let n = 0; for (const e of this.entities) if (e.biomassNode && !e._removed) n++; return n; },
    biomassCellCount() { return this.biomass ? this.biomass.n || 0 : 0; },
    biomassHeart() { const B = this.biomass; return B ? this.getEntityById(B.heartId) : null; },
    // the sources of the creep: the heart + every living growth
    biomassSources() {
        const out = [], B = this.biomass;
        if (!B) return out;
        out.push({ x: B.hx, y: B.hy, reach: BIOMASS.heartReach });
        for (const e of this.entities) if (e.biomassNode && !e._removed && e.hp > 0) out.push({ x: e.x, y: e.y, reach: BIOMASS.nodeReach, id: e.id });
        return out;
    },
    // which cells the sources support (recomputed when a source appears / dies); unsupported creep withers
    biomassSupport(force = false) {
        const src = this.biomassSources();
        const sig = src.map(s => s.id || 'h').join(',');
        if (!force && sig === this._bioSrcSig && this._bioSup) return false;
        this._bioSrcSig = sig;
        const sup = this._bioSup && this._bioSup.length === MAP_COLS * MAP_ROWS ? this._bioSup.fill(0) : new Uint8Array(MAP_COLS * MAP_ROWS);
        const T = TILE_SIZE;
        for (const s of src) {
            const c0 = Math.floor(s.x / T), r0 = Math.floor(s.y / T), R = s.reach;
            for (let r = Math.max(0, r0 - R); r <= Math.min(MAP_ROWS - 1, r0 + R); r++) for (let c = Math.max(0, c0 - R); c <= Math.min(MAP_COLS - 1, c0 + R); c++) {
                if ((c - c0) * (c - c0) + (r - r0) * (r - r0) <= R * R) sup[r * MAP_COLS + c] = 1;
            }
        }
        this._bioSup = sup;
        // creep outside the support withers (a few cells per tick)
        const cells = this._bioCells, dec = [];
        if (cells) for (let i = 0; i < cells.length; i++) if (cells[i] && !sup[i]) dec.push(i);
        for (let i = dec.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const tmp = dec[i]; dec[i] = dec[j]; dec[j] = tmp; }
        this._bioDecay = dec;
        this.biomassRebuildEdge();
        return true;
    },
    biomassGrowOk(c, r) {
        if (c < 2 || r < 2 || c >= MAP_COLS - 2 || r >= MAP_ROWS - 2) return false;
        if (!this.isTileOpen(c, r)) return false;
        const t = this.terrain && this.terrain[r] ? this.terrain[r][c] : null;
        return t !== 'water' && t !== 'mainland' && t !== 'checkpoint';
    },
    biomassAdd(c, r) {
        const i = r * MAP_COLS + c, cells = this._bioCells;
        if (!cells || cells[i]) return false;
        cells[i] = 1;
        this.biomass.n = (this.biomass.n || 0) + 1;
        this.biomass.ver = (this.biomass.ver || 0) + 1;
        if (this._bioEdge) this._bioEdge.push(i);
        return true;
    },
    biomassClear(i) {
        const cells = this._bioCells;
        if (!cells || !cells[i]) return false;
        cells[i] = 0;
        this.biomass.n = Math.max(0, (this.biomass.n || 0) - 1);
        this.biomass.ver = (this.biomass.ver || 0) + 1;
        // the creep cells beside it may grow back into it
        if (this._bioEdge) { const c = i % MAP_COLS, r = (i / MAP_COLS) | 0; for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = (r + dr) * MAP_COLS + c + dc; if (cells[j]) this._bioEdge.push(j); } }
        return true;
    },
    // every creep cell that has room to grow beside it
    biomassRebuildEdge() {
        const cells = this._bioCells, sup = this._bioSup, out = [];
        if (!cells) { this._bioEdge = out; return; }
        for (let i = 0; i < cells.length; i++) {
            if (!cells[i]) continue;
            const c = i % MAP_COLS, r = (i / MAP_COLS) | 0;
            if ((!cells[i + 1] && c + 1 < MAP_COLS && sup && sup[i + 1]) || (!cells[i - 1] && c > 0 && sup && sup[i - 1]) ||
                (r + 1 < MAP_ROWS && !cells[i + MAP_COLS] && sup && sup[i + MAP_COLS]) || (r > 0 && !cells[i - MAP_COLS] && sup && sup[i - MAP_COLS])) out.push(i);
        }
        this._bioEdge = out;
    },
    onBiomassAt(x, y) {
        const cells = this._bioCells;
        if (!cells) return false;
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        return c >= 0 && r >= 0 && c < MAP_COLS && r < MAP_ROWS && cells[r * MAP_COLS + c] === 1;
    },
    // movement-physics.js: player ground forces wade through it
    biomassSpeedMult(ent) {
        if (!this._bioCells || ent.faction !== 'player' || (ent.isAir && !ent.landed) || ent.category === 'zombie') return 1;
        return this.onBiomassAt(ent.x, ent.y) ? BIOMASS.slow : 1;
    },
    // construction-economy.js: nothing is built on the creep
    biomassBlocksTile(c, r) { const cells = this._bioCells; return !!cells && cells[r * MAP_COLS + c] === 1; },
    // heavy explosions / napalm burn it away (it grows back while a source supports it)
    biomassBurn(x, y, R) {
        const cells = this._bioCells;
        if (!cells || !this.biomass || !(R > 0)) return 0;
        const T = TILE_SIZE, rr = Math.max(0.6, (R * BIOMASS.burnShare) / T), c0 = Math.floor(x / T), r0 = Math.floor(y / T);
        let n = 0;
        for (let r = Math.floor(r0 - rr); r <= Math.ceil(r0 + rr); r++) for (let c = Math.floor(c0 - rr); c <= Math.ceil(c0 + rr); c++) {
            if (r < 0 || c < 0 || r >= MAP_ROWS || c >= MAP_COLS || Math.hypot(c - c0, r - r0) > rr) continue;
            if (this.biomassClear(r * MAP_COLS + c)) n++;
        }
        return n;
    },

    // ---- per tick (from updateSimulation) ----
    updateBiomass(dt) {
        const B = this.biomass;
        if (!B || !this._bioCells || this.cutscene) return;
        this._bioT = (this._bioT || 0) - dt;
        if (this._bioT > 0) return;
        this._bioT = BIOMASS.tick;
        const heart = this.biomassHeart();
        if (heart) { heart.hp = heart.maxHp; B.hx = heart.x; B.hy = heart.y; }
        this.biomassSupport(false);
        // growth: a quota of new cells from the edge list (cells without room left drop out of it)
        const nodes = this.biomassNodeCount();
        let quota = Math.round(BIOMASS.growBase + nodes * BIOMASS.growPerNode), tries = quota * 10;
        const E = this._bioEdge || [], cells = this._bioCells, sup = this._bioSup;
        while (quota > 0 && tries-- > 0 && E.length) {
            const k = Math.floor(Math.random() * E.length), i = E[k];
            const c = i % MAP_COLS, r = (i / MAP_COLS) | 0;
            const opts = [];
            for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nc = c + dc, nr = r + dr, j = nr * MAP_COLS + nc;
                if (nc < 0 || nr < 0 || nc >= MAP_COLS || nr >= MAP_ROWS || cells[j] || !sup[j] || !this.biomassGrowOk(nc, nr)) continue;
                opts.push([nc, nr]);
            }
            if (!cells[i] || !opts.length) { E[k] = E[E.length - 1]; E.pop(); continue; }
            const o = opts[Math.floor(Math.random() * opts.length)];
            this.biomassAdd(o[0], o[1]); quota--;
        }
        // withering where nothing supports it any more
        const D = this._bioDecay;
        for (let n = 0; n < BIOMASS.decayPer && D && D.length; n++) { const i = D.pop(); if (!sup[i]) this.biomassClear(i); }
        // a new growth on the edge
        if (this.elapsedTime >= (B.nextNodeAt || 0)) {
            B.nextNodeAt = this.elapsedTime + BIOMASS.nodeEvery * (0.8 + Math.random() * 0.4);
            if (nodes < BIOMASS.nodeMax) this.sproutBiomassNode();
        }
        this.biomassEffects();
    },
    // the heart (seen in the cutscene) and each growth (reported by radio with its grid) are remembered like a sighted structure
    biomassRemember(e) {
        if (!e || !this.knownStructures) return;
        const snap = Object.assign({}, e);
        snap.isGhost = true; snap.muzzleFlash = 0; snap.recoilAt = null;
        this.knownStructures.set(e.id, snap);
    },
    sproutBiomassNode() {
        const E = this._bioEdge, src = this.biomassSources(), T = TILE_SIZE;
        if (!E || !E.length) return null;
        let best = null, bd = -1;
        for (let k = 0; k < 50; k++) {
            const i = E[Math.floor(Math.random() * E.length)], c = i % MAP_COLS, r = (i / MAP_COLS) | 0;
            if (!this.isTileOpen(c, r)) continue;
            const x = c * T + 16, y = r * T + 16;
            let md = Infinity;
            for (const s of src) md = Math.min(md, Math.hypot(x - s.x, y - s.y) / T);
            if (md < BIOMASS.nodeGap) continue;
            if (this.nearPlayerBase && this.nearPlayerBase(x, y, 140)) continue;
            if (md > bd) { bd = md; best = { x, y }; }
        }
        if (!best) return null;
        // (not createHive: an ordinary hive brings a whole ring of guards — a growth brings a handful, within the island's cap)
        const A = HIVE_ARCHETYPES.hive_biomass_node;
        const g = { id: this.nextEntityId++, category: 'hive', faction: 'zombie', type: 'hive_biomass_node', name: 'Biomass Growth', desc: A.desc,
            x: best.x, y: best.y, radius: A.radius, hp: A.hp, maxHp: A.hp, spawnInterval: 1e9, spawnPool: A.spawnPool, spawnTimer: 1e9, biomassNode: true, njHive: true };
        this.entities.push(g);
        const guards = Math.min(4, this.njHiveRoom ? this.njHiveRoom() : 4);
        for (let k = 0; k < guards; k++) {
            const a = k / Math.max(1, guards) * Math.PI * 2, gx = best.x + Math.cos(a) * 46, gy = best.y + Math.sin(a) * 46;
            if (this.isTileOpen(Math.floor(gx / T), Math.floor(gy / T))) this.createZombie(this.strainType(BIOMASS.heartPool[k % BIOMASS.heartPool.length]), gx, gy, false);
        }
        this._bioSrcSig = null;
        this.biomassSupport(true);
        this.biomassRemember(g);
        if (this.isWorldPointVisible(best.x, best.y, true) || !this._bioNodeMsgAt || this.elapsedTime - this._bioNodeMsgAt > 240) {
            this._bioNodeMsgAt = this.elapsedTime;
            this.showRadio(`☣ A NEW BIOMASS GROWTH HAS SPROUTED (GRID ${this.formatGrid(best.x, best.y)}) — THE CREEP SPREADS FURTHER.`);
        }
        return g;
    },
    // what the creep does to everything standing on it
    biomassEffects() {
        const cells = this._bioCells, tk = BIOMASS.tick, now = this.elapsedTime;
        let hurt = 0;
        for (const e of this.entities.slice()) {
            if (e._removed || !(e.hp > 0)) continue;
            const c = Math.floor(e.x / TILE_SIZE), r = Math.floor(e.y / TILE_SIZE);
            if (c < 0 || r < 0 || c >= MAP_COLS || r >= MAP_ROWS || cells[r * MAP_COLS + c] !== 1) continue;
            if (e.category === 'zombie') { if (e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * BIOMASS.zHeal * tk); continue; }
            if (e.faction !== 'player') continue;
            if (e.category === 'unit' || e.category === 'vehicle' || e.category === 'droid') {
                if (e.isAir && !e.landed) continue;
                this.damageEntity(e, (e.maxHp || 100) * (e.category === 'vehicle' ? BIOMASS.vehFrac : BIOMASS.unitFrac) * tk, 'biomass');
                e.bioHitAt = now; hurt++;
            } else if (e.category === 'building' && !e.railFlat && !e.ruined) {
                this.damageEntity(e, (e.maxHp || 100) * BIOMASS.bldFrac * tk, 'biomass');
            }
        }
        if (hurt && now - (this._bioWarnAt || -999) > BIOMASS.warnEvery) {
            this._bioWarnAt = now;
            this.showRadio('☣ TROOPS ON THE BIOMASS — IT SLOWS THEM DOWN AND EATS AT THEM. KILL THE GROWTHS AND THE CREEP WITHERS.');
        }
    },
    // from killEntity: a growth died
    onBiomassNodeKilled(ent) {
        this._bioSrcSig = null;
        if (this.biomass) this.biomassSupport(true);
        const n = this.biomassNodeCount();
        sfx.playRadioAck('liberate');
        this.showRadio(`☣ BIOMASS GROWTH DESTROYED — THE CREEP IT FED WITHERS. (${n} GROWTH${n === 1 ? '' : 'S'} LEFT)`);
    },

    // ================================================================== save / load =============================
    // run-length string of the creep grid (alternating runs of empty / creep cells, base 36), written before a save
    biomassPreSave() {
        const B = this.biomass, cells = this._bioCells;
        if (!B || !cells) return;
        const runs = [];
        let cur = 0, len = 0;
        for (let i = 0; i < cells.length; i++) {
            const v = cells[i] ? 1 : 0;
            if (v === cur) len++;
            else { runs.push(len.toString(36)); cur = v; len = 1; }
        }
        runs.push(len.toString(36));
        B.rle = runs.join(',');
        B.cols = MAP_COLS; B.rows = MAP_ROWS;
    },
    biomassAfterLoad() {
        this.cutscene = null; this.removeCutsceneDom();
        this._bioCells = null; this._bioSup = null; this._bioEdge = null; this._bioDecay = null; this._bioSrcSig = null; this._bioMini = null; this._bioT = 0;
        const N = this.njState;
        if (N && N.swallowed) this.labCollapseMain(false);   // the collapsed sections themselves come back with structDamage
        const B = this.biomass;
        if (B && typeof B === 'object' && B.cols === MAP_COLS && B.rows === MAP_ROWS) {
            const cells = new Uint8Array(MAP_COLS * MAP_ROWS);
            let i = 0, v = 0, n = 0;
            for (const s of String(B.rle || '').split(',')) {
                const len = parseInt(s, 36) || 0;
                if (v) { cells.fill(1, i, Math.min(cells.length, i + len)); n += len; }
                i += len; v ^= 1;
            }
            this._bioCells = cells; B.n = n;
            this.biomassSupport(true);
        } else if (B) this.biomass = null;
        // a save made during the cutscene: the breach is finished at once
        if (N && N.breached && N.breachStage !== 'done') {
            if (!N.swallowed) this.breachEmerge();
            this.finishBreach();
        }
    },

    // ================================================================== rendering ===============================
    // ground layer (after the New Jersey ground): the creep as runs of flesh per row + veins / pustules / ragged edges
    // over = the second pass after the city buildings: only the creep on collapsed building sections (over the rubble art)
    renderBiomassGround(ctx, reveal, x0, y0, x1, y1, over = false) {
        const cells = this._bioCells, B = this.biomass;
        if (!cells || !B) return;
        const sIdx = over ? (this.structIndex ? this.structIndex() : null) : null;
        if (over && !sIdx) return;
        const T = TILE_SIZE, C = this.cutscene;
        const lim = C ? (C.reveal || 0) : Infinity;
        if (lim <= 0) return;
        const c0 = Math.max(0, Math.floor(x0 / T) - 1), c1 = Math.min(MAP_COLS - 1, Math.floor(x1 / T) + 1);
        const r0 = Math.max(0, Math.floor(y0 / T) - 1), r1 = Math.min(MAP_ROWS - 1, Math.floor(y1 / T) + 1);
        const seen = (c, r) => { const f = this.fog[r]; return !!f && (f[c] > 0 || (reveal && f[c] !== undefined)) && (!sIdx || sIdx.has(r * MAP_COLS + c)) && (lim === Infinity || Math.hypot(c * T + 16 - B.hx, r * T + 16 - B.hy) <= lim); };
        const t = this.elapsedTime || 0, z = this.cam.zoom || 1;
        ctx.save();
        ctx.fillStyle = '#3a0d18';
        for (let r = r0; r <= r1; r++) {
            let run = -1;
            const row = r * MAP_COLS;
            for (let c = c0; c <= c1 + 1; c++) {
                const on = c <= c1 && cells[row + c] === 1 && seen(c, r);
                if (on && run < 0) run = c;
                else if (!on && run >= 0) { ctx.fillRect(run * T, r * T, (c - run) * T, T); run = -1; }
            }
        }
        if (z >= 0.45) {
            for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
                const i = r * MAP_COLS + c;
                if (cells[i] !== 1 || !seen(c, r)) continue;
                const h = v13Hash(c, r, 913), x = c * T, y = r * T;
                // ragged edges reaching into empty neighbours
                ctx.fillStyle = 'rgba(58, 13, 24, 0.85)';
                if (c + 1 < MAP_COLS && !cells[i + 1]) ctx.fillRect(x + T, y + 4 + (h & 7), 3 + ((h >> 3) & 5), 10 + ((h >> 6) & 7));
                if (c > 0 && !cells[i - 1]) ctx.fillRect(x - 3 - ((h >> 9) & 5), y + 6 + ((h >> 12) & 7), 3 + ((h >> 9) & 5), 9 + ((h >> 15) & 7));
                if (r + 1 < MAP_ROWS && !cells[i + MAP_COLS]) ctx.fillRect(x + 5 + ((h >> 18) & 7), y + T, 10 + ((h >> 21) & 7), 3 + ((h >> 24) & 3));
                if (r > 0 && !cells[i - MAP_COLS]) ctx.fillRect(x + 4 + ((h >> 4) & 7), y - 3 - ((h >> 26) & 3), 11 + ((h >> 10) & 7), 3 + ((h >> 26) & 3));
                // veins
                if ((h & 3) === 0) { ctx.fillStyle = '#5c1426'; ctx.fillRect(x + (h >> 5 & 15), y + 6, 2, 18); ctx.fillRect(x + 4, y + (h >> 9 & 15) + 4, 20, 2); }
                else if ((h & 3) === 1) { ctx.fillStyle = '#4a1020'; ctx.fillRect(x + 3 + (h >> 7 & 7), y + 3 + (h >> 11 & 7), 14, 12); }
                // pustules (some pulse)
                if (((h >> 14) & 7) === 0) {
                    const px = x + 8 + ((h >> 17) & 15), py = y + 8 + ((h >> 21) & 15), p = 0.5 + 0.5 * Math.sin(t * 2.6 + (h & 31));
                    ctx.fillStyle = '#a3243e'; ctx.fillRect(px - 3, py - 3, 6, 6);
                    ctx.fillStyle = `rgba(255, 107, 138, ${0.35 + 0.5 * p})`; ctx.fillRect(px - 1, py - 1, 3, 3);
                }
            }
        }
        ctx.restore();
    },
    // the heart and the growths (from render-entities.js — instead of the ordinary hive sprite)
    drawBiomassHive(ctx, ent) {
        const t = this.elapsedTime || 0, C = this.cutscene;
        let s = 1;
        if (C) s = C.heart ? Math.min(1, (C.t - BREACH_CUT.heartAt) / 1.5) : 0;
        if (s <= 0) return;
        const heart = !!ent.biomass, R = ent.radius * s, pulse = 1 + Math.sin(t * (heart ? 2.2 : 3.1) + ent.id) * 0.06;
        ctx.save();
        ctx.translate(ent.x, ent.y);
        // tendrils
        const n = heart ? 11 : 6;
        for (let i = 0; i < n; i++) {
            const a = i / n * Math.PI * 2 + Math.sin(t * 0.7 + i) * 0.12, len = R * (heart ? 1.9 : 1.6) * (0.75 + ((i * 37) % 10) / 30);
            ctx.strokeStyle = i % 2 ? '#6e1830' : '#4a1020'; ctx.lineWidth = Math.max(2, R * 0.18);
            ctx.beginPath(); ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(Math.cos(a + 0.4) * len * 0.5, Math.sin(a + 0.4) * len * 0.5, Math.cos(a) * len, Math.sin(a) * len); ctx.stroke();
        }
        // the mass: layered lumps, lit from the top left
        const lump = (x, y, r, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
        ctx.scale(pulse, pulse);
        lump(0, 2, R, '#2a0912');
        lump(-R * 0.15, -R * 0.1, R * 0.86, '#5c1426');
        lump(R * 0.25, R * 0.2, R * 0.5, '#4a1020');
        lump(-R * 0.3, -R * 0.3, R * 0.5, '#8e2038');
        lump(-R * 0.38, -R * 0.4, R * 0.22, '#c2405c');
        // eyes / pores that glow
        const glow = 0.5 + 0.5 * Math.sin(t * 3 + ent.id);
        for (let i = 0; i < (heart ? 7 : 3); i++) {
            const a = i * 2.39, d = R * (0.2 + (i % 3) * 0.2);
            ctx.fillStyle = `rgba(255, 140, 160, ${0.4 + 0.5 * glow})`;
            ctx.fillRect(Math.round(Math.cos(a) * d) - 2, Math.round(Math.sin(a) * d) - 2, heart ? 5 : 4, heart ? 5 : 4);
        }
        ctx.restore();
        if (C) return;
        if (heart) {
            ctx.font = 'bold 13px VT323, monospace';
            ctx.fillStyle = '#ff6b8a';
            const w = ctx.measureText(ent.name.toUpperCase()).width;
            ctx.fillText(ent.name.toUpperCase(), ent.x - w / 2, ent.y - ent.radius - 12);
            ctx.fillStyle = '#ff9bb0'; ctx.font = '11px VT323, monospace';
            const w2 = ctx.measureText('INVULNERABLE').width;
            ctx.fillText('INVULNERABLE', ent.x - w2 / 2, ent.y - ent.radius - 2);
        } else this.renderHealthBar(ctx, ent.x, ent.y - ent.radius - 8, 44, ent.hp, ent.maxHp, '#f85149');
    },
    // the minimap: the creep as a cached 1-px-per-tile layer (rebuilt when it changed, at most every 1.5 s)
    drawBiomassMinimap(mctx, M, mw, mh) {
        const cells = this._bioCells, B = this.biomass;
        if (!cells || !B || this.cutscene) return;
        const now = performance.now();
        let m = this._bioMini;
        if (!m || (m.ver !== B.ver && now - m.at > 1500)) {
            if (!m) { const cv = document.createElement('canvas'); cv.width = MAP_COLS; cv.height = MAP_ROWS; m = this._bioMini = { cv, img: cv.getContext('2d').createImageData(MAP_COLS, MAP_ROWS), ver: -1, at: 0 }; }
            const px = m.img.data;
            for (let i = 0; i < cells.length; i++) { const o = i * 4; if (cells[i]) { px[o] = 200; px[o + 1] = 40; px[o + 2] = 80; px[o + 3] = 235; } else px[o + 3] = 0; }
            m.cv.getContext('2d').putImageData(m.img, 0, 0);
            m.ver = B.ver; m.at = now;
        }
        mctx.save();
        mctx.imageSmoothingEnabled = false;
        mctx.drawImage(m.cv, M.c0, M.r0, M.cols, M.rows, 0, 0, mw, mh);
        mctx.restore();
    },
    // card line
    biomassStatusParts(ent) {
        if (ent.biomass) return [`<span style="color:#ff6b8a">☣ HEART OF THE BIOMASS — INVULNERABLE · ${this.biomassNodeCount()} GROWTHS · ${this.biomassCellCount()} TILES</span>`];
        if (ent.biomassNode) return ['<span style="color:#ff6b8a">☣ BIOMASS GROWTH — DESTROY IT AND THE CREEP IT FEEDS WITHERS</span>'];
        return [];
    }
});
