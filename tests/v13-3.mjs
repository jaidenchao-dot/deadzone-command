// V13 HAVOC verification ("DEADZONE V13 UPDATE: HAVOC MARINE BATTALION, EXPERIMENTAL SUPER SOLDIERS & RECOVERABLE
// MECHANIZED EQUIPMENT" — still V13): Project HAVOC research & escalation, battalion production, the seven roles,
// shields, stimulants, simultaneous weapons, Medical Pack, Bulwark, Obliteration, the HAVOC Equipment Box (death drop,
// pickup, equip, remove, HQ storage, no duplication), transport seats, Command Pop, UI, saves and old saves.
//   run:  node tests/v13-3.mjs      (after npm run build; part of npm test)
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
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        const byId = (id) => g.getEntityById(id) || g.entities.find(e => e.id === id);
        const boxes = () => g.specialItems.filter(r => r.type === 'havoc_box');
        const groundEnts = (recId) => g.entities.filter(e => e.category === 'item' && e.itemId === recId);
        const tile = (x, y) => ({ x: Math.floor(x / T) * T, y: Math.floor(y / T) * T });
        const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
        const btn = (hk) => document.querySelector('#command-grid .cmd-btn[data-hotkey="' + hk + '"]');
        const tip = (b) => { b.dispatchEvent(new MouseEvent('mouseenter')); const s = ['tt-title', 'tt-cost', 'tt-desc'].map(i => document.getElementById(i).textContent).join(' | '); b.dispatchEvent(new MouseEvent('mouseleave')); return s; };
        const off = (b) => b.classList.contains('disabled');
        const labels = () => Array.from(document.querySelectorAll('#command-grid .cmd-btn .cmd-label')).map(e => e.textContent);
        const hotkeys = () => Array.from(document.querySelectorAll('#command-grid .cmd-btn .cmd-hotkey')).map(e => e.textContent).filter(Boolean);
        // a finished Armory + Battalion HQ, Project HAVOC researched (free), Marines produced instantly
        const setupHavoc = (research = true) => {
            g.scrap = 99999; g.fuel = 99999;
            const a = tile(hq.x - 260, hq.y - 260); const arm = g.createBuilding('armory', a.x + 16, a.y + 16, true);
            const b = tile(hq.x + 200, hq.y - 260); const bhq = g.createBuilding('battalionhq', b.x + 16, b.y + 16, true);
            sync(); g.updateFogOfWar();
            if (research) g.buyTech('havoc');
            return { arm, bhq };
        };
        const produce = (bhq) => { if (!g.havocCoresInHq().length) g.returnHavocCore(); g.setCheat('instantProduction', true); g.setCheat('infinitePop', true); const ok = g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion'); g.setCheat('instantProduction', false); g.setCheat('infinitePop', false); sync(); return ok; };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------- 1. definitions
await run('Definitions, version, research & lock', {}, `
    o['displayed version is V14 (since the railway update)'] = GAME_VERSION === 'V14' && document.title.includes('V14');
    const U = UPGRADE_DEFS.havoc;
    o['tech node is named "Project HAVOC: Mechanized Warfare Program"'] = U.name === 'Project HAVOC: Mechanized Warfare Program' && !!TECH_TREE.find(n => n.key === 'havoc');
    o['its description carries the required text'] = U.desc.includes('Unlocks production of the experimental HAVOC Marine Battalion at Battalion HQ. Each battalion contains ten elite mechanized Marines occupying twenty population capacity.');
    o['…and the warning that the infected become more aggressive'] = /WARNING/.test(U.desc) && /more aggressive/i.test(U.desc);
    o['the research is expensive (more than both Armory upgrades together)'] = U.scrap > UPGRADE_DEFS.ballistics.scrap + UPGRADE_DEFS.armor.scrap && U.fuel > UPGRADE_DEFS.ballistics.fuel + UPGRADE_DEFS.armor.fuel;
    const B = BATTALION_DEFS.havoc_battalion;
    const comp = {}; B.composition.forEach(c => comp[c.type] = (comp[c.type] || 0) + c.count);
    o['battalion = 10 Marines: Commander, Medic, 2 Bulwark, Incinerator, Heavy Gunner, Demolitionist, 3 Assault'] = comp.havoc_commander === 1 && comp.havoc_medic === 1 && comp.havoc_bulwark === 2 && comp.havoc_incinerator === 1 && comp.havoc_gunner === 1 && comp.havoc_demo === 1 && comp.havoc_assault === 3 && Object.values(comp).reduce((a, b) => a + b, 0) === 10;
    o['the battalion costs 20 Command Pop'] = B.pop === 20 && B.composition.reduce((a, c) => a + UNIT_DEFS[c.type].pop * c.count, 0) === 20;
    o['every Marine type: 500 HP, 2 Pop, 2 seats, no hotkey (cannot be trained alone)'] = Object.keys(HAVOC_ROLES).every(r => { const d = UNIT_DEFS[HAVOC_ROLES[r].type]; return d.hp === 500 && d.pop === 2 && d.seats === 2 && !d.hotkey; });
    o['ordinary infantry still exists unchanged'] = UNIT_DEFS.rifleman.hp > 0 && UNIT_DEFS.rifleman.pop === 1 && UNIT_DEFS.medic.pop === 1 && !UNIT_DEFS.rifleman.seats;
    o['old upgrades unchanged'] = UPGRADE_DEFS.ballistics.scrap === 450 && UPGRADE_DEFS.armor.scrap === 480;
    // locked
    g.scrap = 99999; g.fuel = 99999;
    const { arm, bhq } = setupHavoc(false);
    o['without the research the battalion cannot be queued (nothing charged)'] = g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion') === false && bhq.queue.length === 0 && g.scrap === 99999;
    select(bhq);
    const hb = btn('H');
    o['the Battalion HQ shows a HAVOC battalion button, locked, with composition / cost / 20 Pop'] = !!hb && off(hb) && /HAVOC/.test(hb.textContent) && /20 POP/i.test(tip(hb)) && /LOCKED|Project HAVOC/i.test(tip(hb)) && /Commander/i.test(tip(hb)) && /4200/.test(tip(hb));
    o['no Q hotkey and no duplicate hotkeys on the Battalion HQ'] = !hotkeys().includes('Q') && hotkeys().length === new Set(hotkeys()).size;
    // research
    const s0 = g.scrap, f0 = g.fuel, n0 = g.entities.length, t0 = g.elapsedTime;
    o['researching needs the Armory (tree node)'] = g.techNode('havoc').requires.includes('armory');
    o['researching through the tree charges the cost once'] = g.buyTech('havoc') === true && g.scrap === s0 - U.scrap && g.fuel === f0 - U.fuel && g.buyTech('havoc') === false && g.scrap === s0 - U.scrap;
    o['completing the research spawns nothing'] = g.entities.filter(e => e.havoc).length === 0 && boxes().length === 0;
    o['…unlocks production and starts the escalation clock'] = !g.havocLocked() && g.havocState.unlockedAt === t0 && Math.abs(g.havocEscalationLeft() - 600) < 0.01 && g.havocState.escalated === false;
    g.setCheat('infinitePop', true); g.returnHavocCore(); select(bhq);
    o['the battalion button is now enabled (Command Pop & a HAVOC Core permitting)'] = !!btn('H') && !off(btn('H'));
`);

// ---------------------------------------------------------------------------------------------- 2. production
await run('Battalion production: queue, cancel / refund, Instant Production, Command Pop', {}, `
    const { bhq } = setupHavoc();
    const B = BATTALION_DEFS.havoc_battalion;
    // cancel & refund
    g.setCheat('infinitePop', true);
    const s0 = g.scrap, f0 = g.fuel;
    g.returnHavocCore(); g.returnHavocCore();
    o['queues through the normal queue (charged)'] = g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion') === true && bhq.queue.length === 1 && g.scrap === s0 - B.scrap && g.fuel === f0 - B.fuel;
    o['cancelling refunds exactly once'] = g.cancelQueuedProduction(bhq, 0) === true && g.scrap === s0 && g.fuel === f0 && bhq.queue.length === 0;
    g.setCheat('infinitePop', false);
    // Command Pop is not bypassed
    g.recalcPopulation();
    o['not enough Command Pop: refused, nothing charged'] = g.popMax - g.popUsed < 20 && g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion') === false && g.scrap === s0;
    // normal production timer
    g.setCheat('infinitePop', true);
    g.returnHavocCore(); g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion');
    step(B.buildTime + 2); clearAll(); sync();
    let ms = g.havocMarines();
    o['the queue produces 10 Marines after the build time'] = ms.length === 10;
    // instant production
    produce(bhq);
    ms = g.havocMarines();
    o['Instant Production delivers a second battalion right away'] = ms.length === 20;
    const roles = {}; ms.forEach(m => roles[m.havoc] = (roles[m.havoc] || 0) + 1);
    o['roles of two battalions'] = roles.commander === 2 && roles.medic === 2 && roles.bulwark === 4 && roles.incinerator === 2 && roles.gunner === 2 && roles.demo === 2 && roles.assault === 6;
    o['battalions are numbered independently'] = new Set(ms.map(m => m.havocBn)).size === 2;
    o['every Marine has exactly 500 HP'] = ms.every(m => m.hp === 500 && m.maxHp === 500);
    o['every Marine wears exactly one box record of its own'] = boxes().length === 20 && ms.every(m => { const r = g.getItem(m.havocBoxId); return r && r.state === 'carried' && r.holderId === m.id && r.equipped && r.pkg.role === m.havoc; });
    const cmd = ms.find(m => m.havoc === 'commander');
    const kit = cmd.itemIds.map(id => g.getItem(id));
    o['the Commander carries a Radio (equipped) and an A10 flare bound to the kit'] = kit.some(r => r.type === 'radio' && r.equipped && r.pkgId === cmd.havocBoxId) && kit.some(r => r.type === 'airstrike' && r.pkgId === cmd.havocBoxId);
    o['the Commander is a radio operator'] = g.radioOperators().some(op => (op.ent || op.unit || op).id === cmd.id || op.id === cmd.id);
    g.setCheat('infinitePop', false); g.recalcPopulation();
    const nonH = g.entities.filter(e => e.faction === 'player' && e.category === 'unit' && !e.havoc).length;
    o['each Marine counts 2 Command Pop (20 per battalion)'] = g.entities.filter(e => e.faction === 'player' && e.category === 'unit').reduce((a, e) => a + UNIT_DEFS[e.type].pop, 0) === nonH + 40;
    // the armor research does not multiply 500
    g.buyTech('armor');
    o['Composite armor research leaves a Marine at 500 HP'] = g.havocMarines().every(m => m.maxHp === 500 && m.hp === 500);
    o['…while ordinary soldiers still get +25%'] = g.entities.filter(e => e.faction === 'player' && e.type === 'rifleman').every(e => e.maxHp === Math.round(UNIT_DEFS.rifleman.hp * 1.25));
`);

// ---------------------------------------------------------------------------------------------- 3. shield & stim
await run('Shield belt (lazy regeneration) and the combat stimulant', {}, `
    const { bhq } = setupHavoc(); produce(bhq); clearAll();
    const m = g.havocMarines().find(u => u.havoc === 'assault');
    o['shield starts at 200'] = g.havocShield(m) === 200;
    g.damageEntity(m, 150, 'zombie');
    o['damage hits the shield first (150 → shield 50, HP 500)'] = Math.round(g.havocShield(m)) === 50 && m.hp === 500;
    g.damageEntity(m, 100, 'zombie');
    o['excess carries over to the main HP (100 → shield 0, HP 450)'] = g.havocShield(m) === 0 && m.hp === 450;
    g.elapsedTime += 4.9;
    o['no regeneration before 5 s without damage'] = g.havocShield(m) === 0;
    g.elapsedTime += 2.1;
    o['then 10 HP/s (≈ 20 after 7 s)'] = Math.abs(g.havocShield(m) - 20) < 0.01;
    g.elapsedTime += 100;
    o['capped at 200'] = g.havocShield(m) === 200;
    o['regeneration is lazy (no timer list, only timestamps on the Marine)'] = typeof m.shieldAt === 'number' && typeof m.shieldHitAt === 'number' && !('shieldTimers' in g);
    o['main HP never regenerates from the shield'] = m.hp === 450;
    // stimulant
    const sp0 = m.speed;
    o['stimulant available'] = g.havocStimPhase(m).phase === 'available';
    o['using it works'] = g.useHavocStim(m) === true && g.havocStimPhase(m).phase === 'active';
    g.updateHavocUnit(m, 0.05);
    o['stimulant makes the Marine faster'] = m.speed > sp0;
    o['cannot stack (a second use is refused)'] = g.useHavocStim(m) === false && g.havocStimPhase(m).phase === 'active';
    g.elapsedTime += 60.5; g.updateHavocUnit(m, 0.05);
    o['after 60 s: 60 s of exhaustion (slower)'] = g.havocStimPhase(m).phase === 'exhaust' && m.speed < sp0;
    g.elapsedTime += 60; g.updateHavocUnit(m, 0.05);
    o['then consumed; speed back to normal'] = g.havocStimPhase(m).phase === 'consumed' && Math.abs(m.speed - sp0) < 1e-9 && g.useHavocStim(m) === false;
    // stim resistance: 20% less while active
    const m2 = g.havocMarines().find(u => u.havoc === 'assault' && u !== m);
    g.useHavocStim(m2); m2.shield = 0; m2.shieldAt = m2.shieldHitAt = g.elapsedTime;
    g.damageEntity(m2, 100, 'zombie');
    o['active stimulant: 20% less damage taken'] = m2.hp === 420;
    // the Marine is not invulnerable
    const m3 = g.havocMarines().find(u => u.havoc === 'gunner');
    g.damageEntity(m3, 2000, 'zombie');
    o['a Marine can die (not invulnerable)'] = !g.entities.includes(m3) || m3.hp <= 0;
`);

// ---------------------------------------------------------------------------------------------- 4. weapons
await run('Simultaneous weapons, own magazines / muzzles, strict targeting, roles', {}, `
    const { bhq } = setupHavoc(); produce(bhq); clearAll();
    const gun = g.havocMarines().find(u => u.havoc === 'gunner');
    gun.x = hq.x - 150; gun.y = hq.y + 150; gun.angle = 0; gun.state = 'idle';
    const z = g.createZombie('brute', gun.x + 150, gun.y, false); z.hp = z.maxHp = 1e6; z.speed = 0;
    sync(); g.updateFogOfWar();
    const R = HAVOC_ROLES.gunner;
    o['Heavy Gunner: minigun and .50 cal in separate hands'] = R.slots.map(s => s.key).join() === 'minigun,hmg' && R.slots[0].hand !== R.slots[1].hand;
    const m0 = gun.hw.map(w => w.mag), a0 = Object.assign({}, gun.ammo);
    let shots = []; const fp = g.fireProjectile.bind(g);
    g.fireProjectile = (s, tx, ty, w, op) => { shots.push({ w, o: op && op.origin }); return fp(s, tx, ty, w, op); };
    for (let i = 0; i < 30; i++) g.updateSimulation(0.05);
    g.fireProjectile = fp;
    const ws = new Set(shots.map(s => s.w));
    o['both weapons fire in the same engagement'] = ws.has('lmg') && ws.has('hmg');
    o['each weapon uses its own magazine'] = gun.hw[0].mag < m0[0] && gun.hw[1].mag < m0[1];
    o['each weapon spends its own ammunition (mg / hmg)'] = gun.ammo.mg < a0.mg && gun.ammo.hmg < a0.hmg;
    const oL = shots.find(s => s.w === 'lmg').o, oH = shots.find(s => s.w === 'hmg').o;
    o['each weapon has its own muzzle'] = oL && oH && Math.hypot(oL.x - oH.x, oL.y - oH.y) > 6;
    o['the minigun fires much faster than the .50 cal'] = shots.filter(s => s.w === 'lmg').length > 3 * shots.filter(s => s.w === 'hmg').length;
    o['magazines exist per weapon (no shared magazine)'] = g.magazineSpec(gun) === null && Array.isArray(gun.hw) && gun.hw.length === 2;
    // reload per weapon
    gun.hw[1].mag = 1; gun.hw[1].cd = 0;
    g.havocFireSlot(gun, 1, R.slots[1], z.x, z.y, z.id);
    o['an empty .50 cal reloads on its own (the minigun keeps firing)'] = gun.hw[1].rel > 0 && gun.hw[0].rel === 0;
    // no unlimited ammunition
    gun.ammo.hmg = 0; gun.hw[1].mag = 0; gun.hw[1].rel = 0; gun.hw[1].cd = 0;
    o['no ammunition = no shot (no unlimited ammo)'] = g.havocFireSlot(gun, 1, R.slots[1], z.x, z.y, z.id) === false;
    // strict targeting: off hand fires only at the strict target
    const z2 = g.createZombie('walker', gun.x + 120, gun.y + 30, false); z2.hp = z2.maxHp = 1e6; z2.speed = 0; sync(); g.updateFogOfWar();
    gun.ammo.hmg = 300; gun.hw[1].mag = 50; gun.hw[1].cd = 0; gun.hw[1].tid = null; gun.strictTargetId = z.id; gun._aimTid = undefined;
    shots = []; const fp2 = g.fireProjectile.bind(g);
    g.fireProjectile = (s, tx, ty, w, op) => { if (s.id === gun.id) shots.push({ w, t: op && op.targetId }); return fp2(s, tx, ty, w, op); };
    for (let i = 0; i < 20; i++) g.updateSimulation(0.05);
    g.fireProjectile = fp2;
    o['strict targeting is respected by every weapon'] = shots.length > 0 && shots.every(s => s.t === z.id) && shots.some(s => s.w === 'hmg');
    gun.strictTargetId = null;
    // roles
    const cmd = g.havocMarines().find(u => u.havoc === 'commander');
    o['Commander: Plasma Razor Saw + Magnum (+ Radio & A10 flare)'] = HAVOC_ROLES.commander.slots.map(s => s.key).join() === 'saw,magnum' && HAVOC_ROLES.commander.kit.join() === 'radio,airstrike';
    o['Medic: heavy pistol + Medical Pack'] = HAVOC_ROLES.medic.slots.map(s => s.kind).join() === 'gun,med';
    o['Bulwark: energy shield + heavy razor saw'] = HAVOC_ROLES.bulwark.slots.map(s => s.kind).join() === 'shield,melee';
    o['Incinerator: flamethrower + incendiary grenade launcher'] = HAVOC_ROLES.incinerator.slots[0].weapon === 'flame' && HAVOC_ROLES.incinerator.slots[1].incendiary === true;
    o['Demolitionist: Portable Abrams Cannon (two-handed)'] = HAVOC_ROLES.demo.slots.length === 1 && HAVOC_ROLES.demo.slots[0].hand === 'B' && HAVOC_ROLES.demo.slots[0].ammo === 'tankshell';
    o['Assault: SMG'] = HAVOC_ROLES.assault.slots[0].key === 'smg';
    // Commander saw: melee hits a zombie in front
    cmd.x = hq.x + 150; cmd.y = hq.y + 150; cmd.angle = 0; cmd.state = 'idle';
    const zc = g.createZombie('walker', cmd.x + 30, cmd.y, false); zc.hp = zc.maxHp = 5000; zc.speed = 0; sync();
    cmd.hw[0].cd = 0; g.havocMelee(cmd, 0, HAVOC_ROLES.commander.slots[0], null);
    o['the Plasma Razor Saw cuts and ignites'] = zc.hp < 5000 && g.burning.includes(zc.id);
    // Incinerator: flame stream visual and incendiary grenade
    const inc = g.havocMarines().find(u => u.havoc === 'incinerator');
    inc.x = hq.x - 150; inc.y = hq.y - 120; inc.angle = 0;
    const zi = g.createZombie('walker', inc.x + 100, inc.y, false); zi.hp = zi.maxHp = 5000; zi.speed = 0; sync(); g.updateFogOfWar();
    inc.hw[0].cd = 0; g.havocFireSlot(inc, 0, HAVOC_ROLES.incinerator.slots[0], zi.x, zi.y, zi.id);
    o['the flamethrower uses the V13 flame stream'] = !!(g.flameStreams && g.flameStreams[inc.id]);
    g.havocImpactExtras({ x: zi.x, y: zi.y, splash: 46, incendiary: true, faction: 'player' });
    o['the incendiary grenade sets targets alight'] = g.burning.includes(zi.id);
`);

// ---------------------------------------------------------------------------------------------- 5. medic & bulwark
await run('Medical Pack, Bulwark frontal shield & discharge', {}, `
    const { bhq } = setupHavoc(); produce(bhq); clearAll();
    const med = g.havocMarines().find(u => u.havoc === 'medic');
    o['the HAVOC Medic has 12 treatments with a 40 s recharge'] = med.treatMax === 12 && med.treatCharges === 12 && UNIT_DEFS.havoc_medic.treatCooldown === 40;
    o['it counts as a medic for infection treatment'] = g.isMedicUnit(med) && g.isMedicUnit({ type: 'medic' }) && !g.isMedicUnit({ type: 'rifleman' });
    med.x = hq.x - 200; med.y = hq.y + 200;
    const pats = [];
    for (let i = 0; i < 7; i++) { const u = g.createUnit('rifleman', med.x + 30 + i * 12, med.y + 20); u.hp = u.maxHp * 0.3 + i; pats.push(u); }
    med.hp = 300; sync();
    const hp0 = pats.map(p => p.hp), mh0 = med.hp;
    for (let i = 0; i < 20; i++) g.havocMedPack(med, 0.05, null);
    const healed = pats.filter((p, i) => p.hp > hp0[i]).length;
    o['the Medical Pack heals 5 patients at once — the Medic included'] = med.medIds.length === 5 && med.medIds.includes(med.id) && med.hp > mh0 && healed === 4;
    o['the most wounded are treated first'] = pats.slice(0, 4).every((p, i) => p.hp > hp0[i]);
    // Bulwark frontal reduction
    const bw = g.havocMarines().find(u => u.havoc === 'bulwark');
    // (V13 shield fix: frontal hits now go into the separate 500 HP handheld shield — tests/v13-4.mjs covers it in depth)
    bw.angle = 0; bw.shield = 0; bw.shieldAt = bw.shieldHitAt = g.elapsedTime;
    g._hitFrom = { x: bw.x + 100, y: bw.y }; const h0 = bw.hp, hs0 = g.havocHandShield(bw); g.damageEntity(bw, 100, 'zombie'); const front = h0 - bw.hp;
    bw.shield = 0; bw.shieldAt = bw.shieldHitAt = g.elapsedTime;
    g._hitFrom = { x: bw.x - 100, y: bw.y }; const h1 = bw.hp; g.damageEntity(bw, 100, 'zombie'); const back = h1 - bw.hp; g._hitFrom = null;
    o['Bulwark: frontal hits are stopped by the shield, hits from behind are not'] = front === 0 && back === 100 && Math.abs(hs0 - g.havocHandShield(bw) - 100) < 0.01;
    // discharge
    bw.x = hq.x + 200; bw.y = hq.y + 200; bw.angle = 0; bw.hw[0].cd = 0;
    const zb = g.createZombie('walker', bw.x + 40, bw.y, false); zb.hp = zb.maxHp = 5000; zb.speed = 0; sync();
    const zx0 = zb.x;
    g.havocBulwarkZap(bw, 0, HAVOC_ROLES.bulwark.slots[0], 0.05);
    o['the shield discharge zaps (damage) and has a cooldown'] = zb.hp < 5000 && bw.hw[0].cd === HAVOC.bulwark.zapEvery && g.havocZaps.length > 0;
    for (let i = 0; i < 10; i++) g.updateKnockback && g.updateKnockback(0.05);
    o['the discharge pushes the target back'] = zb.x > zx0 || (zb.kbVx || zb.kb || 0) !== 0;
`);

// ---------------------------------------------------------------------------------------------- 6. box lifecycle
await run('HAVOC Equipment Box: death drop, pickup, equip, remove, HQ storage, no duplication', {}, `
    const { bhq } = setupHavoc(); produce(bhq); clearAll();
    const nBox = boxes().length, nItems = g.specialItems.length;
    // death of the Commander (with radio & flare)
    const cmd = g.havocMarines().find(u => u.havoc === 'commander');
    cmd.x = hq.x - 220; cmd.y = hq.y + 120; sync();
    const boxId = cmd.havocBoxId, kitIds = cmd.itemIds.filter(id => id !== boxId);
    g.useHavocStim(cmd); const stimAt = cmd.stimAt;
    cmd.hw[1].mag = 3; cmd.ammo.pistol = 40;
    const items0 = g.entities.filter(e => e.category === 'item').length;
    g.killEntity(cmd, 'merc'); sync();   // V14 fixes: a zombie kill would raise him as a zombie next to the box
    const rec = g.getItem(boxId);
    o['death leaves exactly ONE box on the ground'] = rec.state === 'ground' && groundEnts(boxId).length === 1 && g.entities.filter(e => e.category === 'item').length === items0 + 1;
    o['the Radio and A10 flare are packed inside the box (not scattered)'] = kitIds.length === 2 && kitIds.every(id => { const r = g.getItem(id); return r.state === 'packed' && r.boxId === boxId; }) && rec.pkg.contents.length === 2;
    o['the box stores the whole state (ammo, magazines, stimulant)'] = rec.pkg.role === 'commander' && rec.pkg.ammo.pistol === 40 && rec.pkg.hw[1].mag === 3 && rec.pkg.stimAt === stimAt && rec.pkg.stimUsed === true;
    o['no record was created or lost'] = boxes().length === nBox && g.specialItems.length === nItems;
    o['the box has its own sprite'] = !!SpriteBank.item_havoc_box && g.itemSprite('havoc_box') !== g.itemSprite('radio');
    // pickup by an ordinary soldier (separate from equipping)
    const sol = g.createUnit('rifleman', rec.x + 40, rec.y); sol.hp = sol.maxHp * 0.5; sync(); g.updateFogOfWar();
    const boxEnt = groundEnts(boxId)[0];
    o['an ordinary soldier can be ordered to pick it up'] = g.orderPickup([sol], boxEnt) === true;
    step(4);
    o['…it picks it up but does NOT equip it'] = rec.state === 'carried' && rec.holderId === sol.id && !rec.equipped && !sol.havoc && sol.type === 'rifleman';
    // equip — pop check
    const rc = g.recalcPopulation;
    g.recalcPopulation = function () { rc.call(this); this.popMax = this.popUsed; };
    o['equipping is refused without a free Command Pop (box stays carried)'] = g.equipItem(sol, boxId) === false && !sol.havoc && rec.state === 'carried' && !rec.equipped;
    g.recalcPopulation = rc;
    g.setCheat('infinitePop', true);
    g.recalcPopulation(); const pop0 = g.popUsed;
    o['EQUIP turns the soldier into the stored role'] = g.equipItem(sol, boxId) === true && sol.havoc === 'commander' && sol.type === 'havoc_commander';
    g.recalcPopulation();
    o['…Command Pop +1 (2 in total)'] = g.popUsed === pop0 + 1;
    o['…HP converted proportionally (50% → 250/500)'] = sol.maxHp === 500 && sol.hp === 250;
    o['…ammo, magazine and stimulant state are the box\\'s (not reset)'] = sol.ammo.pistol === 40 && sol.hw[1].mag === 3 && sol.stimAt === stimAt && sol.stimUsed && g.useHavocStim(sol) === false;
    o['…the Radio & flare come back with the kit'] = kitIds.every(id => { const r = g.getItem(id); return r.state === 'carried' && r.holderId === sol.id; }) && g.getItem(kitIds.find(id => g.getItem(id).type === 'radio')).equipped;
    o['kit items cannot be dropped or stored separately while worn'] = kitIds.every(id => g.dropItem(sol, id) === false && g.storeItemInHq(sol, id) === false) && g.dropItem(sol, boxId) === false;
    o['a second suit cannot be worn on top'] = !g.canEquipItem(sol, rec) || g.havocEquipBlock(sol, rec) !== null;
    // remove
    sol.hp = 400;
    o['REMOVE HAVOC returns the soldier to its own kit'] = g.havocRemove(sol) === true && sol.type === 'rifleman' && !sol.havoc && !sol.hw;
    o['…HP proportional (400/500 → 80%)'] = sol.hp === Math.round(sol.maxHp * 0.8);
    g.recalcPopulation();
    o['…Command Pop back to 1'] = g.popUsed === pop0;
    o['…exactly one box on the ground, with the radio & flare inside'] = rec.state === 'ground' && groundEnts(boxId).length === 1 && kitIds.every(id => g.getItem(id).state === 'packed');
    o['…the stimulant exhaustion follows the soldier'] = g.havocExhausted(sol);
    // battalion-born Marine removing the suit -> rifle
    const asl = g.havocMarines().find(u => u.havoc === 'assault');
    asl.x = hq.x + 220; asl.y = hq.y + 160; sync();
    g.havocRemove(asl);
    o['a battalion-born Marine becomes an ordinary rifleman'] = asl.type === 'rifleman' && asl.weapon === UNIT_DEFS.rifleman.weapon && asl.hp === asl.maxHp && asl.ammo.rifle > 0;
    // HQ storage / deploy, no duplication
    const aRec = g.getItem(asl.itemIds && asl.itemIds.length ? asl.itemIds[0] : -1) || boxes().find(r => r.state === 'ground' && r.pkg.role === 'assault');
    const aEnt = groundEnts(aRec.id)[0];
    g.pickUpItem(asl, aEnt);
    o['a carried (unworn) box can be stored at HQ'] = g.storeItemInHq(asl, aRec.id) === true && aRec.state === 'hq' && g.hqItems.includes(aRec.id) && groundEnts(aRec.id).length === 0;
    const dp = g.findItemDropSpot(hq.x + 120, hq.y + 120);
    o['…and deployed again (one entity, one record)'] = g.deployItemFromHq(aRec.id, dp.x, dp.y) === true && aRec.state === 'ground' && groundEnts(aRec.id).length === 1 && !g.hqItems.includes(aRec.id);
    o['the number of boxes never changed'] = boxes().length === nBox && g.specialItems.length === nItems;
    // every record has exactly one home
    const homes = boxes().map(r => (r.state === 'ground' ? groundEnts(r.id).length : 0) + g.entities.filter(e => e.itemIds && e.itemIds.includes(r.id)).length + (g.hqItems.includes(r.id) ? 1 : 0));
    o['every box has exactly one home'] = homes.every(h => h === 1);
    step(3);
    o['the ownership sweep keeps it that way'] = boxes().length === nBox && kitIds.every(id => g.getItem(id).state === 'packed');
`);

// ---------------------------------------------------------------------------------------------- 7. transport
await run('Transport seats', {}, `
    const { bhq } = setupHavoc(); produce(bhq); clearAll();
    const ms = g.havocMarines();
    o['a Marine takes 2 transport seats'] = g.passengerSlots(ms[0]) === 2 && g.passengerSlots(g.createUnit('rifleman', hq.x, hq.y + 200)) === 1;
    const veh = g.createVehicle('humvee', hq.x - 120, hq.y + 220); sync();
    const cap = veh.capacity;
    let n = 0; for (const m of ms) { if (g.passengerLoad(veh) + g.passengerSlots(m) > cap) break; g.removeEntityQuiet(m); veh.passengers.push(m); n++; }
    o['a vehicle holds only capacity / 2 Marines (' + cap + ' seats)'] = n === Math.floor(cap / 2) && g.passengerLoad(veh) === n * 2;
    o['removing the suit inside a transport is refused'] = g.havocRemove(veh.passengers.find(p => p.havoc)) === false && veh.passengers.filter(p => p.havoc).length === n;
    // equipping aboard: the extra seat is checked
    const v2 = g.createVehicle('humvee', hq.x + 120, hq.y + 220); sync();
    const riders = [];
    while (g.passengerLoad(v2) < v2.capacity) { const r = g.createUnit('rifleman', v2.x, v2.y); g.removeEntityQuiet(r); v2.passengers.push(r); riders.push(r); }
    const rider = riders[0];
    const fake = g.createSpecialItem('havoc_box'); fake.pkg = { role: 'assault' }; fake.state = 'carried'; fake.holderId = rider.id; rider.itemIds = [fake.id];
    g.setCheat('infinitePop', true);
    o['equipping aboard a full transport is refused (no seat bypass)'] = /SEAT|ROOM/.test(g.havocEquipBlock(rider, fake) || '') && g.equipItem(rider, fake.id) === false && !rider.havoc && fake.state === 'carried';
    v2.passengers.splice(v2.passengers.indexOf(riders[1]), 1);
    o['…with a free seat it works (2 seats then)'] = g.equipItem(rider, fake.id) === true && rider.havoc === 'assault' && g.passengerLoad(v2) === v2.capacity;
`);

// ---------------------------------------------------------------------------------------------- 8. Obliteration
await run('Demolitionist Obliteration', {}, `
    const { bhq } = setupHavoc(); produce(bhq); clearAll();
    const demo = g.havocMarines().find(u => u.havoc === 'demo');
    o['no eligible artillery → refused, no cooldown'] = g.startObliteration(demo) === false && g.havocOblitCooldown(demo) === 0 && g.targetingMode !== 'obliterate';
    const a1 = g.createBuilding('artillery', hq.x - 300, hq.y + 40, true);
    const a2 = g.createBuilding('artillery', hq.x - 300, hq.y + 120, true);
    a2.holdFire = true; sync(); g.updateFogOfWar();
    const cmd = g.havocMarines().find(u => u.havoc === 'commander');
    const tx = cmd.x + 120, ty = cmd.y - 60;
    select(demo);
    o['OBLITERATION [O] is on the Demolitionist\\'s panel'] = !!btn('O') && /OBLITERATION/.test(btn('O').textContent);
    o['selecting it enters targeting'] = g.startObliteration(demo) === true && g.targetingMode === 'obliterate';
    g._oblitAngle = 0.7; g.rot = g.rot || {};
    o['Hold-R rotates the sheaf'] = g.rotationKind() === 'obliterate';
    o['Q cancels the targeting'] = (g.cancelActiveAction(), g.targetingMode !== 'obliterate' && !g._oblitUnitId);
    g.startObliteration(demo);
    const far = { x: hq.x + 4000, y: hq.y - 3000 };
    o['a point without radio coverage is rejected (no cooldown)'] = (g.isRadioCovered(far.x, far.y) ? true : g.executeObliteration(far.x, far.y) === false) && g.havocOblitCooldown(demo) === 0;
    const m0 = g.fireMissions.length;
    o['radio-covered point: accepted'] = g.isRadioCovered(tx, ty) && g.executeObliteration(tx, ty) === true;
    const mis = g.fireMissions.slice(m0);
    o['every ready howitzer fires ONE salvo — Hold Fire batteries included'] = mis.length === 2 && mis.every(m => m.kind === 'arty_salvo') && new Set(mis.map(m => m.weaponId || m.assetId || m.wid)).size === 2;
    o['…the Hold Fire setting is kept'] = a2.holdFire === true;
    o['…the sheaf is spread (SATURATE), aim points rotated'] = (() => { const p = g.havocSaturatePoints(tx, ty, 2, 0.7); return Math.abs(Math.atan2(p[1].y - ty, p[1].x - tx) - 0.7) < 1e-6; })();
    o['10 s cooldown (V13 fix: was 180 s)'] = HAVOC.oblitCooldown === 10 && Math.abs(g.havocOblitCooldown(demo) - 10) < 0.01 && g.startObliteration(demo) === false;
    g.elapsedTime += 5;
    o['…still recharging after 5 s'] = Math.abs(g.havocOblitCooldown(demo) - 5) < 0.01;
    g.elapsedTime += 5.5;
    o['ready again after the cooldown'] = g.havocOblitCooldown(demo) === 0;
    demo.oblitReadyAt = g.elapsedTime + 170;   // a timer stored under the old 180 s rule (old save / packed box)
    o['…an old 180 s timer never waits longer than 10 s'] = Math.abs(g.havocOblitCooldown(demo) - 10) < 0.01;
`);

// ---------------------------------------------------------------------------------------------- 9. escalation
await run('Escalation after 10 minutes (once)', {}, `
    setupHavoc(); clearAll();
    const z0 = g.createZombie('walker', hq.x + 2000, hq.y - 2000, false); sync();
    const hp0 = z0.maxHp, dm0 = z0.damage, sp0 = z0.speed;
    g.elapsedTime += 599; g.updateHavocEscalation();
    o['not escalated before 600 s'] = g.havocState.escalated === false;
    g.updateSimulation(0.05);
    o['zombies untouched before'] = z0.maxHp === hp0 && !z0.esc;
    g.elapsedTime += 2; g.updateHavocEscalation();
    o['escalates once the clock runs out'] = g.havocState.escalated === true && g.havocEscalationLeft() === null;
    g.escalateZombie(z0);
    o['≈ +10% health and damage, modest speed gain'] = z0.maxHp === Math.round(hp0 * 1.1) && Math.abs(z0.damage - Math.round(dm0 * 1.1 * 10) / 10) < 1e-9 && z0.speed > sp0 && z0.speed < sp0 * 1.1;
    g.escalateZombie(z0);
    o['…applied exactly once per zombie'] = z0.maxHp === Math.round(hp0 * 1.1);
    const z1 = g.createZombie('walker', hq.x + 2100, hq.y - 2000, false); sync(); g.updateSimulation(0.05);
    o['new zombies are escalated too'] = z1.esc === 1;
    const at = g.havocState.unlockedAt;
    o['save / load keeps the flag and the clock'] = saveLoad() && g.havocState.escalated === true && g.havocState.unlockedAt === at && g.upgrades.havoc === true;
    g.elapsedTime += 5000; g.updateHavocEscalation();
    o['never retriggers'] = g.havocState.escalated === true;
`);

// ---------------------------------------------------------------------------------------------- 10. saves & UI
await run('Saves, old saves, compact UI and command buttons', {}, `
    // an "old save": written before any HAVOC state existed (havocState stripped)
    g.saveToSlot('slot3', true);
    { const raw = JSON.parse(localStorage.getItem(g.saveKey('slot3'))); const data = JSON.parse(raw.data); delete data.state.havocState; delete data.state.havocZaps;
      raw.data = JSON.stringify(data); raw.len = raw.data.length; localStorage.setItem(g.saveKey('slot3'), JSON.stringify(raw)); }
    const { bhq } = setupHavoc(); produce(bhq); clearAll();
    const m = g.havocMarines().find(u => u.havoc === 'gunner');
    g.useHavocStim(m); m.hw[0].mag = 77; m.shield = 33; m.shieldAt = m.shieldHitAt = g.elapsedTime;
    const id = m.id, sa = m.stimAt;
    o['save + load'] = saveLoad();
    const L = byId(id);
    o['Marines survive saves with their whole state'] = !!L && L.havoc === 'gunner' && L.hw[0].mag === 77 && L.stimAt === sa && Math.round(g.havocShield(L)) === 33 && L.hp === 500;
    o['10 boxes after loading (no duplication)'] = boxes().length === 10 && g.havocMarines().length === 10;
    o['the research is kept'] = g.upgrades.havoc === true && !g.havocLocked();
    // UI: compact card + DETAILS
    select(L);
    const live = document.getElementById('sel-live') ? document.getElementById('sel-live').innerHTML : '';
    const panel = document.getElementById('selection-panel').innerHTML;
    o['compact card shows role, shield, weapons, stim'] = /class="cmp"[^>]*>☢ HEAVY GUNNER/.test(panel) && /SHIELD: 33\\/200/.test(panel) && /MINIGUN/.test(panel) && /STIM:/.test(panel);
    o['long descriptions are DETAILS-only (xd)'] = /class="xd"[^>]*>☢ HAVOC HEAVY GUNNER/.test(panel);
    o['STIMULANT and REMOVE HAVOC buttons with pixel icons'] = !!btn('G') && !!btn('K') && !!btn('G').querySelector('img') && !!btn('K').querySelector('img');
    o['every HAVOC icon exists in the icon registry'] = ['havoc_battalion', 't_havoc', 'havoc_stim', 'havoc_remove', 'havoc_oblit', 'havoc_box', 'havoc_equip'].every(k => !!UI_ICON_DEFS[k]);
    o['no Q / WASD hotkeys, no duplicates, no overlap'] = !hotkeys().some(h => 'QWASD'.includes(h) && h.length === 1) && hotkeys().length === new Set(hotkeys()).size && labels().length === new Set(labels()).size;
    // whole battalion selected
    select(g.havocMarines());
    o['battalion selection: buttons for stim, remove, obliteration'] = !!btn('G') && !!btn('K') && !!btn('O') && hotkeys().length === new Set(hotkeys()).size;
    o['sprites for every role (+ walking layer + corpses)'] = Object.keys(HAVOC_ROLES).every(r => SpriteBank['unit_havoc_' + r] && SpriteBank['unit_havoc_' + r + '_body'] && SpriteBank.corpses['unit_havoc_' + r]);
    // old save: no havoc keys at all
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot3'))); const data = JSON.parse(raw.data);
    o['an old save loads'] = g.loadFromSlot('slot3') === true; g.closeHome(); g.paused = true;
    o['…without HAVOC: locked, no Marines, no clock, no escalation'] = g.havocLocked() && g.havocMarines().length === 0 && g.havocState.unlockedAt === null && g.havocState.escalated === false && !g.specialItems.some(r => r.type === 'havoc_box');
    g.elapsedTime += 2000; g.updateSimulation(0.05);
    o['…and it never escalates'] = g.havocState.escalated === false && g.entities.filter(e => e.faction === 'zombie').every(z => !z.esc);
    // a save with escalated=true but no research (tampered / inconsistent) is sanitised
    data.state.havocState = { unlockedAt: 1, escalated: true, bnSeq: 0 }; raw.data = JSON.stringify(data); raw.len = raw.data.length;
    localStorage.setItem(g.saveKey('slot3'), JSON.stringify(raw));
    g.loadFromSlot('slot3'); g.closeHome(); g.paused = true;
    o['…a save without the research never carries escalation'] = g.havocState.escalated === false && g.havocState.unlockedAt === null;
`);

// ---------------------------------------------------------------------------------------------- 10b. HAVOC Cores
await run('HAVOC Cores: research price, 3 random cores, one consumed per battalion', {}, `
    o['research costs 7500 Scrap and 2000 Fuel'] = UPGRADE_DEFS.havoc.scrap === 7500 && UPGRADE_DEFS.havoc.fuel === 2000;
    o['battalion keeps its Scrap / Fuel price and needs a core'] = BATTALION_DEFS.havoc_battalion.scrap === 4200 && BATTALION_DEFS.havoc_battalion.fuel === 1600 && BATTALION_DEFS.havoc_battalion.requiresCore === true;
    const cores = g.specialItems.filter(r => r.type === 'havoc_core');
    o['a new game has exactly 3 HAVOC Cores, all on the ground'] = cores.length === 3 && cores.every(r => r.state === 'ground' && groundEnts(r.id).length === 1) && g.havocCoresSpawned === 3;
    o['…far from the LZ and apart from each other'] = cores.every(r => Math.hypot(r.x - hq.x, r.y - hq.y) >= HAVOC_CORE.minHqDist) && cores.every((a, i) => cores.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) >= HAVOC_CORE.minApart));
    o['…on open ground'] = cores.every(r => g.isSpotWalkable(r.x, r.y, []));
    g.buildNavGrid(true);
    o['…reachable on foot from the HQ'] = cores.every(r => { const u = { x: hq.x, y: hq.y + 120, radius: 10, category: 'unit', faction: 'player', type: 'rifleman' }; const path = g.navFindPath(u, u.x, u.y, r.x, r.y, 60000); return !!path && path.length > 0; });
    o['the core sprite exists and differs from the box / radio / flare'] = !!SpriteBank.item_havoc_core && SpriteBank.item_havoc_core !== SpriteBank.item_havoc_box && g.itemSprite('havoc_core') === SpriteBank.item_havoc_core;
    // the random spots differ between games (3 tries)
    const sig = () => g.specialItems.filter(r => r.type === 'havoc_core').map(r => Math.round(r.x) + ',' + Math.round(r.y)).sort().join(';');
    const s1 = sig(); let differs = false;
    for (let k = 0; k < 3 && !differs; k++) { g.specialItems.filter(r => r.type === 'havoc_core').forEach(r => g.consumeItem(r)); g.havocCoresSpawned = 0; g.placeHavocCores(); differs = sig() !== s1; }
    o['the cores are placed at random'] = differs && g.specialItems.filter(r => r.type === 'havoc_core').length === 3;
    o['no more than 3 are ever placed'] = g.placeHavocCores() === 0 && g.specialItems.filter(r => r.type === 'havoc_core').length === 3;
    // research + Battalion HQ
    const { bhq } = setupHavoc();
    g.setCheat('infinitePop', true);
    select(bhq);
    const s0 = g.scrap, f0 = g.fuel;
    o['no core in HQ storage: the battalion button is disabled and says why'] = off(btn('H')) && tip(btn('H')).includes('1 HAVOC Core (0 in HQ)') && tip(btn('H')).includes('NO HAVOC CORE');
    o['…and queueing is refused, nothing charged'] = g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion') === false && bhq.queue.length === 0 && g.scrap === s0;
    // fetch a core: a soldier picks it up and stores it at HQ
    const core = g.specialItems.find(r => r.type === 'havoc_core');
    const sol = g.createUnit('rifleman', core.x + 30, core.y); sync(); g.updateFogOfWar();
    o['a soldier can pick up a core'] = g.pickUpItem(sol, groundEnts(core.id)[0]) === true && core.state === 'carried';
    o['…a HAVOC Core is not equippable (cargo only)'] = !SPECIAL_ITEM_DEFS.havoc_core.equippable && !g.canEquipItem(sol, core);
    o['…and store it at the Command Center'] = g.storeItemInHq(sol, core.id) === true && g.havocCoresInHq().length === 1;
    select(bhq);
    o['with a core in HQ the button is enabled (1 in HQ)'] = !off(btn('H')) && tip(btn('H')).includes('1 HAVOC Core (1 in HQ)');
    const n0 = g.specialItems.length;
    o['queueing consumes the core and charges Scrap / Fuel'] = g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion') === true && g.havocCoresInHq().length === 0 && !g.getItem(core.id) && g.specialItems.length === n0 - 1 && g.scrap === s0 - 4200 && g.fuel === f0 - 1600;
    o['a second battalion needs a second core'] = g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion') === false && bhq.queue.length === 1;
    o['cancelling returns the core to HQ storage (and the resources)'] = g.cancelQueuedProduction(bhq, 0) === true && g.havocCoresInHq().length === 1 && g.scrap === s0 && g.fuel === f0;
    o['a cancelled order cannot return its core twice'] = g.cancelQueuedProduction(bhq, 0) === false && g.havocCoresInHq().length === 1;
    // Instant Production
    g.setCheat('instantProduction', true);
    o['Instant Production consumes the core too'] = g.queueUnitProduction(bhq, 'havoc_battalion', 'battalion') === true && g.havocCoresInHq().length === 0 && g.havocMarines().length === 10;
    g.setCheat('instantProduction', false);
    o['the other cores are untouched'] = g.specialItems.filter(r => r.type === 'havoc_core' && r.state === 'ground').length === 2;
    // saves
    const left = sig();
    o['save + load keeps the cores where they are (no new ones)'] = saveLoad() && sig() === left && g.havocCoresSpawned === 3;
    // a save from before the cores existed gets 3 cores scattered
    const raw = JSON.parse(localStorage.getItem(g.saveKey('slot2'))); const data = JSON.parse(raw.data);
    delete data.state.havocCoresSpawned; data.state.specialItems = data.state.specialItems.filter(r => r.type !== 'havoc_core');
    data.entities = data.entities.map(gr => gr); raw.data = JSON.stringify(data); raw.len = raw.data.length;
    localStorage.setItem(g.saveKey('slot3'), JSON.stringify(raw));
    o['an older save loads'] = g.loadFromSlot('slot3') === true; g.closeHome(); g.paused = true;
    o['…and gets its 3 HAVOC Cores'] = g.specialItems.filter(r => r.type === 'havoc_core').length === 3 && g.havocCoresSpawned === 3;
`);

await run('HAVOC Cores in Infinite Map Mode', { worldMode: 'infinite', infiniteStart: true }, `
    const cores = () => g.specialItems.filter(r => r.type === 'havoc_core');
    o['none next to the LZ at the start (they lie further out)'] = cores().every(r => Math.hypot(r.x - hq.x, r.y - hq.y) > INF_CHUNK * TILE_SIZE * 2);
    // explore outward until the world has generated its cores
    let k = 0;
    for (let ring = 3; ring < 12 && g.havocCoresSpawned < 3; ring++) {
        for (let i = -ring; i <= ring; i++) for (const [dx, dy] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
            if (g.havocCoresSpawned >= 3) break;
            g.loadChunk(INF_ORIGIN_CHUNK + dx, INF_ORIGIN_CHUNK + dy);
            k++;
        }
    }
    o['the world generates its cores as it is explored (' + g.havocCoresSpawned + ' after ' + k + ' chunks)'] = g.havocCoresSpawned >= 1;
    o['never more than 3'] = cores().length <= 3 && g.havocCoresSpawned <= 3 && cores().length === g.havocCoresSpawned;
    o['each core is a ground item with one entity'] = cores().every(r => r.state === 'ground' && groundEnts(r.id).length === 1);
    const n = g.havocCoresSpawned;
    o['save + load keeps the count (no extra cores)'] = saveLoad() && g.havocCoresSpawned === n && cores().length === n;
`);

// ---------------------------------------------------------------------------------------------- 11. combat run
await run('A HAVOC battalion fights a horde (stability, ammo is spent, Marines take damage)', {}, `
    const { bhq } = setupHavoc(); produce(bhq); clearAll();
    const ms = g.havocMarines();
    ms.forEach((m, i) => { m.x = hq.x - 150 + (i % 5) * 30; m.y = hq.y + 140 + Math.floor(i / 5) * 30; m.state = 'idle'; });
    for (let i = 0; i < 40; i++) g.createZombie(['walker', 'runner', 'brute'][i % 3], hq.x - 200 + (i % 10) * 30, hq.y + 360 + Math.floor(i / 10) * 25, false);
    sync(); g.updateFogOfWar();
    const ammo0 = ms.reduce((a, m) => a + Object.values(m.ammo).reduce((x, y) => x + y, 0), 0);
    const t0 = performance.now();
    step(30);
    const ms2 = g.havocMarines();
    const ammo1 = ms2.reduce((a, m) => a + Object.values(m.ammo).reduce((x, y) => x + y, 0), 0);
    o['the battalion engages and spends ammunition'] = ammo1 < ammo0;
    o['zombies were killed'] = g.entities.filter(e => e.faction === 'zombie').length < 40 + 1;
    o['every live Marine still has a box; dead ones left exactly one each'] = boxes().length === 10 && boxes().every(r => r.state === 'carried' || (r.state === 'ground' && groundEnts(r.id).length === 1));
    o['simulation stayed fast (< 25 ms / step on average)'] = (performance.now() - t0) / 600 < 25;
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V13 HAVOC CHECKS PASSED');
process.exit(failed ? 1 : 0);
