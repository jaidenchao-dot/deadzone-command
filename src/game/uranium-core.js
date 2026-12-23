'use strict';
// owner request (V15 — "Make a new special item called uranium core and make one spawn randomly in the north end of the
// city and one around the lab in the new jersey sector. One nuke payload on the bomber now costs one of these uranium
// cores."): the URANIUM CORE.
// ---------------------------------------------------------------------------------------------------------------
// • A special item (SPECIAL_ITEM_DEFS.uranium_core, size 1, infantry only) — picked up, dropped, stored at the HQ and
//   deployed exactly like a HAVOC Core. Two exist per world (`uraniumPlaced`, saved): one on reachable open ground in
//   the northern end of New York (URANIUM.northShare of the city's rows from its northern tip), one near the
//   laboratory of the New Jersey Sector (within URANIUM.labRing tiles of the lab building, reachable over the GW /
//   Riverside bridges). A world without the New Jersey Sector (older layouts) gets only the northern one.
// • An ATOMIC BOMB loaded at an Airbase costs one Uranium Core from HQ Special Items Storage per bomb bought ON TOP of
//   its 6,000 Scrap / 3,000 Oil (owner follow-up: both are required). It is taken when loading starts (bomberStartLoad); an atomic bomb already in
//   an Airbase's bomb storage needs no new core (it was paid for). No core in HQ storage = no atomic bomb.
// • Older saves get their cores on load (unexplored ground preferred, like the HAVOC Cores).
const URANIUM = { northShare: 0.12, labRing: [2, 10], minApart: 600 };

SPECIAL_ITEM_DEFS.uranium_core = {
    name: 'Uranium Core', category: 'Fissile Material', icon: '☢', size: 1, equippable: false,
    desc: 'Shielded canister of weapons-grade uranium — the heart of an atomic bomb. Only two exist: one somewhere in the north of the city, ' +
          'one near the laboratory in the New Jersey Sector. Carry it home and STORE it at the Command Center: every ATOMIC BOMB loaded at an Airbase ' +
          'uses one core from HQ storage. Soldiers carry it (1 size point).',
    compatible(game, ent) { return !!ent && ent.faction === 'player' && ent.category === 'unit' && !ent.isAir && !ent.isSurvivor; },
    incompatibleReason(game, ent) { return ent && ent.category === 'vehicle' ? 'ONLY INFANTRY CAN CARRY A URANIUM CORE' : 'THIS UNIT CANNOT CARRY A URANIUM CORE'; },
    status(game, rec) { return rec.state === 'hq' ? 'READY — ARMS ONE ATOMIC BOMB' : 'STORE AT HQ TO USE'; }
};

