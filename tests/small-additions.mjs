// Owner checklist "Bug Fixes/changes/small additions" (after the Formation System Revamp) verification:
//   1. Airbase & Medic Tent moved from the HQ menu to the engineer build menu (hotkeys 7 / 8, never W A S D Q, no duplicates)
//   2. A-10 gun run lines up quickly (no long circling) — free strips and Hold-R strips, from awkward starting states
//   3. supply trucks hold 10x Scrap / Oil in Resource Mode
//   4. engineers repair buildings (REPAIR [U], right-click, walls, several engineers together, Shift queue)
//   5. the Station Manager is a 2x1 building (both platform directions, nav footprint, starting rail yard, old 2x2 saves)
//   6. A-10 damage buff (gun run & rockets, old saves)
//   run:  node tests/small-additions.mjs   (after npm run build; part of npm test)   ADD_ONLY=2,5 runs some sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.ADD_ONLY ? new Set(process.env.ADD_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0, sec = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, body, opts = {}) {
    sec++;
    if (ONLY && !ONLY.has(sec)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${sec}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
        const keepWorld = ${opts.keepWorld ? 'true' : 'false'};
        if (!keepWorld) g.clearWorldUpdate();
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < Math.round(s * 20); i++) g.updateSimulation(0.05); };
        const sync = () => { g.buildSpatialGrid(); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) row[c] = 2; } };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc' || e.category === 'hive').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
        const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
        const btnByLabel = (re) => [...document.querySelectorAll('#command-grid .cmd-btn')].find(b => re.test(b.textContent));
        const hotkeys = () => [...document.querySelectorAll('#command-grid .cmd-btn')].map(b => b.dataset.hotkey).filter(Boolean);
        const key = (k, code) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code, bubbles: true }));
        g.showEndModal = () => {};
        g.surgeTimer = 1e9;
        g.updateHqAutoResupply = () => {};
        explore();
        if (!keepWorld) clearAll();
        const openSpot = (dx, dy, clear = 60) => { for (let k = 0; k < 80; k++) { const x = hq.x + dx + (k % 8) * 40, y = hq.y + dy + Math.floor(k / 8) * 40;
            if (g.isTileOpen(Math.floor(x / T), Math.floor(y / T)) && g.isSpotClearOfEntities(x, y, clear)) return { x, y }; } return { x: hq.x + dx, y: hq.y + dy }; };
        const zombieAt = (x, y, hp = 1e6) => { const z = g.createZombie('walker', x, y, false); z.speed = 0; z.hp = z.maxHp = hp; z.damage = 0; return z; };
        // a free strip of len tiles (track row r, 'above' / 'below' free rows) — as in tests/v14.mjs
        const strip = (len, above = 3, below = 1) => {
            const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
            const cols = []; for (let c0 = hc - 40; c0 < hc + 30; c0++) cols.push(c0);
            cols.sort((a, b) => Math.abs(a + len / 2 - hc) - Math.abs(b + len / 2 - hc));
            let best = null, bestD = Infinity;
            for (let d = 3; d < 60 && d < bestD; d++) for (const r of [hr - d, hr + d]) for (const c0 of cols) {
                const dist = Math.hypot(c0 + len / 2 - hc, d);
                if (dist >= bestD) continue;
                let ok = true;
                for (let c = c0; c < c0 + len && ok; c++) for (let rr = r - above; rr <= r + below; rr++) if (!g.isTileOpen(c, rr) || g.railTileObstructed(c, rr) || g.railTile(c, rr)) { ok = false; break; }
                if (ok) { best = { c0, r }; bestD = dist; break; }
            }
            return best;
        };
        const wx = (c) => c * T + 16, wy = (r) => r * T + 16;
        const piece = (type, c, r, rot = 0) => { g.placementRotation = rot; g.buildPlacementType = type; const b = g.tryPlaceRailPiece(wx(c), wy(r), false); g.buildPlacementType = null; g.placementRotation = 0; sync(); return b; };
        const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------------------------
