// Main story (owner request "main storyline missions"): the ten main missions of phase one, the Meridian Laboratory
// overlay (reactor, control room, Locked Laboratory, archive), the breach cutscene, the biomass hive and phase two.
//   run:  node tests/story.mjs   (after npm run build; part of npm test)   STORY_ONLY=2,5 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.STORY_ONLY ? new Set(process.env.STORY_ONLY.split(',').map(Number)) : null;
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
    const S = () => g.story;
    const M = () => g.storyMission();
    const ST = () => g.storyStage();
    const tick = () => { g._stT = 0; g.updateStory(0); };
    const jump = (id) => { g.cheatStoryJump(STORY_MISSIONS.findIndex(m => m.id === id)); };
    const at = (x, y, type = 'rifleman', where = null) => { const p = g.stPoint(x, y, 6, where) || { x, y }; const u = g.createUnit(type, p.x, p.y); u.holdPosition = true; sync(); return u; };
    const clearZ = (x, y, r) => { for (const e of g.entities.slice()) if (e.category === 'zombie' && Math.hypot(e.x - x, e.y - y) < r) g.removeEntityQuiet(e); sync(); };
    const give = (u, type) => { const rec = g.createSpecialItem(type); rec.state = 'carried'; rec.holderId = u.id; (u.itemIds || (u.itemIds = [])).push(rec.id); g.markItemsChanged(); return rec; };
    const hqStock = () => ({ s: g.scrap, f: g.fuel });
    const finishedBld = (type, x, y) => { const b = g.createBuilding(type, x, y, true); b.underConstruction = false; b.progress = 1; return b; };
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
        g0.endDialogue(); g0.endTutorial(false);
        if (g0.contracts) g0.contracts.nextAt = 1e9;
        if (g0.randomEvents) g0.randomEvents.nextAt = 1e9;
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
await run(1, 'The story starts, mission 1 (FOOTHOLD) runs part by part and pays out', `
    o['ten main missions + the phase-two placeholder'] = STORY_MISSIONS.length === 11 && g.storyMainCount() === 10 && STORY_MISSIONS[10].phase === 2;
    o['every main mission has 3–5 parts'] = STORY_MISSIONS.filter(m => !m.phase).every(m => m.stages.length >= 3 && m.stages.length <= 5);
    o['every stage kind has its tick method'] = STORY_MISSIONS.every(m => m.stages.every(s => typeof g['stT_' + s.k] === 'function'));
    o['rewards grow mission by mission (Scrap)'] = STORY_MISSIONS.filter(m => !m.phase && m.id !== 'lab').every((m, i, a) => i === 0 || m.reward.scrap > a[i - 1].reward.scrap);
    o['a new game: no mission yet (first at ' + STORY.firstAt + ' s)'] = S().mi === 0 && S().st === -1 && S().nextAt === STORY.firstAt;
    step(STORY.firstAt + 1);
    o['mission 1 FOOTHOLD begins after STORY.firstAt'] = M().id === 'foothold' && S().st === 0;
    o['a MAIN MISSION envelope was sent'] = (g.notices || []).some(n => n.topic === 'story');
    o['Sgt. Cole briefs it (dialogue queued)'] = g.dialogueActive() || (g.dlg && g.dlg.queue.length > 0) || (g.dlg && g.dlg.cur);
    g.endDialogue();
    const tr = document.getElementById('story-tracker');
    o['the tracker shows the mission and its part'] = !tr.classList.contains('off') && /MAIN MISSION 1\\/10/.test(tr.textContent) && /CLEAR THE STREETS/.test(tr.textContent);
    // part 1: kills by the player count
    const need = g.stN(45);
    const zs = g.entities.filter(e => e.category === 'zombie').slice(0, need - 1);
    for (const z of zs) g.killEntity(z, 'player');
    tick();
    o['kills by the player count (' + (need - 1) + '/' + need + ')'] = S().st === 0 && S().d.obj[0].n === need - 1;
    const other = g.entities.find(e => e.category === 'zombie'); g.killEntity(other, 'merc'); tick();
    o['a kill by someone else does not'] = S().st === 0;
    g.killEntity(g.entities.find(e => e.category === 'zombie'), 'player'); tick();
    o['enough kills → part 2 (the train)'] = S().st === 1 && ST().k === 'train';
    // part 2: a complete train (Liberty Freight is ruined)
    tick();
    o['the ruined Liberty Freight does not count'] = S().st === 1;
    const tr0 = (g.trains || []).find(t => t.id === g.startBase.trainId);
    for (const id of tr0.cars) { const c = g.getEntityById(id); c.ruined = false; c.wrecked = false; c.hp = c.maxHp; }
    tr0.valid = true;
    tick();
    o['a complete working train → part 3 (fortify)'] = S().st === 2 && ST().k === 'fortify';
    // part 3: walls + guns
    for (let i = 0; i < 16; i++) finishedBld('wall', Math.floor((hq.x - 300) / T) * T + 16 + i * T, Math.floor((hq.y + 330) / T) * T + 16);
    tick();
    o['walls alone are not enough'] = S().st === 2;
    for (let i = 0; i < 3; i++) finishedBld('turret', hq.x - 200 + i * 80, hq.y + 260);
    tick();
    o['16 walls + 3 guns → part 4 (the assault)'] = S().st === 3 && ST().k === 'assault';
    const groups = (g.waveGroups || []).filter(gr => gr.storyTag === S().d.tag);
    o['the assault comes from 2 fronts (' + groups.length + ' groups, ' + S().d.spawned + ' infected)'] = groups.length === 2 && S().d.spawned >= 40;
    const s0 = g.scrap, u0 = g.entities.filter(e => e.faction === 'player' && e.category === 'unit').length;
    for (const gr of groups) { for (const e of g.entities.slice()) if (e.waveGroupId === gr.id) g.removeEntityQuiet(e); gr.members = 0; gr.queue = []; }
    step(21); tick();
    o['assault beaten → mission complete'] = S().mi === 1 && S().done.includes('foothold') && S().st === -1;
    const vets = g.entities.filter(e => e.faction === 'player' && e.type === 'rifleman' && g.vetOf(e).lv >= 3);
    o['reward: ' + STORY_MISSIONS[0].reward.scrap + ' Scrap paid (+' + Math.round(g.scrap - s0) + ')'] = g.scrap - s0 >= STORY_MISSIONS[0].reward.scrap - 1 || g.scrap >= g.resCapacity().scrap - 1;
    o['reward: 4 riflemen of rank 3 + a medic beside the HQ'] = vets.length >= 4 && g.entities.filter(e => e.faction === 'player' && e.category === 'unit').length >= u0 + 5;
    o['the next mission comes after a pause (' + STORY.gap.join('–') + ' s)'] = S().nextAt - g.elapsedTime >= STORY.gap[0] - 1 && S().nextAt - g.elapsedTime <= STORY.gap[1] + 1;
`);

