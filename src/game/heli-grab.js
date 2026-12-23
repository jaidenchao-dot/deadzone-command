'use strict';
// V15: the infected mob low helicopters.
// Melee infected (Spitters keep lobbing acid instead) that see an airborne player helicopter within their normal 250 px
// sight — and have no closer ground victim in reach — run underneath it and pile onto each other (a human pyramid: the
// zombies nearest the centre are drawn higher, `z._pileLift`). Once HELI_GRAB.need of them are in the pile and the
// helicopter is hovering or creeping (below `grabSpeed` of its top speed), one climbs onto the skids every `grabEvery`
// seconds (faster the bigger the pile). A zombie that climbs on leaves the ground and is kept on the helicopter
// (`h.grabbed` = [{ type, hp, maxHp, variant }], saved). Hangers slow it (−10% each) and claw at the hull; flying fast
// (above `shakeSpeed` of its top speed) shakes one off every `shakeEvery` s (it falls and takes `fallFrac` of its max
// HP). With `crashAt` (5) or more aboard the helicopter spins out of control (`h.spinOut`, orders ignored) and crashes
// like an aircraft out of fuel: passengers survive hurt, the hangers fall off. A helicopter that lands sheds its hangers
// (they drop to the ground next to it, alive). Planes, Bombers and the Strike Aircraft are never grabbed.
const HELI_GRAB = {
    sight: 250,          // px: same as the infected's ordinary target scan
    scan: 0.5,           // s between a zombie's helicopter scans
    pileR: 46,           // px around the point under the helicopter that counts as the pile
    need: 8,             // infected in the pile before the first can climb on
    grabEvery: 3.0,      // s per climber with the minimum pile …
    grabBoost: 0.12,     // … each extra zombie in the pile makes it this much faster
    grabSpeed: 0.35,     // a helicopter moving faster than this share of its top speed cannot be climbed
    shakeSpeed: 0.45,    // above this share of its top speed it shakes hangers off …
    shakeEvery: 2.5,     // … one every this many seconds
    fallFrac: 0.7,       // a shaken-off zombie loses this share of its max HP in the fall
    crashAt: 5,          // hangers that make it spin out
    slowPer: 0.1,        // top speed −10% per hanger
    clawDps: 3,          // hull damage per hanger per second
    spinDur: 2.6,        // s of spinning before the crash
    crashFall: 0.4,      // hangers at the crash lose this share of their max HP
    count: 0.25,         // s between pile counts
    lift: 5,             // px of drawn height per pile level
    msgEvery: 6          // s between radio warnings per helicopter
};

