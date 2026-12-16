'use strict';
// V11.4: the flare is REUSABLE — a strike no longer consumes it; each flare record has its own 60 s cooldown
// (`rec.readyAt`, AIRSTRIKE.cooldown) that starts when a strike is committed, and the 30mm damage is doubled.
// V11: A-10 AIRSTRIKE — the first usable special item. USE the flare, click a point: a Warthog rolls in from the
// carrier's side of the target, and its 30mm GAU-8 walks a long strip of hits through the point (anything inside the
// strip is shredded — infected, bandits, your own troops and structures). The strike is purely driven from here:
// `this.airstrikes` holds the live runs (saved with the game), updateAirstrikes() advances them on the sim clock,
// renderAirstrikes() draws the jet, its shadow, tracers and the strafed strip. Damage goes through the ordinary
// projectile-impact code with weapon 'strafe' (friendly fire, V5 splash falloff, normal death & knockback).
const AIRSTRIKE = {
    length: 460,        // px of the gun run (the strip is centred on the designated point)
    width: 64,          // px — hits land anywhere across this width
    speed: 1040,        // px/s — the jet's ground speed
    approach: 1500,     // px before the strip where the jet appears (fade-in)
    leadFire: 320,      // px ahead of the jet where its rounds land (the gun fires down-and-forward)
    step: 8,            // px between impacts along the strip (~58 rounds per run)
    damage: 116, splash: 20,  // per 30mm impact (V5 splash rule: 40% floor) — anything infantry-sized in the strip is hit 5-8 times
                        // V11.4: 58 -> 116 (exactly 2x; this constant is the only place the damage is set — radius, round count & strip unchanged)
    cooldown: 60,       // V11.4: seconds of game time before the SAME flare can call the next run (the flare is no longer used up)
    egress: 1500,       // px flown past the strip before the run is over
    altitude: 46        // px of ground-shadow offset
};

