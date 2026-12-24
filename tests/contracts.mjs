// Government contracts (owner checklist "Revamp Player Objectives"), no survivors at the start, the soundtrack
// ("Add a soundtrack") and the halved artillery blast radius.
//   run:  node tests/contracts.mjs   (after npm run build; part of npm test)   CT_ONLY=2,5 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.CT_ONLY ? new Set(process.env.CT_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const H = `
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const stepUntil = (fn, s) => { for (let i = 0; i < s * 20 && !fn(); i++) g.updateSimulation(0.05); return fn(); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const sync = () => g.buildSpatialGrid();
    const hq = g.getHqEntity();
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const S = () => g.contracts;
    // an offer of a given type / risk, planned by the type's own planner (optionally until a test says it fits)
    const mk = (type, risk = 0, ok = null) => {
        const st = g.ctState();
        for (let k = 0; k < 80; k++) {
            const c = { id: ++st.seq, type, risk, state: 'offer', offeredAt: g.elapsedTime, op: 'TEST', title: '', brief: '', site: null, limit: 0, deadline: null, status: '', data: {}, reward: null };
            if (g['ctPlan_' + type](c) && (!ok || ok(c))) { c.dist = Math.round(Math.hypot(c.site.x - hq.x, c.site.y - hq.y)); c.reward = g.ctRollReward(c); st.offers.push(c); return c; }
            st.seq--;
        }
        return null;
    };
    const near = (x, y, type = 'rifleman') => { const p = g.evGroundPoint(x, y, 4) || { x, y }; const u = g.createUnit(type, p.x, p.y); u.holdPosition = true; sync(); return u; };
    const zombiesNear = (x, y, r) => g.entities.filter(e => e.category === 'zombie' && e.hp > 0 && Math.hypot(e.x - x, e.y - y) < r).length;
    const bringHome = (gid, k = 0) => { for (const e of g.entities) if (e.groupId === gid && e.faction === 'player' && e.category === 'unit') { e.x = hq.x - 90 + (k % 6) * 34; e.y = hq.y + 110 + Math.floor(k / 6) * 26; e.state = 'idle'; k++; } sync(); };
    const clearZombiesNear = (x, y, r) => { for (const e of g.entities.slice()) if (e.category === 'zombie' && Math.hypot(e.x - x, e.y - y) < r) g.removeEntityQuiet(e); sync(); };
`;

async function run(n, name, body, opts = {}) {
    if (ONLY && !ONLY.has(n)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${n}. ${name}`);
    const r = await page.evaluate(`(async () => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(opts.settings || {})});
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g0.paused = true;
        ${opts.keepWorld ? 'g0.endDialogue(); g0.endTutorial(false);' : 'g0.clearWorldUpdate();'}
        ${H}
        explore(); g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {}; g.showEndModal = () => {}; g.updateResourceProducer = () => {};
        const o = {};
        try {
        ${body}
        } catch (e) { o['scenario ran without throwing: ' + (e && e.stack || e)] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` -> ${JSON.stringify(v)}`));
    check(errors.length === 0, 'no JS errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------------------------
await run(1, 'No survivors at the start of a game', `
    const surv = g.entities.filter(e => e.category === 'survivor' && !e.captive);
    o['a new game has no survivors on the map (' + surv.length + ')'] = surv.length === 0;
    o['no locked shelters'] = g.entities.filter(e => e.category === 'shelter').length === 0;
    o['no survivor outposts / compounds'] = (g.outposts || []).length === 0;
    o['no rooftop camps, no roaming groups'] = (g.roofCamps || []).length === 0 && (g.roamGroups || []).length === 0;
    o['no survivor signals on the map'] = (g.survivorIntel || []).length === 0;
    o['no prisoners in the mercenary camps'] = g.entities.filter(e => e.captive).length === 0;
    o['mercenary camps still exist'] = (g.mercCamps || []).length > 0;
    o['roaming groups start wandering only after 15 minutes'] = SURV_V14.roam.firstAt === 900 && g.worldEnc.nextRoamAt >= 900;
    o['the contract director starts: first offers at 2:30'] = S().nextAt === CONTRACTS.firstAt && S().offers.length === 0 && S().active.length === 0;
    // the old start is still available as one call (tests / a future option)
    const nSh = g.placeStartingSurvivors();
    o['placeStartingSurvivors() restores the old start (' + nSh + ' shelters, ' + g.entities.filter(e => e.category === 'survivor').length + ' survivors)'] =
        nSh > 0 && g.entities.filter(e => e.category === 'survivor').length > 10 && g.survivorIntel.length > 0;
`, { keepWorld: true });

await run(2, 'Director: three offers every 5–10 minutes, the Secretary introduces them, risk & rewards', `
    g.elapsedTime = 100; S().nextAt = CONTRACTS.firstAt; step(1);
    o['nothing before 2:30'] = S().offers.length === 0;
    g.elapsedTime = 160; step(1);
    const offers = S().offers;
    o['three offers arrive'] = offers.length === 3;
    o['three different contract types (' + offers.map(c => c.type) + ')'] = new Set(offers.map(c => c.type)).size === 3;
    o['the very first offer is a LOW-risk rescue'] = offers[0].type === 'rescue' && offers[0].risk === 0;
    o['early in the game only LOW risk is offered'] = offers.every(c => c.risk === 0);
    o['every offer has a title, a briefing, a site, a time limit and a reward'] = offers.every(c => c.title && c.brief.length > 30 && c.site && c.limit > 60 && c.reward && c.reward.scrap > 0 && c.reward.oil > 0);
    o['sites lie outside the base, within the LOW band'] = offers.every(c => c.dist > 700 && c.dist < 2300);
    o['next offers in 5–10 minutes'] = S().nextAt >= g.elapsedTime + 300 - 1 && S().nextAt <= g.elapsedTime + 600 + 1;
    o['the Secretary of the government introduces the first contracts'] = JSON.stringify(g.dlg).includes('contracts_intro') && S().introDone === true;
    o['intro speaker is the Secretary, every line ≤ 150 letters'] = DIALOGUES.contracts_intro.lines.every(l => l.who === 'secretary' && l.text.length <= 150) && /SECRETARY/.test(DIALOGUE_SPEAKERS.secretary.role);
    const nt = g.notices.find(n => n.key === 'contract_offers');
    o['a QUEST notification with an OPEN CONTRACTS action'] = !!nt && nt.topic === 'quest' && nt.action === 'contracts';
    o['radio announces the offers'] = radio.some(m => /GOVERNMENT CONTRACT/.test(m));
    o['survivors spawn only when a rescue is ACCEPTED (none yet)'] = g.entities.filter(e => e.category === 'survivor').length === 0;
    // owner request: no new offers while anything is left to do (on top of the timer); the intro plays only once
    g.elapsedTime = S().nextAt + 1; step(1);
    o['timer over but offers waiting: nothing new, nothing expires'] = S().counts.expired === 0 && S().offers.length === 3 && S().offers.every(c => c.id <= 3);
    const keep = S().offers[2]; g.acceptContract(keep.id);
    for (const c of S().offers.slice()) g.rejectContract(c.id);
    step(1);
    o['all answered but one contract active: still nothing new'] = S().offers.length === 0 && S().active.length === 1;
    g.abandonContract(keep.id); step(1);
    o['nothing left to do and the timer over: three new offers'] = S().offers.length === 3 && S().offers.every(c => c.id > 3);
    for (const c of S().offers.slice()) g.rejectContract(c.id);
    step(1);
    o['board clear but the timer still running: nothing yet'] = S().offers.length === 0 && S().nextAt > g.elapsedTime + 280;
    o['the intro is not repeated'] = JSON.stringify(g.dlg.queue).split('contracts_intro').length <= 2;
    // risk tiers unlock with game time
    const ur = (t) => { g.elapsedTime = t; return g.ctUnlockedRisk(); };
    o['risk tiers unlock at 8 / 18 / 30 minutes'] = ur(60) === 1 && ur(500) === 2 && ur(1100) === 3 && ur(1900) === 4;
    g.elapsedTime = 3000;
    let maxR = 0; for (let k = 0; k < 6; k++) { g.newContractBatch(true); for (const c of S().offers) maxR = Math.max(maxR, c.risk); }
    o['late in the game higher risks are offered (max ' + maxR + ')'] = maxR >= 2;
    // rewards: scale with risk, Scrap & Oil common, troops rarer, items rarest
    const avg = (risk) => { let s = 0; for (let k = 0; k < 400; k++) s += g.ctRollReward({ type: 'horde', risk }).scrap; return s / 400; };
    const a0 = avg(0), a3 = avg(3);
    o['rewards scale with the risk (LOW ~' + Math.round(a0) + ' vs EXTREME ~' + Math.round(a3) + ' Scrap)'] = a3 > a0 * 2.5 && a3 < a0 * 3.2;
    let tr = 0, it = 0; for (let k = 0; k < 6000; k++) { const r = g.ctRollReward({ type: 'rescue', risk: 3 }); if (r.troops) tr++; if (r.item) it++; }
    o['special troops are rarer than plain Scrap / Oil, items rarest (' + tr + ' troops, ' + it + ' items / 6000)'] = tr > it && it > 0 && tr < 6000 * 0.35;
    let lowItem = new Set(); for (let k = 0; k < 4000; k++) { const r = g.ctRollReward({ type: 'rescue', risk: 0 }); if (r.item) lowItem.add(r.item); if (r.troops) lowItem.add(r.troops); }
    o['LOW risk never pays a HAVOC Core, an A-10 flare or an Abrams'] = !lowItem.has('havoc_core') && !lowItem.has('airstrike') && !lowItem.has('abrams');
    o['the reward text names everything'] = g.contractRewardText({ scrap: 300, oil: 100, troops: 'snipers', item: 'radio' }) === '300 SCRAP · 100 OIL · ELITE SNIPER TEAM · RADIO';
    o['ten contract types (the owner\\'s six + four more)'] = CONTRACT_TYPE_ORDER.length === 10 && ['rescue', 'escort', 'retrieve', 'assassin', 'horde', 'defend'].every(t => CONTRACT_TYPES[t]);
    o['rescue is the most common contract'] = CONTRACT_TYPE_ORDER.every(t => t === 'rescue' || CONTRACT_TYPES[t].weight < CONTRACT_TYPES.rescue.weight);
`);

await run(3, 'Accept, reject, abandon, at most three active', `
    g.elapsedTime = 2000;
    const a = mk('horde', 0), b = mk('recon', 0), c = mk('airdrop', 0), d = mk('retrieve', 0), e = mk('horde', 1);
    o['five offers planned'] = !!(a && b && c && d && e);
    o['accept #1'] = g.acceptContract(a.id) && a.state === 'active' && a.deadline > g.elapsedTime;
    o['accept #2, #3'] = g.acceptContract(b.id) && g.acceptContract(c.id);
    o['a fourth is refused while three run'] = g.acceptContract(d.id) === false && S().active.length === 3 && !!g.contractOffer(d.id) && radio.some(m => /ACTIVE CONTRACTS FULL/.test(m));
    o['reject removes an offer and counts it'] = g.rejectContract(e.id) && !g.contractOffer(e.id) && S().counts.rejected === 1;
    const hordeIds = a.data.ids.slice();
    o['accepting the horde spawned it, tagged with the contract'] = hordeIds.length >= 12 && hordeIds.every(id => g.getEntityById(id) && g.getEntityById(id).contractId === a.id);
    g.abandonContract(a.id);
    o['abandon ends it without pay, counted, in the history'] = !g.contractById(a.id) && S().counts.abandoned === 1 && S().history[0].how === 'abandoned' && S().history[0].reward === '';
    o['nothing stays tagged after a contract ends'] = hordeIds.every(id => { const z = g.getEntityById(id); return !z || !z.contractId; });
    o['now the fourth can be accepted'] = g.acceptContract(d.id);
    // deadline
    g.elapsedTime = b.deadline + 1; step(1);
    o['a contract past its time limit fails (recon: ' + b.state + ' ' + b.failWhy + ')'] = !g.contractById(b.id) && b.state === 'failed' && S().counts.failed >= 1 && g.stats.contractsFailed === S().counts.failed;
    o['failure message'] = radio.some(m => /CONTRACT FAILED/.test(m)) && g.notices.some(n => n.key === 'contract_' + b.id);
`);

await run(4, 'Rescue survivors: stranded group, shelter, rooftop, compound, prisoners; the estimated time', `
    g.elapsedTime = 2000;
    g.depositIncome = () => ({ scrap: 0, fuel: 0 });
    // stranded group
    const c = mk('rescue', 0); c.data.variant = 'group'; c.data.n = 4;
    const gid = 'ctr_' + c.id;
    o['no survivors before the contract is accepted'] = g.entities.filter(e => e.groupId === gid).length === 0;
    g.acceptContract(c.id);
    const grp = g.entities.filter(e => e.groupId === gid && e.category === 'survivor');
    o['accepting spawns the stranded group (4)'] = grp.length === 4 && grp.every(s => s.contractId === c.id);
    o['an estimated time they last is shown'] = /HOLDING OUT · THEY LAST ~\\d+:\\d\\d/.test(c.status);
    o['the infected are around them'] = zombiesNear(c.site.x, c.site.y, 450) >= 4;
    const sc0 = g.scrap, oil0 = g.fuel;
    near(c.site.x + 40, c.site.y);
    step(1);
    o['contact: the group joins the player — the contract is NOT complete and nothing is paid yet'] = c.state === 'active' && g.entities.filter(e => e.groupId === gid && e.faction === 'player').length === 4 && g.scrap === sc0 && /BRING THEM HOME · 0\\/4/.test(c.status);
    o['a fresh deadline for the way home'] = c.deadline > g.elapsedTime + 200;
    bringHome(gid); step(1);
    o['back at the Command Center: complete'] = c.state === 'done' && c.data.home === 4;
    o['paid in full: +' + (g.scrap - sc0) + ' Scrap, +' + (g.fuel - oil0) + ' Oil'] = Math.abs((g.scrap - sc0) - c.reward.scrap) <= 1 && Math.abs((g.fuel - oil0) - c.reward.oil) <= 1;
    o['statistics count the completed contract'] = g.stats.contracts === 1 && S().counts.done === 1;
    // timeout: the infected overrun them
    const t = mk('rescue', 0); t.data.variant = 'group'; t.data.n = 3;
    g.acceptContract(t.id);
    const tg = 'ctr_' + t.id;
    const z0 = zombiesNear(t.site.x, t.site.y, 80);
    g.elapsedTime = t.deadline + 0.5; step(1);
    o['when the time runs out the survivors are overrun (contract failed)'] = t.state === 'failed' && g.entities.filter(e => e.groupId === tg).length === 0 && zombiesNear(t.site.x, t.site.y, 80) >= z0 + 3;
    // sealed shelter
    g.elapsedTime = 2100;
    const s = mk('rescue', 0); s.data.variant = 'shelter'; s.data.n = 5;
    g.acceptContract(s.id);
    const sh = g.getEntityById(s.data.shelterId);
    o['a sealed shelter appears with 5 people inside'] = !!sh && sh.category === 'shelter' && sh.occupants.length === 5 && !sh.opened;
    const u = near(sh.x + 30, sh.y);
    g.openShelter(sh, u); step(1);
    o['breaching the shelter alone does not complete the rescue'] = s.state === 'active' && s.data.homeLeg === true;
    bringHome(sh.groupId); step(1);
    o['its people brought home do'] = s.state === 'done';
    // rooftop / compound / prisoners (risk 1+)
    const variant = (v) => mk('rescue', 1, (c) => c.data.variant === v);
    const r = variant('roof');
    if (r) {
        g.acceptContract(r.id);
        const camp = g.roofCampById(r.data.roofCampId);
        o['rooftop SOS: a stranded rooftop camp is created on accept'] = !!camp && r.data.total >= 2 && r.state === 'active';
    } else o['rooftop SOS: (no suitable roof near enough — skipped)'] = true;
    const cp = variant('compound');
    if (cp) {
        g.acceptContract(cp.id);
        const op = g.outposts.find(x => x.id === cp.data.outpostId);
        o['compound under siege: an armed compound appears, surrounded'] = !!op && cp.data.total >= 3 && zombiesNear(cp.site.x, cp.site.y, 420) >= 10;
    } else o['compound under siege: (no room — skipped)'] = true;
    // prisoners need a mercenary camp in range: make sure there is one
    if (!g.ctPrisonCamp(1)) { const p = g.ctPickSite(1, { clear: 60 }); if (p) { const m = g.createMercCamp({ c: Math.floor(p.x / T), r: Math.floor(p.y / T), name: 'Test Crew', raiders: 2, gunners: 1, marksmen: 0, towers: 0, maxMembers: 4, lootScrap: 100, lootFuel: 40 }); m.variant = 'outpost'; } }
    const pr = variant('prisoners');
    if (pr) {
        g.acceptContract(pr.id);
        const caps = g.entities.filter(e => e.captive && e.groupId === pr.data.groupId);
        o['prisoners: captives appear in pens of the camp on accept (' + caps.length + ')'] = caps.length >= 2 && pr.state === 'active';
        g.elapsedTime = pr.deadline + 0.5; step(1);
        o['prisoners: when the time runs out they are executed'] = pr.state === 'failed' && g.entities.filter(e => e.captive && e.groupId === pr.data.groupId).length === 0;
    } else o['prisoners: could not be planned'] = false;
    g.render(); o['the world renders with rescue markers'] = true;
`);

await run(5, 'Escort convoy: waits for an escort, DRIVE ON with one, delivered at the base edge / lost trucks', `
    g.elapsedTime = 2000;
    const c = mk('escort', 1);
    o['an escort contract can be planned'] = !!c;
    g.acceptContract(c.id);
    const vs = c.data.vehIds.map(id => g.getEntityById(id));
    o['a convoy of a Humvee and a truck appears'] = vs.length === 2 && vs.every(v => v && v.convoy && v.category === 'survivor' && v.faction === 'survivor' && v.vtype) && vs.filter(v => v.cargo).length === 1;
    clearZombiesNear(c.site.x, c.site.y, 6000);   // the movement itself is tested here, not the fight
    const p0 = vs.map(v => ({ x: v.x, y: v.y }));
    step(3);
    o['without an escort the convoy waits'] = vs.every((v, i) => Math.hypot(v.x - p0[i].x, v.y - p0[i].y) < 6) && /WAITING FOR ESCORT/.test(c.status);
    const lead = vs.find(v => v.convoyIdx === 0);
    const d0 = Math.hypot(lead.x - c.data.dest.x, lead.y - c.data.dest.y);
    const esc = near(lead.x + 60, lead.y + 30, 'rifleman'); esc.holdPosition = false;
    step(0.6); g.convoyOrder(c, 'go');
    const l0 = { x: lead.x, y: lead.y }, trace = [];
    for (let k = 0; k < 8; k++) { step(2); trace.push(Math.round(Math.hypot(lead.x - c.data.dest.x, lead.y - c.data.dest.y))); if (Math.hypot(esc.x - lead.x, esc.y - lead.y) > 200) { esc.x = lead.x + 50; esc.y = lead.y + 20; sync(); } }
    const d1 = Math.hypot(lead.x - c.data.dest.x, lead.y - c.data.dest.y);
    o['escorted, it drives toward the base (' + Math.round(d0) + ' → ' + trace.join(' → ') + ' px; moved ' + Math.round(Math.hypot(lead.x - l0.x, lead.y - l0.y)) + ' dbg ' + JSON.stringify({ n: vs.length, gap: vs.map(v => Math.round(Math.hypot(v.x - lead.x, v.y - lead.y))), alive: vs.map(v => g.entities.includes(v) && v.hp), path: lead.path ? lead.path.length : null, pi: lead.pathIndex, st: lead.stuckTimer, tile: [Math.floor(lead.x/T), Math.floor(lead.y/T)], dest: [Math.floor(c.data.dest.x/T), Math.floor(c.data.dest.y/T)], tr: vs.map(v => [Math.floor(v.x/T), Math.floor(v.y/T)]), esc: Math.round(Math.hypot(esc.x-lead.x, esc.y-lead.y)), escorted: c.data.escorted }) + ')'] = d1 < d0 - 80 && /DRIVING ON/.test(c.status);
    o['on its own it is slower than a rifleman walks (' + Math.round(lead.speed) + ' px/s)'] = lead.speed <= CONTRACTS.convoyPace && CONTRACTS.convoyPace < UNIT_DEFS.rifleman.speed;
    g.render(); o['the convoy renders'] = true;
    // delivered
    for (const v of vs) { v.x = c.data.dest.x + 40 + v.convoyIdx * 60; v.y = c.data.dest.y; }
    sync(); step(1);
    o['the lead at the hand-over point completes the contract and the convoy unloads (vehicles gone)'] = c.state === 'done' && vs.every(v => !g.entities.includes(v));
    // trucks destroyed
    const f = mk('escort', 2);
    g.acceptContract(f.id);
    for (const id of f.data.vehIds) { const v = g.getEntityById(id); if (v && v.cargo) g.killEntity(v, 'zombie'); }
    step(1);
    o['losing every supply truck fails the contract'] = f.state === 'failed' && /truck/i.test(f.failWhy);
    o['the escort Humvee turns back'] = f.data.vehIds.every(id => { const v = g.getEntityById(id); return !v || v._removed || !g.entities.includes(v); });
`);

await run(6, 'Retrieve cargo: pick it up, store it at the HQ = handed over', `
    g.elapsedTime = 2000;
    const c = mk('retrieve', 0);
    g.acceptContract(c.id);
    const rec = g.getItem(c.data.recId);
    o['a government item lies at the site (' + (rec && rec.type) + ')'] = !!rec && rec.state === 'ground' && GOV_ITEM_TYPES.includes(rec.type) && !!SpriteBank['item_' + rec.type];
    clearZombiesNear(c.site.x, c.site.y, 500);
    const ent = g.getEntityById(rec.entId);
    const u = near(ent.x + 30, ent.y); u.holdPosition = false;
    g.updateFogOfWar();
    g.orderPickup([u], ent);
    o['infantry picks it up'] = stepUntil(() => rec.state === 'carried', 20);
    step(1);
    o['once carried the locator deadline stops'] = c.deadline === null && /BRING IT TO THE HQ/.test(c.status);
    g.storeItemInHq(u, rec.id); step(1);
    o['stored at the HQ = handed over: contract complete, item consumed'] = c.state === 'done' && !g.getItem(rec.id) && !(g.hqItems || []).includes(rec.id);
    // … or simply carried up to the HQ
    const w = mk('retrieve', 0); g.acceptContract(w.id);
    const wr = g.getItem(w.data.recId), we = g.getEntityById(wr.entId), wu = near(we.x + 24, we.y); wu.holdPosition = false;
    clearZombiesNear(we.x, we.y, 500); g.updateFogOfWar(); g.orderPickup([wu], we);
    stepUntil(() => wr.state === 'carried', 20);
    wu.x = hq.x + 150; wu.y = hq.y + 40; wu.state = 'idle'; sync(); step(1);
    o['cargo carried to the HQ is handed over on arrival'] = w.state === 'done' && !g.getItem(wr.id);
    // a lost cargo
    const f = mk('retrieve', 0); g.acceptContract(f.id);
    const fr = g.getItem(f.data.recId);
    g.elapsedTime = f.deadline + 1; step(1);
    o['the locator dies on the ground: failed, the item disappears'] = f.state === 'failed' && !g.getItem(fr.id);
`);

await run(7, 'Assassination: only a kill by the player counts', `
    g.elapsedTime = 2000;
    const c = mk('assassin', 1);
    o['an assassination contract can be planned'] = !!c;
    g.acceptContract(c.id);
    const boss = g.getEntityById(c.data.bossId);
    o['the boss and bodyguards appear (boss ' + (boss && boss.maxHp) + ' HP)'] = !!boss && boss.boss && boss.maxHp >= 400 && g.entities.filter(e => e.contractId === c.id && e.category === 'merc').length >= 3;
    g.killEntity(boss, 'player'); step(1);
    o['killed by the player: complete'] = c.state === 'done';
    const f = mk('assassin', 1); g.acceptContract(f.id);
    g.killEntity(g.getEntityById(f.data.bossId), 'zombie'); step(1);
    o['killed by the infected: failed'] = f.state === 'failed' && /first/.test(f.failWhy);
`);

await run(8, 'Eliminate horde, recon, airdrop, burn the nest', `
    g.elapsedTime = 2000;
    const h = mk('horde', 1); g.acceptContract(h.id);
    const ids = h.data.ids.slice();
    o['the horde spawns (' + ids.length + ' of ' + h.data.n + ')'] = ids.length >= 30;
    for (const id of ids.slice(0, Math.floor(ids.length * 0.9) - 1)) { const z = g.getEntityById(id); if (z) g.killEntity(z, 'player'); }
    step(1);
    o['90% destroyed is not enough'] = h.state === 'active' && /INFECTED LEFT/.test(h.status);
    for (const id of ids) { const z = g.getEntityById(id); if (z && z.hp > 0 && g.entities.includes(z)) { g.killEntity(z, 'player'); break; } }
    for (const id of ids) { const z = g.getEntityById(id); if (z && z.hp > 0 && g.entities.includes(z) && h.data.ids.length > Math.max(2, Math.ceil(h.data.total * 0.08)) + 1) g.killEntity(z, 'player'); }
    step(1);
    o['92% destroyed completes it'] = h.state === 'done';
    // recon
    const r = mk('recon', 0); g.acceptContract(r.id);
    o['three recon points'] = r.data.pts.length === 3;
    for (const p of r.data.pts) near(p.x, p.y, 'sniper');
    g.updateFogOfWar(); step(1);
    o['seeing all three points completes the recon'] = r.state === 'done';
    // airdrop
    g.scrap = 500; g.fuel = 100;   // the bigger contract pay above fills the HQ store; crates need room (STORAGE FULL otherwise)
    const a = mk('airdrop', 0); o['airdrop accepted (' + JSON.stringify(radio.slice(-2)) + ')'] = g.acceptContract(a.id);
    const recs = a.data.recIds.map(id => g.getItem(id)), ents = recs.map(r => g.getEntityById(r.entId));
    o['three government crates lie at the site'] = recs.length === 3 && recs.every((r, i) => r && r.type === 'gov_crate' && r.state === 'ground' && ents[i]) && !!SpriteBank.item_gov_crate;
    clearZombiesNear(a.site.x, a.site.y, 600);
    const us = ents.map(en => { const u = near(en.x + 20, en.y); u.holdPosition = false; return u; });
    g.updateFogOfWar();
    us.forEach((u, i) => g.orderPickup([u], ents[i]));
    o['infantry picks them up'] = stepUntil(() => recs.every(r => r.state === 'carried'), 20);
    step(1);
    o['picking them up does not complete it (and the time limit stops)'] = a.state === 'active' && a.deadline === null;
    us[0].x = hq.x + 150; us[0].y = hq.y; us[0].state = 'idle'; sync(); step(1);
    o['one crate handed over at the HQ'] = a.state === 'active' && a.data.home === 1;
    us[1].x = hq.x - 150; us[1].y = hq.y; us[2].x = hq.x; us[2].y = hq.y + 150; us[1].state = us[2].state = 'idle'; sync(); step(1);
    o['all three at the HQ complete the airdrop'] = a.state === 'done' && recs.every(r => !g.getItem(r.id));
    // burn the nest
    const n = mk('hive', 2);
    if (n) {
        g.acceptContract(n.id);
        const hive = g.getEntityById(n.data.hiveId);
        g.killEntity(hive, 'player'); step(1);
        o['destroying the hive completes BURN THE NEST'] = n.state === 'done';
    } else o['burn the nest: (no New York hive in the band — skipped)'] = true;
`);

await run(9, 'Defend the relay: reach, hold against waves, the music turns tense', `
    g.elapsedTime = 2000;
    const c = mk('defend', 1); g.acceptContract(c.id);
    const t = g.getEntityById(c.data.towerId);
    o['a relay tower stands at the site'] = !!t && t.relay && t.category === 'fort' && t.faction === 'survivor' && t.maxHp === 3800;
    o['before your forces arrive: reach phase, the music stays calm'] = c.data.phase === 'reach' && !g.contractsTense() && g.musicDanger() === '';
    const u = near(t.x + 60, t.y);
    step(1);
    o['a unit next to it starts the upload (hold ' + c.data.hold + ' s)'] = c.data.phase === 'hold' && c.deadline === null && /UPLOAD/.test(c.status);
    o['while the relay is held the music is tense'] = g.contractsTense() && g.musicDanger() === 'contract';
    const zc = g.entities.filter(e => e.contractId === c.id && e.category === 'zombie').length;
    g.elapsedTime += 7; step(1);
    o['infected waves come at the tower'] = g.entities.filter(e => e.contractId === c.id && e.category === 'zombie').length > zc;
    g.render(); o['the tower renders'] = true;
    g.elapsedTime = c.data.holdEnd + 0.1; step(1);
    o['holding until the end completes it'] = c.state === 'done' && !g.contractsTense();
    const f = mk('defend', 1); g.acceptContract(f.id);
    near(f.site.x + 60, f.site.y); step(1);
    g.killEntity(g.getEntityById(f.data.towerId), 'zombie'); step(1);
    o['the tower destroyed: failed'] = f.state === 'failed';
`);

await run(10, 'Extract a scientist, pay with troops / items', `
    g.elapsedTime = 2000;
    const c = mk('vip', 1); g.acceptContract(c.id);
    const s = g.getEntityById(c.data.vipId);
    o['the scientist waits at the site'] = !!s && s.vip && s.category === 'survivor' && /Dr\\./.test(s.name);
    clearZombiesNear(c.site.x, c.site.y, 600);
    near(s.x + 40, s.y); step(1);
    const u = g.getEntityById(c.data.unitId);
    o['contact: the scientist joins the player'] = !!u && u.faction === 'player' && u.vip && c.state === 'active';
    u.x = hq.x + 120; u.y = hq.y + 60; sync(); step(1);
    o['brought to the Command Center: complete'] = c.state === 'done';
    const f = mk('vip', 1); g.acceptContract(f.id);
    g.killEntity(g.getEntityById(f.data.vipId), 'zombie'); step(1);
    o['the scientist killed: failed'] = f.state === 'failed';
    // rewards: ranked troops beside the HQ, an item into HQ storage
    const units0 = g.entities.filter(e => e.faction === 'player' && e.category === 'unit').length;
    const txt = g.payContract({ reward: { scrap: 100, oil: 50, troops: 'snipers', item: 'radprotect' }, site: { x: hq.x, y: hq.y } }, 1);
    const sn = g.entities.filter(e => e.faction === 'player' && e.type === 'sniper').slice(-2);
    o['special troops arrive beside the HQ, ranked Elite'] = g.entities.filter(e => e.faction === 'player' && e.category === 'unit').length === units0 + 2 && sn.every(x => g.vetOf(x).lv === 6 && Math.hypot(x.x - hq.x, x.y - hq.y) < 300);
    o['the special item goes into HQ storage'] = (g.hqItems || []).some(id => { const r = g.getItem(id); return r && r.type === 'radprotect'; }) && /IN HQ STORAGE/.test(txt);
    const abr = g.payContract({ reward: { scrap: 0, oil: 0, troops: 'abrams' }, site: { x: hq.x, y: hq.y } }, 1);
    o['a veteran Abrams can be paid too'] = g.entities.some(e => e.faction === 'player' && e.type === 'abrams' && g.vetOf(e).lv >= 4) && /ABRAMS/.test(abr);
`);

await run(11, 'Contracts screen, Control Panel, tracker, notification letter, Q / Esc', `
    g.elapsedTime = 160; S().nextAt = 0; step(1);
    g.endDialogue();
    const btn = document.getElementById('btn-contracts');
    o['the CONTRACTS button shows the waiting offers'] = btn.textContent.trim() === 'CONTRACTS (3)' && btn.classList.contains('ct-new');
    o['the Control Panel lists CONTRACTS (7 entries)'] = CONTROL_PANEL_ENTRIES.length === 7 && CONTROL_PANEL_ENTRIES.some(e => e.key === 'contracts');
    g.runControlPanelEntry('contracts');
    const modal = document.getElementById('contracts-modal');
    o['the Control Panel entry opens the screen'] = g.contractsOpen && getComputedStyle(modal).display !== 'none';
    o['three offer cards with ACCEPT / REJECT / VIEW'] = modal.querySelectorAll('#ctr-offers .ct-card').length === 3 && modal.querySelectorAll('#ctr-offers [data-ct-act="accept"]').length === 3 && modal.querySelectorAll('#ctr-offers [data-ct-act="reject"]').length === 3;
    o['cards show the risk and the reward'] = /RISK/.test(modal.querySelector('.ct-risk').textContent) && /REWARD: \\d+ SCRAP · \\d+ OIL/.test(modal.querySelector('.ct-reward').textContent);
    o['the dialogue waits under the screen'] = g.dialogueHeld();
    const id0 = S().offers[0].id;
    modal.querySelector('[data-ct-act="accept"][data-id="' + id0 + '"]').click();
    o['ACCEPT (click) starts the contract'] = !!g.contractById(id0) && modal.querySelectorAll('#ctr-active .ct-card').length === 1;
    const id1 = S().offers[0].id;
    modal.querySelector('[data-ct-act="reject"][data-id="' + id1 + '"]').click();
    o['REJECT (click) removes the offer'] = !g.contractOffer(id1) && S().counts.rejected === 1;
    o['the history line counts it'] = /REJECTED 1/.test(modal.querySelector('.ct-sum').textContent);
    const k = new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true }); window.dispatchEvent(k); document.dispatchEvent(k);
    o['Q closes the screen'] = !g.contractsOpen && getComputedStyle(modal).display === 'none';
    g.refreshContractTracker(true);
    const trk = document.getElementById('contract-tracker');
    o['the tracker lists the active contract in the left column'] = !trk.classList.contains('off') && trk.querySelectorAll('.ctk-row').length === 1;
    const cam0 = { x: g.cam.x, y: g.cam.y };
    trk.querySelector('.ctk-row').click();
    o['a tracker row centres the camera on it'] = g.cam.x !== cam0.x || g.cam.y !== cam0.y;
    btn.click();
    o['the CONTRACTS button opens the screen'] = g.contractsOpen;
    const e2 = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }); window.dispatchEvent(e2); document.dispatchEvent(e2);
    o['Esc closes it'] = !g.contractsOpen;
    // WASD does not move the camera while the screen is open
    g.openContracts(); const cx = g.cam.x; g.keys.KeyD = true; g.updateCamera(0.5); g.keys.KeyD = false;
    o['WASD is paused while it is open'] = g.cam.x === cx;
    g.closeContracts();
    // the notification letter's action
    const nt = g.notices.find(n => n.key === 'contract_offers');
    g.openNotice(nt.id);
    const act = document.querySelector('#notice-letter .nl-act');
    o['the letter has an OPEN CONTRACTS button'] = !!act && act.style.display !== 'none' && /OPEN CONTRACTS/.test(act.textContent);
    act.click();
    o['it opens the contracts screen'] = g.contractsOpen && !g._noticeOpen;
    g.closeContracts();
    // the cheat row
    g.openCheatMenu ? g.openCheatMenu() : null;
    o['the cheat menu has a CONTRACT OFFER row'] = !!document.getElementById('cheat-ct-go') || typeof g.buildContractCheatRow === 'function';
    // the Secretary's portrait
    const pc = portraitCanvas(DIALOGUE_SPEAKERS.secretary.portrait, 0, false);
    o['the Secretary has a generated portrait (suit)'] = pc && pc.width === 64 && !!PORTRAIT_CLOTH.suit;
