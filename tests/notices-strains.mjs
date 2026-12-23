// Owner checklist "Cheating Menu For More Developer Tests" + "Revamp zombie mutation and zombie type progression" +
// "Important notifications feature": instant payload jobs, the random-event dropdown, infected strains that emerge
// over time (mutation), the envelope notifications (new infected spotted, random events, quests).
//   run:  node tests/notices-strains.mjs   (after npm run build; part of npm test)   NS_ONLY=2,3 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.NS_ONLY ? new Set(process.env.NS_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

const H = `
    const g = window.game, T = TILE_SIZE;
    const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
    const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
    const sync = () => g.buildSpatialGrid();
    const hq = g.getHqEntity();
    const radio = []; const sr = g.showRadio.bind(g); g.showRadio = (m) => { radio.push(m); sr(m); };
    const zombies = () => g.entities.filter(e => e.category === 'zombie');
    const types = () => new Set(zombies().map(z => z.type));
    const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code.replace('Key', '').toLowerCase() }));
    const tray = () => [...document.querySelectorAll('#notice-tray .nt-env')];
    const letterOpen = () => !document.getElementById('notice-letter').classList.contains('off');
    let chimes = 0; const pn = sfx.playNotice.bind(sfx); sfx.playNotice = () => { chimes++; pn(); };
    // a fresh progression (the harness' clean world knows every strain)
    const fresh = () => { g.resetStrains(); g.resetNotices(); radio.length = 0; chimes = 0; };
    const atMinute = (m) => { g.elapsedTime = m * 60 + 0.1; g._strainT = 0; g.updateStrains(0.05); };
`;