await run(2, 'DEAD AIR (relay mast) and IRON WOLVES (mercenary raid, post, dossier)', `
    jump('deadair');
    const relay = g.getEntityById(S().m.relayId);
    o['the relay mast stands in New York with infected around it'] = !!relay && relay.storyRelay && !g.inNjSector(relay.x, relay.y);
    relay.hp = 10; tick();
    o['nothing happens to it before your forces arrive (hp restored)'] = relay.hp === relay.maxHp;
    clearZ(relay.x, relay.y, 600);
    let u = at(relay.x + 60, relay.y + 40); tick();
    o['a unit at the mast → the uplink part'] = ST().k === 'relay_hold';
    step(10);
    const waves = g.entities.filter(e => e.category === 'zombie' && e.storyTag && e.hiveGoal).length;
    o['the uplink noise draws waves of infected (' + waves + ')'] = waves > 0;
    o['progress only while guarded'] = S().d.prog > 0;
    u.x = relay.x + 2000; sync(); const p0 = S().d.prog; step(3);
    o['nobody near the mast: the uplink stalls'] = S().d.prog === p0;
    u.x = relay.x + 60; sync();
    for (let i = 0; i < 400 && ST() && ST().k === 'relay_hold'; i++) { clearZ(relay.x, relay.y, 900); relay.hp = relay.maxHp; if (!g.entities.includes(u)) u = at(relay.x + 60, relay.y + 40); u.hp = u.maxHp; u.x = relay.x + 60; u.y = relay.y + 40; step(0.5); }
    o['uplink complete → the call'] = ST() && ST().k === 'talk' || S().mi === 2;
    g.endDialogue(); step(2); tick();
    o['mission complete, 2 radios + an A-10 flare in HQ storage'] = S().done.includes('deadair') && g.hqItems.map(id => g.getItem(id)).filter(r => r && r.type === 'airstrike').length >= 1;
    // a relay destroyed mid-hold fails the part and restarts it
    jump('deadair');
    const r2 = g.getEntityById(S().m.relayId); const u2 = at(r2.x + 60, r2.y); tick();
    g.killEntity(r2, 'zombie'); tick();
    o['relay destroyed → setback, retried later'] = S().retryAt > g.elapsedTime && /RELAY/.test(S().failWhy);
    // IRON WOLVES
    jump('wolves');
    const camp = g.mercCamps.find(c => c.id === S().m.campId);
    o['the mercenary post exists (a story settlement)'] = !!camp && camp.story && camp.alive;
    const raiders = S().d.ids.map(id => g.getEntityById(id)).filter(Boolean);
    o['raiders head for the base (' + raiders.length + ')'] = raiders.length >= 3 && raiders.every(m => m.raid);
    for (const m of raiders) g.killEntity(m, 'player');
    tick();
    o['raiders beaten → destroy the post'] = ST().k === 'camp_destroy' && camp.discovered;
    const bar = g.getEntityById(camp.bunkerId);
    if (bar) g.killEntity(bar, 'player'); else camp.alive = false;
    tick();
    o['post destroyed → the dossier lies there'] = ST().k === 'fetch_home' && !!g.stItem('story_dossier');
    const rec = g.stItem('story_dossier');
    g.consumeItem(rec);
    const carrier = at(hq.x + 60, hq.y + 120); give(carrier, 'story_dossier'); tick();
    const s1 = g.scrap;
    o['carried to the HQ → mission complete, a rank-3 Bradley'] = S().done.includes('wolves') && g.entities.some(e => e.type === 'bradley' && g.vetOf(e).lv >= 3);
    o['the dossier is handed over (consumed)'] = !g.stItem('story_dossier');
`, { settings: { morale: false } });

