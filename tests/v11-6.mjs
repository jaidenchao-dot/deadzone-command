// V11.6 verification (the "V12 update: helicopter auto takeoff, control panel menu, map selection cleanup & custom
// pixel-art UI buttons" prompt; still displayed as V11): landed helicopters take off on a normal move order (Stop,
// Shift queues, landing reversal, no-fuel refusal, Land / rappel / transport unchanged), the top-right Control Panel
// dropdown (Tactical Map + Tech Tree, outside click / Esc / Q close, no stray commands, Armory access kept),
// New-York-only map selection with old Brooklyn / Chicago saves still loading, and the pixel-art action buttons
// (every command has a purpose-built icon, no emoji, states, categories, layout, future keys).
//   run:  node tests/v11-6.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, settings, body, viewport = { width: 1400, height: 860 }) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}  [${viewport.width}x${viewport.height}]`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(settings)});
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const key = (code, k) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: k || code.replace('Key', '').toLowerCase(), bubbles: true }));
        const select = (...es) => { g.selectedIds.clear(); es.forEach(e => g.selectedIds.add(e.id)); g.updateSelectionUI(); g.updateHUDReadouts(); };
        const btn = (k) => document.querySelector('.cmd-btn[data-hotkey="' + k + '"]');
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const byId = (id) => g.entities.find(e => e.id === id);
        const $ = (id) => document.getElementById(id);
        const R = (el) => (typeof el === 'string' ? $(el) : el).getBoundingClientRect();
        const shown = (el) => { el = typeof el === 'string' ? $(el) : el; if (!el) return false; const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && r.width > 0 && r.height > 0; };
        const onScreen = (a) => a.left >= 0 && a.top >= 0 && a.right <= window.innerWidth + 0.5 && a.bottom <= window.innerHeight + 0.5;
        const hits = (el) => { const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === el || el.contains(t)); };
        const EMOJI = /\\p{Extended_Pictographic}/u;
        const heli = (type, dx, dy, landed) => { const hq = g.getHqEntity(); const h = g.createVehicle(type || 'blackhawk', hq.x + dx, hq.y + dy); h.fuel = h.fuelMax; if (landed) { h.landed = true; h.isAir = false; h.altitude = 0; h.flightTransition = 0; } sync(); return h; };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ------------------------------------------------------------------------------------------------------------------
