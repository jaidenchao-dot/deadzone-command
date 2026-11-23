// ============================================================================
// V11: STANDARD-CAMPAIGN MAP LAYOUTS
// ============================================================================
// Two layouts share the hand-designed objective set (HQ, depots, crates, 7 hives, shelters, outposts, bandit camps,
// infestation packs, props…):
//   classic — the original 96 x 96 square city (kept so every older save loads onto the world it was played on)
//   island  — V11: a 128 x 160 Manhattan-shaped island (Hudson / East River / Harbor around a tapered, bulging
//             outline). Every objective is projected from the classic design into the island's land band row by
//             row, so the relative layout (west / east / uptown / downtown) is preserved; city blocks are generated
//             procedurally inside the larger street grid (world-map.js), landmark names come from LANDMARK_NAMES.
const CLASSIC_BLOCKS = [
    // Financial District (rows 78-89)
    { c: 30, r: 78, w: 5, h: 4, kind: 'skyscraper', label: 'ONE WALL TOWER', wall: '#24303e', roof: '#344457', hPx: 26 },
    { c: 30, r: 85, w: 4, h: 4, kind: 'office', label: 'EXCHANGE ANNEX', wall: '#373e47', roof: '#48525e', hPx: 14 },
    { c: 50, r: 78, w: 5, h: 5, kind: 'skyscraper', label: 'LIBERTY PLAZA', wall: '#202b38', roof: '#2f3f52', hPx: 30 },
    { c: 58, r: 84, w: 6, h: 4, kind: 'office', label: 'FEDERAL RESERVE', wall: '#3d3a36', roof: '#524e48', hPx: 16 },
    { c: 70, r: 78, w: 4, h: 4, kind: 'brownstone', label: 'FULTON BLOCK', wall: '#4d322c', roof: '#634139', hPx: 10 },
    { c: 70, r: 85, w: 5, h: 4, kind: 'warehouse', label: 'PIER 11 DEPOT', wall: '#2f353d', roof: '#3f4752', hPx: 12 },
    // SoHo & Greenwich Village (rows 60-72)
    { c: 12, r: 60, w: 4, h: 4, kind: 'brownstone', label: 'WEST VILLAGE', wall: '#54362f', roof: '#6b453c', hPx: 10 },
    { c: 19, r: 68, w: 5, h: 4, kind: 'office', label: 'HUDSON LOFTS', wall: '#373e47', roof: '#49525e', hPx: 14 },
    { c: 30, r: 60, w: 4, h: 3, kind: 'brownstone', label: 'SOHO CAST-IRON', wall: '#473b35', roof: '#5c4d45', hPx: 11 },
    { c: 37, r: 68, w: 5, h: 4, kind: 'office', label: 'NYU SCIENCE HALL', wall: '#2b3847', roof: '#3b4c61', hPx: 16 },
    // Lower East Side (rows 60-72)
    { c: 50, r: 60, w: 5, h: 4, kind: 'brownstone', label: 'BOWERY FLATS', wall: '#52342d', roof: '#69433a', hPx: 10 },
    { c: 50, r: 68, w: 4, h: 4, kind: 'office', label: 'DELANCEY PLAZA', wall: '#363d47', roof: '#48515e', hPx: 13 },
    { c: 70, r: 60, w: 4, h: 4, kind: 'warehouse', label: 'EAST RIVER YARD', wall: '#30363d', roof: '#424a54', hPx: 12 },
    { c: 79, r: 68, w: 5, h: 4, kind: 'office', label: 'BRIDGE TOWER', wall: '#253140', roof: '#354659', hPx: 18 },
    // Midtown South (rows 42-54)
    { c: 12, r: 42, w: 5, h: 4, kind: 'warehouse', label: 'CHELSEA PIERS', wall: '#2e353d', roof: '#3e4752', hPx: 12 },
    { c: 18, r: 49, w: 5, h: 5, kind: 'office', label: 'POSTAL SORTING', wall: '#3b3934', roof: '#4f4c45', hPx: 15 },
    { c: 30, r: 42, w: 5, h: 4, kind: 'skyscraper', label: 'HERALD TOWER', wall: '#222e3d', roof: '#324359', hPx: 26 },
    { c: 40, r: 50, w: 4, h: 4, kind: 'skyscraper', label: 'EMPIRE SPIRE', wall: '#1f2b3a', roof: '#304257', hPx: 34 },
    { c: 50, r: 42, w: 6, h: 4, kind: 'skyscraper', label: 'METLIFE RUIN', wall: '#253242', roof: '#364961', hPx: 28 },
    { c: 59, r: 50, w: 5, h: 4, kind: 'office', label: 'MURRAY HILL', wall: '#4d352e', roof: '#63443b', hPx: 12 },
    { c: 70, r: 42, w: 5, h: 4, kind: 'skyscraper', label: 'CHRYSLER ANNEX', wall: '#283545', roof: '#3a4c63', hPx: 28 },
    { c: 79, r: 50, w: 5, h: 4, kind: 'office', label: 'UN SECRETARIAT', wall: '#213342', roof: '#2f485e', hPx: 22 },
    // Midtown North / Times Square (rows 24-36)
    { c: 12, r: 24, w: 5, h: 4, kind: 'warehouse', label: 'HELLS KITCHEN', wall: '#383430', roof: '#4a4540', hPx: 12 },
    { c: 18, r: 31, w: 5, h: 5, kind: 'office', label: 'PORT AUTHORITY', wall: '#323942', roof: '#434d59', hPx: 16 },
    { c: 30, r: 24, w: 4, h: 4, kind: 'skyscraper', label: 'ONE TIMES SQ', wall: '#1e2938', roof: '#2f4057', hPx: 30 },
    { c: 40, r: 32, w: 4, h: 4, kind: 'skyscraper', label: 'ROCKEFELLER CTR', wall: '#263240', roof: '#38495e', hPx: 28 },
    { c: 50, r: 24, w: 5, h: 4, kind: 'skyscraper', label: 'ST. PATRICK BLK', wall: '#2a3440', roof: '#3b4859', hPx: 24 },
    { c: 60, r: 32, w: 4, h: 4, kind: 'office', label: 'LEXINGTON TOWER', wall: '#23303e', roof: '#334559', hPx: 22 },
    { c: 70, r: 24, w: 5, h: 4, kind: 'skyscraper', label: 'CITIGROUP SPIRE', wall: '#212d3b', roof: '#324459', hPx: 28 },
    { c: 80, r: 32, w: 4, h: 4, kind: 'brownstone', label: 'TURTLE BAY', wall: '#4f352e', roof: '#66453c', hPx: 11 },
    // Upper West & Upper East Side flanking Central Park (rows 9-18)
    { c: 12, r: 9, w: 5, h: 4, kind: 'brownstone', label: 'LINCOLN TOWERS', wall: '#4d352e', roof: '#63453c', hPx: 14 },
    { c: 18, r: 15, w: 5, h: 4, kind: 'office', label: 'DAKOTA ANNEX', wall: '#3b3632', roof: '#4f4843', hPx: 16 },
    { c: 70, r: 9, w: 5, h: 4, kind: 'office', label: 'MET MUSEUM', wall: '#3e3b36', roof: '#545049', hPx: 14 },
    { c: 79, r: 15, w: 5, h: 4, kind: 'skyscraper', label: '5TH AVE PENTHOUSE', wall: '#24303e', roof: '#35475c', hPx: 22 }
];
// extra landmark names for the procedurally filled island (used after the 34 classic names)
const LANDMARK_NAMES = ['WOOLWORTH BLDG', 'TRINITY CHURCH', 'STUYVESANT TOWN', 'COOPER UNION', 'FLATIRON BLDG', 'MADISON SQ GARDEN', 'HIGH LINE DEPOT',
    'CHELSEA MARKET', 'JAVITS CENTER', 'GRAND CENTRAL', 'BRYANT PARK LIBRARY', 'CARNEGIE HALL', 'COLUMBUS CIRCLE', 'LINCOLN CENTER', 'NATURAL HISTORY MUS',
    'GUGGENHEIM', 'MT SINAI HOSPITAL', 'APOLLO THEATER', 'COLUMBIA HALL', 'GRANT TOMB', 'CITY COLLEGE', 'HARLEM RIVER YARD', 'INWOOD ARMORY',
    'CLOISTERS', 'YANKEE FERRY PIER', 'SEAPORT MUSEUM', 'CITY HALL', 'TOMBS DETENTION', 'CHINATOWN ARCADE', 'LITTLE ITALY ROW', 'TOMPKINS SQ FLATS',
    'EAST RIVER HOUSES', 'BELLEVUE HOSPITAL', 'KIPS BAY TOWERS', 'TUDOR CITY', 'SUTTON PLACE', 'ROOSEVELT TRAM', 'QUEENSBORO RAMP', 'LENOX HILL',
    'PARK AVE ARMORY', 'ASTOR ROW', 'MANHATTAN VALLEY', 'MORNINGSIDE HEIGHTS', 'HAMILTON GRANGE', 'POLO GROUNDS TWRS', 'DYCKMAN HOUSES',
    'RIVERSIDE CHURCH', 'HUDSON YARDS', 'PENN PLAZA', 'MACY HERALD SQ', 'KOREATOWN BLOCK', 'GARMENT LOFTS', 'TIMES SQ ARCADE', 'HELLS KITCHEN FLATS',
    'DEWITT CLINTON', 'MANHATTAN PLAZA', 'WEST SIDE YARD', 'PIER 57 SHEDS', 'GANSEVOORT MARKET', 'WASHINGTON SQ', 'BLEECKER ROW', 'ASTOR PLACE',
    'ST MARKS BLOCK', 'ALPHABET CITY', 'VLADECK HOUSES', 'HENRY ST SETTLEMENT', 'BAXTER ST COURTS', 'BROOKLYN BRIDGE RAMP', 'WATER ST TOWERS',
    'STONE ST TAVERNS', 'BATTERY MARITIME', 'CASTLE CLINTON', 'WHITEHALL TERMINAL', 'BOWLING GREEN'];