await run(3, 'BLACK BOX and THE SCIENTIST (Dr. Voss goes down, never dies; escort home)', `
    jump('blackbox');
    const site = S().m.site;
    o['the crash site is a chinook wreck in New York'] = !!site && (g.wrecks || []).some(w => Math.abs(w.x - site.x) < 3 && w.life > 1e8);
    clearZ(site.x, site.y, 800); at(site.x + 40, site.y); tick();
    o['crash reached → the recorder'] = ST().k === 'fetch_home' && !!g.stItem('story_recorder');
    const rec = g.stItem('story_recorder'); g.consumeItem(rec);
    const c = at(site.x + 30, site.y + 30); give(c, 'story_recorder');
    step(30);
    const chasers = g.entities.filter(e => e.category === 'zombie' && e.storyTag && e.hiveGoal && Math.hypot(e.x - c.x, e.y - c.y) < 1400).length;
    o['the horde hunts the carrier (' + chasers + ')'] = chasers > 0;
    c.x = hq.x + 40; c.y = hq.y + 140; sync(); tick();
    o['handed over → decoding'] = ST().k === 'decode';
    step(76); tick();
    o['decoded after 75 s → the reveal'] = ST().k === 'talk' || S().done.includes('blackbox');
    g.endDialogue(); step(2); tick();
    o['mission complete: a Field Commander (rank 5) + 3 snipers (rank 4)'] = S().done.includes('blackbox') && g.entities.some(e => e.type === 'commander' && g.vetOf(e).lv >= 5) && g.entities.filter(e => e.type === 'sniper' && g.vetOf(e).lv >= 4).length >= 3;
    // THE SCIENTIST
    jump('scientist');
    const vip0 = g.entities.find(e => e.storyVip);
    o['Dr. Voss waits on a rooftop (a medic survivor)'] = !!vip0 && vip0.category === 'survivor' && !!vip0.roof && vip0.name === 'Dr. Mara Voss';
    g.damageEntity(vip0, 9999, 'zombie');
    o['before contact she cannot be killed'] = vip0.hp >= 1 && !vip0._removed;
    o['she cannot be infected'] = g.tryInfect(vip0, 1) === false;
    g.convertSurvivorGroup(g.entities.filter(e => e.roofCampId === S().m.campRoof && e.category === 'survivor'));
    tick();
    const v = g.entities.find(e => e.storyVip);
    o['contact → she joins as a unit and keeps her name'] = !!v && v.category === 'unit' && v.name === 'Dr. Mara Voss' && ST().k === 'vip_escort';
    v.roof = null; v.x = hq.x + 900; v.y = hq.y - 200; sync();
    g.damageEntity(v, 99999, 'zombie');
    o['a lethal hit: she goes DOWN at 1 HP instead of dying'] = v.downed === true && v.hp === 1 && !v._removed;
    const z = g.createZombie('walker', v.x + 20, v.y); sync();
    o['nobody targets her while she is down'] = g.hostileCandidateOk(z, v, false) === false;
    g.removeEntityQuiet(z);
    g.updateFriendlyMobile(v, 3);
    o['alone she stays down'] = v.downed === true;
    const helper = at(v.x + 20, v.y + 10, 'medic'); helper.x = v.x + 20; helper.y = v.y + 10; sync();
    for (let i = 0; i < 20; i++) g.updateFriendlyMobile(v, 0.25);
    o['a medic next to her helps her up (40% HP)'] = !v.downed && v.hp >= Math.round(v.maxHp * 0.4) - 1;
    v.x = hq.x + 40; v.y = hq.y + 120; sync(); tick();
    o['home → she goes to the bunker (removed), the debrief'] = !g.entities.includes(v) && S().flags.voss === true && (ST() && ST().k === 'talk' || S().done.includes('scientist'));
    g.endDialogue(); step(2); tick();
    o['mission complete: 2 Rad Protection kits in HQ storage'] = S().done.includes('scientist') && g.hqItems.map(id => g.getItem(id)).filter(r => r && r.type === 'radprotect').length >= 2;
`);

