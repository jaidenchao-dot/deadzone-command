'use strict';
// V14 (guidebook): GUIDEBOOK — the in-game manual (Control Panel → GUIDEBOOK; Q / Esc close).
//
// DATA-DRIVEN: GUIDE_CATEGORIES (id, label, colour) and GUIDE_ARTICLES ({ id, cat, title, summary, body }). A body is a
// list of blocks: a plain string = a paragraph; { h } = a sub-heading; { steps: [...] } = a numbered tutorial;
// { list: [...] } = bullet points; { tip } = a highlighted tip; { keys: [[key, text], ...] } = a hotkey table.
// A new article = one object in GUIDE_ARTICLES (no code change). Text is set with textContent only.
// Reading progress (optional): the ids of opened articles are remembered in localStorage (GUIDE_STORE) — it is a
// preference of the player, not part of a save. The screen builds its DOM only while open (signature-gated).

const GUIDE_STORE = 'dz_guide_read';

const GUIDE_CATEGORIES = [
    { id: 'start', label: 'GETTING STARTED', color: '#7ee787' },
    { id: 'story', label: 'MAIN MISSIONS', color: '#ff6b6b' },   // Main story
    { id: 'res', label: 'RESOURCE MANAGEMENT', color: '#f2cc60' },
    { id: 'build', label: 'CONSTRUCTION & ENGINEERING', color: '#ffa657' },
    { id: 'mil', label: 'MILITARY UNITS', color: '#79c0ff' },
    { id: 'def', label: 'DEFENSIVE SYSTEMS', color: '#d2a8ff' },
    { id: 'tac', label: 'TACTICAL OPERATIONS', color: '#ff7b72' },
    { id: 'air', label: 'AIRCRAFT', color: '#a5d6ff' },
    { id: 'havoc', label: 'HAVOC MARINES', color: '#ff9bce' },
    { id: 'surv', label: 'SURVIVORS & MERCENARIES', color: '#e3b341' },
    { id: 'rail', label: 'RAILROADS & TRAINS', color: '#56d4dd' }
];