defineGameMethods({
    // ------------------------------------------------------------------ targeting -------------------------------
    // V11.4: seconds until this flare can call another run. `rec.readyAt` (game clock) lives on the item RECORD — the one
    // object that is the item wherever it goes — so equipping, dropping, handing over, storing at HQ and deploying
    // again never touch it, every flare counts on its own, and it is saved with the record. No timer object, no per-frame
    // work: the remaining time is just a subtraction when somebody asks.
    airstrikeCooldown(rec) {
        if (!rec || typeof rec.readyAt !== 'number') return 0;
        const left = rec.readyAt - this.elapsedTime;
        return left > AIRSTRIKE.cooldown ? 0 : Math.max(0, left);   // (a clock that went backwards never locks a flare)
    },

    airstrikeStatusText(rec) {
        const cd = this.airstrikeCooldown(rec);
        return cd > 0 ? `COOLDOWN: ${this.formatClock(cd)}` : 'A10 READY';
    },

    startAirstrikeTargeting(ent, rec) {
        if (!ent || !rec || rec.type !== 'airstrike' || rec.state !== 'carried' || rec.holderId !== ent.id) return false;
        if (this.targetingMode !== 'airstrike' && this.airstrikeCooldown(rec) > 0) {
            sfx.playRadioAck('alert');
            this.showRadio(`✈ "HOG 1 IS REARMING" — A-10 COOLDOWN: ${this.formatClock(this.airstrikeCooldown(rec))}.`);
            return false;
        }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this._useItemId = rec.id; this._useUnitId = ent.id;
        this._airstrikeAngle = null;   // V11.2: default run direction until the player rotates the strip (hold R)
        this.targetingMode = this.targetingMode === 'airstrike' ? null : 'airstrike';
        if (this.targetingMode) { sfx.playRadioAck('select'); this.showRadio('✈ CLICK THE STRIKE POINT — HOLD R AND MOVE THE MOUSE TO TURN THE RUN DIRECTION (RELEASE R TO KEEP IT); Q / RIGHT-CLICK CANCELS.'); }
        this.updateCommandGrid();
        return true;
    },

    // run direction: from the flare carrier through the designated point (the pilot attacks along the carrier's line of sight)
    airstrikeAngle(unit, wx, wy) {
        return Math.atan2(wy - (unit ? unit.y : wy - 1), wx - (unit ? unit.x : wx - 1));
    },

    // V11.2: the heading actually used — the player's rotation (hold R) when one was chosen, else the carrier's line
    airstrikeHeading(unit, wx, wy) {
        return typeof this._airstrikeAngle === 'number' ? this._airstrikeAngle : this.airstrikeAngle(unit, wx, wy);
    },

    executeAirstrikeAt(wx, wy) {
        const rec = this.getItem(this._useItemId);
        const up = rec ? this.itemUserPos(rec) : null;   // V11: the carrier may be riding inside a transport
        const unit = up ? up.ent : null;
        if (!unit || !rec || rec.state !== 'carried' || rec.holderId !== unit.id || unit.id !== this._useUnitId) { sfx.playRadioAck('alert'); this.showRadio('✈ THE FLARE IS NO LONGER AVAILABLE.'); return false; }
        // V11.4: checked again at the moment of commitment — a second click, the minimap or a stale targeting mode cannot
        // slip a strike in while this flare is cooling down (nothing is spent, no cooldown restarts)
        if (this.airstrikeCooldown(rec) > 0) { sfx.playRadioAck('alert'); this.showRadio(`✈ "HOG 1 IS REARMING" — A-10 COOLDOWN: ${this.formatClock(this.airstrikeCooldown(rec))}.`); return false; }
        const a = this.airstrikeHeading(up, wx, wy);   // V11.2: follows the rotated preview exactly
        // V14 fix: the A-10 never flies a run through SAM-defended New Jersey airspace (nothing spent, no cooldown)
        { const c = Math.cos(a), sn = Math.sin(a), h = AIRSTRIKE.length / 2;
          for (let k = -2; k <= 2; k++) if (this.samDenied(wx + c * h * k / 2, wy + sn * h * k / 2)) { sfx.playRadioAck('alert'); this.showRadio('✈ "NEGATIVE, HOG 1 WILL NOT ENTER THAT AIRSPACE" — NEW JERSEY IS SAM-DEFENDED. DESTROY THE SAM SITES FIRST.'); return false; } }
        this._airstrikeAngle = null;
        const id = (this.nextMissionId = (this.nextMissionId || 1)) ; this.nextMissionId++;
        if (!this.airstrikes) this.airstrikes = [];
        this.airstrikes.push({ id, x: wx, y: wy, a, t: 0, swept: 0, fired: false, done: false, hits: 0, impacts: [], tracers: [], callerId: unit.id });
        // V11.4: the flare stays where it is (same record, same holder) — the strike is committed, so ITS cooldown starts
        rec.readyAt = this.elapsedTime + AIRSTRIKE.cooldown;
        this.markItemsChanged();
        sfx.playJetFlyby();
        sfx.playRadioAck('confirm');
        this.pings.push({ x: wx, y: wy, color: '#ffd166', life: 1.2, maxLife: 1.2 });
        this.showRadio(`✈ "HOG 1, IN HOT" — A-10 GUN RUN ON ${this.formatGrid(wx, wy)} IN ${(AIRSTRIKE.approach / AIRSTRIKE.speed).toFixed(1)}s. STAY CLEAR OF THE STRIP! (NEXT RUN IN ${this.formatClock(AIRSTRIKE.cooldown)})`);
        this.raiseAlert(wx, wy, 2);
        return true;
    },

    // geometry helpers: the strip runs from s0 (start) to s1 (end) through (x, y) along angle a
    airstrikeStrip(s) {
        const c = Math.cos(s.a), sn = Math.sin(s.a), h = AIRSTRIKE.length / 2;
        return { x0: s.x - c * h, y0: s.y - sn * h, x1: s.x + c * h, y1: s.y + sn * h, c, sn };
    },

    // jet position along the run at time t (starts `approach` px before the strip, leaves `egress` px after it)
    airstrikeJetPos(s) {
        const g = this.airstrikeStrip(s);
        const d = -AIRSTRIKE.approach + AIRSTRIKE.speed * s.t;   // distance from the strip start along the run
        return { x: g.x0 + g.c * d, y: g.y0 + g.sn * d, d, g };
    },

    // ------------------------------------------------------------------ simulation ------------------------------
    updateAirstrikes(dt) {
        if (!this.airstrikes || !this.airstrikes.length) return;
        for (let i = this.airstrikes.length - 1; i >= 0; i--) {
            const s = this.airstrikes[i];
            s.t += dt;
            const jp = this.airstrikeJetPos(s);
            // the gun fires once the lead point reaches the strip start, and walks the rounds to the strip end
            const lead = jp.d + AIRSTRIKE.leadFire;
            const want = Math.max(0, Math.min(AIRSTRIKE.length, lead));
            if (want > s.swept) {
                if (!s.fired) { s.fired = true; sfx.at(s.x, s.y).playGau8(); }
                while (s.swept < want) {
                    s.swept += AIRSTRIKE.step;
                    const lat = (Math.random() - 0.5) * AIRSTRIKE.width;
                    const ix = jp.g.x0 + jp.g.c * s.swept - jp.g.sn * lat, iy = jp.g.y0 + jp.g.sn * s.swept + jp.g.c * lat;
                    this.applyProjectileImpact({ x: ix, y: iy, splash: AIRSTRIKE.splash, damage: AIRSTRIKE.damage, weapon: 'strafe', faction: 'player' });
                    s.hits++;
                    if (this.isWorldPointVisible(ix, iy)) {
                        // dirt / debris kicked up by every round, a scorch every few
                        if (Math.random() < 0.45) this.spawnDebris(ix, iy, 2);
                        if (s.hits % 5 === 0) { this.decals.push({ x: ix, y: iy, radius: 5 + Math.random() * 4, color: 'rgba(15, 17, 20, 0.5)' }); while (this.decals.length > 140) this.decals.shift(); }
                        s.tracers.push({ x: ix, y: iy, t: this.elapsedTime });
                        if (s.tracers.length > 16) s.tracers.shift();
                    }
                }
            }
            if (jp.d > AIRSTRIKE.length + AIRSTRIKE.egress) { s.done = true; this.airstrikes.splice(i, 1); }
        }
    },

    // ------------------------------------------------------------------ rendering -------------------------------
    jetSprite() {
        if (SpriteBank.plane_a10) return SpriteBank.plane_a10;
        // A-10 seen from above, nose to +X: straight wings, twin tail-mounted engines, twin fins, GAU-8 nose
        SpriteBank.plane_a10 = createPixelCanvas(64, 44, (c) => {
            const grey = '#6f7a7c', dark = '#4b5456', light = '#8e9a9b', line = '#2a3133';
            c.fillStyle = dark; c.fillRect(10, 19, 44, 6);                       // fuselage
            c.fillStyle = grey; c.fillRect(12, 18, 40, 5);
            c.fillStyle = light; c.fillRect(14, 18, 36, 2);
            c.fillStyle = grey; c.fillRect(22, 4, 12, 36);                       // main wing (straight)
            c.fillStyle = light; c.fillRect(23, 4, 3, 36);
            c.fillStyle = line; c.fillRect(22, 4, 12, 1); c.fillRect(22, 39, 12, 1);
            c.fillStyle = dark; c.fillRect(36, 12, 9, 4); c.fillRect(36, 28, 9, 4);   // engine pods
            c.fillStyle = light; c.fillRect(37, 12, 7, 1); c.fillRect(37, 28, 7, 1);
            c.fillStyle = line; c.fillRect(45, 12, 2, 4); c.fillRect(45, 28, 2, 4);
            c.fillStyle = grey; c.fillRect(46, 9, 8, 26);                        // tailplane
            c.fillStyle = dark; c.fillRect(50, 7, 3, 7); c.fillRect(50, 30, 3, 7);   // twin fins
            c.fillStyle = '#1c2128'; c.fillRect(6, 20, 6, 4);                    // GAU-8 muzzle
            c.fillStyle = '#9fb3c8'; c.fillRect(16, 19, 6, 3);                   // canopy
            c.fillStyle = '#d2a8ff'; c.fillRect(24, 2, 2, 2); c.fillRect(24, 40, 2, 2);   // wingtip lights
        });
        return SpriteBank.plane_a10;
    },

    renderAirstrikes(ctx) {
        // targeting preview: the strip from the carrier's side through the cursor
        if (this.targetingMode === 'airstrike') {
            const rec = this.getItem(this._useItemId);
            const u = rec ? this.itemUserPos(rec) : this.getEntityById(this._useUnitId);
            // V11.2: while R is held the strip pivots on its anchor and the mouse sets the run direction
            const rotating = this.rotationActive() && this.rot.kind === 'airstrike';
            const cx = rotating ? this.rot.anchor.x : this.mouseWorld.x, cy = rotating ? this.rot.anchor.y : this.mouseWorld.y;
            const a = this.airstrikeHeading(u, cx, cy);
            this.drawStrip(ctx, cx, cy, a, rotating ? 'rgba(255, 240, 180, 0.95)' : 'rgba(255, 209, 102, 0.85)', 'rgba(255, 209, 102, 0.12)', true);
            if (rotating) { ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(255, 209, 102, 0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(this.mouseWorld.x, this.mouseWorld.y); ctx.stroke(); ctx.restore(); }
            const deg = Math.round((((a * 180 / Math.PI) % 360) + 360) % 360);
            ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = '#ffd166';
            ctx.fillText(`A-10 GUN RUN ${this.formatGrid(cx, cy)} · HEADING ${deg}° — EVERYTHING IN THE STRIP IS HIT`, cx - 120, cy - AIRSTRIKE.width / 2 - 26);
            ctx.fillStyle = rotating ? '#fff3c4' : 'rgba(255, 209, 102, 0.8)';
            ctx.fillText(rotating ? 'ROTATING — RELEASE R TO KEEP THIS DIRECTION, CLICK TO STRIKE' : 'HOLD R + MOVE MOUSE: ROTATE · CLICK: STRIKE · Q: CANCEL', cx - 120, cy - AIRSTRIKE.width / 2 - 12);
        }
        if (!this.airstrikes || !this.airstrikes.length) return;
        const spr = this.jetSprite();
        for (const s of this.airstrikes) {
            const jp = this.airstrikeJetPos(s);
            const firing = s.swept > 0 && s.swept < AIRSTRIKE.length;
            this.drawStrip(ctx, s.x, s.y, s.a, firing ? 'rgba(255, 166, 87, 0.8)' : 'rgba(255, 166, 87, 0.3)', 'rgba(255, 120, 50, 0.08)', false);
            // tracer lines from the nose to the latest impacts, still glowing for a few frames
            const now = this.elapsedTime;
            for (const tr of s.tracers) {
                const age = now - tr.t;
                if (age > 0.12) continue;
                ctx.strokeStyle = `rgba(255, 230, 140, ${0.9 * (1 - age / 0.12)})`; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(jp.x + jp.g.c * 24, jp.y + jp.g.sn * 24 - AIRSTRIKE.altitude * 0.6); ctx.lineTo(tr.x, tr.y); ctx.stroke();
                ctx.fillStyle = '#fff3c4'; ctx.fillRect(tr.x - 1.5, tr.y - 1.5, 3, 3);
            }
            const visible = this.isWorldPointVisible(jp.x, jp.y) || this.isWorldPointVisible(s.x, s.y) || firing;
            if (!visible) continue;
            // ground shadow, then the jet above it
            ctx.save();
            ctx.translate(jp.x + 12, jp.y + AIRSTRIKE.altitude);
            ctx.rotate(s.a);
            ctx.globalAlpha = 0.32; ctx.fillStyle = '#000';
            ctx.beginPath(); ctx.ellipse(0, 0, 30, 16, 0, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
            ctx.save();
            ctx.translate(jp.x, jp.y);
            ctx.rotate(s.a);
            ctx.scale(1.25, 1.25);
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            // engine glow & muzzle flash
            ctx.fillStyle = 'rgba(165, 214, 255, 0.7)'; ctx.fillRect(-spr.width / 2 + 44, -10, 3, 3); ctx.fillRect(-spr.width / 2 + 44, 7, 3, 3);
            if (firing && (Math.floor(performance.now() / 40) % 2)) { ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(-spr.width / 2 + 3, 0, 5, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#ffa657'; ctx.beginPath(); ctx.arc(-spr.width / 2 - 2, 0, 3, 0, Math.PI * 2); ctx.fill(); }
            ctx.restore();
        }
    },

    drawStrip(ctx, x, y, a, stroke, fill, dashed) {
        ctx.save();
        ctx.translate(x, y); ctx.rotate(a);
        ctx.fillStyle = fill; ctx.fillRect(-AIRSTRIKE.length / 2, -AIRSTRIKE.width / 2, AIRSTRIKE.length, AIRSTRIKE.width);
        ctx.strokeStyle = stroke; ctx.lineWidth = 2; if (dashed) ctx.setLineDash([8, 6]);
        ctx.strokeRect(-AIRSTRIKE.length / 2, -AIRSTRIKE.width / 2, AIRSTRIKE.length, AIRSTRIKE.width);
        ctx.setLineDash([]);
        // run direction chevrons
        ctx.beginPath();
        for (let d = -AIRSTRIKE.length / 2 + 30; d < AIRSTRIKE.length / 2 - 10; d += 60) { ctx.moveTo(d - 6, -8); ctx.lineTo(d + 2, 0); ctx.lineTo(d - 6, 8); }
        ctx.stroke();
        ctx.restore();
    }
});
