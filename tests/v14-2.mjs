// V14 world update verification ("DEADZONE V14 UPDATE: survivor system overhaul, rogue mercenary factions, rooftop
// combat, expanded New York & ruined starting base" — still V14): version, New York 1.5x (bridges / hives / start /
// validation / old layouts kept), ruined starting base (functional HQ, no duplicated resources, working depot, broken
// walls restored by engineers with cost / cooldown / enemy rules, damaged rail yard + ONE damaged train repaired car by
// car), shelters (5-10, spread exits, old saves untouched), fortified survivor compounds (solid walls, entrances, allied
// fire passes, defenders react), rooftop survivors (roof access only, contact, fall on collapse), roaming civilians /
// militia (flee, fight, avoid bases, contact, caps), mercenary outposts / fortresses / communities (walls by tier,
// emplacements, vehicles of existing types, no artillery, raids only after 1200 s, staggered, defenders stay, persist
// through saves, periodic outposts), rooftop combat (stairwell climb, edge-only fire, concealment, Spitters, explosions,
// collapse falls, Stop / Shift), train passenger visuals (no duplicates), saves (old saves get nothing duplicated),
// infinite mode, performance.
//   run:  node tests/v14-2.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const H = `
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const stepUntil = (fn, s) => { for (let i = 0; i < s * 20 && !fn(); i++) g.updateSimulation(0.05); return fn(); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const clearNear = (x, y, r) => g.entities.filter(e => (e.faction === 'zombie' || e.category === 'merc') && Math.hypot(e.x - x, e.y - y) < r).forEach(z => g.removeEntityQuiet(z));
    const clearZombies = () => g.entities.filter(e => e.category === 'zombie').forEach(z => g.removeEntityQuiet(z));
    const sync = () => g.buildSpatialGrid();
    const hq = g.getHqEntity();
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const roofOf = (u) => u.roof ? g.structByKey(u.roof) : null;
`;

async function run(name, body, opts = {}) {
    if (process.env.V142_ONLY && !process.env.V142_ONLY.split(',').includes(name.split('.')[0])) return {};
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(opts.settings || {})});
        document.getElementById('btn-deploy').click(); g0.paused = true;
        ${H}
        g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {};
        g.showEndModal = () => {};
        const out = {};
        try {
        ${body}
        } catch (e) { out.c_zz_exception = [false, 'scenario threw: ' + (e && e.stack || e)]; }
        return out; })()`);
    if (process.env.V142_DEBUG) console.log(JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('c_')))).slice(0, 20000));
    for (const [k, v] of Object.entries(r)) if (k.startsWith('c_')) check(!!v[0], v[1]);
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
    return r;
}
const C = (name, cond, msg) => `out.c_${name} = [!!(${cond}), ${JSON.stringify(msg)} + ''];`;
// message computed in the page (msgExpr is page-side JavaScript)
const C2 = (name, cond, msgExpr) => `out.c_${name} = [!!(${cond}), String(${msgExpr})];`;

// ---------------------------------------------------------------------------------------------------------------
await run('1. Version & New York 1.5x', `
    ${C('ver', "GAME_VERSION === 'V14' && document.title.includes('V14')", 'still V14 (no V15)')}
    const L = g.layout;
    ${C('layout', "g.layoutId === 'nyc3' && MAP_COLS === 240 && MAP_ROWS === 264 && L.scale === 1.5", 'new New York games use the 1.5x layout nyc3 (240 x 264 = 1.5 x 160 x 176)')}
    ${C('old', "STD_LAYOUTS.nyc2 && STD_LAYOUTS.nyc && STD_LAYOUTS.nyc2.cols === 160 && STD_LAYOUTS.nyc.cols === 128", 'the V11.1 / V11.2 layouts stay registered for their saves')}
    ${C('valid', "g.mapReport && g.mapReport.ok && g.mapReport.issues.length === 0", 'the structural validation (roads connected, bridges, structures, objectives reachable) passes')}
    const br = L.bridges;
    ${C('bridges', "br.length === 10 && br.filter(b => b.dir === 'N').length === 1 && br.filter(b => b.dir === 'W').length === 4 && br.filter(b => b.dir === 'E').length === 5", 'exactly 10 bridges: 1 north, 4 west, 5 east')}
    const cars = g.entities.filter(e => e.abandoned && g.bridgeAtTile(Math.floor(e.x / T), Math.floor(e.y / T))).length;
    ${C('bcars', "cars > 0", 'abandoned cars stand on the bridge decks')}
    const b0 = br.find(b => b.dir === 'E'); const mid = Math.floor((b0.deck.c0 + b0.deck.c1) / 2);
    ${C('mid', "g.bridgeBuildAllowed(b0.deck.c0 + 1, b0.deck.r0) && !g.bridgeBuildAllowed(b0.deck.c1 - 1, b0.deck.r0)", 'the bridge midpoint construction rule still applies')}
    ${C('hives', "g.entities.filter(e => e.category === 'hive').length === 7", 'the same 7 hives (not more)')}
    const hr = Math.floor(hq.y / T);
    ${C('south', "hr > MAP_ROWS * 0.85", 'the HQ starts at the southern tip')}
    const hv = g.entities.filter(e => e.category === 'hive'); const spreadY = Math.max(...hv.map(h => h.y)) - Math.min(...hv.map(h => h.y));
    ${C('spread', "spreadY > MAP_HEIGHT * 0.45", 'the hives are spread over the larger island')}
    ${C('structs', "g.cityStructures.length > 250", 'the bigger island is filled with city blocks')}
`);

