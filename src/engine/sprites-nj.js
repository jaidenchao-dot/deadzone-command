// ============================================================================
// V14 (New Jersey Sector): pixel art of the second-stage island — called from the game.js constructor right after
// initSpritesWorld(). Everything is generated here (no assets), deterministic (v13Rng seeds).
//   * terrain variants SpriteBank.tileVariants.oilfield / concrete / tarmac / milgrass (9 each, v13TileVariant)
//   * decor 'njd_<type>' (pipe, fence, sandbags, barrier, hazmat, radsign, milcrates, debris, barrels, towerruin,
//     radar base + dish, derrick, pumpjack base / beam) — drawn by renderNjDecor (nj-sector.js)
//   * SAM site 'mstruct_samsite' (96x96 revetment, radar van, launcher pad), its ruin 'mstruct_samsite_ruin', the
//     rotating four-tube launcher 'sam_launcher' (+ '_empty'), the guided missile body 'sam_missile'
//   * the rich-deposit wellhead 'depot_oil_rich' and the Oil Rig collector 'bld_oilrig' (64x64, the pump beam is
//     animated by building-idle.js)
// ============================================================================
function initSpritesNJ() {
    const T = TILE_SIZE;
    const fill = (ctx, col, x, y, w, h) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };
    const speckle = (ctx, rnd, n, cols, W = T, H = T, w = 1, h = 1) => { for (let i = 0; i < n; i++) fill(ctx, cols[Math.floor(rnd() * cols.length)], Math.floor(rnd() * W), Math.floor(rnd() * H), w, h); };
    const blot = (ctx, rnd, x, y, r, col, density = 0.85) => {
        for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) {
            if (xx * xx + yy * yy > r * r * (0.7 + rnd() * 0.5)) continue;
            if (rnd() < density) fill(ctx, col, x + xx, y + yy, 1, 1);
        }
    };
    const make = (salt, painter) => Array.from({ length: 9 }, (_, k) =>
        createPixelCanvas(T, T, (ctx) => painter(ctx, Math.floor(k / 3), k % 3, v13Rng(v13Hash(k + 1, salt, 4111)))));
    const V = SpriteBank.tileVariants || (SpriteBank.tileVariants = {});

    // ---- terrain -------------------------------------------------------------------------------------------------
    // oil-stained earth: packed brown soil, black seepage, tyre ruts, sparse dead weeds
    V.oilfield = make(201, (ctx, tone, k, rnd) => {
        const base = v13Shade('#3a3026', (tone - 1) * 0.06);
        fill(ctx, base, 0, 0, T, T);
        speckle(ctx, rnd, 90, [v13Shade(base, -0.18), v13Shade(base, 0.08), '#2e261f', '#4a3d2f']);
        if (k !== 1) { ctx.globalAlpha = 0.85; blot(ctx, rnd, 6 + Math.floor(rnd() * 20), 6 + Math.floor(rnd() * 20), 3 + Math.floor(rnd() * 4), '#14110e', 0.9); ctx.globalAlpha = 1; }
        if (k === 0) { ctx.globalAlpha = 0.35; blot(ctx, rnd, 8 + Math.floor(rnd() * 16), 8 + Math.floor(rnd() * 16), 3, '#3b3f52', 0.7); ctx.globalAlpha = 1; }   // oily sheen
        if (k === 1) for (let x = 0; x < T; x++) { if (rnd() < 0.8) fill(ctx, '#2a221b', x, 9, 1, 2); if (rnd() < 0.8) fill(ctx, '#2a221b', x, 21, 1, 2); }   // ruts
        for (let i = 0; i < 3; i++) { const x = Math.floor(rnd() * T), y = 2 + Math.floor(rnd() * (T - 2)); fill(ctx, '#55502f', x, y - 2, 1, 2); fill(ctx, '#6b6338', x, y - 2, 1, 1); }
    });
    // worn industrial concrete: big slabs, expansion joints, rust bleed, oil drips
    V.concrete = make(213, (ctx, tone, k, rnd) => {
        const base = v13Shade('#4c4f50', (tone - 1) * 0.05);
        fill(ctx, base, 0, 0, T, T);
        speckle(ctx, rnd, 60, [v13Shade(base, -0.1), v13Shade(base, 0.07)]);
        fill(ctx, '#353839', 0, 0, T, 1); fill(ctx, '#353839', 0, 0, 1, T);
        if (k === 0) { ctx.globalAlpha = 0.6; blot(ctx, rnd, 10 + Math.floor(rnd() * 12), 10 + Math.floor(rnd() * 12), 4, '#1c1b19', 0.8); ctx.globalAlpha = 1; }
        if (k === 1) { ctx.globalAlpha = 0.5; for (let y = 0; y < 14; y++) fill(ctx, '#7a4422', 20 + (y % 3 === 0 ? 1 : 0), 4 + y, 2, 1); ctx.globalAlpha = 1; }
        if (k === 2) { let x = Math.floor(rnd() * T), y = 0; for (let i = 0; i < 30 && y < T; i++) { fill(ctx, '#2c2e2f', x, y, 1, 1); if (rnd() < 0.4) x += rnd() < 0.5 ? -1 : 1; y++; } }
    });
    // military apron: dark tarmac, faded yellow taxi markings, patched sealant
    V.tarmac = make(227, (ctx, tone, k, rnd) => {
        const base = v13Shade('#2b2f2c', (tone - 1) * 0.05);
        fill(ctx, base, 0, 0, T, T);
        speckle(ctx, rnd, 80, [v13Shade(base, -0.15), v13Shade(base, 0.08), '#313632']);
        if (k === 0 && tone === 1) { ctx.globalAlpha = 0.45; fill(ctx, '#b38b2a', 0, 15, T, 2); ctx.globalAlpha = 1; }
        if (k === 1) for (let i = 0; i < 3; i++) { const y = 4 + Math.floor(rnd() * 24); for (let x = 0; x < T; x++) if (rnd() < 0.85) fill(ctx, '#1b1e1c', x, y + (x % 7 === 0 ? 1 : 0), 1, 1); }
        if (k === 2) { fill(ctx, v13Shade(base, -0.08), 5, 5, 12, 10); fill(ctx, v13Shade(base, 0.05), 5, 5, 12, 1); }
    });
    // dry scrub inside the base: olive-yellow sick grass, bare dirt, the odd sickly bloom
    V.milgrass = make(239, (ctx, tone, k, rnd) => {
        const base = v13Shade('#3a3a22', (tone - 1) * 0.06);
        fill(ctx, base, 0, 0, T, T);
        const shades = ['#45452a', '#30301c', '#4f4c2b', '#3d3f25', '#5a5530'];
        for (let i = 0; i < 70; i++) fill(ctx, shades[Math.floor(rnd() * shades.length)], Math.floor(rnd() * T), Math.floor(rnd() * T), 2, 1 + Math.floor(rnd() * 2));
        for (let i = 0; i < 10; i++) { const x = Math.floor(rnd() * T), y = 2 + Math.floor(rnd() * (T - 2)); fill(ctx, '#6d6a3a', x, y - 2, 1, 2); fill(ctx, '#868048', x, y - 2, 1, 1); }
        if (k === 1) blot(ctx, rnd, 8 + Math.floor(rnd() * 16), 8 + Math.floor(rnd() * 16), 4, '#4a3f2e', 0.8);
        if (k === 2 && tone !== 0) for (let i = 0; i < 3; i++) fill(ctx, '#a6b43c', Math.floor(rnd() * T), Math.floor(rnd() * T), 1, 1);
    });

    // ---- decor -----------------------------------------------------------------------------------------------------
    const pc = (w, h, fn) => createPixelCanvas(w, h, fn);
    SpriteBank.njd_pipe = pc(32, 12, (ctx) => {   // a horizontal pipeline on sleepers (drawn rotated for vertical runs)
        fill(ctx, 'rgba(0,0,0,0.35)', 0, 8, 32, 3);
        for (const x of [4, 20]) { fill(ctx, '#3d3a35', x, 3, 3, 8); fill(ctx, '#57524a', x, 3, 3, 1); }
        fill(ctx, '#4f5559', 0, 3, 32, 5); fill(ctx, '#6c757b', 0, 3, 32, 1); fill(ctx, '#353a3e', 0, 7, 32, 1);
        fill(ctx, '#7a4422', 11, 4, 3, 2); fill(ctx, '#2f3437', 15, 2, 2, 7);   // flange
    });
    SpriteBank.njd_fence = pc(32, 10, (ctx) => {   // damaged chain-link fence with posts and a sagging section
        fill(ctx, '#55595c', 1, 0, 2, 10); fill(ctx, '#55595c', 29, 0, 2, 10);
        for (let x = 3; x < 29; x++) for (let y = 2; y < 9; y++) if (((x + y) % 3 === 0 || (x - y + 30) % 3 === 0) && !(x > 14 && x < 20 && y > 5)) fill(ctx, 'rgba(150,158,163,0.55)', x, y, 1, 1);
        fill(ctx, '#8b949e', 3, 1, 26, 1);
    });
    SpriteBank.njd_sandbags = pc(28, 14, (ctx) => {
        fill(ctx, 'rgba(0,0,0,0.35)', 2, 8, 26, 5);
        for (let row = 0; row < 2; row++) for (let i = 0; i < 4; i++) {
            const x = 1 + i * 6 + (row ? 3 : 0), y = 6 - row * 4;
            if (x > 22) continue;
            fill(ctx, '#7d6e4c', x, y, 6, 4); fill(ctx, '#9a8a62', x, y, 6, 1); fill(ctx, '#5e5238', x, y + 3, 6, 1);
        }
    });
    SpriteBank.njd_barrier = pc(26, 9, (ctx) => {   // concrete jersey barrier, hazard stripes
        fill(ctx, 'rgba(0,0,0,0.35)', 1, 5, 25, 4);
        fill(ctx, '#8a8d8a', 0, 1, 24, 6); fill(ctx, '#a9aca8', 0, 1, 24, 1); fill(ctx, '#666966', 0, 6, 24, 1);
        for (let x = 2; x < 22; x += 6) { fill(ctx, '#c7a32b', x, 3, 3, 2); fill(ctx, '#1b1b1b', x + 3, 3, 3, 2); }
    });
    SpriteBank.njd_hazmat = pc(12, 14, (ctx) => {   // a yellow hazardous-waste drum with a trefoil
        fill(ctx, 'rgba(0,0,0,0.4)', 2, 10, 10, 4);
        fill(ctx, '#9c8420', 1, 2, 9, 10); fill(ctx, '#c9a92c', 1, 2, 9, 2); fill(ctx, '#6e5c14', 1, 11, 9, 1); fill(ctx, '#6e5c14', 1, 6, 9, 1);
        fill(ctx, '#151515', 4, 7, 3, 3); fill(ctx, '#c9a92c', 5, 8, 1, 1);
        fill(ctx, '#3c5a1e', 8, 11, 3, 2);   // seepage
    });
    SpriteBank.njd_radsign = pc(14, 20, (ctx) => {   // radiation / quarantine warning sign on a post
        fill(ctx, 'rgba(0,0,0,0.4)', 7, 16, 6, 3);
        fill(ctx, '#4b5258', 6, 9, 2, 10);
        fill(ctx, '#151515', 0, 0, 14, 11); fill(ctx, '#d8b62f', 1, 1, 12, 9);
        const P = ['..KKK..', '.K.K.K.', 'KK.K.KK', '...K...', '..KKK..'];
        for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) if (P[r][c] === 'K') fill(ctx, '#151515', 3 + c, 2 + r, 1, 1);
        fill(ctx, '#151515', 2, 8, 10, 1);
    });
    SpriteBank.njd_milcrates = pc(22, 18, (ctx) => {
        fill(ctx, 'rgba(0,0,0,0.4)', 3, 12, 19, 5);
        const crate = (x, y, w, h) => { fill(ctx, '#4a5133', x, y, w, h); fill(ctx, '#5f6842', x, y, w, 1); fill(ctx, '#323822', x, y + h - 1, w, 1); fill(ctx, '#323822', x + Math.floor(w / 2), y, 1, h); fill(ctx, '#c9c39a', x + 2, y + 2, 3, 1); };
        crate(1, 7, 11, 9); crate(10, 9, 10, 7); crate(5, 1, 9, 7);
    });
    SpriteBank.njd_debris = pc(22, 16, (ctx) => {
        const rnd = v13Rng(77);
        for (let i = 0; i < 18; i++) { const w = 2 + Math.floor(rnd() * 5), h = 2 + Math.floor(rnd() * 3), x = Math.floor(rnd() * (22 - w)), y = Math.floor(rnd() * (16 - h)); const c = ['#5c5a55', '#3d3b37', '#6e6a60', '#4b4f52'][Math.floor(rnd() * 4)]; fill(ctx, 'rgba(0,0,0,0.4)', x + 1, y + 1, w, h); fill(ctx, c, x, y, w, h); }
        fill(ctx, '#a35d29', 4, 7, 9, 1); fill(ctx, '#a35d29', 15, 3, 1, 7);
    });
    SpriteBank.njd_barrels = pc(20, 16, (ctx) => {   // oil drums, one tipped over leaking
        fill(ctx, 'rgba(0,0,0,0.4)', 2, 11, 18, 5);
        const drum = (x, y, c) => { fill(ctx, c, x, y, 6, 8); fill(ctx, v13Shade(c, 0.2), x, y, 6, 2); fill(ctx, v13Shade(c, -0.25), x, y + 4, 6, 1); };
        drum(1, 4, '#2f4a6a'); drum(7, 2, '#6a2f2a'); fill(ctx, '#3c3c3c', 12, 9, 8, 5); fill(ctx, '#565656', 12, 9, 8, 1); fill(ctx, '#0e0d0c', 14, 13, 6, 3);
    });
    SpriteBank.njd_towerruin = pc(32, 44, (ctx) => {   // a collapsed guard tower: leaning legs, broken cabin
        fill(ctx, 'rgba(0,0,0,0.4)', 8, 34, 24, 8);
        ctx.strokeStyle = '#4b4a3e'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(6, 42); ctx.lineTo(10, 14); ctx.moveTo(24, 42); ctx.lineTo(20, 16); ctx.moveTo(8, 30); ctx.lineTo(22, 24); ctx.moveTo(9, 22); ctx.lineTo(21, 30); ctx.stroke();
        fill(ctx, '#3e3d33', 4, 6, 22, 11); fill(ctx, '#58564a', 4, 6, 22, 2); fill(ctx, '#151515', 7, 9, 16, 4);
        fill(ctx, '#5c5a4c', 2, 4, 14, 3); fill(ctx, '#2b2a24', 16, 3, 12, 3);   // torn roof
        fill(ctx, '#a35d29', 22, 13, 5, 1);
    });
    SpriteBank.njd_radar = pc(96, 96, (ctx) => {   // a fixed radar station base: concrete pad, equipment shelter, mast footing
        fill(ctx, 'rgba(0,0,0,0.4)', 10, 14, 84, 80);
        fill(ctx, '#45494a', 6, 6, 84, 84); fill(ctx, '#575b5c', 6, 6, 84, 2); fill(ctx, '#323536', 6, 88, 84, 2);
        for (let i = 0; i < 6; i++) fill(ctx, '#3a3d3e', 6 + i * 14, 6, 1, 84);
        fill(ctx, '#2f3a2a', 12, 58, 30, 24); fill(ctx, '#42503a', 12, 58, 30, 3); fill(ctx, '#151515', 18, 68, 8, 10); fill(ctx, '#d8b62f', 30, 64, 6, 4);
        fill(ctx, '#2a2c2d', 40, 40, 16, 16); fill(ctx, '#5b6063', 42, 42, 12, 12); fill(ctx, '#7c8387', 44, 44, 8, 3);
        fill(ctx, '#7a4422', 62, 70, 18, 2);
    });
    SpriteBank.njd_radardish = pc(40, 16, (ctx) => {   // the rotating antenna (drawn rotated around its centre)
        fill(ctx, '#8b949e', 2, 5, 36, 6); fill(ctx, '#c9d1d9', 2, 5, 36, 1); fill(ctx, '#57606a', 2, 10, 36, 1);
        for (let x = 4; x < 36; x += 4) fill(ctx, '#57606a', x, 6, 1, 4);
        fill(ctx, '#3a3f44', 17, 3, 6, 10);
    });
    SpriteBank.njd_derrick = pc(64, 80, (ctx) => {   // a steel lattice drilling derrick on its 2x2 pad
        fill(ctx, 'rgba(0,0,0,0.4)', 8, 52, 56, 22);
        fill(ctx, '#3c3f40', 4, 48, 56, 28); fill(ctx, '#55595a', 4, 48, 56, 2); fill(ctx, '#2a2c2d', 4, 74, 56, 2);
        ctx.strokeStyle = '#6b5236'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(12, 70); ctx.lineTo(28, 6); ctx.lineTo(36, 6); ctx.lineTo(52, 70); ctx.stroke();
        ctx.lineWidth = 1; ctx.strokeStyle = '#8a6a44';
        for (let k = 0; k < 6; k++) { const y0 = 66 - k * 10, y1 = y0 - 10; const l0 = 12 + (66 - y0) / 64 * 16, r0 = 52 - (66 - y0) / 64 * 16, l1 = 12 + (66 - y1) / 64 * 16, r1 = 52 - (66 - y1) / 64 * 16; ctx.beginPath(); ctx.moveTo(l0, y0); ctx.lineTo(r1, y1); ctx.moveTo(r0, y0); ctx.lineTo(l1, y1); ctx.moveTo(l1, y1); ctx.lineTo(r1, y1); ctx.stroke(); }
        fill(ctx, '#2b2c2d', 26, 2, 12, 5); fill(ctx, '#a35d29', 30, 7, 2, 30);   // crown block + cable
        fill(ctx, '#4a3f35', 40, 56, 14, 10); fill(ctx, '#655648', 40, 56, 14, 2);   // doghouse
        fill(ctx, '#d8b62f', 8, 66, 6, 2);
    });
    SpriteBank.njd_pumpjack = pc(64, 36, (ctx) => {   // pumpjack base: skid, samson post, gearbox & counterweight cranks (beam drawn live)
        fill(ctx, 'rgba(0,0,0,0.4)', 4, 26, 58, 9);
        fill(ctx, '#3a3d3e', 2, 24, 58, 6); fill(ctx, '#55595a', 2, 24, 58, 1);
        fill(ctx, '#2d3033', 8, 26, 4, 6); fill(ctx, '#5b4a30', 50, 22, 6, 8); fill(ctx, '#7a6440', 50, 22, 6, 1);   // wellhead stuffing box
        ctx.strokeStyle = '#7d5a2a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(26, 25); ctx.lineTo(32, 8); ctx.lineTo(38, 25); ctx.stroke();   // samson post
        fill(ctx, '#46494b', 10, 16, 12, 9); fill(ctx, '#5e6366', 10, 16, 12, 1);   // gearbox
    });

    // ---- SAM site --------------------------------------------------------------------------------------------------
    const samBase = (ruin) => pc(96, 96, (ctx) => {
        const rnd = v13Rng(ruin ? 919 : 818);
        fill(ctx, 'rgba(0,0,0,0.35)', 8, 10, 86, 84);
        // earth revetment ring (berm) with a gap toward the access road (south)
        ctx.fillStyle = '#4a4330'; ctx.beginPath(); ctx.arc(48, 48, 44, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5b5339'; ctx.beginPath(); ctx.arc(47, 46, 41, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3f4142'; ctx.beginPath(); ctx.arc(48, 48, 33, 0, Math.PI * 2); ctx.fill();
        fill(ctx, '#3f4142', 41, 76, 14, 20);
        speckle(ctx, rnd, 160, ['#363839', '#4a4c4d', '#55503a'], 96, 96);
        // launcher pad (centre) + markings
        fill(ctx, '#55595b', 34, 34, 28, 28); fill(ctx, '#6a6f71', 34, 34, 28, 2); fill(ctx, '#2f3234', 34, 60, 28, 2);
        for (let i = 0; i < 4; i++) { fill(ctx, '#c7a32b', 36 + i * 7, 36, 3, 1); fill(ctx, '#c7a32b', 36 + i * 7, 59, 3, 1); }
        // radar / fire-control van (north-west) and a generator (north-east), cable runs
        fill(ctx, '#2f3a2a', 14, 16, 22, 11); fill(ctx, '#46553c', 14, 16, 22, 2); fill(ctx, '#151a14', 14, 26, 22, 2); fill(ctx, '#7a8d6a', 30, 18, 4, 3);
        fill(ctx, '#3b3f36', 64, 16, 14, 10); fill(ctx, '#565b4c', 64, 16, 14, 2); for (let x = 66; x < 76; x += 3) fill(ctx, '#23261f', x, 19, 1, 5);
        fill(ctx, '#1b1d1e', 30, 27, 1, 10); fill(ctx, '#1b1d1e', 62, 26, 1, 10);
        // reload crates
        fill(ctx, '#4a5133', 66, 66, 12, 7); fill(ctx, '#5f6842', 66, 66, 12, 1); fill(ctx, '#4a5133', 18, 66, 12, 7); fill(ctx, '#5f6842', 18, 66, 12, 1);
        if (ruin) {
            // scorched, cratered, the van burnt out, debris everywhere
            ctx.globalAlpha = 0.7; blot(ctx, rnd, 48, 48, 22, '#141210', 0.85); blot(ctx, rnd, 24, 22, 10, '#141210', 0.8); ctx.globalAlpha = 1;
            for (let i = 0; i < 30; i++) { const x = 20 + Math.floor(rnd() * 56), y = 20 + Math.floor(rnd() * 56); fill(ctx, ['#5c5a55', '#2b2a27', '#6e6a60', '#7a4422'][Math.floor(rnd() * 4)], x, y, 2 + Math.floor(rnd() * 3), 1 + Math.floor(rnd() * 2)); }
            fill(ctx, '#1a1a18', 14, 16, 22, 11); fill(ctx, '#3a2c20', 16, 18, 8, 4);
            ctx.strokeStyle = '#2a2b2c'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(40, 52); ctx.lineTo(60, 42); ctx.stroke();   // toppled launcher rails
            ctx.strokeStyle = '#4b5052'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(42, 58); ctx.lineTo(63, 49); ctx.stroke();
        }
    });
    SpriteBank.mstruct_samsite = samBase(false);
    SpriteBank.mstruct_samsite_ruin = samBase(true);
    const launcher = (loaded) => pc(44, 30, (ctx) => {   // four canisters on a turntable, facing +X
        fill(ctx, 'rgba(0,0,0,0.35)', 6, 10, 34, 18);
        ctx.fillStyle = '#3a3d3f'; ctx.beginPath(); ctx.arc(15, 15, 11, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#53585b'; ctx.beginPath(); ctx.arc(14, 14, 9, 0, Math.PI * 2); ctx.fill();
        for (let i = 0; i < 4; i++) {
            const y = 5 + i * 5;
            fill(ctx, '#46503a', 10, y, 30, 4); fill(ctx, '#5f6c4e', 10, y, 30, 1); fill(ctx, '#2c3324', 10, y + 3, 30, 1);
            fill(ctx, '#1c1f1a', 39, y, 2, 4);
            if (loaded) { fill(ctx, '#c9d1d9', 40, y + 1, 2, 2); fill(ctx, '#f85149', 41, y + 1, 1, 2); }
        }
        fill(ctx, '#2b2f31', 8, 3, 3, 24);
    });
    SpriteBank.sam_launcher = launcher(true);
    SpriteBank.sam_launcher_empty = launcher(false);
    SpriteBank.sam_missile = pc(16, 5, (ctx) => {   // white body, red nose band, fins, facing +X
        fill(ctx, '#d0d7de', 2, 1, 12, 3); fill(ctx, '#ffffff', 2, 1, 12, 1); fill(ctx, '#f85149', 12, 1, 2, 3); fill(ctx, '#8b949e', 14, 2, 2, 1);
        fill(ctx, '#57606a', 1, 0, 3, 1); fill(ctx, '#57606a', 1, 4, 3, 1); fill(ctx, '#57606a', 7, 0, 2, 1); fill(ctx, '#57606a', 7, 4, 2, 1);
    });

    // ---- oil: the rich wellhead (an unclaimed deposit) and the Oil Rig collector ------------------------------------
    SpriteBank.depot_oil_rich = pc(64, 64, (ctx) => {
        const rnd = v13Rng(5151);
        ctx.globalAlpha = 0.9; blot(ctx, rnd, 32, 34, 18, '#14110e', 0.9); ctx.globalAlpha = 1;
        ctx.globalAlpha = 0.35; blot(ctx, rnd, 28, 30, 8, '#4b4f6a', 0.6); ctx.globalAlpha = 1;   // sheen
        fill(ctx, '#3c3f40', 22, 22, 20, 20); fill(ctx, '#55595a', 22, 22, 20, 2);
        fill(ctx, '#7a4422', 28, 16, 8, 18); fill(ctx, '#a35d29', 28, 16, 8, 2);   // christmas-tree valve stack
        fill(ctx, '#c0392b', 24, 22, 4, 4); fill(ctx, '#c0392b', 36, 22, 4, 4); fill(ctx, '#e5534b', 24, 22, 4, 1); fill(ctx, '#e5534b', 36, 22, 4, 1);
        fill(ctx, '#d8b62f', 30, 36, 4, 3);
        for (const [x, y] of [[10, 12], [50, 14], [12, 50], [52, 48]]) { fill(ctx, '#d8b62f', x, y, 2, 6); fill(ctx, '#151515', x, y + 2, 2, 2); }   // survey stakes
    });
    SpriteBank.bld_oilrig = pc(64, 64, (ctx) => {
        const rnd = v13Rng(6262);
        fill(ctx, 'rgba(0,0,0,0.4)', 6, 8, 58, 56);
        fill(ctx, '#4c4f50', 2, 2, 60, 60); fill(ctx, '#5d6162', 2, 2, 60, 2); fill(ctx, '#353839', 2, 60, 60, 2);
        speckle(ctx, rnd, 120, ['#43464a', '#575b5c', '#3a3d3e'], 64, 64);
        ctx.globalAlpha = 0.7; blot(ctx, rnd, 46, 44, 7, '#14110e', 0.85); ctx.globalAlpha = 1;
        // storage tank + separator, manifold piping, the pumpjack skid (beam animated)
        ctx.fillStyle = '#2a2d2f'; ctx.beginPath(); ctx.arc(16, 17, 11, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#6b7378'; ctx.beginPath(); ctx.arc(15, 16, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#89939a'; ctx.beginPath(); ctx.arc(13, 14, 5, 0, Math.PI * 2); ctx.fill();
        fill(ctx, '#c0392b', 8, 16, 14, 2);
        fill(ctx, '#3d4a55', 34, 8, 8, 16); fill(ctx, '#556673', 34, 8, 8, 2);
        fill(ctx, '#4f5559', 22, 20, 12, 3); fill(ctx, '#4f5559', 38, 24, 3, 14); fill(ctx, '#7a4422', 30, 21, 2, 2);
        fill(ctx, '#3a3d3e', 8, 46, 50, 6); fill(ctx, '#55595a', 8, 46, 50, 1);
        ctx.strokeStyle = '#7d5a2a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(26, 47); ctx.lineTo(32, 32); ctx.lineTo(38, 47); ctx.stroke();
        fill(ctx, '#46494b', 12, 38, 12, 8); fill(ctx, '#5e6366', 12, 38, 12, 1);
        fill(ctx, '#5b4a30', 50, 42, 6, 8);
        fill(ctx, '#d8b62f', 4, 4, 6, 2); fill(ctx, '#151515', 10, 4, 6, 2); fill(ctx, '#d8b62f', 16, 4, 6, 2);
    });
}
