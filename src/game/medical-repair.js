'use strict';
// Mechanic repairs, Medic Tent, medic healing, infection & treatment, passenger ejection
defineGameMethods({
    // ========================================================================
    // UPDATE 4: MECHANIC REPAIRS & MEDIC PASSIVE HEALING
    // ========================================================================
    isRepairable(e) {
        return !!e && e.faction === 'player' && (e.category === 'building' || e.category === 'vehicle' || e.category === 'traincar') &&
            !e.underConstruction && e.hp < e.maxHp;   // V14 (world update): + ruined train cars of the old base; V14 (train damage): + damaged cars
    },

    findRepairJob(x, y, range, zone = null, skip = null) {
        let best = null, bestScore = Infinity;
        for (const e of this.entities) {
            if (!this.isRepairable(e)) continue;
            if (e.ruined && !e.restorePaid) continue;   // V14 (world update): restoring a ruin is a paid order, never automatic
            if (e.category === 'traincar' && !e.ruined) continue;   // V14 (train damage): paid train repairs are ordered, never automatic
            if (zone && !this.inZone(zone, e.x, e.y)) continue;   // Update 10.1 fix: mechanic repair zone
            if (skip && skip(e)) continue;                          // V11.2: unreachable inside the zone (remembered)
            const d = Math.hypot(e.x - x, e.y - y);
            if (d > range) continue;
            const score = d + (e.hp / e.maxHp) * 150; // prefer badly damaged, nearby equipment
            if (score < bestScore) { bestScore = score; best = e; }
        }
        return best;
    },

    assignRepair(mechanics, target) {
        let best = null, bestD = Infinity;
        for (const m of mechanics) {
            if (m.type !== 'mechanic') continue;
            const busyElsewhere = m.state === 'repair' && m.targetId && m.targetId !== target.id;
            const d = Math.hypot(m.x - target.x, m.y - target.y) + (busyElsewhere ? 2000 : 0);
            if (d < bestD) { bestD = d; best = m; }
        }
        if (!best) return null;
        best._autoBlock = null;   // a player order lifts the STOP memory
        best.state = 'repair';
        best.targetId = target.id;
        best.targetPos = null;
        best.holdPosition = false;
        this.pings.push({ x: target.x, y: target.y, color: '#58a6ff', life: 0.7 });
        return best;
    },

    isHealable(medic, p) {
        return !!p && p !== medic && !p._removed && this.isFriendlyHuman(p) && (p.category === 'unit' || p.category === 'survivor') &&
            p.hp > 0 && p.hp < p.maxHp;
    },

    // Update 6: Medic Tent — the most-injured friendly humans in range are treated until full, then the next ones.
    // V11.3: several beds at once (medicTentSpec: 3 at tier 0, 5 / 8 after the upgrades) at the tier's rate; a patient
    // keeps its bed until healed or out of reach (no flicker), the free beds are refilled on the scan timer only, and a
    // soldier standing between two tents is treated by ONE of them per frame (no stacked healing).
    updateMedicTent(tent, dt) {
        const R = tent.healRadius || BUILDING_DEFS.medictent.healRadius;
        const spec = this.medicTentSpec(tent);
        const rate = spec.rate;
        if (!Array.isArray(tent.healTargetIds)) tent.healTargetIds = tent.healTargetId ? [tent.healTargetId] : [];
        const ids = tent.healTargetIds;
        // V13: infection treatment — the Combat Medic's cure (cureInfection) with the tent's own 10 charges
        this.updateMedicTentCures(tent, R, dt);
        // 1. validate the occupied beds
        let k = 0;
        for (let i = 0; i < ids.length; i++) {
            const p = this.getEntityById(ids[i]);
            if (!p || !this.isHealable(tent, p) || p.hoistTimer > 0 || Math.hypot(p.x - tent.x, p.y - tent.y) > R + 10) continue;
            if (ids.indexOf(ids[i]) !== i) continue;   // never the same patient twice
            ids[k++] = ids[i];
        }
        ids.length = Math.min(k, spec.slots);
        // 2. free beds: look for the most injured troops in range (not every frame)
        if (ids.length < spec.slots) {
            tent.healScan = (tent.healScan || 0) - dt;
            if (tent.healScan <= 0) {
                tent.healScan = MEDIC_TENT_HEAL_SCAN;
                const cands = [];
                this.forEachInRadius(tent.x, tent.y, R, (e) => {
                    if (!this.isHealable(tent, e) || e.hoistTimer > 0 || ids.includes(e.id)) return;
                    if (Math.hypot(e.x - tent.x, e.y - tent.y) > R) return;
                    cands.push(e);
                });
                cands.sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp));
                for (const e of cands) { if (ids.length >= spec.slots) break; ids.push(e.id); }
            }
        }
        tent.healTargetId = ids.length ? ids[0] : null;   // legacy field (older saves / displays)
        if (!ids.length) return;
        // 3. treat every patient in a bed
        tent.healFx = (tent.healFx || 0) + dt;
        const fx = tent.healFx >= 0.6;
        if (fx) tent.healFx = 0;
        for (let i = ids.length - 1; i >= 0; i--) {
            const p = this.getEntityById(ids[i]);
            if (!p) { ids.splice(i, 1); continue; }
            if (p._tentHealFrame === this.frameStamp) continue;   // another tent already treated them this frame
            p._tentHealFrame = this.frameStamp;
            p.hp = Math.min(p.maxHp, p.hp + rate * dt);
            if (fx) this.particles.push({ x: p.x + (Math.random() - 0.5) * 10, y: p.y - 12, vy: -16, text: '+', color: '#ff7b72', life: 0.7, maxLife: 0.7 });
            if (p.hp >= p.maxHp) ids.splice(i, 1);
        }
        tent.healTargetId = ids.length ? ids[0] : null;
    },

    // V13: MEDIC TENT INFECTION CURES. The tent carries MEDIC_TENT_TREATMENTS anti-viral treatments (10) and reloads
    // them EXACTLY like a Combat Medic: once every treatment is spent it recharges for UNIT_DEFS.medic.treatCooldown
    // seconds and then has its full load again (no supplies — the Medic's rule). Each scan (MEDIC_TENT_HEAL_SCAN) it
    // cures at most ONE infected friendly soldier / survivor inside its heal radius (most urgent first) through the
    // Medic's own cureInfection, which consumes exactly one treatment per cure. Upgrades (beds / heal rate) do not
    // change the treatment count. Uninfected units are never treated; a patient cured this frame is not infected any more.
    updateMedicTentCures(tent, R, dt) {
        if (!tent.treatMax) { tent.treatMax = MEDIC_TENT_TREATMENTS; tent.treatCharges = MEDIC_TENT_TREATMENTS; tent.treatCooldown = 0; }
        if (tent.treatCharges <= 0) {
            tent.treatCharges = 0;
            if (!(tent.treatCooldown > 0)) tent.treatCooldown = UNIT_DEFS.medic.treatCooldown;
            tent.treatCooldown = Math.max(0, tent.treatCooldown - dt);
            if (tent.treatCooldown <= 0) {
                tent.treatCharges = tent.treatMax;
                if (this.selectedIds.has(tent.id)) this.updateSelectionUI();
                this.showRadio(`✚ MEDIC TENT RESUPPLIED — ${tent.treatMax} ANTI-VIRAL TREATMENTS READY.`);
            }
            return;
        }
        tent.cureScan = (tent.cureScan || 0) - dt;
        if (tent.cureScan > 0) return;
        tent.cureScan = MEDIC_TENT_HEAL_SCAN;
        let best = null, bt = Infinity;
        this.forEachInRadius(tent.x, tent.y, R, (e) => {
            if (!e.infected || e._removed || !(e.hp > 0) || e.hoistTimer > 0 || !this.isFriendlyHuman(e)) return;
            if (e.category !== 'unit' && e.category !== 'survivor') return;
            if (Math.hypot(e.x - tent.x, e.y - tent.y) > R) return;
            const t = e.infectionTimer || 0;
            if (t < bt) { bt = t; best = e; }
        });
        if (best) this.cureInfection(tent, best);
    },

    updateMedicPassiveHeal(medic, dt) {
        let patient = medic.healTargetId ? this.getEntityById(medic.healTargetId) : null;
        // Stick with the current patient until healed or out of reach (prevents rapid switching)
        if (patient && (!this.isHealable(medic, patient) || Math.hypot(patient.x - medic.x, patient.y - medic.y) > MEDIC_HEAL_RANGE + 40)) {
            patient = null;
            medic.healTargetId = null;
        }
        if (!patient) {
            medic.healScan = (medic.healScan || 0) - dt;
            if (medic.healScan > 0) return;
            medic.healScan = 0.5;
            let best = null, bestRatio = 1;
            this.forEachInRadius(medic.x, medic.y, MEDIC_HEAL_RANGE, (e) => {
                if (!this.isHealable(medic, e)) return;
                if (Math.hypot(e.x - medic.x, e.y - medic.y) > MEDIC_HEAL_RANGE) return;
                const ratio = e.hp / e.maxHp;
                if (ratio < bestRatio) { bestRatio = ratio; best = e; }
            });
            if (!best) return;
            patient = best;
            medic.healTargetId = best.id;
        }
        patient.hp = Math.min(patient.maxHp, patient.hp + MEDIC_HEAL_RATE * dt);
        medic.healFx = (medic.healFx || 0) + dt;
        if (medic.healFx >= 0.7) {
            medic.healFx = 0;
            this.particles.push({ x: patient.x + (Math.random() - 0.5) * 10, y: patient.y - 12, vy: -16, text: '+', color: '#7ee787', life: 0.7, maxLife: 0.7 });
        }
        if (patient.hp >= patient.maxHp) medic.healTargetId = null;
    },

    // ========================================================================
    // UPDATE 3: VEHICLE PASSENGER EJECTION
    // ========================================================================
    isSpotWalkable(x, y, taken) {
        if (x < 24 || y < 24 || x > MAP_WIDTH - 24 || y > MAP_HEIGHT - 24) return false;
        if (!this.isTileOpen(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE))) return false;
        for (const t of taken) {
            if (Math.hypot(t.x - x, t.y - y) < 20) return false;
        }
        for (const e of this.entities) {
            if (e.category !== 'building' && e.category !== 'mercstruct' && e.category !== 'hive' &&
                e.category !== 'fort' && e.category !== 'shelter') continue;
            if (e.category === 'building' && e.type === 'gate' && e.isOpen) continue;
            if (Math.hypot(e.x - x, e.y - y) < (e.radius || 14) + 10) return false;
        }
        return true;
    },

    // Find a free, reachable ground spot around a vehicle (works for helicopters over buildings/rubble too)
    findEjectSpot(veh, taken, index) {
        for (let ring = 0; ring < 12; ring++) {
            const rad = (veh.radius || 20) + 14 + ring * 18;
            const steps = 8 + ring * 4;
            for (let k = 0; k < steps; k++) {
                const ang = (k / steps) * Math.PI * 2 + index * 0.37 + ring * 0.21;
                const x = veh.x + Math.cos(ang) * rad;
                const y = veh.y + Math.sin(ang) * rad;
                if (this.isSpotWalkable(x, y, taken)) return { x, y };
            }
        }
        const t = this.findOpenTileNear(Math.floor(veh.x / TILE_SIZE), Math.floor(veh.y / TILE_SIZE), 10);
        if (t) return { x: t.c * TILE_SIZE + TILE_SIZE / 2 + (index % 3 - 1) * 8, y: t.r * TILE_SIZE + TILE_SIZE / 2 + (Math.floor(index / 3) % 3 - 1) * 8 };
        return { x: veh.x, y: veh.y };
    },

    ejectPassengers(veh) {
        const taken = [];
        const count = veh.passengers.length;
        // Update 10.1 fix: a vehicle carried by a destroyed transport is dumped on the ground, battered
        veh.passengers.forEach(p => { if (p.category === 'vehicle') { p.hp = Math.max(1, Math.round(p.hp * 0.6)); p.vx = 0; p.vy = 0; p._fs = 0; if (p.nav) p.nav.path = null; } });
        veh.passengers.forEach((p, idx) => {
            const spot = this.findEjectSpot(veh, taken, idx);
            taken.push(spot);
            p.x = spot.x;
            p.y = spot.y;
            p.state = 'idle';
            p.targetId = null;
            p.targetPos = null;
            p.holdPosition = false;
            p.orders = [];
            p._removed = false;
            this.entities.push(p);
        });
        veh.passengers = [];
        sfx.playRadioAck('alert');
        this.showRadio(`🚨 ${veh.name.toUpperCase()} DESTROYED — ${count} PASSENGER(S) BAILED OUT!`);
        this.recalcPopulation();
        this.updateSelectionUI();
    },

    // ========================================================================
    // UPDATE 3: HUMAN INFECTION & COMBAT MEDIC TREATMENT
    // ========================================================================
    isHumanEntity(ent) {
        return !!ent && (ent.category === 'unit' || ent.category === 'survivor' || ent.category === 'merc');
    },

    isFriendlyHuman(ent) {
        return !!ent && ((ent.faction === 'player' && ent.category === 'unit') || ent.category === 'survivor');
    },

    tryInfect(target, chance) {
        if (!this.isHumanEntity(target) || target.infected || !(chance > 0)) return false;
        if (this.ctProtected(target) || target.storyVip) return false;   // (+ Story: Dr. Voss is immune — she made the strain)   // owner request (contracts fixes): contract survivors holding out
        if (Math.random() >= chance) return false;
        target.infected = true;
        target.infectionTimer = INFECTION_TIME;
        this.spawnImpactParticles(target.x, target.y, '#a6e22e', 6);
        if (target.faction === 'player' && this.elapsedTime - this.lastInfectRadio > 4) {
            this.lastInfectRadio = this.elapsedTime;
            sfx.playRadioAck('alert');
            this.showRadio(`☣ ${target.name.toUpperCase()} HAS BEEN INFECTED! A COMBAT MEDIC MUST TREAT THEM WITHIN ${INFECTION_TIME}s.`);
        }
        if (this.selectedIds.has(target.id)) this.updateSelectionUI();
        return true;
    },

    // V14 fix: a soldier killed by the infected gets back up as a zombie (killEntity already dropped its items,
    // carried materials and counted the loss); it stands up on open ground next to where it fell
    riseAsZombie(ent) {
        let x = ent.x, y = ent.y;
        if (ent.onWall || !this.navOpenAt(x, y)) {
            const c0 = Math.floor(x / TILE_SIZE), r0 = Math.floor(y / TILE_SIZE);
            let best = null;
            for (let ring = 1; ring <= 3 && !best; ring++) for (let dr = -ring; dr <= ring && !best; dr++) for (let dc = -ring; dc <= ring; dc++) {
                if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
                const px = (c0 + dc) * TILE_SIZE + 16, py = (r0 + dr) * TILE_SIZE + 16;
                if (this.navOpenAt(px, py)) { best = { x: px, y: py }; break; }
            }
            if (best) { x = best.x; y = best.y; }
        }
        const heavy = ent.type === 'heavy' || ent.type === 'gunner' || !!ent.havoc;
        const zType = this.strainType(heavy && Math.random() < 0.4 ? 'brute' : (Math.random() < 0.25 ? 'runner' : 'walker'));   // Infected strains: no Juggernaut before it has emerged
        const z = this.createZombie(zType, x, y, false);
        z.angle = ent.angle || 0;
        this.decals.push({ x: ent.x, y: ent.y, radius: 9, color: 'rgba(92, 24, 34, 0.5)' });
        if (this.decals.length > 140) this.decals.shift();
        this.spawnImpactParticles(x, y, '#a6e22e', 12);
        if (this.elapsedTime - (this._riseRadioAt || -99) > 5) {
            this._riseRadioAt = this.elapsedTime;
            sfx.playRadioAck('alert');
            this.showRadio(`☣ ${ent.name ? ent.name.toUpperCase() : 'A SOLDIER'} WAS KILLED BY THE INFECTED AND HAS RISEN AS ONE OF THEM!`);
        }
        this.recalcPopulation();
        return z;
    },

    transformInfected(ent, alreadyRemoved = false) {
        if (!alreadyRemoved) this.removeEntityQuiet(ent);
        // V13 (resource storage): carried materials fall to the ground; the soldier counts as lost
        if (ent.faction === 'player') { this.onResCarrierLost(ent); this.statLoss(ent); }
        if (ent.itemIds && ent.itemIds.length) this.dropItemsOnDeath(ent);   // V11: the turned soldier drops its gear
        const heavy = ent.type === 'heavy' || ent.type === 'gunner';
        const zType = this.strainType(heavy && Math.random() < 0.4 ? 'brute' : (Math.random() < 0.25 ? 'runner' : 'walker'));   // Infected strains: no Juggernaut before it has emerged
        const z = this.createZombie(zType, ent.x, ent.y, false);
        z.angle = ent.angle || 0;
        this.decals.push({ x: ent.x, y: ent.y, radius: 9, color: 'rgba(92, 24, 34, 0.5)' });
        if (this.decals.length > 110) this.decals.shift();
        this.spawnImpactParticles(ent.x, ent.y, '#a6e22e', 12);
        if (ent.category === 'survivor' || ent.isSurvivor) this.survivorsLost++;
        if (ent.faction === 'player') {
            sfx.playRadioAck('alert');
            this.showRadio(`☣ ${ent.name.toUpperCase()} HAS TURNED — NOW HOSTILE INFECTED!`);
            this.recalcPopulation();
            this.updateSelectionUI();
        } else if (this.isWorldPointVisible(ent.x, ent.y)) {
            this.showRadio(`☣ AN INFECTED ${ent.category === 'merc' ? 'BANDIT' : 'SURVIVOR'} HAS TURNED.`);
        }
        return z;
    },

    cureInfection(medic, patient) {
        if (!patient.infected || !(medic.treatCharges > 0)) return false;
        patient.infected = false;
        patient.infectionTimer = 0;
        medic.treatCharges--;
        if (medic.treatCharges <= 0) {
            medic.treatCooldown = UNIT_DEFS.medic.treatCooldown;
        }
        this.particles.push({ x: patient.x, y: patient.y, radius: 6, expandRate: 90, color: '#7ee787', life: 0.45, maxLife: 0.45 });
        this.particles.push({ x: patient.x, y: patient.y - 14, vy: -18, text: '✚ CURED', color: '#7ee787', life: 1.2, maxLife: 1.2 });
        sfx.playRadioAck('build');
        this.showRadio(`✚ ${patient.name.toUpperCase()} CURED — ${medic.category === 'building' ? 'MEDIC TENT' : 'MEDIC'} TREATMENTS LEFT: ${medic.treatCharges}/${medic.treatMax}` +
            (medic.treatCharges <= 0 ? ` (RECHARGING ${UNIT_DEFS.medic.treatCooldown}s)` : ''));
        this.updateSelectionUI();
        return true;
    },

    // Send the nearest medic (from `medics`) that has treatments left to cure `patient`
    assignTreatment(medics, patient) {
        if (!patient || !patient.infected) return null;
        let best = null, bestD = Infinity;
        for (const m of medics) {
            if (!this.isMedicUnit(m) || !(m.treatCharges > 0)) continue;   // V13: + the HAVOC Combat Medic
            // Don't double-book a medic that is already treating someone else
            if (m.state === 'treat' && m.targetId && m.targetId !== patient.id) continue;
            const d = Math.hypot(m.x - patient.x, m.y - patient.y);
            if (d < bestD) { bestD = d; best = m; }
        }
        if (!best) return null;
        best.state = 'treat';
        best.targetId = patient.id;
        best.targetPos = null;
        best.holdPosition = false;
        this.pings.push({ x: patient.x, y: patient.y, color: '#7ee787', life: 0.7 });
        return best;
    }
});
