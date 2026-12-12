'use strict';
// V13 (resource storage): generated pixel art for the Resource Storage Depot (three tiers), salvage drops and the new
// UI icons. Called right after initSpritesBomber() (game.js constructor).
//   bld_storage      64 x 64  tier 0: fenced yard, two scrap bays + a small oil tank, loading pad
//   bld_storage_t1   64 x 64  tier 1 "Expanded Bays": third bay, two tanks, crane rail
//   bld_storage_t2   64 x 64  tier 2 "Bulk Silos & Tank Farm": silos, tank farm, gantry
//   res_drop         22 x 18  a pile of scrap with an oil drum (salvage on the ground)
//   UI icons: b_storage, statistics, res_mode, sup_mode, res_load, res_unload, res_mix, res_salvage

function initSpritesStorage() {
    const { r, c, e, plate } = HD;

    const scrapPile = (ctx, x, y, w, h, seed) => {
        let s = seed;
        const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
        r(ctx, x, y + h - 2, w, 2, '#2b2620');
        const cols = ['#8b949e', '#6e7681', '#a1734a', '#7d5a3c', '#b0b8bf', '#59636e'];
        for (let i = 0; i < w * h / 5; i++) {
            const px = x + Math.floor(rnd() * w), py = y + Math.floor(rnd() * h * (0.35 + 0.65 * Math.abs(Math.sin((px - x) / w * Math.PI))) + h * (1 - 0.35 - 0.65 * Math.abs(Math.sin((px - x) / w * Math.PI))));
            r(ctx, px, Math.min(y + h - 1, py), 1 + Math.floor(rnd() * 2), 1, cols[Math.floor(rnd() * cols.length)]);
        }
        for (let i = 0; i < 3; i++) { const px = x + 2 + Math.floor(rnd() * (w - 5)); r(ctx, px, y + h - 4 - Math.floor(rnd() * 3), 3, 1, '#c9d1d9'); }
    };
    const tank = (ctx, cx, cy, rad) => {
        c(ctx, cx + 1, cy + 2, rad, 'rgba(0,0,0,0.35)');
        c(ctx, cx, cy, rad, '#2d333b'); c(ctx, cx, cy, rad - 1, '#58616b'); c(ctx, cx - 1, cy - 1, rad - 3, '#6e7781');
        c(ctx, cx, cy, Math.max(1, rad - 5), '#4b545e');
        r(ctx, cx - 1, cy - rad + 2, 2, 2, '#d29922');                 // hatch
        r(ctx, cx - rad + 1, cy, rad * 2 - 2, 1, 'rgba(0,0,0,0.25)');
        r(ctx, cx - 2, cy - 1, 4, 2, '#1c2128'); r(ctx, cx - 1, cy - 1, 2, 1, '#f0883e');   // oil mark
    };
    const bay = (ctx, x, y, w, h, seed) => {
        r(ctx, x, y, w, h, '#1f2329'); r(ctx, x + 1, y + 1, w - 2, h - 2, '#2a2f36');
        r(ctx, x, y, 1, h, '#545d68'); r(ctx, x + w - 1, y, 1, h, '#545d68'); r(ctx, x, y, w, 1, '#545d68');   // concrete walls (open bottom)
        scrapPile(ctx, x + 1, y + 2, w - 2, h - 3, seed);
    };
    const yard = (ctx) => {
        r(ctx, 2, 2, 60, 60, '#14191f'); r(ctx, 4, 4, 56, 56, '#33383c');
        ctx.fillStyle = '#2c3135'; for (let x = 4; x < 60; x += 14) ctx.fillRect(x, 4, 1, 56); for (let y = 4; y < 60; y += 14) ctx.fillRect(4, y, 56, 1);   // slabs
        // chain-link fence with yellow posts
        ctx.fillStyle = '#6e7681'; ctx.fillRect(3, 3, 58, 1); ctx.fillRect(3, 60, 58, 1); ctx.fillRect(3, 3, 1, 58); ctx.fillRect(60, 3, 1, 58);
        ctx.fillStyle = '#d29922'; for (let i = 3; i <= 60; i += 9) { ctx.fillRect(i, 2, 2, 2); ctx.fillRect(i, 59, 2, 2); ctx.fillRect(2, i, 2, 2); ctx.fillRect(59, i, 2, 2); }
        // loading pad + gate (south)
        r(ctx, 22, 50, 20, 10, '#262b30'); ctx.fillStyle = '#d29922'; for (let x = 22; x < 42; x += 4) ctx.fillRect(x, 58, 2, 2);
        r(ctx, 26, 60, 12, 1, '#33383c');
    };
    const office = (ctx, x, y) => {
        plate(ctx, x, y, 12, 9, '#48525e', 0.18);
        r(ctx, x + 2, y + 2, 8, 3, '#1c2530'); r(ctx, x + 3, y + 3, 6, 1, '#58a6ff');
        r(ctx, x + 5, y + 6, 2, 3, '#1c2128');
    };

    SpriteBank.bld_storage = createPixelCanvas(64, 64, (ctx) => {
        yard(ctx);
        bay(ctx, 7, 7, 15, 20, 11); bay(ctx, 24, 7, 15, 20, 23);
        tank(ctx, 50, 15, 8);
        r(ctx, 42, 26, 16, 2, '#3a414a'); r(ctx, 44, 24, 1, 4, '#8b949e');   // pipe to the pad
        office(ctx, 7, 38);
        r(ctx, 44, 38, 12, 8, '#3d2f22'); r(ctx, 45, 39, 10, 6, '#5a4632'); r(ctx, 45, 41, 10, 1, '#3d2f22');   // pallet of scrap bales
        r(ctx, 24, 40, 14, 8, '#2d3b2f'); r(ctx, 25, 41, 12, 6, '#3a4c3c'); r(ctx, 25, 43, 12, 1, '#d29922');   // forklift crates
    });
    SpriteBank.bld_storage_t1 = createPixelCanvas(64, 64, (ctx) => {
        yard(ctx);
        bay(ctx, 6, 7, 12, 20, 11); bay(ctx, 19, 7, 12, 20, 23); bay(ctx, 32, 7, 12, 20, 37);
        tank(ctx, 53, 12, 6); tank(ctx, 53, 26, 6);
        r(ctx, 5, 29, 54, 2, '#8b949e'); r(ctx, 5, 29, 54, 1, '#c9d1d9');   // crane rail
        r(ctx, 28, 27, 6, 6, '#d29922'); r(ctx, 29, 28, 4, 4, '#1c2128');   // crane trolley
        office(ctx, 7, 38);
        r(ctx, 44, 38, 14, 9, '#3d2f22'); r(ctx, 45, 39, 12, 7, '#5a4632'); r(ctx, 45, 42, 12, 1, '#3d2f22');
        r(ctx, 22, 38, 16, 9, '#2d3b2f'); r(ctx, 23, 39, 14, 7, '#3a4c3c'); r(ctx, 23, 42, 14, 1, '#d29922');
        r(ctx, 56, 44, 2, 8, '#3fb950');   // tier light
    });
    SpriteBank.bld_storage_t2 = createPixelCanvas(64, 64, (ctx) => {
        yard(ctx);
        // bulk silos (scrap) — round tops
        for (let i = 0; i < 3; i++) {
            const cx = 12 + i * 13, cy = 16;
            c(ctx, cx + 1, cy + 2, 6, 'rgba(0,0,0,0.35)');
            c(ctx, cx, cy, 6, '#3a414a'); c(ctx, cx, cy, 5, '#8b949e'); c(ctx, cx - 1, cy - 1, 3, '#b1bac4'); c(ctx, cx, cy, 1, '#30363d');
            r(ctx, cx - 6, cy + 6, 12, 2, '#545d68');
        }
        // tank farm (oil)
        tank(ctx, 51, 11, 6); tank(ctx, 51, 25, 6); tank(ctx, 40, 32, 5);
        r(ctx, 4, 27, 34, 2, '#8b949e'); r(ctx, 4, 27, 34, 1, '#c9d1d9');           // gantry
        r(ctx, 6, 24, 2, 8, '#d29922'); r(ctx, 34, 24, 2, 8, '#d29922');
        r(ctx, 18, 26, 6, 5, '#d29922'); r(ctx, 19, 27, 4, 3, '#1c2128');
        office(ctx, 7, 38);
        bay(ctx, 22, 36, 14, 12, 41);
        r(ctx, 44, 40, 14, 8, '#3d2f22'); r(ctx, 45, 41, 12, 6, '#5a4632'); r(ctx, 45, 43, 12, 1, '#3d2f22');
        r(ctx, 55, 52, 2, 6, '#3fb950'); r(ctx, 52, 52, 2, 6, '#3fb950');   // tier lights
    });

    SpriteBank.res_drop = createPixelCanvas(22, 18, (ctx) => {
        e(ctx, 11, 14, 10, 3.5, 'rgba(0,0,0,0.35)');
        scrapPile(ctx, 1, 5, 14, 10, 77);
        // oil drum on its side
        r(ctx, 13, 8, 8, 6, '#1c2128'); r(ctx, 13, 9, 8, 4, '#a5541c'); r(ctx, 13, 9, 8, 1, '#f0883e');
        r(ctx, 15, 8, 1, 6, '#1c2128'); r(ctx, 18, 8, 1, 6, '#1c2128');
        r(ctx, 9, 15, 6, 2, 'rgba(20, 16, 12, 0.85)');   // spilled oil
    });

    // ---- UI icons (16 x 16, ui-icons.js painter) ----
    Object.assign(UI_ICON_DEFS, {
        b_storage: { cat: 'build', draw: P => {
            P.r(0, 14, 16, 2, 'S');
            P.r(0, 5, 7, 9, 'x'); P.r(0, 5, 1, 9, 's'); P.r(6, 5, 1, 9, 's');
            P.g(['..gs..', '.sgSg.', 'gSnsgS', 'snSgsn'], 1, 9);                 // scrap in the bay
            P.disc(11.5, 9, 4, 's', 'S'); P.r(10, 6, 3, 2, 'g'); P.r(10, 9, 3, 1, 'f');   // oil tank
            P.r(1, 2, 14, 1, 'y'); P.p(1, 3, 'y'); P.p(14, 3, 'y');
        } },
        statistics: { cat: 'system', draw: P => {
            P.r(0, 15, 16, 1, 'S'); P.r(0, 0, 1, 15, 'S');
            P.r(2, 10, 3, 5, 'b'); P.r(2, 10, 3, 1, 'c');
            P.r(6, 6, 3, 9, 'G'); P.r(6, 6, 3, 1, 'w');
            P.r(10, 8, 3, 7, 'y'); P.r(10, 8, 3, 1, 'w');
            P.line(2, 7, 7, 3, 'r'); P.line(7, 3, 11, 5, 'r'); P.line(11, 5, 15, 1, 'r');
        } },
        res_mode: { cat: 'vehicle', draw: P => {
            P.r(0, 4, 10, 8, 'O'); P.r(0, 4, 10, 1, 'o'); P.r(10, 6, 5, 6, 'O'); P.r(11, 7, 3, 2, 'c');
            P.g(['..gs.s..', '.sgSgns.', 'gSnsgSgn'], 1, 1);
            P.disc(3, 13, 2, 'x', 'S'); P.disc(12, 13, 2, 'x', 'S');
            P.r(6, 6, 3, 3, 'f');
        } },
        sup_mode: { cat: 'support', draw: P => {
            P.r(0, 4, 10, 8, 'O'); P.r(0, 4, 10, 1, 'o'); P.r(10, 6, 5, 6, 'O'); P.r(11, 7, 3, 2, 'c');
            P.r(2, 0, 6, 4, 't'); P.r(2, 0, 6, 1, 'T'); P.r(4, 1, 2, 2, 'N');
            P.disc(3, 13, 2, 'x', 'S'); P.disc(12, 13, 2, 'x', 'S');
            P.r(3, 7, 4, 1, 'w'); P.r(4, 6, 2, 3, 'w');
        } },
        res_load: { cat: 'vehicle', draw: P => {
            P.g(['..gs.s..', '.sgSgns.', 'gSnsgSgn'], 0, 11);
            P.r(9, 9, 7, 6, 'O'); P.r(9, 9, 7, 1, 'o');
            P.badge('down', 9, 1);
        } },
        res_unload: { cat: 'vehicle', draw: P => {
            P.r(0, 9, 7, 6, 'O'); P.r(0, 9, 7, 1, 'o');
            P.g(['..gs.s..', '.sgSgns.', 'gSnsgSgn'], 8, 12);
            P.badge('up', 1, 1);
        } },
        res_mix: { cat: 'vehicle', draw: P => {
            P.g(['..gs.s.', '.sgSgns', 'gSnsgSg', 'sgSgnsS'], 0, 8);
            P.disc(11.5, 10, 4, 's', 'S'); P.r(10, 9, 3, 2, 'f');
            P.r(6, 1, 4, 1, 'y'); P.r(6, 1, 1, 4, 'y'); P.r(9, 1, 1, 4, 'y');
        } },
        res_salvage: { cat: 'vehicle', draw: P => {
            P.g(['...gs.s...', '..sgSgns..', '.gSnsgSgn.', 'sgSgnsSgns'], 0, 11);
            P.r(11, 9, 5, 6, 'F'); P.r(11, 10, 5, 1, 'f'); P.r(11, 13, 5, 1, 'f');
            P.ring(6, 5, 4, 'y');
        } }
    });
}
