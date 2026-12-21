// Fabrication update verification: the Hazmat Squad (battalion of reskinned engineers / shotgunners / riflemen / heavy
// gunners / snipers in orange hazmat suits, immune to radiation), the Center of Fabrication (crafts special items with
// Scrap and Oil through the production queue, deploys them like HQ storage), Rad Protection Equipment (research-locked
// recipe, installed by a mechanic on armored vehicles / aircraft only = radiation immunity) and Airbase INSTALL ITEM
// (an installable item from HQ storage onto an aircraft at the Airbase).
//   run:  node tests/fabrication.mjs      (after npm run build; part of npm test)   FAB_ONLY=2,3 runs some sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const ONLY = process.env.FAB_ONLY ? process.env.FAB_ONLY.split(',').map(Number) : null;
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
        const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
        const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
        const btnByLabel = (t) => [...document.querySelectorAll('#command-grid .cmd-btn')].find(b => b.textContent.includes(t));
        g.showEndModal = () => {};
        g.surgeTimer = 1e9;
        g.updateHqAutoResupply = () => {};
        explore();
        clearAll();
        const openSpot = (dx, dy, clear = 60) => { for (let k = 0; k < 60; k++) { const x = hq.x + dx + (k % 7) * 40, y = hq.y + dy + Math.floor(k / 7) * 40;
            if (g.isTileOpen(Math.floor(x / T), Math.floor(y / T)) && g.isSpotClearOfEntities(x, y, clear)) return { x, y }; } return { x: hq.x + dx, y: hq.y + dy }; };
        const tileC = (v) => Math.floor(v / T) * T + T / 2;
        const unitAt = (type, x, y) => { const u = g.createUnit(type, x, y); u.holdPosition = true; return u; };
        const giveItem = (ent, rec) => { if (!ent.itemIds) ent.itemIds = []; ent.itemIds.push(rec.id); rec.state = 'carried'; rec.holderId = ent.id; rec.entId = null; rec.equipped = false; rec.installed = false; };
        const fabAt = (dx, dy) => { const p = openSpot(dx, dy, 80); const b = g.createBuilding('fabrication', tileC(p.x), tileC(p.y), true); g.resMarkDirty(); sync(); return b; };
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------- 1. Hazmat Squad
await run(1, 'Hazmat Squad: battalion composition, suits, Battalion HQ button', `
    const D = BATTALION_DEFS.hazmat_squad;
    const comp = {}; D.composition.forEach(c => comp[c.type] = (comp[c.type] || 0) + c.count);
    o['composition = 2 engineers, 2 shotgunners, 6 riflemen, 2 heavy (M249), 2 snipers'] = comp.engineer === 2 && comp.shotgunner === 2 && comp.rifleman === 6 && comp.heavy === 2 && comp.sniper === 2 && Object.keys(comp).length === 5;
    o['heavy gunner is the M249 unit'] = /M249/.test(UNIT_DEFS.heavy.name);
    o['five hazmat sprites (+ walking layers) exist in orange'] = ['engineer', 'rifleman', 'shotgunner', 'sniper', 'heavy'].every(t => SpriteBank['unit_hz_' + t] && SpriteBank['unit_hz_' + t + '_body']);
    o['hazmat corpses exist'] = ['engineer', 'rifleman', 'shotgunner', 'sniper', 'heavy'].every(t => SpriteBank.corpses && SpriteBank.corpses['unit_hz_' + t]);
    // orange suit: the dominant non-dark colour of the rifleman's hazmat sprite is orange
    const cv = SpriteBank.unit_hz_rifleman, cx = cv.getContext('2d'), px = cx.getImageData(0, 0, cv.width, cv.height).data;
    let orange = 0, opaque = 0; for (let i = 0; i < px.length; i += 4) { if (px[i + 3] < 200) continue; opaque++; if (px[i] > 180 && px[i + 1] > 80 && px[i + 1] < 170 && px[i + 2] < 90) orange++; }
    o['hazmat suit is mostly orange'] = orange / Math.max(1, opaque) > 0.25;
    g.cheats.instantProduction = true; g.infiniteResources = true; g.cheats.infinitePop = true;
    const p = openSpot(-300, 140, 90); const bhq = g.createBuilding('battalionhq', tileC(p.x), tileC(p.y), true); g.resMarkDirty(); sync();
    g.recalcPopulation();
    select(bhq);
    const b0 = btn('Z');
    o['Battalion HQ shows HAZMAT SQD [Z], locked without an Armory'] = !!b0 && b0.textContent.includes('HAZMAT') && b0.classList.contains('disabled') === true;
    o['queueing without an Armory is refused'] = g.queueUnitProduction(bhq, 'hazmat_squad', 'battalion') === false;
    const pa = openSpot(300, 140, 90); g.createBuilding('armory', tileC(pa.x), tileC(pa.y), true); g.resMarkDirty(); sync();
    select(bhq);
    o['with the Armory the button is enabled'] = !!btn('Z') && btn('Z').classList.contains('disabled') === false;
    const before = new Set(g.entities.map(e => e.id));
    btn('Z').click();
    const made = g.entities.filter(e => !before.has(e.id) && e.category === 'unit');
    o['one order spawns 14 hazmat troops'] = made.length === 14 && made.every(u => u.hazmat === true);
    o['they are the ordinary unit types (engineers build, snipers snipe)'] = made.filter(u => u.type === 'engineer').length === 2 && made.filter(u => u.type === 'sniper').length === 2 && made.filter(u => u.type === 'heavy').length === 2;
    o['named "Hazmat ..." and drawn with the hazmat sprite'] = made.every(u => u.name.startsWith('Hazmat ') && g.getUnitSpriteKey(u) === 'unit_hz_' + u.type);
    const plain = unitAt('rifleman', hq.x + 60, hq.y + 60);
    o['ordinary troops keep their own sprite'] = g.getUnitSpriteKey(plain) !== 'unit_hz_rifleman' && !plain.hazmat;
    select(made[0]);
    o['card shows HAZMAT status'] = document.getElementById('selection-panel').textContent.includes('HAZMAT');
    o['save / load keeps the suits'] = saveLoad() && g.entities.filter(e => e.hazmat && e.category === 'unit').length === 14 && g.entities.filter(e => e.hazmat).every(u => g.getUnitSpriteKey(u).startsWith('unit_hz_'));
`);

