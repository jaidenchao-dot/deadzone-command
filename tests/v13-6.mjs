// V13 fixes verification ("Bug Fixes" after the resource storage update — still V13): the top-left Scrap / Fuel readout
// shows owned / total storage capacity; Command Population stays ONE base-wide pool (no storage range — a housing block
// anywhere counts for a Battalion HQ anywhere); the HAVOC Obliteration cooldown is 10 s; finished structures are
// dismantled by Combat Engineers on site over time (no more instant removal from anywhere).
//   run:  node tests/v13-6.mjs      (after npm run build; part of npm test)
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

// shared: no background income (collector harvests, bounties) — population left ON (section 2 measures it)
const NOINC = `g.updateResourceProducer = () => {}; g.depositIncome = () => ({ scrap: 0, fuel: 0 }); clearAll(); sync();
    const radio = () => document.getElementById('radio-banner').textContent;`;

// ---------------------------------------------------------------------------------------------- 1. HUD capacity
await run('Section 1: top-left Scrap / Fuel show owned / storage capacity', {}, `${NOINC}
    g.updateHUDReadouts();
    const pill = (c) => document.querySelector(c).textContent.replace(/\\s+/g, '');
    o['SCRAP reads "SCRAP: owned/capacity" (HQ store at the start)'] = pill('.res-scrap') === 'SCRAP:' + Math.floor(g.scrap) + '/' + RES_STORAGE.hq.scrap;
    o['FUEL reads "FUEL: owned/capacity"'] = pill('.res-fuel') === 'FUEL:' + Math.floor(g.fuel) + '/' + RES_STORAGE.hq.fuel;
    o['the amount span still holds only the amount (old readers keep working)'] = document.getElementById('ui-scrap').textContent === String(Math.floor(g.scrap));
    const d = depotAt(hq.x + 260, hq.y - 220); g.updateHUDReadouts();
    o['a finished depot adds its capacity'] = document.getElementById('ui-scrap-cap').textContent === '/' + (RES_STORAGE.hq.scrap + RES_STORAGE.depot.scrap) && document.getElementById('ui-fuel-cap').textContent === '/' + (RES_STORAGE.hq.fuel + RES_STORAGE.depot.fuel);
    d.tier = 1; g.resMarkDirty(); g.updateHUDReadouts();
    o['an upgraded depot counts its new capacity'] = document.getElementById('ui-scrap-cap').textContent === '/' + (RES_STORAGE.hq.scrap + STORAGE_UPGRADES[0].capScrap);
    const bp = openArea(hq.x - 300, hq.y - 220, 2, 2); const b = g.createBuilding('storage', bp.x, bp.y, false); g.startConstruction(b); sync(); g.resMarkDirty(); g.updateHUDReadouts();
    o['an unfinished depot adds nothing'] = document.getElementById('ui-scrap-cap').textContent === '/' + (RES_STORAGE.hq.scrap + STORAGE_UPGRADES[0].capScrap);
    o['resCapacity = sum of every finished node'] = g.resCapacity().scrap === g.resNet().nodes.reduce((a, e) => a + g.storageCap(e).scrap, 0);
    g.infiniteResources = true; g.updateHUDReadouts();
    o['Infinite Resources: shows ∞ without a capacity'] = document.getElementById('ui-scrap').textContent === '∞' && document.getElementById('ui-scrap-cap').textContent === '';
    g.infiniteResources = false; g.updateHUDReadouts();
    o['…and the capacity comes back when it is off'] = document.getElementById('ui-scrap-cap').textContent.startsWith('/');
    step(1); o['the readout stays correct while the game runs'] = pill('.res-scrap') === 'SCRAP:' + Math.floor(g.scrap) + '/' + g.resCapacity().scrap;
`);

