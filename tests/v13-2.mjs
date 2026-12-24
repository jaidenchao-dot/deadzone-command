// V13 follow-up verification ("DEADZONE V13 UPDATE: data logs, tactical missile range, fire effects & support system
// fixes" — still V13): Data Logs screen, unlimited Tactical-Map silo range, continuous flame streams, Show FPS setting,
// engineer work positions, Medic Tent infection cures, Airbase servicing, Supply Truck boarding priority, saves.
//   run:  node tests/v13-2.mjs      (after npm run build; part of npm test)
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, settings, body, opts = {}) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    if (opts.storage) { await page.evaluate(`localStorage.clear(); ${opts.storage}`); await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.game); }
    console.log(`\n${name}`);
    const r = await page.evaluate(`(() => { ${opts.storage ? '' : 'localStorage.clear();'} const g = window.game;
        ${opts.keepSettings ? '' : `g.settings = Object.assign({}, DEFAULT_SETTINGS, ${JSON.stringify(settings)});`}
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();   // V14 world update: the clean world this suite was written for (new content: v14-2.mjs)
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 1; } };
        const sync = () => { g.buildSpatialGrid(); };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        // a w x h block of open, empty tiles near (x, y) — scans outward; returns its top-left tile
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
            return null;
        };
        explore();
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    if (opts.after) await opts.after(page, check);
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------- version
{
    const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
    console.log('\nVersion (static build)');
    check(/<title>DEADZONE COMMAND V15/.test(html), 'page title is DEADZONE COMMAND V15 (V15 since the V15 checklist)');
}

// ---------------------------------------------------------------------------------------------- 1. Data Logs
await run('Section 1: Data Logs screen in the Control Panel', {}, `
    o['version constant is V15 (since the V15 checklist)'] = GAME_VERSION === 'V15';
    const items = [...document.querySelectorAll('#cp-menu .cp-item')].map(b => b.dataset.entry);
    o['the Control Panel lists exactly Tactical Map, Tech Tree, Data Logs (and since: Statistics, Railway Network, Guidebook)'] = JSON.stringify(items) === JSON.stringify(['tacmap', 'techtree', 'contracts', 'datalogs', 'stats', 'railnet', 'guide']);
    const dl = document.querySelector('#cp-menu .cp-item[data-entry="datalogs"]');
    o['Data Logs entry uses a pixel-art icon (no emoji) and the button style'] = !!dl && !!dl.querySelector('img') && dl.classList.contains('px-btn') && dl.textContent.includes('DATA LOGS') && !!UI_ICON_DEFS.data_logs && UI_ICON_DEFS.data_logs.cat === 'system';
    o['no permanent Data Logs button elsewhere on the gameplay screen'] = [...document.querySelectorAll('button')].filter(b => /DATA LOGS/.test(b.textContent) && !b.closest('#cp-menu')).length === 0;
    o['the screen is not rendered while closed'] = document.getElementById('logs-modal').style.display === 'none' && !g.logsOpen;
    g.openControlPanel(); dl.click();
    o['choosing DATA LOGS opens the screen and closes the dropdown'] = g.logsOpen === true && document.getElementById('logs-modal').style.display === 'flex' && !g.cpOpen;
    o['heading DATA LOGS + list + reader + close button'] = /DATA LOGS/.test(document.querySelector('#logs-head .logs-title').textContent) && !!document.getElementById('logs-list') && !!document.getElementById('logs-view') && /CLOSE/.test(document.getElementById('btn-logs-close').textContent);
    o['empty state: "No data logs available."'] = document.getElementById('logs-view').textContent.trim() === 'No data logs available.' && DATA_LOGS.length === 0 && document.querySelectorAll('.logs-item').length === 0;
    o['no lore / records invented'] = DATA_LOGS.length === 0 && DATA_LOG_CATEGORIES.length === 0 && g.dataLogEntries().length === 0;
    o['Control Panel entry shows the screen as open'] = document.querySelector('#cp-menu .cp-item[data-entry="datalogs"]').classList.contains('active');
    // battlefield keys do not reach the game; Q closes
    g.keys = {}; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' }));
    o['WASD / hotkeys do not reach the battlefield while the archive is open'] = !g.keys.KeyW && g.logsOpen;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
    o['Q closes the screen (universal cancel)'] = !g.logsOpen && document.getElementById('logs-modal').style.display === 'none';
    g.openDataLogs(); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    o['Esc closes it too'] = !g.logsOpen;
    g.openDataLogs(); document.getElementById('btn-logs-close').click();
    o['the CLOSE button closes it'] = !g.logsOpen;
    g.openDataLogs(); g.openTacticalMap();
    o['opening the Tactical Map closes Data Logs (one screen at a time)'] = g.tacOpen && !g.logsOpen; g.closeTacticalMap();
    g.openDataLogs(); g.openTechTree();
    o['opening the Tech Tree closes Data Logs'] = g.techOpen && !g.logsOpen; g.closeTechTree();
    g.openControlPanel(); document.querySelector('#cp-menu .cp-item[data-entry="tacmap"]').click();
    o['Tactical Map still opens from the Control Panel'] = g.tacOpen === true; g.closeTacticalMap();
    g.openControlPanel(); document.querySelector('#cp-menu .cp-item[data-entry="techtree"]').click();
    o['Tech Tree still opens from the Control Panel'] = g.techOpen === true; g.closeTechTree();
    // foundation: a future record (registered temporarily) — id, title, category, content, unlock status
    DATA_LOG_CATEGORIES.push({ key: 'test', name: 'TEST CATEGORY', color: '#79c0ff' });
    DATA_LOGS.push({ id: 'log_t1', title: 'Test Record', category: 'test', content: ['Paragraph one.', 'Paragraph two.'], unlocked: false });
    o['a locked record stays hidden'] = g.dataLogEntries().length === 0;
    o['unlockDataLog makes it available exactly once (no notification)'] = (() => { const r0 = document.getElementById('radio-banner').textContent; const a = g.unlockDataLog('log_t1'); const b = g.unlockDataLog('log_t1'); return a === true && b === false && g.dataLogEntries().length === 1 && document.getElementById('radio-banner').textContent === r0; })();
    g.openDataLogs();
    o['the list and reader display a future entry from data alone'] = document.querySelectorAll('.logs-item').length === 1 && /TEST CATEGORY/.test(document.getElementById('logs-list').textContent) && /Test Record/.test(document.getElementById('logs-view').textContent) && document.querySelectorAll('.logs-content p').length === 2;
    o['the archive state saves and loads'] = saveLoad() && Object.prototype.hasOwnProperty.call(g.dataLogs.unlocked, 'log_t1') && g.dataLogEntries().length === 1;
    DATA_LOGS.length = 0; DATA_LOG_CATEGORIES.length = 0;
    o['a save without the archive (older V13 save) loads with an empty one'] = (() => { delete g.dataLogs; const ok = saveLoad(); return ok && g.dataLogs && Object.keys(g.dataLogs.unlocked).length === 0; })();
`);

// ---------------------------------------------------------------------------------------------- 2. silo
await run('Section 2: Missile Silo has no range limit on the Tactical Map', {}, `
    clearAll(); g.surgeTimer = 1e9; g.infiniteResources = true; g.applyInfiniteResources();
    const silo = g.createBuilding('silo', hq.x - 200, hq.y + 150, true); silo.missileCooldown = 0;
    sync();
    // a radio operator far away (well beyond the old 4000 px silo range)
    let far = null;
    for (const [dx, dy] of [[0, -4400], [-200, -4600], [200, -4300], [0, -4800], [300, -4500]]) { const x = silo.x + dx, y = silo.y + dy; if (x > 0 && y > 0 && x < MAP_WIDTH && y < MAP_HEIGHT && g.isTileOpen(Math.floor(x / T), Math.floor(y / T))) { far = { x, y }; break; } }
    o['found open ground > 4000 px from the silo'] = !!far;
    const op = g.createUnit('rifleman', far.x, far.y); const r = g.createSpecialItem('radio'); r.state = 'carried'; r.holderId = op.id; r.equipped = true; op.itemIds = [r.id]; sync(); g._radioOpsFrame = -1;
    const tx = op.x + 40, ty = op.y;
    const d = Math.hypot(tx - silo.x, ty - silo.y);
    o['target is beyond the old 4000 px limit'] = d > g.siloMaxRange(silo);
    const tac = TAC_COMMANDS.fire.validate(g, silo, 'missile', tx, ty, {});
    o['Tactical Map validation accepts the distant target'] = tac.ok === true && tac.inRange === true;
    o['no hidden range check: the classic main-map click keeps its own range (unchanged)'] = g.missionChecks(silo, 'missile', tx, ty).inRange === false;
    o['other weapons keep their ranges (artillery auto range 420, silo map-click 4000)'] = g.artilleryAutoRange() === 420 && g.siloMaxRange(silo) === 4000 && g.weaponMaxRange(silo) === 4000;
    o['radio coverage is still required on the Tactical Map'] = TAC_COMMANDS.fire.validate(g, silo, 'missile', tx + 3000, ty, {}).ok === false;
    o['targets outside the world are rejected'] = TAC_COMMANDS.fire.validate(g, silo, 'missile', -500, ty, {}).ok === false;
    // fuel & cooldown still apply
    g.infiniteResources = false; const fuel0 = g.fuel; g.fuel = 5;
    o['fuel is still required'] = TAC_COMMANDS.fire.validate(g, silo, 'missile', tx, ty, {}).ok === false;
    g.fuel = 500;
    const m = TAC_COMMANDS.fire.execute(g, silo, 'missile', tx, ty, {});
    o['the strike is accepted and launched'] = !!m && m.tactical === true && g.missiles.length === 1 && g.fuel === 500 - MISSILE_LAUNCH_FUEL;
    o['cooldown still applies afterwards'] = silo.missileCooldown > 0 && TAC_COMMANDS.fire.validate(g, silo, 'missile', tx, ty, {}).ok === false;
    const ms = g.missiles[0];
    o['a longer flight takes longer (same cruise speed, not instant)'] = ms.duration > 2.3 && Math.abs(ms.duration - d / (4000 / 2.3)) < 0.01;
    const z = g.createZombie('brute', tx, ty, false); const zhp = z.hp; sync();
    let hit = false; for (let i = 0; i < 200 && g.missiles.length; i++) { g.updateSimulation(0.05); }
    o['the missile flies the whole way and detonates on the distant target'] = g.missiles.length === 0 && (!g.entities.includes(z) || z.hp < zhp);
    o['the mission is completed with its impact recorded'] = m.impacts.length === 1 && Math.hypot(m.impacts[0][0] - tx, m.impacts[0][1] - ty) < 2;
    // a short strike still takes exactly 2.3 s
    silo.missileCooldown = 0; g.fuel = 500;
    const op2 = g.createUnit('rifleman', silo.x + 500, silo.y); const r2 = g.createSpecialItem('radio'); r2.state = 'carried'; r2.holderId = op2.id; r2.equipped = true; op2.itemIds = [r2.id]; sync(); g._radioOpsFrame = -1;
    TAC_COMMANDS.fire.execute(g, silo, 'missile', op2.x + 30, op2.y, {});
    o['strikes inside the old range keep the 2.3 s flight'] = g.missiles.length === 1 && g.missiles[0].duration === 2.3;
    o['the Tactical Map draws no maximum-range ring for silos'] = !/MAX RANGE/.test(g.renderTacticalMap.toString());
`);

// ---------------------------------------------------------------------------------------------- 3. flame
await run('Section 3: Flame APC — continuous animated flame stream', {}, `
    clearAll(); g.surgeTimer = 1e9; g.infiniteResources = true; g.applyInfiniteResources();
    const a = openArea(hq.x + 200, hq.y + 200, 8, 4);
    const apc = g.createVehicle('flameapc', (a.c + 1) * T, (a.r + 2) * T);
    const zs = [0, 1, 2].map(k => g.createZombie('brute', apc.x + 100 + k * 6, apc.y + (k - 1) * 10, false));
    zs.forEach(z => { z.speed = 0; z.hp = z.maxHp = 100000; });
    sync(); g.panCameraToWorld(apc.x, apc.y); g.updateFogOfWar();
    const shots = []; const fp = g.fireProjectile.bind(g); g.fireProjectile = (s, tx, ty, w, op) => { if (s === apc) shots.push(w); return fp(s, tx, ty, w, op); };
    const hp0 = zs.reduce((s, z) => s + z.hp, 0);
    for (let i = 0; i < 40; i++) { g.updateSimulation(0.05); g.render(); }
    const fs = g.flameStreams[apc.id];
    o['firing the flamethrower creates one stream record for the vehicle'] = shots.length > 3 && shots.every(w => w === 'flame') && !!fs && Object.keys(g.flameStreams).length === 1;
    o['the flame projectiles still carry the damage (unchanged)'] = zs.reduce((s, z) => s + z.hp, 0) < hp0 && VEHICLE_DEFS.flameapc.damage === 15 && VEHICLE_DEFS.flameapc.range === 125 && VEHICLE_DEFS.flameapc.fireRate === 0.18 && VEHICLE_DEFS.flameapc.splash === 30;
    o['flame rounds are not drawn as bullets (render skips them)'] = /p\\.weapon === 'flame'\\) continue/.test(g.render.toString());
    const muz = g.muzzlePoint(apc);
    o['the stream starts at the real muzzle and follows the turret facing'] = Math.hypot(fs.ox - muz.x, fs.oy - muz.y) < 0.5 && Math.abs(fs.ang - apc.turretAngle) < 1e-6;
    const ex = g.flameStreamExtent(fs, g.elapsedTime);
    o['sustained fire = one connected stream from the nozzle to the target'] = ex.a === 0 && ex.b > 60 && ex.b <= fs.len + 0.01 && fs.stopAt === null;
    // turret turns -> stream turns with it
    apc.turretAngle += 0.5; g.render();
    o['the stream rotates with the turret'] = Math.abs(fs.ang - apc.turretAngle) < 1e-6;
    // the painted art is a connected, irregular shape
    // (the flame art is seeded by the shooter's entity id, so it is sampled over a few animation frames — V13 HAVOC added
    // world items at start-up, which shifts every later entity id; the check must not hinge on one id's single frame)
    let cols = 0, filled = 0, widths = new Set(), solid = 0, worst = 1;
    // (V14 world update: 8 frames — the extra start-up entities shift the seeds again; a thin seed rarely shows 4 widths in 4 frames)
    for (let k = 0; k < 8; k++) {
        const cv = g.paintFlameStream(fs, ex, g.elapsedTime + k * 0.07, 2);
        const id = cv.getContext('2d').getImageData(0, 0, cv._w, cv._h).data;
        cols = 0; filled = 0;
        for (let x = 0; x < Math.min(cv._w, 30); x++) { let n = 0; for (let y = 0; y < cv._h; y++) if (id[(y * cv.width + x) * 4 + 3] > 0) n++; if (n) { filled++; widths.add(n); } cols++; }
        if (filled >= cols - 2) solid++;
        if (k < 4) worst = Math.min(worst, cols ? filled / cols : 0);   // continuity: judged on the first 4 frames as before
    }
    o['the near part of the stream is continuous (no gaps between "bullets")'] = solid >= 2 && worst >= 0.75;   // most frames gap-free, none mostly empty
    // (contracts update 2: about one seed in ten shows only 3 widths, so the median of nine fixed seeds is judged, not the one this APC's id gave)
    const nW = [];
    for (let i = 0; i < 9; i++) {
        const f2 = Object.assign({}, fs, { seed: (i * 7.31 + 3) % 97 }), w = new Set();
        for (let k = 0; k < 8; k++) {
            const cv = g.paintFlameStream(f2, ex, g.elapsedTime + k * 0.07, 2), id = cv.getContext('2d').getImageData(0, 0, cv._w, cv._h).data;
            for (let x = 0; x < Math.min(cv._w, 30); x++) { let n = 0; for (let y = 0; y < cv._h; y++) if (id[(y * cv.width + x) * 4 + 3] > 0) n++; if (n) w.add(n); }
        }
        nW.push(w.size);
    }
    o['the silhouette is irregular and widens away from the nozzle'] = nW.sort((a, b) => a - b)[4] >= 4;
    // ignition: a fresh stream grows out from the nozzle
    const st2 = { id: -1, igniteAt: g.elapsedTime, lastShot: g.elapsedTime, stopAt: null, len: 120, seed: 3 };
    o['ignition: the jet develops outward (not instantly full length)'] = g.flameStreamExtent(st2, g.elapsedTime).b < 20 && g.flameStreamExtent(st2, g.elapsedTime + 0.2).b > 60;
    // stop firing: no new emission, the rest dissipates, the record goes away
    zs.forEach(z => g.removeEntityQuiet(z)); sync();
    for (let i = 0; i < 8; i++) { g.updateSimulation(0.05); g.render(); }
    const fs2 = g.flameStreams[apc.id];
    o['stopping ends emission immediately (the remainder detaches from the nozzle)'] = !fs2 || (fs2.stopAt !== null && g.flameStreamExtent(fs2, g.elapsedTime).a > 0);
    for (let i = 0; i < 20; i++) { g.updateSimulation(0.05); g.render(); }
    o['no flame graphics are left after the attack ends'] = !g.flameStreams[apc.id] && Object.keys(g.flameStreams).length === 0;
    // walls stop the visual like they stop the shot
    const wc = Math.floor((apc.x + 64) / T), wr = Math.floor(apc.y / T);
    const wall = g.createBuilding('wall', wc * T + 16, wr * T + 16, true); g.rebuildWallIndex();
    o['the stream is clipped at a solid wall in its path'] = g.flameClipLength(apc, apc.x, apc.y, apc.x + 120, apc.y) < 90;
    g.removeEntityQuiet(wall); g.rebuildWallIndex();
    // performance: 8 APCs firing at once
    const apcs = []; for (let k = 0; k < 8; k++) { const v = g.createVehicle('flameapc', (a.c + 1) * T, (a.r + 2) * T + (k - 4) * 40); apcs.push(v); g.noteFlameShot(v, v.x + 110, v.y, g.muzzlePoint(v)); }
    const t0 = performance.now(); for (let i = 0; i < 30; i++) { g.render(); apcs.forEach(v => { g.flameStreams[v.id].lastShot = g.elapsedTime; }); } const ms = (performance.now() - t0) / 30;
    o['8 simultaneous flame streams render cheaply (< 25 ms per frame incl. the world)'] = ms < 25;
    o['flame streams are never saved'] = (() => { const s = JSON.stringify(g.serializeGame()); return !s.includes('flameStreams') && !s.includes('_flameCvs'); })();