// ---------------------------------------------------------------------------------------------- 2. radiation immunity
await run(2, 'Radiation immunity: atomic zones and the New Jersey Sector', `
    const p = openSpot(-200, -160, 80);
    const hz = g.makeHazmat(unitAt('rifleman', p.x, p.y));
    const pl = unitAt('rifleman', p.x + 24, p.y);
    sync();
    g.radZones = [{ x: p.x, y: p.y, r: 300, t: 200, T: 300 }];
    const h0 = hz.hp, p0 = pl.hp;
    step(4);
    o['an ordinary soldier in an atomic radiation zone loses HP'] = pl.hp < p0 - 1;
    o['a hazmat soldier in the same zone loses none'] = hz.hp === h0 && !(hz.radHitAt > 0);
    o['radiationVictim / radImmune agree'] = g.radImmune(hz) && !g.radiationVictim(hz) && g.radiationVictim(pl);
    g.radZones = [];
    // New Jersey land (environmental radiation)
    const NJ = g.njLayout(); const bb = NJ.bbox; let spot = null;
    for (let r = bb.r0 + 40; r < bb.r1 && !spot; r += 3) for (let c = bb.c0; c <= bb.c1 && !spot; c += 3)
        if (NJ.isLand(c, r) && g.isTileOpen(c, r) && g.isTileOpen(c + 1, r)) spot = { x: c * T + T / 2, y: r * T + T / 2 };
    o['found open New Jersey land'] = !!spot;
    const hz2 = g.makeHazmat(unitAt('heavy', spot.x, spot.y));
    const pl2 = unitAt('heavy', spot.x + T, spot.y);
    sync();
    const a0 = hz2.hp, b0 = pl2.hp;
    step(6);
    o['an ordinary soldier on New Jersey land loses HP'] = pl2.hp < b0;
    o['a hazmat soldier on New Jersey land loses none'] = hz2.hp === a0;
    // blasts still hurt hazmat troops (only radiation is ignored)
    g.damageEntity(hz2, 10, 'zombie');
    o['hazmat troops still take ordinary damage'] = hz2.hp === a0 - 10 || hz2.hp < a0;
`);

