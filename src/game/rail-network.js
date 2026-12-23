'use strict';
// V14: RAILWAY LOGISTICS — infrastructure definitions, the track index (tile -> track record), automatic
// connections, signal blocks & single-track sections, rail routing (its own graph, never the ground nav grid) and the
// placement rules of every rail piece. Trains live in rail-trains.js, stations / schedules / UI in rail-ops.js.
//
// Track model: every track tile is one `type: 'rail'` building entity (railFlat: no collision, no vision, never a
// target, invulnerable) at a tile centre with explicit connection bits `conn` (N=1 E=2 S=4 W=8). Two neighbouring
// tiles are connected only when BOTH have the bit towards each other and both are finished — exactly what is drawn is
// what trains can use. Station Starters (3 tiles), Station Extenders and Train Gates are straight track pieces of their
// own (axis bits only); signals sit ON a straight rail tile. The derived index is cached (`_railDirty`), never rebuilt
// per frame.

const RAIL = {
    vmax: 200,             // px/s at full power (V14 fix: was 118)
    accel: 32,             // px/s² (gradual)
    brake: 72,             // px/s² service braking
    emergency: 170,        // px/s² hardest braking (never exceeded)
    killSpeed: 0.9,        // share of the train's top speed from which it kills the units it runs into (below: they are pushed aside)
    // (V14 fix: no speed limit in curves or through train gates any more — gates are called early enough to be open)
    lowPower: 0.3,         // speed factor with every locomotive tank empty (reserve power)
    fuelTank: 300,         // Oil per locomotive
    fuelPerTile: 1 / 42,   // Oil per tile travelled per locomotive (V14 fix: was 1 / 14 — a third of the old consumption)
    refuelRate: 30,        // Oil per second per locomotive at a station with a manager
    resRate: 220,          // Scrap / Oil per second per resource module
    ammoRate: 110 * SUPPLY_PER_CARGO,   // supply points per second per ammunition module (V15: universal supply)
    minDwell: 2.5,         // seconds at every stop
    replanAfter: 9, signalReplan: 3,        // blocked this long -> look for another route (at most once per interval)
    waitReport: 30,        // blocked this long -> "WAITING FOR ..." status
    deadlockAfter: 35,     // blocked this long in a wait cycle -> deadlock warning
    gateOpenTime: 1.1,     // seconds for a train gate to open fully
    gateCallDist: 150,     // px ahead of the head where a train calls a gate
    claimMargin: 40,       // px of track claimed beyond the braking distance
    mgrSupplyRadius: 150,  // the Station Manager resupplies troops around it from its ammunition store
    mgrAmmoCap: 1800 * SUPPLY_PER_CARGO,   // supply points the Station Manager can hold (unloaded supply)
    maxDrag: 48,           // tiles per track drag
    unitSeats: 12          // Unit Transport Module seats (HAVOC = 2, vehicles = TRANSPORT_SLOTS)
};
const RAIL_DC = [0, 1, 0, -1], RAIL_DR = [-1, 0, 1, 0];
const RAIL_SIDE_NAME = ['N', 'E', 'S', 'W'];
const railOpp = (s) => (s + 2) & 3;
const railBits = (m) => ((m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1));
const railAxisBits = (axis) => axis === 'v' ? 5 : 10;   // N+S / E+W
const railKey = (c, r) => (r + 40000) * 80000 + (c + 40000);
// every placeable railway piece (engineer submenu) / the ones that are flat track infrastructure
const RAIL_PIECES = ['rail', 'station', 'station_ext', 'stationmgr', 'traingate', 'rail_signal', 'chain_signal', 'locomotive', 'car_res', 'car_unit', 'car_ammo'];
const RAIL_MODULES = ['locomotive', 'car_res', 'car_unit', 'car_ammo'];
const RAIL_FLAT = new Set(['rail', 'station', 'station_ext', 'rail_signal', 'chain_signal', 'locomotive', 'car_res', 'car_unit', 'car_ammo']);
// V14 (train damage): live train cars are targets now (only track, ruins and wrecks stay inert)
const isRailInert = (e) => !!(e && (e.railFlat || e.ruined));   // V14 (world update): + ruins of the old base (incl. train wrecks)
// module capacities and upgrade tiers (base + 3)
const RAIL_CAR_CAP = {
    car_res: [{ scrap: 1500, fuel: 500 }, { scrap: 2250, fuel: 750 }, { scrap: 3000, fuel: 1000 }, { scrap: 4500, fuel: 1500 }],
    car_ammo: [{ cargo: 900 * SUPPLY_PER_CARGO }, { cargo: 1350 * SUPPLY_PER_CARGO }, { cargo: 1800 * SUPPLY_PER_CARGO }, { cargo: 2700 * SUPPLY_PER_CARGO }]   // V15: supply points
};
const RAIL_CAR_UPGRADES = {
    car_res: [{ scrap: 350, fuel: 60 }, { scrap: 600, fuel: 120 }, { scrap: 1000, fuel: 220 }],
    car_ammo: [{ scrap: 300, fuel: 60 }, { scrap: 550, fuel: 110 }, { scrap: 900, fuel: 200 }]
};
Object.assign(BUILDING_DEFS, {
    rail: { name: 'Railroad Track', hotkey: 'T', scrap: 12, fuel: 0, size: 1, hp: 300, vision: 0, buildTime: 1.5, rail: true,
        desc: 'Click-and-drag track (straight or L-shaped). Connections, curves, junctions and dead ends form automatically: consecutive tiles of a drag connect, and a drag that starts or ends beside track joins it. Parallel tracks never join on their own. Never on water or bridges.' },
    station: { name: 'Station Starter', hotkey: 'N', scrap: 220, fuel: 40, size: 1, hp: 900, vision: 0, buildTime: 12, rail: true, len: 3,
        desc: 'A 3-tile station platform with its own track (rotate with [R]). It can be placed over straight track. Extend it with Station Extenders; a train can only serve a station whose platform is at least as long as the train. Needs a Station Manager beside it to load or unload.' },
    station_ext: { name: 'Station Extender', hotkey: 'E', scrap: 80, fuel: 10, size: 1, hp: 500, vision: 0, buildTime: 5, rail: true,
        desc: 'Adds one tile of platform to an end of a station (same direction). Longer platforms serve longer trains.' },
    // size = the LONG side: a 2x1 building since the owner request after the Formation System Revamp (entity fw x fh;
    // managers from older saves stay 2x2)
    stationmgr: { name: 'Station Manager', hotkey: 'M', scrap: 260, fuel: 60, size: 2, hp: 1100, vision: 200, buildTime: 14, rail: true,
        desc: 'Operations building of a station (2x1); must lie along the long side of a platform (one per station). Loads and unloads trains through the storage network covering it, refuels locomotives, stores unloaded ammunition and resupplies troops around it. Configure what the station may load / unload [M].' },
    traingate: { name: 'Train Gate', hotkey: 'G', scrap: 60, fuel: 10, size: 1, hp: 3200, vision: 170, buildTime: 4, rail: true,
        desc: 'Blast gate on a straight track tile: part of your wall line, opens automatically for trains (and friendly troops) and stays open until the whole train has passed. Same health and UPGRADE GATE [U] tiers as a Reinforced Blast Gate; the infected attack it like one.' },
    rail_signal: { name: 'Rail Signal', hotkey: 'I', scrap: 25, fuel: 5, size: 1, hp: 300, vision: 0, buildTime: 2, rail: true,
        desc: 'Placed on a straight track tile: divides the track into blocks. A train passes only when the block behind the signal is free. Two-way by default; DIRECTION [O] makes it one-way.' },
    chain_signal: { name: 'Chain Signal', hotkey: 'C', scrap: 30, fuel: 5, size: 1, hp: 300, vision: 0, buildTime: 2, rail: true,
        desc: 'Like a rail signal, but a train passes only when its whole path up to the next rail signal (or its destination) is free — put them at junctions and single-track entrances so trains never stop inside them.' },
    locomotive: { name: 'Locomotive', hotkey: 'L', scrap: 520, fuel: 160, size: 1, hp: 1400, vision: 140, buildTime: 20, rail: true, module: true,
        desc: 'Diesel locomotive. A train needs one at EACH end and at least one module between them (locomotive + module + locomotive); both locomotives belong to the same train. Built on straight track; touching modules couple automatically.' },
    car_res: { name: 'Resource Storage Module', hotkey: 'F', scrap: 240, fuel: 40, size: 1, hp: 900, vision: 0, buildTime: 10, rail: true, module: true,
        desc: 'Freight car for Scrap and Oil: 1,500 Scrap / 500 Oil (UPGRADE: 2,250 / 750 → 3,000 / 1,000 → 4,500 / 1,500). Loaded and unloaded by Station Managers from their storage network — nothing is created or lost.' },
    car_unit: { name: 'Unit Transport Module', hotkey: 'U', scrap: 280, fuel: 40, size: 1, hp: 1000, vision: 0, buildTime: 12, rail: true, module: true,
        desc: 'Troop car: ' + RAIL.unitSeats + ' seats (HAVOC Marines 2, one vehicle by its transport seats). Units board only a train stopped at a station, when ordered to (right-click the train).' },
    // owner request (V15): renamed from the Ammunition Storage Module ("Rename the ammo car into a supply car") — same type key car_ammo
    car_ammo: { name: 'Supply Car', hotkey: 'Y', scrap: 260, fuel: 40, size: 1, hp: 900, vision: 0, buildTime: 10, rail: true, module: true,
        desc: 'Supply car for universal SUPPLY points (ammunition, rations, fuel — a little more than a Supply Truck; UPGRADE x1.5 / x2 / x3). Loaded at a Station Manager (its store first, then the supply stored in its network: Command Center, Supply Storage Depots, Supply Factories) and unloaded into the Station Manager store (overflow into the network\'s supply depots). Barracks Housing nearby draws rations from a standing supply car.' }
});

