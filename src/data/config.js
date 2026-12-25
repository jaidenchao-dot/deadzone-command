// ============================================================================
// 1. CONSTANTS & GAME DATA DEFINITIONS
// ============================================================================
// Update 10.1: single source of truth for the displayed version (home screen title, page title, HUD tag)
const GAME_TITLE = 'DEADZONE COMMAND';
const GAME_VERSION = 'V15';   // V15: the owner's "THIS IS NOW V15 UPDATE" checklist. V13: the ONE place the displayed version lives (title screen, page title, HUD tag; the build stamps index.html from it)
const TILE_SIZE = 32;
let MAP_COLS = 96;
let MAP_ROWS = 96;
let MAP_WIDTH = MAP_COLS * TILE_SIZE;   // 3072px
let MAP_HEIGHT = MAP_ROWS * TILE_SIZE; // 3072px
// Update 7: Infinite Map Mode uses an effectively endless world (16384 x 16384 tiles ≈ 524k px each way, start in
// the middle — hours of travel to any edge). Only chunks around the player's forces exist in memory.
const STD_MAP_TILES = 96;
// V14 (guidebook / railway update): Infinite Map Mode was REMOVED — the game is the New York map only. Saves made in
// that mode are refused with a message on load (parseSaveText); no chunk constants remain.