const KIND_PALETTES = {
    skyscraper: [['#24303e', '#344457'], ['#202b38', '#2f3f52'], ['#222e3d', '#324359'], ['#1f2b3a', '#304257'], ['#283545', '#3a4c63'], ['#1e2938', '#2f4057']],
    office: [['#373e47', '#48525e'], ['#3d3a36', '#524e48'], ['#2b3847', '#3b4c61'], ['#323942', '#434d59'], ['#23303e', '#334559'], ['#3b3632', '#4f4843']],
    brownstone: [['#4d322c', '#634139'], ['#54362f', '#6b453c'], ['#473b35', '#5c4d45'], ['#52342d', '#69433a'], ['#4f352e', '#66453c']],
    warehouse: [['#2f353d', '#3f4752'], ['#30363d', '#424a54'], ['#2e353d', '#3e4752'], ['#383430', '#4a4540']]
};

const STD_LAYOUTS = {};
STD_LAYOUTS.classic = {
    id: 'classic', cols: 96, rows: 96,
    avenues: [[8, 10], [26, 28], [46, 48], [66, 68], [86, 88]],
    streets: [[6, 7], [20, 22], [38, 40], [56, 58], [74, 76]],
    avenueCenters: [9, 27, 47, 67, 87], streetCenters: [6, 21, 39, 57, 75],
    land(c, r) { return !(c <= 3 || c >= 92 || r >= 92 || r <= 1); },
    parks: [{ c1: 29, r1: 8, c2: 65, r2: 19 }],
    lz: { park: { c1: 5, r1: 77, c2: 25, r2: 90 }, plaza: { c1: 8, r1: 79, c2: 22, r2: 89 }, keepClear: { c1: 8, r1: 79, c2: 23, r2: 89 } },
    hq: { c: 14, r: 84 },
    startDepot: { c: 21, r: 87, scrap: 16, fuel: 6 },
    depots: [[13, 67, 18, 7], [38, 83, 20, 8], [74, 82, 22, 9], [62, 66, 22, 9], [37, 48, 24, 10], [57, 30, 26, 12], [21, 14, 26, 12], [76, 14, 28, 14]],
    crates: [[23, 79], [31, 86], [54, 84], [81, 86], [17, 63], [36, 66], [56, 68], [78, 64], [18, 46], [37, 32], [56, 48], [77, 46], [35, 13], [56, 12], [80, 28]],
    hives: [
        { type: 'hive_subway',  c: 44, r: 83, label: 'Wall St Subway Breach Hive' },
        { type: 'hive_spore',   c: 81, r: 81, label: 'Liberty Spire Spore Hive' },
        { type: 'hive_subway',  c: 32, r: 65, label: 'Canal-Broadway Subway Hive' },
        { type: 'hive_foundry', c: 76, r: 65, label: 'Williamsburg Bridge Foundry Hive' },
        { type: 'hive_spore',   c: 36, r: 30, label: 'Times Square Spore Spire Hive' },
        { type: 'hive_foundry', c: 75, r: 32, label: 'Midtown East Foundry Hive' },
        { type: 'hive_apex',    c: 52, r: 12, label: 'Central Park Apex Overmind Hive' }
    ],
    districts: [
        { id: 'battery', name: 'Battery Park LZ', shortName: 'BATTERY PARK', c1: 4, r1: 76, c2: 27, r2: 91, rewardScrap: 150, rewardFuel: 50, status: 'reclaimed' },
        { id: 'financial', name: 'Financial District', shortName: 'FINANCIAL DIST', c1: 28, r1: 76, c2: 91, r2: 91, rewardScrap: 260, rewardFuel: 95, status: 'infested' },
        { id: 'soho', name: 'SoHo & Greenwich Village', shortName: 'SOHO & VILLAGE', c1: 4, r1: 58, c2: 46, r2: 75, rewardScrap: 240, rewardFuel: 85, status: 'infested' },
        { id: 'les', name: 'Lower East Side', shortName: 'LOWER EAST SIDE', c1: 47, r1: 58, c2: 91, r2: 75, rewardScrap: 260, rewardFuel: 95, status: 'infested' },
        { id: 'midtown', name: 'Midtown & Times Square', shortName: 'MIDTOWN', c1: 4, r1: 22, c2: 91, r2: 57, rewardScrap: 360, rewardFuel: 140, status: 'infested' },
        { id: 'centralpark', name: 'Central Park & Upper East', shortName: 'CENTRAL PARK N', c1: 4, r1: 2, c2: 91, r2: 21, rewardScrap: 420, rewardFuel: 165, status: 'infested' }
    ],
    blocks: CLASSIC_BLOCKS,
    rubble: [[27, 74], [28, 74], [47, 56], [48, 56], [67, 38], [67, 39], [42, 16], [43, 16], [42, 17], [82, 58], [83, 58], [15, 36], [16, 36]],
    props: [
        { type: 'taxi', c: 27, r: 71, dx: 12, dy: 0, rot: 1.57 }, { type: 'nypd', c: 25, r: 75, dx: 16, dy: 10, rot: 0.2 },
        { type: 'bus', c: 47, r: 70, dx: 16, dy: 0, rot: 1.45 }, { type: 'taxi', c: 45, r: 57, dx: 10, dy: 14, rot: -0.15 },
        { type: 'nypd', c: 67, r: 54, dx: 12, dy: 0, rot: 1.65 }, { type: 'taxi', c: 27, r: 36, dx: 18, dy: 0, rot: 1.3 },
        { type: 'bus', c: 47, r: 34, dx: 12, dy: 0, rot: 1.72 }, { type: 'nypd', c: 35, r: 21, dx: 0, dy: 14, rot: 0.1 },
        { type: 'taxi', c: 67, r: 18, dx: 14, dy: 0, rot: 1.57 }, { type: 'subway', c: 25, r: 63, dx: 0, dy: 0, rot: 0 },
        { type: 'subway', c: 45, r: 45, dx: 0, dy: 0, rot: 0 }, { type: 'subway', c: 65, r: 27, dx: 0, dy: 0, rot: 0 }
    ],
    packs: [
        { c: 34, r: 75, count: 5, mix: ['walker', 'runner'] }, { c: 48, r: 81, count: 6, mix: ['walker', 'walker', 'spitter'] },
        { c: 66, r: 86, count: 6, mix: ['walker', 'runner', 'brute'] }, { c: 86, r: 76, count: 5, mix: ['walker', 'spitter'] },
        { c: 22, r: 74, count: 5, mix: ['walker', 'runner'] }, { c: 10, r: 62, count: 5, mix: ['walker', 'walker', 'spitter'] },
        { c: 27, r: 62, count: 6, mix: ['runner', 'walker'] }, { c: 42, r: 63, count: 5, mix: ['walker', 'brute'] },
        { c: 56, r: 74, count: 6, mix: ['walker', 'runner', 'spitter'] }, { c: 67, r: 62, count: 6, mix: ['walker', 'walker', 'brute'] },
        { c: 86, r: 66, count: 5, mix: ['runner', 'spitter'] }, { c: 27, r: 50, count: 7, mix: ['walker', 'runner', 'spitter'] },
        { c: 47, r: 46, count: 8, mix: ['walker', 'runner', 'brute'] }, { c: 67, r: 48, count: 7, mix: ['walker', 'spitter', 'brute'] },
        { c: 27, r: 30, count: 8, mix: ['runner', 'runner', 'spitter'] }, { c: 47, r: 28, count: 8, mix: ['walker', 'runner', 'brute'] },
        { c: 67, r: 28, count: 7, mix: ['walker', 'spitter', 'brute'] }, { c: 34, r: 14, count: 7, mix: ['runner', 'spitter', 'brute'] },
        { c: 48, r: 16, count: 8, mix: ['walker', 'runner', 'brute'] }, { c: 67, r: 12, count: 7, mix: ['spitter', 'brute', 'walker'] }
    ],
    shelters: [
        { c: 13, r: 64, label: 'West Village Brownstone Basement', occupants: ['civilian', 'civilian', 'medic'] },
        { c: 23, r: 33, label: 'Port Authority Ticket Office', occupants: ['civilian', 'mechanic'] },
        { c: 69, r: 79, label: 'Fulton Block Pharmacy', occupants: ['civilian', 'medic'] },
        { c: 72, r: 13, label: 'Met Museum Storage Vault', occupants: ['civilian', 'civilian', 'mechanic'] }
    ],
    outposts: [
        { c: 35, r: 53, name: 'Penn Station Holdouts', militia: 3, extras: ['civilian'] },
        { c: 55, r: 34, name: 'Grand Central Militia', militia: 3, extras: ['mechanic'] }
    ],
    camps: [
        { c: 14, r: 50, name: 'Chelsea Scrapyard Gang', raiders: 3, gunners: 1, marksmen: 1, towers: 1, maxMembers: 6, lootScrap: 320, lootFuel: 120 },
        { c: 58, r: 64, name: 'Delancey Toll Crew', raiders: 4, gunners: 1, marksmen: 1, towers: 1, maxMembers: 7, lootScrap: 360, lootFuel: 140 },
        { c: 53, r: 50, name: 'Murray Hill Warlord Camp', raiders: 4, gunners: 2, marksmen: 2, towers: 2, maxMembers: 9, lootScrap: 480, lootFuel: 200 }
    ],
    abandoned: [[27, 68, 'civ_sedan'], [47, 62, 'civ_pickup'], [67, 70, 'civ_van'], [36, 57, 'civ_sedan'], [58, 39, 'civ_pickup'], [27, 44, 'civ_van'], [87, 35, 'civ_sedan'], [47, 24, 'civ_pickup'], [20, 21, 'civ_sedan'], [76, 7, 'civ_van']],
    lzExclusionRadius: 900
};

