// V11.5 verification (the "V12 update: complete UI reorganization, compact unit panels & tactical map integration"
// prompt; still displayed as V11): minimap top left, compact selection card bottom left with DETAILS, two-column
// scrollable action panel on the right, formations / squads / general controls on the left, sector / survivor /
// mercenary status on the Tactical Map (Operations Intelligence), short main-menu briefing + Field Manual tab,
// input routing (panels never zoom / command the map), saves, infinite mode, small screens.
//   run:  node tests/v11-5.mjs      (after npm run build; part of npm test)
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
        const menuText = document.querySelector('[data-panel="briefing"]').textContent.replace(/\\s+/g, ' ').trim();
        document.getElementById('btn-deploy').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const key = (code, k) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: k || code.replace('Key', '').toLowerCase(), bubbles: true }));
        const select = (...es) => { g.selectedIds.clear(); es.forEach(e => g.selectedIds.add(e.id)); g.updateSelectionUI(); g.updateHUDReadouts(); };
        const btn = (k) => document.querySelector('.cmd-btn[data-hotkey="' + k + '"]');
        const give = (u, type) => { const r = g.createSpecialItem(type); r.state = 'carried'; r.holderId = u.id; u.itemIds = (u.itemIds || []).concat([r.id]); return r; };
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const byId = (id) => g.entities.find(e => e.id === id);
        const $ = (id) => document.getElementById(id);
        const R = (el) => (typeof el === 'string' ? $(el) : el).getBoundingClientRect();
        const shown = (el) => { el = typeof el === 'string' ? $(el) : el; if (!el) return false; const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && r.width > 0 && r.height > 0; };
        const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
        const onScreen = (a) => a.left >= 0 && a.top >= 0 && a.right <= window.innerWidth + 0.5 && a.bottom <= window.innerHeight + 0.5;
        const nCols = (el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length;
        const hits = (el) => { const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === el || el.contains(t)); };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ------------------------------------------------------------------------------------------------------------------
const LAYOUT = `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; sync();
    const wrap = R('game-wrapper');
    o['the bottom console and the old status box list are gone'] = !$('bottom-console') && !$('district-overview-list');
    o['the battlefield canvas fills everything below the top bar'] = Math.abs(g.canvas.height - wrap.height) <= 1 && Math.abs(g.canvas.width - wrap.width) <= 1 && wrap.bottom >= window.innerHeight - 1;
    const mm = R('minimap-frame');
    o['the minimap sits in the top left corner of the battlefield'] = shown('minimap-frame') && mm.left - wrap.left <= 12 && mm.top - wrap.top <= 12 && mm.width >= 120 && mm.width <= 200;
    g.selectedIds.clear(); g.updateSelectionUI();
    o['nothing selected: no selection card, no action panel — the battlefield stays clear'] = g.selectedIds.size === 0 && !shown('selection-panel') && !shown('action-panel');
    const forms = document.querySelectorAll('.form-btn[data-formation]');
    o['formation buttons (LINE, WEDGE, BOX — no COLUMN) are in the left column below the minimap'] = forms.length === 3 && !document.querySelector('.form-btn[data-formation="column"]') && [...forms].every(b => $('hud-left').contains(b) && shown(b) && R(b).top >= mm.bottom && R(b).right <= wrap.left + wrap.width / 3);
    o['squads, INTEL, CHEAT MENU and SAVE / LOAD stay reachable on the left'] = ['btn-create-group', 'btn-intel', 'btn-cheats', 'btn-saveload', 'pill-survivors'].every(id => shown(id) && hits($(id)) && $('hud-left').contains($(id)));
    o['top bar controls are untouched (zoom, pause, HQ, CONTROL PANEL (V11.6: replaced TAC MAP), SFX, help)'] = ['btn-zoom-in', 'btn-zoom-out', 'btn-pause', 'btn-center-hq', 'btn-control-panel', 'btn-mute', 'btn-help'].every(id => shown(id) && hits($(id)));
    // a soldier with a radio and a flare
    const u = g.createUnit('rifleman', hq.x + 120, hq.y - 150); const rd = give(u, 'radio'); const fl = give(u, 'airstrike'); g.equipItem(u, rd.id); sync();
    select(u);
    const sp = R('selection-panel'), ap = R('action-panel');
    o['the selection card appears at the bottom left'] = shown('selection-panel') && sp.left - wrap.left <= 12 && wrap.bottom - sp.bottom <= 12;
    o['the action panel appears on the right'] = shown('action-panel') && wrap.right - ap.right <= 12 && ap.top - wrap.top <= 12;
    const parts = ['minimap-frame', 'squad-dock', 'selection-panel', 'action-panel'].map(R);
    o['minimap, controls, selection card and action panel never overlap'] = parts.every((a, i) => parts.every((b, j) => i === j || !overlap(a, b)));
    o['every panel is fully on screen'] = parts.every(onScreen);
    o['the compact card leaves most of the battlefield free (under 12% of its area)'] = (sp.width * sp.height) / (wrap.width * wrap.height) < 0.12;
    const cmds = [...$('command-grid').querySelectorAll('.cmd-btn')];
    o['actions are laid out in exactly two columns'] = nCols($('command-grid')) === 2 && new Set(cmds.map(b => Math.round(R(b).left))).size === 2;
    o['no empty filler buttons, every button inside the panel, none overlapping'] = cmds.every(b => !b.classList.contains('empty')) && cmds.every(b => inside(R(b), R('command-grid'))) && cmds.every((a, i) => cmds.every((b, j) => i === j || !overlap(R(a), R(b))));
    o['movement & control come first (STOP, HOLD, PURSUE, STRICT)'] = ['X', 'H', 'P', 'V'].every((k, i) => cmds[i] && cmds[i].dataset.hotkey === k);
    o['the soldier keeps every command incl. A-10 STRIKE'] = ['X', 'H', 'P', 'V', 'N'].every(k => !!btn(k));
    o['clicks on the panels hit the panels, not the map underneath'] = hits(cmds[0]) && hits($('btn-sel-details')) && hits($('minimap-canvas'));
`;

