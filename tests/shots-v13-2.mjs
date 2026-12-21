// V13 follow-up screenshots (data logs / flame / FPS update):
//   node tests/shots-v13-2.mjs -> dist/shot_v132_flame.png      (two Flame APCs firing streams at a horde, 3x crop, + a stream fading out)
//                                 dist/shot_v132_flame_1x.png   (the same scene at normal zoom, full battlefield with the FPS readout)
//                                 dist/shot_v132_datalogs.png   (Control Panel dropdown with DATA LOGS, then the empty Data Logs screen)
//                                 dist/shot_v132_logs_open.png  (the Data Logs screen itself, empty state)
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
page.on('pageerror', e => console.log('PAGE ERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
const save = (name, dataUrl) => fs.writeFileSync(path.join(root, 'dist', name), Buffer.from(dataUrl.split(',')[1], 'base64'));

const shot = await page.evaluate(() => {
    localStorage.clear();
    const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    g.entities.filter(e => e.category === 'zombie').forEach(z => g.removeEntityQuiet(z));   // (hives stay: no victory screen)
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 2;
    g.surgeTimer = 1e9; g.selectedIds.clear(); g.updateSelectionUI();
    g.shakeOffset = () => null;
    g.infiniteResources = true; g.applyInfiniteResources();
    const hq = g.getHqEntity(), T = TILE_SIZE;
    const x = hq.x + 120, y = hq.y + 170;
    const a1 = g.createVehicle('flameapc', x, y), a2 = g.createVehicle('flameapc', x + 10, y + 90);
    a2.angle = -0.4;
    const zs = [];
    for (let k = 0; k < 10; k++) { const z = g.createZombie(k % 3 ? 'walker' : 'runner', x + 110 + (k % 4) * 9, y - 30 + Math.floor(k / 4) * 22 + (k % 2) * 6, false); z.speed = 0; z.hp = z.maxHp = 1e6; zs.push(z); }
    g.buildSpatialGrid(); g.updateFogOfWar();
    g.setZoom(1); g.panCameraToWorld(x + 60, y + 30);
    for (let i = 0; i < 40; i++) { g.updateSimulation(0.05); }
    g.render();
    const z = g.cam.zoom || 1;
    const crop = (wx, wy, ww, wh, scale) => {
        const cv = document.createElement('canvas'); cv.width = ww * scale; cv.height = wh * scale;
        const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
        c.drawImage(g.canvas, (wx - g.cam.x) * z, (wy - g.cam.y) * z, ww * z, wh * z, 0, 0, cv.width, cv.height);
        return cv;
    };
    const live = crop(x - 40, y - 80, 220, 200, 3);
    // stop firing -> residual stream fading
    zs.forEach(e => g.removeEntityQuiet(e)); g.buildSpatialGrid();
    for (let i = 0; i < 7; i++) g.updateSimulation(0.05);
    g.render();
    const fade = crop(x - 40, y - 80, 220, 200, 3);
    const out = document.createElement('canvas'); out.width = live.width * 2 + 12; out.height = live.height;
    const oc = out.getContext('2d'); oc.fillStyle = '#000'; oc.fillRect(0, 0, out.width, out.height);
    oc.drawImage(live, 0, 0); oc.drawImage(fade, live.width + 12, 0);
    return { flame: out.toDataURL() };
});
save('shot_v132_flame.png', shot.flame);

// the same battle at normal zoom with the HUD (FPS readout bottom centre)
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    const x = hq.x + 120, y = hq.y + 170;
    for (let k = 0; k < 10; k++) { const z = g.createZombie('walker', x + 110 + (k % 4) * 9, y - 30 + Math.floor(k / 4) * 22, false); z.speed = 0; z.hp = z.maxHp = 1e6; }
    g.buildSpatialGrid();
    for (let i = 0; i < 30; i++) g.updateSimulation(0.05);
    g.paused = false;
});
await page.waitForTimeout(1500);
await page.evaluate(() => { window.game.paused = true; });
await page.screenshot({ path: path.join(root, 'dist', 'shot_v132_flame_1x.png') });

// Control Panel with DATA LOGS, then the screen
await page.evaluate(() => { const g = window.game; g.openControlPanel(); });
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(root, 'dist', 'shot_v132_datalogs.png'), clip: { x: 700, y: 0, width: 700, height: 260 } });
await page.evaluate(() => { const g = window.game; document.querySelector('#cp-menu .cp-item[data-entry="datalogs"]').click(); });
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(root, 'dist', 'shot_v132_logs_open.png') });
await browser.close();
console.log('V13 follow-up screenshots written to dist/shot_v132_*.png');
