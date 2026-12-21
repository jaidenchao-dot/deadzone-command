// Update 10.1 visual check: stages explosions, thrown bodies, wrecks, a cruise missile in flight, the cheat menu and
// collapsed panels, then screenshots the page.   node tests/shots-fx.mjs [out.png] [ui]     (after npm run build)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || path.join(root, 'dist', 'shot_fx.png');
const ui = process.argv[3] === 'ui';
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS, {});
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    const hq = g.getHqEntity();
    g.entities.filter(e => e.faction === 'zombie' && Math.hypot(e.x - hq.x, e.y - hq.y) < 900).forEach(z => g.removeEntityQuiet(z));
    for (const row of g.fog) for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1;
    const step = (n) => { for (let i = 0; i < n; i++) g.updateSimulation(0.05); };
    const cx = hq.x + 420, cy = hq.y - 120;
    // a horde that has already been hit: corpses in every pose, some thrown
    const zs = [];
    for (let i = 0; i < 18; i++) { const z = g.createZombie(['walker','runner','spitter','brute','stalker','screamer'][i % 6], cx + (i % 6) * 34 - 90, cy + Math.floor(i / 6) * 34 - 20); zs.push(z); }
    g.buildSpatialGrid(); g.updateFogOfWar();
    // artillery shell lands in the middle of them (falloff + knockback + thrown bodies)
    g.applyProjectileImpact({ x: cx, y: cy, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' });
    step(3);
    // a destroyed humvee and a crashed helicopter wreck nearby, a soldier casualty, a tank that survived
    const hv = g.createVehicle('humvee', cx - 170, cy + 120); g.buildSpatialGrid(); g.killEntity(hv, 'zombie');
    const bh = g.createVehicle('blackhawk', cx + 190, cy + 150); g.buildSpatialGrid(); g.killEntity(bh, 'zombie'); step(22);
    const rf = g.createUnit('rifleman', cx - 60, cy + 150); g.buildSpatialGrid(); g.killEntity(rf, 'merc'); step(8);
    const tank = g.createVehicle('abrams', cx + 60, cy + 170); tank.angle = -0.4; tank.turretAngle = 0.3;
    // live units: a squad walking (animated legs) and a zombie pack shambling toward them
    for (let i = 0; i < 4; i++) { const u = g.createUnit(['rifleman','heavy','shotgunner','sniper'][i], cx - 200 + i * 26, cy - 160); u.state = 'move'; u.targetPos = { x: u.x + 300, y: u.y }; }
    for (let i = 0; i < 6; i++) { const z = g.createZombie(i % 2 ? 'walker' : 'runner', cx + 160 + i * 20, cy - 170 + (i % 3) * 18); z.attackHq = true; }
    g.buildSpatialGrid(); step(6);
    // a rocket salvo mid-flight and a Hellfire, plus a cruise missile on its arc
    g.projectiles.push({ x: cx - 260, y: cy - 60, vx: 300, vy: -60, traveled: 0, maxDist: 900, faction: 'player', damage: 52, splash: 54, weapon: 'rockets', ground: false });
    g.projectiles.push({ x: cx - 220, y: cy - 20, vx: 420, vy: 40, traveled: 0, maxDist: 900, faction: 'player', damage: 46, splash: 30, weapon: 'hellfire', ground: false });
    g.missiles.push({ startX: cx - 400, startY: cy + 260, targetX: cx + 240, targetY: cy - 40, progress: 0.42, duration: 2.3 });
    for (let i = 0; i < 4; i++) g.updateMissileFx(g.missiles[0], 0.04);
    // a fresh explosion caught mid-bloom (rocket) and a bigger one (bomb) further away
    g.spawnExplosion(cx + 120, cy + 40, 54, 'rockets'); g.updateParticles(0.08);
    g.spawnExplosion(cx - 250, cy + 250, 80, 'bomb');   g.updateParticles(0.16);
    g.shake = { mag: 0, t: 0, dur: 0.35 };
    // an engineer half-way through a barracks blueprint, and a silo arming its next missile
    g.infiniteResources = true; g.applyInfiniteResources();
    const eng = g.entities.find(e => e.type === 'engineer'); g.selectedIds.clear(); g.selectedIds.add(eng.id);
    // V11.1: the New York HQ sits at the Battery tip — the staged sites stay inside the LZ compound (west of cx)
    g.buildPlacementType = 'barracks'; g.tryPlaceBuilding(cx - 500, cy + 250, false);
    const bl = g.entities.find(e => e.type === 'barracks'); bl.buildProgress = bl.buildTime * 0.55; bl.workerCount = 1;
    g.buildPlacementType = 'silo'; g.tryPlaceBuilding(cx - 330, cy - 160, false);
    const si = g.entities.find(e => e.type === 'silo'); si.underConstruction = false; si.blueprint = false; si.missileCooldown = 20;
    eng.state = 'idle'; eng.orders = []; g.buildPlacementType = null;
    g.selectedIds.clear(); g.selectedIds.add(tank.id);
    g.updateSelectionUI();
    g.setZoom(1.4); g.panCameraToWorld(cx, cy + 40);
    g.buildSpatialGrid(); g.updateFogOfWar();
    if (${ui}) { g.toggleCheatMenu(true); g.setCheat('instantBuild', true); g.togglePanel('minimap', true); g.togglePanel('squads', true); g.togglePanel('status', true); }
})()`);
await page.waitForTimeout(250);
await page.screenshot({ path: out });
await browser.close();
console.log('saved', out);
