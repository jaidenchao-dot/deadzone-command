// V15 owner checklist ("Bug Fixes / Small Additions": flare sound, paused population, protect circle, sprites, wall walking):
//   1. Paratrooper Flare sound   2. population limit while paused   3. PROTECT circle size   4. vehicle / aircraft sprites
//   5. walking along walls (corner from inside, wall to wall, stop halfway, gates / gaps, destroyed section, save)
//   run:  node tests/v15-fixes2.mjs   (after npm run build; part of npm test)   VF_ONLY=2,5 runs some sections
//   SHOTS=1 also writes dist/shot_vf_protect.png, dist/shot_vf_air.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const ONLY = process.env.VF_ONLY ? new Set(process.env.VF_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0, sec = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, body, shot) {
    sec++;
    if (ONLY && !ONLY.has(sec)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${sec}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS, { morale: false });
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();
        g.showEndModal = () => {}; g.surgeTimer = 1e9; g.setWeather('clear'); g.setTimeOfDay(0.5);
        const T = TILE_SIZE, hq = g.getHqEntity(), o = {};
        const step = (s) => { for (let i = 0; i < Math.round(s * 20); i++) g.updateSimulation(0.05); };
        const sync = () => { g.buildSpatialGrid(); g.rebuildWallIndex(); g.buildNavGrid(true); };
        const select = (...es) => { g.selectedIds = new Set(es.map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
        const btn = (k) => document.querySelector('.cmd-btn[data-hotkey="' + k + '"]');
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 2;
        g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        // open ground w x h tiles near the HQ (left / top tile)
        const open = (w, h) => { const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
            for (let d = 4; d < 60; d++) for (let r = hr - d; r <= hr + d; r++) for (let c = hc - d; c <= hc + d; c++) {
                if (Math.max(Math.abs(r - hr), Math.abs(c - hc)) !== d) continue;
                let ok = true;
                for (let y = 0; y < h && ok; y++) for (let x = 0; x < w && ok; x++) ok = g.navOpenAt((c + x) * T + 16, (r + y) * T + 16) && g.isSpotClearOfEntities((c + x) * T + 16, (r + y) * T + 16, 20);
                if (ok) return { c, r };
            } return null; };
        const wall = (c, r, type = 'wall') => g.createBuilding(type, c * T + 16, r * T + 16, true);
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    if (shot && process.env.SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(root, 'dist', shot) }); }
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await run('Paratrooper Flare has its own sound', `
    const calls = { jet: 0, prop: 0, chute: 0 };
    sfx.playJetFlyby = () => calls.jet++; sfx.playTransportFlyover = () => calls.prop++; sfx.playChute = () => calls.chute++;
    const u = g.createUnit('rifleman', hq.x + 200, hq.y - 200); sync();
    const rec = g.createSpecialItem('paraflare'); rec.state = 'carried'; rec.holderId = u.id; u.itemIds = [rec.id];
    g.callParatroopers(u, rec);
    o['the flare calls the transport'] = g.paraDrops.length === 1;
    o['propeller transport sound, not the A-10 fly-by'] = calls.prop === 1 && calls.jet === 0;
    step(14);
    o['a canopy sound for each of the 20 jumpers'] = calls.chute === 20 || calls.chute;
`);

await run('The population limit holds while the game is paused', `
    g.scrap = 3000; g.fuel = 1200; g.infiniteResources = true;
    const p = open(14, 7), bs = [0, 1, 2, 3, 4, 5].map(i => g.createBuilding('barracks', (p.c + 1 + (i % 3) * 5) * T, (p.r + 1 + Math.floor(i / 3) * 4) * T, true));   // each takes 5 orders
    g.resMarkDirty && g.resMarkDirty(); sync(); g.recalcPopulation();
    const free = g.popMax - g.popUsed;
    const fill = Math.max(0, free - 7); for (let i = 0; i < fill; i++) g.createUnit('rifleman', hq.x + 40 + i * 4, hq.y - 160);
    g.recalcPopulation(); const room = g.popMax - g.popUsed;
    o['there is room for some soldiers'] = room > 0 && room <= 7;
    let n = 0; for (const b of bs) for (let i = 0; i < 5; i++) if (g.queueUnitProduction(b, 'rifleman')) n++;
    o['paused: exactly as many as fit are accepted'] = n === room || [n, room];
    o['the displayed population follows at once'] = g.popUsed === g.popMax || [g.popUsed, g.popMax];
    bs.forEach(b => b.queue.length = 0);
    g.popUsed = 0;   // a stale running total must not matter
    let m = 0; for (let i = 0; i < 60; i++) for (const x of bs) if (g.queueUnitProduction(x, 'rifleman')) m++;
    g.recalcPopulation();
    o['several buildings together: still never above the limit'] = g.popUsed <= g.popMax && m === room;
    bs.forEach(b => b.queue.length = 0); g.recalcPopulation();
    o['cancelled orders free their room'] = g.queueUnitProduction(bs[0], 'rifleman') === true;
`);

