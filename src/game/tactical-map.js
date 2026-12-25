'use strict';
// V11: TACTICAL OPERATIONS MAP — a separate military planning display (NOT a copy of the world renderer) with its
// own camera, a coordinate grid whose origin (0,0) is the starting Command Center, NATO-style symbols for friendly
// forces, detected enemies, radio operators and fire support assets, radio coverage overlays and the fire mission
// workflow. Command categories are a registry (TAC_COMMANDS) so later updates (supply requests…) can add their own
// without touching the renderer. Nothing here runs while the map is closed.
const TAC_STYLE = {
    bg: '#07110c', paper: '#0b1711', unexplored: '#07110c', explored: '#0f1b15', dim: 'rgba(4, 9, 7, 0.38)',
    tiles: { road: '#1d2b27', sidewalk: '#17221e', plaza: '#152019', park: '#11301d', rubble: '#2a2521', water: '#0b2236',
             quay: '#1a2622', bridge: '#2b3a33', mainland: '#0c1a14', checkpoint: '#4a3020',   // V11.1
             oilfield: '#1e1b12', concrete: '#1f2522', tarmac: '#18201b', milgrass: '#1a2416' },   // V14 (New Jersey Sector)
    struct: '#2c3b37', structLine: '#4a6058',
    grid: 'rgba(120, 200, 140, 0.16)', gridMajor: 'rgba(140, 230, 160, 0.34)', axis: 'rgba(240, 230, 140, 0.55)',
    text: '#9fe0b0', textDim: '#4f7a5c', label: '#d7f5de',
    friendly: '#58c4ff', friendlyBld: '#7fb7e6', hq: '#ffffff', radio: '#7ee787', fire: '#ffb547', missile: '#ff8e5a',
    enemy: '#ff5a5a', hive: '#ff3b30', merc: '#ffa657', survivor: '#56d4dd', item: '#d2a8ff',
    ok: '#7ee787', bad: '#ff7b72', warn: '#ffd166'
};
// Command categories available on the map. Each one supplies: the assets it works with, its modes (buttons), how a
// designated point is validated and how a confirmed order is executed. V11 ships the fire mission category only.
const TAC_COMMANDS = {
    fire: {
        label: 'FIRE MISSION',
        modes: () => FIRE_MISSION_KINDS,
        assets: (g) => g.fireSupportAssets(),
        // V13: `tactical` — a mission designated here gives the Missile Silo unlimited range (fire-support.js)
        validate: (g, asset, mode, x, y, opts) => g.missionChecks(asset, mode, x, y, Object.assign({}, opts, { tactical: true })),
        execute: (g, asset, mode, x, y, opts) => g.createFireMission(asset.id, mode, x, y, Object.assign({}, opts, { tactical: true })),
        // V11: fire patterns ("sheafs"). Only the centre of the formation needs radio coverage; every aim point of a
        // spread pattern gets its own scatter zone, packed so the zones overlap and leave no gap.
        patterns: [
            { key: 'converge', label: 'CONVERGE', icon: 'converge', desc: 'Every selected weapon fires at the same coordinates (point target).' },
            { key: 'saturate', label: 'SATURATE', icon: 'saturate', desc: 'Hex-packed sheaf: the first weapon takes the centre, the others fill the rings around it — overlapping zones, no blind spot (area target). Hold R and move the mouse to turn the sheaf around its centre (release R to keep the orientation); size, spread and rules are unchanged.' },
            { key: 'line', label: 'LINE', icon: 'line', desc: 'Linear sheaf across the line of fire: aim points side by side, perpendicular to the direction from the guns — a wall of fire across an approach. Hold R and move the mouse to turn the line around the target (release R to keep the orientation).' },
            { key: 'column', label: 'COLUMN', icon: 'column', desc: 'Aim points one behind the other along the line of fire — covers a street or corridor in depth. Hold R and move the mouse to turn the column around the target.' },
            { key: 'ring', label: 'RING', icon: 'ring', desc: 'Encirclement: aim points on a tight ring whose zones meet in the middle — seals off a position without a gap. Hold R to turn the ring around its centre.' }
        ]
    }
    // future: supply: { label: 'SUPPLY REQUEST', ... }  (not part of V11)
};
const TAC_RULES = { minZoom: 1.5, maxZoom: 64, defaultTiles: 110, cacheTiles: 320, cacheRefresh: 0.75, panelRefresh: 0.2 };   // px per tile
const TAC_PANEL_STORAGE = 'deadzone_tac_panels';   // which side-panel sections / asset groups are folded

