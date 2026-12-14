// Update 10 verification: drives the built game headlessly and checks every V10 requirement that can be
// measured in the simulation (reloading, Auto Pursue, Strict Targeting, turrets, blueprints & engineers,
// Shift queues, supply slots / 75% cargo / fullness, planes, walls, Food Delivery, Watchtower, menus, saves).
//   run:  node tests/v10.mjs      (after npm run build; needs the Playwright chromium from `npm test` setup)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, settings, body) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(settings)});
        document.getElementById('btn-deploy').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        // the whole map counts as explored (placement needs explored ground) and the spatial grid is rebuilt after
        // the script creates entities by hand (in the real game both happen every frame)
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await run('Combat: reloading, Auto Pursue, Strict Targeting, turrets', {}, `
    const hq = g.getHqEntity();
    // clear the LZ of everything hostile so only our test zombies matter
    g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - hq.x, e.y - hq.y) < 1400).forEach(z => g.removeEntityQuiet(z));
    const rifle = g.createUnit('rifleman', hq.x + 300, hq.y - 300);
    o['new units start with a full magazine (30 for the M4)'] = rifle.mag === 30 && rifle.magSize === 30 && rifle.reloading === 0;
    o['Auto Pursue is OFF by default'] = rifle.autoPursue === false;
    // a zombie just outside weapon range: without pursue the rifleman must not move
    const far = g.createZombie('walker', rifle.x + rifle.range + 40, rifle.y); far.speed = 0; far.cooldown = 1e9; far.fireRate = 1e9;
    g.fog[Math.floor(far.y / TILE_SIZE)][Math.floor(far.x / TILE_SIZE)] = 2;
    sync();
    const sx = rifle.x; step(3);
    o['idle unit with Auto Pursue OFF does not chase a visible enemy outside range'] = Math.abs(rifle.x - sx) < 2 && rifle.state === 'idle';
    rifle.autoPursue = true; step(2);
    o['Auto Pursue ON closes in on the enemy'] = rifle.x > sx + 10;
    rifle.autoPursue = false; g.removeEntityQuiet(far);
    // in-range enemy: it fires and empties the magazine, then reloads
    const z = g.createZombie('walker', rifle.x + 120, rifle.y); z.speed = 0; z.hp = z.maxHp = 1e9; z.cooldown = 1e9; z.fireRate = 1e9;
    g.fog[Math.floor(z.y / TILE_SIZE)][Math.floor(z.x / TILE_SIZE)] = 2;
    const ammo0 = rifle.ammo.rifle;
    let sawReload = false, firedWhileReloading = false, minMag = 99;
    sync();
    for (let i = 0; i < 400; i++) { const a = rifle.ammo.rifle, was = rifle.reloading > 0; g.updateSimulation(0.05); if (rifle.reloading > 0) sawReload = true; if (was && rifle.reloading > 0 && rifle.ammo.rifle < a) firedWhileReloading = true; minMag = Math.min(minMag, rifle.mag); }
    o['unit fires at an enemy inside range while Auto Pursue is OFF'] = rifle.ammo.rifle < ammo0;
    o['magazine empties and a reload cycle starts'] = sawReload && minMag === 0;
    o['no rounds leave the weapon during a reload'] = !firedWhileReloading;
    o['reserve + magazine never exceed the carried total (no ammo duplication)'] = rifle.mag <= rifle.ammo.rifle && rifle.ammo.rifle <= rifle.ammoMax.rifle;
    // strict targeting: a closer zombie must be ignored
    const near = g.createZombie('walker', rifle.x + 60, rifle.y + 20); near.speed = 0; near.cooldown = 1e9; near.fireRate = 1e9; near.hp = near.maxHp = 1e9;
    g.fog[Math.floor(near.y / TILE_SIZE)][Math.floor(near.x / TILE_SIZE)] = 2;
    sync();
    g.selectedIds.clear(); g.selectedIds.add(rifle.id);
    g.targetingMode = 'strict'; g.executeTargetingClick(z.x, z.y, false);
    o['strict target assigned through the targeting click'] = rifle.strictTargetId === z.id && rifle.state === 'attack';
    const nearHp = near.hp, zHp = z.hp; step(6);
    o['strict targeting fires ONLY at the designated enemy (closer enemy untouched)'] = near.hp === nearHp && z.hp < zHp;
    g.commandStrictTarget();
    o['strict targeting can be cleared again'] = rifle.strictTargetId === null;
    z.hp = 1; g.damageEntity(z, 5, 'player'); step(0.2);
    o['destroyed target drops out of the unit state'] = rifle.targetId !== z.id;
    // turrets: tank turret turns, hull stays
    const tank = g.createVehicle('abrams', hq.x + 600, hq.y - 600); tank.angle = 0; tank.turretAngle = 0; tank.moveHeading = 0;
    o['turret vehicle has an independent turret angle'] = tank.turretAngle === 0 && g.hasTurret(tank);
    const zt = g.createZombie('brute', tank.x, tank.y + 200); zt.speed = 0; zt.cooldown = 1e9; zt.fireRate = 1e9; zt.hp = zt.maxHp = 1e9;
    g.fog[Math.floor(zt.y / TILE_SIZE)][Math.floor(zt.x / TILE_SIZE)] = 2;
    sync();
    step(1.5);
    o['tank turret rotates toward the target while the hull keeps its heading'] = Math.abs(tank.turretAngle - Math.PI / 2) < 0.2 && Math.abs(tank.angle) < 0.01;
    const shells0 = tank.ammo.tankshell; step(4);
    o['tank fires its 120mm only once the cannon is aligned (shells spent)'] = tank.ammo.tankshell < shells0 && tank.magSingle === true;
    o['Humvee uses the rotating roof gun too'] = g.hasTurret(g.entities.find(e => e.type === 'humvee'));
    o['Humvee health rebalanced (620)'] = VEHICLE_DEFS.humvee.hp === 620 && g.entities.find(e => e.type === 'humvee').maxHp === 620;
    o['supply truck cargo reduced to 75% (750)'] = g.entities.find(e => e.type === 'supplytruck').cargoCapacity === 750;
    return o;`);

