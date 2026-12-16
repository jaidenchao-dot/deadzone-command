// ============================================================================
// V11.1: NEW YORK MAP REVAMP — the hand-designed Manhattan island (STD_LAYOUTS.nyc)
// ============================================================================
// Replaces the V11 blob island for NEW standard games on the Manhattan city map. The V11 `island` layout is kept
// unchanged so every save made on it keeps loading onto the world it was played on (saves remember `layoutId`).
//
// What the layout builds (once, at load time — everything below is static data the game only reads):
//   * a Manhattan-shaped island: narrow Inwood tip, Washington Heights, the Harlem River side moving east, the wide
//     Midtown bulge, the Lower East Side hook, the tapered Battery; the far shores (New Jersey, the Bronx, Queens,
//     Brooklyn, Governors Island) are dim, impassable mainland at the map edges so the rivers read as rivers
//   * a waterfront ring highway (FDR Drive / West Side Highway) two tiles inland of a quay. EVERY avenue and street
//     ends on it, so no road can run into the water
//   * an uptown grid (avenues every 15 tiles, Broadway running the whole length) and a tighter downtown grid that
//     meets it at Canal Street; a Central Park super-block; the HQ compound at the Battery with its own perimeter
//   * 10 highway bridges (`L.bridges`): each one is a 3-4 lane deck tile strip from a crosstown street, over the quay
//     and water, onto the far shore and up to a quarantine checkpoint on the map boundary — organised records so
//     later game modes can open them as routes to other regions
//   * tile classes + per-tile render metadata (`L.tiles`, `L.meta`) and the city blocks used by the building filler
// All 1-tile wide shore "notches" are smoothed away so the quay and the ring road are 4-connected everywhere.
const NYC_TILE = { water: 0, plaza: 1, road: 2, sidewalk: 3, park: 4, quay: 5, bridge: 6, mainland: 7, checkpoint: 8 };
const NYC_TILE_NAMES = ['water', 'plaza', 'road', 'sidewalk', 'park', 'quay', 'bridge', 'mainland', 'checkpoint'];
// render metadata per tile: 1 N-S centre dashes, 2 E-W centre dashes, 3 N-S dashes on the east edge (2-lane avenue),
// 4 E-W dashes on the south edge (2-lane street), 5 intersection, 8 ring highway, 16 horizontal deck, 17 vertical deck
const NYC_META = { avC: 1, stC: 2, avE: 3, stE: 4, cross: 5, ring: 8, deckH: 16, deckV: 17 };

// landmark names by zone (the classic hand-placed labels + LANDMARK_NAMES sorted by where they belong)
const NYC_NAME_POOLS = {
    fin: ['ONE WALL TOWER', 'EXCHANGE ANNEX', 'LIBERTY PLAZA', 'FEDERAL RESERVE', 'FULTON BLOCK', 'PIER 11 DEPOT', 'WOOLWORTH BLDG', 'TRINITY CHURCH',
        'CITY HALL', 'TOMBS DETENTION', 'CHINATOWN ARCADE', 'LITTLE ITALY ROW', 'SEAPORT MUSEUM', 'BROOKLYN BRIDGE RAMP', 'WATER ST TOWERS', 'STONE ST TAVERNS',
        'BATTERY MARITIME', 'CASTLE CLINTON', 'WHITEHALL TERMINAL', 'BOWLING GREEN', 'BAXTER ST COURTS', 'VLADECK HOUSES', 'HENRY ST SETTLEMENT'],
    village: ['WEST VILLAGE', 'HUDSON LOFTS', 'SOHO CAST-IRON', 'NYU SCIENCE HALL', 'BOWERY FLATS', 'DELANCEY PLAZA', 'EAST RIVER YARD', 'BRIDGE TOWER',
        'STUYVESANT TOWN', 'COOPER UNION', 'HIGH LINE DEPOT', 'CHELSEA MARKET', 'PIER 57 SHEDS', 'GANSEVOORT MARKET', 'WASHINGTON SQ', 'BLEECKER ROW', 'ASTOR PLACE',
        'ST MARKS BLOCK', 'ALPHABET CITY', 'TOMPKINS SQ FLATS', 'EAST RIVER HOUSES', 'BELLEVUE HOSPITAL', 'KIPS BAY TOWERS'],
    midtown: ['CHELSEA PIERS', 'POSTAL SORTING', 'HERALD TOWER', 'EMPIRE SPIRE', 'METLIFE RUIN', 'MURRAY HILL', 'CHRYSLER ANNEX', 'UN SECRETARIAT', 'HELLS KITCHEN',
        'PORT AUTHORITY', 'ONE TIMES SQ', 'ROCKEFELLER CTR', 'ST. PATRICK BLK', 'LEXINGTON TOWER', 'CITIGROUP SPIRE', 'TURTLE BAY', 'FLATIRON BLDG', 'MADISON SQ GARDEN',
        'JAVITS CENTER', 'GRAND CENTRAL', 'BRYANT PARK LIBRARY', 'CARNEGIE HALL', 'COLUMBUS CIRCLE', 'TUDOR CITY', 'SUTTON PLACE', 'ROOSEVELT TRAM', 'QUEENSBORO RAMP',
        'HUDSON YARDS', 'PENN PLAZA', 'MACY HERALD SQ', 'KOREATOWN BLOCK', 'GARMENT LOFTS', 'TIMES SQ ARCADE', 'HELLS KITCHEN FLATS', 'DEWITT CLINTON', 'MANHATTAN PLAZA',
        'WEST SIDE YARD', 'PARK AVE ARMORY', 'LENOX HILL'],
    uptown: ['LINCOLN TOWERS', 'DAKOTA ANNEX', 'MET MUSEUM', '5TH AVE PENTHOUSE', 'LINCOLN CENTER', 'NATURAL HISTORY MUS', 'GUGGENHEIM', 'MT SINAI HOSPITAL',
        'APOLLO THEATER', 'COLUMBIA HALL', 'GRANT TOMB', 'CITY COLLEGE', 'HARLEM RIVER YARD', 'INWOOD ARMORY', 'CLOISTERS', 'YANKEE FERRY PIER', 'ASTOR ROW',
        'MANHATTAN VALLEY', 'MORNINGSIDE HEIGHTS', 'HAMILTON GRANGE', 'POLO GROUNDS TWRS', 'DYCKMAN HOUSES', 'RIVERSIDE CHURCH']
};

