# DEADZONE COMMAND

A pixel-art zombie RTS that runs in your browser: retake the city from the infected — or explore an endless one.

**Play:** https://jaidenchao-dot.github.io/deadzone-command/

## Run it locally
```
npm run dev      # http://localhost:5173 — auto-reloads when you save a file
npm run build    # single-file game in dist/index.html
npm test         # smoke test + V10 verification suite (one-time: npm install && npx playwright install chromium)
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

See `CLAUDE.md` for how the code is organised.
