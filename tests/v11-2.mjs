// V11.2 verification (the "V12 fixes" prompt): New York bridge register (1 N / 4 W / 5 E), longer decks, bridge
// construction boundary, abandoned cars on the decks, the flare sprite, hold-R rotation (A-10 strip, Tactical Map
// LINE / COLUMN sheafs, troop formations), Tactical Map auto-framing & WASD, Q cancel, production queue cancel,
// edge scrolling removed, two starting Humvees, collector output, wall health & upgrades (+ tier-3 sprites, migration),
// wall access from either side, the mechanic's hard operating zone, the Fog of War cheat, save compatibility.
//   run:  node tests/v11-2.mjs      (after npm run build; part of npm test)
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
        document.getElementById('btn-deploy').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const see = (x, y) => { const row = g.fog[Math.floor(y / T)]; if (row) row[Math.floor(x / T)] = 2; };
        const tileAt = (x, y) => (g.terrain[Math.floor(y / T)] || [])[Math.floor(x / T)];
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const clearZone = (x, y, rad) => g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && Math.hypot(e.x - x, e.y - y) < rad).forEach(z => g.removeEntityQuiet(z));
        const drive = (e, tx, ty, secs) => { const bad = []; for (let i = 0; i < secs * 20; i++) { g.moveEntityToward(e, tx, ty, 0.05); g.frameStamp++; g.elapsedTime += 0.05; const t = tileAt(e.x, e.y); if (t === 'water' || t === 'mainland' || t === 'checkpoint') bad.push(t); if (Math.hypot(e.x - tx, e.y - ty) < 40) break; } return { dist: Math.hypot(e.x - tx, e.y - ty), bad: bad.length }; };
        const noFlares = () => { g.specialItems.filter(r => r.type === 'airstrike' || r.type === 'havoc_core').forEach(r => g.consumeItem(r)); g._flaresPlaced = true; g.havocCoresSpawned = 3; };   // V13: + the HAVOC Cores
        const pixels = (cv) => Array.from(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data).join(',');
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await run('New York bridges: register, length, construction boundary, abandoned cars, navigation, saves', {}, `
    const L = g.layout, hq = g.getHqEntity(), B = L.bridges;
    // V14 world update: new games use nyc3 (the same design at 1.5x: 240 x 264, still 1 N / 4 W / 5 E bridges)
    o['new New York games use the 1.5x layout nyc3 (240 x 264) and the map validates'] = g.layoutId === 'nyc3' && L.id === 'nyc3' && MAP_COLS === 240 && MAP_ROWS === 264 && g.mapReport && g.mapReport.ok === true;
    const n = (d) => B.filter(b => b.dir === d).length;
    o['exactly 10 bridges: 1 at the northern tip, 4 on the western shore, 5 on the eastern shore'] = B.length === 10 && n('N') === 1 && n('W') === 4 && n('E') === 5 && g.bridgeRoutes().length === 10;
    const gaps = (d) => { const rs = B.filter(b => b.dir === d).map(b => b.at).sort((a, b) => a - b); return rs.slice(1).map((r, i) => r - rs[i]); };
    o['western and eastern bridges are spread along their coastlines (every gap at least 20 tiles, not evenly spaced)'] = gaps('W').every(x => x >= 20) && gaps('E').every(x => x >= 20) && new Set(gaps('W')).size > 1 && new Set(gaps('E')).size > 1;
    const old = STD_LAYOUTS.nyc.bridges;
    o['every bridge that existed before is noticeably longer (deck at least 1.5x, the Harlem ones 2x) and no deck is shorter than 9 tiles'] = B.every(b => b.length >= 9) && B.filter(b => old.some(x => x.id === b.id)).every(b => b.length >= old.find(x => x.id === b.id).length * 1.5) && B.filter(b => b.dir !== 'N').every(b => b.length >= 12) && B.find(b => b.id === 'hamilton').length >= 12 && B.find(b => b.id === 'broadway').length >= 9;
    const t = (c, r) => (g.terrain[r] || [])[c];
    o['every bridge runs from an island road to a far-shore road ending at a blocked checkpoint, every deck tile over water is a deck'] = B.every(b => { for (let r = b.deck.r0; r <= b.deck.r1; r++) for (let c = b.deck.c0; c <= b.deck.c1; c++) if (t(c, r) !== 'bridge' || g.blockedGrid[r][c]) return false; return t(b.entry.c, b.entry.r) === 'road' && L.land(b.entry.c, b.entry.r) && t(b.exit.c, b.exit.r) === 'road' && !L.land(b.exit.c, b.exit.r) && t(b.checkpoint.c0, b.checkpoint.r0) === 'checkpoint' && g.blockedGrid[b.checkpoint.r0][b.checkpoint.c0]; });
    o['the island end of every bridge is a deck tile touching the island'] = B.every(b => b.islandEnd && t(b.islandEnd.c, b.islandEnd.r) === 'bridge' && [[1,0],[-1,0],[0,1],[0,-1]].some(([dc, dr]) => L.land(b.islandEnd.c + dc, b.islandEnd.r + dr)));
    o['the whole road network is one connected system'] = (() => { const n4 = [[1,0],[-1,0],[0,1],[0,-1]]; const seen = new Uint8Array(MAP_COLS * MAP_ROWS); let start = null; for (let r = 0; r < MAP_ROWS && !start; r++) for (let c = 0; c < MAP_COLS; c++) if (t(c, r) === 'road') { start = [c, r]; break; } const st = [start]; seen[start[1] * MAP_COLS + start[0]] = 1; let reach = 0; while (st.length) { const [c, r] = st.pop(); reach++; for (const [dc, dr] of n4) { const cc = c + dc, rr = r + dr, v = t(cc, rr); if ((v === 'road' || v === 'bridge') && !seen[rr * MAP_COLS + cc]) { seen[rr * MAP_COLS + cc] = 1; st.push([cc, rr]); } } } const total = g.terrain.reduce((a, row) => a + row.filter(v => v === 'road' || v === 'bridge').length, 0); return reach === total; })();
    // --- construction boundary on the Queensboro Bridge (E, 28 tiles: tiles 0..13 from the island may be built on)
    clearAll(); sync();
    g.infiniteResources = true; g.applyInfiniteResources();
    const qb = B.find(b => b.id === 'queensboro'), maxK = Math.floor((qb.length - 1) / 2);
    const cx = (c) => c * T + 16, cy = (r) => r * T + 16, midRow = qb.deck.r0 + 1;
    o['boundary helpers: the island half is allowed, the tile past the midpoint and the toll plaza are not'] = g.bridgeBuildAllowed(qb.deck.c0, midRow) && g.bridgeBuildAllowed(qb.deck.c0 + maxK, midRow) && !g.bridgeBuildAllowed(qb.deck.c0 + maxK + 1, midRow) && !g.bridgeBuildAllowed(qb.plaza.c0 + 2, midRow) && g.bridgeBuildAllowed(qb.entry.c, qb.entry.r) && g.bridgeBuildLimit(qb.deck.c0 + 3, midRow).maxK === maxK;
    o['a wall may be placed on the island half of the deck but not past the midpoint, nor on the toll plaza'] = g.canPlaceBuildingAt('wall', cx(qb.deck.c0 + 2), cy(midRow)) === true && g.canPlaceBuildingAt('wall', cx(qb.deck.c0 + maxK), cy(midRow)) === true && g.canPlaceBuildingAt('wall', cx(qb.deck.c0 + maxK + 1), cy(midRow)) === false && g.canPlaceBuildingAt('wall', cx(qb.plaza.c0 + 3), cy(midRow)) === false;
    const bx = (qb.deck.c0 + maxK + 1) * T;   // a 2x2 footprint centred on the midpoint line straddles it
    o['a 2x2 structure straddling the midpoint is rejected; one that stays inside the island half is accepted'] = g.canPlaceBuildingAt('barracks', bx, (midRow + 1) * T) === false && g.canPlaceBuildingAt('barracks', bx - T, (midRow + 1) * T) === true;
    const before = g.entities.filter(e => e.category === 'building').length;
    g.cheats.instantBuild = true; g.buildPlacementType = 'turret'; g.tryPlaceBuilding(cx(qb.deck.c0 + maxK + 2), cy(midRow)); g.buildPlacementType = 'wall'; g.tryPlaceBuilding(cx(qb.plaza.c0 + 4), cy(midRow));
    o['Instant Build cannot bypass the boundary (nothing is built past the midpoint)'] = g.entities.filter(e => e.category === 'building').length === before;
    g.buildPlacementType = 'wall'; g.dragBuildStart = { x: cx(qb.deck.c0 + maxK - 3), y: cy(midRow) }; g.updateDragBuildLine(cx(qb.deck.c0 + maxK + 4), cy(midRow)); g.commitDragBuildLine(false);
    const dragged = g.entities.filter(e => e.type === 'wall');
    o['a wall drag across the midpoint builds only the sections on the island half (4 of 8), none beyond'] = dragged.length === 4 && dragged.every(w => Math.floor(w.x / T) <= qb.deck.c0 + maxK);
    dragged.forEach(w => g.removeEntityQuiet(w)); g.cheats.instantBuild = false; g.buildPlacementType = null; g.dragBuildTiles = [];
    g._navCheckT = 0; g.buildNavGrid(true);
    // --- abandoned cars on the decks
    const cars = g.entities.filter(e => e.abandoned && tileAt(e.x, e.y) === 'bridge');
    o['a few abandoned cars stand on the bridge decks (8-16, varied types and angles), none on water'] = cars.length >= 8 && cars.length <= 16 && new Set(cars.map(c => c.type)).size >= 2 && new Set(cars.map(c => Math.round(c.angle * 10))).size >= 4 && g.entities.filter(e => e.abandoned).every(e => tileAt(e.x, e.y) !== 'water');
    o['every bridge still has a clear inner lane for heavy vehicles'] = B.every(b => { const horiz = b.dir !== 'N'; let clear = 0; if (horiz) { const c = b.deck.c0 + Math.floor(b.length / 2); for (let r = b.deck.r0; r <= b.deck.r1; r++) if (g.navClear[r * MAP_COLS + c]) clear++; } else { const r = b.deck.r0 + Math.floor(b.length / 2); for (let c = b.deck.c0; c <= b.deck.c1; c++) if (g.navClear[r * MAP_COLS + c]) clear++; } return clear >= 1; });
    const bb = B.find(b => b.id === 'brooklyn');
    const veh = g.createVehicle('abrams', (bb.entry.c - 3) * T + 16, bb.entry.r * T + 16); veh.fuel = veh.fuelMax = 1e9; sync();
    const vr = drive(veh, bb.exit.c * T + 8, bb.exit.r * T + 16, 120);
    o['an Abrams drives the full length of the (longer) Brooklyn Bridge past the abandoned cars to the toll plaza'] = vr.dist < 40 && vr.bad === 0 && tileAt(veh.x, veh.y) === 'road';
    const gw = B.find(b => b.id === 'gwb');
    const inf = g.createUnit('rifleman', gw.entry.c * T + 16, gw.entry.r * T + 16); sync();
    const ir = drive(inf, gw.exit.c * T + 24, gw.exit.r * T + 16, 120);
    o['infantry walks the full George Washington Bridge to New Jersey'] = ir.dist < 60 && ir.bad === 0;
    const hl = B.find(b => b.id === 'holland');
    const z = g.createZombie('walker', hl.entry.c * T + 16, hl.entry.r * T + 16); sync();
    const zr = drive(z, hl.exit.c * T + 24, hl.exit.r * T + 16, 160);
    o['a zombie crosses one of the new western bridges (Holland Crossing) under normal pathfinding'] = zr.dist < 60 && zr.bad === 0;
    // --- saves: no duplicated cars, the old nyc layout still loads for its saves
    const nCars = g.entities.filter(e => e.abandoned).length, nEnt = g.entities.length;
    g.openHome('saves'); o['the game saves'] = g.saveToSlot('slot1', false) === true;
    o['loading keeps the layout, the bridges and every abandoned car exactly once'] = g.loadFromSlot('slot1') === true && g.layoutId === 'nyc3' && MAP_COLS === 240 && g.layout.bridges.length === 10 && g.entities.filter(e => e.abandoned).length === nCars && Math.abs(g.entities.length - nEnt) < 3 && g.mapReport.ok;
    g.saveToSlot('slot2', false);
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot2'))); const data = JSON.parse(raw.data);
    data.state.layoutId = 'nyc'; raw.data = JSON.stringify(data); raw.len = raw.data.length; localStorage.setItem(g.saveKey('slot2'), JSON.stringify(raw));
    o['a V11.1 New York save still loads onto its own 128 x 176 island with its 10 original bridges'] = g.loadFromSlot('slot2') === true && g.layoutId === 'nyc' && MAP_COLS === 128 && g.layout.bridges.length === 10 && g.layout.bridges.some(b => b.id === 'macombs');
    g.closeHome();
    return o;`);

