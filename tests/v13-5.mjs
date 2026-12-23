// V13 resource storage verification ("DEADZONE V13 UPDATE: RESOURCE STORAGE NETWORKS, ENGINEER LOGISTICS, RESOURCE
// TRANSPORT & GAME STATISTICS" — still V13): physical Scrap / Oil storage (HQ + Resource Storage Depots, tiers, ranges),
// linked networks (connect / split without loss or duplication), collectors that only produce when connected, spending
// only from connected networks with reservations, engineer material deliveries (pickup anywhere, long-distance warning,
// one payment for several engineers, Stop, death, unreachable sources, trucks as sources), upgrades paid or delivered,
// supply trucks in Resource Mode (gradual load / unload, caps, salvage), the interface (totals, depot panel, overlay,
// placement feedback), the Statistics screen (real play time, groups, no double counting), bomber vision at altitude,
// saves and old-save migration, Infinite Resources / Instant Build.
//   run:  node tests/v13-5.mjs      (after npm run build; part of npm test)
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
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const stepUntil = (fn, s) => { for (let i = 0; i < s * 20 && !fn(); i++) g.updateSimulation(0.05); return fn(); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        const byId = (id) => g.getEntityById(id) || g.entities.find(e => e.id === id);
        const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
        const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
        const btnByLabel = (re) => Array.from(document.querySelectorAll('#command-grid .cmd-btn')).find(b => re.test(b.textContent));
        const shown = (id) => { const e = document.getElementById(id); return !!e && e.style.display !== 'none'; };
        const tot = () => g.resTotals();
        const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
        // a free w x h tile area near (x, y) -> centre of the area in pixels
        const openArea = (x, y, w, h) => {
            const c0 = Math.floor(x / T), r0 = Math.floor(y / T);
            for (let ring = 0; ring < 16; ring++) for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
                if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
                const c = c0 + dc, r = r0 + dr; let ok = true;
                for (let j = -1; j <= h && ok; j++) for (let i = -1; i <= w && ok; i++) if (!g.isTileOpen(c + i, r + j)) ok = false;
                if (!ok) continue;
                const x0 = c * T, y0 = r * T;
                if (g.entities.some(e => (e.category === 'building' || e.category === 'vehicle' || e.category === 'depot' || e.category === 'crate' || e.category === 'resdrop') && e.x > x0 - 50 && e.x < x0 + w * T + 50 && e.y > y0 - 50 && e.y < y0 + h * T + 50)) continue;
                return { x: c * T + w * T / 2, y: r * T + h * T / 2 };
            }
            return null;
        };
        const depotAt = (x, y) => { const p = openArea(x, y, 2, 2); const d = g.createBuilding('storage', p.x, p.y, true); sync(); g.buildNavGrid(true); g.resMarkDirty(); return d; };
        const engineer = () => g.entities.find(e => e.type === 'engineer' && e.faction === 'player');
        g.updateHqAutoResupply = () => {};
        g.surgeTimer = 1e9;
        // accounting checks: no background income (collector harvests, bounties) and no Command Pop limit
        const quiet = () => { g.updateResourceProducer = () => {}; g.depositIncome = () => ({ scrap: 0, fuel: 0 }); g.cheats.infinitePop = true; g.recalcPopulation(); };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------- 1. definitions & start
await run('Section 1: version, definitions, the HQ store & starting resources', {}, `
    o['displayed version is V15 (since the V15 checklist)'] = GAME_VERSION === 'V15' && document.title.includes('V15');
    const D = BUILDING_DEFS.storage;
    o['Resource Storage Depot exists (2x2, hotkey F, priced in Scrap & Fuel)'] = !!D && D.size === 2 && D.hotkey === 'F' && D.scrap > 0 && typeof D.fuel === 'number';
    o['two depot upgrade tiers with growing capacity'] = STORAGE_UPGRADES.length === 2 && STORAGE_UPGRADES[0].capScrap > RES_STORAGE.depot.scrap && STORAGE_UPGRADES[1].capScrap > STORAGE_UPGRADES[0].capScrap && STORAGE_UPGRADES[1].capFuel > STORAGE_UPGRADES[0].capFuel;
    o['no building uses W / A / S / D / Q as its hotkey'] = Object.values(BUILDING_DEFS).every(d => !/^[WASDQ]$/.test(d.hotkey || ''));
    o['the HQ is a storage node with a built-in store'] = g.isStorageNode(hq) && !!hq.res && g.storageCap(hq).scrap === RES_STORAGE.hq.scrap && g.storageCap(hq).fuel === RES_STORAGE.hq.fuel;
    const s0 = Math.round(550 * g.diffMult('startRes')), f0 = Math.round(200 * g.diffMult('startRes'));
    o['starting resources preserved, physically in the HQ'] = near(g.scrap, s0) && near(g.fuel, f0) && near(hq.res.scrap, s0) && near(hq.res.fuel, f0);
    g.updateHUDReadouts();
    o['top-left shows the total owned'] = document.getElementById('ui-scrap').textContent.replace(/[^0-9]/g, '') === String(Math.floor(g.scrap)) && document.getElementById('ui-fuel').textContent.replace(/[^0-9]/g, '') === String(Math.floor(g.fuel));
    o['the engineer menu offers STORAGE DEPOT [F]'] = (() => { select(engineer()); const b = btn('F'); return !!b && /STORAGE/.test(b.textContent); })();
    o['the depot has tier art for every tier and a salvage sprite'] = ['bld_storage', 'bld_storage_t1', 'bld_storage_t2', 'res_drop'].every(k => SpriteBank[k] && SpriteBank[k].width > 0) && ['b_storage', 'statistics', 'res_mode', 'res_load', 'res_unload', 'res_salvage'].every(k => !!UI_ICON_DEFS[k]);
`);

