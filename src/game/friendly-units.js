'use strict';
// Player unit & vehicle AI (the per-frame update for every friendly mobile) and weapon firing
defineGameMethods({
    // Update 4: weapons with salvo bursts (rocket artillery) fire the remaining rockets over a short interval
    fireWeapon(ent, tx, ty) {
        // Update 5: a weapon only fires while its own ammunition type lasts
        if (!this.hasAmmo(ent)) {
            ent.muzzleFlash = 0;
            this.onOutOfAmmo(ent);
            return false;
        }
        this.useAmmo(ent, ent.ammoType);
        // Update 10: the round leaves the magazine (an empty magazine starts the reload)
        this.spendMagRound(ent);
        // Update 5: starving soldiers can't aim straight
        if (ent.food !== undefined && ent.food <= 0) {
            tx += (Math.random() - 0.5) * 90;
            ty += (Math.random() - 0.5) * 90;
        }
        const def = ent.category === 'vehicle' ? VEHICLE_DEFS[ent.type] : null;
        if (def && def.burst) {
            ent.burstLeft = def.burst - 1;
            ent.burstTimer = def.burstInterval;
            ent.burstTarget = { x: tx, y: ty };
            const sp = def.burstSpread || 0;
            this.fireProjectile(ent, tx + (Math.random() - 0.5) * sp, ty + (Math.random() - 0.5) * sp, ent.weapon);
            return true;
        }
        this.fireProjectile(ent, tx, ty, ent.weapon);
        return true;
    },

    updateFriendlyMobile(ent, dt) {
        if (ent.isAir) {
            ent.rotorAngle += dt * 24;
        }
        if (ent.downed && this.storyDownedTick(ent, dt)) return;   // Story: Dr. Voss is down until a soldier helps her up
        if (ent.spinOut) return;   // V15: overrun helicopter spinning out — no control (heli-grab.js flies it down)
        if (ent.category === 'unit') this.vetMoraleTick(ent);   // Veterancy & morale: experience & morale evaluation (every 0.5 s)
        // V13: HAVOC Marines — weapon slots, melee, shield discharge, Medical Pack, stimulant effects (and the
        // exhaustion of a soldier who took the suit off while the stimulant was running)
        if (ent.havoc || ent.exhaustUntil) this.updateHavocUnit(ent, dt);
        // Towed mortar: a piece has no engine — towing, setting up and its fire control live in towed-mortar.js
        if (ent.type === 'mortar' && ent.category === 'vehicle') { this.updateMortar(ent, dt); return; }

        // Update 10: climbing onto / down from a wall carries the soldier between the two points
        if (ent.climbT > 0) { this.updateClimb(ent, dt); return; }
        // a mounted soldier always stands exactly on its walkway slot (nothing can nudge it off the wall)
        if (ent.onWall) this.snapToWallSlot(ent);
        // V14 (world update): rooftops — climbing up / down a stairwell, the 'roof' order, edge status & exposure
        if (ent.roofClimb) { this.updateRoofClimb(ent, dt); return; }
        // Veterancy & morale: a panicking soldier acts on his own (flees / cowers / fires wildly / charges); orders wait
        if (ent.panic && this.updatePanic(ent, dt)) return;
        if ((ent.roof || ent.state === 'roofgo') && this.updateRoofUnit(ent, dt)) return;
        if (ent.state === 'raillay' && this.heliLayStep(ent, dt)) return;   // V14 (track layer): Chinook laying track from the air

        // owner request (V15): on the way along the wall to the place where he climbs down (a stop / hold ends it)
        if (ent.wallExit) {
            if (ent.onWall && ent.state !== 'idle') { this.walkToWallExit(ent, dt); return; }
            ent.wallExit = null;
        }
        // owner request (V15): stopped halfway along a wall — take the nearest free position on it
        if (ent.wallWalk && ent.onWall && ent.state !== 'mount' && !(ent.orders && ent.orders.length)) this.settleOnWall(ent);
        // Update 10: a unit that has finished its current order starts the next queued one
        if (ent.state === 'idle' && ent.orders && ent.orders.length && !(ent.hoistTimer > 0) && !(ent.rappelTimer > 0)) {
            this.advanceOrderQueue(ent);
        }

        // Update 4: remaining rockets of a salvo
        if (ent.burstLeft > 0 && ent.burstTarget) {
            ent.burstTimer -= dt;
            if (ent.burstTimer <= 0) {
                const def = VEHICLE_DEFS[ent.type];
                ent.burstTimer = def.burstInterval;
                ent.burstLeft--;
                if (this.hasAmmo(ent)) {
                    this.useAmmo(ent, ent.ammoType);
                    this.spendMagRound(ent);
                    ent.muzzleFlash = 0.06;
                    const sp = def.burstSpread || 0;
                    this.fireProjectile(ent, ent.burstTarget.x + (Math.random() - 0.5) * sp, ent.burstTarget.y + (Math.random() - 0.5) * sp, ent.weapon);
                } else {
                    ent.burstLeft = 0; // salvo cut short: out of rockets
                }
            }
        }

        // Update 4: Medic passive healing (separate from the 6-charge infection treatment)
        if (ent.type === 'medic') this.updateMedicPassiveHeal(ent, dt);

        // V11.2: a mechanic with a repair zone is locked inside it once it stands there (hard boundary for routes,
        // straight moves and pushes); outside the rectangle it only ever walks IN
        if (ent.type === 'mechanic' && ent.zone) {
            if (ent._zoneLocked) this.clampToZone(ent); else this.syncZoneBounds(ent);
        }
        // Update 4: idle mechanics automatically fix nearby damaged friendly equipment
        if (ent.type === 'mechanic' && ent.state === 'idle' && !ent.holdPosition && !ent.onWall) {
            ent.autoRepairScan = (ent.autoRepairScan || 0) - dt;
            if (ent.autoRepairScan <= 0 && (!ent.zone || ent._zoneLocked)) {
                ent.autoRepairScan = 1.0;
                // Update 10.1 fix: with a repair zone set, the mechanic services everything inside the zone (any distance)
                // and otherwise walks back to it; without one it keeps the V4 260 px auto-repair radius
                // V11.2: zone jobs must also be reachable without leaving the zone (unreachable ones are skipped for 20 s)
                // V11.3: + the job STOP just cancelled is never resumed on its own
                // … but only that job, and only until: a new order, the vehicle / structure is fixed or gone, or it leaves
                // the mechanic's reach (so equipment that comes back damaged later is serviced automatically again)
                if (ent._autoBlock) {
                    const bj = this.getEntityById(ent._autoBlock);
                    if (!bj || !this.isRepairable(bj) || (ent.zone ? !this.inZone(ent.zone, bj.x, bj.y) : Math.hypot(bj.x - ent.x, bj.y - ent.y) > 260)) ent._autoBlock = null;
                }
                const skip = ent.zone ? (e => (ent._badJobs && ent._badJobs[e.id] > this.elapsedTime) || e.id === ent._autoBlock) : (e => e.id === ent._autoBlock);
                let job = ent.zone ? this.findRepairJob(ent.x, ent.y, 1e9, ent.zone, skip) : this.findRepairJob(ent.x, ent.y, 260, null, skip);
                for (let guard = 0; job && ent.zone && !this.zoneTaskReachable(ent, job) && guard < 4; guard++) job = this.findRepairJob(ent.x, ent.y, 1e9, ent.zone, skip);
                if (job) {
                    ent.state = 'repair';
                    ent.targetId = job.id;
                    ent.targetPos = null;
                }
            }
            if (ent.state === 'idle' && ent.zone && !(ent.orders && ent.orders.length) && !this.inZone(ent.zone, ent.x, ent.y)) {
                const p = this.zoneEntryPoint(ent);
                this.moveEntityToward(ent, p.x, p.y, dt);
                return;
            }
        }

        // Update 10: idle engineers lend a hand on stalled construction sites right next to them
        if (ent.type === 'engineer' && ent.state === 'idle' && !ent.holdPosition && !ent.onWall && !(ent.orders && ent.orders.length)) {
            this.engineerAutoJoin(ent);
        }

        // Update 4: unarmed civilian vehicles never fire
        if (ent.civilian && ent.state === 'attack') {
            ent.state = 'idle';
            ent.targetId = null;
        }

        // Update 3: rescued survivor units keep their support skills (medic heals, mechanic repairs)
        if (ent.isSurvivor && ent.category === 'unit' && ent.unarmed) {
            this.runSurvivorAbilities(ent, dt);
        }

        // Update 3: survivors ordered to RETURN TO HQ walk in and join the base
        if (ent.state === 'returnhq') {
            const hq = this.entities.find(e => e.faction === 'player' && e.type === 'hq');
            if (!hq) {
                ent.state = 'idle';
                ent.targetPos = null;
                return;
            }
            if (Math.hypot(hq.x - ent.x, hq.y - ent.y) <= hq.radius + 34) {
                // V11: a survivor joining the base hands any special items it carries to HQ storage
                if (ent.itemIds && ent.itemIds.length) ent.itemIds.slice().forEach(id => this.storeItemInHq(ent, id));
                this.removeEntityQuiet(ent);
                this.deliverSurvivor(ent, ent.x, ent.y);
                this.updateSelectionUI();
                return;
            }
            this.moveEntityToward(ent, hq.x, hq.y, dt);
            return;
        }

        if (ent.crushesZombies) {
            const crushed = [];
            this.forEachInRadius(ent.x, ent.y, ent.radius + MAX_ENTITY_RADIUS, (z) => {
                if (z.category === 'zombie' && !(ZOMBIE_DEFS[z.type] && ZOMBIE_DEFS[z.type].heavy) &&
                    Math.hypot(z.x - ent.x, z.y - ent.y) < ent.radius + z.radius) crushed.push(z);
            });
            crushed.forEach(z => this.killEntity(z));
        }

        // Only soldiers (and armed militia) shoot from firing ports — unarmed civilian passengers don't
        const portShooters = ent.firingPorts ? ent.passengers.filter(p => (!p.isSurvivor || p.armed) && this.hasAmmo(p)) : [];
        if (ent.firingPorts && portShooters.length > 0) {
            ent.portCooldown = Math.max(0, ent.portCooldown - dt);
            if (ent.portCooldown <= 0) {
                // Update 10: port fire follows the vehicle's strict target and cannot pass through walls
                let portTarget = null;
                if (ent.strictTargetId) {
                    const t = this.getEntityById(ent.strictTargetId);
                    if (t && this.areHostile('player', t.faction) && Math.hypot(t.x - ent.x, t.y - ent.y) <= 215 && this.hasFireLine(ent, t)) portTarget = t;
                } else {
                    portTarget = this.findNearestEnemy(ent.x, ent.y, 215, false, (e) => this.hasFireLine(ent, e));
                }
                if (portTarget) {
                    ent.portCooldown = 0.35;
                    const shooter = portShooters[Math.floor(Math.random() * portShooters.length)];
                    this.useAmmo(shooter, shooter.ammoType); // firing-port shots use the passenger's own ammo
                    this.fireProjectile({
                        x: ent.x,
                        y: ent.y,
                        faction: 'player',
                        vetUnit: shooter,   // Veterancy: the passenger's marksmanship / rank / experience
                        damage: shooter.damage,
                        splash: shooter.splash || 0,
                        weapon: shooter.weapon
                    }, portTarget.x, portTarget.y, shooter.weapon);
                }
            }
        }
        // Humvee crew update: soldiers at the top-right / bottom-left / bottom-right windows (windows down only)
        if (ent.type === 'humvee' && ent.category === 'vehicle' && (ent.windowsDown || ent._win)) this.updateHumveeCrew(ent, dt);
        // Rocket truck update: FIRE SALVO order (drive into range, lay the launcher, one salvo)
        if (ent.state === 'rsalvo' && this.updateRocketSalvo(ent, dt)) return;
        // Towed mortar: a tow vehicle driving to the piece it was ordered to hitch
        if (ent.state === 'hitch' && this.updateHitchRun(ent, dt)) return;

        if (ent.state === 'board' && ent.targetId) {
            const veh = this.entities.find(e => e.id === ent.targetId && e.category === 'vehicle');
            if (!veh || this.passengerLoad(veh) + this.passengerSlots(ent) > veh.capacity || (veh.canFly && !veh.landed) ||
                (ent.category === 'vehicle' && !this.isTransportVehicle(veh))) {
                ent.state = 'idle';
                ent.targetId = null;
                return;
            }
            const dist = Math.hypot(veh.x - ent.x, veh.y - ent.y);
            // Update 10.1 fix: a landed airframe has a wide rotor footprint and several boarders jostle around it, so
            // the hand-over reach is wider there (and for vehicles driving aboard a transport)
            const reach = veh.radius + ent.radius + (veh.canFly ? 28 : (ent.category === 'vehicle' ? 24 : 12));
            if (dist <= reach) {
                // Update 10.1 fix: a vehicle driving aboard stops dead and drops any stale movement / knockback
                if (ent.category === 'vehicle') { ent.vx = 0; ent.vy = 0; ent._fs = 0; ent.kbx = 0; ent.kby = 0; ent._kbIn = false; if (ent.nav) ent.nav.path = null; }
                veh.passengers.push(ent);
                this.selectedIds.delete(ent.id);
                const idx = this.entities.indexOf(ent);
                if (idx !== -1) this.entities.splice(idx, 1);
                ent._removed = true;
                // Update 4: commandeer an abandoned civilian vehicle
                if (veh.abandoned) {
                    veh.abandoned = false;
                    veh.faction = 'player';
                    veh.state = 'idle';
                    veh.targetPos = null;
                    this.knownStructures.delete(veh.id);
                    sfx.playRadioAck('build');
                    this.showRadio(`🔑 ${ent.name.toUpperCase()} HOTWIRED THE ${veh.name.replace('Abandoned ', '').toUpperCase()} — IT'S YOURS TO DRIVE.`);
                    veh.name = veh.name.replace('Abandoned ', 'Commandeered ');
                    this.recalcPopulation();
                }
                sfx.playRadioAck('confirm');
                this.updateSelectionUI();
                return;
            }
            this.moveEntityToward(ent, veh.x, veh.y, dt);
            return;
        }

        if (ent.state === 'scavenge' && ent.targetId) {
            const crate = this.entities.find(e => e.id === ent.targetId && e.category === 'crate');
            if (!crate) {
                ent.state = 'idle';
                ent.targetId = null;
                return;
            }
            if (Math.hypot(crate.x - ent.x, crate.y - ent.y) <= ent.radius + crate.radius + 10) {
                // V13 (resource storage): the contents go into storage (the network covering the crate first, otherwise the
                // nearest one with room); what does not fit stays in the crate
                const got = this.depositIncome(crate.x, crate.y, crate.scrapValue, crate.fuelValue);
                crate.scrapValue = Math.max(0, Math.round((crate.scrapValue - got.scrap) * 100) / 100);
                crate.fuelValue = Math.max(0, Math.round((crate.fuelValue - got.fuel) * 100) / 100);
                if (crate.scrapValue >= 0.5 || crate.fuelValue >= 0.5) {
                    ent.state = 'idle'; ent.targetId = null;
                    sfx.playRadioAck('alert');
                    this.showRadio(`STORAGE FULL — ${Math.round(got.scrap)} SCRAP, ${Math.round(got.fuel)} FUEL STORED; ${Math.round(crate.scrapValue)} SCRAP, ${Math.round(crate.fuelValue)} FUEL LEFT IN THE CRATE. BUILD OR UPGRADE A STORAGE DEPOT.`);
                    return;
                }
                crate.scrapValue = Math.round(got.scrap); crate.fuelValue = Math.round(got.fuel);   // what was recovered (message below)
                this.particles.push({
                    x: crate.x, y: crate.y - 12, vy: -22,
                    text: `+${crate.scrapValue} SCRAP +${crate.fuelValue} FUEL`,
                    color: '#7ee787', life: 1.4, maxLife: 1.4
                });
                const idx = this.entities.indexOf(crate);
                if (idx !== -1) this.entities.splice(idx, 1);
                crate._removed = true;
                ent.state = 'idle';
                ent.targetId = null;
                sfx.playRadioAck('build');
                this.showRadio(`SUPPLY CRATE RECOVERED: +${crate.scrapValue} SCRAP, +${crate.fuelValue} FUEL!`);
                return;
            }
            this.moveEntityToward(ent, crate.x, crate.y, dt);
            return;
        }

        // V11: special items — walking to pick one up / carrying one to the Command Center
        if (ent.state === 'pickup' && ent.targetId) { if (this.updatePickupOrder(ent, dt)) return; }
        if (ent.state === 'storeitem' && ent.targetId) { if (this.updateStoreItemOrder(ent, dt)) return; }
        if (ent.state === 'install' && ent.targetId) { if (this.updateInstallOrder(ent, dt)) return; }

        // V13 (resource storage): material deliveries for upgrades, and spare materials walked back into storage
        if (ent.state === 'matrun') { if (this.updateMatRunState(ent, dt)) return; }
        if (ent.state === 'boardtrain') { if (this.updateBoardTrain(ent, dt)) return; }   // V14
        if (ent.state === 'matreturn') { if (this.updateMatReturn(ent, dt)) return; }

        // Update 10: engineers physically build blueprints (one site at a time; queued sites follow in order)
        if (ent.state === 'build' && ent.targetId) {
            if (this.updateEngineerBuild(ent, dt)) return;
        } else if (ent.building) {
            ent.building = false;
        }
        // V13 fix: engineers take structures marked for dismantling down on site
        if (ent.state === 'dismantle' && ent.targetId) {
            if (this.updateEngineerDismantle(ent, dt)) return;
        } else if (ent.dismantling) {
            ent.dismantling = false;
        }

        // Update 10: infantry climbing onto a wall section
        if (ent.state === 'mount' && ent.targetId) {
            if (this.updateMountOrder(ent, dt)) return;
        }

        if (ent.state === 'repair' && ent.targetId) {
            const target = this.getEntityById(ent.targetId);
            // Destroyed things can't be repaired; finished or unfinished-construction targets end the job
            if (target && target.category === 'traincar' && !target.ruined && target.hp >= target.maxHp) {   // V14 (train damage): on to the next damaged car of the same train
                const nx = this.trainNextDamagedCar(target);
                if (nx) { ent.targetId = nx.id; return; }
            }
            if (!target || target.hp >= target.maxHp || target.underConstruction || target.faction !== 'player') {
                if (target && target.hp >= target.maxHp && target.ruined) this.finishRestore(target);   // V14 (world update)
                if (target && target.hp >= target.maxHp && ent.type === 'mechanic') {
                    this.particles.push({ x: target.x, y: target.y - 18, vy: -16, text: '🔧 REPAIRED', color: '#58a6ff', life: 1.1, maxLife: 1.1 });
                }
                ent.state = 'idle';
                ent.targetId = null;
                ent.repairing = false;
                return;
            }
            if (target.ruined && this.ruinRepairStep(ent, target, dt)) return;   // V14 (world update): paid restoration of the old base
            if (target.category === 'traincar' && this.trainRepairStep(ent, target, dt)) return;   // V14 (train damage): paid, train stopped
            // owner request (after the Formation System Revamp): an engineer repairs a STRUCTURE from anywhere within its
            // build reach and walks to a reachable work spot (the same search as construction — e.g. a wall from behind
            // it); vehicles and mechanics keep the close-contact rule
            const engBld = ent.type === 'engineer' && target.category === 'building';
            const near = engBld ? Math.hypot(target.x - ent.x, target.y - ent.y) <= this.buildReach(ent, target)
                                : Math.hypot(target.x - ent.x, target.y - ent.y) <= ent.radius + target.radius + 18;
            if (near) {
                const udef = UNIT_DEFS[ent.type];
                // Update 4: mechanics are the specialists; engineers keep their original 38 HP/s (UNIT_DEFS.engineer)
                const rate = target.category === 'vehicle' ? (udef.repairVehicle || 38) : (udef.repairBuilding || 38);
                const before = target.hp;
                target.hp = Math.min(target.maxHp, target.hp + rate * dt);
                ent.repairing = true;
                ent.angle = Math.atan2(target.y - ent.y, target.x - ent.x);
                ent.repairFx = (ent.repairFx || 0) + (target.hp - before);
                if (ent.repairFx >= 25) {
                    this.particles.push({ x: target.x + (Math.random() - 0.5) * 16, y: target.y - 14, vy: -18,
                        text: `+${Math.round(ent.repairFx)}`, color: '#58a6ff', life: 0.8, maxLife: 0.8 });
                    ent.repairFx = 0;
                }
                if (Math.random() < 0.25) this.spawnImpactParticles(target.x, target.y, '#58a6ff', 1);
                return;
            }
            ent.repairing = false;
            const spot = engBld ? this.engineerWorkSpot(ent, target) : null;
            if (spot) this.moveEntityToward(ent, spot.x, spot.y, dt);
            else this.moveEntityToward(ent, target.x, target.y, dt);
            return;
        }

        // Update 3: Combat Medic recharge after all treatments are spent
        if (ent.treatMax && ent.treatCharges <= 0 && ent.treatCooldown > 0) {
            ent.treatCooldown = Math.max(0, ent.treatCooldown - dt);
            if (ent.treatCooldown <= 0) {
                ent.treatCharges = ent.treatMax;
                if (this.selectedIds.has(ent.id)) this.updateSelectionUI();
                this.showRadio(`✚ ${ent.havoc ? 'HAVOC ' : ''}COMBAT MEDIC RESUPPLIED — ${ent.treatMax} ANTI-VIRAL TREATMENTS READY.`);
            }
        }

        // Update 5: secondary weapon (own ammo, own cooldown)
        if (ent.secondary) this.updateSecondaryWeapon(ent, dt);

        // Update 5: supply vehicles (aura resupply, targeted resupply runs, transfers)
        if (ent.supply && this.updateSupplyVehicle(ent, dt)) return;

        // Update 5: rappelling troops are on the rope; aircraft landing/takeoff & airbase store runs
        if (ent.rappelTimer > 0) { ent.rappelTimer -= dt; return; }
        // Update 6: soldiers being winched up (the helicopter drives the timer) / walking under / waiting for a helicopter
        if (ent.hoistTimer > 0) return;
        if ((ent.state === 'hoist' || ent.state === 'hoistwait') && this.updateHoistTrooper(ent, dt)) return;
        if (ent.canFly && this.updateFlight(ent, dt)) return;
        if (ent.state === 'tostore') { this.updateStoreRun(ent, dt); return; }
        if (ent.state === 'totrain') { this.updateTrainingRun(ent, dt); return; }
        if (ent.state === 'torest') { this.updateRestRun(ent, dt); return; }   // owner request (V15): heading into Barracks Housing to rest   // owner request (V15 additions): heading into a Training Center
        if (ent.landed && ent.state === 'move') { ent.state = 'idle'; ent.targetPos = null; }
        // Update 10: fixed-wing aircraft never hover — their own flight model handles move / attack / holding patterns
        // V13 (bomber payloads): altitude, volleys in progress and confirmed bombing missions (Target Location / carpet runs)
        if (ent.type === 'bomber' && ent.category === 'vehicle' && !ent.landed && this.updateBomberSystems(ent, dt)) return;
        // Strike Aircraft: gun runs and rocket strikes (its own racetrack line-up), otherwise ordinary plane flight
        if (ent.type === 'strikejet' && ent.category === 'vehicle' && !ent.landed && this.updateStrikeJet(ent, dt)) return;
        if (ent.canFly && PLANE_TYPES.has(ent.type) && !ent.landed) { this.updatePlaneFlight(ent, dt); return; }
        // Update 10: helicopter attitude (cosmetic tilt / bank)
        if (ent.canFly && ent.hasRotor) this.updateHeliTilt(ent, dt);

        // Update 3: infected passengers keep turning inside vehicles
        if (ent.passengers && ent.passengers.length > 0) {
            // Update 5: passengers get hungry too — owner request (V15 fixes): except inside a Humvee, whose crew (gunner and
            // window gunners) is immune to starvation while aboard (no hunger drain, the starvation clock stops)
            if (ent.type !== 'humvee') for (let pi = ent.passengers.length - 1; pi >= 0; pi--) {
                const hp = ent.passengers[pi];
                if (this.updateHunger(hp, dt)) {
                    ent.passengers.splice(pi, 1);
                    this.recalcPopulation();
                    if (this.selectedIds.has(ent.id)) this.updateSelectionUI();
                }
            }
            for (let pi = ent.passengers.length - 1; pi >= 0; pi--) {
                const p = ent.passengers[pi];
                if (!p.infected) continue;
                p.infectionTimer -= dt;
                if (p.infectionTimer <= 0) {
                    ent.passengers.splice(pi, 1);
                    const spot = this.findEjectSpot(ent, [], 0);
                    p.x = spot.x;
                    p.y = spot.y;
                    this.transformInfected(p, true);
                    this.damageEntity(ent, 40, 'zombie');
                    this.checkAbandonVehicle(ent);
                    if (this.selectedIds.has(ent.id)) this.updateSelectionUI();
                    if (!this.entities.includes(ent)) return;
                }
            }
        }

        // Update 3: Medic moving to cure an infected friendly
        if (ent.state === 'treat' && ent.targetId) {
            const patient = this.entities.find(e => e.id === ent.targetId);
            if (!patient || !patient.infected || !(ent.treatCharges > 0)) {
                if (patient && !patient.infected) this.showRadio('✚ PATIENT NO LONGER INFECTED — TREATMENT CANCELLED.');
                ent.state = 'idle';
                ent.targetId = null;
                return;
            }
            if (Math.hypot(patient.x - ent.x, patient.y - ent.y) <= ent.radius + patient.radius + 22) {
                this.cureInfection(ent, patient);
                ent.state = 'idle';
                ent.targetId = null;
                return;
            }
            this.moveEntityToward(ent, patient.x, patient.y, dt);
            return;
        }

        if (ent.state === 'unlock' && ent.targetId) {
            const shelter = this.entities.find(e => e.id === ent.targetId && e.category === 'shelter');
            if (!shelter || shelter.opened) {
                ent.state = 'idle';
                ent.targetId = null;
                return;
            }
            if (Math.hypot(shelter.x - ent.x, shelter.y - ent.y) <= ent.radius + shelter.radius + 16) {
                ent.angle = Math.atan2(shelter.y - ent.y, shelter.x - ent.x);
                shelter.unlockProgress = Math.min(shelter.unlockTime, shelter.unlockProgress + dt);
                if (Math.random() < 0.12) this.spawnImpactParticles(shelter.x, shelter.y, '#f2cc60', 1);
                if (shelter.unlockProgress >= shelter.unlockTime) {
                    this.openShelter(shelter, ent);
                    ent.state = 'idle';
                    ent.targetId = null;
                }
                return;
            }
            this.moveEntityToward(ent, shelter.x, shelter.y, dt);
            return;
        }

        // V15: PROTECT UNIT — follow the VIP in a ring, engage what comes close to it (protect-unit.js)
        if (ent.state === 'protect' && this.updateProtect(ent, dt)) return;

        // Update 3: unarmed survivors never engage — attack orders become a halt
        if (ent.unarmed && ent.state === 'attack') {
            ent.state = 'idle';
            ent.targetId = null;
        }

        if (ent.state === 'attack' && ent.targetId) {
            const target = this.entities.find(e => e.id === ent.targetId && this.areHostile('player', e.faction));
            if (!target) {
                ent.state = 'idle';
                ent.targetId = null;
            } else {
                const dist = Math.hypot(target.x - ent.x, target.y - ent.y);
                if (ent.roof && !ent.atEdge) {
                    // V14 (world update): only a soldier at the roof's edge can fire — walk to the edge facing the target
                    if (!this.roofSeekEdge(ent, target, dt)) this.coastEntity(ent, dt);
                } else if (dist <= this.effectiveRange(ent) + (ent.type === 'riot' ? Math.max(0, (target.radius || 0) - 8) : 0)) {   // (a baton reaches the edge of a big target)
                    // Update 10: aim (turret / body) and fire only when aligned and the line of fire is clear
                    if (ent.roof) ent._edgeNote = false;
                    this.engageTarget(ent, target, dt);
                } else if (ent.onWall || ent.roof) {
                    // a soldier on a wall waits for the target to come into range instead of leaving the wall
                    this.autoEngage(ent, dt, true);
                } else {
                    this.moveEntityToward(ent, target.x, target.y, dt);
                    // Update 10: turret vehicles keep shooting at whatever is in range while they drive
                    if (this.hasTurret(ent)) this.autoEngage(ent, dt, false);
                }
                return;
            }
        }

        if (ent.state === 'move' && ent.targetPos) {
            const dist = Math.hypot(ent.targetPos.x - ent.x, ent.targetPos.y - ent.y);
            // Update 7: big vehicles park within a few px of the mark rather than circling for pixel precision
            // Update 10: with another move queued, hand over early so the squad flows through the waypoint
            const nextMove = ent.orders && ent.orders.length && ent.orders[0].kind === 'move' ? ent.orders[0] : null;
            const arrive = (ent.category === 'vehicle' ? Math.max(8, (ent.radius || 16) * 0.6) : 8) + (nextMove ? 16 : 0);
            if (dist <= arrive) {
                const tp = ent.targetPos;
                ent.state = 'idle';
                ent.targetPos = null;
                if (nextMove) this.advanceOrderQueue(ent);
                else {
                    if (ent.formMove) this.formationArrive(ent, tp);   // Formation System Revamp: the slot's stance / facing
                    if (ent.formTight > 0 && ent.category === 'unit' && !ent.onWall && !ent.roof) ent.formSlot = { x: tp.x, y: tp.y };   // owner request (V15): the last steps into a close formation
                }
            } else {
                if (nextMove) ent._goalExtra = Math.hypot(nextMove.x - ent.targetPos.x, nextMove.y - ent.targetPos.y);
                ent._paceCap = ent.formMove && ent.formMove.pace > 0 ? ent.formMove.pace : 0;   // custom formation: STAY TOGETHER
                this.moveEntityToward(ent, ent.targetPos.x, ent.targetPos.y, dt);
                ent._goalExtra = 0; ent._paceCap = 0;
                if (ent.sw && dist < 70 && ent.formMove && typeof ent.formMove.face === 'number') ent.angle = ent.formMove.face;   // owner request (V15): shields up front while the wall closes
                // fire on the move at whatever is in range (hip fire / turret tracking)
                if (!ent.unarmed) this.autoEngage(ent, dt, false);
                return;
            }
        }

        // Update 10: Food Delivery Personnel run their zone when they have no manual order
        if (ent.type === 'fooddelivery' && ent.state === 'idle' && !ent.holdPosition) {
            this.updateFoodDelivery(ent, dt);
            return;
        }

        if (ent.formSlot && ent.category === 'unit') this.settleInFormation(ent, dt);   // owner request (V15): close formation
        if (ent.unarmed) return; // civilians don't fire or advance toward threats on their own
        // Update 10: priority 1-3 — strict target, then the nearest valid enemy in range (cached, never every frame)
        const enemy = this.autoEngage(ent, dt, true);
        if (!enemy && this.canAutoPursue(ent)) {
            // Priority 4: Auto Pursue (OFF by default) — only then may an idle unit leave its position for enemies it spots
            const agroTarget = this.findNearestEnemy(ent.x, ent.y, ent.agroRange || (ent.range + 65));
            if (agroTarget) {
                ent._formRet = false;
                this.moveEntityToward(ent, agroTarget.x, agroTarget.y, dt);
            } else if (ent.formEngage) {
                this.formationReturnHome(ent, dt);   // Formation System Revamp: an ENGAGE slot walks back once nothing is in sight
            }
        }
    }
});
