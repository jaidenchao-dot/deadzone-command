// V11.6: PIXEL-ART UI ICONS & ACTION-BUTTON STYLE SYSTEM
// ---------------------------------------------------------------------------------------------------------------
// Every action button in the game (command grid, left controls, top bar, Control Panel, item actions, Tactical-Map
// missions) shows a purpose-built 16 x 16 pixel-art icon instead of an emoji. Like the rest of the game's art the
// icons are generated in code (no image files): each entry of UI_ICON_DEFS draws onto a 16 x 16 grid with the shared
// palette UI_PAL, then a dark 1-px outline is added automatically around the silhouette (that outline is what makes
// every icon read on any button background). Icons are rendered ONCE, on first use, into an 18 x 18 canvas and cached
// as a data URL (UI_ICON_CACHE) — a rebuilt command grid only re-uses those strings.
//
// STYLE GUIDE for new icons (keep the family consistent):
//   • 16 x 16, side view for vehicles / buildings (ground vehicles face RIGHT, helicopters' noses LEFT), jets from above nose UP
//   • 2–4 colours from UI_PAL per icon + the automatic outline; light colour on top, dark shade at the bottom edge
//   • one clear silhouette; modifiers (take off / land / upgrade / add / cancel) are corner badges (`badge()`)
//   • pick a `cat` — it sets the button's accent colour (UI_ICON_CATS) so related actions read as a group
// ADDING AN ACTION: give its command slot `icon: '<key>'`. If the key is new, add one line here:
//   my_key: { cat: 'support', draw: P => { ... } }
// An unknown key (or a stray emoji) never shows an emoji: it falls back to the stencilled 'generic' icon.
// Static buttons in index.html get their icon with `data-px-icon="<key>"` (applyPixelIcons inserts it).
'use strict';

const UI_PAL = {
    k: '#12160f', x: '#262c30', w: '#ece6d2', W: '#b9b29a',
    g: '#b3bcc2', s: '#717d85', S: '#454e55',
    o: '#8aa64c', O: '#56692e', t: '#cdb47e', T: '#8e7a4c',
    y: '#f4bb35', Y: '#b37a16', r: '#e44a30', R: '#982c1b',
    G: '#6bdc74', E: '#2f8a3c', c: '#62d6e6', C: '#2a8796',
    b: '#5b9cf0', B: '#2d5ba0', h: '#dca46a', n: '#94623a', N: '#5a3a1e',
    f: '#ffa83c', F: '#e8602a', p: '#bf93f6', P: '#6e4aa8'
};
const UI_OUTLINE = '#0b0e0a';

// button accent per category (CSS reads data-cat on the button)
const UI_ICON_CATS = {
    control: '#9fb0bc', combat: '#e8553b', air: '#62d6e6', build: '#f4bb35', train: '#9cc25a', vehicle: '#c9a35a',
    support: '#6bdc74', upgrade: '#ffd45e', tactical: '#bf93f6', danger: '#ff6b4a', system: '#8fa3ad'
};

// ---- shared parts (row art: '.' = empty, letters = UI_PAL) -----------------------------------------------------
const UIP = {
    helmet: ['..OOO..', '.OoooO.', 'OoooooO', 'OOOOOOO', '.hhhhh.', '.hxhxh.', '..hhh..'],
    troop: ['...OOO....', '..OoooO...', '.OoooooO..', '.OOOOOOO..', '..hhhhh...', '..hxhxh...', '...hhh....', '.OoooooO..', 'OoooooooO.', 'OoooooooO.', 'OoooooooO.'],
    heli: ['SSSSSSSSSSSSS.', '......S.......', '...ooooooo....', '..occoooooooooo', '.occcoooooo..O.', '.oooooooooo..O.', '..OOOOOOO.....', '..S.....S.....', '.SSSSSSSSS....'],
    jet: ['.......s.......', '......sgs......', '......sgs......', '.....sgggs.....', 'sssssgggggsssss', 'sgggggggggggggs', 'sssssgggggsssss', '....S.sgs.S....', '....S.sgs.S....', '.....ssgss.....', '....sgggggs....', '....sssssss....'],
    crate: ['tttttttttt', 'tTTTTTTTTt', 'tTtTTTTtTt', 'tTTtTTtTTt', 'tTTTttTTTt', 'tTTTttTTTt', 'tTTtTTtTTt', 'tTtTTTTtTt', 'tTTTTTTTTt', 'TTTTTTTTTT'],
    wrench: ['.gg......', 'gs.g.....', 'g..g.....', '.ggsg....', '....sg...', '.....sg..', '......sg.', '.......sg', '........s'],
    bricks: ['nnnNnnnnNnnnnNnn', 'NNNNNNNNNNNNNNNN', 'nnNnnnnNnnnnNnnn', 'NNNNNNNNNNNNNNNN', 'nnnNnnnnNnnnnNnn', 'NNNNNNNNNNNNNNNN'],
    shell: ['..y..', '.yyy.', '.yyy.', 'yyyyy', 'YYYYY', 'yyyyy', 'yyyyy', 'yyyyy', 'yyyyy', 'YYYYY', 'nnnnn'],
    missile: ['..r..', '.rrr.', '.www.', '.www.', '.www.', '.www.', '.www.', '.www.', 'sw.ws', 'sw.ws', 's...s'],
    radio: ['.......S.', '.......S.', '.......S.', 'ooooooooo', 'oxxxxoOOo', 'oxGGxoOOo', 'oxxxxoooo', 'oooooOsOo', 'oooooOOOo', 'OOOOOOOOO'],
    arrowUp: ['...A...', '..AAA..', '.AAAAA.', 'AAAAAAA', '..AAA..', '..AAA..', '..AAA..'],
    plus: ['..A..', '..A..', 'AAAAA', '..A..', '..A..'],
    cross: ['A...A', '.A.A.', '..A..', '.A.A.', 'A...A'],
    check: ['......A', '.....AA', 'A...AA.', 'AA.AA..', '.AAA...', '..A....'],
    star: ['....A....', '....A....', '...AAA...', 'AAAAAAAAA', '.AAAAAAA.', '..AAAAA..', '..AA.AA..', '.AA...AA.', '.A.....A.']
};

const WX_CLOUD = ['.....gggg.......', '....gggggg.gg...', '..gggggggggggg..', '.gggggggggggggg.', 'gggggggggggggggg', 'gggggggggggggggg', '.ssssssssssssss.'];

// painter for one 16 x 16 icon (all coordinates are icon pixels; drawn with a 1-px margin for the outline)
function uiPainter(ctx) {
    const P = {
        c(v) { return UI_PAL[v] || v; },
        r(x, y, w, h, col) { ctx.fillStyle = P.c(col); ctx.fillRect(x + 1, y + 1, w, h); },
        p(x, y, col) { P.r(x, y, 1, 1, col); },
        g(rows, dx = 0, dy = 0, map) {
            for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
                const ch = rows[y][x];
                if (ch === '.' || ch === ' ') continue;
                const col = map && map[ch] !== undefined ? map[ch] : UI_PAL[ch];
                if (col) P.p(dx + x, dy + y, col);
            }
        },
        // mirrored row art (vehicle facing right, etc.)
        gx(rows, dx = 0, dy = 0, map) { P.g(rows.map(r => r.split('').reverse().join('')), dx, dy, map); },
        line(x0, y0, x1, y1, col) {
            x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);   // V14: whole pixels only (a fractional end never matched -> endless loop)
            let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, e = dx + dy;
            for (;;) { P.p(x0, y0, col); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
        },
        // filled shape by predicate; `edge` colours the pixels on the shape's border
        shape(x0, y0, w, h, inside, fill, edge) {
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                if (!inside(x, y)) continue;
                const border = edge && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1) || x === 0 || y === 0 || x === w - 1 || y === h - 1);
                P.p(x0 + x, y0 + y, border ? edge : fill);
            }
        },
        disc(cx, cy, rad, fill, edge) { const s = Math.ceil(rad * 2) + 1; P.shape(Math.round(cx - rad), Math.round(cy - rad), s, s, (x, y) => Math.hypot(x - rad, y - rad) <= rad + 0.2, fill, edge); },
        ring(cx, cy, rad, col, th = 1) { const s = Math.ceil(rad * 2) + 1; P.shape(Math.round(cx - rad), Math.round(cy - rad), s, s, (x, y) => { const d = Math.hypot(x - rad, y - rad); return d <= rad + 0.2 && d > rad - th + 0.2; }, col); },
        oct(x, y, s, cut, fill, edge) { const m = s - 1; P.shape(x, y, s, s, (a, b) => a >= 0 && b >= 0 && a <= m && b <= m && a + b >= cut && (m - a) + b >= cut && a + (m - b) >= cut && (m - a) + (m - b) >= cut, fill, edge); },
        dash(x, y, w, h, col) { for (let i = 0; i < w; i++) if ((i >> 1) % 2 === 0) { P.p(x + i, y, col); P.p(x + i, y + h - 1, col); } for (let j = 0; j < h; j++) if ((j >> 1) % 2 === 0) { P.p(x, y + j, col); P.p(x + w - 1, y + j, col); } },
        // corner badge (bottom right unless placed): 'up' 'down' 'plus' 'x' 'check' 'star' 'medic'
        badge(kind, x = 9, y = 9) {
            const map = {
                up: [UIP.arrowUp, 'G'], down: [UIP.arrowUp.slice().reverse(), 'y'], plus: [UIP.plus, 'G'], x: [UIP.cross, 'r'],
                check: [UIP.check, 'G'], star: [UIP.star, 'y']
            }[kind];
            if (kind === 'medic') { P.r(x, y, 7, 7, 'w'); P.r(x + 3, y + 1, 1, 5, 'r'); P.r(x + 1, y + 3, 5, 1, 'r'); return; }
            if (map) P.g(map[0], x, y, { A: UI_PAL[map[1]] });
        },
        waves(x, y, col = 'c') { P.p(x, y + 2, col); P.p(x + 1, y + 1, col); P.p(x + 1, y + 3, col); P.p(x + 3, y, col); P.p(x + 3, y + 4, col); P.p(x + 4, y + 1, col); P.p(x + 4, y + 2, col); P.p(x + 4, y + 3, col); P.p(x + 2, y + 2, col); },
        bracket(col = 'y') { [[0, 0, 1, 1], [15, 0, -1, 1], [0, 15, 1, -1], [15, 15, -1, -1]].forEach(([x, y, sx, sy]) => { P.p(x, y, col); P.p(x + sx, y, col); P.p(x + 2 * sx, y, col); P.p(x, y + sy, col); P.p(x, y + 2 * sy, col); }); }
    };
    return P;
}

