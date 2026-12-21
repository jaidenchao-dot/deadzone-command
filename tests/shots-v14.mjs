// V14 railway screenshots:
//   node tests/shots-v14.mjs -> dist/shot_v14_art.png       (track pieces, platform, cars, signals, gate, manager + railway icons, 3x)
//                               dist/shot_v14_network.png   (a loop with two stations, signals, a gate and two trains; a train selected + DETAILS)
//                               dist/shot_v14_menu.png      (engineer selected: the RAILROADS submenu)
//                               dist/shot_v14_place.png     (placing a Station Starter on a curve: red ghost + reason)
//                               dist/shot_v14_schedule.png  (the schedule screen)
//                               dist/shot_v14_station.png   (the station screen with its rules)
//                               dist/shot_v14_netstatus.png (the network status screen)
//   optional: node tests/shots-v14.mjs <width> <height>
import { chromium } from 'playwright';
import fs from 'fs';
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
const save = (name, dataUrl) => fs.writeFileSync(path.join(root, 'dist', name), Buffer.from(dataUrl.split(',')[1], 'base64'));
const shot = (name) => page.screenshot({ path: path.join(root, 'dist', name) });

// ---- art sheet
save('shot_v14_art.png', await page.evaluate(() => {
    const S = 3;
    const cv = document.createElement('canvas'); cv.width = 1180; cv.height = 560;
    const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.fillStyle = '#2a2f26'; c.fillRect(0, 0, cv.width, cv.height);
    c.font = '11px monospace'; c.fillStyle = '#c9d1d9';
    // track masks: straight, curve, junction, crossing, dead end, isolated
    const masks = [[10, 'h'], [5, 'v'], [3, 'h'], [6, 'h'], [12, 'h'], [9, 'h'], [11, 'h'], [14, 'h'], [15, 'h'], [2, 'h'], [0, 'h']];
    masks.forEach(([m, ax], i) => { const im = railTrackSprite(m, ax); c.drawImage(im, 16 + i * 104, 26, im.width * S, im.height * S); c.fillText('m=' + m, 16 + i * 104, 18); });
    const keys = ['bld_station', 'bld_station_ext', 'bld_rail_signal', 'bld_chain_signal', 'bld_traingate', 'bld_locomotive', 'bld_car_res', 'bld_car_unit', 'bld_car_ammo', 'bld_stationmgr'];
    let x = 16;
    keys.forEach((k) => { const im = SpriteBank[k]; if (!im) return; const s = im.width > 40 ? 2 : S; c.drawImage(im, x, 160, im.width * s, im.height * s); c.fillText(k.replace('bld_', ''), x, 152); x += Math.max(100, im.width * s + 14); });
    const icons = Object.keys(UI_ICON_DEFS).filter(k => /^rail|^b_(rail|station|traingate|chain|locomotive|car_)/.test(k));
    icons.forEach((k, i) => {
        const t = document.createElement('canvas'); t.width = t.height = 16;
        UI_ICON_DEFS[k].draw(uiPainter(t.getContext('2d')));
        const col = i % 12, row = Math.floor(i / 12);
        c.drawImage(t, 16 + col * 96, 330 + row * 100, 48, 48); c.fillText(k, 16 + col * 96, 392 + row * 100);
    });
    return cv.toDataURL();
}));