await run('PROTECT: the player sets the size of the circle', `
    const p = open(16, 16), cx = (p.c + 8) * T, cy = (p.r + 8) * T;
    const vip = g.createUnit('sniper', cx, cy), pro = [0, 1, 2, 3].map(i => g.createUnit('rifleman', cx - 90 + i * 20, cy + 60)); sync();
    const click = (x, y, q) => { g.mouseWorld = { x, y }; g.executeTargetingClick(x, y, !!q); };
    select(...pro); btn('B').click(); click(vip.x, vip.y);
    o['1st click chooses the unit, no order yet'] = g.targetingMode === 'protect' && !!g._protPick && pro.every(u => u.state !== 'protect');
    o['the circle follows the cursor'] = Math.abs(g.protectPending(cx + 150, cy).r - 150) < 2 && Math.abs(g.protectPending(cx, cy - 220).r - 220) < 2;
    o['never smaller than the troops need, never above the maximum'] = g.protectPending(cx + 26, cy).r >= 26 && g.protectPending(cx + 5000, cy).r === PROTECT.maxR;
    g.cancelActiveAction();
    o['Q cancels, nobody is ordered'] = !g.targetingMode && pro.every(u => u.state !== 'protect');
    btn('B').click(); click(vip.x, vip.y); click(cx + 170, cy);
    o['2nd click confirms the size'] = !g.targetingMode && pro.every(u => u.state === 'protect' && Math.abs(u.protectR - 170) < 2);
    step(9);
    o['the troops stand on that circle'] = pro.every(u => Math.abs(Math.hypot(u.x - vip.x, u.y - vip.y) - 170) < 20) || pro.map(u => Math.hypot(u.x - vip.x, u.y - vip.y));
    const radii = []; const ctx = document.createElement('canvas').getContext('2d'); const arc = ctx.arc.bind(ctx); ctx.arc = (x, y, r, a, b) => { radii.push(Math.round(r)); arc(x, y, r, a, b); };
    g.renderProtectOverlay(ctx);
    o['only that one circle is drawn'] = radii.filter(r => r > 40).length === 1 && radii.includes(170) || radii;
    btn('B').click(); click(vip.x, vip.y); click(cx + 90, cy); step(5);
    o['PROTECT again on the same unit resizes the circle'] = pro.every(u => Math.abs(Math.hypot(u.x - vip.x, u.y - vip.y) - 90) < 20);
    const id = pro[0].id;
    o['the size is saved'] = saveLoad() && g.getEntityById(id).protectR === pro[0].protectR;
    const mob = pro.map(u => g.getEntityById(u.id)); g.issueOrders(mob, { kind: 'protect', targetId: vip.id }, false); step(4);
    const v = g.getEntityById(vip.id);
    o['an order without a size (older saves) keeps the automatic circle'] = mob.every(u => u.protectR === 0 && Math.hypot(u.x - v.x, u.y - v.y) < 80);
    select(...mob); g.panCameraToWorld(v.x, v.y); btn('B').click(); g.mouseWorld = { x: v.x, y: v.y }; g.executeTargetingClick(v.x, v.y, false); g.mouseWorld = { x: v.x + 150, y: v.y };
`, 'shot_vf_protect.png');