const UNIT_DEFS = {
    engineer: {
        name: 'Combat Engineer',
        hotkey: 'E',
        scrap: 75, fuel: 0, pop: 1, buildTime: 5.5,
        hp: 110, speed: 92, range: 115, damage: 9, fireRate: 0.65,
        vision: 240, weapon: 'pistol', frontRank: false,
        repairBuilding: 38, repairVehicle: 38,   // engineers repair (REPAIR [U] / right-click) — the original engineer rate, kept
        desc: 'Constructs bases, claims city Supply Depots with Resource Collectors [R], repairs structures/vehicles, and salvages crates.'
    },
    rifleman: {
        name: 'Assault Rifleman',
        hotkey: 'F',
        scrap: 95, fuel: 0, pop: 1, buildTime: 6.0,
        hp: 145, speed: 96, range: 185, damage: 15, fireRate: 0.34,
        vision: 270, weapon: 'rifle', frontRank: true,
        desc: 'Versatile M4A1 infantry trooper. Effective along avenues and intersections against Walkers and Runners.'
    },
    shotgunner: {
        name: 'Breacher Shotgunner',
        hotkey: 'G',
        scrap: 120, fuel: 15, pop: 1, buildTime: 6.5,
        hp: 195, speed: 92, range: 115, damage: 36, fireRate: 0.82, splash: 26,
        vision: 250, weapon: 'shotgun', frontRank: true,
        desc: 'Heavy Kevlar urban breacher firing 12-gauge buckshot blasts ideal for alley and street-corner ambushes.'
    },
    sniper: {
        name: 'Recon Sniper',
        hotkey: 'N',
        scrap: 165, fuel: 35, pop: 1, buildTime: 8.5,
        hp: 105, speed: 88, range: 355, damage: 88, fireRate: 1.45,
        vision: 400, weapon: 'sniper', frontRank: false, requiresArmory: true,
        desc: 'Long-range .50 BMG marksman with extended urban sightlines down city avenues. Eliminates Spitters and Brutes.'
    },
    heavy: {
        name: 'Heavy M249 Gunner',
        hotkey: 'H',
        scrap: 190, fuel: 45, pop: 2, buildTime: 9.5,
        hp: 250, speed: 78, range: 215, damage: 14, fireRate: 0.14,
        vision: 275, weapon: 'lmg', frontRank: true, requiresArmory: true,
        desc: 'Armored suppression specialist with high-rate M249 SAW light machine gun for locking down intersections.'
    },
    // Update 3: Combat Medic — cures infected humans before they turn
    medic: {
        name: 'Combat Medic',
        hotkey: 'M',
        scrap: 130, fuel: 25, pop: 1, buildTime: 7.0,
        hp: 120, speed: 96, range: 140, damage: 8, fireRate: 0.6,
        vision: 255, weapon: 'pistol', frontRank: false,
        treatCharges: 6, treatCooldown: 40,
        desc: 'Field medic carrying 6 anti-viral treatments. Cures infected soldiers & survivors before they turn [T]. Recharges for 40s once all 6 are spent.'
    },
    // Update 4: Combat Mechanic — repairs friendly buildings & vehicles
    mechanic: {
        name: 'Combat Mechanic',
        hotkey: 'R',
        scrap: 140, fuel: 20, pop: 1, buildTime: 7.0,
        hp: 140, speed: 92, range: 120, damage: 8, fireRate: 0.65,
        vision: 240, weapon: 'pistol', frontRank: false,
        repairBuilding: 45, repairVehicle: 60,
        desc: 'Field mechanic. Repairs damaged friendly buildings (45 HP/s) and vehicles (60 HP/s) [Y]. Automatically fixes nearby damaged equipment when idle.'
    },
    // Update 10: Food Delivery Personnel — collects rations from supply sources inside a player-drawn zone and hands
    // them to hungry troops (max 5 at a time). Unarmed support unit.
    fooddelivery: {
        name: 'Food Delivery Personnel', shortLabel: 'FOOD',
        hotkey: 'L',
        scrap: 110, fuel: 0, pop: 1, buildTime: 6.0,
        hp: 110, speed: 96, range: 0, damage: 0, fireRate: 1,
        vision: 230, weapon: null, frontRank: false, unarmed: true, foodCargo: 12,
        desc: 'Unarmed ration runner. SET DELIVERY ZONE [Z]: drag a rectangle — inside it the runner collects rations from supply vehicles (or buys them at the Command Center) and feeds up to 5 hungry troops at a time, automatically.'
    },
    // Owner request (V15 small additions): FIELD COMMANDER — a Barracks officer with a command aura (soldiers near him
    // hit harder / truer / react faster and their morale climbs steadily) and RALLY (every soldier in range to 90
    // morale, panics broken; 3-minute cooldown). Behaviour: src/game/field-commander.js (COMMANDER tuning).
    // owner request (V15): Riot Shield Trooper — melee only; untouchable from the front (riot-shield.js)
    riot: {
        name: 'Riot Shield Trooper',
        hotkey: 'T',
        scrap: 125, fuel: 10, pop: 1, buildTime: 7.0,
        hp: 230, speed: 82, range: 36, damage: 26, fireRate: 0.75,
        vision: 240, weapon: 'baton', frontRank: true, requiresArmory: true,
        desc: 'Riot shield and spiked baton, no ammunition. MODE [M]: SHIELD ONLY (the infected cannot hurt him from the front, he does not attack) or SHIELD & BATON (he strikes, but 30% of every blow gets through). Blocking tires him: once exhausted he takes damage and loses heart until he rests. His sides and back are open. Several of them lock shields in a SHIELD WALL [G].'
    },
    commander: {
        name: 'Field Commander', shortLabel: 'CMDR',
        hotkey: 'C',
        scrap: 280, fuel: 60, pop: 1, buildTime: 10.0,
        hp: 170, speed: 94, range: 150, damage: 13, fireRate: 0.55,
        vision: 300, weapon: 'pistol', frontRank: false,
        desc: 'Officer with a sidearm and a field radio; arrives as a VETERAN (rank 5). COMMAND AURA (about 9 tiles): soldiers near him deal +10% damage, aim 5% better, react 15% faster, and their morale rises steadily. RALLY [G] (3-minute cooldown): every soldier in range snaps to 90 morale — panicking troops pull themselves together at once.'
    },
    // V13: HAVOC MARINES — experimental mechanized super soldiers. Never trained individually (scrap 0, no hotkey):
    // they come only as a complete HAVOC Marine Battalion from the Battalion HQ, or when an ordinary soldier equips a
    // recovered HAVOC Mechanized Equipment Box (havoc.js). Main HP is exactly 500 (the armor research never
    // multiplies it); 2 Command Pop and 2 transport seats each; a separate 200 HP energy shield belt absorbs damage
    // first. `havoc` = the role key in HAVOC_ROLES (weapons, abilities, art).
    havoc_commander: {
        name: 'HAVOC Commander', shortLabel: 'H-CMD', havoc: 'commander', seats: 2,
        scrap: 0, fuel: 0, pop: 2, buildTime: 0,
        hp: 500, speed: 84, range: 210, damage: 62, fireRate: 0.9,
        vision: 300, weapon: 'pistol', frontRank: true,
        desc: 'Leader of a HAVOC Marine Battalion. Plasma Razor Saw (wide heated melee arc, sets the infected alight) in one hand, Heavy Combat Magnum in the other — both fire at the same time. Carries the battalion Radio and an A-10 Airstrike Flare.'
    },
    havoc_medic: {
        name: 'HAVOC Combat Medic', shortLabel: 'H-MED', havoc: 'medic', seats: 2,
        scrap: 0, fuel: 0, pop: 2, buildTime: 0,
        hp: 500, speed: 86, range: 195, damage: 40, fireRate: 0.7,
        vision: 280, weapon: 'pistol', frontRank: false,
        treatCharges: 12, treatCooldown: 40,
        desc: 'Mechanized field medic. Heavy Combat Pistol plus a Medical Pack that heals up to 5 patients at once (itself included). 12 anti-viral treatments [T]; recharges for 40 s once all are spent.'
    },
    havoc_bulwark: {
        name: 'HAVOC Bulwark', shortLabel: 'H-BLW', havoc: 'bulwark', seats: 2,
        scrap: 0, fuel: 0, pop: 2, buildTime: 0,
        hp: 500, speed: 78, range: 44, damage: 30, fireRate: 0.5,
        vision: 260, weapon: null, frontRank: true,
        desc: 'Shield-bearer. Energy Shield (cuts damage from the front, discharges a short-range electrical zap every few seconds) and a Heavy Razor Saw that hits every enemy in its arc. Not invulnerable — the shield only reduces frontal damage.'
    },
    havoc_incinerator: {
        name: 'HAVOC Incinerator', shortLabel: 'H-INC', havoc: 'incinerator', seats: 2,
        scrap: 0, fuel: 0, pop: 2, buildTime: 0,
        hp: 500, speed: 80, range: 230, damage: 9, fireRate: 0.12,
        vision: 270, weapon: 'flame', frontRank: true,
        desc: 'HAVOC flamethrower (continuous burning stream, uses napalm gel) and an incendiary grenade launcher (area blast that sets targets alight), firing at the same time.'
    },
    havoc_gunner: {
        name: 'HAVOC Heavy Gunner', shortLabel: 'H-GUN', havoc: 'gunner', seats: 2,
        scrap: 0, fuel: 0, pop: 2, buildTime: 0,
        hp: 500, speed: 76, range: 280, damage: 10, fireRate: 0.07,
        vision: 290, weapon: 'lmg', frontRank: true,
        desc: 'Arm-mounted minigun (very fast, moderate damage, spinning barrels) and a .50 cal heavy machine gun (slower, heavy hits). Independent ammunition and reloads.'
    },
    havoc_demo: {
        name: 'HAVOC Demolitionist', shortLabel: 'H-DEM', havoc: 'demo', seats: 2,
        scrap: 0, fuel: 0, pop: 2, buildTime: 0,
        hp: 500, speed: 76, range: 320, damage: 150, fireRate: 4.5,
        vision: 300, weapon: 'cannon', frontRank: false,
        desc: 'Portable Abrams Cannon (two-handed, 120mm shells, long reload, blast damage). OBLITERATION [O]: every eligible friendly howitzer fires one salvo in a SATURATE sheaf on a radio-covered point (Hold R rotates it). 180 s cooldown.'
    },
    havoc_assault: {
        name: 'HAVOC Assault Marine', shortLabel: 'H-AST', havoc: 'assault', seats: 2,
        scrap: 0, fuel: 0, pop: 2, buildTime: 0,
        hp: 500, speed: 86, range: 195, damage: 13, fireRate: 0.09,
        vision: 280, weapon: 'rifle', frontRank: true,
        desc: 'Heavy Assault SMG (two-handed, 40-round magazine plus reserve). The backbone of the HAVOC battalion.'
    },
    // Update 3: Rescued survivors — special player-owned units (not trainable, use no Command Pop)
    surv_civilian: {
        name: 'Rescued Civilian', shortLabel: 'CIV', isSurvivorUnit: true, unarmed: true,
        scrap: 0, fuel: 0, pop: 0, buildTime: 0,
        hp: 60, speed: 86, range: 0, damage: 0, fireRate: 1,
        vision: 180, weapon: null, frontRank: false,
        desc: 'Rescued civilian under your command. Unarmed. Move them to safety and use RETURN TO HQ [R] near your HQ: joins base support staff (+1 Command Pop).'
    },
    surv_medic: {
        name: 'Rescued Field Medic', shortLabel: 'S-MED', isSurvivorUnit: true, unarmed: true,
        scrap: 0, fuel: 0, pop: 0, buildTime: 0,
        hp: 70, speed: 86, range: 0, damage: 0, fireRate: 1,
        vision: 190, weapon: null, frontRank: false,
        desc: 'Rescued paramedic under your command. Patches up nearby infantry. RETURN TO HQ [R]: +1 Pop and HQ triage (infantry near HQ regenerate HP).'
    },
    surv_mechanic: {
        name: 'Rescued Mechanic', shortLabel: 'S-MEC', isSurvivorUnit: true, unarmed: true,
        scrap: 0, fuel: 0, pop: 0, buildTime: 0,
        hp: 80, speed: 82, range: 0, damage: 0, fireRate: 1,
        vision: 190, weapon: null, frontRank: false,
        desc: 'Rescued mechanic under your command. Patches up nearby vehicles. RETURN TO HQ [R]: +1 Pop and +10% Resource Collector output (max +50%).'
    },
    surv_militia: {
        name: 'Rescued Militia', shortLabel: 'MILI', isSurvivorUnit: true, armed: true,
        scrap: 0, fuel: 0, pop: 0, buildTime: 0,
        hp: 140, speed: 90, range: 190, damage: 13, fireRate: 0.6,
        vision: 240, weapon: 'rifle', frontRank: true,
        desc: 'Armed survivor fighting under your command. RETURN TO HQ [R] to enlist as a full Assault Rifleman (or base support staff if Command Pop is full).'
    }
};

