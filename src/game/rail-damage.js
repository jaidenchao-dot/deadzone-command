'use strict';
// V14 (train damage): train cars are no longer invulnerable. Every car has its own HP (BUILDING_DEFS hp) and an armour
// factor: locomotives are the most durable, troop modules armoured, cargo modules vulnerable. The infected, Spitters,
// mercenaries and explosions (incl. friendly-fire artillery / missiles) can damage cars.
//
// A car at 0 HP is WRECKED, never removed: it stays in the consist on its track tile (`ruined` + `wrecked`), so the
// train is not split, a wrecked locomotive makes the whole train inoperable, the train brakes to a safe stop, and the
// wreck keeps blocking the track for other trains (its tiles stay claimed — no train ever reserves through it).
// Cargo: a resource module spills its Scrap / Oil as salvage (recoverable, never duplicated), an ammunition module's
// cargo cooks off (lost), a locomotive's tank burns out, troops aboard bail out (`ejectPassengers`). A wrecked car
// adds no capacity. Wrecks are restored by the existing ruin system (engineer REPAIR order, paid once at
// RUIN.restoreMult of the car's price, starting-base.js) or the whole train is DISMANTLEd (lower refund for wrecks).
//
// A damaged (not wrecked) car is repaired by engineers / mechanics with an ordinary REPAIR order, PAID per HP from
// the storage network covering the car (TRAIN_DMG.repairMult of the car's price for a full repair). Repairs only run
// while the train stands still, and hold it there until the crew is done (status UNDER REPAIR); the crew then moves
// on to the next damaged car of the same train. Train cars are never repaired automatically (it costs resources).

const TRAIN_DMG = {
    armor: { locomotive: 0.7, car_unit: 0.75, car_res: 1.0, car_ammo: 1.15, tracklayer: 0.85 },   // damage multiplier per car type
    wreckHp: 0.05,          // a wreck keeps 5 % HP (restoration brings it back to full)
    repairMult: 0.3,        // a full repair (0 -> max HP) costs 30 % of the car's price (Scrap and Oil), paid per HP
    repairRate: { engineer: 45, mechanic: 70 },   // HP/s
    holdT: 0.6,             // a repair crew holds the train this long after each repair tick
    msgGap: 5,
    wreckRefund: 0.25       // dismantling a wreck refunds 25 % (an intact car 60 %)
};

