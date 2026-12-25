const VEHICLE_DEFS = {
    humvee: {
        name: 'HMMWV Humvee',
        hotkey: 'V',
        scrap: 300, fuel: 95, pop: 2, buildTime: 8.5,
        hp: 620, speed: 155, range: 225, damage: 18, fireRate: 0.22,   // Update 10: 380 -> 620 (armored truck, ~4x a rifleman)
        vision: 320, capacity: 4, weapon: 'autocannon', radius: 18, turret: true, turretTurn: 3.4, muzzle: 16,
        crew: 'rifleman',   // Humvee crew update: ships with one soldier aboard (Pop 2 = hull 1 + gunner 1), see humvee-crew.js
        desc: 'Capacity: 4 Troops. High-speed street recon truck with roof-mounted .50 cal M2 Browning HMG. Comes with a gunner aboard — the .50 cal only fires while a soldier is inside (the first one aboard mans it). The next three soldiers fire from the top-right, bottom-left and bottom-right windows when COMBAT MODE [G] lowers the windows (windows down = 15% less armour; windows up = full armour, the default).'
    },
    mrap: {
        name: 'Cougar MRAP',
        hotkey: 'C',
        scrap: 420, fuel: 145, pop: 2, buildTime: 10.5,
        hp: 900, speed: 122, range: 220, damage: 22, fireRate: 0.28,   // Update 10: 620 -> 900 (V-hull MRAP)
        vision: 300, capacity: 6, weapon: 'autocannon', radius: 20, turret: true, turretTurn: 3.0, muzzle: 14,
        desc: 'Capacity: 6 Troops. Heavy V-hull ambush-resistant urban armored carrier built to breach infested blocks.'
    },
    stryker: {
        name: 'Stryker ICV',
        hotkey: 'T',
        scrap: 520, fuel: 190, pop: 3, buildTime: 12.0,
        hp: 980, speed: 132, range: 245, damage: 25, fireRate: 0.25,   // Update 10: 720 -> 980
        vision: 320, capacity: 9, weapon: 'autocannon', radius: 21, turret: true, turretTurn: 3.0, muzzle: 16,
        desc: 'Capacity: 9 Troops. 8x8 Infantry Carrier Vehicle capable of transporting a full 9-trooper squad down avenues.'
    },
    bradley: {
        name: 'M2 Bradley IFV',
        hotkey: 'B',
        scrap: 700, fuel: 270, pop: 3, buildTime: 14.0,
        hp: 1150, speed: 112, range: 275, damage: 38, fireRate: 0.34, splash: 22,   // Update 10: 880 -> 1150 (IFV armour)
        vision: 330, capacity: 6, firingPorts: true, weapon: 'autocannon', radius: 22, requiresArmory: true, turret: true, turretTurn: 2.2, muzzle: 23,
        desc: 'Capacity: 6 Troops. 25mm Bushmaster autocannon + Firing Ports allowing embarked infantry to shoot out!'
    },
    blackhawk: {
        name: 'UH-60 Black Hawk',
        hotkey: 'K',
        scrap: 820, fuel: 330, pop: 3, buildTime: 15.0,
        hp: 640, speed: 185, range: 245, damage: 17, fireRate: 0.13,   // Update 10: 540 -> 640
        vision: 390, capacity: 8, isAir: true, hasRotor: true, weapon: 'lmg', radius: 22, requiresArmory: true, fireArc: 1.7,
        desc: 'Capacity: 8 Troops. Air-assault helicopter that flies directly over skyscrapers, rubble, and rivers with twin miniguns.'
    },
    abrams: {
        name: 'M1A2 Abrams MBT',
        hotkey: 'M',
        scrap: 1050, fuel: 430, pop: 4, buildTime: 17.5,
        hp: 1650, speed: 96, range: 330, damage: 135, fireRate: 1.55, splash: 68,   // Update 10: 1450 -> 1650 (MBT stays the frontline anchor)
        vision: 340, capacity: 0, crushesZombies: true, weapon: 'cannon', radius: 24, requiresArmory: true, turret: true, turretTurn: 1.6, muzzle: 31,
        desc: 'Capacity: 0 (4-man tank crew fills hull). Fires 120mm HE splash shells and crushes small zombies on contact.'
    },
    // ===== Update 4: new military vehicles =====
    rockettruck: {
        name: 'M142 Rocket Artillery Truck', shortLabel: 'ROCKETS',
        hotkey: 'R',
        scrap: 650, fuel: 280, pop: 3, buildTime: 16.0,
        hp: 600, speed: 104, range: 860, damage: 52, fireRate: 4.2, splash: 54,   // Update 10: 520 -> 600 (still lightly armoured); Rocket truck update: range 430 -> 860 (x2)
        burst: 6, burstInterval: 0.13, burstSpread: 46,
        vision: 180, capacity: 0, weapon: 'rockets', radius: 22, requiresArmory: true, turret: true, turretTurn: 1.2, muzzle: 10,   // owner fix: vision 360 -> 180 (halved; attack range stays 860)
        desc: 'Long-range rocket artillery (860 px, 72 rockets). Fires a 6-rocket saturation salvo that shreds hordes and bandit forts, then needs a long reload. AUTO ATTACK [N] switches automatic fire on / off; FIRE SALVO [F] puts one salvo on any ground point in range. Its own crew sees only 180 px — it relies on spotters (any friendly unit, watchtower, aircraft) to find targets out to its range. Lightly armored — keep it behind the front line.'
    },
    // Towed weapons update: a heavy 120mm mortar on a two-wheel carriage. It cannot move by itself — a Humvee or a supply
    // truck tows it (HITCH [K]); unhitched it sets up and works like a small howitzer battery (towed-mortar.js)
    mortar: {
        name: 'M120 Heavy Towed Mortar', shortLabel: 'MORTAR',
        hotkey: 'O',
        scrap: 420, fuel: 90, pop: 2, buildTime: 14.0,
        hp: 380, speed: 0, range: 680, damage: 70, fireRate: 3.6, splash: 25,   // owner request (contracts update): blast radius halved 50 -> 25 (the howitzer 76 -> 38) — stays the weaker gun
        vision: 210, capacity: 0, weapon: 'artillery', radius: 15, requiresArmory: true, towed: true,
        desc: 'Heavy 120mm mortar on a towed carriage — it has NO engine: a Humvee or a supply truck must tow it (select the tow vehicle, HITCH MORTAR [K], click the mortar; right-clicking it works too). Unhitched it needs a few seconds to set up, then fires like a light howitzer battery: automatic fire on visible enemies within 680 px (HOLD FIRE / FRIENDLY FIRE switches), SINGLE SALVO / BARRAGE LOOP on the map and radio-directed Tactical-Map fire missions up to 2800 px. The farther it shoots, the wider its rounds scatter (about 30 px at 680 px, 50 px at 1400 px, 90 px at 2800 px). Weaker than a Howitzer (70 damage, smaller blast, slower, wider spread) and every round comes from its own LIMITED stock (30 bombs) — supply vehicles restock it.'
    },
    // Strike aircraft update: an A-10-style close-air-support jet (strike-jet.js). Built and serviced at the Airbase
    strikejet: {
        name: 'A-10 Strike Aircraft', shortLabel: 'STRIKE JET',
        hotkey: 'F',
        scrap: 1100, fuel: 460, pop: 3, buildTime: 20.0,
        hp: 900, speed: 250, range: 0, damage: 140, fireRate: 1, splash: 22,   // A-10 buff: was 90 / 18
        vision: 420, capacity: 0, isAir: true, weapon: 'strafe', radius: 24, requiresArmory: true,
        desc: 'Close-air-support jet modelled on the A-10 Warthog. GUN RUN [G]: it lines up and walks its nose-mounted 30mm rotary cannon along a strip you place (hold R to turn it) — no cooldown, it only needs ammunition (1200 rounds aboard, 10 per impact point — about three full runs; 140 damage per impact point). ROCKET STRIKE [T]: it fires 8 rockets into a designated zone per order (80 aboard). It never fires on its own. Rearmed, refuelled and repaired at an Airbase like the Bomber.'
    },
    flameapc: {
        name: 'M113 Flame APC', shortLabel: 'FLAME APC',
        hotkey: 'F',
        scrap: 480, fuel: 190, pop: 2, buildTime: 12.0,
        hp: 880, speed: 118, range: 125, damage: 15, fireRate: 0.18, splash: 30,   // Update 10: 700 -> 880 (tracked carrier)
        vision: 280, capacity: 4, weapon: 'flame', radius: 20, turret: true, turretTurn: 2.6, muzzle: 16,
        desc: 'Capacity: 4 Troops. Tracked carrier with a turret flamethrower. Short range, but every burst scorches whole clusters of infected — the go-to horde clearer.'
    },
    apache: {
        name: 'AH-64 Apache Gunship', shortLabel: 'APACHE',
        hotkey: 'G',
        scrap: 900, fuel: 380, pop: 3, buildTime: 18.0,
        hp: 720, speed: 175, range: 300, damage: 46, fireRate: 0.95, splash: 30,   // Update 10: 620 -> 720
        vision: 400, capacity: 0, isAir: true, hasRotor: true, weapon: 'hellfire', radius: 22, requiresArmory: true, fireArc: 0.95,
        desc: 'Attack helicopter firing Hellfire missiles over rooftops. Fast hunter-killer — but Acid Spitters can still hit it from the ground.'
    },
    bomber: {
        name: 'B-2 Spirit Bomber', shortLabel: 'BOMBER',
        hotkey: 'Z',
        scrap: 1250, fuel: 540, pop: 4, buildTime: 22.0,
        hp: 780, speed: 210, range: 85, agroRange: 420, damage: 170, fireRate: 1.3, splash: 80,   // Update 10: 700 -> 780
        vision: 440, capacity: 0, isAir: true, weapon: 'bomb', radius: 26, requiresArmory: true, fireArc: 0.5,
        desc: 'Flying-wing stealth bomber. Flies over target areas dropping 500lb bombs with a huge blast radius. Order it over a horde, hive or bandit fort. No guns — can\'t fight aircraft.'
    },
    // ===== Update 4: abandoned civilian vehicles (neutral until a soldier climbs in to drive) =====
    civ_sedan: {
        name: 'Abandoned Sedan', shortLabel: 'SEDAN', civilian: true,
        scrap: 0, fuel: 0, pop: 0, buildTime: 0,
        hp: 240, speed: 170, range: 0, damage: 0, fireRate: 1,
        vision: 230, capacity: 4, weapon: null, radius: 17,
        desc: 'Abandoned civilian sedan. Right-click it with infantry to climb in and drive (capacity 4). Unarmed and flimsy, but fast. Left empty, it is abandoned again.'
    },
    civ_pickup: {
        name: 'Abandoned Pickup Truck', shortLabel: 'PICKUP', civilian: true,
        scrap: 0, fuel: 0, pop: 0, buildTime: 0,
        hp: 330, speed: 160, range: 0, damage: 0, fireRate: 1,
        vision: 240, capacity: 3, weapon: null, radius: 18,
        desc: 'Abandoned pickup truck. Right-click it with infantry to climb in and drive (capacity 3). Sturdier than a sedan. Left empty, it is abandoned again.'
    },
    civ_van: {
        name: 'Abandoned Delivery Van', shortLabel: 'VAN', civilian: true,
        scrap: 0, fuel: 0, pop: 0, buildTime: 0,
        hp: 300, speed: 140, range: 0, damage: 0, fireRate: 1,
        vision: 220, capacity: 6, weapon: null, radius: 19,
        desc: 'Abandoned delivery van. Right-click it with infantry to climb in and drive (capacity 6). Slow but roomy. Left empty, it is abandoned again.'
    },
    // ===== Update 5: SUPPLY VEHICLES (carry every ammo type + rations + fuel; exempt from fuel use) =====
    supplytruck: {
        name: 'M977 Supply Truck', shortLabel: 'SUPPLY', hotkey: 'U',
        scrap: 260, fuel: 80, pop: 2, buildTime: 10.0,
        hp: 480, speed: 140, range: 0, damage: 0, fireRate: 1,   // Update 10: 420 -> 480; cargo 1000 -> 750 (75%)
        vision: 260, capacity: 2, weapon: null, radius: 20, supply: true, cargoCapacity: 750 * SUPPLY_PER_CARGO,   /* V15: supply points */
        desc: 'Standard wheeled supply truck (750 cargo, 2 troop seats in the cab). Carries every ammo type, rations & fuel. Hands supplies over to up to 6 troops + 1 vehicle at a time (takes a moment per recipient); refill at the Command Center.'
    },
    heavysupply: {
        name: 'HEMTT Heavy Supply Truck', shortLabel: 'HVY SUPPLY', hotkey: 'H',
        scrap: 420, fuel: 140, pop: 2, buildTime: 14.0,
        hp: 680, speed: 112, range: 0, damage: 0, fireRate: 1,   // Update 10: 620 -> 680; cargo 2400 -> 1800 (75%)
        vision: 260, capacity: 4, weapon: null, radius: 23, supply: true, cargoCapacity: 1800 * SUPPLY_PER_CARGO,
        desc: 'Heavy 8x8 logistics truck (1800 cargo, 4 troop seats). Sustains large operations. Slower and bigger.'
    },
    trackedsupply: {
        name: 'M548 Tracked Supply Carrier', shortLabel: 'TRK SUPPLY', hotkey: 'K',
        scrap: 380, fuel: 130, pop: 2, buildTime: 12.0,
        hp: 820, speed: 118, range: 0, damage: 0, fireRate: 1,   // Update 10: 760 -> 820; cargo 1600 -> 1200 (75%)
        vision: 260, capacity: 3, weapon: null, radius: 21, supply: true, tracked: true, cargoCapacity: 1200 * SUPPLY_PER_CARGO,
        desc: 'Armored tracked carrier (1200 cargo, 3 troop seats). Its tracks crawl over rubble that blocks wheeled vehicles.'
    },
    // Update 10.1 fix: TRANSPORT Chinook — 20 seats, carries ground vehicles too (seat cost by size, see TRANSPORT_SLOTS),
    // burns fuel like every other aircraft (only SUPPLY vehicles are fuel-exempt)
    chinook_transport: {
        name: 'CH-47 Transport Chinook', shortLabel: 'TRANSPORT', hotkey: 'T',
        scrap: 760, fuel: 320, pop: 3, buildTime: 16.0,
        hp: 700, speed: 160, range: 0, damage: 0, fireRate: 1,
        vision: 380, capacity: 20, isAir: true, hasRotor: true, twinRotor: true, weapon: null, radius: 26, unarmed: true, transport: true,
        desc: 'Heavy-lift transport: 20 troop seats. Ground vehicles ride along too — each takes seats by size (Abrams 10, Bradley 8, Humvee 6…). LAND it [O], then right-click it with troops or vehicles to load; unload on the ground (troops can also fast-rope while hovering). Uses fuel like any aircraft. Built at the Airbase.'
    },
    chinook: {
        name: 'CH-47 Supply Chinook', shortLabel: 'CHINOOK', hotkey: 'N',
        scrap: 700, fuel: 300, pop: 3, buildTime: 16.0,
        hp: 660, speed: 160, range: 0, damage: 0, fireRate: 1,   // Update 10: 600 -> 660; cargo 1200 -> 900 (75%)
        vision: 380, capacity: 6, isAir: true, hasRotor: true, twinRotor: true, weapon: null, radius: 26, supply: true, cargoCapacity: 900 * SUPPLY_PER_CARGO,
        desc: 'Twin-rotor airlift (900 cargo, 6 troop seats). Flies supplies and troops over skyscrapers and rubble to cut-off units. Built at the Airbase.'
    }
};