// Update 3: Max distance from HQ at which rescued survivors can be ordered to RETURN TO HQ
const SURVIVOR_RETURN_RANGE = 500;
// Update 3: Infection tuning
const INFECTION_TIME = 18;
// Update 4: economy & population tuning
const MISSILE_LAUNCH_FUEL = 150;
const GRID_CELL = 128;
const ALERT_CELL = 256;   // Update 5: hive-mind alert grid resolution
let GRID_COLS = Math.ceil(MAP_WIDTH / GRID_CELL);
let GRID_ROWS = Math.ceil(MAP_HEIGHT / GRID_CELL);
let GRID_WRAP = false;

// V11: the standard campaign is no longer square — `layout` (STD_LAYOUTS entry) supplies its size
// (the first argument is kept for call compatibility; Infinite Map Mode no longer exists, so it is ignored)
function setWorldDimensions(_unused, layout = null) {
    const cols = layout ? layout.cols : STD_MAP_TILES;
    const rows = layout ? layout.rows : STD_MAP_TILES;
    MAP_COLS = cols; MAP_ROWS = rows;
    MAP_WIDTH = cols * TILE_SIZE; MAP_HEIGHT = rows * TILE_SIZE;
    GRID_WRAP = false;
    GRID_COLS = Math.ceil(MAP_WIDTH / GRID_CELL);
    GRID_ROWS = Math.ceil(MAP_HEIGHT / GRID_CELL);
}
const MAX_ENTITY_RADIUS = 48;
const COLLECTOR_YIELD_MULT = 1.5;      // V11.2: every Resource Collector's output x1.5 (early-game economy); rescued mechanics stack on top
const HEAVY_EXPLOSIVE_WEAPONS = new Set(['artillery', 'cannon', 'rockets', 'bomb', 'hellfire']);
// Owner request (bigger hordes): the density choices and the default (15x — "Full Outbreak"; 10x was the default before)
const DENSITY_LEVELS = [1, 5, 10, 15];
const DEFAULT_DENSITY = 15;
const validDensity = (v) => (DENSITY_LEVELS.includes(+v) ? +v : DEFAULT_DENSITY);
let ZOMBIE_POP_MULT = DEFAULT_DENSITY; // 15x infestation vs. Update 3 (Update 5: adjustable in Game Settings)
let HIVE_POP_CAP = 130 * ZOMBIE_POP_MULT;
const MEDIC_HEAL_RANGE = 150;
const MEDIC_HEAL_RATE = 7;

