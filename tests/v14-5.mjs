// V14 (New Jersey Sector) verification (still V14): the New Jersey island north-west of Manhattan in the same world
// (layout nyc4), reached over the existing GW / Riverside bridges (still 10: 1 N / 4 W / 5 E, midpoint build rule),
// three zones (urban / oil fields / Fort Meridian), the persistent laboratory landmark, ONE New Jersey hive, rich Oil
// deposits + Oil Rigs through the storage networks, the SAM network (radar lock 5-8 s, guided missiles, consolidated
// warnings, no instant kills, retreat, destroyed sites stay destroyed), island-wide environmental radiation (NJ land
// only, own profile, throttled warning, HAVOC shields), the Tactical Map layers, save / load and older saves.
//   run:  node tests/v14-5.mjs      (after npm run build; part of npm test)   V145_ONLY=3,4  V145_DEBUG=1
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const H = `
    const g = window.game, T = TILE_SIZE, NJ = g.njLayout(), L = g.layout;
    const step = (s) => { for (let i = 0; i < Math.round(s * 20); i++) g.updateSimulation(0.05); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const noZombies = () => g.entities.filter(e => e.category === 'zombie' || e.faction === 'merc' || e.faction === 'bandit').forEach(z => g.removeEntityQuiet(z));
    const sync = () => g.buildSpatialGrid();
    const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
    const hq = g.getHqEntity();
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const pin = (e) => { e.autoPursue = false; e.state = 'idle'; e.orders = []; e.targetPos = null; return e; };   // (never zero a plane's speed: fixed-wing physics divide by it)
    const gwb = L.bridges.find(b => b.id === 'gwb'), riv = L.bridges.find(b => b.id === 'riverside');
    // an open New Jersey ground tile (zone 1 urban / 2 oil / 3 military), the first found scanning from (c, r)
    const njOpen = (zone, c0 = 0, r0 = 0) => {
        for (let r = Math.max(r0, NJ.bbox.r0); r <= NJ.bbox.r1; r++) for (let c = Math.max(c0, NJ.bbox.c0); c <= NJ.bbox.c1; c++)
            if (NJ.isLand(c, r) && !g.blockedGrid[r][c] && (!zone || NJ.zoneAt(c, r) === zone) && g.terrain[r][c] === 'road') return { c, r, x: c * T + 16, y: r * T + 16 };
        return null;
    };
    const nyOpen = () => { const q = g.findOpenTileNear(Math.floor(hq.x / T) + 6, Math.floor(hq.y / T) - 8, 6); return { x: q.c * T + 16, y: q.r * T + 16 }; };
    const sams = () => g.entities.filter(e => e.samSite);
`;

async function run(name, body, opts = {}) {
    if (process.env.V145_ONLY && !process.env.V145_ONLY.split(',').includes(name.split('.')[0])) return {};
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS);
        ${opts.pre || ''}
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g0.paused = true; ${opts.keepWorld ? '' : 'g0.clearWorldUpdate();'}
        ${H}
        g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {};
        g.showEndModal = () => {};
        const out = {};
        try {
        ${body}
        } catch (e) { out.c_zz_exception = [false, 'scenario threw: ' + (e && e.stack || e)]; }
        return out; })()`);
    if (process.env.V145_DEBUG) console.log(JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('c_')))).slice(0, 20000));
    for (const [k, v] of Object.entries(r)) if (k.startsWith('c_')) check(!!v[0], v[1]);
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
    return r;
}
const C = (name, cond, msg) => `out.c_${name} = [!!(${cond}), ${JSON.stringify(msg)} + ''];`;
// a message built in the page (msgExpr is page JavaScript)
const CX = (name, cond, msgExpr) => `out.c_${name} = [!!(${cond}), String(${msgExpr})];`;

// ---------------------------------------------------------------------------------------------------------------
await run('1. The island & its bridges', `
    ${C('ver', "GAME_VERSION === 'V15'", 'V15')}
    ${C('layout', "g.layoutId === 'nyc4' && defaultLayoutFor('manhattan') === 'nyc4' && !!NJ", 'new New York games use nyc4 (the same world with the New Jersey island)')}
    ${CX('report', "g.mapReport && g.mapReport.ok", `'map validation passes (roads connected, no dead ends, bridges, structures, reachability): ' + JSON.stringify(g.mapReport && g.mapReport.issues)`)}
    ${C('reach', "g.mapReport.njTiles > 5000 && g.mapReport.njCut === 0", 'every open New Jersey tile is reachable on foot from the HQ')}
    // size & orientation: long axis north-south
    const midR = Math.round((L.islandRows[0] + L.islandRows[1]) / 2);
    out.nyMidWidth = L.east[midR] - L.west[midR] + 1; out.nyLen = L.islandRows[1] - L.islandRows[0] + 1;
    out.njLen = NJ.length; out.njWidth = NJ.width;
    ${C('axis', "NJ.length > NJ.width * 1.5 && (NJ.bbox.r1 - NJ.bbox.r0) > (NJ.bbox.c1 - NJ.bbox.c0)", 'the island runs north-south (long axis vertical)')}
    ${C('ratio', "NJ.width >= NJ.length * 0.4 && NJ.width <= NJ.length * 0.65", 'its width is about half its length')}
    // north-west of New York
    let nyW = 1e9; for (let r = L.islandRows[0]; r <= L.islandRows[1]; r++) nyW = Math.min(nyW, L.west[r]);
    ${C('nw', "(NJ.bbox.c0 + NJ.bbox.c1) / 2 < nyW && (NJ.bbox.r0 + NJ.bbox.r1) / 2 < midR", 'it lies north-west of the New York island')}
    ${C('nyland', "(() => { for (let r = 0; r < MAP_ROWS; r += 2) for (let c = 0; c < MAP_COLS; c += 2) if (NJ.isLand(c, r) && L.land(c, r)) return false; return true; })()", 'New Jersey never overlaps New York land')}
    // irregular natural coastline: the west / east edges wobble (no straight rectangle)
    let turns = 0; for (let r = NJ.bbox.r0 + 2; r < NJ.bbox.r1 - 2; r++) if (NJ.spanW[r] !== NJ.spanW[r - 1]) turns++;
    ${C('coast', "turns > (NJ.bbox.r1 - NJ.bbox.r0) * 0.4", 'irregular coastline (the shore changes column on most rows)')}
    // bridges
    const n = (d) => L.bridges.filter(b => b.dir === d).length;
    ${C('bridges', "L.bridges.length === 10 && n('N') === 1 && n('W') === 4 && n('E') === 5", 'still exactly 10 bridges: 1 N / 4 W / 5 E (none added)')}
    ${C('links', "gwb.njLink && riv.njLink && L.bridges.filter(b => b.njLink).length === 2", 'the two upper-west bridges (GW, Riverside) now land on New Jersey')}
    const njMid = (NJ.bbox.r0 + NJ.bbox.r1) / 2;
    ${C('lower', "NJ.isLand(gwb.exit.c, gwb.exit.r) && NJ.isLand(riv.exit.c, riv.exit.r) && gwb.exit.r > njMid && riv.exit.r > njMid", 'both land on the BOTTOM half of the island')}
    ${C('nyends', "L.land(gwb.entry.c, gwb.entry.r) && L.land(riv.entry.c, riv.entry.r) && g.terrain[gwb.islandEnd.r][gwb.islandEnd.c] === 'bridge'", 'their New York ends are unchanged (island entry on the New York street grid)')}
    ${C('others', "L.bridges.filter(b => !b.njLink).every(b => b.checkpoint)", 'the other 8 bridges keep their far-shore checkpoints')}
    ${C('road', "g.terrain[gwb.exit.r][gwb.exit.c] === 'road' && g.terrain[riv.exit.r][riv.exit.c] === 'road'", 'each link continues into a New Jersey road')}
    // structures & zones
    const S = g.cityStructures.filter(b => b.nj);
    out.kinds = [...new Set(S.map(b => b.kind))];
    ${C('zones', "[1, 2, 3].every(z => S.some(b => NJ.zoneAt(b.c, b.r) === z))", 'buildings in all three zones (urban south, oil fields middle, military north)')}
    ${C('zoneorder', "(() => { const avg = (z) => { const l = S.filter(b => NJ.zoneAt(b.c, b.r) === z); return l.reduce((a, b) => a + b.r, 0) / l.length; }; return avg(1) > avg(2) && avg(2) > avg(3); })()", 'zones run south (urban) → middle (oil) → north (military)')}
    ${C('urban', "S.filter(b => NJ.zoneAt(b.c, b.r) === 1 && ['office', 'brownstone', 'warehouse', 'skyscraper'].includes(b.kind)).length >= 20", 'the urban district has city buildings (V13 destruction / V14 rooftops)')}
    ${C('oilk', "S.some(b => b.kind === 'oiltank') && S.some(b => b.kind === 'refinery')", 'oil-field structures (tanks, refinery)')}
    ${C('milk', "S.some(b => b.kind === 'hangar') && S.some(b => b.kind === 'milbarracks') && S.some(b => b.kind === 'bunker')", 'military-base structures (hangars, barracks, bunker)')}
    ${C('wrecks', "NJ.decor.filter(d => d.t === 'wreck').length >= 6", 'ruined armour on the base uses the existing wreck art')}
    ${C('noplayer', "!g.entities.some(e => e.faction === 'player' && e.category === 'building' && g.inNjSector(e.x, e.y))", 'no automatic player base on New Jersey')}
