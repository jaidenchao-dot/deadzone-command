// ============================================================================
// 3b. UPDATE 10.1 — HIGH-DETAIL SPRITE PASS
// ----------------------------------------------------------------------------
// Upgrades every unit, vehicle, aircraft, zombie and military-building sprite IN PLACE: the SpriteBank keys, canvas
// sizes, facing (+X), turret pivots and muzzle lengths are unchanged, so collision, selection, aiming, portraits and
// the tests keep working. On top of the redrawn art it adds:
//   • "_body" layers (soldiers / zombies without feet) so the renderer can animate walking legs underneath,
//   • three palette variants per zombie type (SpriteBank.zombieVariants[type][v] = { full, body }),
//   • corpse sprites (3 death poses per human / zombie type), vehicle & aircraft wrecks,
//   • missile / rocket bodies for the projectile renderer.
// Everything is generated once at start-up (initSpritesHD(), called right after initSprites()).
// ============================================================================
const HD = {
    r(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); },
    c(ctx, x, y, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); },
    e(ctx, x, y, rx, ry, c, rot = 0) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fill(); },
    dk(c, t) { return mixHex(c, '#000000', t); },
    lt(c, t) { return mixHex(c, '#ffffff', t); },
    // 1px bevel: light top/left edge, dark bottom/right edge of a rectangle
    bevel(ctx, x, y, w, h, c, k = 0.18) {
        HD.r(ctx, x, y, w, 1, HD.lt(c, k)); HD.r(ctx, x, y, 1, h, HD.lt(c, k));
        HD.r(ctx, x, y + h - 1, w, 1, HD.dk(c, k * 1.6)); HD.r(ctx, x + w - 1, y, 1, h, HD.dk(c, k * 1.6));
    },
    // outlined rectangle (dark 1px frame, flat fill, bevel)
    plate(ctx, x, y, w, h, c, k = 0.18) {
        HD.r(ctx, x, y, w, h, HD.dk(c, 0.55));
        HD.r(ctx, x + 1, y + 1, w - 2, h - 2, c);
        HD.bevel(ctx, x + 1, y + 1, w - 2, h - 2, c, k);
    },
    seeded(seed) { let s = (seed * 9301 + 49297) % 233280 || 7; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; },
    // scatter of single pixels inside a rect (weathering, dirt, grass)
    fleck(ctx, x, y, w, h, c, n, rnd) { ctx.fillStyle = c; for (let i = 0; i < n; i++) ctx.fillRect(x + Math.floor(rnd() * w), y + Math.floor(rnd() * h), 1, 1); },
    // paint-over of a finished canvas (used for corpses / wrecks): darken everything that is already drawn
    tint(ctx, w, h, rgba) { ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = rgba; ctx.fillRect(0, 0, w, h); ctx.restore(); },
    // the vehicle hull outline colour used by the whole bank
    OUT: '#11161d'
};

// Boots drawn by the renderer for the walking animation (sprite-local, soldier facing +X, feet behind the torso)
const SOLDIER_BOOT = { x: 4, y1: 8, y2: 14, w: 3, h: 3, color: '#1b1f24' };