// Update 10.1 fix: seats a vehicle occupies inside a Transport Chinook (an Abrams = 10; smaller vehicles scale down with
// their footprint; aircraft can never be carried). Troops always take 1 seat.
const TRANSPORT_SLOTS = {};
for (const [k, d] of Object.entries(VEHICLE_DEFS)) TRANSPORT_SLOTS[k] = d.isAir ? Infinity : Math.max(3, Math.round(10 * (d.radius * d.radius) / (24 * 24)));

const BUILDING_DEFS = {
    hq: {
        name: 'Command Center HQ',
        hotkey: null,   // V11.3: Q is reserved for cancelling (the HQ was never trained from a menu anyway)
        scrap: 0, fuel: 0, size: 3, hp: 2200, vision: 400, popBonus: 10, buildTime: 0,
        desc: 'Battery Park Forward Command HQ. Trains Combat Engineers [E] and coordinates Tactical Cruise Missile strikes.'
    },
    collector: {
        name: 'Resource Collector',
        hotkey: 'R',
        scrap: 120, fuel: 0, size: 2, hp: 520, vision: 250, requiresDepot: true, buildTime: 10,
        desc: 'Built ONLY on Urban Supply Depots. Automatically extracts Scrap & Fuel over time. Upgradeable to Level 3 [U].'
    },
    barracks: {
        name: 'Infantry Barracks',
        hotkey: 'B',
        scrap: 175, fuel: 0, size: 2, hp: 760, vision: 280, popBonus: 6, buildTime: 18,
        desc: 'Trains individual infantry soldiers and increases Squad Command Limit (+6 Pop).'
    },
    battalionhq: {
        name: 'Battalion Command HQ',
        hotkey: 'N',
        scrap: 300, fuel: 60, size: 3, hp: 1050, vision: 310, popBonus: 12, buildTime: 30,
        requiresBarracks: true,
        desc: 'Trains entire pre-composed Infantry Battalions in droves at once (+12 Pop). Requires Infantry Barracks.'
    },
    motorpool: {
        name: 'Motor Pool Depot',
        hotkey: 'M',
        scrap: 320, fuel: 80, size: 3, hp: 920, vision: 300, popBonus: 8, buildTime: 26,
        desc: 'Constructs 10 classes of armored vehicles, troop transports, rocket artillery and aircraft (+8 Pop).'
    },
    armory: {
        name: 'Armory & Tech Lab',
        hotkey: 'Y',
        scrap: 340, fuel: 120, size: 2, hp: 680, vision: 270, buildTime: 24,
        desc: 'Unlocks Snipers, Heavy Gunners, Bradley IFV, Black Hawk, Abrams MBT, Artillery, Missile Silo, and the Technology Tree [T] (combat upgrades).'
    },
    artillery: {
        name: 'M777 Howitzer Battery',
        hotkey: 'Z',
        scrap: 520, fuel: 190, size: 2, hp: 560, vision: 310, buildTime: 30,
        range: 920, damage: 125, fireRate: 3.1, splash: 38, requiresArmory: true,   // owner request (contracts update): "Halve the artillery blast radius" 76 -> 38 (the V15 fixes had restored 76)
        // V11: range = MAXIMUM FIRE MISSION RANGE (Tactical Map + Radio); autoRange = local automatic engagement radius
        autoRange: 420,
        desc: 'Long-range 155mm artillery. Automatically engages visible enemies within 13 tiles (Hold Fire [H] stops that). Beyond that it fires only on radio-directed fire missions from the Tactical Map [TAB] — at any distance a radio operator observes, with slightly growing dispersion. Shells hurt friendly troops and structures too. UPGRADE [U]: better shells & fire control, then a twin-barrel mount firing alternately at double the rate.'
    },
    silo: {
        name: 'Tactical Missile Silo',
        hotkey: 'I',
        scrap: 820, fuel: 340, size: 2, hp: 820, vision: 320, buildTime: 40,
        requiresArmory: true, range: 4000,   // V11: maximum missile range (125 tiles); targets need radio coverage
        desc: 'Arms supersonic Tactical Cruise Missiles [L]. A strike needs target coordinates observed by a unit with an equipped Radio (Tactical Map [TAB] or a map click inside radio coverage). Each launch burns ' + 150 + ' Fuel; the 155 px blast hits friend and foe alike.'
    },
    turret: {
        name: 'Sentry Auto-Turret',
        hotkey: 'T',
        scrap: 160, fuel: 35, size: 1, hp: 440, vision: 290, buildTime: 8,
        range: 220, damage: 15, fireRate: 0.28, turretTurn: 3.2,
        desc: 'Automated 7.62mm street checkpoint turret. Automatically tracks and fires on nearby zombies (150-round belt, 4s reload). Can also be built ON TOP of a finished wall section for an elevated firing position.'
    },
    wall: {
        name: 'Sandbag Barricade',
        hotkey: 'L',
        scrap: 30, fuel: 0, size: 1, hp: 2200, vision: 140, buildTime: 3,   // V11.2: 5x the V10 section (440) — build time, cost & speed unchanged
        desc: 'Draggable reinforced street barricade. Click and drag horizontally, vertically or in an L-shape; corners and junctions connect automatically. Solid: nothing walks through it. Right-click a finished section with infantry to put 2 soldiers on top (elevated fire); build a Turret on it for a wall-mounted gun. Select finished sections and UPGRADE WALL [U] up to three times — each tier doubles their maximum health (tier 3 = armoured plating).'
    },
    gate: {
        name: 'Reinforced Blast Gate',
        hotkey: 'G',
        scrap: 60, fuel: 10, size: 1, hp: 3200, vision: 170, buildTime: 4,   // V11.3: 5x the V10 gate (640), like the walls — build time & cost unchanged
        desc: 'Checkpoint blast gate. Orientation follows the wall you drag it along (or rotate with [R]). Auto-opens for friendly troops/vehicles and seals against hordes. Select finished gates and UPGRADE GATE [U] up to three times — each tier doubles their maximum health (tier 3 = armoured plating matching tier-3 walls).'
    },
    // Update 5: Airbase — aircraft construction, storage (3 helicopters + 3 planes) and refuelling
    airbase: {
        name: 'Airbase', hotkey: '0',   // owner request: built from the engineer menu now (P = PURSUE there, every letter is taken); V15: 7 -> 0 (keys 1–9 select squads)
        scrap: 600, fuel: 220, size: 4, hp: 1500, vision: 340, popBonus: 6, buildTime: 35,
        desc: 'Builds helicopters & planes. Stores up to 3 helicopters (helipads) and 3 planes (runway): right-click it with aircraft selected to land & store them. Stored aircraft stop burning fuel and are SERVICED: refuelled, rearmed and repaired to 100% over time (helicopters LANDED on its apron, right beside it, too — up to the free helipads), paid in Scrap & Fuel at the usual refill / repair prices.'   // V13: full servicing
    },
    // Update 6: field hospital — automatically treats wounded friendly troops inside its radius, one patient at a time
    medictent: {
        name: 'Medic Tent', hotkey: '[',   // owner request: built from the engineer menu now (C = HOUSING there); V15: 8 -> [ (keys 1–9 select squads; - / = zoom)
        scrap: 240, fuel: 40, size: 2, hp: 520, vision: 260, buildTime: 16,
        healRadius: 190, healRate: 14, healSlots: 3,   // V11.3: 3 patients at once at 14 HP/s (was 1 at 11); two upgrades (MEDIC_TENT_UPGRADES)
        desc: 'Field hospital. Automatically treats the most injured friendly troops inside its radius (190) — three patients at a time at 14 HP/s (a Combat Medic treats one at 7 HP/s). UPGRADE TENT [U] twice for more beds and faster treatment. Does not heal vehicles, buildings or enemies. Also cures INFECTION inside its radius: 10 anti-viral treatments (one per cure), all 10 reloaded after the same ' + UNIT_DEFS.medic.treatCooldown + 's as a Combat Medic once spent.'   // V13: + infection cures
    },
    // V11.3: Barracks Housing — accommodation that raises the Command Population limit (no production of its own)
    housing: {
        name: 'Barracks Housing', hotkey: 'C',
        scrap: 220, fuel: 30, size: 2, hp: 700, vision: 240, popBonus: 14, buildTime: 20,
        desc: 'Troop accommodation block. Raises the Command Population limit by +14 once an engineer has finished it (several stack); UPGRADE HOUSING [U] twice for +8 and +10 more. Up to 30 troops can REST inside (right-click it with troops selected): slow healing, morale recovery and rations, paid in supply points from the supply stores of its storage network or from supply cars of trains standing nearby. Trains nothing — build Barracks, Battalion HQ or Motor Pool for that.'
    },
    // Update 10: Watchtower — elevated observation post with a long sight line (no weapon)
    watchtower: {
        name: 'Watchtower', hotkey: 'O',
        scrap: 140, fuel: 20, size: 1, hp: 480, vision: 434, buildTime: 14, elevated: true,   // Update 10.1 fix: 70% of the original 620
        desc: 'Elevated observation post. Reveals a wide area around it (434 px sight line vs. 270 for a rifleman) once an engineer has finished building it. Unarmed — pair it with turrets and walls to see hordes coming.'
    },
    // V13 (resource storage): physical Scrap & Oil store with a circular connection range (RES_STORAGE / STORAGE_UPGRADES)
    storage: {
        name: 'Resource Storage Depot', hotkey: 'F',
        scrap: 180, fuel: 40, size: 2, hp: 900, vision: 240, buildTime: 18,
        desc: 'Industrial store for Scrap and Oil: 2,500 Scrap / 1,250 Oil (UPGRADE STORAGE [U]: 5,000 / 2,500, then 10,000 / 5,000). Collectors, production buildings and blueprints within its 13-tile connection range use its stock directly; depots within range of each other (or of the Command Center) link into one network. Engineers and Resource Mode supply trucks can collect from it.'
    },
    // Formation System Additions: raises whole armies in the player's own formations (army-command.js); locked until the
    // Technology-Tree research 'army1' (Organized Army I)
    armycmd: {
        name: 'Army Command Center', hotkey: ']',   // V15: 9 -> ] (keys 1–9 select squads; - / = zoom)
        requiresTech: 'army1',
        scrap: 900, fuel: 350, size: 3, hp: 1500, vision: 340, buildTime: 36,
        desc: 'Raises whole armies from your own formations: pick a blueprint drawn in the Formation Editor, click where the army should gather, and its troops are produced one by one at 10% less than their normal price, walk to their own slot and become a squad. RESTOCK replaces the losses of an army and puts it back in formation.'
    },
    // owner request (V15 additions): trains soldiers, armed vehicles and armed aircraft up the veterancy ranks
    // (training-center.js — up to Elite; Hero only in battle)
    trainingcenter: {
        name: 'Training Center', hotkey: ';',
        scrap: 650, fuel: 180, size: 3, hp: 1400, vision: 300, buildTime: 32,
        desc: 'Drill ground, firing range and vehicle / helicopter pads. Right-click it with soldiers, armed armoured vehicles or armed aircraft selected to send them in (room for 50 troops, 3 vehicles and 3 aircraft). Inside, each of them trains one veterancy rank at a time up to Elite — every rank is paid from the storage network when it starts, and higher ranks cost much more and take much longer (vehicles and aircraft more than troops). PROGRAM [K] picks the pace: FIELD DRILL (cheap, slow), STANDARD, INTENSIVE (fast, expensive). The last rank, Hero, can only be earned in battle.'
    },
    // owner request (V15): keeps 1–10 combat droids patrolling an area (droid-patrol.js); Technology Tree "Droid Patrol Program"
    droidstation: {
        name: 'Droid Patrol Station', hotkey: '`',
        requiresTech: 'droids',
        scrap: 700, fuel: 260, size: 2, hp: 1300, vision: 300, buildTime: 30,
        desc: 'Builds up to 10 combat droids of three levels that patrol an area you draw anywhere on the map. You choose how many, where and how they behave; they do the rest, take no orders and use no Command Pop. Destroyed droids are rebuilt from the station\'s storage network and walk back to their group.'
    },
    // Fabrication update: workshop that crafts special items from Scrap & Oil (fabrication.js — recipes in FAB_RECIPES)
    fabrication: {
        name: 'Center of Fabrication', hotkey: 'K',
        scrap: 420, fuel: 140, size: 2, hp: 950, vision: 250, buildTime: 26,
        desc: 'Workshop that crafts special items from Scrap & Oil (paid from its storage network). Crafted items wait in its own storage; DEPLOY ITEM [K] puts one on the ground nearby, like the Command Center\'s storage. Recipes: RAD PROTECTION EQUIPMENT (needs the Radiological Protection research in the Technology Tree).'
    }
};
const MEDIC_TENT_HEAL_SCAN = 0.5;
const MEDIC_TENT_TREATMENTS = 10;   // V13: anti-viral treatments per tent (reload = UNIT_DEFS.medic.treatCooldown, the Medic's own)