`);

await run('2. Bridges to New Jersey (whole deck buildable) & crossing', `
    explore(); noZombies();
    g.cheats.instantBuild = true; g.infiniteResources = true;
    const r = gwb.islandEnd.r + 1;
    // V14 fix (owner): the GW and Riverside decks are buildable end to end — structures and track
    let deckBad = 0, deckN = 0;
    for (const b of [gwb, riv]) for (let rr = b.deck.r0; rr <= b.deck.r1; rr++) for (let c = b.deck.c0; c <= b.deck.c1; c++) { deckN++; if (!g.bridgeBuildAllowed(c, rr)) deckBad++; }
    ${CX('whole', "deckN > 40 && deckBad === 0 && gwb.njLink && riv.njLink", `'every deck tile of both link bridges is buildable (' + deckN + ' tiles, ' + deckBad + ' refused)'`)}
    ${C('cpfar', "g.canPlaceBuildingAt('turret', (gwb.deck.c0 + 1) * T + 16, r * T + 16) && g.canPlaceBuildingAt('turret', gwb.islandEnd.c * T + 16, r * T + 16)", 'placement allowed on the New Jersey half too (both ends of the deck)')}
    // the other 8 bridges keep the midpoint rule
    const others = L.bridges.filter(b => !b.njLink);
    const keeps = others.every(b => { const q = g.bridgeBuildLimit(b.islandEnd.c, b.islandEnd.r); const k = q.maxK + 1; const c = b.dir === 'E' ? b.deck.c0 + k : (b.dir === 'W' ? b.deck.c1 - k : b.islandEnd.c); const rr = b.dir === 'N' ? b.deck.r1 - k : b.islandEnd.r; return g.bridgeBuildAllowed(b.islandEnd.c, b.islandEnd.r) && !g.bridgeBuildAllowed(c, rr); });
    ${CX('keep', "others.length === 8 && keeps", `'the other ' + others.length + ' bridges keep the midpoint rule'`)}
    ${C('report', "g.mapReport.ok", 'map validation still passes')}
    // New Jersey land beyond the bridge is ordinary buildable ground (a forward base is possible)
    const land = njOpen(1, NJ.bbox.c0, gwb.exit.r - 6);
    const q = g.findOpenTileNear(land.c + 1, land.r + 2, 6);
    ${C('fwd', "g.canPlaceBuildingAt('turret', q.c * T + 16, q.r * T + 16)", 'explored New Jersey ground is buildable (forward base)')}
    // ground units cross: infantry, a Humvee, an Abrams
    const tileAt = (x, y) => g.terrain[Math.floor(y / T)][Math.floor(x / T)];
    const drive = (e, tx, ty, secs) => { const bad = []; for (let i = 0; i < secs * 20; i++) { g.moveEntityToward(e, tx, ty, 0.05); g.frameStamp++; g.elapsedTime += 0.05; const t = tileAt(e.x, e.y); if (t === 'water' || t === 'mainland' || t === 'checkpoint') bad.push(t); if (Math.hypot(e.x - tx, e.y - ty) < 40) break; } return { dist: Math.hypot(e.x - tx, e.y - ty), bad: bad.length, nj: g.inNjSector(e.x, e.y) }; };
    const from = { x: gwb.entry.c * T + 16, y: gwb.entry.r * T + 16 }, to = { x: gwb.exit.c * T + 16, y: gwb.exit.r * T + 16 };
    const res = {};
    for (const [k, mk] of [['rifle', () => g.createUnit('rifleman', from.x, from.y)], ['humvee', () => g.createVehicle('humvee', from.x, from.y)], ['abrams', () => g.createVehicle('abrams', from.x, from.y)]]) {
        const e = pin(mk()); sync(); res[k] = drive(e, to.x, to.y, 90);
    }
    out.cross = res;
    ${C('cross', "Object.values(res).every(v => v.dist < 60 && v.bad === 0 && v.nj)", 'infantry, a Humvee and an Abrams drive across the GW bridge onto New Jersey (never over water)')}
    const back = pin(g.createVehicle('humvee', riv.exit.c * T + 16, riv.exit.r * T + 16)); sync();
    out.back = drive(back, riv.entry.c * T + 16, riv.entry.r * T + 16, 90);
    ${C('back', "out.back.dist < 60 && out.back.bad === 0", 'and back to New York over the Riverside bridge')}
    // the full order path (A*) from the HQ to the island
    const u = pin(g.createUnit('rifleman', hq.x + 60, hq.y - 120)); sync();
    const goal = njOpen(1, NJ.bbox.c0, gwb.exit.r - 4);
    g.buildNavGrid(true);
    const path = g.navFindPath(u, u.x, u.y, goal.x, goal.y, 200000);
    out.pathLen = path ? path.length : -1;
    ${C('path', "path && path.length > 10", 'pathfinding (A*) finds a route from the HQ to New Jersey')}
    // V14 fix: track goes over the link bridges (every deck tile), never over the other bridges
    let railBad = 0;
    for (const b of [gwb, riv]) for (let rr = b.deck.r0; rr <= b.deck.r1; rr++) for (let c = b.deck.c0; c <= b.deck.c1; c++) if (g.railTrackTileStatus(c, rr) !== 'new') railBad++;
    out.railBad = railBad;
    ${CX('rail', "railBad === 0", `'track can be laid on every deck tile of the GW and Riverside bridges (' + railBad + ' refused)'`)}
    const ob = L.bridges.find(b => !b.njLink);
    ${C('railother', "g.railTrackTileStatus(ob.islandEnd.c, ob.islandEnd.r) === 'bad'", 'the other bridges still refuse track')}
    const rq = njOpen(1, NJ.bbox.c0, gwb.exit.r - 10);
    ${C('railnj', "g.railTrackTileStatus(rq.c, rq.r) === 'new'", 'track can be laid on New Jersey ground (ordinary rules, paid as usual)')}
    // a continuous line from New York over the GW bridge onto the island: laid, connected end to end
    const lr = gwb.islandEnd.r, cA = gwb.entry.c, cB = gwb.exit.c;
    const pts = g.railDragTiles(cA, lr, cB, lr);
    const plan = g.railPlanDrag ? g.railPlanDrag(pts) : null;
    out.plan = plan && { ok: plan.ok, why: plan.why };
    g.commitRailDrag(pts, false); step(0.2); g.railMarkDirty();
    let laid = 0; for (let c = Math.min(cA, cB); c <= Math.max(cA, cB); c++) { const t = g.railTile(c, lr); if (t && t.rail) laid++; }
    out.laid = laid; out.span = Math.abs(cB - cA) + 1;
    ${CX('line', "laid === Math.abs(cB - cA) + 1", `'a track line from New York over the GW bridge onto New Jersey is laid end to end (' + laid + '/' + out.span + ' tiles, plan ' + JSON.stringify(out.plan) + ')'`)}
    const ends = g.railTile(cA, lr), ende = g.railTile(cB, lr);
    ${C('conn', "ends && ende && railBits(ends.m) >= 1 && railBits(ende.m) >= 1 && [...Array(Math.abs(cB - cA) - 1)].every((_, i) => railBits(g.railTile(Math.min(cA, cB) + 1 + i, lr).m) === 2)", 'and connected tile to tile (a train can run over it)')}
