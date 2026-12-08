'use strict';
// V13: PIXEL-ART EXPLOSIONS & ENVIRONMENT ART
// ---------------------------------------------------------------------------------------------------------------
// • Explosion sprite sheets, generated lazily the first time a size / variant is drawn (so start-up stays fast and
//   memory only holds what is actually used):
//     - blobs: irregular "cauliflower" clouds built from overlapping lumps, lit from the top-left, quantised into a
//       5-colour palette with ordered dithering and a dark rim — fire in three heat stages (hot / burning / cooling),
//       smoke, dust per material (soil, concrete, brick), water spray, acid
//     - flashes: spiky star bursts (the initial impact flash)
//     - craters: scorched, rimmed ground decals with radial soot streaks (soil / paved)
//   Sizes come from one table (V13_FX_SIZES) so every effect keeps the game's 1-world-pixel density: a particle picks
//   the closest size and is drawn at most ~12% scaled.
// • Terrain: 9 variants per ground tile (3 brightness "tones" picked by low-frequency noise so neighbouring tiles
//   share a tone × 3 detail layouts picked by hash), edge overlays for transitions (grass spilling onto paving,
//   kerbs, gutters, shoreline foam) and a weathering pass over the street props. Same keys / sizes as before; the
//   original tiles stay in SpriteBank for anything else that uses them.
// Everything here is visual only — no collision, movement or gameplay value depends on it.

const V13_FX_SIZES = [6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160];
const V13_FX_LUT = (() => {
    const t = new Uint8Array(321);
    for (let d = 0; d <= 320; d++) {
        let best = 0, bd = 1e9;
        V13_FX_SIZES.forEach((s, i) => { const e = Math.abs(Math.log(s / Math.max(1, d))); if (e < bd) { bd = e; best = i; } });
        t[d] = best;
    }
    return t;
})();
function fxSizeIdx(d) { return V13_FX_LUT[Math.max(0, Math.min(320, Math.round(d)))]; }

// light -> dark
const FX_PALETTES = {
    fireHot:      ['#ffffff', '#fff6c8', '#ffe27a', '#ffb84a', '#ff8a2a'],
    fireBurn:     ['#fff1b0', '#ffc152', '#ff8a2a', '#e0521c', '#9a2c12'],
    fireCool:     ['#ffa65e', '#d9621f', '#a33a18', '#682414', '#3a1a12'],
    smoke:        ['#5c6168', '#4a4f56', '#3a3e44', '#2c2f34', '#1f2125'],
    smokeGrey:    ['#8d939a', '#767c84', '#61676f', '#4c5159', '#3a3e45'],
    smokeLight:   ['#e2e6ea', '#c9d1d9', '#aab2bb', '#8b949e', '#6e7681'],
    dustSoil:     ['#a08a6a', '#877155', '#6f5d44', '#584a36', '#433828'],
    dustConcrete: ['#b9bbba', '#a0a3a3', '#878b8d', '#6f7376', '#575b5f'],
    dustBrick:    ['#b88468', '#9b6a52', '#7f533f', '#663f31', '#4d2f25'],
    spray:        ['#ffffff', '#e4f3ff', '#bddcf2', '#8fbcdc', '#5f90b8'],
    acid:         ['#eaff9e', '#c3e04a', '#93bb3c', '#5f7f2c', '#3f5a2a'],
    bloater:      ['#d4ec7a', '#a9c446', '#7a9634', '#536a28', '#36481e']
};

const FX_SHEETS = { blob: {}, flash: [], crater: {} };
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);

