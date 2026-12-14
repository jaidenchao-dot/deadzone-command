// V11.7 verification (the "V12 update: bomber remodel, turret specializations & building visual improvements" prompt):
// bomber remodel (art only — stats & behaviour unchanged), the four turret specializations (Normal / Minigun / Sniper
// piercing / High Energy Laser burning + limited contact spread), wall-mounted compatibility, saves, the player building
// art pass (same keys / sizes / footprints) and the render-only idle animations, infinite mode.
//   run:  node tests/v11-7.mjs      (after npm run build; part of npm test)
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
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const tile = (x, y) => ({ x: Math.floor(x / T) * T + 16, y: Math.floor(y / T) * T + 16 });
        const select = (...es) => { g.selectedIds.clear(); es.forEach(e => g.selectedIds.add(e.id)); g.updateSelectionUI(); };
        const btn = (k) => document.querySelector('.cmd-btn[data-hotkey="' + k + '"]');
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const byId = (id) => g.entities.find(e => e.id === id);
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await run('Section 1: bomber remodel — new silhouette, identical gameplay', {}, `
    const d = VEHICLE_DEFS.bomber, hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9;
    o['bomber stats unchanged (HP 780, speed 210, dmg 170, cycle 1.3, splash 80, radius 26, bombs 12)'] = d.hp === 780 && d.speed === 210 && d.damage === 170 && d.fireRate === 1.3 && d.splash === 80 && d.radius === 26 && LOADOUTS.bomber.ammo.bombs === 12 && d.weapon === 'bomb';
    const spr = SpriteBank.veh_bomber, cx = spr.getContext('2d');
    const op = (x, y) => cx.getImageData(x, y, 1, 1).data[3] > 0;
    o['same 64x64 sprite key, facing +X'] = spr.width === 64 && spr.height === 64;
    o['long fuselage: nose at the right edge, tail at the left'] = op(62, 32) && op(2, 32) && !op(63, 20);
    o['swept wings reach the wing tips near the canvas edges (bomber span)'] = op(14, 4) && op(14, 59);
    let px = 0; const data = cx.getImageData(0, 0, 64, 64).data; for (let i = 3; i < data.length; i += 4) if (data[i] > 0) px++;
    o['a substantial airframe (> 900 drawn pixels)'] = px > 900;
    o['a wreck sprite is generated from the new art'] = !!(SpriteBank.wrecks && SpriteBank.wrecks.bomber);
    const b = g.createVehicle('bomber', hq.x + 100, hq.y + 100);
    const z = g.createZombie('brute', hq.x + 120, hq.y - 300); z.hp = z.maxHp = 1e6; sync(); g.updateFogOfWar();
    let bombs = 0; const orig = g.fireProjectile.bind(g);
    g.fireProjectile = (s, tx, ty, w, op2) => { if (s === b && w === 'bomb') { bombs++; o._bx = s.x; o._by = s.y; } return orig(s, tx, ty, w, op2); };
    select(b); g.issueRightClickOrder(z.x, z.y);
    step(12);
    g.fireProjectile = orig;
    o['the bomber still flies its attack passes and drops bombs'] = bombs > 0;
    delete o._bx; delete o._by;
`);

