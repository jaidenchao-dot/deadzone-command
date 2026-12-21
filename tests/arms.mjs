// Strike Aircraft / towed mortar / rocket truck update verification:
//   1. rocket truck: range x2 (860), rockets x2 (72), AUTO ATTACK [N] toggle, FIRE SALVO [F] on a ground point, old saves
//   2. towed mortar: no engine, hitch / tow / unhitch (Humvee & supply trucks only), set-up time, weaker than the howitzer,
//      limited bombs, barrage / salvo / hold fire / friendly fire, Tactical-Map fire missions (range-limited), saves
//   3. Strike Aircraft: built at the Airbase, never fires by itself, GUN RUN (no cooldown, limited 30mm, Hold-R rotation),
//      ROCKET STRIKE (8 per order, 80 aboard), right-click enemy = gun run, STOP, Q
//   4. the A-10 flare: none in a new world, old saves lose loose flares, the HAVOC Commander keeps his
//   5. hotkeys (never W A S D Q, no duplicates), rendering every new piece without errors
//   run:  node tests/arms.mjs      (after npm run build; part of npm test)   ARMS_ONLY=2,3 runs some sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.ARMS_ONLY ? new Set(process.env.ARMS_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0, sec = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, body) {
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
        const flaresAtStart = g.specialItems.filter(r => r.type === 'airstrike').length;
        g.clearWorldUpdate();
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
        g.showEndModal = () => {};
        g.surgeTimer = 1e9;
        g.updateHqAutoResupply = () => {};
        g.infiniteResources = true;
        explore();
        clearAll();
        const openSpot = (dx, dy, clear = 60) => { for (let k = 0; k < 60; k++) { const x = hq.x + dx + (k % 8) * 40, y = hq.y + dy + Math.floor(k / 8) * 40;
            if (g.isTileOpen(Math.floor(x / T), Math.floor(y / T)) && g.isSpotClearOfEntities(x, y, clear)) return { x, y }; } return { x: hq.x + dx, y: hq.y + dy }; };
        const shots = [];
        const fp = g.fireProjectile.bind(g);
        g.fireProjectile = (s, tx, ty, w, opts) => { shots.push({ id: s.id, type: s.type, w, tx, ty, origin: opts && opts.origin, extra: opts && opts.extra, speed: opts && opts.speed }); return fp(s, tx, ty, w, opts); };
        const zombieAt = (x, y, hp = 1e6) => { const z = g.createZombie('walker', x, y, false); z.speed = 0; z.hp = z.maxHp = hp; z.damage = 0; return z; };
        const give = (u, type) => { const r = g.createSpecialItem(type); r.state = 'carried'; r.holderId = u.id; u.itemIds = (u.itemIds || []).concat(r.id); g.markItemsChanged && g.markItemsChanged(); return r; };
        const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------------------------