`);

await run('3. Hives', `
    const hives = g.entities.filter(e => e.category === 'hive');
    const nj = hives.filter(h => g.inNjSector(h.x, h.y, 2));
    ${C('total', "hives.length === 8", 'eight hives in the world: 7 in New York + 1 in New Jersey')}
    ${C('one', "nj.length === 1 && nj[0].njHive", 'exactly ONE hive on New Jersey (flagged njHive)')}
    ${C('ny7', "hives.filter(h => !h.njHive && L.land(Math.floor(h.x / T), Math.floor(h.y / T))).length === 7", 'New York keeps its 7 hives')}
    const h = nj[0];
    ${C('zone', "NJ.zoneAt(Math.floor(h.x / T), Math.floor(h.y / T)) === 3", 'the New Jersey hive is inside the abandoned military base')}
    const lab = NJ.lab, lx = (lab.c + lab.w / 2) * T, ly = (lab.r + lab.h / 2) * T;
    out.labDist = Math.hypot(h.x - lx, h.y - ly);
    ${C('lab', "out.labDist > 400", 'it does not sit on the laboratory (separate compound)')}
    const guards = g.entities.filter(e => e.category === 'zombie' && Math.hypot(e.x - h.x, e.y - h.y) < 500).length;
    out.guards = guards;
    const gwbEnd = { x: gwb.exit.c * T, y: gwb.exit.r * T };
    out.fromBridge = Math.hypot(h.x - gwbEnd.x, h.y - gwbEnd.y);
    ${C('guard', "guards >= 25 && out.fromBridge > 2000", 'it is far from the bridge landings and well guarded (not destroyable the moment the player arrives)')}
    // the New Jersey hive never sends New York surge waves
    const srcs = []; const ocw = g.createWaveGroup.bind(g);
    g.createWaveGroup = (theme, src, ...rest) => { srcs.push({ id: src.hiveId, x: src.x, y: src.y }); return ocw(theme, src, ...rest); };
    for (let i = 0; i < 12; i++) { g.surgeWave = 1 + i; g.triggerZombieSurge(); }
    g.createWaveGroup = ocw;
    out.surgeN = srcs.length;
    ${C('nosurge', "srcs.length > 0 && !srcs.some(q => q.id === h.id || g.inNjSector(q.x, q.y, 2))", 'surges (12 triggered) never start from the New Jersey hive or the island')}
    // its births are capped on the island
    ${C('cap', "g.njHiveRoom(h) >= 0", 'the New Jersey hive has its own population cap')}
    // the infected on the island
    out.njZ = g.entities.filter(e => e.category === 'zombie' && g.inNjSector(e.x, e.y)).length;
    ${C('inf', "out.njZ > 150", 'the island is infested')}
    // HAVOC cores, survivor camps / merc settlements are never placed there
    ${C('cores', "!g.entities.some(e => e.category === 'item' && e.itemKey === 'havoc_core' && g.inNjSector(e.x, e.y, 2)) && !g.specialItems.some(r => r.key === 'havoc_core' && r.state === 'ground' && g.inNjSector(r.x || 0, r.y || 0, 2))", 'no HAVOC Core on New Jersey')}