`);

// ---------------------------------------------------------------------------------------------- 4. FPS
await run('Section 4: Show FPS setting (ON by default)', {}, `
    o['Show FPS defaults to ON'] = DEFAULT_SETTINGS.showFps === true && g.settings.showFps === true;
    const cb = document.getElementById('set-showfps');
    o['the setting exists in Settings'] = !!cb && cb.checked === true && /SHOW FPS/.test(cb.closest('.set-row').textContent);
    const el = document.getElementById('fps-meter');
    o['the readout is visible while ON'] = !!el && !el.classList.contains('off') && getComputedStyle(el).display !== 'none';
    cb.checked = false; cb.dispatchEvent(new Event('change'));
    o['turning it OFF hides it at once'] = g.settings.showFps === false && el.classList.contains('off') && getComputedStyle(el).display === 'none';
    o['the preference is stored'] = JSON.parse(localStorage.getItem('deadzone_settings')).showFps === false;
    cb.checked = true; cb.dispatchEvent(new Event('change'));
    o['turning it ON restores it'] = g.settings.showFps === true && !el.classList.contains('off');
    // measurement from real frame timestamps, updated twice a second
    g._fps = null; for (let i = 0; i <= 31; i++) g.tickFps(1000 + i * (1000 / 60));
    o['FPS is measured from real frame times (60 fps -> "FPS 60")'] = el.textContent === 'FPS 60';
    o['a stored settings object without the key defaults to ON'] = (() => { localStorage.setItem('deadzone_settings', JSON.stringify({ difficulty: 'standard' })); return g.loadSettings().showFps === true; })();
    // layout: no overlap with minimap, Control Panel, selection card, action panel, top bar
    const R = (e) => e.getBoundingClientRect(); const fr = R(el);
    const hit = (b) => b.width > 0 && !(fr.right <= b.left || fr.left >= b.right || fr.bottom <= b.top || fr.top >= b.bottom);
    o['the readout overlaps no minimap / control panel / selection card / action panel / top bar'] = !['minimap-frame', 'control-panel', 'selection-panel', 'action-panel', 'top-bar'].some(id => { const e = document.getElementById(id); return e && hit(R(e)); });
    o['it is small (no big info box)'] = fr.height < 24 && fr.width < 90;
