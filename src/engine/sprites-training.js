'use strict';
// owner request (V15 additions — "a building that is a training center for troops"): generated pixel art for the
// TRAINING CENTER and its UI icons. Called from the game constructor right after initSpritesArmy().
//   bld_trainingcenter  96 x 96  fenced training ground: barracks hall with drill-sergeant office (north), firing
//                                range with targets (east), obstacle course (south-west), vehicle / helicopter pads
//   UI icons: b_trainingcenter, trn_train, trn_rank, trn_release, trn_auto_on, trn_auto_off, trn_pause, trn_resume

function initSpritesTraining() {
    const { r, c, lt, plate, seeded, fleck } = HD;

    SpriteBank.bld_trainingcenter = createPixelCanvas(96, 96, (ctx) => {
        const rnd = seeded(517);
        // packed-earth ground inside a chain-link fence
        r(ctx, 1, 1, 94, 94, '#11161d'); r(ctx, 3, 3, 90, 90, '#5b5035'); fleck(ctx, 4, 4, 88, 88, '#6a5d3e', 220, rnd); fleck(ctx, 4, 4, 88, 88, '#4c4330', 220, rnd);
        ctx.fillStyle = '#9aa4ae';
        for (let x = 3; x < 93; x += 3) { ctx.fillRect(x, 2, 1, 1); ctx.fillRect(x, 92, 1, 1); }
        for (let y = 3; y < 93; y += 3) { ctx.fillRect(2, y, 1, 1); ctx.fillRect(92, y, 1, 1); }
        for (const [x, y] of [[1, 1], [91, 1], [1, 91], [91, 91], [46, 1], [1, 46], [91, 46]]) r(ctx, x, y, 3, 3, '#545d68');
        r(ctx, 38, 91, 20, 4, '#3b4440'); r(ctx, 38, 91, 20, 1, '#d29922');                                        // gate opening (south)

        // barracks hall (north): olive roof with ridge, drill office, flag
        r(ctx, 8, 8, 54, 24, 'rgba(0,0,0,0.35)');
        plate(ctx, 6, 6, 54, 22, '#4d6148', 0.18);
        r(ctx, 6, 16, 54, 2, '#3a4a36'); r(ctx, 6, 16, 54, 1, lt('#4d6148', 0.35));
        ctx.fillStyle = '#42543e'; for (let x = 10; x < 58; x += 6) { ctx.fillRect(x, 7, 1, 9); ctx.fillRect(x, 18, 1, 9); }
        for (const x of [14, 30, 46]) { r(ctx, x, 9, 6, 4, '#30363d'); r(ctx, x + 1, 10, 4, 1, '#6e7681'); }     // roof vents
        r(ctx, 6, 26, 54, 3, '#1b221a'); ctx.fillStyle = '#ffd166'; for (const x of [10, 18, 26, 40, 48]) ctx.fillRect(x, 27, 4, 1);
        r(ctx, 33, 25, 5, 4, '#0d1117'); r(ctx, 34, 26, 3, 3, '#8b949e');                                           // door
        plate(ctx, 64, 8, 22, 16, '#6b5a3c', 0.2); r(ctx, 66, 10, 18, 1, lt('#6b5a3c', 0.3));                      // drill-sergeant office
        r(ctx, 68, 13, 4, 3, '#0f2a24'); r(ctx, 76, 13, 4, 3, '#0f2a24'); ctx.fillStyle = '#7ee787'; ctx.fillRect(69, 14, 2, 1); ctx.fillRect(77, 14, 2, 1);
        r(ctx, 88, 6, 1, 16, '#c9d1d9'); r(ctx, 89, 7, 5, 4, '#d8402f'); r(ctx, 89, 7, 5, 1, '#ff9b94');           // flag pole

        // firing range (east): lanes, sandbag berm, targets
        r(ctx, 64, 28, 26, 34, '#6d6142'); ctx.fillStyle = '#e6edf3'; for (const y of [35, 43, 51]) ctx.fillRect(66, y, 22, 1);
        for (let y = 29; y < 61; y += 3) { r(ctx, 64, y, 3, 2, '#a08b5a'); r(ctx, 64, y, 3, 1, '#c8b27c'); }      // firing-line sandbags
        for (const y of [30, 38, 46, 54]) {                                                                         // targets
            r(ctx, 85, y, 4, 6, '#11161d'); c(ctx, 87, y + 3, 2, '#e6edf3'); c(ctx, 87, y + 3, 1, '#d8402f');
        }
        r(ctx, 89, 28, 2, 34, '#4a3a24');                                                                           // backstop berm

        // obstacle course (south-west): low walls, tyres, climbing frame, mud pit
        r(ctx, 6, 36, 52, 26, '#655739');
        for (const x of [10, 22, 34]) { r(ctx, x, 39, 8, 3, '#8b949e'); r(ctx, x, 39, 8, 1, '#c9d1d9'); }          // low walls
        for (const [x, y] of [[12, 48], [18, 48], [24, 48], [15, 53], [21, 53]]) { c(ctx, x, y, 3, '#11161d'); c(ctx, x, y, 2, '#30363d'); c(ctx, x, y, 1, '#5b5035'); }   // tyres
        ctx.fillStyle = '#b07d3c'; for (let x = 34; x <= 50; x += 4) ctx.fillRect(x, 46, 1, 12);                    // climbing frame
        ctx.fillStyle = '#d29a52'; for (let y = 46; y <= 57; y += 3) ctx.fillRect(34, y, 17, 1);
        r(ctx, 8, 57, 16, 4, '#3b3122'); fleck(ctx, 8, 57, 16, 4, '#4f4129', 12, rnd);                              // mud pit

        // vehicle pad (south-west) and helipad (south-east)
        plate(ctx, 6, 66, 30, 22, '#545d68', 0.15); ctx.fillStyle = '#f2cc60'; for (let x = 9; x < 34; x += 5) ctx.fillRect(x, 68, 3, 1);
        r(ctx, 12, 74, 16, 9, '#3d4a32'); r(ctx, 13, 75, 14, 7, '#56693f'); r(ctx, 17, 77, 9, 3, '#3a4528'); r(ctx, 25, 78, 7, 1, '#2b3238');   // a training tank
        c(ctx, 76, 77, 12, '#2b3238'); c(ctx, 76, 77, 11, '#4b545e'); c(ctx, 76, 77, 9, '#2b3238');
        ctx.fillStyle = '#e6edf3'; ctx.fillRect(72, 72, 2, 10); ctx.fillRect(78, 72, 2, 10); ctx.fillRect(72, 76, 8, 2);   // "H"

        // parade ground with marching squad (centre)
        r(ctx, 40, 64, 24, 24, '#6f6448'); ctx.fillStyle = '#c9a441'; for (let x = 42; x < 62; x += 4) ctx.fillRect(x, 86, 2, 1);
        for (let k = 0; k < 9; k++) { const x = 44 + (k % 3) * 6, y = 68 + Math.floor(k / 3) * 6; r(ctx, x, y, 3, 3, '#11161d'); r(ctx, x, y, 3, 2, '#566b50'); r(ctx, x + 1, y, 1, 1, '#c9a07a'); }
    });

    // ---- UI icons (16 x 16, ui-icons.js painter) ----
    const chev = (P, y, col, dk) => { P.g(['A......A', 'AA....AA', '.AA..AA.', '..AAAA..', '...AA...'], 4, y, { A: UI_PAL[col] }); P.r(7, y + 5, 2, 1, dk); };
    Object.assign(UI_ICON_DEFS, {
        b_trainingcenter: { cat: 'build', draw: P => {
            P.r(0, 14, 16, 2, 'S'); P.r(0, 5, 11, 9, 'O'); P.r(0, 5, 11, 1, 'o'); P.r(4, 10, 3, 4, 'x'); P.r(1, 8, 2, 1, 'y'); P.r(8, 8, 2, 1, 'y');
            P.r(12, 2, 1, 12, 'w'); P.r(13, 2, 3, 3, 'r');
            P.g(['..A..', '.AAA.', 'AA.AA'], 3, 0, { A: UI_PAL.y });
        } },
        trn_train: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 5); chev(P, 0, 'y', 'Y'); P.g(['A..A', 'AA.A', 'AAAA'], 12, 9, { A: UI_PAL.G }); } },
        trn_rank: { cat: 'train', draw: P => { chev(P, 1, 'y', 'Y'); chev(P, 6, 'y', 'Y'); chev(P, 11, 'g', 's'); } },
        trn_release: { cat: 'control', draw: P => {
            P.r(0, 2, 7, 12, 'O'); P.r(1, 3, 5, 10, 'x'); P.r(0, 2, 7, 1, 'o');
            P.g(UIP.helmet, 8, 1); P.g(['..G...', '..GG..', 'GGGGG.', '..GG..', '..G...'], 9, 10);
        } },
        trn_auto_on: { cat: 'control', draw: P => { chev(P, 2, 'y', 'Y'); P.g(['..G...', '..GG..', 'GGGGG.', '..GG..', '..G...'], 5, 10); } },
        trn_auto_off: { cat: 'control', draw: P => { chev(P, 2, 'g', 's'); P.r(4, 11, 8, 3, 'r'); P.r(4, 11, 8, 1, 'R'); } },
        trn_pause: { cat: 'control', draw: P => { chev(P, 0, 'y', 'Y'); P.r(4, 8, 3, 8, 'y'); P.r(9, 8, 3, 8, 'y'); } },
        trn_resume: { cat: 'control', draw: P => { chev(P, 0, 'y', 'Y'); P.g(['G....', 'GG...', 'GGG..', 'GGGG.', 'GGG..', 'GG...', 'G....'], 5, 8); } }
    });
}