await run('Vehicle / aircraft sprites', `
    const px = (cv) => { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; const s = new Set(); for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { n++; s.add((d[i] >> 3) + ',' + (d[i + 1] >> 3) + ',' + (d[i + 2] >> 3)); } return { n, c: s.size }; };
    const size = { humvee: 0, mrap: 0, stryker: 0, bradley: 0, abrams: 0, rockettruck: 0, flameapc: 0, trackedsupply: 0, blackhawk: 56, apache: 56, chinook: 68, chinook_transport: 68, bomber: 64 };
    const poor = [], noWreck = [];
    for (const k in size) { const s = SpriteBank['veh_' + k], q = s && px(s); if (!s || (size[k] && s.width !== size[k]) || q.n < 400 || q.c < 25) poor.push([k, q]); if (!SpriteBank.wrecks[k]) noWreck.push(k); }
    o['every sprite: same size, a real silhouette, shaded in many tones'] = poor.length === 0 || poor;
    o['every one has its wreck'] = noWreck.length === 0 || noWreck;
    o['split turrets are complete'] = ['humvee', 'mrap', 'stryker', 'bradley', 'abrams'].every(k => SpriteBank['veh_' + k + '_turretBody'] && SpriteBank['veh_' + k + '_gun'] && SpriteBank['veh_' + k + '_turret']);
    const b = SpriteBank.veh_bomber.getContext('2d').getImageData(0, 0, 64, 64).data; let sym = 0, tot = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) { const a = b[(y * 64 + x) * 4 + 3] > 0, c = b[((63 - y) * 64 + x) * 4 + 3] > 0; if (a || c) { tot++; if (a === c) sym++; } }
    o['the B-2 is a symmetric flying wing'] = sym / tot > 0.94 || sym / tot;
    o['the Bomber is named after it'] = /B-2/.test(VEHICLE_DEFS.bomber.name);
    const p = open(14, 8), mk = ['blackhawk', 'apache', 'chinook', 'chinook_transport', 'bomber', 'strikejet'].map((t, i) => { const v = g.createVehicle(t, (p.c + 2 + (i % 3) * 5) * T, (p.r + 1 + Math.floor(i / 3) * 4) * T); v.angle = 0.3; return v; });
    mk[4].name = 'B-1B Strike Bomber'; sync();
    const bid = mk[4].id;
    g.selectedIds.clear(); g.updateSelectionUI(); g.panCameraToWorld((p.c + 7) * T, (p.r + 3) * T); g.zoom = 2; g.panCameraToWorld((p.c + 7) * T, (p.r + 3) * T); g.render();
    if (!${!!process.env.SHOTS}) o['an older save: the bomber gets its new name'] = saveLoad() && /B-2/.test(g.getEntityById(bid).name);
`, 'shot_vf_air.png');