// Bridge register — the only place bridges are defined (dest / route are for the future region modes)
const NYC_BRIDGE_DEFS = [
    { id: 'broadway',     name: 'BROADWAY BRIDGE',            dest: 'THE BRONX (MARBLE HILL)',       route: 'US-9 / BROADWAY',           dir: 'N', at: 48,  lanes: 3 },
    { id: 'gwb',          name: 'GEORGE WASHINGTON BRIDGE',   dest: 'NEW JERSEY (FORT LEE)',         route: 'I-95',                      dir: 'W', at: 25,  lanes: 3, suspension: true },
    { id: 'hamilton',     name: 'ALEXANDER HAMILTON BRIDGE',  dest: 'THE BRONX (HIGHBRIDGE)',        route: 'I-95 / CROSS BRONX EXPWY',  dir: 'E', at: 25,  lanes: 3 },
    { id: 'macombs',      name: 'MACOMBS DAM BRIDGE',         dest: 'THE BRONX (CONCOURSE)',         route: 'W 155TH ST',                dir: 'E', at: 41,  lanes: 3 },
    { id: 'willis',       name: 'WILLIS AVENUE BRIDGE',       dest: 'THE BRONX (MOTT HAVEN)',        route: '1ST AVE / BRUCKNER BLVD',   dir: 'E', at: 55,  lanes: 3 },
    { id: 'rfk',          name: 'RFK TRIBOROUGH BRIDGE',      dest: 'QUEENS (ASTORIA)',              route: 'I-278',                     dir: 'E', at: 70,  lanes: 4, suspension: true },
    { id: 'queensboro',   name: 'QUEENSBORO BRIDGE',          dest: 'QUEENS (LONG ISLAND CITY)',     route: 'NY-25 / 59TH ST',           dir: 'E', at: 90,  lanes: 4, suspension: true },
    { id: 'williamsburg', name: 'WILLIAMSBURG BRIDGE',        dest: 'BROOKLYN (WILLIAMSBURG)',       route: 'DELANCEY ST',               dir: 'E', at: 113, lanes: 4, suspension: true },
    { id: 'manhattan',    name: 'MANHATTAN BRIDGE',           dest: 'BROOKLYN (DUMBO)',              route: 'CANAL ST / FLATBUSH AVE',   dir: 'E', at: 132, lanes: 3, suspension: true },
    { id: 'brooklyn',     name: 'BROOKLYN BRIDGE',            dest: 'BROOKLYN (BROOKLYN HEIGHTS)',   route: 'PARK ROW / BQE',            dir: 'E', at: 142, lanes: 4, suspension: true }
];