`);

await run('4. Laboratory landmark', `
    const rec = g.getLandmark(NJ_LAB_ID);
    ${C('id', "rec && rec.id === 'NEW_JERSEY_LAB_COMPLEX' && rec.name", 'getLandmark(NEW_JERSEY_LAB_COMPLEX) returns the persistent record')}
    const lab = g.cityStructures.find(b => b.landmark === NJ_LAB_ID && b.core);
    ${C('struct', "lab && lab.w >= 10 && lab.h >= 5 && g.cityStructures.filter(b => b.landmark === NJ_LAB_ID || b.landmarkPart === NJ_LAB_ID).length >= 3", 'a large central complex (main building + wings / support) carries the id')}
    ${C('zone', "lab && [2, 3].includes(NJ.zoneAt(lab.c + 2, lab.r + 2))", 'it stands in the north of the island')}
    ${C('hidden', "!g.njState.labFound && !(g.fog[lab.r] && g.fog[lab.r][lab.c + 3] > 0)", 'undiscovered at the start (real fog)')}
    // fog-revealed (cheat) does NOT discover it
    g.cheats.noFog = true; g.njCheckDiscovery();
    ${C('cheat', "!g.njState.labFound", 'the No-Fog cheat does not discover it')}
    g.cheats.noFog = false;
    // actually seen
    for (let r = lab.r - 2; r < lab.r + lab.h + 2; r++) for (let c = lab.c - 2; c < lab.c + lab.w + 2; c++) g.fog[r][c] = 2;
    g.njCheckDiscovery();
    ${C('found', "g.njState.labFound && radio.some(m => /LANDMARK LOCATED/.test(m))", 'seeing it discovers it (radio)')}
    const n1 = radio.length; g.njCheckDiscovery();
    ${C('once', "radio.length === n1", 'discovered once')}
    // the core never collapses
    const cx = (lab.c + lab.w / 2) * T, cy = (lab.r + lab.h / 2) * T;
    for (let i = 0; i < 40; i++) g.damageCityStructuresAt(cx + (i % 5 - 2) * 40, cy + (Math.floor(i / 5) % 3 - 1) * 40, 160, 4000);
    for (let i = 0; i < 40; i++) g.updateCityDestruction ? g.updateCityDestruction(0.5) : null;
    const coreCells = []; for (let i = 0; i < lab.w * lab.h; i++) if (g.structCellCore(lab, i)) coreCells.push(i);
    out.coreHp = coreCells.map(i => lab.cells ? Math.round(lab.cells[i]) : null).slice(0, 8);
    out.outerDead = lab.cells ? lab.cells.filter(v => v <= 0).length : 0;
    ${C('core', "lab.cells && coreCells.every(i => lab.cells[i] > 0) && lab.cells.some(v => v < g.structCellHp(lab))", 'repeated heavy blasts batter it but its core sections are never destroyed')}
    ${C('stays', "g.cityStructures.includes(lab) && g.getLandmark(NJ_LAB_ID)", 'its identity survives the damage')}
    // save / load keeps the discovery & id
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame(data); g.paused = true;
    ${C('saved', "g.njState.labFound && g.getLandmark(NJ_LAB_ID) && g.cityStructures.some(b => b.landmark === NJ_LAB_ID && b.core)", 'save / load keeps the landmark and its discovery')}
    ${C('nopurpose', "!Object.keys(UPGRADE_DEFS).some(k => /lab|meridian/i.test(k))", 'no invented research / missions attached to it')}
`);

await run('5. Oil fields & Oil Rigs', `
    explore(); noZombies(); sync();
    const rich = g.entities.filter(e => e.category === 'depot' && e.rich);
    const ny = g.entities.filter(e => e.category === 'depot' && !e.rich && !g.inNjSector(e.x, e.y, 2));
    out.rich = rich.map(d => d.fuelRate); const nyF = ny.map(d => d.fuelRate || 0).filter(f => f > 0); out.nyAvg = nyF.reduce((a, b) => a + b, 0) / nyF.length; out.nyMax = Math.max(...nyF);
    ${C('count', "rich.length >= 5 && rich.every(d => NJ.zoneAt(Math.floor(d.x / T), Math.floor(d.y / T)) === 2)", 'rich Oil deposits in the oil-field zone')}
    ${CX('rich', "rich.every(d => d.fuelRate >= out.nyAvg * 2 && d.fuelRate <= out.nyAvg * 3.2) && rich.every(d => d.fuelRate > out.nyMax)", `'each yields about 2-3x the Oil of a New York deposit (' + out.rich.join('/') + ' vs avg ' + out.nyAvg.toFixed(1) + ', max ' + out.nyMax + ')'`)}
    // an Oil Rig: the collector placed on a rich deposit
    g.cheats.instantBuild = true;
    const d = rich[0];
    g.scrap = 2500; g.fuel = 800;
    // no storage network there: placement becomes a delivery job, the rig needs a network to produce
    const store = g.createBuilding('storage', d.x + 150, d.y + 20, true); g.resMarkDirty(); sync();
    store.res = { scrap: 1000, fuel: 0 }; g.resBump && g.resBump();
    g.buildPlacementType = 'collector';
    g.tryPlaceBuilding(d.x + 4, d.y + 4, false);
    const rig = g.entities.find(e => e.type === 'collector' && e.depotId === d.id);
    ${C('rig', "rig && rig.oilRig && rig.fuelRate === d.fuelRate", 'a collector on a rich deposit becomes an Oil Rig with its yield')}
    ${C('sprite', "!!SpriteBank.bld_oilrig && !!SpriteBank.depot_oil_rich", 'custom rig / deposit art')}
    if (rig) { rig.underConstruction = false; rig.buildProgress = 1; }
    const fuel0 = store.res.fuel, total0 = g.fuel;
    for (let i = 0; i < 12; i++) g.updateResourceProducer(rig, 0.5);
    out.made = store.res.fuel - fuel0;
    ${C('prod', "out.made >= d.fuelRate * 0.9 && rig.resLink === 'ok'", 'it produces Oil into its connected storage network (one cycle in 6 s)')}
    ${C('nohq', "Math.abs((g.fuel - total0) - out.made) < 1", 'the Oil appears only in the network (nothing extra, nothing teleported)')}
    // without a network: no Oil at all
    g.removeEntityQuiet(store); g.resMarkDirty(); sync();
    const t1 = g.fuel; for (let i = 0; i < 12; i++) g.updateResourceProducer(rig, 0.5);
    ${C('none', "rig.resLink === 'none' && Math.abs(g.fuel - t1) < 0.01", 'no storage connection → no production')}
    // an ordinary collector elsewhere is not a rig
    const nd = ny.find(x => !x.claimedBy);
    g.buildPlacementType = 'collector'; if (nd) g.tryPlaceBuilding(nd.x, nd.y, false);
    const c2 = nd && g.entities.find(e => e.type === 'collector' && e.depotId === nd.id);
    ${C('plain', "!c2 || !c2.oilRig", 'collectors on ordinary deposits are unchanged')}
