'use strict';
// V13: HAVOC MARINES — generated pixel art for the seven mechanized Marine roles, the HAVOC Mechanized Equipment Box,
// their corpses and the UI icons of the HAVOC commands. Called right after initSpritesV13() (game.js constructor).
//   • unit_havoc_<role> / unit_havoc_<role>_body : 36x36, facing +X, centre (18,18). `_body` has no boots — the
//     renderer draws the heavy boots itself for the walking animation (HAVOC_BOOT below).
//   • the right hand is on the +Y side of the sprite (bottom), the left hand on the −Y side (top), a two-handed
//     weapon sits on the centre line; HAVOC_ROLES (havoc.js) carries the matching muzzle offsets.
//   • role markings: Commander gold command stripe & helmet crest, Medic white shoulder plates with a red cross,
//     Bulwark blue shield bearer, Incinerator orange fuel tanks, Heavy Gunner amber ammo drums, Demolitionist
//     hazard stripes, Assault Marine green squad bars.

// Heavy boots for the walking animation (sprite-local, facing +X)
const HAVOC_BOOT = { x: 7, y1: 11, y2: 21, w: 5, h: 5, color: '#15191e', hi: '#3a434c' };
const HAVOC_SPRITE = 36;

const HAVOC_ART = {
    armor: '#4b5661', armorDk: '#2a3138', armorLt: '#76848f', under: '#1d2228', visor: '#ff4d3a', cell: '#62d6e6',
    roles: {
        commander:   { accent: '#f2cc60', accent2: '#b37a16', visor: '#ffd166' },
        medic:       { accent: '#e6edf3', accent2: '#e5484d', visor: '#7ee787' },
        bulwark:     { accent: '#58a6ff', accent2: '#1f6feb', visor: '#79c0ff' },
        incinerator: { accent: '#ff7b39', accent2: '#b3401a', visor: '#ffa657' },
        gunner:      { accent: '#d29922', accent2: '#8a5a12', visor: '#ff4d3a' },
        demo:        { accent: '#f0c419', accent2: '#1c2128', visor: '#ff4d3a' },
        assault:     { accent: '#7ee787', accent2: '#2f8a3c', visor: '#ff4d3a' }
    }
};