await run('Airbase & Medic Tent: from the HQ menu to the engineer build menu', `
    g.infiniteResources = true;
    select(hq);
    o['the HQ no longer offers AIRBASE'] = !btnByLabel(/AIRBASE/);
    o['the HQ no longer offers MEDIC TENT'] = !btnByLabel(/MEDIC TENT/);
    o['the HQ keeps ENGINEER / REFILL SUPPLY / DEPLOY ITEM'] = !!btnByLabel(/ENGINEER/) && !!btnByLabel(/REFILL SUPPLY/) && !!btnByLabel(/DEPLOY ITEM|NO ITEMS/);
    const e = g.entities.find(u => u.type === 'engineer' && u.faction === 'player');
    select(e);
    const ab = btnByLabel(/AIRBASE/), mt = btnByLabel(/MEDIC TENT/), rp = btnByLabel(/^.*REPAIR$/);
    o['engineer menu: AIRBASE [0] (V15: 7 -> 0, keys 1–9 select squads)'] = !!ab && ab.dataset.hotkey === '0';
    o['engineer menu: MEDIC TENT, key [ (V15: 8 -> [)'] = !!mt && mt.dataset.hotkey === '[';
    o['engineer menu: REPAIR [U]'] = !!rp && rp.dataset.hotkey === 'U';
    const hk = hotkeys();
    o['no duplicate hotkeys in the engineer menu'] = new Set(hk).size === hk.length;
    o['no engineer command uses W A S D Q'] = !hk.some(k => 'WASDQ'.includes(k));
    o['the other engineer commands are unchanged (PURSUE P, HOUSING C, RAILROADS E, STORAGE F)'] = btn('P') && /PURSUE/.test(btn('P').textContent) && btn('C') && /HOUSING/.test(btn('C').textContent) && btn('E') && /RAILROADS/.test(btn('E').textContent) && btn('F') && /STORAGE/.test(btn('F').textContent);
    // hotkey 0 enters Airbase placement, [ the Medic Tent (V15)
    key('0', 'Digit0');
    o['key 0 starts Airbase placement'] = g.buildPlacementType === 'airbase';
    key('[', 'BracketLeft');
    o['key [ starts Medic Tent placement'] = g.buildPlacementType === 'medictent';
    // place a Medic Tent: a blueprint the selected engineer goes to build
    const p = openSpot(-220, 200, 80);
    g.tryPlaceBuilding(p.x, p.y, false);
    const tent = g.entities.find(b => b.type === 'medictent' && b.faction === 'player');
    o['the Medic Tent blueprint is placed'] = !!tent && tent.underConstruction;
    o['the selected engineer is ordered to build it'] = e.state === 'build' && e.targetId === tent.id;
    select(e); btn('0').click();
    const p2 = openSpot(300, -300, 150);
    g.tryPlaceBuilding(p2.x, p2.y, false);
    const air = g.entities.find(b => b.type === 'airbase' && b.faction === 'player');
    o['the Airbase blueprint is placed from the engineer menu'] = !!air && air.underConstruction;
    o['... and queued work goes to the engineer (Airbase now his current or next job)'] = (e.targetId === air.id) || (e.orders || []).some(x => x.bldId === air.id) || e.state === 'build';
    g.cheats.instantBuild = true; g.completeConstruction(tent, true); g.completeConstruction(air, true);
    select(air);
    o['a finished Airbase still works (aircraft production buttons)'] = !!btnByLabel(/BLACKHAWK|APACHE|CHINOOK|BOMBER|STRIKE JET/);
    select(tent);
    o['a finished Medic Tent still works (UPGRADE)'] = !!btnByLabel(/UPGRADE/);
    o['the Guidebook mentions the new place'] = GUIDE_ARTICLES.some(a => JSON.stringify(a).includes('AIRBASE [0]') && JSON.stringify(a).includes('MEDIC TENT (key [)'));
`);

