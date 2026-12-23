// V13 bomber payload verification ("DEADZONE V13 UPDATE: BOMBER PAYLOAD CUSTOMIZATION, ALTITUDE SYSTEM, NEW BOMBS &
// HAVOC SHIELD FIXES" — still V13): payload table, the Airbase payload manager (per-Airbase storage, unload / load in
// game time, purchases, no duplication, no bypass), Airbase-only rearming, Default volleys, Napalm fire zones, Carpet
// runs at 16,000 m with the rotatable rectangle, the Atomic Bomb (confirmation, blast, safe altitude, radiation), Auto
// Drop, altitude (climb, vision, zombie detection, own-blast exposure), commands (Drop Bomb, Target Location, Shift
// queue, Stop, Q), the dismantle confirmation, the Bulwark's handheld shield, saves and old saves.
//   run:  node tests/v13-4.mjs      (after npm run build; part of npm test)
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
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        const byId = (id) => g.getEntityById(id) || g.entities.find(e => e.id === id);
        const tile = (x, y) => ({ x: Math.floor(x / T) * T, y: Math.floor(y / T) * T });
        const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
        const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
        const btnByLabel = (re) => Array.from(document.querySelectorAll('#command-grid .cmd-btn')).find(b => re.test(b.textContent));
        const tip = (b) => { b.dispatchEvent(new MouseEvent('mouseenter')); const s = ['tt-title', 'tt-cost', 'tt-desc'].map(i => document.getElementById(i).textContent).join(' | '); b.dispatchEvent(new MouseEvent('mouseleave')); return s; };
        const off = (b) => b.classList.contains('disabled');
        const shown = (id) => { const e = document.getElementById(id); return !!e && e.style.display !== 'none'; };
        const openArea = (x, y, w, h) => {
            const c0 = Math.floor(x / T), r0 = Math.floor(y / T);
            for (let ring = 0; ring < 14; ring++) for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
                if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
                const c = c0 + dc, r = r0 + dr; let ok = true;
                for (let j = 0; j < h && ok; j++) for (let i = 0; i < w && ok; i++) if (!g.isTileOpen(c + i, r + j)) ok = false;
                if (!ok) continue;
                const x0 = c * T, y0 = r * T;
                if (g.entities.some(e => (e.category === 'building' || e.category === 'vehicle' || e.category === 'depot' || e.category === 'crate') && e.x > x0 - 60 && e.x < x0 + w * T + 60 && e.y > y0 - 60 && e.y < y0 + h * T + 60)) continue;
                return { c, r };
            }
            return { c: c0, r: r0 };
        };
        // a finished Airbase with a Bomber parked on runway bay 1
        const airbase = (dx = 120, dy = -260) => {
            const A = openArea(hq.x + dx, hq.y + dy, 8, 8);
            const ab = g.createBuilding('airbase', (A.c + 4) * T, (A.r + 4) * T, true); sync(); g.buildNavGrid(true);
            return ab;
        };
        const park = (ab, b) => { g.removeEntityQuiet(b); b.state = 'stored'; ab.storedPlanes.push(b); return b; };
        // an airborne Bomber at (x, y) flying east at a given altitude
        const flyer = (x, y, alt = 5000) => { const b = g.createVehicle('bomber', x, y); b.fuel = b.fuelMax = 1e9; b.angle = 0; b.altM = b.altTgt = alt; b.autoPursue = false; return b; };
        const countBombs = (fn) => { const seen = []; const orig = g.fireProjectile.bind(g); g.fireProjectile = (s, tx, ty, w, op) => { if (w === 'bomb') seen.push({ s, tx, ty, op }); return orig(s, tx, ty, w, op); }; try { fn(); } finally { g.fireProjectile = orig; } return seen; };
        const runJobs = (ab, sec) => { for (let i = 0; i < sec * 20; i++) { g.elapsedTime += 0.05; g.updateBomberPayloadJobs(ab, 0.05); } };
        g.updateHqAutoResupply = () => {};
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------- 1. definitions
await run('Section 1: version, payload table & a new Bomber', {}, `
    o['displayed version is V15 (since the V15 checklist)'] = GAME_VERSION === 'V15' && document.title.includes('V15');
    const S = BOMB_PAYLOADS.standard, N = BOMB_PAYLOADS.napalm, C = BOMB_PAYLOADS.carpet, A = BOMB_PAYLOADS.atomic;
    o['five payloads since V15: Default, Napalm, Carpet, Mine Layer, Atomic'] = BOMB_PAYLOAD_ORDER.join() === 'standard,napalm,carpet,mines,atomic';
    o['Default: 45 bombs, 3 per volley, 2 s between volleys, damage unchanged'] = S.cap === 45 && S.perAttack === 3 && S.interval === 2 && S.dmgMult === 1 && S.splash === null;
    o['Napalm: 12 bombs, 1 per 2 s, friendly fire, more expensive than Default'] = N.cap === 12 && N.perAttack === 1 && N.interval === 2 && N.ff === 'napalm' && N.scrap > S.scrap && N.fuel > S.fuel;
    o['Carpet: 7 attacks x 20 = 140 bombs at 50% damage, only at 16,000 m, Auto Drop OFF'] = C.cap === 140 && C.perAttack === 20 && C.cap / C.perAttack === 7 && C.dmgMult === 0.5 && C.altReq === 16000 && C.autoDefault === false;
    o['Atomic: 1 bomb, 5 city blocks radius, confirmation, Auto Drop OFF, extremely expensive + a Uranium Core'] = A.cap === 1 && A.splash === 5 * CITY_BLOCK_PX && CITY_BLOCK_PX === 10 * TILE_SIZE && A.confirm === true && A.autoDefault === false && A.core === 'uranium_core' && A.scrap >= 5000 && A.fuel >= 2500;   // V15: 6000 / 3000 AND a Uranium Core
    o['Auto Drop defaults: ON for Default / Napalm, OFF for Atomic / Carpet'] = S.autoDefault && N.autoDefault && !A.autoDefault && !C.autoDefault;
    o['no new resource types (prices in Scrap & Fuel only)'] = BOMB_PAYLOAD_ORDER.every(k => Object.keys(BOMB_PAYLOADS[k]).filter(f => /cost|price|ammoRes/.test(f)).length === 0 && typeof BOMB_PAYLOADS[k].scrap === 'number' && typeof BOMB_PAYLOADS[k].fuel === 'number');
    o['Bomber stats & factory loadout unchanged'] = VEHICLE_DEFS.bomber.damage === 170 && VEHICLE_DEFS.bomber.splash === 80 && LOADOUTS.bomber.ammo.bombs === 12;
    const b = flyer(hq.x + 200, hq.y - 300);
    o['a new Bomber: Default payload, 12 bombs (factory load), racks for 45, 5,000 m, Auto Drop ON'] = b.payload === 'standard' && b.ammo.bombs === 12 && b.ammoMax.bombs === 45 && g.bomberPayload(b).key === 'standard' && b.autoDrop === true && (() => { const n = g.createVehicle('bomber', hq.x, hq.y - 500); return n.altM === 5000 && n.altTgt === 5000; })();
    o['no magazine (volleys + release interval instead)'] = !b.magSize && g.magazineSpec(b) === null;
    o['the Airbase starts with empty bomb storage (no free atomics)'] = (() => { const ab = airbase(); const st = g.airbaseBombStore(ab); return BOMB_PAYLOAD_ORDER.every(k => st[k] === 0); })();
`);

