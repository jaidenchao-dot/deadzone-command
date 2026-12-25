'use strict';
// Random events (owner checklist "Random events mechanic"; still V15, code tagged `// Random events`)
// ---------------------------------------------------------------------------------------------------------------
// A director rolls an event now and then. Every event has a HAZARD LEVEL I – V; a level can only be rolled once the
// player's PLAY TIME (the Statistics screen's real "Time Played", `stats.time`) has reached RANDOM_EVENTS.levelHours,
// so the easy events appear fairly early and the dangerous ones only late in a game. One event runs at a time.
//   I   CARGO CRASH     (designed here: the owner left level I open) a cargo helicopter comes down in the city: a
//                       wreck, Scrap / Oil salvage — and the crash draws the infected around it to the site
//   II  LARGE HORDE     about five hordes in one; they muster at a hive as ONE mass, then split into 3–4 fronts that
//                       swing out to flank points around the base (`g.via`) and hit it from several sides at once
//   III TRAIN ROBBERY   mercenaries stop a loaded train on a long run far from the player's buildings / troops, damage
//                       it (never wreck it), load its Scrap & Oil into their getaway truck and drive off to the nearest
//                       mercenary camp (or out of sight). Destroying the truck spills the cargo as salvage; loot that
//                       reached a camp is added to that camp's stockpile (its stronghold's cache). The train cannot
//                       move again until every car is repaired to full HP (`t.robbed`).
//   IV  FOGGY WEATHER   fog over the whole map: the player's sight AND weapon range are cut by 50 / 60 / 70 % depending
//                       on its severity (`fogRangeMult`, read by entityVision / effectiveRange / turrets / Humvee
//                       windows / HAVOC slots / secondary weapons) for the whole duration
//   V   BLOODMOON       hordes appear around the base on every side that has open ground and keep coming in pulses for
//                       the whole night; they march straight in without waiting for stragglers (`g.relentless`)
// Events are announced with an envelope at the bottom right (notifications.js, topic 'event' — owner checklist
// "Important notifications feature") and keep a status line at the top centre (#imp-notes, `notifyImportant`): the
// hazard level, title and time left while the event runs; clicking it unfolds the card and centres the camera on
// the event. Other systems may use notifyImportant for anything else that must not be missed.
// State: `this.randomEvents = { v, nextAt, seq, active: { id, key, level, at, until, data } | null, last }` and the
// notes `this.impNotes` are saved (plain data); DOM handles / textures are transient.

const EVENT_ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
const EVENT_COLOR = ['', '#7ee787', '#f2cc60', '#ffa657', '#ff7b72', '#ff3b5c'];

const RANDOM_EVENTS = {
    firstRoll: 240,        // game seconds after the start (or after loading an older save) before the director rolls
    gap: [420, 720],       // game seconds between the end of one event and the next roll
    retry: 75,             // nothing could start: roll again after this
    // hours of play time (stats.time) from which each hazard level can appear
    levelHours: [0, 5 / 60, 12 / 60, 25 / 60, 40 / 60, 60 / 60],
    // pick weight of an unlocked event = base × (1 + growth × hours past its unlock), at most weightMax
    weight: [0, 1.0, 1.0, 0.9, 0.85, 0.7], growth: 0.9, weightMax: 2.2,
    noteOpen: 12,          // s an event card stays expanded
    noteEnded: 8           // s a finished event's line stays (with its outcome)
};
const RANDOM_EVENT_DEFS = {
    cargo_crash:   { level: 1, name: 'CARGO CRASH' },
    large_horde:   { level: 2, name: 'LARGE HORDE' },
    tunnel_assault: { level: 2, name: 'TUNNEL ASSAULT' },
    train_robbery: { level: 3, name: 'TRAIN ROBBERY' },
    emp:           { level: 3, name: 'EMP BURST' },
    fog:           { level: 4, name: 'FOGGY WEATHER' },
    bloodmoon:     { level: 5, name: 'BLOODMOON' }
};
const RANDOM_EVENT_ORDER = ['cargo_crash', 'large_horde', 'tunnel_assault', 'train_robbery', 'emp', 'fog', 'bloodmoon'];

// owner request (V15 balance — "the cargo crash gives too little reward, up the reward a lot"): ~5x (was 220–420 Scrap / 80–180 Oil)
const CARGO_CRASH = { dist: [700, 1500], scrap: [1200, 2000], fuel: [450, 800], pack: [8, 14], packDist: [240, 420], alert: 4, dur: 180, smokeEvery: 0.7 };
const LARGE_HORDE = { mult: 5, cap: 480, fourthAt: 200, viaR: [760, 640, 900, 1040], viaReach: 140, maxHold: 90, maxT: 540, hiveMin: 1200 };
const TRAIN_ROBBERY = {
    minScrap: 300, minFuel: 100,   // "a decent amount of scrap and oil on board"
    minRemain: 1280,               // px of route still ahead (40 tiles): only a train on its way to a far destination
    minV: 40,                      // px/s: a train that is running
    buildingGap: 900, troopGap: 750,   // px from every player structure / unit (outside the player's reach)
    raiders: [4, 6], types: ['raider', 'gunner', 'raider', 'marksman', 'raider', 'gunner'],
    dmg: [0.25, 0.4], minHp: 0.35, // every car loses 25–40 % of its max HP, never below 35 % (damaged, never wrecked)
    stopMax: 9, lootTime: 10,      // s: braking, then loading the cargo into the truck
    escapeDist: [2400, 2000, 2800, 1600], campReach: 5200, arrive: 90,
    selfDefence: 230, follow: 120, maxT: 480
};
const FOG_WEATHER = {
    tiers: [{ name: 'THICK FOG', red: 0.5 }, { name: 'DENSE FOG', red: 0.6 }, { name: 'BLINDING FOG', red: 0.7 }],   // minimum 50 %, worse with severity
    dur: [150, 240], fade: 5
};
const BLOODMOON = { dur: 240, pulseEvery: 48, fronts: 6, ringR: [1300, 1100, 1550, 900, 1800], perPulse: 1.25, maxAlive: 420, minFront: 10, fade: 6 };

// owner request: "a new random event difficulty II where multiple burrowing zombies dig into the players base … spawn them
// in their digging process and have them emerge in the players walls … the amount depends on how far the player is"
const TUNNEL_ASSAULT = {
    base: 3, perMin: 1 / 7, min: 3, max: 24,   // Burrowers = base + game minutes / 7
    minBuildings: 3, baseR: 1100,              // structures (no walls / track) that make a base; exits only around those near the HQ
    ring: [26, 100], apart: 60,                // px from the building's edge / between two exits
    lead: [60, 400],                           // px of tunnel still to dig when the event starts: 1–7 s, then the 3.2 s tremor
    maxT: 240
};
// owner request: "a new random event difficulty III where an emp burst causes half of the players turrets/artillery to be
// disabled for a set amount of time"
const EMP_BURST = { dur: 60, share: 0.5, min: 2 };

