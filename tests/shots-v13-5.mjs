// V13 resource storage screenshots:
//   node tests/shots-v13-5.mjs -> dist/shot_v135_art.png      (depot tiers 0 / 1 / 2, salvage pile and the new UI icons, 3x)
//                                 dist/shot_v135_network.png  (HQ + two linked depots selected: ranges, links, collectors)
//                                 dist/shot_v135_place.png    (placing a turret outside coverage: ENGINEER DELIVERY REQUIRED)
//                                 dist/shot_v135_delivery.png (an engineer carrying materials to a waiting blueprint, salvage)
//                                 dist/shot_v135_truck.png    (a Resource Mode truck selected: card + commands)
//                                 dist/shot_v135_stats.png    (the Statistics screen)
//   optional: node tests/shots-v13-5.mjs <width> <height>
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
save('shot_v135_art.png', await page.evaluate(() => {
    const S = 3, keys = ['bld_storage', 'bld_storage_t1', 'bld_storage_t2', 'res_drop'];
    const icons = ['b_storage', 'statistics', 'res_mode', 'sup_mode', 'res_load', 'res_unload', 'res_mix', 'res_salvage'];
    const cv = document.createElement('canvas'); cv.width = 860; cv.height = 330;
    const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.fillStyle = '#2a2f26'; c.fillRect(0, 0, cv.width, cv.height);
    c.font = '12px monospace'; c.fillStyle = '#c9d1d9';
    keys.forEach((k, i) => { const im = SpriteBank[k]; c.drawImage(im, 20 + i * 210, 30, im.width * S, im.height * S); c.fillText(k, 20 + i * 210, 20); });
    icons.forEach((k, i) => {
        const t = document.createElement('canvas'); t.width = t.height = 16;
        UI_ICON_DEFS[k].draw(uiPainter(t.getContext('2d')));
        c.drawImage(t, 20 + i * 104, 240, 48, 48); c.fillText(k, 20 + i * 104, 310);
    });
    return cv.toDataURL();
}));

await page.evaluate(() => {
    localStorage.clear(); const g = window.game;
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    for (const row of g.fog) for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 2;
    g.setCheat('noFog', true);
    g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && e.category !== 'hive' && e.category !== 'mercstruct').forEach(z => g.removeEntityQuiet(z)); g.surgeTimer = 1e9; g.checkWinLossConditions = () => {};
    g.updateResourceProducer = () => {};
    g.scrap = 1400; g.fuel = 500;
    const hq = g.getHqEntity(), T = TILE_SIZE;
    const open = (x, y, w, h) => {
        const c0 = Math.floor(x / T), r0 = Math.floor(y / T);
        for (let ring = 0; ring < 16; ring++) for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
            if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
            const c = c0 + dc, r = r0 + dr; let ok = true;
            for (let j = -1; j <= h && ok; j++) for (let i = -1; i <= w && ok; i++) if (!g.isTileOpen(c + i, r + j)) ok = false;
            if (!ok) continue;
            const x0 = c * T, y0 = r * T;
            if (g.entities.some(e => (e.category === 'building' || e.category === 'vehicle' || e.category === 'depot') && e.x > x0 - 50 && e.x < x0 + w * T + 50 && e.y > y0 - 50 && e.y < y0 + h * T + 50)) continue;
            return { x: c * T + w * T / 2, y: r * T + h * T / 2 };
        }
        return { x, y };
    };
    window.__open = open;
    const p1 = open(hq.x + 120, hq.y - 420, 2, 2); const d1 = g.createBuilding('storage', p1.x, p1.y, true); d1.res.scrap = 640; d1.res.fuel = 210;
    const p2 = open(hq.x + 140, hq.y - 800, 2, 2); const d2 = g.createBuilding('storage', p2.x, p2.y, true); d2.tier = 1; g.structureTierApply(d2); d2.res.scrap = 300; d2.res.fuel = 90;
    g.buildSpatialGrid(); g.buildNavGrid(true); g.resMarkDirty();
    window.__d = [d1.id, d2.id];
});

// ---- network overlay with a depot selected
await page.evaluate(() => {
    const g = window.game, d1 = g.getEntityById(window.__d[0]);
    g.cam.zoom = 0.7; g.panCameraToWorld(d1.x, d1.y - 60);
    g.selectedIds = new Set([d1.id]); g.updateSelectionUI(); g.updateCommandGrid(); g.toggleSelectionDetails(true); g.refreshLiveStatus();
    g.updateHUDReadouts(); g.render();
});
await shot('shot_v135_network.png');

// ---- placement feedback outside coverage
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    g.toggleSelectionDetails(false);
    g.selectedIds = new Set(); g.updateSelectionUI(); g.updateCommandGrid();
    const p = window.__open(hq.x - 120, hq.y - 1700, 2, 2);
    g.cam.zoom = 0.9; g.panCameraToWorld(p.x, p.y);
    g.buildPlacementType = 'turret'; g.mouseWorld = { x: p.x, y: p.y };
    g.updateHUDReadouts(); g.render();
});
await shot('shot_v135_place.png');

// ---- a delivery under way + a salvage pile
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    const p = window.__open(hq.x - 160, hq.y - 1550, 2, 2);
    g.tryPlaceBuilding(p.x, p.y, false); g.buildPlacementType = null;
    const tur = g.entities.find(e => e.type === "turret" && e.matJob);
    if (!tur) throw new Error("no delivery site: " + JSON.stringify([g.planSitePayment(p.x, p.y, 100, 20, 16), g.canPlaceBuildingAt("turret", p.x, p.y), p]));
    const eng = g.entities.find(e => e.type === 'engineer' && e.faction === 'player');
    g.issueOrders([eng], { kind: 'build', bldId: tur.id }, false);
    for (let i = 0; i < 2400 && !(eng.res && eng.res.scrap > 0 && Math.hypot(eng.x - tur.x, eng.y - tur.y) < 260); i++) { if (i % 10 === 0) g.entities.filter(e => e.category === "zombie").forEach(z => g.removeEntityQuiet(z)); g.updateSimulation(0.05); }
    g.entities.filter(e => e.category === "zombie").forEach(z => g.removeEntityQuiet(z));
    g.spawnResDrop(eng.x + 70, eng.y + 40, 180, 60);
    g.cam.zoom = 1.6; g.panCameraToWorld(eng.x + 20, eng.y - 20);
    g.selectedIds = new Set([eng.id]); g.updateSelectionUI(); g.updateCommandGrid(); g.refreshLiveStatus();
    g.updateHUDReadouts(); g.render();
});
await shot('shot_v135_delivery.png');

// ---- a Resource Mode truck
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    const sv = g.entities.find(e => e.type === 'supplytruck' && e.faction === 'player');
    g.toggleCargoMode([sv]); sv.res.scrap = 420; sv.res.fuel = 160; g.resBump();
    g.cam.zoom = 1.3; g.panCameraToWorld(sv.x, sv.y);
    g.selectedIds = new Set([sv.id]); g.updateSelectionUI(); g.updateCommandGrid(); g.refreshLiveStatus();
    g.updateHUDReadouts(); g.render();
});
await shot('shot_v135_truck.png');

// ---- statistics screen
await page.evaluate(() => {
    const g = window.game;
    g.stats.time = 3725; g.stats.unitsTrained = 14; g.stats.shells = 62; g.stats.scrapIn = 2310; g.stats.scrapOut = 1820;
    g.openStatistics();
});
await shot('shot_v135_stats.png');

await browser.close();
console.log('shots written to dist/shot_v135_*.png');