function initSpritesHavoc() {
    const { r, c, e, dk, lt, plate, seeded, fleck, tint } = HD;
    const A = HAVOC_ART;

    // ---- weapons (drawn in sprite space; R = right hand at y≈25, L = left hand at y≈11, B = both hands at y≈19)
    const gun = {
        magnum(ctx, y) {          // heavy revolver-style magnum, long barrel
            r(ctx, 22, y - 1, 9, 3, '#11161d'); r(ctx, 23, y - 1, 8, 1, '#8b949e'); r(ctx, 22, y, 3, 2, '#30363d');
            r(ctx, 24, y - 2, 3, 1, '#c9d1d9'); r(ctx, 30, y, 1, 1, '#e6edf3');
        },
        deagle(ctx, y) {          // Desert-Eagle silhouette: thick slide, triangular profile, big trigger guard
            r(ctx, 21, y - 2, 9, 4, '#11161d'); r(ctx, 22, y - 2, 8, 2, '#a0a8b0'); r(ctx, 22, y - 2, 8, 1, '#d0d7de');
            r(ctx, 29, y - 1, 1, 1, '#0d1117'); r(ctx, 23, y + 1, 2, 1, '#30363d');
        },
        smg(ctx, y) {             // heavy assault SMG on the centre line (two hands)
            r(ctx, 17, y - 2, 16, 5, '#0d1117'); r(ctx, 18, y - 1, 14, 3, '#2d333b'); r(ctx, 18, y - 1, 14, 1, '#57606a');
            r(ctx, 22, y + 2, 3, 4, '#1c2128'); r(ctx, 28, y + 2, 2, 2, '#1c2128');            // magazine & fore-grip
            r(ctx, 32, y, 2, 1, '#8b949e'); r(ctx, 20, y - 3, 4, 1, '#3fb950');                  // muzzle, optic
        },
        cannon(ctx, y) {          // portable Abrams cannon: long thick tube, muzzle brake, breech block
            r(ctx, 14, y - 3, 22, 7, '#0d1117'); r(ctx, 15, y - 2, 20, 5, '#3b4a32'); r(ctx, 15, y - 2, 20, 1, '#5a6b46');
            r(ctx, 31, y - 3, 4, 7, '#1c2128'); r(ctx, 32, y - 2, 1, 5, '#57606a');               // muzzle brake
            r(ctx, 14, y - 4, 6, 9, '#2a3138'); r(ctx, 15, y - 3, 4, 7, '#4b5661');               // breech
            r(ctx, 22, y - 4, 2, 1, '#f0c419'); r(ctx, 26, y - 4, 2, 1, '#f0c419');              // hazard ticks
        },
        flamer(ctx, y) {          // flamethrower wand with pilot light
            r(ctx, 20, y - 1, 11, 3, '#11161d'); r(ctx, 21, y - 1, 9, 2, '#6e4a2a'); r(ctx, 29, y - 2, 3, 4, '#30363d');
            r(ctx, 32, y, 1, 1, '#ffa657'); r(ctx, 22, y + 2, 2, 2, '#30363d');
        },
        launcher(ctx, y) {        // stubby incendiary grenade launcher, drum magazine
            r(ctx, 20, y - 2, 10, 4, '#11161d'); r(ctx, 21, y - 1, 8, 2, '#4a5a32'); r(ctx, 28, y - 2, 3, 4, '#2a3138');
            c(ctx, 23, y + 2, 2.5, '#2d333b'); r(ctx, 22, y + 1, 2, 1, '#ff7b39');
        },
        minigun(ctx, y) {         // six-barrel rotary cluster on the right arm
            r(ctx, 19, y - 3, 8, 7, '#11161d'); r(ctx, 20, y - 2, 6, 5, '#3a434c');               // motor housing
            r(ctx, 26, y - 2, 9, 5, '#0d1117');
            for (let i = 0; i < 3; i++) r(ctx, 26, y - 2 + i * 2, 9, 1, i === 1 ? '#8b949e' : '#57606a');
            r(ctx, 34, y - 2, 1, 5, '#30363d'); r(ctx, 20, y + 3, 4, 3, '#d29922'); r(ctx, 20, y + 4, 4, 1, '#8a5a12');   // ammo feed
        },
        hmg(ctx, y) {             // .50 cal on the left arm: perforated barrel jacket, box
            r(ctx, 20, y - 2, 6, 4, '#11161d'); r(ctx, 21, y - 1, 4, 2, '#3a434c');
            r(ctx, 26, y - 1, 9, 2, '#0d1117'); r(ctx, 27, y - 1, 7, 1, '#57606a'); r(ctx, 28, y, 1, 1, '#8b949e'); r(ctx, 31, y, 1, 1, '#8b949e');
            r(ctx, 20, y - 5, 4, 3, '#2d3b2f'); r(ctx, 20, y - 5, 4, 1, '#d29922');
        },
        plasmasaw(ctx, y) {       // plasma razor saw: glowing orange chain bar
            r(ctx, 19, y - 2, 5, 5, '#11161d'); r(ctx, 20, y - 1, 3, 3, '#4b5661');
            r(ctx, 23, y - 2, 11, 5, '#3a1a08'); r(ctx, 24, y - 1, 9, 3, '#ff7b39'); r(ctx, 24, y, 9, 1, '#ffd166');
            r(ctx, 33, y - 1, 1, 3, '#ff9b42'); for (let x = 24; x < 33; x += 2) { r(ctx, x, y - 2, 1, 1, '#ffa657'); r(ctx, x + 1, y + 2, 1, 1, '#ffa657'); }
        },
        razorsaw(ctx, y) {        // heavy razor saw: steel chain bar, no heat
            r(ctx, 19, y - 2, 5, 5, '#11161d'); r(ctx, 20, y - 1, 3, 3, '#4b5661');
            r(ctx, 23, y - 2, 12, 5, '#11161d'); r(ctx, 24, y - 1, 10, 3, '#8b949e'); r(ctx, 24, y, 10, 1, '#c9d1d9');
            for (let x = 24; x < 34; x += 2) { r(ctx, x, y - 2, 1, 1, '#d0d7de'); r(ctx, x + 1, y + 2, 1, 1, '#d0d7de'); }
        },
        shield(ctx) {             // energy shield on the left arm: tall emitter plate with a cyan field edge
            r(ctx, 22, 1, 6, 17, '#0d1117'); r(ctx, 23, 2, 4, 15, '#2d5ba0'); r(ctx, 23, 2, 1, 15, '#79c0ff');
            r(ctx, 27, 2, 2, 15, 'rgba(121, 192, 255, 0.55)'); r(ctx, 29, 3, 1, 13, 'rgba(165, 214, 255, 0.35)');
            r(ctx, 24, 8, 2, 3, '#a5d6ff'); r(ctx, 24, 4, 2, 1, '#58a6ff'); r(ctx, 24, 14, 2, 1, '#58a6ff');
        },
        medpack(ctx) {            // medical pack on the left forearm
            r(ctx, 19, 7, 7, 7, '#0d1117'); r(ctx, 20, 8, 5, 5, '#e6edf3'); r(ctx, 22, 8, 1, 5, '#e5484d'); r(ctx, 20, 10, 5, 1, '#e5484d');
        }
    };

    // ---- the suit ----
    const drawMarine = (ctx, role, withFeet) => {
        const R = A.roles[role];
        if (withFeet) {
            r(ctx, HAVOC_BOOT.x, HAVOC_BOOT.y1, 5, 5, HAVOC_BOOT.color); r(ctx, HAVOC_BOOT.x, HAVOC_BOOT.y2, 5, 5, HAVOC_BOOT.color);
            r(ctx, HAVOC_BOOT.x + 1, HAVOC_BOOT.y1 + 1, 3, 1, HAVOC_BOOT.hi); r(ctx, HAVOC_BOOT.x + 1, HAVOC_BOOT.y2 + 1, 3, 1, HAVOC_BOOT.hi);
        }
        // power pack on the back (−X) with shield-belt cells
        r(ctx, 3, 10, 8, 16, '#0d1117'); r(ctx, 4, 11, 6, 14, A.armorDk); r(ctx, 4, 11, 6, 1, A.armorLt);
        r(ctx, 5, 13, 2, 3, A.cell); r(ctx, 5, 20, 2, 3, A.cell); r(ctx, 8, 14, 1, 8, dk(A.armor, 0.2));
        if (role === 'incinerator') {   // twin fuel tanks
            r(ctx, 1, 9, 6, 8, '#3a1a08'); r(ctx, 2, 10, 4, 6, R.accent); r(ctx, 2, 10, 4, 1, lt(R.accent, 0.3));
            r(ctx, 1, 19, 6, 8, '#3a1a08'); r(ctx, 2, 20, 4, 6, R.accent); r(ctx, 2, 20, 4, 1, lt(R.accent, 0.3));
        }
        if (role === 'gunner') {        // ammo drum backpack
            c(ctx, 5, 18, 5, '#0d1117'); c(ctx, 5, 18, 4, R.accent2); c(ctx, 5, 18, 2, R.accent); r(ctx, 9, 17, 3, 2, R.accent);
        }
        // torso: thick plate with outline, belt with the shield emitter
        r(ctx, 8, 7, 16, 22, '#0d1117');
        r(ctx, 9, 8, 14, 20, A.armor);
        r(ctx, 9, 8, 14, 1, A.armorLt); r(ctx, 9, 8, 1, 20, A.armorLt);
        r(ctx, 22, 8, 1, 20, A.armorDk); r(ctx, 9, 27, 14, 1, A.armorDk);
        r(ctx, 12, 10, 8, 16, dk(A.armor, 0.15)); r(ctx, 13, 11, 6, 1, lt(A.armor, 0.2));     // chest plate
        r(ctx, 10, 17, 12, 2, A.under); r(ctx, 11, 17, 2, 2, A.cell);                          // belt + shield emitter node
        // pauldrons (left = top, right = bottom)
        const pauld = (y) => { r(ctx, 11, y, 10, 6, '#0d1117'); r(ctx, 12, y + 1, 8, 4, A.armorLt); r(ctx, 12, y + 4, 8, 1, A.armorDk); };
        pauld(3); pauld(27);
        // role markings on the pauldrons / chest
        if (role === 'commander') { r(ctx, 12, 4, 8, 2, R.accent); r(ctx, 12, 28, 8, 2, R.accent); r(ctx, 10, 13, 12, 2, R.accent); r(ctx, 10, 13, 12, 1, lt(R.accent, 0.4)); }
        if (role === 'medic') { r(ctx, 12, 4, 8, 4, R.accent); r(ctx, 15, 4, 2, 4, R.accent2); r(ctx, 13, 5, 6, 2, R.accent2); r(ctx, 12, 28, 8, 4, R.accent); r(ctx, 15, 28, 2, 4, R.accent2); r(ctx, 13, 29, 6, 2, R.accent2); }
        if (role === 'bulwark') { r(ctx, 12, 4, 8, 1, R.accent); r(ctx, 12, 29, 8, 1, R.accent); r(ctx, 13, 21, 6, 3, R.accent2); r(ctx, 14, 22, 4, 1, R.accent); }
        if (role === 'incinerator') { r(ctx, 12, 4, 8, 2, R.accent); r(ctx, 12, 28, 8, 2, R.accent); r(ctx, 15, 21, 2, 4, R.accent); r(ctx, 14, 23, 4, 1, '#ffd166'); }
        if (role === 'gunner') { r(ctx, 12, 4, 3, 2, R.accent); r(ctx, 17, 4, 3, 2, R.accent); r(ctx, 12, 28, 3, 2, R.accent); r(ctx, 17, 28, 3, 2, R.accent); }
        if (role === 'demo') { for (let i = 0; i < 4; i++) { r(ctx, 12 + i * 2, 4, 1, 3, R.accent); r(ctx, 12 + i * 2, 28, 1, 3, R.accent); } r(ctx, 13, 21, 6, 1, R.accent); r(ctx, 13, 23, 6, 1, R.accent); }
        if (role === 'assault') { r(ctx, 12, 4, 8, 1, R.accent); r(ctx, 12, 6, 8, 1, R.accent); r(ctx, 12, 28, 8, 1, R.accent); r(ctx, 12, 30, 8, 1, R.accent); }
        // arms toward the weapons (gauntlets)
        const twoHanded = role === 'assault' || role === 'demo';
        if (twoHanded) {
            r(ctx, 17, 11, 6, 3, A.armorDk); r(ctx, 22, 12, 3, 4, A.armorLt);     // left arm to the fore-grip
            r(ctx, 15, 24, 5, 3, A.armorDk); r(ctx, 18, 21, 3, 4, A.armorLt);     // right arm to the grip
        } else {
            r(ctx, 17, 9, 5, 4, A.armorDk); r(ctx, 20, 9, 3, 4, A.armorLt);       // left gauntlet
            r(ctx, 17, 23, 5, 4, A.armorDk); r(ctx, 20, 23, 3, 4, A.armorLt);     // right gauntlet
        }
        // weapons per role
        if (role === 'commander') { gun.magnum(ctx, 11); gun.plasmasaw(ctx, 25); }
        else if (role === 'medic') { gun.medpack(ctx); gun.deagle(ctx, 25); }
        else if (role === 'bulwark') { gun.shield(ctx); gun.razorsaw(ctx, 25); }
        else if (role === 'incinerator') { gun.launcher(ctx, 11); gun.flamer(ctx, 25); }
        else if (role === 'gunner') { gun.hmg(ctx, 11); gun.minigun(ctx, 25); }
        else if (role === 'demo') gun.cannon(ctx, 19);
        else if (role === 'assault') gun.smg(ctx, 19);
        // helmet: big rounded dome, visor slit, breathing filters
        c(ctx, 16, 18, 7, '#0d1117'); c(ctx, 16, 18, 6, A.armor); c(ctx, 14, 16, 3, lt(A.armor, 0.25));
        r(ctx, 9, 15, 2, 6, A.armorDk);
        r(ctx, 20, 15, 3, 7, '#0d1117'); r(ctx, 21, 16, 1, 5, R.visor); r(ctx, 20, 17, 1, 3, lt(R.visor, 0.4));
        r(ctx, 18, 13, 2, 2, A.armorDk); r(ctx, 18, 22, 2, 2, A.armorDk);
        if (role === 'commander') { r(ctx, 11, 17, 10, 2, R.accent); r(ctx, 12, 17, 8, 1, lt(R.accent, 0.4)); }   // command stripe crest
        if (role === 'medic') { r(ctx, 13, 17, 5, 2, R.accent2); r(ctx, 14, 16, 2, 4, R.accent2); }
    };

    const roles = Object.keys(A.roles);
    for (const role of roles) {
        SpriteBank['unit_havoc_' + role] = createPixelCanvas(HAVOC_SPRITE, HAVOC_SPRITE, (ctx) => drawMarine(ctx, role, true));
        SpriteBank['unit_havoc_' + role + '_body'] = createPixelCanvas(HAVOC_SPRITE, HAVOC_SPRITE, (ctx) => drawMarine(ctx, role, false));
    }

    // ---- corpses (fallen suit, three poses; same construction as the 10.1 corpse set) ----
    if (SpriteBank.corpses) {
        const makeCorpse = (src, pose) => {
            const d = Math.ceil(Math.hypot(src.width, src.height)) + 4;
            return createPixelCanvas(d, d, (ctx) => {
                ctx.translate(d / 2, d / 2);
                if (pose === 0) { ctx.rotate(Math.PI / 2); ctx.scale(1, 0.72); }
                else if (pose === 1) { ctx.rotate(-Math.PI / 2 + 0.5); ctx.scale(-1, 0.8); }
                else { ctx.rotate(Math.PI * 0.82); ctx.scale(1.04, 0.68); }
                ctx.drawImage(src, -src.width / 2, -src.height / 2);
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                tint(ctx, d, d, 'rgba(8, 8, 14, 0.45)');
                const rnd = seeded(pose * 11 + src.width);
                ctx.fillStyle = 'rgba(92, 24, 34, 0.7)';
                for (let i = 0; i < 5; i++) ctx.fillRect(Math.floor(d * 0.3 + rnd() * d * 0.4), Math.floor(d * 0.3 + rnd() * d * 0.4), 2, 1);
                ctx.fillStyle = 'rgba(98, 214, 230, 0.6)';   // dead shield cell
                ctx.fillRect(Math.floor(d / 2 + (rnd() - 0.5) * 6), Math.floor(d / 2 + (rnd() - 0.5) * 6), 1, 1);
            });
        };
        for (const role of roles) {
            const k = 'unit_havoc_' + role;
            SpriteBank.corpses[k] = [0, 1, 2].map(p => makeCorpse(SpriteBank[k], p));
        }
    }

    // ---- the HAVOC Mechanized Equipment Box (special item, 16x16) — distinct from the radio / flare ----
    SpriteBank.item_havoc_box = createPixelCanvas(16, 16, (ctx) => {
        r(ctx, 1, 13, 14, 2, 'rgba(0,0,0,0.35)');
        r(ctx, 0, 3, 16, 11, '#0d1117');
        r(ctx, 1, 4, 14, 9, '#3a434c'); r(ctx, 1, 4, 14, 1, '#76848f');
        for (let x = 1; x < 15; x += 3) { r(ctx, x, 11, 2, 2, '#f0c419'); }                // hazard band

        r(ctx, 5, 5, 6, 5, '#1c2128'); r(ctx, 6, 6, 1, 3, '#ff4d3a'); r(ctx, 9, 6, 1, 3, '#ff4d3a'); r(ctx, 6, 7, 4, 1, '#ff4d3a');   // red H
        r(ctx, 2, 5, 2, 2, '#62d6e6'); r(ctx, 12, 5, 2, 2, '#62d6e6');                      // shield cells
        r(ctx, 6, 1, 4, 3, '#0d1117'); r(ctx, 7, 2, 2, 1, '#8b949e');                       // handle
    });

    // ---- the HAVOC Core (special item, 16x16): a caged fusion cell — white-hot heart, cyan plasma, magenta rim,
    //      gun-metal containment cage with four clamp bolts and a hazard collar. renderGroundItem adds a pulsing glow.
    SpriteBank.item_havoc_core = createPixelCanvas(16, 16, (ctx) => {
        r(ctx, 2, 14, 12, 2, 'rgba(0,0,0,0.4)');                                             // shadow
        // containment cage (octagon) + clamp bolts
        r(ctx, 4, 1, 8, 1, '#0d1117'); r(ctx, 4, 14, 8, 1, '#0d1117'); r(ctx, 1, 4, 1, 8, '#0d1117'); r(ctx, 14, 4, 1, 8, '#0d1117');
        r(ctx, 2, 2, 2, 2, '#0d1117'); r(ctx, 12, 2, 2, 2, '#0d1117'); r(ctx, 2, 12, 2, 2, '#0d1117'); r(ctx, 12, 12, 2, 2, '#0d1117');
        r(ctx, 4, 2, 8, 1, '#76848f'); r(ctx, 2, 4, 1, 8, '#76848f'); r(ctx, 4, 13, 8, 1, '#3a434c'); r(ctx, 13, 4, 1, 8, '#3a434c');
        r(ctx, 3, 3, 1, 1, '#a0a8b0'); r(ctx, 12, 3, 1, 1, '#4b5661'); r(ctx, 3, 12, 1, 1, '#4b5661'); r(ctx, 12, 12, 1, 1, '#2a3138');
        // plasma: magenta rim → cyan body → white-hot heart
        r(ctx, 4, 3, 8, 10, '#8b1d6b'); r(ctx, 3, 4, 10, 8, '#8b1d6b');
        r(ctx, 4, 4, 8, 8, '#c03aa8'); r(ctx, 5, 3, 6, 1, '#c03aa8'); r(ctx, 5, 12, 6, 1, '#c03aa8'); r(ctx, 3, 5, 1, 6, '#c03aa8'); r(ctx, 12, 5, 1, 6, '#c03aa8');
        r(ctx, 5, 5, 6, 6, '#3fd0e6'); r(ctx, 6, 4, 4, 1, '#3fd0e6'); r(ctx, 6, 11, 4, 1, '#3fd0e6'); r(ctx, 4, 6, 1, 4, '#3fd0e6'); r(ctx, 11, 6, 1, 4, '#3fd0e6');
        r(ctx, 6, 6, 4, 4, '#a5f3ff'); r(ctx, 7, 7, 2, 2, '#ffffff');
        // cage bars across the plasma and the four clamp bolts
        r(ctx, 7, 3, 2, 1, '#1c2128'); r(ctx, 7, 12, 2, 1, '#1c2128'); r(ctx, 3, 7, 1, 2, '#1c2128'); r(ctx, 12, 7, 1, 2, '#1c2128');
        r(ctx, 7, 1, 2, 1, '#f0c419'); r(ctx, 7, 14, 2, 1, '#f0c419'); r(ctx, 1, 7, 1, 2, '#f0c419'); r(ctx, 14, 7, 1, 2, '#f0c419');
        // specular glint
        r(ctx, 5, 5, 1, 1, '#ffffff'); r(ctx, 6, 5, 1, 1, '#e6fdff');
    });

    // ---- UI icons for the HAVOC commands (ui-icons.js registry; 16x16 with automatic outline) ----
    const helm = ['..OOOO..', '.OssssO.', 'OssssssO', 'OsSSSSsO', 'OrrrrrrO', 'OsSSSSsO', '.OssssO.', '..OOOO..'];
    Object.assign(UI_ICON_DEFS, {
        havoc_battalion: { cat: 'train', draw: P => {
            P.g(helm, 4, 0, { O: UI_PAL.x, s: UI_PAL.g, S: UI_PAL.s, r: UI_PAL.r });
            P.g(helm, 0, 7, { O: UI_PAL.x, s: UI_PAL.s, S: UI_PAL.S, r: UI_PAL.r });
            P.g(helm, 8, 7, { O: UI_PAL.x, s: UI_PAL.s, S: UI_PAL.S, r: UI_PAL.r });
            P.r(6, 14, 4, 2, 'y');
        } },
        t_havoc: { cat: 'upgrade', draw: P => {
            P.shape(1, 1, 14, 14, (x, y) => Math.hypot(x - 6.5, y - 6.5) <= 6.8, 's', 'S');
            P.r(4, 4, 2, 7, 'r'); P.r(9, 4, 2, 7, 'r'); P.r(6, 7, 3, 1, 'r');
            P.p(2, 7, 'c'); P.p(13, 7, 'c'); P.badge('star', 9, 9);
        } },
        havoc_stim: { cat: 'combat', draw: P => {
            P.line(2, 13, 11, 4, 'g'); P.line(3, 13, 12, 4, 'w'); P.line(3, 14, 12, 5, 's');
            P.r(11, 1, 2, 4, 'S'); P.r(12, 0, 3, 2, 'S'); P.p(1, 14, 'r'); P.p(0, 15, 'r');
            P.r(5, 9, 3, 2, 'r'); P.r(7, 7, 2, 2, 'r');
        } },
        havoc_remove: { cat: 'control', draw: P => {
            P.r(1, 5, 12, 9, 'S'); P.r(2, 6, 10, 7, 's'); for (let x = 2; x < 12; x += 3) P.r(x, 11, 2, 2, 'y');
            P.r(5, 7, 1, 3, 'r'); P.r(8, 7, 1, 3, 'r'); P.r(5, 8, 4, 1, 'r');
            P.g(UIP.arrowUp.slice().reverse(), 9, 0, { A: UI_PAL.y });
        } },
        havoc_oblit: { cat: 'danger', draw: P => {
            P.g(UIP.shell, 0, 2); P.g(UIP.shell, 5, 0); P.g(UIP.shell, 10, 2);
            P.r(0, 14, 16, 2, 'F'); P.p(3, 13, 'f'); P.p(8, 12, 'y'); P.p(13, 13, 'f');
        } },
        havoc_box: { cat: 'tactical', draw: P => {
            P.r(0, 3, 16, 11, 'S'); P.r(1, 4, 14, 9, 's'); for (let x = 1; x < 15; x += 3) P.r(x, 11, 2, 2, 'y');
            P.r(5, 5, 1, 4, 'r'); P.r(9, 5, 1, 4, 'r'); P.r(5, 7, 5, 1, 'r'); P.r(2, 5, 2, 2, 'c'); P.r(12, 5, 2, 2, 'c'); P.r(6, 1, 4, 2, 'S');
        } },
        havoc_equip: { cat: 'train', draw: P => {
            P.g(helm, 1, 4, { O: UI_PAL.x, s: UI_PAL.g, S: UI_PAL.s, r: UI_PAL.r });
            P.g(UIP.arrowUp, 9, 0, { A: UI_PAL.G });
        } }
    });
}
