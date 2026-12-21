'use strict';
// V15 fix: veterancy rank badges — real insignia with their own silhouettes instead of a square plate.
//   1 Recruit   steel dog tag on a ball chain        5 Veteran  silver shield with a star
//   2 Private   one bronze chevron                   6 Elite    gold star between spread wings
//   3 Corporal  two bronze chevrons                  7 Hero     gold star medal on a ribbon, laurel wreath
//   4 Sergeant  three silver chevrons
// Every badge is VET_BADGE.w x VET_BADGE.h pixel art on a transparent ground: shapes are masks, `metal` bevels them (light
// from the upper left), and one dark outline follows the finished silhouette. Generated once per rank and cached;
// shared by the world view (veterancy-morale.js renderVetMorale) and the selection / group cards (vetBadgeHTML).
const VET_BADGE = { w: 21, h: 19 };
const VET_BADGE_CACHE = {};
const VET_BADGE_URLS = {};
const VET_METALS = {   // [highlight, light, base, shade, deep]
    steel:  ['#f4f7fa', '#c3ccd5', '#929da8', '#68727d', '#47505a'],
    bronze: ['#ffdba6', '#e8a45c', '#c07a38', '#8a5222', '#5d3514'],
    silver: ['#ffffff', '#dfe7ee', '#b3bfcb', '#7f8c99', '#56616d'],
    gold:   ['#fff6c8', '#ffd95e', '#e3a92b', '#a87212', '#6f480a'],
    navy:   ['#5f86bd', '#3d6195', '#2b4872', '#1e3353', '#152339'],
    leaf:   ['#c4e89a', '#86bd5c', '#5a9440', '#3c6a2c', '#28491f']
};

