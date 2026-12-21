// V11.3 screenshots: a staged defensive line — tier-3 walls with an armoured (tier-3) gate and an ordinary gate, turrets
// mounted on a horizontal and on a vertical wall section, a twin-barrel Howitzer mid-recoil, a Medic Tent treating
// several patients, a Barracks Housing block and a supply truck inside the HQ resupply ring.
//   node tests/shots-v11-3.mjs            -> dist/shot_v113_defence.png (walls / gates / turrets / housing / tent)
//                                            dist/shot_v113_artillery.png (twin-barrel battery, zoomed)
//                                            dist/shot_v113_grid.png (engineer command grid with 16 commands)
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
    g.specialItems.filter(r => r.type === 'airstrike').forEach(r => g.consumeItem(r)); g._flaresPlaced = true;
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 2;
    g.infiniteResources = true; g.applyInfiniteResources();
    const tile = (x, y) => ({ x: Math.floor(x / T) * T + 16, y: Math.floor(y / T) * T + 16 });
    // a wall line north of the HQ: tier 3 on the left, an armoured gate, tier 0 on the right, an ordinary gate
    const y0 = tile(hq.x, hq.y - 230).y, x0 = tile(hq.x - 200, 0).x;
    const line = [];
    for (let k = 0; k < 14; k++) {
        if (k === 4 || k === 10) { const gt = g.createBuilding('gate', x0 + k * T, y0, true, 0); if (k === 4) g.setWallTier(gt, 3); line.push(gt); continue; }
        const w = g.createBuilding('wall', x0 + k * T, y0, true); w.orient = 'h'; if (k < 7) g.setWallTier(w, 3); line.push(w);
    }
    // a vertical leg down from the right end
    const col = [];
    for (let k = 1; k <= 4; k++) { const w = g.createBuilding('wall', x0 + 13 * T, y0 + k * T, true); w.orient = 'v'; col.push(w); }
    g.buildSpatialGrid(); g._navCheckT = 0; g.buildNavGrid(true);
    const mount = (w) => { const t = g.createBuilding('turret', w.x, w.y, true); t.mountedOn = w.id; t.elevated = true; w.mountedTurret = t.id; t.angle = -Math.PI / 2 + 0.3; t.muzzleFlash = 0.05; t.recoilAt = g.elapsedTime - 0.01; return t; };
    mount(line[2]); mount(line[8]); mount(col[2]);
    line[6].hp = line[6].maxHp * 0.4; line[11].hp = line[11].maxHp * 0.3;
    // housing & medic tent with patients
    g.createBuilding('housing', hq.x + 200, hq.y - 40, true);
    const tent = g.createBuilding('medictent', hq.x - 230, hq.y + 10, true); g.upgradeMedicTents([tent]);
    [0, 1, 2, 3, 4].forEach(i => { const u = g.createUnit('rifleman', tent.x + 70 + (i % 3) * 26, tent.y - 30 + Math.floor(i / 3) * 30); u.hp = 40 + i * 10; });
    // twin-barrel howitzer mid-recoil, a tier-1 battery beside it
    const a = g.createBuilding('artillery', hq.x + 60, hq.y + 190, true); a.tier = 2; g.applyArtilleryTier(a); a.angle = -0.6; a.recoilAtB = [g.elapsedTime - 0.08, g.elapsedTime - 0.9]; a.muzzleFlash = 0.1; a.flashBarrel = 0;
    const a1 = g.createBuilding('artillery', hq.x - 90, hq.y + 190, true); a1.tier = 1; g.applyArtilleryTier(a1); a1.angle = -0.9;
    const sv = g.entities.find(e => e.type === 'supplytruck'); sv.x = hq.x + 220; sv.y = hq.y + 120; sv._hqAuto = true;
    g.buildSpatialGrid(); g.updateFogOfWar();
    g.updateSimulation(0.05);
    g.selectedIds.clear(); g.selectedIds.add(hq.id); g.selectedIds.add(tent.id);
    g.setZoom(1.3); g.panCameraToWorld(hq.x, hq.y - 40);
    window.__a = a.id;
    g.render(); g.renderMinimap(); g.updateSelectionUI();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_v113_defence.png') });
await page.evaluate(() => {
    const g = window.game, a = g.getEntityById(window.__a);
    g.selectedIds.clear(); g.selectedIds.add(a.id);
    g.setZoom(1.8); g.panCameraToWorld(a.x, a.y);
    g.render(); g.updateSelectionUI();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_v113_artillery.png') });
await page.evaluate(() => {
    const g = window.game, eng = g.entities.find(e => e.type === 'engineer');
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    g.setZoom(1.0); g.panCameraToWorld(eng.x, eng.y);
    g.render(); g.updateSelectionUI();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_v113_grid.png') });
await browser.close();
console.log('wrote dist/shot_v113_defence.png, dist/shot_v113_artillery.png, dist/shot_v113_grid.png');