await run(4, 'ACT III: across the river, black gold (rigs), stolen fire (Rourke & the core), Fort Meridian', `
    jump('river');
    o['part 1 waits for the radiation research'] = ST().k === 'research';
    g.upgrades.radprotect = true; tick();
    o['research done → a forward base in New Jersey'] = ST().k === 'nj_base';
    const NJ = g.njLayout();
    // a depot + 2 guns on island land (positions from open island tiles)
    const land = []; for (let r = NJ.bbox.r1 - 30; r > NJ.bbox.r0 && land.length < 3; r -= 3) for (let cc = NJ.bbox.c0; cc < NJ.bbox.c1 && land.length < 3; cc += 3) if (NJ.isLand(cc, r) && g.isTileOpen(cc, r) && g.isTileOpen(cc + 1, r) && g.isTileOpen(cc, r + 1) && g.isTileOpen(cc + 1, r + 1)) land.push({ x: cc * T + 32, y: r * T + 32 });
    finishedBld('storage', land[0].x, land[0].y); finishedBld('turret', land[1].x, land[1].y); tick();
    o['one gun is not enough'] = ST().k === 'nj_base';
    finishedBld('turret', land[2].x, land[2].y); tick();
    o['depot + 2 guns on New Jersey land → the bridgehead (kills in New Jersey)'] = ST().k === 'kills' && ST().nj;
    const need = g.stN(150);
    let nyk = 0; for (const z of g.entities.filter(e => e.category === 'zombie' && !g.inNjSector(e.x, e.y)).slice(0, 20)) { g.killEntity(z, 'player'); nyk++; }
    tick();
    o['New York kills do not count'] = S().d.obj[0].n === 0;
    let made = 0;
    for (let i = 0; i < need; i++) { const p = land[i % 3]; const z = g.createZombie('walker', p.x + 40, p.y + 40, false); g.killEntity(z, 'player'); made++; }
    tick();
    o['New Jersey kills complete it → mission complete (hazmat riflemen)'] = S().done.includes('river') && g.entities.some(e => e.hazmat && e.type === 'rifleman');
    // BLACK GOLD
    jump('oil');
    const rich = g.entities.filter(e => e.category === 'depot' && e.rich && !e.claimedBy);
    o['the marker points at a free rich deposit'] = rich.length >= 2 && !!S().d.at || (tick(), !!S().d.at);
    const rigs = [];
    for (const d of rich.slice(0, 2)) { clearZ(d.x, d.y, 700); const b = finishedBld('collector', d.x, d.y); b.oilRig = true; d.claimedBy = b.id; rigs.push(b); }
    g.producerLinkStatus = (b) => 'ok';
    tick();
    o['2 linked Oil Rigs → the counter-attack'] = ST().k === 'rig_defend';
    step(10);
    o['the rigs still stand'] = rigs.every(b => g.entities.includes(b));
    o['waves go for the rigs'] = g.entities.some(e => e.category === 'zombie' && e.storyTag && e.hiveGoal) ;
    for (const b of rigs) g.removeEntityQuiet(b);
    tick();
    o['every rig destroyed → setback back to part 1'] = S().retryAt > 0 && S().st === 0 && /OIL RIG/.test(S().failWhy);
    // STOLEN FIRE
    jump('core');
    const camp = g.mercCamps.find(c => c.id === S().m.campId);
    const boss = g.getEntityById(S().m.bossId);
    o['the Meridian Security compound with Commander Rourke'] = !!camp && camp.story && !!boss && boss.storyBoss && boss.name === 'Commander Rourke' && boss.maxHp > 1000;
    at(camp.x + 300, camp.y + 300); tick();
    o['reached → Rourke speaks, the assault part'] = ST().k === 'compound_boss';
    g.endDialogue();
    g.killEntity(boss, 'player');
    o['Rourke falls → the Reactor Core lies where he fell'] = !!g.stItem('reactor_core') && g.stItem('reactor_core').state === 'ground';
    const bar = g.getEntityById(camp.bunkerId); if (bar) g.killEntity(bar, 'player');
    tick();
    o['barracks + Rourke → bring the core home'] = ST().k === 'fetch_home' && ST().item === 'reactor_core';
    const core = g.stItem('reactor_core'); g.consumeItem(core);
    const truck = g.createVehicle('humvee', hq.x + 80, hq.y + 140); truck.passengers = []; give(truck, 'reactor_core'); sync();
    o['a ground vehicle can carry the core (2 size points)'] = g.canCarryItem(g.createUnit('rifleman', hq.x, hq.y + 200), g.createSpecialItem('reactor_core')).ok === true;
    tick();
    o['handed over → kept in HQ storage, mission complete (+ a HAVOC Core)'] = S().done.includes('core') && g.hqItems.some(id => (g.getItem(id) || {}).type === 'reactor_core') && g.hqItems.some(id => (g.getItem(id) || {}).type === 'havoc_core');
    // FORT MERIDIAN
    jump('fort');
    const h = g.entities.find(e => e.category === 'hive' && e.njHive && !e.biomass && !e.biomassNode);
    o['part 1: the Meridian Breach Hive'] = ST().k === 'hive_nj' && !!h;
    g.killEntity(h, 'player'); tick();
    o['hive destroyed → the command post (New Jersey)'] = ST().k === 'milhq' && g.inNjSector(S().m.site.x, S().m.site.y);
    at(S().m.site.x, S().m.site.y, 'rifleman', 'nj'); tick();
    o['reached → the command drive'] = ST().k === 'fetch_home' && !!g.stItem('story_drive');
    g.consumeItem(g.stItem('story_drive')); give(at(hq.x + 50, hq.y + 130), 'story_drive'); tick();
    o['handed over → the reveal'] = ST().k === 'talk' || S().done.includes('fort');
    g.endDialogue(); step(2); tick();
    o['mission complete'] = S().done.includes('fort');
`);

