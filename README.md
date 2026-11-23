# DEADZONE COMMAND

A pixel-art zombie RTS that runs in your browser: retake the city from the infected — or explore an endless one.

**Play:** https://jaidenchao-dot.github.io/deadzone-command/

## Run it locally
```
npm run dev      # http://localhost:5173 — auto-reloads when you save a file
npm run build    # single-file game in dist/index.html
npm test         # smoke test + V10 + graphics/effects/cheats + V11 suites (one-time: npm install && npx playwright install chromium)
```
You can also just double-click `index.html`.

Every push to `main` publishes the game to GitHub Pages automatically.

## V11 — Radios, Tactical Map & fire support
Your HQ now holds five **Radios** — the first *special items*: unique physical objects that soldiers and ground
vehicles pick up (right-click), carry, **equip**, drop, store back at HQ and recover from the dead. An equipped
radio operator observes everything in its own view range. Open the **Tactical Operations Map [Tab]** — a separate
military planning display with a coordinate grid whose origin (0,0) is your HQ, NATO-style symbols, detected
enemies only, radio coverage overlays and the fire support assets — select a Howitzer or Missile Silo, pick a
mission type, click coordinates inside radio coverage and confirm. Artillery only fires on its own within 13 tiles
(**Hold Fire [H]** stops that); radio-directed missions reach any observed point and scatter a little more the further they shoot, and its shells — like cruise missiles — now hit
your own troops and buildings too. Automatic artillery refuses shots that would blast a friendly building, but it
never holds back for friendly troops. Vehicles and aircraft get radios only from a Combat Mechanic (INSTALL RADIO). Three single-use **A-10 Airstrike Flares** lie next to the hive nearest your LZ: a soldier carries one and calls a GAU-8 gun run. Every structure can now be click-dragged into a row, and the cheat menu has an ALL CHEATS button. New campaigns play on a larger **Manhattan-shaped island** (old saves keep their classic square city), the Tactical Map offers **CONVERGE / SATURATE / LINE / COLUMN / RING** fire patterns for several guns on one target (only the centre of the sheaf needs a radio observer), and troops riding in transports keep their radios and flares usable.

## V10 highlights
Hold **Shift** to queue any order. **Auto Pursue [P]** is off by default (units hold position and shoot what is in
range). **Strict Target [V]** locks a unit on one enemy. Weapons reload from magazines; tank turrets and roof guns
rotate on their own. Buildings are blueprints that Combat Engineers must walk to and build. Walls drag in any
direction, connect with corners, block everyone, can be manned by infantry and carry turrets. New: **Watchtower**,
**Food Delivery Personnel** (delivery zone), 75% supply trucks that serve 6 troops + 1 vehicle at a time, planes
that circle instead of hovering, **Return to Main Menu** and endgame Continue / Save / Menu / New Game.

## Graphics, destruction & cheats update (still V10)
Every unit, vehicle, aircraft, zombie and building got a high-detail sprite pass (zombies in three variants), walking,
reload, recoil, track and rotor animation. Explosions are staged fireballs with smoke, debris and craters, scaled to the
weapon; artillery and missile damage now falls off with distance; blasts shove infantry and zombies. The dead leave
bodies, destroyed vehicles leave wrecks, shot-down aircraft fall out of the sky. Missiles are real projectiles with
exhaust trails, launched from a proper 4-tube launcher. UI panels collapse with small arrows, and the ∞ RESOURCES button
became a **Cheat Menu**: Infinite Resources, Instant Build, Instant Troop Production and Infinite Population.
Also new: the **Transport Chinook** (20 seats, carries ground vehicles — an Abrams takes 10 seats; it burns fuel),
**repair zones** for mechanics (SET ZONE, like the ration runner), rations delivered to troops on walls, and
clicking a wall-mounted turret selects the wall (its menu offers SELECT TURRET).

See `CLAUDE.md` for how the code is organised.