// Update 6: Spitter acid — slow lobbed glob. A direct hit does heavy single-target damage; a miss leaves a short-lived
// poison puddle that only does small periodic damage to anyone standing in it.
const SPITTER_ACID = {
    directDamage: 28,        // previously 18 (with splash falloff) — direct hits only
    speed: 175,              // px/s along the ground track (previously a 320 px/s straight bolt)
    minFlight: 0.45, maxFlight: 1.5,
    baseHit: 0.72,           // hit chance vs. a stationary target at point-blank range
    rangePenalty: 0.18,      // lost at maximum range
    movingPenalty: 0.22,     // extra miss chance if the target is moving when the glob is spat
    airHit: 0.55,
    missMin: 26, missMax: 64 // scatter distance of a missed glob
};
const HOIST_TIME = 1.3;          // Update 6: seconds on the rope when a helicopter winches a soldier aboard
const ACID_PUDDLE = { radius: 20, maxRadius: 30, life: 7, tick: 0.5, dmg: 2, vehicleDmg: 1, maxCount: 48 };

const BATTALION_DEFS = {
    // owner request (V15): comes out already formed — 10 in front, 10 behind, shoulder to shoulder (riot-shield.js)
    riot_battalion: {
        name: 'Riot Shield Battalion (20x)',
        shortLabel: 'RIOT BN',
        hotkey: 'G',
        scrap: 2300, fuel: 180, pop: 20, buildTime: 34.0,
        requiresArmory: true, shieldWall: true,
        composition: [{ type: 'riot', count: 20 }],
        desc: 'Composition: 20x Riot Shield Troopers with ballistic shields and spiked batons. They deploy as a SHIELD WALL — 10 in front, 10 behind, shoulder to shoulder, so no infected gets through — and take no damage from infected in front of them until they are exhausted. They arrive with shields only; MODE [M] gets the batons out. Add more troops at any time: right-click the wall with them. Flanks and back are open. (Requires Armory)'
    },
    platoon_rifle: {
        name: 'Rifle Platoon (6x)',
        shortLabel: 'RIFLE PLT',
        hotkey: 'F',   // V11.3: was Q — Q is reserved for cancelling the active action
        scrap: 530, fuel: 20, pop: 6, buildTime: 15.0,
        composition: [{ type: 'rifleman', count: 6 }],
        desc: 'Composition: 6x Assault Riflemen. Deploys a complete 6-trooper frontline rifle platoon in one batch.'
    },
    platoon_breacher: {
        name: 'Breacher Squad (6x)',
        shortLabel: 'BREACH SQD',
        hotkey: 'B',
        scrap: 750, fuel: 120, pop: 8, buildTime: 18.0,
        composition: [{ type: 'shotgunner', count: 4 }, { type: 'heavy', count: 2 }],
        desc: 'Composition: 4x Breacher Shotgunners + 2x Heavy M249 Gunners. Heavy urban street-clearing suppression force.'
    },
    platoon_recon: {
        name: 'Recon Overwatch (5x)',
        shortLabel: 'RECON TEAM',
        hotkey: 'E',
        scrap: 620, fuel: 150, pop: 5, buildTime: 17.0,
        requiresArmory: true,
        composition: [{ type: 'sniper', count: 3 }, { type: 'rifleman', count: 2 }],
        desc: 'Composition: 3x Recon Snipers + 2x Assault Riflemen. Long-range avenue overwatch squad (Requires Armory).'
    },
    platoon_company: {
        name: 'Assault Company (9x)',
        shortLabel: 'ASSAULT CO',
        hotkey: 'R',
        scrap: 1100, fuel: 205, pop: 11, buildTime: 22.0,
        requiresArmory: true,
        composition: [
            { type: 'rifleman', count: 4 },
            { type: 'heavy', count: 2 },
            { type: 'sniper', count: 2 },
            { type: 'engineer', count: 1 }
        ],
        desc: 'Composition: 4x Riflemen + 2x Heavy Gunners + 2x Snipers + 1x Combat Engineer. Combined-arms city liberation force.'
    },
    // Fabrication update: counter-radiation squad — ordinary troop types (same weapons, stats and orders) in orange
    // hazmat suits that make them completely immune to radiation (`ent.hazmat`, radiationVictim in bomber-effects.js)
    hazmat_squad: {
        name: 'Hazmat Squad (14x)',
        shortLabel: 'HAZMAT SQD',
        hotkey: 'Z',
        scrap: 2150, fuel: 380, pop: 16, buildTime: 26.0,
        requiresArmory: true, hazmat: true,
        composition: [
            { type: 'engineer', count: 2 },
            { type: 'shotgunner', count: 2 },
            { type: 'rifleman', count: 6 },
            { type: 'heavy', count: 2 },
            { type: 'sniper', count: 2 }
        ],
        desc: 'Composition: 2x Combat Engineers + 2x Breacher Shotgunners + 6x Assault Riflemen + 2x Heavy M249 Gunners + 2x Recon Snipers in sealed orange hazmat suits. Same weapons and abilities as the regular troops, but COMPLETELY IMMUNE TO RADIATION (atomic radiation zones and the New Jersey Sector). The suits do not stop blasts, bullets or claws.'
    },
    // V13: HAVOC Marine Battalion — the ONLY way to produce HAVOC Marines (never individually). Needs the Project HAVOC
    // research (`requiresHavoc`); 10 Marines x 2 Command Pop = 20 Pop. Every battalion is independent.
    havoc_battalion: {
        name: 'HAVOC Marine Battalion (10x)',
        shortLabel: 'HAVOC BN',
        hotkey: 'H',
        scrap: 4200, fuel: 1600, pop: 20, buildTime: 60.0,
        requiresHavoc: true, havoc: true, requiresCore: true,   // V13: + one HAVOC Core from HQ storage per battalion
        composition: [
            { type: 'havoc_commander', count: 1 },
            { type: 'havoc_medic', count: 1 },
            { type: 'havoc_bulwark', count: 2 },
            { type: 'havoc_incinerator', count: 1 },
            { type: 'havoc_gunner', count: 1 },
            { type: 'havoc_demo', count: 1 },
            { type: 'havoc_assault', count: 3 }
        ],
        desc: 'Composition: 1x Commander, 1x Combat Medic, 2x Bulwark, 1x Incinerator, 1x Heavy Gunner, 1x Demolitionist, 3x Assault Marines — ten elite mechanized Marines occupying 20 Command Pop (2 each, 2 transport seats each). Requires Project HAVOC (Technology Tree) and consumes one HAVOC Core stored at the Command Center.'
    }
};

