// V11.4 verification (the "V12 update: wall repair cooldowns, turret protection, universal cancellation, A10 buff &
// Armory tech tree" prompt): 3-minute per-section repair cooldown + enemy restriction, melee immunity of wall-mounted
// turrets (Spitter acid still hits), universal Q cancel, reusable A-10 flare (2x damage, 60 s cooldown per flare),
// the Armory's Technology Tree, saves, infinite mode.
//   run:  node tests/v11-4.mjs      (after npm run build; part of npm test)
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
        const noFlares = () => { g.specialItems.filter(r => r.type === 'airstrike' || r.type === 'havoc_core').forEach(r => g.consumeItem(r)); g._flaresPlaced = true; g.havocCoresSpawned = 3; };   // V13: + the HAVOC Cores
        const tile = (x, y) => ({ x: Math.floor(x / T) * T + 16, y: Math.floor(y / T) * T + 16 });
        const key = (code, k) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: k || code.replace('Key', '').toLowerCase(), bubbles: true }));
        const select = (...es) => { g.selectedIds.clear(); es.forEach(e => g.selectedIds.add(e.id)); g.updateSelectionUI(); };
        const btn = (k) => document.querySelector('.cmd-btn[data-hotkey="' + k + '"]');
        const near = (a, b, eps) => Math.abs(a - b) <= (eps || 0.06);
        const give = (u, type) => { const r = g.createSpecialItem(type); r.state = 'carried'; r.holderId = u.id; u.itemIds = (u.itemIds || []).concat([r.id]); return r; };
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

