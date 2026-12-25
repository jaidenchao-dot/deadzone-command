'use strict';
// Mouse & keyboard bindings, camera panning, pause
defineGameMethods({
    // ========================================================================
    // 5. INPUT HANDLING & CAMERA CONTROLS
    // ========================================================================
    bindEvents() {
        const c = this.canvas;

        document.getElementById('btn-deploy').addEventListener('click', () => this.onDeployClicked());
        document.getElementById('btn-resume').addEventListener('click', () => this.closeHome());
        document.getElementById('btn-saveload').addEventListener('click', () => this.openHome('saves'));
        document.querySelectorAll('.home-tab').forEach(t => t.addEventListener('click', () => this.showHomeTab(t.dataset.tab)));
        // V11.5: links inside the short briefing open another home tab (the FIELD MANUAL)
        document.querySelectorAll('[data-tab-link]').forEach(a => a.addEventListener('click', (ev) => { ev.preventDefault(); this.showHomeTab(a.dataset.tabLink); }));
        const bindSet = (id, key, isBool, parse) => {
            const el = document.getElementById(id);
            el.addEventListener('change', () => {
                this.settings[key] = isBool ? el.checked : (parse ? parse(el.value) : el.value);
                this.saveSettings();
                this.refreshSettingsUI();
                sfx.playRadioAck('select');
                if (this.running && (key === 'density')) this.setHomeNote('Zombie density applies to your next deployment.');
            });
        };
        bindSet('set-difficulty', 'difficulty', false);
        bindSet('set-density', 'density', false, v => +v);
        bindSet('set-ammo', 'ammo', true);
        bindSet('set-hunger', 'hunger', true);
        bindSet('set-fuel', 'fuel', true);
        bindSet('set-infinite', 'infiniteStart', true);
        bindSet('set-autosave', 'autosave', true);
        bindSet('set-confirmdismantle', 'confirmDismantle', true);   // V13: Confirm Building Dismantling
        bindSet('set-trainfuel', 'trainFuel', true);   // V14: locomotives burn / refuel Oil
        bindSet('set-morale', 'morale', true);         // Veterancy & morale: troop morale & panic
        bindSet('set-weather', 'weather', true);       // Graphics overhaul (atmosphere.js, render-only)
        bindSet('set-daynight', 'dayNight', true);
        bindSet('set-lowfx', 'lowFx', true);   // Graphics overhaul: reduced effects for slow machines
        bindSet('set-showfps', 'showFps', true);   // V13: applies at once (applyFpsSetting via refreshSettingsUI)
        bindSet('set-music', 'music', true);       // Soundtrack: on / off (applyMusicSettings via refreshSettingsUI)
        {   // Soundtrack: the volume slider applies while it is dragged, and is stored when released
            const vol = document.getElementById('set-musicvol');
            vol.addEventListener('input', () => { this.settings.musicVol = Math.max(0, Math.min(100, +vol.value || 0)); this.applyMusicSettings(); });
            vol.addEventListener('change', () => { this.settings.musicVol = Math.max(0, Math.min(100, +vol.value || 0)); this.saveSettings(); this.applyMusicSettings(); sfx.playRadioAck('select'); });
        }

        document.getElementById('btn-set-default').addEventListener('click', () => {
            const keepMap = this.settings.mapId;
            this.settings = Object.assign({}, DEFAULT_SETTINGS, { mapId: keepMap });
            this.saveSettings();
            this.refreshSettingsUI();
            this.applyFpsSetting();
            this.setHomeNote('Settings restored to the default mode (Standard).');
        });
        document.getElementById('btn-export-save').addEventListener('click', () => this.exportSaveFile());
        document.getElementById('btn-import-save').addEventListener('click', () => document.getElementById('import-save-file').click());
        document.getElementById('import-save-file').addEventListener('change', (ev) => {
            const f = ev.target.files && ev.target.files[0];
            if (!f) return;
            const rd = new FileReader();
            rd.onload = () => { this.importSaveText(String(rd.result)); ev.target.value = ''; };
            rd.onerror = () => this.setHomeNote('⚠ COULD NOT READ THAT FILE.');
            rd.readAsText(f);
        });
        this.buildMapCards();
        this.refreshSettingsUI();
        this.renderSaveSlots();
        this.refreshCityText();

        // Update 10: expanded endgame options + Return to Main Menu
        document.getElementById('btn-restart').addEventListener('click', () => this.endNewGame());
        document.getElementById('btn-end-continue').addEventListener('click', () => this.endContinueGame());
        document.getElementById('btn-end-save').addEventListener('click', () => this.endSaveGame());
        document.getElementById('btn-end-menu').addEventListener('click', () => this.endReturnToMenu());
        document.getElementById('btn-main-menu').addEventListener('click', () => this.onReturnToMenuClicked());

        document.getElementById('btn-help').addEventListener('click', () => this.openHome('manual'));   // V11.5: hotkeys & systems live in the Field Manual

        document.getElementById('btn-mute').addEventListener('click', (e) => {
            sfx.muted = !sfx.muted;
            setPixelLabel(document.getElementById('btn-mute'), sfx.muted ? 'SFX: OFF' : 'SFX: ON', sfx.muted ? 'sfx_off' : 'sfx_on');
        });
        document.getElementById('btn-music').addEventListener('click', () => this.toggleMusic());   // Soundtrack

        document.getElementById('btn-zoom-in').addEventListener('click', () => this.setZoom(this.cam.zoom + 0.15));
        document.getElementById('btn-zoom-out').addEventListener('click', () => this.setZoom(this.cam.zoom - 0.15));
        document.getElementById('btn-rotate').addEventListener('click', () => this.rotatePlacement());
        document.getElementById('btn-pause').addEventListener('click', () => this.togglePause());
        document.getElementById('btn-center-hq').addEventListener('click', () => this.centerOnHQ());
        document.getElementById('btn-intel').addEventListener('click', () => this.toggleIntel());
        // Update 10.1: the ∞ RESOURCES button became the developer Cheat Menu
        document.getElementById('btn-cheats').addEventListener('click', () => this.toggleCheatMenu());
        document.getElementById('btn-cheats-close').addEventListener('click', () => this.toggleCheatMenu(false));
        this.bindTacticalMap();   // V11: Tactical Map button, canvas & side panel
        applyPixelIcons(document);   // V11.6: pixel-art icons of the static buttons (data-px-icon)
        this.bindControlPanel();     // V11.6: top-right Control Panel dropdown (Tactical Map, Tech Tree; V13: + Data Logs)
        this.bindDialogue();         // Dialogue system: click = next line, SKIP
        this.applyMusicSettings();   // Soundtrack: settings → engine, MUSIC button label
        this.bindDataLogs();         // V13: Data Logs archive screen (close button, surround click, entry list)
        document.getElementById('btn-xfer-go').addEventListener('click', () => this.executeTransferFromModal());
        document.getElementById('btn-xfer-cancel').addEventListener('click', () => {
            document.getElementById('transfer-modal').style.display = 'none';
            this.transferPair = null;
        });

        this.bindSquadGroups();   // V15: SQUADS ▾ dropdown (unlimited squads) with + ADD GROUP at the bottom
        this.bindOverlayMenu();   // owner request (V15): OVERLAYS ▾ checklist

        document.querySelectorAll('.form-btn[data-formation]').forEach(btn => {
            btn.addEventListener('click', () => this.setFormation(btn.dataset.formation));
        });
        this.bindFormationUI();   // Formation System Revamp: CUSTOM ▾ menu, ✎ editor button, Formation Editor

        c.addEventListener('contextmenu', (e) => e.preventDefault());

        c.addEventListener('mousedown', (e) => {
            if (!this.running || this.gameOver) return;
            sfx.init();
            const rect = c.getBoundingClientRect();
            const sx = e.clientX - rect.left;
            const sy = e.clientY - rect.top;
            const wp = this.screenToWorld(sx, sy);

            if (e.button === 0) {
                // Update 10: delivery zone is drawn with a drag
                if (this.targetingMode === 'zone') {
                    this.zoneDrag = { x1: wp.x, y1: wp.y, x2: wp.x, y2: wp.y };
                    return;
                }
                if (this.targetingMode) {
                    const pt = this.rotationPoint(wp.x, wp.y);   // V11.2: while R is held the strike lands on the anchor
                    this.executeTargetingClick(pt.x, pt.y, this.isQueueModifier(e));
                    return;
                }
                // V11.2: a formation preview (hold R) is confirmed with a click
                if (this.formPreview && !this.buildPlacementType) {
                    const pt = this.rotationPoint(wp.x, wp.y);
                    this.confirmFormationPreview(pt.x, pt.y, this.isQueueModifier(e));
                    return;
                }
                if (this.buildPlacementType) {
                    const bt = this.buildPlacementType;
                    if (this.isRailPiece(bt)) {   // V14: track drags on the tile grid; every other rail piece is one click
                        if (bt === 'rail') {
                            const c = Math.floor(wp.x / TILE_SIZE), r = Math.floor(wp.y / TILE_SIZE);
                            this.isDragBuilding = true;
                            this._railDragStart = { c, r };
                            this.dragBuildStart = { x: c * TILE_SIZE + 16, y: r * TILE_SIZE + 16 };
                            this.updateDragBuildLine(wp.x, wp.y);
                        } else this.tryPlaceRailPiece(wp.x, wp.y, this.isQueueModifier(e));
                        return;
                    }
                    if (bt === 'wall' || bt === 'gate') {
                        this.isDragBuilding = true;
                        this.dragBuildStart = {
                            x: Math.floor(wp.x / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2,
                            y: Math.floor(wp.y / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2
                        };
                        this.updateDragBuildLine(wp.x, wp.y);
                    } else if (!BUILDING_DEFS[bt].requiresDepot) {
                        // V11: every other structure drags into a row too (a plain click is a row of one = the old behaviour)
                        this.isDragBuilding = true;
                        this.dragBuildStart = { x: Math.round(wp.x / 16) * 16, y: Math.round(wp.y / 16) * 16, clickX: wp.x, clickY: wp.y };
                        this.updateDragBuildLine(wp.x, wp.y);
                    } else {
                        this.tryPlaceBuilding(wp.x, wp.y, this.isQueueModifier(e));
                    }
                    return;
                }
                this.isDragging = true;
                this.dragStart = { x: sx, y: sy };
                this.dragEnd = { x: sx, y: sy };
            } else if (e.button === 1) {
                e.preventDefault();
                this.isPanningMiddle = true;
                this.lastPanMouse = { x: e.clientX, y: e.clientY };
            } else if (e.button === 2) {
                if (this.targetingMode) {
                    const shaping = this.targetingMode === 'zone' && this._zoneAdd; this._zoneAdd = false;   // owner request (V15): ADD TO ZONE ends, the shape stays
                    this.targetingMode = null;
                    this.zoneDrag = null;
                    this._airstrikeAngle = null; if (this.rot) this.rot.held = false;   // V11.2
                    this._bombUnitIds = null; this._carpetAngle = null;                 // V13
                    this._rsUnitIds = null; this._mortarIds = null; this._hitchIds = null; this._jetIds = null; this._jetAngle = null;   // rocket truck / mortar / Strike Aircraft
                    this._armyPlace = null; this._armyAngle = null;   // Army Command Center
                    this.showRadio(shaping ? 'ZONE SHAPE FINISHED.' : 'TARGETING CANCELLED.');
                    this.updateCommandGrid();
                    return;
                }
                if (this.buildPlacementType || this.isDragBuilding) {
                    this.buildPlacementType = null;
                    this.isDragBuilding = false;
                    this.dragBuildTiles = [];
                    this.updateRotateButtonUI();
                    this.updateCommandGrid();
                    return;
                }
                // V11.2: right-click confirms a rotated formation preview at its anchor (the normal move order otherwise)
                const pt = this.rotationPoint(wp.x, wp.y);
                this.issueRightClickOrder(pt.x, pt.y, this.isQueueModifier(e));
            }
        });

        c.addEventListener('wheel', (e) => {
            if (!this.running) return;
            e.preventDefault();
            const rect = c.getBoundingClientRect();
            const sx = e.clientX - rect.left;
            const sy = e.clientY - rect.top;
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            this.setZoom(this.cam.zoom + delta, sx, sy);
        }, { passive: false });

        window.addEventListener('mousemove', (e) => {
            const rect = c.getBoundingClientRect();
            this.mouseScreen.x = e.clientX - rect.left;
            this.mouseScreen.y = e.clientY - rect.top;
            const wp = this.screenToWorld(this.mouseScreen.x, this.mouseScreen.y);
            this.mouseWorld.x = wp.x;
            this.mouseWorld.y = wp.y;
            // V11.2: hold-R rotation steers the active preview; a released formation preview follows the cursor
            if (this.rot && this.rot.held && this.rot.kind !== 'tac') this.updateRotation();
            else if (this.formPreview && !this.tacOpen) { this.formPreview.x = wp.x; this.formPreview.y = wp.y; }

            if (this.isPanningMiddle) {
                const z = this.cam.zoom || 1.0;
                const dx = (e.clientX - this.lastPanMouse.x) / z;
                const dy = (e.clientY - this.lastPanMouse.y) / z;
                this.lastPanMouse = { x: e.clientX, y: e.clientY };
                const viewW = this.canvas.width / z;
                const viewH = this.canvas.height / z;
                this.cam.x = Math.max(0, Math.min(Math.max(0, MAP_WIDTH - viewW), this.cam.x - dx));
                this.cam.y = Math.max(0, Math.min(Math.max(0, MAP_HEIGHT - viewH), this.cam.y - dy));
            }

            if (this.isDragBuilding) {
                this.updateDragBuildLine(this.mouseWorld.x, this.mouseWorld.y);
            }
            if (this.zoneDrag) {
                this.zoneDrag.x2 = this.mouseWorld.x;
                this.zoneDrag.y2 = this.mouseWorld.y;
            }

            if (this.isDragging) {
                this.dragEnd.x = this.mouseScreen.x;
                this.dragEnd.y = this.mouseScreen.y;
            }
        });

        window.addEventListener('mouseup', (e) => {
            if (e.button === 1) this.isPanningMiddle = false;
            if (e.button === 0 && this.zoneDrag) {
                this.commitZoneDrag(this.isQueueModifier(e));
                this.updateCommandGrid();
                return;
            }
            if (e.button === 0 && this.isDragBuilding) {
                this.commitDragBuildLine(this.isQueueModifier(e));
                this.isDragBuilding = false;
                this.dragBuildTiles = [];
            }
            if (e.button === 0 && this.isDragging) {
                this.isDragging = false;
                this.finishBoxSelection(e.shiftKey);
            }
        });

        // Interactive Radar Minimap Click & Drag
        let minimapDragging = false;
        const handleMinimapNav = (e, isRight = false) => {
            const rect = this.minimap.getBoundingClientRect();
            const mx = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
            const my = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
            const MF = this.minimapFrame();
            const wx = MF.ox + (mx / rect.width) * MF.W;
            const wy = MF.oy + (my / rect.height) * MF.H;

            if (isRight) {
                this.issueRightClickOrder(wx, wy, this.shiftDown || !!e.shiftKey);
                return;
            }
            if (this.targetingMode && this.targetingMode !== 'zone') {
                this.executeTargetingClick(wx, wy, this.shiftDown || !!e.shiftKey);
                return;
            }
            this.panCameraToWorld(wx, wy);
        };

        this.minimap.addEventListener('contextmenu', (e) => e.preventDefault());
        this.minimap.addEventListener('mousedown', (e) => {
            if (!this.running) return;
            if (e.button === 2) {
                handleMinimapNav(e, true);
            } else if (e.button === 0) {
                minimapDragging = true;
                handleMinimapNav(e, false);
            }
        });
        window.addEventListener('mousemove', (e) => {
            if (minimapDragging) handleMinimapNav(e, false);
        });
        window.addEventListener('mouseup', () => { minimapDragging = false; });

        // Keyboard Shortcuts
        window.addEventListener('keydown', (e) => {
            // Update 5: typing in menus/forms (transfer amounts, save names) must not trigger game hotkeys
            const tag = e.target && e.target.tagName;
            if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
            // Update 10: Shift held = queue mode for every order
            if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.shiftDown = true;
            // Story (biomass): the breach cutscene — Enter skips it, nothing else reaches the game (Q never skips story)
            if (this.cutscene && this.running && !this.homeOpen) {
                e.preventDefault();
                if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat) this.skipCutscene();
                return;
            }
            // V15 (starting situations): the start choice lies over the home / results screen
            if (this._startPick) {
                if (e.code === 'Escape' || e.code === 'KeyQ') { e.preventDefault(); this.cancelActiveAction(); }
                return;
            }
            // the home screen / save menu is open: Escape resumes, other game hotkeys are ignored
            if (this.homeOpen) {
                if (e.code === 'Escape' && this.sessionActive()) this.closeHome();
                return;
            }
            // V11.6: an open Control Panel dropdown closes on Esc / Q before anything else reacts to them
            if (this.cpOpen && (e.code === 'Escape' || e.code === 'KeyQ')) { e.preventDefault(); this.closeControlPanel(); return; }
            // V13 (bomber payloads): a confirmation dialog / the payload screen — Esc / Q cancel (never confirm), Space
            // pauses, no other hotkey reaches the game while it is open (a stray X can never dismantle twice)
            if (this.confirmOpen || this.payloadOpen) {
                if (e.code === 'Escape' || e.code === 'KeyQ') { e.preventDefault(); this.cancelActiveAction(); }
                else if (e.code === 'Space') { e.preventDefault(); this.togglePause(); }
                return;
            }
            // V11: the Tactical Map is a planning screen — only its own keys (and pause) work while it is open
            // V11.2: + WASD moves its camera, R rotates a LINE / COLUMN sheaf, Q cancels the pending target
            if (this.tacOpen) {
                if (e.code === 'Escape' || e.code === 'Tab') { e.preventDefault(); this.closeTacticalMap(); }
                else if (e.code === 'Space') { e.preventDefault(); this.togglePause(); }
                else if (WASD_CODES.has(e.code)) { e.preventDefault(); if (!e.ctrlKey && !e.metaKey && !e.altKey) (this.tacKeys || (this.tacKeys = {}))[e.code] = true; }
                else if (e.code === 'KeyR' && !e.repeat) this.beginRotation();
                else if (e.code === 'KeyQ') this.cancelActiveAction();
                return;
            }
            // V13: the Data Logs archive (and the Statistics screen) are screens of their own too — Esc / Q close them,
            // Space pauses, nothing else reaches the game
            // Formation System Revamp: the Formation Editor — Esc / Q close, Space pauses, its own keys (Del, M, Ctrl+Z)
            if (this.formEdOpen) {
                if (e.code === 'Escape' || e.code === 'KeyQ') { e.preventDefault(); this.cancelActiveAction(); }
                else if (e.code === 'Space') { e.preventDefault(); this.togglePause(); }
                else this.formEdKey(e);
                return;
            }
            if (this.formMenuOpen && (e.code === 'Escape' || e.code === 'KeyQ')) { e.preventDefault(); this.closeFormationMenu(); return; }
            if (this.groupMenuOpen && (e.code === 'Escape' || e.code === 'KeyQ')) { e.preventDefault(); this.closeGroupMenu(); return; }   // V15: SQUADS ▾ list
            if (this.ovlMenuOpen && (e.code === 'Escape' || e.code === 'KeyQ')) { e.preventDefault(); this.closeOverlayMenu(); return; }   // OVERLAYS ▾ checklist
            if (this._noticeOpen && this.running && (e.code === 'Escape' || e.code === 'KeyQ')) { e.preventDefault(); this.closeNotice(); return; }   // Notifications: the open letter
            if (this.logsOpen || this.statsOpen || this.railOpen || this.guideOpen || this.armyOpen || this.droidOpen || this.contractsOpen || this.labOpen) {   // (+ Story: the laboratory overlay)   // (+ Contracts)   // V14: + the railway screen (+ the Guidebook)
                if (e.code === 'Escape' || e.code === 'KeyQ') { e.preventDefault(); this.cancelActiveAction(); }
                else if (e.code === 'Space') { e.preventDefault(); this.togglePause(); }
                return;
            }
            // V14 (railway network manager): its own WASD / arrow panning, F focus, Esc / Q close; nothing reaches the game
            if (this.railnetOpen) {
                if (e.code === 'Escape' || e.code === 'KeyQ') { e.preventDefault(); this.cancelActiveAction(); }
                else if (e.code === 'Space') { e.preventDefault(); this.togglePause(); }
                else if (WASD_CODES.has(e.code) || e.code.startsWith('Arrow')) { e.preventDefault(); if (!e.ctrlKey && !e.metaKey && !e.altKey) (this._rnKeys || (this._rnKeys = {}))[e.code] = true; }
                else if (e.code === 'KeyF') { e.preventDefault(); this.railNetFocusSel(); }
                return;
            }
            // V11.4: the Technology Tree is a screen of its own — battlefield hotkeys do not reach the game under it
            if (this.techOpen) {
                if (e.code === 'Escape' || e.code === 'KeyQ' || e.code === 'KeyT') { e.preventDefault(); this.cancelActiveAction(); }
                else if (e.code === 'Space') { e.preventDefault(); this.togglePause(); }
                return;
            }
            // Dialogue system: ENTER finishes the line being typed / moves to the next one (Q / Esc stay the cancel keys)
            if ((e.code === 'Enter' || e.code === 'NumpadEnter') && this.running && this.dialogueActive()) {
                e.preventDefault();
                if (!e.repeat) { sfx.init(); this.advanceDialogue(); }
                return;
            }
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
                e.preventDefault();
            }
            // Update 6: W/A/S/D are reserved exclusively for movement — they never reach any command, ability or UI hotkey
            if (WASD_CODES.has(e.code)) {
                if (!e.ctrlKey && !e.metaKey && !e.altKey) this.keys[e.code] = true;
                return;
            }
            this.keys[e.code] = true;
            if (!this.running || this.gameOver) return;

            if (e.code === 'Space') {
                this.togglePause();
                return;
            } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
                this.setZoom(this.cam.zoom + 0.1);
            } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
                this.setZoom(this.cam.zoom - 0.1);
            } else if (e.code === 'Home') {
                this.centerOnHQ();
            } else if (e.code === 'Tab') {
                e.preventDefault();
                this.toggleTacticalMap();   // V11
            } else if (e.code === 'Escape') {
                this.toggleCheatMenu(false);
                this._deployItemId = null;
                this.buildPlacementType = null;
                this.isDragBuilding = false;
                this.dragBuildTiles = [];
                this.targetingMode = null;
                this.zoneDrag = null; this._zoneAdd = false;
                this.formPreview = null; this._formCache = null; this._airstrikeAngle = null; if (this.rot) this.rot.held = false;   // V11.2
                this._bombUnitIds = null; this._carpetAngle = null;   // V13: Bomber targeting
                this._rsUnitIds = null; this._mortarIds = null; this._hitchIds = null; this._jetIds = null; this._jetAngle = null;
                this._armyPlace = null; this._armyAngle = null;   // Army Command Center
                this.updateRotateButtonUI();
                this.updateCommandGrid();
            } else if (e.code === 'KeyJ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                this.toggleIntel();
            } else if (e.code === 'KeyQ') {
                // V11.2: Q cancels the active placement / targeting / rotation / preview.
                // V11.3: Q is reserved EXCLUSIVELY for that — it never reaches a command button (no command carries the
                // Q hotkey any more) and does nothing at all when no action is pending
                // V11.4: universal — with nothing pending it releases the command selection, then the unit / building
                // selection (one level per press); this is the ONLY Q handler outside the Tactical Map branch above,
                // and both call the same cancelActiveAction()
                if (!e.ctrlKey && !e.metaKey && !e.altKey) this.cancelActiveAction();
            } else if (e.key.toUpperCase() === 'R' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && this.beginRotation()) {
                // V11.2: hold-R rotation of the A-10 strip / a formation preview started; a quick tap without moving
                // the mouse falls back to the R hotkey when the key comes up
            } else if (e.key.toUpperCase() === 'R' && this.buildPlacementType) {
                this.rotatePlacement();
                return;
            } else if (e.key.toUpperCase() === 'R' && this.rot && (this.rot.held || e.repeat)) {
                // key repeat while rotating: nothing else
            } else if (e.code === 'F1') {
                e.preventDefault();
                this.setFormation('line');
            } else if (e.code === 'F2') {
                e.preventDefault();
                this.setFormation('wedge');
            } else if (e.code === 'F3') {
                e.preventDefault();   // V11.3: the Column formation was removed; Formation System Revamp: F3 = next custom formation
                this.cycleCustomFormation();
            } else if (e.code === 'F4') {
                e.preventDefault();
                this.setFormation('perimeter');
            } else if (/^Digit[1-9]$/.test(e.code)) {
                // V15: keys 1–9 select squads 1–9 (Ctrl / Cmd assigns); squads 10+ have no key (SQUADS ▾ list)
                e.preventDefault();
                const grp = parseInt(e.code.replace('Digit', ''), 10);
                if (e.ctrlKey || e.metaKey) {
                    this.assignControlGroup(grp, true);
                } else {
                    this.selectControlGroup(grp);
                }
            } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
                const keyChar = e.key.toUpperCase();
                if (keyChar === 'Q') return;   // V11.3: never a command hotkey
                const btn = document.querySelector(`.cmd-btn[data-hotkey="${keyChar}"]:not(.disabled)`);
                if (btn) btn.click();
            }
        });

        window.addEventListener('keyup', (e) => {
            this.keys[e.code] = false;
            if (this.tacKeys) this.tacKeys[e.code] = false;
            if (this._rnKeys) this._rnKeys[e.code] = false;   // V14 (railway network manager)
            if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.shiftDown = false;
            // V11.2: releasing R keeps the chosen orientation; a quick tap is the ordinary R hotkey instead
            if (e.code === 'KeyR' && this.rot && this.rot.held) {
                const tap = this.endRotation();
                const tag = e.target && e.target.tagName;
                if (tap && this.running && !this.gameOver && !this.homeOpen && !this.tacOpen && tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
                    const btn = document.querySelector('.cmd-btn[data-hotkey="R"]:not(.disabled)');
                    if (btn) btn.click();
                }
            }
        });
        // releasing focus (alt-tab, clicking into a menu field) must never leave the camera scrolling
        window.addEventListener('blur', () => { WASD_CODES.forEach(k => { this.keys[k] = false; }); this.shiftDown = false; this.tacKeys = {}; if (this.rot) this.rot.held = false; });
        document.addEventListener('focusin', (e) => {
            const t = e.target && e.target.tagName;
            if (t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA') WASD_CODES.forEach(k => { this.keys[k] = false; });
        });
    },

    panCameraToWorld(wx, wy) {
        const z = this.cam.zoom || 1.0;
        const viewW = (this.canvas.width || window.innerWidth) / z;
        const viewH = (this.canvas.height || (window.innerHeight - 246)) / z;
        this.cam.x = Math.max(0, Math.min(Math.max(0, MAP_WIDTH - viewW), wx - viewW / 2));
        this.cam.y = Math.max(0, Math.min(Math.max(0, MAP_HEIGHT - viewH), wy - viewH / 2));
    },

    // ========================================================================
    // 6. TACTICAL PAUSE, SQUAD GROUPS & SCALABLE FORMATIONS
    // ========================================================================
    togglePause() {
        if (!this.running || this.gameOver) return;
        this.paused = !this.paused;
        const btn = document.getElementById('btn-pause');
        const banner = document.getElementById('pause-banner');
        if (this.paused) {
            btn.classList.add('active-pause');
            setPixelLabel(btn, 'RESUME [SPACE]', 'play');
            banner.style.display = 'block';
            sfx.playRadioAck('select');
        } else {
            btn.classList.remove('active-pause');
            setPixelLabel(btn, 'PAUSE [SPACE]', 'pause');
            banner.style.display = 'none';
            sfx.playRadioAck('confirm');
        }
    }
});
