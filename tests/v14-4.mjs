// V14 bug-fix prompt verification (still V14): lower locomotive fuel use, a radio built into every aircraft, larger
// storage capacities, radiation zones that end after 5 minutes and are marked (world label, HUD, minimap, Tactical
// Map) until they do, radiation sickness for the player's units (slow visible HP loss, ☢ marker, card, radio), ground
// weapons that mostly miss aircraft and prefer ground targets, and the new animated pixel-art atomic detonation.
//   run:  node tests/v14-4.mjs      (after npm run build; part of npm test)   V144_ONLY=3,4  V144_DEBUG=1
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
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
    const sync = () => g.buildSpatialGrid();
    const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
    const hq = g.getHqEntity();
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const pin = (e) => { e.autoPursue = false; e.state = 'idle'; e.orders = []; e.targetPos = null; e.speed = 0; return e; };
`;

async function run(name, body) {
    if (process.env.V144_ONLY && !process.env.V144_ONLY.split(',').includes(name.split('.')[0])) return {};
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g0.paused = true; g0.clearWorldUpdate();
        ${H}
        explore(); clearAll(); g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {};
        g.showEndModal = () => {};
        const out = {};
        try {
        ${body}
        } catch (e) { out.c_zz_exception = [false, 'scenario threw: ' + (e && e.stack || e)]; }
        return out; })()`);
    if (process.env.V144_DEBUG) console.log(JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('c_')))).slice(0, 20000));
    for (const [k, v] of Object.entries(r)) if (k.startsWith('c_')) check(!!v[0], v[1]);
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
    return r;
}
const C = (name, cond, msg) => `out.c_${name} = [!!(${cond}), ${JSON.stringify(msg)} + ''];`;

// ---------------------------------------------------------------------------------------------------------------
await run('1. Train fuel & storage capacities', `
    ${C('ver', "GAME_VERSION === 'V15'", 'V15')}
    ${C('fuel', "RAIL.fuelPerTile <= (1 / 14) / 2.5 && RAIL.fuelPerTile > 0", 'locomotives burn a third of the old Oil per tile (1/42 instead of 1/14)')}
    out.range = RAIL.fuelTank / RAIL.fuelPerTile;
    ${C('range', "out.range >= 12000", 'a full 300-Oil tank now lasts ~12,600 tiles per locomotive (was 4,200)')}
    ${C('hq', "RES_STORAGE.hq.scrap === 3000 && RES_STORAGE.hq.fuel === 1200", 'HQ store 3,000 Scrap / 1,200 Oil (was 1,500 / 600)')}
    ${C('depot', "RES_STORAGE.depot.scrap === 2500 && RES_STORAGE.depot.fuel === 1250", 'depot 2,500 / 1,250 (was 1,000 / 500)')}
    ${C('tiers', "STORAGE_UPGRADES[0].capScrap === 5000 && STORAGE_UPGRADES[0].capFuel === 2500 && STORAGE_UPGRADES[1].capScrap === 10000 && STORAGE_UPGRADES[1].capFuel === 5000", 'depot upgrades 5,000 / 2,500 and 10,000 / 5,000 (were 2,000 / 1,000 and 4,000 / 2,000)')}
    ${C('cap', "g.storageCap(hq).scrap === 3000 && g.storageCap(hq).fuel === 1200", 'the HQ entity uses the new capacity')}
    g.updateHUDReadouts();
    ${C('hud', "document.getElementById('ui-scrap-cap').textContent === '/3000' && document.getElementById('ui-fuel-cap').textContent === '/1200'", 'top bar shows the new capacity (SCRAP: n/3000)')}
    g.scrap = 2800;
    ${C('fits', "Math.abs(hq.res.scrap - 2800) < 1 && !(hq.resReserve && hq.resReserve.scrap > 0.5)", '2,800 Scrap fits in the HQ store (it used to overflow)')}
    const d = g.createBuilding('storage', hq.x + 160, hq.y - 160, true); g.resMarkDirty(); sync();
    ${C('dcap', "g.storageCap(d).scrap === 2500 && g.resCapacity().scrap === 5500", 'a finished depot adds 2,500 (network 5,500)')}
    ${C('desc', "/2,500 Scrap/.test(BUILDING_DEFS.storage.desc) && /10,000/.test(BUILDING_DEFS.storage.desc)", 'depot description lists the new capacities')}
`);

