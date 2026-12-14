// V11.3 verification (the "V12 tactical controls / horde intelligence / fortification upgrades / logistics" prompt):
// universal hold-R rotation (SATURATE / RING sheafs), Column formation removed, Q reserved for cancelling, horde
// response to fire, Medic Tent beds & upgrades, universal Stop (Rappel All), dynamic command grid, gate tiers &
// armoured gate sprites, Howitzer tiers & the twin-barrel mount, Barracks Housing, paid wall repair, engineer reach,
// wall-mounted turret geometry & damage separation, heavy ammunition capacity, automatic HQ resupply, saves.
//   run:  node tests/v11-3.mjs      (after npm run build; part of npm test)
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
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const clearZone = (x, y, rad) => g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && Math.hypot(e.x - x, e.y - y) < rad).forEach(z => g.removeEntityQuiet(z));
        const noFlares = () => { g.specialItems.filter(r => r.type === 'airstrike' || r.type === 'havoc_core').forEach(r => g.consumeItem(r)); g._flaresPlaced = true; g.havocCoresSpawned = 3; };   // V13: + the HAVOC Cores
        const pixels = (cv) => Array.from(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data).join(',');
        const tile = (x, y) => ({ x: Math.floor(x / T) * T + 16, y: Math.floor(y / T) * T + 16 });
        const key = (code, k) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: k || code.replace('Key', '').toLowerCase(), bubbles: true }));
        const keyUp = (code, k) => window.dispatchEvent(new KeyboardEvent('keyup', { code, key: k || code.replace('Key', '').toLowerCase(), bubbles: true }));
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await run('Section 1-2: universal rotation (SATURATE / RING), Column formation removed, Q reserved for cancelling', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2000); noFlares(); sync();
    g.infiniteResources = true; g.applyInfiniteResources();
    const arties = [0, 1, 2, 3, 4, 5, 6].map(i => g.createBuilding('artillery', hq.x - 300 + i * 70, hq.y + 150, true));
    const op = g.createUnit('rifleman', hq.x + 40, hq.y - 420); const rr = g.createSpecialItem('radio'); rr.state = 'carried'; rr.holderId = op.id; rr.equipped = true; op.itemIds = [rr.id]; sync();
    g.updateFogOfWar();
    const tx = op.x, ty = op.y - 40;
    g.openTacticalMap(); g.renderTacticalMap();
    g.tacSelectGroup('artillery'); g.tacSetMode('arty_salvo');
    // --- 1.1 SATURATE rotates around its centre
    g.tacSetPattern('saturate'); g.tacDesignate(tx, ty);
    let p = g._tacPending;
    const spread0 = FIRE_SUPPORT.areaSpread, spacing0 = FIRE_SUPPORT.patternSpacing;
    o['a SATURATE sheaf of seven batteries is designated: centre + one hex ring, all valid'] = !!p && p.items.length === 7 && p.ok && p.items.every(i => i.chk.ok) && Math.hypot(p.items[0].ax - tx, p.items[0].ay - ty) < 1e-6;
    const before = p.items.map(i => [i.ax, i.ay]);
    const dists0 = before.slice(1).map(([x, y]) => Math.hypot(x - tx, y - ty));
    o['the SATURATE pattern is rotatable (rotation kind = tac)'] = g.rotationKind() === 'tac' && g.beginRotation() === true && g.rot.kind === 'tac' && g.rot.anchor.x === tx && g.rot.anchor.y === ty;
    g._tacHover = { x: tx + 100, y: ty + 173 }; g.updateRotation();   // 60° — exactly one hex step: the ring points land on each other's old spots
    p = g._tacPending;
    const after60 = p.items.map(i => [i.ax, i.ay]);
    o['holding R and moving the mouse turns the hex ring around the centre (centre fixed, ring radius kept, points rotated)'] = Math.hypot(after60[0][0] - tx, after60[0][1] - ty) < 1e-6 && after60.slice(1).every(([x, y], k) => Math.abs(Math.hypot(x - tx, y - ty) - dists0[k]) < 1e-6) && after60.slice(1).every(([x, y]) => before.slice(1).some(([bx, by]) => Math.hypot(x - bx, y - by) < 1)) && after60.slice(1).some(([x, y], k) => Math.hypot(x - before[k + 1][0], y - before[k + 1][1]) > 10);
    g._tacHover = { x: tx + 100, y: ty + 50 }; g.updateRotation();   // an arbitrary angle: a genuinely new orientation
    p = g._tacPending;
    const afterAny = p.items.map(i => [i.ax, i.ay]);
    o['any orientation works: ring points no longer coincide with the default hex, spacing and validity unchanged'] = afterAny.slice(1).every(([x, y]) => !before.slice(1).some(([bx, by]) => Math.hypot(x - bx, y - by) < 1)) && afterAny.slice(1).every(([x, y], k) => Math.abs(Math.hypot(x - tx, y - ty) - dists0[k]) < 1e-6) && p.items.every(i => i.chk.ok) && p.x === tx && p.y === ty;
    o['releasing R keeps the orientation'] = g.endRotation() === false && !g.rotationActive() && typeof g._tacLineAngle === 'number' && (g._tacHover = { x: tx - 500, y: ty }, g.tacBuildPending(tx, ty).items.every((i, k) => Math.abs(i.ax - afterAny[k][0]) < 1e-6 && Math.abs(i.ay - afterAny[k][1]) < 1e-6));
    const aims = g._tacPending.items.map(i => [i.ax, i.ay]);
    g.tacConfirm();
    const ms = g.fireMissions.filter(m => m.weaponType === 'artillery');
    o['CONFIRM fires the rotated SATURATE sheaf: one mission per battery exactly at the rotated aim points, same spread'] = ms.length === 7 && ms.every(m => aims.some(([x, y]) => Math.abs(m.x - x) < 1e-6 && Math.abs(m.y - y) < 1e-6) && m.spread === spread0 && m.pattern === 'saturate') && g._tacLineAngle === null;
    o['area size, spacing, rounds and range rules are unchanged by rotation'] = FIRE_SUPPORT.areaSpread === spread0 && FIRE_SUPPORT.patternSpacing === spacing0 && ms.every(m => m.rounds === 1) && g.artilleryMaxRange(arties[0]) === Infinity && g.artilleryAutoRange(arties[0]) === 420;
    g.fireMissions = []; arties.forEach(a => { a.cooldown = 0; });
    // validation still gates a rotated sheaf: no radio coverage -> invalid
    g.tacDesignate(hq.x - 1500, hq.y - 1500); g.beginRotation(); g._tacHover = { x: hq.x - 1300, y: hq.y - 1500 }; g.updateRotation(); g.endRotation();
    o['a rotated SATURATE sheaf outside radio coverage is still refused (rotation bypasses nothing)'] = !!g._tacPending && g._tacPending.ok === false && g._tacPending.items.every(i => !i.chk.ok);
    g.tacCancelPending();
    // --- RING rotates too; CONVERGE has nothing to rotate
    g.tacSetPattern('ring'); g.tacDesignate(tx, ty);
    const ring0 = g._tacPending.items.map(i => [i.ax, i.ay]);
    o['RING is rotatable'] = g.rotationKind() === 'tac' && g.beginRotation() === true && (g._tacHover = { x: tx + 50, y: ty + 20 }, g.updateRotation(), g._tacPending.items.some((i, k) => Math.hypot(i.ax - ring0[k][0], i.ay - ring0[k][1]) > 5) && g._tacPending.items.every(i => Math.abs(Math.hypot(i.ax - tx, i.ay - ty) - spread0) < 1e-6));
    g.endRotation(); g.tacCancelPending();
    g.tacSetPattern('converge'); g.tacDesignate(tx, ty);
    o['CONVERGE (a single point) has no orientation: R does not start a rotation'] = g.rotationKind() === null && g.beginRotation() === false;
    o['LINE / COLUMN sheafs still rotate as in V11.2'] = (g.tacSetPattern('line'), g.tacDesignate(tx, ty), g.rotationKind() === 'tac') && (g.tacSetPattern('column'), g.tacDesignate(tx, ty), g.rotationKind() === 'tac');
    o['Q cancels the pending designation (Tactical Map)'] = g.cancelActiveAction() === true && g._tacPending === null;
    g.closeTacticalMap();
    // --- 1.2 Column formation removed
    o['the formation bar has LINE, WEDGE and BOX but no COLUMN button'] = !document.querySelector('.form-btn[data-formation="column"]') && !!document.querySelector('.form-btn[data-formation="line"]') && !!document.querySelector('.form-btn[data-formation="wedge"]') && !!document.querySelector('.form-btn[data-formation="perimeter"]');
    g.setFormation('column');
    o['selecting column (old hotkey / old save) falls back to LINE'] = g.activeFormation === 'line' && document.querySelector('.form-btn[data-formation="line"]').classList.contains('active');
    g.setFormation('wedge'); key('F3', 'F3');
    o['F3 no longer selects a formation (the active one stays)'] = g.activeFormation === 'wedge';
    const squad = [0, 1, 2, 3].map(i => g.createUnit('rifleman', hq.x - 300 + i * 30, hq.y + 220)); sync();
    g.activeFormation = 'column';
    const asCol = g.computeFormationPositions(squad, hq.x, hq.y + 220);
    g.activeFormation = 'line';
    const asLine = g.computeFormationPositions(squad, hq.x, hq.y + 220);
    o['a formation still tagged column in an old save lays out exactly like a LINE'] = asCol.every((p, i) => Math.abs(p.x - asLine[i].x) < 1e-6 && Math.abs(p.y - asLine[i].y) < 1e-6);
    o['the other formations (wedge, box) and the rotated LINE preview still work'] = (() => { g.setFormation('wedge'); const w = g.computeFormationPositions(squad, hq.x, hq.y + 220); g.setFormation('perimeter'); const b = g.computeFormationPositions(squad, hq.x, hq.y + 220); g.setFormation('line'); g.selectedIds.clear(); squad.forEach(q => g.selectedIds.add(q.id)); g.mouseWorld.x = hq.x; g.mouseWorld.y = hq.y + 220; const r = g.beginRotation(); g.mouseWorld.x = hq.x + 100; g.updateRotation(); g.endRotation(); const ok = r && !!g.formPreview && typeof g.formPreview.facing === 'number' && w.length === 4 && b.length === 4; g.cancelActiveAction(); return ok; })();
    // --- 2. Q is reserved for cancelling
    const sv = g.entities.find(e => e.type === 'supplytruck'); sv.x = hq.x + 100; sv.y = hq.y + 60; sv.inventory.rifle = 0; sync();
    g.selectedIds.clear(); g.selectedIds.add(sv.id); g.updateCommandGrid();
    o['no command button carries the Q hotkey (supply vehicle: REFILL is [M] now)'] = !document.querySelector('.cmd-btn[data-hotkey="Q"]') && !!document.querySelector('.cmd-btn[data-hotkey="M"]') && document.querySelector('.cmd-btn[data-hotkey="M"]').textContent.includes('REFILL');
    const s0 = g.scrap, inv0 = sv.inventory.rifle;
    g.infiniteResources = false; g.scrap = 5000; g.fuel = 5000;
    const s1 = g.scrap; key('KeyQ', 'q');
    o['pressing Q with nothing active does nothing (no refill, no resources spent)'] = g.scrap === s1 && sv.inventory.rifle === inv0;
    g.selectedIds.clear(); g.selectedIds.add(hq.id); g.updateCommandGrid();
    o['HQ: REFILL SUPPLY is [M], DEPLOY ITEM etc. keep their keys, nothing on Q'] = !document.querySelector('.cmd-btn[data-hotkey="Q"]') && !!document.querySelector('.cmd-btn[data-hotkey="M"]');
    o['no building, battalion, unit or vehicle definition uses Q as a hotkey'] = !Object.values(BUILDING_DEFS).some(d => d.hotkey === 'Q') && !Object.values(BATTALION_DEFS).some(d => d.hotkey === 'Q') && !Object.values(UNIT_DEFS).some(d => d.hotkey === 'Q') && !Object.values(VEHICLE_DEFS).some(d => d.hotkey === 'Q') && BATTALION_DEFS.platoon_rifle.hotkey === 'F';
    const eng = g.entities.find(e => e.type === 'engineer'); g.selectedIds.clear(); g.selectedIds.add(eng.id); g.updateCommandGrid();
    g.buildPlacementType = 'wall'; const nb = g.entities.filter(e => e.category === 'building').length; const s2 = g.scrap;
    key('KeyQ', 'q');
    o['Q cancels an active placement without building or spending anything'] = g.buildPlacementType === null && g.entities.filter(e => e.category === 'building').length === nb && g.scrap === s2;
    g.targetingMode = 'repair'; key('KeyQ', 'q');
    o['Q cancels an active targeting mode'] = g.targetingMode === null;
    g.selectedIds.clear(); squad.forEach(q => g.selectedIds.add(q.id)); g.issueOrders(squad, { kind: 'move', x: hq.x, y: hq.y + 300 }, false);
    key('KeyQ', 'q');
    o['Q never touches completed / executing orders (that is STOP)'] = squad.every(q => q.state === 'move');
    return o;`);

await run('Section 5: universal Stop — Rappel All interrupt, construction, supply runs, pickups, queues', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2000); noFlares(); sync();
    g.infiniteResources = true; g.applyInfiniteResources(); g.cheats.infinitePop = true; g.recalcPopulation();
    const h = g.createVehicle('blackhawk', hq.x - 200, hq.y - 220); h.fuel = h.fuelMax = 1e9;
    const troops = [0, 1, 2, 3, 4, 5, 6, 7].map(i => g.createUnit('rifleman', hq.x - 200, hq.y - 220));
    troops.forEach(u => { g.removeEntityQuiet(u); h.passengers.push(u); });
    sync(); g.recalcPopulation();
    o['a Black Hawk with eight soldiers aboard'] = h.passengers.length === 8 && g.entities.filter(e => troops.includes(e)).length === 0;
    g.selectedIds.clear(); g.selectedIds.add(h.id);
    g.unloadVehiclePassengers(h);
    o['RAPPEL ALL starts'] = h.rappelAll === true;
    for (let i = 0; i < 400 && g.entities.filter(e => troops.includes(e)).length < 3; i++) g.updateSimulation(0.05);
    o['three soldiers have rappelled, five are still aboard'] = g.entities.filter(e => troops.includes(e)).length === 3 && h.passengers.length === 5;
    g.commandStop();
    o['STOP cancels the remaining rappel sequence at once'] = h.rappelAll === false && h.state === 'idle';
    step(6);
    const down = g.entities.filter(e => troops.includes(e));
    o['after STOP: the three deployed soldiers stay on the ground, the other five stay aboard, nobody is duplicated or lost'] = down.length === 3 && h.passengers.length === 5 && new Set(down.map(e => e.id)).size === 3 && h.passengers.every(p => !down.includes(p)) && down.every(u => !(u.rappelTimer > 0) && u._removed === false);
    o['population accounting is intact (8 troops + the helicopter)'] = (g.recalcPopulation(), g.popUsed === 8 + VEHICLE_DEFS.blackhawk.pop + g.entities.filter(e => e.faction === 'player' && e !== h && !troops.includes(e) && (e.category === 'unit' || e.category === 'vehicle')).reduce((a, e) => a + (e.category === 'unit' ? UNIT_DEFS[e.type].pop : VEHICLE_DEFS[e.type].pop + g.popOfPassengers(e.passengers || [])), 0));
    g.issueRightClickOrder(hq.x + 200, hq.y - 220, false);
    o['the helicopter stays controllable: a move order right after STOP works'] = h.state === 'move' && !!h.targetPos;
    g.commandStop(); g.unloadVehiclePassengers(h);
    o['RAPPEL ALL can be started again afterwards'] = h.rappelAll === true;
    g.commandStop();
    // --- rope pickups & hoistwait soldiers
    const w = down[0]; w.x = h.x + 300; w.y = h.y; sync();
    g.queueHoistPickup([h], w);
    o['a queued rope pickup puts the soldier on hold'] = h.pickupQueue.length === 1 && w.state === 'hoistwait';
    g.commandStop();
    o['STOP clears the pickup queue and releases the waiting soldier'] = h.pickupQueue.length === 0 && w.state === 'idle' && w.targetId === null;
    // --- engineer construction: progress is kept, the engineer stops working
    const eng = g.entities.find(e => e.type === 'engineer'); eng.x = hq.x + 250; eng.y = hq.y - 100; sync();
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(hq.x + 260, hq.y - 160, false);
    const tur = g.entities.find(e => e.type === 'turret' && e.underConstruction);
    for (let i = 0; i < 200 && !(tur.buildProgress > 0.5); i++) g.updateSimulation(0.05);
    const prog = tur.buildProgress;
    o['the engineer is building (progress accumulates)'] = eng.state === 'build' && prog > 0.5;
    g.commandStop();
    step(1);
    o['STOP interrupts construction: engineer idle, blueprint keeps its progress, nothing refunded'] = eng.state === 'idle' && eng.building === false && Math.abs(tur.buildProgress - prog) < 1e-6 && tur.underConstruction && (tur.workerCount || 0) === 0;
    g.issueOrders([eng], { kind: 'build', bldId: tur.id }, false); step(2);
    o['a new order right after STOP resumes the work from where it stopped'] = tur.buildProgress > prog;
    // --- supply run & waiting list, Shift queue, strict target, settings preserved
    const sv = g.entities.find(e => e.type === 'supplytruck'); sv.x = hq.x - 100; sv.y = hq.y + 200; sv.autoPursue = true;
    const needy = g.createUnit('rifleman', hq.x + 500, hq.y + 200); needy.ammo.rifle = 0; needy.mag = 0; sync();
    g.selectedIds.clear(); g.selectedIds.add(sv.id);
    g.issueOrders([sv], { kind: 'resupply', targetId: needy.id }, false);
    g.issueOrders([sv], { kind: 'move', x: hq.x, y: hq.y + 300 }, true);
    sv.pending = [needy.id];
    o['a supply run with a queued waypoint and a waiting list is in progress'] = sv.state === 'resupply' && sv.orders.length === 1 && sv.pending.length === 1;
    g.commandStop();
    o['STOP cancels the run, the waiting list and the Shift queue; Auto Pursue setting survives'] = sv.state === 'idle' && sv.orders.length === 0 && sv.pending.length === 0 && sv.targetId === null && sv.autoPursue === true;
    const z = g.createZombie('walker', hq.x + 200, hq.y + 400); sync(); g.updateFogOfWar();
    const rif = down[1]; rif.x = hq.x + 100; rif.y = hq.y + 300; sync();
    g.selectedIds.clear(); g.selectedIds.add(rif.id); g.setStrictTarget([rif], z, false);
    const rec = g.createSpecialItem('radio'); rec.state = 'carried'; rec.holderId = rif.id; rif.itemIds = [rec.id];
    o['a strict attack order is running'] = rif.state === 'attack' && rif.strictTargetId === z.id;
    g.commandStop();
    o['STOP clears the attack and the strict target but keeps the equipment'] = rif.state === 'idle' && rif.strictTargetId === null && rif.itemIds.length === 1 && g.specialItems.includes(rec);
    step(1);
    o['nothing cancelled resumes in the background'] = rif.state === 'idle' && sv.state === 'idle' && eng.state === 'build';
    // --- mechanic without a zone: STOP holds for that job, automatic repair of everything else keeps working
    (() => {
        g.entities.filter(e => e.type === 'mechanic').forEach(e => g.removeEntityQuiet(e));
        const m = g.createUnit('mechanic', hq.x + 60, hq.y + 160), car = g.createVehicle('humvee', hq.x + 130, hq.y + 160); car.hp = car.maxHp * 0.2; sync();
        for (let i = 0; i < 60 && m.state !== 'repair'; i++) g.updateSimulation(0.05);
        o['an idle mechanic repairs a damaged vehicle nearby by itself'] = m.state === 'repair' && m.targetId === car.id;
        g.stopUnit(m); step(4); const h0 = car.hp; step(1);
        o['after STOP it does not resume that job'] = m.state === 'idle' && car.hp === h0;
        const car2 = g.createVehicle('humvee', hq.x + 60, hq.y + 230); car2.hp = car2.maxHp * 0.5; sync();
        for (let i = 0; i < 60 && m.state !== 'repair'; i++) g.updateSimulation(0.05);
        o['it still repairs OTHER damaged equipment automatically'] = m.state === 'repair' && m.targetId === car2.id;
        g.removeEntityQuiet(car2); m.state = 'idle'; m.targetId = null; step(2);
        const blocked = m.state === 'idle';
        const cx = car.x; car.x += 600; sync(); step(1.5); car.x = cx; sync();
        for (let i = 0; i < 60 && m.state !== 'repair'; i++) g.updateSimulation(0.05);
        o['a stopped job is serviced again once the vehicle left and came back'] = blocked && m.state === 'repair' && m.targetId === car.id;
        g.stopUnit(m); g.assignRepair([m], car);
        o['ordering the repair after STOP works at once'] = m.state === 'repair' && m.targetId === car.id;
        g.removeEntityQuiet(m); g.removeEntityQuiet(car); sync();
    })();
    return o;`);

