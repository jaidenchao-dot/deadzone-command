// V11.5 screenshots: the reorganised interface.
//   node tests/shots-v11-5.mjs [width height]
//     -> dist/shot_v115_idle.png      (nothing selected: minimap + controls top left, clear battlefield)
//        dist/shot_v115_unit.png      (soldier with radio + flare: compact card bottom left, two-column actions right)
//        dist/shot_v115_details.png   (same soldier with DETAILS open)
//        dist/shot_v115_heli.png      (hovering transport with troops + A-10 flare: LAND, RAPPEL & A-10 all present)
//        dist/shot_v115_engineer.png  (engineer: long action list scrolls in two columns)
//        dist/shot_v115_group.png     (multi-selection group summary)
//        dist/shot_v115_tacmap.png    (Tactical Map with Operations Intelligence)
//        dist/shot_v115_menu.png      (short main-menu briefing)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const W = +process.argv[2] || 1400, H = +process.argv[3] || 860;
const suffix = process.argv[2] ? `_${W}x${H}` : '';
const shot = (n) => path.join(root, 'dist', `shot_v115_${n}${suffix}.png`);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('PAGE ERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.screenshot({ path: shot('menu') });
await page.evaluate(() => {
    localStorage.clear();
    const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    const hq = g.getHqEntity();
    g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && Math.hypot(e.x - hq.x, e.y - hq.y) < 900).forEach(z => g.removeEntityQuiet(z));
    const u = g.createUnit('rifleman', hq.x + 120, hq.y - 150);
    const rd = g.createSpecialItem('radio'); rd.state = 'carried'; rd.holderId = u.id;
    const fl = g.createSpecialItem('airstrike'); fl.state = 'carried'; fl.holderId = u.id; u.itemIds = [rd.id, fl.id];
    g.equipItem(u, rd.id);
    const h = g.createVehicle('chinook_transport', hq.x - 180, hq.y - 160); h.fuel = h.fuelMax;
    const s1 = g.createUnit('rifleman', h.x, h.y), s2 = g.createUnit('medic', h.x, h.y);
    const f2 = g.createSpecialItem('airstrike'); f2.state = 'carried'; f2.holderId = s1.id; s1.itemIds = [f2.id];
    [s1, s2].forEach(p => { g.removeEntityQuiet(p); h.passengers.push(p); });
    g.buildSpatialGrid(); g.updateFogOfWar();
    // reveal a little intel so the Tactical Map lists have content
    g.mercCamps.slice(0, 2).forEach(c => { c.discovered = true; });
    g.panCameraToWorld(hq.x, hq.y - 120);
    window.__s = { u: u.id, h: h.id, rd: rd.id };
    g.selectedIds.clear(); g.updateSelectionUI(); g.render(); g.updateHUDReadouts();
});
await page.screenshot({ path: shot('idle') });
await page.evaluate(() => { const g = window.game; g.selectedIds.clear(); g.selectedIds.add(window.__s.u); g.updateSelectionUI(); g.render(); g.updateHUDReadouts(); });
await page.screenshot({ path: shot('unit') });
await page.evaluate(() => { const g = window.game; g.toggleSelectionDetails(true); g._selItemId = window.__s.rd; g.updateSelectionUI(); g.render(); g.updateHUDReadouts(); });
await page.screenshot({ path: shot('details') });
await page.evaluate(() => { const g = window.game; g.toggleSelectionDetails(false); g._selItemId = null; g.selectedIds.clear(); g.selectedIds.add(window.__s.h); g.updateSelectionUI(); g.render(); g.updateHUDReadouts(); });
await page.screenshot({ path: shot('heli') });
await page.evaluate(() => { const g = window.game; const e = g.entities.find(x => x.type === 'engineer'); g.selectedIds.clear(); g.selectedIds.add(e.id); g.updateSelectionUI(); g.render(); g.updateHUDReadouts(); });
await page.screenshot({ path: shot('engineer') });
await page.evaluate(() => { const g = window.game; g.selectedIds.clear(); g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle')).forEach(e => g.selectedIds.add(e.id)); g.updateSelectionUI(); g.render(); g.updateHUDReadouts(); });
await page.screenshot({ path: shot('group') });
await page.evaluate(() => { const g = window.game; g.selectedIds.clear(); g.updateSelectionUI(); g.openTacticalMap(); g.renderTacticalMap(); });
await page.screenshot({ path: shot('tacmap') });
await browser.close();
console.log('Wrote dist/shot_v115_*.png' + (suffix ? ` (${W}x${H})` : ''));