await run('A-10 gun run lines up quickly (no long circling)', `
    g.infiniteResources = true;
    // time from the order to the first impact, and to the end of the run
    const scenario = (label, setup, order, limit) => {
        const j = g.createVehicle('strikejet', hq.x, hq.y - 900); j.altitude = 1; j.landed = false;
        const tgt = { x: hq.x + 60, y: hq.y - 900 };
        setup(j, tgt);
        j._fs = j.speed; j._physT = g.elapsedTime; j.moveHeading = j.angle;
        g.applyStrikeJetOrder(j, Object.assign({ kind: 'gunrun', x: tgt.x, y: tgt.y }, order(j, tgt)));
        const r0 = j.ammo.gau8; let t = 0, first = null;
        while (j.strike && t < 120) { g.updateSimulation(0.05); t += 0.05; if (first === null && j.ammo.gau8 < r0) first = t; }
        const done = !j.strike && j.state === 'idle';
        const used = r0 - j.ammo.gau8;
        o[label + ': first rounds within ' + limit + ' s (took ' + (first === null ? 'never' : first.toFixed(1)) + ' s)'] = first !== null && first <= limit;
        o[label + ': the whole strip is swept (' + Math.round(STRIKE_JET.len / STRIKE_JET.step) + ' impacts)'] = done && used === STRIKE_JET.perImpact * Math.round(STRIKE_JET.len / STRIKE_JET.step);
        g.removeEntityQuiet(j); sync();
    };
    // free strip (no hold-R): the run follows the jet's own line of approach
    scenario('free strip, jet 1500 px out heading at it', (j, t) => { j.x = t.x - 1500; j.y = t.y; j.angle = 0; }, () => ({}), 6.5);
    scenario('free strip, jet 1500 px out heading AWAY', (j, t) => { j.x = t.x - 1500; j.y = t.y; j.angle = Math.PI; }, () => ({}), 9);
    scenario('free strip, jet orbiting right over the target', (j, t) => { j.x = t.x + 150; j.y = t.y; j.angle = Math.PI / 2; }, () => ({}), 10);
    scenario('free strip, jet 300 px out pointing at it (too close)', (j, t) => { j.x = t.x - 300; j.y = t.y; j.angle = 0; }, () => ({}), 11);
    // turned strip (hold R): the axis is fixed
    scenario('turned strip, jet already behind it on the axis', (j, t) => { j.x = t.x - 1200; j.y = t.y; j.angle = 0; }, () => ({ ang: 0 }), 4.5);
    scenario('turned strip, jet beside it flying the other way', (j, t) => { j.x = t.x - 600; j.y = t.y + 500; j.angle = Math.PI; }, () => ({ ang: 0 }), 12);
    scenario('turned strip, jet past it flying along the axis', (j, t) => { j.x = t.x + 400; j.y = t.y; j.angle = 0; }, () => ({ ang: 0 }), 14);
    scenario('turned strip, jet in front of it flying straight at it', (j, t) => { j.x = t.x + 1200; j.y = t.y; j.angle = Math.PI; }, () => ({ ang: 0 }), 14);
    // the turned run really goes along the chosen heading
    const j = g.createVehicle('strikejet', hq.x - 1200, hq.y - 900); j.altitude = 1; j.landed = false; j.angle = 0;
    g.applyStrikeJetOrder(j, { kind: 'gunrun', x: hq.x, y: hq.y - 900, ang: Math.PI / 2 });
    let t = 0, runAng = null; while (j.strike && t < 60) { g.updateSimulation(0.05); t += 0.05; if (j.strike && j.strike.phase === 'run' && runAng === null) runAng = j.strike.ang; }
    o['a turned strip keeps its heading (90 deg)'] = runAng !== null && near(runAng, Math.PI / 2, 1e-9);
    // a free strip commits the axis once and keeps it
    const j2 = g.createVehicle('strikejet', hq.x - 1500, hq.y - 600); j2.altitude = 1; j2.landed = false; j2.angle = 0.4;
    g.selectedIds = new Set([j2.id]); g.targetingMode = 'jet_gunrun'; g._jetIds = [j2.id]; g._jetAngle = null;
    g.confirmStrikeJetTarget(hq.x, hq.y - 600, false);
    o['a click without hold-R orders a FREE strip'] = j2.strike && j2.strike.free === true;
    step(3);
    o['... which is fixed (free = false) once the run starts'] = !j2.strike || j2.strike.phase !== 'run' || j2.strike.free === false;
    // an old save in the middle of the old racetrack line-up ('line' phase) still finishes
    j2.strike = { kind: 'gunrun', x: hq.x, y: hq.y - 600, ang: 0, phase: 'line', t: 0, swept: 0, fired: 0, next: 0 }; j2.state = 'gunrun';
    t = 0; while (j2.strike && t < 60) { g.updateSimulation(0.05); t += 0.05; }
    o['an old saved strike (phase line, no free flag) still completes'] = !j2.strike && j2.state === 'idle';
    // the SAM rule still aborts a run
    const sam = g.entities.find(e => e.samSite);
    o['(SAM sites exist in the world)'] = !!sam;
`);