const UPGRADE_DEFS = {
    ballistics: {
        name: 'Depleted Uranium Rounds',
        hotkey: 'U',
        scrap: 450, fuel: 180,
        desc: 'Increases all infantry, turret, and vehicle weapon damage by +25%.'
    },
    armor: {
        name: 'Composite Reactive Plating',
        hotkey: 'P',
        scrap: 480, fuel: 200,
        desc: 'Reinforces all infantry, vehicles, and structures with +25% maximum HP.'
    },
    // V13: Project HAVOC — unlocks the HAVOC Marine Battalion at the Battalion HQ and starts the infestation's
    // escalation clock (HAVOC_ESCALATION in havoc.js). Nothing spawns when it completes.
    havoc: {
        name: 'Project HAVOC: Mechanized Warfare Program',
        hotkey: 'J',
        scrap: 7500, fuel: 2000,
        desc: 'Unlocks production of the experimental HAVOC Marine Battalion at Battalion HQ. Each battalion contains ten elite mechanized Marines occupying twenty population capacity. WARNING: the infected will become more aggressive — 10 minutes after the program starts, every infected gains about +10% health and damage and hunts more aggressively.'
    },
    // Fabrication update: unlocks the Rad Protection Equipment recipe at the Center of Fabrication (fabrication.js)
    radprotect: {
        name: 'Radiological Protection Program',
        hotkey: 'R',
        scrap: 1400, fuel: 650,
        desc: 'Unlocks crafting of RAD PROTECTION EQUIPMENT at the Center of Fabrication. Installed on an armored vehicle or an aircraft it makes it completely immune to radiation.'
    },
    // Formation System Additions: unlocks the Army Command Center (army-command.js)
    army1: {
        name: 'Organized Army I',
        hotkey: 'O',
        scrap: 1200, fuel: 450,
        desc: 'Unlocks the ARMY COMMAND CENTER: raises whole armies in your own custom formations, 10% cheaper than training the troops one by one, and restocks them after a battle.'
    },
    // owner request (V15): unlocks the Droid Patrol Station (droid-patrol.js)
    droids: {
        name: 'Droid Patrol Program',
        hotkey: 'N',
        scrap: 1500, fuel: 600,
        desc: 'Unlocks the DROID PATROL STATION: up to 10 armed droids of three levels that patrol an area of your choice on their own.'
    }
};

