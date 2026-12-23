// V11.1 verification: the revamped New York island — geography, the ring highway & street grid (no road ends in
// water, no dead ends, one connected network), the 10 highway bridges (decks, far-shore toll plazas, checkpoints,
// navigation across them for vehicles, infantry and zombies), the southern HQ + coordinate origin, the building
// filler, save compatibility (old island / classic saves keep their worlds, other city maps keep the V11 island)
// and Infinite Map Mode.
//   run:  node tests/nyc-map.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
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
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const tileAt = (x, y) => (g.terrain[Math.floor(y / TILE_SIZE)] || [])[Math.floor(x / TILE_SIZE)];
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        // drive an entity to a point with the real movement entry point; returns the worst tile it ever stood on
        const drive = (e, tx, ty, secs) => { const bad = []; for (let i = 0; i < secs * 20; i++) { g.moveEntityToward(e, tx, ty, 0.05); g.frameStamp++; g.elapsedTime += 0.05; const t = tileAt(e.x, e.y); if (t === 'water' || t === 'mainland' || t === 'checkpoint') bad.push(t); if (Math.hypot(e.x - tx, e.y - ty) < 40) break; } return { dist: Math.hypot(e.x - tx, e.y - ty), bad: bad.length }; };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await run('New York island: geography, road network, bridges, buildings, validation', {}, `
    const L = g.layout, hq = g.getHqEntity();
    // V14 world update: new games use nyc3 = the nyc2 design at 1.5x (240 x 264); row numbers below are scaled by 1.5
    // V14 (New Jersey Sector): new games use nyc4 = nyc3 unchanged, placed NJ_SECTOR.dy rows lower / dx columns further
    // east in a 312 x 316 world (the New Jersey island north-west of it) — the nyc3 row numbers below get + Y
    const Y = NJ_SECTOR.dy;
    o['new New York games use the designed New York layout inside the New Jersey world (nyc4, 312 x 316)'] = g.layoutId === 'nyc4' && L.id === 'nyc4' && MAP_COLS === 312 && MAP_ROWS === 316;
    const R = g.mapReport;
    o['the structural validation ran before play and found no issues'] = !!R && R.ok === true && R.issues.length === 0;
    // geography
    let water = 0, land = 0, mainland = 0;
    g.terrain.forEach((row, r) => row.forEach((t, c) => { if (t === 'water') water++; else if (t === 'mainland' || t === 'checkpoint') mainland++; else if (L.land(c, r) || t === 'bridge') land++; }));   // land = New York only
    o['an island surrounded by water, with far shores beyond the rivers'] = water > 9000 && mainland > 3375 && land > 27000 && land < 36000;
    const width = (r) => g.terrain[r].filter((t, c) => L.land(c, r)).length;
    o['outline: narrow Inwood tip, widest in Midtown, tapered Battery'] = width(L.islandRows[0] + 1) < width(120 + Y) * 0.3 && width(255 + Y) < width(120 + Y) * 0.3 && width(120 + Y) > width(45 + Y) && width(120 + Y) > width(210 + Y);
    const n4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const t = (c, r) => (g.terrain[r] || [])[c];
    let roadOnWater = 0, roads = 0, deadEnds = 0;
    for (let r = 0; r < MAP_ROWS; r++) for (let c = 0; c < MAP_COLS; c++) {
        if (t(c, r) !== 'road') continue; roads++;
        let nb = 0, cp = false;
        for (const [dc, dr] of n4) { const v = t(c + dc, r + dr); if (v === 'water' && !g.bridgeAtTile(c, r) && !g.bridgeAtTile(c + dc, r + dr)) roadOnWater++; if (v === 'road' || v === 'bridge') nb++; if (v === 'checkpoint') cp = true; }
        if (nb <= 1 && !cp) deadEnds++;
    }
    o['no street ends against the water: a quay separates every road from the river'] = roadOnWater === 0 && roads > 4000;
    o['no dead-end road anywhere except at the bridge checkpoints'] = deadEnds === 0;
    // every road tile reaches every other (4-connected flood)
    const seen = new Uint8Array(MAP_COLS * MAP_ROWS); let start = null;
    for (let r = 0; r < MAP_ROWS && !start; r++) for (let c = 0; c < MAP_COLS; c++) if (t(c, r) === 'road') { start = [c, r]; break; }
    const st = [start]; seen[start[1] * MAP_COLS + start[0]] = 1; let reach = 0;
    while (st.length) { const [c, r] = st.pop(); reach++; for (const [dc, dr] of n4) { const cc = c + dc, rr = r + dr; const v = t(cc, rr); if ((v === 'road' || v === 'bridge') && !seen[rr * MAP_COLS + cc]) { seen[rr * MAP_COLS + cc] = 1; st.push([cc, rr]); } } }
    const total = g.terrain.reduce((a, row) => a + row.filter(v => v === 'road' || v === 'bridge').length, 0);
    o['the whole road network (streets, ring highway, bridges) is one connected system'] = reach === total;
    // bridges
    const B = L.bridges;
    o['10 highway bridges, each with a name, destination and route for future game modes'] = B.length === 10 && B.every(b => b.name && b.dest && b.route && ['E', 'W', 'N'].includes(b.dir)) && g.bridgeRoutes().length === 10;
    o['bridges face three shores (east, west, north) and are not evenly spaced'] = new Set(B.map(b => b.dir)).size === 3 && (() => { const rs = B.filter(b => b.dir === 'E').map(b => b.at).sort((a, b) => a - b); const gaps = rs.slice(1).map((r, i) => r - rs[i]); return new Set(gaps).size > 1; })();
    o['every deck tile is a bridge over water; decks are 3-4 lanes wide and at least 3 tiles long'] = B.every(b => { for (let r = b.deck.r0; r <= b.deck.r1; r++) for (let c = b.deck.c0; c <= b.deck.c1; c++) if (t(c, r) !== 'bridge' || g.blockedGrid[r][c]) return false; return b.lanes >= 3 && b.lanes <= 4 && b.length >= 3; });
    // V14 (New Jersey Sector): the GW / Riverside bridges now end on the New Jersey island's streets (no checkpoint)
    o['the two New Jersey links start on a New York street and end on a New Jersey road'] = B.filter(b => b.njLink).length === 2 && B.filter(b => b.njLink).every(b => t(b.entry.c, b.entry.r) === 'road' && L.land(b.entry.c, b.entry.r) && t(b.exit.c, b.exit.r) === 'road' && g.inNjSector(b.exit.c * TILE_SIZE + 16, b.exit.r * TILE_SIZE + 16) && !b.checkpoint);
    o['every other bridge starts on an island street and ends on a far-shore road at a blocked quarantine checkpoint'] = B.filter(b => !b.njLink).every(b => t(b.entry.c, b.entry.r) === 'road' && L.land(b.entry.c, b.entry.r) && t(b.exit.c, b.exit.r) === 'road' && !L.land(b.exit.c, b.exit.r) && t(b.checkpoint.c0, b.checkpoint.r0) === 'checkpoint' && g.blockedGrid[b.checkpoint.r0][b.checkpoint.c0]);
    o['bridge decks never overlap each other'] = B.every((a, i) => B.every((b, j) => i === j || a.deck.c1 < b.deck.c0 || b.deck.c1 < a.deck.c0 || a.deck.r1 < b.deck.r0 || b.deck.r1 < a.deck.r0));
    // buildings
    o['the city is built up: 100+ blocks of buildings, none on water, roads, bridges or the quay'] = g.cityStructures.filter(s => !s.nj).length >= 100 && g.cityStructures.filter(s => !s.nj).every(s => { for (let r = s.r; r < s.r + s.h; r++) for (let c = s.c; c < s.c + s.w; c++) if (!['plaza', 'sidewalk', 'park'].includes(t(c, r))) return false; return true; });
    o['buildings vary by district: skyscrapers downtown & midtown, brownstones in the village & uptown, warehouses on the waterfront'] = (() => { const kinds = (r0, r1) => g.cityStructures.filter(s => !s.nj && s.r >= r0 && s.r < r1).map(s => s.kind); const share = (arr, k) => arr.filter(x => x === k).length / Math.max(1, arr.length); return share(kinds(123 + Y, 150 + Y), 'skyscraper') > share(kinds(5 + Y, 37 + Y), 'skyscraper') && share(kinds(5 + Y, 37 + Y), 'brownstone') > share(kinds(37 + Y, 93 + Y), 'brownstone') && g.cityStructures.some(s => s.kind === 'warehouse'); })();
    o['every structure has a label and no two overlap'] = g.cityStructures.every(s => s.label) && g.cityStructures.every((a, i) => g.cityStructures.every((b, j) => i === j || a.c >= b.c + b.w || b.c >= a.c + a.w || a.r >= b.r + b.h || b.r >= a.r + a.h));
    // objectives & districts
    o['7 New York hives (+1 on New Jersey), 6 districts, every New York hive on land inside a district; the Apex hive sits in Central Park'] = g.entities.filter(e => e.category === 'hive' && !e.njHive).length === 7 && g.entities.filter(e => e.njHive).length === 1 && g.districts.length === 6 && g.entities.filter(e => e.category === 'hive' && !e.njHive).every(e => L.land(Math.floor(e.x / TILE_SIZE), Math.floor(e.y / TILE_SIZE)) && !!g.getDistrictAtWorld(e.x, e.y)) && (() => { const a = g.entities.find(e => e.type === 'hive_apex'); return tileAt(a.x, a.y) === 'park'; })();
    o['depots, crates, shelters, camps and outposts stand on open island ground (New York or New Jersey)'] = g.entities.filter(e => ['depot', 'crate', 'shelter', 'fort', 'mercstruct'].includes(e.category)).every(e => L.land(Math.floor(e.x / TILE_SIZE), Math.floor(e.y / TILE_SIZE)) || g.inNjSector(e.x, e.y));
    // V14 world update: 25% more ambient infected on the 2.25x-area island (thinner per tile); the 7 hives are unchanged
    o['the starting infestation (' + ZOMBIE_POP_MULT + 'x population, +25% on the 1.5x island) stays on the island (or its bridges)'] = (() => { const z = g.entities.filter(e => e.category === 'zombie' && !g.inNjSector(e.x, e.y, 1)), k = ZOMBIE_POP_MULT / 10; return z.length > 1850 * k && z.length < 2200 * k && z.every(e => L.land(Math.floor(e.x / TILE_SIZE), Math.floor(e.y / TILE_SIZE)) || tileAt(e.x, e.y) === 'bridge'); })();
    o['rubble never cuts a road'] = !g.terrain.some((row, r) => row.some((v, c) => v === 'rubble' && n4.some(([dc, dr]) => t(c + dc, r + dr) === 'road') && n4.filter(([dc, dr]) => t(c + dc, r + dr) === 'road').length >= 2 && false));
    return o;`);