// ---------------------------------------------------------------------------------------------- 2. networks & collectors
await run('Section 2: storage networks, linking, collectors', {}, `
    clearAll();
    const d1 = depotAt(hq.x, hq.y - RES_STORAGE.hqRange + 96);
    o['a depot inside the HQ range joins the HQ network'] = g.netOfNode(d1) === g.netOfNode(hq);
    const t1 = g.netTotals(g.netOfNode(hq));
    o['network capacity = HQ + depot'] = t1.capScrap === RES_STORAGE.hq.scrap + RES_STORAGE.depot.scrap && t1.capFuel === RES_STORAGE.hq.fuel + RES_STORAGE.depot.fuel;
    const d2 = depotAt(hq.x, hq.y - 2400);
    o['a depot far away is its own network'] = g.netOfNode(d2) !== g.netOfNode(hq);
    // connect the two with a chain of depots and split it again: totals never change
    d2.res.scrap = 400; d2.res.fuel = 100; g.resBump();
    const before = tot();
    const chain = [];
    // (V14 world update: on the 1.5x map openArea may shift a depot around a city block — each link steps from the
    // previous depot's real position toward d2, so no gap exceeds the link range)
    for (let prev = d1, k = 0; k < 30 && Math.hypot(prev.x - d2.x, prev.y - d2.y) > RES_STORAGE.depotRange - 64; k++) {
        const dd = Math.hypot(d2.x - prev.x, d2.y - prev.y);
        let nx = null;
        for (const f of [0.6, 0.4, 0.25, 0.12]) {
            const s = RES_STORAGE.depotRange * f / dd, d = depotAt(prev.x + (d2.x - prev.x) * s, prev.y + (d2.y - prev.y) * s);
            if (Math.hypot(d.x - prev.x, d.y - prev.y) <= RES_STORAGE.depotRange - 16) { nx = d; break; }
            g.removeEntityQuiet(d); g.resMarkDirty();
        }
        if (!nx) break;
        prev = nx; chain.push(prev);
    }
    g.resMarkDirty();
    const linked = g.netOfNode(d2) === g.netOfNode(hq);
    const mid = tot();
    o['a chain of depots links both networks into one'] = linked;
    o['linking neither creates nor loses resources'] = near(mid.scrap, before.scrap) && near(mid.fuel, before.fuel);
    // split by dismantling a chain link: its stock moves into its own network, nothing is lost
    const link = chain[Math.floor(chain.length / 2)]; link.res.scrap = 50; g.resBump();
    const b2 = tot(), ref = g.dismantleRefund(link);
    g.finishDismantle([link.id]); g.resMarkDirty();   // V13 fix: the end of an engineer dismantle (DISMANTLE itself only marks it)
    const after = tot();
    const drops = g.entities.filter(e => e.category === 'resdrop').reduce((a, e) => a + e.res.scrap, 0);
    o['dismantling a link splits the network'] = g.netOfNode(d2) !== g.netOfNode(hq);
    o['splitting loses nothing (the link stock moved into its network; only the dismantle refund is added)'] = drops === 0 && near(after.scrap, b2.scrap + ref.scrap, 1e-6) && near(after.fuel, b2.fuel + ref.fuel, 1e-6);
    // a destroyed depot spills its stock as salvage (nothing vanishes)
    const s3 = tot().scrap; d2.res.scrap = 300;  g.resBump(); const s3b = tot().scrap;
    g.killEntity(d2); g.resMarkDirty();
    const spill = g.entities.filter(e => e.category === 'resdrop' && Math.hypot(e.x - d2.x, e.y - d2.y) < 120).reduce((a, e) => a + e.res.scrap, 0);
    o['a destroyed depot drops its whole stock as salvage'] = near(spill, 300, 0.01) && near(s3b - tot().scrap, 300, 0.01);
    // collectors
    const col = g.entities.find(e => e.type === 'collector' && e.faction === 'player');
    const hx = col.x, hy = col.y;
    col.x = hq.x + 3000; col.y = hq.y - 3000;
    let z0 = tot(); col.harvestTimer = 999; g.updateResourceProducer(col, 0.05);
    o['a collector outside every range produces nothing'] = near(tot().scrap, z0.scrap) && near(tot().fuel, z0.fuel) && g.producerLinkStatus(col) === 'none';
    select(col); g.toggleSelectionDetails(true); g.refreshLiveStatus();
    o['…and says NO STORAGE CONNECTION'] = /NO STORAGE CONNECTION/.test(document.getElementById('selection-panel').textContent);
    col.x = hq.x + 120; col.y = hq.y + 40; g.resBump();
    hq.res.scrap = 0; hq.res.fuel = 0; d1.res.scrap = 0; d1.res.fuel = 0; for (const c of chain) if (!c._removed) { c.res.scrap = 0; c.res.fuel = 0; } g.resBump();
    z0 = tot(); col.harvestTimer = 999; g.updateResourceProducer(col, 0.05);
    const out = RESOURCE_PRODUCERS.collector.output(g, col);
    o['connected, it stores its output in the network'] = near(tot().scrap - z0.scrap, out.scrap, 0.01) && near(tot().fuel - z0.fuel, out.fuel, 0.01) && g.producerLinkStatus(col) === 'ok';
    for (const n of g.resNet().nodes) { n.res.scrap = g.storageCap(n).scrap; n.res.fuel = g.storageCap(n).fuel; } g.resBump();
    z0 = tot(); col.harvestTimer = 999; g.updateResourceProducer(col, 0.05);
    o['storage full: production pauses (nothing over capacity)'] = near(tot().scrap, z0.scrap) && g.producerLinkStatus(col) === 'full' && g.resNet().nodes.every(n => n.res.scrap <= g.storageCap(n).scrap + 1e-6);
    select(col); g.refreshLiveStatus();
    o['…and says STORAGE FULL'] = /STORAGE FULL/.test(document.getElementById('selection-panel').textContent);
    col.x = hx; col.y = hy;
    // depot upgrade inside coverage = paid directly
    for (const n of g.resNet().nodes) { n.res.scrap = 0; n.res.fuel = 0; } hq.res.scrap = 1500; hq.res.fuel = 600; d1.res.scrap = 1000; d1.res.fuel = 500; g.resBump();
    const u0 = tot(), up = STORAGE_UPGRADES[0];
    g.upgradeStorage([d1]);
    o['depot UPGRADE (tier 1) paid from the network'] = d1.tier === 1 && near(u0.scrap - tot().scrap, up.scrap) && g.storageCap(d1).scrap === up.capScrap;
    o['tier sprite follows the upgrade'] = g.storageSpriteKey(d1) === 'bld_storage_t1';
`);