await run('Section 4: turret specializations — choices, purchase, exclusivity', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; g.scrap = 20000; g.fuel = 20000;
    const p = tile(hq.x - 200, hq.y + 150);
    const t = g.createBuilding('turret', p.x, p.y, true); sync();
    o['the default turret keeps its V10 stats'] = t.damage === 15 && t.fireRate === 0.28 && t.range === 220 && t.magSize === 150 && !t.spec;
    select(t);
    o['a finished default turret shows the four choices (NORMAL N, MINIGUN M, SNIPER K, LASER L)'] = ['N', 'M', 'K', 'L'].every(k => btn(k)) && btn('N').textContent.includes('NORMAL') && btn('M').textContent.includes('MINIGUN') && btn('K').textContent.includes('SNIPER') && btn('L').textContent.includes('LASER');
    o['each choice can be inspected: tooltip lists its weapon properties and cost'] = (() => { btn('K').dispatchEvent(new MouseEvent('mouseenter')); const c = document.getElementById('tt-cost').textContent, tt = document.getElementById('tt-title').textContent; return tt.includes('Sniper') && c.includes('300 Scrap') && c.includes('RANGE 380') && c.includes('PIERCES 3'); })();
    const bp = g.createBuilding('turret', p.x + 64, p.y, false); bp.underConstruction = true; select(bp);
    o['a turret blueprint cannot be specialized yet'] = !btn('N') && g.specializeTurrets([bp], 'normal') === 0;
    g.removeEntityQuiet(bp);
    select(t);
    const n0 = g.entities.length, id = t.id, x = t.x, y = t.y, s0 = g.scrap, f0 = g.fuel; t.hp = Math.round(t.maxHp * 0.5);
    btn('M').click();
    o['choosing MINIGUN converts THIS turret (same id, position, no second turret)'] = t.spec === 'minigun' && t.id === id && t.x === x && t.y === y && g.entities.length === n0 && g.entities.filter(e => e.type === 'turret').length === 1;
    o['the exact cost is charged once'] = s0 - g.scrap === TURRET_SPECS.minigun.scrap && f0 - g.fuel === TURRET_SPECS.minigun.fuel;
    o['health proportion is kept'] = Math.abs(t.hp / t.maxHp - 0.5) < 0.01;
    o['the new weapon comes with a full belt'] = t.magSize === 360 && t.mag === 360 && t.reloading === 0;
    select(t);
    const s1 = g.scrap;
    o['specializations are exclusive: no choice buttons any more, the panel only shows the active one'] = !btn('N') && !btn('K') && !btn('L') && [...document.querySelectorAll('.cmd-btn')].some(b => b.textContent.includes('MINIGUN') && b.classList.contains('disabled'));
    o['buying again (any spec, even the same) is refused without charge'] = g.specializeTurrets([t], 'sniper') === 0 && g.specializeTurrets([t], 'minigun') === 0 && g.scrap === s1 && t.spec === 'minigun';
    // several turrets at once, as far as resources allow
    const ts = [0, 1, 2].map(i => g.createBuilding('turret', p.x + i * 48, p.y + 96, true)); sync();
    g.scrap = TURRET_SPECS.sniper.scrap * 2 + 10; g.fuel = 5000;
    o['a multi-selection is converted while resources last'] = g.specializeTurrets(ts, 'sniper') === 2 && ts.filter(q => q.spec === 'sniper').length === 2 && !ts[2].spec;
    o['the selection card names the specialization'] = (() => { select(ts[0]); return document.getElementById('sel-stats').textContent.includes('SNIPER'); })();
    o['no specialization is universally superior (each wins one axis)'] = (() => { const S = TURRET_SPECS; const dps = k => S[k].damage * (S[k].roundsPerShot || 1) / S[k].fireRate;
        return dps('minigun') > dps('normal') && dps('minigun') > dps('sniper') && S.sniper.range > S.normal.range && S.sniper.range > S.laser.range && S.sniper.damage > 5 * S.normal.damage && S.normal.hpMult > S.minigun.hpMult && S.minigun.heavyMult < 1 && !!S.laser.beam; })();
`);

await run('Section 4: combat — normal, minigun rate & ammo, heavy targets', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; g.scrap = 20000; g.fuel = 20000;
    const mk = (dx, spec) => { const q = tile(hq.x - 300 + dx, hq.y + 250); const t = g.createBuilding('turret', q.x, q.y, true); if (spec) { t.spec = spec; g.applyTurretSpec(t, true); } return t; };
    const shots = new Map(); const orig = g.fireProjectile.bind(g);
    g.fireProjectile = (s, tx, ty, w, op) => { if (s.category === 'building') shots.set(s.id, (shots.get(s.id) || 0) + 1); return orig(s, tx, ty, w, op); };
    const fight = (t) => { const z = g.createZombie('walker', t.x + 120, t.y, false); z.hp = z.maxHp = 1e6; z.speed = 0; sync(); g.updateFogOfWar(); const m0 = t.mag; step(3); const n = shots.get(t.id) || 0; g.removeEntityQuiet(z); return { n, z, used: m0 - t.mag }; };
    const base = mk(0, null), nrm = mk(500, 'normal'), mini = mk(1000, 'minigun');
    const rb = fight(base), rn = fight(nrm), rm = fight(mini);
    o['the default turret still fires (~1 round / 0.28 s)'] = rb.n >= 8 && rb.n <= 12;
    o['the Normal turret fires reliably with more damage per round than the default'] = rn.n >= 8 && nrm.damage > base.damage;
    o['the Minigun puts far more rounds downrange than the Normal turret (' + rm.used + ' vs ' + rn.used + ')'] = rm.used >= 3 * rn.used;
    o['minigun ammunition is counted exactly: 2 rounds per shot leave the belt'] = rm.used === 2 * rm.n;
    // belt runs dry -> reload (no unlimited magazine)
    mini.mag = 4; mini.reloading = 0; const z2 = g.createZombie('walker', mini.x + 100, mini.y, false); z2.hp = z2.maxHp = 1e6; z2.speed = 0; sync(); g.updateFogOfWar();
    step(0.6);
    o['an empty minigun belt forces the 7 s belt change'] = mini.reloading > 6 && mini.mag === 0;
    step(7.5);
    o['after the belt change it fires again'] = mini.mag > 0 && mini.mag < 360;
    g.removeEntityQuiet(z2);
    g.fireProjectile = orig;
    // heavy targets: half damage from minigun rounds, full from everything else
    const br = g.createZombie('brute', hq.x + 600, hq.y + 600, false), wk = g.createZombie('walker', hq.x + 700, hq.y + 600, false); sync();
    const h0 = br.hp, w0 = wk.hp;
    g.applyProjectileImpact({ x: br.x, y: br.y, faction: 'player', damage: 14, splash: 0, weapon: 'rifle', heavyMult: 0.5, targetId: br.id, sx: br.x - 100, sy: br.y, shooterId: mini.id });
    g.applyProjectileImpact({ x: wk.x, y: wk.y, faction: 'player', damage: 14, splash: 0, weapon: 'rifle', heavyMult: 0.5, targetId: wk.id, sx: wk.x - 100, sy: wk.y, shooterId: mini.id });
    o['minigun rounds do half damage to a heavy mutant, full to a walker'] = h0 - br.hp === 7 && w0 - wk.hp === 14;
    g.applyProjectileImpact({ x: br.x, y: br.y, faction: 'player', damage: 14, splash: 0, weapon: 'rifle', targetId: br.id, sx: br.x - 100, sy: br.y });
    o['other weapons are unaffected (existing damage rules)'] = h0 - br.hp === 21;
`);

