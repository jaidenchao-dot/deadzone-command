// owner checklist "Bug Fixes / Small Additions" (after the main story): Paratrooper Flare, HQ range, midnight rain start,
// zones made of several rectangles. PARA_ONLY=2,3 runs single sections; SHOTS=1 writes dist/shot_para_*.png.
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const ONLY = process.env.PARA_ONLY ? new Set(process.env.PARA_ONLY.split(',').map(Number)) : null;
let failed = 0, passed = 0;
const check = (ok, name) => { ok ? passed++ : failed++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`); };
const browser = await chromium.launch();
const H = `
    const step = (s, dt = 0.05) => { for (let i = 0; i < Math.round(s / dt); i++) g.updateSimulation(dt); };
    const sync = () => { g.gridBuilt = false; g.buildSpatialGrid(); };
    const hq = g.getHqEntity(), near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const explore = () => { for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = Math.max(row[c], 1); };
    const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
    const select = (...u) => { g.selectedIds.clear(); u.forEach(x => g.selectedIds.add(x.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
    const give = (u, type) => { const r = g.createSpecialItem(type); r.state = 'carried'; r.holderId = u.id; u.itemIds = (u.itemIds || []).concat([r.id]); return r; };
    const flares = () => g.specialItems.filter(r => r.type === 'paraflare');
    const clearFoes = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(e => g.removeEntityQuiet(e));
`;
async function run(n, name, body, { start = 'experienced', keep = false, shot = null } = {}) {
    if (ONLY && !ONLY.has(n)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${n}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game; g.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="${start}"]').click(); g.paused = true; g.surgeTimer = 1e9; g.showEndModal = () => {};
        ${keep ? '' : 'g.clearWorldUpdate();'}
        ${H} const o = {};
        try { ${body} } catch (e) { o['scenario ran without throwing: ' + (e && e.stack || e)] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` -> ${JSON.stringify(v)}`));
    if (shot && process.env.SHOTS) for (const [file, js] of shot) { await page.evaluate(`(() => { const g = window.game, hq = g.getHqEntity(); ${js} })()`); await page.screenshot({ path: path.join(root, 'dist', file) }); }
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

for (const start of ['easy', 'medium', 'experienced']) await run(1, `Start "${start}": midnight, rain, HQ range`, `
    g.elapsedTime = 1; g._rFrame++; const A = g.atmosphere(), I = g.envInfo();
    o['midnight: ' + I.time + ' ' + I.phase] = I.phase === 'NIGHT' && I.time === '00:00' && A.night === 1;
    o['rain falls'] = A.kind === 'rain' && A.W.rain > 0.5 && I.weather === 'RAIN';
    const walls = g.entities.filter(e => e.category === 'building' && e.faction === 'player' && (e.type === 'wall' || e.type === 'gate'));
    const far = walls.length ? Math.max(...walls.map(w => Math.hypot(Math.abs(w.x - hq.x) + 16, Math.abs(w.y - hq.y) + 16))) : 0;
    o['the HQ storage circle (' + RES_STORAGE.hqRange + ' px) covers every wall (farthest corner ' + Math.round(far) + ' px)'] = walls.length > 0 && far < RES_STORAGE.hqRange && g.storageRange(hq) === RES_STORAGE.hqRange;
    // a cheat sky from the last game does not leak into the next one
    g.setWeather('snow'); g.setTimeOfDay(0.5); g.startNewGame('${start}'); g.paused = true; g._rFrame++;
    o['a new game after a cheat sky opens in midnight rain too'] = g.atmosphere().kind === 'rain' && g.timeOfDay() < 0.01;
    const d = JSON.parse(JSON.stringify(g.serializeGame()));
    o['the opening sky is saved'] = d.state.sky && d.state.sky.kind === 'rain' && d.state.sky.tod === 0;
    g.restoreGame(d); g._rFrame++; o['…and restored'] = g.weatherKindAt(0) === 'rain' && g.timeOfDay() < 0.01;
    delete d.state.sky; g.restoreGame(d); o['an older save keeps its own clear morning'] = g.weatherKindAt(0) === 'clear' && near(g.timeOfDay(), 0.30);
`, { start, keep: true, shot: start === 'easy' ? [['shot_para_start.png', `g.selectedIds.clear(); g.selectedIds.add(hq.id); g.updateSelectionUI(); g.setZoom(0.5); g.panCameraToWorld(hq.x, hq.y); g.endDialogue(); g.endTutorial(false); g.updateHUDReadouts(); g.render();`]] : null });

await run(2, 'Paratrooper Flares in the world, in saves and in contracts', `
    const f = flares().filter(r => r.state === 'ground');
    o['two flares lie on the map'] = f.length === 2 && g.paraPlaced === 2;
    o['in New York, away from the HQ and from each other'] = f.every(r => !g.inNjSector(r.x, r.y, 0) && Math.hypot(r.x - hq.x, r.y - hq.y) >= PARA.minHq - 120) && Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y) > 400;
    const reach = new Set(g.uraniumReachTiles());
    o['reachable on foot'] = f.every(r => { const c = Math.floor(r.x / 32), w = Math.floor(r.y / 32); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (reach.has((w + b) * MAP_COLS + c + a)) return true; return false; });
    const p0 = f.map(r => r.x + ',' + r.y).join(); g.startNewGame('experienced'); g.paused = true;
    o['another game puts them elsewhere'] = flares().map(r => r.x + ',' + r.y).join() !== p0;
    const d = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame(JSON.parse(JSON.stringify(d))); o['loading does not add more'] = flares().length === 2;
    delete d.state.paraPlaced; d.state.specialItems = d.state.specialItems.filter(r => r.type !== 'paraflare'); d.entities = d.entities.filter(e => e.type !== 'paraflare');
    g.restoreGame(d); o['an older save gets its two'] = flares().length === 2 && g.paraPlaced === 2;
    const hit = [0, 0, 0, 0]; for (let k = 0; k < 4; k++) for (let i = 0; i < 1500; i++) if (g.ctRollReward({ type: 'horde', risk: k, lvl: 1 }).item === 'paraflare') hit[k]++;
    o['contracts pay one from MODERATE risk: ' + hit.map(n => (n / 15).toFixed(1) + '%').join(' / ')] = hit[0] === 0 && hit[1] > 40 && hit[2] > 50 && hit[3] > 60;
    const n0 = g.hqItems.length; const c = { site: { x: hq.x, y: hq.y }, reward: { scrap: 10, oil: 10, item: 'paraflare' } };
    o['a paid flare lands in HQ storage'] = /PARATROOPER FLARE/.test(g.payContract(c)) && g.hqItems.length === n0 + 1;
`, { keep: true });

await run(3, 'Using the flare', `
    explore(); clearFoes(); g.entities.filter(e => e.category === 'survivor').forEach(e => g.removeEntityQuiet(e));
    const u = g.createUnit('rifleman', hq.x + 60, hq.y - 230); const rec = give(u, 'paraflare'); u.holdPosition = true; sync(); g.recalcPopulation();
    o['infantry only'] = g.canCarryItem(u, rec).ok !== undefined && SPECIAL_ITEM_DEFS.paraflare.compatible(g, u) && !SPECIAL_ITEM_DEFS.paraflare.compatible(g, g.entities.find(e => e.type === 'humvee'));
    select(u); o['a PARATROOPERS [F] button and a USE button'] = !!btn('F') && /PARATROOPERS/.test(btn('F').textContent) && (g._selItemId = rec.id, g.updateSelectionUI(), !!document.querySelector('#item-inv .use-btn'));
    const own = () => g.entities.filter(e => e.category === 'unit' && e.faction === 'player'), n0 = own().length, ids = new Set(own().map(e => e.id)), pop0 = g.popUsed;
    btn('F') ? btn('F').click() : g.callParatroopers(u, rec);
    o['the flare is gone at once (single use)'] = !flares().some(r => r.id === rec.id) && !u.itemIds.length && g.paraDrops.length === 1;
    o['it cannot be used twice'] = g.callParatroopers(u, rec) === false && g.paraDrops.length === 1;
    step(3); o['nobody is on the ground before the aircraft arrives'] = own().length === n0;
    step(4); g.render(); o['the drop draws without errors'] = true;
    const s = JSON.parse(JSON.stringify(g.serializeGame())); g.restoreGame(s); g.paused = true; g.surgeTimer = 1e9; g.updateDistrictStates = () => {};
    o['a drop in progress survives save / load'] = g.paraDrops.length === 1 && g.paraDrops[0].men.length === 20;
    step(6);
    const men = own().filter(e => !ids.has(e.id)), cnt = {}; men.forEach(m => cnt[m.type] = (cnt[m.type] || 0) + 1);
    o['20 troops landed: ' + JSON.stringify(cnt)] = men.length === 20 && cnt.rifleman === 9 && cnt.shotgunner === 4 && cnt.heavy === 4 && cnt.sniper === 3;
    o['around the man who used it (farthest ' + Math.round(Math.max(...men.map(m => Math.hypot(m.x - u.x, m.y - u.y)))) + ' px)'] = men.every(m => Math.hypot(m.x - u.x, m.y - u.y) < 200);
    o['on open ground, armed and under command'] = men.every(m => g.isTileOpen(Math.floor(m.x / 32), Math.floor(m.y / 32)) && m.hp === m.maxHp && m.faction === 'player') && (g.issueOrders([men[0]], { kind: 'move', x: hq.x, y: hq.y + 160 }, false), men[0].state === 'move');
    const pop = men.reduce((n, m) => n + UNIT_DEFS[m.type].pop, 0); o['Command Pop counts them (+' + pop + ')'] = g.popUsed === pop0 + pop || [g.popUsed, pop0];
    step(20); o['the drop cleans itself up'] = g.paraDrops.length === 0;
    // New Jersey: refused, flare kept
    const NJ = g.njLayout(); let spot = null; for (let r = 100; r < 160 && !spot; r++) for (let c = 0; c < NJ.length + 60 && !spot; c++) if (NJ.isLand(c, r) && g.isTileOpen(c, r)) spot = { x: c * 32 + 16, y: r * 32 + 16 };
    const v = g.createUnit('sniper', spot.x, spot.y), r2 = give(v, 'paraflare');
    o['refused under the SAM network, nothing spent'] = g.callParatroopers(v, r2) === false && v.itemIds.length === 1 && g.paraDrops.length === 0;
    // from inside a transport
    const hum = g.createVehicle('humvee', hq.x + 60, hq.y - 230), w = g.createUnit('rifleman', hq.x, hq.y); g.removeEntityQuiet(w); w._removed = false; hum.passengers.push(w); const r3 = give(w, 'paraflare'); sync();
    o['a passenger can call it from the vehicle'] = g.callParatroopers(w, r3) === true && Math.hypot(g.paraDrops[0].x - hum.x, g.paraDrops[0].y - hum.y) < 1;
`, { shot: [['shot_para_drop.png', `g.setTimeOfDay(0.5); g.setWeather('clear'); g.paraDrops.length = 0; const u = g.createUnit('rifleman', hq.x + 60, hq.y - 230); const r = g.createSpecialItem('paraflare'); r.state = 'carried'; r.holderId = u.id; u.itemIds = [r.id]; g.gridBuilt = false; g.buildSpatialGrid(); g.callParatroopers(u, r); const D = g.paraDrops[g.paraDrops.length - 1]; D.t = 5.6; g.setZoom(1.6); g.panCameraToWorld(u.x, u.y - 40); g.selectedIds.clear(); g.updateSelectionUI(); g.render();`],
    ['shot_para_night.png', `g.setTimeOfDay(0); g.setWeather('rain'); g.paraDrops[g.paraDrops.length - 1].t = 7.4; g.setZoom(1); for (let i = 0; i < 4; i++) g.render();`]] });

await run(4, 'Shaped zones for the mechanic and the ration runner', `
    explore(); clearFoes(); g.settings.hunger = false;
    // an L of open ground near the HQ: A = 7x3 tiles, B = 3x7 tiles going down from its right end
    const T = 32, open = (c, r) => g.isTileOpen(c, r) && !g.entities.some(e => e.category === 'building' && Math.abs(e.x - c * T - 16) < 60 && Math.abs(e.y - r * T - 16) < 60);
    const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T); let O = null;
    for (let d = 3; d < 40 && !O; d++) for (let y = -d; y <= d && !O; y++) for (let x = -d; x <= d && !O; x++) { if (Math.max(Math.abs(x), Math.abs(y)) !== d) continue; let ok = true; for (let r = 0; r < 8 && ok; r++) for (let c = 0; c < 8 && ok; c++) if (!open(hc + x + c, hr + y + r)) ok = false; if (ok) O = { c: hc + x, r: hr + y }; }
    o['test ground found'] = !!O;
    const R = (c, r, w, h) => ({ x1: (O.c + c) * T, y1: (O.r + r) * T, x2: (O.c + c + w) * T, y2: (O.r + r + h) * T }), at = (c, r) => ({ x: (O.c + c) * T + 16, y: (O.r + r) * T + 16 });
    g.entities.filter(e => e.category === 'vehicle' || (e.category === 'unit' && e.faction === 'player')).forEach(e => g.removeEntityQuiet(e));
    const m = g.createUnit('mechanic', at(1, 1).x, at(1, 1).y), f = g.createUnit('fooddelivery', at(0, 0).x, at(0, 0).y); sync();
    const drag = (z) => { g.zoneDrag = Object.assign({}, z); g.commitZoneDrag(false); };
    select(m); o['no ADD button without a zone'] = !(btn('E') && /ZONE/.test(btn('E').textContent));
    btn('Z').click(); drag(R(0, 0, 7, 3));
    o['the first rectangle works as before (one drag, mode ends)'] = g.targetingMode === null && !m.zone.rects && m.zone.x2 - m.zone.x1 === 224;
    select(m); btn('E').click(); o['ADD TO ZONE [E] starts adding'] = g.targetingMode === 'zone' && g._zoneAdd === true;
    drag(R(4, 5, 3, 2)); o['an unconnected rectangle is refused'] = !m.zone.rects && /MUST OVERLAP/.test(radio[radio.length - 1]);
    drag(R(7, 3, 2, 2)); o['touching only at a corner is refused'] = !m.zone.rects;
    drag(R(1, 1, 2, 1)); o['a rectangle inside the zone changes nothing'] = !m.zone.rects && /ALREADY/.test(radio[radio.length - 1]);
    const e1 = R(4, 3, 3, 4); e1.y1 += 9; e1.x1 += 5; drag(e1);   // sloppy drag: starts 9 px below the edge
    o['an edge-to-edge rectangle is added (snapped to tiles), the mode stays on'] = m.zone.rects && m.zone.rects.length === 2 && m.zone.rects[1].y1 === R(4, 3, 1, 1).y1 && g.targetingMode === 'zone';
    g.zoneDrag = R(5, 5, 1, 1); g.render(); g.zoneDrag = R(0, 7, 1, 1); g.render(); g.zoneDrag = null;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', bubbles: true }));
    o['Q ends it and keeps the shape'] = g.targetingMode === null && !g._zoneAdd && m.zone.rects.length === 2 && /FINISHED/.test(radio[radio.length - 1]);
    select(m); btn('E').click(); const was = g._zoneAdd; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    o['Escape ends it too'] = was === true && g.targetingMode === null && !g._zoneAdd && m.zone.rects.length === 2;
    o['the notch of the L is outside, both arms are inside'] = !g.inZone(m.zone, at(1, 5).x, at(1, 5).y) && g.inZone(m.zone, at(1, 1).x, at(1, 1).y) && g.inZone(m.zone, at(5, 6).x, at(5, 6).y);
    // work at the far end of the other arm, and a job in the notch that must be ignored
    step(0.2); o['the mechanic is locked into the shape'] = m._zoneLocked === true;
    const a = g.createVehicle('mrap', at(5, 6).x, at(5, 6).y), b = g.createVehicle('mrap', at(1, 5).x, at(1, 5).y); a.hp = a.maxHp * 0.7; b.hp = b.maxHp * 0.7; const bh = b.hp; sync();
    let out = 0; for (let i = 0; i < 900; i++) { g.updateSimulation(0.05); if (!g.inZone(m.zone, m.x, m.y)) out++; }
    o['it goes round the corner and repairs there'] = a.hp > a.maxHp * 0.9 || [a.hp, a.maxHp];
    o['it never leaves the shape and ignores the vehicle in the notch'] = out === 0 && b.hp === bh || [out, b.hp, bh];
    m.x = at(1, 1).x; m.y = at(1, 1).y; m.state = 'idle'; sync();
    const pth = g.navFindPath(m, m.x, m.y, at(5, 6).x, at(5, 6).y, 4000); o['routes stay inside the shape'] = pth && pth.length > 0 && pth.every(p => g.inZone(m.zone, p[0], p[1]));
    m.x = at(1, 3).x; m.y = at(1, 3).y - 10; g.clampToZone(m); o['a push over the inner edge is undone'] = g.inZone(m.zone, m.x, m.y) && m.y <= at(1, 2).y + 16;
    o['an order into the notch is refused, into the other arm accepted'] = g.zoneRejectsOrder(m, { kind: 'move', ...at(1, 5) }) === true && g.zoneRejectsOrder(m, { kind: 'move', ...at(5, 5) }) === false;
    const d = JSON.parse(JSON.stringify(g.serializeGame())), dm = g.unpackEntities(d.entities).find(e => e.id === m.id); o['the shape is saved'] = dm.zone.rects.length === 2;
    // the ration runner
    g.removeEntityQuiet(a); g.removeEntityQuiet(b); g.setDeliveryZone(f, R(0, 0, 7, 3), true);
    o['runner: added too'] = g.addZoneRect(f, R(4, 2, 3, 5), true) === 'ok' && f.zone.rects.length === 2;
    f.foodCargo = 10; const s1 = g.createUnit('rifleman', at(5, 6).x, at(5, 6).y), s2 = g.createUnit('rifleman', at(1, 6).x, at(1, 6).y); s1.food = s2.food = 30; g.settings.hunger = true; sync();
    step(25); o['it feeds the soldier in the added arm only (' + Math.round(s1.food) + ' / ' + Math.round(s2.food) + ')'] = s1.food > 60 && s2.food < 31;
    o['a bigger rectangle swallows the pieces it covers'] = g.addZoneRect(f, R(-1, -1, 9, 9), true) === 'ok' && !f.zone.rects;
    // Shift queue
    g.clearDeliveryZone(m); g.issueOrders([m], () => ({ kind: 'setzone', zone: R(0, 0, 3, 3) }), true); g.issueOrders([m], () => ({ kind: 'setzone', add: true, zone: R(3, 1, 3, 1) }), true); step(0.3);
    o['queued additions apply in order'] = m.zone && m.zone.rects && m.zone.rects.length === 2;
    window._O = O;
`, { shot: [['shot_para_zone.png', `const m = g.entities.find(e => e.type === 'mechanic'), f = g.entities.find(e => e.type === 'fooddelivery'), O = window._O, R = (c, r, w, h) => ({ x1: (O.c + c) * 32, y1: (O.r + r) * 32, x2: (O.c + c + w) * 32, y2: (O.r + r + h) * 32 }); g.setTimeOfDay(0.5); g.setDeliveryZone(m, R(0, 0, 7, 3), true); g.addZoneRect(m, R(4, 3, 3, 4), true); g.addZoneRect(m, R(0, 2, 2, 5), true); g.selectedIds.clear(); g.selectedIds.add(m.id); g.targetingMode = 'zone'; g._zoneAdd = true; g.updateSelectionUI(); g.zoneDrag = R(6, 1, 4, 1); g.setZoom(1.5); g.panCameraToWorld((O.c + 4) * 32, (O.r + 4) * 32); g.render();`]] });

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
