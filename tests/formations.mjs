// Formation System Revamp verification: custom formations (library in localStorage, Formation Editor: slots, mirror,
// undo, shapes, capture, roles, stances, fill order, spacing / movement / facing), slot assignment by role, the
// behaviour each slot gives its unit (HOLD, ENGAGE + return to the slot, FACE THE FRONT, STAY TOGETHER pace), the
// formation bar (CUSTOM ▾ menu, EDIT, F3), the hold-R preview, saves, and that LINE / WEDGE / BOX are unchanged.
//   run:  node tests/formations.mjs      (after npm run build; part of npm test)   FORM_ONLY=2,3 runs some sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const ONLY = process.env.FORM_ONLY ? process.env.FORM_ONLY.split(',').map(Number) : null;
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
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------- 1. library & editor
await run(1, 'Library & Formation Editor: new, slots, mirror, undo, shapes, capture, limits, persistence', `
    o['the library starts empty'] = g.formLib().length === 0;
    o['the editor opens and creates a first formation'] = g.openFormationEditor() === true && g.formEdOpen && document.getElementById('formation-modal').style.display === 'flex' && g.formLib().length === 1 && !!g.feDef();
    o['nine starting shapes are offered'] = document.querySelectorAll('#fe-templates [data-tpl]').length === 9;
    o['seven general roles, the specific troops of the open tab (infantry: 10, + riot shield) and three stances in the properties column'] = document.querySelectorAll('#fe-props .fe-general [data-act="role"]').length === 7 && document.querySelectorAll('#fe-props .fe-specific [data-act="role"]').length === 10 && document.querySelectorAll('#fe-props [data-act="stance"]').length === 3;
    const d = g.feDef(), f = g.feState();
    // placing with MIRROR on adds both sides; on the centre line only one
    f.mirror = true;
    g.fePush(); g.feAddSlot(2, -1);
    o['MIRROR places the slot on both sides'] = d.slots.length === 2 && g.feSlotAt(2, -1) === 0 && g.feSlotAt(-2, -1) === 1;
    g.feAddSlot(0, 0);
    o['a slot on the centre line is placed once'] = d.slots.length === 3;
    o['an occupied cell is refused'] = g.feAddSlot(0, 0) === -1 && d.slots.length === 3;
    // mouse: left-click an empty cell places a slot, right-click removes it (and its mirror)
    const cv = document.getElementById('fe-canvas'), R = cv.getBoundingClientRect(), H = CUSTOM_FORM.half, cp = CUSTOM_FORM.cellPx;
    const at = (c, r) => ({ clientX: R.left + ((c + H.c) * cp + cp / 2) * R.width / cv.width, clientY: R.top + ((r + H.r) * cp + cp / 2) * R.height / cv.height });
    f.mirror = false;
    cv.dispatchEvent(new MouseEvent('mousedown', Object.assign({ button: 0, bubbles: true }, at(-4, 3)))); window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    o['a left-click on an empty cell places a slot there'] = g.feSlotAt(-4, 3) === 3 && d.slots.length === 4;
    cv.dispatchEvent(new MouseEvent('mousedown', Object.assign({ button: 0, bubbles: true }, at(-4, 3))));
    cv.dispatchEvent(new MouseEvent('mousemove', Object.assign({ bubbles: true }, at(-5, 4)))); window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    o['dragging a slot moves it'] = g.feSlotAt(-5, 4) === 3 && g.feSlotAt(-4, 3) === -1 && d.slots.length === 4;
    f.mirror = true;
    cv.dispatchEvent(new MouseEvent('mousedown', Object.assign({ button: 2, bubbles: true }, at(2, -1)))); window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    o['a right-click removes the slot and (MIRROR on) its mirror'] = g.feSlotAt(2, -1) === -1 && g.feSlotAt(-2, -1) === -1 && d.slots.length === 2;
    g.feUndo();
    o['UNDO brings them back'] = g.feSlotAt(2, -1) >= 0 && g.feSlotAt(-2, -1) >= 0 && d.slots.length === 4;
    // role / stance / order on the selected slot (with its mirror)
    f.sel = g.feSlotAt(2, -1);
    g.feAction('role', 'sniper'); g.feAction('stance', 'hold');
    o['ROLE and STANCE change the selected slot and its mirror'] = d.slots[g.feSlotAt(2, -1)].role === 'sniper' && d.slots[g.feSlotAt(-2, -1)].role === 'sniper' && d.slots[g.feSlotAt(-2, -1)].stance === 'hold';
    f.sel = g.feSlotAt(0, 0); g.feAction('first');
    o['FIRST moves the selected slot to the front of the fill order'] = d.slots[0].c === 0 && d.slots[0].r === 0 && f.sel === 0;
    g.feAction('later');
    o['LATER swaps it with the next one'] = d.slots[1].c === 0 && d.slots[1].r === 0 && f.sel === 1;
    g.feAction('pace', 'free'); g.feAction('face', 'off');
    o['MOVEMENT / ON ARRIVAL settings are stored'] = d.pace === 'free' && d.face === false;
    // shapes
    const sizes = [2, 5, 8, 12, 20];
    const shapesOk = FORM_TEMPLATES.every(t => sizes.every(n => { const cells = formTemplateCells(t.key, n); const set = new Set(cells.map(p => p.c + ',' + p.r));
        return set.size === cells.length && cells.length >= Math.min(n, 2) && cells.length <= n && cells.every(p => Math.abs(p.c) <= H.c && Math.abs(p.r) <= H.r); }));
    o['every shape gives unique cells inside the grid, at most one per requested slot'] = shapesOk;
    o['LINE / WEDGE / BOX / RING shapes give exactly n slots for 8 troops'] = ['line', 'wedge', 'box', 'ring', 'diamond', 'staggered', 'column'].every(k => formTemplateCells(k, 8).length === 8);
    g.feTemplate('wedge');
    o['a shape replaces the slots (8 without a selection)'] = d.slots.length === 8 && d.slots[0].c === 0 && d.slots[0].r === 0;
    // capture: the selected troops' arrangement (north = front) and their types become the slots
    const a = unit('sniper', -40, 60), b = unit('rifleman', 40, 0), c = unit('heavy', 0, -40), v = veh('mrap', 120, 40);
    g.selectedIds = new Set([a.id, b.id, c.id, v.id]);
    g.feCapture();
    const byRole = Object.fromEntries(d.slots.map(s => [s.role, s]));
    o['CAPTURE makes one slot per selected unit with its troop type as the role'] = d.slots.length === 4 && !!(byRole.sniper && byRole.rifleman && byRole.heavy && byRole.mrap);   // (Formation System Additions: the exact vehicle)
    o['... in their present arrangement (the heavy gunner furthest forward, the sniper furthest back)'] = byRole.heavy.r < byRole.rifleman.r && byRole.sniper.r > byRole.rifleman.r && byRole.mrap.c > byRole.rifleman.c;
    o['... and the fill order runs front to back'] = d.slots[0].role === 'heavy';
    // name: typed text is cleaned
    const nm = document.getElementById('fe-name'); nm.value = 'my <b>squad</b> & co'; nm.dispatchEvent(new Event('input'));
    o['the name is upper-cased and stripped of markup characters'] = d.name === 'MY BSQUADB  CO'.replace(/\\s+/g, ' ') && !/[<>&]/.test(d.name);
    // persistence: the library is re-read from localStorage
    const saved = JSON.parse(localStorage.getItem(FORMATION_STORE));
    g._formLib = null;
    o['the library is kept in localStorage and read back'] = saved.forms.length === 1 && g.formLib().length === 1 && g.formLib()[0].slots.length === 4 && g.formLib()[0].name === d.name;
    o['junk in storage is sanitised (bad cells, roles, duplicates dropped)'] = (() => { const s = g.sanitizeFormDef({ id: 'x<y', name: '<script>', slots: [{ c: 0, r: 0, role: 'nuke', stance: 'x' }, { c: 0, r: 0 }, { c: 99, r: 0 }, { c: 1, r: 1, role: 'sniper', stance: 'hold' }], spacing: 9, pace: 'zzz' });
        return s.slots.length === 2 && s.slots[0].role === 'any' && s.slots[0].stance === 'normal' && s.spacing === CUSTOM_FORM.spacingMax && s.pace === 'together' && /^[a-z0-9]+$/.test(s.id) && s.name === 'SCRIPT'; })();
    // limits
    g.feState().id = g.formLib()[0].id;
    for (let i = 0; i < 20; i++) g.feNew(true);
    o['at most 12 formations'] = g.formLib().length === CUSTOM_FORM.maxForms;
    g.refreshFormationEditor();
    o['NEW / COPY are disabled when the library is full'] = document.getElementById('btn-fe-new').disabled && document.getElementById('btn-fe-copy').disabled;
    const big = g.feDef(); g.feState().mirror = false;
    for (let r = -6; r <= 6; r++) for (let cc = -8; cc <= 8; cc++) g.feAddSlot(cc, r);
    o['V15: no slot limit — every one of the 221 painted cells becomes a slot'] = big.slots.length >= 13 * 17 && CUSTOM_FORM.maxSlots === Infinity;
    // delete (confirmation dialog)
    const nBefore = g.formLib().length, delId = big.id;
    g.feDelete();
    o['DELETE asks first'] = !!g.confirmOpen && g.formLib().length === nBefore;
    g.pressConfirmButton(g.confirmOpen.token, 0);
    o['... and removes the formation once confirmed'] = g.formLib().length === nBefore - 1 && !g.formDefById(delId) && !!g.feDef();
    key('KeyQ');
    o['Q closes the editor'] = !g.formEdOpen && document.getElementById('formation-modal').style.display === 'none';
`);

