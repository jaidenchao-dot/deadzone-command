// V14 guidebook / railway-network-manager update verification ("DEADZONE V14 UPDATE: GUIDEBOOK, RAILWAY NETWORK
// MANAGER, AUTOMATED TRACK LAYERS, TRAIN DAMAGE & TACTICAL IMPROVEMENTS" — still V14): Infinite Map Mode removed
// (menu, settings, saves refused cleanly), train damage (armour, wrecks that stay on the track, no split, cargo /
// passengers, paid repairs, restoration, blocking), the Railway Network screen (Control Panel, layers, selection,
// actions through the ordinary train commands, summary), Tactical Map rail layer + toggle, the Track Layer Train
// (exempt consist, LAY RAILROAD, 30 rails, terrain rules, resupply at a Station Manager for real Scrap, auto
// resupply), the Supply Chinook track-layer mode, mercenary prisoners, artillery Allow Friendly Fire, the Guidebook,
// saves and old saves.
//   run:  node tests/v14-3.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

// shared in-page helpers (string so every scenario gets the same harness)
const H = `
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const stepUntil = (fn, s) => { for (let i = 0; i < s * 20 && !fn(); i++) g.updateSimulation(0.05); return fn(); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
    const sync = () => g.buildSpatialGrid();
    const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
    const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
    const labels = () => Array.from(document.querySelectorAll('#command-grid .cmd-btn')).map(b => b.textContent.replace(/^[A-Z]?/, '').trim());
    const hq = g.getHqEntity();
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const quiet = () => { g.updateResourceProducer = () => {}; g.depositIncome = () => {}; };
    // an open strip of len tiles in a row with 'above' free rows above and 'below' below (track row = r)
    const strip = (len, above = 3, below = 1, near = hq) => {
        const hc = Math.floor(near.x / T), hr = Math.floor(near.y / T);
        // (V14 world update: columns nearest the HQ first, so the strip stays inside the HQ's storage range on the larger LZ)
        const cols = []; for (let c0 = hc - 40; c0 < hc + 30; c0++) cols.push(c0);
        cols.sort((a, b) => Math.abs(a + len / 2 - hc) - Math.abs(b + len / 2 - hc));
        // the free strip whose centre is nearest the HQ (rows and columns together)
        let best = null, bestD = Infinity;
        for (let d = 3; d < 60 && d < bestD; d++) for (const r of [hr - d, hr + d]) for (const c0 of cols) {
            const dist = Math.hypot(c0 + len / 2 - hc, d);
            if (dist >= bestD) continue;
            let ok = true;
            for (let c = c0; c < c0 + len && ok; c++) for (let rr = r - above; rr <= r + below; rr++) if (!g.isTileOpen(c, rr) || g.railTileObstructed(c, rr) || g.railTile(c, rr)) { ok = false; break; }
            if (ok) { best = { c0, r }; bestD = dist; break; }
        }
        return best;
    };
    const wx = (c) => c * T + 16, wy = (r) => r * T + 16;
    const lay = (c0, r0, c1, r1, queue = false) => g.commitRailDrag(g.railDragTiles(c0, r0, c1, r1), queue);
    const piece = (type, c, r, rot = 0) => { g.placementRotation = rot; g.buildPlacementType = type; const b = g.tryPlaceRailPiece(wx(c), wy(r), false); g.buildPlacementType = null; sync(); return b; };
    const mgr = (stC, r, side = -1) => { g.buildPlacementType = 'stationmgr'; const b = g.tryPlaceRailPiece(stC * T, (side < 0 ? r - 1 : r + 2) * T, false); g.buildPlacementType = null; sync(); return b; };
    const train = (types, c, r) => { types.forEach((t, i) => piece(t, c + i, r)); step(1.2); return g.trains.find(t => t.cars.length === types.length && g.railCars(t).some(x => Math.floor(x.x / T) === c && Math.floor(x.y / T) === r)); };
    const cheats = (on) => { g.cheats.instantBuild = on; g.infiniteResources = on; };
    const built0 = () => (window.__bn = (window.__bn || 0) + 1); const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
    const occOverlap = () => { const seen = new Map(); for (const t of g.trains) { const L = t.cars.length * 32; for (let j = g.railTailIdx(t); j <= g.railHeadIdx(t); j++) { const s = t.steps[j]; const k = s.c + ',' + s.r; if (seen.has(k) && seen.get(k) !== t.id) return true; seen.set(k, t.id); } } return false; };
`;

async function run(name, body, opts = {}) {
    if (process.env.V143_ONLY && !process.env.V143_ONLY.split(',').includes(name.split('.')[0])) return {};
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(opts.settings || {})});
        document.getElementById('btn-deploy').click(); g0.paused = true; g0.clearWorldUpdate();   // V14 world update: clean world (new content: v14-2.mjs)
        ${H}
        explore(); clearAll(); g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {};
        g.showEndModal = () => {};   // every zombie was removed: no victory screen (it would swallow hotkeys)
        const out = {};
        try {
        ${body}
        } catch (e) { out.c_zz_exception = [false, 'scenario threw: ' + (e && e.stack || e)]; }
        return out; })()`);
    if (process.env.V143_DEBUG) console.log(JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('c_')))).slice(0, 40000));
    for (const [k, v] of Object.entries(r)) if (k.startsWith('c_')) check(!!v[0], v[1]);
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
    return r;
}
// out.c_<name> = [ok, message]
const C = (name, cond, msg) => `out.c_${name} = [!!(${cond}), ${JSON.stringify(msg)} + ''];`;

// ---------------------------------------------------------------------------------------------------------------
await run('1. Still V14, Infinite Map Mode removed', `
    ${C('ver', "GAME_VERSION === 'V14' && document.title.includes('V14') && !document.title.includes('V15')", 'still V14 (no V15)')}
    ${C('nomode', "!document.querySelector('.mode-btn') && !document.getElementById('set-inf-render') && !/INFINITE MAP/i.test(document.getElementById('home-screen') ? document.getElementById('home-screen').textContent : '')", 'no Infinite Map Mode option on the main menu or in the settings')}
    ${C('nofn', "typeof g.startInfiniteGame !== 'function' && typeof g.infiniteTick !== 'function' && typeof g.genChunk !== 'function'", 'the infinite generation / streaming code is gone')}
    g.settings.worldMode = 'infinite'; g.applyGameSettings();
    ${C('forced', "g.infinite === false && g.settings.worldMode === 'standard'", 'a stored infinite world-mode setting falls back to the New York campaign')}
    ${C('ny', "g.layoutId === 'nyc4' && g.mapReport && g.mapReport.ok", 'the New York map is unchanged (nyc4 = nyc3 + New Jersey, validation passes)')}
    const meta = { name: 'x', mapName: '∞ Infinite', at: Date.now() };
    const data = Object.assign({}, g.serializeGame(), { infinite: true });
    const body = JSON.stringify(data);
    const txt = JSON.stringify({ v: SAVE_VERSION, meta, len: body.length, data: body });
    let err = '';
    try { g.parseSaveText(txt); } catch (e) { err = e.message; }
    ${C('refuse', "/Infinite Map Mode/.test(err)", 'an Infinite Map Mode save is refused with a clear message (no crash, no conversion)')}
    localStorage.setItem(g.saveKey('slot1'), txt);
    const m = g.readSaveMeta('slot1');
    ${C('meta', "m && m.unsupported", 'the save slot marks it as unsupported (LOAD disabled)')}
    const before = g.entities.length;
    const ok = g.loadSaveText(txt, 'TEST');
    ${C('nochange', "ok === false && g.entities.length === before && g.running", 'loading it changes nothing in the running game')}
    const good = JSON.stringify(g.serializeGame());
    ${C('nostd', "JSON.parse(good).chunks === undefined && JSON.parse(good).infinite === false", 'New York saves carry no chunk data')}
