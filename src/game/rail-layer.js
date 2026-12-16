'use strict';
// V14 (track layer): AUTOMATED TRACK LAYING — the Track Layer Train and the Supply Chinook's Track Layer mode.
//
// TRACK LAYER TRAIN (`type: 'tracklayer'`, Engineer → RAILROADS → TRACK LAYER [K]): one self-propelled car, built like
// every rail module (blueprint on finished straight track, engineers, resources, no overlap). It is a complete train on
// its own — exempt from the locomotive + module + locomotive rule — and never couples with other cars.
// LAY RAILROAD [L]: click the destination (preview: L-shaped route from its current track end, per-tile validity, rails
// needed vs carried), click again to confirm; Shift queues further legs from the end of the previous one; Q cancels
// the preview; STOP ends the job. The car drives to the construction front over finished track only, stops, lowers a
// rail section onto the next tile (TRACK_LAYER.layTime, animated), and moves onto it at construction speed — the new
// tile is ordinary finished track joined by the SAME connection logic as an engineer's drag (`railPlanDrag`), and the
// same terrain rules apply (`railTrackTileStatus`: no water, bridge decks, far shores, structures, walls or unexplored
// ground). One rail per NEW tile (existing tiles only gain the connection), 30 rails aboard (`car.rails`, never
// negative, saved). Rails are resupplied at an operational Station Manager connected to a storage network: 12 Scrap
// (the track price) per rail, paid from that network, partial when short. AUTO RESUPPLY [G] (default ON): out of rails,
// the layer drives to the nearest reachable such station, buys rails, drives back and continues; it never loops — a
// station without Scrap, or no reachable station, stops the job with a warning. RESUPPLY RAILS [J] does it on demand.
//
// SUPPLY CHINOOK TRACK LAYER MODE: TRACK MODE [Z] while LANDED at an Airbase (cargo still aboard is destroyed after a
// warning — never converted; passengers step off). In Track mode the supply functions are off (`supply` false) and it carries up to
// 20 rails, bought at the Airbase / a Station Manager from the connected storage (12 Scrap each). LAY RAILROAD [L]:
// click the start, click the end, click again to confirm (Shift queues legs). It flies to each tile, hovers and lowers
// a rail section (slower than the ground layer); it needs no track beneath it but the same valid ground. SUPPLY MODE
// [Z] (landed at an Airbase) returns the unused rails as Scrap to that Airbase's network. It stays an ordinary,
// vulnerable aircraft.

const TRACK_LAYER = {
    cap: 30,               // rails aboard the Track Layer Train
    heliCap: 20,           // rails aboard a Chinook in Track mode
    railCost: () => BUILDING_DEFS.rail.scrap,   // Scrap per rail = the track price
    layTime: 0.7,          // seconds to lower one rail section (ground) — with the short hop about 1.5–2 s per tile
    heliLayTime: 2.4,      // seconds per tile from the air (slower)
    vmax: 120,             // px/s top speed of the Track Layer Train
    layV: 46,              // construction speed near the front
    resupplyRange: 230,    // px from the Station Manager / Airbase where rails can be bought
    buyStep: 0.15,         // seconds per rail bought
    msgGap: 6
};

Object.assign(BUILDING_DEFS, {
    tracklayer: { name: 'Track Layer Train', hotkey: 'K', scrap: 420 + 30 * 12, fuel: 120, size: 1, hp: 1600, vision: 160, buildTime: 22, rail: true, module: true,
        desc: 'Self-propelled track-laying car (a complete train on its own — no locomotives needed, it never couples). LAY RAILROAD [L] builds track ahead of it tile by tile along a designated route, using the normal track rules (no water, bridges, structures or unexplored ground). Carries 30 rails (included in the price; one per new tile); resupplied at a Station Manager connected to storage for 12 Scrap per rail (AUTO RESUPPLY [G]).' }
});
RAIL_PIECES.push('tracklayer');
RAIL_MODULES.push('tracklayer');
RAIL_FLAT.add('tracklayer');

