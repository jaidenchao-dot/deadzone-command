// Formation System Additions verification: SPECIFIC TROOPS roles in the Formation Editor, and the ARMY COMMAND CENTER
// (research 'Organized Army I', 3x3 building, blueprints -> armies, reduced price, production & waiting reasons, slots,
// squads, formation per army, restock, pause / cancel / disband, the ARMY COMMAND screen, saves).
//   run:  node tests/army-command.mjs      (after npm run build; part of npm test)   ARMY_ONLY=2,3 runs some sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const ONLY = process.env.ARMY_ONLY ? process.env.ARMY_ONLY.split(',').map(Number) : null;
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(n, name, body) {
    if (ONLY && !ONLY.includes(n)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\nSection ${n}: ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
        g.clearWorldUpdate();
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const sync = () => { g.buildSpatialGrid(); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) row[c] = 2; } };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        const key = (code, extra) => window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ code, key: code.replace('Key', ''), bubbles: true }, extra || {})));
        g.showEndModal = () => {};
        g.surgeTimer = 1e9;
        g.updateHqAutoResupply = () => {};
        explore();
        clearAll();
        // the starting squad is parked out of the way so test units have the plaza to themselves
        const mine = () => g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle'));
        mine().forEach(u => g.removeEntityQuiet(u));
        g.selectedIds.clear(); g.updateSelectionUI();
        const open = (x, y) => g.isTileOpen(Math.floor(x / T), Math.floor(y / T));
        const unit = (type, dx, dy) => { const u = g.createUnit(type, hq.x + dx, hq.y + dy); return u; };
        const veh = (type, dx, dy) => { const v = g.createVehicle(type, hq.x + dx, hq.y + dy); v.passengers = []; return v; };
        const mkForm = (name, slots, opt) => { const d = g.sanitizeFormDef(Object.assign({ name, slots, spacing: 1, pace: 'together', face: true }, opt || {})); g.formLib().push(d); g.formLibSave(); return d; };
        const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
        // an Army Command Center inside the HQ's storage network, researched; the stock is fixed (no income while testing)
        g.updateResourceProducer = () => {}; g.depositIncome = () => {};
        const research = () => { g.createBuilding('armory', hq.x - 300, hq.y - 160, true); g.upgrades.army1 = true; g.createBuilding('housing', hq.x + 300, hq.y - 260, true); g.createBuilding('housing', hq.x + 380, hq.y - 260, true); g.recalcPopulation(); };
        const centre = (dx = -190, dy = -190) => { const b = g.createBuilding('armycmd', hq.x + dx, hq.y + dy, true); g.resMarkDirty(); g.recalcPopulation(); sync(); return b; };
        const members = (a) => g.armyField(a);
        const dist = (u, p) => Math.hypot(u.x - p.x, u.y - p.y);
        const kill = (u) => { u.hp = 0; g.killEntity(u, 'merc'); if (g.entities.includes(u)) g.removeEntityQuiet(u); };
        const SQUAD = [{ c: 0, r: -1, role: 'humvee', stance: 'normal' }, { c: -2, r: 0, role: 'rifleman', stance: 'hold' }, { c: 2, r: 0, role: 'shotgunner', stance: 'engage' }, { c: 0, r: 2, role: 'any', stance: 'normal' }];
        const btn = (k) => [...document.querySelectorAll('.cmd-btn')].find(b => b.dataset.hotkey === k);
        const sel = (...l) => { g.selectedIds.clear(); l.forEach(e => g.selectedIds.add(e.id)); g.updateSelectionUI(); };
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}
await run(1, 'Formation Editor: specific troops', `
    g.openFormationEditor(); const f = g.feState();
    const gen = () => [...document.querySelectorAll('#fe-props .fe-general .fe-opt')], spec = () => [...document.querySelectorAll('#fe-props .fe-specific .fe-opt')];
    o['the general buttons are still there'] = ['ANY', 'INFANTRY', 'VEHICLE', 'ARMOR', 'AIRCRAFT', 'SUPPLY'].every(t => gen().some(b => b.textContent.trim().startsWith(t)));
    o['a separate section lists specific troops in tabs'] = document.querySelectorAll('#fe-props .fe-tabs .fe-opt').length === 5 && spec().length >= 8;
    const all = new Set(); for (const t of FORM_ROLE_TABS) { g.feAction('role-tab', t.key); spec().forEach(b => all.add(b.textContent.trim())); }
    o['every tab has troops, about 35 exact types in total (' + all.size + ')'] = all.size >= 33;
    const uncovered = Object.keys(UNIT_DEFS).filter(k => !k.startsWith('havoc') && !k.startsWith('surv_') && !FORM_ROLES.some(r => r.unit === k && !r.hz));
    o['every trainable soldier has its own role'] = uncovered.length === 0 || uncovered;
    const vun = Object.keys(VEHICLE_DEFS).filter(k => VEHICLE_DEFS[k].scrap > 0 && k !== 'mortar' && !FORM_ROLES.some(r => r.unit === k));
    o['every buildable vehicle and aircraft has its own role (the towed mortar cannot march)'] = vun.length === 0 || vun;
    g.feDef().slots = [{ c: 0, r: 0, role: 'any', stance: 'normal' }]; f.sel = 0; g.refreshFormationEditor();
    g.feAction('role-tab', 'vehicles'); spec().find(b => /ABRAMS/i.test(b.textContent)).click();
    o['clicking a specific troop sets the slot'] = g.feDef().slots[0].role === 'abrams';
    g.closeFormationEditor();
    const d = mkForm('EXACT', [{ c: -1, r: 0, role: 'vehicle', stance: 'normal' }, { c: 1, r: 0, role: 'abrams', stance: 'normal' }, { c: 0, r: 1, role: 'hz_rifleman', stance: 'normal' }, { c: 0, r: 2, role: 'rifleman', stance: 'normal' }]);
    const ab = veh('abrams', 100, -200), hu = veh('humvee', 140, -200), r1 = unit('rifleman', 100, -240), hz = unit('rifleman', 140, -240); g.makeHazmat(hz);
    const s = g.formAssign(d, [ab, hu, r1, hz], 0).slotOf;
    o['specific slots take exactly that troop, general ones the rest'] = s.get(ab.id) === 1 && s.get(hu.id) === 0 && s.get(hz.id) === 2 && s.get(r1.id) === 3;
`);