// ---------------------------------------------------------------------------------------------- 2. slot assignment
await run(2, 'Slot assignment: roles, tiers, fill order, extra troops, spacing, lone unit', `
    // front: one ARMOR slot; middle: two RIFLEMAN; rear: two SNIPER (HOLD); one ANY slot first in the list
    const d = mkForm('TEST', [
        { c: 4, r: 0, role: 'any', stance: 'normal' },
        { c: 0, r: -2, role: 'armor', stance: 'engage' },
        { c: -1, r: 0, role: 'rifleman', stance: 'normal' }, { c: 1, r: 0, role: 'rifleman', stance: 'normal' },
        { c: -1, r: 2, role: 'sniper', stance: 'hold' }, { c: 1, r: 2, role: 'sniper', stance: 'hold' }
    ]);
    g.activeFormation = 'custom:' + d.id;
    // deliberately scrambled start: snipers in front, the MRAP at the back
    const s1 = unit('sniper', -60, -100), s2 = unit('sniper', 60, -100), r1 = unit('rifleman', -40, 0), r2 = unit('rifleman', 40, 0), r3 = unit('rifleman', 0, 20), m = veh('mrap', 0, 120);
    sync();
    const units = [s1, s2, r1, r2, r3, m];
    const meta = {};
    const X = hq.x, Y = hq.y - 250;
    g.computeFormationPositions(units, X, Y, -Math.PI / 2, meta);
    const roleOf = (u) => { const i = meta.info.get(u.id); return i.slot >= 0 ? d.slots[i.slot].role : 'extra'; };
    o['meta gives the custom formation and the heading'] = meta.def && meta.def.id === d.id && Math.abs(meta.heading + Math.PI / 2) < 1e-9;
    o['snipers take the SNIPER slots'] = roleOf(s1) === 'sniper' && roleOf(s2) === 'sniper';
    o['the MRAP takes the ARMOR slot'] = roleOf(m) === 'armor';
    o['two riflemen take the RIFLEMAN slots, the third the ANY slot (specific roles fill first)'] = [r1, r2, r3].filter(u => roleOf(u) === 'rifleman').length === 2 && [r1, r2, r3].filter(u => roleOf(u) === 'any').length === 1;
    o['nearest matching unit: the left sniper stays on the left'] = d.slots[meta.info.get(s1.id).slot].c < 0 && d.slots[meta.info.get(s2.id).slot].c > 0;
    o['every slot carries its stance'] = meta.info.get(s1.id).stance === 'hold' && meta.info.get(m.id).stance === 'engage' && meta.info.get(r1.id).stance === 'normal';
    // world positions: front is "up" (-y) when facing north; ARMOR 2 cells ahead, snipers 2 cells behind
    const pos = g.computeFormationPositions(units, X, Y, -Math.PI / 2);
    const P = (u) => pos[units.indexOf(u)];
    const sp = CUSTOM_FORM.worldSpacing;
    o['slots are placed in the formation frame (armor ahead, snipers behind, spacing 28 px)'] = Math.abs(P(m).y - (Y - 2 * sp)) < 14 && Math.abs(P(s1).y - (Y + 2 * sp)) < 14 && Math.abs(P(s1).x - (X - sp)) < 14;
    // the formation turns with the heading: facing east, the front is +x
    const posE = g.computeFormationPositions(units, X, Y, 0);
    o['facing east turns the whole formation (armor ahead in +x)'] = posE[units.indexOf(m)].x > X + sp && Math.abs(posE[units.indexOf(m)].y - Y) < 14;
    // fewer troops than slots: the fill order decides (one rifleman -> rifleman slot, not the ANY slot first in the list)
    const meta2 = {}; g.computeFormationPositions([r1, r2], X, Y, -Math.PI / 2, meta2);
    o['fewer troops: specific slots before ANY even when ANY is first in the list'] = [r1, r2].every(u => d.slots[meta2.info.get(u.id).slot].role === 'rifleman');
    const d2 = mkForm('ORDER', [{ c: -3, r: 0, role: 'any', stance: 'normal' }, { c: 3, r: 0, role: 'any', stance: 'normal' }, { c: 0, r: 3, role: 'any', stance: 'normal' }]);
    g.activeFormation = 'custom:' + d2.id;
    const meta3 = {}; g.computeFormationPositions([r1, r2], X, Y, -Math.PI / 2, meta3);
    o['with fewer troops the lowest slot numbers fill first'] = [r1, r2].map(u => meta3.info.get(u.id).slot).sort().join() === '0,1';
    // extra troops (no slot accepts them): rows behind the formation
    g.activeFormation = 'custom:' + d.id;
    const extra = [unit('engineer', 100, 30), unit('medic', 130, 30)];
    sync();
    const all = units.concat(extra), meta4 = {};
    const pos4 = g.computeFormationPositions(all, X, Y, -Math.PI / 2, meta4);
    const ex4 = all.filter(u => meta4.info.get(u.id).slot === -1);
    o['8 troops, 6 slots: exactly 2 are extra (the ANY slot takes one infantryman), with stance NORMAL'] = ex4.length === 2 && ex4.every(u => meta4.info.get(u.id).stance === 'normal') && all.filter(u => meta4.info.get(u.id).slot === 0).length === 1;
    o['... and they line up behind the rearmost slot'] = ex4.every(u => pos4[all.indexOf(u)].y > Y + 2 * sp + 10);
    // spacing
    d.spacing = 2; g.formLibSave();
    const pos5 = g.computeFormationPositions(units, X, Y, -Math.PI / 2);
    o['SPACING x2 doubles the distances'] = Math.abs(pos5[units.indexOf(m)].y - (Y - 4 * sp)) < 14;
    d.spacing = 1; g.formLibSave();
    // a lone unit goes to the clicked point (like every built-in formation), with its slot's stance
    const meta6 = {}; const pos6 = g.computeFormationPositions([s1], X, Y, -Math.PI / 2, meta6);
    o['a lone unit goes to the clicked point and keeps its slot stance'] = Math.hypot(pos6[0].x - X, pos6[0].y - Y) < 12 && meta6.info.get(s1.id).stance === 'hold';
    // an empty formation: everyone is "extra" (rows at the anchor)
    const d3 = mkForm('EMPTY', []); g.activeFormation = 'custom:' + d3.id;
    const meta7 = {}; const pos7 = g.computeFormationPositions(units, X, Y, -Math.PI / 2, meta7);
    o['an empty formation still places everyone (rows at the anchor)'] = pos7.length === units.length && pos7.every(p => Math.hypot(p.x - X, p.y - Y) < 120);
    // built-in formations are untouched: no meta.def, no behaviour on the orders
    g.activeFormation = 'wedge';
    const meta8 = {}; g.computeFormationPositions(units, X, Y, null, meta8);
    o['built-in formations: no custom formation, no slot info'] = meta8.def === null && meta8.info === null;
    g.issueFormationMove([r1, r2], X, Y, false);
    o['built-in formations: move orders carry no formation behaviour'] = !r1.formMove && !r2.formMove && r1.state === 'move';
`);

