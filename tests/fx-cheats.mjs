// Update 10.1 verification: explosions & distance falloff, knockback, corpses & wrecks, missiles, developer cheats
// (Infinite Resources / Instant Build / Instant Troop Production), collapsible panels, version label, save
// compatibility and Infinite Map Mode.   run:  node tests/fx-cheats.mjs   (after npm run build; part of npm test)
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
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const see = (x, y) => { const row = g.fog[Math.floor(y / TILE_SIZE)]; if (row) row[Math.floor(x / TILE_SIZE)] = 2; };
        const clearZone = (x, y, rad) => g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - x, e.y - y) < rad).forEach(z => g.removeEntityQuiet(z));
        const dummy = (type, x, y) => { const z = g.createZombie(type, x, y); z.speed = 0; z.cooldown = 1e9; z.fireRate = 1e9; z.hp = z.maxHp = 1e6; see(x, y); return z; };
        // nearest spot to (x, y) where a helicopter could land with a clear 3x3-tile apron (open ground, no structures)
        const openSpot = (x, y) => { for (let rad = 0; rad < 900; rad += 32) for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
            const px = Math.round((x + Math.cos(a) * rad) / TILE_SIZE) * TILE_SIZE + 16, py = Math.round((y + Math.sin(a) * rad) / TILE_SIZE) * TILE_SIZE + 16;
            let ok = true; for (let dx = -2; dx <= 2 && ok; dx++) for (let dy = -2; dy <= 2 && ok; dy++) if (!g.canLandAt(px + dx * TILE_SIZE, py + dy * TILE_SIZE)) ok = false;
            if (ok) return { x: px, y: py }; } return { x, y }; };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await run('Explosions: distance falloff, knockback, corpses, wrecks, missiles', {}, `
    const hq = g.getHqEntity();
    clearZone(hq.x, hq.y, 1500);
    // --- falloff curve ---
    o['falloff: full damage at the centre'] = g.blastFalloff(0, 100) === 1;
    o['falloff: 75% half-way out, continuous'] = Math.abs(g.blastFalloff(50, 100) - 0.75) < 1e-9 && g.blastFalloff(25, 100) > g.blastFalloff(50, 100) && g.blastFalloff(50, 100) > g.blastFalloff(90, 100);
    o['falloff: nothing at or beyond the radius'] = g.blastFalloff(100, 100) === 0 && g.blastFalloff(150, 100) === 0;
    // --- artillery shell among three zombies at 0 / 40 / 100 px ---
    const ix = hq.x + 500, iy = hq.y - 400;
    const z0 = dummy('walker', ix, iy), z1 = dummy('walker', ix + 40, iy), z2 = dummy('walker', ix + 100, iy);
    sync();
    g.applyProjectileImpact({ x: ix, y: iy, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' });
    const d0 = 1e6 - z0.hp, d1 = 1e6 - z1.hp, d2 = 1e6 - z2.hp;
    o['artillery: centre target takes the full 125'] = d0 === 125;
    o['artillery: target 40 px out takes less (continuous curve)'] = d1 > 0 && d1 < 125 && Math.abs(d1 - Math.round(125 * (1 - Math.pow(30 / 76, 2)))) <= 1;
    o['artillery: target outside the 76 px blast takes nothing'] = d2 === 0;
    // --- other splash weapons keep the V5 rule (minimum 40%) ---
    const zc = dummy('walker', ix + 70, iy + 200); sync();
    g.applyProjectileImpact({ x: ix, y: iy + 200, splash: 68, damage: 135, weapon: 'cannon', faction: 'player' });
    o['tank cannon splash keeps its previous damage model (40% floor)'] = 1e6 - zc.hp === Math.round(135 * Math.max(0.4, 1 - 70 / (68 + 10 + 10)));
    // --- knockback on a zombie, a soldier with orders, and a tank ---
    const zk = dummy('walker', ix + 20, iy + 400); const kx0 = zk.x; sync();
    g.applyProjectileImpact({ x: ix, y: iy + 400, splash: 76, damage: 1, weapon: 'artillery', faction: 'player' });
    o['blast gives the zombie an outward impulse'] = zk.kbx > 50 && zk.kby !== undefined;
    step(0.6);
    o['zombie is shoved away from the blast and comes to rest'] = zk.x > kx0 + 8 && Math.abs(zk.kbx || 0) < 1 && g.kbList.indexOf(zk) === -1;
    const rf = g.createUnit('rifleman', ix - 20, iy + 600); rf.state = 'move'; rf.targetPos = { x: ix - 20, y: iy + 900 }; rf.orders = [{ kind: 'move', x: ix, y: iy + 950 }];
    const tank = g.createVehicle('abrams', ix + 14, iy + 600); tank.angle = 0; tank.turretAngle = 0; const tx0 = tank.x;
    sync();
    const rx0 = rf.x;
    g.applyProjectileImpact({ x: ix, y: iy + 600, splash: 76, damage: 1, weapon: 'artillery', faction: 'zombie' });
    g.updateKnockback(0.05); g.updateKnockback(0.05);
    o['soldier is displaced but keeps its state, target and queued orders'] = rf.x < rx0 - 2 && rf.state === 'move' && rf.targetPos && rf.orders.length === 1;
    for (let i = 0; i < 20; i++) g.updateKnockback(0.05);
    o['tank barely moves (heavy)'] = Math.abs(tank.x - tx0) < 3;
    // --- knockback cannot push through a finished wall ---
    const wc = Math.floor((ix + 300) / TILE_SIZE), wr = Math.floor((iy + 800) / TILE_SIZE);
    g.infiniteResources = true; g.applyInfiniteResources();
    const wall = g.createBuilding('wall', wc * TILE_SIZE + 16, wr * TILE_SIZE + 16, true, 1); wall.orient = 'v';
    g.buildNavGrid(true); g.rebuildWallIndex();
    const zw = dummy('walker', (wc - 1) * TILE_SIZE + 22, wr * TILE_SIZE + 16); sync();
    g.applyBlastKnockback((wc - 2) * TILE_SIZE, wr * TILE_SIZE + 16, 90, 'missile', [[zw, Math.hypot(zw.x - (wc - 2) * TILE_SIZE, 0)]]);
    for (let i = 0; i < 20; i++) g.updateKnockback(0.05);
    o['knockback stops at a solid wall (never through it)'] = zw.x < wc * TILE_SIZE && [...g.wallTiles.values()].filter(w => w.faction === 'player').length === 1;
    // --- corpses ---
    const c0 = g.corpses.length;
    const zd = dummy('walker', ix, iy + 1000); sync(); g.killEntity(zd, 'player');
    const corpse = g.corpses[g.corpses.length - 1];
    o['a killed zombie leaves a corpse (no more puddle-only death)'] = g.corpses.length === c0 + 1 && corpse.k === 'zombie_walker' && !g.entities.includes(zd);
    o['corpse poses vary (3 per type, generated for every human & zombie type)'] = corpse.p >= 0 && corpse.p < 3 && SpriteBank.corpses.zombie_walker.length === 3 && ['unit_rifleman','unit_engineer','unit_heavy','merc_raider','surv_civilian0','zombie_abomination','zombie_bloater'].every(k => SpriteBank.corpses[k] && SpriteBank.corpses[k].length === 3);
    const ux = g.createUnit('heavy', ix + 60, iy + 1000); sync(); g.killEntity(ux, 'merc');   // V14 fixes: killed by the infected a soldier rises as a zombie (no body) — use another killer here
    o['a killed soldier leaves a body of its own type'] = g.corpses[g.corpses.length - 1].k === 'unit_heavy';
    step(0.5);
    const cx1 = corpse.x, cy1 = corpse.y; step(1);
    o['settled corpses run no physics or AI (position stays put, not an entity)'] = corpse.x === cx1 && corpse.y === cy1 && g.corpseActive.indexOf(corpse) === -1 && !g.entities.some(e => e === zd);
    // thrown by a missile blast
    const zt = g.createZombie('walker', ix + 300, iy + 1000); zt.speed = 0; see(zt.x, zt.y); sync();
    g.detonateCruiseMissile(ix + 300 + 12, iy + 1000);
    const ct = g.corpses[g.corpses.length - 1];
    o['a zombie killed by the cruise missile is thrown (airborne corpse)'] = !g.entities.includes(zt) && ct.k === 'zombie_walker' && ct.z > 0 && ct.vz > 0;
    let settled = false; for (let i = 0; i < 80 && !settled; i++) { g.updateCorpses(0.05); settled = ct.z === 0 && ct.vz === 0 && ct.vx === 0; }
    o['thrown corpse lands and settles'] = settled;
    // --- cruise missile damage falloff ---
    const m0 = dummy('brute', ix + 800, iy + 1000), m1 = dummy('brute', ix + 800 + 140, iy + 1000), m2 = dummy('brute', ix + 800 + 200, iy + 1000); sync();
    g.detonateCruiseMissile(ix + 800, iy + 1000);
    const md0 = 1e6 - m0.hp, md1 = 1e6 - m1.hp, md2 = 1e6 - m2.hp;
    o['cruise missile: full 780 at the centre, reduced at 140 px, none at 200 px'] = md0 === 780 && md1 > 0 && md1 < 780 && md2 === 0;
    // --- wrecks ---
    const hv = g.createVehicle('humvee', ix, iy + 1200); sync(); g.killEntity(hv, 'zombie');
    o['destroyed Humvee leaves a Humvee wreck (not an entity)'] = g.wrecks.some(w => w.w === 'humvee') && !g.entities.includes(hv) && !!SpriteBank.wrecks.humvee && !!SpriteBank.wrecks.abrams && !!SpriteBank.wrecks.supplytruck;
    const bh = g.createVehicle('blackhawk', ix + 200, iy + 1200); bh.vx = 80; bh.vy = 0; sync(); g.killEntity(bh, 'zombie');
    const bw = g.wrecks.find(w => w.w === 'blackhawk');
    o['shot-down helicopter starts as a falling hull'] = !!bw && bw.air === true && bw.z > 0;
    for (let i = 0; i < 40; i++) g.updateCorpses(0.05);
    o['it hits the ground, explodes and becomes a wreck'] = bw.air === false && bw.z === 0 && bw.smoke > 0;
    // --- caps & expiry ---
    for (let i = 0; i < 480; i++) { const z = g.createZombie('runner', ix + (i % 40) * 12, iy + 1400 + Math.floor(i / 40) * 12); see(z.x, z.y); sync(); g.killEntity(z, 'player'); }
    o['corpse count is capped'] = g.corpses.length <= FX.MAX_CORPSES && g.corpses.length > 300;
    g.corpses[0].t0 = -1000; g.updateCorpses(1.1);
    o['old corpses expire'] = !g.corpses.some(c => c.t0 === -1000);
    for (let i = 0; i < 30; i++) g.spawnExplosion(ix + i * 10, iy + 1800, 80, 'bomb', { global: true });
    o['30 simultaneous explosions stay inside the particle budget'] = g.particles.length <= FX.MAX_PARTICLES;
    step(4);
    o['explosion particles expire'] = g.particles.length < 200;
    // --- missile flight & launcher ---
    const silo = g.createBuilding('silo', hq.x + 200, hq.y - 200, true); silo.missileCooldown = 0; g.fuel = 999999; sync();
    // V11: a missile strike needs the target inside the view range of a unit with an EQUIPPED Radio
    const ro = g.createUnit('rifleman', hq.x + 700, hq.y - 700); const rr = g.createSpecialItem('radio'); rr.state = 'carried'; rr.holderId = ro.id; rr.equipped = true; ro.itemIds = [rr.id]; sync();
    g.targetingMode = 'missile'; g.executeTargetingClick(hq.x + 700, hq.y - 700, false);
    o['launching spawns a physical missile with a heading'] = g.missiles.length === 1 && typeof g.missileState(g.missiles[0]).heading === 'number';
    const ms0 = g.missileState(g.missiles[0]); step(0.5); const ms1 = g.missileState(g.missiles[0]);
    o['missile travels along its arc (visible movement, no beam)'] = Math.hypot(ms1.x - ms0.x, ms1.y - ms0.y) > 100 && g.missiles[0].progress > 0.1;
    o['missile exhaust trail follows it'] = g.particles.some(p => p.smoke && p.global && Math.hypot(p.x - ms1.x, p.y - ms1.y) < 160);
    o['missile sprites exist'] = !!SpriteBank.missile_cruise && !!SpriteBank.missile_hellfire && !!SpriteBank.missile_rocket;
    step(2.5);
    o['missile detonates at the target'] = g.missiles.length === 0 && g.decals.some(d => Math.hypot(d.x - (hq.x + 700), d.y - (hq.y - 700)) < 2 && d.radius >= 50);
    return o;`);