// ---------------------------------------------------------------------------------------------- 3. spending & reservations
await run('Section 3: spending only from connected networks, reservations', {}, `
    clearAll(); quiet();
    g.scrap = 1500; g.fuel = 600;
    const far = openArea(hq.x, hq.y - 1500, 3, 3);
    const bar = g.createBuilding('barracks', far.x, far.y, true); sync();
    o['a disconnected barracks cannot train (nothing charged)'] = (() => { const s = tot().scrap; const ok = g.queueUnitProduction(bar, 'rifleman'); return !bar.queue.length && near(tot().scrap, s); })();
    o['…its pay check says NO STORAGE CONNECTION'] = g.payBlockAt(bar, 10, 0) === 'nostorage';
    const near1 = openArea(hq.x + 200, hq.y - 160, 3, 3);
    const bar2 = g.createBuilding('barracks', near1.x, near1.y, true); sync();
    const s1 = tot().scrap; g.queueUnitProduction(bar2, 'rifleman');
    o['a connected barracks trains, paid from the network'] = bar2.queue.length === 1 && near(s1 - tot().scrap, UNIT_DEFS.rifleman.scrap);
    o['research is paid at the research site (HQ / Armory)'] = g.researchSite() === hq || g.researchSite().type === 'armory';
    // reservation: a delivery job reserves HQ stock, production cannot spend it
    g.scrap = 300; g.fuel = 100;
    const site = openArea(hq.x, hq.y - 1100, 2, 2);
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(site.x, site.y, false); g.buildPlacementType = null;
    const tur = g.entities.find(e => e.type === 'turret' && e.underConstruction && Math.hypot(e.x - site.x, e.y - site.y) < 40);
    const job = tur && g.resJob(tur.matJob);
    o['a site outside coverage becomes an engineer delivery job'] = !!job && job.kind === 'build';
    const res = g.resReservedOn(hq);
    o['the delivery reserves its materials on the source'] = near(res.scrap, BUILDING_DEFS.turret.scrap) && near(res.fuel, BUILDING_DEFS.turret.fuel || 0);
    o['reserved stock cannot be spent twice'] = near(g.resAvailAt(hq).scrap, 300 - BUILDING_DEFS.turret.scrap) && !g.canAffordAt(hq, 300 - BUILDING_DEFS.turret.scrap + 1, 0);
    o['the blueprint makes no progress while waiting for materials'] = (() => { const p = tur.buildProgress; g.updateConstruction(tur, 1); return tur.buildProgress === p; })();
    o['the selection panel says it waits for its materials'] = (() => { select(tur); g.refreshLiveStatus(); return /MATERIAL/.test(document.getElementById('selection-panel').textContent); })();
`);

