'use strict';
// Update 10: SESSION MANAGEMENT — Return to Main Menu, expanded endgame options, save-file migration
defineGameMethods({
    // A world exists (even after victory / defeat, so it can still be saved, continued or abandoned)
    sessionActive() { return !!this.running; },

    // Tear the running game down completely and show the home screen (no duplicate loops: the single rAF loop keeps
    // running but updateSimulation / render return early while nothing is loaded)
    endSession() {
        this.running = false;
        if (this.formEdOpen) this.closeFormationEditor(true);   // Formation System Revamp
        this.closeFormationMenu();
        this.resetDroids(); this.resetShieldWalls(); this.formSpc = FORM_SPACING_RULES.normal; this.groupSpc = {};   // owner request (V15)
        this.resetArmies();   // Army Command Center
        this.gameOver = false;
        this.paused = false;
        this.endModalPending = false;
        this._pendingConfirm = null;
        this.entities = [];
        this.projectiles = [];
        this.particles = [];
        this.decals = [];
        this.pings = [];
        this.missiles = [];
        this.selectedIds.clear();
        this.controlGroups = {}; this.groupForms = {};   // V15: unlimited squads + their formations
        this.closeGroupMenu();
        this.closeOverlayMenu();   // owner request (V15): OVERLAYS ▾ checklist
        this.terrain = []; this.blockedGrid = []; this.fog = []; this.cityStructures = []; this.cityProps = []; this.districts = [];
        this.resetCityDestruction();   // V13

        this.gridCells = null; this.gridBuilt = false; this.entityById = null;
        this.navBlocked = null; this.navClear = null; this._navKey = null; this.alertStr = null;
        if (this.wallTiles) this.wallTiles.clear();
        if (this.wallVis) this.wallVis.clear();
        this.resetFactionState();
        this.buildPlacementType = null; this.isDragBuilding = false; this.dragBuildTiles = [];
        this.targetingMode = null; this.zoneDrag = null;
        this.endShown = { defeat: false, victory: false };
        this.infiniteResources = false;
        this.cheats = { instantBuild: false, instantProduction: false, infinitePop: false, noFog: false };
        // V11
        this.specialItems = []; this.hqItems = []; this.fireMissions = []; this.airstrikes = []; this.burning = []; this.beams = []; this.flameStreams = {}; this._flaresPlaced = false; this.havocCoresSpawned = 0; this.tacOrigin = null; this._tacLayer = null; this._tacPending = null; this._tacSelWeapon = null; this._tacSel = []; this.tac = null; this._tacZoomed = false;
        this._selItemId = null; this._deployItemId = null;
        this.closeTacticalMap();
        this.closeTechTree(true);   // V11.4
        this.closeDataLogs(true);   // V13
        this.endDialogue(true);     // Dialogue system
        this.endTutorial(false);    // Tutorial
        this.resetRandomEvents();   // Random events: nothing on the menu
        this.resetNotices();        // Notifications: no envelopes / letter on the menu
        this.resetContracts();      // Contracts: none on the menu
        this.resetBiomass();        // Story (biomass)
        this.resetStory();          // Story: none on the menu
        this.mines = []; this.nextMineId = 0;   // V15: minefields
        this.paraDrops = []; this.paraPlaced = 0; this.sky = null;   // owner request (V15)
        this.burrows = []; this.burrowHoles = []; this.resetAlpha();   // V15 (new infected)
        this.fireZones = []; this.atomicBlasts = []; this.radZones = []; this._nukeQ = null; this._bombUnitIds = null; this._carpetAngle = null;   // V13 bomber payloads
        this._nukeArt = null; this.refreshRadWarning();   // V14 fix: no radiation warning on the menu
        this._samTh = null; this.refreshSamWarning(null);   // V14 (New Jersey Sector): no SAM warning on the menu
        this.closePayloadManager(); this.closeConfirmDialog();
        this.corpses = []; this.wrecks = []; this.corpseActive = []; this.kbList = [];
        this.shake = { mag: 0, t: 0, dur: 0.35 };
        this.toggleCheatMenu(false);
        this.syncInfiniteUI();
        document.getElementById('end-modal').style.display = 'none';
        document.getElementById('pause-banner').style.display = 'none';
        const pb = document.getElementById('btn-pause');
        pb.classList.remove('active-pause'); setPixelLabel(pb, 'PAUSE [SPACE]', 'pause');
        document.getElementById('radio-banner').classList.remove('visible');
        this.updateRotateButtonUI();
        this.lastGridSig = null;
        this.updateSelectionUI();
        this.openHome('briefing');
        this.refreshCityText();
        this.setHomeNote('Operation ended — the previous session was cleared. Deploy a new game or load a save.');
    },

    // Home screen button: two clicks to confirm when a game is running
    onReturnToMenuClicked() {
        if (!this.sessionActive()) return;
        if (this._pendingConfirm !== 'menu') {
            this._pendingConfirm = 'menu';
            const b = document.getElementById('btn-main-menu');
            if (b) b.textContent = 'CONFIRM: LEAVE WITHOUT SAVING?';
            this.setHomeNote('Unsaved progress will be lost (use the SAVED GAMES tab first if you want to keep it). Click again to confirm.');
            return;
        }
        this.endSession();
    },

    // ---- endgame modal ----
    showEndModal(kind) {
        this.gameOver = true;
        this.endKind = kind;
        document.getElementById('end-modal').style.display = 'flex';
        const b = document.getElementById('btn-end-menu');
        if (b) b.textContent = '⏏ RETURN TO MAIN MENU';
        this._endMenuConfirm = false;
    },

    endContinueGame() {
        if (!this.endShown) this.endShown = { defeat: false, victory: false };
        if (this.endKind) this.endShown[this.endKind] = true;
        this.gameOver = false;
        document.getElementById('end-modal').style.display = 'none';
        sfx.playRadioAck('confirm');
        this.showRadio(this.endKind === 'victory'
            ? '🗽 OPERATION CONTINUES IN SANDBOX MODE — THE CITY IS YOURS. KEEP IT.'
            : '📡 OPERATION CONTINUES WITHOUT A COMMAND CENTER — HOLD OUT WITH WHAT YOU HAVE LEFT.');
        this.updateSelectionUI();
    },

    endSaveGame() {
        if (!this.endShown) this.endShown = { defeat: false, victory: false };
        if (this.endKind) this.endShown[this.endKind] = true;   // a reloaded save continues as a sandbox
        document.getElementById('end-modal').style.display = 'none';
        this.endModalPending = true;
        this.openHome('saves');
        this.setHomeNote('Save the finished operation to any slot. RESUME returns to the results screen.');
    },

    endReturnToMenu() {
        if (!this._endMenuConfirm) {
            this._endMenuConfirm = true;
            const b = document.getElementById('btn-end-menu');
            if (b) b.textContent = 'CONFIRM: LEAVE WITHOUT SAVING?';
            return;
        }
        this.endSession();
    },

    // V15 (starting situations): the start is chosen first; closing the choice returns to the results screen
    endNewGame() {
        this.openStartSetup((start) => {
            document.getElementById('end-modal').style.display = 'none';
            this.endModalPending = false;
            this.startNewGame(start);
            this.homeOpen = false;
        });
    },

    // ---- save migration: every entity restored from an older (or V10) save gets the V10 fields it lacks ----
    // V15: UNIVERSAL SUPPLY — an older save's per-type cargo (`inventory` / `reserved`) becomes one pool of supply points
    // worth exactly what was aboard (each unit at its AMMO_DEFS[t].supply cost; Airbase-only types that somehow sat in a
    // hold are converted too, never lost), and the hold takes the new capacity in points. Running hand-overs keep their
    // plan; their promise is re-derived as `supRes`.
    migrateSupplyPool(e) {
        if (!e || typeof e !== 'object') return;
        if (e.inventory && typeof e.inventory === 'object') {
            let pts = 0;
            for (const t in e.inventory) if (AMMO_DEFS[t]) pts += Math.max(0, Math.floor(+e.inventory[t] || 0)) * AMMO_DEFS[t].supply;
            e.sup = (+e.sup || 0) + pts;
            delete e.inventory; delete e.reserved;
            if (e.supply && e.category === 'vehicle' && VEHICLE_DEFS[e.type]) e.cargoCapacity = VEHICLE_DEFS[e.type].cargoCapacity;
            else if (e.type === 'car_ammo') e.cargoCapacity = RAIL_CAR_CAP.car_ammo[Math.max(0, Math.min(3, e.tier || 0))].cargo;
            else if (e.type === 'stationmgr') e.cargoCapacity = RAIL.mgrAmmoCap;
            if (e.cargoCapacity > 0 && e.sup > e.cargoCapacity) e.sup = e.cargoCapacity;
        }
        if (typeof e.sup === 'number') {
            let res = 0;
            for (const j of (Array.isArray(e.jobs) ? e.jobs : [])) for (const t in (j && j.plan) || {}) res += Math.max(0, j.plan[t] || 0) * ((AMMO_DEFS[t] && AMMO_DEFS[t].supply) || 1);
            e.supRes = Math.min(e.sup, res);
        }
        for (const p of (e.passengers || [])) this.migrateSupplyPool(p);
        for (const p of (e.storedHelis || [])) this.migrateSupplyPool(p);
        for (const p of (e.storedPlanes || [])) this.migrateSupplyPool(p);
    },

    migrateLoadedEntities(entities) {
        const byId = new Map(entities.map(e => [e.id, e]));
        for (const e of entities) this.migrateSupplyPool(e);   // V15: universal supply
        // owner request (rank buffs): ranked soldiers saved with the old rank multipliers get the new ones (`vet.hm` = the
        // factor baked into maxHp; vetSyncHp swaps it and keeps the health proportion) - passengers included
        for (const e of entities) {
            for (const u of [e, ...(Array.isArray(e.passengers) ? e.passengers : [])]) if (u && u.vet && u.vet.hm) this.vetSyncHp(u, true);
        }
        // owner request (V15 fixes): a Field Commander from an older save is at least a Veteran (rank 5)
        for (const e of entities) for (const u of [e, ...(Array.isArray(e.passengers) ? e.passengers : [])]) if (u && u.type === 'commander' && u.category === 'unit' && u.faction === 'player') this.commanderStartRank(u);
        // howitzers saved with another blast radius get the current one (contracts update: halved to 38 — saves made with 76 / 57 are migrated)
        for (const e of entities) if (e.category === 'building' && e.type === 'artillery' && e.faction === 'player') e.splash = BUILDING_DEFS.artillery.splash;
        for (const e of entities) if (e.category === 'vehicle' && e.type === 'mortar' && e.faction === 'player') e.splash = VEHICLE_DEFS.mortar.splash;   // the towed mortar too (50 -> 25)
        // owner request (V15 supply economy): a Command Center from before it gets its supply store (start stock, once);
        // Barracks Housing from before resting gets an empty room
        for (const e of entities) { this.migrateSupplyEconomy(e); if (e.category === 'building' && e.type === 'housing' && !Array.isArray(e.passengers)) e.passengers = []; }
        // V13 (bomber payloads): Bombers (flying or parked on a runway) get their payload fields — an older save gets the
        // Default payload with the bombs it had (never anything else, never an atomic); every Airbase gets its own empty
        // bomb storage
        for (const e of entities) {
            if (e.type === 'bomber' && e.category === 'vehicle') this.initBomber(e);
            // V13 (shield fix): a Bulwark saved before the handheld shield existed gets it full (once)
            if (e.havoc === 'bulwark' && typeof e.hshield !== 'number') { e.hshield = HAVOC.handShield.max; e.hshieldAt = 0; e.hshieldHitAt = -HAVOC.handShield.delay; }
            if (e.type === 'airbase' && e.category === 'building') {
                this.airbaseBombStore(e);
                (e.storedPlanes || []).forEach(p => { if (p && p.type === 'bomber') { if (p.name === 'B-1B Strike Bomber') p.name = VEHICLE_DEFS.bomber.name; this.initBomber(p); p.volley = null; p.bombRun = null; } });
            }
        }
        for (const e of entities) {
            if (e.category === 'unit' || e.category === 'vehicle') {
                if (!Array.isArray(e.orders)) e.orders = [];
                if (e.autoPursue === undefined) e.autoPursue = false;
                if (e.strictTargetId === undefined) e.strictTargetId = null;
                if (e.strictTargetId && !byId.has(e.strictTargetId)) e.strictTargetId = null;
                if (!Array.isArray(e.itemIds)) e.itemIds = [];   // V11 (reconciled against the item records afterwards)
                if (e.state === 'pickup' || e.state === 'storeitem') { if (!byId.has(e.targetId)) { e.state = 'idle'; e.targetId = null; } }
                if (e.faction === 'player' && e.category === 'unit' && UNIT_DEFS[e.type] && UNIT_DEFS[e.type].unarmed) e.unarmed = true;
                if (e.category === 'vehicle') {
                    const def = VEHICLE_DEFS[e.type];
                    if (def) {
                        // Update 10 health rebalance — scale the stored HP to the new maximum
                        const hpMult = this.upgrades && this.upgrades.armor && e.faction === 'player' ? 1.25 : 1.0;
                        const winMult = e.type === 'humvee' && e.windowsDown ? HUMVEE_CREW.downHpMult : 1;   // Humvee crew update: windows down = less armour
                        const newMax = Math.round(def.hp * hpMult * winMult);
                        if (e.maxHp && e.maxHp !== newMax && e.maxHp > 0) { e.hp = Math.round(Math.max(1, e.hp) * newMax / e.maxHp); e.maxHp = newMax; }
                        if (def.turret && (e.turretAngle === undefined || e.turretAngle === null)) e.turretAngle = e.angle || 0;
                        if (e.supply) {
                            // 75% cargo capacity (V15: in supply points): the hold takes the current size, overflow is trimmed
                            if (e.cargoCapacity !== def.cargoCapacity) e.cargoCapacity = def.cargoCapacity;
                            if (typeof e.sup !== 'number') e.sup = 0;
                            if (e.sup > e.cargoCapacity) e.sup = e.cargoCapacity;
                            if (!Array.isArray(e.jobs)) e.jobs = [];
                            e.jobs = e.jobs.filter(j => byId.has(j.id));
                            e.supRes = 0;
                            for (const j of e.jobs) for (const t in j.plan) e.supRes += Math.max(0, j.plan[t] || 0) * ((AMMO_DEFS[t] && AMMO_DEFS[t].supply) || 1);
                            e.supRes = Math.min(e.sup, e.supRes);
                            if (!Array.isArray(e.pending)) e.pending = [];
                        }
                        if (e.canFly && PLANE_TYPES.has(e.type) && e.bank === undefined) e.bank = 0;
                        // Rocket truck update: range x2 and racks x2 — an older truck gets the new range and rack size; the
                        // extra racks start EMPTY (rockets are never handed out for free)
                        if (e.type === 'rockettruck' && e.faction === 'player') {
                            e.range = def.range;
                            e.vision = def.vision;   // vision halved (360 -> 180) in the follow-up fix; the attack range is unchanged
                            const mx = Math.round(LOADOUTS.rockettruck.ammo.rockets * (this.diffMult ? this.diffMult('ammo') : 1));
                            if (e.ammoMax && typeof e.ammoMax.rockets === 'number' && e.ammoMax.rockets < mx) e.ammoMax.rockets = mx;
                        }
                        // towed mortar: a tow link to something that is gone is dropped (it sets up where it stands)
                        if (e.type === 'mortar' && e.towedBy && !byId.has(e.towedBy)) { e.towedBy = null; e.deployT = 0; }
                        if (e.type === 'mortar' && e.category === 'vehicle') e.range = VEHICLE_DEFS.mortar.range;   // mortar range fix: saves from before the doubling
                        if (e.towId && !byId.has(e.towId)) e.towId = null;
                        if (e.name === 'B-1B Strike Bomber') e.name = def.name;   // owner request (V15): the Bomber is a B-2 Spirit now
                        // A-10 buff: a Strike Aircraft saved before the damage buff gets the new gun damage (Ballistics kept)
                        if (e.type === 'strikejet' && e.faction === 'player') { const want = Math.round(def.damage * (this.upgrades && this.upgrades.ballistics ? 1.25 : 1)); if ((e.damage || 0) < want) e.damage = want; e.splash = def.splash; }
                    }
                }
                if (e.faction === 'player') this.initMagazine(e);
                if (e.onWall && !byId.has(e.onWall)) { e.onWall = null; e.mountSlot = null; }
                if (e._svJob && !byId.has(e._svJob)) e._svJob = null;
                if (e.type === 'fooddelivery') { if (e.foodCargo === undefined) e.foodCargo = 0; if (e.zone === undefined) e.zone = null; if (!e.fd) e.fd = { job: null, status: 'WAITING', scan: 0 }; }
                if (e.type === 'mechanic') { if (e.zone === undefined) e.zone = null; e._badJobs = null; this.syncZoneBounds(e); }   // V11.2: zone lock from the saved zone
                if (e.passengers) e.passengers.forEach(p => { if (!Array.isArray(p.orders)) p.orders = []; if (p.autoPursue === undefined) p.autoPursue = false; if (p.faction === 'player') this.initMagazine(p); });
            } else if (e.category === 'zombie') {
                if (e.variant === undefined) e.variant = e.id % 3;   // Update 10.1: palette variant
            } else if (e.category === 'building') {
                if (e.underConstruction) { if (!Array.isArray(e.workers)) e.workers = []; e.blueprint = true; }
                if (e.type === 'wall') {
                    if (!Array.isArray(e.occupants)) e.occupants = []; e.occupants = e.occupants.filter(id => byId.has(id)); if (e.mountedTurret && !byId.has(e.mountedTurret)) e.mountedTurret = null;
                    // V11.2: tiers — a pre-V11.2 section is tier 0; its health scales to the new maximum (5x) keeping its damage proportion
                    if (e.tier === undefined || e.tier === null) e.tier = 0;
                    const wm = this.wallMaxHp(e.tier);
                    if (e.maxHp !== wm && e.maxHp > 0) { e.hp = Math.min(wm, Math.round(Math.max(1, e.hp) * wm / e.maxHp)); e.maxHp = wm; }
                }
                if (e.type === 'gate') {
                    // V11.3: gate tiers — a pre-V11.3 gate is tier 0; its health scales to the new maximum (5x) keeping its damage proportion
                    if (e.tier === undefined || e.tier === null) e.tier = 0;
                    const gm = this.fortMaxHp('gate', e.tier);
                    if (e.maxHp !== gm && e.maxHp > 0) { e.hp = Math.min(gm, Math.round(Math.max(1, e.hp) * gm / e.maxHp)); e.maxHp = gm; }
                }
                if (e.type === 'turret') {
                    if (e.mountedOn && !byId.has(e.mountedOn)) { e.mountedOn = null; e.elevated = false; }
                    // V11.7: specialization — older saves have none (default turret, still eligible); an unknown key falls back
                    if (e.spec && !TURRET_SPECS[e.spec]) e.spec = null;
                    if (e.spec) this.applyTurretSpec(e); else this.initMagazine(e);
                }
                if (e.type === 'watchtower') { e.elevated = true; e.vision = BUILDING_DEFS.watchtower.vision; }   // Update 10.1 fix: 70% sight line applies to old saves too
                if (e.type === 'artillery') {
                    if (e.holdFire === undefined) e.holdFire = false; e._unsafe = null; e.range = BUILDING_DEFS.artillery.range;   // V11
                    if (e.tier === undefined || e.tier === null) e.tier = 0; if (e.barrel !== 0 && e.barrel !== 1) e.barrel = 0;   // V11.3: upgrade tier & twin-barrel state
                    this.applyArtilleryTier(e);
                }
                if (e.type === 'medictent') {
                    // V11.3: several patients at once + upgrade tier; the old single healTargetId becomes the first bed
                    if (e.tier === undefined || e.tier === null) e.tier = 0;
                    // V13: infection treatments — a tent from an older save starts fully stocked; saved counts are kept (clamped)
                    if (!(e.treatMax > 0)) { e.treatMax = MEDIC_TENT_TREATMENTS; e.treatCharges = MEDIC_TENT_TREATMENTS; e.treatCooldown = 0; }
                    e.treatMax = MEDIC_TENT_TREATMENTS;
                    e.treatCharges = Math.max(0, Math.min(e.treatMax, Math.floor(+e.treatCharges || 0)));
                    e.treatCooldown = Math.max(0, Math.min(UNIT_DEFS.medic.treatCooldown, +e.treatCooldown || 0));
                    if (!Array.isArray(e.healTargetIds)) e.healTargetIds = e.healTargetId && byId.has(e.healTargetId) ? [e.healTargetId] : [];
                    e.healTargetIds = e.healTargetIds.filter(id => byId.has(id));
                    const ms = this.medicTentSpec(e); e.healRate = ms.rate; e.healRadius = BUILDING_DEFS.medictent.healRadius;
                }
                if (e.type === 'housing' && (e.tier === undefined || e.tier === null)) e.tier = 0;   // V11.3
                if (e.type === 'silo' && (e.range === undefined || e.range === 0)) e.range = BUILDING_DEFS.silo.range;   // V11
                if (e.type === 'airbase') (e.storedHelis || []).concat(e.storedPlanes || []).forEach(a => { if (!Array.isArray(a.orders)) a.orders = []; if (a.autoPursue === undefined) a.autoPursue = false; this.initMagazine(a); });
            }
        }
        if (!this.endShown || typeof this.endShown !== 'object') this.endShown = { defeat: false, victory: false };
    }
});
