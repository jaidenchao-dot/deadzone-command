'use strict';
// V14 (world update): generated pixel art for the survivor / mercenary / rooftop / ruined-base update — broken wall
// sections per connection mask (`wall_ruin[m]`, `wall_ruin_t3[m]`), the generic ruin overlay for damaged structures
// and train cars (`ruinOverlay(w, h, seed)`, cached), starting-base decor (`BASE_DECOR_SPR`), survivor compound walls
// (`fwall_sandbag[m]`, `fwall_scrap[m]`) + firing platform, rooftop camp props, mercenary walls (the player's wall art
// with rust-red faction paint: `mwall_mask[m]`, `mwall_mask_t3[m]`), merc turret / barracks / house art and icons.
// Called from the game.js constructor right after initSpritesRail().

const BASE_DECOR_SPR = {};
const RUIN_OVERLAY_CACHE = new Map();

// tiny deterministic PRNG for art (never touches Math.random)
function worldArtRng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// Soot, cracks, holes and rust over a structure's footprint (w x h px). seed picks one of a few patterns.
function ruinOverlay(w, h, seed) {
    const key = w + 'x' + h + ':' + (seed & 3);
    let c = RUIN_OVERLAY_CACHE.get(key);
    if (c) return c;
    c = createPixelCanvas(w, h, (ctx) => {
        const R = worldArtRng(seed * 31 + w * 7 + h);
        // soot / scorch blotches
        for (let i = 0; i < Math.max(3, (w * h) / 260); i++) {
            const x = R() * w, y = R() * h, r = 3 + R() * Math.min(w, h) * 0.22;
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, 'rgba(12,10,8,0.62)'); g.addColorStop(1, 'rgba(12,10,8,0)');
            ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
        // rust streaks
        for (let i = 0; i < Math.max(2, w / 10); i++) {
            ctx.fillStyle = ['rgba(140,70,30,0.55)', 'rgba(110,52,24,0.5)', 'rgba(160,90,40,0.45)'][i % 3];
            const x = Math.floor(R() * w), y = Math.floor(R() * h);
            ctx.fillRect(x, y, 1 + Math.floor(R() * 2), 2 + Math.floor(R() * 5));
        }
        // cracks (jagged dark polylines)
        ctx.strokeStyle = 'rgba(8,8,8,0.85)'; ctx.lineWidth = 1;
        for (let i = 0; i < Math.max(2, Math.round(Math.min(w, h) / 12)); i++) {
            let x = R() * w, y = R() * h;
            ctx.beginPath(); ctx.moveTo(Math.floor(x) + 0.5, Math.floor(y) + 0.5);
            for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 10; y += (R() - 0.5) * 10; ctx.lineTo(Math.floor(x) + 0.5, Math.floor(y) + 0.5); }
            ctx.stroke();
        }
        // punched holes with exposed rebar
        for (let i = 0; i < Math.max(1, Math.round((w * h) / 1400)); i++) {
            const x = Math.floor(4 + R() * (w - 12)), y = Math.floor(4 + R() * (h - 12)), s = 3 + Math.floor(R() * 4);
            ctx.fillStyle = '#0d0f12'; ctx.fillRect(x, y, s, s - 1);
            ctx.fillStyle = '#8a5a3a'; ctx.fillRect(x - 1, y + 1, s + 2, 1);
        }
        // rubble chips
        for (let i = 0; i < Math.max(4, (w + h) / 6); i++) {
            ctx.fillStyle = ['#6e6a63', '#4f4b45', '#8b867c'][i % 3];
            ctx.fillRect(Math.floor(R() * w), Math.floor(R() * h), 1 + Math.floor(R() * 2), 1 + Math.floor(R() * 2));
        }
    });
    RUIN_OVERLAY_CACHE.set(key, c);
    return c;
}