// ---------------------------------------------------------------------------------------------- 4. engineer deliveries
await run('Section 4: engineer deliveries — pickup, carry, one payment, Stop, death, unreachable', {}, `
    clearAll(); quiet();
    g.scrap = 1500; g.fuel = 600;
    const eng = engineer(); eng.state = 'idle'; eng.orders = [];
    const eng2 = g.createUnit('engineer', eng.x + 20, eng.y); sync();
    const site = openArea(hq.x, hq.y - 1000, 2, 2);
    const S0 = tot();
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(site.x, site.y, false); g.buildPlacementType = null;
    const tur = g.entities.find(e => e.type === 'turret' && e.underConstruction && Math.hypot(e.x - site.x, e.y - site.y) < 40);
    const job = g.resJob(tur.matJob);
    o['placing outside coverage charges nothing yet (materials still in storage)'] = near(tot().scrap, S0.scrap) && near(tot().fuel, S0.fuel);
    // both engineers sent to the site
    g.issueOrders([eng, eng2], { kind: 'build', bldId: tur.id }, false);
    step(1);
    const car = g.jobCarrier(job);
    o['exactly one engineer carries for the job'] = !!car && [eng, eng2].filter(e => e.carryJob === job.id).length === 1;
    const picked = stepUntil(() => car.res && car.res.scrap >= BUILDING_DEFS.turret.scrap - 1e-6, 60);
    o['the carrier walks to the HQ and picks up exactly the price'] = picked && near(car.res.scrap, BUILDING_DEFS.turret.scrap) && near(hq.res.scrap, S0.scrap - BUILDING_DEFS.turret.scrap);
    o['carried materials still count as owned (no loss, no duplication)'] = near(tot().scrap, S0.scrap) && near(tot().fuel, S0.fuel);
    const done = stepUntil(() => !tur.matJob, 120);
    o['…walks them to the site and delivers (no teleport)'] = done && Math.hypot(car.x - tur.x, car.y - tur.y) <= g.buildReach(car, tur) + 40;
    o['paid exactly once although two engineers worked on it'] = near(S0.scrap - tot().scrap, BUILDING_DEFS.turret.scrap) && near(S0.fuel - tot().fuel, BUILDING_DEFS.turret.fuel || 0);
    o['the job is gone and nothing stays reserved'] = !g.resJobs.length && near(g.resReservedOn(hq).scrap, 0);
    const built = stepUntil(() => !tur.underConstruction, 120);
    o['then the engineers build it'] = built;
    // Stop during a run: the engineer keeps the materials as free carry, then returns them to storage
    g.scrap = 1500; g.fuel = 600;
    const site2 = openArea(hq.x - 200, hq.y - 1050, 2, 2);
    const S1 = tot();
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(site2.x, site2.y, false); g.buildPlacementType = null;
    const tur2 = g.entities.find(e => e.type === 'turret' && e.underConstruction && Math.hypot(e.x - site2.x, e.y - site2.y) < 40);
    const job2 = g.resJob(tur2.matJob);
    eng2.state = 'idle'; eng2.orders = []; g.stopUnit(eng2);
    g.issueOrders([eng], { kind: 'build', bldId: tur2.id }, false);
    stepUntil(() => eng.res && eng.res.scrap >= BUILDING_DEFS.turret.scrap - 1e-6, 60);
    step(2);
    g.stopUnit(eng);
    o['Stop releases the delivery but the engineer keeps its materials'] = !eng.carryJob && job2.carrierId === null && near(eng.res.scrap, BUILDING_DEFS.turret.scrap) && near(tot().scrap, S1.scrap);
    step(4);
    o['after Stop it is not sent again until it gets a new order'] = eng.state === 'idle' && !eng.carryJob;
    eng2._resStop = false;
    // engineer death: the carry falls as salvage, exactly
    const carried = eng.res.scrap;
    const xs = eng.x, ys = eng.y;
    g.killEntity(eng); sync();
    const salv = g.entities.filter(e => e.category === 'resdrop' && Math.hypot(e.x - xs, e.y - ys) < 80);
    o['an engineer killed while carrying drops exactly its load as salvage'] = salv.length === 1 && near(salv[0].res.scrap, carried) && near(S1.scrap - tot().scrap, carried);
    // the job is taken over by the other engineer and completes; nothing paid twice
    const S2 = tot();
    const fin = stepUntil(() => !tur2.matJob, 150);
    o['another engineer takes the job over and delivers'] = fin && near(S2.scrap - tot().scrap, BUILDING_DEFS.turret.scrap);
    // unreachable source: the carrier cannot get closer -> the source is marked unreachable and another is used
    g.scrap = 1500; g.fuel = 600;
    const site3 = openArea(hq.x + 200, hq.y - 1100, 2, 2);
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(site3.x, site3.y, false); g.buildPlacementType = null;
    const tur3 = g.entities.find(e => e.type === 'turret' && e.underConstruction && Math.hypot(e.x - site3.x, e.y - site3.y) < 40);
    const job3 = g.resJob(tur3.matJob);
    const U0 = tot(), drops0 = g.entities.filter(e => e.category === 'resdrop').reduce((a, e) => a + e.res.scrap, 0);
    const mv = g.moveEntityToward.bind(g);
    g.moveEntityToward = (e, x, y, dt) => (e === eng2 ? false : mv(e, x, y, dt));
    eng2.state = 'idle'; eng2.orders = [];
    g.issueOrders([eng2], { kind: 'build', bldId: tur3.id }, false);
    step(16);
    g.moveEntityToward = mv;
    o['an unreachable source is detected (no endless walking) and skipped'] = job3.badSrc.indexOf(hq.id) !== -1;
    o['…without losing or duplicating anything'] = near(tot().scrap + g.entities.filter(e => e.category === 'resdrop').reduce((a, e) => a + e.res.scrap, 0), U0.scrap + drops0, 0.01);
`);

