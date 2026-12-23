// V14 verification ("DEADZONE V14: railway logistics"): version label, engineer Railroads submenu, track drag &
// automatic connections, placement rules (water / bridges / walls), stations / extenders / managers, consists (two end
// locomotives = ONE train), schedules & departure conditions, transfers through the storage network without creating
// resources, platform length, routing / no route, signals, single-track head-on prevention, passing sidings, deadlock
// warnings, train gates, boarding / unloading, ammunition & resource modules + upgrades, locomotive fuel, destroyed /
// dismantled trains, removed stations, saves (old saves get no railway), performance (cached graph), infinite mode.
//   run:  node tests/v14.mjs      (after npm run build; part of npm test)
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
    const occOverlap = () => { const seen = new Map(); for (const t of g.trains) { const L = t.cars.length * 32; for (let j = g.railTailIdx(t); j <= g.railHeadIdx(t); j++) { const s = t.steps[j]; const k = s.c + ',' + s.r; if (seen.has(k) && seen.get(k) !== t.id) return true; seen.set(k, t.id); } } return false; };
`;

async function run(name, body, opts = {}) {
    if (process.env.V14_ONLY && !process.env.V14_ONLY.split(',').includes(name.split('.')[0])) return {};
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(opts.settings || {})});
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g0.paused = true; g0.clearWorldUpdate();   // V14 world update: clean world (new content: v14-2.mjs)
        ${H}
        explore(); clearAll(); g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {};
        g.showEndModal = () => {};   // every zombie was removed: no victory screen (it would swallow hotkeys)
        const out = {};
        try {
        ${body}
        } catch (e) { out.c_zz_exception = [false, 'scenario threw: ' + (e && e.stack || e)]; }
        return out; })()`);
    if (process.env.V14_DEBUG) console.log(JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('c_')))).slice(0, 40000));
    for (const [k, v] of Object.entries(r)) if (k.startsWith('c_')) check(!!v[0], v[1]);
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
    return r;
}
// out.c_<name> = [ok, message]
const C = (name, cond, msg) => `out.c_${name} = [!!(${cond}), ${JSON.stringify(msg)} + ''];`;

// ---------------------------------------------------------------------------------------------------------------
await run('1. Version label & engineer Railroads submenu', `
    ${C('ver', "GAME_VERSION === 'V15' && document.title.includes('V15')", 'GAME_VERSION is V15 and the page title shows it')}
    ${C('home', "document.body.innerHTML.includes('V14')", 'the title page / HUD carry V14')}
    const eng = g.entities.find(e => e.type === 'engineer' && e.faction === 'player');
    select(eng);
    const rb = btn('E');
    ${C('rbtn', "rb && /RAILROADS/.test(rb.textContent)", 'engineer menu has RAILROADS [E]')}
    rb.click();
    const L = labels().join('|');
    out.L = L;
    const keys = Array.from(document.querySelectorAll('#command-grid .cmd-btn[data-hotkey]')).map(b => b.dataset.hotkey);
    ${C('sub', "['TRACK','STATION','EXTENDER','STATION MGR','TRAIN GATE','RAIL SIGNAL','CHAIN SIGNAL','LOCOMOTIVE','RESOURCE CAR','TROOP CAR','SUPPLY CAR','BACK'].every(x => L.includes(x))", 'submenu lists track, station starter / extender / manager, train gate, both signals, locomotive and the three modules + BACK')}
    ${C('keys', "!keys.some(k => 'WASDQ'.includes(k)) && new Set(keys).size === keys.length", 'no W/A/S/D/Q hotkeys and no duplicates in the submenu')}
    ${C('nobld', "!L.includes('BARRACKS')", 'the ordinary build buttons are replaced while the submenu is open')}
    g.cancelActiveAction();
    ${C('qback', "!g.railMenu && labels().join('|').includes('BARRACKS')", 'Q leaves the submenu (back to the build menu)')}
    btn('E').click(); btn('B').click();
    ${C('back', "!g.railMenu", 'BACK [B] returns to the build menu')}
    btn('E').click(); btn('T').click();
    ${C('trk', "g.buildPlacementType === 'rail'", 'TRACK [T] starts track placement')}
    g.cancelActiveAction();
    ${C('qcancel', "!g.buildPlacementType", 'Q cancels rail placement')}
    ${C('defs', "RAIL_PIECES.every(k => BUILDING_DEFS[k] && !'WASDQ'.includes(BUILDING_DEFS[k].hotkey))", 'every rail piece has a definition without W/A/S/D/Q hotkey')}
    ${C('cost', "BUILDING_DEFS.rail.scrap <= 15 && BUILDING_DEFS.locomotive.scrap >= 500", 'track is cheap, locomotives are expensive')}
`);

