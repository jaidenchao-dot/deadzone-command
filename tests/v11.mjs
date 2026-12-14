// V11 verification: special items (pickup / equip / drop / HQ storage / deploy / death drops / uniqueness), the Radio,
// HQ-relative coordinates, the Tactical Map, radio-directed fire missions, artillery rebalance (local auto range,
// dispersion, Hold Fire, building protection), friendly fire, missiles, save compatibility and Infinite Map Mode.
//   run:  node tests/v11.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, settings, body) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(settings)});
        document.getElementById('btn-deploy').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const see = (x, y) => { const row = g.fog[Math.floor(y / TILE_SIZE)]; if (row) row[Math.floor(x / TILE_SIZE)] = 2; };
        const clearZone = (x, y, rad) => g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && Math.hypot(e.x - x, e.y - y) < rad).forEach(z => g.removeEntityQuiet(z));
        const dummy = (type, x, y) => { const z = g.createZombie(type, x, y); z.speed = 0; z.cooldown = 1e9; z.fireRate = 1e9; z.hp = z.maxHp = 1e6; see(x, y); return z; };
        // every record has exactly one home and no entity / inventory references a record twice
        const consistent = () => { const recs = g.specialItems; const ids = new Set(recs.map(r => r.id)); if (ids.size !== recs.length) return 'dup record ids';
            let homes = 0; const seen = new Set();
            for (const r of recs) { if (r.state === 'ground') { const e = g.entities.filter(q => q.category === 'item' && q.itemId === r.id); if (e.length !== 1) return 'ground record ' + r.id + ' has ' + e.length + ' entities'; homes++; }
                else if (r.state === 'hq') { if (g.hqItems.filter(i => i === r.id).length !== 1) return 'hq record ' + r.id + ' not exactly once in storage'; homes++; }
                else if (r.state === 'carried') { const h = g.findItemHolder(r.id); if (!h) return 'carried record ' + r.id + ' has no holder'; homes++; } else return 'bad state'; }
            const walk = (list) => { for (const e of list) { if (e.itemIds) for (const id of e.itemIds) { if (seen.has(id)) return 'item ' + id + ' in two inventories'; seen.add(id); if (!ids.has(id)) return 'inventory references unknown item ' + id; } if (e.passengers) { const r = walk(e.passengers); if (r) return r; } } return null; };
            const w = walk(g.entities); if (w) return w;
            if (g.entities.filter(e => e.category === 'item').length !== recs.filter(r => r.state === 'ground').length) return 'ground entity count mismatch';
            return homes === recs.length ? true : 'homes ' + homes + ' != ' + recs.length; };
        explore();
        const noFlares = () => { g.specialItems.filter(r => r.type === 'airstrike' || r.type === 'havoc_core').forEach(r => g.consumeItem(r)); g._flaresPlaced = true; g.havocCoresSpawned = 3; };   // V13: + the HAVOC Cores
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