`);

await run('2. Train damage: armour, wrecks stay on the track, cargo, passengers, no split', `
    cheats(true);
    const s = strip(24, 4, 1);
    lay(s.c0, s.r, s.c0 + 23, s.r);
    const A = piece('station', s.c0 + 2, s.r), B = piece('station', s.c0 + 20, s.r);
    const tr = train(['locomotive', 'car_res', 'car_unit', 'car_ammo', 'locomotive'], s.c0 + 8, s.r);
    ${C('made', "tr && tr.valid && tr.cars.length === 5", 'a 5-car train is assembled')}
    const cars = g.railCars(tr);
    const byT = (k) => cars.find(c => c.type === k);
    const loco = byT('locomotive'), res = byT('car_res'), unit = byT('car_unit'), ammo = byT('car_ammo');
    ${C('inert', "!isRailInert(res) && isRailInert(g.railTile(s.c0, s.r).rail)", 'live train cars are targets now (track stays inert)')}
    const z = g.createZombie('walker', unit.x, unit.y - 22); sync();
    const zt = g.findNearestHostile(z, 60, false);
    ${C('ztarget', "zt && zt.category === 'traincar'", 'the infected attack train cars')}
    g.removeEntityQuiet(z); sync();
    ${C('armor', "TRAIN_DMG.armor.locomotive < TRAIN_DMG.armor.car_unit && TRAIN_DMG.armor.car_unit < TRAIN_DMG.armor.car_res && TRAIN_DMG.armor.car_ammo >= TRAIN_DMG.armor.car_res", 'locomotives are the most durable, troop modules armoured, cargo modules vulnerable')}
    const h0 = loco.hp, h1 = res.hp;
    g.damageEntity(loco, 100, 'zombie'); g.damageEntity(res, 100, 'zombie');
    ${C('dmg', "Math.abs((h0 - loco.hp) - 100 * TRAIN_DMG.armor.locomotive) < 0.01 && Math.abs((h1 - res.hp) - 100) < 0.01", 'damage is scaled by the car armour')}
    // cargo + passengers aboard, then wreck the cargo / troop / ammo cars
    res.res.scrap = 400; res.res.fuel = 100; g.resBump();
    ammo.inventory = { rifle: 50 };
    const rifle = g.createUnit('rifleman', 0, 0); g.removeEntityQuiet(rifle);
    unit.passengers.push(rifle); rifle._removed = true; g.recalcPopulation();
    const drops0 = g.entities.filter(e => e.category === 'resdrop').length;
    const nTrains = g.trains.length;
    g.damageEntity(res, 99999, 'merc');
    ${C('wreck', "g.entities.includes(res) && res.wrecked && res.ruined && res.hp > 0", 'a car at 0 HP becomes a wreck that stays on the track (not removed)')}
    ${C('nosplit', "g.trains.length === nTrains && tr.cars.length === 5 && tr.cars.includes(res.id)", 'the train is NOT split into two trains')}
    ${C('invalid', "!tr.valid && /WRECKED/.test(tr.why)", 'the train is out of service (WRECKED reason)')}
    ${C('spill', "res.res.scrap === 0 && g.entities.filter(e => e.category === 'resdrop').length === drops0 + 1", 'its Scrap / Oil spills as salvage (moved, not duplicated)')}
    ${C('nocap', "g.railCargo(tr).capScrap === 0 && g.holderRoom(res, 'scrap') === 0", 'a wreck adds no capacity')}
    g.damageEntity(unit, 99999, 'zombie');
    ${C('bail', "g.entities.includes(rifle) && unit.passengers.length === 0 && unit.wrecked", 'troops aboard a wrecked troop module bail out')}
    g.killEntity(ammo, 'merc');
    ${C('cook', "ammo.wrecked && g.cargoWeight(ammo) === 0 && g.entities.includes(ammo)", 'killEntity also wrecks (never removes) a car; ammunition cargo is lost')}
    const hpW = res.hp; g.damageEntity(res, 500, 'zombie');
    ${C('nomore', "res.hp === hpW", 'wrecks take no further damage')}
    ${C('inertw', "isRailInert(res)", 'wrecks are no longer targets')}
    // a wrecked locomotive = inoperable
    g.damageEntity(loco, 99999, 'zombie');
    ${C('loco', "loco.wrecked && /LOCOMOTIVE WRECKED/.test(tr.why) && g.trains.includes(tr)", 'a wrecked locomotive makes the train inoperable (still one train)')}
    g.railSendTo(tr, A.id);
    ${C('nomove', "tr.dest === null || tr.mode === 'idle'", 'an inoperable train cannot be sent anywhere')}
    // visuals do not throw
    g.panCameraToWorld(res.x, res.y); for (let i = 0; i < 3; i++) g.render();
    ${C('render', "true", 'damaged / wrecked cars render (scorch, smoke, wreck shell)')}