// ---- vehicle / building / unit row art ----------------------------------------------------------------------------
const UIV = {
    humvee: ['.......S........', '......SSSS......', '...oooooooooo...', '..occoccoooooo..', 'oooooooooooooooo', 'OOOOOOOOOOOOOOOO', '..xsx......xsx..', '..xxx......xxx..'],
    mrap: ['...oooooooooo...', '..occocccooooo..', '..occocccooooo..', '.ooooooooooooooo', '.ooooooooooooooo', '..OOOOOOOOOOOOO.', '...OOOOOOOOOOO..', '...xsx.....xsx..', '...xxx.....xxx..'],
    stryker: ['........SS......', '.......SSSSSS...', '..oooooooooooo..', '.occoooooooooooo', 'oooooooooooooooo', 'OOOOOOOOOOOOOOOO', '.xsx.xsx.xsx.xsx', '.xxx.xxx.xxx.xxx'],
    bradley: ['......oooo......', '.....ooooosssss.', '..oooooooooooo..', '.oooooooooooooo.', 'oooooootttoooooo', 'OOOOOOOOOOOOOOOO', 'SxSxSxSxSxSxSxSS', '.SSSSSSSSSSSSSS.'],
    abrams: ['....oooooo......', '...ooooooossssss', '..ooooooooo.....', '.oooooooooooooo.', 'OOOOOOOOOOOOOOOO', 'SxSxSxSxSxSxSxSx', '.SSSSSSSSSSSSSS.'],
    rockettruck: ['..........rr....', '........ssssr...', '......ssssss....', 'ooo..sssss......', 'occoooooooooooo.', 'occoooooooooooo.', 'OOOOOOOOOOOOOOOO', '.xsx......xsxxsx', '.xxx......xxxxxx'],
    flameapc: ['......ooooo.....', '.....ooooooo....', '..oooooooooooo..', '.ooooooooooooooo', 'oooooooooooooooo', 'OOOOOOOOOOOOOOOO', 'SxSxSxSxSxSxSxSS', '.SSSSSSSSSSSSSS.'],
    supplytruck: ['......tttttttttt', '.ooo..tTTTwTTTTt', 'occo..tTTwwwTTTt', 'occo..tTTTwTTTTt', 'oooooottttttttt', 'OOOOOOOOOOOOOOOO', '.xsx.......xsxx.', '.xxx.......xxxx.'],
    heavysupply: ['.....ttttt.ttttt', '.oo..tTwTt.tTwTt', 'occo.twwwt.twwwt', 'occo.tTwTt.tTwTt', 'oooooooooooooooo', 'OOOOOOOOOOOOOOOO', '.xsx...xsx.xsxxs', '.xxx...xxx.xxxxx'],
    trackedsupply: ['......tttttttt..', '..oo..tTTwTTTt..', '.occo.tTwwwTTt..', '.occo.tTTwTTTt..', 'oooooooooooooooo', 'OOOOOOOOOOOOOOOO', 'SxSxSxSxSxSxSxSS', '.SSSSSSSSSSSSSS.'],
    apache: ['SSSSSSSSSSSSSS.', '......S........', '...SSSSS.......', '..Sccssssssssss', '.Sccsssss....S.', '..SSSSSSS....S.', '.rr.ss.rr......', '..S.....S......', '.SSSSSSSSS.....'],
    chinook: ['SSSSSSS..SSSSSSS', '..S.........S...', '.oooooooooooooo.', 'occoooooooooooooo', 'oooooooooooooooo', '.OOOOOOOOOOOOOO.', '..S.S......S.S..', '.SSSSS....SSSSS.']
};

