// Performance probe: average ms per updateSimulation() over a 3-minute simulated battle (standard map, default density — 15x since the bigger-hordes update).
//   node tests/perf.mjs [path/to/index.html]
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
const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS, { autosave: false });
    let seed = 12345; Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    const hq = g.getHqEntity();
    // a defensive position under attack: 12 riflemen, 2 humvees, an Abrams, 2 turrets and a wave
    for (let i = 0; i < 12; i++) g.createUnit('rifleman', hq.x + 200 + (i % 6) * 26, hq.y - 200 + Math.floor(i / 6) * 26);
    g.createVehicle('humvee', hq.x + 260, hq.y - 140); g.createVehicle('humvee', hq.x + 320, hq.y - 140); g.createVehicle('abrams', hq.x + 380, hq.y - 160);
    g.surgeWave = 4; g.triggerZombieSurge();
    const t0 = performance.now(); const N = 3600;
    for (let i = 0; i < N; i++) g.updateSimulation(0.05);
    const ms = (performance.now() - t0) / N;
    return { msPerStep: +ms.toFixed(3), entities: g.entities.length, zombies: g.entities.filter(e => e.category === 'zombie').length, playerAlive: g.entities.filter(e => e.faction === 'player').length };
})()`);
console.log(JSON.stringify(r));
await browser.close();