// ---------------------------------------------------------------------------------------------- 3. Center of Fabrication
await run(3, 'Center of Fabrication: engineer menu, research lock, crafting, storage, deploy', `
    o['building defined (2x2, paid with Scrap + Oil)'] = !!BUILDING_DEFS.fabrication && BUILDING_DEFS.fabrication.size === 2 && BUILDING_DEFS.fabrication.scrap > 0 && BUILDING_DEFS.fabrication.fuel > 0 && !!SpriteBank.bld_fabrication;
    const eng = g.entities.find(e => e.type === 'engineer' && e.faction === 'player');
    select(eng);
    const eb = btnByLabel('FABRICATION');
    o['engineer menu has FABRICATION [K]'] = !!eb && eb.dataset.hotkey === 'K';
    const keys = [...document.querySelectorAll('#command-grid .cmd-btn')].map(b => b.dataset.hotkey).filter(Boolean);
    o['engineer hotkeys stay unique and avoid W A S D Q'] = new Set(keys).size === keys.length && !keys.some(k => 'WASDQ'.includes(k));
    g.scrap = 2900; g.fuel = 1150; g.updateHUDReadouts();
    const fab = fabAt(-180, 200);
    select(fab);
    o['player does not start with Rad Protection Equipment'] = !(g.specialItems || []).some(r => r.type === 'radprotect');
    const rb = btn('R');
    o['RAD PROTECTION [R] shown but locked before research'] = !!rb && rb.classList.contains('disabled') === true && g.fabRecipeLocked('radprotect');
    o['crafting before the research is refused'] = g.queueFabrication(fab, 'radprotect') === false && fab.queue.length === 0;
    // research (needs a finished Armory)
    const pa = openSpot(260, 200, 90); g.createBuilding('armory', tileC(pa.x), tileC(pa.y), true); g.resMarkDirty(); sync();
    o['Technology Tree has the Radiological Protection node'] = TECH_TREE.some(n => n.key === 'radprotect') && !!UPGRADE_DEFS.radprotect;
    g.scrap = 2900; g.fuel = 1150;
    g.buyTech('radprotect');
    o['research unlocks the recipe'] = !!g.upgrades.radprotect && !g.fabRecipeLocked('radprotect');
    g.scrap = 2000; g.fuel = 1000; g.updateHUDReadouts();
    const s0 = g.scrap, f0 = g.fuel;
    select(fab);
    o['RAD PROTECTION [R] enabled after research'] = !!btn('R') && btn('R').classList.contains('disabled') === false;
    btn('R').click();
    const R = FAB_RECIPES.radprotect;
    o['crafting costs Scrap and Oil only'] = fab.queue.length === 1 && fab.queue[0].isCraft && Math.abs((s0 - g.scrap) - R.scrap) < 0.01 && Math.abs((f0 - g.fuel) - R.fuel) < 0.01;
    g.recalcPopulation(); const popCraft = g.popUsed;
    // cancel = exact refund
    const s1 = g.scrap, f1 = g.fuel;
    g.cancelQueuedProduction(fab, 0);
    o['cancelling a craft refunds it exactly'] = fab.queue.length === 0 && Math.abs(g.scrap - (s1 + R.scrap)) < 0.01 && Math.abs(g.fuel - (f1 + R.fuel)) < 0.01;
    g.queueFabrication(fab, 'radprotect');
    g.recalcPopulation();
    o['a craft order costs no Command Pop'] = g.popUsed === popCraft;
    step(R.buildTime - 3);
    o['not finished before its build time'] = fab.queue.length === 1 && g.storedItemIds(fab).length === 0;
    step(4);
    const stored = g.storedItemIds(fab);
    const rec = g.getItem(stored[0]);
    o['finished item waits in the workshop storage (not HQ, not on the ground)'] = fab.queue.length === 0 && stored.length === 1 && rec.type === 'radprotect' && rec.state === 'fab' && rec.fabId === fab.id && !(g.hqItems || []).includes(rec.id);
    select(fab);
    o['card shows FABRICATION STORAGE and DEPLOY ITEM [K]'] = document.getElementById('selection-panel').textContent.includes('FABRICATION STORAGE') && !!btn('K') && btn('K').classList.contains('disabled') === false;
    // queue limit
    g.scrap = 2900; g.fuel = 1150;
    g.infiniteResources = true;
    for (let i = 0; i < 6; i++) g.queueFabrication(fab, 'radprotect');
    o['queue holds at most 5 craft orders'] = fab.queue.length === 5;
    while (fab.queue.length) g.cancelQueuedProduction(fab, 0);
    g.infiniteResources = false;
    // instant production
    g.cheats.instantProduction = true;
    g.queueFabrication(fab, 'radprotect');
    o['Instant Production finishes the craft at once'] = fab.queue.length === 0 && g.storedItemIds(fab).length === 2;
    g.cheats.instantProduction = false;
    // save / load keeps the workshop storage
    const ids = g.storedItemIds(fab).slice().sort().join();
    o['save / load keeps the crafted items in fabrication storage'] = saveLoad() && g.storedItemIds(g.entities.find(e => e.type === 'fabrication')).slice().sort().join() === ids;
    const fab2 = g.entities.find(e => e.type === 'fabrication');
    // deploy: out of range refused, in range works
    select(fab2);
    btn('K').click();
    o['DEPLOY ITEM enters deploy targeting'] = g.targetingMode === 'deployitem' && g.getItem(g._deployItemId).state === 'fab';
    const far = g.deployItemFromHq(g._deployItemId, fab2.x + 900, fab2.y);
    o['deploying outside the ring is refused'] = far === false && g.getItem(g._deployItemId).state === 'fab';
    const dp = openSpot(fab2.x - hq.x + 90, fab2.y - hq.y, 30);
    const did = g._deployItemId;
    const ok = g.deployItemFromHq(did, dp.x, dp.y);
    const dr = g.getItem(did);
    o['deploying inside the ring puts it on the ground'] = ok === true && dr.state === 'ground' && !!g.getEntityById(dr.entId) && g.storedItemIds(fab2).length === 1;
    o['each item exists exactly once'] = g.specialItems.filter(r => r.type === 'radprotect').length === 2 && new Set(g.specialItems.map(r => r.id)).size === g.specialItems.length;
    // a destroyed workshop drops what it stored
    const left = g.storedItemIds(fab2)[0];
    g.damageEntity(fab2, 1e7, 'zombie'); step(3);
    const lr = g.getItem(left);
    o['a destroyed workshop leaves its stored items on the ground'] = lr.state === 'ground' && !!g.getEntityById(lr.entId);
`);