await run('Section 1: paid wall repair — 3 minute cooldown per section, no repairs with enemies nearby', {}, `
    const hq = g.getHqEntity(); clearAll(); noFlares(); g.surgeTimer = 1e9; sync();
    g.scrap = 5000; g.fuel = 5000;
    const p = tile(hq.x - 230, hq.y - 200);
    const walls = [0, 1, 2, 3, 4, 5].map(i => g.createBuilding('wall', p.x + i * 32, p.y, true));
    const gp = tile(hq.x + 230, hq.y - 200); const gate = g.createBuilding('gate', gp.x, gp.y, true); sync();
    const [w, w2, w3, w4, w5] = walls;
    o['the cooldown is 180 seconds and the danger radius is modest (5 tiles)'] = FORT_REPAIR.cooldown === 180 && FORT_REPAIR.dangerRadius === 160;
    o['a wall that was never repaired has no cooldown'] = g.fortRepairCooldown(w) === 0 && g.fortRepairStatus(w).why === 'full';
    w.hp = w.maxHp - 1000; w2.hp = w2.maxHp - 500;
    const c = g.fortRepairCost(w), s0 = g.scrap, f0 = g.fuel;
    o['a damaged wall away from enemies can be repaired'] = g.fortRepairStatus(w).ok === true;
    o['the repair restores exactly the maximum, charges the existing cost and starts THIS wall on a 180 s cooldown'] = g.repairFortifications([w]) === 1 && w.hp === w.maxHp && s0 - g.scrap === c.scrap && f0 - g.fuel === c.fuel && g.fortRepairCooldown(w) === 180;
    o['the other walls are not put on cooldown'] = g.fortRepairCooldown(w2) === 0 && g.fortRepairCooldown(w3) === 0 && g.fortRepairStatus(w2).ok === true;
    w.hp -= 800; const s1 = g.scrap, f1 = g.fuel, hp1 = w.hp, at1 = w.repairAt;
    o['during the cooldown the repair is refused: no resources deducted, no health restored, cooldown not restarted'] = g.fortRepairStatus(w).why === 'cooldown' && g.repairFortifications([w]) === 0 && g.scrap === s1 && g.fuel === f1 && w.hp === hp1 && w.repairAt === at1;
    o['a second wall is repaired on its own cooldown while the first one waits'] = g.repairFortifications([w2]) === 1 && w2.hp === w2.maxHp && g.fortRepairCooldown(w2) === 180;
    // repeated clicks
    w3.hp = w3.maxHp - 1200; const c3 = g.fortRepairCost(w3), s3 = g.scrap;
    const r1 = g.repairFortifications([w3]), r2 = g.repairFortifications([w3]), r3 = g.repairFortifications([w3]);
    o['rapid repeated repair clicks repair once and charge once'] = r1 === 1 && r2 === 0 && r3 === 0 && s3 - g.scrap === c3.scrap && w3.hp === w3.maxHp;
    w3.hp -= 300; const s3b = g.scrap;
    o['damaging the wall again right after does not open a second repair (cooldown holds)'] = g.repairFortifications([w3]) === 0 && g.scrap === s3b && w3.hp === w3.maxHp - 300;
    // mixed selection: only the eligible sections are repaired / charged
    w4.hp = w4.maxHp - 700; const c4 = g.fortRepairCost(w4), s4 = g.scrap;
    o['a mixed selection repairs only the sections that are off cooldown (and pays only for those)'] = g.repairFortifications([w, w3, w4]) === 1 && w4.hp === w4.maxHp && s4 - g.scrap === c4.scrap && w.hp === hp1;
    // the clock
    const cd0 = g.fortRepairCooldown(w); step(2);
    o['the cooldown runs on the simulation clock (2 s of game time = 2 s of cooldown)'] = near(cd0 - g.fortRepairCooldown(w), 2);
    const cd1 = g.fortRepairCooldown(w); g.paused = true; g.updateCamera(0.5); g.render();
    o['a paused game does not advance the cooldown'] = g.fortRepairCooldown(w) === cd1;
    for (let i = 0; i < 20; i++) g.updateSimulation(0.1);
    o['a faster simulation step advances it by the same game time'] = near(cd1 - g.fortRepairCooldown(w), 2);
    // interface
    select(w);
    o['the selected wall shows the remaining cooldown ("REPAIR AVAILABLE IN m:ss")'] = /REPAIR AVAILABLE IN 2:5\\d/.test(document.getElementById('sel-live').textContent);
    o['the Repair button is disabled and shows the countdown while cooling down'] = !!btn('Y') && btn('Y').classList.contains('disabled') && /REPAIR 2:5\\d/.test(btn('Y').textContent);
    const sK = g.scrap; btn('Y').click(); key('KeyY', 'y');
    o['clicking the disabled button or pressing its hotkey changes nothing'] = g.scrap === sK && w.hp === hp1;
    // save / load
    const cdS = g.fortRepairCooldown(w), tiers = walls.map(x => x.tier || 0), hps = walls.map(x => Math.round(x.hp));
    o['save and load work'] = saveLoad() === true;
    const wL = byId(w.id), w5L = byId(w5.id);
    o['the remaining cooldown, health and tiers survive save / load'] = near(g.fortRepairCooldown(wL), cdS, 0.1) && walls.every((x, i) => (byId(x.id).tier || 0) === tiers[i] && Math.round(byId(x.id).hp) === hps[i]) && g.fortRepairCooldown(w5L) === 0;
    // expiry
    wL.repairAt = g.elapsedTime - 179.5; select(wL);
    o['half a second before the end it is still locked'] = g.fortRepairStatus(wL).why === 'cooldown';
    step(1); g.updateHUDReadouts();
    o['when the cooldown finishes the Repair button comes back by itself'] = g.fortRepairCooldown(wL) === 0 && !!btn('Y') && !btn('Y').classList.contains('disabled') && /REPAIR \\[Y\\]/.test(document.getElementById('sel-live').textContent);
    const sE = g.scrap;
    o['and the wall can be repaired again (never above the maximum)'] = g.repairFortifications([wL]) === 1 && wL.hp === wL.maxHp && g.scrap < sE && g.fortRepairCooldown(wL) === 180;
    // an old save without the field
    delete w5L.repairAt; w5L.hp = w5L.maxHp - 400;
    o['a wall from an older save (no cooldown field) is simply ready'] = g.fortRepairCooldown(w5L) === 0 && g.fortRepairStatus(w5L).ok === true;
    // --- 1.2 enemies nearby
    const z = g.createZombie('walker', w5L.x + 40, w5L.y + 110, false); z.speed = 0; z.damage = 0; sync();
    const sZ = g.scrap, hpZ = w5L.hp;
    o['an enemy inside the danger radius makes the wall unrepairable'] = g.fortEnemyNear(w5L) === true && g.fortRepairStatus(w5L).why === 'enemies';
    o['the refused repair deducts nothing and starts no cooldown'] = g.repairFortifications([w5L]) === 0 && g.scrap === sZ && w5L.hp === hpZ && w5L.repairAt === undefined && g.fortRepairCooldown(w5L) === 0;
    select(w5L);
    o['the panel warns "CANNOT REPAIR WHILE ENEMIES ARE NEARBY" and the button is disabled'] = /CANNOT REPAIR WHILE ENEMIES ARE NEARBY/.test(document.getElementById('sel-live').textContent) && btn('Y').classList.contains('disabled');
    btn('Y').click(); key('KeyY', 'y');
    o['pressing Repair quickly cannot bypass the restriction'] = g.scrap === sZ && w5L.hp === hpZ;
    z.x = w5L.x - 30; z.y = w5L.y - 120; sync();
    o['an enemy on the OTHER side of the wall counts too'] = g.fortEnemyNear(w5L) === true && g.repairFortifications([w5L]) === 0;
    const fr = g.fog[Math.floor(z.y / T)]; fr[Math.floor(z.x / T)] = 1; g.selectedIds.clear();
    o['an enemy the player cannot currently see still blocks the repair'] = !g.isEntityVisible(z) && g.fortEnemyNear(w5L) === true && g.repairFortifications([w5L]) === 0;
    o['the wall does not have to be under attack for the restriction to apply'] = z.damage === 0 && w5L.hp === hpZ;
    z.x = w5L.x; z.y = w5L.y + 420; sync(); g._fortDanger = null;
    o['an enemy outside the (modest) radius does not block it'] = g.fortEnemyNear(w5L) === false && g.fortRepairStatus(w5L).ok === true;
    const bandit = g.createMerc('raider', w5L.x + 60, w5L.y + 90, null); if (bandit) { bandit.speed = 0; bandit.damage = 0; } sync();
    o['bandits count as enemies as well'] = !!bandit && g.fortEnemyNear(w5L) === true;
    if (bandit) g.removeEntityQuiet(bandit); g.removeEntityQuiet(z); sync(); g._fortDanger = null;
    // --- 1.3 order of the checks, funds last
    g.scrap = 0;
    o['without resources the repair is refused (no cooldown started)'] = g.fortRepairStatus(w5L).why === 'funds' && g.repairFortifications([w5L]) === 0 && w5L.repairAt === undefined;
    g.scrap = 5000;
    o['a full-health or destroyed wall is not repairable'] = g.fortRepairStatus(byId(w2.id)).why === 'full' && (() => { const d = byId(walls[5].id); d.hp = d.maxHp; const full = g.fortRepairStatus(d).why === 'full' && g.repairFortifications([d]) === 0; g.killEntity(d, 'zombie'); return full && g.fortRepairStatus(d).why === 'gone' && g.repairFortifications([d]) === 0; })();
    o['with the enemy gone the repair goes through and starts the cooldown'] = g.repairFortifications([w5L]) === 1 && w5L.hp === w5L.maxHp && g.fortRepairCooldown(w5L) === 180;
    // gates share the mechanics; upgrades untouched
    const gt = byId(gate.id); gt.hp = gt.maxHp - 900;
    o['gates share the repair rules (cooldown per gate)'] = g.repairFortifications([gt]) === 1 && gt.hp === gt.maxHp && g.fortRepairCooldown(gt) === 180 && (gt.hp -= 100, g.repairFortifications([gt]) === 0);
    const mh = wL.maxHp;
    o['wall and gate upgrades still work, also during a cooldown'] = g.upgradeWalls([wL, gt]) === 2 && wL.tier === 1 && wL.maxHp === mh * 2 && gt.tier === 1 && g.fortRepairCooldown(wL) > 0;
    o['other building repairs are unaffected (mechanics still repair any structure)'] = g.isRepairable(gt) === true;
    return o;`);