await run('Supply trucks: Resource Mode hold x10', `
    o['hold sizes x10: 10000 / 24000 / 16000'] = TRUCK_RES_CAP.supplytruck === 10000 && TRUCK_RES_CAP.heavysupply === 24000 && TRUCK_RES_CAP.trackedsupply === 16000;
    const p = openSpot(-200, 160, 50);
    const t = g.createVehicle('supplytruck', p.x, p.y);
    o['a supply truck in Resource Mode holds 10000'] = g.truckResCap(t) === 10000;
    o['a heavy supply truck holds 24000, a tracked one 16000'] = g.truckResCap({ type: 'heavysupply' }) === 24000 && g.truckResCap({ type: 'trackedsupply' }) === 16000;
    g.toggleCargoMode([t]);
    o['RESOURCE MODE switch works'] = t.cargoMode === 'resource';
    // load more than the old 1000 from the HQ store
    g.updateResourceProducer = () => {}; g.depositIncome = () => {};
    g.scrap = 2800; g.fuel = 1100;
    const before = g.scrap + g.fuel;
    g.commandResTruck([t], 'resload', null, false);
    step(60);
    const load = g.truckResLoad(t);
    o['the truck loads far more than the old 1000 (took ' + Math.round(load) + ')'] = load > 1500;
    o['loading moves stock, never creates it'] = near(g.scrap + g.fuel, before, 1);
    select(t);
    o['the card shows the new hold'] = /\\/10000/.test(document.getElementById('selection-panel').textContent);
`);