`);

await run(12, 'Save / load and older saves', `
    g.elapsedTime = 2000;
    const a = mk('horde', 0); g.acceptContract(a.id);
    const b = mk('rescue', 0); b.data.variant = 'group'; b.data.n = 3; g.acceptContract(b.id);
    mk('airdrop', 0);
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    o['contracts are saved'] = !!data.state.contracts && data.state.contracts.active.length === 2 && data.state.contracts.offers.length === 1;
    o['transients are not saved'] = !('contractsOpen' in data.state) && !Object.keys(data.state).some(k => k.startsWith('_ctr'));
    g.restoreGame(data);
    g.paused = true;
    o['after loading the contracts are back'] = S().active.length === 2 && S().offers.length === 1 && !!g.contractById(a.id) && !!g.contractById(b.id);
    o['the survivors of the rescue are still tagged'] = g.entities.filter(e => e.contractId === b.id && e.category === 'survivor').length === 3;
    near(b.site.x + 40, b.site.y); step(1); bringHome('ctr_' + b.id); step(1);
    o['a loaded rescue still completes'] = S().history.some(h => h.id === b.id && h.how === 'done');
    // an older save (no contracts)
    delete data.state.contracts;
    g.restoreGame(data);
    g.paused = true;
    o['an older save starts the director: first offers 2:30 after loading'] = S().active.length === 0 && Math.abs(S().nextAt - (g.elapsedTime + CONTRACTS.firstAt)) < 1;