// ---------------------------------------------------------------------------------------------- 2. population
await run('Section 2: Command Population is one base-wide pool (no storage range)', {}, `${NOINC}
    g.scrap = 9000; g.fuel = 3000;
    const BK = Object.keys(BATTALION_DEFS).find(k => !BATTALION_DEFS[k].requiresArmory && !BATTALION_DEFS[k].requiresHavoc && !BATTALION_DEFS[k].requiresCore), BD = BATTALION_DEFS[BK];
    const bp = openArea(hq.x + 260, hq.y + 240, 3, 3); const bhq = g.createBuilding('battalionhq', bp.x, bp.y, true); sync(); g.buildNavGrid(true); g.recalcPopulation();
    o['the Battalion HQ can pay (inside storage coverage)'] = g.resConnected(bhq) && g.canAffordAt(bhq, BD.scrap, BD.fuel);
    let guard = 0; while (g.popUsed + BD.pop <= g.popMax && guard++ < 10) { g.queueUnitProduction(bhq, BK, 'battalion'); g.recalcPopulation(); }
    const q0 = bhq.queue.length;
    o['at the command limit the battalion is refused'] = g.queueUnitProduction(bhq, BK, 'battalion') === false && bhq.queue.length === q0;
    o['…the message says population is shared base-wide (no storage range)'] = /SHARED BASE-WIDE/.test(radio()) && /NO STORAGE RANGE/.test(radio());
    select(bhq); const bb = btn(BD.hotkey);
    o['…and the button tooltip explains it'] = /population is shared by the whole base/.test(g.popLimitNote(BD.pop)) && !!bb && bb.classList.contains('disabled');
    // Barracks Housing far away from the Battalion HQ AND outside every storage network
    let hp = null;
    for (const [dx, dy] of [[-200, -1300], [300, -1500], [-600, -1100], [0, -1800], [-900, -900]]) { const p = openArea(hq.x + dx, hq.y + dy, 2, 2); if (p && !g.resNetsAt(p.x, p.y, 40).length) { hp = p; break; } }
    const max0 = g.popMax;
    const h = g.createBuilding('housing', hp.x, hp.y, true); sync(); g.buildNavGrid(true); g.recalcPopulation();
    o['a housing block outside every storage network still raises the limit'] = !g.resConnected(h) && Math.hypot(h.x - bhq.x, h.y - bhq.y) > 800 && g.popMax === max0 + g.housingPopBonus(h);
    o['the Battalion HQ can now deploy the battalion'] = g.queueUnitProduction(bhq, BK, 'battalion') === true && bhq.queue.length === q0 + 1;
    o['population never checks a range (no note once there is room)'] = g.popLimitNote(1) === '' || g.popUsed + 1 > g.popMax;
`);

// ---------------------------------------------------------------------------------------------- 3. obliteration
await run('Section 3: Obliteration cooldown', {}, `
    o['HAVOC Obliteration recharges in 10 s'] = HAVOC.oblitCooldown === 10;
    const fake = { oblitReadyAt: g.elapsedTime + 179 };
    o['…a timer from the old 180 s rule is capped at 10 s'] = Math.abs(g.havocOblitCooldown(fake) - 10) < 1e-6;
`);