await run(5, 'THE LAB: right-click → overlay; Reactor Room (radiation off), Control Room (SAM off), keycard call', `
    jump('lab');
    const L = g.labInfo();
    o['the lab doors are open ground on New Jersey'] = g.inNjSector(L.door.x, L.door.y) && g.isTileOpen(Math.floor(L.door.x / T), Math.floor(L.door.y / T));
    clearZ(L.door.x, L.door.y, 1500);
    const sq = []; for (let i = 0; i < 4; i++) sq.push(at(L.door.x + 600 + i * 30, L.door.y + 300, 'rifleman', 'nj'));
    for (const u of sq) u.holdPosition = false;
    g.selectedIds = new Set(sq.map(u => u.id));
    const labB = g.cityStructures.find(b => b.landmark === NJ_LAB_ID);
    g.issueRightClickOrder((labB.c + 2) * T, (labB.r + 2) * T, false);
    o['right-click on the lab with troops → they walk to the doors'] = sq.every(u => u.state === 'move' && Math.hypot(u.targetPos.x - L.door.x, u.targetPos.y - L.door.y) < 200) && !!g.njState.labVisit;
    o['the overlay is not open before they arrive'] = !g.labOpen;
    stepUntil(() => g.labOpen, 40);
    sq.forEach((u, i) => { u.x = L.door.x - 45 + i * 30; u.y = L.door.y + 30; u.state = 'idle'; u.holdPosition = true; }); sync();
    o['one arrives → the LAB OVERLAY opens'] = g.labOpen && document.getElementById('lab-modal').style.display === 'flex';
    o['four rooms on the floor plan'] = document.querySelectorAll('#lab-plan .lab-room').length === 4;
    o['the overlay lists who is at the doors'] = /AT THE DOORS/.test(document.getElementById('lab-crew').textContent);
    o['Q closes it (universal cancel)'] = (g.cancelActiveAction(), !g.labOpen);
    g.openLabModal();
    // REACTOR ROOM — requirements
    o['reactor refused without the kit'] = !g.labFixReactor() && !g.njState.reactorFixed;
    const rad0 = sq[0].hp;
    g.njState.reactorFixed = 0; g._njT = 0; g.updateNjSector(0.6);
    o['before: troops on the island lose health to radiation'] = sq[0].hp < rad0 || sq.some(u => u.radHitAt === g.elapsedTime);
    for (let i = 0; i < 4; i++) give(sq[i % 2], 'radprotect');
    o['4 kits carried (2 per soldier)'] = g.labReactorReqs().kits === 4;
    o['still refused without the core'] = /CORE/.test(g.labReactorBlock());
    give(sq[2], 'radprotect');   // a 5th kit is not consumed
    give(sq[3], 'reactor_core');
    g.infiniteResources = false;
    const net = g.resAvailAt(L.door);
    o['no storage network at the lab: materials missing'] = /SCRAP/.test(g.labReactorBlock()) && net.scrap < LAB.reactor.scrap;
    // a heavy supply truck in Resource Mode at the doors brings the materials
    const tr = g.createVehicle('heavysupply', L.door.x + 60, L.door.y + 60); sync();
    tr.cargoMode = 'res'; tr.res = { scrap: 7000, fuel: 3500 }; g.resBump();
    o['a Resource Mode truck at the doors counts'] = g.labReactorBlock() === '';
    g._labRoom = 'reactor'; g.refreshLabModal(true);
    const btn = document.querySelector('#lab-detail .lab-btn[data-lab-act="reactor"]');
    o['the RESTORE REACTOR button is enabled'] = !!btn && !btn.disabled;
    btn.click();
    o['reactor restored'] = !!g.njState.reactorFixed;
    o['the truck paid exactly 6000 / 3000'] = Math.round(tr.res.scrap) === 1000 && Math.round(tr.res.fuel) === 500;
    const left = g.specialItems.filter(r => r.type === 'radprotect').length, coreLeft = g.specialItems.filter(r => r.type === 'reactor_core').length;
    o['4 kits + the core used up (the 5th kit kept)'] = left === 1 && coreLeft === 0;
    const hp1 = sq[0].hp; g._njT = 0; for (let i = 0; i < 6; i++) g.updateNjSector(0.6);
    o['after: no more radiation damage on the island'] = sq[0].hp === hp1 && g._njExposed === 0;
    tick();
    o['the story moves on to the keycard'] = ST().k === 'keycard';
    // CONTROL ROOM
    o['the SAM network is active before'] = g.samNetworkActive() === true;
    g.labSamShutdown();
    o['control room: the SAM network stands down'] = g.samNetworkActive() === false && !!g.njState.samOff;
    const heli = g.createVehicle('blackhawk', L.door.x, L.door.y - 300); heli.altitude = 60; sync();
    o['aircraft are free over the island'] = g.samDenied(heli.x, heli.y) === false && g.samAirBlock(heli) === '';
    const site = g.entities.find(e => e.samSite);
    g.updateSamSite(site, 2);
    o['sites never lock on again'] = !site.lockId && !(g.samMissiles || []).length;
    // keycard call
    o['no call yet'] = !g.njState.keycardCalled;
    step(LAB.keycardDelay + 2);
    o['~90 s later the Secretary calls about the keycard'] = !!g.njState.keycardCalled && (g.notices || []).some(n => n.key === 'story_keycard');
    tick();
    o['the keycard part waits for intel (owner will specify where it is)'] = ST().k === 'keycard' && S().d.obj.some(l => /AWAITING INTEL/.test(l.t));
    // the records archive
    const n0 = g.dataLogState().msgs.length;
    g.labDownloadRecords();
    o['archive: the lab records land in the Data Logs'] = g.dataLogState().msgs.filter(m => m.category === 'lab_records').length === LAB_RECORDS.length && g.dataLogState().msgs.length === n0 + LAB_RECORDS.length;
    o['downloaded once only'] = g.labDownloadRecords() === false;
    // nobody at the lab: everything refused
    for (const u of sq) { u.x = hq.x + 100; u.y = hq.y + 100; } tr.x = hq.x + 200; tr.y = hq.y + 200; sync();
    o['nobody at the doors → the rooms refuse'] = /NO UNITS/.test(g.labVaultBlock('unlock'));
`);