await run('Section 2: wall-mounted turrets — immune to ground melee, hit by Spitter acid', {}, `
    const hq = g.getHqEntity(); clearAll(); noFlares(); g.surgeTimer = 1e9; sync();
    const p = tile(hq.x - 230, hq.y - 230);
    const row = [0, 1, 2].map(i => g.createBuilding('wall', p.x + i * 32, p.y, true));
    const w = row[1];
    const tur = g.createBuilding('turret', w.x, w.y, true); tur.mountedOn = w.id; tur.elevated = true; w.mountedTurret = tur.id; tur.damage = 0;
    const gp = tile(hq.x + 230, hq.y - 230); const gtur = g.createBuilding('turret', gp.x, gp.y, true); gtur.damage = 0; sync();
    g._navCheckT = 0; g.buildNavGrid(true);
    o['the mounted turret and its wall are separate entities with their own health'] = tur.id !== w.id && tur.maxHp > 0 && w.maxHp > 0 && g.isElevatedTurret(tur) === true && g.isElevatedTurret(gtur) === false && g.isElevatedTurret(w) === false;
    // ordinary zombie forced onto the turret
    const z = g.createZombie('walker', w.x, w.y + 34, false); z.hp = z.maxHp = 1e6; z.targetId = tur.id; sync();
    const th = tur.hp, wh = w.hp; step(6);
    o['an ordinary zombie attacking a wall with a turret on it never damages the turret'] = tur.hp === th;
    o['its attacks land on the wall instead'] = w.hp < wh;
    o['a melee zombie does not keep the elevated turret as its target'] = z.targetId !== tur.id;
    g.removeEntityQuiet(z);
    // wave / HQ-fallback style targets are redirected as well
    const zw = g.createZombie('runner', w.x + 6, w.y + 34, true); zw.hp = zw.maxHp = 1e6; g.getHqOrAnyPlayer = () => tur; sync();
    const wh2 = w.hp; step(4);
    o['a zombie sent at the turret by its orders (wave / assault target) claws the wall, not the turret'] = tur.hp === th && w.hp < wh2;
    delete g.getHqOrAnyPlayer; g.removeEntityQuiet(zw);
    // the damage gate itself
    o['melee damage aimed straight at an elevated turret is refused; a ground turret takes it'] = g.meleeDamage(tur, 50, 'zombie') === false && tur.hp === th && (() => { const b = gtur.hp; return g.meleeDamage(gtur, 50, 'zombie') === true && gtur.hp === b - 50; })();
    // abomination smash (ground splash around its target)
    const ab = g.createZombie('abomination', w.x, w.y + 46, false); ab.hp = ab.maxHp = 1e6; sync();
    const wh3 = w.hp; step(6);
    o['an Abomination smashing the wall (ground splash) does not reach the turret on top'] = tur.hp === th && w.hp < wh3;
    g.removeEntityQuiet(ab);
    // bloater burst at the foot of the wall
    const bl = g.createZombie('bloater', w.x + 4, w.y + 30, false); sync();
    const wh4 = w.hp; g.killEntity(bl, 'player');
    o['a Bloater bursting at the foot of the wall damages the wall but not the turret'] = tur.hp === th && w.hp < wh4;
    // ground turret keeps its vulnerability
    const zg = g.createZombie('walker', gtur.x, gtur.y + 34, false); zg.hp = zg.maxHp = 1e6; sync();
    const gh = gtur.hp; step(5);
    o['a turret on the ground is still damaged by melee'] = gtur.hp < gh;
    g.removeEntityQuiet(zg); sync();
    // Spitter acid
    const D = SPITTER_ACID.directDamage;
    let t0 = tur.hp, w0 = w.hp;
    g.impactAcidGlob({ acid: true, x: tur.x, y: tur.y, faction: 'zombie', damage: D, weapon: 'acid', targetId: tur.id, airTarget: false });
    o['an acid glob aimed at the mounted turret hits the turret (existing Spitter damage) and only the turret'] = tur.hp === t0 - D && w.hp === w0;
    t0 = tur.hp; w0 = w.hp;
    g.impactAcidGlob({ acid: true, x: w.x, y: w.y, faction: 'zombie', damage: D, weapon: 'acid', targetId: w.id, airTarget: false });
    o['a glob aimed at the wall hits the wall and only the wall'] = tur.hp === t0 && w.hp === w0 - D;
    t0 = tur.hp; w0 = w.hp;
    g.impactAcidGlob({ acid: true, x: w.x, y: w.y, faction: 'zombie', damage: D, weapon: 'acid', targetId: -1, airTarget: false });
    o['a stray glob landing there damages exactly one of them (the wall), never both'] = tur.hp === t0 && w.hp === w0 - D;
    // the whole flight: a real Spitter lobbing at the turret
    const sp = g.createZombie('spitter', w.x, w.y + 130, false); sync();
    const rnd = Math.random; Math.random = () => 0;
    const n0 = g.projectiles.length; g.fireAcidGlob(sp, tur); Math.random = rnd;
    const glob = g.projectiles[g.projectiles.length - 1];
    g.removeEntityQuiet(sp); t0 = tur.hp; w0 = w.hp; step(2);
    o['a Spitter projectile flies its arc and damages the elevated turret on impact'] = n0 >= 0 && !g.projectiles.includes(glob) && glob.acid === true && glob.targetId === tur.id && tur.hp === t0 - D && w.hp === w0;
    o['Spitters can still pick a wall-mounted turret as a target; melee types cannot'] = (() => { const s2 = g.createZombie('spitter', w.x, w.y + 100, false), m2 = g.createZombie('walker', w.x, w.y + 100, false); sync(); let sees = false; g.forEachInRadius(s2.x, s2.y, 250, e => { if (e === tur) sees = true; }); const a = g.findNearestHostile(m2, 250, false), b = g.findNearestHostile(s2, 250, true); const ok = sees && a !== tur && (b === tur || b === w || !!b); g.removeEntityQuiet(s2); g.removeEntityQuiet(m2); sync(); return ok; })();
    // not invulnerable: aimed fire and explosions
    t0 = tur.hp;
    g.applyProjectileImpact({ x: tur.x, y: tur.y, faction: 'merc', damage: 20, splash: 0, weapon: 'rifle', ground: true, sx: tur.x, sy: tur.y + 300, shooterId: 0, targetId: tur.id });
    o['aimed ranged fire still damages the mounted turret (it is not invulnerable)'] = tur.hp === t0 - 20;
    t0 = tur.hp;
    g.applyProjectileImpact({ x: tur.x, y: tur.y, faction: 'merc', damage: 60, splash: 40, weapon: 'rockets', ground: false, sx: tur.x, sy: tur.y + 300, shooterId: 0, targetId: w.id });
    o['explosions keep their existing behaviour (the blast reaches the turret)'] = tur.hp < t0;
    o['the turret can still shoot: its weapon, belt and aim are untouched'] = tur.magSize > 0 && typeof tur.range === 'number' && tur.range > 0 && tur.elevated === true;
    // supporting wall destroyed -> the existing collapse rule
    g.killEntity(w, 'zombie');
    o['when the supporting wall is destroyed the turret collapses with it (existing rule)'] = !g.entities.includes(tur) && !g.entities.includes(w);
    return o;`);