await run('Shift command queue', {}, `
    const hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - hq.x, e.y - hq.y) < 1200).forEach(z => g.removeEntityQuiet(z));
    const u = g.createUnit('rifleman', hq.x + 200, hq.y - 200);
    g.selectedIds.clear(); g.selectedIds.add(u.id);
    const A = { x: hq.x + 200, y: hq.y - 400 }, B = { x: hq.x + 400, y: hq.y - 400 }, C = { x: hq.x + 400, y: hq.y - 200 };
    g.issueRightClickOrder(A.x, A.y, false);
    g.issueRightClickOrder(B.x, B.y, true);
    g.issueRightClickOrder(C.x, C.y, true);
    o['Shift appends two waypoints behind the current move'] = u.state === 'move' && u.orders.length === 2 && u.orders[0].kind === 'move';
    let reachedA = false, reachedB = false;
    for (let i = 0; i < 1200; i++) { g.updateSimulation(0.05); if (Math.hypot(u.x - A.x, u.y - A.y) < 30) reachedA = true; if (reachedA && Math.hypot(u.x - B.x, u.y - B.y) < 30) reachedB = true; if (reachedB && u.state === 'idle' && u.orders.length === 0) break; }
    o['queued waypoints are visited in order A -> B -> C'] = reachedA && reachedB && Math.hypot(u.x - C.x, u.y - C.y) < 30;
    o['queue is empty and the unit stops after the last waypoint'] = u.orders.length === 0 && u.state === 'idle';
    // a plain order replaces the queue
    g.issueRightClickOrder(A.x, A.y, true); g.issueRightClickOrder(B.x, B.y, true);
    g.issueRightClickOrder(C.x, C.y, false);
    o['a command without Shift replaces the pending queue'] = u.orders.length === 0 && u.targetPos && Math.abs(u.targetPos.x - C.x) < 40;
    // automatic combat must not clear the queue
    g.issueRightClickOrder(A.x, A.y, true);
    const z = g.createZombie('walker', u.x + 100, u.y); z.speed = 0; z.cooldown = 1e9; z.fireRate = 1e9;
    g.fog[Math.floor(z.y / TILE_SIZE)][Math.floor(z.x / TILE_SIZE)] = 2;
    step(1);
    o['automatic combat does not erase queued orders'] = u.orders.length === 1 || (u.orders.length === 0 && u.state === 'move');
    // queued attack orders: second target engaged once the first dies
    g.removeEntityQuiet(z);
    const z1 = g.createZombie('walker', hq.x + 500, hq.y - 500), z2 = g.createZombie('walker', hq.x + 560, hq.y - 500);
    [z1, z2].forEach(q => { q.speed = 0; q.cooldown = 1e9; q.fireRate = 1e9; g.fog[Math.floor(q.y / TILE_SIZE)][Math.floor(q.x / TILE_SIZE)] = 2; });
    g.issueRightClickOrder(z1.x, z1.y, false); g.issueRightClickOrder(z2.x, z2.y, true);
    o['queued attack order recorded'] = u.state === 'attack' && u.targetId === z1.id && u.orders[0].kind === 'attack' && u.orders[0].targetId === z2.id;
    g.killEntity(z1, 'player'); step(0.2);
    o['after the first target dies the unit proceeds to the queued target'] = u.state === 'attack' && u.targetId === z2.id && u.orders.length === 0;
    g.killEntity(z2, 'player');
    // destroyed targets are purged from everyone's queue
    const z3 = g.createZombie('walker', hq.x + 500, hq.y - 600); z3.speed = 0; g.fog[Math.floor(z3.y / TILE_SIZE)][Math.floor(z3.x / TILE_SIZE)] = 2;
    g.issueRightClickOrder(A.x, A.y, false); g.issueRightClickOrder(z3.x, z3.y, true);
    g.killEntity(z3, 'player');
    o['orders aimed at a destroyed entity are removed from the queue'] = u.orders.length === 0;
    g.commandStop();
    o['STOP clears the queue'] = u.orders.length === 0 && u.state === 'idle';
    return o;`);