await run('Soldiers travel along connected walls', `
    // a closed 9 x 9 ring with one missing piece on the south side is not needed: the soldiers start INSIDE a closed ring
    const p = open(15, 15), c0 = p.c + 3, r0 = p.r + 3, W = new Map();
    for (let i = 0; i < 9; i++) for (const [c, r] of [[c0 + i, r0], [c0 + i, r0 + 8], [c0, r0 + i], [c0 + 8, r0 + i]]) if (!W.has(c + ',' + r)) W.set(c + ',' + r, wall(c, r));
    const at = (c, r) => W.get((c0 + c) + ',' + (r0 + r));
    const inside = (u) => { const c = Math.floor(u.x / T), r = Math.floor(u.y / T); return c >= c0 && c <= c0 + 8 && r >= r0 && r <= r0 + 8; };
    const u = g.createUnit('rifleman', (c0 + 4) * T + 16, (r0 + 4) * T + 16); sync();
    const corner = at(0, 0);
    let out = false; const go = (e, s) => { for (let i = 0; i < s * 20; i++) { g.updateSimulation(0.05); if (!inside(e)) out = true; } };
    g.issueOrders([u], { kind: 'mount', wallId: corner.id }, false); go(u, 14);
    o['from inside a closed ring he reaches the CORNER section'] = u.onWall === corner.id && !u.wallWalk && corner.occupants.includes(u.id) || [u.state, u.onWall, corner.id];
    o['he never went outside'] = !out;
    // along the wall to the opposite corner, over occupied sections
    const mid = at(4, 0), men = [0, 1].map(i => g.createUnit('rifleman', (c0 + 4) * T + 10 + i * 12, (r0 + 2) * T)); sync();
    g.issueOrders(men, { kind: 'mount', wallId: mid.id }, false); step(8);
    o['two soldiers hold the section in between'] = mid.occupants.length === 2;
    const far = at(8, 0); let left = false, walked = false;
    g.issueOrders([u], { kind: 'mount', wallId: far.id }, false);
    for (let i = 0; i < 12 * 20; i++) { g.updateSimulation(0.05); if (!u.onWall) left = true; if (u.wallWalk && u._fs > 0) walked = true; }
    o['from wall to wall he stays up there the whole way'] = !left && walked && u.onWall === far.id && u.mountSlot !== null || [left, walked, u.onWall];
    o['the section he passed still has its two soldiers, his old place is free'] = mid.occupants.length === 2 && corner.occupants.length === 0;
    // stop halfway
    g.issueOrders([u], { kind: 'mount', wallId: at(8, 8).id }, false); step(1.5);
    o['on his way'] = u.wallWalk === true;
    select(u); g.stopSelected ? g.stopSelected() : g.stopUnit(u); step(3);
    o['STOP halfway: he takes a position on the wall right there'] = u.state === 'idle' && !u.wallWalk && !!u.onWall && u.onWall !== at(8, 8).id && g.getEntityById(u.onWall).occupants.includes(u.id) || [u.state, u.wallWalk, u.onWall];
    // save in the middle of a walk
    g.issueOrders([u], { kind: 'mount', wallId: at(8, 8).id }, false); step(0.8);
    const uid = u.id, goal = at(8, 8).id;
    o['save / load in the middle of the walk'] = u.wallWalk && saveLoad();
    const u2 = g.getEntityById(uid); step(10);
    o['he finishes the walk after loading'] = u2.onWall === goal && !u2.wallWalk;
    // an ordinary move order still takes him down
    let out2 = false; g.issueOrders([u2], { kind: 'move', x: (c0 + 4) * T + 16, y: (r0 + 4) * T + 16 }, false); for (let i = 0; i < 160; i++) { g.updateSimulation(0.05); if (!inside(u2)) out2 = true; }
    o['a move order takes him down inside'] = !u2.onWall && inside(u2);
    o['he never set foot outside'] = !out2;
    // section destroyed under a walker
    const G = (c, r) => g.wallTiles.get((r0 + r) * MAP_COLS + c0 + c);
    const a = g.getEntityById(men[0].id); g.issueOrders([a], { kind: 'mount', wallId: G(8, 2).id }, false);
    for (let i = 0; i < 200 && !(a.wallWalk && a.onWall !== mid.id); i++) g.updateSimulation(0.05);
    const under = g.getEntityById(a.onWall); g.killEntity(under, 'zombie'); step(2);
    o['a section destroyed under a passing soldier: he comes down alive, not stuck'] = !!g.getEntityById(a.id) && a.onWall !== under.id && (!a.wallWalk || g.isWallTop(g.getEntityById(a.onWall))) || [a.onWall, a.wallWalk, a.state];
    // not connected: over the ground
    const lone = wall(c0 + 4, r0 + 4), b = g.getEntityById(men[1].id); sync();
    g.issueOrders([b], { kind: 'mount', wallId: lone.id }, false); step(12);
    o['a wall that is not connected is reached over the ground as before'] = b.onWall === lone.id || [b.state, b.onWall];
    // a turret on a section in between is walked past
    const t = g.createBuilding('turret', G(0, 4).x, G(0, 4).y, true); t.mountedOn = G(0, 4).id; t.elevated = true; G(0, 4).mountedTurret = t.id;
    const s = g.createUnit('rifleman', G(0, 6).x + 32, G(0, 6).y); sync();
    g.issueOrders([s], { kind: 'mount', wallId: G(0, 6).id }, false); step(4); left = !s.onWall;
    g.issueOrders([s], { kind: 'mount', wallId: G(0, 2).id }, false);
    for (let i = 0; i < 160; i++) { g.updateSimulation(0.05); if (!s.onWall) left = true; }
    o['past a wall turret without leaving the wall'] = !left && s.onWall === G(0, 2).id || [left, s.onWall];
`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