await run('2. Ruined starting base', `
    const sb = g.startBase;
    ${C('rec', "sb && sb.v && sb.depotId && sb.trainId", 'a starting base record is created once per new game')}
    ${C('hq', "hq && !hq.ruined && hq.hp === hq.maxHp", 'the HQ is intact and fully functional')}
    const dep = g.getEntityById(sb.depotId);
    ${C('depot', "dep && dep.type === 'storage' && !dep.underConstruction && !dep.ruined && g.entities.filter(e => e.type === 'storage').length === 1", 'exactly one finished Resource Storage Depot near the HQ')}
    ${C('net', "g.resNet && g.resNetsAt(dep.x, dep.y).length > 0 && g.resConnected(dep)", 'the depot is connected to the HQ storage network')}
    ${C('nodup', "g.scrap === hq.res.scrap && g.fuel === hq.res.fuel && (dep.res ? dep.res.scrap + dep.res.fuel : 0) === 0", 'starting resources are not duplicated (the depot starts empty)')}
    const walls = g.entities.filter(e => e.oldBase && e.type === 'wall');
    const broken = walls.filter(w => w.ruined), standing = walls.filter(w => !w.ruined);
    ${C('walls', "broken.length >= 6 && standing.length >= 3 && standing.every(w => w.hp < w.maxHp)", 'broken (ruined) and damaged standing wall segments surround the base, with gaps')}
    ${C('nonsolid', "broken.every(w => !g.wallTiles.has(Math.floor(w.y / T) * MAP_COLS + Math.floor(w.x / T)))", 'broken sections are not solid (rubble gaps)')}
    const t = g.trains.find(x => x.id === sb.trainId);
    const tc = g.railCars(t).map(c => c.type);
    ${C('train', "t && tc[0] === 'locomotive' && tc[tc.length - 1] === 'locomotive' && tc.length >= 3 && g.trains.filter(x => g.railCars(x).some(c => c.ruined)).length === 1", 'ONE damaged train: locomotive + module(s) + locomotive')}
    ${C('unusable', "!t.valid && /DAMAGED/.test(t.why)", 'the damaged train is unusable until repaired')}
    ${C('station', "g.entities.some(e => e.oldBase && e.type === 'station' && e.ruined) && g.railStationList().length === 0", 'a damaged station (not usable yet) and broken track near the base')}
    ${C('notarget', "(() => { const z = g.createZombie('walker', broken[0].x + 10, broken[0].y); sync(); const f = g.findNearestHostile(z, 60); g.removeEntityQuiet(z); return !f || !f.ruined; })()", 'ruins are never targeted')}
    // restore a car with the engineer (paid once)
    clearNear(hq.x, hq.y, 1500); sync();
    const eng = g.entities.find(e => e.type === 'engineer');
    const car = g.railCars(t).find(c => c.ruined);
    g.updateResourceProducer = () => {}; g.depositIncome = () => {};   // no collector income / bounties while measuring
    const s0 = g.scrap, cost = g.ruinRestoreCost(car);
    g.issueOrders([eng], { kind: 'repair', targetId: car.id }, false);
    stepUntil(() => !car.ruined, 60);
    ${C('car', "!car.ruined && car.hp === car.maxHp", 'an engineer restores a damaged car (walks there, repairs over time)')}
    ${C2('paid', "Math.abs((s0 - g.scrap) - cost.scrap) <= 30", "'the restoration costs resources (' + cost.scrap + ' Scrap, paid once)'")}
    for (const c of g.railCars(t)) if (c.ruined) { g.issueOrders([eng], { kind: 'repair', targetId: c.id }, false); stepUntil(() => !c.ruined, 60); }
    ${C('valid', "t.valid", 'with every car repaired the old train is ONE valid train')}
    // walls: cooldown + enemy rule, upgrade only after restoring
    const w = broken[0];
    ${C('noupg', "g.upgradeWalls([w]) === 0", 'a broken section cannot be upgraded before it is restored')}
    const z = g.createZombie('walker', w.x + 40, w.y); z.speed = 0; sync();
    ${C('enemy', "g.ruinRestoreBlock(w) === 'enemies'", 'a broken wall cannot be restored while enemies are nearby')}
    g.removeEntityQuiet(z); sync();
    g.issueOrders([eng], { kind: 'repair', targetId: w.id }, false);
    stepUntil(() => !w.ruined, 60);
    ${C('wall', "!w.ruined && w.hp === w.maxHp && g.wallTiles.get(Math.floor(w.y / T) * MAP_COLS + Math.floor(w.x / T)) === w", 'an engineer restores a broken wall: full HP, intact art, solid again')}
    ${C('cd', "g.fortRepairCooldown(w) > 170", 'restoring a wall starts the normal repair cooldown')}
    g.scrap = 3000;
    ${C('upg', "g.upgradeWalls([w]) === 1", 'a restored wall can be upgraded')}
    // the station and manager restored -> usable station
    for (const e of g.entities.filter(e => e.oldBase && e.ruined && (e.type === 'station' || e.type === 'stationmgr' || e.type === 'rail'))) { g.scrap = 3000; g.issueOrders([eng], { kind: 'repair', targetId: e.id }, false); stepUntil(() => !e.ruined, 60); }
    ${C('stOk', "g.railStationList().length === 1", 'the restored station and manager become a usable station')}
`);

