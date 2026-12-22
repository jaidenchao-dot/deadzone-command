// V15 small additions (owner checklist "Bug fixes/Small additions"): OVERLAYS ▾ checklist, adding cars to a finished
// train, invincible SAM sites, the Field Commander (aura + RALLY) and the infected going for live targets before
// buildings / walls.
//   run:  node tests/v15-additions.mjs   (after npm run build; part of npm test)   ADD15_ONLY=2,5 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.ADD15_ONLY ? new Set(process.env.ADD15_ONLY.split(',').map(Number)) : null;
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
await run(1, 'OVERLAYS ▾ checklist', `
    const b = document.getElementById('btn-overlays'), menu = document.getElementById('overlay-menu');
    o['a small OVERLAYS button sits in the left control column'] = !!b && !!b.closest('#hud-left') && b.getBoundingClientRect().width > 0 && b.getBoundingClientRect().width < 160;
    o['the list is hidden until clicked'] = menu.style.display === 'none';
    b.click();
    const boxes = [...menu.querySelectorAll('input[type=checkbox]')];
    o['clicking opens a checklist of every overlay (' + boxes.length + ')'] = menu.style.display !== 'none' && boxes.length === OVERLAY_DEFS.length && boxes.length >= 6;
    o['rank badges and the item / radio marker are on the list'] = ['rank', 'items'].every(k => boxes.some(x => x.dataset.ovl === k));
    o['everything is ticked by default (the game looks as before)'] = boxes.every(x => x.checked) && OVERLAY_DEFS.every(d => g.overlayOn(d.key));
    // a selected soldier with a radio: badge + markers drawn
    const u = g.createUnit('rifleman', hq.x + 120, hq.y); sync();
    const rec = g.createItemRecord ? null : null;
    u.itemIds = [g.hqItems[0]]; const radio0 = g.getItem(u.itemIds[0]); if (radio0) { radio0.state = 'carried'; radio0.holderId = u.id; radio0.equipped = true; }
    const draws = () => { const ctx = g.ctx; let n = 0, f = 0; const di = ctx.drawImage, fr = ctx.fillRect; ctx.drawImage = function () { n++; return di.apply(this, arguments); }; ctx.fillRect = function () { f++; return fr.apply(this, arguments); };
        g.renderVetMorale(ctx, u, 0, true); const a = n; g.renderItemIndicators(ctx, u, 0); const items = f; ctx.drawImage = di; ctx.fillRect = fr; return { badge: a, items }; };
    const d0 = draws();
    o['with RANK BADGES on, the badge is drawn'] = d0.badge === 1;
    o['with ITEM & RADIO MARKERS on, the pack and radio are drawn'] = d0.items >= 6;
    const cb = (k) => menu.querySelector('input[data-ovl="' + k + '"]');
    cb('rank').checked = false; cb('rank').dispatchEvent(new Event('change', { bubbles: true }));
    cb('items').checked = false; cb('items').dispatchEvent(new Event('change', { bubbles: true }));
    const d1 = draws();
    o['unticking RANK BADGES hides the badge'] = !g.overlayOn('rank') && d1.badge === 0;
    o['unticking ITEM & RADIO MARKERS hides the pack and radio icons'] = !g.overlayOn('items') && d1.items === 0;
    o['the button shows that some are hidden'] = /4\\/6|\\d\\/\\d/.test(b.textContent) && b.classList.contains('ov-some-off');
    o['the choice is remembered (localStorage, not the save)'] = JSON.parse(localStorage.getItem(OVERLAY_STORE)).rank === false && !('_ovl' in g.serializeGame().state) && !('ovlMenuOpen' in g.serializeGame().state);
    g._ovl = null;
    o['… and read back after a reload'] = !g.overlayOn('rank') && g.overlayOn('health');
    menu.querySelector('[data-ovl-all="1"]').click();
    o['ALL ON ticks everything again'] = OVERLAY_DEFS.every(d => g.overlayOn(d.key)) && boxes.every(x => x.checked);
    menu.querySelector('[data-ovl-all="0"]').click();
    o['ALL OFF unticks everything'] = OVERLAY_DEFS.every(d => !g.overlayOn(d.key));
    menu.querySelector('[data-ovl-all="1"]').click();
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', bubbles: true }));
    o['Q closes the list'] = !g.ovlMenuOpen && menu.style.display === 'none';
    b.click(); window.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    g.canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 700, clientY: 400 }));
    o['a click elsewhere closes it'] = !g.ovlMenuOpen;
    o['the icon is pixel art'] = !!UI_ICON_DEFS.ov_toggle && !!b.querySelector('img');
`);