await run('Section 4: Sniper — range, piercing along the real trajectory, no duplicate damage', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9;
    const q = tile(hq.x - 350, hq.y + 300);
    const t = g.createBuilding('turret', q.x, q.y, true); t.spec = 'sniper'; g.applyTurretSpec(t, true); t.angle = 0;
    o['longer range & sight than the Normal turret, slower cycle, small magazine'] = t.range === 380 && t.range > TURRET_SPECS.normal.range && t.vision >= t.range && t.fireRate > 1 && t.magSize === 8;
    const row = [100, 130, 160, 190, 220].map(dx => { const z = g.createZombie('walker', t.x + dx, t.y, false); z.speed = 0; return z; });
    const off = g.createZombie('walker', t.x + 150, t.y + 60, false); off.speed = 0;
    sync(); g.updateFogOfWar();
    const sp = TURRET_SPECS.sniper; let fired = false; const n0 = g.projectiles.length;
    for (let i = 0; i < 80 && !fired; i++) { g.updateSpecTurret(t, 0.05, sp); if (t.cooldown > 0) fired = true; }
    t.cooldown = 1e9;   // only this one round
    const pr = g.projectiles[g.projectiles.length - 1];
    o['the sniper round is a piercing projectile flying to full range'] = fired && pr && pr.pierce === 3 && pr.maxDist === 380;
    const hits = []; const dmgOrig = g.damageEntity.bind(g);
    g.damageEntity = (e, a, f) => { if (e.category === 'zombie') hits.push([e.id, a]); return dmgOrig(e, a, f); };
    for (let i = 0; i < 20; i++) { g.buildSpatialGrid(); g.updateSimulation(0.02); }
    g.damageEntity = dmgOrig;
    const ids = hits.map(h => h[0]);
    o['the round hit the target and the 3 enemies lined up behind it (4 total)'] = JSON.stringify(ids) === JSON.stringify(row.slice(0, 4).map(z => z.id));
    o['no enemy is damaged twice by one round'] = new Set(ids).size === ids.length;
    o['the 5th enemy in line is spared (penetration limit)'] = row[4].hp === 70;
    o['an enemy beside the trajectory is not damaged'] = off.hp === 70;
    o['damage drops with each penetration (130 -> 85 -> 55 -> 36)'] = JSON.stringify(hits.map(h => h[1])) === '[130,85,55,36]';
    o['the round is gone afterwards'] = !g.projectiles.includes(pr);
    // structures stop the round
    clearAll(); g.projectiles.length = 0;
    const p2 = { x: 0, y: 0, vx: 1, vy: 0, faction: 'player', damage: 100, pierce: 3, pierceFalloff: 0.65, hitIds: [] };
    const hive = g.entities.find(e => e.category === 'hive');
    let stop = null; if (hive) { sync(); p2.x = hive.x + 2; p2.y = hive.y; stop = g.stepPiercingRound(p2, hive.x - 40, hive.y); }
    o['a hive / structure stops a piercing round'] = !hive || stop === true;
`);

await run('Section 4: High Energy Laser — narrow beam, burning, limited contact spread', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9;
    const q = tile(hq.x - 350, hq.y + 300);
    const t = g.createBuilding('turret', q.x, q.y, true); t.spec = 'laser'; g.applyTurretSpec(t, true);
    const z = g.createZombie('walker', t.x + 150, t.y, false); z.speed = 0; sync(); g.updateFogOfWar();
    let shot = false; const m0 = t.mag;
    for (let i = 0; i < 60 && !shot; i++) { g.buildSpatialGrid(); g.updateSimulation(0.05); if (g.beams.length) shot = true; }
    const bm = g.beams[0];
    o['the laser fires an instant beam (no projectile) from the emitter toward the target'] = shot && !g.projectiles.some(p => p.shooterId === t.id) && bm && Math.hypot(bm.x1 - z.x, bm.y1 - z.y) < 12 && Math.hypot(bm.x0 - t.x, bm.y0 - t.y) <= TURRET_SPECS.laser.barrel + 1;
    o['each pulse uses one capacitor charge'] = t.mag < m0;
    o['the hit ignites the target'] = z.burnT > 0 && g.burning.includes(z.id);
    o['beams fade quickly (render-only)'] = (() => { step(0.3); return g.beams.every(b => b.life <= b.max); })();
    g.removeEntityQuiet(t); g.removeEntityQuiet(z); g.burning.length = 0; g.beams.length = 0; sync();
    // contact spread in a packed horde: bounded, then burns out
    const pack = []; for (let i = 0; i < 36; i++) { const zz = g.createZombie('walker', hq.x - 900 + (i % 6) * 18, hq.y - 900 + Math.floor(i / 6) * 18, false); zz.speed = 0; pack.push(zz); }
    const far = g.createZombie('walker', hq.x - 900 + 200, hq.y - 900, false); far.speed = 0;
    sync();
    g.igniteEntity(pack[14], BURN.dps, BURN.dur, 0);
    const ever = new Set(), seenGen = new Set(); let maxNow = 0;
    for (let i = 0; i < 300; i++) { pack.forEach(p => p.speed = 0); g.buildSpatialGrid(); g.updateSimulation(0.05); for (const id of g.burning) { ever.add(id); const e = byId(id); if (e) seenGen.add(e.burnGen); } maxNow = Math.max(maxNow, g.burning.length); }
    o['fire spreads by contact to some neighbours'] = ever.size >= 3;
    o['but never ignites the whole horde (max 1 + 2 + 4 = 7 per ignition)'] = ever.size <= 7 && ever.size < pack.length;
    o['no spread beyond generation 2'] = [...seenGen].every(gn => gn <= BURN.maxGen);
    o['a distant enemy (not touching) never catches fire'] = !ever.has(far.id) && !(far.burnT > 0);
    o['all burning expires'] = g.burning.length === 0 && pack.every(p => !(p.burnT > 0));
    o['burning damage is limited (the first victim survives: ~30 HP of 70)'] = pack[14].hp > 0 && pack[14].hp >= 70 - BURN.dps * BURN.dur - 4;
    o['a re-hit refreshes, never stacks'] = (() => { const v = pack[0]; g.igniteEntity(v, 6, 5, 0); g.igniteEntity(v, 6, 5, 0); const n = g.burning.filter(i => i === v.id).length; return n === 1 && v.burnDps === 6; })();
    o['the global burning cap holds'] = (() => { g.burning.length = 0; let n = 0; for (let i = 0; i < 120; i++) { const zz = g.createZombie('walker', hq.x + 900 + (i % 12) * 40, hq.y - 900 + Math.floor(i / 12) * 40, false); if (g.igniteEntity(zz, 6, 5, 0)) n++; } return n === BURN.maxBurning; })();
`);

