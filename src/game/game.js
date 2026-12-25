// ============================================================================
// 4. MAIN TACTICAL RTS GAME ENGINE (NYC RECLAMATION)
// ============================================================================
class DeadzoneRTSGame {
    constructor() {
        this.canvas = document.getElementById('game-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.minimap = document.getElementById('minimap-canvas');
        this.mctx = this.minimap.getContext('2d');

        this.running = false;
        this.paused = false;
        this.gameOver = false;
        this.lastFrameTime = 0;

        this.terrain = [];
        this.blockedGrid = [];
        this.fog = [];
        this.cityStructures = [];
        this.cityProps = [];
        this.districts = [];

        this.entities = [];
        this.projectiles = [];
        this.particles = [];
        this.decals = [];
        this.pings = [];
        this.missiles = [];
        // Update 10.1: bodies, wrecks, knockback bookkeeping, camera shake & developer cheats
        this.corpses = [];
        this.wrecks = [];
        this.corpseActive = [];
        this.kbList = [];
        this.shake = { mag: 0, t: 0, dur: 0.35 };
        this.cheats = { instantBuild: false, instantProduction: false, infinitePop: false, noFog: false };
        // V11: special items (records are the single source of truth), HQ item storage, fire missions, tactical origin
        this.specialItems = [];
        this.hqItems = [];
        this.fireMissions = [];
        this.airstrikes = [];
        this.burning = []; this.beams = []; this.flameStreams = {};   // V11.7 (V13: + render-only flame streams): Laser Turret burning ids & render-only beams
        this.mines = []; this.nextMineId = 0;   // V15: planted mines (Mine Layer payload)
        this.burrows = []; this.burrowHoles = [];   // V15: tunnelling Burrowers & collapsed holes
        this.fireZones = []; this.atomicBlasts = []; this.radZones = []; this.payloadOpen = null;   // V13 bomber payloads: napalm fires, atomic blasts, radiation
        this.nextItemId = 1;
        this.nextMissionId = 1;
        this.tacOrigin = null;
        this.tacOpen = false;
        this.tacCommand = 'fire';

        this.selectedIds = new Set();
        this.controlGroups = {};   // V15: unlimited squads { [n]: ids } (squad-groups.js)
        this.groupForms = {};      // V15: the formation each squad last used
        this.activeFormation = 'line';
        this.armies = []; this.nextArmyId = 1;   // Army Command Center (army-command.js)

        this.cam = { x: 0, y: 0, zoom: 1.0 };
        this.keys = {};
        this.mouseScreen = { x: -1, y: -1 };
        this.mouseWorld = { x: 0, y: 0 };

        this.isDragging = false;
        this.dragStart = { x: 0, y: 0 };
        this.dragEnd = { x: 0, y: 0 };
        this.isPanningMiddle = false;
        this.lastPanMouse = { x: 0, y: 0 };

        this.buildPlacementType = null;
        this.placementRotation = 0;
        this.isDragBuilding = false;
        this.dragBuildStart = null;
        this.dragBuildTiles = [];
        this.targetingMode = null;

        this.lastClickTime = 0;
        this.lastClickedEntType = null;
        // Update 10: Shift = queue mode, delivery-zone drag, fortification index, endgame continuation flags
        this.shiftDown = false;
        this.zoneDrag = null;
        this.wallTiles = new Map();
        this.wallVis = new Map();
        this.endShown = { defeat: false, victory: false };
        this.endModalPending = false;
        this.nextEntityId = 1;
        this.radioTimer = 0;
        this.districtCheckTimer = 0;

        // Economy & Progression
        // V13 (resource storage): Scrap / Fuel live in storage inventories; the start value waits for the Command Center
        this._resLoose = { scrap: 550, fuel: 200 };
        this.resJobs = []; this.nextResJobId = 1;
        this.popUsed = 0;
        this.popMax = 16;
        this.upgrades = { ballistics: false, armor: false };
        this.havocState = { unlockedAt: null, escalated: false, bnSeq: 0 };   // V13: Project HAVOC (research clock, escalation flag, battalion numbers)
        this.havocZaps = [];                                                    // V13: Bulwark discharge visuals (transient)
        this.infiniteResources = false; // Update 4 (persists across redeployments)
        // Update 5: game settings / modes (persisted)
        this.settings = this.loadSettings();
        this.mapId = selectableMapId(this.settings.mapId);   // V11.6
        this.mapDef = MAP_DEFS[this.mapId];
        this.homeOpen = true;
        this.autosaveTimer = 0;

        this.surgeTimer = 90;
        this.surgeWave = 1;
        this.kills = 0;
        this.elapsedTime = 0;

        // Update 2: Survivors, Mercenaries & Intel
        this.resetFactionState();

        initSprites();
        initSpritesHD();          // Update 10.1: high-detail pass over every sprite (same keys / sizes / pivots)
        initSpritesV117();        // V11.7: player-building detail pass + turret specialization mounts (same keys / sizes)
        initSpritesV13();         // V13: terrain variants & transitions, street-prop weathering (explosion sheets are lazy)
        initSpritesHavoc();       // V13: HAVOC Marines (7 roles + corpses), the HAVOC Equipment Box, HAVOC command icons
        initSpritesBomber();      // V13: bomber payload bombs (napalm / carpet / atomic) and the bomber command icons
        initSpritesStorage();
        initSpritesRail();        // V14: track pieces, platforms, trains, signals, train gates & railway icons     // V13 (resource storage): Resource Storage Depot tiers, salvage drops, logistics & statistics icons
        initSpritesWorld();       // V14 (world update): broken walls, ruin overlays, base decor, survivor / merc fortifications, rooftop props
        initSpritesNJ();          // V14 (New Jersey Sector): oil-field / military terrain & decor, SAM sites & missiles, the Oil Rig
        initSpritesArms();        // strike aircraft / towed mortar / rocket truck update: the A-10 Strike Aircraft, the towed mortar, wrecks & icons
        initSpritesArmy();       // Army Command Center: building art & icons
        initSpritesTraining();   // owner request (V15 additions): Training Center building art & icons
        initSpritesSupply();     // owner request (V15): Supply Storage Depot / Supply Factory art, the Uranium Core, icons
        initSpritesV15();         // V15: mine bomb / planted mine and the V15 icons (protect, mine payload, squads)
        initSpritesPara();       // owner request (V15): Paratrooper Flare, transport aircraft, parachutes
        initSpritesDroid();      // owner request (V15): patrol droids & their station
        initSpritesFab();         // Fabrication update: Center of Fabrication, Rad Protection Equipment item & icons (Hazmat suits: sprites-hd.js)
        initSpritesPolish();      // Graphics overhaul: one lighting / outline pass over every finished sprite (same keys / sizes) — LAST
        this.bindEvents();
        this.applyVersionLabels();
        this.initPanelToggles();
        this.syncCheatUI();
        this.resizeCanvas();
        this.renderControlGroupsBar();
        this.updateCommandGrid();

        if (window.ResizeObserver) {
            const ro = new ResizeObserver(() => this.resizeCanvas());
            ro.observe(document.getElementById('game-wrapper'));
        }
        window.addEventListener('resize', () => this.resizeCanvas());

        requestAnimationFrame((t) => this.loop(t));
    }

    resizeCanvas() {
        const wrapper = document.getElementById('game-wrapper');
        if (!wrapper) return;
        const rect = wrapper.getBoundingClientRect();
        const w = Math.floor(rect.width || wrapper.clientWidth || window.innerWidth);
        const h = Math.floor(rect.height || wrapper.clientHeight || (window.innerHeight - 246));

        if (w > 0 && h > 0 && (this.canvas.width !== w || this.canvas.height !== h)) {
            this.canvas.width = w;
            this.canvas.height = h;
            this.ctx.imageSmoothingEnabled = false;
        }
        if (this.minimap && (this.minimap.width !== 156 || this.minimap.height !== 156)) {
            this.minimap.width = 156;
            this.minimap.height = 156;
            this.mctx.imageSmoothingEnabled = false;
        }
    }

    screenToWorld(sx, sy) {
        const z = this.cam.zoom || 1.0;
        return {
            x: sx / z + this.cam.x,
            y: sy / z + this.cam.y
        };
    }

    setZoom(newZoom, anchorScreenX = null, anchorScreenY = null) {
        const oldZoom = this.cam.zoom || 1.0;
        const clamped = Math.max(0.5, Math.min(1.8, Math.round(newZoom * 10) / 10));
        if (clamped === oldZoom) return;

        const ax = anchorScreenX !== null ? anchorScreenX : this.canvas.width / 2;
        const ay = anchorScreenY !== null ? anchorScreenY : this.canvas.height / 2;
        const worldFocusX = ax / oldZoom + this.cam.x;
        const worldFocusY = ay / oldZoom + this.cam.y;

        this.cam.zoom = clamped;
        const viewW = this.canvas.width / clamped;
        const viewH = this.canvas.height / clamped;
        this.cam.x = Math.max(0, Math.min(Math.max(0, MAP_WIDTH - viewW), worldFocusX - ax / clamped));
        this.cam.y = Math.max(0, Math.min(Math.max(0, MAP_HEIGHT - viewH), worldFocusY - ay / clamped));

        const readout = document.getElementById('zoom-readout');
        if (readout) readout.textContent = `${clamped.toFixed(1)}x`;
    }

    rotatePlacement() {
        this.placementRotation = (this.placementRotation + 1) % 4;
        sfx.playRadioAck('select');
        this.updateRotateButtonUI();
    }

    updateRotateButtonUI() {
        const rotBtn = document.getElementById('btn-rotate');
        if (rotBtn) {
            rotBtn.style.display = this.buildPlacementType ? 'inline-block' : 'none';
            rotBtn.textContent = `ROTATE [R] (${this.placementRotation * 90}°)`;
        }
    }

    // Update 5: apply the chosen game settings / mode to a fresh deployment
    applyGameSettings() {
        // V14 (guidebook update): Infinite Map Mode was removed — every new game is the New York campaign
        this.infinite = false;
        this.settings.worldMode = 'standard';
        this.mapId = selectableMapId(this.settings.mapId);   // V11.6: retired maps (Brooklyn / Chicago) only load from saves
        this.mapDef = MAP_DEFS[this.mapId];
        // V11: new standard games use a Manhattan-shaped island; V11.1: New York gets the designed `nyc` island
        this.layoutId = defaultLayoutFor(this.mapId);
        setWorldDimensions(this.infinite, STD_LAYOUTS[this.layoutId]);
        this.gridCells = null; this.gridBuilt = false;
        this.alertStr = null;
        this.navBlocked = null; this.navClear = null; this._navKey = null;
        const dens = validDensity(this.settings.density);
        ZOMBIE_POP_MULT = dens;
        HIVE_POP_CAP = 130 * dens;
    }

    startNewGame(start = 'experienced') {   // V15: the chosen starting situation (START_SETUPS key)
        const setup = START_SETUPS[start] || START_SETUPS.experienced;
        sfx.init();
        this.applyGameSettings();
        this.autosaveTimer = 0;
        this.entities = [];
        this.projectiles = [];
        this.particles = [];
        this.decals = [];
        this.pings = [];
        this.missiles = [];
        this.corpses = []; this.wrecks = []; this.corpseActive = []; this.kbList = [];
        this.shake = { mag: 0, t: 0, dur: 0.35 };
        // V11
        this.specialItems = []; this.hqItems = []; this.fireMissions = []; this.airstrikes = []; this.burning = []; this.beams = []; this.flameStreams = {}; this._flaresPlaced = false; this.nextItemId = 1; this.nextMissionId = 1;
        this.mines = []; this.nextMineId = 0;   // V15
        this.paraDrops = []; this.paraPlaced = 0;   // owner request (V15): Paratrooper Flares
        this.resetAtmosphere(); this.sky = { kind: START_SKY.kind, tod: START_SKY.tod };   // owner request (V15): every new game opens at midnight in the rain
        this.burrows = []; this.burrowHoles = []; this.resetAlpha();   // V15 (new infected)
        this.fireZones = []; this.atomicBlasts = []; this.radZones = []; this._nukeQ = null; this.closePayloadManager(); this.closeConfirmDialog();   // V13 bomber payloads
        this.railReset();   // V14: no trains / track index in a new game
        this.havocCoresSpawned = 0;   // V13: HAVOC Cores scattered so far (max HAVOC_CORE.count per world)
        this.endDialogue(true);   // Dialogue system: a new game starts with no conversation and nothing seen
        this.endTutorial(false);  // Tutorial: queued again below when the switch is on
        this.resetRandomEvents();   // Random events: the director starts its clock, no notifications
        this.resetContracts();      // Contracts: the government's first offers come after CONTRACTS.firstAt
        this.resetBiomass();        // Story (biomass): no breach, no creep
        this.resetStory();          // Story: the first main mission comes after STORY.firstAt
        this.resetNotices();        // Notifications: no messages
        this.resetStrains();        // Infected strains: only the base strains exist (before the world is populated)
        this.dataLogs = { unlocked: {}, read: {} };   // V13: Data Logs archive (saved; empty — no records exist yet)
        this.closeDataLogs(true);
        this.tacOrigin = null; this._tacLayer = null; this._tacPending = null; this._tacSelWeapon = null; this._tacSel = []; this._tacZoomed = false; this.tac = null;
        this._selItemId = null; this._deployItemId = null;
        this.closeTacticalMap();
        this.closeTechTree(true);   // V11.4
        this.selectedIds.clear();
        this.controlGroups = {}; this.groupForms = {};   // V15: unlimited squads + their formations
        this.resetDroids(); this.resetShieldWalls(); this.formSpc = FORM_SPACING_RULES.normal; this.groupSpc = {};   // owner request (V15)
        this.resetArmies();   // Army Command Center

        // V13 (resource storage): the starting stock goes into the new Command Center's built-in store when it is created
        this._resLoose = { scrap: Math.round(550 * this.diffMult('startRes')), fuel: Math.round(200 * this.diffMult('startRes')) };
        delete this.savedScrap; delete this.savedFuel;
        this.resJobs = []; this.nextResJobId = 1;
        this._resNet = null; this._resNetDirty = true; this._resResv = null; this._placeStat = null;
        this.resetStats(0);
        this.closeStatistics(true);
        if (this.settings.infiniteStart && !this.infiniteResources) {
            this.infiniteResources = true;
        }
        this.syncInfiniteUI();
        this.applyInfiniteResources();
        if (!this.cheats) this.cheats = { instantBuild: false, instantProduction: false, infinitePop: false, noFog: false };
        this.syncCheatUI();
        this.upgrades = { ballistics: false, armor: false };
        this.havocState = { unlockedAt: null, escalated: false, bnSeq: 0 }; this.havocZaps = [];   // V13: a new operation starts without Project HAVOC
        this.surgeTimer = 90;
        this.surgeWave = 1;
        this.kills = 0;
        this.elapsedTime = 0;
        this.resetFactionState();
        this.paused = false;
        this.gameOver = false;
        this.buildPlacementType = null;
        this.targetingMode = null;
        // Update 10
        this.zoneDrag = null;
        this.endShown = { defeat: false, victory: false };
        this.endModalPending = false;
        this.endKind = null;
        this.wallTiles.clear(); this.wallVis.clear(); this.wallVersion = 0;
        document.getElementById('end-modal').style.display = 'none';

        document.getElementById('btn-pause').classList.remove('active-pause');
        document.getElementById('pause-banner').style.display = 'none';
        this.updateRotateButtonUI();


        this.generateNYCMap();

        // 1. Player Starting Base in Battery Park LZ (V11: position from the layout)
        const LY = this.layout;
        const hqX = LY.hq.c * TILE_SIZE;
        const hqY = LY.hq.r * TILE_SIZE;
        this.createBuilding('hq', hqX, hqY, true);
        // V11: the starting HQ is the origin (0,0) of the tactical coordinate grid; its storage holds the first Radios
        this.setTacticalOrigin(hqX, hqY);
        this.grantStartingItems();

        // Pre-claimed Battery Pier Supply Depot for immediate passive income
        const alphaDepot = this.createSupplyDepot(LY.startDepot.c * TILE_SIZE, LY.startDepot.r * TILE_SIZE, LY.startDepot.scrap, LY.startDepot.fuel);
        const alphaCol = this.createBuilding('collector', alphaDepot.x, alphaDepot.y, true);
        alphaCol.depotId = alphaDepot.id;
        alphaCol.scrapRate = alphaDepot.scrapRate;
        alphaCol.fuelRate = alphaDepot.fuelRate;
        alphaDepot.claimedBy = alphaCol.id;

        // Strategic Urban Supply Depots across NYC Districts
        // (SoHo ConEd, Wall St Plaza, South St Seaport, Lower East Side, Penn Station, Grand Central, Columbus Circle, Upper East Side)
        LY.depots.forEach(([c, r, s, f]) => this.createSupplyDepot(c * TILE_SIZE, r * TILE_SIZE, s, f));

        // Starting Tactical Strike Squad at Battery Park LZ
        // V15 (starting situations): EASY / MEDIUM bring their own force and base (start-setup.js); EXPERIENCED = this squad
        if (setup.classic) {
            const startUnits = [
                this.createUnit('engineer', hqX + 66, hqY + 18),
                this.createUnit('rifleman', hqX + 46, hqY - 46),
                this.createUnit('rifleman', hqX + 76, hqY - 40),
                this.createUnit('shotgunner', hqX + 94, hqY - 12),
                this.createVehicle('humvee', hqX + 114, hqY + 34),
                // Update 5: a starting supply truck so the logistics chain exists from minute one
                this.createVehicle('supplytruck', hqX + 70, hqY + 96),
                // V11.2: a second Humvee (early-game rebalance) on a clear spot beside the first
                this.createStartVehicle('humvee', hqX, hqY, [[152, -8], [158, 34], [60, 150], [-120, 40], [-60, 120]])
            ];
            startUnits.forEach(u => this.selectedIds.add(u.id));
            this.assignControlGroup(1, false);
        }
        // V14 (world update): the HQ stands in the ruins of an earlier base (broken walls, a damaged rail yard + train, a working depot)
        this.buildStartingBase(this.getHqEntity(), !!setup.classic);
        if (!setup.classic) this.deployStartSetup(setup, this.getHqEntity());
        this.placeStartSupplyFactory(this.getHqEntity());   // owner follow-up (V15 supply update): every start has a Supply Factory

        // Abandoned Military Supply Crates in NYC Checkpoints & Triage Zones
        LY.crates.forEach(([c, r]) => {
            this.entities.push({
                id: this.nextEntityId++,
                category: 'crate',
                faction: 'neutral',
                type: 'crate',
                name: 'CEDA Emergency Supply Crate',
                x: c * TILE_SIZE,
                y: r * TILE_SIZE,
                radius: 12,
                scrapValue: 135,
                fuelValue: 45
            });
        });

        // 7 Mutated Hives (4 Distinct Archetypes integrated across NYC Districts)
        LY.hives.forEach((hp, i) => {
            const lbl = (this.mapDef && this.mapDef.hiveLabels && this.mapDef.hiveLabels[i]) || hp.label;
            // V11: on the island a hive sits on the nearest open ground to its projected spot
            const t = LY.blocks ? { c: hp.c, r: hp.r } : (this.findOpenTileNear(hp.c, hp.r, 5) || { c: hp.c, r: hp.r });
            this.createHive(t.c * TILE_SIZE, t.r * TILE_SIZE, hp.type, lbl);
        });

        // V14 (New Jersey Sector): the second-stage island — ONE hive, its infected, the SAM network, rich Oil
        this.populateNjSector();

        // Heavy Urban Zombie Infestation occupying streets, intersections & buildings
        this.populateCityInfestation();

        // Update 2: Scarce survivor pockets & fortified mercenary territories
        this.populateSurvivorsAndMercs();

        // Update 4: a handful of abandoned civilian vehicles left on the streets
        this.placeAbandonedVehicles();
        // V11: three A-10 Airstrike Flares lie next to the hive nearest the LZ
        this.grantAirstrikeFlares();
        // V13: three HAVOC Cores hidden at random on reachable, unexplored ground far from the LZ
        this.placeHavocCores();
        // owner request (V15): two Uranium Cores — the north of the city and near the New Jersey laboratory
        this.uraniumPlaced = {};
        this.placeUraniumCores();
        // owner request (V15): two Paratrooper Flares at random in the city
        this.placeParaFlares();

        // Update 4: 10x infestation fill (after camps/outposts exist so they aren't overrun at deployment)
        this.populateDenseInfestation();
        this.gridBuilt = false;
        this.buildSpatialGrid();
        this._navKey = null;
        this.buildNavGrid(true);

        this.running = true;
        this.resizeCanvas();
        this.centerOnHQ();
        this.updateFogOfWar();
        this.updateDistrictStates(true);
        this.recalcPopulation();
        this.updateSelectionUI();
        this.renderControlGroupsBar();
        this.showRadio(`OPERATION LIBERTY ONLINE — RETAKE ALL 6 ${this.mapDef.city} DISTRICTS & DESTROY 7 HIVES!` +
            (this.njLayout() ? ' NEW JERSEY SECTOR (NORTH-WEST, OVER THE GW & RIVERSIDE BRIDGES): 1 MORE HIVE, RADIOACTIVE, SAM-DEFENDED.' : ''));   // V14 (New Jersey Sector)
        this.refreshCityText();
        this.introRadioTimer = 4.5;
        this.playDialogue('intro');   // Dialogue system: a soldier at the LZ greets the Commander
        this.startTutorialIfWanted(); // Tutorial: BASIC TRAINING card after the intro (switch on the start screen)
    }

    resetFactionState() {
        this.startBase = null;   // V14 (world update): the ruined starting base record (saved; a new game builds one)
        this.roofCamps = [];     // V14 (world update): stranded rooftop survivors
        this.roamGroups = [];    // V14 (world update): roaming civilian groups & militia patrols
        this.worldEnc = null;    // V14 (world update): encounter director timers (created lazily for older saves)
        this.acidPuddles = [];
        this.mercCamps = [];
        this.outposts = [];
        this.survivorIntel = [];
        this.showIntel = true;
        this.rescued = { civilian: 0, medic: 0, mechanic: 0, militia: 0, enlisted: 0 };
        this.survivorsRescued = 0;
        this.survivorsLost = 0;
        this.mercKills = 0;
        this.intelTimer = 0;
        this.triageTimer = 1;
        this.lastSurvivorLossRadio = -99;
        this.introRadioTimer = 0;
        this._baseBlds = [];
        // Update 3: wave director, infection & fog-of-war memory
        this.waveGroups = [];
        this.nextWaveGroupId = 1;
        this.resetAlertGrid && this.alertCols !== undefined ? this.resetAlertGrid() : (this.alertStr = null);
        this.lastWaveTheme = null;
        this.lastInfectRadio = -99;
        this.knownStructures = new Map();
    }

    // Round floats so saves stay compact (positions to 0.1px, timers to 0.01s)
    static roundForSave(v) {
        if (typeof v === 'number') return Number.isInteger(v) ? v : (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
        if (Array.isArray(v)) return v.map(DeadzoneRTSGame.roundForSave);
        if (v && typeof v === 'object') { const o = {}; for (const k in v) { if (k === 'nav' || k === 'path' && Array.isArray(v[k]) && v.pathI !== undefined) continue; if (v[k] !== undefined && typeof v[k] !== 'function') o[k] = DeadzoneRTSGame.roundForSave(v[k]); } return o; }
        return v;
    }

    centerOnHQ() {
        this.resizeCanvas();
        const hq = this.entities.find(e => e.category === 'building' && e.type === 'hq');
        if (hq) {
            this.panCameraToWorld(hq.x, hq.y);
        }
    }

    // ========================================================================
    // 9. SIMULATION UPDATE LOOP & DISTRICT RECLAMATION TRACKING
    // ========================================================================
    loop(timestamp) {
        // Schedule the next frame first so a single faulty frame can never permanently stop the game loop.
        requestAnimationFrame((t) => this.loop(t));
        const dt = Math.min(0.05, (timestamp - this.lastFrameTime) / 1000 || 0.016);
        this.lastFrameTime = timestamp;
        this.tickFps(timestamp);   // V13: FPS readout (real frames, not simulation ticks)
        this.tickPlayTime(timestamp);   // V13 (resource storage): real active play time (statistics)

        try {
            this.applyInfiniteResources();
            this.tickDialogue(dt);   // Dialogue system: typing, voice blips, portrait (real time; waits under screens)
            this.tickCutscene(dt);   // Story (biomass): the breach cutscene (real time; the simulation waits)
            this.tickTutorial(dt);   // Tutorial: steps tick off when the player does them (real time)
            this.tickMusic(dt);      // Soundtrack: mood (calm / tense / menu) → the music engine (real time)
            if (this.running) {
                this.updateCamera(dt);
                this.updateShake(dt);
                if (!this.paused && !this.gameOver && !this.homeOpen && !this.cutscene) {
                    this.updateSimulation(dt);
                }
            }
            // Update 5: audio listener follows the camera (distant fights are quieter)
            const lz = this.cam.zoom || 1;
            sfx.listener = { x: this.cam.x + this.canvas.width / (2 * lz), y: this.cam.y + this.canvas.height / (2 * lz), range: 1300 / Math.min(1, lz) };
            this.render();
            this.renderMinimap();
            if (this.tacOpen) this.renderTacticalMap();   // V11: planning map (only while open)
            if (this.techOpen) this.refreshTechTree();    // V11.4: research screen (only while open, redrawn only on change)
            if (this.payloadOpen) this.refreshPayloadModal();   // V13: Airbase payload screen (job progress, resources; signature-gated)
            if (this.statsOpen) this.refreshStatistics();       // V13 (resource storage): statistics screen (only while open, signature-gated)
            if (this.contractsOpen) this.refreshContracts();    // Contracts: the contracts screen (only while open, signature-gated)
            if (this.railnetOpen) this.renderRailNet();         // V14 (railway network manager): schematic (only while open, ~20 fps)
        } catch (err) {
            // Safety net only — errors are still reported to the console instead of silently freezing the game.
            console.error('[DEADZONE] Frame error:', err);
        }
    }

    updateCamera(dt) {
        const z = this.cam.zoom || 1.0;
        const camSpeed = (580 / z) * dt;
        // Update 6: WASD moves the camera exactly like the arrow keys (and does nothing else)
        // V11.2: edge scrolling removed — the cursor touching a screen edge (or a UI panel beside it) never moves the
        // camera; keyboard, minimap, middle-drag panning and zoom are the camera controls. While the Tactical Map is
        // open its own WASD camera takes the keys.
        if (!this.tacOpen && !this.techOpen && !this.logsOpen && !this.statsOpen && !this.railnetOpen && !this.guideOpen && !this.railOpen && !this.formEdOpen && !this.armyOpen && !this.droidOpen && !this.contractsOpen && !this.labOpen && !this.cutscene) {
            if (this.keys['ArrowUp'] || this.keys['KeyW']) this.cam.y -= camSpeed;
            if (this.keys['ArrowDown'] || this.keys['KeyS']) this.cam.y += camSpeed;
            if (this.keys['ArrowLeft'] || this.keys['KeyA']) this.cam.x -= camSpeed;
            if (this.keys['ArrowRight'] || this.keys['KeyD']) this.cam.x += camSpeed;
        }

        const viewW = this.canvas.width / z;
        const viewH = this.canvas.height / z;
        this.cam.x = Math.max(0, Math.min(Math.max(0, MAP_WIDTH - viewW), this.cam.x));
        this.cam.y = Math.max(0, Math.min(Math.max(0, MAP_HEIGHT - viewH), this.cam.y));
    }

    updateSimulation(dt) {
        this.elapsedTime += dt;

        // Update 5: periodic autosave (never touches the manual slots)
        if (this.settings.autosave && !this.gameOver) {
            this.autosaveTimer = (this.autosaveTimer || 0) + dt;
            if (this.autosaveTimer >= AUTOSAVE_INTERVAL) {
                this.autosaveTimer = 0;
                this.saveToSlot('auto', true);
            }
        }

        if (this.radioTimer > 0) {
            this.radioTimer -= dt;
            if (this.radioTimer <= 0) {
                document.getElementById('radio-banner').classList.remove('visible');
            }
        }

        // Update 4: spatial grid + id map for fast neighbour queries this frame
        this.buildSpatialGrid();
        // Update 6: path budget per frame & nav grid refresh when structures change
        this._navBudget = { player: 10, zombie: 4, other: 4 };
        this._navCheckT = (this._navCheckT || 0) - dt;
        if (this._navCheckT <= 0 || !this.navBlocked) { this._navCheckT = 0.5; this.buildNavGrid(); }
        this.decayAlerts(dt);

        // City-Wide Zombie Surge Countdown
        this.surgeTimer -= dt;
        if (this.surgeTimer <= 0) {
            this.triggerZombieSurge();
            this.surgeWave++;
            this.surgeTimer = Math.max(50, 92 - this.surgeWave * 4);
        }

        // Survivor logistics (vehicle drop-offs at base, HQ triage)
        this.updateSurvivorLogistics(dt);

        const dtFrame = dt;

        // Update Entities
        for (let i = this.entities.length - 1; i >= 0; i--) {
            const ent = this.entities[i];
            if (!ent) continue;
            const dt = dtFrame;

            if (ent.muzzleFlash > 0) ent.muzzleFlash = Math.max(0, ent.muzzleFlash - dt);
            if (ent.cooldown > 0) ent.cooldown = Math.max(0, ent.cooldown - dt);
            // Update 10: magazine reloads tick for every armed unit, vehicle & turret
            if (ent.reloading > 0 || ent.secReloading > 0) this.updateReload(ent, dt);

            // Update 3: infection countdown — infected humans turn when it runs out
            if (ent.infected) {
                ent.infectionTimer -= dt;
                if (ent.infectionTimer <= 0) {
                    this.transformInfected(ent);
                    continue;
                }
            }

            // Update 5: hunger for player troops, fuel for player vehicles
            if (ent.faction === 'player') {
                if (ent.category === 'unit' && this.updateHunger(ent, dt)) {
                    this.killEntity(ent, 'starve');
                    this.recalcPopulation();
                    continue;
                }
                if (ent.category === 'vehicle') {
                    this.updateVehicleFuel(ent, dt);
                    if (ent._removed) continue;
                }
            }

            if (ent.category === 'building') {
                this.updateBuilding(ent, dt);
            } else if (ent.category === 'unit' || ent.category === 'vehicle') {
                this.updateFriendlyMobile(ent, dt);
            } else if (ent.category === 'zombie') {
                this.updateZombie(ent, dt);
            } else if (ent.category === 'hive') {
                this.updateHive(ent, dt);
            } else if (ent.category === 'merc') {
                this.updateMerc(ent, dt);
            } else if (ent.category === 'mercstruct') {
                this.updateMercStructure(ent, dt);
            } else if (ent.category === 'survivor') {
                this.updateSurvivor(ent, dt);
            }
        }

        // V14: trains (movement along the track graph, signals, gates, station transfers)
        this.updateTrains(dt);

        // Update 7: anything that wasn't driven this frame but still has momentum brakes to a halt
        for (const e of this.entities) {
            if ((e.vx || e.vy) && e._physFrame !== this.frameStamp && e.category !== 'droid') this.coastEntity(e, dt);   // (droids move later in the step: updateDroidPatrols brakes them)
        }
        // Towed mortar: trailers follow their tow vehicles' final positions of this frame
        this.updateTowing(dt);

        // Update 3: organized zombie wave groups (muster -> march -> assault)
        this.updateWaveGroups(dt);

        // Mercenary camps (reinforcements, alert state, discovery) & survivor intel
        this.updateMercCamps(dt);
        this.updateWorldEncounters(dt);   // V14 (world update): rooftop camps, roaming groups, settlements, raids, new outposts
        this.updateRandomEvents(dt);      // Random events: the director + the running event
        this.updateStrains(dt);           // Infected strains: new types emerge over time; first sightings are announced
        this.updateContracts(dt);         // Contracts: government offers + the running contracts
        this.updateStory(dt);             // Story: the main missions (and the laboratory visits)
        this.updateBiomass(dt);           // Story (biomass): the creep grows, growths sprout, what stands on it suffers
        this.intelTimer -= dt;
        if (this.intelTimer <= 0) {
            this.intelTimer = 0.5;
            this.updateSurvivorIntel();
        }
        if (this.introRadioTimer > 0) {
            this.introRadioTimer -= dt;
            if (this.introRadioTimer <= 0) {
                this.showRadio('📡 INTEL: NO SURVIVOR SIGNALS YET — THE GOVERNMENT WILL SEND CONTRACTS. BANDIT GANGS REPORTED IN THE CITY.');   // owner request: the start has no survivor signals
            }
        }

        // Update Projectiles
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            // Update 6: lobbed acid globs fly a fixed arc to a fixed point (no homing)
            if (p.acid) {
                if (this.updateAcidGlob(p, dt)) {
                    this.impactAcidGlob(p);
                    this.projectiles.splice(i, 1);
                }
                continue;
            }
            const px0 = p.x, py0 = p.y;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            const pMoved = Math.hypot(p.vx * dt, p.vy * dt);
            p.traveled += pMoved;
            this.projectileTrail(p, pMoved);   // Update 10.1: rocket / missile exhaust
            // V11.7: Sniper Turret rounds damage every enemy they actually pass through (limited penetrations)
            if (p.pierce !== undefined) {
                if (p.traveled > p.maxDist) { const k = (pMoved - (p.traveled - p.maxDist)) / (pMoved || 1); p.x = px0 + (p.x - px0) * k; p.y = py0 + (p.y - py0) * k; }
                if (this.stepPiercingRound(p, px0, py0)) { this.projectiles.splice(i, 1); continue; }
            }

            // Update 10: straight ground fire stops at the first solid wall section in its path
            if (p.ground && this.wallTiles.size > 0 && p.traveled > 24) {
                const w = this.wallAtPoint(p.x, p.y);
                if (w && !(w.type === 'gate' && w.isOpen) && this.wallStopsShot(w, p.faction)) {   // V14 (world update): allies shoot over survivor / merc walls
                    if (this.areHostile(p.faction, w.faction)) this.damageEntity(w, p.damage, p.faction);
                    this.spawnImpactParticles(p.x, p.y, '#8b949e', 3);
                    this.projectiles.splice(i, 1);
                    continue;
                }
            }

            if (p.traveled >= p.maxDist && p.pierce !== undefined) {   // V11.7: a piercing round that reached its range just ends
                this.spawnImpactParticles(p.x, p.y, '#8b949e', 2);
                this.projectiles.splice(i, 1);
                continue;
            }
            if (p.traveled >= p.maxDist) {
                // Update 10: land exactly on the aim point (a long frame used to carry the round past its target)
                const over = p.traveled - p.maxDist, sp = Math.hypot(p.vx, p.vy) || 1;
                p.x -= (p.vx / sp) * over;
                p.y -= (p.vy / sp) * over;
                this.applyProjectileImpact(p);
                this.projectiles.splice(i, 1);
            }
        }

        // Update 6: poison puddles tick & expire
        this.updateAcidPuddles(dt);

        // Update Incoming Tactical Cruise Missiles
        for (let i = this.missiles.length - 1; i >= 0; i--) {
            const m = this.missiles[i];
            m.progress += dt / m.duration;
            this.updateMissileFx(m, dt);       // Update 10.1: exhaust trail follows the real flight path
            if (m.progress >= 1.0) {
                this.detonateCruiseMissile(m.targetX, m.targetY, m.missionId || null);
                this.missiles.splice(i, 1);
            }
        }

        // V13: flamethrower streams (released trigger, expiry, embers & smoke — render-only state)
        this.updateFlameStreams(dt);
        // Update Particles & Pings (Update 10.1: drag, gravity, delayed smoke, fireball growth live in fx.js)
        this.updateParticles(dt);
        // Update 10.1: blast knockback on living units, thrown bodies, crashing aircraft, wreck smoke, corpse expiry
        this.updateKnockback(dt);
        this.updateCorpses(dt);
        // V13: pending structural collapses of city buildings & smouldering ruins
        this.updateCityDestruction(dt);
        // V11: special item ownership sweep & fire mission bookkeeping
        this.updateSpecialItems(dt);
        this.updateFireMissions(dt);
        this.updateAirstrikes(dt);
        this.updateParaDrops(dt);       // owner request (V15): Paratrooper Flare drops
        this.updateHavocEscalation();   // V13: Project HAVOC escalation clock (one-way flag; zombies escalate lazily)
        // V13 (bomber payloads): napalm fire zones, atomic shock fronts, radiation zones
        this.updateFireZones(dt);
        this.updateAtomicBlasts(dt);
        this.updateRadZones(dt);
        this.updateBurrows(dt);         // V15: Burrowers underground, tremors, surfacing
        this.updateMines(dt);           // V15: Mine Layer minefields (trigger scan every 0.15 s)
        this.updateHeliGrab(dt);        // V15: infected piling under / climbing onto helicopters, spin-out crashes
        // V14 (New Jersey Sector): island radiation / landmark discovery, SAM missiles in flight, lock warnings
        this.updateNjSector(dt);
        this.updateSamMissiles(dt);
        this.updateSamWarnings(dt);
        // V13 (resource storage): engineer material deliveries (dispatcher) & statistics
        this.updateResLogistics(dt);
        this.updateDroidPatrols(dt);  // owner request (V15): Droid Patrol Stations
        this.updateShieldWalls(dt);   // owner request (V15): ranks close up, empty walls go
        this.updateArmies(dt);   // Army Command Center: production orders, strength, squads
        this.tickPopPeak();
        // V11.7: Laser Turret burning (DoT + limited contact spread) and fading beams
        this.updateBurning(dt);
        this.updateBeams(dt);

        for (let i = this.pings.length - 1; i >= 0; i--) {
            this.pings[i].life -= dt;
            if (this.pings[i].life <= 0) this.pings.splice(i, 1);
        }

        this.districtCheckTimer -= dt;
        if (this.districtCheckTimer <= 0) {
            this.districtCheckTimer = 0.5;
            this.updateDistrictStates(false);
        }

        this.updateFogOfWar();
        this.recalcPopulation();
        this.updateHUDReadouts();
        this.checkWinLossConditions();
    }
}

// Methods for the game live in src/game/*.js; each file attaches them to the class with defineGameMethods().
// They are installed exactly like class methods (non-enumerable, strict mode), so behaviour is identical to the
// original single-file build.
function defineGameMethods(methods) {
    const descs = Object.getOwnPropertyDescriptors(methods);
    for (const key of Object.keys(descs)) {
        if (Object.prototype.hasOwnProperty.call(DeadzoneRTSGame.prototype, key)) throw new Error('Duplicate game method: ' + key);
        descs[key].enumerable = false;
    }
    Object.defineProperties(DeadzoneRTSGame.prototype, descs);
}
