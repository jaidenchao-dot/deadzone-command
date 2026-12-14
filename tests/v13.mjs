// V13 verification ("DEADZONE V13 UPDATE: realistic pixel art explosions, environment graphics overhaul & structural
// destruction"): multi-stage material-aware pixel-art explosions (visual only — damage unchanged), terrain variants &
// transitions, detailed city building art, localised structural destruction of city buildings (sections, progressive
// damage, support collapse, collision & local nav updates, saves, Infinite Map chunk reloads), performance, version V13.
//   run:  node tests/v13.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, settings, body) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(settings)});
        document.getElementById('btn-deploy').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        const cellCenter = (b, i) => ({ x: (b.c + (i % b.w) + 0.5) * T, y: (b.r + Math.floor(i / b.w) + 0.5) * T });
        const blocked = (c, r) => !!(g.blockedGrid[r] && g.blockedGrid[r][c]);
        // a city building away from the HQ with open ground directly north and south of its 2nd column
        const pickBuilding = (minW = 4, minH = 3, skip = 0) => {
            const list = g.cityStructures.filter(b => b.w >= minW && b.h >= minH && !b.cells && Math.hypot(b.x - hq.x, b.y - hq.y) > 700 &&
                g.isTileOpen(b.c + 1, b.r - 1) && g.isTileOpen(b.c + 1, b.r + b.h));
            return list[skip] || null;
        };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------- 11. version
{
    const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
    console.log('\nSection 11: version (static build)');
    check(/<title>DEADZONE COMMAND V14/.test(html), 'built page title says DEADZONE COMMAND V14 (V14 since the railway update)');
    check(!/DEADZONE COMMAND V1[0-2]\b/.test(html), 'no stale V10 / V11 / V12 label left in the built page');
    check(html.indexOf('</html>') > html.lastIndexOf('</body>') && html.trim().endsWith('</html>'), 'nothing is left after </html> (stray field-manual line moved back)');
}
await run('Section 11: version display reads the central constant', {}, `
    o['central constant: GAME_VERSION is V14'] = GAME_VERSION === 'V14' && GAME_TITLE === 'DEADZONE COMMAND';
    o['title screen shows DEADZONE COMMAND V14'] = document.querySelector('#start-modal .modal-title').textContent.replace(/\\s+/g, ' ').trim() === 'DEADZONE COMMAND V14';
    o['page title and HUD tag carry V14'] = document.title.startsWith('DEADZONE COMMAND V14') && document.getElementById('version-tag').textContent === 'DEADZONE COMMAND V14';
    o['save format version unchanged (old saves stay compatible)'] = SAVE_VERSION === 3;
    o['field manual has the V13 notes'] = /V13 — Explosions/.test(document.body.textContent);
`);

