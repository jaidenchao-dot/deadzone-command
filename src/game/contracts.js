'use strict';
// Government contracts (owner checklist "Revamp Player Objectives"; still V15, code tagged `// Contracts`)
// ---------------------------------------------------------------------------------------------------------------
// "The overall goal is to give the player an objective and incentive to go outside of their defenses and venture beyond
// the walls." — NORMAL quests: government missions / contracts (story quests come in a later update).
// • Every 5–10 minutes of game time the government offers THREE contracts (CONTRACTS.gap). Each can be ACCEPTED or
//   REJECTED on the CONTRACTS screen (Control Panel → CONTRACTS, or the CONTRACTS button in the left column). Unanswered
//   offers expire when the next three arrive. At most CONTRACTS.maxActive run at once; an active contract can be
//   ABANDONED (no penalty but no pay).
// • The first batch is introduced by the Secretary of Continuity (dialogue `contracts_intro`, dialogue.js format).
// • A contract has a RISK (LOW / MODERATE / HIGH / EXTREME — higher tiers unlock with game time, sites lie further from
//   the base, more enemies) and a REWARD rolled when it is offered: Scrap & Oil always (scaled by risk and type), now and
//   then special TROOPS (ranked soldiers / an Abrams) and, rarest of all, a SPECIAL ITEM (into HQ storage).
// • Types = one CONTRACT_TYPES line + methods `ctPlan_<type>(c)` (offer: site & numbers, false = cannot be offered now),
//   `ctStart_<type>(c)` (accept: spawns what the job needs, false = withdrawn), `ctTick_<type>(c)` (0.5 s: returns
//   'done' / 'failed' / undefined and sets c.status), optional `ctTimeout_<type>(c)` (deadline) and `ctEnd_<type>(c, how)`
//   (clean-up). The owner's six (rescue — the most common, five variants spawned ON ACCEPT with an estimated time they
//   will last; escort convoy; retrieve a government item; assassinate a mercenary boss; eliminate a horde; defend a relay
//   tower) plus four more (reconnaissance, burn a nest, recover an airdrop, extract a scientist).
// • Survivors no longer exist at the start of a game (survivors-mercs.js / survivor-encounters.js): rescue contracts
//   bring them; roaming groups start wandering in later.
// State: `this.contracts = { v, seq, nextAt, offers, active, history, counts, introDone }` is SAVED (plain data, entity
// ids); contract entities carry `contractId`. Transients start with `_ctr` (skipped by the save) + `contractsOpen`.

const CONTRACTS = {
    firstAt: 150,                    // game seconds before the first offers
    gap: [300, 600],                 // then every 5–10 minutes
    offers: 3, maxActive: 3, histMax: 30, tick: 0.5,
    riskNames: ['LOW', 'MODERATE', 'HIGH', 'EXTREME'],
    riskColor: ['#7ee787', '#f2cc60', '#ffa657', '#ff7b72'],
    riskAt: [0, 480, 1080, 1800],    // game seconds when each risk tier can be offered (8 / 18 / 30 min)
    riskMult: [1, 1.75, 2.7, 4.0],   // reward multiplier
    dist: [[900, 1800], [1400, 2600], [2000, 3400], [2600, 4300]],   // site distance from the HQ (px)
    scrap: 300, oil: 100,            // base reward at LOW risk before the type multiplier
    troopChance: [0.06, 0.12, 0.17, 0.22],
    itemChance: [0.02, 0.04, 0.07, 0.10],
    specialCut: 0.7,                 // Scrap / Oil of a contract that also pays troops / an item
    contactR: 140,                   // a unit this close makes contact with stranded people / a scientist
    escortR: 420,                    // a convoy drives only while one of the player's units is this close
    homeR: 520                       // "back at the Command Center"
};
const CONTRACT_TYPES = {
    rescue:   { name: 'RESCUE SURVIVORS',  icon: 'ct_rescue',   weight: 30, minRisk: 0, mult: 1.0 },
    horde:    { name: 'ELIMINATE HORDE',   icon: 'ct_horde',    weight: 11, minRisk: 0, mult: 1.1 },
    retrieve: { name: 'RETRIEVE CARGO',    icon: 'ct_retrieve', weight: 11, minRisk: 0, mult: 1.0 },
    airdrop:  { name: 'RECOVER AIRDROP',   icon: 'ct_supply',   weight: 9,  minRisk: 0, mult: 0.9 },
    recon:    { name: 'RECONNAISSANCE',    icon: 'ct_recon',    weight: 8,  minRisk: 0, maxRisk: 2, mult: 0.75 },
    escort:   { name: 'ESCORT CONVOY',     icon: 'ct_escort',   weight: 9,  minRisk: 1, mult: 1.3 },
    defend:   { name: 'DEFEND RELAY',      icon: 'ct_defend',   weight: 9,  minRisk: 1, mult: 1.25 },
    assassin: { name: 'ASSASSINATION',     icon: 'ct_assassin', weight: 8,  minRisk: 1, mult: 1.4 },
    vip:      { name: 'EXTRACT SCIENTIST', icon: 'ct_rescue',   weight: 8,  minRisk: 1, mult: 1.3 },
    hive:     { name: 'BURN THE NEST',     icon: 'ct_hive',     weight: 5,  minRisk: 2, mult: 1.8 }
};
const CONTRACT_TYPE_ORDER = Object.keys(CONTRACT_TYPES);
// special troops paid by a contract (spawned beside the HQ, ranked — VET_LEVELS)
const CONTRACT_TROOPS = {
    vet_rifles: { name: 'Veteran Rifle Squad',   units: [['rifleman', 4]], rank: 4, minRisk: 0 },
    heavies:    { name: 'Heavy Weapons Team',    units: [['heavy', 2], ['medic', 1]], rank: 4, minRisk: 1 },
    snipers:    { name: 'Elite Sniper Team',     units: [['sniper', 2]], rank: 6, minRisk: 1 },
    commander:  { name: 'Elite Field Commander', units: [['commander', 1]], rank: 6, minRisk: 2 },
    abrams:     { name: 'M1 Abrams (Veteran Crew)', veh: 'abrams', rank: 4, minRisk: 3 }
};
// special items paid by a contract (into HQ Special Items Storage) — the rarest reward
const CONTRACT_ITEMS = [
    { type: 'radio', minRisk: 0 }, { type: 'radprotect', minRisk: 1 }, { type: 'airstrike', minRisk: 2 }, { type: 'havoc_core', minRisk: 3 }
];
const CONTRACT_OPNAMES = ['LANTERN', 'IRON GATE', 'PALE HORSE', 'NORTHWIND', 'GLASS KEY', 'BLUE HERON', 'COLD HARBOR', 'TIN SOLDIER',
    'SILENT BELL', 'RED LEDGER', 'LONG NIGHT', 'GRAY FOX', 'STONEWALL', 'HALF MOON', 'BRASS TACK', 'WHITE ROOK', 'DRY CREEK',
    'HIGH TIDE', 'LAST LIGHT', 'OPEN DOOR', 'FAR SHORE', 'STEEL RAIN', 'QUIET HOUR', 'BLACK ANCHOR', 'GOLDEN MILE', 'SPARROW'];
const CONTRACT_BOSSES = ['"Rook" Varga', '"Viper" Sloane', '"Jackal" Moreno', '"Ironjaw" Kessler', '"Mad Dog" Pruitt', '"Ash" Delacroix',
    '"Brick" Hollis', '"Ghost" Marek', '"Cutter" Raines', '"Kingpin" Doyle', '"Slate" Okafor', '"Butcher" Vance'];
const CONTRACT_DOCTORS = ['Dr. Ada Wren', 'Dr. Malik Osei', 'Dr. Hana Sato', 'Dr. Leon Park', 'Dr. Irene Vasquez', 'Dr. Tomas Reid',
    'Dr. Priya Nair', 'Dr. Elias Brandt'];

// government cargo for RETRIEVE contracts (soldiers carry it; STORE it at the HQ = handed over)
const GOV_ITEM_TYPES = ['gov_drive', 'gov_case', 'gov_recorder'];
SPECIAL_ITEM_DEFS.gov_drive = {
    name: 'Encrypted Hard Drive', category: 'Government Cargo', icon: '💾', size: 1, equippable: false, gov: true,
    desc: 'Ruggedised drive full of encrypted federal records, lost with a courier. A government contract wants it back: carry it to your Command Center and STORE it there to hand it over. Soldiers carry it (1 size point).',
    compatible(game, ent) { return !!ent && ent.faction === 'player' && ent.category === 'unit' && !ent.isAir; },
    incompatibleReason() { return 'ONLY INFANTRY CAN CARRY GOVERNMENT CARGO'; },
    status() { return 'CONTRACT CARGO — STORE AT HQ TO HAND OVER'; }
};
SPECIAL_ITEM_DEFS.gov_case = Object.assign({}, SPECIAL_ITEM_DEFS.gov_drive, {
    name: 'Sealed Sample Case', icon: '🧪',
    desc: 'A locked, refrigerated case of tissue samples from a CDC field team that never made it out. A government contract wants it: carry it to your Command Center and STORE it there to hand it over. Soldiers carry it (1 size point).'
});
SPECIAL_ITEM_DEFS.gov_recorder = Object.assign({}, SPECIAL_ITEM_DEFS.gov_drive, {
    name: 'Flight Data Recorder', icon: '📦',
    desc: 'The "black box" of a downed evacuation flight — the government wants to know what brought it down. Carry it to your Command Center and STORE it there to hand it over. Soldiers carry it (1 size point).'
});