async function run(n, name, body) {
    if (ONLY && !ONLY.has(n)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${n}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g0 = window.game;
        g0.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g0.paused = true;
        const startTypes = new Set(g0.entities.filter(e => e.category === 'zombie').map(z => z.type));
        const startStrains = JSON.parse(JSON.stringify(g0.strains));
        g0.clearWorldUpdate();
        ${H}
        explore(); g.surgeTimer = 1e9; g.updateHqAutoResupply = () => {}; g.showEndModal = () => {};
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
await run(1, 'Infected strains: a slow introduction of new types', `
    o['a new game starts with only the base strains (' + [...startTypes] + ')'] = [...startTypes].every(t => t === 'walker' || t === 'runner') && startTypes.has('walker');
    o['…and its state says so'] = Object.keys(startStrains.emerged).sort().join() === 'runner,walker';
    o['every infected type is in the plan exactly once, in time order'] = (() => {
        const all = STRAIN_BASE.concat(STRAIN_PLAN.map(p => p.type));
        const sorted = STRAIN_PLAN.every((p, i) => i === 0 || p.at > STRAIN_PLAN[i - 1].at);
        return sorted && all.length === Object.keys(ZOMBIE_DEFS).length && Object.keys(ZOMBIE_DEFS).every(t => all.includes(t) && STRAIN_INFO[t]);
    })();
    o['the plan spreads over ~40 minutes (first at ' + STRAIN_PLAN[0].at + ', last at ' + STRAIN_PLAN[STRAIN_PLAN.length - 1].at + ')'] = STRAIN_PLAN[0].at >= 4 && STRAIN_PLAN[STRAIN_PLAN.length - 1].at >= 35;
    fresh();
    o['a locked type falls back to an older one'] = g.strainType('spitter') === 'walker' && g.strainType('stalker') === 'runner' && g.strainType('abomination') === 'walker' && g.strainType('alpha') === 'walker' && g.strainType('walker') === 'walker';
    // surges: even a late surge number marches only what has emerged
    const mix = (w, n = 25) => { const l = []; for (let i = 0; i < n; i++) for (const th of WAVE_TYPES.filter(q => q.minWave <= w)) l.push(...g.composeWave(th, 60, w)); return new Set(l); };
    o['surges hold only emerged strains, whatever the surge number'] = [...mix(12)].every(t => t === 'walker' || t === 'runner');
    o['no Alpha leads a surge before it emerged'] = (() => { for (let i = 0; i < 400; i++) if (g.rollWaveAlpha(12)) return false; return true; })();
    // hive births: a Flesh-Foundry hive births no Juggernaut yet
    const hive = g.entities.find(e => e.category === 'hive' && !e.njHive);
    hive.spawnPool = ['brute', 'spitter', 'brute']; g.surgeWave = 12; g.zombieCount = 0;   // (below the population cap)
    const before = new Set(zombies().map(z => z.id));
    for (let i = 0; i < 6; i++) { hive.spawnTimer = 0; g.updateHive(hive, 0.05); }
    const born = zombies().filter(z => !before.has(z.id));
    o['hives birth only emerged strains (' + born.length + ' born: ' + [...new Set(born.map(z => z.type))] + ')'] = born.length > 0 && born.every(z => z.type === 'walker' || z.type === 'runner');
    // risen soldiers
    o['a fallen heavy soldier never rises as a Juggernaut before it emerged'] = (() => { let ok = true; for (let i = 0; i < 30; i++) { const u = g.createUnit('heavy', hq.x + 60, hq.y + 60); const z = g.riseAsZombie(u) || zombies()[zombies().length - 1]; if (z.type === 'brute') ok = false; g.removeEntityQuiet(u); g.removeEntityQuiet(z); } return ok; })();
    // time passes: the Spitter emerges and some unwatched walkers mutate
    const walkers0 = zombies().filter(z => z.type === 'walker').length;
    atMinute(STRAIN_PLAN[0].at - 0.5);
    o['nothing emerges before its time'] = !g.strainOpen('spitter');
    atMinute(STRAIN_PLAN[0].at);
    const sp = zombies().filter(z => z.type === 'spitter');
    o['the Spitter emerges on time'] = g.strainOpen('spitter') && !g.strainOpen('bloater');
    o['some infected out of sight mutate into it (' + sp.length + ' of ' + walkers0 + ' walkers)'] = sp.length > 0 && sp.length <= Math.ceil(walkers0 * 0.1) && sp.every(z => !g.isEntityVisible(z, true));
    const s0 = sp[0];
    o['a mutated infected has the new body (stats of a Spitter, same id)'] = s0.hp === ZOMBIE_DEFS.spitter.hp && s0.maxHp === ZOMBIE_DEFS.spitter.hp && s0.range === ZOMBIE_DEFS.spitter.range && s0.name === ZOMBIE_DEFS.spitter.name && !!g.getEntityById(s0.id);
    o['the Spitter now joins the surges'] = mix(12, 40).has('spitter');
    o['…and the next strain is the Bloated Pustule'] = g.nextStrain().type === 'bloater';
    // the boost of a late mutation starts at its emergence
    g.surgeWave = 20; atMinute(STRAIN_PLAN.find(p => p.type === 'climber').at);
    o['a late strain starts rare and grows with every surge after it emerged'] = Math.abs(g.strainBoost('climber', 20) - 1) < 1e-9 && g.strainBoost('climber', 24) > 1.9;
    atMinute(75);   // V15 balance: a mutation every 8 minutes — the last (Abomination) emerges at 72
    o['after 75 minutes every strain is out'] = Object.keys(ZOMBIE_DEFS).every(t => g.strainOpen(t)) && g.nextStrain() === null;
    // save / load
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    o['the progression is saved'] = !!data.state.strains && Object.keys(data.state.strains.emerged).length === Object.keys(ZOMBIE_DEFS).length && !('_strainT' in data.state);
    fresh();
    const d2 = JSON.parse(JSON.stringify(g.serializeGame()));
    g.restoreGame(d2); g.paused = true;
    o['a saved early game stays early after loading'] = !g.strainOpen('spitter') && g.strainOpen('walker');
    delete d2.state.strains;
    g.restoreGame(d2); g.paused = true;
    o['an older save knows every strain (nothing locked, nothing announced)'] = Object.keys(ZOMBIE_DEFS).every(t => g.strainOpen(t) && t in g.strains.seen);
    // cheat menu: NEXT MUTATION
    fresh(); g.toggleCheatMenu(true);
    const btn = document.getElementById('cheat-strain-go');
    o['the cheat menu shows the next mutation'] = !!btn && /Acid Spitter/.test(document.getElementById('cheat-strain-help').textContent);
    btn.click();
    o['EMERGE makes it emerge now'] = g.strainOpen('spitter') && /Bloated Pustule/.test(document.getElementById('cheat-strain-help').textContent);
    o['the guidebook explains it'] = !!GUIDE_ARTICLES.find(a => a.id === 'def_strains');
`);

await run(2, 'Notifications: envelopes at the bottom right, the letter, first sightings', `
    fresh(); g.emergeStrain('spitter', true);
    o['nothing on screen without messages'] = document.getElementById('notice-tray').classList.contains('off') && !letterOpen();
    // a Spitter walks into sight of a soldier
    const u = g.createUnit('rifleman', hq.x + 40, hq.y - 40); u.holdPosition = true;
    const z = g.createZombie('spitter', u.x + 140, u.y); z.speed = 0; sync();
    g.updateFogOfWar(); g._strainT = 0; g.updateStrains(0.05);
    const env = tray()[0];
    o['a new type in sight brings ONE message'] = g.notices.length === 1 && g.notices[0].topic === 'infected' && tray().length === 1 && chimes === 1;
    o['the envelope says what kind of message it is (' + (env && env.textContent) + ')'] = !!env && /NEW INFECTED/.test(env.textContent);
    env.style.animation = 'none';   // measure where it rests (the pop-up starts lower and small)
    const r = env.getBoundingClientRect(), ap = document.getElementById('action-panel').getBoundingClientRect();
    env.style.animation = '';
    o['it pops up at the bottom right, beside the action panel (' + Math.round(r.right) + ',' + Math.round(r.bottom) + ')'] = r.bottom > 860 - 120 && r.bottom <= 860 && r.right > 1400 - 320 && r.right <= ap.left + 1;
    g.clearSelection(); g.updateSelectionUI(); g.refreshNotices(true);
    env.style.animation = 'none';
    const r2 = env.getBoundingClientRect();
    env.style.animation = '';
    o['with nothing selected (no action panel) it sits in the corner (' + Math.round(r2.right) + ')'] = r2.right > 1400 - 30 && r2.bottom <= 860;
    o['it is animated (pop-up, glow, wiggle)'] = /nt-pop/.test(getComputedStyle(env).animationName) && /nt-wiggle/.test(getComputedStyle(env.querySelector('.nt-icon')).animationName);
    o['its colour is the topic colour'] = env.style.getPropertyValue('--nt') === NOTICE_TOPICS.infected.color;
    o['the radio mentions it too'] = radio.some(m => /NEW INFECTED SPOTTED: ACID SPITTER/.test(m));
    const z2 = g.createZombie('spitter', u.x + 120, u.y + 30); sync(); g.updateFogOfWar(); g._strainT = 0; g.updateStrains(0.05);
    o['a second Spitter is not news'] = g.notices.length === 1 && chimes === 1;
    o['a type out of sight is not announced'] = (() => { g.emergeStrain('brute', true); const b = g.createZombie('brute', 40, 40); sync(); g._strainT = 0; g.updateStrains(0.05); const ok = g.notices.length === 1; g.removeEntityQuiet(b); return ok; })();
    // reading it
    env.click();
    o['click = the letter opens, the envelope goes (read)'] = letterOpen() && tray().length === 0 && g.notices.length === 0;
    o['the letter has the type, what it does and its portrait'] = /ACID SPITTER/.test(document.querySelector('#notice-letter .nl-title').textContent) && /acid/i.test(document.querySelector('#notice-letter .nl-text').textContent) && document.querySelector('#notice-letter .nl-sprite').style.display !== 'none';
    g.panCameraToWorld(hq.x - 1500, hq.y - 1500);
    document.querySelector('#notice-letter .nl-goto').click();
    const cx = g.cam.x + g.canvas.width / (2 * g.cam.zoom), cy = g.cam.y + g.canvas.height / (2 * g.cam.zoom);
    o['LOCATE centres the camera on it'] = Math.hypot(cx - z.x, cy - z.y) < 80;
    key('KeyQ');
    o['Q closes the letter (nothing else)'] = !letterOpen() && g.selectedIds.size >= 0;
    // other topics, discard, overflow
    g.notify({ topic: 'quest', title: 'TEST QUEST', text: 'x' });
    const q = tray()[0];
    o['a quest message is a gold QUEST envelope'] = !!q && /QUEST/.test(q.textContent) && q.style.getPropertyValue('--nt') === NOTICE_TOPICS.quest.color;
    q.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    o['right-click throws it away unread'] = tray().length === 0 && g.notices.length === 0 && !letterOpen();
    for (let i = 0; i < 7; i++) g.notify({ topic: 'general', title: 'M' + i });
    o['at most five envelopes + a "+n MORE" chip'] = tray().length === 5 && /\\+2 MORE/.test(document.querySelector('#notice-tray .nt-more').textContent);
    for (let i = 7; i < 12; i++) g.notify({ topic: 'general', title: 'M' + i });
    o['at most eight unread messages are kept'] = g.notices.length === 8 && g.notices[0].title === 'M4';
    document.querySelector('#notice-tray .nt-more').click();
    o['"+n MORE" opens the oldest'] = letterOpen() && /M4/.test(document.querySelector('#notice-letter .nl-title').textContent);
    // save / load / menu
    const data = JSON.parse(JSON.stringify(g.serializeGame()));
    o['unread messages are saved, the open letter is not'] = Array.isArray(data.state.notices) && data.state.notices.length === 7 && !('_noticeOpen' in data.state) && typeof data.state.noticeSeq === 'number';
    g.restoreGame(data); g.paused = true; g.refreshNotices(true);
    o['after loading the envelopes are back, no letter open'] = tray().length === 5 && !letterOpen();
    delete data.state.notices; g.restoreGame(data); g.paused = true; g.refreshNotices(true);
    o['an older save has no messages'] = g.notices.length === 0 && tray().length === 0;
    g.notify({ topic: 'general', title: 'X' });
    g.endSession();
    o['nothing is shown on the main menu'] = document.getElementById('notice-tray').classList.contains('off') && !letterOpen();
`);

await run(3, 'Random events arrive as envelopes; the cheat menu dropdown', `
    g.toggleCheatMenu(true);
    const sel = document.getElementById('cheat-ev-select');
    o['a dropdown lists every event'] = !!sel && [...sel.options].map(x => x.value).join() === RANDOM_EVENT_ORDER.join() && /CARGO CRASH/.test(sel.options[0].textContent);
    sel.value = 'fog'; document.getElementById('cheat-ev-go').click();
    o['TRIGGER starts the chosen event'] = g.activeEvent() && g.activeEvent().key === 'fog';
    const env = tray()[0];
    o['an orange EVENT envelope with its hazard level arrives'] = !!env && env.dataset.topic === 'event' && /EVENT IV/.test(env.textContent) && env.style.getPropertyValue('--nt') === NOTICE_TOPICS.event.color;
    env.click();
    o['its letter shows the hazard level and the time left'] = /HAZARD IV/.test(document.querySelector('#notice-letter .nl-hazard').textContent) && /LEFT/.test(document.querySelector('#notice-letter .nl-live').textContent);
    document.getElementById('cheat-ev-end').click();
    g.refreshNotices(true);
    o['END stops it, and the open letter shows the outcome'] = !g.activeEvent() && /ENDED/.test(document.querySelector('#notice-letter .nl-live').textContent);
    g.closeNotice();
    sel.value = 'cargo_crash'; document.getElementById('cheat-ev-go').click();
    o['another event from the dropdown'] = g.activeEvent() && g.activeEvent().key === 'cargo_crash' && tray().length === 1;
`);

await run(4, 'Cheat menu: Instant Troop Production makes Bomber payload jobs instant', `
    const ab = g.createBuilding('airbase', hq.x + 140, hq.y - 300, true); sync();
    const b = g.createVehicle('bomber', ab.x, ab.y); g.removeEntityQuiet(b); b.state = 'stored'; ab.storedPlanes.push(b); g.initBomber(b);
    g.infiniteResources = true;
    // without the cheat the switch takes time
    b.ammo.bombs = 12;
    g.bomberEquipPayload(ab, b, 'napalm');
    o['without the cheat unloading takes game time'] = g.payloadJobBusy(b) && b.payload === 'standard';
    g.bomberCancelJob(ab, b, true);
    g.setCheat('instantProduction', true);
    g.bomberEquipPayload(ab, b, 'napalm');
    o['with Instant Production the old bombs are unloaded and the new racks fitted at once'] = !g.payloadJobBusy(b) && b.payload === 'napalm' && b.ammo.bombs === 0 && g.airbaseBombStore(ab).standard >= 12;
    g.bomberStartLoad(ab, b);
    o['…and loading is instant too'] = !g.payloadJobBusy(b) && b.ammo.bombs === BOMB_PAYLOADS.napalm.cap;
    // a job already running finishes when the cheat is switched on
    g.setCheat('instantProduction', false);
    g.bomberEquipPayload(ab, b, 'standard');
    const busy = g.payloadJobBusy(b);
    g.setCheat('instantProduction', true);
    o['a running job completes when the cheat is switched on'] = busy && !g.payloadJobBusy(b) && b.payload === 'standard';
    o['the cheat description mentions it'] = CHEAT_DEFS.find(d => d.key === 'instantProduction').desc.includes('payload');
`);

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
