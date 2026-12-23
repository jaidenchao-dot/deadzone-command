'use strict';
// V13 (resource storage): PHYSICAL SCRAP & OIL STORAGE NETWORKS
// ---------------------------------------------------------------------------------------------------------------
// Scrap and Oil (Oil is the existing "Fuel" resource — same field, same prices, no second currency) are no longer one
// global number. They live in INVENTORIES (`ent.res = { scrap, fuel }`):
//   • STORAGE NODES — the Command Center (built-in store, RES_STORAGE.hq) and finished Resource Storage Depots
//     (`type 'storage'`, capacity per tier). Each node has a circular connection range (storageRange).
//   • Resource Mode supply trucks (cargo) and engineers carrying construction materials (resource-logistics.js).
//   • Salvage on the ground (`category 'resdrop'`) is NOT owned until a Resource Mode truck recovers it.
// NETWORKS: two nodes link when one lies inside the other's range; links chain (A–B–C is one network even if A and C are
// far apart). A network is a logical view only — every node keeps its own physical inventory, so linking never copies
// and splitting never moves anything. The graph is rebuilt from the nodes on demand (events mark it dirty; a cheap
// re-check runs at most once per RES_STORAGE.rescan seconds) — never per collector per frame.
// ACCESS: a building / blueprint / collector at (x, y) is CONNECTED to every network that has a node whose range covers
// that point. Spending (spendAt) checks the connected networks' available stock (stored − reserved by engineer
// deliveries) and withdraws in a deterministic order (nearest connected network first, inside it the nearest node, the
// Command Center's legacy reserve before its store) — all or nothing. Nothing is ever taken from an unconnected network.
// `this.scrap` / `this.fuel` are now read-only TOTALS of everything owned (nodes + trucks + carried materials) for the
// top-left display; assigning them (old saves, developer tests) adjusts the Command Center's stock (see resSetTotal).
const RES_KEYS = ['scrap', 'fuel'];
// future collectors: one line each — `interval` seconds per harvest, `output(g, b)` -> { scrap, fuel } produced per harvest
const RESOURCE_PRODUCERS = {
    collector: { interval: 5.0, output: (g, b) => { const m = g.getCollectorYieldMult(); return { scrap: Math.round((b.scrapRate || 0) * m), fuel: Math.round((b.fuelRate || 0) * m) }; } }
};