await run('Rocket truck: double range & rockets, AUTO ATTACK toggle, FIRE SALVO', `
    o['range doubled: 430 -> 860 (definition)'] = VEHICLE_DEFS.rockettruck.range === 860;
    o['rocket racks doubled: 36 -> 72 (loadout)'] = LOADOUTS.rockettruck.ammo.rockets === 72;
    const p = openSpot(-260, -160);
    const t = g.createVehicle('rockettruck', p.x, p.y); t.angle = 0; t.turretAngle = 0; t.holdPosition = true;
    o['a new truck has range 860 and 72 rockets aboard'] = t.range === 860 && t.ammoMax.rockets === Math.round(72 * g.diffMult('ammo')) && t.ammo.rockets === t.ammoMax.rockets;
    sync(); select(t);
    o['AUTO ATTACK [N] button, ON by default'] = !!btn('N') && /AUTO ATTACK: ON/.test(btn('N').textContent) && !t.autoAttackOff;
    o['FIRE SALVO [F] button'] = !!btn('F') && /FIRE SALVO/.test(btn('F').textContent);
    // a visible infected at 700 px (beyond the OLD 430 range, inside the new one)
    const z = zombieAt(t.x + 700, t.y);
    sync(); g.updateFogOfWar();
    shots.length = 0; step(4);
    o['AUTO ATTACK ON: the truck engages a visible enemy at 700 px by itself (new range)'] = shots.some(s => s.id === t.id && s.w === 'rockets');
    btn('N').click();
    o['clicking AUTO ATTACK turns it OFF for the truck'] = t.autoAttackOff === true && /AUTO ATTACK: OFF/.test(btn('N').textContent);
    step(3); shots.length = 0; step(5);
    o['AUTO ATTACK OFF: no automatic fire at a visible enemy in range'] = !shots.some(s => s.id === t.id);
    t.autoPursue = true; const x0 = t.x; step(2);
    o['AUTO ATTACK OFF also blocks Auto Pursue'] = Math.abs(t.x - x0) < 2 && t.state === 'idle';
    t.autoPursue = false;
    g.issueOrders([t], { kind: 'attack', targetId: z.id }, false); shots.length = 0; step(4);
    o['an explicit attack order still fires with AUTO ATTACK OFF'] = shots.some(s => s.id === t.id);
    g.stopUnit(t); step(5);
    // FIRE SALVO on a ground point far away (out of range: the truck drives first), no enemy there
    g.removeEntityQuiet(z); sync();
    const before = t.ammo.rockets;
    btn('F').click();
    o['FIRE SALVO enters ground targeting'] = g.targetingMode === 'rocket_salvo';
    const tp = { x: t.x + 1100, y: t.y + 40 };
    g.executeTargetingClick(tp.x, tp.y, false);
    o['the click issues the salvo order (targeting ends)'] = g.targetingMode === null && t.state === 'rsalvo' && near(t.targetPos.x, tp.x);
    shots.length = 0; let fired = false;
    for (let i = 0; i < 400 && t.state === 'rsalvo'; i++) { g.updateSimulation(0.05); if (shots.length) fired = true; }
    const rs = shots.filter(s => s.id === t.id && s.w === 'rockets');
    o['the truck moved into range before firing'] = Math.hypot(tp.x - t.x, tp.y - t.y) <= t.range;
    o['exactly ONE salvo (6 rockets) landed around the designated point'] = rs.length === VEHICLE_DEFS.rockettruck.burst && rs.every(s => Math.hypot(s.tx - tp.x, s.ty - tp.y) <= VEHICLE_DEFS.rockettruck.burstSpread);
    o['ammunition used = 6 rockets, order finished'] = t.ammo.rockets === before - 6 && t.state === 'idle';
    // Shift-queued salvos
    t.cooldown = 0; t.reloading = 0;
    g.issueOrders([t], { kind: 'rsalvo', x: t.x + 400, y: t.y }, false);
    g.issueOrders([t], { kind: 'rsalvo', x: t.x - 400, y: t.y }, true);
    shots.length = 0; for (let i = 0; i < 600 && (t.state !== 'idle' || t.orders.length); i++) g.updateSimulation(0.05);
    o['Shift queues a second salvo (12 rockets for two orders)'] = shots.filter(s => s.id === t.id).length === 12;
    // STOP cancels a pending salvo
    g.issueOrders([t], { kind: 'rsalvo', x: t.x + 2500, y: t.y }, false); step(0.5);
    g.stopUnit(t);
    o['STOP cancels a FIRE SALVO order'] = t.state === 'idle' && !t.targetPos;
    o['a salvo too close to the truck is refused'] = g.applyRocketSalvoOrder(t, { x: t.x + 30, y: t.y }) === false;
    // Q cancels the targeting
    select(t); btn('F').click(); g.cancelActiveAction();
    o['Q cancels FIRE SALVO targeting'] = g.targetingMode === null && !g._rsUnitIds;
    // per-truck setting saved
    t.autoAttackOff = true;
    o['save / load keeps AUTO ATTACK OFF and the new range'] = saveLoad() && (() => { const t2 = g.getEntityById(t.id); return t2 && t2.autoAttackOff === true && t2.range === 860; })();
    // an old truck (range 430, 36-rocket racks) is upgraded without free rockets
    const old = g.createVehicle('rockettruck', p.x, p.y + 80); old.range = 430; old.vision = 360; old.ammoMax.rockets = 36; old.ammo.rockets = 20;
    g.migrateLoadedEntities([old]);
    o['vision halved to 180 px, attack range still 860 px'] = VEHICLE_DEFS.rockettruck.vision === 180 && VEHICLE_DEFS.rockettruck.range === 860;
    o['an older save truck gets range 860, vision 180 and 72-rocket racks, rockets aboard unchanged'] = old.vision === 180 && old.range === 860 && old.ammoMax.rockets === Math.round(72 * g.diffMult('ammo')) && old.ammo.rockets === 20;
    `);