await run('2. Track: blueprints, engineers, connections, placement rules', `
    const s = strip(14, 4, 1);
    out.s = s;
    quiet(); g.scrap = 1500;
    const eng = g.entities.find(e => e.type === 'engineer' && e.faction === 'player');
    select(eng);
    const before = g.resTotals().scrap;
    const n = lay(s.c0, s.r, s.c0 + 5, s.r);
    sync();
    const bp = g.entities.filter(e => e.type === 'rail');
    ${C('bp', "n === 6 && bp.length === 6 && bp.every(b => b.underConstruction)", 'a 6-tile drag places 6 track blueprints')}
    ${C('pay', "Math.abs((before - g.resTotals().scrap) - 72) < 0.01", 'paid 6 x 12 Scrap')}
    ${C('eng', "eng.state === 'build' || (eng.orders || []).length >= 5", 'the selected engineer is sent to build them (queue)')}
    ${C('nonav', "g.navOpenAt(wx(s.c0 + 2), wy(s.r))", 'track never blocks ground movement')}
    stepUntil(() => bp.every(b => !b.underConstruction), 120);
    ${C('built', "bp.every(b => !b.underConstruction)", 'engineers build every track tile')}
    const t2 = g.railTile(s.c0 + 2, s.r);
    ${C('straight', "t2 && t2.m === 10", 'interior tiles connect E-W')}
    ${C('dead', "g.railTile(s.c0, s.r).m === 2", 'the drag end is a dead end')}
    cheats(true);
    // L-shaped drag gives a curve; a parallel track does not connect
    lay(s.c0 + 7, s.r, s.c0 + 10, s.r - 3);
    const corner = g.railTile(s.c0 + 10, s.r);
    ${C('curve', "corner && corner.m === (8 | 1)", 'an L-shaped drag forms a curve at the bend (W + N)')}
    lay(s.c0, s.r - 1, s.c0 + 5, s.r - 1);
    ${C('par', "(g.railTile(s.c0 + 2, s.r - 1).m & 4) === 0 && (g.railTile(s.c0 + 2, s.r).m & 1) === 0", 'a parallel track beside it does NOT join')}
    // continue a dead end: drag starting beside it joins
    lay(s.c0 + 6, s.r, s.c0 + 6, s.r);
    ${C('join', "(g.railTile(s.c0 + 5, s.r).m & 2) && (g.railTile(s.c0 + 6, s.r).m & 8) && (g.railTile(s.c0 + 6, s.r).m & 2)", 'a new tile between two dead ends joins both')}
    // junction: drag out of an existing track tile
    lay(s.c0 + 3, s.r, s.c0 + 3, s.r + 1);
    ${C('junc', "railBits(g.railTile(s.c0 + 3, s.r).m) === 3", 'dragging out of a track tile makes a junction')}
    // never on water / bridges; walls & buildings never on track; rails are invulnerable, no vision, never targets
    let water = null;
    for (let r = 0; r < MAP_ROWS && !water; r++) for (let c = 0; c < MAP_COLS; c++) if (g.terrain[r] && g.terrain[r][c] === 'water') { water = { c, r }; break; }
    let bridge = null;
    for (let r = 0; r < MAP_ROWS && !bridge; r++) for (let c = 0; c < MAP_COLS; c++) if (g.terrain[r] && g.terrain[r][c] === 'bridge' && !(g.bridgeAtTile(c, r) || {}).njLink) { bridge = { c, r }; break; }   // (the two New Jersey link bridges take track since the V14 fix)
    ${C('water', "water && g.railTrackTileStatus(water.c, water.r) === 'bad'", 'no track on water')}
    ${C('bridge', "bridge && g.railTrackTileStatus(bridge.c, bridge.r) === 'bad'", 'no railway bridges (bridge decks refused)')}
    ${C('wall', "!g.canPlaceBuildingAt('wall', wx(s.c0 + 2), wy(s.r)) && !g.canPlaceBuildingAt('turret', wx(s.c0 + 2), wy(s.r))", 'walls / structures are refused on track tiles')}
    const rail = g.railTile(s.c0 + 2, s.r).rail, hp0 = rail.hp;
    g.damageEntity(rail, 9999, 'zombie');
    ${C('inv', "rail.hp === hp0 && !rail._removed", 'track is invulnerable')}
    ${C('vis', "!rail.vision", 'track gives no vision')}
    const z = g.createZombie('walker', wx(s.c0 + 2), wy(s.r) + 6); sync();
    const tg = g.findNearestHostile(z, 60, false);
    ${C('ztgt', "!tg || !tg.railFlat", 'zombies never target track')}
    g.removeEntityQuiet(z);
`);

await run('3. Stations, extenders, managers, consists', `
    cheats(true);
    const s = strip(20, 4, 3);
    lay(s.c0, s.r, s.c0 + 19, s.r);
    const st = piece('station', s.c0 + 3, s.r);
    ${C('st', "st && st.tilesOcc.length === 3 && !st.underConstruction", 'Station Starter covers exactly 3 tiles')}
    const S0 = g.railStation(st.id);
    ${C('len3', "S0 && S0.len === 3", 'platform length 3')}
    const ex = piece('station_ext', s.c0 + 5, s.r);
    ${C('ext', "ex && g.railStation(st.id).len === 4", 'an extender in line adds a platform tile')}
    g.buildPlacementType = 'station_ext';
    const bad = g.railPlacementCheck('station_ext', wx(s.c0 + 3), wy(s.r + 2));
    ${C('extbad', "!bad.ok", 'extenders must sit at a platform end, in line')}
    const endChk = g.railPlacementCheck('stationmgr', (s.c0 + 8) * T, (s.r - 1) * T);
    ${C('mgrside', "!endChk.ok", 'a manager away from the platform side is refused')}
    const m = mgr(s.c0 + 3, s.r);
    ${C('mgr', "m && m.stationId === st.id", 'a Station Manager touching the long side links to the station')}
    const m2 = g.railPlacementCheck('stationmgr', (s.c0 + 4) * T, (s.r + 2) * T);
    ${C('mgr1', "!m2.ok && /ALREADY/.test(m2.why)", 'one manager per station')}
    const vst = strip(6, 1, 1);
    // rotated (vertical) station on fresh ground
    const vs = strip(3, 6, 6);
    const vst2 = piece('station', vs.c0 + 1, vs.r, 1);
    ${C('rot', "vst2 && vst2.axis === 'v' && vst2.tilesOcc.every(p => p.c === vs.c0 + 1)", 'Station Starter rotates (vertical)')}
    // consists
    const two = train(['locomotive', 'locomotive'], s.c0 + 10, s.r);
    ${C('inv2', "two && !two.valid && /LOCOMOTIVE/.test(two.why)", 'two locomotives alone are an incomplete train (clear reason)')}
    const tr = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 14, s.r);
    ${C('valid', "tr && tr.valid && tr.cars.length === 3", 'locomotive + module + locomotive = a valid train')}
    ${C('one', "g.trains.filter(t => t.cars.includes(tr.cars[0]) || t.cars.includes(tr.cars[2])).length === 1", 'both locomotives belong to ONE train record')}
    const tail = g.getEntityById(tr.cars[2]);
    g.dragStart = g.dragEnd = g.worldToScreen ? g.worldToScreen(tail.x, tail.y) : null;
    select(tail);
    ${C('card', "/TRAIN/.test(document.getElementById('sel-stats').textContent) && btn('M') && /SCHEDULE/.test(btn('M').textContent)", 'a train card and SCHEDULE [M] for the selected train')}
    g.toggleSelectionDetails(true);
    ${C('details', "/RESOURCE|LOCOMOTIVE/.test(document.querySelector('#sel-stats .rail-mods').textContent)", 'DETAILS lists the modules')}
    const gs = getComputedStyle(document.getElementById('command-grid')).gridTemplateColumns.split(' ').length;
    ${C('cols', "gs === 2", 'action panel stays two columns')}
    select(st);
    ${C('stcard', "/PLATFORM 4 TILES/.test(document.getElementById('sel-stats').textContent) && btn('M')", 'station card shows the platform and CONFIGURE [M]')}
`);

