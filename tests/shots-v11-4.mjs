// V11.4 screenshots: the Technology Tree opened from the Armory, the Armory's command panel, a wall on repair cooldown
// and a soldier whose A-10 flare is cooling down.
//   node tests/shots-v11-4.mjs            -> dist/shot_v114_techtree.png   (Technology Tree: one researched, one available)
//                                            dist/shot_v114_armory.png     (Armory selected: TECH TREE button)
//                                            dist/shot_v114_repair_cd.png  (wall selected: repair cooldown)
//                                            dist/shot_v114_flare_cd.png   (flare carrier selected: A-10 cooldown)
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
    g.scrap = 900; g.fuel = 400;
    const tile = (x, y) => ({ x: Math.floor(x / T) * T + 16, y: Math.floor(y / T) * T + 16 });
    const ap = tile(hq.x - 200, hq.y - 220);
    const arm = g.createBuilding('armory', ap.x + 16, ap.y + 16, true);
    const wp = tile(hq.x + 60, hq.y - 240);
    const walls = [0, 1, 2, 3, 4].map(i => g.createBuilding('wall', wp.x + i * T, wp.y, true));
    const u = g.createUnit('rifleman', hq.x + 120, hq.y - 150);
    const rec = g.createSpecialItem('airstrike'); rec.state = 'carried'; rec.holderId = u.id; u.itemIds = [rec.id];
    g.buildSpatialGrid(); g._navCheckT = 0; g.buildNavGrid(true);
    walls[2].hp = walls[2].maxHp - 900; g.repairFortifications([walls[2]]); walls[2].hp -= 650;
    rec.readyAt = g.elapsedTime + 35;
    g.panCameraToWorld(hq.x, hq.y - 160);
    window.__s = { arm: arm.id, wall: walls[2].id, u: u.id, rec: rec.id };
    g.upgrades.ballistics = false; g.upgrades.armor = false;
    g.selectedIds.clear(); g.selectedIds.add(arm.id); g.updateSelectionUI(); g.render(); g.updateHUDReadouts();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_v114_armory.png') });
await page.evaluate(() => { const g = window.game; g.openTechTree(); g.buyTech('ballistics'); g._techSel = 'armor'; g._techSig = null; g.refreshTechTree(); });
await page.screenshot({ path: path.join(root, 'dist', 'shot_v114_techtree.png') });
await page.evaluate(() => { const g = window.game; g.closeTechTree(); g.selectedIds.clear(); g.selectedIds.add(window.__s.wall); g.updateSelectionUI(); g.render(); g.updateHUDReadouts(); });
await page.screenshot({ path: path.join(root, 'dist', 'shot_v114_repair_cd.png') });
await page.evaluate(() => { const g = window.game; g.selectedIds.clear(); g.selectedIds.add(window.__s.u); g._selItemId = window.__s.rec; g.updateSelectionUI(); g.render(); g.updateHUDReadouts(); });
await page.screenshot({ path: path.join(root, 'dist', 'shot_v114_flare_cd.png') });
await browser.close();
console.log('Wrote dist/shot_v114_techtree.png, dist/shot_v114_armory.png, dist/shot_v114_repair_cd.png, dist/shot_v114_flare_cd.png');
