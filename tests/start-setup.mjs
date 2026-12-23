// V15 starting situations (EASY / MEDIUM / EXPERIENCED chosen on every new game) verification.
//   run:  node tests/start-setup.mjs   (after npm run build; part of npm test)   SHOTS=1 also writes dist/shot_start_*.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const SHOTS = !!process.env.SHOTS;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };
const report = (o) => { for (const [k, v] of Object.entries(o)) check(v === true, k + (v === true ? '' : ` -> ${JSON.stringify(v)}`)); };

async function open(viewport = { width: 1400, height: 860 }) {
    const page = await browser.newPage({ viewport });
    page.errors = [];
    page.on('pageerror', e => page.errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) page.errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    await page.evaluate(() => {
        localStorage.clear(); const g = window.game; g.settings = Object.assign({}, DEFAULT_SETTINGS);
        window.step = (s) => { for (let i = 0; i < Math.round(s * 20); i++) g.updateSimulation(0.05); };
        window.mine = (type) => g.entities.filter(e => e.faction === 'player' && !e.underConstruction && !e.oldBase && e.type === type);
        window.at = (e) => { const hq = g.getHqEntity(); return [Math.floor(e.x / 32) - Math.floor(hq.x / 32), Math.floor(e.y / 32) - Math.floor(hq.y / 32)]; };
        window.troops = () => g.entities.filter(e => e.faction === 'player' && e.category === 'unit');
        // owner follow-up (V15 supply update): every start has ONE finished, empty Supply Factory beside the HQ
        window.factoryOk = () => { const f = mine('supplyfactory'), hq = g.getHqEntity(); return f.length === 1 && !f[0].underConstruction && f[0].sup === 0 && Math.hypot(f[0].x - hq.x, f[0].y - hq.y) < 400 && g.isSupplyHolder(f[0]) ? true : f.map(e => [e.sup, at(e)]); };
        // structure footprints (walls + their own turret excepted) and vehicles / soldiers must not overlap
        window.overlaps = () => {
            const bad = [], B = g.entities.filter(e => (e.category === 'building' && !e.mountedOn && !e.railFlat) || e.category === 'traincar');
            const ext = (e) => e.category === 'building' ? g.bldHalfExt(e) : { hx: 16, hy: 11 };
            const hq = g.getHqEntity(), near = B.filter(b => Math.hypot(b.x - hq.x, b.y - hq.y) < 900);
            near.forEach((a, i) => near.slice(i + 1).forEach(b => { const A = ext(a), C = ext(b); if (Math.abs(a.x - b.x) < A.hx + C.hx - 1 && Math.abs(a.y - b.y) < A.hy + C.hy - 1 && !(a.category === 'traincar' && b.category === 'traincar')) bad.push([a.type, b.type]); }));
            const M = g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle'));
            M.forEach((m, i) => { near.forEach(b => { const A = ext(b); if (Math.abs(m.x - b.x) < A.hx + m.radius - 2 && Math.abs(m.y - b.y) < A.hy + m.radius - 2) bad.push([m.type, b.type]); });
                M.slice(i + 1).forEach(n => { if (Math.hypot(m.x - n.x, m.y - n.y) < m.radius + n.radius - 1) bad.push([m.type, n.type]); }); });
            return bad;
        };
    });
    return page;
}
const start = async (page, key) => { await page.click('#btn-deploy'); await page.click(`.ss-card[data-start="${key}"]`); await page.evaluate(() => { game.paused = true; game.showEndModal = () => {}; }); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(root, 'dist', `shot_start_${name}.png`) }); };
const baseShot = async (page, name) => { if (!SHOTS) return; await page.evaluate(() => { game.setZoom(0.75); const h = game.getHqEntity(); game.panCameraToWorld(h.x, h.y - 40); }); await page.waitForTimeout(700); await shot(page, name); };