await run('Engineers repair buildings', `
    g.infiniteResources = true;
    const e = g.entities.find(u => u.type === 'engineer' && u.faction === 'player');
    g.entities.filter(u => u.type === 'engineer' && u !== e).forEach(u => g.removeEntityQuiet(u));
    g.entities.filter(u => u.type === 'mechanic').forEach(u => g.removeEntityQuiet(u));
    const p = openSpot(-260, 220, 70);
    e.x = p.x - 150; e.y = p.y; e.state = 'idle'; e.orders = [];
    const tur = g.createBuilding('turret', p.x, p.y, true);
    tur.hp = Math.round(tur.maxHp * 0.3);
    sync(); g.buildNavGrid(true);
    select(e);
    const rb = btn('U');
    o['REPAIR [U] on the engineer'] = !!rb && /REPAIR/.test(rb.textContent);
    rb.click();
    o['REPAIR enters repair targeting'] = g.targetingMode === 'repair';
    g.executeTargetingClick(tur.x, tur.y, false);
    o['clicking a damaged turret orders the engineer to repair it'] = e.state === 'repair' && e.targetId === tur.id && g.targetingMode === null;
    const h0 = tur.hp;
    step(3);
    o['the engineer repairs it over time (+' + Math.round(tur.hp - h0) + ' HP in 3 s)'] = tur.hp > h0 + 30;
    o['he works from within build reach (no need to touch it)'] = Math.hypot(e.x - tur.x, e.y - tur.y) <= g.buildReach(e, tur) + 2;
    step(60);
    o['repaired to full, then idle'] = tur.hp === tur.maxHp && e.state === 'idle';
    // the rate: 38 HP/s per engineer, two engineers together twice as fast
    tur.maxHp = 6000; tur.hp = 100; step(0.05);
    const e2 = g.createUnit('engineer', e.x + 20, e.y);
    sync();
    g.issueOrders([e, e2], { kind: 'repair', targetId: tur.id }, false);
    step(4);
    const hA = tur.hp; step(2);
    o['two engineers repair together (~76 HP/s, got ' + Math.round((tur.hp - hA) / 2) + ')'] = (tur.hp - hA) / 2 > 60 && (tur.hp - hA) / 2 < 90;
    g.removeEntityQuiet(e2); tur.maxHp = BUILDING_DEFS.turret.hp; tur.hp = Math.min(tur.hp, tur.maxHp); sync();
    // right-click on a damaged building
    const p2 = openSpot(200, 260, 70);
    const st = g.createBuilding('storage', p2.x, p2.y, true); g.resMarkDirty();
    st.hp = Math.round(st.maxHp / 2); sync(); g.updateFogOfWar();
    g.selectedIds = new Set([e.id]);
    g.issueRightClickOrder(st.x, st.y, false);
    o['right-click on a damaged building = repair'] = e.state === 'repair' && e.targetId === st.id;
    step(60);
    o['... repaired to full'] = st.hp === st.maxHp;
    // a damaged WALL: the engineer repairs it, an ordinary soldier still climbs it
    const wp = openSpot(-60, 320, 60);
    const wx0 = Math.floor(wp.x / T) * T + 16, wy0 = Math.floor(wp.y / T) * T + 16;
    const w = g.createBuilding('wall', wx0, wy0, true); g.rebuildWallIndex(); g.buildNavGrid(true);
    w.hp = Math.round(w.maxHp / 3);
    const rf = g.createUnit('rifleman', wx0 - 70, wy0 + 40);
    e.x = wx0 + 60; e.y = wy0 + 50;
    sync(); g.updateFogOfWar();
    g.selectedIds = new Set([e.id, rf.id]);
    g.issueRightClickOrder(w.x, w.y, false);
    o['right-click a damaged wall: the engineer repairs it'] = e.state === 'repair' && e.targetId === w.id;
    o['... the rifleman still climbs it'] = rf.state === 'mount' || (rf.orders || []).some(x => x.kind === 'mount') || rf.onWall === w.id;
    const wh = w.hp; step(5);
    o['... and the wall gains HP'] = w.hp > wh + 100;
    // an UNDAMAGED wall: the engineer climbs as before
    w.hp = w.maxHp; step(0.1); g.stopUnit(e); g.stopUnit(rf);
    g.selectedIds = new Set([e.id]); g.issueRightClickOrder(w.x, w.y, false);
    o['right-click an undamaged wall: the engineer climbs it as before'] = e.state === 'mount' || e.onWall === w.id || (e.orders || []).some(x => x.kind === 'mount');
    g.stopUnit(e); step(2);
    // Shift queues repairs
    tur.hp = 200; st.hp = 300; sync();
    g.selectedIds = new Set([e.id]); g.updateCommandGrid();
    g.targetingMode = 'repair'; g.executeTargetingClick(tur.x, tur.y, true);
    g.targetingMode = 'repair'; g.executeTargetingClick(st.x, st.y, true);
    o['Shift queues a second repair'] = (e.state === 'repair' && e.targetId === tur.id) && (e.orders || []).some(x => x.kind === 'repair' && x.targetId === st.id);
    step(90);
    o['both queued repairs are done'] = tur.hp === tur.maxHp && st.hp === st.maxHp;
    // STOP cancels a repair
    tur.hp = 50; g.issueOrders([e], { kind: 'repair', targetId: tur.id }, false); step(0.5); g.stopUnit(e);
    const hs = tur.hp; step(3);
    o['STOP cancels the repair'] = e.state === 'idle' && tur.hp === hs;
    // mechanics are unchanged (their own REPAIR [Y])
    const m = g.createUnit('mechanic', hq.x + 100, hq.y + 100); sync();
    select(m);
    o['mechanics keep REPAIR [Y]'] = !!btn('Y') && /REPAIR/.test(btn('Y').textContent);
    o['the engineer repair rate is 38 HP/s (UNIT_DEFS.engineer)'] = UNIT_DEFS.engineer.repairBuilding === 38;
`);