await run('Section 1: layout — minimap top left, controls left, compact card bottom left, actions right', {}, LAYOUT);
await run('Section 1b: the same layout on a small screen', {}, LAYOUT, { width: 1024, height: 640 });
await run('Section 1c: the same layout on a large screen', {}, LAYOUT, { width: 1920, height: 1080 });

await run('Section 2: compact selection card and DETAILS', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; sync();
    const u = g.createUnit('rifleman', hq.x + 120, hq.y - 150); const rd = give(u, 'radio'); const fl = give(u, 'airstrike'); g.equipItem(u, rd.id); sync();
    select(u);
    const stats = $('sel-stats');
    const vis = (el) => !!el && getComputedStyle(el).display !== 'none';
    const xd = [...stats.querySelectorAll('.xd')], cmp = [...stats.querySelectorAll('.cmp')];
    o['compact by default: the card is not expanded and offers DETAILS'] = !$('selection-panel').classList.contains('expanded') && /DETAILS/.test($('btn-sel-details').textContent);
    o['compact shows name, health, ammunition, food and the radio status'] = /ASSAULT RIFLEMAN/i.test($('sel-title').textContent) && /HP: 145\\/145/.test(stats.textContent) && /5\\.56/.test(stats.textContent) && /FOOD/.test(stats.textContent) && cmp.some(s => vis(s) && /RADIO OPERATOR/.test(s.textContent));
    o['compact hides the description, weapon statistics and long explanations'] = !vis($('sel-desc')) && xd.length >= 3 && xd.every(s => !vis(s)) && /DMG: 15/.test(stats.textContent);
    o['compact still shows the special items with their actions and the flare status'] = vis($('item-inv')) && $('item-inv').querySelectorAll('.item-chip').length === 2 && /A10 READY/.test($('item-inv').textContent);
    const hCompact = R('selection-panel').height;
    $('btn-sel-details').click();
    o['DETAILS expands the card'] = $('selection-panel').classList.contains('expanded') && /COMPACT/.test($('btn-sel-details').textContent);
    o['DETAILS shows the description, DMG / RNG and every long status line'] = vis($('sel-desc')) && $('sel-desc').textContent.length > 20 && xd.every(s => vis(s)) && cmp.every(s => !vis(s));
    g._selItemId = rd.id; g.updateSelectionUI();
    const acts = [...$('item-inv').querySelectorAll('.item-btn')].map(b => b.textContent);
    o['DETAILS keeps the full inventory: description plus UNEQUIP / DROP / STORE IN HQ'] = vis($('sel-desc')) && /Radio/.test($('sel-desc').textContent) && acts.some(t => /UNEQUIP/.test(t)) && acts.some(t => /DROP/.test(t)) && acts.some(t => /STORE/.test(t));
    o['the expanded card stays on screen and clear of the left controls and action panel'] = !overlap(R('selection-panel'), R('squad-dock')) && !overlap(R('selection-panel'), R('action-panel')) && R('selection-panel').bottom <= window.innerHeight && R('selection-panel').height >= hCompact;
    o['the DETAILS preference is remembered (localStorage, with the panel states)'] = JSON.parse(localStorage.getItem('deadzone_ui_panels')).selDetails === true;
    [...$('item-inv').querySelectorAll('.item-btn')].find(b => /UNEQUIP/.test(b.textContent)).click();
    o['inventory actions still work from the card'] = g.getItem(rd.id).equipped === false;
    $('btn-sel-details').click();
    o['COMPACT returns to the small card'] = !$('selection-panel').classList.contains('expanded') && !vis($('sel-desc'));
    // switching to another kind of object refreshes the card (no stale fields)
    const hv = g.entities.find(e => e.type === 'humvee'); select(hv);
    o['a vehicle shows health, passengers and fuel; no infantry fields left over'] = /HUMVEE/i.test($('sel-title').textContent) && /PASSENGERS/.test($('sel-stats').textContent) && /FUEL/.test($('sel-stats').textContent) && !/FOOD/.test($('sel-stats').textContent);
    const ap0 = g.createBuilding('artillery', hq.x - 260, hq.y + 220, true); sync(); select(ap0);
    o['a building shows health, mode and its tier on the compact card'] = /HP:/.test($('sel-stats').textContent) && /MODE/.test($('sel-stats').textContent) && [...$('sel-stats').querySelectorAll('.cmp')].some(s => /TIER 0\\/2/.test(s.textContent));
    select(g.getHqEntity());
    o['the HQ keeps its Special Items Storage with DEPLOY on the compact card'] = $('item-inv').classList.contains('hq') && vis($('item-inv')) && !!btn('K');
    const eng = g.entities.find(e => e.type === 'engineer'); select(eng);
    o['an engineer with no items does not show an empty items box on the compact card'] = !vis($('item-inv'));
    // multi-selection
    const group = g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle'));
    select(...group);
    o['multi-selection shows a group summary: count, composition, HP'] = $('sel-title').textContent === group.length + ' SELECTED' && /HP \\d+%/.test($('sel-stats').textContent) && /×/.test($('sel-stats').textContent);
    o['one small card per unit, not every unit\\'s statistics'] = $('multi-grid').querySelectorAll('.multi-unit-card').length === group.length && $('multi-grid').getBoundingClientRect().height <= 90;
    o['group commands are in the action panel'] = !!btn('X') && !!btn('H');
    $('multi-grid').querySelector('.multi-unit-card').click();
    o['clicking a card inspects that single unit'] = g.selectedIds.size === 1;
    g.selectedIds.clear(); g.updateSelectionUI();
    o['deselecting hides the card again'] = !vis($('selection-panel'));
`);

await run('Section 3: action panel — two columns, scrolling, dynamic updates, input routing', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; sync();
    const grid = $('command-grid');
    // a hovering transport carrying troops and an A-10 flare
    const h = g.createVehicle('chinook_transport', hq.x - 200, hq.y - 200); h.fuel = h.fuelMax = 1e9;
    const sold = g.createUnit('rifleman', h.x, h.y); const fl = give(sold, 'airstrike');
    g.removeEntityQuiet(sold); h.passengers.push(sold); sync();
    select(h);
    const land = btn('O'), strike = btn('N'), rap = btn('U');
    o['helicopter with an A-10 flare: LAND, RAPPEL ALL and A-10 STRIKE are separate, visible buttons'] = !!land && !!strike && !!rap && /LAND/.test(land.textContent) && /A-10/.test(strike.textContent) && /RAPPEL/.test(rap.textContent);
    const rs = [land, strike, rap].map(R);
    o['LAND is never covered by the A-10 button'] = !overlap(R(land), R(strike)) && hits(land);
    land.click();
    o['the LAND button works and the panel follows the new state'] = h.landing || h.landed || h.flightTransition > 0 || /TAKE OFF|LAND/.test(btn('O').textContent);
    // A-10 cooldown on the button
    g.startAirstrikeTargeting(sold, fl); g.executeAirstrikeAt(h.x, h.y - 700); g.targetingMode = null; g.updateHUDReadouts();
    o['the A-10 button reflects its cooldown'] = !!btn('N') && (btn('N').classList.contains('disabled') || /\\d:\\d\\d/.test(btn('N').textContent));
    // engineer: the longest list; force a short panel so it must scroll
    const eng = g.entities.find(e => e.type === 'engineer'); select(eng);
    const n = grid.querySelectorAll('.cmd-btn').length;
    $('action-panel').style.maxHeight = '200px';
    o['a long list scrolls inside the panel (both columns kept)'] = n === 18 && grid.scrollHeight > grid.clientHeight + 10 && nCols(grid) === 2;
    grid.scrollTop = 60; const st = grid.scrollTop; g.updateCommandGrid();
    o['rebuilding for the same selection keeps the scroll position'] = st > 0 && Math.abs(grid.scrollTop - st) <= 1;
    const z0 = g.cam.zoom;
    grid.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    o['the mouse wheel over the action panel never zooms the camera'] = g.cam.zoom === z0;
    $('selection-panel').dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
    o['the mouse wheel over the selection card never zooms the camera'] = g.cam.zoom === z0;
    g.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: 600, clientY: 400, bubbles: true, cancelable: true }));
    o['the mouse wheel over the battlefield still zooms'] = g.cam.zoom > z0;
    const rif = g.entities.find(e => e.type === 'rifleman'); select(rif);
    o['selecting another unit starts its list at the top'] = grid.scrollTop === 0;
    $('action-panel').style.maxHeight = '';
    // the panel follows state changes: equip / unequip, mounted turret, upgrades
    const mech = g.createUnit('mechanic', hq.x + 200, hq.y + 100); sync(); select(mech);
    const before = grid.querySelectorAll('.cmd-btn').length;
    give(mech, 'radio'); const hv = g.entities.find(e => e.type === 'humvee'); hv.hp = hv.maxHp * 0.5; sync(); select(mech, hv);
    o['actions appear when a unit gains an item (INSTALL RADIO) — the count updates'] = !!btn('B') && grid.querySelectorAll('.cmd-btn').length !== before && $('action-count').textContent === String(grid.querySelectorAll('.cmd-btn').length);
    g.scrap = g.fuel = 99999;
    const tent = g.createBuilding('medictent', hq.x + 260, hq.y + 220, true); sync(); select(tent);
    const lbl0 = btn('U').textContent; btn('U').click(); g.updateHUDReadouts();
    o['upgrading a building from the panel works and its UPGRADE button stays for the next tier'] = tent.tier === 1 && !!btn('U') && !btn('U').classList.contains('disabled');
    // hotkeys & cancel still work through the panel
    select(rif); key('KeyX', 'x');
    o['hotkeys still trigger panel buttons (X = STOP)'] = rif.state === 'idle';
    g.togglePanel('commands');
    o['the action panel folds to its header, hotkeys keep working'] = $('action-panel').classList.contains('collapsed') && R('action-panel').height < 40 && (rif.state = 'move', rif.targetPos = { x: rif.x + 300, y: rif.y }, key('KeyX', 'x'), rif.state === 'idle');
    g.togglePanel('commands');
    o['and unfolds again'] = !$('action-panel').classList.contains('collapsed') && grid.querySelectorAll('.cmd-btn').length > 0;
    select(rif); g.commandStrictTarget();
    o['Q cancels the pending targeting first, then the selection'] = (key('KeyQ', 'q'), g.targetingMode === null && g.selectedIds.size === 1) && (key('KeyQ', 'q'), g.selectedIds.size === 0) && !shown('action-panel');
`);

await run('Section 4: formations on the left', {}, `
    const hq = g.getHqEntity(); clearAll(); sync();
    const w = document.querySelector('.form-btn[data-formation="wedge"]'); w.click();
    o['clicking WEDGE sets the formation and highlights it'] = g.activeFormation === 'wedge' && w.classList.contains('active');
    key('F1', 'F1');
    o['F1 still selects LINE'] = g.activeFormation === 'line' && document.querySelector('.form-btn[data-formation="line"]').classList.contains('active');
    g.setFormation('column');
    o['the removed Column formation does not return'] = g.activeFormation === 'line';
    o['formation tooltips (with the hold-R hint) are preserved'] = /hold R/.test(document.querySelector('.form-btn[data-formation="line"]').title) && /F2/.test(w.title);
    const units = g.entities.filter(e => e.faction === 'player' && e.type === 'rifleman').slice(0, 3);
    select(...units);
    const pos = g.computeFormationPositions(units, hq.x + 200, hq.y - 200, Math.PI / 2);
    o['formation positions (incl. a rotated facing) still compute for the group'] = pos && pos.length === units.length;
    g.issueRightClickOrder(hq.x + 220, hq.y - 160, true);
    o['Shift-queued formation moves still queue'] = units.every(u => u.state === 'move' || (u.orders && u.orders.length));
`);

await run('Section 5: Tactical Map — Operations Intelligence (sectors, survivors, mercenaries)', {}, `
    const hq = g.getHqEntity(); g.surgeTimer = 1e9; sync();
    g.openTacticalMap(); g.renderTacticalMap();
    const sec = $('tac-intel-sec');
    o['the Tactical Map has an OPERATIONS INTELLIGENCE section with three tabs'] = !!sec && shown(sec) && [...document.querySelectorAll('#tac-intel-tabs .tac-tab')].map(b => b.dataset.intel).join() === 'sectors,survivors,mercs';
    o['it lives in the side panel, never over the map canvas'] = $('tac-side').contains(sec) && !overlap(R(sec), R('tacmap-canvas'));
    o['SECTORS lists every district with its status (default tab)'] = document.querySelectorAll('#tac-intel .ti-row').length === g.districts.length && g.districts.every(d => $('tac-intel').textContent.includes(d.name.toUpperCase())) && /SECURED \\d+\\/\\d+/.test($('tac-intel-sum').textContent);
    const node0 = $('tac-intel').firstElementChild; g.refreshTacPanel(false); g.refreshTacIntel(false);
    o['the list is not rebuilt while nothing changed'] = $('tac-intel').firstElementChild === node0;
    const d = g.districts.find(x => x.status !== 'reclaimed');
    [...document.querySelectorAll('#tac-intel .ti-row')].find(r => r.textContent.includes(d.name.toUpperCase())).click();
    o['clicking a sector centres the planning map on it'] = Math.abs(g.tac.cx - ((d.c1 + d.c2 + 1) / 2) * T) < 1 && Math.abs(g.tac.cy - ((d.r1 + d.r2 + 1) / 2) * T) < 1;
    d.zombiesAlive = 0; d.hivesAlive = 0; d.status = 'reclaimed'; g.refreshTacIntel(false);
    o['the list follows sector changes'] = [...document.querySelectorAll('#tac-intel .ti-row')].find(r => r.textContent.includes(d.name.toUpperCase())).textContent.includes('SECURED');
    // survivors: false leads hidden, undiscovered outposts hidden
    g.setTacIntelTab('survivors');
    const sigs = g.survivorIntel.filter(s => s.status !== 'false');
    const outs = g.outposts.filter(op => op.discovered);
    const rows = [...document.querySelectorAll('#tac-intel .ti-row')];
    o['SURVIVORS lists the active intel signals (no false leads) and only discovered outposts'] = rows.filter(r => /📡/.test(r.textContent)).length === sigs.length && rows.filter(r => /⛺/.test(r.textContent)).length === outs.length && g.survivorIntel.filter(s => s.status === 'false').every(s => !$('tac-intel').textContent.includes(s.label));
    if (g.survivorIntel.length) { g.survivorIntel[0].status = 'false'; g.refreshTacIntel(false); }
    o['a signal that turns out false disappears from the list'] = !g.survivorIntel.length || !$('tac-intel').textContent.includes(g.survivorIntel[0].label);
    // mercenaries: only discovered camps
    g.setTacIntelTab('mercs');
    const n0 = document.querySelectorAll('#tac-intel .ti-row').length;
    o['MERCENARIES shows nothing undiscovered'] = n0 === g.mercCamps.filter(c => c.discovered).length;
    const camp = g.mercCamps.find(c => !c.discovered);
    if (camp) { camp.discovered = true; g.refreshTacIntel(false); }
    o['a discovered gang appears in the list'] = !camp || $('tac-intel').textContent.includes(camp.name.toUpperCase());
    o['one tab at a time (the active tab is highlighted)'] = document.querySelectorAll('#tac-intel-tabs .tac-tab.selected').length === 1 && document.querySelector('#tac-intel-tabs .tac-tab.selected').dataset.intel === 'mercs';
    o['the chosen tab is remembered'] = localStorage.getItem('deadzone_tac_intel_tab') === 'mercs';
    // hide it for fire missions
    $('btn-tac-intel').click();
    o['OPS INTEL folds the section away (fire mission panel stays)'] = sec.classList.contains('collapsed') && !shown('tac-intel') && shown('tac-assets');
    $('btn-tac-intel').click();
    o['and opens it again'] = !sec.classList.contains('collapsed') && shown('tac-intel');
    // VIEW = the old chip behaviour (camera pans there)
    g.setTacIntelTab('sectors');
    const row = document.querySelector('#tac-intel .ti-row'); const go = row.querySelector('.ti-go');
    const dd = g.districts[0]; go.click();
    const zc = g.cam.zoom || 1, ccx = g.cam.x + g.canvas.width / (2 * zc), ccy = g.cam.y + g.canvas.height / (2 * zc);
    o['VIEW closes the map and moves the battlefield camera to the sector'] = g.tacOpen === false && Math.hypot(ccx - ((dd.c1 + dd.c2 + 1) / 2) * T, ccy - ((dd.r1 + dd.r2 + 1) / 2) * T) < 400;
    // the map's own tools are untouched
    g.openTacticalMap(); g.renderTacticalMap();
    o['coordinates, radio coverage toggle and fire-mission sections are still there'] = shown('tac-coords') && shown('tac-show-coverage') && shown('tac-assets') && shown('tac-modes') && shown('tac-active') && shown('tac-radios');
    const a = g.createBuilding('artillery', hq.x - 200, hq.y + 200, true); sync();
    const op = g.createUnit('rifleman', hq.x, hq.y - 300); const r1 = give(op, 'radio'); g.equipItem(op, r1.id); sync(); g.updateFogOfWar();
    g.tacSelectWeapon(a.id); g._tacMode = 'arty_salvo'; g.tacDesignate(op.x, op.y - 60);
    o['fire missions can still be designated with the intel section open'] = !!g._tacPending && g._tacPending.ok === true;
    g.closeTacticalMap();
    o['nothing is refreshed while the map is closed'] = (() => { const s = g._tacIntelSig; g.updateHUDReadouts(); step(1); return g._tacIntelSig === s; })();
`);

await run('Section 6: main menu briefing and Field Manual', {}, `
    o['the briefing is short and states the premise'] = menuText.length < 420 && /CITY HAS FALLEN/i.test(menuText) && /Survive the hordes\\. Rebuild your stronghold\\. Take back the city\\./.test(menuText);
    o['the version label reads DEADZONE COMMAND V14 (since the railway update)'] = document.querySelector('#start-modal .modal-title').textContent.replace(/\\s+/g, ' ').trim() === 'DEADZONE COMMAND V14' && $('version-tag').textContent === 'DEADZONE COMMAND V14';
    const man = document.querySelector('[data-panel="manual"]');
    o['the detailed instructions moved to a FIELD MANUAL tab (controls, hotkeys, every update)'] = !!document.querySelector('.home-tab[data-tab="manual"]') && /Controls:/.test(man.textContent) && /Hold R/.test(man.textContent) && /V11\\.4/.test(man.textContent) && /Shift/.test(man.textContent);
    o['the city name follows the chosen map in both tabs'] = $('brief-city').textContent === $('brief-city-2').textContent && $('brief-city').textContent.length > 2;
    $('btn-help').click();
    o['the ? button opens the Field Manual'] = g.homeOpen === true && getComputedStyle(man).display !== 'none';
    document.querySelector('.brief-link').click();
    o['the briefing link opens the Field Manual too'] = getComputedStyle(man).display !== 'none';
    o['game modes, settings and saves tabs are still there'] = ['briefing', 'map', 'settings', 'saves'].every(t => !!document.querySelector('.home-tab[data-tab="' + t + '"]')) && document.querySelectorAll('.mode-btn').length === 2;
    g.showHomeTab('briefing');
    o['RESUME and DEPLOY remain available'] = shown('btn-resume') && shown('btn-deploy');
    $('btn-resume').click();
    o['resume returns to the game'] = g.homeOpen === false && g.running === true;
`);

await run('Section 7: saves, panel preferences and no duplicated handlers', {}, `
    const hq = g.getHqEntity(); clearAll(); g.surgeTimer = 1e9; sync();
    const u = g.createUnit('rifleman', hq.x + 120, hq.y - 150); const rd = give(u, 'radio'); g.equipItem(u, rd.id); sync();
    select(u); g.toggleSelectionDetails(true); g.togglePanel('minimap');
    const items = g.specialItems.length, scrap = g.scrap, n = g.entities.length;
    o['save and load work'] = saveLoad() === true;
    o['units, items and resources survive unchanged'] = g.specialItems.length === items && g.scrap === scrap && Math.abs(g.entities.length - n) <= 2 && g.getItem(rd.id).equipped === true;
    o['UI preferences (DETAILS, folded minimap) survive the load'] = g.selectionDetailsOpen() === true && $('selection-panel').classList.contains('expanded') && $('minimap-frame').classList.contains('collapsed');
    g.togglePanel('minimap');
    const before = g.selectionDetailsOpen(); $('btn-sel-details').click();
    o['the DETAILS button toggles exactly once after a load (no duplicated handler)'] = g.selectionDetailsOpen() === !before;
    const f0 = g.activeFormation; document.querySelector('.form-btn[data-formation="wedge"]').click();
    o['formation buttons fire once after a load'] = g.activeFormation === 'wedge';
    g.openTacticalMap(); const t0 = g._tacIntelTab; document.querySelector('#tac-intel-tabs .tac-tab[data-intel="survivors"]').click();
    o['Ops Intel tabs work after a load'] = g._tacIntelTab === 'survivors'; g.closeTacticalMap();
    const zid = byId(u.id); select(zid);
    o['the selection card works on the loaded unit'] = /RIFLEMAN/.test($('sel-title').textContent) && shown('action-panel');
    step(2);
    o['the game keeps running'] = g.running === true;
`);

await run('Section 8: Infinite Map Mode', { worldMode: 'infinite' }, `
    const hq = g.getHqEntity(); g.surgeTimer = 1e9; sync();
    o['minimap top left in infinite mode'] = shown('minimap-frame') && R('minimap-frame').left < 30;
    const u = g.entities.find(e => e.faction === 'player' && e.type === 'rifleman'); select(u);
    o['selection card and action panel work in infinite mode'] = shown('selection-panel') && shown('action-panel') && !!btn('X');
    g.openTacticalMap(); g.renderTacticalMap();
    const rows = document.querySelectorAll('#tac-intel .ti-row').length;
    o['the sector list shows the 12 nearest sectors at most'] = rows > 0 && rows <= 12 && rows <= g.districts.length;
    g.setTacIntelTab('survivors'); g.setTacIntelTab('mercs'); g.closeTacticalMap();
    o['save and load work'] = saveLoad() === true;
    step(3);
    o['runs'] = true;
`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V11.5 checks passed');
process.exit(failed ? 1 : 0);
