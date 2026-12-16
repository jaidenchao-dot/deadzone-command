// ============================================================================
// V14 (New Jersey Sector): the second stage of the campaign — STD_LAYOUTS.nyc4
// ============================================================================
// nyc4 = the V14 New York (nyc3, unchanged: same island, streets, HQ compound, hives, 10 bridges) placed inside a
// larger world — NJ_SECTOR.dx columns added on the west, NJ_SECTOR.dy rows on the north — plus the New Jersey island
// north-west of Manhattan, across the Hudson:
//   * length (north -> south) ~151 rows = New York's middle width (150 tiles), width ~76 = half its own length; the
//     long axis leans slightly with the Hudson; irregular coast with bays, a quay and a coastal ring road like Manhattan
//   * the two northern Hudson crossings (George Washington Bridge, Riverside Bridge — the western bridges nearest
//     Manhattan's upper left) no longer run to the mainland checkpoints: their decks now land on the island's SOUTHERN
//     half (their New York ends are unchanged). Lincoln / Holland still reach the New Jersey mainland further south.
//     Still exactly 10 bridges, 1 N / 4 W / 5 E.
//   * three zones with slanted, natural boundaries (zoneU = row + 0.37 x columns east of the centre line):
//     south = abandoned urban district (street grid, ordinary city buildings, bridge landings),
//     middle = abandoned oil fields (oil-stained ground, concrete pads, tank farms, a refinery, pumpjacks, derricks,
//     RICH oil deposits), north = Fort Meridian, an abandoned military base (barracks, hangars, bunkers, motor pool,
//     wrecked armour) around the MERIDIAN RESEARCH COMPLEX (id NJ_LAB_ID) — and exactly ONE hive
//   * static data for the game: land / defended-airspace / zone masks, SAM sites, oil deposits, structure plans,
//     decor, infestation packs. Everything is deterministic (own seeded random stream) so a save regenerates exactly
//     the same island from `layoutId` — nothing here is saved, and nothing here touches the game RNG.
// nyc3 stays registered: saves made on it keep loading onto the world they were played on (no New Jersey there).

const NJ_SECTOR = {
    id: 'NEW_JERSEY_SECTOR', name: 'NEW JERSEY SECTOR', base: 'FORT MERIDIAN',
    dx: 72, dy: 52,                 // where nyc3 sits inside nyc4 (columns added west / rows added north)
    top: 10, tip: 160,              // first / last island row
    halfW: 38,                      // half the short dimension at full width
    lean: 11 / 45,                  // the long axis leans with the Hudson: centre column drops this much per row
    centreRow: 90, centreCol: 61,   // a point of the centre line (nyc4 coordinates)
    urbanU: 98, oilU: 54, slant: 0.37,   // zone thresholds on zoneU
    airMargin: 8,                   // tiles of water around the island that still belong to its defended airspace
    links: ['gwb', 'riverside'],    // the bridges that land on the island
    southMainland: 172              // first row of the New Jersey mainland south of the island (Lincoln / Holland)
};
const NJ_LAB_ID = 'NEW_JERSEY_LAB_COMPLEX';
const NJ_ZONE = { none: 0, urban: 1, oil: 2, military: 3 };
const NJ_ZONE_NAMES = ['', 'URBAN DISTRICT', 'OIL FIELDS', 'FORT MERIDIAN'];
// new ground classes (walkable / buildable): oil-stained earth, worn industrial concrete, military apron, dry scrub
NYC_TILE.oilfield = 9; NYC_TILE.concrete = 10; NYC_TILE.tarmac = 11; NYC_TILE.milgrass = 12;
NYC_TILE_NAMES.push('oilfield', 'concrete', 'tarmac', 'milgrass');
// palettes of the new structure kinds (wall, roof)
const NJ_PALETTES = {
    oiltank: [['#5b5f63', '#8a8f93'], ['#61574c', '#8f8371'], ['#4f5a5e', '#7b878c']],
    refinery: [['#3d4246', '#565d63'], ['#47413b', '#625a51']],
    pumphouse: [['#4a3f35', '#655648'], ['#3f4549', '#58616a']],
    milbarracks: [['#4a4f3c', '#5f6650'], ['#4d4a3a', '#64604c']],
    hangar: [['#454c48', '#5d6862'], ['#4a4a42', '#63645a']],
    milwarehouse: [['#3f4536', '#565e4a'], ['#474438', '#5e5b4b']],
    bunker: [['#4b4a3d', '#5f6a46'], ['#3f463a', '#56653f']],
    milhq: [['#4c4b44', '#646357']],
    comms: [['#41474b', '#5b6369']],
    guardpost: [['#4c4b3e', '#636252']],
    milwall: [['#5a5a55', '#77766f']],
    lab: [['#3e464d', '#6f7a82']],
    labwing: [['#3a4248', '#66717a']],
    labsupport: [['#373d42', '#59626a']]
};