defineGameMethods({
    // ---- helpers -----------------------------------------------------------------------------------------------
    isRailPiece(type) { return RAIL_PIECES.includes(type); },
    railTileCenter(c, r) { return { x: c * TILE_SIZE + TILE_SIZE / 2, y: r * TILE_SIZE + TILE_SIZE / 2 }; },
    railMarkDirty() { this._railDirty = true; },

    // terrain a track may use: dry, open, explored ground — never water, far shores or bridges, EXCEPT the decks of the
    // two bridges to the New Jersey island (V14 fix, owner request: `isOpenBridgeTile`)
    railGroundOk(c, r) {
        if (!this.terrain || !this.terrain[r]) return false;
        const t = this.terrain[r][c];
        if (!t || t === 'water' || t === 'mainland' || t === 'checkpoint') return false;
        if (t === 'bridge' && !(this.isOpenBridgeTile && this.isOpenBridgeTile(c, r))) return false;
        if (this.blockedGrid[r] && this.blockedGrid[r][c]) return false;
        if (!this.fog[r] || (this.fog[r][c] === 0 && !this.cheatOn('noFog'))) return false;
        if (this.bridgeBuildAllowed && !this.bridgeBuildAllowed(c, r)) return false;   // V11.2 limit still applies
        const x = c * TILE_SIZE + 16, y = r * TILE_SIZE + 16;
        if (x < 128 || x > MAP_WIDTH - 128 || y < 64 || y > MAP_HEIGHT - 128) return false;
        return true;
    },
    // a non-rail structure (building, wall, gate, hive, depot …) covering the tile?
    railTileObstructed(c, r) {
        const x = c * TILE_SIZE + 16, y = r * TILE_SIZE + 16;
        for (const e of this.entities) {
            if (e.railFlat || e.railGate || e._removed) continue;
            if (!(e.category === 'building' || e.category === 'hive' || e.category === 'depot' || e.category === 'mercstruct' || e.category === 'fort' || e.category === 'shelter')) continue;
            const ext = e.category === 'building' ? this.bldHalfExt(e) : { hx: e.radius || 16, hy: e.radius || 16 };   // (2x1 Station Manager: its own extents)
            if (Math.abs(e.x - x) < ext.hx + 12 && Math.abs(e.y - y) < ext.hy + 12) return true;
        }
        return false;
    },

    // ---- the track index ---------------------------------------------------------------------------------------
    railIndex() {
        if (!this._railIdx || this._railDirty) this.railRebuild();
        return this._railIdx;
    },
    railTile(c, r) { return this.railIndex().tiles.get(railKey(c, r)) || null; },

    railRebuild() {
        this._railDirty = false;
        this._railVer = (this._railVer || 0) + 1;
        const tiles = new Map();
        const get = (c, r) => { const k = railKey(c, r); let t = tiles.get(k); if (!t) { t = { c, r, k, rail: null, st: null, gate: null, sig: null, mod: null, bits: 0, m: 0, done: false, kind: '', block: -1, sec: -1, spos: 0 }; tiles.set(k, t); } return t; };
        const stations = new Map();
        for (const e of this.entities) {
            if (e._removed || e.faction !== 'player') continue;
            if (e.category === 'building' && e.type === 'rail') { const t = get(e.tc, e.tr); t.rail = e; }
            else if (e.category === 'building' && (e.type === 'station' || e.type === 'station_ext')) {
                for (const p of e.tilesOcc || []) { const t = get(p.c, p.r); t.st = e; }
                if (e.type === 'station') stations.set(e.id, { st: e, id: e.id, axis: e.axis, tiles: [], len: 0, mgr: null });
            } else if (e.category === 'building' && e.railGate) { const t = get(e.tc, e.tr); t.gate = e; }
            else if (e.category === 'building' && (e.type === 'rail_signal' || e.type === 'chain_signal')) { const t = get(e.tc, e.tr); t.sig = e; }
            else if (e.category === 'building' && e.railModule) { const t = get(e.tc, e.tr); t.mod = e; }
        }
        // what each tile is for trains: finished station / gate pieces are straight track; otherwise the rail under it
        for (const t of tiles.values()) {
            // V14 (world update): a ruined piece of the old base counts as unfinished until engineers restore it
            if (t.st && !t.st.underConstruction && !t.st.ruined) { t.kind = 'station'; t.bits = railAxisBits(t.st.axis); t.done = true; }
            else if (t.gate && !t.gate.underConstruction && !t.gate.ruined) { t.kind = 'gate'; t.bits = railAxisBits(t.gate.axis); t.done = true; }
            else if (t.rail) { t.kind = 'rail'; t.bits = t.rail.conn || 0; t.done = !t.rail.underConstruction && !t.rail.ruined; }
            else if (t.st) { t.kind = 'station'; t.bits = railAxisBits(t.st.axis); t.done = false; }
            else t.kind = '';
        }
        // effective connections: both bits, both finished
        for (const t of tiles.values()) {
            t.m = 0;
            if (!t.done || !t.kind) continue;
            for (let s = 0; s < 4; s++) {
                if (!(t.bits & (1 << s))) continue;
                const n = tiles.get(railKey(t.c + RAIL_DC[s], t.r + RAIL_DR[s]));
                if (n && n.done && n.kind && (n.bits & (1 << railOpp(s)))) t.m |= (1 << s);
            }
        }
        // signal blocks: connected components, every signal tile its own block
        let nb = 0;
        for (const t of tiles.values()) {
            if (!t.done || !t.kind || t.block >= 0) continue;
            const id = nb++;
            t.block = id;
            if (t.sig && !t.sig.underConstruction) continue;
            const q = [t];
            while (q.length) {
                const a = q.pop();
                for (let s = 0; s < 4; s++) {
                    if (!(a.m & (1 << s))) continue;
                    const n = tiles.get(railKey(a.c + RAIL_DC[s], a.r + RAIL_DR[s]));
                    if (!n || n.block >= 0 || (n.sig && !n.sig.underConstruction)) continue;
                    n.block = id; q.push(n);
                }
            }
        }
        // single-track sections: chains of tiles with at most 2 connections (junctions belong to none); `spos` orders
        // the tiles so a train's direction inside a section is comparable
        let ns = 0;
        for (const t of tiles.values()) {
            if (!t.done || !t.kind || t.sec >= 0 || railBits(t.m) > 2) continue;
            // walk to one end of the chain first
            let start = t, prev = null, guard = 0;
            for (;;) {
                let next = null;
                for (let s = 0; s < 4; s++) {
                    if (!(start.m & (1 << s))) continue;
                    const n = tiles.get(railKey(start.c + RAIL_DC[s], start.r + RAIL_DR[s]));
                    if (n && n !== prev && railBits(n.m) <= 2) { next = n; break; }
                }
                if (!next || next === t || ++guard > 20000) break;
                prev = start; start = next;
            }
            const id = ns++;
            let cur = start, pv = null, i = 0;
            while (cur && cur.sec < 0) {
                cur.sec = id; cur.spos = i++;
                let next = null;
                for (let s = 0; s < 4; s++) {
                    if (!(cur.m & (1 << s))) continue;
                    const n = tiles.get(railKey(cur.c + RAIL_DC[s], cur.r + RAIL_DR[s]));
                    if (n && n !== pv && n.sec < 0 && railBits(n.m) <= 2) { next = n; break; }
                }
                pv = cur; cur = next;
            }
        }
        // station platforms: the starter's 3 tiles + finished extenders in line
        for (const S of stations.values()) {
            const st = S.st;
            if (st.underConstruction || st.ruined) continue;
            const ax = st.axis, dc = ax === 'h' ? 1 : 0, dr = ax === 'h' ? 0 : 1;
            const list = [];
            let c = st.tc - dc, r = st.tr - dr;
            for (let g = 0; g < 200; g++) { const t = tiles.get(railKey(c - dc, r - dr)); if (t && t.kind === 'station' && t.done && t.st && t.st.type === 'station_ext' && t.st.stationId === st.id) { c -= dc; r -= dr; } else break; }
            for (let g = 0; g < 400; g++) {
                const t = tiles.get(railKey(c, r));
                if (!t || t.kind !== 'station' || !t.done || !(t.st === st || (t.st.type === 'station_ext' && t.st.stationId === st.id))) break;
                list.push(t); t.stationId = st.id;
                c += dc; r += dr;
            }
            S.tiles = list; S.len = list.length;
        }
        for (const e of this.entities) {
            if (e.type === 'stationmgr' && e.faction === 'player' && !e._removed && e.stationId) {
                const S = stations.get(e.stationId);
                if (S && (!S.mgr || e.id < S.mgr.id)) S.mgr = e;
            }
        }
        this._railIdx = { tiles, stations, blocks: nb, secs: ns, ver: this._railVer };
        if (this.onRailGraphChanged) this.onRailGraphChanged();
    },

    railStation(id) { const S = this.railIndex().stations.get(id); return S || null; },
    railStationName(id) { const S = this.railStation(id); return S ? (S.st.stationName || ('Station ' + id)) : 'Removed station'; },
    railNeighbor(t, s) { return this.railIndex().tiles.get(railKey(t.c + RAIL_DC[s], t.r + RAIL_DR[s])) || null; },

    // ---- step geometry (a step = crossing one tile from entry side a to exit side b; every step is 32 px of path) --
    railStepPoint(st, t) {
        const T = TILE_SIZE, h = T / 2;
        const cx = st.c * T + h, cy = st.r * T + h;
        const a = st.a, b = st.b;
        if (b === railOpp(a)) {
            const x0 = cx + RAIL_DC[a] * h, y0 = cy + RAIL_DR[a] * h, x1 = cx + RAIL_DC[b] * h, y1 = cy + RAIL_DR[b] * h;
            return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, ang: Math.atan2(RAIL_DR[b], RAIL_DC[b]) };
        }
        const ox = cx + (RAIL_DC[a] + RAIL_DC[b]) * h, oy = cy + (RAIL_DR[a] + RAIL_DR[b]) * h;
        const ta = Math.atan2(cy + RAIL_DR[a] * h - oy, cx + RAIL_DC[a] * h - ox);
        const tb = Math.atan2(cy + RAIL_DR[b] * h - oy, cx + RAIL_DC[b] * h - ox);
        let d = tb - ta; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
        const th = ta + d * t;
        return { x: ox + Math.cos(th) * h, y: oy + Math.sin(th) * h, ang: th + (d > 0 ? Math.PI / 2 : -Math.PI / 2) };
    },
    railPathPoint(steps, d) {
        if (!steps.length) return { x: 0, y: 0, ang: 0 };
        let i = Math.floor(d / 32);
        if (i < 0) i = 0; if (i > steps.length - 1) i = steps.length - 1;
        const t = Math.max(0, Math.min(1, (d - i * 32) / 32));
        return this.railStepPoint(steps[i], t);
    },

    // ---- routing (Dijkstra over (tile, entry side)) ------------------------------------------------------------
    // from = { c, r, a } the first tile the head enters; returns { steps, cost } ending with the head at the far end of
    // the platform, or null. `train` gives the penalties for track held by other trains.
    railFindRoute(from, stationId, train) {
        // V14 (track layer): `stationId` may also be a goal TILE { c, r } (the Track Layer drives to its construction front)
        const goalTile = stationId && typeof stationId === 'object' ? railKey(stationId.c, stationId.r) : null;
        const idx = this.railIndex(), S = goalTile === null ? idx.stations.get(stationId) : null;
        if (goalTile === null && (!S || !S.len)) return null;
        const start = idx.tiles.get(railKey(from.c, from.r));
        if (!start || !start.done || !(start.m & (1 << from.a))) return null;
        const inPlat = new Set(S ? S.tiles.map(t => t.k) : []);
        const dist = new Map(), prev = new Map(), heap = [];
        const push = (n, d) => { heap.push([d, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
        const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
        const occ = this._railOcc || new Map(), held = this._railHeld || new Map(), secs = this._railSec || new Map();
        const myId = train ? train.id : -1;
        const n0 = start.k * 4 + from.a;
        dist.set(n0, 0); push(n0, 0);
        let goal = null, expanded = 0;
        while (heap.length && expanded < 40000) {
            const [d, n] = pop();
            if (d > (dist.get(n) ?? Infinity)) continue;
            expanded++;
            const k = Math.floor(n / 4), a = n % 4, t = idx.tiles.get(k);
            if (!t) continue;
            if (goalTile !== null && k === goalTile) {
                // leave straight on when that side is connected, else by any other connected side (curve / dead end)
                let b = railOpp(a);
                if (!(t.m & (1 << b))) for (let s = 0; s < 4; s++) if (s !== a && (t.m & (1 << s))) { b = s; break; }
                goal = { n, b }; break;
            }
            // goal: a platform end tile, leaving the platform straight ahead
            if (inPlat.has(k)) {
                const b = railOpp(a);
                const nx = idx.tiles.get(railKey(t.c + RAIL_DC[b], t.r + RAIL_DR[b]));
                if (!nx || !inPlat.has(nx.k)) { goal = { n, b }; break; }
            }
            for (let b = 0; b < 4; b++) {
                if (b === a || !(t.m & (1 << b))) continue;
                if ((t.kind === 'station' || t.kind === 'gate' || railBits(t.m) === 4) && b !== railOpp(a)) continue;   // platforms, gates and crossings: straight through only
                if (t.sig && !t.sig.underConstruction && t.sig.oneway !== undefined && t.sig.oneway !== null && t.sig.oneway !== b) continue;   // one-way signal
                const nt = idx.tiles.get(railKey(t.c + RAIL_DC[b], t.r + RAIL_DR[b]));
                if (!nt) continue;
                let w = b === railOpp(a) ? 1 : 1.15;
                const o = occ.get(nt.k);
                if (o !== undefined && o !== myId) w += o < 0 ? 400 : 24;
                const h = held.get(nt.block);
                if (h !== undefined && h !== myId) w += 6;
                if (nt.sec >= 0 && train) {
                    const cl = secs.get(nt.sec);
                    if (cl) { const dir = this.railSecDir(t, nt); for (const [tid, dd] of cl) if (tid !== myId && dd !== 0 && dir !== 0 && dd !== dir) { w += 60; break; } }
                }
                if (nt.gate && nt.gate.manualGateState === 'closed') w += 80;
                const nn = nt.k * 4 + railOpp(b), nd = d + w;
                if (nd < (dist.get(nn) ?? Infinity)) { dist.set(nn, nd); prev.set(nn, [n, b]); push(nn, nd); }
            }
        }
        if (!goal) return null;
        const steps = [];
        let n = goal.n, b = goal.b;
        for (let g = 0; g < 100000; g++) {
            const k = Math.floor(n / 4), a = n % 4, t = idx.tiles.get(k);
            steps.push({ c: t.c, r: t.r, a, b });
            const p = prev.get(n);
            if (!p) break;
            n = p[0]; b = p[1];
        }
        steps.reverse();
        return { steps, cost: dist.get(goal.n) || 0 };
    },
    // direction of travel inside a section: +1 along `spos`, -1 against, 0 unknown (entering from a junction / 1 tile)
    railSecDir(from, to) {
        if (!to || to.sec < 0) return 0;
        if (from && from.sec === to.sec) return to.spos > from.spos ? 1 : -1;
        return to.spos === 0 ? 1 : -1;
    },

    // ---- placement ---------------------------------------------------------------------------------------------
    // the tiles of an L-shaped track drag between two tile centres
    railDragTiles(c0, r0, c1, r1) {
        const out = [{ c: c0, r: r0 }];
        const dx = c1 - c0, dy = r1 - r0, horiz = Math.abs(dx) >= Math.abs(dy);
        let c = c0, r = r0, n = 0;
        const sx = Math.sign(dx), sy = Math.sign(dy);
        if (horiz) { while (c !== c1 && n < RAIL.maxDrag) { c += sx; n++; out.push({ c, r }); } while (r !== r1 && n < RAIL.maxDrag) { r += sy; n++; out.push({ c, r }); } }
        else { while (r !== r1 && n < RAIL.maxDrag) { r += sy; n++; out.push({ c, r }); } while (c !== c1 && n < RAIL.maxDrag) { c += sx; n++; out.push({ c, r }); } }
        return out;
    },
    // can a new track tile go here? (existing track / station tiles are fine — they only get connected)
    railTrackTileStatus(c, r) {
        const t = this.railTile(c, r);
        if (t && (t.rail || t.st || t.gate)) return 'existing';
        if (!this.railGroundOk(c, r)) return 'bad';
        if (this.railTileObstructed(c, r)) return 'bad';
        return 'new';
    },
    // the planned connection bits of a drag: tile key -> bits to add (existing tiles included), or null where invalid
    railPlanDrag(path) {
        const plan = new Map(), status = path.map(p => this.railTrackTileStatus(p.c, p.r));
        const side = (a, b) => b.c > a.c ? 1 : (b.c < a.c ? 3 : (b.r > a.r ? 2 : 0));
        const allowed = (p, s) => {
            const t = this.railTile(p.c, p.r);
            if (t && (t.st || t.gate) && !(railAxisBits((t.st || t.gate).axis) & (1 << s))) return false;
            if (t && t.sig && t.rail && !((t.rail.conn || 0) & (1 << s)) && railBits(t.rail.conn || 0) >= 2) return false;   // never branch at a signal
            return true;
        };
        const add = (p, s) => { const k = railKey(p.c, p.r); plan.set(k, (plan.get(k) || 0) | (1 << s)); };
        for (let i = 0; i < path.length; i++) {
            const p = path[i];
            if (!plan.has(railKey(p.c, p.r))) plan.set(railKey(p.c, p.r), 0);
            if (status[i] === 'bad') continue;
            if (i + 1 < path.length && status[i + 1] !== 'bad') {
                const s = side(p, path[i + 1]);
                if (allowed(p, s) && allowed(path[i + 1], railOpp(s))) { add(p, s); add(path[i + 1], railOpp(s)); }
            }
        }
        // new tiles also join neighbours pointing at them; the two ends also join isolated tiles and dead ends straight ahead
        for (let i = 0; i < path.length; i++) {
            if (status[i] !== 'new') continue;
            const p = path[i], isEnd = i === 0 || i === path.length - 1;
            let cont = -1;
            if (isEnd && path.length > 1) cont = i === 0 ? railOpp(side(p, path[1])) : side(path[i - 1], p);
            for (let s = 0; s < 4; s++) {
                const n = this.railTile(p.c + RAIL_DC[s], p.r + RAIL_DR[s]);
                if (!n || !(n.rail || n.st || n.gate)) continue;
                const nbits = n.st || n.gate ? railAxisBits((n.st || n.gate).axis) : (n.rail.conn || 0);
                const pointing = !!(nbits & (1 << railOpp(s)));
                const ok = pointing || (isEnd && (nbits === 0 || (s === cont && railBits(nbits) <= 1) || nbits === (1 << s)));   // ends also continue a dead end whose straight line runs into them
                if (!ok || !allowed(p, s)) continue;
                if (!(n.st || n.gate) || pointing) {
                    if (!pointing && n.sig) continue;
                    add(p, s);
                    add({ c: n.c, r: n.r }, railOpp(s));
                }
            }
        }
        return { plan, status };
    },

    // single-tile pieces: returns { ok, why, ... } for the piece at the mouse position (tile / footprint resolved)
    railPlacementCheck(type, wx, wy) {
        const c = Math.floor(wx / TILE_SIZE), r = Math.floor(wy / TILE_SIZE);
        const rot = this.placementRotation || 0;
        const occupiedByTrain = (cc, rr) => { const o = this._railOcc ? this._railOcc.get(railKey(cc, rr)) : undefined; return o !== undefined && o >= 0; };
        if (type === 'station') {
            const axis = rot % 2 === 1 ? 'v' : 'h', dc = axis === 'h' ? 1 : 0, dr = axis === 'h' ? 0 : 1;
            const tiles = [{ c: c - dc, r: r - dr }, { c, r }, { c: c + dc, r: r + dr }];
            for (const p of tiles) {
                const t = this.railTile(p.c, p.r);
                if (t && (t.st || t.gate || t.sig || t.mod)) return { ok: false, why: 'TILE ALREADY USED BY ANOTHER RAIL PIECE', tiles, axis, c, r };
                if (t && t.rail && ((t.rail.conn || 0) & ~railAxisBits(axis))) return { ok: false, why: 'STATIONS NEED STRAIGHT TRACK IN THEIR DIRECTION (ROTATE WITH R)', tiles, axis, c, r };
                if (!(t && t.rail) && (!this.railGroundOk(p.c, p.r) || this.railTileObstructed(p.c, p.r))) return { ok: false, why: 'INVALID GROUND (WATER, BRIDGE, STRUCTURE OR UNEXPLORED)', tiles, axis, c, r };
                if (occupiedByTrain(p.c, p.r)) return { ok: false, why: 'A TRAIN IS STANDING THERE', tiles, axis, c, r };
            }
            return { ok: true, tiles, axis, c, r, x: c * TILE_SIZE + 16, y: r * TILE_SIZE + 16 };
        }
        if (type === 'station_ext') {
            const t0 = this.railTile(c, r);
            if (t0 && (t0.st || t0.gate || t0.sig || t0.mod)) return { ok: false, why: 'TILE ALREADY USED BY ANOTHER RAIL PIECE', tiles: [{ c, r }], c, r };
            for (let s = 0; s < 4; s++) {
                const n = this.railTile(c + RAIL_DC[s], r + RAIL_DR[s]);
                if (!n || !n.st) continue;
                const st = n.st, axis = st.axis;
                if (!(railAxisBits(axis) & (1 << s))) continue;
                const owner = st.type === 'station' ? st : this.getEntityById(st.stationId);
                if (!owner || owner._removed) continue;
                if (t0 && t0.rail && ((t0.rail.conn || 0) & ~railAxisBits(axis))) return { ok: false, why: 'EXTENDERS NEED STRAIGHT TRACK IN LINE WITH THE PLATFORM', tiles: [{ c, r }], c, r };
                if (!(t0 && t0.rail) && (!this.railGroundOk(c, r) || this.railTileObstructed(c, r))) return { ok: false, why: 'INVALID GROUND', tiles: [{ c, r }], c, r };
                if (occupiedByTrain(c, r)) return { ok: false, why: 'A TRAIN IS STANDING THERE', tiles: [{ c, r }], c, r };
                return { ok: true, tiles: [{ c, r }], axis, stationId: owner.id, c, r, x: c * TILE_SIZE + 16, y: r * TILE_SIZE + 16 };
            }
            return { ok: false, why: 'EXTENDERS GO AT AN END OF A STATION PLATFORM, IN LINE WITH IT', tiles: [{ c, r }], c, r };
        }
        if (type === 'stationmgr') {
            // owner request (after the Formation System Revamp): a 2x1 building lying along the platform's long side —
            // beside an east-west platform it is 2 wide x 1 high (north or south of it), beside a north-south one 1 x 2.
            // The two candidate footprints around the cursor are tried (the one matching R first); any one that
            // touches the long side of a platform running the same way is valid.
            // (the row / column under the cursor first, then the two either side of the nearest tile edge, so a click
            // at the corner — where the old 2x2 manager was placed — still finds the row touching the platform)
            const T = TILE_SIZE;
            const cf = Math.floor(wx / T), rf = Math.floor(wy / T), X = Math.round(wx / T), Y = Math.round(wy / T);
            const uniq = (a) => a.filter((v, i) => a.indexOf(v) === i);
            const hz = uniq([rf, Y - 1, Y]).map(rr => ({ axis: 'h', foot: [{ c: X - 1, r: rr }, { c: X, r: rr }], x: X * T, y: rr * T + 16, fw: 2, fh: 1 }));
            const vt = uniq([cf, X - 1, X]).map(cc => ({ axis: 'v', foot: [{ c: cc, r: Y - 1 }, { c: cc, r: Y }], x: cc * T + 16, y: Y * T, fw: 1, fh: 2 }));
            const cands = (this.placementRotation % 2 === 1) ? vt.concat(hz) : hz.concat(vt);
            const tries = cands.map(k => this.railMgrCheck(k));
            return tries.find(t => t.ok) || tries.find(t => t.touch) || tries[0];
        }
        // owner request (V15 additions): a module over a standing complete train = insert it there (rail-insert.js)
        if (RAIL_MODULES.includes(type)) { const ins = this.railInsertPlan(type, wx, wy); if (ins) return ins; }
        // pieces that sit on one existing straight track tile
        const t = this.railTile(c, r);
        const base = { ok: false, tiles: [{ c, r }], c, r, x: c * TILE_SIZE + 16, y: r * TILE_SIZE + 16 };
        if (!t || !(t.rail || t.st)) return Object.assign(base, { why: 'PLACE IT ON TRACK' });
        const bits = t.st ? railAxisBits(t.st.axis) : (t.rail.conn || 0);
        const axis = bits === 0 ? (rot % 2 === 1 ? 'v' : 'h') : ((bits & 10) && !(bits & 5) ? 'h' : ((bits & 5) && !(bits & 10) ? 'v' : null));
        if (!axis) return Object.assign(base, { why: 'NEEDS A STRAIGHT TRACK TILE (NOT A CURVE OR JUNCTION)' });
        base.axis = axis;
        if (type === 'rail_signal' || type === 'chain_signal') {
            if (t.st || t.gate || t.sig || t.mod) return Object.assign(base, { why: 'SIGNALS GO ON PLAIN TRACK' });
            return Object.assign(base, { ok: true });
        }
        if (type === 'traingate') {
            if (t.st || t.gate || t.sig || t.mod) return Object.assign(base, { why: 'TRAIN GATES GO ON PLAIN TRACK' });
            if (occupiedByTrain(c, r)) return Object.assign(base, { why: 'A TRAIN IS STANDING THERE' });
            return Object.assign(base, { ok: true });
        }
        if (RAIL_MODULES.includes(type)) {
            if (!t.done) return Object.assign(base, { why: 'MODULES NEED FINISHED TRACK' });
            if (t.mod || t.gate || t.sig) return Object.assign(base, { why: 'TILE ALREADY USED' });
            if (occupiedByTrain(c, r)) return Object.assign(base, { why: 'A TRAIN IS STANDING THERE' });
            return Object.assign(base, { ok: true });
        }
        return Object.assign(base, { why: 'INVALID' });
    },

    // one candidate footprint of a 2x1 Station Manager -> { ok, why, foot, x, y, fw, fh, axis, side, stationId, touch }
    railMgrCheck(k) {
        const T = TILE_SIZE, res = Object.assign({ ok: false }, k);
        for (const p of k.foot) { const t = this.railTile(p.c, p.r); if (t && (t.rail || t.st || t.gate)) return Object.assign(res, { why: 'NOT ON TRACK — PLACE IT BESIDE THE PLATFORM' }); }
        if (!this.railMgrGroundOk(k)) return Object.assign(res, { why: 'OBSTRUCTED OR UNEXPLORED' });
        let wrongWay = false;
        for (const p of k.foot) {
            for (let s = 0; s < 4; s++) {
                const n = this.railTile(p.c + RAIL_DC[s], p.r + RAIL_DR[s]);
                if (!n || !n.st) continue;
                if (railAxisBits(n.st.axis) & (1 << s)) continue;   // must touch the LONG side
                if (n.st.axis !== k.axis) { wrongWay = true; continue; }   // and lie along it
                const owner = n.st.type === 'station' ? n.st : this.getEntityById(n.st.stationId);
                if (!owner || owner._removed) continue;
                res.touch = true;
                const taken = this.entities.some(e => e.type === 'stationmgr' && !e._removed && e.stationId === owner.id);
                if (taken) return Object.assign(res, { why: 'THAT STATION ALREADY HAS A MANAGER' });
                return Object.assign(res, { ok: true, stationId: owner.id, side: s });
            }
        }
        return Object.assign(res, { why: wrongWay ? 'TURN IT ALONG THE PLATFORM [R]' : 'MUST TOUCH THE SIDE OF A STATION PLATFORM' });
    },
    // the ground rules of canPlaceBuildingAt for a 2x1 footprint (explored, open, inside the map, bridge limit, no structure)
    railMgrGroundOk(k) {
        const T = TILE_SIZE, hx = k.fw * T / 2, hy = k.fh * T / 2;
        if (k.x - hx < 128 || k.x + hx > MAP_WIDTH - 128 || k.y - hy < 64 || k.y + hy > MAP_HEIGHT - 128) return false;
        for (const p of k.foot) {
            if (!this.fog[p.r] || (this.fog[p.r][p.c] === 0 && !this.cheatOn('noFog'))) return false;
            if (this.blockedGrid[p.r] && this.blockedGrid[p.r][p.c]) return false;
            if (!this.bridgeBuildAllowed(p.c, p.r)) return false;
        }
        for (const e of this.entities) {
            if (e.railFlat || e._removed) continue;
            if (!(e.category === 'building' || e.category === 'hive' || e.category === 'depot' || e.category === 'mercstruct' || e.category === 'fort' || e.category === 'shelter')) continue;
            // circle (the other structure, like canPlaceBuildingAt) against the rectangle (this footprint)
            const qx = Math.max(k.x - hx, Math.min(k.x + hx, e.x)), qy = Math.max(k.y - hy, Math.min(k.y + hy, e.y));
            if (Math.hypot(e.x - qx, e.y - qy) < (e.radius || 16) - 4) return false;
        }
        return true;
    },
    // the entity fields of a 2x1 manager (footprint in tiles, side facing the platform, a circle radius that fits the short side)
    stationMgrShape(fw, fh, side) { return { fw, fh, mgrSide: side, radius: 18 }; },
    // rotation of the 64x32 manager art (drawn with its loading edge at the bottom = facing south)
    stationMgrArtAngle(e) {
        const side = typeof e.mgrSide === 'number' ? e.mgrSide : ((e.fw || 2) >= (e.fh || 2) ? 2 : 1);
        return side === 0 ? Math.PI : (side === 1 ? -Math.PI / 2 : (side === 3 ? Math.PI / 2 : 0));
    },

    // ---- placing blueprints (normal construction: payment / delivery, engineers, Shift queue, Instant Build) ----
    railCreateBlueprint(type, x, y, extra, batch) {
        const def = BUILDING_DEFS[type];
        const pay = this.planSitePayment(x, y, def.scrap, def.fuel, (def.size || 1) * TILE_SIZE / 2);
        if (!pay.mode) return { err: pay.why === 'noeng' ? 'noeng' : 'funds' };
        if (pay.mode === 'direct') this.spendAt({ x, y }, def.scrap, def.fuel);
        const bld = this.createBuilding(type === 'traingate' ? 'gate' : type, x, y, true, extra.rotation || 0);
        Object.assign(bld, extra.fields || {});
        if (type === 'traingate') { bld.railGate = true; bld.name = def.name; bld.maxHp = def.hp; bld.hp = def.hp; }
        if (RAIL_FLAT.has(type)) { bld.railFlat = true; bld.vision = 0; }
        if (RAIL_MODULES.includes(type)) bld.railModule = true;
        bld.tc = Math.floor(x / TILE_SIZE); bld.tr = Math.floor(y / TILE_SIZE);
        this.startConstruction(bld);
        if (type === 'traingate') { bld.buildTime = def.buildTime; }
        if (pay.mode === 'deliver') this.payOrDeliver(bld, def.scrap, def.fuel, 'build', null, batch || {});
        this.railMarkDirty();
        return { bld };
    },
    // after creating the site(s): Instant Build, engineers (selected ones, Shift = queue; else the nearest free one)
    railDispatch(placed, queue) {
        if (!placed.length) return;
        const instant = this.cheatOn('instantBuild');
        for (const b of placed) if (instant && !b.matJob) this.completeConstruction(b, true);
        const todo = placed.filter(b => b.underConstruction);
        if (todo.length) {
            const engs = this.getSelectedMobileForces().filter(u => u.type === 'engineer');
            if (engs.length) {
                const cx = engs.reduce((a, e) => a + e.x, 0) / engs.length, cy = engs.reduce((a, e) => a + e.y, 0) / engs.length;
                if (todo.length > 1 && Math.hypot(todo[todo.length - 1].x - cx, todo[todo.length - 1].y - cy) < Math.hypot(todo[0].x - cx, todo[0].y - cy)) todo.reverse();
                this.issueOrderList(engs, todo.map(b => ({ kind: 'build', bldId: b.id })), queue);
            } else {
                const e = this.autoAssignEngineer(todo[0]);
                if (e && todo.length > 1) this.issueOrderList([e], todo.slice(1).map(b => ({ kind: 'build', bldId: b.id })), true);
            }
        }
        this._navCheckT = 0;
        this.railMarkDirty();
        this.recalcPopulation();
        this.updateSelectionUI();
    },
    // a track drag: new tiles become blueprints (cheap), existing ones only gain the connection bits
    commitRailDrag(path, queue) {
        if (!path || !path.length) return 0;
        const { plan, status } = this.railPlanDrag(path);
        const def = BUILDING_DEFS.rail, placed = [], batch = {};
        let refused = '';
        // existing tiles + neighbours get their new bits first (free)
        for (const [k, bits] of plan) {
            const t = this.railIndex().tiles.get(k);
            if (t && t.rail && bits) t.rail.conn = (t.rail.conn || 0) | bits;
        }
        for (let i = 0; i < path.length; i++) {
            if (status[i] !== 'new') continue;
            const p = path[i], x = p.c * TILE_SIZE + 16, y = p.r * TILE_SIZE + 16;
            const res = this.railCreateBlueprint('rail', x, y, { fields: { conn: plan.get(railKey(p.c, p.r)) || 0, axis0: this.placementRotation % 2 === 1 ? 'v' : 'h' } }, batch);
            if (res.err) { refused = res.err; break; }
            placed.push(res.bld);
            this.railIndex();   // keeps the index current for the next tile's neighbour checks
        }
        this.railMarkDirty();
        if (placed.length) {
            sfx.playRadioAck('build'); sfx.playConstruction();
            this.showRadio(`🛤 ${placed.length}x RAILROAD TRACK ${this.cheatOn('instantBuild') && !placed.some(b => b.matJob) ? 'LAID (INSTANT BUILD)' : 'BLUEPRINT(S) PLACED'} — ${placed.length * def.scrap} SCRAP.`);
        } else if (refused) {
            this.showRadio(refused === 'noeng' ? 'NO ENGINEER AVAILABLE TO DELIVER THE MATERIALS — THE SITE IS OUTSIDE THE STORAGE NETWORK.' : 'INSUFFICIENT SCRAP FOR TRACK.');
            sfx.playRadioAck('alert');
        } else if (!status.includes('existing')) {
            this.showRadio('INVALID TRACK ROUTE — TRACK CANNOT CROSS WATER, BRIDGES, STRUCTURES, WALLS OR UNEXPLORED GROUND.');
            sfx.playRadioAck('alert');
        }
        this.railDispatch(placed, queue);
        return placed.length;
    },
    // every other rail piece: one click = one piece
    tryPlaceRailPiece(wx, wy, queue) {
        const type = this.buildPlacementType;
        const chk = this.railPlacementCheck(type, wx, wy);
        if (!chk.ok) { this.showRadio('🛤 ' + (chk.why || 'INVALID LOCATION') + '.'); sfx.playRadioAck('alert'); return null; }
        const def = BUILDING_DEFS[type];
        if (chk.insert) {   // owner request (V15 additions): a car inserted into a standing train
            const n0 = chk.train.cars.length, at = chk.g;
            const res = this.railInsertCar(type, chk);
            if (res.err) {
                this.showRadio(res.err === 'noeng' ? 'NO ENGINEER AVAILABLE TO DELIVER THE MATERIALS — THE SITE IS OUTSIDE THE STORAGE NETWORK.' : 'INSUFFICIENT SCRAP OR OIL FOR CONSTRUCTION (CONNECTED NETWORK AND DELIVERABLE STOCK).');
                sfx.playRadioAck('alert');
                return null;
            }
            this.spawnImpactParticles(chk.x, chk.y, '#8b949e', 10);
            sfx.playRadioAck('build'); sfx.playConstruction();
            this.showRadio(`🛤 ${res.train.name.toUpperCase()} MAKES ROOM: ${def.name.toUpperCase()} BLUEPRINT AS CAR ${at + 1} OF ${n0 + 1}${res.bld.matJob ? ' · ENGINEER DELIVERY REQUIRED' : ''} — THE TRAIN COUPLES UP WHEN IT IS BUILT.`);
            this.railDispatch([res.bld], queue);
            if (!queue) { this.buildPlacementType = null; this.updateRotateButtonUI(); this.updateCommandGrid(); }
            return res.bld;
        }
        const fields = {};
        let x = chk.x, y = chk.y, rotation = 0;
        if (type === 'station') { fields.axis = chk.axis; fields.tilesOcc = chk.tiles; fields.len = 3; fields.stationName = this.railNextStationName(); }
        else if (type === 'station_ext') { fields.axis = chk.axis; fields.tilesOcc = chk.tiles; fields.stationId = chk.stationId; }
        else if (type === 'stationmgr') { fields.stationId = chk.stationId; fields.rcfg = this.railDefaultCfg(); fields.sup = 0; fields.cargoCapacity = RAIL.mgrAmmoCap; Object.assign(fields, this.stationMgrShape(chk.fw, chk.fh, chk.side)); }
        else if (type === 'traingate') { fields.axis = chk.axis; rotation = chk.axis === 'h' ? 1 : 0; }
        else if (type === 'rail_signal' || type === 'chain_signal') { fields.axis = chk.axis; fields.oneway = null; }
        else if (RAIL_MODULES.includes(type)) { fields.axis = chk.axis; }
        const res = this.railCreateBlueprint(type, x, y, { fields, rotation });
        if (res.err) {
            this.showRadio(res.err === 'noeng' ? 'NO ENGINEER AVAILABLE TO DELIVER THE MATERIALS — THE SITE IS OUTSIDE THE STORAGE NETWORK.' : 'INSUFFICIENT SCRAP OR OIL FOR CONSTRUCTION (CONNECTED NETWORK AND DELIVERABLE STOCK).');
            sfx.playRadioAck('alert');
            return null;
        }
        const bld = res.bld;
        if (type === 'station') bld.radius = 40;
        // a station / gate placed over a track tile keeps it underneath (it reappears if the piece is removed)
        this.spawnImpactParticles(x, y, '#8b949e', 10);
        sfx.playRadioAck('build'); sfx.playConstruction();
        this.showRadio(`🛤 BLUEPRINT PLACED: ${def.name.toUpperCase()}${bld.matJob ? ' · ENGINEER DELIVERY REQUIRED' : ''}.`);
        this.railDispatch([bld], queue);
        if (!queue) { this.buildPlacementType = null; this.updateRotateButtonUI(); this.updateCommandGrid(); }
        return bld;
    },
    railNextStationName() {
        const used = new Set(this.entities.filter(e => e.type === 'station').map(e => e.stationName));
        for (let i = 1; i < 999; i++) { const n = 'Station ' + i; if (!used.has(n)) return n; }
        return 'Station';
    },
    railDefaultCfg() { return { resLoad: true, resUnload: true, ammoLoad: true, ammoUnload: true, units: true, refuel: true }; },

    // a removed rail piece: neighbours lose their bits towards a removed TRACK tile; schedules lose removed stations
    onRailPieceRemoved(e) {
        if (e.type === 'rail') {
            for (let s = 0; s < 4; s++) {
                const n = this.railTile(e.tc + RAIL_DC[s], e.tr + RAIL_DR[s]);
                if (n && n.rail && n.rail !== e) n.rail.conn = (n.rail.conn || 0) & ~(1 << railOpp(s));
            }
        }
        if (e.type === 'station' && this.railStationRemoved) this.railStationRemoved(e);
        if (e.type === 'station' || e.type === 'station_ext') {
            for (const x of this.entities) if (x.type === 'station_ext' && x.stationId === e.id && e.type === 'station') { x.stationId = null; }
        }
        this.railMarkDirty();
    }
});