`);

await run('6. SAM network — New Jersey is closed to aircraft', `
    explore(); noZombies(); sync();
    const S0 = sams();
    ${CX('count', "S0.length >= 5 && S0.every(s => g.inNjSector(s.x, s.y, 1))", `'several SAM sites, all on the island (' + S0.length + ')'`)}
    ${C('art', "!!SpriteBank.mstruct_samsite && !!SpriteBank.mstruct_samsite_ruin && !!SpriteBank.sam_missile", 'custom site / ruin / missile art')}
    ${CX('lock', "SAM.lockTime > 0 && SAM.lockTime <= 2", `'the lock is fast (' + SAM.lockTime + ' s) — nothing gets time to act'`)}
    const launches = []; const ol = g.launchSamMissile.bind(g); g.launchSamMissile = (a, b) => { launches.push({ t: g.elapsedTime, site: a.id, tgt: b.id }); return ol(a, b); };
    const dmg = []; const od = g.damageEntity.bind(g); g.damageEntity = (e, d, src) => { if (e.canFly) dmg.push({ id: e.id, d, src }); return od(e, d, src); };
    let maxInb = 0;
    const until = (cond, max) => { const t0 = g.elapsedTime; while (!cond() && g.elapsedTime - t0 < max) { g.updateSimulation(0.05); for (const m of g.samMissiles || []) maxInb = Math.max(maxInb, (g.samMissiles || []).filter(q => q.guided && q.tgt === m.tgt).length); } return +(g.elapsedTime - t0).toFixed(2); };
    const njUnits = () => g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle') && g.inNjSector(e.x, e.y, 2)).length;
    // A. the WHOLE island is covered: the land tile farthest from every site
    let far = null, fd = -1;
    for (let r = NJ.bbox.r0; r <= NJ.bbox.r1; r += 3) for (let c = NJ.bbox.c0; c <= NJ.bbox.c1; c += 3) {
        if (!NJ.isLand(c, r)) continue;
        const x = c * T + 16, y = r * T + 16, d = Math.min(...S0.map(s => Math.hypot(s.x - x, s.y - y)));
        if (d > fd) { fd = d; far = { x, y }; }
    }
    out.farDist = Math.round(fd);
    const heli = pin(g.createVehicle('apache', far.x, far.y)); heli.fuel = 1e6; sync();
    ${CX('whole', "S0.every(s => g.samValidTarget(s, heli))", `'every site engages anywhere over the island (the farthest point is ' + out.farDist + ' px from the nearest site)'`)}
    step(SAM.lockTime * 0.6);
    const mine = () => launches.filter(l => l.tgt === heli.id);
    ${C('nolaunch', "mine().length === 0 && S0.some(s => s.lockId === heli.id && s.lockT > 0)", 'the sites build a lock first — no missile before it completes')}
    const warn = document.getElementById('sam-warn');
    ${C('warn', "!warn.classList.contains('off') && /SAM WARNING: MISSILE LOCK/.test(warn.textContent)", 'visual warning "SAM WARNING: MISSILE LOCK"')}
    ${C('one', "[...warn.querySelectorAll('.sam-line')].filter(l => l.textContent.includes((heli.name || '').toUpperCase())).length === 1", 'one warning line per aircraft (even with every site tracking it)')}
    ${C('entry', "radio.some(m => /ENTERED SAM-DEFENDED NEW JERSEY AIRSPACE/.test(m))", 'radio warning when an aircraft enters the airspace')}
    out.tDown = +(SAM.lockTime * 0.6 + until(() => heli._removed || !(heli.hp > 0), 15)).toFixed(2);
    ${CX('down', "heli._removed || !(heli.hp > 0)", `'an Apache over the farthest corner of the island is shot down (' + out.tDown + ' s)'`)}
    ${C('src', "dmg.some(x => x.id === heli.id && x.src === 'military')", 'the kill goes through damageEntity (source military)')}
    ${CX('per', "maxInb >= 1 && maxInb <= SAM.maxPerTarget", `'at most ' + SAM.maxPerTarget + ' missiles chase one aircraft (' + maxInb + ')'`)}
    ${C('radiodown', "radio.some(m => /SHOT DOWN BY A SAM/.test(m))", 'radio: aircraft shot down')}
    // B. a loaded transport: cannot land, fast-rope or unload — and nobody bails out when it goes down
    const p0 = njOpen(1, NJ.bbox.c0, gwb.exit.r - 6);
    const ch = pin(g.createVehicle('chinook_transport', p0.x, p0.y)); ch.fuel = 1e6; sync();
    for (let i = 0; i < 10; i++) { const u = g.createUnit('rifleman', hq.x + i * 12, hq.y + 60); g.entities.splice(g.entities.indexOf(u), 1); u._removed = true; ch.passengers.push(u); }
    g.recalcPopulation(); sync();
    const lost0 = (g.stats && g.stats.unitsLost) || 0, nj0 = njUnits() - 1;
    const landOk = g.startLanding(ch);
    g.unloadVehiclePassengers(ch); g.unloadSinglePassenger(ch, 0); g.rappelPassenger(ch, 0);
    step(0.5);
    ${C('noland', "!landOk && ch.flightTransition === 0 && !ch.landed", 'landing over New Jersey is refused')}
    ${C('nodrop', "ch.passengers.length === 10 && !ch.rappelAll && njUnits() === nj0 + 1", 'no fast-roping / unloading: all 10 troops stay aboard')}
    ${C('sayrefuse', "radio.some(m => /NO LANDING, DROPS OR ATTACKS HERE/.test(m))", 'the player is told why')}
    // rope pickup from the island refused too
    const w = pin(g.createUnit('rifleman', p0.x + 20, p0.y + 20)); sync();
    ch.pickupQueue = [w.id]; w.state = 'hoistwait'; w.targetId = ch.id;
    step(0.3);
    ${C('nohoist', "!ch.hoisting && !ch.pickupQueue.length && !ch.passengers.includes(w)", 'no rope pickups over the island')}
    g.removeEntityQuiet(w); sync();
    until(() => ch._removed || !(ch.hp > 0), 15);
    out.lost = ((g.stats && g.stats.unitsLost) || 0) - lost0;
    ${C('chdown', "ch._removed || !(ch.hp > 0)", 'the transport is shot down')}
    ${CX('nobail', "njUnits() === nj0", `'nobody bails out onto the island (' + njUnits() + ' vs ' + nj0 + ' player units there)'`)}
    ${CX('allLost', "out.lost >= 11", `'all aboard are lost with it (' + out.lost + ' losses counted)'`)}
    // C. a landed aircraft on the island (an older save) is a target too; landing ones of course
    const h2 = pin(g.createVehicle('blackhawk', p0.x + 60, p0.y)); h2.fuel = 1e6; sync();
    h2.landed = true; h2.isAir = false; h2.altitude = 0;
    ${C('landed', "g.samValidTarget(S0[0], h2)", 'a landed aircraft on the island is a target')}
    h2.landed = false; h2.isAir = true; h2.flightTransition = 0.8; h2.flightDir = -1;
    ${C('landing', "g.samValidTarget(S0[0], h2)", 'a landing aircraft is a target')}
    g.removeEntityQuiet(h2);
    // D. a Bomber at 16,000 m: tracked, cannot release, shot down
    const bm = pin(g.createVehicle('bomber', far.x, far.y)); bm.altM = bm.altTgt = 16000; sync();
    ${C('bomber', "g.bomberHiddenFromZombies(bm) && g.samValidTarget(S0[0], bm)", 'a Bomber at 16,000 m (invisible to the infected) is tracked')}
    ${C('nobomb', "/SAM/.test(g.bomberReleaseBlock(bm)) && !g.tryFire(bm, bm.x, bm.y)", 'no bomb release over the island')}
    ${C('ceiling', "BOMBER_ALT.max === 16000 && BOMB_PAYLOADS.carpet", 'bomber ceiling / carpet rules unchanged')}
    until(() => bm._removed || !(bm.hp > 0), 15);
    ${C('bmdown', "bm._removed || !(bm.hp > 0)", 'the Bomber is shot down at 16,000 m')}
    // E. "near the island": the water margin is denied too; New York is not
    let mw = null;
    for (let r = NJ.bbox.r0; r <= NJ.bbox.r1 && !mw; r++) for (let c = NJ.bbox.c0 - 8; c <= NJ.bbox.c1 + 8; c++) if (NJ.inAir(c, r) && !NJ.isLand(c, r) && g.terrain[r][c] === 'water') { mw = { x: c * T + 16, y: r * T + 16 }; break; }
    ${C('margin', "mw && g.samDenied(mw.x, mw.y)", 'the water around the island belongs to the denied airspace')}
    const h3 = pin(g.createVehicle('blackhawk', hq.x, hq.y - 600)); sync();
    ${C('nyair', "!sams().some(o => g.samValidTarget(o, h3)) && g.samAirBlock(h3) === ''", 'over New York nothing is engaged or blocked')}
    let nyHit = 0; for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) if (L.land(c, r) && g.samDenied(c * T + 16, r * T + 16)) nyHit++;
    ${CX('nyland', "nyHit === 0", `'no New York land tile is inside the denied airspace (' + nyHit + ')'`)}
    g.removeEntityQuiet(h3);
    // F. no Airbase on the island
    const ab = njOpen(1, NJ.bbox.c0 + 4, gwb.exit.r - 20);
    ${C('noab', "!g.canPlaceBuildingAt('airbase', ab.x, ab.y)", 'an Airbase cannot be built inside the denied airspace')}
    // G. destroyed sites stay destroyed (save / load); with EVERY site gone the airspace opens
    const s = S0[0], name = s.name, id = s.id;
    g.killEntity(s, 'player');
    step(1);
    ${C('lost', "g.njState.samLost.includes(name) && !g.entities.some(e => e.id === id)", 'a destroyed site is removed and remembered')}
    ${C('stillShut', "g.samDenied(far.x, far.y)", 'the remaining sites still close the whole island')}
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame(data); g.paused = true;
    ${C('persist', "sams().length === S0.length - 1 && g.njState.samLost.includes(name) && !sams().some(o => o.name === name)", 'after save / load it is still destroyed (never respawned)')}
    sams().forEach(o => g.killEntity(o, 'player')); g.updateSimulation(0.05);
    const h4 = pin(g.createVehicle('blackhawk', far.x, far.y)); h4.fuel = 1e6; sync();
    ${C('open', "!g.samDenied(far.x, far.y) && g.samAirBlock(h4) === '' && g.startLanding(h4) !== false", 'with every site destroyed the airspace opens (landing allowed)')}
    // performance: the aircraft list is built once per frame
    let calls = 0; const oa = g.samAircraft.bind(g); g.samAircraft = () => { calls++; return oa(); };
    g.updateSimulation(0.05);
    ${C('cheap', "calls <= S0.length + 2", 'radar queries use a per-frame aircraft list (no entity scans per site)')}