function ctMmss(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

defineGameMethods({
    // ================================================================== state ===================================
    resetContracts() {
        this.contracts = { v: 1, seq: 0, nextAt: CONTRACTS.firstAt, offers: [], active: [], history: [], counts: { done: 0, failed: 0, rejected: 0, expired: 0, abandoned: 0 }, introDone: false };
        this._ctrT = 0; this._ctrSig = null; this._ctrTrkSig = null; this._ctrBtnSig = null;
        this.ensureContractSprites();
        this.closeContracts(true);
        this.refreshContractTracker(true);
    },
    // older saves (no contracts) start the director now; a broken record is repaired
    contractsAfterLoad(missing) {
        const S = this.contracts;
        if (missing || !S || typeof S !== 'object') {
            this.resetContracts();
            this.contracts.nextAt = (this.elapsedTime || 0) + CONTRACTS.firstAt;
            return;
        }
        for (const k of ['offers', 'active', 'history']) if (!Array.isArray(S[k])) S[k] = [];
        if (!S.counts || typeof S.counts !== 'object') S.counts = { done: 0, failed: 0, rejected: 0, expired: 0, abandoned: 0 };
        if (typeof S.nextAt !== 'number') S.nextAt = (this.elapsedTime || 0) + CONTRACTS.firstAt;
        if (typeof S.seq !== 'number') S.seq = 0;
        S.active = S.active.filter(c => c && CONTRACT_TYPES[c.type]);
        S.offers = S.offers.filter(c => c && CONTRACT_TYPES[c.type]);
        this._ctrT = 0; this._ctrSig = null; this._ctrTrkSig = null; this._ctrBtnSig = null;
        this.ensureContractSprites();
        this.refreshContractTracker(true);
    },
    ctState() { if (!this.contracts || typeof this.contracts !== 'object') this.resetContracts(); return this.contracts; },
    contractById(id) { const S = this.contracts; return S ? (S.active.find(c => c.id === id) || null) : null; },
    contractOffer(id) { const S = this.contracts; return S ? (S.offers.find(c => c.id === id) || null) : null; },
    // the music turns tense while a relay is under siege or a convoy is being hit (soundtrack.js)
    contractsTense() {
        const S = this.contracts;
        if (!S || !S.active.length) return false;
        const now = this.elapsedTime;
        return S.active.some(c => (c.type === 'defend' && c.data.phase === 'hold') || (c.data.hotUntil || 0) > now);
    },

    // ================================================================== director ================================
    updateContracts(dt) {
        const S = this.ctState();
        this._ctrT = (this._ctrT || 0) - dt;
        if (this._ctrT > 0) return;
        this._ctrT = CONTRACTS.tick;
        if (this.elapsedTime >= S.nextAt && this.evBase()) this.newContractBatch();
        for (const c of S.active.slice()) this.tickContract(c);
        this.refreshContractTracker();
    },
    // three new offers (the old unanswered ones expire); the Secretary introduces the very first batch
    newContractBatch(forced = false) {
        const S = this.ctState();
        for (const o of S.offers) { S.counts.expired++; }
        S.offers = [];
        const used = new Set();
        for (let k = 0; k < CONTRACTS.offers; k++) {
            const o = this.ctMakeOffer(used, S.seq === 0 && k === 0);
            if (o) { S.offers.push(o); used.add(o.type); }
        }
        S.nextAt = this.elapsedTime + CONTRACTS.gap[0] + Math.random() * (CONTRACTS.gap[1] - CONTRACTS.gap[0]);
        this._ctrSig = null; this._ctrBtnSig = null;
        if (!S.offers.length) return 0;
        if (!S.introDone) { S.introDone = true; this.playDialogue('contracts_intro'); }
        sfx.playRadioAck('confirm');
        this.showRadio(`📜 ${S.offers.length} NEW GOVERNMENT CONTRACT${S.offers.length > 1 ? 'S' : ''} ON THE WIRE — OPEN CONTRACTS (CONTROL PANEL) TO ACCEPT OR REJECT.`);
        this.notify({ topic: 'quest', key: 'contract_offers', word: 'CONTRACTS', title: `${S.offers.length} new government contracts`,
            text: S.offers.map(o => `• [${CONTRACTS.riskNames[o.risk]}] ${o.title}`).join('\n'),
            sub: 'Accept or reject each on the CONTRACTS screen. Unanswered offers expire when the next ones arrive.', action: 'contracts' });
        this.refreshContractTracker(true);
        if (this.contractsOpen) this.refreshContracts(true);
        return S.offers.length;
    },
    ctUnlockedRisk() { let u = 0; for (let r = 0; r < CONTRACTS.riskAt.length; r++) if (this.elapsedTime >= CONTRACTS.riskAt[r]) u = r + 1; return Math.max(1, u); },
    // one offer: a risk among the unlocked tiers, a type weighted among the eligible ones, then the type's own planning
    ctMakeOffer(used, firstRescue = false) {
        const S = this.ctState();
        const u = this.ctUnlockedRisk();
        for (let attempt = 0; attempt < 8; attempt++) {
            const risk = firstRescue ? 0 : Math.floor(Math.random() * u);
            let type = firstRescue && attempt < 3 ? 'rescue' : null;
            if (!type) {
                const pool = CONTRACT_TYPE_ORDER.filter(t => { const T = CONTRACT_TYPES[t]; return !used.has(t) && risk >= T.minRisk && (T.maxRisk === undefined || risk <= T.maxRisk); });
                let tot = 0;
                for (const t of pool) tot += CONTRACT_TYPES[t].weight;
                let roll = Math.random() * tot;
                for (const t of pool) { roll -= CONTRACT_TYPES[t].weight; if (roll <= 0) { type = t; break; } }
                if (!type) type = pool[pool.length - 1];
            }
            if (!type) continue;
            const c = { id: ++S.seq, type, risk, state: 'offer', offeredAt: this.elapsedTime, op: CONTRACT_OPNAMES[Math.floor(Math.random() * CONTRACT_OPNAMES.length)],
                title: '', brief: '', site: null, limit: 0, deadline: null, status: '', data: {}, reward: null };
            if (!this[`ctPlan_${type}`](c)) { S.seq--; continue; }
            c.dist = Math.round(Math.hypot(c.site.x - this.evBase().x, c.site.y - this.evBase().y));
            c.reward = this.ctRollReward(c);
            return c;
        }
        return null;
    },
    ctRollReward(c) {
        const T = CONTRACT_TYPES[c.type], m = T.mult * CONTRACTS.riskMult[c.risk];
        const rnd10 = (v) => Math.max(10, Math.round(v / 10) * 10);
        const r = { scrap: rnd10(CONTRACTS.scrap * m * (0.85 + Math.random() * 0.35)), oil: rnd10(CONTRACTS.oil * m * (0.85 + Math.random() * 0.35)), troops: null, item: null };
        const roll = Math.random();
        if (roll < CONTRACTS.itemChance[c.risk]) {
            const pool = CONTRACT_ITEMS.filter(i => c.risk >= i.minRisk && SPECIAL_ITEM_DEFS[i.type]);
            if (pool.length) r.item = pool[Math.floor(Math.random() * pool.length)].type;
        } else if (roll < CONTRACTS.itemChance[c.risk] + CONTRACTS.troopChance[c.risk]) {
            const pool = Object.keys(CONTRACT_TROOPS).filter(k => c.risk >= CONTRACT_TROOPS[k].minRisk);
            if (pool.length) r.troops = pool[Math.floor(Math.random() * pool.length)];
        }
        if (r.item || r.troops) { r.scrap = rnd10(r.scrap * CONTRACTS.specialCut); r.oil = rnd10(r.oil * CONTRACTS.specialCut); }
        return r;
    },
    contractRewardText(r, factor = 1) {
        if (!r) return '';
        const parts = [`${Math.round(r.scrap * factor)} SCRAP`, `${Math.round(r.oil * factor)} OIL`];
        if (r.troops && CONTRACT_TROOPS[r.troops]) parts.push(CONTRACT_TROOPS[r.troops].name.toUpperCase());
        if (r.item && SPECIAL_ITEM_DEFS[r.item]) parts.push(SPECIAL_ITEM_DEFS[r.item].name.toUpperCase());
        return parts.join(' · ');
    },

    // ================================================================== player choices ==========================
    acceptContract(id) {
        const S = this.ctState();
        const c = this.contractOffer(id);
        if (!c) return false;
        if (S.active.length >= CONTRACTS.maxActive) { sfx.playRadioAck('alert'); this.showRadio(`❌ ACTIVE CONTRACTS FULL (${CONTRACTS.maxActive}) — FINISH OR ABANDON ONE FIRST.`); return false; }
        S.offers = S.offers.filter(o => o !== c);
        c.state = 'active'; c.acceptedAt = this.elapsedTime;
        if (c.limit) c.deadline = this.elapsedTime + c.limit;
        if (!this[`ctStart_${c.type}`](c)) {
            sfx.playRadioAck('alert');
            this.showRadio(`📜 CONTRACT WITHDRAWN — THE SITUATION AT ${this.formatGrid(c.site.x, c.site.y)} HAS CHANGED.`);
            this._ctrSig = null; this.refreshContracts(true);
            return false;
        }
        S.active.push(c);
        this.ensureContractSprites();
        sfx.playRadioAck('confirm');
        this.showRadio(`📜 CONTRACT ACCEPTED: ${c.title} — ${this.formatGrid(c.site.x, c.site.y)}${c.deadline ? ` · ${ctMmss(c.limit)}` : ''}.`);
        this._ctrSig = null; this._ctrBtnSig = null;
        this.tickContract(c);
        this.refreshContractTracker(true);
        if (this.contractsOpen) this.refreshContracts(true);
        return true;
    },
    rejectContract(id) {
        const S = this.ctState();
        const c = this.contractOffer(id);
        if (!c) return false;
        S.offers = S.offers.filter(o => o !== c);
        S.counts.rejected++;
        sfx.playRadioAck('select');
        this._ctrSig = null; this._ctrBtnSig = null;
        if (this.contractsOpen) this.refreshContracts(true);
        return true;
    },
    abandonContract(id) {
        const c = this.contractById(id);
        if (!c) return false;
        this.endContract(c, 'abandoned', 'Contract abandoned.');
        return true;
    },
    askAbandonContract(id) {
        const c = this.contractById(id);
        if (!c) return;
        this.showConfirmDialog({ title: 'Abandon contract?', lines: [c.title, 'No reward will be paid. Nothing else happens.'], danger: true,
            buttons: [{ label: 'ABANDON', cls: 'danger', action: () => this.abandonContract(id) }, { label: 'KEEP IT', cancel: true }] });
    },
    locateContract(id) {
        const c = this.contractById(id) || this.contractOffer(id);
        if (!c || !this.running) return false;
        const p = this.ctMarkerPos(c);
        if (this.contractsOpen) this.closeContracts(true);
        this.panCameraToWorld(p.x, p.y);
        this.pings.push({ x: p.x, y: p.y, color: '#f2cc60', life: 1.2 });
        sfx.playRadioAck('select');
        return true;
    },

    // ================================================================== running contracts =======================
    tickContract(c) {
        if (c.state !== 'active') return;
        let res = this[`ctTick_${c.type}`](c);
        if (!res && c.deadline && this.elapsedTime >= c.deadline) {
            const fn = this[`ctTimeout_${c.type}`];
            res = fn ? fn.call(this, c) : 'failed';
            if (res === 'failed' && !c.failWhy) c.failWhy = 'Out of time.';
        }
        if (res === 'done') this.endContract(c, 'done');
        else if (res === 'failed') this.endContract(c, 'failed', c.failWhy || 'The contract failed.');
    },
    endContract(c, how, why = '') {
        const S = this.ctState();
        if (c.state !== 'active') return;
        S.active = S.active.filter(a => a !== c);
        c.state = how; c.endedAt = this.elapsedTime;
        const end = this[`ctEnd_${c.type}`];
        if (end) end.call(this, c, how);
        let rewardTxt = '';
        if (how === 'done') {
            const f = Math.max(0.4, Math.min(1, c.data.payFactor === undefined ? 1 : c.data.payFactor));
            rewardTxt = this.payContract(c, f);
            S.counts.done++;
            this.statAdd('contracts', 1);
            sfx.playRadioAck('liberate');
            this.showRadio(`✅ CONTRACT COMPLETE: ${c.title} — ${rewardTxt}.`);
            this.notify({ topic: 'quest', key: 'contract_' + c.id, word: 'PAID', title: `Contract complete: ${c.title}`, text: `${c.endText || 'The government thanks you, Commander.'}\n\nPaid: ${rewardTxt}.`, x: c.site.x, y: c.site.y });
        } else if (how === 'failed') {
            S.counts.failed++;
            this.statAdd('contractsFailed', 1);
            sfx.playRadioAck('alert');
            this.showRadio(`❌ CONTRACT FAILED: ${c.title} — ${why.toUpperCase()}`);
            this.notify({ topic: 'quest', key: 'contract_' + c.id, word: 'FAILED', title: `Contract failed: ${c.title}`, text: why, x: c.site.x, y: c.site.y });
        } else {
            S.counts.abandoned++;
            sfx.playRadioAck('select');
            this.showRadio(`📜 CONTRACT ABANDONED: ${c.title}.`);
        }
        S.history.unshift({ id: c.id, type: c.type, risk: c.risk, title: c.title, how, why, at: Math.round(this.elapsedTime), reward: how === 'done' ? rewardTxt : '' });
        if (S.history.length > CONTRACTS.histMax) S.history.length = CONTRACTS.histMax;
        // nothing of the job stays tagged
        for (const e of this.entities) if (e.contractId === c.id) e.contractId = null;
        this._ctrSig = null; this._ctrBtnSig = null;
        this.refreshContractTracker(true);
        if (this.contractsOpen) this.refreshContracts(true);
        this.updateSelectionUI();
    },
    // the pay: Scrap / Oil into the HQ store (overflow into its spendable reserve), troops beside the HQ, items into storage
    payContract(c, f = 1) {
        const r = c.reward || { scrap: 0, oil: 0 };
        const s = Math.round(r.scrap * f), o = Math.round(r.oil * f);
        const hq = this.resHq();
        if (hq) { this.depositAt(hq, s, o, { reserve: true }); this.statCollect(s, o); }
        else this.depositIncome(c.site.x, c.site.y, s, o);
        const out = [`+${s} SCRAP`, `+${o} OIL`];
        const base = hq || this.evBase();
        if (r.troops && CONTRACT_TROOPS[r.troops] && base) {
            const P = CONTRACT_TROOPS[r.troops], taken = [];
            let i = 0;
            const spot = () => { const sp = this.findEjectSpot(base, taken, i++); taken.push(sp); return sp; };
            const rank = (u) => { if (!this.vetRanked(u)) return; const v = this.vetOf(u), L = VET_LEVELS[Math.min(VET_LEVELS.length, P.rank) - 1]; if (v.lv < L.lv) { v.lv = L.lv; v.xp = Math.max(v.xp || 0, L.xp); this.vetSyncHp(u, false); } };
            if (P.veh) { const sp = spot(); rank(this.createVehicle(P.veh, sp.x, sp.y)); }
            for (const [t, n] of P.units || []) for (let k = 0; k < n; k++) { const sp = spot(); rank(this.createUnit(t, sp.x, sp.y)); }
            this.recalcPopulation();
            out.push(P.name.toUpperCase() + ' AT THE HQ');
        }
        if (r.item && SPECIAL_ITEM_DEFS[r.item]) {
            const rec = this.createSpecialItem(r.item);
            if (rec) { rec.state = 'hq'; if (!this.hqItems) this.hqItems = []; this.hqItems.push(rec.id); this.markItemsChanged(); out.push(SPECIAL_ITEM_DEFS[r.item].name.toUpperCase() + ' IN HQ STORAGE'); }
        }
        return out.join(', ');
    },

    // ================================================================== shared helpers ==========================
    ctHomeRegion() {
        const hq = this.evBase();
        if (!hq) return 0;
        for (const [dx, dy] of [[0, 120], [120, 0], [-120, 0], [0, -120], [0, 220], [220, 0], [-220, 0], [0, -220]]) {
            const p = this.evGroundPoint(hq.x + dx, hq.y + dy, 5);
            if (p && p.reg > 0) return p.reg;
        }
        return 0;
    },
    // every site in use (offers and active contracts)
    ctSites() { const S = this.contracts; return S ? S.offers.concat(S.active).filter(c => c.site).map(c => c.site) : []; },
    // an open, reachable ground point in the risk tier's distance band from the HQ (New York only), out of sight if possible
    ctPickSite(risk, opts = {}) {
        const hq = this.evBase();
        if (!hq) return null;
        const [d0, d1] = opts.band || CONTRACTS.dist[risk];
        const home = this.ctHomeRegion(), taken = this.ctSites();
        for (let k = 0; k < 160; k++) {
            const d = d0 + Math.random() * (d1 - d0), a = Math.random() * Math.PI * 2;
            const p = this.evGroundPoint(hq.x + Math.cos(a) * d, hq.y + Math.sin(a) * d, 4);
            if (!p) continue;
            if (k < 120 && home && p.reg !== home) continue;
            if (taken.some(s => Math.hypot(s.x - p.x, s.y - p.y) < 600)) continue;
            if (k < 70 && this.isWorldPointVisible(p.x, p.y, true)) continue;
            if (this.nearPlayerBase(p.x, p.y, 600)) continue;
            if (opts.clear && !this.isSpotClearOfEntities(p.x, p.y, opts.clear)) continue;
            return { x: p.x, y: p.y, reg: p.reg };
        }
        return null;
    },
    ctLimit(c, base, perPx) { return Math.round(base + Math.hypot(c.site.x - this.evBase().x, c.site.y - this.evBase().y) / perPx); },
    // a few dormant infected around a point (the danger at a site); returns their ids
    ctSpawnPack(x, y, n, r0, r1, types = ['walker', 'walker', 'runner'], tag = null) {
        const ids = [];
        const reg = this.zombieRegions(), at = this.evGroundPoint(x, y, 3);
        for (let i = 0, k = 0; i < n && k < n * 5; k++) {
            const a = Math.random() * Math.PI * 2, d = r0 + Math.random() * (r1 - r0);
            const p = this.evGroundPoint(x + Math.cos(a) * d, y + Math.sin(a) * d, 2);
            if (!p || (at && reg && p.reg !== at.reg)) continue;
            const z = this.createZombie(this.strainType(types[Math.floor(Math.random() * types.length)]), p.x + (Math.random() - 0.5) * 10, p.y + (Math.random() - 0.5) * 10, false);
            if (tag) z.contractId = tag;
            ids.push(z.id); i++;
        }
        return ids;
    },
    // infected pouring in on a point (defend waves / an overrun)
    ctSendWave(x, y, n, r0, r1, types, tag) {
        const ids = this.ctSpawnPack(x, y, n, r0, r1, types, tag);
        for (const id of ids) { const z = this.getEntityById(id); if (z) { z.hiveGoal = { x: x + (Math.random() - 0.5) * 40, y: y + (Math.random() - 0.5) * 40 }; z.hiveGoalTime = 70; } }
        return ids;
    },
    ctAlive(id) { const e = id ? this.getEntityById(id) : null; return e && !e._removed && e.hp > 0 ? e : null; },
    // a player unit by id, also when it rides in a vehicle (returns { e, x, y })
    ctFindUnit(id) {
        const e = this.ctAlive(id);
        if (e) return { e, x: e.x, y: e.y };
        for (const v of this.entities) if (v.passengers && v.passengers.length) { const p = v.passengers.find(q => q.id === id); if (p) return { e: p, x: v.x, y: v.y }; }
        return null;
    },
    // survivors of a group: waiting (survivor faction) / joined (now the player's, on foot or aboard)
    ctGroupCounts(gid) {
        let waiting = 0, joined = 0;
        for (const e of this.entities) {
            if (e.groupId === gid && !e._removed && e.hp > 0) {
                if (e.category === 'survivor') waiting++;
                else if (e.faction === 'player') joined++;
            }
            if (e.passengers && e.passengers.length) for (const p of e.passengers) if (p.groupId === gid && p.faction === 'player') joined++;
        }
        return { waiting, joined };
    },
    ctNear(x, y, r) { return !!this.findNearestPlayerMobile(x, y, r); },
    ctGrid(c) { return this.formatGrid(c.site.x, c.site.y); },
    ctRiskWord(c) { return CONTRACTS.riskNames[c.risk]; },

    // ================================================================== RESCUE (most common) ====================
    // variants: stranded group (any risk) / sealed shelter / rooftop SOS / compound under siege / mercenary prisoners
    ctPlan_rescue(c) {
        const d = c.data;
        const pool = ['group', 'group', 'shelter', 'shelter'];
        if (c.risk >= 1) pool.push('roof', 'compound');
        if (c.risk >= 1 && this.ctPrisonCamp(c.risk)) pool.push('prisoners', 'prisoners');
        for (let k = 0; k < 6; k++) {
            const v = pool[Math.floor(Math.random() * pool.length)];
            if (v === 'prisoners') {
                const camp = this.ctPrisonCamp(c.risk);
                if (!camp) continue;
                d.variant = v; d.campId = camp.id; c.site = { x: camp.x, y: camp.y };
                c.title = `RESCUE: PRISONERS OF ${camp.name.toUpperCase()}`;
                c.limit = this.ctLimit(c, 300, 18);
                c.brief = `Mercenaries of ${camp.name} are holding civilians in pens at ${this.ctGrid(c)}. Clear the guards and reach the pens (or break them open) before the prisoners are executed.`;
                return true;
            }
            if (v === 'roof') {
                const b = this.ctRoofBuilding(c.risk);
                if (!b) continue;
                d.variant = v; d.bkey = this.structKey(b); c.site = { x: b.x, y: b.y };
                c.title = 'RESCUE: ROOFTOP SOS';
                c.limit = this.ctLimit(c, 200, 22);
                c.brief = `Survivors are stranded on the roof of ${b.label || 'a tower'} at ${this.ctGrid(c)} with the infected massing below. Send infantry up the stairwell (right-click the roof).`;
                return true;
            }
            const site = this.ctPickSite(c.risk, { clear: v === 'compound' ? 60 : 24 });
            if (!site) continue;
            if (v === 'compound' && !this.ctCompoundRoom(site)) continue;
            d.variant = v; c.site = site;
            if (v === 'group') {
                d.n = 3 + c.risk + Math.floor(Math.random() * 3);
                c.title = 'RESCUE: STRANDED CIVILIANS';
                c.limit = this.ctLimit(c, 150, 22);
                c.brief = `${d.n} civilians are pinned down near ${this.ctGrid(c)} and the infected are closing in. Reach them with any unit to bring them under your command.`;
            } else if (v === 'shelter') {
                d.n = 4 + c.risk + Math.floor(Math.random() * 3);
                c.title = 'RESCUE: SEALED SHELTER';
                c.limit = this.ctLimit(c, 170, 22);
                c.brief = `${d.n} people are barricaded in a basement shelter at ${this.ctGrid(c)}. Breach the door (right-click it with any ground unit) and get them out.`;
            } else {
                c.title = 'RESCUE: COMPOUND UNDER SIEGE';
                c.limit = this.ctLimit(c, 230, 20);
                c.brief = `An armed survivor compound at ${this.ctGrid(c)} is out of ammunition and surrounded. Reach it with any unit before the walls fall.`;
            }
            return true;
        }
        return false;
    },
    ctPrisonCamp(risk) {
        const hq = this.evBase();
        if (!hq) return null;
        const [d0, d1] = CONTRACTS.dist[risk];
        const taken = this.ctSites();
        return (this.mercCamps || []).find(m => m.alive && !m.prisonersMade && !this.inNjSector(m.x, m.y) &&
            Math.hypot(m.x - hq.x, m.y - hq.y) > d0 * 0.6 && Math.hypot(m.x - hq.x, m.y - hq.y) < d1 * 1.5 && !taken.some(s => Math.hypot(s.x - m.x, s.y - m.y) < 300)) || null;
    },
    ctRoofBuilding(risk) {
        const hq = this.evBase();
        if (!hq || !this.cityStructures) return null;
        const [d0, d1] = CONTRACTS.dist[risk];
        const taken = this.ctSites();
        const cand = this.cityStructures.filter(b => { const dd = Math.hypot(b.x - hq.x, b.y - hq.y); return !b.nj && b.w * b.h >= 4 && dd > d0 && dd < d1 && !taken.some(s => Math.hypot(s.x - b.x, s.y - b.y) < 600); });
        for (let k = 0; k < 30 && cand.length; k++) {
            const b = cand.splice(Math.floor(Math.random() * cand.length), 1)[0];
            if (this.roofCampSiteOk(b)) return b;
        }
        return null;
    },
    ctCompoundRoom(site) {
        const c0 = Math.floor(site.x / TILE_SIZE), r0 = Math.floor(site.y / TILE_SIZE);
        let open = 0;
        for (let r = -3; r <= 3; r++) for (let c = -3; c <= 3; c++) if (this.isTileOpen(c0 + c, r0 + r)) open++;
        return open >= 40;
    },
    ctStart_rescue(c) {
        const d = c.data, T = TILE_SIZE, gid = 'ctr_' + c.id;
        const zt = c.risk >= 2 ? ['walker', 'runner', 'runner', 'brute'] : ['walker', 'walker', 'runner'];
        if (d.variant === 'prisoners') {
            const camp = (this.mercCamps || []).find(m => m.id === d.campId);
            if (!camp || !camp.alive || camp.prisonersMade) return false;
            d.total = this.addMercPrisoners(camp);
            if (!d.total) return false;
            d.groupId = 'pris_' + camp.id;
        } else if (d.variant === 'roof') {
            const b = this.cityStructures.find(s => this.structKey(s) === d.bkey);
            if (!b || !this.roofCampSiteOk(b)) return false;
            const camp = this.createRoofCamp(b);
            d.groupId = camp.groupId; d.roofCampId = camp.id;
            d.total = this.ctGroupCounts(camp.groupId).waiting;
            this.ctSpawnPack(b.x, b.y, 6 + 4 * c.risk, (Math.max(b.w, b.h) * T) / 2 + 40, (Math.max(b.w, b.h) * T) / 2 + 220, zt);
        } else if (d.variant === 'compound') {
            const sp = { c: Math.floor(c.site.x / T), r: Math.floor(c.site.y / T), name: `${c.op.charAt(0) + c.op.slice(1).toLowerCase()} Compound`, militia: 2 + c.risk, extras: ['medic', 'civilian', 'civilian'] };
            const op = this.createOutpostAt(sp);
            op.discovered = true;
            d.groupId = op.groupId; d.outpostId = op.id;
            d.total = this.ctGroupCounts(op.groupId).waiting;
            for (const e of this.entities) if (e.groupId === op.groupId && e.category === 'survivor' && e.armed) e.damage = Math.round(e.damage * 0.6);   // low on ammunition
            this.ctSpawnPack(c.site.x, c.site.y, 10 + 5 * c.risk, 200, 360, zt);
        } else if (d.variant === 'shelter') {
            const sh = { id: this.nextEntityId++, category: 'shelter', faction: 'neutral', type: 'shelter', name: 'Locked Survivor Shelter', label: 'Government-listed shelter',
                x: c.site.x, y: c.site.y, radius: 16, occupants: [], opened: false, unlockProgress: 0, unlockTime: 2.5, groupId: null, contractId: c.id };
            for (let k = 0; k < d.n; k++) { const r = Math.random(); sh.occupants.push(r < 0.14 ? 'medic' : (r < 0.26 ? 'mechanic' : 'civilian')); }
            sh.groupId = 'shelter_' + sh.id;
            this.entities.push(sh);
            d.groupId = sh.groupId; d.shelterId = sh.id; d.total = d.n;
            this.ctSpawnPack(c.site.x, c.site.y, 5 + 4 * c.risk, 160, 320, zt);
        } else {
            d.variant = 'group';
            for (let k = 0; k < d.n; k++) {
                const a = k * 2.4, rad = k ? 14 + 5 * Math.floor(k / 5) : 0;
                let x = c.site.x + Math.cos(a) * rad, y = c.site.y + Math.sin(a) * rad;
                if (!this.isTileOpen(Math.floor(x / T), Math.floor(y / T))) { x = c.site.x; y = c.site.y; }
                const r = Math.random();
                const s = this.createSurvivor(k === 0 && c.risk >= 1 ? 'militia' : (r < 0.15 ? 'medic' : (r < 0.27 ? 'mechanic' : 'civilian')), x, y, gid);
                s.state = 'guard'; s.postX = s.x; s.postY = s.y; s.contractId = c.id;
            }
            d.groupId = gid; d.total = d.n;
            this.ctSpawnPack(c.site.x, c.site.y, 5 + 4 * c.risk, 220, 380, zt);
        }
        this.raiseAlert(c.site.x, c.site.y, 0.25 + 0.1 * c.risk);   // the infected of the area are drawn toward the noise
        return true;
    },
    ctTick_rescue(c) {
        const d = c.data;
        const n = this.ctGroupCounts(d.groupId);
        if (d.variant === 'shelter') { const sh = this.getEntityById(d.shelterId); n.waiting = sh && !sh.opened && !sh._removed ? sh.occupants.length : 0; }
        if (d.variant === 'group' && n.waiting) {
            const members = this.entities.filter(e => e.category === 'survivor' && e.groupId === d.groupId && !e._removed && e.hp > 0);
            if (members.some(m => this.ctNear(m.x, m.y, CONTRACTS.contactR))) {
                const k = this.convertSurvivorGroup(members);
                sfx.playRadioAck('liberate');
                this.showRadio(`🤝 CONTACT — ${k} SURVIVOR(S) JOIN YOUR COMMAND. SELECT THEM & RETURN TO HQ [R] NEAR BASE.`);
                this.updateSelectionUI();
                n.waiting = 0; n.joined += k;
            }
        }
        if (n.joined > 0) d.joinedEver = Math.max(d.joinedEver || 0, n.joined);
        const left = c.deadline ? c.deadline - this.elapsedTime : 0;
        c.status = n.waiting ? `${n.waiting} WAITING · THEY LAST ~${ctMmss(left)}` : '';
        if (!n.waiting) {
            if (d.joinedEver) { d.payFactor = d.total ? d.joinedEver / d.total : 1; c.endText = `${d.joinedEver} survivor${d.joinedEver > 1 ? 's' : ''} brought under your protection.`; return 'done'; }
            c.failWhy = 'The survivors did not make it.';
            return 'failed';
        }
    },
    // the estimate ran out: the infected overrun whoever is still waiting (the mercenaries execute their prisoners)
    ctTimeout_rescue(c) {
        const d = c.data;
        if (d.variant === 'prisoners') {
            for (const e of this.entities.slice()) if (e.groupId === d.groupId && e.category === 'survivor' && e.captive) this.removeEntityQuiet(e);
            c.failWhy = 'The mercenaries executed their prisoners.';
        } else if (d.variant === 'shelter') {
            const sh = this.getEntityById(d.shelterId);
            if (sh && !sh.opened) {
                sh.opened = true; sh.occupants = []; sh.label = 'Overrun shelter';
                this.ctSpawnPack(sh.x, sh.y, 3 + c.risk, 10, 40, ['walker']);
            }
            c.failWhy = 'The shelter was overrun before you got there.';
        } else {
            for (const e of this.entities.slice()) {
                if (e.groupId !== d.groupId || e.category !== 'survivor' || e._removed) continue;
                const x = e.x, y = e.y;
                this.removeEntityQuiet(e);
                if (!e.roof) this.createZombie('walker', x, y, false);
            }
            if (d.roofCampId) { const rc = this.roofCampById(d.roofCampId); if (rc) { rc.contacted = true; rc.lost = true; } }
            c.failWhy = d.variant === 'roof' ? 'The rooftop went silent.' : 'The survivors were overrun.';
        }
        if (d.joinedEver) { d.payFactor = d.total ? d.joinedEver / d.total : 1; c.endText = `${d.joinedEver} survivor${d.joinedEver > 1 ? 's' : ''} saved — not everyone made it.`; return 'done'; }
        return 'failed';
    },
    ctEnd_rescue(c, how) {
        const d = c.data;
        if (how === 'abandoned' && d.variant === 'group') {   // the stranded group moves on without you
            for (const e of this.entities.slice()) if (e.groupId === d.groupId && e.category === 'survivor') this.removeEntityQuiet(e);
        }
    },

    // ================================================================== ESCORT CONVOY ===========================
    ctPlan_escort(c) {
        const site = this.ctPickSite(c.risk, { clear: 80 });
        if (!site) return false;
        const hq = this.evBase(), d = c.data;
        // the hand-over point: open ground at the edge of the base, on the convoy's side
        const ang = Math.atan2(site.y - hq.y, site.x - hq.x);
        let dest = null;
        for (const da of [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3]) {
            for (const r of [520, 680, 860, 1050]) {
                const p = this.evGroundPoint(hq.x + Math.cos(ang + da) * r, hq.y + Math.sin(ang + da) * r, 3);
                if (p && !this.nearPlayerBase(p.x, p.y, 220) && (!site.reg || p.reg === site.reg)) { dest = p; break; }
            }
            if (dest) break;
        }
        if (!dest) return false;
        c.site = site; d.dest = { x: dest.x, y: dest.y };
        d.trucks = 1 + (c.risk >= 2 ? 1 : 0) + (c.risk >= 3 ? 1 : 0);
        d.lead = c.risk >= 1;
        c.title = 'ESCORT: FEDERAL SUPPLY CONVOY';
        c.limit = this.ctLimit(c, 600, 8);
        c.brief = `A government convoy (${d.trucks} truck${d.trucks > 1 ? 's' : ''}${d.lead ? ' + escort Humvee' : ''}) is stranded at ${this.ctGrid(c)}. It drives only while your units are within ${CONTRACTS.escortR} px — escort it to the edge of your base. Lose every truck and the contract fails.`;
        return true;
    },
    ctStart_escort(c) {
        const d = c.data;
        const list = (d.lead ? ['humvee'] : []).concat(Array(d.trucks).fill('supplytruck'));
        const ang = Math.atan2(d.dest.y - c.site.y, d.dest.x - c.site.x);
        d.vehIds = [];
        list.forEach((vt, i) => {
            const p = this.evGroundPoint(c.site.x - Math.cos(ang) * i * 64, c.site.y - Math.sin(ang) * i * 64, 3) || { x: c.site.x + i * 20, y: c.site.y };
            const v = this.ctMakeConvoyVehicle(vt, p.x, p.y, c, i);
            v.angle = v.turretAngle = ang;
            d.vehIds.push(v.id);
        });
        d.trucksStart = d.trucks;
        this.ctSpawnPack(c.site.x, c.site.y, 6 + 4 * c.risk, 260, 420, c.risk >= 2 ? ['walker', 'runner', 'brute'] : ['walker', 'runner']);
        return true;
    },
    ctMakeConvoyVehicle(vt, x, y, c, idx) {
        const D = VEHICLE_DEFS[vt];
        const hp = Math.round(D.hp * (vt === 'humvee' ? 1.2 : 1.6));
        const v = {
            id: this.nextEntityId++, category: 'survivor', faction: 'survivor', type: 'cv_' + vt, vtype: vt, convoy: true,
            name: vt === 'humvee' ? 'Federal Escort Humvee' : 'Federal Supply Truck', x, y, radius: D.radius, hp, maxHp: hp,
            speed: D.speed * 0.72, baseSpeed: D.speed * 0.72, angle: 0, turretAngle: 0, cooldown: 0, muzzleFlash: 0,
            range: 0, damage: 0, fireRate: 1, splash: 0, armed: false, weapon: null, state: 'convoy', groupId: null,
            contractId: c.id, convoyIdx: idx, cargo: vt !== 'humvee', postX: x, postY: y, joinCooldown: 0, abilityTimer: 0
        };
        this.entities.push(v);
        return v;
    },
    // per frame (from updateSurvivor): a convoy vehicle drives on while escorted, in column behind the one ahead
    updateConvoyVehicle(v, dt) {
        const c = this.contractById(v.contractId);
        if (!c || c.state !== 'active' || c.type !== 'escort') return;
        const d = c.data;
        if (!d.escorted || d.arrived) return;   // waits (coasts to a halt)
        const list = (d.vehIds || []).map(id => this.ctAlive(id)).filter(Boolean).sort((a, b) => a.convoyIdx - b.convoyIdx);
        const i = list.indexOf(v);
        if (i < 0) return;
        if (i === 0) {
            const last = list[list.length - 1];
            if (last !== v && Math.hypot(last.x - v.x, last.y - v.y) > 70 * list.length + 120) return;   // the column closes up first
            this.moveEntityToward(v, d.dest.x, d.dest.y, dt);
        } else {
            const prev = list[i - 1];
            if (Math.hypot(prev.x - v.x, prev.y - v.y) > 74) this.moveEntityToward(v, prev.x, prev.y, dt);
        }
    },
    ctTick_escort(c) {
        const d = c.data;
        const list = (d.vehIds || []).map(id => this.ctAlive(id)).filter(Boolean);
        const trucks = list.filter(v => v.cargo).length;
        if (!trucks) { c.failWhy = 'Every supply truck of the convoy was destroyed.'; return 'failed'; }
        // hit since the last tick → the music and the card say so
        const hp = list.reduce((s, v) => s + v.hp, 0);
        if (d.lastHp !== undefined && hp < d.lastHp - 0.5) d.hotUntil = this.elapsedTime + 8;
        d.lastHp = hp;
        d.escorted = list.some(v => this.ctNear(v.x, v.y, CONTRACTS.escortR));
        const lead = list.slice().sort((a, b) => a.convoyIdx - b.convoyIdx)[0];
        const left = Math.hypot(d.dest.x - lead.x, d.dest.y - lead.y);
        if (left < 170) {
            d.payFactor = trucks / (d.trucksStart || trucks);
            c.endText = `${trucks} of ${d.trucksStart} truck${d.trucksStart > 1 ? 's' : ''} delivered.`;
            for (const v of list) this.removeEntityQuiet(v);   // unloaded and gone
            d.arrived = true;
            return 'done';
        }
        c.status = `${d.escorted ? 'MOVING' : 'WAITING FOR ESCORT'} · ${trucks}/${d.trucksStart} TRUCKS · ${Math.round(left / TILE_SIZE)} TILES TO GO`;
    },
    ctEnd_escort(c, how) {
        if (how === 'done') return;
        for (const id of c.data.vehIds || []) { const v = this.ctAlive(id); if (v) this.removeEntityQuiet(v); }   // the convoy turns back
    },

    // ================================================================== RETRIEVE CARGO ==========================
    ctPlan_retrieve(c) {
        const site = this.ctPickSite(c.risk, { clear: 20 });
        if (!site) return false;
        const d = c.data;
        d.item = GOV_ITEM_TYPES[Math.floor(Math.random() * GOV_ITEM_TYPES.length)];
        c.site = site;
        const def = SPECIAL_ITEM_DEFS[d.item];
        c.title = `RETRIEVE: ${def.name.toUpperCase()}`;
        c.limit = this.ctLimit(c, 240, 16);
        const why = d.item === 'gov_drive' ? 'A federal courier went down' : (d.item === 'gov_case' ? 'A CDC field team was lost' : 'An evacuation flight crashed');
        c.brief = `${why} near ${this.ctGrid(c)}. Pick up the ${def.name} with infantry before its locator battery dies, then STORE it at your Command Center to hand it over.${c.risk >= 2 ? ' Scavengers are already there.' : ''}`;
        return true;
    },
    ctStart_retrieve(c) {
        const d = c.data;
        const rec = this.createSpecialItem(d.item);
        if (!rec) return false;
        if (!this.spawnItemOnGround(rec, c.site.x, c.site.y, true)) { this.consumeItem(rec); return false; }
        rec.contractId = c.id; d.recId = rec.id;
        this.ctSpawnPack(c.site.x, c.site.y, 5 + 4 * c.risk, 120, 300, c.risk >= 2 ? ['walker', 'runner', 'spitter'] : ['walker', 'runner']);
        if (c.risk >= 2) for (let k = 0; k < c.risk; k++) {
            const p = this.evGroundPoint(c.site.x + (Math.random() - 0.5) * 140, c.site.y + (Math.random() - 0.5) * 140, 2);
            if (p) { const m = this.createMerc(k === 0 ? 'gunner' : 'raider', p.x, p.y, null); m.contractId = c.id; }
        }
        return true;
    },
    ctTick_retrieve(c) {
        const d = c.data, rec = this.getItem(d.recId);
        if (!rec) { c.failWhy = 'The cargo was lost.'; return 'failed'; }
        if (rec.state === 'hq') {
            this.consumeItem(rec);
            c.endText = 'Cargo handed over to the government courier.';
            return 'done';
        }
        if (rec.state !== 'ground') { c.deadline = null; c.status = 'CARRIED — STORE IT AT THE HQ'; }
        else c.status = c.deadline ? `ON THE GROUND · LOCATOR ~${ctMmss(c.deadline - this.elapsedTime)}` : 'ON THE GROUND';
    },
    ctEnd_retrieve(c, how) {
        if (how === 'done') return;
        const rec = this.getItem(c.data.recId);
        if (rec) this.consumeItem(rec);   // the locator died / the courier collects it elsewhere
    },

    // ================================================================== ASSASSINATION ===========================
    ctPlan_assassin(c) {
        const hq = this.evBase(), d = c.data, taken = this.ctSites();
        const [d0, d1] = CONTRACTS.dist[c.risk];
        let camps = (this.mercCamps || []).filter(m => m.alive && !this.inNjSector(m.x, m.y) && !taken.some(s => Math.hypot(s.x - m.x, s.y - m.y) < 400) &&
            Math.hypot(m.x - hq.x, m.y - hq.y) > d0 * 0.6 && Math.hypot(m.x - hq.x, m.y - hq.y) < d1 * 1.6);
        if (c.risk >= 2 && camps.some(m => this.isSettlement(m))) camps = camps.filter(m => this.isSettlement(m));
        const camp = camps.length ? camps[Math.floor(Math.random() * camps.length)] : null;
        d.boss = CONTRACT_BOSSES[Math.floor(Math.random() * CONTRACT_BOSSES.length)];
        if (camp) { d.campId = camp.id; c.site = { x: camp.x, y: camp.y }; d.campName = camp.name; }
        else {
            const site = this.ctPickSite(c.risk, { clear: 60 });
            if (!site || !this.ctCompoundRoom(site)) return false;
            c.site = site; d.newCamp = true; d.campName = 'a new hideout';
        }
        c.title = `ASSASSINATE: ${d.boss.toUpperCase()}`;
        c.limit = this.ctLimit(c, 600, 10);
        c.brief = `${d.boss} runs ${d.campName === 'a new hideout' ? 'a mercenary gang from a hideout' : d.campName} at ${this.ctGrid(c)} and has been raiding relief routes. Kill him — your forces must land the killing blow. Bodyguards expected.`;
        return true;
    },
    ctStart_assassin(c) {
        const d = c.data;
        let camp = d.campId ? (this.mercCamps || []).find(m => m.id === d.campId && m.alive) : null;
        if (!camp && d.campId) return false;
        if (!camp) {
            camp = this.createMercCamp({ c: Math.floor(c.site.x / TILE_SIZE), r: Math.floor(c.site.y / TILE_SIZE), name: `${d.boss.split('"')[1] || 'Boss'}'s Crew`, raiders: 3, gunners: 1, marksmen: 1, towers: 1, maxMembers: 6, lootScrap: 300, lootFuel: 110 });
            camp.variant = 'outpost'; camp.spawnedAt = this.elapsedTime;
            d.campId = camp.id; d.campName = camp.name;
        }
        const p = this.evGroundPoint(camp.x + 30, camp.y + 20, 3) || { x: camp.x, y: camp.y };
        const b = this.createMerc('gunner', p.x, p.y, camp.id);
        b.name = `${d.boss} — Mercenary Boss`;
        b.hp = b.maxHp = Math.round(b.maxHp * (5 + c.risk));
        b.damage = Math.round(b.damage * 1.6 * 10) / 10;
        b.boss = true; b.contractId = c.id;
        d.bossId = b.id;
        for (let k = 0; k < 2 + c.risk; k++) {
            const q = this.evGroundPoint(b.x + Math.cos(k * 2.1) * 40, b.y + Math.sin(k * 2.1) * 40, 2);
            if (q) { const m = this.createMerc(k % 3 === 2 ? 'marksman' : 'raider', q.x, q.y, camp.id); m.contractId = c.id; }
        }
        return true;
    },
    ctTick_assassin(c) {
        const d = c.data;
        if (d.killedBy === 'player') { c.endText = `${d.boss} is dead. The relief routes are safer.`; return 'done'; }
        const b = this.ctAlive(d.bossId);
        if (!b) { c.failWhy = d.killedBy ? `Someone else got to ${d.boss} first.` : `${d.boss} has vanished.`; return 'failed'; }
        c.status = `TARGET ${this.isEntityVisible(b) ? `SIGHTED · ${Math.round((b.hp / b.maxHp) * 100)}% HP` : 'AT LARGE'}`;
    },

    // ================================================================== ELIMINATE HORDE =========================
    ctPlan_horde(c) {
        const site = this.ctPickSite(c.risk, {});
        if (!site) return false;
        c.site = site;
        c.data.n = [24, 40, 60, 85][c.risk];
        c.title = 'ELIMINATE: INFECTED HORDE';
        c.limit = this.ctLimit(c, 720, 10);
        c.brief = `A horde of about ${c.data.n} infected is massing at ${this.ctGrid(c)}. Destroy it before it moves on the survivors' routes (finishing off 92% counts).`;
        return true;
    },
    ctStart_horde(c) {
        const d = c.data;
        const types = c.risk >= 3 ? ['walker', 'runner', 'brute', 'spitter', 'bloater'] : (c.risk >= 2 ? ['walker', 'runner', 'brute', 'spitter'] : ['walker', 'walker', 'runner']);
        d.ids = this.ctSpawnPack(c.site.x, c.site.y, d.n, 20, 220, types, c.id);
        d.total = d.ids.length;
        return d.total > 0;
    },
    ctTick_horde(c) {
        const d = c.data;
        d.ids = d.ids.filter(id => { const z = this.ctAlive(id); return z && z.contractId === c.id; });
        const need = Math.max(2, Math.ceil(d.total * 0.08));
        if (d.ids.length <= need) { c.endText = `Horde of ${d.total} destroyed.`; return 'done'; }
        c.status = `${d.ids.length} / ${d.total} INFECTED LEFT`;
    },

    // ================================================================== DEFEND RELAY ============================
    ctPlan_defend(c) {
        const site = this.ctPickSite(c.risk, { clear: 40 });
        if (!site) return false;
        c.site = site;
        c.data.hold = 90 + 30 * c.risk;
        c.title = 'DEFEND: FEDERAL RELAY TOWER';
        c.limit = this.ctLimit(c, 220, 18);
        c.brief = `A federal relay tower at ${this.ctGrid(c)} must stay up while it uploads. Get any unit next to it, then hold it for ${ctMmss(c.data.hold)} against the infected.`;
        return true;
    },
    ctStart_defend(c) {
        const hp = 3200 + 600 * c.risk;
        const t = { id: this.nextEntityId++, category: 'fort', faction: 'survivor', type: 'relay', relay: true, name: 'Federal Relay Tower',
            x: c.site.x, y: c.site.y, radius: 16, hp, maxHp: hp, contractId: c.id };
        this.entities.push(t);
        c.data.towerId = t.id; c.data.phase = 'reach';
        return true;
    },
    ctTick_defend(c) {
        const d = c.data, t = this.ctAlive(d.towerId);
        if (!t) { c.failWhy = 'The relay tower was destroyed.'; return 'failed'; }
        if (d.phase === 'reach') {
            t.hp = t.maxHp;   // nothing happens to it before your forces get there
            if (this.ctNear(t.x, t.y, 260)) {
                d.phase = 'hold'; d.holdEnd = this.elapsedTime + d.hold; d.waveAt = this.elapsedTime + 6; c.deadline = null;
                sfx.playRadioAck('alert');
                this.showRadio(`📡 RELAY UPLOAD STARTED — HOLD THE TOWER FOR ${ctMmss(d.hold)}. INFECTED INBOUND!`);
            }
            c.status = `GET A UNIT TO THE TOWER · ~${ctMmss((c.deadline || this.elapsedTime) - this.elapsedTime)}`;
            return;
        }
        if (this.elapsedTime >= d.holdEnd) { t.contractId = null; c.endText = 'Upload complete. The relay is back online.'; return 'done'; }
        if (this.elapsedTime >= d.waveAt) {
            d.waveAt = this.elapsedTime + 18;
            const types = c.risk >= 2 ? ['walker', 'runner', 'runner', 'brute', 'spitter'] : ['walker', 'runner', 'runner', 'spitter'];
            this.ctSendWave(t.x, t.y, 5 + 3 * c.risk, 560, 780, types, c.id);
        }
        c.status = `UPLOAD ${Math.round((1 - (d.holdEnd - this.elapsedTime) / d.hold) * 100)}% · ${ctMmss(d.holdEnd - this.elapsedTime)} · TOWER ${Math.round((t.hp / t.maxHp) * 100)}%`;
    },
    ctEnd_defend(c, how) {
        if (how === 'abandoned') { const t = this.ctAlive(c.data.towerId); if (t) this.removeEntityQuiet(t); }
    },

    // ================================================================== RECONNAISSANCE ==========================
    ctPlan_recon(c) {
        const site = this.ctPickSite(c.risk, {});
        if (!site) return false;
        const pts = [];
        for (let k = 0; k < 40 && pts.length < 3; k++) {
            const a = Math.random() * Math.PI * 2, r = 200 + Math.random() * 420;
            const p = this.evGroundPoint(site.x + Math.cos(a) * r, site.y + Math.sin(a) * r, 2);
            if (!p || pts.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 300)) continue;
            if (k < 25 && this.isWorldPointVisible(p.x, p.y, true)) continue;
            pts.push({ x: p.x, y: p.y, seen: false });
        }
        if (pts.length < 3) return false;
        const dist = this.getDistrictAtWorld ? this.getDistrictAtWorld(site.x, site.y) : null;
        c.site = site; c.data.pts = pts;
        c.title = `RECON: SURVEY ${dist ? dist.name.toUpperCase() : 'THE SECTOR'}`;
        c.limit = this.ctLimit(c, 420, 14);
        c.brief = `The government needs fresh eyes on three points around ${this.ctGrid(c)} (marked). Any unit or aircraft that sees a point counts.`;
        return true;
    },
    ctStart_recon(c) {
        for (const p of c.data.pts) p.seen = false;
        this.ctSpawnPack(c.site.x, c.site.y, 4 + 3 * c.risk, 100, 500, ['walker', 'runner']);
        return true;
    },
    ctTick_recon(c) {
        const pts = c.data.pts;
        for (const p of pts) if (!p.seen && this.isWorldPointVisible(p.x, p.y, true)) { p.seen = true; sfx.playRadioAck('confirm'); this.showRadio(`🔭 RECON POINT ${pts.filter(q => q.seen).length}/3 SURVEYED (${this.formatGrid(p.x, p.y)}).`); }
        const n = pts.filter(p => p.seen).length;
        if (n >= pts.length) { c.endText = 'Survey data transmitted.'; return 'done'; }
        c.status = `${n}/${pts.length} POINTS SURVEYED · ${ctMmss(c.deadline - this.elapsedTime)}`;
    },

    // ================================================================== BURN THE NEST ===========================
    ctPlan_hive(c) {
        const hq = this.evBase(), taken = this.ctSites();
        const [d0, d1] = CONTRACTS.dist[c.risk];
        const hives = this.evNyHives().filter(h => h.hp > 0 && !taken.some(s => Math.hypot(s.x - h.x, s.y - h.y) < 300) &&
            Math.hypot(h.x - hq.x, h.y - hq.y) > d0 * 0.5 && Math.hypot(h.x - hq.x, h.y - hq.y) < d1 * 1.7);
        if (!hives.length) return false;
        const h = hives[Math.floor(Math.random() * hives.length)];
        c.site = { x: h.x, y: h.y }; c.data.hiveId = h.id;
        c.title = `BURN THE NEST: ${String(h.name || 'HIVE').toUpperCase()}`;
        c.limit = this.ctLimit(c, 1200, 8);
        c.brief = `The government will pay handsomely for the destruction of ${h.name || 'the hive'} at ${this.ctGrid(c)}. Expect the whole nest to defend it.`;
        return true;
    },
    ctStart_hive(c) { return !!this.ctAlive(c.data.hiveId); },
    ctTick_hive(c) {
        const h = this.ctAlive(c.data.hiveId);
        if (!h) { c.endText = 'The nest is burning.'; return 'done'; }
        c.status = `HIVE ${Math.round((h.hp / h.maxHp) * 100)}% · ${ctMmss(c.deadline - this.elapsedTime)}`;
    },

    // ================================================================== RECOVER AIRDROP =========================
    ctPlan_airdrop(c) {
        const site = this.ctPickSite(c.risk, { clear: 30 });
        if (!site) return false;
        c.site = site;
        c.title = 'RECOVER: OFF-TARGET AIRDROP';
        c.limit = this.ctLimit(c, 300, 14);
        c.brief = `Three government supply crates came down off-target near ${this.ctGrid(c)}. Recover all three (right-click each with any unit) before scavengers strip them.`;
        return true;
    },
    ctStart_airdrop(c) {
        const ids = [];
        for (let k = 0; k < 60 && ids.length < 3; k++) {
            const a = (ids.length / 3) * Math.PI * 2 + Math.random(), r = ids.length ? 110 + Math.random() * 120 : 0;
            const p = this.evGroundPoint(c.site.x + Math.cos(a) * r, c.site.y + Math.sin(a) * r, 2);
            if (!p || !this.isSpotClearOfEntities(p.x, p.y, 14)) continue;
            const crate = { id: this.nextEntityId++, category: 'crate', faction: 'neutral', type: 'crate', name: 'Government Airdrop Crate', x: p.x, y: p.y, radius: 12,
                scrapValue: 40 + 20 * c.risk, fuelValue: 15 + 8 * c.risk, contractId: c.id, gov: true };
            this.entities.push(crate);
            ids.push(crate.id);
        }
        if (ids.length < 3) { for (const id of ids) { const e = this.getEntityById(id); if (e) this.removeEntityQuiet(e); } return false; }
        c.data.crateIds = ids;
        this.ctSpawnPack(c.site.x, c.site.y, 6 + 4 * c.risk, 140, 340, c.risk >= 2 ? ['walker', 'runner', 'brute'] : ['walker', 'runner']);
        return true;
    },
    ctTick_airdrop(c) {
        const left = c.data.crateIds.filter(id => { const e = this.getEntityById(id); return e && !e._removed; }).length;
        if (!left) { c.endText = 'All three crates recovered.'; return 'done'; }
        c.status = `${3 - left}/3 CRATES RECOVERED · ${ctMmss(c.deadline - this.elapsedTime)}`;
    },
    ctEnd_airdrop(c, how) {
        if (how !== 'done') for (const id of c.data.crateIds || []) { const e = this.getEntityById(id); if (e && !e._removed) this.removeEntityQuiet(e); }
    },

    // ================================================================== EXTRACT SCIENTIST =======================
    ctPlan_vip(c) {
        const site = this.ctPickSite(c.risk, { clear: 20 });
        if (!site) return false;
        c.site = site; c.data.name = CONTRACT_DOCTORS[Math.floor(Math.random() * CONTRACT_DOCTORS.length)];
        c.title = `EXTRACT: ${c.data.name.toUpperCase()}`;
        c.limit = this.ctLimit(c, 300, 11);
        c.brief = `${c.data.name}, a government virologist, is hiding near ${this.ctGrid(c)}. Make contact with any unit, then bring ${c.data.name.split(' ').slice(0, 2).join(' ')} back to your Command Center alive.`;
        return true;
    },
    ctStart_vip(c) {
        const d = c.data;
        const s = this.createSurvivor('medic', c.site.x, c.site.y, 'vip_' + c.id);
        s.name = `${d.name} (Government Scientist)`; s.state = 'guard'; s.postX = s.x; s.postY = s.y; s.contractId = c.id; s.vip = true;
        d.vipId = s.id; d.groupId = s.groupId;
        this.ctSpawnPack(c.site.x, c.site.y, 6 + 4 * c.risk, 180, 360, c.risk >= 2 ? ['walker', 'runner', 'brute'] : ['walker', 'runner']);
        return true;
    },
    ctTick_vip(c) {
        const d = c.data, hq = this.evBase();
        if (d.dead) { c.failWhy = `${d.name} was killed.`; return 'failed'; }
        if (!d.unitId) {
            const s = this.ctAlive(d.vipId);
            if (!s) { c.failWhy = `${d.name} was killed.`; return 'failed'; }
            if (this.ctNear(s.x, s.y, CONTRACTS.contactR)) {
                this.convertSurvivorGroup([s]);
                const u = this.entities.find(e => e.faction === 'player' && e.groupId === d.groupId);
                if (u) { u.name = d.name; u.contractId = c.id; u.vip = true; d.unitId = u.id; d.lastX = u.x; d.lastY = u.y; }
                sfx.playRadioAck('liberate');
                this.showRadio(`🤝 ${d.name.toUpperCase()} IS WITH YOU — BRING THEM TO THE COMMAND CENTER.`);
                this.updateSelectionUI();
            }
            c.status = `HIDING AT ${this.ctGrid(c)} · ~${ctMmss(c.deadline - this.elapsedTime)}`;
            return;
        }
        const f = this.ctFindUnit(d.unitId);
        if (!f) {   // gone: delivered at the HQ (RETURN TO HQ) or lost
            if (hq && Math.hypot(d.lastX - hq.x, d.lastY - hq.y) < CONTRACTS.homeR + 300) { c.endText = `${d.name} is safe at your Command Center.`; return 'done'; }
            c.failWhy = `${d.name} was lost.`;
            return 'failed';
        }
        d.lastX = f.x; d.lastY = f.y;
        if (hq && Math.hypot(f.x - hq.x, f.y - hq.y) < CONTRACTS.homeR) { c.endText = `${d.name} is safe at your Command Center.`; return 'done'; }
        c.status = `WITH YOUR FORCES · ${Math.round(Math.hypot(f.x - hq.x, f.y - hq.y) / TILE_SIZE)} TILES FROM HQ · ${ctMmss(c.deadline - this.elapsedTime)}`;
    },
    ctEnd_vip(c, how) {
        if (how === 'abandoned') { const s = this.ctAlive(c.data.vipId); if (s && s.category === 'survivor') this.removeEntityQuiet(s); }
    },

    // ================================================================== hooks ===================================
    // from killEntity: a contract entity died (byPlayer = the player's forces did it)
    onContractEntityKilled(ent, byPlayer) {
        const c = this.contractById(ent.contractId);
        if (!c) return;
        const d = c.data;
        if (c.type === 'assassin' && ent.id === d.bossId) d.killedBy = byPlayer ? 'player' : 'other';
        if (c.type === 'vip' && (ent.id === d.vipId || ent.id === d.unitId)) d.dead = true;
        if (c.type === 'defend' && ent.id === d.towerId) d.hotUntil = this.elapsedTime + 4;
    },

    // ================================================================== art =====================================
    ensureContractSprites() {
        if (typeof SpriteBank === 'undefined' || SpriteBank.item_gov_drive) return;
        SpriteBank.item_gov_drive = createPixelCanvas(16, 16, (c) => {
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(2, 13, 12, 2);
            c.fillStyle = '#1c2128'; c.fillRect(2, 4, 12, 9);
            c.fillStyle = '#5c656d'; c.fillRect(3, 5, 10, 7);
            c.fillStyle = '#838c94'; c.fillRect(3, 5, 10, 1);
            c.fillStyle = '#f2cc60'; c.fillRect(4, 7, 5, 3);
            c.fillStyle = '#7ee787'; c.fillRect(11, 10, 1, 1);
            c.fillStyle = '#262b30'; c.fillRect(10, 7, 2, 1);
        });
        SpriteBank.item_gov_case = createPixelCanvas(16, 16, (c) => {
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(1, 13, 14, 2);
            c.fillStyle = '#3d444b'; c.fillRect(1, 5, 14, 8);
            c.fillStyle = '#c9d1d9'; c.fillRect(2, 6, 12, 6);
            c.fillStyle = '#e6edf3'; c.fillRect(2, 6, 12, 1);
            c.fillStyle = '#3d444b'; c.fillRect(6, 3, 4, 1); c.fillRect(5, 3, 1, 2); c.fillRect(10, 3, 1, 2);
            c.fillStyle = '#f2cc60'; c.fillRect(6, 8, 4, 2);
            c.fillStyle = '#1c2128'; c.fillRect(7, 8, 2, 2);
        });
        SpriteBank.item_gov_recorder = createPixelCanvas(16, 16, (c) => {
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(2, 13, 12, 2);
            c.fillStyle = '#7a3a0c'; c.fillRect(2, 4, 12, 9);
            c.fillStyle = '#ff7b1a'; c.fillRect(3, 5, 10, 7);
            c.fillStyle = '#ffa657'; c.fillRect(3, 5, 10, 1);
            c.fillStyle = '#f0f0f0'; c.fillRect(3, 8, 10, 1);
            c.fillStyle = '#1c2128'; c.fillRect(5, 10, 6, 1);
        });
    },
    relayTowerSprite() {
        if (SpriteBank.ct_relay) return SpriteBank.ct_relay;
        SpriteBank.ct_relay = createPixelCanvas(36, 56, (c) => {
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(4, 48, 30, 6);
            c.fillStyle = '#3a3f45'; c.fillRect(4, 42, 28, 10);   // concrete pad
            c.fillStyle = '#5c656d'; c.fillRect(4, 42, 28, 2);
            c.fillStyle = '#262b30'; c.fillRect(6, 45, 9, 6);     // equipment hut
            c.fillStyle = '#838c94'; c.fillRect(6, 45, 9, 1);
            c.fillStyle = '#7ee787'; c.fillRect(8, 47, 1, 1); c.fillStyle = '#f2cc60'; c.fillRect(10, 47, 1, 1);
            // lattice mast
            c.fillStyle = '#8b949e';
            for (let y = 4; y < 44; y++) { const w = Math.round(2 + (y - 4) * 0.12); c.fillRect(22 - w, y, 1, 1); c.fillRect(22 + w, y, 1, 1); if (y % 5 === 0) c.fillRect(22 - w, y, w * 2 + 1, 1); }
            c.fillStyle = '#c9d1d9'; c.fillRect(21, 2, 3, 3);
            // dishes
            c.fillStyle = '#e6edf3'; c.fillRect(15, 14, 4, 5); c.fillRect(26, 22, 4, 5);
            c.fillStyle = '#8b949e'; c.fillRect(19, 16, 2, 1); c.fillRect(24, 24, 2, 1);
            c.fillStyle = '#1f6feb'; c.fillRect(13, 40, 4, 2);   // federal stripe
        });
        return SpriteBank.ct_relay;
    },
    drawRelayTower(ctx, ent, isSelected) {
        const spr = this.relayTowerSprite();
        ctx.drawImage(spr, Math.round(ent.x - 18), Math.round(ent.y - 44));
        if (Math.floor(this.elapsedTime * 2) % 2 === 0) { ctx.fillStyle = '#ff3b30'; ctx.fillRect(Math.round(ent.x + 3), Math.round(ent.y - 43), 3, 2); }   // beacon
        if (ent.hp < ent.maxHp || isSelected) this.renderHealthBar(ctx, ent.x, ent.y - 50, 34, ent.hp, ent.maxHp, '#56d4dd');
    },

    // ================================================================== markers =================================
    ctMarkerPos(c) {
        const d = c.data || {};
        if (c.state === 'active') {
            if (c.type === 'escort') { const l = (d.vehIds || []).map(id => this.ctAlive(id)).filter(Boolean).sort((a, b) => a.convoyIdx - b.convoyIdx)[0]; if (l) return { x: l.x, y: l.y }; }
            if (c.type === 'vip' && d.unitId) { const f = this.ctFindUnit(d.unitId); if (f) return { x: f.x, y: f.y }; }
            if (c.type === 'defend') { const t = this.ctAlive(d.towerId); if (t) return { x: t.x, y: t.y }; }
            if (c.type === 'retrieve') { const r = this.getItem(d.recId); if (r && r.state === 'ground') return { x: r.x, y: r.y }; }
        }
        return { x: c.site.x, y: c.site.y };
    },
    // world-space (render.js, inside the camera transform): a gold zone + tag on every active contract
    renderContractMarkers(ctx) {
        const S = this.contracts;
        if (!S || !S.active.length) return;
        const z = this.cam.zoom || 1, pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 3);
        ctx.save();
        for (const c of S.active) {
            const p = this.ctMarkerPos(c), d = c.data;
            const R = c.type === 'horde' ? 240 : (c.type === 'recon' ? 90 : 120);
            ctx.strokeStyle = `rgba(242, 204, 96, ${0.45 + 0.3 * pulse})`;
            ctx.lineWidth = 2 / z;
            ctx.setLineDash([10 / z, 7 / z]);
            if (c.type !== 'recon') { ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.stroke(); }
            ctx.setLineDash([]);
            if (c.type === 'recon') for (const q of d.pts || []) {
                ctx.strokeStyle = q.seen ? 'rgba(126, 231, 135, 0.8)' : `rgba(242, 204, 96, ${0.5 + 0.4 * pulse})`;
                ctx.beginPath(); ctx.arc(q.x, q.y, R, 0, Math.PI * 2); ctx.stroke();
                ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(q.x - 3, q.y - 3, 6, 6);
            }
            if (c.type === 'escort') {
                ctx.strokeStyle = 'rgba(121, 192, 255, 0.7)';
                ctx.beginPath(); ctx.arc(d.dest.x, d.dest.y, 170, 0, Math.PI * 2); ctx.stroke();
                for (const id of d.vehIds || []) { const v = this.ctAlive(id); if (v) { ctx.strokeStyle = 'rgba(121, 192, 255, 0.9)'; ctx.strokeRect(v.x - v.radius - 3, v.y - v.radius - 3, v.radius * 2 + 6, v.radius * 2 + 6); } }
            }
            // diamond + tag
            const s = 8 / Math.max(0.6, z);
            ctx.fillStyle = '#f2cc60';
            ctx.beginPath(); ctx.moveTo(p.x, p.y - R - s * 2); ctx.lineTo(p.x + s, p.y - R - s); ctx.lineTo(p.x, p.y - R); ctx.lineTo(p.x - s, p.y - R - s); ctx.closePath(); ctx.fill();
            const fs = Math.round(14 / Math.max(0.55, z));
            ctx.font = `bold ${fs}px VT323, monospace`;
            const txt = `CONTRACT · ${CONTRACT_TYPES[c.type].name}` + (c.deadline ? ` · ${ctMmss(c.deadline - this.elapsedTime)}` : '');
            const w = ctx.measureText(txt).width;
            ctx.fillStyle = 'rgba(20, 16, 6, 0.82)';
            ctx.fillRect(p.x - w / 2 - 4, p.y - R - s * 2 - fs - 4, w + 8, fs + 4);
            ctx.fillStyle = '#f2cc60';
            ctx.fillText(txt, p.x - w / 2, p.y - R - s * 2 - 6);
            if (c.type === 'assassin') { const b = this.ctAlive(d.bossId); if (b && this.isEntityVisible(b)) { ctx.fillStyle = '#ff7b72'; ctx.font = `bold ${fs}px VT323, monospace`; ctx.fillText('☠ TARGET', b.x - 22, b.y - b.radius - 10); } }
        }
        // government crates of an airdrop
        for (const e of this.entities) if (e.gov && e.category === 'crate' && e.contractId) { ctx.fillStyle = '#f2cc60'; ctx.fillRect(e.x - 2, e.y - 20, 4, 4); }
        ctx.restore();
    },
    // minimap: a gold diamond per active contract
    drawContractMinimap(mctx, toMini) {
        const S = this.contracts;
        if (!S || !S.active.length) return;
        mctx.save();
        for (const c of S.active) {
            const p = toMini(this.ctMarkerPos(c));
            mctx.fillStyle = '#f2cc60'; mctx.strokeStyle = '#1a1406'; mctx.lineWidth = 1;
            mctx.beginPath(); mctx.moveTo(p.x, p.y - 4); mctx.lineTo(p.x + 4, p.y); mctx.lineTo(p.x, p.y + 4); mctx.lineTo(p.x - 4, p.y); mctx.closePath(); mctx.fill(); mctx.stroke();
        }
        mctx.restore();
    },
    // selection card of a contract entity (hud.js); false = the ordinary card
    applyContractCard(ent) {
        const c = this.contractById(ent.contractId);
        const st = document.getElementById('sel-stats'), desc = document.getElementById('sel-desc');
        if (!st || !desc) return false;
        const tag = c ? `<span style="color:#f2cc60">CONTRACT: ${c.title}</span>` : '';
        if (ent.convoy) {
            const spr = SpriteBank['veh_' + ent.vtype];
            const pctx = document.getElementById('portrait-canvas').getContext('2d');
            if (spr) { pctx.clearRect(0, 0, 56, 56); pctx.drawImage(spr, 6, 6, 44, 44); }
            st.innerHTML = `<span style="color:#79c0ff">HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` + tag + (c ? `<span>${c.status}</span>` : '');
            desc.textContent = 'A government convoy vehicle. It drives toward your base only while one of your units is close by; protect the supply trucks from the infected and the mercenaries.';
            return true;
        }
        if (ent.relay) {
            st.innerHTML = `<span style="color:#56d4dd">HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` + tag + (c ? `<span>${c.status}</span>` : '<span>ONLINE</span>');
            desc.textContent = 'A federal relay tower. Get any unit next to it to start the upload, then keep the infected off it until the upload completes.';
            return true;
        }
        if (ent.boss) {
            st.innerHTML = `<span style="color:#ff7b72">HOSTILE HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span><span>DMG: ${ent.damage}</span>` + tag;
            desc.textContent = 'The mercenary boss the government wants dead. Heavily armoured; your forces must land the killing blow.';
            return true;
        }
        if (ent.category === 'survivor') {
            st.innerHTML = `<span style="color:#56d4dd">HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` + tag + (c ? `<span>${c.status}</span>` : '');
            desc.textContent = ent.vip ? 'The government scientist. Move any unit close to make contact, then bring them to your Command Center alive.'
                : 'Stranded survivors waiting for rescue. Move any unit close to them to make contact — they join your command.';
            return true;
        }
        if (ent.category === 'crate' && ent.gov) {
            st.innerHTML = `<span style="color:#f2cc60">+${ent.scrapValue} SCRAP, +${ent.fuelValue} FUEL</span>` + tag;
            desc.textContent = 'A government airdrop crate. Right-click it with any unit to recover it for the contract.';
            return true;
        }
        return false;
    },

    // ================================================================== screen ==================================
    bindContracts() {
        const modal = document.getElementById('contracts-modal');
        if (!modal || modal.dataset.bound) return;
        modal.dataset.bound = '1';
        modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeContracts(); });
        modal.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
        modal.addEventListener('click', (e) => {
            if (e.target.closest('#btn-contracts-close')) { this.closeContracts(); return; }
            const b = e.target.closest('[data-ct-act]');
            if (!b || b.disabled) return;
            const id = Number(b.dataset.id);
            const act = b.dataset.ctAct;
            if (act === 'accept') this.acceptContract(id);
            else if (act === 'reject') this.rejectContract(id);
            else if (act === 'abandon') this.askAbandonContract(id);
            else if (act === 'locate') this.locateContract(id);
        });
        const trk = document.getElementById('contract-tracker');
        if (trk && !trk.dataset.bound) {
            trk.dataset.bound = '1';
            trk.addEventListener('mousedown', (e) => e.stopPropagation());
            trk.addEventListener('click', (e) => {
                const row = e.target.closest('.ctk-row');
                if (row) this.locateContract(Number(row.dataset.id));
                else if (e.target.closest('.ctk-head')) this.openContracts();
            });
        }
        const btn = document.getElementById('btn-contracts');
        if (btn && !btn.dataset.bound) { btn.dataset.bound = '1'; btn.addEventListener('click', () => { sfx.init(); this.toggleContracts(); }); }
    },
    openContracts() {
        if (!this.running || this.homeOpen) return false;
        const modal = document.getElementById('contracts-modal');
        if (!modal) return false;
        this.bindContracts();
        if (this.tacOpen) this.closeTacticalMap();
        if (this.techOpen) this.closeTechTree(true);
        if (this.logsOpen) this.closeDataLogs(true);
        if (this.statsOpen) this.closeStatistics(true);
        if (this.railnetOpen) this.closeRailNet(true);
        if (this.guideOpen) this.closeGuidebook(true);
        if (this._noticeOpen) this.closeNotice();
        this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach(k => { this.keys[k] = false; });
        this.contractsOpen = true;
        this._ctrSig = null;
        modal.style.display = 'flex';
        this.closeControlPanel(); this.refreshControlPanel();
        sfx.playRadioAck('select');
        this.refreshContracts(true);
        return true;
    },
    closeContracts(silent = false) {
        const modal = document.getElementById('contracts-modal');
        if (modal) modal.style.display = 'none';
        if (!this.contractsOpen) return false;
        this.contractsOpen = false;
        if (!silent) sfx.playRadioAck('select');
        if (this.refreshControlPanel) this.refreshControlPanel();
        return true;
    },
    toggleContracts() { return this.contractsOpen ? this.closeContracts() : this.openContracts(); },
    // a contract card (offer / active); textContent only
    ctCard(c, kind) {
        const T = CONTRACT_TYPES[c.type];
        const el = document.createElement('div');
        el.className = 'ct-card ' + kind;
        el.style.setProperty('--risk', CONTRACTS.riskColor[c.risk]);
        const head = document.createElement('div'); head.className = 'ct-head';
        const ic = document.createElement('img'); ic.className = 'ct-ic'; ic.alt = ''; ic.src = uiIconURL(T.icon);
        const ty = document.createElement('span'); ty.className = 'ct-type'; ty.textContent = T.name;
        const rk = document.createElement('span'); rk.className = 'ct-risk'; rk.textContent = CONTRACTS.riskNames[c.risk] + ' RISK';
        head.append(ic, ty, rk);
        const title = document.createElement('div'); title.className = 'ct-title'; title.textContent = c.title;
        const op = document.createElement('div'); op.className = 'ct-op'; op.textContent = `OPERATION ${c.op} · ${this.ctGrid(c)} · ${Math.round(c.dist / TILE_SIZE)} TILES FROM HQ` + (kind === 'offer' && c.limit ? ` · TIME ${ctMmss(c.limit)}` : '');
        const brief = document.createElement('div'); brief.className = 'ct-brief'; brief.textContent = c.brief;
        const rw = document.createElement('div'); rw.className = 'ct-reward';
        rw.textContent = 'REWARD: ' + this.contractRewardText(c.reward);
        if (c.reward && (c.reward.item || c.reward.troops)) rw.classList.add('special');
        el.append(head, title, op, brief, rw);
        if (kind === 'active') {
            const st = document.createElement('div'); st.className = 'ct-status'; st.textContent = c.status || 'IN PROGRESS';
            el.appendChild(st);
        }
        const foot = document.createElement('div'); foot.className = 'ct-foot';
        const mk = (label, act, cls, dis = false, tip = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ct-btn ' + cls; b.textContent = label; b.dataset.ctAct = act; b.dataset.id = c.id; b.disabled = dis; if (tip) b.title = tip; return b; };
        if (kind === 'offer') {
            const full = this.contracts.active.length >= CONTRACTS.maxActive;
            foot.append(mk('ACCEPT', 'accept', 'go', full, full ? `At most ${CONTRACTS.maxActive} contracts at once` : 'Take the job'), mk('REJECT', 'reject', 'no'), mk('◎ VIEW', 'locate', 'view', false, 'Centre the camera on the site'));
        } else foot.append(mk('◎ LOCATE', 'locate', 'view'), mk('ABANDON', 'abandon', 'no'));
        el.appendChild(foot);
        return el;
    },
    // rebuilt only while open, at most when something shown changed (times tick once a second)
    refreshContracts(force = false) {
        if (!this.contractsOpen) return;
        const S = this.ctState();
        const sig = [S.offers.map(c => c.id).join(','), S.active.map(c => c.id + (c.status || '')).join(','), S.history.length, Math.ceil(S.nextAt - this.elapsedTime), S.active.length].join('|');
        if (!force && sig === this._ctrSig) return;
        this._ctrSig = sig;
        const next = document.getElementById('ctr-next');
        if (next) next.textContent = `NEXT OFFERS IN ${ctMmss(S.nextAt - this.elapsedTime)} · ACTIVE ${S.active.length}/${CONTRACTS.maxActive}`;
        const fill = (id, list, kind, empty) => {
            const box = document.getElementById(id);
            if (!box) return;
            box.textContent = '';
            if (!list.length) { const e = document.createElement('div'); e.className = 'ct-empty'; e.textContent = empty; box.appendChild(e); return; }
            for (const c of list) box.appendChild(this.ctCard(c, kind));
        };
        fill('ctr-offers', S.offers, 'offer', 'No offers on the wire. The government sends three every 5–10 minutes.');
        fill('ctr-active', S.active, 'active', 'No active contracts.');
        const hist = document.getElementById('ctr-history');
        if (hist) {
            hist.textContent = '';
            const sum = document.createElement('div'); sum.className = 'ct-sum';
            sum.textContent = `COMPLETED ${S.counts.done} · FAILED ${S.counts.failed} · ABANDONED ${S.counts.abandoned} · REJECTED ${S.counts.rejected} · EXPIRED ${S.counts.expired}`;
            hist.appendChild(sum);
            for (const h of S.history.slice(0, 12)) {
                const row = document.createElement('div'); row.className = 'ct-hrow ' + h.how;
                row.textContent = `T+${ctMmss(h.at)}  ${h.how === 'done' ? '✔' : (h.how === 'failed' ? '✖' : '–')} ${h.title}` + (h.reward ? ` — ${h.reward}` : (h.why ? ` — ${h.why}` : ''));
                hist.appendChild(row);
            }
        }
    },
    // the CONTRACTS button (offers waiting) and the tracker of active contracts in the left column
    refreshContractTracker(force = false) {
        this.bindContracts();
        const S = this.contracts;
        const on = !!this.running && !!S;
        const btn = document.getElementById('btn-contracts');
        if (btn) {
            const n = on ? S.offers.length : 0;
            const bs = n + '|' + (on ? S.active.length : 0);
            if (force || bs !== this._ctrBtnSig) {
                this._ctrBtnSig = bs;
                setPixelLabel(btn, n ? `CONTRACTS (${n})` : 'CONTRACTS', 'contracts');
                btn.classList.toggle('ct-new', n > 0);
            }
        }
        const trk = document.getElementById('contract-tracker');
        if (!trk) return;
        const list = on ? S.active : [];
        const sig = list.map(c => c.id + ':' + (c.status || '') + ':' + (c.deadline ? Math.ceil(c.deadline - this.elapsedTime) : '')).join('|');
        if (!force && sig === this._ctrTrkSig) return;
        this._ctrTrkSig = sig;
        trk.classList.toggle('off', !list.length);
        trk.textContent = '';
        if (!list.length) return;
        const h = document.createElement('div'); h.className = 'ctk-head'; h.textContent = `CONTRACTS ${list.length}/${CONTRACTS.maxActive}`; h.title = 'Open the CONTRACTS screen';
        trk.appendChild(h);
        for (const c of list) {
            const row = document.createElement('button'); row.type = 'button'; row.className = 'ctk-row'; row.dataset.id = c.id;
            row.style.setProperty('--risk', CONTRACTS.riskColor[c.risk]);
            row.title = `${c.title} — click to centre the camera`;
            const ic = document.createElement('img'); ic.className = 'ctk-ic'; ic.alt = ''; ic.src = uiIconURL(CONTRACT_TYPES[c.type].icon);
            const tx = document.createElement('span'); tx.className = 'ctk-txt';
            const t1 = document.createElement('span'); t1.className = 'ctk-t'; t1.textContent = c.title;
            const t2 = document.createElement('span'); t2.className = 'ctk-s'; t2.textContent = c.status || '';
            tx.append(t1, t2);
            row.append(ic, tx);
            trk.appendChild(row);
        }
    },

    // ================================================================== cheat menu ==============================
    buildContractCheatRow(rows) {
        const row = document.createElement('div');
        row.className = 'cheat-row cheat-contracts';
        row.innerHTML = '<div><span class="set-label">📜 NEW CONTRACT OFFERS</span><span class="set-help">Three new government contracts now (replaces the unanswered offers). Risk tiers still follow game time.</span></div>';
        const b = document.createElement('button');
        b.className = 'cheat-ev-btn'; b.id = 'cheat-ct-go'; b.textContent = 'OFFER';
        b.addEventListener('click', () => { if (this.running) this.newContractBatch(true); });
        row.appendChild(b);
        rows.appendChild(row);
    }
});