await run('Section 1: helicopter auto takeoff on a normal move order', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9;
    const h = heli('blackhawk', -200, -150, true);
    select(h);
    const dest = { x: hq.x - 200, y: hq.y - 600 };
    g.issueRightClickOrder(dest.x, dest.y, false);
    o['a right-click move on a LANDED helicopter starts the takeoff (no separate TAKE OFF click)'] = h.state === 'move' && h.landed === false && h.flightTransition > 0 && h.flightDir === 1 && h._autoTakeoff === true;
    const x0 = h.x, y0 = h.y;
    step(0.6);
    o['during the takeoff it stays in place (existing transition)'] = Math.hypot(h.x - x0, h.y - y0) < 1 && h.flightTransition > 0;
    const ft = h.flightTransition;
    g.issueRightClickOrder(dest.x, dest.y, false);
    o['a second move order during the takeoff does not restart it (no duplicate transition)'] = Math.abs(h.flightTransition - ft) < 1e-6 && h.flightDir === 1 && h.state === 'move';
    step(1);
    o['it becomes airborne cleanly (altitude 1, not landed, flag cleared)'] = h.flightTransition === 0 && h.altitude === 1 && h.landed === false && h.isAir === true && h._autoTakeoff === false;
    let t = 0; while (t < 30 && Math.hypot(h.x - dest.x, h.y - dest.y) > 40) { step(0.5); t += 0.5; }
    o['then flies to the destination as normal (' + t + ' s)'] = Math.hypot(h.x - dest.x, h.y - dest.y) <= 40;
    step(4);
    o['and hovers there (not forced to land / not stuck between states)'] = h.landed === false && h.flightTransition === 0 && h.state === 'idle';

    // LAND still works, and a landed helicopter with no order stays landed
    g.startLanding(h); step(2);
    o['LAND still works'] = h.landed === true && h.altitude === 0;
    step(5);
    o['a landed helicopter without a move order stays landed'] = h.landed === true && h.flightTransition === 0;
    select(h);
    o['the command card still offers TAKE OFF [O] for a landed helicopter'] = !!btn('O') && /TAKE OFF/.test(btn('O').textContent);
    btn('O').click(); step(2);
    o['the manual TAKE OFF button still works'] = h.landed === false && h.altitude === 1;
    g.startLanding(h); step(2);

    // STOP before the takeoff finishes: the helicopter sets back down where it stood
    const sx = h.x, sy = h.y;
    select(h); g.issueRightClickOrder(h.x + 300, h.y, false); step(0.4);
    g.commandStop();
    o['STOP during an automatic takeoff cancels the move'] = h.state === 'idle' && !h.targetPos && h.flightDir === -1;
    step(2);
    o['and the helicopter is landed again on the same spot'] = h.landed === true && h.altitude === 0 && Math.hypot(h.x - sx, h.y - sy) < 1;
    // STOP after it is airborne: hovers in place (normal stop)
    g.issueRightClickOrder(h.x + 300, h.y, false); step(2.5);
    g.commandStop(); step(2); const hx = h.x; step(2);
    o['STOP once airborne halts it in the air (normal Stop, momentum braking kept)'] = h.landed === false && h.state === 'idle' && Math.abs(h.x - hx) < 2 || [h.landed, h.state, h.x - hx];

    // a landing in progress is reversed by a move order
    g.startLanding(h); step(0.5);
    const alt = h.altitude;
    g.issueRightClickOrder(h.x - 300, h.y, false);
    o['a move order during a landing reverses it from the current altitude'] = h.flightDir === 1 && h.landed === false && h.state === 'move' && Math.abs((1 - h.flightTransition / 1.2) - alt) < 0.06;
    step(4);
    o['and flies on'] = h.landed === false && h.altitude === 1;
    g.commandStop(); g.startLanding(h); step(2);

    // SHIFT queue: a move queued on a landed helicopter takes off when it is reached
    const a = { x: h.x + 260, y: h.y - 40 }, b = { x: h.x + 260, y: h.y - 360 };
    g.issueRightClickOrder(a.x, a.y, false); g.shiftDown = true; g.issueRightClickOrder(b.x, b.y, true); g.shiftDown = false;
    o['Shift-queued moves are kept behind the first (auto-takeoff) move'] = h.orders.length >= 1 && h.state === 'move';
    let tq = 0; while (tq < 40 && Math.hypot(h.x - b.x, h.y - b.y) > 40) { step(0.5); tq += 0.5; }
    o['the helicopter flies the whole queue (A then B)'] = Math.hypot(h.x - b.x, h.y - b.y) <= 40 && h.orders.length === 0;
    g.startLanding(h); step(2);
    h.orders = [{ kind: 'move', x: h.x - 200, y: h.y }];
    o['reaching a queued move while landed starts the takeoff'] = g.advanceOrderQueue(h) === true && h.state === 'move' && h.flightDir === 1 && h.landed === false;
    step(2);
    // V14 world update: the larger nyc3 map puts this spot over city blocks — fly back to the clear start spot to land
    g.issueOrders([h], { kind: 'move', x: hq.x - 200, y: hq.y - 150 }, false);
    for (let k = 0; k < 40 && Math.hypot(h.x - (hq.x - 200), h.y - (hq.y - 150)) > 12; k++) step(0.5);
    g.commandStop(); step(1.5); g.startLanding(h); step(2);

    // no fuel: the order is refused, it stays landed (and does not crash)
    h.fuel = 0; select(h);
    const msgs = []; const sr = g.showRadio.bind(g); g.showRadio = (m, ...r) => { msgs.push(m); return sr(m, ...r); };
    g.issueRightClickOrder(h.x + 200, h.y, false); step(1);
    g.showRadio = sr;
    o['without fuel a landed helicopter refuses the move, says why and stays landed (no crash)'] = h.landed === true && h.state !== 'move' && h.hp > 0 && g.entities.includes(h) && msgs.some(m => /NO FUEL/.test(m)) && !msgs.some(m => /LIFTING OFF/.test(m)) || [h.landed, h.state, msgs];
    o['the manual TAKE OFF is refused too without fuel'] = g.startTakeoff(h) === false && h.landed === true;
    h.fuel = h.fuelMax;

    // transport & rappel are untouched
    const r1 = g.createUnit('rifleman', h.x + 40, h.y + 10); sync();
    g.issueOrders([r1], { kind: 'board', targetId: h.id }, false); step(4);
    o['troops still board a landed helicopter'] = h.passengers.includes(r1);
    o['boarding never lifted it off'] = h.landed === true;
    select(h); g.issueRightClickOrder(h.x, h.y - 300, false); step(4);
    o['the loaded helicopter takes off and moves with its passenger'] = h.landed === false && h.passengers.includes(r1);
    g.commandStop(); g.unloadVehiclePassengers(h); step(4);
    o['RAPPEL from the air still works'] = !h.passengers.includes(r1) && g.entities.includes(r1);

    // other units unaffected
    const hum = g.entities.find(e => e.faction === 'player' && e.type === 'humvee');
    select(hum); g.issueRightClickOrder(hum.x + 120, hum.y, false);
    o['ground vehicles move as before'] = hum.state === 'move';
    const bomber = heli('bomber', 0, -400, false); select(bomber); g.issueRightClickOrder(bomber.x + 400, bomber.y, false);
    o['planes take move orders as before (never "landed")'] = bomber.state === 'move' && !bomber.landed;

    // save / load
    const h2 = heli('apache', 150, -260, true);
    select(h2); g.issueRightClickOrder(h2.x, h2.y - 400, false); g.shiftDown = true; g.issueRightClickOrder(h2.x + 200, h2.y - 400, true); g.shiftDown = false; step(0.3);
    const id2 = h2.id;
    o['save / load during an automatic takeoff'] = saveLoad() === true;
    const L = byId(id2);
    o['the loaded helicopter keeps its takeoff, move and queue'] = !!L && L.landed === false && L.state === 'move' && L.orders.length === 1;
    step(3);
    o['and finishes the takeoff after loading'] = L.altitude === 1 && L.flightTransition === 0;
`);

await run('Section 2: Control Panel dropdown', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; sync();
    o['the old TAC MAP button is gone'] = !$('btn-tacmap');
    const cb = $('btn-control-panel'), menu = $('cp-menu');
    o['a CONTROL PANEL button sits in the top bar, right side'] = shown(cb) && hits(cb) && $('top-bar').contains(cb) && /CONTROL PANEL/.test(cb.textContent) && R(cb).left > window.innerWidth / 2;
    o['the dropdown is closed at the start'] = !shown(menu) && g.cpOpen === false;
    cb.click();
    const items = [...menu.querySelectorAll('.cp-item')];
    o['clicking it opens the dropdown'] = shown(menu) && g.cpOpen === true && cb.getAttribute('aria-expanded') === 'true';
    // V13: Data Logs, then Statistics; V14 (guidebook update): Railway Network and Guidebook -> six screens
    o['it lists exactly Tactical Map, Tech Tree (and, since V13 / V14, Data Logs, Statistics, Railway Network, Guidebook)'] = items.length === 7 && /TACTICAL MAP/.test(items[0].textContent) && /TECH TREE/.test(items[1].textContent) && /CONTRACTS/.test(items[2].textContent) && /DATA LOGS/.test(items[3].textContent) && /STATISTICS/.test(items[4].textContent) && /RAILWAY NETWORK/.test(items[5].textContent) && /GUIDEBOOK/.test(items[6].textContent);   // Contracts: + CONTRACTS (3rd)
    o['entries are on screen, clickable, compact and enabled'] = items.every(i => shown(i) && hits(i) && onScreen(R(i)) && !i.disabled && !i.classList.contains('disabled')) && R(menu).height < 310 && R(menu).width < 320;   // Contracts: seven entries
    items[0].click();
    o['Tactical Map opens the Tactical Operations Map'] = g.tacOpen === true && $('tacmap-modal').style.display === 'flex';
    o['the dropdown closed and the button shows a screen is open'] = !shown(menu) && g.cpOpen === false && cb.classList.contains('active-tac');
    g.closeTacticalMap();
    o['closing the map clears the button state'] = !cb.classList.contains('active-tac');
    cb.click(); menu.querySelector('.cp-item[data-entry="techtree"]').click();
    o['Tech Tree opens the Technology Tree'] = g.techOpen === true && $('tech-modal').style.display === 'flex' && !shown(menu);
    o['the tree shows the existing technologies (states, costs untouched)'] = document.querySelectorAll('.tech-node').length === TECH_TREE.length && g.techState(TECH_TREE.find(n => n.key === 'ballistics')).state === 'locked';
    g.closeTechTree();
    // outside click closes it and does nothing else on the battlefield
    const u = g.entities.find(e => e.faction === 'player' && e.type === 'rifleman'); select(u);
    cb.click();
    const c = g.canvas, cr = c.getBoundingClientRect();
    c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: cr.left + cr.width / 2, clientY: cr.top + cr.height / 2 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: cr.left + cr.width / 2, clientY: cr.top + cr.height / 2 }));
    o['a click outside closes the dropdown'] = g.cpOpen === false && !shown(menu);
    o['that click does not select, deselect or command anything'] = g.selectedIds.size === 1 && g.selectedIds.has(u.id) && !g.isDragging && u.state !== 'move';
    cb.click(); cb.click();
    o['clicking the button again closes it (no stuck menu)'] = g.cpOpen === false;
    cb.click(); key('Escape', 'Escape');
    o['Esc closes it'] = g.cpOpen === false;
    cb.click(); key('KeyQ', 'q');
    o['Q closes it first and keeps the selection'] = g.cpOpen === false && g.selectedIds.has(u.id);
    cb.click(); key('Tab', 'Tab');
    o['Tab still opens the Tactical Map (and closes the dropdown)'] = g.tacOpen === true && g.cpOpen === false;
    key('Tab', 'Tab');
    o['Tab closes it again'] = g.tacOpen === false;
    // Armory access stays
    const arm = g.createBuilding('armory', hq.x + 260, hq.y - 200, false); sync(); select(arm);
    o['the Armory still offers TECH TREE [T]'] = !!btn('T') && /TECH TREE/.test(btn('T').textContent);
    btn('T').click();
    o['and it opens the same Technology Tree'] = g.techOpen === true;
    o['research still works (needs the Armory, unchanged costs)'] = g.buyTech('ballistics') === true && g.upgrades.ballistics === true;
    g.closeTechTree();
    // extensible: a new entry is one line in CONTROL_PANEL_ENTRIES
    let opened = 0;
    CONTROL_PANEL_ENTRIES.push({ key: '__test', label: 'TEST SCREEN', icon: 'ops_intel', desc: 'test', open: () => { opened++; }, isOpen: () => false });
    g.buildControlPanelMenu(); cb.click();
    const ti = menu.querySelector('.cp-item[data-entry="__test"]'); ti.click();
    o['a new entry added to CONTROL_PANEL_ENTRIES appears and works (no handler duplication)'] = !!ti && opened === 1 && menu.querySelectorAll('.cp-item').length === 8;   // Contracts: 7 entries + the test one
    CONTROL_PANEL_ENTRIES.pop(); g.buildControlPanelMenu();
    o['save / load'] = saveLoad() === true;
    cb.click();
    o['after a load the menu is the same (7 entries since the contracts update) and opens once per click'] = g.cpOpen === true && menu.querySelectorAll('.cp-item').length === 7;
    menu.querySelectorAll('.cp-item')[0].click();
    o['and still opens the Tactical Map'] = g.tacOpen === true; g.closeTacticalMap();
    o['the dropdown state is not saved'] = !('cpOpen' in JSON.parse(JSON.stringify(g.serializeGame().state || {})));
`);