// ---------------------------------------------------------------------------------------------- 5. long distance, upgrades, trucks as sources
await run('Section 5: placement feedback, long distance, delivered upgrades, trucks as sources', {}, `
    clearAll(); quiet();
    g.scrap = 1500; g.fuel = 600;
    const inside = openArea(hq.x + 160, hq.y - 200, 2, 2);
    const mid = openArea(hq.x, hq.y - 1000, 2, 2);
    const farP = openArea(hq.x, hq.y - 2600, 2, 2);
    const txt = (p) => g.placementResStatus('turret', p.x, p.y).text;
    o['inside coverage: STORAGE CONNECTED'] = txt(inside) === 'STORAGE CONNECTED';
    o['outside coverage: ENGINEER DELIVERY REQUIRED'] = /^ENGINEER DELIVERY REQUIRED$/.test(txt(mid));
    o['very far away: LONG DISTANCE DELIVERY warning'] = /ENGINEER DELIVERY REQUIRED · LONG DISTANCE DELIVERY/.test(txt(farP));
    g.scrap = 10; g.fuel = 0;
    g._placeStat = null;
    o['not enough anywhere: INSUFFICIENT RESOURCES'] = txt(mid) === 'INSUFFICIENT RESOURCES' && txt(inside) === 'INSUFFICIENT RESOURCES';
    const nb = g.entities.filter(e => e.category === 'building').length;
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(mid.x, mid.y, false); g.buildPlacementType = null;
    o['…and placement is refused'] = g.entities.filter(e => e.category === 'building').length === nb;
    g.scrap = 1500; g.fuel = 600;
    // far placement: pickup distance unlimited, warned once
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(farP.x, farP.y, false); g.buildPlacementType = null;
    const ft = g.entities.find(e => e.type === 'turret' && e.underConstruction && Math.hypot(e.x - farP.x, e.y - farP.y) < 40);
    step(3);
    const fj = ft && g.resJob(ft.matJob);
    o['a site very far away is still accepted (unlimited pickup distance)'] = !!fj;
    o['…and the long-distance warning is given'] = !!fj && fj.warned === true;
    g.selectedIds = new Set([ft.id]); g.dismantleSelectedBuildings();
    o['cancelling an undelivered site refunds nothing (nothing was taken) and frees its reservation'] = near(tot().scrap, 1500) && !g.resJobs.some(j => j.shares[ft.id]) && near(g.resReservedOn(hq).scrap, 0);
    step(10);
    // a wall outside coverage: UPGRADE WALL becomes a delivery, applied when the materials arrive
    const wp = openArea(hq.x - 150, hq.y - 1000, 1, 1);
    const w = g.createBuilding('wall', Math.floor(wp.x / T) * T + 16, Math.floor(wp.y / T) * T + 16, true); sync(); g.rebuildWallIndex && g.rebuildWallIndex(); g.buildNavGrid(true);
    const W0 = tot();
    g.upgradeWalls([w]);
    const wj = g.resJob(w.matJob);
    o['an upgrade outside coverage becomes a delivery (nothing applied, nothing charged yet)'] = !!wj && wj.kind === 'upg' && (w.tier || 0) === 0 && near(tot().scrap, W0.scrap);
    const ok = stepUntil(() => (w.tier || 0) === 1, 180);
    o['…the engineer delivers and the tier is applied'] = ok && near(W0.scrap - tot().scrap, WALL_UPGRADES[0].scrap) && !w.matJob;
    // a truck in Resource Mode is a source: an engineer fetches from it instead of the far HQ
    const sv = g.entities.find(e => e.type === 'supplytruck' && e.faction === 'player');
    g.toggleCargoMode([sv]);
    const p2 = openArea(hq.x + 100, hq.y - 1300, 2, 2);
    sv.x = p2.x + 90; sv.y = p2.y + 60; sv.vx = sv.vy = 0; sv.res.scrap = 400; sv.res.fuel = 100; g.resBump(); sync();
    o['Resource Mode truck cargo counts as owned'] = near(tot().scrap, W0.scrap - WALL_UPGRADES[0].scrap + 400, 0.01);
    const T0 = tot(), H0 = hq.res.scrap;
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(p2.x, p2.y, false); g.buildPlacementType = null;
    const t2 = g.entities.find(e => e.type === 'turret' && e.underConstruction && Math.hypot(e.x - p2.x, e.y - p2.y) < 40);
    const j2 = g.resJob(t2.matJob);
    o['the delivery plans its pickup from the nearby truck'] = !!j2 && j2.legs.length >= 1 && j2.legs[0].src === sv.id;
    const ok2 = stepUntil(() => !t2.matJob, 150);
    o['…the engineer takes the materials from the truck'] = ok2 && near(sv.res.scrap, 400 - BUILDING_DEFS.turret.scrap, 0.01) && near(hq.res.scrap, H0, 0.01) && near(T0.scrap - tot().scrap, BUILDING_DEFS.turret.scrap, 0.01);
`);