await run('3. Shelters: 5-10 survivors, spread exits, old saves untouched', `
    const sh = g.entities.filter(e => e.category === 'shelter');
    ${C2('n', "sh.length > 0 && sh.every(s => s.occupants.length >= 5 && s.occupants.length <= 10)", "'every newly generated shelter holds 5-10 survivors (' + sh.map(s => s.occupants.length).join(',') + ')'")}
    const s0 = sh[0]; clearNear(s0.x, s0.y, 600);
    const u = g.createUnit('rifleman', s0.x + 30, s0.y); sync();
    const before = g.entities.length, n = s0.occupants.length;
    g.openShelter(s0, u);
    const fresh = g.entities.slice(before);
    let minD = 1e9; for (let i = 0; i < fresh.length; i++) for (let j = i + 1; j < fresh.length; j++) minD = Math.min(minD, Math.hypot(fresh[i].x - fresh[j].x, fresh[i].y - fresh[j].y));
    ${C('exits', "fresh.length === n && fresh.every(f => f.faction === 'player' && g.isTileOpen(Math.floor(f.x / T), Math.floor(f.y / T))) && minD >= 12", 'a breached shelter lets every survivor out onto separate, valid, non-overlapping spots')}
    // an old save's shelter keeps its occupants
    const sh2 = sh[1] || sh[0];
    const save = g.serializeGame();
    const recs = JSON.stringify(save);
    const old = JSON.parse(recs);
    const grp = old.entities.find(gp => gp.items && gp.items.some(it => it.id === sh2.id));
    if (grp) { const it = grp.items.find(x => x.id === sh2.id); it.occupants = ['civilian', 'medic']; }
    g.restoreGame(old);
    const back = g.getEntityById(sh2.id);
    ${C('old', "back && back.occupants.length === 2", 'a shelter from an older save keeps its own occupants (nothing regenerated)')}
`);

await run('4. Fortified survivor compounds', `
    explore();
    const op = g.outposts.find(o => o.compound && !o.contacted);
    ${C('cmp', "op && g.outposts.every(o => o.compound)", 'armed outposts are fortified compounds')}
    const walls = g.entities.filter(e => e.type === 'fwall' && e.outpostId === op.id);
    ${C('walls', "walls.length >= 12 && walls.every(w => w.category === 'fort' && w.faction === 'survivor' && w.hp >= 1500 && g.wallTiles.get(Math.floor(w.y / T) * MAP_COLS + Math.floor(w.x / T)) === w)", 'sandbag / scrap walls ring it, strong and solid for every mover')}
    const R = SURV_V14.compoundR, oc = Math.floor(op.x / T), or = Math.floor(op.y / T);
    const doors = [[0, -R], [0, R], [-R, 0], [R, 0]].filter(([dc, dr]) => g.isTileOpen(oc + dc, or + dr) && !g.wallTiles.has((or + dr) * MAP_COLS + oc + dc));
    ${C('door', "doors.length >= 1", 'usable entrances are left open')}
    ${C('plat', "op.platforms && op.platforms.length >= 1", 'raised firing platforms inside')}
    ${C('pass', "!g.wallStopsShot(walls[0], 'survivor') && !g.wallStopsShot(walls[0], 'player') && g.wallStopsShot(walls[0], 'merc') && g.wallStopsShot(walls[0], 'zombie')", 'survivors and their allies shoot over the walls; hostile rounds stop on them')}
    ${C('host', "!g.areHostile('player', 'survivor')", 'the compound is not hostile to the player')}
    // zombies attack the walls
    clearNear(op.x, op.y, 900);
    const w0 = walls[0];
    const zw = g.createZombie('walker', w0.x + (w0.x > op.x ? 30 : -30), w0.y + (w0.y > op.y ? 30 : -30)); sync();
    const tgt = g.findNearestHostile(zw, 60);
    ${C('zwall', "tgt && (tgt.category === 'fort' || tgt.category === 'survivor')", 'the infected can attack the compound walls')}
    g.removeEntityQuiet(zw);
    // defenders react: man the side / platforms facing the threat
    const defs = g.entities.filter(e => e.outpostId === op.id && e.armed);
    const zs = []; for (let k = 0; k < 4; k++) { const z = g.createZombie('walker', op.x + 230 + k * 8, op.y); z.speed = 0; zs.push(z); }
    sync(); step(3);
    ${C('alert', "op.alertUntil > g.elapsedTime && defs.length && defs.some(d => d.elevated || Math.hypot(d.x - op.x - 200, d.y - op.y) < Math.hypot(d.postX - op.x - 200, d.postY - op.y))", 'defenders react to a threat (alert, move to firing positions / platforms)')}
    ${C('fire', "zs.some(z => z._removed || z.hp < z.maxHp)", 'defenders fire on the threat (unlimited survivor ammunition, as before)')}
    // contact
    const u = g.createUnit('rifleman', op.x, op.y + 150); sync(); step(1);
    ${C('contact', "op.contacted && !g.entities.some(e => e.category === 'survivor' && e.outpostId === op.id)", 'contact: the defenders join the player as before')}
`);

