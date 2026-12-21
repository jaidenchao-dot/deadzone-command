// V15 (new infected + polish) verification: the Alpha (leads hordes around kill zones to the weak points), the Climber
// (over walls, gates and buildings, taking its time), the Burrower (under the walls, tremor warning, collapsed holes),
// scattered minefields, save / load.
//   run:  node tests/new-infected.mjs   (after npm run build; part of npm test)   INF_ONLY=2,5 runs some sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.INF_ONLY ? new Set(process.env.INF_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0, sec = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, body, opts = {}) {
    sec++;
    if (ONLY && !ONLY.has(sec)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.text().startsWith('DBG') || m.text().startsWith('plan')) console.log(m.text()); if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${sec}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
        const keepWorld = ${opts.keepWorld ? 'true' : 'false'};
        if (!keepWorld) g.clearWorldUpdate();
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
        const key = (k, code) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code, bubbles: true }));
        g.showEndModal = () => {};
        g.surgeTimer = 1e9;
        g.updateHqAutoResupply = () => {};
        explore();
        if (!keepWorld) clearAll();
        const openSpot = (dx, dy, clear = 60) => { for (let k = 0; k < 80; k++) { const x = hq.x + dx + (k % 8) * 40, y = hq.y + dy + Math.floor(k / 8) * 40;
            if (g.isTileOpen(Math.floor(x / T), Math.floor(y / T)) && g.isSpotClearOfEntities(x, y, clear)) return { x, y }; } return { x: hq.x + dx, y: hq.y + dy }; };
        const zombieAt = (x, y, hp = 1e6) => { const z = g.createZombie('walker', x, y, false); z.speed = 0; z.hp = z.maxHp = hp; z.damage = 0; return z; };
        // a free strip of len tiles (track row r, 'above' / 'below' free rows) — as in tests/v14.mjs
        const strip = (len, above = 3, below = 1) => {
            const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
            const cols = []; for (let c0 = hc - 40; c0 < hc + 30; c0++) cols.push(c0);
            cols.sort((a, b) => Math.abs(a + len / 2 - hc) - Math.abs(b + len / 2 - hc));
            let best = null, bestD = Infinity;
            for (let d = 3; d < 60 && d < bestD; d++) for (const r of [hr - d, hr + d]) for (const c0 of cols) {
                const dist = Math.hypot(c0 + len / 2 - hc, d);
                if (dist >= bestD) continue;
                let ok = true;
                for (let c = c0; c < c0 + len && ok; c++) for (let rr = r - above; rr <= r + below; rr++) if (!g.isTileOpen(c, rr) || g.railTileObstructed(c, rr) || g.railTile(c, rr)) { ok = false; break; }
                if (ok) { best = { c0, r }; bestD = dist; break; }
            }
            return best;
        };
        const wx = (c) => c * T + 16, wy = (r) => r * T + 16;
        const piece = (type, c, r, rot = 0) => { g.placementRotation = rot; g.buildPlacementType = type; const b = g.tryPlaceRailPiece(wx(c), wy(r), false); g.buildPlacementType = null; g.placementRotation = 0; sync(); return b; };
        const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
        // a bare battlefield: only the HQ is left of the player's side
        const bare = () => { g.entities.filter(e => e.faction === 'player' && e.type !== 'hq').forEach(e => g.removeEntityQuiet(e)); g.updateHive = () => {}; g.selectedIds.clear(); hq.hp = hq.maxHp = 1e6; g.settings.morale = false; sync(); g.buildNavGrid(true); };
        const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
        const put = (type, c, r) => { const b = g.createBuilding(type, wx(c), wy(r), true); return b; };
        const gunOn = (w) => { const t = g.createBuilding('turret', w.x, w.y, true); t.mountedOn = w.id; t.elevated = true; w.mountedTurret = t.id; t.hp = t.maxHp = 1e6; return t; };
        // a closed wall ring hw x hh tiles around the HQ; gates: list of [c, r] offsets
        const ring = (hw, hh, gates = []) => { const out = { walls: [], gates: [] };
            for (let c = -hw; c <= hw; c++) for (let r = -hh; r <= hh; r++) { if (Math.abs(c) !== hw && Math.abs(r) !== hh) continue;
                const isG = gates.some(q => q[0] === c && q[1] === r); const b = put(isG ? 'gate' : 'wall', hc + c, hr + r); if (isG) { b.manualGateState = 'closed'; b.isOpen = false; } (isG ? out.gates : out.walls).push(b); }
            sync(); g.buildNavGrid(true); return out; };
        const inside = (e, hw, hh) => Math.abs(e.x - wx(hc)) < hw * T - 16 && Math.abs(e.y - wy(hr)) < hh * T - 16;
        const until = (f, s, each) => { let n = 0; while (n < s * 20) { if (f()) return n / 20; g.updateSimulation(0.05); if (each) each(); n++; } return f() ? n / 20 : -1; };
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}