// ---------------------------------------------------------------------------------------------- 2. payload manager
await run('Section 2: Airbase payload manager — switching, storage, loading time, purchases, no duplication', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const ab = airbase(); g.scrap = 100000; g.fuel = 100000;
    const b = park(ab, flyer(ab.x, ab.y - 300));
    select(ab);
    const pb = btnByLabel(/PAYLOAD 1/);
    o['the Airbase shows MANAGE PAYLOAD for its parked Bomber'] = !!pb && /Manage Bomber Payload/.test(tip(pb));
    pb.click();
    o['the payload screen opens with the 5 payloads (V15: + Mine Layer), loaded / max, storage, costs, effects & restrictions'] = shown('payload-modal') && document.querySelectorAll('#pl-body .pl-row').length === 5 &&
        /LOADED 12\\/45/.test(document.getElementById('pl-body').textContent) && /STORED HERE: 0/.test(document.getElementById('pl-body').textContent) &&
        /BUY: 140 SCRAP \\+ 90 FUEL/.test(document.getElementById('pl-body').textContent) && /EFFECT:/.test(document.getElementById('pl-body').textContent) && /RESTRICTIONS:/.test(document.getElementById('pl-body').textContent);
    // switch to napalm: the 12 default bombs are unloaded into THIS Airbase's storage, in game time
    const eq = document.querySelector('#pl-body [data-pl-act="equip"][data-key="napalm"]'); eq.click();
    o['switching starts an unload job (not instant)'] = !!b.plJob && b.plJob.kind === 'unload' && b.payload === 'standard';
    o['clicking again while busy does nothing (no bypass)'] = !g.bomberEquipPayload(ab, b, 'carpet') && !g.bomberStartLoad(ab, b, false) && b.plJob.next === 'napalm';
    runJobs(ab, 0.5);
    o['after 0.5 s the switch is still running'] = !!b.plJob && b.payload === 'standard';
    const s0 = g.scrap, f0 = g.fuel;
    runJobs(ab, BOMB_PAYLOADS.standard.unloadPer * 12 + 1);
    const st = g.airbaseBombStore(ab);
    o['unloaded bombs go to storage (no refund, none lost)'] = st.standard === 12 && b.ammo.bombs === 0 && g.scrap === s0 && g.fuel === f0;
    o['the Bomber now carries Napalm (racks 12), Auto Drop = Napalm default (ON)'] = b.payload === 'napalm' && b.ammoMax.bombs === 12 && b.autoDrop === true && !b.plJob;
    // loading napalm: bought (storage has none), paid when loading starts, 2.5 s per bomb
    const plan = g.payloadLoadPlan(ab, b, false);
    o['load plan: 12 to buy, 0 from storage'] = plan.buy === 12 && plan.fromStore === 0 && plan.scrap === 12 * 140 && plan.fuel === 12 * 90;
    const s1 = g.scrap, f1 = g.fuel;
    o['load starts'] = g.bomberStartLoad(ab, b, false) === true;
    o['purchase charged exactly once (12 x 140 Scrap / 90 Fuel)'] = s1 - g.scrap === 12 * 140 && f1 - g.fuel === 12 * 90;
    runJobs(ab, 10);
    o['loading takes game time (about 4 bombs after 10 s)'] = b.ammo.bombs >= 3 && b.ammo.bombs <= 4 && !!b.plJob;
    o['refreshing / reopening the screen does not speed it up'] = (() => { g.closePayloadManager(); g.openPayloadManager(ab.id, b.id); g.refreshPayloadModal(true); return b.ammo.bombs <= 4; })();
    // cancel mid-load: the rest goes to storage (already paid), nothing duplicated
    const aboard = b.ammo.bombs;
    g.bomberCancelJob(ab, b);
    o['stopping a load puts the remaining purchased bombs into storage'] = st.napalm === 12 - aboard && b.ammo.bombs === aboard && !b.plJob;
    o['…and "load stored only" takes them from storage for free'] = (() => { const sS = g.scrap; const ok = g.bomberStartLoad(ab, b, true); runJobs(ab, 40); return ok && b.ammo.bombs === 12 && st.napalm === 0 && g.scrap === sS; })();
    // back to Default: the 12 stored default bombs are reused before anything is bought
    g.bomberEquipPayload(ab, b, 'standard'); runJobs(ab, 20);
    o['switching back stores the napalm (12) and fits Default racks'] = b.payload === 'standard' && st.napalm === 12 && b.ammo.bombs === 0;
    const p2 = g.payloadLoadPlan(ab, b, false);
    o['Default load plan uses the 12 stored first, buys only the 33 missing'] = p2.fromStore === 12 && p2.buy === 33 && p2.scrap === 33 * AMMO_DEFS.bombs.scrap;
    const s2 = g.scrap; g.bomberStartLoad(ab, b, false); runJobs(ab, 30);
    o['…charged for 33 only, racks full, storage spent'] = s2 - g.scrap === 33 * AMMO_DEFS.bombs.scrap && b.ammo.bombs === 45 && st.standard === 0;
    // the total number of bombs is conserved through every switch (never duplicated)
    o['bomb conservation: aboard + stored = loaded + bought'] = b.ammo.bombs + st.standard + st.napalm + st.carpet + st.atomic === 45 + 12;
    // each Airbase has its own storage
    const ab2 = airbase(-600, -200);
    o['a second Airbase has its own (empty) storage'] = g.airbaseBombStore(ab2).napalm === 0 && g.airbaseBombStore(ab).napalm === 12 && ab2.bombStore !== ab.bombStore;
    // atomic: extremely expensive, very slow, refused without the money
    g.bomberEquipPayload(ab, b, 'atomic'); runJobs(ab, 30);
    o['Atomic: racks for one bomb'] = b.payload === 'atomic' && b.ammoMax.bombs === 1 && b.autoDrop === false;
    // V15: an atomic bomb takes one Uranium Core from HQ storage on top of its Scrap / Oil price
    for (const r of g.uraniumCoresInHq()) g.consumeItem(r);
    o['an atomic bomb cannot be loaded without a Uranium Core in HQ storage'] = g.bomberStartLoad(ab, b, false) === false && b.ammo.bombs === 0 && !b.plJob;
    { const rec = g.createSpecialItem('uranium_core'); rec.state = 'hq'; g.hqItems.push(rec.id); }
    g.scrap = 100; g.fuel = 100;
    o['…nor with a core but without the resources'] = g.bomberStartLoad(ab, b, false) === false && g.uraniumCoresInHq().length === 1 && !b.plJob;
    g.scrap = 100000; g.fuel = 100000;
    const s3 = g.scrap; g.bomberStartLoad(ab, b, false);
    o['an atomic bomb costs ' + BOMB_PAYLOADS.atomic.scrap + ' Scrap and the core'] = s3 - g.scrap === BOMB_PAYLOADS.atomic.scrap && g.uraniumCoresInHq().length === 0 && !!b.plJob;
    runJobs(ab, 45);
    o['…and is still being loaded after 45 s'] = b.ammo.bombs === 0 && !!b.plJob;
    runJobs(ab, 50);
    o['…loaded after ' + BOMB_PAYLOADS.atomic.loadPer + ' s'] = b.ammo.bombs === 1 && !b.plJob;
    // automatic Airbase service never rearms a special payload; deploying mid-load keeps the rest in storage
    o['the Airbase service never rearms special payloads'] = !('bombs' in g.aircraftServiceNeeds(Object.assign({}, b, { ammo: { bombs: 0 } })));
    g.bomberEquipPayload(ab, b, 'carpet'); runJobs(ab, 200);
    g.bomberStartLoad(ab, b, false); runJobs(ab, 2);
    const loaded = b.ammo.bombs, pending = b.plJob ? b.plJob.left : 0;
    g.deployStoredAircraft(ab, true, ab.storedPlanes.indexOf(b));
    o['deploying mid-load: bombs aboard stay, the rest go to storage'] = b.ammo.bombs === loaded && st.carpet === pending && !b.plJob && g.entities.includes(b);
    o['in flight the payload cannot be changed'] = g.bomberEquipPayload(ab, b, 'standard') === false && g.bomberStartLoad(ab, b, true) === false;
    o['a deployed Bomber climbs from the runway to 5,000 m'] = b.altM === BOMBER_ALT.min && b.altTgt === BOMBER_ALT.start;
    o['the payload screen closed when the Bomber left'] = !shown('payload-modal') && !g.payloadOpen;
`);

// ---------------------------------------------------------------------------------------------- 3. rearming rules
await run('Section 3: bombs come only from Airbases', {}, `
    clearAll(); g.surgeTimer = 1e9; g.scrap = 100000; g.fuel = 100000;
    const b = flyer(hq.x + 200, hq.y - 200); b.ammo.bombs = 0;
    o['supply vehicles see no bomb need on a Bomber'] = !('bombs' in g.supplyNeeds(b, false));
    const sv = g.createVehicle('supplytruck', hq.x + 200, hq.y - 160);
    if (sv.inventory) sv.inventory.bombs = 50;
    const sum = {}; g.resupplyEntity(sv, b, sum, false);
    o['a supply vehicle hands over no bombs'] = b.ammo.bombs === 0 && !(sum.bombs > 0);
    // the Default payload is still rearmed by the Airbase service (stored bombs first)
    const ab = airbase(); const p = park(ab, flyer(ab.x, ab.y - 300)); p.ammo.bombs = 0;
    g.airbaseBombStore(ab).standard = 10;
    const s0 = g.scrap;
    for (let i = 0; i < 200; i++) { g.frameStamp++; ab._svcT = 0; g.updateAirbaseService(ab, AIRBASE_SERVICE.tick); }
    o['Airbase service rearms Default bombs: stored ones first (free), the rest bought'] = p.ammo.bombs === 45 && g.airbaseBombStore(ab).standard === 0;
    o['…only the 35 missing bombs are paid'] = Math.abs((s0 - g.scrap) - (35 * AMMO_DEFS.bombs.scrap + (p.maxHp - p.hp) * 0)) <= 1;
`);

// ---------------------------------------------------------------------------------------------- 4. altitude
await run('Section 4: altitude — climb, limits, vision, zombie detection, own-blast exposure', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const b = flyer(hq.x + 300, hq.y - 400);
    select(b);
    o['RAISE / LOWER ALTITUDE buttons on a flying Bomber'] = !!btnByLabel(/RAISE ALT/) && !!btnByLabel(/LOWER ALT/) && /1,000m/.test(tip(btnByLabel(/RAISE ALT/)));
    btnByLabel(/RAISE ALT/).click();
    o['raise = target +1,000 m'] = b.altTgt === 6000 && b.altM === 5000;
    step(1);
    o['the climb is smooth (not instant)'] = b.altM > 5000 && b.altM < 6000;
    step(4);
    o['…and reaches the target'] = b.altM === 6000;
    g.setBomberAltitude([b], 99000);
    o['max 16,000 m'] = b.altTgt === 16000;
    g.setBomberAltitude([b], -99000);
    o['min 2,000 m'] = b.altTgt === 2000;
    const vis = (a) => { b.altM = a; return g.entityVision(b); };
    // V13 (resource storage): above 5,000 m the vision now shrinks smoothly to about one tile (32 px) at 16,000 m
    o['vision: full at 5,000 m, V x (16000 - A) / 11000 below it, smooth from 5,000 m to 16,000 m'] = Math.abs(vis(5000) - b.vision) < 0.01 && Math.abs(vis(10500) - (32 + (b.vision - 32) * 0.5)) < 0.01 && Math.abs(vis(2000) - b.vision * 14000 / 11000) < 0.01 && vis(8000) < vis(7000) && vis(7000) < vis(6000);
    o['about 32 px of ground vision at 16,000 m'] = vis(16000) === BOMBER_ALT.minVision && BOMBER_ALT.minVision === 32;
    // detection
    const sp = g.createZombie('spitter', b.x + 60, b.y + 40, false); sync();
    b.altM = 5000; const seen5 = g.findNearestHostile(sp, 400, true) === b;
    b.altM = 6500; const seen65 = g.findNearestHostile(sp, 400, true) === b;
    o['the infected detect a Bomber at 5,000 m but not above 6,000 m'] = seen5 && !seen65;
    sp.targetId = b.id; b.altM = 7000; g.updateZombie(sp, 0.05);
    o['a spitter already targeting it loses it once it climbs above 6,000 m'] = sp.targetId !== b.id;
    // exposure to its own blast
    o['own-blast exposure: none at 3,500 m and above, grows below'] = g.bomberExposure(5000) === 0 && g.bomberExposure(3500) === 0 && g.bomberExposure(2000) > g.bomberExposure(3000) && g.bomberExposure(3000) > 0;
    const hit = (alt) => { b.altM = b.altTgt = alt; b.hp = b.maxHp; g.onPayloadImpact({ x: b.x, y: b.y, payload: 'standard', splash: 80, damage: 170, bomberId: b.id }); return b.maxHp - b.hp; };
    o['a low Bomber is hurt by its own bombs, a high one is not'] = hit(2000) > 0 && hit(6000) === 0;
    b.altM = 3000; b.altTgt = 3000; g.updateSelectionUI(); g.refreshLiveStatus();
    const card = document.getElementById('selection-panel').textContent;
    o['the compact card shows payload, loaded / max, altitude and Auto Drop'] = /GP BOMBS 12\\/45/.test(card) && /ALT 3,000m/.test(card) && /AUTO DROP ON/.test(card);
    o['DETAILS adds vision, detection and exposure'] = /GROUND VISION/.test(card) && /SPITTERS CAN DETECT IT/.test(card) && /ITS OWN BLASTS HIT IT/.test(card);
`);