defineGameMethods({
    // ================================================================== totals (top-left display) ===============
    get scrap() { return this.resTotals().scrap; },
    set scrap(v) { this.resSetTotal('scrap', v); },
    get fuel() { return this.resTotals().fuel; },
    set fuel(v) { this.resSetTotal('fuel', v); },

    resBump() { this._resVer = (this._resVer || 0) + 1; },

    // every owned inventory: nodes, trucks, engineers (also inside transports and aircraft parked at an Airbase)
    forEachResHolder(fn) {
        const visit = (e) => {
            if (!e || e._removed) return;
            if (e.res && e.category !== 'resdrop' && e.faction === 'player') {
                if (e.category !== 'building' || this.isStorageNode(e)) fn(e);
            }
            if (e.passengers && e.passengers.length) for (const p of e.passengers) visit(p);
        };
        for (const e of this.nonZombieEntities()) {   // Optimization pass: holders are the player's (the infected carry nothing)
            visit(e);
            if (e.category === 'building' && e.type === 'airbase' && e.faction === 'player') {
                for (const a of (e.storedHelis || [])) visit(a);
                for (const a of (e.storedPlanes || [])) visit(a);
            }
        }
    },

    resTotals() {
        // cached for the frame while nothing changed hands (holders bump _resVer on every change)
        const key = (this._resVer || 0) + ':' + (this.frameStamp || 0) + ':' + this.entities.length;
        if (this._resTot && this._resTot.key === key) return { scrap: this._resTot.scrap, fuel: this._resTot.fuel };
        const out = { scrap: 0, fuel: 0 };
        let any = false;
        this.forEachResHolder((e) => {
            any = true;
            out.scrap += e.res.scrap || 0; out.fuel += e.res.fuel || 0;
            if (e.resReserve) { out.scrap += e.resReserve.scrap || 0; out.fuel += e.resReserve.fuel || 0; }
        });
        if (!any && this._resLoose) { out.scrap += this._resLoose.scrap || 0; out.fuel += this._resLoose.fuel || 0; }
        this._resTot = { key, scrap: out.scrap, fuel: out.fuel };
        return out;
    },

    // Assigning the total (old-save migration, developer tools / tests). With an HQ: an increase goes into its store up to
    // capacity, the rest into its legacy reserve (spendable, never refilled); a decrease is taken from the reserve, the
    // HQ store, the depots (by id), trucks, then carried materials. Without an HQ the value waits until one is created.
    resSetTotal(k, v) {
        v = Math.max(0, Number(v) || 0);
        if (this._resRestoring) { (this._resLegacy || (this._resLegacy = {}))[k] = v; return; }
        const hq = this.resHq();
        if (!hq) { (this._resLoose || (this._resLoose = { scrap: 0, fuel: 0 }))[k] = v; return; }
        let delta = v - this.resTotals()[k];
        if (Math.abs(delta) < 1e-9) return;
        if (delta > 0) {
            const put = this.holderPut(hq, k, delta);
            if (delta - put > 0) { if (!hq.resReserve) hq.resReserve = { scrap: 0, fuel: 0 }; hq.resReserve[k] += delta - put; }
        } else {
            let need = -delta;
            const order = [hq];
            const rest = [];
            this.forEachResHolder(e => { if (e !== hq) rest.push(e); });
            rest.sort((a, b) => (this.isStorageNode(b) - this.isStorageNode(a)) || (!!b.supply - !!a.supply) || a.id - b.id);
            for (const e of order.concat(rest)) { if (need <= 1e-9) break; need -= this.holderTakeRaw(e, k, need); }
        }
        this.resBump();
    },

    // where research is paid from: a finished Armory (lowest id), otherwise the Command Center
    researchSite() {
        let best = null;
        for (const e of this.entities) if (e.category === 'building' && e.faction === 'player' && e.type === 'armory' && !e.underConstruction && !e._removed && (!best || e.id < best.id)) best = e;
        return best || this.resHq() || { x: 0, y: 0 };
    },
    resStr(a) { return this.infiniteResources ? '∞ SCRAP · ∞ FUEL' : `${Math.floor(a.scrap)} SCRAP · ${Math.floor(a.fuel)} FUEL`; },

    resHq() { return this.entities.find(e => e.category === 'building' && e.faction === 'player' && e.type === 'hq' && !e._removed) || null; },

    // new HQ (new game, infinite start): an empty store that takes any start value assigned before it existed
    initHqStorage(hq) {
        if (!hq.res) hq.res = { scrap: 0, fuel: 0 };
        if (typeof hq.sup !== 'number') { hq.sup = SUPPLY_ECON.hqStart; hq.supV = 1; }   // owner request (V15): the Command Center's supply store
        if (this._resLoose) {
            const loose = this._resLoose; this._resLoose = null;
            for (const k of RES_KEYS) if (loose[k] > 0) this.resSetTotal(k, this.resTotals()[k] + loose[k]);
        }
        this.resMarkDirty();
    },

    // ================================================================== holders ==================================
    isStorageNode(e) {
        return !!e && e.category === 'building' && e.faction === 'player' && (e.type === 'hq' || e.type === 'storage' || e.type === 'supplydepot') && !e.underConstruction && !e._removed && e.hp > 0;
    },
    storageRange(e) { return e.type === 'hq' ? RES_STORAGE.hqRange : RES_STORAGE.depotRange; },
    storageCap(e) {
        if (e.type === 'hq') return { scrap: RES_STORAGE.hq.scrap, fuel: RES_STORAGE.hq.fuel };
        if (e.type === 'supplydepot') return { scrap: 0, fuel: 0 };   // owner request (V15): a Supply Storage Depot links the network but holds supply points, not Scrap / Oil
        if (e.type === 'storage') {
            const t = Math.max(0, Math.min(STORAGE_UPGRADES.length, e.tier || 0));
            return t ? { scrap: STORAGE_UPGRADES[t - 1].capScrap, fuel: STORAGE_UPGRADES[t - 1].capFuel } : { scrap: RES_STORAGE.depot.scrap, fuel: RES_STORAGE.depot.fuel };
        }
        if (e.supply) { const c = this.truckResCap(e); return { scrap: c, fuel: c }; }   // shared hold, see holderRoom
        return { scrap: Infinity, fuel: Infinity };
    },
    resOf(e) { if (!e.res) e.res = { scrap: 0, fuel: 0 }; return e.res; },
    holderStock(e, k) { return ((e.res && e.res[k]) || 0) + ((e.resReserve && e.resReserve[k]) || 0); },
    holderAvail(e, k) { return Math.max(0, this.holderStock(e, k) - this.resReservedOn(e)[k]); },
    holderRoom(e, k) {
        if (!e) return 0;
        if (e.category === 'building') return this.isStorageNode(e) ? Math.max(0, this.storageCap(e)[k] - ((e.res && e.res[k]) || 0)) : 0;
        if (e.supply) return this.truckResRoom(e);
        if (e.category === 'traincar' && e.wrecked) return 0;   // V14 (train damage)
        if (e.category === 'traincar' && e.type === 'car_res') return Math.max(0, this.railCarCap(e)[k] - ((e.res && e.res[k]) || 0));   // V14
        if (e.type === 'engineer') return Infinity;
        return 0;
    },
    // add up to q (respecting capacity) -> amount added
    holderPut(e, k, q) {
        if (!(q > 0)) return 0;
        const add = Math.min(q, this.holderRoom(e, k));
        if (add <= 0) return 0;
        this.resOf(e)[k] += add;
        this.resBump();
        return add;
    },
    // remove up to q (reserve first, then the store), ignoring reservations -> amount removed
    holderTakeRaw(e, k, q) {
        if (!(q > 0)) return 0;
        let got = 0;
        if (e.resReserve && e.resReserve[k] > 0) { const t = Math.min(q, e.resReserve[k]); e.resReserve[k] -= t; got += t; }
        if (got < q && e.res && e.res[k] > 0) { const t = Math.min(q - got, e.res[k]); e.res[k] -= t; got += t; }
        if (e.res && Math.abs(e.res[k]) < 1e-6) e.res[k] = 0;
        if (got > 0) this.resBump();
        return got;
    },

    // ================================================================== reservations =============================
    // Materials promised to engineer deliveries (resource-logistics.js legs) — derived from the jobs themselves, so a
    // cancelled / finished job can never leave stock locked
    resReservedOn(e) {
        const v = (this._resJobVer || 0) + ':' + (this.resJobs ? this.resJobs.length : 0);
        if (!this._resResv || this._resResv.v !== v) {
            const m = new Map();
            for (const j of (this.resJobs || [])) for (const l of (j.legs || [])) {
                const r = m.get(l.src) || { scrap: 0, fuel: 0 };
                r.scrap += l.s || 0; r.fuel += l.f || 0;
                m.set(l.src, r);
            }
            this._resResv = { v, m };
        }
        return this._resResv.m.get(e.id) || { scrap: 0, fuel: 0 };
    },
    resJobsChanged() { this._resJobVer = (this._resJobVer || 0) + 1; this.resBump(); },

    // ================================================================== network graph ============================
    resMarkDirty() { this._resNetDirty = true; },

    resNet() {
        const n = this._resNet;
        if (n && !this._resNetDirty && Math.abs(this.elapsedTime - n.at) < RES_STORAGE.rescan && n.nodes.every(e => !e._removed && !e.underConstruction)) return n;
        const nodes = this.entities.filter(e => this.isStorageNode(e)).sort((a, b) => a.id - b.id);
        const parent = nodes.map((_, i) => i);
        const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
        for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
            const a = nodes[i], b = nodes[j];
            if (Math.hypot(a.x - b.x, a.y - b.y) <= Math.max(this.storageRange(a), this.storageRange(b))) {
                const ra = find(i), rb = find(j);
                if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
            }
        }
        const byRoot = new Map();
        nodes.forEach((e, i) => { const r = find(i); if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push(e); });
        const nets = [...byRoot.values()].map(list => ({ id: list[0].id, nodes: list }));   // id = lowest node id (stable)
        const nodeNet = new Map();
        for (const net of nets) for (const e of net.nodes) nodeNet.set(e.id, net);
        const sig = nodes.map(e => `${e.id}:${Math.round(e.x)},${Math.round(e.y)}`).join('|');
        if (!n || n.sig !== sig) this._resNetVer = (this._resNetVer || 0) + 1;
        this._resNet = { at: this.elapsedTime, nodes, nets, nodeNet, sig, ver: this._resNetVer };
        this._resNetDirty = false;
        return this._resNet;
    },

    // networks whose range covers (x, y), nearest first (ties: lowest network id). `pad` = half the footprint of the
    // structure standing there: a building is connected as soon as its footprint reaches into the circle
    resNetsAt(x, y, pad = 0) {
        const N = this.resNet();
        const best = new Map();
        for (const e of N.nodes) {
            const d = Math.hypot(e.x - x, e.y - y);
            if (d > this.storageRange(e) + pad) continue;
            const net = N.nodeNet.get(e.id), cur = best.get(net);
            if (cur === undefined || d < cur) best.set(net, d);
        }
        return [...best.entries()].sort((a, b) => a[1] - b[1] || a[0].id - b[0].id).map(p => p[0]);
    },
    resPad(at) {
        if (!at) return 0;
        if (at.category !== 'building') return at._pad || 0;
        const d = BUILDING_DEFS[at.type];
        return d ? (d.size || 1) * TILE_SIZE / 2 : 0;
    },
    resConnected(at) { return this.resNetsAt(at.x, at.y, this.resPad(at)).length > 0; },

    // the nodes `at` may use, in withdrawal / deposit order
    resAccessNodes(at) {
        const out = [];
        for (const net of this.resNetsAt(at.x, at.y, this.resPad(at))) {
            out.push(...net.nodes.slice().sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y) || a.id - b.id));
        }
        return out;
    },

    netTotals(net) {
        const t = { scrap: 0, fuel: 0, capScrap: 0, capFuel: 0, availScrap: 0, availFuel: 0 };
        for (const e of net.nodes) {
            const c = this.storageCap(e);
            t.scrap += this.holderStock(e, 'scrap'); t.fuel += this.holderStock(e, 'fuel');
            t.capScrap += c.scrap; t.capFuel += c.fuel;
            t.availScrap += this.holderAvail(e, 'scrap'); t.availFuel += this.holderAvail(e, 'fuel');
        }
        return t;
    },
    netOfNode(e) { return this.resNet().nodeNet.get(e.id) || null; },
    // V13 fix: total storage capacity of every finished node (HQ + depots, all networks) — the HUD's "100/2000"
    resCapacity() {
        const out = { scrap: 0, fuel: 0 };
        for (const e of this.resNet().nodes) { const c = this.storageCap(e); out.scrap += c.scrap; out.fuel += c.fuel; }
        return out;
    },

    // ================================================================== spending =================================
    resAvailAt(at) {
        if (this.infiniteResources) return { scrap: Infinity, fuel: Infinity };
        const a = { scrap: 0, fuel: 0 };
        for (const e of this.resAccessNodes(at)) { a.scrap += this.holderAvail(e, 'scrap'); a.fuel += this.holderAvail(e, 'fuel'); }
        return a;
    },
    canAffordAt(at, s, f) {
        if (this.infiniteResources) return true;
        if (!at) return false;
        const a = this.resAvailAt(at);
        return a.scrap + 1e-6 >= (s || 0) && a.fuel + 1e-6 >= (f || 0);
    },
    // all-or-nothing payment from the networks connected to `at` -> true when paid
    spendAt(at, s, f) {
        s = Math.max(0, s || 0); f = Math.max(0, f || 0);
        if (s <= 0 && f <= 0) return true;
        if (this.infiniteResources) return true;
        if (!at) return false;
        const nodes = this.resAccessNodes(at);
        let aS = 0, aF = 0;
        for (const e of nodes) { aS += this.holderAvail(e, 'scrap'); aF += this.holderAvail(e, 'fuel'); }
        if (aS + 1e-6 < s || aF + 1e-6 < f) return false;
        let rs = s, rf = f;
        for (const e of nodes) {
            if (rs > 1e-9) rs -= this.holderTakeRaw(e, 'scrap', Math.min(rs, this.holderAvail(e, 'scrap')));
            if (rf > 1e-9) rf -= this.holderTakeRaw(e, 'fuel', Math.min(rf, this.holderAvail(e, 'fuel')));
        }
        this.statSpend(s, f);
        this.resBump();
        return true;
    },
    // why a payment at `at` fails -> '' | 'nostorage' | 'funds'
    payBlockAt(at, s, f) {
        if (this.infiniteResources) return '';
        if (!this.resConnected(at)) return (s > 0 || f > 0) ? 'nostorage' : '';
        return this.canAffordAt(at, s, f) ? '' : 'funds';
    },
    payBlockText(why, what = 'IT') {
        return why === 'nostorage' ? `NO STORAGE CONNECTION — ${what} IS OUTSIDE EVERY STORAGE NETWORK (BUILD A RESOURCE STORAGE DEPOT NEARBY)` : 'INSUFFICIENT SCRAP OR OIL IN THE CONNECTED STORAGE NETWORK';
    },

    // Refunds / leftovers delivered to a place: into the connected networks (capacity respected); what does not fit is
    // dropped there as salvage (unless opts.drop === false) — never destroyed, never duplicated
    depositAt(at, s, f, opts = {}) {
        let rs = Math.max(0, s || 0), rf = Math.max(0, f || 0);
        for (const e of this.resAccessNodes(at)) {
            if (rs > 0) rs -= this.holderPut(e, 'scrap', rs);
            if (rf > 0) rf -= this.holderPut(e, 'fuel', rf);
            if (rs <= 0 && rf <= 0) break;
        }
        // a refund that does not fit goes back to the nearest node's reserve (the money left that network a moment ago)
        if ((rs > 0 || rf > 0) && opts.reserve) {
            const n0 = this.resAccessNodes(at).find(e => e.type !== 'supplydepot');
            if (n0) {
                if (!n0.resReserve) n0.resReserve = { scrap: 0, fuel: 0 };
                n0.resReserve.scrap += rs; n0.resReserve.fuel += rf; rs = 0; rf = 0;
                this.resBump();
            }
        }
        if ((rs > 0.5 || rf > 0.5) && opts.drop !== false) { this.spawnResDrop(at.x, at.y, rs, rf); rs = 0; rf = 0; }
        return { scrap: rs, fuel: rf };
    },
    refundAt(at, s, f) {
        if (this.infiniteResources || (!(s > 0) && !(f > 0))) return;
        this.statSpend(-s, -f);
        this.depositAt(at, s, f, { reserve: true });
    },

    // FIELD INCOME (zombie bounties, scavenged crates, survivor / sector rewards): stored in the networks covering the spot
    // first, otherwise in the nearest network that has room. Returns what was stored (no room = not collected).
    resIncomeNodes(x, y) {
        const N = this.resNet();
        const cover = this.resNetsAt(x, y);
        const near = (a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y) || a.id - b.id;
        const out = [];
        for (const net of cover) out.push(...net.nodes.slice().sort(near));
        const rest = N.nodes.filter(e => !cover.includes(N.nodeNet.get(e.id))).sort(near);
        return out.concat(rest);
    },
    resIncomeRoom(x, y) {
        const r = { scrap: 0, fuel: 0 };
        for (const e of this.resIncomeNodes(x, y)) { r.scrap += this.holderRoom(e, 'scrap'); r.fuel += this.holderRoom(e, 'fuel'); }
        return r;
    },
    depositIncome(x, y, s, f) {
        let rs = Math.max(0, s || 0), rf = Math.max(0, f || 0);
        const s0 = rs, f0 = rf;
        if (rs <= 0 && rf <= 0) return { scrap: 0, fuel: 0 };
        for (const e of this.resIncomeNodes(x, y)) {
            if (rs > 0) rs -= this.holderPut(e, 'scrap', rs);
            if (rf > 0) rf -= this.holderPut(e, 'fuel', rf);
            if (rs <= 0 && rf <= 0) break;
        }
        const got = { scrap: s0 - rs, fuel: f0 - rf };
        this.statCollect(got.scrap, got.fuel);
        return got;
    },

    // ================================================================== producers (collectors) ===================
    isResourceProducer(b) { return !!(b && RESOURCE_PRODUCERS[b.type]); },

    // one harvest cycle of a finished producer: it only produces into a CONNECTED network with room — disconnected it
    // produces nothing (no hidden stockpile), full it pauses that resource. Several connections never multiply output:
    // the cycle's output is placed once, nearest connected network first (overflow to the next connected one).
    updateResourceProducer(bld, dt) {
        const P = RESOURCE_PRODUCERS[bld.type];
        bld.harvestTimer = (bld.harvestTimer || 0) + dt;
        if (bld.harvestTimer < P.interval) return;
        bld.harvestTimer = 0;
        const out = P.output(this, bld);
        const nets = this.resNetsAt(bld.x, bld.y, this.resPad(bld));
        if (!nets.length) {
            bld.resLink = 'none';
            if (this.isWorldPointVisible(bld.x, bld.y)) this.particles.push({ x: bld.x - 30, y: bld.y - 24, vy: -14, text: 'NO STORAGE', color: '#ff7b72', life: 1.3, maxLife: 1.3 });
            return;
        }
        let rs = out.scrap || 0, rf = out.fuel || 0;
        for (const net of nets) {
            for (const e of net.nodes.slice().sort((a, b) => Math.hypot(a.x - bld.x, a.y - bld.y) - Math.hypot(b.x - bld.x, b.y - bld.y) || a.id - b.id)) {
                if (rs > 0) rs -= this.holderPut(e, 'scrap', rs);
                if (rf > 0) rf -= this.holderPut(e, 'fuel', rf);
            }
        }
        const gotS = (out.scrap || 0) - rs, gotF = (out.fuel || 0) - rf;
        bld.resLink = (rs > 0 || rf > 0) ? 'full' : 'ok';
        bld.resFullS = rs > 0; bld.resFullF = rf > 0;
        this.statCollect(gotS, gotF);
        if (gotS > 0 || gotF > 0) this.particles.push({ x: bld.x, y: bld.y - 24, vy: -18, text: `+${Math.round(gotS)}S +${Math.round(gotF)}F`, color: '#f2cc60', life: 1.3, maxLife: 1.3 });
        else if (this.isWorldPointVisible(bld.x, bld.y)) this.particles.push({ x: bld.x - 32, y: bld.y - 24, vy: -14, text: 'STORAGE FULL', color: '#ffa657', life: 1.3, maxLife: 1.3 });
    },

    // live connection state of a producer for the interface -> 'none' | 'full' | 'ok'
    producerLinkStatus(b) {
        const nets = this.resNetsAt(b.x, b.y, this.resPad(b));
        if (!nets.length) return 'none';
        const P = RESOURCE_PRODUCERS[b.type];
        const out = P ? P.output(this, b) : { scrap: 1, fuel: 1 };
        let roomS = 0, roomF = 0;
        for (const net of nets) for (const e of net.nodes) { roomS += this.holderRoom(e, 'scrap'); roomF += this.holderRoom(e, 'fuel'); }
        if ((out.scrap > 0 && roomS <= 0) || (out.fuel > 0 && roomF <= 0)) return 'full';
        return 'ok';
    },

    // ================================================================== depots ===================================
    upgradeStorage(blds) {
        return this.buyStructureTier(blds, 'storage', () => {}, 'STORAGE DEPOT');
    },

    // a node is gone: destroyed -> its stock spills on the ground as salvage; dismantled -> moved into the rest of its own
    // network first (only nodes physically linked to it), the remainder dropped. Deliveries planned from it re-plan.
    onStorageNodeLost(ent, how) {
        if (!ent || (ent.type !== 'hq' && ent.type !== 'storage' && ent.type !== 'supplydepot') || ent._resLost) return;
        ent._resLost = true;
        let s = this.holderStock(ent, 'scrap'), f = this.holderStock(ent, 'fuel');
        if (how === 'dismantle' && (s > 0 || f > 0)) {
            const net = this.isStorageNode(ent) && this.entities.includes(ent) ? this.netOfNode(ent) : (this._resNet && this._resNet.nodeNet.get(ent.id));
            const mates = net ? net.nodes.filter(e => e !== ent && this.isStorageNode(e)).sort((a, b) => Math.hypot(a.x - ent.x, a.y - ent.y) - Math.hypot(b.x - ent.x, b.y - ent.y) || a.id - b.id) : [];
            for (const m of mates) { if (s > 0) s -= this.holderPut(m, 'scrap', s); if (f > 0) f -= this.holderPut(m, 'fuel', f); }
        }
        if (ent.res) { ent.res.scrap = 0; ent.res.fuel = 0; }
        if (ent.resReserve) { ent.resReserve.scrap = 0; ent.resReserve.fuel = 0; }
        if (s > 0.5 || f > 0.5) this.spawnResDrop(ent.x, ent.y + (ent.radius || 20) * 0.6, s, f);
        this.onResSourceLost(ent);
        this.resMarkDirty();
        this.resBump();
    },

    // ================================================================== migration ================================
    // Older saves kept Scrap / Fuel as two global numbers: they go into the Command Center (store up to its capacity, the
    // rest into its legacy reserve — spendable by anything connected to the HQ, never lost, never refilled)
    migrateResourceState(isNewFormat) {
        let legacy = this._resLegacy || null;
        // an older save taken with Infinite Resources ON stored 999999 as the totals and the real stockpile in savedScrap /
        // savedFuel: the real stockpile is what moves into storage
        if (!isNewFormat && this.infiniteResources && typeof this.savedScrap === 'number') legacy = { scrap: this.savedScrap, fuel: typeof this.savedFuel === 'number' ? this.savedFuel : 0 };
        this._resLegacy = null;
        this._resRestoring = false;
        this._resLoose = null;
        delete this.savedScrap; delete this.savedFuel;
        if (!Array.isArray(this.resJobs)) this.resJobs = [];
        if (typeof this.nextResJobId !== 'number') this.nextResJobId = 1;
        this.resJobs = this.resJobs.filter(j => j && j.id && j.shares);
        const hq = this.resHq();
        if (hq && !hq.res) hq.res = { scrap: 0, fuel: 0 };
        if (!isNewFormat && legacy && hq) {
            for (const k of RES_KEYS) {
                const v = Math.max(0, Number(legacy[k]) || 0);
                const put = this.holderPut(hq, k, v);
                if (v - put > 0) { if (!hq.resReserve) hq.resReserve = { scrap: 0, fuel: 0 }; hq.resReserve[k] += v - put; }
            }
        } else if (!isNewFormat && legacy && !hq) {
            this._resLoose = { scrap: legacy.scrap || 0, fuel: legacy.fuel || 0 };
        }
        // drop references to entities that no longer exist (a job whose targets are all gone is cancelled)
        for (const j of this.resJobs.slice()) this.validateResJob(j);
        this.resMarkDirty();
        this._resNet = null;
        this.resJobsChanged();
    },

    // ================================================================== overlays =================================
    // Drawn only while a storage node / collector is selected or while placing a structure: the selected node's range,
    // the rest of its network (faint), link lines, connected collectors (green) and disconnected ones nearby (red)
    renderStorageOverlay(ctx) {
        const sel = this.selectedIds.size ? this.nonZombieEntities().filter(e => this.selectedIds.has(e.id) && e.faction === 'player' && e.category === 'building') : [];   // Optimization pass: non-infected list
        const nodesSel = sel.filter(e => this.isStorageNode(e));
        const prodSel = sel.filter(e => this.isResourceProducer(e) && !e.underConstruction);
        const placing = !!this.buildPlacementType;
        if (!nodesSel.length && !prodSel.length && !placing) return;
        const N = this.resNet();
        const z = this.cam.zoom || 1;
        ctx.save();
        const nets = new Set(nodesSel.map(e => N.nodeNet.get(e.id)).filter(Boolean));
        const drawRange = (e, strong) => {
            const R = this.storageRange(e);
            ctx.fillStyle = strong ? 'rgba(242, 204, 96, 0.06)' : 'rgba(242, 204, 96, 0.03)';
            ctx.beginPath(); ctx.arc(e.x, e.y, R, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = strong ? 'rgba(242, 204, 96, 0.75)' : 'rgba(242, 204, 96, 0.32)';
            ctx.lineWidth = (strong ? 2 : 1) / z;
            ctx.setLineDash(strong ? [] : [8 / z, 6 / z]);
            ctx.beginPath(); ctx.arc(e.x, e.y, R, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
        };
        if (placing) for (const e of N.nodes) drawRange(e, false);
        for (const net of nets) {
            for (const e of net.nodes) drawRange(e, nodesSel.includes(e));
            // links between directly linked nodes
            ctx.strokeStyle = 'rgba(242, 204, 96, 0.55)'; ctx.lineWidth = 2 / z; ctx.setLineDash([4 / z, 4 / z]);
            for (let i = 0; i < net.nodes.length; i++) for (let j = i + 1; j < net.nodes.length; j++) {
                const a = net.nodes[i], b = net.nodes[j];
                if (Math.hypot(a.x - b.x, a.y - b.y) <= Math.max(this.storageRange(a), this.storageRange(b))) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
            }
            ctx.setLineDash([]);
        }
        // producers: connected (green) / storage full (orange) / outside every range (red) — only near the selection
        const focus = nodesSel.length ? nodesSel : prodSel;
        if (focus.length) {
            for (const b of this.entities) {
                if (b.category !== 'building' || b.faction !== 'player' || !this.isResourceProducer(b) || b.underConstruction) continue;
                if (!focus.some(f => Math.hypot(f.x - b.x, f.y - b.y) <= (this.isStorageNode(f) ? this.storageRange(f) : 0) + 420)) continue;
                const st = this.producerLinkStatus(b);
                const col = st === 'ok' ? '#3fb950' : (st === 'full' ? '#ffa657' : '#f85149');
                ctx.strokeStyle = col; ctx.lineWidth = 2 / z;
                ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 7, 0, Math.PI * 2); ctx.stroke();
                const near = this.resAccessNodes(b)[0];
                if (near && (prodSel.includes(b) || nodesSel.length)) {
                    ctx.globalAlpha = 0.6; ctx.setLineDash([3 / z, 5 / z]);
                    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(near.x, near.y); ctx.stroke();
                    ctx.setLineDash([]); ctx.globalAlpha = 1;
                }
                if (st !== 'ok') {
                    ctx.font = `bold ${Math.round(12 / Math.min(1, z))}px VT323, monospace`;
                    ctx.fillStyle = col;
                    ctx.fillText(st === 'none' ? 'NO STORAGE CONNECTION' : 'STORAGE FULL', b.x - 44, b.y - b.radius - 10);
                }
            }
            // other player structures right outside the selected network's coverage are marked as unconnected
            if (nodesSel.length) {
                for (const b of this.entities) {
                    if (b.category !== 'building' || b.faction !== 'player' || this.isStorageNode(b) || this.isResourceProducer(b) || b.type === 'wall' || b.type === 'gate') continue;
                    if (!nodesSel.some(f => Math.hypot(f.x - b.x, f.y - b.y) <= this.storageRange(f) + 260)) continue;
                    if (this.resConnected(b)) continue;
                    ctx.strokeStyle = 'rgba(248, 81, 73, 0.7)'; ctx.lineWidth = 1.5 / z; ctx.setLineDash([3 / z, 3 / z]);
                    ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 6, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
                }
            }
        }
        ctx.restore();
    }
});
