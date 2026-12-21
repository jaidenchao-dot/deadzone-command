// Humvee crew update verification: every new Humvee ships with one soldier aboard (Pop 2 = hull + gunner); the roof
// .50 cal needs a soldier aboard; soldiers 2-4 take the top-right / bottom-left / bottom-right windows and fire only
// while COMBAT MODE has the windows down (their own weapon / ammo); windows up = full HP, down = 85% (proportion kept).
//   run:  node tests/humvee-crew.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, body) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
        const startHumvees = g.entities.filter(e => e.type === 'humvee' && e.faction === 'player').map(h => ({ n: h.passengers.length, t: h.passengers.map(p => p.type).join(','), inList: h.passengers.some(p => g.entities.includes(p)) }));
        const popStart = g.popUsed;
        g.clearWorldUpdate();
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const sync = () => { g.buildSpatialGrid(); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) row[c] = 2; } };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
        const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
        g.showEndModal = () => {};
        g.surgeTimer = 1e9;
        g.updateHqAutoResupply = () => {};
        explore();
        clearAll();
        // an open spot near the HQ, clear of other entities
        const openSpot = (dx, dy) => { for (let k = 0; k < 40; k++) { const x = hq.x + dx + (k % 7) * 40, y = hq.y + dy + Math.floor(k / 7) * 40;
            if (g.isTileOpen(Math.floor(x / T), Math.floor(y / T)) && g.isSpotClearOfEntities(x, y, 60)) return { x, y }; } return { x: hq.x + dx, y: hq.y + dy }; };
        // shots by kind: the Humvee itself (roof gun) vs a window gunner (category 'unit' shooter with the Humvee's id)
        const shots = [];
        const fp = g.fireProjectile.bind(g);
        g.fireProjectile = (s, tx, ty, w, opts) => { shots.push({ id: s.id, cat: s.category, type: s.type, seat: s.seat, tid: opts && opts.targetId, ox: opts && opts.origin ? opts.origin.x : null, oy: opts && opts.origin ? opts.origin.y : null }); return fp(s, tx, ty, w, opts); };
        const zombieAt = (x, y) => { const z = g.createZombie('walker', x, y, false); z.speed = 0; z.hp = z.maxHp = 1e6; z.damage = 0; return z; };
        const freshHumvee = (x, y, crew) => { const h = g.createVehicle('humvee', x, y); h.angle = 0; h.turretAngle = 0; h.holdPosition = true;
            while (h.passengers.length < crew) { const u = g.createUnit('rifleman', x, y); g.entities.splice(g.entities.indexOf(u), 1); u._removed = true; h.passengers.push(u); }
            if (crew === 0) h.passengers.length = 0; return h; };
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------- 1. crew at spawn
await run('Section 1: Humvees spawn with one soldier aboard; population', `
    o['both starting Humvees carry exactly one rifleman (not in the entity list)'] = startHumvees.length === 2 && startHumvees.every(s => s.n === 1 && s.t === 'rifleman' && !s.inList);
    o['starting population unchanged (Humvee + gunner = the Humvee\\'s 2 Pop)'] = popStart === UNIT_DEFS.engineer.pop + 2 * UNIT_DEFS.rifleman.pop + UNIT_DEFS.shotgunner.pop + 2 * VEHICLE_DEFS.humvee.pop + VEHICLE_DEFS.supplytruck.pop || popStart;
    o['Humvee Pop cost still 2, hull alone counts 1'] = VEHICLE_DEFS.humvee.pop === 2 && g.vehicleOwnPop('humvee') === 1 && g.vehicleOwnPop('mrap') === VEHICLE_DEFS.mrap.pop;
    g.cheats.instantProduction = true; g.infiniteResources = true;
    let mp = g.entities.find(e => e.type === 'motorpool' && e.faction === 'player');
    if (!mp) { const p = openSpot(-260, 120); mp = g.createBuilding('motorpool', p.x, p.y, true); g.resMarkDirty(); sync(); }
    g.recalcPopulation(); const pop0 = g.popUsed; const n0 = g.entities.filter(e => e.type === 'humvee').length;
    const ok = g.queueUnitProduction(mp, 'humvee', 'vehicle');
    g.recalcPopulation();
    const made = g.entities.filter(e => e.type === 'humvee');
    const nh = made[made.length - 1];
    o['a produced Humvee (instant production) has its gunner aboard'] = ok !== false && made.length === n0 + 1 && nh.passengers.length === 1 && nh.passengers[0].type === 'rifleman';
    o['producing a Humvee uses exactly 2 Pop'] = g.popUsed - pop0 === 2;
    g.unloadVehiclePassengers(nh); g.recalcPopulation();
    const gun = g.entities.find(e => e.type === 'rifleman' && Math.hypot(e.x - nh.x, e.y - nh.y) < 120 && e.state === 'idle');
    o['the gunner can be unloaded as an ordinary rifleman (Pop unchanged)'] = nh.passengers.length === 0 && !!gun && !gun._removed && g.popUsed - pop0 === 2;
    const ab = g.createAbandonedVehicle('humvee', hq.x - 400, hq.y + 300, 0);
    o['an abandoned Humvee has nobody aboard'] = ab.passengers.length === 0;
    g.removeEntityQuiet(ab);
`);