function v13Rng(seed) {
    let a = (seed >>> 0) || 1;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function v13Hash(a, b, c = 0) {
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
}
function v13Rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
// lighten (amt > 0) or darken (amt < 0) a hex colour
function v13Shade(hex, amt) { return amt >= 0 ? mixHex(hex, '#ffffff', amt) : mixHex(hex, '#000000', -amt); }

// smooth low-frequency value noise in [0, 1) (terrain tones, building weathering)
function v13Noise(x, y, salt = 0) {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const h = (a, b) => (v13Hash(a, b, salt) & 1023) / 1024;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const top = h(x0, y0) + (h(x0 + 1, y0) - h(x0, y0)) * sx;
    const bot = h(x0, y0 + 1) + (h(x0 + 1, y0 + 1) - h(x0, y0 + 1)) * sx;
    return top + (bot - top) * sy;
}

// ------------------------------------------------------------------ explosion sprite sheets -------------------
function fxBlobSprite(pal, si, v) {
    const sheet = FX_SHEETS.blob[pal] || (FX_SHEETS.blob[pal] = []);
    const row = sheet[si] || (sheet[si] = []);
    if (row[v]) return row[v];
    const S = V13_FX_SIZES[si];
    const cols = (FX_PALETTES[pal] || FX_PALETTES.smoke).map(v13Rgb);
    const fire = pal.startsWith('fire');
    let salt = 0;
    for (let i = 0; i < pal.length; i++) salt = (salt * 31 + pal.charCodeAt(i)) >>> 0;
    const rnd = v13Rng(v13Hash(si * 31 + 7, v * 101 + 3, salt));
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const img = g.createImageData(S, S), d = img.data;
    const R = S / 2, cx = R, cy = R;
    // one central lump + 3-6 satellites: the outline is a cluster of bulges, never a circle
    const lumps = [{ x: cx + (rnd() - 0.5) * R * 0.12, y: cy + (rnd() - 0.5) * R * 0.12, r: R * (0.52 + rnd() * 0.1) }];
    const nl = 3 + Math.floor(rnd() * 4);
    for (let i = 0; i < nl; i++) {
        const a = rnd() * Math.PI * 2, dist = R * (0.24 + rnd() * 0.26);
        const r = Math.min(R * (0.26 + rnd() * 0.24), R - dist - 0.6);
        if (r > 0.9) lumps.push({ x: cx + Math.cos(a) * dist, y: cy + Math.sin(a) * dist, r });
    }
    const Lx = -0.45, Ly = -0.6, Lz = 0.66;
    const mask = new Float32Array(S * S).fill(-1);
    for (let py = 0; py < S; py++) {
        for (let px = 0; px < S; px++) {
            const X = px + 0.5, Y = py + 0.5;
            let best = -1, bl = lumps[0];
            for (const L of lumps) { const cov = 1 - Math.hypot(X - L.x, Y - L.y) / L.r; if (cov > best) { best = cov; bl = L; } }
            const j = ((v13Hash(px, py, si * 7 + v + salt) & 255) / 255 - 0.5) * (S >= 24 ? 0.16 : 0.1);
            if (best + j <= 0) continue;
            const nx = (X - bl.x) / bl.r, ny = (Y - bl.y) / bl.r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
            const lit = nx * Lx + ny * Ly + nz * Lz;
            const gd = Math.hypot(X - cx, Y - cy) / R;
            let val = 0.5 + 0.5 * lit;
            if (fire) val = val * 0.55 + (1 - gd) * 0.62;
            else val = val * 0.85 + (1 - gd) * 0.15 - ((Y - cy) / R) * 0.08;
            mask[py * S + px] = Math.max(0, Math.min(1, val));
        }
    }
    const n = cols.length;
    const out = (x, y) => x < 0 || y < 0 || x >= S || y >= S || mask[y * S + x] < 0;
    for (let py = 0; py < S; py++) {
        for (let px = 0; px < S; px++) {
            const i = py * S + px, m = mask[i];
            if (m < 0) continue;
            const dth = BAYER4[(py & 3) * 4 + (px & 3)];
            // wispy smoke edge on the lit side (dithered holes), dark outline on the shaded side
            if (!fire && S >= 16 && (out(px - 1, py) || out(px, py - 1)) && dth > 0.55) continue;
            let band = Math.round((1 - m) * (n - 1) + (dth - 0.5) * 0.9);
            if (out(px + 1, py) || out(px, py + 1)) band = n - 1;
            band = Math.max(0, Math.min(n - 1, band));
            const c = cols[band], o = i * 4;
            d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
        }
    }
    g.putImageData(img, 0, 0);
    row[v] = cv;
    return cv;
}

function fxFlashSprite(si, v) {
    const row = FX_SHEETS.flash[si] || (FX_SHEETS.flash[si] = []);
    if (row[v]) return row[v];
    const S = V13_FX_SIZES[si];
    const rnd = v13Rng(v13Hash(si + 17, v + 5, 4242));
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const img = g.createImageData(S, S), d = img.data;
    const R = S / 2;
    const rays = [];
    const nr = 6 + Math.floor(rnd() * 5);
    for (let i = 0; i < nr; i++) rays.push({ a: (i / nr) * Math.PI * 2 + (rnd() - 0.5) * 0.5, len: R * (0.62 + rnd() * 0.38), w: 0.12 + rnd() * 0.14 });
    const core = R * (0.34 + rnd() * 0.08);
    const cols = ['#ffffff', '#fff3c4', '#ffd166', '#ffa657'].map(v13Rgb);
    for (let py = 0; py < S; py++) {
        for (let px = 0; px < S; px++) {
            const X = px + 0.5 - R, Y = py + 0.5 - R;
            const dist = Math.hypot(X, Y), ang = Math.atan2(Y, X);
            let lim = core * (0.92 + ((v13Hash(px, py, si) & 63) / 63) * 0.12);
            for (const ry of rays) {
                let df = Math.abs(ang - ry.a) % (Math.PI * 2);
                if (df > Math.PI) df = Math.PI * 2 - df;
                if (df < ry.w) lim = Math.max(lim, core + (ry.len - core) * (1 - df / ry.w));
            }
            const t = dist / lim;
            if (t >= 1) continue;
            const dth = (BAYER4[(py & 3) * 4 + (px & 3)] - 0.5) * 0.14;
            const k = t + dth;
            const c = cols[k < 0.38 ? 0 : (k < 0.62 ? 1 : (k < 0.84 ? 2 : 3))], o = (py * S + px) * 4;
            d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
        }
    }
    g.putImageData(img, 0, 0);
    row[v] = cv;
    return cv;
}

// ground scar left by an explosion: dark scorched pit, lit crater wall, rim of ejecta, radial soot streaks
function fxCraterSprite(kind, si, v) {
    const sheet = FX_SHEETS.crater[kind] || (FX_SHEETS.crater[kind] = []);
    const row = sheet[si] || (sheet[si] = []);
    if (row[v]) return row[v];
    const S = V13_FX_SIZES[si];
    const rnd = v13Rng(v13Hash(si + 3, v + 11, kind === 'soil' ? 77 : 99));
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const img = g.createImageData(S, S), d = img.data;
    const R = S / 2;
    const p1 = rnd() * 6.28, p2 = rnd() * 6.28, p3 = rnd() * 6.28;
    const streaks = [];
    for (let i = 0; i < 7 + Math.floor(rnd() * 6); i++) streaks.push({ a: rnd() * Math.PI * 2, w: 0.08 + rnd() * 0.12 });
    const soil = kind === 'soil';
    const C = {
        pit: v13Rgb('#0d0e10'), pit2: v13Rgb('#1b1a19'),
        wall: v13Rgb(soil ? '#2b241c' : '#25282d'), wallLit: v13Rgb(soil ? '#43372a' : '#3a3f46'),
        rim: v13Rgb(soil ? '#4f412f' : '#40454c'), rim2: v13Rgb(soil ? '#665540' : '#575d66'),
        soot: v13Rgb('#141210')
    };
    const put = (i, c, a) => { const o = i * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = a; };
    for (let py = 0; py < S; py++) {
        for (let px = 0; px < S; px++) {
            const X = px + 0.5 - R, Y = py + 0.5 - R;
            const dist = Math.hypot(X, Y), ang = Math.atan2(Y, X);
            const rr = R * (0.9 + 0.06 * Math.sin(3 * ang + p1) + 0.04 * Math.sin(7 * ang + p2) + 0.02 * Math.sin(11 * ang + p3));
            const t = dist / rr;
            if (t >= 1) continue;
            const h = (v13Hash(px, py, si * 13 + v) & 1023) / 1024;
            const i = py * S + px;
            if (t < 0.4) put(i, h < 0.12 ? C.pit2 : C.pit, 215);
            else if (t < 0.6) {
                const lit = (X * 0.6 + Y * 0.8) / Math.max(1, dist) > 0.15;   // the far (lower-right) inner wall catches the light
                put(i, lit ? C.wallLit : C.wall, 195);
            } else if (t < 0.8) {
                if (h < 0.7) put(i, h < 0.3 ? C.rim2 : C.rim, 175);
            } else {
                let on = false;
                for (const s of streaks) { let df = Math.abs(ang - s.a) % (Math.PI * 2); if (df > Math.PI) df = Math.PI * 2 - df; if (df < s.w) { on = true; break; } }
                if (on && h < 0.45) put(i, C.soot, 120);
                else if (h < 0.05) put(i, C.rim2, 140);
            }
        }
    }
    g.putImageData(img, 0, 0);
    row[v] = cv;
    return cv;
}

// ------------------------------------------------------------------ terrain variants --------------------------
// variant index: brightness tone from smooth noise (neighbours agree), detail layout from a per-tile hash
function v13TileVariant(c, r, n) {
    if (n !== 9) return v13Hash(c, r, 3) % n;
    const tone = Math.min(2, Math.floor(v13Noise(c * 0.16, r * 0.16, 5) * 3));
    return tone * 3 + (v13Hash(c, r, 9) % 3);
}

function initSpritesV13() {
    const T = TILE_SIZE;
    const fill = (ctx, col, x, y, w, h) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };
    const speckle = (ctx, rnd, n, cols, w = 1, h = 1) => { for (let i = 0; i < n; i++) fill(ctx, cols[Math.floor(rnd() * cols.length)], Math.floor(rnd() * T), Math.floor(rnd() * T), w, h); };
    // a 1-px crack that wanders, with an occasional lighter chipped edge
    const crack = (ctx, rnd, x, y, len, col, hi) => {
        let dx = rnd() < 0.5 ? 1 : 0, dy = 1 - dx;
        for (let i = 0; i < len; i++) {
            fill(ctx, col, x, y, 1, 1);
            if (hi && rnd() < 0.25) fill(ctx, hi, x + dy, y + dx, 1, 1);
            if (rnd() < 0.35) { if (dx) y += rnd() < 0.5 ? -1 : 1; else x += rnd() < 0.5 ? -1 : 1; }
            x += dx; y += dy;
            if (rnd() < 0.12 && i > 3) crack(ctx, rnd, x, y, Math.floor(len / 3), col, null);
            if (x < 0 || y < 0 || x >= T || y >= T) break;
        }
    };
    const blot = (ctx, rnd, x, y, r, col, density = 0.85) => {
        for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) {
            if (xx * xx + yy * yy > r * r * (0.7 + rnd() * 0.5)) continue;
            if (rnd() < density) fill(ctx, col, x + xx, y + yy, 1, 1);
        }
    };
    const make = (n, salt, painter) => Array.from({ length: n }, (_, k) =>
        createPixelCanvas(T, T, (ctx) => painter(ctx, Math.floor(k / 3), k % 3, v13Rng(v13Hash(k + 1, salt, 991)))));
    const V = SpriteBank.tileVariants = {};

    // asphalt: aggregate speckle, tar seams, cracks, patches, oil stains, the odd pothole / manhole
    V.road = make(9, 11, (ctx, tone, k, rnd) => {
        const base = v13Shade('#1f2329', (tone - 1) * 0.05);
        fill(ctx, base, 0, 0, T, T);
        speckle(ctx, rnd, 70, [v13Shade(base, -0.22), v13Shade(base, -0.12)]);
        speckle(ctx, rnd, 45, [v13Shade(base, 0.1), '#2a2f36']);
        speckle(ctx, rnd, 10, ['#323840']);
        if (k === 0) crack(ctx, rnd, Math.floor(rnd() * 10), 4 + Math.floor(rnd() * 20), 18 + Math.floor(rnd() * 12), '#121418', '#2d333c');
        if (k === 1) {
            const px = 3 + Math.floor(rnd() * 12), py = 3 + Math.floor(rnd() * 12), pw = 9 + Math.floor(rnd() * 8), ph = 6 + Math.floor(rnd() * 8);
            fill(ctx, v13Shade(base, 0.07), px, py, pw, ph);
            speckle(ctx, rnd, 8, [v13Shade(base, 0.14)]);
            fill(ctx, '#15181c', px, py, pw, 1); fill(ctx, '#15181c', px, py, 1, ph);
        }
        if (k === 2) {
            if (tone === 0) { const x = 6 + Math.floor(rnd() * 18), y = 6 + Math.floor(rnd() * 18); blot(ctx, rnd, x, y, 3, '#0d0f12', 1); fill(ctx, '#2d333c', x - 3, y + 3, 6, 1); }
            else if (tone === 2) { const x = 9 + Math.floor(rnd() * 12), y = 9 + Math.floor(rnd() * 12); blot(ctx, rnd, x, y, 4, '#2b3038', 1); fill(ctx, '#16191d', x - 3, y - 1, 7, 1); fill(ctx, '#16191d', x - 3, y + 1, 7, 1); fill(ctx, '#3a4049', x - 2, y - 3, 4, 1); }
            ctx.globalAlpha = 0.5; blot(ctx, rnd, 4 + Math.floor(rnd() * 22), 4 + Math.floor(rnd() * 22), 3, '#101215', 0.7); ctx.globalAlpha = 1;
        }
        if (rnd() < 0.5) crack(ctx, rnd, Math.floor(rnd() * T), 0, 6 + Math.floor(rnd() * 8), '#15181c', null);
    });

    // sidewalk: four slabs of slightly different wear, kerbside joints with weeds, chewing gum, litter
    V.sidewalk = make(9, 23, (ctx, tone, k, rnd) => {
        const base = v13Shade('#434a54', (tone - 1) * 0.045);
        fill(ctx, base, 0, 0, T, T);
        const joint = '#2c3138';
        fill(ctx, joint, 0, 0, T, 1); fill(ctx, joint, 0, 16, T, 1); fill(ctx, joint, 0, 0, 1, T); fill(ctx, joint, 16, 0, 1, T);
        [[1, 1], [17, 1], [1, 17], [17, 17]].forEach(([x, y], i) => {
            const sl = v13Shade('#505864', (tone - 1) * 0.04 + (rnd() - 0.5) * 0.08 - ((i === 1 || i === 2) ? 0.05 : 0));
            fill(ctx, sl, x + 1, y + 1, 13, 13);
            fill(ctx, v13Shade(sl, 0.08), x + 1, y + 1, 13, 1);
            speckle(ctx, rnd, 4, [v13Shade(sl, -0.12)]);
        });
        speckle(ctx, rnd, 12, ['#3a4049', '#4b525c']);
        if (k !== 1) crack(ctx, rnd, 2 + Math.floor(rnd() * 26), 2 + Math.floor(rnd() * 12), 6 + Math.floor(rnd() * 8), '#252930', null);
        if (k === 1 || (k === 2 && tone !== 2)) for (let i = 0; i < 5; i++) { const onX = rnd() < 0.5; fill(ctx, rnd() < 0.5 ? '#2d4a2a' : '#3c5a32', onX ? Math.floor(rnd() * T) : 16 + (rnd() < 0.5 ? 0 : -1), onX ? 16 : Math.floor(rnd() * T), 1, 1 + Math.floor(rnd() * 2)); }
        speckle(ctx, rnd, 3, ['#2a2e34']);
        if (k === 2) { const x = 4 + Math.floor(rnd() * 22), y = 4 + Math.floor(rnd() * 22); fill(ctx, '#8b949e', x, y, 3, 2); fill(ctx, '#c9d1d9', x, y, 2, 1); }
    });

    // plaza: large pavers, stains, the odd storm drain and dead leaves
    V.plaza = make(9, 37, (ctx, tone, k, rnd) => {
        const base = v13Shade('#333942', (tone - 1) * 0.045);
        fill(ctx, base, 0, 0, T, T);
        const joint = '#262b32';
        fill(ctx, joint, 0, 0, T, 1); fill(ctx, joint, 0, 0, 1, T); fill(ctx, joint, 15, 0, 1, T); fill(ctx, joint, 0, 15, T, 1);
        [[1, 1, 14, 14], [16, 1, 16, 14], [1, 16, 14, 16], [16, 16, 16, 16]].forEach(([x, y, w, h], i) => {
            const sl = v13Shade('#3a414b', (rnd() - 0.5) * 0.08 + ((i === 0 || i === 3) ? 0.04 : -0.02));
            fill(ctx, sl, x + 1, y + 1, w - 2, h - 2);
            speckle(ctx, rnd, 3, [v13Shade(sl, -0.12), v13Shade(sl, 0.08)]);
        });
        if (k === 0) { ctx.globalAlpha = 0.55; blot(ctx, rnd, 6 + Math.floor(rnd() * 20), 6 + Math.floor(rnd() * 20), 4, '#23272d', 0.8); ctx.globalAlpha = 1; }
        if (k === 1) crack(ctx, rnd, Math.floor(rnd() * 14), Math.floor(rnd() * 14), 12, '#1f2329', '#46505b');
        if (k === 2 && tone === 1) { ctx.globalAlpha = 0.4; blot(ctx, rnd, 8 + Math.floor(rnd() * 16), 8 + Math.floor(rnd() * 16), 3, '#4a3b2a', 0.6); ctx.globalAlpha = 1; }
        for (let i = 0; i < (k === 2 ? 4 : 1); i++) fill(ctx, rnd() < 0.5 ? '#4e422e' : '#6b5232', Math.floor(rnd() * T), Math.floor(rnd() * T), 2, 1);
    });

    // park: mottled grass clumps, light tufts, worn dirt, fallen leaves, the odd bush or flower
    V.park = make(9, 41, (ctx, tone, k, rnd) => {
        const base = v13Shade('#1d291c', (tone - 1) * 0.06);
        fill(ctx, base, 0, 0, T, T);
        const shades = ['#253423', '#182217', '#2d3f2a', '#223020', '#38462f'];
        for (let i = 0; i < 70; i++) fill(ctx, shades[Math.floor(rnd() * shades.length)], Math.floor(rnd() * T), Math.floor(rnd() * T), 2, 1 + Math.floor(rnd() * 2));
        for (let i = 0; i < 16; i++) { const x = Math.floor(rnd() * T), y = 1 + Math.floor(rnd() * (T - 1)); fill(ctx, '#3f5235', x, y - 1, 1, 2); fill(ctx, '#4f6640', x, y - 1, 1, 1); }
        if (k === 1) {
            const x = 6 + Math.floor(rnd() * 18), y = 6 + Math.floor(rnd() * 18);
            blot(ctx, rnd, x, y, 5, '#3b3226', 0.75); blot(ctx, rnd, x, y, 3, '#4a3e2e', 0.6);
        }
        for (let i = 0; i < 6; i++) fill(ctx, rnd() < 0.5 ? '#4e422e' : '#6b5232', Math.floor(rnd() * T), Math.floor(rnd() * T), 2, 1);
        if (k === 2 && tone !== 0) {
            const x = 8 + Math.floor(rnd() * 16), y = 8 + Math.floor(rnd() * 16);
            ctx.globalAlpha = 0.4; blot(ctx, rnd, x + 2, y + 2, 5, '#000000', 1); ctx.globalAlpha = 1;
            blot(ctx, rnd, x, y, 5, '#142014', 1); blot(ctx, rnd, x - 1, y - 1, 3, '#2f4a2a', 0.9); blot(ctx, rnd, x - 2, y - 2, 1, '#456b3a', 1);
        }
        if (k === 0 && rnd() < 0.6) for (let i = 0; i < 3; i++) fill(ctx, rnd() < 0.5 ? '#c9b458' : '#b07a9a', Math.floor(rnd() * T), Math.floor(rnd() * T), 1, 1);
    });

    // water: depth mottling, wind ripples, glints, the odd floating plank
    V.water = make(9, 53, (ctx, tone, k, rnd) => {
        const base = v13Shade('#0e1d2b', (tone - 1) * 0.05);
        fill(ctx, base, 0, 0, T, T);
        speckle(ctx, rnd, 30, [v13Shade(base, -0.15), v13Shade(base, 0.06)], 2, 1);
        for (let i = 0; i < 5; i++) { const x = Math.floor(rnd() * 24), y = Math.floor(rnd() * T); fill(ctx, '#14293d', x, y, 5 + Math.floor(rnd() * 6), 1); if (rnd() < 0.5) fill(ctx, '#1b3650', x + 2, y, 3, 1); }
        speckle(ctx, rnd, 3, ['#2a4a66']);
        if (k === 2 && tone === 1) { const x = 4 + Math.floor(rnd() * 20), y = 4 + Math.floor(rnd() * 24); fill(ctx, '#4a3b2a', x, y, 5, 1); fill(ctx, '#2a2118', x, y + 1, 5, 1); }
    });

    // quay: concrete pavers along the river, bollards / mooring rings on some tiles, rust & salt stains
    V.quay = make(9, 61, (ctx, tone, k, rnd) => {
        const base = v13Shade('#4a515b', (tone - 1) * 0.04);
        fill(ctx, base, 0, 0, T, T);
        fill(ctx, '#3a4049', 0, 10, T, 1); fill(ctx, '#3a4049', 0, 21, T, 1); fill(ctx, '#3a4049', 10, 0, 1, T); fill(ctx, '#3a4049', 21, 0, 1, T);
        [[2, 2, 7, 7], [13, 13, 7, 7], [24, 24, 6, 6], [13, 2, 7, 7], [2, 24, 7, 6]].forEach(([x, y, w, h]) => fill(ctx, v13Shade('#58606b', (rnd() - 0.5) * 0.08), x, y, w, h));
        speckle(ctx, rnd, 14, ['#3f4650', '#565e69']);
        if (k === 0) { fill(ctx, '#1f2328', 14, 4, 4, 4); fill(ctx, '#3a3f47', 14, 4, 2, 1); fill(ctx, '#0d0f12', 15, 8, 3, 1); }
        if (k === 1) { fill(ctx, '#6b4a2a', 25, 12, 3, 2); fill(ctx, '#8a5a30', 25, 12, 1, 1); }
        if (k === 2) { ctx.globalAlpha = 0.45; blot(ctx, rnd, 6 + Math.floor(rnd() * 20), 6 + Math.floor(rnd() * 20), 3, '#7a5a3a', 0.7); ctx.globalAlpha = 1; }
    });

    // rubble (blocked debris tiles): slabs with lit tops, broken masonry, twisted rebar
    V.rubble = make(9, 71, (ctx, tone, k, rnd) => {
        fill(ctx, v13Shade('#1a1d22', (tone - 1) * 0.06), 0, 0, T, T);
        const cols = ['#4c423c', '#61544d', '#3e3632', '#554b45', '#5a5f66', '#6e7681'];
        for (let i = 0; i < 11; i++) {
            const w = 4 + Math.floor(rnd() * 9), h = 3 + Math.floor(rnd() * 7), x = Math.floor(rnd() * (T - w)), y = Math.floor(rnd() * (T - h));
            const c = cols[Math.floor(rnd() * cols.length)];
            fill(ctx, '#0f1114', x + 1, y + 1, w, h);
            fill(ctx, c, x, y, w, h);
            fill(ctx, v13Shade(c, 0.15), x, y, w, 1);
            fill(ctx, v13Shade(c, -0.2), x, y + h - 1, w, 1);
        }
        for (let i = 0; i < 3; i++) { const x = Math.floor(rnd() * 26), y = Math.floor(rnd() * 26); fill(ctx, rnd() < 0.5 ? '#8b949e' : '#a35d29', x, y, rnd() < 0.5 ? 6 : 1, rnd() < 0.5 ? 1 : 5); }
        speckle(ctx, rnd, 20, ['#2a2d31', '#7d746b']);
    });

    // bridge decks: concrete with expansion joints, worn lane dashes (same markings as before)
    const deck = (vertical, salt) => make(9, salt, (ctx, tone, k, rnd) => {
        const base = v13Shade('#2a2f37', (tone - 1) * 0.045);
        fill(ctx, base, 0, 0, T, T);
        speckle(ctx, rnd, 40, ['#23282f', '#30363e']);
        fill(ctx, '#3a414b', vertical ? 0 : 0, 0, vertical ? T : 1, vertical ? 1 : T);
        fill(ctx, '#3a414b', vertical ? 0 : 16, vertical ? 16 : 0, vertical ? T : 1, vertical ? 1 : T);
        if (k === 0) { fill(ctx, '#1b1f25', vertical ? 0 : 8, vertical ? 8 : 0, vertical ? T : 1, vertical ? 1 : T); }
        const a = 0.25 + (k * 0.05) + tone * 0.02;
        ctx.fillStyle = `rgba(230, 237, 243, ${a})`;
        if (vertical) { ctx.fillRect(15, 3, 2, 10); ctx.fillRect(15, 19, 2, 10); } else { ctx.fillRect(3, 15, 10, 2); ctx.fillRect(19, 15, 10, 2); }
        if (k === 2) crack(ctx, rnd, Math.floor(rnd() * T), Math.floor(rnd() * 8), 10, '#1b1f25', null);
    });
    V.bridge_h = deck(false, 83);
    V.bridge_v = deck(true, 89);

    // ---------------------------------------------------------------- edge transitions -----------------------
    // drawn on the tile that RECEIVES the edge; side = where the other terrain lies
    const sides = ['n', 's', 'w', 'e'];
    const edgeSet = (salt, painter, n = 2) => {
        const o = {};
        sides.forEach((s, si) => { o[s] = Array.from({ length: n }, (_, v) => createPixelCanvas(T, T, (ctx) => painter(ctx, s, v13Rng(v13Hash(si + 1, v + 1, salt))))); });
        return o;
    };
    // place (x along the edge, depth into the tile) for a side
    const at = (s, along, depth) => s === 'n' ? [along, depth] : (s === 's' ? [along, T - 1 - depth] : (s === 'w' ? [depth, along] : [T - 1 - depth, along]));
    const E = SpriteBank.tileEdges = {};
    // grass spilling over a paved edge
    E.grass = edgeSet(101, (ctx, s, rnd) => {
        for (let a = 0; a < T; a++) {
            const depth = Math.floor(rnd() * rnd() * 5);
            for (let dd = 0; dd <= depth; dd++) {
                const [x, y] = at(s, a, dd);
                fill(ctx, dd === depth ? (rnd() < 0.4 ? '#3f5235' : '#2d3f2a') : (rnd() < 0.5 ? '#223020' : '#253423'), x, y, 1, 1);
            }
            if (rnd() < 0.12) { const [x, y] = at(s, a, depth + 1); fill(ctx, '#3b3226', x, y, 1, 1); }
        }
    });
    // kerb stone on a sidewalk / plaza beside the road
    E.curb = edgeSet(103, (ctx, s, rnd) => {
        for (let a = 0; a < T; a++) {
            const chip = rnd() < 0.06;
            const [x0, y0] = at(s, a, 0), [x1, y1] = at(s, a, 1);
            fill(ctx, chip ? '#3a4049' : (a % 8 === 0 ? '#5a626d' : '#6b7380'), x0, y0, 1, 1);
            fill(ctx, '#565e69', x1, y1, 1, 1);
        }
    }, 1);
    // gutter shadow on the road beside a kerb
    E.gutter = edgeSet(107, (ctx, s, rnd) => {
        for (let a = 0; a < T; a++) {
            const [x0, y0] = at(s, a, 0), [x1, y1] = at(s, a, 1);
            fill(ctx, '#121418', x0, y0, 1, 1);
            if (rnd() < 0.5) fill(ctx, '#181b20', x1, y1, 1, 1);
            if (rnd() < 0.05) { const [x2, y2] = at(s, a, 2); fill(ctx, '#6b5232', x2, y2, 1, 1); }
        }
        if (rnd() < 0.5) { const a = 6 + Math.floor(rnd() * 18); for (let i = 0; i < 5; i++) { const [x, y] = at(s, a + i, 1); fill(ctx, i % 2 ? '#0d0f12' : '#2d333b', x, y, 1, 1); const [x2, y2] = at(s, a + i, 2); fill(ctx, i % 2 ? '#0d0f12' : '#2d333b', x2, y2, 1, 1); } }
    }, 2);
    // lapping foam where water meets land
    E.foam = edgeSet(109, (ctx, s, rnd) => {
        for (let a = 0; a < T; a++) {
            const depth = 1 + Math.floor(rnd() * 2.4);
            for (let dd = 0; dd < depth; dd++) {
                const [x, y] = at(s, a, dd);
                ctx.fillStyle = dd === 0 ? 'rgba(200, 228, 240, 0.55)' : 'rgba(120, 170, 200, 0.35)';
                ctx.fillRect(x, y, 1, 1);
            }
            if (rnd() < 0.15) { const [x, y] = at(s, a, depth + 1); ctx.fillStyle = 'rgba(230, 245, 255, 0.5)'; ctx.fillRect(x, y, 1, 1); }
        }
    });

    // ---------------------------------------------------------------- street props: weathering pass ---------
    // same keys & sizes; adds body shading, rust / soot, cracked glass and flat tyres on top of the existing art
    const weather = (key, salt) => {
        const spr = SpriteBank[key];
        if (!spr) return;
        const ctx = spr.getContext('2d');
        const rnd = v13Rng(salt);
        const w = spr.width, h = spr.height;
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'; ctx.fillRect(0, 0, w, Math.max(2, Math.floor(h * 0.25)));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)'; ctx.fillRect(0, Math.floor(h * 0.72), w, h);
        for (let i = 0; i < Math.round(w * h / 40); i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(122, 70, 34, 0.55)' : 'rgba(20, 18, 16, 0.45)'; ctx.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1 + Math.floor(rnd() * 2), 1); }
        for (let i = 0; i < 3; i++) { ctx.fillStyle = 'rgba(201, 232, 255, 0.55)'; ctx.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1, 1); }
        ctx.restore();
        // flat tyres poking out at the four corners
        ctx.fillStyle = '#0b0d10';
        ctx.fillRect(5, 0, 5, 2); ctx.fillRect(w - 10, 0, 5, 2); ctx.fillRect(5, h - 2, 5, 2); ctx.fillRect(w - 10, h - 2, 5, 2);
    };
    weather('prop_taxi', 501); weather('prop_nypd', 503); weather('prop_bus', 507);
    const sub = SpriteBank.prop_subway;
    if (sub) {
        const ctx = sub.getContext('2d'), rnd = v13Rng(509);
        for (let i = 0; i < 18; i++) { ctx.fillStyle = rnd() < 0.5 ? '#1c2128' : '#3a3f47'; ctx.fillRect(4 + Math.floor(rnd() * 40), 4 + Math.floor(rnd() * 28), 1, 1); }
        ctx.fillStyle = '#6b5232'; ctx.fillRect(10, 26, 3, 1); ctx.fillRect(30, 12, 2, 1);
    }
}