await run('2. Built-in radio on every aircraft', `
    ${C('none', "g.radioOperators().length === 0", 'no radio operators at the start (radios are still in HQ storage)')}
    const hum = pin(g.createVehicle('humvee', hq.x + 80, hq.y + 60));
    const heli = pin(g.createVehicle('chinook_transport', hq.x - 1400, hq.y - 1400)); heli.fuel = heli.maxFuel || 1e6;
    const bomber = pin(g.createVehicle('bomber', hq.x + 1400, hq.y - 2000)); bomber.altM = bomber.altTgt = 5000;
    sync(); g.updateFogOfWar(); g.frameStamp++;
    const ops = g.radioOperators();
    ${C('heli', "ops.some(o => o.ent === heli && o.builtin)", 'a helicopter is a radio operator without any item')}
    ${C('bomber', "ops.some(o => o.ent === bomber)", 'the Bomber is a radio operator too')}
    ${C('ground', "!ops.some(o => o.ent === hum) && !g.hasRadioEquipped(hum)", 'a ground vehicle still needs an installed radio')}
    ${C('range', "Math.abs(ops.find(o => o.ent === heli).r - g.entityVision(heli)) < 1e-6 && g.isRadioCovered(heli.x + g.entityVision(heli) - 5, heli.y) && !g.isRadioCovered(heli.x + g.entityVision(heli) + 40, heli.y)", 'coverage = the aircraft’s own view range')}
    ${C('flag', "g.hasRadioEquipped(heli) && heli.itemIds === undefined || (heli.itemIds || []).length === 0", 'no item is created or carried for it')}
    const art = g.createBuilding('artillery', hq.x + 200, hq.y + 150, true); sync();
    const chk = g.missionChecks(art, 'arty_salvo', heli.x + 60, heli.y + 40);
    out.why = chk.why;
    ${C('mission', "chk.covered && chk.covered.ent === heli && !chk.why.some(w => /RADIO/.test(w))", 'a fire mission can be designated at a point only the helicopter observes')}
    const mech = g.createUnit('mechanic', heli.x + 30, heli.y); sync();
    const rec = g.createSpecialItem('radio'); rec.state = 'carried'; rec.holderId = mech.id; mech.itemIds = [rec.id];
    const ci = g.canInstallItem(mech, rec, heli);
    ${C('install', "!ci.ok && /BUILT-IN/.test(ci.why)", 'installing a radio on an aircraft is refused (it has one built in)')}
    select(heli);
    ${C('card', "/RADIO OPERATOR/.test(document.getElementById('selection-panel').textContent)", 'the aircraft card shows RADIO OPERATOR')}
    // stored at an Airbase / destroyed: no longer in the world, no coverage
    g.removeEntityQuiet(heli); g.frameStamp++;
    ${C('gone', "!g.radioOperators().some(o => o.ent === heli)", 'an aircraft that leaves the world (stored / destroyed) stops covering')}
    g.frameStamp++;
    ${C('dead', "(() => { bomber.hp = 0; g.frameStamp++; const r = !g.radioOperators().some(o => o.ent === bomber); bomber.hp = bomber.maxHp; return r; })()", 'a destroyed aircraft never counts')}
`);

