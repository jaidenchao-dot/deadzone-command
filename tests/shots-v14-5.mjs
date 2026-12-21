// V14 (New Jersey Sector) screenshots:
//   node tests/shots-v14-5.mjs -> dist/shot_v145_overview.png  (the whole island, zoomed out)
//                                 dist/shot_v145_urban.png     (the southern urban district + bridge landing)
//                                 dist/shot_v145_oil.png       (the oil fields: pumpjacks, derricks, a rich deposit + an Oil Rig)
//                                 dist/shot_v145_base.png      (the abandoned military base: hangars, wrecks, the hive)
//                                 dist/shot_v145_lab.png       (the laboratory complex, discovered)
//                                 dist/shot_v145_sam.png       (a SAM site locking a helicopter, a missile in flight, the warning, the denied-airspace line)
//                                 dist/shot_v145_rad.png       (troops in the radioactive territory: haze, ☢ markers, card)
//                                 dist/shot_v145_tacmap.png    (Tactical Map: sector outline, radiation overlay, SAM / lab markers)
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
const shot = (name) => page.screenshot({ path: path.join(root, 'dist', name) });
const view = async (name, x, y, zoom, frames = 40) => {
    await page.evaluate(([x, y, zoom, frames]) => { const g = window.game; g.setZoom(zoom); g.panCameraToWorld(x, y); for (let i = 0; i < frames; i++) { g.elapsedTime += 0.05; g.render(); } }, [x, y, zoom, frames]);
    await shot(name);
};

const P = await page.evaluate(() => {
    localStorage.clear();
    const g = window.game, T = TILE_SIZE;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();
    for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) row[c] = 2; }
    g.surgeTimer = 1e9; g.showEndModal = () => {};
    g.selectedIds = new Set(); g.updateSelectionUI(); g.updateCommandGrid();
    const NJ = g.njLayout();
    const urban = g.cityStructures.filter(b => b.nj && NJ.zoneAt(b.c, b.r) === 1);
    const u = urban[Math.floor(urban.length / 2)];
    const oil = NJ.oil[0], lab = NJ.lab, hive = NJ.hive;
    return {
        cx: (NJ.bbox.c0 + NJ.bbox.c1) / 2 * T, cy: (NJ.bbox.r0 + NJ.bbox.r1) / 2 * T,
        ux: u.c * T, uy: u.r * T, ox: oil[0] * T + 16, oy: oil[1] * T + 16,
        lx: (lab.c + lab.w / 2) * T, ly: (lab.r + lab.h / 2) * T, hx: hive.c * T, hy: hive.r * T,
        sams: NJ.sams.map(s => [s.c * T + 16, s.r * T + 16])
    };
});

await view('shot_v145_overview.png', P.cx, P.cy, 0.18);
await view('shot_v145_urban.png', P.ux, P.uy, 0.8);
// an Oil Rig on the first rich deposit (instant build inside a depot network)
await page.evaluate(([x, y]) => {
    const g = window.game;
    const d = g.createBuilding('storage', x + 200, y + 40, true); g.resMarkDirty();
    const dep = g.entities.find(e => e.rich && Math.hypot(e.x - x, e.y - y) < 80);
    const rig = g.createBuilding('collector', dep.x, dep.y, true); rig.oilRig = true; rig.depotId = dep.id;
    g.buildSpatialGrid();
}, [P.ox, P.oy]);
await view('shot_v145_oil.png', P.ox, P.oy, 0.8, 10);
await view('shot_v145_base.png', P.hx + 300, P.hy + 100, 0.6);
await page.evaluate(() => { const g = window.game; g.njCheckDiscovery && g.njCheckDiscovery(); g.njState.labFound = true; });
await view('shot_v145_lab.png', P.lx, P.ly + 60, 0.7);

// SAM: a helicopter flying toward the nearest site; step until a missile is in the air
const sam = await page.evaluate(([sx, sy]) => {
    const g = window.game;
    g.entities.filter(e => e.faction === 'zombie').forEach(z => g.removeEntityQuiet(z));
    const h = g.createVehicle('apache', sx + 700, sy + 300);
    h.fuel = h.maxFuel || 1e6; h.autoPursue = false; h.landed = false;
    g.buildSpatialGrid();
    let t = 0;
    while (t < 20 && !(g.samMissiles && g.samMissiles.length && SAM.life - g.samMissiles[0].life > 0.4)) { g.updateSimulation(0.05); t += 0.05; }
    g.selectedIds = new Set([h.id, ...g.entities.filter(e => e.samSite && Math.hypot(e.x - sx, e.y - sy) < 40).map(e => e.id)].slice(0, 1)); g.updateSelectionUI(); g.updateCommandGrid();
    return { t, missiles: (g.samMissiles || []).length, hx: h.x, hy: h.y };
}, P.sams[0]);
console.log('SAM scene', sam);
await view('shot_v145_sam.png', (sam.hx + P.sams[0][0]) / 2, (sam.hy + P.sams[0][1]) / 2, 0.75, 2);

// radiation: a squad on the urban streets
await page.evaluate(([x, y]) => {
    const g = window.game;
    (g.samMissiles || []).length = 0;
    const q = g.findOpenTileNear(Math.floor(x / 32), Math.floor(y / 32) + 6, 8);
    const us = [];
    for (let i = 0; i < 5; i++) { const u = g.createUnit('rifleman', q.c * 32 + 16 + i * 26, q.r * 32 + 16); u.autoPursue = false; us.push(u); }
    g.buildSpatialGrid();
    for (let i = 0; i < 80; i++) g.updateSimulation(0.05);
    g.selectedIds = new Set([us[1].id]); g.updateSelectionUI(); g.updateCommandGrid();
    window.__rad = [us[1].x, us[1].y];
}, [P.ux, P.uy]);
const rad = await page.evaluate(() => window.__rad);
await view('shot_v145_rad.png', rad[0], rad[1], 1.2, 2);

await page.evaluate(([cx, cy]) => { const g = window.game; g.openTacticalMap(); g.tac.cx = cx; g.tac.cy = cy; g.tac.zoom = 3; g.renderTacticalMap(); }, [P.cx, P.cy]);
await shot('shot_v145_tacmap.png');
await browser.close();
console.log('done');
