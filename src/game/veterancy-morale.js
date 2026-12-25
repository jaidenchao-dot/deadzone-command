'use strict';
// Veterancy & morale (owner checklist "Veterancy and Stats System For Player Units" + "Enhancing the battle experience";
// still V15). Applies to the player's INFANTRY (category 'unit': soldiers, HAVOC Marines, hazmat troopers, rescued
// survivors who joined) — vehicles, aircraft and structures have no veterancy or morale.
//
// VETERANCY — every soldier has his own, randomly rolled REACTION TIME (how long he takes to open fire on an enemy that
// enters his range) and MARKSMANSHIP (chance that an aimed round hits). Both are rolled once from the entity id
// (`vetHash`, so the game's Math.random stream is untouched) and get better with rank. Experience comes from damage
// dealt, kills (tougher enemies count more), fighting under fire, and support work (healing, building, repairing).
// Seven ranks (VET_LEVELS): health and damage grow with rank; a Recruit has exactly the old base stats, so the existing
// balance is the bottom of the ladder. The rank badge is drawn above a SELECTED soldier and on the selection card.
//
// MORALE — 0..100 per soldier, re-evaluated every MOR.tick s from what he can see around him (enemies near him and how
// dangerous they are, comrades, fortifications, HAVOC Commander / medic nearby, his wounds, hunger, infection, empty
// weapon, being alone, his rank) and knocked down at once by shocks (being hit, a comrade dying nearby — worse when the
// comrade rises as one of the infected). Morale drifts toward that level: quickly down, slowly up. Below MOR.shaken the
// soldier is SHAKEN (worse aim, slower reactions); below MOR.panicAt he PANICS and stops obeying for a while:
//   flee    — runs away from the threat (toward the HQ when that is the safe side), does not shoot
//   cower   — freezes on the spot, does not shoot (always the case on a wall / roof when he does not fire wildly)
//   wild    — stands and fires at whatever is nearest, ignoring orders, strict targets and hold, with poor aim
//   berserk — veterans (rank 5+) and HAVOC Marines may instead charge the nearest enemy, firing as they go
// The episode ends when morale is back above MOR.recover (after at least MOR.minPanic s), or after MOR.maxPanic s.
// Orders given meanwhile are NOT lost: they are stored as usual and carried out once the soldier has recovered.
// Settings → TROOP MORALE (`settings.morale`, default ON) switches the whole morale part off.
//
// Saved: `ent.vet` { xp, lv, hm (HP multiplier baked into maxHp), acc, react }, `ent.mor`, `ent.panic`, `game.vetRngS`.
// Older saves: soldiers get their veterancy lazily (Recruit, no XP) and full morale.

// owner request (V15 balance — "double the buffs that we have right now"): every rank bonus is twice what it was
// (HP / damage above x1.00 doubled: Hero x1.58 / x1.62 -> x2.16 / x2.24; the reaction-SPEED gain doubled: `react` = the
// multiplier on the rolled reaction time, Hero 0.49 -> 0.325; aim +2.5% -> +5% and morale +4 -> +8 per rank)
const VET_LEVELS = [
    { lv: 1, name: 'Recruit',  xp: 0,    hp: 1.00, dmg: 1.00, react: 1.000, col: '#9aa4ae' },
    // owner request (rank buffs): the steps between ranks were raised (Hero was HP x1.36 / damage x1.40)
    { lv: 2, name: 'Private',  xp: 40,   hp: 1.16, dmg: 1.16, react: 0.843, col: '#c98a4b' },
    { lv: 3, name: 'Corporal', xp: 120,  hp: 1.32, dmg: 1.34, react: 0.709, col: '#dba46a' },
    { lv: 4, name: 'Sergeant', xp: 260,  hp: 1.50, dmg: 1.54, react: 0.594, col: '#c9d1d9' },
    { lv: 5, name: 'Veteran',  xp: 480,  hp: 1.70, dmg: 1.76, react: 0.493, col: '#eef3f8' },
    { lv: 6, name: 'Elite',    xp: 800,  hp: 1.92, dmg: 2.00, react: 0.404, col: '#f2cc60' },
    { lv: 7, name: 'Hero',     xp: 1300, hp: 2.16, dmg: 2.24, react: 0.325, col: '#ffd166' }
];

const VET = {
    react: [0.28, 0.80],   // s — a Recruit's reaction time is rolled once inside this band
    reactLv: 0.085,        // (before the V15 balance pass: −8.5% per rank; the per-rank multiplier now lives in VET_LEVELS[].react)
    reactHavoc: 0.8,       // HAVOC suit targeting aids
    switchFrac: 0.25,      // switching to another target mid-fight costs a quarter of the reaction time
    contactGap: 1.2,       // s without an aimed shot → the next enemy is a fresh contact (full reaction time)
    acc: [0.72, 0.93],     // a Recruit's marksmanship (hit chance at the edge of his range)
    accLv: 0.05,           // + per rank above Recruit (owner request: was 0.015, then 0.025; V15 balance: doubled)
    accHavoc: 0.05,
    accSurvivor: -0.08,    // civilians who joined shoot worse
    accClose: 0.6,         // share of the remaining miss chance that disappears at point blank
    accMin: 0.2, accMax: 0.99,
    missPad: [14, 34],     // px — a miss passes this far beside the target (plus its radius)
    noRoll: new Set(['flame', 'acid', 'bomb', 'artillery']),   // stream / lobbed weapons: no aimed-shot roll
    xpDmg: 1 / 20,         // XP per point of damage dealt to an enemy
    xpKill: 3, xpKillPer: 2,   // zombie kill = 3 + 2 × its wave cost (walker 5, brute 11, abomination 27)
    xpMerc: 8, xpMercVeh: 24, xpStruct: 10, xpHive: 60,
    xpCombat: 0.15,        // per s fighting (enemies close AND fired or was hit within the last 3 s)
    xpWork: 0.12,          // per s healing / building / repairing
    msgEvery: 2.5,         // s between promotion radio messages
    xpVehicle: 0.3         // owner request (V15 additions): vehicles hit far harder than a rifle — they earn 30% of the XP
};