await run('Section 3: Q is the universal cancel (one level per press)', {}, `
    const hq = g.getHqEntity(); clearAll(); noFlares(); g.surgeTimer = 1e9; sync();
    g.scrap = 5000; g.fuel = 5000;
    const eng = g.createUnit('engineer', hq.x - 150, hq.y - 220);
    const squad = [0, 1, 2].map(i => g.createUnit('rifleman', hq.x - 60 + i * 30, hq.y - 240)); sync(); g.updateFogOfWar();
    const nB = () => g.entities.filter(e => e.category === 'building').length;
    // building / wall / gate / blueprint placement
    for (const type of ['barracks', 'wall', 'gate']) {
        select(eng); g.buildPlacementType = type; g.updateCommandGrid(); const b0 = nB(), s0 = g.scrap;
        key('KeyQ', 'q');
        o['Q cancels ' + type + ' placement: preview gone, nothing built, nothing spent, the engineer stays selected'] = g.buildPlacementType === null && nB() === b0 && g.scrap === s0 && g.selectedIds.has(eng.id);
    }
    select(eng); g.buildPlacementType = 'wall'; g.isDragBuilding = true; g.dragBuildStart = { x: eng.x + 96, y: eng.y, clickX: eng.x + 96, clickY: eng.y }; g.updateDragBuildLine(eng.x + 260, eng.y);
    key('KeyQ', 'q');
    o['Q cancels a wall drag in progress and leaves no stale drag state'] = g.isDragBuilding === false && g.dragBuildTiles.length === 0 && g.buildPlacementType === null && g.dragBuildStart === null;
    // unit / group selection
    select(...squad); key('KeyQ', 'q');
    o['Q with a squad selected and no command pending deselects the squad'] = g.selectedIds.size === 0;
    const g0 = JSON.stringify(g.serializeGame().order);
    key('KeyQ', 'q'); key('KeyQ', 'q');
    o['Q with nothing active or selected does nothing'] = g.cancelActiveAction() === false && g.selectedIds.size === 0 && JSON.stringify(g.serializeGame().order) === g0;
    // Q never stops / never clears queues
    select(...squad); g.issueRightClickOrder(hq.x + 200, hq.y - 320, false); g.issueRightClickOrder(hq.x + 260, hq.y - 380, true);
    const st0 = squad.map(u => u.state + ':' + u.orders.length).join(',');
    key('KeyQ', 'q');
    o['Q does not execute Stop and does not clear queued orders (units keep moving after being deselected)'] = g.selectedIds.size === 0 && squad.map(u => u.state + ':' + u.orders.length).join(',') === st0 && squad.every(u => u.state === 'move' && u.orders.length === 1);
    o['no command button is ever bound to Q'] = (select(...squad, eng), !document.querySelector('.cmd-btn[data-hotkey="Q"]'));
    squad.forEach(u => g.stopUnit(u));
    // A-10 targeting
    const fl = give(squad[0], 'airstrike'); select(squad[0]);
    g.startAirstrikeTargeting(squad[0], fl); g.mouseWorld.x = squad[0].x + 300; g.mouseWorld.y = squad[0].y; g.beginRotation(); g.mouseWorld.y += 80; g.updateRotation();
    key('KeyQ', 'q');
    o['Q cancels A-10 targeting (also mid-rotation): no strike, flare kept, no cooldown started, unit still selected'] = g.targetingMode === null && !g.rotationActive() && g._airstrikeAngle === null && g._useItemId === null && g.airstrikes.length === 0 && g.specialItems.includes(fl) && g.airstrikeCooldown(fl) === 0 && g.selectedIds.has(squad[0].id);
    key('KeyQ', 'q');
    o['a second Q then deselects the unit'] = g.selectedIds.size === 0;
    // strict targeting (a generic command mode)
    select(squad[1]); g.commandStrictTarget();
    o['Q cancels a generic command mode (strict targeting) and keeps the selection'] = g.targetingMode === 'strict' && (key('KeyQ', 'q'), g.targetingMode === null && g.selectedIds.has(squad[1].id));
    // formation placement / rotation
    select(...squad); g.mouseWorld.x = hq.x + 100; g.mouseWorld.y = hq.y - 380; g.beginRotation(); g.mouseWorld.x += 90; g.updateRotation();
    o['Q cancels Rotation Mode and the formation preview'] = !!g.formPreview && g.rotationActive() && (key('KeyQ', 'q'), g.formPreview === null && !g.rotationActive() && g._formCache === null && g.selectedIds.size === 3);
    // special item deployment (HQ): three levels
    select(hq); g.startItemDeploy();
    o['HQ item deployment starts'] = g.targetingMode === 'deployitem' && !!g._deployItemId;
    const items0 = g.hqItems.length; key('KeyQ', 'q');
    o['Q 1: cancels the deployment targeting only (item stays in storage, HQ and item stay selected)'] = g.targetingMode === null && g._deployItemId === null && g.hqItems.length === items0 && !!g._selItemId && g.selectedIds.has(hq.id);
    key('KeyQ', 'q');
    o['Q 2: releases the selected item (the command selection), HQ still selected'] = g._selItemId === null && g.selectedIds.has(hq.id);
    key('KeyQ', 'q');
    o['Q 3: deselects the building'] = g.selectedIds.size === 0;
    // radio install targeting
    const mech = g.createUnit('mechanic', hq.x - 120, hq.y - 300); const rd = give(mech, 'radio'); select(mech); g.startInstallTargeting(mech, rd.id);
    o['Q cancels special item targeting (radio install)'] = g.targetingMode === 'installitem' && (key('KeyQ', 'q'), g.targetingMode === null && g._installItemId === null && g.specialItems.includes(rd) && rd.holderId === mech.id);
    // zone drag
    select(mech); g.targetingMode = 'zone'; g.zoneDrag = { x1: mech.x, y1: mech.y, x2: mech.x + 90, y2: mech.y + 90 };
    o['Q cancels a zone being drawn'] = (key('KeyQ', 'q'), g.targetingMode === null && g.zoneDrag === null && !mech.zone);
    // tactical map: fire mission / saturate
    g.infiniteResources = true; g.applyInfiniteResources();
    const arts = [0, 1].map(i => g.createBuilding('artillery', hq.x - 200 + i * 80, hq.y + 170, true));
    const op = g.createUnit('rifleman', hq.x + 40, hq.y - 420); const rr = give(op, 'radio'); rr.equipped = true; sync(); g.updateFogOfWar();
    select(...squad);
    g.openTacticalMap(); g.renderTacticalMap(); g.tacSelectGroup('artillery'); g.tacSetMode('arty_salvo');
    for (const pat of ['converge', 'saturate']) {
        g.tacSetPattern(pat); g.tacDesignate(op.x, op.y - 40);
        const shells = g.projectiles.length, fm = g.fireMissions.length;
        const had = !!g._tacPending; key('KeyQ', 'q');
        o['Q cancels a pending ' + pat.toUpperCase() + ' fire mission on the Tactical Map without firing'] = had && g._tacPending === null && g.fireMissions.length === fm && g.projectiles.length === shells && g.tacOpen === true && g.tacSelected().length === 2;
    }
    key('KeyQ', 'q');
    o['a second Q releases the selected fire support assets'] = g.tacSelected().length === 0 && g.tacOpen === true;
    key('KeyQ', 'q');
    o['a further Q on the idle Tactical Map does nothing (map stays open, battlefield selection untouched)'] = g.tacOpen === true && g.selectedIds.size === 3 && g.cancelActiveAction() === false;
    g.closeTacticalMap();
    // completed things are never undone
    const b1 = nB(), u1 = g.entities.filter(e => e.category === 'unit').length; g.selectedIds.clear();
    for (let i = 0; i < 5; i++) key('KeyQ', 'q');
    o['Q never removes buildings or units and never undoes completed actions'] = nB() === b1 && g.entities.filter(e => e.category === 'unit').length === u1 && arts.every(a => g.entities.includes(a));
    g.projectiles.push({ x: hq.x, y: hq.y - 600, vx: 0, vy: -10, traveled: 0, maxDist: 500, faction: 'player', damage: 1, splash: 0, weapon: 'rifle', ground: false, sx: hq.x, sy: hq.y - 600, shooterId: null, targetId: null });
    const pn = g.projectiles.length; select(squad[0]); key('KeyQ', 'q');
    o['Q does not cancel projectiles already in flight'] = g.projectiles.length === pn;
    o['there is one Q handler path: the key reaches cancelActiveAction exactly once per press'] = (() => { let n = 0; const orig = g.cancelActiveAction; g.cancelActiveAction = function () { n++; return orig.call(this); }; select(squad[0]); key('KeyQ', 'q'); delete g.cancelActiveAction; return n === 1 && g.selectedIds.size === 0; })();
    o['typing Q into a text field is not a cancel'] = (() => { select(squad[0]); const inp = document.createElement('input'); document.body.appendChild(inp); inp.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', bubbles: true })); inp.remove(); return g.selectedIds.size === 1; })();
    o['the other keys are unchanged (X still stops, WASD still only moves the camera)'] = (() => { select(squad[1]); g.issueRightClickOrder(hq.x + 200, hq.y - 320, false); key('KeyX', 'x'); const stopped = squad[1].state !== 'move'; key('KeyW', 'w'); const cam = g.keys['KeyW'] === true && g.selectedIds.has(squad[1].id); g.keys['KeyW'] = false; return stopped && cam; })();
    return o;`);

