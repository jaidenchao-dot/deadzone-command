// Veterancy & morale (owner checklist "Veterancy and Stats System For Player Units" + "Enhancing the battle experience"):
//   1. per-soldier random reaction time & marksmanship (stable, own random stream)   2. reaction time on contact
//   3. marksmanship (hit rate, rank, distance)   4. seven ranks: HP / damage, badges, XP from kills
//   5. HAVOC suit keeps the rank   6. interface (card, group card, badge above a selected soldier)
//   7. morale factors & shocks   8. panic behaviours, orders kept, recovery   9. TROOP MORALE setting, saves, old saves
//   run:  node tests/veterancy-morale.mjs   (after npm run build; part of npm test)   VET_ONLY=2,8 runs some sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.VET_ONLY ? new Set(process.env.VET_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0, sec = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };

async function run(name, body) {
    sec++;
    if (ONLY && !ONLY.has(sec)) return;
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    console.log(`\n${sec}. ${name}`);
    const r = await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
        g.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
        g.clearWorldUpdate();
        const T = TILE_SIZE;
        const step = (s) => { for (let i = 0; i < Math.round(s * 20); i++) g.updateSimulation(0.05); };
        const sync = () => { g.buildSpatialGrid(); };
        const explore = () => { for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) row[c] = 2; } };
        const clearAll = () => g.entities.filter(e => e.faction === 'zombie' || e.faction === 'merc' || e.category === 'hive').forEach(z => g.removeEntityQuiet(z));
        const saveLoad = () => { g.openHome('saves'); const a = g.saveToSlot('slot2', false); const b = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true; sync(); return a && b; };
        const hq = g.getHqEntity();
        const select = (ents) => { g.selectedIds = new Set([].concat(ents).map(e => e.id)); g.updateSelectionUI(); g.updateCommandGrid(); };
        g.showEndModal = () => {};
        g.surgeTimer = 1e9;
        g.updateHqAutoResupply = () => {};
        explore();
        clearAll();
        // the starting troops stay out of the way (they would count as comrades / fortify the test soldiers)
        g.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle')).forEach(e => g.removeEntityQuiet(e));
        const openSpot = (dx, dy, clear = 60) => { for (let k = 0; k < 120; k++) { const x = hq.x + dx + (k % 10) * 40, y = hq.y + dy + Math.floor(k / 10) * 40;
            if (g.isTileOpen(Math.floor(x / T), Math.floor(y / T)) && g.isSpotClearOfEntities(x, y, clear)) return { x, y }; } return { x: hq.x + dx, y: hq.y + dy }; };
        const zombieAt = (x, y, hp = 1e6) => { const z = g.createZombie('walker', x, y, false); z.speed = 0; z.hp = z.maxHp = hp; z.damage = 0; return z; };
        const soldier = (x, y, type = 'rifleman') => { const u = g.createUnit(type, x, y); u.holdPosition = true; return u; };
        // shots fired by one shooter (fireProjectile spy)
        const shots = [];
        const fp = g.fireProjectile;
        g.fireProjectile = function (s, tx, ty, w, op) { shots.push({ id: s.id, t: this.elapsedTime, w }); return fp.call(this, s, tx, ty, w, op); };
        const near = (a, b, tol) => Math.abs(a - b) <= tol;
        const o = {};
        try { ${body} } catch (e) { o['script error: ' + e.message + ' @ ' + String(e.stack).split('\\n')[1]] = false; }
        return o; })()`);
    for (const [k, v] of Object.entries(r)) check(v === true, k + (v === true ? '' : ` (got ${JSON.stringify(v)})`));
    check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await page.close();
}

// ---------------------------------------------------------------------------------------------------------------
await run('every soldier has his own random reaction time and marksmanship', `
    const p = openSpot(-200, -200);
    const mr = Math.random; let calls = 0;
    Math.random = function () { calls++; return mr(); };
    const us = []; for (let i = 0; i < 12; i++) us.push(soldier(p.x + (i % 4) * 20, p.y + Math.floor(i / 4) * 20));
    calls = 0;
    us.forEach(u => g.vetOf(u));
    Math.random = mr;
    o['rolling the profile never touches the game random stream'] = calls === 0;
    o['every soldier starts as a Recruit with 0 XP'] = us.every(u => u.vet.lv === 1 && u.vet.xp === 0 && u.vet.hm === 1);
    o['reaction times lie in the 0.28–0.80 s band'] = us.every(u => u.vet.react >= 0.28 && u.vet.react <= 0.80);
    o['marksmanship lies in the 72–93% band'] = us.every(u => u.vet.acc >= 0.72 && u.vet.acc <= 0.93);
    o['soldiers differ (randomized)'] = new Set(us.map(u => u.vet.acc + '/' + u.vet.react)).size >= 11 && new Set(us.map(u => u.vet.react)).size >= 7;
    const u0 = us[0], k = { acc: u0.vet.acc, react: u0.vet.react }; delete u0.vet;
    o['the roll is stable for a soldier (same id = same profile)'] = g.vetOf(u0).acc === k.acc && g.vetOf(u0).react === k.react;
    o['seven ranks exist'] = VET_LEVELS.length === 7 && VET_LEVELS.every((L, i) => L.lv === i + 1);
    o['higher ranks react faster'] = (() => { const u = us[1]; const t1 = g.vetReactionTime(u); g.vetAddXp(u, 1300); return g.vetReactionTime(u) < t1 * 0.62; })();
    // V15 additions: armed armour / aircraft rank too (HP & damage only — no morale, aim roll or reaction); unarmed vehicles never
    o['vehicles have no morale profile; only ARMED armour ranks (no aim roll)'] = !g.vetEligible(g.createVehicle('humvee', p.x + 200, p.y)) && !g.vetRanked(g.createVehicle('supplytruck', p.x + 320, p.y)) &&
        (() => { const s = g.vetShot(g.createVehicle('abrams', p.x + 260, p.y), 'cannon', null, p, 0, 0); return !!s && !s.missed && s.tx === 0 && s.ty === 0; })();
