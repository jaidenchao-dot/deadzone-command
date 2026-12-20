'use strict';
// V14: generated pixel art for the railway — track pieces per connection mask (straights, curves, junctions,
// crossings, dead ends with buffer stops), station platforms, the Station Manager, train gates, signals, the
// locomotive and the three module cars (all facing +X like vehicles), portraits (bld_<type>) and the UI icons.
// Called from the game.js constructor right after initSpritesStorage().

const RAIL_SPR = { track: {}, ghost: {} };

function railDrawTrack(ctx, m, axis0) {
    const T = 32, h = 16;
    const DC = [0, 1, 0, -1], DR = [-1, 0, 1, 0];
    const bits = [0, 1, 2, 3].filter(s => m & (1 << s));
    const segs = [];
    const has = (s) => !!(m & (1 << s));
    if (m === 0) segs.push(axis0 === 'v' ? ['s', 0, 2] : ['s', 3, 1]);
    else if (bits.length === 1) segs.push(['d', bits[0]]);
    else if (bits.length === 4) { segs.push(['s', 0, 2]); segs.push(['s', 3, 1]); }
    else if (bits.length === 2) {
        if (has(0) && has(2)) segs.push(['s', 0, 2]);
        else if (has(1) && has(3)) segs.push(['s', 3, 1]);
        else segs.push(['c', bits[0], bits[1]]);
    } else {
        // T junction: the straight between the two opposite sides, curves from the stem into both
        const miss = [0, 1, 2, 3].find(s => !has(s)), stem = (miss + 2) & 3;
        segs.push(['s', (stem + 1) & 3, (stem + 3) & 3]);
        segs.push(['c', stem, (stem + 1) & 3]);
        segs.push(['c', stem, (stem + 3) & 3]);
    }
    const tie = '#5a4128', tieD = '#3b2a18', rail = '#9aa4ad', railD = '#4d555d', ballast = '#3a3733', ballastL = '#4a4640';
    // ballast
    ctx.lineCap = 'butt';
    for (const sg of segs) {
        ctx.strokeStyle = ballast; ctx.lineWidth = 18; ctx.beginPath();
        if (sg[0] === 's') { ctx.moveTo(h + DC[sg[1]] * h, h + DR[sg[1]] * h); ctx.lineTo(h + DC[sg[2]] * h, h + DR[sg[2]] * h); }
        else if (sg[0] === 'd') { ctx.moveTo(h + DC[sg[1]] * h, h + DR[sg[1]] * h); ctx.lineTo(h - DC[sg[1]] * 4, h - DR[sg[1]] * 4); }
        else { const ox = h + (DC[sg[1]] + DC[sg[2]]) * h, oy = h + (DR[sg[1]] + DR[sg[2]]) * h; ctx.arc(ox, oy, h, 0, Math.PI * 2); }
        if (sg[0] === 'c') { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, T, T); ctx.clip(); const ox = h + (DC[sg[1]] + DC[sg[2]]) * h, oy = h + (DR[sg[1]] + DR[sg[2]]) * h; ctx.beginPath(); ctx.arc(ox, oy, h, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
        else ctx.stroke();
    }
    // ballast speckle
    let sd = m * 31 + 7;
    const rnd = () => { sd = (sd * 9301 + 49297) % 233280; return sd / 233280; };
    const img = ctx.getImageData(0, 0, T, T);
    for (let i = 0; i < 70; i++) { const x = Math.floor(rnd() * T), y = Math.floor(rnd() * T), p = (y * T + x) * 4; if (img.data[p + 3] > 200) { img.data[p] = 0x4a + (i % 3) * 8; img.data[p + 1] = 0x46 + (i % 3) * 8; img.data[p + 2] = 0x40 + (i % 3) * 8; } }
    ctx.putImageData(img, 0, 0);
    // ties
    const tieAt = (x, y, ang) => { ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = tieD; ctx.fillRect(-11, -1.5, 22, 3); ctx.fillStyle = tie; ctx.fillRect(-11, -1.5, 22, 2); ctx.restore(); };
    for (const sg of segs) {
        if (sg[0] === 's' || sg[0] === 'd') {
            const a = sg[1], b = sg[0] === 's' ? sg[2] : -1;
            const x0 = h + DC[a] * h, y0 = h + DR[a] * h;
            const x1 = b >= 0 ? h + DC[b] * h : h, y1 = b >= 0 ? h + DR[b] * h : h;
            const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2;
            for (let d = 3; d < len; d += 6) tieAt(x0 + (x1 - x0) * d / len, y0 + (y1 - y0) * d / len, ang);
        } else {
            const ox = h + (DC[sg[1]] + DC[sg[2]]) * h, oy = h + (DR[sg[1]] + DR[sg[2]]) * h;
            const a0 = Math.atan2(h + DR[sg[1]] * h - oy, h + DC[sg[1]] * h - ox);
            let d = Math.atan2(h + DR[sg[2]] * h - oy, h + DC[sg[2]] * h - ox) - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
            for (let i = 0; i < 4; i++) { const th = a0 + d * (i + 0.5) / 4; tieAt(ox + Math.cos(th) * h, oy + Math.sin(th) * h, th); }
        }
    }
    // rails (shadow + steel)
    for (const pass of [[railD, 2.4, 0.6], [rail, 1.4, 0]]) {
        ctx.strokeStyle = pass[0]; ctx.lineWidth = pass[1];
        for (const sg of segs) {
            for (const off of [-6, 6]) {
                ctx.beginPath();
                if (sg[0] === 's' || sg[0] === 'd') {
                    const a = sg[1], b = sg[0] === 's' ? sg[2] : -1;
                    const nx = -DR[a], ny = DC[a];
                    const x0 = h + DC[a] * h + nx * off, y0 = h + DR[a] * h + ny * off + pass[2];
                    const x1 = (b >= 0 ? h + DC[b] * h : h - DC[a] * 3) + nx * off, y1 = (b >= 0 ? h + DR[b] * h : h - DR[a] * 3) + ny * off + pass[2];
                    ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
                } else {
                    const ox = h + (DC[sg[1]] + DC[sg[2]]) * h, oy = h + (DR[sg[1]] + DR[sg[2]]) * h;
                    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, T, T); ctx.clip(); ctx.beginPath();
                    ctx.arc(ox, oy + pass[2], h + off, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
                    continue;
                }
                ctx.stroke();
            }
        }
    }
    // buffer stop on a dead end
    for (const sg of segs) if (sg[0] === 'd') {
        const a = sg[1], cx = h - DC[a] * 4, cy = h - DR[a] * 4, horiz = DC[a] !== 0;
        ctx.fillStyle = '#1c1f24'; horiz ? ctx.fillRect(cx - 2, cy - 9, 4, 18) : ctx.fillRect(cx - 9, cy - 2, 18, 4);
        ctx.fillStyle = '#e44a30'; horiz ? ctx.fillRect(cx - 1, cy - 8, 2, 16) : ctx.fillRect(cx - 8, cy - 1, 16, 2);
        ctx.fillStyle = '#ece6d2'; for (let i = -6; i <= 4; i += 5) horiz ? ctx.fillRect(cx - 1, cy + i, 2, 2) : ctx.fillRect(cx + i, cy - 1, 2, 2);
    }
}
function railTrackSprite(m, axis0) {
    const key = m === 0 ? 'i' + (axis0 || 'h') : m;
    if (!RAIL_SPR.track[key]) RAIL_SPR.track[key] = createPixelCanvas(32, 32, (ctx) => railDrawTrack(ctx, m, axis0));
    return RAIL_SPR.track[key];
}

function initSpritesRail() {
    const { r, c, plate } = HD;
    // station platform piece (track + concrete platforms on both long sides), axis 'h'
    const platform = (ctx, ext) => {
        ctx.drawImage(railTrackSprite(10), 0, 0);
        for (const y of [0, 25]) {
            r(ctx, 0, y, 32, 7, '#6d6a63'); r(ctx, 0, y === 0 ? 6 : 25, 32, 1, '#d29922');
            ctx.fillStyle = '#5c5952'; for (let x = 0; x < 32; x += 8) ctx.fillRect(x, y, 1, 7);
            ctx.fillStyle = '#ece6d2'; for (let x = 2; x < 32; x += 6) ctx.fillRect(x, y === 0 ? 5 : 26, 3, 1);
        }
        if (!ext) { r(ctx, 13, 1, 6, 3, '#2d5ba0'); r(ctx, 14, 2, 4, 1, '#ece6d2'); }
    };
    RAIL_SPR.plat_h = createPixelCanvas(32, 32, (ctx) => platform(ctx, false));
    RAIL_SPR.plat_ext_h = createPixelCanvas(32, 32, (ctx) => platform(ctx, true));

    // cars: 32 x 22, facing +X (front = right)
    const bogies = (ctx) => { r(ctx, 3, 2, 6, 18, '#1c1f24'); r(ctx, 23, 2, 6, 18, '#1c1f24'); r(ctx, 4, 2, 1, 18, '#3a3f45'); r(ctx, 24, 2, 1, 18, '#3a3f45'); };
    const coupler = (ctx) => { r(ctx, 0, 10, 2, 2, '#30363d'); r(ctx, 30, 10, 2, 2, '#30363d'); };
    RAIL_SPR.locomotive = createPixelCanvas(32, 22, (ctx) => {
        bogies(ctx); coupler(ctx);
        plate(ctx, 2, 3, 28, 16, '#b0661c', 0.22);
        r(ctx, 4, 5, 15, 12, '#8a4f16'); ctx.fillStyle = '#6e3f12'; for (let x = 6; x < 19; x += 3) ctx.fillRect(x, 6, 1, 10);   // engine hood grilles
        c(ctx, 10, 11, 2.5, '#2b2620'); c(ctx, 10, 11, 1.5, '#4a4640');   // exhaust stack
        plate(ctx, 20, 4, 9, 14, '#d0812a', 0.25);                         // cab
        r(ctx, 26, 5, 2, 12, '#1c2530'); r(ctx, 26, 6, 1, 4, '#62d6e6');    // windscreen
        r(ctx, 21, 5, 4, 2, '#1c2530'); r(ctx, 21, 15, 4, 2, '#1c2530');
        r(ctx, 29, 6, 1, 2, '#fff2a8'); r(ctx, 29, 14, 1, 2, '#fff2a8');    // headlights
        ctx.fillStyle = '#f4bb35'; for (let y = 4; y < 18; y += 4) ctx.fillRect(2, y, 1, 2);   // hazard stripes at the rear
    });
    RAIL_SPR.car_res = createPixelCanvas(32, 22, (ctx) => {
        bogies(ctx); coupler(ctx);
        plate(ctx, 2, 3, 28, 16, '#4b535c', 0.22);
        r(ctx, 4, 5, 12, 12, '#2a2f36'); r(ctx, 5, 6, 10, 10, '#3a3f45');   // scrap hopper
        const cols = ['#8b949e', '#a1734a', '#6e7681', '#b0b8bf', '#7d5a3c'];
        for (let i = 0; i < 26; i++) r(ctx, 5 + (i * 7) % 10, 6 + (i * 5) % 10, 2, 1, cols[i % cols.length]);
        c(ctx, 23, 11, 6, '#22262b'); c(ctx, 23, 11, 5, '#3d454e'); c(ctx, 22, 10, 3, '#58616b');   // oil tank (top view)
        r(ctx, 22, 9, 2, 2, '#f0883e');
    });
    RAIL_SPR.car_unit = createPixelCanvas(32, 22, (ctx) => {
        bogies(ctx); coupler(ctx);
        plate(ctx, 2, 3, 28, 16, '#4f6136', 0.22);
        r(ctx, 3, 9, 26, 4, '#3d4b2a');                                       // roof walkway
        ctx.fillStyle = '#1c2530'; for (let x = 5; x < 28; x += 5) { ctx.fillRect(x, 4, 3, 2); ctx.fillRect(x, 16, 3, 2); }   // windows
        ctx.fillStyle = '#62d6e6'; for (let x = 5; x < 28; x += 5) { ctx.fillRect(x, 4, 1, 1); ctx.fillRect(x, 16, 1, 1); }
        r(ctx, 14, 10, 4, 2, '#ece6d2'); r(ctx, 15, 9, 2, 4, '#ece6d2');      // white cross marking
    });
    RAIL_SPR.car_ammo = createPixelCanvas(32, 22, (ctx) => {
        bogies(ctx); coupler(ctx);
        plate(ctx, 2, 3, 28, 16, '#5d5a2c', 0.22);
        ctx.fillStyle = '#4a4722'; for (let x = 4; x < 29; x += 4) ctx.fillRect(x, 4, 1, 14);   // ribs
        r(ctx, 11, 7, 10, 8, '#2b2a16'); r(ctx, 12, 8, 8, 6, '#f4bb35');
        r(ctx, 13, 9, 2, 4, '#2b2a16'); r(ctx, 17, 9, 2, 4, '#2b2a16');      // ammo crates marking
    });
    // V14 (track layer): self-propelled track-laying car — yellow work body, rear cab, stacked rails amidships, a
    // gantry crane at the front that lowers rail sections onto the next tile (the arm is animated by rail-layer.js)
    RAIL_SPR.tracklayer = createPixelCanvas(32, 22, (ctx) => {
        bogies(ctx);
        plate(ctx, 2, 3, 27, 16, '#c99216', 0.24);
        ctx.fillStyle = '#1c1f24'; for (let y = 3; y < 19; y += 4) ctx.fillRect(2, y, 2, 2);   // hazard stripes at the rear
        plate(ctx, 3, 5, 7, 12, '#a87810', 0.22);                                             // rear cab
        r(ctx, 4, 6, 2, 10, '#1c2530'); r(ctx, 4, 7, 1, 3, '#62d6e6');
        r(ctx, 7, 4, 2, 2, '#ff9b42'); r(ctx, 7, 16, 2, 2, '#ff9b42');                        // beacons
        // stacked rails + sleepers amidships
        r(ctx, 11, 5, 11, 12, '#3a3f45');
        ctx.fillStyle = '#6b4b2a'; for (let x = 12; x < 22; x += 3) ctx.fillRect(x, 6, 2, 10);
        ctx.fillStyle = '#b8c0c8'; ctx.fillRect(11, 7, 11, 1); ctx.fillRect(11, 14, 11, 1);
        ctx.fillStyle = '#8b949e'; ctx.fillRect(11, 9, 11, 1); ctx.fillRect(11, 12, 11, 1);
        // front gantry crane (two legs + beam)
        r(ctx, 23, 3, 2, 16, '#30363d'); r(ctx, 27, 3, 2, 16, '#30363d');
        r(ctx, 23, 3, 8, 2, '#484f58'); r(ctx, 23, 17, 8, 2, '#484f58');
        r(ctx, 29, 6, 2, 10, '#f4bb35'); r(ctx, 30, 10, 2, 2, '#1c1f24');
        r(ctx, 31, 6, 1, 2, '#fff2a8'); r(ctx, 31, 14, 1, 2, '#fff2a8');                      // work lights
    });
    // portraits / blueprint art (bld_<type>) and car aliases for the selection card
    const wrap = (spr, w, h) => createPixelCanvas(w, h, (ctx) => { ctx.drawImage(spr, Math.floor((w - spr.width) / 2), Math.floor((h - spr.height) / 2)); });
    SpriteBank.bld_rail = railTrackSprite(10);
    SpriteBank.bld_station = createPixelCanvas(96, 32, (ctx) => { ctx.drawImage(RAIL_SPR.plat_h, 0, 0); ctx.drawImage(RAIL_SPR.plat_h, 32, 0); ctx.drawImage(RAIL_SPR.plat_h, 64, 0); });
    SpriteBank.bld_station_ext = RAIL_SPR.plat_ext_h;
    for (const k of ['locomotive', 'car_res', 'car_unit', 'car_ammo', 'tracklayer']) { SpriteBank['bld_' + k] = wrap(RAIL_SPR[k], 32, 32); SpriteBank[k] = SpriteBank['bld_' + k]; }   // V14 (track layer): + tracklayer
    // the original 2x2 Station Manager — still drawn for managers built before it became 2x1 (old saves)
    SpriteBank.bld_stationmgr_2x2 = createPixelCanvas(64, 64, (ctx) => {
        r(ctx, 2, 2, 60, 60, '#14191f'); r(ctx, 4, 4, 56, 56, '#3b3f44');
        plate(ctx, 8, 8, 34, 28, '#5b6470', 0.2);                             // operations block
        r(ctx, 11, 12, 28, 6, '#1c2530'); ctx.fillStyle = '#62d6e6'; for (let x = 12; x < 38; x += 5) ctx.fillRect(x, 13, 3, 2);
        r(ctx, 11, 22, 12, 10, '#2d333b'); r(ctx, 13, 24, 8, 1, '#f4bb35');
        r(ctx, 27, 22, 12, 10, '#2d333b'); r(ctx, 29, 26, 8, 2, '#3fb950');
        plate(ctx, 46, 8, 12, 12, '#6e7681', 0.2); c(ctx, 52, 14, 3, '#30363d'); r(ctx, 51, 6, 2, 3, '#8b949e');   // radio mast base
        r(ctx, 8, 40, 50, 18, '#2a2e33'); ctx.fillStyle = '#4b545e'; for (let x = 10; x < 56; x += 6) ctx.fillRect(x, 42, 4, 14);   // loading dock bays
        ctx.fillStyle = '#d29922'; for (let x = 8; x < 58; x += 4) ctx.fillRect(x, 57, 2, 2);
        r(ctx, 44, 24, 14, 12, '#3d2f22'); r(ctx, 45, 25, 12, 10, '#5a4632'); r(ctx, 45, 29, 12, 1, '#3d2f22');   // crates
    });
    // owner request (after the Formation System Revamp): the Station Manager is a 2x1 building — 64x32, its long side
    // along the platform (drawn turned 90 degrees beside a north-south platform). Same parts as the 2x2 art, packed.
    SpriteBank.bld_stationmgr_h = createPixelCanvas(64, 32, (ctx) => {
        r(ctx, 1, 1, 62, 30, '#14191f'); r(ctx, 2, 2, 60, 28, '#3b3f44');
        plate(ctx, 4, 4, 26, 15, '#5b6470', 0.2);                             // operations block
        r(ctx, 6, 6, 22, 4, '#1c2530'); ctx.fillStyle = '#62d6e6'; for (let x = 7; x < 27; x += 5) ctx.fillRect(x, 7, 3, 2);
        r(ctx, 6, 12, 9, 6, '#2d333b'); r(ctx, 7, 14, 7, 1, '#f4bb35');
        r(ctx, 18, 12, 10, 6, '#2d333b'); r(ctx, 19, 14, 8, 2, '#3fb950');
        plate(ctx, 33, 4, 10, 10, '#6e7681', 0.2); c(ctx, 38, 9, 3, '#30363d'); r(ctx, 37, 2, 2, 3, '#8b949e');   // radio mast base
        r(ctx, 46, 4, 13, 10, '#3d2f22'); r(ctx, 47, 5, 11, 8, '#5a4632'); r(ctx, 47, 8, 11, 1, '#3d2f22');       // crates
        r(ctx, 4, 21, 55, 7, '#2a2e33'); ctx.fillStyle = '#4b545e'; for (let x = 33; x < 58; x += 5) ctx.fillRect(x, 16, 3, 11);   // loading dock bays
        ctx.fillStyle = '#4b545e'; for (let x = 6; x < 30; x += 5) ctx.fillRect(x, 22, 3, 5);
        ctx.fillStyle = '#d29922'; for (let x = 2; x < 62; x += 4) ctx.fillRect(x, 28, 2, 2);                     // hazard edge (platform side)
    });
    SpriteBank.bld_stationmgr = wrap(SpriteBank.bld_stationmgr_h, 64, 64);   // portrait / card
    // train gate (rotation 0 = track N-S; leaves slide apart) — drawn live by drawTrainGate, this is the portrait
    SpriteBank.bld_traingate = createPixelCanvas(32, 32, (ctx) => { ctx.save(); ctx.translate(16, 16); ctx.rotate(Math.PI / 2); ctx.drawImage(railTrackSprite(10), -16, -16); ctx.restore(); r(ctx, 0, 2, 7, 28, '#484f58'); r(ctx, 25, 2, 7, 28, '#484f58'); r(ctx, 7, 12, 18, 8, '#2d333b'); r(ctx, 7, 14, 18, 3, '#d29922'); });
    const sigPortrait = (chain) => createPixelCanvas(32, 32, (ctx) => { ctx.drawImage(railTrackSprite(10), 0, 0); r(ctx, 13, 2, 6, 12, '#1c1f24'); c(ctx, 16, 5, 2, chain ? '#62d6e6' : '#3fb950'); c(ctx, 16, 10, 2, '#e44a30'); r(ctx, 15, 14, 2, 4, '#30363d'); });
    SpriteBank.bld_rail_signal = sigPortrait(false);
    SpriteBank.bld_chain_signal = sigPortrait(true);

    // ---- UI icons --------------------------------------------------------------------------------------------
    const trackIcon = (P, y) => { P.r(0, y, 16, 1, 'S'); P.r(0, y + 5, 16, 1, 'S'); for (let x = 1; x < 16; x += 3) P.r(x, y - 1, 1, 8, 'n'); P.r(0, y, 16, 1, 'g'); P.r(0, y + 5, 16, 1, 'g'); };
    const car = (P, x, y, col, w = 10) => { P.r(x, y, w, 5, col); P.r(x, y + 5, w, 1, 'S'); P.p(x + 1, y + 6, 'k'); P.p(x + w - 2, y + 6, 'k'); };
    Object.assign(UI_ICON_DEFS, {
        railroads: { cat: 'build', draw: P => { trackIcon(P, 10); car(P, 1, 3, 'h', 9); P.r(10, 2, 4, 6, 'y'); P.r(11, 3, 2, 2, 'c'); } },
        b_rail: { cat: 'build', draw: P => { for (let y = 1; y < 16; y += 3) P.r(2, y, 12, 1, 'n'); P.r(4, 0, 1, 16, 'g'); P.r(11, 0, 1, 16, 'g'); } },
        b_station: { cat: 'build', draw: P => { trackIcon(P, 6); P.r(0, 1, 16, 3, 'W'); P.r(0, 13, 16, 3, 'W'); P.r(0, 3, 16, 1, 'y'); P.r(6, 0, 4, 2, 'b'); } },
        b_station_ext: { cat: 'build', draw: P => { trackIcon(P, 6); P.r(0, 1, 10, 3, 'W'); P.r(0, 13, 10, 3, 'W'); P.r(11, 1, 5, 3, 'G'); P.r(11, 13, 5, 3, 'G'); P.r(12, 0, 1, 5, 'k'); } },
        b_stationmgr: { cat: 'build', draw: P => { P.r(1, 4, 10, 10, 's'); P.r(2, 5, 8, 3, 'c'); P.r(3, 10, 3, 4, 'k'); P.r(12, 1, 1, 13, 'g'); P.r(11, 1, 3, 1, 'r'); P.r(0, 14, 16, 2, 'S'); } },
        b_traingate: { cat: 'build', draw: P => { for (let y = 1; y < 16; y += 3) P.r(4, y, 8, 1, 'n'); P.r(0, 0, 3, 16, 's'); P.r(13, 0, 3, 16, 's'); P.r(3, 6, 10, 4, 'y'); P.r(5, 6, 2, 4, 'k'); P.r(9, 6, 2, 4, 'k'); } },
        b_rail_signal: { cat: 'build', draw: P => { P.r(6, 0, 5, 11, 'k'); P.disc(8.5, 3, 1.6, 'G', 'E'); P.disc(8.5, 7.5, 1.6, 'r', 'R'); P.r(8, 11, 1, 4, 's'); P.r(4, 15, 9, 1, 'S'); } },
        b_chain_signal: { cat: 'build', draw: P => { P.r(6, 0, 5, 11, 'k'); P.disc(8.5, 3, 1.6, 'c', 'C'); P.disc(8.5, 7.5, 1.6, 'r', 'R'); P.r(8, 11, 1, 4, 's'); P.r(1, 13, 3, 2, 'g'); P.r(4, 15, 9, 1, 'S'); P.r(13, 13, 3, 2, 'g'); } },
        b_locomotive: { cat: 'build', draw: P => { car(P, 0, 6, 'h', 11); P.r(11, 4, 5, 7, 'y'); P.r(13, 5, 2, 2, 'c'); P.r(3, 4, 2, 2, 'k'); } },
        b_car_res: { cat: 'build', draw: P => { car(P, 1, 6, 's', 14); P.r(2, 4, 6, 2, 'h'); P.r(3, 3, 3, 1, 'g'); P.disc(11.5, 6, 2.5, 'S', 'k'); P.p(11, 5, 'f'); } },
        b_car_unit: { cat: 'build', draw: P => { car(P, 1, 6, 'O', 14); for (let x = 2; x < 14; x += 3) P.r(x, 7, 2, 1, 'c'); P.r(7, 2, 2, 3, 'w'); P.r(6, 3, 4, 1, 'w'); } },
        b_car_ammo: { cat: 'build', draw: P => { car(P, 1, 6, 'T', 14); P.r(5, 7, 6, 3, 'y'); P.r(6, 8, 1, 1, 'k'); P.r(9, 8, 1, 1, 'k'); P.r(7, 2, 2, 4, 'y'); P.p(7, 1, 'r'); } },
        rail_schedule: { cat: 'vehicle', draw: P => { P.r(2, 1, 12, 14, 'w'); P.r(2, 1, 12, 2, 'b'); for (let y = 5; y < 14; y += 3) { P.disc(4.5, y + 0.5, 1, 'G', 'E'); P.r(7, y, 6, 1, 'S'); } } },
        rail_start: { cat: 'vehicle', draw: P => { trackIcon(P, 11); for (let i = 0; i < 5; i++) P.r(4 + i, 1 + i, 1, 9 - 2 * i, 'G'); } },
        rail_pause: { cat: 'vehicle', draw: P => { trackIcon(P, 11); P.r(4, 1, 3, 8, 'y'); P.r(9, 1, 3, 8, 'y'); } },
        rail_send: { cat: 'vehicle', draw: P => { trackIcon(P, 11); P.r(1, 3, 9, 3, 'y'); P.line(9, 1, 12, 4, 'y'); P.line(12, 4, 9, 7, 'y'); P.r(13, 0, 3, 9, 'b'); } },
        rail_depart: { cat: 'vehicle', draw: P => { trackIcon(P, 11); car(P, 2, 2, 'h', 9); P.line(12, 2, 15, 4, 'G'); P.line(15, 4, 12, 6, 'G'); } },
        rail_network: { cat: 'system', draw: P => { P.line(2, 3, 13, 3, 'g'); P.line(2, 3, 2, 13, 'g'); P.line(2, 13, 13, 13, 'g'); P.line(13, 3, 13, 13, 'g'); P.line(2, 8, 13, 8, 'g'); P.disc(2, 3, 1.5, 'b', 'B'); P.disc(13, 13, 1.5, 'b', 'B'); P.disc(8, 8, 1.5, 'y', 'Y'); P.disc(13, 3, 1.5, 'r', 'R'); } },
        rail_rename: { cat: 'system', draw: P => { P.r(1, 5, 14, 7, 'w'); P.r(1, 11, 14, 1, 'S'); P.r(3, 7, 7, 1, 'S'); P.r(3, 9, 5, 1, 'S'); P.line(10, 2, 14, 6, 'y'); P.p(9, 1, 'r'); } },
        rail_unload: { cat: 'vehicle', draw: P => { car(P, 1, 2, 'O', 14); P.r(7, 9, 2, 5, 'G'); P.line(5, 12, 8, 15, 'G'); P.line(10, 12, 8, 15, 'G'); } },
        rail_dir: { cat: 'control', draw: P => { trackIcon(P, 10); P.r(2, 3, 9, 3, 'G'); P.line(10, 1, 13, 4, 'G'); P.line(13, 4, 10, 7, 'G'); } },
        rail_config: { cat: 'support', draw: P => { P.disc(8, 8, 6, 's', 'S'); P.disc(8, 8, 2.5, 'k', 'k'); for (const [x, y] of [[7, 0], [7, 14], [0, 7], [14, 7]]) P.r(x, y, 2, 2, 's'); } },
        rail_back: { cat: 'control', draw: P => { P.r(5, 6, 10, 4, 'w'); P.line(1, 8, 6, 3, 'w'); P.line(1, 8, 6, 13, 'w'); P.line(2, 8, 6, 4, 'w'); P.line(2, 8, 6, 12, 'w'); } },
        // V14 (track layer): the Track Layer Train, LAY RAILROAD, rail resupply and its auto-resupply switch, the Chinook rail mode
        b_tracklayer: { cat: 'build', draw: P => { car(P, 0, 7, 'y', 12); P.r(1, 8, 3, 3, 'k'); P.r(5, 5, 6, 2, 'g'); P.r(5, 4, 6, 1, 'w'); P.r(12, 3, 1, 9, 's'); P.r(15, 3, 1, 9, 's'); P.r(12, 3, 4, 1, 'S'); P.p(14, 4, 'y'); } },
        lay_rail: { cat: 'build', draw: P => { trackIcon(P, 10); P.r(2, 1, 12, 2, 'g'); P.r(2, 1, 12, 1, 'w'); P.line(8, 3, 8, 7, 's'); P.line(6, 6, 8, 8, 'y'); P.line(10, 6, 8, 8, 'y'); } },
        rail_resupply: { cat: 'support', draw: P => { for (let y = 2; y < 12; y += 3) { P.r(1, y, 10, 1, 'g'); P.r(1, y + 1, 10, 1, 'S'); } P.disc(12, 11, 3.5, 'y', 'Y'); P.r(11, 9, 2, 5, 'k'); P.r(10, 10, 4, 1, 'k'); P.r(10, 12, 4, 1, 'k'); } },
        auto_rails_on: { cat: 'support', draw: P => { for (let y = 3; y < 12; y += 3) P.r(1, y, 9, 1, 'g'); P.disc(12, 8, 3.5, 'G', 'E'); P.line(10, 8, 11, 10, 'k'); P.line(11, 10, 14, 6, 'k'); } },
        auto_rails_off: { cat: 'support', draw: P => { for (let y = 3; y < 12; y += 3) P.r(1, y, 9, 1, 'S'); P.disc(12, 8, 3.5, 'r', 'R'); P.line(10, 6, 13, 9, 'w'); P.line(13, 6, 10, 9, 'w'); } },
        heli_rail_mode: { cat: 'vehicle', draw: P => { P.r(2, 3, 11, 4, 'O'); P.r(0, 1, 16, 1, 'S'); P.r(7, 1, 1, 2, 'S'); P.line(5, 7, 4, 11, 's'); P.line(10, 7, 11, 11, 's'); P.r(2, 11, 12, 1, 'g'); P.r(2, 13, 12, 1, 'g'); for (let x = 3; x < 14; x += 3) P.r(x, 11, 1, 3, 'n'); } },
        heli_supply_mode: { cat: 'vehicle', draw: P => { P.r(2, 3, 11, 4, 'O'); P.r(0, 1, 16, 1, 'S'); P.r(7, 1, 1, 2, 'S'); P.line(5, 7, 5, 10, 's'); P.line(10, 7, 10, 10, 's'); P.r(4, 10, 8, 5, 'h'); P.r(4, 12, 8, 1, 'y'); } }
    });
}