// ---------------------------------------------------------------------------------------------- 5. default volleys & auto drop
await run('Section 5: Default volleys, Auto Drop, Drop Bomb', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const b = flyer(hq.x + 300, hq.y - 400); b.ammo.bombs = 8;
    let seen = countBombs(() => { g.startBomberVolley(b, b.x + 100, b.y, { ang: 0, manual: true }); step(0.6); });
    o['a volley releases 3 bombs'] = seen.length === 3 && b.ammo.bombs === 5;
    o['…each at the unchanged Default damage'] = seen.every(s => s.op.extra.damage === b.damage && s.op.extra.splash === 80);
    o['2 s between volleys'] = b.cooldown > 1.2 && g.bomberReleaseBlock(b) !== '' && (() => { step(1.9); return g.bomberReleaseBlock(b) === ''; })();
    b.ammo.bombs = 2;
    seen = countBombs(() => { g.startBomberVolley(b, b.x + 100, b.y, { ang: 0, manual: true }); step(0.6); });
    o['a partial final volley releases what is left (2)'] = seen.length === 2 && b.ammo.bombs === 0;
    o['an empty Bomber releases nothing (never creates a bomb)'] = !g.startBomberVolley(b, b.x, b.y, {}) && countBombs(() => step(1)).length === 0;
    // Auto Drop OFF: no automatic release even with an enemy right below
    b.ammo.bombs = 45; b.autoDrop = false; b.state = 'idle'; b.orbit = { x: b.x, y: b.y };
    // (test fix: the brute stands ON the Bomber's orbit ring and holds still — it used to walk off toward the HQ, so whether
    // the orbit ever passed within the 85 px bomb range was chance: ~1 run in 4 failed, before the New Jersey update too)
    const z = g.createZombie('brute', b.x, b.y + 196, false); z.hp = z.maxHp = 1e6; z.speed = 0; sync(); g.updateFogOfWar();
    seen = countBombs(() => step(8));
    o['Auto Drop OFF: no automatic bombing'] = seen.length === 0;
    b.autoDrop = true;
    seen = countBombs(() => step(30));
    o['Auto Drop ON: bombs whatever it engages'] = seen.length >= 3 || ('bombs ' + seen.length + ' z ' + Math.round(z.x - b.orbit.x) + ',' + Math.round(z.y - b.orbit.y) + ' st ' + b.state + ' hp ' + Math.round(z.hp) + ' rm ' + !!z._removed + ' blk ' + g.bomberReleaseBlock(b) + ' ammo ' + b.ammo.bombs);
    select(b);
    const ad = btnByLabel(/AUTO DROP/);
    ad.click();
    o['the AUTO DROP button toggles it'] = b.autoDrop === false && /AUTO DROP: OFF/.test(btnByLabel(/AUTO DROP/).textContent);
    step(3);
    seen = countBombs(() => { btnByLabel(/DROP BOMB/).click(); step(0.6); });
    o['DROP BOMB releases one attack (3 bombs)'] = seen.length === 3;
    o['Auto Drop never bypasses the altitude rule (carpet at 5,000 m)'] = (() => { b.payload = 'carpet'; g.initBomber(b); b.ammo.bombs = 140; b.autoDrop = true; b.cooldown = 0; b.volley = null; const r = g.bomberTryFire(b, z.x, z.y); b.payload = 'standard'; g.initBomber(b); return r === false; })();
`);

// ---------------------------------------------------------------------------------------------- 6. napalm
await run('Section 6: Napalm — fire zone for 60 s, burning, friendly fire, no stacking', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const x = hq.x + 260, y = hq.y - 360;
    const z = g.createZombie('walker', x + 10, y, false); z.hp = z.maxHp = 1e6;
    const rf = g.createUnit('rifleman', x - 20, y + 10); rf.hp = rf.maxHp = 1e6; rf.state = 'hold'; sync();
    g.spawnNapalmZone(x, y);
    o['a napalm impact leaves a fire zone lasting 60 s'] = g.fireZones.length === 1 && g.fireZones[0].t === NAPALM.dur && NAPALM.dur === 60;
    step(5);
    const dz = 1e6 - z.hp, dr = 1e6 - rf.hp;
    o['the infected in it burn (damage over time + ignited)'] = dz > 0 && (z.burnT > 0 || g.burning.includes(z.id));
    o['friendly troops in it are hurt too (friendly fire)'] = dr > 0;
    // a second overlapping fire never doubles the damage
    g.removeEntityQuiet(z); sync();   // only the fire touches the soldier from here on
    rf.hp = 1e6; rf.holdPosition = true;
    const base = (() => { const h0 = rf.hp; step(4); return h0 - rf.hp; })();
    g.spawnNapalmZone(x + 5, y + 5);
    const both = (() => { const h0 = rf.hp; step(4); return h0 - rf.hp; })();
    o['overlapping fires do not stack (same damage with 2 zones)'] = g.fireZones.length === 2 && Math.abs(both - base) <= 1;
    o['aircraft are above the fire'] = (() => { const h = g.createVehicle('blackhawk', x, y); h.hp = h.maxHp; h.isAir = true; h.landed = false; sync(); step(2); return h.hp === h.maxHp; })();
    step(70);
    o['the fire burns out after 60 s'] = g.fireZones.length === 0;
    // a real napalm bomb from a Bomber
    const b = flyer(x - 200, y); b.payload = 'napalm'; g.initBomber(b); b.ammo.bombs = 12;
    const seen = countBombs(() => { g.startBomberVolley(b, x, y, { ang: 0, manual: true }); step(4); });
    o['a Napalm release is one bomb (80% damage, 90 px blast, napalm sprite)'] = seen.length === 1 && seen[0].op.extra.payload === 'napalm' && seen[0].op.extra.damage === Math.round(b.damage * 0.8) && !!SpriteBank.bomb_napalm;
    o['…which leaves a fire zone where it lands'] = g.fireZones.length === 1 && Math.hypot(g.fireZones[0].x - x, g.fireZones[0].y - y) < 40;
`);