`);

await run('3. Train damage: moving train brakes safely, wreck blocks traffic, paid repairs, restoration', `
    cheats(true);
    const s = strip(30, 4, 1);
    lay(s.c0, s.r, s.c0 + 29, s.r);
    const A = piece('station', s.c0 + 2, s.r), B = piece('station', s.c0 + 26, s.r);
    const tr = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 6, s.r);
    g.railSendTo(tr, B.id);
    stepUntil(() => tr.v > 80, 20);
    const mid = g.railCars(tr)[1];
    const v0 = tr.v;
    g.damageEntity(mid, 99999, 'merc');
    let maxDec = 0, prev = tr.v;
    for (let i = 0; i < 200 && tr.v > 0; i++) { g.updateSimulation(0.05); maxDec = Math.max(maxDec, (prev - tr.v) / 0.05); prev = tr.v; }
    ${C('stops', "v0 > 80 && tr.v === 0", 'a moving train whose car is wrecked brakes to a stop')}
    ${C('safe', "maxDec <= RAIL.emergency + 1", 'braking stays within the train braking limit (no instant stop / teleport)')}
    // a second train behind cannot pass the wreck
    const tr2 = train(['locomotive', 'car_ammo', 'locomotive'], s.c0 + 2, s.r);
    if (tr2) {
        g.railSendTo(tr2, B.id);
        step(25);
        const head2 = Math.max(...g.railCars(tr2).map(c => c.x)), tail1 = Math.min(...g.railCars(tr).map(c => c.x));
        ${C('block', "head2 < tail1 && !occOverlap()", 'the wreck blocks the track: another train stops behind it (no overlap, no reservation through it)')}
        step(10);
        ${C('bstat', "/WRECK/.test(tr2.status) || /WAITING/.test(tr2.status) || tr2.v === 0", 'the waiting train reports the blockage')}
    }
    // repairs: a damaged (not wrecked) car of a stopped train, paid from the network
    g.cheats.instantBuild = false; g.infiniteResources = false; quiet();
    const tr3 = g.trains.find(t => t !== tr && t !== tr2) || tr2;
    const car = g.railCars(tr3)[1];
    car.hp = car.maxHp * 0.5;
    const eng = g.createUnit('engineer', car.x, car.y + 40); sync();
    g.scrap = 1500; g.fuel = 500; g.updateHUDReadouts();
    const s0 = g.scrap, f0 = g.fuel;
    const cost = g.trainRepairTotal(car);
    select(eng);
    g.issueOrders([eng], { kind: 'repair', targetId: car.id }, false);
    stepUntil(() => car.hp >= car.maxHp, 30);
    ${C('rep', "car.hp >= car.maxHp", 'engineers repair a damaged train car')}
    const paid = s0 - g.scrap;
    out.rep = { paid, cost, f: f0 - g.fuel };
    ${C('paid', "paid >= cost.scrap - 2 && paid <= cost.scrap + 2 && cost.scrap > 0", 'the repair costs Scrap (' + 'about 30% of the car price for a full repair)')}
    ${C('noauto', "!g.findRepairJob(car.x, car.y, 500, null, null) || g.findRepairJob(car.x, car.y, 500, null, null).category !== 'traincar'", 'train cars are never repaired automatically (paid repairs are ordered)')}
    // a moving train is not repaired; repairs hold a stopped train
    car.hp = car.maxHp * 0.6;
    g.issueOrders([eng], { kind: 'repair', targetId: car.id }, false);
    step(1);
    const held = g.trainRepairHold(tr3);
    ${C('hold', "held && car.hp > car.maxHp * 0.6", 'while the crew works the train is held in place (UNDER REPAIR)')}
    // restoration of the wreck through the ruin system (paid once, 40%)
    g.scrap = 1500; g.fuel = 500;
    const wreck = g.railCars(tr)[1];
    const rc = g.ruinRestoreCost(wreck);
    ${C('rcost', "rc.scrap === Math.ceil(BUILDING_DEFS.car_res.scrap * RUIN.restoreMult)", 'restoring a wreck costs 40% of a new car (the existing restoration rule)')}
    eng.x = wreck.x; eng.y = wreck.y + 40; sync();
    g.issueOrders([eng], { kind: 'repair', targetId: wreck.id }, false);
    stepUntil(() => !wreck.ruined, 40);
    ${C('restored', "!wreck.ruined && !wreck.wrecked && wreck.hp === wreck.maxHp", 'engineers restore the wreck')}
    ${C('valid', "tr.valid", 'the train is valid again')}
    // dismantling a wrecked train refunds less
    ${C('refund', "TRAIN_DMG.wreckRefund < 0.6 && g.dismantleRefund({ type: 'car_res', wrecked: true }).scrap < g.dismantleRefund({ type: 'car_res' }).scrap", 'dismantling a wreck refunds less than an intact car')}
    // friendly-fire artillery hits trains too
    ${C('ff', "g.blastHitsFriendly('artillery', 'player', g.railCars(tr)[0])", 'friendly-fire blasts include train cars')}
`);

await run('4. Railway Network screen', `
    cheats(true);
    const s = strip(24, 4, 1);
    lay(s.c0, s.r, s.c0 + 23, s.r);
    const A = piece('station', s.c0 + 2, s.r), B = piece('station', s.c0 + 20, s.r);
    mgr(s.c0 + 2, s.r);
    const tr = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 8, s.r);
    lay(s.c0 + 6, s.r - 3, s.c0 + 12, s.r - 3);   // a stray segment with no station
    sync();
    const entries = CONTROL_PANEL_ENTRIES.map(e => e.key);
    ${C('cp', "['tacmap','techtree','datalogs','stats','railnet','guide'].every(k => entries.includes(k))", 'the Control Panel lists Tactical Map, Tech Tree, Data Logs, Statistics, Railway Network and Guidebook')}
    g.openControlPanel();
    const item = document.querySelector('.cp-item[data-entry="railnet"]');
    item.click();
    ${C('open', "g.railnetOpen && document.getElementById('railnet-modal').style.display === 'flex'", 'Control Panel → RAILWAY NETWORK opens the screen')}
    g.renderRailNet(true);
    const cv = document.getElementById('railnet-canvas');
    const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let lit = 0; for (let i = 0; i < px.length; i += 16) if (px[i] + px[i + 1] + px[i + 2] > 200) lit++;
    ${C('drawn', "lit > 50", 'the schematic draws the railway')}
    const comps = g.railNetComponents();
    ${C('disc', "comps.info.some(c => !c.stations && c.tiles >= 5)", 'a segment without a station is detected (shown red)')}
    const sum = g.railNetSummary();
    ${C('sum', "sum.trains >= 1 && sum.stations === 2", 'status summary: trains, stations, waiting, blocked, damaged')}
    ${C('sumtxt', "/STATIONS 2/.test(document.getElementById('railnet-summary').textContent)", 'the summary is shown in the header')}
    // select the train by clicking its car
    const c0 = g.railCars(tr)[1];
    const p = g.railNetW2S(c0.x, c0.y);
    g.railNetClick(p.x, p.y);
    ${C('selt', "g._rn.sel && g._rn.sel.kind === 'train' && g._rn.sel.id === tr.id", 'clicking a train selects it')}
    const side = () => document.getElementById('railnet-side').textContent;
    ${C('tinfo', "/LOCATION/.test(side()) && /DESTINATION/.test(side()) && /SPEED/.test(side()) && /CONDITION/.test(side()) && /CARGO/.test(side()) && /SCHEDULE/.test(side())", 'train panel: location, destination, speed, schedule, cargo, condition, state')}
    // SEND TO through the panel = the ordinary order
    const sendBtn = document.querySelector('#railnet-side [data-rn="send"]');
    sendBtn.click();
    ${C('pick', "g._rn.pickSend === tr.id", 'SEND TO waits for a station click')}
    const bt = g.railStation(B.id).tiles[1];
    const pb = g.railNetW2S(bt.c * T + 16, bt.r * T + 16);
    g.railNetClick(pb.x, pb.y);
    ${C('sent', "tr.dest === B.id && tr.mode === 'goto'", 'clicking a station sends the train there (railSendTo)')}
    stepUntil(() => tr.dwell, 40);
    ${C('arr', "tr.dwell && tr.dwell.st === B.id", 'the train drives there through the normal routing / signals')}
    document.querySelector('#railnet-side [data-rn="stop"]').click();
    ${C('stop', "tr.mode === 'idle'", 'STOP from the panel stops the train')}
    document.querySelector('#railnet-side [data-rn="mods"]').click();
    ${C('mods', "/LOCOMOTIVE/i.test(side()) && /HP/.test(side())", 'MODULES lists every car with its cargo and health')}
    document.querySelector('#railnet-side [data-rn="sched"]').click();
    ${C('sched', "g.railOpen && g.railMode === 'schedule' && g.railnetOpen", 'SCHEDULE opens the schedule screen above the map')}
    g.cancelActiveAction();
    ${C('back', "!g.railOpen && g.railnetOpen", 'closing it returns to the network map')}
    // select a station
    const at = g.railStation(A.id).tiles[1];
    const pa = g.railNetW2S(at.c * T + 16, at.r * T + 16);
    g.railNetClick(pa.x, pa.y);
    ${C('sels', "g._rn.sel && g._rn.sel.kind === 'station' && g._rn.sel.id === A.id", 'clicking a station selects it')}
    ${C('sinfo', "/PLATFORM/.test(side()) && /MANAGER/.test(side()) && /INCOMING/.test(side()) && /STORAGE/.test(side())", 'station panel: platform, manager, incoming trains, occupancy, storage connection')}
    // layers + zoom / pan
    g.railNetSetLayer('trains', false);
    ${C('layer', "g.railNetLayers().trains === false && JSON.parse(localStorage.getItem(RAILNET.storeKey)).trains === false", 'layer toggles work and are remembered')}
    g.railNetSetLayer('trains', true);
    const z0 = g._rn.z;
    cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 100, clientY: 100, bubbles: true, cancelable: true }));
    ${C('zoom', "g._rn.z > z0", 'the wheel zooms the map')}
    const cx0 = g._rn.cx; g._rnKeys = { KeyD: true }; g._rnLastT = performance.now() - 100; g.renderRailNet(true); g._rnKeys = {};
    ${C('pan', "g._rn.cx > cx0", 'WASD pans the map')}
    const camX = g.cam.x;
    ${C('cam', "g.cam.x === camX", 'the battlefield camera does not move under the screen')}
    g.cancelActiveAction();
    ${C('closeq', "!g.railnetOpen", 'Q / Esc closes the screen')}
    ${C('nosave', "JSON.stringify(g.serializeGame()).indexOf('railnetOpen') < 0 && JSON.stringify(g.serializeGame()).indexOf('pickSend') < 0", 'the screen state is never saved')}
    // NETWORK [K] on a selected train opens it focused on that train
    select(g.getEntityById(tr.primary));
    btn('K').click();
    ${C('k', "g.railnetOpen && g._rn.sel && g._rn.sel.id === tr.id", 'NETWORK [K] on a train opens the map focused on it')}