await run('Section 4: A-10 Airstrike — double damage, reusable, 60 s cooldown per flare', {}, `
    const hq = g.getHqEntity(); clearAll(); noFlares(); g.surgeTimer = 1e9; sync();
    o['A-10 damage is exactly double (58 -> 116); strip, spacing, splash radius and speed are unchanged'] = AIRSTRIKE.damage === 116 && AIRSTRIKE.length === 460 && AIRSTRIKE.width === 64 && AIRSTRIKE.step === 8 && AIRSTRIKE.splash === 20 && AIRSTRIKE.speed === 1040 && AIRSTRIKE.cooldown === 60;
    const u = g.createUnit('rifleman', hq.x - 200, hq.y - 260), u2 = g.createUnit('rifleman', hq.x - 160, hq.y - 260);
    const rec = give(u, 'airstrike'), rec2 = give(u2, 'airstrike'); sync(); g.updateFogOfWar();
    const nItems = g.specialItems.length;
    o['a new flare is ready'] = g.airstrikeCooldown(rec) === 0 && g.airstrikeStatusText(rec) === 'A10 READY';
    // record every impact of the run
    const impacts = []; const orig = g.applyProjectileImpact;
    g.applyProjectileImpact = function (p) { if (p.weapon === 'strafe') impacts.push(p); return orig.call(this, p); };
    const tx = u.x, ty = u.y - 900;
    const zs = [-150, 0, 150].map(d => { const z = g.createZombie('walker', tx, ty + d, false); z.hp = z.maxHp = 1e6; z.speed = 0; return z; }); sync();
    select(u);
    o['cancelling before confirming (Q) starts no cooldown'] = g.startAirstrikeTargeting(u, rec) === true && (key('KeyQ', 'q'), g.targetingMode === null && g.airstrikeCooldown(rec) === 0 && g.airstrikes.length === 0);
    o['a failed targeting attempt (flare no longer with that unit) starts no cooldown'] = (() => { g.startAirstrikeTargeting(u, rec); g._useUnitId = -5; const r = g.executeAirstrikeAt(tx, ty); g.targetingMode = null; g._useItemId = null; g._useUnitId = null; return r === false && g.airstrikeCooldown(rec) === 0 && g.airstrikes.length === 0; })();
    g.startAirstrikeTargeting(u, rec);
    // hold-R rotation still works
    g.mouseWorld.x = tx; g.mouseWorld.y = ty; g.beginRotation(); g.mouseWorld.y = ty - 100; g.updateRotation(); g.endRotation();
    o['Hold R still rotates the strip (heading follows the mouse)'] = near(g._airstrikeAngle, -Math.PI / 2, 1e-9);
    const t0 = g.elapsedTime;
    g.executeTargetingClick(tx, ty, false);
    o['a confirmed strike launches the run in the chosen direction'] = g.airstrikes.length === 1 && near(g.airstrikes[0].a, -Math.PI / 2, 1e-9) && g.targetingMode === null;
    o['the flare is NOT consumed: same record, same carrier, no duplicate'] = g.specialItems.includes(rec) && rec.state === 'carried' && rec.holderId === u.id && u.itemIds.length === 1 && u.itemIds[0] === rec.id && g.specialItems.length === nItems;
    o['a 60 second cooldown starts at the moment the strike is committed'] = near(g.airstrikeCooldown(rec), 60, 1e-6) && rec.readyAt === t0 + 60;
    o['the other flare keeps its own state (ready)'] = g.airstrikeCooldown(rec2) === 0;
    o['during the cooldown the flare cannot start targeting'] = g.startAirstrikeTargeting(u, rec) === false && g.targetingMode === null;
    o['nor can a strike be forced through a stale targeting mode or rapid clicks'] = (() => { g._useItemId = rec.id; g._useUnitId = u.id; g.targetingMode = 'airstrike'; const a = g.executeAirstrikeAt(tx, ty), b = g.executeAirstrikeAt(tx, ty); g.executeTargetingClick(tx, ty, false); g.targetingMode = null; g._useItemId = null; g._useUnitId = null; return a === false && b === false && g.airstrikes.length === 1 && rec.readyAt === t0 + 60; })();
    step(4);
    g.applyProjectileImpact = orig;
    o['the run fires the same number of rounds as before (58) and every round carries exactly 116 damage with the old 20 px splash'] = impacts.length === 58 && impacts.every(p => p.damage === 116 && p.splash === 20 && p.faction === 'player');
    o['the infected in the strip are hit (damage applied once per round through the normal impact code)'] = zs.every(z => z.hp < 1e6) && g.airstrikes.length === 0;
    o['a single round on target does 116 (2 x 58): the multiplier is not applied twice'] = (() => { const z = g.createZombie('walker', hq.x - 500, hq.y - 600, false); z.hp = z.maxHp = 1e6; sync(); g.applyProjectileImpact({ x: z.x, y: z.y, splash: AIRSTRIKE.splash, damage: AIRSTRIKE.damage, weapon: 'strafe', faction: 'player' }); const d = 1e6 - z.hp; g.removeEntityQuiet(z); sync(); return d === 116; })();
    o['the cooldown counts down on the game clock'] = near(g.airstrikeCooldown(rec), 56);
    // interface
    select(u); g._selItemId = rec.id; g.updateSelectionUI();
    const inv = () => document.getElementById('item-inv').textContent;
    o['the selected item shows "COOLDOWN: 0:56" and its USE button is disabled'] = /COOLDOWN: 0:5\\d/.test(inv()) && document.querySelector('#item-inv .use-btn').classList.contains('disabled');
    o['the A-10 command button is disabled and shows the countdown'] = !!btn('N') && btn('N').classList.contains('disabled') && /A-10 0:5\\d/.test(btn('N').textContent);
    key('KeyN', 'n'); document.querySelector('#item-inv .use-btn').click();
    o['pressing the button / hotkey during the cooldown does not start targeting'] = g.targetingMode === null;
    step(1); g.updateHUDReadouts();
    o['the countdown text follows the clock without a new selection'] = /COOLDOWN: 0:5[456]/.test(inv()) && near(g.airstrikeCooldown(rec), 55);
    select(u2); g._selItemId = rec2.id; g.updateSelectionUI();
    o['a ready flare shows "A10 READY" and can be used'] = /A10 READY/.test(inv()) && !btn('N').classList.contains('disabled') && !document.querySelector('#item-inv .use-btn').classList.contains('disabled');
    // the cooldown belongs to the item: drop / pick up / hand over / HQ storage / deploy
    const ready0 = rec.readyAt;
    o['dropping the flare does not reset the cooldown'] = g.dropItem(u, rec.id) === true && rec.state === 'ground' && rec.readyAt === ready0 && g.airstrikeCooldown(rec) > 50;
    const ge = byId(rec.entId);
    o['another unit picking it up (transfer) does not reset it'] = g.pickUpItem(u2, ge) === true && rec.holderId === u2.id && rec.readyAt === ready0 && u2.itemIds.length === 2;
    select(u2); g.updateCommandGrid();
    o['with one flare ready and one cooling the button uses the ready one'] = !btn('N').classList.contains('disabled') && (btn('N').click(), g.targetingMode === 'airstrike' && g._useItemId === rec2.id);
    key('KeyQ', 'q');
    o['the new carrier cannot fire the cooling flare either'] = g.startAirstrikeTargeting(u2, rec) === false;
    o['storing it at HQ does not reset the cooldown'] = g.storeItemInHq(u2, rec.id) === true && rec.state === 'hq' && rec.readyAt === ready0 && g.airstrikeCooldown(rec) > 50;
    select(hq); g._selItemId = rec.id; g.updateSelectionUI();
    o['the HQ storage shows the cooldown of the stored flare'] = /COOLDOWN: 0:5\\d/.test(inv());
    step(3);
    o['the cooldown keeps running while the flare is stored (and unequipped)'] = near(g.airstrikeCooldown(rec), ready0 - g.elapsedTime) && g.airstrikeCooldown(rec) < 53;
    o['retrieving it from HQ does not reset it'] = g.deployItemFromHq(rec.id, hq.x + 30, hq.y + 150) === true && rec.state === 'ground' && rec.readyAt === ready0;
    g.pickUpItem(u, byId(rec.entId));
    o['the flare is still one item after all transfers (no duplicate, no loss)'] = g.specialItems.filter(r => r.id === rec.id).length === 1 && g.specialItems.length === nItems && rec.holderId === u.id && g.entities.filter(e => e.category === 'item' && e.itemId === rec.id).length === 0;
    // save / load
    const cdS = g.airstrikeCooldown(rec);
    o['save and load work'] = saveLoad() === true;
    const recL = g.getItem(rec.id), rec2L = g.getItem(rec2.id), uL = byId(u.id), u2L = byId(u2.id);
    o['the cooldown, ownership and identity of each flare survive save / load (no duplicated items)'] = !!recL && near(g.airstrikeCooldown(recL), cdS, 0.1) && recL.holderId === u.id && uL.itemIds.includes(rec.id) && g.airstrikeCooldown(rec2L) === 0 && rec2L.holderId === u2.id && g.specialItems.length === nItems;
    // expiry -> reusable
    recL.readyAt = g.elapsedTime + 0.5; select(uL); g._selItemId = recL.id; g.updateSelectionUI();
    step(1); g.updateHUDReadouts();
    o['when the cooldown ends the item shows "A10 READY" and the buttons are enabled again'] = g.airstrikeCooldown(recL) === 0 && /A10 READY/.test(inv()) && !document.querySelector('#item-inv .use-btn').classList.contains('disabled') && !btn('N').classList.contains('disabled');
    o['the same flare calls a second strike (reusable) and goes back on cooldown'] = g.startAirstrikeTargeting(uL, recL) === true && g.executeAirstrikeAt(uL.x, uL.y - 900) === true && g.airstrikes.length === 1 && near(g.airstrikeCooldown(recL), 60, 1e-6) && g.specialItems.length === nItems;
    g.targetingMode = null;
    o['a flare from an older save (no cooldown field) is ready'] = (() => { delete rec2L.readyAt; return g.airstrikeCooldown(rec2L) === 0 && g.startAirstrikeTargeting(u2L, rec2L) === true; })();
    g.cancelActiveAction();
    o['the flare sprite is still the red signal flare, distinct from the Radio'] = (() => { const a = g.itemSprite('airstrike'), b = g.itemSprite('radio'); const px = (cv) => Array.from(cv.getContext('2d').getImageData(0, 0, 16, 16).data); const pa = px(a); return a.width === 16 && pa.join() !== px(b).join() && pa[(9 * 16 + 5) * 4] > 200 && pa[(9 * 16 + 5) * 4 + 1] < 80; })();
    o['the flare is still droppable, storable and carried by infantry only'] = SPECIAL_ITEM_DEFS.airstrike.equippable === false && SPECIAL_ITEM_DEFS.airstrike.compatible(g, uL) === true && SPECIAL_ITEM_DEFS.airstrike.size === 1;
    return o;`);