await run('Special items: HQ storage, deploy, pickup, capacity, equip, drop, store, death, uniqueness', {}, `
    const hq = g.getHqEntity();
    clearZone(hq.x, hq.y, 1600);
    o['HQ starts with 5 Radios in Special Items Storage (plus the 3 A-10 flares on the ground)'] = g.specialItems.filter(r => r.type === 'radio').length === 5 && g.hqItems.length === 5 && g.specialItems.filter(r => r.type === 'radio').every(r => r.state === 'hq' && r.equipped === false) && g.specialItems.filter(r => r.type === 'airstrike').length === 3;
    noFlares();
    o['item records are consistent'] = consistent();
    const eng = g.entities.find(e => e.type === 'engineer');
    // deploy: too far is refused, near HQ puts exactly one entity on the ground
    const rid = g.hqItems[0];
    o['deploying far from HQ is refused and the item stays in storage'] = g.deployItemFromHq(rid, hq.x + 900, hq.y) === false && g.hqItems.includes(rid) && !g.entities.some(e => e.category === 'item');
    // open ground near HQ with nothing parked on it (a right-click on a spot with a vehicle would board the vehicle)
    const clearSpot = (() => { for (let r = 120; r <= 220; r += 20) for (let a = 0; a < Math.PI * 2; a += 0.25) { const x = hq.x + Math.cos(a) * r, y = hq.y + Math.sin(a) * r; if (g.isSpotWalkable(x, y, []) && g.isSpotClearOfEntities(x, y, 40)) return { x, y }; } return { x: eng.x + 40, y: eng.y }; })();
    o['deploying next to HQ puts the item on the ground'] = g.deployItemFromHq(rid, clearSpot.x, clearSpot.y) === true && g.hqItems.length === 4 && g.entities.filter(e => e.category === 'item').length === 1 && g.getItem(rid).state === 'ground';
    const itemEnt = g.entities.find(e => e.category === 'item');
    o['ground item is remembered under fog like other static objects'] = g.isMemoryEntity(itemEnt) === true;
    // pickup through the right-click order
    const rifle = g.createUnit('rifleman', itemEnt.x + 180, itemEnt.y + 20); sync(); g.updateFogOfWar();
    g.selectedIds.clear(); g.selectedIds.add(rifle.id);
    g.issueRightClickOrder(itemEnt.x, itemEnt.y, false);
    o['right-clicking the item issues a pickup order to the unit'] = rifle.state === 'pickup' && rifle.targetId === itemEnt.id;
    g.updateSimulation(0.05);
    o['the item is not collected remotely'] = g.entities.includes(itemEnt) && rifle.itemIds.length === 0;
    for (let i = 0; i < 400 && rifle.state === 'pickup'; i++) g.updateSimulation(0.05);
    const rec = g.getItem(rid);
    o['unit walks to the item and collects it'] = rifle.itemIds.length === 1 && rifle.itemIds[0] === rid && rec.state === 'carried' && rec.holderId === rifle.id && !g.entities.includes(itemEnt);
    o['picked-up item is UNEQUIPPED by default'] = rec.equipped === false && g.hasRadioEquipped(rifle) === false && g.radioOperators().length === 0;
    o['records still consistent, nothing duplicated'] = consistent() && g.specialItems.length === 5;
    // compatibility & capacity
    const heli = g.createVehicle('blackhawk', hq.x + 300, hq.y - 300); heli.fuel = heli.fuelMax = 1e9;
    g.deployItemFromHq(g.hqItems[0], eng.x + 60, eng.y + 30);
    const it2 = g.entities.find(e => e.category === 'item');
    o['aircraft cannot pick up items (incompatible, with an explanation)'] = g.canCarryItem(heli, g.getItem(it2.itemId)).ok === false && g.orderPickup([heli], it2, false) === false && heli.state !== 'pickup';
    g.removeEntityQuiet(heli);   // (it hovered where later checks drop items)
    const mule = g.createUnit('rifleman', it2.x + 30, it2.y); sync();
    o['a soldier carries at most 2 item points'] = g.itemCapacity(mule) === 2;
    g.pickUpItem(mule, it2);
    g.deployItemFromHq(g.hqItems[0], eng.x + 80, eng.y - 20);
    const it3 = g.entities.find(e => e.category === 'item');
    g.pickUpItem(mule, it3);
    o['second item fits (2 of the 5 radios left in storage)'] = mule.itemIds.length === 2 && g.hqItems.length === 2;
    // give the third one back and try a third pickup: capacity blocks it
    g.dropItem(mule, mule.itemIds[1]);
    const dropped = g.entities.find(e => e.category === 'item');
    o['dropping puts the item on valid ground next to the unit and removes it from the inventory'] = !!dropped && mule.itemIds.length === 1 && Math.hypot(dropped.x - mule.x, dropped.y - mule.y) < 140 && g.isTileOpen(Math.floor(dropped.x / TILE_SIZE), Math.floor(dropped.y / TILE_SIZE));
    g.pickUpItem(mule, dropped); g.dropItem(mule, mule.itemIds[0]); g.dropItem(mule, mule.itemIds[0]);
    const twoOnGround = g.entities.filter(e => e.category === 'item');
    const humvee = g.entities.find(e => e.type === 'humvee');
    o['vehicle capacity is larger than a soldier\\'s'] = g.itemCapacity(humvee) >= 3;
    // vehicles & aircraft only get radios from a Combat Mechanic
    o['a vehicle cannot pick up a radio itself (explained)'] = g.canCarryItem(humvee, g.getItem(twoOnGround[0].itemId)).ok === false && g.canCarryItem(humvee, g.getItem(twoOnGround[0].itemId)).why.includes('MECHANIC') && g.orderPickup([humvee], twoOnGround[0], false) === false;
    const mech = g.createUnit('mechanic', twoOnGround[0].x + 20, twoOnGround[0].y); sync();
    g.pickUpItem(mech, twoOnGround[0]); g.pickUpItem(mech, twoOnGround[1]);
    o['a mechanic carries both radios'] = mech.itemIds.length === 2 && consistent();
    o['only a mechanic may install'] = g.canInstallItem(rifle, g.getItem(mech.itemIds[0]), humvee).ok === false && g.canInstallItem(mech, g.getItem(mech.itemIds[0]), humvee).ok === true;
    humvee.x = mech.x + 240; humvee.y = mech.y; sync();
    o['INSTALL ON VEHICLE gives the mechanic an install order'] = g.orderInstallItem(mech, mech.itemIds[0], humvee, false) === true && mech.state === 'install' && mech.targetId === humvee.id;
    g.updateSimulation(0.05);
    o['the radio is not installed remotely'] = humvee.itemIds.length === 0 && mech.itemIds.length === 2;
    for (let i = 0; i < 600 && mech.state === 'install'; i++) g.updateSimulation(0.05);
    const inst = humvee.itemIds.length ? g.getItem(humvee.itemIds[0]) : null;
    o['mechanic walks over and installs it: the vehicle holds the radio, installed and always on'] = !!inst && inst.installed === true && inst.equipped === true && inst.holderId === humvee.id && mech.itemIds.length === 1 && consistent();
    o['the installed radio makes the vehicle a radio operator'] = g.radioOperators().length === 1 && g.radioOperators()[0].ent === humvee;
    o['the crew cannot unequip installed gear (it is always on)'] = g.unequipItem(humvee, inst.id) === false && inst.equipped === true;
    g.installItem(mech, humvee, g.getItem(mech.itemIds[0]));
    o['a second radio can be installed (direct)'] = humvee.itemIds.length === 2 && mech.itemIds.length === 0 && consistent();
    // equip / unequip -> radio coverage equals the carrier's view range
    o['equipping activates the Radio and makes the unit a radio operator'] = g.equipItem(rifle, rid) === true && rec.equipped === true && g.radioOperators().length === 2 && g.radioOperators().some(op => op.ent === rifle);
    o['radio coverage radius equals the unit\\'s own view range'] = Math.abs(g.radioOperators().find(op => op.ent === rifle).r - g.entityVision(rifle)) < 1e-9 && g.isRadioCovered(rifle.x + rifle.vision - 5, rifle.y) && !g.isRadioCovered(rifle.x - 1500, rifle.y - 1500);
    o['two operators give overlapping coverage; each covers its own area'] = g.radioOperators().length === 2 && g.isRadioCovered(humvee.x + humvee.vision - 5, humvee.y);
    o['a vehicle sees further, so its radio covers more'] = g.radioOperators().find(op => op.ent === humvee).r > g.radioOperators().find(op => op.ent === rifle).r;
    g.unequipItem(rifle, rid);
    o['unequipping removes only that operator\\'s coverage'] = g.radioOperators().length === 1 && g.radioOperators()[0].ent === humvee && rifle.itemIds.length === 1;
    g.equipItem(rifle, rid);
    // dropping an equipped radio deactivates it
    const eqId = humvee.itemIds[0]; g.dropItem(humvee, eqId);
    o['dropping an installed item deactivates it (the crew can still unload it)'] = g.getItem(eqId).equipped === false && g.getItem(eqId).installed === false && g.getItem(eqId).state === 'ground' && humvee.itemIds.length === 1;
    g.pickUpItem(mech, g.entities.find(e => e.category === 'item')); g.installItem(mech, humvee, g.getItem(mech.itemIds[0]));
    o['re-installed by the mechanic'] = humvee.itemIds.length === 2 && g.radioOperators().length === 2 && g.radioOperators().some(op => op.ent === humvee) && g.radioOperators().some(op => op.ent === rifle);
    g.removeEntityQuiet(mech);
    // store in HQ: physical trip, not a teleport
    rifle.x = hq.x + 520; rifle.y = hq.y - 380; sync();
    o['STORE IN HQ gives a delivery order'] = g.orderStoreItem(rifle, rid, false) === true && rifle.state === 'storeitem' && rifle.storeItemId === rid;
    g.updateSimulation(0.05);
    o['the item stays with the unit until it reaches HQ'] = rec.state === 'carried' && rec.holderId === rifle.id && g.hqItems.length === 2;
    for (let i = 0; i < 1200 && rifle.state === 'storeitem'; i++) g.updateSimulation(0.05);
    o['item handed in at HQ exactly once, deactivated'] = rec.state === 'hq' && rec.equipped === false && g.hqItems.length === 3 && g.hqItems.includes(rid) && rifle.itemIds.length === 0 && !g.radioOperators().some(op => op.ent === rifle);
    o['records consistent after the round trip'] = consistent() && g.specialItems.length === 5;
    // two units sent for the same item: only one gets it
    g.deployItemFromHq(rid, eng.x + 40, eng.y);
    const race = g.entities.find(e => e.category === 'item');
    const a = g.createUnit('rifleman', race.x + 120, race.y), b = g.createUnit('rifleman', race.x - 120, race.y); sync();
    g.issueOrders([a, b], { kind: 'pickup', targetId: race.id }, false);
    for (let i = 0; i < 400 && (a.state === 'pickup' || b.state === 'pickup'); i++) g.updateSimulation(0.05);
    o['two units racing for one item: exactly one holds it, no duplicate'] = (a.itemIds.length + b.itemIds.length) === 1 && !g.entities.includes(race) && consistent();
    // Shift queue: a pickup appended after a move
    const holder = a.itemIds.length ? a : b; holder.x = hq.x + 300; holder.y = hq.y - 300; g.dropItem(holder, holder.itemIds[0]);
    const q = g.entities.find(e => e.category === 'item'); sync(); g.updateFogOfWar();
    g.selectedIds.clear(); g.selectedIds.add(holder.id);
    const wp = g.findItemDropSpot(holder.x + 150, holder.y) || { x: holder.x + 150, y: holder.y };   // a walkable waypoint
    g.issueRightClickOrder(wp.x, wp.y, false); g.issueRightClickOrder(q.x, q.y, true);
    o['pickup can be queued with Shift behind a move'] = holder.state === 'move' && holder.orders.length === 1 && holder.orders[0].kind === 'pickup';
    for (let i = 0; i < 800 && holder.itemIds.length === 0; i++) g.updateSimulation(0.05);
    o['queued pickup executes after the move'] = holder.itemIds.length === 1 && consistent();
    // destroyed carrier releases its item next to where it fell
    g.equipItem(holder, holder.itemIds[0]);
    const hx = holder.x, hy = holder.y, hid = holder.itemIds[0];
    g.killEntity(holder, 'zombie');
    const left = g.entities.find(e => e.category === 'item' && e.itemId === hid);
    o['destroyed radio operator drops a recoverable item nearby and stops providing coverage'] = !!left && Math.hypot(left.x - hx, left.y - hy) < 120 && g.getItem(hid).state === 'ground' && g.getItem(hid).equipped === false && !g.radioOperators().some(op => op.ent.id === holder.id);
    o['the dropped item is remembered under fog at once (visible even though its only observer died) and carries a recovery beacon'] = g.knownStructures.has(left.id) && g.getItem(hid).beaconUntil > g.elapsedTime;
    g.updateFogOfWar();
    o['fog refresh keeps the memory of the dropped item'] = g.knownStructures.has(left.id);
    // vehicle destroyed with items aboard
    const hvx = humvee.x, hvy = humvee.y; g.killEntity(humvee, 'zombie');
    o['destroyed vehicle releases both items it carried'] = g.entities.filter(e => e.category === 'item' && Math.hypot(e.x - hvx, e.y - hvy) < 140).length >= 2 && consistent() && g.specialItems.length === 5;
    // corpse / wreck cleanup never touches items
    g.corpses.forEach(c => c.t0 = -1000); g.wrecks.forEach(w => w.t0 = -1000); g.updateCorpses(1.1); step(0.5);
    o['corpse & wreck cleanup leaves the items on the ground'] = g.entities.filter(e => e.category === 'item').length === 3 && consistent();
    // HQ: DEPLOY ITEM command slot + compact storage panel (nothing cut off: the panel is at most 2 rows and fits the box)
    g.selectedIds.clear(); g.selectedIds.add(hq.id); g.updateSelectionUI();
    const kBtn = document.querySelector('.cmd-btn[data-hotkey="K"]');
    o['HQ command grid offers DEPLOY ITEM [K]'] = !!kBtn && kBtn.textContent.includes('DEPLOY ITEM') && !kBtn.classList.contains('disabled');
    kBtn.click();
    o['DEPLOY ITEM [K] enters the deploy targeting mode with a stored item selected'] = g.targetingMode === 'deployitem' && g.hqItems.includes(g._deployItemId) && g._selItemId === g._deployItemId;
    const inv = document.getElementById('item-inv'), box = document.getElementById('details-box');
    // V11.5: the selection card sits bottom left and may scroll; the storage box must be visible inside it and on screen
    const sp = document.getElementById('selection-panel').getBoundingClientRect(), ir = inv.getBoundingClientRect();
    o['HQ storage panel is visible, prominent and fully inside the selection panel'] = inv.style.display !== 'none' && getComputedStyle(inv).display !== 'none' && inv.classList.contains('hq') && ir.bottom <= sp.bottom && ir.top >= sp.top && ir.bottom <= window.innerHeight && inv.scrollHeight <= inv.clientHeight + 1 && !!inv.querySelector('.item-btn.deploy');
    g.targetingMode = null; g._deployItemId = null;
    // indicators & ground art render without errors
    g.pickUpItem(mule, g.entities.find(e => e.category === 'item')); g.equipItem(mule, mule.itemIds[0]);
    g.selectedIds.clear(); g.selectedIds.add(mule.id); g.updateSelectionUI(); g.panCameraToWorld(mule.x, mule.y); g.paused = false; g.render(); g.paused = true;
    const rr1 = g.selectedWeaponRanges();
    o['a single selected rifleman reports one weapon range ring equal to its effective range'] = rr1.length === 1 && Math.abs(rr1[0].r - g.effectiveRange(mule)) < 1e-9;
    g.selectedIds.clear(); g.selectedIds.add(hq.id);
    o['no weapon ring for an unarmed selection (HQ)'] = g.selectedWeaponRanges().length === 0;
    const abr = g.createVehicle('abrams', hq.x + 400, hq.y + 300); sync(); g.selectedIds.clear(); g.selectedIds.add(abr.id);
    o['Abrams shows cannon + coaxial MG rings'] = g.selectedWeaponRanges().length === 2 && g.selectedWeaponRanges()[1].secondary === true;
    g.selectedIds.add(mule.id);
    o['no rings for a multi-selection'] = g.selectedWeaponRanges().length === 0;
    g.removeEntityQuiet(abr); g.selectedIds.clear(); g.selectedIds.add(mule.id); g.updateSelectionUI();
    o['unit with an equipped radio renders (indicator + radio marker), panel lists the item with EQUIP state'] = document.getElementById('item-inv').style.display !== 'none' && document.getElementById('item-inv').textContent.includes('RADIO') && document.getElementById('item-inv').textContent.includes('EQUIPPED');
    return o;`);