// ---------------------------------------------------------------------------------------------- 4. dismantling
await run('Section 4: engineers dismantle structures on site', {}, `${NOINC}
    g.settings.confirmDismantle = false;
    const eng = engineer(); g.stopUnit(eng); eng._autoBlock = null;
    const turretAt = (x, y) => { const p = openArea(x, y, 1, 1); const t = g.createBuilding('turret', p.x, p.y, true); sync(); g.buildNavGrid(true); return t; };
    const t = turretAt(hq.x - 260, hq.y + 260);
    const s0 = tot().scrap, f0 = tot().fuel, ref = g.dismantleRefund(t);
    select(t); btn('X').click();
    o['DISMANTLE no longer removes the structure at once'] = g.entities.includes(t) && !!t.dismantle && t.dismantle.t === g.dismantleTime(t);
    o['…nothing is refunded yet'] = near(tot().scrap, s0) && near(tot().fuel, f0);
    o['…the nearest engineer is sent'] = eng.state === 'dismantle' && eng.targetId === t.id && /MARKED FOR DISMANTLING/.test(radio());
    o['…the button turns into CANCEL DISMANTLE [X]'] = /CANCEL DISMANTLE/.test(btn('X').textContent);
    o['dismantle time follows the build time (half, 2–25 s)'] = g.dismantleTime(t) === Math.max(2, BUILDING_DEFS.turret.buildTime * 0.5) && g.dismantleTime({ type: 'wall' }) === 2 && g.dismantleTime({ type: 'airbase' }) === 17.5;
    const T0 = g.elapsedTime; let sawWork = false;
    stepUntil(() => { if (eng.dismantling && t.dismantle && t.dismantle.p > 0) sawWork = true; return !g.entities.includes(t); }, 60);
    o['the engineer walks over and takes it down'] = sawWork && !g.entities.includes(t) && t._removed === true;
    o['…which takes time (≥ the dismantle time)'] = g.elapsedTime - T0 >= g.dismantleTime(t) - 1e-6;
    o['…the 60% salvage is paid when it comes down'] = near(tot().scrap, s0 + ref.scrap, 1e-6) && near(tot().fuel, f0 + ref.fuel, 1e-6);
    o['…and the engineer is free again'] = eng.state === 'idle' && !eng.dismantling;

    // cooperation: two engineers work faster (construction rate)
    const rate = (n) => { const x = turretAt(hq.x + 260, hq.y + 300); const engs = [eng]; for (let i = 1; i < n; i++) engs.push(g.createUnit('engineer', x.x - 40, x.y + 40 + i * 4)); sync();
        engs.forEach((e, i) => { e.x = x.x - 36 + i * 6; e.y = x.y + 36; });
        g.dismantleSelectedBuildings([x.id]); g.issueOrders(engs, { kind: 'dismantle', bldId: x.id }, false); step(0.5); const p0 = x.dismantle.p; step(1); const r = x.dismantle.p - p0;
        g.finishDismantle([x.id]); engs.slice(1).forEach(e => g.removeEntityQuiet(e)); sync(); return r; };
    const r1 = rate(1), r2 = rate(2);
    o['two engineers dismantle faster than one (diminishing returns)'] = r1 > 0.9 && r1 < 1.1 && near(r2 / r1, g.constructionRate(2), 0.05);

    // Stop keeps the mark and the progress; the stopped engineer is not pulled straight back
    const t2 = turretAt(hq.x - 300, hq.y - 260);
    g.dismantleSelectedBuildings([t2.id]);
    stepUntil(() => t2.dismantle.p > 0.3, 30);
    const pStop = t2.dismantle.p; g.stopUnit(eng); step(DISMANTLE.dispatch * 2 + 1);
    o['Stop: the structure stays marked, progress kept, the engineer stays stopped'] = !!t2.dismantle && near(t2.dismantle.p, pStop, 1e-9) && eng.state === 'idle' && g.entities.includes(t2);
    // engineers right-clicking a marked structure resume the work
    g.selectedIds = new Set([eng.id]); g.issueRightClickOrder && g.updateFogOfWar();
    g.issueOrders([eng], { kind: 'dismantle', bldId: t2.id }, false);
    o['an engineer order on a marked structure resumes it'] = eng.state === 'dismantle' && eng.targetId === t2.id;
    // save / load in the middle of the job
    stepUntil(() => t2.dismantle.p > pStop + 0.2, 20);
    const pSave = t2.dismantle.p, id2 = t2.id;
    o['save / load keeps the mark, progress and the engineer order'] = saveLoad() && (() => { const b = byId(id2); const e2 = engineer(); return !!b && !!b.dismantle && near(b.dismantle.p, pSave, 1e-6) && e2.state === 'dismantle' && e2.targetId === id2; })();
    o['…and the job finishes after loading'] = stepUntil(() => !byId(id2), 40);

    // CANCEL DISMANTLE
    const e3 = engineer();
    const t3 = turretAt(hq.x + 300, hq.y - 260);
    select(t3); btn('X').click(); step(1);
    btn('X').click();
    o['CANCEL DISMANTLE clears the mark and releases the engineer'] = !t3.dismantle && g.entities.includes(t3) && e3.state === 'idle' && /DISMANTLE/.test(btn('X').textContent) && !/CANCEL/.test(btn('X').textContent);
    step(DISMANTLE.dispatch * 2); o['…nobody comes back for it'] = e3.state === 'idle' && g.entities.includes(t3);

    // blueprints are still cancelled at once (nothing to take down)
    g.buildPlacementType = 'turret'; const bpP = openArea(hq.x - 120, hq.y + 330, 1, 1); g.tryPlaceBuilding(bpP.x, bpP.y, false); g.buildPlacementType = null;
    const bp = g.entities.find(e => e.type === 'turret' && e.underConstruction);
    g.dismantleSelectedBuildings([bp.id]);
    o['a blueprint is cancelled at once (refund rule unchanged)'] = !!bp && !g.entities.includes(bp);

    // the HQ can never be dismantled
    const hqNow = g.getHqEntity();   // (the save / load above replaced the entity objects)
    g.dismantleSelectedBuildings([hqNow.id]);
    o['the Command Center cannot be marked'] = !hqNow.dismantle && g.entities.includes(hqNow);

    // a marked structure keeps working until it comes down (a depot stays a storage node)
    const dp = depotAt(hq.x - 160, hq.y - 330); g.stopUnit(e3); e3.holdPosition = true;
    g.dismantleSelectedBuildings([dp.id]);
    o['a marked structure keeps working until it is down'] = !!dp.dismantle && g.isStorageNode(dp);
    e3.holdPosition = false; g.cancelDismantle([dp.id]);

    // no engineer at all: the mark waits; a new engineer is dispatched by itself
    g.entities.filter(e => e.type === 'engineer' && e.faction === 'player').forEach(e => g.removeEntityQuiet(e)); sync();
    const t4 = turretAt(hq.x + 120, hq.y + 340);
    g.dismantleSelectedBuildings([t4.id]);
    o['no engineer: marked, the radio says so'] = !!t4.dismantle && /NO COMBAT ENGINEER/.test(radio());
    step(8);
    o['…nothing happens without an engineer (no remote removal)'] = g.entities.includes(t4) && t4.dismantle.p === 0;
    const ne = g.createUnit('engineer', hq.x, hq.y + 120); sync();
    step(DISMANTLE.dispatch + 0.5);
    o['…a new idle engineer is dispatched to it'] = ne.state === 'dismantle' && ne.targetId === t4.id;
    o['…and takes it down'] = stepUntil(() => !g.entities.includes(t4), 60);

    // several wall sections are spread over the free engineers
    const ne2 = g.createUnit('engineer', hq.x + 40, hq.y + 120); sync();
    const wp = openArea(hq.x - 340, hq.y + 120, 4, 1);
    const walls = [0, 1, 2, 3].map(i => g.createBuilding('wall', Math.floor(wp.x / T) * T - 48 + i * T + 16, Math.floor(wp.y / T) * T + 16, true));
    sync(); g.rebuildWallIndex && g.rebuildWallIndex(); g.buildNavGrid(true);
    g.dismantleSelectedBuildings(walls.map(w => w.id));
    o['a row of walls is shared between the free engineers'] = ne.state === 'dismantle' && ne2.state === 'dismantle' && ne.targetId !== ne2.targetId && (ne.orders.length + ne2.orders.length) === 2;
    o['…all sections come down'] = stepUntil(() => walls.every(w => !g.entities.includes(w)), 60);

    // Instant Build cheat: structures come down at once (like blueprints go up at once)
    const t5 = turretAt(hq.x - 60, hq.y - 340);
    g.cheats.instantBuild = true; g.dismantleSelectedBuildings([t5.id]); g.cheats.instantBuild = false;
    o['Instant Build: dismantled at once'] = !g.entities.includes(t5);
    o['the simulation keeps running'] = g.running;   // (clearAll() removed every zombie, which may count as a victory)
`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll V13 fix checks passed');
process.exit(failed ? 1 : 0);