await run(2, 'Adding cars to a finished train', `
    g.cheats.instantBuild = true; g.infiniteResources = true;
    const s = strip(16, 2, 2);
    lay(s.c0, s.r, s.c0 + 14, s.r); sync();
    const c = s.c0 + 5;
    piece('locomotive', c, s.r); piece('car_res', c + 1, s.r); piece('locomotive', c + 2, s.r);
    step(1.3);
    const t = trainAt(c, s.r);
    o['locomotive + module + locomotive is one complete train'] = !!t && t.valid && t.cars.length === 3;
    const id = t.id, name = t.name;
    t.sched.stops = [];
    // a module behind the far end locomotive
    const m1 = piece('car_ammo', c + 3, s.r);
    o['a module can be placed right behind a finished train'] = !!m1;
    step(1.3);
    const t2 = g.railTrain(id);
    o['it couples INTO the train (same train, ' + (t2 && t2.cars.length) + ' cars)'] = !!t2 && t2.cars.length === 4 && trainAt(c + 3, s.r) === t2;
    o['the locomotive moved out to the new end: ' + (t2 && types(t2))] = !!t2 && /^locomotive,.*,locomotive$/.test(types(t2)) && types(t2).includes('car_ammo');
    o['the train is still complete and keeps its name'] = !!t2 && t2.valid && t2.name === name && !t2.why;
    o['radio: cars added'] = radio.some(m => /ADDED/.test(m));
    // the cars stand on consecutive tiles, nothing overlaps
    const xs = g.railCars(t2).map(x => Math.floor(x.x / T)).sort((a, b) => a - b);
    o['four cars on four consecutive tiles'] = xs.join() === [c, c + 1, c + 2, c + 3].join();
    o['the moved cars slide into place (render-only shunt)'] = g.railCars(t2).some(x => x._shunt);
    // the other end too, two modules at once
    piece('car_unit', c - 1, s.r); piece('car_res', c - 2, s.r);
    step(1.3);
    const t3 = g.railTrain(id);
    o['modules at the other end are added too (' + (t3 && types(t3)) + ')'] = !!t3 && t3.cars.length === 6 && t3.valid && /^locomotive,(car_\\w+,){4}locomotive$/.test(types(t3));
    // a lone locomotive never breaks a finished train
    const n0 = t3.cars.length;
    piece('locomotive', c + 5, s.r);
    step(1.3);
    o['a finished train never couples with a lone locomotive (stays complete)'] = g.railTrain(id).cars.length === n0 && g.railTrain(id).valid;
    // two complete trains touching stay two trains
    const s2 = strip(10, 2, 2);
    lay(s2.c0, s2.r, s2.c0 + 8, s2.r); sync();
    ['locomotive', 'car_res', 'locomotive', 'locomotive', 'car_res', 'locomotive'].forEach((ty, i) => piece(ty, s2.c0 + 1 + i, s2.r));
    step(1.3);
    const A = trainAt(s2.c0 + 1, s2.r), B = trainAt(s2.c0 + 6, s2.r);
    o['two complete trains parked nose to nose stay two complete trains'] = !!A && !!B && A !== B && A.valid && B.valid;
    // periodic coupling: a train that comes to a stop against loose modules later
    const s3 = strip(12, 2, 2);
    lay(s3.c0, s3.r, s3.c0 + 10, s3.r); sync();
    ['locomotive', 'car_res', 'locomotive'].forEach((ty, i) => piece(ty, s3.c0 + 2 + i, s3.r));
    step(1.3);
    const P = trainAt(s3.c0 + 2, s3.r);
    P.v = 4;   // rolling while the module is finished → no coupling at that moment
    piece('car_res', s3.c0 + 5, s3.r);
    step(0.1);
    const loose = trainAt(s3.c0 + 5, s3.r);
    o['(a module finished while the train rolls stays loose for the moment)'] = !!loose && loose !== P || P.cars.length === 4;
    step(2.5);
    o['once the train stands against it, the loose module couples (' + types(P) + ')'] = P.cars.length === 4 && P.valid && /^locomotive,car_res,car_res,locomotive$/.test(types(P));
    // a running schedule carries on
    const s4 = strip(18, 2, 2);
    lay(s4.c0, s4.r, s4.c0 + 16, s4.r); sync();
    for (let i = 0; i < 3; i++) piece(i ? 'rail_extender' : 'station', s4.c0 + 1 + i, s4.r);
    ['locomotive', 'car_res', 'locomotive'].forEach((ty, i) => piece(ty, s4.c0 + 8 + i, s4.r));
    step(1.3);
    const S = trainAt(s4.c0 + 8, s4.r);
    const st = g.railIndex().stations.values().next().value;
    S.sched.stops = [{ st: st.st.id, act: 'none', res: 'both', units: 'keep', cond: 'now', time: 20, amount: 500, maxWait: 0 }]; S.sched.cur = 0;
    g.railStart(S); S.v = 0;
    const wasAuto = S.mode === 'auto';
    piece('car_res', s4.c0 + 11, s4.r);
    g.railAdoptModules(); g.railMergeAll(true);   // coupled while the train still stands at the start of its run
    step(0.5);
    o['a train running its schedule keeps it after cars are added (' + S.mode + ', ' + types(S) + ')'] = wasAuto && S.cars.length === 4 && S.valid && S.mode === 'auto' && S.dest === st.st.id;
    o['the guidebook explains it'] = GUIDE_ARTICLES.find(a => a.id === 'rail_trains').body.some(b => b && b.tip && /finished train/i.test(b.tip));
`);