`);

await run('reaction time when an enemy enters range', `
    const p = openSpot(-260, -160);
    const u = soldier(p.x, p.y);
    const react = g.vetReactionTime(u);
    sync();
    step(0.5);
    const z = zombieAt(p.x + 120, p.y); sync(); g.updateFogOfWar();
    const t0 = g.elapsedTime;
    let first = null;
    for (let i = 0; i < 40 && first === null; i++) { step(0.05); const s = shots.find(s => s.id === u.id); if (s) first = s.t; }
    o['the first shot comes after the soldier\\'s reaction time (' + react.toFixed(2) + ' s), not at once'] = first !== null && first - t0 >= react - 0.051 && first - t0 <= react + 0.45;
    // keeps firing at its cadence once engaged
    shots.length = 0; step(2);
    o['…then fires at the normal cadence'] = shots.filter(s => s.id === u.id).length >= Math.floor(2 / u.fireRate) - 2;
    // a new contact after a quiet spell costs the full reaction time again
    g.removeEntityQuiet(z); sync(); step(2);
    const z2 = zombieAt(p.x - 100, p.y + 40); sync(); g.updateFogOfWar();
    const t1 = g.elapsedTime; first = null; shots.length = 0;
    for (let i = 0; i < 40 && first === null; i++) { step(0.05); const s = shots.find(s => s.id === u.id); if (s) first = s.t; }
    o['a fresh contact after a lull waits for the reaction time again'] = first !== null && first - t1 >= react - 0.051;
    // a Hero reacts much faster
    const h = soldier(p.x, p.y + 80); g.vetAddXp(h, 1300); sync(); step(1.5);
    const z3 = zombieAt(h.x + 110, h.y); sync(); g.updateFogOfWar();
    const t2 = g.elapsedTime; first = null; shots.length = 0;
    g.removeEntityQuiet(u); g.removeEntityQuiet(z2); sync();
    for (let i = 0; i < 40 && first === null; i++) { step(0.05); const s = shots.find(s => s.id === h.id); if (s) first = s.t; }
    o['a Hero opens fire after his (shorter) reaction time'] = first !== null && first - t2 <= g.vetReactionTime(h) + 0.45 && g.vetReactionTime(h) < h.vet.react * 0.62;
`);

await run('marksmanship: hit rate, rank and distance', `
    const p = openSpot(-260, -260);
    const u = soldier(p.x, p.y);
    const z = zombieAt(p.x + 92, p.y); sync();
    g.vetOf(u).acc = 0.75;
    const R = g.effectiveRange(u);
    const rate = (n) => { let hit = 0; g.projectiles.length = 0;
        for (let i = 0; i < n; i++) { g.fireProjectile(u, z.x, z.y, u.weapon, { targetId: z.id }); const pr = g.projectiles.pop();
            const sp = Math.hypot(pr.vx, pr.vy), ex = pr.x + pr.vx / sp * pr.maxDist, ey = pr.y + pr.vy / sp * pr.maxDist;
            if (Math.hypot(ex - z.x, ey - z.y) <= z.radius) hit++; }
        return hit / n; };
    const exp1 = g.vetAccuracy(u, 92, R);
    const r1 = rate(500);
    o['a Recruit with 75% skill hits about ' + Math.round(exp1 * 100) + '% at mid range (got ' + Math.round(r1 * 100) + '%)'] = near(r1, exp1, 0.06) && r1 < 0.97;
    z.x = p.x + R * 0.95; sync();
    const far = rate(400);
    o['…fewer at the edge of his range (' + Math.round(far * 100) + '%)'] = far < r1 && near(far, g.vetAccuracy(u, R * 0.95, R), 0.07);
    z.x = p.x + 92; sync();
    // V15 balance: a Hero's aim (+5% per rank) reaches the cap, so the shaken penalty is measured on the Recruit
    u.mor = 30;
    const rs = rate(400);
    o['a shaken soldier aims worse (' + Math.round(rs * 100) + '%)'] = rs < r1 - 0.03;
    u.mor = 100;
    g.vetAddXp(u, 1300);
    const r7 = rate(500);
    o['a Hero hits more often (' + Math.round(r7 * 100) + '%)'] = r7 > r1 + 0.03;
    // a miss lands beside the target (it does not vanish)
    const z2 = zombieAt(p.x - 92, p.y); sync(); g.vetOf(u).acc = 0.2; u.vet.lv = 1; g.projectiles.length = 0;
    let missPos = null;
    for (let i = 0; i < 30 && !missPos; i++) { g.fireProjectile(u, z2.x, z2.y, u.weapon, { targetId: z2.id }); const pr = g.projectiles.pop(); const sp = Math.hypot(pr.vx, pr.vy);
        const ex = pr.x + pr.vx / sp * pr.maxDist, ey = pr.y + pr.vy / sp * pr.maxDist; const d = Math.hypot(ex - z2.x, ey - z2.y); if (d > z2.radius) missPos = d; }
    o['a missed round passes close beside the target'] = missPos !== null && missPos > z2.radius + 10 && missPos < 90;
    o['flamethrowers / artillery are not rolled (stream and lobbed weapons)'] = VET.noRoll.has('flame') && VET.noRoll.has('artillery');
`);

await run('seven ranks: health, damage, experience and badges', `
    const p = openSpot(-200, 200);
    const u = soldier(p.x, p.y);
    const hp0 = u.maxHp, d0 = u.damage; g.vetOf(u);
    const z = zombieAt(p.x + 80, p.y); sync();
    const lv = [];
    for (let i = 1; i < 7; i++) { g.vetAddXp(u, VET_LEVELS[i].xp - u.vet.xp); lv.push([u.vet.lv, u.maxHp]); }
    o['XP thresholds promote through ranks 2..7'] = lv.map(x => x[0]).join(',') === '2,3,4,5,6,7';
    o['max HP grows with every rank (Hero ×2.16 since the V15 balance pass)'] = lv.every((x, i) => i === 0 || x[1] > lv[i - 1][1]) && Math.abs(u.maxHp - hp0 * 2.16) <= hp0 * 2.16 * 0.01;   // max HP is rounded at every promotion (within 1%)
    o['a promotion adds the extra HP as health'] = u.hp === u.maxHp;
    g.fireProjectile(u, z.x, z.y, u.weapon, { targetId: z.id });
    const pr = g.projectiles[g.projectiles.length - 1];
    o['a Hero\\'s rounds deal ×2.24 damage (V15 balance)'] = pr.damage === Math.round(d0 * 2.24) && pr._vu === u;
    o['the soldier\\'s own damage stat is untouched (no compounding)'] = u.damage === d0;
    o['XP stops at rank 7'] = (() => { g.vetAddXp(u, 5000); return u.vet.lv === 7; })();
    o['seven distinct badge sprites (21 x 19)'] = (() => { const s = new Set(); for (let i = 1; i <= 7; i++) { const c = vetBadgeSprite(i); if (c.width !== 21 || c.height !== 19) return false; s.add(c.toDataURL()); } return s.size === 7; })();
    // XP from a real kill
    g.projectiles.length = 0;
    const r = soldier(p.x, p.y + 60); const w = g.createZombie('walker', p.x + 100, p.y + 60, false); w.speed = 0; w.damage = 0; sync(); g.updateFogOfWar();
    g.removeEntityQuiet(z); g.removeEntityQuiet(u); sync();   // only the new soldier can take the kill
    for (let i = 0; i < 200 && !w._removed; i++) step(0.05);
    o['a walker killed by a soldier gives about 70/20 + 5 XP (got ' + r.vet.xp + ')'] = w._removed && r.vet.xp >= 8.4 && r.vet.xp <= 12;
    o['tougher kills are worth more (Juggernaut > walker)'] = (() => { const a = soldier(p.x, p.y - 60), b = soldier(p.x + 30, p.y - 60);
        const zw = zombieAt(p.x + 400, p.y, 1), zb = g.createZombie('brute', p.x + 440, p.y, false); zb.hp = 1;
        g._dmgBy = a; g.damageEntity(zw, 5, 'player'); g._dmgBy = b; g.damageEntity(zb, 5, 'player'); g._dmgBy = null;
        return b.vet.xp > a.vet.xp + 5; })();
    o['support work earns experience (a medic healing)'] = (() => { const m = soldier(p.x + 60, p.y + 120, 'medic'); const pt = soldier(p.x + 80, p.y + 120); pt.hp = pt.maxHp * 0.3; sync(); step(4); return m.vet.xp > 0.2; })();
    o['promotions are counted in the statistics'] = g.stats.promotions >= 6;   // ranks 2..7
`);

await run('the HAVOC suit keeps the rank', `
    g.setCheat('infinitePop', true);
    g.spawnHavocBattalion(hq, { unitType: 'havoc_battalion' });
    const m = g.havocMarines().find(e => e.havoc === 'assault');
    o['a fresh Marine still has exactly 500 HP (Recruit)'] = m && m.maxHp === 500;
    g.vetAddXp(m, 260);
    o['a Sergeant Marine has 500 × 1.50 HP (V15 balance)'] = m.vet.lv === 4 && m.maxHp === 750;
    o['REMOVE HAVOC: the rifleman kit gets the rank too (145 × 1.50)'] = g.havocRemove(m, true) === true && m.type === 'rifleman' && m.maxHp === Math.round(145 * 1.5);
    const rec = g.specialItems.find(r => r.type === 'havoc_box' && r.state === 'ground');
    sync(); g.updateFogOfWar();
    const boxEnt = g.entities.find(e => e.category === 'item' && e.recId === rec.id) || g.entities.find(e => e.category === 'item' && e.itemId === rec.id) || g.entities.find(e => e.category === 'item' && Math.hypot(e.x - rec.x, e.y - rec.y) < 2);
    g.orderPickup([m], boxEnt); step(5);
    m.hp = m.maxHp;
    o['…and equipping the box again gives 750 HP back (proportional)'] = g.equipItem(m, rec.id) === true && m.havoc === 'assault' && m.maxHp === 750 && m.hp === 750;
`);

await run('interface: card, group card and badge above a selected soldier', `
    const p = openSpot(-260, 120);
    const u = soldier(p.x, p.y); g.vetAddXp(u, 480);
    const v = soldier(p.x + 30, p.y);
    sync();
    select(u); g.refreshLiveStatus();
    const live = document.getElementById('sel-live');
    o['the compact card shows the rank, XP and its badge'] = /VETERAN · 480\\/800 XP/.test(live.textContent) && !!live.querySelector('img.vet-badge');
    o['the compact card shows morale'] = /MORALE \\d+ · STEADY/.test(live.textContent);
    o['DETAILS lists HP / DMG multipliers, marksmanship and reaction time'] = /RANK 5\\/7 VETERAN/.test(live.textContent) && /HP ×1\\.70/.test(live.textContent) && /MARKSMANSHIP \\d+%/.test(live.textContent) && /REACTION 0\\.\\d\\ds/.test(live.textContent);
    select([u, v]);
    o['each group card carries the soldier\\'s rank badge'] = document.querySelectorAll('#multi-grid .multi-unit-card img.vet-mini').length === 2;
    // the badge is drawn above the soldier only while selected
    const drawn = [];
    const di = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (img, ...a) { if (img && img.width === 21 && img.height === 19) drawn.push(img); return di.call(this, img, ...a); };
    g.panCameraToWorld(u.x, u.y);
    select(u); g.render(); const sel = drawn.filter(c => c === vetBadgeSprite(5)).length;
    drawn.length = 0; select([]); g.render(); const unsel = drawn.length;
    CanvasRenderingContext2D.prototype.drawImage = di;
    o['the rank badge is drawn above the selected soldier'] = sel >= 1;
    o['…and not when nobody is selected'] = unsel === 0;
    o['the Guidebook has a Veterancy & Morale article'] = GUIDE_ARTICLES.some(a => a.id === 'mil_veterancy' && a.cat === 'mil');
    o['Settings has a TROOP MORALE switch (ON by default)'] = !!document.getElementById('set-morale') && DEFAULT_SETTINGS.morale === true;
`);

await run('morale: factors and shocks', `
    const p = openSpot(-420, -60, 90);
    const u = soldier(p.x, p.y); sync(); step(1);
    o['a soldier on his own with nothing around is steady'] = g.moraleState(u) === 'steady' && u.mor >= 60;
    const zs = []; for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; zs.push(zombieAt(p.x + Math.cos(a) * 110, p.y + Math.sin(a) * 110)); }
    sync(); step(1.2);
    o['enemies close push morale down (reason listed)'] = u._morEq < 40 && /ENEMIES CLOSE/.test(u._morWhy);
    const eqAlone = u._morEq;
    // the same threat with comrades
    const g8 = []; for (let i = 0; i < 6; i++) g8.push(soldier(p.x + 18 * (i - 3), p.y + 22));
    sync(); step(1.2);
    o['comrades nearby raise the level morale drifts toward (' + eqAlone + ' → ' + u._morEq + ')'] = u._morEq >= eqAlone + 15 && /COMRADES/.test(u._morWhy);
    zs.forEach(z => g.removeEntityQuiet(z)); g8.forEach(e => g.removeEntityQuiet(e)); sync();
    // a hit shakes the soldier at once
    u.mor = 80; g.damageEntity(u, u.maxHp * 0.2, 'zombie');
    o['a hit costs morale at once (20% of max HP → −4.4 since the V15 balance pass)'] = near(u.mor, 80 - 0.2 * MOR.hitShock, 0.6);
    u.hp = u.maxHp;
    // a comrade dying next to him
    const c1 = soldier(p.x + 20, p.y); sync(); u.mor = 80; g.killEntity(c1, 'merc');
    const lostDrop = 80 - u.mor;
    o['a comrade killed next to him costs about 6 morale (V15 balance; got ' + lostDrop.toFixed(1) + ')'] = lostDrop > 4.5 && lostDrop <= MOR.allyLost;
    const c2 = soldier(p.x + 20, p.y); sync(); u.mor = 80; g.killEntity(c2, 'zombie');
    const riseDrop = 80 - u.mor;
    o['…more when the comrade rises as one of the infected (got ' + riseDrop.toFixed(1) + ')'] = riseDrop > lostDrop + 2.5;
    clearAll(); sync();
    // wounds, hunger, rank
    u.mor = 100; u.hp = u.maxHp * 0.25; u.food = 0; step(1.1);
    // owner request (V15 fixes): the situation factors
    {
        const q = openSpot(-420, -300, 90); const s = soldier(q.x, q.y); sync(); step(1);
        const front = []; for (let i = 0; i < 30; i++) { const a = -0.9 + i / 30 * 1.8; front.push(zombieAt(q.x + Math.cos(a) * 100, q.y + Math.sin(a) * 100)); }
        sync(); step(1.2);
        const eqFront = s._morEq;
        o['a crowd of 30 on one side: ENEMIES CLOSE no longer drastic (level ' + eqFront + ', was about 11; ' + s._morWhy + ')'] = eqFront >= 25 && !/SURROUNDED/.test(s._morWhy) && /OUTNUMBERED/.test(s._morWhy);
        const ring = []; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; ring.push(zombieAt(q.x + Math.cos(a) * 120, q.y + Math.sin(a) * 120)); }
        sync(); step(1.2);
        o['enemies all around: SURROUNDED lowers the level further (' + eqFront + ' → ' + s._morEq + ')'] = /SURROUNDED/.test(s._morWhy) && s._morEq <= eqFront - 10;
        const pals = []; for (let i = 0; i < 6; i++) pals.push(soldier(q.x + 18 * (i - 3), q.y - 22));
        sync(); step(1.2);
        o['comrades share the pressure (OUTNUMBERED smaller or gone)'] = !/OUTNUMBERED −1[0-2]/.test(s._morWhy) && s._morEq > eqFront;
        [...front, ...ring, ...pals].forEach(e => g.removeEntityQuiet(e)); sync(); step(1.2);
        const eqCalm = s._morEq;
        const c3 = soldier(q.x + 20, q.y); sync(); g.killEntity(c3, 'merc'); step(1.2);
        o['a comrade\\'s death lingers: COMRADES LOST (' + eqCalm + ' → ' + s._morEq + ')'] = /COMRADES LOST/.test(s._morWhy) && s._morEq < eqCalm && s.morLoss > 0;
        step(40);
        o['…and fades after about half a minute'] = !(s.morLoss > 0) && !/COMRADES LOST/.test(s._morWhy);
        const z1 = zombieAt(q.x + 60, q.y); sync(); g.vetCredit(s, z1, 50, true); step(0.6);
        o['kills lift him: ON A ROLL'] = s.morWin > 0 && /ON A ROLL/.test(s._morWhy);
        g.removeEntityQuiet(z1); g.removeEntityQuiet(s); sync();
    }
    o['wounds and starvation lower the level'] = /WOUNDED/.test(u._morWhy) && /STARVING/.test(u._morWhy) && u._morEq < 70;
    u.hp = u.maxHp; u.food = 100; step(1.1);
    const e1 = u._morEq; g.vetAddXp(u, 1300); step(1.1);
    o['rank steadies the soldier (+3 per rank)'] = u._morEq >= Math.min(100, e1 + 15);
    o['HAVOC Marines are much harder to break'] = (() => { g.setCheat('infinitePop', true); g.spawnHavocBattalion(hq, { unitType: 'havoc_battalion' }); const m = g.havocMarines()[0]; m.mor = 80; g.damageEntity(m, 1, 'zombie'); step(1.1); return /HAVOC SUIT/.test(m._morWhy); })();
`);

await run('panic: behaviours, orders kept, recovery', `
    const p = openSpot(-420, 100, 90);
    const u = soldier(p.x, p.y); u.holdPosition = false; sync(); step(0.6);
    // owner request (V15 fixes): a crowd on ONE side no longer breaks him by itself — SURROUNDED alone by 30 does
    const zs = []; for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2; zs.push(zombieAt(p.x + Math.cos(a) * 100, p.y + Math.sin(a) * 100)); }
    sync(); g.updateFogOfWar();
    let panicked = false; for (let i = 0; i < 900 && !panicked; i++) { step(0.05); if (u.panic) panicked = true; }   // V15 balance: morale falls about half as fast (was 300 steps)
    o['surrounded, outnumbered and alone, the soldier panics (morale < 15)'] = panicked && u.mor < MOR.panicAt;
    o['panic episodes are counted'] = g.stats.panics >= 1;
    // FLEE: away from the threat, no shots
    u.panic.k = 'flee'; u.panic.x = null;
    const cx = zs.reduce((s, z) => s + z.x, 0) / zs.length, cy = zs.reduce((s, z) => s + z.y, 0) / zs.length;
    const d0 = Math.hypot(u.x - cx, u.y - cy); shots.length = 0;
    u.mor = 5; step(2.5); u.mor = 5;
    o['FLEE: he runs away from the enemy'] = Math.hypot(u.x - cx, u.y - cy) > d0 + 60;
    o['FLEE: he does not shoot'] = shots.filter(s => s.id === u.id).length === 0;
    // COWER: frozen, no shots
    u.panic.k = 'cower'; const x0 = u.x, y0 = u.y; step(0.6); const x1 = u.x, y1 = u.y; shots.length = 0; u.mor = 5; step(2); u.mor = 5;
    o['COWER: he freezes on the spot and does not shoot'] = Math.hypot(u.x - x1, u.y - y1) < 3 && shots.filter(s => s.id === u.id).length === 0;
    // WILD: fires at the nearest enemy even on HOLD with no orders
    const w = soldier(p.x + 30, p.y + 40); sync(); g.updateFogOfWar(); w.holdPosition = true;
    g.startPanic(w, false); w.panic.k = 'wild'; w.mor = 5; shots.length = 0; step(2); w.mor = 5;
    o['WILD FIRE: he keeps shooting at whatever is nearest'] = shots.filter(s => s.id === w.id).length >= 3;
    // BERSERK: charges
    const b = soldier(p.x - 260, p.y); sync(); g.updateFogOfWar(); g.vetAddXp(b, 480);   // V15 fixes: outside the (now full) ring
    g.startPanic(b, false); b.panic.k = 'berserk'; b.mor = 5;
    const zb = zs.reduce((best, z) => Math.hypot(z.x - b.x, z.y - b.y) < Math.hypot(best.x - b.x, best.y - b.y) ? z : best, zs[0]);
    const db = Math.hypot(zb.x - b.x, zb.y - b.y); step(1.5); b.mor = 5;
    o['BERSERK (veterans): he charges the enemy'] = Math.hypot(zb.x - b.x, zb.y - b.y) < db - 20;
    // orders are kept while panicking, carried out after recovery
    select(u);
    const dest = openSpot(-300, 260, 30);
    const radio0 = g.radioLog ? g.radioLog.length : 0;
    g.issueOrders([u], { kind: 'move', x: dest.x, y: dest.y }, false);
    o['an order reaches the panicking soldier and waits (state kept)'] = u.state === 'move' && !!u.panic;
    const before = Math.hypot(u.x - dest.x, u.y - dest.y);
    u.mor = 5; step(1); u.mor = 5;
    o['…he does not carry it out while panicking'] = Math.hypot(u.x - dest.x, u.y - dest.y) > before - 30;
    zs.forEach(z => g.removeEntityQuiet(z)); sync();
    let recovered = false; for (let i = 0; i < 400 && !recovered; i++) { step(0.05); if (!u.panic) recovered = true; }
    o['with the threat gone he recovers (morale ≥ 40 after ≥ 4 s since the V15 balance pass)'] = recovered && u.mor >= MOR.recover;
    step(8);
    o['…and then carries out the stored order'] = Math.hypot(u.x - dest.x, u.y - dest.y) < 60 || u.state === 'idle' && Math.hypot(u.x - dest.x, u.y - dest.y) < before - 100;
    // a panic never lasts longer than MOR.maxPanic (V15 balance: 20 s, was 30)
    const s2 = soldier(p.x, p.y + 200); sync(); g.startPanic(s2, false); s2.panic.k = 'cower';
    const ps = g.elapsedTime; let pe = null;
    for (let i = 0; i < (MOR.maxPanic + 2) * 20 && pe === null; i++) { s2.mor = 5; g.updateSimulation(0.05); if (!s2.panic) pe = g.elapsedTime; }
    o['a panic ends after ' + MOR.maxPanic + ' s at most, even with morale still at rock bottom'] = MOR.maxPanic === 20 && pe !== null && pe - ps >= MOR.maxPanic - 0.1 && pe - ps <= MOR.maxPanic + 0.6;
    o['on a wall a panicking soldier never runs (cower / wild only)'] = (() => { const t = soldier(p.x, p.y + 260); t.onWall = 999999; let ok = true; for (let i = 0; i < 20; i++) { delete t.panic; g.startPanic(t, false); if (t.panic.k !== 'cower' && t.panic.k !== 'wild') ok = false; } delete t.onWall; delete t.panic; return ok; })();
`);

await run('TROOP MORALE setting, saves and older saves', `
    const p = openSpot(-420, -200, 90);
    const u = soldier(p.x, p.y); sync();
    g.vetAddXp(u, 300);
    const zs = []; for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2; zs.push(zombieAt(p.x + Math.cos(a) * 100, p.y + Math.sin(a) * 100)); }
    sync(); g.updateFogOfWar();
    g.settings.morale = false;
    step(8);
    o['TROOP MORALE OFF: nobody panics, morale stays full'] = !u.panic && u.mor === 100;
    o['…the card shows no morale line'] = (() => { select(u); g.refreshLiveStatus(); return !/MORALE/.test(document.getElementById('sel-live').textContent); })();
    o['…veterancy still works'] = u.vet.lv === 4;
    g.settings.morale = true;
    u.mor = 33; g.startPanic(u, false); u.panic.k = 'cower';
    const id = u.id, xp = u.vet.xp, acc = u.vet.acc, mh = u.maxHp;
    o['save / load round trip'] = saveLoad();
    const v = g.getEntityById(id);
    o['rank, XP, skill, max HP, morale and the panic episode are saved'] = v && v.vet.lv === 4 && near(v.vet.xp, xp, 0.01) && v.vet.acc === acc && v.maxHp === mh && near(v.mor, 33, 1) && v.panic && v.panic.k === 'cower';
    // an older save: no veterancy fields at all
    delete v.vet; delete v.mor; delete v.panic;
    o['a soldier from an older save becomes a Recruit with his own profile'] = g.vetOf(v).lv === 1 && v.vet.xp === 0 && v.vet.acc >= 0.72;
    o['…no HP change from that'] = v.maxHp === mh;
`);

console.log(`\n${failed ? `${failed} CHECK(S) FAILED` : 'ALL VETERANCY & MORALE CHECKS PASSED'}`);
await browser.close();
process.exit(failed ? 1 : 0);
