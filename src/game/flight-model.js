'use strict';
// Update 10: FIXED-WING FLIGHT MODEL & SMOOTHER HELICOPTERS
// ---------------------------------------------------------------------------------------------------------------
// Planes never hover: they keep at least 55% of their top speed in the air, steer a heading with a turn rate, bank
// visibly in turns, circle a destination once they reach it and run racetrack bombing passes over attack targets
// (in -> overfly -> out -> turn back). They only slow down for a landing roll onto an Airbase runway.
// Helicopters keep the V9 momentum-vector steering (they can hover) but yaw smoothly and tilt with their motion.
defineGameMethods({
    planeOrbitRadius(ent, prof) {
        return Math.max(150, (ent.speed * 0.9) / Math.max(0.3, prof.turn) * 1.05);
    },

    // Low-level plane steering. mode: 'direct' (fly at the point), 'orbit' (circle it), 'land' (may slow to a stop)
    steerPlane(ent, prof, tx, ty, dt, mode = 'direct') {
        const maxSpeed = ent.speed;
        let h = (ent.moveHeading !== undefined && ent.moveHeading !== null) ? ent.moveHeading : (ent.angle || 0);
        let spd = ent._fs !== undefined && this.elapsedTime - (ent._physT ?? -9) < 0.4 ? ent._fs : maxSpeed * 0.75;
        const dx = tx - ent.x, dy = ty - ent.y;
        const dist = Math.hypot(dx, dy);
        let desired;
        if (mode === 'orbit') {
            const R = this.planeOrbitRadius(ent, prof);
            if (dist > R * 2.2) desired = Math.atan2(dy, dx);
            else {
                // aim at the point a little ahead of us on the circle (clockwise holding pattern)
                const a = Math.atan2(ent.y - ty, ent.x - tx);
                const ahead = a + 0.55 * Math.min(1.4, R / Math.max(R * 0.5, dist));
                const px = tx + Math.cos(ahead) * R, py = ty + Math.sin(ahead) * R;
                desired = Math.atan2(py - ent.y, px - ent.x);
            }
        } else {
            desired = Math.atan2(dy, dx);
        }
        let diff = desired - h;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const authority = Math.max(0.6, Math.min(1.15, spd / (maxSpeed * 0.6)));
        const turnStep = prof.turn * authority * dt;
        const turn = Math.max(-turnStep, Math.min(turnStep, diff));
        h += turn;
        // bank follows the actual turn rate (smoothed) — drives the wing foreshortening in the renderer
        const bankTarget = dt > 0 ? Math.max(-1, Math.min(1, (turn / dt) / Math.max(0.2, prof.turn))) : 0;
        ent.bank = (ent.bank || 0) + (bankTarget - (ent.bank || 0)) * Math.min(1, 5 * dt);
        // speed: bleed a little in hard turns, never below the stall floor (except on a landing roll)
        let target = maxSpeed * (Math.abs(diff) > 1.2 ? 0.8 : 1);
        if (mode === 'land') target = Math.min(maxSpeed, Math.sqrt(2 * prof.brake * Math.max(0, dist - 3)));
        else target = Math.max(maxSpeed * 0.55, target);
        if (spd < target) spd = Math.min(target, spd + prof.accel * dt);
        else spd = Math.max(target, spd - prof.brake * dt);
        ent._fs = spd;
        ent.moveHeading = h;
        ent.angle = h;
        ent._physT = this.elapsedTime;
        ent._physFrame = this.frameStamp;
        ent._turning = Math.abs(diff) > 0.6;
        this.applyPhysicsStep(ent, Math.cos(h) * spd, Math.sin(h) * spd, dt, false);
    },

    // Per-frame behaviour of an airborne plane (everything except the Airbase store run, which uses landing steering)
    updatePlaneFlight(p, dt) {
        const prof = this.getMoveProfile(p) || DEFAULT_VEHICLE_PROFILE;
        p._movedAt = this.elapsedTime;
        const R = this.planeOrbitRadius(p, prof);
        if (p.state === 'move' && p.targetPos) {
            const d = Math.hypot(p.targetPos.x - p.x, p.targetPos.y - p.y);
            if (d <= R * 1.15) {
                // objective reached: settle into a holding pattern around it
                p.orbit = { x: p.targetPos.x, y: p.targetPos.y };
                p.state = 'idle'; p.targetPos = null;
                this.steerPlane(p, prof, p.orbit.x, p.orbit.y, dt, 'orbit');
            } else {
                this.steerPlane(p, prof, p.targetPos.x, p.targetPos.y, dt, 'direct');
            }
            this.autoEngage(p, dt, false);
            return;
        }
        if (p.state === 'attack' && p.targetId) {
            const t = this.getEntityById(p.targetId);
            if (!t || !this.areHostile('player', t.faction) || t.hp <= 0) {
                p.state = 'idle'; p.targetId = null; p.run = null;
                p.orbit = { x: p.x, y: p.y };
            } else {
                // racetrack: inbound run over the target, egress, turn back
                const dist = Math.hypot(t.x - p.x, t.y - p.y);
                if (!p.run) p.run = 'in';
                if (p.run === 'in') {
                    this.steerPlane(p, prof, t.x, t.y, dt, 'direct');
                    const fx = Math.cos(p.angle), fy = Math.sin(p.angle);
                    const passed = (t.x - p.x) * fx + (t.y - p.y) * fy < 0;
                    if (dist < 40 || (passed && dist < R * 0.6)) { p.run = 'out'; p.runT = (R * 1.4) / Math.max(60, p.speed); }
                } else {
                    p.runT = (p.runT || 0) - dt;
                    const ax = p.x + Math.cos(p.angle) * 400, ay = p.y + Math.sin(p.angle) * 400;
                    this.steerPlane(p, prof, ax, ay, dt, 'direct');
                    if (p.runT <= 0) p.run = 'in';
                }
                if (dist <= this.effectiveRange(p) + (t.radius || 0)) {
                    this._bomberManual = true;   // V13: an ordered attack is a manual release (Auto Drop OFF still bombs the ordered target)
                    try { this.engageTarget(p, t, dt); } finally { this._bomberManual = false; }
                }
                else this.autoEngage(p, dt, false);
                return;
            }
        }
        // idle: circle the last objective (or where we are), bombing whatever passes under the forward arc
        if (!p.orbit) p.orbit = { x: p.x, y: p.y };
        this.steerPlane(p, prof, p.orbit.x, p.orbit.y, dt, 'orbit');
        const engaged = this.autoEngage(p, dt, false);
        if (!engaged && this.canAutoPursue(p)) {
            const prey = this.findNearestEnemy(p.x, p.y, p.agroRange || (p.range + 65));
            if (prey) { p.state = 'attack'; p.targetId = prey.id; p.run = 'in'; }
        }
    },

    // Helicopter visual tilt: nose-down with forward speed, roll with heading change (purely cosmetic)
    updateHeliTilt(h, dt) {
        const spd = Math.hypot(h.vx || 0, h.vy || 0);
        const fwd = Math.min(1, spd / Math.max(1, h.speed));
        const prev = h._lastAngle !== undefined ? h._lastAngle : h.angle;
        let dA = h.angle - prev;
        while (dA > Math.PI) dA -= Math.PI * 2;
        while (dA < -Math.PI) dA += Math.PI * 2;
        h._lastAngle = h.angle;
        const rollTarget = dt > 0 ? Math.max(-1, Math.min(1, (dA / dt) / 3)) : 0;
        h.tiltF = (h.tiltF || 0) + (fwd - (h.tiltF || 0)) * Math.min(1, 4 * dt);
        h.bank = (h.bank || 0) + (rollTarget - (h.bank || 0)) * Math.min(1, 4 * dt);
    }
});