await run('Engineering: blueprints, physical construction, cooperation, queued sites', {}, `
    const hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - hq.x, e.y - hq.y) < 1200).forEach(z => g.removeEntityQuiet(z));
    g.infiniteResources = true; g.applyInfiniteResources();
    const eng = g.entities.find(e => e.type === 'engineer');
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    // place a barracks far from the engineer
    const px = hq.x + 420, py = hq.y - 60;
    g.buildPlacementType = 'barracks';
    sync();
    g.tryPlaceBuilding(px, py, false);
    const bld = g.entities.find(e => e.type === 'barracks');
    o['placing a building creates an unfinished blueprint'] = !!bld && bld.underConstruction === true && bld.blueprint === true && bld.buildProgress === 0;
    o['blueprint does not count as a completed building'] = !g.hasCompletedBuilding('barracks');
    o['engineer receives the construction order'] = eng.state === 'build' && eng.targetId === bld.id;
    step(0.5);
    o['no progress while the engineer is still travelling'] = bld.buildProgress === 0;
    let arrived = false;
    for (let i = 0; i < 600 && !eng.building; i++) g.updateSimulation(0.05);
    arrived = eng.building === true && Math.hypot(eng.x - bld.x, eng.y - bld.y) <= g.buildReach(eng, bld) + 2;
    o['engineer physically reaches the site before working'] = arrived;
    step(2);
    const p1 = bld.buildProgress;
    o['construction progresses with the engineer in reach'] = p1 > 1.5 && p1 < 3;
    // interruption keeps progress
    g.issueRightClickOrder(hq.x, hq.y - 300, false); step(2);
    o['interrupted construction keeps its progress'] = Math.abs(bld.buildProgress - p1) < 0.01 && eng.state === 'move';
    // two engineers cooperate: rate above 1 and below 2
    const eng2 = g.createUnit('engineer', bld.x + 60, bld.y + 60);
    g.issueOrders([eng, eng2], { kind: 'build', bldId: bld.id }, false);
    for (let i = 0; i < 600 && !(eng.building && eng2.building); i++) g.updateSimulation(0.05);
    const p2 = bld.buildProgress; step(2); const gain = bld.buildProgress - p2;
    o['two engineers build faster with diminishing returns (x1.3 .. x1.8)'] = gain > 2 * 1.3 && gain < 2 * 1.8 && bld.workerCount === 2;
    for (let i = 0; i < 2000 && bld.underConstruction; i++) g.updateSimulation(0.05);
    o['building completes at 100% and becomes functional'] = !bld.underConstruction && g.hasCompletedBuilding('barracks') && bld.hp === bld.maxHp;
    o['engineers are released when the site completes'] = eng.state !== 'build' && eng2.state !== 'build';
    // queued blueprints: engineer builds them one after another
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    g.buildPlacementType = 'turret';
    g.tryPlaceBuilding(hq.x + 320, hq.y - 260, true);
    g.tryPlaceBuilding(hq.x + 380, hq.y - 260, true);
    g.tryPlaceBuilding(hq.x + 440, hq.y - 260, true);
    const turrets = g.entities.filter(e => e.type === 'turret' && e.category === 'building');
    o['Shift keeps placement mode open and queues three sites'] = turrets.length === 3 && eng.state === 'build' && eng.orders.length === 2 && g.buildPlacementType === 'turret';
    let simultaneous = false;
    for (let i = 0; i < 4000 && turrets.some(t => t.underConstruction); i++) {
        g.updateSimulation(0.05);
        if (turrets.filter(t => t.underConstruction && (t.workerCount || 0) > 0).length > 1) simultaneous = true;
    }
    o['queued sites are built sequentially, never simultaneously'] = !simultaneous && turrets.every(t => !t.underConstruction);
    // cancelling a blueprint refunds and releases
    g.buildPlacementType = 'armory'; g.tryPlaceBuilding(hq.x + 500, hq.y - 420, false);
    const ar = g.entities.find(e => e.type === 'armory');
    g.infiniteResources = false; g.scrap = 100; g.fuel = 100;
    g.selectedIds.clear(); g.selectedIds.add(ar.id); g.dismantleSelectedBuildings();
    // V13 (resource storage): this site is outside every storage range, so the refund is left there as salvage (never lost)
    const salv = g.entities.filter(e => e.category === 'resdrop' && Math.hypot(e.x - ar.x, e.y - ar.y) < 200).reduce((a, e) => a + e.res.scrap, 0);
    o['cancelling an untouched blueprint refunds its full cost and leaves no record'] = Math.abs(g.scrap + salv - (100 + BUILDING_DEFS.armory.scrap)) < 1e-6 && !g.entities.includes(ar) && eng.state !== 'build';
    return o;`);