// owner request (V15 additions — "make armored vehicles that are armed also have veterancy"): the armed armoured
// vehicles + (judgement call, so the Training Center's aircraft bays mean something) the armed aircraft. Rank only:
// HP and damage grow with rank exactly like a soldier's; no morale, no reaction time, no hit roll (Recruit = the old
// stats, so the existing balance is rank 1). Experience from damage dealt and kills (× VET.xpVehicle).
const VET_VEHICLE_TYPES = new Set(['humvee', 'mrap', 'stryker', 'bradley', 'abrams', 'flameapc', 'rockettruck', 'blackhawk', 'apache', 'bomber', 'strikejet']);

const MOR = {
    tick: 0.5,             // s between evaluations per soldier
    radius: 220,           // px — threat / support scan
    allyRadius: 160,
    base: 80,
    perRank: 8,            // owner request (rank buffs): was 3, then 4; V15 balance: doubled
    perAlly: 2.5, allyMax: 15,
    fortified: 8,          // on a wall / roof, near the HQ or a friendly turret / watchtower / wall
    havoc: 25,             // HAVOC Marines are hard to break
    // (the HAVOC Commander's old +8 within 260 px is now the Field Commander's aura — owner request, V15 additions)
    commanderRadius: 260,
    medic: 4,
    // owner request (V15 balance — "morale drops a little too fast and soldiers desert super quickly"): the threat
    // weight, the shocks and the downward drift were roughly halved, and a soldier panics only below 15 (was 22)
    // owner request (V15 fixes — "Morale shouldn't drop so drastically with enemies close. Add a few other factors to
    // morale: whether the unit feels surrounded, the deaths of comrades, etc"): ENEMIES CLOSE now saturates —
    // threatMax × (1 − e^(−threat / threatScale)): one walker close ≈ −2 (as before), ten ≈ −16 (was −28), a horde of
    // 30 ≈ −29 (was −61 / the cap 66). What breaks soldiers now is the SITUATION: SURROUNDED, OUTNUMBERED, COMRADES LOST.
    threatMax: 48, threatScale: 24,   // threat = Σ WAVE_COST weight (walker 1 … abomination 12) × closeness (was a straight × 2.8, cap 66)
    surrounded: 18, surroundSec: 0.6, surroundMin: 3,   // − up to 18 when enemies stand in 5 … 8 of the 8 directions around him (each with ≥ 0.6 threat; needs ≥ 3 threat in all)
    outnumbered: 12, outnumberedAt: 3,   // − (threat per soldier present − 3), up to 12 (comrades share the pressure)
    lossMax: 16, lossFade: 0.2,          // COMRADES LOST: every death nearby also leaves a memory (= its shock) that fades 0.2/s; − up to 16
    winPer: 1.5, winMax: 8, winFade: 0.25,   // ON A ROLL: + per kill (× min(3, enemy weight)), up to + 8, fading 0.25/s
    wounds: 30,            // at 0 HP (scales with missing health)
    starving: 12, hungry: 4,
    infected: 10, alone: 8, noAmmo: 15, civilian: 10, radiation: 5,
    fall: 3.5, rise: 3, riseSafe: 7,   // drift per second toward the evaluated level (was 9 / 2.5 / 6)
    hitShock: 22,          // × damage / max HP (was 45)
    allyLost: 6, allyRisen: 10, lossRadius: 240,   // (was 12 / 20)
    killBoost: 2, promoteBoost: 15,
    shaken: 45, panicAt: 15, recover: 40,   // (was 50 / 22 / 45)
    minPanic: 4, maxPanic: 20,              // (was 5 / 30)
    berserkRange: 320, fleeDist: 280, fleeReplan: 1.5,
    msgEvery: 3
};

const MOR_PANIC_TEXT = { flee: 'FALLING BACK', cower: 'FROZEN IN FEAR', wild: 'FIRING WILDLY', berserk: 'GONE BERSERK — CHARGING THE ENEMY' };

// rank badges: src/engine/vet-badges.js (vetBadgeSprite, VET_BADGE_URLS)