// ---------------------------------------------------------------------------------------------- 4. Rad Protection install
await run(4, 'Rad Protection Equipment: mechanic install on armored vehicles / aircraft only', `
    const mk = () => { const r = g.createSpecialItem('radprotect'); return r; };
    const p = openSpot(-260, -200, 90);
    const mech = unitAt('mechanic', p.x, p.y);
    const abrams = g.createVehicle('abrams', p.x + 70, p.y); abrams.holdPosition = true;
    const mrap = g.createVehicle('mrap', p.x + 70, p.y + 70); mrap.holdPosition = true;
    const truck = g.createVehicle('supplytruck', p.x - 70, p.y + 70); truck.holdPosition = true;
    const heli = g.createVehicle('blackhawk', p.x - 70, p.y); heli.landed = true; heli.altitude = 0; heli.holdPosition = true;
    sync();
    const rifle = unitAt('rifleman', p.x, p.y + 40);
    const r0 = mk();
    o['soldiers can carry it (size 1)'] = g.canCarryItem(rifle, r0).ok && SPECIAL_ITEM_DEFS.radprotect.size === 1;
    o['vehicles cannot simply pick it up (mechanic installs)'] = !g.canCarryItem(abrams, r0).ok;
    o['a rifleman cannot install it'] = (giveItem(rifle, r0), !g.canInstallItem(rifle, r0, abrams).ok);
    rifle.itemIds = []; r0.state = 'hq'; r0.holderId = null;
    giveItem(mech, r0);
    o['refused on a soft vehicle (supply truck)'] = !g.canInstallItem(mech, r0, truck).ok && /NOT ARMORED/.test(g.canInstallItem(mech, r0, truck).why);
    o['refused on infantry'] = !g.canInstallItem(mech, r0, rifle).ok;
    o['accepted on an armored vehicle and an aircraft'] = g.canInstallItem(mech, r0, abrams).ok && g.canInstallItem(mech, r0, heli).ok && g.canInstallItem(mech, r0, mrap).ok;
    select(mech);
    o['mechanic card offers INSTALL RAD KIT'] = !!btnByLabel('INSTALL RAD KIT');
    g.orderInstallItem(mech, r0.id, abrams, false);
    mech.holdPosition = false;
    step(6);
    o['the mechanic installs it on the Abrams'] = abrams.itemIds.includes(r0.id) && r0.installed && r0.holderId === abrams.id && !(mech.itemIds || []).includes(r0.id);
    const r1 = mk(); giveItem(mech, r1);
    o['one kit per vehicle (second refused)'] = !g.canInstallItem(mech, r1, abrams).ok;
    g.installItem(mech, heli, r1);
    o['installed on a helicopter too'] = heli.itemIds.includes(r1.id) && r1.installed;
    // immunity
    sync();
    g.radZones = [{ x: p.x, y: p.y, r: 400, t: 200, T: 300 }];
    const ha = abrams.hp, hm = mrap.hp, hh = heli.hp;
    step(4);
    o['the protected Abrams takes no radiation damage'] = abrams.hp === ha;
    o['the unprotected MRAP does'] = mrap.hp < hm;
    o['the protected landed helicopter takes none'] = heli.hp === hh;
    select(abrams);
    o['vehicle card shows RAD-PROOF'] = document.getElementById('selection-panel').textContent.includes('RAD-PROOF');
    // stored in HQ again -> immunity gone
    g.storeItemInHq(abrams, r0.id);
    o['removing the kit removes the immunity'] = !g.radImmune(abrams) && (g.hqItems || []).includes(r0.id);
    g.radZones = [];
    o['save / load keeps the installed kit'] = saveLoad() && g.radImmune(g.entities.find(e => e.type === 'blackhawk' && e.id === heli.id));
`);

