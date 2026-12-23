// Render performance pass (no gameplay / art change): the terrain chunk cache must paint exactly the tiles the old
// per-tile path painted, the entity cull must keep the same draw list, and a zoomed-out Fog-of-War-cheat frame must
// not fall back to thousands of per-tile draws.
//   run:  node tests/render-perf.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS, { autosave: false, showFps: false });
    let seed = 4242; Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    for (let i = 0; i < 40; i++) g.updateSimulation(0.05);
    g.particles.length = 0; g.projectiles.length = 0;
    performance.now = () => 50000; g.shakeOffset = () => null;
    const hq = g.getHqEntity();
    // a fog frontier: explored around the HQ, unexplored beyond
    for (let r = 0; r < MAP_ROWS; r++) for (let c = 0; c < MAP_COLS; c++) { const d = Math.hypot(c * 32 - hq.x, r * 32 - hq.y); g.fog[r][c] = d < 600 ? 2 : (d < 1300 ? 1 : 0); }
    const out = {};
    const frame = () => { let s2 = 7; Math.random = () => { s2 = (s2 * 16807) % 2147483647; return s2 / 2147483647; }; g.render(); };
    const pixels = () => g.ctx.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
    const views = [['hq', hq.x, hq.y, false], ['frontier', hq.x - 1100, hq.y - 500, false], ['city nofog', hq.x - 400, hq.y - 3000, true], ['nj nofog', 80 * 32, 90 * 32, true]];
    out.same = {};
    for (const [k, x, y, nofog] of views) {
        g.cheats.noFog = nofog; g.setZoom(1); g.panCameraToWorld(x, y);
        const keep = TERRAIN_CHUNK.buildsPerFrame;
        TERRAIN_CHUNK.buildsPerFrame = 0; g._terrainChunks = null; for (let i = 0; i < 30; i++) frame(); const perTile = pixels();   // warm (city building art is cached 5 per frame)
        TERRAIN_CHUNK.buildsPerFrame = keep; for (let i = 0; i < 30; i++) frame(); const cached = pixels();
        out.same[k] = same(perTile, cached);
    }
    // chunks touching unexplored ground are never cached while the fog is on
    g.cheats.noFog = false; g.setZoom(0.5); g.panCameraToWorld(hq.x - 1100, hq.y - 500); g._terrainChunks = null;
    for (let i = 0; i < 30; i++) frame();
    let badCache = 0, partial = 0;
    for (const ch of g._terrainChunks.map.values()) { const ex = g.terrainChunkExplored(ch.k, ch.q); if (!ex) partial++; if (ch.cv && !ex && ch.part !== g.terrainChunkExploredCount(ch.k, ch.q)) badCache++; }   // optimization pass: frontier chunks may be cached, holding exactly their explored tiles
    out.partial = partial; out.badCache = badCache;
    // zoomed out with the Fog of War cheat: every chunk cached, no per-tile draws, cache bounded
    g.cheats.noFog = true; g.setZoom(0.5); g.panCameraToWorld(hq.x - 600, hq.y - 6000);
    for (let i = 0; i < 30; i++) frame();
    let tiles = 0; const dt = g.drawTerrainTile; g.drawTerrainTile = function (...a) { tiles++; return dt.apply(this, a); };
    frame(); g.drawTerrainTile = dt;
    out.tilesAfterWarm = tiles;
    const tc = g._terrainChunks; out.built = tc.built;
    // pan across the whole map: the canvas count stays bounded
    for (let y = 0; y < MAP_HEIGHT; y += 1500) for (let x = 0; x < MAP_WIDTH; x += 2500) { g.panCameraToWorld(x, y); for (let i = 0; i < 6; i++) frame(); }
    out.builtAfterPan = tc.built; out.chunksTotal = Math.ceil(MAP_COLS / TERRAIN_CHUNK.tiles) * Math.ceil(MAP_ROWS / TERRAIN_CHUNK.tiles);
    // a new game replaces the terrain → the cache resets
    out.notSaved = !('_terrainChunks' in (g.serializeGame().state || {})) && JSON.stringify(g.serializeGame()).length > 0;
    const old = g._terrainChunks; g.terrain = g.terrain.slice(); frame(); out.reset = g._terrainChunks !== old;
    // entity cull: the draw list holds only on-screen entities and every visible on-screen infected
    g.setZoom(0.5); g.panCameraToWorld(hq.x - 600, hq.y - 6000);
    const drawn = new Set(); const re = g.renderEntity; g.renderEntity = function (c, e) { drawn.add(e); return re.call(this, c, e); };
    frame(); g.renderEntity = re;
    const vw = g.canvas.width / g.cam.zoom, vh = g.canvas.height / g.cam.zoom, pad = 120;
    const on = (e) => e.x >= g.cam.x - pad && e.x <= g.cam.x + vw + pad && e.y >= g.cam.y - pad && e.y <= g.cam.y + vh + pad;
    const zs = g.entities.filter(e => e.category === 'zombie');
    out.zOn = zs.filter(on).length; out.zDrawn = zs.filter(e => drawn.has(e)).length; out.offDrawn = [...drawn].filter(e => !on(e)).length;
    return out;
})()`);
console.log('\nTerrain chunk cache');
for (const [k, v] of Object.entries(r.same)) check(v, `chunk cache paints exactly what the per-tile path painted (${k}, zoom 1)`);
check(r.partial > 0 && r.badCache === 0, `chunks touching unexplored ground are cached only with exactly their explored tiles (${r.partial} partial, ${r.badCache} stale)`);
check(r.tilesAfterWarm === 0 && r.built > 0, `zoomed out with the Fog of War cheat: no per-tile terrain draws once warm (${r.tilesAfterWarm} tiles, ${r.built} chunks)`);
check(r.builtAfterPan < r.chunksTotal && r.builtAfterPan <= 120, `cached chunk canvases stay bounded after panning the whole map (${r.builtAfterPan} of ${r.chunksTotal})`);
check(r.reset, 'a new terrain array resets the cache');
check(r.notSaved, 'the chunk cache is not written into saves');
console.log('\nEntity cull');
check(r.zOn > 50 && r.zDrawn === r.zOn, `every on-screen infected is drawn with the cheat on (${r.zDrawn} / ${r.zOn})`);
check(r.offDrawn === 0, `nothing off screen is drawn (${r.offDrawn})`);
check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL RENDER-PERF CHECKS PASSED');
process.exit(failed ? 1 : 0);