await run('Coordinates & Tactical Map', {}, `
    const hq = g.getHqEntity();
    clearZone(hq.x, hq.y, 1600);
    o['HQ is the origin (0,0)'] = g.worldToGrid(hq.x, hq.y).gx === 0 && g.worldToGrid(hq.x, hq.y).gy === 0 && g.formatGrid(hq.x, hq.y) === '(+0, +0)';
    o['+X east, +Y north, in tiles'] = g.worldToGrid(hq.x + 5 * TILE_SIZE, hq.y - 3 * TILE_SIZE).gx === 5 && g.worldToGrid(hq.x + 5 * TILE_SIZE, hq.y - 3 * TILE_SIZE).gy === 3 && g.worldToGrid(hq.x - 64, hq.y + 32).gx === -2 && g.worldToGrid(hq.x - 64, hq.y + 32).gy === -1;
    const before = g.formatGrid(hq.x + 400, hq.y - 200);
    g.panCameraToWorld(hq.x + 1500, hq.y - 1500); g.setZoom(1.6);
    o['camera movement / zoom never changes coordinates'] = g.formatGrid(hq.x + 400, hq.y - 200) === before;
    const gw = g.gridToWorld(7, -4);
    o['grid -> world -> grid round trip'] = g.worldToGrid(gw.x, gw.y).gx === 7 && g.worldToGrid(gw.x, gw.y).gy === -4;
    // the map
    g.openTacticalMap();
    o['Tactical Map opens'] = g.tacOpen === true && document.getElementById('tacmap-modal').style.display === 'flex';
    g.renderTacticalMap(); g.renderTacticalMap();
    const cv = document.getElementById('tacmap-canvas');
    o['tactical canvas is drawn'] = cv.width > 100 && cv.height > 100;
    const z = dummy('walker', hq.x + 2000, hq.y - 1400);
    g.fog[Math.floor(z.y / TILE_SIZE)][Math.floor(z.x / TILE_SIZE)] = 1;   // explored but not currently visible
    o['hidden enemies are not visible (fog respected by the symbol pass)'] = g.isEntityVisible(z) === false;
    const sw = g.tacW2S(hq.x, hq.y); const back = g.tacS2W(sw.x, sw.y);
    o['tactical screen <-> world conversion is exact'] = Math.abs(back.x - hq.x) < 1e-6 && Math.abs(back.y - hq.y) < 1e-6;
    g.closeTacticalMap();
    o['Tactical Map closes and the game view is unchanged'] = g.tacOpen === false && document.getElementById('tacmap-modal').style.display === 'none' && Math.abs(g.cam.zoom - 1.6) < 0.01;
    // origin survives save / load and HQ loss
    g.openHome('saves'); g.saveToSlot('slot1', false); g.loadFromSlot('slot1');
    const hq2 = g.getHqEntity();
    o['origin persists through save/load'] = g.tacOrigin.x === hq2.x && g.tacOrigin.y === hq2.y && g.formatGrid(hq2.x + 96, hq2.y) === '(+3, +0)';
    g.closeHome();
    g.killEntity(hq2, 'zombie');
    o['coordinates stay valid after the HQ is destroyed'] = g.formatGrid(g.tacOrigin.x + 96, g.tacOrigin.y) === '(+3, +0)';
    return o;`);