await run('3. Radiation zone: 5 minutes, then gone; marked until then', `
    const X = hq.x + 2400, Y = hq.y - 2200;
    g.detonateAtomic(X, Y, BOMB_PAYLOADS.atomic.splash, null);
    step(2);
    ${C('zone', "g.radZones.length === 1 && Math.abs(g.radZones[0].t - (300 - 2)) < 0.5", 'the atomic blast leaves a 5:00 radiation zone')}
    ${C('msg', "radio.some(m => /RADIATION ZONE ACTIVE FOR 5:00/.test(m))", 'the radio announces it')}
    g.updateHUDReadouts();
    const warn = document.getElementById('rad-warn');
    out.warn = warn.textContent;
    ${C('hud', "!warn.classList.contains('off') && /RADIATION ZONE/.test(warn.textContent) && /GRID/.test(warn.textContent) && /4:5[0-9] LEFT/.test(warn.textContent) && getComputedStyle(warn).display !== 'none'", 'HUD warning shows the zone’s grid and the time left')}
    g.panCameraToWorld(hq.x, hq.y);
    warn.querySelector('.rad-line').click();
    ${C('click', "Math.hypot(g.cam.x + g.canvas.width / (2 * g.cam.zoom) - X, g.cam.y + g.canvas.height / (2 * g.cam.zoom) - Y) < 400", 'clicking the warning centres the camera on the zone')}
    g.render(); g.renderMinimap();
    g.openTacticalMap && g.openTacticalMap(); if (g.renderTacticalMap) g.renderTacticalMap(); if (g.closeTacticalMap) g.closeTacticalMap();
    const z = g.createZombie('walker', X + 60, Y + 40, false); z.hp = z.maxHp = 1e6; sync(); step(1);
    ${C('buff', "g.zombieIrradiated(z) && z.radUntil <= g.elapsedTime + g.radZones[0].t + 0.01", 'infected inside are irradiated (never beyond the zone’s end)')}
    // run the clock to just before the end: the status must not outlast the zone (it used to linger 45 s more)
    step(g.radZones[0].t - 1);
    ${C('still', "g.radZones.length === 1 && g.zombieIrradiated(z)", 'still active a second before 5:00')}
    step(1.6);
    ${C('ended', "g.radZones.length === 0", 'the zone is gone after 5 minutes')}
    ${C('noLinger', "!g.zombieIrradiated(z)", 'the infected lose the radiation buff when the zone ends (no 45 s linger)')}
    g.updateHUDReadouts();
    ${C('hudOff', "warn.classList.contains('off') && getComputedStyle(warn).display === 'none'", 'the HUD warning disappears with the zone')}
    // save / load keeps the zone and its timer, the menu clears the warning
    g.radZones.push({ x: X, y: Y, r: 1600, t: 200, T: 300 });
    g.openHome('saves'); const sOk = g.saveToSlot('slot2', false); const lOk = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync();
    g.updateHUDReadouts();
    ${C('save', "sOk && lOk && g.radZones.length === 1 && Math.abs(g.radZones[0].t - 200) < 0.1 && /3:20 LEFT/.test(document.getElementById('rad-warn').textContent)", 'a saved zone keeps its remaining time (warning back after loading)')}
    g.endSession && g.endSession();
    ${C('menu', "document.getElementById('rad-warn').classList.contains('off')", 'returning to the main menu clears the warning')}
`);

await run('4. Radiation sickness: slow, visible HP loss', `
    const X = hq.x + 2400, Y = hq.y - 2200;
    g.radZones.push({ x: X, y: Y, r: 600, t: 300, T: 300 });
    const rf = pin(g.createUnit('rifleman', X + 100, Y));
    const out1 = pin(g.createUnit('rifleman', X + 900, Y));
    const hum = pin(g.createVehicle('humvee', X - 120, Y + 60));
    const heli = pin(g.createVehicle('chinook_transport', X, Y - 80)); heli.fuel = 1e6;
    sync();
    const zc0 = g.entities.filter(e => e.faction === 'zombie').length;
    step(5);
    out.hp = [rf.hp, rf.maxHp, hum.hp, hum.maxHp, heli.hp, heli.maxHp];
    const lost = rf.maxHp - rf.hp, expect = rf.maxHp * RADIATION.unitFrac * 5;
    ${C('drain', "lost > expect * 0.8 && lost < expect * 1.25 && rf.hp > 0", 'infantry inside lose ~1.4% of max HP per second (about 10 HP of a Rifleman in 5 s)')}
    ${C('outside', "out1.hp === out1.maxHp", 'units outside the zone are unaffected')}
    ${C('veh', "hum.hp < hum.maxHp && (hum.maxHp - hum.hp) / hum.maxHp < lost / rf.maxHp", 'vehicles lose health more slowly (the hull shields the crew)')}
    ${C('air', "heli.hp === heli.maxHp", 'aircraft aloft are not affected')}
    ${C('sick', "g.radiationSick(rf) && !g.radiationSick(out1)", 'the unit is marked as taking radiation damage')}
    ${C('radio', "radio.some(m => /RADIATION/.test(m) && /TAKING DAMAGE/.test(m) && /GRID/.test(m))", 'radio warns that units are taking damage, with the grid')}
    select(rf);
    ${C('card', "/RADIATION/.test(document.getElementById('selection-panel').textContent) && /HP\\/s/.test(document.getElementById('selection-panel').textContent)", 'the selection card shows ☢ RADIATION −n HP/s')}
    g.panCameraToWorld(X, Y); g.render();
    ${C('bar', "rf.hp < rf.maxHp", 'the health bar is drawn (hp < max) and drops while inside')}
    // walking out stops the drain
    rf.x = X + 900; rf.y = Y + 60; sync(); const h1 = rf.hp; step(3);
    ${C('stop', "rf.hp === h1 && !g.radiationSick(rf)", 'leaving the zone stops the damage')}
    // staying inside eventually kills — the player is told, and nobody rises as a zombie
    rf.x = X + 100; rf.y = Y; sync();
    step(110);
    ${C('dies', "!g.entities.includes(rf)", 'a unit left inside dies of radiation sickness (slowly)')}
    ${C('lostMsg', "radio.some(m => /LOST TO RADIATION SICKNESS/.test(m))", 'the radio reports the loss')}
    ${C('norise', "g.entities.filter(e => e.faction === 'zombie').length === zc0", 'a radiation death never rises as a zombie')}
    ${C('havoc', "(() => { const m = g.createUnit('havoc_assault', X + 50, Y + 50); g.initHavocMarine && g.initHavocMarine(m, 'assault'); sync(); const s0 = (m.shield || 0) + m.hp; step(4); return (m.shield || 0) + m.hp < s0; })()", 'HAVOC Marines are affected too (shield first, then HP)')}
`);