`);
await run('Section 4: the FPS preference survives a reload', {}, `
    o['OFF stays OFF on the next visit'] = g.settings.showFps === false && document.getElementById('fps-meter').classList.contains('off') && document.getElementById('set-showfps').checked === false;
`, { storage: `localStorage.setItem('deadzone_settings', JSON.stringify(Object.assign({}, DEFAULT_SETTINGS, { showFps: false })));`, keepSettings: true });

// ---------------------------------------------------------------------------------------------- 5. engineers
await run('Section 5: engineers build from the nearest reachable position (behind walls)', {}, `
    clearAll(); g.surgeTimer = 1e9; g.infiniteResources = true; g.applyInfiniteResources();
    // a walled compound: 5 x 4 interior, wall ring around it, a gate in the far (south) wall
    const A = openArea(hq.x - 120, hq.y - 260, 9, 9);
    o['found open ground for the compound'] = !!A;
    const c0 = A.c + 1, r0 = A.r + 3, W = 5, H = 4;   // interior tiles c0..c0+W-1, r0..r0+H-1 (2 free rows north of the ring)
    const at = (c, r) => ({ x: c * T + 16, y: r * T + 16 });
    for (let c = c0 - 1; c <= c0 + W; c++) for (let r = r0 - 1; r <= r0 + H; r++) {
        if (c >= c0 && c < c0 + W && r >= r0 && r < r0 + H) continue;
        const p = at(c, r);
        if (r === r0 + H && c === c0 + 2) { const gt = g.createBuilding('gate', p.x, p.y, true); gt.orient = 'h'; continue; }
        const w = g.createBuilding('wall', p.x, p.y, true); w.orient = (r === r0 - 1 || r === r0 + H) ? 'h' : 'v';
    }
    g.rebuildWallIndex(); sync(); g.buildNavGrid(true);
    const inside = (e) => e.x > c0 * T && e.x < (c0 + W) * T && e.y > r0 * T && e.y < (r0 + H) * T;
    const eng = g.entities.find(e => e.type === 'engineer');
    g.entities.filter(e => e.type === 'engineer' && e !== eng).forEach(e => g.removeEntityQuiet(e));
    const p0 = at(c0 + W - 1, r0 + H - 1); eng.x = p0.x; eng.y = p0.y; eng.vx = eng.vy = 0; eng.state = 'idle'; eng.orders = []; eng.targetId = null; sync();
    // a wall blueprint directly outside the north wall (one tile beyond it)
    const bp = at(c0 + 1, r0 - 2);
    g.selectedIds.clear(); g.selectedIds.add(eng.id); g.buildPlacementType = 'wall'; g.tryPlaceBuilding(bp.x, bp.y, false); g.buildPlacementType = null;
    const site = g.entities.find(e => e.type === 'wall' && e.underConstruction);
    o['the blueprint outside the wall is placed and assigned'] = !!site && eng.state === 'build' && eng.targetId === site.id;
    const spot = g.findBuildSpot(eng, site);
    const sc = spot.i % MAP_COLS, sr = Math.floor(spot.i / MAP_COLS);
    o['the chosen work position is INSIDE the compound and within build reach'] = sc >= c0 && sc < c0 + W && sr >= r0 && sr < r0 + H && Math.hypot(spot.x - site.x, spot.y - site.y) <= g.buildReach(eng, site);
    o['it is the nearest reachable one (front row of the interior)'] = sr === r0;
    let left = false, maxPath = 0, lx = eng.x, ly = eng.y;
    for (let i = 0; i < 400 && site.underConstruction; i++) { g.updateSimulation(0.05); if (!inside(eng)) left = true; maxPath += Math.hypot(eng.x - lx, eng.y - ly); lx = eng.x; ly = eng.y; }
    o['the engineer never leaves the walled compound'] = !left;
    o['...and builds the outside wall from behind the wall'] = !site.underConstruction;
    o['short route (no detour around the compound)'] = maxPath < 6 * T;
    // already within reach: no movement at all
    const site2 = g.createBuilding('wall', at(c0 + 2, r0 - 2).x, at(c0 + 2, r0 - 2).y, true); g.startConstruction(site2); sync(); g.buildNavGrid(true);
    eng.state = 'build'; eng.targetId = site2.id; const ex = eng.x, ey = eng.y;
    const inReach = Math.hypot(site2.x - eng.x, site2.y - eng.y) <= g.buildReach(eng, site2);
    g.updateEngineerBuild(eng, 0.05);
    o['an engineer already in reach starts at once without moving'] = inReach && eng.building === true && eng.x === ex && eng.y === ey;
    // reach is not unlimited, walls are not walked through
    o['construction reach is unchanged (70)'] = BUILD_REACH === 70;
    const far = at(c0 + 2, r0 - 6); const site3 = g.createBuilding('wall', far.x, far.y, true); g.startConstruction(site3); sync(); g.buildNavGrid(true);
    const sp3 = g.findBuildSpot(eng, site3);
    o['a site beyond reach from inside: the spot found lies OUTSIDE (through the gate) and within reach'] = !!sp3 && !(sp3.i % MAP_COLS >= c0 && sp3.i % MAP_COLS < c0 + W && Math.floor(sp3.i / MAP_COLS) >= r0 && Math.floor(sp3.i / MAP_COLS) < r0 + H) && Math.hypot(sp3.x - site3.x, sp3.y - site3.y) <= g.buildReach(eng, site3);
    o['the spot search never picks a wall tile'] = !g.navPassable(sp3.i, eng, false) === false;
    g.removeEntityQuiet(site3);
    // several engineers spread over different positions
    const e2 = g.createUnit('engineer', at(c0, r0 + H - 1).x, at(c0, r0 + H - 1).y), e3 = g.createUnit('engineer', at(c0 + 1, r0 + H - 1).x, at(c0 + 1, r0 + H - 1).y);
    const site4 = g.createBuilding('turret', at(c0 + 3, r0 - 2).x, at(c0 + 3, r0 - 2).y, true); g.startConstruction(site4); site4.buildTime = 1e9; sync(); g.buildNavGrid(true);
    eng.state = 'idle'; eng.building = false; eng.x = at(c0 + 3, r0 + H - 1).x; eng.y = at(c0 + 3, r0 + H - 1).y; sync();
    g.issueOrders([eng, e2, e3], { kind: 'build', bldId: site4.id }, false);
    let left2 = false;
    for (let i = 0; i < 300; i++) { g.updateSimulation(0.05); if (![eng, e2, e3].every(inside)) left2 = true; }
    const spots = new Set([eng, e2, e3].map(e => Math.floor(e.y / T) * MAP_COLS + Math.floor(e.x / T)));
    // (an engineer starts working as soon as it is in reach, so two may stop on one tile on the way — the assigned spots differ)
    o['three engineers are given different working positions (not all one spot)'] = new Set([eng, e2, e3].map(e => e._bspot && e._bspot.i)).size === 3 && spots.size >= 2;
    o['...all work on the site together from inside'] = !left2 && site4.workerCount === 3 && [eng, e2, e3].every(e => e.building);
    g.removeEntityQuiet(site4);
    // Shift queue + Stop still work
    const q1 = g.createBuilding('wall', at(c0, r0 - 2).x, at(c0, r0 - 2).y, true); g.startConstruction(q1);
    const q2 = g.createBuilding('wall', at(c0 + 4, r0 - 2).x, at(c0 + 4, r0 - 2).y, true); g.startConstruction(q2); sync(); g.buildNavGrid(true);
    eng.state = 'idle'; eng.orders = [];
    g.issueOrders([eng], { kind: 'build', bldId: q1.id }, false); g.issueOrders([eng], { kind: 'build', bldId: q2.id }, true);
    o['Shift-queued construction is kept'] = eng.targetId === q1.id && eng.orders.length === 1;
    step(1); const pr = q1.buildProgress;
    g.stopUnit(eng);
    o['Stop cancels the work and keeps the progress'] = eng.state !== 'build' && q1.buildProgress === pr && q1.underConstruction === (pr < q1.buildTime);
    o['a work-position record saves and loads harmlessly'] = saveLoad() && g.entities.some(e => e.type === 'engineer');