// ============================================================================
// UPDATE 5: AMMUNITION, SUPPLIES, FUEL, HUNGER & AIRBASE DATA
// ============================================================================
// Every ammunition / supply type in the game. weight = cargo points per unit; cost = refill price per unit at the Command Center.
const AMMO_DEFS = {
    pistol:     { name: '9mm Pistol Rounds',      short: '9MM',     weight: 0.02, scrap: 0.01,  fuel: 0 },
    rifle:      { name: '5.56mm Rifle Rounds',    short: '5.56',    weight: 0.02, scrap: 0.015, fuel: 0 },
    shotgun:    { name: '12-Gauge Shells',        short: '12GA',    weight: 0.05, scrap: 0.04,  fuel: 0 },
    sniper:     { name: '.50 BMG Sniper Rounds',  short: '.50BMG',  weight: 0.15, scrap: 0.2,   fuel: 0 },
    mg:         { name: '7.62mm MG Belts',        short: '7.62',    weight: 0.03, scrap: 0.02,  fuel: 0 },
    hmg:        { name: '.50 cal HMG Rounds',     short: '.50CAL',  weight: 0.12, scrap: 0.06,  fuel: 0.01 },
    autocannon: { name: '25/30mm Cannon Rounds',  short: '25MM',    weight: 0.3,  scrap: 0.25,  fuel: 0.04 },
    // V11.3: heavy munitions take far less cargo space (120mm 4 -> 2, rockets 8 -> 2.5, missiles 10 -> 3.5), so a fully
    // stocked truck hands a rocket truck ~65% of its rockets instead of ~20%; refill prices per round are unchanged
    tankshell:  { name: '120mm Tank Shells',      short: '120MM',   weight: 2,    scrap: 5,     fuel: 1.5 },
    rockets:    { name: '227mm Artillery Rockets',short: 'ROCKETS', weight: 2.5,  scrap: 11,    fuel: 5 },
    missiles:   { name: 'Hellfire Missiles',      short: 'MISSILE', weight: 3.5,  scrap: 18,    fuel: 8 },
    bombs:      { name: '500lb Bombs',            short: 'BOMBS',   weight: 25,   scrap: 30,    fuel: 14 },
    flame:      { name: 'Napalm Fuel Gel',        short: 'NAPALM',  weight: 0.5,  scrap: 0.15,  fuel: 0.3 },
    food:       { name: 'Field Rations',          short: 'RATIONS', weight: 0.5,  scrap: 0.3,   fuel: 0 },
    fuel:       { name: 'Vehicle Fuel (JP-8)',    short: 'FUEL',    weight: 0.2,  scrap: 0,     fuel: 0.25 },
    // Towed weapons / strike aircraft update: the towed mortar's bombs (carried by supply vehicles) and the strike jet's
    // 30mm belt and 70mm rockets (Airbase only — their supply-plan share is 0, like the Bomber's bombs at an Airbase)
    mortar:     { name: '120mm Mortar Bombs',     short: '120MORT', weight: 1.2,  scrap: 3,     fuel: 0.8 },
    gau8:       { name: '30mm GAU-8 Rounds',      short: '30MM',    weight: 0.2,  scrap: 0.12,  fuel: 0.02 },
    hydra:      { name: '70mm Hydra Rockets',     short: 'HYDRA',   weight: 1.5,  scrap: 6,     fuel: 2 }
};
const AMMO_ORDER = Object.keys(AMMO_DEFS);
// Standard supply-vehicle loadout: share of cargo capacity (by weight) used when refilling at the Command Center
const SUPPLY_PLAN = { pistol: 0.02, rifle: 0.08, shotgun: 0.04, sniper: 0.03, mg: 0.06, hmg: 0.06, autocannon: 0.07,
                      tankshell: 0.08, rockets: 0.08, missiles: 0.07, bombs: 0.02, flame: 0.06, food: 0.14, fuel: 0.14,
                      // towed weapons update: 0.05 of the old bombs share (a truck could never hand bombs to anyone) now
                      // carries mortar bombs (~31 on a standard truck); the strike jet's ammunition comes from Airbases only
                      mortar: 0.05, gau8: 0, hydra: 0 };
