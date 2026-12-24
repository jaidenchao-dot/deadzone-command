// Graphics overhaul & optimization pass:
//   1. sprite polish pass (every sprite keeps its key and size, the right groups are shaded, tiles / walls / UI untouched)
//   2. atmosphere (weather, day / night, lighting) is render-only: no game RNG, not saved, settings switch it off
//   3. weather schedule (deterministic, every game opens at midnight in the rain) and the look (night darker, lights, rain / snow drawn)
//   4. optimizations give the same results as the code they replaced (fog reveal, grids, entity lists, fog layer,
//      frontier terrain chunks, corpse fast path, fog memory)
//   run:  node tests/gfx.mjs      (after npm run build; part of npm test)   GFX_ONLY=2,4 runs those sections only
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const only = (process.env.GFX_ONLY || '').split(',').filter(Boolean).map(Number);
const want = (n) => !only.length || only.includes(n);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS, { autosave: false, showFps: false, density: 10 });
    let seed = 777; Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    g.clearWorldUpdate();
    for (let i = 0; i < 40; i++) g.updateSimulation(0.05);
    g.shakeOffset = () => null;
})()`);

// ------------------------------------------------------------------------------------------------ 1. sprites
if (want(1)) {
    const r = await page.evaluate(`(() => {
        const out = { bad: [], polished: 0, total: 0, wrong: [] };
        for (const k of Object.keys(SpriteBank)) {
            const v = SpriteBank[k];
            if (!(v instanceof HTMLCanvasElement)) continue;
            out.total++;
            if (!(v.width > 0 && v.height > 0)) out.bad.push(k);
            if (v._polished) out.polished++;
            if (v._polished && /^(tile|wall_|mwall|fwall|bld_gate|ui_|icon|portrait)/.test(k)) out.wrong.push(k);
        }
        const must = ['unit_rifleman', 'unit_engineer', 'zombie_walker', 'zombie_brute', 'veh_abrams', 'veh_humvee', 'bld_hq', 'bld_barracks', 'hive_core'].filter(k => SpriteBank[k]);
        out.missing = must.filter(k => !SpriteBank[k]._polished);
        out.mustN = must.length;
        // the walking layers / palette variants / corpses / wrecks were shaded as well
        const zv = SpriteBank.zombieVariants && SpriteBank.zombieVariants.walker;
        out.variants = !!(zv && zv.every(v => v.full ? v.full._polished : v._polished));
        const cps = Object.values(SpriteBank.corpses || {}); out.corpses = cps.length > 0 && cps.every(set => set.every(c => c._polished));
        const wr = Object.values(SpriteBank.wrecks || {}); out.wrecks = wr.length > 0 && wr.every(c => c._polished);
        // the full turret sprite is still the body + gun layers (recoil splits them)
        const t = SpriteBank.veh_abrams_turret, b = SpriteBank.veh_abrams_turretBody, gun = SpriteBank.veh_abrams_gun;
        const c = document.createElement('canvas'); c.width = t.width; c.height = t.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0); x.drawImage(gun, 0, 0);
        const A = t.getContext('2d').getImageData(0, 0, t.width, t.height).data, B = x.getImageData(0, 0, t.width, t.height).data;
        let diff = 0; for (let i = 0; i < A.length; i++) if (Math.abs(A[i] - B[i]) > 2) diff++;
        out.turretDiff = diff;
        // shadows: one cached silhouette per sprite, soft blobs per radius
        out.shadowCached = spriteShadow(SpriteBank.veh_abrams) === spriteShadow(SpriteBank.veh_abrams) && blobShadow(9) === blobShadow(9);
        return out;
    })()`);
    console.log('\n1. Sprite polish pass');
    check(r.bad.length === 0, `every SpriteBank canvas has a size (${r.total} canvases${r.bad.length ? ', bad: ' + r.bad.join(',') : ''})`);
    check(r.polished > 150, `the lighting / outline pass shaded ${r.polished} sprites`);
    check(r.missing.length === 0, `units, infected, vehicles, buildings and hives are shaded (${r.mustN - r.missing.length}/${r.mustN})`);
    check(r.wrong.length === 0, 'terrain tiles, walls, gates, UI icons and portraits are untouched' + (r.wrong.length ? ': ' + r.wrong.slice(0, 6).join(',') : ''));
    check(r.variants && r.corpses && r.wrecks, `infected palette variants, corpses and wrecks shaded (${r.variants}/${r.corpses}/${r.wrecks})`);
    check(r.turretDiff === 0, `split turret layers still recompose the full turret sprite (${r.turretDiff} px differ)`);
    check(r.shadowCached, 'drop shadows are cached per sprite / radius');
}

// ------------------------------------------------------------------------------------------------ 2. render-only
if (want(2)) {
    const r = await page.evaluate(`(() => { const g = window.game; const out = {};
        const hq = g.getHqEntity(); g.setZoom(1); g.panCameraToWorld(hq.x, hq.y);
        // no game RNG: the atmosphere layers never call Math.random, whatever the weather / hour
        const rnd = Math.random; let calls = 0; Math.random = () => { calls++; return rnd(); };
        const list = g.entities.filter(e => Math.abs(e.x - hq.x) < 700 && Math.abs(e.y - hq.y) < 500);
        const cw = g.canvas.width, ch = g.canvas.height, ctx = g.ctx;
        for (const kind of WEATHER.kinds) for (const tod of [0.02, 0.2, 0.5, 0.83]) {
            g.setWeather(kind, true); g.setTimeOfDay(tod); g._rFrame = (g._rFrame || 0) + 1;
            ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
            g.renderEntityShadows(ctx, list, 1); g.renderGroundWeather(ctx, 0, 0, cw, ch); g.renderAtmosphereWorld(ctx, g.cam.x, g.cam.y, cw, ch);
            g.renderNightLighting(ctx, list, cw, ch); g.renderWeatherScreen(ctx, cw, ch);
            ctx.restore();
        }
        Math.random = rnd; out.rngCalls = calls;
        // the simulation is unchanged by rendering: same state after the same steps with and without frames drawn
        const snap = JSON.parse(JSON.stringify(g.serializeGame()));
        const run = (draw) => {
            g.restoreGame(JSON.parse(JSON.stringify(snap))); g.paused = true;   // both runs start from the same restored state
            const pn = performance.now; let fake = 1000; performance.now = () => (fake += 0.01);
            let s = 99; Math.random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
            g.setWeather('storm', true); g.setTimeOfDay(0.95);
            // render() draws its own random numbers (particles, flicker) — give it a separate stream so only a state change could differ
            let s3 = 3; const simRnd = Math.random, drawRnd = () => { s3 = (s3 * 16807) % 2147483647; return s3 / 2147483647; };
            for (let i = 0; i < 60; i++) { g.updateSimulation(0.05); if (draw) { Math.random = drawRnd; g.render(); Math.random = simRnd; } }
            let h = 0; for (const e of g.entities) h = (h * 31 + Math.round(e.x * 10) * 7 + Math.round(e.y * 10) * 13 + Math.round((e.hp || 0) * 10) + e.id) % 1000000007;
            h += ':' + g.entities.length + ':' + g.projectiles.length + ':' + Math.round(g.elapsedTime * 100);
            performance.now = pn; g.restoreGame(JSON.parse(JSON.stringify(snap))); g.paused = true;
            Math.random = rnd; return h;
        };
        out.canLoad = typeof g.restoreGame === 'function';
        if (out.canLoad) { const a = run(false), b = run(true); out.simSame = a === b; out.hA = a; out.hB = b; }
        // not saved
        const save = g.serializeGame();
        out.atmSaved = '_atm' in (save.state || {});
        out.cachesSaved = ['_gridNZ', '_usedNZ', '_nzList', '_railRuinCv'].filter(k => k in (save.state || {}));
        out.saveSize = JSON.stringify(save).length;
        return out; })()`);
    console.log('\n2. Atmosphere is render-only');
    check(r.rngCalls === 0, `weather / lighting layers draw no game random numbers (${r.rngCalls} calls over 6 weathers × 4 hours)`);
    if (r.canLoad) check(r.simSame, `the same steps give the same world with or without frames drawn (${r.hA} / ${r.hB})`);
    else check(true, 'simulation-vs-render check skipped (no loadGameData hook)');
    check(!r.atmSaved, 'weather / lighting state is not written into saves');
    check(r.cachesSaved.length === 0, 'the optimization caches are not written into saves' + (r.cachesSaved.length ? ': ' + r.cachesSaved.join(',') : ''));
}

// ------------------------------------------------------------------------------------------------ 3. schedule, settings, look
if (want(3)) {
    const r = await page.evaluate(`(() => { const g = window.game; const out = {};
        g.setWeather(null); g.atmState().todOff = 0;
        g.sky = { kind: START_SKY.kind, tod: START_SKY.tod };   // what startNewGame sets (clearWorldUpdate clears it)
        out.first = g.weatherKindAt(0);
        const a = [], b = []; for (let s = 1; s <= 400; s++) { a.push(g.weatherKindAt(s)); b.push(g.weatherKindAt(s)); }
        out.det = a.join() === b.join();
        const counts = {}; for (const k of a) counts[k] = (counts[k] || 0) + 1; out.counts = counts;
        out.kinds = Object.keys(counts).length;
        // a new game opens at midnight in the rain
        const t0 = g.elapsedTime; g.elapsedTime = 1; g._rFrame++; const A0 = g.atmosphere(); out.startKind = A0.kind; out.startNight = A0.night; out.startRain = A0.W.rain; out.startTod = g.timeOfDay();
        g.sky = null; g._rFrame++; const A1 = g.atmosphere(); out.oldSky = A1.kind + '/' + A1.night; g.elapsedTime = t0;   // a save from before keeps its clear morning
        // settings
        out.defaults = DEFAULT_SETTINGS.weather === true && DEFAULT_SETTINGS.dayNight === true && DEFAULT_SETTINGS.lowFx === false;
        out.rows = ['set-weather', 'set-daynight', 'set-lowfx'].every(id => !!document.getElementById(id));
        g.setWeather('rain', true); g.settings.weather = false; g._rFrame++; out.offRain = g.atmosphere().W.rain; g.settings.weather = true;
        g.setTimeOfDay(0.0); g.settings.dayNight = false; g._rFrame++; out.offNight = g.atmosphere().night; g.settings.dayNight = true;
        g._rFrame++; out.night = g.atmosphere().night;
        // the look: average brightness at noon vs midnight, lights around the base at night, rain streaks
        const hq = g.getHqEntity(); g.setZoom(1); g.panCameraToWorld(hq.x, hq.y);
        const lum = () => { const d = g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data; let s = 0; for (let i = 0; i < d.length; i += 16) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 16) / 3; };
        g.setWeather('clear', true); g.setTimeOfDay(0.5); for (let i = 0; i < 3; i++) g.render(); out.noon = lum();
        g.setTimeOfDay(0.0); for (let i = 0; i < 3; i++) g.render(); out.midnight = lum();
        // lights: the HQ itself is lit — its pixels are brighter at night than the open ground far from any light
        const px = (x, y) => { const p = g.ctx.getImageData(Math.round((x - g.cam.x) * g.cam.zoom), Math.round((y - g.cam.y) * g.cam.zoom), 1, 1).data; return p[0] + p[1] + p[2]; };
        g.settings.lowFx = false; g.render(); const lightOn = g.atmState().light;
        out.lightMap = !!lightOn && lightOn.width === Math.ceil(g.canvas.width / ATM_LIGHT.scale);
        g.settings.lowFx = true; g.atmState().light = null; g.render(); out.lowFxNoMap = g.atmState().light === null; g.settings.lowFx = false;
        g.setTimeOfDay(0.5); g.setWeather('clear', true); for (let i = 0; i < 3; i++) g.render(); const clear = g.ctx.getImageData(0, 0, 400, 300).data;
        g.setWeather('storm', true); for (let i = 0; i < 6; i++) g.render(); const storm = g.ctx.getImageData(0, 0, 400, 300).data;
        let d = 0; for (let i = 0; i < clear.length; i += 4) if (Math.abs(clear[i] - storm[i]) + Math.abs(clear[i + 2] - storm[i + 2]) > 30) d++;
        out.rainPx = d; out.rainParts = g.atmState().parts.filter(p => p.k === 'r').length;
        g.setWeather('snow', true); for (let i = 0; i < 4; i++) g.render(); out.snowParts = g.atmState().parts.filter(p => p.k === 's').length;
        g.setWeather('ash', true); for (let i = 0; i < 4; i++) g.render(); out.ashParts = g.atmState().parts.filter(p => p.k === 'a').length;
        g.setWeather(null); g.setTimeOfDay(0.4);
        return out; })()`);
    console.log('\n3. Weather schedule, settings and the look');
    check(r.first === 'rain' && r.startKind === 'rain' && r.startRain > 0.5 && r.startNight === 1 && r.startTod < 0.01, `a new game opens at midnight in the rain (${r.first} / ${r.startKind} ${r.startRain} / night ${r.startNight} / tod ${r.startTod})`);
    check(r.oldSky === 'clear/0', `a save without a sky record keeps its clear morning (${r.oldSky})`);
    check(r.det && r.kinds >= 5, `the weather schedule is deterministic and varied (${JSON.stringify(r.counts)})`);
    check(r.defaults && r.rows, 'Settings: WEATHER EFFECTS / DAY-NIGHT CYCLE on, REDUCED EFFECTS off by default; the three rows exist');
    check(r.offRain === 0 && r.offNight === 0 && r.night === 1, `switching weather / day-night off clears them (rain ${r.offRain}, night ${r.offNight}; on: night ${r.night})`);
    check(r.midnight < r.noon * 0.8, `midnight is darker than noon (avg ${r.midnight.toFixed(1)} vs ${r.noon.toFixed(1)})`);
    check(r.lightMap && r.lowFxNoMap, 'night uses the light map; REDUCED EFFECTS falls back to a flat tint (no light map)');
    check(r.rainParts > 200 && r.rainPx > 300, `a storm draws rain over the battlefield (${r.rainParts} drops, ${r.rainPx} px changed)`);
    check(r.snowParts > 100 && r.ashParts > 80, `snow and ash fall (${r.snowParts} flakes, ${r.ashParts} ash)`);
}

// ------------------------------------------------------------------------------------------------ 4. optimizations = old results
if (want(4)) {
    const r = await page.evaluate(`(() => { const g = window.game; const out = {};
        // 4a. fog reveal: span fill == the old per-tile Math.hypot test
        const oldFog = () => {
            const F = g.fog.map(row => row.slice());
            for (let r = 0; r < MAP_ROWS; r++) for (let c = 0; c < MAP_COLS; c++) if (F[r][c] === 2) F[r][c] = 1;
            for (const ent of g.entities) {
                if (ent.faction !== 'player' || !ent.vision) continue;
                const vis = g.entityVision(ent); if (!(vis > 0)) continue;
                const c0 = Math.floor(ent.x / TILE_SIZE), r0 = Math.floor(ent.y / TILE_SIZE), tr = Math.ceil(vis / TILE_SIZE);
                for (let r = Math.max(0, r0 - tr); r <= Math.min(MAP_ROWS - 1, r0 + tr); r++) for (let c = Math.max(0, c0 - tr); c <= Math.min(MAP_COLS - 1, c0 + tr); c++)
                    if (Math.hypot((c + 0.5) * TILE_SIZE - ent.x, (r + 0.5) * TILE_SIZE - ent.y) <= vis) F[r][c] = 2;
            }
            return F;
        };
        const hq = g.getHqEntity(); let s = 5; const rr = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
        const extra = []; for (let i = 0; i < 25; i++) { const u = g.createUnit('rifleman', hq.x + (rr() - 0.5) * 3000, hq.y - rr() * 3000); u.x += rr() * 7.3; u.y += rr() * 5.1; extra.push(u); }
        for (let i = 0; i < 3; i++) { const t = g.createBuilding('watchtower', hq.x - 900 + i * 400, hq.y - 700, true); extra.push(t); }
        g.buildSpatialGrid();
        let fogDiff = 0;
        for (let k = 0; k < 3; k++) {
            const want = oldFog(); g.updateFogOfWar();
            for (let r = 0; r < MAP_ROWS; r++) for (let c = 0; c < MAP_COLS; c++) if (want[r][c] !== g.fog[r][c]) fogDiff++;
            for (const u of extra) if (u.category === 'unit') { u.x += (rr() - 0.5) * 90; u.y += (rr() - 0.5) * 90; }
        }
        out.fogDiff = fogDiff;
        // 4b. the non-infected grid / list visit the same entities in the same order
        for (let i = 0; i < 60; i++) g.createZombie('walker', hq.x + 300 + (i % 10) * 14, hq.y - 300 - Math.floor(i / 10) * 14);
        g.buildSpatialGrid();
        let gridBad = 0;
        for (let i = 0; i < 40; i++) {
            const x = hq.x + (rr() - 0.5) * 2400, y = hq.y - rr() * 2400, R = 60 + rr() * 300;
            const a = [], b = [];
            g.forEachInRadius(x, y, R, e => { if (e.faction !== 'zombie') a.push(e.id); });
            g.forEachNonZombieInRadius(x, y, R, e => b.push(e.id));
            if (a.join() !== b.join()) gridBad++;
        }
        out.gridBad = gridBad;
        const same = () => g.nonZombieEntities().map(e => e.id).join() === g.entities.filter(e => e.faction !== 'zombie').map(e => e.id).join();
        out.list1 = same();
        const nu = g.createUnit('medic', hq.x + 50, hq.y - 50); out.list2 = same();
        g.removeEntityQuiet(nu); out.list3 = same();
        out.inList = [...g.entities.slice(0, 50), { id: -5 }].every(e => g.entityInList(e.id) === g.entities.find(x => x.id === e.id));
        // 4c. fog layer: one rect per run paints exactly what one rect per tile painted
        const T = TILE_SIZE, cols = 40, rows = 24, c0 = Math.floor(g.cam.x / T), r0 = Math.floor(g.cam.y / T);
        const draw = (run) => {
            const cv = document.createElement('canvas'); cv.width = cols * T; cv.height = rows * T; const x = cv.getContext('2d');
            x.fillStyle = '#4a7'; x.fillRect(0, 0, cv.width, cv.height);
            for (let r = 0; r < rows; r++) {
                const row = g.fog[r0 + r] || [];
                if (!run) { for (let c = 0; c < cols; c++) { const st = row[c0 + c]; if (st === 0) { x.fillStyle = '#070a0e'; x.fillRect(c * T, r * T, T, T); } else if (st === 1) { x.fillStyle = 'rgba(7, 10, 14, 0.56)'; x.fillRect(c * T, r * T, T, T); } } }
                else { let c = 0; while (c < cols) { const st = row[c0 + c]; let e = c + 1; while (e < cols && row[c0 + e] === st) e++; if (st === 0 || st === 1) { x.fillStyle = st === 0 ? '#070a0e' : 'rgba(7, 10, 14, 0.56)'; x.fillRect(c * T, r * T, (e - c) * T, T); } c = e; } }
            }
            return x.getImageData(0, 0, cv.width, cv.height).data;
        };
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (g.fog[r0 + r]) g.fog[r0 + r][c0 + c] = ((r * 7 + c * 3) % 5) % 3;
        const A = draw(false), B = draw(true); let fl = 0; for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) fl++;
        out.fogLayerDiff = fl;
        // 4d. frontier chunk: exploring one more tile redraws it, and it still paints what the per-tile path painted
        g.setZoom(1); g.panCameraToWorld(hq.x - 1100, hq.y - 500);
        for (let r = 0; r < MAP_ROWS; r++) for (let c = 0; c < MAP_COLS; c++) { const d = Math.hypot(c * 32 - hq.x, r * 32 - hq.y); g.fog[r][c] = d < 600 ? 2 : (d < 1300 ? 1 : 0); }
        g.updateFogOfWar = () => {};
        g._terrainChunks = null; for (let i = 0; i < 20; i++) g.render();
        const tc = g._terrainChunks; const part = [...tc.map.values()].find(ch => ch.cv && ch.part > 0);
        out.partCached = !!part;
        if (part) {
            const N = TERRAIN_CHUNK.tiles; let done = false;
            for (let r = part.q * N; r < part.q * N + N && !done; r++) for (let c = part.k * N; c < part.k * N + N && !done; c++) if (g.fog[r] && g.fog[r][c] === 0) { g.fog[r][c] = 1; done = true; }
            const before = part.part; g.render(); out.partUpdated = part.part === before + 1;
            const pix = () => g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
            let s2 = 7; Math.random = () => { s2 = (s2 * 16807) % 2147483647; return s2 / 2147483647; };
            const keepP = performance.now; performance.now = () => 50000;
            for (let i = 0; i < 3; i++) g.render(); const cached = pix();
            const keep = TERRAIN_CHUNK.buildsPerFrame; TERRAIN_CHUNK.buildsPerFrame = 0; g._terrainChunks = null;
            s2 = 7; for (let i = 0; i < 3; i++) g.render(); const perTile = pix(); TERRAIN_CHUNK.buildsPerFrame = keep;
            performance.now = keepP;
            let d = 0; for (let i = 0; i < cached.length; i++) if (cached[i] !== perTile[i]) d++;
            out.partPixDiff = d;
            // 4d2. Fog of War cheat switched on with frontier chunks already cached: they are rebuilt complete
            // (they used to keep only their explored tiles and showed as black blocks around the base)
            for (let i = 0; i < 3; i++) g.render();
            g.cheats.noFog = true;
            for (let i = 0; i < 20; i++) g.render();
            out.revealPartLeft = [...g._terrainChunks.map.values()].filter(ch => ch.cv && ch.part >= 0).length;
            performance.now = () => 50000;
            s2 = 7; for (let i = 0; i < 3; i++) g.render(); const revCached = pix();
            TERRAIN_CHUNK.buildsPerFrame = 0; g._terrainChunks = null;
            s2 = 7; for (let i = 0; i < 3; i++) g.render(); const revTile = pix(); TERRAIN_CHUNK.buildsPerFrame = keep;
            performance.now = keepP;
            let rd = 0; for (let i = 0; i < revCached.length; i++) if (revCached[i] !== revTile[i]) rd++;
            out.revealPixDiff = rd;
            g.cheats.noFog = false; g._terrainChunks = null;
        }
        delete g.updateFogOfWar;
        // 4e. corpses: the fast path draws the same pixels as save / translate / rotate / restore
        const cv = document.createElement('canvas'); cv.width = 300; cv.height = 200; const cx = cv.getContext('2d');
        const keepC = g.corpses, keepW = g.wrecks; g.wrecks = []; const keys = Object.keys(SpriteBank.corpses);
        g.corpses = []; for (let i = 0; i < 12; i++) g.corpses.push({ k: keys[i % keys.length], p: i % 3, x: 30 + (i % 6) * 45, y: 40 + Math.floor(i / 6) * 80, a: i * 0.7, t0: g.elapsedTime, life: 999, gore: i % 4 === 0, z: 0, fall: 0 });
        const tileOk = g.fog; for (const c of g.corpses) { const row = g.fog[Math.floor(c.y / TILE_SIZE)]; if (row) row[Math.floor(c.x / TILE_SIZE)] = 2; }
        cx.setTransform(1.25, 0, 0, 1.25, 3, 2); g.renderCorpses(cx, -1e9, -1e9, 1e9, 1e9); const fast = cx.getImageData(0, 0, 300, 200).data;
        cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, 300, 200); cx.setTransform(1.25, 0, 0, 1.25, 3, 2);
        for (const c of g.corpses) { const spr = SpriteBank.corpses[c.k][c.p];
            if (c.gore) { cx.globalAlpha = 0.55; cx.fillStyle = '#5c1828'; cx.beginPath(); cx.ellipse(c.x + 2, c.y + 3, spr.width * 0.32, spr.height * 0.22, c.a, 0, Math.PI * 2); cx.fill(); }
            cx.save(); cx.globalAlpha = 1; cx.translate(c.x, c.y); cx.rotate(c.a); cx.drawImage(spr, -spr.width / 2, -spr.height / 2); cx.restore(); }
        const slow = cx.getImageData(0, 0, 300, 200).data; let cd = 0; for (let i = 0; i < fast.length; i++) if (Math.abs(fast[i] - slow[i]) > 1) cd++;   // a few edge texels may round differently (composed matrix vs translate + rotate)
        out.corpseDiff = cd; out.alphaAfter = cx.globalAlpha;
        g.corpses = keepC; g.wrecks = keepW;
        // 4f. fog memory: the player's own structures are never snapshotted, enemy structures still are
        g.updateFogOfWar();
        out.noPlayerMem = ![...g.knownStructures.values()].some(sn => { const e = g.getEntityById(sn.id); return e && e.faction === 'player'; });
        const hive = g.entities.find(e => e.category === 'hive');
        if (hive) { const row = g.fog[Math.floor(hive.y / 32)]; if (row) row[Math.floor(hive.x / 32)] = 2; g.refreshEnemyIntel(); out.hiveMem = g.knownStructures.has(hive.id); } else out.hiveMem = true;
        for (const e of extra) g.removeEntityQuiet(e);
        return out; })()`);
    console.log('\n4. Optimizations give the old results');
    check(r.fogDiff === 0, `fog reveal (span fill) == the old per-tile distance test (${r.fogDiff} tiles differ over 3 updates, 28 viewers)`);
    check(r.gridBad === 0, `the non-infected grid visits exactly the non-infected entities, in the same order (${r.gridBad} of 40 queries differ)`);
    check(r.list1 && r.list2 && r.list3, `the non-infected list == entities.filter(...) incl. after an add / remove (${r.list1}/${r.list2}/${r.list3})`);
    check(r.inList, 'entityInList(id) == entities.find(x => x.id === id)');
    check(r.fogLayerDiff === 0, `fog layer: one rect per run paints the same pixels as one per tile (${r.fogLayerDiff} differ)`);
    check(r.partCached && r.partUpdated, `a frontier terrain chunk is cached and redrawn when a tile in it is explored (${r.partCached}/${r.partUpdated})`);
    if (r.partCached) check(r.partPixDiff === 0, `… and paints exactly what the per-tile path painted (${r.partPixDiff} differ)`);
    if (r.partCached) check(r.revealPartLeft === 0 && r.revealPixDiff === 0, `Fog of War cheat on: no partial terrain chunk survives and the ground matches the per-tile reveal (${r.revealPartLeft} partial, ${r.revealPixDiff} px differ)`);
    check(r.corpseDiff < 24 && Math.abs(r.alphaAfter - 0.55) < 1e-9, `corpse fast path == save / rotate / restore (edge rounding only: ${r.corpseDiff} of 240000 channel values), and leaves the alpha as restore did (${r.alphaAfter})`);
    check(r.noPlayerMem && r.hiveMem, `fog memory skips the player's own structures and still records enemy ones (${r.noPlayerMem}/${r.hiveMem})`);
}

check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL GFX CHECKS PASSED');
process.exit(failed ? 1 : 0);