await run('Fire missions, artillery rebalance, Hold Fire, friendly fire, missiles', {}, `
    const hq = g.getHqEntity();
    clearZone(hq.x, hq.y, 2000);
    g.infiniteResources = true; g.applyInfiniteResources();
    const arty = g.createBuilding('artillery', hq.x + 200, hq.y - 120, true);
    const sc = { n: 0 }; { const orig = g.fireArtilleryRound.bind(g); g.fireArtilleryRound = (...a) => { sc.n++; return orig(...a); }; }
    const artyShots = (frames) => { const n0 = sc.n; for (let i = 0; i < frames; i++) g.updateSimulation(0.05); return sc.n - n0; };
    o['the only artillery range limit is the automatic one (420); radio missions are unlimited'] = g.artilleryAutoRange(arty) === 420 && g.artilleryMaxRange(arty) === Infinity && g.weaponMaxRange(arty) === Infinity;
    o['accuracy falls off a little with distance (dispersion grows, capped at 46 px)'] = g.artilleryDispersion(100) < g.artilleryDispersion(400) && g.artilleryDispersion(400) < g.artilleryDispersion(900) && g.artilleryDispersion(900) < 32 && g.artilleryDispersion(5000) <= 46;
    // 1. automatic engagement only inside the local radius, visible targets only
    const farZ = dummy('brute', arty.x + 700, arty.y); sync();
    let shots = artyShots(100);
    o['artillery does NOT automatically engage an enemy at 700 px (beyond the 420 px auto range)'] = shots === 0 && farZ.hp === 1e6;
    const nearZ = dummy('brute', arty.x + 300, arty.y); sync();
    shots = artyShots(100);
    o['artillery automatically engages an enemy at 300 px'] = shots >= 1;
    // 2. Hold Fire ON stops automatic shots
    g.projectiles.length = 0; g.toggleHoldFire([arty]); arty.cooldown = 0;
    shots = artyShots(100);
    o['Hold Fire ON: no automatic engagement'] = arty.holdFire === true && shots === 0;
    g.toggleHoldFire([arty]);
    o['Hold Fire toggles back OFF'] = arty.holdFire === false;
    // 3. automatic shots never threaten friendly buildings (a wall right next to the target)
    const wallB = g.createBuilding('wall', nearZ.x + 40, nearZ.y, true); g.rebuildWallIndex(); sync(); arty.cooldown = 0; arty._autoTid = null; arty._autoScanAt = 0; arty._unsafe = {};
    shots = artyShots(100);
    o['automatic fire skips a target whose blast would hit a friendly building'] = shots === 0 && g.blastThreatensFriendlyBuilding(nearZ.x, nearZ.y, 76) === true;
    g.killEntity(wallB, 'zombie'); g.removeEntityQuiet(nearZ);
    // friendly troops are NOT protected: a rifleman next to the target does not stop the shot
    const bait = dummy('brute', arty.x, arty.y - 320); const rf = g.createUnit('rifleman', bait.x + 30, bait.y); rf.hp = rf.maxHp = 1e6; sync(); arty.cooldown = 0; arty._autoTid = null; arty._autoScanAt = 0;
    shots = artyShots(100);
    o['automatic fire does not hold back for friendly troops near the target'] = shots >= 1;
    g.removeEntityQuiet(bait); g.removeEntityQuiet(rf); g.projectiles.length = 0;
    // 4. main-map bombard orders are limited to the local range
    g.selectedIds.clear(); g.selectedIds.add(arty.id);
    g.targetingMode = 'artillery_once'; g.executeTargetingClick(arty.x + 800, arty.y, false);
    o['right-click / [F] bombardment beyond the local range is refused'] = arty.bombardTarget === null;
    g.targetingMode = 'artillery_once'; g.executeTargetingClick(arty.x + 350, arty.y, false);
    o['bombardment inside the local range still works'] = !!arty.bombardTarget && arty.bombardLoop === false;
    arty.bombardTarget = null;
    // 5. fire mission validation: radio coverage AND range AND readiness
    const tx = arty.x + 750, ty = arty.y;
    let chk = g.missionChecks(arty, 'arty_salvo', tx, ty);
    o['no radio coverage -> mission invalid with a clear reason'] = chk.ok === false && chk.why.some(w => w.includes('RADIO'));
    const op = g.createUnit('rifleman', tx - 100, ty + 40); op.hp = op.maxHp = 1e6; const rr = g.createSpecialItem('radio'); rr.state = 'carried'; rr.holderId = op.id; op.itemIds = [rr.id]; sync();
    o['an UNEQUIPPED radio gives no coverage'] = g.missionChecks(arty, 'arty_salvo', tx, ty).ok === false;
    g.equipItem(op, rr.id);
    chk = g.missionChecks(arty, 'arty_salvo', tx, ty);
    o['equipped radio in view range -> mission valid'] = chk.ok === true && chk.covered.ent === op && chk.inRange === true;
    o['covered at 1100 px (beyond the old 920 limit) -> still valid for artillery'] = (() => { const op2 = g.createUnit('rifleman', arty.x + 1100, arty.y); const r2 = g.createSpecialItem('radio'); r2.state = 'carried'; r2.holderId = op2.id; r2.equipped = true; op2.itemIds = [r2.id]; sync(); const c = g.missionChecks(arty, 'arty_salvo', arty.x + 1100, arty.y); g.removeEntityQuiet(op2); g.specialItems.pop(); return c.ok === true && !!c.covered && c.inRange === true; })();
    // 6. a confirmed salvo: one shell, dispersion inside the disc, impact recorded, mission completes
    const friendlyNear = g.createUnit('rifleman', tx + 20, ty + 10); friendlyNear.hp = friendlyNear.maxHp = 1e6; sync();
    chk = g.missionChecks(arty, 'arty_salvo', tx, ty);
    o['friendly units in the blast area are reported as a warning, not a rejection'] = chk.ok === true && chk.friendly.units >= 1;
    const p0 = g.projectiles.length;
    const m = g.createFireMission(arty.id, 'arty_salvo', tx, ty);
    o['fire mission accepted and recorded with HQ-relative coordinates'] = !!m && m.status === 'designated' && m.rounds === 1 && g.fireMissions.length === 1 && m.gx === Math.round((tx - hq.x) / TILE_SIZE * 1e6) / 1e6;
    arty.cooldown = 0;
    let fired = 0; for (let i = 0; i < 200 && !m.doneAt; i++) fired += artyShots(1);
    o['exactly one shell fired for a single salvo'] = fired === 1 && m.fired === 1;
    o['impact recorded at the real landing point, inside the dispersion disc around the coordinates'] = m.impacts.length === 1 && Math.hypot(m.impacts[0][0] - tx, m.impacts[0][1] - ty) <= g.artilleryDispersion(Math.hypot(tx - arty.x, ty - arty.y)) + 1;
    o['mission marked COMPLETE after the impact'] = m.status === 'complete' && !!m.doneAt;
    o['friendly fire: the rifleman next to the coordinates was hit by its own artillery'] = friendlyNear.hp < 1e6;
    // 7. friendly fire on structures & allies at the real impact point; other factions unchanged
    const wallF = g.createBuilding('wall', hq.x + 600, hq.y + 400, true); const hp0 = wallF.hp;
    const zed = dummy('walker', hq.x + 620, hq.y + 400); const surv = g.createUnit('rifleman', hq.x + 580, hq.y + 400); surv.hp = surv.maxHp = 1e6; sync();
    g.applyProjectileImpact({ x: hq.x + 600, y: hq.y + 400, splash: 76, damage: 125, weapon: 'artillery', faction: 'player' });
    o['artillery blast damages a friendly wall, a friendly soldier and the zombie alike'] = wallF.hp < hp0 && surv.hp < 1e6 && zed.hp < 1e6;
    const w2 = wallF.hp;
    g.applyProjectileImpact({ x: hq.x + 600, y: hq.y + 400, splash: 68, damage: 135, weapon: 'cannon', faction: 'player' });
    o['other splash weapons (tank cannon) still spare friendlies'] = wallF.hp === w2;
    // 8. missiles: coverage required, launched once, fuel paid once, friendly fire at detonation
    const silo = g.createBuilding('silo', hq.x - 200, hq.y - 200, true); silo.missileCooldown = 0; sync();
    g.fuel = 1000; g.infiniteResources = false;
    const uncovered = { x: hq.x + 1500, y: hq.y - 1500 };
    o['missile strike without radio coverage is rejected (no launch, no fuel spent)'] = g.requestMissileStrikeAt(uncovered.x, uncovered.y) === false && g.missiles.length === 0 && g.fuel === 1000;
    const covered = { x: op.x + 60, y: op.y }; const vic = g.createUnit('rifleman', covered.x + 40, covered.y); vic.hp = vic.maxHp = 1e6; sync();
    o['missile strike inside radio coverage launches and creates a mission'] = g.requestMissileStrikeAt(covered.x, covered.y) === true && g.missiles.length === 1 && g.fuel === 1000 - MISSILE_LAUNCH_FUEL && g.fireMissions.some(q => q.weaponType === 'silo' && q.status === 'firing');
    o['silo reloads after the launch'] = silo.missileCooldown > 0;
    step(3);
    const mm = g.fireMissions.find(q => q.weaponType === 'silo');
    o['missile detonates once, mission complete, friendly in the blast was hit'] = g.missiles.length === 0 && mm.status === 'complete' && mm.impacts.length === 1 && vic.hp < 1e6;
    // 9. the Tactical Map workflow end to end
    g.openTacticalMap(); g.renderTacticalMap();
    o['tactical map zooms in to at least 48 px per tile'] = TAC_RULES.maxZoom >= 48 && (g.tac.zoom = TAC_RULES.maxZoom, g.renderTacticalMap(), g.tac.zoom === TAC_RULES.maxZoom);
    // several batteries: plain click selects one, Shift-click adds, ALL selects the group; every valid one fires
    const arty2 = g.createBuilding('artillery', hq.x + 260, hq.y - 20, true), artyFar = g.createBuilding('artillery', hq.x - 300, hq.y + 300, true); artyFar.hp = 0; sync();   // artyFar: knocked out (not ready)
    g.tacSelectWeapon(arty.id); g.tacSelectWeapon(arty2.id, true);
    o['Shift-click adds a second battery to the selection'] = g.tacSelected().length === 2 && g.tacSelected().some(w => w.id === arty2.id);
    g.tacSelectGroup('artillery');
    o['ALL selects every battery of the group'] = g.tacSelected().length === 3;
    g.tacSetMode('arty_salvo'); g.tacDesignate(tx, ty);
    const pm = g._tacPending;
    o['multi-selection: one check per battery, the knocked-out one rejected, the others valid (no range limit)'] = !!pm && pm.items.length === 3 && pm.ok === true && pm.items.filter(i => i.chk.ok).length === 2 && pm.items.find(i => i.weaponId === artyFar.id).chk.ready === false && pm.items.find(i => i.weaponId === artyFar.id).chk.inRange === true;
    const nBefore = g.fireMissions.length;
    g.tacConfirm();
    o['CONFIRM creates one mission per battery that can fire (2), none for the one that cannot'] = g.fireMissions.length === nBefore + 2 && g._tacPending === null && g.activeMissionFor(arty) && g.activeMissionFor(arty2) && !g.activeMissionFor(artyFar);
    g.fireMissions.forEach(q => g.cancelFireMission(q.id)); g.removeEntityQuiet(arty2); g.removeEntityQuiet(artyFar); sync();
    g.refreshTacPanel(true);
    o['assets are listed in fold-out groups with a group header'] = !!document.querySelector('#tac-assets .tac-group') && document.querySelectorAll('#tac-assets .tac-asset').length >= 1;
    g.tacToggleSection('grp_artillery'); g.refreshTacPanel(true);
    o['folding the howitzer group hides its entries'] = ![...document.querySelectorAll('#tac-assets .tac-asset')].some(b => b.textContent.includes('HOWITZER')) && document.querySelector('#tac-assets .tac-group').classList.contains('folded');
    g.tacToggleSection('grp_artillery'); g.refreshTacPanel(true);
    g.tacToggleSection('legend');
    o['side-panel sections fold too (legend)'] = document.querySelector('.tac-sec-title[data-key="legend"]').parentElement.classList.contains('collapsed');
    g.tacToggleSection('legend');
    g.tacSelectWeapon(arty.id); g.tacSetMode('arty_barrage');
    g.tacDesignate(tx, ty);
    o['designating on the map shows the checks'] = !!g._tacPending && g._tacPending.chk.ok === true && g._tacPending.chk.kind.key === 'arty_barrage';
    g.refreshTacPanel(true);
    o['panel offers CONFIRM for a valid mission'] = !!document.querySelector('.tac-confirm') && !document.querySelector('.tac-confirm').classList.contains('disabled');
    const before = g.fireMissions.length;
    g.tacConfirm();
    const fm = g.fireMissions[g.fireMissions.length - 1];
    o['CONFIRM creates the mission and clears the designation'] = g.fireMissions.length === before + 1 && g._tacPending === null && fm.rounds === 6 && g.activeMissionFor(arty) === fm;
    g.closeTacticalMap();
    // Hold Fire ON must not stop a manual mission; the 6 rounds arrive one per reload
    arty.holdFire = true; arty.cooldown = 0;
    let rounds = 0, lastT = -1, gaps = []; for (let i = 0; i < 1200 && !fm.doneAt; i++) { if (artyShots(1)) { rounds++; if (lastT >= 0) gaps.push(g.elapsedTime - lastT); lastT = g.elapsedTime; } }
    o['FIRE FOR EFFECT fires exactly 6 shells even with Hold Fire ON'] = rounds === 6 && fm.fired === 6;
    o['shells respect the reload time (one per 3.1 s)'] = gaps.length === 5 && gaps.every(t => t > 3.0 && t < 3.3);
    o['barrage mission completes with 6 recorded impacts'] = fm.status === 'complete' && fm.impacts.length === 6;
    o['finished mission markers are removed after they expire'] = (step(FIRE_SUPPORT.markerLinger + 1), !g.fireMissions.includes(fm));
    return o;`);

