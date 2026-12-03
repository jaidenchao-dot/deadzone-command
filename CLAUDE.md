# DEADZONE COMMAND — project briefing for Claude Code

A pixel-art zombie real-time-strategy game that runs entirely in the browser (HTML5 canvas + WebAudio, no
libraries, no assets — every sprite and sound is generated in code). It started as one big HTML file and was
updated through numbered "UPDATE" prompts (V2 → V11). It is now split into ~45 source files; the build turns them
back into one self-contained `dist/index.html`, which GitHub Pages publishes.

## The owner's standing rules (apply to EVERY update)
- **Preserve the existing game.** Do not redesign or remove graphics, visual style, animations, mechanics,
  controls, UI or systems unless the update explicitly asks for it. Only add / fix what is requested.
- **Preserve all previous updates and bug fixes** (list below). Never remove functionality to simplify things.
- Don't rebuild from scratch; reuse and extend the existing systems. Inspect the code before changing it and fix
  root causes (no teleport / hide-the-symptom workarounds).
- Keep the standard campaign unchanged when working on Infinite Map Mode (and vice-versa) — they share code but
  branch on `this.infinite`.
- **W, A, S, D are reserved for camera movement only** — never give a command a W/A/S/D hotkey. **Q is reserved for
  cancelling the pending action** (V11.3) — never give a command a Q hotkey either (`updateCommandGrid` refuses to bind it).
- Test every requirement in the update prompt before finishing, then summarise what changed, any judgement calls,
  and any balance / performance trade-offs.

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Local play-test server at http://localhost:5173 — saving any file reloads the game |
| `npm run build` | Writes the single-file game to `dist/index.html` |
| `npm test` | Builds, then runs `tests/smoke.mjs` + `tests/v10.mjs` + `tests/fx-cheats.mjs` + `tests/v11.mjs` + `tests/nyc-map.mjs` + `tests/v11-2.mjs` + `tests/v11-3.mjs` in headless Chromium (needs `npm install` + `npx playwright install chromium` once) |
| `npm run test:perf` | Builds, then prints ms per `updateSimulation` for a 3-minute simulated battle (`tests/perf.mjs`) |
| `npm run test:shots` | Builds, then screenshots a staged V10 scene to `dist/shot.png` (`tests/shots.mjs`) and a staged combat / effects scene to `dist/shot_fx.png` (`tests/shots-fx.mjs`; add `ui` as 2nd arg for the cheat menu & collapsed panels), and the V11 item scene / HQ storage / Tactical Map to `dist/shot_items.png`, `dist/shot_hq_items.png`, `dist/shot_tacmap.png` (`tests/shots-v11.mjs`), and the V11.2 scenes (tier-3 walls, bridge midpoint, rotated A-10 strip / formation / LINE sheaf) to `dist/shot_walls_t3.png`, `dist/shot_bridge_limit.png`, `dist/shot_airstrike_rot.png`, `dist/shot_formation_rot.png`, `dist/shot_tacmap_line.png` (`tests/shots-v11-2.mjs`), and the V11.3 scenes (armoured gate + centred wall turrets, twin-barrel Howitzer mid-recoil + Medic Tent beds + Barracks Housing, the 6-column command grid) to `dist/shot_v113_defence.png`, `dist/shot_v113_artillery.png`, `dist/shot_v113_grid.png` (`tests/shots-v11-3.mjs`) |
| `npm run test:gallery` | Builds, then renders every sprite group at 3x to `dist/gallery_*.png` (`tests/gallery.mjs units|zombies|vehicles|buildings|corpses`) — the way to eyeball art changes |

`index.html` can also be opened directly by double-clicking (no server needed). Pushing to `main` publishes to
GitHub Pages automatically (`.github/workflows/deploy.yml`).

## How the code is organised (important)
- The scripts are **classic `<script>` tags (not ES modules)**, loaded in the order listed in `index.html`. All
  top-level `const` / `let` / `class` / `function` declarations therefore share one global scope across files —
  exactly like the original single file. Do **not** add `import`/`export`.
- `src/data/*.js`, `src/engine/*.js` hold the top-level constants, sound engine and sprites, **in their original
  order** (later files may use constants from earlier ones at load time — keep that order). `src/engine/sprites-hd.js`
  (Update 10.1) runs right after `initSprites()` and **redraws SpriteBank entries in place** (same keys, canvas sizes,
  facing and turret pivots) — change art there, not in `sprites.js`.
- `src/game/game.js` declares `class DeadzoneRTSGame` (constructor, start / settings, main loop, camera,
  `updateSimulation`) and the helper `defineGameMethods({...})`.
- Every other `src/game/*.js` file adds methods to the class with `defineGameMethods({ ... })`. Inside those
  files, methods are written as object-literal methods separated by **commas**, and `this` is the game, exactly as
  in a class. Files start with `'use strict';` (class bodies are strict). A method name may exist only once —
  `defineGameMethods` throws on duplicates.
- **New file?** Add it under `src/game/`, start it with `'use strict';` + `defineGameMethods({ ... });`, and add a
  `<script src="...">` tag to `index.html` after `game.js` and before `src/main.js`. The build picks up tags
  automatically.
- `src/main.js` creates `window.game = new DeadzoneRTSGame()` on page load.
- Some world constants are **mutable** `let`s: `MAP_COLS/ROWS/WIDTH/HEIGHT`, `GRID_COLS/ROWS/WRAP`
  (changed by `setWorldDimensions(infinite, layout)` — V11: the standard map is no longer square, `MAP_COLS !== MAP_ROWS`) and `ZOMBIE_POP_MULT`, `HIVE_POP_CAP` (density setting).
