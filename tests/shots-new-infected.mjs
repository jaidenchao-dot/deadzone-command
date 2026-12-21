// New infected screenshots: a Climber on a wall, on the way up and on a roof; a Burrower's tremor, exit and holes; an Alpha at
// the head of its horde; a minefield. All at 3x (the horde at 1.5x).
//   node tests/shots-new-infected.mjs [path/to/index.html]   -> dist/shot_inf_climber.png, _tremor.png, _surface.png, _alpha.png, _mines.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
const shot = async (name, code) => { await page.evaluate(`(() => { const g = window.game; ${code}; g.render(); })()`); await page.waitForTimeout(120); await page.screenshot({ path: path.join(root, 'dist', name) }); };
await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS, { autosave: false, morale: false });
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();
    g.entities.filter(e => e.faction === 'zombie' || e.category === 'hive' || (e.faction === 'player' && e.type !== 'hq')).forEach(e => g.removeEntityQuiet(e));
    g.updateHive = () => {}; g.showEndModal = () => {}; g.surgeTimer = 1e9; g.cheats.noFog = true; g.selectedIds.clear(); g.updateSelectionUI();
    const hq = g.getHqEntity(); hq.hp = hq.maxHp = 1e6;
    const S = window.S = { hq, hc: Math.floor(hq.x / 32), hr: Math.floor(hq.y / 32) };
    S.x = (c) => c * 32 + 16; S.y = (r) => r * 32 + 16;
    S.walls = []; for (let c = -6; c <= 6; c++) for (let r = -6; r <= 6; r++) if (Math.abs(c) === 6 || Math.abs(r) === 6) S.walls.push(g.createBuilding(r === -6 && Math.abs(c) < 1 ? 'gate' : 'wall', S.x(S.hc + c), S.y(S.hr + r), true));
    S.step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    g.buildSpatialGrid(); g.buildNavGrid(true); })()`);
await shot('shot_inf_climber.png', `
    for (let i = 0; i < 6; i++) { const z = g.createZombie('climber', S.x(S.hc - 5 + i * 2), S.y(S.hr - 7) - i * 26, true); z.hp = 1e6; }
    g.buildSpatialGrid(); S.step(2.4); g.cam.zoom = 3; g.panCameraToWorld(S.hq.x, S.y(S.hr - 5))`);
await shot('shot_inf_tremor.png', `
    g.entities.filter(e => e.faction === 'zombie').forEach(e => g.removeEntityQuiet(e));
    S.b = g.createZombie('burrower', S.x(S.hc + 1), S.y(S.hr - 8), true); S.b.hp = 1e6; g.buildSpatialGrid();
    let n = 0; while (!(g.burrows[0] && g.burrows[0].warn >= 1.5) && n++ < 600) { if (g.burrows[0]) g.panCameraToWorld(g.burrows[0].ex, g.burrows[0].ey); g.updateSimulation(0.05); }
    g.panCameraToWorld(g.burrows[0].ex, g.burrows[0].ey - 60)`);
await shot('shot_inf_surface.png', `let n = 0; while (!g.entities.includes(S.b) && n++ < 200) g.updateSimulation(0.05); S.step(0.4)`);
await shot('shot_inf_alpha.png', `
    g.entities.filter(e => e.faction === 'zombie').forEach(e => g.removeEntityQuiet(e)); g.surgeWave = 6;
    const o = g.findOpenTileNear(S.hc, S.hr - 16, 8);
    const a = g.createZombie('alpha', S.x(o.c), S.y(o.r), false); for (let i = 0; i < 26; i++) { const p = g.findOpenTileNear(o.c + i % 6 - 3, o.r + Math.floor(i / 6) - 2, 5); g.createZombie(['walker', 'runner', 'brute', 'climber', 'burrower'][i % 5], S.x(p.c), S.y(p.r), false); }
    a._hitAt = g.elapsedTime; g.buildSpatialGrid(); S.step(5); g.cam.zoom = 1.5; g.panCameraToWorld(a.x, a.y)`);
await shot('shot_inf_mines.png', `
    g.entities.filter(e => e.faction === 'zombie').forEach(e => g.removeEntityQuiet(e));
    const x = S.hq.x, y = S.y(S.hr - 9); for (const p of g.bomberAttackPoints({ id: 1 }, BOMB_PAYLOADS.mines, x, y, 0, 20)) g.plantMine(p.x, p.y);
    S.step(2.5); g.cam.zoom = 3; g.panCameraToWorld(x, y)`);
console.log('wrote dist/shot_inf_*.png');
await browser.close();