const UI_ICON_DEFS = {
    generic: { cat: 'control', draw: P => { P.oct(1, 1, 14, 3, 'S', 'x'); P.g(['A....', 'AA...', 'AAA..', 'AAAA.', 'AAA..', 'AA...', 'A....'], 6, 4, { A: UI_PAL.y }); } },

    // ---------------- movement & control
    move: { cat: 'control', draw: P => { P.g(['......A......', '.....AAA.....', '....AAAAA....', '...AAAAAAA...', '......A......', '......A......'], 1, 1, { A: UI_PAL.G }); P.ring(7, 10, 4, 'G'); P.r(7, 10, 1, 1, 'w'); } },
    stop: { cat: 'control', draw: P => { P.oct(1, 1, 14, 4, 'r', 'R'); P.r(4, 7, 8, 2, 'w'); P.r(4, 9, 8, 1, 'W'); } },
    hold: { cat: 'control', draw: P => { P.shape(2, 1, 12, 14, (x, y) => x >= 0 && x < 12 && y >= 0 && (y < 7 ? true : Math.abs(x - 5.5) <= 5.5 - (y - 6) * 0.75), 'b', 'B'); P.r(4, 5, 8, 2, 'w'); P.r(4, 9, 8, 2, 'w'); } },
    pursue_on: { cat: 'combat', draw: P => { P.g(UIP.helmet, 0, 5); P.g(['A...', 'AA..', '.AA.', '..AA', '.AA.', 'AA..', 'A...'], 8, 5, { A: UI_PAL.G }); P.g(['A...', 'AA..', '.AA.', '..AA', '.AA.', 'AA..', 'A...'], 12, 5, { A: UI_PAL.G }); P.r(0, 13, 7, 1, 'G'); } },
    pursue_off: { cat: 'control', draw: P => { P.g(UIP.helmet, 1, 3); P.r(1, 11, 7, 2, 'S'); P.r(11, 2, 2, 12, 's'); P.r(9, 13, 6, 2, 'S'); P.r(10, 6, 4, 1, 'g'); } },
    strict: { cat: 'combat', draw: P => { P.ring(7.5, 7.5, 6, 'w'); P.r(7, 0, 2, 5, 'w'); P.r(7, 11, 2, 5, 'w'); P.r(0, 7, 5, 2, 'w'); P.r(11, 7, 5, 2, 'w'); P.r(7, 7, 2, 2, 'r'); } },
    zone_repair: { cat: 'support', draw: P => { P.dash(0, 0, 16, 16, 'b'); P.g(UIP.wrench, 3, 3); } },
    zone_food: { cat: 'support', draw: P => { P.dash(0, 0, 16, 16, 'y'); P.g(['..nn..', '.nNNn.', 'tttttt', 'tTTTTt', 'tTwwTt', 'tTwwTt', 'tTTTTt', 'tttttt'], 5, 4); } },
    group: { cat: 'control', draw: P => { P.g(UIP.helmet, 0, 6); P.g(UIP.helmet, 5, 3); P.badge('plus', 11, 0); } },
    form_line: { cat: 'control', draw: P => { [1, 6, 11].forEach(x => P.r(x, 6, 4, 4, 'o')); [1, 6, 11].forEach(x => P.r(x, 9, 4, 1, 'O')); P.r(0, 13, 16, 1, 'y'); } },
    form_wedge: { cat: 'control', draw: P => { P.r(6, 1, 4, 4, 'o'); P.r(2, 6, 4, 4, 'o'); P.r(10, 6, 4, 4, 'o'); P.r(0, 11, 3, 4, 'o'); P.r(13, 11, 3, 4, 'o'); } },
    form_box: { cat: 'control', draw: P => { P.dash(1, 1, 14, 14, 'y'); [[2, 2], [10, 2], [2, 10], [10, 10]].forEach(([x, y]) => P.r(x, y, 4, 4, 'o')); } },
    // Formation System Revamp: custom formations (free dot pattern + star) and the Formation Editor (slots + pencil)
    form_custom: { cat: 'control', draw: P => { P.r(1, 2, 4, 4, 'o'); P.r(9, 0, 4, 4, 'o'); P.r(4, 8, 4, 4, 'o'); P.r(0, 12, 3, 3, 'O'); P.badge('star', 9, 9); } },
    form_edit: { cat: 'control', draw: P => { [[0, 0], [5, 0], [0, 5]].forEach(([x, y]) => P.r(x, y, 3, 3, 'o')); P.line(14, 3, 6, 11, 'y'); P.line(13, 2, 5, 10, 'y'); P.line(15, 4, 7, 12, 'O'); P.p(4, 12, 'W'); P.p(5, 12, 'W'); P.p(4, 11, 'W'); } },

    // ---------------- aircraft actions
    takeoff: { cat: 'air', draw: P => { P.g(UIP.heli, 0, 7); P.badge('up', 9, 0); } },
    land: { cat: 'air', draw: P => { P.g(UIP.heli, 0, 0); P.g(UIP.arrowUp.slice().reverse(), 9, 8, { A: UI_PAL.y }); P.r(0, 15, 9, 1, 'y'); P.r(2, 12, 1, 3, 'W'); P.r(6, 12, 1, 3, 'W'); P.r(3, 13, 3, 1, 'W'); } },
    rappel: { cat: 'air', draw: P => { P.g(UIP.heli, 1, 0); P.line(7, 9, 7, 15, 'n'); P.g(['.h.', 'ooo', '.o.', 'O.O'], 8, 11); } },
    rope_pickup: { cat: 'air', draw: P => { P.line(7, 0, 7, 9, 'n'); P.g(['.ss.', 's..s', '...s', '..s.', '.ss.'], 5, 9); P.badge('up', 9, 0); P.g(['.h.', 'ooo', 'O.O'], 1, 12); } },
    unload: { cat: 'air', draw: P => { P.r(0, 2, 9, 12, 'O'); P.r(1, 3, 7, 10, 'x'); P.r(1, 3, 2, 10, 'o'); P.g(['...A...', '...AA..', 'AAAAAA.', 'AAAAAAA', 'AAAAAA.', '...AA..', '...A...'], 8, 5, { A: UI_PAL.G }); } },
    airstrike: { cat: 'tactical', draw: P => { P.g(UIP.jet, 0, 0); P.p(4, 7, 'S'); P.p(10, 7, 'S'); P.line(7, 13, 7, 15, 'f'); P.p(5, 14, 'y'); P.p(9, 15, 'y'); } },
    cooldown: { cat: 'control', draw: P => { P.r(2, 0, 12, 2, 'n'); P.r(2, 14, 12, 2, 'n'); P.g(['wwwwwwwwww', '.wyyyyyyw.', '..wyyyyw..', '...wyyw...', '....ww....', '....ww....', '...w..w...', '..w....w..', '.w..yy..w.', 'wwyyyyyyww'], 3, 2); P.r(3, 2, 1, 10, 'W'); } },
    warning: { cat: 'danger', draw: P => { P.shape(0, 1, 16, 14, (x, y) => x >= 0 && x < 16 && y >= 0 && y < 14 && Math.abs(x - 7.5) <= (y + 1) * 0.56, 'y', 'Y'); P.r(7, 5, 2, 5, 'x'); P.r(7, 11, 2, 2, 'x'); } },

    // ---------------- support / logistics / medical
    return_hq: { cat: 'support', draw: P => { P.r(1, 7, 10, 8, 'S'); P.r(2, 8, 8, 6, 's'); P.r(5, 10, 2, 5, 'x'); P.r(5, 1, 1, 6, 'g'); P.r(6, 1, 4, 3, 'r'); P.g(['A...', 'AA..', 'AAA.', 'AAAA', 'AAA.', 'AA..', 'A...'].map(r => r.split('').reverse().join('')), 12, 7, { A: UI_PAL.G }); } },
    treat: { cat: 'support', draw: P => { P.line(2, 13, 4, 11, 'g'); P.g(['....ww', '...wGw', '..wGGw', '.wGGw.', 'wGGw..', 'www...'], 4, 5); P.line(10, 5, 13, 2, 's'); P.r(12, 0, 3, 1, 's'); P.r(14, 0, 1, 3, 's'); P.badge('medic', 0, 0); } },
    call_medic: { cat: 'support', draw: P => { P.badge('medic', 1, 5); P.r(0, 4, 9, 1, 'W'); P.waves(10, 1, 'c'); P.disc(12, 12, 3, 'G', 'E'); P.r(12, 10, 1, 5, 'k'); P.r(10, 12, 5, 1, 'k'); } },
    repair: { cat: 'support', draw: P => { P.g(['.ggg......', 'gs..g.....', 'g...g.....', 'g..gs.....', '.ggsss....', '.....ss...', '......ss..', '.......ss.', '........ss', '.........s'], 2, 2); P.line(4, 5, 13, 14, 's'); P.line(5, 5, 14, 14, 'g'); } },
    repair_wall: { cat: 'support', draw: P => { P.g(UIP.bricks, 0, 10); P.g(UIP.wrench, 6, 0); } },
    call_mechanic: { cat: 'support', draw: P => { P.g(UIP.wrench, 0, 6); P.waves(9, 1, 'y'); P.waves(9, 8, 'y'); } },
    install_radio: { cat: 'tactical', draw: P => { P.g(UIP.radio, 0, 5); P.g(UIP.arrowUp.slice().reverse(), 9, 0, { A: UI_PAL.y }); P.g(['.gg', 'g.g', '.gs', '..s'], 12, 11); } },
    resupply: { cat: 'support', draw: P => { P.r(0, 7, 16, 8, 'O'); P.r(1, 8, 14, 6, 'o'); P.r(1, 10, 14, 1, 'O'); [2, 5, 8, 11].forEach(x => { P.r(x, 1, 2, 6, 'y'); P.r(x, 1, 2, 2, 'f'); P.p(x, 6, 'Y'); }); P.r(6, 12, 4, 1, 'y'); } },
    transfer: { cat: 'support', draw: P => { P.g(UIP.crate.slice(0, 6).map(r => r.slice(0, 6)), 0, 9); P.g(UIP.crate.slice(0, 6).map(r => r.slice(0, 6)), 10, 9); P.g(['..A.........', '.AAAAAAAAAAA', '..A.........'], 2, 1, { A: UI_PAL.c }); P.g(['.........A..', 'AAAAAAAAAAA.', '.........A..'], 2, 5, { A: UI_PAL.G }); } },
    refill: { cat: 'support', draw: P => { P.g(UIP.crate, 0, 6); P.badge('up', 9, 0); } },
    refill_supply: { cat: 'support', draw: P => { P.g(UIV.supplytruck, 0, 7); P.badge('plus', 11, 0); P.r(0, 1, 8, 4, 'S'); P.r(1, 2, 6, 2, 's'); P.r(3, 0, 2, 1, 'r'); } },
    deploy_item: { cat: 'tactical', draw: P => { P.g(UIP.crate, 0, 6); P.g(['.rrr.', 'rrwrr', 'rwwwr', 'rrwrr', '.rrr.', '..r..', '..r..'], 10, 0); } },
    equip: { cat: 'tactical', draw: P => { P.g(UIP.radio, 0, 6); P.badge('check', 9, 0); } },
    unequip: { cat: 'tactical', draw: P => { P.g(UIP.radio, 0, 6); P.g(['...A...', '..AAA..', '.AAAAA.', 'AAAAAAA', '.......', 'AAAAAAA'], 9, 0, { A: UI_PAL.y }); } },
    drop: { cat: 'tactical', draw: P => { P.g(UIP.arrowUp.slice().reverse(), 4, 0, { A: UI_PAL.y }); P.g(UIP.crate.slice(0, 6), 3, 8); P.r(0, 15, 16, 1, 'n'); } },
    store_hq: { cat: 'tactical', draw: P => { UI_ICON_DEFS.return_hq.draw(P); } },

    // ---------------- fire support / tactical
    tacmap: { cat: 'tactical', draw: P => { P.g(['tttttTTTTTtttttt', 'tTTtTttttTtTTTTt', 'ttTtTtttTTttTTtt', 'tTTTTTttTtttTttt', 'ttttTtttTTTTTttt', 'tTttTTTTTtttTTtt', 'tTTtttttTttttTtt', 'ttTTTttTTtTTTTTt', 'tttttTTTtttTtttt', 'TTTTTTTTTTTTTTTT'], 0, 4); P.r(5, 4, 1, 10, 'T'); P.r(10, 4, 1, 10, 'T'); P.g(['.rrr.', 'rrwrr', 'rrrrr', '.rrr.', '..r..'], 10, 0); P.p(3, 9, 'b'); P.p(4, 9, 'b'); } },
    missile: { cat: 'tactical', draw: P => { P.g(['.........rr.', '........rrrr', '.......wwrr.', '......wwww..', '.....wwww...', '....wwwg....', '..s.wwg.....', '.sswwg......', '..swg.......', '.ssss.......', 'yf.s........', 'fF..........'], 2, 0); P.g(['f.', 'Ff'], 0, 13); P.p(2, 12, 'y'); } },
    barrage: { cat: 'combat', draw: P => { P.g(UIP.shell, 5, 3); P.ring(7.5, 7.5, 7, 'c'); P.r(5, 0, 6, 2, 'k'); P.g(['AA..', '.AA.', 'AAAA'], 0, 0, { A: UI_PAL.c }); } },
    salvo: { cat: 'combat', draw: P => { P.ring(7.5, 7.5, 7, 'r'); P.r(7, 0, 2, 3, 'r'); P.r(7, 13, 2, 3, 'r'); P.r(0, 7, 3, 2, 'r'); P.r(13, 7, 3, 2, 'r'); P.g(UIP.shell.slice(0, 9), 6, 4); } },
    cease_fire: { cat: 'danger', draw: P => { P.g(UIP.shell, 2, 3); P.g(['A....A', 'AA..AA', '.AAAA.', '..AA..', '.AAAA.', 'AA..AA', 'A....A'], 9, 8, { A: UI_PAL.r }); } },
    hold_fire_on: { cat: 'danger', draw: P => { P.g(UIP.shell, 2, 2); P.oct(8, 8, 8, 2, 'r', 'R'); P.r(9, 11, 6, 2, 'w'); } },
    hold_fire_off: { cat: 'combat', draw: P => { P.g(UIP.shell, 2, 2); P.r(4, 0, 1, 2, 'f'); P.badge('check', 9, 9); } },
    // V14: Allow Friendly Fire (artillery) — OFF = friendlies protected (helmet + check), ON = risk accepted (helmet + red X, blast)
    guidebook: { cat: 'system', draw: P => { P.r(1, 2, 14, 12, 'T'); P.r(2, 1, 6, 12, 'w'); P.r(8, 1, 6, 12, 'w'); P.r(7, 1, 2, 13, 's'); P.r(3, 3, 3, 1, 's'); P.r(3, 5, 4, 1, 's'); P.r(3, 7, 3, 1, 's'); P.r(10, 3, 3, 1, 's'); P.r(9, 5, 4, 1, 's'); P.r(10, 7, 3, 1, 's'); P.r(11, 9, 2, 6, 'r'); P.r(11, 14, 1, 1, 'R'); } },   // V14 (guidebook)
    ff_off: { cat: 'support', draw: P => { P.g(UIP.shell, 1, 1); P.g(UIP.helmet, 8, 2); P.badge('check', 8, 10); } },
    // Humvee crew update: COMBAT MODE — a side window, glazed (up) / lowered with a rifle out (down)
    win_up: { cat: 'vehicle', draw: P => { P.r(0, 2, 14, 11, 'O'); P.r(1, 3, 12, 9, 'S'); P.r(2, 4, 10, 7, 'C'); P.r(2, 4, 10, 3, 'c'); P.r(3, 5, 1, 3, 'w'); P.r(5, 5, 1, 1, 'w'); P.badge('up', 9, 9); } },
    win_down: { cat: 'combat', draw: P => { P.r(0, 2, 14, 11, 'O'); P.r(1, 3, 12, 9, 'S'); P.r(2, 4, 10, 7, 'k'); P.r(2, 9, 10, 2, 'c'); P.g(UIP.helmet.slice(0, 4), 3, 5); P.r(6, 6, 10, 2, 'x'); P.r(7, 6, 9, 1, 's'); P.p(15, 5, 'f'); P.badge('down', 0, 9); } },
    ff_on: { cat: 'danger', draw: P => { P.g(UIP.shell, 1, 1); P.g(UIP.helmet, 8, 2); P.r(6, 0, 1, 1, 'f'); P.r(7, 1, 1, 1, 'f'); P.r(13, 0, 1, 1, 'f'); P.badge('x', 9, 10); } },
    converge: { cat: 'tactical', draw: P => { P.ring(7.5, 7.5, 7, 'f'); P.ring(7.5, 7.5, 4, 'f'); P.r(7, 7, 2, 2, 'r'); } },
    saturate: { cat: 'tactical', draw: P => { [[7, 7], [7, 1], [7, 13], [2, 4], [12, 4], [2, 10], [12, 10]].forEach(([x, y]) => { P.r(x, y, 2, 2, 'f'); P.p(x, y, 'y'); }); } },
    line: { cat: 'tactical', draw: P => { [1, 5, 9, 13].forEach(x => { P.r(x, 6, 2, 3, 'f'); P.p(x, 6, 'y'); }); P.r(0, 11, 16, 1, 's'); } },
    column: { cat: 'tactical', draw: P => { [1, 5, 9, 13].forEach(y => { P.r(6, y, 3, 2, 'f'); P.p(6, y, 'y'); }); P.r(11, 0, 1, 16, 's'); } },
    ring: { cat: 'tactical', draw: P => { for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, x = Math.round(7 + Math.cos(a) * 6), y = Math.round(7 + Math.sin(a) * 6); P.r(x, y, 2, 2, 'f'); P.p(x, y, 'y'); } } },
    intel: { cat: 'tactical', draw: P => { P.r(7, 4, 2, 11, 's'); P.r(4, 14, 8, 2, 'S'); P.disc(7.5, 3, 2, 'c', 'C'); P.waves(11, 0, 'c'); P.g(['....A', '...A.', '.A.A.', '...A.', '....A'].map(r => r.split('').reverse().join('')), 0, 0, { A: UI_PAL.c }); } },
    ops_intel: { cat: 'tactical', draw: P => { P.r(2, 1, 12, 15, 'n'); P.r(3, 3, 10, 12, 'w'); P.r(5, 0, 6, 3, 's'); [5, 8, 11].forEach(y => { P.r(4, y, 2, 2, 'G'); P.r(7, y, 5, 1, 'S'); }); } },

    // ---------------- structures, upgrades & research
    upgrade: { cat: 'upgrade', draw: P => { const ch = ['......A......', '.....AAA.....', '....AAAAA....', '...AAA.AAA...', '..AAA...AAA..', '.AAA.....AAA.']; P.g(ch, 1, 1, { A: UI_PAL.y }); P.g(ch, 1, 7, { A: UI_PAL.y }); P.r(5, 13, 6, 2, 'Y'); } },
    max_tier: { cat: 'upgrade', draw: P => { P.g(['.......A.......', '......AAA......', '......AAA......', '.....AAAAA.....', 'AAAAAAAAAAAAAAA', '.AAAAAAAAAAAAA.', '...AAAAAAAAA...', '....AAAAAAA....', '...AAAAAAAAA...', '...AAAA.AAAA...', '..AAA.....AAA..', '..AA.......AA..', '.A...........A.'], 0, 1, { A: UI_PAL.y }); P.r(7, 5, 1, 4, 'w'); } },
    tech_tree: { cat: 'upgrade', draw: P => { P.line(3, 8, 8, 3, 'g'); P.line(3, 8, 8, 13, 'g'); P.line(8, 3, 13, 3, 'g'); P.line(8, 13, 13, 13, 'g'); P.line(8, 3, 8, 13, 's'); [[1, 6, 'y'], [6, 1, 'c'], [6, 11, 'c'], [11, 1, 'G'], [11, 11, 'G']].forEach(([x, y, c]) => P.r(x, y, 4, 4, c)); } },
    // V13: Data Logs (Control Panel) — an intelligence dossier: folder, typed sheet, red CLASSIFIED stamp
    data_logs: { cat: 'system', draw: P => { P.r(0, 1, 6, 2, 'T'); P.r(0, 2, 16, 13, 'T'); P.r(2, 0, 12, 11, 'w'); P.r(4, 2, 8, 1, 's'); P.r(4, 4, 6, 1, 's'); P.r(4, 6, 8, 1, 's'); P.r(4, 8, 4, 1, 's'); P.r(0, 9, 16, 7, 't'); P.r(0, 15, 16, 1, 'T'); P.r(9, 11, 6, 3, 'r'); P.r(10, 12, 4, 1, 'R'); P.r(2, 11, 2, 2, 'G'); } },
    control_panel: { cat: 'system', draw: P => { P.r(0, 3, 16, 12, 'S'); P.r(1, 4, 14, 10, 's'); P.r(2, 5, 7, 5, 'x'); P.r(3, 6, 5, 1, 'G'); P.r(3, 8, 3, 1, 'G'); P.disc(12, 7, 1.5, 'y', 'Y'); P.r(10, 11, 5, 2, 'r'); P.r(2, 11, 2, 2, 'c'); P.r(5, 11, 2, 2, 'y'); P.r(6, 0, 4, 3, 'S'); } },
    gate_toggle: { cat: 'build', draw: P => { P.r(0, 2, 3, 14, 'S'); P.r(13, 2, 3, 14, 'S'); [4, 7, 10].forEach(x => P.r(x, 4, 2, 12, 's')); P.g(['yxyxyxyxyxyxyxyx'], 0, 1); P.g(['A........A', 'AA......AA', 'AAAA..AAAA'].map(r => r.replace(/A/g, 'A')), 3, 7, { A: UI_PAL.G }); } },
    select_turret: { cat: 'build', draw: P => { P.bracket('y'); P.disc(7, 8, 4, 'o', 'O'); P.r(9, 7, 6, 2, 's'); P.r(3, 11, 9, 2, 'S'); } },
    select_wall: { cat: 'build', draw: P => { P.bracket('y'); P.g(UIP.bricks.map(r => r.slice(0, 12)), 2, 5); } },
    dismantle: { cat: 'danger', draw: P => { P.g(['nnnN.nnnNnnn', 'NNN..NNNNNNN', 'nNn....nNnnn', 'NN.....NNNNN', 'n......nnNnn'], 0, 11); P.r(5, 9, 2, 2, 'n'); P.r(3, 7, 1, 1, 'N'); P.line(8, 9, 14, 3, 'n'); P.r(11, 0, 5, 3, 'g'); P.r(11, 2, 5, 1, 's'); P.g(['.f.', 'fyf', '.f.'], 1, 3); } },

    // ---------------- build menu (structures)
    b_collector: { cat: 'build', draw: P => { P.g(['......S......', '.....S.S.....', '.....SSS.....', '....S...S....', '....SSSSS....', '...S.....S...', '...SSSSSSS...', '..S.......S..', '..SSSSSSSSS..'], 0, 0); P.r(10, 9, 6, 7, 'Y'); P.r(10, 9, 6, 1, 'y'); P.r(10, 12, 6, 1, 'k'); P.r(0, 13, 10, 3, 'x'); P.r(5, 9, 2, 5, 'k'); } },
    b_barracks: { cat: 'build', draw: P => { P.g(['.....oooooo.....', '...oooooooooo...', '.oooooooooooooo.', 'OOOOOOOOOOOOOOOO'], 0, 3); P.r(1, 7, 14, 8, 'o'); P.r(1, 14, 14, 1, 'O'); P.r(6, 10, 4, 5, 'x'); P.r(2, 9, 3, 2, 'c'); P.r(11, 9, 3, 2, 'c'); P.g(UIP.star, 4, 0, { A: UI_PAL.y }); } },
    b_battalionhq: { cat: 'build', draw: P => { P.r(1, 8, 14, 8, 'S'); P.r(2, 9, 12, 6, 's'); P.r(6, 11, 4, 5, 'x'); P.r(3, 10, 2, 2, 'c'); P.r(11, 10, 2, 2, 'c'); P.r(7, 0, 1, 8, 'g'); P.r(8, 0, 6, 4, 'r'); P.r(8, 2, 6, 1, 'w'); } },
    b_motorpool: { cat: 'build', draw: P => { P.g(['..SSSSSSSSSSSS..', '.SSSSSSSSSSSSSS.', 'SSSSSSSSSSSSSSSS'], 0, 1); P.r(1, 4, 14, 12, 's'); for (let y = 6; y < 15; y += 2) P.r(3, y, 10, 1, 'g'); P.r(3, 5, 10, 1, 'S'); P.g(['yxyxyxyxyxyxyx'], 1, 15); } },
    b_armory: { cat: 'build', draw: P => { P.g(['....gggg....', '.....ss.....', '.....ss.....', '....s..s....', '...s....s...', '..s.GGGG.s..', '.sGGGGGGGGs.', 'sGGGwGGGGGGs', 'sGGGGGGwGGGs', '.ssssssssss.'], 0, 4); P.g(UIP.shell.slice(0, 9), 11, 5); } },
    b_artillery: { cat: 'build', draw: P => { P.line(4, 10, 15, 1, 'S'); P.line(4, 9, 14, 1, 's'); P.line(5, 10, 15, 2, 'S'); P.r(2, 9, 7, 3, 'O'); P.disc(4, 12, 3, 'x', 'S'); P.p(4, 12, 'g'); P.line(7, 12, 13, 15, 'O'); } },
    b_silo: { cat: 'build', draw: P => { P.r(0, 12, 16, 4, 'S'); P.r(1, 13, 14, 2, 's'); P.r(2, 2, 2, 10, 'S'); P.r(12, 2, 2, 10, 'S'); P.g(UIP.missile, 5, 0, { s: UI_PAL.S }); P.r(4, 6, 8, 1, 'Y'); } },
    b_turret: { cat: 'build', draw: P => { P.r(2, 11, 12, 5, 'S'); P.r(3, 12, 10, 3, 's'); P.disc(7, 7, 4.5, 'o', 'O'); P.r(10, 6, 6, 2, 'S'); P.r(5, 5, 2, 1, 'w'); } },
    // V11.7: turret specializations (mount + the weapon that defines each one)
    ts_normal: { cat: 'upgrade', draw: P => { P.r(1, 12, 13, 4, 'S'); P.r(2, 13, 11, 2, 's'); P.r(3, 5, 8, 7, 'O'); P.r(4, 6, 6, 5, 'o'); P.r(10, 7, 6, 3, 'x'); P.r(11, 7, 2, 3, 's'); P.r(4, 6, 2, 1, 'w'); P.badge('up', 0, 0); } },
    ts_minigun: { cat: 'upgrade', draw: P => { P.r(1, 12, 13, 4, 'S'); P.r(2, 13, 11, 2, 's'); P.r(1, 5, 7, 7, 'O'); P.r(2, 6, 5, 5, 'o'); P.r(8, 5, 8, 1, 'g'); P.r(8, 7, 8, 1, 's'); P.r(8, 9, 8, 1, 'g'); P.r(8, 11, 8, 1, 's'); P.r(10, 4, 1, 9, 'x'); P.r(14, 4, 1, 9, 'x'); P.r(2, 3, 4, 2, 'y'); } },
    ts_sniper: { cat: 'upgrade', draw: P => { P.r(1, 12, 13, 4, 'S'); P.r(2, 13, 11, 2, 's'); P.r(1, 7, 6, 5, 'O'); P.r(2, 8, 4, 3, 'o'); P.r(6, 8, 10, 1, 'x'); P.r(14, 7, 2, 3, 'x'); P.r(2, 5, 7, 2, 'x'); P.p(8, 5, 'b'); P.line(9, 2, 15, 2, 'w'); P.p(15, 1, 'w'); P.p(15, 3, 'w'); } },
    ts_laser: { cat: 'upgrade', draw: P => { P.r(1, 12, 13, 4, 'S'); P.r(2, 13, 11, 2, 's'); P.r(1, 5, 8, 7, 'g'); P.r(2, 6, 6, 5, 'w'); P.r(3, 7, 3, 3, 'b'); P.r(9, 7, 3, 3, 'x'); P.r(12, 8, 1, 1, 'r'); P.r(13, 8, 3, 1, 'r'); P.p(15, 7, 'f'); P.p(15, 9, 'f'); } },
    b_wall: { cat: 'build', draw: P => { P.g(UIP.bricks, 0, 4); P.g(UIP.bricks, 0, 10); P.r(0, 3, 16, 1, 'g'); } },
    b_gate: { cat: 'build', draw: P => { P.r(0, 2, 3, 14, 'S'); P.r(13, 2, 3, 14, 'S'); P.g(['yxyxyxyxyxyxyxyx'], 0, 1); [4, 7, 10].forEach(x => P.r(x, 4, 2, 12, 's')); P.r(3, 8, 10, 1, 'S'); } },
    b_watchtower: { cat: 'build', draw: P => { P.r(3, 0, 10, 2, 'O'); P.r(4, 2, 8, 4, 'o'); P.r(5, 3, 6, 2, 'x'); P.r(3, 6, 10, 1, 'O'); P.line(5, 7, 2, 15, 'n'); P.line(10, 7, 13, 15, 'n'); P.line(4, 10, 11, 10, 'N'); P.line(4, 13, 12, 13, 'N'); } },
    b_housing: { cat: 'build', draw: P => { P.g(['...nn...', '..nnnn..', '.nnnnnn.', 'nnnnnnnn'], 0, 3); P.r(0, 7, 8, 8, 't'); P.r(3, 10, 2, 5, 'N'); P.r(1, 8, 2, 2, 'c'); P.g(['...nn...', '..nnnn..', '.nnnnnn.', 'nnnnnnnn'], 8, 1); P.r(8, 5, 8, 10, 'T'); P.r(11, 9, 2, 6, 'N'); P.r(13, 6, 2, 2, 'c'); P.badge('plus', 11, 0); } },
    b_airbase: { cat: 'air', draw: P => { P.r(0, 12, 16, 4, 'S'); for (let x = 1; x < 16; x += 4) P.r(x, 13, 2, 1, 'w'); P.g(UIP.jet.slice(0, 10).map(r => r.slice(2, 13)), 2, 0, { g: UI_PAL.g, s: UI_PAL.s, S: UI_PAL.S }); } },
    b_medictent: { cat: 'support', draw: P => { P.shape(0, 3, 16, 12, (x, y) => x >= 0 && x < 16 && y >= 0 && y < 12 && Math.abs(x - 7.5) <= y * 0.7 + 1.5, 'W', 'T'); P.r(0, 14, 16, 2, 'T'); P.r(7, 7, 2, 6, 'r'); P.r(5, 9, 6, 2, 'r'); P.r(7, 0, 2, 3, 'g'); } },

    // ---------------- troops & battalions
    u_engineer: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4, { O: UI_PAL.Y, o: UI_PAL.y }); P.r(0, 6, 9, 1, 'Y'); P.line(10, 4, 14, 14, 'n'); P.r(9, 2, 4, 3, 's'); } },
    u_rifleman: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4); P.line(5, 15, 15, 5, 'S'); P.line(6, 15, 15, 6, 'x'); P.r(13, 4, 1, 2, 'S'); } },
    u_shotgunner: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4); P.line(6, 14, 13, 7, 'n'); P.line(7, 14, 14, 7, 'S'); P.g(['rr', 'yy'], 13, 11); P.g(['rr', 'yy'], 11, 13); } },
    u_sniper: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 5); P.r(4, 9, 12, 1, 'x'); P.r(9, 7, 5, 2, 'S'); P.r(9, 7, 1, 2, 'c'); P.ring(12, 3, 3, 'r'); P.p(12, 3, 'r'); } },
    u_heavy: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4, { O: UI_PAL.S, o: UI_PAL.s }); P.r(6, 11, 6, 3, 'S'); P.g(['.f..', 'fyff', 'ffyf', '.fF.', '..F.'], 12, 9); P.r(0, 9, 2, 6, 'R'); } },
    u_medic: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4, { O: UI_PAL.W, o: UI_PAL.w }); P.r(3, 4, 2, 3, 'r'); P.r(2, 5, 4, 1, 'r'); P.badge('medic', 9, 0); } },
    u_mechanic: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4, { O: UI_PAL.B, o: UI_PAL.b }); P.g(UIP.wrench, 7, 0); } },
    u_fooddelivery: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4, { O: UI_PAL.N, o: UI_PAL.n }); P.g(['..nn..', '.n..n.', 'tttttt', 'tTyyTt', 'tTyyTt', 'tttttt'], 10, 7); } },
    // owner request (V15): riot shield troops & the shield wall
    u_riot: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4); P.r(9, 3, 5, 11, 'c'); P.r(10, 4, 3, 4, 'w'); P.r(10, 9, 3, 2, 'k'); } },
    riot_battalion: { cat: 'train', draw: P => { for (const y of [2, 9]) for (const x of [1, 6, 11]) { P.r(x, y, 4, 5, 'c'); P.r(x + 1, y + 1, 2, 2, 'w'); } } },
    shield_wall: { cat: 'control', draw: P => { for (const x of [1, 6, 11]) { P.r(x, 3, 4, 9, 'c'); P.r(x + 1, 4, 2, 3, 'w'); P.r(x + 1, 12, 2, 1, 'c'); } } },
    riot_shield: { cat: 'control', draw: P => { P.r(4, 1, 8, 14, 'c'); P.r(5, 2, 6, 4, 'w'); P.r(5, 8, 6, 2, 'k'); } },   // SHIELD ONLY
    riot_baton: { cat: 'combat', draw: P => { P.r(1, 2, 5, 9, 'c'); P.r(2, 3, 3, 3, 'w'); P.line(8, 14, 14, 3, 'S'); P.line(9, 14, 15, 3, 'x'); P.r(7, 13, 3, 2, 'n'); P.p(11, 5, 'w'); P.p(14, 8, 'w'); P.p(10, 8, 'w'); } },   // SHIELD & BATON
    wall_join: { cat: 'control', draw: P => { P.r(9, 2, 5, 11, 'c'); P.r(10, 3, 3, 4, 'w'); P.r(1, 7, 5, 2, 'G'); P.r(5, 5, 1, 6, 'G'); P.r(6, 6, 1, 4, 'G'); P.r(7, 7, 1, 2, 'G'); } },
    wall_add: { cat: 'control', draw: P => { P.r(1, 2, 5, 11, 'c'); P.r(2, 3, 3, 4, 'w'); P.r(10, 5, 2, 6, 'G'); P.r(8, 7, 6, 2, 'G'); } },
    wall_remove: { cat: 'control', draw: P => { P.r(1, 2, 5, 11, 'c'); P.r(2, 3, 3, 4, 'w'); P.r(8, 7, 6, 2, 'r'); } },
    wall_ranks: { cat: 'control', draw: P => { for (const y of [2, 6, 10]) P.r(2, y, 12, 3, y === 2 ? 'c' : 'w'); } },
    wall_auto: { cat: 'control', draw: P => { P.r(6, 2, 5, 11, 'c'); P.r(7, 3, 3, 4, 'w'); P.r(1, 4, 3, 2, 'G'); P.r(1, 8, 3, 2, 'G'); P.r(13, 4, 2, 2, 'G'); P.r(13, 8, 2, 2, 'G'); } },
    u_commander: { cat: 'train', draw: P => { P.g(UIP.troop, 0, 4); P.r(1, 12, 2, 1, 'Y'); P.r(7, 12, 2, 1, 'Y'); P.g(UIP.star, 7, 0, { A: UI_PAL.y }); } },   // owner request (V15 small additions): Field Commander
    cmd_rally: { cat: 'combat', draw: P => { P.r(2, 1, 1, 15, 'S'); P.r(3, 1, 9, 6, 'r'); P.r(3, 6, 9, 1, 'R'); P.g(['.y.', 'yyy', '.y.'], 6, 2); P.waves(10, 9, 'y'); } },   // RALLY (flag, star, voice)
    ov_toggle: { cat: 'control', draw: P => { for (let i = 0; i < 3; i++) { const y = 2 + i * 5; P.r(1, y, 4, 4, 'S'); P.r(2, y + 1, 2, 2, i === 1 ? 'x' : 'g'); P.r(7, y + 1, 8, 2, 'w'); } } },   // overlay checklist
    platoon_rifle: { cat: 'train', draw: P => { P.g(UIP.helmet, 0, 8); P.g(UIP.helmet, 9, 8); P.g(UIP.helmet, 4, 2); } },
    platoon_breacher: { cat: 'train', draw: P => { P.g(UIP.helmet, 0, 3); P.g(UIP.helmet, 4, 8); P.shape(9, 1, 7, 10, (x, y) => x >= 0 && x < 7 && y >= 0 && (y < 6 ? y < 10 : Math.abs(x - 3) <= 3 - (y - 5) * 0.8), 'b', 'B'); P.r(12, 3, 1, 5, 'w'); } },
    platoon_recon: { cat: 'train', draw: P => { P.disc(3.5, 9, 3.5, 'S', 'x'); P.disc(11.5, 9, 3.5, 'S', 'x'); P.r(2, 8, 3, 3, 'c'); P.r(10, 8, 3, 3, 'c'); P.r(6, 7, 4, 3, 'S'); P.r(1, 4, 5, 3, 'S'); P.r(10, 4, 5, 3, 'S'); } },
    platoon_company: { cat: 'train', draw: P => { P.g(UIP.star, 3, 0, { A: UI_PAL.y }); const ch = ['A.......A', 'AAA...AAA', '.AAAAAAA.', '...AAA...']; P.g(ch, 3, 9, { A: UI_PAL.y }); P.g(ch, 3, 12, { A: UI_PAL.Y }); } },

    // ---------------- vehicles (side view, nose left) & aircraft
    v_humvee: { cat: 'vehicle', draw: P => P.gx(UIV.humvee, 0, 5) },
    v_mrap: { cat: 'vehicle', draw: P => P.gx(UIV.mrap, 0, 4) },
    v_stryker: { cat: 'vehicle', draw: P => P.gx(UIV.stryker, 0, 5) },
    v_bradley: { cat: 'vehicle', draw: P => P.g(UIV.bradley, 0, 5) },
    v_abrams: { cat: 'vehicle', draw: P => P.g(UIV.abrams, 0, 6) },
    v_rockettruck: { cat: 'vehicle', draw: P => P.gx(UIV.rockettruck, 0, 4) },
    v_flameapc: { cat: 'vehicle', draw: P => { P.gx(UIV.flameapc, -3, 5); P.gx(['..f.', '.fyf', 'fyyF', '.fF.'], 12, 6); } },
    v_supplytruck: { cat: 'vehicle', draw: P => P.gx(UIV.supplytruck, 0, 5) },
    v_heavysupply: { cat: 'vehicle', draw: P => P.gx(UIV.heavysupply, 0, 5) },
    v_trackedsupply: { cat: 'vehicle', draw: P => P.gx(UIV.trackedsupply, 0, 5) },
    v_blackhawk: { cat: 'air', draw: P => P.g(UIP.heli, 1, 4) },
    v_apache: { cat: 'air', draw: P => P.g(UIV.apache, 1, 4) },
    v_chinook: { cat: 'air', draw: P => P.g(UIV.chinook, 0, 5) },
    v_chinook_transport: { cat: 'air', draw: P => { P.g(UIV.chinook, 0, 1); P.g(UIV.humvee.slice(2), 4, 10, { o: UI_PAL.t, O: UI_PAL.T }); } },
    v_bomber: { cat: 'air', draw: P => P.g(['.......gg.......', '......gccg......', '.....gggggg.....', '....ggsggsgg....', '...gggsggsggg...', '..gggggggggggg..', '.gggggSggSggggg.', 'ggg..gggggg..ggg', 'gg....g..g....gg'], 0, 3, { g: UI_PAL.s, s: UI_PAL.S }) },   // B-2 flying wing
    pad_empty: { cat: 'air', draw: P => { P.dash(1, 1, 14, 14, 's'); P.r(5, 4, 2, 8, 's'); P.r(9, 4, 2, 8, 's'); P.r(7, 7, 2, 2, 's'); } },
    runway_empty: { cat: 'air', draw: P => { P.dash(0, 3, 16, 10, 's'); for (let x = 2; x < 15; x += 4) P.r(x, 7, 2, 2, 's'); } },

    // ---------------- top bar / global controls
    zoom_in: { cat: 'system', draw: P => { P.ring(6, 6, 5.5, 'g', 2); P.r(4, 6, 5, 1, 'G'); P.r(6, 4, 1, 5, 'G'); P.line(10, 10, 14, 14, 'n'); P.line(11, 10, 15, 14, 'n'); } },
    zoom_out: { cat: 'system', draw: P => { P.ring(6, 6, 5.5, 'g', 2); P.r(4, 6, 5, 1, 'r'); P.line(10, 10, 14, 14, 'n'); P.line(11, 10, 15, 14, 'n'); } },
    pause: { cat: 'system', draw: P => { P.r(3, 2, 4, 12, 'g'); P.r(9, 2, 4, 12, 'g'); P.r(3, 13, 4, 1, 's'); P.r(9, 13, 4, 1, 's'); } },
    play: { cat: 'system', draw: P => { P.shape(3, 1, 11, 14, (x, y) => x >= 0 && y >= 0 && y < 14 && x <= (7 - Math.abs(y - 6.5)) * 1.5, 'G', 'E'); } },
    hq: { cat: 'system', draw: P => { P.ring(7.5, 8.5, 6.5, 'G'); P.r(7, 0, 2, 4, 'G'); P.r(4, 7, 8, 7, 'S'); P.r(5, 8, 6, 5, 's'); P.r(7, 10, 2, 4, 'x'); P.r(6, 4, 1, 4, 'g'); P.r(7, 4, 3, 2, 'r'); } },
    sfx_on: { cat: 'system', draw: P => { P.r(1, 5, 3, 6, 'g'); P.g(['...A', '..AA', '.AAA', 'AAAA', 'AAAA', 'AAAA', 'AAAA', '.AAA', '..AA', '...A'], 3, 3, { A: UI_PAL.g }); P.waves(9, 5, 'G'); P.r(13, 3, 1, 10, 'G'); } },
    sfx_off: { cat: 'system', draw: P => { P.r(1, 5, 3, 6, 's'); P.g(['...A', '..AA', '.AAA', 'AAAA', 'AAAA', 'AAAA', 'AAAA', '.AAA', '..AA', '...A'], 3, 3, { A: UI_PAL.s }); P.g(UIP.cross, 10, 5, { A: UI_PAL.r }); } },
    // Soundtrack: two beamed eighth notes (on) / crossed (off)
    music_on: { cat: 'system', draw: P => { P.r(4, 2, 9, 2, 'y'); P.r(4, 2, 2, 9, 'y'); P.r(11, 2, 2, 8, 'y'); P.disc(3, 11, 2.2, 'y', 'Y'); P.disc(10, 10, 2.2, 'y', 'Y'); P.waves(13, 9, 'G'); } },
    music_off: { cat: 'system', draw: P => { P.r(4, 2, 9, 2, 's'); P.r(4, 2, 2, 9, 's'); P.r(11, 2, 2, 8, 's'); P.disc(3, 11, 2.2, 's', 'S'); P.disc(10, 10, 2.2, 's', 'S'); P.g(UIP.cross, 10, 0, { A: UI_PAL.r }); } },
    // Contracts (government missions): a sealed dossier + one glyph per contract type
    contracts: { cat: 'tactical', draw: P => { P.r(2, 1, 11, 14, 'w'); P.r(2, 1, 11, 1, 'W'); P.r(12, 1, 1, 14, 'W'); P.r(4, 4, 7, 1, 'S'); P.r(4, 6, 6, 1, 'S'); P.r(4, 8, 7, 1, 'S'); P.disc(10, 12, 2.5, 'r', 'R'); P.p(10, 12, 'y'); } },
    ct_rescue: { cat: 'support', draw: P => { P.g(UIP.helmet, 0, 7); P.g(['..hh..', '.hhhh.', '.hhhh.', '..hh..', '.wwww.', 'wwwwww', 'wwwwww'], 9, 2); P.r(6, 4, 3, 1, 'G'); P.r(7, 3, 1, 3, 'G'); } },
    ct_escort: { cat: 'vehicle', draw: P => { P.g(UIV.supplytruck, 0, 6); P.g(['..A..', '.AAA.', 'AAAAA', '.AAA.', '..A..'], 6, 0, { A: UI_PAL.b }); } },
    ct_retrieve: { cat: 'tactical', draw: P => { P.r(2, 4, 12, 9, 'S'); P.r(2, 4, 12, 1, 's'); P.r(3, 6, 10, 5, 'x'); P.r(4, 7, 3, 1, 'G'); P.r(4, 9, 6, 1, 'c'); P.r(11, 11, 2, 1, 'r'); P.r(6, 13, 4, 2, 'S'); } },
    ct_assassin: { cat: 'combat', draw: P => { P.ring(7.5, 7.5, 6.5, 'r'); P.r(7, 0, 2, 4, 'r'); P.r(7, 12, 2, 4, 'r'); P.r(0, 7, 4, 2, 'r'); P.r(12, 7, 4, 2, 'r'); P.g(['.kkk.', 'kwkwk', 'kkkkk', '.kWk.'], 6, 5); } },
    ct_horde: { cat: 'combat', draw: P => { [[1, 8], [5, 5], [9, 8], [12, 4]].forEach(([x, y]) => { P.r(x, y, 3, 3, 'o'); P.r(x, y + 3, 3, 3, 'O'); P.p(x + 1, y + 1, 'r'); }); P.r(0, 14, 16, 1, 'R'); } },
    ct_defend: { cat: 'build', draw: P => { P.r(7, 1, 2, 13, 'g'); P.line(3, 14, 7, 4, 's'); P.line(12, 14, 8, 4, 's'); P.r(5, 9, 6, 1, 's'); P.p(7, 0, 'r'); P.p(8, 0, 'r'); P.waves(10, 1, 'c'); P.r(1, 14, 14, 1, 'S'); } },
    ct_recon: { cat: 'tactical', draw: P => { P.disc(4, 8, 3.2, 'x', 'S'); P.disc(11, 8, 3.2, 'x', 'S'); P.r(6, 7, 3, 2, 'S'); P.p(3, 7, 'c'); P.p(10, 7, 'c'); P.r(1, 13, 14, 1, 'G'); } },
    ct_hive: { cat: 'danger', draw: P => { P.disc(7.5, 8.5, 6, 'P', 'k'); P.disc(7.5, 8.5, 3, 'p'); P.g(['A.....A', '.A...A.', '..A.A..'], 4, 0, { A: UI_PAL.f }); P.g(UIP.cross, 10, 9, { A: UI_PAL.r }); } },
    ct_supply: { cat: 'support', draw: P => { P.g(['..www..', '.wwwww.', 'wwwwwww', '...W...', '..W.W..', '.W...W.'], 4, 0); P.g(UIP.crate, 3, 6); } },
    // owner request (weather & time strip, atmosphere.js): the sky right now
    wx_clear: { cat: 'system', draw: P => { P.disc(7.5, 7.5, 3.6, 'y', 'Y'); P.r(7, 0, 2, 2, 'y'); P.r(7, 14, 2, 2, 'y'); P.r(0, 7, 2, 2, 'y'); P.r(14, 7, 2, 2, 'y'); P.r(2, 2, 2, 2, 'y'); P.r(12, 2, 2, 2, 'y'); P.r(2, 12, 2, 2, 'y'); P.r(12, 12, 2, 2, 'y'); } },
    wx_night: { cat: 'system', draw: P => { P.g(['...www..', '..www...', '.www....', '.www....', '.www....', '.www...w', '..wwwwww', '...wwww.'], 3, 3); P.p(12, 3, 'y'); P.p(13, 8, 'w'); P.p(9, 1, 'w'); } },
    wx_overcast: { cat: 'system', draw: P => { P.g(WX_CLOUD, 0, 4); } },
    wx_rain: { cat: 'system', draw: P => { P.g(WX_CLOUD, 0, 1); for (const [x, y] of [[3, 10], [7, 11], [11, 10], [5, 13], [9, 13]]) P.r(x, y, 1, 2, 'c'); } },
    wx_storm: { cat: 'system', draw: P => { P.g(WX_CLOUD, 0, 0, { g: UI_PAL.s, s: UI_PAL.S }); P.g(['..yy', '.yy.', 'yyyy', '..y.', '.y..', 'y...'], 6, 8); P.r(2, 10, 1, 2, 'c'); P.r(13, 10, 1, 2, 'c'); } },
    wx_snow: { cat: 'system', draw: P => { P.g(WX_CLOUD, 0, 1); for (const [x, y] of [[3, 10], [7, 12], [11, 10], [4, 14], [10, 14]]) P.p(x, y, '#ffffff'); } },
    wx_ash: { cat: 'system', draw: P => { P.g(WX_CLOUD, 0, 1, { g: UI_PAL.T, s: UI_PAL.N }); for (const [x, y, c] of [[3, 10, 'g'], [7, 12, 'F'], [11, 10, 'g'], [4, 14, 'f'], [10, 14, 'g']]) P.p(x, y, c); } },
    wx_fog: { cat: 'system', draw: P => { P.r(2, 3, 11, 2, 'g'); P.r(0, 6, 13, 2, 's'); P.r(3, 9, 13, 2, 'g'); P.r(1, 12, 11, 2, 's'); } },
    help: { cat: 'system', draw: P => { P.oct(1, 1, 14, 3, 'B', 'b'); P.g(['.wwww.', 'ww..ww', '....ww', '...ww.', '..ww..', '..ww..', '......', '..ww..'], 5, 3); } },
    cheats: { cat: 'system', draw: P => { P.g(UIP.wrench, 0, 0); P.line(14, 1, 2, 13, 'n'); P.line(15, 1, 3, 13, 'N'); P.r(12, 0, 4, 2, 'y'); P.r(1, 13, 3, 3, 'r'); } },
    save: { cat: 'system', draw: P => { P.r(1, 1, 14, 14, 'B'); P.r(2, 2, 12, 13, 'b'); P.r(4, 1, 8, 5, 'g'); P.r(9, 2, 2, 3, 'S'); P.r(3, 9, 10, 6, 'w'); P.r(4, 11, 8, 1, 'W'); P.r(4, 13, 8, 1, 'W'); } },
    close: { cat: 'system', draw: P => P.g(['AA......AA', 'AAA....AAA', '.AAA..AAA.', '..AAAAAA..', '...AAAA...', '...AAAA...', '..AAAAAA..', '.AAA..AAA.', 'AAA....AAA', 'AA......AA'], 3, 3, { A: UI_PAL.g }) },
    menu: { cat: 'system', draw: P => { P.r(1, 3, 14, 2, 'g'); P.r(1, 7, 14, 2, 'g'); P.r(1, 11, 14, 2, 'g'); } },
    // Tech Tree node symbols (research screen)
    t_ballistics: { cat: 'upgrade', draw: P => { [1, 6, 11].forEach(x => P.g(UIP.shell, x, 2)); P.r(0, 14, 16, 1, 'y'); } },
    t_armor: { cat: 'upgrade', draw: P => { P.shape(2, 1, 12, 14, (x, y) => x >= 0 && x < 12 && y >= 0 && (y < 7 ? true : Math.abs(x - 5.5) <= 5.5 - (y - 6) * 0.75), 's', 'S'); P.r(4, 3, 8, 1, 'g'); P.r(4, 6, 8, 1, 'g'); P.p(4, 4, 'w'); P.p(10, 4, 'w'); P.p(4, 8, 'w'); P.p(10, 8, 'w'); } }
};

