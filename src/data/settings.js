// Update 5: selectable city maps. All maps share the proven street grid / objective layout (so pathing & balance hold),
// but each has its own districts, skyline, building mix, colour palette and landmarks.
const MAP_DEFS = {
    manhattan: {
        id: 'manhattan', name: 'Manhattan', city: 'NYC', cityLong: 'New York City', lz: 'Battery Park LZ', hqName: 'Battery Park',
        blurb: 'Skyscraper canyons between the Hudson & East River. Tall towers, tight avenues. The original operation.',
        tint: null, wallMix: null, kindMap: null, heightMult: 1, districts: null, labels: null, hiveLabels: null
    },
    // V11.6: Brooklyn & Chicago are RETIRED — no longer offered for new games (CITY MAP shows New York only), kept
    // here so saves made on them still load and play exactly as before
    brooklyn: {
        id: 'brooklyn', retired: true, name: 'Brooklyn Docklands', city: 'BROOKLYN', cityLong: 'Brooklyn', lz: 'Red Hook Terminal LZ', hqName: 'Red Hook',
        blurb: 'Low-rise brownstones, brick warehouses and waterfront yards. Fewer towers, wider sightlines, more cover from rubble.',
        tint: 'rgba(150, 96, 52, 0.10)', wallMix: ['#6b3f2a', 0.35], kindMap: { skyscraper: 'warehouse', office: 'brownstone' }, heightMult: 0.6,
        districts: {
            battery: ['Red Hook Terminal LZ', 'RED HOOK LZ'], financial: ['Brooklyn Navy Yard', 'NAVY YARD'], soho: ['Williamsburg', 'WILLIAMSBURG'],
            les: ['Bushwick', 'BUSHWICK'], midtown: ['Downtown Brooklyn', 'DOWNTOWN BK'], centralpark: ['Prospect Park', 'PROSPECT PARK']
        },
        labels: ['NAVY YARD DRYDOCK', 'BUILDING 77', 'ATLANTIC TERMINAL', 'PIER 12 SHEDS', 'DUMBO LOFTS', 'WATCHTOWER BLDG',
            'BEDFORD ROWS', 'DOMINO REFINERY', 'KENT AVE LOFTS', 'MCCARREN HALL', 'KNICKERBOCKER FLATS', 'BUSHWICK MILLS',
            'NEWTOWN CREEK', 'BROADWAY TRIANGLE', 'GOWANUS WORKS', 'BAT FACTORY', 'BARCLAYS ARENA', 'WILLIAMSBURG BANK',
            'METROTECH CTR', 'BORO HALL ANNEX', 'FULTON MALL', 'COBBLE HILL ROWS', 'CARROLL GARDENS', 'BOERUM PLACE',
            'ATLANTIC YARDS', 'PARK SLOPE ROWS', 'FORT GREENE', 'CLINTON HILL', 'BED-STUY ROWS', 'CROWN HEIGHTS',
            'GRAND ARMY PLAZA', 'BROOKLYN MUSEUM', 'PROSPECT HEIGHTS', 'WINDSOR TERRACE'],
        hiveLabels: ['Navy Yard Subway Breach Hive', 'Red Hook Spore Hive', 'Williamsburg Subway Hive', 'Bushwick Foundry Hive',
            'Downtown BK Spore Spire Hive', 'Atlantic Ave Foundry Hive', 'Prospect Park Apex Overmind Hive']
    },
    chicago: {
        id: 'chicago', retired: true, name: 'Chicago Loop', city: 'CHICAGO', cityLong: 'Chicago', lz: 'Navy Pier LZ', hqName: 'Navy Pier',
        blurb: 'Steel-and-glass supertowers along Lake Michigan. The tallest skyline: towers block sight, aircraft rule the air.',
        tint: 'rgba(70, 110, 170, 0.10)', wallMix: ['#2c4a6e', 0.30], kindMap: { brownstone: 'office', warehouse: 'office' }, heightMult: 1.3,
        districts: {
            battery: ['Navy Pier LZ', 'NAVY PIER LZ'], financial: ['The Loop', 'THE LOOP'], soho: ['West Loop', 'WEST LOOP'],
            les: ['Streeterville', 'STREETERVILLE'], midtown: ['River North', 'RIVER NORTH'], centralpark: ['Lincoln Park', 'LINCOLN PARK']
        },
        labels: ['WILLIS TOWER', 'BOARD OF TRADE', 'AON CENTER', 'FEDERAL PLAZA', 'MONADNOCK BLDG', 'UNION STATION',
            'FULTON MARKET', 'RANDOLPH ROW', 'GREEKTOWN', 'OGILVIE TERMINAL', 'NAVY PIER SHEDS', 'NORTHWESTERN MED',
            'LAKE POINT TOWER', 'STREETERVILLE TWR', 'MERCHANDISE MART', 'WOLF POINT', 'MARINA CITY', 'TRIBUNE TOWER',
            'WRIGLEY BLDG', 'PRUDENTIAL PLAZA', 'CHASE TOWER', 'JOHN HANCOCK', 'WATER TOWER PL', 'OLD POST OFFICE',
            'CARBIDE BLDG', 'PALMOLIVE BLDG', 'DRAKE HOTEL', 'GOLD COAST FLATS', 'OLD TOWN ROWS', 'LINCOLN PARK ZOO',
            'CHICAGO HIST MUSEUM', 'DEPAUL HALL', 'GOLD COAST PENTHSE', 'LAKEVIEW TOWER'],
        hiveLabels: ['Loop "L" Station Breach Hive', 'Lakeshore Spore Hive', 'West Loop Subway Hive', 'Streeterville Foundry Hive',
            'River North Spore Spire Hive', 'Mag Mile Foundry Hive', 'Lincoln Park Apex Overmind Hive']
    }
};
// V11.6: maps a NEW game may use (old saves may still name a retired map)
function selectableMapId(id) { return MAP_DEFS[id] && !MAP_DEFS[id].retired ? id : 'manhattan'; }
const SAVE_VERSION = 3;   // V11 (version 1 & 2 saves still load — new fields get defaults)
const SAVE_VERSIONS_ACCEPTED = new Set([1, 2, 3]);
// Update 6: keys reserved exclusively for movement
const WASD_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
// Update 6: navigation
const NAV_STRUCTURE_CATS = new Set(['building', 'hive', 'depot', 'mercstruct', 'fort', 'shelter']);
const HORDE_SPACING = 14;