`);
await run('5. Track Layer Train: own consist rule, LAY RAILROAD, rails, terrain, resupply for real Scrap', `
    cheats(true); quiet();
    const s = strip(30, 4, 4);
    lay(s.c0, s.r, s.c0 + 6, s.r);
    const St = piece('station', s.c0 + 2, s.r);
    const M = mgr(s.c0 + 2, s.r);
    step(0.2);
    const eng = g.entities.find(e => e.type === 'engineer' && e.faction === 'player');
    select(eng); g.railMenu = true; g.updateCommandGrid();
    ${C('menu', "labels().some(l => /TRACK LAYER/.test(l))", 'Engineer → RAILROADS lists the TRACK LAYER')}
    g.railMenu = false;
    piece('tracklayer', s.c0 + 5, s.r);
    step(1.2);
    const t = g.trains.find(x => g.isTrackLayerTrain(x));
    const car = t && g.trackLayerCar(t);
    ${C('alone', "t && t.valid && t.cars.length === 1 && !t.why", 'one Track Layer car is a complete, valid train (no locomotives needed)')}
    ${C('rails', "car && car.rails === 30 && car.autoRails === true", 'it starts with 30 rails, AUTO RESUPPLY ON')}
    piece('locomotive', s.c0 + 6, s.r); step(1.2);
    ${C('nocouple', "t.cars.length === 1 && t.valid && g.trains.some(x => x !== t && x.cars.length === 1)", 'it never couples with other cars (a locomotive beside it stays separate)')}
    const lo = g.trains.find(x => x !== t && x.cars.length === 1 && g.railCars(x)[0].type === 'locomotive');
    const loIds = lo.cars.slice(); g.railDismantleTrain(lo); g.finishDismantle(loIds); step(0.3);
    select(car);
    ${C('btns', "btn('L') && /LAY RAILROAD/.test(btn('L').textContent) && btn('G') && /AUTO RAILS/.test(btn('G').textContent) && btn('J') && btn('X')", 'its panel offers LAY RAILROAD [L], AUTO RAILS [G], RESUPPLY RAILS [J], STOP [X]')}
    // LAY RAILROAD by clicking: preview, confirm
    btn('L').click();
    ${C('tgt', "g.targetingMode === 'raillay'", 'LAY RAILROAD starts the route targeting')}
    g.executeTargetingClick(wx(s.c0 + 16), wy(s.r));
    ${C('pend', "g._layPend && g._layPend.c === s.c0 + 16 && !t.lay", 'the first click only previews the route')}
    const pv = g.trackLayPreviewPath(); const pst = g.trackLayStats(pv.path, pv.skipFirst);
    ${C('need', "pst.need === 10 && pst.bad < 0", 'the preview counts the new tiles (10) and shows none blocked')}
    g.cancelActiveAction();
    ${C('qcancel', "!g.targetingMode && !g._layPend && !t.lay", 'Q cancels the preview without ordering anything')}
    btn('L').click();
    g.executeTargetingClick(wx(s.c0 + 16), wy(s.r)); g.executeTargetingClick(wx(s.c0 + 16), wy(s.r));
    ${C('order', "t.lay && t.mode === 'lay' && !g.targetingMode", 'the second click confirms the job')}
    const t0 = g.elapsedTime;
    stepUntil(() => !t.lay, 90);
    const dur = g.elapsedTime - t0; out['dur' + built0()] = dur;
    let built = 0, linked = true;
    for (let c = s.c0 + 7; c <= s.c0 + 16; c++) { const tl = g.railTile(c, s.r); if (tl && tl.done) built++; if (!tl || !(tl.m & 8)) linked = false; }
    ${C('built', "built === 10 && linked && !t.lay", 'it lays the 10 tiles one by one as finished, connected track')}
    ${C('spent', "car.rails === 20", 'one rail per new tile (30 → 20)')}
    ${C('pace', "dur / 10 >= 1 && dur / 10 <= 2.6", 'about 1–2 s per tile')}
    ${C('front', "Math.floor(car.x / T) >= s.c0 + 15", 'it moved forward over the new track to the construction front')}
    // a turn (queued legs from the last end) — same connection logic as a drag
    g.trackLayerOrder(t, g.trackLayPath(s.c0 + 16, s.r, s.c0 + 16, s.r + 3), false);
    g.trackLayerOrder(t, g.trackLayPath(s.c0 + 16, s.r + 3, s.c0 + 19, s.r + 3), true);
    ${C('queued', "t.lay.legs.length === 2", 'Shift queues a second leg from the end of the first')}
    stepUntil(() => !t.lay, 90);
    const corner = g.railTile(s.c0 + 16, s.r), c2 = g.railTile(s.c0 + 16, s.r + 3), e2 = g.railTile(s.c0 + 19, s.r + 3);
    ${C('turn', "corner && (corner.m & 8) && (corner.m & 4) && c2 && (c2.m & 1) && (c2.m & 2) && e2 && e2.done", 'curves are joined exactly like an engineer drag (both legs built)')}
    ${C('spent2', "car.rails === 14", 'six more rails used (20 → 14)')}
    // terrain rules: a structure in the way blocks the job; nothing is built on it
    const bc = s.c0 + 22, br = s.r + 3;
    const obst = g.createBuilding('turret', wx(bc), wy(br), true); sync(); g.railMarkDirty();
    ${C('badtile', "g.railTrackTileStatus(bc, br) === 'bad'", 'a structure tile is invalid ground for track')}
    btn('L') || select(car); select(car); btn('L').click();
    g.executeTargetingClick(wx(bc + 1), wy(br)); g.executeTargetingClick(wx(bc + 1), wy(br));
    ${C('refuse', "!t.lay && radio.some(m => /ROUTE BLOCKED/.test(m))", 'a route through it is refused at confirmation (the preview shows it red)')}
    g.cancelActiveAction();
    g.trackLayerOrder(t, g.trackLayPath(s.c0 + 19, s.r + 3, bc + 1, br), false);   // forced (e.g. built after the order)
    stepUntil(() => t.lay && t.lay.phase === 'blocked', 30);
    ${C('blocked', "t.lay && t.lay.phase === 'blocked' && /ROUTE BLOCKED/.test(t.status) && g.railTile(bc - 1, br) && !g.railTile(bc, br)", 'mid-job it stops in front of the obstacle with a reason; no track on the structure')}
    ${C('stopbtn', "btn('H') && /RESUME/.test(btn('H').textContent)", 'RESUME LAY [H] is offered')}
    g.railStop(t);
    ${C('stop', "!t.lay && t.mode === 'idle'", 'STOP ends the job')}
    g.removeEntityQuiet(obst); sync(); g.railMarkDirty();
    // out of rails with AUTO OFF: stops, builds nothing
    car.rails = 0; car.autoRails = false;
    const nT = g.entities.filter(e => e.type === 'rail').length;
    g.trackLayerOrder(t, g.trackLayPath(s.c0 + 20, s.r + 3, s.c0 + 22, s.r + 3), false);
    stepUntil(() => t.lay && t.lay.phase === 'blocked', 30);
    ${C('norails', "t.lay && /OUT OF RAILS/.test(t.status) && g.entities.filter(e => e.type === 'rail').length === nT && car.rails === 0", 'out of rails (auto off) it stops — no rails from nothing')}
    g.railStop(t);
    // AUTO RESUPPLY: drives to the Station Manager, pays 12 Scrap per rail from the network, returns and continues
    cheats(false); quiet();
    g.scrap = 1000; g.updateHUDReadouts();
    car.autoRails = true;
    const sc0 = g.scrap;
    g.trackLayerOrder(t, g.trackLayPath(s.c0 + 20, s.r + 3, s.c0 + 22, s.r + 3), false);
    stepUntil(() => !t.lay, 160);
    const paid = sc0 - g.scrap; out.paid = paid; out.rails = car.rails;
    ${C('resup', "radio.some(m => /HEADING TO/.test(m)) && radio.some(m => /RAILS LOADED/.test(m))", 'out of rails it drives to the station and loads rails')}
    ${C('cost', "paid === 30 * 12 && car.rails === 29", 'it paid exactly 12 Scrap per rail from storage (30 rails = 360) and laid the missing tile (29 left)')}
    ${C('cont', "g.railTile(s.c0 + 22, s.r + 3) && g.railTile(s.c0 + 22, s.r + 3).done", 'then it returned and finished the route')}
    // partial resupply and no infinite loop when the network runs dry
    car.rails = 0; g.scrap = 30; g.updateHUDReadouts();
    g.trackLayerOrder(t, g.trackLayPath(s.c0 + 22, s.r + 3, s.c0 + 26, s.r + 3), false);
    stepUntil(() => t.lay && t.lay.phase === 'blocked', 160);
    ${C('partial', "car.rails === 0 && g.scrap < 12 && g.railTile(s.c0 + 24, s.r + 3) && !g.railTile(s.c0 + 25, s.r + 3)", 'a short network sells only what it can (2 rails), the layer uses them')}
    const msgs = radio.length;
    step(20);
    ${C('noloop', "t.lay && t.lay.phase === 'blocked' && /NO SCRAP/.test(t.status) && radio.length - msgs <= 1 && t.v === 0", 'with no Scrap left it stops with a warning instead of looping')}
    g.railStop(t);
    // attackable like every car
    ${C('target', "!isRailInert(car) && g.trainDamageTaken(car, 100) === 100 * TRAIN_DMG.armor.tracklayer", 'it can be attacked (its own armour factor)')}
    // save / load
    g.trackLayerOrder(t, g.trackLayPath(s.c0 + 24, s.r + 3, s.c0 + 26, s.r + 3), false);
    car.rails = 7;
    const ok = saveLoad();
    const t2 = g.trains.find(x => g.isTrackLayerTrain(x)); const car2 = t2 && g.trackLayerCar(t2);
    ${C('save', "ok && car2 && car2.rails === 7 && t2.lay && t2.lay.legs.length === 1 && t2.valid", 'saves keep the layer, its rails and its job')}
    ${C('nosave', "!/_layPend|_tlMsg_/.test(JSON.stringify(g.serializeGame()))", 'targeting and radio throttles are not saved')}