const ZOMBIE_DEFS = {
    walker: { name: 'Infected Citizen', hp: 70, speed: 46, damage: 11, range: 22, fireRate: 0.95, radius: 10, scrapReward: 2 },
    runner: { name: 'Feral Runner', hp: 52, speed: 104, damage: 13, range: 22, fireRate: 0.72, radius: 9, scrapReward: 2 },
    // Update 4: Spitters are ranged attackers and can lob acid at low-flying aircraft (antiAir)
    spitter: { name: 'Acid Spitter', hp: 85, speed: 62, damage: 18, range: 175, fireRate: 1.65, radius: 11, splash: 24, scrapReward: 4, antiAir: true },
    brute: { name: 'Mutant Juggernaut', hp: 460, speed: 42, damage: 38, range: 28, fireRate: 1.25, radius: 16, scrapReward: 9, heavy: true },
    // Update 3: Late-infestation mutations (unlock by wave number)
    bloater:     { name: 'Bloated Pustule',   hp: 230,  speed: 34,  damage: 10, range: 24, fireRate: 1.3,  radius: 14, scrapReward: 5, unlockWave: 3,
                   burstRadius: 72, burstDamage: 46 },
    stalker:     { name: 'Skinless Stalker',  hp: 95,   speed: 124, damage: 21, range: 22, fireRate: 0.6,  radius: 9,  scrapReward: 4, unlockWave: 4 },
    screamer:    { name: 'Howling Screamer',  hp: 135,  speed: 58,  damage: 9,  range: 22, fireRate: 1.0,  radius: 10, scrapReward: 6, unlockWave: 5 },
    abomination: { name: 'Flesh Abomination', hp: 1450, speed: 36,  damage: 66, range: 36, fireRate: 1.6,  radius: 22, scrapReward: 24, unlockWave: 7,
                   splash: 46, heavy: true },
    // V15 (new infected): Alpha = horde leader (alpha-horde.js), Climber (climber.js), Burrower (burrower.js)
    climber:     { name: 'Wall Climber',      hp: 115,  speed: 80,  damage: 16, range: 22, fireRate: 0.75, radius: 9,  scrapReward: 5, unlockWave: 3 },
    burrower:    { name: 'Tunnel Burrower',   hp: 260,  speed: 50,  damage: 26, range: 25, fireRate: 1.1,  radius: 12, scrapReward: 8, unlockWave: 5 },
    alpha:       { name: 'Alpha Infected',    hp: 680,  speed: 64,  damage: 34, range: 27, fireRate: 1.0,  radius: 14, scrapReward: 30, unlockWave: 4, heavy: true, special: true }
};