defineGameMethods({
    uraniumCoresInHq() {
        const ids = this.hqItems || [];
        return (this.specialItems || []).filter(r => r.type === 'uranium_core' && r.state === 'hq' && ids.includes(r.id));
    },
    // an atomic bomb being bought takes one core out of HQ storage (null = none there)
    takeUraniumCore() {
        const core = this.uraniumCoresInHq()[0];
        if (!core) return null;
        this.consumeItem(core);
        return core;
    },

    // open tiles reachable on foot from the HQ (BFS; bridges excluded as spots, crossed as paths)
    uraniumReachTiles() {
        const hq = this.getHqEntity();
        if (!hq) return [];
        const T = TILE_SIZE, C = MAP_COLS, R = MAP_ROWS;
        const c0 = Math.floor(hq.x / T), r0 = Math.floor(hq.y / T);
        const seen = new Uint8Array(C * R), q = [];
        for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
            const c = c0 + dc, r = r0 + dr;
            if (c < 0 || r < 0 || c >= C || r >= R || !this.isTileOpen(c, r) || seen[r * C + c]) continue;
            seen[r * C + c] = 1; q.push(r * C + c);
        }
        for (let h = 0; h < q.length; h++) {
            const i = q[h], c = i % C, r = (i - c) / C;
            for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nc = c + dc, nr = r + dr;
                if (nc < 0 || nr < 0 || nc >= C || nr >= R) continue;
                const k = nr * C + nc;
                if (seen[k] || !this.isTileOpen(nc, nr)) continue;
                seen[k] = 1; q.push(k);
            }
        }
        return q.filter(i => { const c = i % C, r = (i - c) / C; return !this.terrain || this.terrain[r][c] !== 'bridge'; });
    },

    // the candidate tiles of each spot: 'north' (northern end of New York) / 'lab' (around the New Jersey laboratory)
    uraniumSpots(tiles) {
        const C = MAP_COLS, out = { north: [], lab: [] };
        const ny = tiles.filter(i => { const c = i % C, r = (i - c) / C; return !this.inNjTile(c, r); });
        if (ny.length) {
            let rMin = Infinity, rMax = -Infinity;
            for (const i of ny) { const r = Math.floor(i / C); if (r < rMin) rMin = r; if (r > rMax) rMax = r; }
            const lim = rMin + Math.max(4, (rMax - rMin) * URANIUM.northShare);
            out.north = ny.filter(i => Math.floor(i / C) <= lim);
        }
        const NJ = this.njLayout();
        if (NJ && NJ.lab) {
            const L = NJ.lab;
            out.lab = tiles.filter(i => {
                const c = i % C, r = (i - c) / C;
                if (!this.inNjTile(c, r)) return false;
                const dx = Math.max(L.c - c, 0, c - (L.c + L.w - 1)), dy = Math.max(L.r - r, 0, r - (L.r + L.h - 1));
                const d = Math.max(dx, dy);
                return d >= URANIUM.labRing[0] && d <= URANIUM.labRing[1];
            });
        }
        return out;
    },

    // new game (and older saves on load): one core per spot that has not had its core yet
    placeUraniumCores() {
        if (!this.uraniumPlaced || typeof this.uraniumPlaced !== 'object') this.uraniumPlaced = {};
        const want = ['north'].concat(this.njLayout() ? ['lab'] : []).filter(k => !this.uraniumPlaced[k]);
        if (!want.length || !this.getHqEntity()) return 0;
        const spots = this.uraniumSpots(this.uraniumReachTiles());
        const C = MAP_COLS, T = TILE_SIZE;
        const taken = (this.specialItems || []).filter(r => r.state === 'ground').map(r => ({ x: r.x, y: r.y }));
        let placed = 0;
        for (const k of want) {
            const all = spots[k];
            if (!all || !all.length) continue;
            const hidden = all.filter(i => { const c = i % C, r = (i - c) / C; return !(this.fog[r] && this.fog[r][c] > 0); });
            for (let tries = 0; tries < 300; tries++) {
                const pool = hidden.length && tries < 200 ? hidden : all;
                const i = pool[Math.floor(Math.random() * pool.length)], c = i % C, r = (i - c) / C;
                const x = c * T + 16, y = r * T + 16;
                if (this.wallTiles && this.wallTiles.has(r * C + c)) continue;
                if (taken.some(p => Math.hypot(p.x - x, p.y - y) < 48)) continue;
                const rec = this.createSpecialItem('uranium_core');
                if (!this.spawnItemOnGround(rec, x, y)) { this.specialItems = this.specialItems.filter(q => q !== rec); continue; }
                rec.spot = k;
                this.uraniumPlaced[k] = true;
                taken.push({ x: rec.x, y: rec.y });
                placed++;
                break;
            }
        }
        return placed;
    },

    // a soft green glow around a core lying on the ground (render only)
    renderUraniumGlow(ctx, ent) {
        const p = 0.5 + 0.5 * Math.sin(performance.now() * 0.003 + (ent.id || 0));
        const g = ctx.createRadialGradient(ent.x, ent.y, 2, ent.x, ent.y, 20);
        g.addColorStop(0, `rgba(126, 231, 135, ${0.32 + 0.2 * p})`);
        g.addColorStop(1, 'rgba(126, 231, 135, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(ent.x, ent.y, 20, 0, Math.PI * 2); ctx.fill();
    }
});