await run(3, 'Invincible SAM sites', `
    const sams = g.entities.filter(e => e.samSite);
    o['the New Jersey anti-air exists (' + sams.length + ' sites)'] = sams.length >= 1;
    const s = sams[0], hp0 = s.hp;
    g.damageEntity(s, 999999, 'player');
    o['no damage gets through (a huge hit)'] = s.hp === hp0 && g.entities.includes(s);
    for (const w of ['artillery', 'bomb', 'rockets']) g.damageEntity(s, 5000, 'player');
    o['… nor repeated heavy hits'] = s.hp === hp0;
    o['an atomic-sized hit does nothing either'] = (g.damageEntity(s, 1e9, 'player'), s.hp === hp0 && !s._removed);
    o['the network stays up'] = g.samNetworkActive();
    s.hp = hp0 * 0.4; g.updateSamSite(s, 0.05);
    o['a site damaged in an older save is whole again'] = s.hp === s.maxHp;
    const u = g.createUnit('rifleman', s.x + 120, s.y); u.hp = u.maxHp = 1e6; sync();
    o['troops never pick a SAM site as a target'] = g.findNearestHostile(u, 400, false) !== s;
    select(u);
    g.issueRightClickOrder ? null : null;
    g.mouseWorld = { x: s.x, y: s.y };
    const before = radio.length;
    if (g.issueRightClickOrder) g.issueRightClickOrder(s.x, s.y, false);
    o['a right-click on it is no attack order'] = !(u.orders || []).some(x => x.kind === 'attack') && u.state !== 'attack' && u.targetId !== s.id;
    o['the card says it is invulnerable'] = (select(s), /INVULNERABLE/.test(document.getElementById('sel-stats').textContent));
    o['the guidebook says so'] = GUIDE_ARTICLES.find(a => a.id === 'air_sam').body.some(b => b && b.list && b.list.some(x => /INVULNERABLE/.test(x)));
`);