await run('5. Stranded rooftop survivors', `
    explore();
    const rc = g.roofCamps[0];
    ${C('camps', "g.roofCamps.length >= 2", 'stranded survivors wait on several intact roofs')}
    const b = g.structByKey(rc.key);
    const mem = g.entities.filter(e => e.roofCampId === rc.id);
    ${C('onroof', "b && mem.length >= 2 && mem.length <= 4 && mem.every(m => m.roof === rc.key && g.roofCellAt(b, m.x, m.y) >= 0)", 'they stand on the roof (2-4 people) with a shelter, supplies and an SOS')}
    ${C('decor', "rc.decor.length === 3", 'rooftop camp visuals (tarp, supplies, SOS sign)')}
    clearNear(b.x, b.y, 900); sync();
    const z = g.createZombie('walker', b.x - 20, b.y + b.pxH + 20); sync(); step(1);
    ${C('nozt', "!mem.some(m => m.id === z.targetId)", 'the infected never target rooftop survivors')}
    g.removeEntityQuiet(z);
    // no automatic rescue: a unit on the street does not make contact
    const acc = g.roofAccessList(b)[0];
    const u = g.createUnit('rifleman', acc.gx, acc.gy); sync(); step(1);   // (on the open access tile itself: the tile beyond it may be another building)
    ${C('street', "!rc.contacted", 'a soldier in the street below does not rescue them (no teleport, no automatic helicopter)')}
    g.issueOrders([u], { kind: 'roof', key: rc.key, x: mem[0].x, y: mem[0].y + 0.1 }, false);
    stepUntil(() => rc.contacted, 40);
    ${C('contact', "rc.contacted && u.roof === rc.key", 'a soldier who climbs the stairwell onto the roof makes contact')}
    const joined = g.entities.filter(e => e.faction === 'player' && e.groupId === rc.groupId);
    ${C('joined', "joined.length === mem.length && joined.every(j => j.roof === rc.key)", 'the survivors join the player and are still on the roof')}
    g.issueOrders(joined, { kind: 'move', x: acc.gx + 40, y: acc.gy + 60 }, false);
    stepUntil(() => joined.every(j => !j.roof && !j.roofClimb), 40);
    ${C('down', "joined.every(j => !j.roof && !j.roofClimb && g.isTileOpen(Math.floor(j.x / T), Math.floor(j.y / T)))", 'they are led down through the access point')}
    // collapse: a rooftop survivor falls
    const rc2 = g.roofCamps.find(c => !c.contacted);
    const m2 = g.entities.find(e => e.roofCampId === rc2.id);
    const b2 = g.structByKey(rc2.key); const hp0 = m2.hp;
    g.destroyStructCell(b2, g.roofCellAt(b2, m2.x, m2.y), m2.x, m2.y, true);
    ${C('fall', "!m2.roof && (m2._removed || m2.hp < hp0) && g.isTileOpen(Math.floor(m2.x / T), Math.floor(m2.y / T))", 'when the roof under them is destroyed they fall to the street (damage, valid spot)')}
`);

await run('6. Roaming civilians & militia', `
    explore(); clearZombies(); sync();
    const caps = g.roamCaps();
    g.roamGroups.slice().forEach(gr => gr.memberIds.forEach(id => { const e = g.getEntityById(id); if (e) g.removeEntityQuiet(e); }));
    g.roamGroups = [];
    const tile = (dx, dy) => { const t = g.findOpenTileNear(Math.floor((hq.x + dx) / T), Math.floor((hq.y + dy) / T), 4); return t; };
    const far = (() => { for (let k = 0; k < 400; k++) { const c = 4 + Math.floor(Math.random() * (MAP_COLS - 8)), r = 4 + Math.floor(Math.random() * (MAP_ROWS * 0.7)); if (g.roamTileOk(c, r, { hqMin: 1500 }) && g.mercCamps.every(m => Math.hypot(m.x - (c * T + 16), m.y - (r * T + 16)) > 1300)) return { c, r }; } return null; })();
    const civ = g.spawnRoamGroup('civ', far);
    ${C('civn', "civ && civ.memberIds.length >= 2 && civ.memberIds.length <= 6", 'roaming civilian groups have 2-6 members')}
    const L0 = g.getEntityById(civ.leaderId);
    step(4);
    const p0 = { x: L0.x, y: L0.y };
    ${C('wander', "civ.dest && civ.mode === 'wander'", 'they wander with a destination (pathfinding)')}
    const z = g.createZombie('walker', L0.x + 120, L0.y); z.speed = 0; z.cooldown = 1e9; z.fireRate = 1e9; sync();
    let sawFlee = false; for (let i = 0; i < 20; i++) { g.updateSimulation(0.05); if (civ.mode === 'flee') sawFlee = true; }
    const d0 = Math.hypot(L0.x - z.x, L0.y - z.y);
    for (let i = 0; i < 60; i++) { g.updateSimulation(0.05); if (civ.mode === 'flee') sawFlee = true; }   // (once out of sight they may wander again)
    ${C('flee', "sawFlee && Math.hypot(L0.x - z.x, L0.y - z.y) > d0", 'they flee infected they notice')}
    const zfar = g.createZombie('walker', L0.x + 900, L0.y); sync();
    ${C('limited', "SURV_V14.roam.civSight < 400", 'perception is limited (they only react to what is near)')}
    g.removeEntityQuiet(z); g.removeEntityQuiet(zfar);
    const u = g.createUnit('rifleman', L0.x + 40, L0.y); sync(); step(1);
    ${C('contact', "!g.roamGroups.includes(civ) && g.entities.filter(e => e.faction === 'player' && e.groupId === civ.groupId).length === civ.memberIds.length", 'reaching them makes them join (rescued like other survivors)')}
    g.removeEntityQuiet(u);
    const mil = g.spawnRoamGroup('militia', far);
    ${C('miln', "mil.memberIds.length >= 3 && mil.memberIds.length <= 7 && mil.memberIds.every(id => g.getEntityById(id).armed)", 'militia patrols have 3-7 armed members')}
    const M0 = g.getEntityById(mil.leaderId);
    const zs = []; for (let k = 0; k < 2; k++) { const zz = g.createZombie('walker', M0.x + 180, M0.y + k * 10); zz.speed = 0; zs.push(zz); }
    sync();
    let sawFight = false; for (let i = 0; i < 30; i++) { g.updateSimulation(0.05); if (mil.mode === 'fight') sawFight = true; }   // (they may finish two walkers inside 1.5 s)
    ${C('fight', "sawFight", 'militia fight small groups of infected')}
    step(6);
    ${C('kill', "zs.some(zz => zz._removed || zz.hp < zz.maxHp)", 'and actually shoot them')}
    zs.forEach(zz => { if (!zz._removed) g.removeEntityQuiet(zz); });
    const horde = []; for (let k = 0; k < 10; k++) { const zz = g.createZombie('walker', M0.x + 200 + (k % 5) * 10, M0.y + Math.floor(k / 5) * 12); zz.speed = 0; horde.push(zz); }
    sync(); step(1);
    ${C('retreat', "mil.mode === 'retreat'", 'militia avoid overwhelming hordes (fall back)')}
    horde.forEach(zz => g.removeEntityQuiet(zz)); sync();
    ${C('nobase', "!g.roamTileOk(Math.floor(hq.x / T) + 4, Math.floor(hq.y / T)) && Array.from({ length: 20 }, () => g.roamPickDest(mil, { x: hq.x + 700, y: hq.y })).every(d => !d || !g.nearPlayerBase(d.x, d.y, SURV_V14.roam.baseAvoid - 1))", 'roaming groups never head into the player base')}
    ${C('nohost', "!g.areHostile('player', 'survivor')", 'roaming militia are not hostile')}
    // caps
    g.worldEnc.nextRoamAt = 0;
    for (let k = 0; k < 12; k++) { g.worldEnc.nextRoamAt = 0; g.updateWorldEncounters(0.05); }
    const civN = g.roamGroups.filter(x => x.kind === 'civ').length, milN = g.roamGroups.length - civN;
    ${C2('caps', "civN <= caps.civ && milN <= caps.militia", "'the number of roaming groups is capped (' + civN + ' civ / ' + milN + ' militia)'")}
`);