// Update 3: Scratch infection chance per successful melee hit on a human
const INFECTION_CHANCE = { walker: 0.07, runner: 0.06, brute: 0.05, bloater: 0.10, stalker: 0.12, screamer: 0.08, abomination: 0, climber: 0.08, burrower: 0.07, alpha: 0.12 };

// Update 3: Organized zombie wave themes (weights per type; locked mutants are dropped until unlocked)
const WAVE_COST = { walker: 1, runner: 1, spitter: 1.5, brute: 4, bloater: 2.5, stalker: 2, screamer: 3, abomination: 12, climber: 2, burrower: 4, alpha: 9 };
const WAVE_TYPES = [
    { key: 'shambler',   name: 'SHAMBLER TIDE',     formation: 'horde', minWave: 1, mix: { walker: 7, runner: 1, bloater: 1 } },
    { key: 'runner',     name: 'RUNNER PACK',       formation: 'horde', minWave: 1, mix: { runner: 6, walker: 1, stalker: 2, climber: 1.5 }, fast: true },
    { key: 'spitter',    name: 'SPITTER BARRAGE',   formation: 'horde', minWave: 2, mix: { walker: 4, spitter: 4, bloater: 1 } },
    { key: 'juggernaut', name: 'JUGGERNAUT PUSH',   formation: 'horde', minWave: 3, mix: { walker: 4, brute: 2, bloater: 2, abomination: 0.4, climber: 0.8 } },
    { key: 'tunnel',     name: 'TUNNEL BREACH',     formation: 'horde', minWave: 4, mix: { runner: 4, walker: 3, stalker: 2, burrower: 1.2 }, subways: true },
    { key: 'screamer',   name: 'SCREAMER HORDE',    formation: 'horde', minWave: 5, mix: { walker: 5, runner: 3, stalker: 2, screamer: 1, climber: 1.2 } },
    { key: 'siege',      name: 'ABOMINATION SIEGE', formation: 'horde', minWave: 7, mix: { walker: 5, brute: 2, bloater: 2, screamer: 1, abomination: 1, climber: 1, burrower: 0.7 } }
];