// a broken version of a wall sprite: chunks knocked out of the top, cracks, rubble spilled beside it
function ruinWallFrom(src, seed) {
    return createPixelCanvas(32, 32, (ctx) => {
        const R = worldArtRng(seed + 101);
        // spilled rubble first (under the stub)
        for (let i = 0; i < 26; i++) {
            ctx.fillStyle = ['#5d5f60', '#7a7c7a', '#494b4c', '#8b8a84'][i % 4];
            const a = R() * Math.PI * 2, d = 6 + R() * 13;
            ctx.fillRect(Math.floor(16 + Math.cos(a) * d), Math.floor(16 + Math.sin(a) * d), 1 + Math.floor(R() * 3), 1 + Math.floor(R() * 2));
        }
        ctx.drawImage(src, 0, 0);
        // knock out jagged chunks (the wall is broken through in places)
        ctx.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 7; i++) {
            const x = 3 + R() * 26, y = 3 + R() * 26, r = 2.5 + R() * 4.5;
            ctx.beginPath();
            for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, rr = r * (0.6 + R() * 0.6); ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
            ctx.closePath(); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-atop';
        // soot over what is left
        for (let i = 0; i < 4; i++) { const x = R() * 32, y = R() * 32, r = 5 + R() * 7; const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(10,9,8,0.7)'); g.addColorStop(1, 'rgba(10,9,8,0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
        ctx.globalCompositeOperation = 'source-over';
        // bent rebar sticking out of the breaks
        ctx.strokeStyle = '#8a5a3a'; ctx.lineWidth = 1;
        for (let i = 0; i < 3; i++) { const x = 6 + R() * 20, y = 6 + R() * 20; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (R() - 0.5) * 8, y + (R() - 0.5) * 8); ctx.stroke(); }
        // loose blocks on top of the stub
        for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#9aa0a6' : '#6b7178'; ctx.fillRect(Math.floor(6 + R() * 20), Math.floor(6 + R() * 20), 2 + Math.floor(R() * 2), 2); }
    });
}

// recolour a wall sprite with a faction paint (mercenary walls: rust-red stripes + darker concrete)
function tintWallSprite(src, tint, stripe) {
    return createPixelCanvas(32, 32, (ctx) => {
        ctx.drawImage(src, 0, 0);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = tint; ctx.fillRect(0, 0, 32, 32);
        ctx.fillStyle = stripe;
        for (let k = -32; k < 64; k += 8) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + 3, 0); ctx.lineTo(k + 3 - 32, 32); ctx.lineTo(k - 32, 32); ctx.closePath(); ctx.fill(); }
        ctx.globalCompositeOperation = 'source-over';
    });
}

// survivor compound walls: sandbag rows or welded scrap panels, one piece per connection mask (N1 E2 S4 W8)
function fortWallPiece(m, kind, seed) {
    return createPixelCanvas(32, 32, (ctx) => {
        const R = worldArtRng(seed + m * 17 + (kind === 'scrap' ? 500 : 0));
        if (m === 0) m = 10;
        const T = 8;
        const runs = [];
        if (m & 1) runs.push([16 - T, 0, 2 * T, 16 + T, 'v']);
        if (m & 4) runs.push([16 - T, 16 - T, 2 * T, 16 + T, 'v']);
        if (m & 8) runs.push([0, 16 - T, 16 + T, 2 * T, 'h']);
        if (m & 2) runs.push([16 - T, 16 - T, 16 + T, 2 * T, 'h']);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        for (const [x, y, w, h] of runs) ctx.fillRect(x + 1, y + 2, w, h);
        if (kind === 'sandbag') {
            for (const [x, y, w, h, d] of runs) {
                const along = d === 'h' ? w : h, across = d === 'h' ? h : w;
                for (let row = 0; row < across; row += 5) for (let a = (row / 5) % 2 ? -4 : 0; a < along; a += 8) {
                    const bx = d === 'h' ? x + a : x + row, by = d === 'h' ? y + row : y + a;
                    const bw = d === 'h' ? 8 : 5, bh = d === 'h' ? 5 : 8;
                    ctx.fillStyle = '#4d4430'; ctx.fillRect(bx, by, bw, bh);
                    ctx.fillStyle = ['#a8936a', '#9c8760', '#b29d72'][Math.floor(R() * 3)]; ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
                    ctx.fillStyle = '#c4b088'; ctx.fillRect(bx + 2, by + 1, Math.max(1, bw - 5), 1);
                }
            }
        } else {
            for (const [x, y, w, h, d] of runs) {
                ctx.fillStyle = '#2a2d31'; ctx.fillRect(x, y, w, h);
                const n = d === 'h' ? Math.ceil(w / 7) : Math.ceil(h / 7);
                for (let i = 0; i < n; i++) {
                    const cols = ['#5b6670', '#6e5a45', '#4f6a5a', '#7a6f60', '#5d4f6a'];
                    ctx.fillStyle = cols[Math.floor(R() * cols.length)];
                    if (d === 'h') ctx.fillRect(x + i * 7, y + 1, 6, h - 2); else ctx.fillRect(x + 1, y + i * 7, w - 2, 6);
                    ctx.fillStyle = 'rgba(255,255,255,0.12)';
                    if (d === 'h') ctx.fillRect(x + i * 7, y + 1, 6, 1); else ctx.fillRect(x + 1, y + i * 7, w - 2, 1);
                    ctx.fillStyle = '#9b4a24';
                    ctx.fillRect(d === 'h' ? x + i * 7 + 2 : x + 3 + Math.floor(R() * (w - 6)), d === 'h' ? y + 3 + Math.floor(R() * (h - 6)) : y + i * 7 + 2, 1, 1);
                }
                // weld seams / rivets
                ctx.fillStyle = '#c9d1d9';
                for (let k = 2; k < (d === 'h' ? w : h); k += 7) ctx.fillRect(d === 'h' ? x + k : x + 2, d === 'h' ? y + 2 : y + k, 1, 1);
            }
        }
        if (!(m === 5 || m === 10)) {   // corner post
            ctx.fillStyle = '#3b2a18'; ctx.fillRect(11, 11, 10, 10);
            ctx.fillStyle = kind === 'sandbag' ? '#8a7650' : '#5b6670'; ctx.fillRect(12, 12, 8, 8);
            ctx.fillStyle = '#d29922'; ctx.fillRect(15, 15, 2, 2);
        }
    });
}