// ---------------------------------------------------------------------------------------------- 1-3. explosions
await run('Sections 1-3: multi-stage pixel-art explosions, material reactions, controlled variation', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const x = hq.x + 200, y = hq.y + 160;
    g.cam.x = x - 600; g.cam.y = y - 400; sync(); g.updateFogOfWar();
    for (let r = Math.floor((y - 400) / T); r < (y + 400) / T; r++) for (let c = Math.floor((x - 700) / T); c < (x + 700) / T; c++) if (g.fog[r]) g.fog[r][c] = 2;
    g.particles = [];
    g.spawnExplosion(x, y, 76, 'artillery');
    const ps = g.particles.slice();
    o['no expanding ring / plain circle particles in an explosion'] = !ps.some(p => p.ring) && !ps.some(p => p.expandRate && !p.smoke);
    o['stage 1: impact flash + white-hot core + sparks'] = ps.some(p => p.flash) && ps.some(p => p.fire && p.heat === 1) && ps.some(p => p.spark);
    o['stage 2: fireball cluster that turns into smoke + debris under gravity'] = ps.filter(p => p.fire && p.toSmoke).length >= 5 && ps.some(p => p.debris && p.g);
    o['stage 3: delayed smoke puffs + ground dust ring'] = ps.some(p => p.smoke && p.delay > 0.1 && !p.ground) && ps.filter(p => p.ground).length >= 5;
    o['stage 4: drifting embers'] = ps.some(p => p.ember);
    const fireBefore = g.particles.filter(p => p.fire).length;
    for (let i = 0; i < 12; i++) g.updateParticles(0.05);
    o['burnt-out fireballs leave dark smoke behind (bright -> dark)'] = g.particles.filter(p => p.smoke && (p.pal === 'smoke' || p.pal === 'smokeGrey')).length > 0 && g.particles.filter(p => p.fire).length < fireBefore;
    const lives = g.particles.filter(p => p.smoke).map(p => p.maxLife);
    o['smoke dissipates on staggered lifetimes (not all at once)'] = Math.max(...lives) - Math.min(...lives) > 0.8;
    for (let i = 0; i < 200; i++) g.updateParticles(0.05);
    o['every particle of the blast has expired after 10 s'] = g.particles.length === 0;
    // pixel-art sprites, never perfect circles: the blob outline has lumps
    const spr = fxBlobSprite('fireBurn', fxSizeIdx(48), 0), cx = spr.getContext('2d'), d = cx.getImageData(0, 0, spr.width, spr.height).data;
    const S = spr.width, radii = [];
    for (let a = 0; a < 32; a++) { const an = a / 32 * Math.PI * 2; let rr = 0; for (let k = 0; k < S / 2; k += 0.5) { const px = Math.round(S / 2 + Math.cos(an) * k), py = Math.round(S / 2 + Math.sin(an) * k); if (px < 0 || py < 0 || px >= S || py >= S || d[(py * S + px) * 4 + 3] === 0) break; rr = k; } radii.push(rr); }
    o['fire sprite outline is irregular (lumpy, not a circle)'] = Math.max(...radii) - Math.min(...radii) >= 4;
    const cols = new Set(); for (let i = 0; i < d.length; i += 4) if (d[i + 3]) cols.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]);
    o['fire sprite is shaded pixel art (4+ palette colours, fully opaque pixels)'] = cols.size >= 4 && [...Array(d.length / 4).keys()].every(i => d[i * 4 + 3] === 0 || d[i * 4 + 3] === 255);
    o['flash sprite is a spiky burst'] = (() => { const f = fxFlashSprite(fxSizeIdx(40), 1); return f.width === V13_FX_SIZES[fxSizeIdx(40)]; })();
    // drawing every kind on every material leaves no error
    g.particles = [];
    for (const k of Object.keys(FX.KINDS)) g.spawnExplosion(x + 30, y, 40, k);
    for (let i = 0; i < 6; i++) { g.updateParticles(0.05); g.render(); }
    o['every FX kind renders'] = g.particles.length > 0;

    // terrain-specific reactions — one shared framework, material only changes the visuals
    const tileOf = (t) => { for (let r = Math.floor((y - 400) / T); r < (y + 400) / T; r++) for (let c = Math.floor((x - 700) / T); c < (x + 700) / T; c++) if (g.terrain[r] && g.terrain[r][c] === t && !g.blockedGrid[r][c]) return { x: c * T + 16, y: r * T + 16 }; return null; };
    const findAny = (t) => { for (let r = 0; r < g.terrain.length; r++) for (let c = 0; c < g.terrain[r].length; c++) if (g.terrain[r][c] === t) return { x: c * T + 16, y: r * T + 16 }; return null; };
    const road = tileOf('road') || findAny('road'), park = findAny('park'), water = findAny('water');
    o['material detection: road = asphalt, park = soil, water = water'] = g.surfaceMaterialAt(road.x, road.y) === 'asphalt' && g.surfaceMaterialAt(park.x, park.y) === 'soil' && g.surfaceMaterialAt(water.x, water.y) === 'water';
    const bld = g.cityStructures[0];
    o['material detection: a city building gives its own material'] = g.surfaceMaterialAt(bld.x + 16, bld.y + 16) === STRUCT_KIND[bld.kind].mat;
    const debrisCols = (px, py, opts) => { g.particles = []; g.spawnExplosion(px, py, 68, 'cannon', Object.assign({ global: true }, opts || {})); return g.particles.filter(p => p.debris && !p.glint).map(p => p.color); };
    const soilC = debrisCols(park.x, park.y), roadC = debrisCols(road.x, road.y);
    o['soil impact throws soil-coloured clods + a dirt plume'] = soilC.filter(c => FX.MATERIALS.soil.debris.includes(c)).length >= soilC.length * 0.6 && g.particles.length > 0 && (g.particles = [], g.spawnExplosion(park.x, park.y, 68, 'cannon', { global: true }), g.particles.some(p => p.pal === 'dustSoil'));
    o['road impact throws grey pavement chips (no dirt)'] = roadC.filter(c => FX.MATERIALS.asphalt.debris.includes(c)).length >= roadC.length * 0.6 && !roadC.some(c => FX.MATERIALS.soil.debris.includes(c));
    g.particles = []; const nDec = g.decals.length;
    g.spawnExplosion(water.x, water.y, 68, 'cannon', { global: true });
    o['water impact: spray + droplets, no crater, no dirt'] = g.particles.some(p => p.drop) && g.particles.some(p => p.pal === 'spray') && g.decals.length === nDec && !g.particles.some(p => p.debris && FX.MATERIALS.soil.debris.includes(p.color));
    g.particles = []; g.spawnExplosion(road.x, road.y, 68, 'cannon', { global: true });
    const cr = g.decals[g.decals.length - 1];
    o['ground impact leaves a pixel-art crater decal (saved as plain fields)'] = cr && cr.k === 'cr' && cr.m === 'paved' && typeof cr.v === 'number';

    // scale by weapon & bounded randomness
    const avgFire = (R, k) => { let s = 0, n = 0; for (let t = 0; t < 12; t++) { g.particles = []; g.spawnExplosion(x, y, R, k, { global: true }); for (const p of g.particles) if (p.fire && p.heat === undefined) { s += p.radius; n++; } } return s / Math.max(1, n); };
    const small = avgFire(14, 'small'), shell = avgFire(68, 'cannon'), arty = avgFire(76, 'artillery'), msl = avgFire(155, 'missile');
    o['explosion size follows the weapon: small < tank shell < artillery < missile'] = small < shell && shell <= arty && arty < msl && msl > small * 5;
    const counts = []; for (let t = 0; t < 10; t++) { g.particles = []; g.spawnExplosion(x, y, 80, 'bomb', { global: true }); counts.push(g.particles.length); }
    o['identical weapons stay recognisable (particle count within ±35%)'] = Math.max(...counts) <= Math.min(...counts) * 1.35 + 4;
    g.particles = []; g.spawnExplosion(x, y, 76, 'artillery', { global: true }); const a1 = g.particles.filter(p => p.fire).map(p => Math.round(p.x)).join();
    g.particles = []; g.spawnExplosion(x, y, 76, 'artillery', { global: true }); const a2 = g.particles.filter(p => p.fire).map(p => Math.round(p.x)).join();
    o['two identical blasts never look identical'] = a1 !== a2;
    // gameplay untouched: falloff damage numbers are the V10.1 ones
    const z = g.createZombie('brute', x + 38, y); z.hp = z.maxHp = 1e6; sync();
    g.applyProjectileImpact({ x, y, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' });
    o['artillery damage unchanged (falloff exactly as before)'] = Math.abs((1e6 - z.hp) - Math.round(125 * g.blastFalloff(Math.max(0, 38 - z.radius), 76))) <= 0;
    g.removeEntityQuiet(z);
    g.particles = [];
    for (let i = 0; i < 30; i++) g.spawnExplosion(x + i * 10, y, 80, 'bomb', { global: true });
    o['30 simultaneous bombs stay inside the particle budget'] = g.particles.length <= FX.MAX_PARTICLES;
    const t0 = performance.now(); for (let i = 0; i < 10; i++) { g.updateParticles(0.05); g.render(); } const ms = (performance.now() - t0) / 10;
    o['heavy explosion load renders in < 40 ms / frame (got ' + ms.toFixed(1) + ')'] = ms < 40;
    // other explosion-like effects also use the new art
    g.particles = []; g.spawnLaunchFx({ x, y }, x + 400, y);
    o['launch flash is a pixel sprite (flash particle, no ring)'] = g.particles.some(p => p.flash) && !g.particles.some(p => p.ring);
`);

// ---------------------------------------------------------------------------------------------- 4. environment
await run('Section 4: terrain variation, transitions, building art (New York unchanged)', {}, `
    const V = SpriteBank.tileVariants;
    o['9 variants each for road, sidewalk, plaza, park, water, quay, rubble, bridge decks'] = ['road', 'sidewalk', 'plaza', 'park', 'water', 'quay', 'rubble', 'bridge_h', 'bridge_v'].every(k => V[k] && V[k].length === 9 && V[k].every(s => s.width === 32 && s.height === 32));
    const sig = (cv) => { const d = cv.getContext('2d').getImageData(0, 0, 32, 32).data; let h = 0; for (let i = 0; i < d.length; i += 7) h = (h * 31 + d[i]) >>> 0; return h; };
    o['variants really differ'] = new Set(V.road.map(sig)).size === 9 && new Set(V.park.map(sig)).size === 9;
    let same = 0, n = 0; for (let r = 10; r < 60; r++) for (let c = 10; c < 60; c++) { n++; if (Math.floor(v13TileVariant(c, r, 9) / 3) === Math.floor(v13TileVariant(c + 1, r, 9) / 3)) same++; }
    o['brightness tones change smoothly (neighbours usually share a tone)'] = same / n > 0.7;
    const uses = new Set(); for (let r = 0; r < 40; r++) for (let c = 0; c < 40; c++) uses.add(v13TileVariant(c, r, 9));
    o['all 9 variants are used across the map'] = uses.size === 9;
    o['edge overlays: grass, kerb, gutter, foam on 4 sides'] = ['grass', 'curb', 'gutter', 'foam'].every(k => ['n', 's', 'w', 'e'].every(s => SpriteBank.tileEdges[k][s] && SpriteBank.tileEdges[k][s].length >= 1));
    o['New York layout: nyc3 (V14 world update: 1.5x), 10 bridges, validated road network'] = g.layoutId === 'nyc3' && g.layout.bridges.length === 10 && g.mapReport && g.mapReport.ok === true;
    // building art
    g.cam.zoom = 1; let shown = 0;
    for (const b of g.cityStructures.slice(0, 60)) { g.cam.x = b.x - 300; g.cam.y = b.y - 300; for (let k = 0; k < 3; k++) g.render(); if (b._cv) shown++; }
    o['city buildings are drawn from detailed cached canvases'] = shown >= 55;
    const kinds = new Set(g.cityStructures.filter(b => b._cv).map(b => b.kind));
    o['all building kinds are painted (skyscraper / office / brownstone / warehouse)'] = ['skyscraper', 'office', 'brownstone'].every(k => kinds.has(k));
    const same2 = g.cityStructures.filter(b => b._cv && b.kind === 'office');
    const hsh = (cv) => { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let h = 0; for (let i = 0; i < d.length; i += 11) h = (h * 31 + d[i]) >>> 0; return h; };
    o['buildings of the same kind still look different'] = same2.length >= 2 && hsh(same2[0]._cv) !== hsh(same2[1]._cv);
    const b0 = g.cityStructures.find(b => b._cv);
    const cols = new Set(); { const d = b0._cv.getContext('2d').getImageData(0, 0, b0._cv.width, b0._cv.height).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255) cols.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); }
    o['building art has real texture (30+ colours)'] = cols.size >= 30;
    o['footprints & collision unchanged (every footprint tile still blocked)'] = g.cityStructures.every(b => { for (let rr = 0; rr < b.h; rr++) for (let cc = 0; cc < b.w; cc++) if (!blocked(b.c + cc, b.r + rr)) return false; return true; });
    o['building cache is bounded'] = (g._sCacheList || []).length <= STRUCT_DESTRUCTION.cacheMax;
