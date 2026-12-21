// Formation System Additions screenshots: the SPECIFIC TROOPS section of the Formation Editor, the Technology Tree node,
// the Army Command Center (4x + in the base), the ARMY COMMAND screen, choosing the place, an army being raised.
//   run:  node tests/shots-army.mjs   (after npm run build)  ->  dist/shot_army_*.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const W = +process.argv[2] || 1400, H = +process.argv[3] || 860;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const shot = async (name, clip) => { await page.waitForTimeout(200); await page.screenshot({ path: path.join(root, 'dist', `shot_army_${name}.png`), clip }); };
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(() => {
    localStorage.clear(); const g = window.game;
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate(); g.showEndModal = () => {};
    g.entities.filter(e => e.faction === 'zombie').forEach(z => g.removeEntityQuiet(z));
    const hq = g.getHqEntity();
    g.createBuilding('armory', hq.x - 300, hq.y - 60, true); g.createBuilding('housing', hq.x - 300, hq.y + 60, true); g.createBuilding('housing', hq.x - 370, hq.y + 60, true);
    window.__b = g.createBuilding('armycmd', hq.x - 190, hq.y - 190, true); g.resMarkDirty(); g.scrap = 2600; g.fuel = 900; g.recalcPopulation();
    g.openFormationEditor(); const d = g.feDef(); d.name = 'IRON FIST';
    d.slots = [
        { c: 0, r: -3, role: 'abrams', stance: 'engage' }, { c: -3, r: -2, role: 'bradley', stance: 'normal' }, { c: 3, r: -2, role: 'bradley', stance: 'normal' },
        { c: -1, r: -1, role: 'rifleman', stance: 'normal' }, { c: 0, r: -1, role: 'rifleman', stance: 'normal' }, { c: 1, r: -1, role: 'rifleman', stance: 'normal' },
        { c: -2, r: 0, role: 'heavy', stance: 'hold' }, { c: 2, r: 0, role: 'heavy', stance: 'hold' }, { c: -1, r: 2, role: 'hz_sniper', stance: 'hold' }, { c: 1, r: 2, role: 'hz_sniper', stance: 'hold' },
        { c: 0, r: 3, role: 'medic', stance: 'normal' }, { c: 0, r: 5, role: 'supplytruck', stance: 'hold' }
    ];
    g.feState().sel = 0; g.formLibSave(); g.refreshFormationEditor();
});
await shot('editor');
await page.evaluate(() => { const g = window.game; g.closeFormationEditor(); g.openTechTree(); });
await shot('tech');
await page.evaluate(() => { const g = window.game; g.closeTechTree(true); g.upgrades.army1 = true; const b = window.__b; g.selectedIds.clear(); g.selectedIds.add(b.id); g.updateSelectionUI(); g.panCameraToWorld(b.x + 90, b.y + 90); });
await shot('base');
await page.evaluate(() => { const g = window.game, b = window.__b; g.setZoom(2.5); g.panCameraToWorld(b.x, b.y); });
await shot('zoom');
const big = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 460; const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.fillStyle = '#4a4f55'; x.fillRect(0, 0, 900, 460);
    x.drawImage(SpriteBank.bld_armycmd, 20, 20, 384, 384); x.drawImage(SpriteBank.armycmd_dish, 430, 20, 104, 104);
    ['b_armycmd', 't_army1', 'army_cmd', 'army_restock', 'army_pause', 'army_deploy'].forEach((k, i) => { const i2 = document.createElement('canvas'); i2.width = i2.height = 18; UI_ICON_DEFS[k].draw(uiPainter(i2.getContext('2d'))); x.drawImage(i2, 430 + (i % 4) * 110, 160 + Math.floor(i / 4) * 110, 90, 90); });
    return c.toDataURL(); });
import('fs').then(fs => fs.writeFileSync(path.join(root, 'dist', 'shot_army_art.png'), Buffer.from(big.split(',')[1], 'base64')));
await page.evaluate(() => { const g = window.game, hq = g.getHqEntity(); g.setZoom(1); const d = g.formLib()[0];
    const a = g.deployArmy(d, hq.x + 60, hq.y - 210, -Math.PI / 2); for (let i = 0; i < 45 * 20; i++) g.updateSimulation(0.05);
    g.openArmyScreen(window.__b.id); });
await shot('screen');
await page.evaluate(() => { const g = window.game, hq = g.getHqEntity(); g.closeArmyScreen(); g.selectedIds.clear(); g.selectedIds.add(window.__b.id); g.updateSelectionUI(); g.setZoom(1.5); g.panCameraToWorld(hq.x - 30, hq.y - 190); });
await shot('raising');
await page.evaluate(() => { const g = window.game, a = g.armies[0]; g.infiniteResources = true; g.cheats.infinitePop = true; g.recalcPopulation(); for (let i = 0; i < 160 * 20; i++) g.updateSimulation(0.05); const m = g.armyField(a); m.slice(3, 6).forEach(u => g.removeEntityQuiet(u)); for (let i = 0; i < 20; i++) g.updateSimulation(0.05); g.selectArmy(a); g.setZoom(1.5); });
await shot('restock');
await page.evaluate(() => { const g = window.game, a = g.armies[0]; g.startArmyPlacement({ mode: 'restock', armyId: a.id }); g.mouseWorld = { x: a.x + 60, y: a.y + 60 }; g.render(); });
await shot('place');
await browser.close();