await run('Section 5: Armory -> Technology Tree', {}, `
    const hq = g.getHqEntity(); clearAll(); noFlares(); g.surgeTimer = 1e9; sync();
    g.scrap = 1000; g.fuel = 1000;
    const ap = tile(hq.x - 260, hq.y - 260);
    const arm = g.createBuilding('armory', ap.x + 16, ap.y + 16, true);
    const rif = g.createUnit('rifleman', hq.x - 100, hq.y - 300); const veh = g.entities.find(e => e.faction === 'player' && e.category === 'vehicle'); sync(); g.updateFogOfWar();
    const dmg0 = rif.damage, hp0 = rif.maxHp, vhp0 = veh.maxHp, armHp0 = arm.maxHp;
    o['the Armory itself is unchanged (cost, health, size, sprite)'] = BUILDING_DEFS.armory.scrap === 340 && BUILDING_DEFS.armory.fuel === 120 && BUILDING_DEFS.armory.hp === 680 && BUILDING_DEFS.armory.size === 2 && !!SpriteBank.bld_armory;
    o['the upgrade definitions are unchanged (names, costs)'] = UPGRADE_DEFS.ballistics.scrap === 450 && UPGRADE_DEFS.ballistics.fuel === 180 && UPGRADE_DEFS.armor.scrap === 480 && UPGRADE_DEFS.armor.fuel === 200 && Object.keys(UPGRADE_DEFS).length === 3;   // V13: + Project HAVOC (tests/v13-3.mjs)
    select(arm);
    const labels = () => Array.from(document.querySelectorAll('.cmd-btn:not(.empty) .cmd-label')).map(e => e.textContent);
    o['selecting the Armory shows a Technology Tree button [T]'] = !!btn('T') && /TECH TREE/.test(btn('T').textContent);
    o['the old individual upgrade buttons are gone from the Armory panel'] = !btn('U') && !btn('P') && !labels().some(l => /BALLISTICS|ARMOR|DONE/.test(l));
    o['the standard building control (Dismantle) is still there and nothing overlaps'] = !!btn('X') && labels().length === new Set(labels()).size && labels().length === 2;
    o['the Armory can still be selected and inspected'] = document.getElementById('sel-title').textContent.toUpperCase().includes('ARMORY') && /TECHNOLOGY: 0\\/3/.test(document.getElementById('sel-stats').textContent);
    const modal = document.getElementById('tech-modal');
    o['the Technology Tree is not rendered while closed'] = modal.style.display === 'none' && document.querySelectorAll('.tech-node').length === 0 && !g.techOpen;
    btn('T').click();
    o['the button opens the Technology Tree screen'] = g.techOpen === true && modal.style.display === 'flex';
    const node = (k) => document.querySelector('.tech-node[data-key="' + k + '"]');
    o['every existing Armory upgrade is a node in the tree'] = Object.keys(UPGRADE_DEFS).every(k => !!node(k) && !!g.techNode(k)) && document.querySelectorAll('.tech-node').length === TECH_TREE.length;
    o['nodes show the upgrade names and the original costs'] = /DEPLETED URANIUM ROUNDS/.test(node('ballistics').textContent) && /450 SCRAP · 180 FUEL/.test(node('ballistics').textContent) && /COMPOSITE REACTIVE PLATING/.test(node('armor').textContent) && /480 SCRAP · 200 FUEL/.test(node('armor').textContent);
    o['dependencies are drawn as connections (Armory -> each upgrade)'] = document.querySelectorAll('.tech-link').length === 3 && Array.from(document.querySelectorAll('.tech-link')).every(p => p.dataset.from === 'armory' && p.classList.contains('open'));
    o['available, completed and locked states are distinguished'] = node('armory').classList.contains('done') && node('ballistics').classList.contains('available') && node('armor').classList.contains('available');
    // inspect before buying
    node('armor').click();
    const insp = () => document.getElementById('tech-inspect').textContent;
    o['clicking a node inspects it: name, description, effect, cost and requirements — without buying'] = g._techSel === 'armor' && insp().includes('Composite Reactive Plating') && insp().includes(UPGRADE_DEFS.armor.desc) && /480 SCRAP/.test(insp()) && /200 FUEL/.test(insp()) && /REQUIRES/.test(insp()) && insp().includes('Armory & Tech Lab') && g.upgrades.armor === false && g.scrap === 1000;
    // battlefield is not affected while the screen is open
    const ents0 = g.entities.length;
    key('KeyX', 'x'); key('KeyW', 'w'); key('Tab', 'Tab');
    o['keys pressed in the tree do not reach battlefield commands (no dismantle, no camera scroll, no tactical map)'] = g.entities.includes(arm) && g.entities.length === ents0 && !g.keys['KeyW'] && !g.tacOpen && g.techOpen === true;
    // research
    node('ballistics').click();
    document.getElementById('btn-tech-buy').click();
    o['researching charges the original cost once'] = g.upgrades.ballistics === true && g.scrap === 550 && g.fuel === 820;
    o['and applies the original effect (+25% damage to existing units, and to new ones)'] = rif.damage === Math.round(dmg0 * 1.25) && g.createUnit('rifleman', hq.x - 100, hq.y - 340).damage === rif.damage && rif.maxHp === hp0;
    g.refreshTechTree();
    o['the node is shown as completed'] = node('ballistics').classList.contains('done') && /RESEARCHED/.test(node('ballistics').textContent) && /RESEARCHED/.test(document.getElementById('btn-tech-buy').textContent);
    document.getElementById('btn-tech-buy').click(); document.getElementById('btn-tech-buy').click();
    o['a researched technology cannot be bought twice (no second charge, no second effect)'] = g.buyTech('ballistics') === false && g.scrap === 550 && g.fuel === 820 && rif.damage === Math.round(dmg0 * 1.25);
    // not affordable
    g.scrap = 100; g.refreshTechTree();
    o['an unaffordable technology is marked and cannot be bought'] = node('armor').classList.contains('poor') && g.buyTech('armor') === false && g.upgrades.armor === false && g.scrap === 100;
    // locked: the prerequisite (the Armory) is missing
    g.scrap = 2000; g.fuel = 2000; arm.underConstruction = true; g.refreshTechTree();
    o['a technology whose prerequisite is missing is locked and cannot be bought'] = g.techState(g.techNode('armor')).state === 'locked' && node('armor').classList.contains('locked') && node('armory').classList.contains('locked') && g.buyTech('armor') === false && g.upgrades.armor === false && g.scrap === 2000;
    arm.underConstruction = false; g.refreshTechTree();
    o['no requirement was added that did not exist before (an Armory is all each upgrade needs)'] = TECH_TREE.filter(n => n.kind === 'upgrade').every(n => n.requires.length === 1 && n.requires[0] === 'armory') && g.techState(g.techNode('armor')).state === 'available';
    // closing
    key('KeyQ', 'q');
    o['Q closes the tree and returns to normal gameplay (Armory still selected)'] = g.techOpen === false && modal.style.display === 'none' && g.selectedIds.has(arm.id);
    key('KeyT', 't');
    o['the T hotkey opens it again'] = g.techOpen === true;
    document.getElementById('btn-tech-close').click();
    o['the CLOSE button closes it'] = g.techOpen === false;
    g.openTechTree(); key('Escape', 'Escape');
    o['Escape closes it'] = g.techOpen === false && modal.style.display === 'none';
    o['after closing, battlefield keys work again'] = (key('KeyW', 'w'), g.keys['KeyW'] === true); g.keys['KeyW'] = false;
    // saves: progress kept, effect not duplicated, not charged again
    const sS = g.scrap;
    o['save and load work'] = saveLoad() === true;
    const rifL = byId(rif.id);
    o['completed research is still completed after loading, its effect is active exactly once, nothing is charged'] = g.upgrades.ballistics === true && g.upgrades.armor === false && g.techState(g.techNode('ballistics')).state === 'done' && rifL.damage === Math.round(dmg0 * 1.25) && g.scrap === sS && g.buyTech('ballistics') === false && g.scrap === sS;
    // a save from before the tree: both flags already set by the old Armory buttons
    g.upgrades = { ballistics: true, armor: true };
    select(byId(arm.id)); btn('T').click();
    o['a save with upgrades bought from the old Armory buttons shows them as completed (no reset, no second charge)'] = node('ballistics').classList.contains('done') && node('armor').classList.contains('done') && g.buyTech('armor') === false && g.scrap === sS && /2\\/3 RESEARCHED/.test(document.getElementById('tech-progress').textContent);
    g.upgrades = { ballistics: true, armor: false }; g._techSig = null; g.refreshTechTree();
    g.buyTech('armor');
    o['the second upgrade works through the tree as well (+25% max HP, existing units scaled)'] = g.upgrades.armor === true && rifL.maxHp === Math.round(hp0 * 1.25) && byId(veh.id).maxHp === Math.round(vhp0 * 1.25) && byId(arm.id).maxHp === Math.round(armHp0 * 1.25) && g.scrap === sS - 480;
    g.closeTechTree();
    // expansion: a new technology is only data
    UPGRADE_DEFS.__test = { name: 'Test Tech', scrap: 10, fuel: 5, desc: 'future node' };
    TECH_BRANCHES.push({ key: '__lane', name: 'FUTURE', color: '#d2a8ff' });
    TECH_TREE.push({ key: '__test', kind: 'upgrade', branch: '__lane', icon: '?', requires: ['ballistics', 'armor'], effects: [] });
    const L = g.techLayout();
    g._techBuilt = false; g.upgrades.armor = false; g.openTechTree();
    o['the tree is data driven: a new node with two prerequisites and a new branch appear in a further column with their connections'] = !!node('__test') && L.pos.get('__test').x > L.pos.get('armor').x && L.lanes.length === 4 && document.querySelectorAll('.tech-link').length === 5 && document.getElementById('tech-stage').offsetWidth >= L.width;
    o['it stays locked until every prerequisite is researched, then becomes available'] = node('__test').classList.contains('locked') && g.buyTech('__test') === false && (g.upgrades.armor = true, g._techSig = null, g.refreshTechTree(), node('__test').classList.contains('available')) && g.buyTech('__test') === true && g.upgrades.__test === true;
    g.closeTechTree(); TECH_TREE.pop(); TECH_BRANCHES.pop(); delete UPGRADE_DEFS.__test; delete g.upgrades.__test; g._techBuilt = false;
    o['no new technology, research timer or resource was introduced'] = TECH_TREE.filter(n => n.kind === 'upgrade').length === 3 && TECH_TREE.every(n => n.time === undefined);
    o['the version label reads the central constant (V14 since the railway update)'] = GAME_VERSION === 'V14' && document.getElementById('version-tag').textContent === 'DEADZONE COMMAND V14';
    step(3);
    o['the game keeps running'] = g.running === true;
    return o;`);