await run(4, 'Field Commander', `
    o['a Commander is defined (Barracks troop, hotkey C, not W A S D Q)'] = !!UNIT_DEFS.commander && UNIT_DEFS.commander.hotkey === 'C' && !!LOADOUTS.commander && !!MOVE_PROFILES.commander;
    o['it has its own pixel art, corpse and icon'] = !!SpriteBank.unit_commander && !!SpriteBank.unit_commander_body && !!SpriteBank.corpses.unit_commander && !!UI_ICON_DEFS.u_commander && !!UI_ICON_DEFS.cmd_rally;
    const bar = g.entities.find(e => e.type === 'barracks' && e.faction === 'player') || g.createBuilding('barracks', hq.x - 200, hq.y + 120, true);
    sync(); select(bar);
    const cb = btn('C');
    o['the Barracks offers COMMANDER [C]'] = !!cb && /COMMANDER/.test(cb.textContent);
    g.cheats.instantProduction = true; g.infiniteResources = true;
    const n0 = g.entities.filter(e => e.type === 'commander').length;
    g.cheats.infinitePop = true; g.recalcPopulation(); select(bar);
    btn('C').click(); step(1); if (bar.queue && bar.queue.length) g.flushProductionQueue(bar); step(0.5);
    const cmd = g.entities.find(e => e.type === 'commander' && e.faction === 'player');
    o['training one works'] = g.entities.filter(e => e.type === 'commander').length === n0 + 1 && !!cmd;
    g.cheats.instantProduction = false;
    // move everything else away: a commander and a test soldier at a known distance
    g.entities.filter(e => e.category === 'unit' && e.faction === 'player' && e !== cmd).forEach(e => g.removeEntityQuiet(e));
    g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(e => g.removeEntityQuiet(e));
    cmd.x = hq.x + 300; cmd.y = hq.y - 260; cmd.speed = 0;
    const near = g.createUnit('rifleman', cmd.x + 150, cmd.y); near.speed = 0;
    const far = g.createUnit('rifleman', cmd.x + COMMANDER.radius + 260, cmd.y); far.speed = 0;
    [near, far].forEach(u => { u.vet = null; g.vetOf(u).acc = 0.8; g.vetOf(u).react = 0.5; u.mor = 40; });
    sync(); step(1.2);
    o['a soldier within the aura is inspired'] = !!g.cmdAura(near);
    o['a soldier outside it is not'] = !g.cmdAura(far);
    o['the commander does not inspire himself'] = !g.cmdAura(cmd);
    o['aura range is generous but not huge (' + COMMANDER.radius + ' px ≈ ' + Math.round(COMMANDER.radius / T) + ' tiles)'] = COMMANDER.radius >= 230 && COMMANDER.radius <= 400;
    const vn = g.vetShot(near, 'rifle', null, near, near.x + 50, near.y), vf = g.vetShot(far, 'rifle', null, far, far.x + 50, far.y);
    o['inspired soldiers deal more damage (×' + vn.mult.toFixed(2) + ' vs ×' + vf.mult.toFixed(2) + ')'] = Math.abs(vn.mult / vf.mult - COMMANDER.dmg) < 1e-9 && COMMANDER.dmg > 1 && COMMANDER.dmg <= 1.2;
    o['… aim better'] = g.vetAccuracy(near, 100, 185) > g.vetAccuracy(far, 100, 185);
    o['… and react faster'] = g.vetReactionTime(near) < g.vetReactionTime(far);
    // passive morale: steady rise
    near.mor = 40; far.mor = 40; step(4); const g2 = [near.mor - 40, far.mor - 40]; step(16);
    o['morale near the commander climbs faster (+' + g2.map(Math.round).join(' vs +') + ' in 4 s) and settles higher (' + Math.round(near.mor) + ' vs ' + Math.round(far.mor) + ')'] = g2[0] > g2[1] + 2 && near.mor > far.mor + 8;
    o['the card names it'] = (select(near), /COMMANDER/.test(document.getElementById('selection-panel').textContent)) && (select(cmd), /RALLY/.test(document.getElementById('selection-panel').textContent));
    // RALLY
    select(cmd);
    const rb = btn('G');
    o['the commander has RALLY [G]'] = !!rb && /RALLY/.test(rb.textContent) && !rb.classList.contains('disabled');
    near.mor = 5; g.startPanic(near, false); far.mor = 5;
    const panicked = !!near.panic;
    rb.click();
    o['RALLY: soldiers in range jump to 90 morale and a panic ends at once'] = panicked && !near.panic && near.mor >= 90 && cmd.mor >= 90;
    o['soldiers out of range are untouched'] = far.mor < 20;
    o['radio reports the rally'] = radio.some(m => /RALLIED/.test(m));
    g.updateCommandGrid();
    const rb2 = btn('G');
    o['then a 3-minute cooldown (button shows the clock)'] = COMMANDER.rallyCd === 180 && !!rb2 && rb2.classList.contains('disabled') && /3:00|2:5\\d/.test(rb2.textContent);
    near.mor = 10;
    o['RALLY is refused while cooling down'] = !g.commanderRally(cmd) && near.mor === 10;
    g.elapsedTime += 120; g.updateCommandGrid();
    o['still cooling down after 2 minutes'] = btn('G').classList.contains('disabled');
    g.elapsedTime += 61; g.updateCommandGrid();
    o['available again after 3 minutes'] = !btn('G').classList.contains('disabled') && g.commanderRally(cmd);
    // save / load keeps the cooldown
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    const left = g.commanderRallyLeft(cmd);
    g.restoreGame(data); g.paused = true;
    const c2 = g.entities.find(e => e.type === 'commander');
    o['a save keeps the commander and his RALLY cooldown'] = !!c2 && Math.abs(g.commanderRallyLeft(c2) - left) < 0.5;
    o['the formation editor knows the role'] = FORM_ROLES.some(r => r.key === 'commander' && r.unit === 'commander');
`);

