'use strict';
// V11.1: New York map revamp — building filler for the designed island, structural map validation (runs before
// play), bridge records & rendering. The island geometry itself lives in src/data/layouts-nyc.js.
defineGameMethods({
    // ------------------------------------------------------------------ city blocks ------------------------------
    // Fills every grid cell of the nyc layout with rows of buildings separated by one-tile alleys: denser downtown
    // and in Midtown, brownstone rows in the Village and uptown, warehouses along the waterfront. Deterministic per
    // city. Objectives (HQ compound, hives, depots, camps, outposts, shelters, crates) and parks stay clear.
    generateNycBlocks(L, md) {
        let seed = 0x5bd1e995;
        for (const ch of String(md.id || 'manhattan')) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
        const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        const pick = (table) => { let roll = rnd(); for (const [k, w] of table) { roll -= w; if (roll <= 0) return k; } return table[table.length - 1][0]; };
        const reserved = [];
        reserved.push({ c: L.hq.c, r: L.hq.r, rad: 6 });
        reserved.push({ c: L.startDepot.c, r: L.startDepot.r, rad: 2 });
        L.depots.forEach(([c, r]) => reserved.push({ c, r, rad: 2 }));
        L.hives.forEach(h => reserved.push({ c: h.c, r: h.r, rad: 3 }));
        L.outposts.forEach(o => reserved.push({ c: o.c, r: o.r, rad: 3 }));
        L.camps.forEach(cp => reserved.push({ c: cp.c, r: cp.r, rad: 4 }));
        L.shelters.forEach(s => reserved.push({ c: s.c, r: s.r, rad: 2 }));
        L.crates.forEach(([c, r]) => reserved.push({ c, r, rad: 1 }));
        const kc = L.lz.keepClear;
        const isReserved = (c, r) => (c >= kc.c1 && c <= kc.c2 && r >= kc.r1 && r <= kc.r2) || reserved.some(q => Math.max(Math.abs(q.c - c), Math.abs(q.r - r)) <= q.rad);
        // V14 (New Jersey Sector): New York's blocks never pack onto the New Jersey island (it has its own buildings)
        const free = (c, r) => !!(this.terrain[r] && this.terrain[r][c] === 'plaza') && !isReserved(c, r) && !(L.nj && L.nj.isLand(c, r));
        const KINDS = {
            fin:      { city: [['skyscraper', 0.45], ['office', 0.35], ['brownstone', 0.12], ['warehouse', 0.08]], shore: [['warehouse', 0.5], ['office', 0.3], ['skyscraper', 0.1], ['brownstone', 0.1]] },
            village:  { city: [['brownstone', 0.5], ['office', 0.25], ['skyscraper', 0.15], ['warehouse', 0.1]],  shore: [['warehouse', 0.55], ['brownstone', 0.25], ['office', 0.2]] },
            midtown:  { city: [['skyscraper', 0.5], ['office', 0.35], ['brownstone', 0.1], ['warehouse', 0.05]],  shore: [['warehouse', 0.4], ['office', 0.3], ['skyscraper', 0.2], ['brownstone', 0.1]] },
            uptown:   { city: [['brownstone', 0.5], ['office', 0.3], ['skyscraper', 0.12], ['warehouse', 0.08]],  shore: [['warehouse', 0.35], ['brownstone', 0.4], ['office', 0.25]] }
        };
        const SIZES = { skyscraper: [4, 6, 3, 5], office: [4, 6, 3, 5], brownstone: [3, 5, 3, 4], warehouse: [5, 7, 3, 5] };
        const TYPE_WORDS = { skyscraper: ['TOWER', 'PLAZA', 'CENTER', 'SPIRE'], office: ['OFFICES', 'ANNEX', 'HALL', 'BLDG'], brownstone: ['HOUSES', 'FLATS', 'ROW', 'COURT'], warehouse: ['DEPOT', 'WORKS', 'SHEDS', 'YARD'] };
        const pools = {}; for (const z of Object.keys(NYC_NAME_POOLS)) pools[z] = NYC_NAME_POOLS[z].slice();
        const ZR = L.zoneRows || { village: 93, midtown: 37 };   // V14 (world update): the expanded island has its own zone rows
        const zoneOf = (r) => r >= L.canalRow ? 'fin' : (r >= ZR.village ? 'village' : (r >= ZR.midtown ? 'midtown' : 'uptown'));
        const ord = (n) => { const m = n % 100; if (m >= 11 && m <= 13) return 'TH'; switch (n % 10) { case 1: return 'ST'; case 2: return 'ND'; case 3: return 'RD'; default: return 'TH'; } };
        const DOWNTOWN_STREETS = ['PEARL', 'WATER', 'NASSAU', 'BROAD', 'GREENWICH', 'CHURCH', 'CHAMBERS', 'MAIDEN'];
        const label = (kind, c, r) => {
            const pool = pools[zoneOf(r)];
            if (pool.length && (rnd() < 0.35 || r >= L.canalRow)) return pool.shift();          // a landmark of this part of town
            const words = TYPE_WORDS[kind];
            if (r >= L.canalRow) return DOWNTOWN_STREETS[(c + r) % 8] + ' ST ' + words[Math.floor(rnd() * words.length)];
            const n = Math.max(1, Math.round((L.islandRows[1] - r) * 220 / (L.islandRows[1] - L.islandRows[0])));
            const side = c < (L.west[r] + L.east[r]) / 2 ? 'W' : 'E';
            return side + ' ' + n + ord(n) + ' ST ' + words[Math.floor(rnd() * words.length)];
        };
        const out = [];
        for (const blk of L.cityBlocks) {
            let c0 = L.cols, c1 = -1, r0 = L.rows, r1 = -1;
            for (let r = blk.r0; r <= blk.r1; r++) for (let c = blk.c0; c <= blk.c1; c++) if (free(c, r)) { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; }
            if (c1 - c0 + 1 < 3 || r1 - r0 + 1 < 3) continue;
            const rMid = Math.floor((r0 + r1) / 2);
            const shore = (c0 - L.west[rMid] < 9) || (L.east[rMid] - c1 < 9);
            const zone = zoneOf(r0);
            const table = KINDS[zone][shore ? 'shore' : 'city'];
            const gapP = zone === 'fin' || zone === 'midtown' ? 0.05 : (zone === 'village' ? 0.12 : 0.15);
            const placed = [];
            const overlaps = (c, r, w, h) => placed.some(p => c < p.c + p.w + 1 && c + w + 1 > p.c && r < p.r + p.h + 1 && r + h + 1 > p.r);
            // rows of buildings back to back across a one-tile alley: 1 row in shallow blocks, 2 in deep ones
            const H = r1 - r0 + 1;
            const rowHs = H <= 5 ? [H] : (H <= 7 ? [3, H - 4] : [Math.floor((H - 1) / 2), H - 1 - Math.floor((H - 1) / 2)]);
            let y = r0;
            // each row is packed deliberately: the width is split into slots (one-tile alleys between them), every
            // slot takes a building of the zone's mix, and now and then a slot is left as a courtyard / parking lot
            const W = c1 - c0 + 1;
            for (const rowH of rowHs) {
                if (y + 2 > r1 || rowH < 3) break;
                const n = Math.max(1, Math.round(W / 5.5));
                const base = Math.floor((W - (n - 1)) / n);
                let extra = (W - (n - 1)) - base * n;
                let x = c0, any = false;
                for (let s = 0; s < n; s++) {
                    const w0 = base + (extra > 0 ? 1 : 0); if (extra > 0) extra--;
                    const slotX = x; x += w0 + 1;
                    if (w0 < 3) continue;
                    if (rnd() < gapP) continue;                                               // courtyard / parking lot
                    const kind = pick(table);
                    const [, , hMin, hMax] = SIZES[kind];
                    const h = Math.min(rowH, Math.max(hMin, hMax - (rnd() < 0.3 ? 1 : 0)), r1 - y + 1);
                    if (h < 3) continue;
                    // shrink / slide the footprint until it fits the (possibly shore-shaped) block interior
                    let fit = null;
                    for (let ww = w0; ww >= 3 && !fit; ww--) for (let hh = h; hh >= 3 && !fit; hh--) for (let dx = 0; dx + ww <= w0 && !fit; dx++) {
                        const cx = slotX + dx;
                        let ok = !overlaps(cx, y, ww, hh);
                        for (let rr = y; rr < y + hh && ok; rr++) for (let cc = cx; cc < cx + ww; cc++) if (!free(cc, rr)) { ok = false; break; }
                        if (ok) fit = [cx, ww, hh];
                    }
                    if (!fit) continue;
                    const [bx, w, hh] = fit;
                    const pal = KIND_PALETTES[kind][Math.floor(rnd() * KIND_PALETTES[kind].length)];
                    const hPx = kind === 'skyscraper' ? 24 + Math.floor(rnd() * 11) : (kind === 'office' ? 12 + Math.floor(rnd() * 11) : (kind === 'brownstone' ? 9 + Math.floor(rnd() * 6) : 11 + Math.floor(rnd() * 4)));
                    const b = { c: bx, r: y, w, h: hh, kind, label: label(kind, bx, y), wall: pal[0], roof: pal[1], hPx };
                    placed.push(b); out.push(b); any = true;
                }
                y += rowH + 1;
                if (!any) break;
            }
        }
        return out;
    },

    // ------------------------------------------------------------------ validation ------------------------------
    // Structural checks on the generated standard map (nyc layout): road network connectivity, no road touching
    // water outside a bridge approach, no dead ends except at the bridge checkpoints, every bridge continuous from
    // its island street to its checkpoint, structures on dry open ground, the HQ on open ground near the southern
    // end, and every objective reachable on foot from the HQ. Result in `this.mapReport`; issues are logged.
    validateStandardMap() {
        const L = this.layout, issues = [], cols = MAP_COLS, rows = MAP_ROWS;
        const t = (c, r) => (this.terrain[r] || [])[c];
        const isRoad = (c, r) => { const v = t(c, r); return v === 'road' || v === 'bridge'; };
        const n4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const inRect = (q, c, r) => c >= q.c0 && c <= q.c1 && r >= q.r0 && r <= q.r1;
        const inBridgeZone = (c, r) => L.bridges.some(b => inRect({ c0: Math.min(b.deck.c0, b.plaza.c0, b.entry.c) - 1, c1: Math.max(b.deck.c1, b.plaza.c1, b.entry.c) + 1, r0: Math.min(b.deck.r0, b.plaza.r0, b.entry.r) - 1, r1: Math.max(b.deck.r1, b.plaza.r1, b.entry.r) + 1 }, c, r));
        // 1. road tiles: connectivity, water contact, dead ends
        let roadCount = 0, start = null, waterContact = 0, deadEnds = 0;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            if (!isRoad(c, r)) continue;
            roadCount++;
            if (!start) start = [c, r];
            let nb = 0, water = false, cp = false;
            for (const [dc, dr] of n4) { const v = t(c + dc, r + dr); if (v === 'road' || v === 'bridge') nb++; if (v === 'water') water = true; if (v === 'checkpoint') cp = true; }
            if (water && t(c, r) === 'road' && !inBridgeZone(c, r)) waterContact++;
            if (nb <= 1 && !cp) deadEnds++;
        }
        if (waterContact) issues.push(`${waterContact} road tile(s) end against water outside a bridge approach`);
        if (deadEnds) issues.push(`${deadEnds} dead-end road tile(s) away from the bridge checkpoints`);
        const seen = new Uint8Array(cols * rows);
        const flood = (sc, sr, pass) => { let n = 0; const st = [[sc, sr]]; seen[sr * cols + sc] = 1; while (st.length) { const [c, r] = st.pop(); n++; for (const [dc, dr] of n4) { const cc = c + dc, rr = r + dr; if (cc < 0 || rr < 0 || cc >= cols || rr >= rows || seen[rr * cols + cc] || !pass(cc, rr)) continue; seen[rr * cols + cc] = 1; st.push([cc, rr]); } } return n; };
        const roadReach = start ? flood(start[0], start[1], isRoad) : 0;
        if (roadReach !== roadCount) issues.push(`road network is split: ${roadCount - roadReach} of ${roadCount} road tiles are disconnected`);
        // 2. bridges (V11.2: exactly 10 — 1 north, 4 west, 5 east — every island end on a deck tile beside dry land)
        if (L.bridges.length !== 10) issues.push(`expected 10 bridges, found ${L.bridges.length}`);
        if (L.id === 'nyc2' || L.id === 'nyc3' || L.id === 'nyc4') {
            const n = (d) => L.bridges.filter(b => b.dir === d).length;
            if (n('N') !== 1 || n('W') !== 4 || n('E') !== 5) issues.push(`bridge distribution is ${n('N')} N / ${n('W')} W / ${n('E')} E (expected 1 / 4 / 5)`);
        }
        for (const b of L.bridges) {
            if (b.islandEnd) {
                const ie = b.islandEnd;
                const landBeside = n4.some(([dc, dr]) => L.land(ie.c + dc, ie.r + dr));
                if (t(ie.c, ie.r) !== 'bridge' || !landBeside) issues.push(`${b.name}: island end ${ie.c},${ie.r} is not a deck tile touching the island`);
                // V14 fix: a New Jersey link bridge is buildable over its whole deck; every other bridge keeps the midpoint
                if (b.njLink) { for (let r = b.deck.r0; r <= b.deck.r1; r++) for (let c = b.deck.c0; c <= b.deck.c1; c++) if (!this.bridgeBuildAllowed(c, r)) { issues.push(`${b.name}: link deck tile ${c},${r} is not buildable`); r = b.deck.r1 + 1; break; } }
                else if (!this.bridgeBuildAllowed(ie.c, ie.r) || this.bridgeBuildAllowed(b.exit.c, b.exit.r)) issues.push(`${b.name}: construction boundary is inverted`);
            }
            for (let r = b.deck.r0; r <= b.deck.r1; r++) for (let c = b.deck.c0; c <= b.deck.c1; c++) if (t(c, r) !== 'bridge') { issues.push(`${b.name}: deck tile ${c},${r} is ${t(c, r)}`); r = b.deck.r1 + 1; break; }
            if (!isRoad(b.entry.c, b.entry.r) || !L.land(b.entry.c, b.entry.r)) issues.push(`${b.name}: island entry ${b.entry.c},${b.entry.r} is not an island road`);
            if (!isRoad(b.exit.c, b.exit.r)) issues.push(`${b.name}: far end ${b.exit.c},${b.exit.r} is not a road`);
            if (b.checkpoint) for (let r = b.checkpoint.r0; r <= b.checkpoint.r1; r++) for (let c = b.checkpoint.c0; c <= b.checkpoint.c1; c++) if (t(c, r) !== 'checkpoint' || !this.blockedGrid[r][c]) issues.push(`${b.name}: checkpoint ${c},${r} is open`);
            // V14 (New Jersey Sector): a link bridge ends on the island's street network (no checkpoint)
            if (b.njLink && !(L.nj && L.nj.isLand(b.exit.c, b.exit.r))) issues.push(`${b.name}: does not land on the New Jersey island`);
            seen.fill(0);
            const span = flood(b.entry.c, b.entry.r, isRoad);
            if (!seen[b.exit.r * cols + b.exit.c]) issues.push(`${b.name}: no road path from the island to its far end (${span} tiles reached)`);
        }
        // 3. structures: never on water / roads / bridges, never overlapping each other
        for (const s of this.cityStructures) {
            for (let r = s.r; r < s.r + s.h; r++) for (let c = s.c; c < s.c + s.w; c++) { const v = t(c, r); if (v === 'water' || v === 'road' || v === 'bridge' || v === 'quay' || v === 'mainland' || v === undefined) { issues.push(`structure ${s.label} covers ${v} at ${c},${r}`); r = s.r + s.h; break; } }
        }
        for (let i = 0; i < this.cityStructures.length; i++) for (let j = i + 1; j < this.cityStructures.length; j++) {
            const a = this.cityStructures[i], b = this.cityStructures[j];
            if (a.c < b.c + b.w && a.c + a.w > b.c && a.r < b.r + b.h && a.r + a.h > b.r) { issues.push(`structures overlap: ${a.label} / ${b.label}`); break; }
        }
        // 4. the HQ: open ground, not a road, in the southern end of the island, with the coordinate origin on it
        const hq = L.hq, hqTile = t(hq.c, hq.r);
        if (hqTile !== 'plaza' || this.blockedGrid[hq.r][hq.c]) issues.push(`HQ tile ${hq.c},${hq.r} is ${hqTile}`);
        if ((hq.r - L.islandRows[0]) / (L.islandRows[1] - L.islandRows[0]) < 0.85) issues.push('HQ is not near the southern end of the island');
        // 5. island land is one piece and every objective is reachable on foot from the HQ
        seen.fill(0);
        const open = (c, r) => !this.blockedGrid[r][c] && L.land(c, r);
        flood(hq.c, hq.r, open);
        const reach = (c, r, what) => { const q = this.findOpenTileNear(c, r, 4); if (!q || !seen[q.r * cols + q.c]) issues.push(`${what} at ${c},${r} is not reachable from the HQ`); };
        L.hives.forEach(h => reach(h.c, h.r, 'hive ' + h.label));
        L.depots.forEach(([c, r]) => reach(c, r, 'depot'));
        L.camps.forEach(cp => reach(cp.c, cp.r, 'camp ' + cp.name));
        L.outposts.forEach(o => reach(o.c, o.r, 'outpost ' + o.name));
        L.shelters.forEach(s => reach(s.c, s.r, 'shelter ' + s.label));
        L.bridges.forEach(b => reach(b.entry.c, b.entry.r, b.name + ' entry'));
        let landTiles = 0, unreachableLand = 0;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (open(c, r)) { landTiles++; if (!seen[r * cols + c]) unreachableLand++; }
        if (unreachableLand > landTiles * 0.004) issues.push(`${unreachableLand} open island tiles are cut off from the HQ`);
        // V14 (New Jersey Sector): the island is reached on foot over its bridges; every objective there too
        let njTiles = 0, njCut = 0;
        if (L.nj) {
            const NJ = L.nj;
            seen.fill(0);
            flood(hq.c, hq.r, (c, r) => !this.blockedGrid[r][c]);
            const reachNj = (c, r, what) => { const q = this.findOpenTileNear(c, r, 4); if (!q || !seen[q.r * cols + q.c]) issues.push(`New Jersey: ${what} at ${c},${r} is not reachable from the HQ`); };
            reachNj(NJ.hive.c, NJ.hive.r, 'hive');
            NJ.oil.forEach(([c, r]) => reachNj(c, r, 'oil deposit'));
            NJ.depots.forEach(([c, r]) => reachNj(c, r, 'depot'));
            NJ.sams.forEach(s => reachNj(s.c, s.r, s.name));
            reachNj(NJ.lab.c + Math.floor(NJ.lab.w / 2), NJ.lab.r + NJ.lab.h + 1, 'laboratory forecourt');
            for (let r = NJ.bbox.r0; r <= NJ.bbox.r1; r++) for (let c = NJ.bbox.c0; c <= NJ.bbox.c1; c++) if (NJ.isLand(c, r) && !this.blockedGrid[r][c]) { njTiles++; if (!seen[r * cols + c]) njCut++; }
            if (njCut > njTiles * 0.01) issues.push(`New Jersey: ${njCut} open tiles are cut off from the HQ`);
        }
        const report = { ok: issues.length === 0, issues, roadTiles: roadCount, bridges: L.bridges.length, structures: this.cityStructures.length, openTiles: landTiles, cutOff: unreachableLand, njTiles, njCut };
        if (!report.ok) console.warn('[DEADZONE] map validation:', issues);
        this.mapReport = report;
        return report;
    },

    // ------------------------------------------------------------------ bridge data (for future region modes) ---
    bridgeRoutes() { return (this.layout && this.layout.bridges) ? this.layout.bridges.map(b => ({ id: b.id, name: b.name, dest: b.dest, route: b.route, dir: b.dir, lanes: b.lanes, entry: b.entry, exit: b.exit })) : []; },
    bridgeAtTile(c, r) { const L = this.layout; if (!L || !L.bridges) return null; return L.bridges.find(b => c >= Math.min(b.deck.c0, b.plaza.c0) && c <= Math.max(b.deck.c1, b.plaza.c1) && r >= Math.min(b.deck.r0, b.plaza.r0) && r <= Math.max(b.deck.r1, b.plaza.r1)) || null; },

    // ------------------------------------------------------------------ V11.2: bridge construction boundary ------
    // The player may build on a bridge only from its island end up to and including the midpoint of the deck; the
    // far half of the deck and the toll plaza beyond it are off limits (this boundary carries a later game mechanic).
    // `k` = deck tiles from the island end (0 = first deck tile), `maxK` = the last tile that may be built on.
    // V14 fix (owner): the two bridges that link New York to the New Jersey island (`b.njLink` — GW and Riverside)
    // have NO midpoint limit: their whole deck is buildable (structures, walls and railway track). The other 8 keep it.
    bridgeBuildLimit(c, r) {
        const b = this.bridgeAtTile(c, r);
        if (!b) return null;
        const k = b.dir === 'E' ? c - b.deck.c0 : (b.dir === 'W' ? b.deck.c1 - c : b.deck.r1 - r);
        if (b.njLink) return { bridge: b, k, maxK: Infinity, allowed: true, open: true };
        const maxK = Math.floor((b.length - 1) / 2);
        return { bridge: b, k, maxK, allowed: k >= 0 && k <= maxK };
    },
    // V14 fix: a deck tile of a New Jersey link bridge (railway track may go there)
    // (its deck, plaza, and the ramp tiles beside the deck that are drawn as bridge where water touches them — up to 5 tiles
    // past either end along the bridge's axis)
    isOpenBridgeTile(c, r) {
        const L = this.layout; if (!L || !L.bridges) return false;
        for (const b of L.bridges) {
            if (!b.njLink) continue;
            const h = b.dir !== 'N', p = 5;
            const c0 = Math.min(b.deck.c0, b.plaza.c0) - (h ? p : 0), c1 = Math.max(b.deck.c1, b.plaza.c1) + (h ? p : 0);
            const r0 = Math.min(b.deck.r0, b.plaza.r0) - (h ? 0 : p), r1 = Math.max(b.deck.r1, b.plaza.r1) + (h ? 0 : p);
            if (c >= c0 && c <= c1 && r >= r0 && r <= r1) return true;
        }
        return false;
    },

    bridgeBuildAllowed(c, r) { const q = this.bridgeBuildLimit(c, r); return !q || q.allowed; },

    // the boundary as a world-space segment across the deck (drawn while something is being placed near a bridge)
    bridgeBoundaryLine(b) {
        const T = TILE_SIZE, maxK = Math.floor((b.length - 1) / 2);
        if (b.dir === 'E') { const x = (b.deck.c0 + maxK + 1) * T; return { x0: x, y0: b.deck.r0 * T, x1: x, y1: (b.deck.r1 + 1) * T }; }
        if (b.dir === 'W') { const x = (b.deck.c1 - maxK) * T; return { x0: x, y0: b.deck.r0 * T, x1: x, y1: (b.deck.r1 + 1) * T }; }
        const y = (b.deck.r1 - maxK) * T; return { x0: b.deck.c0 * T, y0: y, x1: (b.deck.c1 + 1) * T, y1: y };
    },

    // While a structure is being placed within a few tiles of a bridge, its midpoint boundary is drawn across the deck
    // (red dashed line + label) and the forbidden half is tinted — nothing is drawn otherwise, so decks stay clean.
    renderBridgeBoundaries(ctx) {
        const L = this.layout;
        if (!L || !L.bridges) return;
        const T = TILE_SIZE, mc = Math.floor(this.mouseWorld.x / T), mr = Math.floor(this.mouseWorld.y / T);
        for (const b of L.bridges) {
            if (b.njLink) continue;   // V14 fix: no limit on the New Jersey link bridges
            const c0 = Math.min(b.deck.c0, b.plaza.c0) - 6, c1 = Math.max(b.deck.c1, b.plaza.c1) + 6, r0 = Math.min(b.deck.r0, b.plaza.r0) - 6, r1 = Math.max(b.deck.r1, b.plaza.r1) + 6;
            if (mc < c0 || mc > c1 || mr < r0 || mr > r1) continue;
            const ln = this.bridgeBoundaryLine(b), horiz = b.dir !== 'N';
            // forbidden half of the deck (plus the toll plaza) tinted
            ctx.fillStyle = 'rgba(248, 81, 73, 0.14)';
            if (b.dir === 'E') ctx.fillRect(ln.x0, b.deck.r0 * T, (b.plaza.c1 + 1) * T - ln.x0, (b.deck.r1 - b.deck.r0 + 1) * T);
            else if (b.dir === 'W') ctx.fillRect(b.plaza.c0 * T, b.deck.r0 * T, ln.x0 - b.plaza.c0 * T, (b.deck.r1 - b.deck.r0 + 1) * T);
            else ctx.fillRect(b.deck.c0 * T, b.plaza.r0 * T, (b.deck.c1 - b.deck.c0 + 1) * T, ln.y0 - b.plaza.r0 * T);
            ctx.strokeStyle = '#f85149'; ctx.lineWidth = 3; ctx.setLineDash([10, 6]);
            ctx.beginPath(); ctx.moveTo(ln.x0, ln.y0); ctx.lineTo(ln.x1, ln.y1); ctx.stroke(); ctx.setLineDash([]);
            ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = '#ff7b72';
            const label = 'MIDPOINT — NO CONSTRUCTION BEYOND';
            if (horiz) ctx.fillText(label, ln.x0 - 70, ln.y0 - 6); else ctx.fillText(label, ln.x1 + 6, ln.y0 + 4);
        }
    },

    // ------------------------------------------------------------------ rendering -------------------------------
    // Draws the structure of every bridge in view: a dark side face & piers under the deck's near edge (the game's
    // 2.5D buildings show their south face the same way), a shadow on the water, guard rails along both deck edges,
    // suspension towers with cables on the long bridges, and the quarantine checkpoint sign at the far end.
    renderBridges(ctx, x0, y0, x1, y1) {
        const L = this.layout;
        if (!L || !L.bridges) return;
        const T = TILE_SIZE;
        for (const b of L.bridges) {
            const d = b.deck;
            const bx = d.c0 * T, by = d.r0 * T, bw = (d.c1 - d.c0 + 1) * T, bh = (d.r1 - d.r0 + 1) * T;
            const px0 = Math.min(bx, b.plaza.c0 * T), px1 = Math.max(bx + bw, (b.plaza.c1 + 1) * T);
            const py0 = Math.min(by, b.plaza.r0 * T), py1 = Math.max(by + bh, (b.plaza.r1 + 1) * T);
            if (px1 < x0 - 80 || px0 > x1 + 80 || py1 < y0 - 120 || py0 > y1 + 80) continue;
            let seen = this.fogRevealed();   // V11.2: the Fog of War cheat shows every bridge
            for (let r = d.r0; r <= d.r1 && !seen; r++) for (let c = d.c0; c <= d.c1; c++) if (this.fog[r] && this.fog[r][c] > 0) { seen = true; break; }
            if (!seen) continue;
            const horiz = b.dir !== 'N';
            // shadow on the water & the deck's side face with piers
            ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
            ctx.fillRect(bx + 6, by + bh, bw, 10);
            ctx.fillStyle = '#2a2f36';
            ctx.fillRect(bx, by + bh - 1, bw, 6);
            ctx.fillStyle = '#1b1f25';
            for (const p of b.piers) {
                const pxp = p.c * T, pyp = p.r * T;
                if (horiz) { ctx.fillRect(pxp + 10, by + bh + 2, 12, 12); ctx.fillStyle = '#0d1a26'; ctx.fillRect(pxp + 8, by + bh + 12, 16, 4); ctx.fillStyle = '#1b1f25'; }
                else { ctx.fillRect(bx - 4, pyp + 8, 4, 14); ctx.fillRect(bx + bw, pyp + 8, 4, 14); }
            }
            // guard rails along both outer edges
            ctx.fillStyle = '#9aa3ad';
            if (horiz) { ctx.fillRect(bx, by, bw, 2); ctx.fillRect(bx, by + bh - 3, bw, 2); ctx.fillStyle = '#c9d1d9'; for (let x = bx; x < bx + bw; x += 16) { ctx.fillRect(x, by - 2, 2, 5); ctx.fillRect(x, by + bh - 4, 2, 5); } }
            else { ctx.fillRect(bx, by, 2, bh); ctx.fillRect(bx + bw - 2, by, 2, bh); ctx.fillStyle = '#c9d1d9'; for (let y = by; y < by + bh; y += 16) { ctx.fillRect(bx - 1, y, 4, 2); ctx.fillRect(bx + bw - 3, y, 4, 2); } }
            // suspension towers & cables
            if (b.towers.length === 2) {
                const towerH = 46;
                const tops = [];
                for (const tw of b.towers) {
                    const tx = tw.c * T, ty = tw.r * T;
                    if (horiz) {
                        for (const ey of [by, by + bh - 8]) {
                            ctx.fillStyle = '#3b4652'; ctx.fillRect(tx + 8, ey - towerH, 16, towerH + 8);
                            ctx.fillStyle = '#56606c'; ctx.fillRect(tx + 8, ey - towerH, 6, towerH + 8);
                            ctx.fillStyle = '#242b33'; ctx.fillRect(tx + 8, ey - towerH + 14, 16, 4); ctx.fillRect(tx + 8, ey - towerH + 30, 16, 4);
                            ctx.fillStyle = (Math.floor(performance.now() / 700) % 2 === 0) ? '#f85149' : '#5a1e1e'; ctx.fillRect(tx + 14, ey - towerH - 3, 4, 3);
                        }
                        tops.push({ x: tx + 16, yTop: by - towerH, yBot: by + bh - 8 - towerH });
                    } else {
                        for (const ex of [bx - 4, bx + bw - 12]) {
                            ctx.fillStyle = '#3b4652'; ctx.fillRect(ex, ty - towerH + 8, 16, towerH + 16);
                            ctx.fillStyle = '#56606c'; ctx.fillRect(ex, ty - towerH + 8, 6, towerH + 16);
                            ctx.fillStyle = (Math.floor(performance.now() / 700) % 2 === 0) ? '#f85149' : '#5a1e1e'; ctx.fillRect(ex + 6, ty - towerH + 5, 4, 3);
                        }
                        tops.push({ y: ty + 16, xL: bx + 4, xR: bx + bw - 4, top: ty - towerH + 8 });
                    }
                }
                ctx.strokeStyle = 'rgba(201, 209, 217, 0.55)';
                ctx.lineWidth = 1.5;
                if (horiz) {
                    const [a, z] = tops;
                    for (const [yA, yZ, yDeck] of [[a.yTop, z.yTop, by], [a.yBot, z.yBot, by + bh - 3]]) {
                        ctx.beginPath();
                        ctx.moveTo(bx, yDeck); ctx.quadraticCurveTo((bx + a.x) / 2, yA + 6, a.x, yA);
                        ctx.quadraticCurveTo((a.x + z.x) / 2, yDeck - 6, z.x, yZ);
                        ctx.quadraticCurveTo((z.x + bx + bw) / 2, yZ + 6, bx + bw, yDeck);
                        ctx.stroke();
                        ctx.strokeStyle = 'rgba(201, 209, 217, 0.28)';
                        for (let x = bx + 8; x < bx + bw; x += 16) {
                            let yc;
                            if (x < a.x) { const k = (x - bx) / (a.x - bx); yc = yDeck + (yA - yDeck) * k * k; }
                            else if (x < z.x) { const k = (x - a.x) / (z.x - a.x); yc = yA + (yDeck - 6 - yA) * 4 * k * (1 - k) * 0.5; }
                            else { const k = (x - z.x) / (bx + bw - z.x); yc = yZ + (yDeck - yZ) * k * k; }
                            ctx.beginPath(); ctx.moveTo(x, yc); ctx.lineTo(x, yDeck); ctx.stroke();
                        }
                        ctx.strokeStyle = 'rgba(201, 209, 217, 0.55)';
                    }
                } else {
                    const [a, z] = tops;
                    for (const x of [a.xL, a.xR]) {
                        ctx.beginPath();
                        ctx.moveTo(x, by); ctx.lineTo(x + (x === a.xL ? -4 : 4), a.top); ctx.lineTo(x, (a.y + z.y) / 2); ctx.lineTo(x + (x === a.xL ? -4 : 4), z.top); ctx.lineTo(x, by + bh);
                        ctx.stroke();
                    }
                }
            }
            // quarantine checkpoint sign at the far end (toll plaza / map boundary)
            const cp = b.checkpoint;
            if (!cp) {   // V14 (New Jersey Sector): a link bridge lands on the island — a hazard sign at its far end instead
                const lx = d.c0 * T + 6, ly = by - 8;
                if ((this.fogRevealed() || (this.fog[d.r0] && this.fog[d.r0][d.c0] > 0)) && lx > x0 - 300 && lx < x1 + 300 && ly > y0 - 200 && ly < y1 + 200) {
                    ctx.save();
                    ctx.font = 'bold 13px VT323, monospace'; ctx.textAlign = 'left';
                    ctx.fillStyle = 'rgba(255, 209, 102, 0.85)';
                    ctx.fillText(b.name, lx, ly - 24); ctx.fillText(`${b.route} → ${b.dest}`, lx, ly - 12);
                    ctx.fillStyle = 'rgba(190, 230, 90, 0.9)'; ctx.fillText('☢ RADIOACTIVE TERRITORY AHEAD', lx, ly);
                    ctx.restore();
                }
                continue;
            }
            const sx = cp.c0 * T, sy = cp.r0 * T;
            if ((this.fogRevealed() || (this.fog[cp.r0] && this.fog[cp.r0][cp.c0] > 0)) && sx > x0 - 300 && sx < x1 + 300 && sy > y0 - 200 && sy < y1 + 200) {
                ctx.save();
                ctx.font = 'bold 13px VT323, monospace';
                ctx.fillStyle = 'rgba(255, 209, 102, 0.85)';
                const text1 = `${b.name}`, text2 = `${b.route} → ${b.dest}`, text3 = 'QUARANTINE CHECKPOINT — ROUTE CLOSED';
                let lx, ly;
                if (b.dir === 'E') { lx = (b.plaza.c0 + 1) * T; ly = (b.plaza.r0) * T - 6; ctx.textAlign = 'left'; }
                else if (b.dir === 'W') { lx = (b.plaza.c1) * T; ly = (b.plaza.r0) * T - 6; ctx.textAlign = 'right'; }
                else { lx = (b.deck.c1 + 1) * T + 10; ly = (b.deck.r0 + 1) * T + 24; ctx.textAlign = 'left'; }
                ctx.fillText(text1, lx, ly - 24); ctx.fillText(text2, lx, ly - 12);
                ctx.fillStyle = 'rgba(255, 123, 114, 0.85)'; ctx.fillText(text3, lx, ly);
                ctx.restore();
            }
        }
    }
});