// ---- world scene
await page.evaluate(() => {
    localStorage.clear(); const g = window.game;
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    for (const row of g.fog) for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 2;
    g.setCheat('noFog', true);
    g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && e.category !== 'hive' && e.category !== 'mercstruct').forEach(z => g.removeEntityQuiet(z));
    g.surgeTimer = 1e9; g.showEndModal = () => {}; g.updateResourceProducer = () => {};
    g.cheats.instantBuild = true; g.infiniteResources = true;
    const T = TILE_SIZE, hq = g.getHqEntity();
    const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
    let s = null;
    for (let d = 4; d < 60 && !s; d++) for (const r of [hr - d, hr + d]) for (let c0 = hc - 40; c0 < hc + 20 && !s; c0++) {
        let ok = true;
        for (let c = c0; c < c0 + 30 && ok; c++) for (let rr = r - 5; rr <= r + 3; rr++) if (!g.isTileOpen(c, rr) || g.railTileObstructed(c, rr)) { ok = false; break; }
        if (ok) s = { c0, r };
    }
    const wx = (c) => c * T + 16, wy = (r) => r * T + 16;
    const lay = (c0, r0, c1, r1) => g.commitRailDrag(g.railDragTiles(c0, r0, c1, r1), false);
    const piece = (type, c, r, rot = 0) => { g.placementRotation = rot; g.buildPlacementType = type; const b = g.tryPlaceRailPiece(wx(c), wy(r), false); g.buildPlacementType = null; g.buildSpatialGrid(); return b; };
    lay(s.c0, s.r, s.c0 + 29, s.r);
    lay(s.c0 + 9, s.r, s.c0 + 9, s.r - 3); lay(s.c0 + 9, s.r - 3, s.c0 + 20, s.r - 3); lay(s.c0 + 20, s.r - 3, s.c0 + 20, s.r);
    const A = piece('station', s.c0 + 3, s.r), B = piece('station', s.c0 + 26, s.r);
    piece('station_ext', s.c0 + 5, s.r); piece('station_ext', s.c0 + 28, s.r);
    g.buildPlacementType = 'stationmgr'; g.tryPlaceRailPiece((s.c0 + 3) * T, (s.r + 2) * T, false);
    g.buildPlacementType = 'stationmgr'; g.tryPlaceRailPiece((s.c0 + 26) * T, (s.r + 2) * T, false); g.buildPlacementType = null;
    piece('chain_signal', s.c0 + 7, s.r); piece('chain_signal', s.c0 + 22, s.r);
    piece('rail_signal', s.c0 + 11, s.r); piece('rail_signal', s.c0 + 18, s.r);
    piece('rail_signal', s.c0 + 11, s.r - 3); piece('rail_signal', s.c0 + 18, s.r - 3);
    piece('traingate', s.c0 + 14, s.r - 3);
    ['locomotive', 'car_res', 'car_ammo', 'locomotive'].forEach((t, i) => piece(t, s.c0 + 2 + i, s.r));
    ['locomotive', 'car_unit', 'locomotive'].forEach((t, i) => piece(t, s.c0 + 25 + i, s.r));
    for (let i = 0; i < 30; i++) g.updateSimulation(0.05);
    const t1 = g.trains.find(t => t.cars.length === 4), t2 = g.trains.find(t => t.cars.length === 3);
    t1.name = 'Supply Run';
    g.railAddStop(t1, A.id); g.railAddStop(t1, B.id); t1.sched.stops[0].act = 'load'; t1.sched.stops[1].act = 'unload'; t1.sched.stops[1].cond = 'empty';
    g.railCars(t1).find(c => c.type === 'car_res').res.scrap = 900;
    g.railStart(t1); g.railSendTo(t2, A.id);
    for (let i = 0; i < 20 * 9; i++) g.updateSimulation(0.05);
    window.__s = { s, A: A.id, B: B.id, t1: t1.id, t2: t2.id, lenB: g.railStation(B.id).len, mgrB: !!g.railStation(B.id).mgr };
});

console.log('scene', JSON.stringify(await page.evaluate(() => window.__s)));
await page.evaluate(() => {
    const g = window.game, S = window.__s, T = TILE_SIZE;
    const t1 = g.railTrain(S.t1);
    g.cam.zoom = 1.25; g.panCameraToWorld((S.s.c0 + 15) * T, (S.s.r - 1) * T);
    g.selectedIds = new Set([t1.primary]); g.updateSelectionUI(); g.updateCommandGrid(); g.toggleSelectionDetails(true); g.refreshLiveStatus();
    g.updateHUDReadouts(); g.render();
});
await shot('shot_v14_network.png');

// ---- engineer submenu
await page.evaluate(() => {
    const g = window.game;
    g.toggleSelectionDetails(false);
    const eng = g.entities.find(e => e.type === 'engineer' && e.faction === 'player');
    g.selectedIds = new Set([eng.id]); g.updateSelectionUI(); g.updateCommandGrid();
    document.querySelector('#command-grid .cmd-btn[data-hotkey="E"]').click();
    g.render();
});
await shot('shot_v14_menu.png');

// ---- invalid placement feedback (station on the siding curve)
await page.evaluate(() => {
    const g = window.game, S = window.__s, T = TILE_SIZE;
    g.cancelActiveAction(); g.selectedIds = new Set(); g.updateSelectionUI(); g.updateCommandGrid();
    g.buildPlacementType = 'station'; g.placementRotation = 0;
    g.mouseWorld = { x: (S.s.c0 + 9) * T + 16, y: (S.s.r - 3) * T + 16 };
    g.render();
});
await shot('shot_v14_place.png');

// ---- screens
await page.evaluate(() => { const g = window.game; g.buildPlacementType = null; const t1 = g.railTrain(window.__s.t1); g.selectedIds = new Set([t1.primary]); g.updateSelectionUI(); g.updateCommandGrid(); g.openRailModal('schedule', t1.id); });
await shot('shot_v14_schedule.png');
await page.evaluate(() => { const g = window.game; g.closeRailModal(); g.openRailModal('station', window.__s.A); });
await shot('shot_v14_station.png');
await page.evaluate(() => { const g = window.game; g.closeRailModal(); g.openRailModal('network'); });
await shot('shot_v14_netstatus.png');

await browser.close();
console.log('shots written to dist/shot_v14_*.png');
