'use strict';
// Formation System Additions: generated pixel art for the ARMY COMMAND CENTER and its UI icons. Called from the game
// constructor right before initSpritesFab().
//   bld_armycmd    96 x 96  walled command compound: radar pad with a dish (north-west), war room with lit map tables,
//                           star emblem and double doors, lattice radio tower with guy wires (east), muster ground
//   armycmd_dish   26 x 26  the turning dish alone (building-idle.js repaints the pad and draws it rotating)
//   UI icons: b_armycmd, t_army1, army_cmd, army_restock, army_pause, army_deploy
const ARMYCMD_PAD = { x: 25, y: 26, r: 14 };   // centre of the radar pad in the 96 x 96 sprite

function drawArmyRadarPad(ctx) {
    const { c } = HD, P = ARMYCMD_PAD;
    c(ctx, P.x, P.y, P.r, '#11161d'); c(ctx, P.x, P.y, P.r - 1, '#4b545e'); c(ctx, P.x, P.y, P.r - 3, '#39424b');
    ctx.fillStyle = '#d29922'; for (let k = 0; k < 8; k++) ctx.fillRect(Math.round(P.x + Math.cos(k * Math.PI / 4) * 12) - 1, Math.round(P.y + Math.sin(k * Math.PI / 4) * 12) - 1, 2, 2);
    c(ctx, P.x, P.y, 4, '#1c2128');
}

