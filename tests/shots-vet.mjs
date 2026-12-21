// Veterancy & morale screenshots: one soldier of every rank (selected, badges above them) + panicking soldiers
// (flee with the white flag, wild fire) at 3x, and the selection card of a Veteran.
//   node tests/shots-vet.mjs [path/to/index.html]   → dist/shot_vet_ranks.png, dist/shot_vet_card.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(`(() => { localStorage.clear(); const g = window.game;
    g.settings = Object.assign({}, DEFAULT_SETTINGS, { autosave: false });
    document.getElementById('btn-deploy').click(); document.querySelector('.ss-card[data-start="experienced"]').click(); g.paused = true; g.clearWorldUpdate();
    g.entities.filter(e => e.faction === 'zombie' || e.category === 'hive' || (e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle'))).forEach(e => g.removeEntityQuiet(e));
    const hq = g.getHqEntity(); const x0 = hq.x - 180, y0 = hq.y - 150;
    const ids = [];
    for (let i = 0; i < 7; i++) { const u = g.createUnit('rifleman', x0 + i * 30, y0); u.angle = Math.PI / 2; g.vetOf(u); if (i) g.vetAddXp(u, VET_LEVELS[i].xp); ids.push(u.id); }
    const f = g.createUnit('rifleman', x0 + 30, y0 + 50); g.startPanic(f, false); f.panic.k = 'flee'; f.mor = 8;
    const w = g.createUnit('shotgunner', x0 + 90, y0 + 50); g.startPanic(w, false); w.panic.k = 'wild'; w.mor = 12;
    const s = g.createUnit('sniper', x0 + 150, y0 + 50); s.mor = 35;
    ids.push(s.id);
    g.selectedIds = new Set(ids); g.updateSelectionUI();
    g.cam.zoom = 3; g.panCameraToWorld(x0 + 90, y0 + 20); g.render();
})()`);
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(root, 'dist', 'shot_vet_ranks.png') });
await page.evaluate(`(() => { const g = window.game; const u = g.entities.find(e => e.category === 'unit' && e.vet && e.vet.lv === 5);
    g.selectedIds = new Set([u.id]); g.toggleSelectionDetails(true); g.updateSelectionUI(); g.refreshLiveStatus(); g.render(); })()`);
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(root, 'dist', 'shot_vet_card.png') });
console.log('wrote dist/shot_vet_ranks.png, dist/shot_vet_card.png');
await browser.close();
