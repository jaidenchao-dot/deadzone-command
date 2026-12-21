// V11.7 screenshots:
//   node tests/shots-v11-7.mjs  -> dist/shot_v117_turrets.png   (the four specializations on the ground and on a wall,
//                                                                firing: minigun spin, sniper round, laser beam + burning)
//                                  dist/shot_v117_base.png      (player base with the building art pass & idle animations)
//                                  dist/shot_v117_bomber.png    (the remodelled bomber at 4x next to the other aircraft)
//                                  dist/shot_v117_choice.png    (the specialization choices in the action panel)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
page.on('pageerror', e => console.log('PAGE ERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(() => {
    localStorage.clear();
    const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    const T = TILE_SIZE, hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 2;
    g.scrap = 1e5; g.fuel = 1e5; g.surgeTimer = 1e9;
    const tile = (x, y) => ({ x: Math.floor(x / T) * T + 16, y: Math.floor(y / T) * T + 16 });
    // wall line with the four specializations mounted, and four on the ground below
    const y0 = tile(0, hq.y - 160).y, x0 = tile(hq.x - 180, 0).x;
    const walls = []; for (let k = 0; k < 10; k++) { const w = g.createBuilding('wall', x0 + k * T, y0, true); w.orient = 'h'; walls.push(w); }
    g.buildSpatialGrid(); g.rebuildWallIndex();
    TURRET_SPEC_ORDER.forEach((k, i) => {
        const w = walls[1 + i * 2]; const t = g.createBuilding('turret', w.x, w.y, true); t.mountedOn = w.id; t.elevated = true; w.mountedTurret = t.id; t.spec = k; g.applyTurretSpec(t, true);
        const t2 = g.createBuilding('turret', w.x, w.y + 110, true); t2.spec = k; g.applyTurretSpec(t2, true);
    });
    const dflt = g.createBuilding('turret', x0 + 11 * T, y0 + 110, true);
    // a horde north of the wall
    for (let i = 0; i < 40; i++) { const z = g.createZombie(i % 9 === 0 ? 'brute' : 'walker', x0 + 20 + (i % 10) * 30, y0 - 120 - Math.floor(i / 10) * 26, false); z.speed = 0; }
    g.buildSpatialGrid(); g.updateFogOfWar();
    for (let i = 0; i < 40; i++) { g.entities.filter(e => e.category === 'zombie').forEach(z => { z.speed = 0; z.vx = 0; z.vy = 0; }); g.updateSimulation(0.05); }
    g.selectedIds.clear();
    g.setZoom(1.8); g.panCameraToWorld(x0 + 150, y0 + 20);
    g.render(); g.updateSelectionUI();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_v117_turrets.png') });
// close-up (3x) of the wall-mounted & ground specializations, cut straight from the game canvas
const zoomPng = await page.evaluate(() => {
    const g = window.game, z = g.cam.zoom || 1, w = g.entities.filter(e => e.type === 'wall').sort((a, b) => a.x - b.x)[0];
    const sx = (w.x - 20 - g.cam.x) * z, sy = (w.y - 40 - g.cam.y) * z, W = 330 * z, H = 160 * z;
    const cv = document.createElement('canvas'); cv.width = W * 3 / z * 1.2; cv.height = H * 3 / z * 1.2; const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.drawImage(g.canvas, sx, sy, W, H, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/png');
});
(await import('fs')).writeFileSync(path.join(root, 'dist', 'shot_v117_turrets_zoom.png'), Buffer.from(zoomPng.split(',')[1], 'base64'));
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' || (e.category === 'building' && (e.type === 'turret' || e.type === 'wall'))).forEach(e => g.removeEntityQuiet(e));
    g.burning.length = 0; g.beams.length = 0; g.projectiles.length = 0;
    const put = (ty, dx, dy) => g.createBuilding(ty, hq.x + dx, hq.y + dy, true);
    put('barracks', -250, -200); put('motorpool', -100, -230); put('armory', 70, -210); put('medictent', 200, -200);
    put('housing', 330, -200); put('silo', -260, 200); put('artillery', -130, 200); put('watchtower', 0, 190); put('turret', 60, 180);
    put('battalionhq', 200, 230);
    g.buildSpatialGrid(); g.updateFogOfWar(); g.elapsedTime += 0.6;
    g.setZoom(1.15); g.panCameraToWorld(hq.x + 30, hq.y);
    g.render();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_v117_base.png') });
// bomber close-up: draw sprites at 4x on a blank canvas
const bomberPng = await page.evaluate(() => {
    const keys = ['veh_bomber', 'veh_blackhawk', 'veh_apache', 'veh_chinook'];
    const cv = document.createElement('canvas'); cv.width = 1100; cv.height = 300; const c = cv.getContext('2d');
    c.fillStyle = '#3a4048'; c.fillRect(0, 0, cv.width, cv.height); c.imageSmoothingEnabled = false;
    let x = 20; for (const k of keys) { const s = SpriteBank[k]; c.drawImage(s, x, 20, s.width * 4, s.height * 4); x += s.width * 4 + 20; }
    const w = SpriteBank.wrecks.bomber; c.drawImage(w, 20, 280 - w.height * 1.5, w.width * 1.5, w.height * 1.5);
    return cv.toDataURL('image/png');
});
const fs = await import('fs');
fs.writeFileSync(path.join(root, 'dist', 'shot_v117_bomber.png'), Buffer.from(bomberPng.split(',')[1], 'base64'));
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    const t = g.createBuilding('turret', hq.x + 120, hq.y + 120, true); g.buildSpatialGrid();
    g.selectedIds.clear(); g.selectedIds.add(t.id); g.updateSelectionUI();
    const b = document.querySelector('.cmd-btn[data-hotkey="K"]'); b.dispatchEvent(new MouseEvent('mouseenter'));
    g.setZoom(2); g.panCameraToWorld(t.x, t.y); g.render();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_v117_choice.png') });
await browser.close();
console.log('wrote dist/shot_v117_*.png');