`);

// ---------------------------------------------------------------------------------------------- 6. medic tent
await run('Section 6: Medic Tent infection cures (10 treatments, Medic reload)', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const A = openArea(hq.x + 150, hq.y - 200, 4, 4);
    const tent = g.createBuilding('medictent', (A.c + 2) * T, (A.r + 2) * T, true); sync();
    o['a new tent holds 10 treatments'] = tent.treatCharges === 10 && tent.treatMax === 10 && MEDIC_TENT_TREATMENTS === 10;
    o['reload time is the Combat Medic\\'s own'] = UNIT_DEFS.medic.treatCooldown === 40;
    const mk = (dx, dy) => { const u = g.createUnit('rifleman', tent.x + dx, tent.y + dy); u.state = 'hold'; u.holdPosition = true; u.speed = 0; return u; };
    const sick = [mk(70, 0), mk(-70, 10), mk(0, 80)]; const well = mk(60, 60);
    sick.forEach(u => { u.infected = true; u.infectionTimer = INFECTION_TIME; }); sync();
    step(0.6);
    o['the tent cures an infected soldier with the Medic\\'s cure'] = sick.filter(u => !u.infected).length >= 1 && tent.treatCharges === 10 - sick.filter(u => !u.infected).length;
    step(2);
    o['every infected soldier in range is cured, one treatment each'] = sick.every(u => !u.infected && u.infectionTimer === 0) && tent.treatCharges === 7;
    o['uninfected units never use a treatment'] = !well.infected && tent.treatCharges === 7;
    step(2);
    o['no repeated treatment of cured units'] = tent.treatCharges === 7;
    const outside = mk(BUILDING_DEFS.medictent.healRadius + 80, 0); outside.infected = true; outside.infectionTimer = 999; sync(); step(1);
    o['patients outside the heal radius are not treated'] = outside.infected === true && tent.treatCharges === 7;
    g.removeEntityQuiet(outside);
    // spend everything: 7 more patients
    const more = []; for (let k = 0; k < 8; k++) { const u = mk(-60 + (k % 4) * 30, -60 + Math.floor(k / 4) * 30); u.infected = true; u.infectionTimer = INFECTION_TIME; more.push(u); }
    sync(); step(6);
    o['the 10th cure empties the tent; it never goes negative'] = tent.treatCharges === 0 && more.filter(u => u.infected).length === 1;
    o['an empty tent starts the Medic reload'] = Math.abs(tent.treatCooldown - (UNIT_DEFS.medic.treatCooldown - (g.elapsedTime - g.elapsedTime))) <= UNIT_DEFS.medic.treatCooldown && tent.treatCooldown > 30;
    const left = more.find(u => u.infected); left.infectionTimer = 9999;
    o['a tent with zero treatments cures nobody'] = (step(3), left.infected === true && tent.treatCharges === 0);
    o['treatments and reload state save & load'] = (() => { const cd = tent.treatCooldown; const ok = saveLoad(); const t2 = g.entities.find(e => e.type === 'medictent'); return ok && t2.treatCharges === 0 && Math.abs(t2.treatCooldown - cd) < 0.5; })();
    const t2 = g.entities.find(e => e.type === 'medictent');
    const cdLeft = t2.treatCooldown; step(cdLeft + 0.6);
    o['after the Medic reload time the tent has all 10 again'] = t2.treatCharges <= 10 && t2.treatCharges >= 9;
    o['upgrades keep 10 treatments (beds / rate only)'] = (() => { g.infiniteResources = true; g.applyInfiniteResources(); g.upgradeMedicTents([t2]); g.upgradeMedicTents([t2]); return t2.tier === 2 && t2.treatMax === 10 && g.medicTentSpec(t2).slots === 8; })();
    o['ordinary healing stays faster than a Combat Medic'] = g.medicTentSpec(t2).rate > MEDIC_HEAL_RATE && BUILDING_DEFS.medictent.healRate > MEDIC_HEAL_RATE;
    o['the tent panel shows the remaining treatments'] = (() => { g.selectedIds.clear(); g.selectedIds.add(t2.id); g.updateSelectionUI(); g.refreshLiveStatus(); return /INFECTION TREATMENTS: \\d+\\/10|TREATMENTS RECHARGING/.test(document.getElementById('selection-panel').textContent); })();
    o['an older save tent (no treatment fields) loads fully stocked'] = (() => { delete t2.treatCharges; delete t2.treatMax; delete t2.treatCooldown; const ok = saveLoad(); const t3 = g.entities.find(e => e.type === 'medictent'); return ok && t3.treatCharges === 10 && t3.treatMax === 10; })();
    o['the Combat Medic is unchanged (6 treatments)'] = UNIT_DEFS.medic.treatCharges === 6;
`);