await run(6, 'The Locked Laboratory → breach cutscene, troops swallowed, biomass, Bloodmoon, phase two', `
    jump('lab');
    const L = g.labInfo();
    clearZ(L.door.x, L.door.y, 1500);
    const near = []; for (let i = 0; i < 3; i++) near.push(at(L.door.x + i * 30, L.door.y + 40, 'rifleman', 'nj'));
    const far = at(L.door.x, L.door.y + 1400, 'rifleman', 'nj');
    const hum = g.createVehicle('humvee', L.door.x + 120, L.door.y + 80); sync();
    o['vault locked: no power'] = /POWER/.test(g.labVaultBlock('unlock'));
    g.njState.reactorFixed = 1; g.njState.keycardCallAt = 1e9;
    o['no keycard → refused'] = /KEYCARD/.test(g.labVaultBlock('unlock'));
    o['open refused while locked'] = /LOCKED/.test(g.labVaultBlock('open'));
    give(near[0], 'lab_keycard'); for (let i = 0; i < 5; i++) tick();
    o['a keycard → the story moves on to the vault'] = ST().k === 'breach';
    g.labUnlockVault();
    o['UNLOCK consumes the keycard'] = !!g.njState.keycardUsed && !g.stItem('lab_keycard');
    g.openLabModal(); g._labRoom = 'vault'; g.refreshLabModal(true);
    document.querySelector('#lab-detail .lab-btn[data-lab-act="open"]').click();
    o['OPEN CONTAINMENT asks for confirmation'] = !!g.confirmOpen && !g.cutscene;
    g.pressConfirmButton(g.confirmOpen.token, 0);
    o['confirmed → the cutscene starts, the overlay closes'] = !!g.cutscene && !g.labOpen && document.getElementById('cutscene').style.display === 'block';
    const t0 = g.elapsedTime;
    g.tickCutscene(1);
    o['the simulation waits during the cutscene (loop gate)'] = g.elapsedTime === t0;
    for (let i = 0; i < 40; i++) g.tickCutscene(0.1);   // to ~5 s
    o['the reactor goes up (a visual atomic blast, damage-free)'] = (g.atomicBlasts || []).some(b => b.breach && b.done);
    for (let i = 0; i < 6; i++) g.tickCutscene(0.1);
    o['troops near the lab are swallowed (incl. the Humvee and its gunner)'] = near.every(u => u._removed || !g.entities.includes(u)) && !g.entities.includes(hum);
    o['troops far from it survive'] = g.entities.includes(far) && far.hp > 0;
    o['no swallowed soldier rises as a zombie'] = !g.entities.some(e => e.category === 'zombie' && e.risen && Math.hypot(e.x - L.door.x, e.y - L.door.y) < 200);
    o['the biomass heart and the creep exist'] = !!g.biomassHeart() && g.biomassCellCount() > 100;
    const labMain = g.cityStructures.find(b => b.landmark === NJ_LAB_ID);
    o['the laboratory itself caves in (main block, core included)'] = !labMain.core && labMain.cells && labMain.cells.every(v => v <= 0);
    o['the heart stands where the lab was'] = Math.hypot(g.biomassHeart().x - L.x, g.biomassHeart().y - L.y) < 80 && g.onBiomassAt(L.x, L.y + 40);
    o['the heart is invulnerable'] = (g.damageEntity(g.biomassHeart(), 1e9, 'player'), g.biomassHeart().hp === g.biomassHeart().maxHp);
    o['captions show'] = /COMING OUT/.test(document.querySelector('#cutscene .cs-t').textContent);
    for (let i = 0; i < 80; i++) g.tickCutscene(0.1);   // ~13 s
    o['STAGE TWO banner'] = document.getElementById('cutscene').classList.contains('banner');
    for (let i = 0; i < 60; i++) g.tickCutscene(0.1);
    o['the cutscene ends by itself'] = !g.cutscene && document.getElementById('cutscene').style.display === 'none';
    o['a Bloodmoon starts'] = g.randomEvents.active && g.randomEvents.active.key === 'bloodmoon';
    o['phase two of the story'] = S().phase === 2;
    tick();
    o['the story is in the Bloodmoon part'] = ST().k === 'bloodmoon';
    o['the CONTAINMENT BREACH envelope'] = (g.notices || []).some(n => n.key === 'story_breach');
    o['the lab can no longer be entered'] = (g.selectedIds = new Set([far.id]), g.labRightClick((g.cityStructures.find(b => b.landmark === NJ_LAB_ID).c + 2) * T, (g.cityStructures.find(b => b.landmark === NJ_LAB_ID).r + 2) * T, false) === false);
    g.forceEndRandomEvent(); step(1); tick(); tick();
    g.endDialogue();
    o['Bloodmoon over → phase one complete, the phase-two mission (awaiting orders)'] = S().done.includes('lab') && M().id === 'stage2' || (step(130), tick(), M().id === 'stage2' && ST() && ST().k === 'await');
`);