// V11.2: the revised bridge register for NEW New York games (layout `nyc2`): exactly 10 crossings — 1 at the Inwood tip,
// 4 over the Hudson (the GWB plus three fictional spans standing in for the Lincoln / Holland tunnels and the
// Edgewater ferry), 5 over the Harlem / East River. Rows are the 3-lane crosstown streets they run from.
const NYC_BRIDGE_DEFS_V2 = [
    { id: 'broadway',     name: 'BROADWAY BRIDGE',            dest: 'THE BRONX (MARBLE HILL)',       route: 'US-9 / BROADWAY',           dir: 'N', at: 48,  lanes: 3 },
    // Hudson River — four crossings to New Jersey
    { id: 'gwb',          name: 'GEORGE WASHINGTON BRIDGE',   dest: 'NEW JERSEY (FORT LEE)',         route: 'I-95',                      dir: 'W', at: 25,  lanes: 3, suspension: true },
    { id: 'riverside',    name: 'RIVERSIDE BRIDGE',           dest: 'NEW JERSEY (EDGEWATER)',        route: 'NJ-5 / RIVER RD',           dir: 'W', at: 55,  lanes: 3, suspension: true },
    { id: 'lincoln',      name: 'LINCOLN CROSSING',           dest: 'NEW JERSEY (WEEHAWKEN)',        route: 'NJ-495',                    dir: 'W', at: 90,  lanes: 4, suspension: true },
    { id: 'holland',      name: 'HOLLAND CROSSING',           dest: 'NEW JERSEY (JERSEY CITY)',      route: 'I-78',                      dir: 'W', at: 132, lanes: 3, suspension: true },
    // Harlem River & East River — five crossings to the Bronx, Queens and Brooklyn
    { id: 'hamilton',     name: 'ALEXANDER HAMILTON BRIDGE',  dest: 'THE BRONX (HIGHBRIDGE)',        route: 'I-95 / CROSS BRONX EXPWY',  dir: 'E', at: 25,  lanes: 3 },
    { id: 'willis',       name: 'WILLIS AVENUE BRIDGE',       dest: 'THE BRONX (MOTT HAVEN)',        route: '1ST AVE / BRUCKNER BLVD',   dir: 'E', at: 55,  lanes: 3 },
    { id: 'queensboro',   name: 'QUEENSBORO BRIDGE',          dest: 'QUEENS (LONG ISLAND CITY)',     route: 'NY-25 / 59TH ST',           dir: 'E', at: 90,  lanes: 4, suspension: true },
    { id: 'williamsburg', name: 'WILLIAMSBURG BRIDGE',        dest: 'BROOKLYN (WILLIAMSBURG)',       route: 'DELANCEY ST',               dir: 'E', at: 113, lanes: 4, suspension: true },
    { id: 'brooklyn',     name: 'BROOKLYN BRIDGE',            dest: 'BROOKLYN (BROOKLYN HEIGHTS)',   route: 'PARK ROW / BQE',            dir: 'E', at: 142, lanes: 4, suspension: true }
];