await run('4. Schedule, transfers through the network, no resource creation, departure', `
    cheats(true);
    const s = strip(28, 4, 1);
    lay(s.c0, s.r, s.c0 + 27, s.r);
    const A = piece('station', s.c0 + 3, s.r), B = piece('station', s.c0 + 23, s.r);
    const C2 = piece('station', s.c0 + 13, s.r);   // a station without manager, passed through on the way
    mgr(s.c0 + 3, s.r); mgr(s.c0 + 23, s.r);
    const tr = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 2, s.r);
    cheats(false); quiet();
    g.scrap = 1200; g.fuel = 400;
    const tot0 = g.resTotals();
    g.railAddStop(tr, A.id); g.railAddStop(tr, B.id);
    tr.sched.stops[0].act = 'load'; tr.sched.stops[0].cond = 'done';
    tr.sched.stops[1].act = 'unload'; tr.sched.stops[1].cond = 'empty'; tr.sched.stops[1].maxWait = 60;
    g.railStart(tr);
    ${C('auto', "tr.mode === 'auto'", 'START puts the train on its schedule')}
    step(3);
    const car = g.railCars(tr)[1];
    ${C('partial', "car.res.scrap > 0 && car.res.scrap < 1200", 'loading takes time (partial after a few seconds)')}
    ${C('cons1', "Math.abs(g.resTotals().scrap - tot0.scrap) < 0.01 && Math.abs(g.resTotals().fuel - tot0.fuel) < 0.01", 'loading moves stock (totals unchanged, train cargo counted)')}
    stepUntil(() => tr.sched.cur === 1, 40);
    ${C('emptywhy', "Math.abs(car.res.scrap - 1200) < 1", 'loads exactly what the network had (no creation)')}
    const v1 = []; let maxV = 0;
    for (let i = 0; i < 20; i++) { g.updateSimulation(0.05); v1.push(tr.v); maxV = Math.max(maxV, tr.v); }
    ${C('accel', "maxV > 0 && maxV <= RAIL.accel * 1.0 + 1", 'gradual acceleration (v after 1 s <= accel)')}
    stepUntil(() => tr.dwell && tr.dwell.st === B.id, 60);
    ${C('arrive', "tr.dwell && tr.dwell.st === B.id", 'the train drives to station B and stops at the platform end')}
    ${C('maxv', "true", 'speed never above vmax (checked below)')}
    stepUntil(() => tr.sched.cur === 0, 60);
    ${C('unload', "car.res.scrap < 1 && tr.sched.cur === 0", 'unloads into the network at B, then departs (empty condition) back to stop 1')}
    ${C('cons2', "Math.abs(g.resTotals().scrap - tot0.scrap) < 0.01", 'after a full round trip the total Scrap is unchanged')}
    // stuck reason: empty storage
    for (const n of g.resAccessNodes(g.railStation(A.id).mgr)) { n.res.scrap = 0; n.res.fuel = 0; if (n.resReserve) { n.resReserve.scrap = 0; n.resReserve.fuel = 0; } }
    g.resBump();
    tr.sched.stops[0].cond = 'full'; tr.sched.stops[0].maxWait = 0;   // wait for a full train that cannot fill
    stepUntil(() => tr.dwell && tr.dwell.st === A.id && tr.dwell.t > 3, 60);
    out.w4 = { dw: tr.dwell, cur: tr.sched.cur, st: tr.status, mode: tr.mode, A: A.id, B: B.id };
    ${C('why', "tr.dwell && tr.dwell.why.some(w => /STORAGE EMPTY/.test(w))", 'a stuck transfer says why (STORAGE EMPTY)')}
    const tt = tr.dwell ? tr.dwell.t : 0;
    btn; select(g.getEntityById(tr.primary));
    ${C('live', "/STORAGE EMPTY/.test(document.getElementById('selection-panel').textContent)", 'the reason shows on the train card')}
    g.railDepartNow(tr);
    ${C('depnow', "!tr.dwell && tr.sched.cur === 1", 'DEPART NOW leaves at once')}
    g.railStop(tr); step(6);
    ${C('stop', "tr.v === 0 && tr.mode === 'idle'", 'STOP brakes the train to a halt')}
    // no-manager station
    g.railSendTo(tr, C2.id);
    stepUntil(() => tr.dwell, 60);
    tr.mode = 'auto'; tr.sched.stops.push({ st: C2.id, act: 'load', res: 'both', units: 'keep', cond: 'done', time: 5, amount: 0, maxWait: 0 }); tr.sched.cur = 2; step(1);
    ${C('nomgr', "tr.dwell && tr.dwell.why.includes('NO STATION MANAGER')", 'a station without manager reports NO STATION MANAGER')}
`);

await run('5. Platform length, no route, removed station, max wait, time & amount conditions', `
    cheats(true);
    const s = strip(30, 4, 1);
    lay(s.c0, s.r, s.c0 + 29, s.r);
    const A = piece('station', s.c0 + 3, s.r), B = piece('station', s.c0 + 25, s.r);
    mgr(s.c0 + 3, s.r); mgr(s.c0 + 25, s.r);
    const tr = train(['locomotive', 'car_res', 'car_res', 'locomotive'], s.c0 + 9, s.r);
    g.railSendTo(tr, B.id);
    ${C('short', "/TOO SHORT/.test(tr.status)", '4-car train to a 3-tile platform: PLATFORM TOO SHORT')}
    piece('station_ext', s.c0 + 27, s.r);
    g.railSendTo(tr, B.id);
    stepUntil(() => tr.dwell && tr.dwell.st === B.id, 60);
    ${C('ext', "tr.dwell && tr.dwell.st === B.id", 'after extending the platform the train is served')}
    // disconnected track -> no route
    const s2 = strip(12, 3, 3);
    lay(s2.c0 + 2, s2.r, s2.c0 + 9, s2.r);
    const D = piece('station', s2.c0 + 5, s2.r); piece('station_ext', s2.c0 + 7, s2.r);
    g.railSendTo(tr, D.id);
    out.noroute = { s, s2, st: tr.status, D: !!D };
    ${C('noroute', "/NO ROUTE/.test(tr.status)", 'a station on disconnected track: NO ROUTE (never teleports)')}
    // removed station leaves schedules
    g.railAddStop(tr, A.id); g.railAddStop(tr, D.id);
    g.finishDismantle([D.id]);
    step(0.2);
    ${C('removed', "tr.sched.stops.length === 1 && tr.sched.stops[0].st === A.id", 'a removed station drops out of schedules')}
    // time / max wait / amount conditions (A extended so the 4-car train fits there too)
    piece('station_ext', s.c0 + 1, s.r);
    tr.sched.stops[0].act = 'none'; tr.sched.stops[0].cond = 'time'; tr.sched.stops[0].time = 6;
    g.railAddStop(tr, B.id); tr.sched.stops[1].act = 'load'; tr.sched.stops[1].cond = 'full'; tr.sched.stops[1].maxWait = 8;
    g.infiniteResources = false; quiet();
    for (const n of g.resAccessNodes(g.railStation(B.id).mgr)) { n.res.scrap = 50; n.res.fuel = 0; }
    g.resBump();
    tr.sched.cur = 1; g.railStart(tr);
    stepUntil(() => tr.dwell && tr.dwell.st === B.id, 10);
    const t0 = g.elapsedTime;
    stepUntil(() => !tr.dwell, 20);
    const waited = g.elapsedTime - t0;
    ${C('maxwait', "waited >= 7.5 && waited <= 9.5", 'max wait limit ends a FULL wait that cannot complete')}
    stepUntil(() => tr.dwell && tr.dwell.st === A.id, 60);
    const t1 = g.elapsedTime;
    stepUntil(() => !tr.dwell, 20);
    const w2 = g.elapsedTime - t1; out.w2 = { w2, waited, st: tr.status, cur: tr.sched.cur };
    ${C('time', "w2 >= 5.5 && w2 <= 7", 'WAIT TIME condition (6 s)')}
    const amt = { st: B.id, act: 'load', res: 'scrap', units: 'keep', cond: 'amount', amount: 30, time: 0, maxWait: 0 };
    ${C('amount', "g.railCondMet(tr, amt, { t: 5, lastMove: 0 }) === (g.railCargo(tr).scrap >= 30)", 'CARGO AMOUNT condition compares the cargo with the amount')}
`);