`);

await run('6b. SAM rules: A-10, supply & track laying', `
    explore(); noZombies(); sync();
    sams().forEach(s => { s.reloadT = 1e9; });   // nothing fires during this check
    const p = njOpen(1, NJ.bbox.c0, gwb.exit.r - 6);
    // A-10 run into the airspace refused (nothing spent)
    const u = pin(g.createUnit('rifleman', hq.x + 40, hq.y + 40)); sync();
    const rec = g.createSpecialItem('airstrike'); rec.state = 'carried'; rec.holderId = u.id; u.itemIds = (u.itemIds || []).concat([rec.id]);
    g.startAirstrikeTargeting(u, rec);
    const n0 = (g.airstrikes || []).length;
    const ok = rec ? g.executeAirstrikeAt(p.x, p.y) : false;
    ${CX('a10', "rec && ok === false && (g.airstrikes || []).length === n0 && !(rec.readyAt > g.elapsedTime)", `'the A-10 never flies a run into the airspace (flare found: ' + !!rec + ')'`)}
    g.startAirstrikeTargeting(u, rec); const ok2 = g.executeAirstrikeAt(hq.x + 300, hq.y - 300);
    ${C('a10ny', "ok2 === true", 'over New York the A-10 still works')}
    // a Supply Chinook hands nothing over over the island
    const sc = pin(g.createVehicle('chinook', p.x, p.y)); sc.fuel = 1e6;
    const r1 = pin(g.createUnit('rifleman', p.x + 20, p.y)); r1.ammo = {}; sync();
    for (let i = 0; i < 3; i++) { sc.supplyPulseTimer = 0; g.updateSupplyVehicle(sc, 0.5); }
    ${C('nosupply', "!(sc.jobs || []).length", 'no supply hand-over from SAM-defended airspace')}
    // weapons: an Apache over the island never fires
    const ap = pin(g.createVehicle('apache', p.x, p.y - 40)); sync();
    ${C('nofire', "g.tryFire(ap, p.x + 100, p.y) === false", 'aircraft cannot fire inside the airspace')}