// ---------------------------------------------------------------------------------------------- 3. behaviour
await run(3, 'Behaviour: HOLD, ENGAGE (+ return to the slot), FACE THE FRONT, STAY TOGETHER / OWN SPEED, new orders, Stop, queues', `
    const d = mkForm('BEHAVE', [
        { c: -2, r: 0, role: 'rifleman', stance: 'hold' }, { c: 2, r: 0, role: 'shotgunner', stance: 'engage' },
        { c: 0, r: -2, role: 'vehicle', stance: 'normal' }, { c: 0, r: 2, role: 'sniper', stance: 'normal' }
    ]);
    g.setFormation('custom:' + d.id);
    o['setFormation activates a custom formation and keeps a save snapshot'] = g.activeFormation === 'custom:' + d.id && g.activeFormDef && g.activeFormDef.id === d.id;
    const rif = unit('rifleman', -40, 60), shot = unit('shotgunner', 40, 60), sn = unit('sniper', 0, 90), hv = veh('humvee', 0, 140);
    rif.autoPursue = true;   // HOLD must win over the unit's own pursue setting
    sync();
    const X = hq.x, Y = hq.y - 220;
    const heading = -Math.PI / 2 + 0.6;   // a rotated formation (hold-R)
    g.issueFormationMove([rif, shot, sn, hv], X, Y, false, heading);
    o['each move order carries its slot behaviour'] = rif.formMove && rif.formMove.stance === 'hold' && shot.formMove.stance === 'engage' && sn.formMove.stance === 'normal' && Math.abs(rif.formMove.face - heading) < 1e-9;
    const pace = Math.min(rif.speed, shot.speed, sn.speed, hv.speed);
    o['STAY TOGETHER: the slowest ground member sets the pace; units slower than it are not capped'] = hv.formMove.pace === pace && (sn.speed > pace ? sn.formMove.pace === pace : sn.formMove.pace === 0);
    // the Humvee never goes faster than the pace while moving
    let vmax = 0;
    for (let i = 0; i < 160; i++) { g.updateSimulation(0.05); if (hv.state === 'move') vmax = Math.max(vmax, Math.hypot(hv.vx || 0, hv.vy || 0)); }
    o['STAY TOGETHER: the Humvee is held to the pace (' + Math.round(vmax) + ' <= ' + Math.round(pace) + ')'] = vmax > 0 && vmax <= pace * 1.04;
    step(10);
    const arrived = [rif, shot, sn, hv].every(u => u.state === 'idle' && !u.formMove);
    o['everyone arrives and the behaviour is applied'] = arrived;
    o['HOLD: the slot is held (holdPosition) — no pursuit even with Auto Pursue on'] = rif.holdPosition === true && g.canAutoPursue(rif) === false;
    o['ENGAGE: Auto Pursue for this slot only (the unit setting is untouched)'] = shot.formEngage === true && shot.autoPursue === false && g.canAutoPursue(shot) === true && !!shot.formHome;
    o['NORMAL: nothing changes'] = !sn.holdPosition && !sn.formEngage;
    o['FACE THE FRONT: soldiers face the formation front'] = angDiff(rif.angle, heading) < 0.05 && angDiff(sn.angle, heading) < 0.05;
    o['FACE THE FRONT: the vehicle remembers it for its idle turret'] = Math.abs(hv.formFace - heading) < 1e-9;
    hv.turretAngle = heading + 2; hv._turretIdle = 0;
    for (let i = 0; i < 120; i++) g.relaxTurret(hv, 0.05);
    o['the idle turret rests toward the front, not the hull'] = angDiff(hv.turretAngle, heading) < 0.05;
    // the selection card shows the stance
    g.selectedIds = new Set([shot.id]); g.updateSelectionUI();
    o['the card shows FORMATION: ENGAGE'] = /FORMATION: ENGAGE/.test(document.getElementById('selection-panel').textContent);
    // ENGAGE: chases an enemy it spots beyond weapon range, then walks back to its slot
    const home = { x: shot.formHome.x, y: shot.formHome.y };
    const z = g.createZombie('walker', home.x + shot.range + 40, home.y, true);
    z.speed = 0; z.hp = z.maxHp = 1e6; sync(); g.updateFogOfWar();
    let far = 0;
    for (let i = 0; i < 40; i++) { g.updateSimulation(0.05); far = Math.max(far, Math.hypot(shot.x - home.x, shot.y - home.y)); }
    o['ENGAGE: leaves the slot to chase what it spots (' + Math.round(far) + ' px)'] = far > 20;
    g.removeEntityQuiet(z); sync();
    step(8);
    o['ENGAGE: walks back to its slot when nothing is left'] = Math.hypot(shot.x - home.x, shot.y - home.y) < 12;
    o['HOLD: the held unit never moved'] = rif.holdPosition === true;
    // any new order ends the slot behaviour; so does STOP
    g.issueOrders([shot], { kind: 'move', x: shot.x + 30, y: shot.y }, false);
    o['a new order clears the slot behaviour'] = !shot.formEngage && !shot.formHome && shot.formFace === null;
    g.selectedIds = new Set([rif.id, hv.id]);
    g.stopUnit(rif); g.stopUnit(hv);
    o['STOP clears it too'] = !rif.holdPosition && rif.formFace === null && hv.formFace === null;
    // OWN SPEED: the Humvee is not capped
    d.pace = 'free'; g.formLibSave();
    g.issueFormationMove([rif, shot, sn, hv], X, Y - 500, false);
    o['OWN SPEED: no pace on the orders'] = [rif, shot, sn, hv].every(u => u.formMove && u.formMove.pace === 0);
    let vmax2 = 0;
    for (let i = 0; i < 120; i++) { g.updateSimulation(0.05); if (hv.state === 'move') vmax2 = Math.max(vmax2, Math.hypot(hv.vx || 0, hv.vy || 0)); }
    o['OWN SPEED: the Humvee drives faster than the infantry (' + Math.round(vmax2) + ')'] = vmax2 > pace * 1.2;
    step(12);
    // KEEP HEADING: no facing on arrival
    d.face = false; g.formLibSave();
    g.issueFormationMove([rif, sn], X, Y, false);
    o['KEEP HEADING: no facing on the orders'] = rif.formMove.face === null;
    // Shift queue: the behaviour of the LAST waypoint applies at the end
    d.face = true; g.formLibSave();
    g.issueFormationMove([rif, shot, sn, hv], X, Y - 150, false);
    g.issueFormationMove([rif, shot, sn, hv], X - 150, Y - 150, true, Math.PI);
    o['Shift queues a formation waypoint with its own behaviour'] = rif.orders.length === 1 && rif.orders[0].form && rif.orders[0].form.stance === 'hold' && Math.abs(rif.orders[0].form.face - Math.PI) < 1e-9;
    step(16);
    o['... applied when the last waypoint is reached'] = rif.state === 'idle' && rif.holdPosition === true && angDiff(rif.angle, Math.PI) < 0.05 && rif.orders.length === 0;
`);

