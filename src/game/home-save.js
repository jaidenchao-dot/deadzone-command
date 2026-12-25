'use strict';
// Home screen (tabs, city maps, settings) and the save / load system
defineGameMethods({
    // ========================================================================
    // UPDATE 5: HOME SCREEN (CITY MAPS, SETTINGS, SAVED GAMES) & SAVE SYSTEM
    // ========================================================================
    openHome(tab) {
        this.homeOpen = true;
        this._pendingConfirm = null;
        document.getElementById('start-modal').style.display = 'flex';
        this.showHomeTab(tab || 'briefing');
        this.refreshHomeButtons();
        this.renderSaveSlots();
        this.setHomeNote('');
    },

    closeHome() {
        document.getElementById('start-modal').style.display = 'none';
        this.homeOpen = false;
        this._pendingConfirm = null;
        const mb = document.getElementById('btn-main-menu');
        if (mb) mb.textContent = '⏏ RETURN TO MAIN MENU';
        // Update 10: came here from the results screen (SAVE GAME) — go back to it
        if (this.endModalPending && this.running && this.gameOver) {
            this.endModalPending = false;
            document.getElementById('end-modal').style.display = 'flex';
        }
    },

    showHomeTab(tab) {
        document.querySelectorAll('.home-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
        document.querySelectorAll('.home-panel').forEach(p => { p.style.display = p.dataset.panel === tab ? '' : 'none'; });
        if (tab === 'saves') this.renderSaveSlots();
        if (tab === 'map') this.buildMapCards();
    },

    setHomeNote(t) { const n = document.getElementById('home-note'); if (n) n.textContent = t; },

    gameInProgress() { return this.running && !this.gameOver; },

    refreshHomeButtons() {
        const live = this.sessionActive();   // Update 10: a finished game can still be resumed (to its results) or left
        document.getElementById('btn-resume').style.display = live ? '' : 'none';
        const mb = document.getElementById('btn-main-menu');
        if (mb) { mb.style.display = live ? '' : 'none'; if (this._pendingConfirm !== 'menu') mb.textContent = '⏏ RETURN TO MAIN MENU'; }
        const md = MAP_DEFS[selectableMapId(this.settings.mapId)];
        document.getElementById('btn-deploy').textContent = live ? `NEW GAME — ${md.lz.toUpperCase()}` : `DEPLOY TO ${md.lz.toUpperCase()}`;
    },

    onDeployClicked() {
        if (this.sessionActive() && this._pendingConfirm !== 'newgame') {
            this._pendingConfirm = 'newgame';
            document.getElementById('btn-deploy').textContent = 'CONFIRM: ABANDON CURRENT GAME?';
            this.setHomeNote('Unsaved progress in the current game will be lost. Saved games are NOT affected. Click again to confirm.');
            return;
        }
        this._pendingConfirm = null;
        // V15 (starting situations): the player must choose EASY / MEDIUM / EXPERIENCED; closing the choice returns here
        this.openStartSetup((start) => { this.closeHome(); this.startNewGame(start); }, () => { this.refreshHomeButtons(); this.setHomeNote(''); });
    },

    refreshCityText() {
        const md = this.running ? (this.mapDef || MAP_DEFS.manhattan) : MAP_DEFS[selectableMapId(this.settings.mapId)];
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.innerHTML = v; };
        set('brief-city', md.cityLong);
        set('brief-city-short', md.city);
        set('brief-hq', md.hqName);
        set('brief-city-2', md.cityLong);   // V11.5: the FIELD MANUAL tab repeats the objective
        set('brief-hq-2', md.hqName);
        set('modal-sub', `OPERATION LIBERTY — ${md.cityLong.toUpperCase()} RECLAMATION RTS`);
        if (md.districts) {
            const names = ['battery', 'financial', 'soho', 'les', 'midtown', 'centralpark'].map(k => `<em>${md.districts[k][0].replace(/&/g, '&amp;')}</em>`);
            set('brief-districts', names.slice(0, 5).join(', ') + ', and ' + names[5]);
        } else {
            set('brief-districts', '<em>Battery Park LZ</em>, <em>Financial District</em>, <em>SoHo &amp; Village</em>, <em>Lower East Side</em>, <em>Midtown &amp; Times Sq</em>, and <em>Central Park North</em>');
        }
        document.title = `${GAME_TITLE} ${GAME_VERSION} — ${md.city === 'NYC' ? 'NYC' : md.cityLong} Reclamation Tactical RTS`;
        this.refreshHomeButtons();
    },

    // Small pixel preview of each city (drawn from the map's own palette & skyline mix)
    buildMapCards() {
        const wrap = document.getElementById('map-cards');
        if (!wrap) return;
        wrap.innerHTML = '';
        // V11.6: only maps that are still offered (New York); retired ones stay in MAP_DEFS for their saves
        const maps = Object.values(MAP_DEFS).filter(m => !m.retired);
        wrap.classList.toggle('single', maps.length === 1);
        maps.forEach(md => {
            const card = document.createElement('div');
            card.className = 'map-card' + (selectableMapId(this.settings.mapId) === md.id ? ' selected' : '');
            const cv = document.createElement('canvas');
            cv.width = 96; cv.height = 64;
            const cx = cv.getContext('2d');
            const ground = md.id === 'brooklyn' ? '#2a2420' : (md.id === 'chicago' ? '#1d232c' : '#1f2329');
            // V11: the preview shows the Manhattan-shaped island (water around the land outline)
            const LI = STD_LAYOUTS[defaultLayoutFor(md.id)];
            cx.fillStyle = md.id === 'chicago' ? '#1d4f7a' : '#14385a'; cx.fillRect(0, 0, 96, 64);
            if (LI.tiles) {
                // V11.1: the designed New York island — its real tiles, letterboxed (far shores, ring road, bridges)
                const sc = Math.min(96 / LI.cols, 64 / LI.rows), ox = (96 - LI.cols * sc) / 2, oy = (64 - LI.rows * sc) / 2;
                const colr = { plaza: ground, sidewalk: ground, park: '#2f5a2a', road: '#3a3f46', quay: '#4a5058', bridge: '#8a929c', mainland: '#101418', checkpoint: '#b4552d' };
                for (let r = 0; r < LI.rows; r++) for (let c = 0; c < LI.cols; c++) {
                    const t = LI.tileNames[LI.tiles[r * LI.cols + c]];
                    if (t === 'water') continue;
                    cx.fillStyle = colr[t] || ground;
                    cx.fillRect(ox + c * sc, oy + r * sc, sc + 0.3, sc + 0.3);
                }
                cx.fillStyle = '#3fb950'; cx.fillRect(ox + LI.hq.c * sc - 2, oy + LI.hq.r * sc - 2, 4, 4);
                card.appendChild(cv);
                const nm0 = document.createElement('div'); nm0.className = 'mc-name'; nm0.textContent = md.name + (md.id === 'manhattan' && maps.length > 1 ? ' (Default)' : '');
                const sb0 = document.createElement('div'); sb0.className = 'mc-sub'; sb0.textContent = 'LZ: ' + md.lz;
                const ds0 = document.createElement('div'); ds0.className = 'mc-desc'; ds0.textContent = md.blurb;
                card.appendChild(nm0); card.appendChild(sb0); card.appendChild(ds0);
                card.addEventListener('click', () => {
                    this.settings.mapId = md.id;
                    this.saveSettings();
                    sfx.playRadioAck('select');
                    this.buildMapCards();
                    if (!this.running) this.refreshCityText(); else this.refreshHomeButtons();
                    this.setHomeNote(this.gameInProgress() ? `${md.name.toUpperCase()} selected — it will be used for your next NEW GAME.` : `${md.name.toUpperCase()} selected.`);
                });
                wrap.appendChild(card);
                return;
            }
            cx.fillStyle = ground;
            for (let py = 0; py < 64; py++) for (let px = 0; px < 96; px++) if (LI.land(Math.floor(px / 96 * LI.cols), Math.floor(py / 64 * LI.rows))) cx.fillRect(px, py, 1, 1);
            cx.fillStyle = '#3a3f46';
            [8, 26, 46, 66, 86].forEach(c => cx.fillRect(c, 0, 2, 61));
            [5, 14, 25, 37, 50].forEach(r => cx.fillRect(4, r, 88, 2));
            cx.fillStyle = md.id === 'brooklyn' ? '#3e5a2c' : '#2f5a2a';
            cx.fillRect(29, 6, 16, 8); cx.fillRect(48, 6, 17, 8);
            let seed = md.id.length * 7919;
            const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
            for (let i = 0; i < 46; i++) {
                const x = 6 + Math.floor(rnd() * 84), y = 2 + Math.floor(rnd() * 56);
                const tall = md.heightMult * (0.5 + rnd());
                let col = tall > 1.1 ? '#2f4057' : (tall > 0.75 ? '#48525e' : '#634139');
                if (md.wallMix) col = mixHex(col, md.wallMix[0], md.wallMix[1]);
                cx.fillStyle = col;
                const w = 3 + Math.floor(rnd() * 3), h = 3 + Math.floor(rnd() * 2);
                cx.fillRect(x, y, w, h);
                if (tall > 1.1) { cx.fillStyle = 'rgba(0,0,0,0.45)'; cx.fillRect(x + w, y + 1, 1, h); }
            }
            cx.fillStyle = '#3fb950'; cx.fillRect(12, 52, 5, 4);
            card.appendChild(cv);
            const nm = document.createElement('div'); nm.className = 'mc-name'; nm.textContent = md.name + (md.id === 'manhattan' ? ' (Default)' : '');
            const sb = document.createElement('div'); sb.className = 'mc-sub'; sb.textContent = 'LZ: ' + md.lz;
            const ds = document.createElement('div'); ds.className = 'mc-desc'; ds.textContent = md.blurb;
            card.appendChild(nm); card.appendChild(sb); card.appendChild(ds);
            card.addEventListener('click', () => {
                this.settings.mapId = md.id;
                this.saveSettings();
                sfx.playRadioAck('select');
                this.buildMapCards();
                if (!this.running) this.refreshCityText(); else this.refreshHomeButtons();
                this.setHomeNote(this.gameInProgress() ? `${md.name.toUpperCase()} selected — it will be used for your next NEW GAME.` : `${md.name.toUpperCase()} selected.`);
            });
            wrap.appendChild(card);
        });
    },

    // V14 (guidebook update): one campaign only (Infinite Map Mode removed) — the CITY MAP tab just describes it
    refreshModeUI() {
        if (this.settings.worldMode !== 'standard') { this.settings.worldMode = 'standard'; this.saveSettings(); }
        const h = document.getElementById('mode-help');
        if (h) h.textContent = 'The New York campaign: the island of Manhattan, ten bridges, seven hives. Reclaim every district to win.';
    },

    refreshSettingsUI() {
        const st = this.settings;
        const g = (id) => document.getElementById(id);
        if (!g('set-difficulty')) return;
        g('set-difficulty').value = DIFFICULTY_PRESETS[st.difficulty] ? st.difficulty : 'standard';
        g('set-density').value = String(validDensity(st.density));
        g('set-ammo').checked = !!st.ammo;
        g('set-hunger').checked = !!st.hunger;
        g('set-fuel').checked = !!st.fuel;
        g('set-infinite').checked = !!st.infiniteStart;
        g('set-autosave').checked = !!st.autosave;
        if (g('set-showfps')) g('set-showfps').checked = st.showFps !== false;   // V13
        if (g('set-confirmdismantle')) g('set-confirmdismantle').checked = st.confirmDismantle !== false;   // V13 (bomber payloads update)
        if (g('set-trainfuel')) g('set-trainfuel').checked = st.trainFuel !== false;   // V14: locomotive Oil
        if (g('set-morale')) g('set-morale').checked = st.morale !== false;            // Veterancy & morale
        if (g('set-weather')) g('set-weather').checked = st.weather !== false;         // Graphics overhaul
        if (g('set-daynight')) g('set-daynight').checked = st.dayNight !== false;
        if (g('set-lowfx')) g('set-lowfx').checked = !!st.lowFx;
        if (g('set-music')) g('set-music').checked = st.music !== false;   // Soundtrack
        if (g('set-musicvol')) g('set-musicvol').value = String(typeof st.musicVol === 'number' ? st.musicVol : MUSIC.defaultVol);
        if (this.applyMusicSettings) this.applyMusicSettings();
        this.applyFpsSetting();
        this.refreshModeUI();
        const help = { recruit: 'More starting resources, smaller waves, slower hunger & fuel use, fuller magazines.',
            standard: 'The intended balance. Recommended.', veteran: 'Fewer resources, bigger waves, faster hunger & fuel burn, smaller magazines.' };
        g('set-diff-help').textContent = help[g('set-difficulty').value];
    },

    // ---------- save system ----------
    saveKey(slot) { return 'deadzone_save_' + slot; },

    readSaveMeta(slot) {
        try {
            const raw = localStorage.getItem(this.saveKey(slot));
            if (!raw) return null;
            const obj = JSON.parse(raw);
            if (!obj || !SAVE_VERSIONS_ACCEPTED.has(obj.v) || !obj.meta || !obj.data) return { corrupt: true };
            // V14 (guidebook update): a save made in the removed Infinite Map Mode is listed but cannot be loaded
            if (/^∞/.test(String(obj.meta.mapName || '')) || /"infinite":true/.test(obj.data.slice(-4000))) return Object.assign({}, obj.meta, { unsupported: true });
            return obj.meta;
        } catch (e) { return { corrupt: true }; }
    },

    renderSaveSlots() {
        const wrap = document.getElementById('save-slots');
        if (!wrap) return;
        const live = this.sessionActive();
        wrap.innerHTML = '';
        SAVE_SLOTS.forEach(slot => {
            const meta = this.readSaveMeta(slot);
            const row = document.createElement('div');
            row.className = 'save-slot';
            const nm = document.createElement('div'); nm.className = 'ss-name';
            nm.textContent = slot === 'auto' ? '⟳ AUTOSAVE' : 'SLOT ' + slot.slice(4);
            const mt = document.createElement('div');
            mt.className = 'ss-meta' + (meta && !meta.corrupt ? '' : ' empty');
            if (!meta) mt.textContent = '— empty —';
            else if (meta.corrupt) mt.textContent = '⚠ unreadable save (will be ignored)';
            else if (meta.unsupported) mt.textContent = '⚠ Infinite Map Mode save — this mode was removed; the save cannot be loaded (New York saves are unaffected).';
            else {
                const mins = Math.floor(meta.elapsed / 60), secs = Math.floor(meta.elapsed % 60);
                mt.textContent = `${meta.mapName} · Wave ${meta.wave} · ${meta.districts} districts · ${mins}:${String(secs).padStart(2, '0')} op time · ${meta.difficulty} — saved ${new Date(meta.savedAt).toLocaleString()}`;
            }
            row.appendChild(nm); row.appendChild(mt);
            const mk = (label, fn, dis, cls) => {
                const b = document.createElement('button'); b.textContent = label; b.disabled = !!dis; if (cls) b.className = cls;
                b.addEventListener('click', fn); row.appendChild(b); return b;
            };
            if (slot !== 'auto') {
                const confirmKey = 'save:' + slot;
                const pending = this._pendingConfirm === confirmKey;
                mk(pending ? 'OVERWRITE?' : 'SAVE', () => {
                    if (meta && !meta.corrupt && this._pendingConfirm !== confirmKey) {
                        this._pendingConfirm = confirmKey;
                        this.setHomeNote(`Slot ${slot.slice(4)} already holds a save — click OVERWRITE? to replace it.`);
                        this.renderSaveSlots();
                        return;
                    }
                    this._pendingConfirm = null;
                    this.saveToSlot(slot, false);
                }, !live, pending ? 'warn' : '');
            }
            mk('LOAD', () => {
                if (this.sessionActive() && this._pendingConfirm !== 'load:' + slot) {
                    this._pendingConfirm = 'load:' + slot;
                    this.setHomeNote('Loading replaces the game in progress (unsaved progress is lost). Click LOAD? again to confirm.');
                    this.renderSaveSlots();
                    return;
                }
                this._pendingConfirm = null;
                this.loadFromSlot(slot);
            }, !meta || meta.corrupt || meta.unsupported, this._pendingConfirm === 'load:' + slot ? 'warn' : '').textContent = this._pendingConfirm === 'load:' + slot ? 'LOAD?' : 'LOAD';
            mk(this._pendingConfirm === 'del:' + slot ? 'DELETE?' : 'DELETE', () => {
                if (this._pendingConfirm !== 'del:' + slot) {
                    this._pendingConfirm = 'del:' + slot;
                    this.setHomeNote('Click DELETE? again to permanently erase this save.');
                    this.renderSaveSlots();
                    return;
                }
                this._pendingConfirm = null;
                try { localStorage.removeItem(this.saveKey(slot)); } catch (e) {}
                this.setHomeNote('Save deleted.');
                this.renderSaveSlots();
            }, !meta, this._pendingConfirm === 'del:' + slot ? 'warn' : '');
            wrap.appendChild(row);
        });
    },

    // Entities are grouped by kind; each group stores a template of the most common value for every field and
    // each entity stores only its differences. Lossless (after rounding), and ~5x smaller for the zombie horde.
    packEntities(list) {
        const groups = {};
        for (const e of list) {
            const k = e.category + '|' + e.type;
            (groups[k] = groups[k] || []).push(DeadzoneRTSGame.roundForSave(e));
        }
        const out = [];
        for (const [k, arr] of Object.entries(groups)) {
            const tpl = {};
            if (arr.length >= 4) {
                const keys = new Set();
                arr.forEach(o => Object.keys(o).forEach(x => keys.add(x)));
                for (const key of keys) {
                    const counts = new Map();
                    for (const o of arr) { if (!(key in o)) continue; const sv = JSON.stringify(o[key]); counts.set(sv, (counts.get(sv) || 0) + 1); }
                    let best = null, bc = 0;
                    counts.forEach((c, sv) => { if (c > bc) { bc = c; best = sv; } });
                    if (bc >= arr.length * 0.5) tpl[key] = JSON.parse(best);
                }
            }
            const tplS = {};
            for (const key in tpl) tplS[key] = JSON.stringify(tpl[key]);
            const items = arr.map(o => {
                const d = {};
                for (const key in o) if (!(key in tplS) || JSON.stringify(o[key]) !== tplS[key]) d[key] = o[key];
                for (const key in tpl) if (!(key in o)) (d.__del = d.__del || []).push(key);
                return d;
            });
            out.push({ k, tpl, items });
        }
        return out;
    },

    unpackEntities(packed) {
        const list = [];
        for (const grp of packed) {
            for (const d of grp.items) {
                const e = JSON.parse(JSON.stringify(grp.tpl));
                Object.assign(e, d);
                if (d.__del) { d.__del.forEach(key => delete e[key]); delete e.__del; }
                list.push(e);
            }
        }
        return list;
    },

    serializeGame() {
        // generic scalar/state capture (everything JSON-safe that isn't rebuilt from the map or transient)
        const skip = new Set(['canvas', 'ctx', 'minimap', 'mctx', 'terrain', 'blockedGrid', 'fog', 'cityStructures', 'cityProps',
            '_railIdx', '_railOcc', '_railHeld', '_railSec', '_railGates', '_railDirty', '_railVer', '_railOccVer', '_railAdopt', '_railAdoptT', 'railOpen', 'railMode', 'railModalId',
            '_railModalSig', '_railDrag', '_railDragStart', '_railSendId', 'railMenu', '_mgrPulse', '_railDeadlockMsg', '_railRemoved', '_railModalT', '_railPick', '_railBound',   // V14 transients
            'railnetOpen', '_rn', '_rnDrag', '_rnKeys', '_rnDirty', '_rnSig', '_rnCv', '_rnLastT', '_rnDrawAt', '_rnPanelT', '_rnMods', '_rnLayers', '_rnComp',   // V14 (railway network manager) transients
            'guideOpen', '_guideSel', '_guideSig', '_guideCat',   // V14 (guidebook) transients
            '_layId', '_layPend', '_layStart',   // V14 (track layer): LAY RAILROAD targeting (train.lay, Chinook layJob and rails ARE saved)
            'navBlocked', 'navClear', '_navA', '_navBudget', '_navKey', 'navVersion', '_navCheckT',
            'chunks', 'chunkRT', 'activeChunks', 'renderChunks', '_loadQueue', '_fogVis', '_districtIndex', '_navLastRT', '_navLastK', '_infT', '_navDirty',
            'entities', 'projectiles', 'particles', 'pings', 'selectedIds', 'keys', 'mouseScreen', 'mouseWorld', 'isDragging', 'dragStart',
            'dragEnd', 'isPanningMiddle', 'lastPanMouse', 'buildPlacementType', 'placementRotation', 'isDragBuilding', 'dragBuildStart',
            'dragBuildTiles', 'targetingMode', 'lastClickTime', 'lastClickedEntType', 'gridBuilt', 'gridCells', '_gridNZ', '_usedNZ', '_usedCells', '_nzList', '_railRuinCv', 'entityById', 'lastGridSig',
            '_baseBlds', 'settings', 'running', 'paused', 'gameOver', 'lastFrameTime', 'knownStructures', 'alertStr', 'alertX', 'alertY',
            'alertRecruits', 'alertCols', 'alertRows', 'mapDef', 'homeOpen', '_pendingConfirm', 'frameStamp', 'radioTimer',
            'wallTiles', 'wallVis', 'wallVersion', 'zoneDrag', '_zoneAdd', 'shiftDown', 'endModalPending', 'transferPair', '_hqCache', '_hqCacheFrame', '_endMenuConfirm',
            'havocZaps', '_havocProf', '_oblitUnitId', '_oblitAngle', '_hitFrom',   // V13: HAVOC transients
            // V11: tactical map / item UI transients (the records themselves — specialItems, hqItems, fireMissions, tacOrigin — ARE saved)
            'tacOpen', 'tac', '_tacDrag', '_tacHover', '_tacPending', '_tacSelWeapon', '_tacSel', '_tacCollapsed', '_tacMode', '_tacProbe', '_tacNote', '_tacLayer', '_tacCv', '_tacPanelSig', '_tacPanelT', '_tacZoomed',
            '_radioOps', '_radioOpsFrame', '_selItemId', '_deployItemId', '_itemSweepT', '_installItemId', '_installMechId', '_useItemId', '_useUnitId',
            'layout', '_tacPattern', '_miniCache', '_miniCacheAt',
            // V11.2: rotation controls, formation preview, tactical-map keys & line angle, airstrike heading
            '_lastFormMove', 'droidOpen', '_droidUi', '_droidSig', '_drF', '_drN', '_drBy', '_swT', '_swAddId', '_swTiredAt', '_shieldSrc',   // owner request (V15): formation spacing / shield wall (formSpc, groupSpc, shieldWalls ARE saved)
            'armyOpen', '_armyUi', '_armyPlace', '_armyAngle', '_armyT', '_feBack',   // Army Command Center: screen / targeting (armies & nextArmyId ARE saved)
            'formEdOpen', 'formMenuOpen', 'groupMenuOpen', 'ovlMenuOpen', '_ovl', '_lastGroupFormNote', '_protRing', '_protPick', '_wallFields', '_protLostAt', '_mineT', '_hgFrame', '_hgList', '_fe', '_feNoteT', '_formLib', '_formLibVer',   // Formation System Revamp: editor / library (the library lives in localStorage; activeFormDef IS saved)
            'rot', 'formPreview', '_formCache', '_tacLineAngle', 'tacKeys', '_tacKeyT', '_airstrikeAngle', '_rTapAt',
            // V11.4: research screen & interface caches (research itself = `upgrades`, cooldowns = entity / item fields: all saved)
            'techOpen', '_techSel', '_techSig', '_techBuilt', '_fortDanger', '_itemStatusSig', '_itemReadySig',
            // V11.6: Control Panel dropdown state (interface only)
            'cpOpen', '_cpBound',
            '_impSig', '_fogTex', '_bmGrad', '_bmGradKey', '_fogVisT', '_bmVisT',   // Random events: notification / atmosphere caches (randomEvents and impNotes ARE saved)
            '_noticeOpen', '_noticeSig', '_strainT',   // Notifications: the open letter & DOM signature; Infected strains: tick timer (notices, noticeSeq and strains ARE saved)
            '_tutEl', '_tutSig', '_tutOk', '_tutWant', '_tutRc', '_railInsPv',   // Tutorial card / switch / order counter (tut IS saved); rail car insertion preview
            '_grpLive', '_supH', '_restMsgAt', '_restInAt', '_restOutAt',   // owner request (V15): squad member cache, supply-holder cache, resting radio throttles
            '_atm',   // Graphics overhaul: weather / day-night / lighting state (render-only, derived from elapsedTime)
            '_dv', '_dlgEl',   // Dialogue system: the view of the line being typed & DOM handles (dlg — conversation, line, seen — IS saved)
            // V11.7: laser beams are render-only (burning state — game.burning + enemy fields — IS saved)
            'beams',
            // V13: building art cache, structure index, collapse queue & smoke bookkeeping (the damage itself — structDamage — IS saved)
            '_sIdx', '_sIdxList', '_sIdxLen', '_sIdxCols', '_sCacheList', '_sBuildFrame', '_sBuilds', '_collapseQ', '_smolderList', '_smolderT',
            '_collapseSfxT', '_rFrame', '_laneCols',
            // V13 (data logs / flame / FPS update): render-only flame streams & their scratch canvases, FPS meter, Data Logs screen
            'flameStreams', '_flameCvs', '_flameCvIdx', 'logsOpen', '_logsSel', '_logsSig', '_fps',
            // V13 (bomber payloads): screens, targeting & render caches (fire / blast / radiation zones, bombs in flight,
            // Airbase stores and Bomber payload state ARE saved)
            'payloadOpen', '_plSig', '_plBound', 'confirmOpen', '_confirmBound', '_nukeQ', '_bombUnitIds', '_carpetAngle', '_bomberManual',
            '_flameSprites', '_poolCache', '_mushCache', '_fzTick', '_radT',
            '_nukeArt', '_radWarnEl', '_radWarnSig',   // V14 fix: atomic cloud art cache & the HUD radiation warning (radZones ARE saved)
            // V13 (resource storage): network / reservation caches, stash fields & screens (inventories live on the entities,
            // deliveries in resJobs, statistics in stats — all saved)
            '_resNet', '_resNetDirty', '_resResv', '_resVer', '_resJobVer', '_resNetVer', '_resLoose', '_resLegacy', '_resRestoring', '_resDispT',
            '_placeStat', '_resTot', 'statsOpen', 'contractsOpen', '_statsSig', '_statsBound', '_playTs', '_exploreCache',
            // V14 (world update): caches / timers rebuilt at runtime (roofCamps, roamGroups, worldEnc, startBase ARE saved)
            'wallVisF', '_hives', '_hivesAt', '_opIdx', '_encT', '_raidT', 'railBoardFx',
            // V14 (New Jersey Sector): radiation / warning / radar caches (njState, samMissiles and the SAM sites' lock ARE saved)
            '_njT', '_njIn', '_njZ', '_njExposed', '_njFirst', '_njWarnAt', '_samAir', '_samAirAt', '_samTh', '_samBeepT', '_samWarnEl', '_samWarnSig', '_samLaunchMsgAt', '_samLive', '_samLiveAt', '_samAirPath',
            '_dmgBy', '_vetMsgAt', '_morMsgAt', '_morPanicN', '_morOrderMsgAt',   // Veterancy & morale transients (vetRngS and the soldiers' vet / mor / panic ARE saved)
            '_infNav', '_alphaHeat', '_alphaFear', '_alphaFearAt', '_alphaPlanAt', '_crFrame', '_crN', '_climbGoal', '_tremorAt', '_zReg', '_zRegQ', '_zRegKey',   // V15 (new infected) + the infected's reachability regions (zombies.js): search scratch arrays & danger grid (burrows, burrowHoles, the groups' alphaId and the infected's own state ARE saved)
            '_terrainChunks',   // render performance pass: terrain chunk canvases (rebuilt on demand)
            '_rsUnitIds', '_mortarIds', '_hitchIds', '_jetIds', '_jetAngle',   // rocket truck / towed mortar / Strike Aircraft targeting (orders and entity state ARE saved)
            '_miniImg', '_miniTileCv', '_miniRgb', '_tacImg', '_tacRgb', '_tacNjCv', '_tacRadCv', '_tacRadAt', '_tacAirCv',
            '_stSig', '_stT', 'labOpen', '_labInfo', '_labSig', '_labRoom', 'cutscene', '_csEl', '_csCap', '_csCam']);   // Story: tracker / lab overlay / cutscene transients (story, njState and biomass ARE saved)
        if (this.biomassPreSave) this.biomassPreSave();   // Story (biomass): the creep grid as a run-length string
        const state = {};
        for (const key of Object.keys(this)) {
            if (skip.has(key)) continue;
            if (key.startsWith('_tlMsg_')) continue;   // V14 (track layer): radio throttles
            if (key.startsWith('_music') || key.startsWith('_ctr') || key.startsWith('_bio')) continue;   // Soundtrack mood clock / contract UI caches (contracts themselves ARE saved)
            const v = this[key];
            if (typeof v === 'function' || v === undefined) continue;
            if (v && typeof v === 'object' && (v instanceof Map || v instanceof Set || ArrayBuffer.isView(v) || v instanceof Node)) continue;
            state[key] = DeadzoneRTSGame.roundForSave(v);
        }
        state.resV = 1;   // V13 (resource storage): Scrap / Fuel are stored in the storage nodes' inventories (no global totals)
        state.armsV = 1;  // Strike Aircraft update: the A-10 flare exists only in the HAVOC Commander's kit
        const fogStr = this.fog.map(row => row.join('')).join('|');
        const alerts = [];
        if (this.alertStr) for (let i = 0; i < this.alertStr.length; i++) if (this.alertStr[i] > 0.05) alerts.push([i, Math.round(this.alertStr[i] * 100) / 100, Math.round(this.alertX[i]), Math.round(this.alertY[i]), this.alertRecruits[i]]);
        return {
            mapId: this.mapId,
            settings: Object.assign({}, this.settings),
            popMult: ZOMBIE_POP_MULT,
            state,
            entities: this.packEntities(this.entities),
            order: this.entities.map(e => e.id),
            known: [...this.knownStructures.entries()].map(([id, snap]) => [id, DeadzoneRTSGame.roundForSave(snap)]),
            fog: fogStr,
            infinite: false,   // V14 (guidebook update): always the New York map (Infinite Map Mode removed)
            alerts,
            // V13 (bomber payloads): bombs already released are part of the save (a reload never returns or duplicates them)
            bombsInFlight: this.projectiles.filter(p => p.payload).map(p => DeadzoneRTSGame.roundForSave(p)),
            selected: [...this.selectedIds]
        };
    },

    saveToSlot(slot, quiet) {
        if (!this.sessionActive()) { if (!quiet) this.setHomeNote('No game in progress to save.'); return false; }
        let text;
        try {
            const data = this.serializeGame();
            const reclaimed = this.districts.filter(d => d.status === 'reclaimed').length;
            const meta = {
                savedAt: Date.now(), mapId: this.mapId, mapName: (this.mapDef || MAP_DEFS.manhattan).name,
                wave: this.surgeWave, elapsed: Math.round(this.elapsedTime), districts: `${reclaimed}/${this.districts.length}`,
                difficulty: (this.settings.difficulty || 'standard').toUpperCase()
            };
            const body = JSON.stringify(data);
            text = JSON.stringify({ v: SAVE_VERSION, meta, len: body.length, data: body });
        } catch (err) {
            console.error('[DEADZONE] Save failed', err);
            if (!quiet) this.setHomeNote('⚠ SAVE FAILED — ' + err.message);
            return false;
        }
        try {
            // write, then read back & verify before reporting success (the previous save survives a failed write)
            localStorage.setItem(this.saveKey(slot), text);
            const back = localStorage.getItem(this.saveKey(slot));
            if (back !== text) throw new Error('verification mismatch');
        } catch (err) {
            console.error('[DEADZONE] Storage write failed', err);
            if (!quiet) this.setHomeNote('⚠ COULD NOT WRITE TO BROWSER STORAGE (' + (err.name || 'error') + '). Use EXPORT to save to a file instead.');
            else this.showRadio('⚠ AUTOSAVE FAILED — BROWSER STORAGE UNAVAILABLE. USE 💾 EXPORT.');
            return false;
        }
        if (quiet) this.showRadio('💾 AUTOSAVED.');
        else {
            sfx.playRadioAck('confirm');
            this.setHomeNote(`💾 GAME SAVED TO ${slot === 'auto' ? 'AUTOSAVE' : 'SLOT ' + slot.slice(4)} (${Math.round(text.length / 1024)} KB).`);
            this.showRadio(`💾 GAME SAVED — ${slot === 'auto' ? 'AUTOSAVE' : 'SLOT ' + slot.slice(4)}.`);
        }
        this.renderSaveSlots();
        return true;
    },

    parseSaveText(text) {
        const obj = JSON.parse(text);
        if (!obj || typeof obj !== 'object') throw new Error('not a save file');
        if (!SAVE_VERSIONS_ACCEPTED.has(obj.v)) throw new Error('unsupported save version');
        if (typeof obj.data !== 'string' || obj.data.length !== obj.len) throw new Error('save data is incomplete or corrupted');
        const data = JSON.parse(obj.data);
        if (!data || !Array.isArray(data.entities) || !data.state || !MAP_DEFS[data.mapId]) throw new Error('save data is malformed');
        // V14 (guidebook update): Infinite Map Mode was removed — such a save is refused (never turned into a broken New York world)
        if (data.infinite) throw new Error('this save was made in Infinite Map Mode, which is no longer supported (only New York saves can be loaded)');
        return { meta: obj.meta, data };
    },

    loadFromSlot(slot) {
        let raw = null;
        try { raw = localStorage.getItem(this.saveKey(slot)); } catch (e) { raw = null; }
        if (!raw) { this.setHomeNote('That slot is empty.'); return false; }
        return this.loadSaveText(raw, slot === 'auto' ? 'AUTOSAVE' : 'SLOT ' + slot.slice(4));
    },

    loadSaveText(text, label) {
        let parsed;
        try { parsed = this.parseSaveText(text); }
        catch (err) { this.setHomeNote('⚠ CANNOT LOAD: ' + err.message + '. Your current game was not changed.'); return false; }
        // keep a snapshot of the current game so a failure mid-restore can't leave a broken half-state
        const backup = this.sessionActive() ? (() => { try { return JSON.parse(JSON.stringify(this.serializeGame())); } catch (e) { return null; } })() : null;
        try {
            this.restoreGame(parsed.data);
        } catch (err) {
            console.error('[DEADZONE] Load failed', err);
            if (backup) { try { this.restoreGame(backup); } catch (e2) { console.error(e2); } }
            this.setHomeNote('⚠ LOAD FAILED (' + err.message + '). ' + (backup ? 'Your previous game was restored.' : ''));
            return false;
        }
        this.closeHome();
        sfx.playRadioAck('confirm');
        this.showRadio(`💾 ${label} LOADED — ${this.mapDef.name.toUpperCase()}, WAVE ${this.surgeWave}. OPERATION RESUMED.`);
        return true;
    },

    restoreGame(data) {
        sfx.init();
        const entities = this.unpackEntities(data.entities);
        if (Array.isArray(data.order) && data.order.length === entities.length) {
            const rank = new Map(data.order.map((id, i) => [id, i]));
            entities.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
        }
        // settings travel with the save (map, density, logistics toggles, difficulty)
        this.settings = Object.assign({}, DEFAULT_SETTINGS, this.settings, data.settings || {});
        this.saveSettings();
        ZOMBIE_POP_MULT = data.popMult || (+this.settings.density) || 10;   // a save keeps the density it was started with
        HIVE_POP_CAP = 130 * ZOMBIE_POP_MULT;
        this.mapId = data.mapId;
        this.mapDef = MAP_DEFS[this.mapId];
        // the New York world (Infinite Map Mode saves are refused in parseSaveText)
        if (data.infinite) throw new Error('Infinite Map Mode saves are not supported');
        const inf = false;
        this.infinite = false;
        // V11: saves remember their standard-map layout; anything older was played on the classic square city
        this.layoutId = (data.state && STD_LAYOUTS[data.state.layoutId]) ? data.state.layoutId : 'classic';
        setWorldDimensions(inf, STD_LAYOUTS[this.layoutId]);
        this.gridCells = null; this.gridBuilt = false; this.alertStr = null;
        this.navBlocked = null; this.navClear = null; this._navKey = null;
        this.resetFactionState();
        this.generateNYCMap();
        // fog
        const rows = String(data.fog || '').split('|');
        if (rows.length === this.fog.length) {
            for (let r = 0; r < rows.length; r++) for (let c = 0; c < this.fog[r].length; c++) this.fog[r][c] = +(rows[r][c] || 0);
        }
        // Update 10.1: a save that predates bodies / wrecks / cheats must not inherit them from the previous session
        this.corpses = []; this.wrecks = []; this.cheats = { instantBuild: false, instantProduction: false, infinitePop: false, noFog: false };
        // V11: a save that predates special items / missions must not inherit them from the previous session either
        this.specialItems = []; this.hqItems = []; this.fireMissions = []; this.airstrikes = []; this.burning = []; this.beams = []; this.flameStreams = {}; this._flaresPlaced = false; this.tacOrigin = null; this.nextItemId = 1; this.nextMissionId = 1;
        // V13: a save without structural damage (any pre-V13 save) starts with every city building intact
        this.structDamage = {};
        this.paraDrops = []; this.paraPlaced = undefined; this.sky = null;   // owner request (V15): older saves have no drops / flares and keep their own sky
        // V13: a save without a Data Logs archive (every older save) starts with an empty one
        this.dataLogs = { unlocked: {}, read: {} };
        this.dlg = null; this._dv = null;   // Dialogue system: a save without dialogue state (every older save) has none
        // V13: a save without Project HAVOC (every older save) has no research, no clock and no escalation
        this.havocState = { unlockedAt: null, escalated: false, bnSeq: 0 }; this.havocZaps = []; this._oblitUnitId = null; this.havocCoresSpawned = undefined; this.uraniumPlaced = undefined;
        // V13 (bomber payloads): a save without them has no fires, blasts or radiation
        this.fireZones = []; this.atomicBlasts = []; this.radZones = []; this._nukeQ = null; this._bombUnitIds = null; this._carpetAngle = null;
        this.closePayloadManager(); this.closeConfirmDialog();
        // V13 (resource storage): deliveries & statistics default to none; an older save's global Scrap / Fuel are caught
        // by the setters while restoring and moved into the Command Center once the entities exist (migrateResourceState)
        this.resJobs = []; this.nextResJobId = 1; this.stats = null; this.closeStatistics(true);
        this._resNet = null; this._resResv = null; this._placeStat = null; this._resLoose = null; this._resLegacy = null;
        this._resRestoring = true;
        this.closeArmyScreen(true); this.armies = []; this.nextArmyId = 1;   // Army Command Center: a save without armies has none
        this.railReset();   // V14: a save without railway state has no trains (older saves never spawn railway pieces)
        // V15: a save without them has no squads' formations (older saves keep their squads 1–6) and no minefields
        this.resetDroids(); this.resetShieldWalls(); this.formSpc = FORM_SPACING_RULES.normal; this.groupSpc = {}; this._lastFormMove = null;   // owner request (V15): older saves have none
        this.controlGroups = {}; this.groupForms = {}; this.closeGroupMenu(); this.mines = []; this.nextMineId = 1;
        this.burrows = []; this.burrowHoles = []; this.resetAlpha();   // V15 (new infected): older saves have no tunnels
        // scalar & array state
        for (const [key, v] of Object.entries(data.state)) this[key] = v;
        if (!this.havocState || typeof this.havocState !== 'object') this.havocState = { unlockedAt: null, escalated: false, bnSeq: 0 };
        if (!(this.upgrades && this.upgrades.havoc)) { this.havocState.unlockedAt = null; this.havocState.escalated = false; }   // never escalated without the research
        // V13: re-apply saved building damage to the regenerated map (opened tiles) before the nav grid is rebuilt
        this.restoreStructDamage();
        // Update 10: older saves get defaults for the new systems; V10 saves are validated
        this.upgrades = this.upgrades || { ballistics: false, armor: false };
        // V11.3: the Column formation no longer exists — a save that was using it continues with a LINE (rotate it with R)
        // Formation System Revamp: a custom formation stays active if it still exists (or comes back from the save's snapshot)
        if (!data.state.activeFormDef) this.activeFormDef = null;
        this.validateFormationKey();
        this.syncFormationButtons();
        this.migrateLoadedEntities(entities);
        this.entities = entities;
        this.migrateResourceState(!!data.state.resV);   // V13 (resource storage)
        this.migrateStats();                             // V13: older saves start their statistics now
        this.railAfterLoad();                            // V14: train records follow their cars
        this.tutorialAfterLoad();                        // Tutorial: a saved step carries on (older saves have none)
        this.armiesAfterLoad();                          // Army Command Center: members, slots and orders are checked
        // V11: items & missions follow their records; saves older than V11 get the starting Radios in HQ storage
        this.migrateSpecialItems(data.state.specialItems === undefined);
        this.airstrikes = Array.isArray(this.airstrikes) ? this.airstrikes.filter(s => s && typeof s.t === 'number') : [];
        // V13 (bomber payloads): persistent effects with their remaining durations
        this.fireZones = Array.isArray(this.fireZones) ? this.fireZones.filter(z => z && z.t > 0 && typeof z.x === 'number') : [];
        this.atomicBlasts = Array.isArray(this.atomicBlasts) ? this.atomicBlasts.filter(b => b && typeof b.x === 'number' && b.R > 0) : [];
        this.radZones = Array.isArray(this.radZones) ? this.radZones.filter(z => z && z.t > 0 && typeof z.x === 'number') : [];
        if (this._flaresPlaced === undefined) this._flaresPlaced = this.specialItems.some(r => r.type === 'airstrike');
        // Strike Aircraft update: the A-10 flare was removed from the game except in the HAVOC Commander's kit — an older
        // save loses its loose flares (on the ground, carried, in HQ storage); kit flares (`pkgId`) stay
        if (!data.state.armsV) this.specialItems.filter(r => r.type === 'airstrike' && !r.pkgId).forEach(r => this.consumeItem(r));
        // V13: a save from before the HAVOC Cores gets its three cores scattered now (infinite worlds: in chunks generated from now on)
        if (typeof this.havocCoresSpawned !== 'number') { this.havocCoresSpawned = this.specialItems.filter(r => r.type === 'havoc_core').length; this.placeHavocCores(); }
        // owner request (V15): a save from before the Uranium Cores gets them now
        if (!this.uraniumPlaced || typeof this.uraniumPlaced !== 'object') this.placeUraniumCores();
        // owner request (V15): ... and a save from before the Paratrooper Flares gets its two
        this.paraDrops = Array.isArray(this.paraDrops) ? this.paraDrops.filter(d => d && Array.isArray(d.men) && typeof d.t === 'number') : [];
        if (typeof this.paraPlaced !== 'number') this.placeParaFlares();
        this.ensureTacticalOrigin();
        this.closeTechTree(true);   // V11.4
        this.closeDataLogs(true);   // V13
        this.dialogueAfterLoad();   // Dialogue system: a conversation in progress resumes at its current line
        this.contractsAfterLoad(data.state.contracts === undefined);   // Contracts: older saves start the director now
        this.storyAfterLoad(data.state.story === undefined);   // Story: older saves start the main missions now (+ the biomass grid)
        this.randomEventsAfterLoad(data.state.randomEvents === undefined, data.state.impNotes === undefined);   // Random events: older saves start the director now
        this.noticesAfterLoad(data.state.notices === undefined);   // Notifications: unread envelopes come back (older saves: none)
        this.strainsAfterLoad(data.state.strains === undefined);   // Infected strains: older saves already know every strain
        this.closeTacticalMap(); this._tacLayer = null; this._tacPending = null; this._tacSelWeapon = null; this._tacSel = []; this._selItemId = null; this._deployItemId = null;
        this.zoneDrag = null;
        this.endModalPending = false;
        this.endKind = null;
        this.wallTiles = new Map(); this.wallVis = new Map(); this.wallVersion = 0;
        // V13 (bomber payloads): released bombs keep falling after a load (never returned to the Bomber, never duplicated)
        this.projectiles = Array.isArray(data.bombsInFlight) ? data.bombsInFlight.filter(p => p && p.payload && BOMB_PAYLOADS[p.payload] && typeof p.x === 'number') : [];
        this.particles = [];
        this.pings = [];
        this.decals = Array.isArray(this.decals) ? this.decals : [];
        this.missiles = Array.isArray(this.missiles) ? this.missiles : [];
        // Update 10.1: settled bodies / wrecks persist with the save; transient effects never do
        this.corpses = Array.isArray(this.corpses) ? this.corpses.filter(c => c && c.k && SpriteBank.corpses && SpriteBank.corpses[c.k]).map(c => Object.assign(c, { z: 0, vz: 0, vx: 0, vy: 0, sp: 0, fall: 0 })) : [];
        this.wrecks = Array.isArray(this.wrecks) ? this.wrecks.filter(w => w && w.w && SpriteBank.wrecks && SpriteBank.wrecks[w.w]).map(w => Object.assign(w, { air: false, z: 0, vx: 0, vy: 0, slide: 0 })) : [];
        this.corpseActive = []; this.kbList = [];
        this.shake = { mag: 0, t: 0, dur: 0.35 };
        const ch = (this.cheats && typeof this.cheats === 'object') ? this.cheats : {};
        this.cheats = { instantBuild: !!ch.instantBuild, instantProduction: !!ch.instantProduction, infinitePop: !!ch.infinitePop, noFog: !!ch.noFog };   // V11.2
        for (const e of entities) if (e.kbx || e.kby) { e.kbx = 0; e.kby = 0; e._kbIn = false; }
        this.knownStructures = new Map((data.known || []).map(([id, snap]) => [id, snap]));
        this.resetAlertGrid();
        (data.alerts || []).forEach(([i, st, x, y, rc]) => { if (i < this.alertStr.length) { this.alertStr[i] = st; this.alertX[i] = x; this.alertY[i] = y; this.alertRecruits[i] = rc || 0; } });
        this._baseBlds = [];
        this.selectedIds.clear();
        (data.selected || []).forEach(id => { if (entities.some(e => e.id === id)) this.selectedIds.add(id); });
        this.buildPlacementType = null;
        this.targetingMode = null;
        this.paused = false;
        this.gameOver = false;
        this.running = true;
        document.getElementById('btn-pause').classList.remove('active-pause');
        setPixelLabel(document.getElementById('btn-pause'), 'PAUSE [SPACE]', 'pause');
        document.getElementById('pause-banner').style.display = 'none';
        document.getElementById('end-modal').style.display = 'none';
        this.syncInfiniteUI();
        this.gridBuilt = false;
        this.buildSpatialGrid();
        this._navKey = null;
        this.buildNavGrid(true);
        this.rebuildWallIndex();
        this.validateRoofUnits();   // V14 (world update): rooftop units of a roof that no longer stands come down safely
        // V14 fix: nobody lives on the New Jersey island — saves made before this fix drop the false leads that pointed there
        if (this.njLayout() && this.survivorIntel) this.survivorIntel = this.survivorIntel.filter(s => s.refType || !(this.inNjSector(s.x, s.y, 6) || this.inNjSector(s.trueX, s.trueY, 6)));
        this.resizeCanvas();
        this.recalcPopulation();
        this.updateFogOfWar();
        this.updateDistrictStates(true);
        this.updateSelectionUI();
        this.renderControlGroupsBar();
        this.updateHUDReadouts();
        this.updateRotateButtonUI();
        this.refreshSettingsUI();
        this.refreshCityText();
        const ib = document.getElementById('btn-intel');
        if (ib) setPixelLabel(ib, this.showIntel ? 'INTEL [J]' : 'INTEL: OFF', 'intel');
    },

    exportSaveFile() {
        if (!this.sessionActive()) { this.setHomeNote('No game in progress to export.'); return; }
        try {
            const body = JSON.stringify(this.serializeGame());
            const reclaimed = this.districts.filter(d => d.status === 'reclaimed').length;
            const meta = { savedAt: Date.now(), mapId: this.mapId, mapName: this.mapDef.name, wave: this.surgeWave, elapsed: Math.round(this.elapsedTime), districts: `${reclaimed}/${this.districts.length}`, difficulty: (this.settings.difficulty || 'standard').toUpperCase() };
            const text = JSON.stringify({ v: SAVE_VERSION, meta, len: body.length, data: body });
            const blob = new Blob([text], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `deadzone_${this.mapId}_wave${this.surgeWave}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
            this.setHomeNote('⬇ SAVE FILE EXPORTED.');
        } catch (err) { this.setHomeNote('⚠ EXPORT FAILED — ' + err.message); }
    },

    importSaveText(text) { this.loadSaveText(text, 'IMPORTED SAVE'); },

    syncInfiniteUI() {
        // Update 10.1: the ∞ toggle is a row of the cheat menu (button label shows how many cheats are on)
        if (this.syncCheatUI) this.syncCheatUI();
        const rs = document.querySelector('.res-scrap'), rf = document.querySelector('.res-fuel');
        if (rs) rs.classList.toggle('infinite', this.infiniteResources);
        if (rf) rf.classList.toggle('infinite', this.infiniteResources);
    },

    // Update 5: settings
    loadSettings() {
        let st = {};
        try { st = JSON.parse(localStorage.getItem('deadzone_settings') || '{}') || {}; } catch (e) { st = {}; }
        const out = Object.assign({}, DEFAULT_SETTINGS, st);
        // Owner request (bigger hordes): 15x became the default — a stored 10x from before is the old default, not a choice
        if (!st.densityV) { if (+out.density === 10) out.density = DEFAULT_DENSITY; out.densityV = 2; }
        out.density = validDensity(out.density);
        out.mapId = selectableMapId(out.mapId);   // V11.6: a remembered Brooklyn / Chicago choice falls back to New York
        return out;
    },

    saveSettings() {
        try { localStorage.setItem('deadzone_settings', JSON.stringify(this.settings)); } catch (e) {}
    },

    diffMult(kind) {
        const preset = DIFFICULTY_PRESETS[(this.settings && this.settings.difficulty) || 'standard'] || DIFFICULTY_PRESETS.standard;
        return preset[kind] !== undefined ? preset[kind] : 1;
    }
});