// ---------------------------------------------------------------------------------------------- 2. roof gunner
await run('Section 2: the .50 cal needs a soldier aboard', `
    const p = openSpot(-300, -260);
    const h = freshHumvee(p.x, p.y, 0); sync();
    const z = zombieAt(p.x + 150, p.y); sync();
    shots.length = 0; step(3);
    o['empty Humvee: the .50 cal never fires'] = shots.filter(s => s.id === h.id).length === 0;
    o['empty Humvee: no target search (turret stays in line)'] = g.selectCombatTarget(h) === null && Math.abs(h.turretAngle - h.angle) < 0.01;
    select(h);
    o['card says NO GUNNER'] = /NO GUNNER/.test(document.getElementById('sel-stats').textContent);
    const u = g.createUnit('rifleman', p.x + 30, p.y + 30); u.state = 'board'; u.targetId = h.id; sync();
    step(4);
    o['a soldier boards → he mans the gun'] = h.passengers.length === 1 && g.humveeGunner(h) === h.passengers[0];
    o['manned Humvee: the .50 cal fires (roof gun = the Humvee shooter)'] = shots.filter(s => s.id === h.id && s.cat === 'vehicle').length > 3;
    o['windows up: no window shots'] = shots.filter(s => s.id === h.id && s.cat === 'unit').length === 0;
    select(h);
    o['card shows .50 CAL MANNED and the [MG] seat chip'] = /50 CAL MANNED/.test(document.getElementById('sel-stats').textContent) && /\\[MG\\]/.test(document.getElementById('pax-bay') ? document.getElementById('pax-bay').textContent : document.body.textContent);
    g.removeEntityQuiet(z);
`);