await run(2, 'research, unlocking and the building', `
    const eng = unit('engineer', 120, -120); sel(eng);
    const b0 = btn(']');
    o['ARMY COMMAND is in the engineer menu, locked before the research'] = !!b0 && /ARMY COMMAND/.test(b0.textContent) && b0.classList.contains('disabled');
    o['it cannot be placed before the research'] = g.canPlaceBuildingAt('armycmd', hq.x - 190, hq.y - 190) === false;
    o['Organized Army I needs the Armory'] = g.buyTech('army1') !== true && !g.upgrades.army1;
    g.createBuilding('armory', hq.x - 300, hq.y - 160, true); g.infiniteResources = true; sync();
    g.openTechTree(); o['the Technology Tree shows it'] = /Organized Army I/i.test(document.getElementById('tech-modal').textContent); g.closeTechTree(true);
    g.buyTech('army1'); o['researched in the Technology Tree'] = g.upgrades.army1 === true;
    g.updateCommandGrid(); o['the building is unlocked'] = !btn(']').classList.contains('disabled');
    const D = BUILDING_DEFS.armycmd; o['it is 3x3 with 96 px art, dish and icons'] = D.size === 3 && SpriteBank.bld_armycmd.width === 96 && !!SpriteBank.armycmd_dish && ['b_armycmd', 't_army1', 'army_cmd', 'army_restock', 'army_pause', 'army_deploy'].every(k => !!UI_ICON_DEFS[k]);
    o['the spot is valid now'] = g.canPlaceBuildingAt('armycmd', hq.x - 190, hq.y - 190) === true;
    btn(']').click(); g.mouseWorld = { x: hq.x - 190, y: hq.y - 190 }; g.tryPlaceBuilding(hq.x - 190, hq.y - 190);
    g.buildPlacementType = null;
    const site = g.entities.find(e => e.type === 'armycmd');
    o['the engineer button places its blueprint'] = !!site && site.underConstruction === true;
    g.issueOrders([eng], { kind: 'build', targetId: site.id }, false); step(60);
    o['an engineer builds it'] = !site.underConstruction && g.armyCentres().length === 1;
    sel(site); o['its commands: ARMY COMMAND [E] and RESTOCK ALL [R]'] = !!btn('E') && !!btn('R') && btn('R').classList.contains('disabled');
    g.render(); o['it renders with its idle animation'] = true;
`);

