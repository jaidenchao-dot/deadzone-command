// ============================================================================
// Graphics overhaul (owner request "improve the graphics of every sprite"; still V15, code tagged `// Graphics overhaul`)
// ----------------------------------------------------------------------------
// ONE shading pass over the finished SpriteBank (called last from the constructor, after every other sprite pass), so
// every unit, infected, vehicle, aircraft, turret, corpse, wreck, prop, hive and structure gets the same lighting model
// without changing a key, a canvas size, a facing, a pivot or a muzzle length:
//   • 'dome'  — rotation-safe volume shading for everything that turns (units, infected, vehicles, aircraft, turrets,
//               missiles, corpses, props): a distance field to the silhouette edge gives each pixel a height; the rim is
//               pushed into a cool, slightly blue shadow tone and the crown lifted toward a warm highlight (classic
//               hue-shifted pixel-art ramps), plus a fine seeded material grain on hard surfaces;
//   • 'rim'   — static structures (buildings, merc structures, depots): top-left 1 px light edge, bottom-right 2 px
//               shade (the sun is in the north-west everywhere — the drop shadows in render-entities.js agree);
//   • a SELECTIVE outline: a transparent pixel next to a bright edge pixel becomes a dark tone of that pixel (edges
//               that are already dark are left alone, so the existing outlines are never doubled).
// Exclusions (art that tiles or is compared pixel-for-pixel): terrain tiles, wall / gate masks, rail track, UI icons,
// portraits, FX sheets. Turret gun layers keep their clip line (nothing is added before `RECOIL_PROFILES[t].clipX`) and
// each split turret is recomposed from its polished mount + gun so "mount + gun == full turret" stays exact.
// Also here: `spriteShadow(cv)` — a cached, softened silhouette of any sprite for the drop shadows.
// ============================================================================
const POLISH = {
    alphaMin: 40,          // a pixel counts as part of the silhouette above this alpha
    edgeDark: 0.30,        // dome: darkening of the outermost ring
    ringDark: 0.10,        // dome: second ring
    crown: 0.10,           // dome: brightening of the interior (scaled by size)
    coolShadow: [0.80, 0.83, 0.95],   // per-channel multiplier toward a cool shadow
    warmLight: [255, 240, 205],       // highlight tint
    grain: 0.035,          // ± luminance grain on hard surfaces (vehicles, structures)
    outlineLum: 70,        // only edges brighter than this (0..255 luma) get an outer outline pixel
    outlineMix: 0.72,      // outline = edge colour mixed toward near-black by this much
    outlineAlpha: 235,
    shadowAlpha: 0.34      // drop-shadow opacity (spriteShadow)
};

