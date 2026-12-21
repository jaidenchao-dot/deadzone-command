// V11.6 screenshots: pixel-art action buttons & icons, Control Panel dropdown, New-York-only map tab.
//   node tests/shots-v11-6.mjs [width height]
//     -> dist/shot_v116_icons.png       (every UI icon at 1x and 3x with its key and category colour — the icon sheet)
//        dist/shot_v116_unit.png        (soldier: action panel, item buttons, left controls, top bar)
//        dist/shot_v116_engineer.png    (engineer build menu)
//        dist/shot_v116_heli.png        (landed helicopter with troops: TAKE OFF, UNLOAD…)
//        dist/shot_v116_states.png      (button states: hover, pressed-looking active, disabled, cooldown)
//        dist/shot_v116_cpanel.png      (Control Panel dropdown open)
//        dist/shot_v116_buildings.png   (HQ, motor pool, airbase, artillery commands)
//        dist/shot_v116_maptab.png      (main menu CITY MAP tab — New York only)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const W = +process.argv[2] || 1400, H = +process.argv[3] || 860;
const suffix = process.argv[2] ? `_${W}x${H}` : '';
const shot = (n) => path.join(root, 'dist', `shot_v116_${n}${suffix}.png`);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('PAGE ERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(() => { localStorage.clear(); window.game.settings = Object.assign({}, DEFAULT_SETTINGS); window.game.buildMapCards(); window.game.showHomeTab('map'); });
await page.screenshot({ path: shot('maptab') });

// icon sheet
await page.evaluate(() => {
    const keys = Object.keys(UI_ICON_DEFS);
    const sheet = document.createElement('div');
    sheet.id = 'icon-sheet';
    sheet.style.cssText = 'position:fixed;inset:0;z-index:999;background:#11150f;display:grid;grid-template-columns:repeat(11,minmax(0,1fr));gap:4px;padding:8px;overflow:hidden;font:12px VT323,monospace;color:#cfd6c9';
    for (const k of keys) {
        const d = document.createElement('div');
        d.style.cssText = `display:flex;align-items:center;gap:4px;border-left:3px solid ${UI_ICON_CATS[UI_ICON_DEFS[k].cat]};padding:2px;background:#1a1f18`;
        d.innerHTML = `<img src="${uiIconURL(k)}" style="width:45px;height:45px;image-rendering:pixelated"><img src="${uiIconURL(k)}" style="width:18px;height:18px;image-rendering:pixelated"><span>${k}</span>`;
        sheet.appendChild(d);
    }
    document.body.appendChild(sheet);
});
await page.screenshot({ path: shot('icons') });
await page.evaluate(() => document.getElementById('icon-sheet').remove());

await page.evaluate(() => {
    const g = window.game;
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    const hq = g.getHqEntity();
    g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && Math.hypot(e.x - hq.x, e.y - hq.y) < 900).forEach(z => g.removeEntityQuiet(z));
    g.cheats.infiniteResources = true;
    const u = g.createUnit('rifleman', hq.x + 120, hq.y - 150);
    const rd = g.createSpecialItem('radio'); rd.state = 'carried'; rd.holderId = u.id;
    const fl = g.createSpecialItem('airstrike'); fl.state = 'carried'; fl.holderId = u.id; u.itemIds = [rd.id, fl.id];
    g.equipItem(u, rd.id);
    const h = g.createVehicle('blackhawk', hq.x - 180, hq.y - 160); h.fuel = h.fuelMax; h.landed = true; h.isAir = false; h.altitude = 0;
    const s1 = g.createUnit('rifleman', h.x, h.y); g.removeEntityQuiet(s1); h.passengers.push(s1);
    const mp = g.createBuilding('motorpool', hq.x + 260, hq.y + 120, true);
    const ab = g.createBuilding('airbase', hq.x - 300, hq.y + 140, true);
    const ar = g.createBuilding('artillery', hq.x + 300, hq.y - 260, true);
    g.buildSpatialGrid(); g.updateFogOfWar();
    g.panCameraToWorld(hq.x, hq.y - 120);
    window.__s = { u: u.id, h: h.id, rd: rd.id, fl: fl.id, mp: mp.id, ab: ab.id, ar: ar.id, hq: hq.id };
});
const sel = async (ids, extra) => page.evaluate(([ids, extra]) => {
    const g = window.game; g.selectedIds.clear(); ids.forEach(k => g.selectedIds.add(window.__s[k] || k));
    if (extra === 'item') g._selItemId = window.__s.rd; else g._selItemId = null;
    g.updateSelectionUI(); g.render(); g.updateHUDReadouts();
}, [ids, extra]);
await sel(['u'], 'item');
await page.screenshot({ path: shot('unit') });
await page.evaluate(() => { const g = window.game; const e = g.entities.find(x => x.type === 'engineer'); g.selectedIds.clear(); g.selectedIds.add(e.id); g.buildPlacementType = 'wall'; g.updateSelectionUI(); g.render(); g.updateHUDReadouts(); });
await page.screenshot({ path: shot('engineer') });
await page.evaluate(() => { window.game.buildPlacementType = null; });
await sel(['h']);
await page.screenshot({ path: shot('heli') });
// states: flare on cooldown, medic out of charges, hovered button
await page.evaluate(() => {
    const g = window.game; const rec = g.getItem(window.__s.fl); rec.readyAt = g.elapsedTime + 35;
    g.cheats.infiniteResources = false; g.scrap = 0; g.fuel = 0;
    g.selectedIds.clear(); g.selectedIds.add(window.__s.u); g.targetingMode = 'strict'; g.updateSelectionUI(); g.render(); g.updateHUDReadouts();
});
await page.hover('#command-grid .cmd-btn:nth-child(2)');
await page.screenshot({ path: shot('states') });
await page.evaluate(() => { const g = window.game; g.targetingMode = null; g.cheats.infiniteResources = true; g.selectedIds.clear(); g.updateSelectionUI(); });
await page.click('#btn-control-panel');
await page.hover('#cp-menu .cp-item[data-entry="techtree"]');
await page.screenshot({ path: shot('cpanel') });
await page.mouse.click(W / 2, H / 2);
await page.evaluate(() => {
    const g = window.game;
    const shots = [['hq'], ['mp'], ['ab'], ['ar']];
    const panel = document.getElementById('action-panel');
    const strip = document.createElement('div');
    strip.id = 'strip'; strip.style.cssText = 'position:fixed;inset:0;z-index:999;background:#0b0e0a;display:flex;gap:8px;padding:8px;align-items:flex-start';
    for (const s of shots) {
        g.selectedIds.clear(); g.selectedIds.add(window.__s[s[0]]); g.updateSelectionUI();
        const c = panel.cloneNode(true); c.style.position = 'static'; c.style.maxHeight = 'none'; c.querySelector('#command-grid').style.overflow = 'visible';
        strip.appendChild(c);
    }
    document.body.appendChild(strip);
});
await page.screenshot({ path: shot('buildings') });
await browser.close();
console.log('Wrote dist/shot_v116_*.png');