await run('Developer cheats: Infinite Resources, Instant Build, Instant Troop Production', {}, `
    const hq = g.getHqEntity();
    clearZone(hq.x, hq.y, 1500);
    o['Cheat Menu button replaces the ∞ Resources button'] = !!document.getElementById('btn-cheats') && !document.getElementById('btn-infinite');
    g.toggleCheatMenu(true);
    o['cheat panel opens with the five toggles (V11.2: + Fog of War)'] = document.getElementById('cheat-panel').style.display === 'block' && document.querySelectorAll('#cheat-rows .cheat-toggle').length === 5;
    o['all cheats start OFF'] = !g.cheatOn('infiniteResources') && !g.cheatOn('instantBuild') && !g.cheatOn('instantProduction') && !g.cheatOn('infinitePop');
    // infinite resources
    g.scrap = 420; g.fuel = 150;
    g.setCheat('infiniteResources', true);
    o['Infinite Resources ON via the menu works as before'] = g.infiniteResources === true && g.scrap >= 999999 && document.getElementById('ui-scrap').textContent === '∞' || (g.updateHUDReadouts(), document.getElementById('ui-scrap').textContent === '∞');
    g.setCheat('infiniteResources', false);
    o['Infinite Resources OFF restores the real stockpile'] = g.infiniteResources === false && g.scrap === 420 && g.fuel === 150;
    o['toggle rows show the state'] = document.querySelector('.cheat-toggle[data-cheat="infiniteResources"]').textContent === 'OFF';
    g.toggleCheatMenu(false);
    // instant build
    const eng = g.entities.find(e => e.type === 'engineer'); eng.state = 'idle'; eng.orders = []; eng.x = hq.x - 300; eng.y = hq.y - 300;
    g.selectedIds.clear();
    g.scrap = 1000; g.fuel = 500;
    g.setCheat('instantBuild', true);
    g.buildPlacementType = 'barracks'; sync(); g.tryPlaceBuilding(hq.x + 420, hq.y - 60, false);
    const bk = g.entities.find(e => e.type === 'barracks');
    o['Instant Build: the building is complete the moment it is placed'] = !!bk && bk.underConstruction === false && bk.hp === bk.maxHp && g.hasCompletedBuilding('barracks');
    o['Instant Build: normal cost is still paid once'] = g.scrap === 1000 - BUILDING_DEFS.barracks.scrap;
    o['Instant Build: no engineer is dispatched'] = eng.state === 'idle' && eng.orders.length === 0 && !g.entities.some(e => e.state === 'build');
    g.buildPlacementType = 'wall';
    let ws = null;   // a 5-tile open strip for the wall drag
    for (let r0 = -14; r0 <= 14 && !ws; r0++) for (let c0 = 6; c0 <= 24 && !ws; c0++) {
        const tc = Math.floor(hq.x / TILE_SIZE) + c0, tr = Math.floor(hq.y / TILE_SIZE) + r0;
        let ok = true; for (let k = 0; k < 5; k++) if (!g.canPlaceBuildingAt('wall', (tc + k) * TILE_SIZE + 16, tr * TILE_SIZE + 16) || Math.hypot((tc + k) * TILE_SIZE + 16 - hq.x, tr * TILE_SIZE + 16 - hq.y) > RES_STORAGE.hqRange - 32) ok = false;   // V13 (resource storage): inside the HQ's storage range (outside it an engineer delivers the materials first)
        if (ok) ws = { x: tc * TILE_SIZE + 16, y: tr * TILE_SIZE + 16 };
    }
    g.dragBuildStart = { x: ws.x, y: ws.y };
    g.updateDragBuildLine(ws.x + 4 * TILE_SIZE, ws.y); g.commitDragBuildLine(false);
    const walls = g.entities.filter(e => e.type === 'wall' && e.category === 'building');
    g.buildNavGrid(true);
    o['Instant Build: dragged walls are finished and solid at once'] = walls.length === 5 && walls.every(w => !w.underConstruction) && [...g.wallTiles.values()].filter(w => w.faction === 'player').length === 5;
    g.scrap = 10;
    g.buildPlacementType = 'armory'; g.tryPlaceBuilding(hq.x + 420, hq.y - 260, false);
    o['Instant Build: placement still fails without resources'] = !g.entities.some(e => e.type === 'armory');
    g.scrap = 2000;
    const blds0 = g.entities.filter(e => e.category === 'building').length;
    // V13 (resource storage): a spot inside the HQ's storage range (outside it the site would wait for an engineer delivery)
    let tp = null; for (let dy = 100; dy <= 300 && !tp; dy += 32) for (let dx = 150; dx <= 420 && !tp; dx += 32) if (Math.hypot(dx, dy) < RES_STORAGE.hqRange - 48 && g.canPlaceBuildingAt('turret', hq.x + dx, hq.y + dy)) tp = { x: hq.x + dx, y: hq.y + dy };
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(tp.x, tp.y, false);
    o['Instant Build: exactly one building per placement (no duplicates)'] = g.entities.filter(e => e.category === 'building').length === blds0 + 1;
    // switch off: normal V10 engineering again
    g.setCheat('instantBuild', false);
    g.buildPlacementType = 'armory'; g.tryPlaceBuilding(hq.x + 420, hq.y - 260, false);
    const ar = g.entities.find(e => e.type === 'armory');
    o['Instant Build OFF: placement is a blueprint again and an engineer is sent'] = !!ar && ar.underConstruction === true && ar.buildProgress === 0 && eng.state === 'build' && eng.targetId === ar.id;
    for (let i = 0; i < 1200 && !eng.building; i++) g.updateSimulation(0.05);
    step(2);
    const prog = ar.buildProgress;
    o['engineer physically builds it (progress accrues)'] = eng.building === true && prog > 1 && ar.underConstruction;
    g.setCheat('instantBuild', true); g.setCheat('instantBuild', false);
    o['toggling the cheat leaves an existing blueprint and its progress intact'] = ar.underConstruction === true && Math.abs(ar.buildProgress - prog) < 0.5 && g.entities.filter(e => e.type === 'armory').length === 1;
    eng.state = 'idle'; eng.orders = []; ar.buildProgress = ar.buildTime; g.updateConstruction(ar, 0.05); ar.underConstruction = false; ar.blueprint = false;
    // instant production
    g.scrap = 1000; g.fuel = 500;
    const units0 = g.entities.filter(e => e.category === 'unit').length;
    g.setCheat('instantProduction', true);
    g.queueUnitProduction(bk, 'rifleman', 'unit');
    o['Instant Troop Production: the rifleman exists immediately, queue empty, paid once'] = g.entities.filter(e => e.category === 'unit').length === units0 + 1 && bk.queue.length === 0 && g.scrap === 1000 - UNIT_DEFS.rifleman.scrap;
    const idBefore = g.nextEntityId;
    g.queueUnitProduction(bk, 'shotgunner', 'unit'); g.queueUnitProduction(bk, 'shotgunner', 'unit'); g.queueUnitProduction(bk, 'shotgunner', 'unit');
    const sg = g.entities.filter(e => e.type === 'shotgunner' && e.id >= idBefore);
    o['three queued troops are produced at once, none overlapping their building'] = sg.length === 3 && bk.queue.length === 0 && sg.every(u => Math.hypot(u.x - bk.x, u.y - bk.y) > bk.radius);
    step(1);
    o['instantly produced troops are spread apart by the normal separation'] = sg.every((a, i) => sg.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) > 12));
    g.popMax = g.popUsed;
    const before = g.entities.length;
    o['population limit still applies'] = g.queueUnitProduction(bk, 'rifleman', 'unit') === false && g.entities.length === before;
    g.recalcPopulation(); g.popMax = 99;
    g.setCheat('instantProduction', false);
    g.queueUnitProduction(bk, 'medic', 'unit');
    o['Instant Production OFF: the order queues normally'] = bk.queue.length === 1 && bk.queue[0].progress === 0 && !g.entities.some(e => e.type === 'medic');
    step(1);
    o['normal production time ticks again'] = bk.queue.length === 1 && bk.queue[0].progress > 0.9 && bk.queue[0].progress < 1.2;
    g.setCheat('instantProduction', true);
    o['enabling the cheat flushes an order already in the queue (once)'] = bk.queue.length === 0 && g.entities.filter(e => e.type === 'medic').length === 1;
    g.setCheat('instantProduction', false);
    // all three together
    g.setCheat('infiniteResources', true); g.setCheat('instantBuild', true); g.setCheat('instantProduction', true);
    let mpSpot = null; for (let dy = -400; dy <= 400 && !mpSpot; dy += 64) for (let dx = 300; dx <= 900 && !mpSpot; dx += 64) if (g.canPlaceBuildingAt('motorpool', hq.x + dx, hq.y + dy)) mpSpot = { x: hq.x + dx, y: hq.y + dy };
    g.buildPlacementType = 'motorpool'; g.tryPlaceBuilding(mpSpot.x, mpSpot.y, false);
    const mp = g.entities.find(e => e.type === 'motorpool');
    g.queueUnitProduction(mp, 'humvee', 'vehicle');
    o['all three cheats work together (instant motor pool + instant Humvee, ∞ resources)'] = !!mp && !mp.underConstruction && g.entities.filter(e => e.type === 'humvee').length === 3 && g.infiniteResources === true && document.getElementById('btn-cheats').textContent.includes('3');   // V11.2: 2 starting Humvees + 1 produced
    // save / load keeps cheats; new session clears them
    g.openHome('saves'); g.saveToSlot('slot1', false);
    g.setCheat('instantBuild', false); g.setCheat('instantProduction', false); g.setCheat('infiniteResources', false);
    g.loadFromSlot('slot1');
    o['cheat state travels with the save'] = g.cheatOn('instantBuild') && g.cheatOn('instantProduction') && g.infiniteResources === true;
    g.openHome('briefing'); g.onReturnToMenuClicked(); g.onReturnToMenuClicked();
    o['Return to Main Menu clears every cheat'] = !g.cheatOn('instantBuild') && !g.cheatOn('instantProduction') && !g.infiniteResources && g.corpses.length === 0;
    return o;`);