// ---------------------------------------------------------------------------------------------- 4. interface
await run(4, 'Interface: formation bar, CUSTOM ▾ menu, EDIT, F3, hold-R preview, editor blocks the game keys', `
    o['LINE / WEDGE / BOX buttons are unchanged (3 data-formation buttons)'] = document.querySelectorAll('.form-btn[data-formation]').length === 3;
    const cb = document.getElementById('btn-form-custom'), eb = document.getElementById('btn-form-edit');
    o['the bar has CUSTOM ▾ (F3) and EDIT with pixel icons'] = !!cb && !!eb && /CUSTOM/.test(cb.textContent) && /F3/.test(cb.textContent) && /EDIT/.test(eb.textContent) && !!cb.querySelector('img.px-ico') && !!eb.querySelector('img.px-ico');
    // F3 with an empty library opens the editor
    key('F3');
    o['F3 with no custom formations opens the editor'] = g.formEdOpen === true;
    // keys are swallowed while the editor is open: WASD does not move the camera, X does not stop
    const cam0 = { x: g.cam.x, y: g.cam.y };
    key('KeyD'); g.updateCamera(0.2);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'd' }));
    o['WASD does not move the camera while the editor is open'] = g.cam.x === cam0.x && g.cam.y === cam0.y && !g.keys['KeyD'];
    key('KeyM');
    o['M toggles MIRROR inside the editor'] = g.feState().mirror === false && /OFF/.test(document.getElementById('btn-fe-mirror').textContent);
    g.feTemplate('line');
    document.getElementById('btn-fe-use').click();
    const d = g.formLib()[0];
    o['USE THIS FORMATION activates it and closes the editor'] = g.activeFormation === 'custom:' + d.id && !g.formEdOpen && cb.classList.contains('active') && !document.querySelector('.form-btn[data-formation].active');
    o['the CUSTOM button shows the formation name'] = cb.textContent.includes(d.name);
    // the menu
    const d2 = mkForm('SECOND', [{ c: 0, r: 0, role: 'any', stance: 'normal' }, { c: 1, r: 0, role: 'any', stance: 'normal' }]);
    cb.click();
    const items = [...document.querySelectorAll('#form-menu .fm-item[data-id]')];
    o['CUSTOM ▾ lists the formations and the editor entry'] = g.formMenuOpen && items.length === 2 && !!document.querySelector('#form-menu .fm-item[data-act="edit"]') && items[0].classList.contains('active');
    items[1].click();
    o['choosing one activates it and closes the menu'] = g.activeFormation === 'custom:' + d2.id && !g.formMenuOpen && document.getElementById('form-menu').style.display === 'none';
    cb.click(); key('KeyQ');
    o['Q closes the menu (nothing else)'] = !g.formMenuOpen && g.activeFormation === 'custom:' + d2.id;
    cb.click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    o['a click elsewhere closes the menu'] = !g.formMenuOpen;
    key('F3');
    o['F3 steps to the next custom formation'] = g.activeFormation === 'custom:' + d.id;
    key('F1');
    o['F1 still selects LINE'] = g.activeFormation === 'line' && !cb.classList.contains('active') && document.querySelector('.form-btn[data-formation="line"]').classList.contains('active');
    eb.click();
    o['EDIT opens the editor'] = g.formEdOpen; g.closeFormationEditor();
    // hold-R preview with a custom formation: stance colours come from the slot info, confirm issues the behaviour
    g.setFormation('custom:' + d2.id);
    d2.slots[0].stance = 'hold'; g.formLibSave();
    const a = unit('rifleman', -30, 60), b = unit('rifleman', 30, 60); sync();
    g.selectedIds = new Set([a.id, b.id]); g.updateSelectionUI();
    g.mouseWorld = { x: hq.x, y: hq.y - 200 };
    o['R starts a rotatable formation preview'] = g.beginRotation() === true && g.rot.kind === 'formation';
    g.applyRotationAngle('formation', 0.4); g.endRotation();
    const slots = g.formationPreviewSlots();
    o['the preview knows each unit\\'s slot and stance'] = slots && slots.length === 2 && g._formCache.meta.def.id === d2.id && [...g._formCache.meta.info.values()].some(i => i.stance === 'hold');
    g.render();
    g.confirmFormationPreview(g.formPreview.x, g.formPreview.y, false);
    o['confirming the preview issues the custom formation with the chosen facing'] = !g.formPreview && a.formMove && Math.abs(a.formMove.face - 0.4) < 1e-9 && [a, b].some(u => u.formMove.stance === 'hold');
    // a stale key (deleted formation) is refused
    o['an unknown custom formation is refused'] = g.setFormation('custom:nope') === false && g.activeFormation === 'custom:' + d2.id;
`);