const GUIDE_ARTICLES = [
    // ---------------------------------------------------------------- GETTING STARTED
    { id: 'start_overview', cat: 'start', title: 'Your First Minutes', summary: 'What you start with and what to do first.',
      body: [
        'You command the last organised force in a New York overrun by the infected. Your Command Center (HQ) stands at the Battery, the southern tip of Manhattan, inside a landing-zone compound, with an empty Resource Storage Depot, a Supply Factory (every start has one) and a damaged rail yard with one damaged train.',
        { h: 'Choosing your start' },
        'Every new game asks which start you want. It only decides what you begin with; wave size, resources, hunger and fuel use are set under SETTINGS → Difficulty.',
        { list: [
            'EASY: walls all around the base with gates at the back, 6 turrets on the front wall, 2 howitzers, Barracks, Armory, Barracks Housing, a 20-man battalion, an Abrams, 2 full Humvees and a supply truck.',
            'MEDIUM: walls at the front only, 4 turrets on them, 1 howitzer, Barracks, Armory, a 10-man battalion, 2 full Humvees and a supply truck. You start above the Command Population limit: build Barracks Housing before training more troops.',
            'EXPERIENCED: 4 soldiers, 2 Humvees and a supply truck in the ruins of an old base with broken walls.'
        ] },
        { h: 'First steps' },
        { steps: [
            'Look around: W / A / S / D move the camera, the mouse wheel zooms. The minimap (top left) also moves the camera when clicked.',
            'Select your starting squad (drag a box or click) and right-click to move. Right-click an enemy to attack.',
            'Select a Combat Engineer and open its build menu on the right. Build a Resource Collector inside the HQ\'s storage range so Scrap starts flowing.',
            'EXPERIENCED start: repair the ruined walls of the old base: select an engineer and right-click a broken section (paid once at the repair price).',
            'Train more troops at the Barracks (and later the Battalion HQ) and keep an eye on the radio messages.'
        ] },
        { tip: 'Space pauses the game. Q always cancels: first the pending action (placement, targeting), then the command, then the selection.' },
        'BASIC TRAINING: the start screen has a TUTORIAL switch (ON until you have finished or skipped it once). With it on, a small card at the bottom of the screen walks you through these first steps after Sgt. Cole\'s greeting — each step ticks off when you do it, NEXT moves on, SKIP TUTORIAL ends it at any time.'
      ] },
    { id: 'start_controls', cat: 'start', title: 'Controls & Hotkeys', summary: 'Camera, selection, orders and the universal keys.',
      body: [
        { keys: [
            ['W A S D', 'Camera only — never a command'],
            ['Q', 'Cancel (pending action → command → selection); closes screens'],
            ['Space', 'Pause / resume'],
            ['Tab', 'Tactical Map'],
            ['Shift + order', 'Queue the order after the current ones'],
            ['Hold R', 'Rotate a formation, fire pattern, gun-run strip (Strike Aircraft / A-10) or carpet / minefield rectangle'],
            ['X', 'Stop (cancels every action of the selection)'],
            ['H', 'Hold position'],
            ['P', 'Auto Pursue on / off (off by default)'],
            ['V', 'Strict Targeting — only the chosen target'],
            ['Ctrl + 1–9', 'Save the selection as squad 1–9 (1–9 recalls it; more squads: SQUADS ▾ → + ADD GROUP)'],
            ['B', 'PROTECT UNIT — the selected troops follow and surround the unit you click; a second click sets how wide their circle is']
        ] },
        'Every command button on the right shows its hotkey on a keycap. Hover a button for its cost and description. The selection card (bottom left) is compact; DETAILS ▸ shows every readout.'
      ] },
    { id: 'start_panels', cat: 'start', title: 'The Interface', summary: 'Top bar, Control Panel, selection card and action panel.',
      body: [
        { list: [
            'Top bar: Scrap and Oil as OWNED / TOTAL STORAGE CAPACITY, Command Population, the clock and the CONTROL PANEL button.',
            'Control Panel: Tactical Map, Tech Tree, Data Logs (every message, event report and radio conversation you received is kept there to read again), Statistics, Railway Network and this Guidebook.',
            'Left column: minimap, formations (LINE / WEDGE / BOX + your CUSTOM formations and the EDIT button), the SQUADS ▾ dropdown, intel buttons, OVERLAYS ▾, save / load, and the selection card.',
            'Right: the action panel with every command of the selection in two columns (it scrolls when there are many).'
        ] },
        'OVERLAYS ▾ (left column, beside INTEL) opens a checklist of the markers drawn on the battlefield: rank badges, item & radio markers, panic / shaken markers, health bars, reload bars, riot shield fatigue and the Field Commander\'s aura ring. Untick what you do not want to see — ALL ON / ALL OFF switch them together. The choice is remembered on this computer, not in a save.',
        { h: 'Messages (bottom right)' },
        'Important news arrives as an ENVELOPE that pops up at the bottom right with a chime. Its colour and its word tell you what it is about: green NEW INFECTED (a type of infected you have not met before has been spotted), orange EVENT (a random event), gold QUEST. Click an envelope to open the message — LOCATE takes the camera to what it is about, CLOSE (or Q / Esc) puts it away. Right-click an envelope to throw it away unread. Unread envelopes stay until you read them.',
        { tip: 'Panels fold with their arrow buttons; the game remembers which ones you folded.' }
      ] },

    // V14 (New Jersey Sector)
    { id: 'start_newjersey', cat: 'start', title: 'The New Jersey Sector', summary: 'The second stage: the radioactive island north-west of Manhattan.',
      body: [
        'North-west of Manhattan, across the Hudson, lies the New Jersey Sector: an island in the same world, reached on the ground over the George Washington and Riverside bridges (they land on its southern half). It is not needed to win the New York campaign, but it is the next stage of the war.',
        { h: 'Three zones' },
        { list: [
            'South — an urban district. Buildings can be destroyed and climbed like Manhattan\'s; there is room for a forward base, but nothing is built for you.',
            'Middle — the oil fields. Rich Oil deposits yield about two and a half times the Oil of a city deposit. A Resource Collector built on one becomes an Oil Rig; like every collector it only produces into a connected storage network, so build a Resource Storage Depot nearby.',
            'North — Fort Meridian, an abandoned military base. Its buildings are ruins (they can be destroyed, not used). The island\'s only hive is inside the base, and a large laboratory complex stands at its centre.'
        ] },
        { h: 'Hazards' },
        { list: [
            'Radiation: the whole island is radioactive. Troops and vehicles on its land slowly lose health (☢ on the unit, RADIATION on its card). Medics and repairs keep up; HAVOC energy shields absorb it while charged. Aircraft in the air and New York are not affected.',
            'SAM sites close the island\'s whole airspace: any aircraft that flies over it is shot down before it can land, drop troops or attack. The sites are invulnerable, so go in on the ground (see Aircraft → SAM Defences).'
        ] },
        { tip: 'The Tactical Map outlines the sector and can show its radiation (RADIATION toggle). Landmarks and SAM sites appear once your troops have seen them.' }
      ] },
    // ---------------------------------------------------------------- RESOURCES
    { id: 'res_physical', cat: 'res', title: 'Physical Scrap & Oil', summary: 'Resources live in storage and only nearby buildings can spend them.',
      body: [
        'Scrap and Oil are physical. They are kept in the HQ\'s own store (3,000 Scrap / 1,200 Oil, range 20 tiles) and in Resource Storage Depots (engineer [F], 2,500 / 1,250, range 13 tiles; UPGRADE [U] to 5,000 / 2,500 and 10,000 / 5,000).',
        'Storage nodes within range of each other form ONE network. A building can only spend from a network that covers it: production, research, repairs, airbase service and rations all pay locally.',
        { h: 'Collectors' },
        'Resource Collectors produce only into a connected network with room. Their card says STORAGE FULL or NO STORAGE CONNECTION when they stop.',
        { h: 'Building outside coverage' },
        'A structure placed outside every storage range is paid by ENGINEER DELIVERY: the nearest free engineer walks to a storage node (or a Resource Mode truck), takes exactly the price, and carries it to the site. The blueprint makes no progress until its materials arrive.',
        { tip: 'Connecting or splitting networks never creates or destroys stock. A destroyed depot spills its contents as salvage that a Resource Mode truck can recover.' }
      ] },
    { id: 'res_trucks', cat: 'res', title: 'Supply Trucks & Resource Mode', summary: 'Ammunition, rations, fuel — and hauling Scrap / Oil.',
      body: [
        'Supply vehicles carry UNIVERSAL SUPPLY: one pool of supply points (a standard truck holds 37,500) that pays for any ammunition, rations or fuel at the moment it is handed over. Light items cost little and heavy ones a lot — a rifle round 1, a shotgun shell 2.5, a .50 cal round 6, a fuel unit 10, a ration 25, a 120mm tank shell 100, a mortar bomb 60, a 227mm rocket 125, a Hellfire 175. Bomber bombs and the Strike Aircraft\'s 30mm / Hydra rockets come from Airbases only. The card shows the pool and, under DETAILS, roughly how many of each item it would still buy.',
        'They resupply nearby troops automatically; RESUPPLY [E] hands out to everyone nearby, DIRECT RESUPPLY [J] drives to one unit, TRANSFER [F] moves supply points to another supply vehicle.',
        { h: 'Where supply comes from' },
        'Supply is PRODUCED, not bought on the spot. A SUPPLY FACTORY (engineer menu, key .) turns Scrap & Oil into supply in batches you queue like troops: SMALL 5,000 points (130 Scrap / 55 Oil, 18 s) [F], MEDIUM 15,000 (370 / 160, 45 s) [G], LARGE 40,000 (950 / 420, 100 s) [B]. A batch is NOT paid up front: while it is being made the factory draws its Scrap & Oil from its storage network bit by bit and the supply trickles out at the same pace — by the end of the timer you have paid exactly the batch price and received exactly its supply. Short of Scrap / Oil, production pauses until the network has some again; cancelling a batch keeps what was already made (nothing to refund — the rest was never paid). The output goes into the factory\'s own store (40,000); when that is full it pours into the SUPPLY STORAGE DEPOTS of its network.',
        'A SUPPLY STORAGE DEPOT (engineer menu, key ,) is the supply variant of the Resource Storage Depot: it holds 75,000 supply points instead of Scrap and Oil (UPGRADE [U]: 150,000, then 300,000) and is a node of the storage network like any depot. The Command Center has a built-in store of 40,000 (a new game starts with 20,000).',
        'Supply trucks REFILL [M] — and restock by themselves while they stand there — next to ANY supply store: the Command Center (within its resupply radius), a Supply Storage Depot, a Supply Factory or a Station Manager (about 10 tiles). They take that store\'s supply first, then the supply of the other stores in its network. Refilling is free; the Scrap & Oil were spent at the factory. The ration runner also collects rations from any supply store in its zone.',
        'RESOURCE MODE [G] turns a truck into a Scrap / Oil hauler with its own hold: LOAD [L] at one storage node, UNLOAD [Y] at another, MIX [O] chooses the ratio. Supplies stay sealed aboard — nothing is converted. Switching back to SUPPLY MODE with Scrap / Oil still in the hold asks first: confirm and that cargo is destroyed, or cancel and unload it. Only Resource Mode trucks recover salvage (right-click it).'
      ] },
    { id: 'res_tutorial_depot', cat: 'res', title: 'Tutorial: Extend Your Storage Network', summary: 'Reach a distant build site without engineer deliveries.',
      body: [
        { steps: [
            'Select a Combat Engineer and choose STORAGE DEPOT [F].',
            'Place the depot so its range circle overlaps the range of the HQ or another depot (the overlay shows the links while placing).',
            'Wait for the engineers to build it — it joins the network as soon as it is finished.',
            'Placements inside the new range now show STORAGE CONNECTED and are paid directly.',
            'Select the depot and UPGRADE [U] when you need more capacity.'
        ] }
      ] },

    // ---------------------------------------------------------------- CONSTRUCTION
    { id: 'build_engineers', cat: 'build', title: 'Engineers & Blueprints', summary: 'How construction, repair and dismantling work.',
      body: [
        'Every structure is placed as a blueprint. Combat Engineers within reach build it; several engineers work faster (with diminishing returns). Shift keeps placing; drags place rows of structures.',
        'The engineer menu also places the AIRBASE [0] and the MEDIC TENT (key [) (they are no longer built from the HQ; V15: the digit keys 1–9 select squads, - and = zoom).',
        'Engineers REPAIR [U] damaged structures and vehicles for free over time (click the target, or right-click a damaged structure — also a damaged wall section, which other troops would climb). Several engineers repair together, from anywhere within their build reach. They also restore the ruins of the old base, and dismantle: DISMANTLE [X] (after a confirmation) marks a structure and engineers take it down on site for a 60% refund. Unfinished blueprints are cancelled at once.',
        { tip: 'STOP [X] on an engineer keeps the progress of the site it was working on.' }
      ] },
    { id: 'build_walls', cat: 'build', title: 'Walls & Gates', summary: 'Solid fortifications, tiers and paid repairs.',
      body: [
        'Walls are solid for everyone and drag in straight or L-shaped lines. Infantry can climb onto a wall (two per section) for extra range and vision; turrets can be mounted on wall sections. Soldiers walk along connected walls: order one onto a corner or any other section and he climbs up at the nearest place on his side and walks over. A gate or a gap ends the walkway.',
        'UPGRADE WALL [U] raises a section through three tiers (2,200 → 4,400 → 8,800 → 17,600 HP); gates share the system (3,200 → 25,600 HP).',
        'REPAIR [Y] is paid and instant, but each section then has a 180-second cooldown, and repairs are refused while an enemy is within 160 px.'
      ] },
    { id: 'build_tech', cat: 'build', title: 'Technology Tree', summary: 'Research needs a finished Armory.',
      body: [
        'Open the Technology Tree from the Control Panel or from a selected Armory [T]. Columns are dependency depth; a node shows its cost and requirements. Researching needs a finished Armory and is paid from the Armory\'s storage network.'
      ] },

    // ---------------------------------------------------------------- MILITARY
    { id: 'mil_infantry', cat: 'mil', title: 'Infantry & Vehicles', summary: 'Magazines, pursuit, targeting and turrets.',
      body: [
        'Every weapon has limited ammunition: the carried total, of which a magazine is loaded; reloading takes time. Supply vehicles and the HQ refill ammunition.',
        'Auto Pursue [P] is OFF by default: units fight what comes into range but do not chase. Strict Targeting [V] keeps a unit on the target you chose.',
        'Vehicle turrets rotate independently of the hull. Vehicles carry passengers (passengers bail out when the vehicle is destroyed).',
        { tip: 'A soldier killed by the infected rises as a zombie — keep wounded troops away from the claws.' }
      ] },
    { id: 'mil_rockets', cat: 'mil', title: 'Rocket Artillery Truck', summary: 'Long-range salvos, AUTO ATTACK and FIRE SALVO.',
      body: [
        'The M142 rocket truck fires salvos of 6 rockets out to about 27 tiles and carries 72 rockets (both doubled by the rocket truck update). Its own crew only sees about 6 tiles, so it needs spotters: it engages whatever ANY friendly unit, watchtower or aircraft can see inside its range.',
        { list: [
            'AUTO ATTACK [N]: ON (default) = the truck picks visible targets inside its range by itself. OFF = it never chooses a target on its own (no automatic fire, no pursuit) — your attack orders, Strict Target and FIRE SALVO still fire.',
            'FIRE SALVO [F]: like the howitzer\'s SINGLE SALVO — click any ground point; the truck drives until the point is in range, turns the launcher and fires ONE salvo there. The target does not have to be visible. Shift queues several; STOP cancels.'
        ] },
        { tip: 'Turn AUTO ATTACK off to keep a truck quiet until you want its rockets on one exact spot.' }
      ] },
    { id: 'mil_medical', cat: 'mil', title: 'Medics, Infection & Repairs', summary: 'Keeping troops and machines alive.',
      body: [
        'Infected soldiers turn after a timer unless a Medic or a Medic Tent cures them. The Medic Tent heals several patients at once (beds by tier) and holds 10 cures that recharge.',
        'Mechanics repair vehicles; SET REPAIR ZONE [Z] keeps a mechanic working inside a zone. The ration runner has the same command for its delivery zone.',
        'A zone does not have to be one rectangle: press ADD TO ZONE [E] and drag more of them. Each must overlap the zone or share an edge with it (the preview turns green when it connects, red when it does not). Press the button again, or Q, when the shape is finished. SET ZONE [Z] starts over.',
        { h: 'Resting in Barracks Housing' },
        'Right-click a finished Barracks Housing block with troops selected and up to 30 of them go inside to REST (HAVOC Marines take two places). Inside they slowly heal (about 3 HP/s), eat when hungry and their morale climbs back. Healing and rations are paid in SUPPLY POINTS from the supply stores of the block\'s storage network (Command Center, Supply Storage Depots, Supply Factories, Station Managers) or from the Supply Car of a train standing nearby. They stay inside — healed, fed and kept steady — until you let them out with RELEASE ALL [Y] — they walk to the block\'s RALLY POINT if you set one (select the block alone and right-click the ground) (AUTO RELEASE [L], off by default, makes them walk out by themselves once healed, fed and steady). They keep counting for Command Population and stay in their squads.'
      ] },
    { id: 'mil_humvee', cat: 'mil', title: 'Humvee Crew & Combat Mode', summary: 'The roof gunner, window gunners and windows up / down.',
      body: [
        'Every Humvee comes with one soldier aboard. The first armed soldier aboard stands in the roof ring and mans the .50 cal — with nobody aboard the .50 cal does not fire. Its Pop cost (2) is the Humvee plus that gunner; unload him and he is an ordinary rifleman.',
        'The next three soldiers to board take the TOP RIGHT, BOTTOM LEFT and BOTTOM RIGHT windows (seen with the Humvee facing right). Their seats are shown on the passenger chips: [MG], [TR], [BL], [BR].',
        'COMBAT MODE [G] lowers or raises the windows. Windows UP (default): full armour, the window gunners hold fire. Windows DOWN: each window gunner sticks its weapon out and fires at enemies on its side, with its own weapon and ammunition — but the Humvee has 15% less max HP (the damage proportion is kept, so toggling never heals or hurts).',
        { tip: 'Keep the windows up while driving through a horde and lower them when you stop to fight.' }
      ] },
    // Formation System Revamp
    { id: 'mil_formations', cat: 'mil', title: 'Custom Formations', summary: 'Draw your own formations: who stands where and what they do there.',
      body: [
        'Besides LINE [F1], WEDGE [F2] and BOX [F4] you can draw your own formations. Press EDIT in the formation bar (or CUSTOM ▾ → FORMATION EDITOR) to open the editor; CUSTOM ▾ lists your formations and F3 steps through them. A custom formation is used exactly like the others: right-click to move, hold R to rotate it, Shift for waypoints.',
        { h: 'Drawing a formation' },
        { steps: [
            'NEW starts an empty formation (up to 12 are kept in this browser; there is no limit on slots — the grid holds 25 x 19 cells). Give it a NAME.',
            'Left-click empty cells to place slots (drag to paint), drag a slot to move it, right-click to remove one. The ⊕ in the middle is the point you click on the map; the top of the grid is the FRONT.',
            'Or start from a SHAPE (line, column, wedge, vee, echelon, box, ring, diamond, staggered) — it gets as many slots as you have troops selected — or CAPTURE SELECTED TROOPS: arrange troops on the map (north = front) and their positions and troop types become the slots.',
            'MIRROR [M] places and removes slots on both sides at once. UNDO [Ctrl+Z] takes back the last change. Everything is saved automatically.'
        ] },
        { h: 'Roles — which troops stand where' },
        'Click a slot to give it a ROLE. GENERAL roles take a whole kind of troop: ANY, INFANTRY, VEHICLE, ARMOR, AIRCRAFT, SUPPLY, HAVOC. SPECIFIC TROOPS (tabs INFANTRY, VEHICLES, AIRCRAFT, HAZMAT, HAVOC) take exactly that unit — an Abrams slot only accepts an Abrams. Specific troops are filled first, then ARMOR / AIRCRAFT, then INFANTRY / VEHICLE, then ANY. The slot numbers are the fill order: with fewer troops than slots the lowest numbers fill first. Troops that no slot accepts line up in rows behind the formation.',
        { h: 'Stances — what they do there' },
        { list: [
            'NORMAL: goes to its slot and behaves as usual.',
            'HOLD: holds the slot once there (like HOLD [H]) — never chases, engineers and mechanics do not wander off. It still fires at anything in range.',
            'ENGAGE: once there it chases enemies it spots (Auto Pursue for that slot only) and walks back to its slot when nothing is left in sight.'
        ] },
        { h: 'Whole formation' },
        { list: [
            'SPACING ×0.6–×2.0 (×1.0 = the LINE spacing).',
            'MOVEMENT: STAY TOGETHER = every ground unit moves at the slowest member\'s speed so they arrive together; OWN SPEED = everyone at full speed. Aircraft always fly free.',
            'ON ARRIVAL: FACE THE FRONT turns soldiers toward the formation\'s front (idle turrets rest that way too); KEEP HEADING leaves them as they arrived.'
        ] },
        { h: 'How close they stand' },
        'SPACING − / + under the formation buttons sets how close the soldiers stand, for every formation: TOUCHING (shoulder to shoulder), TIGHT, CLOSE, NORMAL, LOOSE or WIDE. Troops already standing in formation close up at once. Each squad and army remembers its own spacing; vehicles always keep the room they need.',
        { tip: 'Any new order (or STOP) takes a unit out of its slot behaviour. The selection card shows FORMING UP while the troops move and the stance once they are there.' }
      ] },

    // V15
    { id: 'mil_squads', cat: 'mil', title: 'Squads & Protect Unit', summary: 'Any number of squads, each with its own formation — and bodyguards.',
      body: [
        { h: 'Squads' },
        'Select troops and press Ctrl + 1–9 to save them as a squad; 1–9 selects it again (press twice to look at it). Open SQUADS ▾ in the left column for the full list: + ADD GROUP at the bottom turns the selection into a new squad — there is no limit. Squads 10 and up have no key; click them in the list (it scrolls when it gets long). × deletes a squad (the troops stay).',
        'Troops stay in their squad while they ride in a vehicle or train, train in the Training Center or rest in Barracks Housing — when they come out, selecting the squad selects them again. Only the fallen leave it.',
        'Every squad remembers the formation it last used. Change the formation while the squad is selected and that squad keeps it: selecting the squad later brings it back on the formation bar and it moves in it.',
        { h: 'Protect Unit' },
        { steps: [
            'Select the troops or vehicles that should guard someone.',
            'Press PROTECT [B] and click the unit to protect (any of your units or vehicles).',
            'Move the mouse to set how wide the circle around it is and click again. To change the size later, press PROTECT [B] and choose the same unit again.',
            'They follow it and stand on that circle. Anything hostile that comes near the circle is engaged; they never chase far past it and walk back when it is clear.',
            'If the protected unit boards a vehicle they follow the vehicle. If it dies they stop and hold where they are. Any new order (or STOP) ends the protection; Q cancels while choosing.'
        ] }
      ] },
    // Veterancy & morale
    { id: 'mil_veterancy', cat: 'mil', title: 'Veterancy & Morale', summary: 'Soldiers get better with experience — and can break under pressure.',
      body: [
        'Every infantry soldier (HAVOC Marines, hazmat troopers and survivors who joined you included) is an individual: he has his own reaction time (how long he takes to open fire on an enemy that comes into range) and his own marksmanship (how often an aimed round hits; closer targets are easier). Both are random per soldier and improve with rank.',
        'Armed armoured vehicles (Humvee, MRAP, Stryker, Bradley, Abrams, Flame APC, rocket truck) and armed aircraft (Black Hawk, Apache, Bomber, Strike Aircraft) earn the same ranks: HP and damage grow exactly as a soldier\'s do and the badge is shown when one is selected. They learn more slowly (only from the damage they deal and their kills) and have no morale, aim roll or reaction time. Supply trucks, cars, the towed mortar and turrets have no veterancy.',
        { h: 'Ranks' },
        { list: [
            'Recruit — the soldier\'s normal stats. A plain steel dog tag.',
            'Private (40 XP) — HP ×1.16, damage ×1.16. One bronze chevron.',
            'Corporal (120 XP) — HP ×1.32, damage ×1.34. Two bronze chevrons.',
            'Sergeant (260 XP) — HP ×1.50, damage ×1.54. Three silver chevrons.',
            'Veteran (480 XP) — HP ×1.70, damage ×1.76. A silver shield with a star.',
            'Elite (800 XP) — HP ×1.92, damage ×2.00. A gold star between spread wings.',
            'Hero (1300 XP) — HP ×2.16, damage ×2.24. A gold star medal on a ribbon with a laurel wreath.'
        ] },
        'Experience comes from damage dealt, kills (a Juggernaut or Abomination is worth far more than a walker), fighting under fire, and support work — healing, building and repairing. Each rank also sharpens aim (+5%), shortens the reaction time (a Hero reacts in about a third of a Recruit\'s time) and steadies morale (+8 per rank). The rank badge is shown above a selected soldier and on the selection card (DETAILS lists marksmanship and reaction time).',
        { h: 'Morale' },
        'Morale (0–100) rises with comrades nearby, fortifications (walls, roofs, turrets, the HQ), a Field Commander or HAVOC Commander (their aura) or a medic close by, and rank. It falls when enemies are close (dangerous ones count more, but a big crowd weighs only about twice as much as a handful), when he is wounded, hungry, infected, out of ammunition or alone — and drops at once when he is hit or a comrade dies next to him (worse when that comrade gets back up as one of the infected).',
        'What really breaks a soldier is his situation: SURROUNDED (enemies on many sides around him — up to −18), OUTNUMBERED (many enemies for every soldier standing with him — comrades share the pressure), and COMRADES LOST (every death nearby stays with him for about half a minute). Kills lift him: a soldier ON A ROLL fights on with more nerve. The selection card (DETAILS) lists the strongest reasons.',
        { list: [
            'STEADY (45+) — normal.',
            'SHAKEN (below 45) — worse aim, slower reactions.',
            'PANICKING (below 15) — the soldier stops obeying: he falls back (white flag), freezes, fires wildly at whatever is nearest, or — veterans and HAVOC Marines — charges the enemy. A flashing red ! marks him. Orders you give meanwhile are kept and carried out once he recovers (morale back above 40, or after 20 s at most).'
        ] },
        { tip: 'Keep soldiers together, behind walls and away from the crowd\'s front, and pull wounded men back before they break. Settings → TROOP MORALE switches the morale system off.' }
      ] },
    // owner request (V15 small additions): the Field Commander
    { id: 'mil_commander', cat: 'mil', title: 'Field Commander', summary: 'An officer who makes the soldiers around him fight better and hold together.',
      body: [
        'The Barracks trains a FIELD COMMANDER [C] (280 Scrap / 60 Oil / 1 Pop). He arrives as a VETERAN (rank 5 of 7: more HP and damage, a steadier nerve). He carries only a pistol: his value is the soldiers around him. Select him to see his aura (a dashed gold ring, reaching about 9 tiles in every direction).',
        { list: [
            'Every infantry soldier inside the aura deals 10% more damage, aims 5% better and reacts 15% faster. Several commanders do not add up.',
            'Morale inside the aura is higher and keeps climbing at a steady rate, so soldiers there rarely break.',
            'RALLY [G]: every soldier in the aura (the commander too) jumps to at least 90 morale; a soldier in a panic pulls himself together at once and carries out his orders again. Cooldown 3 minutes.'
        ] },
        'COMMAND RESOLVE: a commander himself rarely breaks. His morale stays much higher, hits and fallen comrades shake him far less, and he only panics when his morale is almost gone (below 6 instead of 15).',
        'The HAVOC Commander (the leader of a HAVOC Marine Battalion) has the same aura and the same resolve — everything above except RALLY ([G] is his stimulant). A Field Commander and a HAVOC Commander together still do not add up.',
        { tip: 'A panicking commander inspires nobody, and RALLY needs Settings → TROOP MORALE on. Keep him behind the front line, inside the walls or next to a medic.' }
      ] },
    // owner request (V15): Riot Shield Battalion & shield walls, Droid Patrol Station
    { id: 'def_shieldwall', cat: 'def', title: 'Riot Shield Battalion', summary: 'A wall of shields the infected cannot get through.',
      body: [
        'The Battalion HQ trains the RIOT SHIELD BATTALION [G] (2,300 Scrap / 180 Oil / 20 Pop, needs the Armory): 20 troopers with riot shields and spiked batons. The Barracks trains single ones [T]. The battalion lines up 10 in front and 10 behind, shoulder to shoulder.',
        { list: [
            'Infected in front of a trooper cannot squeeze between the shields, and with SHIELD ONLY they cannot hurt him until he is exhausted. From the side and from behind he is as vulnerable as anyone: guard the flanks, or close them with walls and buildings.',
            'The wall moves and turns as one block. Right-click to advance; hold R while choosing the place to turn its front.',
            'After losses the ranks close up by themselves.'
        ] },
        { h: 'Two modes: MODE [M]' },
        { list: [
            'SHIELD ONLY (how they arrive): both hands on a tall shield. The strongest cover, but they do not attack. Put riflemen behind them.',
            'SHIELD & BATON: a small shield on one arm, orange markings and a spiked baton. They strike while they block, but 30% of every blow gets through, they cover less of their sides, stop less gunfire (25% instead of 50%) and tire 60% faster.',
            'New troops joining a wall take over the mode of its shield-bearers.'
        ] },
        { h: 'Fatigue' },
        { list: [
            'Every blow a trooper blocks tires him; heavy infected tire him faster. The meter is over his head, the notch marks his limit (60 of 100 for a Recruit).',
            'Above the limit he is EXHAUSTED: 30% to 80% of each blow gets through his shield and his morale falls quickly, until he breaks and runs.',
            'After 10 seconds out of combat the fatigue slowly goes down (2.5 per second). Pull tired troopers back and send fresh ones.',
            'Blocking earns experience just like striking. Every rank raises the limit, slows the fatigue, shortens the rest and lets less damage through.'
        ] },
        { h: 'Adding troops' },
        { list: [
            'Select the new troops and right-click the wall, or press JOIN WALL [N].',
            'Or select the wall, press ADD TROOPS [T] and click the soldiers on the map (Q when done).',
            'AUTO JOIN [K]: every newly trained trooper walks to the wall by himself.',
            'Taking troops out: select them and press LEAVE WALL [L], or select the whole wall, press REMOVE TROOPS [L] and click them one by one. They fall back behind the wall and the others close the ranks.',
            'Shields go to the front, riflemen and other infantry line up tightly behind them and shoot over the wall.'
        ] },
        { tip: 'RANKS [F] changes how deep the wall is. SHIELD WALL [G] forms a new wall from the selected troopers. Choosing LINE, WEDGE or BOX breaks it up.' }
      ] },
    { id: 'def_droids', cat: 'def', title: 'Droid Patrol Station', summary: 'Up to 10 droids that patrol an area on their own.',
      body: [
        'Research the DROID PATROL PROGRAM in the Technology Tree (1,500 Scrap / 600 Oil), then let an engineer build the DROID PATROL STATION (key `, 700 Scrap / 260 Oil).',
        { steps: [
            'Select the station and press DROID CONTROL [G]. Use − and + to choose how many droids of each level you want, 10 in total.',
            'Press DRAW THE AREA and drag a rectangle anywhere on the map. ADD TO AREA adds more rectangles for any shape. The droids walk there by themselves.',
            'Choose how they behave: together, in pairs or individually; which route they take; and whether they stop, keep walking or give chase when they see an enemy.'
        ] },
        { list: [
            'LEVEL 1 SENTRY: one rifle, a little tougher than a soldier (90 Scrap / 30 Oil). LEVEL 2 ENFORCER: stronger in everything (200 / 80). LEVEL 3 JUGGERNAUT: two guns and the most health (420 / 190).',
            'Droids are built one at a time and paid when they are started. They need no Command Pop and no food, and radiation does not affect them.',
            'REPLACE LOSSES rebuilds destroyed droids for the same price; the new one walks out and rejoins the group. Switch it off to decide yourself with REBUILD LOSSES [B].',
            'RETREAT TO REPAIR sends badly damaged droids home, where they are repaired for Scrap. Lowering a number calls droids back for half their price.'
        ] },
        { tip: 'You cannot give a droid orders. An EMP burst shuts droids down for a minute, and they all stop if their station is destroyed.' }
      ] },
    // owner request (V15 additions): the Training Center
    { id: 'build_training', cat: 'build', title: 'Training Center', summary: 'Drill soldiers, armoured vehicles and aircraft up through the ranks.',
      body: [
        'The TRAINING CENTER (engineer menu, key ; — 3x3 tiles, 650 Scrap / 180 Oil) raises the veterancy rank of whatever you send in. It holds 50 troops, 3 vehicles and 3 aircraft at a time.',
        { steps: [
            'Select soldiers, armed armoured vehicles or armed aircraft and right-click the finished Training Center. They walk (or fly) in and wait inside.',
            'Each rank is paid from the building\'s storage network when it starts, and every rank costs and takes more than the one before — ranks are worth much more now. A soldier on the STANDARD program: 60 Scrap / 15 Oil and 35 s for Private, rising to about 445 Scrap / 110 Oil and 2m14s for Elite (vehicles and aircraft cost more).',
            'PROGRAM [K] sets the pace for the whole building: FIELD DRILL (60% of the price, twice the time), STANDARD, or INTENSIVE (220% of the price, 45% of the time). A rank already in progress keeps the price and time it started with; the card shows what a whole course costs.',
            'When a trainee reaches the TARGET RANK [G] he reports back for duty by himself (AUTO RELEASE [L] off keeps him inside). RELEASE ALL [U] lets everybody out at once (a rank in progress is refunded), PAUSE [P] stops the drill.'
        ] },
        'Training stops at ELITE. HERO, the last rank, can only be earned in battle.',
        { tip: 'Trainees are safe inside and still count towards Command Population. If the building is destroyed they are evacuated, nobody is lost. With no storage connection or not enough Scrap / Oil the drill waits and the card says why.' }
      ] },
    { id: 'mil_armies', cat: 'mil', title: 'Army Command Center', summary: 'Raise, group and restock whole armies from your formations.',
      body: [
        'The Army Command Center turns a formation you drew into a real army: it produces every troop in the blueprint, sends each one to its own slot and makes them a squad. Every unit costs 10% less than training it one by one.',
        { h: 'Getting one' },
        { steps: [
            'Finish an Armory & Tech Lab and research ORGANIZED ARMY I in the Technology Tree [T] (1200 Scrap / 450 Oil).',
            'Have an engineer build the ARMY COMMAND building (key ]) (3x3 tiles, 900 Scrap / 350 Oil). It pays from the storage network around it, so place it inside one.'
        ] },
        { h: 'Raising an army' },
        { steps: [
            'Select the building and press ARMY COMMAND [E]. Every formation in your Formation Editor is a blueprint here; NEW and EDIT open the editor, EXAMPLE adds a ready-made strike team.',
            'Use SPECIFIC TROOPS in the editor to say exactly who stands where. A general slot is raised as its standard troop: ANY / INFANTRY = Rifleman, VEHICLE = Humvee, ARMOR = Stryker, AIRCRAFT = Black Hawk, SUPPLY = Supply Truck.',
            'Press DEPLOY ARMY and click where it should gather. Hold R to turn its front.',
            'The troops are produced one at a time and each is paid when it is started. If Scrap, Oil, population, an Armory or an Airbase is missing, the order waits, tells you why, and goes on by itself.'
        ] },
        { h: 'Leading it' },
        { list: [
            'The army takes the first free squad slot [1]–[6]; the squad chip shows its name and strength.',
            'It keeps its own formation when you move it, whatever the formation bar is set to. With the army selected, LINE, WEDGE, BOX or CUSTOM ▾ changes only this army; CUSTOM ▾ → THIS ARMY brings its own formation back.',
            'Move it while it is still being raised and the new troops walk to where it went.'
        ] },
        { h: 'Restocking' },
        { list: [
            'Select the army and press RESTOCK [0], then click where it should re-form: survivors return to their own slots and the missing troops are raised (10% off) and sent there.',
            'RESTOCK ALL [R] at the building does this for every army with losses, each where it stands. Even a wiped-out army can be rebuilt.',
            'PAUSE stops starting new troops; ✕ on the production chip refunds that unit and pauses the army. DISBAND ends the army but keeps its troops.'
        ] },
        { tip: 'Two Army Command Centers work on the same order together and raise an army twice as fast. HAVOC Marines still come only from the Battalion HQ, so HAVOC slots stay empty.' }
      ] },

    // ---------------------------------------------------------------- DEFENCE
    // Owner request (bigger hordes)
    { id: 'def_surges', cat: 'def', title: 'Surges', summary: 'The regular hordes and why they come from several sides.',
      body: [
        'When the SURGE clock at the top runs out, the hives send a surge at your base. Every surge is bigger than the one before it.',
        'A surge splits into several hordes: two at the start, up to six later on. Each one marches to its own side of your base and waits there until the others are in place, then they all attack at the same time. The radio tells you how many sides they are coming from.',
        'The ZOMBIE DENSITY setting (15x by default) sets how many infected live in the city, and above 10x it also makes every surge bigger.',
        { tip: 'Defend every side of your base, not just the one facing the nearest hive. A wall ring with a turret on each side holds much better than a single strong front.' }
      ] },
    { id: 'def_turrets', cat: 'def', title: 'Turrets & Specializations', summary: 'Normal, Minigun, Sniper, Laser.',
      body: [
        'A finished defence turret can be specialized once: NORMAL [N] (tougher, longer belt), MINIGUN [M] (bursts, weaker against heavy targets), SNIPER [K] (long range, pierces several enemies) or LASER [L] (instant beam that sets targets on fire).',
        'Turrets mounted on walls cannot be hit by melee zombies — the infected claw the wall section under them.'
      ] },
    // Infected strains (owner checklist "Revamp zombie mutation and zombie type progression")
    { id: 'def_strains', cat: 'def', title: 'How the Infected Change', summary: 'New types of infected appear over time as the infection mutates.',
      body: [
        'At the start of an operation the city holds only the first strains: Infected Citizens and Feral Runners. The infection keeps mutating, and new kinds of infected emerge one after another as the operation goes on — roughly:',
        { list: STRAIN_PLAN.map(p => `${ZOMBIE_DEFS[p.type].name} — about ${p.at} minutes in`) },
        'When a strain emerges, some of the infected out of your sight mutate into it, so the new type can turn up anywhere in the city; from then on the hives birth it and it joins the surges, rarely at first and more often later.',
        'The first time your troops, vehicles or buildings SEE a new type, a green NEW INFECTED envelope arrives at the bottom right with what it is and how to fight it.',
        { tip: 'Use the quiet early minutes to build up: the dangerous strains — Juggernauts, Screamers, Burrowers, Alphas and Abominations — come later.' }
      ] },
    { id: 'def_infected', cat: 'def', title: 'Alpha, Climber & Burrower', summary: 'Three infected that get past a wall-and-turret defence.',
      body: [
        'These three are late mutations (see How the Infected Change): they appear only once they have emerged, and then from the surges named below on.',
        { h: 'Climber (from surge 3)' },
        'A lean, long-armed infected that goes over walls, closed gates and city buildings instead of clawing at them. It never does so instantly: a plain wall takes about two seconds (longer for upgraded walls and gates), a building three to five, and it can be shot the whole time. On top of a wall it attacks the soldiers there, and it follows troops onto a roof once they have given themselves away by firing or standing at the edge. If the wall or roof under it is destroyed, it falls.',
        { h: 'Burrower (from surge 5)' },
        'It digs in outside your walls, tunnels underneath and comes up inside the base. While it is underground nothing can hurt it. About three seconds before it surfaces the ground trembles, dust rises at the spot, a ring appears on the minimap and the radio reports a TREMOR: bring troops there. It needs a moment to climb out, and it leaves collapsed holes behind (they block nothing and fill in after a while).',
        { h: 'Alpha (rare, from surge 4)' },
        'A huge infected with a red aura that leads a horde. While it lives, its horde stays together, avoids the areas your guns cover and the places where infected have been dying, and heads for weak points: gates and storage depots first. The surge warning tells you when an Alpha is leading, and it is the red square with a white edge on the minimap once you see it. Some Alphas sleep in the city and gather the infected around them when they are disturbed.',
        'Kill the Alpha and its horde is stunned for a moment, then becomes a mindless mob that runs straight at the HQ, through your guns.',
        { tip: 'Leave no gate or depot without a turret of its own, keep a few soldiers inside the walls, and use snipers, the Strike Aircraft or artillery on the Alpha: it walks in the middle of its horde and stays behind it during the attack.' }
      ] },
    { id: 'def_artillery', cat: 'def', title: 'Howitzers', summary: 'Automatic defence, Hold Fire and Allow Friendly Fire.',
      body: [
        'A Howitzer automatically shells visible enemies within its local range (about 13 tiles). Its two switches are independent:',
        { list: [
            'HOLD FIRE [H]: ON = no automatic shots at all (Tactical-Map fire missions still fire).',
            'FRIENDLY FIRE [Y]: OFF (default) = the battery skips any automatic shot whose expected blast area (splash + dispersion) would reach your troops, vehicles, train cars, allied survivors or structures. ON = it fires on any valid target even when friendlies are in the blast — faster, but risky.'
        ] },
        'Manual salvos [F] / barrages [G] and radio-directed fire missions are not affected by either switch. UPGRADE [U] improves shells, reload and accuracy; tier 2 adds a second barrel firing alternately.',
        'A shell\'s blast reaches 38 px (a little over one tile) around the impact — the targeting circle shows it. The towed mortar\'s blast is smaller (25 px) and its bombs spread wider.'
      ] },

    { id: 'def_mortar', cat: 'def', title: 'Towed Mortar', summary: 'A light field gun that has to be towed.',
      body: [
        'The M120 Heavy Towed Mortar (Motor Pool [O], needs the Armory) has no engine: it only moves when a Humvee or a supply truck tows it.',
        { steps: [
            'Select a Humvee or supply truck and press HITCH MORTAR [K], then click the mortar (or just right-click the mortar with the vehicle selected).',
            'Drive anywhere — the mortar follows behind the vehicle. A vehicle towing a mortar cannot board a transport or a train.',
            'UNHITCH [K] leaves the mortar where it stands. The crew needs 4 seconds to set it up before it can fire.'
        ] },
        'It has the howitzer\'s actions: BARRAGE LOOP [G] (or right-click the map), SINGLE SALVO [F], CEASE FIRE [C], HOLD FIRE, FRIENDLY FIRE [Y] and TACTICAL MAP [T]. It is weaker than a howitzer: lighter shells, a slower cycle and less accuracy. It reaches farther, though: about 21 tiles on its own, and radio-directed fire missions (MORTAR SALVO, MORTAR FIRE FOR EFFECT ×4) reach about 88 tiles.',
        { tip: 'The farther it shoots, the less accurate it is: close in its bombs land within about a tile of the aim point, at the edge of its mission range they scatter almost three tiles. Use FIRE FOR EFFECT at long range.' },
        'It carries only 30 bombs. Every round uses one; supply vehicles and the HQ refill them like any other ammunition. A towed mortar never fires.',
        { tip: 'If the tow vehicle is destroyed, the mortar stays where it was and sets itself up.' }
      ] },

    // ---------------------------------------------------------------- TACTICAL
    { id: 'tac_radio', cat: 'tac', title: 'Radios & the Tactical Map', summary: 'Observers, coordinates and fire missions.',
      body: [
        'Radios are special items stored at the HQ (DEPLOY ITEM [K]). A soldier with an EQUIPPED Radio is a radio operator: anything inside his vision can be targeted by long-range fire.',
        'Every aircraft (helicopters, Chinooks, the Bomber) has a radio built in: while it flies or stands in the field it is a radio operator too — no item and no mechanic needed. Ground vehicles still need a Combat Mechanic to install one.',
        'The Tactical Map [Tab] shows HQ-relative coordinates, radio coverage, your fire-support assets and Operations Intelligence (sectors, survivors, mercenaries).',
        { h: 'Calling a fire mission' },
        { steps: [
            'Open the Tactical Map [Tab] and select one or more batteries (or a Missile Silo, or a towed mortar — its missions are limited to about 88 tiles).',
            'Choose the mission: SINGLE SALVO, FIRE FOR EFFECT or CRUISE MISSILE, and a pattern (CONVERGE, SATURATE, LINE, COLUMN, RING — hold R to rotate the shaped ones).',
            'Click coordinates inside radio coverage. The panel warns about friendly fire.',
            'Confirm. The marker shows the impacts as they land.'
        ] },
        { tip: 'Only the centre of a pattern needs radio coverage. Tactical-Map missile strikes have no range limit inside the map.' }
      ] },
    { id: 'tac_items', cat: 'tac', title: 'Special Items & the A-10 Flare', summary: 'Pick up, equip, store, deploy.',
      body: [
        'Special items are unique: right-click one with a unit to pick it up, then EQUIP / UNEQUIP / DROP / STORE IN HQ from the selection card. Infantry carry two size points.',
        'The A-10 Airstrike Flare is now carried only by the HAVOC Commander (part of his kit): it calls a gun run along a strip (hold R to rotate it), reusable with a 60-second cooldown. For your own close air support build a Strike Aircraft at the Airbase.',
        { h: 'Paratrooper Flare' },
        'A single-use green flare. Press PARATROOPERS [F] (or USE on the item) and a transport drops 20 paratroopers onto the soldier carrying it: 9 riflemen, 4 shotgunners, 4 heavy gunners and 3 snipers, yours to command. They arrive even if you are at the Command Limit, and the flare is gone.',
        { tip: 'Two lie somewhere in New York; government contracts from MODERATE risk sometimes pay one. It cannot be used in New Jersey while its SAM sites are active (the flare is kept).' }
      ] },
    // Random events
    { id: 'tac_events', cat: 'tac', title: 'Random Events', summary: 'Hazard levels I–V, from a crash site to the Bloodmoon.',
      body: [
        'Now and then something happens that is not part of the regular surges. An orange EVENT envelope pops up at the bottom right: click it to read what is going on, its HAZARD LEVEL (I = minor … V = deadly), how long it lasts and how it is going (LOCATE takes the camera there). While the event runs, a small line at the top of the screen shows its level and the time left; click it to centre the camera on the event and unfold the details.',
        'The longer you have played (Time Played on the Statistics screen), the more dangerous the events that can appear: level I after about 5 minutes, II after 12, III after 25, IV after 40 and V only after an hour. Only one event runs at a time.',
        { h: 'I — Cargo Crash' },
        'A cargo helicopter comes down in the city. Its Scrap and Oil lie at the wreck as salvage for a Resource Mode truck — but the crash draws the infected in the area to the site.',
        { h: 'II — Large Horde' },
        'About five hordes gather at one hive as a single huge mass, then split into three or four groups that swing out around your base and attack it from several sides at about the same time.',
        { h: 'II — Tunnel Assault' },
        'A pack of Burrowers has already dug under your defences: walls and turrets do not stop them, they come up INSIDE the base, scattered between your buildings. The ground trembles for about three seconds where one is about to break out (also a ping on the minimap). The longer the operation has lasted, the more of them there are — 3 to 4 early on, up to 24 very late. Keep some troops or turrets inside the walls.',
        { h: 'III — EMP Burst' },
        'An electromagnetic pulse knocks out half of your turrets, howitzers and patrol droids (chosen at random) for 60 seconds. They spark blue and show the seconds left; they neither move nor fire nor take fire missions until then. Troops, vehicles and towed mortars are not affected — use them to cover the gaps.',
        { h: 'III — Train Robbery' },
        'Mercenaries ambush a train carrying a good load of Scrap and Oil on a long run far from your buildings and troops. They damage it (it is never wrecked), load the cargo onto their getaway truck and drive to the nearest mercenary camp, or simply away. Destroy the truck and the cargo falls on the ground as salvage; loot that reaches a camp ends up in its stronghold\'s stockpile.',
        'The robbed train will not move again until every car is repaired to full health (engineers or mechanics, REPAIR). Because it stands far from your depots, those repairs are paid from the HQ\'s storage network.',
        { h: 'IV — Foggy Weather' },
        'Fog settles over the whole map. While it lasts, everything you own sees and shoots only half as far — or less in dense (−60 %) and blinding (−70 %) fog. The infected and the mercenaries are not affected.',
        { h: 'V — Bloodmoon' },
        'The moon turns red and hordes rise all around your base, on every side with open ground. New hordes keep coming for the whole night and they march straight in without stopping. What is left when the moon sets fights on as ordinary hordes.',
        { tip: 'Keep a reserve near the HQ and a Resource Mode truck ready: a crash site is worth the trip, and a train robbery is a race against the getaway truck.' }
      ] },

    // ---------------------------------------------------------------- AIRCRAFT
    { id: 'air_basics', cat: 'air', title: 'Helicopters, Planes & the Airbase', summary: 'Flight, fuel, landing and servicing.',
      body: [
        'Helicopters take off by themselves when given a move order, hover, land [O], rappel troops and pick soldiers up by rope. Planes never hover — they orbit and make passes.',
        'Aircraft burn fuel; an empty helicopter cannot take off. The Airbase stores 3 helicopters and 3 planes and services stored and landed aircraft (fuel, ammunition, repairs) — paid from its storage network.',
        'Bombers carry a payload chosen at the Airbase (PAYLOAD [M]): Default, Napalm, Carpet (only at 16,000 m), Mine Layer or Atomic (confirmation every time). Altitude (RAISE [E] / LOWER [C]) trades vision for safety.',
        'An ATOMIC bomb costs 6,000 Scrap and 3,000 Oil PLUS one URANIUM CORE. Only two exist: one lies somewhere in the north of the city, the other near the laboratory in the New Jersey Sector. A soldier picks it up, carries it home and STORES it at the Command Center; loading an atomic bomb at the Airbase takes the core from HQ storage.',
        'Every aircraft has a radio built in: it can observe targets for fire missions on the Tactical Map without carrying a Radio.',
        'Ground troops and vehicles without anti-air weapons are poor at hitting aircraft in flight — most of their rounds miss — and they shoot at ground targets first. Landed aircraft are hit normally.',
        { h: 'Radiation' },
        'An atomic detonation leaves a radiation zone for exactly 5 minutes. Until it ends it is marked on the battlefield, the minimap and the Tactical Map, and a warning at the bottom of the screen shows its grid and the time left (click it to look). Your troops and vehicles inside slowly lose health (☢ marker, RADIATION −n HP/s on the card, radio warnings) — move them out. Infected inside are enhanced while the zone lasts.'
      ] },
    // V15
    { id: 'air_heligrab', cat: 'air', title: 'The Infected vs Helicopters', summary: 'They pile up, climb on — and can drag a helicopter down.',
      body: [
        'Melee infected that see one of your helicopters overhead (and have nobody within arm\'s reach) run underneath it and pile on top of each other. Spitters keep spitting instead.',
        'Once about 8 are in the pile and the helicopter is hovering or creeping along, they start climbing onto the skids, one every few seconds (faster the bigger the pile). Each one hanging on slows the helicopter by 10% and claws at the hull.',
        'With 5 infected hanging on, the helicopter spins out of control and crashes: passengers survive hurt, the infected fall off.',
        { tip: 'Keep helicopters moving over crowds. Flying fast shakes hangers off one by one (the fall badly hurts them); landing drops them all — next to your helicopter, so have troops ready.' }
      ] },
    { id: 'air_mines', cat: 'air', title: 'Mine Layer Payload', summary: 'Seed a rectangle with 20 anti-personnel mines per run.',
      body: [
        'At an Airbase choose PAYLOAD [M] → Mine Layer for a parked Bomber. It carries 100 mines (5 runs) and loads them in sticks of 20. Auto Drop is OFF by default.',
        { steps: [
            'Select the Bomber and press MINE RUN [B] or TARGET LOC [T].',
            'Place the green rectangle on the map; hold R and move the mouse to turn it; click to confirm (Shift queues another run).',
            'The Bomber lines up and flies along the rectangle, dropping 20 mines in an irregular scatter all over it (never in rows). There is no altitude requirement.'
        ] },
        'Mines arm 2 seconds after landing and explode when one of the infected steps on one (160 damage, 46 px blast; an explosion can set off armed mines right next to it). Your own troops can walk over them safely and the blast never hurts them. Mines stay until they are triggered; mines that fall into water are lost.'
      ] },
    { id: 'air_strikejet', cat: 'air', title: 'Strike Aircraft', summary: 'An A-10-style jet: gun runs and rocket strikes.',
      body: [
        'The Strike Aircraft (Airbase [F], needs the Armory) is a close-support jet modelled on the A-10 Warthog. It flies like the Bomber (never hovers, orbits when idle, lands at an Airbase) and NEVER fires on its own.',
        { list: [
            'GUN RUN [G]: click the centre of a strip (hold R to turn it). The jet turns straight onto the run — without a turned strip it simply attacks along its own line of approach — and walks its nose cannon along it (140 damage per impact point): everything inside is hit, your own troops included. No cooldown: it only needs ammunition (1200 rounds, 10 per impact point, about three full runs). Right-clicking an enemy flies a gun run through it.',
            'ROCKET STRIKE [T]: click a zone; the jet turns onto it and fires 8 rockets (95 damage each) into it. 80 rockets aboard = 10 strikes.'
        ] },
        'Shift queues attacks, STOP abandons the current one. An Airbase refuels, rearms and repairs it (paid). It cannot attack inside the SAM-defended New Jersey airspace.'
      ] },
    { id: 'air_chinook', cat: 'air', title: 'Track Layer Chinook', summary: 'The Supply Chinook can lay railroad from the air.',
      body: [
        'A Supply Chinook can switch to TRACK MODE [Z] while LANDED at an Airbase. Supplies, ammunition, Scrap or Oil still aboard are never converted into rails: a warning lists what would be DESTROYED, so you can cancel and unload first. Passengers simply step off. Rails (up to 20) are bought from the Airbase\'s storage network at 12 Scrap each.',
        'In Track mode the supply functions are off. See RAILROADS & TRAINS → Track Layer Chinook for laying track. SUPPLY MODE [Z] at an Airbase returns unused rails as Scrap.'
      ] },

    { id: 'air_sam', cat: 'air', title: 'SAM Defences', summary: 'The New Jersey Sector is closed to aircraft.',
      body: [
        'The SAM network covers the WHOLE New Jersey island and the water around it (the dashed red line). Every player aircraft inside that airspace is tracked by radar at any altitude — flying, taking off, landing or even on the ground. A Bomber at 16,000 m is hidden from the infected but not from radar. Over New York nothing fires at you.',
        { steps: [
            'An aircraft that crosses into the airspace gets a radio warning, and every SAM site starts a lock (about 1.5 seconds). A red SAM WARNING: MISSILE LOCK line appears at the top of the screen and a warning tone beeps faster as it builds.',
            'When the lock completes the sites launch guided missiles (smoke trails, up to two per aircraft). The warning changes to MISSILE INBOUND.',
            'ONE hit shoots the aircraft down. Everybody aboard is lost — nobody bails out onto the island.'
        ] },
        { list: [
            'Inside the airspace an aircraft can do nothing: no landing, fast-roping, rope pickups, unloading, resupply, weapons fire, bomb release or track laying. The A-10 will not fly a run into it, and no Airbase can be built there.',
            'The only way onto the island is on the ground, over the GW and Riverside bridges.',
            'The SAM sites are INVULNERABLE: no weapon damages them (not even an atomic bomb) and your troops do not waste rounds on them. The airspace stays closed for the whole game.',
            'Select a SAM site or an aircraft to see the airspace boundary; the Tactical Map shows it too.'
        ] }
      ] },
    // ---------------------------------------------------------------- HAVOC
    { id: 'havoc_overview', cat: 'havoc', title: 'HAVOC Marine Battalion', summary: 'Experimental super soldiers.',
      body: [
        'Research Project HAVOC (Tech Tree, needs the Armory) and bring a HAVOC Core back to the HQ — three are hidden in the city. A Battalion HQ then trains the ten-man HAVOC Marine Battalion [H] (the core is consumed).',
        'Each Marine has 500 HP, a regenerating 200 HP energy belt, one stimulant, and role weapons that fire simultaneously: Commander, Combat Medic, two Bulwarks with handheld shields, Incinerator, Heavy Gunner, Demolitionist (OBLITERATION [O] calls every ready howitzer) and three Assault Marines.',
        'A fallen Marine leaves a HAVOC Equipment Box with the whole suit; any ordinary soldier can pick it up and EQUIP HAVOC [I].'
      ] },

    // ---------------------------------------------------------------- SURVIVORS & MERCS
    // Main story (owner request "main storyline missions")
    { id: 'story_missions', cat: 'story', title: 'Main Missions', summary: 'The story of the outbreak: ten multi-part missions, then phase two.',
      body: [
        'Besides the government contracts there is ONE main mission at a time — the story of what happened to New York. The first comes about a minute after the operation starts (after Sgt. Cole\'s greeting), the next a minute or two after the last one ends. Main missions are longer than contracts (3–5 PARTS each), harder, and pay much more: Scrap & Oil, ranked troops, armour and special items.',
        { steps: [
            'Watch the red MAIN MISSION tracker in the left column: the mission, the current PART and what it needs. Click a line to centre the camera on the objective (red ring on the map and the minimap).',
            'Finish the part: the next one starts at once, with a radio line or a conversation. The red ★ envelope keeps the briefing.',
            'If a part fails (a mast destroyed, every Oil Rig lost …) it is NOT the end: the part (or the mission) starts again after 40 seconds.',
            'When the last part is done the reward arrives — Scrap & Oil into your HQ store, troops and vehicles beside the HQ, items in HQ storage.'
        ] },
        { h: 'Phase one' },
        { list: [
            'ACT I — FOOTHOLD: clear the streets, get a train running, dig in (16 walls + 3 guns) and hold the base against a two-sided assault. DEAD AIR: reach a relay mast and hold it for the uplink.',
            'ACT II — TAKE BACK MANHATTAN: IRON WOLVES (beat a mercenary raid, destroy their post, bring home their dossier), BLACK BOX (a crashed government helicopter — the horde chases the recorder), THE SCIENTIST (Dr. Mara Voss on a rooftop: climb up with infantry, then bring her home — she goes DOWN instead of dying; a unit next to her helps her up).',
            'ACT III — THE BRIDGE: ACROSS THE RIVER (radiation research, a forward base on New Jersey land, a bridgehead), BLACK GOLD (two Oil Rigs on rich deposits, defend them, pump 1,200 Oil home), STOLEN FIRE (the Meridian Security compound and Commander Rourke — he carries the REACTOR CORE), FORT MERIDIAN (the hive, the command post and its records).',
            'ACT IV — THE LAB: the Meridian Laboratory in the north of the island (see The Meridian Laboratory).'
        ] },
        { tip: 'Every mission needs a little more than the last: bring an army, not a patrol. The enemy numbers grow with the mission and the zombie density.' }
      ] },
    { id: 'story_lab', cat: 'story', title: 'The Meridian Laboratory', summary: 'Reactor Room, Control Room, Locked Laboratory, Records Archive.',
      body: [
        'Select ground troops or vehicles and RIGHT-CLICK the laboratory: they walk to its doors and the LAB OVERLAY opens as soon as one of them arrives (it opens at once if they are already there). Every room acts through the units standing at the doors; aircraft cannot enter. Q / Esc or LEAVE closes it.',
        { list: [
            'REACTOR ROOM — bring 4 Rad Protection Equipment and the Reactor Core (carried by troops or vehicles at the doors) plus 6,000 Scrap / 3,000 Oil (from a storage network that reaches the doors, or Resource Mode supply trucks parked at them). Restoring it uses all of that up and ENDS the radiation on New Jersey for good. The part pays the materials back.',
            'CONTROL ROOM — shut the SAM network down: every site stands down and your aircraft can fly, land and fight over the island.',
            'LOCKED LABORATORY — needs the reactor online (the doors have no power otherwise) and the director\'s KEYCARD. The Secretary calls about it after the reactor runs again. Unlocking uses the keycard; OPENING CONTAINMENT cannot be undone.',
            'RECORDS ARCHIVE — download the lab\'s files into the Data Logs (MERIDIAN LABORATORY RECORDS).'
        ] },
        { tip: 'Pull your troops back before you open containment: everything within about 640 px of the laboratory is lost when the biomass comes out.' }
      ] },
    { id: 'story_biomass', cat: 'story', title: 'The Biomass', summary: 'Phase two: a living hive that spreads over the ground.',
      body: [
        'Opening the Locked Laboratory sets the reactor off and frees the biomass: the lab becomes a new kind of hive — a pulsing HEART (invulnerable for now) that covers the ground around it with creep, and a Bloodmoon begins. Surviving it ends phase one; phase two begins.',
        { list: [
            'The creep grows outward without end, faster with every GROWTH it sprouts on its edge. Growths are ordinary targets: destroy one and the creep it alone fed withers away.',
            'Heavy explosions, artillery, bombs and napalm BURN creep off the ground.',
            'On the creep your troops are slowed and lose health (vehicles and structures slowly too), the infected heal, and nothing can be built.',
            'The biomass does not count as one of the city\'s hives and sends no surges of its own.'
        ] }
      ] },
    { id: 'surv_contracts', cat: 'surv', title: 'Government Contracts', summary: 'Three offers at a time: accept, reject, bring them home, get paid.',
      body: [
        'The federal government (Secretary Halversen, Office of Continuity) sends THREE contract offers at a time, the first after about two and a half minutes. The next three come only when 5–10 minutes have passed AND nothing is left to do: every offer answered and every active contract completed or abandoned. Open them from the Control Panel → CONTRACTS, the CONTRACTS button in the left column, or the gold QUEST envelope.',
        { steps: [
            'Read an offer: type, RISK (LOW / MODERATE / HIGH / EXTREME), the site (grid + distance), the time limit and the REWARD. ◎ VIEW shows the site.',
            'ACCEPT it (at most 3 run at once) or REJECT it. Offers do not expire, but no new ones come while any are waiting.',
            'Go out there: the site is marked with a gold ring on the map and the minimap; the left column tracks every active contract (click = centre the camera).',
            'Finish the job before its time runs out: the reward goes into your HQ store (troops appear beside the HQ, items in HQ storage). ABANDON ends a contract without pay.'
        ] },
        { h: 'Contract types' },
        { list: [
            'RESCUE SURVIVORS (most common): stranded civilians, a sealed shelter, a rooftop SOS, a compound under siege or mercenary prisoners. They appear when you accept and HOLD OUT until your forces arrive; the time shown is how long they will last — when it runs out they are overrun. Reach them with any unit (they are covered for 15 more seconds while your escort clears the area), then BRING THEM HOME: a survivor counts once they are within 320 px of the Command Center (on foot, by vehicle or helicopter, or with RETURN TO HQ). You are paid for the share that gets there; if nobody does, the contract fails.',
            'ESCORT CONVOY: the stranded convoy is intact until your escort first reaches it. From then on it FOLLOWS the ground unit that got there first, a few steps behind it. Select the convoy (or use the buttons in the contract tracker) to STOP it, let it FOLLOW another unit, or DRIVE ON by itself — slowly, and only while one of your units is within 300 px. Right-clicking a convoy vehicle with troops selected also makes it follow them. Lose every truck and it fails.',
            'RETRIEVE CARGO: a hard drive, sample case or flight recorder. Pick it up with infantry before the locator dies, then bring it to the Command Center: it is handed over when the carrier arrives (or with STORE IN HQ).',
            'ASSASSINATION: kill a mercenary boss — your forces must land the killing blow.',
            'ELIMINATE HORDE: destroy a massing horde (92% counts).',
            'DEFEND RELAY: get a unit to the tower, then hold it against waves of infected until the upload completes.',
            'RECONNAISSANCE: get eyes (any unit or aircraft) on three marked points.',
            'RECOVER AIRDROP: pick up all three government crates with infantry (a soldier can carry two) and bring them to the Command Center.',
            'EXTRACT SCIENTIST: the scientist hides safely until you make contact; then bring them to the Command Center alive.',
            'BURN THE NEST (HIGH risk and up): destroy a hive.'
        ] },
        { h: 'Bonus objectives' },
        'Most offers carry a BONUS: do the job a certain way and get another 25–40% of its Scrap & Oil on top (never more than half of what the job pays). NO AIRCRAFT (no aircraft within 700 px of the site, the people or the cargo), SWIFT (finish within half the time limit), NO CASUALTIES (lose no unit or vehicle within 900 px of the site), NOBODY LEFT BEHIND (bring every survivor home), FULL DELIVERY (every convoy truck), INTACT (convoy / relay tower / scientist above 75%) and PERSONAL TOUCH (infantry lands the killing blow). A contract only offers bonuses its job can meet. The card shows when a bonus is EARNED or LOST — the contract itself still pays.',
        { tip: 'Higher risk unlocks with game time (MODERATE after 8 minutes, HIGH after 18, EXTREME after 30): sites lie further out and are better defended, but pay more — at least 350 Scrap / 200 Oil at LOW risk, about 520 / 300 at MODERATE, 740 / 420 at HIGH and 980 / 560 at EXTREME. The THREAT LEVEL on the card (1–10, one step every 7½ minutes) sets how many enemies you meet: half the usual number in the first minutes, more than double late in the game, with tougher infected mixed in. Scrap and Oil are the usual pay; ranked troops and, rarely, special items (radios, rad kits, A-10 flares, HAVOC Cores) come with the bigger jobs.' }
      ] },
    { id: 'surv_survivors', cat: 'surv', title: 'Survivors', summary: 'Shelters, compounds, rooftops and roaming groups.',
      body: [
        'Nobody is waiting out there when an operation begins: survivors are found through RESCUE contracts (see Government Contracts), and roaming groups start wandering the streets after about 15 minutes.',
        { list: [
            'Locked shelters hold 5–10 civilians — open them with a unit.',
            'Armed compounds defend themselves until your forces make contact; then the defenders join you.',
            'Rooftop camps signal SOS: send infantry up the stairwell (right-click the building) to reach them.',
            'Roaming civilians join on contact; militia patrols fight small groups but never join.'
        ] },
        'Rescued survivors become your units; RETURN TO HQ [R] grants their bonus (Command Pop, triage, collector output or a free rifleman).'
      ] },
    { id: 'surv_mercs', cat: 'surv', title: 'Mercenaries & Prisoners', summary: 'Outposts, fortresses, communities, raids — and captives.',
      body: [
        'Rogue mercenaries hold outposts, fortresses (level-2 walls, gun emplacements, barracks) and communities (level-3 walls, patrols, armoured cars). Destroying the stronghold / barracks stops reinforcements and raids and drops their stockpile. After 20 minutes of play, fortresses and communities raid your positions.',
        { h: 'Freeing prisoners' },
        'Mercenary sites hold captive survivors in prisoner pens: outposts a few, fortresses more, communities the most.',
        { steps: [
            'Find the pen (chain-link enclosure with a red padlock) inside the mercenary site — a radio message reports prisoners when it is spotted.',
            'Clear the mercenaries around the pen (a pen does not open while a guard is within about 9 tiles).',
            'Send any unit or vehicle to the pen: the gate opens and the captives join your command.',
            'Or destroy the pen — the captives run free (blasts can hurt them).',
            'Lead the freed survivors back with RETURN TO HQ [R] for their bonus.'
        ] }
      ] },

    // ---------------------------------------------------------------- RAILROADS (most detailed)
    { id: 'rail_overview', cat: 'rail', title: 'Railroads: Overview', summary: 'What trains do and the pieces you build.',
      body: [
        'Trains move Scrap, Oil, ammunition and troops between stations automatically. Everything is built by engineers: select a Combat Engineer → RAILROADS [E] opens the railway menu (BACK [B] or Q returns).',
        { keys: [
            ['TRACK [T]', '12 Scrap per tile — drag to lay a line; connects automatically'],
            ['STATION [N]', 'Exactly 3 tiles of straight track; rotate with R'],
            ['EXTENDER [E]', 'Lengthens a platform at its end (platform length = the longest train it serves)'],
            ['STATION MGR [M]', 'A 2x1 building, one per station, lying along its long side: loads / unloads through ITS storage network'],
            ['TRAIN GATE [G]', 'A gate in a wall that opens for trains'],
            ['RAIL SIGNAL [I] / CHAIN SIGNAL [C]', 'Split the line into blocks so several trains can share it'],
            ['LOCOMOTIVE [L]', 'Two are needed per train — one at each end'],
            ['RESOURCE / TROOP / AMMO CAR', 'Modules between the locomotives'],
            ['TRACK LAYER [K]', 'Self-propelled car that lays track by itself (no locomotives)']
        ] },
        'Track never goes on water, bridge decks or the far shores — except the GW and Riverside bridges to the New Jersey Sector, which take track (and any structure) over their whole deck. It cannot cross structures, is never a zombie target and does not block ground movement.'
      ] },
    { id: 'rail_trains', cat: 'rail', title: 'Building a Train', summary: 'Locomotive + module(s) + locomotive.',
      body: [
        'A train is LOCOMOTIVE + at least one MODULE + LOCOMOTIVE. Place the pieces next to each other on finished straight track: each becomes a car when it is built and couples with the cars it touches. Two locomotives alone are incomplete.',
        { list: [
            'Resource car: 1,500 Scrap / 500 Oil (UPGRADE CARS [I] up to 4,500 / 1,500).',
            'Supply car (the former ammunition car): 45,000 supply points (UPGRADE CARS up to 135,000) — loads from the Station Manager, then from the supply stored in its network (it never buys supply), and feeds Station Managers, troops and resting soldiers in Barracks Housing nearby.',
            'Troop car: 12 seats (HAVOC Marines take 2, vehicles take their transport size). Units board at a station by right-clicking the train while it waits there.'
        ] },
        { tip: 'Adding cars to a finished train: stop it (or let it stand), then build new modules on the track right behind either end locomotive. When they are finished the locomotive moves out to the new end and the modules slot in — no need to dismantle. A train that was running its schedule carries on. A finished train never couples with a locomotive or another train.' },
        'Inserting a car ANYWHERE: with a Resource, Troop or Supply car selected for building, hover over a standing complete train. The cars on one side slide a tile apart to show where the new car will go — the front half of a car puts it in front of that car, the back half behind it (never outside the end locomotives). Click and the train really makes room: the shorter part rolls one tile on (the track beyond that end must be free and the gap must be straight). It waits split until the engineers have built the car, then couples into ONE train again with the same name and schedule. Cancel the blueprint and the train closes the gap.',
        'With Locomotive Fuel on (Settings), locomotives burn Oil and refuel at stations from network Oil; an empty train crawls at 30% power.'
      ] },
    { id: 'rail_schedule', cat: 'rail', title: 'Schedules & Station Rules', summary: 'Automatic operation.',
      body: [
        'Select a train → SCHEDULE [M]. Add stops, then for each stop choose LOAD / UNLOAD / NONE, a resource filter, unit unloading and a departure condition: FULL, EMPTY, TRANSFER DONE, TIME, AMOUNT or NOW, plus a maximum wait. Keep REPEAT on for a loop, then START [G].',
        'Manual control: PAUSE / RESUME [G], STOP [X], SEND TO [T] (click a station), DEPART NOW [N], UNLOAD [U] (troops), RENAME [E], NETWORK [K].',
        'A station\'s CONFIGURE [M] decides what that station may load or unload (resources, supply, units, refuelling). Loading takes only what is really in the manager\'s network — trains never create resources and never connect two networks.',
        { tip: 'A train that cannot continue says why on its card: NO ROUTE, PLATFORM TOO SHORT, STORAGE EMPTY / FULL, NO STATION MANAGER, WAITING FOR another train…' }
      ] },
    { id: 'rail_tutorial_scrap', cat: 'rail', title: 'Tutorial: Automatic Scrap Delivery', summary: 'Nine steps from a remote depot to your base.',
      body: [
        'Goal: a train that carries Scrap from a remote storage network (collectors + depot) to the HQ network, forever.',
        { steps: [
            'Build Resource Collectors and a Resource Storage Depot at the remote site so the Scrap collects in a network of its own.',
            'Select an engineer → RAILROADS [E] → TRACK [T] and drag a line from the remote site to your base (L-shaped drags; existing track is reused).',
            'Place a STATION [N] on 3 straight tiles at each end (rotate with R). Add EXTENDERs [E] so each platform is at least as long as the train (3 cars = 3 tiles).',
            'Place a STATION MGR [M] touching the long side of each station, INSIDE the storage range of the depot (remote) and of the HQ / a depot (base). Each manager loads / unloads only through its own network.',
            'On straight track, place LOCOMOTIVE [L], RESOURCE CAR [F], LOCOMOTIVE [L] in a row. When they are built they couple into one train.',
            'Select the train → SCHEDULE [M] → ADD STOP: the remote station, action LOAD, resource SCRAP, condition FULL (set a max wait so it never waits forever).',
            'ADD STOP: the base station, action UNLOAD, condition EMPTY.',
            'Keep REPEAT on and press START [G]. The train shuttles automatically.',
            'Open the Railway Network screen (Control Panel) to watch it; use each station\'s CONFIGURE [M] so the remote one only loads and the base one only unloads.'
        ] },
        { tip: 'Want a second train on the same line? Build a passing loop and signals first (see Signals).' }
      ] },
    { id: 'rail_signals', cat: 'rail', title: 'Signals, Blocks & Passing Loops', summary: 'Several trains on one network without collisions.',
      body: [
        'Signals split the track into blocks; only one train may be in a block at a time. Single-track sections between junctions are claimed in one direction, so two trains never meet head-on.',
        { list: [
            'RAIL SIGNAL: lets a train into the block behind it when that block is free.',
            'CHAIN SIGNAL: lets a train in only if it can also get through the NEXT rail-signal block — put them at junction and loop entrances so trains never stop inside a crossing.',
            'DIRECTION [O] on a selected signal: both ways → one way → the other way.'
        ] },
        { h: 'A passing loop' },
        { steps: [
            'Lay a second track beside the main line for a few tiles and join both ends back to it.',
            'Put CHAIN signals at the two loop entrances.',
            'Put RAIL signals at both ends of both loop tracks.',
            'Trains now wait in the loop for each other instead of deadlocking. The game warns by radio if trains block each other in a cycle.'
        ] }
      ] },
    { id: 'rail_gates', cat: 'rail', title: 'Train Gates', summary: 'Let trains through your walls.',
      body: [
        'A TRAIN GATE [G] is a gate (3,200 HP, upgradable like other gates) placed on straight track in a wall line. It opens in time for an approaching train and stays open until the whole train has passed. Zombies attack it like any gate.'
      ] },
    { id: 'rail_damage', cat: 'rail', title: 'Train Damage, Wrecks & Repairs', summary: 'Trains can be attacked and destroyed.',
      body: [
        'Every car has its own HP and armour: locomotives are the most durable, troop cars armoured, resource and supply cars the most vulnerable. The infected (claws and acid), mercenaries and explosions damage trains. Damaged cars smoke, burn and show hits.',
        'A car at 0 HP becomes a WRECK that stays on the track: the train is NOT split, it stops, and it blocks the line for other trains. Its cargo spills as salvage (nothing is duplicated) and passengers bail out. A wrecked locomotive makes the train inoperable.',
        { h: 'Repairing' },
        { steps: [
            'Select an engineer (or mechanic) and right-click a damaged or wrecked car.',
            'The train stays stopped while the crew works; repairs are paid from the storage network at the train (the cost is shown by radio).',
            'Repeat for every damaged car (the crew moves on to the next one by itself).',
            'Or DISMANTLE [Z] a standing train: engineers take the cars apart (wrecks refund 25%). Cargo still aboard is destroyed — you are warned first; passengers step off.'
        ] }
      ] },
    { id: 'rail_network', cat: 'rail', title: 'Railway Network Manager', summary: 'The whole railway on one screen.',
      body: [
        'Control Panel → RAILWAY NETWORK (or NETWORK [K] on a train) opens a live schematic: track, stations and managers, trains, signals and their state, junctions, gates, blocks, disconnected sections and waiting trains. Only explored areas are shown.',
        { list: [
            'Pan with W A S D / arrows or by dragging, zoom with the wheel; FIT shows everything, FOCUS [F] follows the selection.',
            'Click a train: location, destination, speed, schedule, cargo, condition and state, with START / PAUSE / STOP / SEND TO / SCHEDULE / MODULES / VIEW.',
            'Click a station: platform length, manager and storage connection, incoming trains, CONFIGURE / RENAME.',
            'The layer buttons hide or show terrain, track, stations, trains, signals, blocks and warnings.'
        ] },
        'Every button uses the ordinary train commands — traffic safety (signals, blocks, gates) always applies. Q / Esc closes the screen.',
        { tip: 'The Tactical Map can show the railway too: tick RAILROADS in its toolbar.' }
      ] },
    { id: 'rail_tracklayer', cat: 'rail', title: 'Track Layer Train', summary: 'Automatic track construction from the ground.',
      body: [
        'The TRACK LAYER [K] (Engineer → RAILROADS) is a single self-propelled car: a complete train on its own, exempt from the two-locomotive rule, and it never couples with other cars. Build it on finished straight track like any car. It comes with 30 rails.',
        { steps: [
            'Select the Track Layer and press LAY RAILROAD [L].',
            'Click the destination: the preview shows the route (L-shaped, starting where the layer stands), new tiles in purple, existing track in blue, blocked tiles in red, and the rails needed versus carried.',
            'Click again to confirm. Shift + click queues more legs from the end of the previous one; Q cancels the preview.',
            'The layer drives over finished track to the construction front, stops, lowers a rail section onto the next tile (about 1–2 s per tile) and rolls onto it.',
            'STOP [X] ends the job at any time.'
        ] },
        { list: [
            'One rail per NEW tile; existing tiles only gain the connection. The same rules as an engineer\'s drag apply — no water, bridges (except the two to New Jersey), structures, walls or unexplored ground. A blocked route stops the layer with the reason (RESUME LAY [H] after fixing it).',
            'Rails are resupplied at an operational Station Manager connected to storage: 12 Scrap per rail, paid from that network (partial when short). RESUPPLY RAILS [J] goes now.',
            'AUTO RAILS [G] (ON by default): out of rails, the layer drives to the nearest such station, buys rails, returns and continues. It never loops — with no reachable station or no Scrap it stops with a warning.',
            'It is a train car: it can be attacked, wrecked and repaired like any other.'
        ] }
      ] },
    { id: 'rail_chinook', cat: 'rail', title: 'Track Layer Chinook', summary: 'Laying track from the air.',
      body: [
        { steps: [
            'Land a Supply Chinook on an Airbase apron (unload its cargo first if you want to keep it — otherwise the conversion destroys it after a warning).',
            'Press TRACK MODE [Z]: it buys up to 20 rails from the Airbase\'s storage network (12 Scrap each). Supply functions are off while in Track mode.',
            'Press LAY RAILROAD [L], click the START tile, click the END tile, then click again to confirm (Shift queues further legs from the last end; Q cancels).',
            'The Chinook takes off, flies to each tile, hovers and lowers a rail section — it needs no track beneath it, but the ground rules are the same. It is slower than the Track Layer Train.',
            'Out of rails it resupplies at the nearest Station Manager or Airbase connected to storage (AUTO RAILS [G]); RESUPPLY RAILS [J] does it on demand.',
            'Land at an Airbase and press SUPPLY MODE [Z] to return: unused rails go back as Scrap.'
        ] },
        { tip: 'The Chinook stays an ordinary aircraft: it burns fuel and can be shot down while hovering over the work.' }
      ] }
];