const UI_ICON_CACHE = Object.create(null);

function uiIconKey(key) { return (typeof key === 'string' && UI_ICON_DEFS[key]) ? key : 'generic'; }
function uiIconCat(key, override) { return override || (UI_ICON_DEFS[uiIconKey(key)].cat) || 'control'; }

// data URL of one icon (rendered once, 18 x 18 with its outline)
function uiIconURL(key) {
    const k = uiIconKey(key);
    if (UI_ICON_CACHE[k]) return UI_ICON_CACHE[k];
    const cv = document.createElement('canvas');
    cv.width = 18; cv.height = 18;
    const ctx = cv.getContext('2d');
    try { UI_ICON_DEFS[k].draw(uiPainter(ctx)); } catch (e) { ctx.clearRect(0, 0, 18, 18); UI_ICON_DEFS.generic.draw(uiPainter(ctx)); }
    // automatic outline: every empty pixel touching the silhouette (8-neighbourhood) becomes the outline colour
    const img = ctx.getImageData(0, 0, 18, 18), d = img.data, solid = new Uint8Array(324);
    for (let i = 0; i < 324; i++) solid[i] = d[i * 4 + 3] > 0 ? 1 : 0;
    const oc = [parseInt(UI_OUTLINE.slice(1, 3), 16), parseInt(UI_OUTLINE.slice(3, 5), 16), parseInt(UI_OUTLINE.slice(5, 7), 16)];
    for (let y = 0; y < 18; y++) for (let x = 0; x < 18; x++) {
        const i = y * 18 + x;
        if (solid[i]) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < 18 && ny < 18 && solid[ny * 18 + nx]) { near = true; break; }
        }
        if (near) { d[i * 4] = oc[0]; d[i * 4 + 1] = oc[1]; d[i * 4 + 2] = oc[2]; d[i * 4 + 3] = 255; }
    }
    ctx.putImageData(img, 0, 0);
    return (UI_ICON_CACHE[k] = cv.toDataURL());
}