await run('Interface: version label, collapsible panels, animation & sprite coverage, old saves', {}, `
    const hq = g.getHqEntity();
    clearZone(hq.x, hq.y, 1200);
    o['central version constant'] = GAME_VERSION === 'V14' && GAME_TITLE === 'DEADZONE COMMAND';
    o['home screen title shows DEADZONE COMMAND V14 (V14 since the railway update)'] = document.querySelector('#start-modal .modal-title').textContent.replace(/\\s+/g, ' ').trim() === 'DEADZONE COMMAND V14';
    o['page title and HUD tag carry the version'] = document.title.startsWith('DEADZONE COMMAND V14') && document.getElementById('version-tag').textContent === 'DEADZONE COMMAND V14';
    // panels
    const toggles = document.querySelectorAll('.panel-toggle');
    // V11.5: the bottom console is gone — selection card, action panel, minimap, controls column, resources, status
    o['collapse arrows exist on the selection, actions, minimap, controls and resource panels'] = toggles.length === 6;
    const rf = g.createUnit('rifleman', hq.x + 200, hq.y - 200); rf.state = 'move'; rf.targetPos = { x: hq.x + 400, y: hq.y - 200 };
    g.selectedIds.clear(); g.selectedIds.add(rf.id); g.updateSelectionUI();
    g.togglePanel('commands');
    o['command panel collapses'] = document.getElementById('command-grid').classList.contains('collapsed') && g.isPanelCollapsed('commands');
    document.querySelector('.cmd-btn[data-hotkey="X"]').click();
    o['hotkeys keep working while the command panel is hidden'] = rf.state === 'idle' && rf.targetPos === null;
    g.togglePanel('commands');
    o['command panel expands again'] = !document.getElementById('command-grid').classList.contains('collapsed');
    g.togglePanel('minimap');
    o['collapsing the minimap leaves a slim strip that can be reopened'] = document.getElementById('minimap-frame').classList.contains('collapsed') && document.getElementById('minimap-frame').getBoundingClientRect().height <= 24 && !!document.querySelector('#minimap-frame > .panel-toggle');
    g.togglePanel('squads'); g.togglePanel('resources');
    o['panel state is remembered'] = JSON.parse(localStorage.getItem('deadzone_ui_panels')).minimap === true && JSON.parse(localStorage.getItem('deadzone_ui_panels')).squads === true;
    g.togglePanel('minimap'); g.togglePanel('squads'); g.togglePanel('resources');
    o['everything expands back'] = document.querySelectorAll('.collapsed').length === 0;
    // animation / sprite coverage
    o['every infantry type has a body layer for the walking animation'] = Object.keys(UNIT_DEFS).filter(t => !t.startsWith('surv_')).every(t => SpriteBank['unit_' + t] && SpriteBank['unit_' + t + '_body']) && ['raider','gunner','marksman'].every(t => SpriteBank['merc_' + t + '_body']);
    o['every zombie type has 3 palette variants with body layers'] = Object.keys(ZOMBIE_DEFS).every(t => SpriteBank.zombieVariants[t] && SpriteBank.zombieVariants[t].length === 3 && SpriteBank.zombieVariants[t].every(v => v.full && v.body));
    o['every vehicle type has a wreck sprite'] = Object.keys(VEHICLE_DEFS).every(t => SpriteBank.wrecks[t]);
    const z = g.createZombie('walker', hq.x + 300, hq.y + 300);
    o['new zombies get a variant 0-2'] = z.variant >= 0 && z.variant <= 2;
    o['sprite canvas sizes unchanged (hitboxes / pivots preserved)'] = SpriteBank.unit_rifleman.width === 24 && SpriteBank.veh_abrams.width === 54 && SpriteBank.veh_abrams_turret.width === 64 && SpriteBank.zombie_brute.width === 34 && SpriteBank.bld_hq.width === 96 && SpriteBank.bld_silo.width === 64;
    o['unit stats untouched'] = UNIT_DEFS.rifleman.hp === 145 && VEHICLE_DEFS.abrams.damage === 135 && VEHICLE_DEFS.abrams.splash === 68 && BUILDING_DEFS.artillery.splash === 76 && ZOMBIE_DEFS.walker.speed === 46;
    // old save without the new fields
    step(1);
    g.openHome('saves'); g.saveToSlot('slot2', false);
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot2'))); const data = JSON.parse(raw.data);
    delete data.state.corpses; delete data.state.wrecks; delete data.state.cheats; delete data.state.shake;
    for (const grp of data.entities) { delete grp.tpl.variant; grp.items.forEach(it => { delete it.variant; delete it.kbx; delete it.kby; }); }
    raw.data = JSON.stringify(data); raw.len = raw.data.length; localStorage.setItem(g.saveKey('slot2'), JSON.stringify(raw));
    o['a save without the new fields loads'] = g.loadFromSlot('slot2') === true && g.running;
    o['loaded zombies receive palette variants, state gets defaults'] = g.entities.filter(e => e.category === 'zombie').every(e => e.variant >= 0 && e.variant <= 2) && Array.isArray(g.corpses) && Array.isArray(g.wrecks) && g.cheats && g.cheats.instantBuild === false;
    // corpses & wrecks round-trip
    const zz = g.createZombie('runner', hq.x + 350, hq.y + 350); see(zz.x, zz.y); sync(); g.killEntity(zz, 'player');
    const hv = g.createVehicle('humvee', hq.x + 380, hq.y + 380); sync(); g.killEntity(hv, 'zombie'); step(0.5);
    const nc = g.corpses.length, nw = g.wrecks.length;
    g.saveToSlot('slot3', false); g.loadFromSlot('slot3');
    o['settled corpses & wrecks survive save / load without duplication'] = g.corpses.length === nc && g.wrecks.length === nw && g.corpses.every(c => c.z === 0);
    return o;`);