await run(3, 'raising an army', `
    research(); const b = centre(); const d = mkForm('SQUAD ONE', SQUAD);
    g.scrap = 3000; g.fuel = 1200; const s0 = g.scrap, f0 = g.fuel, pt = { x: hq.x + 40, y: hq.y - 230 };
    const a = g.deployArmy(d, pt.x, pt.y, -Math.PI / 2);
    o['the army exists with its own copy of the blueprint'] = !!a && a.def !== d && a.slots.length === 4 && g.armies.length === 1;
    const full = VEHICLE_DEFS.humvee.scrap + UNIT_DEFS.rifleman.scrap * 2 + UNIT_DEFS.shotgunner.scrap, bill = g.armyBill(a.slots);
    o['the price is 10% below the normal one (' + bill.scrap + ' / ' + full + ')'] = bill.fullScrap === full && Math.abs(bill.scrap - full * 0.9) <= 2;
    o['only the unit in production is paid so far'] = b.queue.length === 1 && Math.abs(s0 - g.scrap - g.armyUnitDef('humvee', true).scrap) < 0.01;
    o['nobody appears at once'] = members(a).length === 0;
    step(VEHICLE_DEFS.humvee.buildTime + 1); o['units come one by one'] = members(a).length === 1 && members(a)[0].type === 'humvee';
    step(60);
    o['the army is complete'] = members(a).length === 4 && !a.fill;
    o['the whole price was paid, no more'] = Math.abs(s0 - g.scrap - bill.scrap) < 0.01 && Math.abs(f0 - g.fuel - bill.fuel) < 0.5 || [s0 - g.scrap, bill.scrap, f0 - g.fuel, bill.fuel];
    o['the right troops are in the right slots'] = a.slots.map(s => g.getEntityById(s.uid).type).join() === 'humvee,rifleman,shotgunner,rifleman';
    o['they are grouped in a free squad slot'] = a.group === 1 && g.controlGroups[1].length === 4;
    o['the squad chip carries the name and strength'] = /SQUAD ONE 4\\/4/.test(document.getElementById('group-chips-container').textContent);
    step(20);
    const off = a.slots.map((s, i) => Math.round(dist(g.getEntityById(s.uid), g.armySlotWorld(a.def, i, a.x, a.y, a.facing))));
    o['everyone stands on their own slot at the gathering place (' + off + ' px off)'] = off.every(v => v < 26);
    const [hv, r, sh] = a.slots.map(s => g.getEntityById(s.uid));
    o['slot stances apply (HOLD / ENGAGE)'] = r.holdPosition === true && !!sh.formEngage && !hv.holdPosition;
    d.slots.pop(); g.formLibSave(); o['editing the blueprint later does not disturb the army'] = a.def.slots.length === 4;
`);

await run(4, 'the army keeps its formation', `
    g.infiniteResources = true; g.cheats.instantProduction = true; research(); centre(); const d = mkForm('KEEPERS', SQUAD);
    const a = g.deployArmy(d, hq.x + 40, hq.y - 230, -Math.PI / 2); step(1);
    o['instant production raises it at once'] = members(a).length === 4; step(15);
    g.setFormation('wedge'); const before = g.activeFormation; sel(...members(a));
    o['with the army selected the bar shows its formation'] = g.currentFormationKey() === 'army:' + a.id && /KEEPERS/.test(document.getElementById('btn-form-custom').textContent);
    const tx = hq.x + 60, ty = hq.y - 150; g.issueFormationMove(g.getSelectedMobileForces(), tx, ty, false, 0);
    o['a move keeps the army formation although the bar is on WEDGE'] = a.slots.every((s, i) => { const u = g.getEntityById(s.uid), w = g.armySlotWorld(a.def, i, tx, ty, 0), t = u.targetPos; return t && Math.hypot(t.x - w.x, t.y - w.y) < 40; });
    o['the gathering place follows the army'] = a.x === tx && a.y === ty && a.facing === 0;
    g.setFormation('line'); o['switching formation changes only this army'] = a.formKey === 'line' && g.activeFormation === before;
    g.issueFormationMove(g.getSelectedMobileForces(), tx, ty, false, 0); o['it now moves as a LINE'] = !g.getSelectedMobileForces()[1].formMove;
    g.openFormationMenu(); const own = document.querySelector('#form-menu [data-army]'); o['the CUSTOM menu offers THIS ARMY'] = !!own; if (own) own.click(); g.closeFormationMenu();
    o['one click brings its own formation back'] = a.formKey === null;
    const other = unit('rifleman', 0, -120); sel(...members(a), other); o['a mixed selection uses the global formation'] = g.currentFormationKey() === 'wedge';
    sel(...members(a)); g.assignControlGroup(3); step(1); o['Ctrl+3 moves the army to squad 3'] = a.group === 3 && g.controlGroups[3].length === 4 && g.controlGroups[1].length === 0;
    sel(other); g.assignControlGroup(3); step(1); o['another squad put there releases the slot'] = a.group === null && g.controlGroups[3].length === 1;
    const hv = members(a)[0]; hv.windowsDown = false; const rf = members(a)[1]; g.entities.splice(g.entities.indexOf(rf), 1); rf.targetPos = null; hv.passengers.push(rf); sync(); step(1);
    o['a soldier riding in a vehicle is not a loss'] = g.armyCount(a).n === 4;
`);