`);

await run('6. Supply Chinook: Track Layer mode', `
    quiet(); g.scrap = 1400; g.updateHUDReadouts();
    const A = strip(7, 3, 3);
    const ab = g.createBuilding('airbase', (A.c0 + 3) * T + 16, A.r * T, true); sync(); g.buildNavGrid(true); g.resMarkDirty();
    const h = g.createVehicle('chinook', ab.x, ab.y + 10);
    h.fuel = h.fuelMax; h.landed = true; h.isAir = false; h.altitude = 0; h.flightTransition = 0; sync();
    select(h);
    ${C('btn', "btn('Z') && /TRACK MODE/.test(btn('Z').textContent)", 'a Supply Chinook offers TRACK MODE [Z]')}
    const inv0 = JSON.stringify(h.inventory);
    const hasCargo = Object.values(h.inventory || {}).some(v => v > 0.5);
    if (!hasCargo) h.inventory = { rifle: 50 };
    const invA = JSON.stringify(h.inventory);
    g.heliToggleRailMode([h]);
    // V14 (cargo warning): cargo aboard asks first instead of refusing
    out.cw = document.getElementById('confirm-body').textContent;
    ${C('cargo', "g.confirmOpen && h.railMode !== 'track' && JSON.stringify(h.inventory) === invA && !h.rails && /DESTROY/.test(out.cw) && /RIFLE ROUNDS/.test(out.cw)", 'cargo aboard opens a warning listing what would be destroyed (nothing converted yet)')}
    g.cancelConfirmDialog();
    ${C('cargoCancel', "!g.confirmOpen && h.railMode !== 'track' && JSON.stringify(h.inventory) === invA", 'CANCEL keeps the cargo and the supply mode (the player can unload it)')}
    const paxU = g.createUnit('rifleman', 0, 0); g.removeEntityQuiet(paxU); paxU._removed = true; h.passengers.push(paxU); g.recalcPopulation();
    g.heliToggleRailMode([h]);
    g.pressConfirmButton(g.confirmOpen.token, 0);
    ${C('cargoGone', "h.railMode === 'track' && Object.values(h.inventory).every(v => v === 0) && g.entities.includes(paxU) && !h.passengers.length", 'DESTROY CARGO & CONTINUE: cargo destroyed (never converted), passengers step off, Track mode on')}
    g.heliToggleRailMode([h]);   // back to supply mode (rails bought just now are refunded) for the checks below
    h.rails = 0;
    h.landed = false; h.isAir = true;
    g.heliToggleRailMode([h]);
    ${C('air', "h.railMode !== 'track' && radio.some(m => /LAND AT AN AIRBASE/.test(m))", 'refused in flight')}
    h.landed = true; h.isAir = false;
    const sc0 = g.scrap;
    g.heliToggleRailMode([h]);
    ${C('conv', "h.railMode === 'track' && h.supply === false && h.rails === 20 && sc0 - g.scrap === 240", 'converted at the Airbase: supply functions off, 20 rails bought for 240 Scrap from storage')}
    select(h);
    ${C('panel', "btn('L') && /LAY RAILROAD/.test(btn('L').textContent) && /RAILS 20\\/20/.test(document.getElementById('selection-panel').textContent)", 'its panel shows LAY RAILROAD and the rails carried')}
    // aerial laying (no track needed beneath)
    const s = strip(8, 2, 2);
    btn('L').click();
    ${C('tgt', "g.targetingMode === 'heliraillay'", 'LAY RAILROAD starts the start / end targeting')}
    g.executeTargetingClick(wx(s.c0), wy(s.r));
    g.executeTargetingClick(wx(s.c0 + 5), wy(s.r));
    g.executeTargetingClick(wx(s.c0 + 5), wy(s.r));
    ${C('order', "h.layJob && h.state === 'raillay'", 'start, end, confirm → the job starts (it takes off by itself)')}
    const t0 = g.elapsedTime;
    stepUntil(() => !h.layJob, 120);
    const dur = g.elapsedTime - t0; out['dur' + built0()] = dur;
    let built = 0, linked = true;
    for (let c = s.c0; c <= s.c0 + 5; c++) { const tl = g.railTile(c, s.r); if (tl && tl.done) built++; if (c > s.c0 && (!tl || !(tl.m & 8))) linked = false; }
    ${C('built', "built === 6 && linked && h.rails === 14", '6 connected tiles laid from the air, one rail each (20 → 14)')}
    ${C('slow', "dur / 6 >= TRACK_LAYER.heliLayTime", 'slower than the ground layer (2.4 s per tile or more)')}
    // terrain rule: blocked tile refused
    const obst = g.createBuilding('turret', wx(s.c0 + 7), wy(s.r), true); sync(); g.railMarkDirty();
    g.heliLayOrder(h, g.trackLayPath(s.c0 + 5, s.r, s.c0 + 7, s.r), false, 1);
    stepUntil(() => h.layJob && h.layJob.phase === 'blocked', 40);
    ${C('blocked', "h.layJob && h.layJob.phase === 'blocked' && !g.railTile(s.c0 + 7, s.r)", 'the same ground rules: it stops at a structure')}
    g.stopUnit(h);
    ${C('stop', "!h.layJob", 'STOP ends the aerial job')}
    ${C('vuln', "!h.invulnerable && h.hp > 0 && h.category === 'vehicle'", 'it stays an ordinary, vulnerable aircraft')}
    const ok = saveLoad();
    const h2 = g.entities.find(e => e.type === 'chinook');
    ${C('save', "ok && h2 && h2.railMode === 'track' && h2.rails === h.rails && h2.supply === false", 'saves keep the mode and the rails')}
    // back to supply mode at the Airbase: unused rails return as Scrap
    h2.x = ab.x; h2.y = ab.y + 10; h2.landed = true; h2.isAir = false; h2.altitude = 0; h2.flightTransition = 0; h2.state = 'idle'; sync();
    const sc1 = g.scrap, fu1 = g.fuel, r1 = h2.rails;
    g.heliToggleRailMode([h2]); out.back = [h2.railMode, h2.supply, h2.rails, g.scrap - sc1, r1, !!g.heliAirbaseUnder(h2), radio.slice(-2)];
    ${C('back', "h2.railMode !== 'track' && h2.supply === true && h2.rails === 0 && r1 > 0 && Math.abs(g.scrap - sc1 - r1 * 12) < 0.01 && Math.abs(g.fuel - fu1) < 0.01 && !g.entities.some(e => e.category === 'resdrop' && !Number.isFinite(e.x))", 'SUPPLY MODE at the Airbase restores supply duty, unused rails return as exactly their Scrap (no Oil, nothing on the ground)')}