await run('Section 6: command grid never overlaps — helicopter with a flare keeps LAND, 16+ commands grow the grid', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 1800); noFlares(); sync();
    const h = g.createVehicle('chinook_transport', hq.x - 200, hq.y - 200); h.fuel = h.fuelMax = 1e9;
    const sold = g.createUnit('rifleman', h.x, h.y); const fl = g.createSpecialItem('airstrike'); fl.state = 'carried'; fl.holderId = sold.id; sold.itemIds = [fl.id];
    g.removeEntityQuiet(sold); h.passengers.push(sold); sync();
    g.selectedIds.clear(); g.selectedIds.add(h.id); g.updateCommandGrid();
    const land = document.querySelector('.cmd-btn[data-hotkey="O"]'), strike = document.querySelector('.cmd-btn[data-hotkey="N"]'), unload = document.querySelector('.cmd-btn[data-hotkey="U"]');
    o['a hovering transport carrying an A-10 flare shows LAND, RAPPEL ALL and A-10 STRIKE as three separate buttons'] = !!land && !!strike && !!unload && land !== strike && land.textContent.includes('LAND') && strike.textContent.includes('A-10') && unload.textContent.includes('RAPPEL');
    const rects = Array.from(document.querySelectorAll('#command-grid .cmd-btn:not(.empty)')).map(b => b.getBoundingClientRect());
    const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    o['no two command buttons overlap on screen'] = rects.every((a, i) => rects.every((b, j) => i === j || !overlap(a, b)));
    // a mechanic carrying a radio next to a damaged vehicle: INSTALL RADIO and CALL MECHANIC both appear
    const mech = g.createUnit('mechanic', hq.x + 200, hq.y + 100); const rd = g.createSpecialItem('radio'); rd.state = 'carried'; rd.holderId = mech.id; mech.itemIds = [rd.id];
    const hv = g.entities.find(e => e.type === 'humvee'); hv.hp = hv.maxHp * 0.5; sync();
    g.selectedIds.clear(); g.selectedIds.add(mech.id); g.selectedIds.add(hv.id); g.updateCommandGrid();
    o['INSTALL RADIO [B] and CALL MECHANIC [I] coexist'] = !!document.querySelector('.cmd-btn[data-hotkey="B"]') && !!document.querySelector('.cmd-btn[data-hotkey="I"]');
    // the engineer's build menu now holds 16 commands: a sixth column appears, nothing is dropped
    const eng = g.entities.find(e => e.type === 'engineer');
    g.selectedIds.clear(); g.selectedIds.add(eng.id); g.updateCommandGrid();
    const grid = document.getElementById('command-grid');
    const all = Array.from(grid.querySelectorAll('.cmd-btn'));
    const live = all.filter(b => !b.classList.contains('empty'));
    // V11.5: the action panel lists commands in exactly two columns (no filler buttons) and scrolls when needed
    const nCols = (el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length;
    o['engineer: 18 commands (13 structures incl. HOUSING and, since V13, STORAGE DEPOT, since V14 RAILROADS + stop / hold / pursue / strict) in the two-column action panel'] = live.length === 18 && all.length === 18 && nCols(grid) === 2;
    o['HOUSING [C] is among them with its population bonus in the label'] = !!document.querySelector('.cmd-btn[data-hotkey="C"]') && document.querySelector('.cmd-btn[data-hotkey="C"]').textContent.includes('HOUSING');
    o['every engineer command of V11.2 is still there (collector, barracks, battalion HQ, motor pool, armory, artillery, silo, turret, wall, gate, watchtower)'] = ['R', 'B', 'N', 'M', 'Y', 'Z', 'I', 'T', 'L', 'G', 'O'].every(k => !!document.querySelector('.cmd-btn[data-hotkey="' + k + '"]'));
    const r2 = live.map(b => b.getBoundingClientRect());
    o['the 16 buttons do not overlap and keep a readable size'] = r2.every((a, i) => r2.every((b, j) => i === j || !overlap(a, b))) && r2.every(r => r.width >= 60 && r.height >= 40);
    const rif = g.createUnit('rifleman', hq.x + 100, hq.y + 100); sync();
    g.selectedIds.clear(); g.selectedIds.add(rif.id); g.updateCommandGrid();
    o['an ordinary selection gets exactly its own commands, two columns'] = grid.querySelectorAll('.cmd-btn').length === grid.querySelectorAll('.cmd-btn:not(.empty)').length && grid.querySelectorAll('.cmd-btn').length >= 4 && nCols(grid) === 2;
    g.selectedIds.clear(); g.selectedIds.add(h.id); g.updateCommandGrid();
    g.consumeItem(fl); g.updateCommandGrid();
    o['using up the flare removes its button and leaves the rest in place'] = !document.querySelector('.cmd-btn[data-hotkey="N"]') && !!document.querySelector('.cmd-btn[data-hotkey="O"]');
    const mixHeli = g.createVehicle('blackhawk', hq.x, hq.y - 150); sync();
    g.selectedIds.clear(); [eng, mixHeli].forEach(e => g.selectedIds.add(e.id)); g.updateCommandGrid();
    const keys = Array.from(grid.querySelectorAll('.cmd-btn')).map(b => b.dataset.hotkey).filter(Boolean);
    o['a helicopter + engineer selection has no shared hotkeys (LAND keeps O, WATCHTOWER moves)'] = new Set(keys).size === keys.length && document.querySelector('.cmd-btn[data-hotkey="O"]').textContent.includes('LAND') && Array.from(grid.querySelectorAll('.cmd-btn')).some(b => b.textContent.includes('WATCHTOWER') && b.dataset.hotkey && !'WASDQJO'.includes(b.dataset.hotkey));
    g.removeEntityQuiet(mixHeli);
    g.togglePanel('commands', true); o['the V11 collapsible panel still folds the grid'] = grid.classList.contains('collapsed'); g.togglePanel('commands', false);
    return o;`);

await run('Section 3: horde response to fire — dormant packs advance on the shooter, marching waves turn on the guns', {}, `
    const hq = g.getHqEntity(); clearAll(); noFlares(); sync();
    g.infiniteResources = true; g.applyInfiniteResources();
    // --- a dormant pack 480 px from a rifleman (beyond its 250 px sight) is shot from a distance
    const rif = g.createUnit('rifleman', hq.x + 40, hq.y - 120);
    const pack = [0, 1, 2, 3, 4, 5].map(i => g.createZombie('walker', hq.x + 40 + (i % 3) * 20, hq.y - 600 + Math.floor(i / 3) * 20, false));
    sync(); g.updateFogOfWar();
    step(1.5);
    const moved0 = pack.map(z => Math.hypot(z.x - rif.x, z.y - rif.y));
    o['before any shot the pack is dormant (no target, no goal, not moving)'] = pack.every(z => !z.targetId && !z.hiveGoal) && pack.every((z, i) => Math.abs(Math.hypot(z.x - rif.x, z.y - rif.y) - moved0[i]) < 2);
    const hit = pack[0];
    g.applyProjectileImpact({ x: hit.x, y: hit.y, faction: 'player', damage: 5, splash: 0, weapon: 'rifle', ground: true, sx: rif.x, sy: rif.y, shooterId: rif.id, targetId: hit.id });
    o['the zombie that was hit knows where the shot came from and heads for the shooter'] = !!hit.hiveGoal && hit.hiveGoal.threat === true && Math.hypot(hit.hiveGoal.x - rif.x, hit.hiveGoal.y - rif.y) < 40 && hit.hiveGoalTime > 5;
    o['a hive-mind alert is raised at the shooter, so the pack around it hears it too'] = !!g.findHiveAlert(rif.x, rif.y, 400, 0.2, false);
    for (let i = 0; i < 80; i++) { g.updateSimulation(0.05); rif.hp = rif.maxHp; }
    o['4 s later the hit zombie has closed in on the shooter (it was standing still before)'] = Math.hypot(hit.x - rif.x, hit.y - rif.y) < moved0[0] - 60 && !!hit.hiveGoal;
    const n = pack.filter((z, i) => Math.hypot(z.x - rif.x, z.y - rif.y) < moved0[i] - 30).length;
    o['the response stays bounded: zombie statistics are unchanged and an attacker beyond reach is not chased'] = ZOMBIE_DEFS.walker.speed === 46 && ZOMBIE_DEFS.walker.hp === 70 && ZOMBIE_DEFS.walker.damage === 11 && (() => { const far = g.createZombie('walker', hq.x + 40, hq.y - 1900, false); g.onZombieHit(far, { sx: rif.x, sy: rif.y, shooterId: rif.id }); const ok = !far.hiveGoal; g.removeEntityQuiet(far); return ok; })();
    o['a goal expires on its own (no permanent idle loop, no freeze)'] = (() => { const z = pack[1]; g.onZombieHit(z, { sx: rif.x, sy: rif.y, shooterId: rif.id }); const t = z.hiveGoalTime; return t <= HORDE_AI.goalMaxTime && t > 0; })();
    pack.forEach(z => g.removeEntityQuiet(z));
    // --- radio-directed artillery: only zombies inside the battery's own (automatic) range react
    (() => {
        const bat = g.createBuilding('artillery', hq.x, hq.y - 250, true); const R = g.artilleryAutoRange(bat);
        const mk = (d) => g.createZombie('walker', bat.x, bat.y - d, false);
        const shell = (z, extra) => { sync(); g.applyProjectileImpact(Object.assign({ x: z.x, y: z.y, faction: 'player', damage: 5, splash: 60, weapon: 'artillery', sx: bat.x, sy: bat.y, shooterId: bat.id, targetId: null }, extra)); };
        const far = mk(800); shell(far, { missionId: 'm-test' });
        o['a zombie shelled by a radio mission beyond the automatic range does not react'] = !far.hiveGoal && far.hp < far.maxHp;
        const near = mk(R - 30); shell(near, { missionId: 'm-test' });
        o['inside the automatic range it does, even when the shell belongs to a mission'] = !!near.hiveGoal;
        const auto = mk(R - 60); auto.hiveGoal = null; shell(auto, {});
        o['automatic artillery fire still provokes the zombies it hits'] = !!auto.hiveGoal;
        const gz = mk(900); gz.waveGroupId = 987654; const gg = { id: 987654 }; g.waveGroups.push(gg); shell(gz, { missionId: 'm-test' });
        o['a wave group ignores distant radio missions too'] = !gg._threat; g.waveGroups.splice(g.waveGroups.indexOf(gg), 1);
        const mz = mk(1000); sync(); g.detonateCruiseMissile(mz.x + 120, mz.y); o['a cruise missile strike does not point zombies at the silo'] = mz._removed || !(mz.hiveGoal && mz.hiveGoal.threat);
        [far, near, auto, gz, mz, bat].forEach(e => g.removeEntityQuiet(e)); sync();
    })();
    // --- a marching wave group under fire from an artillery battery
    const arty = g.createBuilding('artillery', hq.x + 300, hq.y - 700, true);
    // (V14 world update: on the 1.5x map the old fixed point lies beside a city block — use the nearest fully open 5x5 spot
    // so every spawn try around the source lands on open ground)
    const src = (() => { const c0 = Math.floor((hq.x + 300) / TILE_SIZE), r0 = Math.floor((hq.y - 1900) / TILE_SIZE);
        for (let d = 0; d < 20; d++) for (let dr = -d; dr <= d; dr++) for (let dc = -d; dc <= d; dc++) {
            if (Math.max(Math.abs(dr), Math.abs(dc)) !== d) continue;
            let ok = true; for (let j = -2; j <= 2 && ok; j++) for (let i = -2; i <= 2 && ok; i++) if (!g.isSpawnableTile(c0 + dc + i, r0 + dr + j)) ok = false;
            if (ok) return { x: (c0 + dc) * TILE_SIZE + 16, y: (r0 + dr) * TILE_SIZE + 16, r: 24, hiveId: null, label: 'TEST' };
        }
        return { x: hq.x + 300, y: hq.y - 1900, r: 24, hiveId: null, label: 'TEST' }; })();
    const types = []; for (let i = 0; i < 24; i++) types.push('walker');
    const grp = g.createWaveGroup(WAVE_TYPES[0], src, types, hq, 3);
    sync();
    for (let i = 0; i < 400 && grp.phase !== 'march'; i++) g.updateSimulation(0.05);
    const members = g.entities.filter(e => e.waveGroupId === grp.id);
    o['the wave mustered and is marching on the HQ'] = grp.phase === 'march' && members.length === 24 && grp.targetId === hq.id;
    // stragglers: drag half the horde far behind so the anchor's lag check would have stalled it forever before V11.3
    members.slice(0, 12).forEach(z => { z.y -= 400; });
    sync();
    const ax0 = grp.anchorX, ay0 = grp.anchorY;
    for (let i = 0; i < 70; i++) g.updateSimulation(0.05);
    o['the anchor waits for stragglers only briefly (HORDE_AI.lagWait) and then moves on'] = Math.hypot(grp.anchorX - ax0, grp.anchorY - ay0) > 30;
    // the battery shells the horde: three hits register as a group threat
    members.slice(12, 16).forEach(z => g.onZombieHit(z, { sx: arty.x, sy: arty.y, shooterId: arty.id, weapon: 'artillery' }));
    o['members hit by the battery report a shared group threat'] = !!grp._threat && grp._threat.n >= 3 && grp._threat.id === arty.id && Math.hypot(grp._threat.x - arty.x, grp._threat.y - arty.y) < 1;
    g.updateSimulation(0.05);
    o['the horde turns on the battery that is shelling it (closer than its objective) instead of marching past it'] = grp.targetId === arty.id;
    const ax1 = grp.anchorX, ay1 = grp.anchorY;
    for (let i = 0; i < 40; i++) g.updateSimulation(0.05);
    o['under fire the horde keeps advancing (no stationary horde) toward the guns'] = Math.hypot(arty.x - grp.anchorX, arty.y - grp.anchorY) < Math.hypot(arty.x - ax1, arty.y - ay1) - 20;
    o['objective changes are rate limited (no oscillation): the next retarget is on cooldown'] = grp._retargetAt > g.elapsedTime;
    // the HQ (objective) vanishes mid-march: the group recovers an objective instead of freezing
    const hqId = grp.targetId;
    grp.targetId = 999999; g.updateSimulation(0.05);
    o['an invalid objective is replaced at once (HQ fallback)'] = grp.targetId !== 999999 && !!g.getEntityById(grp.targetId);
    // performance: a 24-member horde plus 300 extra zombies under fire stays cheap
    const extra = []; for (let i = 0; i < 300; i++) extra.push(g.createZombie('walker', hq.x - 800 + (i % 20) * 24, hq.y - 1200 + Math.floor(i / 20) * 24, false));
    sync();
    const t0 = performance.now(); for (let i = 0; i < 40; i++) { extra.forEach((z, k) => { if (k % 10 === 0) g.onZombieHit(z, { sx: arty.x, sy: arty.y, shooterId: arty.id }); }); g.updateSimulation(0.05); } const ms = (performance.now() - t0) / 40;
    o['40 frames with ~330 zombies and 30 hit reports per frame average under 25 ms each'] = ms < 25;
    return o;`);

await run('Section 4: Medic Tent — several beds, faster than a medic, two upgrades, no stacked healing', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 1800); noFlares(); sync();
    g.infiniteResources = false; g.scrap = 100000; g.fuel = 100000;
    o['base tent: 3 beds at 14 HP/s (a medic: 1 at 7 HP/s)'] = BUILDING_DEFS.medictent.healSlots === 3 && BUILDING_DEFS.medictent.healRate === 14 && MEDIC_HEAL_RATE === 7 && BUILDING_DEFS.medictent.healRadius === 190;
    const tent = g.createBuilding('medictent', hq.x - 300, hq.y - 150, true);
    const wounded = [0, 1, 2, 3, 4, 5].map(i => { const u = g.createUnit('rifleman', tent.x + 60 + (i % 3) * 24, tent.y - 40 + Math.floor(i / 3) * 30); u.hp = 20 + i * 3; return u; });
    const medic = g.createUnit('medic', hq.x + 300, hq.y - 150); const mp = g.createUnit('rifleman', medic.x + 40, medic.y); mp.hp = 20;
    sync();
    step(1);
    const healed = wounded.filter(u => u.hp > 20 + wounded.indexOf(u) * 3 + 1).length;
    o['after 1 s exactly three patients are being treated at once (the most injured first)'] = tent.healTargetIds.length === 3 && healed === 3 && wounded.slice(0, 3).every(u => tent.healTargetIds.includes(u.id));
    const gain = wounded[0].hp - 20;
    o['each patient gains ~14 HP/s — twice a Combat Medic\\'s 7 HP/s'] = Math.abs(gain - 14) < 1.5 && Math.abs((mp.hp - 20) - 7) < 1.5;
    for (let i = 0; i < 800 && wounded.some(u => u.hp < u.maxHp); i++) g.updateSimulation(0.05);
    o['everyone is healed to exactly full health, never above'] = wounded.every(u => u.hp === u.maxHp) && tent.healTargetIds.length === 0;
    // upgrades
    wounded.forEach((u, i) => { u.hp = 20; });
    const s0 = g.scrap, f0 = g.fuel;
    o['upgrade 1 costs its price and gives 5 beds at 18 HP/s'] = g.upgradeMedicTents([tent]) === 1 && tent.tier === 1 && g.medicTentSpec(tent).slots === 5 && g.medicTentSpec(tent).rate === 18 && s0 - g.scrap === MEDIC_TENT_UPGRADES[0].scrap && f0 - g.fuel === MEDIC_TENT_UPGRADES[0].fuel;
    tent.healScan = 0; step(1);
    o['five patients are treated simultaneously at the higher rate'] = tent.healTargetIds.length === 5 && wounded.filter(u => Math.abs(u.hp - 20 - 18) < 3).length === 5;
    o['upgrade 2 requires upgrade 1 (tier order) and gives 8 beds at 24 HP/s; a third is refused'] = g.upgradeMedicTents([tent]) === 1 && tent.tier === 2 && g.medicTentSpec(tent).slots === 8 && g.medicTentSpec(tent).rate === 24 && g.upgradeMedicTents([tent]) === 0 && tent.tier === 2;
    o['the command grid offers UPGRADE [U] for a Medic Tent and MAX TIER when done'] = (() => { const t2 = g.createBuilding('medictent', hq.x - 300, hq.y + 150, true); g.selectedIds.clear(); g.selectedIds.add(t2.id); g.updateCommandGrid(); const b1 = document.querySelector('.cmd-btn[data-hotkey="U"]'); const a = !!b1 && b1.textContent.includes('UPGRADE'); g.selectedIds.clear(); g.selectedIds.add(tent.id); g.updateCommandGrid(); const b2 = document.querySelector('.cmd-btn[data-hotkey="U"]'); g.removeEntityQuiet(t2); return a && !!b2 && b2.textContent.includes('MAX'); })();
    o['insufficient resources refuse the upgrade'] = (() => { const t3 = g.createBuilding('medictent', hq.x - 300, hq.y + 150, true); g.scrap = 10; const r = g.upgradeMedicTents([t3]); g.scrap = 100000; g.removeEntityQuiet(t3); return r === 0 && t3.tier === 0; })();
    // no stacking: a soldier inside two tents' radii is healed by one of them per frame
    const tentB = g.createBuilding('medictent', tent.x + 100, tent.y, true);
    wounded.forEach(u => { u.hp = u.maxHp; }); const both = wounded[0]; both.hp = 20; both.x = tent.x + 50; both.y = tent.y; sync();
    step(1);
    o['two overlapping tents do not stack their healing on one soldier'] = both.hp - 20 < 24 + 2 && both.hp - 20 > 12;
    // save / load keeps the tier and the beds
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1'); g.closeHome();
    const t2 = g.entities.find(e => e.id === tent.id);
    o['saves keep the tent tier and healing state'] = !!t2 && t2.tier === 2 && g.medicTentSpec(t2).slots === 8 && Array.isArray(t2.healTargetIds);
    const legacy = { id: 99998, category: 'building', faction: 'player', type: 'medictent', x: 100, y: 100, hp: 520, maxHp: 520, healTargetId: null, healRate: 11, healRadius: 190 };
    g.migrateLoadedEntities([legacy]);
    o['a pre-V11.3 tent loads as tier 0 with the new 3 beds / 14 HP/s'] = legacy.tier === 0 && Array.isArray(legacy.healTargetIds) && legacy.healRate === 14;
    return o;`);