await run('Section 2b: Control Panel on a small screen', {}, `
    const cb = $('btn-control-panel'), bar = $('top-bar');
    o['the top bar does not overflow at 1024 px'] = bar.scrollWidth <= bar.clientWidth + 1;
    o['the CONTROL PANEL button is visible with its label'] = shown(cb) && hits(cb) && /CONTROL PANEL/.test(cb.textContent);
    cb.click();
    o['the dropdown fits on screen'] = onScreen(R('cp-menu')) && [...document.querySelectorAll('.cp-item')].every(i => hits(i));
`, { width: 1024, height: 640 });

await run('Section 3: New York only (map selection) & old saves', {}, `
    g.openHome('map'); g.buildMapCards();
    const cards = document.querySelectorAll('#map-cards .map-card');
    const txt = $('map-cards').textContent;
    o['the CITY MAP tab offers only the New York map'] = cards.length === 1 && /Manhattan/.test(txt) && !/Brooklyn|Chicago/.test(txt) && cards[0].classList.contains('selected');
    o['no empty placeholders in the list'] = [...cards].every(c => c.querySelector('canvas') && c.textContent.trim().length > 10);
    o['V14: the Infinite Map Mode choice is gone (New York standard map only)'] = document.querySelectorAll('.mode-btn').length === 0;
    o['no obsolete map names anywhere on the home screen'] = !/Brooklyn|Chicago/i.test($('start-modal').textContent.replace(/Brooklyn Bridge|Brooklyn Crossing/g, ''));
    localStorage.setItem('deadzone_settings', JSON.stringify(Object.assign({}, DEFAULT_SETTINGS, { mapId: 'chicago' })));
    o['a remembered Chicago choice falls back to New York'] = g.loadSettings().mapId === 'manhattan';
    g.closeHome();
    g.settings.mapId = 'brooklyn'; g.startNewGame(); g.paused = true;
    o['a new standard game is always New York (designed island)'] = g.mapId === 'manhattan' && g.layoutId === 'nyc4';   // V14 (New Jersey Sector): nyc4   // V14 world update: nyc3
    // an old Brooklyn save (made while the map existed) still loads
    MAP_DEFS.brooklyn.retired = false; g.settings.mapId = 'brooklyn'; g.startNewGame(); g.paused = true; MAP_DEFS.brooklyn.retired = true;
    o['(setup) a Brooklyn game as an older build made it'] = g.mapId === 'brooklyn' && g.layoutId === 'island';
    g.openHome('saves'); const saved = g.saveToSlot('slot3', false); g.closeHome();
    g.settings.mapId = 'manhattan'; g.startNewGame(); g.paused = true;
    g.openHome('saves'); const loaded = g.loadFromSlot('slot3'); g.closeHome(); g.paused = true;
    o['an old Brooklyn save still loads and plays on its own map'] = saved && loaded && g.mapId === 'brooklyn' && g.layoutId === 'island' && g.running === true;
    step(3);
    o['and keeps running'] = g.running === true && !g.gameOver;
    g.openHome('map'); g.buildMapCards();
    o['loading it does not bring the map back into the new-game list'] = document.querySelectorAll('#map-cards .map-card').length === 1 && document.querySelector('#map-cards .map-card').classList.contains('selected');
    g.closeHome(); g.startNewGame(); g.paused = true;
    o['the next NEW GAME after it is New York again'] = g.mapId === 'manhattan' && g.layoutId === 'nyc4';
    g.closeHome();
`);

