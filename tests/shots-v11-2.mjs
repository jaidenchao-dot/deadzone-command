// V11.2 screenshots: the armoured (tier-3) wall next to a plain run with soldiers on top, the flare beside a radio,
// a wall drag crossing a bridge midpoint (boundary feedback), the rotated A-10 strip and a rotated formation preview,
// plus the Tactical Map framed on the discovered area with a rotated LINE sheaf.
//   run:  node tests/shots-v11-2.mjs     (after npm run build; part of npm run test:shots)
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
page.on('pageerror', e => console.log('PAGE ERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(() => {
    localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS);
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true;
    for (const row of g.fog) { if (!row) continue; for (let c = 0; c < row.length; c++) if (row[c] === 0) row[c] = 2; }
    const hq = g.getHqEntity(), T = TILE_SIZE;
    g.entities.filter(e => (e.faction === 'zombie' || e.faction === 'merc') && Math.hypot(e.x - hq.x, e.y - hq.y) < 1200).forEach(z => g.removeEntityQuiet(z));
    g.scrap = 99999; g.fuel = 99999;
    // walls: a plain run bending into an L, a tier-3 armoured run with a corner and an end, soldiers on both
    const y = Math.floor((hq.y - 230) / T) * T + 16, x0 = Math.floor((hq.x - 180) / T) * T + 16;
    const plain = [0, 1, 2, 3].map(k => g.createBuilding('wall', x0 + k * T, y, true));
    plain.push(g.createBuilding('wall', x0 + 3 * T, y - T, true), g.createBuilding('wall', x0 + 3 * T, y - 2 * T, true));
    const arm = [5, 6, 7, 8, 9].map(k => g.createBuilding('wall', x0 + k * T, y, true));
    arm.push(g.createBuilding('wall', x0 + 9 * T, y + T, true), g.createBuilding('wall', x0 + 9 * T, y + 2 * T, true), g.createBuilding('wall', x0 + 7 * T, y - T, true));
    arm.forEach(w => g.setWallTier(w, 3));
    g.setWallTier(plain[1], 1);
    const gate = g.createBuilding('gate', x0 + 4 * T, y, true);
    g.buildSpatialGrid(); g._navCheckT = 0; g.buildNavGrid(true);
    const s1 = g.createUnit('rifleman', x0 + T, y), s2 = g.createUnit('rifleman', x0 + 6 * T, y);
    [[s1, plain[1]], [s2, arm[1]]].forEach(([s, w]) => { g.startClimb(s, w); s.climbT = 0; s.x = s.climbTo.x; s.y = s.climbTo.y; s.climbTo = null; });
    const tur = g.createBuilding('turret', arm[3].x, arm[3].y, true); tur.mountedOn = arm[3].id; tur.elevated = true; arm[3].mountedTurret = tur.id;
    // items on the ground: a radio and a flare side by side
    g.deployItemFromHq(g.hqItems[0], hq.x - 120, hq.y - 60);
    const fl = g.createSpecialItem('airstrike'); g.spawnItemOnGround(fl, hq.x - 80, hq.y - 60, true);
    g.buildSpatialGrid(); g.updateFogOfWar();
    g.selectedIds.clear(); g.selectedIds.add(arm[1].id); g.updateSelectionUI();
    g.panCameraToWorld(hq.x - 20, hq.y - 160); g.setZoom(1.6);
    window.__x0 = x0; window.__y = y;
});
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(root, 'dist', 'shot_walls_t3.png') });
// bridge boundary feedback: a wall drag across the Queensboro midpoint
await page.evaluate(() => {
    const g = window.game, T = TILE_SIZE, qb = g.layout.bridges.find(b => b.id === 'queensboro'), maxK = Math.floor((qb.length - 1) / 2);
    g.selectedIds.clear(); g.updateSelectionUI();
    g.buildPlacementType = 'wall'; g.isDragBuilding = true;
    g.dragBuildStart = { x: (qb.deck.c0 + maxK - 4) * T + 16, y: (qb.deck.r0 + 1) * T + 16 };
    g.mouseWorld.x = (qb.deck.c0 + maxK + 5) * T + 16; g.mouseWorld.y = (qb.deck.r0 + 1) * T + 16;
    g.updateDragBuildLine(g.mouseWorld.x, g.mouseWorld.y);
    g.panCameraToWorld((qb.deck.c0 + maxK) * T, (qb.deck.r0 + 2) * T); g.setZoom(1.3);
});
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(root, 'dist', 'shot_bridge_limit.png') });
// rotated A-10 strip + rotated formation preview
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    g.isDragBuilding = false; g.dragBuildTiles = []; g.buildPlacementType = null;
    const u = g.createUnit('rifleman', hq.x + 160, hq.y + 60); const rec = g.createSpecialItem('airstrike'); rec.state = 'carried'; rec.holderId = u.id; u.itemIds = [rec.id]; g.buildSpatialGrid();
    g.selectedIds.clear(); g.selectedIds.add(u.id); g.startAirstrikeTargeting(u, rec);
    g.mouseWorld.x = hq.x + 420; g.mouseWorld.y = hq.y - 120; g.beginRotation(); g.mouseWorld.x = hq.x + 420 + 60; g.mouseWorld.y = hq.y - 120 - 140; g.updateRotation();
    g.panCameraToWorld(hq.x + 300, hq.y - 60); g.setZoom(1.1);
});
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(root, 'dist', 'shot_airstrike_rot.png') });
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity();
    g.endRotation(); g.cancelActiveAction();
    const squad = [0, 1, 2, 3, 4, 5].map(i => g.createUnit(i % 2 ? 'rifleman' : 'shotgunner', hq.x - 300 + i * 28, hq.y + 220)); g.buildSpatialGrid();
    g.selectedIds.clear(); squad.forEach(q => g.selectedIds.add(q.id)); g.setFormation('line');
    g.mouseWorld.x = hq.x + 80; g.mouseWorld.y = hq.y + 220; g.beginRotation(); g.mouseWorld.x = hq.x + 80 + 120; g.mouseWorld.y = hq.y + 220 - 120; g.updateRotation();
    g.panCameraToWorld(hq.x - 60, hq.y + 200); g.setZoom(1.2);
});
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(root, 'dist', 'shot_formation_rot.png') });
// tactical map: framed on the discovered area, rotated LINE sheaf
await page.evaluate(() => {
    const g = window.game, hq = g.getHqEntity(), T = TILE_SIZE;
    g.endRotation(); g.cancelActiveAction();
    for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 0;
    const hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T);
    for (let r = hr - 30; r <= hr + 10; r++) for (let c = hc - 22; c <= hc + 24; c++) if (g.fog[r]) g.fog[r][c] = 1;
    const arties = [0, 1, 2].map(i => g.createBuilding('artillery', hq.x - 260 + i * 90, hq.y + 150, true));
    const op = g.createUnit('rifleman', hq.x + 40, hq.y - 480); const rr = g.createSpecialItem('radio'); rr.state = 'carried'; rr.holderId = op.id; rr.equipped = true; op.itemIds = [rr.id]; g.buildSpatialGrid(); g.updateFogOfWar();
    g.openTacticalMap(); g.renderTacticalMap();
    g.tacSelectGroup('artillery'); g.tacSetMode('arty_salvo'); g.tacSetPattern('line'); g.tacDesignate(op.x, op.y - 40);
    g.beginRotation(); g._tacHover = { x: op.x + 200, y: op.y - 40 - 140 }; g.updateRotation(); g.endRotation();
    g.refreshTacPanel(true);
});
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(root, 'dist', 'shot_tacmap_line.png') });
await browser.close();
console.log('Wrote dist/shot_walls_t3.png, dist/shot_bridge_limit.png, dist/shot_airstrike_rot.png, dist/shot_formation_rot.png, dist/shot_tacmap_line.png');