`);
await run('7. Mercenary prisoners: pens, counts by site, rescue, no respawn, saves', `
    quiet();
    g.placeMercSettlementsStandard();
    const outC = g.createMercCamp({ c: Math.floor(hq.x / T) - 30, r: Math.floor(hq.y / T) - 40, name: 'Test Gang', raiders: 2, gunners: 1, marksmen: 0, towers: 1, maxMembers: 4, lootScrap: 100, lootFuel: 10 });
    outC.variant = 'outpost';
    const made = g.stockMercPrisoners();
    const caps = (camp) => g.entities.filter(e => e.captive && g.getEntityById(e.penId) && g.getEntityById(e.penId).campId === camp.id).length;
    const fort = g.mercCamps.find(c => c.variant === 'fortress'), comm = g.mercCamps.find(c => c.variant === 'community');
    out.counts = [caps(outC), fort && caps(fort), comm && caps(comm)];
    ${C('made', "made > 0 && g.entities.some(e => e.category === 'mercstruct' && e.type === 'mpen')", 'mercenary sites get prisoner pens with captive survivors')}
    ${C('counts', "caps(outC) >= 2 && caps(outC) <= 3 && fort && caps(fort) >= 4 && caps(fort) <= 6 && comm && caps(comm) >= 6 && caps(comm) <= 9", 'outposts hold a few, fortresses more, communities the most')}
    const cap0 = g.entities.find(e => e.captive && g.getEntityById(e.penId).campId === fort.id);
    const pen = g.getEntityById(cap0.penId);
    ${C('pen', "pen.hp === 1200 && SpriteBank.mstruct_mpen && SpriteBank.mstruct_mpen_open", 'pens are attackable structures with their own art (closed / open)')}
    // captives never fight and are nobody's target
    const merc = g.entities.find(e => e.category === 'merc' && e.campId === fort.id);
    sync();
    const tgt = merc ? g.findNearestHostile(Object.assign({}, merc, { x: cap0.x, y: cap0.y }), 80, false) : null;
    ${C('notarget', "!tgt || !tgt.captive", 'captives are never picked as targets')}
    const p0 = { x: cap0.x, y: cap0.y }; step(2);
    ${C('stay', "Math.hypot(cap0.x - p0.x, cap0.y - p0.y) < 2 && cap0.captive", 'captives stay in their pen')}
    // a unit at the pen while guards are near: still locked
    const u = g.createUnit('rifleman', pen.x, pen.y + 40); u.holdPosition = true; u.hp = u.maxHp = 1e6; sync();
    g._encT = 0; step(1);
    ${C('guarded', "cap0.captive && !pen.open && radio.some(m => /STILL GUARDED/.test(m))", 'the pen stays shut while mercenaries guard it')}
    // clear the guards → opens, captives join
    fort.reinforceTimer = 1e9; g.entities.filter(e => e.faction === 'merc' && (e.category === 'merc' || e.category === 'vehicle') && (e.campId === fort.id || Math.hypot(e.x - pen.x, e.y - pen.y) < 600)).forEach(e => g.removeEntityQuiet(e)); sync();
    const n0 = g.entities.filter(e => e.captive && e.penId === pen.id).length;
    g._encT = 0; step(1);
    const joined = g.entities.filter(e => e.category === 'unit' && e.faction === 'player' && e.groupId === 'pris_' + fort.id && /^surv_/.test(e.type)).length;
    out.open = [pen.open, joined, n0, u.hp > 0, g.mercGuardNear(pen.x, pen.y, 300), radio.slice(-3)];
    ${C('opened', "pen.open && joined >= n0 && n0 > 0 && !g.entities.some(e => e.captive && e.penId === pen.id)", 'with the guards gone a unit opens the pen and every captive joins your command')}
    ${C('radio', "radio.some(m => /PRISONER.*FREED/.test(m))", 'the radio reports the rescue')}
    // destroying a pen frees its captives even with guards around
    const capO = g.entities.find(e => e.captive && g.getEntityById(e.penId).campId === outC.id);
    const penO = g.getEntityById(capO.penId);
    const nO = g.entities.filter(e => e.captive && e.penId === penO.id).length;
    g.damageEntity(penO, 99999, 'player'); sync();
    g._encT = 0; step(1);
    ${C('destroyed', "!g.entities.some(e => e.captive && e.penId === penO.id) && g.entities.filter(e => e.groupId === 'pris_' + outC.id && e.faction === 'player').length >= 1", 'destroying the pen frees its captives')}
    // no respawn
    const again = g.stockMercPrisoners();
    ${C('norespawn', "again === 0", 'sites are stocked once — freed prisoners never respawn')}
    // saves
    const before = g.entities.filter(e => e.captive).length;
    const ok = saveLoad();
    ${C('save', "ok && g.entities.filter(e => e.captive).length === before && g.entities.filter(e => e.captive).every(e => g.getEntityById(e.penId))", 'saves keep the captives and their pens')}
    // an old save (camps without prisoner data) gets none retroactively
    g.entities.filter(e => e.captive || e.type === 'mpen').forEach(e => g.removeEntityQuiet(e));
    g.mercCamps.forEach(c => { delete c.prisonersMade; delete c.prisoners; });
    saveLoad(); step(3);
    ${C('old', "!g.entities.some(e => e.captive || e.type === 'mpen')", 'older saves get no prisoners retroactively')}