// V14 (guidebook update): Infinite Map Mode was removed from the game — this suite's infinite-mode scenario is gone (tests/v14-3.mjs checks the removal).
await run('Section 4: pixel-art action buttons & icons', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; g.cheats.infiniteResources = true;
    const mk = (t, dx, dy) => g.createBuilding(t, hq.x + dx, hq.y + dy, true);
    const blds = ['barracks', 'battalionhq', 'motorpool', 'armory', 'artillery', 'silo', 'turret', 'collector', 'watchtower', 'housing', 'medictent', 'airbase'].map((t, i) => mk(t, -500 + (i % 4) * 260, 300 + Math.floor(i / 4) * 200));
    const wall = mk('wall', -560, -240), gate = mk('gate', -528, -240);
    const units = ['rifleman', 'shotgunner', 'sniper', 'heavy', 'medic', 'mechanic', 'fooddelivery', 'engineer'].map((t, i) => g.createUnit(t, hq.x - 200 + i * 30, hq.y - 200));
    const vehs = ['supplytruck', 'heavysupply', 'trackedsupply', 'abrams', 'rockettruck'].map((t, i) => g.createVehicle(t, hq.x - 200 + i * 60, hq.y - 280));
    const hl = heli('chinook_transport', 200, -300, false); const r1 = g.createUnit('rifleman', hl.x, hl.y); g.removeEntityQuiet(r1); hl.passengers.push(r1);
    const fl = g.createSpecialItem('airstrike'); fl.state = 'carried'; fl.holderId = units[0].id; units[0].itemIds = [fl.id];
    const rd = g.createSpecialItem('radio'); rd.state = 'carried'; rd.holderId = units[5].id; units[5].itemIds = [rd.id];
    sync();
    const contexts = [[hq], ...blds.map(b => [b]), [wall], [gate], [wall, gate], ...units.map(u => [u]), ...vehs.map(v => [v]), [hl], [units[0], vehs[0], hl]];
    const allKeys = new Set(), cats = new Set(); let total = 0, bad = [], emoji = [], noCat = 0, overflow = [], twoCols = true;
    for (const ctx of contexts) {
        select(...ctx); g.updateCommandGrid();
        const grid = $('command-grid');
        if (getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length !== 2) twoCols = false;
        for (const b of grid.querySelectorAll('.cmd-btn')) {
            total++;
            const img = b.querySelector('.cmd-icon img');
            const k = img && img.dataset.icon;
            if (!img || !k || k === 'generic' || !img.src.startsWith('data:image/png')) bad.push(ctx[0].type + ':' + b.textContent.trim());
            else allKeys.add(k);
            if (EMOJI.test(b.textContent)) emoji.push(b.textContent.trim());
            if (!b.dataset.cat) noCat++; else cats.add(b.dataset.cat);
            const lb = b.querySelector('.cmd-label'); if (lb.scrollWidth > lb.clientWidth + 1) overflow.push(lb.textContent);
        }
    }
    o['every command in ' + contexts.length + ' selection types has a purpose-built pixel icon (' + total + ' buttons, ' + allKeys.size + ' different icons)'] = total > 150 && bad.length === 0 || bad.slice(0, 4);
    o['no emoji left on any command button'] = emoji.length === 0 || emoji.slice(0, 4);
    o['buttons carry a category (accent colour) and do not all look the same (' + cats.size + ' categories)'] = noCat === 0 && cats.size >= 7;
    o['the action panel keeps exactly two columns'] = twoCols;
    o['no label is cut sideways'] = overflow.length === 0 || overflow.slice(0, 4);
    // the icon set itself
    const keys = Object.keys(UI_ICON_DEFS); const urls = keys.map(k => uiIconURL(k));
    const blank = keys.filter(k => { const cv = document.createElement('canvas'); cv.width = 18; cv.height = 18; const cx = cv.getContext('2d'); UI_ICON_DEFS[k].draw(uiPainter(cx)); const d = cx.getImageData(0, 0, 18, 18).data; let n = 0; for (let j = 3; j < d.length; j += 4) if (d[j]) n++; return n < 12; });
    o['every icon (' + keys.length + ') renders a pixel image'] = urls.every(u => u.startsWith('data:image/png')) && blank.length === 0 || blank;
    o['icons are distinct (store-in-HQ deliberately reuses return-to-HQ)'] = new Set(urls).size >= keys.length - 1;
    o['icons are cached (rendered once)'] = uiIconURL('stop') === uiIconURL('stop') && Object.keys(UI_ICON_CACHE).length >= keys.length;
    o['an unknown key or a stray emoji never shows an emoji — the generic stencil'] = uiIconKey('no_such_icon') === 'generic' && uiIconKey('🚁') === 'generic' && !EMOJI.test(uiIconHTML('🚁'));
    // static controls
    const statics = ['btn-zoom-in', 'btn-zoom-out', 'btn-pause', 'btn-center-hq', 'btn-control-panel', 'btn-mute', 'btn-help', 'btn-create-group', 'btn-intel', 'btn-cheats', 'btn-saveload'];
    o['top bar & left controls use pixel icons, no emoji'] = statics.every(id => $(id).querySelector('img.px-ico') && !EMOJI.test($(id).textContent) && $(id).classList.contains('px-btn'));
    o['formation buttons use pixel icons'] = [...document.querySelectorAll('.form-btn[data-formation]')].every(b => b.querySelector('img.px-ico') && !EMOJI.test(b.textContent));
    o['the Control Panel entries use pixel icons'] = [...document.querySelectorAll('.cp-item')].every(b => b.querySelector('img.px-ico') && !EMOJI.test(b.textContent));
    g.paused = false; g.togglePause(); const pt = $('btn-pause').textContent, pi = $('btn-pause').querySelector('img').dataset.icon; g.togglePause();
    o['PAUSE / RESUME switch text and icon without losing it'] = /RESUME/.test(pt) && pi === 'play' && $('btn-pause').querySelector('img').dataset.icon === 'pause' && /^PAUSE/.test($('btn-pause').textContent);
    g.paused = true;
    $('btn-mute').click(); const mi = $('btn-mute').querySelector('img').dataset.icon, mt = $('btn-mute').textContent; $('btn-mute').click();
    o['SFX ON / OFF switches icon and label'] = mi === 'sfx_off' && /SFX: OFF/.test(mt) && /SFX: ON/.test($('btn-mute').textContent);
    g.toggleIntel(); const it = $('btn-intel').textContent; g.toggleIntel();
    o['INTEL toggle keeps its icon'] = /INTEL: OFF/.test(it) && !!$('btn-intel').querySelector('img');
    // item actions
    select(units[5]); g._selItemId = rd.id; g.updateSelectionUI();
    const ib = [...document.querySelectorAll('#item-inv .item-btn')];
    o['item actions (EQUIP / DROP / STORE IN HQ / INSTALL) have pixel icons and their labels'] = ib.length >= 3 && ib.every(b => b.querySelector('img.px-ico') && !EMOJI.test(b.textContent)) && ib.some(b => /EQUIP/.test(b.textContent)) && ib.some(b => /DROP/.test(b.textContent)) && ib.some(b => /STORE IN HQ/.test(b.textContent));
    ib.find(b => /^EQUIP/.test(b.textContent.trim())).click();
    o['and still work'] = rd.equipped === true;
    g._selItemId = null;
    // Tactical-Map mission buttons & tech tree nodes
    g.openTacticalMap(); g.tacSelectGroup('artillery'); g.refreshTacPanel(true);
    const tm = [...document.querySelectorAll('#tac-modes .tac-mode')];
    o['Tactical-Map mission & pattern buttons use pixel icons'] = tm.length >= 5 && tm.every(b => b.querySelector('img') && !EMOJI.test(b.textContent));
    g.closeTacticalMap(); g.openTechTree();
    o['Tech Tree nodes use pixel icons'] = [...document.querySelectorAll('.tech-node')].every(n => n.querySelector('img') && !EMOJI.test(n.querySelector('.tn-icon').textContent));
    g.closeTechTree();
    // states
    select(units[0]); g.updateCommandGrid();
    o['normal state: an available command is neither disabled nor active'] = !btn('X').classList.contains('disabled') && !btn('X').classList.contains('active');
    g.commandStrictTarget();
    o['active state: STRICT TARGET is lit while choosing the target'] = btn('V').classList.contains('active');
    g.cancelActiveAction(); select(units[0]);
    fl.readyAt = g.elapsedTime + 30; g.updateCommandGrid();
    const a10 = btn('N'), cd = parseFloat(a10.style.getPropertyValue('--cd'));
    o['cooldown state: the A-10 button shows its remaining cooldown on the icon plate'] = a10.classList.contains('cooldown') && a10.classList.contains('disabled') && cd > 40 && cd < 60 && a10.querySelector('img').dataset.icon === 'cooldown';
    fl.readyAt = 0; g.updateCommandGrid();
    o['and is ready again afterwards'] = !btn('N').classList.contains('cooldown') && btn('N').querySelector('img').dataset.icon === 'airstrike';
    g.cheats.infiniteResources = false; g.scrap = 0; g.fuel = 0; select(blds[0]);
    const dis = [...document.querySelectorAll('#command-grid .cmd-btn.disabled')];
    o['disabled state: unaffordable commands are greyed (hatched plate, grey icon)'] = dis.length > 0 && dis.every(b => getComputedStyle(b.querySelector('img')).filter.includes('grayscale'));
    const before = g.entities.length; dis[0].click();
    o['a disabled command does nothing when clicked'] = g.entities.length === before && (g.productionQueue || []).length === 0;
    g.cheats.infiniteResources = true;
    // tooltip still explains the button
    select(units[0]); btn('X').dispatchEvent(new MouseEvent('mouseenter'));
    o['tooltips still name and explain each button'] = $('cmd-tooltip').style.display === 'block' && /Stop/.test($('tt-title').textContent) && $('tt-desc').textContent.length > 10;
    btn('X').dispatchEvent(new MouseEvent('mouseleave'));
    // hotkeys and actions unchanged
    units[0].state = 'move'; units[0].targetPos = { x: units[0].x + 300, y: units[0].y };
    key('KeyX', 'x');
    o['hotkeys still trigger the same commands'] = units[0].state === 'idle';
    // a future action only needs an icon key
    o['a future command slot only needs an icon key (category & art come from the registry)'] = uiIconCat('repair') === 'support' && uiIconCat('stop') === 'control' && /data-icon="repair"/.test(uiIconHTML('repair'));
    // the version stays V11
    o['the displayed version is the central constant (V15 since the V15 checklist)'] = GAME_VERSION === 'V15';
`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V11.6 checks passed');
process.exit(failed ? 1 : 0);