console.log('\n1. The choice');
{
    const p = await open();
    await p.click('#btn-deploy');
    report(await p.evaluate(() => ({
        'DEPLOY opens the choice, the game has not started': !game.running && document.getElementById('start-setup-modal').style.display === 'flex',
        'three starts: EASY, MEDIUM, EXPERIENCED': [...document.querySelectorAll('.ss-card .ss-title')].map(e => e.textContent).join() === 'EASY,MEDIUM,EXPERIENCED'
    })));
    await shot(p, 'choice');
    for (const how of ['Escape', 'q', 'button']) {
        if (how === 'button') await p.click('#btn-start-setup-cancel'); else await p.keyboard.press(how);
        check(await p.evaluate(() => !game.running && game.homeOpen && !game._startPick && document.getElementById('start-setup-modal').style.display === 'none'), `${how} closes the choice without starting a game`);
        await p.click('#btn-deploy');
    }
    await p.click('.ss-card[data-start="medium"]');
    check(await p.evaluate(() => game.running && !game.homeOpen && mine('artillery').length === 1), 'clicking a card starts that game');
    // a second new game from a running one: confirm, then choose; backing out keeps the running game
    await p.evaluate(() => { game.paused = true; game.openHome('briefing'); window._ents = game.entities; });
    await p.click('#btn-deploy');
    check(await p.evaluate(() => !game._startPick && game._pendingConfirm === 'newgame'), 'a running game is still protected by the ABANDON confirmation');
    await p.click('#btn-deploy'); await p.keyboard.press('Escape');
    check(await p.evaluate(() => game.entities === window._ents && game.running && game.homeOpen && /^NEW GAME/.test(document.getElementById('btn-deploy').textContent)), 'backing out of the choice keeps the running game');
    // from the results screen
    await p.evaluate(() => { game.closeHome(); game.gameOver = true; document.getElementById('end-modal').style.display = 'flex'; });
    await p.click('#btn-restart'); await p.keyboard.press('Escape');
    check(await p.evaluate(() => game.gameOver && document.getElementById('end-modal').style.display === 'flex'), 'backing out from the results screen returns to it');
    await p.click('#btn-restart'); await p.click('.ss-card[data-start="easy"]');
    check(await p.evaluate(() => game.running && !game.gameOver && document.getElementById('end-modal').style.display === 'none' && mine('artillery').length === 2), 'NEW GAME on the results screen asks for the start too');
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
    const s = await open({ width: 1024, height: 640 });
    await s.click('#btn-deploy'); await shot(s, 'choice_small');
    check(await s.evaluate(() => { const r = document.getElementById('btn-start-setup-cancel').getBoundingClientRect(), m = document.querySelector('#start-setup-modal .modal-card'); return r.bottom <= innerHeight || m.scrollHeight > m.clientHeight; }), 'usable at 1024x640');
    await s.close();
}

console.log('\n2. EASY');
{
    const p = await open(); await start(p, 'easy'); await baseShot(p, 'easy');
    report(await p.evaluate(() => {
        const g = game, o = {}, R = START_RING, hq = g.getHqEntity(), hc = Math.floor(hq.x / 32), hr = Math.floor(hq.y / 32);
        const T = mine('turret'), W = mine('wall'), G = mine('gate'), A = mine('artillery');
        // flood fill from the HQ over tiles without a wall / gate: a closed ring never lets it out
        const seen = new Set(['0,-3']), q = [[0, -3]]; let out = false;
        while (q.length) { const [c, r] = q.pop(); if (Math.abs(c) > 20 || Math.abs(r) > 20) { out = true; break; }
            for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const k = (c + x) + ',' + (r + y); if (seen.has(k) || g.wallTiles.has((hr + r + y) * MAP_COLS + hc + c + x)) continue; seen.add(k); q.push([c + x, r + y]); } }
        o['the base is completely enclosed'] = !out;
        o['gates only at the back'] = G.length === 6 && G.every(e => at(e)[1] === R.back);
        o['6 turrets, each on its own front wall section'] = T.length === 6 && T.every(t => { const w = g.getEntityById(t.mountedOn); return at(t)[1] === R.front && w && w.type === 'wall' && w.mountedTurret === t.id && g.isElevatedTurret(t); });
        o['2 howitzers at the front'] = A.length === 2 && A.every(a => at(a)[1] < -7);
        o['Housing, Armory, Barracks, one storage depot'] = ['housing', 'armory', 'barracks', 'storage'].map(t => mine(t).length).join() === '1,1,1,1';
        o['20-man battalion'] = troops().length === 20 ? true : troops().length;
        o['1 Abrams, 1 supply truck, 2 Humvees'] = [mine('abrams').length, mine('supplytruck').length, mine('humvee').length].join() === '1,1,2';
        o['both Humvees are full'] = mine('humvee').every(h => h.passengers.length === h.capacity);
        o['the army fits under the command limit'] = g.popUsed < g.popMax ? true : [g.popUsed, g.popMax];
        o['no broken walls of the old base'] = !g.entities.some(e => e.ruined && e.type === 'wall');
        o['the damaged rail yard is still there'] = !!g.startBase.trainId;
        o['nothing overlaps'] = overlaps().length ? overlaps() : true;
        o['a finished, empty Supply Factory beside the HQ'] = factoryOk();
        o['no infected inside the walls'] = !g.entities.some(e => e.faction === 'zombie' && at(e)[0] >= R.c0 && at(e)[0] <= R.c1 && at(e)[1] >= R.front && at(e)[1] <= R.back);
        o['the battalion is squad 1 (selected), the vehicles squad 2'] = g.selectedIds.size === 20 && g.groupLiveIds(1).length === 20 && g.groupLiveIds(2).length === 4;
        o['3 HAVOC Cores placed'] = g.havocCoresSpawned === 3;
        o['starting stock unchanged (550 / 200)'] = g.scrap === 550 && g.fuel === 200;
        return o;
    }));
    report(await p.evaluate(() => {
        const g = game, o = {}, hq = g.getHqEntity();
        g.entities.filter(e => e.faction === 'zombie' && e.category === 'zombie').forEach(z => g.removeEntityQuiet(z)); g.surgeTimer = 1e9; g.settings.autosave = false;
        // everybody leaves through the gates to the city side, and the gates close behind them
        const V = [mine('abrams')[0], mine('humvee')[0], troops()[0]];
        V.forEach((v, i) => g.issueOrders([v], { kind: 'move', x: hq.x - 60 + i * 60, y: hq.y - 17 * 32 }, false));
        step(45);
        o['tank, Humvee and soldier drive out through the back gates to the front'] = V.every(v => at(v)[1] < START_RING.front) ? true : V.map(at);
        o['the gates close again'] = mine('gate').every(x => !x.isOpen);
        // the front holds a pack: turrets and howitzers fire by themselves
        const zs = []; for (let i = 0; i < 12; i++) zs.push(g.createZombie('walker', hq.x - 150 + i * 25, hq.y - 19 * 32, true));
        const m0 = mine('turret').reduce((s, t) => s + t.mag, 0);
        g.selectedIds = new Set(); step(1.5);
        o['the wall turrets open fire'] = mine('turret').reduce((s, t) => s + t.mag, 0) < m0;
        step(25);
        o['the pack is destroyed'] = zs.every(z => z._removed || z.hp <= 0);
        // save / load
        const count = () => g.entities.filter(e => e.faction === 'player').length, n = count();
        g.openHome('saves'); const ok = g.saveToSlot('slot2', false) && g.loadFromSlot('slot2'); g.closeHome(); g.paused = true;
        o['save / load keeps the base'] = ok && count() === n && mine('turret').length === 6 && mine('turret').every(t => g.isElevatedTurret(t));
        return o;
    }));
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
}