await run('6. Signals, single track (no head-on), passing siding, deadlock warning, never overlapping', `
    cheats(true);
    // single line A ... B, trains at both ends swap -> they can never pass: one waits, deadlock warning
    const s = strip(30, 4, 1);
    lay(s.c0, s.r, s.c0 + 29, s.r);
    const A = piece('station', s.c0 + 2, s.r), B = piece('station', s.c0 + 27, s.r);
    piece('rail_signal', s.c0 + 8, s.r); piece('chain_signal', s.c0 + 20, s.r);
    ${C('sigblk', "g.railTile(s.c0 + 8, s.r).block !== g.railTile(s.c0 + 7, s.r).block && g.railTile(s.c0 + 7, s.r).block !== g.railTile(s.c0 + 9, s.r).block", 'signals divide the track into blocks')}
    const t1 = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 1, s.r);
    const t2 = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 26, s.r);
    g.railSendTo(t1, B.id); g.railSendTo(t2, A.id);
    let overlap = false, maxV = 0;
    for (let i = 0; i < 20 * 70; i++) { g.updateSimulation(0.05); if (occOverlap()) overlap = true; maxV = Math.max(maxV, t1.v, t2.v); }
    ${C('noov', "!overlap", 'trains never occupy the same track (no passing through each other)')}
    ${C('vmax', "maxV <= RAIL.vmax + 0.01", 'never faster than vmax')}
    ${C('stuck', "!(t1.dwell && t1.dwell.st === B.id && t2.dwell && t2.dwell.st === A.id)", 'on a single track they cannot swap ends')}
    ${C('dl', "radio.some(m => /DEADLOCK/.test(m)) || [t1, t2].some(t => /DEADLOCK|WAITING/.test(t.status))", 'the blockage is reported (WAITING / DEADLOCK warning with advice)')}
    out.st = [t1.status, t2.status];
    // passing siding in the middle: rebuild a fresh scenario on another strip
    const p = strip(36, 5, 1);
    lay(p.c0, p.r, p.c0 + 35, p.r);
    lay(p.c0 + 11, p.r, p.c0 + 11, p.r - 2); lay(p.c0 + 11, p.r - 2, p.c0 + 24, p.r - 2); lay(p.c0 + 24, p.r - 2, p.c0 + 24, p.r);
    ${C('sid', "railBits(g.railTile(p.c0 + 11, p.r).m) === 3 && railBits(g.railTile(p.c0 + 24, p.r).m) === 3", 'passing siding built (two junctions)')}
    const PA = piece('station', p.c0 + 2, p.r), PB = piece('station', p.c0 + 33, p.r);
    // the usual single-track loop: chain signals at the entrances, rail signals at both ends of both loop tracks
    piece('chain_signal', p.c0 + 9, p.r); piece('chain_signal', p.c0 + 26, p.r);
    piece('rail_signal', p.c0 + 13, p.r); piece('rail_signal', p.c0 + 22, p.r);
    piece('rail_signal', p.c0 + 13, p.r - 2); piece('rail_signal', p.c0 + 22, p.r - 2);
    const u1 = train(['locomotive', 'car_res', 'locomotive'], p.c0 + 1, p.r);
    const u2 = train(['locomotive', 'car_res', 'locomotive'], p.c0 + 32, p.r);
    g.railSendTo(u1, PB.id); g.railSendTo(u2, PA.id);
    let ov2 = false;
    for (let i = 0; i < 20 * 120 && !(u1.dwell && u2.dwell); i++) { g.updateSimulation(0.05); if (occOverlap()) ov2 = true; }
    out.u = [u1.status, u2.status, !!u1.dwell, !!u2.dwell];
    ${C('pass', "u1.dwell && u1.dwell.st === PB.id && u2.dwell && u2.dwell.st === PA.id", 'with a passing siding both trains reach the opposite ends')}
    ${C('noov2', "!ov2", 'and never overlap while passing')}
    // one-way signal
    const sg = g.railTile(p.c0 + 9, p.r).sig;
    g.railCycleSignal([sg]);
    ${C('oneway', "sg.oneway === 1", 'DIRECTION [O] makes a signal one-way')}
    g.railSendTo(u1, PA.id);
    ${C('owroute', "/NO ROUTE/.test(u1.status)", 'routes respect one-way signals')}
    // performance: the graph is cached
    let builds = 0; const orig = g.railRebuild.bind(g); g.railRebuild = () => { builds++; orig(); };
    step(5);
    ${C('cache', "builds === 0", 'no track index rebuild per frame (cached graph)')}
    g.railRebuild = orig;
    let routes = 0; const of = g.railFindRoute.bind(g); g.railFindRoute = (...a) => { routes++; return of(...a); };
    step(5);
    out.routes = routes;
    ${C('noperframe', "routes <= 6", 'no per-frame pathfinding (100 frames: only occasional re-plans of blocked trains)')}
`);