// ---------------------------------------------------------------------------------------------- 3. window gunners
await run('Section 3: window gunners (TR / BL / BR) fire only with the windows down', `
    const p = openSpot(-300, -260);
    const h = freshHumvee(p.x, p.y, 4); sync();
    const crew = g.humveeCrew(h);
    o['4 soldiers: gunner + TR, BL, BR in boarding order'] = crew.gunner === h.passengers[0] && crew.windows[0] === h.passengers[1] && crew.windows[1] === h.passengers[2] && crew.windows[2] === h.passengers[3];
    o['seat tags MG / TR / BL / BR'] = h.passengers.map(q => g.humveeSeatTag(h, q)).join(',') === 'MG,TR,BL,BR';
    // enemy on the TOP side (−Y with the hull facing +X)
    const zt = zombieAt(p.x + 10, p.y - 150); sync();
    shots.length = 0; step(3);
    o['windows UP: the window gunners hold fire'] = shots.filter(s => s.cat === 'unit' && s.id === h.id).length === 0;
    select(h);
    const b = btn('G');
    o['COMBAT MODE button [G] shows WINDOWS UP'] = !!b && /WINDOWS UP/.test(b.textContent);
    const hp0 = h.maxHp; h.hp = hp0 * 0.5;
    b.click();
    o['G lowers the windows'] = h.windowsDown === true && /WINDOWS DOWN/.test(btn('G').textContent);
    o['windows down: max HP −15%, damage proportion kept'] = h.maxHp === Math.round(hp0 * 0.85) && Math.abs(h.hp / h.maxHp - 0.5) < 0.01;
    const ammo0 = h.passengers.map(q => q.ammo[q.ammoType]);
    shots.length = 0; step(3);
    const ws = shots.filter(s => s.cat === 'unit' && s.id === h.id);
    const trPos = g.humveeWindowPos(h, HUMVEE_CREW.windows[0]);
    o['windows DOWN: the TOP RIGHT gunner fires at the enemy on its side'] = ws.length > 2 && ws.every(s => s.type === 'rifleman' && s.seat === 'TR' && Math.hypot(s.ox - trPos.x, s.oy - trPos.y) < 12 && s.oy < p.y);
    o['… and only the TR window (BL / BR cannot see that side)'] = ws.every(s => s.seat === 'TR' && s.oy < p.y - 5);
    o['the TR soldier spent its OWN ammunition'] = h.passengers[1].ammo[h.passengers[1].ammoType] < ammo0[1] && h.passengers[2].ammo[h.passengers[2].ammoType] === ammo0[2];
    o['the roof .50 cal keeps firing too'] = shots.filter(s => s.cat === 'vehicle' && s.id === h.id).length > 0;
    o['the TR weapon is out of the window'] = h._win[0].out >= 1;
    g.removeEntityQuiet(zt);
    // enemy on the BOTTOM side, behind the cab -> BL and BR
    const zb = zombieAt(p.x - 40, p.y + 160); sync();
    shots.length = 0; step(3);
    const wb = shots.filter(s => s.cat === 'unit' && s.id === h.id);
    const blPos = g.humveeWindowPos(h, HUMVEE_CREW.windows[1]), brPos = g.humveeWindowPos(h, HUMVEE_CREW.windows[2]);
    const fromBL = wb.filter(s => s.seat === 'BL').length, fromBR = wb.filter(s => s.seat === 'BR').length;
    o['enemy on the bottom side: BOTTOM LEFT and BOTTOM RIGHT both fire'] = fromBL > 1 && fromBR > 1 && fromBL + fromBR === wb.length;
    o['the TR weapon is pulled back in once its side is clear'] = h._win[0].out === 0;
    // rotated hull: the sides follow the vehicle
    h.angle = Math.PI / 2; h.turretAngle = h.angle; h._win.forEach(w => { if (w) { w.tid = null; w.out = 0; } });   // facing +Y: its top side (−Y local) now faces +X
    g.removeEntityQuiet(zb);
    const zr = zombieAt(p.x + 150, p.y); sync();
    shots.length = 0; step(3);
    const wr = shots.filter(s => s.cat === 'unit' && s.id === h.id);
    const trPos2 = g.humveeWindowPos(h, HUMVEE_CREW.windows[0]);
    o['rotated Humvee: the TR window still covers the vehicle\\'s own top side'] = wr.length > 1 && wr.every(s => s.seat === 'TR' && Math.hypot(s.ox - trPos2.x, s.oy - trPos2.y) < 12);
    // strict targeting is honoured
    const z2 = zombieAt(p.x - 150, p.y); sync();
    h.strictTargetId = z2.id;
    shots.length = 0; step(2);
    o['strict target: window gunners shoot only the strict target'] = shots.filter(s => s.cat === 'unit' && s.id === h.id).every(s => s.tid === z2.id);
    h.strictTargetId = null;
    // windows back up
    g.toggleHumveeWindows([h]);
    o['windows UP again: max HP restored, proportion kept'] = h.windowsDown === false && h.maxHp === hp0 && Math.abs(h.hp / h.maxHp - 0.5) < 0.01;
    shots.length = 0; step(2);
    o['windows UP again: window gunners stop'] = shots.filter(s => s.cat === 'unit' && s.id === h.id).length === 0;
    // render a frame with the windows down & weapons out (no errors)
    g.toggleHumveeWindows([h]); step(1); g.panCameraToWorld(h.x, h.y); g.render();
    o['rendered with gunner + window gunners'] = !!SpriteBank.veh_humvee_gunner;
    // save / load keeps the mode, max HP and seats
    const id = h.id, mh = h.maxHp;
    o['save / load works'] = saveLoad();
    const h2 = g.getEntityById(id) || g.entities.find(e => e.id === id);
    o['after load: windows still down, same max HP, 4 soldiers in the same seats'] = !!h2 && h2.windowsDown === true && h2.maxHp === mh && h2.passengers.length === 4 && h2.passengers.map(q => g.humveeSeatTag(h2, q)).join(',') === 'MG,TR,BL,BR';
`);

// ---------------------------------------------------------------------------------------------- 4. edge cases
await run('Section 4: armour research while the windows are down; unarmed passengers; old saves', `
    const p = openSpot(-300, -260);
    const h = freshHumvee(p.x, p.y, 1); sync();
    const up0 = h.maxHp;
    g.setHumveeWindows(h, true);
    h.maxHp = Math.round(h.maxHp * 1.25); h.hp = h.maxHp;   // what the armour research does to every vehicle
    g.setHumveeWindows(h, false);
    o['armour research while down: raising the windows gives the researched windows-up HP'] = Math.abs(h.maxHp - Math.round(up0 * 1.25)) <= 1 && h.hp === h.maxHp;
    const civ = g.createUnit('survivor_civilian' in UNIT_DEFS ? 'survivor_civilian' : 'rifleman', p.x, p.y);
    if (civ.type !== 'rifleman') {
        g.entities.splice(g.entities.indexOf(civ), 1); civ._removed = true;
        const h3 = freshHumvee(p.x + 200, p.y, 0); h3.passengers.push(civ);
        o['an unarmed civilian cannot man the .50 cal'] = civ.unarmed !== true || g.humveeGunUnmanned(h3);
    } else { g.removeEntityQuiet(civ); }
    // an old save's Humvee (no windowsDown field, no crew) loads with windows up and a silent gun until someone boards
    delete h.windowsDown; h.passengers.length = 0;
    o['old-save Humvee: windows up, unmanned'] = !h.windowsDown && g.humveeGunUnmanned(h);
    select(h);
    o['old-save Humvee: COMBAT MODE button available'] = !!btn('G') && /WINDOWS UP/.test(btn('G').textContent);
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL HUMVEE CREW CHECKS PASSED');
process.exit(failed ? 1 : 0);