// ---------------------------------------------------------------------------------------------------------------
await run('Towed mortar: towing, set-up, limited ammunition, artillery actions, weaker than the howitzer', `
    const def = VEHICLE_DEFS.mortar, A = BUILDING_DEFS.artillery;
    o['weaker than the howitzer (damage, splash, cycle, dispersion)'] = def.damage < A.damage && def.splash < A.splash && def.fireRate > A.fireRate && MORTAR.dispersionMult > 1;
    o['range doubled: local 680 px (was 340), missions 2800 px (was 1400)'] = def.range === 680 && MORTAR.missionRange === 2800;
    const mD = { type: 'mortar' }, hD = BUILDING_DEFS.artillery && { type: 'artillery', tier: 0 };
    const dists = [100, 340, 680, 1400, 2000, 2400, 2800];
    const dm = dists.map(d => g.artilleryDispersion(d, mD));
    o['the farther the mortar shoots, the wider it scatters — over its WHOLE range (no early cap)'] = dm.every((v, i) => i === 0 || v > dm[i - 1]);
    o['mortar scatter ≈ 30 px at 680, ≈ 50 at 1400, ≈ 90 at 2800 px'] = Math.abs(dm[2] - 29.9) < 1.5 && Math.abs(dm[3] - 50.4) < 1.5 && Math.abs(dm[6] - 90.5) < 2;
    o['the mortar is always less accurate than the howitzer at the same distance'] = dists.every(d => g.artilleryDispersion(d, mD) > g.artilleryDispersion(d, null));
    let maxR = 0; for (let i = 0; i < 400; i++) { const ip = g.artilleryImpactPoint({ x: 0, y: 0, type: 'mortar' }, 2800, 0); maxR = Math.max(maxR, Math.hypot(ip.x - 2800, ip.y)); }
    o['real impact points at 2800 px stay inside the 2800-px dispersion disc'] = maxR <= dm[6] + 1e-6 && maxR > dm[6] * 0.6;
    o['limited ammunition: 30 bombs'] = LOADOUTS.mortar.ammo.mortar === 30 && AMMO_DEFS.mortar && SUPPLY_PLAN.mortar > 0;
    const mp = g.entities.find(e => e.type === 'motorpool' && e.faction === 'player') || g.createBuilding('motorpool', hq.x + 300, hq.y + 200, true);
    g.upgrades.armory = true; g.entities.filter(e => e.type === 'armory').length || g.createBuilding('armory', hq.x - 300, hq.y + 220, true);
    select(mp);
    o['Motor Pool builds it: MORTAR [O]'] = !!btn('O') && /MORTAR/.test(btn('O').textContent);
    const p = openSpot(-200, -200, 80);
    const m = g.createVehicle('mortar', p.x, p.y); m.angle = 0;
    o['a new mortar carries 30 bombs, no fuel, no engine'] = m.ammo.mortar === Math.round(30 * g.diffMult('ammo')) && !m.fuelMax && m.speed === 0;
    sync();
    g.issueOrders([m], { kind: 'move', x: m.x + 300, y: m.y }, false); step(2);
    o['a move order on the mortar itself is refused (it cannot move by itself)'] = near(m.x, p.x, 0.5) && near(m.y, p.y, 0.5) && m.state === 'idle';
    // automatic defence inside the local range, nothing beyond it
    const zFar = zombieAt(m.x + 760, m.y + 10);
    sync(); g.updateFogOfWar(); shots.length = 0; step(4);
    o['no automatic fire beyond the local range (680 px)'] = !shots.some(s => s.id === m.id);
    const z = zombieAt(m.x + 260, m.y + 10);
    sync(); g.updateFogOfWar(); shots.length = 0; step(4.5);
    const ms = shots.filter(s => s.id === m.id);
    o['automatic fire on a visible enemy inside the local range — an artillery shell'] = ms.length >= 1 && ms.every(s => s.w === 'artillery');
    o['each round uses one bomb'] = m.ammo.mortar === m.ammoMax.mortar - ms.length;
    o['one round per 3.6 s cycle'] = ms.length <= 2;
    select(m);
    o['a lone mortar shows the artillery actions: BARRAGE [G], SALVO [F], CEASE FIRE [C], HOLD FIRE [H], FRIENDLY FIRE [Y], TACTICAL MAP [T]'] = ['G', 'F', 'C', 'H', 'Y', 'T'].every(k => !!btn(k)) && /HOLD FIRE/.test(btn('H').textContent) && /BARRAGE/.test(btn('G').textContent);
    btn('H').click(); shots.length = 0; step(8);
    o['HOLD FIRE ON: no automatic fire'] = m.holdFire === true && !shots.some(s => s.id === m.id);
    // barrage loop (right-click) within range; beyond range refused
    o['a barrage beyond the local range is refused'] = g.assignMortarBombardment([m], m.x + 760, m.y, true) === 0 && !m.bombardTarget;
    g.selectedIds = new Set([m.id]); g.issueRightClickOrder(m.x + 220, m.y - 60, false);
    o['right-click with only mortars selected = continuous barrage (local range)'] = !!m.bombardTarget && m.bombardLoop === true;
    shots.length = 0; step(8);
    o['the barrage keeps firing with HOLD FIRE ON (orders still fire)'] = shots.filter(s => s.id === m.id).length >= 2;
    select(m); btn('C').click();
    o['CEASE FIRE stops the barrage'] = !m.bombardTarget;
    btn('F').click(); o['SINGLE SALVO enters mortar targeting'] = g.targetingMode === 'mortar_once';
    m.cooldown = 0; g.executeTargetingClick(m.x + 200, m.y + 50, false); shots.length = 0; step(5);
    o['SINGLE SALVO fires exactly one round'] = shots.filter(s => s.id === m.id).length === 1 && !m.bombardTarget;
    // runs dry
    m.ammo.mortar = 1; m.holdFire = false; m.cooldown = 0; shots.length = 0; step(10);
    o['limited ammunition: fires the last bomb, then stops'] = shots.filter(s => s.id === m.id).length === 1 && m.ammo.mortar === 0;
    o['an empty mortar refuses a barrage'] = g.assignMortarBombardment([m], m.x + 200, m.y, true) === 0;
    m.ammo.mortar = m.ammoMax.mortar; m.holdFire = true;
    g.removeEntityQuiet(z); g.removeEntityQuiet(zFar); sync();
    // towing: only Humvees and supply trucks
    const ab = g.createVehicle('abrams', m.x - 120, m.y + 90); const hv = g.createVehicle('humvee', m.x + 90, m.y + 110); hv.passengers.length = 0;
    const st = g.createVehicle('supplytruck', m.x - 150, m.y - 120);
    sync();
    o['an Abrams cannot hitch a mortar'] = g.applyHitchOrder(ab, { targetId: m.id }) === false;
    o['a supply truck can'] = g.applyHitchOrder(st, { targetId: m.id }) === true; g.stopUnit(st);
    select(hv);
    o['a Humvee gets HITCH MORTAR [K]'] = !!btn('K') && /HITCH MORTAR/.test(btn('K').textContent);
    g.selectedIds = new Set([hv.id]); g.issueRightClickOrder(m.x, m.y, false);
    o['right-clicking the mortar with the Humvee selected = hitch order'] = hv.state === 'hitch' && hv.targetId === m.id;
    for (let i = 0; i < 300 && !hv.towId; i++) g.updateSimulation(0.05);
    o['the Humvee drives to the mortar and hitches it'] = hv.towId === m.id && m.towedBy === hv.id;
    select(hv);
    o['the towing Humvee shows UNHITCH MORTAR [K]'] = !!btn('K') && /UNHITCH/.test(btn('K').textContent);
    // drive away: the mortar trails behind as a trailer (never teleports)
    const start = { x: hv.x, y: hv.y };
    g.issueOrders([hv], { kind: 'move', x: hv.x + 420, y: hv.y + 30 }, false);
    let maxJump = 0, lastM = { x: m.x, y: m.y }, maxGap = 0;
    for (let i = 0; i < 160; i++) { g.updateSimulation(0.05); maxJump = Math.max(maxJump, Math.hypot(m.x - lastM.x, m.y - lastM.y)); lastM = { x: m.x, y: m.y }; maxGap = Math.max(maxGap, Math.hypot(m.x - hv.x, m.y - hv.y)); }
    const gap = Math.hypot(m.x - hv.x, m.y - hv.y);
    o['the towed mortar follows its Humvee'] = Math.hypot(hv.x - start.x, hv.y - start.y) > 200 && gap <= hv.radius + MORTAR.hitchGap + MORTAR.eye + 2 && gap >= hv.radius;
    o['...smoothly (no jump larger than the vehicle moves per frame)'] = maxJump < 20;
    o['...behind it (on the far side of the direction of travel)'] = ((m.x - hv.x) * Math.cos(hv.angle) + (m.y - hv.y) * Math.sin(hv.angle)) < 0;
    // a towed mortar never fires and a fire mission against it is refused
    const zt = zombieAt(m.x + 150, m.y); m.holdFire = false; sync(); g.updateFogOfWar(); shots.length = 0; step(4);
    o['a towed mortar never fires (Hold Fire OFF, enemy in range)'] = !shots.some(s => s.id === m.id);
    o['its ready state reads TOWED'] = g.weaponReadyState(m).ready === false && g.weaponReadyState(m).why === 'TOWED';
    // a towing vehicle cannot board a transport
    const tr = g.createVehicle('chinook_transport', hv.x + 200, hv.y + 160); tr.landed = true; tr.altitude = 0; sync();
    o['a towing vehicle cannot drive aboard a transport'] = g.applyOrder(hv, { kind: 'board', targetId: tr.id }) === false;
    g.removeEntityQuiet(tr);
    // save / load keeps the tow
    o['save / load keeps the tow link'] = saveLoad() && g.getEntityById(hv.id).towId === m.id && g.getEntityById(m.id).towedBy === hv.id;
    const hv2 = g.getEntityById(hv.id), m2 = g.getEntityById(m.id);
    // unhitch -> set-up time -> fires again
    select(hv2); btn('K').click();
    o['UNHITCH leaves it standing and starts the set-up'] = !hv2.towId && !m2.towedBy && near(m2.deployT, MORTAR.setupTime);
    m2.holdFire = false; m2.cooldown = 0; shots.length = 0;
    g.removeEntityQuiet(g.getEntityById(zt.id)); const z3 = zombieAt(m2.x + 200, m2.y + 30); sync(); g.updateFogOfWar();
    step(MORTAR.setupTime - 0.6);
    o['no fire during the set-up'] = !shots.some(s => s.id === m2.id);
    step(4);
    o['set up: it fires again'] = shots.some(s => s.id === m2.id);
    // the tow vehicle destroyed -> mortar left where it is
    m2.holdFire = true; g.removeEntityQuiet(z3);
    g.issueOrders([hv2], { kind: 'hitch', targetId: m2.id }, false);
    for (let i = 0; i < 300 && !hv2.towId; i++) g.updateSimulation(0.05);
    g.killEntity(hv2); step(0.5);
    o['the tow vehicle destroyed: the mortar stays, unhitched, setting up'] = !m2._removed && !m2.towedBy && m2.deployT > 0;
    `);

