'use strict';
// Minimap / radar
defineGameMethods({
    // minimap frame: the whole map (V11: the standard map is not square — shown letterboxed inside the square radar)
    minimapFrame() {
        const S = Math.max(MAP_COLS, MAP_ROWS), c0 = Math.floor((MAP_COLS - S) / 2), r0 = Math.floor((MAP_ROWS - S) / 2);
        return { ox: c0 * TILE_SIZE, oy: r0 * TILE_SIZE, W: S * TILE_SIZE, H: S * TILE_SIZE, c0, r0, cols: S, rows: S };
    },
    renderMinimap() {
        const mctx = this.mctx;
        const mw = this.minimap.width;
        const mh = this.minimap.height;
        mctx.fillStyle = '#06090d';
        mctx.fillRect(0, 0, mw, mh);

        if (!this.terrain || this.terrain.length === 0) return;

        const M = this.minimapFrame();
        const sx = mw / M.cols;
        const sy = mh / M.rows;

        // V11: the terrain / fog / structure base is cached and refreshed a few times a second (the larger island
        // map would otherwise cost ~20k fillRects per frame); everything that moves is drawn live below.
        const now = performance.now();
        const reveal = this.fogRevealed();   // V11.2
        const key = M.c0 + ':' + M.r0 + ':' + mw + ':' + mh + (reveal ? ':R' : '');
        if (!this._miniCache || this._miniCache.key !== key || now - this._miniCacheAt > 350) {
            if (!this._miniCache || this._miniCache.key !== key) { const cv = document.createElement('canvas'); cv.width = mw; cv.height = mh; this._miniCache = { key, cv }; }
            const bc = this._miniCache.cv.getContext('2d');
            bc.fillStyle = '#06090d'; bc.fillRect(0, 0, mw, mh);
            // V14 (New Jersey Sector): one pixel per tile into an ImageData, then ONE scaled draw (the nyc4 world has
            // ~100k tiles — per-tile fillRects every 350 ms cost several ms). Colours unchanged.
            const cols = M.cols, rows = M.rows;
            if (!this._miniImg || this._miniImg.width !== cols || this._miniImg.height !== rows) {
                this._miniImg = new ImageData(cols, rows);
                this._miniTileCv = createPixelCanvas(cols, rows, () => {});
            }
            const px = this._miniImg.data;
            px.fill(0);
            const MINI_RGB = this._miniRgb || (this._miniRgb = {
                water: [14, 29, 43], mainland: [20, 26, 32], road: [54, 61, 71], park: [36, 54, 34], rubble: [79, 67, 60], bridge: [110, 118, 129],
                quay: [58, 64, 72], checkpoint: [180, 85, 45], oilfield: [43, 36, 28], concrete: [58, 61, 63], tarmac: [42, 46, 43], milgrass: [44, 45, 28], other: [38, 44, 52] });
            for (let r = M.r0; r < M.r0 + rows; r++) {
                const tRow = this.terrain[r], fRow = this.fog[r];
                if (!tRow || !fRow) continue;
                for (let c = M.c0; c < M.c0 + cols; c++) {
                    const t = tRow[c];
                    if (t === undefined) continue;
                    if (t !== 'water' && t !== 'mainland' && !fRow[c] && !(reveal && fRow[c] !== undefined)) continue;   // far shores & water always (V11.1)
                    const rgb = MINI_RGB[t] || MINI_RGB.other, o = ((r - M.r0) * cols + (c - M.c0)) * 4;
                    px[o] = rgb[0]; px[o + 1] = rgb[1]; px[o + 2] = rgb[2]; px[o + 3] = 255;
                }
            }
            this._miniTileCv.getContext('2d').putImageData(this._miniImg, 0, 0);
            bc.imageSmoothingEnabled = true;
            bc.drawImage(this._miniTileCv, 0, 0, mw, mh);
            // City skyscrapers & buildings on radar
            for (const b of this.cityStructures) {
                bc.fillStyle = '#57606a';
                // V13: only the sections still standing
                this.forEachStandingRun(b, (c, r, w, h) => bc.fillRect((c - M.c0) * sx, (r - M.r0) * sy, w * sx, h * sy));
            }
            this._miniCacheAt = now;
        }
        mctx.drawImage(this._miniCache.cv, 0, 0);

        // Subtle District Borders on Minimap
        for (const d of this.districts) {
            mctx.strokeStyle = d.status === 'reclaimed' ? 'rgba(63, 185, 80, 0.5)' : 'rgba(248, 81, 73, 0.35)';
            mctx.lineWidth = 1;
            mctx.strokeRect((d.c1 - M.c0) * sx, (d.r1 - M.r0) * sy, (d.c2 - d.c1 + 1) * sx, (d.r2 - d.r1 + 1) * sy);
        }

        this.renderRailMinimap(mctx, (x) => ((x - M.ox) / M.W) * mw, (y) => ((y - M.oy) / M.H) * mh, mw / M.W);   // V14: track & trains
        this.drawRadZoneMarkers(mctx, (x, y) => ({ x: ((x - M.ox) / M.W) * mw, y: ((y - M.oy) / M.H) * mh }), mw / M.W);
        this.drawBiomassMinimap(mctx, M, mw, mh);   // Story (biomass): the creep
        this.drawStoryMinimap(mctx, (p) => ({ x: ((p.x - M.ox) / M.W) * mw, y: ((p.y - M.oy) / M.H) * mh }));   // Story: the objective
        this.drawContractMinimap(mctx, (p) => ({ x: ((p.x - M.ox) / M.W) * mw, y: ((p.y - M.oy) / M.H) * mh }));   // Contracts   // V14 fix: radiation zones until they expire
        // Perf: the infected colour is set once per run of infected dots instead of once per dot (thousands with the
        // Fog of War cheat); every other dot sets its own colour as before and ends the run. Same fillRects, same order.
        let zFill = false;
        for (const ent of this.entities) {
            if (ent.railFlat || ent.category === 'traincar') continue;   // V14: drawn above
            const mx = ((ent.x - M.ox) / M.W) * mw;
            const my = ((ent.y - M.oy) / M.H) * mh;

            if (ent.category === 'depot') {
                zFill = false;
                mctx.fillStyle = '#f2cc60';
                mctx.fillRect(mx - 2, my - 2, 4, 4);
            } else if (this.isMemoryEntity(ent)) {
                continue; // drawn from last-known memory below (Update 3 fog fix)
            } else if (ent.faction === 'player') {
                zFill = false;
                mctx.fillStyle = ent.category === 'building' ? '#58a6ff' : (ent.infected ? '#a6e22e' : '#3fb950');
                const sz = ent.category === 'building' ? 3 : 2;
                mctx.fillRect(mx - sz / 2, my - sz / 2, sz, sz);
            } else if (ent.faction === 'zombie') {
                const tc = Math.floor(ent.x / TILE_SIZE);
                const tr = Math.floor(ent.y / TILE_SIZE);
                if (reveal ? this.isWorldPointVisible(ent.x, ent.y) : (this.fog[tr] && this.fog[tr][tc] === 2)) {
                    if (!zFill) { mctx.fillStyle = '#f85149'; zFill = true; }
                    if (ent.type === 'alpha') { mctx.fillStyle = '#ffffff'; mctx.fillRect(mx - 3, my - 3, 6, 6); mctx.fillStyle = '#ff2d1a'; mctx.fillRect(mx - 2, my - 2, 4, 4); zFill = false; continue; }   // V15
                    mctx.fillRect(mx - 1, my - 1, 2, 2);
                }
            } else if (ent.faction === 'merc' || ent.faction === 'survivor' || ent.category === 'shelter') {
                const tc = Math.floor(ent.x / TILE_SIZE);
                const tr = Math.floor(ent.y / TILE_SIZE);
                const f = reveal ? (this.isWorldPointVisible(ent.x, ent.y) ? 2 : 0) : (this.fog[tr] ? this.fog[tr][tc] : 0);
                if (ent.category === 'merc' && f === 2) {
                    zFill = false;
                    mctx.fillStyle = '#ffa657';
                    mctx.fillRect(mx - 1, my - 1, 2, 2);
                } else if (ent.category === 'survivor' && f === 2) {
                    zFill = false;
                    mctx.fillStyle = '#56d4dd';
                    mctx.fillRect(mx - 1, my - 1, 2, 2);
                }
            }
        }

        // Update 3 FOG FIX: hives, bandit structures & shelters at their LAST KNOWN positions only
        for (const snap of this.knownStructures.values()) {
            const mx = ((snap.x - M.ox) / M.W) * mw;
            const my = ((snap.y - M.oy) / M.H) * mh;
            if (snap.category === 'hive') {
                mctx.fillStyle = '#ff7b72';
                mctx.beginPath();
                mctx.arc(mx, my, 3.6, 0, Math.PI * 2);
                mctx.fill();
            } else if (snap.category === 'mercstruct' && snap.samSite) {   // V14 (New Jersey Sector): a discovered SAM site
                mctx.fillStyle = '#ff5a5a';
                mctx.beginPath(); mctx.moveTo(mx, my - 3); mctx.lineTo(mx + 3, my + 2.5); mctx.lineTo(mx - 3, my + 2.5); mctx.closePath(); mctx.fill();
            } else if (snap.category === 'mercstruct') {
                mctx.fillStyle = '#ffa657';
                mctx.fillRect(mx - 1.5, my - 1.5, 3, 3);
            } else if (snap.category === 'shelter' && !snap.opened) {
                mctx.fillStyle = '#56d4dd';
                mctx.fillRect(mx - 1.5, my - 1.5, 3, 3);
            } else if (snap.category === 'item') {   // V11: special items on the ground
                mctx.fillStyle = '#d2a8ff';
                mctx.fillRect(mx - 1.5, my - 1.5, 3, 3);
            } else if (snap.abandoned) {
                mctx.fillStyle = '#8b949e';
                mctx.fillRect(mx - 1, my - 1, 2, 2);
            }
        }

        // V15: tremors — a Burrower is about to break out there
        for (const b of this.burrows) {
            if (b.warn < 0 || !this.isWorldPointVisible(b.ex, b.ey)) continue;
            mctx.strokeStyle = '#ffa657'; mctx.lineWidth = 1.5;
            mctx.beginPath(); mctx.arc(((b.ex - M.ox) / M.W) * mw, ((b.ey - M.oy) / M.H) * mh, 2 + (this.elapsedTime * 2 % 1) * 6, 0, Math.PI * 2); mctx.stroke();
        }

        // Survivor intel zones on radar (estimates; confirmed signals pinpointed)
        if (this.showIntel) {
            for (const sig of this.survivorIntel) {
                if (sig.status === 'unknown') {
                    mctx.strokeStyle = 'rgba(86, 212, 221, 0.8)';
                    mctx.lineWidth = 1;
                    mctx.setLineDash([2, 2]);
                    mctx.beginPath();
                    mctx.arc(((sig.x - M.ox) / M.W) * mw, ((sig.y - M.oy) / M.H) * mh, Math.max(3, (sig.radius / M.W) * mw), 0, Math.PI * 2);
                    mctx.stroke();
                    mctx.setLineDash([]);
                } else if (sig.status === 'confirmed') {
                    mctx.fillStyle = '#56d4dd';
                    mctx.beginPath();
                    mctx.arc(((sig.trueX - M.ox) / M.W) * mw, ((sig.trueY - M.oy) / M.H) * mh, 2.6, 0, Math.PI * 2);
                    mctx.fill();
                }
            }
        }

        // Viewport Frame
        const z = this.cam.zoom || 1.0;
        const vx = ((this.cam.x - M.ox) / M.W) * mw;
        const vy = ((this.cam.y - M.oy) / M.H) * mh;
        const vw = ((this.canvas.width / z) / M.W) * mw;
        const vh = ((this.canvas.height / z) / M.H) * mh;
        mctx.strokeStyle = '#ffffff';
        mctx.lineWidth = 1.2;
        mctx.strokeRect(vx, vy, vw, vh);
    }
});
