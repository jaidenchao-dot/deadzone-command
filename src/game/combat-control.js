'use strict';
// Update 10: COMBAT CONTROL — magazines & reloading, Auto Pursue, Strict Targeting, independent turrets, fire lines
// ---------------------------------------------------------------------------------------------------------------
// Command priority (1.3): 1. Strict target  2. the player's right-click target (unchanged V9 behaviour)
//                         3. automatic combat: nearest valid enemy in range  4. Auto Pursue (OFF by default) decides
//                         whether an idle unit may walk toward enemies it can see but not reach.
defineGameMethods({
    // ------------------------------------------------------------------ magazines ------------------------------
    magazineSpec(ent, secondary = false) {
        if (!ent) return null;
        if (secondary) return MAGAZINE_OVERRIDES[ent.type + '_secondary'] || null;
        if (ent.category === 'building') {
            if (ent.type !== 'turret') return null;
            const ts = this.turretSpec(ent);   // V11.7: a specialization brings its own belt / magazine
            return ts ? { mag: ts.mag, reload: ts.reload } : MAGAZINE_OVERRIDES.turret;
        }
        if (ent.faction !== 'player') return null;              // bandits / militia keep the V9 unlimited belts
        if (ent.havoc) return null;                             // V13: HAVOC Marines keep one magazine per weapon slot (ent.hw, havoc.js)
        if (ent.type === 'bomber' && ent.category === 'vehicle') return null;   // V13: the bomb racks ARE the load (volleys / release interval, bomber-payloads.js)
        if (MAGAZINE_OVERRIDES[ent.type]) return MAGAZINE_OVERRIDES[ent.type];
        if (ent.ammoType && MAGAZINE_DEFS[ent.ammoType]) return MAGAZINE_DEFS[ent.ammoType];
        return null;
    },

    // Give a unit its magazine fields (new entities start with a full weapon; loads of old saves are topped up too)
    initMagazine(ent) {
        const spec = this.magazineSpec(ent);
        if (!spec) { ent.magSize = 0; ent.mag = 0; ent.reloading = 0; return; }
        ent.magSize = spec.mag;
        ent.reloadTime = spec.reload;
        ent.magSingle = !!spec.single;
        const reserve = (ent.ammoType && ent.ammo && ent.ammo[ent.ammoType] !== undefined) ? ent.ammo[ent.ammoType] : Infinity;
        if (ent.mag === undefined || ent.mag === null) ent.mag = Math.min(spec.mag, Math.floor(reserve));
        ent.mag = Math.max(0, Math.min(ent.mag, spec.mag));
        if (!(ent.reloading > 0)) ent.reloading = 0;
        if (ent.secondary) {
            const s2 = this.magazineSpec(ent, true);
            if (s2) {
                ent.secMagSize = s2.mag; ent.secReloadTime = s2.reload;
                const r2 = ent.ammo && ent.ammo[ent.secondary.ammoType] !== undefined ? ent.ammo[ent.secondary.ammoType] : Infinity;
                if (ent.secMag === undefined || ent.secMag === null) ent.secMag = Math.min(s2.mag, Math.floor(r2));
                if (!(ent.secReloading > 0)) ent.secReloading = 0;
            }
        }
    },

    // Rounds in reserve (carried but not loaded). Infinite when ammunition limits are off.
    reserveRounds(ent, type) {
        if (!this.settings.ammo || !type || !ent.ammo || ent.ammo[type] === undefined) return Infinity;
        return Math.max(0, Math.floor(ent.ammo[type]) - (type === ent.ammoType ? (ent.mag || 0) : (ent.secMag || 0)));
    },

    startReload(ent, secondary = false) {
        if (secondary) {
            if (!ent.secMagSize || ent.secReloading > 0) return false;
            if (this.reserveRounds(ent, ent.secondary.ammoType) <= 0) return false;
            ent.secReloading = ent.secReloadTime;
            return true;
        }
        if (!ent.magSize || ent.reloading > 0) return false;
        if (this.reserveRounds(ent, ent.ammoType) <= 0) return false;
        ent.reloading = ent.reloadTime;
        return true;
    },

    // Per-frame reload timers (called from the simulation loop for every entity)
    updateReload(ent, dt) {
        if (ent.reloading > 0) {
            ent.reloading = Math.max(0, ent.reloading - dt);
            if (ent.reloading === 0) {
                const reserve = this.reserveRounds(ent, ent.ammoType);
                ent.mag = Math.min(ent.magSize, (ent.mag || 0) + Math.max(0, Math.min(ent.magSize, reserve)));
            }
        }
        if (ent.secReloading > 0) {
            ent.secReloading = Math.max(0, ent.secReloading - dt);
            if (ent.secReloading === 0) {
                const reserve = this.reserveRounds(ent, ent.secondary.ammoType);
                ent.secMag = Math.min(ent.secMagSize, (ent.secMag || 0) + Math.max(0, Math.min(ent.secMagSize, reserve)));
            }
        }
    },

    // Can the primary weapon fire right now? Starts a reload when the magazine is empty and reserve rounds exist.
    weaponReady(ent) {
        if (ent.cooldown > 0) return false;
        if (!ent.magSize) return true;
        if (ent.reloading > 0) return false;
        if (ent.mag <= 0) { this.startReload(ent); return false; }
        return true;
    },

    secondaryReady(ent) {
        if (!ent.secMagSize) return true;
        if (ent.secReloading > 0) return false;
        if (ent.secMag <= 0) { this.startReload(ent, true); return false; }
        return true;
    },

    // One round leaves the weapon (the reserve pool was already debited by useAmmo)
    spendMagRound(ent, secondary = false) {
        if (secondary) {
            if (!ent.secMagSize) return;
            ent.secMag = Math.max(0, (ent.secMag || 0) - 1);
            if (ent.secMag <= 0) this.startReload(ent, true);
            return;
        }
        if (!ent.magSize) return;
        ent.mag = Math.max(0, (ent.mag || 0) - 1);
        if (ent.mag <= 0) this.startReload(ent);
    },

    // Standard "aim is set, pull the trigger" step used by every firing site (respects cooldown, magazine & reload)
    tryFire(ent, tx, ty) {
        // Veterancy & morale: a panicking soldier who flees / cowers does not shoot; the first shot at a new contact
        // waits for the soldier's own reaction time
        if (ent.panic && (ent.panic.k === 'flee' || ent.panic.k === 'cower')) return false;
        if (ent.category === 'unit' && ent.faction === 'player' && this.vetReactBlock(ent)) return false;
        if (ent.type === 'riot' && ent.category === 'unit') return this.riotStrike(ent, this.getEntityById(ent._aimTid));   // owner request (V15): spiked baton
        if (ent.havoc) return this.havocTryFire(ent, tx, ty);   // V13: every HAVOC weapon slot has its own cooldown / magazine / muzzle
        if (ent.isAir && ent.faction === 'player' && this.samAirBlock(ent)) return false;   // V14 fix: no attacks from SAM-defended New Jersey airspace
        if (ent.type === 'bomber' && ent.category === 'vehicle' && ent.isAir) return this.bomberTryFire(ent, tx, ty);   // V13: payload volleys, Auto Drop, altitude rules
        if (ent.roof && !ent.atEdge && !this.roofCloseTarget(ent)) return false;   // V14 (world update): away from the roof's edge nobody fires (V15: except at a Climber on the same roof)
        if (ent.type === 'humvee' && this.humveeGunUnmanned(ent)) return false;   // Humvee crew update: nobody in the gun ring
        if (!this.weaponReady(ent)) return false;
        if (ent.roof) ent._roofShotAt = this.elapsedTime;   // firing from a roof reveals the position for a while
        ent.cooldown = ent.fireRate;
        ent.muzzleFlash = 0.06;
        ent.recoilAt = this.elapsedTime;   // Update 10.1: drives the render-only gun recoil animation
        return this.fireWeapon(ent, tx, ty);
    },

    // ------------------------------------------------------------------ targeting ------------------------------
    effectiveRange(ent) {
        if (ent.type === 'riot') return ent.range || 0;   // owner request (V15): fog and walls do not change an arm's reach
        return (ent.range || 0) * (ent.onWall ? WALL_RANGE_BONUS : (ent.roof ? ROOF.rangeBonus : 1)) * this.fogRangeMult(ent);   // Random events: Foggy Weather
    },

    // Priority 1-3: which enemy this unit's primary weapon should shoot at this frame (or null)
    selectCombatTarget(ent, range = this.effectiveRange(ent)) {
        if (ent.unarmed || !(range > 0)) return null;
        if (ent.roofClimb) return null;   // V14 (world update): on a ladder / away from the roof edge
        if (ent.roof && !ent.atEdge) return this.roofCloseTarget(ent, range);   // V15: only a Climber that is up there too
        if (ent.type === 'humvee' && this.humveeGunUnmanned(ent)) return null;   // Humvee crew update: an unmanned .50 cal never searches / traverses
        // 1. strict target — nothing else is ever fired on while it lives
        if (ent.strictTargetId) {
            const t = this.getEntityById(ent.strictTargetId);
            if (!t || !this.areHostile('player', t.faction) || typeof t.hp !== 'number' || t.hp <= 0) {
                this.clearStrictTarget(ent, true);
            } else {
                if (Math.hypot(t.x - ent.x, t.y - ent.y) > range + (t.radius || 0) * 0.5) return null;
                if (!this.isEntityVisible(t)) return null;
                return this.hasFireLine(ent, t) ? t : null;
            }
        }
        // Rocket truck update: AUTO ATTACK OFF = no target of its own choosing (explicit attack / strict / salvo orders still fire)
        // Strike aircraft update: the strike jet never fires on its own (gun runs / rocket strikes are always ordered)
        if (ent.autoAttackOff || ent.type === 'strikejet') { ent._autoTid = null; return null; }
        // 2./3. cached automatic target: keep it while it stays valid, re-scan on a short staggered timer
        let t = ent._autoTid ? this.getEntityById(ent._autoTid) : null;
        if (t && (t.hp <= 0 || !this.areHostile('player', t.faction) || Math.hypot(t.x - ent.x, t.y - ent.y) > range ||
            !this.isEntityVisible(t) || !this.hasFireLine(ent, t))) t = null;
        if (!t && this.elapsedTime >= (ent._autoScanAt || 0)) {
            ent._autoScanAt = this.elapsedTime + 0.14 + Math.random() * 0.1;
            t = this.findNearestEnemy(ent.x, ent.y, range, false, (e) => this.hasFireLine(ent, e));
        }
        ent._autoTid = t ? t.id : null;
        return t;
    },

    setStrictTarget(units, target, queue) {
        const armed = units.filter(u => !u.unarmed && u.faction === 'player');
        if (!armed.length || !target) return 0;
        return this.issueOrders(armed, () => ({ kind: 'attack', targetId: target.id, strict: true }), queue);
    },

    clearStrictTarget(ent, announce = false) {
        if (!ent.strictTargetId) return;
        ent.strictTargetId = null;
        if (announce && this.selectedIds.has(ent.id)) this.showRadio(`🎯 ${ent.name.toUpperCase()}: STRICT TARGET LOST — RESUMING NORMAL TARGETING.`);
        if (this.selectedIds.has(ent.id)) this.updateCommandGrid();
    },

    toggleAutoPursue(units) {
        const armed = units.filter(u => !u.unarmed);
        if (!armed.length) return;
        const on = !armed.every(u => u.autoPursue);
        armed.forEach(u => { u.autoPursue = on; });
        sfx.playRadioAck('select');
        this.showRadio(on ? `🏃 AUTO PURSUE ON — ${armed.length} UNIT(S) WILL CLOSE IN ON ENEMIES THEY SPOT.` : `🛡 AUTO PURSUE OFF — ${armed.length} UNIT(S) HOLD THEIR GROUND AND FIRE ONLY AT ENEMIES IN RANGE.`);
        this.updateCommandGrid();
    },

    // ------------------------------------------------------------------ line of sight ---------------------------
    // Straight-firing ground shooters cannot shoot through solid walls; elevated positions, aircraft and lobbed /
    // guided weapons ignore them. Zombies & bandits use the same rule.
    hasFireLine(ent, t) {
        if (!this.wallTiles || this.wallTiles.size === 0 || !t) return true;
        if (ent.isAir || ent.elevated || ent.onWall || ent.roof || t.isAir || t.roof) return true;   // V14 (world update): + rooftops
        if (t.topWall || t.climb) return true;   // V15: a Climber on (or going up) a wall is above it, in plain sight
        if (ent.landed) return false;
        const w = ent.weapon;
        if (w && (HEAVY_EXPLOSIVE_WEAPONS.has(w) || w === 'acid')) return true;
        if (ent.category === 'zombie' && ent.type === 'spitter') return true;
        return this.segmentClearOfWalls(ent.x, ent.y, t.x, t.y, t, ent.faction);
    },

    segmentClearOfWalls(x0, y0, x1, y1, target, faction = null) {
        const dx = x1 - x0, dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        if (len < 20) return true;
        const steps = Math.ceil(len / 10);
        const skipEnd = target ? Math.max(1, Math.ceil(((target.radius || 10) + 6) / 10)) : 0;
        for (let i = 2; i < steps - skipEnd; i++) {
            const k = i / steps;
            const c = Math.floor((x0 + dx * k) / TILE_SIZE), r = Math.floor((y0 + dy * k) / TILE_SIZE);
            const w = this.wallTiles.get(r * MAP_COLS + c);
            if (w && w !== target && !(w.type === 'gate' && w.isOpen) && this.wallStopsShot(w, faction)) return false;   // V14 (world update): + allied foreign walls
        }
        return true;
    },

    wallAtPoint(x, y) {
        if (!this.wallTiles || this.wallTiles.size === 0) return null;
        return this.wallTiles.get(Math.floor(y / TILE_SIZE) * MAP_COLS + Math.floor(x / TILE_SIZE)) || null;
    },

    // ------------------------------------------------------------------ turrets ---------------------------------
    hasTurret(ent) {
        return ent.category === 'vehicle' && !!(VEHICLE_DEFS[ent.type] && VEHICLE_DEFS[ent.type].turret);
    },

    turretTurnRate(ent) {
        const d = ent.category === 'vehicle' ? VEHICLE_DEFS[ent.type] : BUILDING_DEFS[ent.type];
        return (d && d.turretTurn) || 2.5;
    },

    // Rotate an angle toward a target angle by at most `step`; returns the new angle
    rotateToward(a, target, step) {
        let diff = target - a;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) <= step) return target;
        return a + Math.sign(diff) * step;
    },

    angleDiff(a, b) {
        let d = a - b;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return Math.abs(d);
    },

    // Point the weapon at (tx,ty). Returns true when the weapon is aligned closely enough to fire.
    //   turret vehicles: the turret swings at its own rate while the hull keeps driving / stays put
    //   sentry turrets : smooth traverse
    //   helicopters    : yaw toward the target while hovering; on the move they fire only inside their arc
    //   infantry       : turn on the spot when standing still; fire from the hip while running
    aimAt(ent, tx, ty, dt, canTurnBody) {
        const want = Math.atan2(ty - ent.y, tx - ent.x);
        if (this.hasTurret(ent)) {
            if (ent.turretAngle === undefined || ent.turretAngle === null) ent.turretAngle = ent.angle;
            ent.turretAngle = this.rotateToward(ent.turretAngle, want, this.turretTurnRate(ent) * dt);
            ent._turretIdle = 0;
            const dist = Math.hypot(tx - ent.x, ty - ent.y);
            const tol = Math.min(0.35, 0.08 + 10 / Math.max(30, dist));
            return this.angleDiff(ent.turretAngle, want) <= tol;
        }
        if (ent.category === 'building') {
            ent.angle = this.rotateToward(ent.angle, want, this.turretTurnRate(ent) * dt);
            return this.angleDiff(ent.angle, want) <= 0.12;
        }
        if (ent.isAir) {
            const def = VEHICLE_DEFS[ent.type];
            const arc = (def && def.fireArc) || 1.6;
            const moving = Math.hypot(ent.vx || 0, ent.vy || 0) > 12;
            if (!moving && canTurnBody) ent.angle = this.rotateToward(ent.angle, want, 3.2 * dt);
            return this.angleDiff(ent.angle, want) <= arc;
        }
        if (ent.category === 'vehicle') {
            // fixed-weapon ground vehicles: the hull must point at the target (none in the current roster)
            return this.angleDiff(ent.angle, want) <= 0.6;
        }
        if (canTurnBody) ent.angle = want;
        return true;
    },

    // No target: an idle turret drifts back in line with the hull (no snapping, no oscillation)
    relaxTurret(ent, dt) {
        if (!this.hasTurret(ent) || ent.turretAngle === undefined || ent.turretAngle === null) return;
        ent._turretIdle = (ent._turretIdle || 0) + dt;
        // (custom formation FACE THE FRONT: the idle turret rests toward the formation's front instead of the hull)
        if (ent._turretIdle > 1.5) ent.turretAngle = this.rotateToward(ent.turretAngle, typeof ent.formFace === 'number' ? ent.formFace : ent.angle, this.turretTurnRate(ent) * 0.4 * dt);
    },

    // World position the primary weapon fires from (turret muzzle / elevated position / unit centre)
    muzzlePoint(shooter) {
        if (shooter.havoc) return this.havocMuzzle(shooter);   // V13: the HAVOC weapon's own muzzle (flame stream follows it)
        let x = shooter.x, y = shooter.y;
        // V11.3: a wall-mounted turret fires from the end of its barrel at the wall's mount point (centred on the section,
        // whatever its orientation or tier) — the same geometry the renderer draws it with
        if (shooter.category === 'building' && shooter.type === 'turret' && shooter.mountedOn) {
            const mp = this.turretMountPoint(shooter);
            const a = shooter.angle || 0;
            return { x: mp.x + Math.cos(a) * 16, y: mp.y - mp.lift + Math.sin(a) * 16 };
        }
        if (shooter.onWall || shooter.elevated) y -= 7;
        if (shooter.roof) { const l = this.roofLift(shooter); if (l) { x += l.dx; y += l.dy - 4; } }   // V14 (world update): from the drawn roof
        if (this.hasTurret(shooter)) {
            const piv = TURRET_PIVOTS[shooter.type] || { dx: 0, dy: 0 };
            const ca = Math.cos(shooter.angle || 0), sa = Math.sin(shooter.angle || 0);
            x += piv.dx * ca - piv.dy * sa;
            y += piv.dx * sa + piv.dy * ca;
            const ta = shooter.turretAngle !== undefined && shooter.turretAngle !== null ? shooter.turretAngle : shooter.angle;
            const ml = (VEHICLE_DEFS[shooter.type] && VEHICLE_DEFS[shooter.type].muzzle) || 0;
            x += Math.cos(ta) * ml;
            y += Math.sin(ta) * ml;
        }
        return { x, y };
    },

    // ------------------------------------------------------------------ engagement -----------------------------
    // Fire the primary weapon at the best target in range. `canTurnBody`: standing still (idle) vs on the move.
    // Returns the target engaged (or null). Never changes ent.state — queued orders are untouched.
    autoEngage(ent, dt, canTurnBody) {
        if (ent.unarmed) return null;
        if (ent.type === 'riot' && ent.category === 'unit') return this.riotEngage(ent, dt, canTurnBody);   // owner request (V15)
        const target = this.selectCombatTarget(ent);
        if (!target) { this.relaxTurret(ent, dt); return null; }
        const aligned = this.aimAt(ent, target.x, target.y, dt, canTurnBody);
        ent._aimTid = target.id;   // V11.3: the round remembers what it was aimed at
        if (aligned) this.tryFire(ent, target.x, target.y);
        return target;
    },

    // Attack order on a specific target that is within range
    engageTarget(ent, target, dt) {
        const strictBlocked = ent.strictTargetId && ent.strictTargetId !== target.id;
        if (strictBlocked) {
            // the explicit attack order moves us here, but the strict target is the only thing we may shoot
            return this.autoEngage(ent, dt, true);
        }
        if (ent.type === 'humvee' && this.humveeGunUnmanned(ent)) { this.relaxTurret(ent, dt); return target; }   // Humvee crew update
        const aligned = this.aimAt(ent, target.x, target.y, dt, true);
        ent._aimTid = target.id;   // V11.3
        if (aligned && this.hasFireLine(ent, target)) this.tryFire(ent, target.x, target.y);
        return target;
    },

    // Priority 4: may this idle unit walk toward enemies it has detected?
    canAutoPursue(ent) {
        return !!(ent.autoPursue || ent.formEngage) && !(ent.sw && ent.formSlot) && !ent.holdPosition && !ent.onWall && !ent.roof && !ent.roofClimb && !ent.landed && !ent.unarmed && this.hasAmmo(ent) &&
            !(ent.type === 'humvee' && this.humveeGunUnmanned(ent)) &&   // Humvee crew update: an unmanned Humvee does not chase
            !ent.autoAttackOff && ent.type !== 'strikejet' && ent.type !== 'mortar';   // rocket truck AUTO ATTACK OFF / strike jet / towed mortar never chase
    }
});

// Sprite-local pivot of each rotating turret layer (relative to the hull sprite centre, hull facing +X)
const TURRET_PIVOTS = {
    abrams: { dx: -4, dy: 0 }, humvee: { dx: -4, dy: 0 }, mrap: { dx: -2, dy: -1 }, stryker: { dx: 0, dy: 0 },
    bradley: { dx: -2, dy: 0 }, flameapc: { dx: 4, dy: 0 }, rockettruck: { dx: -5, dy: 0 }
};