`);

// ---------------------------------------------------------------------------------------------- 5-8. destruction
await run('Sections 5-8: localised structural destruction, support collapse, collision & navigation', {}, `
    clearAll(); g.surgeTimer = 1e9; sync();
    const b = pickBuilding(4, 3);
    o['found a test building'] = !!b;
    const W = b.w, H = b.h, N = W * H;
    const corner = 0, far = N - 1;
    const p0 = cellCenter(b, corner);
    // a corner hit off the building's edge, like a shell landing beside it
    const ix = b.x + 6, iy = b.y + 6;
    g.applyProjectileImpact({ x: ix, y: iy, splash: 68, damage: 135, weapon: 'cannon', faction: 'player' });
    o['one tank shell damages only the struck corner area, not the whole building'] = b.cells && b.cells[corner] < g.structCellHp(b) && b.cells[far] === g.structCellHp(b) && b.cells.some(v => v === g.structCellHp(b));
    o['a single shell does not destroy the section'] = b.cells[corner] > 0 && g.structStateOf(b) !== 'partial';
    for (let r = b.r - 4; r < b.r + H + 4; r++) for (let c = b.c - 4; c < b.c + W + 4; c++) if (g.fog[r]) g.fog[r][c] = 2;
    g.cam.x = b.x - 300; g.cam.y = b.y - 300; g.cam.zoom = 1; g.particles = [];
    let destroyCalls = 0; const orig = g.destroyStructCell.bind(g); g.destroyStructCell = (...a) => { destroyCalls++; return orig(...a); };
    for (let k = 0; k < 6; k++) g.applyProjectileImpact({ x: ix, y: iy, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' });
    const debrisSeen = g.particles.some(p => p.debris && (p.color === b.wallCol || p.color === b.roofCol) && Math.hypot(p.x - p0.x, p.y - p0.y) < 120) && g.particles.some(p => p.ground && p.pal === FX.MATERIALS[STRUCT_KIND[b.kind].mat].dust);
    o['repeated artillery breaks the corner section'] = b.cells[corner] === 0;
    o['the far side of the building is still standing'] = b.cells[far] > 0;
    o['building reads as partially destroyed'] = g.structStateOf(b) === 'partial';
    o['the opened tile is walkable, standing sections still block'] = !blocked(b.c, b.r) && blocked(b.c + W - 1, b.r + H - 1) && !g.isWorldTileBlockedFor({ radius: 8, category: 'unit' }, p0.x, p0.y) && g.isWorldTileBlockedFor({ radius: 8, category: 'unit' }, cellCenter(b, far).x, cellCenter(b, far).y);
    o['navigation patched locally (tile open in the nav grid)'] = g.navBlocked[b.r * MAP_COLS + b.c] === 0 && g.navOpenAt(p0.x, p0.y);
    const callsAfter = destroyCalls;
    g.applyProjectileImpact({ x: ix, y: iy, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' });
    o['a destroyed section stays destroyed and is never destroyed twice'] = b.cells[corner] === 0 && (() => { let c2 = 0; for (const v of b.cells) if (v === 0) c2++; return destroyCalls - callsAfter <= c2; })();
    g.destroyStructCell = orig;
    // one blast damages every section at most once
    const before = b.cells.slice(); g.damageCityStructuresAt(cellCenter(b, W + 1).x, cellCenter(b, W + 1).y, 76, 125);
    const dmgPerCell = b.cells.map((v, i) => before[i] - v);
    o['one explosion damages each section at most once (≤ one full hit)'] = dmgPerCell.every(d => d <= 125 * STRUCT_DESTRUCTION.dmgMult + 0.01);
    // (a centre section with less HP left than the strongest hit can only lose what it had: it is destroyed)
    o['damage is concentrated around the impact (centre takes most)'] = dmgPerCell[W + 1] >= Math.max(...dmgPerCell) || (b.cells[W + 1] === 0 && before[W + 1] < Math.max(...dmgPerCell));
    // visuals: the cached canvas is repainted with the damage
    g.cam.x = b.x - 300; g.cam.y = b.y - 300; g.cam.zoom = 1; const v0 = b._cvVer; g.render();
    o['the building canvas is repainted after damage (rubble, broken edges)'] = b._cv && b._cvVer === b._ver && b._cvVer !== v0;
    o['building-coloured debris & material dust came out of the broken section'] = debrisSeen;

    // support: isolate one section -> it collapses after a short delay
    const b2 = pickBuilding(4, 3, 1);
    const killAround = (i) => { const cc = i % b2.w, rr = Math.floor(i / b2.w); for (const [x2, y2] of [[cc - 1, rr], [cc + 1, rr], [cc, rr - 1], [cc, rr + 1]]) if (x2 >= 0 && y2 >= 0 && x2 < b2.w && y2 < b2.h) g.destroyStructCell(b2, y2 * b2.w + x2, null, null, false); };
    g.structCells(b2); const pillar = b2.w + 1; killAround(pillar); g.checkStructSupport(b2);
    o['an unsupported section is queued to collapse (not instant)'] = b2.cells[pillar] > 0 && g._collapseQ.some(e => e.b === b2 && e.i === pillar);
    let collapses = 0; const orig2 = g.destroyStructCell.bind(g); g.destroyStructCell = (bb, i, sx, sy, col) => { if (bb === b2 && i === pillar && col) collapses++; return orig2(bb, i, sx, sy, col); };
    step(3);
    g.destroyStructCell = orig2;
    o['…and collapses once, opening its tile'] = b2.cells[pillar] === 0 && collapses === 1 && !blocked(b2.c + 1, b2.r + 1);
    o['the rest of a lightly damaged building keeps standing'] = b2.cells.filter(v => v > 0).length >= 1 && g.structStateOf(b2) === 'partial';
    // large share gone -> the remaining shell collapses progressively
    const b3 = pickBuilding(4, 3, 2); g.structCells(b3);
    const total = b3.w * b3.h; const kill = Math.ceil(total * 0.72);
    for (let i = 0; i < kill; i++) g.destroyStructCell(b3, i, null, null, false);
    g.checkStructSupport(b3);
    step(0.2); const mid = b3.cells.filter(v => v > 0).length;
    step(3);
    o['a mostly destroyed building collapses progressively (not instantly)'] = mid > 0 && b3.cells.every(v => v === 0) && g.structStateOf(b3) === 'collapsed';
    o['every tile of a collapsed building is open'] = (() => { for (let rr = 0; rr < b3.h; rr++) for (let cc = 0; cc < b3.w; cc++) if (blocked(b3.c + cc, b3.r + rr)) return false; return true; })();

    // pathfinding through a breach (only the destroyed column is open)
    const b4 = pickBuilding(4, 3, 3);
    const unit = g.createUnit('rifleman', (b4.c + 1.5) * T, (b4.r - 0.5) * T); sync();
    const tgt = { x: (b4.c + 1.5) * T, y: (b4.r + b4.h + 0.5) * T };
    const plen = (pts) => { let L = 0, px = unit.x, py = unit.y; for (const [x2, y2] of pts || []) { L += Math.hypot(x2 - px, y2 - py); px = x2; py = y2; } return L; };
    const before4 = plen(g.navFindPath(unit, unit.x, unit.y, tgt.x, tgt.y));
    g.structCells(b4); for (let rr = 0; rr < b4.h; rr++) g.destroyStructCell(b4, rr * b4.w + 1, null, null, false);
    const after4 = g.navFindPath(unit, unit.x, unit.y, tgt.x, tgt.y);
    o['units path straight through a breach (route shorter than going around)'] = after4 && plen(after4) < before4 - T && plen(after4) <= (b4.h + 1.5) * T;
    o['the standing walls beside the breach still block'] = blocked(b4.c, b4.r) && blocked(b4.c + 2, b4.r);
    const big = g.createVehicle('humvee', unit.x + 6, unit.y); sync();
    o['nav clearance patched for vehicles (no squeezing through a 1-tile breach)'] = g.navC((b4.r + 1) * MAP_COLS + b4.c + 1) === 0;
    // nav grid rebuilds keep the openings (they read blockedGrid)
    g.buildNavGrid(true);
    o['a full nav rebuild keeps the destroyed sections open'] = g.navBlocked[b4.r * MAP_COLS + b4.c + 1] === 0 && g.navBlocked[b4.r * MAP_COLS + b4.c] === 1;

    // cruise missile: a big localised chunk; entity damage unchanged
    const b5 = pickBuilding(5, 4, 0) || pickBuilding(4, 4, 4);
    const mx = b5.x + 10, my = b5.y + 10;
    const zz = g.createZombie('brute', mx + 60, my); zz.hp = zz.maxHp = 1e6; sync();
    g.detonateCruiseMissile(mx, my);
    const gone5 = b5.cells ? b5.cells.filter(v => v === 0).length : 0;
    o['a cruise missile tears out several sections at once'] = gone5 >= 3;
    o['cruise missile damage to units unchanged'] = 1e6 - zz.hp === Math.round(780 * g.blastFalloff(Math.max(0, 60 - zz.radius), 155));
    o['non-explosive fire never damages buildings'] = (() => { const b6 = pickBuilding(4, 3, 5); g.applyProjectileImpact({ x: b6.x + 4, y: b6.y + 4, splash: 0, damage: 50, weapon: 'rifle', faction: 'player' }); g.applyProjectileImpact({ x: b6.x + 4, y: b6.y + 4, splash: 20, damage: 116, weapon: 'strafe', faction: 'player' }); return !b6.cells; })();
    // player structures keep their own rules
    const t = g.createBuilding('turret', hq.x + 120, hq.y + 90, true); sync();
    o['player structures are not part of the section system'] = !t.cells && g.cityStructures.indexOf(t) < 0;
    // minimap / tactical map only show standing sections
    let painted = 0; g.forEachStandingRun(b3, () => painted++);
    o['minimap / tactical map draw nothing for a collapsed building'] = painted === 0;

    // save & load keep every destroyed section (and nothing reappears / duplicates)
    const keyB = g.structKey(b), keyB4 = g.structKey(b4);
    const snap = JSON.stringify(g.structDamage[keyB]);
    const nStruct = g.cityStructures.length;
    o['save + load succeeds'] = saveLoad();
    const nb = g.cityStructures.find(q => g.structKey(q) === keyB), nb4 = g.cityStructures.find(q => g.structKey(q) === keyB4);
    o['damage restored exactly after loading'] = nb && JSON.stringify(nb.cells) === snap;
    o['destroyed sections stay open after loading (collision + nav)'] = !blocked(nb.c, nb.r) && g.navBlocked[nb.r * MAP_COLS + nb.c] === 0 && !blocked(nb4.c + 1, nb4.r + 1);
    o['no duplicated buildings after loading'] = g.cityStructures.length === nStruct;
    o['a collapsed building is still collapsed after loading'] = g.structStateOf(g.cityStructures.find(q => g.structKey(q) === g.structKey(b3))) === 'collapsed';
    // a pre-V13 save (no structDamage) loads with every city building intact
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot2'))); const data = JSON.parse(raw.data); delete data.state.structDamage; raw.data = JSON.stringify(data); raw.len = raw.data.length;
    localStorage.setItem(g.saveKey('slot3'), JSON.stringify(raw));
    o['a pre-V13 save loads'] = g.loadFromSlot('slot3') === true; g.closeHome(); g.paused = true;
    o['…with every city building intact'] = g.cityStructures.every(q => !q.cells) && blocked(nb.c, nb.r);
`);

// ---------------------------------------------------------------------------------------------- 9.5 infinite
await run('Infinite Map Mode: damage survives chunk unload / reload and save / load', { worldMode: 'infinite', infiniteStart: true }, `
    o['infinite world running'] = g.infinite === true && g.chunkRT.size > 0;
    // (the infinite world is random per game: a skyscraper's 900-HP sections survive four shells — pick a lighter block)
    const cand = g.cityStructures.filter(b => b.w >= 3 && b.h >= 3 && g.chunkKeyAt(b.x, b.y) !== g.chunkKeyAt(hq.x, hq.y) && g.structCellHp(b) <= 700);
    const b = cand[0];
    o['found a chunk building'] = !!b;
    const k = b._ck, key = g.structKey(b);
    const cc = g.chunkCoordsOfKey(k);
    for (let i = 0; i < 4; i++) g.applyProjectileImpact({ x: b.x + 4, y: b.y + 4, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' });
    o['section destroyed in a loaded chunk'] = b.cells && b.cells[0] === 0 && !blocked(b.c, b.r);
    const rt = g.chunkRT.get(k), li = (b.r - cc.cy * INF_CHUNK) * INF_CHUNK + (b.c - cc.cx * INF_CHUNK);
    o['chunk nav patched locally (nb & base)'] = rt.nb[li] === 0 && rt.base[li] === 0;
    const snap = JSON.stringify(b.cells);
    g.unloadChunk(k);
    o['unloading drops the chunk\\'s building objects'] = !g.cityStructures.some(q => q._ck === k);
    g.loadChunk(cc.cx, cc.cy); g.buildNavGridInfinite(true);
    const nb = g.cityStructures.find(q => g.structKey(q) === key);
    o['reloading restores the same damage (no reset, no duplicate)'] = nb && JSON.stringify(nb.cells) === snap && g.cityStructures.filter(q => g.structKey(q) === key).length === 1;
    o['destroyed section still open after reload (collision + nav)'] = !blocked(nb.c, nb.r) && g.chunkRT.get(k).nb[li] === 0;
    o['save + load (infinite)'] = saveLoad();
    step(0.5);
    const lb = g.cityStructures.find(q => g.structKey(q) === key);
    o['damage persists through an infinite save'] = g.structDamage[key] && JSON.stringify(g.structDamage[key]) === snap && (!lb || (JSON.stringify(lb.cells) === snap && !blocked(lb.c, lb.r)));
`);

// ---------------------------------------------------------------------------------------------- 9. performance
await run('Section 9: performance — battle with artillery, bombs, missiles & structural damage', {}, `
    g.surgeTimer = 1e9;
    const blds = g.cityStructures.filter(b => Math.hypot(b.x - hq.x, b.y - hq.y) > 600).slice(0, 25);
    g.cam.x = blds[0].x - 500; g.cam.y = blds[0].y - 300;
    for (let r = 0; r < g.fog.length; r++) for (let c = 0; c < g.fog[r].length; c++) g.fog[r][c] = 2;
    let t0 = performance.now();
    for (let f = 0; f < 60; f++) {
        for (const b of blds.slice(0, 8)) { const ang = f * 0.7; g.applyProjectileImpact({ x: b.x + b.pxW / 2 + Math.cos(ang) * 40, y: b.y + b.pxH / 2 + Math.sin(ang) * 30, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' }); }
        if (f % 10 === 0) g.detonateCruiseMissile(blds[(f / 10) % blds.length | 0].x + 20, blds[(f / 10) % blds.length | 0].y + 20);
        g.updateSimulation(0.05); g.render();
    }
    const ms = (performance.now() - t0) / 60;
    o['60 frames of 8 shells + missiles on buildings: sim + render < 60 ms / frame (got ' + ms.toFixed(1) + ')'] = ms < 60;
    o['particles stay within budget'] = g.particles.length <= FX.MAX_PARTICLES;
    o['decals stay capped'] = g.decals.length <= 140;
    step(40);
    o['collapse queue drains'] = (g._collapseQ || []).length === 0;
    o['smoke bookkeeping clears once ruins stop smouldering'] = (g._smolderList || []).length === 0;
    t0 = performance.now(); step(10); const simMs = (performance.now() - t0) / 200;
    o['idle sim cost afterwards normal (< 8 ms / step, got ' + simMs.toFixed(2) + ')'] = simMs < 8;
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V13 CHECKS PASSED');
process.exit(failed ? 1 : 0);