defineGameMethods({
    guideRead() {
        if (!this._guideReadSet) {
            let arr = [];
            try { arr = JSON.parse(localStorage.getItem(GUIDE_STORE) || '[]'); } catch (e) { arr = []; }
            this._guideReadSet = new Set(Array.isArray(arr) ? arr : []);
        }
        return this._guideReadSet;
    },
    guideMarkRead(id) {
        const s = this.guideRead();
        if (s.has(id)) return;
        s.add(id);
        try { localStorage.setItem(GUIDE_STORE, JSON.stringify([...s])); } catch (e) { /* storage full / blocked: progress just is not kept */ }
    },
    guideArticle(id) { return GUIDE_ARTICLES.find(a => a.id === id) || null; },
    bindGuidebook() {
        const modal = document.getElementById('guide-modal');
        if (!modal || modal.dataset.bound) return;
        modal.dataset.bound = '1';
        const close = document.getElementById('btn-guide-close');
        if (close) close.addEventListener('click', () => this.closeGuidebook());
        modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeGuidebook(); });
        const list = document.getElementById('guide-list');
        if (list) list.addEventListener('click', (e) => {
            const cat = e.target.closest && e.target.closest('.guide-cat');
            if (cat) { this._guideCat = this._guideCat === cat.dataset.cat ? null : cat.dataset.cat; this._guideSig = null; this.refreshGuidebook(); return; }
            const it = e.target.closest && e.target.closest('.guide-item');
            if (it) this.selectGuideArticle(it.dataset.id);
        });
    },
    openGuidebook(id) {
        if (!this.running || this.homeOpen || this.gameOver) return false;
        const modal = document.getElementById('guide-modal');
        if (!modal) return false;
        this.bindGuidebook();
        if (this.tacOpen) this.closeTacticalMap();
        if (this.techOpen) this.closeTechTree(true);
        if (this.logsOpen) this.closeDataLogs(true);
        if (this.statsOpen) this.closeStatistics(true); if (this.contractsOpen) this.closeContracts(true);
        if (this.railnetOpen) this.closeRailNet(true);
        this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach(k => { this.keys[k] = false; });
        this.guideOpen = true;
        if (id && this.guideArticle(id)) this._guideSel = id;
        if (!this._guideSel) this._guideSel = GUIDE_ARTICLES[0].id;
        const a = this.guideArticle(this._guideSel);
        if (a) { this._guideCat = a.cat; this.guideMarkRead(a.id); }
        this._guideSig = null;
        modal.style.display = 'flex';
        this.closeControlPanel(); this.refreshControlPanel();
        sfx.playRadioAck('select');
        this.refreshGuidebook();
        return true;
    },
    closeGuidebook(silent = false) {
        const modal = document.getElementById('guide-modal');
        if (modal) modal.style.display = 'none';
        if (!this.guideOpen) return false;
        this.guideOpen = false;
        if (!silent) sfx.playRadioAck('select');
        this.refreshControlPanel();
        return true;
    },
    toggleGuidebook() { return this.guideOpen ? this.closeGuidebook() : this.openGuidebook(); },
    selectGuideArticle(id) {
        const a = this.guideArticle(id);
        if (!a) return;
        this._guideSel = id; this._guideCat = a.cat;
        this.guideMarkRead(id);
        this._guideSig = null;
        sfx.playRadioAck('select');
        this.refreshGuidebook();
        const view = document.getElementById('guide-view');
        if (view) view.scrollTop = 0;
    },
    // builds the list + reader only while open, only when the selection / progress changed
    refreshGuidebook() {
        if (!this.guideOpen) return;
        const read = this.guideRead();
        const sig = this._guideSel + '|' + this._guideCat + '|' + read.size;
        if (sig === this._guideSig) return;
        this._guideSig = sig;
        const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
        const prog = document.getElementById('guide-progress');
        const nRead = GUIDE_ARTICLES.filter(a => read.has(a.id)).length;
        if (prog) prog.textContent = `${nRead} / ${GUIDE_ARTICLES.length} ARTICLES READ`;
        const list = document.getElementById('guide-list');
        if (list) {
            list.textContent = '';
            for (const c of GUIDE_CATEGORIES) {
                const arts = GUIDE_ARTICLES.filter(a => a.cat === c.id);
                if (!arts.length) continue;
                const open = this._guideCat === c.id;
                const head = el('button', 'guide-cat' + (open ? ' open' : ''));
                head.dataset.cat = c.id; head.style.setProperty('--cat', c.color);
                head.appendChild(el('span', 'gc-arrow', open ? '▾' : '▸'));
                head.appendChild(el('span', 'gc-label', c.label));
                head.appendChild(el('span', 'gc-count', `${arts.filter(a => read.has(a.id)).length}/${arts.length}`));
                list.appendChild(head);
                if (!open) continue;
                for (const a of arts) {
                    const it = el('button', 'guide-item' + (a.id === this._guideSel ? ' selected' : '') + (read.has(a.id) ? '' : ' unread'));
                    it.dataset.id = a.id; it.style.setProperty('--cat', c.color);
                    it.appendChild(el('span', 'gi-title', a.title));
                    if (a.summary) it.appendChild(el('span', 'gi-sum', a.summary));
                    list.appendChild(it);
                }
            }
        }
        const view = document.getElementById('guide-view');
        if (!view) return;
        view.textContent = '';
        const a = this.guideArticle(this._guideSel);
        if (!a) { view.appendChild(el('div', 'guide-empty', 'Choose an article.')); return; }
        const cat = GUIDE_CATEGORIES.find(c => c.id === a.cat) || { label: '', color: '#8b949e' };
        view.style.setProperty('--cat', cat.color);
        view.appendChild(el('div', 'guide-meta', cat.label));
        view.appendChild(el('div', 'guide-title-big', a.title));
        const body = el('div', 'guide-content');
        for (const b of a.body) {
            if (typeof b === 'string') body.appendChild(el('p', '', b));
            else if (b.h) body.appendChild(el('h4', '', b.h));
            else if (b.tip) body.appendChild(el('div', 'guide-tip', 'TIP: ' + b.tip));
            else if (b.steps) { const ol = el('ol', 'guide-steps'); b.steps.forEach(s => ol.appendChild(el('li', '', s))); body.appendChild(ol); }
            else if (b.list) { const ul = el('ul', 'guide-list'); b.list.forEach(s => ul.appendChild(el('li', '', s))); body.appendChild(ul); }
            else if (b.keys) {
                const tb = el('div', 'guide-keys');
                b.keys.forEach(([k, t]) => { const r = el('div', 'gk-row'); r.appendChild(el('span', 'gk-key', k)); r.appendChild(el('span', 'gk-txt', t)); tb.appendChild(r); });
                body.appendChild(tb);
            }
        }
        view.appendChild(body);
        // previous / next within the whole book
        const i = GUIDE_ARTICLES.indexOf(a);
        const nav = el('div', 'guide-nav');
        const mk = (art, lbl) => { const bt = el('button', 'tactical-btn', lbl); bt.disabled = !art; if (art) bt.addEventListener('click', () => this.selectGuideArticle(art.id)); return bt; };
        nav.appendChild(mk(GUIDE_ARTICLES[i - 1], '◂ PREVIOUS'));
        nav.appendChild(mk(GUIDE_ARTICLES[i + 1], 'NEXT ▸'));
        view.appendChild(nav);
    }
});
