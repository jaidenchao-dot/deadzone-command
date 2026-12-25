'use strict';
// Projectiles, impacts, cruise missile, damage & death, hostility, target searches, impact effects

// V14 fix: GROUND FIRE AT AIRCRAFT — a shooter on the ground whose weapon is not made for air targets is "spraying the
// sky": only `hitChance` of its rounds aimed at an airborne aircraft connect, the rest fly past it (a `skyMiss` round
// hurts nobody when it comes down). Such shooters also pick ground targets first and only shoot at aircraft when no
// ground target is in range. Aircraft shooting at aircraft, the infected's Spitter acid (its own V6 accuracy model) and
// shooters flagged `antiAir` (entity or def) / weapons listed in `aaWeapons` are not affected; landed aircraft neither.
const AIR_FIRE = {
    hitChance: 0.1,          // share of a non-AA ground shooter's rounds that hit an airborne target
    spread: 0.5,             // rad — how far a miss strays from the line of fire
    overshoot: 70,           // px — a miss passes this far (×0.4–1.4) beyond the aircraft
    aaWeapons: new Set()     // weapons built for air targets (none in the current roster — a future AA gun goes here)
};

defineGameMethods({
    // V14 fix: can this shooter engage aircraft properly (air-to-air, a dedicated AA weapon or an `antiAir` unit / def)?
    antiAirCapable(shooter, weapon) {
        if (!shooter) return false;
        if (shooter.isAir || shooter.antiAir || AIR_FIRE.aaWeapons.has(weapon)) return true;
        const def = (typeof UNIT_DEFS !== 'undefined' && UNIT_DEFS[shooter.type]) || VEHICLE_DEFS[shooter.type] || BUILDING_DEFS[shooter.type] || null;
        return !!(def && def.antiAir);
    },

    // V14 fix: the airborne aircraft a ground shot is aimed at (or null when the rule does not apply)
    groundFireAtAir(shooter, weapon, aimId, tx, ty) {
        if (!shooter || shooter.isAir || shooter.faction === 'zombie' || weapon === 'acid' || weapon === 'bomb') return null;
        if (this.antiAirCapable(shooter, weapon)) return null;
        let t = aimId !== null && aimId !== undefined ? this.getEntityById(aimId) : null;
        if (!t) {   // call sites without an aim id: whatever hostile sits at the aim point
            let bd = Infinity;
            this.forEachInRadius(tx, ty, 14 + MAX_ENTITY_RADIUS, (e) => {
                if (!this.areHostile(shooter.faction, e.faction) || typeof e.hp !== 'number') return;
                const d = Math.hypot(e.x - tx, e.y - ty);
                if (d <= (e.radius || 10) + 14 && d < bd) { bd = d; t = e; }
            });
        }
        return t && t.isAir && !t.landed && t.hp > 0 && this.areHostile(shooter.faction, t.faction) ? t : null;
    },

    // V11.3: `opts.origin` = an explicit muzzle (the barrel of a twin howitzer that fired); `opts.targetId` = the entity
    // the shot was aimed at (defaults to the shooter's current aim, `_aimTid`, set by the engagement code) so an impact
    // can tell a wall from the turret mounted on it. Both optional — every existing call site is unchanged.
    fireProjectile(shooter, tx, ty, weaponType, opts = null) {
        // Update 10: rounds leave the actual muzzle (turret barrel tip / elevated position) and travel from there
        const o = (opts && opts.origin) ? opts.origin : ((shooter.category === 'vehicle' || shooter.onWall || shooter.elevated) ? this.muzzlePoint(shooter) : { x: shooter.x, y: shooter.y });
        const aimId = (opts && opts.targetId !== undefined) ? opts.targetId : (shooter._aimTid !== undefined ? shooter._aimTid : null);
        // V14 fix: a ground weapon not made for air targets mostly misses an aircraft aloft — the round flies past it
        let skyMiss = false;
        if (!(opts && opts.extra && opts.extra.payload)) {
            const air = this.groundFireAtAir(shooter, weaponType, aimId, tx, ty);
            if (air && Math.random() >= AIR_FIRE.hitChance) {
                skyMiss = true;
                const a = Math.atan2(air.y - o.y, air.x - o.x) + (Math.random() - 0.5) * AIR_FIRE.spread;
                const over = (air.radius || 20) + AIR_FIRE.overshoot * (0.4 + Math.random());
                tx = air.x + Math.cos(a) * over; ty = air.y + Math.sin(a) * over;
            }
        }
        // Veterancy: an aimed round from a player soldier hits only as often as his marksmanship allows (a miss flies
        // past the target and may still hit whatever stands there); his rank scales the round's damage
        const vs = skyMiss ? null : this.vetShot(shooter, weaponType, aimId, o, tx, ty);
        if (vs) { tx = vs.tx; ty = vs.ty; }
        const dx = tx - o.x;
        const dy = ty - o.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const NEW_WEAPON_SPEED = { rockets: 430, bomb: 240, hellfire: 620, flame: 360, grenade: 420 };   // V13: HAVOC incendiary grenade
        const speed = (opts && opts.speed) || NEW_WEAPON_SPEED[weaponType] || (weaponType === 'artillery' ? 460 : (weaponType === 'cannon' ? 580 : (weaponType === 'acid' ? 320 : 760)));
        const soundType = { rockets: 'cannon', bomb: 'artillery', hellfire: 'cannon', flame: 'shotgun', grenade: 'shotgun' }[weaponType] || weaponType;

        // Update 5 HIVE-MIND: the infestation hears the player's gunfire (louder weapons carry further)
        if (shooter.faction === 'player') this.raiseAlert(shooter.x, shooter.y, HEAVY_EXPLOSIVE_WEAPONS.has(weaponType) ? 0.5 : 0.12);
        if (!(opts && opts.quiet) && (shooter.faction === 'player' || ((shooter.faction === 'merc' || shooter.faction === 'survivor') && this.isWorldPointVisible(shooter.x, shooter.y)))) {   // V13: opts.quiet (carpet sticks: one whistle per row)
            // Update 5: weapon-specific launch sounds, quieter with distance from the camera
            if (weaponType === 'rockets' || weaponType === 'hellfire') sfx.at(shooter.x, shooter.y).playLaunchWhoosh(weaponType === 'rockets');
            else if (weaponType === 'bomb') sfx.at(shooter.x, shooter.y).playBombWhistle();
            else if (weaponType === 'flame') sfx.at(shooter.x, shooter.y).playFlame();
            if (weaponType !== 'flame' && weaponType !== 'bomb') sfx.at(shooter.x, shooter.y).playGunshot(soundType);
        }

        // straight ground fire can be stopped by a solid wall section on its way (lobbed / air / elevated fire can't)
        // V15: a round aimed at a Climber up on a wall / roof goes over the wall top instead of into it
        const aimed = aimId !== null && aimId !== undefined ? this.getEntityById(aimId) : null;
        const highAim = !!aimed && aimed.category === 'zombie' && !!(aimed.topWall || aimed.climb || aimed.roof);
        const ground = !highAim && !shooter.isAir && !shooter.elevated && !shooter.onWall && !shooter.roof && !HEAVY_EXPLOSIVE_WEAPONS.has(weaponType) && weaponType !== 'acid';
        this.projectiles.push({
            x: o.x,
            y: o.y,
            vx: (dx / dist) * speed,
            vy: (dy / dist) * speed,
            traveled: 0,
            maxDist: dist,
            faction: shooter.faction,
            damage: shooter.damage,
            splash: shooter.splash || 0,
            weapon: weaponType,
            ground,
            // V11.3: where the shot came from & what it was aimed at (horde response, wall-vs-mounted-turret damage)
            sx: o.x, sy: o.y, shooterId: shooter.id !== undefined ? shooter.id : null, targetId: aimId
        });
        if (opts && opts.extra) Object.assign(this.projectiles[this.projectiles.length - 1], opts.extra);   // V13: HAVOC burn / incendiary rounds
        if (skyMiss) this.projectiles[this.projectiles.length - 1].skyMiss = true;   // V14 fix: sprayed into the sky — hits nothing
        if (vs) {   // Veterancy: rank damage + who earns the experience (the soldier, also for HAVOC slots / Humvee windows)
            const pr = this.projectiles[this.projectiles.length - 1];
            if (vs.mult !== 1 && pr.damage > 0) pr.damage = Math.round(pr.damage * vs.mult);
            pr._vu = vs.unit;
        }
        // V13: the flame round stays the damage carrier (unchanged); what the player sees is the continuous stream
        if (weaponType === 'flame') this.noteFlameShot(shooter, tx, ty, o);
    },

    // V11.3: the bullet landed next to several hostiles — which one does it hit? The entity it was aimed at when that is
    // within reach; otherwise the nearest, except that a WALL-MOUNTED TURRET is never hit by a stray round meant for its
    // wall (soldiers and zombies shooting the barrier damage the barrier; the elevated gun is only hit when aimed at,
    // or by an explosion — see the splash branch). Returns null when nothing is hit.
    pickDirectHit(p) {
        const cands = [];
        this.forEachInRadius(p.x, p.y, 14 + MAX_ENTITY_RADIUS, (ent) => {
            if (!this.areHostile(p.faction, ent.faction)) return;
            const d = Math.hypot(ent.x - p.x, ent.y - p.y);
            if (d <= ent.radius + 14) cands.push([ent, d]);
        });
        if (!cands.length) return null;
        if (p.targetId !== null && p.targetId !== undefined) {
            const aimed = cands.find(([e]) => e.id === p.targetId);
            if (aimed) return aimed[0];
        }
        cands.sort((a, b) => a[1] - b[1]);
        for (const [e] of cands) {
            if (e.category === 'building' && e.type === 'turret' && e.mountedOn && cands.some(([w]) => w.id === e.mountedOn)) continue;   // the wall takes it
            return e;
        }
        return cands[0][0];
    },

    // Veterancy: damage dealt by this impact is credited to the soldier who fired it (damageEntity reads _dmgBy)
    applyProjectileImpact(p) {
        const prev = this._dmgBy;
        this._dmgBy = p._vu || null;
        try { this.projectileImpactCore(p); } finally { this._dmgBy = prev; }
    },

    projectileImpactCore(p) {
        if (p.skyMiss) return;   // V14 fix: a round that missed an aircraft aloft comes down harmlessly
        if (p.missionId) this.onMissionImpact(p.missionId, p.x, p.y);   // V11: fire mission feedback (real impact point)
        if (p.incendiary || p.burn) this.havocImpactExtras(p);         // V13: HAVOC flamethrower / incendiary grenade set targets alight
        if (p.payload && this.onPayloadImpact(p)) return;              // V13: Bomber payloads (atomic handled there entirely)
        if (p.splash > 0) {
            const heavy = HEAVY_EXPLOSIVE_WEAPONS.has(p.weapon);
            if (heavy) {
                // Update 10.1: staged explosion (flash, fireball, shock ring, sparks, debris, smoke, crater) sized to
                // the weapon's real blast radius — replaces the V5 flash / ring / smoke set
                this.spawnExplosion(p.x, p.y, p.splash, p.fxKind || p.weapon);   // V13: payload explosion kind (napalm / carpet)
                // V13: the city's buildings take localised structural damage around the ACTUAL impact point, from the
                // weapon's own damage & blast radius (entity damage below is unchanged)
                this.damageCityStructuresAt(p.x, p.y, p.splash, p.damage);
            } else if (p.weapon === 'autocannon') {
                // V13: 30mm HE rounds burst as compact pixel-art puffs (no sound / crater / shove — visuals only)
                this.spawnExplosion(p.x, p.y, Math.max(8, p.splash), 'micro', { quiet: true, noDecal: true });
            } else {
                this.spawnImpactParticles(p.x, p.y, p.weapon === 'acid' ? '#7ee787' : (p.weapon === 'flame' ? '#ff9b42' : '#ffa657'), p.weapon === 'flame' ? 7 : 12);
            }
            const hits = [];
            this.forEachInRadius(p.x, p.y, p.splash + MAX_ENTITY_RADIUS, (ent) => {
                // V11: artillery shells hurt friendly troops, vehicles & structures too (same falloff, once per blast)
                if (!this.areHostile(p.faction, ent.faction) && !this.blastHitsFriendly(p.ffw || p.weapon, p.faction, ent)) return;
                if (p.payload && ent.isAir && !ent.landed) return;   // V13: a falling bomb's ground blast never reaches aircraft aloft
                const d = Math.hypot(ent.x - p.x, ent.y - p.y);
                if (d <= p.splash + ent.radius) hits.push([ent, d]);
            });
            const falloffWeapon = FX.FALLOFF_WEAPONS.has(p.weapon);
            const bk = p.fxKind || p.weapon;   // V13: payload kinds have their own shove strength
            const blast = heavy ? { x: p.x, y: p.y, R: p.splash, kind: bk, power: FX.KB[bk] || FX.KB[p.weapon] || 150 } : null;
            // damage first (every target exactly once), then the physical shove on whoever is still standing
            for (const [ent, d] of hits) {
                let dmg;
                if (falloffWeapon) {
                    // Update 10.1: continuous distance falloff for artillery & missiles — full damage at the centre,
                    // 75% half-way out, nothing at or beyond the blast radius. Distance is measured to the target's
                    // edge, so a hive or vehicle sitting under the blast still takes the full hit.
                    const f = this.blastFalloff(Math.max(0, d - ent.radius), p.splash);
                    if (f <= 0) continue;
                    dmg = Math.round(p.damage * f);
                } else {
                    const falloff = Math.max(0.4, 1 - d / (p.splash + ent.radius + 10));   // V5 rule for every other splash weapon
                    dmg = Math.round(p.damage * falloff);
                }
                if (blast) this._blast = { x: blast.x, y: blast.y, R: blast.R, kind: blast.kind, power: blast.power, dmg, dist: d };
                if (ent.category === 'zombie' && p.faction === 'player') this.onZombieHit(ent, p);   // V11.3: the horde learns where the fire came from
                this._hitFrom = { x: p.x, y: p.y };   // V13: direction of the hit (HAVOC Bulwark frontal shield)
                this.damageEntity(ent, dmg, p.faction);
                this._blast = null; this._hitFrom = null;
            }
            if (blast) this.applyBlastKnockback(p.x, p.y, p.splash, FX.KB[bk] ? bk : p.weapon, hits);
        } else {
            const sparkCol = p.weapon === 'strafe' ? '#ffd166' : (p.faction === 'player' ? '#f2cc60' : (p.faction === 'merc' ? '#ff8e5a' : (p.faction === 'survivor' ? '#a5d6ff' : '#7ee787')));
            this.spawnImpactParticles(p.x, p.y, sparkCol, 4);
            const hit = this.pickDirectHit(p);   // V11.3: aimed target first; a wall shields the turret mounted on it from stray rounds
            if (hit) {
                if (hit.category === 'zombie' && p.faction === 'player') this.onZombieHit(hit, p);   // V11.3
                // V11.7: Minigun Turret rounds lose half their effect against heavy targets
                this._hitFrom = { x: p.sx !== undefined ? p.sx : p.x, y: p.sy !== undefined ? p.sy : p.y };   // V13: where the round came from
                this.damageEntity(hit, p.heavyMult && this.isHeavyTarget(hit) ? Math.max(1, Math.round(p.damage * p.heavyMult)) : p.damage, p.faction);
                this._hitFrom = null;
            }
        }
    },

    detonateCruiseMissile(wx, wy, missionId = null) {
        const blastRadius = 155;
        // Update 10.1: the biggest explosion in the game (global: always drawn & heard), deep crater, camera shake
        this.spawnExplosion(wx, wy, blastRadius, 'missile', { global: true });
        const mat = this.surfaceMaterialAt(wx, wy);
        if (mat !== 'water') { this.decals.push({ x: wx, y: wy, radius: 52, color: 'rgba(10, 12, 15, 0.72)', k: 'cr', m: mat === 'soil' ? 'soil' : 'paved', v: 1 }); while (this.decals.length > 140) this.decals.shift(); }
        this.damageCityStructuresAt(wx, wy, blastRadius, 780);   // V13: the strike guts every city section near the impact
        this.raiseAlert(wx, wy, 3);

        const hits = [];
        for (let i = this.entities.length - 1; i >= 0; i--) {
            const ent = this.entities[i];
            // Hits every faction hostile to the player (zombies, hives, mercenaries & bandit structures)
            // V11: ... and the player's own forces / structures and allied survivors caught in the blast (friendly fire)
            if (ent && (this.areHostile('player', ent.faction) || this.blastHitsFriendly('missile', 'player', ent))) {
                const d = Math.hypot(ent.x - wx, ent.y - wy);
                if (d <= blastRadius + ent.radius) hits.push([ent, d]);
            }
        }
        for (const [ent, d] of hits) {
            if (ent._removed) continue;
            const maxDmg = (ent.category === 'hive' || ent.category === 'mercstruct') ? 920 : 780;
            // Update 10.1: distance falloff (full at the centre, zero at the 155 px edge; measured to the target's edge)
            const f = this.blastFalloff(Math.max(0, d - ent.radius), blastRadius);
            if (f <= 0) continue;
            const dmg = Math.round(maxDmg * f);
            this._blast = { x: wx, y: wy, R: blastRadius, kind: 'missile', power: FX.KB.missile, dmg, dist: d };
            this.damageEntity(ent, dmg, 'player');
            this._blast = null;
        }
        this.applyBlastKnockback(wx, wy, blastRadius, 'missile', hits);
        if (missionId) this.onMissionImpact(missionId, wx, wy);   // V11
        this.showRadio('💥 TACTICAL CRUISE MISSILE IMPACT CONFIRMED!');
    },

    // Update 10.1: a death counts as "severe" (gore, body thrown hard) when a strong blast landed close or the hit
    // overkilled the target by a wide margin. Random so identical strikes don't always look the same.
    isSevereDeath(ent, blast) {
        if (!blast || !(blast.R > 0)) return false;
        const closeness = 1 - Math.min(1, blast.dist / (blast.R + (ent.radius || 0)));
        const over = blast.dmg / Math.max(1, ent.maxHp || 1);
        return ((blast.power || 0) * closeness > 170 || over > 1.6) && Math.random() < 0.75;
    },

    damageEntity(ent, amount, srcFaction = null) {
        if (!ent || typeof ent.hp !== 'number' || ent.hp <= 0) return;
        if (ent.railFlat) return;   // V14: track / platforms / signals are indestructible infrastructure
        if (ent.samSite) return;    // owner request (V15): the New Jersey anti-air (SAM sites) is invincible — nothing damages it, atomic blasts included
        if (ent.biomass) return;   // Story (biomass): the heart cannot be harmed (yet)
        if (ent.storyVip && (ent.downed || ent.hp - amount <= 0)) { if (ent.category === 'unit') { if (!ent.downed) this.storyVipDowned(ent); } else ent.hp = Math.max(1, ent.hp); return; }   // Story: Dr. Voss goes down, she is not killed
        if ((ent.ctHold || ent.ctSafeUntil) && this.ctProtected(ent)) return;   // owner request (contracts fixes): contract survivors / convoy hold out until you arrive (+ a short grace)
        if (ent.category === 'traincar') { amount = this.trainDamageTaken(ent, amount); if (!(amount > 0)) return; }   // V14 (train damage): armour; wrecks take no more
        if (ent.type === 'riot' && ent.category === 'unit') { amount = this.riotAbsorb(ent, amount, srcFaction); if (!(amount > 0)) return; }   // owner request (V15): riot shield
        if (ent.havoc) amount = this.havocAbsorb(ent, amount);
        else if (ent.category === 'zombie' && ent.radUntil > this.elapsedTime) amount *= RADIATION.taken;   // V13: irradiated infected shrug off some damage   // V13: stimulant / Bulwark shield / 200 HP belt shield first, the excess carries over
        const hp0 = ent.hp;
        ent.hp -= amount;
        // Veterancy & morale: a hit shakes a soldier; damage a soldier deals earns him experience
        if (ent.category === 'unit' && ent.faction === 'player') this.moraleOnHit(ent, amount);
        if (this._dmgBy && amount > 0 && this.areHostile('player', ent.faction)) this.vetCredit(this._dmgBy, ent, Math.min(amount, Math.max(0, hp0)), ent.hp <= 0);
        // Any hit on a bandit puts its whole camp on alert (extended aggro & pursuit)
        if (ent.faction === 'merc' && ent.campId) {
            const camp = this.mercCamps.find(c => c.id === ent.campId);
            if (camp) camp.alertTimer = 6;
        }
        if (ent.hp <= 0) {
            if (ent.category === 'traincar') this.railWreckCar(ent, srcFaction);   // V14 (train damage): a wreck stays on the track
            else this.killEntity(ent, srcFaction);
        }
    },

    killEntity(ent, srcFaction = null) {
        if (ent && ent.category === 'traincar' && !ent._railRemove) { this.railWreckCar(ent, srcFaction); return; }   // V14 (train damage): never removed, wrecked
        const idx = this.entities.indexOf(ent);
        if (idx === -1) return;
        this.entities.splice(idx, 1);
        ent._removed = true;
        this.selectedIds.delete(ent.id);
        if (ent.grabbed && ent.grabbed.length) this.onHeliGrabDeath(ent);   // V15: the infected hanging on fall off
        if (ent.solidWall) { this.rebuildWallIndex(); this._navCheckT = 0; }   // V14 (world update): a compound / merc wall section is gone
        const byPlayer = !srcFaction || srcFaction === 'player';
        // V14 fix: a soldier killed BY THE INFECTED (claws, acid, a bloater burst …) rises as one of them — infected or not
        const rises = srcFaction === 'zombie' && ent.faction === 'player' && ent.category === 'unit' && !ent.isAir;
        if (ent.samSite) this.onSamSiteDestroyed(ent);
        if (ent.robbery) this.onRobberLost(ent);   // Random events: the getaway truck spills the stolen cargo   // V14 (New Jersey Sector): a destroyed SAM site stays destroyed
        this.storyOnKill(ent, byPlayer);   // Story: kill counts, Dr. Voss, Commander Rourke
        if (ent.contractId) this.onContractEntityKilled(ent, byPlayer);   // Contracts: a boss / scientist / relay / convoy vehicle
        if (ent.faction === 'player' && (ent.category === 'unit' || ent.category === 'vehicle')) this.ctNoteLoss(ent);   // owner request (contracts fixes): NO CASUALTIES bonus
        if (ent.category === 'traincar') this.onTrainCarLost(ent);   // V14: cargo spills, passengers bail out, the train splits
        else if (ent.category === 'building' && (ent.railGate || ent.type === 'stationmgr')) this.onRailPieceRemoved(ent);
        // Update 10: nobody keeps a queued order that pointed at the dead entity
        this.purgeOrdersFor(ent.id);
        // V11: special items the casualty carried fall to the ground next to it (recoverable, never duplicated)
        if (ent.itemIds && ent.itemIds.length) this.dropItemsOnDeath(ent);
        // Update 10.1: everything destroyed leaves something behind — a body (thrown / mutilated by blasts), a
        // type-specific wreck (aircraft fall first) or rubble. Pure visuals: no AI, no collision, no gameplay state.
        const blast = this._blast || null;
        if (ent.vtype) {   // V14 (world update): a mercenary armoured car leaves the wreck of its type
            this.spawnWreck(Object.assign({}, ent, { type: ent.vtype, category: 'vehicle' }), blast);
            this.spawnExplosion(ent.x, ent.y, (ent.radius || 20) * 1.7, 'vehicle');
        } else if (ent.category === 'vehicle') {
            this.spawnWreck(ent, blast);
            if (!(ent.isAir && !ent.landed)) this.spawnExplosion(ent.x, ent.y, (ent.radius || 20) * 1.7, 'vehicle');
        } else if (ent.category === 'unit' || ent.category === 'merc' || ent.category === 'survivor' || ent.category === 'zombie' || ent.category === 'droid') {
            if (!rises) this.spawnCorpse(ent, blast, this.isSevereDeath(ent, blast));   // a soldier who rises leaves no body
        } else if (ent.category === 'building' || ent.category === 'mercstruct' || ent.category === 'fort') {
            const light = ent.type === 'wall' || ent.type === 'gate' || ent.category === 'fort' || ent.solidWall;
            const R = ent.category === 'building' ? (ent.size || 1) * TILE_SIZE * 0.55 : (ent.radius || 16) * 1.4;
            if (light) this.spawnExplosion(ent.x, ent.y, Math.max(14, R * 0.6), 'small', { quiet: ent.category !== 'building' });
            else this.spawnExplosion(ent.x, ent.y, R, 'building', { quiet: ent.category === 'mercstruct' && !byPlayer && !this.isEntityVisible(ent) });
            this.decals.push({ x: ent.x, y: ent.y, radius: Math.max(10, R * 0.8), color: 'rgba(58, 54, 50, 0.45)' });   // rubble
            while (this.decals.length > 140) this.decals.shift();
        }

        if (ent.faction === 'zombie') {
            // Player gets kill credit & scrap bounty; zombies killed by bandits/militia don't pay out
            if (byPlayer) {
                this.kills++;
                if (ent.scrapReward) this.depositIncome(ent.x, ent.y, ent.scrapReward, 0);   // V13: into storage (covering network first)
            }
            // Update 10.1: a smaller blood splash under the body (the corpse itself replaces the V9 puddle)
            this.decals.push({ x: ent.x, y: ent.y, radius: ent.radius * (ent.category === 'hive' ? 0.9 : 0.55), color: 'rgba(92, 24, 34, 0.5)' });
            if (this.decals.length > 140) this.decals.shift();
            this.spawnImpactParticles(ent.x, ent.y, '#b84242', ent.category === 'hive' ? 28 : 6);
            // V15: Alphas remember where infected die (kill zones); a dead Alpha's horde falls apart
            if (byPlayer && ent.category === 'zombie') this.noteInfectedLoss(ent.x, ent.y);
            if (ent.type === 'alpha') this.onAlphaKilled(ent);

            // Update 3: Bloaters rupture in a caustic burst that hurts every living faction nearby
            if (ent.type === 'bloater') {
                const bdef = ZOMBIE_DEFS.bloater;
                this.spawnExplosion(ent.x, ent.y, bdef.burstRadius, 'bloater');   // Update 10.1: acid burst visuals & shove
                const burstHits = [];
                this.forEachInRadius(ent.x, ent.y, bdef.burstRadius + MAX_ENTITY_RADIUS, (o) => {
                    if (o.isAir || !this.areHostile('zombie', o.faction)) return;
                    if (this.isElevatedTurret(o)) return;   // V11.4: the burst of a body at the foot of a wall hits the wall, not the gun on top
                    const d = Math.hypot(o.x - ent.x, o.y - ent.y);
                    if (d <= bdef.burstRadius + (o.radius || 0)) burstHits.push([o, d]);
                });
                for (const [o, d] of burstHits) {
                    const dmg = Math.round(bdef.burstDamage * Math.max(0.4, 1 - d / (bdef.burstRadius + 20)));
                    this._blast = { x: ent.x, y: ent.y, R: bdef.burstRadius, kind: 'bloater', power: FX.KB.bloater, dmg, dist: d };
                    this.meleeDamage(o, dmg, 'zombie');
                    this._blast = null;
                }
                this.applyBlastKnockback(ent.x, ent.y, bdef.burstRadius, 'bloater', burstHits);
            }

            if (ent.category === 'hive' && ent.biomassNode) {   // Story (biomass): a growth, not a hive
                this.spawnExplosion(ent.x, ent.y, ent.radius * 1.5, 'building', { quiet: true });
                sfx.playExplosion(1.2);
                this.onBiomassNodeKilled(ent);
            } else if (ent.category === 'hive') {
                this.spawnExplosion(ent.x, ent.y, ent.radius * 1.5, 'building', { quiet: true });
                sfx.playExplosion(1.4);
                const remHives = this.entities.filter(e => e.category === 'hive' && !e.biomass && !e.biomassNode).length;
                this.showRadio(`🔥 ${ent.name.toUpperCase()} ERADICATED! (${remHives} HIVES REMAINING)`);
                this.updateDistrictStates(false);
            }
        } else if (ent.faction === 'player') {
            // V13 (resource storage): a destroyed storage node spills its stock as salvage, a destroyed truck / engineer
            // drops what it carried; deliveries re-plan; statistics
            this.statLoss(ent);
            if (ent.category === 'building' && (ent.type === 'storage' || ent.type === 'hq' || ent.type === 'supplydepot')) this.onStorageNodeLost(ent, 'destroyed');
            if (ent.res && ent.category !== 'building') this.onResCarrierLost(ent);
            if (ent.category === 'building') this.resMarkDirty();
            // Update 10: fortification consequences & queue hygiene
            if (ent.category === 'building' && ent.type === 'wall') this.onWallDestroyed(ent);
            if (ent.category === 'building' && ent.type === 'turret' && ent.mountedOn) { const w = this.getEntityById(ent.mountedOn); if (w && w.mountedTurret === ent.id) w.mountedTurret = null; }
            if (ent.category === 'building' && ent.underConstruction) this.releaseSiteWorkers(ent);
            if (ent.onWall) { const w = this.getEntityById(ent.onWall); if (w && w.occupants) { const k = w.occupants.indexOf(ent.id); if (k !== -1) w.occupants.splice(k, 1); } }
            if (ent.supply && ent.jobs) ent.jobs.forEach(j => { const t = this.getEntityById(j.id); if (t && t._svJob === ent.id) t._svJob = null; });
            if (ent.category === 'building' && ent.type === 'trainingcenter') this.onTrainingCenterLost(ent);
            if (ent.category === 'building' && ent.type === 'droidstation') this.onDroidStationLost(ent, false);   // owner request (V15)
            if (ent.category === 'droid') this.onDroidLost(ent);
            if (ent.category === 'building' && ent.type === 'housing') this.onRestHouseLost(ent);   // owner request (V15): resting troops evacuate
            if (ent.category === 'building' && (ent.type === 'supplydepot' || ent.type === 'supplyfactory')) this.onSupplyHolderLost(ent, 'destroyed');   // owner request (V15 additions): trainees evacuate
            if (ent.category === 'building' && ent.type === 'airbase') {
                const lost = ent.storedHelis.length + ent.storedPlanes.length;
                if (lost > 0) this.showRadio(`💥 AIRBASE DESTROYED — ${lost} STORED AIRCRAFT LOST!`);
            }
            if (ent.category === 'building' && ent.type === 'collector' && ent.depotId) {
                const dep = this.entities.find(d => d.id === ent.depotId);
                if (dep) dep.claimedBy = null;
            }
            // (Update 10.1: the explosion, wreck or rubble was already produced above)
            if (ent.category === 'unit') this.spawnImpactParticles(ent.x, ent.y, '#b84242', 6);
            // Update 3: crews & passengers bail out of a destroyed vehicle instead of dying with it
            if (ent.category === 'vehicle' && ent.passengers && ent.passengers.length > 0) {
                if (this.samLoseAboard(ent)) {} else   // V14 fix: shot down over SAM-defended New Jersey — nobody bails out onto the island
                this.ejectPassengers(ent);
            }
            if (rises) this.riseAsZombie(ent);   // V14 fix
            if (ent.category === 'unit' || ent.category === 'vehicle') this.moraleOnAllyLost(ent, rises);   // Veterancy & morale: comrades nearby lose heart
        } else if (ent.faction === 'merc') {
            if (ent.category === 'merc') {
                if (byPlayer) {
                    this.mercKills++;
                    this.depositIncome(ent.x, ent.y, ent.vtype ? 60 : 10, 0);
                }
                this.decals.push({ x: ent.x, y: ent.y, radius: ent.radius * 0.55, color: 'rgba(110, 30, 26, 0.5)' });
                if (this.decals.length > 140) this.decals.shift();
                this.spawnImpactParticles(ent.x, ent.y, '#ff7b72', 6);
            } else {
                if (ent.type === 'bunker' || ent.type === 'mbarracks') this.onMercStrongholdDestroyed(ent, byPlayer);   // V14 (world update): + settlement barracks
            }
        } else if (ent.faction === 'survivor') {
            if (ent.category === 'survivor' && !ent.vtype) this.spawnImpactParticles(ent.x, ent.y, '#a5d6ff', 6);
            if (ent.category === 'survivor' && !ent.vtype) {   // (Contracts: a convoy vehicle is no survivor lost)
                this.survivorsLost++;
                this.decals.push({ x: ent.x, y: ent.y, radius: ent.radius * 0.55, color: 'rgba(92, 24, 34, 0.45)' });
                if (this.decals.length > 140) this.decals.shift();
                if (this.elapsedTime - this.lastSurvivorLossRadio > 6) {
                    this.lastSurvivorLossRadio = this.elapsedTime;
                    sfx.playRadioAck('alert');
                    this.showRadio(`✝ SURVIVOR LOST: ${ent.name.toUpperCase()} WAS KILLED.`);
                }
            }
        }
    },

    // ========================================================================
    // UPDATE 2: FACTION RELATIONS & TARGETING
    // ========================================================================
    areHostile(a, b) {
        if (!a || !b || a === b) return false;
        if (a === 'neutral' || b === 'neutral') return false;
        // Player forces and civilian survivors are allies; every other pairing is hostile
        if ((a === 'player' && b === 'survivor') || (a === 'survivor' && b === 'player')) return false;
        // V14 (New Jersey Sector): the abandoned base's automated defences (SAM sites) fight the player only
        if (a === 'military' || b === 'military') return a === 'player' || b === 'player';
        return true;
    },

    // Update 4 FIX: `canHitAir` lets ranged zombie variants (Acid Spitters) detect & target aircraft.
    // may `src` pick `ent` as a target at all? (the filters of findNearestHostile, shared with the infected's own search
    // findZombieTarget — zombies.js)
    hostileCandidateOk(src, ent, canHitAir) {
        if (ent === src || ent.faction === src.faction) return false;   // Optimization pass: same side = never hostile (areHostile(a, a) is false) — the cheap test first
        if (isRailInert(ent)) return false;   // V14: trains and track are never picked as targets
        if (src.robbery && ent.category === 'traincar') return false;   // Random events: train robbers damage the train once, they never shoot it to pieces
        if (!this.areHostile(src.faction, ent.faction)) return false;
        if (typeof ent.hp !== 'number') return false;
        if (ent.downed || ent.biomass) return false;   // Story: Dr. Voss while down; the invulnerable biomass heart
        if (src.faction === 'zombie' && ent.isAir && !canHitAir) return false;
        if (src.faction === 'zombie' && ent.isAir && ent.type === 'bomber' && this.bomberHiddenFromZombies(ent)) return false;   // V13: above 6,000 m the infected cannot detect a Bomber
        // Update 10: melee attackers cannot reach soldiers standing on top of a wall (they go for the wall instead)
        if (ent.onWall && src.category === 'zombie' && !canHitAir && src.type !== 'climber') return false;   // V15: a Climber goes up to them
        if (src.category === 'zombie' && INFILTRATORS.has(src.type) && (ent.type === 'wall' || ent.type === 'gate' || ent.solidWall)) return false;   // V15: over / under it, not through it
        if (ent.category === 'building' && ent.type === 'turret' && ent.mountedOn && src.category === 'zombie' && !canHitAir) return false;   // V11.3: nor a turret mounted on a wall — the wall is the melee target
        if (ent.category === 'building' && ent.type === 'gate' && ent.isOpen) return false;
        if (ent.ruined) return false;   // V14 (world update): abandoned ruins of the old base are nobody's target
        if (ent.samSite) return false;  // owner request (V15): invincible SAM sites are not worth a round
        if (ent.captive) return false;   // V14 (prisoners): captives in a pen are nobody's target
        if ((ent.ctHold || ent.ctSafeUntil) && this.ctProtected(ent)) return false;   // owner request (contracts fixes): holding out — not a target
        if ((ent.roof || ent.roofClimb) && !this.roofTargetable(src, ent)) return false;   // V14 (world update): rooftop concealment
        if (src.faction === 'merc' && src.category === 'merc' && !this.hasFireLine(src, ent)) return false;
        return true;
    },
    // Previously every zombie skipped flying units here, so spitters could never engage helicopters/planes.
    findNearestHostile(src, range, canHitAir = false) {
        let best = null;
        let bestDist = range;
        // V14 fix: ground shooters without an anti-air weapon go for ground targets first; an aircraft aloft is only
        // picked when nothing on the ground is in range (they would mostly miss it — AIR_FIRE)
        const groundFirst = src.faction !== 'zombie' && !src.isAir && !this.antiAirCapable(src, src.weapon);
        let bestAir = null, bestAirDist = range;
        this.forEachInRadius(src.x, src.y, range, (ent) => {
            if (!this.hostileCandidateOk(src, ent, canHitAir)) return;
            const d = Math.hypot(ent.x - src.x, ent.y - src.y);
            if (groundFirst && ent.isAir && !ent.landed) {
                if (d <= bestAirDist) { bestAirDist = d; bestAir = ent; }
                return;
            }
            if (d <= bestDist) {
                bestDist = d;
                best = ent;
            }
        });
        return best || bestAir;
    },

    findNearestPlayerMobile(x, y, range) {
        let best = null;
        let bestDist = range;
        for (const ent of this.entities) {
            if (ent.faction !== 'player' || (ent.category !== 'unit' && ent.category !== 'vehicle')) continue;
            const d = Math.hypot(ent.x - x, ent.y - y);
            if (d <= bestDist) {
                bestDist = d;
                best = ent;
            }
        }
        return best;
    },

    // Update 10: optional `filter(ent)` lets callers skip enemies they have no line of fire to
    findNearestEnemy(x, y, range, ignoreFog = false, filter = null) {
        let best = null;
        let bestDist = range;
        this.forEachInRadius(x, y, range, (ent) => {
            if (ent.faction !== 'zombie' && ent.faction !== 'merc') return;
            const d = Math.hypot(ent.x - x, ent.y - y);
            if (d <= bestDist) {
                if (!ignoreFog) {
                    const tc = Math.floor(ent.x / TILE_SIZE);
                    const tr = Math.floor(ent.y / TILE_SIZE);
                    if (!this.fog[tr] || this.fog[tr][tc] < 2) return;
                }
                if (filter && !filter(ent)) return;
                bestDist = d;
                best = ent;
            }
        });
        return best;
    },

    findNearestPlayerTarget(x, y, range) {
        let best = null;
        let bestDist = range;
        for (const ent of this.entities) {
            if (ent.faction !== 'player') continue;
            if (ent.isAir || isRailInert(ent)) continue;   // V14
            if (ent.category === 'building' && ent.type === 'gate' && ent.isOpen) continue;
            const d = Math.hypot(ent.x - x, ent.y - y);
            if (d <= bestDist) {
                bestDist = d;
                best = ent;
            }
        }
        return best;
    },

    // Update 5: combat effects
    spawnSmoke(x, y, count = 3, scale = 1) {
        for (let i = 0; i < count; i++) {
            this.addParticle({
                x: x + (Math.random() - 0.5) * 24 * scale, y: y + (Math.random() - 0.5) * 24 * scale,
                vx: (Math.random() - 0.5) * 12, vy: -8 - Math.random() * 14,
                radius: (8 + Math.random() * 8) * scale, expandRate: 14 * scale, smoke: true,
                color: i % 2 ? '#3a3f47' : '#4b525c', life: 1.1 + Math.random() * 0.8, maxLife: 1.9
            });
        }
    },

    spawnDebris(x, y, count = 5) {
        for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2, spd = 90 + Math.random() * 140;
            this.addParticle({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, size: 2 + Math.random() * 2,
                color: i % 3 ? '#8b949e' : '#ffa657', life: 0.35 + Math.random() * 0.3, maxLife: 0.65 });
        }
    },

    spawnImpactParticles(x, y, color, count = 6) {
        for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 25 + Math.random() * 85;
            this.addParticle({   // Update 10.1: particle budget
                x, y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                size: 3,
                color,
                life: 0.25 + Math.random() * 0.25,
                maxLife: 0.5
            });
        }
    }
});