// V15: UNIVERSAL SUPPLY — supply vehicles (and the railway's ammunition cars / Station Managers) no longer carry each
// ammunition type separately: they hold ONE pool of supply points that pays for any ammunition, rations or fuel when
// it is handed over. A unit of each type costs AMMO_DEFS[t].supply points = its old cargo weight x SUPPLY_PER_CARGO
// (so the V11.3 carrying balance is unchanged: a rifle round = 1, a 120mm shell = 100, a 227mm rocket = 125, a ration
// = 25, a litre of fuel = 10). Holds were scaled by the same factor (standard truck 750 -> 37,500). Bombs (Bomber),
// 30mm GAU-8 and Hydra rockets (Strike Aircraft) stay Airbase-only (noSupply). The Command Center sells supply points
// at the AVERAGE price of the old standard loadout (SUPPLY_COST), so a full truck costs what it did before.
// V15 balance & supply: the HQ no longer sells supply — it is produced at Supply Factories (supply-economy.js);
// SUPPLY_COST stays as the reference price the factory batches are measured against.
const SUPPLY_PER_CARGO = 50;
for (const t of AMMO_ORDER) AMMO_DEFS[t].supply = Math.round(AMMO_DEFS[t].weight * SUPPLY_PER_CARGO * 100) / 100;
AMMO_DEFS.bombs.noSupply = true; AMMO_DEFS.gau8.noSupply = true; AMMO_DEFS.hydra.noSupply = true;
const SUPPLY_COST = (() => {   // Scrap / Fuel per supply point
    let s = 0, f = 0;
    for (const t of AMMO_ORDER) { const p = SUPPLY_PLAN[t] || 0; if (!p) continue; s += p / AMMO_DEFS[t].weight * AMMO_DEFS[t].scrap; f += p / AMMO_DEFS[t].weight * AMMO_DEFS[t].fuel; }
    return { scrap: s / SUPPLY_PER_CARGO, fuel: f / SUPPLY_PER_CARGO };
})();
const RATION_FOOD = 20;           // food points restored per ration
const HUNGER_DRAIN = 100 / 420;   // full -> empty in ~7 minutes (standard)
const STARVE_DEATH_TIME = 60;     // seconds at zero food before death
const SUPPLY_PULSE_RADIUS = 140;  // passive resupply aura
const SUPPLY_ORDER_RADIUS = 240;  // RESUPPLY command radius
// V11.3: the Command Center's resupply radius is FOUR Rifleman weapon ranges (4 x 185 = 740 px); supply vehicles inside it
// refill automatically (and the manual REFILL buttons use the same radius)
const HQ_REFILL_RANGE = UNIT_DEFS.rifleman.range * 4;
const HQ_AUTO_REFILL = { rate: 110 * SUPPLY_PER_CARGO, interval: 0.5, retry: 3 };   // supply points transferred per second per vehicle (V15: x50 = the old 110 cargo points); seconds between checks / after a shortfall