await run('Section 4.7/4.8: wall-mounted specializations, saves, old saves', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; g.scrap = 20000; g.fuel = 20000;
    const wp = tile(hq.x - 260, hq.y - 220);
    const walls = [0, 1, 2, 3].map(i => g.createBuilding('wall', wp.x + i * 32, wp.y, true)); sync(); g.rebuildWallIndex();
    const tur = walls.map((w, i) => { const t = g.createBuilding('turret', w.x, w.y, true); t.mountedOn = w.id; t.elevated = true; w.mountedTurret = t.id; return t; });
    sync();
    TURRET_SPEC_ORDER.forEach((k, i) => g.specializeTurrets([tur[i]], k));
    o['all four specializations sit on walls, centred on their section'] = tur.every((t, i) => t.spec === TURRET_SPEC_ORDER[i] && t.mountedOn === walls[i].id && t.x === walls[i].x && t.y === walls[i].y);
    o['wall geometry & collision untouched'] = walls.every(w => g.wallTiles.has(Math.floor(w.x / T) + ',' + Math.floor(w.y / T)) || g.wallAtPoint(w.x, w.y) === w);
    o['still immune to ground melee (elevated turret rule)'] = tur.every(t => g.isElevatedTurret(t));
    o['rounds leave the gun at the mount point'] = tur.every(t => { t.angle = 0; const m = g.turretMuzzle(t), mp = g.turretMountPoint(t); return Math.abs(m.x - (mp.x + TURRET_SPECS[t.spec].barrel)) < 0.01 && Math.abs(m.y - (mp.y - mp.lift)) < 0.01; });
    const z = g.createZombie('walker', walls[1].x + 100, walls[1].y - 120, false); z.speed = 0; sync(); g.updateFogOfWar();
    step(2);
    o['a wall-mounted minigun engages over the wall'] = z.hp < 70 || z._removed;
    // walls still take melee & a destroyed wall drops its turret
    const t3 = tur[3]; g.killEntity(walls[3]); step(0.2);
    o['the turret still collapses with its wall'] = !byId(t3.id);
    // save / load
    tur[0].hp = Math.round(tur[0].maxHp * 0.6); tur[1].mag = 123; const bz = g.createZombie('walker', hq.x + 1200, hq.y - 1200, false); g.igniteEntity(bz, 6, 5, 0);
    const snap = tur.slice(0, 3).map(t => ({ id: t.id, spec: t.spec, hp: t.hp, maxHp: t.maxHp, mag: t.mag, dmg: t.damage, range: t.range, on: t.mountedOn, name: t.name }));
    const nT = g.entities.filter(e => e.type === 'turret').length;
    o['save + load succeeds'] = saveLoad();
    o['specializations, health, belts, stats, mounts and names are restored'] = snap.every(s => { const t = byId(s.id); return t && t.spec === s.spec && t.hp === s.hp && t.maxHp === s.maxHp && t.mag === s.mag && t.damage === s.dmg && t.range === s.range && t.mountedOn === s.on && t.name === s.name && t.magSize === TURRET_SPECS[s.spec].mag; });
    o['no turret duplicated or lost by loading'] = g.entities.filter(e => e.type === 'turret').length === nT;
    o['burning status survives a save'] = g.burning.includes(bz.id) && byId(bz.id).burnT > 0;
    o['beams are not saved'] = !('beams' in g.serializeGame().state);
    // an older save: turret records without any specialization field
    const nt = g.createBuilding('turret', hq.x - 100, hq.y + 260, true); g.saveToSlot('slot3', true); const env = JSON.parse(localStorage.getItem(g.saveKey('slot3'))); const raw = JSON.parse(env.data);
    for (const grp of raw.entities) { if (grp.tpl) delete grp.tpl.spec; for (const it of grp.items) delete it.spec; }
    delete raw.state.burning;
    env.data = JSON.stringify(raw); env.len = env.data.length; localStorage.setItem(g.saveKey('slot3'), JSON.stringify(env));
    g.openHome('saves'); const okOld = g.loadFromSlot('slot3'); g.closeHome(); g.paused = true; sync();
    const ot = byId(nt.id);
    o['an older save loads: its turrets are default turrets, still eligible'] = okOld && ot && !ot.spec && ot.magSize === 150 && g.canSpecializeTurret(ot) && Array.isArray(g.burning);
`);

await run('Sections 8-9: building art pass & idle animations', {}, `
    const sizes = { bld_hq: 96, bld_collector: 64, bld_barracks: 64, bld_battalionhq: 96, bld_motorpool: 96, bld_armory: 64, bld_artillery: 64, bld_silo: 64, bld_medictent: 64, bld_housing: 64, bld_airbase: 128, bld_turret: 32 };
    o['every player building keeps its sprite key and canvas size'] = Object.entries(sizes).every(([k, s]) => SpriteBank[k] && SpriteBank[k].width === s && SpriteBank[k].height === s) && SpriteBank.bld_watchtower.width === 32 && SpriteBank.bld_watchtower.height === 48;
    o['footprints & stats unchanged'] = BUILDING_DEFS.hq.size === 3 && BUILDING_DEFS.airbase.size === 4 && BUILDING_DEFS.turret.size === 1 && BUILDING_DEFS.barracks.hp === 760 && BUILDING_DEFS.turret.scrap === 160 && BUILDING_DEFS.medictent.healRate === 14;
    o['each specialization has its own mount sprite (32x32)'] = TURRET_SPEC_ORDER.every(k => SpriteBank['bld_turret_' + k] && SpriteBank['bld_turret_' + k].width === 32);
    o['the mounts look different from each other'] = (() => { const sig = k => SpriteBank['bld_turret_' + k].toDataURL(); const s = new Set(TURRET_SPEC_ORDER.map(sig)); s.add(SpriteBank.bld_turret.toDataURL()); return s.size === 5; })();
    o['tier-3 wall / gate art untouched by the pass'] = !!SpriteBank.wall_mask_t3 && !!SpriteBank.bld_gate_closed_t3;
    const hq = g.getHqEntity(); clearAll();
    const types = ['barracks', 'motorpool', 'armory', 'medictent', 'housing', 'collector', 'artillery', 'silo', 'airbase', 'watchtower', 'battalionhq'];
    const blds = types.map((ty, i) => g.createBuilding(ty, hq.x - 600 + (i % 4) * 150, hq.y - 600 + Math.floor(i / 4) * 150, true));
    const bp = g.createBuilding('barracks', hq.x + 400, hq.y - 600, false); bp.underConstruction = true;
    sync();
    const calls = []; const orig = g.renderBuildingIdle.bind(g);
    g.renderBuildingIdle = (ctx, e, ...a) => { calls.push(e.id); return orig(ctx, e, ...a); };
    const before = JSON.stringify(blds.map(b => b));
    const ctx = g.ctx;
    // draw every building a few times at different clock values: no errors, no state written by the animation
    for (let k = 0; k < 6; k++) { g.elapsedTime += 0.37; for (const b of blds.concat([bp])) g.renderEntity(ctx, b); }
    g.renderBuildingIdle = orig;
    o['idle animations run for finished buildings'] = blds.every(b => calls.includes(b.id));
    o['idle animations write no state on the buildings'] = JSON.stringify(blds.map(b => b)) === before;
    o['blueprints keep their construction visuals (no idle animation drawn)'] = (() => { let drew = false; const c2 = { save() {}, restore() {}, translate() { drew = true; }, rotate() {} }; g.renderBuildingIdle(c2, bp, 64, false, null, 0); return !drew; })();
    o['zoomed far out, idle animations are skipped (cheap distant bases)'] = (() => { const z0 = g.cam.zoom; g.cam.zoom = 0.3; let drew = false; const c2 = { save() { drew = true; }, restore() {} }; g.renderBuildingIdle(c2, blds[0], 64, false, null, 0); g.cam.zoom = z0; return !drew; })();
    o['destroyed buildings stop animating'] = (() => { const b = blds[0]; g.killEntity(b); let drew = false; const c2 = { save() { drew = true }, restore() {} }; g.renderBuildingIdle(c2, b, 64, false, null, 0); return !drew; })();
    o['idle animations depend only on the clock (no timers / particles created)'] = (() => { const n = g.particles.length; for (let k = 0; k < 20; k++) for (const b of blds.slice(1)) g.renderEntity(ctx, b); return g.particles.length === n; })();
    // render cost of a large base with idle animations
    const many = []; for (let i = 0; i < 80; i++) many.push(g.createBuilding(types[i % 8], hq.x - 1200 + (i % 10) * 70, hq.y + 400 + Math.floor(i / 10) * 70, true));
    const t0 = performance.now(); for (let k = 0; k < 20; k++) for (const b of many) g.renderEntity(ctx, b); const ms = (performance.now() - t0) / 20;
    o['80 animated buildings render in a few ms per frame (' + ms.toFixed(2) + ' ms)'] = ms < 12;
`);

await run('Infinite Map Mode: specialized turrets fight, burn and save', { infinite: true }, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; g.scrap = 20000; g.fuel = 20000;
    const q = tile(hq.x - 200, hq.y + 200); const t = g.createBuilding('turret', q.x, q.y, true); sync();
    o['specialization works in infinite mode'] = g.specializeTurrets([t], 'laser') === 1 && t.spec === 'laser';
    const z = g.createZombie('walker', t.x + 120, t.y, false); z.speed = 0; sync(); g.updateFogOfWar();
    step(1.5);
    o['the laser engages and burns there too'] = z._removed || z.hp < 70;
    o['save / load keeps it'] = saveLoad() && byId(t.id) && byId(t.id).spec === 'laser' && g.entities.filter(e => e.type === 'turret').length === 1;
    step(1);
    o['the game keeps running after load'] = g.elapsedTime > 0;
`);

await run('Preserved: no new zombies, formations or energy systems; version label', {}, `
    o['zombie types unchanged'] = Object.keys(ZOMBIE_DEFS).join(',') === 'walker,runner,spitter,brute,bloater,stalker,screamer,abomination' || Object.keys(ZOMBIE_DEFS).length === 8;
    o['formations unchanged (no Column)'] = !document.querySelector('[data-formation="column"]');
    o['no generator / power building'] = !BUILDING_DEFS.generator && !Object.keys(BUILDING_DEFS).some(k => /power|generator|energy/.test(k));
    o['version label is the current one (V14 since the railway update)'] = GAME_VERSION === 'V14';
`);

await browser.close();
console.log(failed ? `\n${failed} V11.7 check(s) FAILED` : '\nAll V11.7 checks passed');
process.exit(failed ? 1 : 0);
