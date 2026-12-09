'use strict';
// V13 (bomber payload update): generated pixel art for the Bomber's four payloads and the bomber command icons.
// Called right after initSpritesHavoc() (game.js constructor).
//   • bomb bodies (facing +X, nose at +X — the renderer rotates them along their flight path like `bomb_body`):
//       bomb_body     the existing 500 lb general-purpose bomb (Update 10.1 art, untouched) = Default Bombs
//       bomb_napalm   finless aluminium fire-bomb canister with an orange band and filler cap
//       bomb_carpet   small olive 250 lb bomb with a yellow nose ring (carpet bombing sticks)
//       bomb_atomic   fat, dark olive strategic weapon with a box tail, yellow band and a radiation trefoil
//   • UI icons (ui-icons.js registry, 16 x 16 with automatic outline): payload types, altitude up / down, auto drop,
//     drop bomb, target location, payload management.

function initSpritesBomber() {
    const { r, e } = HD;

    SpriteBank.bomb_napalm = createPixelCanvas(13, 5, (ctx) => {
        e(ctx, 6.5, 2.5, 6, 2, '#9aa3ab');                 // canister
        r(ctx, 2, 1, 9, 1, '#c9d1d9');                     // highlight
        r(ctx, 1, 3, 11, 1, '#5d666f');                    // shade
        r(ctx, 5, 1, 2, 3, '#ff7b39'); r(ctx, 5, 1, 2, 1, '#ffb27a');   // orange band
        r(ctx, 9, 2, 1, 1, '#2d333b');                     // filler cap
        r(ctx, 0, 2, 1, 1, '#6e7681'); r(ctx, 12, 2, 1, 1, '#d0d7de');
    });
    SpriteBank.bomb_carpet = createPixelCanvas(8, 4, (ctx) => {
        e(ctx, 4, 2, 3.5, 1.5, '#4f5a3a');
        r(ctx, 2, 1, 4, 1, '#6e7a52');
        r(ctx, 6, 1, 1, 2, '#f2cc60');                     // nose ring
        r(ctx, 0, 0, 2, 1, '#8b949e'); r(ctx, 0, 3, 2, 1, '#8b949e');   // fins
    });
    SpriteBank.bomb_atomic = createPixelCanvas(20, 9, (ctx) => {
        e(ctx, 10.5, 4.5, 8.5, 3.6, '#3b4a2e');           // fat body
        r(ctx, 5, 2, 10, 1, '#5a6d44');                    // highlight
        r(ctx, 4, 6, 12, 1, '#26301d');                    // shade
        r(ctx, 0, 1, 4, 7, '#2a3138'); r(ctx, 1, 2, 2, 5, '#4b5661');   // box tail
        r(ctx, 12, 1, 2, 7, '#f0c419');                    // yellow band
        r(ctx, 7, 3, 3, 3, '#f0c419'); r(ctx, 8, 4, 1, 1, '#1c2128');   // trefoil
        r(ctx, 7, 3, 1, 1, '#1c2128'); r(ctx, 9, 3, 1, 1, '#1c2128'); r(ctx, 8, 5, 1, 1, '#f0c419');
        r(ctx, 18, 3, 2, 3, '#26301d');                    // nose
    });

    // ---- UI icons ----
    const gpBomb = ['....sss.', '.SSsggs.', 'SgggggsS', 'SgggggsS', '.SSsggs.', '....sss.'];
    Object.assign(UI_ICON_DEFS, {
        payload: { cat: 'air', draw: P => {
            P.r(0, 10, 16, 5, 'S'); P.r(1, 11, 14, 3, 's');                       // loading cart
            P.p(2, 15, 'x'); P.p(13, 15, 'x');
            P.g(gpBomb, 1, 3, { S: UI_PAL.S, s: UI_PAL.s, g: UI_PAL.O });
            P.g(gpBomb, 8, 3, { S: UI_PAL.S, s: UI_PAL.s, g: UI_PAL.O });
            P.r(6, 0, 4, 2, 'y');
        } },
        pl_standard: { cat: 'air', draw: P => {
            P.shape(2, 4, 11, 7, (x, y) => ((x - 5) / 5.4) ** 2 + ((y - 3) / 3.4) ** 2 <= 1, 'O', 'S');
            P.r(0, 3, 2, 2, 's'); P.r(0, 9, 2, 2, 's'); P.r(0, 6, 3, 2, 's');
            P.r(13, 6, 2, 2, 'y'); P.r(5, 5, 4, 1, 'o');
        } },
        pl_napalm: { cat: 'danger', draw: P => {
            P.shape(1, 2, 14, 6, (x, y) => ((x - 6.5) / 7) ** 2 + ((y - 2.5) / 3) ** 2 <= 1, 'g', 's');
            P.r(6, 2, 2, 6, 'F');
            P.r(1, 11, 14, 2, 'F'); P.p(3, 10, 'f'); P.p(6, 9, 'y'); P.p(9, 10, 'f'); P.p(12, 9, 'y');
            P.r(2, 13, 12, 2, 'R');
        } },
        pl_carpet: { cat: 'danger', draw: P => {
            const mini = ['.SS.', 'SooS', '.SS.'];
            for (let rr = 0; rr < 3; rr++) for (let cc = 0; cc < 3; cc++) P.g(mini, 1 + cc * 5, 1 + rr * 5, { S: UI_PAL.S, o: UI_PAL.O });
        } },
        pl_atomic: { cat: 'danger', draw: P => {
            P.disc(7.5, 7.5, 7.4, 'y', 'Y');
            P.disc(7.5, 7.5, 1.6, 'x');
            P.shape(0, 0, 16, 16, (x, y) => {
                const dx = x - 7.5, dy = y - 7.5, d = Math.hypot(dx, dy);
                if (d < 2.8 || d > 6.6) return false;
                const a = (Math.atan2(dy, dx) * 180 / Math.PI + 360 + 90) % 120;
                return a < 60;
            }, 'x');
        } },
        alt_up: { cat: 'air', draw: P => {
            P.g(UIP.jet, 0, 4, { g: UI_PAL.s, s: UI_PAL.S });
            P.g(UIP.arrowUp, 9, 0, { A: UI_PAL.G });
        } },
        alt_down: { cat: 'air', draw: P => {
            P.g(UIP.jet, 0, 0, { g: UI_PAL.s, s: UI_PAL.S });
            P.g(UIP.arrowUp.slice().reverse(), 9, 9, { A: UI_PAL.y });
        } },
        auto_drop_on: { cat: 'combat', draw: P => {
            P.g(gpBomb, 0, 0, { S: UI_PAL.S, s: UI_PAL.s, g: UI_PAL.O });
            P.g(gpBomb, 0, 7, { S: UI_PAL.S, s: UI_PAL.s, g: UI_PAL.O });
            P.disc(12, 11, 3.4, 'G', 'E'); P.p(11, 11, 'k'); P.p(12, 12, 'k'); P.p(13, 10, 'k');
        } },
        auto_drop_off: { cat: 'control', draw: P => {
            P.g(gpBomb, 0, 0, { S: UI_PAL.S, s: UI_PAL.s, g: UI_PAL.s });
            P.g(gpBomb, 0, 7, { S: UI_PAL.S, s: UI_PAL.s, g: UI_PAL.s });
            P.disc(12, 11, 3.4, 'r', 'R'); P.r(10, 11, 5, 1, 'w');
        } },
        drop_bomb: { cat: 'combat', draw: P => {
            P.g(UIP.jet.slice(0, 7), 0, 0, { g: UI_PAL.s, s: UI_PAL.S });
            P.shape(5, 8, 5, 7, (x, y) => ((x - 2) / 2.5) ** 2 + ((y - 3) / 3.5) ** 2 <= 1, 'O', 'S');
            P.p(7, 15, 'y');
        } },
        target_loc: { cat: 'tactical', draw: P => {
            P.ring(7.5, 7.5, 6.8, 'r', 1); P.ring(7.5, 7.5, 3.2, 'r', 1);
            P.r(7, 0, 2, 4, 'w'); P.r(7, 12, 2, 4, 'w'); P.r(0, 7, 4, 2, 'w'); P.r(12, 7, 4, 2, 'w');
            P.r(7, 7, 2, 2, 'y');
        } }
    });
}