await run('7. Mercenary outposts, fortresses & communities', `
    explore();
    const V = (v) => g.mercCamps.filter(c => (c.variant || 'outpost') === v);
    ${C('kinds', "V('outpost').length >= 2 && V('fortress').length >= 1 && V('community').length >= 1 && V('community').length <= V('fortress').length", 'outposts (existing camps), fortresses (fewer) and communities (rare) exist')}
    const fort = V('fortress')[0], com = V('community')[0];
    const fw = g.entities.filter(e => e.campId === fort.id && e.type === 'mwall'), cw = g.entities.filter(e => e.campId === com.id && e.type === 'mwall');
    ${C2('fwall', "fw.length >= 12 && fw.every(w => w.tier === 2 && w.maxHp === g.mercWallHp(2) && w.solidWall)", "'fortress walls are Level-2 walls (' + g.mercWallHp(2) + ' HP, solid)'")}
    ${C('cwall', "cw.length > fw.length && cw.every(w => w.tier === 3 && w.maxHp === g.mercWallHp(3))", 'community walls are Level-3 and form a larger perimeter')}
    ${C('solid', "g.wallTiles.get(Math.floor(fw[0].y / T) * MAP_COLS + Math.floor(fw[0].x / T)) === fw[0] && g.wallStopsShot(fw[0], 'player') && !g.wallStopsShot(fw[0], 'merc')", 'merc walls use the wall mechanics (solid; your rounds stop on them, theirs pass over)')}
    const ft = g.entities.filter(e => e.campId === fort.id && e.type === 'mturret').length, ct = g.entities.filter(e => e.campId === com.id && e.type === 'mturret').length;
    ${C('turrets', "ft >= 2 && ct > ft", 'a few emplacements at fortresses, several at communities')}
    ${C('barracks', "g.getEntityById(fort.bunkerId).type === 'mbarracks' && g.getEntityById(com.bunkerId).type === 'mbarracks'", 'each has a troop production facility (barracks)')}
    ${C('houses', "g.entities.some(e => e.campId === com.id && e.type === 'mhouse')", 'communities have internal structures')}
    const veh = g.entities.filter(e => e.campId === com.id && e.vtype);
    ${C('veh', "veh.length >= 1 && veh.length <= 3 && veh.every(v => ['humvee', 'mrap', 'stryker'].includes(v.vtype) && v.hp === VEHICLE_DEFS[v.vtype].hp && v.ammo > 0 && v.mfuel > 0 && v.radius >= 16)", 'communities field 1-3 armoured vehicles of existing types (HP, ammunition, fuel, collision)')}
    ${C('patrol', "g.entities.some(e => e.campId === com.id && e.patrol) && g.entities.filter(e => e.campId === com.id && e.guard).length >= 4", 'communities have patrols and guarded entrances')}
    const banned = ['artillery', 'silo', 'rockettruck', 'mlrs', 'havoc'];
    ${C('noarty', "!g.entities.some(e => e.faction === 'merc' && (banned.some(b => String(e.type).includes(b) || String(e.vtype || '').includes(b)) || HEAVY_EXPLOSIVE_WEAPONS.has(e.weapon) || e.weapon === 'missile'))", 'no mercenary artillery, missile silos, rocket artillery, nukes or HAVOC')}
    // reinforcement cap
    const cap = fort.maxMembers; fort.reinforceTimer = 0;
    for (let k = 0; k < 40; k++) { fort.reinforceTimer = 0; g.updateMercCamps(0.05); }
    ${C('cap', "g.entities.filter(e => e.category === 'merc' && e.campId === fort.id).length <= cap", 'the barracks trains replacements only up to the garrison cap')}
    // emplacements fire
    const tu = g.entities.find(e => e.campId === fort.id && e.type === 'mturret');
    const zt = g.createZombie('walker', tu.x + 120, tu.y); zt.speed = 0; sync(); tu.cooldown = 0;
    const np = g.projectiles.length; g.updateMercStructure(tu, 0.05);
    ${C('tfire', "g.projectiles.length > np", 'gun emplacements fire on hostiles in range')}
    g.removeEntityQuiet(zt);
    // raids
    g.elapsedTime = 1100; fort.nextRaidAt = 1100; g._raidT = 0; g.updateMercSettlements(0.05);
    ${C('noraid', "!fort.raid", 'no raid before 1200 s of active play')}
    g.elapsedTime = 1250; fort.nextRaidAt = 1250; g._raidT = 0; g.updateMercSettlements(0.05);
    const raid = fort.raid;
    const home = () => g.entities.filter(e => e.category === 'merc' && e.campId === fort.id && !e.raid).length;
    ${C('raid', "raid && raid.ids.length >= 3 && raid.ids.length <= 6", 'after 1200 s a fortress sends a raid of 3-6 mercenaries')}
    ${C('keep', "home() >= MERC_V14.keepDefenders", 'defenders stay home')}
    const deps = raid.ids.map(id => g.getEntityById(id).raid.departAt);
    ${C('stagger', "new Set(deps).size === deps.length", 'raiders leave staggered')}
    const tgt = g.getEntityById(raid.targetId);
    ${C('tgt', "tgt && tgt.faction === 'player'", 'the raid heads for a player structure')}
    // (the march itself, without random encounters on the way: clear the infected around the column)
    for (const id of raid.ids) { const m = g.getEntityById(id); g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - m.x, e.y - m.y) < 2200).forEach(e => g.removeEntityQuiet(e)); }
    sync();
    const d0 = raid.ids.map(id => { const m = g.getEntityById(id); return Math.hypot(m.x - raid.tx, m.y - raid.ty); });
    step(15);
    const d1 = raid.ids.map(id => { const m = g.getEntityById(id); return m ? Math.hypot(m.x - raid.tx, m.y - raid.ty) : 0; });
    ${C('move', "d1.filter((d, i) => d > 0 && d < d0[i] - 250).length >= 2", 'raiders march toward it over valid routes')}
    g._raidT = 0; g.updateMercSettlements(0.05);
    ${C('one', "fort.raid === raid", 'one raid at a time (no endless waves)')}
    const sv = g.serializeGame(); const nx = fort.nextRaidAt;
    g.restoreGame(JSON.parse(JSON.stringify(sv)));
    const f2 = g.mercCamps.find(c => c.id === fort.id);
    ${C('persist', "f2.raid && f2.raid.ids.length === raid.ids.length && g.elapsedTime >= 1250 && f2.raid.ids.every(id => { const m = g.getEntityById(id); return !m || m.raid; })", 'the raid and the active-play clock survive save / load (not reset)')}
    // periodic outposts
    const nOut = g.mercCamps.filter(c => !g.isSettlement(c)).length;
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 0;
    g.worldEnc.nextOutpostAt = 0; g.updateMercSettlements(0.05);
    const nw = g.mercCamps.filter(c => !g.isSettlement(c));
    const fresh = nw[nw.length - 1];
    ${C('outpost', "nw.length === nOut + 1 && fresh.variant === 'outpost' && Math.hypot(fresh.x - g.getHqEntity().x, fresh.y - g.getHqEntity().y) > 2000 && !g.nearPlayerBase(fresh.x, fresh.y, 1300)", 'new outposts appear periodically in unobserved ground away from the base')}
    // Tactical Map
    g.mercCamps.forEach(c => c.discovered = true);
    const rows = g.tacIntelMercs();
    ${C('tac', "rows.some(r => r.group === 'OUTPOSTS') && rows.some(r => r.group === 'FORTRESSES') && rows.some(r => r.group === 'COMMUNITIES')", 'the Tactical Map lists Outposts / Fortresses / Communities')}
    g.mercCamps.forEach(c => c.discovered = false);
    ${C('tacfog', "g.tacIntelMercs().length === 0", 'only discovered territory is listed')}
`);

