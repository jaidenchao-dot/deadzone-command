'use strict';
// Dialogue system: CHARACTER PORTRAITS (generated in code like every other sprite — no image files)
// ---------------------------------------------------------------------------------------------------------------
// A portrait is a 64 x 64 pixel-art head-and-shoulders bust drawn from a small spec, shown at 2x in the top-left of the
// dialogue box (dialogue.js). Shapes are lit like the HD sprites: every surface is an ellipsoid / cylinder lit from the
// upper left, quantised to a 5-tone ramp with ordered (Bayer) dithering, then outlined. Frames are cached per
// (spec, mouth, blink) — a talking face only swaps three cached canvases.
//
// SPEC (DIALOGUE_SPEAKERS[...].portrait in dialogue.js) — every field optional:
//   skin:    'light' | 'tan' | 'brown' | 'dark'        PORTRAIT_SKIN
//   head:    'helmet' (combat helmet + goggles) | 'hair' (bare head, short hair)
//   hair:    hair / brow colour (hex)                  stubble: true = beard shadow on the jaw
//   uniform: 'olive' | 'navy' | 'tan' | 'civ' | 'suit' PORTRAIT_CLOTH (the vest is drawn for every uniform but 'civ' / 'suit';
//                                                      'suit' = dark jacket, white shirt and a tie — Contracts: the Secretary)
//   headset: true = radio headset + boom mic           dirt: true = smudges on the face
//   bg:      background tint (hex)
// A speaker without a portrait spec (or the key 'unknown') gets the static-filled silhouette of an unknown caller.
const PORTRAIT = { size: 64 };
const PORTRAIT_SKIN = {
    light: ['#4a2c22', '#87594a', '#b98670', '#dcae94', '#f0cdb6'],
    tan:   ['#3b2216', '#6b3f29', '#9a6243', '#c08561', '#dca57f'],
    brown: ['#2a170e', '#4f2e1c', '#77492f', '#9b6646', '#ba8460'],
    dark:  ['#1a0e09', '#33201a', '#4f3226', '#6d4635', '#8c5d47']
};
const PORTRAIT_CLOTH = {
    olive: ['#151b11', '#263020', '#38452e', '#4d5f3f', '#677c55'],
    navy:  ['#0f1520', '#1c2638', '#2b3a52', '#3e5270', '#566e8f'],
    tan:   ['#2a2216', '#463a26', '#64543a', '#83714f', '#a28f68'],
    civ:   ['#1d1a1f', '#332f38', '#4a4552', '#625c6c', '#7d7787'],
    suit:  ['#121418', '#1f2229', '#2d313a', '#3f444f', '#575d6a']
};
const PORTRAIT_HELMET = ['#1c2212', '#303b1d', '#46542a', '#5e6e39', '#7c8c53'];
const PORTRAIT_VEST = ['#211e14', '#383222', '#504833', '#6a6046', '#857a5a'];
const PORTRAIT_METAL = ['#111417', '#262b30', '#3d444b', '#5c656d', '#838c94'];
const PORTRAIT_BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const PORTRAIT_CACHE = new Map();