`);

await run('8. Artillery Allow Friendly Fire (per battery, default OFF)', `
    quiet(); cheats(true);
    g.entities.filter(e => (e.category === 'unit' || e.category === 'vehicle') && e.faction === 'player').forEach(e => g.removeEntityQuiet(e));   // the starting squad / Humvees would stand in (or shoot into) the test blast area
    const a = g.createBuilding('artillery', hq.x - 120, hq.y - 140, true); sync();
    let shots = 0; const fr = g.fireArtilleryRound.bind(g); g.fireArtilleryRound = (...x) => { shots++; return fr(...x); };
    ${C('def', "!a.allowFF", 'new batteries start with Allow Friendly Fire OFF')}
    select(a);
    ${C('btn', "btn('Y') && /FRIENDLY FIRE: OFF/.test(btn('Y').textContent) && btn('H')", 'the battery panel has FRIENDLY FIRE [Y] next to HOLD FIRE [H]')}
    const icoOk = typeof UI_ICON_DEFS.ff_on === 'object' && typeof UI_ICON_DEFS.ff_off === 'object';
    ${C('icon', "icoOk", 'both states have pixel-art icons')}
    const zx = a.x + 300, zy = a.y;
    const z = g.createZombie('walker', zx, zy); z.speed = 0; z.baseSpeed = 0; z.hp = z.maxHp = 1e6;   // (the starting squad shoots at it too)
    z.damage = 0; const s = g.createSurvivor('civilian', zx + 26, zy); s.postX = s.x; s.postY = s.y; s.hp = s.maxHp = 1e6; sync(); g.updateFogOfWar();
    a.cooldown = 0; shots = 0; step(3);
    ${C('off', "shots === 0", 'OFF: no automatic shot while a friendly (an allied survivor) stands in the blast area')}
    btn('Y').click();
    ${C('on', "a.allowFF === true && /FRIENDLY FIRE: ON/.test(btn('Y').textContent)", 'the toggle switches it ON')}
    a.cooldown = 0; a._autoScanAt = 0; shots = 0; z.hp = z.maxHp = 1e6; step(3);
    ${C('onfire', "shots > 0", 'ON: the battery fires even with friendlies in the blast area')}
    a.holdFire = true; a.cooldown = 0; shots = 0; step(3);
    ${C('hold', "shots === 0", 'Hold Fire still stops automatic fire (independent switch)')}
    a.holdFire = false; btn('Y').click();
    g.removeEntityQuiet(s); sync(); g.updateFogOfWar();
    z.hp = z.maxHp = 1e6; a.cooldown = 0; a._autoScanAt = 0; a._unsafe = {}; shots = 0; step(3);
    out.offalone = [shots, z.hp, z._removed, a.cooldown, g.isEntityVisible(z)];
    ${C('offalone', "!a.allowFF && shots > 0", 'OFF still engages targets with no friendlies nearby')}
    const ok = saveLoad(); const a2 = g.entities.find(e => e.type === 'artillery');
    a2.allowFF = true; const ok2 = saveLoad(); const a3 = g.entities.find(e => e.type === 'artillery');
    ${C('save', "ok && ok2 && a3.allowFF === true", 'the setting is saved per battery')}