await run(5, 'restocking', `
    research(); const b = centre(); g.infiniteResources = true; g.cheats.instantProduction = true; const d = mkForm('PHOENIX', SQUAD);
    const a = g.deployArmy(d, hq.x + 40, hq.y - 230, -Math.PI / 2); step(15);
    g.cheats.instantProduction = false; g.infiniteResources = false; g.scrap = 3000; g.fuel = 1200;
    const keep = members(a).slice(2).map(u => u.id); a.slots.slice(0, 2).forEach(s => kill(g.getEntityById(s.uid))); step(1);
    o['losses are noticed'] = g.armyCount(a).n === 2 && !a.fill && b.queue.length === 0;
    o['nothing is replaced without an order'] = (step(20), g.armyCount(a).n === 2);
    sel(...members(a)); const r0 = btn('0'); o['the selected army offers RESTOCK (2) [0]'] = !!r0 && /RESTOCK \\(2\\)/.test(r0.textContent) && !r0.classList.contains('disabled');
    g.setFormation('wedge'); btn('0').click(); o['RESTOCK asks for the place'] = g.targetingMode === 'army_rally';
    const s0 = g.scrap, miss = g.armyBill(g.armyMissing(a)), x = hq.x + 80, y = hq.y - 180;
    g.mouseWorld = { x, y }; g.render(); g.executeTargetingClick(x, y);
    o['the army returns to its own formation'] = a.formKey === null && a.fill === true && a.x === x;
    o['survivors re-form on their slots'] = members(a).every(u => u.targetPos && Math.hypot(u.targetPos.x - x, u.targetPos.y - y) < 90);
    step(5); sel(...members(a)); g.issueFormationMove(g.getSelectedMobileForces(), hq.x + 20, hq.y - 240, false, 0);
    step(50);
    o['the missing troops are raised again, survivors keep their slots'] = g.armyCount(a).n === 4 && keep.every(id => a.slots.some(s => s.uid === id)) && a.slots.map(s => g.getEntityById(s.uid).type).join() === 'humvee,rifleman,shotgunner,rifleman';
    o['only the losses were paid, at the reduced price'] = Math.abs(s0 - g.scrap - miss.scrap) < 0.01 || [s0 - g.scrap, miss.scrap];
    step(15); o['replacements went to where the army moved meanwhile'] = members(a).every(u => Math.hypot(u.x - hq.x - 20, u.y - hq.y + 240) < 110);
    members(a).forEach(kill); step(1); o['a wiped-out army stays on the list'] = g.armies.length === 1 && g.armyCount(a).n === 0;
    sel(b); o['the building offers RESTOCK ALL (4)'] = /RESTOCK ALL \\(4\\)/.test(btn('R').textContent); btn('R').click(); step(60); o['and rebuilds it completely'] = g.armyCount(a).n === 4;
`);

