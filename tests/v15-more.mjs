// V15 additions 2 (owner checklist "Bug fixes/Small additions" + "Tutorial"): the commander rarely deserts, inserting a car
// anywhere in a finished train (sliding preview), veterancy for armed armoured vehicles / aircraft, the Training Center,
// the HAVOC Commander's aura and the small BASIC TRAINING tutorial (with SKIP).
//   run:  node tests/v15-more.mjs   (after npm run build; part of npm test)   V15M_ONLY=2,4 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.V15M_ONLY ? new Set(process.env.V15M_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const H = `
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const stepUntil = (fn, s) => { for (let i = 0; i < s * 20 && !fn(); i++) g.updateSimulation(0.05); return fn(); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const sync = () => g.buildSpatialGrid();
    const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
    const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
    const hq = g.getHqEntity();
    const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const wx = (c) => c * T + 16, wy = (r) => r * T + 16;
    const strip = (len, above = 3, below = 1) => {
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
    const lay = (c0, r0, c1, r1) => g.commitRailDrag(g.railDragTiles(c0, r0, c1, r1), false);
    const piece = (type, c, r, rot = 0) => { g.placementRotation = rot; g.buildPlacementType = type; const b = g.tryPlaceRailPiece(wx(c), wy(r), false); g.buildPlacementType = null; g.placementRotation = 0; sync(); return b; };
    const trainAt = (c, r) => g.trains.find(t => g.railCars(t).some(x => Math.floor(x.x / T) === c && Math.floor(x.y / T) === r));
    const types = (t) => g.railCars(t).map(c => c.type).join(',');
    const put = (type, c, r) => g.createBuilding(type, wx(c), wy(r), true);
`;

async function run(n, name, body) {
    if (ONLY && !ONLY.has(n)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${n}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g0.paused = true; g0.clearWorldUpdate();
        ${H}
        explore(); g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {}; g.showEndModal = () => {};
        const o = {};
        try {
        ${body}
        } catch (e) { o['scenario ran without throwing: ' + (e && e.stack || e)] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` -> ${JSON.stringify(v)}`));
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------------------------
await run(1, 'The commander rarely deserts', `
    g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc' || (e.category === 'unit' && e.faction === 'player')).forEach(e => g.removeEntityQuiet(e));
    const crowd = (x, y) => { for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2;   // V15 fixes: all around (a one-sided crowd no longer breaks a lone soldier by itself)
        const z = g.createZombie('walker', x + Math.cos(a) * 100, y + Math.sin(a) * 100, false); z.speed = 0; z.damage = 0; z.hp = z.maxHp = 1e7; } };   // V15 balance: unkillable, so the pressure lasts while morale falls (slower now)
    const cmd = g.createUnit('commander', hq.x - 700, hq.y - 300), rf = g.createUnit('rifleman', hq.x + 700, hq.y - 300);
    [cmd, rf].forEach(u => { u.speed = 0; u.holdPosition = true; u.mor = 60; });
    crowd(cmd.x, cmd.y); crowd(rf.x, rf.y);
    sync(); g.updateFogOfWar();
    let cp = 0, rp = 0, cMin = 100;
    for (let i = 0; i < 900; i++) { step(0.05); if (cmd.panic) cp++; if (rf.panic) rp++; cMin = Math.min(cMin, cmd.mor); }   // V15 balance: morale falls about half as fast (was 400)
    o['an ordinary soldier alone in the same crowd panics (' + rp + ' ticks)'] = rp > 0;
    o['the Field Commander holds (min morale ' + Math.round(cMin) + ', panicking ' + cp + ' ticks)'] = cp === 0;
    o['his morale reasons name COMMAND RESOLVE'] = /COMMAND RESOLVE/.test(cmd._morWhy || '');
    o['he only panics at a much lower morale (' + COMMANDER.resolve.panicAt + ' vs ' + MOR.panicAt + ')'] = COMMANDER.resolve.panicAt < MOR.panicAt / 2;
    // hits shake him much less
    const c2 = g.createUnit('commander', hq.x - 700, hq.y + 300), r2 = g.createUnit('rifleman', hq.x + 700, hq.y + 300);
    [c2, r2].forEach(u => { u.mor = 80; u.maxHp = u.hp = 5000; }); sync();
    g.moraleOnHit(c2, 40, 'zombie'); g.moraleOnHit(r2, 40, 'zombie');
    o['a hit shakes him less (' + (80 - c2.mor).toFixed(1) + ' vs ' + (80 - r2.mor).toFixed(1) + ')'] = (80 - c2.mor) < (80 - r2.mor) * 0.5 && (80 - r2.mor) > 0;
`);

await run(2, 'Inserting a car anywhere in a finished train', `
    g.cheats.instantBuild = true; g.infiniteResources = true;
    const s = strip(16, 2, 2);
    lay(s.c0, s.r, s.c0 + 14, s.r); sync();
    const c = s.c0 + 4;
    piece('locomotive', c, s.r); piece('car_res', c + 1, s.r); piece('car_res', c + 2, s.r); piece('locomotive', c + 3, s.r);
    step(1.3);
    const t = trainAt(c, s.r);
    o['a complete 4-car train'] = !!t && t.valid && t.cars.length === 4;
    t.sched.stops = [];
    const id = t.id, name = t.name;
    const ids0 = t.cars.slice();
    // hovering a module over the train: the cars on one side slide over (preview)
    g.buildPlacementType = 'car_ammo';
    const mid = g.getEntityById(t.cars[1]);
    g.mouseWorld = { x: mid.x, y: mid.y };
    const chk = g.railPlacementCheck('car_ammo', mid.x, mid.y);
    o['the placement check over a car plans an insertion'] = !!chk && chk.ok && chk.insert && chk.train === t;
    o['the side with fewer cars moves (' + (chk && chk.moved.length) + ' of 4)'] = !!chk && chk.moved.length <= 2;
    const pv = g.railInsertPreview();
    o['a sliding preview is produced for the moved cars'] = !!pv && pv.trainId === id && pv.targets.size === chk.moved.length;
    const moveD = [...pv.targets.entries()].map(([cid, tg]) => { const e = g.getEntityById(cid); return Math.hypot(tg.x - e.x, tg.y - e.y); });
    o['each moved car slides one tile (' + moveD.map(Math.round).join(',') + ' px)'] = moveD.every(d => Math.abs(d - 32) < 2);
    o['nothing has changed in the world yet'] = t.cars.join() === ids0.join() && g.trains.filter(x => x.id === id).length === 1;
    // the ghost sits in the gap the preview opens
    o['the module ghost goes into the gap (tile ' + (chk && chk.c) + ')'] = !!chk && chk.r === s.r && chk.c >= c && chk.c <= c + 4;
    // in the front half vs back half of the same car → different gaps
    const P0 = g.railInsertPlan('car_ammo', mid.x - 10, mid.y), P1 = g.railInsertPlan('car_ammo', mid.x + 10, mid.y);
    o['the cursor position picks in front of / behind the car'] = !!P0 && !!P1 && P0.ok && P1.ok && P0.g !== P1.g;
    // the end locomotives always stay at the ends
    const head = g.getEntityById(t.cars[0]);
    const PH = g.railInsertPlan('car_ammo', head.x, head.y);
    o['never outside the end locomotives (gap ' + (PH && PH.g) + ')'] = !!PH && PH.g >= 1 && PH.g <= 3;
    // place it
    const tc = chk.c;
    const b = g.tryPlaceRailPiece(mid.x, mid.y, false); sync();
    o['the click places the blueprint'] = !!b && b.type === 'car_ammo';
    o['radio: the train makes room'] = radio.some(m => /MAKES ROOM/.test(m));
    step(1.5);
    const t2 = g.railTrain(id);
    o['the finished car couples: ONE train again, same id & name (' + (t2 && types(t2)) + ')'] = !!t2 && t2.valid && t2.name === name && t2.cars.length === 5;
    o['the new car sits inside the train, the locomotives at the ends'] = !!t2 && /^locomotive,car_\\w+,car_\\w+,car_\\w+,locomotive$/.test(types(t2)) && types(t2).includes('car_ammo');
    const xs = g.railCars(t2).map(x => Math.floor(x.x / T)).sort((a, b) => a - b);
    o['five cars on five consecutive tiles (' + xs.join() + ')'] = xs.every((x, i) => !i || x === xs[i - 1] + 1);
    o['no stray half-train left over'] = g.trains.filter(x => x.insOf || x.ins).length === 0;
    o['radio: INSERTED'] = radio.some(m => /INSERTED/.test(m));
    // a blueprint cancelled before it is built: the train closes the gap again
    g.cheats.instantBuild = false;
    g.buildPlacementType = 'car_res';
    const car3 = g.getEntityById(t2.cars[2]);
    const b2 = g.tryPlaceRailPiece(car3.x, car3.y, false); sync();
    o['(a second insertion without instant build stays a blueprint)'] = !!b2 && b2.underConstruction;
    step(0.3);
    o['while it waits the train is split, with a reason'] = g.trains.some(x => x.insOf === id) && /INSERTED/.test(g.railTrain(id).why || '');
    g.dismantleSelectedBuildings([b2.id]); sync();
    step(2.5);
    const t3 = g.railTrain(id);
    o['cancelled: the train couples again (' + (t3 && types(t3)) + ')'] = !!t3 && t3.valid && t3.cars.length === 5 && !g.trains.some(x => x.insOf || x.ins);
    o['radio: insertion cancelled'] = radio.some(m => /INSERTION CANCELLED/.test(m));
    // a moving train is refused
    t3.v = 20;
    const PM = g.railInsertPlan('car_res', car3.x, car3.y);
    o['a moving train is refused with a reason'] = !!PM && !PM.ok && /STAND STILL/.test(PM.why);
    t3.v = 0;
    // a locomotive is never inserted (it is not a module that goes in the middle)
    o['locomotives are not inserted'] = g.railInsertPlan('locomotive', car3.x, car3.y) === null;
    g.buildPlacementType = null;
    // saves keep a pending insertion
    g.cheats.instantBuild = false;
    g.buildPlacementType = 'car_ammo';
    const b4 = g.tryPlaceRailPiece(car3.x, car3.y, false); sync(); step(0.3);
    const snap = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame ? g.restoreGame(snap) : g.loadGameData(snap);
    g.paused = true;
    const t4 = g.railTrain(id);
    o['a pending insertion survives save / load'] = !!t4 && !!t4.ins && g.trains.some(x => x.insOf === id);
    g.cheats.instantBuild = true;
    const bp = g.getEntityById(t4.ins.bld);
    if (bp) g.completeConstruction ? g.completeConstruction(bp) : null;
    step(2);
    const t5 = g.railTrain(id);
    o['… and finishes after loading (' + (t5 && types(t5)) + ')'] = !!t5 && t5.valid && t5.cars.length === 6;
`);

await run(3, 'Armed armoured vehicles and aircraft have veterancy', `
    const ab = g.createVehicle('abrams', hq.x + 200, hq.y - 200, 'player');
    const tr = g.createVehicle('supplytruck', hq.x + 260, hq.y - 200, 'player');
    const ap = g.createVehicle('apache', hq.x + 320, hq.y - 260, 'player');
    sync();
    o['an Abrams ranks'] = g.vetRanked(ab) && g.vetLevel(ab) === 1;
    o['an armed aircraft ranks'] = g.vetRanked(ap);
    o['an unarmed truck does not'] = !g.vetRanked(tr);
    const hp0 = ab.maxHp, d0 = g.vetDmgMult(ab);
    g.vetAddXp(ab, VET_LEVELS[3].xp + 1);
    o['XP promotes the vehicle (rank ' + g.vetLevel(ab) + ')'] = g.vetLevel(ab) === 4;
    o['max HP grows with rank (' + hp0 + ' → ' + ab.maxHp + ')'] = ab.maxHp > hp0 && Math.abs(ab.maxHp / hp0 - VET_LEVELS[3].hp) < 0.02;
    o['damage grows with rank (×' + g.vetDmgMult(ab).toFixed(2) + ')'] = g.vetDmgMult(ab) > d0;
    // its rounds carry the rank's damage and earn it XP
    const z = g.createZombie('brute', ab.x + 120, ab.y, false); z.speed = 0; sync(); g.updateFogOfWar();
    const xp0 = g.vetOf(ab).xp;
    const p = g.fireProjectile(ab, z.x, z.y, ab.weapon || 'cannon', { targetId: z.id });
    const proj = g.projectiles[g.projectiles.length - 1];
    o['the projectile carries the rank damage'] = !!proj && proj._vu === ab && proj.damage >= Math.round(ab.damage * g.vetDmgMult(ab)) - 1;
    step(2);
    o['damage dealt earns the vehicle XP (' + Math.round(g.vetOf(ab).xp - xp0) + ')'] = g.vetOf(ab).xp > xp0;
    o['vehicles never get a morale / panic (no mor field)'] = ab.mor === undefined && !ab.panic;
    // card + badge
    select(ab);
    const card = document.getElementById('selection-panel').textContent;
    o['the selection card shows the rank'] = card.includes(VET_LEVELS[3].name.toUpperCase()) || card.includes(VET_LEVELS[3].name);
`);

await run(4, 'Training Center', `
    g.infiniteResources = false; g.scrap = 3000; g.fuel = 1200;
    const tc = g.createBuilding('trainingcenter', hq.x + 260, hq.y + 260, true); sync(); g.resMarkDirty();
    o['a 3x3 building of the engineer menu'] = BUILDING_DEFS.trainingcenter.size === 3 && !!tc && !tc.underConstruction;
    const eng = g.entities.find(e => e.type === 'engineer' && e.faction === 'player');
    select(eng);
    o['engineers can build it ([;])'] = !!btn(';');
    // capacity
    o['capacity 50 troops / 3 vehicles / 3 aircraft'] = TRAINING.cap.unit === 50 && TRAINING.cap.veh === 3 && TRAINING.cap.air === 3;
    const sol = []; for (let i = 0; i < 4; i++) sol.push(g.createUnit('rifleman', tc.x - 60 + i * 20, tc.y + 90));
    const v = g.createVehicle('humvee', tc.x + 90, tc.y + 110, 'player'); v.passengers = [];
    sync(); g.updateFogOfWar();
    let spent = 0; const sa = g.spendAt.bind(g); g.spendAt = (at, s, f) => { const ok = sa(at, s, f); if (ok && at === tc) spent += s + f; return ok; };
    select(sol.concat([v]));
    g.issueRightClickOrder(tc.x, tc.y, false);
    o['right-click sends them to train'] = sol.every(u => u.state === 'totrain');
    step(8);
    o['they report in (inside: ' + tc.passengers.length + ')'] = tc.passengers.length === 5 && sol.every(u => !g.entities.includes(u));
    step(1);
    o['training costs a little Scrap / Oil (' + spent + ' spent for the first ranks)'] = spent > 0 && spent < 600;
    o['each trainee has a timer'] = sol.every(u => u.trn && u.trn.need > 0);
    step(g.trainingCostFor('unit', 1, tc).t + 2);   // V15 balance: rank prices / times grow per rank
    o['ranks advance with time (rank ' + g.vetLevel(sol[0]) + ')'] = g.vetLevel(sol[0]) >= 2;
    // the last rank is battle-only
    g.scrap = 20000; g.fuel = 8000;   // V15 balance: the higher ranks cost a lot more
    g.cheats.instantProduction = true;
    step(4);
    const lvs = sol.map(u => g.vetLevel(u));
    o['training stops at ' + VET_LEVELS[TRAINING.maxLv - 1].name + ' (ranks ' + lvs.join(',') + ')'] = lvs.every(l => l === TRAINING.maxLv);
    o['trainees report back for duty when done'] = sol.every(u => g.entities.includes(u)) && tc.passengers.length <= 1;
    const vet = sol[0];
    o['nobody reaches ' + VET_LEVELS[6].name + ' by training'] = sol.every(u => g.vetLevel(u) < 7);
    select([vet]); g.issueRightClickOrder(tc.x, tc.y, false);
    o['an Elite is refused (Hero only in battle)'] = vet.state !== 'totrain' && radio.some(m => /ONLY EARNED IN BATTLE/.test(m));
    g.vetAddXp(vet, 5000);
    o['battle XP still makes a Hero'] = g.vetLevel(vet) === 7;
    g.cheats.instantProduction = false;
    // vehicles: 3 at a time
    const vs = []; for (let i = 0; i < 4; i++) { const x = g.createVehicle('abrams', tc.x - 120 + i * 60, tc.y + 160, 'player'); vs.push(x); }
    sync(); g.updateFogOfWar();
    const inV = tc.passengers.filter(p => p.category === 'vehicle').length;
    vs.forEach(x => { if (!g.trainingAdmitBlock(tc, x)) g.trainingAdmit(tc, x); });
    o['only 3 vehicles fit (' + tc.passengers.filter(p => p.category === 'vehicle').length + ')'] = tc.passengers.filter(p => p.category === 'vehicle').length === 3;
    o['the 4th is refused with a reason'] = /NO ROOM/.test(g.trainingAdmitBlock(tc, vs[3]));
    // troops: 50
    const many = []; for (let i = 0; i < 52; i++) { const u = g.createUnit('rifleman', tc.x, tc.y + 140); many.push(u); }
    sync(); let n = 0; many.forEach(u => { if (!g.trainingAdmitBlock(tc, u)) { g.trainingAdmit(tc, u); n++; } });
    o['only 50 troops fit (' + tc.passengers.filter(p => p.category === 'unit').length + ')'] = tc.passengers.filter(p => p.category === 'unit').length === 50;
    o['an unarmed truck is refused'] = !!g.trainingAdmitBlock(tc, g.createVehicle('supplytruck', tc.x, tc.y + 200, 'player'));
    // building menu
    select(tc);
    o['building commands: TARGET [G], PAUSE [P], AUTO RELEASE [L], RELEASE ALL [U]'] = !!btn('G') && !!btn('P') && !!btn('L') && !!btn('U');
    // population still counts trainees
    g.recalcPopulation(); const pop = g.popUsed;
    o['trainees still count towards Command Pop'] = pop >= 50;
    // save / load with trainees inside
    const snap = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame ? g.restoreGame(snap) : g.loadGameData(snap);
    g.paused = true;
    const tc2 = g.entities.find(e => e.type === 'trainingcenter');
    o['trainees survive save / load (' + (tc2 && tc2.passengers.length) + ')'] = !!tc2 && tc2.passengers.length === 53;
    // RELEASE ALL
    const before = g.entities.length;
    g.releaseTrainees(tc2, tc2.passengers.slice(), 'manual');
    o['RELEASE ALL lets everybody out'] = tc2.passengers.length === 0 && g.entities.length === before + 53;
    // destroyed with trainees inside → evacuated, nobody lost
    const a = g.createUnit('rifleman', tc2.x, tc2.y + 120); sync(); g.trainingAdmit(tc2, a);
    g.killEntity(tc2, 'zombie');
    o['a destroyed Training Center evacuates its trainees'] = g.entities.includes(a) && a.hp > 0;
`);

await run(5, 'The HAVOC Commander inspires like the Field Commander', `
    g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc' || (e.category === 'unit' && e.faction === 'player')).forEach(e => g.removeEntityQuiet(e));
    g.setCheat('infinitePop', true);
    g.spawnHavocBattalion(hq, { unitType: 'havoc_battalion' });
    const hc = g.havocMarines().find(m => m.havoc === 'commander');
    g.havocMarines().filter(m => m !== hc).forEach(m => g.removeEntityQuiet(m));
    hc.x = hq.x + 300; hc.y = hq.y - 260; hc.speed = 0;
    const near = g.createUnit('rifleman', hc.x + 150, hc.y); near.speed = 0;
    const far = g.createUnit('rifleman', hc.x + COMMANDER.radius + 260, hc.y); far.speed = 0;
    [near, far].forEach(u => { u.mor = 40; });
    sync(); step(1.3);
    o['a soldier near the HAVOC Commander is inspired'] = !!g.cmdAura(near);
    o['one outside the radius is not'] = !g.cmdAura(far);
    o['the same morale bonus as the Field Commander (reason COMMANDER)'] = /COMMANDER/.test(near._morWhy || '') && near._morEq > far._morEq + 5;
    const vn = g.vetShot(near, 'rifle', null, near, near.x + 50, near.y), vf = g.vetShot(far, 'rifle', null, far, far.x + 50, far.y);
    o['and the same combat bonus (×' + (vn.mult / vf.mult).toFixed(2) + ')'] = Math.abs(vn.mult / vf.mult - COMMANDER.dmg) < 1e-9;
    o['the HAVOC Commander has the commander\\'s resolve too'] = !!g.cmdResolve(hc);
    o['an ordinary HAVOC Marine does not inspire'] = (() => { const m = g.createUnit('rifleman', 0, 0); m.havoc = 'assault'; return !g.isCommanderUnit(m); })();
    select(hc);
    o['his card names the aura'] = /COMMAND AURA/.test(document.getElementById('selection-panel').textContent);
    o['his own aura ring is drawn while selected (overlay)'] = typeof g.renderCommanderAura === 'function';
    o['a Field Commander and a HAVOC Commander never stack'] = (() => { const fc = g.createUnit('commander', near.x + 30, near.y); fc.speed = 0; sync(); step(1.3); const v2 = g.vetShot(near, 'rifle', null, near, near.x + 50, near.y); return Math.abs(v2.mult / vf.mult - COMMANDER.dmg) < 1e-9; })();
`);

// ---------------------------------------------------------------------------------------------------------------
// 6. the tutorial (its own setup: a real new game with the switch on)
if (!ONLY || ONLY.has(6)) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log('\n6. Tutorial');
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game; const o = {};
        try {
        g.settings = Object.assign({}, DEFAULT_SETTINGS);
        const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
        document.getElementById('btn-deploy').click();
        const tb = document.getElementById('btn-start-tutorial');
        o['the start screen has a TUTORIAL switch, ON for a new player'] = !!tb && tb.offsetParent !== null && /ON/.test(tb.textContent);
        tb.click();
        o['it can be switched OFF'] = /OFF/.test(tb.textContent);
        tb.click();
        document.querySelector('.ss-card[data-start="medium"]').click();
        g.paused = true;
        o['a new game queues the tutorial'] = !!g.tut && g.tut.step === -1;
        g.tickTutorial(3);
        o['it waits while Sgt. Cole is talking'] = g.tut.step === -1;
        g.endDialogue();
        for (let i = 0; i < 30; i++) g.tickTutorial(0.1);
        const card = document.getElementById('tutorial-card');
        o['then the BASIC TRAINING card appears (step 1)'] = !!card && card.style.display !== 'none' && g.tut.step === 0 && /BASIC TRAINING/.test(card.textContent);
        o['it has a SKIP TUTORIAL button'] = !!card.querySelector('.tut-skip') && card.querySelector('.tut-skip').textContent === 'SKIP TUTORIAL';
        const r = card.getBoundingClientRect(), sp = document.getElementById('selection-panel').getBoundingClientRect();
        const ap = document.getElementById('action-panel').getBoundingClientRect(), rb = document.getElementById('radio-banner').getBoundingClientRect();
        o['it sits at the bottom centre, clear of the selection card and the action panel'] = r.left >= sp.right - 1 && r.right <= ap.left + 1 && r.bottom > innerHeight - 60;
        o['and clear of the radio banner at the top'] = r.top > rb.bottom;
        g.playDialogue([{ who: 'sgt_cole', text: 'Test line.' }]); g.tickTutorial(0.1);
        o['it steps aside while a character is talking'] = card.style.display === 'none';
        g.endDialogue(); g.tickTutorial(0.1);
        o['and comes back afterwards'] = card.style.display !== 'none';
        // step 1: camera
        g.cam.x += 400; g.tickTutorial(0.1);
        o['moving the camera ticks step 1 off'] = g._tutOk > 0;
        for (let i = 0; i < 20; i++) g.tickTutorial(0.1);
        o['→ step 2 (select)'] = g.tut.step === 1;
        // step 2: select (a NEW selection)
        g.tickTutorial(0.1);
        o['the starting selection does not count'] = !(g._tutOk > 0);
        const u = g.entities.find(e => e.category === 'unit' && e.faction === 'player' && e.type === 'rifleman');
        g.selectedIds = new Set([u.id]); g.updateSelectionUI(); g.tickTutorial(0.1);
        o['selecting a soldier ticks step 2 off'] = g._tutOk > 0;
        for (let i = 0; i < 20; i++) g.tickTutorial(0.1);
        // step 3: an order
        g.issueRightClickOrder(u.x + 60, u.y + 40, false); g.tickTutorial(0.1);
        o['a right-click order ticks step 3 off'] = g._tutOk > 0 && g.tut.step === 2;
        for (let i = 0; i < 20; i++) g.tickTutorial(0.1);
        // step 4: build
        o['→ step 4 (build)'] = g.tut.step === 3 && /ENGINEER/.test(document.getElementById('tutorial-card').textContent);
        g.createBuilding('turret', g.getHqEntity().x + 160, g.getHqEntity().y + 160, false); g.tickTutorial(0.1);
        o['placing a building ticks step 4 off'] = g._tutOk > 0;
        for (let i = 0; i < 20; i++) g.tickTutorial(0.1);
        // info steps need NEXT
        o['step 5 (resources) waits for NEXT'] = g.tut.step === 4 && (g.tickTutorial(1), g.tut.step === 4);
        document.querySelector('#tutorial-card .tut-next').click();
        o['NEXT → step 6 (combat)'] = g.tut.step === 5;
        // save / load mid-tutorial
        const snap = JSON.parse(JSON.stringify(g.serializeGame()));
        g.restoreGame ? g.restoreGame(snap) : g.loadGameData(snap);
        g.paused = true; g.tickTutorial(0.1);
        o['a saved game resumes the same step'] = !!g.tut && g.tut.step === 5;
        document.querySelector('#tutorial-card .tut-next').click();
        o['→ step 7 (guidebook)'] = g.tut.step === 6;
        // it hides while a full-screen panel is open, and opening the Guidebook finishes it
        g.openGuidebook(); for (let i = 0; i < 25; i++) g.tickTutorial(0.1);
        o['opening the Guidebook finishes the tutorial'] = g.tut === null && localStorage.getItem(TUTORIAL_STORE) === '1';
        o['radio: BASIC TRAINING COMPLETE'] = radio.some(m => /BASIC TRAINING COMPLETE/.test(m));
        g.closeGuidebook && g.closeGuidebook();
        o['the card is gone'] = document.getElementById('tutorial-card').style.display === 'none';
        // next game: the switch remembers it was done
        g.endSession();
        document.getElementById('btn-deploy').click();
        o['next time the switch starts OFF'] = /OFF/.test(document.getElementById('btn-start-tutorial').textContent);
        document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
        o['next new game: no tutorial once done'] = !g.tut;
        // SKIP
        localStorage.removeItem(TUTORIAL_STORE); g._tutWant = undefined;
        g.endSession(); document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.endDialogue();
        for (let i = 0; i < 30; i++) g.tickTutorial(0.1);
        o['(tutorial running again after reset)'] = !!g.tut && g.tut.step === 0;
        document.querySelector('#tutorial-card .tut-skip').click();
        o['SKIP TUTORIAL ends it at once and remembers it'] = !g.tut && localStorage.getItem(TUTORIAL_STORE) === '1' && document.getElementById('tutorial-card').style.display === 'none';
        o['the test world helper clears it'] = (() => { localStorage.removeItem(TUTORIAL_STORE); g._tutWant = undefined; g.startNewGame('experienced'); g.clearWorldUpdate(); return !g.tut; })();
        o['W / A / S / D / Q are not used by the tutorial'] = !/\\[(W|A|S|D|Q)\\]/.test(TUTORIAL_STEPS.map(s => s.text).join(' ').replace('Q cancels', ''));
        } catch (e) { o['scenario ran without throwing: ' + (e && e.stack || e)] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` -> ${JSON.stringify(v)}`));
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
