// V15 balance & supply update (owner checklist "Bug Fixes / Small Additions"): slower morale, priced Training Center
// programs, doubled rank buffs, messages archived in the Data Logs, a bigger Cargo Crash reward, 8-minute mutation gaps,
// resting in Barracks Housing, Supply Storage Depots + the Supply Car, the Supply Factory (trucks refill from stored
// supply), squads kept through vehicles / buildings, the halved howitzer blast and the Uranium Core.
//   run:  node tests/v15-balance.mjs   (after npm run build; part of npm test)   V15B_ONLY=2,5 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.V15B_ONLY ? new Set(process.env.V15B_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const H = `
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const stepUntil = (fn, s) => { for (let i = 0; i < s * 20 && !fn(); i++) g.updateSimulation(0.05); return fn(); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const sync = () => g.buildSpatialGrid();
    const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
    const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
    const hq = g.getHqEntity();
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const put = (type, x, y) => { const b = g.createBuilding(type, x, y, true); g.resMarkDirty(); sync(); return b; };
    const clearFoes = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(e => g.removeEntityQuiet(e));
`;

async function run(n, name, body) {
    if (ONLY && !ONLY.has(n)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${n}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g0.paused = true; g0.clearWorldUpdate();
        ${H}
        explore(); g.surgeTimer = 1e9; g.showEndModal = () => {};
        const o = {};
        try {
        ${body}
        } catch (e) { o['scenario ran without throwing: ' + (e && e.stack || e)] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` -> ${JSON.stringify(v)}`));
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------------------------
await run(1, 'Morale drops more slowly / doubled rank buffs', `
    o['panic threshold lowered (15) and shocks halved'] = MOR.panicAt === 15 && MOR.hitShock === 22 && MOR.allyLost === 6 && MOR.fall === 3.5;
    // rank bonuses doubled: Hero HP +116% / damage +124% (were +58% / +62%), aim +5% and morale +8 per rank
    o['Hero HP / damage bonus doubled'] = Math.abs(VET_LEVELS[6].hp - 2.16) < 1e-9 && Math.abs(VET_LEVELS[6].dmg - 2.24) < 1e-9 && VET_LEVELS[0].hp === 1 && VET_LEVELS[0].dmg === 1;
    o['aim / morale per rank doubled'] = VET.accLv === 0.05 && MOR.perRank === 8;
    o['reaction time falls with rank (Hero < 35% of a Recruit)'] = VET_LEVELS[6].react < 0.35 && VET_LEVELS[0].react === 1;
    clearFoes();
    const u = g.createUnit('rifleman', hq.x + 200, hq.y + 120); u.speed = 0; u.holdPosition = true; u.mor = 80;
    g.vetAddXp(u, VET_LEVELS[4].xp);
    o['a Veteran has ×1.70 max HP'] = g.vetOf(u).lv === 5 && Math.abs(u.maxHp / UNIT_DEFS.rifleman.hp - 1.70) < 0.02;
    // a lone recruit in front of 8 walkers: the old numbers broke him in a few seconds, now he holds longer
    const r2 = g.createUnit('rifleman', hq.x - 600, hq.y - 260); r2.speed = 0; r2.holdPosition = true; r2.mor = 70;
    for (let i = 0; i < 8; i++) { const z = g.createZombie('walker', r2.x + 120 + (i % 4) * 12, r2.y - 30 + Math.floor(i / 4) * 40, false); z.speed = 0; z.damage = 0; }
    sync(); g.updateFogOfWar();
    step(6);
    o['a lone soldier facing 8 walkers has not panicked after 6 s'] = !r2.panic;
`);

await run(2, 'Training Center: priced programs, rising cost and time per rank', `
    const b = put('trainingcenter', hq.x + 300, hq.y - 120);
    const std1 = g.trainingCostFor('unit', 1, b), std5 = g.trainingCostFor('unit', 5, b);
    o['higher ranks cost more and take longer'] = std5.s > std1.s * 5 && std5.t > std1.t * 3;
    const drill = g.trainingCostFor('unit', 2, { trnProg: 'drill' }), inten = g.trainingCostFor('unit', 2, { trnProg: 'intensive' }), std = g.trainingCostFor('unit', 2, b);
    o['FIELD DRILL is cheaper but slower, INTENSIVE dearer but faster'] = drill.s < std.s && drill.t > std.t && inten.s > std.s && inten.t < std.t;
    o['vehicles cost more than troops'] = g.trainingCostFor('veh', 1, b).s > std1.s;
    select(b);
    const pk = btn('K');
    o['PROGRAM [K] button shown'] = !!pk && pk.textContent.includes('STANDARD');
    pk.click();
    o['PROGRAM cycles to INTENSIVE'] = b.trnProg === 'intensive' && !!btn('K') && btn('K').textContent.includes('INTENSIVE');
    b.trnProg = 'standard';
    g.scrap = 2500; g.fuel = 1000; g.updateHUDReadouts();
    const u = g.createUnit('rifleman', b.x, b.y + 90); sync();
    const s0 = g.scrap;
    g.trainingAdmit(b, u);
    step(1);
    o['the first rank is paid when it starts'] = !!u.trn && Math.abs((s0 - g.scrap) - std1.s) <= 1;
    o['and takes its time'] = !!u.trn && u.trn.need === std1.t && g.vetOf(u).lv === 1;
    stepUntil(() => g.vetOf(u).lv >= 2, std1.t + 3);
    o['promoted after the rank time'] = g.vetOf(u).lv >= 2;
`);

await run(3, 'Data Logs keep past messages', `
    g.endDialogue && g.endDialogue();
    const n0 = g.dataLogState().msgs.length;
    g.notify({ topic: 'infected', key: 'test_n', title: 'NEW INFECTED SIGHTED', text: 'A test message.' });
    const st = g.dataLogState();
    const rec = st.msgs[st.msgs.length - 1];
    o['a notification is archived'] = st.msgs.length === n0 + 1 && rec.title === 'NEW INFECTED SIGHTED' && rec.content.includes('A test message.') && rec.category === 'msg_infected';
    g.noticePatch('test_n', { outcome: 'CONTAINED' });
    o['an outcome is added to it'] = rec.content.some(p => p === 'OUTCOME: CONTAINED');
    g.archiveDialogueLine({ id: null, i: 0 }, { text: 'Hello, Commander.' }, { name: 'Sgt. Cole', role: 'Sergeant' });
    const tr = st.msgs[st.msgs.length - 1];
    o['a spoken line is archived as a transmission'] = tr.category === 'transmission' && tr.content[0].includes('Hello, Commander.');
    g.openDataLogs();
    const items = document.querySelectorAll('#logs-list .logs-item').length;
    o['the Data Logs list shows them'] = items >= 2 && !document.querySelector('#logs-view .logs-empty');
    g.closeDataLogs();
    const saved = JSON.parse(JSON.stringify(g.serializeGame()));
    o['the archive is saved'] = !!saved.state.dataLogs && Array.isArray(saved.state.dataLogs.msgs) && saved.state.dataLogs.msgs.length === st.msgs.length;
`);

await run(4, 'Cargo Crash reward, 8-minute mutation gaps, artillery blast halved again (contracts update)', `
    o['Cargo Crash salvage raised (1,200–2,000 Scrap, 450–800 Oil)'] = CARGO_CRASH.scrap[0] === 1200 && CARGO_CRASH.scrap[1] === 2000 && CARGO_CRASH.fuel[0] === 450 && CARGO_CRASH.fuel[1] === 800;
    const ats = STRAIN_PLAN.map(p => p.at);
    o['mutations emerge every 8 minutes'] = ats.every((a, i) => a === (i + 1) * 8);
    // owner request (contracts update): "Halve the artillery blast radius" — 76 -> 38 / mortar 50 -> 25
    o['howitzer blast radius halved (76 -> 38)'] = BUILDING_DEFS.artillery.splash === 38;
    const a = put('artillery', hq.x + 260, hq.y + 200);
    o['a new howitzer uses it'] = a.splash === 38;
    a.splash = 76;
    g.migrateLoadedEntities(g.entities);
    o['a save made with the old 76 radius is migrated'] = a.splash === 38;
    a.splash = 57; g.migrateLoadedEntities(g.entities);
    o['…also a save made with the brief 75% value (57)'] = a.splash === 38;
    // the targeting circle shows the real blast (it was a fixed 64 px)
    g.selectedIds = new Set([a.id]); const rt = g.artilleryReticle(a.x, a.y - 600);
    o['the BARRAGE / SALVO targeting circle is the real blast radius (+ dashed scatter)'] = rt.blast === 38 && rt.scatter > 0 && rt.scatter <= 46;
    g.targetingMode = 'artillery_once'; let err = null; try { g.mouseWorld = { x: a.x, y: a.y - 600 }; g.render(); } catch (e) { err = e.message; } g.targetingMode = null;
    o['…and renders without errors'] = err === null ? true : err;
    o['the towed mortar is halved too (50 -> 25) and stays weaker than the howitzer'] = VEHICLE_DEFS.mortar.splash === 25 && VEHICLE_DEFS.mortar.splash < BUILDING_DEFS.artillery.splash;
    const mo = g.createVehicle('mortar', hq.x + 200, hq.y + 260); mo.splash = 50;
    g.migrateLoadedEntities(g.entities);
    o['…a save\\'s old 50 mortar is migrated'] = mo.splash === 25;
    g.removeEntityQuiet(mo);
`);

await run(5, 'Resting in Barracks Housing', `
    clearFoes();
    g.scrap = 2000; g.fuel = 800;
    const b = put('housing', hq.x + 260, hq.y - 160);
    o['housing has room for 30'] = REST.cap === 30 && Array.isArray(b.passengers);
    const us = [];
    for (let i = 0; i < 3; i++) { const u = g.createUnit('rifleman', b.x - 60 + i * 30, b.y + 110); u.hp = u.maxHp * 0.4; u.food = 30; u.mor = 40; us.push(u); }
    sync(); g.updateFogOfWar();
    select(us);
    g.issueRightClickOrder(b.x, b.y, false);
    o['right-click sends them in (rest order)'] = us.every(u => u.state === 'torest');
    stepUntil(() => us.every(u => b.passengers.includes(u)), 20);
    o['they go inside'] = us.every(u => b.passengers.includes(u) && !g.entities.includes(u));
    g.recalcPopulation();
    const pop = g.popUsed;
    o['they still count for Command Pop'] = pop >= 3;
    const sup0 = hq.sup, hp0 = us[0].hp;
    o['AUTO RELEASE is OFF by default (V15 fixes)'] = b.restAuto !== true;
    step(10);
    o['slow healing (~3 HP/s)'] = us[0].hp > hp0 + 20 && us[0].hp < hp0 + 40;
    o['rations eaten'] = us.every(u => u.food > 30);
    o['morale recovers'] = us.every(u => u.mor > 80);
    o['paid in supply points from the network (HQ store)'] = hq.sup < sup0;
    // no supply: no healing / rations
    hq.sup = 0; g._supH = null;
    const hp1 = us[1].hp; us[1].food = 10;
    step(3);
    o['no supply -> no healing, no rations'] = Math.abs(us[1].hp - hp1) < 0.01 && us[1].food === 10 && b._restWhy === 'nosupply';
    // a standing supply car of a train nearby feeds them
    const updT = g.updateTrains; g.updateTrains = () => {};
    const car = g.createBuilding('car_ammo', b.x + 140, b.y, true);
    const tr = { id: 999, cars: [car.id], v: 0 }; g.trains = (g.trains || []).concat([tr]);
    car.category = 'traincar'; car.sup = 5000; car.cargoCapacity = 5000; sync();
    step(3);
    o['…or a standing train\\'s Supply Car within reach'] = car.sup < 5000 && us[1].food > 10;
    g.trains = g.trains.filter(t => t !== tr); g.removeEntityQuiet(car); hq.sup = 20000; g._supH = null; g.updateTrains = updT;
    // owner request (V15 fixes): rested troops idle inside — fed and maintained — and are never kicked out by default
    us.forEach(u => { u.hp = u.maxHp; u.food = 100; u.mor = 100; });
    step(6);
    o['fully rested troops stay inside while AUTO RELEASE is off'] = us.every(u => b.passengers.includes(u));
    us.forEach(u => { u.food = 10; }); step(2);
    o['…and keep being fed there'] = us.every(u => u.food > 10 && b.passengers.includes(u));
    b.restAuto = true;
    stepUntil(() => b.passengers.length === 0, 60);
    o['AUTO RELEASE: rested soldiers walk out'] = b.passengers.length === 0 && us.every(u => g.entities.includes(u) && u.hp >= u.maxHp - 0.5);
    // owner request: a rally point like the Barracks'
    g.selectedIds = new Set([b.id]); g.targetingMode = null;
    const rp = g.evGroundPoint(b.x - 220, b.y + 60, 4);
    g.issueRightClickOrder(rp.x, rp.y);
    o['right-click with the housing block selected sets its RALLY POINT'] = !!b.rallyPoint && Math.hypot(b.rallyPoint.x - rp.x, b.rallyPoint.y - rp.y) < 40;
    b.restAuto = false;
    for (const u of us) { g.removeEntityQuiet(u); u.state = 'idle'; b.passengers.push(u); }
    g.releaseResters(b, b.passengers.slice(), 'manual');
    o['released troops walk to it'] = us.every(u => u.state === 'move' && u.targetPos && Math.hypot(u.targetPos.x - rp.x, u.targetPos.y - rp.y) < 130);
    for (let i = 0; i < 160; i++) g.updateSimulation(0.05);
    o['… and arrive'] = us.every(u => Math.hypot(u.x - rp.x, u.y - rp.y) < 160);
    // a destroyed block lets everybody out
    g.restAdmit(b, us[0]);
    g.killEntity(b, 'zombie');
    o['a destroyed block evacuates its guests'] = g.entities.includes(us[0]);
`);

await run(6, 'Supply Storage Depot, Supply Car, Supply Factory', `
    clearFoes();
    g.scrap = 2800; g.fuel = 1100; g.updateHUDReadouts();
    o['the HQ holds a supply store'] = hq.sup === SUPPLY_ECON.hqStart && g.supplyStoreCap(hq) === SUPPLY_ECON.hqCap;
    o['the ammunition car is now the Supply Car'] = BUILDING_DEFS.car_ammo.name === 'Supply Car';
    // engineer menu offers both buildings
    const eng = g.entities.find(e => e.type === 'engineer' && e.faction === 'player') || g.createUnit('engineer', hq.x + 80, hq.y + 80);
    select(eng);
    const labels = [...document.querySelectorAll('#command-grid .cmd-btn')].map(b => b.textContent);
    o['engineer menu: SUPPLY DEPOT and SUPPLY FACTORY'] = labels.some(l => l.includes('SUPPLY DEPOT')) && labels.some(l => l.includes('SUPPLY FACTORY'));
    const d = put('supplydepot', hq.x + 320, hq.y + 40);
    o['a supply depot is a storage-network node with no Scrap / Oil room'] = g.isStorageNode(d) && g.storageCap(d).scrap === 0 && g.netOfNode(d) === g.netOfNode(hq);
    o['it stores supply'] = d.sup === 0 && g.supplyStoreCap(d) === SUPPLY_ECON.depotCap;
    select(d);
    const up = btn('U');
    o['UPGRADE [U] offered'] = !!up && !up.classList.contains('disabled');
    up.click();
    o['upgraded capacity'] = d.tier === 1 && g.supplyStoreCap(d) === SUPPLY_DEPOT_UPGRADES[0].cap;
    const f = put('supplyfactory', hq.x + 300, hq.y - 120);
    select(f);
    const s0 = g.scrap, f0 = g.fuel;
    o['factory batch buttons'] = !!btn('F') && !!btn('G') && !!btn('B');
    btn('F').click();
    // owner request (V15 fixes): nothing up front — Scrap / Oil drain while the supply trickles out
    const B = SUPPLY_BATCHES.sup_s, inc = { s: 0, f: 0 };
    const dep = g.depositIncome, prod = g.updateResourceProducer;
    g.depositIncome = () => {}; g.updateResourceProducer = () => {};   // no other income while measuring
    o['queueing a batch pays nothing up front'] = f.queue.length === 1 && Math.abs(s0 - g.scrap) < 0.01 && Math.abs(f0 - g.fuel) < 0.01;
    step(B.buildTime / 2);
    const halfS = s0 - g.scrap, halfF = f0 - g.fuel, halfMade = f.sup;
    o['half-way: about half the price paid (' + halfS.toFixed(1) + ' / ' + B.scrap + ' Scrap, ' + halfF.toFixed(1) + ' / ' + B.fuel + ' Oil)'] = Math.abs(halfS - B.scrap / 2) <= B.scrap * 0.05 && Math.abs(halfF - B.fuel / 2) <= B.fuel * 0.05;
    o['…and about half the supply made (' + Math.round(halfMade) + ')'] = Math.abs(halfMade - B.amount / 2) <= B.amount * 0.05;
    step(B.buildTime / 2 + 1);
    o['at the end: exactly the batch price paid'] = Math.abs((s0 - g.scrap) - B.scrap) <= 0.5 && Math.abs((f0 - g.fuel) - B.fuel) <= 0.5;
    o['…and exactly the batch amount made'] = f.queue.length === 0 && Math.round(f.sup) === B.amount;
    // short of Scrap: production pauses, nothing made for free
    const keepS = g.scrap; g.scrap = 0; g.updateHUDReadouts();
    g.queueSupplyBatch(f, 'sup_s');
    const fs0 = f.sup; step(3);
    o['no Scrap in the network -> production pauses (no free supply)'] = f.sup === fs0 && f.queue.length === 1 && f._supWhy === 'funds' && f.queue[0].progress < 0.01;
    g.scrap = keepS; g.updateHUDReadouts(); step(2);
    o['…and resumes when Scrap is back'] = f.queue[0].progress > 1 && f.sup > fs0;
    // cancel: the supply made is kept, nothing refunded (the rest was never paid)
    const s1 = g.scrap, made1 = f.sup;
    g.cancelQueuedProduction(f, 0);
    o['cancel keeps the supply made, refunds nothing'] = f.queue.length === 0 && Math.abs(g.scrap - s1) < 0.01 && f.sup === made1;
    // a batch from an older save (prepaid) is produced without paying again; a cancel refunds the share not made
    f.queue.push({ unitType: 'sup_m', isSupply: true, progress: 0, totalTime: SUPPLY_BATCHES.sup_m.buildTime });
    const s3b = g.scrap; step(5);
    o['an older save\\'s prepaid batch is not charged again'] = Math.abs(g.scrap - s3b) < 0.01 && f.queue[0].made > 0;
    const leftShare = 1 - f.queue[0].made / SUPPLY_BATCHES.sup_m.amount, s4b = g.scrap;
    g.cancelQueuedProduction(f, 0);
    o['…and its cancel refunds the share not made'] = Math.abs((g.scrap - s4b) - Math.floor(SUPPLY_BATCHES.sup_m.scrap * leftShare)) <= 1;
    g.depositIncome = dep; g.updateResourceProducer = prod;
    // a full factory pours into the network's depots
    f.sup = SUPPLY_ECON.factoryCap; d.sup = 0;
    step(3);
    o['a full factory pours into the supply depot'] = d.sup > 0 && f.sup < SUPPLY_ECON.factoryCap;
    // waits when there is no room anywhere
    f.sup = SUPPLY_ECON.factoryCap; d.sup = g.supplyStoreCap(d); hq.sup = SUPPLY_ECON.hqCap; g.infiniteResources = true;
    g.queueSupplyBatch(f, 'sup_s'); g.infiniteResources = false;
    step(SUPPLY_BATCHES.sup_s.buildTime + 2);
    o['production waits while every store is full'] = f.queue.length === 1 && f._supWhy === 'full';
    f.queue = [];
    // trucks refill from stored supply, free
    const tr = g.createVehicle('supplytruck', d.x + 60, d.y + 70); tr.sup = 0; sync();
    const s2 = g.scrap, f2 = g.fuel, dsup = d.sup;
    g.refillSupplyVehicle(tr);
    o['a truck refills at a supply depot without spending Scrap / Oil'] = tr.sup === tr.cargoCapacity && g.scrap === s2 && g.fuel === f2 && d.sup === dsup - tr.cargoCapacity;
    // no store nearby -> no refill
    const far = g.createVehicle('supplytruck', hq.x - 2000, hq.y - 1400); far.sup = 0;
    o['far from every store: no refill'] = g.refillSupplyVehicle(far, true) === null && far.sup === 0;
    // the HQ never converts Scrap into supply any more
    const near = g.createVehicle('supplytruck', hq.x + 120, hq.y + 60); near.sup = 0; hq.sup = 1000; d.sup = 0; f.sup = 0; sync();
    const s3 = g.scrap;
    g.refillSupplyVehicle(near);
    o['the HQ refill only hands out stored supply (no Scrap spent)'] = near.sup === 1000 && hq.sup === 0 && g.scrap === s3;
    // automatic restock next to a store
    near.sup = 0; d.sup = 20000; g._supH = null;
    near.x = d.x + 80; near.y = d.y + 40; sync();
    step(3);
    o['automatic restock next to a supply depot'] = near.sup > 0;
    // rail: a Supply Car loads from the manager's network, never buys
    const mgr = put('stationmgr', hq.x - 200, hq.y + 160); mgr.sup = 0; mgr.cargoCapacity = RAIL.mgrAmmoCap;
    const car = put('car_ammo', hq.x - 260, hq.y + 160); car.sup = 0; car.cargoCapacity = 3000;
    d.sup = 10000; hq.sup = 0; g._supH = null;
    const s4 = g.scrap, why = [];
    g.railAmmoLoad(car, mgr, 10, why);
    o['a Supply Car loads the network\\'s stored supply'] = car.sup > 0 && d.sup < 10000 && g.scrap === s4;
    d.sup = 0; car.sup = 0; g._supH = null;
    const why2 = [];
    g.railAmmoLoad(car, mgr, 1, why2);
    o['nothing stored -> nothing loaded (never bought)'] = car.sup === 0 && why2.some(w => w.includes('NO SUPPLY'));
    // destroyed depot loses its supply, dismantled moves it
    d.sup = 5000; hq.sup = 0; f.sup = 0; g._supH = null;
    g.finishDismantle([d.id]);
    o['a dismantled supply depot moves its supply into the network'] = hq.sup > 0 || JSON.stringify({ hq: hq.sup, d: d.sup, r: radio.slice(-3), rm: d._removed });
    // older saves: the HQ gets its stock once
    delete hq.supV; hq.sup = undefined;
    g.migrateLoadedEntities(g.entities);
    o['an older save\\'s HQ gets its supply store'] = hq.sup === SUPPLY_ECON.hqStart && hq.supV === 1;
`);

await run(7, 'Squads survive vehicles and buildings', `
    clearFoes();
    const a = g.createUnit('rifleman', hq.x + 150, hq.y + 150), b = g.createUnit('rifleman', hq.x + 170, hq.y + 150);
    const h = g.createVehicle('humvee', hq.x + 220, hq.y + 190); h.passengers = [];
    sync();
    g.controlGroups = {};
    select([a, b]); g.assignControlGroup(4, false);
    // a boards the Humvee
    g.removeEntityQuiet(a); a._removed = true; h.passengers.push(a);
    step(1);
    g.groupSlots(); g.selectControlGroup(4); g.renderControlGroupsBar();
    o['aboard: still in the squad'] = g.controlGroups[4].includes(a.id);
    g.unloadVehiclePassengers(h);
    g.selectControlGroup(4);
    o['after unloading the squad selects him again'] = g.selectedIds.has(a.id) && g.selectedIds.has(b.id);
    // resting in Barracks Housing
    const hs = put('housing', hq.x + 300, hq.y - 140);
    g.restAdmit(hs, b);
    step(1); g.groupSlots();
    o['resting: still in the squad'] = g.controlGroups[4].includes(b.id);
    g.releaseResters(hs, hs.passengers.slice(), 'manual');
    g.selectControlGroup(4);
    o['after resting he is selected with his squad'] = g.selectedIds.has(b.id);
    // a dead member does leave
    g.killEntity(a, 'merc'); step(0.5); g.groupSlots();
    o['a dead member is dropped'] = !g.controlGroups[4].includes(a.id);
`);

await run(8, 'Uranium Cores and the atomic payload', `
    const cores = g.specialItems.filter(r => r.type === 'uranium_core');
    o['two Uranium Cores per world'] = cores.length === 2 && g.uraniumPlaced.north && g.uraniumPlaced.lab;
    const north = cores.find(r => r.spot === 'north'), lab = cores.find(r => r.spot === 'lab');
    o['one in the north of the city (not on the island)'] = !!north && !g.inNjSector(north.x, north.y) && north.y < hq.y - 3000;
    const L = g.njLayout().lab;
    o['one around the New Jersey laboratory'] = !!lab && g.inNjSector(lab.x, lab.y) && Math.hypot(lab.x - (L.c + L.w / 2) * T, lab.y - (L.r + L.h / 2) * T) < (Math.max(L.w, L.h) / 2 + 12) * T;
    o['atomic bombs keep their 6,000 Scrap / 3,000 Oil price AND need a core (owner follow-up)'] = BOMB_PAYLOADS.atomic.scrap === 6000 && BOMB_PAYLOADS.atomic.fuel === 3000 && BOMB_PAYLOADS.atomic.core === 'uranium_core';
    // an Airbase with a Bomber switched to the atomic payload
    g.scrap = 2800; g.fuel = 1100; g.cheats.instantBuild = true;
    const ab = put('airbase', hq.x + 360, hq.y - 40);
    const bm = g.createVehicle('bomber', ab.x, ab.y); g.removeEntityQuiet(bm); ab.storedPlanes.push(bm);
    g.initBomber(bm); bm.payload = 'atomic'; bm.ammoMax.bombs = 1; bm.ammo.bombs = 0;
    o['no core in HQ storage -> no atomic load'] = g.bomberStartLoad(ab, bm) === false && radio.some(m => m.includes('URANIUM CORE'));
    // store the northern core at HQ
    g.consumeItem(north); const rec = g.createSpecialItem('uranium_core'); rec.state = 'hq'; g.hqItems.push(rec.id);
    o['one core in storage'] = g.uraniumCoresInHq().length === 1;
    g.scrap = 2800; g.fuel = 1100;
    o['a core without the 6,000 / 3,000 -> no atomic load, the core stays in storage'] = g.bomberStartLoad(ab, bm) === false && g.uraniumCoresInHq().length === 1 && !bm.plJob;
    g.scrap = 20000; g.fuel = 9000;
    const s0 = g.scrap, f0 = g.fuel;
    o['loading takes the core AND 6,000 Scrap / 3,000 Oil'] = g.bomberStartLoad(ab, bm) === true && g.uraniumCoresInHq().length === 0 && s0 - g.scrap === 6000 && f0 - g.fuel === 3000;
    // old saves get their cores on load
    g.specialItems = g.specialItems.filter(r => r.type !== 'uranium_core'); g.uraniumPlaced = undefined;
    g.placeUraniumCores();
    o['placeUraniumCores restores both for a save without them'] = g.specialItems.filter(r => r.type === 'uranium_core').length === 2;
`);

// owner request (V15 fixes)
await run(9, 'Humvee crew never starves; the Field Commander starts as a Veteran', `
    clearFoes();
    g.settings.hunger = true;
    const h = g.createVehicle('humvee', hq.x + 220, hq.y - 160);
    const crew = h.passengers[0];
    crew.food = 0; crew.starveTimer = STARVE_DEATH_TIME - 5;
    const w = g.createUnit('rifleman', hq.x + 220, hq.y - 120); g.removeEntityQuiet(w); w.food = 50; h.passengers.push(w);
    sync(); step(STARVE_DEATH_TIME);
    o['a starving soldier inside a Humvee does not die'] = h.passengers.includes(crew) && crew.hp > 0;
    o['…and his hunger does not drain while aboard'] = w.food === 50;
    const t = g.createVehicle('mrap', hq.x + 300, hq.y - 160); t.passengers = [];
    const r = g.createUnit('rifleman', hq.x + 300, hq.y - 120); g.removeEntityQuiet(r); r.food = 50; t.passengers.push(r);
    sync(); step(3);
    o['other vehicles are unchanged (passengers still get hungry)'] = r.food < 50;
    g.removeEntityQuiet(h); g.removeEntityQuiet(t);
    const c = g.createUnit('commander', hq.x + 120, hq.y + 120);
    o['a new Field Commander is rank 5 (Veteran)'] = g.vetOf(c).lv === 5 && g.vetOf(c).xp >= VET_LEVELS[4].xp;
    o['…with the Veteran HP multiplier, at full health'] = c.maxHp === Math.round(Math.round(UNIT_DEFS.commander.hp * (g.upgrades.armor ? 1.25 : 1)) * VET_LEVELS[4].hp) && c.hp === c.maxHp;
    const rf = g.createUnit('rifleman', hq.x + 140, hq.y + 120);
    o['ordinary soldiers still start as Recruits'] = g.vetOf(rf).lv === 1;
    c.vet = { xp: 0, lv: 1, hm: 1, acc: 0.8, react: 0.5 }; c.maxHp = c.hp = UNIT_DEFS.commander.hp;
    g.migrateLoadedEntities(g.entities);
    o['a commander from an older save is raised to Veteran on load'] = c.vet.lv === 5 && c.maxHp > UNIT_DEFS.commander.hp;
    const hc = g.createUnit('commander', hq.x + 160, hq.y + 120); g.vetAddXp(hc, 400); const hcLv = hc.vet.lv;
    g.migrateLoadedEntities(g.entities);
    o['…one already above Veteran keeps his rank'] = hcLv > 5 && hc.vet.lv === hcLv;
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V15 BALANCE CHECKS PASSED');
process.exit(failed ? 1 : 0);
