// Strike Aircraft / towed mortar / rocket truck screenshots:
//   node tests/shots-arms.mjs -> dist/shot_arms.png     (2x close-up: a Humvee towing a mortar, a deployed mortar firing,
//                                                          a rocket truck, a Strike Aircraft on a gun run with tracers)
//                                dist/shot_arms_ui.png  (the whole screen: the mortar's card + command panel, its range ring)
//                                dist/shot_arms_jet.png (the Strike Aircraft selected: GUN RUN / ROCKET STRIKE + the strip preview)
//                                dist/shot_arms_jet_art.png (the A-10 art up close + in game at 3x incl. the flare A-10)
import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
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
    g.surgeTimer = 1e9; g.showEndModal = () => {}; g.updateHqAutoResupply = () => {};
    const bx = hq.x - 330, by = hq.y - 250;
    // a Humvee towing a mortar, driving east
    const hv = g.createVehicle('humvee', bx + 40, by); hv.angle = 0; hv.turretAngle = 0;
    const m1 = g.createVehicle('mortar', bx, by); g.attachMortar(hv, m1);
    g.updateTowing(0);
    // a deployed mortar, mid-recoil
    const m2 = g.createVehicle('mortar', bx + 150, by + 10); m2.angle = -0.5; m2.holdFire = true;
    // a rocket truck
    const rt = g.createVehicle('rockettruck', bx + 240, by); rt.angle = 0; rt.turretAngle = -0.4; rt.holdPosition = true;
    // a Strike Aircraft on a gun run over a row of infected
    const j = g.createVehicle('strikejet', bx + 60, by + 70); j.angle = 0; j.landed = false; j.altitude = 1;
    for (let k = 0; k < 5; k++) { const z = g.createZombie('walker', bx + 150 + k * 30, by + 72 + (k % 2) * 8, false); z.speed = 0; z.hp = z.maxHp = 1e6; z.damage = 0; }
    g.applyStrikeJetOrder(j, { kind: 'gunrun', x: bx + 200, y: by + 72, ang: 0 }); j.strike.phase = 'run';
    g.buildSpatialGrid(); g.updateFogOfWar();
    for (let i = 0; i < 6; i++) { g.elapsedTime += 0.05; g.updateTowing(0.05); }
    m2.recoilAt = g.elapsedTime - 0.08; m2.muzzleFlash = 0.1;
    j._trc = [0, 1, 2, 3].map(k => ({ x: bx + 160 + k * 22, y: by + 70 + (k % 2) * 9, t: g.elapsedTime - k * 0.02 })); j.muzzleFlash = 0.05;
    g.selectedIds = new Set([m2.id]);
    g.setZoom(2); g.panCameraToWorld(bx + 130, by + 30);
    g.render(); g.updateSelectionUI(); g.updateCommandGrid();
    window.__shotBox = { x: bx - 40, y: by - 40 };
    window.__ids = { j: j.id };
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_arms_ui.png') });
const zoomPng = await page.evaluate(() => {
    const g = window.game, z = g.cam.zoom || 1, b = window.__shotBox;
    const sx = (b.x - g.cam.x) * z, sy = (b.y - g.cam.y) * z, W = 330 * z, H = 160 * z;
    const cv = document.createElement('canvas'); cv.width = W * 1.5; cv.height = H * 1.5; const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.drawImage(g.canvas, sx, sy, W, H, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/png');
});
fs.writeFileSync(path.join(root, 'dist', 'shot_arms.png'), Buffer.from(zoomPng.split(',')[1], 'base64'));
await page.evaluate(() => {
    const g = window.game, j = g.getEntityById(window.__ids.j);
    g.selectedIds = new Set([j.id]); g.updateSelectionUI(); g.updateCommandGrid();
    g.setZoom(1); g.panCameraToWorld(j.x + 100, j.y);
    g.startStrikeJetTargeting([j], 'gunrun'); g._jetAngle = 0.3; g.mouseWorld = { x: j.x + 260, y: j.y - 40 };
    g.render();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_arms_jet.png') });
// the A-10 art: sprite / shadow / wreck / icons at large scale, then in game at 3x (several headings, banked, firing,
// the HAVOC Commander's flare A-10 mid-run) — every jet must fly NOSE FIRST (the direction of travel is +X of the sprite)
const artPng = await page.evaluate(() => {
    const g = window.game;
    g.targetingMode = null; g._jetIds = null; g.selectedIds = new Set();
    const S = 5, cv = document.createElement('canvas'); cv.width = 1400; cv.height = 1240;
    const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
    c.fillStyle = '#20251f'; c.fillRect(0, 0, cv.width, cv.height);
    c.font = '14px monospace'; c.fillStyle = '#c9d1d9';
    const spr = SpriteBank.veh_strikejet;
    c.drawImage(spr, 20, 40, spr.width * S, spr.height * S); c.fillText('veh_strikejet (nose to +X = direction of travel) ->', 20, 28);
    c.drawImage(g.strikeJetShadowSprite(), 400, 40, spr.width * 3, spr.height * 3); c.fillText('shadow', 400, 28);
    const wr = SpriteBank.wrecks.strikejet; c.drawImage(wr, 580, 40, wr.width * 3, wr.height * 3); c.fillText('wreck', 580, 28);
    ['v_strikejet', 'gun_run', 'rocket_zone'].forEach((k, i) => {
        const t = document.createElement('canvas'); t.width = t.height = 18;
        UI_ICON_DEFS[k].draw(uiPainter(t.getContext('2d')));
        c.drawImage(t, 820 + i * 110, 40, 72, 72); c.fillText(k, 820 + i * 110, 28);
    });
    // in game
    const hq = g.getHqEntity(), bx = hq.x - 330, by = hq.y + 120;
    const poses = [[0, 0], [-2.3, 0], [1.2, 0.8], [Math.PI, -0.9]];
    const jets = poses.map(([a, bank], i) => { const j = g.createVehicle('strikejet', bx + i * 95, by); j.angle = a; j.landed = false; j.altitude = 1; j.bank = bank; return j; });
    const fj = g.createVehicle('strikejet', bx + 40, by + 110); fj.angle = 0; fj.landed = false; fj.altitude = 1;
    for (let k = 0; k < 4; k++) { const z = g.createZombie('walker', bx + 160 + k * 26, by + 112 + (k % 2) * 8, false); z.speed = 0; z.hp = z.maxHp = 1e6; z.damage = 0; }
    g.applyStrikeJetOrder(fj, { kind: 'gunrun', x: bx + 220, y: by + 112, ang: 0 }); fj.strike.phase = 'run';
    fj._trc = [0, 1, 2].map(k => ({ x: bx + 170 + k * 24, y: by + 108 + (k % 2) * 9, t: g.elapsedTime - k * 0.02 })); fj.muzzleFlash = 0.05;
    g.airstrikes = [{ id: 999, x: bx + 260, y: by + 210, a: 0, t: (AIRSTRIKE.approach - 60) / AIRSTRIKE.speed, swept: 30, fired: true, done: false, hits: 3, impacts: [], tracers: [], callerId: 0 }];
    g.buildSpatialGrid(); g.updateFogOfWar();
    g.setZoom(2.4); g.panCameraToWorld(bx + 160, by + 100);
    g.render();
    const z = g.cam.zoom, W = 430 * z, H = 280 * z, sx = (bx - 60 - g.cam.x) * z, sy = (by - 40 - g.cam.y) * z;
    c.drawImage(g.canvas, sx, sy, W, H, 20, 330, 1360, 1360 * H / W);
    c.fillText('in game, 3x: headings 0 / -2.3 / 1.2 banked / pi banked; a gun run firing; the flare A-10 (below) mid-run', 20, 322);
    g.airstrikes = [];
    return cv.toDataURL('image/png');
});
fs.writeFileSync(path.join(root, 'dist', 'shot_arms_jet_art.png'), Buffer.from(artPng.split(',')[1], 'base64'));
await browser.close();
console.log('wrote dist/shot_arms.png, dist/shot_arms_ui.png, dist/shot_arms_jet.png, dist/shot_arms_jet_art.png');
