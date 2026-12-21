// Update 10.1 dev tool: renders groups of SpriteBank entries at 3x and screenshots them (visual check of the art).
//   node tests/gallery.mjs <units|zombies|vehicles|buildings|corpses> [out.png]   (after npm run build)
import { chromium } from 'playwright';
import path from 'path';
import { pathToFileURL } from 'url';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const group = process.argv[2] || 'units';
const out = process.argv[3] || path.join(root, 'dist', 'gallery_' + group + '.png');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e)));
await page.goto(pathToFileURL(path.join(root, 'dist', 'index.html')).href, { waitUntil: 'load' });
await page.waitForFunction(() => window.game);
await page.evaluate(`(() => {
    const g = window.game; const group = '${group}';
    document.getElementById('start-modal').style.display = 'none';
    g.homeOpen = true; g.running = false; g.render = () => {}; g.renderMinimap = () => {};
    const groups = {
        units: ['unit_engineer','unit_rifleman','unit_shotgunner','unit_sniper','unit_heavy','unit_medic','unit_mechanic','unit_fooddelivery','unit_engineer_body','unit_rifleman_body',
                'surv_civilian0','surv_civilian1','surv_civilian2','surv_medic','surv_mechanic','surv_militia','merc_raider','merc_gunner','merc_marksman',
                'zombie_walker','zombie_runner','zombie_spitter','zombie_brute','zombie_bloater','zombie_stalker','zombie_screamer','zombie_abomination','zombie_climber','zombie_burrower','zombie_alpha'],
        vehicles: ['veh_humvee','veh_mrap','veh_stryker','veh_bradley','veh_abrams','veh_rockettruck','veh_flameapc','veh_supplytruck','veh_heavysupply','veh_trackedsupply',
                   'veh_civ_sedan','veh_civ_pickup','veh_civ_van','veh_blackhawk','veh_apache','veh_chinook','veh_chinook_transport','veh_bomber',
                   'veh_abrams_turret','veh_humvee_turret','veh_mrap_turret','veh_stryker_turret','veh_bradley_turret','veh_flameapc_turret','veh_rockettruck_turret','missile_cruise','missile_hellfire','missile_rocket','bomb_body'],
        buildings: ['bld_hq','bld_collector','bld_barracks','bld_housing','bld_battalionhq','bld_armycmd','bld_motorpool','bld_armory','bld_artillery','bld_silo','bld_medictent','bld_turret','bld_gate_closed','bld_gate_open','bld_gate_closed_t3','bld_gate_open_t3','bld_airbase','bld_watchtower','wall_lone_h','wall_lone_h_t3','hive_subway','hive_spore','hive_foundry','hive_apex']
    };
    const ctx = g.ctx; const S = 3;
    ctx.setTransform(1,0,0,1,0,0); ctx.fillStyle = '#1f2329'; ctx.fillRect(0,0,g.canvas.width,g.canvas.height); ctx.imageSmoothingEnabled = false;
    let x = 10, y = 10, rowH = 0;
    const draw = (spr, label) => {
        if (!spr) return;
        const w = spr.width * S, h = spr.height * S;
        if (x + w > g.canvas.width - 10) { x = 10; y += rowH + 26; rowH = 0; }
        ctx.drawImage(spr, x, y, w, h);
        ctx.font = '12px VT323, monospace'; ctx.fillStyle = '#c9d1d9'; ctx.fillText(label, x, y + h + 12);
        x += w + 16; rowH = Math.max(rowH, h);
    };
    if (group === 'zombies') {
        for (const t of Object.keys(SpriteBank.zombieVariants)) for (let v = 0; v < 3; v++) { draw(SpriteBank.zombieVariants[t][v].full, t + v); draw(SpriteBank.zombieVariants[t][v].body, t + v + 'b'); }
    } else if (group === 'corpses') {
        for (const k of Object.keys(SpriteBank.corpses)) SpriteBank.corpses[k].forEach((c, i) => draw(c, k.replace(/^(unit_|zombie_)/,'') + i));
        for (const k of Object.keys(SpriteBank.wrecks)) draw(SpriteBank.wrecks[k], 'wreck ' + k);
    } else for (const k of groups[group]) draw(SpriteBank[k], k);
    g._galleryHold = true;
})()`);
await page.waitForTimeout(200);
await page.screenshot({ path: out });
await browser.close();
console.log('saved', out);