`);

await run('7. Radiation', `
    explore(); noZombies(); sync();
    ${C('prof', "NJ_RAD.unitFrac > 0 && NJ_RAD.unitFrac < RADIATION.unitFrac / 3", 'own persistent profile, much milder than an atomic zone')}
    const p = njOpen(1, NJ.bbox.c0, gwb.exit.r - 8), q = nyOpen();
    const a = pin(g.createUnit('rifleman', p.x, p.y)), b = pin(g.createUnit('rifleman', q.x, q.y));
    const v = pin(g.createVehicle('humvee', p.x + 40, p.y)); sync();
    ${C('where', "g.inNjSector(a.x, a.y) && !g.inNjSector(b.x, b.y)", 'radiation covers New Jersey land, not New York')}
    // water: the strait between the islands, and far out to sea
    const wc = gwb.deck.c0 + 2, wr = gwb.deck.r0 - 3;
    ${C('water', "g.terrain[wr][wc] === 'water' && !g.inNjSector(wc * T + 16, wr * T + 16) && !g.inNjSector(4 * T, 300 * T)", 'not over the water')}
    const hpA = a.hp, hpB = b.hp, hpV = v.hp;
    radio.length = 0;
    step(2);
    ${C('warn', "radio.filter(m => /ENTERING RADIOACTIVE TERRITORY/.test(m)).length === 1", 'one "WARNING: ENTERING RADIOACTIVE TERRITORY" message on entry')}
    // leave and come straight back: throttled
    a.x = q.x + 40; a.y = q.y; sync(); step(1); a.x = p.x; a.y = p.y; sync(); step(2);
    ${C('throttle', "radio.filter(m => /ENTERING RADIOACTIVE TERRITORY/.test(m)).length === 1", 'a quick re-entry is not re-announced')}
    step(15);
    out.lossA = hpA - a.hp; out.lossV = hpV - v.hp;
    ${CX('unit', "out.lossA > 0 && out.lossA < a.maxHp * 0.1", `'troops on the island lose health slowly (' + out.lossA.toFixed(1) + ' HP in 20 s)'`)}
    ${C('veh', "out.lossV > 0 && out.lossV < out.lossA * a.maxHp", 'vehicles too, more slowly')}
    ${C('ny', "b.hp === hpB", 'troops in New York are unaffected')}
    ${C('nospam', "radio.filter(m => /ENTERING RADIOACTIVE TERRITORY/.test(m)).length === 1", 'staying on the island never repeats the warning')}
    // visuals / card
    select(a);
    out.card = document.getElementById('selection-panel').textContent;
    ${C('card', "/RADIATION|RADIOACTIVE/.test(out.card)", 'the unit card shows the radiation exposure')}
    g.updateHUDReadouts();
    ${C('hud', "/RADIOACTIVE TERRITORY/.test(document.getElementById('rad-warn').textContent)", 'HUD line: units exposed in the radioactive territory')}
    ${C('mark', "a.radHitAt > 0", 'units get the ☢ marker (radHitAt)')}
    // aircraft aloft are not affected
    const h = pin(g.createVehicle('blackhawk', p.x, p.y - 80)); h.fuel = 1e6; sync();
    const hpH = h.hp;
    // keep SAMs out of this check
    sams().forEach(s => { s.lockId = null; s.lockT = 0; s.reloadT = 1e9; });
    step(5);
    ${C('air', "h.hp === hpH", 'aircraft in the air take no radiation')}
    // the infected get no buff from it (nothing can stack)
    const z = g.createZombie('walker', p.x + 200, p.y, false); sync(); step(2);
    ${C('nobuff', "!(z.radUntil > g.elapsedTime)", 'the infected on the island are not radiation-buffed (no stacking)')}
    // HAVOC: the shield soaks it while charged
    const m = pin(g.createUnit('rifleman', p.x - 40, p.y)); g.initHavocMarine(m, 'assault'); sync();
    const mhp = m.hp; step(10);
    out.havoc = { hp: mhp - m.hp, shield: g.havocShield(m) };
    ${C('havoc', "m.hp === mhp && g.havocShield(m) > 0", 'a HAVOC Marine loses nothing while the shield holds')}
    // a radiation death never rises as a zombie
    const ax0 = a.x, ay0 = a.y;
    const near0 = g.entities.filter(e => e.category === 'zombie' && Math.hypot(e.x - ax0, e.y - ay0) < 120).map(e => e.id);
    a.hp = 0.2; step(1);
    const risen = g.entities.filter(e => e.category === 'zombie' && Math.hypot(e.x - ax0, e.y - ay0) < 120 && !near0.includes(e.id));
    ${C('rise', "(a._removed || !g.entities.includes(a) || a.hp <= 0) && risen.length === 0", 'a radiation death does not rise as a zombie')}
    // persists through save / load (geography-based)
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame(data); g.paused = true;
    const vv = g.getEntityById(v.id), hv = vv.hp; step(5);
    ${C('persist', "vv.hp < hv", 'after save / load the island is still radioactive')}
`);

await run('8. Tactical Map & minimap', `
    noZombies(); sync();
    g.openTacticalMap();
    const box = document.getElementById('tac-show-rad');
    ${C('toggle', "box && box.checked && g.tacShowRad !== false", 'Tactical Map has a RADIATION overlay toggle (on by default)')}
    const cv = document.getElementById('tacmap-canvas'), ctx = cv.getContext('2d');
    const texts = []; const ft = ctx.fillText.bind(ctx); ctx.fillText = (t, x, y) => { texts.push(String(t)); return ft(t, x, y); };
    g.tac.cx = (NJ.bbox.c0 + NJ.bbox.c1) / 2 * T; g.tac.cy = (NJ.bbox.r0 + NJ.bbox.r1) / 2 * T; g.tac.zoom = 3;
    g.renderTacticalMap();
    ${C('outline', "texts.some(t => /NEW JERSEY SECTOR/.test(t))", 'the sector bounds & name are drawn')}
    ${C('nolab', "!texts.some(t => t === NJ.lab.name)", 'the laboratory is not shown before it is discovered')}
    // radiation layer drawn only on explored land
    ${C('radcv', "g._tacRadCv && g._tacRadCv.width === NJ.bbox.c1 - NJ.bbox.c0 + 1", 'radiation overlay layer cached per sector (1 px per tile)')}
    box.checked = false; box.dispatchEvent(new Event('change'));
    ${C('off', "g.tacShowRad === false", 'the toggle switches the overlay off')}
    g.njState.labFound = true; texts.length = 0; g.renderTacticalMap();
    ${C('lab', "texts.some(t => t === NJ.lab.name)", 'discovered landmark marker')}
    // SAM sites: only once discovered (fog memory)
    const s = sams()[0];
    const seenSam = () => g.knownStructures && g.knownStructures.has(s.id);
    ${C('samhidden', "!seenSam()", 'SAM sites are not known before they are seen')}
    for (let r = Math.floor(s.y / T) - 2; r <= Math.floor(s.y / T) + 2; r++) for (let c = Math.floor(s.x / T) - 2; c <= Math.floor(s.x / T) + 2; c++) g.fog[r][c] = 2;
    const u = pin(g.createUnit('rifleman', s.x + 150, s.y)); sync(); g.updateFogOfWar();
    g.tac.cx = s.x; g.tac.cy = s.y; texts.length = 0; g.renderTacticalMap();
    ${C('sam', "texts.some(t => /^SAM/.test(t))", 'a discovered SAM site gets a compact marker')}
    g.closeTacticalMap();
    // terrain colours for the new tile kinds
    ${C('tiles', "['oilfield', 'concrete', 'tarmac', 'milgrass'].every(k => TAC_STYLE.tiles[k])", 'Tactical Map colours for oil field / concrete / tarmac / military grass')}
    ${C('rail', "g.tacShowRail !== false && document.getElementById('tac-show-rail')", 'Railroads toggle kept')}
    g.renderMinimap && g.renderMinimap();
    ${C('mini', "!g.serializeGame().state._miniImg && !g.serializeGame().state._tacImg", 'minimap / tactical image caches are not saved')}
