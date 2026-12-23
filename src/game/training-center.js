'use strict';
// owner request (V15 additions — "Add a building that is a training center for troops. It can hold 3 vehicles,
// 3 aircraft, and 50 troops at a time. They can be trained which costs a little bit of resources and some time to
// advance each tier. However, units cannot be trained for the last tier of veterancy. That must be gained through
// battle."): the TRAINING CENTER.
// ---------------------------------------------------------------------------------------------------------------
// • Engineer menu TRAINING CENTER [;] (BUILDING_DEFS.trainingcenter, 3x3). Right-click it with soldiers, armed
//   armoured vehicles or armed aircraft selected (Shift queues): they walk / drive / fly there and go inside (order
//   kind 'train' → state 'totrain'). Room for TRAINING.cap: 50 troops, 3 vehicles, 3 aircraft.
// • Inside they are the building's `passengers` (exactly like troops in a transport: removed from the world, still
//   counted for Command Pop, items / armies / saves keep finding them). Every one of them trains on its own, one rank
//   at a time: each rank is paid when it starts (trainingCost: a little Scrap / Oil from the building's storage
//   network, more for vehicles and aircraft) and takes some time. Training stops at TRAINING.maxLv (rank 6, Elite) —
//   the seventh rank, Hero, is only earned in battle.
// • TARGET RANK [G] (per building, 2..6; default Elite), AUTO RELEASE [L] (default ON: a trainee that reaches the target
//   rank steps out by himself), PAUSE / RESUME [P], RELEASE ALL [U] (a rank in progress is refunded). A destroyed or
//   dismantled Training Center lets everybody out first.
// • Saved: `bld.passengers`, `bld.trnGoal`, `bld.trnAuto`, `bld.trnPaused`, `bld.trnProg`, each trainee's `trn` { lv, t, need, s, f }.
// owner request (V15 balance — "the training center trains the troops too fast for no price. Add a pricing system …
// different prices for different training speeds … the higher the veterancy, the more the training costs and the longer
// it takes", because the rank buffs were doubled): every rank costs base × growth^(rank − 1) Scrap / Oil and takes
// base × timeGrowth^(rank − 1) seconds, and the building runs one of three PROGRAMS (PROGRAM [K]): FIELD DRILL (cheap,
// slow), STANDARD, INTENSIVE (fast, expensive). A rank keeps the price / time it was started with.
const TRAINING = {
    cap: { unit: 50, veh: 3, air: 3 },
    maxLv: 6,                       // Elite — Hero (7) only in battle
    // per rank (from rank lv to lv + 1): Scrap / Oil / seconds = base × growth^(lv − 1), then × the program
    cost: {
        unit: { s: 60,  f: 15,  t: 35 },    // STANDARD: Recruit→Private 60 / 15 / 35 s … Veteran→Elite 445 / 110 / 134 s
        veh:  { s: 200, f: 80,  t: 50 },
        air:  { s: 240, f: 100, t: 60 }
    },
    growth: 1.65, timeGrowth: 1.4,
    programs: {
        drill:     { key: 'drill',     name: 'FIELD DRILL', cost: 0.6, time: 2.0,  icon: 'trn_prog_drill',     desc: 'cheap but slow (60% of the price, twice the time)' },
        standard:  { key: 'standard',  name: 'STANDARD',    cost: 1.0, time: 1.0,  icon: 'trn_prog_standard',  desc: 'the regular course' },
        intensive: { key: 'intensive', name: 'INTENSIVE',   cost: 2.2, time: 0.45, icon: 'trn_prog_intensive', desc: 'fast but expensive (220% of the price, 45% of the time)' }
    },
    programOrder: ['drill', 'standard', 'intensive'],
    reach: 18,                      // px beyond the footprint that counts as "at the door"
    msgEvery: 3
};