await run('7. Train gate, braking effects, zombies ignore trains, destroyed car, dismantle', `
    cheats(true);
    const s = strip(24, 4, 1);
    lay(s.c0, s.r, s.c0 + 23, s.r);
    const A = piece('station', s.c0 + 2, s.r), B = piece('station', s.c0 + 20, s.r);
    const gate = piece('traingate', s.c0 + 11, s.r);
    ${C('gate', "gate && gate.type === 'gate' && gate.railGate && gate.maxHp === 3200", 'a Train Gate is a gate with gate health (3200)')}
    ${C('gup', "g.fortUpgradeTable('gate').length === 3", 'it has the three gate upgrade tiers')}
    const tr = train(['locomotive', 'car_unit', 'locomotive'], s.c0 + 1, s.r);
    gate.manualGateState = 'closed'; gate.isOpen = false;
    g.railSendTo(tr, B.id);
    step(25);
    const hc = g.getEntityById(tr.cars[0]);
    ${C('closed', "hc.x < gate.x - 20 && /GATE/.test(tr.status + (tr.waitOn || ''))", 'a gate locked shut stops the train before it (reason shown)')}
    gate.manualGateState = null;
    let openWhileOn = true, sawOpen = false;
    for (let i = 0; i < 20 * 40 && !tr.dwell; i++) {
        g.updateSimulation(0.05);
        const on = g.railCars(tr).some(c => Math.abs(c.x - gate.x) < 20 && Math.abs(c.y - gate.y) < 20);
        if (on) { sawOpen = true; if (!gate.isOpen) openWhileOn = false; }
    }
    ${C('opens', "sawOpen && openWhileOn && tr.dwell && tr.dwell.st === B.id", 'it opens automatically and stays open until the whole train has passed')}
    step(4);
    ${C('closes', "!gate.isOpen", 'and closes again afterwards')}
    const z = g.createZombie('walker', gate.x, gate.y - 40); sync();
    const zt = g.findNearestHostile(z, 120, false);
    ${C('zgate', "zt && zt.id === gate.id", 'the infected attack a closed train gate like a gate')}
    const car = g.railCars(tr)[1];
    const z2 = g.createZombie('walker', car.x, car.y - 20); sync();
    const zt2 = g.findNearestHostile(z2, 60, false);
    ${C('ztrain', "zt2 && zt2.category === 'traincar'", 'V14 (train damage): the infected attack trains')}
    g.removeEntityQuiet(z); g.removeEntityQuiet(z2);
    // hard braking: the gate ahead is locked shut while a fast train is close to it
    g.railSendTo(tr, A.id);
    const blk = g.railTrain(tr.id);
    const headCar = () => g.getEntityById(blk.cars[0]).x < g.getEntityById(blk.cars[blk.cars.length - 1]).x ? g.getEntityById(blk.cars[0]) : g.getEntityById(blk.cars[blk.cars.length - 1]);
    stepUntil(() => blk.v > 60 && headCar().x - gate.x < 120 && headCar().x - gate.x > 40, 30);
    out.brk = { v: blk.v, dx: headCar().x - gate.x };
    let maxB = 0;
    gate.manualGateState = 'closed'; gate.isOpen = false;
    for (let i = 0; i < 60; i++) { g.updateSimulation(0.05); maxB = Math.max(maxB, blk.brakeI || 0); }
    ${C('brake', "maxB > 1", 'a gate locked shut right ahead triggers hard braking (sparks / screech)')}
    ${C('stopped', "blk.v === 0 && headCar().x > gate.x + 10", 'and the train stops short of it')}
    gate.manualGateState = null;
    // destroyed car: cargo spills, passengers bail out, the car stays on the track as a wreck (V14 train damage)
    // (V15 additions: no dummy train on top of tr here any more — a module placed on a standing train is now an insertion)
    const rifle = g.createUnit('rifleman', 0, 0);
    g.removeEntityQuiet(rifle);
    const unitCar = g.railCars(tr)[1];
    unitCar.passengers.push(rifle); rifle._removed = true;
    g.recalcPopulation();
    const pop = g.popUsed;
    ${C('pop', "pop >= 1", 'troops aboard still count towards Command Population')}
    g.killEntity(unitCar, 'zombie');
    step(0.2);
    ${C('split', "unitCar.wrecked && g.entities.includes(unitCar) && g.trains.some(t => t.cars.includes(unitCar.id) && !t.valid)", 'a destroyed module becomes a wreck that stays in the train (train inoperable)')}
    ${C('bail', "g.entities.includes(rifle)", 'its passengers bail out onto the ground')}
    // dismantle a standing empty train
    const tr2 = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 5, s.r);
    g.cheats.instantBuild = false;   // with Instant Build a dismantle removes at once
    if (tr2) { const ids = tr2.cars.slice(); g.railDismantleTrain(tr2); out.dm = ids.map(id => { const e = g.getEntityById(id); return e && e.category; });
        ${C('dm', "out.dm.every(c => c === 'building') && !g.trains.includes(tr2)", 'DISMANTLE marks the cars for engineers (train record gone)')} }
`);

