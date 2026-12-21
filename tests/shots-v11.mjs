// V11 screenshots: a staged special-items scene (ground radio, radio operator with indicators, HQ storage panel) to
// dist/shot_items.png and the Tactical Operations Map with a pending fire mission to dist/shot_tacmap.png.
//   run:  node tests/shots-v11.mjs     (after npm run build; part of npm run test:shots)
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
    localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; }
    const hq = g.getHqEntity();
    g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && Math.hypot(e.x - hq.x, e.y - hq.y) < 900).forEach(z => g.removeEntityQuiet(z));
    const eng = g.entities.find(e => e.type === 'engineer');
    // one radio on the ground, one equipped on a rifleman, one carried (stowed) by the humvee
    g.deployItemFromHq(g.hqItems[0], eng.x + 60, eng.y - 70);
    const rifle = g.createUnit('rifleman', hq.x + 150, hq.y - 90); g.buildSpatialGrid();
    const r2 = g.getItem(g.hqItems[0]); g.hqItems = g.hqItems.filter(i => i !== r2.id); r2.state = 'carried'; r2.holderId = rifle.id; rifle.itemIds = [r2.id]; g.equipItem(rifle, r2.id);
    const hv = g.entities.find(e => e.type === 'humvee');
    const r3 = g.getItem(g.hqItems[0]); g.hqItems = g.hqItems.filter(i => i !== r3.id); r3.state = 'carried'; r3.holderId = hv.id; hv.itemIds = [r3.id];
    // fire support assets + enemies for the map
    const arty = g.createBuilding('artillery', hq.x + 260, hq.y - 230, true);
    const silo = g.createBuilding('silo', hq.x - 40, hq.y - 300, true);
    for (let i = 0; i < 12; i++) { const z = g.createZombie(i % 3 ? 'walker' : 'brute', rifle.x + 120 + (i % 4) * 26, rifle.y - 60 + Math.floor(i / 4) * 26); z.speed = 0; }
    g.buildSpatialGrid(); g.updateFogOfWar();
    g.selectedIds.clear(); g.selectedIds.add(rifle.id); g.updateSelectionUI();
    g.panCameraToWorld(hq.x + 120, hq.y - 120); g.setZoom(1.3);
    window.__arty = arty.id; window.__tgt = { x: rifle.x + 170, y: rifle.y - 30 };
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(root, 'dist', 'shot_items.png') });
// HQ storage panel
await page.evaluate(() => { const g = window.game; const hq = g.getHqEntity(); g.selectedIds.clear(); g.selectedIds.add(hq.id); g.updateSelectionUI(); g._selItemId = g.hqItems[0]; g.updateSelectionUI(); });
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(root, 'dist', 'shot_hq_items.png'), clip: { x: 0, y: 860 - 180, width: 1400, height: 180 } });
// tactical map with a designated target
await page.evaluate(() => { const g = window.game; const a2 = g.createBuilding('artillery', g.getHqEntity().x + 420, g.getHqEntity().y - 60, true); g.buildSpatialGrid(); g.openTacticalMap(); g.renderTacticalMap(); g.tacSelectWeapon(window.__arty); g.tacSelectWeapon(a2.id, true); g.tacSetMode('arty_barrage'); g.tacDesignate(window.__tgt.x, window.__tgt.y); g.tac.zoom = 9; g.tacCenterOn(g.getHqEntity().x + 300, g.getHqEntity().y - 250); g.refreshTacPanel(true); });
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(root, 'dist', 'shot_tacmap.png') });
await browser.close();
console.log('Wrote dist/shot_items.png, dist/shot_hq_items.png, dist/shot_tacmap.png');