// ---------------------------------------------------------------------------------------------- 5. Airbase install
await run(5, 'Airbase INSTALL ITEM: from HQ storage onto aircraft at the Airbase', `
    const p = openSpot(-360, 260, 120);
    const ab = g.createBuilding('airbase', tileC(p.x), tileC(p.y), true); g.resMarkDirty(); sync();
    // one stored helicopter, one stored plane
    const heli = g.createVehicle('blackhawk', ab.x, ab.y); g.removeEntityQuiet(heli); heli.state = 'stored'; ab.storedHelis.push(heli);
    const jet = g.createVehicle('bomber', ab.x, ab.y); g.removeEntityQuiet(jet); jet.state = 'stored'; ab.storedPlanes.push(jet);
    sync();
    select(ab);
    const b0 = btn('E');
    o['Airbase shows INSTALL ITEM [E], disabled with nothing installable in HQ'] = !!b0 && b0.textContent.includes('INSTALL ITEM') && b0.classList.contains('disabled') === true;
    o['a Radio in HQ storage is not offered (aircraft have one built in)'] = (g.hqItems || []).some(id => g.getItem(id).type === 'radio') && g.airbaseInstallableRecs().length === 0;
    const rec = g.createSpecialItem('radprotect'); rec.state = 'hq'; g.hqItems.push(rec.id);
    const rec2 = g.createSpecialItem('radprotect'); rec2.state = 'hq'; g.hqItems.push(rec2.id);
    select(ab);
    o['with a kit in HQ storage the button is enabled'] = !!btn('E') && btn('E').classList.contains('disabled') === false;
    btn('E').click();
    const dlg = document.getElementById('confirm-modal');
    const labels = [...dlg.querySelectorAll('button')].map(b => b.textContent);
    o['dialog lists both parked aircraft + CANCEL'] = g.confirmOpen && labels.length === 3 && labels.some(l => l.includes('HELIPAD 1')) && labels.some(l => l.includes('RUNWAY 1')) && labels.some(l => l.includes('CANCEL'));
    const hi = labels.findIndex(l => l.includes('HELIPAD 1'));
    g.pressConfirmButton(g.confirmOpen.token, hi);
    o['the kit moved HQ -> helicopter exactly once'] = heli.itemIds.includes(rec.id) && rec.installed && rec.state === 'carried' && rec.holderId === heli.id && !g.hqItems.includes(rec.id) && g.specialItems.filter(r => r.id === rec.id).length === 1;
    o['the helicopter is now radiation immune'] = g.radImmune(heli);
    o['a second kit on the same aircraft is refused'] = !g.canAirbaseInstall(rec2, heli).ok;
    o['the second kit can go on the plane'] = g.airbaseInstallItem(ab, rec2.id, jet.id) && jet.itemIds.includes(rec2.id) && g.radImmune(jet);
    o['an item not in HQ storage is refused'] = g.airbaseInstallItem(ab, rec2.id, heli.id) === false;
    // an aircraft not at this Airbase is refused
    const other = g.createVehicle('blackhawk', hq.x + 2000, hq.y - 2000);
    const rec3 = g.createSpecialItem('radprotect'); rec3.state = 'hq'; g.hqItems.push(rec3.id);
    o['an aircraft away from the Airbase is refused'] = g.airbaseInstallItem(ab, rec3.id, other.id) === false && g.hqItems.includes(rec3.id);
    // deployed aircraft keep the kit
    g.deployStoredAircraft(ab, false, 0);
    o['a deployed aircraft keeps its installed kit'] = g.entities.includes(heli) && heli.itemIds.includes(rec.id) && g.findItemHolder(rec.id).holder === heli;
    o['save / load keeps it'] = saveLoad() && g.radImmune(g.entities.find(e => e.id === heli.id));
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL FABRICATION CHECKS PASSED');
process.exit(failed ? 1 : 0);
