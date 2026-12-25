// ============================================================================
// owner request (V15): realistic armoured vehicles, helicopters and the B-2 Spirit
// ----------------------------------------------------------------------------
// These sprites are not painted flat: each one is a small RELIEF MODEL (SpriteRelief) — boxes with chamfered edges,
// polygons, cylinders and bodies of revolution with a height — that is lit from above at 4x resolution (surface normals,
// contact shadow where something taller stands next to it, worn light edges, dust low on the hull, glossy glass) and
// averaged down to the ordinary 1:1 pixel sprite with a crisp silhouette. Proportions follow the real machines.
//
// Same SpriteBank keys, canvas sizes, facing (+X), turret pivots, muzzle lengths, track / wheel rows and gun clip lines as
// before (VEHICLE_TRACK_ART, VEHICLE_WHEEL_ART, RECOIL_PROFILES, TURRET_PIVOTS, HUMVEE_CREW), so nothing in the simulation
// changes. initSpritesVehicles() is called from initSpritesHD() before the wrecks are generated from this art; the
// sprites-polish.js pass then adds the common outline. No Math.random (own hash noise): the art is the same every start.
// ============================================================================
class SpriteRelief {
    constructor(w, h) {
        this.w = w; this.h = h;
        const S = this.S = 4, n = w * S * h * S;
        this.W = w * S; this.H = h * S;
        this.z = new Float32Array(n).fill(-1);          // height in px above the ground, -1 = nothing here
        this.col = new Float32Array(n * 3);
        this.gloss = new Float32Array(n);
        this.flip = false;
        this.dust = 0;                                  // share of road dust on the low parts
    }
    static rgb(c) { const v = parseInt(c.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; }
    // run a drawing function for the near side and mirrored for the far side (the machine's centre line = canvas middle)
    both(fn) { fn(1); this.flip = !this.flip; fn(-1); this.flip = !this.flip; return this; }
    // core: every sample in the box; zf returns the height there or null; `paint` recolours what is already there
    put(x0, y0, x1, y1, zf, color, o = {}) {
        const S = this.S, [r, g, b] = SpriteRelief.rgb(color), a = o.a === undefined ? 1 : o.a;
        if (this.flip) { const t = this.h - y0; y0 = this.h - y1; y1 = t; }
        const ax = Math.max(0, Math.floor(x0 * S)), bx = Math.min(this.W, Math.ceil(x1 * S));
        const ay = Math.max(0, Math.floor(y0 * S)), by = Math.min(this.H, Math.ceil(y1 * S));
        for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) {
            const x = (i + 0.5) / S; let y = (j + 0.5) / S;
            if (this.flip) y = this.h - y;
            const z = zf(x, y);
            if (z === null) continue;
            const k = j * this.W + i, p = k * 3;
            if (o.paint) { if (this.z[k] < 0) continue; if (o.sink) this.z[k] -= o.sink; }
            else { if (z < this.z[k]) continue; this.z[k] = z; }
            this.col[p] += (r - this.col[p]) * a; this.col[p + 1] += (g - this.col[p + 1]) * a; this.col[p + 2] += (b - this.col[p + 2]) * a;
            this.gloss[k] = o.gloss || 0;
        }
        return this;
    }
    // box with chamfered edges (bevel px); slope: height change per px along x (a glacis, a windshield)
    box(x, y, w, h, z, c, o = {}) {
        const b = o.bevel === undefined ? 0.7 : o.bevel;
        return this.put(x, y, x + w, y + h, (px, py) => {
            if (px < x || py < y || px > x + w || py > y + h) return null;
            const d = Math.min(px - x, py - y, x + w - px, y + h - py);
            return z + (o.slope || 0) * (px - x) - Math.max(0, b - d) * 1.1;
        }, c, o);
    }
    // convex or concave polygon with chamfered edges
    poly(pts, z, c, o = {}) {
        const b = o.bevel === undefined ? 0.8 : o.bevel, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
        return this.put(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (px, py) => {
            let inside = false, d = 1e9;
            for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
                const [xi, yi] = pts[i], [xj, yj] = pts[j];
                if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
                const vx = xj - xi, vy = yj - yi, t = Math.max(0, Math.min(1, ((px - xi) * vx + (py - yi) * vy) / (vx * vx + vy * vy || 1)));
                d = Math.min(d, Math.hypot(px - xi - vx * t, py - yi - vy * t));
            }
            if (!inside) return null;
            return (typeof z === 'function' ? z(px, py, d) : z) - Math.max(0, b - d) * 1.1;
        }, c, o);
    }
    cylX(x0, x1, cy, r, z, c, o) { return this.put(x0, cy - r, x1, cy + r, (x, y) => { const d = y - cy; return x < x0 || x > x1 || Math.abs(d) > r ? null : z + Math.sqrt(r * r - d * d); }, c, o); }
    disc(cx, cy, r, z, c, o = {}) { return this.put(cx - r, cy - r, cx + r, cy + r, (x, y) => { const d = Math.hypot(x - cx, y - cy); return d > r ? null : z + (o.dome ? o.dome * Math.sqrt(1 - (d / r) * (d / r)) : -Math.max(0, 0.6 - (r - d))); }, c, o); }
    ring(cx, cy, r, w, z, c, o) { return this.put(cx - r, cy - r, cx + r, cy + r, (x, y) => { const d = Math.hypot(x - cx, y - cy); return d > r || d < r - w ? null : z; }, c, o); }
    // aircraft fuselage: stations [x, half width, height of the crown] nose to tail or tail to nose, z0 = belly line
    body(st, cy, z0, c, o = {}) {
        const s = st.slice().sort((a, b) => a[0] - b[0]), hw = Math.max(...s.map(q => q[1])), pw = o.square || 2;
        return this.put(s[0][0], cy - hw, s[s.length - 1][0], cy + hw, (x, y) => {
            let i = 0; while (i < s.length - 2 && x > s[i + 1][0]) i++;
            let t = Math.max(0, Math.min(1, (x - s[i][0]) / (s[i + 1][0] - s[i][0]))); t = t * t * (3 - 2 * t) * 0.5 + t * 0.5;
            const h = s[i][1] + (s[i + 1][1] - s[i][1]) * t, q = Math.abs(y - cy) / h;
            return q > 1 ? null : z0 + (s[i][2] + (s[i + 1][2] - s[i][2]) * t) * Math.pow(1 - Math.pow(q, pw), 1 / pw);
        }, c, o);
    }
    // colour on the surface that is already there (panel lines, glass, markings); sink = engraved
    paint(x, y, w, h, c, o = {}) { return this.put(x, y, x + w, y + h, (px, py) => px < x || py < y || px > x + w || py > y + h ? null : 0, c, Object.assign({ paint: true }, o)); }
    paintPoly(pts, c, o = {}) { return this.poly(pts, 0, c, Object.assign({ paint: true }, o)); }
    glass(x, y, w, h) { return this.paint(x, y, w, h, '#16222c', { gloss: 0.9 }); }
    grille(x, y, w, h, alongX) {
        this.paint(x, y, w, h, '#1d1f1c', { sink: 0.5 });
        if (alongX) for (let k = y + 0.5; k < y + h; k += 1.5) this.paint(x, k, w, 0.6, '#4b4f45');
        else for (let k = x + 0.5; k < x + w; k += 1.5) this.paint(k, y, 0.6, h, '#4b4f45');
        return this;
    }
    hatch(cx, cy, r, z, c) { return this.disc(cx, cy, r + 0.5, z, '#1c1e1a').disc(cx, cy, r, z + 0.9, c); }
    static noise(x, y) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    static smooth(x, y) {
        const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, n = SpriteRelief.noise, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
        return (n(i, j) * (1 - s) + n(i + 1, j) * s) * (1 - t) + (n(i, j + 1) * (1 - s) + n(i + 1, j + 1) * s) * t;
    }
    // camouflage patches on everything painted in the colour `from` so far
    camo(from, to, scale, cut, seed) {
        const [r, g, b] = SpriteRelief.rgb(from), [R, G, B] = SpriteRelief.rgb(to), S = this.S;
        for (let k = 0; k < this.z.length; k++) {
            const p = k * 3;
            if (this.z[k] < 0 || Math.abs(this.col[p] - r) + Math.abs(this.col[p + 1] - g) + Math.abs(this.col[p + 2] - b) > 3) continue;
            if (SpriteRelief.smooth((k % this.W) / S / scale + seed, Math.floor(k / this.W) / S / scale + seed) > cut) { this.col[p] = R; this.col[p + 1] = G; this.col[p + 2] = B; }
        }
        return this;
    }
    canvas() {
        const { W, H, S, z, col, gloss, w, h } = this, n = W * H, lit = new Float32Array(n * 3);
        const at = (i, j, z0) => i < 0 || j < 0 || i >= W || j >= H ? 0 : Math.max(0, z[j * W + i]);
        const L = [0.12, -0.42, 0.9], top = z.reduce((m, v) => Math.max(m, v), 1);
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
            const k = j * W + i, z0 = z[k];
            if (z0 < 0) continue;
            const lim = (v) => Math.max(-1.6, Math.min(1.6, v));
            const dx = lim((at(i + 1, j) - at(i - 1, j)) * S / 2), dy = lim((at(i, j + 1) - at(i, j - 1)) * S / 2);
            const len = Math.sqrt(dx * dx + dy * dy + 1), nx = -dx / len, ny = -dy / len, nz = 1 / len;
            const dif = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
            let around = 0, m = 0;   // contact shadow / worn edges: this height against its surroundings
            for (const R of [3, 6]) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) { around += Math.max(-2, Math.min(3, at(Math.round(i + a * R), Math.round(j + b * R)) - z0)); m++; }
            around /= m;
            let q = 0.36 + 0.80 * dif;
            q *= around > 0 ? 1 - Math.min(0.5, around * 0.42) : 1 + Math.min(0.14, -around * 0.10);
            q *= 0.94 + 0.12 * SpriteRelief.smooth(i / S / 3.5 + 11, j / S / 3.5 + 5);
            const sp = gloss[k] * (Math.pow(Math.max(0, nx * 0.06 - ny * 0.22 + nz * 0.97), 30) * 34 + 26 * Math.max(0, SpriteRelief.smooth(i / S / 1.6, j / S / 1.6 + 40) - 0.45));
            const dirt = this.dust * Math.max(0, 1 - z0 / (top * 0.75)) * (0.5 + 0.8 * SpriteRelief.smooth(i / S / 2.2 + 70, j / S / 2.2));
            const p = k * 3;
            lit[p] = (col[p] + (134 - col[p]) * dirt) * q + sp * 0.8;
            lit[p + 1] = (col[p + 1] + (118 - col[p + 1]) * dirt) * q + sp;
            lit[p + 2] = (col[p + 2] + (90 - col[p + 2]) * dirt) * q + sp * 1.25;
        }
        return createPixelCanvas(w, h, (ctx) => {
            const img = ctx.createImageData(w, h);
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                let r = 0, g = 0, b = 0, c = 0;
                for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = (y * S + j) * W + x * S + i; if (z[k] < 0) continue; r += lit[k * 3]; g += lit[k * 3 + 1]; b += lit[k * 3 + 2]; c++; }
                if (c < S * S * 0.45) continue;
                const p = (y * w + x) * 4;
                img.data[p] = r / c; img.data[p + 1] = g / c; img.data[p + 2] = b / c; img.data[p + 3] = 255;
            }
            ctx.putImageData(img, 0, 0);
        });
    }
}