const HIVE_ARCHETYPES = {
    hive_subway: {
        name: 'Subway Breach Hive',
        hp: 1500,
        radius: 36,
        spawnInterval: 13.5,
        spawnPool: ['runner', 'runner', 'walker'],
        desc: 'Mutated subterranean nest erupting out of a collapsed NYC subway station. Rapidly spawns Feral Runners from underground tunnels.'
    },
    hive_spore: {
        name: 'Spore Spire Hive',
        hp: 1750,
        radius: 38,
        spawnInterval: 15.0,
        spawnPool: ['spitter', 'walker', 'runner'],
        desc: 'Bioluminescent fungal-biomass growth fused into shattered skyscraper steel. Spawns toxic Acid Spitters and infected walkers.'
    },
    hive_foundry: {
        name: 'Flesh-Foundry Hive',
        hp: 2150,
        radius: 40,
        spawnInterval: 18.0,
        spawnPool: ['brute', 'walker', 'walker'],
        desc: 'Heavily armored chitinous incubator welded onto industrial wreckage and tanker ruins. Periodically births Mutant Juggernauts.'
    },
    hive_apex: {
        name: 'Apex Overmind Hive',
        hp: 2650,
        radius: 44,
        spawnInterval: 14.0,
        spawnPool: ['brute', 'spitter', 'runner', 'walker'],
        desc: 'Colossal neural-biomass hive rooted across Central Park ruins. Coordinates city-wide surges and spawns elite mutant strains.'
    }
};

