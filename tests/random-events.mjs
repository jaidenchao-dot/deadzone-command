// Random events (owner checklist "Random events mechanic"): the director (hazard levels I–V gated by play time),
// the important notifications, and the five events — Cargo Crash (I), Large Horde (II), Train Robbery (III),
// Foggy Weather (IV) and Bloodmoon (V).
//   run:  node tests/random-events.mjs   (after npm run build; part of npm test)   EV_ONLY=2,5 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.EV_ONLY ? new Set(process.env.EV_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const H = `
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const stepUntil = (fn, s) => { for (let i = 0; i < s * 20 && !fn(); i++) g.updateSimulation(0.05); return fn(); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const sync = () => g.buildSpatialGrid();
    const hq = g.getHqEntity();
    const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const wx = (c) => c * T + 16, wy = (r) => r * T + 16;
    const strip = (len, above = 3, below = 1) => {
        const cols = []; for (let c0 = hc - 50; c0 < hc + 40; c0++) cols.push(c0);
        cols.sort((a, b) => Math.abs(a + len / 2 - hc) - Math.abs(b + len / 2 - hc));
        let best = null, bestD = Infinity;
        for (let d = 3; d < 70 && d < bestD; d++) for (const r of [hr - d, hr + d]) for (const c0 of cols) {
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
    const note = () => document.querySelector('#imp-notes .imp-note');
    const evGroups = (id) => g.waveGroups.filter(w => w.event === id);
`;

async function run(n, name, body, opts = {}) {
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
await run(1, 'Director: hazard levels gated by play time, one event at a time', `
    const R = g.randomEvents;
    o['a new game has the director with no event running'] = !!R && R.active === null && typeof R.nextAt === 'number';
    const lv = (k) => RANDOM_EVENT_DEFS[k].level;
    o['seven events over the hazard levels I–V'] = RANDOM_EVENT_ORDER.map(lv).join() === '1,2,2,3,3,4,5';
    g.stats.time = 60;
    o['nothing can appear in the first minutes'] = g.eligibleRandomEvents().length === 0;
    g.stats.time = 6 * 60;
    o['after ~5 min only level I can appear (' + g.eligibleRandomEvents() + ')'] = g.eligibleRandomEvents().join() === 'cargo_crash';
    g.stats.time = 15 * 60;
    let maxLv = 0; for (let i = 0; i < 300; i++) maxLv = Math.max(maxLv, lv(g.rollRandomEvent()));
    o['at 15 min the rolls never go above level II'] = maxLv === 2;
    g.stats.time = 45 * 60;
    o['at 45 min level IV (fog) is possible, V (bloodmoon) is not'] = g.eligibleRandomEvents().includes('fog') && !g.eligibleRandomEvents().includes('bloodmoon');
    g.stats.time = 3 * 3600;
    o['late in the game the Bloodmoon becomes possible'] = g.eligibleRandomEvents().includes('bloodmoon');
    // harder events grow more likely the later it is
    const freq = (h) => { g.stats.time = h * 3600; g.randomEvents.last = null; let n5 = 0; for (let i = 0; i < 3000; i++) { g.randomEvents.last = null; if (g.rollRandomEvent() === 'bloodmoon') n5++; } return n5 / 3000; };
    const f1 = freq(1.05), f3 = freq(3);
    o['the Bloodmoon is rolled more often at 3 h than right after it unlocks (' + f1.toFixed(3) + ' → ' + f3.toFixed(3) + ')'] = f3 > f1 * 1.3;
    // the timer: an event starts when nextAt is reached
    g.stats.time = 6 * 60; g.randomEvents.last = null;
    g.randomEvents.nextAt = g.elapsedTime + 0.5;
    step(1);
    const a = g.randomEvents.active;
    o['the director starts an event when its time comes (' + (a && a.key) + ')'] = !!a && a.key === 'cargo_crash';
    o['the event counts in the statistics'] = g.stats.events === 1 && g.statisticsSections()[0].rows.some(r => r[0] === 'Random Events' && r[1] === '1');
    o['only one event runs at a time'] = g.startRandomEvent('fog') === false && g.randomEvents.active === a;
    g.endRandomEvent(a, 'TEST');
    const gap = g.randomEvents.nextAt - g.elapsedTime;
    o['after it ends the next roll waits 7–12 minutes (' + Math.round(gap) + ' s)'] = gap >= 419 && gap <= 721;
    o['the same event is not rolled twice in a row'] = (() => { g.stats.time = 3 * 3600; g.randomEvents.last = 'fog'; for (let i = 0; i < 200; i++) if (g.rollRandomEvent() === 'fog') return false; return true; })();
    o['the guidebook explains random events'] = !!GUIDE_ARTICLES.find(x => x.id === 'tac_events');
`);

await run(2, 'Important notifications', `
    g.cheats.noFog = true;
    g.forceRandomEvent('fog');
    let el = note();
    o['an event card appears at the top of the battlefield'] = !!el && el.closest('#game-wrapper') && !document.getElementById('imp-notes').classList.contains('off');
    const r0 = el.getBoundingClientRect();
    o['it is near the top centre (' + Math.round(r0.left) + ',' + Math.round(r0.top) + ')'] = r0.top < 200 && Math.abs((r0.left + r0.right) / 2 - 700) < 80;
    o['it shows the hazard level in roman numerals (IV)'] = el.querySelector('.imp-badge').textContent === 'IV' && /HAZARD IV/.test(el.textContent);
    // Notifications: the announcement is an envelope at the bottom right; the card up here starts as the status line
    o['it starts as a folded status line with the time left'] = !el.classList.contains('open') && el.querySelector('.imp-text').textContent.length > 40 && /LEFT/.test(el.querySelector('.imp-time').textContent);
    const env = document.querySelector('#notice-tray .nt-env[data-topic="event"]');
    o['an EVENT IV envelope pops up at the bottom right'] = !!env && /EVENT IV/.test(env.textContent) && env.getBoundingClientRect().top > 600 && env.getBoundingClientRect().left > 700;
    env.click();
    o['its letter tells the event and the time left'] = !document.getElementById('notice-letter').classList.contains('off') && /FOG/.test(document.querySelector('#notice-letter .nl-title').textContent) && /LEFT/.test(document.querySelector('#notice-letter .nl-live').textContent);
    g.closeNotice();
    step(13);
    el = note();
    o['after a few seconds it folds into a line that stays'] = !!el && !el.classList.contains('open') && el.getBoundingClientRect().height < 40 && el.getBoundingClientRect().height > 10;
    el.click(); g.refreshImportantNotes(true);
    o['clicking it opens it again'] = note().classList.contains('open');
    note().querySelector('.imp-x').click();
    o['× folds it while the event runs'] = !!note() && !note().classList.contains('open');
    const ev = g.randomEvents.active;
    step(ev.until - g.elapsedTime + 0.2);
    el = note();
    o['when the event ends the line says so'] = !!el && el.classList.contains('ended') && /LIFTED/.test(el.textContent);
    step(9);
    o['then it goes away'] = !note();
    // a crash site: the card centres the camera on it
    g.forceRandomEvent('cargo_crash');
    const d = g.randomEvents.active.data;
    g.panCameraToWorld(hq.x, hq.y);
    note().click();
    const cx = g.cam.x + g.canvas.width / (2 * g.cam.zoom), cy = g.cam.y + g.canvas.height / (2 * g.cam.zoom);
    o['clicking a card centres the camera on the event'] = Math.hypot(cx - d.x, cy - d.y) < 60;
    // save / load
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    o['the notifications and the director are saved (DOM caches are not)'] = Array.isArray(data.state.impNotes) && data.state.impNotes.length === 1 && !!data.state.randomEvents && !('_impSig' in data.state);
    g.restoreGame(data); g.paused = true; g.refreshImportantNotes(true);
    o['after loading the event and its card are back'] = g.randomEvents.active && g.randomEvents.active.key === 'cargo_crash' && !!note();
    // an older save without the director
    delete data.state.randomEvents; delete data.state.impNotes;
    g.restoreGame(data); g.paused = true;
    o['an older save gets the director (first roll later) and no notes'] = g.randomEvents.active === null && g.randomEvents.nextAt > g.elapsedTime + 200 && g.impNotes.length === 0;
    // main menu
    g.endSession();
    o['nothing is shown on the main menu'] = document.getElementById('imp-notes').classList.contains('off');
    // cheat menu
    const opts = [...document.querySelectorAll('#cheat-ev-select option')].map(x => x.value);
    o['the cheat menu has a dropdown of every event + TRIGGER + END'] = opts.join() === RANDOM_EVENT_ORDER.join() && !!document.getElementById('cheat-ev-go') && !!document.getElementById('cheat-ev-end');
`);

await run(3, 'Level I — Cargo Crash', `
    const s0 = g.entities.filter(e => e.category === 'resdrop').length;
    o['forced'] = g.startRandomEvent('cargo_crash', true);
    const ev = g.randomEvents.active, D = ev.data;
    const d = Math.hypot(D.x - hq.x, D.y - hq.y);
    o['the crash is in the city 700–1500 px from the HQ (' + Math.round(d) + ')'] = d >= 600 && d <= 1600 && !g.inNjSector(D.x, D.y);
    const drops = D.drops.map(id => g.getEntityById(id)).filter(Boolean);
    const sc = drops.reduce((s, e) => s + e.res.scrap, 0), fu = drops.reduce((s, e) => s + e.res.fuel, 0);
    o['Scrap & Oil salvage lies at the wreck (' + Math.round(sc) + ' / ' + Math.round(fu) + ')'] = drops.length >= 1 && sc >= 200 && fu >= 70 && g.entities.filter(e => e.category === 'resdrop').length > s0;
    sync();
    const pack = g.entities.filter(e => e.category === 'zombie' && e.hiveGoal && Math.hypot(e.hiveGoal.x - D.x, e.hiveGoal.y - D.y) < 2);
    o['a pack of infected heads for the crash (' + pack.length + ')'] = pack.length >= 5;
    const z = pack[0], d0 = Math.hypot(z.x - D.x, z.y - D.y);
    step(6);
    o['… and gets closer'] = Math.hypot(z.x - D.x, z.y - D.y) < d0 - 20 || !!z.targetId;
    o['the notification says hazard I'] = note().querySelector('.imp-badge').textContent === 'I';
    drops.forEach(e => g.removeEntityQuiet(e));
    step(0.2);
    o['recovering the salvage ends the event'] = g.randomEvents.active === null && /SALVAGE RECOVERED/.test(note().textContent);
`);

await run(4, 'Level II — Large Horde', `
    g.surgeWave = 8;
    const w = g.surgeWave, hives = g.evNyHives();
    const groupsN = Math.max(1, Math.min(4, hives.length, 1 + Math.floor((w - 1) / 3)));
    const one = g.evWaveBudget(w) / groupsN;
    o['forced'] = g.startRandomEvent('large_horde', true);
    const ev = g.randomEvents.active;
    const G = evGroups(ev.id);
    const cost = G.reduce((s, x) => s + x.queue.reduce((a, t) => a + (WAVE_COST[t] || 1), 0), 0);
    o['about five hordes in one (' + Math.round(cost) + ' vs one horde ' + Math.round(one) + ')'] = cost >= Math.min(LARGE_HORDE.cap, one * 5) * 0.85;
    o['it is split into 3–4 fronts (' + G.length + ')'] = G.length >= 3 && G.length <= 4;
    o['they muster at ONE spot as one mass'] = G.every(x => Math.hypot(x.anchorX - G[0].anchorX, x.anchorY - G[0].anchorY) < 1 && x.sourceHiveId === G[0].sourceHiveId);
    const vias = G.filter(x => x.via);
    o['every front marches to a staging point on its own side of the base (' + vias.length + ' of ' + G.length + ')'] = vias.length >= 3 && vias.every(x => x.syncHold);
    const ang = (p) => Math.atan2(p.y - hq.y, p.x - hq.x);
    let spread = 0; for (const a of vias) for (const b of vias) spread = Math.max(spread, Math.abs(Math.atan2(Math.sin(ang(a.via) - ang(b.via)), Math.cos(ang(a.via) - ang(b.via)))));
    o['the flank points lie on different sides (' + (spread * 57.3).toFixed(0) + '°)'] = spread > 1.2;
    o['they attack different objectives / sides'] = new Set(G.map(x => x.targetId)).size >= 2 || vias.length >= 2;
    o['the notification says hazard II and how many sides'] = note().querySelector('.imp-badge').textContent === 'II' && /from \\d sides/.test(note().textContent);
    // march: the fronts wait at their staging points, then go in together (keep the base standing for the test)
    g.entities.filter(e => e.faction === 'player' && e.category === 'building').forEach(e => { e.maxHp = e.hp = 1e9; });
    stepUntil(() => G.every(x => x.phase !== 'muster'), 40);
    o['the mass sets off'] = G.every(x => x.phase !== 'muster' || !g.waveGroups.includes(x));
    const vp = new Map(vias.map(x => [x.id, { x: x.via.x, y: x.via.y }]));
    const first = stepUntil(() => G.some(x => x.hold), 500);
    const firstAt = g.elapsedTime, holder = G.find(x => x.hold);
    o['the first front to arrive holds at its staging point'] = first && Math.hypot(holder.anchorX - vp.get(holder.id).x, holder.anchorY - vp.get(holder.id).y) < 200;
    const ax = holder.anchorX, ay = holder.anchorY;
    step(3);
    o['… without moving on alone'] = holder.hold ? Math.hypot(holder.anchorX - ax, holder.anchorY - ay) < 1 : G.every(x => x.released);
    const rel = stepUntil(() => G.every(x => !g.waveGroups.includes(x) || x.released), 200);
    const relAt = G.find(x => x.released) && G.find(x => x.released).released;
    o['… then all fronts are released at the same moment (' + Math.round(relAt - firstAt) + ' s after the first arrived)'] = rel && new Set(G.filter(x => x.released).map(x => x.released)).size === 1 && relAt - firstAt <= LARGE_HORDE.maxHold + 0.1;
    const inPlace = G.filter(x => g.waveGroups.includes(x) && Math.hypot(x.anchorX - vp.get(x.id).x, x.anchorY - vp.get(x.id).y) < 260).length;
    const timedOut = relAt - firstAt >= LARGE_HORDE.maxHold - 0.1;
    o['… from their different sides (' + inPlace + ' fronts in position' + (timedOut ? ', released after the longest wait' : '') + ')'] = inPlace >= 2 || (timedOut && inPlace >= 1);
    const placed = G.filter(x => g.waveGroups.includes(x) && Math.hypot(x.anchorX - vp.get(x.id).x, x.anchorY - vp.get(x.id).y) < 260);
    step(25);
    o['… and close in on the base'] = placed.filter(x => g.waveGroups.includes(x)).every(x => x.phase === 'assault' || Math.hypot(x.anchorX - hq.x, x.anchorY - hq.y) < Math.hypot(vp.get(x.id).x - hq.x, vp.get(x.id).y - hq.y) - 100);
    // all of them gone = event over
    g.entities.filter(e => e.category === 'zombie' && G.some(x => x.id === e.waveGroupId)).forEach(e => g.removeEntityQuiet(e));
    G.forEach(x => x.queue = []);
    step(4);
    o['destroying the horde ends the event'] = g.randomEvents.active === null && /DESTROYED/.test(note().textContent);
`);

await run(5, 'Level III — Train Robbery', `
    g.cheats.instantBuild = true; g.infiniteResources = true;
    const s = strip(34, 2, 2);
    o['a track strip was found'] = !!s;
    lay(s.c0, s.r, s.c0 + 32, s.r); sync();
    for (let i = 0; i < 3; i++) piece(i ? 'rail_extender' : 'station', s.c0 + 28 + i, s.r);
    ['locomotive', 'car_res', 'locomotive'].forEach((ty, i) => piece(ty, s.c0 + 1 + i, s.r));
    step(1.3);
    const t = trainAt(s.c0 + 1, s.r);
    o['a complete train'] = !!t && t.valid;
    const car = g.railCars(t).find(c => c.type === 'car_res');
    car.res.scrap = 900; car.res.fuel = 320;
    const st = [...g.railIndex().stations.values()][0];
    t.sched.stops = [{ st: st.st.id, act: 'none', res: 'both', units: 'keep', cond: 'now', time: 20, amount: 500, maxWait: 0 }]; t.sched.cur = 0;
    g.railStart(t);
    stepUntil(() => t.v > 45, 12);
    o['the train is running to a station (' + Math.round(t.v) + ' px/s)'] = t.v > 45 && t.mode === 'auto';
    // eligibility: near the base / short run / small load = never robbed
    o['near the player\\'s base it is never robbed'] = !g.evElig_train_robbery(false);
    const watched = g.robberyWatched; g.robberyWatched = () => false;
    o['a short remaining run is not "a far destination"'] = (t.steps.length * 32 - t.pos) < TRAIN_ROBBERY.minRemain ? !g.evElig_train_robbery(false) : true;
    const minR = TRAIN_ROBBERY.minRemain; TRAIN_ROBBERY.minRemain = 100;
    o['far from the base, on a long run, with a decent load: eligible'] = g.evElig_train_robbery(false);
    car.res.scrap = 120;
    o['with little Scrap aboard it is not worth robbing'] = !g.evElig_train_robbery(false);
    car.res.scrap = 900;
    o['the event starts'] = g.startRandomEvent('train_robbery');
    TRAIN_ROBBERY.minRemain = minR; g.robberyWatched = watched;
    const ev = g.randomEvents.active, D = ev.data;
    const truck = g.getEntityById(D.truckId), gang = D.ids.map(id => g.getEntityById(id));
    o['mercenaries and their getaway truck appear beside the train (' + gang.length + ' + truck)'] = !!truck && truck.vtype === 'supplytruck' && truck.faction === 'merc' && gang.length >= 4 && gang.every(m => m && m.faction === 'merc' && Math.hypot(m.x - car.x, m.y - car.y) < 300);
    o['the notification says hazard III'] = note().querySelector('.imp-badge').textContent === 'III';
    o['robbers never pick the train cars as targets'] = !g.hostileCandidateOk(gang[0], car, false);
    stepUntil(() => D.phase === 'loot', 12);
    o['they stop the train'] = t.v < 1 && D.phase === 'loot';
    const cars = g.railCars(t);
    o['the train is damaged a bit, never wrecked (' + cars.map(c => Math.round(c.hp / c.maxHp * 100) + '%').join(' ') + ')'] = cars.every(c => !c.wrecked && c.hp >= c.maxHp * 0.34 && c.hp <= c.maxHp * 0.76);
    stepUntil(() => D.phase === 'escape', 14);
    o['they load the cargo into their truck (' + Math.round(truck.res.scrap) + ' / ' + Math.round(truck.res.fuel) + ')'] = D.phase === 'escape' && Math.abs(truck.res.scrap - 900) < 2 && Math.abs(truck.res.fuel - 320) < 2 && car.res.scrap < 1;
    const p0 = { x: truck.x, y: truck.y };
    step(8);
    o['… and drive off with it (' + Math.round(Math.hypot(truck.x - p0.x, truck.y - p0.y)) + ' px)'] = Math.hypot(truck.x - p0.x, truck.y - p0.y) > 150;
    o['the gang escorts the truck'] = gang.filter(m => m && !m._removed).every(m => Math.hypot(m.x - truck.x, m.y - truck.y) < 420);
    o['the robbed train does not move'] = t.v < 0.5 && /ROBBED/.test(t.status);
    // the player catches the truck
    sync();
    g.killEntity(truck, 'player'); sync();
    const drop = g.entities.find(e => e.category === 'resdrop' && Math.hypot(e.x - truck.x, e.y - truck.y) < 80);
    o['destroying the truck spills the stolen cargo as salvage (' + (drop && Math.round(drop.res.scrap)) + ')'] = !!drop && drop.res.scrap >= 899 && drop.res.fuel >= 319;
    o['the radio reports it'] = radio.some(m => /GETAWAY TRUCK DESTROYED/.test(m));
    // the train waits for its repairs
    step(5);
    o['still damaged = still standing'] = t.v < 0.5 && !!t.robbed;
    g.railCars(t).forEach(c => { if (c.maxHp - c.hp > 2) c.hp = c.maxHp - 1; });
    step(0.5);
    o['partly repaired = still standing'] = !!t.robbed && t.v < 0.5;
    g.railCars(t).forEach(c => c.hp = c.maxHp);
    step(4);
    o['fully repaired: back in service and moving again'] = !t.robbed && t.v > 5 && radio.some(m => /FULLY REPAIRED/.test(m));
    // the gang flees and the event ends
    gang.forEach(m => m && !m._removed && g.removeEntityQuiet(m));
    step(0.3);
    o['once the gang is gone the event ends with the outcome'] = g.randomEvents.active === null && /SALVAGE WITH A RESOURCE MODE TRUCK/.test(note().textContent);
    // repairs of a robbed train far from storage are charged to the HQ
    t.robbed = { ev: -1, at: g.elapsedTime }; t.v = 0;
    const c2 = g.railCars(t)[1]; c2.hp = c2.maxHp * 0.5;
    g.infiniteResources = false; g.scrap = 2000; g.fuel = 800;
    const canHere = g.canAffordAt(c2, 1, 1);
    const eng = g.createUnit('engineer', c2.x + 20, c2.y + 30); sync();
    const hp0 = c2.hp, sc0 = g.scrap;
    for (let i = 0; i < 40; i++) g.trainRepairStep(eng, c2, 0.05);
    o['an engineer repairs the robbed train' + (canHere ? '' : ' (paid by the HQ: no depot here)')] = c2.hp > hp0 + 50 && g.scrap < sc0;
`);

await run(6, 'Level III — loot reaches a mercenary camp', `
    g.cheats.instantBuild = true; g.infiniteResources = true;
    const s = strip(34, 2, 2);
    lay(s.c0, s.r, s.c0 + 32, s.r); sync();
    for (let i = 0; i < 3; i++) piece(i ? 'rail_extender' : 'station', s.c0 + 28 + i, s.r);
    ['locomotive', 'car_res', 'locomotive'].forEach((ty, i) => piece(ty, s.c0 + 1 + i, s.r));
    step(1.3);
    const t = trainAt(s.c0 + 1, s.r), car = g.railCars(t).find(c => c.type === 'car_res');
    car.res.scrap = 600; car.res.fuel = 200;
    const st = [...g.railIndex().stations.values()][0];
    t.sched.stops = [{ st: st.st.id, act: 'none', res: 'both', units: 'keep', cond: 'now', time: 20, amount: 500, maxWait: 0 }]; t.sched.cur = 0;
    g.railStart(t); stepUntil(() => t.v > 20, 10);
    // a camp close by
    const p = g.evPointOnBearing(car.x, car.y, -Math.PI / 2, [700, 600, 800, 500, 900]) || g.evPointOnBearing(car.x, car.y, 0, [700, 600, 800]);
    const camp = { id: 991, name: 'Test Gang', x: p.x, y: p.y, radius: 120, alive: true, lootScrap: 50, lootFuel: 10, alertTimer: 0 };
    g.mercCamps.push(camp);
    o['forced'] = g.startRandomEvent('train_robbery', true);
    const D = g.randomEvents.active.data, truck = g.getEntityById(D.truckId);
    stepUntil(() => D.phase === 'escape', 25);
    o['the truck heads for the nearest mercenary camp'] = D.campId === 991;
    const arrived = stepUntil(() => truck._removed, 120);
    o['the truck drives into the camp'] = arrived;
    o['the loot is added to the camp\\'s stockpile (' + camp.lootScrap + ' / ' + camp.lootFuel + ')'] = Math.abs(camp.lootScrap - 650) <= 2 && Math.abs(camp.lootFuel - 210) <= 2;
    const done = stepUntil(() => g.randomEvents.active === null, 40);
    o['the gang joins the camp and the event ends'] = done && !!note() && /STRONGHOLD/.test(note().textContent) && g.entities.some(e => e.category === 'merc' && e.campId === 991 && !e.robbery);
`);

await run(7, 'Level IV — Foggy Weather', `
    const rifle = g.createUnit('rifleman', hq.x + 60, hq.y - 80); sync();
    const z = g.createZombie('walker', hq.x + 2000, hq.y - 600);
    const turret = g.createBuilding('turret', hq.x - 90, hq.y - 90, true);
    const r0 = g.effectiveRange(rifle), v0 = g.entityVision(rifle), t0 = g.turretRange(turret), zv = g.entityVision(z);
    o['forced'] = g.startRandomEvent('fog', true);
    const ev = g.randomEvents.active;
    o['the fog lasts a while (' + Math.round(ev.until - g.elapsedTime) + ' s)'] = ev.until - g.elapsedTime >= 150;
    const red = ev.data.red;
    o['the reduction is at least 50 % (' + red + ')'] = red >= 0.5 && FOG_WEATHER.tiers.every((x, i, a) => x.red >= 0.5 && (!i || x.red > a[i - 1].red));
    o['the player\\'s weapon range is cut (' + Math.round(r0) + ' → ' + Math.round(g.effectiveRange(rifle)) + ')'] = Math.abs(g.effectiveRange(rifle) - r0 * (1 - red)) < 0.5;
    o['the player\\'s sight is cut (' + Math.round(v0) + ' → ' + Math.round(g.entityVision(rifle)) + ')'] = Math.abs(g.entityVision(rifle) - v0 * (1 - red)) < 0.5;
    o['defences too (turret ' + Math.round(t0) + ' → ' + Math.round(g.turretRange(turret)) + ')'] = Math.abs(g.turretRange(turret) - t0 * (1 - red)) < 0.5;
    o['enemies are not affected'] = g.entityVision(z) === zv;
    // a target inside normal range but outside the fogged range is not engaged
    const z2 = g.createZombie('walker', rifle.x + r0 * 0.8, rifle.y); z2.speed = 0; sync(); g.updateFogOfWar();
    o['an enemy at 80 % of the normal range is out of reach in the fog'] = !g.selectCombatTarget(rifle);
    // severity scales with play time
    const tiers = (h) => { g.stats.time = h * 3600; const c = [0, 0, 0]; for (let i = 0; i < 400; i++) { const e = { data: {} }; g.evStart_fog(e); c[e.data.tier]++; } return c; };
    g.impNotes = [];
    const early = tiers(0.7), late = tiers(2);
    o['worse fog is more common later (' + early + ' vs ' + late + ')'] = late[2] > early[2] && early[0] > late[0];
    g.impNotes = []; g.notifyImportant({ key: 'ev' + ev.id, level: 4, title: 'x', until: ev.until });
    g.render();
    o['the fog layer renders without errors'] = true;
    step(ev.until - g.elapsedTime + 0.2);
    o['when it lifts, sight and range are back'] = g.randomEvents.active === null && Math.abs(g.effectiveRange(rifle) - r0) < 0.01 && Math.abs(g.entityVision(rifle) - v0) < 0.01;
`);

await run(8, 'Level V — Bloodmoon', `
    g.surgeWave = 10;
    const z0 = g.entities.filter(e => e.category === 'zombie').length;
    o['forced'] = g.startRandomEvent('bloodmoon', true);
    const ev = g.randomEvents.active, D = ev.data;
    o['it lasts the whole night (' + Math.round(ev.until - ev.at) + ' s)'] = ev.until - ev.at >= 200;
    const ang = D.fronts.map(f => Math.atan2(f.y - hq.y, f.x - hq.x));
    let minSep = 9; for (let i = 0; i < ang.length; i++) for (let j = i + 1; j < ang.length; j++) { const d = Math.abs(Math.atan2(Math.sin(ang[i] - ang[j]), Math.cos(ang[i] - ang[j]))); minSep = Math.min(minSep, d); }
    const span = Math.max(...ang) - Math.min(...ang);
    o['hordes rise on several sides of the base (' + D.fronts.length + ' fronts, spread ' + (span * 57.3).toFixed(0) + '°)'] = D.fronts.length >= 3 && span > 1.5;
    o['… spaced apart'] = minSep > 0.4;
    o['on New York ground'] = D.fronts.every(f => !g.inNjSector(f.x, f.y) && g.isTileOpen(Math.floor(f.x / T), Math.floor(f.y / T)));
    let G = evGroups(ev.id);
    const n1 = G.reduce((s, x) => s + x.queue.length, 0);
    o['a mass of infected in the first wave (' + n1 + ')'] = n1 >= 60;
    o['the hordes are relentless and go for the player\\'s structures'] = G.every(x => x.relentless && g.getEntityById(x.targetId) && g.getEntityById(x.targetId).faction === 'player');
    o['the notification says hazard V'] = note().querySelector('.imp-badge').textContent === 'V' && /BLOODMOON/.test(note().textContent);
    step(12);
    const zs = g.entities.filter(e => e.category === 'zombie' && G.some(x => x.id === e.waveGroupId));
    o['they appear (' + zs.length + ') and set off at once'] = zs.length >= 50 && G.every(x => x.phase !== 'muster' || x.queue.length === 0);
    const dist0 = zs.reduce((s, z) => s + Math.hypot(z.x - hq.x, z.y - hq.y), 0) / zs.length;
    step(15);
    const live = zs.filter(z => !z._removed);
    const dist1 = live.reduce((s, z) => s + Math.hypot(z.x - hq.x, z.y - hq.y), 0) / Math.max(1, live.length);
    o['… and close in on the base (' + Math.round(dist0) + ' → ' + Math.round(dist1) + ' px)'] = dist1 < dist0 - 150;
    step(BLOODMOON.pulseEvery - 25);
    o['more hordes keep coming during the night (' + D.pulses + ' waves)'] = D.pulses >= 2 && evGroups(ev.id).length > 0;
    let alive = 0; for (const x of g.waveGroups) if (x.event === ev.id) alive += (x.members || 0) + x.queue.length;
    o['never more than the cap alive (' + alive + ')'] = alive <= BLOODMOON.maxAlive + 40;
    g.render();
    o['the red night renders'] = true;
    // clear the map to keep it quick, then the moon sets
    g.entities.filter(e => e.category === 'zombie').forEach(e => g.removeEntityQuiet(e));
    for (const x of g.waveGroups) x.queue = [];
    step(ev.until - g.elapsedTime + 0.3);
    o['at dawn the event ends'] = g.randomEvents.active === null && /SET/.test(note().textContent);
`);

await run(9, 'Level II — Tunnel Assault: Burrowers come up inside the base', `
    // a small walled base: HQ + three buildings, closed ring of walls around them
    const put = (t, x, y) => { const p = g.evGroundPoint(x, y, 4); const b = g.createBuilding(t, p.x, p.y, true); sync(); return b; };
    const blds = [put('barracks', hq.x + 170, hq.y), put('storage', hq.x - 170, hq.y), put('armory', hq.x, hq.y - 170)];
    g.buildNavGrid(true);
    g.elapsedTime = 400; const n0 = g.tunnelCount(); g.elapsedTime = 3600; const n1 = g.tunnelCount(); g.elapsedTime = 1e5; const n2 = g.tunnelCount(); g.elapsedTime = 1500;
    o['more Burrowers the further the game is (' + n0 + ' → ' + n1 + ' → ' + n2 + ')'] = n0 >= 3 && n0 <= 5 && n1 > n0 && n2 === TUNNEL_ASSAULT.max;
    const z0 = g.entities.filter(e => e.type === 'burrower').length, want = g.tunnelCount();
    o['it starts'] = g.startRandomEvent('tunnel_assault', true);
    const ev = g.randomEvents.active, B = g.burrows.filter(b => b.z.evId === ev.id);
    o['they start UNDERGROUND, none on the map (' + B.length + ' of ' + want + ')'] = B.length === want && g.entities.filter(e => e.type === 'burrower').length === z0;
    const T0 = g.tunnelTargets();
    const dn = (p) => Math.min(...T0.map(b => Math.hypot(b.x - p.x, b.y - p.y) - (b.radius || 24)));
    o['every exit lies right beside a building of the base'] = B.every(b => dn({ x: b.ex, y: b.ey }) <= 101 && g.burrowExitOk(b.ex, b.ey) && T0.some(t => !g.fortOnLine(b.ex, b.ey, t.x, t.y)));
    let sep = 1e9; for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) sep = Math.min(sep, Math.hypot(B[i].ex - B[j].ex, B[i].ey - B[j].ey));
    o['scattered (closest pair ' + Math.round(sep) + ' px, around ' + new Set(B.map(b => T0.slice().sort((p, q) => Math.hypot(p.x - b.ex, p.y - b.ey) - Math.hypot(q.x - b.ex, q.y - b.ey))[0].id)).size + ' buildings)'] = sep >= 24 && new Set(B.map(b => T0.slice().sort((p, q) => Math.hypot(p.x - b.ex, p.y - b.ey) - Math.hypot(q.x - b.ex, q.y - b.ey))[0].id)).size >= 2;
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    o['saved while underground'] = data.state.burrows.filter(b => b.z.evId === ev.id).length === want;
    o['hazard II notification'] = note().querySelector('.imp-badge').textContent === 'II' && /TUNNEL ASSAULT/.test(note().textContent);
    const seen = new Set(); const surf = g.surfaceBurrower.bind(g); const at = []; g.surfaceBurrower = (b) => { const z = surf(b); seen.add(z.id); at.push(dn(z)); return z; };
    step(12);
    o['all of them emerge within 12 s, inside the base'] = seen.size === want && at.every(d => d < 200);
    o['a tremor warning is given'] = radio.some(m => /GROUND TREMOR/.test(m));
    for (const z of g.entities.filter(e => e.evId === ev.id && e.category === 'zombie')) g.killEntity(z, 'player');
    step(1);
    o['all dead: the event ends'] = g.randomEvents.active === null;
    g.startRandomEvent('tunnel_assault', true); g.forceEndRandomEvent();
    o['ending it from the Cheat Menu removes those still underground'] = g.burrows.every(b => !b.z.evId);
`);

await run(10, 'Level III — EMP Burst: half of the turrets and howitzers go dead', `
    const put = (t, x, y) => { const p = g.evGroundPoint(x, y, 4); const b = g.createBuilding(t, p.x, p.y, true); sync(); return b; };
    for (const e of g.entities.slice()) if (e.faction === 'player' && (e.type === 'turret' || e.type === 'artillery')) g.removeEntityQuiet(e);
    o['needs turrets / howitzers'] = g.evElig_emp(false) === false;
    const tu = [0, 1, 2, 3].map(i => put('turret', hq.x - 200 + i * 130, hq.y - 200)), ar = [put('artillery', hq.x - 160, hq.y + 180), put('artillery', hq.x + 160, hq.y + 180)];
    o['it starts'] = g.startRandomEvent('emp', true);
    const ev = g.randomEvents.active, all = tu.concat(ar), dead = all.filter(b => g.empDisabled(b)), live = all.filter(b => !g.empDisabled(b));
    o['exactly half are disabled (' + dead.length + ' of ' + all.length + ')'] = dead.length === 3 && live.length === 3;
    for (const b of all) { const z = g.createZombie('walker', b.x + 60, b.y - 50, false); z.hp = z.maxHp = 1e6; z.speed = 0; z.damage = 0; z.evT = b.id; }
    g.updateFogOfWar(); sync();
    const shots = {}; const fp = g.fireProjectile.bind(g); g.fireProjectile = (s, ...r) => { shots[s.id] = (shots[s.id] || 0) + 1; return fp(s, ...r); };
    const far = g.fireArtilleryRound.bind(g); g.fireArtilleryRound = (b, ...r) => { shots[b.id] = (shots[b.id] || 0) + 1; return far(b, ...r); };
    step(8);
    o['dead guns do not fire, live turrets do'] = dead.every(b => !shots[b.id]) && live.filter(b => b.type === 'turret').every(b => shots[b.id] > 0);
    const da = ar.find(b => g.empDisabled(b));
    o['a dead howitzer refuses fire missions'] = !da || (g.weaponReadyState(da).ready === false && /EMP/.test(g.weaponReadyState(da).why));
    g.selectedIds = new Set([dead[0].id]); g.updateSelectionUI(); g.updateHUDReadouts();
    o['the card says so'] = /DISABLED BY EMP/.test(document.getElementById('selection-panel').textContent);
    g.render(); o['it renders'] = true;
    o['hazard III notification'] = note().querySelector('.imp-badge').textContent === 'III' && /EMP BURST/.test(note().textContent);
    step(ev.until - g.elapsedTime + 0.3);
    o['after ' + EMP_BURST.dur + ' s everything is back online'] = g.randomEvents.active === null && all.every(b => !g.empDisabled(b));
    step(5);
    o['… and fires again'] = dead.filter(b => b.type === 'turret').every(b => shots[b.id] > 0);
    g.startRandomEvent('emp', true); g.forceEndRandomEvent();
    o['ending it early restores them'] = all.every(b => !g.empDisabled(b));
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL RANDOM EVENT CHECKS PASSED');
process.exit(failed ? 1 : 0);