// ---------------------------------------------------------------------------------------------- 6. trucks
await run('Section 6: supply trucks — Resource Mode, gradual loading, caps, salvage', {}, `
    clearAll(); quiet();
    g.scrap = 1500; g.fuel = 600;
    const sv = g.entities.find(e => e.type === 'supplytruck' && e.faction === 'player');
    const inv0 = JSON.stringify(sv.inventory);
    select(sv);
    o['Supply Mode trucks show the mode toggle [G]'] = !!btn('G');
    btn('G').click();
    o['toggle switches to Resource Mode'] = sv.cargoMode === 'resource';
    o['switching never converts or deletes the supplies aboard'] = JSON.stringify(sv.inventory) === inv0;
    select(sv);
    o['Resource Mode shows LOAD [L], UNLOAD [Y], MIX [O]'] = !!btn('L') && !!btn('Y') && !!btn('O');
    o['resource cargo is capped per truck type (a stocked truck still has its full resource hold)'] = g.truckResCap(sv) === TRUCK_RES_CAP[sv.type] && g.truckResRoom(sv) === TRUCK_RES_CAP[sv.type];
    sv.x = hq.x + 90; sv.y = hq.y + 70; sv.vx = sv.vy = 0; sync();
    const T0 = tot();
    g.commandResTruck([sv], 'resload', hq, false);
    g.updateSimulation(0.05); g.updateSimulation(0.05);
    const after1 = sv.res.scrap + sv.res.fuel;
    o['loading is gradual (not instant)'] = after1 > 0 && after1 <= RES_LOGI.truckRate * 0.11 + 1e-6;
    stepUntil(() => sv.state !== 'resload', 40);
    const cap = g.truckResCap(sv);
    o['loading stops at the truck cap'] = sv.res.scrap + sv.res.fuel <= cap + 1e-6 && sv.res.scrap + sv.res.fuel >= Math.min(cap, T0.scrap + T0.fuel) - 1;
    o['loading moves resources, it never creates them'] = near(tot().scrap, T0.scrap, 0.01) && near(tot().fuel, T0.fuel, 0.01);
    // V14 (cargo warning): switching back with resources aboard asks first (cancel keeps them)
    o['switching back to Supply Mode with resources aboard asks first (cancel keeps them)'] = (() => { const r0 = sv.res.scrap + sv.res.fuel; g.toggleCargoMode([sv]); const asked = !!g.confirmOpen && sv.cargoMode === 'resource'; g.cancelConfirmDialog(); return asked && !g.confirmOpen && sv.cargoMode === 'resource' && sv.res.scrap + sv.res.fuel === r0; })();
    o['resupply orders are refused in Resource Mode'] = (() => { const s = g.entities.find(e => e.type === 'rifleman' && e.faction === 'player'); g.applyOrder(sv, { kind: 'resupply', targetId: s.id }); return sv.state !== 'resupply'; })();
    // unload partially then Stop
    const d = depotAt(hq.x + 300, hq.y - 260);
    g.commandResTruck([sv], 'resunload', d, false);
    stepUntil(() => sv.state === 'resunload' && d.res.scrap + d.res.fuel > 20, 30);
    g.stopUnit(sv); const held = sv.res.scrap + sv.res.fuel, inDepot = d.res.scrap + d.res.fuel;
    step(1);
    o['Stop ends unloading at once (partial unload kept)'] = sv.state !== 'resunload' && near(sv.res.scrap + sv.res.fuel, held, 1e-6) && near(d.res.scrap + d.res.fuel, inDepot, 1e-6) && inDepot > 0;
    // partial load from a node that has little
    for (const k of ['scrap', 'fuel']) { const t = sv.res[k]; sv.res[k] = 0; hq.res[k] += 0; d.res[k] += t; } g.resBump();
    for (const k of ['scrap', 'fuel']) { d.res[k] = Math.min(d.res[k], g.storageCap(d)[k]); } g.resBump();
    const dd = d.res.scrap; d.res.scrap = 30; d.res.fuel = 0; g.resBump(); const T2 = tot();
    g.commandResTruck([sv], 'resload', d, false); stepUntil(() => sv.state !== 'resload', 40);
    o['a node with little stock gives a partial load'] = near(sv.res.scrap, 30, 0.01) && near(d.res.scrap, 0, 0.01) && near(tot().scrap, T2.scrap, 0.01);
    // destroyed truck drops salvage
    sv.res.scrap = 200; sv.res.fuel = 50; g.resBump();
    const T3 = tot(); const x = sv.x, y = sv.y;
    g.killEntity(sv); sync();
    const drop = g.entities.find(e => e.category === 'resdrop' && Math.hypot(e.x - x, e.y - y) < 100);
    o['a destroyed Resource Mode truck drops its cargo as salvage'] = !!drop && near(drop.res.scrap, 200, 0.01) && near(drop.res.fuel, 50, 0.01) && near(T3.scrap - tot().scrap, 200, 0.01);
    // only a Resource Mode truck recovers salvage
    const sup = g.createVehicle('supplytruck', drop.x + 140, drop.y); sync(); g.updateFogOfWar();
    select(sup);
    g.resRightClick([sup], drop, false); step(4);
    o['a Supply Mode truck does not pick salvage up'] = sup.state !== 'respickup' && near(drop.res.scrap, 200, 0.01) && !drop._removed;
    g.toggleCargoMode([sup]);
    g.resRightClick([sup], drop, false);
    const got = stepUntil(() => drop._removed || !g.entities.includes(drop), 40);
    o['a Resource Mode truck recovers it (salvage becomes owned again)'] = got && near(sup.res.scrap, 200, 0.01) && near(sup.res.fuel, 50, 0.01) && near(tot().scrap, T3.scrap, 0.01);
    o['the truck panel shows its resource cargo'] = (() => { select(sup); g.refreshLiveStatus(); return /RESOURCE/.test(document.getElementById('selection-panel').textContent); })();
`);

// ---------------------------------------------------------------------------------------------- 7. UI & overlay
await run('Section 7: depot panel, DETAILS, range overlay only when relevant', {}, `
    clearAll();
    g.scrap = 1200; g.fuel = 500;
    const d = depotAt(hq.x + 250, hq.y - 250);
    d.res.scrap = 333; d.res.fuel = 44; g.resBump();
    select(d); g.toggleSelectionDetails(false); g.refreshLiveStatus();
    const panel = document.getElementById('selection-panel');
    const txt = panel.textContent;
    o['depot card shows its stock vs capacity'] = /333/.test(txt) && new RegExp(String(RES_STORAGE.depot.scrap)).test(txt);
    o['depot card shows the network totals'] = /NETWORK/.test(txt);
    g.toggleSelectionDetails(true); g.refreshLiveStatus();
    o['DETAILS adds range, connected collectors and the next upgrade'] = /RANGE/.test(panel.textContent) && /COLLECTOR/.test(panel.textContent) && /UPGRADE/.test(panel.textContent);
    o['tier is shown'] = /TIER|T0|DEPOT/.test(panel.textContent);
    o['depot command UPGRADE [U]'] = !!btn('U');
    // overlay: drawn only with a node / collector selected or while placing
    const ctx = document.createElement('canvas').getContext('2d');
    let arcs = 0; const arc = ctx.arc.bind(ctx); ctx.arc = (...a) => { arcs++; return arc(...a); };
    g.selectedIds = new Set(); g.buildPlacementType = null; g.renderStorageOverlay(ctx);
    const none = arcs;
    g.selectedIds = new Set([d.id]); g.renderStorageOverlay(ctx);
    const sel = arcs - none;
    g.selectedIds = new Set(); g.buildPlacementType = 'storage'; arcs = 0; g.renderStorageOverlay(ctx); const placing = arcs; g.buildPlacementType = null;
    const rifle = g.entities.find(e => e.type === 'rifleman' && e.faction === 'player');
    g.selectedIds = new Set([rifle.id]); arcs = 0; g.renderStorageOverlay(ctx); const other = arcs;
    o['no range overlay with nothing relevant selected'] = none === 0 && other === 0;
    o['range overlay while a depot is selected'] = sel > 0;
    o['range overlay while placing a structure'] = placing > 0;
`);

