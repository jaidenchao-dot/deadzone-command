'use strict';
// Zombie AI, screamers, mutations and hive behaviour
defineGameMethods({
    updateZombie(z, dt) {
        if (z.attackT > 0) z.attackT -= dt;   // Update 10.1: attack lunge animation timer
        if (!z.esc && this.havocState && this.havocState.escalated) this.escalateZombie(z);   // V13: Project HAVOC escalation (once per zombie)
        // Update 3: temporary speed modifiers (Screamer frenzy, Stalker lunge, wave marching pace)
        const baseSpeed = z.speed;
        // V13 (bomber payloads): radiation exposure (`radUntil`, refreshed by updateRadZones, never stacked) — faster,
        // harder-hitting, quicker attacks for this frame only; the stored stats are restored below
        const rad = z.radUntil > this.elapsedTime;
        const baseDmg = z.damage, baseFire = z.fireRate;
        if (rad) {
            z.speed = baseSpeed * RADIATION.speed;
            if (typeof baseDmg === 'number') z.damage = baseDmg * RADIATION.dmg;
            if (typeof baseFire === 'number') z.fireRate = baseFire * RADIATION.fire;
        }
        const curSpeed = z.speed;
        // V15 (new infected): the Alpha's own decisions, a Climber on its way up / down, a Burrower breaking out
        if (z.type === 'alpha') this.updateAlpha(z, dt);
        else if (z.type === 'climber') {
            if (z.climb) { this.updateClimberClimb(z, dt); z.speed = baseSpeed; z.damage = baseDmg; z.fireRate = baseFire; return; }
            this.climberFooting(z);
            if (z._removed) return;
        } else if (z.emergeT > 0) z.emergeT -= dt;
        if (z.frenzyTimer > 0) {
            z.frenzyTimer -= dt;
            z.speed = curSpeed * 1.3;
        }
        if (z.lungeTimer > 0) {
            z.lungeTimer -= dt;
            z.speed = curSpeed * 2.6;
        }
        try {
            this.updateZombieCore(z, dt);
        } finally {
            z.speed = baseSpeed;
            if (rad) { z.damage = baseDmg; z.fireRate = baseFire; }
        }
    },

    updateZombieCore(z, dt) {
        if (z.lungeCooldown > 0) z.lungeCooldown -= dt;
        z._keepRank = false;
        // V15: its Alpha was just killed — a stunned moment, turning on the spot
        if (z.dazeUntil > this.elapsedTime) { z.angle += Math.sin(this.elapsedTime * 3 + z.id) * 2.4 * dt; return; }

        // Zombies hunt every living faction: player forces, mercenaries and survivors alike.
        // Update 4 (performance): instead of a full search every frame, each zombie keeps its current
        // target and re-scans on a staggered timer (fast when engaged, slower when idle).
        const zdefAA = ZOMBIE_DEFS[z.type];
        const canHitAir = !!(zdefAA && zdefAA.antiAir);
        let target = z.targetId ? this.getEntityById(z.targetId) : null;
        if (target && (target.hp <= 0 || (target.isAir && !canHitAir) ||
            (target.isAir && target.type === 'bomber' && this.bomberHiddenFromZombies(target)) ||   // V13: a Bomber that climbs above 6,000 m is lost (target.onWall && !canHitAir) ||
            (target.category === 'building' && target.type === 'turret' && target.mountedOn && !canHitAir) ||   // V11.3: melee cannot reach a wall-mounted turret either — it claws the wall (the turret is only hit by aimed fire / blasts)
            (target.category === 'building' && target.type === 'gate' && target.isOpen) ||
            Math.hypot(target.x - z.x, target.y - z.y) > (z.esc ? 300 * HAVOC_ESCALATION.drop : 300))) {   // V13: escalated infected pursue further
            target = null;
        }
        z.scanTimer = (z.scanTimer === undefined ? Math.random() * 0.5 : z.scanTimer) - dt;
        if (z.scanTimer <= 0 || (z.targetId && !target)) {
            z.scanTimer = target ? 0.25 : (0.4 + Math.random() * 0.3) * (z.esc ? HAVOC_ESCALATION.rescan : 1);
            target = this.findZombieTarget(z, z.esc ? 250 * HAVOC_ESCALATION.scan : 250, canHitAir);   // V13: modestly wider awareness (never unlimited); owner request: live units before structures
        }
        // Update 4: marching wave hordes stay focused on their objective — they only peel off for
        // bandits/survivors that come close, so they don't trample every camp along the route
        if (target && z.waveGroupId && target.faction !== 'player' && Math.hypot(target.x - z.x, target.y - z.y) > 140) {
            const wg = this.waveGroups.find(gq => gq.id === z.waveGroupId);
            if (wg && wg.phase !== 'assault') target = null;
        }
        // V15: an Alpha's horde keeps together — its members only turn on what is right in front of them
        const led = z.waveGroupId ? this.alphaGroupOf(z) : null;
        if (led) target = this.alphaDiscipline(z, target, led);
        z.targetId = target ? target.id : null;
        // V15: an airborne helicopter in sight draws the melee infected underneath it (pile / climb — heli-grab.js)
        if (!led && !z.topWall && !z.roof && !z.dig && this.heliGrabZombie(z, target, canHitAir, dt)) return;   // (not a led horde, nor anything up on a wall / roof)

        // Update 5 HIVE-MIND: a zombie that has spotted the player's forces broadcasts their position (throttled)
        if (target) {
            z.hiveGoal = null;
            if (target.faction === 'player') {
                z.alertCd = (z.alertCd || 0) - dt;
                if (z.alertCd <= 0) {
                    z.alertCd = 1.5;
                    this.raiseAlert(target.x, target.y, 0.3);
                }
            }
        }

        // Dormant zombies (nothing in sight, no wave orders) listen for the hive's alerts and converge on them
        // V11.3: … and on whoever shot them (onZombieHit sets a `threat` goal at the attacker's position)
        if (!target && !z.waveGroupId && !z.attackHq) {
            z.hiveScan = (z.hiveScan === undefined ? Math.random() * 2 : z.hiveScan) - dt;
            if (!z.hiveGoal && z.hiveScan <= 0) {
                z.hiveScan = 1.2 + Math.random();
                const goal = this.findHiveAlert(z.x, z.y);
                if (goal) { z.hiveGoal = goal; z.hiveGoalTime = 25; }
            }
            if (z.hiveGoal) {
                z.hiveGoalTime -= dt;
                if (z.hiveGoalTime <= 0 || Math.hypot(z.hiveGoal.x - z.x, z.hiveGoal.y - z.y) < 50) {
                    z.hiveGoal = null;
                } else {
                    this.moveEntityToward(z, z.hiveGoal.x, z.hiveGoal.y, dt);
                }
            }
            return;
        }

        // Screamers periodically howl, sending nearby infected into a frenzy
        if (z.type === 'screamer') {
            z.screamTimer = (z.screamTimer || 0) - dt;
            if (z.screamTimer <= 0 && target && Math.hypot(target.x - z.x, target.y - z.y) < 320) {
                z.screamTimer = 7;
                this.triggerScreamerHowl(z);
            }
        }

        // Update 3: organized wave members hold formation while mustering & marching
        if (!target && z.waveGroupId) {
            const grp = this.waveGroups.find(g => g.id === z.waveGroupId);
            if (grp && grp.phase !== 'assault') {
                const slot = this.getWaveSlotPosition(grp, z);
                const d = Math.hypot(slot.x - z.x, slot.y - z.y);
                if (d > 10) {
                    if (d < 70) z.speed = Math.min(z.speed, grp.speed * 1.15);
                    z._keepRank = true;   // V15: a Climber in the ranks walks like the others
                    this.moveEntityToward(z, slot.x, slot.y, dt);
                } else {
                    z.angle = grp.heading;
                }
                return;
            }
            if (grp && grp.targetId) {
                target = this.getEntityById(grp.targetId);
            }
        }
        // V15: the Alpha directs the assault from behind its horde
        if (led && z.type === 'alpha' && this.alphaHoldBack(z, led, target, dt)) return;

        if (!target && z.attackHq) {
            // Update 4: HQ / fallback target cached once per frame instead of searched per zombie
            target = this.getHqOrAnyPlayer();
        }

        // V11.4: whatever chose the target (the zombie's own scan, its wave group's objective, the HQ fallback) — a melee
        // zombie sent at a WALL-MOUNTED turret attacks the wall section under it. Spitters keep the turret: acid is lobbed.
        // V15: Climbers & Burrowers go for what the fortifications protect, never for the fortifications
        if (target && INFILTRATORS.has(z.type)) target = this.infiltratorTarget(z, target);
        if (target && !canHitAir && this.isElevatedTurret(target)) {
            target = this.meleeStrikeTarget(target);
        }
        // V14 (world update): nothing on a roof is ever an infected target (claws cannot reach it, Spitters cannot target it)
        if (target && (target.roof || target.roofClimb) && !this.roofTargetable(z, target)) {
            target = null;
            z.targetId = null;
        }
        if (z.type === 'burrower' && this.burrowerThink(z, target, dt)) return;   // V15: digging in / breaking out

        if (target) {
            const dist = Math.hypot(target.x - z.x, target.y - z.y);
            const effRange = z.range + target.radius;
            z.angle = Math.atan2(target.y - z.y, target.x - z.x);

            // Stalkers lunge across the last stretch
            if (z.type === 'stalker' && dist > effRange && dist < 150 && !(z.lungeCooldown > 0)) {
                z.lungeTimer = 0.35;
                z.lungeCooldown = 4;
            }

            if (dist <= effRange && (z.type !== 'climber' || this.climberReaches(z, target))) {   // V15: a Climber has to be up there with its victim
                if (z.cooldown <= 0) {
                    z.cooldown = z.fireRate;
                    z.attackT = 0.22;   // Update 10.1: attack lunge animation (render only)
                    if (z.type === 'spitter') {
                        this.fireAcidGlob(z, target);
                    } else {
                        this._hitFrom = z;   // V13: direction of the blow (HAVOC Bulwark frontal shield)
                        this.meleeDamage(target, z.damage, 'zombie');   // V11.4: never an elevated turret (see fortifications.js)
                        this._hitFrom = null;
                        this.spawnImpactParticles(target.x, target.y, '#f85149', 4);
                        const zdef = ZOMBIE_DEFS[z.type];
                        // Abominations smash everything around their target
                        if (zdef && zdef.splash) {
                            const smashed = [];
                            this.forEachInRadius(target.x, target.y, zdef.splash + MAX_ENTITY_RADIUS, (o) => {
                                if (o === target || o.isAir || !this.areHostile('zombie', o.faction)) return;
                                if (this.isElevatedTurret(o)) return;   // V11.4: a ground smash does not reach a gun on top of a wall
                                if (Math.hypot(o.x - target.x, o.y - target.y) <= zdef.splash + (o.radius || 0)) smashed.push(o);
                            });
                            this._hitFrom = target; this._shieldSrc = z;   // (owner request, V15: a riot shield looks at the monster itself)
                            smashed.forEach(o => this.meleeDamage(o, Math.round(z.damage * 0.5), 'zombie'));
                            this._hitFrom = null; this._shieldSrc = null;
                            this.particles.push({ x: target.x, y: target.y, radius: 8, expandRate: zdef.splash * 3, color: '#8a3b5e', life: 0.3, maxLife: 0.3 });
                        }
                        // Update 3: scratches may infect humans
                        const thru = this.riotBlocks(target, z) ? this.riotLeak(target) : 1;   // owner request (V15): claws that hit a riot shield infect nobody, unless they get through
                        if (target.hp > 0 && thru > 0) {
                            const chance = INFECTION_CHANCE[z.type] !== undefined ? INFECTION_CHANCE[z.type] : 0.07;
                            this.tryInfect(target, chance * thru);
                        }
                    }
                }
            } else {
                this._climbGoal = target;   // V15: how close / on which level a Climber needs to get
                this.moveEntityToward(z, target.x, target.y, dt);
                this._climbGoal = null;
            }
        }
    },

    // ========================================================================
    // Owner request (V15 small additions): the infected go for LIVE targets (soldiers, vehicles, survivors, bandits)
    // before buildings and walls whenever they can get at them:
    //   • the nearest live target the zombie can already hit, or can walk to (same zombie-passable region), wins
    //   • a live target sealed off by a wall → the wall section in the way is attacked
    //   • otherwise the nearest structure, exactly as before (no live target in sight, or one across water / buildings)
    // Reachability = connected regions of the nav grid as a zombie sees it (only plain open ground; walls, gates,
    // structures, rubble and water are solid — the same tiles navPassable refuses a zombie), labelled once per
    // navVersion with one flood fill and looked up in O(1). Climbers and Burrowers go over / under fortifications, so
    // for them any live target in sight comes first.
    zombieRegions() {
        const nb = this.navBlocked;
        if (!nb) return null;
        const N = nb.length;
        if (this._zReg && this._zRegKey === (this.navVersion || 0) && this._zReg.length === N) return this._zReg;
        const cols = MAP_COLS;
        const reg = (this._zReg && this._zReg.length === N) ? this._zReg : new Int32Array(N);
        const q = (this._zRegQ && this._zRegQ.length === N) ? this._zRegQ : new Int32Array(N);
        reg.fill(0);
        let label = 0;
        for (let s = 0; s < N; s++) {
            if (reg[s] || nb[s] !== 0) continue;
            label++;
            let h = 0, t = 0;
            q[t++] = s; reg[s] = label;
            while (h < t) {
                const i = q[h++], c = i % cols;
                if (c > 0 && !reg[i - 1] && nb[i - 1] === 0) { reg[i - 1] = label; q[t++] = i - 1; }
                if (c < cols - 1 && !reg[i + 1] && nb[i + 1] === 0) { reg[i + 1] = label; q[t++] = i + 1; }
                if (i >= cols && !reg[i - cols] && nb[i - cols] === 0) { reg[i - cols] = label; q[t++] = i - cols; }
                if (i + cols < N && !reg[i + cols] && nb[i + cols] === 0) { reg[i + cols] = label; q[t++] = i + cols; }
            }
        }
        this._zReg = reg; this._zRegQ = q; this._zRegKey = this.navVersion || 0;
        return reg;
    },
    // region label at a world point (a body standing on the edge of a blocked tile counts for the open tile beside it)
    zombieRegionAt(x, y) {
        const reg = this.zombieRegions();
        if (!reg) return 0;
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        if (c < 0 || r < 0 || c >= MAP_COLS || r >= MAP_ROWS) return 0;
        const i = r * MAP_COLS + c;
        if (reg[i]) return reg[i];
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc, rr = r + dr;
            if (cc < 0 || rr < 0 || cc >= MAP_COLS || rr >= MAP_ROWS) continue;
            const v = reg[rr * MAP_COLS + cc];
            if (v) return v;
        }
        return 0;
    },
    // the first wall / gate section a zombie could claw on the straight line toward `ent` (null when none)
    zombieWallInWay(z, ent) {
        if (!this.wallTiles || !this.wallTiles.size) return null;
        const dx = ent.x - z.x, dy = ent.y - z.y, len = Math.hypot(dx, dy);
        if (len < 1) return null;
        const ux = dx / len, uy = dy / len;
        let last = -1;
        for (let d = 0; d < len; d += 10) {
            const c = Math.floor((z.x + ux * d) / TILE_SIZE), r = Math.floor((z.y + uy * d) / TILE_SIZE);
            if (c < 0 || r < 0 || c >= MAP_COLS || r >= MAP_ROWS) return null;
            const i = r * MAP_COLS + c;
            if (i === last) continue;
            last = i;
            const w = this.wallTiles.get(i);
            if (!w || w._removed || !(w.hp > 0) || w.ruined || (w.type === 'gate' && w.isOpen)) continue;
            if (!this.areHostile(z.faction, w.faction)) continue;
            return w;
        }
        return null;
    },
    findZombieTarget(z, range, canHitAir) {
        const lives = [];
        let sBest = null, sD = range;
        const scan = z.faction === 'zombie' ? this.forEachNonZombieInRadius : this.forEachInRadius;   // Optimization pass: the infected's own side is never a candidate
        scan.call(this, z.x, z.y, range, (ent) => {
            if (!this.hostileCandidateOk(z, ent, canHitAir)) return;
            const d = Math.hypot(ent.x - z.x, ent.y - z.y);
            if (d > range) return;
            if (ZOMBIE_LIVE_CATS.has(ent.category)) lives.push({ ent, d });
            else if (d <= sD) { sD = d; sBest = ent; }
        });
        if (!lives.length) return sBest;
        lives.sort((a, b) => a.d - b.d);
        if (INFILTRATORS.has(z.type)) return lives[0].ent;   // over the wall / under it: the living come first
        const zr = this.zombieRegionAt(z.x, z.y);
        let wallInWay = null;
        const n = Math.min(lives.length, ZOMBIE_TARGETING.maxChecks);
        for (let k = 0; k < n; k++) {
            const { ent, d } = lives[k];
            if (d <= (z.range || 0) + (ent.radius || 0) + ZOMBIE_TARGETING.reachPad) return ent;   // already within reach (a Spitter's acid arcs over walls)
            if (ent.isAir) return ent;                       // a Spitter's acid needs no path to an aircraft
            if (!zr) return ent;                             // no region data (standing inside something): the old preference
            if (this.zombieRegionAt(ent.x, ent.y) === zr) return ent;   // there is a way to it
            if (!wallInWay) wallInWay = this.zombieWallInWay(z, ent);
        }
        if (wallInWay) return wallInWay;                     // sealed off behind a wall: claw through it
        return sBest || lives[0].ent;                        // no way through a wall: the nearest structure, as before
    },

    // ========================================================================
    // V11.3: HORDE RESPONSE — a zombie that is shot learns where the fire came from.
    //   • a dormant zombie (no target, no wave orders) walks toward the attacker (a `threat` hive goal) and raises a
    //     hive-mind alert there, so the pack around it converges too — nobody stands still while being picked off from
    //     beyond its 250 px sight; the goal expires on its own, so a vanished attacker never freezes the zombie
    //   • a wave-group member reports the hit to its group (`g._threat`); the group reacts in updateWaveGroups
    //     (stops waiting for stragglers, re-routes, or turns on the attacker — see waves.js)
    //   Zombie statistics are untouched; the reaction is O(1) per hit and shares the existing goal / alert systems.
    // `src`: a projectile (sx, sy = muzzle, shooterId) or any { sx, sy, shooterId } record.
    onZombieHit(z, src) {
        if (!z || z._removed || !src || typeof src.sx !== 'number' || typeof src.sy !== 'number') return;
        // radio-directed fire missions (Tactical Map) from beyond the battery's own automatic range give nothing away: only
        // zombies inside the actual range of the weapon that hit them react (dormant packs and wave groups alike)
        if (src.missionId) {
            const gun = this.getEntityById(src.shooterId) || { x: src.sx, y: src.sy };
            if (Math.hypot(gun.x - z.x, gun.y - z.y) > this.artilleryAutoRange(gun)) return;
        }
        const now = this.elapsedTime;
        z._hitAt = now;
        if (z.waveGroupId) {
            const g = this.waveGroups.find(gq => gq.id === z.waveGroupId);
            if (g) {
                const th = g._threat;
                if (th && now - th.t < HORDE_AI.threatMemory) {
                    th.n++; th.t = now;
                    th.x += (src.sx - th.x) * 0.3; th.y += (src.sy - th.y) * 0.3;   // drifts toward the latest shooter
                    if (src.shooterId !== null && src.shooterId !== undefined) th.id = src.shooterId;
                } else g._threat = { x: src.sx, y: src.sy, id: src.shooterId !== undefined ? src.shooterId : null, t: now, n: 1 };
            }
            return;
        }
        if (z.targetId || z.attackHq) return;   // already fighting / marching on the HQ
        const d = Math.hypot(src.sx - z.x, src.sy - z.y);
        if (d > HORDE_AI.goalReach * (z.esc ? HAVOC_ESCALATION.reach : 1)) return;      // too far to be worth the walk (artillery from across the city)
        // throttled hive alert at the attacker's position: the surrounding pack hears it and converges as a group
        z.alertCd = (z.alertCd || 0);
        if (z.alertCd <= 0 || now - (z._alertAt || -99) > 1.5) { z._alertAt = now; this.raiseAlert(src.sx, src.sy, HORDE_AI.alertAmount); }
        // the zombie itself heads for the shooter unless it already has a fresh threat goal
        if (z.hiveGoal && z.hiveGoal.threat && now - (z.hiveGoal.at || 0) < 3) return;
        z.hiveGoal = { x: src.sx + (Math.random() - 0.5) * 40, y: src.sy + (Math.random() - 0.5) * 40, threat: true, at: now };
        z.hiveGoalTime = Math.min(HORDE_AI.goalMaxTime, d / Math.max(20, z.speed) + 8);
        // the dormant pack around it moves with it (one group decision; nobody is left standing in the way of the others,
        // nobody waits for the next hive-alert scan). Runs at most once per 3 s per hit zombie (the throttle above).
        const gx = z.hiveGoal.x, gy = z.hiveGoal.y, gt = z.hiveGoalTime;
        this.forEachInRadius(z.x, z.y, HORDE_AI.packRadius * (z.esc ? HAVOC_ESCALATION.pack : 1), (o) => {   // V13: escalated packs answer as a bigger group
            if (o === z || o.category !== 'zombie' || o._removed || o.targetId || o.waveGroupId || o.attackHq) return;
            if (o.hiveGoal && o.hiveGoal.threat && now - (o.hiveGoal.at || 0) < 3) return;
            o.hiveGoal = { x: gx + (Math.random() - 0.5) * 50, y: gy + (Math.random() - 0.5) * 50, threat: true, at: now };
            o.hiveGoalTime = gt;
        });
    },

    triggerScreamerHowl(z) {
        for (const o of this.entities) {
            if (o.category !== 'zombie' || o === z) continue;
            if (Math.hypot(o.x - z.x, o.y - z.y) <= 280) o.frenzyTimer = 5;
        }
        this.particles.push({ x: z.x, y: z.y, radius: 10, expandRate: 520, color: '#f85149', life: 0.5, maxLife: 0.5 });
        if (this.isWorldPointVisible(z.x, z.y)) sfx.playZombieGroan();
    },

    getUnlockedMutants(waveNum) {
        return Object.keys(ZOMBIE_DEFS).filter(t => ZOMBIE_DEFS[t].unlockWave && ZOMBIE_DEFS[t].unlockWave <= waveNum && !ZOMBIE_DEFS[t].special && this.strainOpen(t));   // V15: + Alphas have their own (rare) roll; Infected strains: emerged ones only
    },

    updateHive(hive, dt) {
        if (hive.biomassNode) return;   // Story (biomass): a growth spreads creep, it does not breed (biomass.js)
        // Update 5 HIVE-MIND: hives answer strong nearby alerts by rousing their guards and birthing reinforcements
        hive.mindTimer = (hive.mindTimer === undefined ? Math.random() * 5 : hive.mindTimer) - dt;
        if (hive.mindTimer <= 0) {
            hive.mindTimer = 5;
            const goal = this.findHiveAlert(hive.x, hive.y, 1000, 2.0, false);
            // the hive's answer shares the alert's recruitment quota (and the LZ pool near the player's HQ)
            let budget = 0;
            if (goal) {
                budget = Math.max(0, this.alertQuota(this.alertStr[goal.cell]) - this.alertRecruits[goal.cell]);
                if (this.nearPlayerHq(goal.x, goal.y)) budget = Math.min(budget, Math.max(0, this.hqRecruitQuota() - (this.hqRecruits || 0)));
                budget = Math.min(10, Math.floor(budget));
            }
            if (goal && budget > 0) {
                let roused = 0;
                const claimOne = () => {
                    this.alertRecruits[goal.cell]++;
                    if (this.nearPlayerHq(goal.x, goal.y)) this.hqRecruits = (this.hqRecruits || 0) + 1;
                };
                this.forEachInRadius(hive.x, hive.y, 600, (z) => {
                    if (roused >= budget - 2) return;
                    if (z.category !== 'zombie' || z.targetId || z.waveGroupId || z.attackHq || z.hiveGoal) return;
                    z.hiveGoal = { x: goal.x + (Math.random() - 0.5) * 120, y: goal.y + (Math.random() - 0.5) * 120 };
                    z.hiveGoalTime = 30;
                    roused++;
                    claimOne();
                });
                const room = Math.max(0, HIVE_POP_CAP + 200 - (this.zombieCount || 0));
                for (let i = 0; i < Math.min(budget - roused, 4, room); i++) {
                    const ang = Math.random() * Math.PI * 2;
                    const sx = hive.x + Math.cos(ang) * (hive.radius + 16), sy = hive.y + Math.sin(ang) * (hive.radius + 16);
                    if (!this.isTileOpen(Math.floor(sx / TILE_SIZE), Math.floor(sy / TILE_SIZE))) continue;
                    const pool = hive.spawnPool || ['walker', 'runner'];
                    const nz = this.createZombie(this.strainType(pool[Math.floor(Math.random() * pool.length)]), sx, sy, false);   // Infected strains
                    nz.hiveGoal = { x: goal.x, y: goal.y };
                    nz.hiveGoalTime = 30;
                    claimOne();
                    if (this.zombieCount !== undefined) this.zombieCount++;
                }
                if (this.isEntityVisible(hive)) {
                    this.particles.push({ x: hive.x, y: hive.y, radius: hive.radius, expandRate: 260, color: '#f85149', life: 0.8, maxLife: 0.8 });
                    sfx.playZombieGroan();
                }
            }
        }
        hive.spawnTimer -= dt;
        if (hive.spawnTimer <= 0) {
            hive.spawnTimer = Math.max(9.5, hive.spawnInterval - this.surgeWave * 0.6);
            const activeZombies = this.zombieCount !== undefined ? this.zombieCount : this.entities.filter(e => e.category === 'zombie').length;
            // Update 4: hives birth a burst of up to 10 infected per cycle (10x), refilling the city up to a 10x cap
            let burst = Math.max(0, Math.min(ZOMBIE_POP_MULT, HIVE_POP_CAP - activeZombies));
            if (hive.njHive) burst = Math.min(burst, this.njHiveRoom());   // V14 (New Jersey Sector): the island hive fills its own island only
            for (let bi = 0; bi < burst; bi++) {
                const ang = Math.random() * Math.PI * 2;
                const sx = hive.x + Math.cos(ang) * (hive.radius + 16);
                const sy = hive.y + Math.sin(ang) * (hive.radius + 16);
                const tc = Math.floor(sx / TILE_SIZE);
                const tr = Math.floor(sy / TILE_SIZE);
                if (this.blockedGrid[tr] && !this.blockedGrid[tr][tc]) {
                    const pool = hive.spawnPool || ['walker', 'runner'];
                    let zType = this.strainType(pool[Math.floor(Math.random() * pool.length)]);   // Infected strains: a locked strain is born as an older one
                    // Update 3: as the infestation develops, hives increasingly birth mutated strains
                    const wavesDone = this.surgeWave - 1;
                    const mutants = this.getUnlockedMutants(wavesDone).filter(t => t !== 'abomination');
                    if (mutants.length > 0 && Math.random() < Math.min(0.3, 0.05 * (wavesDone - 2))) {
                        zType = mutants[Math.floor(Math.random() * mutants.length)];
                    }
                    if (this.rollAlphaBirth(hive)) zType = 'alpha';   // V15: rarely, an Alpha is born asleep in the city
                    const nz = this.createZombie(zType, sx + (Math.random() - 0.5) * 20, sy + (Math.random() - 0.5) * 20, false);
                    if (this.zombieCount !== undefined) this.zombieCount++;
                }
            }
        }
    }
});
