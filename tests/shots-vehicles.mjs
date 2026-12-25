// owner request (V15): eyeball the armoured vehicles / helicopters / bomber: hull + turret at 6x and 1x -> dist/shot_vehicles.png
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1700, height: 1220 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e.stack || e)));
await page.goto(pathToFileURL(path.join(root, 'dist', 'index.html')).href, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = 1700; cv.height = 1220; cv.style.cssText = 'position:fixed;left:0;top:0;z-index:99999';
    document.body.appendChild(cv);
    const x = cv.getContext('2d'); x.fillStyle = '#5a5f63'; x.fillRect(0, 0, 1700, 1220); x.imageSmoothingEnabled = false;
    const S = 6; let px = 10, py = 10, row = 0;
    for (const t of ['humvee', 'mrap', 'stryker', 'bradley', 'abrams', 'rockettruck', 'flameapc', 'trackedsupply', 'blackhawk', 'apache', 'chinook', 'chinook_transport', 'bomber']) {
        const h = SpriteBank['veh_' + t], u = SpriteBank['veh_' + t + '_turret'], p = TURRET_PIVOTS[t] || { dx: 0, dy: 0 };
        const W = (h.width + 14) * S, H = h.height * S;
        if (px + W > 1700) { px = 10; py += row + 12; row = 0; }
        const draw = (cx, cy, k, a) => { x.save(); x.translate(cx, cy); x.scale(k, k); x.rotate(a); x.drawImage(h, -h.width / 2, -h.height / 2); if (u) x.drawImage(u, p.dx - u.width / 2, p.dy - u.height / 2); x.restore(); };
        draw(px + h.width * S / 2, py + H / 2, S, 0);
        draw(px + h.width * S + 45, py + 40, 1, 0); draw(px + h.width * S + 45, py + 110, 1, -0.7);
        px += W; row = Math.max(row, H);
    }
});
await page.screenshot({ path: path.join(root, 'dist', 'shot_vehicles.png') });
await browser.close();