// ============================================================================
// Update 7: MOVEMENT PHYSICS — every soldier & vehicle has momentum.
//   accel / brake are px/s² (braking distance = v² / 2·brake, so it grows with speed);
//   turn is the hull turn rate in rad/s (vehicles & planes steer a heading and cannot strafe or reverse instantly;
//   wheeled vehicles turn slower at low speed, tracked vehicles can pivot in place).
//   Infantry & helicopters steer a velocity vector: sharp direction changes must first bleed off momentum.
// ============================================================================
const MOVE_PROFILES = {
    // infantry (vector steering)
    rifleman:     { accel: 230, brake: 380 },
    shotgunner:   { accel: 250, brake: 400 },
    sniper:       { accel: 200, brake: 360 },
    heavy:        { accel: 150, brake: 300 },   // MG + ammo load: slow to build speed
    engineer:     { accel: 220, brake: 360 },
    medic:        { accel: 230, brake: 380 },
    mechanic:     { accel: 210, brake: 360 },
    surv_civilian:{ accel: 170, brake: 300 },
    surv_medic:   { accel: 180, brake: 320 },
    surv_mechanic:{ accel: 180, brake: 320 },
    surv_militia: { accel: 210, brake: 350 },
    fooddelivery: { accel: 220, brake: 360 },   // Update 10
    riot:         { accel: 220, brake: 400 },   // owner request (V15): Riot Shield Trooper
    commander:    { accel: 230, brake: 380 },   // owner request (V15 small additions): Field Commander
    // V13: HAVOC Marines — a heavy mechanized suit: slow to build up speed, slow to stop (stimulant: see havoc.js)
    havoc_commander:   { accel: 150, brake: 290 },
    havoc_medic:       { accel: 155, brake: 295 },
    havoc_bulwark:     { accel: 130, brake: 270 },
    havoc_incinerator: { accel: 140, brake: 280 },
    havoc_gunner:      { accel: 125, brake: 265 },
    havoc_demo:        { accel: 130, brake: 270 },
    havoc_assault:     { accel: 155, brake: 295 },
    // light vehicles
    humvee:       { heading: true, accel: 120, brake: 230, turn: 2.6 },
    sedan:        { heading: true, accel: 130, brake: 210, turn: 2.8 },
    pickup:       { heading: true, accel: 110, brake: 190, turn: 2.4 },
    van:          { heading: true, accel: 80,  brake: 150, turn: 2.0 },
    // standard trucks / armour
    mrap:         { heading: true, accel: 85,  brake: 160, turn: 1.9 },
    stryker:      { heading: true, accel: 75,  brake: 150, turn: 1.8 },
    rockettruck:  { heading: true, accel: 70,  brake: 140, turn: 1.7 },
    flameapc:     { heading: true, accel: 75,  brake: 150, turn: 1.8 },
    supplytruck:  { heading: true, accel: 72,  brake: 135, turn: 1.8 },
    // heavy trucks & carriers
    heavysupply:  { heading: true, accel: 45,  brake: 95,  turn: 1.3 },
    // tracked
    bradley:      { heading: true, tracked: true, accel: 58, brake: 115, turn: 1.5 },
    trackedsupply:{ heading: true, tracked: true, accel: 48, brake: 115, turn: 1.35 },
    abrams:       { heading: true, tracked: true, accel: 40, brake: 85,  turn: 1.1 },
    // aircraft
    blackhawk:    { accel: 150, brake: 175 },
    apache:       { accel: 170, brake: 190 },
    chinook:      { accel: 100, brake: 125 },
    chinook_transport: { accel: 95, brake: 120 },   // Update 10.1 fix
    bomber:       { heading: true, plane: true, accel: 70, brake: 80, turn: 1.0 },
    strikejet:    { heading: true, plane: true, accel: 90, brake: 95, turn: 1.25 }   // strike aircraft update: tighter turns than the Bomber
};
const DEFAULT_INFANTRY_PROFILE = { accel: 220, brake: 360 };
const DEFAULT_VEHICLE_PROFILE = { heading: true, accel: 80, brake: 150, turn: 1.8 };
const STOP_BRAKE_BONUS = 1.25;     // a deliberate halt (stop order / arrival) brakes a little harder than cornering
const SAVE_SLOTS = ['auto', 'slot1', 'slot2', 'slot3'];
const AUTOSAVE_INTERVAL = 120;

