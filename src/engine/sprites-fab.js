'use strict';
// Fabrication update: generated pixel art for the Center of Fabrication, the Rad Protection Equipment item and the new
// UI icons. Called from the game constructor right after initSpritesArms(). (The Hazmat Squad suits are drawn in
// sprites-hd.js next to the troopers they reskin: `unit_hz_<type>`.)
//   bld_fabrication   64 x 64  fenced workshop: saw-tooth hall with skylights, glowing fabricator bay, robot arm,
//                              exhaust stack, crates and hazmat drums
//   item_radprotect   16 x 16  hard-shell kit case with a radiation trefoil (special item on the ground)
//   UI icons: b_fabrication, hazmat_squad, rad_protect, install_air

function initSpritesFab() {
    const { r, c, plate } = HD;

    SpriteBank.bld_fabrication = createPixelCanvas(64, 64, (ctx) => {
        // yard
        r(ctx, 2, 2, 60, 60, '#14191f'); r(ctx, 4, 4, 56, 56, '#383d42');
        ctx.fillStyle = '#30353a'; for (let x = 4; x < 60; x += 14) ctx.fillRect(x, 4, 1, 56); for (let y = 4; y < 60; y += 14) ctx.fillRect(4, y, 56, 1);
        ctx.fillStyle = '#6e7681'; ctx.fillRect(3, 3, 58, 1); ctx.fillRect(3, 60, 58, 1); ctx.fillRect(3, 3, 1, 58); ctx.fillRect(60, 3, 1, 58);
        ctx.fillStyle = '#e2731c'; for (let i = 3; i <= 60; i += 9) { ctx.fillRect(i, 2, 2, 2); ctx.fillRect(i, 59, 2, 2); ctx.fillRect(2, i, 2, 2); ctx.fillRect(59, i, 2, 2); }
        // main hall with a saw-tooth roof and skylights
        r(ctx, 5, 6, 38, 31, '#11161d');
        plate(ctx, 6, 7, 36, 29, '#4a5563', 0.18);
        for (let i = 0; i < 6; i++) {
            const x = 7 + i * 6;
            r(ctx, x, 8, 3, 27, '#5d6875'); r(ctx, x, 8, 1, 27, '#76818e');
            r(ctx, x + 3, 9, 2, 25, '#2b3a4a'); r(ctx, x + 3, 10, 1, 23, '#4f7aa3');
        }
        r(ctx, 15, 34, 16, 3, '#1c2128');                                            // roller door
        ctx.fillStyle = '#d29922'; for (let x = 15; x < 31; x += 4) ctx.fillRect(x, 36, 2, 1);
        // fabricator bay (east): gantry over a glowing print bed
        r(ctx, 44, 7, 16, 25, '#11161d'); r(ctx, 45, 8, 14, 23, '#262b30');
        r(ctx, 47, 12, 10, 12, '#3a1f0e'); r(ctx, 48, 13, 8, 10, '#ff7b29'); r(ctx, 50, 15, 4, 6, '#ffd166'); r(ctx, 51, 16, 2, 2, '#fff3c4');
        r(ctx, 45, 17, 14, 1, '#8b949e'); r(ctx, 51, 9, 1, 21, '#8b949e');       // gantry rails
        r(ctx, 50, 16, 3, 3, '#c9d1d9'); r(ctx, 51, 17, 1, 1, '#1c2128');          // print head
        r(ctx, 46, 27, 12, 2, '#e2731c'); r(ctx, 46, 27, 12, 1, '#f59a45');         // safety rail
        // exhaust stack
        c(ctx, 53, 44, 5, 'rgba(0,0,0,0.35)'); c(ctx, 52, 43, 5, '#30363d'); c(ctx, 52, 43, 3, '#1c2128'); c(ctx, 51, 42, 1, '#545d68');
        // robot arm on its pad
        r(ctx, 32, 41, 8, 8, '#262b30'); r(ctx, 35, 44, 2, 2, '#8b949e');
        r(ctx, 35, 38, 2, 7, '#e2731c'); r(ctx, 35, 38, 8, 2, '#e2731c'); r(ctx, 35, 38, 8, 1, '#f59a45'); r(ctx, 42, 39, 2, 3, '#c9d1d9');
        // crates and hazmat drums
        r(ctx, 7, 42, 11, 9, '#5a4228'); r(ctx, 8, 43, 9, 7, '#b59b6d'); r(ctx, 8, 46, 9, 1, '#7a5a34'); r(ctx, 12, 43, 1, 7, '#7a5a34');
        r(ctx, 8, 53, 7, 5, '#5a4228'); r(ctx, 9, 54, 5, 3, '#b59b6d');
        for (const [x, y] of [[22, 45], [27, 48], [22, 52]]) {
            c(ctx, x + 1, y + 1, 3, 'rgba(0,0,0,0.35)'); c(ctx, x, y, 3, '#a84f10'); c(ctx, x, y, 2, '#e2731c'); r(ctx, x, y, 1, 1, '#1c2128');
        }
        // sign plate over the door
        r(ctx, 9, 38, 4, 3, '#f2cc60'); r(ctx, 10, 39, 2, 1, '#1c2128');
        r(ctx, 46, 54, 2, 4, '#3fb950');                                            // status light
    });

    SpriteBank.item_radprotect = createPixelCanvas(16, 16, (ctx) => {
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(2, 13, 13, 2);
        ctx.fillStyle = '#5a2c08'; ctx.fillRect(1, 5, 14, 9);                      // case outline
        ctx.fillStyle = '#e2731c'; ctx.fillRect(2, 6, 12, 7);                      // hard shell
        ctx.fillStyle = '#f59a45'; ctx.fillRect(2, 6, 12, 1);                      // highlight
        ctx.fillStyle = '#1c2128'; ctx.fillRect(6, 3, 4, 1); ctx.fillRect(5, 3, 1, 3); ctx.fillRect(10, 3, 1, 3);   // handle
        ctx.fillStyle = '#f2cc60'; ctx.fillRect(5, 7, 6, 5);                       // trefoil plate
        ctx.fillStyle = '#1c2128';
        ctx.fillRect(5, 7, 2, 2); ctx.fillRect(9, 7, 2, 2); ctx.fillRect(7, 10, 2, 2); ctx.fillRect(7, 9, 2, 1);   // trefoil
        ctx.fillStyle = '#8b949e'; ctx.fillRect(1, 9, 1, 2); ctx.fillRect(14, 9, 1, 2);   // latches
    });

    // ---- UI icons (16 x 16, ui-icons.js painter) ----
    const trefoil = ['kk.kk', 'kk.kk', '..k..', '.....', '.kkk.'];
    Object.assign(UI_ICON_DEFS, {
        b_fabrication: { cat: 'build', draw: P => {
            P.r(0, 14, 16, 2, 'S');
            P.r(0, 5, 11, 9, 's'); P.r(0, 5, 11, 1, 'g');
            P.g(['A.A.A.', 'AAAAAA'], 0, 3, { A: UI_PAL.g }); P.g(['A.A.A.', 'AAAAAA'], 5, 3, { A: UI_PAL.g });
            P.r(2, 8, 2, 2, 'c'); P.r(6, 8, 2, 2, 'c'); P.r(3, 11, 5, 3, 'x');
            P.r(11, 7, 5, 7, 'x'); P.r(12, 9, 3, 3, 'f'); P.p(13, 10, 'y');            // glowing fabricator
            P.r(12, 1, 2, 6, 'S'); P.r(12, 0, 2, 1, 's');                                // stack
        } },
        hazmat_squad: { cat: 'train', draw: P => {
            P.g(UIP.troop, 0, 4, { o: UI_PAL.f, O: UI_PAL.F, h: UI_PAL.x, x: UI_PAL.c });
            P.g(UIP.troop, 6, 2, { o: UI_PAL.f, O: UI_PAL.F, h: UI_PAL.x, x: UI_PAL.c });
            P.r(10, 10, 6, 6, 'y'); P.g(['k.k', '.k.', 'kkk'], 11, 11);                 // radiation badge
        } },
        rad_protect: { cat: 'upgrade', draw: P => {
            P.shape(1, 0, 14, 15, (x, y) => x >= 0 && x < 14 && y >= 0 && (y < 8 ? true : Math.abs(x - 6.5) <= 6.5 - (y - 7) * 0.85), 'y', 'Y');
            P.g(trefoil, 5, 4);
        } },
        install_air: { cat: 'air', draw: P => {
            P.g(UIP.jet, 0, 0);
            P.shape(9, 7, 7, 8, (x, y) => x >= 0 && x < 7 && y >= 0 && (y < 4 ? true : Math.abs(x - 3) <= 3 - (y - 3) * 0.9), 'y', 'Y');
            P.g(['k.k', '.k.'], 11, 9);
        } }
    });
}