defineGameMethods({
    // ------------------------------------------------------------------ coordinates -----------------------------
    // World coordinate grid: 1 unit = 1 tile (32 px); +X to the right (east), +Y upwards (north); (0,0) = starting HQ.
    setTacticalOrigin(x, y) { this.tacOrigin = { x, y }; },

    ensureTacticalOrigin() {
        if (this.tacOrigin && typeof this.tacOrigin.x === 'number') return this.tacOrigin;
        const hq = this.getHqEntity() || this.entities.find(e => e.faction === 'player' && e.category === 'building') || this.entities.find(e => e.faction === 'player');
        this.tacOrigin = hq ? { x: hq.x, y: hq.y } : { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 };
        return this.tacOrigin;
    },

    worldToGrid(x, y) {
        const o = this.ensureTacticalOrigin();
        return { gx: (x - o.x) / TILE_SIZE, gy: -(y - o.y) / TILE_SIZE };
    },

    gridToWorld(gx, gy) {
        const o = this.ensureTacticalOrigin();
        return { x: o.x + gx * TILE_SIZE, y: o.y - gy * TILE_SIZE };
    },

    formatGrid(x, y) {
        const g = this.worldToGrid(x, y);
        const f = (v) => (v >= 0 ? '+' : '−') + Math.abs(Math.round(v));
        return `(${f(g.gx)}, ${f(g.gy)})`;
    },

    // ------------------------------------------------------------------ open / close ----------------------------
    bindTacticalMap() {
        // V11.6: the top-bar TAC MAP button became an entry of the Control Panel dropdown (control-panel.js)
        const close = document.getElementById('btn-tac-close');
        if (close) close.addEventListener('click', () => this.closeTacticalMap());
        const cov = document.getElementById('tac-show-coverage');
        if (cov) cov.addEventListener('change', () => { this.tacShowCoverage = cov.checked; });
        const rl = document.getElementById('tac-show-rail');   // V14 (railway network manager): Railroads: Show / Hide
        if (rl) rl.addEventListener('change', () => { this.tacShowRail = rl.checked; });
        const rd = document.getElementById('tac-show-rad');   // V14 (New Jersey Sector): radiation overlay on / off
        if (rd) rd.addEventListener('change', () => { this.tacShowRad = rd.checked; });
        this.bindOpsIntel();   // V11.5: Operations Intelligence tabs (sectors / survivors / mercenaries)
        // collapsible side-panel sections (state remembered like the HUD panels)
        try { this._tacCollapsed = JSON.parse(localStorage.getItem(TAC_PANEL_STORAGE) || '{}') || {}; } catch (e) { this._tacCollapsed = {}; }
        document.querySelectorAll('#tac-side .tac-sec-title[data-key]').forEach(t => {
            t.addEventListener('click', () => this.tacToggleSection(t.dataset.key));
            this.tacApplySection(t.dataset.key);
        });
        const cv = document.getElementById('tacmap-canvas');
        if (!cv) return;
        cv.addEventListener('contextmenu', (e) => e.preventDefault());
        cv.addEventListener('mousedown', (e) => {
            if (!this.tacOpen) return;
            const r = cv.getBoundingClientRect();
            const sx = e.clientX - r.left, sy = e.clientY - r.top;
            if (e.button === 0) this._tacDrag = { sx, sy, lx: sx, ly: sy, moved: false, pan: false, add: !!(e.shiftKey || e.ctrlKey || e.metaKey) };
            else if (e.button === 1) { e.preventDefault(); this._tacDrag = { sx, sy, lx: sx, ly: sy, moved: false, pan: true }; }
            else if (e.button === 2) {
                if (this._tacPending) this.tacCancelPending();
                else if (this.tacSelected().length) this.tacClearSelection();
            }
        });
        window.addEventListener('mousemove', (e) => {
            if (!this.tacOpen) return;
            const r = cv.getBoundingClientRect();
            const sx = e.clientX - r.left, sy = e.clientY - r.top;
            this._tacHover = (sx >= 0 && sy >= 0 && sx <= r.width && sy <= r.height) ? this.tacS2W(sx, sy) : null;
            if (this.rot && this.rot.held && this.rot.kind === 'tac') this.updateRotation();   // V11.2: hold-R turns the sheaf
            const d = this._tacDrag;
            if (d) {
                const dx = sx - d.lx, dy = sy - d.ly;
                if (Math.abs(sx - d.sx) > 4 || Math.abs(sy - d.sy) > 4) d.moved = true;
                if (d.moved) { this.tac.cx -= dx / this.tac.zoom * TILE_SIZE; this.tac.cy -= dy / this.tac.zoom * TILE_SIZE; }
                d.lx = sx; d.ly = sy;
            }
        });
        window.addEventListener('mouseup', (e) => {
            if (!this.tacOpen || !this._tacDrag) return;
            const d = this._tacDrag; this._tacDrag = null;
            if (e.button === 0 && !d.moved && !d.pan && !(this.rot && this.rot.held)) this.tacClick(d.sx, d.sy, d.add);   // (no re-designation while rotating)
        });
        cv.addEventListener('wheel', (e) => {
            if (!this.tacOpen) return;
            e.preventDefault();
            const r = cv.getBoundingClientRect();
            const sx = e.clientX - r.left, sy = e.clientY - r.top;
            const before = this.tacS2W(sx, sy);
            const f = e.deltaY < 0 ? 1.18 : 1 / 1.18;
            this.tac.zoom = Math.max(TAC_RULES.minZoom, Math.min(TAC_RULES.maxZoom, this.tac.zoom * f));
            const after = this.tacS2W(sx, sy);
            this.tac.cx += before.x - after.x; this.tac.cy += before.y - after.y;
        }, { passive: false });
    },

    openTacticalMap() {
        if (!this.running || this.homeOpen) return;
        const modal = document.getElementById('tacmap-modal');
        if (!modal) return;
        this.ensureTacticalOrigin();
        if (this.logsOpen) this.closeDataLogs(true);   // V13: one full screen at a time
        if (this.statsOpen) this.closeStatistics(true); if (this.contractsOpen) this.closeContracts(true);
        if (this.railnetOpen) this.closeRailNet(true);   // V14
        if (this.guideOpen) this.closeGuidebook(true);
        if (!this.tac) {
            const z = this.cam.zoom || 1;
            const cx = this.cam.x + this.canvas.width / (2 * z), cy = this.cam.y + this.canvas.height / (2 * z);
            this.tac = { cx, cy, zoom: 7 };
        }
        if (this.tacShowCoverage === undefined) this.tacShowCoverage = true;
        const cov = document.getElementById('tac-show-coverage'); if (cov) cov.checked = this.tacShowCoverage !== false;
        if (this.tacShowRail === undefined) this.tacShowRail = true;
        const rl = document.getElementById('tac-show-rail'); if (rl) rl.checked = this.tacShowRail !== false;
        if (this.tacShowRad === undefined) this.tacShowRad = true;
        const rd = document.getElementById('tac-show-rad'); if (rd) { rd.checked = this.tacShowRad !== false; const lb = rd.closest('label'); if (lb) lb.style.display = this.njLayout() ? '' : 'none'; }
        this.tacOpen = true;
        this._tacPanelSig = null;
        modal.style.display = 'flex';
        // V11.2: frame the DISCOVERED part of the world on every open (manual zoom / pan stay free afterwards); the main
        // camera's WASD keys are released so they cannot keep scrolling under the map
        this.tacKeys = {}; this._tacKeyT = 0;
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        this.tacFrameDiscovered();
        this._tacZoomed = true;
        if (this.closeControlPanel) { this.closeControlPanel(); this.refreshControlPanel(); }   // V11.6
        // the main-map targeting / placement modes do not carry over into the planning map
        if (this.targetingMode === 'deployitem') this.targetingMode = null;
        sfx.playRadioAck('select');
        this.refreshTacPanel(true);
    },

    closeTacticalMap() {
        const modal = document.getElementById('tacmap-modal');
        if (modal) modal.style.display = 'none';
        if (!this.tacOpen) return;
        this.tacOpen = false;
        this._tacDrag = null; this._tacHover = null;
        this.tacKeys = {}; if (this.rot && this.rot.kind === 'tac') this.rot.held = false;   // V11.2
        if (this.refreshControlPanel) this.refreshControlPanel();   // V11.6
        sfx.playRadioAck('select');
    },

    toggleTacticalMap() { if (this.tacOpen) this.closeTacticalMap(); else this.openTacticalMap(); },

    // ------------------------------------------------------------------ camera ----------------------------------
    tacCanvas() {
        const cv = document.getElementById('tacmap-canvas');
        if (!cv) return null;
        const w = cv.parentElement ? cv.parentElement.clientWidth - (document.getElementById('tac-side') ? document.getElementById('tac-side').offsetWidth : 0) : cv.clientWidth;
        const h = cv.parentElement ? cv.parentElement.clientHeight : cv.clientHeight;
        if (w > 0 && h > 0 && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; }
        return cv;
    },

    tacW2S(x, y) {
        const cv = this._tacCv, t = this.tac;
        return { x: cv.width / 2 + (x - t.cx) / TILE_SIZE * t.zoom, y: cv.height / 2 + (y - t.cy) / TILE_SIZE * t.zoom };
    },

    tacS2W(sx, sy) {
        const cv = this._tacCv || this.tacCanvas(), t = this.tac;
        if (!cv || !t) return { x: 0, y: 0 };
        return { x: t.cx + (sx - cv.width / 2) / t.zoom * TILE_SIZE, y: t.cy + (sy - cv.height / 2) / t.zoom * TILE_SIZE };
    },

    tacCenterOn(x, y) { if (this.tac) { this.tac.cx = x; this.tac.cy = y; } },

    // V11.2: frame the discovered area — every explored tile (the No-Fog cheat: the whole map); formerly also the
    // records of explored ones (never the theoretical world). A little padding, zoom clamped to the usual limits.
    tacFrameDiscovered() {
        const cv = this.tacCanvas();
        if (!cv || !this.tac) return;
        let c0 = Infinity, r0 = Infinity, c1 = -Infinity, r1 = -Infinity;
        const add = (c, r) => { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; };
        if (this.fogRevealed()) {
            add(0, 0); add(MAP_COLS - 1, MAP_ROWS - 1);
        } else {
            for (let r = 0; r < this.fog.length; r++) { const row = this.fog[r]; if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] > 0) add(c, r); }
        }
        if (!isFinite(c0)) {   // nothing explored yet: the HQ at the default scale
            const hq = this.getHqEntity();
            if (hq) this.tacCenterOn(hq.x, hq.y);
            this.tac.zoom = Math.max(TAC_RULES.minZoom, Math.min(TAC_RULES.maxZoom, cv.height / TAC_RULES.defaultTiles));
            return;
        }
        const pad = 5;
        const w = c1 - c0 + 1 + pad * 2, h = r1 - r0 + 1 + pad * 2;
        this.tac.zoom = Math.max(TAC_RULES.minZoom, Math.min(TAC_RULES.maxZoom, Math.min(cv.width / w, cv.height / h)));
        this.tac.cx = (c0 + c1 + 1) / 2 * TILE_SIZE; this.tac.cy = (r0 + r1 + 1) / 2 * TILE_SIZE;
        this._tacLayer = null;
    },

    // V11.2: WASD pans the planning map while it is open (constant screen speed, so the same feel at every zoom)
    tacApplyKeys() {
        const now = performance.now();
        const dt = this._tacKeyT ? Math.min(0.05, (now - this._tacKeyT) / 1000) : 0;
        this._tacKeyT = now;
        const k = this.tacKeys;
        if (!k || !dt || !this.tac) return;
        const step = 560 * dt * TILE_SIZE / this.tac.zoom;
        if (k.KeyW) this.tac.cy -= step;
        if (k.KeyS) this.tac.cy += step;
        if (k.KeyA) this.tac.cx -= step;
        if (k.KeyD) this.tac.cx += step;
    },

    // the line-of-fire angle a LINE / COLUMN sheaf is built from: the player's rotation if set, else guns -> target
    tacLineAngle(x, y, from) {
        if (typeof this._tacLineAngle === 'number') return this._tacLineAngle;
        return from ? Math.atan2(y - from.y, x - from.x) : 0;
    },

    // ------------------------------------------------------------------ interaction -----------------------------
    tacClick(sx, sy, add = false) {
        const w = this.tacS2W(sx, sy);
        // 1. a fire support asset under the cursor -> select it (Shift / Ctrl adds it to the selection)
        let hit = null, best = 14;
        for (const a of TAC_COMMANDS[this.tacCommand || 'fire'].assets(this)) {
            const p = this.tacW2S(a.x, a.y);
            const d = Math.hypot(p.x - sx, p.y - sy);
            if (d < best) { best = d; hit = a; }
        }
        if (hit) { this.tacSelectWeapon(hit.id, add); return; }
        // 2. weapon(s) + mode chosen -> designate the target coordinates (confirmation follows in the panel)
        if (this.tacSelected().length && this._tacMode) { this.tacDesignate(w.x, w.y); return; }
        // 3. otherwise just probe the coordinates
        this._tacProbe = { x: w.x, y: w.y, t: performance.now() };
        if (!this.tacSelected().length) this.showTacNote('SELECT A HOWITZER / SILO SYMBOL (OR AN ASSET BUTTON; SHIFT-CLICK ADDS MORE) FIRST, THEN A MISSION TYPE, THEN CLICK THE TARGET.');
        else this.showTacNote('CHOOSE A MISSION TYPE IN THE PANEL, THEN CLICK THE TARGET COORDINATES.');
    },

    // ---- selection: several assets can be selected; every valid one gets its own mission on CONFIRM ----
    tacSelected() {
        if (!Array.isArray(this._tacSel)) this._tacSel = [];
        const live = this._tacSel.map(id => this.getEntityById(id)).filter(w => w && !w._removed && !w.underConstruction);
        if (live.length !== this._tacSel.length) this._tacSel = live.map(w => w.id);
        return live;
    },

    tacSelectWeapon(id, add = false) {
        const w = this.getEntityById(id);
        if (!w) return;
        if (!Array.isArray(this._tacSel)) this._tacSel = [];
        if (add) { if (this._tacSel.includes(id)) this._tacSel = this._tacSel.filter(i => i !== id); else this._tacSel.push(id); }
        else this._tacSel = [id];
        this._tacSelWeapon = this._tacSel[0] || null;   // primary (first) asset
        this.tacFixMode();
        if (this._tacPending) this._tacPending = this.tacBuildPending(this._tacPending.x, this._tacPending.y);
        this._tacPanelSig = null;
        sfx.playRadioAck('select');
    },

    tacSelectGroup(type) {
        const ids = TAC_COMMANDS[this.tacCommand || 'fire'].assets(this).filter(a => a.type === type).map(a => a.id);
        const all = ids.length && ids.every(id => (this._tacSel || []).includes(id));
        this._tacSel = all ? (this._tacSel || []).filter(id => !ids.includes(id)) : [...new Set([...(this._tacSel || []), ...ids])];
        this._tacSelWeapon = this._tacSel[0] || null;
        this.tacFixMode();
        if (this._tacPending) this._tacPending = this.tacBuildPending(this._tacPending.x, this._tacPending.y);
        this._tacPanelSig = null;
        sfx.playRadioAck('select');
    },

    tacClearSelection() { this._tacSel = []; this._tacSelWeapon = null; this._tacPanelSig = null; },

    // keep a mission type that fits the selection (first selected weapon's type wins)
    tacFixMode() {
        const sel = this.tacSelected();
        if (!sel.length) return;
        const modes = TAC_COMMANDS[this.tacCommand || 'fire'].modes();
        if (!this._tacMode || !modes.some(m => m.key === this._tacMode && sel.some(w => w.type === m.weapon))) this._tacMode = (modes.find(m => m.weapon === sel[0].type) || {}).key || null;
    },

    tacSetMode(key) {
        this._tacMode = key;
        if (this._tacPending) this._tacPending = this.tacBuildPending(this._tacPending.x, this._tacPending.y);
        this._tacPanelSig = null;
        sfx.playRadioAck('select');
    },

    // V11: aim points of the n selected assets for the current pattern, centred on (x, y). `from` = the guns'
    // centroid (orients LINE / COLUMN along the line of fire).
    tacAimPoints(x, y, n, from = null) {
        const pat = this._tacPattern || 'converge';
        const d = FIRE_SUPPORT.areaSpread * FIRE_SUPPORT.patternSpacing;
        const pts = [];
        if (pat === 'converge' || n < 2) { for (let k = 0; k < n; k++) pts.push({ x, y }); return pts; }
        // V11.3: SATURATE and RING turn around their centre with hold-R (`_tacLineAngle`, 0 = the default orientation);
        // only the aim points rotate — spacing, spread, ammunition and every validation rule stay the same
        const rot = typeof this._tacLineAngle === 'number' ? this._tacLineAngle : 0;
        if (pat === 'saturate') {
            // hex packing: centre, then rings of 6m points at distance m*d (m = 1, 2, …)
            pts.push({ x, y });
            for (let m = 1; pts.length < n; m++) {
                for (let side = 0; side < 6 && pts.length < n; side++) {
                    const a0 = rot + side * Math.PI / 3, a1 = rot + (side + 1) * Math.PI / 3;
                    const cx0 = x + Math.cos(a0) * m * d, cy0 = y + Math.sin(a0) * m * d, cx1 = x + Math.cos(a1) * m * d, cy1 = y + Math.sin(a1) * m * d;
                    for (let j = 0; j < m && pts.length < n; j++) pts.push({ x: cx0 + (cx1 - cx0) * j / m, y: cy0 + (cy1 - cy0) * j / m });
                }
            }
            return pts;
        }
        if (pat === 'ring') {
            // zones of radius areaSpread on a ring of that same radius meet in the middle: encircled, no gap
            const R = FIRE_SUPPORT.areaSpread;
            for (let k = 0; k < n; k++) { const a = rot + (k / n) * Math.PI * 2 - Math.PI / 2; pts.push({ x: x + Math.cos(a) * R, y: y + Math.sin(a) * R }); }
            return pts;
        }
        // LINE (perpendicular to the line of fire) / COLUMN (along it), evenly spaced and centred on the point
        // (V11.2: the player can turn the sheaf around its centre by holding R — tacLineAngle)
        const ang = this.tacLineAngle(x, y, from);
        const ux = pat === 'column' ? Math.cos(ang) : -Math.sin(ang), uy = pat === 'column' ? Math.sin(ang) : Math.cos(ang);
        for (let k = 0; k < n; k++) { const t = (k - (n - 1) / 2) * d; pts.push({ x: x + ux * t, y: y + uy * t }); }
        return pts;
    },

    // options handed to validation / execution: the pattern, the scatter radius and the formation centre that
    // carries the radio-coverage requirement
    tacPatternOpts(cx, cy) {
        const pat = this._tacPattern || 'converge';
        return { pattern: pat, spread: pat === 'converge' ? 0 : FIRE_SUPPORT.areaSpread, coverAt: cx !== undefined ? { x: cx, y: cy } : undefined };
    },

    tacWeaponCentroid(sel) {
        if (!sel.length) return null;
        return { x: sel.reduce((a, w) => a + w.x, 0) / sel.length, y: sel.reduce((a, w) => a + w.y, 0) / sel.length };
    },

    tacSetPattern(key) {
        this._tacPattern = key;
        this._tacLineAngle = null;   // V11.2: a new pattern starts in the default orientation
        if (this._tacPending) this._tacPending = this.tacBuildPending(this._tacPending.x, this._tacPending.y);
        this._tacPanelSig = null;
        sfx.playRadioAck('select');
    },

    // pending designation: one check per selected weapon (at its own aim point); `chk` = the primary weapon's
    // (summary), `ok` = any can fire
    tacBuildPending(x, y) {
        const cmd = TAC_COMMANDS[this.tacCommand || 'fire'];
        const sel = this.tacSelected();
        const pts = this.tacAimPoints(x, y, sel.length, this.tacWeaponCentroid(sel));
        const opts = this.tacPatternOpts(x, y);
        const items = sel.map((w, k) => ({ weaponId: w.id, ax: pts[k].x, ay: pts[k].y, chk: cmd.validate(this, w, this._tacMode, pts[k].x, pts[k].y, opts) }));
        const chk = items.length ? items[0].chk : cmd.validate(this, null, this._tacMode, x, y);
        return { x, y, weaponId: items.length ? items[0].weaponId : null, mode: this._tacMode, pattern: this._tacPattern || 'converge', items, chk, ok: items.some(i => i.chk.ok), t: performance.now() };
    },

    tacDesignate(x, y) {
        this._tacPending = this.tacBuildPending(x, y);
        this._tacPanelSig = null;
        const p = this._tacPending, n = p.items.filter(i => i.chk.ok).length;
        sfx.playRadioAck(p.ok ? 'confirm' : 'alert');
        this.showTacNote(p.ok ? `TARGET DESIGNATED ${this.formatGrid(x, y)} — ${n}/${p.items.length} ASSET(S) CAN FIRE. CONFIRM IN THE PANEL.` : `INVALID TARGET: ${p.chk.why[0]}`);
    },

    tacConfirm() {
        const p = this._tacPending;
        if (!p) return;
        const cmd = TAC_COMMANDS[this.tacCommand || 'fire'];
        const made = [];
        const opts = this.tacPatternOpts(p.x, p.y);
        for (const it of p.items) {
            const w = this.getEntityById(it.weaponId);
            const ax = it.ax !== undefined ? it.ax : p.x, ay = it.ay !== undefined ? it.ay : p.y;
            if (!w || !cmd.validate(this, w, p.mode, ax, ay, opts).ok) continue;
            const m = cmd.execute(this, w, p.mode, ax, ay, opts);
            if (m) made.push(m);
        }
        if (made.length) { this._tacPending = null; this._tacLineAngle = null; this._tacPanelSig = null; this.showTacNote(`${made.length} FIRE MISSION${made.length > 1 ? 'S' : ''} ACCEPTED (FM${made.map(m => m.id).join(', FM')}) — ${this.formatGrid(p.x, p.y)}.`); }
        else { this._tacPending = this.tacBuildPending(p.x, p.y); this._tacPanelSig = null; }
    },

    tacCancelPending() { this._tacPending = null; this._tacLineAngle = null; this._tacPanelSig = null; if (this.rot && this.rot.kind === 'tac') this.rot.held = false; sfx.playRadioAck('select'); },

    // ---- collapsible side-panel sections & asset groups ----
    tacToggleSection(key) {
        if (!this._tacCollapsed) this._tacCollapsed = {};
        this._tacCollapsed[key] = !this._tacCollapsed[key];
        try { localStorage.setItem(TAC_PANEL_STORAGE, JSON.stringify(this._tacCollapsed)); } catch (e) {}
        this.tacApplySection(key);
        this._tacPanelSig = null;
    },

    tacApplySection(key) {
        const t = document.querySelector(`#tac-side .tac-sec-title[data-key="${key}"]`);
        if (!t || !t.parentElement) return;
        const c = !!(this._tacCollapsed && this._tacCollapsed[key]);
        t.parentElement.classList.toggle('collapsed', c);
        t.dataset.arrow = c ? '▸' : '▾';
    },

    showTacNote(t) { this._tacNote = { t, at: performance.now() }; const el = document.getElementById('tac-note'); if (el) el.textContent = t; },

    // ------------------------------------------------------------------ terrain layer (cached) ------------------
    // 1 px per tile, redrawn at most every TAC_RULES.cacheRefresh s (or when the window moves): explored ground in
    // muted map colours, structures as blocks, unexplored ground stays blank — nothing hidden is revealed.
    tacTerrainLayer() {
        const now = performance.now() / 1000;
        const c0 = 0, r0 = 0, cols = MAP_COLS, rows = MAP_ROWS;   // (V14: also drawn by the Railway Network screen, which may open first)
        const L = this._tacLayer;
        if (L && now - L.at < TAC_RULES.cacheRefresh) return L;
        const cv = (L && L.cv && L.cv.width === cols && L.cv.height === rows) ? L.cv : createPixelCanvas(cols, rows, () => {});
        const g = cv.getContext('2d');
        // V14 (New Jersey Sector): written as one ImageData (the nyc4 world has ~100k tiles); same colours — a
        // remembered (not live) tile is the tile colour under the TAC_STYLE.dim veil, blended here
        const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
        const TR = this._tacRgb || (this._tacRgb = (() => { const o = {}; for (const k of Object.keys(TAC_STYLE.tiles)) o[k] = hexRgb(TAC_STYLE.tiles[k]); o._explored = hexRgb(TAC_STYLE.explored); o._bg = hexRgb(TAC_STYLE.unexplored); return o; })());
        const DIM = [4, 9, 7], DA = 0.38;
        if (!this._tacImg || this._tacImg.width !== cols || this._tacImg.height !== rows) this._tacImg = new ImageData(cols, rows);
        const px = this._tacImg.data, reveal = this.fogRevealed();
        for (let r = 0; r < rows; r++) {
            const wr = r0 + r, fRow = this.fog[wr], tRow = this.terrain[wr];
            for (let c = 0; c < cols; c++) {
                const wc = c0 + c, o = (r * cols + c) * 4;
                let f = fRow ? fRow[wc] : undefined;
                if (f !== undefined && reveal) f = 2;   // V11.2: Fog of War cheat shows every generated tile
                let rgb = TR._bg;
                if (f) { const t = tRow ? tRow[wc] : null; rgb = (t && TR[t]) || TR._explored; }
                if (f === 1) { px[o] = rgb[0] * (1 - DA) + DIM[0] * DA; px[o + 1] = rgb[1] * (1 - DA) + DIM[1] * DA; px[o + 2] = rgb[2] * (1 - DA) + DIM[2] * DA; }
                else { px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; }
                px[o + 3] = 255;
            }
        }
        g.putImageData(this._tacImg, 0, 0);
        // city structures as solid blocks (only where at least one of their tiles has been explored)
        for (const b of this.cityStructures) {
            if (b.c + b.w < c0 || b.c > c0 + cols || b.r + b.h < r0 || b.r > r0 + rows) continue;
            let seen = false;
            for (let rr = b.r; rr < b.r + b.h && !seen; rr++) for (let cc2 = b.c; cc2 < b.c + b.w; cc2++) if (this.fog[rr] && this.fog[rr][cc2] > 0) { seen = true; break; }
            if (!seen) continue;
            if (b.cells) { g.fillStyle = TAC_STYLE.struct; this.forEachStandingRun(b, (c, r, w, h) => g.fillRect(c - c0, r - r0, w, h)); continue; }   // V13: damaged block
            g.fillStyle = TAC_STYLE.struct; g.fillRect(b.c - c0, b.r - r0, b.w, b.h);
            g.fillStyle = TAC_STYLE.structLine; g.fillRect(b.c - c0, b.r - r0, b.w, 1); g.fillRect(b.c - c0, b.r - r0, 1, b.h);
        }
        this._tacLayer = { cv, c0, r0, cols, rows, at: now };
        return this._tacLayer;
    },

    // ------------------------------------------------------------------ rendering -------------------------------
    renderTacticalMap() {
        if (!this.tacOpen || !this.running) return;
        const cv = this.tacCanvas();
        if (!cv) return;
        this._tacCv = cv;
        this.tacApplyKeys();   // V11.2: WASD camera
        const ctx = cv.getContext('2d');
        const W = cv.width, H = cv.height, t = this.tac, z = t.zoom;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = TAC_STYLE.bg; ctx.fillRect(0, 0, W, H);
        // map paper (the world's extent)
        const tl = this.tacW2S(0, 0), br = this.tacW2S(MAP_WIDTH, MAP_HEIGHT);
        ctx.fillStyle = TAC_STYLE.paper; ctx.fillRect(Math.max(0, tl.x), Math.max(0, tl.y), Math.min(W, br.x) - Math.max(0, tl.x), Math.min(H, br.y) - Math.max(0, tl.y));
        // 1. terrain layer
        const L = this.tacTerrainLayer();
        const lp = this.tacW2S(L.c0 * TILE_SIZE, L.r0 * TILE_SIZE);
        ctx.drawImage(L.cv, Math.round(lp.x), Math.round(lp.y), Math.round(L.cols * z), Math.round(L.rows * z));
        // 2. district / sector boundaries
        ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
        ctx.font = `${Math.max(10, Math.min(14, z * 1.6))}px VT323, monospace`;
        for (const d of this.districts) {
            const a = this.tacW2S(d.c1 * TILE_SIZE, d.r1 * TILE_SIZE), b = this.tacW2S((d.c2 + 1) * TILE_SIZE, (d.r2 + 1) * TILE_SIZE);
            if (b.x < 0 || a.x > W || b.y < 0 || a.y > H) continue;
            const midC = Math.floor((d.c1 + d.c2) / 2), midR = Math.floor((d.r1 + d.r2) / 2);
            if (!(this.fog[midR] && this.fog[midR][midC] > 0)) continue;
            ctx.strokeStyle = d.status === 'reclaimed' ? 'rgba(126, 231, 135, 0.35)' : (d.status === 'contested' ? 'rgba(255, 209, 102, 0.3)' : 'rgba(255, 90, 90, 0.25)');
            ctx.strokeRect(a.x + 1, a.y + 1, b.x - a.x - 2, b.y - a.y - 2);
            if (z >= 3) { ctx.fillStyle = TAC_STYLE.textDim; ctx.fillText(d.shortName || d.name.toUpperCase(), a.x + 5, a.y + 13); }
        }
        ctx.setLineDash([]);
        // 3. coordinate grid (origin = HQ) with labels along the edges
        this.renderTacGrid(ctx, W, H);
        // 3b. V14 (railway network manager): the railway as a subdued schematic — thin track lines, compact station
        //     icons, small train marks; detail grows with the zoom level (the same renderer as the Railway Network screen)
        if (this.tacShowRail !== false) {
            this.drawRailSchematic(ctx, (x, y) => this.tacW2S(x, y), z, { tac: true, layers: { track: true, stations: true, trains: true }, W, H });
        }
        // 3c. V14 fix: radiation zones (pulsing ring) until they expire
        this.drawRadZoneMarkers(ctx, (x, y) => this.tacW2S(x, y), z / TILE_SIZE);
        // 3d. V14 (New Jersey Sector): the sector's bounds, its radiation overlay (toggle) and the discovered landmark
        this.renderTacNj(ctx, W, H, z);
        // 4. radio coverage (subtle fill + boundary) — only where operators actually stand
        const ops = this.radioOperators();
        if (this.tacShowCoverage !== false) {
            for (const op of ops) {
                const p = this.tacW2S(op.x, op.y), R = op.r / TILE_SIZE * z;
                ctx.fillStyle = 'rgba(126, 231, 135, 0.07)'; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = 'rgba(126, 231, 135, 0.45)'; ctx.lineWidth = 1; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
            }
        }
        // 5. remembered structures (hives, bandit camps, shelters, items) & live visible contacts
        const pad = 30;
        const drawn = new Set();
        for (const [id, snap] of this.knownStructures) {
            const live = this.getEntityById(id);
            if (live && this.isEntityVisible(live)) continue;
            const p = this.tacW2S(snap.x, snap.y);
            if (p.x < -pad || p.x > W + pad || p.y < -pad || p.y > H + pad) continue;
            this.drawTacSymbol(ctx, snap, p.x, p.y, z, true);
            drawn.add(id);
        }
        const friendlies = [];
        for (const e of this.entities) {
            if (e.faction === 'player') { friendlies.push(e); continue; }
            if (e.category === 'depot') continue;
            if (!this.isEntityVisible(e)) continue;   // fog of war: undetected enemies stay off the map
            const p = this.tacW2S(e.x, e.y);
            if (p.x < -pad || p.x > W + pad || p.y < -pad || p.y > H + pad) continue;
            this.drawTacSymbol(ctx, e, p.x, p.y, z, false);
        }
        for (const e of friendlies) {
            if (e.railFlat || e.category === 'traincar') continue;   // V14 (railway network manager): drawn by the rail layer (no square per track tile)
            const p = this.tacW2S(e.x, e.y);
            if (p.x < -pad || p.x > W + pad || p.y < -pad || p.y > H + pad) continue;
            this.drawTacSymbol(ctx, e, p.x, p.y, z, false);
        }
        // 6. radio operators: antenna mark on top of the unit symbol
        for (const op of ops) {
            const p = this.tacW2S(op.x, op.y);
            ctx.strokeStyle = TAC_STYLE.radio; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(p.x, p.y - 7); ctx.lineTo(p.x, p.y - 13); ctx.stroke();
            ctx.fillStyle = (Math.floor(performance.now() / 500) % 2) ? TAC_STYLE.radio : '#2a5a33';
            ctx.fillRect(p.x - 1, p.y - 15, 3, 3);
        }
        // 7. fire support assets: range rings for the selected one, every battery's local radius faintly
        for (const a of TAC_COMMANDS[this.tacCommand || 'fire'].assets(this)) {
            const p = this.tacW2S(a.x, a.y);
            const sel = (this._tacSel || []).includes(a.id);
            if (a.type === 'artillery' || a.type === 'mortar') {
                const ar = this.artilleryAutoRange(a) / TILE_SIZE * z;
                ctx.strokeStyle = sel ? 'rgba(255, 181, 71, 0.75)' : 'rgba(255, 181, 71, 0.22)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
                ctx.beginPath(); ctx.arc(p.x, p.y, ar, 0, Math.PI * 2); ctx.stroke();
            }
            if (sel) {
                // (V13: Tactical Map missions have no range limit for batteries OR silos — no maximum range ring here)
                ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 2; ctx.strokeRect(p.x - 9, p.y - 9, 18, 18);
                if (a.type === 'mortar') {   // towed mortar: its mission range IS limited — draw it
                    ctx.strokeStyle = 'rgba(255, 181, 71, 0.5)'; ctx.lineWidth = 1; ctx.setLineDash([8, 6]);
                    ctx.beginPath(); ctx.arc(p.x, p.y, MORTAR.missionRange / TILE_SIZE * z, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
                }
                if (z >= 3) { ctx.font = '12px VT323, monospace'; ctx.fillStyle = TAC_STYLE.fire; ctx.fillText(a.type === 'silo' ? 'MISSIONS: ANY RADIO-OBSERVED POINT' : (a.type === 'mortar' ? `LOCAL ${Math.round(this.artilleryAutoRange(a) / TILE_SIZE)} · MISSIONS ${Math.round(MORTAR.missionRange / TILE_SIZE)} TILES` : `LOCAL ${Math.round(this.artilleryAutoRange(a) / TILE_SIZE)} · MISSIONS: ANY RADIO-OBSERVED POINT`), p.x + 12, p.y - 10); }
            }
            ctx.setLineDash([]);
        }
        // 8. fire missions: designated point, assigned weapon link, status, actual impacts
        for (const m of (this.fireMissions || [])) this.drawTacMission(ctx, m, z);
        // 9. pending designation
        if (this._tacPending) {
            const p = this._tacPending, s = this.tacW2S(p.x, p.y), ok = p.ok;
            const col = ok ? TAC_STYLE.ok : TAC_STYLE.bad;
            // a link from every selected asset to ITS aim point (AREA pattern spreads them): amber = can fire, red = cannot
            for (const it of p.items || []) {
                const w = this.getEntityById(it.weaponId);
                if (!w) continue;
                const ap = this.tacW2S(it.ax !== undefined ? it.ax : p.x, it.ay !== undefined ? it.ay : p.y);
                const q = this.tacW2S(w.x, w.y); ctx.strokeStyle = it.chk.ok ? 'rgba(255, 181, 71, 0.7)' : 'rgba(255, 123, 114, 0.5)'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(ap.x, ap.y); ctx.stroke(); ctx.setLineDash([]);
                if (p.pattern !== 'converge') {
                    // each aim point's scatter zone, filled so overlaps (and any gap) are obvious
                    const zr = Math.max(4, FIRE_SUPPORT.areaSpread / TILE_SIZE * z);
                    ctx.fillStyle = it.chk.ok ? 'rgba(255, 181, 71, 0.12)' : 'rgba(255, 123, 114, 0.1)'; ctx.beginPath(); ctx.arc(ap.x, ap.y, zr, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = it.chk.ok ? 'rgba(255, 181, 71, 0.8)' : 'rgba(255, 123, 114, 0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
                }
            }
            const blink = (Math.floor(performance.now() / 300) % 2) === 0;
            const blastR = Math.max(...(p.items || []).map(i => i.chk.blastR || 0), p.chk.blastR || 0);
            ctx.strokeStyle = col; ctx.lineWidth = blink ? 2 : 1.5;
            ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(6, blastR / TILE_SIZE * z), 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(s.x - 12, s.y); ctx.lineTo(s.x + 12, s.y); ctx.moveTo(s.x, s.y - 12); ctx.lineTo(s.x, s.y + 12); ctx.stroke();
            ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = col;
            const nOk = (p.items || []).filter(i => i.chk.ok).length;
            ctx.fillText(`${ok ? 'TGT' : 'INVALID'} ${this.formatGrid(p.x, p.y)}${(p.items || []).length > 1 ? ` · ${nOk}/${p.items.length} ASSETS` : ''}`, s.x + 14, s.y - 6);
            const fr = (p.items || []).some(i => i.chk.friendly && (i.chk.friendly.units + i.chk.friendly.buildings));
            if (fr) { ctx.fillStyle = TAC_STYLE.warn; ctx.fillText(`⚠ FRIENDLIES IN BLAST AREA`, s.x + 14, s.y + 8); }
            // V11.2: LINE / COLUMN sheafs show their orientation and the rotation hint (steering line while R is held)
            // V11.3: so do SATURATE and RING (every shaped pattern rotates)
            if (TAC_ROTATABLE.has(p.pattern)) {
                const rotating = this.rotationActive() && this.rot.kind === 'tac';
                const ang = (p.pattern === 'line' || p.pattern === 'column') ? this.tacLineAngle(p.x, p.y, this.tacWeaponCentroid(this.tacSelected())) : (typeof this._tacLineAngle === 'number' ? this._tacLineAngle : 0);
                const deg = Math.round(((((p.pattern === 'line' ? ang + Math.PI / 2 : ang) * 180 / Math.PI) % 360) + 360) % 360);
                ctx.fillStyle = rotating ? TAC_STYLE.warn : TAC_STYLE.textDim;
                ctx.fillText(`${p.pattern.toUpperCase()} ${deg}° · ${rotating ? 'RELEASE R TO KEEP' : 'HOLD R + MOUSE: ROTATE'}`, s.x + 14, s.y + (fr ? 22 : 8));
                if (rotating && this._tacHover) { const hv = this.tacW2S(this._tacHover.x, this._tacHover.y); ctx.strokeStyle = 'rgba(255, 209, 102, 0.5)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(hv.x, hv.y); ctx.stroke(); ctx.setLineDash([]); }
            }
        }
        // 10. probe marker
        if (this._tacProbe && performance.now() - this._tacProbe.t < 2500) {
            const s = this.tacW2S(this._tacProbe.x, this._tacProbe.y);
            ctx.strokeStyle = 'rgba(215, 245, 222, 0.8)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(s.x - 8, s.y); ctx.lineTo(s.x + 8, s.y); ctx.moveTo(s.x, s.y - 8); ctx.lineTo(s.x, s.y + 8); ctx.stroke();
            ctx.font = '12px VT323, monospace'; ctx.fillStyle = TAC_STYLE.label; ctx.fillText(this.formatGrid(this._tacProbe.x, this._tacProbe.y), s.x + 10, s.y - 4);
        }
        // 11. cursor crosshair
        if (this._tacHover) {
            const s = this.tacW2S(this._tacHover.x, this._tacHover.y);
            ctx.strokeStyle = 'rgba(159, 224, 176, 0.35)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(0, s.y + 0.5); ctx.lineTo(W, s.y + 0.5); ctx.moveTo(s.x + 0.5, 0); ctx.lineTo(s.x + 0.5, H); ctx.stroke();
        }
        // 12. frame & scale bar
        ctx.strokeStyle = 'rgba(159, 224, 176, 0.5)'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, W - 2, H - 2);
        const barTiles = z >= 10 ? 4 : (z >= 5 ? 8 : 16);
        ctx.fillStyle = TAC_STYLE.text; ctx.fillRect(W - 20 - barTiles * z, H - 16, barTiles * z, 2);
        ctx.font = '12px VT323, monospace'; ctx.fillText(`${barTiles} TILES`, W - 20 - barTiles * z, H - 20);
        // header readouts
        const co = document.getElementById('tac-coords');
        if (co) {
            if (this._tacHover) {
                const cov = this.radioCoverageAt(this._tacHover.x, this._tacHover.y);
                co.textContent = `CURSOR ${this.formatGrid(this._tacHover.x, this._tacHover.y)} · ${cov ? 'RADIO COVERAGE: ' + cov.ent.name.toUpperCase() : 'NO RADIO COVERAGE'}`;
                co.style.color = cov ? TAC_STYLE.ok : TAC_STYLE.textDim;
            } else { co.textContent = 'CURSOR —'; co.style.color = TAC_STYLE.textDim; }
        }
        this._tacPanelT = (this._tacPanelT || 0) - 1 / 60;
        if (this._tacPanelT <= 0) { this._tacPanelT = TAC_RULES.panelRefresh; this.refreshTacPanel(false); }
    },

    renderTacGrid(ctx, W, H) {
        const z = this.tac.zoom, o = this.ensureTacticalOrigin();
        let sp = 2; while (sp * z < 46) sp *= 2;   // tiles between grid lines, adapts to zoom
        const tl = this.tacS2W(0, 0), br = this.tacS2W(W, H);
        const g0 = this.worldToGrid(tl.x, tl.y), g1 = this.worldToGrid(br.x, br.y);
        ctx.lineWidth = 1;
        ctx.font = '11px VT323, monospace';
        const major = sp * 4;
        for (let gx = Math.floor(g0.gx / sp) * sp; gx <= g1.gx; gx += sp) {
            const s = this.tacW2S(o.x + gx * TILE_SIZE, 0).x;
            ctx.strokeStyle = gx === 0 ? TAC_STYLE.axis : (gx % major === 0 ? TAC_STYLE.gridMajor : TAC_STYLE.grid);
            ctx.beginPath(); ctx.moveTo(Math.round(s) + 0.5, 0); ctx.lineTo(Math.round(s) + 0.5, H); ctx.stroke();
            if (gx % major === 0 || sp * z >= 70) { ctx.fillStyle = gx === 0 ? TAC_STYLE.axis : TAC_STYLE.text; ctx.fillText((gx > 0 ? '+' : '') + gx, s + 3, 11); }
        }
        for (let gy = Math.floor(g1.gy / sp) * sp; gy <= g0.gy; gy += sp) {
            const s = this.tacW2S(0, o.y - gy * TILE_SIZE).y;
            ctx.strokeStyle = gy === 0 ? TAC_STYLE.axis : (gy % major === 0 ? TAC_STYLE.gridMajor : TAC_STYLE.grid);
            ctx.beginPath(); ctx.moveTo(0, Math.round(s) + 0.5); ctx.lineTo(W, Math.round(s) + 0.5); ctx.stroke();
            if (gy % major === 0 || sp * z >= 70) { ctx.fillStyle = gy === 0 ? TAC_STYLE.axis : TAC_STYLE.text; ctx.fillText((gy > 0 ? '+' : '') + gy, 3, s - 3); }
        }
        // origin cross
        const op = this.tacW2S(o.x, o.y);
        ctx.strokeStyle = TAC_STYLE.axis; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(op.x, op.y, 6, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = TAC_STYLE.axis; ctx.font = 'bold 12px VT323, monospace'; ctx.fillText('ORIGIN (0,0)', op.x + 9, op.y + 14);
    },

    // Symbol set: friendly = blue frames (infantry X, vehicle oval, aircraft chevron, structures as filled squares
    // with a letter), hostile = red (dots / diamonds), bandits orange, survivors cyan, items violet. Ghosts = memory.
    drawTacSymbol(ctx, e, x, y, z, ghost) {
        const big = z >= 5;
        if (ghost) ctx.globalAlpha = 0.6;
        if (e.faction === 'player') {
            if (e.category === 'building') {
                const col = e.type === 'hq' ? TAC_STYLE.hq : ((e.type === 'artillery' || e.type === 'silo') ? TAC_STYLE.fire : TAC_STYLE.friendlyBld);
                const s = e.type === 'wall' || e.type === 'gate' ? Math.max(2, z * 0.9) : (e.type === 'hq' ? 12 : 9);
                if (e.type === 'wall' || e.type === 'gate') { ctx.fillStyle = e.type === 'gate' ? '#9fc8e8' : '#6f8fa6'; ctx.fillRect(x - s / 2, y - s / 2, s, s); }
                else {
                    ctx.fillStyle = e.underConstruction ? 'rgba(88, 196, 255, 0.35)' : col; ctx.fillRect(x - s / 2, y - s / 2, s, s);
                    ctx.strokeStyle = '#0b1711'; ctx.lineWidth = 1; ctx.strokeRect(x - s / 2 + 0.5, y - s / 2 + 0.5, s - 1, s - 1);
                    if (big || e.type === 'hq' || e.type === 'artillery' || e.type === 'silo') {
                        const letter = { hq: 'HQ', barracks: 'B', battalionhq: 'BN', motorpool: 'M', armory: 'A', artillery: '●', silo: '▲', turret: 't', airbase: 'AB', medictent: '+', watchtower: 'W', collector: '$', armycmd: 'AC', trainingcenter: 'TC', droidstation: 'DR' }[e.type] || '■';
                        ctx.fillStyle = '#07110c'; ctx.font = `bold ${e.type === 'hq' ? 11 : 9}px VT323, monospace`; ctx.fillText(letter, x - letter.length * 2.4, y + 3.5);
                    }
                    if (e.type === 'artillery' && big) { ctx.strokeStyle = TAC_STYLE.fire; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(e.angle || 0) * 10, y + Math.sin(e.angle || 0) * 10); ctx.stroke(); }
                    if (e.holdFire && big) { ctx.fillStyle = TAC_STYLE.bad; ctx.fillRect(x + 5, y - 9, 4, 4); }
                }
            } else if (e.category === 'vehicle') {
                ctx.strokeStyle = TAC_STYLE.friendly; ctx.lineWidth = 1.5; ctx.fillStyle = 'rgba(88, 196, 255, 0.18)';
                ctx.fillRect(x - 6, y - 4, 12, 8); ctx.strokeRect(x - 6, y - 4, 12, 8);
                if (e.isAir) { ctx.beginPath(); ctx.moveTo(x - 4, y + 2); ctx.lineTo(x, y - 2); ctx.lineTo(x + 4, y + 2); ctx.stroke(); }
                else if (e.supply) { ctx.fillStyle = TAC_STYLE.friendly; ctx.fillRect(x - 2, y - 1, 4, 2); }
                else { ctx.beginPath(); ctx.ellipse(x, y, 3.5, 2, 0, 0, Math.PI * 2); ctx.stroke(); }
            } else {
                // infantry: rectangle with a cross; survivors under command carry a small dot instead
                ctx.strokeStyle = e.isSurvivor ? TAC_STYLE.survivor : TAC_STYLE.friendly; ctx.lineWidth = 1.5; ctx.fillStyle = 'rgba(88, 196, 255, 0.15)';
                ctx.fillRect(x - 5, y - 3.5, 10, 7); ctx.strokeRect(x - 5, y - 3.5, 10, 7);
                if (!e.unarmed) { ctx.beginPath(); ctx.moveTo(x - 5, y - 3.5); ctx.lineTo(x + 5, y + 3.5); ctx.moveTo(x + 5, y - 3.5); ctx.lineTo(x - 5, y + 3.5); ctx.stroke(); }
                else { ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(x - 1, y - 1, 2, 2); }
                if (e.infected) { ctx.fillStyle = '#a6e22e'; ctx.fillRect(x + 5, y - 6, 3, 3); }
            }
            if (ghost) ctx.globalAlpha = 1;
            return;
        }
        if (e.category === 'hive') {
            ctx.fillStyle = TAC_STYLE.hive; ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x + 8, y); ctx.lineTo(x, y + 8); ctx.lineTo(x - 8, y); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
            if (z >= 3) { ctx.font = 'bold 11px VT323, monospace'; ctx.fillStyle = TAC_STYLE.enemy; ctx.fillText(`HIVE${ghost ? ' (LAST SEEN)' : ''}`, x + 10, y + 4); }
        } else if (e.category === 'zombie') {
            ctx.fillStyle = TAC_STYLE.enemy;
            if (big) { ctx.beginPath(); ctx.moveTo(x, y - 3); ctx.lineTo(x + 3, y); ctx.lineTo(x, y + 3); ctx.lineTo(x - 3, y); ctx.closePath(); ctx.fill(); }
            else ctx.fillRect(x - 1, y - 1, 2, 2);
        } else if (e.category === 'merc') {
            ctx.fillStyle = TAC_STYLE.merc; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 4, y + 3); ctx.lineTo(x - 4, y + 3); ctx.closePath(); ctx.fill();
        } else if (e.category === 'mercstruct' && e.samSite) {   // V14 (New Jersey Sector): discovered SAM site (compact)
            ctx.fillStyle = TAC_STYLE.enemy; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y + 5); ctx.lineTo(x - 6, y + 5); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#07110c'; ctx.lineWidth = 1; ctx.stroke();
            if (z >= 2.5) { ctx.font = 'bold 11px VT323, monospace'; ctx.fillStyle = TAC_STYLE.enemy; ctx.fillText(`SAM${ghost ? ' (LAST SEEN)' : ''}`, x + 8, y + 4); }
        } else if (e.category === 'mercstruct') {
            ctx.fillStyle = TAC_STYLE.merc; ctx.fillRect(x - 4, y - 4, 8, 8); ctx.strokeStyle = '#07110c'; ctx.lineWidth = 1; ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
            if (e.type === 'bunker' && z >= 3) { ctx.font = 'bold 11px VT323, monospace'; ctx.fillText('BANDIT STRONGHOLD', x + 7, y + 4); }
        } else if (e.category === 'survivor' || e.category === 'shelter' || e.category === 'fort') {
            ctx.strokeStyle = TAC_STYLE.survivor; ctx.lineWidth = 1.5;
            if (e.category === 'shelter') { if (!e.opened) ctx.strokeRect(x - 4, y - 4, 8, 8); }
            else { ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.stroke(); }
        } else if (e.category === 'item') {
            ctx.fillStyle = TAC_STYLE.item; ctx.fillRect(x - 3, y - 3, 6, 6);
            if (z >= 4) { ctx.font = '11px VT323, monospace'; ctx.fillText((e.name || 'ITEM').toUpperCase(), x + 6, y + 4); }
        } else if (e.category === 'crate') {
            ctx.fillStyle = '#f2cc60'; ctx.fillRect(x - 2, y - 2, 4, 4);
        } else if (e.abandoned) {
            ctx.strokeStyle = '#8b949e'; ctx.lineWidth = 1; ctx.strokeRect(x - 4, y - 3, 8, 6);
        }
        if (ghost) ctx.globalAlpha = 1;
    },

    drawTacMission(ctx, m, z) {
        const s = this.tacW2S(m.x, m.y);
        const done = !!m.doneAt;
        const col = done ? (m.status === 'complete' ? '#8b949e' : TAC_STYLE.bad) : TAC_STYLE.fire;
        const w = this.getEntityById(m.weaponId);
        if (w && !done) { const q = this.tacW2S(w.x, w.y); ctx.strokeStyle = 'rgba(255, 181, 71, 0.45)'; ctx.setLineDash([3, 5]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(s.x, s.y); ctx.stroke(); ctx.setLineDash([]); }
        ctx.strokeStyle = col; ctx.lineWidth = 1.5;
        const r = 9;
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s.x - r - 4, s.y); ctx.lineTo(s.x - 3, s.y); ctx.moveTo(s.x + 3, s.y); ctx.lineTo(s.x + r + 4, s.y);
        ctx.moveTo(s.x, s.y - r - 4); ctx.lineTo(s.x, s.y - 3); ctx.moveTo(s.x, s.y + 3); ctx.lineTo(s.x, s.y + r + 4); ctx.stroke();
        // real impact points (an 'x' each) show how far the shells scattered from the coordinates
        for (const [ix, iy] of m.impacts) {
            const p = this.tacW2S(ix, iy);
            ctx.strokeStyle = done ? 'rgba(139, 148, 158, 0.8)' : '#ffd166'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(p.x - 3, p.y - 3); ctx.lineTo(p.x + 3, p.y + 3); ctx.moveTo(p.x + 3, p.y - 3); ctx.lineTo(p.x - 3, p.y + 3); ctx.stroke();
        }
        ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = col;
        ctx.fillText(`FM${m.id} ${this.missionStatusText(m)}`, s.x + r + 6, s.y - 4);
        if (z >= 3) { ctx.font = '11px VT323, monospace'; ctx.fillStyle = TAC_STYLE.textDim; ctx.fillText(`${(FIRE_MISSION_KINDS.find(k => k.key === m.kind) || {}).label || m.kind} · ${w ? w.name.toUpperCase() : 'WEAPON LOST'}`, s.x + r + 6, s.y + 9); }
    },

    missionStatusText(m) {
        if (m.doneAt) return m.status === 'complete' ? 'COMPLETE' : (m.status === 'cancelled' ? 'CANCELLED' : 'UNABLE TO FIRE');
        if (m.status === 'designated') return 'TARGET DESIGNATED';
        if (m.status === 'reloading') return `RELOADING (${m.fired}/${m.rounds})`;
        return m.weaponType === 'silo' ? 'MISSILE INBOUND' : `FIRING (${m.fired}/${m.rounds})`;
    },

    // ------------------------------------------------------------------ side panel (DOM) -----------------------
    refreshTacPanel(force) {
        const assetsEl = document.getElementById('tac-assets'), modesEl = document.getElementById('tac-modes'), pendEl = document.getElementById('tac-pending');
        const actEl = document.getElementById('tac-active'), radEl = document.getElementById('tac-radios');
        if (!assetsEl) return;
        const cmd = TAC_COMMANDS[this.tacCommand || 'fire'];
        const assets = cmd.assets(this);
        const ops = this.radioOperators();
        const sel = this.tacSelected();
        let pend = this._tacPending;
        if (pend) { pend = this._tacPending = this.tacBuildPending(pend.x, pend.y); }
        const sig = [assets.map(a => a.id + ':' + this.weaponReadyState(a).why + (a.holdFire ? 'H' : '')).join(','), sel.map(w => w.id).join(','), this._tacMode, this._tacPattern, typeof this._tacLineAngle === 'number' ? this._tacLineAngle.toFixed(2) : '-',
            pend ? [pend.x | 0, pend.y | 0, pend.ok, pend.items.map(i => i.chk.ok + i.chk.why.join('|') + i.chk.friendly.units + ':' + i.chk.friendly.buildings).join(';')].join(':') : '',
            (this.fireMissions || []).map(m => m.id + m.status + m.fired + (m.doneAt ? 'd' : '')).join(','), ops.map(o => o.ent.id + ':' + Math.round(o.r)).join(','),
            JSON.stringify(this._tacCollapsed || {})].join('#');
        if (!force && sig === this._tacPanelSig) return;
        this._tacPanelSig = sig;
        // assets, grouped by type in fold-out lists (click the header to fold; ALL selects / deselects the group)
        assetsEl.innerHTML = '';
        if (!assets.length) assetsEl.innerHTML = '<div class="tac-empty">NO HOWITZER BATTERY, MISSILE SILO OR TOWED MORTAR</div>';
        const groups = [{ type: 'artillery', label: 'HOWITZER BATTERIES', icon: 'b_artillery' }, { type: 'silo', label: 'MISSILE SILOS', icon: 'b_silo' }, { type: 'mortar', label: 'TOWED MORTARS', icon: 'v_mortar' }];
        for (const grp of groups) {
            const list = assets.filter(a => a.type === grp.type);
            if (!list.length) continue;
            const key = 'grp_' + grp.type;
            const folded = !!(this._tacCollapsed && this._tacCollapsed[key]);
            const nSel = list.filter(a => (this._tacSel || []).includes(a.id)).length;
            const head = document.createElement('div'); head.className = 'tac-group' + (folded ? ' folded' : '');
            const title = document.createElement('span'); title.className = 'tg-title'; title.textContent = `${folded ? '▸' : '▾'} `;
            title.insertAdjacentHTML('beforeend', uiIconHTML(grp.icon, 'px-ico'));   // V11.6
            title.appendChild(document.createTextNode(` ${grp.label} (${list.length})${nSel ? ` · ${nSel} SELECTED` : ''}`));
            title.title = 'Click to fold / unfold this group';
            title.addEventListener('click', () => this.tacToggleSection(key));
            const all = document.createElement('button'); all.className = 'tac-mode small' + (nSel === list.length ? ' selected' : ''); all.textContent = nSel === list.length ? 'NONE' : 'ALL';
            all.title = nSel === list.length ? 'Deselect every asset of this group' : 'Select every asset of this group (they all fire the mission)';
            all.addEventListener('click', (ev) => { ev.stopPropagation(); this.tacSelectGroup(grp.type); });
            head.appendChild(title); head.appendChild(all); assetsEl.appendChild(head);
            if (folded) continue;
            for (const a of list) {
                const rs = this.weaponReadyState(a);
                const isSel = (this._tacSel || []).includes(a.id);
                const b = document.createElement('button');
                b.className = 'tac-asset' + (isSel ? ' selected' : '') + (rs.ready ? '' : ' busy');
                b.innerHTML = `<span class="ta-name">${isSel ? '☑' : '☐'} ${a.name.toUpperCase()}</span><span class="ta-meta">${this.formatGrid(a.x, a.y)} · ${rs.why}${a.type === 'artillery' || a.type === 'mortar' ? (a.holdFire ? ' · HOLD FIRE' : ' · AUTO') : ''}</span>`;
                b.title = (a.type === 'silo' ? `Tactical Map missions: no range limit (any radio-observed point; a longer flight takes longer) · ${MISSILE_LAUNCH_FUEL} fuel per launch` : a.type === 'mortar' ? `Towed mortar · local automatic range ${Math.round(this.artilleryAutoRange(a) / TILE_SIZE)} tiles · fire missions up to ${Math.round(MORTAR.missionRange / TILE_SIZE)} tiles · limited bombs` : `Local automatic range ${Math.round(this.artilleryAutoRange(a) / TILE_SIZE)} tiles · fire missions at any radio-observed distance (dispersion grows slightly)`) + ' · click = select only, Shift-click = add / remove, double-click = centre';
                b.addEventListener('click', (ev) => this.tacSelectWeapon(a.id, !!(ev.shiftKey || ev.ctrlKey || ev.metaKey)));
                b.addEventListener('dblclick', () => this.tacCenterOn(a.x, a.y));
                assetsEl.appendChild(b);
            }
        }
        // modes: every mission type that fits at least one selected asset, then the fire pattern
        modesEl.innerHTML = '';
        const types = new Set(sel.map(w => w.type));
        if (!sel.length) modesEl.innerHTML = '<div class="tac-empty">SELECT ONE OR MORE ASSETS (SHIFT-CLICK ADDS)</div>';
        else {
            for (const k of cmd.modes().filter(k => types.has(k.weapon))) {
                const b = document.createElement('button');
                b.className = 'tac-mode' + (k.key === this._tacMode ? ' selected' : '');
                b.innerHTML = `${uiIconHTML(k.icon, 'px-ico')}<span class="px-txt">${k.label}</span>`; b.title = k.desc;   // V11.6
                b.addEventListener('click', () => this.tacSetMode(k.key));
                modesEl.appendChild(b);
            }
            if (cmd.patterns) {
                const pr = document.createElement('div'); pr.className = 'tac-pattern-row';
                const lab = document.createElement('span'); lab.className = 'tac-sub'; lab.textContent = 'PATTERN:'; pr.appendChild(lab);
                for (const pt of cmd.patterns) {
                    const b = document.createElement('button');
                    b.className = 'tac-mode small' + ((this._tacPattern || 'converge') === pt.key ? ' selected' : '');
                    b.innerHTML = `${uiIconHTML(pt.icon, 'px-ico')}<span class="px-txt">${pt.label}</span>`; b.title = pt.desc + (sel.length < 2 && pt.key !== 'converge' ? ' With one weapon the rounds scatter inside its zone.' : '');
                    b.addEventListener('click', () => this.tacSetPattern(pt.key));
                    pr.appendChild(b);
                }
                modesEl.appendChild(pr);
            }
        }
        // pending target: one block per selected asset, then one CONFIRM for everything that can fire
        pendEl.innerHTML = '';
        if (!pend) pendEl.innerHTML = `<div class="tac-empty">${sel.length ? `CLICK THE TARGET COORDINATES ON THE MAP (${sel.length} ASSET${sel.length > 1 ? 'S' : ''} SELECTED)` : '—'}</div>`;
        else {
            const row = (ok, txt) => `<div class="tac-chk ${ok ? 'ok' : 'bad'}">${ok ? '✔' : '✖'} ${txt}</div>`;
            let html = `<div class="tac-tgt">TARGET ${this.formatGrid(pend.x, pend.y)}${pend.pattern && pend.pattern !== 'converge' ? ' · ' + pend.pattern.toUpperCase() + ' SHEAF' : ''}</div>` +
                (pend.pattern && pend.pattern !== 'converge' && pend.items.length > 1 ? '<div class="tac-sub">RADIO COVERAGE IS CHECKED AT THE CENTRE OF THE SHEAF ONLY</div>' : '') +
                (TAC_ROTATABLE.has(pend.pattern) ? `<div class="tac-sub">${typeof this._tacLineAngle === 'number' ? 'SHEAF ROTATED BY YOU' : ((pend.pattern === 'line' || pend.pattern === 'column') ? 'SHEAF ALIGNED TO THE LINE OF FIRE' : 'SHEAF IN ITS DEFAULT ORIENTATION')} — HOLD R + MOVE THE MOUSE TO TURN IT, RELEASE TO KEEP · Q CANCELS</div>` : '');   // V11.2 / V11.3
            let anyFriendly = false;
            for (const it of pend.items) {
                const w = this.getEntityById(it.weaponId), c = it.chk;
                if (!w) continue;
                html += `<div class="tac-wep ${c.ok ? 'ok' : 'bad'}"><div class="tac-sub">${c.ok ? '🔥' : '✖'} ${w.name.toUpperCase()} · ${(c.kind || {}).label || ''} · ${Math.round(c.dist / TILE_SIZE)} TILES</div>` +
                    (c.ok ? (w.type === 'artillery' || w.type === 'mortar' ? `<div class="tac-sub">DISPERSION ±${Math.round(c.dispersion)} PX AT THIS RANGE</div>` : '') :
                        row(!!c.covered, c.covered ? `RADIO COVERAGE: ${c.covered.ent.name.toUpperCase()}` : 'NO RADIO COVERAGE') +
                        row(c.inRange, c.inRange ? 'WITHIN WEAPON RANGE' : 'OUT OF WEAPON RANGE') +
                        row(c.ready, c.ready ? `WEAPON ${c.readyText}` : `WEAPON NOT READY: ${c.readyText}`)) + '</div>';
                if (c.friendly.units + c.friendly.buildings) anyFriendly = true;
            }
            const c0 = pend.chk;
            if (pend.items.length === 1 && c0.ok) html += row(true, `RADIO COVERAGE: ${c0.covered.ent.name.toUpperCase()}`) + row(true, 'WITHIN WEAPON RANGE') + row(true, `WEAPON ${c0.readyText}`);
            if (anyFriendly) html += `<div class="tac-chk warn">⚠ ${c0.friendly.units} FRIENDLY UNIT(S) · ${c0.friendly.buildings} STRUCTURE(S) IN THE BLAST AREA — THEY WILL BE HIT</div>`;
            pendEl.innerHTML = html;
            const nOk = pend.items.filter(i => i.chk.ok).length;
            const row2 = document.createElement('div'); row2.className = 'tac-btn-row';
            const ok = document.createElement('button'); ok.className = 'tac-confirm' + (pend.ok ? '' : ' disabled');
            ok.textContent = pend.ok ? `🔥 CONFIRM ${nOk > 1 ? nOk + ' FIRE MISSIONS' : 'FIRE MISSION'}` : '✖ CANNOT FIRE';
            ok.addEventListener('click', () => { if (this._tacPending && this._tacPending.ok) this.tacConfirm(); });
            const no = document.createElement('button'); no.className = 'tac-cancel'; no.textContent = 'CANCEL'; no.addEventListener('click', () => this.tacCancelPending());
            row2.appendChild(ok); row2.appendChild(no); pendEl.appendChild(row2);
        }
        // active missions
        actEl.innerHTML = '';
        const ms = (this.fireMissions || []);
        if (!ms.length) actEl.innerHTML = '<div class="tac-empty">NONE</div>';
        for (const m of ms) {
            const wm = this.getEntityById(m.weaponId);
            const d = document.createElement('div'); d.className = 'tac-mission' + (m.doneAt ? ' done' : '');
            d.innerHTML = `<span>FM${m.id} ${this.formatGrid(m.x, m.y)} · ${wm ? wm.name.toUpperCase() : 'WEAPON LOST'}</span><span class="tm-status">${this.missionStatusText(m)}</span>`;
            d.title = 'Click to centre the map on the target';
            d.addEventListener('click', () => this.tacCenterOn(m.x, m.y));
            if (!m.doneAt && !(m.weaponType === 'silo' && m.fired)) { const x = document.createElement('button'); x.className = 'tac-cancel small'; x.textContent = '✕'; x.title = 'Cancel this mission'; x.addEventListener('click', (ev) => { ev.stopPropagation(); this.cancelFireMission(m.id); this._tacPanelSig = null; }); d.appendChild(x); }
            actEl.appendChild(d);
        }
        // radio net
        radEl.innerHTML = '';
        if (!ops.length) radEl.innerHTML = '<div class="tac-empty">NO RADIO OPERATOR — EQUIP A RADIO (HQ STORAGE → DEPLOY → PICK UP → EQUIP)</div>';
        for (const op of ops) {
            const d = document.createElement('div'); d.className = 'tac-radio';
            d.innerHTML = `<span>📻 ${op.ent.name.toUpperCase()}${op.embarked ? ' (ABOARD)' : ''}</span><span class="tm-status">${this.formatGrid(op.x, op.y)} · R ${Math.round(op.r / TILE_SIZE)}</span>`;
            d.title = 'Click to centre the map on this operator';
            d.addEventListener('click', () => this.tacCenterOn(op.x, op.y));
            radEl.appendChild(d);
        }
        const note = document.getElementById('tac-note');
        if (note && this._tacNote) note.textContent = this._tacNote.t;
        this.refreshTacIntel(force);   // V11.5 (signature-gated, only while the map is open)
    }
});