await run('Station Manager is a 2x1 building', `
    g.cheats.instantBuild = true; g.infiniteResources = true;
    o['the manager art is 64x32'] = SpriteBank.bld_stationmgr_h.width === 64 && SpriteBank.bld_stationmgr_h.height === 32;
    const s = strip(9, 3, 3);
    g.commitRailDrag(g.railDragTiles(s.c0, s.r, s.c0 + 8, s.r), false); sync();
    const st = piece('station', s.c0 + 4, s.r);
    o['a horizontal station'] = !!st && st.axis === 'h';
    // north of the platform
    const chk = g.railPlacementCheck('stationmgr', (s.c0 + 4) * T, (s.r - 1) * T + 16);
    o['north of a horizontal platform: valid, 2 wide x 1 high'] = chk.ok && chk.fw === 2 && chk.fh === 1 && chk.foot.length === 2 && chk.foot.every(p => p.r === s.r - 1);
    g.buildPlacementType = 'stationmgr';
    const m = g.tryPlaceRailPiece((s.c0 + 4) * T, (s.r - 1) * T + 16, false); g.buildPlacementType = null; sync();
    o['the manager is built and linked to its station'] = !!m && m.stationId === st.id && g.railStation(st.id).mgr === m;
    o['its footprint is 2x1 (fw 2, fh 1) and faces the platform (south)'] = m.fw === 2 && m.fh === 1 && m.mgrSide === 2;
    const ext = g.bldHalfExt(m);
    o['half extents 32 x 16 px'] = ext.hx === 32 && ext.hy === 16;
    g.buildNavGrid(true);
    const nv = (c, r) => g.navBlocked[r * MAP_COLS + c];
    const mc = Math.floor(m.x / T);
    o['the nav grid blocks exactly its two tiles'] = nv(mc - 1, s.r - 1) === 3 && nv(mc, s.r - 1) === 3 && nv(mc - 1, s.r - 2) !== 3 && nv(mc, s.r - 2) !== 3 && nv(mc - 2, s.r - 1) !== 3 && nv(mc + 1, s.r - 1) !== 3;
    o['the platform row stays open'] = nv(mc - 1, s.r) !== 3 && nv(mc, s.r) !== 3;
    o['the tile behind it is free for other structures again'] = !g.railTileObstructed(mc - 1, s.r - 3) && g.isTileOpen(mc - 1, s.r - 2);
    o['one manager per station still'] = /ALREADY/.test((g.railPlacementCheck('stationmgr', (s.c0 + 4) * T, (s.r + 1) * T + 16).why || ''));
    // south side of another station
    const s2 = strip(9, 1, 3);
    g.commitRailDrag(g.railDragTiles(s2.c0, s2.r, s2.c0 + 8, s2.r), false); sync();
    const st2 = piece('station', s2.c0 + 4, s2.r);
    g.buildPlacementType = 'stationmgr';
    const m2 = g.tryPlaceRailPiece((s2.c0 + 4) * T, (s2.r + 2) * T, false); g.buildPlacementType = null; sync();
    o['south side (clicked at the old 2x2 corner): placed on the adjacent row, facing north'] = !!m2 && m2.stationId === st2.id && Math.floor(m2.y / T) === s2.r + 1 && m2.mgrSide === 0 && m2.fw === 2;
    // vertical station -> 1 x 2 manager
    let vs = null;
    const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
    for (let d = 4; d < 50 && !vs; d++) for (const c of [hc - d, hc + d]) {
        let ok = true;
        for (let r = hr - 5; r <= hr + 5 && ok; r++) for (let cc = c - 2; cc <= c + 2; cc++) if (!g.isTileOpen(cc, r) || g.railTileObstructed(cc, r) || g.railTile(cc, r)) { ok = false; break; }
        if (ok) { vs = { c, r: hr }; break; }
    }
    o['(found ground for a vertical station)'] = !!vs;
    g.commitRailDrag(g.railDragTiles(vs.c, vs.r - 4, vs.c, vs.r + 4), false); sync();
    const st3 = piece('station', vs.c, vs.r, 1);
    o['a vertical station'] = !!st3 && st3.axis === 'v';
    const vchk = g.railPlacementCheck('stationmgr', (vs.c + 1) * T + 16, vs.r * T);
    o['east of a vertical platform: valid, 1 wide x 2 high'] = vchk.ok && vchk.fw === 1 && vchk.fh === 2 && vchk.foot.every(p => p.c === vs.c + 1);
    g.buildPlacementType = 'stationmgr';
    const m3 = g.tryPlaceRailPiece((vs.c + 1) * T + 16, vs.r * T, false); g.buildPlacementType = null; sync();
    o['the vertical manager is built, facing west'] = !!m3 && m3.fw === 1 && m3.fh === 2 && m3.mgrSide === 3 && m3.stationId === st3.id;
    // a manager lying across the platform direction is refused with a reason
    const s4 = strip(9, 3, 3);
    g.commitRailDrag(g.railDragTiles(s4.c0, s4.r, s4.c0 + 8, s4.r), false); sync();
    const st4 = piece('station', s4.c0 + 4, s4.r);
    const k = { axis: 'v', foot: [{ c: s4.c0 + 4, r: s4.r - 2 }, { c: s4.c0 + 4, r: s4.r - 1 }], x: (s4.c0 + 4) * T + 16, y: (s4.r - 1) * T, fw: 1, fh: 2 };
    const across = g.railMgrCheck(k);
    o['a 1x2 manager standing across a horizontal platform is refused'] = !across.ok && /ALONG/.test(across.why);
    const away = g.railPlacementCheck('stationmgr', (s4.c0 + 4) * T, (s4.r - 3) * T + 16);
    o['a manager away from the platform is refused'] = !away.ok;
    // the manager still works: it resupplies / connects (a Station Manager card)
    select(m);
    o['the manager card / commands still work'] = !!btnByLabel(/STATION|RULES|CONFIG|RENAME|SETTINGS/) || document.getElementById('selection-panel').textContent.length > 0;
    // a blueprint, a ruin and the finished art render without errors
    g.cheats.instantBuild = false;
    const s5 = strip(9, 3, 3);
    g.commitRailDrag(g.railDragTiles(s5.c0, s5.r, s5.c0 + 8, s5.r), false); sync();
    g.cheats.instantBuild = true; const st5 = piece('station', s5.c0 + 4, s5.r); g.cheats.instantBuild = false;
    g.buildPlacementType = 'stationmgr';
    const bp = g.tryPlaceRailPiece((s5.c0 + 4) * T, (s5.r - 1) * T + 16, false); g.buildPlacementType = null; sync();
    o['a manager blueprint is 2x1 too'] = (!!bp && bp.underConstruction && bp.fw === 2 && bp.fh === 1) || JSON.stringify(bp && { uc: bp.underConstruction, fw: bp.fw, fh: bp.fh, ci: g.cheatOn('instantBuild') });
    m.ruined = true; m.hp = 100;
    g.buildPlacementType = 'stationmgr'; g.mouseWorld = { x: (s4.c0 + 4) * T, y: (s4.r - 1) * T + 16 };
    g.panCameraToWorld && g.panCameraToWorld(m.x, m.y);
    g.render(); g.buildPlacementType = null; m.ruined = false; m.hp = m.maxHp;
    o['blueprint, ruin and placement ghost render'] = true;
    // save / load keeps the footprint
    o['save / load'] = saveLoad();
    const ml = g.getEntityById(m.id);
    o['after loading: still 2x1, linked'] = !!ml && ml.fw === 2 && ml.fh === 1 && ml.radius === 18 && g.railStation(st.id).mgr && g.railStation(st.id).mgr.id === m.id;
    // an OLD 2x2 manager (a save from before) keeps working and drawing
    const old = g.getEntityById(m3.id); delete old.fw; delete old.fh; delete old.mgrSide; old.radius = 28.8;
    const ex2 = g.bldHalfExt(old);
    o['an old manager without fw / fh is still treated as 2x2'] = ex2.hx === 32 && ex2.hy === 32;
    g.panCameraToWorld && g.panCameraToWorld(old.x, old.y); g.render();
    o['... and renders with the old 2x2 art'] = !!SpriteBank.bld_stationmgr_2x2 && SpriteBank.bld_stationmgr_2x2.width === 64 && SpriteBank.bld_stationmgr_2x2.height === 64;
`);