await run('8. Rooftop combat', `
    explore(); clearZombies(); sync();
    const bs = g.cityStructures.filter(b => b.w >= 2 && b.h >= 2 && g.roofAccessList(b).length && !g.roofCamps.some(c => c.key === g.structKey(b))).sort((a, b) => Math.hypot(a.x - hq.x, a.y - hq.y) - Math.hypot(b.x - hq.x, b.y - hq.y));
    const b = bs[0], key = g.structKey(b), acc = g.roofAccessList(b)[0];
    g.entities.filter(e => e.category === 'merc' && Math.hypot(e.x - b.x, e.y - b.y) < 1200).forEach(e => g.removeEntityQuiet(e));
    const u = g.createUnit('rifleman', acc.gx, acc.gy + 30); sync();
    const ctr = g.roofCellCenter(b, Math.floor(b.h / 2) * b.w + Math.floor(b.w / 2));
    g.issueRoofOrder([u], { b, i: g.roofCellAt(b, ctr.x, ctr.y), x: ctr.x, y: ctr.y }, false);
    let maxJump = 0, lx = u.x, ly = u.y, climb = false;
    for (let i = 0; i < 300 && !u.roof; i++) { g.updateSimulation(0.05); maxJump = Math.max(maxJump, Math.hypot(u.x - lx, u.y - ly)); lx = u.x; ly = u.y; if (u.roofClimb) climb = true; }
    ${C('climb', "u.roof === key && climb && maxJump < 12", 'infantry reach the roof through a stairwell access point with a climb (no vertical teleport)')}
    step(3);
    ${C('walk', "g.roofCellAt(b, u.x, u.y) >= 0 && Math.hypot(u.x - ctr.x, u.y - ctr.y) < 10", 'they move across the intact roof')}
    ${C('noedge', "!u.atEdge && !g.selectCombatTarget(u) && !g.tryFire(u, u.x + 100, u.y)", 'away from the edge they cannot fire')}
    // concealment
    const z = g.createZombie('walker', acc.gx, acc.gy + 10); sync(); step(1);
    ${C('conceal', "z.targetId !== u.id && g.findNearestHostile(z, 400) !== u", 'the infected do not detect a concealed rooftop unit')}
    const sp = g.createZombie('spitter', acc.gx + 20, acc.gy + 30); sync(); step(1);
    ${C('spit', "sp.targetId !== u.id", 'Spitters cannot target rooftop troops')}
    const hp0 = u.hp; g.impactAcidGlob({ x: u.x, y: u.y, faction: 'zombie', damage: 40, targetId: u.id });
    ${C('acid', "u.hp === hp0", 'and their acid cannot hit them')}
    // ordered attack walks to the edge, then fires
    g.issueOrders([u], { kind: 'attack', targetId: z.id }, false);
    stepUntil(() => u.atEdge, 10);
    ${C('edge', "u.atEdge && u.roof === key", 'an attack order walks the soldier to the edge (hysteresis zone on the real roof outline)')}
    const zh = z.hp; step(2);
    ${C('efire', "z._removed || z.hp < zh", 'at the edge the soldier fires')}
    ${C('exposed', "g.roofExposed(u)", 'firing / standing at the edge exposes the position')}
    const m = g.createMerc('gunner', acc.gx + 60, acc.gy + 60); sync();
    ${C('merc', "g.roofTargetable(m, u) === true", 'exposed rooftop units can be targeted by bandits (not invulnerable)')}
    g.removeEntityQuiet(m);
    const hp1 = u.hp;
    g.applyProjectileImpact({ x: u.x, y: u.y, splash: 60, damage: 40, weapon: 'artillery', faction: 'merc' });
    ${C('blast', "u.hp < hp1", 'explosions still harm rooftop troops')}
    if (!sp._removed) g.removeEntityQuiet(sp); if (!z._removed) g.removeEntityQuiet(z);
    // Stop
    g.issueOrders([u], { kind: 'move', x: acc.gx + 80, y: acc.gy + 120 }, false); step(0.3);
    g.stopUnit(u); step(2.5);   // (a climb already under way completes — the V11.3 Stop rule for ladders / ropes — then the unit holds)
    ${C('stop', "u.state === 'idle' && !u.roofClimb && !u.roofGo && !u.targetPos", 'Stop halts a rooftop unit')}
    // Shift queue: roof order after a move
    const u2 = g.createUnit('rifleman', acc.gx + 40, acc.gy + 60); sync();
    g.issueOrders([u2], { kind: 'move', x: acc.gx + 20, y: acc.gy + 50 }, false);
    g.issueOrders([u2], { kind: 'roof', key, x: ctr.x + 8, y: ctr.y }, true);
    stepUntil(() => u2.roof === key, 30);
    ${C('queue', "u2.roof === key", 'roof orders work with the Shift queue')}
    // collapse
    const cell = g.roofCellAt(b, u2.x, u2.y), hp2 = u2.hp, accRef = g.roofAccessList(b);
    g.destroyStructCell(b, cell, u2.x, u2.y, true);
    ${C('fall', "!u2.roof && hp2 - u2.hp >= 25 && g.isTileOpen(Math.floor(u2.x / T), Math.floor(u2.y / T))", 'a destroyed roof section drops the unit to a valid spot with fall damage')}
    const hp3 = u2.hp; g.roofFall(u2, b);
    ${C('once', "u2.hp === hp3", 'no duplicate fall damage')}
    ${C('access', "g.roofAccessList(b) !== accRef && g.roofAccessList(b) === g.roofAccessList(b)", 'roof accessibility is recomputed locally (per building, per damage version, cached between changes)')}
    // save / load
    if (u.roof !== key) { g.issueOrders([u], { kind: 'roof', key, x: ctr.x, y: ctr.y }, false); stepUntil(() => u.roof === key, 30); }
    const sv = g.serializeGame(); g.restoreGame(JSON.parse(JSON.stringify(sv)));
    const u3 = g.getEntityById(u.id);
    ${C('save', "u3 && (u3.roof === key ? g.roofCellAt(g.structByKey(key), u3.x, u3.y) >= 0 : g.isTileOpen(Math.floor(u3.x / T), Math.floor(u3.y / T)))", 'rooftop units stay valid through save / load')}
`);