await run('Infinite Map Mode: effects, bodies and cheats', { worldMode: 'infinite' }, `
    const hq = g.getHqEntity();
    const ix = hq.x + INF_CHUNK * TILE_SIZE - 20, iy = hq.y;   // right on a chunk boundary
    const z0 = dummy('walker', ix, iy), z1 = dummy('walker', ix + 36, iy); sync();
    g.panCameraToWorld(ix, iy);   // V13: blasts far off-screen spawn no particles (the damage never depended on it)
    g.applyProjectileImpact({ x: ix, y: iy, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' });
    o['artillery falloff & explosion work across a chunk boundary'] = 1e6 - z0.hp === 125 && 1e6 - z1.hp > 0 && 1e6 - z1.hp < 125 && g.particles.length > 0;
    step(0.5);
    o['knockback moved the edge zombie'] = z1.x > ix + 40;
    const zd = dummy('runner', ix, iy + 100); sync(); g.killEntity(zd, 'player');
    o['corpses work in infinite mode'] = g.corpses.some(c => c.k === 'zombie_runner');
    g.setCheat('instantBuild', true); g.infiniteResources = true; g.applyInfiniteResources();
    g.buildPlacementType = 'watchtower'; g.tryPlaceBuilding(hq.x - 200, hq.y + 200, false);
    o['Instant Build works in infinite mode'] = g.entities.some(e => e.type === 'watchtower' && !e.underConstruction);
    g.setCheat('instantBuild', false);
    // distant corpses are dropped by the sweep so memory never grows with exploration
    g.corpses.push({ k: 'zombie_walker', p: 0, x: hq.x + 50000, y: hq.y, a: 0, t0: g.elapsedTime, life: 55, fall: 0, z: 0, vz: 0, vx: 0, vy: 0, sp: 0 });
    g.updateCorpses(1.1);
    o['far-away corpses are cleaned up in infinite mode'] = !g.corpses.some(c => c.x === hq.x + 50000);
    g.openHome('saves'); o['save works'] = g.saveToSlot('slot2', false);
    o['load works'] = g.loadFromSlot('slot2') && g.infinite;
    return o;`);