function initSpritesVehicles() {
    const make = (w, h, fn, dust = 0) => { const m = new SpriteRelief(w, h); m.dust = dust; fn(m); return m.canvas(); };
    const STEEL = '#3b3f42', BLACK = '#202224', RUBBER = '#2a2b2a';
    // ---- shared running gear & fittings -------------------------------------------------------------------------
    const wheels = (m, xs, w = 8) => m.both(() => { for (const x of xs) { m.box(x, 1, w, 4.4, 3, RUBBER, { bevel: 1.2 }); for (let t = x + 1; t < x + w - 0.5; t += 1.6) m.paint(t, 1, 0.6, 1.5, '#121312', { sink: 0.6 }); } });
    const tracks = (m, x, w, th) => m.both(() => { m.box(x, 1, w, th, 2.6, '#34332f', { bevel: 1 }); for (let t = x + 0.8; t < x + w - 0.6; t += 2) { m.paint(t, 1, 0.8, th, '#171716', { sink: 0.8 }); m.paint(t + 1, 2.4, 0.7, 1, '#6a645a'); } });
    const lamps = (m, x, y) => m.both(() => { m.box(x, y, 1.4, 2, 5, '#24261f', { bevel: 0 }); m.paint(x + 0.4, y + 0.2, 1, 1.6, '#fff0b8', { gloss: 0.6 }); });
    const tails = (m, x, y) => m.both(() => m.paint(x, y, 1, 1.8, '#c8352c'));
    const jerry = (m, x, y, z, c) => { m.box(x, y, 2.6, 1.8, z, c, { bevel: 0.4 }); m.paint(x + 1.1, y, 0.4, 1.8, '#23251f'); };
    const whip = (m, x, y, z) => { m.disc(x, y, 0.9, z, '#17191a'); m.box(x - 5, y - 0.2, 5, 0.45, z, '#17191a', { bevel: 0 }); };   // tied-down antenna

    // ==================================================== ARMOURED VEHICLES ======================================
    const OLIVE = '#66704d', OLIVE_D = '#4d5639', TAN = '#a08e67', TAN_D = '#82724f';
    // M1114 up-armoured Humvee: broad flat bonnet, upright split windshield, armoured cab, sloped cargo hatch
    SpriteBank.veh_humvee = make(40, 28, (m) => {
        wheels(m, [7, 25]);
        m.box(3, 4, 34, 20, 5, OLIVE, { bevel: 1 });
        m.box(26, 4.6, 10, 18.8, 6.4, OLIVE, { slope: -0.12 });                                   // bonnet
        m.grille(29, 10.5, 4.5, 7, false);
        m.both(() => { m.paint(27.5, 8.6, 7.5, 0.5, OLIVE_D, { sink: 0.4 }); m.box(24.5, 2.2, 1.6, 2.4, 6, BLACK, { bevel: 0.3 }); });   // bonnet seams, mirrors
        m.box(36, 5.5, 1.8, 17, 4.2, STEEL, { bevel: 0.4 }); m.box(36.6, 11.5, 1.6, 5, 5, BLACK);     // bumper & winch
        m.box(4, 5, 7, 18, 8.4, OLIVE, { bevel: 1.4 });                                           // sloped hatch
        m.box(9.5, 4.6, 14.5, 18.8, 9.6, OLIVE, { bevel: 1.1 });                                  // armoured roof
        m.box(23.2, 5.4, 3.2, 17.2, 9.4, OLIVE_D, { slope: -1, bevel: 0.2 });
        m.both(() => m.glass(23.7, 6.2, 2.3, 7.1));                                               // two armoured panes
        m.ring(16, 14, 6.4, 1, 10, '#2c2f27');                                                    // gun ring
        m.paint(10, 14, 0.5, 0.5, BLACK); m.both(() => { m.paint(13.2, 4.8, 0.5, 2.2, OLIVE_D, { sink: 0.5 }); });
        jerry(m, 4.4, 7, 9.6, '#59603f'); jerry(m, 4.4, 19, 9.6, '#59603f');
        m.disc(6.4, 14, 3.3, 9.4, RUBBER); m.disc(6.4, 14, 1.5, 9.8, '#7b7d72');                   // spare wheel
        whip(m, 9, 21.5, 10.6);
        m.camo(OLIVE, '#59603f', 5, 0.56, 3); lamps(m, 35.2, 5.6); tails(m, 3.2, 5.6);
    }, 0.22);
    // MaxxPro-style MRAP: blunt bonnet, tall slab-sided troop box with thick side windows, roof hatches
    SpriteBank.veh_mrap = make(44, 30, (m) => {
        wheels(m, [7, 18, 29]);
        m.box(3, 4.6, 38, 20.8, 5, TAN_D, { bevel: 0.8 });
        m.box(34, 6, 7, 18, 7.4, TAN, { slope: -0.18 }); m.grille(36, 11, 3.6, 8, false);             // bonnet & radiator
        m.box(41, 5.6, 1.6, 18.8, 4.6, STEEL, { bevel: 0.3 });
        m.poly([[4, 6], [6, 4], [30, 4], [32, 6], [32, 24], [30, 26], [6, 26], [4, 24]], 11, TAN, { bevel: 1.6 });   // V-hull troop box
        m.box(31, 5.6, 3.6, 18.8, 10.6, TAN_D, { slope: -0.9, bevel: 0.2 });
        m.both(() => { m.glass(31.6, 6.6, 2.6, 7.6); for (const x of [9, 15, 21]) { m.paint(x, 4.4, 3.4, 1.1, '#1b262d', { gloss: 0.8 }); } m.box(29.6, 2, 1.8, 2.6, 8, BLACK, { bevel: 0.3 }); });
        m.hatch(11, 11, 2.4, 11, TAN_D); m.hatch(11, 19, 2.4, 11, TAN_D);
        m.ring(20, 14, 5, 0.9, 11.3, '#4d452f');
        m.box(25.5, 18.5, 3.6, 4, 12.4, '#6e6247'); m.paint(26, 19, 0.5, 3, BLACK);                    // air conditioning unit
        m.box(26, 8, 2, 2, 12.6, '#33352f', { bevel: 0.3 });                                         // jammer mast base
        m.paint(4.6, 14.6, 1.6, 0.6, BLACK); m.box(2, 10, 1.4, 10, 5, '#514933', { bevel: 0.3 });        // rear door & step
        whip(m, 8, 23, 12); m.camo(TAN, '#93825c', 6, 0.55, 9); lamps(m, 40, 6.6); tails(m, 3.4, 6);
    }, 0.25);
    // Stryker ICV: wedge nose, eight wheels, engine grille front right, stowage along the flanks, rear troop hatches
    SpriteBank.veh_stryker = make(48, 30, (m) => {
        wheels(m, [6, 15, 26, 35]);
        m.poly([[3, 5], [36, 5], [45.6, 9.5], [45.6, 20.5], [36, 25], [3, 25]], (x) => 7.6 - Math.max(0, x - 33) * 0.34, '#5f6b52', { bevel: 1.3 });
        m.poly([[4.5, 7], [33, 7], [35, 9], [35, 21], [33, 23], [4.5, 23]], 9, '#5f6b52', { bevel: 1 });
        m.grille(28, 16, 6, 5.6, true); m.box(36, 17.5, 3.6, 2.6, 7.6, '#4a5340', { bevel: 0.5 });      // engine bay, exhaust
        m.hatch(31.5, 11, 2.3, 9, '#535e47'); m.box(34.2, 9.6, 1, 3, 10, '#22303a', { bevel: 0, gloss: 0.8 });   // driver & periscopes
        m.ring(24, 15, 5.6, 0.9, 9.4, '#373e30');
        m.poly([[6, 8.6], [14, 8.6], [14, 14.4], [6, 14.4]], 10, '#566149'); m.poly([[6, 15.6], [14, 15.6], [14, 21.4], [6, 21.4]], 10, '#566149');   // rear hatches
        m.both(() => {
            m.paint(7, 9.4, 0.6, 4, BLACK); for (const [x, c] of [[8, '#6f6a4c'], [12.5, '#585d42'], [17, '#7a7050'], [22, '#4f5a45']]) m.box(x, 5.2, 4, 2, 9.6, c, { bevel: 0.5 });   // packs strapped on the rails
            m.paint(37, 9.6, 6, 0.5, '#444e3a', { sink: 0.4 });
        });
        m.box(43.4, 13, 2, 4, 5.4, STEEL, { bevel: 0.4 });
        whip(m, 8, 22.4, 11); m.camo('#5f6b52', '#525d45', 5.5, 0.55, 17); lamps(m, 42.6, 8.6); tails(m, 3.2, 6);
    }, 0.22);
    // M2 Bradley: reactive-armour side skirts, trim vane on the glacis, grille beside the driver, troop hatch aft
    SpriteBank.veh_bradley = make(48, 32, (m) => {
        tracks(m, 3, 42, 5);
        m.poly([[4, 5], [38, 5], [44.6, 7], [44.6, 25], [38, 27], [4, 27]], (x) => 7.4 - Math.max(0, x - 35) * 0.42, OLIVE, { bevel: 1 });
        m.both(() => { for (let x = 6; x < 36; x += 5) m.box(x, 4.3, 4.6, 2.6, 8.4, '#5a6343', { bevel: 0.6 }); });   // ERA tiles
        m.poly([[6, 7.4], [34, 7.4], [36, 9], [36, 23], [34, 24.6], [6, 24.6]], 9, OLIVE, { bevel: 0.9 });
        m.box(37, 9, 4.4, 14, 7.8, '#5a6343', { slope: -0.4, bevel: 0.5 });                          // trim vane
        m.hatch(32.6, 11.6, 2.2, 9, OLIVE_D); m.box(35, 10, 0.9, 3.4, 10, '#22303a', { bevel: 0, gloss: 0.8 });
        m.grille(30.4, 16.4, 4.8, 6.4, true);
        m.box(7, 10.5, 6.4, 11, 10, '#5a6343', { bevel: 0.8 }); m.paint(7.8, 15.8, 5, 0.5, BLACK);     // troop hatch
        m.box(2.2, 8, 2.4, 6.4, 7, '#6d6749', { bevel: 0.6 }); m.box(2.2, 17.6, 2.4, 6.4, 7, '#5b5f42', { bevel: 0.6 });   // bustle packs
        whip(m, 9, 23.4, 11); m.camo(OLIVE, '#59613f', 6, 0.55, 23); lamps(m, 42.6, 7.6); tails(m, 4.4, 7);
    }, 0.24);
    // M1A2 Abrams: long shallow glacis with the centre driver's hatch, skirts over the tracks, turbine deck with grilles
    SpriteBank.veh_abrams = make(54, 34, (m) => {
        tracks(m, 3, 48, 6);
        m.poly([[4, 7], [44, 7], [49.6, 9], [49.6, 25], [44, 27], [4, 27]], (x) => 7 - Math.max(0, x - 36) * 0.30, TAN, { bevel: 0.9 });
        m.both(() => { m.box(8, 4.6, 38, 3, 7.2, TAN, { bevel: 0.8 }); for (let x = 14; x < 46; x += 6.4) m.paint(x, 4.6, 0.5, 3, '#4f4530', { sink: 0.7 }); });   // side skirts
        m.box(5, 8.6, 13, 16.8, 8, TAN, { bevel: 0.7 });                                          // engine deck
        m.both(() => m.grille(6.4, 9.8, 6, 6, true)); m.box(13.5, 11, 3, 12, 8.8, TAN_D, { bevel: 0.6 });
        m.grille(3.4, 11, 1.8, 12, false);                                                       // turbine exhaust
        m.ring(23, 17, 10.4, 1, 7.6, '#4a412d');
        m.poly([[37, 14], [41, 14.6], [41, 19.4], [37, 20]], 7.6, TAN_D, { bevel: 0.7 }); m.both(() => m.paint(40.2, 14.9, 0.9, 1.7, '#22303a', { gloss: 0.8 }));   // driver
        m.both(() => { m.box(46.6, 9.4, 2, 1.6, 5.4, STEEL, { bevel: 0.3 }); m.paint(43, 9.6, 0.5, 6, '#6e6044', { sink: 0.4 }); });   // tow hooks, plate seam
        m.camo(TAN, '#907f5a', 6.5, 0.55, 31); lamps(m, 47.4, 11.4); tails(m, 4.2, 9);
    }, 0.26);
    // M142-style rocket truck: armoured cab at the front, ladder frame and launcher bed with stabilisers aft
    SpriteBank.veh_rockettruck = make(50, 30, (m) => {
        wheels(m, [6, 16, 36]);
        m.box(3, 6.6, 32, 16.8, 4.6, OLIVE_D, { bevel: 0.7 });
        m.both(() => { m.box(4, 8, 30, 1.6, 6, '#3c4230', { bevel: 0.4 }); m.box(3, 4.4, 4, 2.6, 5.4, STEEL, { bevel: 0.5 }); m.box(26, 4.6, 7, 3, 6.4, OLIVE, { bevel: 0.6 }); });   // frame rails, stabiliser jacks, tool boxes
        for (let x = 7; x < 33; x += 4) m.box(x, 9, 1.2, 12, 5.8, '#3c4230', { bevel: 0.3 });
        m.disc(20, 15, 6, 6.4, '#454b37');                                                       // traversing ring
        m.poly([[34.6, 5], [44, 5], [47, 7], [47, 23], [44, 25], [34.6, 25]], 10, OLIVE, { bevel: 1.2 });
        m.box(43.2, 6.4, 3, 17.2, 9.6, OLIVE_D, { slope: -0.9, bevel: 0.2 });
        m.both(() => { m.glass(43.6, 7.2, 2.2, 7.2); m.box(42.4, 2.4, 1.6, 2.8, 7, BLACK, { bevel: 0.3 }); });
        m.hatch(38.6, 11, 2.3, 10, OLIVE_D); m.box(35.6, 17.5, 3.6, 4.6, 11.2, '#59603f');              // roof hatch & filter box
        m.box(46.8, 6.2, 1.5, 17.6, 4.4, STEEL, { bevel: 0.3 });
        m.paint(3.2, 11, 1, 8, '#b98a2c'); whip(m, 40, 22.6, 11);
        m.camo(OLIVE, '#59603f', 5, 0.56, 41); lamps(m, 45.8, 5.6); tails(m, 3.2, 8.4);
    }, 0.22);
    // M113-type flame carrier: boxy aluminium hull, trim vane, twin red fuel tanks and feed pipes to the turret
    SpriteBank.veh_flameapc = make(44, 32, (m) => {
        tracks(m, 3, 38, 5);
        m.poly([[4, 5.4], [35, 5.4], [40.6, 7.4], [40.6, 24.6], [35, 26.6], [4, 26.6]], (x) => 8 - Math.max(0, x - 32) * 0.45, '#6b6a48', { bevel: 1 });
        m.box(34.4, 9, 4.4, 14, 7.8, '#59583a', { slope: -0.45, bevel: 0.5 });
        m.both(() => {
            m.cylX(6, 15.6, 10.6, 2.9, 8, '#a5302a', { gloss: 0.35 }); m.paint(8, 7, 0.7, 7, '#5c1a17'); m.paint(13, 7, 0.7, 7, '#5c1a17'); m.paint(10, 7, 1.4, 7, '#d9a53a');   // tanks
            m.box(15.4, 11.6, 6, 0.9, 9.4, '#8f9396', { bevel: 0 });                                  // feed pipe
            m.paint(5, 5.8, 28, 0.5, '#4b4a30', { sink: 0.4 });
        });
        m.grille(28.6, 18, 4, 5, true); m.hatch(31, 10.6, 2, 8, '#59583a'); m.box(33.2, 9.2, 0.8, 2.8, 9, '#22303a', { bevel: 0, gloss: 0.8 });
        m.ring(26, 16, 7, 1, 8.5, '#3b3a25');
        m.camo('#6b6a48', '#5d5c3c', 5, 0.55, 47); lamps(m, 38.8, 7.8); tails(m, 4.2, 7.4);
    }, 0.24);
    // M548-type tracked supply carrier: open cargo bay with crates and drums (logistics stripe kept), armoured cab
    SpriteBank.veh_trackedsupply = make(46, 30, (m) => {
        tracks(m, 2, 42, 5);
        m.box(3, 5, 40, 20, 5.4, '#5b6549', { bevel: 0.9 });
        m.box(4, 6, 29, 18, 8.6, '#4a533b', { bevel: 0.6 }); m.put(5.4, 7.4, 31.6, 22.6, () => 0, '#2c3123', { paint: true, sink: 3.4 });
        const crates = [[6, 8], [12, 8], [18, 8], [24.5, 8], [6, 17], [12, 17], [18, 17]];
        crates.forEach(([x, y], i) => { m.box(x, y, 5.2, 5, 7.4 + (i % 3), i % 2 ? '#8a6c43' : '#77683f', { bevel: 0.5 }); m.paint(x + 2.2, y, 0.8, 5, '#4f3d24'); });
        for (const y of [18, 21.2]) m.disc(26, y - 0.6, 1.7, 8, '#3f6d92', { dome: 0.6 });
        m.box(4, 14, 28.5, 1.8, 9.4, '#c0912f', { bevel: 0.3 });
        m.poly([[33, 5.6], [40, 5.6], [42.4, 7.4], [42.4, 22.6], [40, 24.4], [33, 24.4]], 9.6, '#5b6549', { bevel: 1.1 });
        m.box(39, 7, 2.8, 16, 9.2, '#454d37', { slope: -0.9, bevel: 0.2 }); m.both(() => m.glass(39.4, 7.8, 2, 6.8));
        m.hatch(36, 11, 1.9, 9.6, '#454d37'); lamps(m, 41.8, 6.4); tails(m, 3.2, 6.4);
        m.camo('#5b6549', '#4e573e', 5, 0.55, 53);
    }, 0.22);

    // ---- turrets: mount + sliding gun (nothing of a gun lies behind its RECOIL_PROFILES clip line) ---------------
    const turret = (type, w, h, body, gun) => {
        const b = SpriteBank['veh_' + type + '_turretBody'] = make(w, h, body, 0.08);
        const g = SpriteBank['veh_' + type + '_gun'] = make(w, h, gun);
        SpriteBank['veh_' + type + '_turret'] = createPixelCanvas(w, h, (ctx) => { ctx.drawImage(b, 0, 0); ctx.drawImage(g, 0, 0); });
    };
    turret('abrams', 64, 24, (m) => {
        m.box(15, 4.4, 5, 15.2, 5, '#3c382a', { bevel: 0.4 });                                       // bustle rack with stowage
        for (const [y, c] of [[5.4, '#6f6a4c'], [9.2, '#5a5c42'], [13, '#7b7052'], [16.4, '#57523a']]) m.box(15.6, y, 3.8, 3, 6.4, c, { bevel: 0.6 });
        m.poly([[19, 2.2], [35, 2], [43, 7], [43, 17], [35, 22], [19, 21.8]], (x) => 8.4 - Math.max(0, x - 34) * 0.18, TAN, { bevel: 1.2 });   // arrow-shaped cheeks
        m.paint(27.6, 2.6, 0.5, 18.8, '#6e6044', { sink: 0.5 }); m.both(() => { m.paint(20, 5, 7, 0.5, '#6e6044', { sink: 0.4 }); m.box(33.4, 3.4, 3.4, 1.6, 9.2, '#3a3c38', { bevel: 0.3 }); for (let x = 33.8; x < 36.6; x += 1.1) m.paint(x, 3.7, 0.5, 0.9, '#111'); });   // blow-off panels, smoke launchers
        m.hatch(28.6, 15.6, 2.8, 8.6, TAN_D); m.ring(28.6, 15.6, 3.6, 0.6, 9.4, '#2b2f30');              // commander's cupola
        m.hatch(28.4, 8, 2.3, 8.6, TAN_D);
        m.box(28, 15.1, 7, 1, 11, '#1b1d1e', { bevel: 0.2 }); m.box(27, 14.4, 2.6, 2.4, 10.8, '#3a3d3a', { bevel: 0.4 });   // cupola .50 cal
        m.box(33.4, 13.6, 3, 3.4, 10, '#7c6d4c', { bevel: 0.5 }); m.paint(35.6, 14.2, 0.7, 2.2, '#26506b', { gloss: 1 });   // gunner's sight
        m.disc(24, 6, 1.7, 10, '#6a5e42'); m.paint(23.4, 5.2, 1.6, 0.6, '#26506b');                     // independent thermal viewer
        m.box(37, 8.4, 5.4, 7.2, 8, '#6b5e42', { bevel: 0.8 });                                      // mantlet
        whip(m, 21.6, 19.4, 10); whip(m, 21.6, 4.4, 10); m.camo(TAN, '#907f5a', 6, 0.55, 61);
    }, (m) => {
        m.cylX(39.2, 63.4, 12, 1.7, 6, '#7d6f50'); m.cylX(39.2, 44, 12, 2.4, 6, '#6b5e42');
        m.cylX(49.4, 54.4, 12, 2.4, 6, '#6f6247'); m.paint(46.6, 9, 0.5, 6, '#3d3626'); m.paint(57.4, 9, 0.5, 6, '#3d3626');   // bore evacuator, thermal sleeve bands
        m.cylX(61.6, 63.8, 12, 2, 6, '#2c2c28');
    });
    turret('humvee', 44, 12, (m) => {
        m.disc(22, 6, 5.4, 4, '#33372c'); m.disc(22, 6, 3.8, 3.2, '#1a1c18'); m.paint(18.4, 2.6, 7.2, 6.8, '#1a1c18', { sink: 1 });
        m.both(() => m.box(20, 0.6, 5.4, 1.3, 7, OLIVE_D, { bevel: 0.3 })); m.box(24.6, 1, 1.4, 3, 7.6, OLIVE, { bevel: 0.3 }); m.box(24.6, 8, 1.4, 3, 7.6, OLIVE, { bevel: 0.3 });   // gunner's armour kit
    }, (m) => {
        m.box(22.2, 4.4, 7, 3.2, 7, '#2d3032', { bevel: 0.6 }); m.box(23.6, 7.4, 3.6, 2.4, 6.4, '#6a6b3f', { bevel: 0.4 }); m.paint(24, 7.3, 2.6, 0.7, '#c99a35');   // receiver, ammo can & belt
        m.cylX(29, 38, 6, 0.9, 6.4, '#393d40'); m.cylX(29, 32, 6, 1.4, 6, '#2d3032'); m.cylX(36.6, 38, 6, 1.4, 6, '#1d1f20');
    });
    const rws = (type, w, x0, gunX, end, cy) => turret(type, w, 10, (m) => {
        m.disc(x0 + 4, 5, 3.9, 3, '#2f3331'); m.box(x0 + 0.6, 1.4, 5.6, 7.2, 6, '#474c45', { bevel: 0.7 });
        m.box(x0 + 2.4, 0.8, 4.6, 2, 7.4, '#3a3e3b', { bevel: 0.4 }); m.paint(x0 + 6, 1, 0.9, 1.5, '#4d93bd', { gloss: 1 });   // stabilised optic
    }, (m) => {
        m.box(gunX + 0.2, cy - 1.5, 6, 3, 7.6, '#2b2e30', { bevel: 0.5 }); m.box(gunX + 1.4, cy + 1.4, 3, 2, 7, '#6a6b3f', { bevel: 0.4 });
        m.cylX(gunX + 6, end, cy, 0.9, 7, '#3b3f42'); m.cylX(end - 1.8, end, cy, 1.4, 6.6, '#1d1f20');
    });
    rws('mrap', 36, 14, 16, 32, 5); rws('stryker', 40, 15, 18, 36, 5);
    turret('bradley', 52, 20, (m) => {
        m.poly([[16.4, 4], [20, 1.2], [30, 1], [35, 5], [35, 15], [30, 19], [20, 18.8], [16.4, 16]], 7.6, OLIVE, { bevel: 1.4 });
        m.box(22, 0.4, 9.6, 3.6, 9.4, '#59603f', { bevel: 0.8 }); m.paint(30.6, 0.8, 0.9, 2.8, BLACK); m.paint(23, 2, 7.6, 0.4, '#3f4630', { sink: 0.4 });   // TOW box launcher
        m.hatch(23.6, 12.8, 2.5, 7.8, OLIVE_D); m.hatch(23.4, 6.8, 2, 7.8, OLIVE_D);
        m.box(28.6, 13, 3.4, 3.4, 9.4, '#4c5439', { bevel: 0.5 }); m.paint(31.2, 13.6, 0.8, 2.2, '#4d93bd', { gloss: 1 });   // gunner's sight
        m.box(15, 6, 2.4, 8, 6.8, '#6d6749', { bevel: 0.6 }); whip(m, 19, 16.4, 9); m.camo(OLIVE, '#59613f', 5, 0.55, 71);
    }, (m) => {
        m.box(28.2, 7.4, 7, 5.2, 7.8, '#3b402f', { bevel: 0.7 }); m.cylX(35, 50, 10, 1.1, 7, '#3a3e40'); m.cylX(35, 40, 10, 1.7, 6.6, '#33372f');   // cradle & 25mm chain gun
        m.cylX(47, 50, 10, 1.6, 6.6, '#1e2021'); m.paint(48, 9, 0.5, 2, '#55595c');
        m.cylX(35, 38.6, 12.2, 0.6, 7, '#26292a');                                                 // coaxial machine gun
    });
    SpriteBank.veh_flameapc_turret = make(40, 16, (m) => {
        m.disc(20, 8, 6.6, 5, '#59583a', { dome: 1.8 }); m.hatch(18, 6.4, 2, 6.6, '#4b4a30');
        m.box(12.6, 9, 5.6, 3.2, 7.6, '#a5302a', { bevel: 1, gloss: 0.3 }); m.paint(14.8, 9, 0.7, 3.2, '#d9a53a');
        m.box(23, 5.4, 4.6, 5.2, 7, '#3b3a28', { bevel: 0.7 }); m.cylX(26, 35, 8, 1.5, 6, '#3a3d3e'); m.cylX(31, 32.6, 8, 2.2, 6, '#8f9396');
        m.cylX(33.6, 36, 8, 2, 6, '#5a3a22'); m.paint(35, 7, 1.2, 2, '#ffb14e'); m.box(24, 10.8, 9, 0.8, 6.8, '#8f9396', { bevel: 0 });   // scorched nozzle, pilot light, feed line
    });
    SpriteBank.veh_rockettruck_turret = make(28, 20, (m) => {
        m.box(0.4, 0.4, 27.2, 19.2, 5, '#3f4632', { bevel: 0.8 });
        m.both(() => m.box(1, 1, 26, 1.8, 7.4, OLIVE, { bevel: 0.5 }));
        for (let i = 0; i < 6; i++) { const y = 4.1 + i * 2.36; m.cylX(3, 26.4, y, 1.12, 6, i % 2 ? '#6d7554' : '#656d4d'); m.paint(24.6, y - 0.9, 1.9, 1.8, '#7d2f28'); m.paint(3, y - 0.9, 1.2, 1.8, '#1b1c1a'); }   // six launch tubes, sealed caps at the muzzle end
        for (const x of [8, 14, 20]) m.box(x, 1.6, 1.1, 16.8, 8, '#4a5139', { bevel: 0.3 });               // clamps
        m.both(() => m.paint(4, 1.4, 5, 0.8, '#c0912f'));
    });

    // ==================================================== AIRCRAFT ================================================
    // UH-60 Black Hawk: rounded cabin, engine nacelles beside the rotor mast, slim boom, big stabilator, door guns
    SpriteBank.veh_blackhawk = make(56, 56, (m) => {
        const C = '#59644f', D = '#3b4437';
        m.box(3, 19.4, 4.6, 17.2, 5, C, { bevel: 0.7 }); m.paint(3.4, 20, 1, 16, D);                       // stabilator
        m.body([[2, 0.9, 2], [8, 1.5, 3.6], [16, 2.1, 4.4], [21, 4.2, 5.4], [25, 5.7, 6], [38, 5.9, 6.2], [44, 5.2, 5], [48.6, 3.4, 3.4], [51.4, 1.2, 1.6]], 28, 3, C, { square: 2.6 });
        m.both(() => { m.box(37, 20.6, 1.6, 2.4, 4, BLACK, { bevel: 0.4 }); m.box(35.8, 19.4, 4, 1.7, 4, RUBBER, { bevel: 0.6 }); });   // main wheels
        m.both(() => { m.box(33, 20.4, 2, 2.4, 5, '#2a2d2f', { bevel: 0.4 }); m.cylX(34, 40, 19.8, 0.7, 5, '#1c1e20'); });             // door miniguns
        m.body([[17, 1.2, 2], [22, 3.4, 4.4], [31, 3.6, 4.8], [36, 2.4, 2.6], [38.6, 1, 1]], 28, 6.4, C, { square: 2.6 });              // engine / gearbox deck
        m.both(() => { m.cylX(19.6, 32, 24, 1.9, 8, D); m.paint(31, 22.2, 1.2, 3.6, '#131516'); m.cylX(17.6, 20, 24, 1.5, 7.8, '#1c1d1d'); });   // engines, intakes, exhausts
        m.both(() => { m.paintPoly([[44, 27.6], [44, 23.6], [46.4, 24.6], [47.6, 27.6]], '#13202a', { gloss: 1 }); m.paint(40.6, 24.2, 2, 2.8, '#1d3540', { gloss: 0.8 }); m.paint(39.4, 22.3, 3.8, 1.1, '#13202a', { gloss: 0.9 }); });   // windshield, overhead & side glass
        m.both(() => { m.paint(26, 22.9, 11, 0.6, '#2b3229', { sink: 0.5 }); m.paint(37, 22.3, 0.6, 3.6, '#2b3229', { sink: 0.5 }); m.paint(21, 24.6, 0.5, 3, D, { sink: 0.4 }); });                 // cabin doors
        m.box(3, 27.3, 8, 1.4, 9, D, { bevel: 0.4 }); m.paint(12, 27.2, 0.6, 1.6, '#c9b15a');                   // fin seen from above, tail band
        m.box(0.8, 29.8, 9, 0.8, 8.6, '#24272a', { bevel: 0.1 }); m.disc(5.2, 29.8, 1.1, 9, '#3c4144');          // tail rotor (edge-on)
        m.disc(28, 28, 2.4, 11, '#2d3133');
        m.paint(14, 27.7, 5, 0.6, '#697460');                                                             // boom walkway
    });
    // AH-64 Apache: narrow tandem cockpit, stepped canopy, big nacelles, stub wings with Hellfires and rocket pods
    SpriteBank.veh_apache = make(56, 56, (m) => {
        const C = '#626847', D = '#4b5138';
        m.box(3, 20, 4, 16, 5, C, { bevel: 0.7 });
        m.body([[1.6, 0.8, 2], [8, 1.3, 3.4], [18, 1.9, 4.4], [24, 3.2, 5.4], [34, 3.3, 6], [42, 2.7, 5], [47, 2.3, 3.6], [49, 1.6, 2.4]], 28, 3, C, { square: 2.6 });
        m.both(() => m.body([[31, 0.6, 1.5], [34, 1.7, 3], [43, 1.6, 3], [46.4, 0.6, 1.4]], 24.2, 3, D));            // avionics bays
        m.poly([[27.4, 12.4], [30.6, 12.4], [32.4, 25], [32.4, 31], [30.6, 43.6], [27.4, 43.6], [26, 31], [26, 25]], 8.4, C, { bevel: 0.7 });   // stub wings
        m.both(() => {
            m.cylX(23.4, 35.4, 13.9, 1.7, 4.6, '#7b7f63'); m.paint(34.2, 12.4, 1.2, 3, '#17191a');               // rocket pod
            m.cylX(24, 36.4, 17.7, 0.8, 4.6, '#33372f'); m.cylX(24, 36.4, 19.7, 0.8, 4.6, '#33372f'); m.paint(35.2, 16.9, 1.2, 3.6, '#c9c08a');   // Hellfire rack
            m.cylX(20.6, 33.4, 23.6, 2.2, 7, D); m.paint(32.4, 21.4, 1.2, 4.4, '#141617'); m.cylX(18, 21, 23.4, 1.7, 6.8, '#1b1c1b');   // engines
            m.box(38.4, 21, 2.6, 1.6, 3, RUBBER, { bevel: 0.5 });
        });
        m.body([[21, 1, 2], [27, 2, 4], [33, 1.9, 4], [35, 1, 2]], 28, 7, C);
        m.poly([[34.6, 25.9], [39.4, 25.7], [39.4, 30.3], [34.6, 30.1]], 11, '#1b2a33', { gloss: 1, bevel: 1.2 });       // pilot
        m.poly([[40, 26], [44.8, 26.4], [44.8, 29.6], [40, 30]], 9.4, '#1b2a33', { gloss: 1, bevel: 1.2 });            // gunner
        m.paint(37, 25.6, 0.5, 4.8, C); m.paint(42.4, 25.8, 0.5, 4.4, C); m.both(() => m.paint(35, 27.8, 9.8, 0.25, D));
        m.disc(49.2, 28, 2.1, 5, '#33372f', { dome: 1.2 }); m.paint(50, 26.6, 1, 1.1, '#5aa7cc', { gloss: 1 }); m.paint(50, 28.5, 1, 1.1, '#b8653a', { gloss: 0.8 });   // TADS/PNVS turret
        m.cylX(46, 55, 28, 0.75, 7.4, '#1f2224'); m.box(45, 27, 2.4, 2, 8, '#2d3032', { bevel: 0.4 });             // 30mm chain gun
        m.box(2.6, 27.4, 7, 1.2, 9, D, { bevel: 0.3 }); m.box(0.8, 25.6, 8.6, 0.8, 8.6, '#24272a', { bevel: 0.1 }); m.disc(5, 26, 1, 9, '#3c4144');
        m.disc(28, 28, 2.2, 12, '#2d3133');
    });
    // CH-47 Chinook: tandem pylons, twin engines on the aft pylon, fuel sponsons, ribbed roof, open-ramp tail
    const chinook = (band, transport) => make(68, 32, (m) => {
        const C = transport ? '#5b6652' : '#565d44', D = transport ? '#48523f' : '#444a35';
        m.both(() => m.body([[14, 1.2, 2.6], [17, 2, 3.6], [45, 2, 3.6], [48, 1.2, 2.4]], 9.7, 2, D, { square: 3 }));            // sponsons
        m.body([[3, 4.6, 4], [7, 5.5, 5.4], [12, 5.8, 6], [57, 5.8, 6], [62, 5.4, 4.9], [65, 4.4, 3.4], [66.6, 3, 1.8]], 16, 4, C, { square: 3 });
        for (let x = 22; x < 47; x += 4) m.paint(x, 10.4, 0.4, 11.2, D, { sink: 0.35 });                                  // roof frames
        m.body([[45, 1.4, 1], [50, 3.6, 3.4], [55, 3.5, 3.4], [59, 1.2, 1]], 16, 9.4, C);                             // forward pylon
        m.body([[5, 1.4, 3], [9, 2.4, 5.6], [17, 3.4, 6], [23, 2.6, 3], [27, 1, 1]], 16, 9.4, C);                       // aft pylon
        m.body([[24, 0.7, 0.8], [47, 0.7, 0.8]], 16, 10, D);                                                      // drive-shaft tunnel
        m.both(() => { m.cylX(7, 17.6, 8.9, 2.1, 9, C); m.disc(17.6, 8.9, 1.9, 10.4, '#9a9c8e', { dome: 1 }); m.paint(6.8, 6.8, 2, 4.2, '#171818'); m.paint(12, 7, 0.5, 4, D); });   // engines
        m.both(() => { m.paint(62.2, 12, 2.4, 3.6, '#16222c', { gloss: 1 }); m.paint(59.4, 10.8, 2.4, 1.6, '#1a2a33', { gloss: 0.9 }); m.paint(65.2, 13.4, 0.9, 1.9, '#1a2a33', { gloss: 0.8 }); });   // cockpit glazing
        m.paint(3, 11.8, 3.4, 8.4, '#24271f', { sink: 1.4 }); m.paint(4.4, 12, 0.5, 8, '#5d6350');                      // loading ramp
        m.both(() => { m.paint(29, 11.6, 11, 1.5, band); if (transport) for (let x = 25; x < 46; x += 5) m.paint(x, 10.5, 1.8, 0.9, '#8fb9cf', { gloss: 0.7 }); });   // role bands (yellow = supply, blue = transport), cabin ports
        if (!transport) { m.box(32.4, 13.9, 4.2, 4.2, 11.4, '#8a6c43', { bevel: 0.5 }); m.paint(34.2, 13.9, 0.7, 4.2, '#c0912f'); }   // supply marker
        m.disc(52, 16, 2.2, 13, '#2d3133'); m.disc(16, 16, 2.2, 15, '#2d3133'); 
    });
    SpriteBank.veh_chinook = chinook('#c0912f', false);
    SpriteBank.veh_chinook_transport = chinook('#3f74b8', true);
    // B-2 Spirit (replaces the swing-wing B-1): a true flying wing — 33 degree leading edges, the double-W trailing edge
    // whose every line runs parallel to one of them, blended crew hump, two engine humps with toothed intakes and
    // sunken exhausts. Same key, 64x64 canvas, centre (32,32) and facing: flight, bombing and selection are unchanged.
    SpriteBank.veh_bomber = make(64, 64, (m) => {
        const C = '#4c525b', D = '#3a4048', half = [[0, 45.5], [31, 25], [27.4, 22.4], [21.4, 26.6], [12.2, 20.4], [6, 24.4], [0, 20]];   // [distance from the centre line, x]
        const pts = half.map(([u, x]) => [x, 32 - u]).concat(half.slice(1, -1).reverse().map(([u, x]) => [x, 32 + u]));
        m.poly(pts, (x, y, d) => 3 + Math.min(1, d / 5) * 1.6 + 2.2 * Math.max(0, 1 - Math.abs(y - 32) / 17), C, { bevel: 0.8 });
        m.both(() => {   // leading-edge band, elevons, panel seams
            m.paintPoly([[45.5, 32], [25, 1], [23.7, 1.9], [43.6, 32]], '#5d646f');
            m.paintPoly([[22.6, 4.6], [26.6, 10.6], [28, 10], [24, 3.8]], D); m.paintPoly([[26.6, 10.8], [21, 19.2], [22.4, 19.8], [28, 11.6]], D);
            m.paintPoly([[24.6, 26], [20.6, 20], [21.8, 19.6], [26, 25.6]], D);
            m.paintPoly([[33.6, 16.2], [27, 12.6], [27, 13], [33.6, 16.7]], '#3b414a'); m.paintPoly([[41, 26], [30, 18.8], [30, 19.2], [41, 26.5]], '#4c535e');
            m.body([[23.6, 1.6, 0.6], [27, 2.7, 2], [33, 2.8, 2.4], [36.4, 2, 1.2]], 24.2, 5.4, C, { square: 2.6 });          // engine hump
            m.paintPoly([[36.8, 22], [34.8, 23.1], [36.8, 24.2], [34.8, 25.3], [36.8, 26.4], [35, 26.8], [33.6, 25.3], [35, 24.2], [33.6, 23.1], [35, 22]], '#15181c');   // toothed intake lip
            m.paint(22.9, 22.4, 2.7, 3.6, '#1a1c1f', { sink: 0.8 }); m.paint(25.6, 22.6, 0.7, 3.2, '#6b5a48');                   // sunken exhaust
        });
        m.body([[23, 1.4, 0.8], [29, 3.8, 2.8], [36, 4.2, 4], [41, 3, 2.6], [44.6, 1, 0.6]], 32, 6, C, { square: 2.3 });     // crew hump
        m.both(() => { m.paintPoly([[42.2, 31.8], [40.6, 29.2], [38.4, 28.8], [39.6, 31.8]], '#10161c', { gloss: 1 }); m.paintPoly([[38.4, 28.9], [36.4, 28.3], [35.8, 29.1], [38, 29.8]], '#10161c', { gloss: 0.9 }); });   // four-pane windshield
        m.paint(28, 31.75, 7, 0.5, D); m.paint(31.4, 30, 0.5, 4, D);                                                        // refuelling door & seams
        m.paint(24, 1.6, 1.2, 1.2, '#b8453d'); m.paint(24, 61.2, 1.2, 1.2, '#3f9a55');                                       // tip lights
    });
}