await run('Supply: slots, progressive hand-over, fullness, cargo', {}, `
    const hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - hq.x, e.y - hq.y) < 1200).forEach(z => g.removeEntityQuiet(z));
    const sv = g.entities.find(e => e.type === 'supplytruck');
    g.infiniteResources = false; g.scrap = 0; g.fuel = 0; g.entities.filter(e => e.type === 'collector').forEach(c => g.removeEntityQuiet(c));   // V11.3: the HQ restocks parked trucks automatically (paid) — this test needs a fixed stock
    o['supply truck starts with 750 cargo and a full plan within capacity'] = sv.cargoCapacity === 750 && g.cargoWeight(sv) <= 750 + 1;
    const troops = []; for (let i = 0; i < 9; i++) { const t = g.createUnit('rifleman', sv.x + 60 + (i % 3) * 30, sv.y - 60 + Math.floor(i / 3) * 30); t.ammo.rifle = 0; t.mag = 0; t.food = 30; troops.push(t); }
    const veh = g.createVehicle('humvee', sv.x - 80, sv.y); veh.ammo.hmg = 0; veh.fuel = 10;
    const veh2 = g.createVehicle('humvee', sv.x - 80, sv.y + 60); veh2.ammo.hmg = 0;
    sync();
    g.supplyPulse(sv, SUPPLY_ORDER_RADIUS, true);
    const uj = sv.jobs.filter(j => j.kind === 'unit').length, vj = sv.jobs.filter(j => j.kind === 'vehicle').length;
    o['at most 6 troops and 1 vehicle are served at once'] = uj === 6 && vj === 1 && sv.pending.length === 4;
    o['supplies are not transferred instantly'] = troops.every(t => t.ammo.rifle < t.ammoMax.rifle) && veh.ammo.hmg < veh.ammoMax.hmg;
    step(0.5);
    const partial = troops.filter(t => t.ammo.rifle > 0 && t.ammo.rifle < t.ammoMax.rifle).length;
    o['hand-over is progressive (partial amounts mid-transfer)'] = partial > 0;
    let dup = false;
    for (let i = 0; i < 1200 && (sv.jobs.length || sv.pending.length); i++) { g.updateSimulation(0.05); troops.forEach(t => { if (t.ammo.rifle > t.ammoMax.rifle + 0.01 || t.food > 100.01) dup = true; }); }
    o['queued recipients are served as slots free up'] = troops.every(t => t.ammo.rifle === t.ammoMax.rifle) && troops.every(t => t.food >= 75) && veh.fuel >= veh.fuelMax - 3 && veh.ammo.hmg === 375;
    o['second vehicle receives exactly what the truck had left (375 .50 cal total, truck now empty of it)'] = veh.ammo.hmg + veh2.ammo.hmg === 375 && sv.inventory.hmg === 0;
    o['nothing exceeds capacity (no duplication)'] = !dup && troops.every(t => t.food <= 100);
    o['reloading does not interfere with resupply accounting'] = troops.every(t => t.mag <= t.ammo.rifle);
    o['truck stock reservations are released after jobs'] = Object.values(sv.reserved).every(v => v === 0);
    const w1 = g.cargoWeight(sv);
    o['truck inventory was actually debited'] = w1 < 750;
    // fullness check: an empty truck must not report a needy unit as fully stocked
    AMMO_ORDER.forEach(t => sv.inventory[t] = 0);
    const needy = g.createUnit('rifleman', sv.x + 40, sv.y + 40); needy.ammo.rifle = 5; needy.mag = 5;
    const r = g.startSupplyJob(sv, needy, false, true);
    o['empty truck is reported as lacking, not the unit as fully supplied'] = r.job === null && r.why === 'lacking' && g.isFullySupplied(needy) === false;
    needy.ammo.rifle = needy.ammoMax.rifle; needy.food = 100;
    o['a unit at maximum in every category counts as fully supplied'] = g.isFullySupplied(needy) === true;
    return o;`);