function makeNycLayout(base, opts = {}) {
    // V11.2: `opts` builds the revised world (layout nyc2): a wider map with the island shifted east so the Hudson
    // bridges are real spans, a wider Harlem River, the far shores pushed to the map edge and the 1 N / 4 W / 5 E
    // bridge register. Without opts this is the unchanged V11.1 island (layout nyc) that older saves keep loading.
    // V14 (world update): `opts.scale` builds the expanded island (layout nyc3, 1.5x in both directions): every
    // hand-placed row / column below goes through sc(); scale 1 (nyc / nyc2) reproduces the older worlds exactly
    const S = opts.scale || 1;
    const sc = (v) => S === 1 ? v : Math.round(v * S);
    const X0 = opts.shiftX || 0;                       // island shift in columns — every hand-placed column moves with it
    const cols = opts.cols || 128, rows = opts.rows || 176;
    const HARLEM = opts.harlemWidth || 6, QSHORE = opts.queensShore || 125, BKSHORE = opts.brooklynShore || 102;
    const BRIDGES = opts.bridges || NYC_BRIDGE_DEFS;
    const TIP = opts.islandTop || 5;                   // first island row (nyc2: 11 — the Harlem River bend above Inwood is wider)
    const N = cols * rows;
    const idx = (c, r) => r * cols + c;
    // ---- 1. the island outline (row -> [west shore col, east shore col]); rows 5..171 are island rows ----------
    // the Hudson side is nearly straight; the East River side curves out to the Lower East Side hook and the
    // Harlem River side falls away toward the Inwood tip
    const WEST_BASE = [[5, 43], [8, 37], [13, 29], [20, 23], [30, 19], [42, 16], [56, 14], [72, 13], [90, 12], [104, 12], [116, 13], [128, 14], [138, 16], [146, 19], [154, 24], [160, 29], [165, 35], [169, 43], [171, 50]];
    const EAST_BASE = [[5, 58], [8, 65], [13, 73], [20, 82], [28, 89], [36, 95], [44, 100], [52, 104], [60, 107], [72, 109], [84, 110], [96, 110], [104, 111], [112, 113], [118, 114], [124, 112], [130, 106], [136, 100], [142, 94], [148, 87], [154, 80], [160, 73], [165, 66], [169, 59], [171, 54]];
    // a later tip keeps the same pointed outline, merging with the original shore by row 20
    const WEST0 = TIP > 5 && S === 1 ? [[TIP, 43], [TIP + 2, 37], [TIP + 5, 29], [20, 23], ...WEST_BASE.slice(4)] : WEST_BASE;
    const EAST0 = TIP > 5 && S === 1 ? [[TIP, 58], [TIP + 2, 65], [TIP + 5, 73], [20, 82], ...EAST_BASE.slice(4)] : EAST_BASE;
    // scaled: the nyc2 outline (tip at row 11) stretched by S in both directions
    const tipScaled = (pts, a) => [[11, a[0]], [13, a[1]], [16, a[2]], [20, a[3]], ...pts.slice(4)].map(([r, c]) => [sc(r), sc(c)]);
    const WEST = S === 1 ? WEST0 : tipScaled(WEST_BASE, [43, 37, 29, 23]);
    const EAST = S === 1 ? EAST0 : tipScaled(EAST_BASE, [58, 65, 73, 82]);
    const lerpPts = (pts, r) => {
        if (r <= pts[0][0]) return pts[0][1];
        for (let i = 1; i < pts.length; i++) if (r <= pts[i][0]) { const [r0, v0] = pts[i - 1], [r1, v1] = pts[i]; return v0 + (v1 - v0) * (r - r0) / (r1 - r0); }
        return pts[pts.length - 1][1];
    };
    // low-frequency wobble so the shore is not a ruler line (never more than ±1 tile between neighbouring rows)
    const wob = (r, k) => Math.round(1.1 * Math.sin(r * 0.21 + k) + 0.8 * Math.sin(r * 0.083 + k * 2.3));
    const west = new Int16Array(rows), east = new Int16Array(rows);
    for (let r = 0; r < rows; r++) { west[r] = Math.round(lerpPts(WEST, r)) + wob(r, 0.7) + X0; east[r] = Math.round(lerpPts(EAST, r)) - wob(r, 2.1) + X0; }
    const ISLAND_R0 = TIP, ISLAND_R1 = sc(171);
    const land = new Uint8Array(N);
    for (let r = ISLAND_R0; r <= ISLAND_R1; r++) for (let c = west[r]; c <= east[r]; c++) land[idx(c, r)] = 1;
    // ---- 2. far shores: New Jersey (west edge), the Bronx (north-east), Queens / Brooklyn (east edge), Governors Island
    const eastSmooth = (r) => Math.round(lerpPts(EAST, Math.max(ISLAND_R0, Math.min(ISLAND_R1, r)))) + X0;
    const R50 = sc(50), R12 = sc(12), R118 = sc(118), R150 = sc(150), R32 = R150 - R118;
    const bronxShore = (r) => r < R50 ? eastSmooth(r) + HARLEM : Math.min(QSHORE, Math.round(eastSmooth(R50) + HARLEM + (r - R50) * (QSHORE - eastSmooth(R50) - HARLEM) / R12));
    const brooklynShore = (r) => r <= R118 ? QSHORE : (r <= R150 ? Math.round(QSHORE - (r - R118) * (QSHORE - BKSHORE) / R32) : BKSHORE);
    const mainland = new Uint8Array(N);
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            let m = false;
            if (c <= 1 && r <= sc(156)) m = true;                               // New Jersey
            else if (r <= 1 && c >= sc(34) + X0) m = true;                      // Marble Hill / the Bronx across the top bend
            else if (r >= 2 && r < sc(62) && c >= bronxShore(r)) m = true;      // the Bronx beyond the Harlem River
            else if (r >= sc(62) && c >= brooklynShore(r)) m = true;            // Queens, then Brooklyn curving in toward the Battery
            else if (((c - sc(90) - X0) / (5.5 * S)) ** 2 + ((r - sc(166)) / (3.6 * S)) ** 2 <= 1) m = true;   // Governors Island
            if (m && !land[idx(c, r)]) mainland[idx(c, r)] = 1;
        }
    }
    // ---- 3. coast clean-up: no one-tile spurs or notches (keeps the quay and the ring road 4-connected) --------
    const n4 = (c, r, arr) => (c > 0 && arr[idx(c - 1, r)]) + (c < cols - 1 && arr[idx(c + 1, r)]) + (r > 0 && arr[idx(c, r - 1)]) + (r < rows - 1 && arr[idx(c, r + 1)]);
    for (let pass = 0; pass < 3; pass++) {
        for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
            const i = idx(c, r);
            if (land[i] && n4(c, r, land) <= 1) land[i] = 0;
            else if (!land[i] && !mainland[i] && n4(c, r, land) >= 3) land[i] = 1;
        }
    }
    // water distance (Chebyshev, capped at 4) for every island tile
    const wd = new Uint8Array(N);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = idx(c, r);
        if (!land[i]) continue;
        let d = 4;
        for (let k = 1; k < 4 && d === 4; k++) {
            for (let dr = -k; dr <= k && d === 4; dr++) for (let dc = -k; dc <= k; dc++) {
                if (Math.max(Math.abs(dc), Math.abs(dr)) !== k) continue;
                const cc = c + dc, rr = r + dr;
                if (cc < 0 || rr < 0 || cc >= cols || rr >= rows || !land[idx(cc, rr)]) { d = k; break; }
            }
        }
        wd[i] = d;
    }
    const islandLand = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && land[idx(c, r)] === 1;
    // ---- 4. tiles: water / mainland / quay / ring highway / plaza ----------------------------------------------
    const tiles = new Uint8Array(N), meta = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
        if (land[i]) tiles[i] = wd[i] === 1 ? NYC_TILE.quay : (wd[i] <= 3 ? NYC_TILE.road : NYC_TILE.plaza);
        else tiles[i] = mainland[i] ? NYC_TILE.mainland : NYC_TILE.water;
        if (land[i] && wd[i] >= 2 && wd[i] <= 3) meta[i] = NYC_META.ring;
    }
    // ---- 5. the HQ compound at the Battery, Central Park, the street grid --------------------------------------
    const hq = { c: sc(53) + X0, r: sc(157) };
    const lz = {   // V14 (world update): scaled with the island (S = 1 keeps the V11.1 / V11.2 compound exactly)
        plaza: { c1: hq.c - sc(9), r1: hq.r - sc(9), c2: hq.c + sc(10), r2: hq.r + sc(7) },
        park: { c1: hq.c - sc(12), r1: hq.r - sc(11), c2: hq.c + sc(13), r2: hq.r + sc(10) },
        keepClear: { c1: hq.c - sc(12), r1: hq.r - sc(11), c2: hq.c + sc(13), r2: hq.r + sc(10) }
    };
    const park = { c1: sc(51) + X0, r1: sc(28), c2: sc(77) + X0, r2: sc(40) };               // Central Park (between Broadway and 5th, 165th-155th)
    const inRect = (q, c, r) => c >= q.c1 && c <= q.c2 && r >= q.r1 && r <= q.r2;
    const CANAL = sc(123);                                                       // the downtown grid starts at Canal St
    // crosstown streets [first row, lanes]; the 3-lane ones carry the bridges
    // ~10-row pitch: every block is deep enough for two rows of buildings back to back (or one row of tall ones)
    let streets = [[13, 2], [25, 3], [41, 3], [55, 3], [70, 3], [80, 2], [90, 3], [101, 2], [113, 3], [123, 3], [132, 3], [142, 3]].map(([r, w]) => [sc(r), w]);
    let avenuesUp = [[33, 3], [48, 3], [63, 3], [78, 2], [93, 3]].map(([c, w]) => [sc(c) + X0, w]);        // rows 5 .. Canal
    let avenuesDown = [[28, 2], [38, 2], [48, 3], [59, 2], [70, 2], [81, 2], [92, 2]].map(([c, w]) => [sc(c) + X0, w]);   // Canal .. the Battery
    // V14 (world update): the expanded island keeps the city's block size — a 2-lane street / avenue is added midway
    // wherever scaling opened a gap wider than an ordinary block
    const infill = (list, gapMax) => { const out = []; for (let i = 0; i < list.length; i++) { out.push(list[i]); const nx = list[i + 1]; if (!nx) continue; const a = list[i][0] + list[i][1], gap = nx[0] - a; if (gap > gapMax) out.push([a + Math.floor((gap - 2) / 2), 2]); } return out; };
    if (S > 1) { streets = infill(streets, 16); avenuesUp = infill(avenuesUp, 18); avenuesDown = infill(avenuesDown, 18); }
    const stampRoad = (c, r, m) => {
        if (!islandLand(c, r) || wd[idx(c, r)] < 2) return;                 // never on the quay, never on water
        if (inRect(park, c, r) || inRect(lz.park, c, r)) return;            // super-blocks keep their interior
        const i = idx(c, r);
        if (tiles[i] === NYC_TILE.road) { if (meta[i] !== NYC_META.ring) meta[i] = NYC_META.cross; return; }
        tiles[i] = NYC_TILE.road; meta[i] = m;
    };
    const stampAvenue = (c0, w, r0, r1) => { for (let r = r0; r <= r1; r++) for (let k = 0; k < w; k++) stampRoad(c0 + k, r, w === 3 ? (k === 1 ? NYC_META.avC : 0) : (k === 0 ? NYC_META.avE : 0)); };
    const stampStreet = (r0, w) => { for (let c = 0; c < cols; c++) for (let k = 0; k < w; k++) stampRoad(c, r0 + k, w === 3 ? (k === 1 ? NYC_META.stC : 0) : (k === 0 ? NYC_META.stE : 0)); };
    for (const [c0, w] of avenuesUp) stampAvenue(c0, w, ISLAND_R0, CANAL + 2);
    for (const [c0, w] of avenuesDown) stampAvenue(c0, w, CANAL, ISLAND_R1);
    for (const [r0, w] of streets) stampStreet(r0, w);
    // parks & the compound (plaza inside, park around it)
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = idx(c, r);
        if (tiles[i] !== NYC_TILE.plaza) continue;
        if (inRect(park, c, r)) tiles[i] = NYC_TILE.park;
        else if (inRect(lz.park, c, r) && !inRect(lz.plaza, c, r)) tiles[i] = NYC_TILE.park;
    }
    // ---- 6. bridges ------------------------------------------------------------------------------------------
    const bridges = [];
    for (const def of BRIDGES) {
        const b = Object.assign({}, def, { deck: null, ramp: null, plaza: null, checkpoint: null, entry: null, exit: null, towers: [], piers: [] });
        if (def.dir === 'N') b.at = sc(def.at) + X0;   // a northern bridge is placed by column: it moves with the island
        const lanes = def.lanes;
        if (def.dir === 'E' || def.dir === 'W') {
            const r0 = sc(def.at), r1 = r0 + lanes - 1;
            let shore, far;
            if (def.dir === 'E') {
                shore = Infinity; far = Infinity;
                for (let r = r0; r <= r1; r++) { let e = -1; for (let c = 0; c < cols; c++) if (land[idx(c, r)]) e = c; shore = Math.min(shore, e); let m = cols; for (let c = e + 1; c < cols; c++) if (mainland[idx(c, r)]) { m = c; break; } far = Math.min(far, m); }
                b.deck = { c0: shore + 1, r0, c1: far - 1, r1 };
                b.plaza = { c0: far, r0, c1: cols - 2, r1 };
                b.checkpoint = { c0: cols - 1, r0, c1: cols - 1, r1 };
                b.entry = { c: shore - 3, r: r0 + Math.floor(lanes / 2) };
                b.exit = { c: cols - 2, r: r0 + Math.floor(lanes / 2) };
            } else {
                shore = -Infinity; far = -Infinity;
                for (let r = r0; r <= r1; r++) { let w = cols; for (let c = cols - 1; c >= 0; c--) if (land[idx(c, r)]) w = c; shore = Math.max(shore, w); let m = -1; for (let c = w - 1; c >= 0; c--) if (mainland[idx(c, r)]) { m = c; break; } far = Math.max(far, m); }
                b.deck = { c0: far + 1, r0, c1: shore - 1, r1 };
                b.plaza = { c0: 1, r0, c1: far, r1 };
                b.checkpoint = { c0: 0, r0, c1: 0, r1 };
                b.entry = { c: shore + 3, r: r0 + Math.floor(lanes / 2) };
                b.exit = { c: 1, r: r0 + Math.floor(lanes / 2) };
            }
        } else {   // 'N': Inwood -> the top edge
            const c0 = sc(def.at) + X0, c1 = c0 + lanes - 1;
            let shore = Infinity, far = -Infinity;
            for (let c = c0; c <= c1; c++) { let t = rows; for (let r = 0; r < rows; r++) if (land[idx(c, r)]) { t = r; break; } shore = Math.min(shore, t); let m = -1; for (let r = t - 1; r >= 0; r--) if (mainland[idx(c, r)]) { m = r; break; } far = Math.max(far, m); }
            b.deck = { c0, r0: far + 1, c1, r1: shore - 1 };
            b.plaza = { c0, r0: 1, c1, r1: far };
            b.checkpoint = { c0, r0: 0, c1, r1: 0 };
            b.entry = { c: c0 + Math.floor(lanes / 2), r: shore + 3 };
            b.exit = { c: c0 + Math.floor(lanes / 2), r: 1 };
        }
        const horiz = def.dir !== 'N';
        // the ramp: the ring highway + quay under the bridge lanes become road so the lanes run straight onto the deck
        const spanC0 = Math.min(b.deck.c0, b.plaza.c0, b.checkpoint.c0), spanC1 = Math.max(b.deck.c1, b.plaza.c1, b.checkpoint.c1);
        const spanR0 = Math.min(b.deck.r0, b.plaza.r0, b.checkpoint.r0), spanR1 = Math.max(b.deck.r1, b.plaza.r1, b.checkpoint.r1);
        for (let r = spanR0; r <= spanR1; r++) for (let c = spanC0; c <= spanC1; c++) {
            const i = idx(c, r);
            const inDeck = c >= b.deck.c0 && c <= b.deck.c1 && r >= b.deck.r0 && r <= b.deck.r1;
            const inCp = c >= b.checkpoint.c0 && c <= b.checkpoint.c1 && r >= b.checkpoint.r0 && r <= b.checkpoint.r1;
            if (inCp) { tiles[i] = NYC_TILE.checkpoint; meta[i] = 0; mainland[i] = 1; land[i] = 0; continue; }
            if (inDeck || !mainland[i]) {
                // the deck proper, plus any far-shore water under the toll plaza rows (a ragged mainland shore)
                if (land[i] && !inDeck) continue;
                tiles[i] = NYC_TILE.bridge; meta[i] = horiz ? NYC_META.deckH : NYC_META.deckV;
                if (!land[i]) mainland[i] = 0;
            } else { tiles[i] = NYC_TILE.road; meta[i] = 0; }   // toll plaza across the far shore up to the checkpoint
        }
        // the ramp: quay / open ground under the lanes becomes road; a ramp tile with water beside it (a diagonal
        // shore) is an abutment and becomes deck instead, so no plain road tile ever touches the water
        const waterBeside = (c, r) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => { const cc = c + dc, rr = r + dr; return cc >= 0 && rr >= 0 && cc < cols && rr < rows && !land[idx(cc, rr)] && !mainland[idx(cc, rr)]; });
        const rampTiles = (c, r) => { const i = idx(c, r); if (land[i] && (tiles[i] === NYC_TILE.quay || tiles[i] === NYC_TILE.plaza || tiles[i] === NYC_TILE.sidewalk || tiles[i] === NYC_TILE.park)) { if (waterBeside(c, r)) { tiles[i] = NYC_TILE.bridge; meta[i] = horiz ? NYC_META.deckH : NYC_META.deckV; } else { tiles[i] = NYC_TILE.road; meta[i] = 0; } } };
        if (horiz) { for (let r = b.deck.r0; r <= b.deck.r1; r++) for (let k = 1; k <= 4; k++) rampTiles(def.dir === 'E' ? b.deck.c0 - k : b.deck.c1 + k, r); }
        else { for (let c = b.deck.c0; c <= b.deck.c1; c++) for (let k = 1; k <= 4; k++) rampTiles(c, b.deck.r1 + k); }
        const len = horiz ? (b.deck.c1 - b.deck.c0 + 1) : (b.deck.r1 - b.deck.r0 + 1);
        b.length = len;
        if (def.suspension && len >= 8) {
            const a = Math.round(len * 0.28), z = Math.round(len * 0.72);
            b.towers = horiz ? [{ c: b.deck.c0 + a, r: b.deck.r0 }, { c: b.deck.c0 + z, r: b.deck.r0 }] : [{ c: b.deck.c0, r: b.deck.r0 + a }, { c: b.deck.c0, r: b.deck.r0 + z }];
        }
        for (let k = 2; k < len - 1; k += 4) b.piers.push(horiz ? { c: b.deck.c0 + k, r: b.deck.r0 } : { c: b.deck.c0, r: b.deck.r0 + k });
        // V11.2: which end is the island's — the construction boundary (nyc-map.js bridgeBuildLimit) is measured from it
        b.islandEnd = def.dir === 'E' ? { c: b.deck.c0, r: b.deck.r0 } : (def.dir === 'W' ? { c: b.deck.c1, r: b.deck.r0 } : { c: b.deck.c0, r: b.deck.r1 });
        bridges.push(b);
    }
    // V11.2: a few abandoned civilian cars left on the decks (deterministic; placed by placeAbandonedVehicles). Only
    // the outer lanes are used so every bridge keeps a clear inner lane for heavy vehicles; roughly one car per bridge
    const bridgeCars = [];
    if (opts.bridgeCars) {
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
                const skew = (((i * 7 + k * 3) % 5) - 2) * 0.22 + ((i + k) % 4 === 3 ? 0.9 : 0);   // some slewed across the lane
                bridgeCars.push({ c, r, type: TYPES[(i + k) % 3], angle: base + skew });
            }
        });
    }
    // ---- 7. no dead ends: a ring tile with a single road neighbour is a stub at a concave corner -> quay ------
    const isRoad = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && tiles[idx(c, r)] === NYC_TILE.road;
    for (let pass = 0; pass < 6; pass++) {
        let changed = 0;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            const i = idx(c, r);
            if (tiles[i] !== NYC_TILE.road || meta[i] !== NYC_META.ring) continue;
            const nb = isRoad(c - 1, r) + isRoad(c + 1, r) + isRoad(c, r - 1) + isRoad(c, r + 1);
            if (nb <= 1) { tiles[i] = NYC_TILE.quay; meta[i] = 0; changed++; }
        }
        if (!changed) break;
    }
    // ---- 8. sidewalks: open ground beside any road ----------------------------------------------------------
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = idx(c, r);
        if (tiles[i] !== NYC_TILE.plaza && tiles[i] !== NYC_TILE.park) continue;
        if (inRect(lz.plaza, c, r)) continue;
        if (isRoad(c - 1, r) || isRoad(c + 1, r) || isRoad(c, r - 1) || isRoad(c, r + 1)) tiles[i] = NYC_TILE.sidewalk;
    }
    // ---- 8. city blocks for the building filler (grid cells; the filler clips them to open ground) ------------
    const cityBlocks = [];
    const avRanges = (list) => { const out = []; let prev = 0; for (const [c0, w] of list) { out.push([prev, c0 - 1]); prev = c0 + w; } out.push([prev, cols - 1]); return out; };
    const stRanges = (r0, r1) => { const out = []; let prev = r0; for (const [s0, w] of streets) { if (s0 < r0 || s0 > r1) continue; out.push([prev, s0 - 1]); prev = s0 + w; } out.push([prev, r1]); return out; };
    for (const [r0, r1] of stRanges(ISLAND_R0, CANAL - 1)) for (const [c0, c1] of avRanges(avenuesUp)) cityBlocks.push({ c0, r0, c1, r1 });
    for (const [r0, r1] of stRanges(CANAL + 3, ISLAND_R1)) for (const [c0, c1] of avRanges(avenuesDown)) cityBlocks.push({ c0, r0, c1, r1 });
    // ---- 9. objectives: the classic design projected into the island's land band (rows 6..146), HQ moved south -
    const bandAt = (rr) => { let w = cols, e = -1; for (let c = 0; c < cols; c++) if (land[idx(c, rr)]) { if (c < w) w = c; e = c; } return { w, e }; };
    const T = (c, r) => {
        const rr = Math.max(ISLAND_R0 + 1, Math.min(sc(146), Math.round(6 * S + (r - 2) / 89 * 140 * S)));
        const b = bandAt(rr);
        const inner0 = b.w + 5, inner1 = b.e - 6;
        return { c: Math.max(inner0, Math.min(inner1, Math.round(inner0 + ((c - 4) / 87) * (inner1 - inner0)))), r: rr };
    };
    const L = {
        id: opts.id || 'nyc', cols, rows,
        tiles, meta, tileNames: NYC_TILE_NAMES, bridges, bridgeCars, cityBlocks,
        canalRow: CANAL, zoneRows: { village: sc(93), midtown: sc(37), battery: sc(148) }, scale: S, islandRows: [ISLAND_R0, ISLAND_R1], west, east,
        avenues: avenuesUp.concat(avenuesDown).map(([c0, w]) => [c0, c0 + w - 1]),
        streets: streets.map(([r0, w]) => [r0, r0 + w - 1]),
        avenueCenters: [], streetCenters: [],
        land: (c, r) => islandLand(c, r),
        isMainland: (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && mainland[idx(c, r)] === 1,
        parks: [park],
        lz,
        hq,
        startDepot: Object.assign({}, base.startDepot, { c: hq.c + 7, r: hq.r + 3 }),
        depots: base.depots.map(([c, r, s, f]) => { const p = T(c, r); return [p.c, p.r, s, f]; }),
        crates: base.crates.map(([c, r]) => { const p = T(c, r); return [p.c, p.r]; }),
        hives: base.hives.map(h => Object.assign({}, h, h.type === 'hive_apex' ? { c: sc(64) + X0, r: sc(34) } : T(h.c, h.r))),
        districts: [],
        blocks: null,
        rubble: base.rubble.map(([c, r]) => { const p = T(c, r); return [p.c, p.r]; }),
        props: base.props.map(p => Object.assign({}, p, T(p.c, p.r))),
        packs: base.packs.map(p => Object.assign({}, p, T(p.c, p.r))),
        shelters: base.shelters.map(s => Object.assign({}, s, T(s.c, s.r))),
        outposts: base.outposts.map(o => Object.assign({}, o, T(o.c, o.r))),
        camps: base.camps.map(cp => Object.assign({}, cp, T(cp.c, cp.r))),
        abandoned: base.abandoned.map(([c, r, t]) => { const p = T(c, r); return [p.c, p.r, t]; }),
        lzExclusionRadius: 1000
    };
    // districts: the six classic bands on the new island — the Battery LZ is the whole southern tip
    const D = (id, r1, r2, c1 = 0, c2 = cols - 1) => { const d = Object.assign({}, base.districts.find(x => x.id === id), { c1, r1, c2, r2 }); L.districts.push(d); };
    const split = T(46, 66).c;
    D('battery', sc(148), rows - 1); D('financial', CANAL, sc(148) - 1); D('soho', sc(93), CANAL - 1, 0, split); D('les', sc(93), CANAL - 1, split + 1, cols - 1);
    D('midtown', sc(37), sc(93) - 1); D('centralpark', 0, sc(37) - 1);
    return L;
}
STD_LAYOUTS.nyc = makeNycLayout(STD_LAYOUTS.classic);
// V11.2: the corrected New York (longer bridges, 1 N / 4 W / 5 E, abandoned cars on the decks). 160 columns: the island
// sits 10 columns further east so the Hudson is a real river, the Harlem River is twice as wide and Queens / Brooklyn
// are pushed to the far edge. `nyc` (V11.1) stays registered so saves made on it keep their world.
STD_LAYOUTS.nyc2 = makeNycLayout(STD_LAYOUTS.classic, { id: 'nyc2', cols: 160, shiftX: 10, islandTop: 11, harlemWidth: 12, queensShore: 148, brooklynShore: 124, bridges: NYC_BRIDGE_DEFS_V2, bridgeCars: true });
// V11.1: which layout a NEW standard game uses — the revamped island is New York's (V11.2: its corrected version); the
// other city maps keep the V11 island so their worlds are untouched by the New York revamp
// V14 (world update): New York 1.5x — the same island, rivers, bridge register and objectives stretched by 1.5 in both
// directions (240 x 264 tiles, ~2.25x the area), the street grid infilled so blocks keep their size. Hives are the
// same seven, only further apart. nyc2 stays registered so saves made on it keep their world.
STD_LAYOUTS.nyc3 = makeNycLayout(STD_LAYOUTS.classic, { id: 'nyc3', scale: 1.5, cols: 240, rows: 264, shiftX: 15, islandTop: 16, harlemWidth: 18, queensShore: 222, brooklynShore: 186, bridges: NYC_BRIDGE_DEFS_V2, bridgeCars: true });
function defaultLayoutFor(mapId) { return mapId === 'manhattan' ? 'nyc4' : DEFAULT_STD_LAYOUT; }