function mixHex(hex, target, t) {
    const a = parseInt(hex.slice(1), 16), b = parseInt(target.slice(1), 16);
    const ch = (v, sh) => (v >> sh) & 255;
    const m = (sh) => Math.round(ch(a, sh) + (ch(b, sh) - ch(a, sh)) * t);
    return '#' + ((1 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)).toString(16).slice(1);
}

const DEFAULT_SETTINGS = { difficulty: 'standard', ammo: true, hunger: true, fuel: true, density: DEFAULT_DENSITY, densityV: 2, infiniteStart: false, autosave: true, mapId: 'manhattan',
    worldMode: 'standard',   // V14 (guidebook update): the only mode — Infinite Map Mode was removed
    showFps: true,
    trainFuel: true,   // V14: locomotives burn Oil (rail-trains.js railFuelOn)
    morale: true,      // Veterancy & morale: troop morale (panic) ON by default (veterancy-morale.js moraleOn)
    weather: true, dayNight: true, lowFx: false,
    music: true, musicVol: 60,   // Soundtrack: the 8-bit music ON by default at 60 % (music.js / soundtrack.js)   // Graphics overhaul: weather, day / night cycle, reduced effects (atmosphere.js — render-only)
    confirmDismantle: true };   // V13 (bomber payloads update): ask before dismantling a building   // V13: FPS readout ON by default (a stored settings object without the key gets it from here)
const AIRBASE_REFUEL_RATE = 4;    // fuel per second while stored
// V13: Airbase servicing (aircraft.js updateAirbaseService): fuel at the refuel rate above, full rearm in ~rearmTime s,
// full repair (0 -> 100% HP) in ~repairTime s; paid at the AMMO_DEFS / FORT_REPAIR prices; padMargin = how far beyond the
// Airbase footprint a LANDED helicopter still counts as on its apron (helicopters cannot land on the structure itself)
const AIRBASE_SERVICE = { tick: 0.5, fuelRate: AIRBASE_REFUEL_RATE, rearmTime: 30, repairTime: 45, padMargin: 64 };
const HELI_TYPES = new Set(['blackhawk', 'apache', 'chinook', 'chinook_transport']);
const PLANE_TYPES = new Set(['bomber', 'strikejet']);   // strike aircraft update: + the A-10 Strike Aircraft
const AIRCRAFT_TYPES = new Set(['blackhawk', 'apache', 'chinook', 'chinook_transport', 'bomber', 'strikejet']);

// Update 3: categories whose last-sighted state is remembered under grey fog of war (buildings / static objects)
const FOG_MEMORY_CATEGORIES = new Set(['hive', 'mercstruct', 'fort', 'shelter', 'crate', 'item', 'resdrop']);   // V13: + dropped Scrap / Oil salvage   // V11: dropped special items are remembered too