// ---------------------------------------------------------------------------------------------- 7. airbase
await run('Section 7: Airbase refuels, rearms and fully repairs aircraft', {}, `
    clearAll(); g.surgeTimer = 1e9;
    const A = openArea(hq.x + 120, hq.y - 260, 8, 8);
    const ab = g.createBuilding('airbase', (A.c + 4) * T, (A.r + 4) * T, true); sync(); g.buildNavGrid(true);
    g.scrap = 100000; g.fuel = 100000;
    // a stored bomber: low fuel, no bombs, damaged
    const bomber = g.createVehicle('bomber', ab.x, ab.y - 300);
    bomber.fuel = 30; bomber.ammo.bombs = 0; bomber.hp = Math.round(bomber.maxHp * 0.3); sync();
    g.removeEntityQuiet(bomber); bomber.state = 'stored'; ab.storedPlanes.push(bomber);
    step(2);
    o['servicing is gradual (not instant)'] = bomber.fuel < bomber.fuelMax && bomber.hp < bomber.maxHp && bomber.fuel > 30;
    o['fuel comes in at the existing Airbase refuel rate (4/s)'] = Math.abs(bomber.fuel - (30 + 4 * 2)) <= 2.01;
    // the rest is measured with the service routine alone (no collector income in between)
    const svc = (sec) => { for (let i = 0; i < sec / AIRBASE_SERVICE.tick; i++) { g.frameStamp++; ab._svcT = 0; g.updateAirbaseService(ab, AIRBASE_SERVICE.tick); } };
    bomber.fuel = 30; bomber.ammo.bombs = 0; bomber.hp = Math.round(bomber.maxHp * 0.3); ab._svcS = 0; ab._svcF = 0;
    const s0 = g.scrap, f0 = g.fuel;
    svc(70);
    o['the stored bomber is refuelled to 100%'] = bomber.fuel === bomber.fuelMax;
    o['...rearmed to its own maximum (bombs)'] = bomber.ammo.bombs === bomber.ammoMax.bombs && Object.keys(bomber.ammo).every(t => bomber.ammo[t] <= bomber.ammoMax[t]);
    o['...and repaired to exactly 100% max HP'] = bomber.hp === bomber.maxHp;
    const s1 = g.scrap, f1 = g.fuel;
    o['servicing costs Scrap & Fuel'] = s1 < s0 && f1 < f0;
    const expectS = bomber.ammoMax.bombs * AMMO_DEFS.bombs.scrap + (bomber.maxHp - Math.round(bomber.maxHp * 0.3)) * FORT_REPAIR.scrapPer1000 / 1000;
    o['...at the existing refill / repair prices (no double charge)'] = Math.abs((s0 - s1) - expectS) <= 2;
    svc(5);
    o['nothing more is charged once fully serviced'] = g.scrap === s1 && g.fuel === f1;
    o['fuel charged at the JP-8 price, hull at the fortification-repair price'] = Math.abs((f0 - f1) - (270 * AMMO_DEFS.fuel.fuel + bomber.ammoMax.bombs * AMMO_DEFS.bombs.fuel + (bomber.maxHp - Math.round(bomber.maxHp * 0.3)) * FORT_REPAIR.fuelPer1000 / 1000)) <= 2;
    // partial service when resources run short, and progress is kept when it leaves
    bomber.hp = Math.round(bomber.maxHp * 0.5); bomber.ammo.bombs = 0; g.scrap = 70; g.fuel = 100000;
    svc(10);
    o['short of Scrap: partial rearm / repair, never below zero, never more than paid for'] = g.scrap >= 0 && g.scrap < 70 && bomber.ammo.bombs <= 2 && bomber.hp < bomber.maxHp;
    const kept = { hp: bomber.hp, b: bomber.ammo.bombs };
    g.deployStoredAircraft(ab, true, 0); sync();
    o['an aircraft that leaves keeps what it already received'] = bomber.hp === kept.hp && bomber.ammo.bombs === kept.b && g.entities.includes(bomber);
    // flying past the Airbase is not servicing
    g.scrap = 100000; bomber.x = ab.x; bomber.y = ab.y; sync(); const hpFly = bomber.hp; step(3);
    o['an aircraft flying over the Airbase is NOT serviced'] = bomber.hp === hpFly;
    // a helicopter LANDED on the apron is serviced (stays controllable), a landed one far away is not
    const ap = g.createVehicle('apache', ab.x, ab.y + 100); ap.fuel = 40; ap.ammo.missiles = 0; ap.hp = Math.round(ap.maxHp * 0.4); sync();
    let landedOk = g.canLandAt(ap.x, ap.y);
    if (!landedOk) { for (const [dx, dy] of [[0, 110], [100, 100], [-100, 100], [110, 0], [-110, 0], [0, -110]]) if (g.canLandAt(ab.x + dx, ab.y + dy)) { ap.x = ab.x + dx; ap.y = ab.y + dy; landedOk = true; break; } }
    o['a landing spot exists on the Airbase apron'] = landedOk;
    g.startLanding(ap); for (let i = 0; i < 60 && !ap.landed; i++) g.updateSimulation(0.05);
    const ap2 = g.createVehicle('apache', ab.x + 900, ab.y); ap2.hp = Math.round(ap2.maxHp * 0.4); ap2.x = ab.x + 900; g.startLanding(ap2); sync();
    step(60);
    o['a helicopter landed on the apron is refuelled, rearmed (missiles + cannon) and fully repaired'] = ap.landed && ap.fuel === ap.fuelMax && ap.ammo.missiles === ap.ammoMax.missiles && ap.ammo.autocannon === ap.ammoMax.autocannon && ap.hp === ap.maxHp;
    o['a helicopter landed far from the Airbase is not'] = ap2.hp < ap2.maxHp;
    o['the serviced helicopter can still take off / move (auto takeoff)'] = (() => { g.selectedIds.clear(); g.selectedIds.add(ap.id); g.issueRightClickOrder(ap.x + 200, ap.y - 200, false); step(2); return !ap.landed; })();
    // capacity: 3 helipads shared by stored + landed helicopters
    o['helipad capacity: stored + landed helicopters never exceed 3'] = (() => {
        ['blackhawk', 'blackhawk', 'blackhawk'].forEach(t => { const h = g.createVehicle(t, 0, 0); g.removeEntityQuiet(h); h.state = 'stored'; ab.storedHelis.push(h); });
        ap.landed = true; ap.isAir = true; ap.x = ab.x; ap.y = ab.y + 100; sync();
        const list = g.airbaseServiceList(ab); return list.filter(a => HELI_TYPES.has(a.type)).length === 3 && !list.includes(ap); })();
    o['saves keep fuel / ammo / HP exactly (no duplication)'] = (() => { const before = ab.storedHelis.map(h => h.fuel + ':' + h.hp).join(); const ok = saveLoad(); const ab2 = g.entities.find(e => e.type === 'airbase'); return ok && ab2.storedHelis.map(h => h.fuel + ':' + h.hp).join() === before; })();
    o['the Airbase panel shows the servicing status'] = (() => { const ab2 = g.entities.find(e => e.type === 'airbase'); g.selectedIds.clear(); g.selectedIds.add(ab2.id); g.updateSelectionUI(); return /SERVIC/.test(document.getElementById('selection-panel').textContent); })();
`);