function vetBadgeSprite(lv) {
    lv = Math.max(1, Math.min(7, Math.round(lv) || 1));
    if (VET_BADGE_CACHE[lv]) return VET_BADGE_CACHE[lv];
    const W = VET_BADGE.w, H = VET_BADGE.h;
    const px = new Array(W * H).fill(null);
    const set = (x, y, col) => { if (x >= 0 && y >= 0 && x < W && y < H) px[y * W + x] = col; };
    const mask = (fn) => { const m = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fn(x, y)) m[y * W + x] = 1; return m; };
    const at = (m, x, y) => x >= 0 && y >= 0 && x < W && y < H && m[y * W + x] === 1;
    // bevelled metal: bright upper-left rim, dark lower-right rim, base in between
    const metal = (m, name) => {
        const M = VET_METALS[name];
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (!at(m, x, y)) continue;
            const up = at(m, x, y - 1), lf = at(m, x - 1, y), dn = at(m, x, y + 1), rt = at(m, x + 1, y);
            set(x, y, !up && !lf ? M[0] : (!up ? M[1] : (!dn && !rt ? M[4] : (!dn ? M[3] : (!lf ? M[1] : (!rt ? M[3] : M[2]))))));
        }
    };
    // filled polygon (4x4 samples per pixel, at least half covered)
    const poly = (pts) => mask((x, y) => {
        let n = 0;
        for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
            const qx = x + (sx + 0.5) / 4, qy = y + (sy + 0.5) / 4;
            let inside = false;
            for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
                const [xi, yi] = pts[i], [xj, yj] = pts[j];
                if ((yi > qy) !== (yj > qy) && qx < (xj - xi) * (qy - yi) / (yj - yi) + xi) inside = !inside;
            }
            if (inside) n++;
        }
        return n >= 8;
    });
    const starPts = (cx, cy, R, r) => { const p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r : R; p.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d]); } return p; };
    // faceted star: every arm has a lit left half and a shaded right half, like a struck metal star
    const star = (cx, cy, R, r, name) => {
        const M = VET_METALS[name], m = poly(starPts(cx, cy, R, r));
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (!at(m, x, y)) continue;
            const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
            const a = ((Math.atan2(dy, dx) + Math.PI / 2) / (Math.PI * 2 / 5) + 10.5) % 1;   // 0..1 across one arm, 0.5 = its ridge
            set(x, y, Math.hypot(dx, dy) < 1 ? M[0] : (a < 0.5 ? (dy < 0 ? M[0] : M[1]) : (dy > 0 ? M[3] : M[2])));
        }
        return m;
    };
    // a chevron "^" with cut ends: apex row `y`, half width 8, `t` px thick
    const chevron = (y, t, name) => metal(mask((x, py) => { const d = Math.abs(x - 10), top = y + Math.round(d * 0.72); return d <= 8 && py >= top && py < top + t; }), name);
    const rows = (x0, y0, art, pal) => art.forEach((row, ry) => [...row].forEach((ch, rx) => { if (pal[ch]) set(x0 + rx, y0 + ry, pal[ch]); }));

    if (lv === 1) {
        // ball chain loop + dog tag with two stamped lines
        const S = VET_METALS.steel;
        [[8, 5], [7, 3], [8, 1], [10, 1], [12, 1], [13, 3], [12, 5]].forEach(([x, y], i) => set(x, y, i % 2 ? S[1] : S[2]));
        [[7, 4], [7, 2], [9, 1], [11, 1], [13, 2], [13, 4]].forEach(([x, y]) => set(x, y, S[3]));
        metal(mask((x, y) => x >= 6 && x <= 14 && y >= 6 && y <= 17 && !((x === 6 || x === 14) && (y === 6 || y === 17))), 'steel');
        set(10, 7, '#1a2027'); set(10, 8, S[1]);                                   // chain hole
        for (const [y, n] of [[10, 5], [12, 5], [14, 3]]) for (let i = 0; i < n; i++) set(8 + i, y, S[4]);
    } else if (lv === 2) chevron(5, 4, 'bronze');
    else if (lv === 3) { chevron(2, 4, 'bronze'); chevron(8, 4, 'bronze'); }
    else if (lv === 4) { chevron(1, 3, 'silver'); chevron(5, 3, 'silver'); chevron(9, 3, 'silver'); }
    else if (lv === 5) {
        // heater shield: silver frame, navy field, silver star
        const shield = (o) => poly([[2.5 + o, 1.5 + o], [8 + o * 0.3, 2.4 + o], [10.5, 1 + o], [13 - o * 0.3, 2.4 + o], [18.5 - o, 1.5 + o], [18.5 - o, 9.5], [15.6 - o * 0.8, 14.4 - o * 0.5], [10.5, 18 - o * 1.2], [5.4 + o * 0.8, 14.4 - o * 0.5], [2.5 + o, 9.5]]);
        metal(shield(0), 'silver');
        metal(shield(1.8), 'navy');
        rows(6, 5, ['....a....', '...aab...', 'aaaaabbbb', '.aaaabbb.', '..aabbb..', '..aa.bb..', '.aa...bb.'], { a: VET_METALS.silver[0], b: VET_METALS.silver[2] });
    } else if (lv === 6) {
        // spread wings behind a gold star: three feathers a side
        const wing = ['ab.......', 'aaab.....', 'baaaab...', '.cbaaaab.', '.aaccaaaa', '.baaabcaa', '..cbaaaba', '...aacbaa', '...cbaaca', '.....cbbc'];
        const G = VET_METALS.silver;
        rows(0, 4, wing, { a: G[0], b: G[2], c: G[3] });
        rows(12, 4, wing.map(r => [...r].reverse().join('')), { a: G[1], b: G[2], c: G[3] });
        star(10.5, 10, 6.6, 2.9, 'gold');
    } else {
        // ribbon, laurel wreath, gold star medal
        const RB = [['#f0645a', '#c8362e'], ['#f4f0e6', '#d6cfbf'], ['#4a7fc4', '#2f5a96']];
        for (let y = 0; y < 5; y++) for (let x = 6; x <= 14; x++) set(x, y, RB[x < 9 ? 0 : (x < 12 ? 1 : 2)][y > 2 ? 1 : 0]);
        const L = VET_METALS.leaf;
        const leaves = [[2, 6, 1], [3, 6, 0], [1, 8, 1], [2, 8, 0], [3, 9, 2], [1, 10, 1], [2, 11, 1], [1, 11, 3], [3, 12, 0], [2, 13, 2], [3, 14, 1], [4, 14, 0], [4, 15, 2], [5, 16, 1], [6, 16, 1], [6, 17, 3], [7, 17, 2], [8, 17, 1],
            [2, 7, 2], [2, 9, 2], [2, 10, 2], [2, 12, 3], [3, 13, 3], [5, 15, 3]];
        for (const [x, y, k] of leaves) { set(x, y, L[k]); set(20 - x, y, L[Math.min(4, k + 1)]); }
        set(9, 17, VET_METALS.gold[1]); set(10, 17, VET_METALS.gold[0]); set(11, 17, VET_METALS.gold[3]);
        star(10.5, 11, 7, 3, 'gold');
    }

    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let col = px[y * W + x];
        if (!col) {   // outline: every empty pixel that touches the badge
            const n = (dx, dy) => { const X = x + dx, Y = y + dy; return X >= 0 && Y >= 0 && X < W && Y < H && !!px[Y * W + X]; };
            if (n(1, 0) || n(-1, 0) || n(0, 1) || n(0, -1)) col = '#0d1015';
        }
        if (col) { c.fillStyle = col; c.fillRect(x, y, 1, 1); }
    }
    VET_BADGE_CACHE[lv] = cv;
    return cv;
}
