// V13 bomber payload screenshots:
//   node tests/shots-v13-4.mjs -> dist/shot_v134_bombs.png    (the four bomb bodies + payload / altitude / command icons, 4x)
//                                 dist/shot_v134_payload.png  (the Airbase payload manager with a Bomber on bay 1)
//                                 dist/shot_v134_napalm.png   (two napalm fire zones burning, 2x)
//                                 dist/shot_v134_atomic.png   (an atomic detonation: shock front, fireball, mushroom cloud)
//                                 dist/shot_v134_cloud.png    (the mushroom cloud a few seconds later, radiation zone)
//                                 dist/shot_v134_carpet.png   (carpet-bombing rectangle preview, rotated, with the Bomber's card)
//                                 dist/shot_v134_confirm.png  (the "Confirm Atomic Strike?" dialog)
//                                 dist/shot_v134_dismantle.png (the "Dismantle this building?" dialog)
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
const shot = (name) => page.screenshot({ path: path.join(root, 'dist', name) });

// ---- bomb bodies & icons
save('shot_v134_bombs.png', await page.evaluate(() => {
    const S = 4, keys = ['bomb_body', 'bomb_napalm', 'bomb_carpet', 'bomb_atomic'];
    const icons = ['payload', 'pl_standard', 'pl_napalm', 'pl_carpet', 'pl_atomic', 'alt_up', 'alt_down', 'auto_drop_on', 'auto_drop_off', 'drop_bomb', 'target_loc'];
    const cv = document.createElement('canvas'); cv.width = 900; cv.height = 260;
    const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.fillStyle = '#2a2f26'; c.fillRect(0, 0, cv.width, cv.height);
    c.font = '12px monospace'; c.fillStyle = '#c9d1d9';
    keys.forEach((k, i) => { const im = SpriteBank[k]; c.drawImage(im, 20 + i * 200, 30, im.width * S, im.height * S); c.fillText(k, 20 + i * 200, 20); });
    icons.forEach((k, i) => {
        const t = document.createElement('canvas'); t.width = t.height = 16;
        UI_ICON_DEFS[k].draw(uiPainter(t.getContext('2d')));
        c.drawImage(t, 20 + i * 78, 140, 48, 48); c.fillText(k, 20 + i * 78, 210);
    });
    return cv.toDataURL();
}));

await page.evaluate(() => {
    localStorage.clear(); const g = window.game;
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    for (const row of g.fog) for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 2;
    g.setCheat('noFog', true);
    g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z)); g.surgeTimer = 1e9;
    g.scrap = 60000; g.fuel = 40000;
});

// ---- payload manager
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity(), T = TILE_SIZE;
    const ab = g.createBuilding('airbase', Math.floor((hq.x + 160) / T) * T + 16, Math.floor((hq.y - 300) / T) * T + 16, true);
    const b = g.createVehicle('bomber', ab.x, ab.y - 200); g.removeEntityQuiet(b); b.state = 'stored'; ab.storedPlanes.push(b);
    const st = g.airbaseBombStore(ab); st.napalm = 6; st.carpet = 40;
    g.buildSpatialGrid();
    g.selectedIds = new Set([ab.id]); g.updateSelectionUI(); g.updateCommandGrid();
    g.openPayloadManager(ab.id, b.id); g.render();
});
await shot('shot_v134_payload.png');
await page.evaluate(() => window.game.closePayloadManager());

// ---- napalm
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    const x = hq.x - 240, y = hq.y - 380;
    for (let i = 0; i < 8; i++) { const z = g.createZombie('walker', x - 60 + i * 18, y + (i % 3) * 20, false); z.hp = z.maxHp = 1e6; }
    g.buildSpatialGrid();
    g.spawnNapalmZone(x, y); g.spawnNapalmZone(x + 150, y + 40);
    for (let i = 0; i < 40; i++) g.updateSimulation(0.05);
    g.selectedIds.clear(); g.updateSelectionUI(); g.updateCommandGrid();
    g.setZoom(2); g.panCameraToWorld(x + 75, y + 20); g.render();
});
await shot('shot_v134_napalm.png');

// ---- atomic
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    const X = hq.x + 2200, Y = hq.y - 2400;
    g.fireZones = [];
    g.setZoom(0.5); g.panCameraToWorld(X, Y - 200);
    g.detonateAtomic(X, Y, BOMB_PAYLOADS.atomic.splash, null);
    for (let i = 0; i < 18; i++) g.updateSimulation(0.05);
    g.render();
});
await shot('shot_v134_atomic.png');
await page.evaluate(() => { const g = window.game; for (let i = 0; i < 160; i++) g.updateSimulation(0.05); g.render(); });
await shot('shot_v134_cloud.png');

// ---- carpet preview + card
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    g.atomicBlasts = []; g.radZones = [];
    const b = g.createVehicle('bomber', hq.x - 300, hq.y - 500); b.fuel = b.fuelMax = 1e9;
    b.payload = 'carpet'; g.initBomber(b); b.ammo.bombs = 140; b.altM = b.altTgt = 16000; b.autoDrop = false;
    g.buildSpatialGrid();
    g.setZoom(1); g.panCameraToWorld(hq.x, hq.y - 400);
    g.selectedIds = new Set([b.id]); g.updateSelectionUI(); g.updateCommandGrid();
    g.startBomberTargeting([b]);
    g.mouseWorld = { x: hq.x + 150, y: hq.y - 380 }; g._carpetAngle = 0.5;
    g.render();
});
await shot('shot_v134_carpet.png');

// ---- confirm dialogs
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    g.cancelActiveAction();
    const b = g.createVehicle('bomber', hq.x + 300, hq.y - 600); b.fuel = b.fuelMax = 1e9;
    b.payload = 'atomic'; b.autoDrop = false; g.initBomber(b); b.ammo.bombs = 1; b.altM = b.altTgt = 7000;
    g.buildSpatialGrid();
    g.selectedIds = new Set([b.id]); g.updateSelectionUI(); g.updateCommandGrid();
    g.commandDropBomb([b]); g.render();
});
await shot('shot_v134_confirm.png');
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity(), T = TILE_SIZE;
    g.cancelActiveAction();
    const t = g.createBuilding('turret', Math.floor((hq.x - 200) / T) * T + 16, Math.floor((hq.y + 200) / T) * T + 16, true);
    g.buildSpatialGrid();
    g.selectedIds = new Set([t.id]); g.updateSelectionUI(); g.updateCommandGrid();
    g.requestDismantle(); g.render();
});
await shot('shot_v134_dismantle.png');

await browser.close();
console.log('wrote dist/shot_v134_*.png');
