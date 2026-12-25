'use strict';
// V15 (new infected): THE ALPHA — a rare infected that leads a horde.
//
// It builds on the systems that already exist: the horde it leads is an ordinary wave group (waves.js) whose record
// carries `alphaId`. While that Alpha lives the group is led:
//   * MOVES AS ONE — members keep to their place in the horde and ignore everything that is not right in front of them
//     (`alphaDiscipline`), sleepers along the way are swept up, helicopters do not lure them away;
//   * GOES AROUND KILL ZONES — the route comes from a flood over the nav grid (`alphaPlan`) in which every tile covered
//     by the player's guns, and every place where infected have been dying lately, costs more (`alphaDanger`);
//   * GOES FOR WEAK POINTS — the same flood picks the objective: gates, storage depots and collectors first, always
//     weighed against how dangerous they are to reach. Walls are the last resort of a base without any opening.
// Killing the Alpha breaks the group (`breakAlphaHorde`): it is stunned for a moment, then runs at the HQ like any mob,
// straight through the guns.
//
// Two ways to meet one: at the head of a surge (from wave ALPHA.fromWave), or asleep in the city — it wakes on a hive
// alert / a sighting / a hit and gathers the sleepers around it into a horde of its own.

const ALPHA = {
    fromWave: 4,             // first surge that may be led
    waveChance: 0.35, waveStep: 0.05, waveMax: 0.75,   // chance per surge (one Alpha at most)
    birth: 0.012,            // share of hive births (after wave fromWave)
    ambientMax: 2,           // living Alphas outside surges
    rallyR: 300, rallyMin: 5, rallyMax: 24,            // sleepers it gathers when it wakes
    sweepR: 200, sweepMax: 16, sweepEvery: 1.5,        // sleepers swept up on the march
    cell: 2,                 // danger grid cell (tiles)
    dangerEvery: 3,          // s between danger grid refreshes (only while a plan is needed)
    dangerCost: 1.3, dangerCap: 9,                     // extra cost per danger point and tile · cap
    heatLife: 70, heatKill: 0.8,                       // memory of where infected died
    replan: 10, replanFire: 4,                         // s between route checks · sooner when the horde takes heavy fire
    maxExpand: 45000,
    dwell: 5,                // …and the danger at the objective itself counts this many tiles more (the horde stands there for a while)
    keepBias: 1.25,          // the current objective is kept unless something is clearly better
    assaultPath: 260,        // px of route left when the horde breaks into the assault
    assaultMax: 40,          // s of assault without hurting the objective before it looks for another one
    marchReach: 70, assaultReach: 48,                  // px: how close an enemy must be for a led infected to turn on it
    holdBack: 140, holdMin: 6,                         // the Alpha stays this far behind the front while its horde is this big
    daze: 2.6                // s of confusion when it dies
};
// how attractive a structure is (higher = worth a longer / more dangerous way)
const ALPHA_WEAK = { gate: 1.3, storage: 1.45, collector: 1.15, silo: 1.0, airbase: 1.0, housing: 1.0, hq: 0.7 };
const ALPHA_WEAK_OTHER = 0.85;
// how much a gun is feared (per overlapping weapon)
const ALPHA_FEAR = { turret: 1.6, spec: { normal: 2, minigun: 2.6, sniper: 1.6, laser: 2.2 }, artillery: 0.5, tower: 0, vehicle: 1.1, armor: 1.8, unit: 0.3 };

// binary heap over typed arrays, shared by the Alpha's flood and the Climber's route search (never used at the same time)
class InfectedHeap {
    constructor(n) { this.I = new Int32Array(n); this.F = new Float32Array(n); this.n = 0; this.cap = n; }
    clear() { this.n = 0; }
    push(i, f) {
        if (this.n >= this.cap) return;
        const I = this.I, F = this.F;
        let k = this.n++;
        while (k > 0) { const p = (k - 1) >> 1; if (F[p] <= f) break; I[k] = I[p]; F[k] = F[p]; k = p; }
        I[k] = i; F[k] = f;
    }
    pop() {
        const I = this.I, F = this.F, top = I[0], li = I[--this.n], lf = F[this.n], n = this.n;
        let k = 0;
        while (true) {
            let c = 2 * k + 1;
            if (c >= n) break;
            if (c + 1 < n && F[c + 1] < F[c]) c++;
            if (F[c] >= lf) break;
            I[k] = I[c]; F[k] = F[c]; k = c;
        }
        I[k] = li; F[k] = lf;
        return top;
    }
}