// ---- the Manhattan-shaped island -------------------------------------------------------------------------------
// outline: y (0 = north … 1 = south) -> [west shore, east shore] as fractions of the width. Narrow Inwood top, wide
// Upper Manhattan, the Lower East Side bulge, the tapered Battery tip.
const ISLAND_SHAPE = [
    [0.00, 0.44, 0.70], [0.06, 0.34, 0.82], [0.14, 0.20, 0.92], [0.26, 0.10, 0.95], [0.42, 0.05, 0.955],
    [0.58, 0.045, 0.97], [0.70, 0.06, 0.95], [0.80, 0.09, 0.86], [0.88, 0.14, 0.74], [0.94, 0.22, 0.62], [1.00, 0.34, 0.50]
];
function islandShore(rowFrac) {
    const t = Math.max(0, Math.min(1, rowFrac));
    for (let i = 1; i < ISLAND_SHAPE.length; i++) {
        const [y0, l0, r0] = ISLAND_SHAPE[i - 1], [y1, l1, r1] = ISLAND_SHAPE[i];
        if (t <= y1) { const k = (t - y0) / (y1 - y0); return { left: l0 + (l1 - l0) * k, right: r0 + (r1 - r0) * k }; }
    }
    const last = ISLAND_SHAPE[ISLAND_SHAPE.length - 1];
    return { left: last[1], right: last[2] };
}
function makeIslandLayout(base) {
    const cols = 128, rows = 160;
    // shoreline in tiles for a row (with a gentle, deterministic wobble so the coast is not a smooth curve)
    const shore = (r) => {
        const s = islandShore((r + 0.5) / rows);
        const w = Math.sin(r * 0.37) * 0.012 + Math.sin(r * 0.13 + 2) * 0.02;
        return { left: (s.left + w) * cols, right: (s.right - w * 0.8) * cols };
    };
    const land = (c, r) => { if (r < 2 || r >= rows - 2) return false; const s = shore(r); return c + 0.5 > s.left && c + 0.5 < s.right; };
    // classic design coordinates (land cols 4..91, rows 2..91) -> island tiles inside the land band of that row
    const T = (c, r) => {
        const rr = Math.max(2, Math.min(rows - 3, Math.round(r * rows / 96)));
        const s = shore(rr);
        const inner0 = Math.ceil(s.left) + 2, inner1 = Math.floor(s.right) - 3;
        return { c: Math.max(inner0, Math.min(inner1, Math.round(inner0 + ((c - 4) / 87) * (inner1 - inner0)))), r: rr };
    };
    const rect = (q) => { const a = T(q.c1, q.r1), b = T(q.c2, q.r2); return { c1: Math.min(a.c, b.c), r1: a.r, c2: Math.max(a.c, b.c), r2: b.r }; };
    const L = {
        id: 'island', cols, rows,
        avenues: [[8, 10], [28, 30], [48, 50], [68, 70], [88, 90], [108, 110]],
        streets: [[6, 7], [24, 26], [42, 44], [60, 62], [78, 80], [96, 98], [114, 116], [132, 134], [150, 151]],
        avenueCenters: [9, 29, 49, 69, 89, 109], streetCenters: [6, 25, 43, 61, 79, 97, 115, 133, 150],
        land,
        parks: base.parks.map(rect),
        lz: { park: rect(base.lz.park), plaza: rect(base.lz.plaza), keepClear: rect(base.lz.keepClear) },
        hq: T(base.hq.c, base.hq.r),
        startDepot: Object.assign({}, base.startDepot, T(base.startDepot.c, base.startDepot.r)),
        depots: base.depots.map(([c, r, s, f]) => { const p = T(c, r); return [p.c, p.r, s, f]; }),
        crates: base.crates.map(([c, r]) => { const p = T(c, r); return [p.c, p.r]; }),
        hives: base.hives.map(h => Object.assign({}, h, T(h.c, h.r))),
        districts: [],
        blocks: null,                                   // procedural (world-map.js generateIslandBlocks)
        rubble: base.rubble.map(([c, r]) => { const p = T(c, r); return [p.c, p.r]; }),
        props: base.props.map(p => Object.assign({}, p, T(p.c, p.r))),
        packs: base.packs.map(p => Object.assign({}, p, T(p.c, p.r))),
        shelters: base.shelters.map(s => Object.assign({}, s, T(s.c, s.r))),
        outposts: base.outposts.map(o => Object.assign({}, o, T(o.c, o.r))),
        camps: base.camps.map(cp => Object.assign({}, cp, T(cp.c, cp.r))),
        abandoned: base.abandoned.map(([c, r, t]) => { const p = T(c, r); return [p.c, p.r, t]; }),
        lzExclusionRadius: 1000
    };
    // the HQ compound must be solid ground: widen the plaza to a tidy rectangle around the Command Center
    // (a roomy compound: ~26 x 23 tiles of open ground to build the first base on)
    L.lz.plaza = { c1: L.hq.c - 7, r1: L.hq.r - 12, c2: L.hq.c + 14, r2: L.hq.r + 6 };
    L.lz.keepClear = { c1: L.hq.c - 9, r1: L.hq.r - 14, c2: L.hq.c + 16, r2: L.hq.r + 8 };
    L.lz.park = { c1: L.hq.c - 10, r1: L.hq.r - 15, c2: L.hq.c + 17, r2: L.hq.r + 8 };
    // districts: the classic row bands scaled to the island; splits at the projected classic column
    const row = (r) => Math.round(r * rows / 96);
    const splitAt = (c, rMid) => T(c, rMid).c;
    for (const d of base.districts) {
        const n = Object.assign({}, d);
        n.r1 = row(d.r1); n.r2 = row(d.r2);
        const rMid = (d.r1 + d.r2) / 2;
        n.c1 = d.c1 <= 4 ? 0 : splitAt(d.c1, rMid);
        n.c2 = d.c2 >= 91 ? cols - 1 : splitAt(d.c2, rMid);
        if (d.id === 'centralpark') n.r1 = 0;
        if (d.id === 'battery' || d.id === 'financial') n.r2 = rows - 1;
        L.districts.push(n);
    }
    // the paired districts must meet exactly at one column
    const pair = (a, b) => { const A = L.districts.find(d => d.id === a), B = L.districts.find(d => d.id === b); B.c1 = A.c2 + 1; };
    pair('battery', 'financial'); pair('soho', 'les');
    return L;
}
STD_LAYOUTS.island = makeIslandLayout(STD_LAYOUTS.classic);
const DEFAULT_STD_LAYOUT = 'island';