// ---------------------------------------------------------------------------------------------- 5. saves
await run(5, 'Saves: active custom formation, units forming up, restore from the snapshot, old saves', `
    const d = mkForm('SAVED ONE', [{ c: 0, r: 0, role: 'rifleman', stance: 'hold' }, { c: 2, r: 0, role: 'any', stance: 'engage' }]);
    g.setFormation('custom:' + d.id);
    const a = unit('rifleman', -30, 60), b = unit('shotgunner', 30, 60); sync();
    g.issueFormationMove([a, b], hq.x, hq.y - 260, false);
    const ida = a.id;
    o['save / load works'] = saveLoad();
    const a2 = g.getEntityById(ida);
    o['the active custom formation survives a save / load'] = g.activeFormation === 'custom:' + d.id && document.getElementById('btn-form-custom').classList.contains('active');
    o['units forming up keep their slot behaviour'] = a2 && a2.formMove && a2.formMove.stance === 'hold';
    step(10);
    o['... and apply it on arrival after loading'] = a2.holdPosition === true;
    // another browser (empty library): the save's snapshot brings the active formation back
    g.openHome('saves'); g.saveToSlot('slot2', false); g.closeHome();
    localStorage.removeItem(FORMATION_STORE); g._formLib = null;
    o['(library emptied)'] = g.formLib().length === 0;
    g.loadFromSlot('slot2'); g.closeHome(); g.paused = true;
    o['loading restores the active formation into the library from the snapshot'] = g.formLib().length === 1 && g.formLib()[0].id === d.id && g.formLib()[0].name === 'SAVED ONE' && g.activeFormation === 'custom:' + d.id;
    // an old save with the removed Column / a built-in formation
    g.setFormation('wedge');
    g.openHome('saves'); g.saveToSlot('slot2', false); g.closeHome();
    o['a built-in formation saves no custom snapshot'] = g.activeFormDef === null;
    g.activeFormation = 'column'; g.activeFormDef = null;
    g.openHome('saves'); g.saveToSlot('slot2', false); g.loadFromSlot('slot2'); g.closeHome(); g.paused = true;
    o['an old save with COLUMN continues as LINE'] = g.activeFormation === 'line' && document.querySelector('.form-btn[data-formation="line"]').classList.contains('active');
    g.activeFormation = 'custom:gone'; g.activeFormDef = null;
    g.openHome('saves'); g.saveToSlot('slot2', false); g.loadFromSlot('slot2'); g.closeHome(); g.paused = true;
    o['a save whose custom formation is gone (no snapshot) continues as LINE'] = g.activeFormation === 'line';
    o['editor state is not saved'] = (() => { const s = g.serializeGame(); return !('_fe' in s.state) && !('formEdOpen' in s.state) && !('_formLib' in s.state); })();
`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll formation checks passed');
process.exit(failed ? 1 : 0);