`);

await run('9. Save / load', `
    const h0 = g.entities.filter(e => e.category === 'hive').length, s0 = sams().length, d0 = g.entities.filter(e => e.rich).length;
    const cs0 = g.cityStructures.length;
    const txt = JSON.stringify(g.serializeGame());
    out.kb = Math.round(txt.length / 1024);
    g.restoreGame(JSON.parse(txt)); g.paused = true;
    ${C('layout', "g.layoutId === 'nyc4' && !!g.njLayout()", 'the save reloads the nyc4 world')}
    ${C('nodup', "g.entities.filter(e => e.category === 'hive').length === h0 && sams().length === s0 && g.entities.filter(e => e.rich).length === d0 && g.cityStructures.length === cs0", 'no island, hive, SAM site, deposit or building duplicated')}
    g.restoreGame(JSON.parse(txt)); g.paused = true;
    ${C('twice', "g.entities.filter(e => e.category === 'hive').length === h0 && sams().length === s0", 'loading twice duplicates nothing')}
    ${C('state', "g.njState && Array.isArray(g.njState.samLost) && g.njState.v === 1", 'njState restored')}
    ${C('mr', "g.mapReport && g.mapReport.ok", 'the reloaded map validates')}
    step(3);
`);

// section 10 for real: create a nyc3 game by overriding the default layout before deploying, save, restore the
// override, then load the save on a fresh page
{
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    const runIt = !process.env.V145_ONLY || process.env.V145_ONLY.split(',').includes('10');
    if (runIt) {
        console.log('\n10b. nyc3 save → load');
        const r = await page.evaluate(() => {
            localStorage.clear();
            const g = window.game; g.settings = Object.assign({}, DEFAULT_SETTINGS);
            const orig = window.defaultLayoutFor; window.defaultLayoutFor = () => 'nyc3';
            document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
            window.defaultLayoutFor = orig;
            const out = { lay: g.layoutId, nj: !!g.njLayout(), hives: g.entities.filter(e => e.category === 'hive').length, cols: MAP_COLS };
            const hq = g.getHqEntity(); out.hq = [hq.x, hq.y];
            const txt = JSON.stringify(g.serializeGame());
            g.restoreGame(JSON.parse(txt)); g.paused = true;
            out.lay2 = g.layoutId; out.nj2 = !!g.njLayout(); out.hives2 = g.entities.filter(e => e.category === 'hive').length;
            out.cols2 = MAP_COLS; const hq2 = g.getHqEntity(); out.hq2 = [hq2.x, hq2.y];
            out.ok = g.mapReport && g.mapReport.ok;
            for (let i = 0; i < 60; i++) g.updateSimulation(0.05);
            out.running = g.running;
            return out;
        });
        check(r.lay === 'nyc3' && !r.nj && r.hives === 7, 'a pre-update New York game (nyc3) has no New Jersey and 7 hives');
        check(r.lay2 === 'nyc3' && !r.nj2 && r.hives2 === 7 && r.cols2 === r.cols && r.hq2[0] === r.hq[0] && r.hq2[1] === r.hq[1], 'its save loads unchanged (same world, same HQ, no island duplicated)');
        check(r.running, 'and runs');
        check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    }
    await page.close();
}

await run('12. No survivors in the New Jersey Sector', `
    g.placeStartingSurvivors();   // Contracts: a new game has no survivors at the start any more — the old start is one call
    const onNj = (x, y, p = 0) => g.inNjSector(x, y, p) || g.inNjAirspace(x, y);
    const census = () => ({
        surv: g.entities.filter(e => e.category === 'survivor' && onNj(e.x, e.y)).length,
        shelters: g.entities.filter(e => e.category === 'shelter' && onNj(e.x, e.y, 2)).length,
        outposts: (g.outposts || []).filter(o => onNj(o.x, o.y, 3)).length,
        roof: (g.roofCamps || []).filter(c => onNj(c.x, c.y)).length,
        intel: (g.survivorIntel || []).filter(s => onNj(s.x, s.y, 3) || onNj(s.trueX, s.trueY, 3)).length
    });
    out.c0 = census();
    out.total = g.entities.filter(e => e.category === 'survivor').length;
    ${CX('start', "out.total > 20 && Object.values(out.c0).every(v => v === 0)", `'a new game puts no survivor, shelter, compound, rooftop camp or survivor signal on the island: ' + JSON.stringify(out.c0) + ' (' + out.total + ' survivors in New York)'`)}
    ${CX('leads', "g.survivorIntel.filter(s => !s.refType).length === 2 && g.survivorIntel.filter(s => !s.refType).every(s => L.land(Math.floor(s.trueX / T), Math.floor(s.trueY / T)))", "'the two false-lead signals still exist — on New York land: ' + JSON.stringify(g.survivorIntel.filter(s => !s.refType).map(s => [Math.floor(s.trueX / T), Math.floor(s.trueY / T)]))")}
    // roaming groups never pick the island: flee / retreat / fight destinations next to the GW bridge, threat to the east
    const land = gwb.islandEnd || gwb.entry;
    const leader = { x: land.c * T + 16, y: land.r * T + 16 };
    let bad = 0;
    for (let k = 0; k < 40; k++) { const d = g.roamAway(leader, leader.x + 300, leader.y + (k - 20) * 10, 360 + k * 20); if (d && g.inNjSector(d.x, d.y)) bad++; }
    ${CX('flee', "bad === 0", `'fleeing groups never run onto the island (' + bad + ' of 40 destinations)'`)}
    let badW = 0;
    for (let k = 0; k < 40; k++) { const g2 = { avoid: null }; const d = g.roamPickDest(g2, leader); if (d && g.inNjSector(d.x, d.y)) badW++; }
    ${C('wander', "badW === 0", 'wandering groups never pick a destination on the island')}
    // a few minutes of play: nobody of the survivor faction reaches the island on their own
    g.surgeTimer = 1e9;
    for (let i = 0; i < 2400; i++) g.updateSimulation(0.05);
    out.c1 = census();
    ${CX('later', "out.c1.surv === 0 && out.c1.roof === 0 && out.c1.outposts === 0", `'after 120 s still nobody there: ' + JSON.stringify(out.c1)`)}
    // a save from before this fix: a false lead on the island is dropped on load
    const p = njOpen(1);
    g.survivorIntel.push({ id: 99, label: 'SIGNAL OLD', x: p.x, y: p.y, radius: 180, trueX: p.x, trueY: p.y, refType: null, refId: null, status: 'unknown', flavor: 'RADIO CHATTER', fade: 0 });
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame(data); g.paused = true;
    ${C('old', "!g.survivorIntel.some(s => s.label === 'SIGNAL OLD') && g.survivorIntel.filter(s => !s.refType).length === 2", 'loading an older save drops survivor signals that pointed at the island')}
`, { keepWorld: true });

await run('11. Performance', `
    sync();
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) g.updateSimulation(0.05);
    out.ms = (performance.now() - t0) / 200;
    out.njT = NJ_RAD.check;
    ${CX('ms', "out.ms < 25", `'ms per updateSimulation with the island populated: ' + out.ms.toFixed(2)`)}
    ${C('tick', "NJ_RAD.check >= 0.5", 'radiation is checked every 0.5 s, not every frame')}
    const t1 = performance.now(); for (let i = 0; i < 20; i++) g.render(); out.renderMs = (performance.now() - t1) / 20;
    ${CX('render', "out.renderMs < 60", `'render ms per frame: ' + out.renderMs.toFixed(1)`)}
`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
