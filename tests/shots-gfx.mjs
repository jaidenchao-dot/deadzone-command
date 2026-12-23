// Graphics & atmosphere pass: staged in-game screenshots (base at 1x / 2x, a horde in the city, weather states, night).
//   node tests/shots-gfx.mjs [outPrefix] [width height]      (after npm run build) → dist/shot_gfx_*.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prefix = process.argv[2] || path.join(root, 'dist', 'shot_gfx_');
const W = +(process.argv[3] || 1400), H = +(process.argv[4] || 860);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('PAGEERROR', String(e)));
await page.goto(pathToFileURL(path.join(root, 'dist', 'index.html')).href, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS, { autosave: false, showFps: false });
    let seed = 777; Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="easy"]').click(); g.paused = true;
    g.endDialogue && g.endDialogue(); g.endTutorial && g.endTutorial(false);
    g.selectedIds.clear(); g.cheats.noFog = true;
    const hq = g.getHqEntity(); window.__hq = hq;
    for (let i = 0; i < 6; i++) g.createUnit(['rifleman','heavy','sniper','medic','engineer','shotgunner'][i], hq.x + 120 + i * 26, hq.y - 330);
    g.createVehicle('abrams', hq.x + 60, hq.y - 260); g.createVehicle('bradley', hq.x - 60, hq.y - 260);
    for (let i = 0; i < 40; i++) { const t = ['walker','walker','runner','brute','spitter','walker','bloater','climber'][i % 8]; g.createZombie(t, hq.x - 200 + (i % 10) * 34, hq.y - 520 - Math.floor(i / 10) * 30, false); }
    g.buildSpatialGrid();
    for (let i = 0; i < 30; i++) g.updateSimulation(0.05);
    if (g.setWeather) g.setWeather('clear', true);
    if (g.setTimeOfDay) g.setTimeOfDay(0.42);
})()`);
async function shot(name, code) {
    await page.evaluate(`(() => { const g = window.game; const hq = window.__hq; ${code}; for (let i = 0; i < 40; i++) { if (g.tickAtmosphere) g.tickAtmosphere(1 / 30); g.render(); } })()`);
    await page.screenshot({ path: prefix + name + '.png' });
    console.log('saved', prefix + name + '.png');
}
const only = process.env.GFX_ONLY ? process.env.GFX_ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
if (want('base')) await shot('base', `g.setZoom(1); g.panCameraToWorld(hq.x, hq.y - 260)`);
if (want('zoom')) await shot('zoom', `g.setZoom(2); g.panCameraToWorld(hq.x + 20, hq.y - 380)`);
if (want('city')) await shot('city', `g.setZoom(1); g.panCameraToWorld(hq.x - 300, hq.y - 1500)`);
if (want('far')) await shot('far', `g.setZoom(0.5); g.panCameraToWorld(hq.x, hq.y - 700)`);
if (want('rain')) await shot('rain', `g.setWeather && g.setWeather('storm', true); g.setZoom(1); g.panCameraToWorld(hq.x, hq.y - 300)`);
if (want('snow')) await shot('snow', `g.setWeather && g.setWeather('snow', true); g.setZoom(1); g.panCameraToWorld(hq.x, hq.y - 300)`);
if (want('ash')) await shot('ash', `g.setWeather && g.setWeather('ash', true); g.setZoom(1); g.panCameraToWorld(hq.x - 300, hq.y - 1500)`);
if (want('night')) await shot('night', `g.setWeather && g.setWeather('clear', true); g.setTimeOfDay && g.setTimeOfDay(0.0); g.setZoom(1); g.panCameraToWorld(hq.x, hq.y - 300)`);
if (want('dusk')) await shot('dusk', `g.setTimeOfDay && g.setTimeOfDay(0.78); g.setZoom(1); g.panCameraToWorld(hq.x, hq.y - 300)`);
await browser.close();