defineGameMethods({
    // ---- shared helpers -----------------------------------------------------------------------------------------
    isTrackLayerTrain(t) {
        if (!t || t.cars.length !== 1) return false;
        const c = this.getEntityById(t.cars[0]);
        return !!(c && c.type === 'tracklayer');
    },
    trackLayerCar(t) { const c = t && this.getEntityById(t.cars[0]); return c && c.type === 'tracklayer' ? c : null; },
    trackLayerCap(ent) { return ent && ent.type === 'tracklayer' ? TRACK_LAYER.cap : TRACK_LAYER.heliCap; },
    // top speed of a train (rail-trains.js uses this): the Track Layer has its own (slow near the construction front)
    railVmax(t) {
        if (this.isTrackLayerTrain(t)) return t.lay && t.lay.slow ? TRACK_LAYER.layV : TRACK_LAYER.vmax;
        return RAIL.vmax * this.railPower(t);
    },
    trackLayerSay(key, msg) {
        const k = '_tlMsg_' + key;
        if ((this[k] || -99) + TRACK_LAYER.msgGap > this.elapsedTime) return;
        this[k] = this.elapsedTime;
        this.showRadio(msg);
    },
    // ONE tile laid by a layer (ground or air): the normal drag planner decides the connection bits, the normal ground
    // rules decide validity; a NEW tile costs one rail from `ent.rails` and is built finished. -> 'ok' | reason
    trackLayerPlaceTile(prev, P, ent) {
        const path = prev ? [prev, P] : [P];
        const { plan, status } = this.railPlanDrag(path);
        const st = status[path.length - 1];
        if (st === 'bad') return 'bad';
        if (prev && status[0] === 'bad') return 'bad';
        if (prev) {
            const s = P.c > prev.c ? 1 : (P.c < prev.c ? 3 : (P.r > prev.r ? 2 : 0));
            const bits = plan.get(railKey(P.c, P.r)) || 0;
            if (!(bits & (1 << railOpp(s)))) return 'noconn';   // e.g. a station / signal side that cannot branch
        }
        if (st === 'new' && !((ent.rails || 0) > 0)) return 'norails';
        for (const [k, bits] of plan) {
            const t = this.railIndex().tiles.get(k);
            if (t && t.rail && bits) t.rail.conn = (t.rail.conn || 0) | bits;
        }
        if (st === 'new') {
            const x = P.c * TILE_SIZE + 16, y = P.r * TILE_SIZE + 16;
            const bld = this.createBuilding('rail', x, y, true, 0);
            bld.conn = plan.get(railKey(P.c, P.r)) || 0;
            bld.axis0 = (bld.conn & 5) && !(bld.conn & 10) ? 'v' : 'h';
            bld.railFlat = true; bld.vision = 0;
            bld.tc = P.c; bld.tr = P.r;
            this.startConstruction(bld);
            this.completeConstruction(bld, true);
            ent.rails = Math.max(0, (ent.rails || 0) - 1);
            this.spawnImpactParticles(x, y, '#c9b27a', 6);
            if (this.isWorldPointVisible(x, y)) { this.addParticle({ x, y, vx: 0, vy: -10, radius: 3, color: 'rgba(150,140,120,0.5)', life: 0.6, maxLife: 0.6 }); sfx.at(x, y).playConstruction(); }
        }
        this.railMarkDirty();
        return 'ok';
    },
    // the L-shaped route of a lay order (same shape as an engineer's drag), and how many rails it needs
    trackLayPath(c0, r0, c1, r1) { return this.railDragTiles(c0, r0, c1, r1); },
    trackLayStats(path, skipFirst) {
        let need = 0, bad = -1;
        for (let i = 0; i < path.length; i++) {
            const st = this.railTrackTileStatus(path[i].c, path[i].r);
            if (st === 'bad' && bad < 0 && !(skipFirst && i === 0)) bad = i;
            if (st === 'new' && !(skipFirst && i === 0)) need++;
        }
        return { need, bad };
    },
    trackLayBadText(P) { return `ROUTE BLOCKED AT GRID ${this.formatGrid(P.c * TILE_SIZE + 16, P.r * TILE_SIZE + 16)} — TRACK CANNOT CROSS WATER, BRIDGES, STRUCTURES, WALLS OR UNEXPLORED GROUND`; },
    // Station Managers / Airbases that sell rails (operational + connected to storage), nearest first
    railSupplyPoints(x, y, includeAirbase) {
        const out = [];
        for (const S of this.railStationList()) if (this.railMgrOk(S) && this.resConnected(S.mgr)) out.push({ kind: 'station', S, bld: S.mgr, d: Math.hypot(S.mgr.x - x, S.mgr.y - y) });
        if (includeAirbase) for (const b of this.entities) if (b.type === 'airbase' && b.faction === 'player' && !b.underConstruction && !b._removed && !b.ruined && this.resConnected(b)) out.push({ kind: 'airbase', bld: b, d: Math.hypot(b.x - x, b.y - y) });
        return out.sort((a, b) => a.d - b.d);
    },
    // buy rails at `bld` for `ent` (one per call while affordable) -> rails bought
    trackLayerBuyRail(ent, bld) {
        if ((ent.rails || 0) >= this.trackLayerCap(ent)) return 0;
        const c = TRACK_LAYER.railCost();
        if (!this.spendAt(bld, c, 0)) return 0;
        ent.rails = (ent.rails || 0) + 1;
        return 1;
    },

    // ---- Track Layer Train: routing to a tile ----------------------------------------------------------------------
    // like railPlanRoute (station), with a single goal tile (`t.goTile`); a standing car may reverse
    railPlanRouteTile(t, quiet) {
        const g = t.goTile;
        if (!g) return false;
        const tryFrom = (steps, pos, keep) => {
            const hs = steps[keep];
            const ht = this.railStepTile(hs);
            const atEnd = Math.abs(pos - (keep + 1) * 32) < 1;
            if (ht && ht.k === g.k && atEnd) return { steps: [], cost: 0 };
            if (!ht) return null;
            // a standing car may leave its tile by any connected side (the front tile just turned into a curve /
            // junction); a moving one keeps its exit
            const cands = [hs.b];
            if (atEnd && t.v === 0 && ht.kind !== 'station' && ht.kind !== 'gate' && railBits(ht.m) !== 4) for (let s = 0; s < 4; s++) if (s !== hs.a && s !== hs.b) cands.push(s);
            let best = null;
            for (const b of cands) {
                if (!(ht.m & (1 << b))) continue;
                const r = this.railFindRoute({ c: hs.c + RAIL_DC[b], r: hs.r + RAIL_DR[b], a: railOpp(b) }, { c: g.c, r: g.r }, t);
                if (r && (!best || r.cost < best.cost)) { best = r; best.hb = b; }
            }
            return best;
        };
        const hi = this.railHeadIdx(t);
        const keep = Math.max(hi, Math.min(t.steps.length - 1, t._claimIdx || hi));
        let best = tryFrom(t.steps, t.pos, keep), rev = false;
        if (t.v === 0 && t.cars.length) {
            const ti = this.railTailIdx(t);
            const body = t.steps.slice(ti, hi + 1);
            const rs = this.railRevSteps(body);
            const L = this.railLen(t);
            const rpos = body.length * 32 - ((t.pos - L) - ti * 32);
            const alt = tryFrom(rs, rpos, rs.length - 1);
            if (alt && (!best || alt.cost + 3 < best.cost)) { best = alt; rev = { rs, rpos }; }
        }
        if (!best) { t.routeGo = null; if (!quiet) t.status = 'NO TRACK ROUTE'; return false; }
        if (rev) { if (best.hb !== undefined) rev.rs[rev.rs.length - 1].b = best.hb; t.steps = rev.rs.concat(best.steps); t.pos = rev.rpos; t.cars.reverse(); this.railValidate(t); t.resv = this.railHeadIdx(t); }
        else { if (best.hb !== undefined) t.steps[keep].b = best.hb; t.steps = t.steps.slice(0, keep + 1).concat(best.steps); t.resv = Math.min(t.resv || 0, keep); }
        t.routeGo = g.k;
        t.status = '';
        if (this._railOcc) { this.railRelease(t); this.railOccupy(t, this.railHeadIdx(t)); }
        return true;
    },
    railGoTo(t, c, r) {
        t.goTile = { c, r, k: railKey(c, r) }; t.routeGo = null;
        return this.railPlanRouteTile(t, true);
    },
    railGoArrive(t) { t.goTile = null; t.routeGo = null; t.v = 0; },
    trackLayerHead(t) {
        const car = this.trackLayerCar(t);
        return car ? { c: Math.floor(car.x / TILE_SIZE), r: Math.floor(car.y / TILE_SIZE) } : null;
    },
    trackLayerAt(t, p) { const h = this.trackLayerHead(t); return !!(h && h.c === p.c && h.r === p.r && t.v < 0.5 && !t.goTile && Math.abs(t.pos - Math.round(t.pos / 32) * 32) < 2.5); },

    // ---- Track Layer Train: orders -------------------------------------------------------------------------------
    // the start tile of the next leg: the end of the last queued leg, else the tile the car stands on
    trackLayerLegStart(t, queue) {
        if (queue && t.lay && t.lay.legs && t.lay.legs.length) { const l = t.lay.legs[t.lay.legs.length - 1]; return l[l.length - 1]; }
        return this.trackLayerHead(t);
    },
    trackLayerOrder(t, path, queue) {
        if (!this.isTrackLayerTrain(t) || !t.valid) return false;
        if (!queue || !t.lay || !t.lay.legs.length) {
            t.lay = { legs: [path], i: 1, phase: 'go', t: 0, why: '', slow: false };
            t.mode = 'lay'; t.dest = null; t.dwell = null; t.paused = false; t.goTile = null; t.routeGo = null;
        } else t.lay.legs.push(path);
        t.status = '';
        sfx.playRadioAck('confirm');
        const st = this.trackLayStats(path, true);
        this.showRadio(`🛤 ${t.name.toUpperCase()}: LAYING ${st.need} NEW TILE${st.need === 1 ? '' : 'S'}${queue ? ' (QUEUED)' : ''} — ${this.trackLayerCar(t).rails} RAILS ABOARD.`);
        this.railUiChanged();
        return true;
    },
    trackLayerStopJob(t, why) {
        if (t.lay) t.lay = null;
        t.goTile = null; t.routeGo = null;
        if (t.mode === 'lay') t.mode = 'idle';
        if (why) t.status = why;
    },
    trackLayerBlock(t, why) {
        if (!t.lay) return;
        t.lay.phase = 'blocked'; t.lay.why = why; t.lay.slow = false;
        t.goTile = null; t.routeGo = null;
        t.status = why;
        sfx.playRadioAck('alert');
        this.trackLayerSay('blk' + t.id, `🛤 ${t.name.toUpperCase()}: ${why}.`);
        this.railUiChanged();
    },
    trackLayerResume(t) {
        if (!t.lay) return;
        if (t.lay.phase === 'blocked') { t.lay.phase = t.lay.wasResupply ? 'resupply' : 'go'; t.lay.why = ''; t.status = ''; t.lay.resupplyFail = false; }
        sfx.playRadioAck('confirm');
        this.railUiChanged();
    },
    trackLayerToggleAuto(cars) {
        const on = !cars.every(c => c.autoRails !== false);
        for (const c of cars) c.autoRails = on;
        this.showRadio(`🛤 AUTO RESUPPLY RAILS: ${on ? 'ON — returns to a Station Manager when empty, then continues' : 'OFF — stops when out of rails'}.`);
        sfx.playRadioAck('select');
        this.updateCommandGrid(); this.updateSelectionUI();
    },
    trackLayerStartResupply(t, manual) {
        const car = this.trackLayerCar(t);
        if (!car) return false;
        if (!t.lay) { t.lay = { legs: [], i: 1, phase: 'go', t: 0, why: '', slow: false }; t.mode = 'lay'; t.dest = null; t.dwell = null; }
        // the nearest station with an operational, connected manager that the car can reach on the track
        const pts = this.railSupplyPoints(car.x, car.y, false);
        for (const p of pts) {
            const mid = p.S.tiles[Math.floor(p.S.tiles.length / 2)];
            if (!mid) continue;
            if (Math.hypot(p.bld.x - car.x, p.bld.y - car.y) <= TRACK_LAYER.resupplyRange && t.v < 0.5) { t.lay.phase = 'resupply'; t.lay.resSt = p.S.id; t.lay.bought = 0; t.goTile = null; return true; }
            if (this.railGoTo(t, mid.c, mid.r)) {
                t.lay.phase = 'resupply'; t.lay.resSt = p.S.id; t.lay.bought = 0; t.lay.slow = false;
                this.showRadio(`🛤 ${t.name.toUpperCase()}: ${manual ? 'RESUPPLYING' : 'OUT OF RAILS'} — HEADING TO ${(p.S.st.stationName || 'THE STATION').toUpperCase()} FOR RAILS (12 SCRAP EACH).`);
                return true;
            }
        }
        t.goTile = null;
        this.trackLayerBlock(t, pts.length ? 'NO STATION MANAGER REACHABLE BY TRACK — RAILS CANNOT BE RESUPPLIED' : 'NO OPERATIONAL STATION MANAGER CONNECTED TO STORAGE — RAILS CANNOT BE RESUPPLIED');
        t.lay && (t.lay.wasResupply = true);
        return false;
    },

    // ---- Track Layer Train: per-frame job (called from updateTrains before the train moves) -----------------------
    trackLayerTick(t, dt) {
        const L = t.lay, car = this.trackLayerCar(t);
        if (!L) return;
        if (!car || car.wrecked || !t.valid) { this.trackLayerStopJob(t); return; }
        car.layP = null;
        if (L.phase === 'blocked') return;
        // resupply: drive to the station, buy rails, then back to work
        if (L.phase === 'resupply') {
            const S = this.railStation(L.resSt);
            if (!S || !this.railMgrOk(S) || !this.resConnected(S.mgr)) { L.phase = 'go'; return this.trackLayerStartResupply(t); }
            if (t.goTile || t.v > 0.5) return;
            if (Math.hypot(S.mgr.x - car.x, S.mgr.y - car.y) > TRACK_LAYER.resupplyRange) {
                const mid = S.tiles[Math.floor(S.tiles.length / 2)];
                if (!this.railGoTo(t, mid.c, mid.r)) { L.wasResupply = true; this.trackLayerBlock(t, 'NO TRACK ROUTE TO THE STATION FOR RAILS'); }
                return;
            }
            L.t += dt;
            while (L.t >= TRACK_LAYER.buyStep) {
                L.t -= TRACK_LAYER.buyStep;
                const got = this.trackLayerBuyRail(car, S.mgr);
                if (got) { L.bought = (L.bought || 0) + got; continue; }
                // full, or the network ran dry
                L.t = 0;
                const full = car.rails >= TRACK_LAYER.cap;
                if (!full && !(L.bought > 0)) { L.wasResupply = true; L.resupplyFail = true; this.trackLayerBlock(t, `${(S.st.stationName || 'THE STATION').toUpperCase()} HAS NO SCRAP FOR RAILS (${TRACK_LAYER.railCost()} SCRAP EACH)`); return; }
                this.showRadio(`🛤 ${t.name.toUpperCase()}: ${L.bought} RAIL${L.bought === 1 ? '' : 'S'} LOADED (${L.bought * TRACK_LAYER.railCost()} SCRAP)${full ? '' : ' — PARTIAL, THE NETWORK RAN SHORT'}. ${L.legs.length ? 'RETURNING TO THE CONSTRUCTION FRONT.' : ''}`);
                L.phase = 'go'; L.bought = 0; L.wasResupply = false;
                if (!L.legs.length) this.trackLayerStopJob(t);
                return;
            }
            return;
        }
        // laying
        const leg = L.legs[0];
        if (!leg) { this.trackLayerStopJob(t); this.showRadio(`🛤 ${t.name.toUpperCase()}: TRACK COMPLETE — ${car.rails} RAILS LEFT.`); sfx.playRadioAck('confirm'); this.railUiChanged(); return; }
        if (L.i >= leg.length) { L.legs.shift(); L.i = 1; return; }
        const prev = leg[L.i - 1], P = leg[L.i];
        const st = this.railTrackTileStatus(P.c, P.r);
        if (st === 'bad') { this.trackLayerBlock(t, this.trackLayBadText(P)); return; }
        if (st === 'new' && !(car.rails > 0)) {
            if (car.autoRails !== false) { this.trackLayerStartResupply(t); return; }
            this.trackLayerBlock(t, 'OUT OF RAILS — RESUPPLY AT A STATION MANAGER (RESUPPLY RAILS [J]; AUTO RESUPPLY IS OFF)');
            return;
        }
        // stand on the previous tile (finished track) before laying the next one
        if (!this.trackLayerAt(t, prev)) {
            const h = this.trackLayerHead(t);
            L.slow = h ? Math.abs(h.c - prev.c) + Math.abs(h.r - prev.r) <= 2 : false;
            if (t.goTile && t.goTile.k === railKey(prev.c, prev.r)) return;   // on the way
            if (t.v > 0.5) return;
            if (!this.railGoTo(t, prev.c, prev.r)) this.trackLayerBlock(t, 'NO FINISHED TRACK LEADS TO THE CONSTRUCTION FRONT');
            L.t = 0;
            return;
        }
        L.slow = true;
        L.t += dt;
        car.layP = { c: P.c, r: P.r, f: Math.min(1, L.t / TRACK_LAYER.layTime) };
        if (L.t < TRACK_LAYER.layTime) return;
        L.t = 0;
        const res = this.trackLayerPlaceTile(prev, P, car);
        if (res === 'norails') return;   // handled next tick (resupply / block)
        if (res !== 'ok') { this.trackLayerBlock(t, res === 'bad' ? this.trackLayBadText(P) : 'CANNOT CONNECT THE TRACK THERE (STATION, GATE OR SIGNAL IN THE WAY)'); return; }
        L.i++;
        if (this.selectedIds.has(car.id)) this.updateSelectionUI();
    },

    // ---- Supply Chinook: Track Layer mode ------------------------------------------------------------------------
    heliAirbaseUnder(h) {
        if (!h || !h.landed) return null;
        for (const b of this.entities) {
            if (b.type !== 'airbase' || b.faction !== 'player' || b.underConstruction || b._removed || b.ruined) continue;
            const R = (b.size || 4) * TILE_SIZE / 2 + (typeof AIRBASE_SERVICE !== 'undefined' ? AIRBASE_SERVICE.padMargin : 40);
            if (Math.hypot(h.x - b.x, h.y - b.y) <= R) return b;
        }
        return null;
    },
    heliRailConvertBlock(h, toTrack) {
        if (h.flightTransition > 0 || !h.landed) return 'LAND AT AN AIRBASE FIRST (NOT IN FLIGHT)';
        const ab = this.heliAirbaseUnder(h);
        if (!ab) return 'ONLY AT AN AIRBASE (LAND ON ITS APRON)';
        // V14 (cargo warning): supply cargo / Scrap / Oil aboard no longer blocks the conversion — heliToggleRailMode
        // asks first and destroys it (never converts it into rails); passengers step off
        if (!toTrack && h.layJob) return 'STOP THE TRACK JOB FIRST';
        return '';
    },
    heliCargoKinds() { return { res: true, inv: true }; },
    heliToggleRailMode(helis, confirmed) {
        if (!confirmed) {
            const conv = helis.filter(h => h.railMode !== 'track' && !this.heliRailConvertBlock(h, true));
            const loss = this.cargoLossLines(this.cargoLossTally(conv, this.heliCargoKinds()));
            if (loss.length) {
                const ids = helis.map(h => h.id);
                this.confirmCargoLoss(conv.length === 1 ? `Convert ${conv[0].name} to Track mode?` : `Convert ${conv.length} Chinooks to Track mode?`,
                    'convert', loss, () => this.heliToggleRailMode(ids.map(id => this.getEntityById(id)).filter(h => h && !h._removed), true));
                return;
            }
        }
        for (const h of helis) {
            const toTrack = h.railMode !== 'track';
            const why = this.heliRailConvertBlock(h, toTrack);
            if (why) { this.showRadio(`🚁 ${h.name.toUpperCase()}: ${why}.`); sfx.playRadioAck('alert'); continue; }
            const ab = this.heliAirbaseUnder(h);
            if (toTrack) {
                const lost = this.cargoLossLines(this.cargoLossTally([h], this.heliCargoKinds()));
                this.discardCargo(h, this.heliCargoKinds());
                if (lost.length) this.showRadio(`🚁 ${h.name.toUpperCase()}: CARGO DESTROYED — ${lost.join(', ')}.`);
                if (h.passengers && h.passengers.length) this.unloadVehiclePassengers(h);   // landed: they step off
                h.railMode = 'track'; h.supply = false; h.cargoMode = 'supply';
                if (h.rails === undefined) h.rails = 0;
                if (h.autoRails === undefined) h.autoRails = true;
                let n = 0; while (this.trackLayerBuyRail(h, ab)) n++;
                this.showRadio(`🚁 ${h.name.toUpperCase()}: TRACK LAYER MODE — ${h.rails}/${TRACK_LAYER.heliCap} RAILS${n ? ` (${n * TRACK_LAYER.railCost()} SCRAP)` : ' (NO SCRAP IN THE AIRBASE NETWORK)'}. LAY RAILROAD [L].`);
            } else {
                const back = (h.rails || 0) * TRACK_LAYER.railCost();
                if (back > 0) this.refundAt(ab, back, 0);   // (was depositAt(ab.x, ab.y, …) — wrong arguments)
                h.rails = 0; h.railMode = undefined; h.supply = true; h.layJob = null;
                this.showRadio(`🚁 ${h.name.toUpperCase()}: NORMAL SUPPLY MODE${back ? ` — UNUSED RAILS RETURNED AS ${back} SCRAP` : ''}.`);
            }
            sfx.playRadioAck('confirm');
        }
        this.updateCommandGrid(); this.updateSelectionUI();
    },
    // path = full route; skip = 1 when its first tile is the previous leg's end (already planned)
    heliLayOrder(h, path, queue, skip = 0) {
        const leg = { p: path, s: skip };
        if (!queue || !h.layJob || !h.layJob.legs.length) h.layJob = { legs: [leg], i: skip, phase: 'go', t: 0, why: '' };
        else h.layJob.legs.push(leg);
        h.orders = [];
        h.state = 'raillay'; h.targetPos = null; h.targetId = null; h.holdPosition = false;
        if (h.landed && this.ensureAirborneForMove) this.ensureAirborneForMove(h);
        const st = this.trackLayStats(path, !!skip);
        sfx.playRadioAck('confirm');
        this.showRadio(`🚁 ${h.name.toUpperCase()}: AERIAL TRACK — ${st.need} NEW TILE${st.need === 1 ? '' : 'S'}${queue ? ' (QUEUED)' : ''}, ${h.rails} RAILS ABOARD.`);
        this.updateCommandGrid(); this.updateSelectionUI();
    },
    heliLayBlock(h, why) {
        const J = h.layJob;
        if (!J) return;
        J.phase = 'blocked'; J.why = why;
        h.state = 'idle'; h.targetPos = null;
        sfx.playRadioAck('alert');
        this.trackLayerSay('hblk' + h.id, `🚁 ${h.name.toUpperCase()}: ${why}.`);
        if (this.selectedIds.has(h.id)) { this.updateCommandGrid(); this.updateSelectionUI(); }
    },
    heliLayResume(h) {
        const J = h.layJob;
        if (!J) return;
        J.phase = J.wasResupply ? 'resupply' : 'go'; J.why = ''; J.wasResupply = false;
        h.state = 'raillay';
        if (h.landed && this.ensureAirborneForMove) this.ensureAirborneForMove(h);
        sfx.playRadioAck('confirm');
        this.updateCommandGrid(); this.updateSelectionUI();
    },
    heliStartRailResupply(h, manual) {
        if (!h.layJob) h.layJob = { legs: [], i: 0, phase: 'go', t: 0, why: '' };
        const pts = this.railSupplyPoints(h.x, h.y, true);
        if (!pts.length) { h.layJob.wasResupply = true; this.heliLayBlock(h, 'NO STATION MANAGER OR AIRBASE CONNECTED TO STORAGE — RAILS CANNOT BE RESUPPLIED'); return false; }
        h.layJob.phase = 'resupply'; h.layJob.resId = pts[0].bld.id; h.layJob.bought = 0; h.layJob.t = 0;
        h.state = 'raillay';
        if (h.landed && this.ensureAirborneForMove) this.ensureAirborneForMove(h);
        this.showRadio(`🚁 ${h.name.toUpperCase()}: ${manual ? 'RESUPPLYING RAILS' : 'OUT OF RAILS'} AT ${pts[0].kind === 'airbase' ? 'THE AIRBASE' : (pts[0].S.st.stationName || 'THE STATION').toUpperCase()} (12 SCRAP EACH).`);
        return true;
    },
    // state 'raillay' (from updateFriendlyMobile): fly to each tile, hover, lower a rail section. true = handled
    heliLayStep(h, dt) {
        if (this.samAirBlock(h)) { if (h.layJob) this.heliLayBlock(h, 'SAM-DEFENDED NEW JERSEY AIRSPACE — NO TRACK LAYING HERE'); else { h.state = 'idle'; h.targetPos = null; } return true; }   // V14 fix
        const J = h.layJob;
        if (!J || h.railMode !== 'track') { h.state = 'idle'; return false; }
        h.layP = null;
        if (J.phase === 'blocked') { h.state = 'idle'; return false; }
        if (h.landed || h.flightTransition > 0) { if (h.landed && !(h.flightTransition > 0) && this.ensureAirborneForMove) this.ensureAirborneForMove(h); return false; }   // the normal flight code runs the takeoff
        if (this.heliFuelEmpty && this.heliFuelEmpty(h)) { this.heliLayBlock(h, 'OUT OF FUEL'); return true; }
        if (J.phase === 'resupply') {
            const b = this.getEntityById(J.resId);
            if (!b || b._removed || !this.resConnected(b)) { J.phase = 'go'; this.heliStartRailResupply(h); return true; }
            const d = Math.hypot(b.x - h.x, b.y - h.y);
            if (d > TRACK_LAYER.resupplyRange * 0.6) { this.moveEntityToward(h, b.x, b.y, dt); return true; }
            this.heliHover(h, dt, h.x, h.y);
            J.t += dt;
            while (J.t >= TRACK_LAYER.buyStep) {
                J.t -= TRACK_LAYER.buyStep;
                if (this.trackLayerBuyRail(h, b)) { J.bought = (J.bought || 0) + 1; continue; }
                J.t = 0;
                const full = h.rails >= TRACK_LAYER.heliCap;
                if (!full && !(J.bought > 0)) { J.wasResupply = true; this.heliLayBlock(h, `NO SCRAP FOR RAILS AT THE ${b.type === 'airbase' ? 'AIRBASE' : 'STATION'} (${TRACK_LAYER.railCost()} SCRAP EACH)`); return true; }
                this.showRadio(`🚁 ${h.name.toUpperCase()}: ${J.bought} RAILS LOADED${full ? '' : ' (PARTIAL)'}.${J.legs.length ? ' RETURNING TO THE ROUTE.' : ''}`);
                J.phase = 'go'; J.bought = 0;
                if (!J.legs.length) { h.layJob = null; h.state = 'idle'; }
                return true;
            }
            return true;
        }
        const leg = J.legs[0];
        if (!leg) { h.layJob = null; h.state = 'idle'; this.showRadio(`🚁 ${h.name.toUpperCase()}: AERIAL TRACK COMPLETE — ${h.rails} RAILS LEFT.`); if (this.selectedIds.has(h.id)) { this.updateCommandGrid(); this.updateSelectionUI(); } return true; }
        if (J.i >= leg.p.length) { J.legs.shift(); J.i = J.legs[0] ? J.legs[0].s : 0; return true; }
        const P = leg.p[J.i], prev = J.i > 0 ? leg.p[J.i - 1] : null;
        const st = this.railTrackTileStatus(P.c, P.r);
        if (st === 'bad') { this.heliLayBlock(h, this.trackLayBadText(P)); return true; }
        if (st === 'new' && !(h.rails > 0)) {
            if (h.autoRails !== false) { this.heliStartRailResupply(h); return true; }
            this.heliLayBlock(h, 'OUT OF RAILS — RESUPPLY RAILS [J] (AUTO RESUPPLY IS OFF)');
            return true;
        }
        const x = P.c * TILE_SIZE + 16, y = P.r * TILE_SIZE + 16;
        const d = Math.hypot(x - h.x, y - h.y);
        if (d > 7) { J.t = 0; this.moveEntityToward(h, x, y, dt); return true; }
        this.heliHover(h, dt, x, y);
        J.t += dt;
        h.layP = { c: P.c, r: P.r, f: Math.min(1, J.t / TRACK_LAYER.heliLayTime) };
        if (J.t < TRACK_LAYER.heliLayTime) return true;
        J.t = 0;
        const res = this.trackLayerPlaceTile(prev && this.railTile(prev.c, prev.r) ? prev : null, P, h);
        if (res === 'norails') return true;
        if (res !== 'ok') { this.heliLayBlock(h, res === 'bad' ? this.trackLayBadText(P) : 'CANNOT CONNECT THE TRACK THERE'); return true; }
        J.i++;
        if (this.selectedIds.has(h.id)) this.updateSelectionUI();
        return true;
    },
    heliHover(h, dt, x, y) { this.moveEntityToward(h, x, y, dt); },   // the flight model brakes into a hover over the point

    // ---- LAY RAILROAD targeting (ground layer and Chinook share it) ----------------------------------------------
    startTrackLayTargeting(kind, id) {
        this.buildPlacementType = null;
        this.targetingMode = kind === 'heli' ? 'heliraillay' : 'raillay';
        this._layId = id; this._layPend = null; this._layStart = null;
        this.showRadio(kind === 'heli' ? '🚁 AERIAL TRACK: CLICK THE START TILE, THEN THE END TILE, THEN CLICK AGAIN TO CONFIRM (SHIFT QUEUES · Q CANCELS).' : '🛤 LAY RAILROAD: CLICK THE DESTINATION, THEN CLICK AGAIN TO CONFIRM (SHIFT QUEUES · Q CANCELS).');
        sfx.playRadioAck('select');
        this.updateCommandGrid();
    },
    cancelTrackLayTargeting() { this._layPend = null; this._layStart = null; this._layId = null; },
    // the route the preview shows right now (pending end, else the mouse tile)
    trackLayPreviewPath() {
        const queue = this.shiftDown;
        const mc = Math.floor(this.mouseWorld.x / TILE_SIZE), mr = Math.floor(this.mouseWorld.y / TILE_SIZE);
        const end = this._layPend || { c: mc, r: mr };
        if (this.targetingMode === 'raillay') {
            const t = this.railTrain(this._layId);
            if (!t) return null;
            const s = this.trackLayerLegStart(t, queue);
            return s ? { path: this.trackLayPath(s.c, s.r, end.c, end.r), skipFirst: true, ent: this.trackLayerCar(t) } : null;
        }
        const h = this.getEntityById(this._layId);
        if (!h) return null;
        let s = this._layStart;
        if (!s && queue && h.layJob && h.layJob.legs.length) { const l = h.layJob.legs[h.layJob.legs.length - 1].p; s = l[l.length - 1]; }
        if (!s) return { path: [end], skipFirst: false, ent: h, startOnly: true };
        const chained = !this._layStart;   // a queued leg starts on the previous leg's last tile (already planned)
        return { path: this.trackLayPath(s.c, s.r, end.c, end.r), skipFirst: chained, ent: h };
    },
    executeTrackLayClick(wx, wy) {
        const c = Math.floor(wx / TILE_SIZE), r = Math.floor(wy / TILE_SIZE);
        const queue = this.shiftDown;
        const heli = this.targetingMode === 'heliraillay';
        const near = (p) => p && Math.abs(p.c - c) <= 1 && Math.abs(p.r - r) <= 1;
        if (heli) {
            const h = this.getEntityById(this._layId);
            if (!h || h.railMode !== 'track') { this.targetingMode = null; this.updateCommandGrid(); return; }
            const chained = queue && h.layJob && h.layJob.legs.length;
            if (!this._layStart && !chained) { this._layStart = { c, r }; this.showRadio('🚁 START SET — CLICK THE END TILE.'); sfx.playRadioAck('select'); return; }
        }
        if (!this._layPend || !near(this._layPend)) {
            this._layPend = { c, r };
            const pv = this.trackLayPreviewPath();
            if (pv) { const st = this.trackLayStats(pv.path, pv.skipFirst); this.showRadio(`🛤 ROUTE: ${st.need} NEW TILE${st.need === 1 ? '' : 'S'} · ${pv.ent ? pv.ent.rails : 0} RAILS ABOARD${st.bad >= 0 ? ' · BLOCKED (RED)' : ''} — CLICK AGAIN TO CONFIRM.`); }
            sfx.playRadioAck('select');
            return;
        }
        const pv = this.trackLayPreviewPath();
        if (!pv || pv.path.length < (pv.skipFirst ? 2 : 1)) { this.showRadio('🛤 ROUTE TOO SHORT.'); sfx.playRadioAck('alert'); return; }
        const st = this.trackLayStats(pv.path, pv.skipFirst);
        if (st.bad >= 0) { this.showRadio('🛤 ' + this.trackLayBadText(pv.path[st.bad]) + '.'); sfx.playRadioAck('alert'); return; }
        if (heli) {
            const h = this.getEntityById(this._layId);
            this.heliLayOrder(h, pv.path, queue, pv.skipFirst ? 1 : 0);
        } else {
            const t = this.railTrain(this._layId);
            if (t) this.trackLayerOrder(t, pv.path, queue);
        }
        this._layPend = null; this._layStart = null;
        if (!queue) { this.targetingMode = null; this._layId = null; }
        this.updateCommandGrid();
    },

    // ---- command slots ----------------------------------------------------------------------------------------------
    trackLayerCommandSlots(t, place) {
        const car = this.trackLayerCar(t);
        const mk = (slot, icon, label, hotkey, title, desc, action, extra) => place(slot, Object.assign({ icon, cat: 'vehicle', label, hotkey, title, cost: hotkey ? 'Hotkey: ' + hotkey : '', desc, action }, extra || {}));
        const L = t.lay;
        mk(0, 'lay_rail', 'LAY RAILROAD', 'L', 'Lay track along a route', 'Click the destination (preview: route, new tiles, rails needed), then click again to confirm; Shift queues more legs; Q cancels the preview. The layer builds finished track tile by tile ahead of itself — never over water, bridges, structures or unexplored ground — one rail per new tile.', () => this.startTrackLayTargeting('train', t.id), { cat: 'build', disabled: !t.valid, active: this.targetingMode === 'raillay', cost: `${car.rails}/${TRACK_LAYER.cap} rails aboard · ${TRACK_LAYER.layTime}s per tile` });
        if (L && L.phase === 'blocked') mk(1, 'rail_start', 'RESUME LAY', 'H', 'Resume the track job', 'Tries again after the reason was fixed (rails resupplied, route cleared).', () => this.trackLayerResume(t));
        mk(2, 'rail_resupply', 'RESUPPLY RAILS', 'J', 'Fetch rails now', `Drives to the nearest operational Station Manager connected to storage and buys rails (${TRACK_LAYER.railCost()} Scrap each, partial when short), then continues any track job.`, () => this.trackLayerStartResupply(t, true), { cat: 'support', disabled: !t.valid || car.rails >= TRACK_LAYER.cap, cost: `${TRACK_LAYER.railCost()} Scrap per rail · ${TRACK_LAYER.cap - car.rails} missing` });
        const auto = car.autoRails !== false;
        mk(3, auto ? 'auto_rails_on' : 'auto_rails_off', auto ? 'AUTO RAILS: ON' : 'AUTO RAILS: OFF', 'G', 'Auto Resupply Rails', 'ON: out of rails, the layer drives to a Station Manager, buys rails, returns and continues (it stops with a warning if no station can supply it). OFF: it stops when the rails run out.', () => this.trackLayerToggleAuto([car]), { cat: 'support' });
        mk(4, 'stop', 'STOP TRAIN', 'X', 'Stop', 'Ends the track job / travel; the car brakes to a stop.', () => this.railStop(t));
        mk(5, 'rail_send', 'SEND TO', 'T', 'Send to a station', 'Click a station: the layer drives there (any track job ends).', () => { this.targetingMode = 'railsend'; this._railSendId = t.id; this.showRadio('🚆 CLICK A STATION TO SEND ' + t.name.toUpperCase() + ' THERE.'); this.updateCommandGrid(); }, { disabled: !t.valid, active: this.targetingMode === 'railsend' });
        mk(6, 'rail_network', 'NETWORK', 'K', 'Railway Network map', 'Opens the Railway Network screen centred on the layer.', () => this.openRailNet(t.id));
        mk(7, 'rail_rename', 'RENAME', 'E', 'Rename', 'Opens the schedule screen with the name field.', () => this.openRailModal('schedule', t.id, true));
        mk(8, 'dismantle', 'DISMANTLE', 'Z', 'Dismantle the layer', 'A standing Track Layer is taken apart by engineers (60% refund; unused rails are destroyed — you are asked first).', () => this.railDismantleTrain(t), { cat: 'danger' });
    },
    heliRailSlots(helis, place) {
        const track = helis.filter(h => h.railMode === 'track');
        const toTrack = track.length < helis.length;
        place(14, {
            icon: toTrack ? 'heli_rail_mode' : 'heli_supply_mode', label: toTrack ? 'TRACK MODE' : 'SUPPLY MODE', hotkey: 'Z',
            title: toTrack ? 'Convert to Track Layer mode (at an Airbase)' : 'Back to Normal Supply mode (at an Airbase)',
            cost: toTrack ? `Landed at an Airbase · cargo aboard is destroyed (asked first), passengers step off · ${TRACK_LAYER.heliCap} rails (${TRACK_LAYER.railCost()} Scrap each)` : 'Landed at an Airbase · unused rails return as Scrap',
            desc: 'TRACK MODE: the Chinook carries rails instead of supplies and lays track from the air (no track needed beneath it, same ground rules). Only while landed at an Airbase. Supplies, ammunition, Scrap or Oil still aboard are DESTROYED, never converted (a warning asks first, so you can unload them yourself); passengers step off. SUPPLY MODE restores the normal supply functions.',
            action: () => this.heliToggleRailMode(helis)
        });
        if (track.length !== 1 || helis.length !== 1) return;
        const h = track[0], J = h.layJob;
        place(9, { icon: 'lay_rail', cat: 'build', label: 'LAY RAILROAD', hotkey: 'L', title: 'Aerial track route', cost: `${h.rails}/${TRACK_LAYER.heliCap} rails · ${TRACK_LAYER.heliLayTime}s per tile`, desc: 'Click the start tile, the end tile, then click again to confirm (Shift queues legs from the last end; Q cancels). The Chinook flies to each tile, hovers and lowers a rail section. Same ground rules as any track: no water, bridges, structures or unexplored ground; one rail per new tile.', active: this.targetingMode === 'heliraillay', action: () => this.startTrackLayTargeting('heli', h.id) });
        if (J && J.phase === 'blocked') place(10, { icon: 'rail_start', cat: 'vehicle', label: 'RESUME LAY', hotkey: 'H', title: 'Resume the track job', cost: 'Hotkey: H', desc: 'Tries again after the reason was fixed.', action: () => this.heliLayResume(h) });
        place(11, { icon: 'rail_resupply', cat: 'support', label: 'RESUPPLY RAILS', hotkey: 'J', title: 'Fetch rails now', cost: `${TRACK_LAYER.railCost()} Scrap per rail at a Station Manager or Airbase connected to storage`, desc: 'Flies to the nearest Station Manager or Airbase connected to a storage network and buys rails (partial when short), then continues any track job.', disabled: h.rails >= TRACK_LAYER.heliCap, action: () => this.heliStartRailResupply(h, true) });
        const auto = h.autoRails !== false;
        place(12, { icon: auto ? 'auto_rails_on' : 'auto_rails_off', cat: 'support', label: auto ? 'AUTO RAILS: ON' : 'AUTO RAILS: OFF', hotkey: 'G', title: 'Auto Resupply Rails', cost: 'Hotkey: G', desc: 'ON: out of rails, the Chinook flies to a supply point, buys rails and returns. OFF: it stops when out of rails.', action: () => this.trackLayerToggleAuto([h]) });
    },

    // ---- rendering -----------------------------------------------------------------------------------------------------
    // the arm lowering a rail section onto the next tile (world frame, from renderTrains / the aircraft pass)
    drawTrackLayFx(ctx, ent) {
        const P = ent.layP;
        if (!P) return;
        const x = P.c * TILE_SIZE + 16, y = P.r * TILE_SIZE + 16, f = P.f;
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.6 * f;
        const dx = x - ent.x, dy = y - ent.y;
        const m = Math.abs(dx) >= Math.abs(dy) ? 10 : 5;
        ctx.translate(x, y);
        const drop = (1 - f) * (ent.category === 'vehicle' ? 22 : 9);
        ctx.drawImage(railTrackSprite(m, m === 10 ? 'h' : 'v'), -16, -16 - drop);
        ctx.restore();
        // cable / arm
        ctx.strokeStyle = ent.category === 'vehicle' ? 'rgba(200,200,190,0.8)' : '#484f58';
        ctx.lineWidth = ent.category === 'vehicle' ? 1 : 2;
        ctx.beginPath(); ctx.moveTo(ent.x, ent.y - (ent.category === 'vehicle' ? 6 : 2)); ctx.lineTo(x, y - (1 - f) * (ent.category === 'vehicle' ? 22 : 9)); ctx.stroke();
        if (f > 0.85 && Math.random() < 0.35 && this.isWorldPointVisible(x, y)) this.spawnImpactParticles(x + (Math.random() - 0.5) * 20, y + (Math.random() - 0.5) * 8, '#c9b27a', 1);
    },
    // planned route of a selected layer + the LAY RAILROAD preview
    renderTrackLayPreview(ctx) {
        const drawPath = (path, alpha, mark) => {
            ctx.save();
            for (let i = 0; i < path.length; i++) {
                const p = path[i], st = mark ? mark[i] : this.railTrackTileStatus(p.c, p.r);
                ctx.fillStyle = st === 'bad' ? `rgba(248,81,73,${0.35 * alpha})` : (st === 'existing' ? `rgba(88,166,255,${0.18 * alpha})` : `rgba(210,168,255,${0.25 * alpha})`);
                ctx.strokeStyle = st === 'bad' ? '#f85149' : (st === 'existing' ? '#58a6ff' : '#d2a8ff');
                ctx.globalAlpha = alpha;
                ctx.lineWidth = 1;
                ctx.fillRect(p.c * TILE_SIZE, p.r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
                ctx.strokeRect(p.c * TILE_SIZE + 0.5, p.r * TILE_SIZE + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
            }
            ctx.restore();
        };
        // planned legs of selected layers (faint)
        for (const id of this.selectedIds) {
            const e = this.getEntityById(id);
            if (!e) continue;
            if (e.category === 'traincar' && e.type === 'tracklayer') { const t = this.railTrainOfCar(e); if (t && t.lay) t.lay.legs.forEach((leg, li) => drawPath(li === 0 ? leg.slice(t.lay.i) : leg, 0.5)); }
            else if (e.layJob) e.layJob.legs.forEach((leg, li) => drawPath(leg.p.slice(li === 0 ? e.layJob.i : leg.s), 0.5));
        }
        if (this.targetingMode !== 'raillay' && this.targetingMode !== 'heliraillay') return;
        const pv = this.trackLayPreviewPath();
        if (!pv) return;
        const path = pv.skipFirst ? pv.path.slice(1) : pv.path;
        drawPath(path, this._layPend ? 1 : 0.75);
        const st = this.trackLayStats(pv.path, pv.skipFirst);
        const last = pv.path[pv.path.length - 1];
        const lx = last.c * TILE_SIZE + 16, ly = last.r * TILE_SIZE + 16;
        ctx.font = 'bold 12px VT323, monospace';
        const have = pv.ent ? pv.ent.rails || 0 : 0;
        ctx.fillStyle = st.bad >= 0 ? '#ff7b72' : (st.need > have ? '#f2cc60' : '#d2a8ff');
        const txt = pv.startOnly ? 'CLICK THE START TILE' : `${st.need} NEW TILE${st.need === 1 ? '' : 'S'} · ${have} RAILS${st.need > have ? ' (RESUPPLY NEEDED)' : ''}${st.bad >= 0 ? ' · BLOCKED' : ''}${this._layPend ? ' · CLICK TO CONFIRM' : ''}`;
        ctx.fillText(txt, lx - 50, ly - 20);
        if (this._layPend) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.strokeRect(this._layPend.c * TILE_SIZE - 1, this._layPend.r * TILE_SIZE - 1, TILE_SIZE + 2, TILE_SIZE + 2); }
        if (this._layStart) { ctx.strokeStyle = '#d2a8ff'; ctx.lineWidth = 2; ctx.strokeRect(this._layStart.c * TILE_SIZE - 1, this._layStart.r * TILE_SIZE - 1, TILE_SIZE + 2, TILE_SIZE + 2); }
    },
    // a Chinook in Track mode carries a rail bundle in a sling (render-only, world frame)
    drawHeliRailBundle(ctx, h) {
        if (h.railMode !== 'track' || h.landed) return;
        const n = Math.min(5, Math.ceil((h.rails || 0) / 4));
        if (!n) return;
        const bx = h.x, by = h.y + 16;
        ctx.strokeStyle = 'rgba(200,200,190,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(h.x - 5, h.y + 4); ctx.lineTo(bx - 7, by); ctx.moveTo(h.x + 5, h.y + 4); ctx.lineTo(bx + 7, by); ctx.stroke();
        for (let i = 0; i < n; i++) { ctx.fillStyle = i % 2 ? '#8b949e' : '#b8c0c8'; ctx.fillRect(bx - 9, by + i * 2, 18, 1.5); }
        ctx.fillStyle = '#6b4b2a'; ctx.fillRect(bx - 7, by - 1, 2, n * 2 + 1); ctx.fillRect(bx + 5, by - 1, 2, n * 2 + 1);
    },
    // rail stack on the car (shrinks as rails are used) + the gantry swinging while it works (car frame, from renderTrains)
    drawTrackLayerLoad(ctx, c) {
        const n = Math.min(6, Math.ceil((c.rails || 0) / 5));
        for (let i = 0; i < n; i++) { ctx.fillStyle = i % 2 ? '#8b949e' : '#c9d1d9'; ctx.fillRect(-9, -5 + i * 1.6, 12, 1); }
        if (c.layP) { const sw = Math.sin(this.elapsedTime * 9) * 1.2; ctx.fillStyle = '#f2cc60'; ctx.fillRect(12 + sw, -8, 2, 16); }
    },
    // aerial track layers (bundle in the sling, section being lowered) + the planned / previewed routes
    renderTrackLayAir(ctx) {
        for (const e of this.entities) {
            if (e.category !== 'vehicle' || e.railMode !== 'track' || e._removed) continue;
            if (!this.isWorldPointVisible(e.x, e.y) && e.faction !== 'player') continue;
            this.drawHeliRailBundle(ctx, e);
            if (e.layP) this.drawTrackLayFx(ctx, e);
        }
        this.renderTrackLayPreview(ctx);
    },
    trackLayerStatusParts(ent) {
        const out = [];
        if (ent.category === 'traincar' && ent.type === 'tracklayer') {
            const t = this.railTrainOfCar(ent);
            out.push(`<span style="color:#d2a8ff">RAILS ${ent.rails || 0}/${TRACK_LAYER.cap}</span>`);
            out.push(`<span class="xd">AUTO RESUPPLY ${ent.autoRails !== false ? 'ON' : 'OFF'}</span>`);
            if (t && t.lay) {
                const left = t.lay.legs.reduce((a, l, i) => a + (i === 0 ? Math.max(0, l.length - t.lay.i) : l.length), 0);
                out.push(`<span style="color:${t.lay.phase === 'blocked' ? '#ff7b72' : '#d2a8ff'}">${t.lay.phase === 'blocked' ? 'STOPPED: ' + t.lay.why : (t.lay.phase === 'resupply' ? 'FETCHING RAILS' : 'LAYING TRACK — ' + left + ' TILE' + (left === 1 ? '' : 'S') + ' TO GO')}</span>`);
            }
        } else if (ent.railMode === 'track') {
            out.push(`<span style="color:#d2a8ff">TRACK MODE · RAILS ${ent.rails || 0}/${TRACK_LAYER.heliCap}</span>`);
            const J = ent.layJob;
            if (J) out.push(`<span style="color:${J.phase === 'blocked' ? '#ff7b72' : '#d2a8ff'}">${J.phase === 'blocked' ? 'STOPPED: ' + J.why : (J.phase === 'resupply' ? 'FETCHING RAILS' : 'LAYING TRACK FROM THE AIR')}</span>`);
        }
        return out;
    }
});