await run(6, 'waiting, pausing, cancelling, requirements, several centres', `
    research(); const b = centre(); const d = mkForm('WAIT', SQUAD); g.scrap = 0; g.fuel = 0;
    const a = g.deployArmy(d, hq.x + 40, hq.y - 230, 0); step(1);
    o['no money: it waits and says so'] = b.queue.length === 0 && /NEEDS \\d+ SCRAP/.test(a.why) && a.fill;
    g.scrap = 2000; g.fuel = 800; step(1); o['it goes on by itself when resources arrive'] = b.queue.length === 1 && a.why === '';
    const before = g.scrap, paid = g.armyUnitDef('humvee', true); g.cancelQueuedProduction(b, 0);
    o['cancelling refunds exactly what was paid and pauses the army'] = Math.abs(g.scrap - before - paid.scrap) < 0.01 && a.paused && (step(2), b.queue.length === 0);
    sel(b); btn('P').click(); o['RESUME goes on'] = !a.paused && b.queue.length === 1;
    btn('P').click(); step(30); o['PAUSE finishes the unit in production, then stops'] = g.armyCount(a).n === 1 && b.queue.length === 0;
    const pm = g.popMax; g.popMax = g.popUsed; g.recalcPopulation = () => { g.popMax = g.popUsed; }; g.toggleArmyPause(a); step(1);
    o['the command limit is respected'] = b.queue.length === 0 && /COMMAND LIMIT/.test(a.why); delete g.recalcPopulation; g.recalcPopulation();
    const b2 = centre(190, -190); step(1); o['two centres work at the same time on different slots'] = b.queue.length === 1 && b2.queue.length === 1 && b.queue[0].slot !== b2.queue[0].slot;
    step(40); o['the army is full, nothing was built twice'] = g.armyCount(a).n === 4 && mine().length === 4;
    const s1 = g.scrap, d2 = mkForm('AIR', [{ c: 0, r: 0, role: 'apache', stance: 'normal' }, { c: 2, r: 0, role: 'rifleman', stance: 'normal' }, { c: 4, r: 0, role: 'havoc_assault', stance: 'normal' }]); g.scrap = 3000; g.fuel = 1200;
    const a2 = g.deployArmy(d2, hq.x + 40, hq.y - 150, 0); step(20);
    o['aircraft wait for an Airbase, the others are raised meanwhile'] = g.armyCount(a2).n === 1 && /AIRBASE/.test(a2.why);
    o['HAVOC slots are left out'] = g.armyCount(a2).total === 2;
    const ab = g.createBuilding('airbase', hq.x + 400, hq.y + 200, true); sync(); g.scrap = 3000; g.fuel = 1200; step(1); const ap = () => { const s = a2.slots[0]; return s.uid ? g.getEntityById(s.uid) : null; };
    for (let i = 0; i < 120 && !ap(); i++) step(0.5);
    o['with an Airbase the helicopter starts there'] = !!ap() && Math.hypot(ap().x - ab.x, ap().y - ab.y) < 260;
    const n = mine().length; g.askDisbandArmy(a2); o['DISBAND asks first'] = !!g.confirmOpen; g.pressConfirmButton(g.confirmOpen.token, 0);
    o['disbanding keeps the troops'] = !g.armies.includes(a2) && mine().length === n && !mine().some(u => u.armyId === a2.id);
    g.infiniteResources = true; for (let i = 0; i < 8; i++) g.deployArmy(d, hq.x, hq.y - 200, 0); o['at most six armies, each with its own name'] = g.armies.length === 6 && new Set(g.armies.map(x => x.name)).size === 6;
    g.armies.slice().forEach(x => g.disbandArmy(x)); o['no orders stay behind'] = b.queue.length === 0 && b2.queue.length === 0;
`);