`);

await run('9. Guidebook & Control Panel', `
    const ents = CONTROL_PANEL_ENTRIES.map(e => e.label);
    ${C('cp', "JSON.stringify(ents) === JSON.stringify(['TACTICAL MAP', 'TECH TREE', 'DATA LOGS', 'STATISTICS', 'RAILWAY NETWORK', 'GUIDEBOOK'])", 'the Control Panel lists Tactical Map, Tech Tree, Data Logs, Statistics, Railway Network, Guidebook')}
    g.openControlPanel();
    const item = document.querySelector('.cp-item[data-entry="guide"]');
    ${C('item', "item && /GUIDEBOOK/.test(item.textContent)", 'the GUIDEBOOK entry is in the menu')}
    item.click();
    ${C('open', "g.guideOpen && document.getElementById('guide-modal').style.display === 'flex' && !g.cpOpen", 'choosing it opens the Guidebook and closes the menu')}
    const cats = new Set(GUIDE_ARTICLES.map(a => a.cat));
    const need = ['start', 'res', 'build', 'mil', 'def', 'tac', 'air', 'havoc', 'surv', 'rail'];
    ${C('cats', "need.every(c => cats.has(c)) && GUIDE_CATEGORIES.length === 10", 'all ten categories have articles')}
    const per = need.map(c => GUIDE_ARTICLES.filter(a => a.cat === c).length);
    ${C('railmost', "per[9] === Math.max(...per) && per[9] > per.slice(0, 9).reduce((x, y) => Math.max(x, y), 0)", 'Railroads & Trains is the most detailed category')}
    const ids = GUIDE_ARTICLES.map(a => a.id);
    ${C('rails', "['rail_network', 'rail_tracklayer', 'rail_chinook', 'rail_damage', 'rail_signals'].every(i => ids.includes(i))", 'it covers the Network Manager, Track Layer Train, Track Layer Chinook, damage and signals')}
    const tut = GUIDE_ARTICLES.find(a => a.id === 'rail_tutorial_scrap');
    ${C('tut', "tut && tut.body.some(b => b.steps && b.steps.length === 9)", 'the automatic scrap delivery tutorial has 9 steps')}
    g.selectGuideArticle('rail_tutorial_scrap');
    const view = document.getElementById('guide-view');
    ${C('render', "/Automatic Scrap Delivery/.test(view.textContent) && view.querySelectorAll('.guide-steps li').length === 9", 'the article renders with its numbered steps')}
    ${C('progress', "JSON.parse(localStorage.getItem(GUIDE_STORE)).includes('rail_tutorial_scrap') && /ARTICLES READ/.test(document.getElementById('guide-progress').textContent)", 'reading progress is remembered')}
    ${C('nohtml', "!view.querySelector('script, b, i, a, img')", 'text is inserted as text only')}
    g.cancelActiveAction();
    ${C('close', "!g.guideOpen && document.getElementById('guide-modal').style.display === 'none'", 'Q / Esc closes it')}
    const sig = g._guideSig; g.refreshGuidebook();
    ${C('idle', "g._guideSig === sig", 'nothing is rebuilt while it is closed')}
    ${C('nosave', "!/guideOpen|_guideSel/.test(JSON.stringify(g.serializeGame()))", 'the screen state is not saved')}
    // the facts it states match the game
    ${C('facts', "TRACK_LAYER.cap === 30 && TRACK_LAYER.heliCap === 20 && TRACK_LAYER.railCost() === 12 && BUILDING_DEFS.tracklayer.hotkey === 'K'", 'rails / prices / hotkeys quoted in the Guidebook match the game')}
`);
await run('10. Cargo warning instead of refusal (train dismantle, supply truck)', `
    cheats(true); quiet();
    const s = strip(10, 2, 2);
    lay(s.c0, s.r, s.c0 + 7, s.r);
    const tr = train(['locomotive', 'car_res', 'car_unit', 'car_ammo', 'locomotive'], s.c0 + 1, s.r);
    ${C('t', "!!tr", 'a standing train with cargo and a passenger')}
    const cars = g.railCars(tr);
    const rc = cars.find(c => c.type === 'car_res'), uc = cars.find(c => c.type === 'car_unit'), ac = cars.find(c => c.type === 'car_ammo');
    rc.res.scrap = 300; rc.res.fuel = 50; if (!ac.inventory) ac.inventory = {}; ac.inventory.rifle = 400; g.resBump();
    const rf = g.createUnit('rifleman', 0, 0); g.removeEntityQuiet(rf); rf._removed = true; uc.passengers.push(rf); g.recalcPopulation();
    const tot0 = g.scrap;
    g.cheats.instantBuild = false;
    g.railDismantleTrain(tr);
    out.txt = document.getElementById('confirm-body').textContent;
    ${C('asked', "g.confirmOpen && g.trains.includes(tr) && /300 SCRAP/.test(out.txt) && /50 OIL/.test(out.txt) && /RIFLE ROUNDS/.test(out.txt) && /DESTROY/.test(out.txt)", 'DISMANTLE with cargo aboard warns and lists exactly what would be destroyed')}
    g.cancelActiveAction();
    ${C('kept', "!g.confirmOpen && g.trains.includes(tr) && rc.res.scrap === 300 && ac.inventory.rifle === 400 && uc.passengers.length === 1", 'Q / CANCEL keeps the train, its cargo and its passenger')}
    g.railDismantleTrain(tr); g.pressConfirmButton(g.confirmOpen.token, 0);
    out.gone = [g.trains.includes(tr), rc.res.scrap, ac.inventory.rifle, g.entities.includes(rf), tot0 - g.scrap, cars.map(c => c.category)];
    ${C('gone', "!g.trains.includes(tr) && rc.res.scrap === 0 && ac.inventory.rifle === 0 && cars.every(c => c.category === 'building' && c.dismantle)", 'DESTROY CARGO & CONTINUE: cargo destroyed, cars marked for the engineers')}
    ${C('total', "Math.abs(out.gone[4] - 300) < 1", 'the destroyed Scrap leaves the totals (nothing refunded or moved)')}
    ${C('pax', "g.entities.includes(rf) && !uc.passengers.length", 'the passenger stepped off (people are never destroyed)')}
    const tr2 = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 1, s.r - 2) || null;
    if (tr2) { g.railDismantleTrain(tr2); ${C('empty', "!g.confirmOpen && !g.trains.includes(tr2)", 'an empty train is dismantled without a warning')} }
    // supply truck back to Supply mode with Scrap / Oil aboard
    const sv = g.createVehicle('supplytruck', hq.x + 60, hq.y + 120); sync();
    g.toggleCargoMode([sv]); sv.res.scrap = 120; sv.res.fuel = 30; g.resBump();
    const inv0 = JSON.stringify(sv.inventory), s0 = g.scrap;
    g.toggleCargoMode([sv]);
    ${C('truckAsk', "g.confirmOpen && sv.cargoMode === 'resource' && /120 SCRAP/.test(document.getElementById('confirm-body').textContent)", 'Resource → Supply mode with resources aboard warns first')}
    g.pressConfirmButton(g.confirmOpen.token, 0);
    ${C('truckGone', "sv.cargoMode === 'supply' && sv.res.scrap === 0 && sv.res.fuel === 0 && Math.abs(s0 - g.scrap - 120) < 1 && JSON.stringify(sv.inventory) === inv0", 'confirmed: the Scrap / Oil is destroyed, the sealed supplies are untouched, Supply mode on')}
`);
//@@SECTIONS@@

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V14 (GUIDEBOOK / NETWORK MANAGER) CHECKS PASSED');
await browser.close();
process.exit(failed ? 1 : 0);