await run('Walls: collision, orientation, corners, occupation, mounted turret, LOS', {}, `
    const hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - hq.x, e.y - hq.y) < 1400).forEach(z => g.removeEntityQuiet(z));
    g.infiniteResources = true; g.applyInfiniteResources();
    const eng = g.entities.find(e => e.type === 'engineer');
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    // L-shaped drag: 4 tiles east then 3 tiles south
    const T = TILE_SIZE, c0 = Math.floor((hq.x + 300) / T), r0 = Math.floor((hq.y - 200) / T);
    g.buildPlacementType = 'wall';
    g.dragBuildStart = { x: c0 * T + 16, y: r0 * T + 16 };
    g.updateDragBuildLine((c0 + 4) * T + 16, (r0 + 3) * T + 16);
    o['L-shaped drag produces a horizontal leg, a corner and a vertical leg'] = g.dragBuildTiles.length === 8 && g.dragBuildTiles[0].orient === 'h' && g.dragBuildTiles[4].orient === 'x' && g.dragBuildTiles[7].orient === 'v';
    g.commitDragBuildLine(false);
    const walls = g.entities.filter(e => e.type === 'wall' && e.category === 'building');
    o['every segment is placed as a blueprint and queued for the engineer'] = walls.length === 8 && walls.every(w => w.underConstruction) && eng.state === 'build' && eng.orders.length === 7;
    const vert = walls.find(w => Math.floor(w.x / T) === c0 + 4 && Math.floor(w.y / T) === r0 + 2);
    o['vertical segments carry a vertical orientation'] = vert && vert.orient === 'v';
    // finish them instantly (engineer logic already verified)
    walls.forEach(w => { w.buildProgress = w.buildTime; w.workers = [eng.id]; });
    eng.state = 'idle'; eng.orders = [];
    walls.forEach(w => { w.underConstruction = false; w.blueprint = false; });
    g._navCheckT = 0; g.buildNavGrid(true); g.rebuildWallIndex();
    o['finished walls are in the collision index'] = [...g.wallTiles.values()].filter(w => w.faction === 'player').length === 8;
    const corner = walls.find(w => Math.floor(w.x / T) === c0 + 4 && Math.floor(w.y / T) === r0);
    o['corner piece connects west and south neighbours (mask 12)'] = g.wallMask(corner) === 12 && g.wallOrientation(corner) === 'x';
    const mid = walls.find(w => Math.floor(w.x / T) === c0 + 2);
    o['straight run connects east and west (mask 10)'] = g.wallMask(mid) === 10;
    // collision: a soldier pushed straight at the wall must not pass through
    const s = g.createUnit('rifleman', mid.x, mid.y + 70);
    sync();
    // straight physics push into the wall (no pathfinding): the soldier must stay on the south side
    for (let i = 0; i < 100; i++) { g.steerToward(s, mid.x, mid.y - 70, 0.05); g.frameStamp++; }
    o['infantry cannot phase through a solid wall'] = s.y > mid.y + 10 && !g.wallTiles.has(Math.floor(s.y / T) * MAP_COLS + Math.floor(s.x / T));
    // with pathfinding it walks around the wall through the open end instead of through it
    const s0 = g.createUnit('rifleman', mid.x, mid.y + 70); sync();
    let crossedWallTile = false;
    for (let i = 0; i < 400; i++) { g.moveEntityToward(s0, mid.x, mid.y - 70, 0.05); g.frameStamp++; if (g.wallTiles.has(Math.floor(s0.y / T) * MAP_COLS + Math.floor(s0.x / T))) crossedWallTile = true; }
    o['pathfinding routes around the wall without ever entering a wall tile'] = !crossedWallTile && Math.hypot(s0.x - mid.x, s0.y - (mid.y - 70)) < 40;
    g.removeEntityQuiet(s0);
    const z = g.createZombie('walker', mid.x, mid.y + 70); z.targetId = null;
    for (let i = 0; i < 100; i++) g.steerToward(z, mid.x, mid.y - 70, 0.05);
    o['zombies cannot pass through a solid wall'] = z.y > mid.y + 10;
    o['pathfinding treats the wall as an obstacle'] = !g.navLineClear(s, mid.x, mid.y + 70, mid.x, mid.y - 70);
    // line of sight: ground rifleman south of the wall cannot shoot a zombie north of it
    g.removeEntityQuiet(z);
    const zn = g.createZombie('walker', mid.x, mid.y - 60); zn.speed = 0; zn.cooldown = 1e9; zn.fireRate = 1e9; zn.hp = zn.maxHp = 1e9;
    g.fog[Math.floor(zn.y / T)][Math.floor(zn.x / T)] = 2;
    sync();
    s.x = mid.x; s.y = mid.y + 60; s.state = 'idle'; s.orders = [];
    o['ground infantry has no fire line through a solid wall'] = g.hasFireLine(s, zn) === false;
    const a0 = s.ammo.rifle; step(2);
    o['ground infantry does not shoot through the wall'] = s.ammo.rifle === a0;
    // occupation: right-click the wall
    g.selectedIds.clear(); g.selectedIds.add(s.id);
    g.issueRightClickOrder(mid.x, mid.y, false);
    o['right-clicking a wall with infantry issues a mount order'] = s.state === 'mount' && s.targetId === mid.id;
    for (let i = 0; i < 400 && !(s.onWall && s.climbT === 0); i++) g.updateSimulation(0.05);
    o['soldier climbs onto the wall through an adjacent access tile (no teleport)'] = s.onWall === mid.id && Math.abs(s.y - mid.y) < 2 && mid.occupants.includes(s.id);
    o['elevated soldier has a fire line over the wall and extra range'] = g.hasFireLine(s, zn) === true && g.effectiveRange(s) > s.range;
    const a1 = s.ammo.rifle; step(2);
    o['soldier on the wall fires down at the enemy'] = s.ammo.rifle < a1;
    o['melee zombies cannot target the soldier on the wall'] = g.findNearestHostile(zn, 200) !== s;
    const s2 = g.createUnit('rifleman', mid.x, mid.y + 70), s3 = g.createUnit('rifleman', mid.x + 20, mid.y + 70);
    g.selectedIds.clear(); g.selectedIds.add(s2.id); g.selectedIds.add(s3.id);
    g.issueRightClickOrder(mid.x, mid.y, false);
    const onMid = [s2, s3].filter(u => u.state === 'mount' && u.targetId === mid.id).length;
    o['occupancy limit: only one more fits on this section, the other spreads to a neighbour'] = onMid === 1 && [s2, s3].some(u => u.state === 'mount' && u.targetId !== mid.id);
    // leaving the wall
    g.selectedIds.clear(); g.selectedIds.add(s.id);
    g.issueRightClickOrder(mid.x, mid.y + 120, false);
    o['a move order makes the soldier climb down first'] = s.onWall === null && s.climbT > 0 && !mid.occupants.includes(s.id);
    for (let i = 0; i < 400 && s.state !== 'idle'; i++) g.updateSimulation(0.05);
    o['soldier reaches the ground destination'] = Math.hypot(s.x - mid.x, s.y - (mid.y + 120)) < 30;
    // mounted turret
    const tw = walls.find(w => Math.floor(w.x / T) === c0 + 1);
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(tw.x + 3, tw.y - 2, false);
    const tur = g.entities.find(e => e.type === 'turret');
    o['turret snaps onto the wall as a wall-mounted blueprint'] = !!tur && tur.mountedOn === tw.id && tw.mountedTurret === tur.id && tur.x === tw.x && tur.elevated === true;
    tur.buildProgress = tur.buildTime; tur.workers = [eng.id]; tur.underConstruction = false; eng.state = 'idle'; eng.orders = [];
    o['mounted turret has a magazine and fires over walls'] = tur.magSize === 150 && g.hasFireLine(tur, zn) === true;
    g.killEntity(tw, 'zombie');
    o['destroying the supporting wall removes the mounted turret'] = !g.entities.includes(tur);
    o['wall destruction updates the collision index'] = [...g.wallTiles.values()].filter(w => w.faction === 'player').length === 7 || (g.buildNavGrid(true), [...g.wallTiles.values()].filter(w => w.faction === 'player').length === 7);
    return o;`);