await run('9. Train passenger visuals', `
    explore(); clearZombies(); sync();
    g.cheats.instantBuild = true; g.infiniteResources = true;
    // the old train: repair it instantly, attach a troop module by hand
    const t = g.trains.find(x => x.id === g.startBase.trainId);
    g.railCars(t).forEach(c => { c.ruined = false; c.hp = c.maxHp; });
    const car = g.railCars(t)[1];
    car.type = 'car_unit'; car.capacity = 12; car.passengers = car.passengers || [];
    const a = g.createUnit('rifleman', car.x + 20, car.y + 20), b = g.createUnit('rifleman', car.x + 26, car.y + 20); sync();
    t.dwell = { t: 0 }; t.v = 0;
    for (const u of [a, b]) { u.state = 'boardtrain'; u.targetId = car.id; }
    stepUntil(() => car.passengers.length === 2, 10);
    ${C('board', "car.passengers.length === 2 && !g.entities.includes(a) && !g.entities.includes(b)", 'units board the troop module (no duplicates: they leave the world while aboard)')}
    ${C('fx', "(g.railBoardFx || []).length >= 1", 'boarding plays a transition (render-only ghost)')}
    const lay = g.railPaxLayout(car);
    ${C('layout', "lay.length === 2 && lay.every(l => Math.abs(l.x) <= 16 && Math.abs(l.y) <= 11)", 'passengers are laid out on the car')}
    const hv = { id: 999999, type: 'havoc_assault', havoc: 'assault', category: 'unit' };
    car.passengers.push(hv);
    const lay2 = g.railPaxLayout(car);
    ${C('havoc', "lay2.find(l => l.p === hv).s > lay2.find(l => l.p === a).s", 'HAVOC Marines are drawn larger')}
    car.passengers.pop();
    g.panCameraToWorld(car.x, car.y); g.render();
    g.railUnloadUnits(car, true);
    ${C('unload', "car.passengers.length === 0 && g.entities.filter(e => e === a).length === 1 && a._alightT !== undefined", 'unloading puts each unit back exactly once with a step-off animation')}
    step(1); g.render();
    ${C('done', "a._alightT === undefined", 'the step-off animation ends')}
`);

