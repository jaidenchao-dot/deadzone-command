'use strict';
// owner request (V15 — supply economy, Uranium Core, resting in Barracks Housing, training programs): generated pixel art.
// Called from the game constructor right after initSpritesTraining().
//   bld_supplydepot / _t1 / _t2  64 x 64  fenced supply yard: olive crates & ammo pallets under camo netting, ration
//                                         stacks, a fuel-drum rack and a forklift (more stock per tier)
//   bld_supplyfactory            64 x 64  production hall with conveyor, packing line, a sawtooth roof, chimney and the
//                                         loading dock (south) where pallets come out
//   item_uranium_core            16 x 16  lead-lined cask with a green glowing core and a trefoil band
//   UI icons: b_supplydepot, b_supplyfactory, sup_batch_s / _m / _l, trn_prog_drill / _standard / _intensive, uranium
function initSpritesSupply() {
    const { r, c, lt, dk, plate, seeded, fleck } = HD;

    const crate = (ctx, x, y, w, h, col) => {
        r(ctx, x, y, w, h, dk(col, 0.45)); r(ctx, x + 1, y + 1, w - 2, h - 2, col);
        r(ctx, x + 1, y + 1, w - 2, 1, lt(col, 0.25)); r(ctx, x + 1, y + Math.floor(h / 2), w - 2, 1, dk(col, 0.25));
    };
    const yard = (ctx, tier) => {
        const rnd = seeded(733 + tier * 17);
        r(ctx, 1, 1, 62, 62, '#11161d'); r(ctx, 3, 3, 58, 58, '#4f5544'); fleck(ctx, 4, 4, 56, 56, '#5b6150', 140, rnd); fleck(ctx, 4, 4, 56, 56, '#42473a', 140, rnd);
        ctx.fillStyle = '#9aa4ae';
        for (let x = 3; x < 61; x += 3) { ctx.fillRect(x, 2, 1, 1); ctx.fillRect(x, 60, 1, 1); }
        for (let y = 3; y < 61; y += 3) { ctx.fillRect(2, y, 1, 1); ctx.fillRect(60, y, 1, 1); }
        for (const [x, y] of [[1, 1], [59, 1], [1, 59], [59, 59]]) r(ctx, x, y, 3, 3, '#545d68');
        r(ctx, 24, 59, 16, 4, '#3b4440'); r(ctx, 24, 59, 16, 1, '#f2cc60');                                       // gate (south)
        // concrete pad with yellow bay lines
        plate(ctx, 6, 6, 52, 48, '#6b6f68', 0.1); ctx.fillStyle = '#c9a441';
        for (const x of [6, 23, 40, 57]) ctx.fillRect(x, 6, 1, 48);
        // camo net over the main stack
        const netX = 8, netY = 8, netW = 30, netH = 22;
        crate(ctx, 10, 11, 9, 8, '#566b3a'); crate(ctx, 20, 11, 9, 8, '#566b3a'); crate(ctx, 30, 11, 7, 8, '#4d6233');
        crate(ctx, 10, 20, 9, 8, '#5f7440'); crate(ctx, 20, 20, 9, 8, '#4d6233');
        if (tier >= 1) crate(ctx, 30, 20, 7, 8, '#566b3a');
        ctx.fillStyle = 'rgba(52, 70, 38, 0.55)';
        for (let y = netY; y < netY + netH; y += 2) for (let x = netX + ((y / 2) % 2); x < netX + netW; x += 2) ctx.fillRect(x, y, 1, 1);
        ctx.fillStyle = '#f2cc60'; ctx.fillRect(13, 14, 3, 1); ctx.fillRect(23, 14, 3, 1); ctx.fillRect(13, 23, 3, 1);   // stencils
        // ammo pallets (east)
        for (let k = 0; k < 2 + tier; k++) {
            const x = 42 + (k % 2) * 8, y = 9 + Math.floor(k / 2) * 9;
            r(ctx, x, y + 6, 7, 1, '#8a6a3a');
            r(ctx, x, y, 7, 6, '#3d4a2e'); r(ctx, x, y, 7, 1, '#5a6b44'); r(ctx, x + 1, y + 2, 5, 1, '#d29922');
        }
        // rations (south-west): tan boxes
        for (let k = 0; k < 3 + tier; k++) crate(ctx, 9 + (k % 3) * 7, 34 + Math.floor(k / 3) * 7, 6, 6, '#b59a64');
        // fuel drum rack (south-east)
        for (let k = 0; k < 4 + tier * 2; k++) { const x = 44 + (k % 4) * 3.5, y = 38 + Math.floor(k / 4) * 5; c(ctx, Math.round(x), Math.round(y), 2, '#7d2a22'); r(ctx, Math.round(x) - 1, Math.round(y) - 1, 1, 1, '#c85a4a'); }
        // forklift
        r(ctx, 28, 44, 8, 6, '#d29922'); r(ctx, 29, 45, 4, 3, '#1b2027'); r(ctx, 36, 45, 1, 5, '#8b949e'); r(ctx, 37, 49, 3, 1, '#8b949e');
        c(ctx, 30, 50, 1, '#0d1117'); c(ctx, 35, 50, 1, '#0d1117');
        // tier marks on the gate post
        for (let k = 0; k < tier; k++) r(ctx, 42 + k * 3, 58, 2, 2, '#7ee787');
    };
    SpriteBank.bld_supplydepot = createPixelCanvas(64, 64, (ctx) => yard(ctx, 0));
    SpriteBank.bld_supplydepot_t1 = createPixelCanvas(64, 64, (ctx) => yard(ctx, 1));
    SpriteBank.bld_supplydepot_t2 = createPixelCanvas(64, 64, (ctx) => yard(ctx, 2));

    SpriteBank.bld_supplyfactory = createPixelCanvas(64, 64, (ctx) => {
        const rnd = seeded(911);
        r(ctx, 1, 1, 62, 62, '#11161d'); r(ctx, 3, 3, 58, 58, '#4a4f55'); fleck(ctx, 4, 4, 56, 56, '#565c63', 120, rnd);
        // production hall with a sawtooth roof
        r(ctx, 7, 8, 50, 34, 'rgba(0,0,0,0.35)');
        plate(ctx, 5, 6, 50, 32, '#5d6b4a', 0.14);
        for (let x = 5; x < 55; x += 10) { r(ctx, x, 6, 10, 3, lt('#5d6b4a', 0.25)); r(ctx, x, 9, 10, 1, '#2b3238'); r(ctx, x + 1, 7, 7, 1, '#8fd3e8'); }
        for (let y = 12; y < 37; y += 5) r(ctx, 5, y, 50, 1, dk('#5d6b4a', 0.2));
        // chimney with soot
        r(ctx, 47, 2, 6, 12, '#30363d'); r(ctx, 47, 2, 6, 2, '#6e7681'); r(ctx, 48, 3, 4, 1, '#0d1117');
        // conveyor out of the hall to the dock
        r(ctx, 14, 38, 30, 4, '#2b3238'); ctx.fillStyle = '#8b949e'; for (let x = 15; x < 44; x += 3) ctx.fillRect(x, 39, 1, 2);
        crate(ctx, 18, 36, 5, 5, '#566b3a'); crate(ctx, 28, 36, 5, 5, '#b59a64'); crate(ctx, 37, 36, 5, 5, '#566b3a');
        // loading dock + pallets
        plate(ctx, 8, 44, 48, 14, '#6b6f68', 0.1); ctx.fillStyle = '#f2cc60'; for (let x = 10; x < 54; x += 6) ctx.fillRect(x, 57, 3, 1);
        for (let k = 0; k < 4; k++) { const x = 11 + k * 11; r(ctx, x, 53, 8, 1, '#8a6a3a'); crate(ctx, x, 47, 8, 6, k % 2 ? '#b59a64' : '#566b3a'); }
        // big "S" supply sign over the doors
        r(ctx, 24, 26, 12, 9, '#1b2027'); ctx.fillStyle = '#f2cc60';
        ctx.fillRect(26, 27, 8, 1); ctx.fillRect(26, 27, 1, 3); ctx.fillRect(26, 30, 8, 1); ctx.fillRect(33, 30, 1, 3); ctx.fillRect(26, 33, 8, 1);
        r(ctx, 9, 28, 10, 8, '#0d1117'); r(ctx, 10, 29, 8, 1, '#ffd166');                                         // rolling door
        r(ctx, 41, 28, 10, 8, '#0d1117'); r(ctx, 42, 29, 8, 1, '#ffd166');
    });

    // ---- the Uranium Core (special item, 16x16): lead cask, green glowing core, yellow trefoil band ----
    SpriteBank.item_uranium_core = createPixelCanvas(16, 16, (ctx) => {
        r(ctx, 2, 14, 12, 2, 'rgba(0,0,0,0.4)');
        r(ctx, 3, 1, 10, 14, '#0d1117'); r(ctx, 4, 2, 8, 12, '#4b545e'); r(ctx, 4, 2, 2, 12, '#6e7681'); r(ctx, 11, 2, 1, 12, '#30363d');
        r(ctx, 3, 3, 10, 1, '#0d1117'); r(ctx, 3, 12, 10, 1, '#0d1117');                         // bands
        r(ctx, 5, 5, 6, 6, '#0d1117'); r(ctx, 6, 6, 4, 4, '#2ea043'); r(ctx, 6, 6, 4, 1, '#7ee787'); r(ctx, 7, 7, 2, 2, '#d2ffd8');   // window onto the core
        r(ctx, 4, 13, 8, 1, '#f2cc60'); r(ctx, 5, 13, 1, 1, '#0d1117'); r(ctx, 8, 13, 1, 1, '#0d1117'); r(ctx, 10, 13, 1, 1, '#0d1117');   // hazard band
        r(ctx, 6, 0, 4, 1, '#8b949e');                                                                // lifting lug
    });

    // ---- UI icons ----
    const tref = ['..A..A..', '.AAA.AAA', '.AAA.AAA', '...BB...', '...BB...', '...AA...', '..AAAA..', '..AAAA..'];
    Object.assign(UI_ICON_DEFS, {
        b_supplydepot: { cat: 'build', draw: P => {
            P.r(0, 14, 16, 2, 'S');
            P.g(UIP.crate, 0, 4); P.g(UIP.crate, 6, 1);
            P.r(11, 10, 5, 4, 'O'); P.r(11, 10, 5, 1, 'o'); P.r(12, 12, 3, 1, 'y');
        } },
        b_supplyfactory: { cat: 'build', draw: P => {
            P.r(0, 14, 16, 2, 'S'); P.r(0, 6, 13, 8, 'O'); P.r(0, 6, 13, 1, 'o');
            P.g(['A...A...A...', 'AA..AA..AA..', 'AAA.AAA.AAA.'], 0, 3, { A: UI_PAL.o });
            P.r(13, 1, 3, 13, 's'); P.r(13, 1, 3, 1, 'g');
            P.r(4, 9, 5, 5, 'x'); P.r(5, 10, 3, 1, 'y');
        } },
        sup_batch_s: { cat: 'build', draw: P => { P.g(UIP.crate, 3, 5); P.r(12, 1, 3, 3, 'y'); } },
        sup_batch_m: { cat: 'build', draw: P => { P.g(UIP.crate, 0, 6); P.g(UIP.crate, 6, 3); P.r(13, 0, 3, 3, 'y'); P.r(13, 4, 3, 3, 'y'); } },
        sup_batch_l: { cat: 'build', draw: P => { P.g(UIP.crate, 0, 6); P.g(UIP.crate, 6, 6); P.g(UIP.crate, 3, 0); P.r(14, 0, 2, 2, 'y'); P.r(14, 3, 2, 2, 'y'); P.r(14, 6, 2, 2, 'y'); } },
        trn_prog_drill: { cat: 'train', draw: P => { P.g(UIP.troop, 3, 5); P.r(0, 0, 16, 3, 'T'); P.r(2, 1, 3, 1, 'y'); } },
        trn_prog_standard: { cat: 'train', draw: P => { P.g(UIP.troop, 3, 5); P.r(0, 0, 16, 3, 'O'); P.r(2, 1, 3, 1, 'y'); P.r(7, 1, 3, 1, 'y'); } },
        trn_prog_intensive: { cat: 'train', draw: P => { P.g(UIP.troop, 3, 5); P.r(0, 0, 16, 3, 'R'); P.r(2, 1, 3, 1, 'y'); P.r(7, 1, 3, 1, 'y'); P.r(12, 1, 3, 1, 'y'); } },
        uranium: { cat: 'danger', draw: P => { P.r(2, 2, 12, 12, 'x'); P.g(tref, 4, 4, { A: UI_PAL.y, B: UI_PAL.G }); } }
    });
}
