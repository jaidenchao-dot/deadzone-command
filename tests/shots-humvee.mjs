// Humvee crew screenshots:
//   node tests/shots-humvee.mjs -> dist/shot_humvee_crew.png  (three Humvees at 4x: empty (no gunner), windows UP with a
//                                                              full crew (only the roof gunner shows), windows DOWN with
//                                                              a full crew firing from the TR / BL / BR windows)
//                                  dist/shot_humvee_ui.png    (the selection card + COMBAT MODE button)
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
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();
    const hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 2;
    g.surgeTimer = 1e9; g.showEndModal = () => {};
    const bx = hq.x - 330, by = hq.y - 250;
    const mk = (x, y, crew, down) => {
        const h = g.createVehicle('humvee', x, y); h.angle = 0; h.turretAngle = 0; h.holdPosition = true;
        h.passengers.length = 0;
        for (let i = 0; i < crew; i++) { const u = g.createUnit('rifleman', x, y); g.entities.splice(g.entities.indexOf(u), 1); u._removed = true; h.passengers.push(u); }
        if (down) g.setHumveeWindows(h, true);
        return h;
    };
    mk(bx, by, 0, false);
    mk(bx + 90, by, 4, false);
    const h3 = mk(bx + 180, by, 4, true);
    // enemies on both sides of the third Humvee (held in place, unkillable)
    [[bx + 200, by - 120], [bx + 150, by + 120], [bx + 240, by + 110], [bx + 60, by - 140]].forEach(([x, y]) => { const z = g.createZombie('walker', x, y, false); z.speed = 0; z.hp = z.maxHp = 1e6; z.damage = 0; });
    g.buildSpatialGrid(); g.updateFogOfWar();
    for (let i = 0; i < 30; i++) { g.entities.filter(e => e.category === 'zombie').forEach(z => { z.vx = 0; z.vy = 0; }); g.updateSimulation(0.05); }
    // freeze the moment of a shot on every window for the picture
    h3._win.forEach(w => { if (w && w.out > 0.5) w.flash = 0.05; });
    g.selectedIds = new Set([h3.id]);
    g.setZoom(2); g.panCameraToWorld(bx + 90, by);
    g.render(); g.updateSelectionUI(); g.updateCommandGrid();
    window.__shotBox = { x: bx - 30, y: by - 30 };
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_humvee_ui.png') });
const zoomPng = await page.evaluate(() => {
    const g = window.game, z = g.cam.zoom || 1, b = window.__shotBox;
    const sx = (b.x - g.cam.x) * z, sy = (b.y - g.cam.y) * z, W = 240 * z, H = 60 * z;
    const cv = document.createElement('canvas'); cv.width = W * 2; cv.height = H * 2; const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.drawImage(g.canvas, sx, sy, W, H, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/png');
});
(await import('fs')).writeFileSync(path.join(root, 'dist', 'shot_humvee_crew.png'), Buffer.from(zoomPng.split(',')[1], 'base64'));
await browser.close();
console.log('wrote dist/shot_humvee_crew.png, dist/shot_humvee_ui.png');