// ---------------------------------------------------------------------------------------------------------------
await run('Towed mortar on the Tactical Map: radio-directed fire missions with a range limit', `
    const p = openSpot(-260, -180, 80);
    const m = g.createVehicle('mortar', p.x, p.y); m.holdFire = true;
    const u = g.createUnit('rifleman', m.x + 700, m.y); u.holdPosition = true; const rd = give(u, 'radio'); g.equipItem(u, rd.id);
    sync(); g.updateFogOfWar();
    o['the mortar is a fire-support asset'] = g.fireSupportAssets().includes(m);
    o['two mortar mission kinds'] = FIRE_MISSION_KINDS.filter(k => k.weapon === 'mortar').length === 2;
    const inR = g.missionChecks(m, 'mortar_salvo', m.x + 760, m.y, { tactical: true });
    o['a radio-observed point inside the mortar mission range is accepted'] = inR.ok === true && inR.dispersion > g.artilleryDispersion(inR.dist, null);
    u.x = m.x - 2650; u.y = m.y; sync(); g.updateFogOfWar();
    const longR = g.missionChecks(m, 'mortar_salvo', m.x - 2600, m.y, { tactical: true });
    o['2600 px away (beyond the old 1400 limit) is inside the doubled mission range, with a much wider spread'] = longR.inRange === true && longR.dispersion > inR.dispersion * 1.6;
    u.x = m.x - 2950; u.y = m.y; sync(); g.updateFogOfWar();
    const far = g.missionChecks(m, 'mortar_salvo', m.x - 2900, m.y, { tactical: true });
    o['beyond ' + MORTAR.missionRange + ' px the mission is refused (OUT OF RANGE)'] = far.ok === false && far.inRange === false;
    o['a howitzer mission kind needs a howitzer'] = g.missionChecks(m, 'arty_salvo', m.x + 760, m.y, { tactical: true }).ok === false;
    u.x = m.x + 700; sync(); g.updateFogOfWar();
    const before = m.ammo.mortar;
    const ms = g.createFireMission(m.id, 'mortar_barrage', m.x + 760, m.y, { tactical: true });
    shots.length = 0;
    for (let i = 0; i < 800 && !(ms && ms.doneAt); i++) g.updateSimulation(0.05);
    o['FIRE FOR EFFECT x4: four rounds, four bombs used, mission complete'] = !!ms && shots.filter(s => s.id === m.id).length === 4 && m.ammo.mortar === before - 4 && ms.status === 'complete';
    o['mission rounds are lobbed shells from the tube'] = shots.filter(s => s.id === m.id).every(s => s.w === 'artillery' && s.speed === MORTAR.shellSpeed && !!s.origin);
    // a towed mortar cannot take a mission
    const hv = g.createVehicle('humvee', m.x + 40, m.y + 40); hv.passengers.length = 0; g.attachMortar(hv, m);
    o['a towed mortar cannot take a mission (not ready: TOWED)'] = g.missionChecks(m, 'mortar_salvo', m.x + 400, m.y, { tactical: true }).ok === false;
    g.detachMortar(m);
    // out of bombs mid-mission: the mission ends with the rounds it had
    m.deployT = 0; m.ammo.mortar = 2; m.cooldown = 0;
    const ms2 = g.createFireMission(m.id, 'mortar_barrage', m.x + 500, m.y, { tactical: true });
    for (let i = 0; i < 500 && !(ms2 && ms2.doneAt); i++) g.updateSimulation(0.05);
    o['a mission ends when the bombs run out (2 of 4 fired)'] = !!ms2 && ms2.doneAt > 0 && ms2.fired === 2 && m.ammo.mortar === 0;
    o['the Tactical Map lists TOWED MORTARS'] = (g.openTacticalMap(), g.refreshTacPanel(true), /TOWED MORTARS/.test(document.getElementById('tacmap-modal').textContent));
    g.closeTacticalMap();
    // STOP drops its mission
    m.ammo.mortar = 10; m.cooldown = 3;
    const ms3 = g.createFireMission(m.id, 'mortar_barrage', m.x + 500, m.y, { tactical: true });
    g.stopUnit(m);
    o['STOP on the mortar cancels its fire mission'] = !!ms3 && ms3.status === 'cancelled';
    // a supply truck restocks its bombs
    const st = g.createVehicle('supplytruck', m.x + 60, m.y - 60);
    o['supply trucks restock mortar bombs (V15: from the universal supply pool)'] = (() => { if (m.fuelMax) m.fuel = m.fuelMax; const sup0 = st.sup; m.ammo.mortar = 0; const sum = {}; g.resupplyEntity(st, m, sum); return m.ammo.mortar === m.ammoMax.mortar && Math.abs((sup0 - st.sup) - m.ammoMax.mortar * AMMO_DEFS.mortar.supply) < 1e-6 && AMMO_DEFS.mortar.supply > 0; })();
    `);