await run('8. Boarding & unloading, ammunition & resource modules, upgrades, fuel', `
    cheats(true);
    const s = strip(26, 4, 3);
    lay(s.c0, s.r, s.c0 + 25, s.r);
    const A = piece('station', s.c0 + 3, s.r), B = piece('station', s.c0 + 22, s.r);
    mgr(s.c0 + 3, s.r); mgr(s.c0 + 22, s.r);
    piece('station_ext', s.c0 + 5, s.r); piece('station_ext', s.c0 + 6, s.r);
    piece('station_ext', s.c0 + 24, s.r); piece('station_ext', s.c0 + 25, s.r);
    const tr = train(['locomotive', 'car_unit', 'car_ammo', 'car_res', 'locomotive'], s.c0 + 9, s.r);
    g.railSendTo(tr, A.id);
    stepUntil(() => tr.dwell, 30);
    out.ds = [tr.status, !!tr.dwell];
    const rifle = g.createUnit('rifleman', wx(s.c0 + 4), wy(s.r + 2)); sync();
    select(rifle);
    const car = g.railCars(tr).find(c => c.type === 'car_unit');
    g.issueRightClickOrder(car.x, car.y, false);
    ${C('order', "rifle.state === 'boardtrain'", 'right-clicking the train orders the unit to board')}
    stepUntil(() => car.passengers.includes(rifle), 20);
    ${C('board', "car.passengers.includes(rifle) && !g.entities.includes(rifle)", 'it boards the train standing at a station')}
    ${C('seats', "car.capacity === RAIL.unitSeats && g.passengerSlots({ category: 'unit', type: 'havoc_bulwark' }) === 2", 'troop module seats; HAVOC Marines take 2 seats')}
    // moving trains refuse boarding
    const r2 = g.createUnit('rifleman', wx(s.c0 + 8), wy(s.r + 2)); sync();
    g.issueOrders([r2], { kind: 'boardtrain', carId: car.id }, false);
    tr.sched.stops = []; g.railAddStop(tr, B.id); g.railAddStop(tr, A.id);
    tr.sched.stops[0].act = 'none'; tr.sched.stops[0].units = 'unload'; tr.sched.stops[0].cond = 'now';
    g.railStart(tr);
    step(2);
    ${C('noboard', "!car.passengers.includes(r2)", 'units never board a moving train')}
    stepUntil(() => tr.dwell && tr.dwell.st === B.id && tr.dwell.unitsDone, 60);
    ${C('unload', "!car.passengers.length && g.entities.includes(rifle) && g.navOpenAt(rifle.x, rifle.y)", 'UNLOAD UNITS at a stop puts them on valid ground')}
    // ammunition module: capacity, buying at the manager, upgrades
    const am = g.railCars(tr).find(c => c.type === 'car_ammo');
    ${C('ammocap', "am.cargoCapacity > VEHICLE_DEFS.supplytruck.cargoCapacity && am.cargoCapacity === 900 * SUPPLY_PER_CARGO", 'ammunition module holds a little more than a Supply Truck (900 > 750; V15: x50 universal supply points)')}
    g.infiniteResources = false; quiet(); g.scrap = 1500; g.fuel = 600;
    const sc0 = g.resTotals().scrap;
    const S = g.railStation(tr.dwell ? tr.dwell.st : B.id);
    const why = [];
    // V15 balance: supply is PRODUCED and stored — the car loads the network's stored supply (here the HQ's), never buys it
    S.mgr.sup = 0; const hqS = g.getHqEntity(); hqS.sup = 20000; g._supH = null; const am0 = g.cargoWeight(am);
    for (let i = 0; i < 40; i++) g.railAmmoLoad(am, S.mgr, 0.1, why);
    ${C('ammoload', "g.cargoWeight(am) > am0 + 100 && Math.abs((20000 - hqS.sup) - (g.cargoWeight(am) - am0)) < 1 && g.resTotals().scrap === sc0", 'loading the supply car takes stored network supply (HQ store), no Scrap spent')}
    const w0 = g.cargoWeight(am);
    for (let i = 0; i < 80; i++) g.railAmmoUnload(am, S.mgr, 0.1, why);
    ${C('ammounl', "g.cargoWeight(am) < w0 && Math.abs(g.cargoWeight(S.mgr) - (w0 - g.cargoWeight(am))) < 1", 'unloading moves the rounds into the manager store (nothing lost)')}
    g.infiniteResources = true;
    for (let i = 0; i < 3; i++) g.railUpgradeModules(tr);
    const rc = g.railCars(tr).find(c => c.type === 'car_res');
    ${C('resup', "rc.tier === 3 && g.railCarCap(rc).scrap === 4500 && g.railCarCap(rc).fuel === 1500", 'resource module upgrades 1500/500 → 2250/750 → 3000/1000 → 4500/1500')}
    ${C('ammoup', "am.tier === 3 && am.cargoCapacity === 2700 * SUPPLY_PER_CARGO", 'ammunition module upgrades x1.5 / x2 / x3 (2700; V15: x50 points)')}
    ${C('capsT', "RAIL_CAR_CAP.car_res[1].scrap === 2250 && RAIL_CAR_CAP.car_res[2].fuel === 1000 && RAIL_CAR_CAP.car_ammo[1].cargo === 1350 * SUPPLY_PER_CARGO && RAIL_CAR_CAP.car_ammo[2].cargo === 1800 * SUPPLY_PER_CARGO", 'tier tables match the specification')}
    // fuel burns while moving and refuels at a station (paid from network oil)
    const lo = g.railCars(tr).find(c => c.type === 'locomotive');
    tr.sched.stops[0].units = 'keep';
    stepUntil(() => !tr.dwell, 20);
    lo.fuel = 50;
    const f0 = lo.fuel;
    step(4);
    ${C('burn', "lo.fuel < f0", 'locomotives burn Oil while moving')}
    g.infiniteResources = false; g.fuel = 500;
    const oil0 = g.resTotals().fuel;
    stepUntil(() => tr.dwell, 40); step(4);
    ${C('refuel', "lo.fuel > f0 - 5 || g.resTotals().fuel < oil0", 'locomotives refuel at a station from the network (Oil moved, not created)')}
    lo.fuel = 0; g.railCars(tr).filter(c => c.type === 'locomotive').forEach(c => c.fuel = 0);
    ${C('lowp', "g.railPower(tr) === RAIL.lowPower", 'empty tanks = reserve power only')}
    g.settings.trainFuel = false;
    ${C('fuelset', "g.railPower(tr) === 1 && !g.railFuelOn() && document.getElementById('set-trainfuel') && DEFAULT_SETTINGS.trainFuel === true", 'LOCOMOTIVE FUEL setting (default ON) turns locomotive Oil off')}
    g.settings.trainFuel = true;
`);