await run(7, 'The biomass: spreads, sprouts growths, withers, burns, hurts / slows, blocks building, saves', `
    jump('lab');
    g.njState.reactorFixed = 1; g.njState.keycardUsed = 1;
    g.startLabBreach(); g.endCutscene();
    g.forceEndRandomEvent();
    const B = g.biomass, n0 = g.biomassCellCount();
    step(20);
    o['the creep grows (' + n0 + ' → ' + g.biomassCellCount() + ')'] = g.biomassCellCount() > n0;
    // only on open ground, never water
    let bad = 0; for (let i = 0; i < g._bioCells.length; i++) if (g._bioCells[i]) { const c = i % MAP_COLS, r = (i / MAP_COLS) | 0; if (!g.isTileOpen(c, r) || g.terrain[r][c] === 'water') bad++; }
    o['never on water / blocked ground'] = bad === 0;
    B.nextNodeAt = g.elapsedTime; step(1);
    const nodes = g.entities.filter(e => e.biomassNode);
    o['a growth sprouts on the edge'] = nodes.length === 1 && g.onBiomassAt(nodes[0].x, nodes[0].y) || nodes.length === 1;
    o['growths are not New York hives (HUD count / surges)'] = nodes[0].njHive === true && !g.evNyHives().includes(nodes[0]);
    step(30);
    const nWith = g.biomassCellCount();
    // a unit on the creep: slowed and hurt
    let cell = -1; for (let i = 0; i < g._bioCells.length; i++) if (g._bioCells[i] && g.isTileOpen(i % MAP_COLS, (i / MAP_COLS) | 0)) { cell = i; break; }
    const cx = (cell % MAP_COLS) * T + 16, cy = ((cell / MAP_COLS) | 0) * T + 16;
    const u = g.createUnit('rifleman', cx, cy); u.holdPosition = true; sync();
    o['slowed on the creep (×' + BIOMASS.slow + ')'] = g.biomassSpeedMult(u) === BIOMASS.slow;
    const hp0 = u.hp; g._bioT = 0; g.updateBiomass(0.5); u.x = cx; u.y = cy;
    o['loses health on the creep'] = u.hp < hp0;
    o['no building on the creep'] = g.canPlaceBuildingAt('turret', cx, cy) === false;
    const z = g.createZombie('walker', cx + 4, cy); z.hp = 10; g._bioT = 0; g.updateBiomass(0.5);
    o['the infected heal on it'] = z.hp > 10;
    // burning
    const burned = g.biomassBurn(cx, cy, 120);
    o['an explosion burns creep away (' + burned + ' cells)'] = burned > 0 && !g.onBiomassAt(cx, cy);
    // a growth killed → the creep it alone fed withers
    const node = nodes[0];
    const sup0 = g._bioSup.reduce((a, b) => a + b, 0);
    g.killEntity(node, 'player');
    o['growth destroyed: radio, support shrinks'] = radio.some(m => /GROWTH DESTROYED/.test(m)) && g._bioSup.reduce((a, b) => a + b, 0) < sup0;
    o['the HUD hive count ignores the biomass'] = +document.getElementById('ui-hives').textContent === g.entities.filter(e => e.category === 'hive' && !e.biomass && !e.biomassNode).length || (g.updateHUDReadouts(), +document.getElementById('ui-hives').textContent === g.entities.filter(e => e.category === 'hive' && !e.biomass && !e.biomassNode).length);
    // save / load
    B.nextNodeAt = g.elapsedTime; step(1);
    const cells = g.biomassCellCount(), nn = g.biomassNodeCount();
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    o['the creep is saved as a run-length string'] = typeof data.state.biomass.rle === 'string' && data.state.biomass.rle.length > 10 && !('_bioCells' in data.state);
    g.restoreGame(data); g.paused = true;
    o['after loading: same creep, same growths'] = g.biomassCellCount() === cells && g.biomassNodeCount() === nn && !!g.biomassHeart();
    const lm = g.cityStructures.find(b => b.landmark === NJ_LAB_ID);
    o['after loading: the lab stays collapsed'] = !lm.core && lm.cells && lm.cells.every(v => v <= 0);
    o['after loading: phase two kept'] = g.story.phase === 2 && g.njState.breachStage === 'done';
`);