// the <img> used inside buttons (`cls` picks the size: px-ico = 18 px, px-ico2 = 36 px)
function uiIconHTML(key, cls = 'px-ico2') {
    return `<img class="${cls}" src="${uiIconURL(key)}" alt="" draggable="false" data-icon="${uiIconKey(key)}">`;
}

// static markup: <button data-px-icon="pause">…</button> gets its icon inserted as the first child (once)
function applyPixelIcons(root) {
    (root || document).querySelectorAll('[data-px-icon]').forEach(el => {
        const key = el.getAttribute('data-px-icon');
        let img = el.querySelector(':scope > img.px-ico');
        if (!img) { img = document.createElement('img'); img.className = 'px-ico'; img.alt = ''; img.draggable = false; el.insertBefore(img, el.firstChild); }
        if (img.dataset.icon !== uiIconKey(key)) { img.src = uiIconURL(key); img.dataset.icon = uiIconKey(key); }
        el.dataset.cat = el.dataset.cat || uiIconCat(key);
        if (el.tagName === 'BUTTON') el.classList.add('px-btn');
    });
}

// switch the icon of a static button at run time (e.g. PAUSE <-> RESUME, SFX ON / OFF)
function setPixelIcon(el, key) {
    if (!el) return;
    el.setAttribute('data-px-icon', key);
    applyPixelIcons(el.parentNode || document);
}