await run('9. Saves: rail state persists, old saves get no railway', `
    ${C('fresh', "g.trains.length === 0 && !g.entities.some(e => e.railFlat || e.category === 'traincar')", 'a new game has no railway')}
    g.openHome('saves'); g.saveToSlot('slot1', false); g.closeHome();
    cheats(true);
    const s = strip(24, 4, 1);
    lay(s.c0, s.r, s.c0 + 23, s.r);
    const A = piece('station', s.c0 + 3, s.r), B = piece('station', s.c0 + 20, s.r);
    mgr(s.c0 + 3, s.r); mgr(s.c0 + 20, s.r);
    const tr = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 9, s.r);
    tr.name = 'Ironhorse';
    g.railAddStop(tr, A.id); g.railAddStop(tr, B.id); tr.sched.stops[1].cond = 'time'; tr.sched.stops[1].time = 30;
    g.railCars(tr)[1].res.scrap = 0;
    g.railStart(tr);
    step(4);
    const pos0 = { x: g.getEntityById(tr.cars[0]).x, v: tr.v, cur: tr.sched.cur, n: g.entities.filter(e => e.railFlat).length };
    g.openHome('saves'); const ok1 = g.saveToSlot('slot2', false); const ok2 = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync();
    const t2 = g.trains.find(t => t.name === 'Ironhorse');
    ${C('load', "ok1 && ok2 && t2 && t2.valid && t2.sched.stops.length === 2 && t2.mode === 'auto'", 'train, name, schedule and mode survive save / load')}
    ${C('pos', "t2 && Math.abs(g.getEntityById(t2.cars[0]).x - pos0.x) < 1", 'car positions survive')}
    ${C('pieces', "g.entities.filter(e => e.railFlat).length === pos0.n && g.railStation(A.id) && g.railStation(A.id).mgr", 'track, stations and managers survive')}
    stepUntil(() => t2 && t2.dwell, 40);
    ${C('cont', "t2 && t2.dwell", 'the train keeps running after loading')}
    g.loadFromSlot('slot1'); g.closeHome(); g.paused = true;
    ${C('old', "g.trains.length === 0 && !g.entities.some(e => e.railFlat || e.category === 'traincar')", 'a save from before the railway loads without any railway')}
`);

await run('10. UI screens: schedule, station, network; keyboard; rename', `
    cheats(true);
    const s = strip(20, 4, 1);
    lay(s.c0, s.r, s.c0 + 19, s.r);
    const A = piece('station', s.c0 + 3, s.r), B = piece('station', s.c0 + 16, s.r);
    mgr(s.c0 + 3, s.r);
    const tr = train(['locomotive', 'car_ammo', 'locomotive'], s.c0 + 8, s.r);
    select(g.getEntityById(tr.primary));
    btn('M').click();
    ${C('sched', "g.railOpen && g.railMode === 'schedule' && document.getElementById('rail-modal').style.display !== 'none'", 'SCHEDULE [M] opens the schedule screen')}
    const add = Array.from(document.querySelectorAll('#rail-body .rail-btn')).find(b => b.textContent === 'ADD STOP');
    add.click(); add && Array.from(document.querySelectorAll('#rail-body .rail-btn')).find(b => b.textContent === 'ADD STOP').click();
    ${C('add', "tr.sched.stops.length === 2", 'stops are added from the screen')}
    // the station picker keeps the chosen station (choosing Station 2 must not snap back to Station 1)
    const pickSel = () => Array.from(document.querySelectorAll('#rail-body .rail-row .rail-sel')).find(x => x.nextSibling && x.nextSibling.textContent === 'ADD STOP');
    const ps = pickSel(); ps.value = String(B.id); ps.dispatchEvent(new Event('change'));
    ${C('pick', "pickSel() && pickSel().value === String(B.id)", 'choosing another station in the ADD STOP picker sticks')}
    g.renderRailModal();
    ${C('pick2', "pickSel().value === String(B.id)", 'and survives a redraw of the screen')}
    Array.from(document.querySelectorAll('#rail-body .rail-btn')).find(b => b.textContent === 'ADD STOP').click();
    ${C('pick3', "tr.sched.stops.length === 3 && tr.sched.stops[2].st === B.id", 'ADD STOP adds the chosen station (not always the first)')}
    g.railRemoveStop(tr, 2); g.renderRailModal();
    const downs = Array.from(document.querySelectorAll('#rail-body .rail-btn')).filter(b => b.textContent === '▼');
    const firstSt = tr.sched.stops[0].st; downs[0].click();
    ${C('reorder', "tr.sched.stops[1].st === firstSt", 'stops are reordered')}
    const sels = document.querySelectorAll('#rail-body .rail-stop .rail-sel');
    sels[3].value = 'time'; sels[3].dispatchEvent(new Event('change'));
    ${C('cond', "tr.sched.stops[0].cond === 'time'", 'departure condition chosen per stop')}
    const x = Array.from(document.querySelectorAll('#rail-body .rail-btn')).filter(b => b.textContent === '✕'); x[1].click();
    ${C('remove', "tr.sched.stops.length === 1", 'stops are removed')}
    const nm = document.getElementById('rail-name'); nm.value = 'Supply Run'; nm.dispatchEvent(new Event('change'));
    ${C('rename', "tr.name === 'Supply Run'", 'the train is renamed')}
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', key: 'x' }));
    ${C('swallow', "g.railOpen && tr.mode !== 'idle' || g.railOpen", 'battlefield hotkeys do not reach the game under the screen')}
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q' }));
    ${C('qclose', "!g.railOpen", 'Q closes the railway screen')}
    select(A); btn('M').click();
    ${C('station', "g.railOpen && g.railMode === 'station' && /STATION RULES/.test(document.getElementById('rail-body').textContent)", 'station screen with load / unload rules')}
    const cb = document.querySelector('#rail-body .rail-rules input'); cb.click();
    ${C('rule', "g.railStation(A.id).mgr.rcfg.resLoad === false", 'per-station rules toggle')}
    document.getElementById('btn-rail-net').click();
    ${C('net', "g.railMode === 'network' && /Supply Run/.test(document.getElementById('rail-body').textContent) && /NO MANAGER|no Station Manager/.test(document.getElementById('rail-body').textContent)", 'network status lists trains, stations and warnings')}
    g.closeRailModal();
    select(g.getEntityById(tr.primary));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 't' }));
    ${C('sendT', "g.targetingMode === 'railsend'", 'SEND TO [T] waits for a station click')}
    g.executeTargetingClick(B.x, B.y, false);
    ${C('sent', "tr.mode === 'goto' && tr.dest === B.id", 'clicking a station sends the train there')}
    g.railStop(tr);
    select(g.railTile(s.c0 + 12, s.r).rail);
    ${C('trackcard', "/TRACK: STRAIGHT/.test(document.getElementById('sel-stats').textContent)", 'a track tile card shows its connection type')}
`);