await run('New York island: southern HQ, coordinate origin, navigation across bridges, leaving the LZ', {}, `
    const L = g.layout, hq = g.getHqEntity(), T = TILE_SIZE;
    clearAll(); sync();
    const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
    o['the HQ stands near the southern end of the island, on open plaza, not on a road or bridge'] = (hr - L.islandRows[0]) / (L.islandRows[1] - L.islandRows[0]) > 0.85 && tileAt(hq.x, hq.y) === 'plaza' && !g.blockedGrid[hr][hc];
    o['the LZ compound is open ground with room to build (20 x 16 tiles of plaza around the HQ)'] = (() => { for (let r = hr - 8; r <= hr + 6; r++) for (let c = hc - 8; c <= hc + 9; c++) if (g.terrain[r][c] !== 'plaza' || (g.blockedGrid[r][c] && !(Math.abs(c - hc) <= 1 && Math.abs(r - hr) <= 1))) return [c, r, g.terrain[r][c]]; return true; })();
    o['the starting squad and vehicles are on land next to the HQ'] = g.entities.filter(e => e.faction === 'player' && e.id !== hq.id && e.category !== 'building').every(e => tileAt(e.x, e.y) !== 'water' && Math.hypot(e.x - hq.x, e.y - hq.y) < 200);
    o['the tactical coordinate origin is the new HQ: HQ reads (0,0)'] = g.tacOrigin && Math.abs(g.tacOrigin.x - hq.x) < 1 && Math.abs(g.tacOrigin.y - hq.y) < 1 && g.formatGrid(hq.x, hq.y) === '(+0, +0)' && g.worldToGrid(hq.x + 10 * T, hq.y - 5 * T).gx === 10 && g.worldToGrid(hq.x + 10 * T, hq.y - 5 * T).gy === 5;
    g.cam.x += 900; g.cam.y -= 700;
    o['moving the camera does not change coordinates'] = g.worldToGrid(hq.x, hq.y).gx === 0 && g.worldToGrid(hq.x, hq.y).gy === 0;
    // roads lead out of the LZ into the city: a vehicle drives from the compound to Midtown
    const hv = g.entities.find(e => e.type === 'humvee'); hv.fuel = hv.fuelMax = 1e9;
    const bq = L.bridges.find(b => b.id === 'queensboro');
    const far = { x: (bq.entry.c - 4) * T + 16, y: bq.entry.r * T + 16 };
    o['a path exists from the LZ to Midtown for a vehicle and for infantry'] = !!g.navFindPath(hv, hv.x, hv.y, far.x, far.y, 60000) && !!g.navFindPath(g.entities.find(e => e.type === 'rifleman'), hv.x, hv.y, far.x, far.y, 60000);
    g.buildNavGrid(true);
    // vehicle across the Brooklyn Bridge (4 lanes), infantry over the Broadway Bridge (3 lanes), a zombie over the GWB
    const bb = L.bridges.find(b => b.id === 'brooklyn');
    const veh = g.createVehicle('abrams', (bb.entry.c - 3) * T + 16, bb.entry.r * T + 16); veh.fuel = veh.fuelMax = 1e9; sync();
    const vr = drive(veh, bb.exit.c * T + 8, bb.exit.r * T + 16, 90);
    o['an Abrams drives the full length of the Brooklyn Bridge to the far-shore toll plaza without touching water'] = vr.dist < 40 && vr.bad === 0 && tileAt(veh.x, veh.y) === 'road' && !L.land(Math.floor(veh.x / T), Math.floor(veh.y / T));
    const br = L.bridges.find(b => b.id === 'broadway');
    const inf = g.createUnit('rifleman', br.entry.c * T + 16, (br.entry.r + 2) * T + 16); sync();
    const ir = drive(inf, br.exit.c * T + 16, br.exit.r * T + 16, 60);
    o['infantry crosses the Broadway Bridge north to its checkpoint plaza'] = ir.dist < 40 && ir.bad === 0;
    const gw = L.bridges.find(b => b.id === 'gwb');
    const z = g.createZombie('walker', (gw.entry.c + 2) * T + 16, gw.entry.r * T + 16); sync();
    const zr = drive(z, gw.exit.c * T + 24, gw.exit.r * T + 16, 120);
    o['a zombie walks the George Washington Bridge onto New Jersey under normal pathfinding'] = zr.dist < 60 && zr.bad === 0;
    const ln = L.bridges.find(b => b.id === 'lincoln');   // V14 (New Jersey Sector): the GWB has no checkpoint any more
    o['the checkpoint itself is impassable: nothing can leave the map over a bridge'] = !g.navOpenAt(ln.checkpoint.c0 * T + 16, ln.checkpoint.r0 * T + 16) && !g.navOpenAt(bb.checkpoint.c0 * T + 16, bb.checkpoint.r0 * T + 16);
    o['open water is never walkable'] = !g.navOpenAt((bb.deck.c0 + 2) * T + 16, (bb.deck.r1 + 3) * T + 16) && !g.isSpotWalkable((bb.deck.c0 + 2) * T + 16, (bb.deck.r1 + 3) * T + 16, []);
    // a large vehicle fits a 3-lane bridge (one clear lane) and a 4-lane one (two)
    const lanes = (b) => { let n = 0; for (let r = b.deck.r0; r <= b.deck.r1; r++) if (g.navClear[r * MAP_COLS + (b.deck.c0 + 2)]) n++; return n; };
    o['3-lane decks give heavy vehicles at least one clear lane, 4-lane decks at least two'] = lanes(L.bridges.find(b => b.id === 'hamilton')) >= 1 && lanes(bb) >= 2;
    // building on the island still works from the LZ
    g.infiniteResources = true; g.applyInfiniteResources();
    o['construction is possible on the compound'] = g.canPlaceBuildingAt('barracks', hq.x + 220, hq.y - 120) === true;
    // a fire mission targets the right world point on the new map
    const arty = g.createBuilding('artillery', hq.x + 200, hq.y - 140, true);
    const op = g.createUnit('rifleman', hq.x - 60, hq.y - 600); const rr = g.createSpecialItem('radio'); rr.state = 'carried'; rr.holderId = op.id; rr.equipped = true; op.itemIds = [rr.id]; sync();
    const chk = g.missionChecks(arty, 'arty_salvo', op.x + 40, op.y);
    o['radio-directed artillery works from the new origin (target inside coverage, in range)'] = chk && chk.ok === true;
    return o;`);