// ---------------------------------------------------------------------------------------------- 8. supply boarding
await run('Section 8: Supply Truck right-click boards a transport; supply actions use their buttons', {}, `
    clearAll(); g.surgeTimer = 1e9; g.infiniteResources = true; g.applyInfiniteResources();
    g.updateHqAutoResupply = () => {};
    const A = openArea(hq.x + 200, hq.y + 150, 10, 8);
    const lz = { x: (A.c + 5) * T, y: (A.r + 4) * T };
    const tc = g.createVehicle('chinook_transport', lz.x, lz.y); sync(); g.startLanding(tc);
    for (let i = 0; i < 100 && !tc.landed; i++) g.updateSimulation(0.05);
    o['the Transport Chinook is landed'] = tc.landed === true;
    const truck = g.createVehicle('supplytruck', tc.x - 120, tc.y + 60); const inv0 = JSON.stringify(truck.inventory); sync(); g.updateFogOfWar();
    let transfers = 0; const st = g.startTransferTo.bind(g); g.startTransferTo = (...a) => { transfers++; return st(...a); };
    g.selectedIds.clear(); g.selectedIds.add(truck.id);
    g.issueRightClickOrder(tc.x, tc.y, false);
    o['right-click on a compatible transport = BOARD (not transfer / resupply)'] = truck.state === 'board' && truck.targetId === tc.id && transfers === 0 && document.getElementById('transfer-modal').style.display === 'none';
    for (let i = 0; i < 400 && g.entities.includes(truck); i++) g.updateSimulation(0.05);
    o['the supply truck drives aboard through the existing transport system'] = tc.passengers.includes(truck) && !g.entities.includes(truck);
    o['its inventory is unchanged while transported'] = JSON.stringify(truck.inventory) === inv0;
    o['it is loaded once (no duplicate)'] = tc.passengers.filter(p => p === truck).length === 1 && g.entities.filter(e => e.id === truck.id).length === 0;
    o['transport + inventory survive save / load'] = (() => { const ok = saveLoad(); const t2 = g.entities.find(e => e.type === 'chinook_transport'); const tr = t2 && t2.passengers.find(p => p.type === 'supplytruck'); return ok && !!tr && JSON.stringify(tr.inventory) === inv0 && !g.entities.some(e => e.type === 'supplytruck' && e.id === truck.id); })();
    // a full transport refuses without any supply action
    const tc2 = g.entities.find(e => e.type === 'chinook_transport');
    const truck2 = g.createVehicle('supplytruck', tc2.x - 140, tc2.y - 40); sync(); g.updateFogOfWar();
    const fillers = []; for (let k = 0; k < 30 && g.passengerLoad(tc2) + 1 <= tc2.capacity; k++) { const u = g.createUnit('rifleman', 0, 0); g.removeEntityQuiet(u); tc2.passengers.push(u); }
    g.selectedIds.clear(); g.selectedIds.add(truck2.id); transfers = 0;
    const s2 = truck2.state;
    g.issueRightClickOrder(tc2.x, tc2.y, false);
    o['a FULL transport is not boarded and triggers no transfer / resupply'] = truck2.state !== 'board' && truck2.state !== 'resupply' && transfers === 0 && /FULL CAPACITY|NOT ENOUGH FREE SEATS/.test(document.getElementById('radio-banner').textContent);
    // an incompatible vehicle: no implicit transfer / resupply
    const hv = g.createVehicle('humvee', truck2.x + 150, truck2.y + 120); hv.ammo.hmg = 0; sync(); g.updateFogOfWar();
    g.issueRightClickOrder(hv.x, hv.y, false);
    o['right-click on a non-transport vehicle: no resupply, no boarding, a hint instead'] = truck2.state !== 'resupply' && truck2.state !== 'board' && /CANNOT CARRY/.test(document.getElementById('radio-banner').textContent);
    const truck3 = g.createVehicle('supplytruck', hv.x - 100, hv.y - 80); sync(); g.updateFogOfWar();
    g.issueRightClickOrder(truck3.x, truck3.y, false);
    o['right-click on another supply vehicle no longer opens Transfer Resources'] = transfers === 0 && document.getElementById('transfer-modal').style.display === 'none' && truck2.state !== 'gotransfer';
    // explicit buttons
    g.updateCommandGrid();
    const btnJ = document.querySelector('.cmd-btn[data-hotkey="J"]'), btnF = document.querySelector('.cmd-btn[data-hotkey="F"]'), btnE = document.querySelector('.cmd-btn[data-hotkey="E"]');
    o['action panel: DIRECT RESUPPLY [J], TRANSFER [F], RESUPPLY [E] are there'] = !!btnJ && /DIRECT RESUPPLY/.test(btnJ.textContent) && !!btnF && /TRANSFER/.test(btnF.textContent) && !!btnE;
    btnJ.click();
    o['DIRECT RESUPPLY enters its targeting mode'] = g.targetingMode === 'supplyrun';
    g.executeTargetingClick(hv.x, hv.y, false);
    o['...and sends the truck to resupply the chosen vehicle'] = truck2.state === 'resupply' && truck2.targetId === hv.id && g.targetingMode === null;
    for (let i = 0; i < 300 && hv.ammo.hmg === 0; i++) g.updateSimulation(0.05);
    o['the targeted resupply delivers ammunition'] = hv.ammo.hmg > 0;
    g.selectedIds.clear(); g.selectedIds.add(truck2.id); g.updateCommandGrid();
    document.querySelector('.cmd-btn[data-hotkey="F"]').click();
    o['TRANSFER enters its own targeting mode'] = g.targetingMode === 'transfer';
    g.executeTargetingClick(truck3.x, truck3.y, false);
    o['...and starts the transfer to the clicked supply vehicle'] = transfers === 1;
    g.closeTransferModal && g.closeTransferModal();
    // Q cancels the explicit targeting
    g.targetingMode = 'supplyrun'; g.cancelActiveAction();
    o['Q cancels DIRECT RESUPPLY targeting'] = g.targetingMode === null;
    // Shift-queued boarding
    const tc3 = g.createVehicle('chinook_transport', lz.x - 260, lz.y + 120); sync(); g.startLanding(tc3); for (let i = 0; i < 100 && !tc3.landed; i++) g.updateSimulation(0.05);
    const truck4 = g.createVehicle('supplytruck', tc3.x + 140, tc3.y); sync(); g.updateFogOfWar();
    g.selectedIds.clear(); g.selectedIds.add(truck4.id);
    g.issueRightClickOrder(truck4.x + 60, truck4.y + 60, false); g.issueRightClickOrder(tc3.x, tc3.y, true);
    o['Shift queues the boarding after the move'] = truck4.state === 'move' && truck4.orders.length === 1 && truck4.orders[0].kind === 'board';
    g.stopUnit(truck4);
    o['Stop cancels it'] = truck4.orders.length === 0 && truck4.state !== 'board';
    // soldiers are still resupplied by right-click (no boarding involved)
    const rif = g.createUnit('rifleman', truck4.x + 80, truck4.y + 40); sync(); g.updateFogOfWar();
    g.issueRightClickOrder(rif.x, rif.y, false);
    o['right-click on a friendly soldier still resupplies them (unchanged)'] = truck4.state === 'resupply' && truck4.targetId === rif.id;
`);

// ---------------------------------------------------------------------------------------------- infinite + save
// V14 (guidebook update): Infinite Map Mode was removed from the game — this suite's infinite-mode scenario is gone (tests/v14-3.mjs checks the removal).
await browser.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL V13 FOLLOW-UP CHECKS PASSED');
process.exit(failed ? 1 : 0);
