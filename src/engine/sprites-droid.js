'use strict';
// owner request (V15 — droid patrol): generated pixel art. Called from the game constructor right after initSpritesPara().
//   bld_droidstation 64 x 64   assembly hall with a charging bay (north) and four charging pads
//   droid_body_1..3  32 x 32   the turning upper body (front = +X); legs are drawn by drawDroidArt (droid-patrol.js)
//   droid_gun_1..3   18 x 6    its rifle, slides back when it fires
//   droid_1..3       32 x 32   the whole droid (selection card, wreck source); icons for the building & its commands

function initSpritesDroid() {
    const { r, e, c, lt, dk, plate, seeded, fleck } = HD;
    const LV = [null,
        { base: '#6d7f63', trim: '#8fce7a', eye: '#7ee787', gun: '#2b3036' },
        { base: '#4f6b86', trim: '#79c0ff', eye: '#a5d6ff', gun: '#23292f' },
        { base: '#6b5747', trim: '#ffa657', eye: '#ff7b42', gun: '#1d2126' }];
    for (let v = 1; v <= 3; v++) {
        const P = LV[v];
        SpriteBank['droid_gun_' + v] = createPixelCanvas(18, 6, (ctx) => {
            r(ctx, 0, 0, 12, 6, '#0d1117'); r(ctx, 1, 1, 10, 4, P.gun); r(ctx, 1, 1, 10, 1, lt(P.gun, 0.35));
            r(ctx, 11, 1, 6, 4, '#0d1117'); r(ctx, 11, 2, 6, 2, '#6e7681'); r(ctx, 4, 4, 3, 1, P.trim);
        });
        SpriteBank['droid_body_' + v] = createPixelCanvas(32, 32, (ctx) => {
            const s = v === 1 ? 6 : (v === 2 ? 7 : 8);                      // half the shoulder width
            r(ctx, 11, 16 - s - 1, 9, s * 2 + 2, '#0d1117');               // shoulder bar
            r(ctx, 12, 16 - s, 7, s * 2, dk(P.base, 0.25)); r(ctx, 12, 16 - s, 7, 1, lt(P.base, 0.3));
            for (const y of [16 - s - 1, 16 + s - 3]) { r(ctx, 11, y, 9, 4, '#0d1117'); r(ctx, 12, y + 1, 7, 2, P.base); r(ctx, 12, y + 1, 7, 1, P.trim); }   // shoulder plates
            r(ctx, 7, 12, 6, 8, '#0d1117'); r(ctx, 8, 13, 4, 6, '#39424c'); r(ctx, 9, 14, 1, 4, P.eye);                                                         // power pack
            if (v === 3) { r(ctx, 5, 13, 3, 6, '#0d1117'); r(ctx, 6, 14, 1, 1, '#ff7b42'); r(ctx, 6, 17, 1, 1, '#ff7b42'); }                                    // exhausts
            const h = v === 3 ? 5 : 4;
            c(ctx, 17, 16, h + 1, '#0d1117'); c(ctx, 17, 16, h, P.base); c(ctx, 16, 15, h - 2, lt(P.base, 0.28));                                               // head
            r(ctx, 20, 13, 2, 6, '#0d1117'); r(ctx, 21, 14, 1, 4, P.eye); r(ctx, 21, 15, 1, 1, '#ffffff');                                                      // visor
            if (v >= 2) { r(ctx, 13, 9 - (v - 2), 1, 3, '#c9d1d9'); r(ctx, 13, 8 - (v - 2), 1, 1, '#f85149'); }                                                 // antenna
        });
        SpriteBank['droid_' + v] = createPixelCanvas(32, 32, (ctx) => { ctx.translate(16, 16); DeadzoneRTSGame.prototype.drawDroidArt.call(null, ctx, v, 0, 0, 0, 0); });
        // the wreck: the hull on its side, one arm and a leg beside it, a scorch mark
        SpriteBank.corpses['droid_' + v] = [0, 1, 2].map(p => createPixelCanvas(36, 36, (ctx) => {
            const rnd = seeded(900 + v * 10 + p);
            e(ctx, 18, 19, 13, 9, 'rgba(12,12,14,0.45)');
            ctx.save(); ctx.translate(18, 18); ctx.rotate(p * 2.1 + 0.4); ctx.globalAlpha = 0.9; ctx.drawImage(SpriteBank['droid_body_' + v], -16, -16);
            ctx.globalAlpha = 0.55; ctx.fillStyle = '#0d1117'; for (let k = 0; k < 26; k++) ctx.fillRect(Math.round(rnd() * 14 - 8), Math.round(rnd() * 14 - 7), 2, 1); ctx.restore();
            for (let k = 0; k < 5; k++) r(ctx, 5 + Math.floor(rnd() * 25), 6 + Math.floor(rnd() * 23), 3, 2, k % 2 ? '#59636e' : dk(P.base, 0.3));
        }));
    }
    SpriteBank.bld_droidstation = createPixelCanvas(64, 64, (ctx) => {
        const rnd = seeded(611);
        r(ctx, 1, 1, 62, 62, '#0d1117'); r(ctx, 3, 3, 58, 58, '#444c56'); fleck(ctx, 4, 4, 56, 56, '#525b66', 130, rnd); fleck(ctx, 4, 4, 56, 56, '#39414a', 130, rnd);
        r(ctx, 5, 6, 54, 28, 'rgba(0,0,0,0.4)'); plate(ctx, 4, 4, 54, 27, '#4d5f72', 0.2);                              // assembly hall
        r(ctx, 4, 16, 54, 2, '#36434f'); r(ctx, 4, 16, 54, 1, lt('#4d5f72', 0.3));
        ctx.fillStyle = '#41505f'; for (let x = 9; x < 56; x += 7) { ctx.fillRect(x, 6, 1, 10); ctx.fillRect(x, 19, 1, 9); }
        r(ctx, 8, 7, 12, 7, '#0d1117'); r(ctx, 9, 8, 10, 5, '#12324a'); r(ctx, 9, 8, 10, 1, '#79c0ff');                 // skylight
        r(ctx, 42, 7, 11, 7, '#0d1117'); r(ctx, 43, 8, 9, 5, '#30363d'); r(ctx, 45, 10, 5, 1, '#8b949e');              // vent
        c(ctx, 31, 11, 5, '#0d1117'); c(ctx, 31, 11, 4, '#8b949e'); c(ctx, 31, 11, 2, '#c9d1d9'); r(ctx, 31, 11, 1, 1, '#f85149');   // control dish
        r(ctx, 22, 27, 20, 7, '#0d1117'); r(ctx, 24, 28, 16, 5, '#1b2733'); for (let x = 24; x < 40; x += 4) r(ctx, x, 32, 2, 2, '#f2cc60');   // bay door
        for (const x of [6, 20, 34, 48]) {                                                                                 // charging pads
            r(ctx, x, 42, 11, 14, '#0d1117'); r(ctx, x + 1, 43, 9, 12, '#22303c'); r(ctx, x + 1, 43, 9, 1, '#4a6076'); r(ctx, x + 4, 46, 3, 6, '#1f6feb'); r(ctx, x + 5, 47, 1, 4, '#a5d6ff');
        }
        for (let x = 5; x < 60; x += 6) r(ctx, x, 58, 3, 2, '#f2cc60');
    });
    const U = UI_PAL;
    const bot = (P, x, y, col) => { P.r(x + 1, y, 6, 4, col); P.r(x + 2, y + 1, 4, 1, U.c); P.r(x, y + 5, 8, 4, col); P.r(x + 1, y + 9, 2, 2, U.g); P.r(x + 5, y + 9, 2, 2, U.g); };
    Object.assign(UI_ICON_DEFS, {
        b_droidstation: { cat: 'build', draw: P => { P.r(1, 2, 14, 4, U.g); P.r(1, 2, 14, 1, U.s); P.r(1, 6, 2, 8, U.g); P.r(13, 6, 2, 8, U.g); bot(P, 4, 6, U.B); } },
        t_droids: { cat: 'upgrade', draw: P => { bot(P, 4, 3, U.G); P.r(7, 1, 2, 2, U.y); P.r(1, 7, 2, 4, U.s); P.r(13, 7, 2, 4, U.s); } },
        droid_ctrl: { cat: 'train', draw: P => { bot(P, 1, 3, U.B); P.r(11, 3, 4, 2, U.y); P.r(11, 7, 4, 2, U.y); P.r(11, 11, 4, 2, U.y); } },
        droid_area: { cat: 'tactical', draw: P => { for (let i = 1; i < 15; i += 4) { P.r(i, 1, 2, 1, U.c); P.r(i, 14, 2, 1, U.c); P.r(1, i, 1, 2, U.c); P.r(14, i, 1, 2, U.c); } bot(P, 4, 3, U.B); } },
        droid_area_add: { cat: 'tactical', draw: P => { P.r(1, 5, 9, 1, U.c); P.r(1, 14, 9, 1, U.c); P.r(1, 5, 1, 10, U.c); P.r(9, 5, 1, 10, U.c); P.r(11, 1, 2, 6, U.G); P.r(9, 3, 6, 2, U.G); } },
        droid_halt: { cat: 'control', draw: P => { bot(P, 0, 3, U.g); P.r(10, 4, 2, 8, U.r); P.r(13, 4, 2, 8, U.r); } },
        droid_go: { cat: 'control', draw: P => { bot(P, 0, 3, U.B); P.r(10, 4, 2, 8, U.G); P.r(12, 5, 1, 6, U.G); P.r(13, 6, 1, 4, U.G); P.r(14, 7, 1, 2, U.G); } },
        droid_rebuild: { cat: 'train', draw: P => { bot(P, 1, 4, U.B); P.r(10, 2, 5, 3, U.y); P.r(12, 5, 1, 8, U.f); } },
        droid_find: { cat: 'tactical', draw: P => { bot(P, 4, 3, U.B); P.r(0, 0, 4, 1, U.y); P.r(0, 0, 1, 4, U.y); P.r(12, 0, 4, 1, U.y); P.r(15, 0, 1, 4, U.y); P.r(0, 15, 4, 1, U.y); P.r(0, 12, 1, 4, U.y); P.r(12, 15, 4, 1, U.y); P.r(15, 12, 1, 4, U.y); } }
    });
}