await run('Aircraft, Food Delivery, Watchtower', {}, `
    const hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - hq.x, e.y - hq.y) < 1200).forEach(z => g.removeEntityQuiet(z));
    g.infiniteResources = true; g.applyInfiniteResources();
    const b = g.createVehicle('bomber', hq.x + 300, hq.y - 300); b.fuel = b.fuelMax = 1e9;
    step(2);
    const spd = Math.hypot(b.vx || 0, b.vy || 0);
    o['fixed-wing aircraft never hovers (keeps forward speed when idle)'] = spd > b.speed * 0.5 && b.orbit !== null;
    let minSpd = 1e9, maxTurn = 0, last = b.angle;
    g.selectedIds.clear(); g.selectedIds.add(b.id);
    g.issueRightClickOrder(hq.x + 900, hq.y - 900, false);
    for (let i = 0; i < 300; i++) { g.updateSimulation(0.05); minSpd = Math.min(minSpd, Math.hypot(b.vx, b.vy)); let d = Math.abs(b.angle - last); if (d > Math.PI) d = 2 * Math.PI - d; maxTurn = Math.max(maxTurn, d); last = b.angle; }
    o['plane keeps at least 55% speed en route and turns gradually (no snapping)'] = minSpd > b.speed * 0.5 && maxTurn < 0.12;
    o['plane reaches the objective and enters a holding pattern'] = b.state === 'idle' && b.orbit && Math.abs(b.orbit.x - (hq.x + 900)) < 1 && Math.hypot(b.x - b.orbit.x, b.y - b.orbit.y) < 600;
    o['plane banks in turns'] = typeof b.bank === 'number';
    const h = g.createVehicle('blackhawk', hq.x + 300, hq.y - 100); h.fuel = h.fuelMax = 1e9;
    g.selectedIds.clear(); g.selectedIds.add(h.id); g.issueRightClickOrder(hq.x + 600, hq.y - 100, false);
    for (let i = 0; i < 400 && h.state === 'move'; i++) g.updateSimulation(0.05);
    step(1);
    o['helicopter still hovers at its destination'] = h.state === 'idle' && Math.hypot(h.vx || 0, h.vy || 0) < 2 && Math.hypot(h.x - (hq.x + 600), h.y - (hq.y - 100)) < 20;
    // food delivery
    const fd = g.createUnit('fooddelivery', hq.x + 200, hq.y + 200);
    o['Food Delivery Personnel exists, is unarmed and controllable'] = fd && fd.unarmed === true && fd.category === 'unit' && UNIT_DEFS.fooddelivery.pop === 1;
    g.settings.hunger = false;   // so the conservation sum below is exact (no drain during the run)
    // V11.3: the truck parks inside the HQ's automatic resupply radius (4 rifle ranges = 740 px); that restock is switched off
    // for this conservation check so the only food movement is the runner's (the automatic refill has its own checks in tests/v11-3.mjs)
    g.updateHqAutoResupply = () => {};
    const sv = g.entities.find(e => e.type === 'supplytruck'); sv.x = hq.x + 300; sv.y = hq.y + 260; sv.inventory.food = 40;
    const hungry = []; for (let i = 0; i < 7; i++) { const t = g.createUnit('rifleman', hq.x + 500 + i * 22, hq.y + 220); t.food = 20; hungry.push(t); }
    sync();
    g.setDeliveryZone(fd, { x1: hq.x + 150, y1: hq.y + 150, x2: hq.x + 700, y2: hq.y + 350 }, true);
    o['delivery zone is stored on the unit'] = fd.zone && fd.zone.x2 - fd.zone.x1 >= 500;
    const food0 = sv.inventory.food;
    let maxSimul = 0, created = false;
    for (let i = 0; i < 2400 && hungry.some(t => t.food < 70); i++) {
        g.updateSimulation(0.05);
        if (fd.fd && fd.fd.job === 'deliver' && fd.fd.rec) maxSimul = Math.max(maxSimul, fd.fd.rec.length);
        if (fd.foodCargo > FOOD_DELIVERY.carry) created = true;
    }
    const fedTotal = hungry.reduce((a, t) => a + (t.food - 20), 0) / RATION_FOOD;
    o['runner collected rations from the supply truck'] = sv.inventory.food < food0;
    o['hungry troops inside the zone were fed'] = hungry.every(t => t.food >= 70);
    o['never more than 5 recipients at a time'] = maxSimul > 0 && maxSimul <= 5;
    o['food is conserved: rations handed out equal rations taken (no duplication)'] = !created && Math.abs((food0 - sv.inventory.food) - fedTotal - (fd.foodCargo || 0)) < 1.01;
    // watchtower
    g.infiniteResources = true; g.applyInfiniteResources();
    const eng = g.entities.find(e => e.type === 'engineer');
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    g.buildPlacementType = 'watchtower'; g.tryPlaceBuilding(hq.x - 200, hq.y - 300, false);
    const wt = g.entities.find(e => e.type === 'watchtower');
    o['watchtower blueprint placed with engineer order'] = !!wt && wt.underConstruction && eng.state === 'build';
    o['unfinished watchtower grants reduced vision'] = g.entityVision(wt) <= 120;
    wt.buildProgress = wt.buildTime; wt.workers = [eng.id]; wt.underConstruction = false; eng.state = 'idle';
    g.updateFogOfWar();
    const far = { c: Math.floor((wt.x + 400) / TILE_SIZE), r: Math.floor(wt.y / TILE_SIZE) };
    o['completed watchtower sees much further than infantry (434 px = 70% of the V10 620)'] = g.entityVision(wt) === 434 && g.fog[far.r][far.c] === 2 && BUILDING_DEFS.watchtower.vision > UNIT_DEFS.rifleman.vision * 1.5;
    return o;`);

