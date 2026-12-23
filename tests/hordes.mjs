// Owner request (bigger hordes): 15x zombie density by default, bigger surges that grow with the density, and every
// surge split into fronts that stage on different sides of the base and attack it together.
//   run:  node tests/hordes.mjs   (after npm run build; part of npm test)   HORDE_ONLY=2,3 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.HORDE_ONLY ? new Set(process.env.HORDE_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const H = `
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const stepUntil = (fn, s) => { for (let i = 0; i < s * 20 && !fn(); i++) g.updateSimulation(0.05); return fn(); };
    const hq = g.getHqEntity();
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    // the surge budget before this update (waves.js, V15)
    const oldBudget = (w) => Math.max(4, Math.round(Math.min(380, Math.round((14 + (w - 1) * 5 + Math.floor(w * w * 0.15)) * Math.min(4, 1.5 + 0.25 * w))) * g.diffMult('wave')));
    const cost = (gs) => gs.reduce((s, x) => s + x.queue.reduce((a, t) => a + (WAVE_COST[t] || 1), 0), 0);
    const ang = (p) => Math.atan2(p.y - hq.y, p.x - hq.x);
    const gap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const surge = (w) => { const before = new Set(g.waveGroups.map(x => x.id)); g.surgeWave = w; g.rollWaveAlpha = () => false; g.triggerZombieSurge(); return g.waveGroups.filter(x => !before.has(x.id)); };
`;

async function run(n, name, body, opts = {}) {
    if (ONLY && !ONLY.has(n)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${n}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        ${opts.pre || ''}
        g0.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(opts.settings || {})});
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g0.paused = true; g0.clearWorldUpdate();
        ${H}
        g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {}; g.showEndModal = () => {};
        const o = {};
        try {
        ${body}
        } catch (e) { o['scenario ran without throwing: ' + (e && e.stack || e)] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` -> ${JSON.stringify(v)}`));
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------------------------
await run(1, 'Zombie density: 15x is the default', `
    o['DEFAULT_SETTINGS.density is 15'] = DEFAULT_SETTINGS.density === 15;
    const sel = document.getElementById('set-density');
    const opts = [...sel.options].map(x => x.value);
    o['the setting offers 15x / 10x / 5x / 1x (' + opts.join(',') + ')'] = ['15', '10', '5', '1'].every(v => opts.includes(v));
    o['15x is labelled the default'] = /15x \\(Default\\)/.test(sel.querySelector('option[value="15"]').textContent) && !/Default/.test(sel.querySelector('option[value="10"]').textContent);
    o['a new game runs at 15x (' + ZOMBIE_POP_MULT + ')'] = ZOMBIE_POP_MULT === 15 && HIVE_POP_CAP === 130 * 15;
    o['the save records 15x'] = g.serializeGame().popMult === 15;
    // stored settings
    const load = (st) => { localStorage.setItem('deadzone_settings', JSON.stringify(st)); return g.loadSettings(); };
    o['a stored 10x from before (the old default) becomes 15x'] = load({ density: 10 }).density === 15;
    o['a 10x chosen after this update stays 10x'] = load({ density: 10, densityV: 2 }).density === 10;
    o['a stored 5x / 1x is kept'] = load({ density: 5 }).density === 5 && load({ density: 1 }).density === 1;
    o['a broken value falls back to 15x'] = load({ density: 7, densityV: 2 }).density === 15;
    o['RESET TO DEFAULT keeps the marker (a later 10x choice sticks)'] = DEFAULT_SETTINGS.densityV === 2;
    localStorage.removeItem('deadzone_settings');
`);

await run(2, 'Density 10x still works and a 10x save keeps 10x', `
    o['a new game at 10x runs at 10x'] = ZOMBIE_POP_MULT === 10 && HIVE_POP_CAP === 1300;
    const save = g.serializeGame();
    o['the save records 10x'] = save.popMult === 10;
    g.settings.density = 15; g.saveSettings();
    g.restoreGame(JSON.parse(JSON.stringify(save))); g.paused = true;
    o['loading it brings back 10x'] = ZOMBIE_POP_MULT === 10 && HIVE_POP_CAP === 1300;
    o['10x surges are only the general boost bigger (x' + (g.surgeBudget(5) / oldBudget(5)).toFixed(2) + ')'] = Math.abs(g.surgeBudget(5) / oldBudget(5) - SURGE.boost) < 0.05;
