'use strict';
// V13 fix: ENGINEER DISMANTLING. A finished structure is no longer removed instantly from anywhere: DISMANTLE [X]
// (after the optional confirmation, dismantle-confirm.js) MARKS it (`bld.dismantle = { p, t }`) and sends Combat
// Engineers. They walk to a reachable work spot within BUILD_REACH (same search as construction, engineerWorkSpot) and
// take it down over `dismantleTime` seconds; several engineers cooperate with the construction rate's diminishing
// returns. The structure keeps working until the last piece comes off; then `finishDismantle` (the old instant removal:
// refund 60% into the covering storage network, storage stock moved, wall / turret / collector bookkeeping) runs once.
// • Blueprints (underConstruction) are still CANCELLED at once — nothing has been built that needs taking down.
// • DISMANTLE on structures that are all marked already = CANCEL DISMANTLE (progress is lost, engineers released).
// • Engineer order kind 'dismantle' { bldId } → state 'dismantle' (Shift queues it; Stop cancels it like construction).
// • Unattended marked structures get the nearest idle engineer every DISMANTLE.dispatch seconds.
// • Instant Build cheat: finished structures come down at once, like blueprints go up at once.
// Saved: `dismantle`, `dWorkers` on the building, the engineer's state / order (plain fields).
defineGameMethods({
    dismantleTime(bld) {
        const def = BUILDING_DEFS[bld.type] || {};
        return Math.min(DISMANTLE.maxTime, Math.max(DISMANTLE.minTime, (def.buildTime || 0) * DISMANTLE.timeMult));
    },

    // DISMANTLE [X] (confirmed) — `ids` = the buildings captured at request time (else the current selection)
    dismantleSelectedBuildings(ids = null) {
        const pick = ids ? new Set(ids) : this.selectedIds;
        const blds = this.entities.filter(e => pick.has(e.id) && !e._removed && e.faction === 'player' && e.category === 'building' && e.type !== 'hq');
        if (!blds.length) return;
        const blueprints = blds.filter(b => b.underConstruction);
        const finished = blds.filter(b => !b.underConstruction && !b.dismantle);
        if (blueprints.length) this.finishDismantle(blueprints.map(b => b.id));   // cancelling a site stays instant
        if (!finished.length) return;
        if (this.cheatOn('instantBuild')) { this.finishDismantle(finished.map(b => b.id)); return; }
        for (const b of finished) { b.dismantle = { p: 0, t: this.dismantleTime(b) }; b.dWorkers = []; b._dmCheckAt = this.elapsedTime + DISMANTLE.dispatch; }
        const n = this.assignDismantleEngineers(finished);
        const what = finished.length === 1 ? (finished[0].name || 'STRUCTURE').toUpperCase() : `${finished.length} STRUCTURES`;
        sfx.playRadioAck(n ? 'confirm' : 'alert');
        this.showRadio(n
            ? `⛏ ${what} MARKED FOR DISMANTLING — ${n} ENGINEER${n > 1 ? 'S' : ''} ON THE WAY (SALVAGE IS PAID WHEN IT COMES DOWN).`
            : `⛏ ${what} MARKED FOR DISMANTLING — NO COMBAT ENGINEER AVAILABLE. THE NEXT IDLE ENGINEER WILL TAKE IT DOWN.`);
        this.updateSelectionUI();
    },

    // CANCEL DISMANTLE — the marks go, engineers on them stop (their queues continue), progress is lost
    cancelDismantle(ids) {
        let n = 0;
        for (const id of ids) {
            const b = this.getEntityById(id);
            if (!b || !b.dismantle) continue;
            b.dismantle = null; b.dWorkers = []; b.dWorkerCount = 0;
            this.releaseSiteWorkers(b);
            this.purgeOrdersFor(b.id);
            n++;
        }
        if (n) { sfx.playRadioAck('select'); this.showRadio(`❎ DISMANTLING CANCELLED (${n} STRUCTURE${n > 1 ? 'S' : ''}).`); this.updateSelectionUI(); }
        return n;
    },

    // Distributes the structures over the free engineers (nearest first, the work spread evenly; later structures are
    // queued behind an engineer's first one). Nobody free: everything is queued behind the nearest busy engineer.
    // -> number of engineers that got work
    assignDismantleEngineers(blds) {
        const engs = this.playerEngineers().filter(e => !e.onWall);
        if (!engs.length || !blds.length) return 0;
        const free = engs.filter(e => this.engineerFreeForDismantle(e));
        const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        if (!free.length) {
            const b0 = blds[0];
            const e = engs.slice().sort((a, b) => dist(a, b0) - dist(b, b0))[0];
            this.issueOrderList([e], this.chainByDistance(blds, e).map(b => ({ kind: 'dismantle', bldId: b.id })), true);
            return 1;
        }
        const load = new Map(free.map(e => [e.id, { n: 0, at: { x: e.x, y: e.y }, list: [] }]));
        const todo = blds.slice().sort((a, b) => Math.min(...free.map(e => dist(e, a))) - Math.min(...free.map(e => dist(e, b))));
        for (const b of todo) {
            let best = null, bs = Infinity;
            for (const e of free) { const L = load.get(e.id); const s = L.n * 1e5 + dist(L.at, b); if (s < bs) { bs = s; best = e; } }
            const L = load.get(best.id);
            L.n++; L.at = { x: b.x, y: b.y }; L.list.push(b);
        }
        let used = 0;
        for (const e of free) {
            const L = load.get(e.id);
            if (!L.list.length) continue;
            this.issueOrderList([e], L.list.map(b => ({ kind: 'dismantle', bldId: b.id })), false);
            used++;
        }
        return used;
    },

    // nearest-neighbour order through a set of structures, starting at `from`
    chainByDistance(blds, from) {
        const left = blds.slice(), out = [];
        let at = { x: from.x, y: from.y };
        while (left.length) {
            let bi = 0;
            for (let i = 1; i < left.length; i++) if (Math.hypot(left[i].x - at.x, left[i].y - at.y) < Math.hypot(left[bi].x - at.x, left[bi].y - at.y)) bi = i;
            const [b] = left.splice(bi, 1);
            out.push(b); at = b;
        }
        return out;
    },

    engineerFreeForDismantle(e) {
        return e.state === 'idle' && !(e.orders && e.orders.length) && !e.holdPosition && !e.onWall && !e.carryJob;
    },

    // engineers working on / heading to / queued for this structure
    dismantleAssigned(bld) {
        for (const e of this.entities) {
            if (e.type !== 'engineer' || e.faction !== 'player') continue;
            if (e.state === 'dismantle' && e.targetId === bld.id) return true;
            if (e.orders && e.orders.some(o => o.kind === 'dismantle' && o.bldId === bld.id)) return true;
        }
        return false;
    },

    // Validates the worker list and returns how many engineers are taking the structure down right now
    countDismantleWorkers(bld) {
        if (!bld.dWorkers) bld.dWorkers = [];
        let w = 0;
        for (let i = 0; i < bld.dWorkers.length; i++) {
            const id = bld.dWorkers[i], e = this.getEntityById(id);
            if (!e || e.type !== 'engineer' || e.state !== 'dismantle' || e.targetId !== bld.id ||
                Math.hypot(e.x - bld.x, e.y - bld.y) > this.buildReach(e, bld) + 4) continue;
            bld.dWorkers[w++] = id;
        }
        bld.dWorkers.length = w;
        return w;
    },

    // Building side (top of updateBuilding). Returns true when the structure came down this frame.
    updateDismantleSite(bld, dt) {
        const D = bld.dismantle;
        if (!D) return false;
        if (bld.underConstruction) { bld.dismantle = null; return false; }
        if (!(D.t > 0)) D.t = this.dismantleTime(bld);
        const n = this.countDismantleWorkers(bld);
        bld.dWorkerCount = n;
        if (n > 0) {
            D.p = Math.min(D.t, (D.p || 0) + dt * this.constructionRate(n));
            if (D.p >= D.t) { this.finishDismantle([bld.id], { byEngineers: true }); return true; }
        } else if (this.elapsedTime >= (bld._dmCheckAt || 0)) {
            // nobody on it (engineer died, was stopped or re-tasked): the nearest idle engineer takes over
            bld._dmCheckAt = this.elapsedTime + DISMANTLE.dispatch;
            if (!this.dismantleAssigned(bld)) {
                let best = null, bd = Infinity;
                for (const e of this.playerEngineers()) {
                    if (!this.engineerFreeForDismantle(e) || e._autoBlock === bld.id) continue;
                    const d = Math.hypot(e.x - bld.x, e.y - bld.y);
                    if (d < bd) { bd = d; best = e; }
                }
                if (best) this.issueOrders([best], { kind: 'dismantle', bldId: bld.id }, false);
            }
        }
        return false;
    },

    // Engineer side of a 'dismantle' order. Returns true while the order is still running.
    updateEngineerDismantle(ent, dt) {
        const bld = this.getEntityById(ent.targetId);
        if (!bld || bld._removed || bld.category !== 'building' || bld.faction !== 'player' || !bld.dismantle || bld.underConstruction) {
            ent.state = 'idle'; ent.targetId = null; ent.dismantling = false;
            return false;
        }
        if (Math.hypot(bld.x - ent.x, bld.y - ent.y) <= this.buildReach(ent, bld)) {
            if (!bld.dWorkers) bld.dWorkers = [];
            if (!bld.dWorkers.includes(ent.id)) bld.dWorkers.push(ent.id);
            ent.dismantling = true;
            ent.angle = Math.atan2(bld.y - ent.y, bld.x - ent.x);
            if (Math.random() < 0.08) this.spawnImpactParticles(bld.x + (Math.random() - 0.5) * bld.radius, bld.y + (Math.random() - 0.5) * bld.radius, '#ffa657', 1);
            return true;
        }
        ent.dismantling = false;
        const spot = this.engineerWorkSpot(ent, bld);
        if (spot) this.moveEntityToward(ent, spot.x, spot.y, dt);
        else this.moveEntityToward(ent, bld.x, bld.y, dt);
        return true;
    }
});