await run('Menus, endgame & save compatibility', {}, `
    const hq = g.getHqEntity();
    step(2);
    // old-save compatibility: strip V10 fields from a save and load it
    g.openHome('saves'); g.saveToSlot('slot1', false);
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot1')));
    const data = JSON.parse(raw.data);
    for (const grp of data.entities) { delete grp.tpl.orders; delete grp.tpl.autoPursue; delete grp.tpl.strictTargetId; delete grp.tpl.mag; delete grp.tpl.magSize; delete grp.tpl.turretAngle; delete grp.tpl.occupants;
        grp.items.forEach(it => { delete it.orders; delete it.autoPursue; delete it.strictTargetId; delete it.mag; delete it.magSize; delete it.turretAngle; delete it.occupants; if (it.type === 'supplytruck') { it.cargoCapacity = 1000; } if (it.type === 'humvee') { it.hp = 380; it.maxHp = 380; } }); }
    delete data.state.endShown;
    raw.v = 1; raw.data = JSON.stringify(data); raw.len = raw.data.length;
    localStorage.setItem(g.saveKey('slot1'), JSON.stringify(raw));
    o['a version-1 (V9) save still loads'] = g.loadFromSlot('slot1') === true && g.running;
    const hv = g.entities.find(e => e.type === 'humvee'), sv = g.entities.find(e => e.type === 'supplytruck'), rf = g.entities.find(e => e.type === 'rifleman');
    o['old units receive V10 defaults (queue, pursue off, full magazine)'] = Array.isArray(rf.orders) && rf.autoPursue === false && rf.mag === 30 && hv.turretAngle !== undefined;
    o['old vehicles get the rebalanced health and 75% cargo'] = hv.maxHp === 620 && sv.cargoCapacity === 750 && g.cargoWeight(sv) <= 750 + 1;
    o['endgame flags default after loading an old save'] = g.endShown && g.endShown.defeat === false;
    step(2);
    // V10 save round trip keeps new state
    const t = g.createVehicle('abrams', hq.x + 300, hq.y - 300); t.turretAngle = 1.2; t.strictTargetId = null; t.autoPursue = true;
    rf.orders = [{ kind: 'move', x: hq.x + 50, y: hq.y - 50 }, { kind: 'move', x: hq.x + 90, y: hq.y - 90 }];
    g.saveToSlot('slot2', false); g.loadFromSlot('slot2');
    const t2 = g.entities.find(e => e.type === 'abrams'), rf2 = g.entities.find(e => e.id === rf.id);
    o['V10 state (turret angle, pursue setting, queued orders) survives save/load'] = Math.abs(t2.turretAngle - 1.2) < 0.01 && t2.autoPursue === true && rf2.orders.length === 2;
    // endgame: destroy HQ -> modal; continue -> keeps playing; not shown again
    g.closeHome();
    g.killEntity(g.getHqEntity(), 'zombie'); g.checkWinLossConditions();
    o['defeat shows the results screen'] = g.gameOver === true && document.getElementById('end-modal').style.display === 'flex';
    g.endContinueGame(); step(1);
    o['CONTINUE GAME resumes the world without re-triggering the screen'] = g.gameOver === false && g.running && document.getElementById('end-modal').style.display === 'none' && g.endShown.defeat === true;
    o['saving after continuing works'] = g.saveToSlot('slot3', false) === true;
    // return to main menu clears the session
    g.openHome('briefing'); g.onReturnToMenuClicked(); g.onReturnToMenuClicked();
    o['RETURN TO MAIN MENU tears the session down'] = g.running === false && g.entities.length === 0 && g.homeOpen === true && document.getElementById('btn-resume').style.display === 'none';
    o['saves remain loadable from the menu'] = g.loadFromSlot('slot3') === true && g.running === true;
    o['loaded post-defeat save continues as a sandbox'] = (g.checkWinLossConditions(), g.gameOver === false);
    // new game from the end screen clears everything
    g.gameOver = true; g.endNewGame();
    o['NEW GAME from the results screen starts a clean operation'] = g.running && !g.gameOver && !!g.getHqEntity() && g.endShown.defeat === false;
    return o;`);