await run('10. Saves & old saves', `
    const sv = g.serializeGame();
    ${C('fields', "sv.state.startBase && Array.isArray(sv.state.roofCamps) && Array.isArray(sv.state.roamGroups) && sv.state.worldEnc && sv.state.mercCamps.some(c => c.variant === 'community')", 'starting base, rooftop camps, roaming groups, director timers and settlement variants are saved')}
    const n0 = g.entities.length, st0 = g.entities.filter(e => e.type === 'storage').length;
    g.restoreGame(JSON.parse(JSON.stringify(sv)));
    ${C('load', "g.entities.length === n0 && g.entities.filter(e => e.type === 'storage').length === st0 && g.startBase", 'loading restores everything without duplicating the base')}
    // an "old" save: strip the new state
    const old = JSON.parse(JSON.stringify(sv));
    delete old.state.startBase; delete old.state.roofCamps; delete old.state.roamGroups; delete old.state.worldEnc;
    for (const gp of old.entities) for (const it of (gp.items || [])) { delete it.oldBase; }
    const nOld = g.entities.length;
    g.restoreGame(old);
    ${C('oldnob', "!g.startBase && g.entities.length === nOld && g.entities.filter(e => e.type === 'storage').length === st0", 'an older save gets no second starting base or camps')}
    step(2);
    ${C('oldrun', "g.worldEnc && g.roofCamps.length === 0", 'older saves keep running (encounter director starts lazily, nothing is generated retroactively)')}
`);

await run('11. Infinite mode', `
    ${C('inf', "g.infinite && g.startBase && g.getEntityById(g.startBase.depotId)", 'the ruined starting base is built in Infinite Map Mode too')}
    ${C('cmp', "g.outposts.every(o => o.compound)", 'infinite outposts are compounds')}
    g.cheats.noFog = true;
    const hq2 = g.getHqEntity();
    const u = g.createUnit('rifleman', hq2.x + 300, hq2.y); sync();
    for (let k = 0; k < 6; k++) { g.panCameraToWorld(hq2.x + k * 900, hq2.y); u.x = hq2.x + k * 900; step(1); }
    g.worldEnc.nextRoamAt = 0; step(1);
    ${C('roam', "g.roamGroups.length >= 1", 'roaming groups appear in infinite mode')}
    const sv = g.serializeGame(); g.restoreGame(JSON.parse(JSON.stringify(sv)));
    ${C('save', "g.infinite && g.startBase && Array.isArray(g.roamGroups)", 'infinite saves keep the new state')}
`, { settings: { worldMode: 'infinite' } });

await run('12. Performance', `
    explore();
    const t0 = performance.now(); step(30); const ms = (performance.now() - t0) / 600;
    out.ms = ms;
    ${C2('perf', "ms < 14", "'simulation stays fast with the new systems (' + ms.toFixed(2) + ' ms per step, standard map)'")}
    ${C('roofscan', "typeof g.roofAccessList === 'function' && g.cityStructures.filter(b => b._acc).length < g.cityStructures.length", 'roof access is computed per building on demand (never a full-map scan)')}
`);

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V14 WORLD-UPDATE CHECKS PASSED');
await browser.close();
process.exit(failed ? 1 : 0);