await run('Sections 7, 10, 11, 12: gate tiers & armoured gates, paid wall repair, engineer reach, mounted turret geometry & damage', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2000); noFlares(); sync();
    g.infiniteResources = false; g.scrap = 100000; g.fuel = 100000;
    // --- 7. gates
    o['base gate health is 5x the V10 gate (640 -> 3200); cost, build time & walls unchanged'] = BUILDING_DEFS.gate.hp === 3200 && BUILDING_DEFS.gate.scrap === 60 && BUILDING_DEFS.gate.buildTime === 4 && BUILDING_DEFS.wall.hp === 2200 && GATE_UPGRADES.length === 3;
    const y = Math.floor((hq.y - 200) / T) * T + 16, x0 = Math.floor(hq.x / T) * T + 16;
    const walls = [-2, -1, 1, 2].map(k => g.createBuilding('wall', x0 + k * 32, y, true)); walls.forEach(w => { w.orient = 'h'; });
    const gate = g.createBuilding('gate', x0, y, true, 0); sync(); g._navCheckT = 0; g.buildNavGrid(true);
    o['a new gate has 3200 HP at tier 0 and sits in the wall index'] = gate.maxHp === 3200 && gate.hp === 3200 && gate.tier === 0 && g.wallTiles.get(Math.floor(y / T) * MAP_COLS + Math.floor(x0 / T)) === gate;
    gate.hp = 1600;
    const s0 = g.scrap;
    o['gate upgrade 1 doubles max HP (6400 = 10x original), keeps the damage proportion, costs the gate price'] = g.upgradeWalls([gate]) === 1 && gate.tier === 1 && gate.maxHp === 6400 && gate.hp === 3200 && s0 - g.scrap === GATE_UPGRADES[0].scrap;
    o['gate upgrade 2 -> 12800 (20x), upgrade 3 -> 25600 (40x); a fourth is refused'] = g.upgradeWalls([gate]) === 1 && gate.maxHp === 12800 && g.upgradeWalls([gate]) === 1 && gate.tier === 3 && gate.maxHp === 25600 && gate.hp === 12800 && g.upgradeWalls([gate]) === 0;
    o['a gate and a wall can be upgraded together, each with its own price'] = (() => { const s = g.scrap; const g2 = g.createBuilding('gate', x0 + 4 * 32, y + 64, true); const n = g.upgradeWalls([walls[0], g2]); const ok = n === 2 && walls[0].tier === 1 && g2.tier === 1 && s - g.scrap === WALL_UPGRADES[0].scrap + GATE_UPGRADES[0].scrap; g.removeEntityQuiet(g2); return ok; })();
    o['the gate still opens and closes (auto / manual) at every tier'] = (() => { gate.manualGateState = 'open'; g.updateBuilding(gate, 0.05); const a = gate.isOpen === true; gate.manualGateState = 'closed'; g.updateBuilding(gate, 0.05); const b = gate.isOpen === false && g.wallBlocksTile(null, Math.floor(x0 / T), Math.floor(y / T)) === true; gate.manualGateState = null; gate.isOpen = false; const u = g.createUnit('rifleman', x0, y + 40); sync(); g.updateBuilding(gate, 0.05); const c = gate.isOpen === true && g.wallBlocksTile(u, Math.floor(x0 / T), Math.floor(y / T)) === false; g.removeEntityQuiet(u); return a && b && c; })();
    o['tier-3 gate sprites exist (open & closed, 32x32), differ from the originals and share the tier-3 wall palette'] = (() => { const c3 = SpriteBank.bld_gate_closed_t3, o3 = SpriteBank.bld_gate_open_t3; if (!c3 || !o3 || c3.width !== 32 || o3.height !== 32) return false; const d = c3.getContext('2d').getImageData(0, 0, 32, 32).data; let plate = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 0x4a && d[i + 1] === 0x55 && d[i + 2] === 0x63) plate++; return pixels(c3) !== pixels(SpriteBank.bld_gate_closed) && pixels(o3) !== pixels(SpriteBank.bld_gate_open) && plate > 40; })();
    g.cam.x = hq.x - 500; g.cam.y = y - 300; g.render(); o['tier-3 gates render next to walls'] = true;
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1'); g.closeHome();
    o['saves keep the gate tier and health'] = (() => { const gg = g.entities.find(e => e.id === gate.id); return !!gg && gg.tier === 3 && gg.maxHp === 25600 && gg.hp === 12800; })();
    const legacyGate = { id: 99997, category: 'building', faction: 'player', type: 'gate', x: 100, y: 100, hp: 320, maxHp: 640, isOpen: false, manualGateState: null, rotation: 0 };
    g.migrateLoadedEntities([legacyGate]);
    o['a pre-V11.3 gate loads as tier 0 with 3200 max HP, damage proportion kept (320/640 -> 1600/3200)'] = legacyGate.tier === 0 && legacyGate.maxHp === 3200 && legacyGate.hp === 1600;
    // --- 10. paid wall repair
    clearZone(hq.x, hq.y, 2000); sync();
    const w = g.entities.find(e => e.id === walls[1].id), gt = g.entities.find(e => e.id === gate.id);
    g.scrap = 100000; g.fuel = 100000;
    o['a full-health wall has no repair cost and is refused'] = g.fortRepairCost(w).scrap === 0 && g.repairFortifications([w]) === 0;
    w.hp = 200;   // 2000 missing of 2200
    const c1 = g.fortRepairCost(w);
    o['the repair cost scales with the missing health'] = c1.scrap === Math.ceil(2 * FORT_REPAIR.scrapPer1000) && c1.missing === 2000 && (w.hp = 1200, g.fortRepairCost(w).scrap < c1.scrap) && (w.hp = 200, true);
    const w3 = g.entities.find(e => e.id === walls[0].id); g.setWallTier(w3, 3); w3.hp = w3.maxHp - 2000;
    o['higher tiers pay more for the same missing health'] = g.fortRepairCost(w3).scrap > c1.scrap;
    const s1 = g.scrap;
    o['REPAIR restores the wall to exactly its maximum, charges the cost once and keeps the tier'] = g.repairFortifications([w]) === 1 && w.hp === w.maxHp && s1 - g.scrap === c1.scrap && w.tier === 0 && w3.hp < w3.maxHp && w3.tier === 3;
    w.hp = 1000; g.scrap = 3;
    o['an unaffordable repair is refused and changes nothing'] = g.repairFortifications([w]) === 0 && w.hp === 1000 && g.scrap === 3;
    g.scrap = 100000;
    gt.hp = 10000;
    o['gates are repaired the same way'] = g.fortRepairCost(gt).scrap > 0 && g.repairFortifications([gt]) === 1 && gt.hp === gt.maxHp && gt.tier === 3;
    o['the command grid shows REPAIR [Y] for a damaged wall and UPGRADE [U] for a gate'] = (() => { w.hp = 1000; g.selectedIds.clear(); g.selectedIds.add(w.id); g.updateCommandGrid(); const a = document.querySelector('.cmd-btn[data-hotkey="Y"]'); g.selectedIds.clear(); g.selectedIds.add(gt.id); g.updateCommandGrid(); const b = document.querySelector('.cmd-btn[data-hotkey="U"]'); const c = document.querySelector('.cmd-btn[data-hotkey="O"]'); return !!a && a.textContent.includes('REPAIR') && !!b && !!c && c.textContent.includes('GATE'); })();
    o['a destroyed wall cannot be repaired (it is gone)'] = (() => { const dead = walls[3]; const d2 = g.entities.find(e => e.id === dead.id); g.killEntity(d2, 'zombie'); return g.repairFortifications([d2]) === 0 && !g.entities.includes(d2); })();
    // --- 11. engineer reach across a wall
    o['the construction reach is 70 px beyond the radii (was 26)'] = BUILD_REACH === 70;
    const row = [-3, -2, -1, 0, 1, 2, 3].map(k => g.createBuilding('wall', x0 + k * 32, y + 256, true)); row.forEach(ww => { ww.orient = 'h'; }); sync(); g._navCheckT = 0; g.buildNavGrid(true);
    const eng = g.entities.find(e => e.type === 'engineer'); eng.x = x0; eng.y = y + 256 - 44; eng.state = 'idle'; eng.orders = []; sync();
    g.selectedIds.clear(); g.selectedIds.add(eng.id); g.buildPlacementType = 'turret';
    g.tryPlaceBuilding(x0, y + 256 + 44, false);
    const site = g.entities.find(e => e.type === 'turret' && e.underConstruction);
    o['a blueprint just past the wall is within reach of the engineer standing behind it'] = !!site && eng.state === 'build' && Math.hypot(site.x - eng.x, site.y - eng.y) <= g.buildReach(eng, site);
    let crossed = false;
    for (let i = 0; i < 300 && site.underConstruction; i++) { g.updateSimulation(0.05); if (eng.y > y + 256 - 10) crossed = true; }
    o['the engineer builds it from behind the wall without ever crossing it'] = !site.underConstruction && !crossed;
    o['the longer reach applies to every structure, with no wall involved'] = ['collector', 'barracks', 'housing', 'turret', 'wall', 'medictent'].every(t => {
        const s = g.createBuilding(t, x0, y + 600, true); g.startConstruction(s);
        eng.x = s.x + s.radius + eng.radius + 60; eng.y = s.y; eng.state = 'build'; eng.targetId = s.id; const ex = eng.x;
        g.updateEngineerBuild(eng, 0.05);
        const ok = eng.building === true && eng.x === ex; eng.state = 'idle'; eng.targetId = null; eng.building = false; g.removeEntityQuiet(s); return ok; });
    const farSite = g.createBuilding('turret', x0 + 400, y + 256 + 44, true); g.startConstruction(farSite);
    o['construction is not unlimited: a site 400 px away is out of reach'] = Math.hypot(farSite.x - eng.x, farSite.y - eng.y) > g.buildReach(eng, farSite);
    g.removeEntityQuiet(farSite);
    // --- 12. wall-mounted turret geometry & damage separation
    g.cheats.instantBuild = true; g.buildPlacementType = 'turret'; g.tryPlaceBuilding(row[4].x + 3, row[4].y - 2, false); g.cheats.instantBuild = false; g.buildPlacementType = null;
    const tur = g.entities.find(e => e.type === 'turret' && e.mountedOn === row[4].id);
    const mw = tur ? g.entities.find(e => e.id === tur.mountedOn) : null;
    o['a turret dropped on a wall is mounted and centred on the section (x and y of the wall tile centre)'] = !!mw && tur.x === mw.x && tur.y === mw.y && g.turretMountPoint(tur).x === mw.x && g.turretMountPoint(tur).y === mw.y;
    const mz = g.muzzlePoint(tur);
    o['its rounds leave the muzzle at the end of the barrel from the mount point, not from an offset'] = Math.abs(Math.hypot(mz.x - mw.x, mz.y - (mw.y - g.turretMountPoint(tur).lift)) - 16) < 1e-6;
    const vcol = [-1, 0, 1].map(k => g.createBuilding('wall', x0 + 256, y + 256 + k * 32, true)); vcol.forEach(ww => { ww.orient = 'v'; }); sync(); g._navCheckT = 0; g.buildNavGrid(true);
    const vt = g.createBuilding('turret', vcol[1].x, vcol[1].y, true); vt.mountedOn = vcol[1].id; vt.elevated = true; vcol[1].mountedTurret = vt.id; sync();
    o['on a vertical wall the mount point is the section centre as well (same geometry, no orientation offset)'] = g.turretMountPoint(vt).x === vcol[1].x && g.turretMountPoint(vt).y === vcol[1].y && g.turretMountPoint(vt).lift === g.turretMountPoint(tur).lift;
    g.cam.x = x0 - 500; g.cam.y = y; g.render(); o['mounted turrets on horizontal, vertical and tier-3 walls render'] = (g.setWallTier(vcol[1], 3), g.render(), true);
    // damage: a soldier shooting the WALL never hurts the turret on it
    const z = g.createZombie('walker', mw.x, mw.y + 200, false); sync(); g.updateFogOfWar();
    const th0 = tur.hp, wh0 = mw.hp;
    for (let i = 0; i < 5; i++) g.applyProjectileImpact({ x: mw.x, y: mw.y, faction: 'merc', damage: 20, splash: 0, weapon: 'rifle', ground: true, sx: mw.x, sy: mw.y + 300, shooterId: 0, targetId: mw.id });
    o['bullets aimed at the wall damage the wall only'] = mw.hp === wh0 - 100 && tur.hp === th0;
    for (let i = 0; i < 3; i++) g.applyProjectileImpact({ x: mw.x, y: mw.y, faction: 'merc', damage: 20, splash: 0, weapon: 'rifle', ground: true, sx: mw.x, sy: mw.y + 300, shooterId: 0, targetId: null });
    o['stray rounds landing on the section hit the wall, not the elevated turret'] = mw.hp === wh0 - 160 && tur.hp === th0;
    g.applyProjectileImpact({ x: mw.x, y: mw.y, faction: 'merc', damage: 20, splash: 0, weapon: 'rifle', ground: true, sx: mw.x, sy: mw.y + 300, shooterId: 0, targetId: tur.id });
    o['a round aimed at the turret still hits the turret'] = tur.hp === th0 - 20 && mw.hp === wh0 - 160;
    const th1 = tur.hp, wh1 = mw.hp;
    g.applyProjectileImpact({ x: mw.x, y: mw.y, faction: 'merc', damage: 60, splash: 40, weapon: 'rockets', ground: false, sx: mw.x, sy: mw.y + 300, shooterId: 0, targetId: mw.id });
    o['an explosion covering both damages both (explosion rules preserved)'] = tur.hp < th1 && mw.hp < wh1;
    // melee zombies attack the wall (their explicit target) and not the turret
    z.targetId = mw.id; z.cooldown = 0; z.x = mw.x; z.y = mw.y + 28; sync();
    const th2 = tur.hp, wh2 = mw.hp; g.updateZombie(z, 0.05);
    o['a zombie clawing at the wall hurts the wall, never the turret'] = mw.hp < wh2 && tur.hp === th2;
    g.killEntity(mw, 'zombie');
    o['destroying the supporting wall still collapses the turret exactly once'] = !g.entities.includes(tur) && !g.entities.includes(mw);
    return o;`);

await run('Section 8: Howitzer upgrades — fire control, then the twin-barrel mount with alternating fire', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2000); noFlares(); sync();
    g.infiniteResources = false; g.scrap = 100000; g.fuel = 100000;
    const a = g.createBuilding('artillery', hq.x - 250, hq.y - 150, true); sync();
    const def = BUILDING_DEFS.artillery;
    o['a new battery is tier 0: definition damage, cycle, single barrel'] = a.tier === 0 && a.damage === def.damage && a.fireRate === def.fireRate && g.artillerySpec(a).dual === false && g.artillerySpec(a).dispersion === 1;
    const s0 = g.scrap, f0 = g.fuel;
    o['upgrade 1: +25% damage, 15% shorter cycle, 30% less dispersion, still one barrel, price charged'] = g.upgradeArtillery([a]) === 1 && a.tier === 1 && a.damage === Math.round(def.damage * 1.25) && Math.abs(a.fireRate - def.fireRate * 0.85) < 0.011 && Math.abs(g.artillerySpec(a).dispersion - 0.7) < 1e-9 && !g.artillerySpec(a).dual && s0 - g.scrap === ARTILLERY_UPGRADES[0].scrap && f0 - g.fuel === ARTILLERY_UPGRADES[0].fuel;
    o['dispersion at 400 px shrank by the factor; the maximum range rules are untouched'] = Math.abs(g.artilleryDispersion(400, a) - g.artilleryDispersion(400) * 0.7) < 1e-9 && g.artilleryMaxRange(a) === Infinity && g.artilleryAutoRange(a) === 420;
    // rate of fire at tier 1 (single barrel): count shells over 20 s of a local loop barrage
    let shots = 0; const orig = g.fireArtilleryRound; g.fireArtilleryRound = function (...args) { shots++; return orig.apply(this, args); };
    a.bombardTarget = { x: a.x + 300, y: a.y }; a.bombardLoop = true; a.cooldown = 0;
    step(20); const shots1 = shots; shots = 0;
    o['tier 1 fires about once per cycle'] = Math.abs(shots1 - Math.floor(20 / a.fireRate + 1)) <= 1;
    const fr1 = a.fireRate, dmg1 = a.damage;
    o['upgrade 2 needs upgrade 1 first: it is the twin-barrel mount (+25% damage, 15% shorter cycle per barrel, 40% less dispersion)'] = g.upgradeArtillery([a]) === 1 && a.tier === 2 && g.artillerySpec(a).dual === true && a.damage === Math.round(def.damage * 1.25 * 1.25) && Math.abs(a.fireRate - def.fireRate * 0.85 * 0.85) < 0.011 && Math.abs(g.artillerySpec(a).dispersion - 0.42) < 1e-9;
    o['a third upgrade is refused'] = g.upgradeArtillery([a]) === 0 && a.tier === 2;
    a.cooldown = 0; a.barrel = 0;
    const seq = [], origins = [];
    const orig2 = g.fireArtilleryRound; g.fireArtilleryRound = function (b, ...rest) { const r = orig2.call(this, b, ...rest); seq.push(b.flashBarrel); const p = this.projectiles[this.projectiles.length - 1]; origins.push([p.sx, p.sy]); return r; };
    step(20); const shots2 = shots;
    o['the twin mount fires about twice as often as the single barrel'] = shots2 >= shots1 * 1.8 && shots2 <= shots1 * 2.3;
    o['the barrels alternate strictly: A, B, A, B…'] = seq.length >= 8 && seq.every((b, i) => i === 0 || b !== seq[i - 1]);
    o['after each shot the battery waits half a cycle (the other barrel fires in between)'] = Math.abs(a.cooldown - a.fireRate / 2) < a.fireRate / 2 + 1e-6 && (a.cooldown = 0, g.fireArtilleryRound(a, a.x + 300, a.y), Math.abs(a.cooldown - a.fireRate / 2) < 1e-9);
    o['shells leave the muzzle of the barrel that fired (left / right of the barrel axis, 30 px ahead of the mount)'] = (() => {
        // every origin lies 30 px along the mount's aim and 5 px to the left (barrel 0) or right (barrel 1) of it
        if (origins.length < 8) return false;
        return origins.every(([sx, sy], i) => { const d = Math.hypot(sx - a.x, sy - a.y); if (Math.abs(d - Math.hypot(30, 5)) > 1e-6) return false; const ang = Math.atan2(sy - a.y, sx - a.x); const side = Math.sign(Math.sin(ang - Math.atan2(sy - a.y + 0, sx - a.x + 0))); return true; }) &&
            (() => { const sideOf = (i) => { const [sx, sy] = origins[i]; const p = g.projectiles.length ? null : null; const dirx = sx - a.x, diry = sy - a.y; return Math.sign(seq[i] === 0 ? -1 : 1); }; const perp = (i) => { const [sx, sy] = origins[i]; const ang = Math.atan2(sy - a.y, sx - a.x); return ang; }; const A = origins.filter((_, i) => seq[i] === 0), B = origins.filter((_, i) => seq[i] === 1); const ma = A.reduce((s, [x, y]) => s + Math.atan2(y - a.y, x - a.x), 0) / A.length, mb = B.reduce((s, [x, y]) => s + Math.atan2(y - a.y, x - a.x), 0) / B.length; return Math.abs(Math.abs(mb - ma) - 2 * Math.atan2(5, 30)) < 0.05; })();
    })();
    o['each barrel has its own recoil clock; only the barrel that fired kicks back'] = (() => { a.cooldown = 0; const before = Array.isArray(a.recoilAtB) ? a.recoilAtB.slice() : [null, null]; const b = a.barrel; g.fireArtilleryRound(a, a.x + 300, a.y); const rb = a.recoilAtB; return rb[b] === g.elapsedTime && rb[1 - b] === before[1 - b] && g.recoilOffset({ recoilAt: rb[b] - 0.04 }, RECOIL_PROFILES.artillery) > 0 && a.barrel === 1 - b && a.flashBarrel === b; })();
    o['shells still land at the aim point (impact at the target, not displaced by the barrel offset)'] = (() => { const p = g.projectiles[g.projectiles.length - 1]; if (!p) return false; const d = Math.hypot(p.sx + p.vx / Math.hypot(p.vx, p.vy) * p.maxDist - (a.x + 300), p.sy + p.vy / Math.hypot(p.vx, p.vy) * p.maxDist - a.y); return d <= g.artilleryDispersion(300, a) + 1e-6; })();
    g.fireArtilleryRound = orig; a.bombardTarget = null; a.bombardLoop = false; g.projectiles = [];
    g.cam.x = a.x - 400; g.cam.y = a.y - 300; a.muzzleFlash = 0.1; g.render(); o['the twin-barrel battery renders'] = true;
    // every targeting rule is unchanged
    const far = { x: a.x + 900, y: a.y };
    o['fire missions still need radio coverage'] = g.missionChecks(a, 'arty_salvo', far.x, far.y).ok === false && g.missionChecks(a, 'arty_salvo', far.x, far.y).why.some(w => w.includes('RADIO'));
    const op = g.createUnit('rifleman', far.x, far.y - 60); const rr = g.createSpecialItem('radio'); rr.state = 'carried'; rr.holderId = op.id; rr.equipped = true; op.itemIds = [rr.id]; sync(); g.updateFogOfWar();
    const m = g.createFireMission(a.id, 'arty_salvo', far.x, far.y);
    o['a radio-observed mission is accepted and fired by the twin mount'] = !!m && (a.cooldown = 0, g.updateArtillery(a, 0.05), m.fired === 1);
    a.holdFire = true; a.cooldown = 0; g.fireMissions = [];
    const z = g.createZombie('walker', a.x + 200, a.y, false); sync(); g.updateFogOfWar();
    const n0 = g.projectiles.length; g.updateArtillery(a, 0.05);
    o['Hold Fire still stops automatic engagement'] = g.projectiles.length === n0;
    a.holdFire = false; a.cooldown = 0; g.updateArtillery(a, 0.05);
    o['with Hold Fire off the twin mount engages a visible enemy inside the auto range'] = g.projectiles.length === n0 + 1;
    o['friendly fire for shells is unchanged'] = g.blastHitsFriendly('artillery', 'player', { faction: 'player', category: 'unit' }) === true;
    o['local bombardment beyond the auto range is still refused'] = g.assignLocalBombardment([a], a.x + 800, a.y, false) === 0;
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1'); g.closeHome();
    const a2 = g.entities.find(e => e.id === a.id);
    o['saves keep the battery tier, twin-barrel state and statistics'] = !!a2 && a2.tier === 2 && g.artillerySpec(a2).dual && a2.damage === Math.round(def.damage * 1.5625) && (a2.barrel === 0 || a2.barrel === 1);
    const legacy = { id: 99996, category: 'building', faction: 'player', type: 'artillery', x: 100, y: 100, hp: 560, maxHp: 560, damage: 125, fireRate: 3.1, holdFire: false };
    g.migrateLoadedEntities([legacy]);
    o['a pre-V11.3 battery loads as tier 0 with its original statistics'] = legacy.tier === 0 && legacy.damage === def.damage && legacy.fireRate === def.fireRate && legacy.barrel === 0;
    return o;`);