function polishSprite(cv, mode, opts = {}) {
    if (!cv || !cv.getContext || !cv.width || !cv.height || cv._polished) return;
    const w = cv.width, h = cv.height, n = w * h;
    const ctx = cv.getContext('2d');
    let img;
    try { img = ctx.getImageData(0, 0, w, h); } catch (e) { return; }
    const d = img.data;
    // distance (in px, chamfer 1 / 1.41) from each opaque pixel to the nearest transparent one (canvas border = outside)
    const INF = 1e4, dist = new Float32Array(n);
    let opaque = 0;
    for (let i = 0; i < n; i++) { if (d[i * 4 + 3] > POLISH.alphaMin) { dist[i] = INF; opaque++; } else dist[i] = 0; }
    if (!opaque) { cv._polished = true; return; }
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : dist[y * w + x];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x; if (!dist[i]) continue;
        dist[i] = Math.min(dist[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41);
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x; if (!dist[i]) continue;
        dist[i] = Math.min(dist[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41);
    }
    const out = new Uint8ClampedArray(d);
    const size = Math.min(w, h);
    const crownD = Math.max(2.5, Math.min(7, size * 0.16));
    const crown = POLISH.crown * (opts.flat ? 0.5 : 1);
    const grain = opts.grain ? POLISH.grain : 0;
    let seed = (opts.seed || (w * 131 + h * 7)) >>> 0;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const [cr, cg, cb] = POLISH.coolShadow, [wr, wg, wb] = POLISH.warmLight;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, p = i * 4;
        const g0 = grain ? (rnd() - 0.5) * 2 * grain : 0;
        if (!dist[i]) continue;
        let r = d[p], g = d[p + 1], b = d[p + 2];
        let dark = 0, lift = 0;
        if (mode === 'rim') {
            // static light from the north-west: light on the top / left edge, shade on the bottom / right edge
            const top = at(x, y - 1) === 0, left = at(x - 1, y) === 0, bot = at(x, y + 1) === 0 || at(x, y + 2) === 0, right = at(x + 1, y) === 0 || at(x + 2, y) === 0;
            if (top || left) lift = 0.16;
            if (bot || right) dark = (at(x, y + 1) === 0 || at(x + 1, y) === 0) ? 0.26 : 0.12;
        } else {
            const k = dist[i];
            if (k < 1.2) dark = POLISH.edgeDark * (opts.edge !== undefined ? opts.edge : 1);
            else if (k < 2.2) dark = POLISH.ringDark;
            else lift = crown * Math.min(1, (k - 2) / crownD);
        }
        if (dark) {
            r = r * (1 - dark) + r * cr * dark - r * dark * 0.45;   // darker and cooler
            g = g * (1 - dark) + g * cg * dark - g * dark * 0.45;
            b = b * (1 - dark) + b * cb * dark - b * dark * 0.30;
        }
        if (lift) { r += (wr - r) * lift; g += (wg - g) * lift; b += (wb - b) * lift; }
        if (g0) { r *= 1 + g0; g *= 1 + g0; b *= 1 + g0; }
        out[p] = r; out[p + 1] = g; out[p + 2] = b;
    }
    // selective outline: transparent pixels beside a bright silhouette pixel
    if (opts.outline !== false) {
        const minX = opts.minX || 0;
        for (let y = 0; y < h; y++) for (let x = minX; x < w; x++) {
            const i = y * w + x; if (dist[i]) continue;
            if (d[i * 4 + 3] > 0) continue;   // keep soft / translucent pixels as they are
            let best = -1;
            for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const xx = x + ox, yy = y + oy;
                if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
                const j = yy * w + xx; if (!dist[j]) continue;
                const q = j * 4, lum = d[q] * 0.3 + d[q + 1] * 0.55 + d[q + 2] * 0.15;
                if (lum > POLISH.outlineLum && lum > (best < 0 ? -1 : (d[best] * 0.3 + d[best + 1] * 0.55 + d[best + 2] * 0.15))) best = q;
            }
            if (best < 0) continue;
            const m = POLISH.outlineMix, p = i * 4;
            out[p] = d[best] * (1 - m) + 10 * m; out[p + 1] = d[best + 1] * (1 - m) + 12 * m; out[p + 2] = d[best + 2] * (1 - m) + 20 * m;
            out[p + 3] = POLISH.outlineAlpha;
        }
    }
    img.data.set(out);
    ctx.putImageData(img, 0, 0);
    cv._polished = true;
}