`);

await run(13, 'Soundtrack: settings, mood, original tracks', `
    o['music is ON at 60% by default'] = DEFAULT_SETTINGS.music === true && DEFAULT_SETTINGS.musicVol === 60;
    o['several original tracks: calm, tense and a menu theme'] = MUSIC_TRACKS.filter(t => t.mood === 'calm').length >= 3 && MUSIC_TRACKS.filter(t => t.mood === 'tense').length >= 3 && MUSIC_TRACKS.some(t => t.mood === 'menu');
    o['the top-bar button shows MUSIC: ON'] = document.getElementById('btn-music').textContent.trim() === 'MUSIC: ON';
    g.toggleMusic(false);
    o['the button turns it OFF (setting saved)'] = g.settings.music === false && music.state().enabled === false && document.getElementById('btn-music').textContent.trim() === 'MUSIC: OFF' && JSON.parse(localStorage.getItem('deadzone_settings') || '{}').music === false;
    g.toggleMusic(true);
    o['and back ON'] = g.settings.music === true && music.state().enabled === true;
    g.settings.musicVol = 25; g.applyMusicSettings();
    o['the volume setting applies'] = music.state().vol === 25 && document.getElementById('set-musicvol-val').textContent === '25%';
    o['settings rows exist (MUSIC, MUSIC VOLUME)'] = !!document.getElementById('set-music') && document.getElementById('set-musicvol').type === 'range';
    // mood (a quiet world: no horde marching, nobody at the gates)
    g.paused = false; g.waveGroups = []; clearZombiesNear(hq.x, hq.y, 2400);
    o['quiet times: calm'] = g.musicMood() === 'calm';
    g.startRandomEvent('fog', true);
    o['a hazardous event (level II+): tense'] = g.musicDanger() === 'event' && g.musicMood() === 'tense';
    g.forceEndRandomEvent();
    o['tense music holds a while after the danger'] = g.musicMood() === 'tense';
    g._musicClock = (g._musicClock || 0) + MUSIC_MOOD.hold + 1;
    o['then calm again'] = g.musicMood() === 'calm';
    for (let k = 0; k < 14; k++) g.createZombie('walker', hq.x + 200 + k * 6, hq.y + 150, false);
    sync();
    o['the infected crowding the HQ: tense'] = g.musicDanger() === 'crowd';
    g.homeOpen = true;
    o['main menu: the menu theme'] = g.musicMood() === 'menu';
    g.homeOpen = false;
    // the tracks really make sound (offline render, every track)
    let ok = true, why = '';
    for (const t of MUSIC_TRACKS) {
        const oc = new OfflineAudioContext(1, 22050 * 4, 22050);
        const n = music.renderInto(oc.destination, t.id, 3.8);
        const buf = await oc.startRendering();
        const d = buf.getChannelData(0);
        let peak = 0, rms = 0;
        for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; rms += d[i] * d[i]; }
        rms = Math.sqrt(rms / d.length);
        if (!(n > 10 && rms > 0.005 && peak < 1.0)) { ok = false; why += t.id + ' n' + n + ' rms' + rms.toFixed(4) + ' peak' + peak.toFixed(2) + ' '; }
    }
    o['every track renders audible, unclipped 8-bit audio ' + why] = ok;
    // two tracks differ
    const a1 = new OfflineAudioContext(1, 22050 * 2, 22050), a2 = new OfflineAudioContext(1, 22050 * 2, 22050);
    music.renderInto(a1.destination, 'ashfall', 2); music.renderInto(a2.destination, 'surge', 2);
    const [b1, b2] = [await a1.startRendering(), await a2.startRendering()];
    let diff = 0; const x1 = b1.getChannelData(0), x2 = b2.getChannelData(0); for (let i = 0; i < x1.length; i += 7) diff += Math.abs(x1[i] - x2[i]);
    o['different songs sound different'] = diff > 5;
    o['nothing of the music is saved'] = !Object.keys(g.serializeGame().state).some(k => k.startsWith('_music'));