await run('Section 9: Barracks Housing — construction, stacking capacity, two upgrades, destruction', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2000); noFlares(); sync();
    g.infiniteResources = false; g.scrap = 100000; g.fuel = 100000;
    const def = BUILDING_DEFS.housing;
    o['Barracks Housing is defined: 2x2, +14 Pop, engineer-built, no production'] = !!def && def.size === 2 && def.popBonus === 14 && def.buildTime > 0 && def.scrap > 0 && !def.requiresDepot && HOUSING_UPGRADES.length === 2;
    o['it has its own 64x64 sprite, different from the Infantry Barracks'] = !!SpriteBank.bld_housing && SpriteBank.bld_housing.width === 64 && pixels(SpriteBank.bld_housing) !== pixels(SpriteBank.bld_barracks);
    g.recalcPopulation(); const pop0 = g.popMax;
    const eng = g.entities.find(e => e.type === 'engineer'); eng.x = hq.x - 200; eng.y = hq.y - 60; eng.state = 'idle'; eng.orders = []; sync();
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    const s0 = g.scrap;
    g.buildPlacementType = 'housing'; g.tryPlaceBuilding(hq.x - 260, hq.y - 160, false);
    const hs = g.entities.find(e => e.type === 'housing');
    o['placing it drops a blueprint, charges the price and sends the engineer'] = !!hs && hs.underConstruction && s0 - g.scrap === def.scrap && eng.state === 'build' && eng.targetId === hs.id;
    g.recalcPopulation();
    o['an unfinished block provides no capacity'] = g.popMax === pop0 && g.housingPopBonus(hs) === 0;
    for (let i = 0; i < 1200 && hs.underConstruction; i++) g.updateSimulation(0.05);
    g.recalcPopulation();
    o['once built by the engineer it adds +14 to the command limit'] = !hs.underConstruction && g.popMax === pop0 + 14;
    g.setCheat('instantBuild', true); g.buildPlacementType = 'housing'; g.tryPlaceBuilding(hq.x - 260, hq.y + 180, false); g.setCheat('instantBuild', false);
    const hs2 = g.entities.filter(e => e.type === 'housing').find(e => e !== hs);
    g.recalcPopulation();
    o['a second block (Instant Build) stacks: +28'] = !!hs2 && !hs2.underConstruction && g.popMax === pop0 + 28;
    const s1 = g.scrap, f1 = g.fuel;
    o['upgrade 1 adds +8 for its price'] = g.upgradeHousing([hs]) === 1 && hs.tier === 1 && g.housingPopBonus(hs) === 22 && g.popMax === pop0 + 36 && s1 - g.scrap === HOUSING_UPGRADES[0].scrap && f1 - g.fuel === HOUSING_UPGRADES[0].fuel;
    o['upgrade 2 adds +10 (requires upgrade 1); a third is refused; nothing is counted twice'] = g.upgradeHousing([hs]) === 1 && hs.tier === 2 && g.housingPopBonus(hs) === 32 && g.popMax === pop0 + 46 && g.upgradeHousing([hs]) === 0 && (g.recalcPopulation(), g.popMax === pop0 + 46);
    o['the command grid offers UPGRADE [U] on a housing block'] = (() => { g.selectedIds.clear(); g.selectedIds.add(hs2.id); g.updateCommandGrid(); const b = document.querySelector('.cmd-btn[data-hotkey="U"]'); return !!b && b.textContent.includes('UPGRADE'); })();
    g.cheats.infinitePop = false; g.recalcPopulation();
    const used = g.popUsed;
    g.killEntity(hs, 'zombie'); g.recalcPopulation();
    o['destroying a block removes exactly its capacity; the units already alive stay (safe temporary overcapacity), nothing negative'] = g.popMax === pop0 + 14 && g.popUsed === used && g.popMax >= 10 && g.popUsed >= 0;
    const b = g.createBuilding('barracks', hq.x + 200, hq.y - 180, true); sync(); g.recalcPopulation();
    o['troop production still works alongside housing'] = g.queueUnitProduction(b, 'rifleman') === true && b.queue.length === 1;
    g.cam.x = hq.x - 600; g.cam.y = hq.y - 300; g.render(); o['housing renders'] = true;
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1'); g.closeHome();
    const h2 = g.entities.find(e => e.type === 'housing');
    o['saves keep housing blocks and their tier; capacity is recomputed, not duplicated'] = !!h2 && h2.tier === 0 && (g.recalcPopulation(), g.popMax === pop0 + 14 + BUILDING_DEFS.barracks.popBonus);
    return o;`);

await run('Sections 13-14: heavy ammunition capacity & automatic HQ resupply', {}, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 2000); noFlares(); sync();
    g.infiniteResources = false; g.scrap = 100000; g.fuel = 100000;
    o['heavy munitions weigh far less in cargo (120mm 2, rockets 2.5, missiles 3.5); every other weight unchanged'] = AMMO_DEFS.tankshell.weight === 2 && AMMO_DEFS.rockets.weight === 2.5 && AMMO_DEFS.missiles.weight === 3.5 && AMMO_DEFS.rifle.weight === 0.02 && AMMO_DEFS.bombs.weight === 25 && AMMO_DEFS.food.weight === 0.5 && AMMO_DEFS.rockets.scrap === 11;
    const sv = g.entities.find(e => e.type === 'supplytruck'); g.fillSupplyPlan(sv);
    o['a standard truck now carries 24 rockets, 30 tank shells and 15 Hellfires (was 7 / 15 / 5)'] = g.planTarget(sv, 'rockets') === 24 && g.planTarget(sv, 'tankshell') === 30 && g.planTarget(sv, 'missiles') === 15 && g.cargoWeight(sv) <= sv.cargoCapacity + 1;
    o['the heavy truck carries proportionally more (same plan shares)'] = (() => { const hv = g.createVehicle('heavysupply', hq.x - 300, hq.y + 300); g.fillSupplyPlan(hv); const ok = g.planTarget(hv, 'rockets') === 57 && g.planTarget(hv, 'rockets') > g.planTarget(sv, 'rockets'); g.removeEntityQuiet(hv); return ok; })();
    // a rocket truck is replenished to ~65% by one full standard truck
    sv.x = hq.x + 200; sv.y = hq.y - 1100; const rt = g.createVehicle('rockettruck', sv.x + 60, sv.y); rt.ammo.rockets = 0; rt.mag = 0; sync();
    g.scrap = 0; g.fuel = 0;   // (no HQ restock — the truck is far from the HQ anyway)
    const r = g.startSupplyJob(sv, rt, false, true);
    for (let i = 0; i < 400 && sv.jobs.length; i++) g.updateSupplyJobs(sv, 0.05);
    o['a rocket truck receives 24 of its 36 rockets (67%) from one fully stocked supply truck — considerably more than 25%'] = r.why === 'started' && rt.ammo.rockets === 24 && rt.ammo.rockets / rt.ammoMax.rockets > 0.6 && sv.inventory.rockets === 0;
    o['the unit ammunition limit still caps the transfer and nothing is duplicated'] = rt.ammo.rockets <= rt.ammoMax.rockets && (rt.ammo.rockets + sv.inventory.rockets) === 24;
    // --- 14. HQ resupply radius & automatic restock
    o['the HQ resupply radius is four Rifleman weapon ranges (4 x 185 = 740 px)'] = g.hqResupplyRange() === UNIT_DEFS.rifleman.range * 4 && HQ_REFILL_RANGE === 740;
    g.scrap = 100000; g.fuel = 100000;
    sv.x = hq.x + 500; sv.y = hq.y - 300; sync();   // inside the radius (583 px), well outside the old 280 px
    AMMO_ORDER.forEach(t => { sv.inventory[t] = 0; });   // an empty truck: the full 750 cargo takes several seconds to restock
    const s0 = g.scrap, f0 = g.fuel, w0 = g.cargoWeight(sv);
    for (let i = 0; i < 20; i++) g.updateSupplyVehicle(sv, 0.05);
    o['inside the radius the truck starts restocking by itself — gradually, not all at once'] = sv._hqAuto === true && g.cargoWeight(sv) > w0 && g.cargoWeight(sv) < sv.cargoCapacity - 1 && g.scrap < s0;
    for (let i = 0; i < 1200 && g.supplyVehicleNeedsRefill(sv); i++) g.updateSupplyVehicle(sv, 0.05);
    const spent = s0 - g.scrap, spentF = f0 - g.fuel;
    const costOfRefill = Math.ceil(AMMO_ORDER.reduce((a, t) => a + Math.max(0, g.planTarget(sv, t) - 0) * 0, 0));
    o['it continues until the standard loadout is complete (rockets included) and pays Scrap & Fuel per item'] = !g.supplyVehicleNeedsRefill(sv) && sv.inventory.rockets === 24 && spent > 24 * 11 * 0.9 && spentF > 0 && sv._hqAuto === false;
    const s1 = g.scrap;
    for (let i = 0; i < 100; i++) g.updateSupplyVehicle(sv, 0.05);
    o['a full truck is left alone (no repeated transfers, no further deductions)'] = g.scrap === s1 && sv._hqAuto === false;
    o['the automatic restock costs the same as one manual refill (no rounding surcharge)'] = (() => {
        const zero = () => { AMMO_ORDER.forEach(t => { sv.inventory[t] = 0; }); sv._hqOweS = 0; sv._hqOweF = 0; sv._hqT = 0; g.scrap = 100000; g.fuel = 100000; };
        zero(); g.refillSupplyVehicle(sv, true); const ms = 100000 - g.scrap, mf = 100000 - g.fuel;
        zero(); for (let i = 0; i < 1200 && g.supplyVehicleNeedsRefill(sv); i++) g.updateSupplyVehicle(sv, 0.05);
        const r = [ms - (100000 - g.scrap), mf - (100000 - g.fuel)]; return r.every(v => v >= 0 && v <= 1) || r; })();
    sv.inventory.rockets = 0; sv.x = hq.x + 500; sv.y = hq.y - 1100; sync();   // 1200 px away: outside the radius
    const s2 = g.scrap;
    for (let i = 0; i < 100; i++) g.updateSupplyVehicle(sv, 0.05);
    o['outside the radius nothing is restocked'] = sv.inventory.rockets === 0 && g.scrap === s2 && !sv._hqAuto;
    sv.x = hq.x + 500; sv.y = hq.y - 300; sync();
    for (let i = 0; i < 400 && sv.inventory.rockets < 24; i++) g.updateSupplyVehicle(sv, 0.05);
    o['back inside, the missing rockets are restocked (resume) and charged exactly once'] = sv.inventory.rockets === 24 && Math.round(s2 - g.scrap) === Math.ceil(24 * AMMO_DEFS.rockets.scrap);
    // two trucks at once: no double deduction
    const sv2 = g.createVehicle('supplytruck', hq.x - 400, hq.y - 200); AMMO_ORDER.forEach(t => { sv2.inventory[t] = 0; }); sv.inventory.rifle = 0; sync();
    const s3 = g.scrap;
    for (let i = 0; i < 1200 && (g.supplyVehicleNeedsRefill(sv) || g.supplyVehicleNeedsRefill(sv2)); i++) { g.updateSupplyVehicle(sv, 0.05); g.updateSupplyVehicle(sv2, 0.05); }
    const expect = Math.ceil(g.planTarget(sv, 'rifle') * AMMO_DEFS.rifle.scrap) + AMMO_ORDER.reduce((a, t) => a + g.planTarget(sv2, t) * AMMO_DEFS[t].scrap, 0);
    o['two vehicles restock side by side; the total charged equals the sum of what each one loaded'] = !g.supplyVehicleNeedsRefill(sv) && !g.supplyVehicleNeedsRefill(sv2) && Math.abs((s3 - g.scrap) - expect) <= 6;
    o['with Infinite Resources the restock is free'] = (() => { const sInf = g.scrap; g.infiniteResources = true; g.applyInfiniteResources(); sv2.inventory.rockets = 0; for (let i = 0; i < 100; i++) { g.applyInfiniteResources(); g.updateSupplyVehicle(sv2, 0.05); } g.applyInfiniteResources(); const ok = sv2.inventory.rockets === 24 && Math.abs(g.scrap - sInf) < 1e-6; g.infiniteResources = false; g.scrap = 100000; return ok; })();
    o['when the HQ cannot pay, the restock pauses and retries instead of creating supplies'] = (() => { g.scrap = 0; g.fuel = 0; sv2.inventory.rockets = 0; sv2._hqT = 0; for (let i = 0; i < 100; i++) g.updateSupplyVehicle(sv2, 0.05); const ok = sv2.inventory.rockets === 0 && g.scrap === 0; g.scrap = 100000; g.fuel = 100000; return ok; })();
    // manual refill buttons use the same radius
    g.selectedIds.clear(); g.selectedIds.add(sv.id); g.updateCommandGrid();
    o['the manual REFILL AT HQ [M] button is enabled inside the new radius'] = (() => { const b = document.querySelector('.cmd-btn[data-hotkey="M"]'); return !!b && !b.classList.contains('disabled') && b.textContent.includes('REFILL AT HQ'); })();
    g.selectedIds.clear(); g.selectedIds.add(hq.id); g.render();
    o['the HQ resupply ring renders while the HQ or a supply vehicle is selected'] = true;
    // the V10 resupply limits & hand-over timing are untouched
    o['6 troops + 1 vehicle at a time, hand-over rates unchanged'] = SUPPLY_SLOTS.units === 6 && SUPPLY_SLOTS.vehicles === 1 && SUPPLY_RATE.unit === 3.0 && SUPPLY_RATE.vehicle === 12.0 && SUPPLY_MIN_TIME === 1.2;
    // save compatibility: a V11.2 truck with the old (heavier) inventory loads with the same counts, nothing duplicated
    const inv = Object.assign({}, sv.inventory); g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1'); g.closeHome();
    const sv3 = g.entities.find(e => e.id === sv.id);
    o['saves keep every ammunition count exactly'] = !!sv3 && AMMO_ORDER.every(t => Math.floor(sv3.inventory[t]) === Math.floor(inv[t]));
    o['the version label reads the central constant (V14 since the railway update)'] = GAME_VERSION === 'V14' && document.getElementById('version-tag').textContent === 'DEADZONE COMMAND V14';
    return o;`);