// Drop-shadow silhouette of a sprite (alpha only, softened by one pixel), cached on the canvas itself
function spriteShadow(cv) {
    if (!cv) return null;
    if (cv._shadow) return cv._shadow;
    const sh = document.createElement('canvas');
    sh.width = cv.width + 2; sh.height = cv.height + 2;
    const c = sh.getContext('2d');
    c.globalAlpha = 0.5;
    for (const [ox, oy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) c.drawImage(cv, ox, oy);
    c.globalAlpha = 1;
    c.drawImage(cv, 1, 1);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = '#05070b';
    c.fillRect(0, 0, sh.width, sh.height);
    cv._shadow = sh;
    return sh;
}

// A soft round blob shadow (infantry / infected), one cached canvas per radius
const BLOB_SHADOWS = {};
function blobShadow(r) {
    const k = Math.max(4, Math.round(r));
    if (BLOB_SHADOWS[k]) return BLOB_SHADOWS[k];
    const s = k * 2 + 4, cv = document.createElement('canvas');
    cv.width = s; cv.height = s;
    const c = cv.getContext('2d');
    const gr = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(4, 6, 10, 0.55)'); gr.addColorStop(0.55, 'rgba(4, 6, 10, 0.38)'); gr.addColorStop(1, 'rgba(4, 6, 10, 0)');
    c.fillStyle = gr; c.fillRect(0, 0, s, s);
    BLOB_SHADOWS[k] = cv;
    return cv;
}

function initSpritesPolish() {
    const done = new Set();
    const go = (cv, mode, opts) => { if (!cv || done.has(cv)) return; done.add(cv); polishSprite(cv, mode, opts); };
    const skip = /^(tile|wall_|mwall|fwall|bld_gate|bld_wall$|rail|fx|ui_|icon|portrait|sam_missile)/;   // bld_wall is the wall art itself (alias)
    // split turrets first: polish mount + gun (gun keeps its clip line), then rebuild the complete turret from them
    for (const k of Object.keys(SpriteBank)) {
        const m = /^veh_(\w+)_turretBody$/.exec(k);
        if (!m) continue;
        const t = m[1], body = SpriteBank[k], gun = SpriteBank['veh_' + t + '_gun'], full = SpriteBank['veh_' + t + '_turret'];
        if (!gun || !full) continue;
        const clipX = (typeof RECOIL_PROFILES !== 'undefined' && RECOIL_PROFILES[t] && RECOIL_PROFILES[t].clipX) || 0;
        go(body, 'dome', { grain: true });
        go(gun, 'dome', { grain: true, minX: clipX });
        const c = full.getContext('2d');
        c.clearRect(0, 0, full.width, full.height); c.drawImage(body, 0, 0); c.drawImage(gun, 0, 0);
        full._polished = true; done.add(full);
    }
    for (const k of Object.keys(SpriteBank)) {
        const v = SpriteBank[k];
        if (!v || !v.getContext || skip.test(k)) continue;
        if (/^(unit_|surv_|merc_)/.test(k)) go(v, 'dome', { edge: 0.8 });
        else if (/^zombie_/.test(k)) go(v, 'dome', { edge: 0.9 });
        else if (/^veh_/.test(k)) go(v, 'dome', { grain: true, flat: /chinook|bomber|strikejet|blackhawk|apache/.test(k) });
        else if (/^(missile_|bomb_|item_|crate|res_drop)/.test(k)) go(v, 'dome', { edge: 0.6 });
        else if (/^(hive_)/.test(k)) go(v, 'dome', {});
        else if (/^prop_/.test(k)) go(v, 'dome', { grain: true, edge: 0.7 });
        else if (/^bld_(locomotive|car_|tracklayer)/.test(k)) go(v, 'dome', { grain: true });   // the train cars' own bodies (aliases): they turn along the track
        else if (/^(bld_|mstruct_|depot_|shelter_|fort_)/.test(k)) go(v, 'rim', { grain: true });
    }
    if (SpriteBank.zombieVariants) for (const t of Object.keys(SpriteBank.zombieVariants)) for (const v of SpriteBank.zombieVariants[t]) { go(v.full, 'dome', { edge: 0.9 }); go(v.body, 'dome', { edge: 0.9 }); }
    if (SpriteBank.corpses) for (const k of Object.keys(SpriteBank.corpses)) for (const c of SpriteBank.corpses[k]) go(c, 'dome', { edge: 0.7, outline: false });
    if (SpriteBank.wrecks) for (const k of Object.keys(SpriteBank.wrecks)) go(SpriteBank.wrecks[k], 'dome', { grain: true });
}