await run('5. Ground fire at aircraft: mostly misses, ground targets first', `
    const X = hq.x - 900, Y = hq.y - 900;
    const m = g.createMerc('raider', X, Y, null); m.hp = m.maxHp = 1e6;
    const heli = pin(g.createVehicle('chinook_transport', X + 120, Y - 40)); heli.fuel = 1e6; heli.hp = heli.maxHp = 1e6;
    sync();
    ${C('pickAir', "g.findNearestHostile(m, 400) === heli", 'with nothing else in range a ground shooter does fire at the aircraft')}
    const rf = pin(g.createUnit('rifleman', X + 220, Y + 40)); rf.hp = rf.maxHp = 1e6; sync();
    ${C('ground', "g.findNearestHostile(m, 400) === rf", 'a ground target is preferred even when the aircraft is closer')}
    g.removeEntityQuiet(rf); sync();
    // 600 aimed rounds: about 10% connect
    const p0 = g.projectiles.length;
    for (let i = 0; i < 600; i++) g.fireProjectile(m, heli.x, heli.y, 'rifle', { targetId: heli.id });
    const shots = g.projectiles.slice(p0), hits = shots.filter(p => !p.skyMiss).length;
    out.hits = hits;
    ${C('rate', "hits >= 24 && hits <= 105", 'about 1 in 10 rounds hits an aircraft aloft (600 aimed rounds)')}
    ${C('stray', "shots.filter(p => p.skyMiss).every(p => Math.hypot(p.x + p.vx / Math.hypot(p.vx, p.vy) * p.maxDist - heli.x, p.y + p.vy / Math.hypot(p.vx, p.vy) * p.maxDist - heli.y) > heli.radius)", 'misses fly past the aircraft (spraying the sky)')}
    g.removeEntityQuiet(m); const h0 = heli.hp; step(2.5);
    out.dmg = [h0 - heli.hp, hits * m.damage];
    ${C('dmg', "Math.abs((h0 - heli.hp) - hits * m.damage) < 1", 'only the hits do damage — missed rounds come down harmlessly')}
    // landed aircraft, aircraft shooting, the infected's acid: unchanged
    heli.landed = true;
    ${C('landed', "g.groundFireAtAir(m, 'rifle', heli.id, heli.x, heli.y) === null", 'a landed aircraft is hit normally')}
    heli.landed = false;
    const ap = g.createVehicle('apache', X, Y + 300); const bm = g.createMerc('gunner', X + 100, Y + 300, null); sync();
    ${C('a2g', "g.groundFireAtAir(ap, 'hellfire', bm.id, bm.x, bm.y) === null && g.groundFireAtAir(bm, 'lmg', ap.id, ap.x, ap.y) === ap", 'aircraft firing are unaffected; a ground gunner firing at an aircraft is')}
    const sp = g.createZombie('spitter', X, Y + 200, false); sync();
    ${C('acid', "g.groundFireAtAir(sp, 'acid', heli.id, heli.x, heli.y) === null", 'Spitter acid keeps its own accuracy model')}
    ${C('aa', "(() => { AIR_FIRE.aaWeapons.add('lmg'); const r = g.groundFireAtAir(bm, 'lmg', ap.id, ap.x, ap.y) === null; AIR_FIRE.aaWeapons.delete('lmg'); return r; })()", 'a weapon listed as anti-air is exempt (hook for future AA units)')}
    // the bandit AI: with a soldier and a helicopter around it shoots the soldier
    const m2 = g.createMerc('raider', X + 600, Y, null); m2.hp = m2.maxHp = 1e6;
    heli.x = m2.x + 60; heli.y = m2.y - 30; const rf2 = pin(g.createUnit('rifleman', m2.x + 150, m2.y)); rf2.hp = rf2.maxHp = 1e6;
    sync(); m2.thinkTimer = 0; g.updateMerc(m2, 0.05);
    ${C('ai', "m2.targetId === rf2.id", 'a bandit with a soldier and a helicopter in range targets the soldier')}
`);