defineGameMethods({
    isTrainingCenter(b) { return !!b && b.category === 'building' && b.type === 'trainingcenter' && b.faction === 'player' && !b.underConstruction && !b._removed; },
    trainClass(u) { return u.category === 'unit' ? 'unit' : (AIRCRAFT_TYPES.has(u.type) ? 'air' : 'veh'); },
    trainGoal(b) { return Math.max(2, Math.min(TRAINING.maxLv, b.trnGoal || TRAINING.maxLv)); },
    trainCount(b, cls) { return (b.passengers || []).filter(p => this.trainClass(p) === cls).length; },
    trainProgram(b) { return TRAINING.programs[b && b.trnProg] || TRAINING.programs.standard; },
    // the price of training from rank `lv` to lv + 1 (`b` = the building: its program; none = STANDARD)
    trainingCostFor(cls, lv, b) {
        const K = TRAINING.cost[cls], P = this.trainProgram(b), k = Math.max(0, (lv || 1) - 1);
        const g = Math.pow(TRAINING.growth, k), gt = Math.pow(TRAINING.timeGrowth, k);
        return { s: Math.round(K.s * g * P.cost), f: Math.round(K.f * g * P.cost), t: Math.round(K.t * gt * P.time) };
    },
    trainingCost(u, lv, b) { return this.trainingCostFor(this.trainClass(u), lv, b); },
    // the whole course from rank `from` to `to` (card / tooltip)
    trainingCourse(cls, from, to, b) {
        const out = { s: 0, f: 0, t: 0 };
        for (let lv = from; lv < to; lv++) { const c = this.trainingCostFor(cls, lv, b); out.s += c.s; out.f += c.f; out.t += c.t; }
        return out;
    },
    fmtTrainTime(t) { t = Math.round(t); return t >= 60 ? `${Math.floor(t / 60)}m${String(t % 60).padStart(2, '0')}s` : `${t}s`; },

    // why unit `u` cannot go into Training Center `b` ('' = it can). `arriving`: counted again at the door.
    trainingAdmitBlock(b, u) {
        if (!this.isTrainingCenter(b)) return 'NO TRAINING CENTER';
        if (!this.vetRanked(u)) return 'ONLY SOLDIERS, ARMED ARMOURED VEHICLES AND ARMED AIRCRAFT CAN TRAIN';
        if (u.isSurvivor) return 'CIVILIANS DO NOT TRAIN';
        if (u.towId) return 'UNHITCH THE MORTAR FIRST';
        if (this.vetOf(u).lv >= TRAINING.maxLv) return `ALREADY ${VET_LEVELS[TRAINING.maxLv - 1].name.toUpperCase()} — ${VET_LEVELS[6].name.toUpperCase()} IS ONLY EARNED IN BATTLE`;
        const cls = this.trainClass(u);
        if (this.trainCount(b, cls) >= TRAINING.cap[cls]) return `NO ROOM — ${TRAINING.cap[cls]} ${cls === 'unit' ? 'TROOPS' : (cls === 'veh' ? 'VEHICLES' : 'AIRCRAFT')} AT A TIME`;
        return '';
    },

    // right-click with mobile forces on a finished Training Center. Returns true when the click was used.
    orderTraining(mobile, b, queue) {
        const ok = [], why = [];
        const room = { unit: TRAINING.cap.unit - this.trainCount(b, 'unit'), veh: TRAINING.cap.veh - this.trainCount(b, 'veh'), air: TRAINING.cap.air - this.trainCount(b, 'air') };
        for (const u of mobile) {
            const w = this.trainingAdmitBlock(b, u);
            if (w && !w.startsWith('NO ROOM')) { why.push(w); continue; }
            const cls = this.trainClass(u);
            if (room[cls] <= 0) { why.push(`NO ROOM — ${TRAINING.cap[cls]} ${cls === 'unit' ? 'TROOPS' : (cls === 'veh' ? 'VEHICLES' : 'AIRCRAFT')} AT A TIME`); continue; }
            room[cls]--;
            ok.push(u);
        }
        if (!ok.length) {
            if (!why.length) return false;
            sfx.playRadioAck('alert');
            this.showRadio(`🎖 TRAINING CENTER: ${why[0]}.`);
            return true;
        }
        this.issueOrders(ok, { kind: 'train', targetId: b.id }, queue);
        this.pings.push({ x: b.x, y: b.y, color: '#f2cc60', life: 0.6 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🎖 ${ok.length} ${ok.length === 1 ? 'UNIT' : 'UNITS'} ${queue ? 'QUEUED FOR' : 'HEADING TO'} THE TRAINING CENTER${why.length ? ` — ${why.length} REFUSED (${why[0]})` : ''}.`);
        return true;
    },

    applyTrainOrder(u, o) {
        const b = this.getEntityById(o.targetId);
        if (!this.isTrainingCenter(b) || this.trainingAdmitBlock(b, u)) return false;
        if (u.canFly && u.landed && !this.startTakeoff(u)) return false;   // a helicopter without fuel stays down
        u.state = 'totrain'; u.targetId = b.id; u.targetPos = null;
        return true;
    },

    // the point the trainee heads for: the middle of the building's south (gate) side; aircraft fly over the centre
    trainingDoor(b) { return { x: b.x, y: b.y + (b.size || 3) * TILE_SIZE / 2 + 12 }; },

    // from updateFriendlyMobile while state === 'totrain'
    updateTrainingRun(u, dt) {
        const b = this.getEntityById(u.targetId);
        const why = this.trainingAdmitBlock(b, u);
        if (why) {
            u.state = 'idle'; u.targetId = null; u.targetPos = null;
            if (this.elapsedTime - (this._trnMsgAt || -99) > TRAINING.msgEvery) { this._trnMsgAt = this.elapsedTime; this.showRadio(`🎖 ${u.name.toUpperCase()} CANNOT TRAIN: ${why}.`); }
            this.advanceOrderQueue && this.advanceOrderQueue(u);
            return;
        }
        if (u.canFly) {
            if (u.landed) { this.startTakeoff(u); return; }
            if (u.flightTransition > 0) return;
            if (Math.hypot(b.x - u.x, b.y - u.y) > 26) { this.moveEntityToward(u, b.x, b.y, dt); return; }
        } else {
            const half = (b.size || 3) * TILE_SIZE / 2, door = this.trainingDoor(b);
            const atDoor = Math.hypot(door.x - u.x, door.y - u.y) <= TRAINING.reach + (u.radius || 8);
            const dx = Math.max(0, Math.abs(u.x - b.x) - half), dy = Math.max(0, Math.abs(u.y - b.y) - half);
            const touching = Math.hypot(dx, dy) <= TRAINING.reach * 0.5 + (u.radius || 8);
            if (!atDoor && !touching) { this.moveEntityToward(u, door.x, door.y, dt); return; }
        }
        this.trainingAdmit(b, u);
    },

    trainingAdmit(b, u) {
        if (!Array.isArray(b.passengers)) b.passengers = [];
        if (u.passengers && u.passengers.length && u.canFly) {   // aircraft drop their passengers at the door first
            const taken = [];
            u.passengers.forEach((p, i) => { const s = this.findEjectSpot(b, taken, i); taken.push(s); p.x = s.x; p.y = s.y; p.state = 'idle'; p.targetId = null; p.targetPos = null; p.orders = []; p._removed = false; this.entities.push(p); });
            u.passengers = [];
        }
        u.state = 'idle'; u.targetId = null; u.targetPos = null; u.orders = [];
        u.vx = 0; u.vy = 0; u._fs = 0; u.kbx = 0; u.kby = 0; if (u.nav) u.nav.path = null;
        u.holdPosition = false; u.strictTargetId = null;
        if (u.canFly) {
            u.landed = false; u.flightTransition = 0; u.burstLeft = 0; u.orbit = null; u.run = null;
            if (this.isBomber && this.isBomber(u)) { u.volley = null; u.bombRun = null; }
        }
        if (u.panic) delete u.panic;
        this.removeEntityQuiet(u);
        u._removed = true;
        this.selectedIds.delete(u.id);
        b.passengers.push(u);
        sfx.playRadioAck('confirm');
        if (this.elapsedTime - (this._trnInAt || -99) > 1.5) { this._trnInAt = this.elapsedTime; this.showRadio(`🎖 ${u.name.toUpperCase()} REPORTED TO THE TRAINING CENTER — TRAINING TO ${VET_LEVELS[this.trainGoal(b) - 1].name.toUpperCase()}.`); }
        this.recalcPopulation();
        this.updateSelectionUI();
        this.updateCommandGrid();
    },

    // per frame from updateBuilding: every trainee advances on his own
    updateTrainingCenter(b, dt) {
        const list = b.passengers;
        if (!list || !list.length) { b._trnWhy = ''; return; }
        const goal = this.trainGoal(b), instant = this.cheatOn('instantProduction');
        const out = [];
        let why = '', promoted = 0;
        for (const u of list) {
            const v = this.vetOf(u);
            if (v.lv >= goal) { if (u.trn) { this.refundAt(b, u.trn.s, u.trn.f); delete u.trn; } if (b.trnAuto !== false) out.push(u); continue; }
            if (b.trnPaused) continue;
            let T = u.trn;
            if (!T || T.lv !== v.lv) {
                const c = this.trainingCost(u, v.lv, b);
                const blk = this.payBlockAt(b, c.s, c.f);
                if (blk || !this.spendAt(b, c.s, c.f)) { why = blk || 'funds'; continue; }
                T = u.trn = { lv: v.lv, t: 0, need: c.t, s: c.s, f: c.f };
            }
            T.t = instant ? T.need : T.t + dt;
            if (T.t >= T.need) { delete u.trn; this.trainingPromote(u, v.lv + 1); promoted++; }
        }
        b._trnWhy = why;
        if (promoted && this.elapsedTime - (this._trnUpAt || -99) > TRAINING.msgEvery) {
            this._trnUpAt = this.elapsedTime;
            sfx.playRadioAck('select');
            this.showRadio(`🎖 TRAINING CENTER: ${promoted} PROMOTION${promoted > 1 ? 'S' : ''} — ${list.length} IN TRAINING.`);
        }
        if (out.length) this.releaseTrainees(b, out, 'done');
        if (why && this.elapsedTime - (b._trnWarnAt || -99) > 30) {
            b._trnWarnAt = this.elapsedTime;
            this.showRadio(`🎖 TRAINING CENTER WAITING — ${why === 'nostorage' ? 'NO STORAGE CONNECTION (BUILD A STORAGE DEPOT NEARBY)' : 'NOT ENOUGH SCRAP / OIL IN ITS STORAGE NETWORK'}.`);
        }
    },

    // a finished rank: XP set to the new rank's threshold, the ordinary promotion path (HP, statistics) does the rest
    trainingPromote(u, lv) {
        const v = this.vetOf(u);
        const need = VET_LEVELS[Math.min(lv, TRAINING.maxLv) - 1].xp;
        if (v.xp >= need) return;
        const msgAt = this._vetMsgAt;
        this._vetMsgAt = this.elapsedTime;   // the Training Center reports its own promotions
        this.vetAddXp(u, need - v.xp);
        this._vetMsgAt = msgAt;
        if (v.lv > TRAINING.maxLv) { v.lv = TRAINING.maxLv; v.xp = Math.min(v.xp, VET_LEVELS[TRAINING.maxLv].xp - 1); this.vetSyncHp(u, true); }   // never past Elite
    },

    // let trainees out (RELEASE ALL / finished / the building is lost). A rank in progress is refunded.
    releaseTrainees(b, list, reason) {
        if (!b.passengers || !list.length) return 0;
        const taken = [];
        let n = 0;
        for (const u of list.slice()) {
            const k = b.passengers.indexOf(u);
            if (k < 0) continue;
            b.passengers.splice(k, 1);
            if (u.trn) { if (reason !== 'lost') this.refundAt(b, u.trn.s, u.trn.f); delete u.trn; }
            u.state = 'idle'; u.targetId = null; u.targetPos = null; u.orders = []; u.holdPosition = false;
            u._removed = false;
            if (u.canFly) {
                u.x = b.x; u.y = b.y;
                u.isAir = true; u.landed = false; u.orbit = null; u.run = null; u.bank = 0;
                if (HELI_TYPES.has(u.type)) { u.altitude = 0; u.flightTransition = 1.2; u.flightDir = 1; }
                else { u.altitude = 1; u.flightTransition = 0; u.state = 'move'; u.targetPos = { x: b.x + 140, y: b.y - 110 }; }
                if (this.isBomber && this.isBomber(u)) { u.altM = BOMBER_ALT.min; u.altTgt = BOMBER_ALT.start; u.volley = null; u.bombRun = null; }
            } else {
                const s = this.findEjectSpot(b, taken, n);
                taken.push(s);
                u.x = s.x; u.y = s.y;
                if (u.category === 'vehicle' && reason === 'lost') u.hp = Math.max(1, Math.round(u.hp * 0.6));
            }
            this.entities.push(u);
            n++;
        }
        if (n) {
            this.recalcPopulation();
            this.updateSelectionUI();
            this.updateCommandGrid();
            if (reason === 'lost') { sfx.playRadioAck('alert'); this.showRadio(`🚨 TRAINING CENTER LOST — ${n} TRAINEE${n > 1 ? 'S' : ''} EVACUATED.`); }
            else if (reason === 'done') this.showRadio(`🎖 ${n} TRAINEE${n > 1 ? 'S' : ''} FINISHED TRAINING (${VET_LEVELS[this.trainGoal(b) - 1].name.toUpperCase()}) AND REPORTED FOR DUTY.`);
            else this.showRadio(`🎖 ${n} TRAINEE${n > 1 ? 'S' : ''} RELEASED FROM THE TRAINING CENTER.`);
        }
        return n;
    },

    // destroyed / dismantled: everybody out first (combat.js killEntity, construction-economy.js finishDismantle)
    onTrainingCenterLost(b) {
        if (b.passengers && b.passengers.length) this.releaseTrainees(b, b.passengers.slice(), 'lost');
    },

    // ------------------------------------------------------------------ interface -------------------------------
    trainingCommandSlots(blds, place) {
        const B = blds.filter(b => this.isTrainingCenter(b));
        if (!B.length) return;
        const b = B[0], goal = this.trainGoal(b), L = VET_LEVELS[goal - 1];
        const inside = B.reduce((n, x) => n + (x.passengers || []).length, 0);
        const prog = this.trainProgram(b);
        const priceList = (P) => [1, 2, 3, 4, 5].map(lv => { const c = this.trainingCostFor('unit', lv, { trnProg: P.key }); return `${VET_LEVELS[lv].name} ${c.s}S/${c.f}O/${this.fmtTrainTime(c.t)}`; }).join(' · ');
        place(4, {
            icon: prog.icon, cat: 'train', label: prog.name, hotkey: 'K',
            title: `Training Program: ${prog.name}`,
            cost: `Troops, per rank: ${priceList(prog)} · click: ${TRAINING.programs[TRAINING.programOrder[(TRAINING.programOrder.indexOf(prog.key) + 1) % TRAINING.programOrder.length]].name}`,
            desc: `How hard the trainees are drilled — ${TRAINING.programOrder.map(k => `${TRAINING.programs[k].name}: ${TRAINING.programs[k].desc}`).join('; ')}. Every rank is paid when it starts, from the storage network; higher ranks cost much more and take much longer (vehicles and aircraft more than troops). A rank already in progress keeps the price and time it started with.`,
            action: () => {
                const i = TRAINING.programOrder.indexOf(prog.key), nk = TRAINING.programOrder[(i + 1) % TRAINING.programOrder.length];
                B.forEach(x => { x.trnProg = nk; });
                sfx.playRadioAck('select');
                this.showRadio(`🎖 TRAINING PROGRAM: ${TRAINING.programs[nk].name} — ${TRAINING.programs[nk].desc.toUpperCase()}.`);
                this.updateCommandGrid(); this.updateSelectionUI();
            }
        });
        place(0, {
            icon: 'trn_rank', cat: 'train', label: `TARGET ${L.name.toUpperCase()}`, hotkey: 'G',
            title: 'Target Rank',
            cost: `Trainees train up to rank ${goal}/7 (${L.name}) · click to change (${VET_LEVELS[1].name} … ${VET_LEVELS[TRAINING.maxLv - 1].name})`,
            desc: `Every trainee inside trains one rank at a time until he reaches this rank. Training stops at ${VET_LEVELS[TRAINING.maxLv - 1].name} — the last rank, ${VET_LEVELS[6].name}, can only be earned in battle.`,
            action: () => { const g = goal >= TRAINING.maxLv ? 2 : goal + 1; B.forEach(x => { x.trnGoal = g; }); sfx.playRadioAck('select'); this.updateCommandGrid(); this.updateSelectionUI(); }
        });
        const paused = B.every(x => x.trnPaused);
        place(1, {
            icon: paused ? 'trn_resume' : 'trn_pause', cat: 'control', label: paused ? 'RESUME' : 'PAUSE', hotkey: 'P',
            title: paused ? 'Resume Training' : 'Pause Training',
            cost: paused ? 'Training is paused — nothing is spent' : 'Stops starting new ranks (a rank in progress waits)',
            desc: 'Pauses all training in the selected Training Center(s): no new rank is paid for and ranks in progress wait. The trainees stay inside.',
            active: paused,
            action: () => { B.forEach(x => { x.trnPaused = !paused; }); this.updateCommandGrid(); this.updateSelectionUI(); }
        });
        const auto = B.every(x => x.trnAuto !== false);
        place(2, {
            icon: auto ? 'trn_auto_on' : 'trn_auto_off', cat: 'control', label: auto ? 'AUTO RELEASE' : 'KEEP INSIDE', hotkey: 'L',
            title: 'Auto Release',
            cost: auto ? 'ON — trainees step out when they reach the target rank' : 'OFF — trained units wait inside until RELEASE ALL',
            desc: 'With AUTO RELEASE on, a trainee who reaches the target rank leaves the Training Center by himself (aircraft take off). Off: everybody stays inside until you release them.',
            active: auto,
            action: () => { B.forEach(x => { x.trnAuto = !auto; }); this.updateCommandGrid(); this.updateSelectionUI(); }
        });
        place(3, {
            icon: 'trn_release', cat: 'control', label: 'RELEASE ALL', hotkey: 'U',
            title: 'Release All Trainees',
            cost: inside ? `${inside} inside · a rank in progress is refunded` : 'Nobody inside',
            desc: 'Every soldier, vehicle and aircraft inside leaves the Training Center at once (aircraft take off). A rank that was still in progress is refunded to the storage network.',
            disabled: inside === 0,
            action: () => { B.forEach(x => this.releaseTrainees(x, (x.passengers || []).slice(), 'manual')); }
        });
    },
    trainingGridSig(b) {
        if (!b || b.type !== 'trainingcenter') return '';
        return 'T' + this.trainGoal(b) + (b.trnPaused ? 'p' : '') + (b.trnAuto === false ? 'k' : '') + (b.passengers || []).length + this.trainProgram(b).key;
    },

    trainingStatusParts(ent) {
        if (!ent || ent.type !== 'trainingcenter' || ent.category !== 'building' || ent.underConstruction) return [];
        const list = ent.passengers || [], goal = this.trainGoal(ent), L = VET_LEVELS[goal - 1];
        const parts = [
            `<span style="color:#f2cc60">🎖 TROOPS ${this.trainCount(ent, 'unit')}/${TRAINING.cap.unit} · VEHICLES ${this.trainCount(ent, 'veh')}/${TRAINING.cap.veh} · AIRCRAFT ${this.trainCount(ent, 'air')}/${TRAINING.cap.air}</span>`,
            `<span class="cmp" style="color:${L.col}">→ ${L.name.toUpperCase()}${ent.trnPaused ? ' · PAUSED' : ''}</span>`,
            `<span class="xd" style="color:${L.col}">TARGET RANK ${goal}/7 ${L.name.toUpperCase()}${ent.trnPaused ? ' · PAUSED' : ''} · AUTO RELEASE ${ent.trnAuto === false ? 'OFF' : 'ON'} · ${VET_LEVELS[6].name.toUpperCase()} ONLY IN BATTLE</span>`
        ];
        // V15 balance: the program and what a whole course costs
        const prog = this.trainProgram(ent), crs = this.trainingCourse('unit', 1, goal, ent);
        parts.push(`<span class="cmp" style="color:#d2a8ff">📋 ${prog.name}</span>`);
        parts.push(`<span class="xd" style="color:#d2a8ff">📋 PROGRAM ${prog.name} — ${prog.desc.toUpperCase()} · A RECRUIT TO ${L.name.toUpperCase()}: ${crs.s} SCRAP, ${crs.f} OIL, ${this.fmtTrainTime(crs.t)}</span>`);
        if (ent._trnWhy) parts.push(`<span style="color:#ff7b72">⚠ WAITING — ${ent._trnWhy === 'nostorage' ? 'NO STORAGE CONNECTION' : 'NOT ENOUGH SCRAP / OIL'}</span>`);
        if (!list.length) { parts.push('<span class="xd" style="color:#8b949e">EMPTY — RIGHT-CLICK THE TRAINING CENTER WITH SOLDIERS, ARMED VEHICLES OR ARMED AIRCRAFT SELECTED TO SEND THEM IN.</span>'); return parts; }
        const rows = list.slice(0, 14).map(u => {
            const v = this.vetOf(u), lvL = VET_LEVELS[v.lv - 1];
            const st = v.lv >= goal ? 'DONE' : (u.trn ? `${Math.floor(Math.min(1, u.trn.t / u.trn.need) * 100)}% → ${VET_LEVELS[v.lv].name.toUpperCase()} (${this.fmtTrainTime(Math.max(0, u.trn.need - u.trn.t))} LEFT)` : (ent.trnPaused ? 'PAUSED' : `WAITING — NEXT RANK ${this.trainingCost(u, v.lv, ent).s} SCRAP`));
            return `${this.vetBadgeHTML(v.lv, 'vet-mini')}${(u.name || u.type).toUpperCase()} · ${lvL.name.toUpperCase()} · ${st}`;
        });
        parts.push(`<span class="xd" style="color:#c9d1d9">${rows.join('<br>')}${list.length > 14 ? `<br>… +${list.length - 14} MORE` : ''}</span>`);
        const busy = list.filter(u => u.trn).length;
        parts.push(`<span class="cmp" style="color:#c9d1d9">${list.length} INSIDE · ${busy} TRAINING</span>`);
        return parts;
    }
});