function makeNjWorld(ny, opts = {}) {
    const S = NJ_SECTOR, DX = S.dx, DY = S.dy;
    const cols = ny.cols + DX, rows = ny.rows + DY, N = cols * rows;
    const idx = (c, r) => r * cols + c;
    const inb = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows;
    const T = NYC_TILE;
    let seed = 0x4e4a5345;   // 'NJSE' — the island's own random stream (never Math.random)
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const tiles = new Uint8Array(N).fill(T.water), meta = new Uint8Array(N);
    // ---- 1. New York, unchanged, shifted into place --------------------------------------------------------------
    for (let r = 0; r < ny.rows; r++) for (let c = 0; c < ny.cols; c++) {
        tiles[idx(c + DX, r + DY)] = ny.tiles[r * ny.cols + c];
        meta[idx(c + DX, r + DY)] = ny.meta[r * ny.cols + c];
    }
    const nyLand = (c, r) => ny.land(c - DX, r - DY);
    // ---- 2. the far shores of the new margins -----------------------------------------------------------------------
    const wobble = (v, k) => Math.round(1.2 * Math.sin(v * 0.21 + k) + 0.8 * Math.sin(v * 0.083 + k * 2.3));
    const SM = S.southMainland, mainlandEnd = DY + Math.round(156 * ny.scale);   // nyc3 kept its NJ strip down to sc(156)
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = idx(c, r);
        if (r < DY) { tiles[i] = (c >= DX + Math.round(34 * ny.scale) + 15 || c <= 3 + wobble(r, 0.6)) ? T.mainland : T.water; continue; }   // the Bronx continues north of Marble Hill; the far western shore
        if (c >= DX + 2) continue;   // the copied New York world
        // the old two-column New Jersey strip and everything west of it
        let m = false;
        if (r >= SM && r <= mainlandEnd + wobble(c, 3)) {
            const k = Math.min(1, (r - SM) / 12);
            const shoreE = DX + 1 - Math.round(41 * (1 - k) * (1 - k)) + (r < SM + 12 ? 0 : wobble(r, 1.4));
            m = c <= Math.min(DX + 1, shoreE);
        } else if (r < SM) m = c <= 2 + wobble(r, 0.6) + 1;       // the far western shore (Newark), across a bay
        const keep = tiles[i] === T.checkpoint || tiles[i] === T.road;   // Lincoln / Holland plazas & checkpoints stay
        if (keep && r >= SM) continue;
        tiles[i] = m ? T.mainland : T.water; meta[i] = 0;
    }
    // ---- 3. the island outline ---------------------------------------------------------------------------------------
    const centre = (r) => S.centreCol + (S.centreRow - r) * S.lean;
    const profile = (t) => (t < 0.14 ? 0.25 + 0.75 * Math.sqrt(t / 0.14) : (t > 0.84 ? 0.25 + 0.75 * Math.sqrt(Math.max(0, 1 - t) / 0.16) : 1)) * (1 + 0.05 * Math.sin(t * Math.PI * 2.2));
    const bay = (r, list) => { let d = 0; for (const [rr, dep, sp] of list) { const q = (r - rr) / sp; if (Math.abs(q) < 1) d = Math.max(d, dep * (1 - q * q)); } return Math.round(d); };
    const WEST_BAYS = [[52, 6, 6], [96, 3, 5], [121, 7, 7], [150, 3, 4]], EAST_BAYS = [[40, 5, 6], [113, 3, 4], [62, 2, 4]];
    const njW = new Int16Array(rows).fill(-1), njE = new Int16Array(rows).fill(-1);
    for (let r = S.top; r <= S.tip; r++) {
        const t = (r - S.top) / (S.tip - S.top), hw = S.halfW * profile(t), cen = centre(r);
        njW[r] = Math.round(cen - hw) + bay(r, WEST_BAYS) + wobble(r, 0.4);
        njE[r] = Math.round(cen + hw) - bay(r, EAST_BAYS) - wobble(r, 2.6);
    }
    // the coast is straight where a bridge lands (the deck meets one shore column on every lane)
    const linkRows = ny.bridges.filter(b => S.links.includes(b.id)).map(b => [b.deck.r0 + DY, b.deck.r1 + DY]);
    for (const [r0, r1] of linkRows) {
        let sum = 0, n = 0;
        for (let r = r0 - 2; r <= r1 + 2; r++) { sum += njE[r]; n++; }
        const e = Math.round(sum / n);
        for (let r = r0 - 2; r <= r1 + 2; r++) njE[r] = e;
    }
    const land = new Uint8Array(N);
    for (let r = S.top; r <= S.tip; r++) for (let c = Math.max(4, njW[r]); c <= njE[r]; c++) land[idx(c, r)] = 1;
    // clean-up (no one-tile spurs or notches — the quay and the ring road stay 4-connected), never at a bridge landing
    const n4 = (c, r, arr) => (c > 0 && arr[idx(c - 1, r)]) + (c < cols - 1 && arr[idx(c + 1, r)]) + (r > 0 && arr[idx(c, r - 1)]) + (r < rows - 1 && arr[idx(c, r + 1)]);
    for (let pass = 0; pass < 3; pass++) {
        for (let r = S.top - 1; r <= S.tip + 1; r++) for (let c = 3; c < DX + 60; c++) {
            const i = idx(c, r);
            if (land[i] && n4(c, r, land) <= 1) land[i] = 0;
            else if (!land[i] && tiles[i] === T.water && n4(c, r, land) >= 3) land[i] = 1;
        }
    }
    // final per-row spans, bounding box
    const spanW = new Int16Array(rows).fill(-1), spanE = new Int16Array(rows).fill(-1);
    let bb = { c0: cols, r0: rows, c1: -1, r1: -1 }, landCount = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (land[idx(c, r)]) {
        landCount++;
        if (spanW[r] < 0 || c < spanW[r]) spanW[r] = c;
        if (c > spanE[r]) spanE[r] = c;
        if (c < bb.c0) bb.c0 = c; if (c > bb.c1) bb.c1 = c; if (r < bb.r0) bb.r0 = r; if (r > bb.r1) bb.r1 = r;
    }
    // ---- 4. water distance, zones, base tiles ------------------------------------------------------------------------
    const wd = new Uint8Array(N);
    for (let r = bb.r0; r <= bb.r1; r++) for (let c = bb.c0; c <= bb.c1; c++) {
        const i = idx(c, r);
        if (!land[i]) continue;
        let d = 4;
        for (let k = 1; k < 4 && d === 4; k++) {
            for (let dr = -k; dr <= k && d === 4; dr++) for (let dc = -k; dc <= k; dc++) {
                if (Math.max(Math.abs(dc), Math.abs(dr)) !== k) continue;
                if (!inb(c + dc, r + dr) || !land[idx(c + dc, r + dr)]) { d = k; break; }
            }
        }
        wd[i] = d;
    }
    const zoneU = (c, r) => r + S.slant * (c - centre(r));
    const zone = new Uint8Array(N);
    for (let r = bb.r0; r <= bb.r1; r++) for (let c = bb.c0; c <= bb.c1; c++) {
        const i = idx(c, r);
        if (!land[i]) continue;
        const u = zoneU(c, r);
        zone[i] = u > S.urbanU ? NJ_ZONE.urban : (u > S.oilU ? NJ_ZONE.oil : NJ_ZONE.military);
        if (wd[i] === 1) { tiles[i] = T.quay; meta[i] = 0; }
        else if (wd[i] <= 3) { tiles[i] = T.road; meta[i] = NYC_META.ring; }
        else { tiles[i] = zone[i] === NJ_ZONE.urban ? T.plaza : (zone[i] === NJ_ZONE.oil ? T.oilfield : T.milgrass); meta[i] = 0; }
    }
    const isNj = (c, r) => inb(c, r) && land[idx(c, r)] === 1;
    // ---- 5. roads: full-width crosstown roads that end on the ring road, avenues / service roads between them -------
    const stampRoad = (c, r, m) => {
        if (!isNj(c, r) || wd[idx(c, r)] < 2) return;
        const i = idx(c, r);
        if (tiles[i] === T.road) { if (meta[i] !== NYC_META.ring) meta[i] = NYC_META.cross; return; }
        tiles[i] = T.road; meta[i] = m;
    };
    const streets = [[22, 2], [37, 3], [58, 2], [74, 3], [90, 3], [101, 2], [112, 2], [124, 2], [135, 3], [147, 2]];
    const avenues = [[28, 2, 90, S.tip], [44, 3, 90, S.tip], [60, 2, 90, S.tip], [76, 2, 90, S.tip],   // urban grid
                     [40, 2, 58, 92], [70, 2, 58, 92],                                                   // oil-field service roads
                     [57, 2, 22, 59], [89, 2, 22, 59], [100, 2, 37, 59]];                                // Fort Meridian
    for (const [r0, w] of streets) for (let c = 0; c < cols; c++) for (let k = 0; k < w; k++) stampRoad(c, r0 + k, w === 3 ? (k === 1 ? NYC_META.stC : 0) : (k === 0 ? NYC_META.stE : 0));
    for (const [c0, w, r0, r1] of avenues) for (let r = r0; r <= r1; r++) for (let k = 0; k < w; k++) stampRoad(c0 + k, r, w === 3 ? (k === 1 ? NYC_META.avC : 0) : (k === 0 ? NYC_META.avE : 0));
    // ---- 6. the bridges: New York's register, shifted; the two links now land on the island -----------------------
    const shR = (q) => q ? { c0: q.c0 + DX, r0: q.r0 + DY, c1: q.c1 + DX, r1: q.r1 + DY } : q;
    const shP = (p) => p ? { c: p.c + DX, r: p.r + DY } : p;
    const bridges = ny.bridges.map(b0 => {
        const b = Object.assign({}, b0, { deck: shR(b0.deck), plaza: shR(b0.plaza), checkpoint: shR(b0.checkpoint), entry: shP(b0.entry), exit: shP(b0.exit),
            islandEnd: shP(b0.islandEnd), towers: b0.towers.map(shP), piers: b0.piers.map(shP) });
        if (!S.links.includes(b.id)) return b;
        const r0 = b.deck.r0, r1 = b.deck.r1;
        let shore = -1;
        for (let r = r0; r <= r1; r++) shore = Math.max(shore, spanE[r]);
        const c1 = b.deck.c1;   // the Manhattan end is unchanged
        for (let r = r0; r <= r1; r++) for (let c = shore + 1; c <= c1; c++) { tiles[idx(c, r)] = T.bridge; meta[idx(c, r)] = NYC_META.deckH; }
        // the old far-shore approach (toll plaza + checkpoint) is open water now
        for (let r = r0; r <= r1; r++) for (let c = 0; c <= shore; c++) if (!land[idx(c, r)] && (tiles[idx(c, r)] === T.road || tiles[idx(c, r)] === T.checkpoint || tiles[idx(c, r)] === T.bridge)) { tiles[idx(c, r)] = c <= 3 ? T.mainland : T.water; meta[idx(c, r)] = 0; }
        b.deck = { c0: shore + 1, r0, c1, r1 };
        b.plaza = { c0: shore + 1, r0, c1: shore + 1, r1 };   // no toll plaza: the deck lands on the island
        b.checkpoint = null;
        b.njLink = true;
        b.dest = S.name + ' (' + (b.id === 'gwb' ? 'FORT LEE' : 'EDGEWATER') + ')';
        // the ramp: quay / ring road under the lanes becomes plain road so the lanes run straight onto the island street
        for (let r = r0; r <= r1; r++) for (let k = 0; k <= 3; k++) { const i = idx(shore - k, r); if (land[i]) { tiles[i] = T.road; meta[i] = k === 0 ? 0 : (r === r0 + 1 && r1 - r0 === 2 ? NYC_META.stC : 0); } }
        b.exit = { c: shore - 4, r: r0 + Math.floor(b.lanes / 2) };
        const len = c1 - shore;
        b.length = len;
        b.towers = [];
        if (b0.suspension && len >= 8) { const a = Math.round(len * 0.28), z = Math.round(len * 0.72); b.towers = [{ c: b.deck.c0 + a, r: r0 }, { c: b.deck.c0 + z, r: r0 }]; }
        b.piers = [];
        for (let k = 2; k < len - 1; k += 4) b.piers.push({ c: b.deck.c0 + k, r: r0 });
        return b;
    });
    // abandoned cars on the decks — the V11.2 rule, re-run on the final decks
    const bridgeCars = [];
    {
        const TYPES = ['civ_sedan', 'civ_pickup', 'civ_van'];
        bridges.forEach((b, i) => {
            const horiz = b.dir !== 'N', len = b.length;
            const n = len >= 18 && i % 3 === 0 ? 2 : 1;
            for (let k = 0; k < n; k++) {
                const f = n === 1 ? 0.36 + ((i * 7) % 5) * 0.07 : (k === 0 ? 0.28 : 0.7);
                const along = Math.round(f * (len - 1));
                const outerFirst = (i + k) % 2 === 0;
                const c = horiz ? b.deck.c0 + along : (outerFirst ? b.deck.c0 : b.deck.c1);
                const r = horiz ? (outerFirst ? b.deck.r0 : b.deck.r1) : b.deck.r0 + along;
                const base = horiz ? ((i + k) % 2 ? Math.PI : 0) : ((i + k) % 2 ? -Math.PI / 2 : Math.PI / 2);
                const skew = (((i * 7 + k * 3) % 5) - 2) * 0.22 + ((i + k) % 4 === 3 ? 0.9 : 0);
                bridgeCars.push({ c, r, type: TYPES[(i + k) % 3], angle: base + skew });
            }
        });
    }
    // ---- 7. dead ends: a ring tile with a single road neighbour (concave corner stub) becomes quay ------------------
    const isRoad = (c, r) => inb(c, r) && tiles[idx(c, r)] === T.road;
    for (let pass = 0; pass < 6; pass++) {
        let changed = 0;
        for (let r = bb.r0; r <= bb.r1; r++) for (let c = bb.c0; c <= bb.c1; c++) {
            const i = idx(c, r);
            if (!land[i] || tiles[i] !== T.road || meta[i] !== NYC_META.ring) continue;
            if (isRoad(c - 1, r) + isRoad(c + 1, r) + isRoad(c, r - 1) + isRoad(c, r + 1) <= 1) { tiles[i] = T.quay; meta[i] = 0; changed++; }
        }
        if (!changed) break;
    }
    // sidewalks in the urban district
    for (let r = bb.r0; r <= bb.r1; r++) for (let c = bb.c0; c <= bb.c1; c++) {
        const i = idx(c, r);
        if (tiles[i] !== T.plaza) continue;
        if (isRoad(c - 1, r) || isRoad(c + 1, r) || isRoad(c, r - 1) || isRoad(c, r + 1)) tiles[i] = T.sidewalk;
    }
    // ---- 8. objectives, structures and decor --------------------------------------------------------------------------
    const occ = new Uint8Array(N);    // 1 = taken by a structure / pad / decor footprint, 2 = keep-clear (reserved)
    const ground = (c, r) => { if (!isNj(c, r)) return false; const t = tiles[idx(c, r)]; return wd[idx(c, r)] >= 4 && t !== T.road && t !== T.quay && t !== T.bridge; };
    const freeRect = (c, r, w, h, pad = 0) => {
        for (let rr = r - pad; rr < r + h + pad; rr++) for (let cc = c - pad; cc < c + w + pad; cc++) {
            const inside = rr >= r && rr < r + h && cc >= c && cc < c + w;
            if (inside && !ground(cc, rr)) return false;
            if (inb(cc, rr) && occ[idx(cc, rr)]) return false;
        }
        return true;
    };
    const take = (c, r, w, h, v = 1) => { for (let rr = r; rr < r + h; rr++) for (let cc = c; cc < c + w; cc++) if (inb(cc, rr)) occ[idx(cc, rr)] = v; };
    const reserve = (c, r, rad) => { for (let rr = r - rad; rr <= r + rad; rr++) for (let cc = c - rad; cc <= c + rad; cc++) if (inb(cc, rr) && !occ[idx(cc, rr)]) occ[idx(cc, rr)] = 2; };
    // nearest spot (spiral) where a w x h footprint fits
    const findSpot = (c, r, w, h, pad = 0, maxR = 12, test = null) => {
        for (let k = 0; k <= maxR; k++) for (let dr = -k; dr <= k; dr++) for (let dc = -k; dc <= k; dc++) {
            if (Math.max(Math.abs(dc), Math.abs(dr)) !== k) continue;
            const cc = c + dc, rr = r + dr;
            if (freeRect(cc, rr, w, h, pad) && (!test || test(cc, rr))) return { c: cc, r: rr };
        }
        return null;
    };
    const setTile = (c, r, t) => { if (isNj(c, r) && tiles[idx(c, r)] !== T.road && tiles[idx(c, r)] !== T.quay && tiles[idx(c, r)] !== T.bridge) { tiles[idx(c, r)] = t; meta[idx(c, r)] = 0; } };
    const paintRect = (c, r, w, h, t) => { for (let rr = r; rr < r + h; rr++) for (let cc = c; cc < c + w; cc++) setTile(cc, rr, t); };
    const structs = [], decor = [];
    const pal = (kind) => { const p = NJ_PALETTES[kind] || KIND_PALETTES[kind]; return p[Math.floor(rnd() * p.length)]; };
    const addStruct = (c, r, w, h, kind, label, hPx, extra) => {
        const p = pal(kind);
        const s = Object.assign({ c, r, w, h, kind, label, wall: p[0], roof: p[1], hPx, nj: true }, extra || {});
        structs.push(s); take(c, r, w, h);
        return s;
    };
    const addDecor = (t, c, r, o) => { const d = Object.assign({ t, c, r, x: c * 32 + 16, y: r * 32 + 16, s: Math.floor(rnd() * 1e6) }, o || {}); decor.push(d); return d; };
    // -- Fort Meridian: the laboratory compound (rows 24-36 between two crosstown roads, columns 59-88 between two
    //    base roads), walled, gated on all four sides; the laboratory with its wings and plant in the middle --------
    const LAB = { id: NJ_LAB_ID, name: 'MERIDIAN RESEARCH COMPLEX', c: 67, r: 27, w: 14, h: 7 };
    paintRect(59, 24, 30, 13, T.tarmac);
    const wallSeg = (c, r) => { if (ground(c, r) && !occ[idx(c, r)]) addStruct(c, r, 1, 1, 'milwall', 'COMPOUND WALL', 9, { seg: true }); };
    for (let c = 59; c <= 88; c++) if (c < 72 || c > 75) { wallSeg(c, 24); wallSeg(c, 36); }
    for (let r = 25; r <= 35; r++) if (r < 29 || r > 31) { wallSeg(59, r); wallSeg(88, r); }
    const lab = addStruct(LAB.c, LAB.r, LAB.w, LAB.h, 'lab', LAB.name, 26, { landmark: NJ_LAB_ID, core: { c0: 3, r0: 1, c1: 10, r1: 5 } });
    addStruct(62, 28, 5, 5, 'labwing', 'MERIDIAN WEST WING', 18, { landmarkPart: NJ_LAB_ID });
    addStruct(81, 28, 5, 5, 'labwing', 'MERIDIAN EAST WING', 18, { landmarkPart: NJ_LAB_ID });
    addStruct(68, 25, 12, 2, 'labsupport', 'MERIDIAN PLANT', 12, { landmarkPart: NJ_LAB_ID });
    addStruct(65, 34, 2, 2, 'guardpost', 'LAB GATE POST', 10);
    addStruct(81, 34, 2, 2, 'guardpost', 'LAB GATE POST', 10);
    take(60, 25, 28, 11, 2);   // the rest of the compound stays open (forecourt, service yard)
    for (const [c, r] of [[61, 34], [62, 35], [86, 34], [86, 26], [61, 26]]) addDecor('hazmat', c, r);
    for (const [c, r] of [[70, 35], [78, 35], [61, 30], [86, 30]]) addDecor('radsign', c, r);
    // -- the hive: west of the laboratory, deeper in the base (never on the lab block) ------------------------------
    const hiveSpot = findSpot(47, 30, 3, 3, 1, 8) || { c: 47, r: 30 };
    const hive = { c: hiveSpot.c + 1, r: hiveSpot.r + 1, type: 'hive_foundry', label: 'MERIDIAN BREACH HIVE' };
    reserve(hive.c, hive.r, 4);
    paintRect(hive.c - 3, hive.r - 3, 7, 7, T.concrete);
    // -- barracks rows (north), hangars + apron (east), admin / comms / bunkers / motor pool (south of the lab) -------
    const milPlan = [
        ['milbarracks', 64, 13, 6, 3, 'BARRACKS A'], ['milbarracks', 72, 13, 6, 3, 'BARRACKS B'], ['milbarracks', 80, 13, 6, 3, 'BARRACKS C'],
        ['milbarracks', 64, 17, 6, 3, 'BARRACKS D'], ['milbarracks', 80, 17, 6, 3, 'BARRACKS E'], ['milhq', 72, 17, 6, 3, 'BASE COMMAND'],
        ['hangar', 92, 25, 7, 5, 'HANGAR 1'], ['hangar', 92, 31, 7, 5, 'HANGAR 2'],
        ['milwarehouse', 61, 41, 5, 4, 'QUARTERMASTER'], ['milhq', 68, 41, 6, 4, 'ADMINISTRATION'], ['comms', 77, 41, 3, 3, 'SIGNALS'],
        ['milwarehouse', 82, 41, 5, 4, 'ARMORY STORES'], ['bunker', 46, 41, 3, 3, 'AMMO BUNKER 1'], ['bunker', 51, 41, 3, 3, 'AMMO BUNKER 2'],
        ['bunker', 46, 46, 3, 3, 'AMMO BUNKER 3'], ['milwarehouse', 91, 41, 5, 4, 'VEHICLE MAINTENANCE'], ['milbarracks', 61, 47, 6, 3, 'BARRACKS F'],
        ['milwarehouse', 51, 47, 4, 3, 'DECON STATION'], ['guardpost', 55, 55, 2, 2, 'SOUTH GATE'], ['guardpost', 92, 52, 2, 2, 'EAST GATE']
    ];
    for (const [kind, c, r, w, h, label] of milPlan) {
        const p = findSpot(c, r, w, h, 1, 4);
        if (!p) continue;
        const hPx = kind === 'hangar' ? 20 : (kind === 'bunker' ? 8 : (kind === 'guardpost' ? 10 : (kind === 'milhq' ? 16 : 12)));
        addStruct(p.c, p.r, w, h, kind, label, hPx);
        if (kind === 'hangar') paintRect(p.c - 1, p.r - 1, w + 2, h + 2, T.tarmac);
    }
    paintRect(101, 24, 8, 13, T.tarmac);
    paintRect(84, 46, 14, 8, T.tarmac);   // motor pool
    // wrecked armour on the aprons, the motor pool and the base roads (never blocking a whole road: off-road tiles only)
    const WRECKS = ['abrams', 'bradley', 'mrap', 'humvee', 'stryker', 'supplytruck', 'abrams', 'bradley', 'humvee', 'mrap'];
    const wreckSpots = [[102, 24], [104, 29], [103, 34], [106, 26], [86, 48], [90, 50], [94, 47], [88, 52], [64, 51], [70, 50], [52, 24], [50, 35], [97, 44], [76, 49], [62, 38], [84, 20], [66, 21], [104, 46]];
    wreckSpots.forEach(([c, r], i) => { const p = findSpot(c, r, 1, 1, 0, 3); if (p) { take(p.c, p.r, 1, 1); addDecor('wreck', p.c, p.r, { v: WRECKS[i % WRECKS.length], rot: rnd() * Math.PI * 2, block: true }); } });
    for (const [c, r] of [[96, 39], [58, 39], [57, 20], [91, 20], [99, 54]]) { const p = findSpot(c, r, 1, 1, 0, 2); if (p) addDecor('sandbags', p.c, p.r, { rot: rnd() < 0.5 ? 0 : Math.PI / 2 }); }
    { const p = findSpot(78, 46, 3, 3, 1, 5); if (p) { take(p.c, p.r, 3, 3); addDecor('radar', p.c + 1, p.r + 1, { block: true, w: 3, h: 3 }); } }
    for (const [c, r] of [[56, 21], [90, 21], [56, 58], [101, 58], [44, 30], [108, 40]]) { const p = findSpot(c, r, 1, 1, 0, 3); if (p) { take(p.c, p.r, 1, 1); addDecor('towerruin', p.c, p.r, { block: true }); } }
    for (let i = 0; i < 26; i++) {   // military crates, drums & debris
        const c = 42 + Math.floor(rnd() * 66), r = 12 + Math.floor(rnd() * 44);
        if (!ground(c, r) || occ[idx(c, r)] || zone[idx(c, r)] !== NJ_ZONE.military) continue;
        addDecor(rnd() < 0.45 ? 'milcrates' : (rnd() < 0.5 ? 'hazmat' : 'debris'), c, r);
    }
    // the fence along the base boundary (damaged chain-link, visual only) and quarantine signs
    for (let r = bb.r0; r <= bb.r1; r++) for (let c = bb.c0; c <= bb.c1; c++) {
        const i = idx(c, r);
        if (!land[i] || zone[i] !== NJ_ZONE.military || !ground(c, r) || occ[i]) continue;
        const below = inb(c, r + 1) ? zone[idx(c, r + 1)] : 0;
        if (below === NJ_ZONE.oil && (c + r) % 5 !== 0) addDecor('fence', c, r, { rot: 0 });
    }
    // -- the oil fields: rich deposits on concrete pads, tank farms, the refinery, pumphouses, pumpjacks, derricks ----
    const oil = [];
    // Oil per collector cycle 23-28 = about 2.5x a New York depot (7-14); scrap 4 (oil wells yield little else)
    const OIL_PLAN = [[48, 66, 26], [62, 69, 24], [80, 64, 28], [52, 83, 23], [84, 80, 25], [34, 98, 27]];
    for (const [c, r, fuel] of OIL_PLAN) {
        const p = findSpot(c, r, 4, 4, 0, 6, (cc, rr) => zone[idx(cc + 2, rr + 2)] === NJ_ZONE.oil);
        if (!p) continue;
        paintRect(p.c - 1, p.r - 1, 6, 6, T.concrete);
        take(p.c, p.r, 4, 4, 2);
        oil.push([p.c + 2, p.r + 2, 4, fuel]);   // the depot sits on the tile corner at the pad centre (a 2x2 collector fits)
    }
    const oilPlan = [
        ['oiltank', 90, 61, 4, 4, 'TANK 1'], ['oiltank', 95, 61, 4, 4, 'TANK 2'], ['oiltank', 90, 66, 4, 4, 'TANK 3'], ['oiltank', 95, 67, 3, 3, 'TANK 4'],
        ['oiltank', 29, 84, 4, 4, 'TANK 5'], ['oiltank', 29, 89, 4, 4, 'TANK 6'], ['oiltank', 34, 84, 3, 3, 'TANK 7'],
        ['refinery', 55, 60, 7, 5, 'CRACKING UNIT'], ['refinery', 72, 82, 6, 4, 'SEPARATOR PLANT'],
        ['pumphouse', 45, 75, 3, 3, 'PUMP STATION 1'], ['pumphouse', 65, 77, 3, 3, 'PUMP STATION 2'], ['pumphouse', 82, 70, 3, 3, 'PUMP STATION 3'],
        ['pumphouse', 38, 92, 3, 3, 'PUMP STATION 4'], ['pumphouse', 56, 87, 3, 3, 'FIELD OFFICE']
    ];
    for (const [kind, c, r, w, h, label] of oilPlan) {
        const p = findSpot(c, r, w, h, 1, 5);
        if (!p) continue;
        addStruct(p.c, p.r, w, h, kind, label, kind === 'oiltank' ? 16 : (kind === 'refinery' ? 22 : 9));
        if (kind !== 'pumphouse') paintRect(p.c - 1, p.r - 1, w + 2, h + 2, T.concrete);
    }
    // pipelines along the service roads (visual only) between the tank farm, the refinery and the pads
    for (const [r, c0, c1] of [[64, 62, 89], [79, 42, 70], [72, 72, 89]]) for (let c = c0; c <= c1; c++) if (ground(c, r) && !occ[idx(c, r)]) addDecor('pipe', c, r, { rot: 0 });
    for (const [c, r0, r1] of [[42, 79, 90], [72, 64, 72]]) for (let r = r0; r <= r1; r++) if (ground(c, r) && !occ[idx(c, r)]) addDecor('pipe', c, r, { rot: Math.PI / 2 });
    // pumpjacks (animated, block their two tiles) and derricks (block a 2x2) — around the pads and scattered
    let pj = 0;
    for (let i = 0; i < 400 && pj < 30; i++) {
        const c = bb.c0 + Math.floor(rnd() * (bb.c1 - bb.c0)), r = 52 + Math.floor(rnd() * 64);
        if (!isNj(c, r) || zone[idx(c, r)] !== NJ_ZONE.oil || !freeRect(c, r, 2, 1, 1)) continue;
        take(c, r, 2, 1); setTile(c, r, T.concrete); setTile(c + 1, r, T.concrete);
        addDecor('pumpjack', c, r, { x: c * 32 + 32, y: r * 32 + 16, block: true, w: 2, h: 1, ph: rnd() * Math.PI * 2, sp: 0.8 + rnd() * 0.5, flip: rnd() < 0.5 });
        pj++;
    }
    let dk = 0;
    for (let i = 0; i < 300 && dk < 9; i++) {
        const c = bb.c0 + Math.floor(rnd() * (bb.c1 - bb.c0)), r = 52 + Math.floor(rnd() * 64);
        if (!isNj(c, r) || zone[idx(c, r)] !== NJ_ZONE.oil || !freeRect(c, r, 2, 2, 1)) continue;
        take(c, r, 2, 2); paintRect(c, r, 2, 2, T.concrete);
        addDecor('derrick', c, r, { x: c * 32 + 32, y: r * 32 + 32, block: true, w: 2, h: 2 });
        dk++;
    }
    for (let i = 0; i < 40; i++) {
        const c = bb.c0 + Math.floor(rnd() * (bb.c1 - bb.c0)), r = 52 + Math.floor(rnd() * 64);
        if (!ground(c, r) || occ[idx(c, r)] || zone[idx(c, r)] !== NJ_ZONE.oil) continue;
        addDecor(rnd() < 0.55 ? 'barrels' : (rnd() < 0.5 ? 'debris' : 'hazmat'), c, r);
    }
    // -- the urban district: ordinary city blocks between the streets & avenues ---------------------------------------
    const urbanRows = [], urbanCols = [];
    { let prev = 90 + 3; for (const [r0, w] of streets) { if (r0 < 101) continue; urbanRows.push([prev, r0 - 1]); prev = r0 + w; } urbanRows.push([prev, S.tip]); }
    { let prev = bb.c0; for (const [c0, w, r0] of avenues) { if (r0 !== 90) continue; urbanCols.push([prev, c0 - 1]); prev = c0 + w; } urbanCols.push([prev, bb.c1]); }
    const URBAN_NAMES = ['FORT LEE TOWERS', 'PALISADE FLATS', 'EDGEWATER COMMONS', 'RIVER RD LOFTS', 'CLIFFSIDE ROW', 'HUDSON TERRACE', 'ANDERSON AVE COURT',
        'BERGEN HALL', 'LEMOINE BLOCK', 'GRAND AVE OFFICES', 'PALISADE MEDICAL', 'BRIDGE PLAZA', 'CENTER AVE SHOPS', 'MAIN ST ANNEX', 'LINWOOD PLAZA',
        'GORGE RD HOUSES', 'MORSEMERE FLATS', 'OLD RIDGE DEPOT', 'SHADYSIDE WORKS', 'UNDERCLIFF ROW', 'COLUMBIA TERRACE', 'BLUFF RD COURTS'];
    let nameI = 0;
    const KMIX = [['office', 0.32], ['brownstone', 0.38], ['warehouse', 0.2], ['skyscraper', 0.1]];
    const pickKind = () => { let roll = rnd(); for (const [k, w] of KMIX) { roll -= w; if (roll <= 0) return k; } return 'office'; };
    const urbanFree = (c, r) => ground(c, r) && !occ[idx(c, r)] && zone[idx(c, r)] === NJ_ZONE.urban && tiles[idx(c, r)] === T.plaza;
    for (const [R0, R1] of urbanRows) for (const [C0, C1] of urbanCols) {
        const r0 = R0 + 1, r1 = R1 - 1, c0 = C0 + 1, c1 = C1 - 1;   // inside the sidewalk ring
        let y = r0;
        while (y + 3 <= r1) {
            let h = Math.min(4 + Math.floor(rnd() * 2), r1 - y + 1);
            if (r1 - y + 1 - h < 4) h = Math.min(7, r1 - y + 1);   // no thin leftover strip: one deeper row instead
            if (h < 3) break;
            let x = c0, any = false;
            while (x + 3 <= c1) {
                let w = 3 + Math.floor(rnd() * 3);
                if (c1 - x + 1 - w < 4) w = Math.min(6, c1 - x + 1);   // close the row: no thin leftover lot
                let ok = w >= 3 && x + w - 1 <= c1;
                for (let rr = y; rr < y + h && ok; rr++) for (let cc = x; cc < x + w; cc++) if (!urbanFree(cc, rr)) { ok = false; break; }
                if (ok && rnd() > 0.06) {
                    const kind = pickKind();
                    const hPx = kind === 'skyscraper' ? 20 + Math.floor(rnd() * 8) : (kind === 'office' ? 12 + Math.floor(rnd() * 8) : (kind === 'brownstone' ? 9 + Math.floor(rnd() * 5) : 11 + Math.floor(rnd() * 3)));
                    addStruct(x, y, w, h, kind, URBAN_NAMES[nameI++ % URBAN_NAMES.length] + (nameI > URBAN_NAMES.length ? ' ' + Math.ceil(nameI / URBAN_NAMES.length) : ''), hPx);
                    any = true;
                    x += w + 1;
                } else x += 1;
            }
            y += h + 1;
            if (!any && y > r0 + 6) break;
        }
    }
    // ordinary depots in the urban district (a foothold economy) and its street props
    const depots = [];
    for (const [c, r, s, f] of [[52, 128, 20, 8], [70, 150, 18, 7]]) { const p = findSpot(c, r, 3, 3, 0, 8, (cc, rr) => zone[idx(cc + 1, rr + 1)] === NJ_ZONE.urban); if (p) { take(p.c, p.r, 3, 3, 2); depots.push([p.c + 1, p.r + 1, s, f]); } }
    const props = [];
    for (let i = 0; i < 900 && props.length < 22; i++) {
        const c = bb.c0 + Math.floor(rnd() * (bb.c1 - bb.c0)), r = 92 + Math.floor(rnd() * 66);
        if (!isRoad(c, r) || !isNj(c, r) || meta[idx(c, r)] === NYC_META.ring) continue;
        const horiz = streets.some(([r0, w]) => r >= r0 && r < r0 + w);
        props.push({ type: rnd() < 0.7 ? 'taxi' : 'bus', c, r, dx: 8 + Math.floor(rnd() * 16), dy: 8 + Math.floor(rnd() * 16), rot: (horiz ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.8 });
    }
    // radiation / quarantine signs at the bridge landings and along the coast road; hazmat drums in the city
    for (const b of bridges) if (b.njLink) { addDecor('radsign', b.deck.c0 - 2, b.deck.r0 - 1); addDecor('radsign', b.deck.c0 - 2, b.deck.r1 + 1); addDecor('barrier', b.deck.c0 - 6, b.deck.r1 + 1, { rot: Math.PI / 2 }); }
    for (let i = 0; i < 30; i++) {
        const r = bb.r0 + Math.floor(rnd() * (bb.r1 - bb.r0)), c = spanW[r] + 4 + Math.floor(rnd() * Math.max(1, spanE[r] - spanW[r] - 8));
        if (!ground(c, r) || occ[idx(c, r)]) continue;
        addDecor(rnd() < 0.5 ? 'radsign' : 'hazmat', c, r);
    }
    // -- SAM sites: coastal approaches, the oil fields, the base, the northern tip ------------------------------------
    const SAM_PLAN = [[22, 142, 'SAM SITE GOLF (SOUTHWEST)'], [86, 106, 'SAM SITE FOXTROT (PALISADES)'], [30, 77, 'SAM SITE ECHO (OIL WEST)'],
        [92, 74, 'SAM SITE DELTA (TANK FARM)'], [44, 51, 'SAM SITE CHARLIE (BASE WEST)'], [104, 38, 'SAM SITE BRAVO (AIRFIELD)'], [78, 10, 'SAM SITE ALPHA (NORTH POINT)']];
    const sams = [];
    for (const [c, r, name] of SAM_PLAN) {
        const p = findSpot(c, r, 3, 3, 1, 9);
        if (!p) continue;
        take(p.c - 1, p.r - 1, 5, 5, 2);
        paintRect(p.c, p.r, 3, 3, T.concrete);
        sams.push({ c: p.c + 1, r: p.r + 1, name });
    }
    // -- infestation packs (the dense fill is scattered by the game from these anchors) --------------------------------
    const packs = [
        { c: 50, r: 140, count: 6, mix: ['walker', 'runner'] }, { c: 66, r: 118, count: 6, mix: ['walker', 'walker', 'spitter'] }, { c: 36, r: 128, count: 5, mix: ['walker', 'runner'] },
        { c: 80, r: 98, count: 6, mix: ['walker', 'runner', 'brute'] }, { c: 58, r: 74, count: 6, mix: ['walker', 'spitter'] }, { c: 40, r: 86, count: 6, mix: ['runner', 'walker'] },
        { c: 86, r: 66, count: 6, mix: ['walker', 'brute', 'spitter'] }, { c: 74, r: 44, count: 8, mix: ['walker', 'runner', 'brute'] }, { c: 98, r: 30, count: 8, mix: ['runner', 'spitter', 'brute'] },
        { c: 60, r: 16, count: 7, mix: ['walker', 'brute', 'spitter'] }, { c: 50, r: 36, count: 8, mix: ['brute', 'runner', 'spitter'] }, { c: 86, r: 50, count: 7, mix: ['walker', 'runner'] }
    ];
    // ---- 9. masks: defended airspace = island + NJ_SECTOR.airMargin tiles of water around it (separable dilation) ------
    const air = new Uint8Array(N), tmp = new Uint8Array(N), M = S.airMargin;
    for (let r = 0; r < rows; r++) for (let c = Math.max(0, bb.c0 - M); c <= Math.min(cols - 1, bb.c1 + M); c++) { for (let k = -M; k <= M; k++) if (isNj(c + k, r)) { tmp[idx(c, r)] = 1; break; } }
    for (let r = Math.max(0, bb.r0 - M); r <= Math.min(rows - 1, bb.r1 + M); r++) for (let c = 0; c < cols; c++) { for (let k = -M; k <= M; k++) if (inb(c, r + k) && tmp[idx(c, r + k)]) { air[idx(c, r)] = 1; break; } }
    // ---- 10. the world record --------------------------------------------------------------------------------------
    const shiftList = (list) => list.map(([c, r, ...rest]) => [c + DX, r + DY, ...rest]);
    const shiftObj = (o) => Object.assign({}, o, { c: o.c + DX, r: o.r + DY });
    const west = new Int16Array(rows), east = new Int16Array(rows);
    for (let r = 0; r < ny.rows; r++) { west[r + DY] = ny.west[r] + DX; east[r + DY] = ny.east[r] + DX; }
    // districts: New York's six, shifted, never reaching over the New Jersey island (its infected / hive never count)
    const njEastMax = (r0, r1) => { let m = -1; for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++) if (spanE[r] > m) m = spanE[r]; return m; };
    const districts = ny.districts.map(d => { const r1 = d.r1 + DY, r2 = d.r2 + DY; return Object.assign({}, d, { c1: Math.max(d.c1 + DX, njEastMax(r1, r2) + 2), r1, c2: d.c2 + DX, r2 }); });
    const lzShift = (q) => ({ c1: q.c1 + DX, r1: q.r1 + DY, c2: q.c2 + DX, r2: q.r2 + DY });
    const L = {
        id: opts.id || 'nyc4', cols, rows,
        tiles, meta, tileNames: NYC_TILE_NAMES, bridges, bridgeCars,
        cityBlocks: ny.cityBlocks.map(b => ({ c0: b.c0 + DX, r0: b.r0 + DY, c1: b.c1 + DX, r1: b.r1 + DY })),
        canalRow: ny.canalRow + DY, zoneRows: { village: ny.zoneRows.village + DY, midtown: ny.zoneRows.midtown + DY, battery: ny.zoneRows.battery + DY },
        scale: ny.scale, islandRows: [ny.islandRows[0] + DY, ny.islandRows[1] + DY], west, east,
        avenues: ny.avenues.map(([a, b]) => [a + DX, b + DX]), streets: ny.streets.map(([a, b]) => [a + DY, b + DY]),
        avenueCenters: [], streetCenters: [],
        land: (c, r) => nyLand(c, r),                    // New York's island only (unchanged meaning)
        isMainland: (c, r) => inb(c, r) && (tiles[idx(c, r)] === T.mainland || tiles[idx(c, r)] === T.checkpoint),
        parks: ny.parks.map(lzShift),
        lz: { plaza: lzShift(ny.lz.plaza), park: lzShift(ny.lz.park), keepClear: lzShift(ny.lz.keepClear) },
        hq: shiftObj(ny.hq), startDepot: shiftObj(ny.startDepot),
        depots: shiftList(ny.depots), crates: shiftList(ny.crates), hives: ny.hives.map(shiftObj), districts, blocks: null,
        rubble: shiftList(ny.rubble), props: ny.props.map(shiftObj), packs: ny.packs.map(shiftObj), shelters: ny.shelters.map(shiftObj),
        outposts: ny.outposts.map(shiftObj), camps: ny.camps.map(shiftObj), abandoned: shiftList(ny.abandoned),
        lzExclusionRadius: ny.lzExclusionRadius,
        nj: {
            id: S.id, name: S.name, base: S.base, top: S.top, tip: S.tip, land, air, zone, wd, spanW, spanE, bbox: bb, landTiles: landCount,
            isLand: (c, r) => isNj(c, r),
            inAir: (c, r) => inb(c, r) && air[idx(c, r)] === 1,
            zoneAt: (c, r) => (inb(c, r) ? zone[idx(c, r)] : 0),
            lab: Object.assign({}, LAB, { parts: structs.filter(s => s.landmark === NJ_LAB_ID || s.landmarkPart === NJ_LAB_ID).map(s => s.c + ',' + s.r), key: lab.c + ',' + lab.r }),
            hive, oil, depots, sams, structs, decor, props, packs,
            links: bridges.filter(b => b.njLink).map(b => b.id),
            length: S.tip - S.top + 1, width: Math.max(...Array.from(spanE).map((e, r) => (e >= 0 ? e - spanW[r] + 1 : 0)))
        }
    };
    return L;
}
// V14 (New Jersey Sector): new New York games are played on nyc4 (defaultLayoutFor in layouts-nyc.js)
STD_LAYOUTS.nyc4 = makeNjWorld(STD_LAYOUTS.nyc3, { id: 'nyc4' });