function initSpritesHD() {
    const { r, c, e, dk, lt, bevel, plate, seeded, fleck, tint } = HD;

    // =====================================================================
    // INFANTRY (24x24, facing +X, centre ≈ (11,12))
    // =====================================================================
    // cfg: uniform, vest, helmet, skin, gun, gunLen, weapon, pack, patch, cap(true = soft cap, no visor), extra(ctx)
    const drawSoldier = (ctx, cfg, withFeet) => {
        const skin = cfg.skin || '#c99a6e';
        if (withFeet) { r(ctx, SOLDIER_BOOT.x, SOLDIER_BOOT.y1, 3, 3, SOLDIER_BOOT.color); r(ctx, SOLDIER_BOOT.x, SOLDIER_BOOT.y2, 3, 3, SOLDIER_BOOT.color); }
        // backpack / kit behind the torso (-X)
        if (cfg.pack) { r(ctx, 2, 8, 4, 8, dk(cfg.pack, 0.45)); r(ctx, 3, 9, 3, 6, cfg.pack); r(ctx, 3, 11, 3, 1, dk(cfg.pack, 0.3)); }
        // torso: uniform with dark outline, shoulders, belt
        // Graphics overhaul: rounded shoulders (an outlined oval) instead of a box, lit on the leading shoulder
        e(ctx, 11, 12, 5.6, 7.6, dk(cfg.uniform, 0.55));
        e(ctx, 11, 12, 4.7, 6.7, cfg.uniform);
        e(ctx, 12, 11, 2.6, 5.2, lt(cfg.uniform, 0.07));
        r(ctx, 8, 6, 3, 2, lt(cfg.uniform, 0.2)); r(ctx, 8, 16, 3, 2, lt(cfg.uniform, 0.12));   // shoulder pads
        r(ctx, 7, 11, 8, 1, dk(cfg.uniform, 0.35));                                            // belt
        r(ctx, 6, 10, 1, 4, dk(cfg.uniform, 0.3));                                             // back in shadow
        // plate carrier / vest with pouches
        r(ctx, 8, 7, 6, 10, cfg.vest);
        r(ctx, 9, 8, 1, 8, lt(cfg.vest, 0.14));
        r(ctx, 10, 9, 2, 2, dk(cfg.vest, 0.3)); r(ctx, 10, 13, 2, 2, dk(cfg.vest, 0.3)); r(ctx, 12, 11, 1, 2, dk(cfg.vest, 0.3));
        if (cfg.patch) r(ctx, 7, 12, 2, 2, cfg.patch);
        // arms: rear sleeve to the grip, front sleeve to the fore-grip
        const sleeve = cfg.uniform;
        r(ctx, 11, 8, 5, 2, sleeve); r(ctx, 15, 9, 2, 3, skin);          // front arm & hand on the fore-end
        r(ctx, 9, 16, 5, 2, sleeve); r(ctx, 12, 15, 2, 2, skin);         // rear arm & hand at the grip
        // weapon
        const g = cfg.gun || '#161b22', L = cfg.gunLen || 0;
        if (cfg.weapon === 'wrench') {
            r(ctx, 12, 13, 8, 2, '#8b949e'); r(ctx, 19, 12, 2, 4, '#8b949e'); r(ctx, 20, 13, 1, 2, '#c9d1d9');
        } else if (cfg.weapon === 'crate') {
            r(ctx, 12, 11, 7, 6, '#7a5a34'); r(ctx, 13, 12, 5, 4, '#b59b6d'); r(ctx, 13, 12, 5, 1, '#d4bc90'); r(ctx, 15, 13, 1, 2, '#f85149');
        } else if (cfg.weapon && cfg.weapon !== 'none') {
            r(ctx, 8, 13, 4, 3, dk(g, 0.1));                           // stock
            r(ctx, 11, 13, L, 3, g);                                   // receiver + barrel
            r(ctx, 11, 13, L, 1, lt(g, 0.22));                         // top highlight
            r(ctx, 11 + L - 2, 14, 2, 1, lt(g, 0.4));                  // muzzle
            if (cfg.weapon === 'rifle') { r(ctx, 14, 16, 2, 3, dk(g, 0.05)); r(ctx, 12, 12, 3, 1, lt(g, 0.3)); }           // magazine, sight rail
            if (cfg.weapon === 'shotgun') { r(ctx, 15, 16, 3, 2, '#6b4a2b'); r(ctx, 8, 13, 4, 3, '#5a3d24'); }             // pump & wooden stock
            if (cfg.weapon === 'sniper') { r(ctx, 13, 11, 5, 2, '#0d1117'); r(ctx, 17, 11, 1, 1, '#58a6ff'); r(ctx, 20, 16, 1, 2, '#8b949e'); r(ctx, 22, 16, 1, 2, '#8b949e'); } // scope + bipod
            if (cfg.weapon === 'lmg') { r(ctx, 13, 16, 4, 3, '#2d3b2f'); r(ctx, 13, 17, 4, 1, '#d29922'); r(ctx, 11, 12, 4, 1, lt(g, 0.3)); } // box mag & belt
            if (cfg.weapon === 'pistol') { r(ctx, 8, 13, 4, 3, cfg.uniform); r(ctx, 13, 16, 2, 2, dk(g, 0.1)); }           // no stock, short grip
        }
        // helmet / cap
        const h = cfg.helmet;
        if (cfg.cap) {
            c(ctx, 11, 12, 5, dk(h, 0.4)); c(ctx, 11, 12, 4, h); c(ctx, 10, 11, 2, lt(h, 0.14));
            r(ctx, 14, 10, 3, 4, dk(h, 0.15));                         // cap peak
        } else {
            c(ctx, 11, 12, 5.5, dk(h, 0.5)); c(ctx, 11, 12, 5, h);
            // Graphics overhaul: helmet cover — a band, mottled cloth and a domed crown light
            ctx.strokeStyle = dk(h, 0.28); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(11, 12, 3.6, Math.PI * 0.55, Math.PI * 1.45); ctx.stroke();
            { const hr = seeded(h.length * 17 + (cfg.gunLen || 3)); fleck(ctx, 8, 9, 6, 6, dk(h, 0.18), 5, hr); fleck(ctx, 8, 9, 6, 6, lt(h, 0.1), 4, hr); }
            c(ctx, 10, 11, 2.2, lt(h, 0.16));                          // highlight
            r(ctx, 9, 10, 1, 1, lt(h, 0.38));
            r(ctx, 7, 10, 1, 4, dk(h, 0.3));                           // nape rim
            r(ctx, 13, 15, 2, 1, dk(h, 0.5));                          // chin strap
            if (cfg.goggles !== false) { r(ctx, 12, 8, 3, 1, '#0d1117'); }   // goggle strap / NVG mount
        }
        if (cfg.visor !== false) r(ctx, 14, 10, 2, 4, '#79c0ff');     // visor / eye line (kept from V9)
        if (cfg.extra) cfg.extra(ctx);
    };

    const soldierCfgs = {
        engineer:     { uniform: '#b7832a', vest: '#8a6420', helmet: '#f2cc60', gun: '#8b949e', gunLen: 7, weapon: 'pistol', pack: '#5c4d32', patch: '#f2cc60',
                        extra: (ctx) => { r(ctx, 2, 6, 2, 1, '#c9d1d9'); r(ctx, 3, 5, 1, 3, '#c9d1d9'); } },             // wrench poking out of the tool bag
        rifleman:     { uniform: '#3b6e3c', vest: '#2b4d2c', helmet: '#274728', gun: '#161b22', gunLen: 10, weapon: 'rifle', pack: '#3a5a3a', patch: '#56d364' },
        shotgunner:   { uniform: '#2f4f4f', vest: '#1f3838', helmet: '#1c3030', gun: '#30363d', gunLen: 9, weapon: 'shotgun', pack: null, patch: '#f85149',
                        extra: (ctx) => { ctx.fillStyle = '#da3633'; for (let i = 0; i < 4; i++) ctx.fillRect(8, 7 + i * 2, 1, 1); } },     // shell bandolier
        sniper:       { uniform: '#4a5d42', vest: '#3e4f38', helmet: '#34422e', gun: '#0d1117', gunLen: 14, weapon: 'sniper', pack: '#3a4a32', patch: '#8b949e',
                        extra: (ctx) => { const rnd = seeded(31); fleck(ctx, 5, 4, 12, 16, '#5f6b3a', 14, rnd); fleck(ctx, 5, 4, 12, 16, '#2f3a26', 10, rnd); } }, // ghillie
        heavy:        { uniform: '#2c3e50', vest: '#1a2a3a', helmet: '#1a252f', gun: '#484f58', gunLen: 12, weapon: 'lmg', pack: '#3b4a32', patch: '#ffa657',
                        extra: (ctx) => { r(ctx, 7, 6, 2, 2, '#5a6b7a'); r(ctx, 7, 16, 2, 2, '#5a6b7a'); } },             // shoulder armour
        medic:        { uniform: '#5a6b4e', vest: '#4a5a40', helmet: '#d0d7de', gun: '#161b22', gunLen: 6, weapon: 'pistol', pack: null, patch: '#f85149',
                        extra: (ctx) => { r(ctx, 9, 11, 5, 2, '#f85149'); r(ctx, 10, 10, 2, 5, '#f85149'); r(ctx, 4, 13, 5, 5, '#e6edf3'); r(ctx, 5, 15, 3, 1, '#f85149'); r(ctx, 6, 14, 1, 3, '#f85149'); } },
        mechanic:     { uniform: '#4e5a3e', vest: '#e3b341', helmet: '#3b4a32', gun: '#8b949e', gunLen: 0, weapon: 'wrench', pack: '#8c6239', patch: '#e3b341',
                        extra: (ctx) => { r(ctx, 8, 11, 7, 2, '#e3b341'); r(ctx, 3, 9, 3, 1, '#161b22'); } },            // helmet stripe, toolbox clasp
        fooddelivery: { uniform: '#5a6b4e', vest: '#4f5f44', helmet: '#4a5740', cap: true, gun: null, weapon: 'crate', pack: '#8c6239', patch: '#f2cc60',
                        extra: (ctx) => { r(ctx, 2, 10, 4, 1, '#d29922'); r(ctx, 2, 13, 4, 1, '#d29922'); r(ctx, 8, 11, 7, 1, '#e3b341'); } },
        // owner request (V15 small additions): Field Commander — dark officer's uniform, maroon beret with a gold badge,
        // radio pack with a whip antenna, gold shoulder boards, sidearm
        commander:    { uniform: '#3d4a36', vest: '#2e3829', helmet: '#7a2430', cap: true, gun: '#161b22', gunLen: 6, weapon: 'pistol', pack: '#4a5240', patch: '#f2cc60', visor: false,
                        extra: (ctx) => {
                            r(ctx, 1, 4, 1, 6, '#0d1117'); r(ctx, 1, 3, 1, 1, '#8b949e');               // radio whip antenna
                            r(ctx, 3, 10, 2, 1, '#56d364');                                          // radio status lamp
                            r(ctx, 7, 6, 2, 1, '#f2cc60'); r(ctx, 7, 17, 2, 1, '#f2cc60');           // gold shoulder boards
                            r(ctx, 12, 11, 2, 2, '#f2cc60'); r(ctx, 12, 11, 1, 1, '#fff1a8');        // beret badge
                            r(ctx, 14, 11, 1, 2, '#c99a6e');                                         // face under the beret
                        } }
    };
    for (const [type, cfg] of Object.entries(soldierCfgs)) {
        SpriteBank['unit_' + type] = createPixelCanvas(24, 24, (ctx) => drawSoldier(ctx, cfg, true));
        SpriteBank['unit_' + type + '_body'] = createPixelCanvas(24, 24, (ctx) => drawSoldier(ctx, cfg, false));
    }

    // Fabrication update: HAZMAT SQUAD reskins (`unit_hz_<type>` + `_body`, same 24x24 frame, facing, boots and weapon
    // art as the trooper they are based on): orange sealed suit, hood with a dark face shield and respirator filter,
    // black gloves, grey air tank on the back, duct-taped wrists, yellow radiation badge. Drawn for `ent.hazmat` units.
    const HZ = { suit: '#e2731c', apron: '#c45f17', hood: '#ee8a2c', glove: '#1f2328', tank: '#8b949e', shield: '#1b2731', glint: '#7fb6d6', filt: '#30363d', tape: '#b7b1a2' };
    const hazmatExtra = (base) => (ctx) => {
        if (base) base(ctx);
        r(ctx, 9, 8, 1, 8, dk(HZ.hood, 0.28));                         // hood seam
        r(ctx, 14, 9, 2, 6, HZ.shield); r(ctx, 15, 10, 1, 2, HZ.glint); // wide face shield
        r(ctx, 16, 11, 2, 2, HZ.filt); r(ctx, 17, 11, 1, 1, '#6e7681'); // respirator filter
        r(ctx, 14, 9, 1, 1, HZ.tape); r(ctx, 11, 17, 1, 1, HZ.tape);    // taped cuffs
        r(ctx, 3, 9, 2, 6, lt(HZ.tank, 0.2));                           // air-tank highlight
    };
    for (const type of ['engineer', 'rifleman', 'shotgunner', 'sniper', 'heavy']) {
        const base = soldierCfgs[type];
        const cfg = Object.assign({}, base, {
            uniform: HZ.suit, vest: HZ.apron, helmet: HZ.hood, skin: HZ.glove, pack: HZ.tank, patch: '#f2cc60',
            cap: false, visor: false, goggles: false,
            extra: hazmatExtra(type === 'sniper' ? null : base.extra)   // (no ghillie flecks over a hazmat suit)
        });
        SpriteBank['unit_hz_' + type] = createPixelCanvas(24, 24, (ctx) => drawSoldier(ctx, cfg, true));
        SpriteBank['unit_hz_' + type + '_body'] = createPixelCanvas(24, 24, (ctx) => drawSoldier(ctx, cfg, false));
    }

    // ---- civilians, survivor specialists & militia (24x24) ----
    const drawCivilian = (ctx, cv, withFeet) => {
        if (withFeet) { r(ctx, SOLDIER_BOOT.x, SOLDIER_BOOT.y1, 3, 3, cv.shoes || '#2b2b2b'); r(ctx, SOLDIER_BOOT.x, SOLDIER_BOOT.y2, 3, 3, cv.shoes || '#2b2b2b'); }
        r(ctx, 6, 5, 10, 14, dk(cv.shirt, 0.55));
        r(ctx, 7, 6, 8, 12, cv.shirt);
        r(ctx, 7, 6, 8, 1, lt(cv.shirt, 0.18));
        r(ctx, 7, 11, 8, 1, dk(cv.shirt, 0.25));
        if (cv.jacket) { r(ctx, 7, 6, 2, 12, cv.jacket); r(ctx, 13, 6, 2, 12, cv.jacket); }
        if (cv.pants) r(ctx, 5, 8, 2, 8, cv.pants);
        r(ctx, 11, 8, 5, 2, cv.shirt); r(ctx, 15, 9, 2, 2, cv.skin);     // arms
        r(ctx, 10, 15, 5, 2, cv.shirt); r(ctx, 13, 16, 2, 2, cv.skin);
        if (cv.extra) cv.extra(ctx);
        c(ctx, 11, 12, 4.5, dk(cv.skin, 0.45)); c(ctx, 11, 12, 4, cv.skin);
        ctx.fillStyle = cv.hair; ctx.beginPath(); ctx.arc(10.5, 12, 4, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
        r(ctx, 13, 10, 1, 1, '#1b1f24'); r(ctx, 13, 13, 1, 1, '#1b1f24');   // eyes
        if (cv.hat) { c(ctx, 11, 12, 4, cv.hat); r(ctx, 13, 10, 3, 4, dk(cv.hat, 0.2)); }
    };
    const civVariants = [
        { shirt: '#4a6fa5', pants: '#2b3445', hair: '#3b2a1e', skin: '#c99a6e', jacket: '#3a5580', shoes: '#2b2b2b' },
        { shirt: '#8a4f9e', pants: '#3a3340', hair: '#d8b25a', skin: '#e0b48a', shoes: '#4a3a2a' },
        { shirt: '#b8860b', pants: '#2f3a2f', hair: '#1c1410', skin: '#8d5a3b', jacket: '#5a4a2a', shoes: '#1b1f24' }
    ];
    civVariants.forEach((cv, i) => {
        SpriteBank['surv_civilian' + i] = createPixelCanvas(24, 24, (ctx) => drawCivilian(ctx, cv, true));
        SpriteBank['surv_civilian' + i + '_body'] = createPixelCanvas(24, 24, (ctx) => drawCivilian(ctx, cv, false));
    });
    const survMedic = { shirt: '#d0d7de', pants: '#30363d', hair: '#2b2016', skin: '#c99a6e', shoes: '#e6edf3',
        extra: (ctx) => { r(ctx, 9, 9, 5, 1, '#f85149'); r(ctx, 11, 7, 1, 5, '#f85149'); r(ctx, 16, 15, 4, 4, '#e6edf3'); r(ctx, 17, 16, 2, 2, '#f85149'); } };
    const survMech = { shirt: '#d1792c', pants: '#8a4a17', hair: '#3b2a1e', skin: '#a8754c', hat: '#1f6feb', shoes: '#2b2b2b',
        extra: (ctx) => { r(ctx, 17, 6, 5, 2, '#8b949e'); r(ctx, 21, 5, 2, 4, '#8b949e'); r(ctx, 8, 8, 2, 8, '#8a4a17'); r(ctx, 12, 8, 2, 8, '#8a4a17'); } };
    SpriteBank.surv_medic = createPixelCanvas(24, 24, (ctx) => drawCivilian(ctx, survMedic, true));
    SpriteBank.surv_medic_body = createPixelCanvas(24, 24, (ctx) => drawCivilian(ctx, survMedic, false));
    SpriteBank.surv_mechanic = createPixelCanvas(24, 24, (ctx) => drawCivilian(ctx, survMech, true));
    SpriteBank.surv_mechanic_body = createPixelCanvas(24, 24, (ctx) => drawCivilian(ctx, survMech, false));
    const militiaCfg = { uniform: '#7a2f2a', vest: '#2f4a6b', helmet: '#4a5d42', cap: true, gun: '#161b22', gunLen: 11, weapon: 'rifle', pack: null, patch: '#58a6ff', visor: false,
        extra: (ctx) => { ctx.fillStyle = '#2a1a18'; for (let y = 7; y < 18; y += 3) ctx.fillRect(7, y, 8, 1); r(ctx, 8, 13, 4, 3, '#6b4a2b'); r(ctx, 13, 5, 3, 2, '#58a6ff'); } };
    SpriteBank.surv_militia = createPixelCanvas(24, 24, (ctx) => drawSoldier(ctx, militiaCfg, true));
    SpriteBank.surv_militia_body = createPixelCanvas(24, 24, (ctx) => drawSoldier(ctx, militiaCfg, false));
    for (let i = 0; i < 3; i++) { SpriteBank['unit_surv_civilian' + i] = SpriteBank['surv_civilian' + i]; SpriteBank['unit_surv_civilian' + i + '_body'] = SpriteBank['surv_civilian' + i + '_body']; }
    SpriteBank.unit_surv_civilian = SpriteBank.surv_civilian0; SpriteBank.unit_surv_civilian_body = SpriteBank.surv_civilian0_body;
    SpriteBank.unit_surv_medic = SpriteBank.surv_medic; SpriteBank.unit_surv_medic_body = SpriteBank.surv_medic_body;
    SpriteBank.unit_surv_mechanic = SpriteBank.surv_mechanic; SpriteBank.unit_surv_mechanic_body = SpriteBank.surv_mechanic_body;
    SpriteBank.unit_surv_militia = SpriteBank.surv_militia; SpriteBank.unit_surv_militia_body = SpriteBank.surv_militia_body;

    // ---- hostile mercenaries (24x24) ----
    const mercCfgs = {
        raider:   { uniform: '#5b4630', vest: '#3f3022', helmet: '#3a2a1f', gun: '#161b22', gunLen: 10, weapon: 'shotgun', pack: null, patch: '#b62f2a', visor: false, goggles: false,
                    extra: (ctx) => { r(ctx, 7, 4, 2, 2, '#8b949e'); r(ctx, 12, 4, 2, 2, '#8b949e'); r(ctx, 7, 18, 2, 2, '#8b949e'); r(ctx, 12, 18, 2, 2, '#8b949e'); r(ctx, 12, 9, 4, 6, '#b62f2a'); r(ctx, 15, 10, 1, 2, '#f2cc60'); } },
        gunner:   { uniform: '#4e3b2c', vest: '#7d858f', helmet: '#2d333b', gun: '#30363d', gunLen: 12, weapon: 'lmg', pack: '#3b3b3b', patch: '#a35d29', visor: false, goggles: false,
                    extra: (ctx) => { r(ctx, 8, 7, 2, 3, '#a35d29'); r(ctx, 14, 9, 2, 2, '#ff7b72'); r(ctx, 14, 13, 2, 2, '#ff7b72'); r(ctx, 13, 11, 4, 2, '#1c2128'); } },   // gas mask lenses & filter
        marksman: { uniform: '#4a4330', vest: '#3b3626', helmet: '#3b3226', gun: '#0d1117', gunLen: 13, weapon: 'sniper', pack: null, patch: '#b62f2a', visor: false, goggles: false,
                    extra: (ctx) => { const rnd = seeded(77); fleck(ctx, 5, 4, 12, 16, '#5f5a3a', 14, rnd); r(ctx, 13, 10, 3, 4, '#b62f2a'); } }
    };
    for (const [type, cfg] of Object.entries(mercCfgs)) {
        SpriteBank['merc_' + type] = createPixelCanvas(24, 24, (ctx) => drawSoldier(ctx, cfg, true));
        SpriteBank['merc_' + type + '_body'] = createPixelCanvas(24, 24, (ctx) => drawSoldier(ctx, cfg, false));
    }

    // =====================================================================
    // ZOMBIES — same canvas sizes & radii as V9, three palette variants each
    // =====================================================================
    SpriteBank.zombieVariants = {};
    const ZFEET = {};   // sprite-local foot anchors for the walking animation (facing +X, feet behind the body)
    // Graphics overhaul: the common infected are drawn as hunched, organic figures — rounded shoulders under a torn
    // shirt, one arm reaching further than the other, bony hands, a lolling skull with sunken sockets, bite wounds and
    // blood. Same canvas sizes, radii and foot anchors (ZFEET) as before, so the walk cycle, hit boxes and corpses fit.
    const zombieOrganic = (ctx, sz, cfg, v, withFeet) => {
        const rnd = seeded(cfg.seed + v * 131);
        const mid = sz / 2, R = cfg.r;
        const skin = cfg.skins[v % cfg.skins.length], shirt = cfg.shirts[v % cfg.shirts.length];
        const bw = (R + 2) * 2, bh = (R + 3) * 2, bx = mid - R - 2, by = mid - R - 3;
        const pants = cfg.pants || shirt, OUT = '#14100f';
        if (withFeet) { r(ctx, bx - 2, by + 3, 3, 3, dk(pants, 0.5)); r(ctx, bx - 2, by + bh - 6, 3, 3, dk(pants, 0.5)); }
        // arms first (under the shoulders): bony forearms reaching forward, the lower one bent shorter
        const aw = cfg.armLen || 7, reach = [aw, Math.max(4, aw - 2 - (v % 2))];
        [-1, 1].forEach((s, i) => {
            const y0 = mid + s * (R + 2.2), len = reach[i], x0 = mid - 0.5;
            const yEnd = y0 - s * (i === 1 ? 1.5 : 0.5);
            ctx.strokeStyle = OUT; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + len + 1, yEnd); ctx.stroke();
            ctx.strokeStyle = dk(skin, 0.12); ctx.lineWidth = 2.2;
            ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + len + 1, yEnd); ctx.stroke();
            ctx.strokeStyle = lt(skin, 0.14); ctx.lineWidth = 0.9;
            ctx.beginPath(); ctx.moveTo(x0 + 1, y0 - s * 0.6); ctx.lineTo(x0 + len, yEnd - s * 0.6); ctx.stroke();
            // sleeve stump torn at the elbow
            r(ctx, Math.round(x0), Math.round(y0 - 1.5), 3, 3, dk(shirt, 0.15));
            // hand: knuckles + three claw-like fingers
            const hx = Math.round(x0 + len + 1), hy = Math.round(yEnd);
            r(ctx, hx - 1, hy - 2, 3, 4, OUT); r(ctx, hx - 1, hy - 1, 2, 2, lt(skin, 0.1));
            const cl = cfg.claw || lt(skin, 0.32);
            ctx.fillStyle = cl; ctx.fillRect(hx + 2, hy - 2, 1, 1); ctx.fillRect(hx + 2, hy, 1, 1); ctx.fillRect(hx + 2, hy + 1 - (s > 0 ? 0 : 2), 1, 1);
        });
        ctx.lineCap = 'butt';
        // hunched shoulders & back: an outlined oval, darker toward the back (−X), torn shirt over grey skin
        const cx = mid - 1.5, rx = R + 1.3, ry = R + 3.4;
        e(ctx, cx, mid, rx + 1, ry + 1, OUT);
        e(ctx, cx, mid, rx, ry, dk(skin, 0.25));
        e(ctx, cx + 0.4, mid, rx - 0.8, ry - 0.8, shirt);
        e(ctx, cx + 1.2, mid - 0.6, rx * 0.55, ry * 0.62, lt(shirt, 0.12));         // lit shoulder blades
        e(ctx, cx - rx * 0.55, mid, rx * 0.35, ry * 0.8, dk(shirt, 0.28));            // hunched back in shadow
        ctx.fillStyle = dk(shirt, 0.35); for (let y = Math.round(mid - ry + 2); y < mid + ry - 2; y += 3) ctx.fillRect(Math.round(cx - 1), y, 1, 2);   // spine ridge under the cloth
        // rips (skin shows through) and a torn hem
        for (let i = 0; i < 5; i++) {
            const px = Math.round(cx - rx * 0.6 + rnd() * rx * 1.2), py = Math.round(mid - ry * 0.7 + rnd() * ry * 1.4);
            r(ctx, px, py, 1 + Math.floor(rnd() * 2), 1, skin); r(ctx, px, py + 1, 1, 1, dk(skin, 0.3));
        }
        // wounds, bites and blood soaked into the cloth
        const wound = cfg.wound || '#5c1828';
        for (let i = 0; i < 4; i++) {
            const px = Math.round(cx - rx * 0.5 + rnd() * rx), py = Math.round(mid - ry * 0.6 + rnd() * ry * 1.2);
            r(ctx, px, py, 2, 1, wound); r(ctx, px, py + 1, 1, 1, '#3a0d16'); if (rnd() < 0.5) r(ctx, px + 1, py - 1, 1, 1, '#8a2232');
        }
        if (cfg.ribs) { ctx.fillStyle = '#d8d0c0'; for (let i = 0; i < 3; i++) ctx.fillRect(Math.round(cx - 2), Math.round(mid - 3 + i * 3), 4, 1); }
        if (cfg.extra) cfg.extra(ctx, rnd, v, mid);
        // head: lolling slightly forward, sunken sockets, glowing pupils, slack jaw with blood
        const hx = mid + R * 0.5, hy = mid + (v === 1 ? 0.5 : (v === 2 ? -0.5 : 0));
        const R0 = R; { const R = R0 * 0.84;
        c(ctx, hx, hy, R + 0.9, OUT);
        c(ctx, hx, hy, R, cfg.head);
        c(ctx, hx - R * 0.25, hy - R * 0.2, R * 0.62, lt(cfg.head, 0.13));
        c(ctx, hx - R * 0.35, hy - R * 0.35, R * 0.25, lt(cfg.head, 0.28));
        if (cfg.hair) {   // patchy, matted hair on the back of the skull (a bald spot per variant)
            ctx.fillStyle = cfg.hair; ctx.beginPath(); ctx.arc(hx - 0.8, hy, R, Math.PI * 0.62, Math.PI * 1.38); ctx.fill();
            ctx.fillStyle = cfg.head; ctx.fillRect(Math.round(hx - R + 1 + v), Math.round(hy - 1 + (v - 1)), 2, 1);
            ctx.fillStyle = lt(cfg.hair, 0.18); ctx.fillRect(Math.round(hx - R + 1), Math.round(hy - 2), 1, 1); ctx.fillRect(Math.round(hx - R + 2), Math.round(hy + 2), 1, 1);
        }
        const eye = cfg.eyes || '#ffd166';
        r(ctx, Math.round(hx + 1), Math.round(hy - 2.5), 3, 2, dk(cfg.head, 0.55)); r(ctx, Math.round(hx + 1), Math.round(hy + 0.5), 3, 2, dk(cfg.head, 0.55));   // sockets
        r(ctx, Math.round(hx + 2), Math.round(hy - 2), 2, 1, eye); r(ctx, Math.round(hx + 2), Math.round(hy + 1), 2, 1, eye);
        r(ctx, Math.round(hx + 3), Math.round(hy - 2), 1, 1, lt(eye, 0.6)); r(ctx, Math.round(hx + 3), Math.round(hy + 1), 1, 1, lt(eye, 0.6));
        r(ctx, Math.round(hx + R - 2), Math.round(hy - 0.5), 2, 2, '#2b0d0d');   // slack jaw
        r(ctx, Math.round(hx + R - 1), Math.round(hy - 0.5), 1, 1, '#d8d0c0');
        r(ctx, Math.round(hx + R - 2), Math.round(hy + 1.5), 1, 1, '#7a1a22');   // blood at the mouth
        if (v === 2) r(ctx, Math.round(hx - 1), Math.round(hy - R + 1), 2, 1, '#7a1a22');   // a scalp wound on one variant
        }
        if (cfg.headExtra) cfg.headExtra(ctx, rnd, v, mid);
        ZFEET[cfg.key] = { x: bx - 2, y1: by + 3, y2: by + bh - 6, color: dk(pants, 0.5) };
    };
    const zombieBase = (ctx, sz, cfg, v, withFeet) => {
        if (cfg.organic !== false) return zombieOrganic(ctx, sz, cfg, v, withFeet);
        const rnd = seeded(cfg.seed + v * 131);
        const mid = sz / 2, R = cfg.r;
        const skin = cfg.skins[v % cfg.skins.length], shirt = cfg.shirts[v % cfg.shirts.length];
        const bw = (R + 2) * 2, bh = (R + 3) * 2, bx = mid - R - 2, by = mid - R - 3;
        if (withFeet) { r(ctx, bx - 2, by + 3, 3, 3, dk(cfg.pants || shirt, 0.5)); r(ctx, bx - 2, by + bh - 6, 3, 3, dk(cfg.pants || shirt, 0.5)); }
        // torso with torn clothing over greyed skin (corners notched so the body reads as a hunched figure)
        r(ctx, bx, by, bw, bh, dk(skin, 0.55));
        r(ctx, bx + 1, by + 1, bw - 2, bh - 2, skin);
        r(ctx, bx + 2, by + 2, bw - 4, bh - 4, shirt);
        r(ctx, bx + 2, by + 2, bw - 4, 1, lt(shirt, 0.15));
        r(ctx, bx + 2, by + bh - 3, bw - 4, 1, dk(shirt, 0.3));
        r(ctx, bx + 2, by + 3, 1, bh - 6, lt(shirt, 0.08));
        ctx.clearRect(bx, by, 2, 1); ctx.clearRect(bx, by, 1, 2); ctx.clearRect(bx + bw - 2, by, 2, 1); ctx.clearRect(bx + bw - 1, by, 1, 2);
        ctx.clearRect(bx, by + bh - 1, 2, 1); ctx.clearRect(bx, by + bh - 2, 1, 2); ctx.clearRect(bx + bw - 2, by + bh - 1, 2, 1); ctx.clearRect(bx + bw - 1, by + bh - 2, 1, 2);
        r(ctx, bx + 1, by + 1, 2, bh - 2, dk(skin, 0.25));   // hunched back / shoulder shadow (−X side)
        ctx.fillStyle = skin;                                        // rips in the shirt
        for (let i = 0; i < 5; i++) ctx.fillRect(bx + 2 + Math.floor(rnd() * (bw - 5)), by + 2 + Math.floor(rnd() * (bh - 5)), 1 + Math.floor(rnd() * 2), 1);
        ctx.fillStyle = cfg.wound || '#5c1828';                       // wounds / gore
        for (let i = 0; i < 4; i++) ctx.fillRect(bx + 2 + Math.floor(rnd() * (bw - 5)), by + 2 + Math.floor(rnd() * (bh - 5)), 2, 1);
        if (cfg.ribs) { ctx.fillStyle = '#d8d0c0'; for (let i = 0; i < 3; i++) ctx.fillRect(bx + 3, by + 4 + i * 3, bw - 7, 1); }
        // outstretched arms (+X) with clawed hands
        const aw = cfg.armLen || 7;
        r(ctx, mid + 2, by, aw, 3, dk(skin, 0.2)); r(ctx, mid + 2, by + bh - 3, aw, 3, dk(skin, 0.2));
        r(ctx, mid + 2, by + 1, aw - 1, 1, skin); r(ctx, mid + 2, by + bh - 2, aw - 1, 1, skin);
        r(ctx, mid + aw + 1, by - 1, 2, 2, cfg.claw || lt(skin, 0.3)); r(ctx, mid + aw + 1, by + bh - 1, 2, 2, cfg.claw || lt(skin, 0.3));
        if (cfg.extra) cfg.extra(ctx, rnd, v, mid);
        // head: skull with hair patch, glowing eyes facing +X, dark mouth
        c(ctx, mid, mid, R + 0.5, dk(cfg.head, 0.5)); c(ctx, mid, mid, R, cfg.head);
        c(ctx, mid - 1, mid - 1, R * 0.45, lt(cfg.head, 0.12));
        if (cfg.hair) { ctx.fillStyle = cfg.hair; ctx.beginPath(); ctx.arc(mid - 1, mid, R, Math.PI * 0.6, Math.PI * 1.4); ctx.fill(); }
        r(ctx, mid + 2, mid - 2, 2, 1, cfg.eyes || '#ffd166'); r(ctx, mid + 2, mid + 1, 2, 1, cfg.eyes || '#ffd166');
        r(ctx, mid + R - 2, mid, 2, 1, '#2b0d0d');
        if (cfg.headExtra) cfg.headExtra(ctx, rnd, v, mid);
        ZFEET[cfg.key] = { x: bx - 2, y1: by + 3, y2: by + bh - 6, color: dk(cfg.pants || shirt, 0.5) };
    };
    const zombieCfgs = [
        { key: 'walker', sz: 24, r: 5, seed: 11, head: '#568259', skins: ['#5b7a5c', '#6f8a66', '#4f6e58'], shirts: ['#3f5e42', '#5a4a80', '#7a5436'], hair: '#2b2016', pants: '#2b3445' },
        { key: 'runner', sz: 24, r: 4, seed: 23, head: '#b84242', skins: ['#8a3a3a', '#a04a40', '#7a2d2d'], shirts: ['#7c2d2d', '#3a2a3a', '#8a5a2a'], hair: '#1c1410', armLen: 8, claw: '#d8d0c0', eyes: '#ffe08a' },
        { key: 'spitter', sz: 24, r: 5, seed: 37, head: '#7ee787', skins: ['#4f7a3a', '#5f8a44', '#3d5c2a'], shirts: ['#3d5c2a', '#5a5c2a', '#2d4c4a'], eyes: '#c3e04a',
          extra: (ctx, rnd, v, mid) => { c(ctx, mid - 7, mid, 4, '#2f5a2a'); c(ctx, mid - 7, mid, 3, '#7ee787'); r(ctx, mid - 8, mid - 1, 1, 1, '#c3e04a'); },
          headExtra: (ctx, rnd, v, mid) => { r(ctx, mid + 4, mid + 1, 1, 2, '#7ee787'); r(ctx, mid + 5, mid + 2, 1, 2, '#c3e04a'); } },
        { key: 'brute', sz: 34, r: 8, seed: 41, head: '#8a3b5e', skins: ['#5a2d44', '#6a3550', '#4a2536'], shirts: ['#4a2536', '#3a2a40', '#5a3030'], armLen: 9, claw: '#d8d0c0', ribs: false,
          extra: (ctx, rnd, v, mid) => { r(ctx, mid - 9, mid - 12, 3, 5, '#d8d0c0'); r(ctx, mid - 9, mid + 7, 3, 5, '#d8d0c0'); r(ctx, mid - 4, mid - 11, 2, 4, '#d8d0c0'); r(ctx, mid - 4, mid + 7, 2, 4, '#d8d0c0');
              ctx.fillStyle = '#8b949e'; for (let i = 0; i < 5; i++) ctx.fillRect(mid - 8 + i * 3, mid + 4, 2, 1); } }     // bone spikes & a chain
    ];
    for (const cfg of zombieCfgs) {
        SpriteBank.zombieVariants[cfg.key] = [];
        for (let v = 0; v < 3; v++) {
            const full = createPixelCanvas(cfg.sz, cfg.sz, (ctx) => zombieBase(ctx, cfg.sz, cfg, v, true));
            const body = createPixelCanvas(cfg.sz, cfg.sz, (ctx) => zombieBase(ctx, cfg.sz, cfg, v, false));
            SpriteBank.zombieVariants[cfg.key].push({ full, body });
        }
        SpriteBank['zombie_' + cfg.key] = SpriteBank.zombieVariants[cfg.key][0].full;
        SpriteBank['zombie_' + cfg.key + '_body'] = SpriteBank.zombieVariants[cfg.key][0].body;
    }
    // Update 3 mutants: bespoke bodies, 3 tints each
    const mutant = (key, sz, draw, feet) => {
        SpriteBank.zombieVariants[key] = [];
        for (let v = 0; v < 3; v++) {
            const full = createPixelCanvas(sz, sz, (ctx) => draw(ctx, v, true));
            const body = createPixelCanvas(sz, sz, (ctx) => draw(ctx, v, false));
            SpriteBank.zombieVariants[key].push({ full, body });
        }
        SpriteBank['zombie_' + key] = SpriteBank.zombieVariants[key][0].full;
        SpriteBank['zombie_' + key + '_body'] = SpriteBank.zombieVariants[key][0].body;
        if (feet) ZFEET[key] = feet;
    };
    const bloaterTints = ['#6f8a2c', '#7a8a2c', '#5f8a3c'];
    mutant('bloater', 34, (ctx, v, feet) => {
        const base = bloaterTints[v];
        if (feet) { r(ctx, 2, 10, 3, 3, '#2f3a16'); r(ctx, 2, 21, 3, 3, '#2f3a16'); }
        c(ctx, 16, 17, 13.5, '#2f3a16'); c(ctx, 16, 17, 13, dk(base, 0.35)); c(ctx, 15, 16, 10, base); c(ctx, 13, 14, 5, lt(base, 0.12));
        const rnd = seeded(50 + v);
        ctx.fillStyle = dk(base, 0.3); for (let i = 0; i < 6; i++) { const a = rnd() * Math.PI * 2, d = 6 + rnd() * 5; ctx.fillRect(Math.round(16 + Math.cos(a) * d), Math.round(17 + Math.sin(a) * d), 1, 3); }   // stretch marks
        [[9, 10, 3], [20, 9, 2], [11, 23, 3], [21, 22, 2], [16, 16, 2]].forEach(([px, py, pr]) => { c(ctx, px, py, pr + 0.5, '#8aa02a'); c(ctx, px, py, pr, '#c3e04a'); c(ctx, px - 1, py - 1, pr * 0.4, '#e8ff8a'); });
        c(ctx, 27, 17, 4.5, '#5a2540'); c(ctx, 27, 17, 4, '#8a3b5e'); r(ctx, 29, 15, 2, 1, '#ffd166'); r(ctx, 29, 18, 2, 1, '#ffd166');
        r(ctx, 25, 6, 5, 3, dk(base, 0.2)); r(ctx, 25, 25, 5, 3, dk(base, 0.2));
    }, { x: 2, y1: 10, y2: 21, color: '#2f3a16' });
    const stalkerTints = ['#5c1a1a', '#6a1f1f', '#4e1515'];
    mutant('stalker', 28, (ctx, v, feet) => {
        const m = stalkerTints[v];
        if (feet) { r(ctx, 4, 10, 3, 3, '#2b0d0d'); r(ctx, 4, 16, 3, 3, '#2b0d0d'); }
        r(ctx, 6, 8, 14, 12, '#2b0d0d'); r(ctx, 7, 9, 12, 10, m);
        ctx.fillStyle = lt(m, 0.25); for (let y = 10; y < 18; y += 3) ctx.fillRect(8, y, 10, 1);          // exposed muscle
        ctx.fillStyle = '#d8d0c0'; ctx.fillRect(9, 11, 1, 6); ctx.fillRect(16, 11, 1, 6);                   // bone
        r(ctx, 17, 6, 9, 2, '#d8d0c0'); r(ctx, 17, 20, 9, 2, '#d8d0c0'); r(ctx, 24, 4, 2, 3, '#f0ead8'); r(ctx, 24, 21, 2, 3, '#f0ead8'); r(ctx, 25, 3, 1, 2, '#f0ead8'); r(ctx, 25, 23, 1, 2, '#f0ead8');
        c(ctx, 14, 14, 4.5, '#1c0808'); c(ctx, 14, 14, 4, '#2b0d0d'); c(ctx, 13, 13, 1.5, '#4a1a1a');
        r(ctx, 16, 12, 2, 1, '#ffd166'); r(ctx, 16, 15, 2, 1, '#ffd166'); r(ctx, 17, 14, 1, 1, '#f0ead8');
    }, { x: 4, y1: 10, y2: 16, color: '#2b0d0d' });
    const screamerTints = ['#9aa39a', '#a8a8a0', '#8f9a9a'];
    mutant('screamer', 26, (ctx, v, feet) => {
        const m = screamerTints[v];
        if (feet) { r(ctx, 3, 8, 3, 3, '#5a5f5a'); r(ctx, 3, 15, 3, 3, '#5a5f5a'); }
        r(ctx, 5, 6, 12, 14, dk(m, 0.5)); r(ctx, 6, 7, 10, 12, m); r(ctx, 6, 7, 10, 1, lt(m, 0.2));
        ctx.fillStyle = dk(m, 0.3); ctx.fillRect(8, 9, 1, 8); ctx.fillRect(13, 9, 1, 8); ctx.fillRect(10, 12, 2, 1);   // gaunt ribs
        r(ctx, 14, 4, 6, 3, dk(m, 0.15)); r(ctx, 14, 19, 6, 3, dk(m, 0.15)); r(ctx, 19, 3, 2, 2, lt(m, 0.3)); r(ctx, 19, 21, 2, 2, lt(m, 0.3));
        c(ctx, 13, 13, 6.5, dk(m, 0.5)); c(ctx, 13, 13, 6, '#c9cfc4'); c(ctx, 12, 11, 2, '#e1e6dc');
        c(ctx, 16, 13, 3.5, '#3a0a10'); c(ctx, 16, 13, 3, '#5a0f18'); r(ctx, 16, 12, 2, 2, '#f85149');
        ctx.fillStyle = '#e6edf3'; ctx.fillRect(14, 11, 1, 1); ctx.fillRect(14, 15, 1, 1); ctx.fillRect(18, 11, 1, 1); ctx.fillRect(18, 15, 1, 1);   // teeth
        r(ctx, 12, 10, 1, 1, '#1b1f24'); r(ctx, 12, 15, 1, 1, '#1b1f24');
        ctx.strokeStyle = 'rgba(248, 81, 73, 0.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(16, 13, 8, -0.7, 0.7); ctx.stroke(); ctx.beginPath(); ctx.arc(16, 13, 11, -0.6, 0.6); ctx.stroke();
    }, { x: 3, y1: 8, y2: 15, color: '#5a5f5a' });
    const abomTints = ['#5c1f35', '#6a2440', '#4e1a2e'];
    mutant('abomination', 52, (ctx, v, feet) => {
        const m = abomTints[v];
        if (feet) { r(ctx, 1, 14, 5, 5, '#2b0f1b'); r(ctx, 1, 33, 5, 5, '#2b0f1b'); }
        e(ctx, 25, 26, 22.5, 20.5, '#1a0810'); e(ctx, 25, 26, 22, 20, '#2b0f1b'); e(ctx, 24, 26, 18, 16, m);
        const rnd = seeded(90 + v);
        [[16, 18, 6], [30, 20, 5], [20, 33, 6], [32, 33, 4], [12, 27, 4]].forEach(([px, py, pr]) => { c(ctx, px, py, pr, lt(m, 0.18)); c(ctx, px - 1, py - 1, pr * 0.4, lt(m, 0.35)); });   // fused bodies
        ctx.fillStyle = '#d8d0c0'; for (let i = 0; i < 6; i++) ctx.fillRect(10 + Math.floor(rnd() * 24), 14 + Math.floor(rnd() * 24), 1, 2);   // bone fragments
        r(ctx, 8, 8, 3, 7, '#d8d0c0'); r(ctx, 22, 4, 3, 7, '#d8d0c0'); r(ctx, 10, 38, 3, 7, '#d8d0c0'); r(ctx, 28, 41, 3, 7, '#d8d0c0');
        r(ctx, 7, 7, 2, 2, '#f0ead8'); r(ctx, 21, 3, 2, 2, '#f0ead8');
        r(ctx, 34, 5, 14, 8, '#2b0f1b'); r(ctx, 35, 6, 13, 6, '#4a1a2c'); r(ctx, 34, 39, 14, 8, '#2b0f1b'); r(ctx, 35, 40, 13, 6, '#4a1a2c');   // massive arms
        r(ctx, 46, 4, 5, 3, '#d8d0c0'); r(ctx, 46, 45, 5, 3, '#d8d0c0'); r(ctx, 48, 3, 2, 2, '#f0ead8'); r(ctx, 48, 47, 2, 2, '#f0ead8');
        ctx.fillStyle = '#5c1828'; for (let i = 0; i < 8; i++) ctx.fillRect(12 + Math.floor(rnd() * 24), 12 + Math.floor(rnd() * 26), 2, 1);
        [[36, 22], [38, 27], [35, 31], [40, 25], [37, 18]].forEach(([ex, ey]) => { r(ctx, ex - 1, ey - 1, 4, 4, '#3a0a10'); r(ctx, ex, ey, 2, 2, '#ff7b72'); r(ctx, ex, ey, 1, 1, '#ffd166'); });
        r(ctx, 40, 29, 6, 2, '#2b0d0d'); ctx.fillStyle = '#e6edf3'; for (let i = 0; i < 3; i++) ctx.fillRect(41 + i * 2, 29, 1, 1);   // maw
    }, { x: 1, y1: 14, y2: 33, color: '#2b0f1b', big: true });
    // V15 (new infected) — Climber: lean, long-limbed, oversized hooked claws, sinew and a rag round the waist
    const climberTints = ['#7f8f86', '#8d8672', '#75808f'];
    mutant('climber', 28, (ctx, v, feet) => {
        const m = climberTints[v];
        if (feet) { r(ctx, 2, 8, 4, 3, '#2a322e'); r(ctx, 2, 17, 4, 3, '#2a322e'); }
        // hind legs folded like a spider's
        r(ctx, 4, 7, 6, 2, dk(m, 0.45)); r(ctx, 4, 19, 6, 2, dk(m, 0.45)); r(ctx, 9, 8, 2, 3, dk(m, 0.3)); r(ctx, 9, 17, 2, 3, dk(m, 0.3));
        // narrow, arched body with a visible spine
        e(ctx, 12, 14, 7, 5, '#171c1a'); e(ctx, 12, 14, 6.3, 4.3, dk(m, 0.2)); e(ctx, 12, 13, 5, 2.6, m);
        ctx.fillStyle = '#d8d0c0'; for (let x = 7; x < 17; x += 2) ctx.fillRect(x, 13, 1, 2);
        r(ctx, 6, 11, 3, 6, ['#6b3b2a', '#3d4a68', '#5a5230'][v]); r(ctx, 6, 11, 3, 1, lt(['#6b3b2a', '#3d4a68', '#5a5230'][v], 0.2));
        // long arms reaching forward, elbows out
        r(ctx, 13, 7, 3, 3, dk(m, 0.3)); r(ctx, 13, 18, 3, 3, dk(m, 0.3));
        r(ctx, 15, 5, 7, 2, '#171c1a'); r(ctx, 15, 21, 7, 2, '#171c1a'); r(ctx, 15, 5, 7, 1, m); r(ctx, 15, 22, 7, 1, m);
        // hooked claws
        ctx.fillStyle = '#efe6cf';
        for (const [x, y] of [[22, 3], [23, 5], [22, 7]]) { ctx.fillRect(x, y, 3, 1); ctx.fillRect(x + 3, y + 1, 1, 1); }
        for (const [x, y] of [[22, 20], [23, 22], [22, 24]]) { ctx.fillRect(x, y, 3, 1); ctx.fillRect(x + 3, y - 1, 1, 1); }
        // small bald head, jaw open
        c(ctx, 18, 14, 4.2, '#171c1a'); c(ctx, 18, 14, 3.6, lt(m, 0.12)); c(ctx, 17, 13, 1.5, lt(m, 0.3));
        r(ctx, 20, 12, 2, 1, '#ffb13d'); r(ctx, 20, 15, 2, 1, '#ffb13d'); r(ctx, 21, 13, 1, 2, '#3a0a10');
    }, { x: 2, y1: 8, y2: 17, color: '#2a322e' });
    // Burrower: a broad, armoured digger — chitin plates over the back, earth-caked, two shovel claws, no eyes to speak of
    const burrowTints = ['#6d5638', '#5d5144', '#74603a'];
    mutant('burrower', 36, (ctx, v, feet) => {
        const m = burrowTints[v];
        if (feet) { r(ctx, 3, 9, 4, 4, '#241a10'); r(ctx, 3, 23, 4, 4, '#241a10'); }
        e(ctx, 15, 18, 12.5, 10.5, '#1c140c'); e(ctx, 15, 18, 11.8, 9.8, dk(m, 0.35)); e(ctx, 15, 17, 10, 8, dk(m, 0.12));
        // overlapping back plates, each with a lit front edge
        for (let i = 0; i < 4; i++) {
            const x = 5 + i * 5, h = [10, 15, 16, 13][i];
            r(ctx, x, 18 - (h >> 1), 5, h, dk(m, 0.1 + (i % 2) * 0.1)); r(ctx, x + 4, 18 - (h >> 1), 1, h, lt(m, 0.28)); r(ctx, x, 18 - (h >> 1), 1, h, '#1c140c');
            r(ctx, x + 1, 18 - (h >> 1), 3, 1, lt(m, 0.16));
        }
        const rnd = seeded(140 + v);
        ctx.fillStyle = '#9a8258'; for (let i = 0; i < 9; i++) ctx.fillRect(6 + Math.floor(rnd() * 18), 11 + Math.floor(rnd() * 14), 1 + Math.floor(rnd() * 2), 1);   // clods of earth
        // shovel arms
        for (const s of [-1, 1]) {
            const y = 18 + s * 11;
            r(ctx, 19, y - 2, 8, 4, '#1c140c'); r(ctx, 20, y - 1, 7, 2, dk(m, 0.05));
            r(ctx, 26, y - 4, 6, 8, '#1c140c'); r(ctx, 26, y - 3, 5, 6, '#a99c84'); r(ctx, 27, y - 3, 3, 1, '#d8cdb4');
            ctx.fillStyle = '#efe6cf'; for (let i = 0; i < 3; i++) ctx.fillRect(31, y - 3 + i * 2 + (s > 0 ? 1 : 0), 3, 1);
        }
        // blunt head: whiskered snout, tiny dead eyes, wide jaws
        c(ctx, 27, 18, 5, '#1c140c'); c(ctx, 27, 18, 4.3, '#8a5a4a'); c(ctx, 26, 17, 2, '#a87262'); r(ctx, 30, 16, 3, 4, '#3a0a10');
        ctx.fillStyle = '#efe6cf'; ctx.fillRect(31, 16, 1, 1); ctx.fillRect(31, 19, 1, 1); ctx.fillRect(33, 17, 1, 2);
        r(ctx, 28, 15, 1, 1, '#d8d0c0'); r(ctx, 28, 20, 1, 1, '#d8d0c0');
    }, { x: 3, y1: 9, y2: 23, color: '#241a10', big: true });
    // Alpha: towering, scarred, a mane of bone spines and a glowing ember of a chest wound
    const alphaTints = ['#4a3a3e', '#3e3a48', '#4c3f34'];
    mutant('alpha', 44, (ctx, v, feet) => {
        const m = alphaTints[v];
        if (feet) { r(ctx, 5, 12, 5, 5, '#140c0e'); r(ctx, 5, 27, 5, 5, '#140c0e'); }
        // tattered red cape of skin behind the shoulders
        ctx.fillStyle = '#4a0f12'; for (let i = 0; i < 11; i++) ctx.fillRect(4 + (i * 5) % 4, 11 + i * 2, 9, 2);
        ctx.fillStyle = '#7a1a1c'; for (let i = 0; i < 5; i++) ctx.fillRect(8, 13 + i * 4, 6, 1);
        // shoulders & torso
        e(ctx, 18, 22, 10.5, 14.5, '#0e0809'); e(ctx, 18, 22, 9.7, 13.7, dk(m, 0.2)); e(ctx, 19, 22, 7.5, 11, m); e(ctx, 21, 18, 3.5, 6, lt(m, 0.12));
        r(ctx, 13, 21, 11, 1, dk(m, 0.4)); r(ctx, 16, 14, 1, 7, dk(m, 0.35)); r(ctx, 16, 24, 1, 7, dk(m, 0.35));
        ctx.fillStyle = '#8f3030'; ctx.fillRect(14, 12, 6, 1); ctx.fillRect(15, 29, 5, 1); ctx.fillRect(20, 26, 1, 4);   // scars
        // bone mane
        for (const [x, y, w] of [[10, 5, 5], [7, 10, 6], [5, 15, 7], [4, 21, 8], [5, 27, 7], [7, 32, 6], [10, 37, 5]]) { r(ctx, x - 1, y - 1, w + 1, 3, '#0e0809'); r(ctx, x, y, w, 1, '#efe6cf'); r(ctx, x + 1, y + 1, w - 1, 1, '#b8ab90'); }
        // heavy arms with long claws
        for (const s of [-1, 1]) {
            const y = 22 + s * 15;
            c(ctx, 21, y, 4.6, '#0e0809'); c(ctx, 21, y, 3.9, dk(m, 0.08)); c(ctx, 21, y - 1, 1.8, lt(m, 0.2));
            r(ctx, 23, y - 3, 11, 6, '#0e0809'); r(ctx, 23, y - 2, 10, 4, dk(m, 0.05)); r(ctx, 23, y - 2, 10, 1, lt(m, 0.18));
            r(ctx, 32, y - 3, 4, 6, '#2a1416');
            ctx.fillStyle = '#efe6cf'; for (let i = 0; i < 3; i++) { ctx.fillRect(35, y - 3 + i * 2, 5 - (i === 1 ? 0 : 1), 1); }
        }
        // horned head, burning eyes
        c(ctx, 28, 22, 6.6, '#0e0809'); c(ctx, 28, 22, 5.9, lt(m, 0.05)); c(ctx, 26, 20, 2.4, lt(m, 0.2));
        r(ctx, 25, 14, 6, 2, '#efe6cf'); r(ctx, 30, 13, 3, 2, '#efe6cf'); r(ctx, 25, 28, 6, 2, '#efe6cf'); r(ctx, 30, 29, 3, 2, '#efe6cf');
        r(ctx, 30, 19, 3, 2, '#ff2d1a'); r(ctx, 30, 23, 3, 2, '#ff2d1a'); r(ctx, 31, 19, 1, 1, '#ffd166'); r(ctx, 31, 24, 1, 1, '#ffd166');
        r(ctx, 33, 20, 2, 4, '#3a0a10'); ctx.fillStyle = '#efe6cf'; ctx.fillRect(34, 20, 1, 1); ctx.fillRect(34, 23, 1, 1);
    }, { x: 5, y1: 12, y2: 27, color: '#140c0e', big: true });
    SpriteBank.zombieFeet = ZFEET;

    // =====================================================================
    // GROUND VEHICLES (hull only — turrets stay on their own rotating layers)
    // =====================================================================
    // generic wheeled chassis: tyres outside the hull along both long sides
    const wheels = (ctx, xs, yTop, yBot, w = 6, h = 4) => {
        for (const x of xs) { r(ctx, x, yTop, w, h, '#0d1117'); r(ctx, x + 1, yTop + 1, w - 2, h - 2, '#262b33'); r(ctx, x + 2, yTop + 1, 1, h - 2, '#3a414a');
                              r(ctx, x, yBot, w, h, '#0d1117'); r(ctx, x + 1, yBot + 1, w - 2, h - 2, '#262b33'); r(ctx, x + 2, yBot + 1, 1, h - 2, '#3a414a'); }
    };
    // tracked chassis: two dark track bands with tread blocks and return rollers
    const tracks = (ctx, x, w, yTop, yBot, th) => {
        for (const y of [yTop, yBot]) {
            r(ctx, x, y, w, th, '#0d1117'); r(ctx, x + 1, y + 1, w - 2, th - 2, '#262b33');
            ctx.fillStyle = '#3a414a'; for (let tx = x + 2; tx < x + w - 2; tx += 4) ctx.fillRect(tx, y + 1, 2, th - 2);
            ctx.fillStyle = '#4a525c'; for (let tx = x + 5; tx < x + w - 5; tx += 9) ctx.fillRect(tx, y + Math.floor(th / 2) - 1, 2, 2);
        }
    };
    const hullBase = (ctx, x, y, w, h, col) => {
        r(ctx, x, y, w, h, HD.OUT);
        r(ctx, x + 1, y + 1, w - 2, h - 2, col);
        r(ctx, x + 1, y + 1, w - 2, 1, lt(col, 0.2)); r(ctx, x + 1, y + 1, 1, h - 2, lt(col, 0.12));
        r(ctx, x + 1, y + h - 2, w - 2, 1, dk(col, 0.35)); r(ctx, x + w - 2, y + 1, 1, h - 2, dk(col, 0.25));
    };
    const headlights = (ctx, x, y1, y2) => { r(ctx, x, y1, 2, 2, '#f2cc60'); r(ctx, x, y2, 2, 2, '#f2cc60'); };
    const taillights = (ctx, x, y1, y2) => { r(ctx, x, y1, 1, 2, '#f85149'); r(ctx, x, y2, 1, 2, '#f85149'); };
    const camo = (ctx, x, y, w, h, col, seed, n = 6) => { const rnd = seeded(seed); ctx.fillStyle = dk(col, 0.18); for (let i = 0; i < n; i++) ctx.fillRect(x + Math.floor(rnd() * (w - 4)), y + Math.floor(rnd() * (h - 3)), 2 + Math.floor(rnd() * 4), 2); };

    SpriteBank.veh_humvee = createPixelCanvas(40, 28, (ctx) => {
        wheels(ctx, [7, 25], 1, 23);
        hullBase(ctx, 4, 3, 32, 22, '#5c6b4d');
        camo(ctx, 6, 5, 28, 18, '#5c6b4d', 3);
        r(ctx, 24, 6, 6, 16, '#1c2128'); r(ctx, 25, 7, 4, 14, '#222b35'); r(ctx, 25, 7, 1, 14, '#3a4a5c');    // windshield
        r(ctx, 30, 5, 5, 18, '#4f5c42'); r(ctx, 31, 6, 3, 16, '#56654a');                                      // hood
        r(ctx, 8, 5, 14, 18, '#55634a'); r(ctx, 9, 6, 12, 1, lt('#55634a', 0.15));                           // cab roof
        r(ctx, 5, 6, 3, 16, '#3f4a38'); r(ctx, 5, 7, 1, 14, '#4a5742');                                       // rear hatch / spare tyre
        c(ctx, 6, 14, 3, '#0d1117'); c(ctx, 6, 14, 1.5, '#30363d');
        headlights(ctx, 34, 6, 20); taillights(ctx, 5, 6, 20);
        r(ctx, 10, 8, 1, 4, '#8b949e');                                                                       // antenna base
    });
    SpriteBank.veh_mrap = createPixelCanvas(44, 30, (ctx) => {
        wheels(ctx, [7, 18, 29], 1, 25);
        hullBase(ctx, 3, 3, 38, 24, '#7c6f55');
        r(ctx, 8, 6, 22, 18, '#584e3b'); r(ctx, 9, 7, 20, 1, lt('#584e3b', 0.18));                           // armoured crew compartment
        ctx.fillStyle = '#4a4232'; for (let x = 10; x < 28; x += 5) ctx.fillRect(x, 9, 2, 12);                   // side armour ribs
        r(ctx, 31, 7, 5, 16, '#1c2128'); r(ctx, 32, 8, 3, 14, '#222b35'); r(ctx, 32, 8, 1, 14, '#3a4a5c');
        r(ctx, 36, 6, 4, 18, '#6b5f48');                                                                      // bonnet
        r(ctx, 12, 5, 4, 2, '#8b949e'); r(ctx, 12, 23, 4, 2, '#8b949e');                                      // roof hatches
        headlights(ctx, 38, 6, 22); taillights(ctx, 4, 7, 21);
        camo(ctx, 5, 5, 34, 20, '#7c6f55', 5, 4);
    });
    SpriteBank.veh_stryker = createPixelCanvas(48, 30, (ctx) => {
        wheels(ctx, [6, 15, 26, 35], 1, 25);
        hullBase(ctx, 3, 3, 42, 24, '#4c5c4a');
        r(ctx, 8, 7, 26, 16, '#3a4738'); r(ctx, 9, 8, 24, 1, lt('#3a4738', 0.2));
        ctx.fillStyle = '#2f3a2d'; for (let x = 10; x < 32; x += 6) ctx.fillRect(x, 9, 1, 12);                   // slat armour
        r(ctx, 36, 6, 6, 18, '#56664f'); r(ctx, 37, 9, 2, 12, '#222b35');                                      // driver's periscope block
        r(ctx, 10, 5, 3, 2, '#8b949e'); r(ctx, 10, 23, 3, 2, '#8b949e'); r(ctx, 24, 4, 1, 3, '#8b949e');
        headlights(ctx, 42, 6, 22); taillights(ctx, 4, 7, 21);
        camo(ctx, 5, 5, 38, 20, '#4c5c4a', 9, 5);
    });
    SpriteBank.veh_bradley = createPixelCanvas(48, 32, (ctx) => {
        tracks(ctx, 3, 42, 1, 26, 5);
        hullBase(ctx, 5, 5, 38, 22, '#556347');
        r(ctx, 7, 7, 34, 18, '#4a5740'); r(ctx, 8, 8, 32, 1, lt('#4a5740', 0.2));
        r(ctx, 34, 7, 8, 18, '#5d6b4e'); r(ctx, 36, 9, 2, 14, '#222b35');                                      // glacis & driver hatch
        r(ctx, 8, 8, 4, 16, '#3f4b36'); r(ctx, 9, 9, 2, 14, '#2f3a2a');                                         // rear ramp
        r(ctx, 12, 6, 6, 2, '#6b7a5a'); r(ctx, 12, 24, 6, 2, '#6b7a5a');                                        // stowage boxes
        headlights(ctx, 41, 7, 23); taillights(ctx, 6, 8, 22);
        camo(ctx, 8, 8, 32, 16, '#556347', 13, 5);
    });
    SpriteBank.veh_abrams = createPixelCanvas(54, 34, (ctx) => {
        tracks(ctx, 3, 48, 1, 27, 6);
        hullBase(ctx, 5, 6, 42, 22, '#6c6249');
        r(ctx, 8, 8, 36, 18, '#5e5540'); r(ctx, 9, 9, 34, 1, lt('#5e5540', 0.2));
        r(ctx, 38, 8, 8, 18, '#75694e'); r(ctx, 40, 11, 2, 12, '#222b35');                                      // sloped glacis, driver's vision block
        r(ctx, 7, 9, 5, 16, '#4f4736'); ctx.fillStyle = '#3f3a2c'; for (let y = 10; y < 24; y += 3) ctx.fillRect(8, y, 3, 1);   // engine deck grilles
        r(ctx, 14, 7, 5, 2, '#8b949e'); r(ctx, 14, 25, 5, 2, '#8b949e');                                        // side skirts bolts
        r(ctx, 23, 7, 2, 2, '#f2cc60'); r(ctx, 23, 25, 2, 2, '#f2cc60');
        headlights(ctx, 45, 8, 24); taillights(ctx, 6, 9, 23);
        camo(ctx, 8, 9, 34, 16, '#6c6249', 17, 5);
    });
    SpriteBank.veh_rockettruck = createPixelCanvas(50, 30, (ctx) => {
        wheels(ctx, [6, 16, 36], 1, 25);
        hullBase(ctx, 3, 3, 44, 24, '#5c6b4d');
        r(ctx, 5, 6, 28, 18, '#49563e'); r(ctx, 6, 7, 26, 1, lt('#49563e', 0.2));                               // launcher bed
        ctx.fillStyle = '#3b4433'; for (let x = 8; x < 30; x += 4) ctx.fillRect(x, 8, 1, 14);                      // bed ribs
        r(ctx, 35, 6, 10, 18, '#4a5740'); r(ctx, 36, 7, 8, 1, lt('#4a5740', 0.2));                                // cab
        r(ctx, 40, 8, 4, 14, '#1c2128'); r(ctx, 41, 9, 2, 12, '#222b35'); r(ctx, 41, 9, 1, 12, '#3a4a5c');
        r(ctx, 36, 4, 2, 3, '#8b949e'); r(ctx, 36, 23, 2, 3, '#8b949e');                                          // mirrors
        headlights(ctx, 44, 7, 21); taillights(ctx, 4, 7, 21);
        r(ctx, 5, 12, 2, 6, '#d29922');                                                                           // rear hazard panel
    });
    SpriteBank.veh_flameapc = createPixelCanvas(44, 32, (ctx) => {
        tracks(ctx, 3, 38, 1, 26, 5);
        hullBase(ctx, 5, 5, 34, 22, '#5a5a3e');
        r(ctx, 8, 8, 18, 16, '#48482f'); r(ctx, 9, 9, 16, 1, lt('#48482f', 0.2));
        r(ctx, 9, 9, 4, 6, '#b82c2c'); r(ctx, 10, 10, 1, 4, '#e06060'); r(ctx, 9, 17, 4, 6, '#b82c2c'); r(ctx, 10, 18, 1, 4, '#e06060');   // napalm tanks
        r(ctx, 9, 12, 4, 1, '#ffa657'); r(ctx, 9, 20, 4, 1, '#ffa657');
        r(ctx, 28, 7, 10, 18, '#62624a'); r(ctx, 31, 10, 2, 12, '#222b35');                                       // front hull & vision block
        r(ctx, 14, 6, 3, 2, '#8b949e'); r(ctx, 14, 24, 3, 2, '#8b949e');
        headlights(ctx, 37, 7, 23); taillights(ctx, 6, 8, 22);
        r(ctx, 20, 9, 5, 14, '#3a3a24'); r(ctx, 21, 10, 3, 12, '#30301e');                                        // flame hazard panel
        r(ctx, 22, 12, 1, 8, '#ffa657');
    });
    const civCar = (w, h, body, roof, seed, extra) => createPixelCanvas(w, h, (ctx) => {
        wheels(ctx, [Math.floor(w * 0.18), Math.floor(w * 0.68)], 1, h - 5, 6, 4);
        hullBase(ctx, 2, 3, w - 4, h - 6, body);
        r(ctx, Math.floor(w * 0.3), 5, Math.floor(w * 0.38), h - 10, roof);
        r(ctx, Math.floor(w * 0.3), 5, Math.floor(w * 0.38), 1, lt(roof, 0.15));
        r(ctx, Math.floor(w * 0.68), 6, 4, h - 12, '#1f242c'); r(ctx, Math.floor(w * 0.68), 6, 1, h - 12, '#3a4a5c');    // windshield
        r(ctx, Math.floor(w * 0.22), 6, 3, h - 12, '#1f242c');
        r(ctx, Math.floor(w * 0.69), 8, 1, 4, '#8b949e');                                                              // crack
        const rnd = seeded(seed);
        ctx.fillStyle = 'rgba(122, 74, 38, 0.8)'; for (let i = 0; i < 6; i++) ctx.fillRect(3 + Math.floor(rnd() * (w - 8)), 4 + Math.floor(rnd() * (h - 9)), 2 + Math.floor(rnd() * 3), 1 + Math.floor(rnd() * 2));   // rust
        r(ctx, 3, 4, w - 6, Math.floor((h - 8) / 2), 'rgba(160, 150, 130, 0.22)');                                      // dust film
        r(ctx, w - 4, 5, 1, 2, '#7a6a3a'); r(ctx, w - 4, h - 7, 1, 2, '#7a6a3a'); r(ctx, 3, 5, 1, 2, '#7a2a2a'); r(ctx, 3, h - 7, 1, 2, '#7a2a2a');   // dead lights
        if (extra) extra(ctx, w, h);
    });
    SpriteBank.veh_civ_sedan = civCar(36, 22, '#5a6f86', '#4a5d72', 21);
    SpriteBank.veh_civ_pickup = civCar(40, 24, '#7a2f2a', '#62261f', 22, (ctx, w, h) => { r(ctx, 4, 6, 10, h - 12, '#3a1814'); r(ctx, 6, 8, 4, 3, '#8c6239'); r(ctx, 9, 11, 3, 2, '#8b949e'); });
    SpriteBank.veh_civ_van = civCar(46, 26, '#c9c2b0', '#b0a994', 23, (ctx, w, h) => { r(ctx, 5, Math.floor(h / 2) - 1, 24, 2, '#1f6feb'); r(ctx, 8, 7, 1, h - 14, '#8a8474'); r(ctx, 20, 7, 1, h - 14, '#8a8474'); });

    const supplyTruck = (w, h, body, cargo, tracked, seed) => createPixelCanvas(w, h, (ctx) => {
        if (tracked) tracks(ctx, 2, w - 4, 1, h - 6, 5);
        else wheels(ctx, [6, Math.floor(w * 0.42), w - 14], 1, h - 5, 6, 4);
        hullBase(ctx, 3, 4, w - 6, h - 8, body);
        const bw = Math.floor(w * 0.62);
        r(ctx, 5, 6, bw, h - 12, cargo); r(ctx, 5, 6, bw, 1, lt(cargo, 0.2));                                       // cargo bed
        ctx.fillStyle = dk(cargo, 0.25); for (let x = 7; x < bw; x += 6) ctx.fillRect(x, 7, 1, h - 14);                // bed slats
        for (let x = 7; x < bw - 4; x += 8) { plate(ctx, x, 8, 6, 5, '#8c6239', 0.25); plate(ctx, x, h - 13, 6, 5, '#8c6239', 0.25); r(ctx, x + 2, 9, 2, 3, '#d29922'); }   // crates
        r(ctx, 7, Math.floor(h / 2) - 2, 8, 4, '#2f5d8a'); r(ctx, 8, Math.floor(h / 2) - 1, 6, 2, '#3b74a8');          // fuel drum / tarp
        r(ctx, 5, Math.floor(h / 2) - 1, bw, 2, 'rgba(210,153,34,0.75)');                                               // logistics stripe (kept)
        r(ctx, w - 13, 6, 9, h - 12, '#4a5740'); r(ctx, w - 12, 7, 7, 1, lt('#4a5740', 0.2));                            // cab
        r(ctx, w - 8, 8, 4, h - 16, '#1c2128'); r(ctx, w - 7, 9, 2, h - 18, '#222b35'); r(ctx, w - 7, 9, 1, h - 18, '#3a4a5c');
        r(ctx, w - 12, 4, 2, 3, '#8b949e'); r(ctx, w - 12, h - 7, 2, 3, '#8b949e');
        headlights(ctx, w - 5, 7, h - 9); taillights(ctx, 4, 7, h - 9);
        camo(ctx, 5, 6, w - 10, h - 12, body, seed, 4);
    });
    SpriteBank.veh_supplytruck = supplyTruck(42, 26, '#5c6b4d', '#47533b', false, 31);
    SpriteBank.veh_heavysupply = supplyTruck(54, 30, '#6b6a4a', '#55543a', false, 32);
    SpriteBank.veh_trackedsupply = supplyTruck(46, 30, '#4f5a44', '#3e4836', true, 33);

    // ---- rotating turret layers (same canvases & pivots as V10; muzzle lengths unchanged) ----
    // Update 10.1: every gun turret is drawn from two parts — the fixed mount (veh_X_turretBody) and the gun that slides
    // back in recoil (veh_X_gun, same canvas size, see RECOIL_PROFILES in render-entities.js). veh_X_turret is still the
    // complete layer (mount + gun) used by the wreck generator, galleries and the renderer when the gun is at rest.
    const turretLayers = (type, w, h, body, gun) => {
        SpriteBank['veh_' + type + '_turret'] = createPixelCanvas(w, h, (ctx) => { body(ctx); gun(ctx); });
        SpriteBank['veh_' + type + '_turretBody'] = createPixelCanvas(w, h, body);
        SpriteBank['veh_' + type + '_gun'] = createPixelCanvas(w, h, gun);
    };
    turretLayers('abrams', 64, 24, (ctx) => {
        r(ctx, 20, 2, 24, 20, HD.OUT); r(ctx, 21, 3, 22, 18, '#524a36'); r(ctx, 22, 4, 20, 1, lt('#524a36', 0.22)); r(ctx, 22, 4, 1, 16, lt('#524a36', 0.12));
        r(ctx, 22, 19, 20, 1, dk('#524a36', 0.35));
        r(ctx, 24, 6, 8, 5, '#45402e'); r(ctx, 25, 7, 6, 3, '#3a3626');                                               // commander's hatch
        r(ctx, 24, 13, 5, 5, '#45402e'); c(ctx, 26.5, 15.5, 1.5, '#6b6249');                                           // loader's hatch
        r(ctx, 34, 5, 6, 3, '#8b949e'); r(ctx, 34, 16, 6, 3, '#8b949e');                                               // smoke launchers
        r(ctx, 36, 9, 6, 6, '#3e382a'); r(ctx, 37, 10, 4, 4, '#2d291e');                                               // gun mantlet
    }, (ctx) => {
        r(ctx, 39, 9, 24, 6, HD.OUT); r(ctx, 40, 10, 23, 4, '#262b33'); r(ctx, 40, 10, 23, 1, '#3a414a');                // 120mm barrel
        r(ctx, 50, 9, 3, 6, '#1c2128'); r(ctx, 58, 9, 5, 6, '#1c2128'); r(ctx, 59, 10, 4, 4, '#30363d');                // bore evacuator & muzzle
    });
    turretLayers('humvee', 44, 12, (ctx) => {
        c(ctx, 22, 6, 5.5, HD.OUT); c(ctx, 22, 6, 5, '#30363d'); c(ctx, 21, 5, 2, '#4a525c');                            // gun ring
        r(ctx, 17, 3, 3, 6, '#484f58');                                                                               // gunner's shield
    }, (ctx) => {
        r(ctx, 22, 4, 16, 4, HD.OUT); r(ctx, 23, 5, 15, 2, '#161b22'); r(ctx, 23, 5, 15, 1, '#30363d');                 // M2 .50 cal
        r(ctx, 24, 7, 4, 2, '#d29922'); r(ctx, 35, 4, 3, 4, '#1c2128');                                                // ammo can, muzzle
    });
    turretLayers('mrap', 36, 10, (ctx) => {
        r(ctx, 14, 1, 8, 8, HD.OUT); r(ctx, 15, 2, 6, 6, '#30363d'); r(ctx, 15, 2, 6, 1, '#4a525c');                   // RWS box
    }, (ctx) => {
        r(ctx, 16, 3, 16, 4, HD.OUT); r(ctx, 17, 4, 15, 2, '#161b22'); r(ctx, 17, 4, 15, 1, '#30363d');
        r(ctx, 18, 7, 3, 1, '#d29922'); r(ctx, 29, 3, 3, 4, '#1c2128');
    });
    turretLayers('stryker', 40, 10, (ctx) => {
        r(ctx, 15, 1, 8, 8, HD.OUT); r(ctx, 16, 2, 6, 6, '#30363d'); r(ctx, 16, 2, 6, 1, '#4a525c'); r(ctx, 17, 4, 2, 2, '#58a6ff');   // RWS with optic
    }, (ctx) => {
        r(ctx, 18, 2, 18, 4, HD.OUT); r(ctx, 19, 3, 17, 2, '#161b22'); r(ctx, 19, 3, 17, 1, '#30363d');
        r(ctx, 33, 2, 3, 4, '#1c2128');
    });
    turretLayers('bradley', 52, 20, (ctx) => {
        c(ctx, 26, 10, 9.5, HD.OUT); c(ctx, 26, 10, 9, '#3f4b34'); c(ctx, 24, 8, 3.5, lt('#3f4b34', 0.14));
        r(ctx, 20, 6, 6, 4, '#36412d'); r(ctx, 21, 7, 4, 2, '#2d3626');                                                // hatch
        r(ctx, 26, 13, 7, 5, '#2f3a2a'); r(ctx, 27, 14, 5, 3, '#1f2a1c'); r(ctx, 28, 15, 3, 1, '#58a6ff');                // TOW launcher / sight
    }, (ctx) => {
        r(ctx, 28, 7, 22, 6, HD.OUT); r(ctx, 29, 8, 21, 4, '#161b22'); r(ctx, 29, 8, 21, 1, '#30363d');                  // 25mm Bushmaster
        r(ctx, 46, 7, 4, 6, '#1c2128'); r(ctx, 47, 8, 3, 4, '#30363d');
    });
    SpriteBank.veh_flameapc_turret = createPixelCanvas(40, 16, (ctx) => {
        c(ctx, 20, 8, 6.5, HD.OUT); c(ctx, 20, 8, 6, '#30363d'); c(ctx, 19, 7, 2.5, '#4a525c');
        r(ctx, 15, 5, 4, 6, '#b82c2c'); r(ctx, 16, 6, 1, 4, '#e06060');                                                // pressurised fuel bottle
        r(ctx, 22, 5, 14, 6, HD.OUT); r(ctx, 23, 6, 13, 4, '#161b22'); r(ctx, 23, 6, 13, 1, '#30363d');
        r(ctx, 31, 5, 2, 6, '#8b949e'); r(ctx, 35, 7, 2, 2, '#ffa657'); r(ctx, 36, 7, 1, 2, '#ffd166');                  // nozzle & pilot flame
    });
    SpriteBank.veh_rockettruck_turret = createPixelCanvas(28, 20, (ctx) => {
        r(ctx, 0, 0, 28, 20, HD.OUT); r(ctx, 1, 1, 26, 18, '#3b4433'); r(ctx, 1, 1, 26, 1, lt('#3b4433', 0.2));
        r(ctx, 3, 3, 14, 2, '#d29922'); r(ctx, 3, 15, 14, 2, '#d29922'); r(ctx, 3, 3, 14, 1, '#f2cc60');                // hazard rails
        for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 3; tx++) { c(ctx, 6 + tx * 7, 6 + ty * 8, 2.5, '#0d1117'); c(ctx, 6 + tx * 7, 6 + ty * 8, 1.5, '#161b22'); c(ctx, 6 + tx * 7, 6 + ty * 8, 0.8, '#ff7b72'); }   // six loaded tubes
        r(ctx, 22, 4, 4, 12, '#2e3528'); r(ctx, 23, 5, 2, 10, '#262b22');                                              // pod frame
    });

    // =====================================================================
    // AIRCRAFT
    // =====================================================================
    SpriteBank.veh_blackhawk = createPixelCanvas(56, 56, (ctx) => {
        r(ctx, 3, 24, 26, 8, HD.OUT); r(ctx, 4, 25, 24, 6, '#242b33'); r(ctx, 4, 25, 24, 1, '#3a434d');                  // tail boom
        r(ctx, 1, 19, 6, 18, HD.OUT); r(ctx, 2, 20, 4, 16, '#2a323b'); r(ctx, 2, 27, 4, 2, '#3a434d');                   // tail fin / stabiliser
        c(ctx, 4, 28, 4.5, 'rgba(230,237,243,0.35)'); r(ctx, 3, 27, 2, 2, '#8b949e');                                   // tail rotor
        e(ctx, 34, 28, 17, 10, HD.OUT); e(ctx, 34, 28, 16, 9, '#323c47'); e(ctx, 33, 26, 12, 5, '#3d4855');              // fuselage
        r(ctx, 22, 22, 14, 12, '#2a333d'); r(ctx, 23, 23, 12, 1, '#3d4855');                                            // cabin roof / engine cowl
        r(ctx, 24, 20, 10, 2, '#1c2128'); r(ctx, 24, 34, 10, 2, '#1c2128');                                             // sliding doors
        r(ctx, 26, 19, 2, 1, '#58a6ff'); r(ctx, 30, 19, 2, 1, '#58a6ff'); r(ctx, 26, 36, 2, 1, '#58a6ff'); r(ctx, 30, 36, 2, 1, '#58a6ff');   // door windows
        r(ctx, 41, 22, 7, 12, '#1c2128'); r(ctx, 42, 23, 6, 10, '#58a6ff'); r(ctx, 42, 23, 2, 10, '#79c0ff');            // cockpit glass
        r(ctx, 18, 21, 4, 14, '#30363d'); r(ctx, 19, 22, 2, 12, '#484f58');                                             // landing gear / sponson
        r(ctx, 40, 17, 2, 4, '#161b22'); r(ctx, 40, 35, 2, 4, '#161b22');                                               // door miniguns
        c(ctx, 33, 28, 3, '#1c2128'); c(ctx, 33, 28, 1.5, '#484f58');                                                   // rotor mast
        r(ctx, 49, 27, 2, 2, '#f85149');                                                                               // nose light
    });
    SpriteBank.veh_apache = createPixelCanvas(56, 56, (ctx) => {
        r(ctx, 3, 25, 24, 6, HD.OUT); r(ctx, 4, 26, 22, 4, '#2b332a'); r(ctx, 4, 26, 22, 1, '#3a4535');
        r(ctx, 1, 20, 5, 16, HD.OUT); r(ctx, 2, 21, 3, 14, '#2b332a'); c(ctx, 3, 28, 4, 'rgba(230,237,243,0.3)');
        e(ctx, 34, 28, 16, 7, HD.OUT); e(ctx, 34, 28, 15, 6, '#3a4535'); e(ctx, 33, 27, 11, 3, '#45523f');
        r(ctx, 26, 16, 8, 24, HD.OUT); r(ctx, 27, 17, 6, 22, '#2b332a');                                                // stub wings
        r(ctx, 26, 14, 10, 4, HD.OUT); r(ctx, 27, 15, 8, 2, '#161b22'); r(ctx, 26, 38, 10, 4, HD.OUT); r(ctx, 27, 39, 8, 2, '#161b22');   // Hellfire rails
        ctx.fillStyle = '#8b949e'; for (let x = 28; x < 34; x += 2) { ctx.fillRect(x, 15, 1, 2); ctx.fillRect(x, 39, 1, 2); }
        r(ctx, 29, 20, 4, 16, '#30363d'); r(ctx, 30, 21, 2, 14, '#3f4b34');                                             // engine nacelles
        r(ctx, 39, 25, 5, 6, '#1c2128'); r(ctx, 40, 26, 4, 4, '#58a6ff'); r(ctx, 45, 26, 4, 4, '#1c2128'); r(ctx, 46, 27, 3, 2, '#79c0ff');   // tandem canopy
        r(ctx, 48, 27, 7, 2, HD.OUT); r(ctx, 49, 27, 6, 1, '#30363d');                                                  // chin gun
        c(ctx, 33, 28, 3, '#1c2128'); c(ctx, 33, 28, 1.5, '#484f58');
        r(ctx, 50, 25, 2, 1, '#f85149');
    });
    const drawChinook = (ctx, transport) => {
        e(ctx, 34, 16, 32, 9, HD.OUT); e(ctx, 34, 16, 31, 8, transport ? '#3f4a3a' : '#3b4433'); e(ctx, 33, 14, 24, 3, transport ? '#4f5c47' : '#48523f');
        r(ctx, 9, 10, 12, 12, HD.OUT); r(ctx, 10, 11, 10, 10, '#2e3628'); r(ctx, 47, 10, 12, 12, HD.OUT); r(ctx, 48, 11, 10, 10, '#2e3628');   // rotor pylons
        c(ctx, 15, 16, 3, '#1c2128'); c(ctx, 53, 16, 3, '#1c2128');
        if (transport) {
            r(ctx, 26, 12, 16, 2, '#1f6feb'); r(ctx, 26, 18, 16, 2, '#1f6feb');                                        // blue transport bands
            r(ctx, 24, 9, 20, 1, '#1c2128'); r(ctx, 24, 22, 20, 1, '#1c2128');
            ctx.fillStyle = '#9ccfff'; for (let x = 24; x < 44; x += 4) ctx.fillRect(x, 15, 2, 1);                      // cabin window row
            r(ctx, 40, 23, 6, 2, '#1c2128'); r(ctx, 22, 23, 6, 2, '#1c2128');                                            // troop doors
        } else {
            r(ctx, 26, 12, 16, 2, '#d29922'); r(ctx, 26, 18, 16, 2, '#d29922'); r(ctx, 24, 9, 20, 1, '#1c2128'); r(ctx, 24, 22, 20, 1, '#1c2128');   // markings, fuel sponsons
        }
        r(ctx, 59, 12, 6, 8, '#1c2128'); r(ctx, 60, 13, 5, 6, '#58a6ff'); r(ctx, 60, 13, 2, 6, '#79c0ff');
        r(ctx, 4, 13, 5, 6, '#2e3628'); r(ctx, 5, 14, 3, 4, '#222b22');                                                 // rear ramp
        if (!transport) { r(ctx, 30, 24, 8, 6, HD.OUT); r(ctx, 31, 25, 6, 4, '#8c6239'); r(ctx, 33, 25, 2, 4, '#d29922'); }   // sling-loaded crate
        r(ctx, 64, 15, 2, 2, '#f85149');
    };
    SpriteBank.veh_chinook = createPixelCanvas(68, 32, (ctx) => drawChinook(ctx, false));
    SpriteBank.veh_chinook_transport = createPixelCanvas(68, 32, (ctx) => drawChinook(ctx, true));   // Update 10.1 fix
    // V11.7: BOMBER REMODEL — a purpose-built swing-wing strategic bomber instead of the old business-jet silhouette:
    // long blended fuselage with a pointed nose, wide wing glove, swept outer wings, two paired-engine nacelles beside
    // the fuselage with afterburner nozzles, large tailplanes + dorsal fin, bomb-bay doors and panel lines. Same key,
    // 64x64 canvas, +X facing and centre (32,32): flight, banking, shadows, bomb release (from the centre = the bay),
    // selection and the wreck sprite (generated from this art below) are unchanged.
    SpriteBank.veh_bomber = createPixelCanvas(64, 64, (ctx) => {
        const poly = (pts, fill, mirror = true) => {
            const draw = (flip) => {
                ctx.beginPath();
                pts.forEach(([x, y], i) => { const yy = flip ? 64 - y : y; if (i) ctx.lineTo(x, yy); else ctx.moveTo(x, yy); });
                ctx.closePath();
                ctx.lineJoin = 'round'; ctx.lineWidth = 2; ctx.strokeStyle = HD.OUT; ctx.stroke();
                ctx.fillStyle = fill; ctx.fill();
            };
            draw(false); if (mirror) draw(true);
        };
        const BASE = '#3d434c', LIGHT = '#4f5762', DARK = '#2b3038', DEEP = '#20242a';
        // tailplanes (large, swept) — under the fuselage
        poly([[15, 29], [7, 15], [2, 15], [4, 29]], BASE);
        poly([[13, 27], [7, 17], [5, 17], [7, 27]], LIGHT);
        // outer swing wings (swept-back position) — long, narrow, sharply swept
        poly([[40, 25], [16, 3], [11, 4], [27, 25]], BASE);
        poly([[37, 25], [16, 5], [14, 6], [30, 25]], LIGHT);                                                // leading-edge light
        poly([[29, 25], [13, 6], [11, 6], [26, 25]], DARK);                                                 // flap line
        // wing glove: wide blended root fairing
        poly([[48, 29], [38, 21], [22, 21], [18, 29]], BASE);
        poly([[45, 28], [38, 22.5], [24, 22.5], [21, 28]], LIGHT);
        // engine nacelles: two engines side by side under each glove (dark intakes front, afterburner nozzles aft)
        for (const flip of [false, true]) {
            const Y = (y) => flip ? 64 - y : y;
            const y0 = flip ? 64 - 26 : 22;                                                                    // nacelle top edge
            r(ctx, 15, y0 - 1, 17, 6, HD.OUT); r(ctx, 16, y0, 15, 4, '#353b43'); r(ctx, 16, y0, 15, 1, '#5a626c');
            r(ctx, 16, y0 + 2, 15, 1, DEEP);                                                                   // split between the two engines
            r(ctx, 30, y0, 2, 4, '#0d1117');                                                                   // intakes
            r(ctx, 13, y0, 3, 2, '#1c2128'); r(ctx, 13, y0 + 2, 3, 2, '#1c2128');                              // nozzles
            r(ctx, 13, y0, 1, 2, '#ffa657'); r(ctx, 13, y0 + 2, 1, 2, '#ffa657');                              // afterburner glow (kept from V10)
            r(ctx, 12, y0, 1, 1, '#ffd166'); r(ctx, 12, y0 + 3, 1, 1, '#ffd166');
            r(ctx, 22, Y(flip ? 40 : 24), 3, 1, '#8b949e');                                                    // access panel
        }
        // fuselage: long, slender, pointed nose — the dominant line of the silhouette
        ctx.beginPath();
        [[63, 32], [58, 29.5], [50, 28], [30, 27.5], [10, 28.5], [3, 30], [2, 32], [3, 34], [10, 35.5], [30, 36.5], [50, 36], [58, 34.5]].forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        ctx.closePath(); ctx.lineWidth = 2; ctx.strokeStyle = HD.OUT; ctx.stroke(); ctx.fillStyle = BASE; ctx.fill();
        r(ctx, 8, 29, 48, 2, LIGHT); r(ctx, 12, 29, 40, 1, '#5d6672');                                       // sunlit dorsal spine
        r(ctx, 8, 34, 48, 2, DARK);                                                                            // shaded flank
        // dorsal fin seen from above (tall fin = thick dark strip with a lit top edge) + fin cap
        r(ctx, 2, 31, 14, 2, DEEP); r(ctx, 3, 31, 12, 1, '#59616c'); r(ctx, 1, 31, 2, 2, '#59616c');
        // bomb-bay doors (three bays along the belly line) and panel lines
        for (const bx of [24, 32, 40]) { r(ctx, bx, 30, 7, 4, '#1c2128'); r(ctx, bx + 1, 31, 5, 2, '#30363d'); r(ctx, bx + 3, 31, 1, 2, '#1c2128'); }
        ctx.fillStyle = DARK; for (const px of [18, 48, 54]) ctx.fillRect(px, 28, 1, 8);
        // cockpit: stepped canopy with four panes, nose radome & refuelling probe
        r(ctx, 52, 30, 6, 4, '#0d1117'); r(ctx, 53, 30, 2, 1, '#58a6ff'); r(ctx, 56, 30, 1, 1, '#58a6ff'); r(ctx, 53, 33, 2, 1, '#58a6ff'); r(ctx, 56, 33, 1, 1, '#58a6ff');
        r(ctx, 53, 31, 4, 2, '#1f3550'); r(ctx, 54, 31, 1, 1, '#9ccfff');
        r(ctx, 59, 31, 3, 2, '#2b3038');
        // subdued wing markings & tail stripe
        r(ctx, 24, 14, 3, 3, '#6e7681'); r(ctx, 25, 15, 1, 1, '#3d434c'); r(ctx, 24, 47, 3, 3, '#6e7681'); r(ctx, 25, 48, 1, 1, '#3d434c');
        r(ctx, 5, 18, 3, 1, '#d29922'); r(ctx, 5, 45, 3, 1, '#d29922');
        // navigation lights (red port / green starboard) & anti-collision beacon
        r(ctx, 12, 3, 2, 2, '#f85149'); r(ctx, 12, 59, 2, 2, '#3fb950'); r(ctx, 36, 31, 1, 2, '#f85149');
    });

    // =====================================================================
    // MILITARY BUILDINGS (same canvas sizes; drawn scaled to the footprint)
    // =====================================================================
    const sandbags = (ctx, x, y, w, h, horiz = true) => {
        ctx.fillStyle = '#8a7b5c';
        if (horiz) { for (let i = 0; i < w; i += 6) { r(ctx, x + i, y, 5, h, '#9c8c68'); r(ctx, x + i, y, 5, 1, '#b5a47a'); r(ctx, x + i + 4, y, 1, h, '#6e5f45'); } }
        else { for (let i = 0; i < h; i += 6) { r(ctx, x, y + i, w, 5, '#9c8c68'); r(ctx, x, y + i, 1, 5, '#b5a47a'); r(ctx, x, y + i + 4, w, 1, '#6e5f45'); } }
    };
    const roofGrit = (ctx, x, y, w, h, col, seed, n = 24) => { const rnd = seeded(seed); fleck(ctx, x, y, w, h, lt(col, 0.1), n, rnd); fleck(ctx, x, y, w, h, dk(col, 0.18), n, rnd); };
    const vent = (ctx, x, y, w, h) => { plate(ctx, x, y, w, h, '#4a525c', 0.2); ctx.fillStyle = '#2d333b'; for (let i = 2; i < w - 2; i += 2) ctx.fillRect(x + i, y + 2, 1, h - 4); };
    const crateStack = (ctx, x, y) => { plate(ctx, x, y, 8, 8, '#8c6239', 0.25); r(ctx, x + 3, y + 1, 2, 6, '#d29922'); r(ctx, x + 1, y + 3, 6, 2, '#d29922'); };
    const barrel = (ctx, x, y, col = '#d29922') => { c(ctx, x, y, 4.5, '#1c1915'); c(ctx, x, y, 4, col); c(ctx, x, y, 2, dk(col, 0.4)); };
    const floodlight = (ctx, x, y) => { r(ctx, x, y, 4, 4, '#30363d'); r(ctx, x + 1, y + 1, 2, 2, '#ffd166'); };

    SpriteBank.bld_hq = createPixelCanvas(96, 96, (ctx) => {
        r(ctx, 2, 2, 92, 92, '#13181f'); r(ctx, 4, 4, 88, 88, '#2b333d');                                             // concrete pad
        roofGrit(ctx, 5, 5, 86, 86, '#2b333d', 101, 40);
        sandbags(ctx, 6, 6, 84, 5, true); sandbags(ctx, 6, 85, 84, 5, true); sandbags(ctx, 6, 11, 5, 74, false); sandbags(ctx, 85, 11, 5, 74, false);   // perimeter
        plate(ctx, 12, 12, 72, 46, '#3d4b5c', 0.16);                                                                   // main bunker
        r(ctx, 14, 14, 68, 2, lt('#3d4b5c', 0.25));
        ctx.fillStyle = '#34414f'; for (let x = 16; x < 80; x += 8) ctx.fillRect(x, 20, 1, 34);                           // roof panels
        r(ctx, 24, 20, 5, 24, '#d29922'); r(ctx, 43, 20, 5, 24, '#d29922'); r(ctx, 24, 30, 24, 4, '#d29922');            // "H" helipad-style marking (kept)
        r(ctx, 25, 21, 1, 22, '#f2cc60'); r(ctx, 44, 21, 1, 22, '#f2cc60');
        c(ctx, 68, 32, 12, '#1c2128'); c(ctx, 68, 32, 11, '#58a6ff'); c(ctx, 68, 32, 8, '#2f6fb0'); c(ctx, 66, 30, 3, '#9ccfff');   // satellite dish
        r(ctx, 66, 23, 4, 18, '#0d1117'); r(ctx, 67, 24, 1, 16, '#30363d');
        r(ctx, 56, 40, 6, 6, '#30363d'); r(ctx, 58, 36, 2, 6, '#8b949e');                                               // dish mount
        vent(ctx, 16, 44, 12, 8); vent(ctx, 30, 44, 12, 8);
        r(ctx, 14, 56, 68, 2, '#1c2128');                                                                               // bunker shadow edge
        plate(ctx, 18, 60, 60, 24, '#1f252d', 0.1);                                                                    // ops wing
        r(ctx, 18, 60, 60, 3, '#3fb950'); r(ctx, 18, 60, 60, 1, '#7ee787');
        ctx.fillStyle = '#58a6ff'; for (let x = 24; x < 72; x += 8) ctx.fillRect(x, 66, 4, 3);                            // lit windows
        r(ctx, 40, 72, 16, 10, '#0d1117'); r(ctx, 47, 72, 2, 10, '#30363d'); r(ctx, 42, 74, 4, 1, '#d29922');            // blast doors
        floodlight(ctx, 12, 12); floodlight(ctx, 80, 12); floodlight(ctx, 12, 80); floodlight(ctx, 80, 80);
        r(ctx, 86, 60, 1, 22, '#8b949e'); r(ctx, 87, 61, 6, 4, '#3fb950'); r(ctx, 87, 61, 6, 1, '#7ee787');              // flag
        crateStack(ctx, 74, 46); barrel(ctx, 66, 50);
        r(ctx, 14, 86, 20, 3, '#f2cc60'); ctx.fillStyle = '#161b22'; for (let x = 15; x < 34; x += 4) ctx.fillRect(x, 86, 2, 3);   // hazard stripe at the entrance
    });
    SpriteBank.bld_collector = createPixelCanvas(64, 64, (ctx) => {
        r(ctx, 2, 2, 60, 60, '#161b22'); r(ctx, 4, 4, 56, 56, '#30363d'); roofGrit(ctx, 5, 5, 54, 54, '#30363d', 102, 30);
        r(ctx, 8, 8, 48, 6, '#d29922'); ctx.fillStyle = '#161b22'; for (let x = 10; x < 56; x += 8) ctx.fillRect(x, 8, 4, 6);     // hazard beam
        plate(ctx, 10, 20, 16, 30, '#1f6feb', 0.14); r(ctx, 12, 22, 4, 26, '#58a6ff'); r(ctx, 12, 22, 1, 26, '#9ccfff');          // fuel tank
        c(ctx, 18, 26, 2, '#0d1117'); r(ctx, 17, 44, 3, 3, '#f85149');
        r(ctx, 28, 18, 24, 6, '#30363d'); ctx.fillStyle = '#8b949e'; for (let x = 30; x < 52; x += 4) ctx.fillRect(x, 19, 2, 4);   // pipework
        r(ctx, 26, 24, 4, 24, '#8b949e'); r(ctx, 30, 36, 20, 4, '#8b949e'); c(ctx, 52, 38, 3, '#8b949e'); c(ctx, 52, 38, 1.5, '#f85149');   // pipe & valve
        plate(ctx, 32, 24, 20, 10, '#484f58', 0.2); r(ctx, 35, 26, 14, 6, '#f2cc60'); r(ctx, 36, 27, 12, 1, '#fff3c4'); r(ctx, 36, 29, 7, 1, '#d29922');   // pump housing & gauge
        r(ctx, 32, 42, 20, 12, '#3a434d'); ctx.fillStyle = '#2d333b'; for (let y = 44; y < 53; y += 3) ctx.fillRect(34, y, 16, 1);   // generator grille
        r(ctx, 54, 44, 4, 10, '#30363d'); r(ctx, 55, 45, 2, 8, '#4a525c');
        r(ctx, 8, 54, 48, 4, '#1c2128'); r(ctx, 10, 55, 44, 2, '#2d333b');
    });
    SpriteBank.bld_barracks = createPixelCanvas(64, 64, (ctx) => {
        r(ctx, 2, 2, 60, 60, '#14191f'); r(ctx, 4, 4, 56, 56, '#39473a'); roofGrit(ctx, 5, 5, 54, 54, '#39473a', 103, 30);
        plate(ctx, 6, 6, 52, 40, '#4a6148', 0.16);                                                                     // long hut
        r(ctx, 8, 8, 48, 18, '#55704f'); r(ctx, 8, 8, 48, 1, '#6f8f66');                                                // roof front slope
        r(ctx, 8, 26, 48, 2, '#2f3f2d');                                                                               // ridge
        ctx.fillStyle = '#2a3829'; for (let y = 12; y < 44; y += 5) ctx.fillRect(8, y, 48, 1);                            // corrugated sheets
        ctx.fillStyle = '#3f543d'; for (let x = 14; x < 56; x += 10) ctx.fillRect(x, 8, 1, 36);
        vent(ctx, 14, 12, 8, 6); vent(ctx, 44, 12, 8, 6); r(ctx, 30, 10, 4, 10, '#30363d'); r(ctx, 31, 8, 2, 3, '#8b949e');   // stove pipe
        ctx.fillStyle = '#58a6ff'; for (let x = 12; x < 52; x += 8) ctx.fillRect(x, 34, 4, 3);                            // windows
        r(ctx, 22, 46, 20, 12, '#161b22'); r(ctx, 24, 47, 16, 10, '#1f2a1c'); r(ctx, 31, 47, 2, 10, '#0d1117');          // double doors
        r(ctx, 22, 44, 20, 2, '#d29922'); r(ctx, 23, 44, 18, 1, '#f2cc60');
        sandbags(ctx, 8, 52, 12, 5); sandbags(ctx, 44, 52, 12, 5);
        crateStack(ctx, 6, 52); r(ctx, 54, 48, 1, 10, '#8b949e'); r(ctx, 55, 49, 5, 3, '#3fb950');                      // flag
        r(ctx, 10, 48, 6, 2, '#161b22'); r(ctx, 10, 50, 6, 1, '#8b949e');                                               // bench / rack
    });
    SpriteBank.bld_battalionhq = createPixelCanvas(96, 96, (ctx) => {
        r(ctx, 2, 2, 92, 92, '#14191f'); r(ctx, 4, 4, 88, 88, '#2c3c31'); roofGrit(ctx, 5, 5, 86, 86, '#2c3c31', 104, 44);
        sandbags(ctx, 6, 6, 84, 5); sandbags(ctx, 6, 85, 84, 5);
        plate(ctx, 12, 12, 72, 40, '#3e5446', 0.16); r(ctx, 14, 14, 68, 2, lt('#3e5446', 0.25));
        ctx.fillStyle = '#34483c'; for (let x = 18; x < 80; x += 8) ctx.fillRect(x, 18, 1, 30);
        r(ctx, 20, 20, 12, 4, '#d29922'); r(ctx, 24, 16, 4, 12, '#d29922'); r(ctx, 64, 20, 12, 4, '#d29922'); r(ctx, 68, 16, 4, 12, '#d29922');   // crossed markings (kept)
        c(ctx, 48, 32, 11, '#1c2128'); c(ctx, 48, 32, 10, '#58a6ff'); c(ctx, 48, 32, 7, '#2f6fb0'); c(ctx, 46, 30, 2.5, '#9ccfff');   // radar dome
        r(ctx, 46, 24, 4, 16, '#0d1117'); r(ctx, 47, 25, 1, 14, '#30363d');
        vent(ctx, 16, 40, 12, 8); vent(ctx, 68, 40, 12, 8); floodlight(ctx, 14, 14, 4); floodlight(ctx, 78, 14);
        r(ctx, 14, 52, 68, 2, '#1c2128');
        plate(ctx, 20, 60, 56, 24, '#1f2a22', 0.1); r(ctx, 20, 60, 56, 3, '#3fb950'); r(ctx, 20, 60, 56, 1, '#7ee787');
        ctx.fillStyle = '#58a6ff'; for (let x = 26; x < 70; x += 8) ctx.fillRect(x, 66, 4, 3);
        r(ctx, 40, 72, 16, 10, '#0d1117'); r(ctx, 47, 72, 2, 10, '#30363d');
        r(ctx, 6, 60, 4, 24, '#2a3829'); r(ctx, 86, 60, 4, 24, '#2a3829');                                             // muster lanes
        ctx.fillStyle = '#f2cc60'; for (let y = 62; y < 84; y += 6) { ctx.fillRect(7, y, 2, 3); ctx.fillRect(87, y, 2, 3); }
        r(ctx, 12, 86, 1, 8, '#8b949e'); r(ctx, 13, 86, 6, 3, '#3fb950'); r(ctx, 83, 86, 1, 8, '#8b949e'); r(ctx, 84, 86, 6, 3, '#d29922');   // flags
        crateStack(ctx, 76, 46);
    });
    SpriteBank.bld_motorpool = createPixelCanvas(96, 96, (ctx) => {
        r(ctx, 2, 2, 92, 92, '#14191f'); r(ctx, 4, 4, 88, 88, '#2b3139'); roofGrit(ctx, 5, 5, 86, 86, '#2b3139', 105, 44);
        plate(ctx, 8, 8, 80, 40, '#48525e', 0.16); r(ctx, 10, 10, 76, 2, lt('#48525e', 0.25));                        // workshop roof
        ctx.fillStyle = '#3d4651'; for (let x = 14; x < 86; x += 6) ctx.fillRect(x, 12, 1, 34);                           // roof ribs
        r(ctx, 20, 16, 20, 10, '#1c2530'); r(ctx, 21, 17, 18, 8, 'rgba(88,166,255,0.35)'); r(ctx, 56, 16, 20, 10, '#1c2530'); r(ctx, 57, 17, 18, 8, 'rgba(88,166,255,0.35)');   // skylights
        vent(ctx, 42, 30, 12, 8); r(ctx, 12, 30, 6, 12, '#30363d'); r(ctx, 13, 28, 4, 3, '#8b949e');
        r(ctx, 8, 48, 80, 5, '#d29922'); ctx.fillStyle = '#161b22'; for (let x = 10; x < 88; x += 8) ctx.fillRect(x, 48, 4, 5);   // hazard lintel
        for (const bx of [14, 52]) {                                                                                  // two open vehicle bays
            r(ctx, bx, 54, 30, 30, '#111418'); r(ctx, bx + 1, 55, 28, 28, '#1a1f26');
            r(ctx, bx, 54, 30, 2, '#58a6ff');
            ctx.fillStyle = '#2d333b'; for (let y = 58; y < 84; y += 6) ctx.fillRect(bx + 2, y, 26, 1);                  // floor slabs
            r(ctx, bx + 6, 60, 18, 10, '#3a3f46'); r(ctx, bx + 7, 61, 16, 8, '#4a5740'); r(ctx, bx + 18, 62, 3, 6, '#222b35');   // parked hull
            r(ctx, bx + 4, 76, 8, 2, 'rgba(0,0,0,0.6)'); r(ctx, bx + 16, 78, 10, 2, 'rgba(0,0,0,0.6)');                 // oil stains
        }
        c(ctx, 48, 60, 4, '#0d1117'); c(ctx, 48, 60, 2, '#30363d'); c(ctx, 48, 68, 4, '#0d1117'); c(ctx, 48, 68, 2, '#30363d');   // tyre stack
        barrel(ctx, 48, 80, '#8b949e'); crateStack(ctx, 84, 78);
        r(ctx, 8, 86, 80, 4, '#1c2128');
    });
    SpriteBank.bld_armory = createPixelCanvas(64, 64, (ctx) => {
        r(ctx, 2, 2, 60, 60, '#14191f'); r(ctx, 4, 4, 56, 56, '#2d3b4e'); roofGrit(ctx, 5, 5, 54, 54, '#2d3b4e', 106, 30);
        plate(ctx, 7, 7, 50, 30, '#3d516b', 0.16); r(ctx, 9, 9, 46, 2, lt('#3d516b', 0.25));
        ctx.fillStyle = '#34465c'; for (let x = 12; x < 54; x += 7) ctx.fillRect(x, 11, 1, 24);
        plate(ctx, 22, 16, 20, 14, '#1c2530', 0.1); r(ctx, 24, 18, 16, 10, '#58a6ff'); r(ctx, 25, 19, 14, 1, '#9ccfff');   // lab skylight
        ctx.fillStyle = '#2f6fb0'; for (let x = 26; x < 40; x += 4) ctx.fillRect(x, 22, 2, 4);
        vent(ctx, 10, 12, 8, 6); vent(ctx, 46, 12, 8, 6); r(ctx, 12, 24, 4, 8, '#8b949e'); r(ctx, 48, 24, 4, 8, '#8b949e');   // AC units
        r(ctx, 7, 37, 50, 2, '#1c2128');
        r(ctx, 12, 42, 40, 12, '#0d1117'); r(ctx, 14, 43, 36, 10, '#484f58'); r(ctx, 31, 43, 2, 10, '#0d1117');          // vault blast doors
        r(ctx, 14, 43, 36, 2, '#d29922'); ctx.fillStyle = '#161b22'; for (let x = 16; x < 50; x += 6) ctx.fillRect(x, 43, 3, 2);
        c(ctx, 24, 48, 2, '#f2cc60'); c(ctx, 40, 48, 2, '#f2cc60');
        crateStack(ctx, 6, 50); crateStack(ctx, 50, 50); r(ctx, 8, 51, 4, 1, '#f85149');
        r(ctx, 54, 44, 1, 4, '#8b949e'); r(ctx, 55, 44, 4, 2, '#f85149');                                              // ammunition flag
    });
    SpriteBank.bld_artillery = createPixelCanvas(64, 64, (ctx) => {
        c(ctx, 32, 32, 29, '#1c2026'); c(ctx, 32, 32, 27, '#2a2d33'); roofGrit(ctx, 8, 8, 48, 48, '#2a2d33', 107, 26);
        ctx.strokeStyle = '#6e5619'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(32, 32, 27, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#9c8c68'; ctx.lineWidth = 4; ctx.setLineDash([5, 3]); ctx.beginPath(); ctx.arc(32, 32, 23, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);   // sandbag ring
        r(ctx, 10, 10, 44, 6, '#8c754d'); r(ctx, 10, 48, 44, 6, '#8c754d'); r(ctx, 10, 10, 44, 1, '#b59b6d'); r(ctx, 10, 48, 44, 1, '#b59b6d');   // trails (kept)
        c(ctx, 32, 32, 12, '#1c2128'); c(ctx, 32, 32, 10, '#3a3f46'); c(ctx, 32, 32, 7, '#2d333b');                    // gun platform / traverse ring
        ctx.fillStyle = '#4a525c'; for (let a = 0; a < 8; a++) ctx.fillRect(Math.round(32 + Math.cos(a * Math.PI / 4) * 8) - 1, Math.round(32 + Math.sin(a * Math.PI / 4) * 8) - 1, 2, 2);
        c(ctx, 20, 20, 4, '#0d1117'); c(ctx, 20, 20, 2, '#30363d'); c(ctx, 20, 44, 4, '#0d1117'); c(ctx, 20, 44, 2, '#30363d');   // wheels
        crateStack(ctx, 44, 40); r(ctx, 46, 42, 4, 1, '#f85149'); r(ctx, 44, 18, 8, 5, '#8b949e'); ctx.fillStyle = '#d29922'; for (let i = 0; i < 3; i++) ctx.fillRect(45 + i * 2.5, 19, 2, 3);   // shell rack
    });
    // Tactical Missile Silo -> clearly a missile launcher: armoured launch box on a turntable, four tubes with
    // missiles visible, blast deflector, radar mast and hazard markings. (Footprint, cost & function unchanged.)
    SpriteBank.bld_silo = createPixelCanvas(64, 64, (ctx) => {
        r(ctx, 2, 2, 60, 60, '#161b22'); r(ctx, 4, 4, 56, 56, '#2d333b'); roofGrit(ctx, 5, 5, 54, 54, '#2d333b', 108, 30);
        r(ctx, 6, 6, 52, 4, '#f2cc60'); r(ctx, 6, 54, 52, 4, '#f2cc60'); ctx.fillStyle = '#161b22'; for (let x = 8; x < 58; x += 8) { ctx.fillRect(x, 6, 4, 4); ctx.fillRect(x, 54, 4, 4); }   // hazard stripes
        c(ctx, 32, 32, 20, '#1c2128'); c(ctx, 32, 32, 18, '#30363d'); ctx.fillStyle = '#484f58'; for (let a = 0; a < 12; a++) ctx.fillRect(Math.round(32 + Math.cos(a * Math.PI / 6) * 16) - 1, Math.round(32 + Math.sin(a * Math.PI / 6) * 16) - 1, 2, 2);   // turntable
        r(ctx, 14, 18, 36, 28, '#1c2128'); r(ctx, 15, 19, 34, 26, '#3a3f46'); r(ctx, 15, 19, 34, 1, '#5a626c'); r(ctx, 15, 44, 34, 1, '#1f242b');   // launch box
        for (let i = 0; i < 4; i++) {                                                                                 // four launch tubes, missiles loaded
            const ty = 21 + i * 6;
            r(ctx, 17, ty, 30, 5, '#0d1117'); r(ctx, 18, ty + 1, 28, 3, '#161b22');
            r(ctx, 20, ty + 1, 24, 3, '#c9d1d9'); r(ctx, 20, ty + 1, 24, 1, '#e6edf3'); r(ctx, 42, ty + 1, 4, 3, '#f85149'); r(ctx, 21, ty + 2, 3, 1, '#8b949e');   // missile body, nose cone, fin
        }
        r(ctx, 48, 18, 4, 28, '#484f58'); r(ctx, 49, 20, 2, 24, '#2d333b');                                            // blast deflector
        r(ctx, 8, 14, 6, 6, '#30363d'); r(ctx, 9, 12, 4, 3, '#58a6ff'); r(ctx, 10, 8, 2, 5, '#8b949e');                 // radar mast
        r(ctx, 8, 46, 8, 8, '#30363d'); r(ctx, 9, 47, 6, 6, '#1c2128'); r(ctx, 10, 48, 4, 4, '#f85149'); r(ctx, 11, 49, 2, 2, '#ffd166');   // launch control / warning beacon (kept red core)
        crateStack(ctx, 50, 46);
    });
    SpriteBank.bld_medictent = createPixelCanvas(64, 64, (ctx) => {
        r(ctx, 2, 4, 60, 56, '#14191f'); r(ctx, 4, 6, 56, 52, '#2a2f28'); roofGrit(ctx, 5, 7, 54, 50, '#2a2f28', 109, 24);
        plate(ctx, 6, 9, 52, 48, '#4a5434', 0.14);                                                                     // tent canvas
        r(ctx, 7, 10, 50, 22, '#5d6a40'); r(ctx, 7, 10, 50, 1, '#78875a');                                               // sunlit slope
        r(ctx, 31, 10, 2, 46, '#3b442a'); ctx.fillStyle = '#2f3622'; for (let i = 0; i < 4; i++) ctx.fillRect(7, 15 + i * 12, 50, 1);   // ridge & seams
        ctx.fillStyle = '#8b949e'; for (let x = 10; x < 56; x += 9) { ctx.fillRect(x, 8, 1, 3); ctx.fillRect(x, 55, 1, 3); }   // tent pegs & guy lines
        r(ctx, 22, 21, 20, 20, '#e6edf3'); r(ctx, 23, 22, 18, 18, '#f0f6fc'); r(ctx, 29, 23, 6, 16, '#da3633'); r(ctx, 24, 28, 16, 6, '#da3633');   // red cross (kept)
        r(ctx, 27, 50, 10, 7, '#1b1f24'); r(ctx, 28, 51, 8, 5, '#2b3025');                                              // entrance flap
        r(ctx, 10, 46, 10, 8, '#e6edf3'); r(ctx, 11, 47, 8, 6, '#d0d7de'); r(ctx, 14, 48, 2, 4, '#da3633'); r(ctx, 12, 49, 6, 2, '#da3633');   // supply chest
        r(ctx, 44, 46, 10, 8, '#8c6239'); r(ctx, 45, 47, 8, 6, '#b07d48'); ctx.fillStyle = '#58a6ff'; ctx.fillRect(47, 48, 4, 4);   // water cans
        r(ctx, 4, 7, 3, 3, '#8b949e'); r(ctx, 57, 7, 3, 3, '#8b949e'); r(ctx, 4, 56, 3, 3, '#8b949e'); r(ctx, 57, 56, 3, 3, '#8b949e');
    });
    SpriteBank.bld_turret = createPixelCanvas(32, 32, (ctx) => {
        c(ctx, 16, 16, 14, '#161b22'); c(ctx, 16, 16, 13, '#2a2d33');
        ctx.strokeStyle = '#9c8c68'; ctx.lineWidth = 4; ctx.setLineDash([4, 2]); ctx.beginPath(); ctx.arc(16, 16, 11, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);   // sandbag ring
        ctx.strokeStyle = '#6e5f45'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(16, 16, 13, 0, Math.PI * 2); ctx.stroke();
        c(ctx, 16, 16, 8, '#1c2128'); c(ctx, 16, 16, 7, '#484f58'); c(ctx, 15, 15, 3, '#5a626c');                      // gun mount
        ctx.fillStyle = '#30363d'; for (let a = 0; a < 6; a++) ctx.fillRect(Math.round(16 + Math.cos(a * Math.PI / 3) * 6) - 1, Math.round(16 + Math.sin(a * Math.PI / 3) * 6) - 1, 2, 2);
        r(ctx, 13, 13, 6, 6, '#d29922'); r(ctx, 14, 14, 4, 4, '#30363d'); r(ctx, 15, 15, 2, 2, '#58a6ff');               // sensor head
        r(ctx, 6, 22, 5, 4, '#2d3b2f'); r(ctx, 7, 23, 3, 2, '#d29922');                                                 // ammo can
    });
    SpriteBank.bld_gate_closed = createPixelCanvas(32, 32, (ctx) => {
        r(ctx, 0, 4, 32, 24, '#161b22');
        plate(ctx, 1, 2, 8, 28, '#484f58', 0.2); plate(ctx, 23, 2, 8, 28, '#484f58', 0.2);                              // pillars
        r(ctx, 3, 4, 4, 1, '#8b949e'); r(ctx, 25, 4, 4, 1, '#8b949e'); r(ctx, 3, 27, 4, 1, '#8b949e'); r(ctx, 25, 27, 4, 1, '#8b949e');
        r(ctx, 8, 7, 16, 18, '#2d333b'); r(ctx, 9, 8, 6, 16, '#3a414a'); r(ctx, 17, 8, 6, 16, '#3a414a');               // steel leaves
        ctx.fillStyle = '#4a525c'; for (let y = 9; y < 24; y += 3) { ctx.fillRect(10, y, 4, 1); ctx.fillRect(18, y, 4, 1); }   // ribs
        r(ctx, 8, 14, 16, 4, '#d29922'); ctx.fillStyle = '#161b22'; for (let x = 9; x < 24; x += 4) ctx.fillRect(x, 14, 2, 4);   // hazard band
        r(ctx, 15, 7, 2, 18, '#161b22');
        r(ctx, 3, 14, 3, 4, '#f85149'); r(ctx, 26, 14, 3, 4, '#f85149'); r(ctx, 4, 15, 1, 2, '#ffaba8'); r(ctx, 27, 15, 1, 2, '#ffaba8');   // status lamps (red = sealed)
    });
    SpriteBank.bld_gate_open = createPixelCanvas(32, 32, (ctx) => {
        r(ctx, 6, 4, 20, 24, '#262b33'); ctx.fillStyle = '#2d333b'; for (let y = 6; y < 28; y += 4) ctx.fillRect(8, y, 16, 1);   // open roadway
        plate(ctx, 1, 2, 8, 28, '#484f58', 0.2); plate(ctx, 23, 2, 8, 28, '#484f58', 0.2);
        r(ctx, 8, 3, 3, 6, '#3a414a'); r(ctx, 21, 3, 3, 6, '#3a414a'); r(ctx, 8, 23, 3, 6, '#3a414a'); r(ctx, 21, 23, 3, 6, '#3a414a');   // folded leaves
        r(ctx, 3, 14, 3, 4, '#3fb950'); r(ctx, 26, 14, 3, 4, '#3fb950'); r(ctx, 4, 15, 1, 2, '#7ee787'); r(ctx, 27, 15, 1, 2, '#7ee787');
    });
    // V11.3: tier-3 ARMOURED gate — the same 32x32 footprint, pillars, leaves and lamps as the blast gate, in the steel
    // plating palette of the tier-3 walls (bolted plates, rivet rows, heavy rails, hazard chevrons). Tiers 0-2 keep the
    // original art, exactly like the walls.
    const armouredPillar = (ctx, x) => {
        r(ctx, x, 1, 8, 30, '#0f1318'); r(ctx, x + 1, 2, 6, 28, '#2f3741'); r(ctx, x + 2, 3, 4, 26, '#4a5563'); r(ctx, x + 3, 4, 2, 24, '#5f6b7a');
        ctx.fillStyle = '#aab4bf'; for (let y = 4; y < 30; y += 4) ctx.fillRect(x + 2, y, 1, 1);
        r(ctx, x + 1, 1, 6, 2, '#e6edf3'); r(ctx, x + 1, 29, 6, 2, '#e6edf3');                                          // heavy rail caps
    };
    SpriteBank.bld_gate_closed_t3 = createPixelCanvas(32, 32, (ctx) => {
        r(ctx, 0, 3, 32, 26, '#0f1318');
        armouredPillar(ctx, 0); armouredPillar(ctx, 24);
        r(ctx, 8, 5, 16, 22, '#242b34'); r(ctx, 9, 6, 6, 20, '#4a5563'); r(ctx, 17, 6, 6, 20, '#4a5563');               // armoured leaves
        r(ctx, 10, 7, 4, 18, '#5f6b7a'); r(ctx, 18, 7, 4, 18, '#5f6b7a');
        ctx.fillStyle = '#aab4bf'; for (let y = 8; y < 25; y += 4) { ctx.fillRect(10, y, 1, 1); ctx.fillRect(13, y, 1, 1); ctx.fillRect(18, y, 1, 1); ctx.fillRect(21, y, 1, 1); }   // rivet rows
        r(ctx, 9, 13, 14, 6, '#d29922'); ctx.fillStyle = '#161b22'; for (let x = 9; x < 23; x += 4) { ctx.fillRect(x, 13, 2, 2); ctx.fillRect(x + 2, 15, 2, 2); ctx.fillRect(x, 17, 2, 2); }   // hazard chevrons
        r(ctx, 15, 5, 2, 22, '#0f1318'); r(ctx, 14, 14, 4, 4, '#2f3741'); r(ctx, 15, 15, 2, 2, '#e6edf3');              // seam & locking bar
        r(ctx, 2, 14, 4, 4, '#f85149'); r(ctx, 26, 14, 4, 4, '#f85149'); r(ctx, 3, 15, 1, 2, '#ffaba8'); r(ctx, 27, 15, 1, 2, '#ffaba8');   // status lamps (red = sealed)
    });
    SpriteBank.bld_gate_open_t3 = createPixelCanvas(32, 32, (ctx) => {
        r(ctx, 7, 3, 18, 26, '#262b33'); ctx.fillStyle = '#2d333b'; for (let y = 5; y < 28; y += 4) ctx.fillRect(9, y, 14, 1);   // open roadway
        armouredPillar(ctx, 0); armouredPillar(ctx, 24);
        r(ctx, 8, 1, 4, 7, '#4a5563'); r(ctx, 20, 1, 4, 7, '#4a5563'); r(ctx, 8, 24, 4, 7, '#4a5563'); r(ctx, 20, 24, 4, 7, '#4a5563');   // folded armoured leaves
        ctx.fillStyle = '#aab4bf'; for (const [x, y] of [[9, 2], [9, 5], [21, 2], [21, 5], [9, 25], [9, 28], [21, 25], [21, 28]]) ctx.fillRect(x, y, 1, 1);
        r(ctx, 9, 3, 2, 2, '#d29922'); r(ctx, 21, 3, 2, 2, '#d29922'); r(ctx, 9, 27, 2, 2, '#d29922'); r(ctx, 21, 27, 2, 2, '#d29922');
        r(ctx, 2, 14, 4, 4, '#3fb950'); r(ctx, 26, 14, 4, 4, '#3fb950'); r(ctx, 3, 15, 1, 2, '#7ee787'); r(ctx, 27, 15, 1, 2, '#7ee787');
    });
    // V11.3: Barracks Housing — a two-storey prefab accommodation block: tan modular units with rows of lit windows, a
    // stairwell, air-con units, a drying line and a bunk-bed signboard. Deliberately NOT the green corrugated training
    // hut of the Infantry Barracks (it trains nothing; it only raises the Command Population limit).
    SpriteBank.bld_housing = createPixelCanvas(64, 64, (ctx) => {
        r(ctx, 2, 2, 60, 60, '#14191f'); r(ctx, 4, 4, 56, 56, '#333a3a'); roofGrit(ctx, 5, 5, 54, 54, '#333a3a', 111, 30);
        r(ctx, 6, 50, 52, 8, '#2b3136'); ctx.fillStyle = '#3a4147'; for (let x = 8; x < 58; x += 6) ctx.fillRect(x, 51, 1, 6);   // paved walk
        plate(ctx, 6, 6, 52, 42, '#8a7a5c', 0.14);                                                                     // prefab block (tan)
        r(ctx, 8, 8, 48, 14, '#4f5b68'); r(ctx, 8, 8, 48, 1, '#6b7987');                                                // flat roof deck (upper storey)
        ctx.fillStyle = '#434e5a'; for (let x = 12; x < 56; x += 8) ctx.fillRect(x, 9, 1, 12);                            // roof panels
        vent(ctx, 12, 11, 8, 6); vent(ctx, 44, 11, 8, 6); r(ctx, 28, 10, 8, 8, '#8b949e'); r(ctx, 29, 11, 6, 6, '#58a6ff'); r(ctx, 30, 12, 4, 1, '#9ccfff');   // AC units & skylight
        r(ctx, 8, 22, 48, 2, '#5e5240');                                                                               // storey ledge
        r(ctx, 8, 24, 48, 24, '#a08c68'); r(ctx, 8, 24, 48, 1, '#b8a27a');                                              // lower storey wall
        ctx.fillStyle = '#58a6ff'; for (let x = 11; x < 54; x += 6) { ctx.fillRect(x, 27, 3, 4); ctx.fillRect(x, 38, 3, 4); }   // two rows of lit bunk-room windows
        ctx.fillStyle = '#9ccfff'; for (let x = 11; x < 54; x += 6) { ctx.fillRect(x, 27, 3, 1); ctx.fillRect(x, 38, 3, 1); }
        ctx.fillStyle = '#6e6048'; for (let x = 15; x < 56; x += 6) ctx.fillRect(x, 25, 1, 22);                            // module seams
        r(ctx, 28, 24, 8, 24, '#5e5240'); r(ctx, 29, 25, 6, 22, '#4a4030'); ctx.fillStyle = '#8b949e'; for (let y = 27; y < 46; y += 3) ctx.fillRect(30, y, 4, 1);   // stairwell
        r(ctx, 30, 44, 4, 4, '#1c2128');                                                                               // entrance
        r(ctx, 12, 44, 6, 4, '#1c2128'); r(ctx, 46, 44, 6, 4, '#1c2128');                                               // ground-floor doors
        r(ctx, 40, 12, 12, 7, '#e6edf3'); r(ctx, 41, 13, 10, 5, '#f0f6fc');                                             // bunk signboard
        r(ctx, 42, 14, 8, 1, '#30363d'); r(ctx, 42, 16, 8, 1, '#30363d'); r(ctx, 42, 14, 1, 3, '#30363d'); r(ctx, 49, 14, 1, 3, '#30363d'); r(ctx, 43, 13, 2, 1, '#d29922');
        r(ctx, 8, 50, 1, 7, '#8b949e'); r(ctx, 22, 50, 1, 7, '#8b949e'); r(ctx, 9, 52, 13, 1, '#c9d1d9');               // drying line
        r(ctx, 11, 53, 3, 3, '#4a5740'); r(ctx, 16, 53, 3, 3, '#6b7987'); r(ctx, 19, 53, 2, 2, '#e6edf3');
        crateStack(ctx, 50, 52); r(ctx, 40, 53, 6, 4, '#2d3b2f'); r(ctx, 41, 54, 4, 2, '#d29922');                      // kit crates & a footlocker
        r(ctx, 56, 44, 1, 12, '#8b949e'); r(ctx, 57, 45, 5, 3, '#58a6ff'); r(ctx, 57, 45, 5, 1, '#9ccfff');              // flag (blue: support / quarters)
    });
    SpriteBank.bld_airbase = createPixelCanvas(128, 128, (ctx) => {
        r(ctx, 2, 2, 124, 124, '#14191f'); r(ctx, 5, 5, 118, 118, '#2d333b'); roofGrit(ctx, 6, 6, 116, 116, '#2d333b', 110, 70);
        ctx.fillStyle = '#262c34'; for (let x = 5; x < 123; x += 16) ctx.fillRect(x, 5, 1, 118); for (let y = 5; y < 123; y += 16) ctx.fillRect(5, y, 118, 1);   // tarmac slabs
        for (let i = 0; i < 3; i++) {                                                                                 // helipads
            const cx = 24 + i * 40, cy = 34;
            c(ctx, cx, cy, 16, '#1b1f25'); c(ctx, cx, cy, 15, '#1f242c');
            ctx.strokeStyle = '#d29922'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.stroke();
            r(ctx, cx - 5, cy - 6, 2, 12, '#e6edf3'); r(ctx, cx + 3, cy - 6, 2, 12, '#e6edf3'); r(ctx, cx - 5, cy - 1, 10, 2, '#e6edf3');
            ctx.fillStyle = '#3fb950'; for (let a = 0; a < 8; a++) ctx.fillRect(Math.round(cx + Math.cos(a * Math.PI / 4) * 14) - 1, Math.round(cy + Math.sin(a * Math.PI / 4) * 14) - 1, 2, 2);   // pad lights
        }
        r(ctx, 5, 84, 118, 30, '#1b1f25'); r(ctx, 5, 84, 118, 1, '#3a414a'); r(ctx, 5, 113, 118, 1, '#3a414a');          // runway
        ctx.fillStyle = '#e6edf3'; for (let x = 10; x < 120; x += 14) ctx.fillRect(x, 98, 8, 2);
        ctx.fillStyle = '#f2cc60'; for (let i = 0; i < 3; i++) { ctx.fillRect(10 + i * 40, 86, 28, 1); ctx.fillRect(10 + i * 40, 111, 28, 1); }
        ctx.fillStyle = '#ffa657'; for (let x = 8; x < 122; x += 10) { ctx.fillRect(x, 85, 2, 1); ctx.fillRect(x, 112, 2, 1); }   // edge lights
        r(ctx, 112, 86, 8, 26, '#d29922'); ctx.fillStyle = '#161b22'; for (let y = 88; y < 112; y += 6) ctx.fillRect(112, y, 8, 3);   // threshold chevrons
        plate(ctx, 98, 54, 22, 24, '#48525e', 0.18); r(ctx, 100, 56, 18, 6, '#1c2530'); r(ctx, 101, 57, 16, 4, '#58a6ff'); r(ctx, 101, 57, 16, 1, '#9ccfff');   // control tower
        r(ctx, 106, 48, 6, 6, '#30363d'); r(ctx, 108, 44, 2, 5, '#8b949e'); r(ctx, 107, 43, 4, 2, '#f85149');
        plate(ctx, 8, 54, 42, 24, '#373e47', 0.16); r(ctx, 8, 54, 42, 3, '#d29922'); ctx.fillStyle = '#2d333b'; for (let x = 12; x < 48; x += 6) ctx.fillRect(x, 58, 1, 18);   // hangar
        r(ctx, 16, 66, 26, 12, '#111418'); r(ctx, 17, 67, 24, 10, '#1a1f26'); r(ctx, 28, 67, 2, 10, '#0d1117');
        r(ctx, 58, 58, 2, 10, '#8b949e'); r(ctx, 60, 59, 10, 3, '#ffa657'); r(ctx, 60, 60, 10, 1, '#ffd166');            // windsock
        barrel(ctx, 72, 70, '#58a6ff'); barrel(ctx, 82, 70, '#58a6ff'); crateStack(ctx, 88, 64);
        r(ctx, 56, 70, 14, 6, '#3a414a'); r(ctx, 57, 71, 12, 4, '#4a525c'); r(ctx, 58, 72, 2, 2, '#f2cc60');            // fuel bowser
    });

    // hives: extra pulsing veins, nodules and a darker outline laid over the V9 art
    for (const key of ['hive_subway', 'hive_spore', 'hive_foundry', 'hive_apex']) {
        const src = SpriteBank[key];
        if (!src) continue;
        SpriteBank[key] = createPixelCanvas(src.width, src.height, (ctx) => {
            ctx.drawImage(src, 0, 0);
            const rnd = seeded(key.length * 17 + src.width), m = src.width / 2;
            ctx.strokeStyle = 'rgba(255, 123, 114, 0.35)'; ctx.lineWidth = 1.5;
            for (let i = 0; i < 10; i++) { const a = rnd() * Math.PI * 2, l = m * (0.35 + rnd() * 0.45); ctx.beginPath(); ctx.moveTo(m, m); ctx.lineTo(m + Math.cos(a) * l, m + Math.sin(a) * l); ctx.stroke(); }
            for (let i = 0; i < 9; i++) { const a = rnd() * Math.PI * 2, d = m * (0.3 + rnd() * 0.5); const px = m + Math.cos(a) * d, py = m + Math.sin(a) * d; c(ctx, px, py, 2.5, '#3d1122'); c(ctx, px, py, 1.5, key === 'hive_spore' ? '#7ee787' : '#ff7b72'); }
            tint(ctx, src.width, src.height, 'rgba(0,0,0,0.08)');
        });
    }

    // =====================================================================
    // CORPSES & WRECKS (generated from the live art so every type leaves a recognisable body)
    // =====================================================================
    const makeCorpse = (src, pose) => {
        const d = Math.ceil(Math.hypot(src.width, src.height)) + 6;
        return createPixelCanvas(d, d, (ctx) => {
            ctx.translate(d / 2, d / 2);
            if (pose === 0) { ctx.rotate(Math.PI / 2); ctx.scale(1, 0.7); }                          // face down, flattened
            else if (pose === 1) { ctx.rotate(-Math.PI / 2 + 0.5); ctx.scale(-1, 0.78); }            // on its side, mirrored
            else { ctx.rotate(Math.PI * 0.82); ctx.scale(1.06, 0.66); }                               // sprawled on its back
            ctx.drawImage(src, -src.width / 2, -src.height / 2);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            if (pose === 2) { ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(92,24,34,0.35)'; ctx.fillRect(0, 0, d, d); ctx.restore(); }
            tint(ctx, d, d, 'rgba(8,8,14,0.42)');
            ctx.fillStyle = 'rgba(92,24,34,0.75)';
            const rnd = seeded(pose * 7 + src.width);
            for (let i = 0; i < 6; i++) ctx.fillRect(Math.floor(d * 0.3 + rnd() * d * 0.4), Math.floor(d * 0.3 + rnd() * d * 0.4), 2, 1);
        });
    };
    SpriteBank.corpses = {};
    const corpseKeys = ['unit_engineer', 'unit_rifleman', 'unit_shotgunner', 'unit_sniper', 'unit_heavy', 'unit_medic', 'unit_mechanic', 'unit_fooddelivery', 'unit_commander',
        'unit_hz_engineer', 'unit_hz_rifleman', 'unit_hz_shotgunner', 'unit_hz_sniper', 'unit_hz_heavy',   // Fabrication update: Hazmat Squad
        'surv_civilian0', 'surv_civilian1', 'surv_civilian2', 'surv_medic', 'surv_mechanic', 'surv_militia', 'merc_raider', 'merc_gunner', 'merc_marksman',
        'zombie_walker', 'zombie_runner', 'zombie_spitter', 'zombie_brute', 'zombie_bloater', 'zombie_stalker', 'zombie_screamer', 'zombie_abomination',
        'zombie_climber', 'zombie_burrower', 'zombie_alpha'];   // V15
    for (const k of corpseKeys) {
        const src = SpriteBank[k];
        if (src) SpriteBank.corpses[k] = [0, 1, 2].map(p => makeCorpse(src, p));
    }
    const makeWreck = (type) => {
        const hull = SpriteBank['veh_' + type], tur = SpriteBank['veh_' + type + '_turret'];
        if (!hull) return null;
        const w = hull.width + 8, h = hull.height + 8;
        return createPixelCanvas(w, h, (ctx) => {
            ctx.drawImage(hull, 4, 4);
            if (tur) {
                const piv = (typeof TURRET_PIVOTS !== 'undefined' && TURRET_PIVOTS[type]) || { dx: 0, dy: 0 };
                ctx.save(); ctx.translate(w / 2 + piv.dx + 3, h / 2 + piv.dy - 2); ctx.rotate(0.75); ctx.drawImage(tur, -tur.width / 2, -tur.height / 2); ctx.restore();   // turret blown askew
            }
            tint(ctx, w, h, 'rgba(10,8,8,0.55)');
            const rnd = seeded(type.length * 13 + w);
            ctx.save(); ctx.globalCompositeOperation = 'source-atop';
            for (let i = 0; i < 5; i++) c(ctx, 8 + rnd() * (w - 16), 6 + rnd() * (h - 12), 3 + rnd() * 4, 'rgba(5,5,8,0.8)');      // scorch
            for (let i = 0; i < 4; i++) { r(ctx, Math.floor(6 + rnd() * (w - 12)), Math.floor(5 + rnd() * (h - 10)), 2, 1, '#7a4a26'); }   // burnt rust
            ctx.restore();
            ctx.globalCompositeOperation = 'destination-out';
            for (let i = 0; i < 3; i++) { const hx = 8 + rnd() * (w - 16), hy = 6 + rnd() * (h - 12); c(ctx, hx, hy, 2 + rnd() * 2, '#000'); }   // holes
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = '#ffa657'; for (let i = 0; i < 4; i++) ctx.fillRect(Math.floor(8 + rnd() * (w - 16)), Math.floor(6 + rnd() * (h - 12)), 1, 1);   // embers
            if (AIRCRAFT_TYPES.has(type)) { r(ctx, 4, h / 2 - 2, w - 8, 3, 'rgba(139,148,158,0.5)'); r(ctx, w / 2 - 2, 4, 3, h / 2, 'rgba(139,148,158,0.5)'); }   // bent rotor / wing spar
        });
    };
    SpriteBank.wrecks = {};
    for (const type of Object.keys(VEHICLE_DEFS)) { const wk = makeWreck(type); if (wk) SpriteBank.wrecks[type] = wk; }

    // =====================================================================
    // MISSILE & ROCKET BODIES (facing +X)
    // =====================================================================
    SpriteBank.missile_cruise = createPixelCanvas(22, 8, (ctx) => {
        r(ctx, 2, 2, 17, 4, '#161b22'); r(ctx, 3, 3, 15, 2, '#c9d1d9'); r(ctx, 3, 3, 15, 1, '#e6edf3');
        r(ctx, 18, 3, 3, 2, '#f85149'); r(ctx, 1, 1, 3, 2, '#8b949e'); r(ctx, 1, 5, 3, 2, '#8b949e'); r(ctx, 7, 1, 3, 1, '#8b949e'); r(ctx, 7, 6, 3, 1, '#8b949e');   // nose, tail fins, mid fins
        r(ctx, 11, 3, 4, 2, '#d29922');
    });
    SpriteBank.missile_hellfire = createPixelCanvas(12, 5, (ctx) => {
        r(ctx, 1, 1, 9, 3, '#161b22'); r(ctx, 2, 2, 7, 1, '#c9d1d9'); r(ctx, 9, 1, 2, 3, '#ffa657'); r(ctx, 0, 0, 2, 2, '#8b949e'); r(ctx, 0, 3, 2, 2, '#8b949e');
    });
    SpriteBank.missile_rocket = createPixelCanvas(10, 4, (ctx) => {
        r(ctx, 1, 1, 7, 2, '#30363d'); r(ctx, 2, 1, 5, 1, '#8b949e'); r(ctx, 8, 1, 2, 2, '#f2cc60'); r(ctx, 0, 0, 2, 1, '#8b949e'); r(ctx, 0, 3, 2, 1, '#8b949e');
    });
    SpriteBank.bomb_body = createPixelCanvas(10, 5, (ctx) => {
        e(ctx, 5, 2.5, 4.5, 2, '#30363d'); r(ctx, 1, 1, 2, 3, '#8b949e'); r(ctx, 4, 1, 3, 1, '#4a525c'); r(ctx, 8, 2, 2, 1, '#d29922');
    });
}
