'use strict';
// Survivors (shelters, outposts, intel signals, escort & abilities) and the mercenary faction
defineGameMethods({
    // an estimated survivor intel signal near (tx, ty) pointing at a real shelter / outpost / rooftop camp
    addIntelSignal(tx, ty, refType, refId) {
        const flavors = ['DISTRESS BEACON', 'RADIO CHATTER', 'FLARE SIGHTING', 'DRONE THERMAL HIT', 'SOS GRAFFITI', 'GUNFIRE REPORT'];
        const callsigns = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL', 'INDIA', 'JULIET', 'KILO', 'LIMA', 'MIKE', 'NOVEMBER', 'OSCAR', 'PAPA'];
        const ang = Math.random() * Math.PI * 2;
        const off = 45 + Math.random() * 85;
        const n = this.survivorIntel.length;
        this.survivorIntel.push({
            id: n + 1, label: `SIGNAL ${callsigns[n % callsigns.length]}${n >= callsigns.length ? '-' + Math.floor(n / callsigns.length) : ''}`,
            x: tx + Math.cos(ang) * off, y: ty + Math.sin(ang) * off, radius: 170 + Math.random() * 30,
            trueX: tx, trueY: ty, refType, refId, status: 'unknown',
            flavor: flavors[Math.floor(Math.random() * flavors.length)], fade: 0
        });
    },

    // Survivor outpost at a tile (V14 world update: a fortified compound)
    createOutpostAt(sp) {
        const T = TILE_SIZE;
        const op = { id: this.nextEntityId++, name: sp.name, x: sp.c * T + T / 2, y: sp.r * T + T / 2, radius: 84, contacted: false, discovered: false, groupId: null };
        op.groupId = 'outpost_' + op.id;
        this.outposts.push(op);
        this.buildSurvivorCompound(op, sp);
        for (let i = 0; i < sp.militia; i++) {
            // defenders start on the firing positions (platforms first)
            const spot = op.spots && op.spots.length ? (op.spots.filter(s => s.plat).concat(op.spots.filter(s => !s.plat)))[i % op.spots.length] : null;
            const ang = (i / sp.militia) * Math.PI * 2 + 0.4;
            const m = this.createSurvivor('militia', spot ? spot.x : op.x + Math.cos(ang) * 36, spot ? spot.y : op.y + Math.sin(ang) * 36, op.groupId);
            m.state = 'guard'; m.outpostId = op.id; m.postX = m.x; m.postY = m.y;
        }
        sp.extras.forEach((type, i) => {
            const s2 = this.createSurvivor(type, op.x + (i - 0.5) * 12, op.y, op.groupId);
            s2.state = 'guard'; s2.outpostId = op.id; s2.postX = s2.x; s2.postY = s2.y;
        });
        return op;
    },

    // Contracts (owner checklist "Revamp Player Objectives": "Don't spawn the survivors first thing when a game starts"):
    // a new game places only the mercenary camps (and, via populateWorldEncounters, the mercenary settlements); survivors
    // arrive through RESCUE contracts (contracts.js) and, later on, roaming groups. The old start placement lives on in
    // placeStartingSurvivors() (tests / a future option).
    populateSurvivorsAndMercs() {
        const campSpots = (this.layout || STD_LAYOUTS.classic).camps;
        campSpots.forEach(sp => this.createMercCamp(sp));
        this.survivorIntel = [];
        this.populateWorldEncounters();
    },
    // the pre-contracts start: locked shelters, fortified outposts, intel signals (+ false leads), rooftop camps, the first
    // roaming groups and the prisoners of every mercenary site
    placeStartingSurvivors() {
        const T = TILE_SIZE;

        // ---- A. UNARMED SURVIVORS sealed inside locked rooms (door tile adjacent to a city building)
        const shelterSpots = (this.layout || STD_LAYOUTS.classic).shelters;   // V11: from the layout
        const shelters = [];
        shelterSpots.forEach(sp => {
            const t = this.findOpenTileNear(sp.c, sp.r, 2);
            if (!t) return;
            const sh = {
                id: this.nextEntityId++,
                category: 'shelter',
                faction: 'neutral',
                type: 'shelter',
                name: 'Locked Survivor Shelter',
                label: sp.label,
                x: t.c * T + T / 2,
                y: t.r * T + T / 2,
                radius: 16,
                occupants: this.rollShelterOccupants(sp.occupants),   // V14 (world update): 5-10 people per new shelter
                opened: false,
                unlockProgress: 0,
                unlockTime: 2.5,
                groupId: null
            };
            sh.groupId = 'shelter_' + sh.id;
            this.entities.push(sh);
            shelters.push(sh);
        });

        // ---- B. ARMED SURVIVORS holding fortified outposts
        const outpostSpots = (this.layout || STD_LAYOUTS.classic).outposts;
        // V14 (world update): every outpost is now a fortified compound (createOutpostAt)
        outpostSpots.forEach(sp => this.createOutpostAt(sp));

        // ---- D. ESTIMATED SURVIVOR INTEL (offset zones + false leads)
        this.generateSurvivorIntel(shelters);
        // ---- E. V14 (world update): rooftop survivors, roaming groups, prisoners
        this.gridBuilt = false;
        this.buildSpatialGrid();
        this.placeRoofCampsStandard(SURV_V14.roof.std);
        for (let k = 0; k < 2; k++) this.spawnRoamGroup('civ', this.findRoamSpawnTile('civ'));
        this.spawnRoamGroup('militia', this.findRoamSpawnTile('militia'));
        this.stockMercPrisoners();
        return shelters.length;
    },

    createSurvivor(type, x, y, groupId = null) {
        const def = SURVIVOR_DEFS[type];
        const s = {
            id: this.nextEntityId++,
            category: 'survivor',
            faction: 'survivor',
            isSurvivor: true,
            type,
            variant: Math.floor(Math.random() * 3),
            name: def.name,
            x, y,
            radius: def.radius,
            hp: def.hp,
            maxHp: def.hp,
            speed: def.speed,
            armed: !!def.armed,
            range: def.range || 0,
            damage: def.damage || 0,
            fireRate: def.fireRate || 1,
            splash: 0,
            weapon: def.weapon || null,
            angle: Math.random() * Math.PI * 2,
            cooldown: 0,
            muzzleFlash: 0,
            state: 'wait',
            followId: null,
            followAngle: Math.random() * Math.PI * 2,
            groupId,
            outpostId: null,
            postX: x,
            postY: y,
            joinCooldown: 0,
            abilityTimer: Math.random() * 0.5
        };
        this.entities.push(s);
        return s;
    },

    createMercCamp(sp) {
        const T = TILE_SIZE;
        const camp = {
            id: this.nextEntityId++,
            name: sp.name,
            x: sp.c * T + T / 2,
            y: sp.r * T + T / 2,
            radius: 290,
            maxMembers: sp.maxMembers,
            reinforceInterval: 40,
            reinforceTimer: 40,
            alertTimer: 0,
            alive: true,
            discovered: false,
            bunkerId: null,
            lootScrap: sp.lootScrap,
            lootFuel: sp.lootFuel
        };
        this.mercCamps.push(camp);

        // Stronghold in the center
        const bunker = this.createMercStructure('bunker', camp.x, camp.y, camp.id);
        camp.bunkerId = bunker.id;

        // Scrap barricade ring (Chebyshev radius 3) with four entrances
        for (let dr = -3; dr <= 3; dr++) {
            for (let dc = -3; dc <= 3; dc++) {
                if (Math.max(Math.abs(dc), Math.abs(dr)) !== 3) continue;
                if (dc === 0 || dr === 0) continue;
                const c = sp.c + dc, r = sp.r + dr;
                if (!this.isTileOpen(c, r)) continue;
                const wx = c * T + T / 2, wy = r * T + T / 2;
                if (!this.isSpotClearOfEntities(wx, wy, 20)) continue;
                this.createMercStructure('wall', wx, wy, camp.id);
            }
        }

        // Watchtowers on the inner corners
        const towerOffsets = [[2, -2], [-2, 2], [-2, -2], [2, 2]];
        for (let i = 0; i < sp.towers && i < towerOffsets.length; i++) {
            const t = this.findOpenTileNear(sp.c + towerOffsets[i][0], sp.r + towerOffsets[i][1], 1);
            if (t) this.createMercStructure('tower', t.c * T + T / 2, t.r * T + T / 2, camp.id);
        }

        // Garrison
        const roster = [];
        for (let i = 0; i < sp.gunners; i++) roster.push('gunner');
        for (let i = 0; i < sp.marksmen; i++) roster.push('marksman');
        for (let i = 0; i < sp.raiders; i++) roster.push('raider');
        roster.forEach((type, i) => {
            const ang = (i / roster.length) * Math.PI * 2;
            const rad = type === 'raider' ? 70 + Math.random() * 40 : 58;
            const px = camp.x + Math.cos(ang) * rad;
            const py = camp.y + Math.sin(ang) * rad;
            const tile = this.findOpenTileNear(Math.floor(px / T), Math.floor(py / T), 2);
            if (!tile) return;
            this.createMerc(type, tile.c * T + T / 2, tile.r * T + T / 2, camp.id);
        });
        return camp;
    },

    createMerc(type, x, y, campId) {
        const def = MERC_DEFS[type];
        const m = {
            id: this.nextEntityId++,
            category: 'merc',
            faction: 'merc',
            type,
            name: def.name,
            x, y,
            radius: def.radius,
            hp: def.hp,
            maxHp: def.hp,
            speed: def.speed,
            range: def.range,
            damage: def.damage,
            fireRate: def.fireRate,
            splash: 0,
            vision: def.vision,
            aggro: def.aggro,
            weapon: def.weapon,
            angle: Math.random() * Math.PI * 2,
            cooldown: Math.random() * def.fireRate,
            muzzleFlash: 0,
            campId,
            postX: x,
            postY: y,
            thinkTimer: Math.random() * 0.4,
            targetId: null
        };
        this.entities.push(m);
        return m;
    },

    createMercStructure(type, x, y, campId) {
        const def = MERC_STRUCT_DEFS[type];
        const s = {
            id: this.nextEntityId++,
            category: 'mercstruct',
            faction: 'merc',
            type,
            name: def.name,
            x, y,
            radius: def.radius,
            size: def.size,
            hp: def.hp,
            maxHp: def.hp,
            range: def.range || 0,
            damage: def.damage || 0,
            fireRate: def.fireRate || 0,
            splash: 0,
            weapon: def.weapon || null,
            angle: Math.random() * Math.PI * 2,
            cooldown: 0,
            muzzleFlash: 0,
            campId
        };
        this.entities.push(s);
        return s;
    },

    generateSurvivorIntel(shelters) {
        const sigs = [];
        const flavors = ['DISTRESS BEACON', 'RADIO CHATTER', 'FLARE SIGHTING', 'DRONE THERMAL HIT', 'SOS GRAFFITI', 'GUNFIRE REPORT'];
        const addSignal = (tx, ty, refType, refId) => {
            const ang = Math.random() * Math.PI * 2;
            const off = 45 + Math.random() * 85;
            sigs.push({
                x: Math.max(160, Math.min(MAP_WIDTH - 160, tx + Math.cos(ang) * off)),
                y: Math.max(120, Math.min(MAP_HEIGHT - 160, ty + Math.sin(ang) * off)),
                radius: 170 + Math.random() * 30,
                trueX: tx, trueY: ty,
                refType, refId,
                status: 'unknown',
                flavor: flavors[Math.floor(Math.random() * flavors.length)],
                fade: 0
            });
        };
        shelters.forEach(sh => addSignal(sh.x, sh.y, 'shelter', sh.id));
        this.outposts.forEach(op => addSignal(op.x, op.y, 'outpost', op.id));
        // False leads — intel is an estimate, not a guarantee
        // V14 fix: these classic tiles fall on the New Jersey island in the nyc4 world — nobody lives out there, so with
        // the island the leads move with New York (the same place in the nyc3 design, NJ_SECTOR.dx / dy)
        const nj = this.njLayout ? this.njLayout() : null;
        // (and then the nearest open New York land tile — those classic tiles are river in the nyc3 design; no RNG used)
        const nyLand = (c, r) => { const L = this.layout; for (let k = 0; k <= 40; k++) for (let dr = -k; dr <= k; dr++) for (let dc = -k; dc <= k; dc++) { if (Math.max(Math.abs(dr), Math.abs(dc)) !== k) continue; const cc = c + dc, rr = r + dr; if (L.land(cc, rr) && this.isTileOpen(cc, rr) && !this.inNjTile(cc, rr)) return [cc * TILE_SIZE + 16, rr * TILE_SIZE + 16]; } return [c * TILE_SIZE, r * TILE_SIZE]; };
        const lead = (c, r) => (nj ? nyLand(c + NJ_SECTOR.dx, r + NJ_SECTOR.dy) : [c * TILE_SIZE, r * TILE_SIZE]);
        addSignal(...lead(41, 37), null, null);
        addSignal(...lead(81, 55), null, null);
        if (nj) for (let i = sigs.length - 1; i >= 0; i--) if (this.inNjSector(sigs[i].x, sigs[i].y, 6) || this.inNjSector(sigs[i].trueX, sigs[i].trueY, 6)) sigs.splice(i, 1);

        // Shuffle so signal order/label never reveals which leads are real
        for (let i = sigs.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [sigs[i], sigs[j]] = [sigs[j], sigs[i]];
        }
        const callsigns = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL'];
        sigs.forEach((s, i) => { s.id = i + 1; s.label = `SIGNAL ${callsigns[i] || i + 1}`; });
        this.survivorIntel = sigs;
    },

    getSurvivorPopBonus() {
        return this.rescued.civilian + this.rescued.medic + this.rescued.mechanic + this.rescued.militia;
    },

    // ========================================================================
    // UPDATE 2: HOSTILE MERCENARY AI
    // ========================================================================
    updateMerc(m, dt) {
        if (m.vtype) this.mercVehicleTick(m, dt);   // V14 (world update): armoured cars burn fuel, rearm / refuel at home
        if (m.raid && this.updateRaider(m, dt)) return;   // V14 (world update): a departed raider
        if (m.robbery && this.updateRobber(m, dt)) return;   // Random events: a train robber / the getaway truck
        const camp = this.mercCamps.find(c => c.id === m.campId);
        const homeX = camp ? camp.x : m.postX;
        const homeY = camp ? camp.y : m.postY;
        const alerted = camp && camp.alertTimer > 0;
        // Update 4: with the 10x infestation, calm bandits hold their walls (still shooting anything in range);
        // they only push far out when the camp is under attack.
        const leash = camp ? camp.radius * (alerted ? 2.2 : 1.15) : 420;

        m.thinkTimer -= dt;
        if (m.thinkTimer <= 0) {
            m.thinkTimer = 0.3 + Math.random() * 0.2;
            const aggro = alerted ? Math.max(m.aggro, 400) : m.aggro;
            let t = this.findNearestHostile(m, aggro);
            // Bandits defend their turf — they won't chase targets far outside their territory
            if (t && Math.hypot(t.x - homeX, t.y - homeY) > leash) t = null;
            m.targetId = t ? t.id : null;

            // Raiders patrol inside the walls when nothing is around
            if (!t && m.type === 'raider' && !m.patrol && camp && Math.random() < 0.06) {
                const ang = Math.random() * Math.PI * 2;
                const rad = 30 + Math.random() * camp.radius * 0.4;
                const tile = this.findOpenTileNear(
                    Math.floor((camp.x + Math.cos(ang) * rad) / TILE_SIZE),
                    Math.floor((camp.y + Math.sin(ang) * rad) / TILE_SIZE), 1);
                if (tile) {
                    m.postX = tile.c * TILE_SIZE + TILE_SIZE / 2;
                    m.postY = tile.r * TILE_SIZE + TILE_SIZE / 2;
                }
            }
        }

        const target = m.targetId ? this.getEntityById(m.targetId) : null;
        if (target) {
            const dist = Math.hypot(target.x - m.x, target.y - m.y);
            // Update 10: a wall between bandit and target blocks the shot — the bandit moves instead
            if (dist <= m.range + (target.radius || 0) * 0.5 && this.hasFireLine(m, target)) {
                this.mercFireAt(m, target);   // V11.3: aimed at the target (never the turret on a wall by accident); V14: car ammunition
            } else if (Math.hypot(m.x - homeX, m.y - homeY) < leash) {
                this.moveEntityToward(m, target.x, target.y, dt);
            } else {
                m.targetId = null;
            }
            return;
        }

        // Regroup at post / slow patrol
        if (m.patrol) {   // V14 (world update): community patrols walk the outside of the walls
            const p = m.patrol.pts[m.patrol.i];
            if (Math.hypot(p.x - m.x, p.y - m.y) < 28) m.patrol.i = (m.patrol.i + 1) % m.patrol.pts.length;
            m.postX = m.patrol.pts[m.patrol.i].x; m.postY = m.patrol.pts[m.patrol.i].y;
        }
        if (m.hp < m.maxHp && !m.vtype) m.hp = Math.min(m.maxHp, m.hp + 1.0 * dt);
        if (Math.hypot(m.postX - m.x, m.postY - m.y) > 10) {
            this.moveEntityToward(m, m.postX, m.postY, m.type === 'raider' ? dt * 0.6 : dt);
        }
    },

    updateMercStructure(s, dt) {
        if (s.samSite) { this.updateSamSite(s, dt); return; }   // V14 (New Jersey Sector): radar lock & missile launches
        if (s.type !== 'tower' && s.type !== 'mturret') return;   // V14 (world update): + settlement gun emplacements
        s.elevated = true;   // Update 10: the bandit watchtower fires from height
        const target = this.findNearestHostile(s, s.range);
        if (target) {
            s.angle = Math.atan2(target.y - s.y, target.x - s.x);
            if (s.cooldown <= 0) {
                s.cooldown = s.fireRate;
                s.muzzleFlash = 0.06;
                s.recoilAt = this.elapsedTime;   // Update 10.1: tower LMG recoil animation
                this.fireProjectile(s, target.x, target.y, s.weapon);
            }
        }
    },

    updateMercCamps(dt) {
        for (const camp of this.mercCamps) {
            if (camp.alertTimer > 0) camp.alertTimer = Math.max(0, camp.alertTimer - dt);

            if (!camp.discovered) {
                const tc = Math.floor(camp.x / TILE_SIZE);
                const tr = Math.floor(camp.y / TILE_SIZE);
                if (this.fog[tr] && this.fog[tr][tc] > 0) {
                    camp.discovered = true;
                    sfx.playRadioAck('alert');
                    this.showRadio(`☠ HOSTILE MERCENARY TERRITORY SPOTTED: ${camp.name.toUpperCase()} — FORTIFIED & HEAVILY ARMED.`);
                }
            }

            if (!camp.alive) continue;
            camp.reinforceTimer -= dt;
            if (camp.reinforceTimer <= 0) {
                camp.reinforceTimer = camp.reinforceInterval;
                const bunker = this.entities.find(e => e.id === camp.bunkerId);
                if (!bunker) continue;
                const members = this.entities.filter(e => e.category === 'merc' && e.campId === camp.id).length;
                if (members < camp.maxMembers) {
                    const type = Math.random() < 0.25 ? 'gunner' : 'raider';
                    const ang = Math.random() * Math.PI * 2;
                    const tile = this.findOpenTileNear(
                        Math.floor((bunker.x + Math.cos(ang) * (bunker.radius + 20)) / TILE_SIZE),
                        Math.floor((bunker.y + Math.sin(ang) * (bunker.radius + 20)) / TILE_SIZE), 2);
                    if (tile) this.createMerc(type, tile.c * TILE_SIZE + TILE_SIZE / 2, tile.r * TILE_SIZE + TILE_SIZE / 2, camp.id);
                }
            }
        }
    },

    onMercStrongholdDestroyed(bunker, byPlayer) {
        const camp = this.mercCamps.find(c => c.id === bunker.campId);
        if (!camp) return;
        camp.alive = false;
        this.spawnExplosion(bunker.x, bunker.y, 56, 'building', { quiet: true, noDecal: true });   // V13: pixel-art blast (was an expanding ring)
        this.decals.push({ x: bunker.x, y: bunker.y, radius: 40, color: 'rgba(10, 12, 15, 0.7)' });
        // The gang's stockpile spills out as a recoverable supply cache
        this.entities.push({
            id: this.nextEntityId++,
            category: 'crate',
            faction: 'neutral',
            type: 'crate',
            name: 'Bandit Stockpile Cache',
            x: bunker.x,
            y: bunker.y + 6,
            radius: 12,
            scrapValue: camp.lootScrap,
            fuelValue: camp.lootFuel
        });
        if (!byPlayer && !this.isEntityVisible(bunker)) return; // unseen — the player learns of it when they look
        sfx.playRadioAck('liberate');
        this.showRadio(byPlayer
            ? `☠ ${camp.name.toUpperCase()} STRONGHOLD DESTROYED — NO MORE REINFORCEMENTS. RECOVER THEIR STOCKPILE (+${camp.lootScrap} SCRAP, +${camp.lootFuel} FUEL)!`
            : `☠ ${camp.name.toUpperCase()} STRONGHOLD HAS FALLEN — ITS STOCKPILE IS UP FOR GRABS.`);
    },

    // ========================================================================
    // UPDATE 2: SURVIVOR AI, RESCUE, ESCORT, TRANSPORT & DELIVERY
    // ========================================================================
    openShelter(sh, rescuer) {
        sh.opened = true;
        sh.unlockProgress = sh.unlockTime;
        const n = sh.occupants.length;
        const baseAng = Math.atan2(rescuer.y - sh.y, rescuer.x - sh.x);
        const spots = this.shelterSpawnSpots(sh, n, baseAng);   // V14 (world update): separate, valid, non-overlapping exits
        sh.occupants.forEach((type, i) => {
            // Update 3: rescued survivors become independent player-owned units (they do NOT follow the rescuer)
            const u = this.createUnit('surv_' + type, spots[i].x, spots[i].y);
            u.groupId = sh.groupId;
            u.angle = spots[i].a;
            if (sh.contractId) this.ctGrace(u);   // owner request (contracts fixes): a short grace for a contract shelter's people
        });
        sh.occupants = [];
        sfx.playGateToggle(true);
        sfx.playRadioAck('liberate');
        this.spawnImpactParticles(sh.x, sh.y, '#56d4dd', 14);
        this.showRadio(`🚪 SHELTER BREACHED — ${n} SURVIVOR(S) FROM ${sh.label.toUpperCase()} JOIN YOUR COMMAND. SELECT THEM & USE RETURN TO HQ [R] NEAR BASE.`);
        this.recalcPopulation();
        if (this.selectedIds.has(sh.id)) this.updateSelectionUI();
    },

    // Update 3: armed outpost survivors join the player's command on first contact
    convertOutpostSurvivors(op) {
        const members = this.entities.filter(e => e.category === 'survivor' && e.groupId === op.groupId);
        members.forEach(m => {
            const u = this.createUnit('surv_' + m.type, m.x, m.y);
            u.groupId = op.groupId;
            u.angle = m.angle;
            u.hp = Math.max(1, Math.round(u.maxHp * (m.hp / m.maxHp)));
            if (m.infected) {
                u.infected = true;
                u.infectionTimer = m.infectionTimer;
            }
            // Militia keep defending their barricades until you give them orders
            if (u.armed) u.holdPosition = true;
            if (m.ctHold) this.ctGrace(u);   // owner request (contracts fixes): a short grace after a contract contact
            this.removeEntityQuiet(m);
        });
        this.recalcPopulation();
        return members.length;
    },

    deliverSurvivor(s, x, y) {
        this.survivorsRescued++;
        this.ctNoteDelivered(s);   // owner request (contracts update 2): a rescue contract counts everyone who joins the HQ
        this.depositIncome(x, y, 25, 0);   // V13: into storage
        let msg;
        const kind = String(s.type).replace('surv_', '');
        if (kind === 'militia') {
            if (this.popUsed + UNIT_DEFS.rifleman.pop <= this.popMax) {
                const u = this.createUnit('rifleman', x + (Math.random() - 0.5) * 20, y + (Math.random() - 0.5) * 20);
                u.name = 'Enlisted Militia Rifleman';
                this.rescued.enlisted++;
                msg = 'ARMED MILITIA ENLISTED AS AN ASSAULT RIFLEMAN!';
            } else {
                this.rescued.militia++;
                msg = 'MILITIA VOLUNTEER JOINED BASE SUPPORT (+1 POP) — COMMAND LIMIT FULL FOR ENLISTMENT.';
            }
        } else {
            this.rescued[kind] = (this.rescued[kind] || 0) + 1;
            msg = kind === 'medic' ? 'FIELD MEDIC JOINED HQ TRIAGE (+1 POP, INFANTRY REGEN NEAR HQ).' :
                  (kind === 'mechanic' ? `MECHANIC JOINED THE MOTOR CREW (+1 POP, COLLECTORS +${Math.round((this.getCollectorYieldMult() - 1) * 100)}%).` :
                  'CIVILIAN JOINED BASE SUPPORT STAFF (+1 POP).');
        }
        this.particles.push({
            x, y: y - 14, vy: -20,
            text: '+SURVIVOR RESCUED', color: '#56d4dd', life: 1.5, maxLife: 1.5
        });
        sfx.playRadioAck('liberate');
        this.showRadio(`🏠 SURVIVOR DELIVERED (+25 SCRAP): ${msg}`);
        this.recalcPopulation();
        this.updateSurvivorPillTooltip();
    },

    updateSurvivorPillTooltip() {
        const pill = document.getElementById('pill-survivors');
        if (!pill) return;
        const r = this.rescued;
        pill.title = `Survivors rescued: ${this.survivorsRescued} | Lost: ${this.survivorsLost}\n` +
            `Support staff +${this.getSurvivorPopBonus()} Pop | Mechanics: Collectors +${Math.round((this.getCollectorYieldMult() - 1) * 100)}%\n` +
            `Medics: HQ triage ${Math.min(6, r.medic * 1.5).toFixed(1)} HP/s | Militia enlisted: ${r.enlisted}`;
    },

    updateSurvivorLogistics(dt) {
        this._baseBlds = this.entities.filter(e =>
            e.faction === 'player' && e.category === 'building' && (e.type === 'hq' || e.type === 'barracks' || e.type === 'battalionhq'));

        // Update 3: no automatic drop-offs — survivors are delivered only via the player's RETURN TO HQ order

        // HQ triage from rescued medics
        this.triageTimer -= dt;
        if (this.triageTimer <= 0) {
            this.triageTimer = 1.0;
            if (this.rescued.medic > 0) {
                const heal = Math.min(6, this.rescued.medic * 1.5);
                const hqs = this._baseBlds.filter(b => b.type === 'hq');
                for (const e of this.entities) {
                    if (e.faction !== 'player' || e.category !== 'unit' || e.hp >= e.maxHp) continue;
                    if (hqs.some(h => Math.hypot(h.x - e.x, h.y - e.y) <= 380)) {
                        e.hp = Math.min(e.maxHp, e.hp + heal);
                        if (Math.random() < 0.3) this.particles.push({ x: e.x, y: e.y - 12, vy: -14, text: '+', color: '#7ee787', life: 0.6, maxLife: 0.6 });
                    }
                }
            }
        }
    },

    runSurvivorAbilities(s, dt) {
        // Medics patch up nearby troops & survivors; mechanics patch nearby vehicles
        // (works for outpost survivors and for rescued survivor units: 'surv_medic' / 'surv_mechanic')
        const kind = String(s.type).replace('surv_', '');
        if (kind === 'medic' || kind === 'mechanic') {
            s.abilityTimer -= dt;
            if (s.abilityTimer <= 0) {
                s.abilityTimer = 0.5;
                for (const e of this.entities) {
                    if (e === s || typeof e.hp !== 'number' || e.hp >= e.maxHp) continue;
                    const ok = kind === 'medic'
                        ? ((e.faction === 'player' && e.category === 'unit') || e.category === 'survivor')
                        : (e.faction === 'player' && e.category === 'vehicle');
                    if (!ok || Math.hypot(e.x - s.x, e.y - s.y) > 80) continue;
                    e.hp = Math.min(e.maxHp, e.hp + (kind === 'medic' ? 4 : 6));
                    if (Math.random() < 0.35) {
                        this.particles.push({ x: e.x, y: e.y - 10, vy: -16, text: '+', color: s.type === 'medic' ? '#7ee787' : '#58a6ff', life: 0.6, maxLife: 0.6 });
                    }
                }
            }
        }
        // Armed survivors defend themselves against zombies and bandits
        if (s.armed) {
            const t = this.findNearestHostile(s, s.range);
            if (t) {
                s.angle = Math.atan2(t.y - s.y, t.x - s.x);
                if (s.cooldown <= 0) {
                    s.cooldown = s.fireRate;
                    s.muzzleFlash = 0.06;
                    s.recoilAt = this.elapsedTime;   // Update 10.1
                    this.fireProjectile(s, t.x, t.y, s.weapon);
                }
            }
        }
    },

    updateSurvivor(s, dt) {
        if (s.captive) return;   // V14 (prisoners): held in a mercenary pen until freed (merc-prisoners.js)
        if (s.convoy) { this.updateConvoyVehicle(s, dt); return; }   // Contracts: a government convoy vehicle (escort contract)
        // V14 (world update): compound defenders and roaming groups think as a group
        if (s.outpostId && this.updateCompoundDefender(s, dt)) return;
        if (s.rgroup && this.updateRoamMember(s, dt)) return;
        // Update 3: only un-contacted outpost defenders remain in the 'survivor' faction.
        // They hold their fortified post and defend themselves until your forces make contact.
        this.runSurvivorAbilities(s, dt);
        if (s.hp < s.maxHp) s.hp = Math.min(s.maxHp, s.hp + 1.2 * dt);
        if (Math.hypot(s.postX - s.x, s.postY - s.y) > 8) {
            this.moveEntityToward(s, s.postX, s.postY, dt);
        }
    },

    countGroupMembers(groupId) {
        let n = 0;
        for (const e of this.entities) {
            if (e.groupId === groupId && e.category !== 'zombie') n++;
            if (e.category === 'vehicle' && e.passengers) n += e.passengers.filter(p => p.groupId === groupId).length;
        }
        return n;
    },

    updateSurvivorIntel() {
        // Outpost first contact
        for (const op of this.outposts) {
            if (!op.discovered) {
                const tc = Math.floor(op.x / TILE_SIZE);
                const tr = Math.floor(op.y / TILE_SIZE);
                if (this.fog[tr] && this.fog[tr][tc] > 0) op.discovered = true;
            }
            if (!op.contacted && this.findNearestPlayerMobile(op.x, op.y, 210)) {
                op.contacted = true;
                const joined = this.convertOutpostSurvivors(op);
                if (joined > 0) {
                    sfx.playRadioAck('liberate');
                    this.showRadio(`📻 CONTACT: ${joined} ARMED SURVIVORS AT ${op.name.toUpperCase()} JOIN YOUR COMMAND — SELECT & CONTROL THEM; RETURN TO HQ [R] NEAR BASE.`);
                    this.updateSelectionUI();
                }
            }
        }

        for (let i = this.survivorIntel.length - 1; i >= 0; i--) {
            const sig = this.survivorIntel[i];
            if (sig.status === 'false') {
                sig.fade -= 0.5;
                if (sig.fade <= 0) this.survivorIntel.splice(i, 1);
                continue;
            }
            if (sig.status === 'unknown') {
                if (sig.refType) {
                    if (this.isWorldPointVisible(sig.trueX, sig.trueY)) {
                        sig.status = 'confirmed';
                        sfx.playRadioAck('confirm');
                        this.showRadio(`📡 ${sig.label} CONFIRMED — SURVIVORS SPOTTED!`);
                    }
                } else if (this.findNearestPlayerMobile(sig.x, sig.y, 95)) {
                    sig.status = 'false';
                    sig.fade = 4;
                    this.showRadio(`📡 ${sig.label}: NOTHING HERE — SIGNAL LOST (FALSE LEAD).`);
                }
                continue;
            }
            if (sig.status === 'confirmed') {
                if (sig.refType === 'shelter') {
                    const sh = this.entities.find(e => e.id === sig.refId);
                    // Update 3: signal resolved once the survivors are rescued into your command
                    if (!sh || sh.opened) this.survivorIntel.splice(i, 1);
                } else if (sig.refType === 'outpost') {
                    const op = this.outposts.find(o => o.id === sig.refId);
                    if (!op || op.contacted || this.countGroupMembers(op.groupId) === 0) this.survivorIntel.splice(i, 1);
                } else if (sig.refType === 'roofcamp') {   // V14 (world update)
                    const rc = this.roofCampById(sig.refId);
                    if (!rc || rc.contacted) this.survivorIntel.splice(i, 1);
                }
            }
        }
    }
});
