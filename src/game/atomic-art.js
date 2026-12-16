'use strict';
// V14 fix: ATOMIC DETONATION ART — replaces the V13 static mushroom sprite (one picture scaled up 6x and cross-faded)
// with an animated pixel-art detonation. Render only: the blast itself (shock front damage, structures, radiation)
// is unchanged in bomber-effects.js and nothing here is saved — everything is a pure function of the blast's seed
// and its age `bl.t` (which IS saved), so a reloaded blast looks exactly as it did.
//
// Stages (t = seconds since detonation):
//   • flash        — a short white-out tint over the view (never opaque) and a rayed core flash at ground zero
//   • thermal      — the ground inside the expanding shock front glows orange for a moment; a white-hot spot at ground
//                    zero cools through yellow / orange / red
//   • shock front  — a bright leading edge riding the real damage radius, a churning wall of dust behind it
//   • base surge   — a ring of dust rolling outward along the ground (drawn in two halves around the column)
//   • the cloud    — a fireball that rises, flattens and rolls into a toroidal cap on a dusty stem; a condensation
//                    ring flashes around it. It is simulated as a few hundred spherical "puffs" (torus surface, cap fill,
//                    stem, base collar, vapour ring) whose positions, sizes and temperatures follow the blast age; each
//                    puff is shaded per pixel (light from the upper left, billow texture, Bayer-dithered colour ramps
//                    from white-hot through orange and red to grey-brown smoke) into a low-resolution buffer that is
//                    drawn with chunky pixels. The cap rolls (top outward, underside inward), glows from below while
//                    the rest has cooled, leans with the wind, darkens with age and finally breaks up puff by puff.
const NUKE_ART = {
    px: 4,                 // world px per art pixel at the standard 1,600 px blast (scales with the blast radius)
    flash: 0.6, flashA: 0.6,          // view tint: seconds, peak alpha (never a full white-out)
    thermal: 1.6,                     // s the ground inside the front glows
    hotSpot: 16,                      // s the ground-zero hot spot takes to cool down
    fastUntil: 4, redrawHz: 15,       // the cloud is repainted every frame early on, then at this rate (it moves slowly)
    counts: { torus: 84, fill: 34, stem: 72, collar: 26, ring: 40, surge: 72, dust: 120 },
    depthK: 0.45,                     // how much ground depth shows in the oblique view of the cloud
    light: [-0.45, -0.58, 0.68]       // light direction (x right, y down, z toward the viewer)
};
// colour ramps, light -> dark (unpacked to RGB triples on first use; hot and cool colours are blended per pixel)
const NUKE_RAMP_HEX = {
    hot:   ['#ffffff', '#fff7d6', '#ffe795', '#ffc65a', '#ff9e3c', '#f26d24', '#cc461b', '#932c15', '#5e1d12', '#38150f'],
    smoke: ['#f2ebe2', '#ddd3c6', '#c5b8a9', '#aa9d8d', '#8f8374', '#74695d', '#5a5148', '#433d37', '#2e2a26'],
    dust:  ['#dcc5a2', '#c3a983', '#a98e69', '#8e7455', '#745c44', '#5b4836', '#433529', '#2e241c'],
    vapor: ['#ffffff', '#f3f6f9', '#e0e8ee', '#c8d3dc', '#aebcc7']
};
let NUKE_RAMPS = null, NUKE_TEX = null;
function nukeSmooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function nukeInit() {
    if (NUKE_RAMPS) return;
    NUKE_RAMPS = {};
    for (const k in NUKE_RAMP_HEX) NUKE_RAMPS[k] = Uint8Array.from([].concat(...NUKE_RAMP_HEX[k].map(v13Rgb)));
    // tileable billow texture (2 octaves of value noise), 64 x 64
    NUKE_TEX = new Float32Array(64 * 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        NUKE_TEX[y * 64 + x] = v13Noise(x * 0.125, y * 0.125, 811) * 0.65 + v13Noise(x * 0.31, y * 0.31, 812) * 0.35;
    }
}