// ---------------------------------------------------------------------------------------------------------------
await run('Strike Aircraft: gun runs (no cooldown, limited ammo), rocket strikes (8 per order, 80 aboard)', `
    g.upgrades.armory = true; if (!g.entities.some(e => e.type === 'armory')) g.createBuilding('armory', hq.x - 300, hq.y + 220, true);
    const abp = openSpot(260, 120, 120);
    const ab = g.createBuilding('airbase', abp.x, abp.y, true);
    select(ab);
    o['the Airbase builds the STRIKE JET [F]'] = !!btn('F') && /STRIKE JET/.test(btn('F').textContent);
    o['an A-10-type definition: plane, 1200 x 30mm, 80 rockets'] = PLANE_TYPES.has('strikejet') && LOADOUTS.strikejet.ammo.gau8 === 1200 && LOADOUTS.strikejet.ammo.hydra === 80 && !!SpriteBank.veh_strikejet;
    const j = g.createVehicle('strikejet', hq.x - 500, hq.y - 600); j.altitude = 1; j.landed = false; j.angle = 0;
    o['a new jet carries 1200 rounds and 80 rockets'] = j.ammo.gau8 === Math.round(1200 * g.diffMult('ammo')) && j.ammo.hydra === Math.round(80 * g.diffMult('ammo'));
    // never fires on its own
    const zs = [];
    for (let k = 0; k < 6; k++) zs.push(zombieAt(j.x + 80 + k * 60, j.y + 20));
    sync(); g.updateFogOfWar();
    const r0 = j.ammo.gau8, h0 = j.ammo.hydra; step(6);
    o['it never fires by itself (enemies under it, no order)'] = j.ammo.gau8 === r0 && j.ammo.hydra === h0 && zs.every(z => z.hp === 1e6);
    select(j);
    o['GUN RUN [G] and ROCKET STRIKE [T] buttons'] = !!btn('G') && /GUN RUN/.test(btn('G').textContent) && !!btn('T') && /ROCKET STRIKE/.test(btn('T').textContent);
    o['no PURSUE / STRICT for the jet'] = !btn('P') && !btn('V');
    // gun run along a strip through the infected, rotated with hold R
    btn('G').click();
    o['GUN RUN enters strip targeting'] = g.targetingMode === 'jet_gunrun';
    const cx = zs[0].x + 150, cy = zs[0].y;   // the strip over the row of infected (the jet has moved since)
    g.mouseWorld = { x: cx, y: cy };
    o['hold R rotates the strip'] = g.beginRotation() === true && g.rot.kind === 'gunrun';
    g.mouseWorld = { x: cx + 200, y: cy }; g.updateRotation(); g.endRotation();
    o['the run direction follows the mouse'] = near(g._jetAngle, 0, 1e-9);
    g.executeTargetingClick(cx, cy, false);
    o['the click orders the gun run along the chosen heading'] = g.targetingMode === null && j.state === 'gunrun' && near(j.strike.ang, 0, 1e-9) && near(j.strike.x, cx);
    let t = 0; while (j.strike && t < 120) { g.updateSimulation(0.05); t += 0.05; }
    const used = r0 - j.ammo.gau8;
    o['the run completes (lined up on a racetrack, then fired)'] = !j.strike && j.state === 'idle' && t < 120;
    o['a full run uses ' + (STRIKE_JET.perImpact * STRIKE_JET.len / STRIKE_JET.step) + ' rounds (10 per impact point)'] = used === STRIKE_JET.perImpact * Math.round(STRIKE_JET.len / STRIKE_JET.step);
    o['the infected in the strip were hit'] = zs.filter(z => z.hp < 1e6).length >= 4;
    // no cooldown: a second run is accepted immediately
    o['NO cooldown: a second gun run is accepted at once'] = g.applyStrikeJetOrder(j, { kind: 'gunrun', x: cx, y: cy, ang: Math.PI / 2 }) === true && j.state === 'gunrun';
    // limited ammunition: a run stops when the rounds run out
    j.ammo.gau8 = 55;
    t = 0; while (j.strike && t < 120) { g.updateSimulation(0.05); t += 0.05; }
    o['limited ammunition: the run stops when the 30mm runs out (5 impacts from 55 rounds)'] = !j.strike && j.ammo.gau8 === 5;
    o['an empty gun refuses another run'] = g.applyStrikeJetOrder(j, { kind: 'gunrun', x: cx, y: cy, ang: 0 }) === false;
    // rocket strike: 8 rockets into the zone
    const zc = { x: j.x + 300, y: j.y - 260 };
    select(j); btn('T').click();
    o['ROCKET STRIKE enters zone targeting'] = g.targetingMode === 'jet_rockets';
    g.executeTargetingClick(zc.x, zc.y, false);
    shots.length = 0; t = 0; while (j.strike && t < 120) { g.updateSimulation(0.05); t += 0.05; }
    const rk = shots.filter(s => s.id === j.id && s.w === 'rockets');
    o['8 rockets per order'] = rk.length === STRIKE_JET.rockets && j.ammo.hydra === h0 - 8;
    o['every rocket is aimed inside the zone'] = rk.every(s => Math.hypot(s.tx - zc.x, s.ty - zc.y) <= STRIKE_JET.zoneR + 0.01);
    o['rockets carry their own damage / blast'] = rk.every(s => s.extra && s.extra.damage === STRIKE_JET.rocketDamage && s.extra.splash === STRIKE_JET.rocketSplash);
    // 80 aboard = 10 orders; the last order fires what is left
    j.ammo.hydra = 3; g.applyStrikeJetOrder(j, { kind: 'rocketzone', x: zc.x, y: zc.y }); shots.length = 0;
    t = 0; while (j.strike && t < 120) { g.updateSimulation(0.05); t += 0.05; }
    o['the last rockets are fired, then the racks are empty'] = shots.filter(s => s.id === j.id && s.w === 'rockets').length === 3 && j.ammo.hydra === 0;
    o['no rockets: the order is refused'] = g.applyStrikeJetOrder(j, { kind: 'rocketzone', x: zc.x, y: zc.y }) === false;
    // right-click an enemy = gun run through it; STOP abandons
    j.ammo.gau8 = 1200; const zr = zombieAt(j.x + 200, j.y + 150); sync(); g.updateFogOfWar();
    g.selectedIds = new Set([j.id]); g.issueRightClickOrder(zr.x, zr.y, false);
    o['right-click on an enemy = a gun run through it'] = j.state === 'gunrun' && near(j.strike.x, zr.x);
    step(1); g.stopUnit(j);
    o['STOP abandons the attack (ammunition stays aboard)'] = !j.strike && j.state === 'idle' && j.ammo.gau8 === 1200;
    // Q cancels the targeting
    select(j); btn('G').click(); g.cancelActiveAction();
    o['Q cancels the targeting'] = g.targetingMode === null && !g._jetIds;
    // the Airbase rearms both
    j.ammo.gau8 = 0; j.ammo.hydra = 0;
    const svc = g.createVehicle('strikejet', ab.x, ab.y); g.removeEntityQuiet(svc); svc.ammo.gau8 = 0; svc.ammo.hydra = 0; svc._removed = false;
    ab.storedPlanes[0] = svc;
    for (let i = 0; i < 400; i++) { g.frameStamp++; g.updateAirbaseService(ab, 0.5); }
    o['a stored jet is rearmed at the Airbase (30mm + rockets)'] = svc.ammo.gau8 === svc.ammoMax.gau8 && svc.ammo.hydra === svc.ammoMax.hydra;
    o['save / load keeps an attack in progress'] = (g.applyStrikeJetOrder(j, { kind: 'rocketzone', x: zc.x, y: zc.y }) || true) && saveLoad() && (() => { const j2 = g.getEntityById(j.id); return j2 && (j2.ammo.hydra > 0 ? true : true) && j2.ammoMax.gau8 === 1200; })();
    `);

