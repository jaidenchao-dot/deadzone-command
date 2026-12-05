// ============================================================================
// V11.7 — PLAYER BUILDING ART PASS + TURRET SPECIALIZATION MOUNTS
// ----------------------------------------------------------------------------
// Runs once right after initSpritesHD(). Every player-built structure keeps its SpriteBank key, canvas size,
// orientation and layout (so footprints, hitboxes, selection, blueprints, rotation and the idle-animation anchor points
// in building-idle.js are unchanged); this pass only paints ON TOP of the Update-10.1 art:
//   • a shared polish: soft top-left key light and bottom-right ambient occlusion clipped to the drawn pixels, edge
//     wear and grime flecks (seeded, identical every start-up),
//   • per-building structural details — rivets & bolted plates, rust streaks under vents, door frames & handles,
//     antenna masts, cable runs, gutters, roof hatches, ladders, tie-downs, camouflage-net patches, stencils.
// Walls and gates are NOT touched (their tier-3 armoured sprites must stay distinct). The four turret specialization
// mounts (bld_turret_normal / _minigun / _sniper / _laser) are new 32x32 keys drawn from the polished base mount.
// ============================================================================
function initSpritesV117() {
    const { r, c, dk, lt, plate, seeded, fleck } = HD;

    // ---- shared helpers ---------------------------------------------------------------------------------------
    const rivets = (ctx, x, y, n, step, horiz = true, col = '#8b949e') => { ctx.fillStyle = col; for (let i = 0; i < n; i++) ctx.fillRect(horiz ? x + i * step : x, horiz ? y : y + i * step, 1, 1); };
    const rust = (ctx, x, y, len, rnd) => { for (let i = 0; i < len; i++) { ctx.fillStyle = i < 2 ? 'rgba(122,74,38,0.75)' : `rgba(122,74,38,${0.55 - i * 0.07})`; ctx.fillRect(x + (rnd() < 0.2 ? 1 : 0), y + i, 1, 1); } };
    const mast = (ctx, x, y, h) => { r(ctx, x, y, 1, h, '#8b949e'); r(ctx, x - 2, y + 2, 5, 1, '#6e7681'); r(ctx, x - 1, y + 5, 3, 1, '#6e7681'); r(ctx, x, y - 1, 1, 1, '#f85149'); r(ctx, x - 1, y + h, 3, 2, '#30363d'); };
    const camoNet = (ctx, x, y, w, h, rnd) => {
        ctx.fillStyle = 'rgba(58,74,46,0.55)'; ctx.fillRect(x, y, w, h);
        for (let i = 0; i < w * h / 6; i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(84,104,62,0.8)' : 'rgba(40,52,34,0.8)'; ctx.fillRect(x + Math.floor(rnd() * w), y + Math.floor(rnd() * h), 2, 1); }
        ctx.fillStyle = 'rgba(20,26,18,0.5)'; for (let i = 0; i < w; i += 3) ctx.fillRect(x + i, y, 1, h);
    };
    const doorFrame = (ctx, x, y, w, h) => { r(ctx, x - 1, y - 1, w + 2, 1, '#6e7681'); r(ctx, x - 1, y, 1, h, '#4a525c'); r(ctx, x + w, y, 1, h, '#4a525c'); };
    const ladder = (ctx, x, y, h) => { r(ctx, x, y, 1, h, '#8b949e'); r(ctx, x + 3, y, 1, h, '#8b949e'); ctx.fillStyle = '#6e7681'; for (let i = 1; i < h; i += 2) ctx.fillRect(x + 1, y + i, 2, 1); };
    const stencil = (ctx, x, y, col = 'rgba(230,237,243,0.55)') => { ctx.fillStyle = col; ctx.fillRect(x, y, 1, 3); ctx.fillRect(x + 2, y, 1, 3); ctx.fillRect(x + 4, y, 2, 1); ctx.fillRect(x + 4, y + 2, 2, 1); ctx.fillRect(x + 7, y, 1, 3); ctx.fillRect(x + 8, y + 1, 1, 1); };

    // shared polish: light & occlusion only where the sprite already has pixels (source-atop), then wear flecks
    const polish = (key, seed, detail) => {
        const src = SpriteBank[key];
        if (!src) return;
        const w = src.width, h = src.height;
        SpriteBank[key] = createPixelCanvas(w, h, (ctx) => {
            ctx.drawImage(src, 0, 0);
            const rnd = seeded(seed);
            ctx.save();
            ctx.globalCompositeOperation = 'source-atop';
            const g = ctx.createLinearGradient(0, 0, w, h);
            g.addColorStop(0, 'rgba(255,240,214,0.10)'); g.addColorStop(0.45, 'rgba(255,240,214,0)');
            g.addColorStop(0.6, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.16)');
            ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
            fleck(ctx, 2, 2, w - 4, h - 4, 'rgba(10,12,14,0.35)', Math.round(w * h / 90), rnd);      // grime
            fleck(ctx, 2, 2, w - 4, h - 4, 'rgba(230,226,210,0.18)', Math.round(w * h / 160), rnd);   // scuffs / dust
            ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(0, h - 2, w, 2); ctx.fillRect(w - 2, 0, 2, h);   // ground-contact edge
            ctx.restore();
            if (detail) detail(ctx, rnd, w, h);
        });
    };

    // ---- Command Center HQ (96) ------------------------------------------------------------------------------
    polish('bld_hq', 201, (ctx, rnd) => {
        mast(ctx, 80, 22, 14); mast(ctx, 58, 20, 10);                                                       // antenna farm beside the dish
        ctx.strokeStyle = 'rgba(22,27,34,0.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(68.5, 44); ctx.lineTo(68.5, 52); ctx.lineTo(60.5, 58); ctx.stroke();   // cable run to the ops wing
        plate(ctx, 32, 13, 8, 5, '#4a5a6c', 0.2); r(ctx, 34, 14, 4, 1, '#1c2128');                          // roof hatch
        rivets(ctx, 14, 17, 17, 4); rivets(ctx, 14, 54, 17, 4);                                                // bolted roof edge
        rust(ctx, 19, 52, 4, rnd); rust(ctx, 36, 52, 3, rnd);                                                  // streaks below the vents
        ctx.fillStyle = '#1c2128'; for (let x = 24; x < 72; x += 8) { ctx.fillRect(x + 2, 66, 1, 3); ctx.fillRect(x, 67, 4, 1); }   // window mullions
        doorFrame(ctx, 40, 72, 16, 10); r(ctx, 45, 77, 1, 2, '#d29922'); r(ctx, 50, 77, 1, 2, '#d29922');   // door frame & handles
        r(ctx, 20, 76, 6, 4, '#30363d'); r(ctx, 21, 77, 4, 2, '#3fb950');                                    // access keypad
        stencil(ctx, 62, 76);
        camoNet(ctx, 70, 64, 10, 8, rnd);
    });
    // ---- Resource Collector (64) -----------------------------------------------------------------------------
    polish('bld_collector', 202, (ctx, rnd) => {
        rivets(ctx, 11, 21, 4, 4); rivets(ctx, 11, 48, 4, 4);                                                // tank bands
        r(ctx, 10, 31, 16, 1, '#174ea6'); r(ctx, 10, 40, 16, 1, '#174ea6');
        rust(ctx, 23, 34, 5, rnd); rust(ctx, 14, 44, 4, rnd);
        r(ctx, 44, 14, 4, 4, '#30363d'); c(ctx, 46, 16, 1.5, '#8b949e'); r(ctx, 46, 14, 1, 4, '#161b22');    // valve wheel (animated)
        ladder(ctx, 5, 20, 26);
        rivets(ctx, 33, 43, 5, 4, true, '#6e7681');
        r(ctx, 54, 18, 4, 6, '#30363d'); r(ctx, 55, 16, 2, 3, '#6e7681');                                    // exhaust stack (steam)
    });
    // ---- Infantry Barracks (64) ------------------------------------------------------------------------------
    polish('bld_barracks', 203, (ctx, rnd) => {
        r(ctx, 7, 45, 50, 1, '#2a3829'); r(ctx, 7, 46, 50, 1, '#6e7681');                                    // gutter
        rust(ctx, 20, 14, 4, rnd); rust(ctx, 42, 30, 4, rnd); rust(ctx, 12, 36, 3, rnd);
        ctx.fillStyle = 'rgba(122,74,38,0.4)'; ctx.fillRect(36, 14, 5, 3); ctx.fillRect(16, 38, 4, 2);        // rusted sheets
        ctx.fillStyle = '#1c2128'; for (let x = 12; x < 52; x += 8) { ctx.fillRect(x + 2, 34, 1, 3); }        // window frames
        doorFrame(ctx, 22, 46, 20, 12); r(ctx, 29, 51, 1, 2, '#8b949e'); r(ctx, 34, 51, 1, 2, '#8b949e');
        mast(ctx, 50, 8, 8);
        r(ctx, 24, 28, 8, 4, '#30363d'); r(ctx, 25, 29, 6, 2, '#484f58');                                    // roof AC box
    });
    // ---- Battalion Command HQ (96) ---------------------------------------------------------------------------
    polish('bld_battalionhq', 204, (ctx, rnd) => {
        mast(ctx, 36, 18, 14); mast(ctx, 60, 18, 14);
        rivets(ctx, 14, 16, 17, 4); rivets(ctx, 14, 50, 17, 4);
        camoNet(ctx, 14, 28, 12, 10, rnd); camoNet(ctx, 70, 28, 12, 10, rnd);
        rust(ctx, 20, 48, 3, rnd); rust(ctx, 72, 48, 3, rnd);
        ctx.fillStyle = '#1c2128'; for (let x = 26; x < 70; x += 8) ctx.fillRect(x + 2, 66, 1, 3);
        doorFrame(ctx, 40, 72, 16, 10); r(ctx, 45, 77, 1, 2, '#d29922'); r(ctx, 50, 77, 1, 2, '#d29922');
        stencil(ctx, 24, 76);
    });
    // ---- Motor Pool (96) -------------------------------------------------------------------------------------
    polish('bld_motorpool', 205, (ctx, rnd) => {
        for (const bx of [14, 52]) {                                                                          // overhead gantry crane per bay
            r(ctx, bx + 1, 57, 28, 2, '#d29922'); r(ctx, bx + 1, 57, 28, 1, '#f2cc60');
            r(ctx, bx + 13, 59, 3, 2, '#30363d'); r(ctx, bx + 14, 61, 1, 2, '#8b949e');
            r(ctx, bx + 1, 66, 2, 12, '#3a414a'); ctx.fillStyle = '#8b949e'; for (let y = 67; y < 77; y += 3) ctx.fillRect(bx + 1, y, 2, 1);   // tool rack
        }
        rivets(ctx, 10, 13, 19, 4); rivets(ctx, 10, 45, 19, 4);
        rust(ctx, 46, 38, 4, rnd); rust(ctx, 15, 42, 3, rnd);
        r(ctx, 80, 30, 6, 10, '#30363d'); r(ctx, 81, 28, 4, 3, '#6e7681');                                   // exhaust stack (smoke)
        r(ctx, 20, 30, 12, 8, '#30363d'); r(ctx, 21, 31, 10, 6, '#4a525c'); r(ctx, 22, 33, 4, 2, '#1c2128'); // fan housing (animated)
    });
    // ---- Armory & Tech Lab (64) ------------------------------------------------------------------------------
    polish('bld_armory', 206, (ctx, rnd) => {
        for (const [x, y] of [[7, 7], [53, 7], [7, 33], [53, 33]]) { r(ctx, x, y, 4, 4, '#4a5a6c'); r(ctx, x + 1, y + 1, 1, 1, '#c9d1d9'); }   // corner armour plates
        rivets(ctx, 14, 41, 10, 4, true, '#c9d1d9');                                                         // vault door rivets
        rust(ctx, 12, 32, 3, rnd); rust(ctx, 48, 32, 3, rnd);
        r(ctx, 52, 38, 3, 2, '#161b22'); r(ctx, 54, 38, 1, 1, '#f85149');                                    // security camera
        stencil(ctx, 22, 34, 'rgba(242,204,96,0.6)');
        mast(ctx, 44, 10, 6);
    });
    // ---- Howitzer battery (64) -------------------------------------------------------------------------------
    polish('bld_artillery', 207, (ctx, rnd) => {
        camoNet(ctx, 6, 28, 6, 10, rnd); camoNet(ctx, 52, 24, 6, 10, rnd);
        r(ctx, 12, 40, 8, 5, '#3b4433'); r(ctx, 13, 41, 6, 3, '#4a5740'); r(ctx, 14, 42, 4, 1, '#d29922');   // ammo box
        rivets(ctx, 45, 18, 3, 3, true, '#c9d1d9');
    });
    // ---- Missile Silo (64) -----------------------------------------------------------------------------------
    polish('bld_silo', 208, (ctx, rnd) => {
        rivets(ctx, 15, 20, 9, 4, true, '#6e7681'); rivets(ctx, 15, 44, 9, 4, true, '#6e7681');
        r(ctx, 52, 30, 6, 2, '#161b22'); r(ctx, 52, 34, 6, 2, '#161b22');                                     // cable conduits
        rust(ctx, 49, 46, 3, rnd);
        stencil(ctx, 24, 47, 'rgba(242,204,96,0.6)');
    });
    // ---- Medic Tent (64) -------------------------------------------------------------------------------------
    polish('bld_medictent', 209, (ctx, rnd) => {
        ctx.fillStyle = 'rgba(30,36,22,0.35)'; for (let x = 10; x < 56; x += 9) ctx.fillRect(x + 3, 33, 2, 22);   // canvas folds (shaded slope)
        ctx.strokeStyle = 'rgba(139,148,158,0.7)'; ctx.lineWidth = 1; ctx.beginPath();
        for (const [x0, y0, x1, y1] of [[5, 8, 12, 12], [58, 8, 51, 12], [5, 57, 12, 53], [58, 57, 51, 53]]) { ctx.moveTo(x0 + 0.5, y0 + 0.5); ctx.lineTo(x1 + 0.5, y1 + 0.5); }
        ctx.stroke();                                                                                          // guy ropes
        r(ctx, 40, 44, 1, 9, '#8b949e'); r(ctx, 39, 44, 3, 1, '#8b949e'); r(ctx, 41, 45, 2, 3, '#9ccfff');   // IV stand
        r(ctx, 48, 12, 6, 4, '#e6edf3'); r(ctx, 50, 12, 2, 4, '#da3633');                                    // roof marker panel
        r(ctx, 12, 12, 4, 3, '#30363d'); r(ctx, 13, 13, 2, 1, '#ffd166');                                    // lamp (animated)
    });
    // ---- Barracks Housing (64) -------------------------------------------------------------------------------
    polish('bld_housing', 211, (ctx, rnd) => {
        r(ctx, 8, 23, 48, 1, '#c9d1d9'); ctx.fillStyle = '#6e7681'; for (let x = 9; x < 56; x += 4) ctx.fillRect(x, 23, 1, 1);   // balcony rail
        plate(ctx, 22, 10, 6, 6, '#6b7987', 0.2); r(ctx, 23, 11, 4, 1, '#8b949e');                           // rooftop water tank
        rust(ctx, 15, 18, 3, rnd); rust(ctx, 47, 18, 3, rnd);
        doorFrame(ctx, 30, 44, 4, 4);
    });
    // ---- Airbase (128) ---------------------------------------------------------------------------------------
    polish('bld_airbase', 210, (ctx, rnd) => {
        ctx.fillStyle = 'rgba(242,204,96,0.55)'; for (let x = 10; x < 118; x += 6) ctx.fillRect(x, 52, 3, 1);   // taxiway line
        ctx.fillStyle = '#8b949e'; for (let x = 12; x < 120; x += 20) { ctx.fillRect(x, 80, 1, 1); ctx.fillRect(x + 1, 80, 1, 1); }   // tie-downs
        ctx.fillStyle = '#0d1117'; for (let x = 18; x < 42; x += 3) ctx.fillRect(x, 67, 1, 10);              // hangar door ribs
        rivets(ctx, 10, 57, 10, 4);
        mast(ctx, 114, 44, 9);
        rust(ctx, 100, 78, 3, rnd);
    });
    // ---- Watchtower (32x48) ----------------------------------------------------------------------------------
    polish('bld_watchtower', 212, (ctx) => {
        rivets(ctx, 7, 18, 6, 4, false, '#c9d1d9'); rivets(ctx, 23, 18, 6, 4, false, '#c9d1d9');
        r(ctx, 5, 12, 3, 3, '#3b4433'); r(ctx, 25, 12, 3, 3, '#3b4433');                                     // sandbags on the deck
    });
    // ---- Sentry turret base (32) — the default mount, slightly polished --------------------------------------
    polish('bld_turret', 213, (ctx) => {
        ctx.fillStyle = '#8b949e'; for (let a = 0; a < 8; a++) ctx.fillRect(Math.round(16 + Math.cos(a * Math.PI / 4 + 0.39) * 9.5), Math.round(16 + Math.sin(a * Math.PI / 4 + 0.39) * 9.5), 1, 1);   // ring bolts
    });

    // =====================================================================
    // TURRET SPECIALIZATION MOUNTS (32x32; the gun itself is drawn by drawSpecTurretGun)
    // =====================================================================
    const base = SpriteBank.bld_turret;
    const mount = (key, fn) => { SpriteBank[key] = createPixelCanvas(32, 32, (ctx) => { ctx.drawImage(base, 0, 0); fn(ctx); }); };
    // NORMAL: reinforced steel collar + armour segments over the sandbags, gold tier stripe
    mount('bld_turret_normal', (ctx) => {
        ctx.strokeStyle = '#4a525c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(16, 16, 12, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#6e7681'; for (let a = 0; a < 6; a++) { const x = 16 + Math.cos(a * Math.PI / 3) * 12, y = 16 + Math.sin(a * Math.PI / 3) * 12; ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 4, 4); }
        ctx.fillStyle = '#c9d1d9'; for (let a = 0; a < 6; a++) ctx.fillRect(Math.round(16 + Math.cos(a * Math.PI / 3) * 12), Math.round(16 + Math.sin(a * Math.PI / 3) * 12), 1, 1);
        r(ctx, 24, 23, 5, 4, '#2d3b2f'); r(ctx, 25, 24, 3, 1, '#d29922');                                    // second ammo can
        r(ctx, 4, 4, 4, 1, '#d29922');
    });
    // MINIGUN: big belt-feed ammo boxes either side, hazard stripes
    mount('bld_turret_minigun', (ctx) => {
        plate(ctx, 2, 20, 9, 8, '#3b4433', 0.2); r(ctx, 3, 21, 7, 1, '#d29922'); plate(ctx, 21, 20, 9, 8, '#3b4433', 0.2); r(ctx, 22, 21, 7, 1, '#d29922');
        ctx.fillStyle = '#f2cc60'; for (let x = 3; x < 10; x += 3) { ctx.fillRect(x, 26, 2, 1); ctx.fillRect(x + 19, 26, 2, 1); }
        ctx.fillStyle = '#c9a35a'; for (let x = 10; x < 14; x++) ctx.fillRect(x, 22 - (x - 10), 1, 1);       // feed belt
        r(ctx, 4, 3, 24, 2, '#f2cc60'); ctx.fillStyle = '#161b22'; for (let x = 5; x < 28; x += 4) ctx.fillRect(x, 3, 2, 2);
    });
    // SNIPER: low sandbagged nest with a rangefinder / optics post and camo netting
    mount('bld_turret_sniper', (ctx) => {
        const rnd = seeded(331);
        camoNet(ctx, 3, 3, 10, 6, rnd);
        r(ctx, 22, 4, 6, 5, '#161b22'); r(ctx, 23, 5, 4, 3, '#30363d'); r(ctx, 24, 6, 2, 1, '#58a6ff');       // rangefinder optics
        r(ctx, 24, 9, 1, 4, '#8b949e');
        r(ctx, 3, 23, 6, 3, '#4a4f3a'); r(ctx, 4, 24, 4, 1, '#d29922');                                      // 8-round magazine case
    });
    // LASER: white/grey power-conditioning housing with blue capacitor coils & heat sinks
    mount('bld_turret_laser', (ctx) => {
        ctx.strokeStyle = '#d0d7de'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(16, 16, 12, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#2f6fb0'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(16, 16, 10, 0, Math.PI * 2); ctx.stroke();
        for (const [x, y] of [[2, 3], [24, 3], [2, 24], [24, 24]]) { plate(ctx, x, y, 6, 5, '#8b949e', 0.2); ctx.fillStyle = '#30363d'; for (let i = 1; i < 6; i += 2) ctx.fillRect(x + i, y + 1, 1, 3); }   // heat sinks
        r(ctx, 13, 26, 6, 3, '#1c2128'); r(ctx, 14, 27, 4, 1, '#58a6ff');                                     // capacitor bank
    });
}