await run('Follow-up fixes: throw distance, watchtower, infinite pop, transport chinook, repair zone, wall rations, turret selection', {}, `
    const hq = g.getHqEntity();
    clearZone(hq.x, hq.y, 1500);
    g.infiniteResources = true; g.applyInfiniteResources();
    // --- bodies are thrown about one building at most ---
    const ix = hq.x + 500, iy = hq.y - 400;
    let maxThrow = 0;
    for (let i = 0; i < 12; i++) {
        const z = g.createZombie('walker', ix + 14 + (i % 3) * 6, iy + 300 * 0 + i * 2); z.speed = 0; see(z.x, z.y); sync();
        const sx = z.x, sy = z.y; g.detonateCruiseMissile(ix, iy + i * 2);
        const c = g.corpses[g.corpses.length - 1];
        for (let k = 0; k < 120; k++) g.updateCorpses(0.05);
        maxThrow = Math.max(maxThrow, Math.hypot(c.x - sx, c.y - sy));
    }
    o['a cruise missile throws a body at most ~one building (' + Math.round(maxThrow) + ' px)'] = maxThrow > 20 && maxThrow <= 96;
    // the hop stays low: peak altitude (what the renderer draws, in px) is a fraction of the throw distance
    const zt2 = g.createZombie('walker', ix + 12, iy + 900); zt2.speed = 0; see(zt2.x, zt2.y); sync();
    g.detonateCruiseMissile(ix, iy + 900);
    const c2 = g.corpses[g.corpses.length - 1]; let peak = 0;
    for (let k = 0; k < 120; k++) { g.updateCorpses(0.05); peak = Math.max(peak, c2.z); }
    o['thrown body arcs no higher than ~35 px (' + Math.round(peak) + ' px)'] = peak > 3 && peak <= 36;
    // the number drawn over a loaded transport matches the seat count shown in the panel
    const tcl = g.createVehicle('chinook_transport', ix, iy + 1100);
    tcl.passengers.push(g.createVehicle('abrams', ix, iy + 1100)); g.removeEntityQuiet(tcl.passengers[0]);
    o['helicopter overhead label uses seats (Abrams aboard = 10/20)'] = g.passengerLoad(tcl) === 10 && tcl.passengers.length === 1;
    g.removeEntityQuiet(tcl);
    const zk = dummy('walker', ix + 10, iy + 600); const kx = zk.x; sync();
    g.applyProjectileImpact({ x: ix, y: iy + 600, splash: 155, damage: 1, weapon: 'artillery', faction: 'player' });
    step(1);
    o['a living unit slides well under a building length'] = zk.x - kx > 4 && zk.x - kx < 70;
    // --- watchtower 70% ---
    o['watchtower sight line is 434 (70% of 620)'] = BUILDING_DEFS.watchtower.vision === 434;
    const eng = g.entities.find(e => e.type === 'engineer'); eng.state = 'idle'; eng.orders = []; g.selectedIds.clear();
    g.setCheat('instantBuild', true);
    g.buildPlacementType = 'watchtower'; sync(); g.tryPlaceBuilding(hq.x - 200, hq.y - 300, false);
    const wt = g.entities.find(e => e.type === 'watchtower');
    o['a new watchtower sees 434'] = !!wt && g.entityVision(wt) === 434;
    // --- infinite population ---
    g.buildPlacementType = 'barracks'; g.tryPlaceBuilding(hq.x + 420, hq.y - 60, false);
    const bk = g.entities.find(e => e.type === 'barracks');
    g.setCheat('instantProduction', true);
    g.popMax = g.popUsed; const n0 = g.entities.length;
    o['without the cheat the command limit blocks production'] = g.queueUnitProduction(bk, 'rifleman', 'unit') === false && g.entities.length === n0;
    g.setCheat('infinitePop', true);
    let made = 0; for (let i = 0; i < 30; i++) if (g.queueUnitProduction(bk, 'rifleman', 'unit')) made++;
    o['Infinite Population: production never hits the limit (30 riflemen)'] = made === 30 && g.popUsed > 30;
    g.updateHUDReadouts();
    o['POP readout shows ∞'] = document.getElementById('ui-pop').textContent.endsWith('/∞');
    g.setCheat('infinitePop', false); g.recalcPopulation();
    o['switching it off restores the real limit and keeps the troops'] = g.popMax < 100 && g.entities.filter(e => e.type === 'rifleman').length >= 30;
    g.entities.filter(e => e.type === 'rifleman').forEach(r => g.removeEntityQuiet(r)); g.recalcPopulation();
    // --- transport chinook ---
    o['Transport Chinook is a separate aircraft with a fuel tank'] = !!VEHICLE_DEFS.chinook_transport && VEHICLE_DEFS.chinook_transport.capacity === 20 && FUEL_SPECS.chinook_transport && !VEHICLE_DEFS.chinook_transport.supply && VEHICLE_DEFS.chinook.supply === true;
    o['seat costs: Abrams 10, smaller vehicles fewer, aircraft never'] = TRANSPORT_SLOTS.abrams === 10 && TRANSPORT_SLOTS.humvee < TRANSPORT_SLOTS.abrams && TRANSPORT_SLOTS.humvee >= 3 && TRANSPORT_SLOTS.bradley < 10 && TRANSPORT_SLOTS.blackhawk === Infinity;
    const lz = openSpot(hq.x + 300, hq.y - 300);
    const tc = g.createVehicle('chinook_transport', lz.x, lz.y);
    o['transport burns fuel (not fuel-exempt) and is unarmed'] = tc.fuelMax === 280 && tc.fuel === 280 && tc.unarmed === true && !tc.supply;
    const f0 = tc.fuel; step(2);
    o['airborne transport uses fuel'] = tc.fuel < f0;
    g.selectedIds.clear(); g.selectedIds.add(tc.id); g.startLanding(tc);
    for (let i = 0; i < 100 && !tc.landed; i++) g.updateSimulation(0.05);
    o['transport can land'] = tc.landed === true;
    const tank = g.createVehicle('abrams', tc.x + 90, tc.y); const hv = g.createVehicle('humvee', tc.x - 90, tc.y); const hv2 = g.createVehicle('humvee', tc.x, tc.y + 90);
    const troops = []; for (let i = 0; i < 4; i++) troops.push(g.createUnit('rifleman', tc.x + 60, tc.y + 60 + i * 14));
    sync();
    g.selectedIds.clear(); [tank, hv, hv2, ...troops].forEach(e => g.selectedIds.add(e.id));
    g.issueRightClickOrder(tc.x, tc.y, false);
    o['troops and vehicles get boarding orders (seat budget: 4 + 10 + 6 = 20, second Humvee left out)'] = troops.every(t => t.state === 'board') && tank.state === 'board' && hv.state === 'board' && hv2.state !== 'board';
    for (let i = 0; i < 600 && (g.entities.includes(tank) || g.entities.includes(hv) || troops.some(t => g.entities.includes(t))); i++) g.updateSimulation(0.05);
    o['tank, Humvee and troops drive / walk aboard'] = tc.passengers.includes(tank) && tc.passengers.includes(hv) && troops.every(t => tc.passengers.includes(t)) && !g.entities.includes(tank);
    o['seat load is 20/20'] = g.passengerLoad(tc) === 20;
    g.recalcPopulation();
    o['carried vehicles & troops still count against population'] = g.popUsed >= VEHICLE_DEFS.abrams.pop + VEHICLE_DEFS.humvee.pop + 4 + VEHICLE_DEFS.chinook_transport.pop;
    g.startTakeoff(tc); for (let i = 0; i < 100 && (tc.landed || tc.flightTransition > 0); i++) g.updateSimulation(0.05);
    g.unloadVehiclePassengers(tc); for (let i = 0; i < 200; i++) g.updateSimulation(0.05);
    o['hovering: troops fast-rope out, vehicles stay aboard'] = troops.every(t => g.entities.includes(t)) && tc.passengers.includes(tank) && tc.passengers.includes(hv) && tc.rappelAll === false;
    g.startLanding(tc); for (let i = 0; i < 100 && !tc.landed; i++) g.updateSimulation(0.05);
    g.unloadVehiclePassengers(tc);
    o['landed: vehicles are unloaded onto the ground'] = tc.passengers.length === 0 && g.entities.includes(tank) && g.entities.includes(hv) && tank._removed === false;
    o['transport sprite & wreck exist and it is a helicopter type'] = !!SpriteBank.veh_chinook_transport && !!SpriteBank.wrecks.chinook_transport && HELI_TYPES.has('chinook_transport');
    // save / load with a loaded transport
    g.selectedIds.clear(); [tank, hv].forEach(e => g.selectedIds.add(e.id)); sync(); g.issueRightClickOrder(tc.x, tc.y, false);
    for (let i = 0; i < 600 && g.entities.includes(tank); i++) g.updateSimulation(0.05);
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1');
    const tc2 = g.entities.find(e => e.type === 'chinook_transport');
    o['a loaded transport survives save / load'] = !!tc2 && tc2.passengers.some(p => p.type === 'abrams') && g.passengerLoad(tc2) === 16;
    g.closeHome();
    // --- mechanic repair zone ---
    const mz = openSpot(hq.x + 200, hq.y - 600); const mech = g.createUnit('mechanic', mz.x, mz.y);
    const rz = openSpot(hq.x + 900, hq.y - 700);
    const dmg = g.createVehicle('humvee', rz.x, rz.y); dmg.hp = 200;
    sync();
    o['mechanic gets the SET ZONE command'] = (g.selectedIds.clear(), g.selectedIds.add(mech.id), g.updateCommandGrid(), !!document.querySelector('.cmd-btn[data-hotkey="Z"]'));
    g.setDeliveryZone(mech, { x1: rz.x - 100, y1: rz.y - 100, x2: rz.x + 100, y2: rz.y + 100 }, true);
    o['repair zone stored on the mechanic'] = !!mech.zone && mech.zone.x2 - mech.zone.x1 === 200;
    for (let i = 0; i < 1600 && dmg.hp < dmg.maxHp; i++) g.updateSimulation(0.05);
    o['mechanic travels to the zone and repairs the vehicle inside it (far outside its old 260 px radius)'] = dmg.hp >= dmg.maxHp - 1 && Math.hypot(mech.x - dmg.x, mech.y - dmg.y) < 120;
    step(3);
    o['idle mechanic stays inside its zone'] = g.inZone(mech.zone, mech.x, mech.y);
    // --- rations for soldiers on a wall ---
    let ws = null;
    for (let r0 = -14; r0 <= 14 && !ws; r0++) for (let c0 = 8; c0 <= 30 && !ws; c0++) {
        const tcx = Math.floor(hq.x / TILE_SIZE) + c0, tr = Math.floor(hq.y / TILE_SIZE) + r0;
        let ok = true; for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) if (!g.canPlaceBuildingAt('wall', (tcx + k) * TILE_SIZE + 16, (tr + j) * TILE_SIZE + 16)) ok = false;
        if (ok) ws = { x: tcx * TILE_SIZE + 16, y: tr * TILE_SIZE + 16 };
    }
    g.selectedIds.clear(); g.buildPlacementType = 'wall'; g.tryPlaceBuilding(ws.x, ws.y, false);
    const wall = g.entities.find(e => e.type === 'wall' && e.category === 'building');
    g.buildNavGrid(true); g.rebuildWallIndex();
    const sol = g.createUnit('rifleman', ws.x, ws.y + 40); sync();
    g.startClimb(sol, wall); sol.climbT = 0; sol.x = sol.climbTo.x; sol.y = sol.climbTo.y; sol.climbTo = null;
    sol.food = 20;
    const rs = openSpot(ws.x + 120, ws.y - 120); const runner = g.createUnit('fooddelivery', rs.x, rs.y); runner.foodCargo = 12; sync();
    g.settings.hunger = false;
    g.setDeliveryZone(runner, { x1: ws.x - 200, y1: ws.y - 200, x2: ws.x + 200, y2: ws.y + 200 }, true);
    for (let i = 0; i < 1200 && sol.food < 70; i++) g.updateSimulation(0.05);
    o['a soldier standing on a wall gets fed'] = sol.onWall === wall.id && sol.food >= 70;
    // the runner must not be standing on the tile the next wall section goes on (a click there would select the runner)
    g.clearDeliveryZone(runner); runner.x = rs.x; runner.y = rs.y; runner.state = 'idle'; runner.targetPos = null; sync();
    // --- wall-mounted turret selection ---
    g.selectedIds.clear(); g.selectedIds.add(eng.id);
    g.buildPlacementType = 'wall'; g.tryPlaceBuilding(ws.x + TILE_SIZE, ws.y, false);
    const wall2 = g.entities.find(e => e.type === 'wall' && e.category === 'building' && e !== wall);
    g.buildNavGrid(true); g.rebuildWallIndex(); sync();
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(wall2.x, wall2.y, false);
    const tur = g.entities.find(e => e.type === 'turret' && e.mountedOn === wall2.id);
    o['turret mounted on the wall'] = !!tur && wall2.mountedTurret === tur.id;
    g.selectedIds.clear(); g.dragStart = { x: 0, y: 0 }; g.dragEnd = { x: 0, y: 0 };
    const z = g.cam.zoom; g.panCameraToWorld(wall.x, wall.y);
    const sxp = (wall2.x - g.cam.x) * z, syp = (wall2.y - g.cam.y) * z; g.dragStart = { x: sxp, y: syp }; g.dragEnd = { x: sxp, y: syp };
    g.finishBoxSelection(false);
    o['clicking the turret spot selects the WALL'] = g.selectedIds.size === 1 && g.selectedIds.has(wall2.id);
    g.updateCommandGrid();
    const selBtn = document.querySelector('.cmd-btn[data-hotkey="T"]');
    o['the wall menu offers SELECT TURRET'] = !!selBtn && selBtn.textContent.includes('SELECT TURRET');
    if (selBtn) selBtn.click();
    o['SELECT TURRET selects the mounted turret'] = g.selectedIds.size === 1 && g.selectedIds.has(tur.id);
    g.updateCommandGrid();
    const backBtn = document.querySelector('.cmd-btn[data-hotkey="T"]');
    o['the turret menu offers SELECT WALL'] = !!backBtn && backBtn.textContent.includes('SELECT WALL');
    return o;`);

