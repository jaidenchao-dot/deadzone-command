// V14 world-update screenshots (survivors, rogue mercenaries, rooftops, expanded New York, ruined starting base):
//   node tests/shots-v14-2.mjs -> dist/shot_v142_base.png       (the ruined starting base: HQ, depot, broken walls, damaged rail yard + train)
//                                 dist/shot_v142_fortress.png   (a mercenary fortress: Level-2 walls, gun emplacements, barracks)
//                                 dist/shot_v142_community.png  (a mercenary community: Level-3 walls, houses, guards, armoured vehicles)
//                                 dist/shot_v142_compound.png   (a fortified survivor compound with firing platforms)
//                                 dist/shot_v142_rooftop.png    (a rooftop camp + a player squad on a roof, one soldier at the edge, selected)
//                                 dist/shot_v142_train.png      (a troop car carrying infantry, a HAVOC Marine and a boarding soldier, 3x)
//                                 dist/shot_v142_tacmap.png     (Tactical Map: OPS INTEL mercenaries grouped by variant)
//   optional: node tests/shots-v14-2.mjs <width> <height>
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const W = +process.argv[2] || 1400, H = +process.argv[3] || 860;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('PAGE ERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
const shot = (name) => page.screenshot({ path: path.join(root, 'dist', name) });

await page.evaluate(() => {
    localStorage.clear(); const g = window.game;
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    g.placeStartingSurvivors();   // Contracts: survivors (rooftop camps, compounds) are no longer placed at the start
    for (const row of g.fog) for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 2;
    g.setCheat('noFog', true);
    g.surgeTimer = 1e9; g.showEndModal = () => {};
    g.selectedIds = new Set(); g.updateSelectionUI(); g.updateCommandGrid();
});
const view = async (name, fn, arg) => {
    await page.evaluate(fn, arg);
    await page.evaluate(() => { const g = window.game; for (let k = 0; k < 4; k++) g.render(); g.updateHUDReadouts(); });
    await shot(name);
};

// ---- the ruined starting base
await view('shot_v142_base.png', () => {
    const g = window.game, hq = g.getHqEntity(), T = TILE_SIZE;
    const sb = g.startBase;
    const tr = g.trains.find(t => t.id === sb.trainId);
    const car = tr ? g.railCars(tr)[1] : null;
    g.cam.zoom = 1.15;
    g.panCameraToWorld(car ? (hq.x + car.x) / 2 : hq.x, car ? (hq.y + car.y) / 2 : hq.y);
    if (car) { g.selectedIds = new Set([car.id]); g.updateSelectionUI(); g.updateCommandGrid(); }
});

// ---- mercenary settlements
const settlement = (variant) => {
    const g = window.game;
    const camp = g.mercCamps.find(c => c.variant === variant);
    g.selectedIds = new Set(); g.updateSelectionUI(); g.updateCommandGrid();
    if (!camp) return;
    g.cam.zoom = variant === 'community' ? 0.95 : 1.2;
    g.panCameraToWorld(camp.x, camp.y);
};
await view('shot_v142_fortress.png', settlement, 'fortress');
await view('shot_v142_community.png', settlement, 'community');

// ---- survivor compound
await view('shot_v142_compound.png', () => {
    const g = window.game;
    const op = g.outposts.find(o => o.compound);
    if (!op) return;
    g.cam.zoom = 1.5; g.panCameraToWorld(op.x, op.y);
});

// ---- rooftop camp + a player squad on another roof
await page.evaluate(() => {
    const g = window.game, T = TILE_SIZE;
    const camp = g.roofCamps[0];
    const b = g.cityStructures.find(s => g.structKey(s) === camp.key);
    // a nearby intact building for the player squad
    const other = g.cityStructures.filter(s => s !== b && s.w * s.h >= 6 && g.roofHasIntact(s) && g.roofAccessList(s).length)
        .sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0];
    const acc = g.roofAccessList(other)[0];
    g.entities.filter(e => e.faction === 'zombie' && e.category === 'zombie' && Math.hypot(e.x - b.x, e.y - b.y) < 1100).forEach(e => g.removeEntityQuiet(e));
    const us = [0, 1, 2].map(k => g.createUnit('rifleman', acc.gx + k * 14, acc.gy + 20));
    g.buildSpatialGrid();
    const ctr = { x: (other.c + other.w / 2) * T, y: (other.r + other.h / 2) * T };
    us.forEach((u, k) => g.issueOrders([u], { kind: 'roof', key: g.structKey(other), x: ctr.x + (k - 1) * 12, y: ctr.y }, false));
    for (let i = 0; i < 20 * 8; i++) g.updateSimulation(0.05);
    // one soldier walks to the edge
    const z = g.createZombie('walker', acc.gx, acc.gy + 120); z.speed = 0; z.cooldown = 1e9; g.buildSpatialGrid();
    g.issueOrders([us[0]], { kind: 'attack', targetId: z.id }, false);
    for (let i = 0; i < 20 * 3; i++) g.updateSimulation(0.05);
    window.__roof = { x: (b.x + other.x) / 2, y: (b.y + other.y) / 2, u: us[0].id };
});
await view('shot_v142_rooftop.png', () => {
    const g = window.game, R = window.__roof;
    g.cam.zoom = 1.6; g.panCameraToWorld(R.x, R.y);
    g.selectedIds = new Set([R.u]); g.updateSelectionUI(); g.updateCommandGrid();
});