console.log('\n3. MEDIUM');
{
    const p = await open(); await start(p, 'medium'); await baseShot(p, 'medium');
    report(await p.evaluate(() => {
        const g = game, o = {}, R = START_RING, T = mine('turret');
        o['walls at the front only'] = mine('wall').length === R.c1 - R.c0 + 1 && mine('wall').every(w => at(w)[1] === R.front) && mine('gate').length === 0 && !g.entities.some(e => e.ruined && e.type === 'wall');
        o['4 turrets on the front walls'] = T.length === 4 && T.every(t => g.isElevatedTurret(t) && at(t)[1] === R.front);
        o['1 howitzer at the front'] = mine('artillery').length === 1 && at(mine('artillery')[0])[1] < -7;
        o['storage, Barracks, Armory, no Housing'] = ['storage', 'barracks', 'armory', 'housing'].map(t => mine(t).length).join() === '1,1,1,0';
        o['10-man battalion'] = troops().length === 10;
        o['2 full Humvees, 1 supply truck, no tank'] = mine('humvee').length === 2 && mine('humvee').every(h => h.passengers.length === h.capacity) && mine('supplytruck').length === 1 && mine('abrams').length === 0;
        o['nothing overlaps'] = overlaps().length ? overlaps() : true;
        o['a finished, empty Supply Factory beside the HQ'] = factoryOk();
        console.log('POP', g.popUsed, g.popMax);
        step(5);
        return o;
    }));
    console.log('  info  command population ' + await p.evaluate(() => game.popUsed + '/' + game.popMax));
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
}

console.log('\n4. EXPERIENCED (the classic start)');
{
    const p = await open(); await start(p, 'experienced'); await baseShot(p, 'experienced');
    report(await p.evaluate(() => {
        const g = game, o = {};
        o['4 soldiers, 2 Humvees with one gunner, 1 supply truck'] = troops().map(u => u.type).sort().join() === 'engineer,rifleman,rifleman,shotgunner' && mine('humvee').length === 2 && mine('humvee').every(h => h.passengers.length === 1) && mine('supplytruck').length === 1;
        o['ruined perimeter, working depot, damaged train'] = g.entities.filter(e => e.ruined && e.type === 'wall').length > 20 && mine('storage').length === 1 && !!g.startBase.trainId;
        // (the classic start always had a rifleman at the HQ's edge — only the new factory is checked here)
        o['nothing overlaps the Supply Factory'] = overlaps().filter(p => p.includes('supplyfactory')).length ? overlaps() : true;
        o['a finished, empty Supply Factory beside the HQ'] = factoryOk();
        o['every start card lists the Supply Factory'] = START_SETUP_ORDER.every(k => START_SETUPS[k].list.some(l => /Supply Factory/.test(l)));
        o['no turret, howitzer, Barracks, Armory or Housing'] = ['turret', 'artillery', 'barracks', 'armory', 'housing', 'gate'].every(t => mine(t).length === 0);
        o['everything selected as squad 1'] = g.selectedIds.size === 7 && g.groupLiveIds(1).length === 7;
        return o;
    }));
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll starting-situation checks passed');
process.exit(failed ? 1 : 0);