// ---------------------------------------------------------------------------
// UPDATE 2: HOSTILE MERCENARY FACTION & CIVILIAN SURVIVORS
// ---------------------------------------------------------------------------
const MERC_DEFS = {
    raider:   { name: 'Bandit Raider',      hp: 110, speed: 84, range: 180, damage: 10, fireRate: 0.50, vision: 260, aggro: 270, weapon: 'rifle',  radius: 10 },
    gunner:   { name: 'Scrap-Armor Gunner', hp: 210, speed: 68, range: 200, damage: 8,  fireRate: 0.17, vision: 260, aggro: 260, weapon: 'lmg',    radius: 11 },
    marksman: { name: 'Bandit Marksman',    hp: 95,  speed: 78, range: 315, damage: 42, fireRate: 1.80, vision: 340, aggro: 330, weapon: 'sniper', radius: 10 }
};

const MERC_STRUCT_DEFS = {
    wall:   { name: 'Scrap-Metal Barricade', hp: 380,  radius: 14, size: 32,
              desc: 'Spiked corrugated-steel barricade ringing a bandit camp. Funnels attackers into the gang\'s crossfire.' },
    tower:  { name: 'Bandit Watchtower',     hp: 560,  radius: 20, size: 48, range: 245, damage: 11, fireRate: 0.38, weapon: 'lmg',
              desc: 'Scaffold watchtower with a mounted machine gun. Fires on soldiers, zombies and survivors that enter bandit territory.' },
    bunker: { name: 'Bandit Stronghold',     hp: 1500, radius: 32, size: 72,
              desc: 'Shipping-container stronghold. Sends fresh raiders while standing. Destroy it to break the gang and seize its stockpile.' }
};

const SURVIVOR_DEFS = {
    civilian: { name: 'Civilian Survivor',      hp: 60,  speed: 84, radius: 9,
                bonusDesc: 'Joins base support staff: +1 Command Pop.' },
    medic:    { name: 'Survivor Field Medic',   hp: 70,  speed: 84, radius: 9,
                bonusDesc: '+1 Command Pop and HQ Triage: infantry near your HQ regenerate HP. Heals nearby troops while escorted.' },
    mechanic: { name: 'Survivor Mechanic',      hp: 80,  speed: 80, radius: 9,
                bonusDesc: '+1 Command Pop and +10% Resource Collector output (max +50%). Patches nearby vehicles while escorted.' },
    militia:  { name: 'Armed Militia Survivor', hp: 140, speed: 90, radius: 10, armed: true, range: 190, damage: 13, fireRate: 0.6, weapon: 'rifle',
                bonusDesc: 'Enlists as a free Assault Rifleman at your base (or joins support staff for +1 Pop if command limit is full).' }
};