// ---- troop car with passengers (a short line beside the HQ)
await page.evaluate(() => {
    const g = window.game, T = TILE_SIZE, hq = g.getHqEntity();
    g.cheats.instantBuild = true; g.infiniteResources = true;
    const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
    let s = null;
    for (let d = 4; d < 60 && !s; d++) for (const r of [hr - d, hr + d]) for (let c0 = hc - 20; c0 < hc + 10 && !s; c0++) {
        let ok = true;
        for (let c = c0; c < c0 + 10 && ok; c++) for (let rr = r - 3; rr <= r + 3; rr++) if (!g.isTileOpen(c, rr) || g.railTileObstructed(c, rr) || g.railTile(c, rr)) { ok = false; break; }
        if (ok) s = { c0, r };
    }
    const wx = (c) => c * T + 16, wy = (r) => r * T + 16;
    const piece = (type, c, r) => { g.placementRotation = 0; g.buildPlacementType = type; const b = g.tryPlaceRailPiece(wx(c), wy(r), false); g.buildPlacementType = null; g.buildSpatialGrid(); return b; };
    g.commitRailDrag(g.railDragTiles(s.c0, s.r, s.c0 + 9, s.r), false);
    const st = piece('station', s.c0 + 5, s.r);
    g.buildPlacementType = 'stationmgr'; g.tryPlaceRailPiece((s.c0 + 5) * T, (s.r + 2) * T, false); g.buildPlacementType = null;
    ['locomotive', 'car_unit', 'locomotive'].forEach((t, i) => piece(t, s.c0 + 4 + i, s.r));
    for (let i = 0; i < 30; i++) g.updateSimulation(0.05);
    const tr = g.trains.find(t => g.railCars(t).some(c => c.type === 'car_unit' && Math.floor(c.x / T) === s.c0 + 5));
    const car = g.railCars(tr).find(c => c.type === 'car_unit');
    car.passengers = car.passengers || [];
    const types = ['rifleman', 'rifleman', 'medic', 'engineer', 'rifleman', 'rifleman', 'rifleman'];
    types.forEach((t, k) => { const u = g.createUnit(t, car.x, car.y); g.removeEntityQuiet(u); car.passengers.push(u); });
    // the boarding soldier: walks up to the car, then its ghost slides in
    const b = g.createUnit('rifleman', car.x + 6, car.y + 42); g.buildSpatialGrid();
    g.noteRailBoard(b, car);
    window.__train = { x: car.x, y: car.y };
    g.cheats.instantBuild = false; g.infiniteResources = false;
});
await view('shot_v142_train.png', () => {
    const g = window.game, S = window.__train;
    g.cam.zoom = 3; g.panCameraToWorld(S.x, S.y + 10);
    g.selectedIds = new Set(); g.updateSelectionUI(); g.updateCommandGrid();
});

// ---- Tactical Map: OPS INTEL mercenaries
await page.evaluate(() => {
    const g = window.game;
    for (const c of g.mercCamps) c.discovered = true;
    g.openTacticalMap(); g.setTacIntelTab('mercs'); g.refreshTacIntel(true);
});
await shot('shot_v142_tacmap.png');

await browser.close();