`);

await run(14, 'Artillery blast radius halved', `
    o['howitzer splash 76 → 38'] = BUILDING_DEFS.artillery.splash === 38;
    o['towed mortar splash 50 → 25 (stays the weaker gun)'] = VEHICLE_DEFS.mortar.splash === 25 && VEHICLE_DEFS.mortar.splash < BUILDING_DEFS.artillery.splash;
    const p = g.evGroundPoint(hq.x + 180, hq.y + 120, 4);
    const art = g.createBuilding('artillery', p.x, p.y, true);
    art.splash = 76;
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame(data); g.paused = true;
    const a2 = g.entities.find(e => e.type === 'artillery' && e.faction === 'player');
    o['saves with the old blast load with the new one'] = !!a2 && a2.splash === 38;
`);

await run(15, 'Contracts fixes: rewards, survivors hold out, bonus objectives, weather & contract cheats', `
    g.elapsedTime = 2000;
    g.depositIncome = () => ({ scrap: 0, fuel: 0 });
    // --- rewards
    let minOil = 1e9, minScrap = 1e9, sumOil = 0;
    for (let k = 0; k < 3000; k++) { const r = g.ctRollReward({ type: 'recon', risk: 0 }); minOil = Math.min(minOil, r.oil); minScrap = Math.min(minScrap, r.scrap); sumOil += r.oil; }
    o['the easiest contract (LOW recon) pays at least 200 Oil (min ' + minOil + ', avg ' + Math.round(sumOil / 3000) + ') and 350 Scrap (min ' + minScrap + ')'] = minOil === 200 && minScrap >= 350 && sumOil / 3000 < 240;
    let avgS = 0; for (let k = 0; k < 600; k++) avgS += g.ctRollReward({ type: 'rescue', risk: 0 }).scrap; avgS /= 600;
    o['a LOW rescue pays modestly (avg ' + Math.round(avgS) + ' Scrap)'] = avgS > 340 && avgS < 480;
    const oil0 = g.fuel; g.payContract({ reward: { scrap: 600, oil: 320 }, site: { x: hq.x, y: hq.y } }, 0.4);
    o['a partly saved rescue still pays at least 200 Oil (+' + Math.round(g.fuel - oil0) + ')'] = Math.round(g.fuel - oil0) >= 200;
    const tier = [0, 1, 2, 3].map(r => { let m = 1e9, x = 0; for (let k = 0; k < 800; k++) { const v = g.ctRollReward({ type: 'rescue', risk: r, lvl: 1 }).oil; m = Math.min(m, v); x = Math.max(x, v); } return [m, x]; });
    o['Oil by risk tier rises from the 200 minimum (' + tier.map(t => t.join('–')).join(' / ') + ')'] = tier[0][0] >= 200 && tier.every((t, i) => !i || (t[0] > tier[i - 1][0] && t[1] > tier[i - 1][1])) && tier[3][1] < 800;

    // --- survivors hold out until your forces arrive
    const c = mk('rescue', 1); c.data.variant = 'group'; c.data.n = 5; g.acceptContract(c.id);
    const gid = 'ctr_' + c.id;
    const grp = () => g.entities.filter(e => e.groupId === gid && e.category === 'survivor');
    o['the stranded group holds out (protected)'] = grp().length === 5 && grp().every(e => e.ctHold === true && g.ctProtected(e));
    // the infected right on top of them, awake and angry
    for (const s of grp()) for (let k = 0; k < 3; k++) { const z = g.createZombie('runner', s.x + 12 + k * 4, s.y + 6, true); z.hiveGoal = { x: s.x, y: s.y }; z.hiveGoalTime = 60; }
    sync();
    const hp0 = grp().reduce((a, e) => a + e.hp, 0);
    step(25);
    o['25 s among the infected: nobody dies or is even hurt (' + grp().length + ' alive)'] = grp().length === 5 && grp().reduce((a, e) => a + e.hp, 0) === hp0 && grp().every(e => !e.infected);
    const zs = g.createZombie('walker', grp()[0].x + 30, grp()[0].y, true); sync();
    o['the infected do not pick them as a target'] = !!zs && !grp().includes(g.findZombieTarget(zs, 300, false));
    const m0 = g.createMerc('raider', c.site.x + 60, c.site.y, null);
    o['nor do mercenaries'] = !g.hostileCandidateOk(m0, grp()[0], false); g.removeEntityQuiet(m0);
    g.damageEntity(grp()[0], 500, 'zombie');
    o['direct damage and infection do nothing while they hold out'] = grp()[0].hp > 0 && grp()[0].hp === grp()[0].maxHp && g.tryInfect(grp()[0], 1) === false;
    o['the card says they are holding out, with the time they last'] = /HOLDING OUT · THEY LAST/.test(c.status);
    // contact: they join, with a grace of CONTRACTS.grace seconds
    const res = near(c.site.x + 30, c.site.y + 20); res.hp = res.maxHp = 1e6;
    step(1);
    const joined = g.entities.filter(e => e.groupId === gid && e.faction === 'player');
    o['contact: the 5 join you, covered for ' + CONTRACTS.grace + ' s'] = c.state === 'active' && joined.length === 5 && joined.every(e => (e.ctSafeUntil - g.elapsedTime) > CONTRACTS.grace - 2);
    g.elapsedTime += CONTRACTS.grace + 1;
    const j = joined[0], jh = j.hp; g.damageEntity(j, 5, 'zombie');
    o['after the grace they can be hurt again'] = j.hp < jh && !g.ctProtected(j);
    bringHome(gid); step(1);
    // timeout still overruns them
    const t = mk('rescue', 0); t.data.variant = 'group'; t.data.n = 3; g.acceptContract(t.id);
    g.elapsedTime = t.deadline + 0.5; step(1);
    o['when the estimate runs out they are still overrun'] = t.state === 'failed' && g.entities.filter(e => e.groupId === 'ctr_' + t.id).length === 0;
    // shelter people get the grace on breach
    const sc = mk('rescue', 0); sc.data.variant = 'shelter'; sc.data.n = 4; g.acceptContract(sc.id);
    const sh = g.getEntityById(sc.data.shelterId); g.openShelter(sh, near(sh.x + 30, sh.y));
    o['a breached contract shelter: its people get the grace'] = g.entities.filter(e => e.groupId === sh.groupId && e.faction === 'player').every(e => g.ctProtected(e)) && g.entities.filter(e => e.groupId === sh.groupId && e.faction === 'player').length === 4;
    bringHome(sh.groupId); step(1);
    // the scientist hides safely until contact
    const v = mk('vip', 1); g.acceptContract(v.id);
    const vs = g.getEntityById(v.data.vipId);
    g.damageEntity(vs, 9999, 'zombie'); step(1);
    o['the scientist is safe until contact'] = v.state === 'active' && vs.hp > 0 && vs.ctHold;
    // the convoy is intact until the escort first arrives, then on its own
    const e = mk('escort', 1); g.acceptContract(e.id);
    const truck = e.data.vehIds.map(id => g.getEntityById(id)).find(x => x.cargo);
    g.damageEntity(truck, 99999, 'zombie'); step(1);
    o['the stranded convoy is intact before the escort arrives'] = e.state === 'active' && truck.hp === truck.maxHp && truck.ctHold;
    const esc = near(truck.x + 60, truck.y + 30); step(1);
    o['the escort reaches it: the hold ends (grace)'] = !truck.ctHold && truck.ctSafeUntil > g.elapsedTime;
    g.elapsedTime += CONTRACTS.grace + 1; g.damageEntity(truck, 50, 'zombie');
    o['then the convoy can be hit'] = truck.hp < truck.maxHp;
    // compound defenders hold out too
    const cp = mk('rescue', 1, (x) => x.data.variant === 'compound');
    if (cp) { g.acceptContract(cp.id); const def = g.entities.filter(x => x.groupId === cp.data.groupId && x.category === 'survivor'); o['compound defenders hold out (' + def.length + ')'] = def.length >= 3 && def.every(x => x.ctHold); }
    else o['compound: (no room — skipped)'] = true;
    // abandoning releases the hold (nobody stays immortal)
    if (cp) { g.abandonContract(cp.id); o['abandoned: nobody stays protected'] = g.entities.filter(x => x.groupId === cp.data.groupId).every(x => !x.ctHold); }

    // --- bonus objectives
    const clearActive = () => { for (const a of S().active.slice()) g.abandonContract(a.id); };
    clearActive();
    for (const ty of CONTRACT_TYPE_ORDER) {
        const pool = new Set(); for (let k = 0; k < 40; k++) { const x = { type: ty, risk: 1, limit: 300, data: { trucks: 2 }, reward: { scrap: 1000, oil: 400 } }; const b = g.ctRollBonus(x); if (b) pool.add(b.k); }
        o['bonus of ' + ty + ' only from its own pool (' + [...pool] + ')'] = pool.size > 0 && [...pool].every(k => CONTRACT_BONUS_POOL[ty].includes(k));
    }
    o['no SWIFT bonus without a time limit, no FULL DELIVERY with one truck'] = [...Array(60)].every(() => { const b = g.ctRollBonus({ type: 'escort', risk: 1, limit: 0, data: { trucks: 1 }, reward: { scrap: 1000, oil: 400 } }); return !b || (b.k !== 'fast' && b.k !== 'trucks'); });
    o['no bonus pays more than half of the reward'] = CONTRACT_TYPE_ORDER.every(ty => [...Array(60)].every(() => { const w = { scrap: 350 + Math.floor(Math.random() * 60) * 10, oil: 200 + Math.floor(Math.random() * 40) * 10 }, b = g.ctRollBonus({ type: ty, risk: 1, limit: 300, data: { trucks: 2 }, reward: w }); return !b || (b.scrap <= w.scrap / 2 && b.oil <= w.oil / 2 && b.scrap >= w.scrap * 0.2 && b.oil >= w.oil * 0.2); }));
    const withBonus = (type, risk, k, ok) => { const x = mk(type, risk, ok); x.bonus = g.ctRollBonus(x); let n = 0; while (x.bonus.k !== k && n++ < 200) x.bonus = g.ctRollBonus(x); return x; };
    // NOBODY LEFT BEHIND earned: paid on top
    const b1 = withBonus('rescue', 0, 'all'); b1.data.variant = 'group'; b1.data.n = 3; g.acceptContract(b1.id);
    const sc1 = g.scrap, oi1 = g.fuel;
    near(b1.site.x + 30, b1.site.y); step(1); bringHome('ctr_' + b1.id); step(1);
    o['NOBODY LEFT BEHIND earned: reward + bonus paid (+' + Math.round(g.scrap - sc1) + ' / +' + Math.round(g.fuel - oi1) + ')'] = b1.state === 'done' && b1.bonus.st === 'met' && Math.abs((g.scrap - sc1) - (b1.reward.scrap + b1.bonus.scrap)) <= 1 && Math.abs((g.fuel - oi1) - (b1.reward.oil + b1.bonus.oil)) <= 1 && /BONUS NOBODY LEFT BEHIND EARNED/.test(S().history[0].reward);
    // NO AIRCRAFT lost when a helicopter comes near
    const b2 = withBonus('recon', 0, 'noair'); g.acceptContract(b2.id);
    step(1); o['NO AIRCRAFT open while no aircraft is near'] = b2.bonus.st === 'open';
    const heli = g.createVehicle('blackhawk', b2.site.x + 200, b2.site.y); sync(); g._samAir = null; g._samAirAt = -1;
    step(1);
    o['a helicopter near the site loses the NO AIRCRAFT bonus'] = b2.bonus.st === 'failed' && radio.some(m => /BONUS LOST/.test(m));
    g.removeEntityQuiet(heli);
    for (const p of b2.data.pts) near(p.x, p.y, 'sniper');
    g.updateFogOfWar(); step(1);
    o['the contract still pays without the bonus'] = b2.state === 'done' && !/BONUS/.test(S().history[0].reward);
    // NO CASUALTIES lost when a unit dies near the site
    const b3 = withBonus('horde', 0, 'nolosses'); g.acceptContract(b3.id);
    const vic = near(b3.site.x + 100, b3.site.y); g.killEntity(vic, 'merc');
    o['a unit lost near the site loses NO CASUALTIES'] = b3.bonus.st === 'failed';
    clearActive();
    // PERSONAL TOUCH: infantry killing blow
    const b4 = withBonus('assassin', 1, 'infantry'); g.acceptContract(b4.id);
    const rif = near(hq.x + 100, hq.y + 80);
    g._dmgBy = rif; g.killEntity(g.getEntityById(b4.data.bossId), 'player'); g._dmgBy = null; step(1);
    o['PERSONAL TOUCH earned by an infantry kill'] = b4.state === 'done' && b4.bonus.st === 'met';
    const b5 = withBonus('assassin', 1, 'infantry'); g.acceptContract(b5.id);
    g.killEntity(g.getEntityById(b5.data.bossId), 'player'); step(1);
    o['PERSONAL TOUCH lost when it was not infantry (artillery etc.)'] = b5.state === 'done' && b5.bonus.st === 'failed';
    clearActive();
    // SWIFT
    const b6 = withBonus('airdrop', 0, 'fast'); g.acceptContract(b6.id);
    g.elapsedTime += b6.bonus.time + 1; step(1);
    o['SWIFT lost when too slow (' + b6.bonus.text + ')'] = b6.bonus.st === 'failed';
    // INTACT relay
    const b7 = withBonus('defend', 1, 'intact'); g.acceptContract(b7.id);
    const tw = g.getEntityById(b7.data.towerId); near(tw.x + 60, tw.y); step(1);
    tw.hp = tw.maxHp * 0.5; g.elapsedTime = b7.data.holdEnd + 0.1; step(1);
    o['INTACT lost with the tower at 50%'] = b7.state === 'done' && b7.bonus.st === 'failed';
    // the cards show the bonus
    g.newContractBatch(true); g.endDialogue(); g.openContracts();
    const bl = document.querySelectorAll('#ctr-offers .ct-bonus');
    o['offer cards show the bonus objective (' + (bl[0] && bl[0].textContent) + ')'] = bl.length >= 1 && /BONUS .+\\(\\+\\d+ SCRAP · \\+\\d+ OIL\\)/.test(bl[0].textContent);
    g.closeContracts();
    // saved with the contract
    clearActive(); const sv = mk('rescue', 0); sv.data.variant = 'group'; sv.data.n = 2; g.acceptContract(sv.id);
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    o['bonuses and the hold are saved'] = data.state.contracts.offers.every(x => !x.bonus || x.bonus.k) && JSON.stringify(data).includes('"ctHold":true');

    // --- cheat menu: every weather, time of day, a chosen contract offer
    g.toggleCheatMenu(true);
    const ws = document.getElementById('cheat-weather-select'), ts = document.getElementById('cheat-tod-select');
    const wvals = ws ? [...ws.options].map(x => x.value) : [];
    o['the WEATHER dropdown lists every weather + the 3 fogs (' + wvals.join(',') + ')'] = WEATHER.kinds.every(k => wvals.includes(k)) && ['auto', 'fog0', 'fog1', 'fog2'].every(k => wvals.includes(k));
    const pick = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change')); };
    let allShown = true, shown = [];
    for (const k of WEATHER.kinds) { pick(ws, k); g._rFrame = (g._rFrame || 0) + 1; const a = g.atmosphere(); shown.push(a.kind || k); if ((a.kind || '') !== k) allShown = false; }
    o['each weather can be shown (' + shown.join(',') + ')'] = allShown;
    pick(ws, 'fog2');
    o['a fog choice starts the Foggy Weather event at that strength'] = g.randomEvents.active && g.randomEvents.active.key === 'fog' && g.randomEvents.active.data.tier === 2 && ws.value === 'fog2';
    pick(ws, 'clear');
    o['another weather lifts the fog'] = !g.randomEvents.active && g.atmState().force.kind === 'clear';
    pick(ws, 'auto');
    o['AUTO returns to the schedule'] = g.atmState().force === null && ws.value === 'auto';
    pick(ts, '0.5');
    o['TIME OF DAY: noon'] = Math.abs(g.timeOfDay() - 0.5) < 0.01 && ts.value === '0.5';
    pick(ts, '0'); o['midnight'] = g.timeOfDay() < 0.01 || g.timeOfDay() > 0.99;
    pick(ts, 'auto'); o['time back to the clock'] = g.atmState().todOff === 0;
    const ty = document.getElementById('cheat-ct-type'), rk = document.getElementById('cheat-ct-risk'), go = document.getElementById('cheat-ct-go');
    o['the CONTRACT OFFER row has type + risk dropdowns'] = !!ty && !!rk && ty.options.length === 11 && rk.options.length === 5;
    const n0 = S().offers.length;
    ty.value = 'escort'; rk.value = '2'; go.click();
    const last = S().offers[S().offers.length - 1];
    o['OFFER: one ESCORT at HIGH risk is added (' + (last && last.type + '/' + last.risk) + ')'] = S().offers.length === Math.min(6, n0 + 1) && last.type === 'escort' && last.risk === 2;
    ty.value = 'recon'; rk.value = '3'; go.click();
    const l2 = S().offers[S().offers.length - 1];
    o['a risk outside the type\\'s range is clamped (recon EXTREME → ' + l2.risk + ')'] = l2.type === 'recon' && l2.risk === 2;
    ty.value = ''; rk.value = ''; go.click();
    o['3 RANDOM: a new batch of three'] = S().offers.length === 3;
    ty.value = ''; rk.value = '1'; go.click();
    o['3 RANDOM at MODERATE risk'] = S().offers.length === 3 && S().offers.every(x => x.risk >= 1);
    g.toggleCheatMenu(false);
`);

await run(16, 'Contracts update 2: bringing people home, convoy orders, threat level', `
    g.elapsedTime = 2000; g.depositIncome = () => ({ scrap: 0, fuel: 0 });
    // --- only those who get home are paid for; losing everyone fails
    const c = mk('rescue', 0); c.data.variant = 'group'; c.data.n = 4; g.acceptContract(c.id);
    const gid = 'ctr_' + c.id;
    near(c.site.x + 30, c.site.y); step(1);
    clearZombiesNear(c.site.x, c.site.y, 900);
    const mine = () => g.entities.filter(e => e.groupId === gid && e.faction === 'player');
    const [a, b, d, e] = mine();
    a.x = hq.x + 100; a.y = hq.y + 100; a.state = 'idle'; sync(); step(1);
    o['one home, three still out: not paid'] = c.state === 'active' && c.data.home === 1 && /1\\/4 AT THE HQ/.test(c.status);
    g.issueOrders([b], { kind: 'toHQ' }, false);
    b.x = hq.x + 80; b.y = hq.y + 60; b.state = 'returnhq'; sync(); step(2);
    o['a survivor near the HQ (or delivered there) counts once (' + c.data.home + ')'] = c.data.home === 2;
    g.killEntity(d, 'merc');
    // the last one rides home in a truck
    const v = g.createVehicle('mrap', e.x + 20, e.y, { noCrew: true }); g.removeEntityQuiet(e); (v.passengers = v.passengers || []).push(e); sync();
    step(1);
    o['aboard a vehicle far away = still out'] = c.state === 'active' && c.data.home === 2;
    const s0 = g.scrap;
    v.x = hq.x + 180; v.y = hq.y + 160; sync(); step(1);
    o['the vehicle at the HQ brings the last one home: 3 of 4 paid (' + c.endText + ')'] = c.state === 'done' && Math.abs(c.data.payFactor - 0.75) < 0.01 && g.scrap - s0 < c.reward.scrap;
    const f = mk('rescue', 0); f.data.variant = 'group'; f.data.n = 2; g.acceptContract(f.id);
    near(f.site.x + 30, f.site.y); step(1);
    for (const u of g.entities.filter(x => x.groupId === 'ctr_' + f.id && x.faction === 'player')) g.killEntity(u, 'zombie');
    step(1);
    o['nobody gets home: failed, no pay'] = f.state === 'failed' && /None of the survivors/.test(f.failWhy);
    const l = mk('rescue', 0); l.data.variant = 'group'; l.data.n = 2; g.acceptContract(l.id);
    near(l.site.x + 30, l.site.y); step(1);
    g.elapsedTime = l.deadline + 0.5; step(1);
    o['ditched on the way (time up): failed'] = l.state === 'failed';

    // --- convoy
    const q = mk('escort', 1);
    // no unit left over from the checks above may stand at the convoy's place (it would count as contact)
    for (const n of g.entities.filter(x => x.faction === 'player' && (x.category === 'unit' || x.category === 'vehicle') && Math.hypot(x.x - q.site.x, x.y - q.site.y) < 1000)) g.removeEntityQuiet(n);
    sync(); g.acceptContract(q.id);
    clearZombiesNear(q.site.x, q.site.y, 9000);
    const vs = q.data.vehIds.map(id => g.getEntityById(id)), lead = vs.find(x => x.convoyIdx === 0);
    o['orders before contact are refused'] = g.convoyOrder(q, 'go') === false;
    const esc = near(lead.x + 70, lead.y + 20); esc.holdPosition = false; step(1);
    o['the convoy falls in behind the unit that reached it'] = q.data.met && q.data.mode === 'follow' && q.data.followId === esc.id && /FOLLOWING/.test(q.status);
    // walk ahead: the convoy keeps up without overtaking
    const way = g.evPointOnBearing(lead.x, lead.y, Math.atan2(q.data.dest.y - lead.y, q.data.dest.x - lead.x), [520, 440, 600, 360]);
    const L0 = { x: lead.x, y: lead.y };
    g.issueOrders([esc], { kind: 'move', x: way.x, y: way.y }, false);
    let maxGap = 0, minGap = 1e9;
    for (let k = 0; k < 40; k++) { clearZombiesNear(lead.x, lead.y, 1500); step(0.5); const gp = Math.hypot(esc.x - lead.x, esc.y - lead.y); if (k > 6) { maxGap = Math.max(maxGap, gp); minGap = Math.min(minGap, gp); } }
    o['it follows along (moved ' + Math.round(Math.hypot(lead.x - L0.x, lead.y - L0.y)) + ' px, gap ' + Math.round(minGap) + '–' + Math.round(maxGap) + ')'] = Math.hypot(lead.x - L0.x, lead.y - L0.y) > 120 && maxGap < 640;   // the vehicles have to turn round first
    for (let k = 0; k < 6; k++) { clearZombiesNear(lead.x, lead.y, 1500); step(1); }
    o['it has caught up with the leader (' + Math.round(Math.hypot(esc.x - lead.x, esc.y - lead.y)) + ' px)'] = Math.hypot(esc.x - lead.x, esc.y - lead.y) < 260;
    const P1 = { x: lead.x, y: lead.y }; step(3);
    o['the leader stops, the convoy stops behind it'] = Math.hypot(lead.x - P1.x, lead.y - P1.y) < 12;
    // STOP
    g.selectedIds = new Set([lead.id]); g.updateCommandGrid();
    const labels = [...document.querySelectorAll('#command-grid .cmd-btn')].map(x => x.textContent);
    o['the selected convoy has STOP / FOLLOW / DRIVE ON (' + labels.length + ')'] = ['STOP CONVOY', 'FOLLOW UNIT', 'DRIVE ON'].every(t => labels.some(x => x.includes(t)));
    o['none of them on W / A / S / D / Q'] = [...document.querySelectorAll('#command-grid .cmd-btn')].every(x => !['W', 'A', 'S', 'D', 'Q'].includes(x.dataset.hotkey));
    document.querySelector('#command-grid .cmd-btn[data-hotkey="H"]').click();
    esc.x += 500; sync(); const P2 = { x: lead.x, y: lead.y }; step(4);
    o['STOP: it stays although its leader walks off'] = q.data.mode === 'hold' && /HALTED/.test(q.status) && Math.hypot(lead.x - P2.x, lead.y - P2.y) < 14;
    // FOLLOW another unit by clicking it
    const u2 = near(lead.x + 150, lead.y); step(0.6);
    g.convoyFollowCommand(q);
    o['FOLLOW with no troops selected asks for a unit'] = g.targetingMode === 'convoy_follow';
    g.confirmConvoyFollow(u2.x, u2.y);
    o['clicking one makes the convoy follow it'] = q.data.mode === 'follow' && q.data.followId === u2.id && !g.targetingMode;
    g.convoyFollowCommand(q); g.cancelActiveAction();
    o['Q cancels the choice'] = !g.targetingMode && q.data.followId === u2.id;
    // right-click with troops selected
    g.selectedIds = new Set([esc.id]); esc.x = lead.x - 60; esc.y = lead.y + 30; sync(); g.updateFogOfWar();
    g.issueRightClickOrder(lead.x, lead.y);
    o['right-clicking the convoy with troops selected: it follows them'] = q.data.followId === esc.id;
    g.selectedIds = new Set([lead.id]); g.issueRightClickOrder(u2.x, u2.y);
    o['right-clicking a unit with the convoy selected: it follows that unit'] = q.data.followId === u2.id;
    // tracker buttons
    g.refreshContractTracker(true);
    const hold = document.querySelector('#contract-tracker .ctk-cv[data-cv="hold"]');
    hold.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    o['the tracker has convoy buttons too'] = document.querySelectorAll('#contract-tracker .ctk-cv').length === 3 && q.data.mode === 'hold';
    // DRIVE ON waits when nobody is near
    g.convoyOrder(q, 'go'); esc.x = u2.x = hq.x + 120; esc.y = u2.y = hq.y + 120;
    for (const n of g.entities.filter(x => x.faction === 'player' && (x.category === 'unit' || x.category === 'vehicle') && Math.hypot(x.x - lead.x, x.y - lead.y) < 700)) g.removeEntityQuiet(n);
    sync(); step(2); const P3 = { x: lead.x, y: lead.y }; step(4);
    o['DRIVE ON waits when no unit of yours is near'] = /WAITING FOR ESCORT/.test(q.status) && Math.hypot(lead.x - P3.x, lead.y - P3.y) < 10;
    // the leader dies
    const u3 = near(lead.x + 90, lead.y); step(0.6); g.convoyOrder(q, 'follow', u3); g.killEntity(u3, 'merc'); step(1);
    o['its leader killed: the convoy holds and tells you'] = q.data.mode === 'hold' && radio.some(m => /LEADING THE CONVOY IS GONE/.test(m));
    g.render(); o['it renders'] = true;
    const sv = JSON.parse(JSON.stringify(g.serializeGame()));
    o['the convoy orders are saved'] = sv.state.contracts.active.some(x => x.type === 'escort' && x.data.mode === 'hold') && !('_ctrFollow' in sv.state);

    // --- threat level
    const lv = (t) => { g.elapsedTime = t; return g.ctLevel(); };
    o['threat level 1 at the start, +1 every 7.5 min, 10 at most'] = lv(100) === 1 && lv(460) === 2 && lv(2000) === 5 && lv(9999) === 10;
    o['half the enemies early, more than double late'] = g.ctFoes({ lvl: 1 }, 20) === 10 && g.ctFoes({ lvl: 10 }, 20) === 46 && g.ctFoes({}, 20) === 20;
    for (const x of S().active.slice()) g.abandonContract(x.id);
    const horde = (t) => { g.elapsedTime = t; const x = { id: 9000 + t, type: 'horde', risk: 1, lvl: g.ctLevel(), data: {} }; g.ctPlan_horde(x); return x.data.n; };
    const h1 = horde(200), h2 = horde(6000);
    o['a horde contract grows with the game (' + h1 + ' → ' + h2 + ')'] = h1 <= 22 && h2 >= 80;
    g.elapsedTime = 160; g.newContractBatch(true);
    o['new offers carry the level, shown on the card'] = S().offers.every(x => x.lvl === 1);
    g.openContracts();
    o['card: THREAT LEVEL 1'] = /THREAT LEVEL 1/.test(document.getElementById('ctr-offers').textContent) && /ONCE THESE ARE DONE/.test(document.getElementById('contracts-modal').textContent);
    g.closeContracts();
    // --- an older save's fat rewards are brought down
    S().v = 1; S().offers[0].reward.scrap = 2000; S().offers[0].reward.oil = 1100; if (S().offers[0].bonus) { S().offers[0].bonus.scrap = 1000; S().offers[0].bonus.oil = 550; }
    g.contractsAfterLoad(false);
    o['offers of an older save get the new pay'] = S().v === 2 && S().offers[0].reward.scrap < 600 && S().offers[0].reward.oil < 350 && (!S().offers[0].bonus || S().offers[0].bonus.oil <= S().offers[0].reward.oil / 2);
`);

await run(17, 'Clean start (also for a second game), weather & time strip', `
    const clean = () => ({ surv: g.entities.filter(e => e.category === 'survivor').length, shel: g.entities.filter(e => e.category === 'shelter').length, sig: g.survivorIntel.length, roof: g.roofCamps.length, out: g.outposts.length, roam: g.roamGroups.length });
    g.placeStartingSurvivors();
    o['(a world full of survivors first: ' + JSON.stringify(clean()) + ')'] = clean().sig > 0;
    const res = {};
    for (const st of ['easy', 'medium', 'experienced']) { g.startNewGame(st); g.paused = true; g.showEndModal = () => {}; step(20); res[st] = clean(); }
    o['a new game started after it has no survivor, shelter, signal, rooftop camp or outpost (' + JSON.stringify(res) + ')'] = Object.values(res).every(r => Object.values(r).every(v => v === 0));
    o['the start radio no longer talks about survivor signals to find'] = !radio.some(m => /POSSIBLE SURVIVOR SIGNALS/.test(m));
    const el = document.getElementById('env-hud');
    g.setWeather('storm'); g.setTimeOfDay(0.5); g._rFrame++; g.refreshEnvHud();
    o['the strip shows weather and time (' + el.textContent + ')'] = /STORM/.test(el.textContent) && /12:00/.test(el.textContent) && /DAY/.test(el.textContent) && !!el.querySelector('img');
    const r1 = el.getBoundingClientRect(), mm = document.getElementById('minimap-frame').getBoundingClientRect();
    o['top left, under the minimap, nothing cut off'] = r1.left < 40 && r1.top >= mm.bottom && r1.top - mm.bottom < 20 && el.scrollWidth <= el.clientWidth + 1;
    g.setTimeOfDay(0.0); g._rFrame++; g.updateHUDReadouts();
    o['midnight: ' + el.textContent] = /00:00/.test(el.textContent) && /NIGHT/.test(el.textContent);
    g.startRandomEvent('fog', true); g.refreshEnvHud();
    o['the fog event is shown as the weather (' + el.textContent + ')'] = /FOG/.test(el.textContent) && !!el.querySelector('.fog');
    g.forceEndRandomEvent();
    g.settings.dayNight = false; g._rFrame++; g.refreshEnvHud();
    o['no clock when the day / night cycle is off'] = !el.querySelector('.env-t');
    o['every weather has an icon'] = WEATHER.kinds.every(k => UI_ICON_DEFS['wx_' + k]) && !!UI_ICON_DEFS.wx_fog && !!UI_ICON_DEFS.wx_night;
`, { keepWorld: true });

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall contracts checks passed');
process.exit(failed ? 1 : 0);