// runtime label of an icon button: the text lives in its own <span class="px-txt"> so writing it never wipes the icon
// (textContent of the button is still exactly the label — the icon is an <img>)
function setPixelLabel(el, text, key) {
    if (!el) return;
    if (key) el.setAttribute('data-px-icon', key);
    let sp = el.querySelector(':scope > .px-txt');
    if (!sp) { el.textContent = ''; sp = document.createElement('span'); sp.className = 'px-txt'; el.appendChild(sp); }
    if (sp.textContent !== text) sp.textContent = text;
    if (el.hasAttribute('data-px-icon')) applyPixelIcons(el.parentNode || document);
}

// a new icon button (Control Panel entries, item actions, Tactical-Map missions…)
function makePixelButton(cls, key, text, title) {
    const b = document.createElement('button');
    b.className = cls;
    if (title) b.title = title;
    b.setAttribute('data-px-icon', key);
    const img = document.createElement('img'); img.className = 'px-ico'; img.alt = ''; img.draggable = false;
    img.src = uiIconURL(key); img.dataset.icon = uiIconKey(key);
    const sp = document.createElement('span'); sp.className = 'px-txt'; sp.textContent = text;
    b.appendChild(img); b.appendChild(sp);
    b.dataset.cat = uiIconCat(key);
    b.classList.add('px-btn');
    return b;
}
