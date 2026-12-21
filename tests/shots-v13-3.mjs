// V13 HAVOC screenshots:
//   node tests/shots-v13-3.mjs -> dist/shot_v133_roster.png   (the seven HAVOC roles + an ordinary rifleman, 4x, plus the
//                                                              equipment box, the corpses and the HAVOC icons)
//                                 dist/shot_v133_battle.png   (a battalion fighting a horde at 2x: flame stream, minigun,
//                                                              Bulwark discharge, shield bars, Obliteration preview)
//                                 dist/shot_v133_ui.png       (Heavy Gunner selected: compact card + HAVOC action buttons)
//                                 dist/shot_v133_bhq.png      (Battalion HQ selected: the HAVOC BN button)
//                                 dist/shot_v133_core.png     (a HAVOC Core on the ground with its glow, beside a box and a radio, 4x)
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

// ---- roster sheet (sprites straight from the SpriteBank)
const roster = await page.evaluate(() => {
    const roles = Object.keys(HAVOC_ROLES);
    const S = 4, cell = 40 * S;
    const cv = document.createElement('canvas'); cv.width = cell * (roles.length + 1); cv.height = cell * 2 + 60;
    const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.fillStyle = '#2a2f26'; c.fillRect(0, 0, cv.width, cv.height);
    c.font = '12px monospace'; c.fillStyle = '#c9d1d9';
    const draw = (img, x, y) => { if (img) c.drawImage(img, x + (cell - img.width * S) / 2, y + (cell - img.height * S) / 2, img.width * S, img.height * S); };
    ['rifleman'].concat(roles).forEach((r, i) => {
        const key = r === 'rifleman' ? 'unit_rifleman' : 'unit_havoc_' + r;
        draw(SpriteBank[key], i * cell, 0);
        const cp = SpriteBank.corpses[key]; draw(cp && cp[0], i * cell, cell);
        c.fillText(r.toUpperCase(), i * cell + 6, cell * 2 + 16);
    });
    // box + icons
    let x = 6;
    draw(SpriteBank.item_havoc_box, 0, cell * 2 - 10);
    ['havoc_battalion', 't_havoc', 'havoc_stim', 'havoc_remove', 'havoc_oblit', 'havoc_box', 'havoc_equip'].forEach((k, i) => {
        const ic = document.createElement('canvas'); ic.width = ic.height = 16;
        UI_ICON_DEFS[k].draw(uiPainter(ic.getContext('2d')));
        c.drawImage(ic, cell + i * 56, cell * 2 + 24, 32, 32);
    });
    void x;
    return cv.toDataURL();
});
save('shot_v133_roster.png', roster);

// ---- battle scene
const battle = await page.evaluate(() => {
    localStorage.clear();
    const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    g.entities.filter(e => e.category === 'zombie').forEach(z => g.removeEntityQuiet(z));
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 2;
    g.surgeTimer = 1e9; g.selectedIds.clear(); g.updateSelectionUI();
    g.shakeOffset = () => null;
    g.infiniteResources = true; g.applyInfiniteResources();
    const hq = g.getHqEntity(), T = TILE_SIZE;
    const arm = g.createBuilding('armory', Math.floor((hq.x - 260) / T) * T + 16, Math.floor((hq.y - 260) / T) * T + 16, true);
    const bhq = g.createBuilding('battalionhq', Math.floor((hq.x + 200) / T) * T + 16, Math.floor((hq.y - 260) / T) * T + 16, true);
    g.createBuilding('artillery', hq.x - 300, hq.y + 40, true);
    g.buildSpatialGrid(); g.updateFogOfWar();
    g.buyTech('havoc');
    g.setCheat('instantProduction', true); g.setCheat('infinitePop', true);
    g.returnHavocCore(); g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion');
    const ms = g.havocMarines();
    const x = hq.x + 60, y = hq.y + 200;
    ms.forEach((m, i) => { m.x = x + (i % 5) * 30; m.y = y + Math.floor(i / 5) * 34; m.angle = 0; m.state = 'idle'; });
    for (let k = 0; k < 16; k++) { const z = g.createZombie(['walker', 'runner', 'brute'][k % 3], x + 190 + (k % 4) * 18, y - 20 + Math.floor(k / 4) * 22, false); z.speed = 0; z.hp = z.maxHp = 1e6; }
    const zb = g.createZombie('walker', x + 70, y + 2, false); zb.speed = 0; zb.hp = zb.maxHp = 1e6;   // inside the Bulwark's arc
    g.buildSpatialGrid(); g.updateFogOfWar();
    ms.filter(m => m.havoc === 'bulwark').forEach(b => { b.x = x + 30; b.y = y; });
    ms.slice(0, 4).forEach(m => g.damageEntity(m, 120 + Math.random() * 100, 'zombie'));
    g.setZoom(2); g.panCameraToWorld(x + 110, y + 30);
    for (let i = 0; i < 30; i++) g.updateSimulation(0.05);
    // Obliteration preview from the Demolitionist
    const demo = ms.find(m => m.havoc === 'demo');
    g.startObliteration(demo); g._oblitAngle = 0.5;
    g.mouseWorld = { x: x + 220, y: y + 10 };
    g.render();
    return g.canvas.toDataURL();
});
save('shot_v133_battle.png', battle);

// ---- a HAVOC Core on the street (glow + sprite), 4x crop, next to the equipment box and a radio for comparison
const coreShot = await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    g.targetingMode = null; g._oblitUnitId = null;
    const x = hq.x - 160, y = hq.y + 60;
    const core = g.createSpecialItem('havoc_core'); g.spawnItemOnGround(core, x, y, true);
    const radio = g.createSpecialItem('radio'); g.spawnItemOnGround(radio, x + 44, y, true);
    const box = g.createSpecialItem('havoc_box'); box.pkg = { role: 'assault' }; g.spawnItemOnGround(box, x - 44, y, true);
    g.setZoom(1); g.panCameraToWorld(x, y); g.render();
    const z = g.cam.zoom || 1, S = 4, ww = 140, wh = 70;
    const cv = document.createElement('canvas'); cv.width = ww * S; cv.height = wh * S;
    const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.drawImage(g.canvas, (x - ww / 2 - g.cam.x) * z, (y - wh / 2 - g.cam.y) * z, ww * z, wh * z, 0, 0, cv.width, cv.height);
    return cv.toDataURL();
});
save('shot_v133_core.png', coreShot);

// ---- UI: Heavy Gunner selected
await page.evaluate(() => {
    const g = window.game;
    g.targetingMode = null; g._oblitUnitId = null;
    g.setZoom(1);
    const m = g.havocMarines().find(u => u.havoc === 'gunner');
    g.selectedIds = new Set([m.id]); g.updateSelectionUI(); g.updateCommandGrid(); g.render();
});
await page.waitForTimeout(250);
await page.screenshot({ path: path.join(root, 'dist', 'shot_v133_ui.png') });

// ---- UI: Battalion HQ selected
await page.evaluate(() => {
    const g = window.game;
    const b = g.entities.find(e => e.type === 'battalionhq');
    g.selectedIds = new Set([b.id]); g.updateSelectionUI(); g.updateCommandGrid(); g.render();
});
await page.waitForTimeout(250);
await page.screenshot({ path: path.join(root, 'dist', 'shot_v133_bhq.png') });
await browser.close();
console.log('wrote dist/shot_v133_roster.png, shot_v133_battle.png, shot_v133_ui.png, shot_v133_bhq.png, shot_v133_core.png');
