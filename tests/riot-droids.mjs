// owner request (V15): formation spacing, Riot Shield Battalion & shield wall (+ fatigue, two modes), Droid Patrol Station
//   run:  node tests/riot-droids.mjs   (after npm run build; part of npm test)   RD_ONLY=2,5 runs some sections   SHOTS=1 writes dist/shot_rd_*.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const ONLY = process.env.RD_ONLY ? new Set(process.env.RD_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0, sec = 0;

// the sections do not depend on each other: they run side by side, a few pages at a time, and report in order
const jobs = [];
const run = (name, body, shot) => { const n = ++sec; if (!ONLY || ONLY.has(n)) jobs.push(() => section(n, name, body, shot)); };
async function section(sec, name, body, shot) {
    const out = [], check = (ok, msg) => { out.push(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    out.push(`\n${sec}. ${name}`);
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
    return out.join('\n');
}


run('Formation spacing', `
    const p = open(18, 12), us = [];
    for (let i = 0; i < 12; i++) us.push(g.createUnit('rifleman', (p.c + 4) * T + (i % 6) * 26, (p.r + 9) * T + Math.floor(i / 6) * 26));
    sync(); select(...us);
    const X = (p.c + 9) * T, Y = (p.r + 5) * T;
    const near = (l) => { let m = 1e9; l.forEach((a, i) => l.forEach((b, k) => { if (k > i) m = Math.min(m, Math.hypot(a.x - b.x, a.y - b.y)); })); return m; };
    o['the bar shows NORMAL'] = document.getElementById('form-spacing-val').textContent === 'NORMAL';
    const s0 = g.computeFormationPositions(us, X, Y, -Math.PI / 2);
    o['normal line: 28 px, as before'] = Math.abs(near(s0) - 28) < 0.01 || near(s0);
    g.issueFormationMove(us, X, Y, false, -Math.PI / 2); step(9);
    const w0 = near(us);
    for (let i = 0; i < 3; i++) document.getElementById('btn-form-closer').click();
    o['three clicks on − = touching'] = document.getElementById('form-spacing-val').textContent === 'TOUCHING' && document.getElementById('btn-form-closer').disabled;
    o['the troops standing there close up at once'] = us.some(u => u.state === 'move' || u.formSlot);
    step(9);
    const w1 = near(us), nn = us.map(u => Math.min(...us.filter(v => v !== u).map(v => Math.hypot(u.x - v.x, u.y - v.y))));
    o['shoulder to shoulder: 15 px'] = w1 > 13 && Math.max(...nn) < 17 || [w0, w1, Math.max(...nn)];
    for (const f of ['wedge', 'perimeter']) { g.setFormation(f); const q = near(g.computeFormationPositions(us, X, Y, 0)); o[f + ' closes up too'] = q >= 13 && q < 20 || q; }
    g.setFormation('line');
    const veh = [g.createVehicle('mrap', X, Y + 90), g.createVehicle('mrap', X + 60, Y + 90)]; sync();
    const mix = [...us, ...veh], sm = g.computeFormationPositions(mix, X, Y, -Math.PI / 2);
    o['vehicles keep their room'] = Math.hypot(sm[12].x - sm[13].x, sm[12].y - sm[13].y) >= 24;
    g.assignControlGroup(3); g.setFormSpacing(5);
    o['a squad remembers its spacing'] = g.groupSpc[3] === 5;
    select(...us.slice(0, 5)); o['others keep theirs'] = g.formSpacingIdx() === 0 || g.formSpacingIdx();
    o['save / load'] = saveLoad() && g.groupSpc[3] === 5 && g.formSpc === 0 || [g.groupSpc, g.formSpc];
`, 'shot_rd_spacing.png');

run('Riot Shield Battalion: deploys as a 10 + 10 wall, marches as one block', `
    g.scrap = 3000; g.fuel = 1200; g.createBuilding('armory', hq.x - 160, hq.y + 10, true);
    const b = g.createBuilding('battalionhq', hq.x + 180, hq.y - 100, true); g.resMarkDirty(); sync();
    g.popMax = 200; g.recalcPopulation = () => {}; select(b);
    const bt = btn('G'); o['Battalion HQ offers it'] = !!bt && /RIOT/.test(bt.textContent);
    bt.click(); o['queued and paid'] = b.queue.length === 1 && g.scrap <= 705 || [b.queue.length, g.scrap];
    g.flushProductionQueue(b); sync();
    const m = g.entities.filter(e => e.type === 'riot'), w = g.shieldWalls[0];
    o['20 troopers in one wall'] = m.length === 20 && m.every(u => u.sw === w.id) || m.length;
    const dep = m.map(u => (u.x - w.x) * Math.cos(w.facing) + (u.y - w.y) * Math.sin(w.facing));
    o['10 in front, 10 behind'] = dep.filter(d => d > -7).length === 10 && dep.filter(d => d <= -7 && d > -22).length === 10 || dep.map(Math.round);
    const nn = () => Math.max(...m.filter(u => !u._removed).map(u => Math.min(...m.filter(v => v !== u && !v._removed).map(v => Math.hypot(u.x - v.x, u.y - v.y)))));
    o['shoulder to shoulder'] = nn() < 16 || nn();
    o['its own squad'] = Object.values(g.controlGroups).some(l => l.length === 20);
    select(...m); o['the formation bar knows the wall'] = g.currentFormationKey() === 'shieldwall';
    const p = open(12, 8), X = (p.c + 6) * T, Y = (p.r + 4) * T;
    g.issueRightClickOrder(X, Y, false); step(Math.min(40, 8 + Math.hypot(w.x - m[0].x, w.y - m[0].y) / 50));
    o['after a march still one tight block'] = nn() < 17 && m.every(u => u.sw === w.id && u.state === 'idle') || [nn(), m.filter(u => u.state !== 'idle').length];
    o['everybody faces the front'] = m.every(u => g.angleDiff(u.angle, w.facing) < 0.2);
    const lost = m.slice(0, 3); lost.forEach(u => g.killEntity(u, 'merc')); step(5);
    const live = m.filter(u => !u._removed);
    o['losses: the ranks close up'] = nn() < 17 && live.length === 17 || nn();
    o['save / load keeps the wall'] = saveLoad() && g.shieldWalls.length === 1 && g.shieldWallMembers(g.shieldWalls[0]).length === 17;
`, 'shot_rd_wall.png');

run('Shield wall against the infected', `
    const p = open(12, 10), X = (p.c + 6) * T, Y = (p.r + 6) * T, up = -Math.PI / 2;
    const m = []; for (let i = 0; i < 20; i++) m.push(g.createUnit('riot', X + (i % 10) * 15 - 68, Y + Math.floor(i / 10) * 15));
    m.forEach(u => u.angle = up); sync(); const w = g.formShieldWall(m); step(3);
    m.forEach(u => { u.damage = 0; });
    const hp = m.map(u => u.hp), zs = [];
    for (let i = 0; i < 24; i++) { const z = g.createZombie(i % 3 ? 'walker' : 'runner', w.x - 55 + (i % 8) * 16, w.y - 60 - Math.floor(i / 8) * 18, false); z.hp = z.maxHp = 1e6; z.targetId = m[i % 10].id; z.alerted = true; zs.push(z); }
    sync(); let leaked = 0, close = 1e9;
    for (let i = 0; i < 240; i++) { g.updateSimulation(0.05);
        for (const z of zs) { const dx = z.x - w.x, dy = z.y - w.y; if (dy > 2 && Math.abs(dx) < 60) leaked++; for (const u of m) close = Math.min(close, Math.hypot(z.x - u.x, z.y - u.y)); } }
    o['the infected reached the shields'] = zs.filter(z => Math.hypot(z.x - w.x, z.y - w.y) < 110).length > 10 || zs.map(z => Math.round(z.y - w.y));
    o['nobody leaked through the wall in 12 s'] = leaked === 0 || leaked;
    o['kept off by the shields'] = close > 12 || close;
    o['still 20 troopers, none infected'] = m.every(u => !u._removed && !u.infected);
    zs.forEach(z => g.removeEntityQuiet(z)); sync();
    const u = m[4], z = g.createZombie('walker', u.x, u.y - 20, false), h0 = u.hp;
    g._hitFrom = z; g.damageEntity(u, 30, 'zombie'); const f = u.hp; z.y = u.y + 20; g.damageEntity(u, 30, 'zombie'); g._hitFrom = null;
    o['front: no damage, back: full damage'] = f === h0 && u.hp < h0 - 20 || [h0, f, u.hp];
    g.removeEntityQuiet(z); g.setRiotMode(m, 'baton'); m.forEach(v => { v.damage = 26; v.hp = v.maxHp; });
    const k0 = g.kills, zz = []; for (let i = 0; i < 12; i++) zz.push(g.createZombie('walker', w.x - 50 + i * 9, w.y - 45, false)); sync(); step(10);
    o['spiked batons kill what comes to the wall'] = zz.filter(q => q._removed).length >= 10 || zz.filter(q => q._removed).length;
`, 'shot_rd_fight.png');

run('Adding troops to a shield wall', `
    const p = open(14, 10), X = (p.c + 7) * T, Y = (p.r + 5) * T;
    const mk = (n, t, x, y) => Array.from({ length: n }, (_, i) => g.createUnit(t, x + (i % 5) * 24, y + Math.floor(i / 5) * 24));
    const m = mk(10, 'riot', X - 60, Y); sync(); select(...m); btn('G').click(); step(4);
    const w = g.shieldWalls[0], nn = (l) => Math.max(...l.map(u => Math.min(...l.filter(v => v !== u).map(v => Math.hypot(u.x - v.x, u.y - v.y)))));
    const add = mk(5, 'riot', X - 60, Y + 120); sync(); select(...add);
    g.issueRightClickOrder(m[0].x, m[0].y, false); step(7);
    o['right-click on the wall joins it'] = add.every(u => u.sw === w.id) && nn([...m, ...add]) < 17 || nn([...m, ...add]);
    const rf = mk(4, 'rifleman', X + 30, Y + 130); sync(); select(...rf); const jb = btn('N'); o['JOIN WALL button'] = !!jb; jb.click(); step(8);
    const fd = (u) => (u.x - w.x) * Math.cos(w.facing) + (u.y - w.y) * Math.sin(w.facing);
    o['riflemen line up behind the shields'] = Math.max(...rf.map(fd)) < Math.min(...[...m, ...add].map(fd)) || [rf.map(fd), Math.min(...m.map(fd))];
    const more = mk(3, 'riot', X - 80, Y + 130); sync(); select(...m, ...add, ...rf); btn('T').click();
    o['ADD TROOPS mode'] = g.targetingMode === 'wall_add';
    g.executeTargetingClick(X - 60, Y + 130); o['the circle takes them, the mode stays on'] = more.every(u => u.sw === w.id) && g.targetingMode === 'wall_add';
    g.cancelActiveAction(); o['Q ends it'] = g.targetingMode === null;
    btn('F').click(); o['RANKS 3'] = w.ranks === 3; step(8);
    o['still tight'] = nn(g.shieldWallMembers(w).filter(u => u.type === 'riot')) < 18 || nn(g.shieldWallMembers(w));
    btn('K').click(); const nu = g.createUnit('riot', X, Y + 130); sync(); o['AUTO JOIN takes a new trooper'] = g.riotTrained(nu) && nu.sw === w.id;
    select(...m, ...add, ...rf, ...more, nu); g.setFormation('wedge'); o['another formation breaks the wall up'] = m.every(u => !u.sw);
`);
const DROID = `
    const quiet = () => { g.updateResourceProducer = () => {}; g.depositIncome = () => {}; };
    const station = (x, y) => { const b = g.createBuilding('droidstation', x, y, true); sync(); g.buildNavGrid(true); g.resMarkDirty(); return b; };
    const rich = () => { g.infiniteResources = true; };
    const zone = (b, c, r, w, h) => { g.setDeliveryZone(b, { x1: c * T, y1: r * T, x2: (c + w) * T, y2: (r + h) * T }, true); return b.zone; };
    const run2 = (s, f) => { for (let i = 0; i < s * 20; i++) { g.updateSimulation(0.05); if (f) f(i); } };
    const near = open(5, 5), bx = (near.c + 2) * T, by = (near.r + 2) * T;
`;
run('Droid station: research, building, control screen', DROID + `
    quiet(); const eng = g.createUnit('engineer', bx, by + 90); sync(); select(eng);
    const b1 = document.querySelector('.cmd-btn[data-hotkey="\`"]'); o['engineer menu: DROID STATION, locked before the research'] = !!b1 && b1.classList.contains('disabled');
    o['no duplicate hotkeys'] = (() => { const k = [...document.querySelectorAll('.cmd-btn[data-hotkey]')].map(e => e.dataset.hotkey); return new Set(k).size === k.length || k; })();
    if (!g.hasCompletedBuilding('armory')) g.createBuilding('armory', bx - 200, by, true); sync();
    g.scrap = 3000; g.fuel = 1200; g.buyTech('droids'); o['researched for 1500 / 600'] = !!g.upgrades.droids && g.scrap === 1500 && g.fuel === 600 || [g.scrap, g.fuel];
    select(eng); o['unlocked'] = !document.querySelector('.cmd-btn[data-hotkey="\`"]').classList.contains('disabled');
    const b = station(bx, by); select(b);
    o['station buttons'] = ['G', 'Z', 'H', 'B', 'F'].every(k => btn(k)) && !btn('E');
    btn('G').click(); const M = document.getElementById('droid-modal'), ck = (s) => { const e = M.querySelector(s); if (e) e.click(); return !!e; };
    o['DROID CONTROL opens'] = g.droidOpen && M.style.display === 'flex';
    for (let i = 0; i < 6; i++) ck('[data-act="inc"][data-k="0"]'); for (let i = 0; i < 6; i++) ck('[data-act="inc"][data-k="2"]');
    o['at most 10 in total'] = b.drp.want.join() === '6,0,4' || b.drp.want;
    o['+ is locked at 10'] = [...M.querySelectorAll('[data-act="inc"]')].every(e => e.disabled);
    ck('[data-v="pairs"]'); ck('[data-v="random"]'); ck('[data-v="chase"]'); ck('[data-act="flag"][data-k="auto"]');
    o['behaviour choices'] = b.drp.move === 'pairs' && b.drp.route === 'random' && b.drp.contact === 'chase' && b.drp.auto === false;
    g.cancelActiveAction(); o['Q closes it, the selection stays'] = !g.droidOpen && g.selectedIds.has(b.id);
    btn('G').click(); ck('[data-act="zone"]'); o['DRAW THE AREA starts the zone tool'] = !g.droidOpen && g.targetingMode === 'zone';
    g.zoneDrag = { x1: bx + 100, y1: by, x2: bx + 400, y2: by + 200 }; g.commitZoneDrag(false); o['area set'] = !!b.zone && g.targetingMode === null;
    select(b); btn('E').click(); const z = b.zone; g.zoneDrag = { x1: z.x1, y1: z.y2, x2: z.x1 + 96, y2: z.y2 + 128 }; g.commitZoneDrag(false);
    o['ADD TO AREA, mode stays on'] = g.zoneRects(b.zone).length === 2 && g.targetingMode === 'zone';
    g.zoneDrag = { x1: z.x2 + 400, y1: z.y1, x2: z.x2 + 500, y2: z.y2 }; g.commitZoneDrag(false); o['a separate rectangle is refused'] = g.zoneRects(b.zone).length === 2;
    g.cancelActiveAction(); const pl = g.droidPlan(b); o['routes for a shaped area'] = pl.sweep.length > 3 && pl.edge.length > 3 && [...pl.sweep, ...pl.edge].every(p => g.inZone(b.zone, p.x, p.y)) || [pl.sweep.length, pl.edge.length];
    btn('G').click();
`, 'shot_rd_control.png');
run('Droid production, patrol, rejoin', DROID + `
    quiet(); g.upgrades.droids = true; const b = station(bx, by); zone(b, near.c - 2, near.r - 9, 12, 7); const s0 = g.scrap = 2000, f0 = g.fuel = 1000, pop = g.popUsed;
    g.setDroidCount(b, 0, 2); g.setDroidCount(b, 1, 1); g.setDroidCount(b, 2, 1); step(1);
    o['the first droid is paid when it starts'] = g.scrap === s0 - 90 && g.fuel === f0 - 30 || [g.scrap, g.fuel];
    run2(20); o['a group waits until it is complete'] = g.droidsOf(b).length >= 1 && g.droidsOf(b).every(d => !d.joined);
    run2(50); const l = g.droidsOf(b), by1 = l.map(d => d.lvl).sort().join();
    o['4 droids built one by one, exact price'] = by1 === '1,1,2,3' && g.scrap === s0 - 90 * 2 - 200 - 420 && g.fuel === f0 - 60 - 80 - 190 || [by1, g.scrap, g.fuel];
    g.recalcPopulation(); o['no Command Pop'] = g.popUsed === pop;
    o['higher level = stronger'] = (() => { const h = (v) => l.find(d => d.lvl === v), q = (d) => d.damage / d.fireRate; return h(1).hp > UNIT_DEFS.rifleman.hp && h(2).maxHp > h(1).maxHp && h(3).maxHp > h(2).maxHp && q(h(2)) > q(h(1)) && q(h(3)) > q(h(2)); })();
    const pts = new Set(); let spread = 0, out = 0; run2(20);
    run2(40, i => { if (i % 10) return; for (const d of l) { pts.add(Math.round(d.x / 90) + ',' + Math.round(d.y / 90)); if (!g.inZone(b.zone, d.x, d.y)) out++; } spread = Math.max(spread, ...l.map(d => Math.hypot(d.x - l[0].x, d.y - l[0].y))); });
    o['they walk around inside the area'] = pts.size >= 6 && out < 25 || [pts.size, out];
    o['TOGETHER keeps the group close'] = spread < 170 || spread;
    select(l[0]); o['a droid takes no orders'] = g.getSelectedMobileForces().length === 0 && !!btn('T') && !btn('X'); btn('T').click(); o['SELECT STATION'] = g.selectedIds.has(b.id);
    const before = g.scrap, dead = l.find(d => d.lvl === 1); g.killEntity(dead, 'zombie');
    run2(45); o['a destroyed droid is replaced for its price and rejoins'] = g.droidsOf(b).length === 4 && g.scrap === before - 90 && g.droidsOf(b).every(d => d.joined) || [g.droidsOf(b).length, before - g.scrap, g.droidsOf(b).map(d => d.act)];
    g.setDroidOption(b, 'auto', false); g.killEntity(g.droidsOf(b)[0], 'zombie'); run2(20); o['REPLACE LOSSES off: nobody is built'] = g.droidsOf(b).length === 3 && !b.drp.job;
    select(b); o['REBUILD LOSSES enabled'] = !btn('B').classList.contains('disabled'); btn('B').click(); run2(32); o['... until REBUILD LOSSES'] = g.droidsOf(b).length === 4 || g.droidsOf(b).length;
    const w3 = g.droidsOf(b).find(d => d.lvl === 3); const s1 = g.scrap; g.setDroidCount(b, 2, 0); o['lower number: it is called back'] = w3.recall === true; run2(40); o['... and half refunded'] = w3._removed && g.scrap > s1 + 190 || [w3._removed, g.scrap - s1];
    const hurt = g.droidsOf(b).find(d => d.lvl === 2); hurt.hp = 60; run2(1); o['damaged: walks home'] = hurt.fix === true; run2(45); o['... is repaired and goes back'] = hurt.hp >= hurt.maxHp * 0.98 && !hurt.fix || [hurt.hp, hurt.act];
    const n = g.droidsOf(b).length; o['save / load'] = saveLoad() && (() => { const q = g.entities.find(e => e.type === 'droidstation'); run2(2); return g.droidsOf(q).length === n && q.drp.want.join() === '2,1,0' && !!q.zone; })();
    const q = g.entities.find(e => e.type === 'droidstation'); g.killEntity(q, 'zombie'); step(0.2); o['station destroyed: the droids shut down'] = !g.entities.some(e => e.category === 'droid');
`);
run('Droids in combat, movement styles, EMP', DROID + `
    rich(); g.cheats.instantProduction = true; g.upgrades.droids = true; const b = station(bx, by); zone(b, near.c - 2, near.r - 9, 14, 8);
    g.setDroidCount(b, 0, 2); g.setDroidCount(b, 1, 2); g.setDroidCount(b, 2, 2); run2(25);
    const l = g.droidsOf(b); o['six droids out'] = l.length === 6;
    const c = { x: l[0].x, y: l[0].y }, zs = []; for (let i = 0; i < 6; i++) zs.push(g.createZombie('walker', c.x + 120 + i * 8, c.y - 40 + i * 14, false)); sync();
    const barrels = new Set(); run2(10, () => l.forEach(d => { if (d.lvl === 3 && d.muzzleFlash > 0) barrels.add(d.barrel); }));
    o['they kill infected'] = zs.filter(z => z._removed).length >= 5 || zs.filter(z => z._removed).length;
    o['level 3 fires both guns'] = barrels.size === 2; 
    const z = g.createZombie('walker', l[0].x + 30, l[0].y, false); z.hp = z.maxHp = 1e6; sync(); const h0 = l.reduce((a, d) => a + d.hp, 0); run2(8); o['the infected attack them'] = l.reduce((a, d) => a + d.hp, 0) < h0; g.removeEntityQuiet(z);
    l.forEach(d => { d.hp = d.maxHp; d.fix = false; });
    g.setDroidOption(b, 'move', 'solo'); run2(25); o['INDIVIDUAL: six routes'] = b.drp.tm.length === 6 && Math.max(...l.map(d => Math.hypot(d.x - l[0].x, d.y - l[0].y))) > 120;
    g.setDroidOption(b, 'move', 'pairs'); run2(15); o['PAIRS: three teams'] = b.drp.tm.length === 3;
    for (const r of ['edge', 'random']) { g.setDroidOption(b, 'route', r); const p0 = l.map(d => [d.x, d.y]); run2(12); o['route ' + r + ' moves'] = l.some((d, i) => Math.hypot(d.x - p0[i][0], d.y - p0[i][1]) > 60); }
    o['EMP hits droids'] = g.empTargets().filter(e => e.category === 'droid').length === 6;
    l.forEach(d => { d.empUntil = g.elapsedTime + 6; }); run2(1); const p1 = l.map(d => d.x + d.y); run2(3); o['EMP: they stand still'] = l.every((d, i) => Math.abs(d.x + d.y - p1[i]) < 3); run2(8); o['... and restart'] = l.some((d, i) => Math.abs(d.x + d.y - p1[i]) > 20);
    g.setDroidOption(b, 'on', false); run2(35); o['HALT: back at the station'] = l.every(d => Math.hypot(d.x - b.x, d.y - b.y) < 190) || l.map(d => Math.round(Math.hypot(d.x - b.x, d.y - b.y)));
    zone(b, near.c + 200, near.r, 10, 8); g.setDroidOption(b, 'on', true); run2(5); o['an unreachable area does not break anything'] = l.every(d => isFinite(d.x));
    zone(b, near.c - 2, near.r - 9, 14, 8); g.setDroidOption(b, 'move', 'together'); g.setDroidOption(b, 'route', 'sweep'); run2(30); select(b); g.panCameraToWorld(l[0].x, l[0].y + 60); g.cam.zoom = 1.6; g.panCameraToWorld(l[0].x, l[0].y + 40);
`, 'shot_rd_droids.png');
run('Riot shield: fatigue, the two modes, experience', `
    const p = open(12, 10), X = (p.c + 6) * T, Y = (p.r + 5) * T, near = (a, b, e = 0.02) => Math.abs(a - b) <= e;
    const mk = (lv = 1, dx = 0) => { const u = g.createUnit('riot', X + dx, Y); u.angle = -Math.PI / 2; const v = g.vetOf(u); v.lv = lv; v.xp = VET_LEVELS[lv - 1].xp; g.vetSyncHp(u, true); return u; };
    const hit = (u, d, back) => { g._hitFrom = { x: u.x, y: u.y + (back ? 20 : -20) }; const h = u.hp; g.damageEntity(u, d, 'zombie'); g._hitFrom = null; return h - u.hp; };
    const u = mk(); sync();
    o['starts SHIELD ONLY, fresh'] = !u.riotMode && g.riotFatigue(u) === 0;
    const d1 = hit(u, 100); o['a block costs fatigue, no health'] = d1 === 0 && near(g.riotFatigue(u), 6) || [d1, g.riotFatigue(u)];
    o['blocking earns experience'] = near(g.vetOf(u).xp, 3) || g.vetOf(u).xp;
    const f0 = g.riotFatigue(u); g.elapsedTime += 9.9; o['no rest during the first 10 s'] = g.riotFatigue(u) === f0; g.elapsedTime += 1.1; o['then it falls slowly (2.5 per s)'] = near(g.riotFatigue(u), f0 - 2.5, 0.1) || g.riotFatigue(u);
    hit(u, 1); const f1 = g.riotFatigue(u); g.elapsedTime += 5; hit(u, 1); g.elapsedTime += 6; o['a new blow starts the 10 s again'] = g.riotFatigue(u) >= f1;
    u.ftg = 59; u.ftgAt = g.elapsedTime; o['below the limit: still nothing gets through'] = hit(u, 10) === 0;
    u.ftg = 61; u.ftgAt = g.elapsedTime; const a = hit(u, 10); u.ftg = 100; const b = hit(u, 10); o['above it he takes damage, more the more tired he is'] = a > 2.9 && a < 4 && near(b, 8) || [a, b];
    const h = mk(7, 60); sync(); const hs = g.riotStats(h), rs = g.riotStats(u);
    o['a Hero has better numbers everywhere'] = hs.at > rs.at && hs.gain < rs.gain && hs.fall > rs.fall && hs.delay < rs.delay && hs.leak < rs.leak && hs.leakFull < rs.leakFull;
    h.ftg = 70; h.ftgAt = g.elapsedTime; o['70 fatigue does not bother a Hero'] = hit(h, 10) === 0;
    const foe = (x) => { const z = g.createZombie('walker', X + x, Y - 20, false); z.hp = z.maxHp = 1e6; z.damage = 0; return z; };
    const z = foe(0); u.ftg = 0; u.hp = u.maxHp; g.elapsedTime += 2; sync(); step(3); o['SHIELD ONLY does not attack'] = z.hp === 1e6;
    select(u); o['no duplicate hotkeys'] = (() => { const k = [...document.querySelectorAll('.cmd-btn[data-hotkey]')].map(e => e.dataset.hotkey); return new Set(k).size === k.length || k; })();
    o['MODE button'] = /SHIELD/.test(btn('M').textContent); btn('M').click(); o['one click: SHIELD & BATON'] = u.riotMode === 'baton' && /BATON/.test(btn('M').textContent);
    o['its own sprite'] = g.getUnitSpriteKey(u) === 'unit_riot_baton' && SpriteBank.unit_riot_baton_body && SpriteBank.unit_riot_baton.toDataURL() !== SpriteBank.unit_riot.toDataURL() && SpriteBank.corpses.unit_riot_baton.length === 3;
    u.x = X; u.y = Y; z.x = X; z.y = Y - 22; sync(); const x0 = g.vetOf(u).xp; step(4); o['now he strikes and earns experience'] = z.hp < 1e6 && g.vetOf(u).xp > x0; g.removeEntityQuiet(z);
    u.angle = -Math.PI / 2; u.ftg = 0; u.hp = u.maxHp; const c = hit(u, 10), fb = g.riotFatigue(u); o['... but 30% gets through and he tires 60% faster'] = near(c, 3) && near(fb, 0.96) || [c, fb];
    const side = { x: u.x + 20, y: u.y - 8 }; const wide = g.riotBlocks(u, side); u.riotMode = 'shield'; o['... and covers less of his sides'] = !wide && g.riotBlocks(u, side);
    // a real fight: a lone recruit holds, tires, weakens; morale collapses only once he is exhausted
    g.settings.morale = true; g.removeEntityQuiet(h); u.ftg = 0; u.hp = u.maxHp = 1e5; g.vetOf(u).lv = 1; g.vetOf(u).xp = -1e6; delete u.mor; u.panic = null;
    const zs = [-16, 0, 16].map(foe); zs.forEach(q => { q.damage = 11; q.targetId = u.id; }); sync();
    let tFull = null; const hp0 = u.hp; for (let i = 0; i < 2400 && tFull === null; i++) { g.updateSimulation(0.05); if (g.riotTired(u) > 0) tFull = i / 20; }
    const lost0 = hp0 - u.hp, m0 = u.mor; o['three infected exhaust a Recruit in 20-60 s'] = tFull > 20 && tFull < 60 || tFull;
    o['hardly a scratch until then'] = lost0 < 60 || lost0;
    for (let i = 0; i < 200 && !u.panic; i++) g.updateSimulation(0.05);
    o['then health and morale go quickly'] = hp0 - u.hp > lost0 && (u.mor < m0 - 25 || !!u.panic) || [m0, u.mor, hp0 - u.hp];
    zs.forEach(q => g.removeEntityQuiet(q)); sync(); step(40); o['out of the fight he rests and recovers his nerve'] = !u.panic && g.riotFatigue(u) < 60 && u.mor > 45 || [g.riotFatigue(u), u.mor, u.panic];
    // walls: newcomers take over the mode; saved
    g.settings.morale = false; g.removeEntityQuiet(u); const m = []; for (let i = 0; i < 6; i++) m.push(mk(1, i * 16 - 40)); sync(); const w = g.formShieldWall(m); g.setRiotMode(m, 'baton'); const nu = mk(1, 90); sync(); g.joinShieldWall(w, [nu]);
    o['a newcomer takes over the mode of the wall'] = nu.riotMode === 'baton'; g.setRiotMode(m.slice(0, 3), 'shield'); select(...m); o['MIXED is shown'] = /MIXED/.test(btn('M').textContent);
    m[0].ftg = 40; m[0].ftgAt = g.elapsedTime; const id = m[0].id, id2 = m[5].id; o['save / load'] = saveLoad() && near(g.riotFatigue(g.getEntityById(id)), 40, 0.5) && g.getEntityById(id2).riotMode === 'baton';
    const s = g.shieldWallMembers(g.shieldWalls[0]); s.forEach((q, i) => { q.ftg = i * 16; q.ftgAt = g.elapsedTime; }); select(...s.slice(0, 1)); g.panCameraToWorld(X, Y); g.cam.zoom = 3; g.panCameraToWorld(X, Y);
`, 'shot_rd_modes.png');
run('Taking troops out of a shield wall', `
    const p = open(14, 12), X = (p.c + 7) * T, Y = (p.r + 4) * T, up = -Math.PI / 2, m = [];
    for (let i = 0; i < 12; i++) { const u = g.createUnit('riot', X + (i % 6) * 15 - 38, Y + Math.floor(i / 6) * 15); u.angle = up; m.push(u); }
    sync(); select(...m); const w = g.formShieldWall(m), mem = () => g.shieldWallMembers(w); step(4);
    const nn = (l) => Math.max(...l.map(u => Math.min(...l.filter(v => v !== u).map(v => Math.hypot(u.x - v.x, u.y - v.y)))));
    const sq = () => Object.values(g.controlGroups).find(l => l.includes(m[11].id) && l.length <= 12);
    const some = m.slice(1, 4); select(...some); o['part selected: LEAVE WALL'] = /LEAVE/.test(btn('L').textContent);
    o['no duplicate hotkeys'] = (() => { const k = [...document.querySelectorAll('.cmd-btn[data-hotkey]')].map(e => e.dataset.hotkey); return new Set(k).size === k.length || k; })();
    btn('L').click(); o['they are out, still selected, out of its squad'] = some.every(u => !u.sw && g.selectedIds.has(u.id) && !sq().includes(u.id)) && mem().length === 9 && sq().length === 9 || [mem().length, sq().length];
    step(8); o['the wall closes up'] = nn(mem()) < 17 && mem().every(u => u.state === 'idle') || nn(mem());
    o['they stand behind it'] = Math.min(...some.map(u => u.y)) > Math.max(...mem().map(u => u.y)) + 12 || [some.map(u => u.y - w.y), mem().map(u => u.y - w.y)];
    const at = mem().map(u => [u.x, u.y]); select(...some); g.issueRightClickOrder(X + 40, Y + 190, false); step(5); o['they take orders of their own, the wall stays'] = some.every(u => !u.sw) && mem().every((u, i) => Math.hypot(u.x - at[i][0], u.y - at[i][1]) < 4);
    select(...mem()); o['whole wall selected: REMOVE TROOPS'] = /REMOVE/.test(btn('L').textContent); btn('L').click(); o['click mode'] = g.targetingMode === 'wall_remove';
    const a = mem()[2]; g.executeTargetingClick(a.x, a.y); const b = mem()[5]; g.executeTargetingClick(b.x, b.y);
    o['one click = one soldier, the mode stays on'] = !a.sw && !b.sw && mem().length === 7 && g.targetingMode === 'wall_remove' && !g.selectedIds.has(a.id) || mem().length;
    g.executeTargetingClick(X, Y - 200); o['a click on the ground does nothing'] = mem().length === 7; g.mouseWorld = { x: b.x, y: b.y }; g.render();
    g.cancelActiveAction(); o['Q ends it, the wall stays selected'] = g.targetingMode === null && g.selectedIds.size === 7; step(6); o['tight again'] = nn(mem()) < 17;
    g.joinShieldWall(w, [a]); step(6); o['he can join again'] = a.sw === w.id && nn(mem()) < 17;
    g.leaveShieldWall(mem().slice(0, 7)); step(1); o['the last one alone is no wall'] = m.every(u => !u.sw) && g.shieldWalls.length === 0;
`);
run('Droids: walking pace, gates open for them', DROID + `
    rich(); g.cheats.instantProduction = true; g.upgrades.droids = true;
    // the station inside a closed ring of walls with one gate at the top
    const q = open(11, 18), c = q.c, r = q.r + 8; let gate = null;
    for (let x = 0; x < 11; x++) for (let y = 0; y < 10; y++) if (x === 0 || y === 0 || x === 10 || y === 9) { if (x === 5 && y === 0) gate = wall(c + x, r + y, 'gate'); else wall(c + x, r + y); }
    const b = station((c + 5) * T, (r + 5) * T); g.setDroidCount(b, 0, 2); g.setDroidCount(b, 1, 2); g.setDroidCount(b, 2, 2); step(8);
    const l = g.droidsOf(b); o['six droids inside the ring'] = l.length === 6 && l.every(d => d.y > r * T + 32);
    o['a droid waits beside the gate'] = l.some(d => Math.hypot(d.x - gate.x, d.y - gate.y) < 56); gate.manualGateState = 'closed'; step(1); o['a gate closed by hand stays shut for them'] = !gate.isOpen; gate.manualGateState = null;
    zone(b, c + 1, q.r, 9, 5); let opened = false, all = null, hi = 0; for (let i = 0; i < 1200 && all === null; i++) { const y = l.map(d => [d.x, d.y]); g.updateSimulation(0.05); opened = opened || gate.isOpen; hi = Math.max(hi, ...l.map((d, k) => Math.hypot(d.x - y[k][0], d.y - y[k][1]) / 0.05)); if (l.every(d => g.inZone(b.zone, d.x, d.y))) all = i / 20; }
    o['the gate opens by itself for them'] = opened; o['all through and in the area within 20 s'] = all !== null && all < 20 || all;
    o['they walk like soldiers'] = hi > 80 || hi; step(4); o['the gate closes behind them'] = !gate.isOpen;
    g.setDroidOption(b, 'on', false); let back = null; for (let i = 0; i < 1200 && back === null; i++) { g.updateSimulation(0.05); if (l.every(d => d.y > r * T + 32)) back = i / 20; } o['and it lets them back in'] = back !== null && back < 25 || back;
    step(8); const p0 = l.map(d => [d.x, d.y]); step(2); o['standing droids stand still'] = l.every((d, i) => Math.hypot(d.x - p0[i][0], d.y - p0[i][1]) < 6);
    for (const dt of [1 / 60]) { const d = l[0]; g.setDroidOption(b, 'on', true); let v = 0; for (let i = 0; i < 180; i++) { g.updateSimulation(dt); v = Math.max(v, Math.hypot(d.vx || 0, d.vy || 0)); } o['full pace at 60 frames per second too'] = v > 80 || v; }
`);
const res = new Array(jobs.length); let at = 0;
await Promise.all([0, 1, 2, 3].map(async () => { while (at < jobs.length) { const i = at++; res[i] = await jobs[i](); } }));
console.log(res.join('\n'));
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll riot shield / droid / formation spacing checks passed');
process.exit(failed ? 1 : 0);