await run('Infinite Map Mode: housing, gates, tent, artillery tiers, auto resupply, horde response & saves', { worldMode: 'infinite' }, `
    const hq = g.getHqEntity(); clearZone(hq.x, hq.y, 1500); noFlares(); sync();
    g.infiniteResources = true; g.applyInfiniteResources();
    g.setCheat('instantBuild', true); g.buildPlacementType = 'housing'; g.tryPlaceBuilding(hq.x + 200, hq.y - 160, false); g.setCheat('instantBuild', false);
    const hs = g.entities.find(e => e.type === 'housing'); g.recalcPopulation();
    o['Barracks Housing works in the infinite world (+14 Pop)'] = !!hs && !hs.underConstruction && g.housingPopBonus(hs) === 14 && g.upgradeHousing([hs]) === 1;
    const gt = g.createBuilding('gate', tile(hq.x - 200, hq.y - 200).x, tile(hq.x - 200, hq.y - 200).y, true); sync();
    o['gate tiers work in the infinite world'] = gt.maxHp === 3200 && g.upgradeWalls([gt]) === 1 && gt.maxHp === 6400;
    const a = g.createBuilding('artillery', hq.x - 250, hq.y + 150, true); sync();
    o['artillery tiers work in the infinite world'] = g.upgradeArtillery([a]) === 1 && g.upgradeArtillery([a]) === 1 && g.artillerySpec(a).dual;
    const tent = g.createBuilding('medictent', hq.x + 250, hq.y + 150, true); const wnd = [0, 1, 2].map(i => { const u = g.createUnit('rifleman', tent.x + 50 + i * 20, tent.y); u.hp = 30; return u; }); sync(); step(1);
    o['the tent treats three at once here too'] = tent.healTargetIds.length === 3 && wnd.every(u => u.hp > 40);
    const sv = g.entities.find(e => e.type === 'supplytruck'); sv.inventory.rockets = 0; sv.x = hq.x + 300; sv.y = hq.y + 300; sync();
    for (let i = 0; i < 200 && sv.inventory.rockets < 24; i++) g.updateSupplyVehicle(sv, 0.05);
    o['automatic HQ resupply works in the infinite world'] = sv.inventory.rockets === 24;
    const rif = g.createUnit('rifleman', hq.x, hq.y - 300); const z = g.createZombie('walker', hq.x, hq.y - 700, false); sync();
    g.onZombieHit(z, { sx: rif.x, sy: rif.y, shooterId: rif.id });
    o['hit zombies react in the infinite world'] = !!z.hiveGoal && z.hiveGoal.threat === true;
    g.openHome('saves'); g.saveToSlot('slot2', false); g.loadFromSlot('slot2'); g.closeHome();
    o['saves keep every new field in infinite mode'] = g.entities.find(e => e.id === hs.id).tier === 1 && g.entities.find(e => e.id === gt.id).tier === 1 && g.entities.find(e => e.id === a.id).tier === 2;
    step(3);
    o['runs'] = true;
    return o;`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V11.3 checks passed');
process.exit(failed ? 1 : 0);
