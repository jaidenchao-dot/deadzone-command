// V14 bug-fix screenshots:
//   node tests/shots-v14-4.mjs -> dist/shot_v144_nuke_<t>.png  (the atomic detonation at t = 0.15 / 0.8 / 2 / 5 / 12 / 25 / 40 s)
//                                 dist/shot_v144_nuke_strip.png (the cloud alone at the same moments, side by side)
//                                 dist/shot_v144_radiation.png  (a radiation zone: boundary markers, label, HUD warning,
//                                                                minimap, troops losing health with the ☢ marker + card)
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

await page.evaluate(() => {
    localStorage.clear();
    const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();
    for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) row[c] = 2; }
    g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
    g.surgeTimer = 1e9; g.showEndModal = () => {};
    g.selectedIds = new Set(); g.updateSelectionUI(); g.updateCommandGrid();
    const hq = g.getHqEntity();
    window.__X = hq.x + 2200; window.__Y = hq.y - 2400;
    g.setZoom(0.45); g.panCameraToWorld(window.__X, window.__Y - 450);
    window.__bl = g.detonateAtomic(window.__X, window.__Y, BOMB_PAYLOADS.atomic.splash, null);
});
for (const t of [0.15, 0.8, 2, 5, 12, 25, 40]) {
    await page.evaluate((t) => { const g = window.game, bl = window.__bl; while (bl.t < t) g.updateSimulation(0.05); g.render(); }, t);
    await shot(`shot_v144_nuke_${String(t).replace('.', '_')}.png`);
}
// the cloud alone (its pixel buffer at 1x art pixels, scaled 2x) at the same moments
save('shot_v144_nuke_strip.png', await page.evaluate(() => {
    const g = window.game, bl = window.__bl, art = g.nukeArtFor(bl);
    const ts = [0.3, 1, 2.5, 5, 10, 20, 35], S = 1;
    const cv = document.createElement('canvas'); cv.width = art.W * ts.length * S; cv.height = art.H * S;
    const c = cv.getContext('2d'); c.imageSmoothingEnabled = false; c.fillStyle = '#3a4048'; c.fillRect(0, 0, cv.width, cv.height);
    ts.forEach((t, i) => { g.nukePaint(art, t); c.drawImage(art.cv, i * art.W * S, 0, art.W * S, art.H * S); c.fillStyle = '#fff'; c.font = '14px monospace'; c.fillText(t + ' s', i * art.W * S + 6, 16); });
    return cv.toDataURL();
}));

// radiation zone with troops inside
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    g.atomicBlasts = []; g._nukeArt = null; g.radZones = [];
    const X = hq.x + 900, Y = hq.y - 1300;
    g.radZones.push({ x: X, y: Y, r: 520, t: 247, T: 300 });
    const us = [];
    for (let i = 0; i < 4; i++) { const u = g.createUnit('rifleman', X - 380 + i * 34, Y + 120); u.autoPursue = false; us.push(u); }
    const hv = g.createVehicle('humvee', X - 300, Y + 190); us.push(hv);
    g.buildSpatialGrid();
    for (let i = 0; i < 120; i++) g.updateSimulation(0.05);
    g.setZoom(1); g.panCameraToWorld(X - 250, Y + 40);
    g.selectedIds = new Set([us[0].id]); g.updateSelectionUI(); g.updateCommandGrid();
    g.mouseWorld = { x: X - 120, y: Y - 60 };
    g.updateHUDReadouts(); g.render(); g.renderMinimap();
});
await shot('shot_v144_radiation.png');
await browser.close();
console.log('screenshots written to dist/shot_v144_*.png');