// ---------------------------------------------------------------------------------------------- 8. statistics
await run('Section 8: Statistics — Control Panel screen, real play time, counters', {}, `
    clearAll(); quiet();
    const items = [...document.querySelectorAll('#cp-menu .cp-item')].map(b => b.dataset.entry);
    o['Control Panel lists Statistics (5th entry since the contracts update)'] = items.length === 7 && items[4] === 'stats';   // V14: + Railway Network, Guidebook; Contracts: + CONTRACTS
    g.openControlPanel(); document.querySelector('.cp-item[data-entry="stats"]').click();
    o['the entry opens the Statistics screen'] = g.statsOpen === true && shown('stats-modal');
    const secs = [...document.querySelectorAll('#stats-body .stats-sec-head')].map(h => h.textContent.trim());
    o['four groups: Survival, Military, Economy, Exploration'] = secs.length === 4 && /SURVIVAL/i.test(secs[0]) && /MILITARY/i.test(secs[1]) && /ECONOMY/i.test(secs[2]) && /EXPLORATION/i.test(secs[3]);
    o['pixel UI icons in the headers'] = document.querySelectorAll('#stats-body .stats-sec-head img').length === 4;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
    o['Q closes it'] = g.statsOpen === false && !shown('stats-modal');
    g.openStatistics(); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    o['Esc closes it'] = g.statsOpen === false;
    // play time from real frame timestamps
    g.stats.time = 0; g._playTs = undefined; g.paused = false;
    for (let i = 0; i <= 60; i++) g.tickPlayTime(1000 + i * 16);
    o['time counts real frames while running'] = near(g.stats.time, 0.96, 0.001);
    g.tickPlayTime(1000 + 60 * 16 + 5000);
    o['a long gap (hidden tab) is not counted'] = near(g.stats.time, 0.96, 0.001);
    g.paused = true; for (let i = 0; i < 30; i++) g.tickPlayTime(9000 + i * 16);
    o['paused time is not counted'] = near(g.stats.time, 0.96, 0.001);
    g.paused = false; g.gameOver = true; for (let i = 0; i < 30; i++) g.tickPlayTime(12000 + i * 16);
    o['game over time is not counted'] = near(g.stats.time, 0.96, 0.001);
    g.gameOver = false; g.homeOpen = true; for (let i = 0; i < 30; i++) g.tickPlayTime(15000 + i * 16);
    o['menu time is not counted'] = near(g.stats.time, 0.96, 0.001);
    g.homeOpen = false;
    const t0 = g.stats.time; for (let i = 0; i < 40; i++) g.updateSimulation(0.05);
    o['the simulation clock never adds play time (not accelerated)'] = g.stats.time === t0;
    g.paused = true;
    // counters
    g.scrap = 1500; g.fuel = 600; g.cheats.infinitePop = true; g.recalcPopulation();
    const p = openArea(hq.x + 220, hq.y - 200, 3, 3);
    const b = g.createBuilding('barracks', p.x, p.y, true); sync();
    const u0 = g.stats.unitsTrained, sp0 = g.stats.scrapOut;
    g.queueUnitProduction(b, 'rifleman');
    o['spending is counted once (Scrap spent)'] = near(g.stats.scrapOut - sp0, UNIT_DEFS.rifleman.scrap);
    b.queue[0].timer = 0; b.queue[0].remaining = 0; step(UNIT_DEFS.rifleman.buildTime + 1);
    o['a trained unit is counted once'] = g.stats.unitsTrained === u0 + 1;
    const l0 = g.stats.unitsLost; const r = g.entities.find(e => e.type === 'rifleman' && e.faction === 'player');
    g.killEntity(r); g.killEntity(r);
    o['a lost unit is counted once (even if killed twice)'] = g.stats.unitsLost === l0 + 1;
    const bb0 = g.stats.buildingsBuilt;
    const wsite = openArea(hq.x - 220, hq.y - 160, 1, 1);
    g.buildPlacementType = 'wall'; g.setCheat('instantBuild', true); g.tryPlaceBuilding(wsite.x, wsite.y, false); g.setCheat('instantBuild', false); g.buildPlacementType = null;
    o['a finished building is counted once'] = g.stats.buildingsBuilt === bb0 + 1;
    g.openStatistics();
    const body = document.getElementById('stats-body').textContent;
    o['the screen shows the counters'] = /TIME PLAYED/i.test(body) && /TROOPS TRAINED/i.test(body) && /SCRAP SPENT/i.test(body) && /EXPLORED/i.test(body);
    g.closeStatistics();
    // saved and loaded
    g.stats.time = 1234.5; const snap = JSON.stringify(g.stats);
    saveLoad();
    o['statistics are saved and loaded unchanged'] = JSON.stringify(g.stats) === snap;
`);

// ---------------------------------------------------------------------------------------------- 9. bomber vision
await run('Section 9: bomber ground vision at altitude', {}, `
    const b = g.createVehicle('bomber', hq.x + 200, hq.y - 600); b.altM = b.altTgt = 5000;
    const vis = (a) => { b.altM = a; return g.entityVision(b); };
    o['unchanged at 5,000 m'] = near(vis(5000), b.vision, 0.01);
    o['about 32 px at 16,000 m'] = near(vis(16000), 32, 0.01);
    const seq = [5000, 6000, 8000, 10000, 12000, 14000, 16000].map(vis);
    o['smooth (monotonic, no jumps) in between'] = seq.every((v, i) => i === 0 || (v < seq[i - 1] && seq[i - 1] - v < b.vision * 0.25));
    o['below 5,000 m the old rule still applies'] = near(vis(2000), b.vision * 14000 / 11000, 0.01);
`);