await run('Save compatibility: items, missions, hold fire, origin; older saves', {}, `
    const hq = g.getHqEntity();
    clearZone(hq.x, hq.y, 1600); noFlares();
    const eng = g.entities.find(e => e.type === 'engineer');
    // set up: one carried & equipped radio, one on the ground, one in HQ, an artillery on hold fire with a mission half done
    g.deployItemFromHq(g.hqItems[0], eng.x + 40, eng.y); const ge = g.entities.find(e => e.category === 'item');
    const rifle = g.createUnit('rifleman', ge.x + 20, ge.y); sync(); g.pickUpItem(rifle, ge); g.equipItem(rifle, rifle.itemIds[0]);
    g.deployItemFromHq(g.hqItems[0], eng.x + 70, eng.y + 30);
    const arty = g.createBuilding('artillery', hq.x + 200, hq.y - 120, true); arty.holdFire = true;
    const tx = rifle.x + 100, ty = rifle.y; sync();
    const m = g.createFireMission(arty.id, 'arty_barrage', tx, ty); arty.cooldown = 0; step(0.3);
    o['mission under way before saving'] = m.fired === 1 && !m.doneAt;
    g.openHome('saves'); o['save works'] = g.saveToSlot('slot1', false);
    o['load works'] = g.loadFromSlot('slot1');
    const recs = g.specialItems, rf2 = g.entities.find(e => e.id === rifle.id), m2 = g.fireMissions.find(q => q.id === m.id), a2 = g.entities.find(e => e.id === arty.id);
    o['5 unique records restored: 1 carried, 1 on the ground, 3 in storage'] = recs.length === 5 && recs.filter(r => r.state === 'carried').length === 1 && recs.filter(r => r.state === 'ground').length === 1 && recs.filter(r => r.state === 'hq').length === 3 && g.hqItems.length === 3;
    o['equipped state, holder and ground entity restored (no duplication)'] = rf2.itemIds.length === 1 && g.getItem(rf2.itemIds[0]).equipped === true && g.radioOperators().length === 1 && g.entities.filter(e => e.category === 'item').length === 1 && consistent();
    o['Hold Fire and the mission survive the load without executing twice'] = a2.holdFire === true && !!m2 && m2.fired === 1 && g.fireMissions.length === 1;
    o['origin restored'] = g.tacOrigin.x === hq.x && g.tacOrigin.y === hq.y;
    g.closeHome();
    let rounds = 0; { const orig = g.fireArtilleryRound.bind(g); g.fireArtilleryRound = (...a) => { rounds++; return orig(...a); }; }
    for (let i = 0; i < 1000 && !m2.doneAt; i++) g.updateSimulation(0.05);
    o['loaded mission fires only its remaining 5 rounds'] = rounds === 5 && m2.fired === 6;
    // an older (pre-V11) save: strip every V11 field -> defaults, 3 Radios appear in HQ storage, nothing breaks
    g.openHome('saves'); g.saveToSlot('slot2', false);
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot2'))); const data = JSON.parse(raw.data);
    delete data.state.specialItems; delete data.state.hqItems; delete data.state.fireMissions; delete data.state.tacOrigin; delete data.state.nextItemId; delete data.state.nextMissionId;
    data.entities = data.entities.filter(grp => !grp.k.startsWith('item|'));
    for (const grp of data.entities) { delete grp.tpl.itemIds; delete grp.tpl.holdFire; grp.items.forEach(it => { delete it.itemIds; delete it.holdFire; }); }
    data.order = data.order.filter(id => data.entities.some(grp => grp.items.some(it => it.id === id)) || true);
    raw.v = 2; raw.data = JSON.stringify(data); raw.len = raw.data.length; localStorage.setItem(g.saveKey('slot2'), JSON.stringify(raw));
    o['a version-2 (V10) save still loads'] = g.loadFromSlot('slot2') === true && g.running;
    o['old save: 5 Radios in HQ storage, units have empty inventories, artillery Hold Fire OFF, origin = HQ'] = g.specialItems.length === 5 && g.hqItems.length === 5 && g.entities.filter(e => e.category === 'unit').every(u => Array.isArray(u.itemIds) && u.itemIds.length === 0) && g.entities.find(e => e.type === 'artillery').holdFire === false && g.tacOrigin.x === g.getHqEntity().x && consistent();
    o['old save: no fire missions, no item entities'] = g.fireMissions.length === 0 && !g.entities.some(e => e.category === 'item');
    return o;`);