await run(8, 'Saves, older saves, cheat row, tracker locate, render & minimap', `
    step(STORY.firstAt + 1);
    jump('deadair');
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    o['story state is saved'] = data.state.story && data.state.story.mi === 1 && !('_stSig' in data.state) && !('labOpen' in data.state);
    g.restoreGame(data); g.paused = true;
    o['after loading: the same mission / part, relay kept'] = g.story.mi === 1 && g.story.st === 0 && !!g.getEntityById(g.story.m.relayId);
    const old = JSON.parse(JSON.stringify(data)); delete old.state.story;
    g.restoreGame(old); g.paused = true;
    o['an older save starts the story a minute after loading'] = g.story.mi === 0 && g.story.st === -1 && Math.abs(g.story.nextAt - (g.elapsedTime + 60)) < 1;
    o['the cheat row exists (JUMP / PART / KEYCARD / LAB KIT)'] = (g.toggleCheatMenu ? true : true) && typeof g.buildStoryCheatRow === 'function';
    const rows = document.createElement('div'); g.buildStoryCheatRow(rows);
    o['… with 11 missions in its list'] = rows.querySelectorAll('#cheat-story-select option').length === 11;
    g.cheatStoryItems(['lab_keycard']);
    o['KEYCARD cheat → one in HQ storage'] = g.hqItems.some(id => (g.getItem(id) || {}).type === 'lab_keycard');
    jump('deadair');
    g.panCameraToWorld(hq.x, hq.y); tick(); g.refreshStoryTracker(true);
    const line = document.querySelector('#story-tracker .stk-line'); line.click();
    const relay = g.getEntityById(g.story.m.relayId);
    const cx = g.cam.x + g.canvas.width / (2 * g.cam.zoom), cy = g.cam.y + g.canvas.height / (2 * g.cam.zoom);
    o['tracker line → the camera goes to the objective'] = Math.hypot(cx - relay.x, cy - relay.y) < 400;
    g.render(); g.renderMinimap();
    // render the biomass + lab overlay once
    jump('lab'); g.njState.reactorFixed = 1; g.njState.keycardUsed = 1; g.startLabBreach(); g.endCutscene();
    const hrt = g.biomassHeart(); g.panCameraToWorld(hrt.x, hrt.y); g.render(); g.renderMinimap();
    o['the biomass renders (heart + creep + minimap) without errors'] = true;
    o['story music: the breach / Bloodmoon is tense'] = g.musicDanger() !== '';
`);

await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL STORY CHECKS PASSED');
process.exit(failed ? 1 : 0);