defineGameMethods({
    // the cloud's shape at age t (world px, scaled by S = R / 1600): a fireball that rises and spreads into a wide,
    // flattened rolling torus (major radius `maj`, tube radius `min`, squashed by `sq`) on a stem up to `stemTop`
    nukeGeom(t, S) {
        const rise = 1 - Math.exp(-t / 4.2), grow = 1 - Math.exp(-t / 5.5);
        const H = S * (80 + 860 * rise + 2.4 * t);          // cap centre height
        const Rc = S * (160 + 310 * grow + 1.6 * t);         // cap radius
        const b = nukeSmooth(0.4, 4.5, t);                    // fireball sphere -> rolled torus
        const maj = Rc * 0.6 * b, min = Rc * (0.82 - 0.44 * b);
        return { H, Rc, maj, min, b, grow, sq: 0.62, stemTop: H - min * 0.3 };
    },
    nukeHeat(t) {
        return { base: t < 0.25 ? 1 : Math.exp(-(t - 0.25) / 2.8), core: Math.exp(-Math.max(0, t - 1) / 8) };
    },

    // per-blast art state: the puff list (seeded, fixed) and the low-resolution paint buffer
    nukeArtFor(bl) {
        const map = this._nukeArt || (this._nukeArt = new Map());
        let art = map.get(bl);
        if (art) return art;
        nukeInit();
        const S = bl.R / 1600, px = Math.max(2, Math.round(NUKE_ART.px * S));
        const left = S * 780, right = S * 1060, up = S * 1460, down = S * 170;
        const W = Math.ceil((left + right) / px), H = Math.ceil((up + down) / px);
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const g = cv.getContext('2d'), img = g.createImageData(W, H);
        const rnd = v13Rng((bl.seed ^ 0x2c1b3c6d) >>> 0), C = NUKE_ART.counts, puffs = [];
        let id = 1;
        for (let i = 0; i < C.torus; i++) puffs.push({ kind: 'torus', id: id++, phi: (i / C.torus) * Math.PI * 2 + (rnd() - 0.5) * 0.25, th0: rnd() * Math.PI * 2, w: 0.2 + rnd() * 0.18, k: 0.8 + rnd() * 0.4, ph: rnd() * 6.28, h: rnd() });
        for (let i = 0; i < C.fill; i++) {   // the dome over the torus (and the inside of the early fireball)
            let u, v; do { u = rnd() * 2 - 1; v = rnd() * 2 - 1; } while (u * u + v * v > 1);
            puffs.push({ kind: 'fill', id: id++, u, v, w: rnd() * 2 - 1, k: 0.8 + rnd() * 0.4, ph: rnd() * 6.28, h: rnd() });
        }
        for (let i = 0; i < C.stem; i++) puffs.push({ kind: 'stem', id: id++, h0: i / C.stem + rnd() * 0.01, sp: 0.025 + rnd() * 0.02, a: rnd() * Math.PI * 2, rr: Math.sqrt(rnd()), k: 0.85 + rnd() * 0.3, h: rnd() });
        for (let i = 0; i < C.collar; i++) puffs.push({ kind: 'collar', id: id++, a: (i / C.collar) * Math.PI * 2 + rnd() * 0.3, j: rnd(), k: 0.75 + rnd() * 0.5, h: rnd() });
        for (let i = 0; i < C.ring; i++) puffs.push({ kind: 'ring', id: id++, a: (i / C.ring) * Math.PI * 2 + rnd() * 0.12, k: rnd(), h: rnd() });
        const surge = [];
        for (let i = 0; i < C.surge; i++) surge.push({ a: (i / C.surge) * Math.PI * 2 + (rnd() - 0.5) * 0.08, j: rnd(), k: rnd(), v: i & 3, pal: rnd() < 0.55 ? 'dustSoil' : 'dustConcrete', spin: (rnd() - 0.5) * 0.02 });
        const dust = [];
        for (let i = 0; i < C.dust; i++) dust.push({ a: (i / C.dust) * Math.PI * 2 + (rnd() - 0.5) * 0.05, j: rnd(), k: rnd(), v: i & 3, pal: rnd() < 0.5 ? 'dustSoil' : 'dustConcrete' });
        art = { cv, g, img, buf: new Uint32Array(img.data.buffer), W, H, px, S, gx: left / px, gy: up / px, puffs, surge, dust, lastT: -1 };
        map.set(bl, art);
        return art;
    },

    // where every puff of the cloud is at age t: art-pixel coordinates, radius, temperature, ramp, shading & alpha.
    // `sl` = how much the CLOUD's surface faces the light where the puff sits (blended with each puff's own roundness
    // when painting, so the cap and the column shade as one mass instead of a heap of separate balls)
    nukeFrame(art, t) {
        const S = art.S, px = art.px, G = this.nukeGeom(t, S), heat = this.nukeHeat(t), dK = NUKE_ART.depthK;
        const L = NUKE_ART.light, life = ATOMIC.cloudLife, items = [];
        const capDiss = nukeSmooth(life - 26, life - 3, t), stemDiss = nukeSmooth(20, 42, t);
        const age = Math.min(1.1, t / 35);   // smoke darkens and dirties with age
        const lean = FX.WIND * 0.55 * t;
        const lightOf = (nx, ny, nz) => { const l = Math.hypot(nx, ny, nz) || 1; return (nx * L[0] + ny * L[1] + nz * L[2]) / l; };
        const push = (X, D, Z, r, T, ramp, sb, a, p, dk, sl) => {
            if (a <= 0.02 || r <= 0) return;
            const drift = lean * Math.max(0, Math.min(1.2, Z / (S * 900)));
            items.push({ x: art.gx + (X + drift) / px, y: art.gy + (D * dK - Z) / px, r: r / px, d: D, T, ramp, sb, a: Math.min(1, a), id: p.id, dk, sl });
        };
        const fadeOf = (h, diss) => Math.max(0, Math.min(1, (h + 0.18 - diss * 1.2) / 0.18));
        for (const p of art.puffs) {
            if (p.kind === 'torus') {
                const phi = p.phi + 0.015 * t, th = p.th0 - p.w * t, c = Math.cos(th), s = Math.sin(th);
                const rho = G.maj + G.min * c;
                const bottom = (1 - s) / 2, inner = (1 - c) / 2;
                const T = Math.max(heat.base, heat.core * Math.min(1, 0.1 + 0.6 * bottom + 0.3 * inner) * 0.8);
                const r = G.min * 0.68 * p.k * (0.9 + 0.1 * Math.sin(t * 0.7 + p.ph));
                push(rho * Math.cos(phi), rho * Math.sin(phi), G.H + G.min * s * G.sq, r, T, 'smoke', -0.1 * bottom, fadeOf(p.h, capDiss), p, age,
                    lightOf(c * Math.cos(phi), -s, c * Math.sin(phi)));
            } else if (p.kind === 'fill') {
                const rr2 = p.u * p.u + p.v * p.v, spread = G.maj + G.min * 0.35;
                const X = p.u * spread + Math.sin(t * 0.3 + p.ph) * G.min * 0.08, D = p.v * spread;
                const Z = G.H + G.min * G.sq * 0.15 + (1 - rr2) * G.min * 0.7 * G.b + (1 - G.b) * p.w * G.min * 0.55;
                push(X, D, Z, G.min * 0.74 * p.k, Math.max(heat.base, heat.core * 0.45), 'smoke', 0.02, fadeOf(p.h, capDiss), p, age,
                    lightOf(p.u * 0.7, -1, p.v * 0.7));
            } else if (p.kind === 'stem') {
                if (t < 0.35) continue;
                const hh = (p.h0 + t * p.sp) % 1, top = Math.max(S * 30, G.stemTop);
                const wS = S * (100 + 120 * Math.pow(1 - hh, 3)) + G.maj * 0.5 * nukeSmooth(0.7, 1, hh);
                const r = wS * 0.8 * p.k * Math.min(1, hh * 10) * Math.min(1, (t - 0.35) / 0.8);
                const T = heat.core * 0.7 * (1 - p.rr * 0.6) * (0.3 + 0.7 * hh) + heat.base * 0.6 * hh;
                const ramp = hh < 0.3 + 0.25 * p.h ? 'dust' : 'smoke';
                push(Math.cos(p.a) * wS * p.rr * 0.5, Math.sin(p.a) * wS * p.rr * 0.5, hh * top, r, T, ramp, 0, fadeOf(p.h, stemDiss), p, age * 0.8,
                    lightOf(Math.cos(p.a), -0.15, Math.sin(p.a)));
            } else if (p.kind === 'collar') {
                if (t < 0.8) continue;
                const rr = S * (60 + 90 * G.grow) * (0.8 + 0.4 * p.j);
                const Z = S * (8 + 26 * p.k) + S * 24 * G.grow;
                const r = S * (40 + 26 * G.grow) * p.k;
                push(Math.cos(p.a) * rr, Math.sin(p.a) * rr, Z, r, heat.core * 0.25, 'dust', 0, Math.min(1, (t - 0.8) / 1.2) * fadeOf(p.h, stemDiss), p, age * 0.7,
                    lightOf(Math.cos(p.a), -0.7, Math.sin(p.a)));
            } else if (p.kind === 'ring') {
                if (t < 0.8 || t > 4.2) continue;
                const q = (t - 0.8) / 3.4, Rr = S * (150 + 260 * q);
                const vis = q < 0.12 ? q / 0.12 : (q < 0.6 ? 1 : 1 - (q - 0.6) / 0.4);   // the band thins out puff by puff (no dithered haze)
                if (p.h > vis) continue;
                push(Math.cos(p.a) * Rr, Math.sin(p.a) * Rr, G.H * 0.5 + S * 14 * (p.k - 0.5), S * (24 + 14 * p.k), 0, 'vapor', 0.12, 1, p, 0,
                    lightOf(Math.cos(p.a), -0.4, Math.sin(p.a)));
            }
        }
        items.sort((a, b) => b.d - a.d);   // NEAR puffs first: the painter skips pixels that are already covered (each pixel is shaded once)
        return items;
    },

    // paint the puffs into the low-resolution buffer: per-pixel lighting (the puff's own roundness blended with the
    // cloud's surface), billow texture, a gentle ordered dither between ramp steps, and a smooth per-pixel blend from
    // the cool smoke / dust colour to the fireball colour by temperature (no hard switch, no checkerboard)
    nukePaint(art, t) {
        const buf = art.buf, W = art.W, H = art.H, items = this.nukeFrame(art, t);
        const L = NUKE_ART.light, LX = L[0], LY = L[1], LZ = L[2], HOT = NUKE_RAMPS.hot, NH = HOT.length / 3 - 1;
        buf.fill(0);
        for (let n = 0; n < items.length; n++) {
            const it = items[n], r = it.r;
            if (r < 0.7) continue;
            const ramp = NUKE_RAMPS[it.ramp], NR = ramp.length / 3 - 1;
            const x0 = Math.max(0, Math.floor(it.x - r)), x1 = Math.min(W - 1, Math.ceil(it.x + r));
            const y0 = Math.max(0, Math.floor(it.y - r)), y1 = Math.min(H - 1, Math.ceil(it.y + r));
            if (x0 > x1 || y0 > y1) continue;
            const inv = 1 / r, fx = Math.floor(it.x), fy = Math.floor(it.y);
            const ox = (it.id * 13) & 63, oy = (it.id * 29) & 63;   // the texture travels with its puff
            const T0 = it.T, sb = it.sb + 0.5 + 0.28 * it.sl, a = it.a, dk = it.dk;
            for (let py = y0; py <= y1; py++) {
                const ny = (py + 0.5 - it.y) * inv;
                const row = py * W, trow = ((py - fy + oy) & 63) * 64;
                for (let pxl = x0; pxl <= x1; pxl++) {
                    if (buf[row + pxl]) continue;   // already covered by a nearer puff
                    const nx = (pxl + 0.5 - it.x) * inv, d2 = nx * nx + ny * ny;
                    if (d2 >= 1) continue;
                    const tex = NUKE_TEX[trow + ((pxl - fx + ox) & 63)];
                    const lim = 1 - 0.32 * tex;   // lumpy, billowing outline
                    if (d2 > lim * lim) continue;
                    const dth = BAYER4[(py & 3) * 4 + (pxl & 3)] - 0.5;
                    if (a < 1 && dth + 0.5 > a) continue;   // dithered transparency (fading / dissolving puffs)
                    const nz = Math.sqrt(1 - d2);
                    const s = sb + 0.22 * (nx * LX + ny * LY + nz * LZ) + (tex - 0.5) * 0.26;
                    let k = Math.round((1 - s) * NR + dk + dth * 0.7);
                    k = (k < 0 ? 0 : (k > NR ? NR : k)) * 3;
                    let R = ramp[k], Gc = ramp[k + 1], B = ramp[k + 2];
                    const Tp = T0 * (0.6 + 0.4 * nz);
                    if (Tp > 0.03) {
                        // warm: the smoke is lit orange-brown from inside (a tint, never a pink grey / red mix) …
                        const w1 = Tp >= 0.3 ? 1 : nukeSmooth(0.03, 0.3, Tp);
                        Gc *= 1 - 0.28 * w1; B *= 1 - 0.58 * w1;
                        // … hot: it glows with the fireball's own colours
                        if (Tp > 0.22) {
                            const w2 = Tp >= 0.6 ? 1 : nukeSmooth(0.22, 0.6, Tp);
                            let h = Math.round((1 - (Tp > 1 ? 1 : Tp)) * NH * 0.92 + (1 - s) * 1.5 + dth * 0.7);
                            h = (h < 0 ? 0 : (h > NH ? NH : h)) * 3;
                            R += (HOT[h] - R) * w2; Gc += (HOT[h + 1] - Gc) * w2; B += (HOT[h + 2] - B) * w2;
                        }
                    }
                    buf[row + pxl] = ((255 << 24) | (B << 16) | (Gc << 8) | R) >>> 0;
                }
            }
        }
        // shaded-side outline: pixels on the lower / right silhouette get darker (crisp pixel-art edge)
        for (let y = 0; y < H; y++) {
            const row = y * W;
            for (let x = 0; x < W; x++) {
                const c = buf[row + x];
                if (!c) continue;
                if ((x + 1 < W && buf[row + x + 1]) && (y + 1 < H && buf[row + W + x])) continue;
                const r = (c & 255) * 0.6, g = ((c >>> 8) & 255) * 0.6, b = ((c >>> 16) & 255) * 0.6;
                buf[row + x] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
            }
        }
        art.g.putImageData(art.img, 0, 0);
        art.lastT = t;
    },

    renderAtomicBlasts(ctx) {
        const list = this.atomicBlasts;
        if (!list || !list.length) { this._nukeArt = null; return; }
        if (this._nukeArt) for (const k of [...this._nukeArt.keys()]) if (!list.includes(k)) this._nukeArt.delete(k);
        const prevSm = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        for (const bl of list) {
            if (!this.fxNearView(bl.x, bl.y, bl.R * 1.5)) continue;
            const t = bl.t;
            this.nukeGroundFx(ctx, bl, t);
            this.nukeShock(ctx, bl, t);
            this.nukeSurge(ctx, bl, t, -1);   // far half of the base surge: behind the column
            this.nukeCloud(ctx, bl, t);
            this.nukeSurge(ctx, bl, t, 1);    // near half: in front of it
            this.nukeFlash(ctx, bl, t);
        }
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = prevSm;
    },

    // thermal pulse inside the front, the cooling hot spot at ground zero and the cloud's shadow
    nukeGroundFx(ctx, bl, t) {
        const S = bl.R / 1600, R = bl.R;
        if (t < NUKE_ART.thermal) {
            const fr = R * Math.min(1, t / ATOMIC.front), k = 1 - t / NUKE_ART.thermal;
            ctx.globalAlpha = 0.28 * k; ctx.fillStyle = '#ff8a3a';
            ctx.beginPath(); ctx.arc(bl.x, bl.y, fr, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.22 * k; ctx.fillStyle = '#fff0b8';
            ctx.beginPath(); ctx.arc(bl.x, bl.y, fr * 0.55, 0, Math.PI * 2); ctx.fill();
        }
        if (t < NUKE_ART.hotSpot) {
            const k = 1 - t / NUKE_ART.hotSpot, g = this.nukeGeom(t, S);
            const rr = S * (110 + 90 * g.grow);
            const cols = k > 0.7 ? ['#ffe795', '#fff7d6'] : (k > 0.4 ? ['#f26d24', '#ffc65a'] : ['#932c15', '#cc461b']);
            for (let i = 0; i < 4; i++) {   // stepped (pixel-like) rings, brighter towards the middle
                const f = 1 - i * 0.22;
                ctx.globalAlpha = (0.2 + i * 0.12) * Math.min(1, k * 1.6);
                ctx.fillStyle = cols[i < 2 ? 0 : 1];
                ctx.beginPath(); ctx.ellipse(bl.x, bl.y, rr * f, rr * f * 0.62, 0, 0, Math.PI * 2); ctx.fill();
            }
        }
        // shadow of the cap on the ground (sun from the upper left)
        if (t > 2 && t < ATOMIC.cloudLife) {
            const g = this.nukeGeom(t, S), pres = nukeSmooth(2, 8, t) * (1 - nukeSmooth(ATOMIC.cloudLife - 20, ATOMIC.cloudLife, t));
            ctx.globalAlpha = 0.2 * pres; ctx.fillStyle = '#05070a';
            ctx.beginPath(); ctx.ellipse(bl.x + g.H * 0.32 + FX.WIND * 0.55 * t, bl.y + g.H * 0.22, (g.maj + g.min) * 1.05, (g.maj + g.min) * 0.7, 0, 0, Math.PI * 2); ctx.fill();
        }
    },

    // the shock front rides the real damage radius (bl.R over ATOMIC.front s): bright leading edge + dust wall
    nukeShock(ctx, bl, t) {
        const end = ATOMIC.front + 2.6;
        if (t >= end) return;
        const art = this.nukeArtFor(bl), S = art.S, R = bl.R;
        const fr = t < ATOMIC.front ? R * (t / ATOMIC.front) : R + (t - ATOMIC.front) * 70 * S;
        const k = t < ATOMIC.front ? 1 : 1 - (t - ATOMIC.front) / 2.6;
        if (t < ATOMIC.front + 0.4) {
            const e = t < ATOMIC.front ? 1 : 1 - (t - ATOMIC.front) / 0.4;
            ctx.globalAlpha = 0.75 * e; ctx.strokeStyle = '#fff3d0'; ctx.lineWidth = Math.max(3, 9 * S);
            ctx.beginPath(); ctx.arc(bl.x, bl.y, fr, 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = 0.4 * e; ctx.strokeStyle = '#ffb070'; ctx.lineWidth = Math.max(2, 6 * S);
            ctx.beginPath(); ctx.arc(bl.x, bl.y, Math.max(0, fr - 16 * S), 0, Math.PI * 2); ctx.stroke();
        }
        for (const d of art.dust) {
            const a = d.a + Math.sin(t * 1.3 + d.j * 9) * 0.01;
            const rr = Math.max(0, fr - S * (8 + 46 * d.j));
            const px = bl.x + Math.cos(a) * rr, py = bl.y + Math.sin(a) * rr - S * 14 * d.k;
            const D = Math.round(S * (44 + 54 * d.k) * (0.6 + 0.4 * Math.min(1, t / 0.6)));
            if (!this.fxNearView(px, py, D)) continue;
            ctx.globalAlpha = 0.85 * k;
            ctx.drawImage(fxBlobSprite(d.pal, fxSizeIdx(D), d.v), Math.round(px - D / 2), Math.round(py - D / 2), D, D);
        }
    },

    // the base surge: a ring of dust rolling outward along the ground; side -1 = the far (northern) half, +1 = near
    nukeSurge(ctx, bl, t, side) {
        if (t < 1 || t > 42) return;
        const art = this.nukeArtFor(bl), S = art.S, R = bl.R;
        const rs = R * (0.16 + 0.5 * (1 - Math.exp(-(t - 1) / 6)));
        const a0 = Math.min(1, (t - 1) / 1.5) * (1 - nukeSmooth(22, 42, t));
        if (a0 <= 0.02) return;
        const grow = 0.7 + 0.5 * Math.min(1, (t - 1) / 6);
        for (const s of art.surge) {
            const a = s.a + s.spin * t;
            if ((Math.sin(a) < 0 ? -1 : 1) !== side) continue;
            const rr = rs * (0.82 + 0.3 * s.j);
            const px = bl.x + Math.cos(a) * rr, py = bl.y + Math.sin(a) * rr - S * (12 + 30 * s.k);
            const D = Math.round(S * (70 + 70 * s.k) * grow);
            if (!this.fxNearView(px, py, D)) continue;
            ctx.globalAlpha = 0.78 * a0;
            ctx.drawImage(fxBlobSprite(s.pal, fxSizeIdx(Math.min(160, D)), s.v), Math.round(px - D / 2), Math.round(py - D / 2), D, D);
        }
    },

    // the mushroom cloud: repainted into its pixel buffer (every frame early on, then NUKE_ART.redrawHz) and drawn
    // with chunky pixels; it fades out over the last seconds of ATOMIC.cloudLife
    nukeCloud(ctx, bl, t) {
        if (t >= ATOMIC.cloudLife) return;
        const art = this.nukeArtFor(bl);
        const due = art.lastT < 0 || t < art.lastT || (t < NUKE_ART.fastUntil ? t !== art.lastT : t - art.lastT >= 1 / NUKE_ART.redrawHz);
        if (due) this.nukePaint(art, t);
        const fade = 1 - nukeSmooth(ATOMIC.cloudLife - 6, ATOMIC.cloudLife, t);
        ctx.globalAlpha = Math.min(1, t / 0.15) * fade;
        ctx.drawImage(art.cv, Math.round(bl.x - art.gx * art.px), Math.round(bl.y - art.gy * art.px), art.W * art.px, art.H * art.px);
    },

    // the flash: a rayed core at ground zero and a short tint over the whole view (drawn last, above the cloud)
    nukeFlash(ctx, bl, t) {
        if (t >= NUKE_ART.flash) return;
        const k = 1 - t / NUKE_ART.flash, S = bl.R / 1600;
        const z = this.cam.zoom || 1, vw = this.canvas.width / z, vh = this.canvas.height / z;
        ctx.globalAlpha = NUKE_ART.flashA * Math.pow(k, 1.6); ctx.fillStyle = '#fff8e6';
        ctx.fillRect(this.cam.x - 20, this.cam.y - 20, vw + 40, vh + 40);
        ctx.globalAlpha = Math.min(1, k * 1.3);
        const fs = Math.round(S * (260 + 160 * (1 - k)));
        ctx.drawImage(fxFlashSprite(fxSizeIdx(160), bl.seed & 3), Math.round(bl.x - fs), Math.round(bl.y - fs - S * 60), fs * 2, fs * 2);
    }
});