// ---------------------------------------------------------------------------------------------- 10. saves & cheats
await run('Section 10: saves, old saves, Infinite Resources, Instant Build', {}, `
    clearAll(); quiet();
    g.scrap = 1500; g.fuel = 600;
    const d = depotAt(hq.x + 260, hq.y - 240); d.res.scrap = 210; d.res.fuel = 70; g.resBump();
    const sv = g.entities.find(e => e.type === 'supplytruck' && e.faction === 'player'); g.toggleCargoMode([sv]); sv.res.scrap = 120; sv.res.fuel = 30; g.resBump();
    const site = openArea(hq.x, hq.y - 1000, 2, 2);
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(site.x, site.y, false); g.buildPlacementType = null;
    const tur = g.entities.find(e => e.type === 'turret' && e.underConstruction && Math.hypot(e.x - site.x, e.y - site.y) < 40);
    const before = tot(), jobs = JSON.stringify(g.resJobs), res0 = g.resReservedOn(hq).scrap;
    saveLoad();
    const d2 = byId(d.id), sv2 = byId(sv.id), t2 = byId(tur.id);
    o['save / load keeps every inventory (no loss, no duplication)'] = near(tot().scrap, before.scrap, 0.02) && near(tot().fuel, before.fuel, 0.02);
    o['depot stock, truck mode & cargo restored'] = near(d2.res.scrap, 210, 0.01) && sv2.cargoMode === 'resource' && near(sv2.res.scrap, 120, 0.01);
    o['delivery jobs and reservations restored'] = JSON.stringify(g.resJobs) === jobs && !!t2.matJob && near(g.resReservedOn(byId(hq.id)).scrap, res0, 0.01);
    // old save: legacy global totals go into the HQ (overflow to the reserve), stats start at 0
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    delete data.state.resV; delete data.state.stats; delete data.state.resJobs;
    data.state.scrap = 5000; data.state.fuel = 1900;   // V14 fix: above the HQ's 1,200 Oil
    const ents = g.unpackEntities(data.entities).filter(e => e.category !== 'resdrop' && e.type !== 'storage');
    ents.forEach(e => { delete e.res; delete e.resReserve; delete e.cargoMode; delete e.carryJob; delete e.matJob; delete e.resMix; });
    data.entities = g.packEntities(ents);
    g.restoreGame(data); g.closeHome(); g.paused = true; sync();
    const h2 = g.getHqEntity();
    o['old save: the legacy totals are kept exactly'] = near(g.scrap, 5000, 0.01) && near(g.fuel, 1900, 0.01);
    o['…stored in the HQ, the overflow in its reserve'] = near(h2.res.scrap, RES_STORAGE.hq.scrap) && near(h2.resReserve.scrap, 5000 - RES_STORAGE.hq.scrap, 0.01) && near(h2.res.fuel, RES_STORAGE.hq.fuel) && near(h2.resReserve.fuel, 1900 - RES_STORAGE.hq.fuel, 0.01);
    o['…the reserve is spendable from the HQ network'] = g.canAffordAt(h2, 4000, 0);
    o['…statistics start at 0 (nothing invented) and say so'] = g.stats.time === 0 && g.stats.unitsTrained === 0 && g.stats.legacy === true;
    o['…old trucks are in Supply Mode'] = g.entities.filter(e => e.supply && e.faction === 'player').every(t => t.cargoMode !== 'resource');
    // Infinite Resources: nothing spent, nothing blocked
    const S0 = tot();
    g.setCheat('infiniteResources', true);
    const far = openArea(hq.x, hq.y - 1300, 2, 2);
    const nb = g.entities.filter(e => e.category === 'building').length;
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(far.x, far.y, false); g.buildPlacementType = null;
    const ft = g.entities.find(e => e.type === 'turret' && Math.hypot(e.x - far.x, e.y - far.y) < 40);
    o['Infinite Resources: placement anywhere, no delivery, nothing spent'] = !!ft && !ft.matJob && near(tot().scrap, S0.scrap) && g.entities.filter(e => e.category === 'building').length === nb + 1;
    g.updateHUDReadouts();
    o['…the HUD shows ∞'] = document.getElementById('ui-scrap').textContent.includes('∞');
    g.setCheat('infiniteResources', false);
    o['…switching it off leaves the real stock untouched'] = near(tot().scrap, S0.scrap) && near(tot().fuel, S0.fuel);
    // Instant Build inside coverage = finished at once and paid once
    g.setCheat('instantBuild', true);
    const ins = openArea(hq.x - 200, hq.y - 200, 2, 2);
    const S1 = tot();
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(ins.x, ins.y, false); g.buildPlacementType = null;
    const it = g.entities.find(e => e.type === 'turret' && Math.hypot(e.x - ins.x, e.y - ins.y) < 40);
    o['Instant Build inside coverage: complete at once, paid once'] = !!it && !it.underConstruction && near(S1.scrap - tot().scrap, BUILDING_DEFS.turret.scrap);
    // Instant Build outside coverage: completes the moment the materials arrive
    const out = openArea(hq.x + 150, hq.y - 1000, 2, 2);
    g.buildPlacementType = 'turret'; g.tryPlaceBuilding(out.x, out.y, false); g.buildPlacementType = null;
    const ot = g.entities.find(e => e.type === 'turret' && Math.hypot(e.x - out.x, e.y - out.y) < 40);
    o['Instant Build outside coverage: waits for the delivery'] = !!ot && ot.underConstruction && !!ot.matJob;
    const fin = stepUntil(() => !ot.underConstruction, 150);
    o['…and is complete the moment the materials arrive'] = fin && !ot.matJob;
    g.setCheat('instantBuild', false);
`);

// ---------------------------------------------------------------------------------------------- 11. infinite map
// V14 (guidebook update): Infinite Map Mode was removed from the game — this suite's infinite-mode scenario is gone (tests/v14-3.mjs checks the removal).
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V13 resource storage checks passed');
process.exit(failed ? 1 : 0);