defineGameMethods({
    trainArmor(car) { return TRAIN_DMG.armor[car.type] !== undefined ? TRAIN_DMG.armor[car.type] : 1; },
    // damageEntity hook: armour + hit marker; wrecks take no further damage. Returns the damage that lands.
    trainDamageTaken(car, amount) {
        if (car.ruined) return 0;
        car._hitT = this.elapsedTime;
        return amount * this.trainArmor(car);
    },
    // a car reached 0 HP: it becomes a wreck that stays on the track
    railWreckCar(car, srcFaction) {
        if (!car || car._removed || car.wrecked) return;
        car.ruined = true; car.wrecked = true; delete car.restorePaid;
        car.hp = Math.max(1, Math.round(car.maxHp * TRAIN_DMG.wreckHp));
        car.repairAt = undefined;
        // cargo consequences — moved or lost, never duplicated
        if (car.res && (car.res.scrap > 0 || car.res.fuel > 0)) { this.spawnResDrop(car.x, car.y, car.res.scrap, car.res.fuel); car.res.scrap = 0; car.res.fuel = 0; this.resBump(); }
        if (car.type === 'car_ammo') { car.sup = 0; car.supRes = 0; car.jobs = []; }   // V15: universal supply pool lost
        if (car.type === 'locomotive' && car.fuel !== undefined) car.fuel = 0;
        if (car.type === 'tracklayer') car.rails = 0;   // the stacked rails are twisted scrap
        if (car.passengers && car.passengers.length) this.ejectPassengers(car);
        this.purgeOrdersFor(car.id);
        this.spawnExplosion(car.x, car.y, 30, 'vehicle');
        this.spawnSmoke(car.x, car.y, 6, 1.2);
        if (car.faction === 'player') this.statAdd('buildingsLost', 1);
        const t = this.railTrainOfCar(car);
        if (t) {
            if (t.lay) t.lay = null;   // a track-laying job ends
            this.railValidate(t);      // invalid: no destination -> the train brakes to a stop (railTrainStep)
            t.status = '';
            sfx.playRadioAck('alert');
            const nm = BUILDING_DEFS[car.type] ? BUILDING_DEFS[car.type].name.toUpperCase() : 'CAR';
            this.showRadio(car.type === 'locomotive'
                ? `💥 ${t.name.toUpperCase()}: LOCOMOTIVE WRECKED — THE TRAIN IS INOPERABLE AND BLOCKS THE TRACK. RESTORE IT WITH ENGINEERS OR DISMANTLE THE TRAIN.`
                : `💥 ${t.name.toUpperCase()}: ${nm} WRECKED — TRAIN STOPPED. ENGINEERS CAN RESTORE THE WRECK (OR DISMANTLE THE TRAIN).`);
        }
        this.selectedIds.has(car.id) && this.updateSelectionUI();
        if (t && t.primary && this.selectedIds.has(t.primary)) { this.updateSelectionUI(); this.updateCommandGrid(); }
    },
    trainCondition(t) {
        let hp = 0, max = 0, damaged = 0, wrecked = 0;
        for (const c of this.railCars(t)) { hp += Math.max(0, c.hp); max += c.maxHp || 1; if (c.wrecked) wrecked++; else if (c.hp < c.maxHp - 0.5) damaged++; }
        return { pct: max ? Math.round(hp / max * 100) : 100, damaged, wrecked };
    },
    trainRepairCostPerHp(car) {
        const def = BUILDING_DEFS[car.type] || {};
        const m = TRAIN_DMG.repairMult / Math.max(1, car.maxHp || 1);
        return { s: (def.scrap || 0) * m, f: (def.fuel || 0) * m };
    },
    trainRepairTotal(car) {
        const per = this.trainRepairCostPerHp(car), miss = Math.max(0, car.maxHp - car.hp);
        return { scrap: Math.ceil(per.s * miss), fuel: Math.ceil(per.f * miss) };
    },
    trainNextDamagedCar(car) {
        const t = this.railTrainOfCar(car);
        if (!t) return null;
        return this.railCars(t).find(c => c !== car && !c.ruined && c.hp < c.maxHp - 0.5) || null;
    },
    trainRepairSay(ent, msg) {
        if ((ent._trMsgAt || -99) + TRAIN_DMG.msgGap > this.elapsedTime) return;
        ent._trMsgAt = this.elapsedTime;
        this.showRadio(msg);
    },
    // repair state on a damaged (not wrecked) car — called from updateFriendlyMobile; true = handled this frame
    trainRepairStep(ent, car, dt) {
        if (!car || car.category !== 'traincar' || car.ruined) return false;
        const reach = ent.radius + car.radius + 18;
        if (Math.hypot(car.x - ent.x, car.y - ent.y) > reach) { ent.repairing = false; this.moveEntityToward(ent, car.x, car.y, dt); return true; }
        if (ent.velocity) { ent.velocity.x *= 0.5; ent.velocity.y *= 0.5; }
        ent.angle = Math.atan2(car.y - ent.y, car.x - ent.x);
        const t = this.railTrainOfCar(car);
        if (t && t.v > 0.5) { ent.repairing = false; this.trainRepairSay(ent, `🔧 ${t.name.toUpperCase()} IS MOVING — REPAIRS START WHEN IT STOPS.`); return true; }
        if (t) t._repairT = this.elapsedTime + TRAIN_DMG.holdT;   // keeps the train in place while the crew works
        const rate = (TRAIN_DMG.repairRate[ent.type] || TRAIN_DMG.repairRate.engineer) * dt;
        const add = Math.min(rate, car.maxHp - car.hp);
        const per = this.trainRepairCostPerHp(car);
        // owed fractions are carried on the car, paid in whole units from the network covering it
        const oS = (car._rpS || 0) + per.s * add, oF = (car._rpF || 0) + per.f * add;
        const payS = Math.floor(oS), payF = Math.floor(oF);
        if (payS > 0 || payF > 0) {
            // Random events: a robbed train stands far from any depot — its repairs are charged to the HQ's network
            const hqPay = t && t.robbed && !this.canAffordAt(car, payS, payF) ? this.resHq() : null;
            if (!(hqPay ? this.spendAt(hqPay, payS, payF) : this.spendAt(car, payS, payF))) {
                const why = this.payBlockAt(car, payS, payF);
                ent.repairing = false;
                this.trainRepairSay(ent, why === 'nostorage' ? `🔧 ${t ? t.name.toUpperCase() : 'TRAIN'}: NO STORAGE NETWORK HERE — REPAIRS ARE PAID FROM A CONNECTED DEPOT (MOVE THE TRAIN INTO STORAGE RANGE).` : `🔧 NOT ENOUGH SCRAP / OIL TO REPAIR ${t ? t.name.toUpperCase() : 'THE TRAIN'}.`);
                ent.state = 'idle'; ent.targetId = null;
                return true;
            }
        }
        car._rpS = oS - payS; car._rpF = oF - payF;
        car.hp = Math.min(car.maxHp, car.hp + add);
        ent.repairing = true;
        ent.repairFx = (ent.repairFx || 0) + add;
        if (ent.repairFx >= 40) { this.particles.push({ x: car.x + (Math.random() - 0.5) * 16, y: car.y - 14, vy: -18, text: `+${Math.round(ent.repairFx)}`, color: '#58a6ff', life: 0.8, maxLife: 0.8 }); ent.repairFx = 0; }
        if (Math.random() < 0.25) this.spawnImpactParticles(car.x, car.y, '#58a6ff', 1);
        return true;
    },
    // a train held by a repair crew does not move (railTrainStep)
    trainRepairHold(t) { return (t._repairT || 0) > this.elapsedTime && t.v < 0.5; },

    // ---- rendering (inside the car's own rotated frame, 32 x 22 centred) ----------------------------------------
    drawTrainDamage(ctx, c) {
        const f = c.hp / Math.max(1, c.maxHp);
        const now = this.elapsedTime;
        if (c.wrecked) {
            // burnt-out shell: charred tint, buckled roof line, glowing embers for a while
            ctx.fillStyle = 'rgba(18, 14, 12, 0.55)'; ctx.fillRect(-16, -11, 32, 22);
            ctx.fillStyle = '#2b2622'; ctx.fillRect(-12, -3, 9, 6); ctx.fillRect(4, -6, 8, 4);
            ctx.fillStyle = '#5a4a3a'; ctx.fillRect(-7, -9, 2, 18); ctx.fillRect(6, -9, 1, 18);
            const glow = 0.35 + 0.25 * Math.sin(now * 5 + c.id);
            ctx.fillStyle = `rgba(255, 120, 40, ${glow.toFixed(2)})`; ctx.fillRect(-3, -1, 2, 2); ctx.fillRect(8, 2, 1, 1);
            return;
        }
        if (f < 0.7) {
            // scorch marks and buckled / missing panels, deterministic per car
            const seed = (c.id * 7919) % 97;
            ctx.fillStyle = 'rgba(20, 18, 16, 0.5)';
            ctx.fillRect(-10 + (seed % 9), -7 + (seed % 5), 5, 3);
            ctx.fillRect(2 + (seed % 7), 2 + (seed % 3), 4, 3);
            ctx.fillStyle = '#6b5a48'; ctx.fillRect(-4 + (seed % 6), -9, 3, 1);
            if (f < 0.45) { ctx.fillStyle = 'rgba(10, 9, 8, 0.6)'; ctx.fillRect(-13 + (seed % 5), 1, 6, 4); ctx.fillStyle = '#8b949e'; ctx.fillRect(-12 + (seed % 5), 2, 1, 2); }
        }
        if (now - (c._hitT || -9) < 0.12) {   // fresh hit: a spark flash on the plating
            ctx.fillStyle = '#fff3c4'; ctx.fillRect(-2 + ((c.id + Math.floor(now * 30)) % 9) - 4, -2, 2, 2);
        }
    },
    // smoke / fire from badly damaged cars and wrecks (world frame, particle budget)
    trainDamageFx(c) {
        if (!this.isWorldPointVisible(c.x, c.y)) return;
        const f = c.hp / Math.max(1, c.maxHp);
        if (c.wrecked) { if (Math.random() < 0.06) this.spawnSmoke(c.x + (Math.random() - 0.5) * 12, c.y, 1, 1); return; }
        if (f < 0.4 && Math.random() < 0.05 + (0.4 - f) * 0.2) this.spawnSmoke(c.x + (Math.random() - 0.5) * 10, c.y - 2, 1, 0.8);
        if (f < 0.2 && Math.random() < 0.08) this.addParticle({ x: c.x + (Math.random() - 0.5) * 8, y: c.y, vx: 0, vy: -14, radius: 1.2, color: Math.random() < 0.5 ? '#ff9b42' : '#ffd166', life: 0.35, maxLife: 0.35 });
        if ((this.elapsedTime - (c._hitT || -9)) < 0.05 && Math.random() < 0.6) this.spawnImpactParticles(c.x, c.y, '#ffe9a8', 2);
    }
});