// ---------------------------------------------------------------------------------------------- 7. carpet
await run('Section 7: Carpet bombing — 16,000 m, rotatable rectangle, 20 bombs per attack', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const b = flyer(hq.x - 300, hq.y - 700, 5000); b.payload = 'carpet'; g.initBomber(b); b.ammo.bombs = 140;
    o['Auto Drop is OFF for carpet'] = (() => { const ab = airbase(); const p = park(ab, flyer(ab.x, ab.y - 300)); g.bomberEquipPayload(ab, p, 'carpet'); runJobs(ab, 20); return p.payload === 'carpet' && p.autoDrop === false; })();
    select(b);
    o['below 16,000 m the carpet run is refused'] = g.bomberReleaseBlock(b) !== '' && (() => { g.startBomberTargeting([b]); return g.targetingMode !== 'bomb_carpet'; })();
    b.altM = b.altTgt = 16000;
    g.startBomberTargeting([b]);
    o['at 16,000 m TARGET LOCATION shows the carpet rectangle'] = g.targetingMode === 'bomb_carpet';
    o['hold R rotates it'] = (() => { g.mouseWorld = { x: hq.x + 200, y: hq.y - 300 }; const k = g.rotationKind(); const ok = g.beginRotation(); g.applyRotationAngle('carpet', 1.2); g.endRotation(); return k === 'carpet' && ok && Math.abs(g._carpetAngle - 1.2) < 1e-9; })();
    const tx = hq.x + 200, ty = hq.y - 300;
    g.confirmBomberTarget(tx, ty, false);
    o['confirming issues the run along the rotated axis'] = b.state === 'bombrun' && b.bombRun && Math.abs(b.bombRun.ang - 1.2) < 1e-9 && b.bombRun.payload === 'carpet';
    const seen = countBombs(() => { for (let i = 0; i < 60 * 20 && b.ammo.bombs > 120; i++) g.updateSimulation(0.05); step(2); });
    o['one attack = 20 bombs (140 -> 120)'] = seen.length === 20 && b.ammo.bombs === 120;
    o['each carpet bomb does 50% of a Default bomb'] = seen.every(s => s.op.extra.damage === Math.round(b.damage * 0.5));
    // the impacts cover the rotated rectangle
    const ca = Math.cos(1.2), sa = Math.sin(1.2), R = BOMB_PAYLOADS.carpet.rect;
    const inRect = seen.filter(s => { const dx = s.tx - tx, dy = s.ty - ty; return Math.abs(dx * ca + dy * sa) <= R.len / 2 + 20 && Math.abs(-dx * sa + dy * ca) <= R.wid / 2 + 20; }).length;
    o['the 20 aim points lie inside the rotated rectangle'] = inRect === 20;
    o['…after the run the Bomber is free again'] = b.state !== 'bombrun';
    o['descending aborts a carpet run (no release below 16,000 m)'] = (() => { g._bombUnitIds = [b.id]; g.targetingMode = 'bomb_carpet'; g.confirmBomberTarget(tx, ty, false); b.altM = b.altTgt = 9000; const n = countBombs(() => step(20)).length; return n === 0 && b.ammo.bombs === 120; })();
`);

// ---------------------------------------------------------------------------------------------- 8. atomic
await run('Section 8: Atomic Bomb — confirmation, warnings, blast, safe altitude, radiation', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const b = flyer(hq.x + 400, hq.y - 600, 8000); b.payload = 'atomic'; b.autoDrop = BOMB_PAYLOADS.atomic.autoDefault; g.initBomber(b); b.ammo.bombs = 1;
    select(b);
    o['Auto Drop OFF for atomic; arming it asks for confirmation'] = b.autoDrop === false && (() => { g.toggleBomberAutoDrop([b]); const open = !!g.confirmOpen; g.cancelActiveAction(); return open && b.autoDrop === false && !g.confirmOpen; })();
    // DROP BOMB -> confirm dialog with the warning (below 10,000 m)
    g.commandDropBomb([b]);
    const body = document.getElementById('confirm-body').textContent, title = document.getElementById('confirm-title').textContent;
    o['DROP BOMB asks "Confirm Atomic Strike?"'] = shown('confirm-modal') && /CONFIRM ATOMIC STRIKE\\?/i.test(title);
    o['…with the low-altitude warning text'] = body.includes('WARNING: Atomic release below 10,000m may destroy the Bomber.') || body.includes('WARNING: Atomic release below 10,000m may destroy the Bomber');
    o['…and the effects (destruction, friendly fire, radiation)'] = /FRIENDLY FIRE/.test(body) && /RADIATION/.test(body) && /5 city blocks/.test(body);
    const n0 = countBombs(() => { document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', key: 'x' })); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q' })); step(1); }).length;
    o['Q cancels (no release, other hotkeys blocked while open)'] = n0 === 0 && !g.confirmOpen && b.ammo.bombs === 1 && g.entities.includes(b);
    // TARGET LOCATION -> confirmation too
    g.startBomberTargeting([b]); g.confirmBomberTarget(b.x + 50, b.y, false);
    o['TARGET LOCATION also needs the confirmation'] = !!g.confirmOpen && b.state !== 'bombrun';
    g.cancelActiveAction();
    o['an order without confirmation is refused'] = g.applyBombOrder(b, { kind: 'bombloc', x: b.x, y: b.y, payload: 'atomic' }) === false;
    // the blast
    const X = hq.x + 2400, Y = hq.y - 2200;
    const zs = []; for (let i = 0; i < 12; i++) zs.push(g.createZombie('brute', X - 700 + i * 120, Y + (i % 3) * 200, false));
    const rf = g.createUnit('rifleman', X + 600, Y - 300);
    const far = g.createUnit('rifleman', X + 2100, Y);
    const hi = flyer(X + 300, Y, 12000), lo = flyer(X - 300, Y, 8000);
    sync();
    const cityB = g.cityBuildings ? g.cityBuildings.filter(cb => Math.hypot(cb.x + (cb.w || 0) / 2 - X, cb.y + (cb.h || 0) / 2 - Y) < 1000).length : 0;
    const dmg0 = Object.keys(g.structDamage || {}).length;
    g.detonateAtomic(X, Y, BOMB_PAYLOADS.atomic.splash, hi.id);
    step(4);
    o['every infected within 5 city blocks is destroyed'] = zs.every(z => !g.entities.includes(z));
    o['friendly troops inside are killed too'] = !g.entities.includes(rf);
    o['outside the radius nothing happens'] = g.entities.includes(far) && far.hp === far.maxHp;
    o['a Bomber at 12,000 m survives, one at 8,000 m is destroyed'] = g.entities.includes(hi) && !g.entities.includes(lo);
    o['city buildings take catastrophic damage'] = cityB === 0 || Object.keys(g.structDamage || {}).length > dmg0;
    o['a 5-minute radiation zone is left'] = g.radZones.length === 1 && Math.abs(g.radZones[0].t - (RADIATION.dur - 4)) < 1;
    o['the mushroom cloud renders'] = (() => { g.panCameraToWorld && g.panCameraToWorld(X, Y); g.render(); return g.atomicBlasts.length === 1; })();
    // radiation buffs zombies inside without stacking
    const rz = g.createZombie('walker', X + 50, Y + 50, false); rz.hp = rz.maxHp = 1e5; sync(); step(1);
    o['infected inside the zone are irradiated'] = g.zombieIrradiated(rz) && rz.radUntil > g.elapsedTime;
    const sp0 = rz.speed, d0 = rz.damage; g.updateZombie(rz, 0.05);
    o['…their stored stats are never changed permanently'] = rz.speed === sp0 && rz.damage === d0;
    const h0 = rz.hp; g.damageEntity(rz, 100, 'player');
    o['…they take less damage (x0.85)'] = Math.abs((h0 - rz.hp) - 85) < 0.01;
    g.radZones.push(Object.assign({}, g.radZones[0])); const ru = rz.radUntil; step(1);
    o['…and two zones never stack (same timer)'] = Math.abs(rz.radUntil - (ru + 1)) < 0.6;
    step(RADIATION.dur + 10);
    o['radiation fades after 5 minutes'] = g.radZones.length === 0;
`);