await run('6. Atomic detonation art', `
    const X = hq.x + 2400, Y = hq.y - 2200;
    const bl = g.detonateAtomic(X, Y, BOMB_PAYLOADS.atomic.splash, null);
    g.panCameraToWorld(X, Y - 500);
    const times = [0.1, 0.5, 1.2, 3, 8, 20, 40, 49];
    const sig = [];
    let t0 = performance.now(), frames = 0;
    for (const t of times) {
        while (bl.t < t) g.updateSimulation(0.05);
        g.render(); frames++;
        const art = g._nukeArt && g._nukeArt.get(bl);
        let n = 0; if (art) for (let i = 0; i < art.buf.length; i += 7) if (art.buf[i]) n++;
        sig.push(n);
    }
    out.sig = sig;
    ${C('art', "!!(g._nukeArt && g._nukeArt.get(bl))", 'the cloud is painted into its own pixel buffer')}
    ${C('grows', "sig[4] > sig[1] && sig[1] > 0", 'the cloud grows as it rises')}
    // the paint changes over time (animated, not one static picture)
    const art = g._nukeArt.get(bl);
    g.nukePaint(art, 20); const a = art.buf.slice(); g.nukePaint(art, 20.5); const b = art.buf;
    let diff = 0; for (let i = 0; i < a.length; i += 3) if (a[i] !== b[i]) diff++;
    ${C('anim', "diff > 50", 'the cloud billows and rolls (the picture changes from frame to frame)')}
    // colours: white-hot / orange early, grey-brown smoke later
    const warm = (buf) => { let w = 0, n = 0; for (let i = 0; i < buf.length; i += 5) { const c = buf[i]; if (!c) continue; n++; const r = c & 255, gg = (c >>> 8) & 255, bb = (c >>> 16) & 255; if (r > 200 && r - bb > 90) w++; } return n ? w / n : 0; };
    g.nukePaint(art, 1.0); const w1 = warm(art.buf);
    g.nukePaint(art, 30); const w30 = warm(art.buf);
    out.warm = [w1, w30];
    ${C('cool', "w1 > 0.4 && w30 < w1 * 0.5", 'fireball colours early, cooled smoke later')}
    // performance: one repaint of the full-size cloud
    const tt = performance.now(); for (let i = 0; i < 5; i++) g.nukePaint(art, 25 + i * 0.1); const ms = (performance.now() - tt) / 5;
    out.ms = ms;
    ${C('perf', "ms < 12", 'a full repaint of the cloud stays under 12 ms (repainted at most 15 times a second after the first seconds)')}
    let guard = 0; while (g.atomicBlasts.length && guard++ < 1000) g.updateSimulation(0.25);
    g.render();
    ${C('done', "g.atomicBlasts.length === 0 && !g._nukeArt", 'the art is released when the cloud has gone')}
    ${C('dmgSame', "ATOMIC.front === 1.6 && BOMB_PAYLOADS.atomic.splash === 1600", 'the blast itself is unchanged (1,600 px, 1.6 s shock front)')}
`);

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V14 BUG-FIX CHECKS PASSED');
await browser.close();
process.exit(failed ? 1 : 0);