// Per-unit loadouts: primary ammo type + capacity per ammo type (each weapon tracks its own ammo)
const LOADOUTS = {
    engineer:     { primary: 'pistol',     ammo: { pistol: 60 } },
    rifleman:     { primary: 'rifle',      ammo: { rifle: 210 } },
    shotgunner:   { primary: 'shotgun',    ammo: { shotgun: 48 } },
    sniper:       { primary: 'sniper',     ammo: { sniper: 30 } },
    heavy:        { primary: 'mg',         ammo: { mg: 500 } },
    medic:        { primary: 'pistol',     ammo: { pistol: 60 } },
    mechanic:     { primary: 'pistol',     ammo: { pistol: 60 } },
    commander:    { primary: 'pistol',     ammo: { pistol: 72 } },   // owner request (V15 small additions)
    surv_militia: { primary: 'rifle',      ammo: { rifle: 120 } },
    humvee:       { primary: 'hmg',        ammo: { hmg: 400 } },
    mrap:         { primary: 'hmg',        ammo: { hmg: 450 } },
    stryker:      { primary: 'hmg',        ammo: { hmg: 500 } },
    bradley:      { primary: 'autocannon', ammo: { autocannon: 300 } },
    blackhawk:    { primary: 'mg',         ammo: { mg: 2400 } },
    abrams:       { primary: 'tankshell',  ammo: { tankshell: 40, mg: 1000 },
                    secondary: { weapon: 'lmg', ammoType: 'mg', name: 'Coaxial M240 MG', range: 210, damage: 9, fireRate: 0.12, splash: 0 } },
    rockettruck:  { primary: 'rockets',    ammo: { rockets: 72 } },   // rocket truck update: 36 -> 72 (x2)
    mortar:       { primary: 'mortar',     ammo: { mortar: 30 } },    // towed weapons update: 30 bombs, one per shot
    strikejet:    { primary: 'gau8',       ammo: { gau8: 1200, hydra: 80 } },   // strike aircraft update: 30mm belt + 80 rockets
    flameapc:     { primary: 'flame',      ammo: { flame: 260 } },
    apache:       { primary: 'missiles',   ammo: { missiles: 16, autocannon: 600 },
                    secondary: { weapon: 'autocannon', ammoType: 'autocannon', name: 'M230 30mm Chain Gun', range: 250, damage: 14, fireRate: 0.2, splash: 10 } },
    bomber:       { primary: 'bombs',      ammo: { bombs: 12 } },
    // V13: HAVOC Marines — every weapon slot has its own ammunition pool (HAVOC_ROLES in havoc.js); the supply system
    // refills them like any other unit's ammo types
    havoc_commander:   { primary: 'pistol',    ammo: { pistol: 72 } },
    havoc_medic:       { primary: 'pistol',    ammo: { pistol: 84 } },
    havoc_bulwark:     { primary: null,        ammo: {} },
    havoc_incinerator: { primary: 'flame',     ammo: { flame: 300, autocannon: 36 } },
    havoc_gunner:      { primary: 'mg',        ammo: { mg: 1200, hmg: 300 } },
    havoc_demo:        { primary: 'tankshell', ammo: { tankshell: 16 } },
    havoc_assault:     { primary: 'rifle',     ammo: { rifle: 400 } }
};
// Update 10: REALISTIC RELOADING — every weapon fires from a magazine / belt / breech that is refilled from the unit's
// ammunition reserve (`ammo[type]` stays the TOTAL rounds carried; `mag` is the loaded part of it, so nothing is ever
// duplicated). `single` weapons (tank shell, rocket salvo) start their loading cycle right after firing; everything else
// reloads when the magazine runs dry. Keyed by ammunition type, with per-unit overrides.
const MAGAZINE_DEFS = {
    pistol:     { mag: 15,  reload: 1.3 },
    rifle:      { mag: 30,  reload: 2.2 },
    shotgun:    { mag: 8,   reload: 3.4 },
    sniper:     { mag: 5,   reload: 3.0 },
    mg:         { mag: 100, reload: 5.0 },
    hmg:        { mag: 100, reload: 5.5 },
    autocannon: { mag: 70,  reload: 6.0 },
    tankshell:  { mag: 1,   reload: 1.55, single: true },
    rockets:    { mag: 6,   reload: 3.5,  single: true },
    missiles:   { mag: 8,   reload: 4.5 },
    bombs:      { mag: 4,   reload: 3.0 },
    flame:      { mag: 40,  reload: 4.0 }
};
const MAGAZINE_OVERRIDES = {
    blackhawk: { mag: 400, reload: 6.0 },          // twin miniguns: big ammo cans
    turret:    { mag: 150, reload: 4.0 },          // Sentry Auto-Turret belt box
    abrams_secondary: { mag: 200, reload: 5.0 },   // coaxial M240
    apache_secondary: { mag: 300, reload: 8.0 }    // M230 chain gun
};
// Update 10: Supply trucks serve a limited number of recipients at once and hand supplies over progressively
const SUPPLY_SLOTS = { units: 6, vehicles: 1 };
const SUPPLY_RATE = { unit: 3.0 * SUPPLY_PER_CARGO, vehicle: 12.0 * SUPPLY_PER_CARGO };   // supply points handed over per second per recipient (V15: same speed as before)
const SUPPLY_MIN_TIME = 1.2;                        // seconds — even a single ration hand-over takes a moment
// Update 10: Food Delivery Personnel
const FOOD_DELIVERY = { maxRecipients: 5, handoverTime: 1.6, needBelow: 70, carry: 12, scanInterval: 0.7, reach: 44 };
// Update 10: wall occupation & construction
const WALL_SLOTS = 2;                 // infantry positions on top of one wall section
// V11.2: three sequential wall upgrades — tier k has 2^k x the base section health (base = BUILDING_DEFS.wall.hp);
// tier 3 draws the armoured plating sprites, tiers 1-2 keep the original art. Costs are per section.
const WALL_UPGRADES = [
    { scrap: 45,  fuel: 0,  name: 'Reinforced Footing' },
    { scrap: 70,  fuel: 15, name: 'Steel Core' },
    { scrap: 110, fuel: 30, name: 'Armoured Plating' }
];
// V11.3: gates follow the walls — base health x5 (640 -> 3200) and three sequential tiers doubling it (6400 / 12800 /
// 25600 = 10 / 20 / 40 x the original gate); tier 3 draws the armoured gate sprites that match tier-3 walls
const GATE_UPGRADES = [
    { scrap: 70,  fuel: 10, name: 'Reinforced Hinges' },
    { scrap: 110, fuel: 30, name: 'Steel Core' },
    { scrap: 170, fuel: 50, name: 'Armoured Plating' }
];
// V11.3: paid wall / gate repair — Scrap per 1000 missing HP, more for higher tiers (x(1 + tier/2)); instant, never above max
// V11.4: each section has its own `cooldown` (seconds of game time) between paid repairs, and no section can be
// repaired while a hostile unit stands within `dangerRadius` px of it (5 tiles — on either side of the wall, seen or not)
const FORT_REPAIR = { scrapPer1000: 14, fuelPer1000: 2, tierMult: 0.5, cooldown: 180, dangerRadius: 160 };
// V11.3: Medic Tent — base: 3 patients at 14 HP/s (a Combat Medic heals ONE at 7 HP/s); two upgrades
const MEDIC_TENT_UPGRADES = [
    { scrap: 200, fuel: 50,  name: 'Field Surgery Ward',   slots: 5, rate: 18 },
    { scrap: 340, fuel: 110, name: 'Trauma Center',        slots: 8, rate: 24 }
];
// V11.3: Howitzer upgrades — tier 1 better shells, fire control & hydraulics; tier 2 adds a second barrel that fires
// ALTERNATELY (each barrel keeps the tier-1 cycle, so the battery's rate of fire doubles)
const ARTILLERY_UPGRADES = [
    { scrap: 420, fuel: 160, name: 'Fire Control & HE Shells', damage: 1.25, reload: 0.85, dispersion: 0.7 },
    { scrap: 760, fuel: 300, name: 'Twin-Barrel Mount',         damage: 1.25, reload: 0.85, dispersion: 0.6, dual: true }
];
// V11.3: Barracks Housing — a dedicated population building (+14 Command Pop finished) with two capacity upgrades
const HOUSING_UPGRADES = [
    { scrap: 200, fuel: 40, name: 'Second Floor',   pop: 8 },
    { scrap: 320, fuel: 90, name: 'Annex Block',    pop: 10 }
];
// V13 (resource storage): Scrap & Oil (= the existing "Fuel" resource) are stored PHYSICALLY. The Command Center has a
// modest built-in store; Resource Storage Depots hold more and link into networks (resource-network.js). Capacities per
// tier, the connection radii (px, measured from the building's centre) and the delivery / truck tuning live here.
const RES_STORAGE = {
    hq:    { scrap: 3000, fuel: 1200 },       // built-in Command Center store (start resources always fit: 550 x 1.6 = 880 Scrap) — V14 fix: was 1500 / 600
    depot: { scrap: 2500, fuel: 1250 },       // a base Resource Storage Depot — V14 fix: was 1000 / 500
    hqRange: 640,                             // 20 tiles — owner request: covers every wall of the EASY start (its corners are ~19 tiles out; was 16)
    depotRange: 416,                          // 13 tiles
    rescan: 1.0                               // s between full re-checks of the storage graph (events re-check at once)
};
const STORAGE_UPGRADES = [
    { scrap: 300, fuel: 80,  name: 'Expanded Bays',          capScrap: 5000, capFuel: 2500 },    // V14 fix: was 2000 / 1000
    { scrap: 600, fuel: 180, name: 'Bulk Silos & Tank Farm', capScrap: 10000, capFuel: 5000 }    // V14 fix: was 4000 / 2000
];
// Resource Mode cargo (Scrap + Oil together) per supply truck type — the trucks' original (pre-V10) cargo ratings, so the
// three keep their relative sizes. It is a separate hold: supplies left aboard stay sealed (untouched, never converted) and
// do not reduce it — trucks leave the factory fully stocked, so a shared hold would leave a new truck almost no room
// Owner request (after the Formation System Revamp): x10 — was 1000 / 2400 / 1600
const TRUCK_RES_CAP = { supplytruck: 10000, heavysupply: 24000, trackedsupply: 16000 };
// engineer material deliveries, resource trucks & salvage drops
const RES_LOGI = {
    farTiles: 70,          // a delivery route longer than this (tiles) gets the long-distance warning
    planRetry: 5,          // s before a delivery that found no materials looks again
    maxExpand: 60000,      // tiles a source search may expand (one Dijkstra over the nav grid per plan)
    stopBlock: 15,         // s an engineer that was stopped keeps its free materials before walking them back
    returnRetry: 8,        // s between attempts to return free materials when every store is full / unreachable
    dispatch: 2,           // s between checks for upgrade deliveries that have no engineer
    truckRate: 120,        // Scrap / Oil per second a truck loads or unloads
    truckReach: 70,        // px beyond both radii a truck must be from a depot / drop to load or unload
    dropMerge: 48          // px — salvage dropped this close to an existing drop is added to it (no piles of tiny drops)
};
// V11.3: horde response — how zombies and wave groups react to being shot
const HORDE_AI = {
    threatMemory: 6,        // s a group remembers where its members were hit from
    threatHits: 3,          // hits inside the memory window before a marching group reacts
    lagWait: 2.5,           // s the marching anchor waits for stragglers at most (then it moves on)
    stuckTime: 5,           // s without anchor progress before the route is re-planned / the objective changes
    goalMaxTime: 45,        // s cap on a hit zombie's walk toward its attacker
    goalReach: 1100,        // px — attackers further away than this are not chased by dormant zombies
    packRadius: 140,        // px — dormant pack-mates this close to a hit zombie move on the shooter with it (one group decision, not six)
    retargetCooldown: 4,    // s between group objective changes
    alertAmount: 0.35       // alert raised at the attacker's position by every hit zombie (throttled per zombie)
};
// Owner request (bigger hordes): surges are larger, grow with the density above 10x, and attack the base from several
// sides at once — every front marches to a staging point on its own side of the base, waits there until the other
// fronts are in position (or it comes under fire / maxHold runs out), then they all go in together (waves.js)
const SURGE = {
    boost: 1.35,            // every surge x1.35 the old size
    densRef: 10,            // density above this grows every horde proportionally (15x -> x1.5); below it nothing shrinks
    cap: 520,               // max budget of one surge at densRef (was 380), x the density factor
    fronts: (w) => Math.min(6, 2 + Math.floor(w / 3)),   // sides attacked: 2 at wave 1, 3 from 3, 4 from 6, 5 from 9, 6 from 12
    viaR: [720, 620, 860, 1000, 520],   // px from the base: where a front stages (first distance with open ground wins)
    minSep: 0.42,           // rad — staging points closer than this (seen from the base) count as the same side
    bearings: 32,           // bearings sampled around the base
    maxHold: 45             // s the first front waits at most for the others
};
// Owner request (V15 small additions): the infected attack live targets before buildings / walls when they can reach
// them (zombies.js findZombieTarget)
const ZOMBIE_LIVE_CATS = new Set(['unit', 'vehicle', 'survivor', 'merc', 'droid']);
const ZOMBIE_TARGETING = {
    maxChecks: 8,           // nearest live targets checked for a way to them per scan
    reachPad: 4             // px — a live target this close beyond the attack reach counts as "can hit now"
};
const WALL_RANGE_BONUS = 1.15;        // elevated firing position
const WALL_VISION_BONUS = 1.35;
// V13: engineers walk to the nearest REACHABLE working position within BUILD_REACH (engineering.js engineerWorkSpot)
const ENGINEER_SPOT = { margin: 10, maxExpand: 5000, spreadTiles: 3, keepTiles: 2, refresh: 4, failMemory: 3 };
// V13 fix: dismantling is engineer work — a finished structure is taken down by Combat Engineers on site over
// max(minTime, buildTime x timeMult) seconds (capped at maxTime), several engineers cooperate like on a construction
// site (constructionRate). `dispatch` = seconds between checks that send an idle engineer to an unattended structure.
const DISMANTLE = { timeMult: 0.5, minTime: 2, maxTime: 25, dispatch: 2 };
const BUILD_REACH = 70;               // V11.3: 26 -> 70 — engineers build ANY structure from this far (beyond radii), incl. past a wall section
const CLIMB_TIME = 0.8;
// Vehicle fuel: max tank, burn rate (ground: per 100px driven; air: per second airborne). Supply vehicles are exempt.
const FUEL_SPECS = {
    humvee: { max: 220, burn: 0.6 },  mrap: { max: 260, burn: 0.8 },  stryker: { max: 300, burn: 0.9 },
    bradley: { max: 320, burn: 1.0 }, abrams: { max: 450, burn: 1.6 }, rockettruck: { max: 280, burn: 0.9 },
    flameapc: { max: 260, burn: 1.0 },
    blackhawk: { max: 240, burn: 0.8, air: true }, apache: { max: 220, burn: 0.9, air: true }, bomber: { max: 300, burn: 1.1, air: true },
    strikejet: { max: 280, burn: 1.0, air: true },   // strike aircraft update
    chinook_transport: { max: 280, burn: 0.95, air: true }   // Update 10.1 fix: the transport is NOT fuel-exempt
};
const GROUND_IDLE_BURN = 0.01;
const DIFFICULTY_PRESETS = {
    recruit:  { label: 'RECRUIT',  startRes: 1.6,  wave: 0.7, hunger: 0.6, fuel: 0.7, ammo: 1.5,
                desc: 'More starting resources, smaller waves, slower hunger & fuel use, deeper magazines.' },
    standard: { label: 'STANDARD', startRes: 1.0,  wave: 1.0, hunger: 1.0, fuel: 1.0, ammo: 1.0,
                desc: 'The intended experience (default).' },
    veteran:  { label: 'VETERAN',  startRes: 0.75, wave: 1.3, hunger: 1.3, fuel: 1.2, ammo: 0.85,
                desc: 'Tighter economy, bigger hordes, faster hunger & fuel use, lighter loadouts.' }
};