function initSpritesArmy() {
    const { r, c, e, lt, plate, seeded, fleck } = HD;

    SpriteBank.armycmd_dish = createPixelCanvas(26, 26, (ctx) => {
        // seen from above, looking to +X: shallow bowl, ribs, feed horn on its struts, counterweight behind
        r(ctx, 3, 11, 6, 4, '#30363d'); r(ctx, 3, 11, 6, 1, '#6e7681');
        e(ctx, 11, 13, 7, 12, '#11161d'); e(ctx, 11, 13, 6, 11, '#7d8891');            // back of the bowl
        e(ctx, 14, 13, 5, 12, '#11161d'); e(ctx, 14, 13, 4, 11, '#f2f5f7');            // bright rim
        e(ctx, 14, 13, 3, 9.5, '#9aa5ae'); e(ctx, 13, 13, 1.6, 7, '#6b7680');          // hollow, shaded inside
        ctx.strokeStyle = '#c9d1d9'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(16, 4); ctx.lineTo(22, 13); ctx.lineTo(16, 22); ctx.stroke();
        r(ctx, 21, 11, 3, 4, '#f85149'); r(ctx, 21, 11, 3, 1, '#ff9b94');
    });

    SpriteBank.bld_armycmd = createPixelCanvas(96, 96, (ctx) => {
        const rnd = seeded(331);
        // ground slab with perimeter wall
        r(ctx, 1, 1, 94, 94, '#11161d'); r(ctx, 3, 3, 90, 90, '#3b4440'); fleck(ctx, 4, 4, 88, 88, '#46504b', 180, rnd); fleck(ctx, 4, 4, 88, 88, '#313936', 180, rnd);
        ctx.fillStyle = '#333b38'; for (let x = 18; x < 92; x += 15) ctx.fillRect(x, 4, 1, 88); for (let y = 18; y < 92; y += 15) ctx.fillRect(4, y, 88, 1);
        for (const [x, y, w, h] of [[2, 2, 92, 3], [2, 2, 3, 92], [91, 2, 3, 92], [2, 91, 34, 3], [60, 91, 34, 3]]) { r(ctx, x, y, w, h, '#78828b'); r(ctx, x, y, w > h ? w : 1, w > h ? 1 : h, '#a3adb5'); }
        for (const [x, y] of [[1, 1], [88, 1], [1, 88], [88, 88]]) { plate(ctx, x, y, 7, 7, '#68727b'); r(ctx, x + 2, y + 2, 3, 3, '#2b3238'); }   // corner posts
        for (const x of [33, 59]) { plate(ctx, x, 88, 5, 7, '#8b6a1c'); r(ctx, x + 1, 89, 3, 1, '#f2cc60'); }                               // gate posts

        // radar pad (north-west) with its cable duct to the war room
        r(ctx, 24, 38, 4, 10, '#1c2128'); r(ctx, 25, 38, 1, 10, '#545d68');
        drawArmyRadarPad(ctx);
        ctx.save(); ctx.translate(ARMYCMD_PAD.x, ARMYCMD_PAD.y); ctx.rotate(-0.6); ctx.drawImage(SpriteBank.armycmd_dish, -13, -13); ctx.restore();

        // main hall: stepped olive roof, raised war room with glowing map tables
        r(ctx, 11, 46, 56, 33, 'rgba(0,0,0,0.35)');
        plate(ctx, 9, 43, 56, 33, '#4d6148', 0.18);
        ctx.fillStyle = '#42543e'; for (let x = 13; x < 64; x += 5) ctx.fillRect(x, 45, 1, 29);
        r(ctx, 11, 45, 52, 1, lt('#4d6148', 0.3));
        plate(ctx, 38, 12, 24, 34, '#566b50', 0.18); r(ctx, 40, 14, 20, 1, lt('#566b50', 0.3));                                             // north wing
        plate(ctx, 41, 18, 18, 14, '#1c2530', 0.1); r(ctx, 43, 20, 14, 10, '#0f2a24'); r(ctx, 44, 21, 12, 8, '#1f6f4a');                    // skylight over the plotting table
        ctx.fillStyle = '#7ee787'; ctx.fillRect(45, 23, 3, 1); ctx.fillRect(49, 22, 1, 5); ctx.fillRect(52, 25, 3, 1); ctx.fillStyle = '#f85149'; ctx.fillRect(53, 22, 2, 2); ctx.fillStyle = '#d2ffd6'; ctx.fillRect(46, 27, 2, 1);
        for (const y of [35, 39]) { r(ctx, 42, y, 16, 2, '#2c3a2a'); r(ctx, 42, y, 16, 1, '#1c2a1c'); }                                      // louvres
        c(ctx, 52, 52, 4, '#1c2128'); c(ctx, 52, 52, 3, '#30363d');                                                                         // roof fan
        for (const [x, y] of [[13, 47], [13, 55]]) { plate(ctx, x, y, 8, 6, '#78828b'); r(ctx, x + 2, y + 2, 4, 1, '#30363d'); r(ctx, x + 2, y + 4, 4, 1, '#30363d'); }   // AC units
        // star emblem on the roof
        c(ctx, 36, 58, 9, '#26321f'); c(ctx, 36, 58, 8, '#344529');
        ctx.fillStyle = '#f2cc60'; ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, q = k % 2 ? 3 : 7; ctx[k ? 'lineTo' : 'moveTo'](36 + Math.cos(a) * q, 58 + Math.sin(a) * q); } ctx.closePath(); ctx.fill();
        // south front: windows and lit double doors
        r(ctx, 9, 70, 56, 9, '#1b221a'); r(ctx, 10, 71, 54, 7, '#39492f'); r(ctx, 10, 70, 54, 1, '#7ee787');
        ctx.fillStyle = '#ffd166'; for (const x of [13, 19, 25, 45, 51, 57]) ctx.fillRect(x, 73, 4, 3); ctx.fillStyle = '#fff3c4'; for (const x of [13, 25, 51]) ctx.fillRect(x, 73, 4, 1);
        r(ctx, 31, 71, 11, 8, '#0d1117'); r(ctx, 32, 72, 4, 7, '#8b949e'); r(ctx, 37, 72, 4, 7, '#8b949e'); r(ctx, 35, 75, 3, 1, '#f2cc60');

        // muster ground: lanes to the gate, flag pole, crates
        ctx.fillStyle = '#c9a441'; for (let y = 81; y < 92; y += 4) { ctx.fillRect(40, y, 1, 2); ctx.fillRect(56, y, 1, 2); }
        ctx.fillStyle = '#e6edf3'; for (let x = 43; x < 55; x += 4) for (let y = 83; y < 90; y += 4) ctx.fillRect(x, y, 1, 1);
        r(ctx, 10, 79, 1, 12, '#c9d1d9'); r(ctx, 11, 80, 7, 4, '#3fb950'); r(ctx, 11, 80, 7, 1, '#7ee787');
        for (const [x, y] of [[20, 83], [26, 84]]) { r(ctx, x, y, 5, 5, '#5a4228'); r(ctx, x + 1, y + 1, 3, 3, '#b59b6d'); }

        // radio tower (east): concrete footing, guy wires, tapering red / white lattice, antenna panels
        plate(ctx, 65, 60, 22, 14, '#78828b', 0.2); r(ctx, 68, 63, 16, 8, '#545d68');
        ctx.strokeStyle = 'rgba(201,209,217,0.45)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(75.5, 22); ctx.lineTo(89.5, 80); ctx.moveTo(75.5, 22); ctx.lineTo(66.5, 80); ctx.stroke();
        for (const [x, y] of [[88, 79], [65, 79]]) r(ctx, x, y, 3, 3, '#30363d');
        for (let y = 66; y > 10; y--) {
            const w = Math.round(2 + (y - 10) / 56 * 5), red = Math.floor((66 - y) / 8) % 2 === 0, col = red ? '#d8402f' : '#e6edf3', dk = red ? '#8e2419' : '#98a2ab';
            ctx.fillStyle = '#11161d'; ctx.fillRect(75 - w - 1, y, 1, 1); ctx.fillRect(75 + w, y, 1, 1);
            ctx.fillStyle = col; ctx.fillRect(75 - w, y, 2, 1); ctx.fillStyle = dk; ctx.fillRect(75 + w - 2, y, 2, 1);
            const k = (66 - y) % 8, p = Math.round((k / 7) * (w * 2 - 3));                     // cross bracing
            ctx.fillStyle = dk; ctx.fillRect(75 - w + 1 + p, y, 1, 1); ctx.fillRect(75 + w - 2 - p, y, 1, 1);
            if (k === 0) ctx.fillRect(75 - w, y, w * 2, 1);
        }
        for (const [x, y] of [[66, 24], [80, 24], [67, 36], [80, 36]]) { r(ctx, x, y, 4, 7, '#11161d'); r(ctx, x + 1, y + 1, 2, 5, '#e6edf3'); }        // antenna panels
        r(ctx, 70, 27, 11, 1, '#8b949e'); r(ctx, 70, 39, 11, 1, '#8b949e');
        c(ctx, 69, 49, 3, '#11161d'); c(ctx, 69, 49, 2, '#c9d1d9');                                                                        // microwave link
        r(ctx, 74, 3, 2, 8, '#8b949e'); r(ctx, 74, 7, 2, 2, '#982c1b');                                                                    // mast tip, aviation light
        plate(ctx, 78, 76, 10, 9, '#4b545e'); r(ctx, 80, 78, 6, 1, '#3fb950'); r(ctx, 80, 80, 6, 1, '#30363d'); r(ctx, 80, 82, 6, 1, '#30363d');   // radio hut
    });

    // ---- UI icons (16 x 16, ui-icons.js painter) ----
    const dots = (P, cells, col, dk) => cells.forEach(([x, y]) => { P.r(x, y, 2, 2, col); P.r(x, y + 2, 2, 1, dk); });
    const flag = (P, x, y) => { P.r(x, y, 1, 12, 'w'); P.r(x + 1, y, 5, 4, 'G'); P.r(x + 1, y + 3, 5, 1, 'E'); };
    Object.assign(UI_ICON_DEFS, {
        b_armycmd: { cat: 'build', draw: P => {
            P.r(0, 14, 16, 2, 'S'); P.r(0, 7, 10, 7, 'O'); P.r(0, 7, 10, 1, 'o'); P.r(3, 11, 4, 3, 'x'); P.r(1, 9, 2, 1, 'y'); P.r(7, 9, 2, 1, 'y');
            P.g(['ww...', '.www.', '..www', '...s.', '..sss'], 0, 2);                           // dish
            P.g(['..r..', '..w..', '..r..', '.r.r.', '.w.w.', '.rrr.', 'r...r', 'w...w', 'rrrrr', 'r...r', 'r...r', 'w...w'], 11, 2);   // tower
            P.p(13, 0, 'y');
        } },
        t_army1: { cat: 'upgrade', draw: P => {
            P.g(UIP.star, 3, 0, { A: UI_PAL.y });
            dots(P, [[0, 11], [4, 11], [8, 11], [12, 11]], 'o', 'O');
        } },
        army_cmd: { cat: 'tactical', draw: P => { flag(P, 7, 0); dots(P, [[1, 8], [1, 12], [4, 12], [10, 12], [13, 12], [13, 8], [10, 8]], 'o', 'O'); } },
        army_restock: { cat: 'support', draw: P => {
            dots(P, [[0, 2], [4, 2], [0, 7], [4, 7]], 'o', 'O'); dots(P, [[0, 12], [4, 12]], 's', 'S');
            P.r(11, 5, 3, 9, 'G'); P.r(8, 8, 8, 3, 'G'); P.r(8, 10, 8, 1, 'E');
        } },
        army_pause: { cat: 'control', draw: P => { dots(P, [[0, 2], [0, 7], [0, 12]], 'o', 'O'); P.r(6, 3, 3, 10, 'y'); P.r(12, 3, 3, 10, 'y'); } },
        army_deploy: { cat: 'tactical', draw: P => { dots(P, [[0, 2], [0, 7], [0, 12]], 'o', 'O'); P.g(['G....', 'GG...', 'GGG..', 'GGGG.', 'GGGGG', 'GGGG.', 'GGG..', 'GG...', 'G....'], 8, 3); } }
    });
}