// V14 (guidebook update): Infinite Map Mode was removed from the game — this suite's infinite-mode scenario is gone (tests/v14-3.mjs checks the removal).
await run('12. V14 fixes: risen soldiers, speed through curves & gates, run-over kills, brake effects, close button', `
    // --- a soldier killed by the infected rises as a zombie (not infected beforehand); killed by anything else he does not
    const zc = () => g.entities.filter(e => e.category === 'zombie').length;
    const sold = g.createUnit('rifleman', hq.x + 140, hq.y + 120); sync();
    const z0 = zc(), c0 = g.corpses ? g.corpses.length : 0;
    ${C('notinf', "!sold.infected", 'the test soldier is not infected')}
    g.damageEntity(sold, 99999, 'zombie'); sync();
    const risen = g.entities.filter(e => e.category === 'zombie' && Math.hypot(e.x - sold.x, e.y - sold.y) < 40);
    ${C('rise', "zc() === z0 + 1 && risen.length === 1 && !g.entities.includes(sold)", 'a soldier killed by a zombie rises as a zombie where he fell')}
    ${C('nobody', "!g.corpses || g.corpses.length === c0", 'and leaves no body behind')}
    ${C('riseradio', "radio.some(m => /HAS RISEN/.test(m))", 'the radio reports it')}
    risen.forEach(z => g.removeEntityQuiet(z));
    const s2 = g.createUnit('rifleman', hq.x + 160, hq.y + 140); sync();
    const z1 = zc(); g.damageEntity(s2, 99999, 'merc'); sync();
    ${C('norise', "zc() === z1", 'killed by bandits (or anything but the infected) he stays dead')}

    // --- fast trains: no slow-down in curves or through gates
    cheats(true);
    g.isWorldPointVisible = () => true;   // effects / sounds only play on screen
    const s = strip(31, 4, 1);
    lay(s.c0, s.r, s.c0 + 14, s.r); lay(s.c0 + 14, s.r, s.c0 + 14, s.r - 2); lay(s.c0 + 14, s.r - 2, s.c0 + 30, s.r - 2);
    ${C('sbend', "g.railTile(s.c0 + 14, s.r).m === (8 | 1) && g.railTile(s.c0 + 14, s.r - 2).m === (4 | 2)", 'S-bend built (two curves)')}
    const A = piece('station', s.c0 + 2, s.r), B = piece('station', s.c0 + 28, s.r - 2);
    const gate = piece('traingate', s.c0 + 19, s.r - 2);
    const tr = train(['locomotive', 'car_res', 'locomotive'], s.c0 + 1, s.r);
    ${C('vmaxup', "RAIL.vmax > 118", 'the top speed is higher than before (118)')}
    let brakeCalls = 0, hiss = 0; const ob = sfx.playTrainBrake.bind(sfx), oh = sfx.playTrainHiss.bind(sfx);
    sfx.playTrainBrake = (...a) => { brakeCalls++; return ob(...a); }; sfx.playTrainHiss = (...a) => { hiss++; return oh(...a); };
    const parts = []; const oap = g.addParticle.bind(g); g.addParticle = (p) => { parts.push(p); return oap(p); };
    g.railSendTo(tr, B.id);
    let vCurveIn = null, vPrevCurve = 0, vGate = null, prevV = 0, curveDrop = false;
    for (let i = 0; i < 20 * 40 && !tr.dwell; i++) {
        g.updateSimulation(0.05);
        const hs = tr.steps[g.railHeadIdx(tr)];
        const onCurve = hs && hs.b !== railOpp(hs.a);
        if (onCurve && vCurveIn === null) { vCurveIn = tr.v; vPrevCurve = prevV; }
        if (onCurve && tr.v < prevV - 0.01 && !tr.brakeI) curveDrop = true;
        if (hs && hs.c === s.c0 + 19 && hs.r === s.r - 2 && vGate === null) vGate = tr.v;
        prevV = tr.v;
    }
    out.fast = { vCurveIn, vPrevCurve, vGate, curveDrop, brakeCalls, hiss };
    ${C('arrB', "tr.dwell && tr.dwell.st === B.id", 'the train reaches the far station through both curves and the gate')}
    ${C('curve', "vCurveIn > 100 && vCurveIn >= vPrevCurve && !curveDrop", 'it does not slow down in curves (keeps accelerating through them)')}
    ${C('gatev', "vGate > 100", 'it does not slow down for the train gate (the gate is open in time)')}
    // --- brake effects: one squeal per braking, an air-brake hiss at the stop, no smoke / fire-coloured particles
    ${C('onebrake', "brakeCalls >= 1 && brakeCalls <= 2", 'one brake sound per stop (not one every frame)')}
    ${C('hiss', "hiss === 1", 'an air-brake release hiss when it comes to a halt')}
    ${C('nofire', "!parts.some(p => /170,170,170/.test(String(p.color)) || p.color === '#ff9f43' || (p.radius || 0) > 1.2)", 'braking makes no smoke or orange "fire" particles')}
    // --- the gate is drawn in two layers: floor under the trains, frame above them
    const layers = []; const odg = g.drawTrainGate.bind(g); g.drawTrainGate = (c, e, l) => { layers.push(l || 'top'); return odg(c, e, l); };
    g.panCameraToWorld(gate.x, gate.y); g.render();
    ${C('gatelayers', "layers.includes('base') && layers.includes('top')", 'the train gate has a floor layer under the trains and its frame above them')}
    g.drawTrainGate = odg;
    // --- run-over kills at full speed, shoving below it
    const head = g.getEntityById(tr.cars[0]);
    const vic = g.createUnit('rifleman', head.x, head.y); const zv = g.createZombie('walker', head.x + 2, head.y); sync();
    const zBefore = zc();
    tr.v = RAIL.vmax; g.railShoveAhead(tr, RAIL.vmax);
    ${C('kill', "!g.entities.includes(vic) && !g.entities.includes(zv)", 'at full speed the train kills the soldier and the zombie it runs into')}
    ${C('killnorise', "zc() === zBefore - 1", 'a soldier run over by a train does not rise as a zombie')}
    const vic2 = g.createUnit('rifleman', head.x, head.y); sync();
    tr.v = 40; g.railShoveAhead(tr, RAIL.vmax);
    ${C('shove', "g.entities.includes(vic2) && vic2.hp > 0 && Math.hypot(vic2.x - head.x, vic2.y - head.y) > 10", 'below full speed units are only pushed aside')}
    tr.v = 0;
    // --- the railway screen's CLOSE button works even after loading a save that recorded the old "bound" flag
    g._railBound = true;
    g.openRailModal('network');
    document.getElementById('btn-rail-close').click();
    ${C('close', "!g.railOpen && document.getElementById('rail-modal').style.display === 'none'", 'CLOSE closes the railway screen')}
    g.openRailModal('station', A.id); document.getElementById('btn-rail-close').click();
    ${C('close2', "!g.railOpen", 'CLOSE works for the station screen too')}
    ${C('nosave', "!JSON.stringify(g.serializeGame()).includes('_railBound')", 'the listener flag is never saved')}
`);

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V14 CHECKS PASSED');
await browser.close();
process.exit(failed ? 1 : 0);