function portraitHash(x, y, s) {
    let h = (x * 374761393 + y * 668265263 + (s | 0) * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// one 64 x 64 frame: mouth 0 = closed, 1 = half open, 2 = open; blink = eyes shut
function portraitCanvas(spec, mouth = 0, blink = false) {
    spec = spec || null;
    const key = (spec ? JSON.stringify(spec) : 'unknown') + '|' + mouth + '|' + (blink ? 1 : 0);
    const hit = PORTRAIT_CACHE.get(key);
    if (hit) return hit;
    const S = PORTRAIT.size;
    const cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const ctx = cv.getContext('2d');
    const px = new Array(S * S).fill(null);     // final colours
    const solid = new Uint8Array(S * S);         // figure mask (outlined against the background)
    const put = (x, y, c, fig = true) => { if (x < 0 || y < 0 || x >= S || y >= S || !c) return; px[y * S + x] = c; if (fig) solid[y * S + x] = 1; };
    const get = (x, y) => px[y * S + x];
    const L = [-0.55, -0.45, 0.7], Ln = Math.hypot(...L);
    const shade = (ramp, v, x, y) => {   // v 0..1 -> ramp index with ordered dithering
        const t = Math.max(0, Math.min(0.999, v)) * (ramp.length - 1) + (PORTRAIT_BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.6;
        return ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(t)))];
    };
    const lit = (nx, ny) => { const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)); return Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / Ln); };
    const darker = (ramp, c, k = 1) => { const i = ramp.indexOf(c); return i < 0 ? c : ramp[Math.max(0, i - k)]; };

    // --- background: dim radio-screen panel, scanlines, vignette (not part of the figure)
    const bg = (spec && spec.bg) || '#16211d';
    const br = parseInt(bg.slice(1, 3), 16), bgG = parseInt(bg.slice(3, 5), 16), bb = parseInt(bg.slice(5, 7), 16);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const d = Math.hypot(x - 26, y - 22) / 52;
        let k = 1.25 - d * 0.75 - (y % 2 ? 0.08 : 0);
        k = Math.round(k * 6) / 6;
        put(x, y, `rgb(${Math.round(br * k)},${Math.round(bgG * k)},${Math.round(bb * k)})`, false);
    }

    if (!spec) {   // unknown caller: a dark silhouette full of radio static
        for (let y = 14; y < S; y++) for (let x = 0; x < S; x++) {
            const head = ((x - 32) / 12) ** 2 + ((y - 30) / 15) ** 2 <= 1;
            const body = y >= 46 && Math.abs(x - 32) <= Math.min(31, 14 + (y - 46) * 1.6);
            if (!head && !body) continue;
            const n = portraitHash(x, y, 7);
            put(x, y, n > 0.93 ? '#5c6a66' : n > 0.75 ? '#28302e' : '#121716');
        }
        outlineAndPaint();
        PORTRAIT_CACHE.set(key, cv);
        return cv;
    }

    const SK = PORTRAIT_SKIN[spec.skin] || PORTRAIT_SKIN.tan;
    const CL = PORTRAIT_CLOTH[spec.uniform] || PORTRAIT_CLOTH.olive;
    const hair = spec.hair || '#2a1c14';
    const helmet = spec.head !== 'hair';
    const cx = 32, cy = 31, rx = 11.5, ry = 14;
    const faceRx = (y) => rx * (y > 36 ? Math.max(0.55, 1 - (y - 36) * 0.045) : 1);
    const inFace = (x, y) => { const r = faceRx(y); return ((x + 0.5 - cx) / r) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1; };

    // --- shoulders, collar & vest
    for (let y = 45; y < S; y++) {
        const w = Math.min(31.5, 13 + (y - 45) * 1.7);
        for (let x = 0; x < S; x++) {
            const dx = x + 0.5 - cx;
            if (Math.abs(dx) > w) continue;
            const nx = dx / (w + 2), ny = -0.35 + (y - 45) * 0.02;
            let c = shade(CL, lit(nx * 0.9, ny) * 1.05, x, y);
            if (spec.uniform !== 'civ' && spec.uniform !== 'suit' && y >= 51 && Math.abs(dx) < w * 0.7) {   // plate carrier
                c = shade(PORTRAIT_VEST, lit(nx * 0.7, -0.2) * 1.0, x, y);
                if (y === 51) c = PORTRAIT_VEST[1];
                // magazine pouches
                const px0 = Math.abs(dx);
                if (y >= 56 && px0 >= 4 && px0 <= 11) {
                    c = (y === 56) ? PORTRAIT_VEST[4] : (px0 === 4 || px0 === 11 || y === 63) ? PORTRAIT_VEST[1] : shade(PORTRAIT_VEST, 0.55 - (y - 56) * 0.03, x, y);
                    if (y === 57 && (px0 === 7 || px0 === 8)) c = PORTRAIT_VEST[0];
                }
            }
            if (y >= 51 && spec.uniform !== 'civ' && spec.uniform !== 'suit' && Math.abs(Math.abs(dx) - w * 0.7) < 0.8) c = PORTRAIT_VEST[0];   // vest edge
            put(x, y, c);
        }
    }
    // collar: two folds either side of the neck
    for (let y = 44; y <= 50; y++) for (let x = 0; x < S; x++) {
        const dx = Math.abs(x + 0.5 - cx);
        if (dx >= 5 && dx <= 5 + (y - 43) * 1.1 && dx <= 12) put(x, y, x < cx ? CL[3 + (y < 47 ? 1 : 0)] : CL[2]);
    }
    // --- neck (in the jaw's shadow)
    for (let y = 39; y <= 49; y++) for (let x = 0; x < S; x++) {
        const dx = x + 0.5 - cx;
        if (Math.abs(dx) > 5.5 || (y >= 45 && Math.abs(dx) >= 5)) continue;
        put(x, y, shade(SK, lit(dx / 7, 0) * (y < 44 ? 0.55 : 0.7), x, y));
    }
    // Contracts: a suit — white shirt in the jacket's V, lapel edges, a dark red tie
    if (spec.uniform === 'suit') for (let y = 46; y < S; y++) for (let x = 0; x < S; x++) {
        const dx = x + 0.5 - cx, half = 6 - (y - 46) * 0.42;
        if (half <= 0) continue;
        const ad = Math.abs(dx);
        if (ad < half) put(x, y, ad < 1.1 + (y - 47) * 0.06 && y >= 47 ? (dx < 0 ? '#a32a30' : '#7a1f24') : (dx < 0 ? '#eef1f4' : '#c9ced6'));
        else if (ad < half + 1) put(x, y, CL[0]);
    }
    // --- ears
    for (const side of [-1, 1]) for (let y = 29; y <= 37; y++) for (let x = 0; x < S; x++) {
        const ex = cx + side * 11.6;
        if (((x + 0.5 - ex) / 2.2) ** 2 + ((y + 0.5 - 33) / 4.2) ** 2 > 1) continue;
        put(x, y, side < 0 ? SK[(x + 0.5 - ex) > 0.6 ? 2 : 3] : SK[(x + 0.5 - ex) < -0.6 ? 2 : 1]);
    }
    // --- face: lit ellipsoid
    for (let y = 16; y <= 46; y++) for (let x = 0; x < S; x++) {
        if (!inFace(x, y)) continue;
        const nx = (x + 0.5 - cx) / faceRx(y), ny = (y + 0.5 - cy) / ry;
        put(x, y, shade(SK, lit(nx * 0.95, ny * 0.9) * 1.08, x, y));
    }
    // cheekbones / jaw definition: one shade lighter on the lit cheek, darker under the cheekbone on the far side
    for (let y = 35; y <= 38; y++) { put(cx - 8, y, darker(SK, get(cx - 8, y), -1)); put(cx + 7, y + 1, darker(SK, get(cx + 7, y + 1), 1)); }
    // stubble
    if (spec.stubble) for (let y = 37; y <= 46; y++) for (let x = 0; x < S; x++) {
        if (!inFace(x, y)) continue;
        const dx = Math.abs(x + 0.5 - cx);
        if (y < 39 && dx < 7) continue;            // cheeks stay clear above the jaw line
        if (portraitHash(x, y, 3) < 0.45) put(x, y, darker(SK, get(x, y), 1));
    }
    // --- headgear
    if (helmet) {
        // forehead in the shadow of the brim
        for (let y = 26; y <= 29; y++) for (let x = 0; x < S; x++) if (inFace(x, y)) put(x, y, darker(SK, get(x, y), y <= 27 ? 2 : 1));
        const hx = 32, hy = 24, hrx = 16, hry = 13;
        for (let y = 8; y <= 28; y++) for (let x = 0; x < S; x++) {
            const r = y >= 26 ? hrx + 1 : hrx;
            const nx = (x + 0.5 - hx) / r, ny = (y + 0.5 - hy) / hry;
            if (nx * nx + ny * ny > 1 || y > 27 + (Math.abs(x + 0.5 - hx) > 13 ? 1 : 0)) continue;
            let v = lit(nx, Math.min(0.9, ny)) * 1.05;
            const camo = portraitHash(x >> 1, y >> 1, 11);
            if (camo > 0.72) v -= 0.18; else if (camo < 0.18) v += 0.1;
            let c = shade(PORTRAIT_HELMET, v, x, y);
            if (y >= 26) c = PORTRAIT_HELMET[y === 26 ? 2 : 1];   // rim
            put(x, y, c);
        }
        // goggles resting on the helmet: strap + two lenses
        for (let x = 0; x < S; x++) {
            const dx = x + 0.5 - hx;
            if (Math.abs(dx) > 16) continue;
            const yy = 20 + Math.round((dx / 16) ** 2 * 2);
            if (get(x, yy) && solid[yy * S + x]) put(x, yy, PORTRAIT_METAL[1]);
            if (get(x, yy + 1) && solid[(yy + 1) * S + x] && Math.abs(dx) > 9) put(x, yy + 1, PORTRAIT_METAL[0]);
        }
        for (const lx of [24, 35]) for (let y = 17; y <= 22; y++) for (let x = lx; x < lx + 6; x++) {
            const edge = y === 17 || y === 22 || x === lx || x === lx + 5;
            // smoked lenses: dark amber, one glint — they must not read as a second pair of eyes
            let c = edge ? PORTRAIT_METAL[0] : (y - 17 + (x - lx) < 4 ? '#6b5530' : y < 20 ? '#46361f' : '#2b2115');
            if (!edge && x === lx + 1 && y === 18) c = '#c9b27a';
            put(x, y, c);
        }
    } else {
        // short hair: a cap of hair over the top of the head, hairline at the forehead
        for (let y = 15; y <= 33; y++) for (let x = 0; x < S; x++) {
            const nx = (x + 0.5 - cx) / (rx + 1), ny = (y + 0.5 - (cy - 1)) / (ry + 1);
            if (nx * nx + ny * ny > 1) continue;
            const top = y < 22 + Math.abs(x + 0.5 - cx) * 0.5;
            const side = Math.abs(x + 0.5 - cx) > 10 && y < 32;
            if (!top && !side) continue;
            const n = portraitHash(x, y, 5);
            put(x, y, n < 0.3 ? shadeHex(hair, 0.65) : (n > 0.85 && x < cx) ? shadeHex(hair, 1.45) : hair);
        }
    }
    // --- eyes, brows, nose, mouth
    const lid = SK[0], white = '#cfc6b5', iris = spec.eyes || '#3a2a1e';
    for (const [ex, dir] of [[25, -1], [35, 1]]) {
        // brows: inner ends lifted a little (worried, human)
        for (let i = 0; i < 5; i++) { const inner = dir < 0 ? i === 4 : i === 0; put(ex - 1 + i, inner ? 29 : 30, hair); }
        put(ex + (dir < 0 ? 3 : 0), 31, darker(SK, get(ex + (dir < 0 ? 3 : 0), 31), 1));
        if (blink) {
            for (let i = 0; i < 4; i++) { put(ex + i, 32, darker(SK, get(ex + i, 32), 1)); put(ex + i, 33, lid); }
        } else {
            for (let i = 0; i < 4; i++) put(ex + i, 32, lid);                           // upper lid line
            const row = dir < 0 ? [white, iris, '#120c08', white] : [white, iris, '#120c08', SK[2]];
            row.forEach((c, i) => put(ex + i, 33, c));
            put(ex + 1, 33, dir < 0 ? '#6d5747' : iris);                                // catch-light on the lit eye
        }
        for (let i = 0; i < 4; i++) put(ex + i, 34, darker(SK, get(ex + i, 34), 1));   // tired under-eyes
    }
    put(31, 33, SK[4]); put(31, 34, SK[4]); put(31, 35, SK[4]);          // nose bridge highlight
    put(33, 34, SK[1]); put(33, 35, SK[1]); put(33, 36, SK[2]);          // shadow side
    put(31, 37, SK[3]); put(32, 37, SK[3]); put(33, 37, SK[2]);          // tip
    put(30, 38, SK[1]); put(31, 38, SK[0]); put(32, 38, SK[2]); put(33, 38, SK[0]); put(34, 38, SK[1]);   // nostrils
    const lip = SK[1], lipLo = SK[3], inside = '#2a0f0c', teeth = '#d8d0c0';
    if (mouth === 0) {
        for (let x = 29; x <= 35; x++) put(x, 41, x === 29 || x === 35 ? SK[1] : '#4a2418');
        for (let x = 30; x <= 34; x++) { put(x, 40, lip); put(x, 42, lipLo); }
    } else if (mouth === 1) {
        for (let x = 30; x <= 34; x++) { put(x, 40, lip); put(x, 41, inside); put(x, 42, x === 30 || x === 34 ? lip : inside); put(x, 43, lipLo); }
        put(29, 41, SK[1]); put(35, 41, SK[1]);
    } else {
        for (let x = 30; x <= 34; x++) { put(x, 39, lip); put(x, 40, teeth); put(x, 41, inside); put(x, 42, inside); put(x, 43, x === 30 || x === 34 ? lip : inside); put(x, 44, lipLo); }
        put(29, 40, SK[1]); put(29, 41, SK[1]); put(35, 40, SK[1]); put(35, 41, SK[1]);
    }
    // --- dirt smudges
    if (spec.dirt) for (const [x, y] of [[38, 37], [39, 38], [38, 38], [24, 36], [27, 28]]) put(x, y, darker(SK, get(x, y), 1));
    // --- chin strap (helmet) along the jaw
    if (helmet) for (let y = 28; y <= 43; y++) {
        for (const side of [-1, 1]) {
            const r = faceRx(y), x = Math.round(cx + side * (r - 0.6) - (side > 0 ? 1 : 0));
            put(x, y, PORTRAIT_HELMET[y > 40 ? 0 : 1]);
        }
    }
    // --- headset: ear cup on the left ear, boom mic to the corner of the mouth
    if (spec.headset) {
        for (let y = 29; y <= 37; y++) for (let x = 17; x <= 23; x++) {
            const d = ((x + 0.5 - 20.3) / 3.3) ** 2 + ((y + 0.5 - 33) / 4.6) ** 2;
            if (d <= 1) put(x, y, d > 0.6 ? PORTRAIT_METAL[0] : (x < 20 && y < 33) ? PORTRAIT_METAL[3] : PORTRAIT_METAL[2]);
        }
        const pts = [[22, 37], [23, 38], [24, 39], [25, 40], [26, 41], [27, 41]];
        pts.forEach(([x, y]) => put(x, y, PORTRAIT_METAL[1]));
        put(28, 41, PORTRAIT_METAL[0]); put(28, 40, PORTRAIT_METAL[2]);
    }
    outlineAndPaint();
    PORTRAIT_CACHE.set(key, cv);
    return cv;

    function shadeHex(hex, k) {
        const r = Math.min(255, Math.round(parseInt(hex.slice(1, 3), 16) * k)), g = Math.min(255, Math.round(parseInt(hex.slice(3, 5), 16) * k)), b = Math.min(255, Math.round(parseInt(hex.slice(5, 7), 16) * k));
        return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
    }
    // 1-px dark outline around the figure, then paint every pixel
    function outlineAndPaint() {
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
            if (solid[y * S + x]) continue;
            const n = (x > 0 && solid[y * S + x - 1]) || (x < S - 1 && solid[y * S + x + 1]) || (y > 0 && solid[(y - 1) * S + x]) || (y < S - 1 && solid[(y + 1) * S + x]);
            if (n) px[y * S + x] = '#070908';
        }
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { ctx.fillStyle = px[y * S + x]; ctx.fillRect(x, y, 1, 1); }
    }
}
