'use strict';
// V14 (railway network manager): the RAILWAY NETWORK screen (Control Panel entry, also NETWORK [K] on a selected
// train) — a pannable / zoomable schematic of the whole railway drawn straight from the live rail index
// (`railIndex()`, the same graph trains route on — no second network model): track as thin lines (curves, junctions,
// unfinished / ruined pieces dashed), stations (platform, name, manager state), Station Managers, signals and train
// gates, trains (one mark per car, coloured by state), occupied / reserved signal blocks, and warnings (segments with
// no station, trains waiting / blocked / wrecked). Layers are toggled in the header (remembered in localStorage).
//
// Selecting a train shows its name, grid location, destination, speed, schedule, cargo, condition and state, with
// START / PAUSE / RESUME / STOP / SCHEDULE / SEND TO / MODULES / FOCUS / VIEW — every action calls the ordinary train
// command (railStart, railPause, railStop, railSendTo …), so the manager never bypasses routing, signals, block
// reservations or the platform-length rule. Selecting a station shows its platform, manager, load / unload rules,
// incoming trains, platform occupancy and storage connection, with CONFIGURE / RENAME / MANAGER (the station screen).
// The schematic shows only the player's own railway (always known); the terrain backdrop uses the Tactical Map's
// explored layer, so unexplored ground stays dark. Nothing here is saved; nothing is drawn while the screen is closed.
//
// `drawRailSchematic` is shared with the Tactical Map (subdued style, 'Railroads: Show / Hide').

const RAILNET = { minZ: 1.2, maxZ: 30, fps: 20, panSpeed: 900, storeKey: 'dz_railnet_layers', pick: 10 };
const RAILNET_LAYERS = [
    { k: 'terrain', label: 'TERRAIN', on: true },
    { k: 'track', label: 'TRACK', on: true },
    { k: 'stations', label: 'STATIONS', on: true },
    { k: 'trains', label: 'TRAINS', on: true },
    { k: 'signals', label: 'SIGNALS', on: true },
    { k: 'blocks', label: 'BLOCKS', on: true },
    { k: 'warnings', label: 'WARNINGS', on: true }
];
// colour of a train by state (shared by the schematic and the list)
const RAILNET_COL = { moving: '#58a6ff', dwell: '#7ee787', waiting: '#f2cc60', blocked: '#ff9b42', idle: '#8b949e', invalid: '#6e7681', damaged: '#ffa657', wrecked: '#ff4d3a', laying: '#d2a8ff' };