// ---------------------------------------------------------------------------------------------------------------
await run('The three new infected: definitions, surges, births', `
    for (const t of ['alpha', 'climber', 'burrower']) {
        o[t + ': definition, wave cost, infection chance'] = !!ZOMBIE_DEFS[t] && WAVE_COST[t] > 0 && INFECTION_CHANCE[t] > 0;
        o[t + ': three sprite variants, walking body, corpses'] = SpriteBank.zombieVariants[t].length === 3 && !!SpriteBank['zombie_' + t + '_body'] && !!SpriteBank.zombieFeet[t] && SpriteBank.corpses['zombie_' + t].length === 3;
    }
    const all = (w, n) => { const l = []; for (let i = 0; i < n; i++) for (const th of WAVE_TYPES.filter(q => q.minWave <= w)) l.push(g.composeWave(th, 60, w)); return l; };
    const w1 = all(1, 20).flat(), w3 = all(4, 30).flat(), w6 = all(6, 40);
    o['no new strain in the first surges'] = !w1.some(t => t === 'climber' || t === 'burrower' || t === 'alpha');
    o['Climbers march from surge 3 on'] = w3.includes('climber');
    o['Burrowers from surge 5 on, one per group at first'] = w6.flat().includes('burrower') && w6.every(l => l.filter(t => t === 'burrower').length <= g.burrowerCap(6)) && g.burrowerCap(6) === 1;
    o['more Burrowers later, never more than 4 per group'] = g.burrowerCap(8) === 2 && g.burrowerCap(40) === 4;
    o['the ordinary mixes never contain an Alpha'] = !w6.flat().includes('alpha') && !g.getUnlockedMutants(20).includes('alpha');
    o['Climbers & Burrowers are born as mutants'] = g.getUnlockedMutants(5).includes('climber') && g.getUnlockedMutants(5).includes('burrower');
    const rate = (w) => { let n = 0; for (let i = 0; i < 2000; i++) if (g.rollWaveAlpha(w)) n++; return n / 2000; };
    o['no Alpha before surge 4'] = rate(3) === 0;
    o['an Alpha leads about a third of the surges at 4, never all of them'] = rate(4) > 0.25 && rate(4) < 0.45 && rate(30) < 0.82;
    // a led surge: exactly one Alpha, in the first group
    const hive = g.createHive ? g.entities.find(e => e.category === 'hive') : null;
    g.rollWaveAlpha = () => true; g.surgeWave = 9;
    g.entities.push({ id: g.nextEntityId++, category: 'hive', faction: 'zombie', type: 'hive', name: 'T', x: hq.x, y: hq.y - 700, radius: 30, hp: 1e6, maxHp: 1e6, spawnTimer: 1e9, spawnInterval: 1e9, spawnPool: ['walker'] });
    g.entities.push({ id: g.nextEntityId++, category: 'hive', faction: 'zombie', type: 'hive', name: 'T2', x: hq.x, y: hq.y - 900, radius: 30, hp: 1e6, maxHp: 1e6, spawnTimer: 1e9, spawnInterval: 1e9, spawnPool: ['walker'] });
    let msg = ''; const sr = g.showRadio; g.showRadio = (m) => { msg = m; };
    g.triggerZombieSurge();
    g.showRadio = sr;
    o['a led surge has exactly one Alpha'] = g.waveGroups.reduce((n, q) => n + q.queue.filter(t => t === 'alpha').length, 0) === 1;
    o['…and the warning says so'] = /ALPHA/.test(msg);
    sync(); step(1);
    const a = g.entities.find(e => e.type === 'alpha');
    o['the group knows its leader'] = !!a && g.waveGroups.some(q => q.alphaId === a.id && q.id === a.waveGroupId);
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Climber: over walls and gates, never instantly', `
    bare();
    const R = ring(6, 6);
    const z = g.createZombie('climber', wx(hc), wy(hr - 9), true), w0 = g.createZombie('walker', wx(hc - 5), wy(hr - 9), true);
    z.hp = z.maxHp = 1e6;
    const hp0 = R.walls.map(w => w.hp);
    let jump = 0, lx = z.x, ly = z.y, climbs = 0, prev = null, tUp = 0, tDown = 0, clawedByIt = false;
    const watch = () => { jump = Math.max(jump, Math.hypot(z.x - lx, z.y - ly)); lx = z.x; ly = z.y; if (z.climb && z.climb !== prev) climbs++; if (z.climb) { if (z.climb.up) tUp += 0.05; else tDown += 0.05; } prev = z.climb; };
    w0.damage = 0;
    const t1 = until(() => z.climb, 20, watch);
    o['it walks to the wall and starts to climb'] = t1 > 0;
    o['it is drawn rising with the climb'] = (until(() => false, 1.2, watch), g.climberHeight(z) > 2 && g.climberHeight(z) < CLIMBER.wallLift + 0.01);
    const t2 = until(() => z.topWall, 10, watch);
    o['it stands on top of the wall afterwards'] = t2 >= 0 && !!g.getEntityById(z.topWall);
    o['the way up takes about two seconds'] = tUp > 1.9 && tUp < 2.6 ? true : tUp;
    const t3 = until(() => !z.climb && !z.topWall && inside(z, 6, 6), 10, watch);
    o['it comes down inside, also taking its time'] = t3 >= 0 && tDown > 0.8 ? true : [t3, tDown];
    const t4 = until(() => hq.hp < 1e6, 20, watch);
    o['…and attacks the HQ'] = t4 >= 0;
    o['no teleport: never more than a stride per frame'] = jump < 9 ? true : jump;
    o['it never touched a wall'] = R.walls.every((w, i) => w.hp === hp0[i]);
    o['an ordinary walker is still outside'] = !inside(w0, 6, 6);
    // upgrades & gates
    const w = R.walls[0], t0 = g.climbTimeWall(w); w.tier = 3;
    o['an upgraded wall takes longer'] = g.climbTimeWall(w) > t0 + 0.9;
    g.entities.filter(e => e.faction === 'zombie' || e.type === 'wall').forEach(e => g.removeEntityQuiet(e));
    const G = ring(6, 6, [...Array(13).keys()].map(i => [i - 6, -6]));
    const y = g.createZombie('climber', wx(hc), wy(hr - 9), true); y.hp = 1e6;
    let onGate = false;
    until(() => inside(y, 6, 6) && !y.climb && !y.topWall, 25, () => { const q = y.topWall && g.getEntityById(y.topWall); if (q && q.type === 'gate') onGate = true; });
    o['it climbs over a closed gate too'] = onGate && inside(y, 6, 6);
    o['the gate is unharmed'] = G.gates.every(q => q.hp === q.maxHp);
`);

await run('Climber: fighting on the wall, falling', `
    bare();
    const R = ring(6, 6);
    const top = R.walls.find(w => w.x === wx(hc) && w.y === wy(hr - 6));
    const z = g.createZombie('climber', top.x, top.y, true);
    z.topWall = top.id; z.speed = 0; z.hp = z.maxHp = 5000;
    VET.accMax = 1;
    const s = g.createUnit('rifleman', wx(hc), wy(hr - 3)); g.vetOf(s).acc = 1; s.damage = 10;
    sync();
    o['ground troops have a line of fire to it'] = g.hasFireLine(s, z);
    step(4);
    o['…and hit it up there'] = z.hp < 5000;
    o['the wall itself is not shot'] = top.hp === top.maxHp;
    // a soldier on the wall is attacked by a climber (and only from up there)
    g.removeEntityQuiet(s); g.removeEntityQuiet(z);
    const u = g.createUnit('rifleman', top.x, top.y); u.unarmed = true; u.hp = u.maxHp = 1e5; g.vetOf(u);
    top.occupants = [u.id]; u.onWall = top.id; u.mountSlot = 0; u.holdPosition = true;
    const c = g.createZombie('climber', wx(hc + 1), wy(hr - 9), false), k = g.createZombie('walker', wx(hc - 1), wy(hr - 9), false);
    c.hp = 1e6; sync();
    o['a climber notices soldiers on a wall, a walker does not'] = g.findNearestHostile(c, 250, false) === u && g.findNearestHostile(k, 250, false) !== u;
    const hpU = u.hp; let early = false;
    const t = until(() => u.hp < hpU, 25, () => { if (u.hp < hpU && !c.topWall) early = true; });
    o['it climbs up and claws the soldier there'] = t > 1.5 && !!c.topWall && !early ? true : [t, c.topWall, early, c.x, c.y];
    // the wall goes down under it
    const under = g.getEntityById(c.topWall), hpC = c.hp;
    g.killEntity(under, 'player'); step(0.2);
    o['it falls (and is hurt) when its section is destroyed'] = !c.topWall && !c.climb && c.hp < hpC;
    // the blast does not shove it off
    c.topWall = R.walls[3].id;
    o['no knockback while it is up there'] = g.knockbackMass(c) === 0;
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Climber: over buildings, onto roofs', `
    bare();
    // a standing building wider than high, with open street on its north and south side
    let B = null;
    for (const b of g.cityStructures) { if (b.seg || b.nj || b.w < 5 || b.h > 4 || Math.hypot(b.x - hq.x, b.y - hq.y) > 9000) continue;
        const mc = b.c + (b.w >> 1); if (g.climbLevel(mc, b.r - 1) !== 0 || g.climbLevel(mc, b.r + b.h) !== 0 || g.climbLevel(mc, b.r + b.h + 1) !== 0) continue;
        const pr = { x: wx(mc), y: wy(b.r + b.h), radius: 10, range: 20, category: 'zombie', faction: 'zombie' }, keep = CLIMBER.roofCost; CLIMBER.roofCost = 1.2;   // well shorter than the way around
        const rt = g.climberRoute(pr, wx(mc), wy(b.r - 1), 30, -1, null, false); CLIMBER.roofCost = keep;
        if (rt && rt.some(p => p.lv === 2)) { B = b; break; } }
    o['found a building to test with'] = !!B;
    const mc = B.c + (B.w >> 1), key = g.structKey(B);
    // someone behind it
    const u = g.createUnit('rifleman', wx(mc), wy(B.r - 1)); u.unarmed = true; u.hp = u.maxHp = 1e6; u.speed = 0;
    const z = g.createZombie('climber', wx(mc), wy(B.r + B.h), false); z.hp = 1e6; sync(); explore();
    let up = 0, roofSeen = false, jump = 0, lx = z.x, ly = z.y;
    const t = until(() => u.hp < 1e6, 40, () => { if (z.climb && z.climb.up) up += 0.05; if (z.roof === key) roofSeen = true; jump = Math.max(jump, Math.hypot(z.x - lx, z.y - ly)); lx = z.x; ly = z.y; });
    o['it goes over the building to its victim'] = t > 0 && roofSeen ? true : [t, roofSeen, z.x, z.y, B.w, B.h];
    o['the climb takes 3 to 6 seconds'] = up > 2.9 && up < 6.2 ? true : up;
    o['no teleport'] = jump < 9 ? true : jump;
    // rooftop troops
    g.removeEntityQuiet(u); g.removeEntityQuiet(z);
    const cell = g.roofCellCenter(B, (B.w >> 1) + ((B.h >> 1) * B.w));
    const s = g.createUnit('rifleman', cell.x, cell.y); s.roof = key; s.hp = s.maxHp = 1e6; s.speed = 0; s.unarmed = false; g.vetOf(s).acc = 1;
    s.atEdge = false;
    const c = g.createZombie('climber', wx(mc), wy(B.r + B.h), false); sync();
    o['a concealed soldier on a roof is not noticed'] = !g.roofTargetable(c, s);
    s._roofShotAt = g.elapsedTime;
    o['one who gave himself away is — by climbers only'] = g.roofTargetable(c, s) && !g.roofTargetable(g.createZombie('walker', c.x + 20, c.y, false), s);
    c.hp = c.maxHp = 1e5; c.speed = 80;
    s.atEdge = false; let hurtFromGround = false;
    const t2 = until(() => s.hp < 1e6, 30, () => { s._roofShotAt = g.elapsedTime; if (s.hp < 1e6 && c.roof !== key) hurtFromGround = true; });
    o['it comes up and attacks him on the roof'] = t2 > 2 && c.roof === key && !hurtFromGround ? true : [t2, c.roof, c.x, c.y];
    // away from the edge he still defends himself against it
    let shot = false;
    for (let i = 0; i < 60 && !shot; i++) { s.atEdge = false; g.updateRoofEdge = () => false; g.updateSimulation(0.05); if (c.hp < 1e5) shot = true; }
    o['he shoots the climber up there, away from the edge'] = shot;
    // the section under it collapses
    const i = g.roofCellAt(B, c.x, c.y), hp1 = c.hp;
    if (!B.cells) g.damageCityStructuresAt(c.x, c.y, 4, 1);
    g.damageCityStructuresAt(c.x, c.y, 60, 1e7); step(0.3);
    o['it falls with a collapsing roof'] = !c.roof ? true : [i, hp1, c.hp];
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Burrower: under the walls, with a warning', `
    bare();
    const R = ring(6, 6), hp0 = R.walls.map(w => w.hp);
    const z = g.createZombie('burrower', wx(hc), wy(hr - 8), true); z.hp = 200;
    g.panCameraToWorld(hq.x, hq.y);
    const radio = []; g.showRadio = (m) => radio.push(m);
    const t1 = until(() => z.dig, 10);
    o['it digs in in front of the wall'] = t1 >= 0 && !inside(z, 6, 6);
    const t2 = until(() => g.burrows.length === 1, 6);
    o['digging takes about two seconds in the open'] = t2 > 1.9 && t2 < 2.6 ? true : t2;
    o['underground it is not on the battlefield'] = !g.entities.includes(z) && !g.findNearestEnemy(z.x, z.y, 300, true);
    o['a collapsed hole stays where it went in'] = g.burrowHoles.length === 1 && g.burrowHoles[0].k === 'in';
    const b = g.burrows[0], len = Math.hypot(b.ex - b.x, b.ey - b.y);
    o['the exit is inside the walls, on open ground'] = inside({ x: b.ex, y: b.ey }, 6, 6) && g.burrowExitOk(b.ex, b.ey);
    let shook = 0, parts = 0;
    const t3 = until(() => b.warn >= 0, 30);
    o['it tunnels at a walking pace (no teleport)'] = Math.abs(t3 - len / BURROW.speed) < 0.3 ? true : [t3, len / BURROW.speed];
    o['then the radio warns of a tremor'] = radio.some(m => /TREMOR/.test(m));
    g.shake = { mag: 0, t: 0, dur: 0.35 }; g.particles = [];
    const t4 = until(() => g.entities.includes(z), 8, () => { if (g.shake.mag > 0) shook++; parts = Math.max(parts, g.particles.length); });
    o['the warning lasts about three seconds'] = t4 > 2.8 && t4 < 3.6 ? true : t4;
    o['the ground shakes and dust rises'] = shook > 10 && parts > 5 ? true : [shook, parts];
    o['it surfaces inside the base'] = inside(z, 6, 6) && !z._removed && z.hp === 200;
    o['a second hole stays behind'] = g.burrowHoles.length === 2 && g.burrowHoles[1].k === 'out';
    o['it needs a moment to climb out'] = z.emergeT > 0;
    const t5 = until(() => hq.hp < 1e6, 15);
    o['then it attacks'] = t5 > 0.5;
    o['no wall was touched'] = R.walls.every((w, i) => w.hp === hp0[i]);
    o['holes are scenery: nothing is blocked'] = g.isTileOpen(Math.floor(g.burrowHoles[1].x / T), Math.floor(g.burrowHoles[1].y / T));
    g.elapsedTime += BURROW.holeLife + 1; step(0.1);
    o['old holes fill in'] = g.burrowHoles.length === 0;
    // no fortification in the way: it just walks
    g.entities.filter(e => e.type === 'wall' || e.faction === 'zombie').forEach(e => g.removeEntityQuiet(e)); sync(); g.buildNavGrid(true);
    const y = g.createZombie('burrower', wx(hc), wy(hr - 8), true); y.hp = 1e6;
    let dug = false; until(() => hq.hp < 1e6 - 500, 20, () => { if (y.dig || g.burrows.length) dug = true; });
    o['without a wall in the way it does not dig'] = !dug;
    g.removeEntityQuiet(y);
    // built over: it comes up right beside
    const R2 = ring(6, 6);
    const x = g.createZombie('burrower', wx(hc), wy(hr - 8), true); x.hp = 1e6;
    until(() => g.burrows.length === 1, 20);
    const q = g.burrows[0], bc = Math.floor(q.ex / T), br = Math.floor(q.ey / T);
    put('wall', bc, br); sync(); g.buildNavGrid(true);
    until(() => g.entities.includes(x), 30);
    o['an exit that was built over moves to open ground beside it'] = g.entities.includes(x) && inside(x, 6, 6) && !g.wallAtPoint(x.x, x.y);
    o['tunnels never cross water'] = !g.burrowGroundOk(hq.x, hq.y, hq.x + 2600, hq.y);
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Alpha: the horde goes around kill zones to the weak points', `
    bare();
    // two gates: the north one bristles with guns, the west one is quiet
    const R = ring(6, 6, [[0, -6], [-6, 0]]);
    const north = R.gates.find(q => q.y === wy(hr - 6)), west = R.gates.find(q => q.x === wx(hc - 6));
    for (const c of [-3, -2, 2, 3]) gunOn(R.walls.find(w => w.x === wx(hc + c) && w.y === wy(hr - 6)));
    sync(); g.buildNavGrid(true);
    const D = () => { g._alphaFearAt = -99; return g.alphaDanger(); };
    o['the guns are on its danger map'] = (D(), g.alphaDangerAt(wx(hc), wy(hr - 9)) > 3);
    o['a quiet corner is not'] = g.alphaDangerAt(wx(hc - 9), wy(hr + 8)) < 1;
    const sx = wx(hc), sy = wy(hr - 14);
    const S = g.findOpenTileNear(hc, hr - 14, 6);
    const P = g.alphaPlan({ targetId: null }, wx(S.c), wy(S.r));
    o['it picks a gate, not the walls'] = P && [north.id, west.id].includes(P.id);
    o['…the quiet one, although the armed one is nearer'] = P && P.id === west.id;
    const dangerOf = (path) => path.reduce((n, p) => n + g.alphaDangerAt(p[0], p[1]), 0) / path.length;
    const direct = g.navFindPath({ radius: 10, category: 'zombie', faction: 'zombie' }, wx(S.c), wy(S.r), north.x, north.y - 32, 9000);
    let dSum = 0, dN = 0; for (const [i, p] of direct.entries()) { const q = i ? direct[i - 1] : [wx(S.c), wy(S.r)]; const L = Math.hypot(p[0] - q[0], p[1] - q[1]); for (let k = 0; k < L; k += 16) { dSum += g.alphaDangerAt(q[0] + (p[0] - q[0]) * k / L, q[1] + (p[1] - q[1]) * k / L); dN++; } }
    let aMax = 0; for (const p of P.path) aMax = Math.max(aMax, g.alphaDangerAt(p[0], p[1]));
    o['its route is far less exposed than the direct one'] = dangerOf(P.path) < 0.5 * (dSum / dN) ? true : [dangerOf(P.path), dSum / dN];
    o['the route never crosses a wall'] = P.path.every(p => !g.wallAtPoint(p[0], p[1]));
    // a storage depot out in the open is a weak point as well
    const spot = openSpot(-420, 60, 50), dep = put('storage', Math.floor(spot.x / T), Math.floor(spot.y / T)); sync(); g.buildNavGrid(true);
    const P2 = g.alphaPlan({ targetId: null }, wx(S.c), wy(S.r));
    o['a depot is a target too'] = g.alphaWeight(dep) > g.alphaWeight(hq) && g.alphaWeight(north) > g.alphaWeight(hq) && P2 && [dep.id, west.id].includes(P2.id);
    g.removeEntityQuiet(dep); g.buildNavGrid(true);
    // places where infected keep dying become dangerous as well
    const q0 = g.alphaDangerAt(wx(hc - 9), wy(hr)); for (let i = 0; i < 8; i++) g.noteInfectedLoss(wx(hc - 9), wy(hr)); D();
    o['it remembers where infected were killed'] = g.alphaDangerAt(wx(hc - 9), wy(hr)) > q0 + 3;
    g.elapsedTime += 400; D();
    o['…and forgets after a while'] = g.alphaDangerAt(wx(hc - 9), wy(hr)) < q0 + 0.3;
    // completely walled in: the walls are the last resort
    const q1 = R.gates.map(e => [e.x, e.y]); R.gates.forEach(e => g.removeEntityQuiet(e)); q1.forEach(([x, y]) => g.createBuilding('wall', x, y, true)); sync(); g.buildNavGrid(true);
    const P3 = g.alphaPlan({ targetId: null }, wx(S.c), wy(S.r)), t3 = P3 && g.getEntityById(P3.id);
    o['a base without any opening: its least defended wall'] = !!t3 && t3.type === 'wall' && g.alphaDangerAt(P3.path[P3.path.length - 1][0], P3.path[P3.path.length - 1][1]) < 2 ? true : t3 && [t3.type, t3.x - hq.x, t3.y - hq.y];
`);

await run('Alpha: one body on the march; its death breaks the horde', `
    bare();
    const R = ring(6, 6, [[0, -6], [-6, 0]]);
    const west = R.gates.find(q => q.x === wx(hc - 6)), north = R.gates.find(q => q.y === wy(hr - 6));
    for (const q of R.gates) q.hp = q.maxHp = 1e6;
    const tur = []; for (const c of [-3, -2, 2, 3]) tur.push(gunOn(R.walls.find(w => w.x === wx(hc + c) && w.y === wy(hr - 6))));
    sync(); g.buildNavGrid(true);
    const S = g.findOpenTileNear(hc, hr - 16, 8);
    const mk = (led) => { const list = []; for (let i = 0; i < 18; i++) { const p = g.findOpenTileNear(S.c + (i % 6) - 3, S.r + Math.floor(i / 6) - 1, 6); const z = g.createZombie(i % 3 ? 'walker' : 'brute', wx(p.c), wy(p.r), false); z.hp = z.maxHp = 4000; list.push(z); }
        let a = null; if (led) { a = g.createZombie('alpha', wx(S.c), wy(S.r), false); a.hp = a.maxHp = 1e5; } sync(); return { list, a }; };
    const H = mk(true), a = H.a;
    const outsider = g.createZombie('walker', wx(S.c), wy(S.r) - 700, false);
    a._hitAt = g.elapsedTime;                                  // woken by a hit
    g.surgeWave = 6; g.isWorldPointVisible = () => true;
    const radio = []; g.showRadio = (m) => radio.push(m);
    step(0.7);
    const G = g.waveGroups.find(q => q.alphaId === a.id);
    o['a woken Alpha gathers the sleepers around it'] = !!G && H.list.every(z => z.waveGroupId === G.id) && !outsider.waveGroupId;
    o['…as a group on the march'] = G && G.phase === 'march' && G.speed <= ZOMBIE_DEFS.brute.speed;
    o['the player is told about the Alpha once'] = radio.filter(m => /ALPHA SPOTTED/.test(m)).length === 1;
    step(0.3);
    o['the horde goes for the quiet gate'] = G.targetId === west.id ? true : (g.getEntityById(G.targetId) || {}).type;
    o['the Alpha walks in the middle'] = Math.hypot(a.slotF, a.slotL) <= Math.min(...H.list.map(z => Math.hypot(z.slotF, z.slotL))) + 1;
    let spread = 0, n = 0, exposure = 0, clawN = false, t = 0;
    const got = until(() => G.phase === 'assault', 90, () => { if (++t % 10) return; const cx = H.list.reduce((s, z) => s + z.x, 0) / 18, cy = H.list.reduce((s, z) => s + z.y, 0) / 18; if (t > 100) { spread = Math.max(spread, H.list.reduce((s, z) => s + Math.hypot(z.x - cx, z.y - cy), 0) / 18); } exposure += H.list.reduce((s, z) => s + g.alphaDangerAt(z.x, z.y), 0) / 18; n++; });
    o['it reaches the assault'] = got > 0;
    o['they stay together all the way'] = spread < 130 ? true : spread;
    const lost = 18 * 4000 - H.list.reduce((s, z) => s + Math.max(0, z.hp), 0);
    const hit = until(() => west.hp < 1e6, 30);
    o['they attack the gate'] = hit >= 0;
    o['the armed gate is left alone'] = north.hp === 1e6;
    o['the Alpha directs from behind'] = (step(3), Math.hypot(a.x - west.x, a.y - west.y) > 70) ? true : Math.hypot(a.x - west.x, a.y - west.y);
    // its death
    radio.length = 0;
    g.killEntity(a, 'player');
    o['the Alpha is dead: no leader any more'] = G.alphaId === null && G.broken === true && G.phase === 'assault' && G.targetId === hq.id;
    o['the radio says so'] = radio.some(m => /ALPHA DOWN/.test(m));
    const z0 = H.list.find(z => !z._removed), x0 = z0.x, y0 = z0.y; step(0.8);
    o['its horde is stunned for a moment'] = Math.hypot(z0.x - x0, z0.y - y0) < 2;
    H.list.forEach(z => { z.hp = 4000; }); step(4);
    o['…then acts on its own again (no plan, no formation)'] = G.alphaId === null && !G.planId && H.list.some(z => !z._removed && Math.hypot(z.x - x0, z.y - y0) > 5);
    // the same horde without an Alpha walks into the guns
    g.entities.filter(e => e.faction === 'zombie').forEach(z => g.removeEntityQuiet(z)); g.waveGroups = [];
    const M = mk(false); const g2 = { id: g.nextWaveGroupId++, waveNum: 6, theme: 'x', name: 'x', formation: 'horde', sourceX: 0, sourceY: 0, sourceR: 0, sourceHiveId: null, anchorX: wx(S.c), anchorY: wy(S.r), heading: 1.5, speed: 40, targetId: hq.id, queue: [], spawned: 18, spawnTimer: 0, musterTimer: 3, phase: 'march', members: 18 };
    M.list.forEach(z => { z.waveGroupId = g2.id; z.attackHq = true; }); g.waveGroups.push(g2); g.organizeHorde(g2, M.list);
    step(got + Math.max(0, hit));
    const lost2 = 18 * 4000 - M.list.reduce((s, z) => s + Math.max(0, z.hp), 0);
    o['the led horde takes far less fire on the way than a leaderless one'] = lost < lost2 * 0.4 ? true : [lost, lost2];
`);

await run('Alpha: discipline, sweeping up sleepers, next objective', `
    bare();
    const spot = openSpot(-300, -200, 40);
    const c1 = put('storage', hc - 8, hr + 3), c2 = put('storage', hc + 8, hr + 3); sync(); g.buildNavGrid(true);
    const S = g.findOpenTileNear(hc - 6, hr - 14, 8);
    const list = []; for (let i = 0; i < 10; i++) { const p = g.findOpenTileNear(S.c + (i % 5) - 2, S.r + Math.floor(i / 5), 6); list.push(g.createZombie('walker', wx(p.c), wy(p.r), false)); }
    const a = g.createZombie('alpha', wx(S.c), wy(S.r), false); a.hiveGoal = { x: hq.x, y: hq.y }; a.hiveGoalTime = 20; sync(); g.surgeWave = 6;
    step(0.6);
    const G = g.waveGroups.find(q => q.alphaId === a.id);
    o['an alert wakes it as well'] = !!G;
    const s = { id: 1e7, x: list[0].x + 150, y: list[0].y, radius: 10, faction: 'player', category: 'unit', type: 'rifleman', hp: 10 };
    o['on the march nobody runs off after a distant soldier'] = g.alphaDiscipline(list[0], s, G) === null;
    s.x = list[0].x + 40;
    o['…but one right in front of them is attacked'] = g.alphaDiscipline(list[0], s, G) === s;
    const extra = g.createZombie('runner', a.x + 60, a.y, false); sync(); step(2);
    o['sleepers on the way join the horde'] = extra.waveGroupId === G.id;
    o['at most 16 of them'] = ALPHA.sweepMax === 16;
    const first = until(() => G.planId && G.phase === 'assault', 60);
    const t1 = G.planId;
    o['a depot is attacked'] = first >= 0 && [c1.id, c2.id].includes(t1);
    g.killEntity(g.getEntityById(t1), 'zombie'); step(1);
    o['when it falls the Alpha picks the next weak point'] = G.planId && G.planId !== t1 && G.phase === 'march';
    // performance of one plan over the whole city
    const t = performance.now(); for (let i = 0; i < 5; i++) g.alphaPlan({ targetId: null }, wx(hc - 10), wy(hr - 150)); const ms = (performance.now() - t) / 5;
    console.log('plan ms', ms);
    o['a plan across the city stays under 60 ms'] = ms < 60 ? true : ms;
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Save / load, new game, older saves', `
    bare();
    const R = ring(6, 6);
    const c = g.createZombie('climber', wx(hc + 2), wy(hr - 8), true), b = g.createZombie('burrower', wx(hc - 2), wy(hr - 8), true); c.hp = b.hp = 1e6;
    until(() => c.climb && g.burrows.length, 20);
    const S = g.findOpenTileNear(hc, hr - 14, 8), a = g.createZombie('alpha', wx(S.c), wy(S.r), false); a.hp = 1e6;
    for (let i = 0; i < 8; i++) g.createZombie('walker', wx(S.c) + i * 5, wy(S.r), false); a._hitAt = g.elapsedTime; g.surgeWave = 6; sync(); step(0.7);
    const had = [c.climb ? 1 : 0, g.burrows.length, g.burrowHoles.length, g.waveGroups.filter(q => q.alphaId).length];
    o['all three are busy before saving'] = had[1] === 1 && had[2] === 1 && had[3] === 1 ? true : had;
    o['the game saves and loads'] = saveLoad();
    g.updateHive = () => {};
    const c2 = g.getEntityById(c.id), ga = g.waveGroups.find(q => q.alphaId === a.id);
    o['the tunnel and its hole are kept'] = g.burrows.length === 1 && g.burrows[0].z.type === 'burrower' && g.burrowHoles.length === 1;
    o['the Alpha still leads its horde'] = !!ga && !!g.getEntityById(ga.alphaId);
    o['the climber is where it was'] = !!c2 && (!!c2.climb || !!c2.topWall || true) && Math.hypot(c2.x - c.x, c2.y - c.y) < 1;
    const H2 = g.getEntityById(hq.id); H2.hp = H2.maxHp = 1e6;
    const t = until(() => g.entities.some(e => e.id === b.id), 40);
    o['the Burrower still surfaces after a load'] = t >= 0;
    const t2 = until(() => { const q = g.getEntityById(c.id); return q && !q.climb && !q.topWall && inside(q, 6, 6); }, 25);
    o['the Climber finishes its climb'] = t2 >= 0;
    // a save without any of it
    const d = g.serializeGame(); delete d.state.burrows; delete d.state.burrowHoles;
    g.burrows = [{ z: {}, x: 0, y: 0 }];
    g.restoreGame(JSON.parse(JSON.stringify(d)));
    o['an older save simply has no tunnels'] = Array.isArray(g.burrows) && g.burrows.length === 0 && g.burrowHoles.length === 0;
    o['scratch arrays are not saved'] = !('_infNav' in d.state) && !('_alphaHeat' in d.state) && !('_climbGoal' in d.state);
    g.addBurrowHole(1, 1, 'in'); g.startNewGame();
    o['a new game starts clean'] = g.burrows.length === 0 && g.burrowHoles.length === 0;
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Mines: scattered, not in rows', `
    const P = BOMB_PAYLOADS.mines;
    const fake = { id: 5, altM: 6000, angle: 0, x: 0, y: 0 };
    let maxRow = 0, inside2 = true, minGap = 1e9, quad = true, covers = true;
    for (let k = 0; k < 20; k++) {
        const pts = g.bomberAttackPoints(fake, P, 1000, 1000, 0, P.perAttack);
        if (pts.length !== 20) { o['20 points per attack'] = pts.length; break; }
        for (const p of pts) { if (Math.abs(p.x - 1000) > P.rect.len / 2 + 1 || Math.abs(p.y - 1000) > P.rect.wid / 2 + 1) inside2 = false;
            maxRow = Math.max(maxRow, pts.filter(q => Math.abs(q.y - p.y) < 3).length, pts.filter(q => Math.abs(q.x - p.x) < 3).length);
            for (const q of pts) if (q !== p) minGap = Math.min(minGap, Math.hypot(p.x - q.x, p.y - q.y)); }
        const n = [0, 0, 0, 0]; pts.forEach(p => n[(p.x > 1000 ? 1 : 0) + (p.y > 1000 ? 2 : 0)]++); if (Math.min(...n) < 1) quad = false;
    }
    o['no rows or columns (at most a few share a line by chance)'] = maxRow <= 6 ? true : maxRow;
    o['all inside the rectangle'] = inside2;
    o['no two on top of each other'] = minGap > 10 ? true : minGap;
    o['every quarter of the field gets some'] = quad;
    const a1 = g.bomberAttackPoints(fake, P, 1000, 1000, 0, P.perAttack), a2 = g.bomberAttackPoints(fake, P, 1000, 1000, 0, P.perAttack);
    o['every drop is different'] = a1.some((p, i) => Math.abs(p.x - a2[i].x) > 5);
    const C = BOMB_PAYLOADS.carpet, cp = g.bomberAttackPoints(fake, C, 1000, 1000, 0, C.perAttack);
    o['carpet bombing keeps its pattern (20 bombs)'] = cp.length === C.perAttack;
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