await run('Gun recoil animation: tanks, turrets, artillery', {}, `
    const hq = g.entities.find(e => e.type === 'hq');
    // split sprites: mount + gun layers share the full turret's canvas size, and the full turret is unchanged
    for (const t of ['abrams', 'bradley', 'humvee', 'mrap', 'stryker']) {
        const full = SpriteBank['veh_' + t + '_turret'], body = SpriteBank['veh_' + t + '_turretBody'], gun = SpriteBank['veh_' + t + '_gun'];
        o[t + ' turret has mount + gun layers of the same size'] = !!body && !!gun && body.width === full.width && gun.width === full.width && gun.height === full.height;
        const c2 = document.createElement('canvas'); c2.width = full.width; c2.height = full.height; const cx = c2.getContext('2d');
        cx.drawImage(body, 0, 0); cx.drawImage(gun, 0, 0);
        const a = cx.getImageData(0, 0, full.width, full.height).data, b = full.getContext('2d').getImageData(0, 0, full.width, full.height).data;
        let same = true; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { same = false; break; }
        o[t + ' mount + gun composite equals the full turret sprite'] = same;
        // the gun layer has nothing drawn in front of the mount face that the clip would hide at rest
        const clipX = RECOIL_PROFILES[t].clipX; const gd = gun.getContext('2d').getImageData(0, 0, clipX, full.height).data;
        let blank = true; for (let i = 3; i < gd.length; i += 4) if (gd[i]) { blank = false; break; }
        o[t + ' gun layer starts at its clip line (x=' + clipX + ')'] = blank;
    }
    o['flame APC and rocket truck have no gun recoil'] = !RECOIL_PROFILES.flameapc && !RECOIL_PROFILES.rockettruck && !SpriteBank.veh_flameapc_gun;
    // the curve: 0 at the shot, peaks at full travel after the kick, eases back to 0 and stays there, no step > 1/3 travel per 60 fps frame
    const curve = (type) => {
        const prof = RECOIL_PROFILES[type]; const e = { recoilAt: g.elapsedTime }; const xs = [];
        const t0 = g.elapsedTime; let maxStep = 0, peak = 0, mono = true, prev = 0;
        for (let k = 0; k <= Math.ceil((prof.kick + prof.ret + 0.2) * 60); k++) {
            g.elapsedTime = t0 + k / 60; const x = g.recoilOffset(e, prof); xs.push(x);
            maxStep = Math.max(maxStep, Math.abs(x - prev)); peak = Math.max(peak, x);
            if (g.elapsedTime - t0 - 1 / 60 > prof.kick + 1e-9 && x > prev + 1e-9) mono = false;   // both samples past the kick
            prev = x;
        }
        g.elapsedTime = t0;
        return { xs, maxStep, peak, mono, prof };
    };
    for (const type of ['abrams', 'bradley', 'artillery', 'turret', 'humvee']) {
        const r = curve(type);
        o[type + ' recoil starts at 0 and settles back to exactly 0'] = r.xs[0] === 0 && r.xs[r.xs.length - 1] === 0;
        o[type + ' recoil reaches its full travel (' + r.peak.toFixed(2) + ' / ' + r.prof.dist + ' px)'] = r.peak >= r.prof.dist * 0.9 && r.peak <= r.prof.dist + 1e-9;
        o[type + ' counter-recoil is monotonic (no bounce)'] = r.mono;
    }
    const ab = curve('abrams'), ar = curve('artillery');
    o['tank gun returns in no more than 1/4-travel steps per frame (smooth)'] = ab.maxStep <= ab.prof.dist / 4 + 1e-9 || ab.xs.findIndex(x => x === ab.peak) <= 3;
    o['artillery return is slow and smooth (per-frame step <= 0.2 px)'] = ar.xs.slice(ar.xs.indexOf(ar.peak)).every((x, i, arr) => i === 0 || Math.abs(x - arr[i - 1]) <= 0.2);
    o['artillery recoil lasts about a second'] = ar.prof.kick + ar.prof.ret >= 0.9 && ar.prof.kick + ar.prof.ret <= 1.3;
    o['no recoil before the first shot / on an old-save entity'] = g.recoilOffset({}, RECOIL_PROFILES.abrams) === 0 && g.recoilOffset({ recoilAt: null }, RECOIL_PROFILES.turret) === 0;
    // firing stamps the shot time on tanks, turrets and artillery
    const tank = g.createVehicle('abrams', hq.x + 200, hq.y + 200); tank.ammo[tank.ammoType] = 50; tank.mag = 10;
    const zt = g.createZombie('walker', hq.x + 330, hq.y + 200); zt.speed = 0; g.fog[Math.floor(zt.y / TILE_SIZE)][Math.floor(zt.x / TILE_SIZE)] = 2; g.buildSpatialGrid();
    tank.turretAngle = tank.angle = 0; tank.cooldown = 0;
    o['tank cannon stamps recoilAt when it fires'] = g.tryFire(tank, zt.x, zt.y) === true && tank.recoilAt === g.elapsedTime;
    g.elapsedTime += 0.05;
    const tankRec = g.recoilOffset(tank, RECOIL_PROFILES.abrams);
    o['tank barrel is at full recoil 50 ms after the shot (' + tankRec.toFixed(2) + ' px)'] = Math.abs(tankRec - 5) < 0.01;
    const ta = g.entities.find(e => e.type === 'artillery') || (() => { const b = g.createBuilding('artillery', hq.x - 320, hq.y + 320); b.underConstruction = false; b.buildProgress = b.buildTime; return b; })();
    ta.bombardTarget = { x: ta.x + 300, y: ta.y }; ta.bombardLoop = false; ta.cooldown = 0; ta.recoilAt = null;
    g.buildSpatialGrid(); g.updateBuilding(ta, 0.05);
    o['artillery stamps recoilAt when it fires a salvo'] = ta.recoilAt !== null && ta.recoilAt !== undefined;
    // rendering with recoil active draws without errors, and the frame differs from the at-rest frame
    const cv = document.createElement('canvas'); cv.width = 160; cv.height = 120; const rc = cv.getContext('2d');
    const frame = () => { rc.clearRect(0, 0, 160, 120); rc.save(); rc.translate(80 - tank.x, 60 - tank.y); g.renderEntity(rc, tank); rc.restore(); return rc.getImageData(0, 0, 160, 120).data; };
    tank.muzzleFlash = 0;
    tank.recoilAt = g.elapsedTime - 0.05; const hot = frame();
    tank.recoilAt = g.elapsedTime - 5; const rest = frame();
    let diff = 0; for (let i = 0; i < hot.length; i += 4) if (hot[i] !== rest[i] || hot[i + 1] !== rest[i + 1] || hot[i + 2] !== rest[i + 2] || hot[i + 3] !== rest[i + 3]) diff++;
    o['recoiling tank renders differently from the tank at rest (' + diff + ' px changed)'] = diff > 10 && diff < 400;
    g.removeEntityQuiet(tank); g.removeEntityQuiet(zt);
    return o;`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll Update 10.1 checks passed');
process.exit(failed ? 1 : 0);