await run('Infinite Map Mode: items, coordinates, tactical map, fire mission', { worldMode: 'infinite' }, `
    const hq = g.getHqEntity();
    g.infiniteResources = true; g.applyInfiniteResources();
    o['infinite HQ holds the starting Radios and is the origin'] = g.hqItems.length === 5 && g.worldToGrid(hq.x, hq.y).gx === 0 && g.worldToGrid(hq.x, hq.y).gy === 0;
    const eng = g.entities.find(e => e.type === 'engineer');
    o['deploy works in infinite mode'] = g.deployItemFromHq(g.hqItems[0], eng.x + 40, eng.y) === true;
    const it = g.entities.find(e => e.category === 'item' && e.type === 'radio');
    const rifle = g.createUnit('rifleman', it.x + 120, it.y); sync();
    g.issueOrders([rifle], { kind: 'pickup', targetId: it.id }, false);
    for (let i = 0; i < 400 && rifle.state === 'pickup'; i++) g.updateSimulation(0.05);
    o['pickup & equip work in infinite mode'] = rifle.itemIds.length === 1 && g.equipItem(rifle, rifle.itemIds[0]) && g.radioOperators().length === 1 && consistent();
    // coordinates stay stable while chunks stream in
    const far = g.createVehicle('blackhawk', hq.x + 100, hq.y); far.fuel = far.fuelMax = 1e9; far.state = 'move'; far.targetPos = { x: hq.x + 6000, y: hq.y };
    const c0 = g.formatGrid(hq.x + 2000, hq.y - 2000); step(30);
    o['coordinates are unchanged after new chunks generated'] = g.formatGrid(hq.x + 2000, hq.y - 2000) === c0 && g.chunks.size > 9;
    g.openTacticalMap(); g.renderTacticalMap(); g.tacCenterOn(far.x, far.y); g.renderTacticalMap();
    o['tactical map renders the streamed world (cached terrain layer window)'] = g.tacOpen && g._tacLayer && g._tacLayer.cols === TAC_RULES.cacheTiles;
    g.closeTacticalMap();
    const arty = g.createBuilding('artillery', hq.x + 200, hq.y - 120, true); sync();
    const chk = g.missionChecks(arty, 'arty_salvo', rifle.x + 50, rifle.y);
    o['fire mission validation works in infinite mode'] = chk.ok === true;
    g.openHome('saves'); o['save works'] = g.saveToSlot('slot2', false);
    o['load works, items intact'] = g.loadFromSlot('slot2') && g.infinite && g.specialItems.filter(r => r.type === 'radio').length === 5 && consistent();
    return o;`);

await run('A-10 airstrike flares, ALL CHEATS button, drag placement of every structure', {}, `
    const hq = g.getHqEntity();
    const flares = g.specialItems.filter(r => r.type === 'airstrike');
    const hive = g.entities.filter(e => e.category === 'hive').sort((p, q) => Math.hypot(p.x - hq.x, p.y - hq.y) - Math.hypot(q.x - hq.x, q.y - hq.y))[0];
    o['three single-use A-10 flares lie next to the hive nearest the HQ'] = flares.length === 3 && flares.every(r => r.state === 'ground' && Math.hypot(r.x - hive.x, r.y - hive.y) < 220) && consistent();
    clearZone(hq.x, hq.y, 2500);
    o['the flares survive the hive and its guards being cleared'] = g.entities.filter(e => e.category === 'item' && e.type === 'airstrike').length === 3;
    const fe = g.entities.find(e => e.category === 'item' && e.type === 'airstrike');
    const sol = g.createUnit('rifleman', fe.x + 20, fe.y); sync();
    const hv = g.entities.find(e => e.type === 'humvee');
    o['vehicles cannot carry flares'] = g.canCarryItem(hv, g.getItem(fe.itemId)).ok === false;
    g.pickUpItem(sol, fe);
    o['a soldier picks the flare up: not equippable, ready to use'] = sol.itemIds.length === 1 && g.canEquipItem(sol, g.getItem(sol.itemIds[0])) === false && g.itemDef(g.getItem(sol.itemIds[0])).usable === true && g.airstrikeCooldown(g.getItem(sol.itemIds[0])) === 0;
    g.selectedIds.clear(); g.selectedIds.add(sol.id); g.updateSelectionUI();
    o['A-10 STRIKE [N] command is offered'] = !!document.querySelector('.cmd-btn[data-hotkey="N"]') && document.querySelector('.cmd-btn[data-hotkey="N"]').textContent.includes('A-10');
    o['USE enters strike targeting'] = g.startAirstrikeTargeting(sol, g.getItem(sol.itemIds[0])) === true && g.targetingMode === 'airstrike';
    // a line of infected along the run through the strike point, one outside the strip, a friendly inside it
    const tx = sol.x + 600, ty = sol.y, ang = Math.atan2(ty - sol.y, tx - sol.x);
    const zs = []; for (let i = -4; i <= 4; i++) zs.push(dummy('walker', tx + Math.cos(ang) * i * 40, ty + Math.sin(ang) * i * 40));
    const outside = dummy('walker', tx, ty + 200); const fr = g.createUnit('rifleman', tx - 20, ty - 12); fr.hp = fr.maxHp = 1e6; fr.unarmed = true; sync();   // between the zombies, inside the strip, not shooting
    const n0 = g.specialItems.length;
    o['clicking the strike point launches the run; the flare stays with the soldier and starts its cooldown (V11.4: reusable)'] = g.executeAirstrikeAt(tx, ty) === true && g.airstrikes.length === 1 && sol.itemIds.length === 1 && g.specialItems.length === n0 && g.airstrikeCooldown(g.getItem(sol.itemIds[0])) === AIRSTRIKE.cooldown && g.targetingMode === 'airstrike' && consistent();
    g.targetingMode = null;
    o['jet fly-by and GAU-8 sounds exist'] = typeof sfx.playJetFlyby === 'function' && typeof sfx.playGau8 === 'function';
    g.updateSimulation(0.05);
    o['no rounds land before the jet arrives'] = g.airstrikes[0].hits === 0 && zs.every(z => z.hp === 1e6);
    step(2.3); g.render();
    o['the gun run shreds everything inside the strip; the infected outside it is untouched'] = g.airstrikes.length === 1 && g.airstrikes[0].hits > 30 && zs.every(z => z.hp < 1e6) && outside.hp === 1e6;
    o['friendly fire: the rifleman inside the strip was hit'] = fr.hp < 1e6;
    step(3);
    o['the run ends and cleans itself up'] = g.airstrikes.length === 0;
    // ALL CHEATS
    g.toggleCheatMenu(true);
    document.getElementById('btn-cheats-all').click();
    o['ALL CHEATS switches every cheat on'] = CHEAT_DEFS.every(d => g.cheatOn(d.key)) && document.getElementById('btn-cheats-all').textContent === 'ALL OFF';
    document.getElementById('btn-cheats-all').click();
    o['... and off again'] = CHEAT_DEFS.every(d => !g.cheatOn(d.key)) && document.getElementById('btn-cheats-all').textContent === 'ALL ON';
    g.toggleCheatMenu(false);
    // drag placement of ordinary structures
    g.infiniteResources = true; g.applyInfiniteResources();
    const eng = g.entities.find(e => e.type === 'engineer'); eng.state = 'idle'; eng.orders = []; g.selectedIds.clear(); g.selectedIds.add(eng.id);
    let bs = null; for (let r0 = -14; r0 <= 14 && !bs; r0++) for (let c0 = 6; c0 <= 20 && !bs; c0++) { const x = (Math.floor(hq.x / TILE_SIZE) + c0) * TILE_SIZE, y = (Math.floor(hq.y / TILE_SIZE) + r0) * TILE_SIZE; let ok = true; for (let k = 0; k < 3; k++) if (!g.canPlaceBuildingAt('turret', x + k * TILE_SIZE, y)) ok = false; if (ok) bs = { x, y }; }
    g.buildPlacementType = 'turret'; g.dragBuildStart = { x: bs.x, y: bs.y, clickX: bs.x, clickY: bs.y };
    g.updateDragBuildLine(bs.x + 2 * TILE_SIZE, bs.y);
    o['dragging a 1-tile structure previews a row of 3'] = g.dragBuildTiles.length === 3;
    const t0 = g.entities.filter(e => e.type === 'turret').length;
    g.commitDragBuildLine(false);
    o['the drag places three turret blueprints queued for the engineer and leaves placement mode'] = g.entities.filter(e => e.type === 'turret').length === t0 + 3 && eng.state === 'build' && eng.orders.length === 2 && g.buildPlacementType === null;
    g.buildPlacementType = 'barracks'; g.dragBuildStart = { x: bs.x, y: bs.y + 200, clickX: bs.x, clickY: bs.y + 200 }; g.updateDragBuildLine(bs.x + 4 * TILE_SIZE, bs.y + 200);
    o['a 2-tile structure spaces its row by 2 tiles'] = g.dragBuildTiles.length === 3 && Math.abs(g.dragBuildTiles[1].x - g.dragBuildTiles[0].x - 2 * TILE_SIZE) < 1;
    g.dragBuildStart = { x: bs.x, y: bs.y + 200, clickX: bs.x + 3, clickY: bs.y + 202 }; g.updateDragBuildLine(bs.x + 3, bs.y + 202);
    const b0 = g.entities.filter(e => e.type === 'barracks').length; g.commitDragBuildLine(false);
    o['a drag of one = the classic single placement'] = g.dragBuildTiles.length === 1 && g.entities.filter(e => e.type === 'barracks').length === b0 + 1;
    g.buildPlacementType = null; g.dragBuildTiles = [];
    return o;`);