defineGameMethods({
    // ---- state helpers -------------------------------------------------------------------------------------------
    railNetLayers() {
        if (!this._rnLayers) {
            this._rnLayers = {};
            let saved = null;
            try { saved = JSON.parse(localStorage.getItem(RAILNET.storeKey) || 'null'); } catch (e) { saved = null; }
            for (const L of RAILNET_LAYERS) this._rnLayers[L.k] = saved && typeof saved[L.k] === 'boolean' ? saved[L.k] : L.on;
        }
        return this._rnLayers;
    },
    railNetSetLayer(k, on) {
        this.railNetLayers()[k] = !!on;
        try { localStorage.setItem(RAILNET.storeKey, JSON.stringify(this._rnLayers)); } catch (e) { /* storage unavailable */ }
        this._rnDirty = true;
    },
    // one state word per train: what the schematic colours and the summary counts
    railTrainState(t) {
        const cars = this.railCars(t);
        if (cars.some(c => c.wrecked)) return 'wrecked';
        if (t.lay) return 'laying';
        if (!t.valid) return 'invalid';
        const st = t.status || '';
        if (/NO ROUTE|DEADLOCK|BLOCKED|DISCONNECTED|OBSTRUCTED|TOO SHORT|REMOVED/.test(st)) return 'blocked';
        if (t.dwell) return 'dwell';
        if (t.blockedT > RAIL.waitReport || /^WAITING/.test(st)) return 'waiting';
        if (t.v > 0.5) return 'moving';
        if (t.dest != null && !t.paused) return 'waiting';
        return 'idle';
    },
    // connected pieces of finished track; a piece without a station is "disconnected" (cached per index version)
    railNetComponents() {
        const idx = this.railIndex();
        if (this._rnComp && this._rnComp.ver === idx.ver) return this._rnComp;
        const comp = new Map(), info = [];
        for (const t of idx.tiles.values()) {
            if (!t.done || !t.kind || comp.has(t.k)) continue;
            const id = info.length, rec = { id, tiles: 0, stations: 0 };
            info.push(rec);
            const q = [t]; comp.set(t.k, id);
            while (q.length) {
                const a = q.pop();
                rec.tiles++;
                if (a.stationId) rec.stations++;
                for (let s = 0; s < 4; s++) {
                    if (!(a.m & (1 << s))) continue;
                    const n = idx.tiles.get(railKey(a.c + RAIL_DC[s], a.r + RAIL_DR[s]));
                    if (n && !comp.has(n.k)) { comp.set(n.k, id); q.push(n); }
                }
            }
        }
        this._rnComp = { ver: idx.ver, comp, info };
        return this._rnComp;
    },
    railNetSummary() {
        const o = { active: 0, stations: this.railStationList().length, waiting: 0, blocked: 0, damaged: 0, trains: (this.trains || []).length, layers: 0 };
        for (const t of this.trains || []) {
            const s = this.railTrainState(t);
            if (s === 'moving' || s === 'dwell' || (t.valid && t.mode !== 'idle')) o.active++;
            if (s === 'waiting') o.waiting++;
            if (s === 'blocked') o.blocked++;
            if (s === 'laying') o.layers++;
            const c = this.trainCondition(t);
            if (c.wrecked || c.damaged) o.damaged++;
        }
        return o;
    },

    // ---- the shared schematic renderer -----------------------------------------------------------------------------
    // w2s(x, y) -> {x, y} screen point; z = screen px per tile; o = { tac (subdued Tactical Map style), layers, W, H,
    // selTrain, selStation }
    drawRailSchematic(ctx, w2s, z, o) {
        const idx = this.railIndex();
        const L = o.layers || {};
        const tac = !!o.tac;
        const W = o.W, H = o.H, pad = z * 2 + 20;
        const occ = this._railOcc || new Map(), held = this._railHeld || new Map();
        const comps = L.warnings && !tac ? this.railNetComponents() : null;
        const T = TILE_SIZE, h = T / 2;
        // 1. track: segments bucketed by colour / dash so each colour is one path
        if (L.track !== false) {
            const buckets = new Map();
            const bucket = (col, dash) => { const k = col + (dash ? '|d' : ''); let b = buckets.get(k); if (!b) { b = { col, dash, segs: [] }; buckets.set(k, b); } return b; };
            for (const t of idx.tiles.values()) {
                if (!t.kind) continue;
                const cx = t.c * T + h, cy = t.r * T + h;
                const p = w2s(cx, cy);
                if (p.x < -pad || p.x > W + pad || p.y < -pad || p.y > H + pad) continue;
                const mask = t.done ? (t.m || t.bits) : t.bits;
                if (!mask) continue;
                let col;
                if (tac) col = t.done ? 'rgba(196, 178, 140, 0.55)' : 'rgba(196, 178, 140, 0.25)';
                else if (!t.done) col = '#5c5446';
                else {
                    col = '#b3a582';
                    if (L.blocks) {
                        const ov = occ.get(t.k);
                        if (ov !== undefined && ov >= 0) col = '#ff9b42';
                        else if (ov !== undefined) col = '#a371f7';   // obstruction (module blueprint / dismantling car)
                        else if (t.block >= 0 && held.get(t.block) !== undefined) col = '#e3b341';
                    }
                    if (comps && col === '#b3a582') { const ci = comps.comp.get(t.k); if (ci !== undefined && !comps.info[ci].stations) col = '#d96a5f'; }
                }
                bucket(col, !t.done).segs.push([t.c, t.r, mask]);
            }
            const lw = tac ? Math.max(1, Math.min(1.6, z * 0.12)) : Math.max(1.2, Math.min(4, z * 0.16));
            ctx.lineCap = 'round';
            for (const b of buckets.values()) {
                ctx.strokeStyle = b.col; ctx.lineWidth = lw;
                ctx.setLineDash(b.dash ? [Math.max(2, z * 0.25), Math.max(2, z * 0.2)] : []);
                ctx.beginPath();
                for (const [c, r, m] of b.segs) {
                    const C = w2s(c * T + h, r * T + h);
                    const sides = [];
                    for (let s = 0; s < 4; s++) if (m & (1 << s)) sides.push(s);
                    const edge = (s) => ({ x: C.x + RAIL_DC[s] * z / 2, y: C.y + RAIL_DR[s] * z / 2 });
                    if (sides.length === 2 && sides[1] !== railOpp(sides[0])) {
                        const a = edge(sides[0]), e2 = edge(sides[1]);
                        ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(C.x, C.y, e2.x, e2.y);
                    } else if (sides.length === 1) {
                        const a = edge(sides[0]);
                        ctx.moveTo(a.x, a.y); ctx.lineTo(C.x, C.y);
                        if (!tac && z >= 5) { const px = -RAIL_DR[sides[0]], py = RAIL_DC[sides[0]]; ctx.moveTo(C.x - px * z * 0.22, C.y - py * z * 0.22); ctx.lineTo(C.x + px * z * 0.22, C.y + py * z * 0.22); }   // buffer stop
                    } else {
                        for (const s of sides) { const a = edge(s); ctx.moveTo(C.x, C.y); ctx.lineTo(a.x, a.y); }
                    }
                }
                ctx.stroke();
            }
            ctx.setLineDash([]);
            // junctions: a small diamond where three or more tracks meet
            if (!tac && z >= 4) {
                ctx.fillStyle = '#e6edf3';
                for (const t of idx.tiles.values()) {
                    if (!t.done || railBits(t.m) < 3) continue;
                    const p = w2s(t.c * T + h, t.r * T + h);
                    if (p.x < -pad || p.x > W + pad || p.y < -pad || p.y > H + pad) continue;
                    const s = Math.max(2, z * 0.14);
                    ctx.beginPath(); ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + s, p.y); ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x - s, p.y); ctx.closePath(); ctx.fill();
                }
            }
        }
        // 2. stations (platform box, name, manager)
        if (L.stations !== false) {
            ctx.font = `${tac ? 12 : Math.max(11, Math.min(16, z * 0.9))}px VT323, monospace`;
            for (const S of this.railStationList()) {
                if (!S.tiles.length) continue;
                let c0 = Infinity, r0 = Infinity, c1 = -Infinity, r1 = -Infinity;
                for (const t of S.tiles) { c0 = Math.min(c0, t.c); r0 = Math.min(r0, t.r); c1 = Math.max(c1, t.c); r1 = Math.max(r1, t.r); }
                const a = w2s(c0 * T, r0 * T), b = w2s((c1 + 1) * T, (r1 + 1) * T);
                if (b.x < -pad || a.x > W + pad || b.y < -pad || a.y > H + pad) continue;
                const ok = this.railMgrOk(S), conn = ok && this.resConnected(S.mgr);
                const occd = S.tiles.some(t => { const v = occ.get(t.k); return v !== undefined && v >= 0; });
                const sel = o.selStation === S.id;
                const edge = tac ? 'rgba(126, 231, 135, 0.7)' : (conn ? '#7ee787' : (ok ? '#f2cc60' : '#ffa657'));
                const w = Math.max(3, b.x - a.x), hh = Math.max(3, b.y - a.y);
                if (tac && z < 4) {   // compact icon at low zoom
                    const cxp = (a.x + b.x) / 2, cyp = (a.y + b.y) / 2;
                    ctx.fillStyle = '#0d1117'; ctx.fillRect(cxp - 3, cyp - 3, 6, 6);
                    ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.strokeRect(cxp - 3, cyp - 3, 6, 6);
                    continue;
                }
                ctx.fillStyle = tac ? 'rgba(46, 160, 67, 0.18)' : (occd ? 'rgba(88, 166, 255, 0.28)' : 'rgba(46, 160, 67, 0.22)');
                ctx.fillRect(a.x, a.y, w, hh);
                ctx.strokeStyle = sel ? '#ffffff' : edge; ctx.lineWidth = sel ? 2 : 1;
                ctx.strokeRect(a.x + 0.5, a.y + 0.5, w - 1, hh - 1);
                if (!tac && ok && S.mgr && z >= 3) {   // the Station Manager
                    const m = S.mgr, sw = (m.fw || m.size || 2) * z, sh = (m.fh || m.size || 2) * z;   // (2x1 manager / old 2x2)
                    const mp = w2s(m.x, m.y);
                    ctx.fillStyle = conn ? 'rgba(126, 231, 135, 0.35)' : 'rgba(242, 204, 96, 0.35)';
                    ctx.fillRect(mp.x - sw / 2, mp.y - sh / 2, sw, sh);
                    ctx.strokeStyle = conn ? '#7ee787' : '#f2cc60'; ctx.strokeRect(mp.x - sw / 2 + 0.5, mp.y - sh / 2 + 0.5, sw - 1, sh - 1);
                    if (z >= 7) { ctx.fillStyle = '#0d1117'; ctx.fillText('M', mp.x - 3, mp.y + 4); }
                }
                if (z >= (tac ? 6 : 3.5) || sel) {
                    const name = S.st.stationName || ('Station ' + S.id);
                    ctx.fillStyle = tac ? 'rgba(230, 237, 243, 0.75)' : '#e6edf3';
                    ctx.fillText(name.toUpperCase(), a.x, a.y - 3);
                    if (!tac && !ok && z >= 5) { ctx.fillStyle = '#ffa657'; ctx.fillText('NO MANAGER', a.x, b.y + 11); }
                }
            }
        }
        // 3. signals & gates
        if (!tac && L.signals !== false && z >= 3.5) {
            for (const t of idx.tiles.values()) {
                if (!t.sig && !t.gate) continue;
                const p = w2s(t.c * T + h, t.r * T + h);
                if (p.x < -pad || p.x > W + pad || p.y < -pad || p.y > H + pad) continue;
                if (t.sig) {
                    const s = t.sig;
                    let red = occ.get(t.k) !== undefined;
                    if (!red && !s.underConstruction) for (let sd = 0; sd < 4; sd++) { if (!(t.m & (1 << sd))) continue; const n = this.railNeighbor(t, sd); if (n && held.get(n.block) !== undefined) { red = true; break; } }
                    const off = z * 0.38, px = s.axis === 'h' ? p.x : p.x + off, py = s.axis === 'h' ? p.y - off : p.y;
                    ctx.fillStyle = '#0d1117'; ctx.beginPath(); ctx.arc(px, py, Math.max(2.4, z * 0.16), 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = s.underConstruction ? '#484f58' : (red ? '#ff4d3a' : (s.type === 'chain_signal' ? '#62d6e6' : '#3fdc5a'));
                    ctx.beginPath(); ctx.arc(px, py, Math.max(1.6, z * 0.11), 0, Math.PI * 2); ctx.fill();
                } else if (t.gate) {
                    const g = t.gate, open = (g.openT || 0) > 0.5;
                    ctx.strokeStyle = g.ruined ? '#6e7681' : (open ? '#7ee787' : '#ff7b72'); ctx.lineWidth = Math.max(1.5, z * 0.14);
                    const ax = g.axis === 'h' ? 0 : 1, ay = g.axis === 'h' ? 1 : 0, half = z * 0.45;
                    ctx.beginPath(); ctx.moveTo(p.x - ax * half, p.y - ay * half); ctx.lineTo(p.x + ax * half, p.y + ay * half); ctx.stroke();
                }
            }
        }
        // 4. trains: one mark per car along its own heading
        if (L.trains !== false) {
            const now = performance.now() / 1000;
            ctx.font = `${Math.max(11, Math.min(15, z * 0.8))}px VT323, monospace`;
            for (const t of this.trains || []) {
                const cars = this.railCars(t);
                if (!cars.length) continue;
                const st = this.railTrainState(t);
                const col = RAILNET_COL[st] || '#8b949e';
                const sel = o.selTrain === t.id;
                const len = Math.max(tac ? 2.5 : 3, z * 0.86), wid = Math.max(tac ? 2 : 2.2, z * 0.5);
                let any = false;
                for (let i = 0; i < cars.length; i++) {
                    const c = cars[i], p = w2s(c.x, c.y);
                    if (p.x < -pad || p.x > W + pad || p.y < -pad || p.y > H + pad) continue;
                    any = true;
                    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(c.angle || 0);
                    ctx.fillStyle = c.wrecked ? RAILNET_COL.wrecked : (tac ? 'rgba(88, 166, 255, 0.85)' : col);
                    ctx.fillRect(-len / 2, -wid / 2, len, wid);
                    if (!tac && c.type === 'locomotive' && z >= 4) { ctx.fillStyle = '#0d1117'; ctx.fillRect(len / 2 - Math.max(1, len * 0.22), -wid / 2, Math.max(1, len * 0.22), wid); }
                    if (sel) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.strokeRect(-len / 2 - 1, -wid / 2 - 1, len + 2, wid + 2); }
                    ctx.restore();
                }
                if (!any) continue;
                const hp = w2s(cars[0].x, cars[0].y);
                if (!tac && L.warnings !== false && (st === 'waiting' || st === 'blocked' || st === 'wrecked')) {
                    const r = Math.max(6, z * 0.9) + (Math.sin(now * 4 + t.id) + 1) * 1.5;
                    ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(hp.x, hp.y, r, 0, Math.PI * 2); ctx.stroke();
                }
                if (sel || (!tac && z >= 6) || (tac && z >= 9)) {
                    ctx.fillStyle = sel ? '#ffffff' : (tac ? 'rgba(165, 214, 255, 0.85)' : '#c9d1d9');
                    ctx.fillText(t.name, hp.x + 6, hp.y - 6);
                }
            }
        }
    },

    // ---- screen ----------------------------------------------------------------------------------------------------
    bindRailNet() {
        const m = document.getElementById('railnet-modal');
        if (!m || m.dataset.bound) return;
        m.dataset.bound = '1';
        const cv = document.getElementById('railnet-canvas');
        document.getElementById('btn-railnet-close').addEventListener('click', () => this.closeRailNet());
        document.getElementById('btn-railnet-fit').addEventListener('click', () => { this.railNetFit(); });
        document.getElementById('btn-railnet-focus').addEventListener('click', () => this.railNetFocusSel());
        m.addEventListener('mousedown', (e) => { if (e.target === m) this.closeRailNet(); });
        const lay = document.getElementById('railnet-layers');
        lay.textContent = '';
        for (const L of RAILNET_LAYERS) {
            const lb = document.createElement('label'); lb.className = 'rn-layer';
            const ck = document.createElement('input'); ck.type = 'checkbox'; ck.dataset.layer = L.k;
            ck.checked = this.railNetLayers()[L.k] !== false;
            ck.addEventListener('change', () => this.railNetSetLayer(L.k, ck.checked));
            lb.appendChild(ck); lb.appendChild(document.createTextNode(L.label));
            lay.appendChild(lb);
        }
        const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) }; };
        cv.addEventListener('mousedown', (e) => {
            e.preventDefault();
            const p = pos(e);
            this._rnDrag = { x: p.x, y: p.y, cx: this._rn.cx, cy: this._rn.cy, moved: false, btn: e.button };
        });
        window.addEventListener('mousemove', (e) => {
            const d = this._rnDrag;
            if (!d || !this.railnetOpen) return;
            const p = pos(e);
            if (Math.hypot(p.x - d.x, p.y - d.y) > 4) d.moved = true;
            if (d.moved) { this._rn.cx = d.cx - (p.x - d.x) / this._rn.z * TILE_SIZE; this._rn.cy = d.cy - (p.y - d.y) / this._rn.z * TILE_SIZE; this._rnDirty = true; }
        });
        window.addEventListener('mouseup', (e) => {
            const d = this._rnDrag;
            this._rnDrag = null;
            if (!d || !this.railnetOpen || d.moved) return;
            const p = pos(e);
            if (d.btn === 2) this.railNetRightClick(p.x, p.y); else this.railNetClick(p.x, p.y);
        });
        cv.addEventListener('contextmenu', (e) => e.preventDefault());
        cv.addEventListener('wheel', (e) => {
            e.preventDefault();
            const p = pos(e), before = this.railNetS2W(p.x, p.y);
            const f = e.deltaY < 0 ? 1.18 : 1 / 1.18;
            this._rn.z = Math.max(RAILNET.minZ, Math.min(RAILNET.maxZ, this._rn.z * f));
            const after = this.railNetS2W(p.x, p.y);
            this._rn.cx += before.x - after.x; this._rn.cy += before.y - after.y;
            this._rnDirty = true;
        }, { passive: false });
        // side panel: delegated clicks on generated rows / buttons
        document.getElementById('railnet-side').addEventListener('click', (e) => {
            const b = e.target.closest && e.target.closest('[data-rn]');
            if (!b || b.disabled) return;
            this.railNetAction(b.dataset.rn, b.dataset.id);
        });
        if (typeof applyPixelIcons === 'function') applyPixelIcons(m);
    },
    openRailNet(focusTrainId) {
        if (!this.running || this.homeOpen || this.gameOver) return false;
        const m = document.getElementById('railnet-modal');
        if (!m) return false;
        this.bindRailNet();
        if (this.tacOpen) this.closeTacticalMap();
        if (this.techOpen) this.closeTechTree(true);
        if (this.logsOpen) this.closeDataLogs(true);
        if (this.statsOpen) this.closeStatistics(true); if (this.contractsOpen) this.closeContracts(true);
        if (this.guideOpen) this.closeGuidebook(true);
        if (this.railOpen) this.closeRailModal();
        this.cancelPendingAction();
        this.keys = {}; this._rnKeys = {};
        this.railnetOpen = true;
        m.style.display = 'flex';
        if (!this._rn) { this._rn = { cx: 0, cy: 0, z: 6, sel: null, pickSend: null }; this.railNetFit(true); }
        this._rn.pickSend = null;
        if (focusTrainId != null && this.railTrain(focusTrainId)) { this._rn.sel = { kind: 'train', id: focusTrainId }; this.railNetFocusSel(); }
        this._rnSig = null; this._rnDirty = true;
        this.closeControlPanel(); this.refreshControlPanel();
        sfx.playRadioAck('select');
        this.renderRailNet(true);
        this.refreshRailNetPanel(true);
        return true;
    },
    closeRailNet(silent = false) {
        const m = document.getElementById('railnet-modal');
        if (m) m.style.display = 'none';
        if (!this.railnetOpen) return false;
        this.railnetOpen = false; this._rnDrag = null; this._rnKeys = {};
        if (this._rn) this._rn.pickSend = null;
        if (!silent) sfx.playRadioAck('select');
        this.refreshControlPanel();
        return true;
    },
    toggleRailNet() { return this.railnetOpen ? this.closeRailNet() : this.openRailNet(); },
    railNetCanvas() {
        const cv = document.getElementById('railnet-canvas');
        if (!cv) return null;
        const wrap = cv.parentElement;
        const w = Math.max(200, Math.floor(wrap.clientWidth)), h = Math.max(160, Math.floor(wrap.clientHeight));
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; this._rnDirty = true; }
        return cv;
    },
    railNetW2S(x, y) { const r = this._rn, cv = this._rnCv; return { x: (x - r.cx) / TILE_SIZE * r.z + cv.width / 2, y: (y - r.cy) / TILE_SIZE * r.z + cv.height / 2 }; },
    railNetS2W(sx, sy) { const r = this._rn, cv = this._rnCv || document.getElementById('railnet-canvas'); return { x: (sx - cv.width / 2) / r.z * TILE_SIZE + r.cx, y: (sy - cv.height / 2) / r.z * TILE_SIZE + r.cy }; },
    // frame every piece of track (or the HQ when there is none yet)
    railNetFit(quiet) {
        const idx = this.railIndex();
        let c0 = Infinity, r0 = Infinity, c1 = -Infinity, r1 = -Infinity;
        for (const t of idx.tiles.values()) { if (!t.kind) continue; c0 = Math.min(c0, t.c); r0 = Math.min(r0, t.r); c1 = Math.max(c1, t.c); r1 = Math.max(r1, t.r); }
        for (const t of this.trains || []) for (const c of this.railCars(t)) { const cc = Math.floor(c.x / TILE_SIZE), rr = Math.floor(c.y / TILE_SIZE); c0 = Math.min(c0, cc); r0 = Math.min(r0, rr); c1 = Math.max(c1, cc); r1 = Math.max(r1, rr); }
        const cv = this.railNetCanvas() || { width: 900, height: 560 };
        this._rnCv = cv;
        if (!isFinite(c0)) {
            const hq = this.entities.find(e => e.type === 'hq' && e.faction === 'player');
            this._rn.cx = hq ? hq.x : MAP_WIDTH / 2; this._rn.cy = hq ? hq.y : MAP_HEIGHT / 2; this._rn.z = 7;
        } else {
            this._rn.cx = (c0 + c1 + 1) / 2 * TILE_SIZE; this._rn.cy = (r0 + r1 + 1) / 2 * TILE_SIZE;
            const zx = cv.width / Math.max(8, c1 - c0 + 6), zy = cv.height / Math.max(8, r1 - r0 + 6);
            this._rn.z = Math.max(RAILNET.minZ, Math.min(16, Math.min(zx, zy)));
        }
        this._rnDirty = true;
        if (!quiet) sfx.playRadioAck('select');
    },
    railNetFocusSel() {
        const s = this._rn && this._rn.sel;
        if (!s) return;
        if (s.kind === 'train') { const t = this.railTrain(s.id); const c = t && this.railCars(t)[0]; if (c) { this._rn.cx = c.x; this._rn.cy = c.y; this._rn.follow = t.id; } }
        else { const S = this.railStation(s.id); if (S && S.tiles.length) { const m = S.tiles[Math.floor(S.tiles.length / 2)]; this._rn.cx = m.c * TILE_SIZE + 16; this._rn.cy = m.r * TILE_SIZE + 16; this._rn.follow = null; } }
        this._rn.z = Math.max(this._rn.z, 9);
        this._rnDirty = true;
    },
    // what lies under a screen point: the nearest train car (by its train), else a station platform / manager
    railNetPick(sx, sy) {
        let best = null, bd = RAILNET.pick;
        for (const t of this.trains || []) for (const c of this.railCars(t)) {
            const p = this.railNetW2S(c.x, c.y), d = Math.hypot(p.x - sx, p.y - sy);
            if (d < bd) { bd = d; best = { kind: 'train', id: t.id }; }
        }
        if (best) return best;
        const w = this.railNetS2W(sx, sy), c = Math.floor(w.x / TILE_SIZE), r = Math.floor(w.y / TILE_SIZE);
        const slack = Math.max(0, Math.ceil(6 / this._rn.z));
        for (const S of this.railStationList()) {
            if (S.tiles.some(t => Math.abs(t.c - c) <= slack && Math.abs(t.r - r) <= slack)) return { kind: 'station', id: S.id };
            if (S.mgr && Math.abs(S.mgr.x - w.x) <= TILE_SIZE * 1.2 && Math.abs(S.mgr.y - w.y) <= TILE_SIZE * 1.2) return { kind: 'station', id: S.id };
        }
        return null;
    },
    railNetClick(sx, sy) {
        const hit = this.railNetPick(sx, sy);
        const ps = this._rn.pickSend;
        if (ps != null) {   // SEND TO: the next station clicked is the destination
            if (hit && hit.kind === 'station') { const t = this.railTrain(ps); this._rn.pickSend = null; if (t) this.railSendTo(t, hit.id); this._rnSig = null; this.refreshRailNetPanel(true); return; }
            this._rn.pickSend = null; this.showRadio('🚆 SEND TO CANCELLED.'); this._rnSig = null; this.refreshRailNetPanel(true); return;
        }
        this._rn.sel = hit; this._rn.follow = null;
        this._rnSig = null; this._rnDirty = true;
        sfx.playRadioAck('select');
        this.refreshRailNetPanel(true);
    },
    // right-click a station with a train selected = SEND TO (the ordinary order)
    railNetRightClick(sx, sy) {
        const s = this._rn.sel, hit = this.railNetPick(sx, sy);
        if (s && s.kind === 'train' && hit && hit.kind === 'station') { const t = this.railTrain(s.id); if (t) this.railSendTo(t, hit.id); this._rnSig = null; this.refreshRailNetPanel(true); }
    },
    railNetAction(act, id) {
        const s = this._rn.sel;
        const t = s && s.kind === 'train' ? this.railTrain(s.id) : null;
        const S = s && s.kind === 'station' ? this.railStation(s.id) : null;
        switch (act) {
            case 'pick': { const [k, v] = (id || '').split(':'); this._rn.sel = { kind: k, id: +v }; this.railNetFocusSel(); break; }
            case 'deselect': this._rn.sel = null; break;
            case 'start': if (t) this.railStart(t); break;
            case 'pause': if (t) this.railPause(t, true); break;
            case 'resume': if (t) this.railPause(t, false); break;
            case 'stop': if (t) this.railStop(t); break;
            case 'sched': if (t) this.openRailModal('schedule', t.id); break;   // layered above this screen; closing it returns here
            case 'send': if (t && this.railRequireValid(t)) { this._rn.pickSend = t.id; this.showRadio(`🚆 CLICK A STATION ON THE NETWORK MAP TO SEND ${t.name.toUpperCase()} THERE.`); } break;
            case 'mods': this._rnMods = !this._rnMods; break;
            case 'focus': this.railNetFocusSel(); break;
            case 'view': {
                const c = t ? this.railCars(t)[0] : (S && S.tiles.length ? { x: S.tiles[0].c * TILE_SIZE + 16, y: S.tiles[0].r * TILE_SIZE + 16 } : null);
                if (c) { this.closeRailNet(); this.panCameraToWorld(c.x, c.y); if (t && t.primary) { this.selectedIds.clear(); this.selectedIds.add(t.primary); this.updateSelectionUI(); this.updateCommandGrid(); } }
                break;
            }
            case 'stcfg': if (S) this.openRailModal('station', S.id); break;
            case 'strename': if (S) this.openRailModal('station', S.id, true); break;
            case 'stmgr': if (S && S.mgr) this.openRailModal('station', S.id); break;
            case 'list': this.openRailModal('network'); break;
        }
        this._rnSig = null; this._rnDirty = true;
        this.refreshRailNetPanel(true);
    },
    railNetApplyKeys(dt) {
        const k = this._rnKeys || {};
        const sp = RAILNET.panSpeed * dt / Math.max(0.5, this._rn.z / 6);
        let mv = false;
        if (k.KeyW || k.ArrowUp) { this._rn.cy -= sp; mv = true; }
        if (k.KeyS || k.ArrowDown) { this._rn.cy += sp; mv = true; }
        if (k.KeyA || k.ArrowLeft) { this._rn.cx -= sp; mv = true; }
        if (k.KeyD || k.ArrowRight) { this._rn.cx += sp; mv = true; }
        if (mv) { this._rn.follow = null; this._rnDirty = true; }
    },
    // called every frame from the loop while open; draws at RAILNET.fps
    renderRailNet(force) {
        if (!this.railnetOpen) return;
        const now = performance.now();
        const dt = Math.min(0.1, (now - (this._rnLastT || now)) / 1000);
        this._rnLastT = now;
        this.railNetApplyKeys(dt);
        if (this._rn.follow != null) { const t = this.railTrain(this._rn.follow); const c = t && this.railCars(t)[0]; if (c) { this._rn.cx = c.x; this._rn.cy = c.y; } }
        if (!force && now - (this._rnDrawAt || 0) < 1000 / RAILNET.fps) return;
        this._rnDrawAt = now;
        const cv = this.railNetCanvas();
        if (!cv) return;
        this._rnCv = cv;
        const ctx = cv.getContext('2d');
        const W = cv.width, H = cv.height, z = this._rn.z;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#07090a'; ctx.fillRect(0, 0, W, H);
        const layers = this.railNetLayers();
        if (layers.terrain !== false) {
            const L = this.tacTerrainLayer();
            const lp = this.railNetW2S(L.c0 * TILE_SIZE, L.r0 * TILE_SIZE);
            ctx.globalAlpha = 0.42;
            ctx.drawImage(L.cv, Math.round(lp.x), Math.round(lp.y), Math.round(L.cols * z), Math.round(L.rows * z));
            ctx.globalAlpha = 1;
        }
        // faint tile grid when zoomed in
        if (z >= 10) {
            ctx.strokeStyle = 'rgba(139, 148, 158, 0.07)'; ctx.lineWidth = 1; ctx.beginPath();
            const w0 = this.railNetS2W(0, 0);
            const ox = ((Math.floor(w0.x / TILE_SIZE) * TILE_SIZE) - this._rn.cx) / TILE_SIZE * z + W / 2;
            const oy = ((Math.floor(w0.y / TILE_SIZE) * TILE_SIZE) - this._rn.cy) / TILE_SIZE * z + H / 2;
            for (let x = ox; x < W; x += z) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, H); }
            for (let y = oy; y < H; y += z) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W, Math.round(y) + 0.5); }
            ctx.stroke();
        }
        const sel = this._rn.sel;
        this.drawRailSchematic(ctx, (x, y) => this.railNetW2S(x, y), z, { layers, W, H, selTrain: sel && sel.kind === 'train' ? sel.id : null, selStation: sel && sel.kind === 'station' ? sel.id : null });
        // empty network hint / pick hint
        ctx.font = '15px VT323, monospace';
        if (!this.railIndex().tiles.size) { ctx.fillStyle = '#8b949e'; ctx.fillText('NO RAILWAY YET — ENGINEERS BUILD TRACK FROM ENGINEER → RAILROADS [E].', 14, H - 14); }
        if (this._rn.pickSend != null) { ctx.fillStyle = '#f2cc60'; ctx.fillText('SEND TO: CLICK A STATION (ANY OTHER CLICK CANCELS)', 14, 20); }
        ctx.fillStyle = 'rgba(139, 148, 158, 0.8)';
        ctx.fillText(`ZOOM ${z.toFixed(1)} · DRAG / WASD PAN · WHEEL ZOOM · RIGHT-CLICK A STATION = SEND SELECTED TRAIN`, 14, H - (this.railIndex().tiles.size ? 10 : 30));
        this._rnPanelT = (this._rnPanelT || 0) - dt;
        if (this._rnPanelT <= 0) { this._rnPanelT = 0.4; this.refreshRailNetPanel(); }
    },

    // ---- side panel (DOM via textContent only, signature-gated) ---------------------------------------------------
    refreshRailNetPanel(force) {
        if (!this.railnetOpen) return;
        const sum = this.railNetSummary();
        const sumEl = document.getElementById('railnet-summary');
        if (sumEl) sumEl.textContent = `TRAINS ${sum.trains} · ACTIVE ${sum.active} · STATIONS ${sum.stations} · WAITING ${sum.waiting} · BLOCKED ${sum.blocked} · DAMAGED ${sum.damaged}${sum.layers ? ' · LAYING ' + sum.layers : ''}`;
        const s = this._rn.sel;
        let sig;
        if (s && s.kind === 'train') {
            const t = this.railTrain(s.id);
            if (!t) { this._rn.sel = null; return this.refreshRailNetPanel(true); }
            const cars = this.railCars(t), c0 = cars[0];
            sig = ['t', t.id, t.name, this.railTrainState(t), t.mode, t.paused, t.dest, t.dwell ? t.dwell.st : '', Math.round(t.v / 5), t.status, t.why, c0 ? this.formatGrid(c0.x, c0.y) : '', JSON.stringify(this.railCargo(t)), this.trainCondition(t).pct, t.sched.stops.length, t.sched.cur, this._rnMods, this._rn.pickSend, cars.map(c => Math.round(c.hp / 50)).join(','), t.lay ? (t.lay.queue || []).length : -1].join('|');
        } else if (s && s.kind === 'station') {
            const S = this.railStation(s.id);
            if (!S) { this._rn.sel = null; return this.refreshRailNetPanel(true); }
            const inc = (this.trains || []).filter(t => t.dest === S.id).map(t => t.id + ':' + Math.round(t.v / 10));
            sig = ['s', S.id, S.st.stationName, S.len, !!this.railMgrOk(S), S.mgr ? this.resConnected(S.mgr) : 0, inc.join(','), S.tiles.map(x => (this._railOcc && this._railOcc.get(x.k)) || '').join(','), S.mgr ? JSON.stringify(S.mgr.rcfg || null) : ''].join('|');
        } else {
            sig = ['l', (this.trains || []).map(t => t.id + t.name + this.railTrainState(t)).join(','), this.railStationList().map(S => S.id + (S.st.stationName || '')).join(',')].join('|');
        }
        if (!force && sig === this._rnSig) return;
        this._rnSig = sig;
        const side = document.getElementById('railnet-side');
        if (!side) return;
        side.textContent = '';
        const el = (tag, cls, txt, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined && txt !== null) e.textContent = txt; (parent || side).appendChild(e); return e; };
        const row = (k, v, col, parent) => { const r = el('div', 'rn-row', null, parent); el('span', 'rn-k', k, r); const vv = el('span', 'rn-v', v, r); if (col) vv.style.color = col; return r; };
        const act = (icon, label, key, title, disabled, parent) => {
            const b = makePixelButton('rn-btn', icon, label, title);
            b.dataset.rn = key; b.disabled = !!disabled;
            (parent || side).appendChild(b);
            return b;
        };
        if (s && s.kind === 'train') {
            const t = this.railTrain(s.id), cars = this.railCars(t), c0 = cars[0];
            const st = this.railTrainState(t), cg = this.railCargo(t), cond = this.trainCondition(t);
            const head = el('div', 'rn-title', null);
            const dot = el('span', 'rn-dot', null, head); dot.style.background = RAILNET_COL[st];
            el('span', null, t.name.toUpperCase(), head);
            row('STATE', ({ moving: 'MOVING', dwell: 'AT STATION', waiting: 'WAITING', blocked: 'BLOCKED', idle: 'IDLE', invalid: 'INCOMPLETE', damaged: 'DAMAGED', wrecked: 'WRECKED', laying: 'LAYING TRACK' })[st] + (t.paused ? ' (PAUSED)' : ''), RAILNET_COL[st]);
            row('MODE', t.mode === 'auto' ? 'AUTOMATIC SCHEDULE' : (t.mode === 'goto' ? 'MANUAL (SEND TO)' : (t.mode === 'lay' ? 'TRACK LAYER' : 'STOPPED')));
            row('LOCATION', c0 ? 'GRID ' + this.formatGrid(c0.x, c0.y) : '—');
            row('DESTINATION', t.dwell ? 'AT ' + this.railStationName(t.dwell.st).toUpperCase() : (t.dest != null ? this.railStationName(t.dest).toUpperCase() : '—'));
            row('SPEED', `${Math.round(t.v)} / ${Math.round(this.railVmax(t))} PX/S`);
            row('CONDITION', `${cond.pct}%${cond.wrecked ? ` · ${cond.wrecked} WRECKED` : ''}${cond.damaged ? ` · ${cond.damaged} DAMAGED` : ''}`, cond.wrecked ? '#ff7b72' : (cond.pct < 70 ? '#ffa657' : '#7ee787'));
            const cargo = [];
            if (cg.nRes) cargo.push(`SCRAP ${Math.round(cg.scrap)}/${cg.capScrap} · OIL ${Math.round(cg.fuel)}/${cg.capFuel}`);
            if (cg.nAmmo) cargo.push(`SUPPLY ${Math.round(cg.ammo)}/${cg.ammoCap}`);
            if (cg.seats) cargo.push(`TROOPS ${cg.units}/${cg.seats}`);
            const tl = cars.find(c => c.type === 'tracklayer');
            if (tl) cargo.push(`RAILS ${tl.rails || 0}/${this.trackLayerCap ? this.trackLayerCap(tl) : 30}`);
            row('CARGO', cargo.length ? cargo.join(' · ') : 'NONE');
            if (t.sched.stops.length) row('SCHEDULE', t.sched.stops.map((x, i) => (i === t.sched.cur && t.mode === 'auto' ? '▶' : '') + this.railStationName(x.st)).join(' → ') + (t.sched.repeat ? ' ↺' : ''));
            else row('SCHEDULE', 'NO STOPS');
            const why = !t.valid ? t.why : (t.status || (t.dwell && t.dwell.why && t.dwell.why.length ? t.dwell.why.join(' · ') : ''));
            if (why) row('STATUS', why, '#ffa657');
            if (this._rnMods) {
                const box = el('div', 'rn-mods');
                cars.forEach((c, i) => {
                    const nm = (BUILDING_DEFS[c.type] ? BUILDING_DEFS[c.type].name : c.type).toUpperCase();
                    let x = '';
                    if (c.type === 'car_res') x = ` · ${Math.round(c.res.scrap)} S / ${Math.round(c.res.fuel)} O · T${c.tier || 0}`;
                    else if (c.type === 'car_ammo') x = ` · ${Math.round(this.cargoWeight(c))}/${c.cargoCapacity} · T${c.tier || 0}`;
                    else if (c.type === 'car_unit') x = ` · ${this.passengerLoad(c)}/${c.capacity} SEATS`;
                    else if (c.type === 'locomotive' && this.railFuelOn()) x = ` · FUEL ${Math.round(c.fuel)}`;
                    else if (c.type === 'tracklayer') x = ` · RAILS ${c.rails || 0}`;
                    const line = el('div', 'rn-mod', `${i + 1}. ${nm}${x} · ${c.wrecked ? 'WRECK' : Math.round(c.hp / c.maxHp * 100) + '% HP'}`, box);
                    if (c.wrecked) line.style.color = '#ff7b72'; else if (c.hp < c.maxHp * 0.7) line.style.color = '#ffa657';
                });
            }
            const bar = el('div', 'rn-acts');
            if (t.mode === 'auto' && !t.paused) act('rail_pause', 'PAUSE', 'pause', 'Pause the automatic schedule', false, bar);
            else if (t.mode === 'auto' && t.paused) act('rail_start', 'RESUME', 'resume', 'Resume the schedule', false, bar);
            else act('rail_start', 'START', 'start', 'Start the automatic schedule', !t.valid, bar);
            act('stop', 'STOP', 'stop', 'Brake to a stop (the schedule is kept)', false, bar);
            act('rail_schedule', 'SCHEDULE', 'sched', 'Open the schedule screen', false, bar);
            act('rail_send', this._rn.pickSend === t.id ? 'PICK STATION' : 'SEND TO', 'send', 'Click a station on the map', !t.valid, bar);
            act('rail_config', this._rnMods ? 'HIDE MODULES' : 'MODULES', 'mods', 'Inspect cargo / modules', false, bar);
            act('target_loc', 'FOCUS', 'focus', 'Centre the map on the train (follows it)', false, bar);
            act('rail_dir', 'VIEW', 'view', 'Close this screen and select the train on the battlefield', false, bar);
            act('close', 'DESELECT', 'deselect', 'Back to the list', false, bar);
        } else if (s && s.kind === 'station') {
            const S = this.railStation(s.id);
            const ok = this.railMgrOk(S), conn = ok && this.resConnected(S.mgr);
            const head = el('div', 'rn-title', null);
            const dot = el('span', 'rn-dot', null, head); dot.style.background = conn ? '#7ee787' : (ok ? '#f2cc60' : '#ffa657');
            el('span', null, (S.st.stationName || 'Station ' + S.id).toUpperCase(), head);
            row('PLATFORM', `${S.len} TILES (TRAINS UP TO ${S.len} CARS)`);
            row('MANAGER', ok ? 'OPERATIONAL' : 'NONE — TRAINS CANNOT LOAD / UNLOAD', ok ? '#7ee787' : '#ff7b72');
            row('STORAGE', ok ? (conn ? 'CONNECTED TO A STORAGE NETWORK' : 'NOT CONNECTED') : '—', conn ? '#7ee787' : '#ffa657');
            if (ok) {
                const cfg = S.mgr.rcfg || this.railDefaultCfg();
                const on = (v) => v === false ? 'OFF' : 'ON';
                row('RULES', `LOAD RES ${on(cfg.resLoad)} · UNLOAD RES ${on(cfg.resUnload)} · LOAD AMMO ${on(cfg.ammoLoad)} · UNLOAD AMMO ${on(cfg.ammoUnload)} · UNITS ${on(cfg.units)} · REFUEL ${on(cfg.refuel)}`);
            }
            const occT = new Set(S.tiles.map(x => this._railOcc && this._railOcc.get(x.k)).filter(v => v !== undefined && v >= 0));
            row('PLATFORM', occT.size ? 'OCCUPIED BY ' + [...occT].map(id => (this.railTrain(id) || { name: '?' }).name.toUpperCase()).join(', ') : 'FREE', occT.size ? '#58a6ff' : '#8b949e');
            const inc = (this.trains || []).filter(t => t.dest === S.id);
            row('INCOMING', inc.length ? inc.map(t => t.name.toUpperCase() + (t.dwell && t.dwell.st === S.id ? ' (HERE)' : '')).join(', ') : 'NONE');
            const bar = el('div', 'rn-acts');
            act('rail_config', 'CONFIGURE', 'stcfg', 'Load / unload rules and details', false, bar);
            act('rail_rename', 'RENAME', 'strename', 'Rename the station', false, bar);
            act('b_stationmgr', 'MANAGER', 'stmgr', 'Open the Station Manager settings', !ok, bar);
            act('target_loc', 'FOCUS', 'focus', 'Centre the map on the station', false, bar);
            act('rail_dir', 'VIEW', 'view', 'Close this screen and look at the station', false, bar);
            act('close', 'DESELECT', 'deselect', 'Back to the list', false, bar);
        } else {
            el('div', 'rn-head2', 'TRAINS');
            const trains = (this.trains || []).slice().sort((a, b) => a.id - b.id);
            if (!trains.length) el('div', 'rn-empty', 'No trains yet.');
            for (const t of trains) {
                const st = this.railTrainState(t);
                const b = el('button', 'rn-item'); b.dataset.rn = 'pick'; b.dataset.id = 'train:' + t.id;
                const d = el('span', 'rn-dot', null, b); d.style.background = RAILNET_COL[st];
                el('span', 'rn-name', t.name, b);
                el('span', 'rn-sub', t.dest != null ? '→ ' + this.railStationName(t.dest) : st.toUpperCase(), b);
            }
            el('div', 'rn-head2', 'STATIONS');
            const sts = this.railStationList();
            if (!sts.length) el('div', 'rn-empty', 'No stations yet.');
            for (const S of sts) {
                const ok = this.railMgrOk(S);
                const b = el('button', 'rn-item'); b.dataset.rn = 'pick'; b.dataset.id = 'station:' + S.id;
                const d = el('span', 'rn-dot', null, b); d.style.background = ok ? (this.resConnected(S.mgr) ? '#7ee787' : '#f2cc60') : '#ffa657';
                el('span', 'rn-name', S.st.stationName || 'Station ' + S.id, b);
                el('span', 'rn-sub', `${S.len} tiles${ok ? '' : ' · no manager'}`, b);
            }
            const warns = this.railWarnings ? this.railWarnings() : [];
            const comps = this.railNetComponents();
            const lone = comps.info.filter(c => !c.stations && c.tiles >= 2).length;
            if (lone) warns.push(`${lone} track segment${lone > 1 ? 's are' : ' is'} not connected to any station (red on the map).`);
            if (warns.length) { el('div', 'rn-head2', 'WARNINGS'); for (const w of warns.slice(0, 8)) el('div', 'rn-warn', w); }
            const bar = el('div', 'rn-acts');
            act('rail_network', 'STATUS LIST', 'list', 'The text network status list', false, bar);
            el('div', 'rn-legend', 'Track: tan = free · amber = reserved block · orange = occupied · purple = obstruction · red = no station · dashed = unfinished. Trains: blue moving · green at station · yellow waiting · orange blocked · red wrecked · violet laying track.');
        }
    }
});