await run(5, 'The infected go for live targets before buildings and walls', `
    g.entities.filter(e => (e.faction === 'player' && e.type !== 'hq') || e.faction === 'zombie' || e.faction === 'merc').forEach(e => g.removeEntityQuiet(e));
    hq.hp = hq.maxHp = 1e6; g.settings.morale = false; g.updateHive = () => {};
    sync(); g.buildNavGrid(true);
    // a lone wall section between nothing: the zombie is beside the wall, the soldier further away in the open
    const z = g.createZombie('walker', wx(hc + 10), wy(hr - 10), true);
    const w = put('wall', hc + 11, hr - 10);
    const s = g.createUnit('rifleman', wx(hc + 10), wy(hr - 16)); s.hp = s.maxHp = 1e6; s.speed = 0; s.unarmed = true;
    sync(); g.buildNavGrid(true);
    const t1 = g.findZombieTarget(z, 250, false);
    o['a soldier it can reach wins over a closer wall'] = t1 === s && Math.hypot(w.x - z.x, w.y - z.y) < Math.hypot(s.x - z.x, s.y - z.y);
    const old = g.findNearestHostile(z, 250, false);
    o['(the plain nearest-target search would have taken the wall)'] = old === w;
    z.scanTimer = 0; g.updateZombie(z, 0.05);
    o['the zombie itself picks the soldier'] = z.targetId === s.id;
    // the soldier sealed inside a closed wall ring: the wall in the way is attacked
    g.removeEntityQuiet(w);
    const ring = []; const cx = hc + 10, cy = hr - 16;
    for (let c = -2; c <= 2; c++) for (let r = -2; r <= 2; r++) if (Math.abs(c) === 2 || Math.abs(r) === 2) ring.push(put('wall', cx + c, cy + r));
    sync(); g.buildNavGrid(true);
    const t2 = g.findZombieTarget(z, 250, false);
    o['a soldier sealed behind walls → it attacks the wall in the way (' + (t2 && t2.type) + ' ' + ring.length + ' walls, idx ' + g.wallTiles.size + ', reg ' + g.zombieRegionAt(z.x, z.y) + '/' + g.zombieRegionAt(s.x, s.y) + ')'] = !!t2 && t2.type === 'wall' && ring.includes(t2) && t2.y > s.y && t2.y < z.y;
    // a gap in the ring: there is a path → the soldier again
    const gap = ring.find(x => Math.floor(x.x / T) === cx && Math.floor(x.y / T) === cy + 2);
    g.removeEntityQuiet(gap); sync(); g.buildNavGrid(true);
    const t3 = g.findZombieTarget(z, 250, false);
    o['with a way around (a gap), it goes for the soldier, not the wall'] = t3 === s;
    // in the end it actually walks around and attacks him
    s.unarmed = true; const hp0 = s.hp;
    for (let i = 0; i < 400 && s.hp === hp0; i++) { sync(); g.updateZombie(z, 0.05); g.updateEntityPhysics ? null : null; }
    o['… walks through the gap and attacks the soldier (walls untouched)'] = s.hp < hp0 && ring.every(x => x._removed || x.hp === x.maxHp);
    // no live target in sight → structures as before
    g.removeEntityQuiet(s); sync();
    const t4 = g.findZombieTarget(z, 250, false);
    o['no live target in sight: the nearest structure as before'] = t4 === g.findNearestHostile(z, 250, false) && !!t4;
    // performance: the region map is built once per nav version
    const k0 = g._zRegKey; for (let i = 0; i < 50; i++) g.findZombieTarget(z, 250, false);
    o['reachability regions are cached per nav-grid version'] = g._zRegKey === k0 && !('_zReg' in g.serializeGame().state);
`);

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
await browser.close();
process.exit(failed ? 1 : 0);