await run('Island map, fire patterns, items & radios inside transports', {}, `
    const hq = g.getHqEntity();
    // ---- the Manhattan-shaped island
    const L = g.layout;
    // V11.1: New York now uses the designed nyc island (tests/nyc-map.mjs covers it in depth); the V11 island
    // layout stays for the other city maps and for V11 saves
    // V14 world update: New York is 1.5x larger (nyc3, 240 x 264); nyc / nyc2 stay registered for their saves
    o['new games use the designed 240 x 264 New York island (V14: nyc3)'] = g.layoutId === 'nyc3' && MAP_COLS === 240 && MAP_ROWS === 264 && L.id === 'nyc3';
    const tileAt = (x, y) => (g.terrain[Math.floor(y / TILE_SIZE)] || [])[Math.floor(x / TILE_SIZE)];
    const land = (e) => tileAt(e.x, e.y) !== undefined && tileAt(e.x, e.y) !== 'water' && tileAt(e.x, e.y) !== 'mainland';
    const water = g.terrain.reduce((a, row) => a + row.filter(t => t === 'water').length, 0), total = MAP_COLS * MAP_ROWS;
    const island = g.terrain.reduce((a, row, r) => a + row.filter((t, c) => L.land(c, r)).length, 0);
    o['the island is surrounded by water (20-60% of the map) and bigger than the old city (>12k land tiles)'] = water / total > 0.2 && water / total < 0.6 && island > 12000;
    o['the outline is not a rectangle: the tip and the top are narrower than the middle'] = (() => { const w = (r) => g.terrain[r].filter((t, c) => L.land(c, r)).length; return w(248) < w(120) * 0.6 && w(12) < w(120) * 0.6 && w(90) > w(30); })();
    o['HQ, hives, depots, crates and shelters all stand on land'] = land(hq) && g.entities.filter(e => e.category === 'hive' || e.category === 'depot' || e.category === 'crate' || e.category === 'shelter').every(land);
    o['every hive lies inside a district; 7 hives, 6 districts'] = g.entities.filter(e => e.category === 'hive').length === 7 && g.districts.length === 6 && g.entities.filter(e => e.category === 'hive').every(e => !!g.getDistrictAtWorld(e.x, e.y));
    o['procedural city blocks fill the island'] = g.cityStructures.length > 60 && g.cityStructures.every(b => b.label);
    o['the LZ compound around the HQ is open ground'] = [[300, -300], [420, -60], [200, -400], [400, -200]].every(([dx, dy]) => g.isTileOpen(Math.floor((hq.x + dx) / TILE_SIZE), Math.floor((hq.y + dy) / TILE_SIZE)));
    const M = g.minimapFrame();
    o['the radar letterboxes the non-square map'] = M.cols === M.rows && M.cols === 264;
    g.renderMinimap(); g.renderMinimap();
    o['minimap base layer is cached'] = !!g._miniCache && g._miniCache.cv.width === 156;
    // ---- a save without a layout (pre-V11) loads onto the classic square city
    g.openHome('saves'); g.saveToSlot('slot1', false);
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot1'))); const data = JSON.parse(raw.data);
    delete data.state.layoutId; delete data.state.layout;
    raw.data = JSON.stringify(data); raw.len = raw.data.length; localStorage.setItem(g.saveKey('slot1'), JSON.stringify(raw));
    o['a save without a layout loads as the classic 96 x 96 city'] = g.loadFromSlot('slot1') === true && g.layoutId === 'classic' && MAP_COLS === 96 && MAP_ROWS === 96;
    g.closeHome();
    g.openHome('saves'); g.saveToSlot('slot2', false);
    o['the classic layout is remembered by its own saves'] = (JSON.parse(JSON.parse(localStorage.getItem(g.saveKey('slot2'))).data).state.layoutId === 'classic');
    g.closeHome();
    // back to a fresh island game for the rest
    g.startNewGame(); g.paused = true; explore();
    const hq2 = g.getHqEntity();
    o['a new game is back on the island'] = g.layoutId === 'nyc3' && MAP_COLS === 240;
    clearZone(hq2.x, hq2.y, 2000); noFlares();
    g.infiniteResources = true; g.applyInfiniteResources();
    // ---- fire patterns: CONVERGE vs AREA
    const a1 = g.createBuilding('artillery', hq2.x + 200, hq2.y - 120, true), a2 = g.createBuilding('artillery', hq2.x + 260, hq2.y - 20, true);
    const op = g.createUnit('rifleman', hq2.x + 900, hq2.y - 120); op.hp = op.maxHp = 1e6; const rr = g.createSpecialItem('radio'); rr.state = 'carried'; rr.holderId = op.id; rr.equipped = true; op.itemIds = [rr.id]; sync();
    const tx = op.x + 60, ty = op.y;
    g.openTacticalMap(); g.renderTacticalMap();
    g.tacSelectGroup('artillery'); g.tacSetMode('arty_salvo');
    g.tacSetPattern('converge'); g.tacDesignate(tx, ty);
    o['CONVERGE: both batteries aim at the same coordinates'] = g._tacPending.items.length === 2 && g._tacPending.items.every(i => Math.abs(i.ax - tx) < 1e-6 && Math.abs(i.ay - ty) < 1e-6);
    const SP = FIRE_SUPPORT.areaSpread, D = SP * FIRE_SUPPORT.patternSpacing;
    g.tacSetPattern('saturate'); g.tacDesignate(tx, ty);
    const pa = g._tacPending;
    o['SATURATE: first battery on the centre, second one spacing away (zones overlap, no gap)'] = pa.pattern === 'saturate' && pa.items.length === 2 && Math.hypot(pa.items[0].ax - tx, pa.items[0].ay - ty) < 1e-6 && Math.abs(Math.hypot(pa.items[1].ax - tx, pa.items[1].ay - ty) - D) < 1e-6 && D < 2 * SP;
    const n0 = g.fireMissions.length; g.tacConfirm();
    const made = g.fireMissions.slice(n0);
    o['SATURATE confirm: two missions at distinct points, each with a scatter zone'] = made.length === 2 && Math.hypot(made[0].x - made[1].x, made[0].y - made[1].y) > SP && made.every(m => m.spread === SP && m.pattern === 'saturate');
    o['shells scatter inside the zone radius'] = (() => { for (let i = 0; i < 40; i++) { const p = g.missionAimPoint(made[0]); if (Math.hypot(p.x - made[0].x, p.y - made[0].y) > SP + 1e-6) return false; } return true; })();
    made.forEach(m => g.cancelFireMission(m.id));
    // a seven-gun hex sheaf leaves no blind spot: every point inside the sheaf lies within a zone
    const seven = []; for (let i = 0; i < 5; i++) seven.push(g.createBuilding('artillery', hq2.x + 150 + i * 70, hq2.y + 250, true)); sync();
    g.tacSelectGroup('artillery');
    o['seven batteries selected for the sheaf test'] = g.tacSelected().length === 7;
    const pts7 = g.tacAimPoints(tx, ty, 7, { x: hq2.x, y: hq2.y });
    o['SATURATE with 7 guns = centre + a full hex ring'] = pts7.length === 7 && pts7.slice(1).every(p => Math.abs(Math.hypot(p.x - tx, p.y - ty) - D) < 1e-6);
    o['no blind spot: every point of the sheaf (inside the ring) is covered by some zone'] = (() => { for (let a = 0; a < Math.PI * 2; a += 0.05) for (let r = 0; r <= D; r += 4) { const px = tx + Math.cos(a) * r, py = ty + Math.sin(a) * r; if (!pts7.some(p => Math.hypot(p.x - px, p.y - py) <= SP)) return false; } return true; })();
    g.tacSetPattern('ring'); const ring = g.tacAimPoints(tx, ty, 6, null);
    o['RING: six points on a ring of one zone radius, so the zones meet in the middle'] = ring.every(p => Math.abs(Math.hypot(p.x - tx, p.y - ty) - SP) < 1e-6) && ring.every(p => Math.hypot(p.x - tx, p.y - ty) <= SP + 1e-6);
    g.tacSetPattern('line'); const line = g.tacAimPoints(tx, ty, 3, { x: tx - 1000, y: ty });
    o['LINE: evenly spaced across the line of fire, centred on the point'] = line.length === 3 && Math.abs(line[1].x - tx) < 1e-6 && Math.abs(line[0].x - tx) < 1e-6 && Math.abs(line[2].y - line[0].y - 2 * D) < 1e-6 || (line.length === 3 && Math.abs(line[1].x - tx) < 1e-6 && Math.abs(line[0].y - line[2].y) > 2 * D - 1e-6);
    g.tacSetPattern('column'); const col = g.tacAimPoints(tx, ty, 3, { x: tx - 1000, y: ty });
    o['COLUMN: evenly spaced along the line of fire'] = col.length === 3 && col.every(p => Math.abs(p.y - ty) < 1e-6) && Math.abs(col[2].x - col[0].x - 2 * D) < 1e-6;
    // only the CENTRE of the sheaf needs radio coverage: shrink the observer so the outer aim points fall outside it
    seven.forEach(b => g.removeEntityQuiet(b)); sync(); g.tacClearSelection(); g.tacSelectWeapon(a1.id); g.tacSelectWeapon(a2.id, true);
    op.vision = 70; g.updateFogOfWar(); g.buildSpatialGrid();
    g.tacSetPattern('line'); g.tacDesignate(tx, ty);
    const pl = g._tacPending;
    o['LINE sheaf: aim points lie outside radio coverage, yet both are valid because the centre is covered'] = pl.items.length === 2 && pl.items.every(i => !g.isRadioCovered(i.ax, i.ay) && i.chk.ok === true) && g.isRadioCovered(tx, ty);
    const nl = g.fireMissions.length; g.tacConfirm();
    o['LINE confirm: two missions created at the uncovered aim points'] = g.fireMissions.length === nl + 2 && g.fireMissions.slice(nl).every(m => !g.isRadioCovered(m.x, m.y) && m.pattern === 'line');
    g.fireMissions.slice(nl).forEach(m => g.cancelFireMission(m.id));
    g.tacDesignate(tx + 2000, ty);
    o['a sheaf whose centre is NOT covered is rejected'] = g._tacPending.ok === false;
    op.vision = UNIT_DEFS.rifleman.vision; g.updateFogOfWar(); g.buildSpatialGrid();
    g.tacSetPattern('converge'); g.tacDesignate(tx, ty); const n1 = g.fireMissions.length; g.tacConfirm();
    const made2 = g.fireMissions.slice(n1);
    o['CONVERGE confirm: two missions on the same point, no spread'] = made2.length === 2 && made2.every(m => Math.abs(m.x - tx) < 1e-6 && m.spread === 0);
    made2.forEach(m => g.cancelFireMission(m.id));
    g.closeTacticalMap();
    // ---- items & radios from inside a transport
    const hv = g.createVehicle('humvee', hq2.x + 300, hq2.y + 200); hv.x = hq2.x + 300; hv.y = hq2.y + 200;
    const rider = g.createUnit('rifleman', hv.x + 40, hv.y); const r2 = g.createSpecialItem('radio'); r2.state = 'carried'; r2.holderId = rider.id; r2.equipped = true; rider.itemIds = [r2.id];
    const flareUnit = g.createUnit('rifleman', hv.x - 40, hv.y); const fl = g.createSpecialItem('airstrike'); fl.state = 'carried'; fl.holderId = flareUnit.id; flareUnit.itemIds = [fl.id];
    sync();
    g.issueOrders([rider, flareUnit], { kind: 'board', targetId: hv.id }, false);
    for (let i = 0; i < 200 && (g.entities.includes(rider) || g.entities.includes(flareUnit)); i++) g.updateSimulation(0.05);
    o['both troops boarded the Humvee'] = !g.entities.includes(rider) && hv.passengers.includes(rider) && hv.passengers.includes(flareUnit);
    const ops = g.radioOperators();
    const embarkedOp = ops.find(o2 => o2.ent === rider);
    o['the radio operator keeps operating from inside the transport (coverage centred on the vehicle)'] = !!embarkedOp && embarkedOp.embarked === true && Math.abs(embarkedOp.x - hv.x) < 1e-6 && Math.abs(embarkedOp.r - g.entityVision(rider)) < 1e-9 && g.isRadioCovered(hv.x + 50, hv.y);
    o['the vehicle is marked as carrying a radio operator'] = g.hasRadioEquipped(hv) === true;
    hv.x += 400; sync(); g.buildSpatialGrid();
    o['coverage moves with the vehicle'] = g.isRadioCovered(hv.x + 50, hv.y) && !g.isRadioCovered(hv.x - 500, hv.y);
    g.selectedIds.clear(); g.selectedIds.add(hv.id); g.updateSelectionUI();
    const inv = document.getElementById('item-inv');
    o['the transport panel lists the passengers\\' items'] = inv.style.display !== 'none' && inv.textContent.includes('RADIO') && inv.textContent.includes('FLARE');
    o['A-10 STRIKE command is offered for a flare carried by a passenger'] = !!document.querySelector('.cmd-btn[data-hotkey="N"]');
    o['USE from inside: the strike is called from the vehicle position'] = g.startAirstrikeTargeting(flareUnit, fl) === true && g.executeAirstrikeAt(hv.x + 500, hv.y) === true && g.airstrikes.length === 1 && flareUnit.itemIds.length === 1 && g.specialItems.includes(fl) && g.airstrikeCooldown(fl) > 0;
    g.targetingMode = null; g.airstrikes.length = 0;
    g.unequipItem(rider, r2.id);
    o['a passenger can unequip from inside too'] = !g.radioOperators().some(o2 => o2.ent === rider);
    g.equipItem(rider, r2.id);
    g.unloadVehiclePassengers(hv); sync();
    const back = g.radioOperators().find(o2 => o2.ent === rider);
    o['after unloading the operator stands on its own feet again'] = !!back && back.embarked === false && Math.abs(back.x - rider.x) < 1e-6 && consistent();
    return o;`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V11 checks passed');
process.exit(failed ? 1 : 0);