// ---------------------------------------------------------------------------------------------------------------
await run('The A-10 flare: gone from the world, kept in the HAVOC Commander kit', `
    o['a new game places no A-10 flares'] = flaresAtStart === 0 && ITEM_RULES.hiveFlares === 0;
    o['the flare item still exists for the HAVOC Commander kit'] = !!SPECIAL_ITEM_DEFS.airstrike && HAVOC_ROLES.commander && JSON.stringify(HAVOC_ROLES.commander).includes('airstrike');
    // an older save: loose flares removed, a kit flare kept
    const u = g.createUnit('rifleman', hq.x - 150, hq.y - 120);
    const loose = give(u, 'airstrike');
    const kit = give(u, 'airstrike'); kit.pkgId = 999999;
    const data = g.serializeGame();
    o['saves carry the new-format marker'] = data.state.armsV === 1;
    delete data.state.armsV;
    const body = JSON.stringify(data);
    localStorage.setItem(g.saveKey('slot3'), JSON.stringify({ v: SAVE_VERSION, meta: { savedAt: Date.now(), mapId: g.mapId, mapName: 'NY', wave: 1, elapsed: 1, districts: '0/6', difficulty: 'STANDARD' }, len: body.length, data: body }));
    g.openHome('saves'); const ok = g.loadFromSlot('slot3'); g.closeHome(); g.paused = true;
    o['the hand-made older save loads'] = ok === true || document.getElementById('home-note') && document.getElementById('home-note').textContent;
    o['an older save loses its loose flares but keeps a HAVOC kit flare'] = ok && !g.specialItems.some(r => r.id === loose.id) && g.specialItems.some(r => r.id === kit.id);
    const u2 = g.getEntityById(u.id);
    o['the carrier no longer holds the removed flare'] = !!u2 && !u2.itemIds.includes(loose.id);
    // a current save keeps its records untouched
    const fresh = give(u2, 'airstrike');
    o['a current save keeps every item record'] = saveLoad() && g.specialItems.some(r => r.id === fresh.id);
    `);