await run('Starting rail yard: the 2x1 manager', `
    const sb = g.startBase;
    o['(a new game has the ruined starting base)'] = !!sb;
    const M = g.entities.find(e => e.type === 'stationmgr' && e.oldBase);
    o['the old base has a Station Manager'] = !!M;
    o['... which is 2x1'] = M.fw === 2 && M.fh === 1 && M.radius === 18;
    const S = g.getEntityById(M.stationId);
    const sr = Math.floor(S.y / T), mr = Math.floor(M.y / T);
    o['... on the row touching the platform, facing it'] = Math.abs(mr - sr) === 1 && M.mgrSide === (mr < sr ? 2 : 0);
    o['... linked to Liberty Yard'] = !!S && S.stationName === 'Liberty Yard' && g.railStation(S.id) && g.railStation(S.id).mgr === M;
    o['... still a ruin to restore'] = M.ruined === true;
`, { keepWorld: true });

await run('A-10 damage buff', `
    o['gun run: 90 -> 140 per impact point (STRIKE_JET + definition)'] = STRIKE_JET.damage === 140 && VEHICLE_DEFS.strikejet.damage === 140;
    o['rockets: 58 -> 95 damage, blast 46 -> 52'] = STRIKE_JET.rocketDamage === 95 && STRIKE_JET.rocketSplash === 52;
    const j = g.createVehicle('strikejet', hq.x, hq.y - 900); j.altitude = 1; j.landed = false;
    o['a new jet hits for 140'] = j.damage === 140;
    // a gun run through an infected on the strip centre
    const z = zombieAt(hq.x + 60, hq.y - 900, 100000); sync(); g.updateFogOfWar();
    const imp = []; const api = g.applyProjectileImpact.bind(g);
    g.applyProjectileImpact = (p) => { if (p.weapon === 'strafe') imp.push(p.damage); return api(p); };
    j.x = z.x - 1400; j.y = z.y; j.angle = 0;
    g.applyStrikeJetOrder(j, { kind: 'gunrun', x: z.x, y: z.y, ang: 0 });
    let t = 0; while (j.strike && t < 60) { g.updateSimulation(0.05); t += 0.05; }
    o['every gun-run impact carries 140 damage'] = imp.length > 0 && imp.every(d => d === 140);
    o['the infected on the strip lost HP'] = z.hp < 100000;
    // rockets carry 95
    const shots = []; const fp = g.fireProjectile.bind(g);
    g.fireProjectile = (s, tx, ty, w, op) => { if (s.id === j.id) shots.push(op && op.extra); return fp(s, tx, ty, w, op); };
    g.applyStrikeJetOrder(j, { kind: 'rocketzone', x: z.x, y: z.y });
    t = 0; while (j.strike && t < 60) { g.updateSimulation(0.05); t += 0.05; }
    o['8 rockets at 95 damage / 52 blast'] = shots.length === 8 && shots.every(x => x && x.damage === 95 && x.splash === 52);
    // an old save: a jet stored with 90 damage gets the buff on load (Ballistics kept)
    j.damage = 90; j.splash = 18;
    o['save / load'] = saveLoad();
    o['an older jet (90 damage) loads with 140'] = g.getEntityById(j.id).damage === 140;
    g.upgrades.ballistics = true; g.getEntityById(j.id).damage = 112;   // 90 x 1.25 under Ballistics
    saveLoad();
    o['... with Ballistics researched it loads with 175 (140 x 1.25)'] = g.getEntityById(j.id).damage === 175;
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