defineGameMethods({
    // a helicopter the infected can mob right now
    heliGrabbable(h) {
        return !!h && !h._removed && h.hp > 0 && h.faction === 'player' && h.category === 'vehicle' && HELI_TYPES.has(h.type)
            && h.isAir && !h.landed && !h.spinOut;
    },

    heliGrabTargets() {
        if (this._hgFrame === this.frameStamp && this._hgList) return this._hgList;
        this._hgFrame = this.frameStamp;
        this._hgList = this.nonZombieEntities().filter(e => this.heliGrabbable(e));   // Optimization pass: player helicopters only (non-infected list, same order)
        return this._hgList;
    },

    // zombies.js updateZombieCore hook (after the target scan). True = the zombie spent this frame on a helicopter.
    heliGrabZombie(z, target, canHitAir, dt) {
        if (canHitAir || !(z.hp > 0)) return false;
        const helis = this.heliGrabTargets();
        if (!helis.length) { if (z.heliId) { z.heliId = null; z._pileLift = 0; } return false; }
        z.heliScan = (z.heliScan === undefined ? Math.random() * HELI_GRAB.scan : z.heliScan) - dt;
        let h = z.heliId ? this.getEntityById(z.heliId) : null;
        if (h && (!this.heliGrabbable(h) || Math.hypot(h.x - z.x, h.y - z.y) > HELI_GRAB.sight * 1.3)) h = null;
        if (z.heliScan <= 0) {
            z.heliScan = HELI_GRAB.scan;
            let best = null, bd = HELI_GRAB.sight;
            for (const c of helis) { const d = Math.hypot(c.x - z.x, c.y - z.y); if (d < bd) { bd = d; best = c; } }
            if (best) h = best;
        }
        if (!h) { if (z.heliId) { z.heliId = null; z._pileLift = 0; } return false; }
        const dh = Math.hypot(h.x - z.x, h.y - z.y);
        // a ground victim within reach comes first (a soldier at arm's length beats a helicopter overhead)
        if (target && !target.isAir && target.hp > 0) {
            const dg = Math.hypot(target.x - z.x, target.y - z.y);
            if (dg < dh && dg <= (z.range || 20) + (target.radius || 10) + 30) { z.heliId = null; z._pileLift = 0; return false; }
        }
        z.heliId = h.id;
        z.hiveGoal = null;
        // each zombie has its own spot in the crush under the helicopter
        const a = (z.id * 2.39996) % (Math.PI * 2), rr = 5 + (z.id % 6) * 7;
        const gx = h.x + Math.cos(a) * rr, gy = h.y + Math.sin(a) * rr;
        if (Math.hypot(gx - z.x, gy - z.y) > 5) this.moveEntityToward(z, gx, gy, dt);
        else z.angle = Math.atan2(h.y - z.y, h.x - z.x);
        if (dh < HELI_GRAB.pileR) z.attackT = Math.max(z.attackT || 0, ((this.elapsedTime * 3 + z.id) % 1) < 0.1 ? 0.22 : 0);   // reaching up
        return true;
    },

    // per frame (game.js updateSimulation)
    updateHeliGrab(dt) {
        for (const h of this.entities) {
            if (h.category !== 'vehicle' || !HELI_TYPES.has(h.type) || h.faction !== 'player') continue;
            if (h.spinOut) { this.updateHeliSpinOut(h, dt); continue; }
            const n0 = h.grabbed ? h.grabbed.length : 0;
            if (h.landed && n0) { this.releaseHangers(h, 0); this.heliGrabRadio(h, `🚁 ${h.name.toUpperCase()} SET DOWN — THE INFECTED ON ITS SKIDS DROPPED OFF. CLEAR THEM!`, true); continue; }
            if (!this.heliGrabbable(h)) { this.clearHeliPile(h); continue; }
            // pile count (and the pyramid's drawn height)
            h._pileT = (h._pileT || 0) - dt;
            if (h._pileT <= 0) { h._pileT = HELI_GRAB.count; this.countHeliPile(h); }
            const pile = h._pile || 0;
            const base = h.speed || 1;
            const spd = Math.hypot(h.vx || 0, h.vy || 0);
            // climbing on
            if (pile >= HELI_GRAB.need && spd < base * HELI_GRAB.grabSpeed) {
                h._grabT = (h._grabT || 0) + dt * (1 + (pile - HELI_GRAB.need) * HELI_GRAB.grabBoost);
                if (h._grabT >= HELI_GRAB.grabEvery) { h._grabT = 0; this.heliGrabOne(h); }
            } else if (h._grabT) h._grabT = Math.max(0, h._grabT - dt);
            if (pile >= HELI_GRAB.need - 2 && !n0) this.heliGrabRadio(h, `⚠ ${h.name.toUpperCase()}: THE INFECTED ARE PILING UP UNDERNEATH — KEEP MOVING OR THEY WILL CLIMB ON!`);
            const n = h.grabbed ? h.grabbed.length : 0;
            if (!n) { h._shakeT = 0; continue; }
            // clawing at the hull
            h._clawAcc = (h._clawAcc || 0) + HELI_GRAB.clawDps * n * dt;
            if (h._clawAcc >= 1) { const d = Math.floor(h._clawAcc); h._clawAcc -= d; this.damageEntity(h, d, 'zombie'); if (h._removed) continue; }
            // shaking them off at speed
            if (spd > base * HELI_GRAB.shakeSpeed) {
                h._shakeT = (h._shakeT || 0) + dt;
                if (h._shakeT >= HELI_GRAB.shakeEvery) { h._shakeT = 0; this.heliShakeOff(h); }
            } else h._shakeT = Math.max(0, (h._shakeT || 0) - dt * 0.5);
            if (h.grabbed && h.grabbed.length >= HELI_GRAB.crashAt) this.startHeliSpinOut(h);
        }
    },

    countHeliPile(h) {
        const list = [];
        this.forEachInRadius(h.x, h.y, HELI_GRAB.pileR + MAX_ENTITY_RADIUS, (e) => {
            if (e.category !== 'zombie' || e.heliId !== h.id || !(e.hp > 0) || e._removed) return;
            const d = Math.hypot(e.x - h.x, e.y - h.y);
            if (d <= HELI_GRAB.pileR) list.push([e, d]);
        });
        list.sort((a, b) => a[1] - b[1]);
        const n = list.length, ids = new Set();
        list.forEach(([e], i) => { e._pileLift = Math.max(0, Math.floor((n - i) / 3) - (n < 4 ? 1 : 0)) * HELI_GRAB.lift; ids.add(e.id); });
        if (h._pileIds) for (const id of h._pileIds) if (!ids.has(id)) { const z = this.getEntityById(id); if (z) z._pileLift = 0; }
        h._pileIds = [...ids];
        h._pile = n;
        h._pileTop = n ? list[0][0].id : null;
    },

    clearHeliPile(h) {
        if (h._pileIds) for (const id of h._pileIds) { const z = this.getEntityById(id); if (z) z._pileLift = 0; }
        h._pileIds = null; h._pile = 0; h._grabT = 0;
    },

    // the zombie on top of the pile climbs onto the skids
    heliGrabOne(h) {
        const z = h._pileTop ? this.getEntityById(h._pileTop) : null;
        if (!z || z._removed || z.category !== 'zombie') return false;
        if (!h.grabbed) h.grabbed = [];
        h.grabbed.push({ type: z.type, hp: Math.round(z.hp), maxHp: z.maxHp, variant: z.variant || 0 });
        this.removeEntityQuiet(z);
        h._pileT = 0;   // re-count next frame
        sfx.playRadioAck('alert');
        const n = h.grabbed.length;
        this.heliGrabRadio(h, `🧟 ${h.name.toUpperCase()}: ${n} INFECTED HANGING ON THE SKIDS (${HELI_GRAB.crashAt} WILL BRING IT DOWN) — FLY FAST TO SHAKE THEM OFF!`, true);
        if (this.selectedIds.has(h.id)) this.updateSelectionUI();
        return true;
    },

    // a hanger falls back to the ground (alive unless the fall kills it)
    dropHanger(h, rec, fallFrac, spread = 14) {
        const a = Math.random() * Math.PI * 2;
        let x = h.x + Math.cos(a) * spread, y = h.y + Math.sin(a) * spread;
        if (this.surfaceMaterialAt(x, y) === 'water') return null;   // lost in the river
        const z = this.createZombie(rec.type, x, y);
        if (!z) return null;
        z.variant = rec.variant || 0;
        z.maxHp = rec.maxHp || z.maxHp;
        z.hp = Math.min(z.maxHp, rec.hp || z.maxHp) - Math.round((rec.maxHp || z.maxHp) * fallFrac);
        if (z.hp <= 0) { this.killEntity(z, 'player'); return null; }
        return z;
    },

    heliShakeOff(h) {
        const rec = h.grabbed.shift();
        if (!rec) return;
        this.dropHanger(h, rec, HELI_GRAB.fallFrac, 24);
        this.heliGrabRadio(h, `🚁 ${h.name.toUpperCase()} SHOOK ONE OFF — ${h.grabbed.length} STILL HANGING ON.`, true);
        if (this.selectedIds.has(h.id)) this.updateSelectionUI();
    },

    releaseHangers(h, fallFrac) {
        const list = h.grabbed || [];
        h.grabbed = [];
        for (const rec of list) this.dropHanger(h, rec, fallFrac, 20);
        this.clearHeliPile(h);
    },

    heliGrabRadio(h, msg, force = false) {
        if (h.faction !== 'player') return;
        if (!force && this.elapsedTime - (h._grabMsgAt || -99) < HELI_GRAB.msgEvery) return;
        h._grabMsgAt = this.elapsedTime;
        this.showRadio(msg);
    },

    // ------------------------------------------------------------------ spin-out & crash ----------------------------
    startHeliSpinOut(h) {
        if (h.spinOut) return;
        h.spinOut = { t: 0, dir: Math.random() < 0.5 ? -1 : 1 };
        h.orders = []; h.state = 'idle'; h.targetId = null; h.targetPos = null; h.path = null;
        this.clearHeliPile(h);
        sfx.playRadioAck('alert');
        this.showRadio(`💥 MAYDAY! ${h.name.toUpperCase()} IS OVERRUN — ${h.grabbed.length} INFECTED ABOARD, SPINNING OUT OF CONTROL!`);
        if (this.selectedIds.has(h.id)) { this.updateCommandGrid(); this.updateSelectionUI(); }
    },

    updateHeliSpinOut(h, dt) {
        const s = h.spinOut;
        s.t += dt;
        const k = Math.min(1, s.t / HELI_GRAB.spinDur);
        h.angle += s.dir * (5 + 9 * k) * dt;
        h.rotorAngle = (h.rotorAngle || 0) + dt * 30;
        // lurching spiral, losing height
        const drift = 34 * (1 - k * 0.5);
        h.x += Math.cos(h.angle * 0.5) * drift * dt; h.y += Math.sin(h.angle * 0.5) * drift * dt;
        h.x = Math.max(16, Math.min(MAP_WIDTH - 16, h.x)); h.y = Math.max(16, Math.min(MAP_HEIGHT - 16, h.y));
        h.vx = 0; h.vy = 0;
        h.altitude = Math.max(0.15, 1 - k * 0.85);
        h.bank = Math.sin(s.t * 9) * 0.8;
        h._smokeT = (h._smokeT || 0) - dt;
        if (h._smokeT <= 0) { h._smokeT = 0.18; this.spawnSmoke(h.x, h.y, 1, 0.9); }
        if (s.t >= HELI_GRAB.spinDur) this.crashHeliOverrun(h);
    },

    crashHeliOverrun(h) {
        sfx.playCrash();
        this.spawnSmoke(h.x, h.y, 4, 1.2);
        this.showRadio(`💥 ${h.name.toUpperCase()} WAS DRAGGED DOWN BY THE INFECTED AND CRASHED!`);
        if (h.passengers) h.passengers.forEach(p => { p.hp = Math.max(1, Math.round(p.hp * 0.6)); });
        this.releaseHangers(h, HELI_GRAB.crashFall);
        h.spinOut = null;
        this.killEntity(h, 'zombie');
    },

    // killEntity hook: a helicopter destroyed any other way drops whoever was hanging on
    onHeliGrabDeath(h) {
        if (h && h.grabbed && h.grabbed.length) this.releaseHangers(h, HELI_GRAB.crashFall);
    },

    // movement-physics.js: the top speed with hangers aboard
    heliGrabSpeedMult(ent) {
        const n = ent.grabbed ? ent.grabbed.length : 0;
        return n ? Math.max(0.3, 1 - HELI_GRAB.slowPer * n) : 1;
    },

    // ------------------------------------------------------------------ UI / render ----------------------------------
    heliGrabStatusParts(h) {
        const parts = [];
        if (!h || !HELI_TYPES.has(h.type)) return parts;
        const n = h.grabbed ? h.grabbed.length : 0;
        if (h.spinOut) parts.push('<span style="color:#ff4d3a">💥 OVERRUN — SPINNING OUT OF CONTROL</span>');
        else if (n) parts.push(`<span style="color:#ff7b72">🧟 ${n}/${HELI_GRAB.crashAt} INFECTED HANGING ON</span><span class="xd" style="color:#ffa657"> — FLY FAST TO SHAKE THEM OFF (−${Math.round(HELI_GRAB.slowPer * n * 100)}% SPEED)</span>`);
        if (!h.spinOut && (h._pile || 0) >= 3) parts.push(`<span style="color:#ffa657">⚠ ${h._pile} INFECTED PILING UNDERNEATH${h._pile >= HELI_GRAB.need ? ' — CLIMBING' : ''}</span>`);
        return parts;
    },

    // after the entities (render.js): the infected clinging to each helicopter's skids
    renderHeliGrab(ctx) {
        const t = this.elapsedTime;
        const spots = [[-6, 13], [8, 13], [-6, -13], [8, -13], [-14, 0], [16, 0]];
        for (const h of this.entities) {
            if (!h.grabbed || !h.grabbed.length || h.category !== 'vehicle') continue;
            if (!this.fxNearView(h.x, h.y, 40)) continue;
            ctx.save();
            ctx.translate(h.x, h.y);
            ctx.rotate(h.angle || 0);
            h.grabbed.forEach((rec, i) => {
                const vs = SpriteBank.zombieVariants && SpriteBank.zombieVariants[rec.type];
                const spr = vs ? vs[(rec.variant || 0) % vs.length].full : SpriteBank['zombie_' + rec.type];
                if (!spr) return;
                const [sx, sy] = spots[i % spots.length];
                const sway = Math.sin(t * 6 + i * 1.7) * 2;
                ctx.save();
                ctx.translate(sx + sway * 0.5, sy + sway);
                ctx.rotate((sy > 0 ? Math.PI / 2 : -Math.PI / 2) + Math.sin(t * 4 + i) * 0.25);   // hanging on, facing the hull
                ctx.scale(0.72, 0.72);
                ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
                ctx.restore();
            });
            ctx.restore();
        }
    }
});
