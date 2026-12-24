'use strict';
// owner request (V15 — Paratrooper Flare): generated pixel art. Called from the game constructor right before initSpritesFab().
//   item_paraflare  16 x 16   green smoke flare with a little white parachute
//   plane_c130      112 x 116 four-engined transport seen from above, nose to +X (render: renderParaDrops)
//   para_canopy     30 x 20   olive parachute canopy seen slightly from the front (the soldier hangs below it)
//   para_flat       26 x 16   a collapsed canopy lying on the ground
//   UI icon: paradrop

function initSpritesPara() {
    const { r, e } = HD;

    SpriteBank.item_paraflare = createPixelCanvas(16, 16, (ctx) => {
        r(ctx, 2, 14, 12, 1, 'rgba(0,0,0,0.35)');
        e(ctx, 8, 4, 6, 3.6, '#30363d'); e(ctx, 8, 4, 5, 2.8, '#e6edf3');             // canopy
        r(ctx, 6, 2, 1, 4, '#aeb8c2'); r(ctx, 9, 2, 1, 4, '#aeb8c2');
        r(ctx, 1, 5, 14, 3, 'rgba(0,0,0,0)');
        r(ctx, 4, 7, 1, 2, '#c9d1d9'); r(ctx, 11, 7, 1, 2, '#c9d1d9');                  // lines
        r(ctx, 5, 8, 1, 1, '#c9d1d9'); r(ctx, 10, 8, 1, 1, '#c9d1d9');
        r(ctx, 2, 9, 12, 5, '#0f3d1c'); r(ctx, 3, 10, 10, 3, '#2ea043'); r(ctx, 3, 10, 10, 1, '#7ee787');   // tube
        r(ctx, 5, 10, 1, 3, '#f0f6fc'); r(ctx, 8, 10, 1, 3, '#f0f6fc');                 // bands
        r(ctx, 12, 9, 3, 5, '#ff9f1c'); r(ctx, 13, 10, 1, 3, '#ffd166');                // striker cap
    });

    SpriteBank.plane_c130 = createPixelCanvas(112, 116, (ctx) => {
        const O = '#1b2220', D = '#3a443a', M = '#59665a', L = '#748272', cy = 58;
        const poly = (pts, col) => { ctx.fillStyle = col; ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill(); };
        // wings (straight, slightly tapered) and tailplane
        for (const s of [-1, 1]) {
            const y = (v) => cy + s * v;
            poly([[50, y(6)], [74, y(6)], [69, y(57)], [57, y(57)]], O);
            poly([[52, y(6)], [72, y(6)], [67, y(55)], [58, y(55)]], M);
            poly([[66, y(6)], [72, y(6)], [67, y(55)], [64, y(55)]], L);                // lit leading edge
            poly([[52, y(6)], [56, y(6)], [60, y(55)], [58, y(55)]], D);                // flaps
            poly([[5, y(3)], [19, y(3)], [16, y(23)], [8, y(23)]], O);
            poly([[7, y(3)], [17, y(3)], [14, y(21)], [9, y(21)]], M);
            // two engines per wing, blurred propeller discs
            for (const v of [20, 37]) {
                r(ctx, 58, y(v) - 3, 24, 7, O); r(ctx, 59, y(v) - 2, 22, 5, D); r(ctx, 61, y(v) - 1, 18, 1, L);
                r(ctx, 81, y(v) - 2, 3, 5, '#8b949e');
                r(ctx, 84, y(v) - 9, 2, 19, 'rgba(201, 209, 217, 0.45)');
            }
        }
        // fuselage
        poly([[4, cy - 2], [22, cy - 7], [88, cy - 8], [100, cy - 6], [107, cy], [100, cy + 6], [88, cy + 8], [22, cy + 7], [4, cy + 2]], O);
        poly([[6, cy - 1], [23, cy - 5], [88, cy - 6], [99, cy - 4], [105, cy], [99, cy + 4], [88, cy + 6], [23, cy + 5], [6, cy + 1]], M);
        r(ctx, 24, cy - 4, 66, 3, L); r(ctx, 24, cy + 3, 66, 2, D);
        r(ctx, 95, cy - 4, 3, 8, '#0d1117'); r(ctx, 96, cy - 3, 1, 6, '#79c0ff');       // cockpit glass
        r(ctx, 4, cy - 1, 18, 3, D); r(ctx, 6, cy, 14, 1, L);                           // fin from above
        r(ctx, 32, cy - 1, 1, 2, '#f85149'); r(ctx, 24, cy + 5, 6, 2, '#0d1117');       // beacon, open jump door
        for (let x = 34; x < 90; x += 12) r(ctx, x, cy - 5, 1, 11, 'rgba(0,0,0,0.18)');  // panel lines
    });

    SpriteBank.para_canopy = createPixelCanvas(30, 20, (ctx) => {
        for (let x = 0; x < 30; x++) {
            const u = (x + 0.5 - 15) / 15, h = Math.sqrt(Math.max(0, 1 - u * u));
            const top = Math.round(13 - 12 * h), seg = Math.floor(x / 5), hem = 14 - (x % 5 === 0 || x % 5 === 4 ? 0 : 1);
            if (hem <= top) continue;
            r(ctx, x, top, 1, hem - top, seg % 2 ? '#66734a' : '#7d8b5c');
            r(ctx, x, top, 1, 1, '#2b3320'); r(ctx, x, hem - 1, 1, 1, '#3f4a2c');
            if (x > 4 && x < 14 && top + 2 < hem) r(ctx, x, top + 1, 1, 2, '#9aa877');   // light from the upper left
        }
        r(ctx, 14, 1, 2, 1, '#0d1117');                                                  // vent
        for (const [x0, x1] of [[2, 12], [9, 14], [20, 15], [27, 17]]) for (let k = 0; k < 6; k++) r(ctx, Math.round(x0 + (x1 - x0) * k / 5), 14 + k, 1, 1, 'rgba(201, 209, 217, 0.75)');
    });

    SpriteBank.para_flat = createPixelCanvas(26, 16, (ctx) => {
        e(ctx, 13, 9, 12, 6, 'rgba(0,0,0,0.3)');
        e(ctx, 12, 8, 11, 6, '#2b3320'); e(ctx, 12, 8, 10, 5, '#66734a');
        e(ctx, 8, 6, 4, 2, '#8a986a'); e(ctx, 16, 9, 4, 2, '#7d8b5c');
        r(ctx, 5, 9, 9, 1, '#4c5836'); r(ctx, 11, 5, 8, 1, '#4c5836'); r(ctx, 12, 11, 7, 1, '#4c5836');
    });

    Object.assign(UI_ICON_DEFS, {
        paradrop: { cat: 'tactical', draw: P => {
            P.g(['....AAAA....', '..AABBBBAA..', '.ABBAABBAABA', 'AABBAABBAABB', 'A..A.AA.A..A'], 2, 0, { A: UI_PAL.w, B: UI_PAL.G });
            P.line(3, 5, 6, 9, 'g'); P.line(12, 5, 9, 9, 'g');
            P.r(6, 8, 4, 3, 'o'); P.r(6, 11, 4, 2, 'O'); P.r(6, 13, 1, 2, 'x'); P.r(9, 13, 1, 2, 'x');
        } }
    });
}
