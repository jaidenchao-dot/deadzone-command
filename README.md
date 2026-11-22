# DEADZONE COMMAND

A pixel-art zombie RTS that runs in your browser: retake the city from the infected — or explore an endless one.

**Play:** https://jaidenchao-dot.github.io/deadzone-command/

## Run it locally
```
npm run dev      # http://localhost:5173 — auto-reloads when you save a file
npm run build    # single-file game in dist/index.html
npm test         # smoke test + V10 + graphics/effects/cheats suites (one-time: npm install && npx playwright install chromium)
```
You can also just double-click `index.html`.

Every push to `main` publishes the game to GitHub Pages automatically.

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