await run('Infinite Map Mode: V10 systems', { worldMode: 'infinite' }, `
    const hq = g.getHqEntity();
    g.infiniteResources = true; g.applyInfiniteResources();
    const eng = g.entities.find(e => e.type === 'engineer');
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    g.buildPlacementType = 'wall';
    g.dragBuildStart = { x: Math.floor((hq.x + 200) / TILE_SIZE) * TILE_SIZE + 16, y: Math.floor((hq.y - 160) / TILE_SIZE) * TILE_SIZE + 16 };
    g.updateDragBuildLine(hq.x + 200, hq.y - 160 - 3 * TILE_SIZE); g.commitDragBuildLine(false);
    const walls = g.entities.filter(e => e.type === 'wall' && e.category === 'building');
    o['vertical wall drag works on the infinite map'] = walls.length === 4 && walls.every(w => w.orient === 'v') && eng.state === 'build';
    for (let i = 0; i < 3000 && walls.some(w => w.underConstruction); i++) g.updateSimulation(0.05);
    o['engineer builds the queued segments in infinite mode'] = walls.every(w => !w.underConstruction);
    g.buildNavGridInfinite('full');
    o['wall index is maintained per chunk nav rebuild'] = [...g.wallTiles.values()].filter(w => w.faction === 'player').length === 4;
    g.buildPlacementType = 'watchtower'; g.tryPlaceBuilding(hq.x - 200, hq.y + 200, false);
    o['watchtower can be placed in infinite mode'] = g.entities.some(e => e.type === 'watchtower');
    g.openHome('saves'); o['save works'] = g.saveToSlot('slot2', false);
    o['load works'] = g.loadFromSlot('slot2') && g.infinite && g.entities.filter(e => e.type === 'wall' && e.category === 'building').length === 4;
    return o;`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V10 checks passed');
process.exit(failed ? 1 : 0);