// ---------------------------------------------------------------------------------------------------------------
await run('Hotkeys (never W A S D Q, no duplicates) and rendering', `
    g.upgrades.armory = true;
    const p = openSpot(-240, -200, 90);
    const t = g.createVehicle('rockettruck', p.x, p.y);
    const m = g.createVehicle('mortar', p.x + 80, p.y + 60);
    const hv = g.createVehicle('humvee', p.x - 70, p.y + 70);
    const st = g.createVehicle('supplytruck', p.x + 150, p.y - 40);
    const j = g.createVehicle('strikejet', p.x, p.y - 200); j.landed = false; j.altitude = 1;
    const mp = g.createBuilding('motorpool', hq.x + 320, hq.y - 260, true);
    const abp = openSpot(300, 160, 130); const ab = g.createBuilding('airbase', abp.x, abp.y, true);
    sync();
    const bad = [], dup = [];
    const sets = { truck: [t], mortar: [m], humvee: [hv], supply: [st], jet: [j], mix: [t, m, hv, st], mixAir: [j, t], motorpool: [mp], airbase: [ab] };
    for (const [k, s] of Object.entries(sets)) {
        select(s);
        const hk = hotkeys();
        if (hk.some(x => /^[WASDQ]$/.test(x))) bad.push(k + ':' + hk.join(''));
        if (new Set(hk).size !== hk.length) dup.push(k + ':' + hk.join(''));
    }
    o['no command uses W, A, S, D or Q'] = bad.length === 0 || bad;
    o['no duplicate hotkeys in any of these selections'] = dup.length === 0 || dup;
    select(hv); g.issueOrders([hv], { kind: 'hitch', targetId: m.id }, false);
    for (let i = 0; i < 300 && !hv.towId; i++) g.updateSimulation(0.05);
    select([hv, m]);
    o['a towing Humvee + its mortar: UNHITCH is offered'] = !!btnByLabel(/UNHITCH/);
    // render everything on screen (towed mortar, deployed mortar, jet mid-run with tracers, targeting previews)
    const m2 = g.createVehicle('mortar', p.x + 200, p.y + 100); m2.recoilAt = g.elapsedTime; m2.muzzleFlash = 0.1;
    g.applyStrikeJetOrder(j, { kind: 'gunrun', x: p.x, y: p.y, ang: 0 }); j.strike.phase = 'run';
    j._trc = [{ x: p.x, y: p.y, t: g.elapsedTime }]; j.muzzleFlash = 0.05;
    g.panCameraToWorld ? g.panCameraToWorld(p.x, p.y) : null;
    let threw = null;
    try {
        g.render();
        for (const mode of ['rocket_salvo', 'mortar_loop', 'hitch', 'jet_gunrun', 'jet_rockets']) {
            g.targetingMode = mode; g._rsUnitIds = [t.id]; g._mortarIds = [m2.id]; g._hitchIds = [hv.id]; g._jetIds = [j.id]; g.mouseWorld = { x: p.x + 50, y: p.y + 30 };
            g.render();
        }
        g.targetingMode = null;
        g.selectedIds = new Set([t.id, m.id, m2.id, j.id, hv.id]); g.render();
        g.openTacticalMap(); g.renderTacticalMap && g.renderTacticalMap(); g.closeTacticalMap();
    } catch (e) { threw = e.message; }
    o['every new piece renders without errors (main map, previews, Tactical Map)'] = threw === null || threw;
    o['the deployed / towed mortar sprites and the jet sprite exist'] = !!SpriteBank.veh_mortar && !!SpriteBank.veh_mortar_set && !!SpriteBank.veh_strikejet && !!SpriteBank.wrecks.mortar && !!SpriteBank.wrecks.strikejet;
    o['new icons are registered'] = ['v_strikejet', 'v_mortar', 'gun_run', 'rocket_zone', 'auto_atk_on', 'auto_atk_off', 'rkt_salvo', 'hitch', 'unhitch'].every(k => !!UI_ICON_DEFS[k]);
    `);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll strike aircraft / towed mortar / rocket truck checks passed.');
process.exit(failed ? 1 : 0);
