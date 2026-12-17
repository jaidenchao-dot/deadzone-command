'use strict';
// Strike aircraft / towed mortar / rocket truck update: generated pixel art (no assets) for the two new vehicles, their
// wrecks and the new command icons. Called from the game.js constructor right after initSpritesNJ().
//   • veh_strikejet        64 x 52, seen from above, nose to +X: an A-10-style close-support jet — long straight wings
//                          with rocket pods, twin engine pods high on the rear fuselage, H-tail with twin fins, the
//                          30mm rotary cannon under the nose (same conventions as veh_bomber: the renderer rotates it)
//   • veh_mortar           34 x 22, towed travel configuration (tow eye at +X): two-wheel carriage, trail, the 120mm
//                          tube lying along the trail and the baseplate slung at the rear
//   • veh_mortar_set       34 x 26, deployed: baseplate on the ground, bipod spread, wheels chocked — the tube itself is
//                          drawn by the renderer (drawMortarDetail) so it can point at the target and recoil
//   • wrecks for both (SpriteBank.wrecks — every vehicle type has one; the 10.1 generator ran before these existed)
//   • UI icons: v_strikejet, v_mortar, gun_run, rocket_zone, auto_atk_on / auto_atk_off, rkt_salvo, hitch, unhitch
function initSpritesArms() {
    const { r, c, e, dk, lt, tint, seeded } = HD;
    const OUT = HD.OUT;

    // ---------------------------------------------------------------- A-10-style strike aircraft (nose to +X)
    // Canvas 64 x 52, centre line between rows 25 and 26 (row y mirrors row 51 - y), so the renderer's centre is the
    // aircraft's centre. Columns: 0 = tail, 63 = gun muzzle. Light from the top left. Layout (A-10 from above): H-tail
    // with twin fins at cols 2–11, twin engine nacelles high on the rear fuselage (cols 13–26, rows 14–19 / 32–37),
    // long straight wings (cols 27–39) carrying rocket pods whose noses show ahead of the leading edge, main-gear
    // fairings, bubble canopy well forward, the GAU-8 barrel just left of the centre line at the very nose.
    SpriteBank.veh_strikejet = createPixelCanvas(64, 52, (x) => {
        const g0 = '#7a858c', g1 = '#9ba6ad', g2 = '#5c666d', g3 = '#4a535a', seam = '#646e75';
        const mir = (y, h = 1) => 52 - y - h;                         // mirrored row for a band starting at y
        const both = (cx, y, w, h, col) => { r(x, cx, y, w, h, col); r(x, cx, mir(y, h), w, h, col); };
        const box = (cx, y, w, h, col) => { both(cx - 1, y - 1, w + 2, h + 2, OUT); both(cx, y, w, h, col); };
        // 1. rocket pods under the wings (drawn first: the wing covers their middle; noses stick out ahead of it)
        for (const py of [6, 10]) {
            box(28, py, 13, 3, '#4b5148');
            both(28, py, 13, 1, '#62695f');
            both(39, py, 2, 3, '#7d8479'); both(40, py + 1, 1, 1, '#e6edf3');   // short nose fairing + rocket tips
        }
        // 2. horizontal stabilizer + twin fins at its tips (seen edge-on from above)
        box(2, 12, 10, 14, g0);
        both(9, 12, 3, 14, g1);                                       // leading-edge highlight
        both(2, 12, 2, 14, g2);                                       // elevator
        box(1, 11, 12, 3, g3); both(2, 11, 10, 1, g1);                // fins
        // 3. main wing, row by row (straight leading edge, gently tapered trailing edge, rounded tips)
        for (let d = 0; d <= 20; d++) {                               // d = rows from the tip (row 1) to the root (row 21)
            const y = 1 + d;
            const le = d === 0 ? 37 : d === 1 ? 38 : 39;              // leading edge (exclusive end)
            const te = d === 0 ? 32 : 31 - Math.round(4 * d / 20);    // trailing edge
            both(te - 1, y, le - te + 2, 1, OUT);
            if (d === 0) both(te, y - 1, le - te, 1, OUT);
        }
        for (let d = 0; d <= 20; d++) {
            const y = 1 + d;
            const le = d === 0 ? 37 : d === 1 ? 38 : 39;
            const te = d === 0 ? 32 : 31 - Math.round(4 * d / 20);
            both(te, y, le - te, 1, g0);
            both(le - 2, y, 2, 1, g1);                                // leading-edge highlight
            both(te, y, 1, 1, d < 9 ? g3 : g2);                       // ailerons (outer) / flaps (inner)
        }
        both(30, 13, 8, 1, seam);                                     // outer-panel joint (dihedral break)
        both(33, 1, 1, 1, '#c9d1d9');                                 // wingtip edge glint
        r(x, 34, 1, 2, 1, '#ff7b72'); r(x, 34, 50, 2, 1, '#7ee787');   // navigation lights: port red, starboard green
        both(31, 7, 3, 1, '#aab4bb');                                 // low-vis national insignia
        // 4. main-gear fairings on the wing leading edge
        box(37, 15, 5, 3, g0); both(41, 15, 1, 3, g1); both(37, 17, 5, 1, g2);
        // 5. fuselage: tail boom, centre body, tapering nose, gun
        const fuse = [[4, 24, 25, 2], [26, 22, 27, 4], [52, 23, 6, 3], [57, 24, 3, 2]];   // boom, centre body, nose, nose tip (upper halves)
        for (const [fx, fy, fw, fh] of fuse) both(fx - 1, fy - 1, fw + 2, fh + 2, OUT);     // one outline round the whole body,
        for (const [fx, fy, fw, fh] of fuse) both(fx, fy, fw, fh, g0);                      // then the fills (no seams inside)
        r(x, 4, 24, 25, 1, g1); r(x, 26, 22, 27, 1, g1); r(x, 26, 23, 26, 1, '#8b969d'); r(x, 52, 23, 6, 1, g1);   // spine light
        r(x, 4, 27, 25, 1, g2); r(x, 26, 29, 27, 1, g2); r(x, 52, 28, 6, 1, g2);                                    // belly shade
        r(x, 60, 24, 3, 2, OUT); r(x, 60, 24, 3, 1, '#3d444b'); r(x, 63, 24, 1, 2, '#1c2128');   // GAU-8 barrel cluster (left of centre)
        r(x, 53, 24, 4, 4, '#454e55');                                // anti-glare panel ahead of the canopy
        r(x, 56, 23, 2, 1, '#b8483a'); r(x, 56, 28, 2, 1, '#b8483a'); r(x, 57, 23, 1, 1, '#e6edf3'); r(x, 57, 28, 1, 1, '#e6edf3');   // shark mouth
        // 6. engine pylons + nacelles (cylinders: light top, dark belly), intakes forward, exhausts aft
        both(18, 19, 5, 3, g3);
        box(13, 14, 13, 6, '#6d777e');
        both(13, 14, 13, 1, g1); both(13, 15, 13, 1, '#86919a'); both(13, 19, 13, 1, g3);
        both(24, 14, 2, 6, '#1c2128'); both(25, 16, 1, 2, '#6e7681');   // intake + fan face
        both(13, 15, 1, 4, '#2b2f33');                                  // exhaust
        both(19, 14, 1, 6, seam);                                       // nacelle panel joint
        // 7. bubble canopy well forward, refuelling slipway behind it
        e(x, 48.5, 26, 3.6, 2.6, OUT); e(x, 48.5, 26, 2.8, 1.9, '#2f4a5c'); r(x, 47, 25, 3, 1, '#8fb3c8'); r(x, 47, 24, 2, 1, '#d7ecf7');
        r(x, 42, 25, 3, 2, '#5a646b');
        // 8. panel seams + weathering
        r(x, 38, 22, 1, 8, seam); r(x, 30, 22, 1, 8, seam); r(x, 16, 24, 1, 4, seam);
        const rnd = seeded(1047);
        x.fillStyle = 'rgba(30, 34, 38, 0.32)';
        for (let i = 0; i < 30; i++) {
            const px = 4 + Math.floor(rnd() * 54), py = 3 + Math.floor(rnd() * 46);
            const p = x.getImageData(px, py, 1, 1).data;
            if (p[3] > 200) x.fillRect(px, py, 1, 1);                 // only on painted pixels
        }
    });

    // ---------------------------------------------------------------- 120mm towed mortar (tow eye at +X)
    const wheel = (x, cx, cy) => { r(x, cx - 4, cy - 2, 8, 4, OUT); r(x, cx - 3, cy - 1, 6, 2, '#2b2f33'); r(x, cx - 1, cy - 1, 2, 2, '#6e7681'); };
    const tube = '#4b5a3a', tubeL = '#6c7f50', tubeD = '#33402a';
    SpriteBank.veh_mortar = createPixelCanvas(34, 22, (x) => {
        wheel(x, 12, 3); wheel(x, 12, 18);
        r(x, 10, 4, 4, 14, OUT); r(x, 11, 5, 2, 12, '#3d4733');          // axle
        r(x, 12, 9, 20, 4, OUT); r(x, 13, 10, 18, 2, '#56653f');         // trail to the tow eye
        r(x, 30, 9, 3, 4, OUT); r(x, 31, 10, 2, 2, '#8b949e');            // lunette (tow eye)
        r(x, 2, 8, 22, 6, OUT); r(x, 3, 9, 20, 4, tube); r(x, 3, 9, 20, 1, tubeL); r(x, 3, 12, 20, 1, tubeD);   // tube lying along the trail
        r(x, 21, 8, 3, 6, '#2f3826');                                     // breech cap
        e(x, 5, 11, 4.5, 6.5, OUT); e(x, 5, 11, 3.5, 5.5, '#5a5f52'); r(x, 4, 8, 2, 6, '#7a8070');   // baseplate slung at the rear
        r(x, 15, 7, 2, 8, '#2f3826');                                     // bipod folded
    });
    SpriteBank.veh_mortar_set = createPixelCanvas(34, 26, (x) => {
        // spread bipod (two legs forward of the baseplate), carriage pushed aside behind it
        r(x, 21, 5, 2, 7, OUT); r(x, 21, 14, 2, 7, OUT); r(x, 22, 6, 1, 5, '#56653f'); r(x, 22, 15, 1, 5, '#56653f');
        r(x, 19, 11, 6, 4, OUT); r(x, 20, 12, 4, 2, '#3d4733');            // bipod yoke / traverse gear
        wheel(x, 27, 3); wheel(x, 27, 22);
        r(x, 25, 4, 4, 18, OUT); r(x, 26, 5, 2, 16, '#3d4733');            // axle (wheels chocked)
        // baseplate dug into the ground at the rear
        e(x, 11, 13, 9.5, 9.5, 'rgba(40, 32, 22, 0.45)');                 // scuffed earth
        e(x, 11, 13, 8, 8, OUT); e(x, 11, 13, 7, 7, '#5a5f52'); e(x, 11, 13, 4.5, 4.5, '#6f7564');
        for (let a = 0; a < 8; a++) r(x, Math.round(11 + Math.cos(a * Math.PI / 4) * 5.5), Math.round(13 + Math.sin(a * Math.PI / 4) * 5.5), 1, 1, '#3a3e34');   // spades
        r(x, 10, 12, 3, 3, '#2f3826');                                    // breech socket
        // a few ammunition cases beside it
        r(x, 1, 1, 6, 3, OUT); r(x, 2, 2, 4, 1, '#6b5a2e'); r(x, 1, 22, 6, 3, OUT); r(x, 2, 23, 4, 1, '#6b5a2e');
    });

    // ---------------------------------------------------------------- wrecks (same look as the 10.1 generator)
    const wreckOf = (src, seed, air) => {
        const w = src.width + 8, h = src.height + 8;
        return createPixelCanvas(w, h, (x) => {
            x.drawImage(src, 4, 4);
            tint(x, w, h, 'rgba(10,8,8,0.55)');
            const rnd = seeded(seed);
            x.save(); x.globalCompositeOperation = 'source-atop';
            for (let i = 0; i < 5; i++) c(x, 8 + rnd() * (w - 16), 6 + rnd() * (h - 12), 3 + rnd() * 4, 'rgba(5,5,8,0.8)');
            for (let i = 0; i < 4; i++) r(x, Math.floor(6 + rnd() * (w - 12)), Math.floor(5 + rnd() * (h - 10)), 2, 1, '#7a4a26');
            x.restore();
            x.globalCompositeOperation = 'destination-out';
            for (let i = 0; i < 3; i++) c(x, 8 + rnd() * (w - 16), 6 + rnd() * (h - 12), 2 + rnd() * 2, '#000');
            x.globalCompositeOperation = 'source-over';
            x.fillStyle = '#ffa657'; for (let i = 0; i < 4; i++) x.fillRect(Math.floor(8 + rnd() * (w - 16)), Math.floor(6 + rnd() * (h - 12)), 1, 1);
            if (air) { r(x, 4, Math.floor(h / 2) - 2, w - 8, 3, 'rgba(139,148,158,0.5)'); r(x, Math.floor(w / 2) - 2, 4, 3, Math.floor(h / 2), 'rgba(139,148,158,0.5)'); }
        });
    };
    if (!SpriteBank.wrecks) SpriteBank.wrecks = {};
    SpriteBank.wrecks.strikejet = wreckOf(SpriteBank.veh_strikejet, 911, true);
    SpriteBank.wrecks.mortar = wreckOf(SpriteBank.veh_mortar, 512, false);

    // ---------------------------------------------------------------- UI icons (16 x 16, ui-icons.js conventions)
    const hog = ['.......g.......', '......gsg......', '......gsg......', '.ssssggsggssss.', 'sggggggsgggggggs', 'sssssssgsssssss', '....SS.g.SS....', '....SS.g.SS....', '....SSsgsSS....', '.......g.......', '...ssssgssss...', '...SSSSSSSSS...'];
    Object.assign(UI_ICON_DEFS, {
        // jets from above, nose UP (style guide): straight wings + engine pods = the A-10 silhouette
        v_strikejet: { cat: 'air', draw: P => { P.g(hog, 0, 2, { g: UI_PAL.o, s: UI_PAL.O, S: UI_PAL.S }); P.p(7, 2, 'k'); P.r(2, 5, 1, 2, 'r'); P.r(13, 5, 1, 2, 'r'); } },
        // side view: tube on its bipod, baseplate, ammunition case
        v_mortar: { cat: 'vehicle', draw: P => {
            P.line(3, 13, 11, 2, 'O'); P.line(4, 13, 12, 2, 'o'); P.line(5, 13, 13, 3, 'O');   // tube
            P.r(10, 1, 4, 2, 'S');                                                              // muzzle
            P.line(9, 7, 12, 14, 's'); P.line(9, 7, 7, 14, 's');                                // bipod
            P.r(1, 13, 7, 2, 'S'); P.r(2, 13, 5, 1, 'g');                                       // baseplate
            P.r(11, 12, 4, 3, 'T'); P.r(11, 12, 4, 1, 't');                                     // ammo case
        } },
        gun_run: { cat: 'combat', draw: P => {   // the jet (nose up) at the bottom, its rounds walking ahead of the nose
            P.g(hog.slice(0, 7), 0, 9, { g: UI_PAL.o, s: UI_PAL.O, S: UI_PAL.S });
            P.line(7, 5, 7, 8, 'y');
            P.r(1, 0, 14, 2, 'F');
            for (let i = 0; i < 4; i++) { P.p(2 + i * 4, 1 + (i % 2), 'f'); P.p(3 + i * 4, 3 - (i % 2), 'y'); }
        } },
        rocket_zone: { cat: 'combat', draw: P => {
            P.ring(9.5, 10.5, 5, 'r'); P.p(9, 10, 'r');
            P.g(['..w', '.ww', 'www', 'sw.', 's..'], 1, 0); P.g(['..w', '.ww', 'www', 'sw.', 's..'], 5, 2);
            P.p(8, 6, 'f'); P.p(12, 8, 'f');
        } },
        auto_atk_on: { cat: 'combat', draw: P => { P.ring(7.5, 7.5, 6, 'G'); P.r(7, 0, 2, 4, 'G'); P.r(7, 12, 2, 4, 'G'); P.r(0, 7, 4, 2, 'G'); P.r(12, 7, 4, 2, 'G'); P.r(6, 6, 4, 4, 'y'); } },
        auto_atk_off: { cat: 'control', draw: P => { P.ring(7.5, 7.5, 6, 's'); P.r(7, 0, 2, 4, 's'); P.r(7, 12, 2, 4, 's'); P.r(0, 7, 4, 2, 's'); P.r(12, 7, 4, 2, 's'); P.line(2, 2, 13, 13, 'r'); P.line(3, 2, 14, 13, 'r'); } },
        rkt_salvo: { cat: 'combat', draw: P => {
            P.ring(10.5, 10.5, 4, 'r'); P.r(10, 6, 1, 2, 'r'); P.r(10, 13, 1, 2, 'r'); P.r(6, 10, 2, 1, 'r'); P.r(13, 10, 2, 1, 'r');
            P.g(['...ww', '..www', '.www.', 'www..', 'ss...', 's....'], 0, 0); P.p(5, 6, 'f'); P.p(6, 7, 'y');
        } },
        hitch: { cat: 'vehicle', draw: P => {
            P.r(0, 6, 7, 3, 'S'); P.r(0, 6, 7, 1, 'g');                     // tow bar
            P.ring(9.5, 7.5, 3, 's'); P.p(9, 7, 'k');                       // lunette
            P.r(12, 6, 4, 3, 'O'); P.r(12, 6, 4, 1, 'o');                   // hook
            P.r(1, 11, 3, 3, 'S'); P.r(1, 11, 3, 1, 'g'); P.r(11, 11, 3, 3, 'S'); P.r(11, 11, 3, 1, 'g');   // wheels
            P.r(6, 1, 4, 2, 'G'); P.r(7, 0, 2, 4, 'G');
        } },
        unhitch: { cat: 'vehicle', draw: P => {
            P.r(0, 6, 5, 3, 'S'); P.r(0, 6, 5, 1, 'g');
            P.ring(7.5, 7.5, 3, 's'); P.p(7, 7, 'k');
            P.r(12, 6, 4, 3, 'O'); P.r(12, 6, 4, 1, 'o');
            P.r(1, 11, 3, 3, 'S'); P.r(11, 11, 3, 3, 'S');
            P.line(9, 0, 13, 4, 'r'); P.line(13, 0, 9, 4, 'r');
        } }
    });
}
