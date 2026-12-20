'use strict';
// V15: generated pixel art for the V15 checklist. Called from the game constructor right before initSpritesFab().
//   bomb_mine      9 x 5   olive drop canister with a green band (a Mine Layer mine falling from the Bomber)
//   mine_planted   9 x 9   round anti-personnel mine half dug in (the status lamp is drawn live by renderMines)
//   UI icons: pl_mines (payload), protect (PROTECT UNIT)

function initSpritesV15() {
    const { r, e } = HD;

    SpriteBank.bomb_mine = createPixelCanvas(9, 5, (ctx) => {
        e(ctx, 4.5, 2.5, 4, 2, '#56602f');
        r(ctx, 2, 1, 5, 1, '#7a8648');                     // highlight
        r(ctx, 1, 3, 7, 1, '#3a4220');                     // shade
        r(ctx, 3, 1, 1, 3, '#7ee787');                     // green band
        r(ctx, 0, 1, 1, 1, '#8b949e'); r(ctx, 0, 3, 1, 1, '#8b949e');   // fins
    });

    SpriteBank.mine_planted = createPixelCanvas(9, 9, (ctx) => {
        e(ctx, 4.5, 5.2, 4.3, 3.2, 'rgba(40, 30, 18, 0.55)');   // disturbed earth
        e(ctx, 4.5, 4.5, 3.4, 3.2, '#2c3318');                  // casing outline
        e(ctx, 4.5, 4.3, 2.8, 2.6, '#55602e');                  // casing
        r(ctx, 3, 2, 3, 1, '#78844a');                          // rim highlight
        e(ctx, 4.5, 4.4, 1.4, 1.3, '#3a4220');                  // pressure plate
        r(ctx, 4, 4, 1, 1, '#1c2110');
    });

    Object.assign(UI_ICON_DEFS, {
        pl_mines: { cat: 'danger', draw: P => {
            // three mines in the ground, one with a blinking lamp
            const mine = ['.SSS.', 'SoooS', 'SoxoS', '.SSS.'];
            P.g(mine, 1, 9, { S: UI_PAL.O, o: UI_PAL.o, x: UI_PAL.x });
            P.g(mine, 10, 9, { S: UI_PAL.O, o: UI_PAL.o, x: UI_PAL.x });
            P.g(mine, 5, 3, { S: UI_PAL.O, o: UI_PAL.o, x: UI_PAL.r });
            P.r(0, 14, 16, 2, 'n');
            P.p(7, 1, 'r'); P.p(6, 2, 'y'); P.p(8, 2, 'y');
        } },
        protect: { cat: 'control', draw: P => {
            // a shield guarding a soldier: the VIP in the middle, a ring of guards around him
            P.shape(3, 1, 10, 14, (x, y) => x >= 0 && x < 10 && y >= 0 && (y < 7 ? true : Math.abs(x - 4.5) <= 4.5 - (y - 6) * 0.62), 'b', 'B');
            P.g(['.yy.', 'yyyy', '.yy.', 'yyyy', 'yyyy'], 6, 4);
            P.p(0, 7, 'g'); P.p(1, 3, 'g'); P.p(1, 11, 'g'); P.p(15, 7, 'g'); P.p(14, 3, 'g'); P.p(14, 11, 'g');
        } }
    });
}