function initSpritesWorld() {
    // ---- broken walls (player wall art, broken) ------------------------------------------------------------------
    SpriteBank.wall_ruin = []; SpriteBank.wall_ruin_t3 = [];
    for (let m = 0; m < 16; m++) {
        SpriteBank.wall_ruin[m] = ruinWallFrom(SpriteBank.wall_mask[m] || SpriteBank.wall_lone_h, m);
        SpriteBank.wall_ruin_t3[m] = ruinWallFrom((SpriteBank.wall_mask_t3 && SpriteBank.wall_mask_t3[m]) || SpriteBank.wall_mask[m] || SpriteBank.wall_lone_h, m + 40);
    }
    SpriteBank.wall_ruin_lone_h = ruinWallFrom(SpriteBank.wall_lone_h, 77);
    SpriteBank.wall_ruin_lone_v = ruinWallFrom(SpriteBank.wall_lone_v, 78);

    // ---- mercenary walls: the same fortification art, rust-red faction paint ---------------------------------
    SpriteBank.mwall_mask = []; SpriteBank.mwall_mask_t3 = [];
    for (let m = 0; m < 16; m++) {
        SpriteBank.mwall_mask[m] = tintWallSprite(SpriteBank.wall_mask[m] || SpriteBank.wall_lone_h, 'rgba(90,24,18,0.28)', 'rgba(150,40,30,0.22)');
        SpriteBank.mwall_mask_t3[m] = tintWallSprite((SpriteBank.wall_mask_t3 && SpriteBank.wall_mask_t3[m]) || SpriteBank.wall_mask[m] || SpriteBank.wall_lone_h, 'rgba(90,24,18,0.3)', 'rgba(150,40,30,0.24)');
    }
    SpriteBank.mwall_lone_v = tintWallSprite(SpriteBank.wall_lone_v, 'rgba(90,24,18,0.28)', 'rgba(150,40,30,0.22)');
    SpriteBank.mwall_lone_v_t3 = tintWallSprite(SpriteBank.wall_lone_v_t3 || SpriteBank.wall_lone_v, 'rgba(90,24,18,0.3)', 'rgba(150,40,30,0.24)');

    // ---- survivor compound walls & firing platform -------------------------------------------------------------
    SpriteBank.fwall_sandbag = []; SpriteBank.fwall_scrap = [];
    for (let m = 0; m < 16; m++) { SpriteBank.fwall_sandbag[m] = fortWallPiece(m, 'sandbag', 3); SpriteBank.fwall_scrap[m] = fortWallPiece(m, 'scrap', 9); }
    SpriteBank.fwall_sandbag_v = fortWallPiece(5, 'sandbag', 3); SpriteBank.fwall_scrap_v = fortWallPiece(5, 'scrap', 9);
    SpriteBank.fort_platform = createPixelCanvas(32, 32, (ctx) => {
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(4, 6, 26, 25);
        ctx.fillStyle = '#3b2a18'; ctx.fillRect(3, 3, 26, 26);
        for (let y = 4; y < 28; y += 4) { ctx.fillStyle = (y / 4) % 2 ? '#7a5a36' : '#6b4e2e'; ctx.fillRect(4, y, 24, 3); }
        ctx.fillStyle = '#2b1d10'; ctx.fillRect(3, 3, 3, 3); ctx.fillRect(26, 3, 3, 3); ctx.fillRect(3, 26, 3, 3); ctx.fillRect(26, 26, 3, 3);
        ctx.fillStyle = '#a8936a'; ctx.fillRect(4, 4, 24, 2); ctx.fillRect(4, 4, 2, 10);   // sandbag lip
        ctx.fillStyle = '#c9d1d9'; ctx.fillRect(24, 22, 1, 5); ctx.fillRect(27, 22, 1, 5); for (let y = 23; y < 27; y += 2) ctx.fillRect(24, y, 4, 1);   // ladder
    });

    // ---- rooftop camp props (drawn at the roof's offset) ------------------------------------------------------
    SpriteBank.roof_tarp = createPixelCanvas(26, 20, (ctx) => {
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(3, 5, 23, 15);
        ctx.fillStyle = '#1f4f7a'; ctx.beginPath(); ctx.moveTo(1, 16); ctx.lineTo(13, 2); ctx.lineTo(25, 16); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2f6ea6'; ctx.beginPath(); ctx.moveTo(13, 2); ctx.lineTo(25, 16); ctx.lineTo(13, 16); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#123150'; ctx.fillRect(11, 10, 4, 6);
        ctx.fillStyle = '#8b949e'; ctx.fillRect(13, 1, 1, 2);
    });
    SpriteBank.roof_sos = createPixelCanvas(30, 12, (ctx) => {
        ctx.fillStyle = '#e6edf3';
        const L = [[0, 0, 7, 2], [0, 0, 2, 6], [0, 5, 7, 2], [5, 5, 2, 7], [0, 10, 7, 2],   // S
            [11, 0, 7, 2], [11, 0, 2, 12], [16, 0, 2, 12], [11, 10, 7, 2],                // O
            [22, 0, 7, 2], [22, 0, 2, 6], [22, 5, 7, 2], [27, 5, 2, 7], [22, 10, 7, 2]];  // S
        for (const [x, y, w, h] of L) ctx.fillRect(x, y, w, h);
    });
    SpriteBank.roof_supplies = createPixelCanvas(16, 14, (ctx) => {
        ctx.fillStyle = '#5a4128'; ctx.fillRect(0, 4, 9, 9); ctx.fillStyle = '#7a5a36'; ctx.fillRect(1, 5, 7, 7); ctx.fillStyle = '#3b2a18'; ctx.fillRect(1, 8, 7, 1);
        ctx.fillStyle = '#2d5a2d'; ctx.fillRect(9, 0, 6, 8); ctx.fillStyle = '#3f7a3f'; ctx.fillRect(10, 1, 4, 6);
        ctx.fillStyle = '#3c6fb6'; ctx.fillRect(10, 9, 5, 5); ctx.fillStyle = '#9ecbff'; ctx.fillRect(11, 10, 1, 3);
    });

    // ---- ruined starting-base decor ---------------------------------------------------------------------------
    const D = BASE_DECOR_SPR;
    D.rubble = createPixelCanvas(32, 32, (ctx) => {
        const R = worldArtRng(11);
        for (let i = 0; i < 70; i++) { const a = R() * Math.PI * 2, d = R() * 13; ctx.fillStyle = ['#5d5f60', '#7a7c7a', '#494b4c', '#8b8a84', '#6e5a45'][i % 5]; ctx.fillRect(Math.floor(16 + Math.cos(a) * d), Math.floor(16 + Math.sin(a) * d * 0.8), 1 + Math.floor(R() * 3), 1 + Math.floor(R() * 3)); }
        ctx.strokeStyle = '#8a5a3a'; ctx.beginPath(); ctx.moveTo(9, 18); ctx.lineTo(15, 12); ctx.moveTo(19, 20); ctx.lineTo(25, 17); ctx.stroke();
    });
    D.scorch = createPixelCanvas(48, 48, (ctx) => {
        const g = ctx.createRadialGradient(24, 24, 2, 24, 24, 23);
        g.addColorStop(0, 'rgba(8,7,6,0.62)'); g.addColorStop(0.6, 'rgba(20,16,12,0.35)'); g.addColorStop(1, 'rgba(20,16,12,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 48, 48);
        const R = worldArtRng(5); ctx.fillStyle = 'rgba(0,0,0,0.5)';
        for (let i = 0; i < 18; i++) { const a = R() * Math.PI * 2, d = 10 + R() * 12; ctx.fillRect(Math.floor(24 + Math.cos(a) * d), Math.floor(24 + Math.sin(a) * d), 2, 1); }
    });
    D.oil = createPixelCanvas(32, 24, (ctx) => {
        ctx.fillStyle = 'rgba(10,10,14,0.55)'; ctx.beginPath(); ctx.ellipse(16, 12, 13, 8, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(60,70,110,0.25)'; ctx.beginPath(); ctx.ellipse(13, 10, 5, 2, 0.3, 0, Math.PI * 2); ctx.fill();
    });
    D.sandbags = createPixelCanvas(48, 40, (ctx) => {   // an old, half-collapsed sandbag gun pit
        const R = worldArtRng(21);
        for (let a = 0.2; a < Math.PI * 1.7; a += 0.32) {
            const x = 24 + Math.cos(a) * 16, y = 20 + Math.sin(a) * 13;
            if (R() < 0.18) continue;
            ctx.fillStyle = '#4d4430'; ctx.fillRect(Math.floor(x) - 4, Math.floor(y) - 3, 8, 6);
            ctx.fillStyle = ['#a8936a', '#9c8760', '#8a7650'][Math.floor(R() * 3)]; ctx.fillRect(Math.floor(x) - 3, Math.floor(y) - 2, 6, 4);
        }
        ctx.fillStyle = '#7a6a48'; for (let i = 0; i < 4; i++) ctx.fillRect(30 + i * 3, 30 + (i % 2), 4, 3);   // spilled bags
        ctx.fillStyle = '#3b2a18'; ctx.fillRect(20, 17, 9, 2);   // empty ammo box
    });
    D.crates = createPixelCanvas(32, 28, (ctx) => {
        const box = (x, y, w, h, c) => { ctx.fillStyle = '#2b1d10'; ctx.fillRect(x, y, w, h); ctx.fillStyle = c; ctx.fillRect(x + 1, y + 1, w - 2, h - 2); ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 1, y + Math.floor(h / 2), w - 2, 1); };
        box(2, 10, 12, 12, '#5d6b3a'); box(13, 6, 14, 14, '#4f5d33'); box(9, 17, 10, 9, '#6b5a36');
        ctx.fillStyle = '#e6edf3'; ctx.fillRect(17, 11, 6, 1);   // stencil
        ctx.fillStyle = '#5a1e1e'; ctx.fillRect(4, 13, 3, 3);   // opened, looted
    });
    D.truck = createPixelCanvas(56, 30, (ctx) => {   // burnt-out military truck shell, facing +X
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(4, 6, 50, 22);
        ctx.fillStyle = '#1b1a18'; ctx.fillRect(2, 4, 50, 21);
        ctx.fillStyle = '#2e2c28'; ctx.fillRect(4, 6, 32, 17);    // cargo bed frame
        ctx.fillStyle = '#141311'; for (let x = 7; x < 34; x += 5) ctx.fillRect(x, 6, 1, 17);   // burnt ribs
        ctx.fillStyle = '#3a342c'; ctx.fillRect(37, 6, 13, 17);   // cab
        ctx.fillStyle = '#0d0c0b'; ctx.fillRect(42, 8, 6, 13);    // empty windscreen
        ctx.fillStyle = '#6e3b1f'; ctx.fillRect(38, 7, 3, 2); ctx.fillRect(12, 20, 5, 2); ctx.fillRect(26, 8, 4, 2);   // rust
        ctx.fillStyle = '#0a0a0a'; ctx.fillRect(6, 2, 7, 4); ctx.fillRect(40, 2, 7, 4); ctx.fillRect(6, 24, 7, 4); ctx.fillRect(40, 24, 7, 4);   // tyre rims (burnt)
    });
    D.tent = createPixelCanvas(44, 34, (ctx) => {   // collapsed command tent
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(4, 6, 38, 26);
        ctx.fillStyle = '#4a5233'; ctx.beginPath(); ctx.moveTo(2, 28); ctx.lineTo(8, 6); ctx.lineTo(30, 4); ctx.lineTo(42, 22); ctx.lineTo(30, 31); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#5d6640'; ctx.beginPath(); ctx.moveTo(8, 6); ctx.lineTo(30, 4); ctx.lineTo(24, 20); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#2b2f1d'; ctx.beginPath(); ctx.moveTo(8, 6); ctx.lineTo(24, 20); ctx.lineTo(30, 31); ctx.moveTo(24, 20); ctx.lineTo(42, 22); ctx.stroke();
        ctx.fillStyle = '#16140f'; ctx.fillRect(15, 18, 6, 4);   // burn hole
        ctx.fillStyle = '#8b949e'; ctx.fillRect(36, 10, 1, 9);   // bent pole
    });
    D.tower = createPixelCanvas(56, 26, (ctx) => {   // toppled watchtower frame
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(3, 6, 52, 18);
        ctx.strokeStyle = '#5a4128'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(2, 6); ctx.lineTo(40, 9); ctx.moveTo(2, 20); ctx.lineTo(40, 17); ctx.stroke();
        ctx.lineWidth = 1; ctx.strokeStyle = '#3b2a18';
        for (let x = 6; x < 40; x += 8) { ctx.beginPath(); ctx.moveTo(x, 7); ctx.lineTo(x + 8, 19); ctx.moveTo(x + 8, 8); ctx.lineTo(x, 19); ctx.stroke(); }
        ctx.fillStyle = '#4d3a24'; ctx.fillRect(40, 4, 14, 18); ctx.fillStyle = '#6b4e2e'; ctx.fillRect(42, 6, 10, 14);
        ctx.fillStyle = '#16140f'; ctx.fillRect(45, 9, 4, 3);
    });
    D.barrels = createPixelCanvas(24, 22, (ctx) => {
        const b = (x, y, c) => { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x - 3, y, 6, 1); };
        b(6, 8, '#6e3b1f'); b(15, 6, '#3f5a2a'); b(11, 15, '#7a2e22');
        ctx.fillStyle = '#1b1a18'; ctx.fillRect(16, 14, 7, 5);   // one on its side
    });
    D.wire = createPixelCanvas(36, 12, (ctx) => {
        ctx.strokeStyle = '#8b949e'; ctx.lineWidth = 1;
        for (let x = 2; x < 34; x += 4) { ctx.beginPath(); ctx.arc(x, 6, 4, 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = '#5a4128'; ctx.fillRect(0, 3, 2, 7); ctx.fillRect(34, 3, 2, 7);
    });
    D.crater = createPixelCanvas(40, 34, (ctx) => {
        ctx.fillStyle = 'rgba(40,32,24,0.6)'; ctx.beginPath(); ctx.ellipse(20, 17, 18, 15, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(14,11,8,0.7)'; ctx.beginPath(); ctx.ellipse(20, 18, 11, 9, 0, 0, Math.PI * 2); ctx.fill();
        const R = worldArtRng(8); ctx.fillStyle = '#6e5a45';
        for (let i = 0; i < 24; i++) { const a = R() * Math.PI * 2; ctx.fillRect(Math.floor(20 + Math.cos(a) * (15 + R() * 4)), Math.floor(17 + Math.sin(a) * (12 + R() * 4)), 2, 1); }
    });
    D.track_scrap = createPixelCanvas(32, 20, (ctx) => {   // loose rails and sleepers pulled off the line
        ctx.fillStyle = '#5a4128'; ctx.fillRect(3, 4, 18, 3); ctx.fillRect(8, 12, 17, 3);
        ctx.fillStyle = '#9aa4ad'; ctx.save(); ctx.translate(16, 10); ctx.rotate(0.35); ctx.fillRect(-14, -1, 28, 2); ctx.restore();
        ctx.fillStyle = '#6e3b1f'; ctx.fillRect(20, 6, 3, 1);
    });

    // ---- mercenary settlement structures ----------------------------------------------------------------------
    SpriteBank.mstruct_mturret = createPixelCanvas(32, 32, (ctx) => {   // sandbagged gun pit (the gun is procedural)
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(17, 18, 14, 0, Math.PI * 2); ctx.fill();
        for (let a = 0; a < Math.PI * 2; a += 0.45) { ctx.fillStyle = '#4d4430'; ctx.fillRect(Math.floor(16 + Math.cos(a) * 12) - 3, Math.floor(16 + Math.sin(a) * 12) - 2, 6, 5); ctx.fillStyle = '#7a6a48'; ctx.fillRect(Math.floor(16 + Math.cos(a) * 12) - 2, Math.floor(16 + Math.sin(a) * 12) - 1, 4, 3); }
        ctx.fillStyle = '#2a2d31'; ctx.beginPath(); ctx.arc(16, 16, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#7a1f1a'; ctx.fillRect(13, 13, 6, 6);
    });
    SpriteBank.mstruct_mbarracks = createPixelCanvas(64, 64, (ctx) => {   // corrugated barracks / recruiting hall
        ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(6, 10, 56, 52);
        ctx.fillStyle = '#2a2622'; ctx.fillRect(4, 6, 56, 52);
        for (let x = 6; x < 58; x += 4) { ctx.fillStyle = (x / 4) % 2 ? '#5a5048' : '#4c443d'; ctx.fillRect(x, 8, 3, 48); }
        ctx.fillStyle = '#7a1f1a'; ctx.fillRect(4, 28, 56, 6);   // red faction band
        ctx.fillStyle = '#c9d1d9'; ctx.fillRect(26, 29, 12, 4);   // stencil
        ctx.fillStyle = '#161310'; ctx.fillRect(26, 48, 12, 10);   // door
        ctx.fillStyle = '#6e3b1f'; ctx.fillRect(10, 12, 3, 4); ctx.fillRect(48, 40, 4, 3);
        ctx.fillStyle = '#d29922'; ctx.fillRect(8, 50, 3, 3); ctx.fillRect(53, 50, 3, 3);   // lamps
    });
    SpriteBank.mstruct_mhouse = createPixelCanvas(64, 64, (ctx) => {   // fortified community house (patched roof)
        ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(8, 10, 52, 50);
        ctx.fillStyle = '#3a2b22'; ctx.fillRect(6, 6, 52, 50);
        ctx.fillStyle = '#6b4a3a'; ctx.fillRect(8, 8, 48, 22); ctx.fillStyle = '#5d3f31'; ctx.fillRect(8, 30, 48, 24);
        ctx.fillStyle = '#4f6a5a'; ctx.fillRect(14, 12, 12, 10); ctx.fillStyle = '#5b6670'; ctx.fillRect(36, 36, 14, 10);   // patches
        ctx.fillStyle = '#2a2d31'; ctx.fillRect(44, 12, 6, 6);   // chimney
        ctx.fillStyle = '#a8936a'; ctx.fillRect(6, 52, 52, 4);   // sandbag skirt
        ctx.fillStyle = '#7a1f1a'; ctx.fillRect(28, 8, 4, 46);
    });

    // V14 (prisoners): chain-link prisoner pen (closed / opened) — 64x64, interior left open so the captives show
    const penArt = (open) => createPixelCanvas(64, 64, (ctx) => {
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(6, 8, 56, 54);
        ctx.fillStyle = '#4a4236'; ctx.fillRect(4, 4, 56, 56);       // packed dirt floor
        for (let i = 0; i < 26; i++) { ctx.fillStyle = i % 2 ? '#3d362c' : '#574d3f'; ctx.fillRect(6 + (i * 13) % 52, 6 + (i * 7) % 52, 2, 1); }
        ctx.fillStyle = '#8a7d5a'; ctx.fillRect(8, 46, 10, 6); ctx.fillStyle = '#6b5f42'; ctx.fillRect(8, 46, 10, 1);   // a bedroll
        ctx.fillStyle = '#2f5d7a'; ctx.fillRect(48, 10, 6, 7);                              // water barrel
        const post = (x, y) => { ctx.fillStyle = '#2a2d31'; ctx.fillRect(x - 1, y - 1, 3, 3); ctx.fillStyle = '#8b949e'; ctx.fillRect(x, y - 1, 1, 1); };
        ctx.fillStyle = 'rgba(170,180,190,0.55)';
        for (let x = 4; x < 60; x += 3) { ctx.fillRect(x, 4, 1, 2); ctx.fillRect(x + 1, 58, 1, 2); }   // chain-link (top / bottom)
        for (let y = 4; y < 60; y += 3) { ctx.fillRect(4, y, 2, 1); ctx.fillRect(58, y + 1, 2, 1); }   // (sides)
        ctx.fillStyle = '#9aa3ad'; ctx.fillRect(4, 4, 56, 1); ctx.fillRect(4, 59, 56, 1); ctx.fillRect(4, 4, 1, 56); ctx.fillRect(59, 4, 1, 56);
        // barbed wire coils on top
        for (let x = 6; x < 58; x += 6) { ctx.fillStyle = '#c9d1d9'; ctx.fillRect(x, 2, 2, 1); ctx.fillRect(x + 2, 3, 1, 1); }
        [[4, 4], [59, 4], [4, 59], [59, 59], [31, 4], [31, 59]].forEach(([x, y]) => post(x, y));
        // gate on the bottom side (red padlock when closed)
        ctx.fillStyle = '#1b1f24'; ctx.fillRect(24, 57, 16, 4);
        if (open) { ctx.fillStyle = '#9aa3ad'; ctx.fillRect(40, 44, 1, 15); ctx.fillStyle = 'rgba(170,180,190,0.55)'; for (let y = 45; y < 59; y += 3) ctx.fillRect(41, y, 2, 1); }
        else { ctx.fillStyle = '#9aa3ad'; for (let x = 25; x < 40; x += 3) ctx.fillRect(x, 58, 1, 2); ctx.fillStyle = '#da3633'; ctx.fillRect(31, 56, 3, 3); ctx.fillStyle = '#ffd166'; ctx.fillRect(32, 57, 1, 1); }
    });
    SpriteBank.mstruct_mpen = penArt(false);
    SpriteBank.mstruct_mpen_open = penArt(true);

    // ---- UI icons -------------------------------------------------------------------------------------------
    if (typeof UI_ICON_DEFS !== 'undefined') {
        UI_ICON_DEFS.roof_up = { cat: 'control', draw(P) {
            P.r(2, 9, 12, 6, '#6e7681'); P.r(3, 7, 10, 2, '#8b949e');
            P.r(9, 2, 1, 8, '#d0d7de'); P.r(12, 2, 1, 8, '#d0d7de'); for (let y = 3; y < 10; y += 2) P.r(9, y, 4, 1, '#d0d7de');
            P.r(3, 2, 3, 3, '#f2cc60'); P.r(4, 1, 1, 1, '#f2cc60');
        } };
        UI_ICON_DEFS.roof_down = { cat: 'control', draw(P) {
            P.r(2, 2, 12, 5, '#6e7681'); P.r(3, 7, 10, 2, '#8b949e');
            P.r(9, 6, 1, 8, '#d0d7de'); P.r(12, 6, 1, 8, '#d0d7de'); for (let y = 7; y < 14; y += 2) P.r(9, y, 4, 1, '#d0d7de');
            P.r(3, 11, 3, 3, '#f2cc60'); P.r(4, 14, 1, 1, '#f2cc60');
        } };
        UI_ICON_DEFS.restore = { cat: 'build', draw(P) {
            P.r(2, 9, 12, 5, '#6e7681'); P.r(3, 10, 2, 2, '#30363d'); P.r(9, 11, 3, 2, '#30363d');
            P.r(7, 2, 2, 7, '#f2cc60'); P.r(5, 2, 6, 2, '#d29922'); P.r(11, 5, 3, 1, '#3fb950'); P.r(12, 4, 1, 3, '#3fb950');
        } };
    }
}
