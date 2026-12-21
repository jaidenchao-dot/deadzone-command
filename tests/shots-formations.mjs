// Formation System Revamp screenshots: the Formation Editor (a mixed formation with roles / stances and the selected
// troops' fill preview), the formation bar with the CUSTOM ▾ menu open, and a custom formation's hold-R preview on the map.
//   run:  node tests/shots-formations.mjs   (after npm run build)  ->  dist/shot_form_editor.png, shot_form_menu.png, shot_form_preview.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(() => {
    localStorage.clear(); const g = window.game;
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();
    g.openFormationEditor();
    const d = g.feDef(); d.name = 'SPEARHEAD';
    d.slots = [
        { c: 0, r: -3, role: 'armor', stance: 'engage' }, { c: -1, r: -2, role: 'rifleman', stance: 'normal' }, { c: 1, r: -2, role: 'rifleman', stance: 'normal' },
        { c: -2, r: -1, role: 'shotgunner', stance: 'normal' }, { c: 2, r: -1, role: 'shotgunner', stance: 'normal' }, { c: 0, r: 0, role: 'engineer', stance: 'hold' },
        { c: -3, r: 0, role: 'infantry', stance: 'normal' }, { c: 3, r: 0, role: 'infantry', stance: 'normal' }, { c: -1, r: 2, role: 'sniper', stance: 'hold' },
        { c: 1, r: 2, role: 'sniper', stance: 'hold' }, { c: 0, r: 3, role: 'medic', stance: 'hold' }, { c: 0, r: 5, role: 'supply', stance: 'hold' }
    ];
    g.feState().sel = 0; g.formLibSave(); g.refreshFormationEditor();
});
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(root, 'dist', 'shot_form_editor.png') });
await page.evaluate(() => { const g = window.game; document.getElementById('btn-fe-use').click(); g.openFormationMenu(); });
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(root, 'dist', 'shot_form_menu.png'), clip: { x: 0, y: 30, width: 520, height: 420 } });
await page.evaluate(() => {
    const g = window.game; g.closeFormationMenu();
    const mob = g.getSelectedMobileForces(), hq = g.getHqEntity();
    g.formPreview = { x: hq.x + 40, y: hq.y - 200, facing: -Math.PI / 2, fresh: false };
    g.panCameraToWorld(hq.x + 40, hq.y - 150); g.zoom = 1.6; g.render();
});
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(root, 'dist', 'shot_form_preview.png') });
await browser.close();
console.log('wrote dist/shot_form_editor.png, dist/shot_form_menu.png, dist/shot_form_preview.png');
