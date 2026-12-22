// Random events screenshots: the important-notification card (open / folded), Foggy Weather, Bloodmoon, the
// getaway truck's loot tag.   run: node tests/shots-events.mjs (after npm run build) → dist/shot_ev_*.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
async function shot(name, setup) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    await page.evaluate(`(() => { localStorage.clear(); const g = window.game; g.settings = Object.assign({}, DEFAULT_SETTINGS);
        document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="easy"]').click(); g.clearWorldUpdate(); g.surgeTimer = 1e9; g.paused = true;
        g.selectedIds.clear(); g.updateSelectionUI();
        const step = (s) => { for (let i = 0; i < s * 20; i++) g.updateSimulation(0.05); };
        ${setup} })()`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(root, 'dist', `shot_ev_${name}.png`) });
    await page.close();
}
await shot('fog', `g.startRandomEvent('fog', true); step(6); g.render();`);
await shot('fog_folded', `g.startRandomEvent('fog', true); step(14); g.render();`);
await shot('bloodmoon', `g.startRandomEvent('bloodmoon', true); step(9); const hq = g.getHqEntity(); g.panCameraToWorld(hq.x, hq.y - 300); g.render();`);
await shot('crash', `g.startRandomEvent('cargo_crash', true); step(3); const d = g.randomEvents.active.data; for (const row of g.fog) for (let c = 0; c < row.length; c++) row[c] = 2; g.cheats.noFog = true; g.panCameraToWorld(d.x, d.y); g.render();`);
await browser.close();
console.log('wrote dist/shot_ev_*.png');