defineGameMethods({
    // ================================================================== state ===================================
    resetRandomEvents() {
        this.randomEvents = { v: 1, nextAt: RANDOM_EVENTS.firstRoll, seq: 0, active: null, last: null };
        this.impNotes = [];
        this._impSig = null;
        this.refreshImportantNotes(true);
    },
    randomEventsAfterLoad(noDirector = false, noNotes = false) {
        if (noDirector) this.randomEvents = null;   // (the restore keeps fields a save does not have: never inherit another game's)
        if (noNotes) this.impNotes = [];
        const R = this.randomEvents;
        if (!R || typeof R !== 'object' || typeof R.nextAt !== 'number') {   // an older save: the director starts now
            this.randomEvents = { v: 1, nextAt: (this.elapsedTime || 0) + RANDOM_EVENTS.firstRoll, seq: 0, active: null, last: null };
        } else if (R.active && !RANDOM_EVENT_DEFS[R.active.key]) R.active = null;
        if (!Array.isArray(this.impNotes)) this.impNotes = [];
        const act = this.randomEvents.active;
        for (const n of this.impNotes) if (n.key && n.key.startsWith('ev') && n.ended === null && (!act || n.key !== 'ev' + act.id)) { n.ended = this.elapsedTime || 0; n.outcome = 'OVER.'; n.until = null; n.openUntil = n.ended + RANDOM_EVENTS.noteEnded; }
        this._impSig = null;
        this.refreshImportantNotes(true);
    },
    playHours() { return ((this.stats && this.stats.time) || 0) / 3600; },
    activeEvent(key) { const a = this.randomEvents && this.randomEvents.active; return a && (!key || a.key === key) ? a : null; },
    eventGrid(x, y) { return this.formatGrid(x, y); },

    // ================================================================== director ================================
    updateRandomEvents(dt) {
        if (!this.randomEvents) this.randomEventsAfterLoad();
        const R = this.randomEvents;
        const ev = R.active;
        if (ev) {
            const fn = this['evTick_' + ev.key];
            if (fn) fn.call(this, ev, dt);
            return;
        }
        if (this.elapsedTime < R.nextAt) return;
        const key = this.rollRandomEvent();
        if (!key || !this.startRandomEvent(key)) R.nextAt = this.elapsedTime + RANDOM_EVENTS.retry;
    },
    // which events may appear now (play time) and can actually happen (a hive, a loaded train …)
    eligibleRandomEvents(forced = false) {
        const h = this.playHours();
        return RANDOM_EVENT_ORDER.filter(k => (forced || h >= RANDOM_EVENTS.levelHours[RANDOM_EVENT_DEFS[k].level]) && this['evElig_' + k].call(this, forced));
    },
    rollRandomEvent() {
        const h = this.playHours();
        let keys = this.eligibleRandomEvents(false);
        if (keys.length > 1 && this.randomEvents.last) keys = keys.filter(k => k !== this.randomEvents.last);   // never the same twice in a row
        if (!keys.length) return null;
        const w = keys.map(k => {
            const lv = RANDOM_EVENT_DEFS[k].level;
            return RANDOM_EVENTS.weight[lv] * Math.min(RANDOM_EVENTS.weightMax, 1 + RANDOM_EVENTS.growth * Math.max(0, h - RANDOM_EVENTS.levelHours[lv]));
        });
        let roll = Math.random() * w.reduce((a, b) => a + b, 0);
        for (let i = 0; i < keys.length; i++) { roll -= w[i]; if (roll <= 0) return keys[i]; }
        return keys[keys.length - 1];
    },
    startRandomEvent(key, forced = false) {
        const def = RANDOM_EVENT_DEFS[key];
        if (!def || this.randomEvents.active) return false;
        const ev = { id: ++this.randomEvents.seq, key, level: def.level, at: this.elapsedTime, until: null, data: {} };
        if (!this['evStart_' + key].call(this, ev, forced)) return false;
        this.randomEvents.active = ev;
        this.randomEvents.last = key;
        this.statAdd('events', 1);
        return true;
    },
    // the event is over: the next roll comes after a pause; `outcome` = the closing line of its notification
    endRandomEvent(ev, outcome) {
        const R = this.randomEvents;
        if (!R || R.active !== ev) return;
        R.active = null;
        R.nextAt = this.elapsedTime + RANDOM_EVENTS.gap[0] + Math.random() * (RANDOM_EVENTS.gap[1] - RANDOM_EVENTS.gap[0]);
        this.endImportantNote('ev' + ev.id, outcome);
    },
    // developer cheat menu: start one now (play time ignored; the event's own requirements relaxed where possible)
    forceRandomEvent(key) {
        if (!this.running) return;
        if (this.randomEvents.active) { this.showRadio('⚠ AN EVENT IS ALREADY RUNNING — END IT FIRST.'); return; }
        if (!this['evElig_' + key].call(this, true) || !this.startRandomEvent(key, true)) {
            this.showRadio(key === 'train_robbery' ? '⚠ TRAIN ROBBERY NEEDS A RUNNING TRAIN WITH A RESOURCE CAR.' : '⚠ THAT EVENT CANNOT HAPPEN RIGHT NOW.');
        }
    },
    forceEndRandomEvent() {
        const ev = this.randomEvents && this.randomEvents.active;
        if (!ev) return;
        if (ev.key === 'train_robbery') this.robberyVanish(ev, true);
        if (ev.key === 'tunnel_assault') this.burrows = this.burrows.filter(b => b.z.evId !== ev.id);
        if (ev.key === 'emp') this.empRestore(ev);
        this.endRandomEvent(ev, 'ENDED (CHEAT MENU).');
    },

    // ================================================================== shared helpers ==========================
    // the budget of one ordinary surge at wave w (same formula as triggerZombieSurge)
    evWaveBudget(w) { return this.surgeBudget(w); },   // owner request (bigger hordes): one formula, waves.js
    evTheme(w) {
        const pool = WAVE_TYPES.filter(t => t.minWave <= w && !t.subways);
        return pool[Math.floor(Math.random() * pool.length)] || WAVE_TYPES[0];
    },
    evNyHives() { return this.entities.filter(e => e.category === 'hive' && !e.njHive && !e._removed); },
    // an open, walkable ground point near (x, y): { x, y, reg } (reg = the infected's ground region) or null
    evGroundPoint(x, y, ring = 3) {
        if (x < 0 || y < 0 || x >= MAP_WIDTH || y >= MAP_HEIGHT) return null;
        const t = this.findOpenTileNear(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE), ring);
        if (!t || !this.isSpawnableTile(t.c, t.r)) return null;
        const i = t.r * MAP_COLS + t.c;
        if (this.navBlocked && this.navBlocked[i] !== 0) return null;
        const px = t.c * TILE_SIZE + 16, py = t.r * TILE_SIZE + 16;
        if (this.inNjSector && this.inNjSector(px, py)) return null;   // New York only (the island is its own world)
        const reg = this.zombieRegions();
        return { x: px, y: py, reg: reg ? reg[i] : 0 };
    },
    // first valid point along a bearing, trying the distances in order
    evPointOnBearing(cx, cy, ang, radii) {
        for (const r of radii) {
            const p = this.evGroundPoint(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
            if (p) return p;
        }
        return null;
    },
    evMainRegion(pts) {
        const n = new Map();
        for (const p of pts) n.set(p.reg, (n.get(p.reg) || 0) + 1);
        let best = 0, bn = -1;
        for (const [k, v] of n) if (k > 0 && v > bn) { bn = v; best = k; }
        return best;
    },
    // the player's structure nearest a point (walls, gates, track and ruins excluded unless nothing else exists)
    evNearestStructure(x, y) {
        let best = null, bd = Infinity, any = null, ad = Infinity;
        for (const e of this.entities) {
            if (e.faction !== 'player' || e.category !== 'building' || e.railFlat || e.ruined || e._removed) continue;
            const d = Math.hypot(e.x - x, e.y - y);
            if (d < ad) { ad = d; any = e; }
            if (e.type === 'wall' || e.type === 'gate') continue;
            if (d < bd) { bd = d; best = e; }
        }
        return best || any || this.getHqOrAnyPlayer();
    },
    evBase() { return this.resHq() || this.getHqOrAnyPlayer(); },

    // ================================================================== I: CARGO CRASH ==========================
    evElig_cargo_crash() { return !!this.evBase(); },
    evStart_cargo_crash(ev) {
        const hq = this.evBase();
        if (!hq) return false;
        let p = null;
        for (let k = 0; k < 24 && !p; k++) {
            const d = CARGO_CRASH.dist[0] + Math.random() * (CARGO_CRASH.dist[1] - CARGO_CRASH.dist[0]);
            const a = Math.random() * 6.283;   // one bearing (two separate angles put the site off the ring)
            const q = this.evGroundPoint(hq.x + Math.cos(a) * d, hq.y + Math.sin(a) * d, 4);
            if (q && (k > 12 || !this.isWorldPointVisible(q.x, q.y, true))) p = q;   // out of sight if possible
        }
        if (!p) return false;
        const lerp = (a) => Math.round(a[0] + Math.random() * (a[1] - a[0]));
        const s = lerp(CARGO_CRASH.scrap), f = lerp(CARGO_CRASH.fuel);
        const drops = [];
        const d1 = this.spawnResDrop(p.x + 18, p.y + 10, Math.round(s * 0.6), Math.round(f * 0.6));
        const d2 = this.spawnResDrop(p.x - 26, p.y - 18, s - Math.round(s * 0.6), f - Math.round(f * 0.6));
        for (const d of [d1, d2]) if (d && !drops.includes(d.id)) drops.push(d.id);
        // the helicopter falls out of the sky onto the spot (render-only wreck, aircraft fall first — fx.js)
        const h = Math.random() * 6.283;
        this.spawnWreck({ type: 'chinook', x: p.x - Math.cos(h) * 60, y: p.y - Math.sin(h) * 60, angle: h, isAir: true, landed: false, altitude: 1, vx: Math.cos(h) * 70, vy: Math.sin(h) * 70, speed: 160 });
        sfx.playCrash();
        // the noise: the hive mind converges on the site, and a pack already roaming nearby heads straight there
        this.raiseAlert(p.x, p.y, CARGO_CRASH.alert);
        const n = lerp(CARGO_CRASH.pack);
        const w = this.surgeWave || 1;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * 6.283, dd = CARGO_CRASH.packDist[0] + Math.random() * (CARGO_CRASH.packDist[1] - CARGO_CRASH.packDist[0]);
            const q = this.evGroundPoint(p.x + Math.cos(a) * dd, p.y + Math.sin(a) * dd, 2);
            if (!q || q.reg !== p.reg) continue;
            const type = Math.random() < (w >= 5 ? 0.35 : 0.2) ? 'runner' : 'walker';
            const z = this.createZombie(type, q.x, q.y);
            z.hiveGoal = { x: p.x, y: p.y }; z.hiveGoalTime = 60;
        }
        ev.until = this.elapsedTime + CARGO_CRASH.dur;
        Object.assign(ev.data, { x: p.x, y: p.y, drops, smokeT: 0 });
        this.notifyImportant({ key: 'ev' + ev.id, level: 1, title: 'CARGO CRASH', x: p.x, y: p.y, until: ev.until,
            text: `A cargo helicopter went down at ${this.eventGrid(p.x, p.y)}. Its Scrap & Oil can be salvaged with a Resource Mode truck, but the crash is drawing the infected to the site.` });
        return true;
    },
    evTick_cargo_crash(ev, dt) {
        const D = ev.data;
        D.smokeT -= dt;
        if (D.smokeT <= 0) { D.smokeT = CARGO_CRASH.smokeEvery; this.spawnSmoke(D.x + (Math.random() - 0.5) * 20, D.y + (Math.random() - 0.5) * 14, 1, 1.3); }
        const left = (D.drops || []).filter(id => { const e = this.getEntityById(id); return e && !e._removed; }).length;
        if (!left) return this.endRandomEvent(ev, 'SALVAGE RECOVERED.');
        if (this.elapsedTime >= ev.until) this.endRandomEvent(ev, 'THE SITE HAS GONE QUIET — ANY SALVAGE LEFT IS STILL THERE.');
    },

    // ================================================================== II: LARGE HORDE =========================
    evElig_large_horde() { return !!this.evBase() && this.evNyHives().length > 0; },
    evStart_large_horde(ev) {
        const T = this.evBase();
        const hives = this.evNyHives();
        if (!T || !hives.length) return false;
        const far = hives.filter(h => Math.hypot(h.x - T.x, h.y - T.y) >= LARGE_HORDE.hiveMin);
        const pool = far.length ? far : hives;
        const src = pool[Math.floor(Math.random() * pool.length)];
        const w = this.surgeWave || 1;
        const groupsN = Math.max(1, Math.min(4, hives.length, 1 + Math.floor((w - 1) / 3)));
        const budget = Math.min(LARGE_HORDE.cap * this.surgeDensityScale(), Math.round(this.evWaveBudget(w) / groupsN * LARGE_HORDE.mult));   // owner request (bigger hordes): the cap grows with the density above 10x
        const fronts = budget >= LARGE_HORDE.fourthAt ? 4 : 3;
        const th0 = Math.atan2(src.y - T.y, src.x - T.x);
        const offs = fronts === 4 ? [0, 1.2, -1.2, Math.random() < 0.5 ? 2.2 : -2.2] : [0, 1.2, -1.2];
        // one muster point for the whole mass: they gather as ONE horde, then split
        const heading = Math.atan2(T.y - src.y, T.x - src.x);
        const rallyX = src.x + Math.cos(heading) * (src.radius + 70), rallyY = src.y + Math.sin(heading) * (src.radius + 70);
        const rally = this.evGroundPoint(rallyX, rallyY, 4);
        const groups = [];
        for (const off of offs) {
            // every front marches to a staging point around the base (its side), holds there until all are in position,
            // then they attack together
            let via = this.evPointOnBearing(T.x, T.y, th0 + off, LARGE_HORDE.viaR);
            if (via && rally && via.reg !== rally.reg) via = null;
            if (off !== 0 && !via) continue;   // no ground on that side: this front joins the others
            const tgt = via ? this.evNearestStructure(via.x, via.y) : T;
            const theme = this.evTheme(w);
            const types = this.composeWave(theme, Math.max(4, budget / fronts), w);
            if (!types.length) continue;
            const g = this.createWaveGroup(theme, { x: src.x, y: src.y, r: src.radius, hiveId: src.id, label: src.name }, types, tgt, w);
            g.anchorX = rallyX; g.anchorY = rallyY; g.heading = heading;
            g.name = 'LARGE HORDE'; g.event = ev.id;
            if (via) { g.via = { x: via.x, y: via.y }; g.syncHold = true; }
            groups.push(g);
        }
        if (!groups.length) return false;
        const total = groups.reduce((s, g) => s + g.queue.length, 0);
        ev.until = null;
        Object.assign(ev.data, { x: src.x, y: src.y, fronts: groups.length, total });
        sfx.playZombieGroan();
        this.notifyImportant({ key: 'ev' + ev.id, level: 2, title: 'LARGE HORDE', x: src.x, y: src.y,
            text: `About ${total} infected — five hordes in one — are gathering at ${src.name || 'a hive'} ${this.eventGrid(src.x, src.y)}. They will split up and attack the base from ${groups.length} sides at once.` });
        return true;
    },
    // a front waiting at its staging point: true (for all of them at once) when every front of the event is in position
    // or gone, or the first one has waited LARGE_HORDE.maxHold seconds
    // (owner request, bigger hordes: the fronts of an ordinary surge use it too — they share `sync` instead of `event`)
    evReleaseHold(g) {
        const key = g.event ?? g.sync;
        const all = this.waveGroups.filter(x => (x.event ?? x.sync) === key);
        const ready = all.every(x => x.hold || x.phase === 'assault' || (x.phase === 'march' && !x.via && !x.syncHold) || (x.members === 0 && x.queue.length === 0));
        const waited = Math.max(0, ...all.filter(x => x.hold).map(x => this.elapsedTime - (x.holdAt || 0)));
        if (!ready && waited < (g.maxHold || LARGE_HORDE.maxHold)) return false;
        for (const x of all) { x.hold = false; x.syncHold = false; x.released = this.elapsedTime; }
        return true;
    },
    evTick_large_horde(ev) {
        const live = this.waveGroups.filter(g => g.event === ev.id);
        if (!live.length) return this.endRandomEvent(ev, 'THE LARGE HORDE HAS BEEN DESTROYED.');
        if (this.elapsedTime - ev.at > LARGE_HORDE.maxT) this.endRandomEvent(ev, 'THE LARGE HORDE HAS BROKEN UP — ITS REMNANTS ARE STILL OUT THERE.');
    },

    // ================================================================== III: TRAIN ROBBERY ======================
    robberyWatched(x, y) {
        for (const e of this.entities) {
            if (e.faction !== 'player' || e._removed) continue;
            const d = Math.hypot(e.x - x, e.y - y);
            if (e.category === 'building' && !e.railFlat && !e.ruined && d < TRAIN_ROBBERY.buildingGap) return true;
            if ((e.category === 'unit' || e.category === 'vehicle') && d < TRAIN_ROBBERY.troopGap) return true;
        }
        return false;
    },
    robberyCargo(t) {
        let s = 0, f = 0, n = 0;
        for (const c of this.railCars(t)) if (c.type === 'car_res' && !c.wrecked && c.res) { s += c.res.scrap || 0; f += c.res.fuel || 0; n++; }
        return { s, f, n };
    },
    // free ground beside the train (never on track): the truck's spot first
    robberySpots(car, n) {
        const idx = this.railIndex();
        const c0 = Math.floor(car.x / TILE_SIZE), r0 = Math.floor(car.y / TILE_SIZE);
        const out = [];
        for (let ring = 2; ring <= 6 && out.length < n; ring++) {
            for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
                if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
                const c = c0 + dc, r = r0 + dr;
                if (!this.isTileOpen(c, r) || idx.tiles.has(railKey(c, r))) continue;
                if (this.navBlocked && this.navBlocked[r * MAP_COLS + c] !== 0) continue;
                out.push({ x: c * TILE_SIZE + 16, y: r * TILE_SIZE + 16 });
            }
        }
        out.sort((a, b) => Math.hypot(a.x - car.x, a.y - car.y) - Math.hypot(b.x - car.x, b.y - car.y));
        return out.slice(0, n);
    },
    robberyCandidate(forced) {
        let best = null, bestV = -1;
        for (const t of this.trains || []) {
            if (!t.valid || t.paused || t.dwell || t.robbed || (t.mode !== 'auto' && t.mode !== 'goto')) continue;
            if (t.v < (forced ? 4 : TRAIN_ROBBERY.minV)) continue;
            const remain = t.steps.length * 32 - t.pos;
            if (!forced && remain < TRAIN_ROBBERY.minRemain) continue;
            const cargo = this.robberyCargo(t);
            if (!cargo.n || (!forced && (cargo.s < TRAIN_ROBBERY.minScrap || cargo.f < TRAIN_ROBBERY.minFuel))) continue;
            const cars = this.railCars(t);
            const mid = cars[Math.floor(cars.length / 2)];
            if (!mid || (!forced && this.robberyWatched(mid.x, mid.y))) continue;
            if (this.robberySpots(mid, 2).length < 2) continue;
            const v = cargo.s + cargo.f;
            if (v > bestV) { bestV = v; best = t; }
        }
        return best;
    },
    evElig_train_robbery(forced) { return !!this.robberyCandidate(forced); },
    evStart_train_robbery(ev, forced) {
        const t = this.robberyCandidate(forced);
        if (!t) return false;
        const cars = this.railCars(t);
        const mid = cars[Math.floor(cars.length / 2)];
        const n = TRAIN_ROBBERY.raiders[0] + Math.floor(Math.random() * (TRAIN_ROBBERY.raiders[1] - TRAIN_ROBBERY.raiders[0] + 1));
        const spots = this.robberySpots(mid, n + 1);
        if (!spots.length) return false;
        const truck = this.createMercVehicle('supplytruck', spots[0].x, spots[0].y, null);
        Object.assign(truck, { robbery: ev.id, name: 'Mercenary Getaway Truck', weapon: null, range: 0, damage: 0, aggro: 0, ammo: 0, ammoMax: 0, res: { scrap: 0, fuel: 0 } });
        truck.angle = Math.atan2(mid.y - truck.y, mid.x - truck.x);
        const ids = [];
        for (let i = 0; i < n; i++) {
            const sp = spots[1 + (i % Math.max(1, spots.length - 1))] || spots[0];
            const m = this.createMerc(TRAIN_ROBBERY.types[i % TRAIN_ROBBERY.types.length], sp.x + (Math.random() - 0.5) * 10, sp.y + (Math.random() - 0.5) * 10, null);
            m.robbery = ev.id;
            const car = cars[i % cars.length];
            m.postX = car.x + (m.x - car.x) * 0.5; m.postY = car.y + (m.y - car.y) * 0.5;   // they close in on the cars
            ids.push(m.id);
        }
        t.robbed = { ev: ev.id, at: this.elapsedTime };
        t.status = 'UNDER ATTACK — MERCENARIES ARE STOPPING THE TRAIN';
        ev.until = null;
        Object.assign(ev.data, { trainId: t.id, name: t.name, phase: 'stop', t0: this.elapsedTime, truckId: truck.id, ids, x: mid.x, y: mid.y, cars: [], lootT: 0, esc: null, escN: 0, campId: null, stolen: { s: 0, f: 0 } });
        const cargo = this.robberyCargo(t);
        sfx.playRadioAck('alert');
        this.notifyImportant({ key: 'ev' + ev.id, level: 3, title: 'TRAIN ROBBERY', x: mid.x, y: mid.y, follow: truck.id,
            text: `Mercenaries are stopping ${t.name.toUpperCase()} at ${this.eventGrid(mid.x, mid.y)} to steal its ${Math.floor(cargo.s)} Scrap & ${Math.floor(cargo.f)} Oil. Destroy their getaway truck to get the cargo back. The train must be fully repaired before it can move again.` });
        return true;
    },
    robberyEvent(id) { const a = this.activeEvent('train_robbery'); return a && a.id === id ? a : null; },
    evTick_train_robbery(ev, dt) {
        const D = ev.data;
        const t = this.railTrain(D.trainId);
        const truck = D.truckId ? this.getEntityById(D.truckId) : null;
        if (truck && !truck._removed) { D.x = truck.x; D.y = truck.y; }
        if (D.phase === 'stop') {
            if (!t || !truck) return this.robberyAbort(ev, t);
            if (t.v < 1 || this.elapsedTime - D.t0 > TRAIN_ROBBERY.stopMax) {
                D.phase = 'loot'; D.lootT = 0;
                this.robberyDamageTrain(t);
                D.cars = this.railCars(t).filter(c => c.type === 'car_res' && !c.wrecked && c.res).map(c => ({ id: c.id, s0: c.res.scrap || 0, f0: c.res.fuel || 0 }));
                this.updateImportantNote('ev' + ev.id, { sub: 'LOADING THE CARGO' });
            }
            return;
        }
        if (D.phase === 'loot') {
            if (!t || !truck) return this.robberyAbort(ev, t);
            D.lootT += dt;
            const k = Math.min(dt, Math.max(0, TRAIN_ROBBERY.lootTime - (D.lootT - dt))) / TRAIN_ROBBERY.lootTime;
            for (const rec of D.cars) {
                const car = this.getEntityById(rec.id);
                if (!car || car.wrecked || !car.res) continue;
                const s = Math.min(car.res.scrap || 0, rec.s0 * k), f = Math.min(car.res.fuel || 0, rec.f0 * k);
                car.res.scrap -= s; car.res.fuel -= f;
                truck.res.scrap += s; truck.res.fuel += f;
            }
            this.resBump();
            if (D.lootT >= TRAIN_ROBBERY.lootTime) {
                for (const rec of D.cars) {   // round-off: what is left of the planned load goes too
                    const car = this.getEntityById(rec.id);
                    if (car && !car.wrecked && car.res && car.res.scrap < 0.5 && car.res.fuel < 0.5) { truck.res.scrap += car.res.scrap; truck.res.fuel += car.res.fuel; car.res.scrap = 0; car.res.fuel = 0; }
                }
                D.stolen = { s: truck.res.scrap, f: truck.res.fuel };
                D.phase = 'escape';
                D.esc = this.robberyEscapePoint(ev, truck);
                if (t) t.status = '';
                this.updateImportantNote('ev' + ev.id, { sub: `GETAWAY TRUCK LEAVING WITH ${Math.floor(D.stolen.s)} SCRAP · ${Math.floor(D.stolen.f)} OIL` });
                this.showRadio(`🚚 THE MERCENARIES ARE GETTING AWAY WITH ${Math.floor(D.stolen.s)} SCRAP & ${Math.floor(D.stolen.f)} OIL FROM ${D.name.toUpperCase()} — DESTROY THEIR TRUCK!`);
            }
            return;
        }
        // escape / scatter: over when nobody of the gang is left (vanished, killed or joined a camp)
        const left = D.ids.concat(D.truckId ? [D.truckId] : []).some(id => { const e = this.getEntityById(id); return e && !e._removed && e.robbery === ev.id; });
        if (!left) return this.endRandomEvent(ev, D.outcome || 'THE ROBBERS ARE GONE.');
        if (this.elapsedTime - D.t0 > TRAIN_ROBBERY.maxT) { this.robberyVanish(ev, false); this.endRandomEvent(ev, D.outcome || 'THE ROBBERS SLIPPED AWAY.'); }
    },
    robberyAbort(ev, t) {
        if (t && t.robbed && t.robbed.ev === ev.id) t.status = '';
        ev.data.phase = 'scatter';
        ev.data.outcome = ev.data.outcome || 'THE ROBBERY FAILED.';
        if (!ev.data.esc) ev.data.esc = this.robberyEscapePoint(ev, { x: ev.data.x, y: ev.data.y });
    },
    robberyDamageTrain(t) {
        const cars = this.railCars(t);
        for (const c of cars) {
            if (c.wrecked || c.ruined) continue;
            const k = TRAIN_ROBBERY.dmg[0] + Math.random() * (TRAIN_ROBBERY.dmg[1] - TRAIN_ROBBERY.dmg[0]);
            c.hp = Math.max(c.maxHp * TRAIN_ROBBERY.minHp, Math.min(c.hp, c.hp - c.maxHp * k));
            c._hitT = this.elapsedTime;
            this.spawnImpactParticles(c.x, c.y, '#ffa657', 4);
        }
        const loco = cars.find(c => c.type === 'locomotive');
        if (loco) { this.spawnExplosion(loco.x, loco.y, 22, 'vehicle'); sfx.playExplosion(0.55); }
        sfx.playTrainBrake(0.9, 1.2);
    },
    // where the getaway truck runs to: the nearest mercenary camp within reach, else far away from the base out of sight
    robberyEscapePoint(ev, from) {
        const D = ev.data;
        const reg = this.zombieRegions();
        const fromP = this.evGroundPoint(from.x, from.y, 4);
        const sameReg = (p) => !fromP || !reg || p.reg === fromP.reg;
        let best = null, bd = TRAIN_ROBBERY.campReach;
        for (const c of this.mercCamps || []) {
            if (c.alive === false) continue;
            const d = Math.hypot(c.x - from.x, c.y - from.y);
            if (d >= bd) continue;
            const p = this.evGroundPoint(c.x, c.y, 8);
            if (p && sameReg(p)) { bd = d; best = { x: p.x, y: p.y, campId: c.id }; }
        }
        if (best) { D.campId = best.campId; return { x: best.x, y: best.y }; }
        D.campId = null;
        const hq = this.evBase();
        const away = hq ? Math.atan2(from.y - hq.y, from.x - hq.x) : Math.random() * 6.283;
        for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.4, -2.4]) {
            const p = this.evPointOnBearing(from.x, from.y, away + off, TRAIN_ROBBERY.escapeDist);
            if (p && sameReg(p)) return { x: p.x, y: p.y };
        }
        return { x: from.x, y: from.y };   // nowhere to go: they vanish once nobody watches
    },
    // a robber's turn (called from updateMerc); true = handled
    updateRobber(m, dt) {
        const ev = this.robberyEvent(m.robbery);
        if (!ev) {   // the event is over: an unarmed getaway truck slips away once nobody watches, the gang become ordinary bandits
            if (m.vtype && !m.weapon) {
                if (!this.isEntityVisible(m, true)) this.removeEntityQuiet(m);
                else if (m.robEsc && Math.hypot(m.robEsc.x - m.x, m.robEsc.y - m.y) > TRAIN_ROBBERY.arrive) this.moveEntityToward(m, m.robEsc.x, m.robEsc.y, dt);
                return true;
            }
            m.robbery = null; m.postX = m.x; m.postY = m.y; return false;
        }
        const D = ev.data;
        const truck = D.truckId ? this.getEntityById(D.truckId) : null;
        if (m.vtype) {   // the getaway truck: waits while they load, then drives off
            if (D.phase !== 'escape' || !D.esc) return true;
            this.robberyRunTo(ev, m, D.esc, dt);
            return true;
        }
        m.thinkTimer -= dt;
        if (m.thinkTimer <= 0) {
            m.thinkTimer = 0.3 + Math.random() * 0.2;
            const range = D.phase === 'stop' || D.phase === 'loot' ? Math.max(m.aggro || 0, 300) : TRAIN_ROBBERY.selfDefence;
            const t = this.findNearestHostile(m, range);
            m.targetId = t ? t.id : null;
        }
        const target = m.targetId ? this.getEntityById(m.targetId) : null;
        const leashOk = !truck || D.phase === 'stop' || D.phase === 'loot' || Math.hypot(truck.x - m.x, truck.y - m.y) < 260;
        if (target && target.hp > 0 && leashOk) {
            const dist = Math.hypot(target.x - m.x, target.y - m.y);
            if (dist <= m.range + (target.radius || 0) * 0.5 && this.hasFireLine(m, target)) this.mercFireAt(m, target);
            else this.moveEntityToward(m, target.x, target.y, dt);
            return true;
        }
        if (D.phase === 'stop' || D.phase === 'loot') {
            if (Math.hypot(m.postX - m.x, m.postY - m.y) > 12) this.moveEntityToward(m, m.postX, m.postY, dt);
            return true;
        }
        // escaping: escort the truck (or run on their own once it is gone)
        if (truck && !truck._removed) {
            const i = D.ids.indexOf(m.id), a = (truck.angle || 0) + Math.PI + (i - (D.ids.length - 1) / 2) * 0.55;
            const fx = truck.x + Math.cos(a) * TRAIN_ROBBERY.follow, fy = truck.y + Math.sin(a) * TRAIN_ROBBERY.follow;
            if (Math.hypot(fx - m.x, fy - m.y) > 24) this.moveEntityToward(m, fx, fy, dt);
            return true;
        }
        if (D.esc) this.robberyRunTo(ev, m, D.esc, dt);
        return true;
    },
    robberyRunTo(ev, m, p, dt) {
        const D = ev.data;
        if (Math.hypot(p.x - m.x, p.y - m.y) > TRAIN_ROBBERY.arrive) { this.moveEntityToward(m, p.x, p.y, dt); return; }
        // arrived: into the camp — or gone, once nobody sees them
        const camp = D.campId !== null ? (this.mercCamps || []).find(c => c.id === D.campId && c.alive !== false) : null;
        if (camp) {
            if (m.vtype) {
                camp.lootScrap = Math.round((camp.lootScrap || 0) + (m.res ? m.res.scrap : 0));   // the stronghold's stockpile cache
                camp.lootFuel = Math.round((camp.lootFuel || 0) + (m.res ? m.res.fuel : 0));
                D.outcome = `THE LOOT REACHED ${String(camp.name || 'A MERCENARY CAMP').toUpperCase()} — DESTROY ITS STRONGHOLD TO TAKE IT BACK.`;
                m.res = { scrap: 0, fuel: 0 };
                this.removeEntityQuiet(m);
            } else {
                m.robbery = null; m.campId = camp.id;
                m.postX = camp.x + (Math.random() - 0.5) * camp.radius * 0.6; m.postY = camp.y + (Math.random() - 0.5) * camp.radius * 0.6;
            }
            return;
        }
        if (this.isEntityVisible(m, true) && D.escN < 3) {   // seen: keep running further
            D.escN++;
            D.esc = this.robberyEscapePoint(ev, m);
            return;
        }
        if (m.vtype) D.outcome = D.outcome || `THE GETAWAY TRUCK ESCAPED WITH ${Math.floor(D.stolen.s)} SCRAP & ${Math.floor(D.stolen.f)} OIL.`;
        this.removeEntityQuiet(m);
    },
    // the gang leaves the map (timeout / cheat): whoever is out of sight disappears, everyone else becomes an ordinary bandit
    robberyVanish(ev, all) {
        const D = ev.data;
        for (const id of D.ids.concat(D.truckId ? [D.truckId] : [])) {
            const e = this.getEntityById(id);
            if (!e || e._removed || e.robbery !== ev.id) continue;
            if (all || !this.isEntityVisible(e, true)) { if (e.vtype) D.outcome = D.outcome || 'THE GETAWAY TRUCK ESCAPED.'; this.removeEntityQuiet(e); }
            else if (!e.vtype) { e.robbery = null; e.postX = e.x; e.postY = e.y; }
            else e.robEsc = D.esc;   // a truck in sight keeps fleeing and slips away once unseen (updateRobber)
        }
        const t = this.railTrain(D.trainId);
        if (t && t.robbed && t.robbed.ev === ev.id && all) t.status = '';
    },
    // killEntity hook: the truck spills the stolen cargo where it dies
    onRobberLost(ent) {
        const ev = this.robberyEvent(ent.robbery);
        if (!ent.vtype) return;
        const s = ent.res ? ent.res.scrap : 0, f = ent.res ? ent.res.fuel : 0;
        if (s + f >= 1) this.spawnResDrop(ent.x, ent.y, s, f);
        if (ent.res) { ent.res.scrap = 0; ent.res.fuel = 0; }
        if (!ev) return;
        const D = ev.data;
        D.truckId = null;
        D.outcome = s + f >= 1 ? `GETAWAY TRUCK DESTROYED — ${Math.floor(s)} SCRAP & ${Math.floor(f)} OIL LIE AT ${this.eventGrid(ent.x, ent.y)} (SALVAGE WITH A RESOURCE MODE TRUCK).` : 'GETAWAY TRUCK DESTROYED BEFORE IT WAS LOADED.';
        if (D.phase === 'stop' || D.phase === 'loot') { D.phase = 'scatter'; D.esc = this.robberyEscapePoint(ev, ent); }
        const t = this.railTrain(D.trainId);
        if (t && t.robbed && t.robbed.ev === ev.id && t.status && t.status.startsWith('UNDER ATTACK')) t.status = '';
        sfx.playRadioAck('liberate');
        this.showRadio('💥 ' + D.outcome);
        this.updateImportantNote('ev' + ev.id, { sub: 'TRUCK DESTROYED — CARGO RECOVERABLE', x: ent.x, y: ent.y, follow: null });
    },
    // a robbed train stays where it is until every car is back at full HP (from updateTrains, after its step)
    robberyTrainTick(t) {
        const ev = this.robberyEvent(t.robbed.ev);
        const busy = ev && (ev.data.phase === 'stop' || ev.data.phase === 'loot');
        if (busy) { t.status = ev.data.phase === 'stop' ? 'UNDER ATTACK — MERCENARIES ARE STOPPING THE TRAIN' : 'UNDER ATTACK — MERCENARIES ARE STEALING THE CARGO'; return; }
        const cars = this.railCars(t);
        const bad = cars.filter(c => c.ruined || c.hp < c.maxHp - 0.5).length;
        if (!bad) {
            t.robbed = null;
            t.status = '';
            this.showRadio(`🚂 ${t.name.toUpperCase()} IS FULLY REPAIRED — BACK IN SERVICE.`);
            return;
        }
        t.status = `ROBBED — REPAIR EVERY CAR TO FULL HP TO MOVE AGAIN (${bad} DAMAGED)`;
    },

    // ================================================================== IV: FOGGY WEATHER =======================
    evElig_fog() { return true; },
    evStart_fog(ev) {
        const h = this.playHours();
        const w = h >= 1.5 ? [1, 2, 2] : (h >= 1 ? [2, 2, 1] : [3, 1, 0.3]);
        let roll = Math.random() * (w[0] + w[1] + w[2]), tier = 0;
        for (let i = 0; i < 3; i++) { roll -= w[i]; if (roll <= 0) { tier = i; break; } }
        if (typeof this._cheatFogTier === 'number' && FOG_WEATHER.tiers[this._cheatFogTier]) tier = this._cheatFogTier;   // Cheat Menu → WEATHER picks the strength
        const T = FOG_WEATHER.tiers[tier];
        const dur = FOG_WEATHER.dur[0] + Math.random() * (FOG_WEATHER.dur[1] - FOG_WEATHER.dur[0]) + tier * 20;
        ev.until = this.elapsedTime + dur;
        Object.assign(ev.data, { tier, red: T.red, name: T.name });
        this.notifyImportant({ key: 'ev' + ev.id, level: 4, title: 'FOGGY WEATHER — ' + T.name, until: ev.until,
            text: `${T.name.charAt(0) + T.name.slice(1).toLowerCase()} is rolling over the whole city: your troops, vehicles and defences see and shoot only ${Math.round((1 - T.red) * 100)}% as far (−${Math.round(T.red * 100)}%) until it lifts.` });
        this._fogVisT = 0;
        return true;
    },
    evTick_fog(ev) { if (this.elapsedTime >= ev.until) this.endRandomEvent(ev, 'THE FOG HAS LIFTED — FULL SIGHT AND RANGE RESTORED.'); },
    // the multiplier on the player's sight and weapon range (1 without fog; enemies are not affected)
    fogRangeMult(ent) {
        const a = this.randomEvents && this.randomEvents.active;
        if (!a || a.key !== 'fog' || !ent || ent.faction !== 'player' || !(this.elapsedTime < a.until)) return 1;
        return 1 - a.data.red;
    },
    turretRange(bld) { return bld.range * this.fogRangeMult(bld); },

    // ================================================================== II: TUNNEL ASSAULT ======================
    tunnelTargets() {
        const hq = this.evBase();
        if (!hq) return [];
        return this.entities.filter(e => e.faction === 'player' && e.category === 'building' && !e.railFlat && !e.ruined && !e._removed && !e.underConstruction && !e.mountedOn &&
            e.type !== 'wall' && e.type !== 'gate' && Math.hypot(e.x - hq.x, e.y - hq.y) <= TUNNEL_ASSAULT.baseR);
    },
    tunnelCount() { const T = TUNNEL_ASSAULT; return Math.max(T.min, Math.min(T.max, Math.round(T.base + this.elapsedTime / 60 * T.perMin))); },
    evElig_tunnel_assault(forced) { return this.tunnelTargets().length >= (forced ? 1 : TUNNEL_ASSAULT.minBuildings); },
    evStart_tunnel_assault(ev) {
        const T = TUNNEL_ASSAULT, blds = this.tunnelTargets(), want = this.tunnelCount(), exits = [];
        if (!blds.length) return false;
        // the exits: open ground beside random buildings, on the building's own side of the walls, spread over the base
        for (let k = 0; k < want * 40 && exits.length < want; k++) {
            const b = blds[Math.floor(Math.random() * blds.length)], a = Math.random() * 6.283;
            const d = (b.radius || 24) + T.ring[0] + Math.random() * (T.ring[1] - T.ring[0]);
            const x = b.x + Math.cos(a) * d, y = b.y + Math.sin(a) * d, apart = k > want * 25 ? 24 : T.apart;
            if (!this.burrowExitOk(x, y) || this.fortOnLine(x, y, b.x, b.y) || exits.some(q => Math.hypot(q.x - x, q.y - y) < apart)) continue;
            exits.push({ x, y });
        }
        if (!exits.length) return false;
        for (const p of exits) {
            const z = this.createZombie('burrower', p.x, p.y);
            z.evId = ev.id;
            this.removeEntityQuiet(z);   // it is already underground: a record of burrower.js, never a target before it surfaces
            z.targetId = null; z.nav = null; z.hiveGoal = null;
            let sx = p.x, sy = p.y;
            const lead = T.lead[0] + Math.random() * (T.lead[1] - T.lead[0]);
            for (let k = 0; k < 10; k++) {
                const a = Math.random() * 6.283, x = p.x + Math.cos(a) * lead, y = p.y + Math.sin(a) * lead;
                if (this.burrowGroundOk(x, y, p.x, p.y)) { sx = x; sy = y; break; }
            }
            this.burrows.push({ z, x: sx, y: sy, ex: p.x, ey: p.y, foe: 'player', warn: -1, tick: 0 });
        }
        const hq = this.evBase();
        ev.until = this.elapsedTime + T.maxT;
        Object.assign(ev.data, { n: exits.length, x: hq.x, y: hq.y });
        sfx.playTremor(1.4);
        this.addShake(1, hq.x, hq.y);
        this.notifyImportant({ key: 'ev' + ev.id, level: 2, title: 'TUNNEL ASSAULT', x: hq.x, y: hq.y, until: ev.until,
            text: `The ground is shaking: about ${exits.length} Burrowers have dug under your defences and are coming up INSIDE your base, all over it. Watch for the tremors and get troops to them.` });
        return true;
    },
    evTick_tunnel_assault(ev) {
        const under = this.burrows.some(b => b.z.evId === ev.id);
        if (!under && !this.entities.some(e => e.evId === ev.id && e.category === 'zombie' && !e._removed && e.hp > 0)) return this.endRandomEvent(ev, 'EVERY BURROWER IS DEAD — THE BASE IS SECURE.');
        if (this.elapsedTime >= ev.until) this.endRandomEvent(ev, 'THE TREMORS HAVE STOPPED — HUNT DOWN WHAT CAME UP.');
    },

    // ================================================================== III: EMP BURST ==========================
    empTargets() { return this.entities.filter(e => e.faction === 'player' && ((e.category === 'building' && (e.type === 'turret' || e.type === 'artillery')) || e.category === 'droid') && !e.underConstruction && !e.ruined && !e._removed && e.hp > 0); },
    empDisabled(b) { return !!b && b.empUntil !== undefined && b.empUntil > this.elapsedTime; },
    evElig_emp(forced) { return this.empTargets().length >= (forced ? 1 : EMP_BURST.min); },
    evStart_emp(ev) {
        const pool = this.empTargets(), hq = this.evBase();
        if (!pool.length || !hq) return false;
        const n = Math.ceil(pool.length * EMP_BURST.share), ids = [];
        ev.until = this.elapsedTime + EMP_BURST.dur;
        for (let i = 0; i < n; i++) {
            const b = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
            b.empUntil = ev.until; b._autoTid = null; b.muzzleFlash = 0;
            ids.push(b.id);
        }
        Object.assign(ev.data, { ids, x: hq.x, y: hq.y });
        sfx.playThunder(1.3);
        this.addShake(0.8, hq.x, hq.y);
        this.lastGridSig = null;
        this.notifyImportant({ key: 'ev' + ev.id, level: 3, title: 'EMP BURST', x: hq.x, y: hq.y, until: ev.until,
            text: `An electromagnetic pulse has knocked out ${n} of your ${n + pool.length} turrets, howitzers and patrol droids for ${EMP_BURST.dur} seconds. They are dead until their systems restart: cover the gaps with troops and vehicles.` });
        return true;
    },
    empRestore(ev) { for (const id of ev.data.ids || []) { const b = this.getEntityById(id); if (b) delete b.empUntil; } this.lastGridSig = null; },
    evTick_emp(ev) {
        if (this.elapsedTime < ev.until) return;
        this.empRestore(ev);
        this.endRandomEvent(ev, 'ALL TURRETS, HOWITZERS AND DROIDS ARE BACK ONLINE.');
    },
    empStatusParts(ent) { return this.empDisabled(ent) ? [`<span style="color:#79c0ff">⚡ DISABLED BY EMP — BACK ONLINE IN ${Math.ceil(ent.empUntil - this.elapsedTime)}s</span>`] : []; },
    // blue arcs + a timer over every dead gun, and the pulse itself (render only, no Math.random)
    renderEmp(ctx, ev) {
        const now = this.elapsedTime, D = ev.data, age = now - ev.at;
        ctx.save();
        if (age < 1.4) {
            ctx.globalAlpha = (1 - age / 1.4) * 0.8;
            ctx.strokeStyle = '#a5d6ff'; ctx.lineWidth = 6;
            ctx.beginPath(); ctx.arc(D.x, D.y, 40 + age * 900, 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = 1;
        }
        ctx.font = 'bold 12px VT323, monospace'; ctx.textAlign = 'center';
        for (const id of D.ids || []) {
            const b = this.getEntityById(id);
            if (!b || b._removed || !this.empDisabled(b) || !this.fxNearView(b.x, b.y, 60)) continue;
            const f = Math.floor(now * 9) + id * 7;
            ctx.strokeStyle = f % 3 ? '#58a6ff' : '#cfe8ff'; ctx.lineWidth = 1.5;
            for (let k = 0; k < 2; k++) {
                let a = ((f * 37 + k * 173) % 360) / 57.3;
                ctx.beginPath(); ctx.moveTo(b.x + Math.cos(a) * 5, b.y + Math.sin(a) * 5);
                for (let s = 1; s <= 3; s++) { a += (((f * 13 + s * 71 + k * 29) % 100) / 100 - 0.5) * 1.1; ctx.lineTo(b.x + Math.cos(a) * (5 + s * 5), b.y + Math.sin(a) * (5 + s * 5)); }
                ctx.stroke();
            }
            const t = `EMP ${Math.ceil(b.empUntil - now)}s`;
            ctx.fillStyle = 'rgba(6, 14, 28, 0.8)'; ctx.fillRect(b.x - 21, b.y - 34, 42, 12);
            ctx.fillStyle = '#79c0ff'; ctx.fillText(t, b.x, b.y - 25);
        }
        ctx.restore();
    },

    // ================================================================== V: BLOODMOON ===========================
    evElig_bloodmoon() { return !!this.evBase(); },
    bloodmoonFronts() {
        const hq = this.evBase();
        if (!hq) return [];
        const rot = Math.random() * 6.283, cands = [];
        for (let i = 0; i < 24; i++) {
            const ang = rot + i / 24 * Math.PI * 2;
            const p = this.evPointOnBearing(hq.x, hq.y, ang, BLOODMOON.ringR);
            if (p) cands.push(Object.assign(p, { ang, seen: this.isWorldPointVisible(p.x, p.y, true) }));
        }
        const main = this.evMainRegion(cands);
        const pool = cands.filter(p => p.reg === main);
        const out = [];
        while (out.length < BLOODMOON.fronts && pool.length) {
            let bi = 0, bs = -Infinity;
            for (let i = 0; i < pool.length; i++) {
                let s = out.length ? Math.min(...out.map(o => { const d = Math.abs(o.ang - pool[i].ang) % (Math.PI * 2); return Math.min(d, Math.PI * 2 - d); })) : Math.random();
                if (pool[i].seen) s -= 0.4;   // out of sight where possible
                if (s > bs) { bs = s; bi = i; }
            }
            out.push(pool.splice(bi, 1)[0]);
            if (out.length > 1 && bs < 0.35) break;   // the remaining ground is all on one side
        }
        return out.map(p => ({ x: p.x, y: p.y }));
    },
    evStart_bloodmoon(ev) {
        const fronts = this.bloodmoonFronts();
        if (!fronts.length) return false;
        ev.until = this.elapsedTime + BLOODMOON.dur;
        Object.assign(ev.data, { fronts, nextPulse: 0, pulses: 0, spawned: 0 });
        const hq = this.evBase();
        sfx.playZombieGroan(); sfx.playRadioAck('alert');
        this.notifyImportant({ key: 'ev' + ev.id, level: 5, title: 'BLOODMOON', x: hq ? hq.x : null, y: hq ? hq.y : null, until: ev.until,
            text: `The moon has turned red. Hordes are rising all around the base and will keep attacking from ${fronts.length} direction${fronts.length > 1 ? 's' : ''} until the night is over. Man the walls!` });
        this._bmVisT = 0;
        this.evTick_bloodmoon(ev, 0);
        return true;
    },
    evTick_bloodmoon(ev) {
        const D = ev.data;
        if (this.elapsedTime >= ev.until) return this.endRandomEvent(ev, 'THE BLOODMOON HAS SET — THE REMAINING INFECTED FIGHT ON AS ORDINARY HORDES.');
        if (this.elapsedTime < ev.at + D.nextPulse) return;
        D.nextPulse += BLOODMOON.pulseEvery;
        D.pulses++;
        const w = this.surgeWave || 1;
        let alive = 0;
        for (const g of this.waveGroups) if (g.event === ev.id) alive += (g.members || 0) + g.queue.length;
        const room = Math.round(BLOODMOON.maxAlive * this.surgeDensityScale()) - alive;   // owner request (bigger hordes): grows with the density above 10x
        if (room < BLOODMOON.minFront) return;
        const total = Math.min(room, Math.round(this.evWaveBudget(w) * BLOODMOON.perPulse));
        const per = Math.max(BLOODMOON.minFront, total / D.fronts.length);
        for (const f of D.fronts) {
            const theme = this.evTheme(w);
            const types = this.composeWave(theme, per, w);
            if (!types.length) continue;
            const tgt = this.evNearestStructure(f.x, f.y);
            if (!tgt) continue;
            const g = this.createWaveGroup(theme, { x: f.x, y: f.y, r: 30, hiveId: null, label: 'BLOODMOON' }, types, tgt, w);
            g.name = 'BLOODMOON HORDE'; g.event = ev.id; g.relentless = true;
            D.spawned += types.length;
        }
        if (D.pulses > 1) this.updateImportantNote('ev' + ev.id, { sub: `WAVE ${D.pulses} OF THE NIGHT — ${D.spawned} INFECTED SO FAR` });
    },

    // ================================================================== IMPORTANT NOTIFICATIONS =================
    // notifyImportant({ key, level 1–5 (or 0 = no hazard badge), title, text, x, y, until, follow (entity id) })
    // Notifications (owner checklist "Important notifications feature"): the announcement itself is now an envelope
    // at the bottom right (notifications.js, topic 'event'; its letter shows this note's live state). The card up
    // here starts FOLDED as the event's status line (title + time left; click = camera, and it unfolds as before).
    notifyImportant(o) {
        if (!Array.isArray(this.impNotes)) this.impNotes = [];
        const n = { id: (this._impSeq = (this._impSeq || 0) + 1) + '_' + Math.round(this.elapsedTime * 10), key: o.key || null, level: o.level || 0,
            title: o.title || '', text: o.text || '', sub: '', x: o.x ?? null, y: o.y ?? null, follow: o.follow || null,
            at: this.elapsedTime, until: o.until || null, openUntil: this.elapsedTime, ended: null, outcome: '' };
        if (n.key) this.impNotes = this.impNotes.filter(m => m.key !== n.key);
        this.impNotes.push(n);
        while (this.impNotes.length > 4) this.impNotes.shift();
        this.notify({ topic: 'event', key: n.key, level: n.level, title: n.title, text: n.text, x: n.x, y: n.y, follow: n.follow });   // (plays the alert)
        this.refreshImportantNotes(true);
        return n;
    },
    updateImportantNote(key, patch) {
        const n = (this.impNotes || []).find(m => m.key === key);
        if (n) { Object.assign(n, patch); this._impSig = null; }
    },
    endImportantNote(key, outcome) {
        const n = (this.impNotes || []).find(m => m.key === key);
        if (!n) return;
        n.ended = this.elapsedTime; n.outcome = outcome || 'OVER.'; n.until = null;
        n.openUntil = this.elapsedTime + RANDOM_EVENTS.noteEnded;
        this.noticePatch(key, { outcome: n.outcome });   // Notifications: an unread / open letter keeps the outcome after this line goes
        this._impSig = null;
        this.refreshImportantNotes(true);
    },
    bindImportantNotes() {
        const box = document.getElementById('imp-notes');
        if (!box || box.dataset.bound) return;
        box.dataset.bound = '1';
        box.addEventListener('mousedown', (e) => e.stopPropagation());
        box.addEventListener('click', (e) => {
            const el = e.target.closest('.imp-note');
            if (!el) return;
            const n = (this.impNotes || []).find(m => m.id === el.dataset.id);
            if (!n) return;
            if (e.target.closest('.imp-x')) {
                if (n.ended || !n.key) this.impNotes = this.impNotes.filter(m => m !== n);
                else n.openUntil = 0;
            } else {
                if (!n.ended && this.elapsedTime >= n.openUntil) n.openUntil = this.elapsedTime + RANDOM_EVENTS.noteOpen;
                const f = n.follow ? this.getEntityById(n.follow) : null;
                const x = f && !f._removed ? f.x : n.x, y = f && !f._removed ? f.y : n.y;
                if (x !== null && y !== null && this.running) this.panCameraToWorld(x, y);
            }
            this._impSig = null;
            this.refreshImportantNotes(true);
        });
    },
    // called from updateHUDReadouts (every simulated frame) and on changes; DOM work only when something changed
    refreshImportantNotes(force = false) {
        const box = document.getElementById('imp-notes');
        if (!box) return;
        this.bindImportantNotes();
        const now = this.elapsedTime || 0;
        let notes = Array.isArray(this.impNotes) ? this.impNotes : [];
        const keep = notes.filter(n => !(n.ended !== null && now >= n.openUntil) && !(n.until !== null && now > n.until + 30 && !n.key));
        if (keep.length !== notes.length) { this.impNotes = keep; notes = keep; force = true; }
        if (!this.running) notes = [];
        const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
        const sig = notes.map(n => n.id + (now < n.openUntil ? 'o' : 'c') + (n.ended !== null ? 'e' : '') + (n.until !== null ? Math.ceil(n.until - now) : '') + n.sub).join('|');
        if (!force && sig === this._impSig) return;
        this._impSig = sig;
        box.classList.toggle('off', notes.length === 0);
        const els = new Map([...box.children].map(c => [c.dataset.id, c]));
        for (const [id, el] of els) if (!notes.some(n => n.id === id)) el.remove();
        for (const n of notes) {
            let el = els.get(n.id);
            if (!el) {
                el = document.createElement('div');
                el.className = 'imp-note';
                el.dataset.id = n.id;
                el.innerHTML = '<div class="imp-badge"></div><div class="imp-body"><div class="imp-head"><span class="imp-kind"></span><span class="imp-time"></span></div>' +
                    '<div class="imp-title"></div><div class="imp-text"></div><div class="imp-sub"></div><div class="imp-bar"><i></i></div></div><button class="imp-x" type="button" title="Fold / dismiss">×</button>';
                box.appendChild(el);
            }
            const lv = n.level || 0;
            el.style.setProperty('--lvl', EVENT_COLOR[lv] || '#79c0ff');
            el.classList.toggle('open', now < n.openUntil);
            el.classList.toggle('ended', n.ended !== null);
            el.classList.toggle('lvl5', lv === 5);
            el.querySelector('.imp-badge').textContent = lv ? EVENT_ROMAN[lv] : '!';
            el.querySelector('.imp-kind').textContent = lv ? `RANDOM EVENT · HAZARD ${EVENT_ROMAN[lv]}` : 'IMPORTANT';
            el.querySelector('.imp-time').textContent = n.ended !== null ? 'ENDED' : (n.until !== null ? fmt(n.until - now) + ' LEFT' : 'ACTIVE');
            el.querySelector('.imp-title').textContent = n.title;
            el.querySelector('.imp-text').textContent = n.ended !== null ? n.outcome : n.text;
            el.querySelector('.imp-sub').textContent = n.ended !== null ? '' : (n.sub || '');
            const bar = el.querySelector('.imp-bar');
            bar.style.display = n.until !== null && n.ended === null ? '' : 'none';
            if (n.until !== null) bar.firstChild.style.width = Math.max(0, Math.min(100, (n.until - now) / Math.max(1, n.until - n.at) * 100)).toFixed(1) + '%';
            el.title = (n.x !== null || n.follow) ? 'Click to centre the camera on it' : '';
        }
    },

    // ================================================================== atmosphere (render only) ================
    // a tileable soft fog texture (built once)
    fogTexture() {
        if (this._fogTex) return this._fogTex;
        const S = 256, cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const c = cv.getContext('2d');
        let seed = 7;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        for (let i = 0; i < 46; i++) {
            const x = rnd() * S, y = rnd() * S, r = 30 + rnd() * 70, a = 0.10 + rnd() * 0.16;
            for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
                const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
                g.addColorStop(0, `rgba(214, 220, 226, ${a})`);
                g.addColorStop(1, 'rgba(214, 220, 226, 0)');
                c.fillStyle = g;
                c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
            }
        }
        this._fogTex = cv;
        return cv;
    },
    // screen-space weather / bloodmoon layer (from render, after the world)
    renderEventAtmosphere(ctx, cw, ch) {
        const a = this.randomEvents && this.randomEvents.active;
        if (!a || (a.key !== 'fog' && a.key !== 'bloodmoon') || !a.until) return;
        const now = this.elapsedTime;
        const fade = a.key === 'fog' ? FOG_WEATHER.fade : BLOODMOON.fade;
        const k = Math.max(0, Math.min(1, (now - a.at) / fade, (a.until - now) / fade));
        if (k <= 0) return;
        const z = this.cam.zoom || 1;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (a.key === 'fog') {
            const red = a.data.red || 0.5;
            ctx.fillStyle = `rgba(178, 186, 194, ${(0.08 + red * 0.2) * k})`;
            ctx.fillRect(0, 0, cw, ch);
            const tex = this.fogTexture();
            for (const L of [{ s: 3.2, v: 9, al: 0.75 }, { s: 1.9, v: -14, al: 0.55 }]) {
                const S = tex.width * L.s * z;
                const ox = -((((this.cam.x * z + now * L.v * z) % S) + S) % S), oy = -((((this.cam.y * z + now * L.v * 0.35 * z) % S) + S) % S);
                ctx.globalAlpha = Math.min(1, L.al * (0.3 + red * 0.6) * k);
                for (let x = ox; x < cw; x += S) for (let y = oy; y < ch; y += S) ctx.drawImage(tex, x, y, S, S);
            }
            ctx.globalAlpha = 1;
        } else {
            const pulse = 0.85 + 0.15 * Math.sin(now * 0.9);
            ctx.fillStyle = `rgba(110, 6, 14, ${0.2 * k * pulse})`;
            ctx.fillRect(0, 0, cw, ch);
            const key = cw + 'x' + ch;
            if (this._bmGradKey !== key) {
                const g = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.3, cw / 2, ch / 2, Math.hypot(cw, ch) * 0.6);
                g.addColorStop(0, 'rgba(60, 0, 6, 0)');
                g.addColorStop(1, 'rgba(60, 0, 6, 0.75)');
                this._bmGrad = g; this._bmGradKey = key;
            }
            ctx.globalAlpha = k;
            ctx.fillStyle = this._bmGrad;
            ctx.fillRect(0, 0, cw, ch);
            ctx.globalAlpha = 1;
        }
        ctx.restore();
    },
    // world-space markers: the getaway truck's loot tag, the crash site (from render, inside the world transform)
    renderEventMarkers(ctx) {
        const a = this.randomEvents && this.randomEvents.active;
        if (!a) return;
        if (a.key === 'emp') { this.renderEmp(ctx, a); return; }
        if (a.key === 'train_robbery' && a.data.truckId) {
            const t = this.getEntityById(a.data.truckId);
            if (!t || t._removed || !this.isEntityVisible(t)) return;
            const s = t.res ? Math.floor(t.res.scrap) : 0, f = t.res ? Math.floor(t.res.fuel) : 0;
            const txt = s + f > 0 ? `STOLEN: ${s} SCRAP · ${f} OIL` : 'GETAWAY TRUCK';
            ctx.save();
            ctx.font = 'bold 13px VT323, monospace';
            const w = ctx.measureText(txt).width;
            ctx.fillStyle = 'rgba(28, 6, 6, 0.85)';
            ctx.fillRect(t.x - w / 2 - 4, t.y - t.radius - 26, w + 8, 14);
            ctx.fillStyle = '#ffa657';
            ctx.fillText(txt, t.x - w / 2, t.y - t.radius - 15);
            ctx.restore();
        }
    },

    // ================================================================== cheat menu row ==========================
    // owner checklist "Cheating Menu For More Developer Tests": a DROPDOWN of every event + TRIGGER (was a row of I–V buttons)
    buildEventCheatRow(rows) {
        const row = document.createElement('div');
        row.className = 'cheat-row cheat-events';
        row.innerHTML = '<div><span class="set-label">⚠ TRIGGER RANDOM EVENT</span><span class="set-help">Pick an event and start it now (play time ignored). Train Robbery needs a running train with a resource car. END stops the running event.</span></div>';
        const wrap = document.createElement('div');
        wrap.className = 'cheat-ev-btns';
        const sel = document.createElement('select');
        sel.id = 'cheat-ev-select'; sel.className = 'cheat-ev-select';
        RANDOM_EVENT_ORDER.forEach(k => {
            const lv = RANDOM_EVENT_DEFS[k].level;
            const op = document.createElement('option');
            op.value = k;
            op.textContent = `${EVENT_ROMAN[lv]} — ${RANDOM_EVENT_DEFS[k].name}`;
            op.style.color = EVENT_COLOR[lv];
            sel.appendChild(op);
        });
        sel.addEventListener('keydown', (e) => e.stopPropagation());   // arrow keys / letters pick an entry, never reach the game
        const go = document.createElement('button');
        go.className = 'cheat-ev-btn'; go.id = 'cheat-ev-go'; go.textContent = 'TRIGGER'; go.title = 'Start the chosen event now';
        go.addEventListener('click', () => this.forceRandomEvent(sel.value));
        const end = document.createElement('button');
        end.className = 'cheat-ev-btn'; end.id = 'cheat-ev-end'; end.textContent = 'END'; end.title = 'End the running event';
        end.addEventListener('click', () => this.forceEndRandomEvent());
        wrap.append(sel, go, end);
        row.appendChild(wrap);
        rows.appendChild(row);
    }
});