defineGameMethods({
    // ------------------------------------------------------------------ veterancy -------------------------------
    vetEligible(e) { return !!e && e.category === 'unit' && e.faction === 'player'; },
    // owner request (V15 additions): armed armoured vehicles / armed aircraft carry a rank too (no morale)
    vetVehicle(e) { return !!e && e.category === 'vehicle' && e.faction === 'player' && VET_VEHICLE_TYPES.has(e.type); },
    vetRanked(e) { return this.vetEligible(e) || this.vetVehicle(e); },

    // stable per-soldier roll in [0, 1) (never touches Math.random)
    vetHash(id, salt) {
        let h = Math.imul((id | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
        h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
        h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    },

    // the veterancy / morale random stream (shot rolls, panic behaviour) — separate from Math.random
    vetRng() {
        const s = this.vetRngS = ((this.vetRngS | 0) + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },

    // lazily created (new soldiers and soldiers from older saves alike)
    vetOf(u) {
        if (u.vet && typeof u.vet === 'object') return u.vet;
        const r1 = this.vetHash(u.id, 11), r2 = this.vetHash(u.id, 23);
        u.vet = {
            xp: 0, lv: 1, hm: 1,
            acc: Math.round((VET.acc[0] + (VET.acc[1] - VET.acc[0]) * r1) * 100) / 100,      // 2 decimals = what a save keeps
            react: Math.round((VET.react[0] + (VET.react[1] - VET.react[0]) * r2) * 100) / 100
        };
        return u.vet;
    },

    vetLevel(u) { return this.vetRanked(u) ? this.vetOf(u).lv : 0; },
    vetLevelDef(u) { return VET_LEVELS[Math.max(1, Math.min(7, this.vetOf(u).lv)) - 1]; },
    vetDmgMult(u) { return this.vetRanked(u) ? this.vetLevelDef(u).dmg : 1; },

    // the soldier behind a shot: HAVOC weapon proxies (Object.create(marine)) and window gunners (`vetUnit`)
    vetShooterUnit(shooter) {
        if (!shooter) return null;
        if (shooter.vetUnit) return shooter.vetUnit;
        if (!Object.prototype.hasOwnProperty.call(shooter, 'id')) {
            const p = Object.getPrototypeOf(shooter);
            if (p && p !== Object.prototype && this.vetEligible(p)) return p;
        }
        return this.vetRanked(shooter) ? shooter : null;
    },

    vetReactionTime(u) {
        const v = this.vetOf(u);
        let t = v.react * VET_LEVELS[Math.max(1, Math.min(7, v.lv)) - 1].react;   // V15 balance: per-rank table (doubled gain)
        if (u.havoc) t *= VET.reactHavoc;
        if (u.isSurvivor) t *= 1.15;
        if (u.food !== undefined && u.food <= 0) t *= 1.2;
        if (this.cmdAura(u)) t *= COMMANDER.react;   // owner request (V15): Field Commander's aura
        const P = u.panic;
        if (P && P.k === 'berserk') t *= 0.4;
        else if (!P && this.moraleOn() && typeof u.mor === 'number' && u.mor < MOR.shaken) t *= 1.3;
        return t;
    },

    // hit chance of an aimed round at distance d (weapon range R)
    vetAccuracy(u, d, R) {
        const v = this.vetOf(u);
        let a = v.acc + VET.accLv * (v.lv - 1);
        if (u.havoc) a += VET.accHavoc;
        if (u.isSurvivor) a += VET.accSurvivor;
        if (u.onWall || u.roof) a += 0.03;   // braced, elevated
        if (Math.hypot(u.vx || 0, u.vy || 0) > 25) a -= 0.05;   // firing on the move
        if (this.cmdAura(u)) a += COMMANDER.acc;   // owner request (V15): Field Commander's aura
        if (this.moraleOn()) {
            const P = u.panic;
            if (P) a -= P.k === 'wild' ? 0.25 : 0.1;
            else if (typeof u.mor === 'number' && u.mor < MOR.shaken) a -= 0.08;
        }
        const close = R > 0 ? Math.max(0, 1 - d / R) : 0;
        a = a + (1 - a) * VET.accClose * close;
        return Math.max(VET.accMin, Math.min(VET.accMax, a));
    },

    // called from tryFire: the first shot at a new contact waits for the soldier's reaction time
    vetReactBlock(u) {
        const now = this.elapsedTime;
        const tid = u._aimTid !== undefined ? u._aimTid : null;
        if (u._vAimAt === undefined || now - u._vAimAt > VET.contactGap) {
            u._vReact = now + this.vetReactionTime(u);
            u._vTid = tid;
        } else if (tid !== u._vTid) {
            u._vTid = tid;
            if (tid !== null) u._vReact = Math.max(u._vReact || 0, now + this.vetReactionTime(u) * VET.switchFrac);
        }
        u._vAimAt = now;
        return now < (u._vReact || 0);
    },

    // called from fireProjectile (after the aim point is known): marksmanship roll + rank damage. Returns the
    // (possibly moved) aim point and the damage multiplier.
    vetShot(shooter, weapon, aimId, o, tx, ty) {
        const u = this.vetShooterUnit(shooter);
        if (!u) return null;
        let missed = false;
        if (u.category === 'vehicle') return { tx, ty, missed, mult: this.vetLevelDef(u).dmg, unit: u };   // vehicles: rank damage only (no hit roll)
        if (!VET.noRoll.has(weapon) && aimId !== null && aimId !== undefined) {
            const t = this.getEntityById(aimId);
            if (t && !(t.isAir && !t.landed) && (t.category === 'zombie' || t.category === 'merc' || t.category === 'unit' || t.category === 'survivor' || t.category === 'vehicle')) {
                const d = Math.hypot(t.x - o.x, t.y - o.y);
                const R = Math.max(40, this.effectiveRange(u) || shooter.range || 200);
                if (this.vetRng() >= this.vetAccuracy(u, d, R)) {
                    missed = true;
                    const a = Math.atan2(t.y - o.y, t.x - o.x), side = this.vetRng() < 0.5 ? -1 : 1;
                    const off = (t.radius || 10) + VET.missPad[0] + this.vetRng() * (VET.missPad[1] - VET.missPad[0]);
                    const over = (this.vetRng() - 0.3) * 40;
                    tx = t.x + Math.cos(a + side * Math.PI / 2) * off + Math.cos(a) * over;
                    ty = t.y + Math.sin(a + side * Math.PI / 2) * off + Math.sin(a) * over;
                }
            }
        }
        return { tx, ty, missed, mult: this.vetLevelDef(u).dmg * (this.cmdAura(u) ? COMMANDER.dmg : 1), unit: u };   // + the Field Commander's aura (owner request, V15)
    },

    vetAddXp(u, xp) {
        if (!this.vetRanked(u) || !(xp > 0)) return;
        const v = this.vetOf(u);
        v.xp = Math.round((v.xp + xp) * 100) / 100;
        let up = false;
        while (v.lv < VET_LEVELS.length && v.xp >= VET_LEVELS[v.lv].xp) { v.lv++; up = true; }
        if (!up) return;
        this.statAdd('promotions', 1);
        this.vetSyncHp(u, false);
        if (typeof u.mor === 'number') u.mor = Math.min(100, u.mor + MOR.promoteBoost);
        const L = this.vetLevelDef(u);
        if (this.elapsedTime - (this._vetMsgAt || -99) > VET.msgEvery) {
            this._vetMsgAt = this.elapsedTime;
            sfx.playRadioAck('select');
            this.showRadio(`⭐ ${u.name.toUpperCase()} PROMOTED TO ${L.name.toUpperCase()} (RANK ${L.lv}/7) — HP ×${L.hp.toFixed(2)}, DAMAGE ×${L.dmg.toFixed(2)}.`);
        }
        if (this.selectedIds.has(u.id)) this.updateSelectionUI();
    },

    // bring maxHp in line with the rank. `proportional`: keep the health fraction (used after the kit changed max HP);
    // otherwise a promotion adds the extra max HP as health.
    vetSyncHp(u, proportional) {
        if (!this.vetRanked(u)) return;
        const v = this.vetOf(u);
        const m = this.vetLevelDef(u).hp, hm = v.hm || 1;
        if (Math.abs(m - hm) < 1e-9) return;
        const oldMax = u.maxHp || 1;
        const frac = Math.max(0, Math.min(1, (u.hp || 0) / oldMax));
        u.maxHp = Math.max(1, Math.round(oldMax * m / hm));
        u.hp = proportional ? Math.max(1, Math.round(u.maxHp * frac)) : Math.min(u.maxHp, Math.max(1, u.hp + (u.maxHp - oldMax)));
        v.hm = m;
    },

    // damage dealt by a player soldier (damageEntity → here, while `_dmgBy` names the soldier)
    vetCredit(u, t, dealt, killed) {
        if (!this.vetRanked(u) || !t) return;
        let xp = Math.max(0, dealt) * VET.xpDmg;
        if (killed) {
            if (t.category === 'zombie') xp += VET.xpKill + VET.xpKillPer * ((typeof WAVE_COST !== 'undefined' && WAVE_COST[t.type]) || 1);
            else if (t.category === 'hive') xp += VET.xpHive;
            else if (t.category === 'merc') xp += t.vtype ? VET.xpMercVeh : VET.xpMerc;
            else if (t.category === 'mercstruct') xp += VET.xpStruct;
            else xp += VET.xpKill;
            if (typeof u.mor === 'number') u.mor = Math.min(100, u.mor + MOR.killBoost);
            if (this.vetEligible(u)) {   // owner request (V15 fixes): ON A ROLL — kills steady a soldier for a while
                const w = t.category === 'zombie' ? ((typeof WAVE_COST !== 'undefined' && WAVE_COST[t.type]) || 1) : 2;
                u.morWin = Math.min(MOR.winMax * 1.5, (u.morWin || 0) + MOR.winPer * Math.min(3, w));
            }
        }
        if (u.category === 'vehicle') xp *= VET.xpVehicle;   // owner request (V15 additions)
        this.vetAddXp(u, xp);
    },

    vetBadgeURL(lv) {
        if (!VET_BADGE_URLS[lv]) VET_BADGE_URLS[lv] = vetBadgeSprite(lv).toDataURL();
        return VET_BADGE_URLS[lv];
    },

    vetBadgeHTML(lv, cls = 'vet-badge') {
        return `<img class="${cls}" src="${this.vetBadgeURL(lv)}" alt="RANK ${lv}">`;
    },

    // ------------------------------------------------------------------ morale ----------------------------------
    moraleOn() { return !this.settings || this.settings.morale !== false; },

    // per-frame hook from updateFriendlyMobile (cheap until the soldier's next evaluation is due)
    vetMoraleTick(u) {
        if (!this.vetEligible(u)) return;
        const now = this.elapsedTime;
        if (u._morAt === undefined) u._morAt = now + this.vetHash(u.id, 5) * MOR.tick;
        if (now < u._morAt) return;
        const dt = Math.min(1.5, Math.max(0, now - (u._morLast !== undefined ? u._morLast : now - MOR.tick)));
        u._morLast = now;
        u._morAt = now + MOR.tick;
        const v = this.vetOf(u);

        // ---- one scan: threats, comrades, support, fortifications
        let threat = 0, vx = 0, vy = 0, allies = 0, medic = false, fort = !!(u.onWall || u.roof);
        const sec = [0, 0, 0, 0, 0, 0, 0, 0];   // owner request (V15 fixes): threat per 45° direction (SURROUNDED)
        let fieldCmd = null;   // owner request (V15): a Field Commander's aura (field-commander.js)
        this.forEachInRadius(u.x, u.y, Math.max(MOR.commanderRadius, COMMANDER.radius), (e) => {
            if (e === u || e._removed) return;
            const d = Math.hypot(e.x - u.x, e.y - u.y);
            if (e.faction === 'player') {
                if (e.category === 'unit') {
                    if (d <= MOR.allyRadius) { allies++; if (e.type === 'medic' || e.havoc === 'medic') medic = true; }
                    if (!fieldCmd && this.cmdInspires(e, u, d)) fieldCmd = e;
                } else if (e.category === 'vehicle') {
                    if (d <= MOR.allyRadius) allies++;
                } else if (e.category === 'building' && !e.underConstruction && !e.ruined && d <= 140 &&
                    (e.type === 'turret' || e.type === 'watchtower' || e.type === 'wall' || e.type === 'gate' || e.type === 'hq')) fort = true;
                return;
            }
            if (d > MOR.radius || typeof e.hp !== 'number' || e.hp <= 0 || e.captive || !this.areHostile('player', e.faction)) return;
            let w = 0;
            if (e.category === 'zombie') w = (typeof WAVE_COST !== 'undefined' && WAVE_COST[e.type]) || 1;
            else if (e.category === 'hive') w = 3;
            else if (e.category === 'merc') w = e.vtype ? 4 : 1.5;
            else if (e.category === 'mercstruct' && e.type === 'mturret') w = 2;
            if (!w) return;
            const k = w * (0.4 + 0.6 * Math.max(0, 1 - d / MOR.radius));
            threat += k;
            if (d > 1) { vx += (e.x - u.x) / d * k; vy += (e.y - u.y) / d * k; sec[Math.floor((Math.atan2(e.y - u.y, e.x - u.x) + Math.PI) / (Math.PI / 4)) & 7] += k; }
        });
        if (!fort) { const hq = this.getHqEntity(); if (hq && Math.hypot(hq.x - u.x, hq.y - u.y) < 300) fort = true; }
        u._morTv = threat > 0 ? { x: vx, y: vy, s: threat } : null;
        if (fieldCmd) { u._cmdUntil = now + COMMANDER.stay; u._cmdId = fieldCmd.id; }

        // ---- experience from fighting under fire / support work
        const fought = threat > 0 && ((u.recoilAt !== undefined && now - u.recoilAt < 3) || (u._morHitAt !== undefined && now - u._morHitAt < 3));
        if (fought) this.vetAddXp(u, VET.xpCombat * dt);
        if ((u.type === 'medic' && u.healTargetId) || (u.state === 'build' && u.building) || (u.state === 'repair' && u.repairing) || (u.havoc === 'medic' && u.medIds && u.medIds.length)) this.vetAddXp(u, VET.xpWork * dt);

        if (!this.moraleOn()) { u.mor = 100; if (u.panic) delete u.panic; u._morWhy = ''; return; }

        // ---- the level morale drifts toward
        const why = [];
        const add = (n, label) => { if (Math.abs(n) >= 1) why.push([n, label]); return n; };
        const hpFrac = u.maxHp > 0 ? Math.max(0, Math.min(1, u.hp / u.maxHp)) : 1;
        let eq = MOR.base + (v.lv - 1) * MOR.perRank;
        eq += add(Math.min(MOR.allyMax, allies * MOR.perAlly), 'COMRADES');
        if (fort) eq += add(MOR.fortified, 'FORTIFIED');
        if (u.havoc) eq += add(MOR.havoc, 'HAVOC SUIT');
        if (medic) eq += add(MOR.medic, 'MEDIC NEAR');
        if (fieldCmd) eq += add(COMMANDER.morEq, 'COMMANDER');
        if (u.sw && this.shieldWallOf(u)) eq += add(RIOT.morale, 'SHIELD WALL');   // owner request (V15)
        const spent = this.riotExhausted(u, threat);   // owner request (V15): an exhausted shield-bearer loses heart quickly
        if (spent) eq += add(-(RIOT.fat.morale + (RIOT.fat.moraleFull - RIOT.fat.morale) * spent), 'EXHAUSTED');
        const resolve = this.cmdResolve(u);   // owner request (V15 additions): the commander himself rarely breaks
        if (resolve) eq += add(resolve.eq, 'COMMAND RESOLVE');
        eq += add(-MOR.threatMax * (1 - Math.exp(-threat / MOR.threatScale)), 'ENEMIES CLOSE');
        // owner request (V15 fixes): the situation — surrounded, outnumbered, comrades lost, kills
        let dirs = 0;
        for (let i = 0; i < 8; i++) if (sec[i] >= MOR.surroundSec) dirs++;
        const surrounded = threat >= MOR.surroundMin && dirs >= 5;   // 5 of 8 directions = more than half way round (a wide front is not 'surrounded')
        if (surrounded) eq += add(-MOR.surrounded * Math.min(1, (dirs - 4) / 4), 'SURROUNDED');
        const perMan = threat / (allies + 1);
        if (perMan > MOR.outnumberedAt) eq += add(-Math.min(MOR.outnumbered, perMan - MOR.outnumberedAt), 'OUTNUMBERED');
        if (u.morLoss > 0) { u.morLoss = Math.max(0, Math.round((u.morLoss - MOR.lossFade * dt) * 100) / 100); eq += add(-Math.min(MOR.lossMax, u.morLoss), 'COMRADES LOST'); }
        if (u.morWin > 0) { u.morWin = Math.max(0, Math.round((u.morWin - MOR.winFade * dt) * 100) / 100); eq += add(Math.min(MOR.winMax, u.morWin), 'ON A ROLL'); }
        eq += add(-(1 - hpFrac) * MOR.wounds, 'WOUNDED');
        if (u.food !== undefined && this.settings.hunger !== false) {
            if (u.food <= 0) eq += add(-MOR.starving, 'STARVING');
            else if (u.food < 25) eq += add(-MOR.hungry, 'HUNGRY');
        }
        if (u.infected) eq += add(-MOR.infected, 'INFECTED');
        if (threat > 0 && allies === 0) eq += add(-MOR.alone, 'ALONE');
        if (threat > 0 && !u.unarmed && u.ammoType && !this.hasAmmo(u)) eq += add(-MOR.noAmmo, 'NO AMMO');
        if (u.isSurvivor) eq += add(-MOR.civilian, 'CIVILIAN');
        if (u.radHitAt !== undefined && now - u.radHitAt < 2) eq += add(-MOR.radiation, 'RADIATION');
        eq = Math.max(0, Math.min(100, eq));
        why.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
        u._morWhy = why.slice(0, 4).map(([n, l]) => `${l} ${n > 0 ? '+' : '−'}${Math.round(Math.abs(n))}`).join(', ');
        u._morEq = Math.round(eq);

        if (typeof u.mor !== 'number') u.mor = Math.min(100, Math.max(eq, 60));
        if (u.mor > eq) u.mor = Math.max(eq, u.mor - MOR.fall * (u.havoc ? 0.5 : 1) * (resolve ? resolve.fall : 1) * (spent ? RIOT.fat.moraleFall : 1) * dt);
        else u.mor = Math.min(eq, u.mor + (threat > 0 ? MOR.rise : MOR.riseSafe) * dt);
        if (fieldCmd) u.mor = Math.min(100, u.mor + COMMANDER.morRate * dt);   // the commander's steady encouragement
        u.mor = Math.round(u.mor * 100) / 100;

        // ---- panic episodes
        if (u.panic) {
            const P = u.panic;
            if ((u.mor >= MOR.recover && P.t >= MOR.minPanic) || P.t >= MOR.maxPanic) this.endPanic(u);
        } else if (u.mor < (resolve ? resolve.panicAt : MOR.panicAt) && !u.roofClimb && !(u.climbT > 0)) {
            this.startPanic(u, surrounded || (threat > 0 && Math.hypot(vx, vy) < threat * 0.35));
        }
    },

    startPanic(u, surrounded) {
        const r = this.vetRng(), lv = this.vetOf(u).lv;
        let k;
        if (u.onWall || u.roof) k = (!u.unarmed && r < 0.4) ? 'wild' : 'cower';
        else if (u.unarmed || (u.ammoType && !this.hasAmmo(u))) k = r < 0.75 ? 'flee' : 'cower';
        else if ((u.havoc || lv >= 5) && r < (u.havoc ? 0.5 : 0.35)) k = 'berserk';
        else if (surrounded) k = r < 0.55 ? 'cower' : 'wild';
        else k = r < 0.55 ? 'flee' : (r < 0.8 ? 'wild' : 'cower');
        u.panic = { k, t: 0, x: null, y: null, re: 0 };
        this.statAdd('panics', 1);
        this._morPanicN = (this._morPanicN || 0) + 1;
        if (this.elapsedTime - (this._morMsgAt || -99) > MOR.msgEvery) {
            const n = this._morPanicN;
            this._morMsgAt = this.elapsedTime;
            this._morPanicN = 0;
            sfx.playRadioAck('alert');
            this.showRadio(n > 1 ? `⚠ ${n} SOLDIERS ARE PANICKING — THEY WILL NOT OBEY ORDERS UNTIL THEY RECOVER.` : `⚠ ${u.name.toUpperCase()} IS PANICKING — ${MOR_PANIC_TEXT[k]}!`);
        }
        if (this.selectedIds.has(u.id)) this.updateSelectionUI();
    },

    endPanic(u) {
        if (!u.panic) return;
        delete u.panic;
        u.mor = Math.max(u.mor || 0, MOR.recover);
        if (this.selectedIds.has(u.id)) { this.showRadio(`✔ ${u.name.toUpperCase()} HAS REGAINED COMPOSURE AND IS FOLLOWING ORDERS AGAIN.`); this.updateSelectionUI(); }
    },

    // from updateFriendlyMobile: the panicking soldier acts on his own. Returns true when it took over this frame.
    updatePanic(u, dt) {
        const P = u.panic;
        if (!P || !this.moraleOn()) { if (P) delete u.panic; return false; }
        P.t += dt;
        if (P.k === 'flee' && (u.onWall || u.roof)) P.k = 'cower';
        if (P.k === 'flee') {
            P.re -= dt;
            if (P.re <= 0 || P.x === null) { P.re = MOR.fleeReplan; const p = this.panicFleePoint(u); P.x = p.x; P.y = p.y; }
            if (Math.hypot(P.x - u.x, P.y - u.y) > 14) this.moveEntityToward(u, P.x, P.y, dt);
            return true;
        }
        if (P.k === 'cower') return true;
        // wild fire / berserk charge
        const R = this.effectiveRange(u);
        if (!(R > 0) || u.unarmed) return true;
        const t = this.findNearestEnemy(u.x, u.y, P.k === 'berserk' ? Math.max(R, MOR.berserkRange) : R, false, (e) => this.hasFireLine(u, e));
        if (!t) return true;
        const d = Math.hypot(t.x - u.x, t.y - u.y);
        const charge = P.k === 'berserk' && d > R * 0.55 && !u.onWall && !u.roof;
        if (charge) this.moveEntityToward(u, t.x, t.y, dt);
        const aligned = this.aimAt(u, t.x, t.y, dt, !charge);
        u._aimTid = t.id;
        if (aligned && d <= R + (t.radius || 0) * 0.5) this.tryFire(u, t.x, t.y);
        return true;
    },

    // away from the weighted threat direction; toward the HQ when it lies on the safe side
    panicFleePoint(u) {
        const tv = u._morTv;
        let ax = 0, ay = 0;
        if (tv && Math.hypot(tv.x, tv.y) > 0.01) { const m = Math.hypot(tv.x, tv.y); ax = -tv.x / m; ay = -tv.y / m; }
        else { const a = this.vetHash(u.id, 7) * Math.PI * 2; ax = Math.cos(a); ay = Math.sin(a); }
        const hq = this.getHqEntity();
        if (hq) {
            const hd = Math.hypot(hq.x - u.x, hq.y - u.y);
            if (hd > 60) {
                const hx = (hq.x - u.x) / hd, hy = (hq.y - u.y) / hd;
                if (hx * ax + hy * ay > -0.2) { ax = ax * 0.5 + hx * 0.5; ay = ay * 0.5 + hy * 0.5; const m = Math.hypot(ax, ay) || 1; ax /= m; ay /= m; }
            }
        }
        let x = Math.max(TILE_SIZE, Math.min(MAP_WIDTH - TILE_SIZE, u.x + ax * MOR.fleeDist));
        let y = Math.max(TILE_SIZE, Math.min(MAP_HEIGHT - TILE_SIZE, u.y + ay * MOR.fleeDist));
        if (this.navBlocked) {
            const i = this.navNearestPassable(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE), u, false, 6);
            if (i >= 0) { x = (i % MAP_COLS) * TILE_SIZE + TILE_SIZE / 2; y = Math.floor(i / MAP_COLS) * TILE_SIZE + TILE_SIZE / 2; }
            else { x = u.x; y = u.y; }
        }
        return { x, y };
    },

    // damageEntity hook: a hit shakes the soldier at once
    moraleOnHit(u, amount) {
        u._morHitAt = this.elapsedTime;
        if (!this.moraleOn() || !(amount > 0)) return;
        if (typeof u.mor !== 'number') u.mor = 80;
        const rs = this.cmdResolve(u);
        u.mor = Math.max(0, u.mor - MOR.hitShock * amount / Math.max(1, u.maxHp || 1) * (u.havoc ? 0.5 : 1) * (rs ? rs.shock : 1));
    },

    // killEntity hook: comrades nearby lose heart (worse when the dead man gets back up as one of the infected)
    moraleOnAllyLost(dead, rises) {
        if (!this.moraleOn()) return;
        const base = (rises ? MOR.allyRisen : MOR.allyLost) * (dead.category === 'vehicle' ? 0.6 : 1);
        this.forEachInRadius(dead.x, dead.y, MOR.lossRadius, (e) => {
            if (e === dead || !this.vetEligible(e) || e._removed) return;
            const d = Math.hypot(e.x - dead.x, e.y - dead.y);
            if (d > MOR.lossRadius) return;
            if (typeof e.mor !== 'number') e.mor = 80;
            const rs = this.cmdResolve(e);
            const hit = base * (1 - 0.5 * d / MOR.lossRadius) * (e.havoc ? 0.5 : 1) * (rs ? rs.shock : 1);
            e.mor = Math.max(0, e.mor - hit);
            e.morLoss = Math.min(MOR.lossMax * 2, (e.morLoss || 0) + hit);   // owner request (V15 fixes): COMRADES LOST lingers (fades in the morale tick)
        });
    },

    moraleState(u) {
        if (!this.moraleOn() || !this.vetEligible(u)) return 'steady';
        if (u.panic) return 'panic';
        return typeof u.mor === 'number' && u.mor < MOR.shaken ? 'shaken' : 'steady';
    },

    // order feedback (command-queue.js issueOrders): orders reach panicking soldiers but wait until they recover
    notePanicOrders(units) {
        if (!this.moraleOn()) return;
        const n = units.filter(u => u && u.panic && this.selectedIds.has(u.id)).length;
        if (!n || this.elapsedTime - (this._morOrderMsgAt || -99) < 2) return;
        this._morOrderMsgAt = this.elapsedTime;
        this.showRadio(n === 1 ? '⚠ THAT SOLDIER IS PANICKING — HE WILL CARRY OUT THE ORDER ONCE HE RECOVERS.' : `⚠ ${n} OF THEM ARE PANICKING — THEY WILL CARRY OUT THE ORDER ONCE THEY RECOVER.`);
    },

    // ------------------------------------------------------------------ interface -------------------------------
    vetStatusParts(ent) {
        if (!this.vetRanked(ent)) return [];
        const v = this.vetOf(ent), L = this.vetLevelDef(ent), next = VET_LEVELS[v.lv];
        const img = this.vetBadgeHTML(v.lv);
        const xpTxt = next ? `${Math.floor(v.xp)}/${next.xp} XP` : 'MAX RANK';
        const R = Math.max(40, this.effectiveRange(ent) || ent.range || 200);
        const acc = Math.round(this.vetAccuracy(ent, R * 0.5, R) * 100);
        const parts = [
            `<span class="cmp" style="color:${L.col}">${img} ${L.name.toUpperCase()} · ${xpTxt}</span>`,
            `<span class="xd" style="color:${L.col}">${img} RANK ${v.lv}/7 ${L.name.toUpperCase()} · ${xpTxt} · HP ×${L.hp.toFixed(2)} · DMG ×${L.dmg.toFixed(2)}</span>`
        ];
        if (ent.category === 'vehicle') return parts;   // vehicles / aircraft: rank only (owner request, V15 additions)
        if (!ent.unarmed) parts.push(`<span class="xd" style="color:#8b949e">🎯 MARKSMANSHIP ${acc}% (MID RANGE) · REACTION ${this.vetReactionTime(ent).toFixed(2)}s</span>`);
        return parts;
    },

    moraleStatusParts(ent) {
        if (!this.vetEligible(ent) || !this.moraleOn()) return [];
        const m = Math.round(typeof ent.mor === 'number' ? ent.mor : 100);
        const st = this.moraleState(ent);
        const col = st === 'panic' ? '#ff5a4f' : (st === 'shaken' ? '#e3b341' : '#7ee787');
        const label = st === 'panic' ? 'PANICKING' : (st === 'shaken' ? 'SHAKEN' : 'STEADY');
        const parts = [`<span class="cmp" style="color:${col}">♥ MORALE ${m} · ${label}</span>`,
            `<span class="xd" style="color:${col}">♥ MORALE ${m}/100 — ${label}${ent._morWhy ? ` (${ent._morWhy})` : ''}</span>`];
        if (st === 'panic') parts.push(`<span style="color:#ff5a4f">⚠ ${MOR_PANIC_TEXT[ent.panic.k]} — NOT OBEYING ORDERS</span>`);
        else if (st === 'shaken') parts.push('<span class="xd" style="color:#e3b341">⚠ SHAKEN — WORSE AIM AND SLOWER REACTIONS; PANICS BELOW ' + MOR.panicAt + '</span>');
        return parts;
    },

    // world overlay (unit drawing, after the health bar): rank badge when selected, panic / shaken marker
    renderVetMorale(ctx, ent, lift, isSelected) {
        if (this.vetVehicle(ent)) {   // owner request (V15 additions): a selected armed vehicle / aircraft shows its rank
            if (!isSelected || !this.overlayOn('rank')) return;
            const spr = vetBadgeSprite(this.vetOf(ent).lv);
            ctx.drawImage(spr, Math.round(ent.x - spr.width / 2), Math.round(ent.y - (ent.radius || 16) - 14 - lift - spr.height));
            return;
        }
        if (!this.vetEligible(ent)) return;
        const top = ent.y - (ent.havoc ? 22 : 16) - lift;
        if (isSelected && this.overlayOn('rank')) {   // OVERLAYS ▾ (owner request, V15)
            const spr = vetBadgeSprite(this.vetOf(ent).lv);
            ctx.drawImage(spr, Math.round(ent.x - spr.width / 2), Math.round(top - 8 - spr.height));
        }
        const st = this.moraleState(ent);
        if ((st === 'panic' || (st === 'shaken' && isSelected)) && this.overlayOn('morale')) {
            const x = Math.round(ent.x + (isSelected ? 16 : 0)), y = Math.round(top - (isSelected ? 18 : 10));
            const on = st === 'shaken' || Math.floor(this.elapsedTime * 4) % 2 === 0;
            ctx.fillStyle = '#0b0f14';
            ctx.fillRect(x - 3, y - 6, 6, 9);
            ctx.fillStyle = st === 'panic' ? (on ? '#ff5a4f' : '#a8322b') : '#e3b341';
            ctx.fillRect(x - 1, y - 5, 2, 5);   // "!"
            ctx.fillRect(x - 1, y + 1, 2, 2);
            if (st === 'panic' && ent.panic.k === 'flee') { ctx.fillStyle = '#f0f6fc'; ctx.fillRect(x + 4, y - 6, 1, 9); ctx.fillRect(x + 5, y - 6, 4, 3); }   // white flag
        }
    }
});