await run('Flare sprite, hold-R rotation: A-10 strip, troop formations, Q cancel, edge scrolling', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 1800); noFlares(); sync();
    // --- section 2: the flare looks nothing like the radio
    const fl = g.itemSprite('airstrike'), rd = g.itemSprite('radio');
    o['the A-10 flare has its own 16x16 sprite, different from the Radio'] = fl.width === 16 && fl.height === 16 && rd.width === 16 && pixels(fl) !== pixels(rd);
    o['the flare is red / orange, the radio olive (distinct colours)'] = (() => { const d = fl.getContext('2d').getImageData(0, 0, 16, 16).data; let red = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] > 180 && d[i + 1] < 120) red++; return red >= 10; })();
    // --- section 3.2: airstrike rotation
    const u = g.createUnit('rifleman', hq.x - 200, hq.y - 100); const rec = g.createSpecialItem('airstrike'); rec.state = 'carried'; rec.holderId = u.id; u.itemIds = [rec.id]; sync();
    g.selectedIds.clear(); g.selectedIds.add(u.id);
    o['A-10 targeting starts with the default heading (no rotation chosen)'] = g.startAirstrikeTargeting(u, rec) === true && g.targetingMode === 'airstrike' && g._airstrikeAngle === null;
    g.mouseWorld.x = u.x + 300; g.mouseWorld.y = u.y + 40;
    const defAngle = g.airstrikeHeading(u, g.mouseWorld.x, g.mouseWorld.y);
    o['without R the preview heading is the carrier\\'s line through the cursor'] = Math.abs(defAngle - Math.atan2(40, 300)) < 1e-9;
    o['holding R enters Rotation Mode anchored on the cursor'] = g.beginRotation() === true && g.rotationActive() && g.rot.kind === 'airstrike' && g.rot.anchor.x === u.x + 300 && g.rot.anchor.y === u.y + 40;
    g.mouseWorld.x = g.rot.anchor.x; g.mouseWorld.y = g.rot.anchor.y + 150; g.updateRotation();
    o['moving the mouse while R is held turns the strip to face the cursor (full circle)'] = Math.abs(g._airstrikeAngle - Math.PI / 2) < 1e-9 && (g.mouseWorld.x = g.rot.anchor.x - 120, g.mouseWorld.y = g.rot.anchor.y, g.updateRotation(), Math.abs(Math.abs(g._airstrikeAngle) - Math.PI) < 1e-9);
    const anchor = Object.assign({}, g.rot.anchor);
    o['releasing R keeps the chosen heading and the anchor stays where it was'] = g.endRotation() === false && !g.rotationActive() && Math.abs(Math.abs(g._airstrikeAngle) - Math.PI) < 1e-9 && g.rotationPoint(1, 2).x === 1;
    g.mouseWorld.x = anchor.x + 500; g.mouseWorld.y = anchor.y - 300;
    o['moving the mouse afterwards repositions but does not change the heading'] = Math.abs(Math.abs(g.airstrikeHeading(u, g.mouseWorld.x, g.mouseWorld.y)) - Math.PI) < 1e-9;
    const len0 = AIRSTRIKE.length, w0 = AIRSTRIKE.width, dmg0 = AIRSTRIKE.damage;
    g.executeTargetingClick(anchor.x, anchor.y, false);
    const s = g.airstrikes[0];
    o['the confirmed gun run follows the selected direction exactly, at the designated point (V11.4: the flare is kept, on cooldown)'] = !!s && Math.abs(Math.abs(s.a) - Math.PI) < 1e-9 && s.x === anchor.x && s.y === anchor.y && g.targetingMode === null && g._airstrikeAngle === null && g.specialItems.includes(rec) && g.airstrikeCooldown(rec) > 0 && g.airstrikes.length === 1;
    o['strip size and range are unchanged (460 x 64); damage is the V11.4 value (116 = 2 x 58)'] = len0 === 460 && w0 === 64 && dmg0 === 116 && AIRSTRIKE.length === len0;
    g.airstrikes = [];
    // --- section 3.4: formation rotation
    const squad = [0, 1, 2, 3].map(i => g.createUnit('rifleman', hq.x - 300 + i * 30, hq.y + 200)); sync();
    g.selectedIds.clear(); squad.forEach(q => g.selectedIds.add(q.id));
    g.setFormation('line');
    const dest = { x: hq.x + 100, y: hq.y + 200 };
    g.mouseWorld.x = dest.x; g.mouseWorld.y = dest.y;
    o['with a squad selected, holding R opens a formation preview anchored on the cursor'] = g.beginRotation() === true && g.rot.kind === 'formation' && !!g.formPreview && g.formPreview.x === dest.x && g.formPreview.y === dest.y && g.formPreview.facing === null;
    g.mouseWorld.x = dest.x; g.mouseWorld.y = dest.y - 200; g.updateRotation();
    o['the mouse sets the facing (here: north) while the centre stays fixed'] = Math.abs(g.formPreview.facing + Math.PI / 2) < 1e-9 && g.formPreview.x === dest.x && g.formPreview.y === dest.y;
    g.endRotation();
    const slotsRot = g.formationPreviewSlots(), slotsDef = g.computeFormationPositions(squad, dest.x, dest.y);
    o['a rotated LINE lays the units out differently from the default heading, keeping their spacing'] = slotsRot.length === 4 && slotsRot.some((p, i) => Math.hypot(p.x - slotsDef[i].x, p.y - slotsDef[i].y) > 10) && slotsRot.every((p, i) => slotsRot.every((q, j) => i === j || Math.hypot(p.x - q.x, p.y - q.y) >= 12));
    o['a north-facing line runs east-west (ranks side by side across the facing, at most one rank deep)'] = Math.max(...slotsRot.map(p => p.x)) - Math.min(...slotsRot.map(p => p.x)) > 50 && Math.max(...slotsRot.map(p => p.y)) - Math.min(...slotsRot.map(p => p.y)) <= 30;
    g.confirmFormationPreview(dest.x, dest.y, false);
    o['clicking confirms: every unit gets its own slot of the rotated formation as a move order and the preview closes'] = squad.every((q, i) => q.state === 'move' && q.targetPos && Math.abs(q.targetPos.x - slotsRot[i].x) < 1e-6 && Math.abs(q.targetPos.y - slotsRot[i].y) < 1e-6) && g.formPreview === null;
    // (V11.3: the Column formation was removed — a rotated LINE replaces it; setFormation('column') falls back to LINE)
    g.setFormation('column');
    g.mouseWorld.x = dest.x; g.mouseWorld.y = dest.y; g.beginRotation(); g.mouseWorld.x = dest.x + 200; g.mouseWorld.y = dest.y; g.updateRotation(); g.endRotation();
    const col = g.formationPreviewSlots();
    o['a LINE facing east (the old COLUMN use case) can be rotated too: 3 abreast across the y axis + 1 behind (one 28 px rank deep along x)'] = g.activeFormation === 'line' && col.length === 4 && Math.max(...col.map(p => p.x)) - Math.min(...col.map(p => p.x)) <= 30 && Math.max(...col.map(p => p.y)) - Math.min(...col.map(p => p.y)) > 50;
    // Shift keeps the queue: the pending move orders stay, the confirmed formation move is appended
    g.confirmFormationPreview(dest.x + 300, dest.y, true);
    o['Shift-confirming appends the formation move to each unit\\'s queue (existing orders kept) and keeps the preview'] = squad.every(q => q.state === 'move' && q.orders.length === 1 && q.orders[0].kind === 'move') && !!g.formPreview;
    o['a quick R tap with no mouse movement is not a rotation (falls back to the ordinary hotkey)'] = (() => { g.formPreview = null; g.mouseWorld.x = dest.x; g.mouseWorld.y = dest.y; const b = g.beginRotation(); const tap = g.endRotation(); return b === true && tap === true && g.formPreview === null; })();
    // --- section 6: Q cancels the active action only
    g.buildPlacementType = 'wall'; const scrap0 = g.scrap, nb = g.entities.filter(e => e.category === 'building').length;
    o['Q closes wall placement: no wall built, no resources spent'] = g.cancelActiveAction() === true && g.buildPlacementType === null && g.scrap === scrap0 && g.entities.filter(e => e.category === 'building').length === nb;
    const rec2 = g.createSpecialItem('airstrike'); rec2.state = 'carried'; rec2.holderId = u.id; u.itemIds = [rec2.id]; g.startAirstrikeTargeting(u, rec2);
    g.mouseWorld.x = u.x + 200; g.mouseWorld.y = u.y; g.beginRotation();
    o['Q cancels airstrike targeting mid-rotation: the flare is not consumed, no strike is launched'] = g.cancelActiveAction() === true && g.targetingMode === null && !g.rotationActive() && g.specialItems.includes(rec2) && g.airstrikes.length === 0 && g._airstrikeAngle === null;
    g.mouseWorld.x = dest.x; g.mouseWorld.y = dest.y; g.beginRotation(); g.mouseWorld.y -= 50; g.updateRotation(); g.endRotation();
    o['Q discards a formation preview without touching the units\\' existing orders'] = !!g.formPreview && g.cancelActiveAction() === true && g.formPreview === null && squad.every(q => q.state === 'move' && q.orders.length === 1);
    o['with nothing pending Q releases the selection only (V11.4) — completed orders and queues stay; with nothing selected it does nothing'] = (() => { const keep = [...g.selectedIds]; const a = g.cancelActiveAction() === true && g.selectedIds.size === 0 && squad.every(q => q.state === 'move' && q.orders.length === 1); const b = g.cancelActiveAction() === false && squad.every(q => q.state === 'move' && q.orders.length === 1); keep.forEach(id => g.selectedIds.add(id)); g.updateSelectionUI(); return keep.length > 0 && a && b; })();
    // --- section 8: no edge scrolling
    g.cam.x = 2000; g.cam.y = 2000; g.keys = {};
    g.mouseScreen.x = 2; g.mouseScreen.y = 300; g.updateCamera(0.1);
    g.mouseScreen.x = g.canvas.width - 2; g.mouseScreen.y = g.canvas.height - 2; g.updateCamera(0.1);
    o['the camera stays put when the cursor touches the screen edges'] = g.cam.x === 2000 && g.cam.y === 2000;
    g.keys.KeyD = true; g.updateCamera(0.1); g.keys.KeyD = false; g.keys.ArrowUp = true; g.updateCamera(0.1); g.keys = {};
    o['keyboard camera movement (WASD / arrows) still works'] = g.cam.x > 2000 && g.cam.y < 2000;
    return o;`);

await run('Tactical Map: LINE / COLUMN rotation with radio validation, auto-framing of the discovered area, WASD camera', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2000); noFlares(); sync();
    g.infiniteResources = true; g.applyInfiniteResources();
    const arties = [0, 1, 2].map(i => g.createBuilding('artillery', hq.x - 260 + i * 80, hq.y + 150, true));
    const op = g.createUnit('rifleman', hq.x + 40, hq.y - 420); const rr = g.createSpecialItem('radio'); rr.state = 'carried'; rr.holderId = op.id; rr.equipped = true; op.itemIds = [rr.id]; sync();
    g.updateFogOfWar();
    const tx = op.x, ty = op.y - 40;
    // framing: only a block around the HQ is explored
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 0;
    const hc = Math.floor(hq.x / TILE_SIZE), hr = Math.floor(hq.y / TILE_SIZE);
    for (let r = hr - 20; r <= hr + 8; r++) for (let c = hc - 14; c <= hc + 14; c++) g.fog[r][c] = 1;
    g.openTacticalMap(); g.renderTacticalMap();
    const cv = document.getElementById('tacmap-canvas');
    const fullFit = Math.min(cv.width / (MAP_COLS + 10), cv.height / (MAP_ROWS + 10));
    o['the map opens framed on the discovered area: zoomed well past the whole-map fit and centred on it'] = g.tacOpen && g.tac.zoom > fullFit * 2 && Math.abs(g.tac.cx - (hc + 0.5) * TILE_SIZE) < 2 * TILE_SIZE && Math.abs(g.tac.cy - (hr - 5.5) * TILE_SIZE) < 2 * TILE_SIZE;
    o['padding: the discovered block fits inside the view with room around it'] = (() => { const a = g.tacW2S((hc - 14) * TILE_SIZE, (hr - 20) * TILE_SIZE), b = g.tacW2S((hc + 15) * TILE_SIZE, (hr + 9) * TILE_SIZE); return a.x > 0 && a.y > 0 && b.x < cv.width && b.y < cv.height; })();
    const z0 = g.tac.zoom;
    g.tac.zoom = z0 * 1.5; g.renderTacticalMap();
    o['manual zoom is not overridden while the map stays open'] = Math.abs(g.tac.zoom - z0 * 1.5) < 1e-9;
    // WASD camera
    const cx0 = g.tac.cx, cy0 = g.tac.cy, camX = g.cam.x;
    g.tacKeys = { KeyD: true, KeyW: true }; g._tacKeyT = performance.now() - 100; g.renderTacticalMap();
    o['W/A/S/D move the Tactical Map camera (D right, W up) and leave the main camera alone'] = g.tac.cx > cx0 && g.tac.cy < cy0 && g.cam.x === camX;
    g.keys.KeyW = true; g.updateCamera(0.1);
    o['while the map is open the main camera ignores WASD'] = g.cam.x === camX;
    g.keys = {}; g.tacKeys = {};
    // LINE sheaf rotation
    explore();
    g.tacSelectGroup('artillery'); g.tacSetMode('arty_salvo'); g.tacSetPattern('line');
    g.tacDesignate(tx, ty);
    let p = g._tacPending;
    o['a LINE sheaf of three batteries is designated and validated (radio coverage at the centre, all can fire)'] = !!p && p.items.length === 3 && p.ok && p.items.every(i => i.chk.ok) && p.pattern === 'line';
    const before = p.items.map(i => [i.ax, i.ay]);
    o['R enters Rotation Mode on the pending target'] = g.beginRotation() === true && g.rot.kind === 'tac' && g.rot.anchor.x === tx && g.rot.anchor.y === ty;
    g._tacHover = { x: tx, y: ty + 300 }; g.updateRotation();
    p = g._tacPending;
    o['moving the mouse turns the line to run through the cursor (now north-south), centre unchanged, every aim point re-validated'] = p.items.every(i => Math.abs(i.ax - tx) < 1e-6) && Math.max(...p.items.map(i => i.ay)) - Math.min(...p.items.map(i => i.ay)) > 100 && p.items.some((i, k) => Math.hypot(i.ax - before[k][0], i.ay - before[k][1]) > 10) && p.x === tx && p.y === ty && p.items.every(i => i.chk.ok);
    g.endRotation();
    const ang = g._tacLineAngle;
    g._tacHover = { x: tx + 500, y: ty - 500 };
    o['releasing R keeps the orientation; the cursor no longer rotates it'] = !g.rotationActive() && typeof ang === 'number' && g._tacLineAngle === ang;
    const aims = g._tacPending.items.map(i => [i.ax, i.ay]);
    g.tacConfirm();
    const ms = g.fireMissions.filter(m => m.weaponType === 'artillery');
    o['CONFIRM creates one mission per battery at the rotated aim points'] = ms.length === 3 && ms.every(m => aims.some(([x, y]) => Math.abs(m.x - x) < 1e-6 && Math.abs(m.y - y) < 1e-6)) && g._tacPending === null && g._tacLineAngle === null;
    // validation still gates the rotated sheaf: a target outside radio coverage is refused
    g.tacDesignate(hq.x - 1400, hq.y - 1400);
    o['a LINE sheaf outside radio coverage is still invalid'] = !!g._tacPending && g._tacPending.ok === false;
    o['Q cancels the pending designation on the Tactical Map'] = g.cancelActiveAction() === true && g._tacPending === null;
    g.closeTacticalMap();
    o['closing the map releases its keys'] = g.tacOpen === false && Object.values(g.tacKeys || {}).every(v => !v);
    return o;`);

await run('Production queue cancel, two Humvees, collector output', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 1800); noFlares(); sync();
    // --- section 9.1
    const hv = g.entities.filter(e => e.type === 'humvee' && e.faction === 'player');
    o['a new game starts with two Humvees'] = hv.length === 2;
    o['they do not overlap, stand on open ground near the HQ and are controllable player vehicles'] = Math.hypot(hv[0].x - hv[1].x, hv[0].y - hv[1].y) >= hv[0].radius + hv[1].radius && hv.every(v => g.isTileOpen(Math.floor(v.x / TILE_SIZE), Math.floor(v.y / TILE_SIZE)) && Math.hypot(v.x - hq.x, v.y - hq.y) < 260 && v.state === 'idle' && g.selectedIds.has(v.id));
    o['Humvee statistics are unchanged'] = hv.every(v => v.maxHp === VEHICLE_DEFS.humvee.hp && v.damage === VEHICLE_DEFS.humvee.damage && v.speed === VEHICLE_DEFS.humvee.speed && v.capacity === VEHICLE_DEFS.humvee.capacity);
    o['the rest of the starting force is as before (engineer, 2 riflemen, shotgunner, supply truck)'] = g.entities.filter(e => e.type === 'engineer').length === 1 && g.entities.filter(e => e.type === 'rifleman').length === 2 && g.entities.filter(e => e.type === 'shotgunner').length === 1 && g.entities.filter(e => e.type === 'supplytruck').length === 1;
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1'); g.closeHome();
    o['loading a save does not duplicate the Humvees'] = g.entities.filter(e => e.type === 'humvee' && e.faction === 'player').length === 2;
    // --- section 9.2
    const col = g.entities.find(e => e.type === 'collector');
    o['collectors produce 1.5x their depot yield (no rescued mechanics yet)'] = Math.abs(g.getCollectorYieldMult() - 1.5) < 1e-9 && COLLECTOR_YIELD_MULT === 1.5;
    clearZone(hq.x, hq.y, 3000);
    const s0 = g.scrap, f0 = g.fuel; col.harvestTimer = 4.99; g.updateBuilding(col, 0.05);
    o['one harvest tick adds the boosted amount (not unlimited)'] = g.scrap - s0 === Math.round(col.scrapRate * 1.5) && g.fuel - f0 === Math.round(col.fuelRate * 1.5) && g.scrap < 100000;
    g.rescued.mechanic = 2;
    o['rescued mechanics still stack on top'] = Math.abs(g.getCollectorYieldMult() - 1.5 * 1.2) < 1e-9;
    g.rescued.mechanic = 0;
    // --- section 7
    g.scrap = 5000; g.fuel = 2000; g.cheats.infinitePop = true; g.recalcPopulation();
    const b = g.createBuilding('barracks', hq.x + 200, hq.y - 180, true); sync();
    const sc = g.scrap;
    g.queueUnitProduction(b, 'rifleman'); g.queueUnitProduction(b, 'medic'); g.queueUnitProduction(b, 'shotgunner');
    const cost = UNIT_DEFS.rifleman.scrap + UNIT_DEFS.medic.scrap + UNIT_DEFS.shotgunner.scrap;
    o['queueing three troops charges their price up front'] = b.queue.length === 3 && sc - g.scrap === cost;
    g.selectedIds.clear(); g.selectedIds.add(b.id); g.updateSelectionUI();
    o['the panel lists every pending order with a cancel button'] = document.getElementById('queue-list').style.display === 'flex' && document.querySelectorAll('#queue-list .q-chip').length === 3 && document.querySelectorAll('#queue-list .q-x').length === 3;
    const sc2 = g.scrap;
    o['cancelling the middle order refunds exactly its price and keeps the others in order'] = g.cancelQueuedProduction(b, 1) === true && b.queue.length === 2 && g.scrap - sc2 === UNIT_DEFS.medic.scrap && b.queue[0].unitType === 'rifleman' && b.queue[1].unitType === 'shotgunner';
    b.queue[0].progress = 3;
    const sc3 = g.scrap;
    o['cancelling the unit in production refunds it and the next order starts from scratch'] = g.cancelQueuedProduction(b, 0) === true && b.queue.length === 1 && g.scrap - sc3 === UNIT_DEFS.rifleman.scrap && b.queue[0].unitType === 'shotgunner' && b.queue[0].progress === 0;
    o['an invalid index cancels nothing and refunds nothing'] = g.cancelQueuedProduction(b, 5) === false && g.cancelQueuedProduction(b, -1) === false && g.scrap === sc3 + UNIT_DEFS.rifleman.scrap;
    const nUnits = g.entities.filter(e => e.category === 'unit').length;
    step(UNIT_DEFS.shotgunner.buildTime + 2);
    o['the remaining order is produced normally (no cancelled unit ever appears)'] = b.queue.length === 0 && g.entities.filter(e => e.category === 'unit').length === nUnits + 1 && !g.entities.some(e => e.type === 'medic');
    document.getElementById('queue-list').innerHTML = ''; g.selectedIds.clear(); g.selectedIds.add(b.id); g.updateSelectionUI();
    o['an empty queue shows no chips'] = document.getElementById('queue-list').style.display === 'none';
    g.setCheat('instantProduction', true);
    const nv = g.entities.filter(e => e.type === 'sniper').length;
    g.queueUnitProduction(b, 'rifleman');
    o['Instant Troop Production is unaffected (the order completes at once, nothing to cancel)'] = b.queue.length === 0 && g.entities.filter(e => e.type === 'rifleman').length >= 3;
    g.setCheat('instantProduction', false);
    o['population accounting is correct after cancellations'] = (g.recalcPopulation(), g.popUsed === g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle')).reduce((a, e) => a + (e.category === 'unit' ? UNIT_DEFS[e.type].pop : VEHICLE_DEFS[e.type].pop), 0));
    return o;`);

await run('Walls: 5x health, three upgrades, tier-3 sprites, migration, access from either side', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2000); noFlares(); sync();
    g.scrap = 100000; g.fuel = 100000;
    o['base wall health is 5x the V10 value (2200), build time and cost unchanged'] = BUILDING_DEFS.wall.hp === 2200 && BUILDING_DEFS.wall.buildTime === 3 && BUILDING_DEFS.wall.scrap === 30 && BUILDING_DEFS.gate.hp === 3200;   // (V11.3: gates got the same 5x)
    const y = Math.floor((hq.y - 200) / TILE_SIZE) * TILE_SIZE + 16, x0 = Math.floor(hq.x / TILE_SIZE) * TILE_SIZE + 16;   // tile centres, as placement snaps them
    const run = [-2, -1, 0, 1, 2].map(k => g.createBuilding('wall', x0 + k * 32, y, true)); run.forEach(w => { w.orient = 'h'; }); sync(); g._navCheckT = 0; g.buildNavGrid(true);
    const w = run[2];
    o['a new finished section has 2200 HP at tier 0'] = w.maxHp === 2200 && w.hp === 2200 && w.tier === 0;
    o['an engineer still builds a wall blueprint in 3 s of work'] = (() => { const bp = g.createBuilding('wall', hq.x + 300, y + 200, true); g.startConstruction(bp); const ok = bp.buildTime === 3 && bp.underConstruction === true; g.removeEntityQuiet(bp); return ok; })();
    w.hp = 1100;   // 50% damaged
    const s0 = g.scrap;
    o['upgrade 1 doubles max HP to 4400, costs its price and keeps the damage proportion (50% -> 2200/4400)'] = g.upgradeWalls([w]) === 1 && w.tier === 1 && w.maxHp === 4400 && w.hp === 2200 && s0 - g.scrap === WALL_UPGRADES[0].scrap;
    o['upgrade 2 doubles again (8800) and still uses the original sprites'] = g.upgradeWalls([w]) === 1 && w.tier === 2 && w.maxHp === 8800 && w.hp === 4400;
    const f0 = g.fuel;
    o['upgrade 3 doubles again (17600 = 40 x the V10 wall) and costs fuel too'] = g.upgradeWalls([w]) === 1 && w.tier === 3 && w.maxHp === 17600 && w.hp === 8800 && f0 - g.fuel === WALL_UPGRADES[2].fuel;
    const s3 = g.scrap;
    o['a fourth upgrade is refused: tiers are sequential and capped at 3'] = g.upgradeWalls([w]) === 0 && w.tier === 3 && g.scrap === s3;
    o['current health never exceeds the maximum'] = run.every(x => x.hp <= x.maxHp);
    o['upgrading several selected sections advances each by one tier (lowest first), paying per section'] = (() => { const s = g.scrap; const n = g.upgradeWalls([run[0], run[1]]); return n === 2 && run[0].tier === 1 && run[1].tier === 1 && s - g.scrap === 2 * WALL_UPGRADES[0].scrap; })();
    o['the command grid offers UPGRADE WALL [U] for a wall selection'] = (() => { g.selectedIds.clear(); g.selectedIds.add(run[0].id); g.updateCommandGrid(); const btn = document.querySelector('.cmd-btn[data-hotkey="U"]'); return !!btn && btn.textContent.includes('UPGRADE WALL'); })();
    o['insufficient resources refuse the upgrade without changing the wall'] = (() => { g.scrap = 0; const r = g.upgradeWalls([run[3]]); g.scrap = 100000; return r === 0 && run[3].tier === 0; })();
    // sprites
    o['every wall mask (16) and both lone orientations have a tier-3 armoured sprite of the same size'] = !!(SpriteBank.wall_mask_t3 && [...Array(16).keys()].every(m => SpriteBank.wall_mask_t3[m] && SpriteBank.wall_mask_t3[m].width === 32 && SpriteBank.wall_mask_t3[m].height === 32) && SpriteBank.wall_lone_h_t3 && SpriteBank.wall_lone_v_t3 && SpriteBank.wall_lone_v_t3.width === 32);
    o['tier-3 pieces look different from the original pieces for every mask'] = [...Array(16).keys()].every(m => pixels(SpriteBank.wall_mask_t3[m]) !== pixels(SpriteBank.wall_mask[m]));
    o['tier-3 runs stay inside the 32 px tile and reach both tile edges along the run (no gaps at the joins)'] = (() => { const d = SpriteBank.wall_mask_t3[10].getContext('2d').getImageData(0, 0, 32, 32).data; const a = (x, y) => d[(y * 32 + x) * 4 + 3]; return a(0, 16) > 0 && a(31, 16) > 0 && a(16, 1) === 0 && a(16, 30) === 0; })();
    g.cam.x = hq.x - 400; g.cam.y = y - 300; g.render();
    o['walls of mixed tiers render'] = true;
    // save / load keeps tiers and health
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1'); g.closeHome();
    const w2 = g.entities.find(e => e.id === w.id);
    o['saved walls keep tier and health'] = !!w2 && w2.tier === 3 && w2.maxHp === 17600 && w2.hp === 8800 && g.entities.find(e => e.id === run[0].id).tier === 1;
    // old save: a 440 HP wall without a tier
    const legacy = { id: 99999, category: 'building', faction: 'player', type: 'wall', x: 100, y: 100, hp: 220, maxHp: 440, occupants: [], mountedTurret: null, orient: 'h' };
    g.migrateLoadedEntities([legacy]);
    o['a pre-V11.2 wall loads as tier 0 with 2200 max HP, its damage proportion kept (220/440 -> 1100/2200)'] = legacy.tier === 0 && legacy.maxHp === 2200 && legacy.hp === 1100;
    // --- section 10: access from either side
    clearZone(hq.x, hq.y, 2000); sync();
    const wallRun = g.entities.filter(e => e.type === 'wall' && e.category === 'building' && e.faction === 'player');   // (bandit barricades are type 'wall' too)
    const mid = wallRun.find(e => e.id === w.id), east = wallRun.reduce((a, b) => b.x > a.x ? b : a);
    const north = g.createUnit('rifleman', mid.x, mid.y - 90), south = g.createUnit('rifleman', mid.x + 4, mid.y + 90); sync(); g.updateFogOfWar();
    g.selectedIds.clear(); g.selectedIds.add(north.id); g.selectedIds.add(south.id);
    g.issueRightClickOrder(mid.x, mid.y, false);
    o['right-clicking the section from both sides gives both soldiers a mount order'] = north.state === 'mount' && south.state === 'mount';
    const a0 = g.pickWallAccess(mid, g.wallAccessPoints(mid, north), north), a1 = g.pickWallAccess(mid, g.wallAccessPoints(mid, south), south);
    o['each soldier climbs from its own side of the barrier (north from the north tile, south from the south tile)'] = a0.y < mid.y && a1.y > mid.y;
    const trail = { north: [], south: [] };
    for (let i = 0; i < 300 && !(north.onWall && south.onWall); i++) { g.updateSimulation(0.05); if (!north.onWall) trail.north.push([north.x, north.y]); if (!south.onWall) trail.south.push([south.x, south.y]); }
    o['both reach the top of the wall'] = north.onWall === mid.id && south.onWall === mid.id;
    o['neither soldier passed through the barrier: the northern one stayed north until it climbed, the southern one south'] = trail.north.every(([x, yy]) => yy < mid.y - 10) && trail.south.every(([x, yy]) => yy > mid.y + 10);
    o['both climbed within a few seconds (no detour around the run)'] = trail.north.length < 120 && trail.south.length < 120;
    const diag = g.createUnit('rifleman', east.x + 120, east.y - 100); sync(); g.updateFogOfWar();
    g.selectedIds.clear(); g.selectedIds.add(diag.id); g.issueRightClickOrder(east.x, east.y, false);
    for (let i = 0; i < 300 && !diag.onWall; i++) g.updateSimulation(0.05);
    o['a soldier approaching the end section diagonally mounts it too'] = diag.onWall === east.id;
    o['mounted soldiers get the elevated vision bonus and can be ordered down again'] = g.entityVision(north) > north.vision && (g.issueOrders([north], { kind: 'move', x: mid.x, y: mid.y - 120 }, false), north.onWall === null);
    return o;`);

await run('Mechanic operating zone is a hard boundary', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2200); noFlares(); sync();
    const zx1 = hq.x - 400, zy1 = hq.y - 320, zx2 = hq.x - 80, zy2 = hq.y - 100;   // open plaza west of the HQ
    const mech = g.createUnit('mechanic', (zx1 + zx2) / 2, (zy1 + zy2) / 2); sync();
    g.setDeliveryZone(mech, { x1: zx1, y1: zy1, x2: zx2, y2: zy2 }, true);
    o['a mechanic standing inside its new zone is locked into it'] = mech._zoneLocked === true && !!mech._bnd && g.inZone(mech.zone, mech.x, mech.y);
    const inside = g.createVehicle('humvee', zx2 - 40, zy1 + 40); inside.hp = inside.maxHp * 0.5;
    const outside = g.createVehicle('humvee', zx2 + 120, zy1 + 40); outside.hp = outside.maxHp * 0.3;   // more damaged, nearer the edge, but outside
    sync();
    let left = 0, repairedOutside = false;
    for (let i = 0; i < 400; i++) { g.updateSimulation(0.05); if (!g.inZone(mech.zone, mech.x, mech.y)) left++; if (mech.state === 'repair' && mech.targetId === outside.id) repairedOutside = true; }
    o['it repairs the damaged vehicle inside the zone and ignores the one outside'] = inside.hp > inside.maxHp * 0.5 && !repairedOutside && outside.hp === outside.maxHp * 0.3;
    o['it never left the zone while working'] = left === 0;
    g.selectedIds.clear(); g.selectedIds.add(mech.id);
    g.issueRightClickOrder(zx2 + 300, zy1 + 40, false);
    o['a direct move order outside the zone is refused (the mechanic stays idle inside)'] = mech.state !== 'move' && g.inZone(mech.zone, mech.x, mech.y);
    g.issueOrders([mech], { kind: 'move', x: zx1 + 40, y: zy2 - 40 }, false);
    g.issueOrders([mech], { kind: 'move', x: zx2 + 300, y: zy2 + 300 }, true);
    o['an order inside the zone is accepted; a Shift-queued one outside waits in the queue'] = mech.state === 'move' && mech.orders.length === 1;
    let leftQ = 0;
    for (let i = 0; i < 400; i++) { g.updateSimulation(0.05); if (!g.inZone(mech.zone, mech.x, mech.y)) leftQ++; }
    o['when the queue reaches the outside order it is rejected — the mechanic stayed inside throughout'] = leftQ === 0 && mech.orders.length === 0 && g.inZone(mech.zone, mech.x, mech.y);
    o['right-clicking a damaged vehicle outside the zone is refused too'] = (g.issueRightClickOrder(outside.x, outside.y, false), mech.state !== 'repair' || mech.targetId !== outside.id);
    o['routes never leave the zone: a path to a point outside is refused by the bounded pathfinder'] = (() => { const p = g.navFindPath(mech, mech.x, mech.y, zx2 + 300, zy1 + 40, 4000); return !p || p.every(([x, yy]) => g.inZone(mech.zone, x, yy)); })();
    // the zone is moved elsewhere: the mechanic walks in, then locks
    const nz = { x1: hq.x + 120, y1: hq.y - 300, x2: hq.x + 360, y2: hq.y - 120 };
    g.setDeliveryZone(mech, nz, true);
    o['after the zone moves away the lock releases so the mechanic can travel to it'] = mech._zoneLocked === false && mech._bnd === null;
    for (let i = 0; i < 600 && !mech._zoneLocked; i++) g.updateSimulation(0.05);
    o['it walks into the new zone and locks in again (no teleport: it moved at walking speed)'] = mech._zoneLocked === true && g.inZone(mech.zone, mech.x, mech.y);
    g.clearDeliveryZone(mech);
    o['clearing the zone removes the restriction'] = !mech._bnd && !mech._zoneLocked && (g.issueOrders([mech], { kind: 'move', x: hq.x, y: hq.y + 150 }, false), mech.state === 'move');
    return o;`);

await run('Fog of War cheat & cheat menu', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 1200); noFlares(); sync();
    o['the Cheat Menu has a Fog of War row next to the existing cheats'] = CHEAT_DEFS.some(d => d.key === 'noFog') && CHEAT_DEFS.some(d => d.key === 'infiniteResources') && CHEAT_DEFS.some(d => d.key === 'instantBuild') && CHEAT_DEFS.some(d => d.key === 'instantProduction') && CHEAT_DEFS.some(d => d.key === 'infinitePop');
    g.toggleCheatMenu(true);
    const tg = document.querySelector('.cheat-toggle[data-cheat="noFog"]');
    o['the row reads FOG OF WAR: ON while visibility is normal'] = !!tg && tg.textContent === 'ON' && !tg.classList.contains('on');
    // an unexplored tile far from the base
    const fc = Math.floor(hq.x / TILE_SIZE) + 20, fr = Math.floor(hq.y / TILE_SIZE) - 60;
    g.fog[fr][fc] = 0;
    const zeros = () => g.fog.reduce((a, row) => a + row.filter(v => v === 0).length, 0);
    const z0 = zeros(), known0 = g.knownStructures.size;
    o['with the fog ON the tile is hidden'] = g.isWorldPointVisible(fc * TILE_SIZE + 16, fr * TILE_SIZE + 16) === false && g.canPlaceBuildingAt('watchtower', fc * TILE_SIZE + 16, fr * TILE_SIZE + 16) === false;
    g.setCheat('noFog', true);
    o['Fog of War OFF reveals it (clickable, placeable) and the toggle reads OFF'] = g.cheatOn('noFog') && g.isWorldPointVisible(fc * TILE_SIZE + 16, fr * TILE_SIZE + 16) === true && tg.textContent === 'OFF' && tg.classList.contains('on');
    o['the underlying exploration data is untouched'] = zeros() === z0 && g.fog[fr][fc] === 0 && g.isWorldPointVisible(fc * TILE_SIZE + 16, fr * TILE_SIZE + 16, true) === false;
    g.refreshEnemyIntel(); g.updateFogOfWar();
    o['intel memory does not record structures the player never actually saw'] = g.knownStructures.size === known0 && g.fog[fr][fc] === 0;
    o['radio coverage is not granted by the cheat'] = g.radioOperators().length === 0 && g.radioCoverageAt(fc * TILE_SIZE, fr * TILE_SIZE) === null && g.missionChecks(g.createBuilding('artillery', hq.x + 200, hq.y + 150, true), 'arty_salvo', fc * TILE_SIZE, fr * TILE_SIZE).ok === false;
    g.cam.x = fc * TILE_SIZE - 400; g.cam.y = fr * TILE_SIZE - 300; g.render(); g.renderMinimap(); g.openTacticalMap(); g.renderTacticalMap(); g.closeTacticalMap();
    o['the map, minimap and Tactical Map render in the revealed state'] = true;
    o['every cheat counts in the ALL CHEATS button; ALL OFF turns the fog back on'] = (g.setAllCheats(true), g.cheatOn('noFog') && g.cheatOn('instantBuild') && g.infiniteResources && (g.setAllCheats(false), !g.cheatOn('noFog') && !g.infiniteResources));
    o['Fog of War ON again restores normal visibility rules'] = g.isWorldPointVisible(fc * TILE_SIZE + 16, fr * TILE_SIZE + 16) === false && tg.textContent === 'ON' && zeros() === z0;
    g.setCheat('noFog', true);
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1'); g.closeHome();
    o['the cheat state travels with the save like the other cheats and the fog data survives'] = g.cheatOn('noFog') === true && zeros() === z0;
    g.setCheat('noFog', false);
    o['the other cheats still work (Instant Build)'] = (() => { g.setCheat('instantBuild', true); g.scrap = 9999; g.fuel = 9999; g.buildPlacementType = 'watchtower'; g.tryPlaceBuilding(hq.x + 260, hq.y + 40); const b = g.entities.find(e => e.type === 'watchtower'); g.setCheat('instantBuild', false); return !!b && !b.underConstruction; })();
    g.toggleCheatMenu(false);
    o['the version label reads the central constant (V14 since the railway update)'] = GAME_VERSION === 'V14' && document.getElementById('version-tag').textContent === 'DEADZONE COMMAND V14';
    return o;`);

await run('Infinite Map Mode: Humvees, Fog of War cheat on generated chunks, tactical framing, Q & rotation', { worldMode: 'infinite' }, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 1200); noFlares(); sync();
    o['two Humvees in the infinite start too'] = g.entities.filter(e => e.type === 'humvee' && e.faction === 'player').length === 2;
    g.setCheat('noFog', true);
    o['Fog of War OFF reveals generated chunks but not the ungenerated world'] = g.isWorldPointVisible(hq.x + 200, hq.y + 200) === true && g.isWorldPointVisible(hq.x + 40000, hq.y + 40000) === false;
    g.render(); g.renderMinimap(); g.openTacticalMap(); g.renderTacticalMap();
    o['the Tactical Map frames the loaded chunks (finite zoom) and renders'] = g.tac.zoom >= TAC_RULES.minZoom && g.tac.zoom <= TAC_RULES.maxZoom && isFinite(g.tac.cx);
    g.closeTacticalMap(); g.setCheat('noFog', false);
    o['fog restored'] = g.isWorldPointVisible(hq.x + 2000, hq.y + 2000) === false;
    const squad = [0, 1, 2].map(i => g.createUnit('rifleman', hq.x - 200 + i * 30, hq.y + 150)); sync();
    g.selectedIds.clear(); squad.forEach(q => g.selectedIds.add(q.id));
    g.mouseWorld.x = hq.x + 200; g.mouseWorld.y = hq.y + 150; g.beginRotation(); g.mouseWorld.y -= 100; g.updateRotation(); g.endRotation();
    o['formation rotation works in infinite mode'] = !!g.formPreview && typeof g.formPreview.facing === 'number' && g.formationPreviewSlots().length === 3;
    o['Q cancels it'] = g.cancelActiveAction() === true && g.formPreview === null;
    step(3);
    o['runs'] = true;
    return o;`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V11.2 checks passed');
process.exit(failed ? 1 : 0);