defineGameMethods({
    // scratch arrays of the infected's own searches (transient)
    infNav() {
        const N = MAP_COLS * MAP_ROWS;
        let A = this._infNav;
        if (!A || A.N !== N) A = this._infNav = { N, g: new Float32Array(N), from: new Int32Array(N), seen: new Uint32Array(N), closed: new Uint32Array(N), stamp: 0, heap: new InfectedHeap(N * 2) };
        A.heap.clear();
        A.stamp++;
        return A;
    },
    resetAlpha() { this._alphaHeat = null; this._alphaFear = null; this._alphaFearAt = -99; this._alphaPlanAt = -1; this._infNav = null; },

    // ------------------------------------------------------------------ appearance -----------------------------
    // is this surge led? (called once per surge; the Alpha takes its cost out of the first group's budget)
    rollWaveAlpha(w) {
        if (w < ALPHA.fromWave || !this.strainOpen('alpha')) return false;   // Infected strains: not before the Alpha has emerged
        return Math.random() < Math.min(ALPHA.waveMax, ALPHA.waveChance + ALPHA.waveStep * (w - ALPHA.fromWave));
    },
    // may this hive birth be an Alpha?
    rollAlphaBirth(hive) {
        if (hive.njHive || this.surgeWave - 1 < ALPHA.fromWave || !this.strainOpen('alpha') || Math.random() >= ALPHA.birth) return false;
        let n = 0;
        for (const e of this.entities) if (e.type === 'alpha' && e.category === 'zombie' && !e.waveGroupId && ++n >= ALPHA.ambientMax) return false;
        return true;
    },

    // ------------------------------------------------------------------ the Alpha itself ------------------------
    // from updateZombie, every frame. true = nothing else to do this frame
    updateAlpha(z, dt) {
        z._alphaT = (z._alphaT === undefined ? Math.random() * 0.5 : z._alphaT) - dt;
        if (z._alphaT > 0) return;
        z._alphaT = 0.5;
        if (!z.alphaSeen && this.isWorldPointVisible(z.x, z.y, true)) {
            z.alphaSeen = true;
            sfx.playRadioAck('alert');
            sfx.at(z.x, z.y).playAlphaRoar();
            this.pings.push({ x: z.x, y: z.y, color: '#ff4d3a', life: 1.6, maxLife: 1.6 });
            this.showRadio('☠ ALPHA SPOTTED — IT LEADS ITS HORDE AROUND YOUR GUNS TO THE WEAK POINTS. KILL IT AND THE HORDE FALLS APART!');
        }
        if (z.waveGroupId) return;
        // asleep in the city: an alert, a sighting or a hit wakes it, and it calls the sleepers together
        const t = z.targetId ? this.getEntityById(z.targetId) : null;
        const woken = z.hiveGoal || (t && t.faction === 'player') || this.elapsedTime - (z._hitAt === undefined ? -99 : z._hitAt) < 4;
        if (woken) this.alphaRally(z);
    },

    // gather the sleepers around the Alpha into a horde (an ordinary wave group on the march)
    alphaRally(z) {
        const pack = [];
        this.forEachInRadius(z.x, z.y, ALPHA.rallyR, (o) => {
            if (o === z || o.category !== 'zombie' || o.type === 'alpha' || o._removed || o.waveGroupId || o.attackHq) return;
            const d = Math.hypot(o.x - z.x, o.y - z.y);
            if (d <= ALPHA.rallyR) pack.push([o, d]);
        });
        if (pack.length < ALPHA.rallyMin) return null;
        const hq = this.getHqOrAnyPlayer();
        if (!hq) return null;
        pack.sort((a, b) => a[1] - b[1]);
        pack.length = Math.min(pack.length, ALPHA.rallyMax);
        const members = [z, ...pack.map(p => p[0])];
        const speeds = members.map(m => ZOMBIE_DEFS[m.type].speed).sort((a, b) => a - b);
        const g = {
            id: this.nextWaveGroupId++, waveNum: this.surgeWave, theme: 'alpha', name: 'ALPHA HORDE', formation: 'horde',
            sourceX: z.x, sourceY: z.y, sourceR: 0, sourceHiveId: null,
            anchorX: z.x, anchorY: z.y, heading: Math.atan2(hq.y - z.y, hq.x - z.x), speed: Math.max(42, speeds[0] * 0.95),
            targetId: hq.id, queue: [], spawned: members.length, spawnTimer: 0, musterTimer: 3, phase: 'march', members: members.length,
            alphaId: z.id, swept: 0
        };
        for (const m of members) { m.waveGroupId = g.id; m.attackHq = true; m.hiveGoal = null; m.targetId = null; m.scanTimer = 0.3 + Math.random() * 0.4; }
        this.waveGroups.push(g);
        this.organizeHorde(g, members);
        if (this.isWorldPointVisible(z.x, z.y, true)) sfx.at(z.x, z.y).playAlphaRoar();
        this.particles.push({ x: z.x, y: z.y, radius: 12, expandRate: 420, color: '#ff4d3a', life: 0.6, maxLife: 0.6 });
        return g;
    },

    alphaGroupOf(z) {
        if (!z.waveGroupId) return null;
        const g = this.waveGroups.find(q => q.id === z.waveGroupId);
        return g && g.alphaId ? g : null;
    },

    // a led infected only turns on what is right in front of it (or on the objective)
    alphaDiscipline(z, target, g) {
        if (!target || target.id === g.targetId) return target;
        const d = Math.hypot(target.x - z.x, target.y - z.y) - (target.radius || 10);
        if (g.phase !== 'assault') return d <= ALPHA.marchReach ? target : null;
        if (target.type === 'wall' || target.solidWall) return null;
        return d <= ALPHA.assaultReach ? target : null;
    },

    // the Alpha directs the assault from behind while enough of its horde is left. true = it holds its place this frame
    alphaHoldBack(z, g, target, dt) {
        if (g.phase !== 'assault' || g.members < ALPHA.holdMin || !target || target.id !== g.targetId) return false;
        const d = Math.hypot(target.x - z.x, target.y - z.y) - (target.radius || 0);
        if (d > ALPHA.holdBack + 20) return false;
        z.angle = Math.atan2(target.y - z.y, target.x - z.x);
        return true;
    },

    // ------------------------------------------------------------------ danger ----------------------------------
    // remember where infected were killed (killEntity)
    noteInfectedLoss(x, y) {
        const cs = ALPHA.cell * TILE_SIZE, W = Math.ceil(MAP_COLS / ALPHA.cell), H = Math.ceil(MAP_ROWS / ALPHA.cell);
        let h = this._alphaHeat;
        if (!h || h.v.length !== W * H) h = this._alphaHeat = { W, H, v: new Float32Array(W * H), t: new Float32Array(W * H) };
        const c = Math.floor(x / cs), r = Math.floor(y / cs);
        if (c < 0 || r < 0 || c >= W || r >= H) return;
        const i = r * W + c;
        h.v[i] = Math.min(8, h.v[i] * Math.exp((h.t[i] - this.elapsedTime) / ALPHA.heatLife) + ALPHA.heatKill);
        h.t[i] = this.elapsedTime;
    },
    // how feared is this player entity's gun, and how far does it reach?  [radius px, weight] or null
    alphaFearOf(e) {
        if (e.faction !== 'player' || e.unarmed || e.isAir || e.ruined || !(e.range > 0) || !(e.damage > 0)) return null;
        if (e.category === 'building') {
            if (e.underConstruction) return null;
            if (e.type === 'turret') return [e.range, e.spec ? (ALPHA_FEAR.spec[e.spec] || 2) : ALPHA_FEAR.turret];
            if (e.type === 'artillery') return e.holdFire ? null : [this.artilleryAutoRange(e), ALPHA_FEAR.artillery];
            return null;
        }
        if (e.category === 'vehicle') {
            if (e.type === 'mortar' || e.type === 'rockettruck' || (e.type === 'humvee' && this.humveeGunUnmanned(e))) return null;
            return [e.range, (e.radius || 0) >= 22 ? ALPHA_FEAR.armor : ALPHA_FEAR.vehicle];
        }
        if (e.category === 'droid') return [e.range, ALPHA_FEAR.unit * e.lvl];
        if (e.category === 'unit') return [this.effectiveRange(e), e.havoc ? ALPHA_FEAR.vehicle : ALPHA_FEAR.unit];
        return null;
    },
    // the danger grid: ranges of the player's guns + recent losses. Rebuilt at most every ALPHA.dangerEvery s
    alphaDanger() {
        const cs = ALPHA.cell * TILE_SIZE, W = Math.ceil(MAP_COLS / ALPHA.cell), H = Math.ceil(MAP_ROWS / ALPHA.cell);
        let D = this._alphaFear;
        if (D && D.v.length === W * H && this.elapsedTime - (this._alphaFearAt || -99) < ALPHA.dangerEvery && this.elapsedTime >= this._alphaFearAt) return D;
        if (!D || D.v.length !== W * H) D = this._alphaFear = { W, H, cs, v: new Float32Array(W * H) };
        this._alphaFearAt = this.elapsedTime;
        const v = D.v;
        v.fill(0);
        for (const e of this.entities) {
            if (e.faction !== 'player') continue;
            const f = this.alphaFearOf(e);
            if (!f) continue;
            const R = f[0] + 16, R2 = R * R;
            const c0 = Math.max(0, Math.floor((e.x - R) / cs)), c1 = Math.min(W - 1, Math.floor((e.x + R) / cs));
            const r0 = Math.max(0, Math.floor((e.y - R) / cs)), r1 = Math.min(H - 1, Math.floor((e.y + R) / cs));
            for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
                const dx = (c + 0.5) * cs - e.x, dy = (r + 0.5) * cs - e.y;
                if (dx * dx + dy * dy <= R2) v[r * W + c] += f[1];
            }
        }
        const h = this._alphaHeat;
        if (h && h.v.length === v.length) {
            for (let i = 0; i < v.length; i++) if (h.v[i] > 0.05) {
                const k = h.v[i] * Math.exp((h.t[i] - this.elapsedTime) / ALPHA.heatLife);
                if (k > 0.05) v[i] += k; else h.v[i] = 0;
            }
        }
        for (let i = 0; i < v.length; i++) if (v[i] > ALPHA.dangerCap) v[i] = ALPHA.dangerCap;
        return D;
    },
    alphaDangerAt(x, y) { const D = this.alphaDanger(); const c = Math.floor(x / D.cs), r = Math.floor(y / D.cs); return c < 0 || r < 0 || c >= D.W || r >= D.H ? 0 : D.v[r * D.W + c]; },

    // ------------------------------------------------------------------ objective & route ------------------------
    alphaWeight(e) {
        if (e.faction !== 'player' || e.category !== 'building' || e.railFlat || e.ruined || e.underConstruction || e.type === 'turret' || e.type === 'wall') return 0;
        if (e.type === 'gate') return e.railGate ? 1 : ALPHA_WEAK.gate;
        return ALPHA_WEAK[e.type] || ALPHA_WEAK_OTHER;
    },
    // One Dijkstra flood from the horde: the cheapest way (distance + danger) to every weak point it can actually reach;
    // the best cost / weight wins. -> { id, path [[x, y] …], cost } or null
    alphaPlan(g, fromX, fromY) {
        if (!this.navBlocked) this.buildNavGrid(true);
        const cols = MAP_COLS, rows = MAP_ROWS, T = TILE_SIZE, nb = this.navBlocked;
        const open = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && nb[r * cols + c] === 0;
        // tiles next to a structure -> the structures reached there
        const ring = new Map();
        let wanted = 0;
        for (const e of this.entities) {
            if (e.faction !== 'player' || e.category !== 'building') continue;
            let w = this.alphaWeight(e);
            const wall = e.type === 'wall' && !e.underConstruction && !e.ruined;
            if (!(w > 0) && !wall) continue;
            if (e.type === 'gate' && e.isOpen) w *= 0.9;
            if (e.id === g.targetId && !wall && g.planId === e.id) w *= ALPHA.keepBias;
            const rec = { e, w, wall, cost: Infinity, at: -1 };
            if (!wall) wanted++;
            const h = this.bldHalfExt(e);
            const c0 = Math.floor((e.x - h.hx + 1) / T) - 1, c1 = Math.floor((e.x + h.hx - 1) / T) + 1;
            const r0 = Math.floor((e.y - h.hy + 1) / T) - 1, r1 = Math.floor((e.y + h.hy - 1) / T) + 1;
            for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
                if (r !== r0 && r !== r1 && c !== c0 && c !== c1) continue;
                if ((r === r0 || r === r1) && (c === c0 || c === c1)) continue;   // not the diagonal corners
                if (!open(c, r)) continue;
                const i = r * cols + c, l = ring.get(i);
                if (l) l.push(rec); else ring.set(i, [rec]);
            }
        }
        if (!ring.size) return null;
        let sc = Math.floor(fromX / T), sr = Math.floor(fromY / T);
        if (!open(sc, sr)) { const n = this.navNearestPassable(sc, sr, { category: 'zombie', faction: 'zombie' }, false, 6); if (n < 0) return null; sc = n % cols; sr = (n - sc) / cols; }
        const D = this.alphaDanger(), A = this.infNav(), st = A.stamp, heap = A.heap;
        const start = sr * cols + sc;
        A.g[start] = 0; A.seen[start] = st; A.from[start] = -1;
        heap.push(start, 0);
        const DC = [1, -1, 0, 0, 1, 1, -1, -1], DR = [0, 0, 1, -1, 1, -1, 1, -1];
        const maxW = ALPHA_WEAK.storage * ALPHA.keepBias;
        let best = null, bestS = Infinity, wallBest = null, wallS = Infinity, left = wanted, expanded = 0;
        while (heap.n > 0) {
            const cur = heap.pop();
            if (A.closed[cur] === st) continue;
            A.closed[cur] = st;
            const cost = A.g[cur];
            if (best && cost / maxW >= bestS) break;              // nothing further away can still win
            const recs = ring.get(cur);
            if (recs) for (const q of recs) {
                if (q.at >= 0) continue;
                q.at = cur; q.cost = cost;
                const all = cost + ALPHA.dwell * ALPHA.dangerCost * D.v[((cur - cur % cols) / cols >> 1) * D.W + (cur % cols >> 1)];
                if (q.wall) { const s = all * (0.5 + 0.5 * q.e.hp / (q.e.maxHp || 1)); if (s < wallS) { wallS = s; wallBest = q; } continue; }
                left--;
                const s = (all + 6) / q.w;
                if (s < bestS) { bestS = s; best = q; }
            }
            if (left <= 0) break;
            if (++expanded > ALPHA.maxExpand) break;
            const cc = cur % cols, cr = (cur - cc) / cols;
            for (let k = 0; k < 8; k++) {
                const nc = cc + DC[k], nr = cr + DR[k];
                if (!open(nc, nr)) continue;
                if (k >= 4 && (!open(nc, cr) || !open(cc, nr))) continue;
                const ni = nr * cols + nc;
                if (A.closed[ni] === st) continue;
                const ng = cost + (k >= 4 ? 1.4142 : 1) * (1 + ALPHA.dangerCost * D.v[(nr >> 1) * D.W + (nc >> 1)]);
                if (A.seen[ni] === st && ng >= A.g[ni]) continue;
                A.seen[ni] = st; A.g[ni] = ng; A.from[ni] = cur;
                heap.push(ni, ng);
            }
        }
        const pick = best || wallBest;                            // a base without a single opening: its weakest wall
        if (!pick) return null;
        const tiles = [];
        for (let i = pick.at; i !== -1 && tiles.length < 3000; i = A.from[i]) tiles.push(i);
        tiles.reverse();
        // thin the route a little (never enough to cut a corner back into the danger it avoids)
        const pt = (i) => [(i % cols) * T + 16, Math.floor(i / cols) * T + 16];
        const probe = { category: 'zombie', faction: 'zombie', radius: 10 }, path = [];
        let k = 0;
        while (k < tiles.length) {
            const a = pt(tiles[k]);
            path.push(a);
            let n = k + 1;
            for (let j = Math.min(tiles.length - 1, k + 4); j > k + 1; j--) { const b = pt(tiles[j]); if (this.navLineClear(probe, a[0], a[1], b[0], b[1])) { n = j; break; } }
            k = n;
        }
        return { id: pick.e.id, path, cost: pick.cost };
    },

    // ------------------------------------------------------------------ the led horde (from updateWaveGroups) ------
    // true = the group was handled here, false = no Alpha any more: the ordinary group rules apply
    updateAlphaGroup(g, members, dt) {
        const a = this.getEntityById(g.alphaId);
        if (!a) { this.breakAlphaHorde(g, members); return false; }
        const now = this.elapsedTime;
        // 1. objective & route: when the objective fell, regularly on the march, sooner under heavy fire
        const goal = g.planId ? this.getEntityById(g.planId) : null;
        const th = g._threat && now - g._threat.t < HORDE_AI.threatMemory ? g._threat : null;
        let need = !goal || goal.ruined;
        if (!need && g.phase === 'march' && !g.path) need = true;   // (a save drops the route)
        if (!need && g.phase === 'march') {
            const age = now - (g.planAt || 0);
            need = age > ALPHA.replan || (th && age > ALPHA.replanFire && th.n > (g.planHits || 0) + 8);
        }
        if (!need && g.phase === 'assault') {
            if (!(goal.hp >= g.goalHp)) { g.goalHp = goal.hp; g.goalT = 0; } else g.goalT = (g.goalT || 0) + dt;
            if (g.goalT > ALPHA.assaultMax) need = true;
        }
        if (need && this._alphaPlanAt !== this.frameStamp && now >= (g.planRetry || 0)) {
            this._alphaPlanAt = this.frameStamp;                  // one plan per frame at most, whatever the number of hordes
            if (!goal || g.phase === 'assault') {                 // re-form where the horde actually is
                const at = this.navOpenAt(a.x, a.y) ? a : members.find(m => this.navOpenAt(m.x, m.y));
                if (at) { g.anchorX = at.x; g.anchorY = at.y; }
            }
            const plan = this.alphaPlan(g, g.anchorX, g.anchorY);
            g.planAt = now; g.planHits = th ? th.n : 0;
            if (plan) {
                g.planId = plan.id; g.targetId = plan.id; g.path = plan.path; g.pathI = 0; g.phase = 'march'; g.goalT = 0;
                const t = this.getEntityById(plan.id); g.goalHp = t ? t.hp : 0;
            } else g.planRetry = now + 5;
        }
        const tgt = this.getEntityById(g.targetId);
        if (!tgt) return true;
        if (g.phase !== 'march') return true;
        // 2. sleepers along the way join
        g.sweepT = (g.sweepT || 0) - dt;
        if (g.sweepT <= 0 && (g.swept || 0) < ALPHA.sweepMax) {
            g.sweepT = ALPHA.sweepEvery;
            this.forEachInRadius(a.x, a.y, ALPHA.sweepR, (o) => {
                if ((g.swept || 0) >= ALPHA.sweepMax || o.category !== 'zombie' || o.type === 'alpha' || o._removed || o.waveGroupId || o.attackHq || o.targetId) return;
                if (Math.hypot(o.x - a.x, o.y - a.y) > ALPHA.sweepR) return;
                g.swept = (g.swept || 0) + 1;
                const off = this.getWaveSlotOffset('horde', g.members + g.swept);
                o.waveGroupId = g.id; o.attackHq = true; o.hiveGoal = null; o.slotF = off.f; o.slotL = off.l;
            });
        }
        // 3. how much route is left? close to the objective the horde breaks into the assault
        let rem = Math.hypot(tgt.x - g.anchorX, tgt.y - g.anchorY) - (tgt.radius || 0);
        if (g.path && g.pathI < g.path.length) {
            let px = g.anchorX, py = g.anchorY; rem = 0;
            for (let i = g.pathI; i < g.path.length && rem <= ALPHA.assaultPath; i++) { rem += Math.hypot(g.path[i][0] - px, g.path[i][1] - py); px = g.path[i][0]; py = g.path[i][1]; }
        }
        if (rem <= ALPHA.assaultPath) { g.phase = 'assault'; g.goalT = 0; g.goalHp = tgt.hp; return true; }
        // 4. advance: the centre follows the route and waits for stragglers for a bounded time (never under fire)
        let lag = 0;
        for (const m of members) { const s = this.getWaveSlotPosition(g, m); lag += Math.hypot(s.x - m.x, s.y - m.y); }
        lag = members.length ? lag / members.length : 0;
        g._lagT = lag < 110 ? 0 : (g._lagT || 0) + dt;
        let wx = tgt.x, wy = tgt.y;
        if (g.path) {
            while (g.pathI < g.path.length && Math.hypot(g.path[g.pathI][0] - g.anchorX, g.path[g.pathI][1] - g.anchorY) < 16) g.pathI++;
            if (g.pathI < g.path.length) { wx = g.path[g.pathI][0]; wy = g.path[g.pathI][1]; }
        }
        const dx = wx - g.anchorX, dy = wy - g.anchorY, d = Math.max(1, Math.hypot(dx, dy));
        let dh = Math.atan2(dy, dx) - g.heading;
        while (dh > Math.PI) dh -= Math.PI * 2;
        while (dh < -Math.PI) dh += Math.PI * 2;
        g.heading += Math.max(-1.6 * dt, Math.min(1.6 * dt, dh));
        if (lag < 110 || th || g._lagT > HORDE_AI.lagWait) { const s = Math.min(d, g.speed * dt); g.anchorX += dx / d * s; g.anchorY += dy / d * s; }
        return true;
    },

    // The Alpha is dead: no leader, no plan — a stunned moment, then a mindless rush at the HQ
    breakAlphaHorde(g, members) {
        if (!g || !g.alphaId) return;
        g.alphaId = null; g.broken = true;
        g.path = null; g.pathT = 0; g.planId = null; g._threat = null;
        if (g.phase !== 'muster') g.phase = 'assault';
        const hq = this.getHqOrAnyPlayer();
        if (hq) g.targetId = hq.id;
        const list = members || this.entities.filter(e => e.category === 'zombie' && e.waveGroupId === g.id);
        for (const m of list) { m.dazeUntil = this.elapsedTime + ALPHA.daze * (0.5 + Math.random() * 0.5); m.targetId = null; }
    },
    // from killEntity
    onAlphaKilled(z) {
        const g = this.waveGroups.find(q => q.alphaId === z.id);
        const n = g ? Math.max(0, (g.members || 1) - 1) : 0;
        if (g) this.breakAlphaHorde(g);
        if (z.alphaSeen || this.isWorldPointVisible(z.x, z.y, true)) {
            sfx.at(z.x, z.y).playAlphaRoar(true);
            this.particles.push({ x: z.x, y: z.y, radius: 14, expandRate: 520, color: '#ff4d3a', life: 0.7, maxLife: 0.7 });
            this.showRadio(n > 1 ? `☠ ALPHA DOWN — ${n} INFECTED LOST THEIR LEADER. THE HORDE IS A MINDLESS MOB AGAIN!` : '☠ ALPHA DOWN!');
        }
    },

    // ------------------------------------------------------------------ drawing ----------------------------------
    // under the sprite (render-entities.js): a slow red pulse, and the crown marker above its head
    renderAlphaAura(ctx, z) {
        const t = this.elapsedTime, k = (t * 0.7 + z.id * 0.13) % 1;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 77, 58, ${(0.55 * (1 - k)).toFixed(3)})`; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(z.x, z.y + 2, 14 + k * 22, (14 + k * 22) * 0.72, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(160, 24, 20, 0.22)';
        ctx.beginPath(); ctx.ellipse(z.x, z.y + 2, 17, 12, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    },
    renderAlphaMark(ctx, z) {
        const x = Math.round(z.x), y = Math.round(z.y - z.radius - 20 + Math.sin(this.elapsedTime * 3 + z.id) * 1.5);
        ctx.fillStyle = '#1a0606';
        ctx.fillRect(x - 6, y - 1, 13, 7); ctx.fillRect(x - 6, y - 4, 3, 3); ctx.fillRect(x - 1, y - 5, 3, 4); ctx.fillRect(x + 4, y - 4, 3, 3);
        ctx.fillStyle = '#ff4d3a';
        ctx.fillRect(x - 5, y, 11, 5); ctx.fillRect(x - 5, y - 3, 1, 3); ctx.fillRect(x, y - 4, 1, 4); ctx.fillRect(x + 5, y - 3, 1, 3);
        ctx.fillStyle = '#ffd166'; ctx.fillRect(x - 3, y + 2, 2, 1); ctx.fillRect(x + 2, y + 2, 2, 1);
    }
});
