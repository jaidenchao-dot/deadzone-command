'use strict';
// Entity factories (units, vehicles, buildings, hives, zombies, abandoned cars) and quiet removal
defineGameMethods({
    createUnit(type, x, y) {
        const def = UNIT_DEFS[type];
        const hpMult = this.upgrades.armor ? 1.25 : 1.0;
        const dmgMult = this.upgrades.ballistics ? 1.25 : 1.0;
        const u = {
            id: this.nextEntityId++,
            category: 'unit',
            faction: 'player',
            type,
            name: def.name,
            x, y,
            radius: 10,
            hp: Math.round(def.hp * hpMult),
            maxHp: Math.round(def.hp * hpMult),
            speed: def.speed,
            range: def.range,
            damage: Math.round(def.damage * dmgMult),
            fireRate: def.fireRate,
            splash: def.splash || 0,
            vision: def.vision,
            weapon: def.weapon,
            angle: -Math.PI / 4,
            cooldown: 0,
            state: 'idle',
            holdPosition: false,
            targetPos: null,
            targetId: null,
            muzzleFlash: 0,
            // Update 10: command queue, Auto Pursue (off by default), Strict Targeting
            orders: [],
            autoPursue: false,
            strictTargetId: null,
            itemIds: []          // V11: special items carried (ids of records in game.specialItems)
        };
        if (def.unarmed) u.unarmed = true;
        if (type === 'fooddelivery') { u.foodCargo = 0; u.zone = null; u.fd = { job: null, status: 'NO ZONE', scan: 0 }; }
        if (def.treatCharges) {
            u.treatCharges = def.treatCharges;
            u.treatMax = def.treatCharges;
            u.treatCooldown = 0;
        }
        if (def.isSurvivorUnit) {
            u.isSurvivor = true;
            u.armed = !!def.armed;
            u.unarmed = !!def.unarmed;
            u.variant = Math.floor(Math.random() * 3);
            u.abilityTimer = Math.random() * 0.5;
        }
        this.initLogistics(u);
        this.initMagazine(u);
        if (type === 'commander') this.commanderStartRank(u);   // owner request (V15 fixes): a Field Commander starts as a Veteran
        this.entities.push(u);
        return u;
    },

    // Humvee crew update: `opts.noCrew` = without the built-in crew member (abandoned / wrecked hulls)
    createVehicle(type, x, y, opts = null) {
        const def = VEHICLE_DEFS[type];
        const hpMult = this.upgrades.armor ? 1.25 : 1.0;
        const dmgMult = this.upgrades.ballistics ? 1.25 : 1.0;
        const v = {
            id: this.nextEntityId++,
            category: 'vehicle',
            faction: 'player',
            type,
            name: def.name,
            x, y,
            radius: def.radius,
            hp: Math.round(def.hp * hpMult),
            maxHp: Math.round(def.hp * hpMult),
            speed: def.speed,
            range: def.range,
            damage: Math.round(def.damage * dmgMult),
            fireRate: def.fireRate,
            splash: def.splash || 0,
            vision: def.vision,
            weapon: def.weapon,
            capacity: def.capacity,
            passengers: [],
            firingPorts: !!def.firingPorts,
            isAir: !!def.isAir,
            crushesZombies: !!def.crushesZombies,
            hasRotor: !!def.hasRotor,
            civilian: !!def.civilian,
            unarmed: !!def.civilian || !!def.supply || !!def.unarmed,
            agroRange: def.agroRange || 0,
            burstLeft: 0,
            burstTimer: 0,
            burstTarget: null,
            angle: -Math.PI / 4,
            cooldown: 0,
            portCooldown: 0,
            rotorAngle: 0,
            state: 'idle',
            holdPosition: false,
            targetPos: null,
            targetId: null,
            muzzleFlash: 0,
            // Update 10
            orders: [],
            autoPursue: false,
            strictTargetId: null
        };
        v.itemIds = [];                                   // V11: special items carried
        if (def.turret) v.turretAngle = v.angle;        // independent turret starts in line with the hull
        if (def.isAir && !def.hasRotor) v.bank = 0;      // fixed-wing banking
        this.initLogistics(v);
        this.initMagazine(v);
        if (type === 'bomber') this.initBomber(v, true);   // V13: payload (Default, factory load), altitude 5,000m, Auto Drop
        if (type === 'humvee') v.windowsDown = false;      // Humvee crew update: COMBAT MODE off (windows up = full armour)
        this.entities.push(v);
        if (def.crew && !(opts && opts.noCrew)) this.crewNewVehicle(v);   // Humvee crew update: one soldier aboard (the roof gunner)
        return v;
    },

    createBuilding(type, x, y, instant = true, rotation = 0) {
        const def = BUILDING_DEFS[type];
        const hpMult = this.upgrades.armor ? 1.25 : 1.0;
        const dmgMult = this.upgrades.ballistics ? 1.25 : 1.0;
        const bld = {
            id: this.nextEntityId++,
            category: 'building',
            faction: 'player',
            type,
            name: def.name,
            x, y,
            size: def.size,
            rotation: rotation % 4,
            radius: (def.size * TILE_SIZE) * 0.45,
            hp: Math.round((instant ? def.hp : def.hp * 0.4) * hpMult),
            maxHp: Math.round(def.hp * hpMult),
            vision: def.vision,
            range: def.range || 0,
            damage: Math.round((def.damage || 0) * dmgMult),
            fireRate: def.fireRate || 0,
            splash: def.splash || 0,
            cooldown: 0,
            angle: (rotation % 4) * (Math.PI / 2) - Math.PI / 4,
            queue: [],
            rallyPoint: null,
            isOpen: false,
            manualGateState: null,
            level: 1,
            depotId: null,
            scrapRate: 0,
            fuelRate: 0,
            harvestTimer: 0,
            bombardTarget: null,
            bombardLoop: false,
            missileCooldown: 0,
            missileMaxCooldown: 45,
            muzzleFlash: 0
        };
        if (type === 'airbase') { bld.storedHelis = []; bld.storedPlanes = []; }
        if (type === 'trainingcenter') { bld.passengers = []; bld.trnGoal = 6; bld.trnAuto = true; bld.trnPaused = false; }   // owner request (V15 additions): trainees inside
        if (type === 'droidstation') this.initDroidStation(bld);                       // owner request (V15): droid patrol settings
        if (type === 'medictent') { bld.healRadius = def.healRadius; bld.healRate = def.healRate; bld.healTargetId = null; bld.healTargetIds = []; bld.tier = 0;
            bld.treatCharges = MEDIC_TENT_TREATMENTS; bld.treatMax = MEDIC_TENT_TREATMENTS; bld.treatCooldown = 0; }   // V13: infection cures (Medic rules)   // V11.3: several patients, upgrade tier
        // Update 10: fortifications & observation posts
        if (type === 'wall') { bld.occupants = []; bld.mountedTurret = null; bld.orient = (rotation % 2) ? 'v' : 'h'; bld.tier = 0; }   // V11.2: upgrade tier
        if (type === 'gate') bld.tier = 0;                 // V11.3: gate upgrade tier (GATE_UPGRADES)
        if (type === 'housing') bld.tier = 0;              // V11.3: Barracks Housing capacity upgrades
        if (type === 'storage') { bld.tier = 0; bld.res = { scrap: 0, fuel: 0 }; }   // V13 (resource storage): depot inventory & capacity tier
        if (type === 'hq') bld.res = { scrap: 0, fuel: 0 };                          // V13 (resource storage): the Command Center's built-in store
        if (type === 'supplydepot') { bld.tier = 0; bld.sup = 0; }                    // owner request (V15 supply economy): supply store & capacity tier
        if (type === 'supplyfactory') bld.sup = 0;
        if (type === 'housing') bld.passengers = [];                                  // owner request (V15): troops resting inside
        if (type === 'turret') { bld.mountedOn = null; this.initMagazine(bld); }
        if (type === 'artillery') { bld.holdFire = false; bld.tier = 0; bld.barrel = 0; }   // V11: Hold Fire toggle; V11.3: upgrade tier & next barrel of the twin mount
        if (def.elevated) bld.elevated = true;
        this.entities.push(bld);
        if (type === 'hq') this.initHqStorage(bld);   // takes the starting stock assigned before the HQ existed
        if (type === 'storage' || type === 'hq' || type === 'supplydepot') this.resMarkDirty();
        return bld;
    },

    createHive(x, y, hiveType = 'hive_subway', customName = null) {
        const arch = HIVE_ARCHETYPES[hiveType] || HIVE_ARCHETYPES.hive_subway;
        const hive = {
            id: this.nextEntityId++,
            category: 'hive',
            faction: 'zombie',
            type: hiveType,
            name: customName || arch.name,
            desc: arch.desc,
            x, y,
            radius: arch.radius,
            hp: arch.hp,
            maxHp: arch.hp,
            spawnInterval: arch.spawnInterval,
            spawnPool: arch.spawnPool,
            spawnTimer: 8 + Math.random() * 6
        };
        this.entities.push(hive);

        // Guard zombies clustered around the hive (Update 4: 25 guards in rings, was 5)
        for (let i = 0; i < 5 * ZOMBIE_POP_MULT / 2; i++) {
            const ring = Math.floor(i / 8);
            const ang = (i / 8) * Math.PI * 2 + ring * 0.4;
            const gx = x + Math.cos(ang) * (arch.radius + 22 + ring * 24);
            const gy = y + Math.sin(ang) * (arch.radius + 22 + ring * 24);
            const tc = Math.floor(gx / TILE_SIZE);
            const tr = Math.floor(gy / TILE_SIZE);
            if (this.blockedGrid[tr] && !this.blockedGrid[tr][tc]) {
                const zType = this.strainType(arch.spawnPool[i % arch.spawnPool.length]);   // Infected strains
                this.createZombie(zType, gx, gy, false);
            }
        }
        return hive;
    },

    createZombie(type, x, y, targetHq = false) {
        const def = ZOMBIE_DEFS[type];
        const z = {
            id: this.nextEntityId++,
            category: 'zombie',
            faction: 'zombie',
            type,
            name: def.name,
            x, y,
            radius: def.radius,
            hp: def.hp,
            maxHp: def.hp,
            speed: def.speed,
            damage: def.damage,
            range: def.range,
            fireRate: def.fireRate,
            splash: def.splash || 0,
            scrapReward: def.scrapReward,
            angle: Math.random() * Math.PI * 2,
            cooldown: 0,
            attackHq: targetHq,
            variant: Math.floor(Math.random() * 3)   // Update 10.1: one of three palette variants
        };
        this.entities.push(z);
        return z;
    },

    // V11.2: a starting vehicle on the first offset from the HQ that is open ground and clear of the other starters
    createStartVehicle(type, hqX, hqY, offsets) {
        const pad = (VEHICLE_DEFS[type].radius || 18) + 6;
        for (const [dx, dy] of offsets) {
            const x = hqX + dx, y = hqY + dy;
            if (!this.isTileOpen(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE))) continue;
            if (!this.isSpotClearOfEntities(x, y, pad)) continue;
            return this.createVehicle(type, x, y);
        }
        const [dx, dy] = offsets[0];
        const spot = this.findEjectSpot({ x: hqX + dx, y: hqY + dy, radius: 20 }, [], 0);
        return this.createVehicle(type, spot.x, spot.y);
    },

    createAbandonedVehicle(type, x, y, angle) {
        const v = this.createVehicle(type, x, y, { noCrew: true });
        v.faction = 'neutral';
        v.abandoned = true;
        v.angle = angle;
        // Weathered, not pristine
        v.hp = Math.round(v.maxHp * (0.55 + Math.random() * 0.35));
        return v;
    },

    placeAbandonedVehicles() {
        const T = TILE_SIZE;
        const L = this.layout || STD_LAYOUTS.classic;
        const spots = L.abandoned;   // V11: from the layout
        spots.forEach(([c, r, type]) => {
            const t = this.findOpenTileNear(c, r, 2);
            if (!t) return;
            const x = t.c * T + T / 2 + (Math.random() - 0.5) * 10;
            const y = t.r * T + T / 2 + (Math.random() - 0.5) * 10;
            if (!this.isSpotClearOfEntities(x, y, 24)) return;
            // Parked askew across lanes, as if left in a hurry
            const onAvenue = L.avenues.some(([a, b]) => t.c >= a && t.c <= b);
            const angle = (onAvenue ? Math.PI / 2 : 0) + (Math.random() - 0.5) * 0.9 + (Math.random() < 0.5 ? Math.PI : 0);
            this.createAbandonedVehicle(type, x, y, angle);
        });
        // V11.2: a few cars left on the bridge decks (nyc2 layout) — outer lanes only, so every deck keeps a clear lane;
        // same abandoned-vehicle behaviour as the street cars (neutral, boardable, remembered under fog)
        for (const car of (L.bridgeCars || [])) {
            if ((this.terrain[car.r] || [])[car.c] !== 'bridge' || !this.isTileOpen(car.c, car.r)) continue;
            const x = car.c * T + T / 2 + (Math.random() - 0.5) * 6, y = car.r * T + T / 2 + (Math.random() - 0.5) * 6;
            if (!this.isSpotClearOfEntities(x, y, 20)) continue;
            this.createAbandonedVehicle(car.type, x, y, car.angle);
        }
    },

    removeEntityQuiet(ent) {
        const idx = this.entities.indexOf(ent);
        if (idx !== -1) this.entities.splice(idx, 1);
        ent._removed = true;
        this.selectedIds.delete(ent.id);
    }
});
