// V13 screenshots:
//   node tests/shots-v13.mjs  -> dist/shot_v13_stages.png        (one artillery blast on asphalt through its four stages, 2x)
//                                dist/shot_v13_materials.png     (the same tank shell on soil, asphalt, a brick building, water; 2x)
//                                dist/shot_v13_scale.png         (small / tank shell / artillery / bomb / cruise missile, same moment)
//                                dist/shot_v13_city.png          (a Manhattan street scene: terrain variants, kerbs, buildings)
//                                dist/shot_v13_city_zoom.png     (3x close-up of the street textures and a building)
//                                dist/shot_v13_destruction.png   (a building after shelling: rubble, broken edges, exposed floors, 2x)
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

await page.evaluate(() => {
    localStorage.clear();
    const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 2;
    g.surgeTimer = 1e9; g.selectedIds.clear(); g.updateSelectionUI();
    g.shakeOffset = () => null;   // steady frames for the stills
    Math.random = (() => { let s = 7; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
    const T = TILE_SIZE;
    // helpers kept on window for the later steps
    window.__find = (pred) => { for (let r = 20; r < g.terrain.length - 20; r++) for (let c = 20; c < g.terrain[r].length - 20; c++) if (pred(c, r)) return { x: c * T + 16, y: r * T + 16 }; return null; };
    window.__crop = (wx, wy, ww, wh, scale) => {
        const z = g.cam.zoom || 1;
        const cv = document.createElement('canvas'); cv.width = ww * scale; cv.height = wh * scale;
        const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
        c.drawImage(g.canvas, (wx - g.cam.x) * z, (wy - g.cam.y) * z, ww * z, wh * z, 0, 0, cv.width, cv.height);
        return cv;
    };
    window.__frame = (x, y, zoom) => { g.setZoom(zoom); g.panCameraToWorld(x, y); };
    window.__panel = (cells, cw, ch) => { const cv = document.createElement('canvas'); cv.width = cells.length * (cw + 6) + 6; cv.height = ch + 12; const c = cv.getContext('2d'); c.fillStyle = '#0d1117'; c.fillRect(0, 0, cv.width, cv.height); cells.forEach((p, i) => c.drawImage(p, 6 + i * (cw + 6), 6)); return cv.toDataURL('image/png'); };
});

// 1. the four stages of one artillery blast
save('shot_v13_stages.png', await page.evaluate(() => {
    const g = window.game, T = TILE_SIZE;
    const p = window.__find((c, r) => g.terrain[r][c] === 'road' && g.terrain[r][c + 3] === 'road' && g.terrain[r + 2] && g.terrain[r + 2][c] === 'road' && !g.blockedGrid[r][c]);
    window.__frame(p.x, p.y, 1.8);
    const out = [];
    for (const t of [0.04, 0.16, 0.45, 1.1, 2.4, 4.2]) {
        g.particles = []; g.decals = [];
        g.spawnExplosion(p.x, p.y, 76, 'artillery');
        for (let s = 0; s < Math.round(t / 0.02); s++) g.updateParticles(0.02);
        g.render();
        out.push(window.__crop(p.x - 110, p.y - 130, 220, 200, 1.6));
    }
    return window.__panel(out, 352, 320);
}));

// 2. the same tank shell on four surfaces
save('shot_v13_materials.png', await page.evaluate(() => {
    const g = window.game;
    const spots = [
        window.__find((c, r) => g.terrain[r][c] === 'park' && g.terrain[r][c + 2] === 'park' && g.terrain[r + 2] && g.terrain[r + 2][c] === 'park'),
        window.__find((c, r) => g.terrain[r][c] === 'road' && g.terrain[r][c + 2] === 'road' && g.terrain[r + 2] && g.terrain[r + 2][c] === 'road'),
        (() => { const b = g.cityStructures.find(b => b.kind === 'brownstone' && b.w >= 4); return { x: b.x + 48, y: b.y + 40 }; })(),
        window.__find((c, r) => g.terrain[r][c] === 'water' && g.terrain[r][c + 3] === 'water' && g.terrain[r + 3] && g.terrain[r + 3][c] === 'water')
    ];
    const out = [];
    for (const p of spots) {
        window.__frame(p.x, p.y, 1.8);
        g.particles = [];
        g.spawnExplosion(p.x, p.y, 68, 'cannon');
        for (let s = 0; s < 14; s++) g.updateParticles(0.02);
        g.render();
        out.push(window.__crop(p.x - 100, p.y - 120, 200, 180, 1.6));
    }
    return window.__panel(out, 320, 288);
}));

// 3. scale by weapon (same moment after impact)
save('shot_v13_scale.png', await page.evaluate(() => {
    const g = window.game;
    const p = window.__find((c, r) => g.terrain[r][c] === 'road' && !g.blockedGrid[r][c] && g.terrain[r][c + 4] === 'road');
    window.__frame(p.x, p.y, 1);
    const out = [];
    for (const [R, k] of [[14, 'small'], [68, 'cannon'], [76, 'artillery'], [80, 'bomb'], [155, 'missile']]) {
        g.particles = [];
        g.spawnExplosion(p.x, p.y, R, k);
        for (let s = 0; s < 12; s++) g.updateParticles(0.02);
        g.render();
        out.push(window.__crop(p.x - 200, p.y - 220, 400, 360, 0.75));
    }
    return window.__panel(out, 300, 270);
}));

// 4. city street scene
await page.evaluate(() => {
    const g = window.game;
    g.particles = [];
    const b = g.cityStructures.filter(b => b.kind === 'brownstone' || b.kind === 'office').sort((a, b) => a.r - b.r)[Math.floor(g.cityStructures.length * 0.45)] || g.cityStructures[0];
    window.__frame(b.x + b.pxW / 2, b.y + b.pxH / 2, 1.2);
    for (let i = 0; i < 6; i++) g.render();
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_v13_city.png') });
save('shot_v13_city_zoom.png', await page.evaluate(() => {
    const g = window.game, z = g.cam.zoom;
    const vw = g.canvas.width / z, vh = g.canvas.height / z;
    return window.__crop(g.cam.x + vw * 0.5 - 170, g.cam.y + vh * 0.5 - 110, 340, 220, 3).toDataURL('image/png');
}));

// 5. a shelled building
save('shot_v13_destruction.png', await page.evaluate(() => {
    const g = window.game, T = TILE_SIZE, hq = g.getHqEntity();
    const b = g.cityStructures.filter(b => b.w >= 5 && b.h >= 4 && Math.hypot(b.x - hq.x, b.y - hq.y) > 600 && b.kind !== 'skyscraper')[2];
    g.buildSpatialGrid();
    const hit = (x, y, n, dmg = 125, R = 76) => { for (let i = 0; i < n; i++) g.applyProjectileImpact({ x, y, splash: R, damage: dmg, weapon: 'artillery', faction: 'player' }); };
    hit(b.x + 10, b.y + b.pxH - 12, 5);                   // south-west corner blown out
    hit(b.x + b.pxW - 40, b.y + 30, 2, 52, 54);           // rocket damage on the north-east roof
    hit(b.x + b.pxW / 2, b.y + b.pxH / 2, 1, 135, 68);     // one tank shell in the middle
    for (let i = 0; i < 60; i++) g.updateSimulation(0.05);
    g.particles = [];
    window.__frame(b.x + b.pxW / 2, b.y + b.pxH / 2, 1.8);
    for (let i = 0; i < 4; i++) g.render();
    return window.__crop(b.x - 60, b.y - 50, b.pxW + 120, b.pxH + 100, 2).toDataURL('image/png');
}));

await browser.close();
console.log('V13 screenshots written to dist/shot_v13_*.png');
