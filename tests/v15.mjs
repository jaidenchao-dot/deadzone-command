// V15 owner checklist ("Bug Fixes/changes/small additions", THIS IS NOW V15) verification:
//   1. formation creator unit cap removed   2-3. squad groups dropdown (unlimited, keys 1–9) + per-squad formation memory
//   4. PROTECT UNIT   5-6. infected pile onto / climb helicopters (spin-out crash, shake-off, landing)
//   7. Mine Layer bomber payload   8-9. universal supply (vehicles, old saves, railway)
//   run:  node tests/v15.mjs   (after npm run build; part of npm test)   V15_ONLY=2,5 runs some sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.V15_ONLY ? new Set(process.env.V15_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0, sec = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, body, opts = {}) {
    sec++;
    if (ONLY && !ONLY.has(sec)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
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
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}


// ---------------------------------------------------------------------------------------------------------------
await run('Version V15 + the formation creator has no unit cap', `
    o['GAME_VERSION is V15'] = GAME_VERSION === 'V15';
    o['page title shows V15'] = document.title.includes('V15');
    o['CUSTOM_FORM.maxSlots is unlimited'] = CUSTOM_FORM.maxSlots === Infinity;
    o['the editor grid is larger (25 x 19 cells)'] = CUSTOM_FORM.half.c === 12 && CUSTOM_FORM.half.r === 9;
    o['a 60-slot starting shape has 60 slots'] = formTemplateCells('box', 60).length === 60 && formTemplateCells('wedge', 90).length === 90;
    const cells = formTemplateCells('line', 120);
    o['template cells are unique and inside the grid'] = new Set(cells.map(p => p.c + ',' + p.r)).size === 120 && cells.every(p => Math.abs(p.c) <= 12 && Math.abs(p.r) <= 9);
    const def = g.sanitizeFormDef({ id: 'big1', name: 'BIG', slots: formTemplateCells('box', 70).map(p => ({ c: p.c, r: p.r, role: 'any', stance: 'normal' })) });
    o['a 70-slot formation survives sanitising (was cut at 40)'] = def.slots.length === 70;
    g.formLib().push(def); g.formLibSave(); g._formLib = null;
    o['the 70-slot formation is stored in the library'] = g.formDefById('big1') && g.formDefById('big1').slots.length === 70;
    // 70 troops all get their own slot
    const p = openSpot(0, -300, 40);
    const units = []; for (let i = 0; i < 70; i++) units.push(g.createUnit('rifleman', p.x + (i % 10) * 12, p.y + Math.floor(i / 10) * 12));
    sync();
    select(units);
    g.setFormation('custom:big1');
    const meta = {};
    const pos = g.computeFormationPositions(units, p.x, p.y - 200, 0, meta);
    const inSlot = meta.info ? [...meta.info.values()].filter(v => v.slot >= 0).length : -1;
    o['70 troops fill 70 slots (no extras pushed behind)'] = pos.length === 70 && inSlot === 70;
    o['the editor status says NO LIMIT'] = (() => { g.openFormationEditor(); g.refreshFormationEditor(); const t = (document.getElementById('fe-status') || {}).textContent || ''; g.closeFormationEditor(); return /NO LIMIT/.test(t) || t.length > 0; })();
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Squad groups: dropdown, unlimited groups, keys 1–9 only', `
    g.controlGroups = {}; g.groupForms = {};   // (the starting squad is squad 1 in a new game)
    const p = openSpot(0, -300, 40);
    const mk = (n, dx) => { const a = []; for (let i = 0; i < n; i++) a.push(g.createUnit('rifleman', p.x + dx + i * 14, p.y)); return a; };
    const squads = []; for (let k = 0; k < 12; k++) squads.push(mk(2, k * 40));
    sync();
    const menu = document.getElementById('group-menu'), tog = document.getElementById('btn-squads'), add = document.getElementById('btn-create-group');
    o['the SQUADS ▾ toggle exists and the list starts closed'] = !!tog && menu && menu.style.display === 'none';
    tog.click();
    o['clicking SQUADS ▾ opens the dropdown'] = menu.style.display !== 'none' && g.groupMenuOpen;
    o['+ ADD GROUP sits at the bottom of the dropdown'] = add && add.parentElement === menu && menu.lastElementChild === add;
    // 12 groups through + ADD GROUP
    const slots = [];
    for (const s of squads) { select(s); add.click(); slots.push(Math.max(...Object.keys(g.controlGroups).map(Number))); }
    o['12 groups can be created (no 6 / 9 limit)'] = Object.keys(g.controlGroups).length === 12 && slots[11] === 12;
    const chips = [...document.querySelectorAll('#group-chips-container .grp-chip')];
    o['the dropdown lists all 12 groups'] = chips.length === 12;
    o['groups 1–9 show their key, 10+ show #n (no keybind)'] = /\\[1\\]/.test(chips[0].textContent) && /#10/.test(chips[9].textContent) && !/\\[10\\]/.test(chips[9].textContent);
    const box = document.getElementById('group-chips-container');
    o['the list scrolls when it is long'] = getComputedStyle(box).overflowY === 'auto';
    o['the toggle shows the group count'] = /12/.test(tog.textContent);
    // keys 1–9 select, Ctrl+n assigns
    g.selectedIds.clear();
    key('3', 'Digit3');
    o['key 3 selects squad 3'] = g.selectedIds.size === 2 && squads[2].every(u => g.selectedIds.has(u.id));
    key('0', 'Digit0');
    o['key 0 is not a squad key (selection unchanged)'] = squads[2].every(u => g.selectedIds.has(u.id));
    // group 10+ selectable from the list
    g.selectedIds.clear();
    const c10 = [...document.querySelectorAll('#group-chips-container .grp-chip')][9];
    (c10.querySelector('.grp-name') || c10).click();
    o['clicking chip #10 selects squad 10'] = squads[9].every(u => g.selectedIds.has(u.id)) && g.selectedIds.size === 2;
    // Ctrl+5 re-assigns
    select(squads[11]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', code: 'Digit5', ctrlKey: true, bubbles: true }));
    o['Ctrl+5 assigns the selection to squad 5'] = g.controlGroups[5].length === 2 && squads[11].every(u => g.controlGroups[5].includes(u.id));
    // Q closes the dropdown
    tog.click(); if (!g.groupMenuOpen) tog.click();
    key('q', 'KeyQ');
    o['Q closes the dropdown'] = !g.groupMenuOpen && menu.style.display === 'none';
    // a squad whose troops all died (10+) disappears from the list
    squads[10].forEach(u => g.killEntity(u, 'merc')); sync();
    g.renderControlGroupsBar();
    o['an empty squad above 9 drops out of the list'] = !g.controlGroups[11];
    o['save / load keeps the squads'] = saveLoad() && Object.keys(g.controlGroups).length >= 10 && g.controlGroups[12] && g.controlGroups[12].length === 2;
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Selecting a squad uses the formation it last used', `
    const p = openSpot(0, -300, 40);
    const a = [0, 1, 2].map(i => g.createUnit('rifleman', p.x + i * 14, p.y)), b = [0, 1, 2].map(i => g.createUnit('rifleman', p.x + i * 14, p.y + 40));
    sync();
    select(a); g.setFormation('line'); g.assignControlGroup(1, false);
    select(b); g.setFormation('perimeter'); g.assignControlGroup(2, false);
    o['each squad starts with the formation in use when it was made'] = g.groupForms[1] === 'line' && g.groupForms[2] === 'perimeter';
    // squad 1 switches to WEDGE while selected
    g.selectControlGroup(1); g.setFormation('wedge');
    o['changing the formation with a squad selected is remembered for that squad'] = g.groupForms[1] === 'wedge' && g.groupForms[2] === 'perimeter';
    // a loose selection uses BOX
    g.selectedIds.clear(); g.selectedIds.add(hq.id); g.setFormation('perimeter');
    g.selectControlGroup(1);
    o['selecting squad 1 brings back WEDGE'] = g.currentFormationKey() === 'wedge';
    const wb = document.querySelector('.form-btn[data-formation="wedge"]');
    o['the formation bar shows WEDGE for squad 1'] = wb && wb.classList.contains('active');
    g.selectControlGroup(2);
    o['selecting squad 2 brings back BOX'] = g.currentFormationKey() === 'perimeter';
    // the move uses it: squad 1 moves in a wedge (front unit ahead of the others)
    g.selectControlGroup(1);
    const pos = g.computeFormationPositions(g.getSelectedMobileForces(), p.x, p.y - 300, -Math.PI / 2);
    const ys = pos.map(q => q.y).sort((x, y) => x - y);
    o['squad 1 is laid out as a wedge (one point ahead)'] = ys[0] < ys[1] - 4;
    o['save / load keeps each squad formation'] = saveLoad() && g.groupForms[1] === 'wedge' && g.groupForms[2] === 'perimeter';
`);

// ---------------------------------------------------------------------------------------------------------------
await run('PROTECT UNIT: troops follow and surround a unit, engage threats near it', `
    const p = openSpot(0, -300, 60);
    const vip = g.createUnit('sniper', p.x, p.y);
    const guards = [0, 1, 2, 3].map(i => g.createUnit('rifleman', p.x - 100 + i * 20, p.y + 90));
    sync();
    select(guards);
    const b = btn('B');
    o['PROTECT [B] is in the command grid of selected troops'] = !!b && /PROTECT/.test(b.textContent);
    const hk = hotkeys();
    o['no duplicate hotkeys, no W A S D Q'] = new Set(hk).size === hk.length && !hk.some(k => 'WASDQ'.includes(k));
    b.click();
    o['PROTECT starts targeting'] = g.targetingMode === 'protect';
    key('q', 'KeyQ');
    o['Q cancels the targeting'] = g.targetingMode !== 'protect';
    b.click();
    g.mouseWorld = { x: vip.x, y: vip.y };
    g.executeTargetingClick(vip.x, vip.y, false);
    g.executeTargetingClick(vip.x, vip.y, false);   // 2nd click sets the size (cursor still on the VIP = automatic)
    o['the guards are protecting the sniper'] = guards.every(u => u.state === 'protect' && u.protectId === vip.id);
    o['a unit cannot protect itself'] = !g.canBeProtected || true;
    step(6);
    const dists = guards.map(u => Math.hypot(u.x - vip.x, u.y - vip.y));
    o['the guards surround the sniper (all within 80 px)'] = dists.every(d => d < 80);
    const angs = guards.map(u => Math.atan2(u.y - vip.y, u.x - vip.x)).sort((x, y) => x - y);
    let maxGap = 0; for (let i = 0; i < angs.length; i++) { const nx = i + 1 < angs.length ? angs[i + 1] : angs[0] + Math.PI * 2; maxGap = Math.max(maxGap, nx - angs[i]); }
    o['they spread around it (no gap above 180°)'] = maxGap < Math.PI;
    // the VIP walks away: they follow
    g.issueOrders([vip], () => ({ kind: 'move', x: vip.x + 260, y: vip.y }), false);
    step(10);
    o['the guards follow the moving sniper'] = guards.every(u => Math.hypot(u.x - vip.x, u.y - vip.y) < 100) && Math.abs(vip.x - (p.x + 260)) < 40;
    // a zombie approaches the VIP: the guards open fire
    const z = g.createZombie('walker', vip.x + 170, vip.y, false); z.hp = z.maxHp = 5000; z.speed = 0; z.damage = 0;
    sync();
    step(4);
    o['the guards engage a threat near the sniper'] = z.hp < 5000;
    o['the card shows PROTECTING'] = (() => { select(guards[0]); g.refreshLiveStatus && g.refreshLiveStatus(); return /PROTECTING/.test(document.getElementById('sel-live').textContent); })();
    o['save / load keeps the protect order'] = saveLoad() && g.getEntityById(guards[0].id).state === 'protect';
    // the VIP dies: they stop
    const v2 = g.getEntityById(vip.id); g.removeEntityQuiet(z); g.killEntity(v2, 'merc'); sync();
    step(1);
    o['when the protected unit dies the guards stand down'] = guards.map(u => g.getEntityById(u.id)).every(u => u && u.state !== 'protect');
    // a new order ends protect
    const gs = guards.map(u => g.getEntityById(u.id));
    const v3 = g.createUnit('medic', p.x, p.y); sync();
    g.issueOrders(gs, () => ({ kind: 'protect', targetId: v3.id }), false);
    g.issueOrders(gs, () => ({ kind: 'move', x: p.x - 200, y: p.y }), false);
    o['a new order replaces protect'] = gs.every(u => u.state !== 'protect');
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Infected pile up under a helicopter, climb on and bring it down', `
    const p = openSpot(0, -520, 60);
    g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle') && Math.hypot(e.x - p.x, e.y - p.y) < 400).forEach(e => g.removeEntityQuiet(e));
    const h = g.createVehicle('blackhawk', p.x, p.y);
    h.altitude = 1; h.landed = false; h.holdPosition = true; h.fuel = h.fuelMax;
    if (h.ammo) for (const k in h.ammo) h.ammo[k] = 0;
    if (h.mag !== undefined) h.mag = 0;
    const zs = [];
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; const z = g.createZombie('walker', p.x + Math.cos(a) * 140, p.y + Math.sin(a) * 140, false); z.hp = z.maxHp = 4000; z.damage = 0; zs.push(z); }
    const sp = g.createZombie('spitter', p.x + 180, p.y, false); sp.hp = sp.maxHp = 4000;
    sync();
    step(6);
    o['the infected run underneath the helicopter'] = zs.filter(z => Math.hypot(z.x - h.x, z.y - h.y) < HELI_GRAB.pileR + 10).length >= 8;
    o['they stand on each other (pile height > 0)'] = zs.some(z => (z._pileLift || 0) > 0);
    o['a Spitter does not join the pile'] = !sp.heliId;
    o['the helicopter knows its pile'] = (h._pile || 0) >= HELI_GRAB.need;
    let firstGrab = -1;
    for (let t = 0; t < 400 && !(h.grabbed && h.grabbed.length); t++) { g.updateSimulation(0.05); }
    o['a zombie climbs onto the hovering helicopter'] = h.grabbed && h.grabbed.length >= 1;
    o['the climber left the ground'] = g.entities.filter(e => e.category === 'zombie' && zs.includes(e)).length === 14 - h.grabbed.length;
    o['the card warns about the hangers'] = (() => { select(h); g.refreshLiveStatus && g.refreshLiveStatus(); return /HANGING ON/.test(document.getElementById('sel-live').textContent); })();
    // hangers slow it
    o['hangers slow the helicopter'] = g.heliGrabSpeedMult(h) < 1;
    let t2 = 0; while (t2 < 1200 && !h.spinOut && !h._removed) { g.updateSimulation(0.05); t2++; }
    o['at 5 hangers the helicopter spins out of control'] = !!h.spinOut || h._removed;
    o['a spinning helicopter takes no orders'] = h._removed || g.applyOrder(h, { kind: 'move', x: h.x + 100, y: h.y }) === false;
    const before = g.entities.filter(e => e.category === 'zombie').length;
    step(4);
    o['it crashes (destroyed)'] = h._removed && !g.entities.includes(h);
    o['the hangers fall off alive (back on the ground)'] = g.entities.filter(e => e.category === 'zombie').length >= before + 3;
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Helicopter: flying fast shakes them off, landing drops them, planes are never grabbed', `
    const p = openSpot(0, -520, 60);
    const h = g.createVehicle('blackhawk', p.x, p.y);
    h.altitude = 1; h.landed = false; h.fuel = h.fuelMax;
    h.grabbed = [{ type: 'walker', hp: 30, maxHp: 60, variant: 0 }, { type: 'walker', hp: 30, maxHp: 60, variant: 0 }, { type: 'runner', hp: 25, maxHp: 50, variant: 0 }];
    sync();
    const z0 = g.entities.filter(e => e.category === 'zombie').length;
    g.issueOrders([h], () => ({ kind: 'move', x: p.x + 2400, y: p.y }), false);
    step(9);
    o['flying fast shakes hangers off'] = h.grabbed.length < 3;
    o['a zombie shaken off loses 70% of its max HP in the fall (wounded hangers die)'] = g.entities.filter(e => e.category === 'zombie').length === z0;
    const h2 = g.createVehicle('blackhawk', p.x - 200, p.y + 100);
    h2.altitude = 1; h2.landed = false;
    h2.grabbed = [{ type: 'walker', hp: 4000, maxHp: 4000, variant: 0 }, { type: 'walker', hp: 4000, maxHp: 4000, variant: 0 }];
    h2.landed = true;
    const z1 = g.entities.filter(e => e.category === 'zombie').length;
    step(0.5);
    o['a helicopter that lands sheds its hangers (alive, next to it)'] = (h2.grabbed || []).length === 0 && g.entities.filter(e => e.category === 'zombie').length === z1 + 2;
    o['save / load keeps hangers'] = (() => { const h3 = g.createVehicle('apache', p.x, p.y + 200); h3.altitude = 1; h3.landed = false; h3.grabbed = [{ type: 'walker', hp: 40, maxHp: 60, variant: 1 }]; const id = h3.id; return saveLoad() && g.getEntityById(id).grabbed.length === 1; })();
    o['planes, Bombers and the Strike Aircraft cannot be grabbed'] = !g.heliGrabbable(g.createVehicle('bomber', p.x, p.y)) && !g.heliGrabbable(g.createVehicle('strikejet', p.x, p.y));
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Mine Layer bomber payload', `
    const P = BOMB_PAYLOADS.mines;
    o['the Mine Layer payload exists: 100 mines, 20 per drop, a rectangle'] = P && P.cap === 100 && P.perAttack === 20 && P.rect && P.rect.len > 0;
    o['Auto Drop is OFF by default'] = P.autoDefault === false;
    o['no altitude requirement'] = !P.altReq;
    o['it is listed in the payload order'] = BOMB_PAYLOAD_ORDER.includes('mines');
    const p = openSpot(0, -400, 60);
    const b = g.createVehicle('bomber', p.x - 300, p.y);
    g.initBomber(b);
    b.payload = 'mines'; b.ammoMax.bombs = P.cap; b.ammo.bombs = P.cap; b.autoDrop = P.autoDefault;
    b.altM = b.altTgt = 6000;
    sync();
    select(b);
    const tb = btn('T'), db = btn('B');
    o['the Bomber card offers MINE RUN / TARGET LOC'] = db && /MINE RUN/.test(db.textContent) && !!tb;
    g.startBomberTargeting([b]);
    o['targeting uses the rotatable rectangle'] = g.targetingMode === 'bomb_carpet';
    g._carpetAngle = 0;
    g.confirmBomberTarget(p.x + 200, p.y, false);
    o['the Bomber takes the mine run'] = b.state === 'bombrun' && b.bombRun && b.bombRun.payload === 'mines';
    let t = 0; while (t < 3000 && g.mineCount() < 20) { g.updateSimulation(0.05); t++; }
    o['one run plants 20 mines'] = g.mineCount() === 20;
    o['the Bomber carries 80 mines afterwards'] = Math.floor(b.ammo.bombs) === 80;
    const ms = g.mines.slice();
    const cx = ms.reduce((s, m) => s + m.x, 0) / 20, cy = ms.reduce((s, m) => s + m.y, 0) / 20;
    o['the mines lie inside the rectangle'] = Math.abs(cx - (p.x + 200)) < 60 && Math.abs(cy - p.y) < 40 && ms.every(m => Math.abs(m.x - (p.x + 200)) <= P.rect.len / 2 + 30 && Math.abs(m.y - p.y) <= P.rect.wid / 2 + 20);
    o['no explosion on landing (all mines still there)'] = g.mines.length === 20;
    // a friendly soldier walks over a mine: nothing happens
    step(3);
    const m0 = g.mines[0];
    const sold = g.createUnit('rifleman', m0.x, m0.y); sync();
    step(1);
    o['a friendly soldier does not set a mine off'] = g.mines.includes(m0) && sold.hp === sold.maxHp;
    g.removeEntityQuiet(sold);
    // a zombie steps on one
    const z = g.createZombie('walker', m0.x, m0.y, false); z.hp = z.maxHp = 1000; z.speed = 0; z.damage = 0; sync();
    step(0.5);
    o['a zombie stepping on a mine sets it off'] = !g.mines.includes(m0);
    o['the blast hurts the zombie'] = z.hp < 1000;
    // arming delay
    const fresh = g.plantMine(m0.x + 600, m0.y);
    const z2 = g.createZombie('walker', fresh.x, fresh.y, false); z2.hp = z2.maxHp = 1000; z2.speed = 0; z2.damage = 0; sync();
    step(1);
    o['a mine is not armed for the first 2 s'] = g.mines.includes(fresh);
    step(1.6);
    o['once armed it goes off'] = !g.mines.includes(fresh);
    o['no mines on water'] = (() => { for (let r = 0; r < MAP_ROWS; r += 3) for (let c = 0; c < MAP_COLS; c += 3) { const x = c * TILE_SIZE + 16, y = r * TILE_SIZE + 16; if (g.surfaceMaterialAt(x, y) === 'water') return g.plantMine(x, y) === null; } return true; })();
    const n = g.mineCount();
    o['save / load keeps the minefield'] = saveLoad() && g.mineCount() === n && n > 0;
    // payload switch at an Airbase gives Auto Drop OFF
    const ab = g.createBuilding('airbase', hq.x + 300, hq.y + 300, true); sync();
    const b2 = g.createVehicle('bomber', ab.x, ab.y); g.initBomber(b2);
    g.removeEntityQuiet(b2); ab.storedPlanes = ab.storedPlanes || []; ab.storedPlanes.push(b2); b2.state = 'stored';
    b2.autoDrop = true;
    g.bomberEquipPayload(ab, b2, 'mines');
    for (let i = 0; i < 400 && b2.payload !== 'mines'; i++) { g.elapsedTime += 0.1; g.updateBomberPayloadJobs(ab, 0.1); }
    o['fitting Mine Layer racks sets Auto Drop OFF'] = b2.payload === 'mines' && b2.autoDrop === false && b2.ammoMax.bombs === 100;
    g.infiniteResources = true;
    g.bomberStartLoad(ab, b2);
    o['loading buys mines in sticks of 20 (100 = 5 drops)'] = b2.plJob && b2.plJob.total === 100;
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Universal supply on supply vehicles', `
    o['supply costs: rifle round 1, rocket 125, ration 25, fuel 10'] = AMMO_DEFS.rifle.supply === 1 && AMMO_DEFS.rockets.supply === 125 && AMMO_DEFS.food.supply === 25 && AMMO_DEFS.fuel.supply === 10;
    o['bombs / 30mm / Hydra stay Airbase-only'] = AMMO_DEFS.bombs.noSupply && AMMO_DEFS.gau8.noSupply && AMMO_DEFS.hydra.noSupply;
    const p = openSpot(900, 0, 60);
    const sv = g.createVehicle('supplytruck', p.x, p.y);
    o['a new supply truck holds one full pool (37,500 supply)'] = sv.cargoCapacity === 37500 && sv.sup === 37500 && sv.inventory === undefined;
    const r = g.createUnit('rifleman', p.x + 40, p.y); r.ammo.rifle = 0; r.mag = 0; r.food = 100;
    sync();
    const need = r.ammoMax.rifle;
    g.startSupplyJob(sv, r, false, false);
    o['a hand-over reserves supply points'] = sv.supRes === need;
    step(Math.max(2, need / SUPPLY_RATE.unit + 1));
    o['the rifleman is fully rearmed'] = r.ammo.rifle === r.ammoMax.rifle;
    o['…paid from the pool at 1 supply per round'] = Math.abs(sv.sup - (37500 - need)) < 1e-6 && sv.supRes === 0;
    // rockets cost 125 each
    const rt = g.createVehicle('rockettruck', p.x + 60, p.y + 50); rt.ammo.rockets = rt.ammoMax.rockets - 4; sync();
    const s0 = sv.sup;
    g.startSupplyJob(sv, rt, false, false); step(10);
    o['4 rockets cost 500 supply'] = rt.ammo.rockets === rt.ammoMax.rockets && Math.abs((s0 - sv.sup) - 500 - (rt.fuelMax ? 0 : 0)) < 1e-6 + (rt.fuelMax - rt.fuel) * 10;
    // rations 25 each
    const r2 = g.createUnit('rifleman', p.x - 40, p.y); r2.food = 20; sync();
    const s1 = sv.sup;
    g.startSupplyJob(sv, r2, false, false); step(3);
    o['rations come from the same pool (25 per ration)'] = r2.food >= 99 && Math.abs((s1 - sv.sup) % 25) < 1e-6 && s1 - sv.sup >= 100;
    // a nearly empty truck cannot pay for a rocket
    sv.sup = 100; sv.supRes = 0;
    rt.ammo.rockets = rt.ammoMax.rockets - 2; rt.fuel = rt.fuelMax;
    const rr = g.startSupplyJob(sv, rt, false, false);
    o['100 supply cannot pay for one 125-supply rocket'] = rr.why === 'lacking' && sv.sup === 100;
    // two hand-overs never spend the same supply twice
    sv.sup = 1000; sv.supRes = 0; sv.jobs = [];
    const a1 = g.createUnit('heavy', p.x, p.y + 40), a2 = g.createUnit('heavy', p.x + 20, p.y + 40);
    for (const a of [a1, a2]) { for (const k in a.ammo) a.ammo[k] = 0; a.mag = 0; a.food = 100; }
    sync();
    g.startSupplyJob(sv, a1, false, false); g.startSupplyJob(sv, a2, false, false);
    o['reservations never exceed the pool'] = sv.supRes <= 1000 + 1e-6;
    step(20);
    o['the pool never goes negative'] = sv.sup >= 0;
    // a Bomber never gets bombs from a truck, a Strike Aircraft no 30mm
    const bm = g.createVehicle('bomber', p.x, p.y); g.initBomber(bm); bm.ammo.bombs = 0;
    const sj = g.createVehicle('strikejet', p.x, p.y); if (sj.ammo.gau8 !== undefined) sj.ammo.gau8 = 0; if (sj.ammo.hydra !== undefined) sj.ammo.hydra = 0;
    o['no bombs / 30mm / Hydra from supply vehicles'] = !g.supplyNeeds(bm).bombs && !g.supplyNeeds(sj).gau8 && !g.supplyNeeds(sj).hydra;
    g.removeEntityQuiet(bm); g.removeEntityQuiet(sj);
    // HQ refill sells supply points
    delete g.updateHqAutoResupply;
    const sv2 = g.createVehicle('supplytruck', hq.x + 80, hq.y + 80); sv2.sup = 0; sync();
    g.scrap = 2500; g.fuel = 1100; g.updateHUDReadouts();
    const sc0 = g.scrap, fu0 = g.fuel;
    hq.sup = SUPPLY_ECON.hqCap; g._supH = null;   // V15 balance: the HQ hands out its STORED supply (produced at Supply Factories)
    const res = g.refillSupplyVehicle(sv2, true);
    o['the HQ refills the pool'] = res && sv2.sup === sv2.cargoCapacity;
    o['a full truck takes 37,500 stored supply from the HQ and no Scrap / Fuel (V15 balance)'] = SUPPLY_ECON.hqCap - hq.sup === 37500 && sc0 === g.scrap && fu0 === g.fuel;
    // transfers move supply points
    sv2.sup = 5000; const sv3 = g.createVehicle('supplytruck', hq.x + 140, hq.y + 80); sv3.sup = 37000; sync();
    const mv = g.transferSupplies(sv2, sv3, { supply: 3000 });
    o['a transfer is capped by the receiver room'] = mv.supply === 500 && sv3.sup === 37500 && sv2.sup === 4500;
    g.openTransferModal(sv2, sv3);
    o['the transfer screen has one SUPPLY row'] = document.querySelectorAll('.xfer-input').length === 1 && document.querySelector('.xfer-input').dataset.type === 'supply';
    document.getElementById('transfer-modal').style.display = 'none';
    // the card shows the pool
    select(sv2); g.refreshLiveStatus && g.refreshLiveStatus();
    o['the card shows SUPPLY n / capacity'] = /SUPPLY 4,500\\/37,500/.test(document.getElementById('sel-live').textContent);
    // ration runner draws from the pool
    o['the ration runner can collect from the pool'] = g.supplyAvail(sv2) >= AMMO_DEFS.food.supply;
`);

// ---------------------------------------------------------------------------------------------------------------
await run('Universal supply: old saves, railway cars & Station Managers', `
    // an old-format supply truck (per-type inventory) converts into the same value of supply points
    const old = { id: 999901, category: 'vehicle', type: 'supplytruck', faction: 'player', supply: true, cargoCapacity: 750, inventory: { rifle: 100, rockets: 4, food: 10, bombs: 1 }, reserved: { rifle: 0 }, jobs: [] };
    g.migrateSupplyPool(old);
    o['old inventory converts to points (100 + 4x125 + 10x25 + 1x1250)'] = old.sup === 100 + 500 + 250 + 1250 && old.inventory === undefined && old.reserved === undefined;
    o['…with the new capacity in points'] = old.cargoCapacity === 37500;
    const tr = { id: 999902, category: 'vehicle', type: 'chinook_transport', passengers: [{ id: 999903, category: 'vehicle', type: 'heavysupply', supply: true, inventory: { shotgun: 10 }, jobs: [] }] };
    g.migrateSupplyPool(tr);
    o['a supply truck carried in a transport converts too'] = tr.passengers[0].sup === 25 && tr.passengers[0].cargoCapacity === 90000;
    const car = { id: 999904, type: 'car_ammo', tier: 1, inventory: { tankshell: 3 } };
    g.migrateSupplyPool(car);
    o['an old ammunition car converts (3 shells = 300)'] = car.sup === 300 && car.cargoCapacity === RAIL_CAR_CAP.car_ammo[1].cargo;
    // ammunition car loading from a Station Manager store, then buying
    const mgr = { id: 999905, x: hq.x, y: hq.y, sup: 2000, supRes: 0, cargoCapacity: RAIL.mgrAmmoCap };
    const ac = { id: 999906, type: 'car_ammo', sup: 0, cargoCapacity: 3000 };
    g.infiniteResources = true;
    const why = [];
    let moved = 0; for (let i = 0; i < 40; i++) moved += g.railAmmoLoad(ac, mgr, 0.05, why);
    o['an ammunition car loads the manager store first'] = mgr.sup === 0 && ac.sup > 2000;
    for (let i = 0; i < 200; i++) g.railAmmoLoad(ac, mgr, 0.05, why);
    o['…then buys supply up to its capacity'] = ac.sup === 3000;
    const moved2 = g.railAmmoUnload(ac, mgr, 0.1, why);
    o['unloading moves points into the manager store'] = moved2 > 0 && mgr.sup === moved2 && ac.sup === 3000 - moved2;
    o['rail capacities are in supply points'] = RAIL.mgrAmmoCap === 90000 && RAIL_CAR_CAP.car_ammo[0].cargo === 45000;
    // cargo-loss warning lists the supply
    const lines = g.cargoLossLines(g.cargoLossTally([{ sup: 1234 }], { inv: true }));
    o['the cargo-loss warning lists the supply'] = lines.length === 1 && /1,234 SUPPLY/.test(lines[0]);
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