- **Version label:** `GAME_TITLE` / `GAME_VERSION` in `src/data/config.js` are the only place the displayed version
  lives (home-screen title, page title, HUD tag via `applyVersionLabels()`). **The owner numbers versions one behind the
  update prompts:** the "V11 graphics overhaul" prompt stayed V10 (code tagged `// Update 10.1:`), the "V12 special items /
  tactical radio" prompt became **V11** (code tagged `// V11:`), the "V12 New York revamp" prompt is `// V11.1:` and the
  "V12 fixes: bridges / rotation / walls" prompt is `// V11.2:` and the "V12 update: tactical controls, horde intelligence, fortification
  upgrades & logistics fixes" prompt is `// V11.3:` — all still displayed as V11. Ask before bumping the version on your own.
- Source files use **CRLF** line endings (git `core.autocrlf=true`); exact-string patch scripts must normalise.

## Where things live
| File | Contents |
|---|---|
| `index.html` | Page layout & all UI markup (HUD, panels, home screen tabs, modals) + script order |
| `src/styles.css` | All CSS |
| `src/data/config.js` | World / map size constants, `setWorldDimensions`, `UNIT_DEFS`, ammo (`AMMO_DEFS`, `LOADOUTS`), fuel, hunger, `DIFFICULTY_PRESETS` |
| `src/data/settings.js` | `MAP_DEFS` (Manhattan / Brooklyn / Chicago), save constants, `WASD_CODES`, nav & horde constants, `MOVE_PROFILES` (physics), `DEFAULT_SETTINGS`, aircraft type sets |
| `src/data/layouts.js` | **V11** standard-map layouts: `STD_LAYOUTS.classic` (the original 96x96 square city — every hand-placed table: blocks, depots, crates, hives, districts, packs, shelters, outposts, camps, abandoned cars, props, rubble) and `STD_LAYOUTS.island` (128x160 Manhattan-shaped island derived from it: `ISLAND_SHAPE` outline, objectives projected into the land band, procedural blocks). `DEFAULT_STD_LAYOUT` = island (still used by Brooklyn / Chicago); `game.layoutId` is saved, so pre-V11 saves keep the classic world and V11 saves keep the island |
| `src/data/layouts-nyc.js` | **V11.1 (New York revamp)** `makeNycLayout(base, opts)` builds the designed Manhattan island: hand-authored shore polylines (`WEST` / `EAST`), far shores (NJ / Bronx / Queens / Brooklyn / Governors Island = blocked `mainland`), coast clean-up, a quay ring + 2-lane **ring highway** every street ends on, uptown / downtown avenue grids meeting at Canal St, Central Park, the Battery HQ compound, **bridges** (`L.bridges` records: deck / plaza / checkpoint rects, entry / exit tiles, `islandEnd`, towers, piers), prebuilt tile classes `L.tiles` (`NYC_TILE`) + render metadata `L.meta` (`NYC_META`), `L.cityBlocks`, zone-sorted landmark names. Objectives are projected from the classic design into the island's rows; the HQ is placed at the tip explicitly. Two registrations: `STD_LAYOUTS.nyc` = the V11.1 128x176 world (`NYC_BRIDGE_DEFS`, kept so its saves load unchanged) and **`STD_LAYOUTS.nyc2` (V11.2)** = what NEW New York games use (`defaultLayoutFor('manhattan')`): 160 columns, the island shifted 10 columns east (HQ tile 63,157), Inwood tip at row 11, a 12-tile Harlem River, far shores at the map edge, `NYC_BRIDGE_DEFS_V2` (1 N / 4 W / 5 E, decks 9–28 tiles) and `L.bridgeCars` (abandoned cars on the outer deck lanes) |
| `src/data/definitions.js` | `VEHICLE_DEFS`, `BUILDING_DEFS`, `BATTALION_DEFS`, `UPGRADE_DEFS`, `ZOMBIE_DEFS`, `WAVE_TYPES`, `HIVE_ARCHETYPES`, `MERC_DEFS`, `SURVIVOR_DEFS`, Spitter acid / puddle tuning, hoist time |
| `src/engine/sound.js` | `TacticalSoundEngine` + global `sfx` |
| `src/engine/sprites.js` | `SpriteBank`, `createPixelCanvas`, `initSprites` (V9 pixel art: tiles, props, hives, walls, watchtower + the original unit art the HD pass overrides) |
| `src/engine/sprites-hd.js` | **Update 10.1** `initSpritesHD`: high-detail infantry / vehicle / aircraft / zombie / building sprites (same keys & sizes), `_body` layers for walking animation, `SpriteBank.zombieVariants[type][0..2]`, `SpriteBank.corpses[key][pose]`, `SpriteBank.wrecks[type]`, missile bodies, `SOLDIER_BOOT` / `zombieFeet` anchors |
| `src/game/game.js` | Class core: constructor, `startNewGame`, `applyGameSettings`, `loop`, `updateCamera`, `updateSimulation` (per-frame order of every system) |
| `src/game/fx.js` | **Update 10.1** `FX` constants + explosions (`spawnExplosion` staged by weapon kind, particle budget `addParticle` / `fxBudget`), `blastFalloff` (artillery & missile damage), knockback (`applyBlastKnockback`, `updateKnockback` — never touches orders / state), corpses & wrecks (`spawnCorpse`, `spawnWreck`, `updateCorpses`, `renderCorpses`, caps & expiry), camera shake (render-only), missile flight state & exhaust trails, `updateParticles` / `renderParticle` |
| `src/game/special-items.js` | **V11** universal special items: `SPECIAL_ITEM_DEFS` (Radio only so far — compatibility, size, description, equippable), `ITEM_RULES`; item records in `this.specialItems` (single source of truth: state `ground` / `carried` / `hq`, `holderId`, `entId`, `equipped`), ground entities of category `item`, pickup orders (`orderPickup`, `updatePickupOrder`), `equipItem` / `unequipItem`, `dropItem`, `storeItemInHq` + `updateStoreItemOrder`, HQ storage `this.hqItems` + `deployItemFromHq`, `dropItemsOnDeath`, ownership sweep `updateSpecialItems`, save reconciliation `migrateSpecialItems`, radio coverage (`radioOperators`, `isRadioCovered`), item sprite / indicators / inventory panel (`renderItemPanel`) |
| `src/game/fire-support.js` | **V11** `FIRE_SUPPORT`, `FIRE_MISSION_KINDS`; artillery auto range vs max range, distance dispersion (`artilleryImpactPoint`), `updateArtillery` (missions → local bombardment → building-safe auto engagement, `holdFire`), `assignLocalBombardment`, fire missions (`missionChecks`, `createFireMission`, `activeMissionFor`, `onMissionImpact`, `updateFireMissions`), `launchCruiseMissile` (the only launch site), `requestMissileStrikeAt`, friendly fire rule `blastHitsFriendly`, main-map overlay `renderFireSupportOverlay` |
| `src/game/tactical-map.js` | **V11** Tactical Operations Map: `TAC_STYLE`, `TAC_COMMANDS` registry (fire missions now; future categories plug in here), HQ-origin coordinates (`setTacticalOrigin`, `worldToGrid`, `formatGrid`), own camera & input (`bindTacticalMap`, `tacClick`, `tacDesignate`, `tacConfirm`), cached 1-px-per-tile terrain layer, symbol renderer `drawTacSymbol`, mission markers, side panel `refreshTacPanel` |
| `src/game/airstrike.js` | **V11** A-10 Airstrike Flare (first consumable item): `AIRSTRIKE` tuning, strike targeting (`startAirstrikeTargeting`, `executeAirstrikeAt`; V11.2: `airstrikeHeading` = the hold-R rotation `_airstrikeAngle` or the carrier's line), the run itself in `this.airstrikes` (`updateAirstrikes`: jet flight, GAU-8 sweep of weapon `strafe` impacts through `applyProjectileImpact`), procedural A-10 sprite & `renderAirstrikes` (jet, shadow, tracers, strip, targeting preview) |
| `src/game/rotation-controls.js` | **V11.2** universal **hold-R rotation** (`this.rot`: `rotationKind` → 'airstrike' / 'tac' (every shaped sheaf — `TAC_ROTATABLE` = LINE / COLUMN / SATURATE / RING since V11.3, `_tacLineAngle`) / 'formation'; `beginRotation` / `updateRotation` / `endRotation` — a quick tap falls back to the R hotkey), the **formation preview** (`formPreview` anchor + facing, `formationPreviewSlots` cached, `confirmFormationPreview`, `renderFormationPreview`) and **Q cancel** (`cancelActiveAction`: most immediate preview / targeting / placement, never completed orders) |
| `src/game/structure-upgrades.js` | **V11.3** tiered structure upgrades + HQ logistics: generic `upgradeTableFor` / `nextUpgradeFor` / `buyStructureTier` (one tier per structure per click, `ent.tier`), **Medic Tent** (`medicTentSpec`: beds & rate per tier, `MEDIC_TENT_UPGRADES`), **Howitzer** (`artillerySpec`: damage / reload / dispersion multipliers, `dual` twin-barrel at tier 2; `applyArtilleryTier`, `artilleryMuzzle(bld, barrel)`; `ARTILLERY_UPGRADES`), **Barracks Housing** (`housingPopBonus`, `HOUSING_UPGRADES`) and `hqResupplyRange()` = 4 × Rifleman range (the one number every HQ refill path uses) |
| `src/game/cheats-ui.js` | **Update 10.1** developer Cheat Menu (V11: ALL CHEATS button, `setAllCheats`) (`this.cheats.instantBuild / instantProduction` + the V4 `infiniteResources`; `cheatOn`, `setCheat`, `syncCheatUI`), collapsible UI panels (`UI_PANELS`, `togglePanel`, state in localStorage) and `applyVersionLabels` |
| `src/game/command-queue.js` | **V10** universal Shift command queue: `issueOrders`, `applyOrder` (every order kind → the unit's `state` fields), `advanceOrderQueue`, `purgeOrdersFor` |
| `src/game/combat-control.js` | **V10** magazines & reloading (`weaponReady`, `tryFire`, `spendMagRound`), Auto Pursue, Strict Targeting, `selectCombatTarget` (priority 1-4, cached), turret aiming (`aimAt`, `muzzlePoint`, `TURRET_PIVOTS`), wall line-of-sight (`hasFireLine`) |
| `src/game/engineering.js` | **V10** blueprints: engineer `build` state, `countActiveWorkers`, `constructionRate` (diminishing returns), auto-assign / auto-join, `evictFromFootprint`, refunds |
| `src/game/fortifications.js` | **V10** wall index (`rebuildWallIndex`, `wallTiles`), wall collision, connection masks (`wallMask`), L-shaped `dragBuildPath`, infantry wall occupation (mount / climb / dismount; V11.2: `pickWallAccess` climbs from the soldier's own side), wall-mounted turrets, `onWallDestroyed`; **V11.2 wall tiers** (`wallMaxHp`, `setWallTier`, `upgradeWalls` — `WALL_UPGRADES` in config.js, `ent.tier` 0–3, tier 3 draws `SpriteBank.wall_mask_t3`); **V11.3**: gates share the tier system (`fortUpgradeTable` / `fortMaxHp`, `GATE_UPGRADES`, tier 3 = `bld_gate_*_t3`), paid **repair** (`fortRepairCost`, `repairFortifications`, `FORT_REPAIR`), and the wall-mounted turret geometry (`wallMountPoint` / `turretMountPoint` — render + `muzzlePoint` use the section centre, no orientation offsets) |
| `src/game/flight-model.js` | **V10** fixed-wing flight (`steerPlane`: min speed, orbit, racetrack bombing passes, banking) and helicopter tilt |
| `src/game/food-delivery.js` | **V10** Food Delivery Personnel: delivery zone, collect / deliver jobs (max 5 recipients), claims between runners; **V11.2 strict mechanic zone** (`syncZoneBounds` → `ent._bnd` tile rect honoured by `navPassable`, `clampToZone`, `zoneEntryPoint`, `zoneTaskReachable` with a 20 s unreachable-job memory, `zoneRejectsOrder` gating `applyOrder`) |
| `src/game/session.js` | **V10** `endSession` (Return to Main Menu), endgame Continue / Save / Menu / New Game, `migrateLoadedEntities` (old-save defaults) |
| `src/game/world-map.js` | Standard city generation (V11.1: terrain comes from `L.tiles` when the layout has one), tile queries, starting infestation, districts & reclamation |
| `src/game/nyc-map.js` | **V11.1** `generateNycBlocks` (row-packed buildings per city block, zone kind mix, waterfront warehouses), `validateStandardMap` (runs at generation → `game.mapReport`: road connectivity, no road on water outside a bridge approach, no dead ends except at checkpoints, every bridge continuous to its checkpoint, V11.2: exactly 10 bridges 1 N / 4 W / 5 E with island ends on the deck, structures on dry ground, HQ in the south, every objective reachable), `bridgeRoutes` / `bridgeAtTile` (data for future region modes), **V11.2 bridge construction boundary** (`bridgeBuildLimit` / `bridgeBuildAllowed`: deck tiles from the island end up to the midpoint only, enforced in `canPlaceBuildingAt` for every placement path incl. drags & Instant Build; `bridgeBoundaryLine` + `renderBridgeBoundaries` draw the limit while placing near a bridge), `renderBridges` (rails, piers, suspension towers & cables, checkpoint signs) |
| `src/game/infinite-map.js` | Infinite Map Mode: chunk gen, streaming / LOD rings, infinite nav, fog & sectors |
| `src/game/entities.js` | `createUnit/Vehicle/Building/Hive/Zombie`, abandoned cars, `removeEntityQuiet` |
| `src/game/survivors-mercs.js` | Survivors, shelters, outposts, intel signals, mercenary camps & AI |
| `src/game/input.js` | `bindEvents` (mouse, keyboard, buttons), pause |
| `src/game/commands.js` | Selection, control groups, formations (V11.3: no Column — 'column' maps to 'line'), right-click orders, targeting modes, unload / hold, **V11.3 universal Stop** (`stopUnit`: cancels every cancellable action incl. Rappel All, construction, repairs, supply runs, pickups and the queue; `_autoBlock` keeps idle engineers / mechanics from resuming the very task Stop cancelled until a new order arrives) |
| `src/game/construction-economy.js` | Placement, construction timers (`completeConstruction` = the one place a blueprint finishes), production queues (`spawnQueuedItem`, `flushProductionQueue`), upgrades, `updateBuilding`, population, infinite resources; Instant Build / Instant Production hooks |
| `src/game/friendly-units.js` | `updateFriendlyMobile` (player unit/vehicle AI) and `fireWeapon` |
| `src/game/zombies.js` | Zombie AI, screamers, mutants, `updateHive`; **V11.3 horde response** `onZombieHit` (a shot zombie gets a `threat` hive goal toward the shooter, raises a hive alert there and pulls its dormant pack-mates within `HORDE_AI.packRadius` along; wave members report the hit to their group's `_threat`). Melee zombies never target soldiers on walls or wall-mounted turrets (they claw the wall) |
| `src/game/hive-mind.js` | Alert grid that makes zombies converge as coordinated hordes |
| `src/game/waves.js` | Surge waves, horde formation, wave group marching; **V11.3**: groups under fire (`g._threat`, `HORDE_AI`) retarget onto a reachable attacker, never wait for stragglers indefinitely, re-plan when the anchor makes no progress and fall back to the nearest player structure |
| `src/game/navigation.js` | Nav grid, A*, line-of-sight, stuck recovery; `moveEntityToward` = movement entry point |
| `src/game/movement-physics.js` | Momentum physics (accel / brake / turning), collision, legacy zombie mover |
| `src/game/combat.js` | Projectiles, impacts, cruise missile, damage, death, hostility, target searches, effects; **V11.3**: projectiles carry `sx/sy/shooterId/targetId` (`fireProjectile(..., { origin, targetId })`), `pickDirectHit` (the aimed entity first; a wall shields its mounted turret from stray rounds), `onZombieHit` hooks |
| `src/game/spitter-acid.js` | Spitter arc projectiles, accuracy, poison puddles |
| `src/game/aircraft.js` | Landing / takeoff, rope pickup, rappelling, airbase storage |
| `src/game/supply.js` | Supply vehicles: resupply, HQ refill, transfers; **V11.3 automatic HQ restock** `updateHqAutoResupply` (inside `hqResupplyRange()`, gradual at `HQ_AUTO_REFILL.rate`, paid per item, pauses on shortfall / out of range; `refillSupplyVehicle(sv, quiet, budget)`) |
| `src/game/ammo-fuel-hunger.js` | Ammo use, fuel burn, hunger & starvation |
| `src/game/medical-repair.js` | Mechanics, Medic Tent, medic healing, infection & cures, passenger ejection |
| `src/game/spatial-fog.js` | Spatial grid (`forEachInRadius`, `getEntityById`) and fog of war / enemy memory |
| `src/game/home-save.js` | Home screen tabs, city maps, settings UI, save / load / export / import |
| `src/game/hud.js` | HUD, selection panel, live status, radio messages, win / loss |
| `src/game/command-grid.js` | `updateCommandGrid` — every command button & hotkey per selection type; **V11.3 dynamic layout** (`place(want, slot)` falls through to a free slot, a sixth column past 15 commands, scrolling rows past 18 — buttons never overwrite each other) and the shared slot builders `fortUpgradeSlot` / `fortRepairSlot` / `upgradeSlot` |
| `src/game/render.js` | Main world renderer |
| `src/game/render-entities.js` | Per-entity drawing, health bars, markers; **Update 10.1** animation helpers (`drawInfantry`, `drawZombie`, `drawVehicleMotion`, `drawRotor`, `drawBlueprint`) |
| `src/game/minimap.js` | Minimap (windowed in Infinite mode via `minimapFrame()`) |

Tip: comments tagged `// Update N:` mark which update introduced a piece of logic.

## Features that must keep working (update history)
- **V2–V3:** Survivors (locked shelters, armed outposts, estimated intel signals, escort / Return to HQ, vehicle
  use, abilities), hostile mercenary faction (forts, territories), population balance, cruise missile (freeze bug
  fixed), zombie waves, mutations, infection & Medics (6 treatments), fog of war via information memory (grey
  areas never show live enemies; buildings remembered), rescued survivors become independent units, vehicle
  destruction ejects passengers.
- **V4:** Tougher economy, ∞ resources toggle, construction timers, new vehicles (bomber, rocket truck, flame APC…),
  drivable abandoned civilian cars, Mechanic, medic passive single-target healing, ranged zombies hit aircraft,
  10x zombie population with spatial-grid performance work.
- **V5:** Per-weapon limited ammo, 4 supply vehicles (all ammo/food/fuel, resupply / HQ refill / transfer), hive
  mind, hunger, fuel (aircraft crash), helicopter land / take-off / rappel, Airbase (build + store 3 helis & 3
  planes), save / load (3 slots + autosave + export / import), better sound & effects, home screen (city maps,
  settings, saves).
- **V6:** WASD = camera only (Stop X, Hold H, Unload U…), Spitter arcing acid with misses & poison puddles, rope
  pickup by hovering helicopters, supply vehicles carry troops, Medic Tent, dense horde formation (no wedges),
  A* pathfinding with stuck recovery and vehicle clearance.
- **V7 (file V9):** Momentum movement physics for soldiers, vehicles & aircraft (zombies keep the original mover);
  optional **Infinite Map Mode** with chunk streaming (active 1 / render 2 / load 3 chunk rings, frozen idle
  zombies, low-frequency distant AI, persistent chunk records, saves).
- **V10:** Universal **Shift command queue** (`ent.orders`; automatic combat never touches `ent.state`, so it can't
  clear queues); magazines & **reloading** (`ammo[type]` stays the carried TOTAL, `mag` is the loaded part — never
  duplicate ammo); **Auto Pursue OFF by default** (`autoPursue`); **Strict Targeting** (`strictTargetId`, hotkey V);
  independent **rotating turrets** (`turretAngle`, hull + `veh_*_turret` sprite layers at `TURRET_PIVOTS`, rounds leave
  the muzzle); **engineer construction** (buildings are blueprints until engineers within `BUILD_REACH` build them,
  cooperative with diminishing returns, queued sites built sequentially); supply trucks serve **6 troops + 1 vehicle**
  progressively with reserved stock, carry **75%** cargo, and report "fully stocked" only when every category is at
  max; vehicle HP rebalanced (Humvee 620 …); **planes never hover** (orbit / racetrack passes, banking), helicopters
  yaw smoothly; **walls**: solid collision for everyone (`wallTiles`), H / V / L-shaped drags, connected corner art,
  infantry on top (2 per section, `onWall`, +range/vision, ladder access), wall-mounted turrets, no shooting through
  walls from ground level; **Food Delivery Personnel** (delivery zone, max 5 recipients); **Watchtower** (vision 620, cut to 434 = 70% in Update 10.1);
  **Return to Main Menu** and endgame **Continue / Save / Menu / New Game** (`endShown` flags); saves v1 still load
  (`migrateLoadedEntities`). The command grid is 5x3 (15 slots). Hotkeys added: P pursue, V strict, Z zone, O watchtower.
- **Update 10.1 (graphics, destruction, UI, cheats — still labelled V10):** high-detail sprites for every unit, vehicle,
  aircraft, zombie (3 palette variants, `variant` field) and military building (same sizes / pivots / hitboxes); the
  Missile Silo is drawn as a 4-tube launcher; walking legs, stride bob, recoil & reload animation for infantry,
  shambling / sway / attack lunge (`attackT`) for zombies, rolling tracks & tyres (`_odo`), blurred rotors; blueprints
  render as a ghost that fills in from the ground up with scaffolding. Staged **explosions** scaled to the real blast
  radius (fireball, shock ring, sparks, debris with gravity, smoke, crater) with a particle budget and restrained
  render-only **camera shake**; **distance falloff** (`1 - (d/R)²`, measured to the target's edge, zero outside) for
  artillery, rockets, Hellfires and the cruise missile — every other splash weapon keeps the V5 rule; **knockback**
  on living infantry / zombies (vehicles barely move, never through walls, orders & state untouched). **Corpses** (3
  poses per type, thrown by blasts, gore on severe hits) and **vehicle / aircraft wrecks** (aircraft fall first) replace
  the puddle; they are visuals only (no AI / collision), capped, expire, persist settled in saves. **Missiles** are
  physical bodies with exhaust trails and a launch effect. UI: collapsible panels with arrow buttons (state remembered),
  `DEADZONE COMMAND V10` title from `GAME_VERSION`, and the ∞ RESOURCES button became the **Cheat Menu** (Infinite
  Resources, Instant Build, Instant Troop Production — costs, population & armory rules still apply; cheats save with the
  game and clear on Return to Main Menu). Tests: `tests/fx-cheats.mjs`.
  **Follow-up fixes (same update):** blast throws capped at about one building (`FX.THROW_MAX` 72 px, living units
  slide ≤ ~55 px); Watchtower vision 434; **Infinite Population** cheat (`cheats.infinitePop`, POP shows ∞);
  **Transport Chinook** (`chinook_transport`: 20 seats, ground vehicles drive aboard a LANDED transport and take
  `TRANSPORT_SLOTS[type]` seats — Abrams 10, Humvee 6 …; burns fuel, built at the Airbase slot 10; seat accounting via
  `passengerLoad` / `passengerSlots`, vehicles can only be unloaded on the ground, population counts carried vehicles
  through `popOfPassengers`); mechanics get **SET REPAIR ZONE [Z]** (same zone system as the ration runner —
  `hasZoneDuty`, blue zone, repairs anything inside it and walks back to it); the ration runner serves soldiers on
  walls from the ground tile beside the wall (`fdApproachPoint`); clicking a wall-mounted turret selects the **wall**,
  whose menu offers **SELECT TURRET [T]** (and the turret offers SELECT WALL).
  **Gun recoil (visual only):** every shot stamps `ent.recoilAt` (sim clock) and the renderer slides the gun back and eases it
  forward again (`RECOIL_PROFILES` + `recoilOffset` in `render-entities.js`: fast eased kick, slow smoothstep return, no
  bounce). Vehicle turrets are split into `veh_X_turretBody` + `veh_X_gun` layers (Abrams, Bradley, Humvee, MRAP, Stryker;
  `veh_X_turret` is still the complete sprite) with the gun clipped at the mantlet face; the defence turret, artillery and
  bandit tower barrels are procedural. Flamethrower and rocket pod do not recoil. Orders, aiming and `muzzlePoint` are untouched.

- **V11.3 ("V12 update: tactical controls, horde intelligence, fortification upgrades & logistics fixes"; still displayed as V11):** **Hold-R rotates every shaped command** — SATURATE and RING sheafs turn around their centre (`TAC_ROTATABLE`, aim points only; spacing / spread / validation unchanged), LINE / COLUMN sheafs, the A-10 strip and formations as before. **Column formation removed** (dock button + F3; `setFormation('column')` and old saves → LINE, rotate it with R); the COLUMN fire-mission sheaf stays. **Q only cancels** (never a command hotkey: REFILL → M, Rifle Platoon → F, HQ hotkey dropped; with nothing pending Q does nothing). **Horde response** (`HORDE_AI` in config.js): shot zombies and their pack head for the shooter, wave groups under fire retarget / charge / re-route instead of idling; no stat changes. **Medic Tent** 3 beds at 14 HP/s (`healSlots`, `healTargetIds`), UPGRADE [U] → 5 beds / 18 HP/s → 8 / 24, one tent per patient per frame. **Universal Stop** (`stopUnit`): interrupts Rappel All (deployed stay, rest stay aboard), construction (progress kept), repairs, treatments, supply runs, pickups, item errands, plane store runs, the whole queue; settings kept. **Command grid never overlaps** (dynamic slots, 6th column, scrolling). **Gates** 640 → **3200** base HP + three tiers (6400 / 12800 / 25600, `GATE_UPGRADES`, tier 3 armoured sprites `bld_gate_closed_t3` / `bld_gate_open_t3`, old saves migrate proportionally), walls + gates upgradable together. **Howitzer upgrades** (`ARTILLERY_UPGRADES`): tier 1 +25% damage / −15% reload / 0.7× dispersion; tier 2 the **twin-barrel mount** — barrels fire ALTERNATELY (`bld.barrel`, `recoilAtB[]`, `flashBarrel`, cooldown = fireRate / 2, shells leave `artilleryMuzzle(bld, barrel)`), every range / radio / Hold Fire / friendly-fire rule unchanged. **Barracks Housing** (`BUILDING_DEFS.housing`, hotkey C in the engineer menu, `bld_housing` sprite): +14 Command Pop when finished, upgrades +8 / +10, counted once in `recalcPopulation`. **Paid wall / gate REPAIR [Y]** (`FORT_REPAIR`: Scrap per 1000 missing HP × (1 + tier/2), instant, never above max, never a destroyed section). **Engineer reach** `BUILD_REACH` 26 → **70** (builds across a wall section; movement / collision unchanged). **Wall-mounted turrets** centred on their section (`wallMountPoint`) and no longer hurt by shots at the wall (`pickDirectHit`, projectile `targetId`; blasts still hit both; melee claws the wall). **Heavy ammunition** cargo weights 120mm 4 → 2, rockets 8 → 2.5, missiles 10 → 3.5 (prices unchanged; a stocked truck hands a rocket truck ~65% of its rockets). **HQ resupply radius** = 4 × Rifleman range (740 px, `hqResupplyRange()`, drawn when the HQ or a supply vehicle is selected) and **automatic restock** of supply vehicles inside it (`updateHqAutoResupply`, gradual, paid, pauses when short / out of range). Instant spawns take fixed 24 px lanes (`spawnQueuedItem`). Saves: no new version; `tier` / `barrel` / `healTargetIds` saved with the entity, migrations in `migrateLoadedEntities`. **Follow-up fixes:** Stop holds for zoneless mechanics too (`_autoBlock` covers only the stopped job; lifted by an order, by the job being fixed / gone, or by it leaving the mechanic's reach — automatic repair otherwise unchanged); zombies and wave groups ignore radio fire missions from beyond the battery's automatic range and cruise missiles (`onZombieHit` + `missionId`); automatic HQ restock carries fractions (`_hqOweS` / `_hqOweF`) so it costs the same as a manual refill; duplicate hotkeys in mixed selections get a free letter; engineer reach 70 is general (every structure, with or without walls — owner decision). Tests: `tests/v11-3.mjs`, screenshots `tests/shots-v11-3.mjs`.
- **V11.2 ("V12 fixes" prompt — bridges, rotation, walls, controls, balance; still displayed as V11):** New York layout **`nyc2`** (160x176, island +10 columns, HQ tile 63,157): exactly **10 bridges, 1 N / 4 W / 5 E** (GWB, Riverside Bridge, Lincoln Crossing, Holland Crossing on the Hudson; Hamilton, Willis, Queensboro, Williamsburg, Brooklyn on the east), decks 9–28 tiles (all longer than V11.1), **abandoned cars on the outer deck lanes** (`L.bridgeCars`, placed once by `placeAbandonedVehicles`, saved as entities), **bridge construction boundary** (island end → midpoint only; far half + toll plaza rejected for every structure, wall drags, blueprints and Instant Build; red midpoint line + tinted forbidden half while placing). `nyc` (V11.1) stays registered for its saves. **Flare sprite** (red striped tube, orange cap) distinct from the Radio. **Hold-R rotation** (rotation-controls.js) for the A-10 strip (free heading, same range / damage), Tactical-Map LINE / COLUMN sheafs (`_tacLineAngle`, every aim point still validated, coverage at the centre) and **troop formations** (preview with facing, click / right-click confirms, Shift keeps it; `computeFormationPositions(units, x, y, facing)`); a quick R tap is still the R hotkey. **Q** cancels the active placement / targeting / rotation / preview (else the normal Q hotkey). **Tactical Map** opens framed on the discovered area (`tacFrameDiscovered`; explored chunks only in infinite mode) and pans with **WASD** (`tacKeys`, `tacApplyKeys`; the main camera ignores WASD while it is open). **Edge scrolling removed** (`updateCamera`). **Walls**: base HP 440 → **2200** (×5), three sequential **UPGRADE WALL [U]** tiers doubling max HP each (4400 / 8800 / 17600, `WALL_UPGRADES` costs per section, damage proportion kept, tier 3 = armoured plating sprites for all 16 masks + lone h/v, old saves migrate to tier 0 proportionally; gates unchanged at 640), soldiers climb from their own side (`pickWallAccess`). **Production queue cancel** (`cancelQueuedProduction`, chips in `#queue-list`, exact refund once). **Two starting Humvees** (`createStartVehicle`, standard + infinite). **Collectors ×1.5** (`COLLECTOR_YIELD_MULT`, mechanics stack). **Mechanic repair zone is a hard boundary** (locked once inside: bounded pathfinding, clamp, out-of-zone orders refused incl. queued, unreachable jobs skipped; walks in first after a zone change). **Fog of War cheat** (`cheats.noFog`: display / selection / placement see every generated tile; real fog, intel memory and radio coverage untouched). Saves: no new version; transients skipped. Tests: `tests/v11-2.mjs`, screenshots `tests/shots-v11-2.mjs`.
- **V11 (special items, Radio, Tactical Map, fire support):** universal **special items** — unique records (never two homes), picked up by
  right-click (unit must reach the item, works with Shift queues), **unequipped by default**, EQUIP / UNEQUIP / DROP / STORE IN HQ in the
  selection panel (`#item-inv`), HQ **Special Items Storage** with DEPLOY ITEM (ring of 7 tiles, `targetingMode 'deployitem'`), items dropped
  by destroyed carriers, remembered under fog, never inside footprints; infantry carry 2 size points; vehicles & aircraft hold radios only when a **Combat Mechanic installs** them (order kind `install`, `rec.installed` = always on, crews can only drop / store them). **A-10 Airstrike Flares**: 3 single-use items next to the hive nearest the HQ (`grantAirstrikeFlares`; first generated hive in infinite mode), USE → click → gun run (airstrike.js). **Drag placement** works for every structure (`dragBuildPathSized`, rows spaced by footprint; a drag of one = classic placement). **ALL CHEATS** button in the cheat menu. **Island map** (V11): new standard games are a 128x160 Manhattan-shaped island (`src/data/layouts.js`, `generateIslandBlocks` in world-map.js, minimap letterboxed + cached base layer); old saves stay on the classic 96x96 world. **Fire patterns (sheafs)** on the Tactical Map: CONVERGE / SATURATE (hex-packed: centre + rings, spacing `areaSpread × patternSpacing` so zones overlap — no blind spot) / LINE (across the line of fire) / COLUMN (along it) / RING (encirclement, ring radius = zone radius). Every aim point of a spread pattern scatters within `areaSpread` (`mission.spread`, `missionAimPoint`); **only the centre of the sheaf needs radio coverage** (`missionChecks(…, { coverAt })`). **Embarked troops** keep radios and flares usable from inside transports (`radioOperators()` entries carry x/y + `embarked`; `passengerItemEntries`, `itemUserPos`).
  The **Radio** (5 in HQ storage at the start, also granted to older saves; HQ command DEPLOY ITEM [K]) makes an equipped carrier a radio operator whose observation
  radius is its own `entityVision`. **Coordinates** relative to the starting HQ (`tacOrigin`, 1 unit = 1 tile, +X east, +Y north) and the
  **Tactical Map [Tab]** (`#tacmap-modal`): fire support assets, mission types (SINGLE SALVO, FIRE FOR EFFECT ×6, CRUISE MISSILE), several assets selectable at once (Shift-click / ALL — each valid one gets its own mission), fold-out asset groups & sections, target
  validation (radio coverage + weapon range + readiness, friendly-fire warning), confirmation, mission markers with real impacts. **Artillery
  rebalance:** `autoRange` 420 (visible targets only) is the ONLY artillery range — radio-directed missions reach any observed point
  (`artilleryMaxRange` = Infinity); [F] / [G] / right-click bombardment limited to the auto range; dispersion grows slightly with distance,
  capped at 46 px (damage always at the real impact point); **Hold Fire [H]** per battery (missions still fire);
  automatic shots skip targets whose blast would hit a friendly BUILDING but never protect friendly troops. **Friendly fire** for artillery
  shells and the cruise missile (player + survivor units, vehicles, structures; once per blast, same falloff / knockback). Silo range 4000
  (`BUILDING_DEFS.silo.range`); map-click missile strikes need radio coverage too. Saves: `SAVE_VERSION` 3 (1 and 2 still load). Tests:
  `tests/v11.mjs`, screenshots `tests/shots-v11.mjs`.

## Testing approach
- `npm test` = smoke test (standard + infinite, orders, waves, save / load, no JS errors) + `tests/v10.mjs` + `tests/fx-cheats.mjs`
  (Update 10.1: falloff numbers, knockback incl. walls, corpses / wrecks / caps, missiles, all three cheats alone and
  together, panels, version, old-save defaults, infinite mode). `tests/v10.mjs`
  checks every V10 requirement that can be measured headlessly (reloading, pursue, strict, turrets, queues,
  blueprints & engineers, supply slots / fullness, walls & LOS & occupation & mounted turrets, planes, food delivery,
  watchtower, endgame & menu, old-save migration, infinite mode). When a test creates entities by hand it must call
  `g.buildSpatialGrid()` before any radius query (the game does this every frame), and mark tiles explored before
  placing buildings.
- V11.1 New York map: new tile types `quay` (walkable esplanade between the ring highway and the water), `bridge` (walkable deck over water, `tile_bridge_h/_v`), `mainland` (blocked far shore) and `checkpoint` (blocked map-edge end of every bridge). The starting HQ is at the Battery tip (V11.2 `nyc2`: tile 63,157; the V11.1 `nyc` layout had it at 53,157); the LZ compound is ~20x16 tiles of plaza inside a park ring, so HQ-relative test coordinates within about ±280 px stay on open ground and `hq.x + 900` is already in the East River. `tests/nyc-map.mjs` drives vehicles / infantry / zombies across bridges with `g.moveEntityToward`. V11.2 gotchas: bandit-camp barricades are also `type === 'wall'` (filter by `category === 'building'`); walls must sit on tile CENTRES (`floor(x / 32) * 32 + 16`) for access tiles to line up; the start-up code draws extra random numbers now, so tests that leave a unit wandering before placing something on its tile are RNG-sensitive (pin the unit).
- V11.3 harness gotchas: the HQ **restocks any supply vehicle within 740 px automatically** (paid) — a test that measures a parked truck's stock must park it further away or stub `g.updateHqAutoResupply = () => {}`; melee zombies never pick a wall-mounted turret as a target (nor soldiers on walls); a wall and its mounted turret share the same x / y, so hit-selection tests must pass `targetId`; the Section-3 horde checks create dormant packs with `createZombie(type, x, y, false)` and hit them with a synthetic projectile record (`sx`, `sy`, `shooterId`, `targetId`).
- V11 harness gotchas: `issueRightClickOrder` resolves to the FIRST entity under the cursor, so place test items on clear ground
  (`isSpotClearOfEntities`) and away from parked vehicles; objects created mid-test are only clickable after `g.updateFogOfWar()` (fog memory);
  count howitzer shells by wrapping `g.fireArtilleryRound` rather than counting `g.projectiles` (bandit fights elsewhere also shoot);
  single-unit move orders now snap to passable ground like formation moves (V11); the island LZ compound (~26x23 tiles around the HQ) is kept free of buildings, so HQ-relative test coordinates within ±400 px stay on open ground.
- For deeper checks, drive the game from Playwright: pause it (`game.paused = true`) and step the simulation
  manually (`game.updateSimulation(0.05)` × N) so tests are fast and repeatable; inspect `game.entities`.
- For refactors, prove "no behaviour change" by seeding `Math.random`, stubbing `requestAnimationFrame`,
  `performance.now`, `Date.now` and `AudioContext`, stepping the sim, and comparing `JSON.stringify(game.serializeGame())`
  hashes before vs after (this is how the split from V9 was verified: identical state after 3 simulated minutes).
- Check performance (`ms per updateSimulation`) and play-balance (idle base survival) when changing AI / physics.

## Legacy (DO NOT TOUCH)
- `legacy/DEADZONE_COMMAND_V9.html` is the old single-file version this project was split from. It is an archive only.
- **Never edit, rebuild or delete anything in `legacy/`.** It is not part of the game, the build or the tests.
- **Do not read or search it during updates.** All current code is in `index.html`, `src/` and `scripts/`. Searching the legacy file returns outdated duplicates of every function. Exclude `legacy/` from searches.
- Only open it if the user explicitly asks to compare against the original V9.