await run(7, 'the ARMY COMMAND screen and choosing the place', `
    research(); const b = centre(); g.infiniteResources = true; sel(b); btn('E').click();
    const modal = document.getElementById('army-modal'), cards = () => document.querySelectorAll('#am-armies .am-card'), press = (act) => document.querySelector('#am-armies [data-act="' + act + '"]').click();
    o['ARMY COMMAND [E] opens the screen'] = g.armyOpen && modal.style.display === 'flex';
    o['without blueprints it explains what to do'] = /No blueprints yet/.test(modal.textContent) && document.getElementById('btn-am-deploy').disabled;
    document.getElementById('btn-am-example').click(); o['EXAMPLE adds a ready blueprint with its price'] = g.formLib().length === 1 && /STRIKE TEAM/.test(modal.textContent) && /10% OFF/.test(modal.textContent) && !document.getElementById('btn-am-deploy').disabled;
    document.getElementById('btn-am-edit').click(); o['EDIT opens the Formation Editor on it'] = g.formEdOpen && !g.armyOpen && g.feDef().name === 'STRIKE TEAM';
    document.getElementById('btn-fe-close').click(); o['closing the editor returns here'] = g.armyOpen && !g.formEdOpen;
    key('KeyQ'); o['Q closes the screen'] = !g.armyOpen && g.selectedIds.has(b.id);
    g.openArmyScreen(b.id); g.keys.KeyW = false; key('KeyH'); o['no battlefield hotkey works while it is open'] = g.armyOpen;
    document.getElementById('btn-am-deploy').click(); o['DEPLOY asks for the place'] = !g.armyOpen && g.targetingMode === 'army_rally';
    g.mouseWorld = { x: hq.x + 40, y: hq.y - 200 }; g.render();
    o['hold R turns the front'] = g.rotationKind() === 'army' && g.beginRotation(); g.mouseWorld = { x: hq.x + 140, y: hq.y - 200 }; g.updateRotation(); g.render(); g.endRotation();
    key('KeyQ'); o['Q cancels the placement, nothing is raised'] = !g.targetingMode && g._armyPlace === null && g.armies.length === 0;
    g.startArmyPlacement({ mode: 'deploy', formId: g.formLib()[0].id }); g._armyAngle = 0; g.executeTargetingClick(hq.x + 40, hq.y - 200);
    const a = g.armies[0]; o['the click raises the army facing that way'] = !!a && a.facing === 0 && !g.targetingMode;
    g.render(); g.issueRightClickOrder(hq.x + 100, hq.y - 220); o['right-click with the building selected moves the gathering place'] = a.x === hq.x + 100;
    g.openArmyScreen(b.id); o['the army card shows strength and status'] = cards().length === 1 && /0\\/8/.test(cards()[0].textContent) && /IN PRODUCTION/.test(cards()[0].textContent);
    press('pause'); o['PAUSE / RESUME'] = a.paused && (press('pause'), !a.paused);
    g.cheats.instantProduction = true; step(1); b.queue.length && g.flushProductionQueue(b); step(2); g.refreshArmyScreen(); o['full strength is shown'] = /FULL STRENGTH/.test(cards()[0].textContent);
    press('select'); o['SELECT selects the army and closes the screen'] = !g.armyOpen && g.selectedIds.size === 8 && /STRIKE TEAM/.test(document.getElementById('sel-title').textContent);
    g.openArmyScreen(b.id); press('disband'); o['DISBAND opens the question over the screen'] = !!g.confirmOpen; key('KeyQ'); o['Q closes only the question'] = !g.confirmOpen && g.armyOpen && g.armies.length === 1; g.closeArmyScreen();
    g.openFormationEditor(); g.feDelete(); key('KeyQ'); o['Q on the delete question keeps the editor open (fixed)'] = !g.confirmOpen && g.formEdOpen; g.closeFormationEditor();
`);

await run(8, 'saves, menu, old saves', `
    research(); const b = centre(); const d = mkForm('SAVED', SQUAD); g.scrap = 3000; g.fuel = 1200;
    let a = g.deployArmy(d, hq.x + 40, hq.y - 230, -1); step(VEHICLE_DEFS.humvee.buildTime + 3);
    o['half raised'] = g.armyCount(a).n === 1; const sc = g.scrap;
    g.openArmyScreen(b.id); g.closeArmyScreen();
    o['save and load'] = saveLoad(); a = g.armies[0];
    o['the army, its member and its order are back'] = g.armies.length === 1 && a.name === 'SAVED' && g.armyCount(a).n === 1 && a.fill && a.facing === -1 && Math.abs(g.scrap - sc) < 1;
    g.depositIncome = () => {}; g.updateResourceProducer = () => {}; clearAll(); step(60); o['production continues after the load, every slot once'] = g.armyCount(a).n === 4 && g.entities.filter(e => e.armyId === a.id).length === 4;
    const st = JSON.parse(JSON.stringify(g.serializeGame())); const S = st.state || st; delete S.armies; delete S.nextArmyId;
    o['transient state is not saved'] = ['armyOpen', '_armyUi', '_armyPlace', '_armyAngle', '_feBack'].every(k => !(k in S));
    g.restoreGame(st); g.paused = true; o['a save without armies loads with none'] = Array.isArray(g.armies) && g.armies.length === 0 && !g.entities.some(e => e.armyId);
    sync(); step(2);
    g.deployArmy(d, hq.x, hq.y - 200, 0); g.endSession(); o['the main menu clears them'] = g.armies.length === 0;
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nAll army command checks passed.');
process.exit(failed ? 1 : 0);