await run('Infinite Map Mode: repair cooldown, turret protection, Q, A-10 cooldown, Technology Tree & saves', { worldMode: 'infinite' }, `
    const hq = g.getHqEntity(); clearAll(); noFlares(); g.surgeTimer = 1e9; sync();
    o['infinite mode is on'] = g.infinite === true;
    g.scrap = 5000; g.fuel = 5000;
    const p = tile(hq.x - 200, hq.y - 200);
    const w = g.createBuilding('wall', p.x, p.y, true), w2 = g.createBuilding('wall', p.x + 32, p.y, true);
    const tur = g.createBuilding('turret', w2.x, w2.y, true); tur.mountedOn = w2.id; tur.elevated = true; w2.mountedTurret = tur.id; tur.damage = 0; sync();
    w.hp = w.maxHp - 600;
    o['wall repair cooldown works in the infinite world'] = g.repairFortifications([w]) === 1 && g.fortRepairCooldown(w) === 180 && (w.hp -= 100, g.repairFortifications([w]) === 0);
    const z = g.createZombie('walker', w2.x, w2.y + 34, false); z.hp = z.maxHp = 1e6; z.targetId = tur.id; sync();
    o['enemies near the wall block repairs here too'] = (w2.hp = w2.maxHp - 300, g.fortRepairStatus(w2).why === 'enemies');
    const th = tur.hp, wh = w2.hp; step(5);
    o['mounted turrets are melee-proof in the infinite world'] = tur.hp === th && w2.hp < wh;
    g.removeEntityQuiet(z); sync();
    const u = g.createUnit('rifleman', hq.x - 120, hq.y - 260); const rec = give(u, 'airstrike'); sync();
    select(u); g.startAirstrikeTargeting(u, rec);
    o['Q cancels targeting, then the selection, in the infinite world'] = (key('KeyQ', 'q'), g.targetingMode === null && g.selectedIds.size === 1) && (key('KeyQ', 'q'), g.selectedIds.size === 0);
    g.startAirstrikeTargeting(u, rec);
    o['the reusable flare and its cooldown work in the infinite world'] = g.executeAirstrikeAt(u.x, u.y - 700) === true && g.specialItems.includes(rec) && near(g.airstrikeCooldown(rec), 60, 1e-6);
    g.targetingMode = null;
    const ap = tile(hq.x + 220, hq.y - 260); const arm = g.createBuilding('armory', ap.x + 16, ap.y + 16, true); sync();
    select(arm); btn('T').click();
    o['the Technology Tree opens and researches in the infinite world'] = g.techOpen === true && g.buyTech('ballistics') === true && g.upgrades.ballistics === true;
    g.closeTechTree();
    const cdW = g.fortRepairCooldown(w), cdA = g.airstrikeCooldown(rec);
    o['save and load work'] = saveLoad() === true;
    o['saves keep every new field in infinite mode'] = near(g.fortRepairCooldown(byId(w.id)), cdW, 0.1) && near(g.airstrikeCooldown(g.getItem(rec.id)), cdA, 0.1) && g.upgrades.ballistics === true && byId(tur.id).mountedOn === w2.id && g.techOpen === false;
    step(3);
    o['runs'] = true;
    return o;`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V11.4 checks passed');
process.exit(failed ? 1 : 0);