`, { settings: { density: 10 } });

await run(3, 'Surges: bigger, and split into fronts on different sides of the base', `
    o['the density factor at 15x is 1.5'] = g.surgeDensityScale() === 1.5;
    for (const w of [1, 3, 6, 10]) {
        g.waveGroups = [];
        const G = surge(w);
        const c = cost(G), old = oldBudget(w);
        o['wave ' + w + ': ~' + Math.round(c) + ' infected-worth vs ' + old + ' before (x' + (c / old).toFixed(2) + ')'] = c >= old * SURGE.boost * 1.5 * 0.85 || c >= SURGE.cap * 1.5 * 0.85;
        const vias = G.filter(x => x.via);
        const want = SURGE.fronts(w);
        o['wave ' + w + ': ' + G.length + ' fronts (asked ' + want + '), ' + vias.length + ' with a staging point'] = G.length >= Math.min(2, want) && vias.length === G.length && G.length <= want;
        let spread = 0; for (const a of vias) for (const b of vias) spread = Math.max(spread, gap(ang(a.via), ang(b.via)));
        let minSep = Infinity; for (const a of vias) for (const b of vias) if (a !== b) minSep = Math.min(minSep, gap(ang(a.via), ang(b.via)));
        o['wave ' + w + ': staging points on different sides (spread ' + (spread * 57.3).toFixed(0) + '°, closest pair ' + (minSep * 57.3).toFixed(0) + '°)'] = vias.length < 2 || (minSep >= SURGE.minSep - 1e-6 && spread > 0.7);
        o['wave ' + w + ': every front holds for the others'] = vias.every(x => x.syncHold && x.sync === vias[0].sync && x.maxHold === SURGE.maxHold);
        o['wave ' + w + ': staging points are open ground the hive can reach'] = vias.every(x => { const p = g.evGroundPoint(x.via.x, x.via.y, 0); return p && !g.inNjSector(x.via.x, x.via.y); });
    }
    o['the radio says how many sides'] = radio.some(m => /CLOSING IN FROM \\d SIDES AT ONCE/.test(m));
    o['the late-game cap grew with the density (' + g.surgeBudget(30) + ')'] = g.surgeBudget(30) === Math.round(SURGE.cap * 1.5 * g.diffMult('wave'));
    o['the random-event hordes use the same budget'] = g.evWaveBudget(7) === g.surgeBudget(7);
`);

await run(4, 'The fronts stage, wait for each other, then hit the base together', `
    g.entities.filter(e => e.faction === 'player' && e.category === 'building').forEach(e => { e.maxHp = e.hp = 1e9; });
    g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle')).forEach(e => g.removeEntityQuiet(e));
    g.waveGroups = [];
    const G = surge(4);
    const vias = G.filter(x => x.via);
    o['several fronts with staging points (' + vias.length + ')'] = vias.length >= 3;
    const vp = new Map(vias.map(x => [x.id, { x: x.via.x, y: x.via.y }]));
    const first = stepUntil(() => G.some(x => x.hold), 400);
    const holder = G.find(x => x.hold);
    o['the first front to arrive holds at its staging point'] = first && Math.hypot(holder.anchorX - vp.get(holder.id).x, holder.anchorY - vp.get(holder.id).y) < 200;
    const t0 = g.elapsedTime, ax = holder.anchorX, ay = holder.anchorY;
    step(2);
    o['… without moving on alone'] = holder.hold ? Math.hypot(holder.anchorX - ax, holder.anchorY - ay) < 1 : G.every(x => x.released);
    const released = stepUntil(() => G.every(x => x.released || !g.waveGroups.includes(x)), SURGE.maxHold + 10);
    o['all fronts are released together (after ' + (g.elapsedTime - t0).toFixed(0) + ' s, max ' + SURGE.maxHold + ')'] = released && new Set(G.filter(x => x.released).map(x => x.released)).size === 1;
    // the infected near the base come from several directions
    const sectors = new Set();
    const seen = () => { for (const e of g.entities) if (e.category === 'zombie' && e.waveGroupId && G.some(x => x.id === e.waveGroupId)) { const d = Math.hypot(e.x - hq.x, e.y - hq.y); if (d < 620) sectors.add(Math.floor(((ang(e) + Math.PI) / (Math.PI * 2)) * 8) % 8); } return sectors.size; };
    stepUntil(() => seen() >= 3, 120);
    o['the infected reach the base from ' + sectors.size + ' different 45° sectors'] = sectors.size >= 3;
    stepUntil(() => G.some(x => x.phase === 'assault'), 60);
    o['fronts go over to the assault (' + G.map(x => x.phase + ':' + Math.round(Math.hypot(x.anchorX - (g.getEntityById(x.targetId) || hq).x, x.anchorY - (g.getEntityById(x.targetId) || hq).y))).join(' ') + ')'] = G.some(x => x.phase === 'assault');
`);

await run(5, 'Old rule kept where there is no open ground around the base; Large Horde still works', `
    g.evPointOnBearing = () => null;
    g.waveGroups = [];
    const G = surge(4);
    o['no staging point anywhere: groups march straight at the base (' + G.length + ')'] = G.length >= 1 && G.every(x => !x.via && !x.syncHold);
    delete g.evPointOnBearing;
    g.waveGroups = [];
    g.surgeWave = 8;
    o['Large Horde can start'] = g.startRandomEvent('large_horde', true);
    const L = g.waveGroups.filter(x => x.event === g.randomEvents.active.id);
    o['… with 3–4 fronts (' + L.length + ')'] = L.length >= 3 && L.length <= 4;
    o['… its fronts do not use the surge sync key'] = L.every(x => x.sync === undefined);
`);

await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
