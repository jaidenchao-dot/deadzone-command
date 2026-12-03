'use strict';
// Update 10: ENGINEER CONSTRUCTION REVAMP
// ---------------------------------------------------------------------------------------------------------------
// Placing a building now drops a BLUEPRINT (an unfinished structure: 10% HP, no function, no vision). Progress is
// made only by Combat Engineers standing within BUILD_REACH of it. Several engineers cooperate with diminishing
// returns (1 / 1.54 / 1.97 / 2.31 / 2.57 … capped at 4x). Progress is kept when every engineer leaves and resumes
// when one returns. Engineers hold at most one active site; queued sites (Shift) are built one after another.
defineGameMethods({
    constructionRate(n) {
        if (n <= 0) return 0;
        return Math.min(4, 1 + 0.6 * (n - 1) * Math.pow(0.9, n - 1));
    },

    buildReach(eng, bld) {
        return (bld.radius || 14) + (eng.radius || 10) + BUILD_REACH;
    },

    // Validate the worker list of a site and return how many engineers are actively working on it
    countActiveWorkers(bld) {
        if (!bld.workers) bld.workers = [];
        let w = 0;
        for (let i = 0; i < bld.workers.length; i++) {
            const id = bld.workers[i];
            const e = this.getEntityById(id);
            if (!e || e.type !== 'engineer' || e.state !== 'build' || e.targetId !== bld.id ||
                Math.hypot(e.x - bld.x, e.y - bld.y) > this.buildReach(e, bld) + 4) continue;
            bld.workers[w++] = id;
        }
        bld.workers.length = w;
        return w;
    },

    // Engineer side of a construction order (state 'build'). Returns true while the order is still running.
    updateEngineerBuild(ent, dt) {
        const bld = this.getEntityById(ent.targetId);
        if (!bld || bld.category !== 'building' || bld.faction !== 'player' || !bld.underConstruction) {
            ent.state = 'idle'; ent.targetId = null; ent.building = false;
            return false;
        }
        const d = Math.hypot(bld.x - ent.x, bld.y - ent.y);
        if (d <= this.buildReach(ent, bld)) {
            if (!bld.workers) bld.workers = [];
            if (!bld.workers.includes(ent.id)) bld.workers.push(ent.id);
            ent.building = true;
            ent.angle = Math.atan2(bld.y - ent.y, bld.x - ent.x);
            if (Math.random() < 0.08) this.spawnImpactParticles(bld.x + (Math.random() - 0.5) * bld.radius, bld.y + (Math.random() - 0.5) * bld.radius, '#f2cc60', 1);
            return true;
        }
        ent.building = false;
        this.moveEntityToward(ent, bld.x, bld.y, dt);
        return true;
    },

    // Send the nearest free engineer to a site that was placed without an engineer selected (Airbase / Medic Tent)
    autoAssignEngineer(bld) {
        let best = null, bd = Infinity;
        for (const e of this.entities) {
            if (e.faction !== 'player' || e.type !== 'engineer' || e._removed) continue;
            if (e.state === 'build' && e.targetId === bld.id) return e;
            const busy = e.state !== 'idle' || (e.orders && e.orders.length) || e.holdPosition;
            const d = Math.hypot(e.x - bld.x, e.y - bld.y) + (busy ? 1e6 : 0);
            if (d < bd) { bd = d; best = e; }
        }
        if (!best) return null;
        if (bd >= 1e6) {
            // every engineer is busy: queue the site behind their current work
            this.issueOrders([best], { kind: 'build', bldId: bld.id }, true);
        } else {
            this.issueOrders([best], { kind: 'build', bldId: bld.id }, false);
        }
        return best;
    },

    // Idle engineers standing near a stalled site lend a hand (replaces the V4 passive "engineer nearby" bonus)
    engineerAutoJoin(ent) {
        ent._joinScan = (ent._joinScan || 0) - 0.05;
        if (ent._joinScan > 0) return false;
        ent._joinScan = 1.0;
        let best = null, bd = 150;
        this.forEachInRadius(ent.x, ent.y, 150 + MAX_ENTITY_RADIUS, (b) => {
            if (b.category !== 'building' || b.faction !== 'player' || !b.underConstruction) return;
            if (ent._autoBlock === b.id) return;   // V11.3: STOP cancelled this very site — it waits for a real order
            const d = Math.hypot(b.x - ent.x, b.y - ent.y);
            if (d < bd) { bd = d; best = b; }
        });
        if (!best) return false;
        ent.state = 'build'; ent.targetId = best.id; ent.targetPos = null;
        return true;
    },

    // When a site completes, anything standing inside its footprint steps out to the nearest open ground
    evictFromFootprint(bld) {
        this.buildNavGrid(true);   // the finished footprint must already count as solid when we look for open ground
        const half = (bld.size || 1) * TILE_SIZE / 2 - 2;
        const list = [];
        this.forEachInRadius(bld.x, bld.y, half + MAX_ENTITY_RADIUS, (e) => {
            if (e.isAir || e.onWall || (e.category !== 'unit' && e.category !== 'vehicle' && e.category !== 'zombie' && e.category !== 'merc' && e.category !== 'survivor')) return;
            if (Math.abs(e.x - bld.x) <= half && Math.abs(e.y - bld.y) <= half) list.push(e);
        });
        for (const e of list) {
            const c = Math.floor(e.x / TILE_SIZE), r = Math.floor(e.y / TILE_SIZE);
            const i = this.navNearestPassable(c, r, e, this.navIsBig(e), 4);
            if (i >= 0) {
                e.x = (i % MAP_COLS) * TILE_SIZE + 16 + (Math.random() - 0.5) * 6;
                e.y = Math.floor(i / MAP_COLS) * TILE_SIZE + 16 + (Math.random() - 0.5) * 6;
            } else {
                const dx = e.x - bld.x, dy = e.y - bld.y, d = Math.max(1, Math.hypot(dx, dy));
                e.x += dx / d * (half + 14); e.y += dy / d * (half + 14);
            }
            e.vx = 0; e.vy = 0; e._fs = 0;
            if (e.nav) e.nav.path = null;
        }
    },

    // Cancel / dismantle refund: a fresh blueprint refunds everything, a finished structure 60% (V4 rule)
    dismantleRefund(bld) {
        const def = BUILDING_DEFS[bld.type];
        let frac = 0.6;
        if (bld.underConstruction) {
            const prog = bld.buildTime ? Math.max(0, Math.min(1, (bld.buildProgress || 0) / bld.buildTime)) : 1;
            frac = 0.6 + 0.4 * (1 - prog);
        }
        return { scrap: Math.floor((def.scrap || 0) * frac), fuel: Math.floor((def.fuel || 0) * frac) };
    },

    // Engineers currently working on / heading to a site go idle (their queues continue)
    releaseSiteWorkers(bld) {
        for (const e of this.entities) {
            if (e.state === 'build' && e.targetId === bld.id) { e.state = 'idle'; e.targetId = null; e.building = false; }
        }
        if (bld.workers) bld.workers.length = 0;
    }
});