// ---------------------------------------------------------------------------------------------- 9. commands
await run('Section 9: Target Location, Shift queue, Stop, Q, manual priority', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const b = flyer(hq.x - 200, hq.y - 600); b.ammo.bombs = 45;
    select(b);
    const tl = btnByLabel(/TARGET LOC/);
    o['TARGET LOCATION / DROP BOMB / AUTO DROP buttons have pixel icons, no Q / WASD hotkeys'] = !!tl && !!btnByLabel(/DROP BOMB/) && !!btnByLabel(/AUTO DROP/) &&
        Array.from(document.querySelectorAll('#command-grid .cmd-btn')).every(x => !'WASDQ'.includes(x.dataset.hotkey || '-')) && !!tl.querySelector('img');
    tl.click();
    o['TARGET LOCATION enters targeting'] = g.targetingMode === 'bomb_loc';
    g.cancelActiveAction();
    o['Q cancels the targeting (selection kept)'] = !g.targetingMode && g.selectedIds.has(b.id) && !g._bombUnitIds;
    g.startBomberTargeting([b]); g.executeTargetingClick(hq.x + 300, hq.y - 500, false);
    o['a click issues the mission'] = b.state === 'bombrun' && b.bombRun && b.bombRun.x === hq.x + 300;
    g.startBomberTargeting([b]); g.executeTargetingClick(hq.x + 600, hq.y - 300, true);
    o['Shift queues a second mission'] = b.orders.length === 1 && b.orders[0].kind === 'bombloc';
    o['a mission has priority over Auto Drop'] = g.bomberTryFire(b, b.x, b.y) === false;
    const seen = countBombs(() => { for (let i = 0; i < 40 * 20 && (b.state === 'bombrun' || b.orders.length); i++) g.updateSimulation(0.05); step(1); });
    o['both missions are flown (2 attacks)'] = seen.length === 6 && b.ammo.bombs === 39;
    o['the bombs were aimed at the marked points'] = seen.slice(0, 3).every(s => Math.hypot(s.tx - (hq.x + 300), s.ty - (hq.y - 500)) < 80) && seen.slice(3).every(s => Math.hypot(s.tx - (hq.x + 600), s.ty - (hq.y - 300)) < 80);
    g.startBomberTargeting([b]); g.executeTargetingClick(hq.x - 900, hq.y - 900, false);
    g.stopUnit(b);
    o['STOP aborts the mission'] = b.state === 'idle' && !b.bombRun && !b.volley && b.orders.length === 0;
    const n = countBombs(() => step(10)).length;
    o['…and nothing is released afterwards on that mission'] = b.ammo.bombs >= 39 - n && !b.bombRun;
    // hotkeys go through the grid (E raise, B drop) — clearing every infected counted as a victory, which stops hotkeys
    g.gameOver = false; select(b); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', key: 'e' }));
    o['hotkey E raises the altitude'] = b.altTgt === 6000;
`);

// ---------------------------------------------------------------------------------------------- 10. dismantle
await run('Section 10: dismantle confirmation', {}, `
    clearAll();
    o['setting "Confirm Building Dismantling" is ON by default'] = DEFAULT_SETTINGS.confirmDismantle === true && g.settings.confirmDismantle === true && !!document.getElementById('set-confirmdismantle');
    const a = tile(hq.x - 240, hq.y + 220); const t1 = g.createBuilding('turret', a.x + 16, a.y + 16, true);
    const c = tile(hq.x + 240, hq.y + 220); const t2 = g.createBuilding('turret', c.x + 16, c.y + 16, true); sync();
    select(t1);
    const s0 = g.scrap;
    btn('X').click();
    o['DISMANTLE asks "Dismantle this building?"'] = shown('confirm-modal') && /Dismantle this building\\?/.test(document.getElementById('confirm-title').textContent) && g.entities.includes(t1);
    const labels = Array.from(document.querySelectorAll('#confirm-btns button')).map(x => x.textContent);
    o['…with DISMANTLE / CANCEL / DON\\'T ASK AGAIN'] = labels.join('|') === "DISMANTLE|CANCEL|DON'T ASK AGAIN";
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q' }));
    o['Q cancels — it never dismantles'] = !g.confirmOpen && g.entities.includes(t1) && g.scrap === s0;
    btn('X').click();
    document.querySelectorAll('#confirm-btns button')[1].click();
    o['CANCEL keeps the building'] = g.entities.includes(t1) && !g.confirmOpen;
    // bound to the exact building captured at request time
    btn('X').click();
    const tok = g.confirmOpen.token;
    select(t2);
    const dbtn = document.querySelectorAll('#confirm-btns button')[0];
    dbtn.click();
    // V13 fix: confirming MARKS the structure — engineers take it down on site (tests/v13-6.mjs)
    o['the dialog dismantles the building it was opened for (not the new selection)'] = !!t1.dismantle && g.entities.includes(t1) && !t2.dismantle;
    const s1 = g.scrap; t1.dismantle.p = 0.5;
    o['no double dismantle (a second press does nothing)'] = g.pressConfirmButton(tok, 0) === false && g.scrap === s1 && (() => { g.dismantleSelectedBuildings([t1.id]); return g.scrap === s1 && t1.dismantle.p === 0.5; })();
    // don't ask again
    select(t2); btn('X').click();
    document.querySelectorAll('#confirm-btns button')[2].click();
    o["DON'T ASK AGAIN dismantles and turns the setting off (saved)"] = !!t2.dismantle && g.settings.confirmDismantle === false && JSON.parse(localStorage.getItem('deadzone_settings') || '{}').confirmDismantle === false && document.getElementById('set-confirmdismantle').checked === false;
    const e = tile(hq.x - 240, hq.y - 220); const t3 = g.createBuilding('turret', e.x + 16, e.y + 16, true); sync();
    select(t3); btn('X').click();
    o['with the setting off, DISMANTLE acts at once'] = !!t3.dismantle && !g.confirmOpen;
`);

// ---------------------------------------------------------------------------------------------- 11. bulwark
await run('Section 11: HAVOC Bulwark handheld shield (500 HP, frontal only, separate from belt & HP)', {}, `
    g.scrap = 99999; g.fuel = 99999;
    const a = tile(hq.x - 260, hq.y - 260); g.createBuilding('armory', a.x + 16, a.y + 16, true);
    const bb = tile(hq.x + 200, hq.y - 260); const bhq = g.createBuilding('battalionhq', bb.x + 16, bb.y + 16, true);
    sync(); g.updateFogOfWar(); g.buyTech('havoc');
    if (!g.havocCoresInHq().length) g.returnHavocCore();
    g.setCheat('instantProduction', true); g.setCheat('infinitePop', true); g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion'); g.setCheat('instantProduction', false); g.setCheat('infinitePop', false);
    sync(); clearAll();
    const bw = g.havocMarines().find(u => u.havoc === 'bulwark');
    o['the Bulwark has 500 HP, a 200 HP belt AND a 500 HP handheld shield'] = bw.maxHp === 500 && g.havocShield(bw) === 200 && g.havocHandShield(bw) === 500 && HAVOC.handShield.max === 500;
    o['other roles have no handheld shield'] = g.havocMarines().filter(u => u.havoc !== 'bulwark').every(u => g.havocHandShield(u) === 0 && u.hshield === undefined);
    bw.angle = 0;
    const hit = (fromX, dmg) => { g._hitFrom = { x: bw.x + fromX, y: bw.y }; g.damageEntity(bw, dmg, 'zombie'); g._hitFrom = null; };
    hit(100, 100);
    o['a frontal hit goes into the handheld shield only'] = Math.abs(g.havocHandShield(bw) - 400) < 0.01 && Math.abs(g.havocShield(bw) - 200) < 0.01 && bw.hp === 500;
    hit(-100, 100);
    o['a hit from behind skips it (belt takes it)'] = Math.abs(g.havocHandShield(bw) - 400) < 0.01 && Math.abs(g.havocShield(bw) - 100) < 0.01 && bw.hp === 500;
    bw.hshield = 50; bw.hshieldAt = bw.hshieldHitAt = g.elapsedTime;
    bw.shield = 200; bw.shieldAt = g.elapsedTime; bw.shieldHitAt = g.elapsedTime - 100;
    hit(100, 120);
    o['overflow: shield 50 -> 0, the remaining 70 hits the belt (never overwritten)'] = g.havocHandShield(bw) === 0 && Math.abs(g.havocShield(bw) - 130) < 0.01 && bw.hp === 500;
    o['a broken shield gives no frontal protection'] = (() => { bw.shield = 0; bw.shieldAt = bw.shieldHitAt = g.elapsedTime; const h = bw.hp; hit(100, 40); return h - bw.hp === 40; })();
    g.elapsedTime += 4;
    o['it waits 5 s after a hit…'] = g.havocHandShield(bw) === 0;
    g.elapsedTime += 3;
    o['…then regenerates (25 HP/s)'] = Math.abs(g.havocHandShield(bw) - 2 * HAVOC.handShield.regen) < 0.6;
    select(bw); g.refreshLiveStatus();
    const card = document.getElementById('selection-panel').textContent;
    o['the compact card shows HP / BELT / SHIELD'] = /BELT: \\d+\\/200/.test(card) && /SHIELD: \\d+\\/500/.test(card);
    // packed into the box; re-equipping never refills it
    bw.hshield = 123; bw.hshieldAt = g.elapsedTime; bw.hshieldHitAt = g.elapsedTime;
    const recId = bw.havocBoxId;
    g.havocRemove(bw);
    const rec = g.getItem(recId);
    o['REMOVE HAVOC packs the handheld shield into the box'] = rec && rec.pkg && Math.abs(rec.pkg.hshield - 123) < 0.2 && rec.pkg.hdelayLeft > 0;
    o['the box status lists it'] = /HAND SHIELD 123\\/500/.test(g.havocBoxStatus(rec));
    // the same soldier picks the box up again (carried) and puts it back on
    const u2 = bw;
    g.entities.filter(e => e.category === 'item' && e.itemId === rec.id).forEach(e => g.removeEntityQuiet(e));
    rec.state = 'carried'; rec.holderId = u2.id; rec.entId = null; if (!u2.itemIds.includes(rec.id)) u2.itemIds.push(rec.id);
    g.setCheat('infinitePop', true);
    g.equipItem(u2, rec.id);
    o['re-equipping restores the same value (not refilled)'] = u2.havoc === 'bulwark' && Math.abs(g.havocHandShield(u2) - 123) < 0.5;
    o['save / load keeps it'] = (() => { const id = u2.id; saveLoad(); const u3 = byId(id); return u3 && Math.abs(g.havocHandShield(u3) - 123) < 1; })();
    o['an older save without the field gets a full handheld shield once'] = (() => { const u3 = g.havocMarines().find(u => u.havoc === 'bulwark'); delete u3.hshield; delete u3.hshieldAt; delete u3.hshieldHitAt; saveLoad(); const u4 = g.havocMarines().find(u => u.havoc === 'bulwark'); return g.havocHandShield(u4) === 500; })();
`);

// ---------------------------------------------------------------------------------------------- 12. saves
await run('Section 12: saves keep every new state; old saves get the defaults', {}, `
    clearAll(); g.surgeTimer = 1e9; g.scrap = 100000; g.fuel = 100000;
    const ab = airbase(); const p = park(ab, flyer(ab.x, ab.y - 300));
    g.airbaseBombStore(ab).napalm = 5; g.airbaseBombStore(ab).atomic = 1;
    g.bomberEquipPayload(ab, p, 'napalm'); runJobs(ab, 20); g.bomberStartLoad(ab, p, true); runJobs(ab, 3);
    const pjob = p.plJob && p.plJob.left;
    const b = flyer(hq.x + 300, hq.y - 500, 9000); b.payload = 'carpet'; g.initBomber(b); b.ammo.bombs = 100; b.altTgt = 16000; b.autoDrop = true;
    g.spawnNapalmZone(hq.x + 300, hq.y - 300); g.fireZones[0].t = 33;
    g.radZones.push({ x: hq.x + 2000, y: hq.y - 3000, r: 1600, t: 200 });
    // a bomb in flight
    g.startBomberVolley(b, b.x, b.y + 300, { ang: 0, manual: true });
    const inFlight = g.projectiles.filter(q => q.payload).length;
    const bid = b.id, pid = p.id, abid = ab.id;
    o['save + load succeeds'] = saveLoad();
    const b2 = byId(bid), ab2 = byId(abid), p2 = ab2.storedPlanes.find(q => q.id === pid);
    o['Bomber payload, bombs, altitude, target altitude & Auto Drop are kept'] = b2.payload === 'carpet' && b2.ammo.bombs === 100 - inFlight && Math.round(b2.altM) === 9000 && b2.altTgt === 16000 && b2.autoDrop === true;
    o['each Airbase keeps its own storage (no free atomics added)'] = ab2.bombStore.atomic === 1 && ab2.bombStore.napalm <= 5;
    o['a loading job resumes'] = !!p2.plJob && p2.plJob.left === pjob;
    o['napalm fire, radiation zone & bombs in flight are kept'] = g.fireZones.length === 1 && Math.abs(g.fireZones[0].t - 33) < 0.01 && g.radZones.length === 1 && g.projectiles.filter(q => q.payload).length === inFlight;
    o['transient UI state is not saved'] = (() => { const s = JSON.stringify(g.serializeGame()); return !s.includes('"payloadOpen"') && !s.includes('"confirmOpen"') && !s.includes('"_nukeQ"'); })();
    // an older save: no payload fields, no storage, no new arrays
    const b3 = byId(bid);
    ['payload', 'autoDrop', 'altM', 'altTgt', 'volley', 'bombRun', 'plJob'].forEach(f => delete b3[f]); b3.ammoMax.bombs = 12; b3.ammo.bombs = 7;
    delete ab2.bombStore; ab2.storedPlanes.forEach(q => { ['payload', 'autoDrop', 'altM', 'altTgt', 'plJob'].forEach(f => delete q[f]); q.ammoMax.bombs = 12; q.ammo.bombs = Math.min(q.ammo.bombs, 12); });
    g.fireZones = undefined; g.radZones = undefined; g.atomicBlasts = undefined;
    o['an old save loads'] = saveLoad();
    const b4 = byId(bid), ab4 = byId(abid);
    o['old Bombers get the Default payload with their bombs (racks for 45), 5,000 m'] = b4.payload === 'standard' && b4.ammo.bombs === 7 && b4.ammoMax.bombs === 45 && b4.altM === 5000 && b4.autoDrop === true;
    o['old Airbases get empty storage (no free atomics)'] = BOMB_PAYLOAD_ORDER.every(k => ab4.bombStore[k] === 0) && ab4.storedPlanes.every(q => q.payload === 'standard');
    o['no fires / blasts / radiation in an old save'] = Array.isArray(g.fireZones) && g.fireZones.length === 0 && g.radZones.length === 0 && g.atomicBlasts.length === 0;
    step(2);
    o['the game keeps running after the old save loads'] = g.entities.includes(b4);
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V13 BOMBER PAYLOAD CHECKS PASSED');
process.exit(failed ? 1 : 0);