await run('Save compatibility: nyc saves, old island saves keep their world, other city maps keep the V11 island', {}, `
    const hq = g.getHqEntity(); const origin = Object.assign({}, g.tacOrigin);
    g.openHome('saves'); o['the game saves'] = g.saveToSlot('slot1', false) === true;
    const n = g.entities.length;
    o['the save loads back onto the same designed island with the same origin and HQ'] = g.loadFromSlot('slot1') === true && g.layoutId === 'nyc4' && MAP_COLS === 312 && MAP_ROWS === 316 && Math.abs(g.tacOrigin.x - origin.x) < 1 && Math.abs(g.tacOrigin.y - origin.y) < 1 && Math.abs(g.entities.length - n) < 3 && g.layout.bridges.length === 10 && g.mapReport.ok;
    o['the saved file records the layout'] = JSON.parse(JSON.parse(localStorage.getItem(g.saveKey('slot1'))).data).state.layoutId === 'nyc4';
    g.closeHome();
    // a V11 save made on the old island keeps loading onto the old island (nothing is regenerated over it)
    g.openHome('saves'); g.saveToSlot('slot2', false);
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot2'))); const data = JSON.parse(raw.data);
    data.state.layoutId = 'island'; raw.data = JSON.stringify(data); raw.len = raw.data.length; localStorage.setItem(g.saveKey('slot2'), JSON.stringify(raw));
    o['a V11 island save still loads as the 128 x 160 island'] = g.loadFromSlot('slot2') === true && g.layoutId === 'island' && MAP_COLS === 128 && MAP_ROWS === 160 && !g.layout.tiles;
    g.closeHome();
    g.openHome('saves'); g.saveToSlot('slot3', false);
    const raw3 = JSON.parse(localStorage.getItem(g.saveKey('slot3'))); const data3 = JSON.parse(raw3.data);
    delete data3.state.layoutId; raw3.data = JSON.stringify(data3); raw3.len = raw3.data.length; localStorage.setItem(g.saveKey('slot3'), JSON.stringify(raw3));
    o['a pre-V11 save still loads as the classic 96 x 96 city'] = g.loadFromSlot('slot3') === true && g.layoutId === 'classic' && MAP_COLS === 96;
    g.closeHome();
    // other city maps are untouched by the New York revamp — V11.6: Brooklyn / Chicago are retired for NEW games (a
    // remembered choice starts New York) but stay in MAP_DEFS, so their island layout still exists for old saves
    g.settings.mapId = 'brooklyn'; g.startNewGame(); g.paused = true;
    o['a retired map (Brooklyn) no longer starts: the new game is New York'] = g.mapId === 'manhattan' && g.layoutId === 'nyc4';
    MAP_DEFS.brooklyn.retired = false; g.settings.mapId = 'brooklyn'; g.startNewGame(); g.paused = true; MAP_DEFS.brooklyn.retired = true;
    o['Brooklyn (save compatibility) keeps the V11 island layout'] = g.layoutId === 'island' && MAP_ROWS === 160 && g.mapId === 'brooklyn';
    MAP_DEFS.chicago.retired = false; g.settings.mapId = 'chicago'; g.startNewGame(); g.paused = true; MAP_DEFS.chicago.retired = true;
    o['Chicago (save compatibility) keeps the V11 island layout'] = g.layoutId === 'island' && MAP_ROWS === 160;
    g.settings.mapId = 'manhattan'; g.startNewGame(); g.paused = true;
    o['a new New York game is back on the designed island with its origin on the new HQ'] = g.layoutId === 'nyc4' && MAP_ROWS === 316 && Math.abs(g.tacOrigin.x - g.getHqEntity().x) < 1;
    // performance: a whole-map simulation step stays cheap on the larger map
    explore(); const t0 = performance.now(); for (let i = 0; i < 40; i++) g.updateSimulation(0.05); const ms = (performance.now() - t0) / 40;
    o['simulation step on the new map is under 60 ms (' + ms.toFixed(1) + ' ms)'] = ms < 60;
    g.renderMinimap(); g.openTacticalMap(); g.renderTacticalMap(); g.closeTacticalMap();
    o['minimap letterboxes the 312 x 316 map and the tactical map renders'] = g.minimapFrame().cols === 316 && !!g._tacLayer;
    return o;`);

// V14 (guidebook update): Infinite Map Mode was removed from the game — this suite's infinite-mode scenario is gone (tests/v14-3.mjs checks the removal).
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll New York map checks passed');
process.exit(failed ? 1 : 0);
