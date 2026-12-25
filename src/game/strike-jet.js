'use strict';
// STRIKE AIRCRAFT (owner request after the Humvee crew update; still V14) — the A-10-style close-support jet
// ---------------------------------------------------------------------------------------------------------------
// VEHICLE_DEFS.strikejet (Airbase [F], needs the Armory) is an ordinary fixed-wing aircraft (PLANE_TYPES: it never
// hovers, orbits when idle, lands / is stored / refuelled / rearmed / repaired at an Airbase like the Bomber, burns
// fuel, has a built-in radio, obeys the New Jersey SAM denial). It has two weapons and NEVER fires on its own:
// • GUN RUN [G]: the nose-mounted 30mm rotary cannon (`ammo.gau8`, 1200 rounds). Place a strip (hold R to turn it);
//   the jet flies a racetrack to line up behind the strip, then walks its rounds along it exactly like the old A-10
//   flare run (impacts every STRIKE_JET.step px across STRIKE_JET.width, weapon 'strafe' through
//   applyProjectileImpact: V5 splash, friendly fire, knockback). Every impact point costs STRIKE_JET.perImpact rounds.
//   NO cooldown — the only limit is the ammunition: a run that runs dry stops where the rounds ran out.
//   Right-click an enemy (attack order) = a gun run through it along the jet's line of approach.
// • ROCKET STRIKE [T]: 8 Hydra rockets per order (`ammo.hydra`, 80 aboard) into a zone of STRIKE_JET.zoneR: the jet
//   turns onto the zone and ripples them off once it is within launch range and pointing at it.
// Orders 'gunrun' { x, y, ang } / 'rocketzone' { x, y } (Shift queues), state on `ent.strike` (saved: plain object);
// STOP abandons the attack (unspent ammunition stays aboard), Q / right-click cancel the targeting.
const STRIKE_JET = {
    len: 420,            // px — gun-run strip length (centred on the designated point)
    width: 48,           // px — impacts land anywhere across this width
    step: 10,            // px between impact points along the strip (42 per full run)
    perImpact: 10,       // 30mm rounds per impact point (a full run = 420 rounds; 1200 aboard ≈ 2.9 runs)
    damage: 140, splash: 22,  // per impact point (A-10 buff: was 90 / 18; the A-10 flare: 116 / 20 every 8 px)
    leadFire: 230,       // px ahead of the jet where its rounds land
    rockets: 8,          // per ROCKET STRIKE order
    rocketDamage: 95, rocketSplash: 52,   // A-10 buff: was 58 / 46
    // A-10 line-up fix: the jet no longer flies a fixed racetrack to a lead-in point (it circled that point for a long
    // time). It steers onto the run axis directly and only goes round when it is too close / past the strip.
    lineupTol: 0.45,     // rad — heading error accepted when the run starts (the run itself straightens the nose)
    lineupLat: 120,      // px — lateral offset from the axis accepted when the run starts
    zoneR: 70,           // px — the rocket zone
    launchRange: 560,    // px — the jet ripples its rockets off inside this distance, pointing at the zone
    minLaunch: 140,      // px — closer than this it overflies and comes round again
    rippleGap: 0.09,     // s between rockets
    timeout: 240         // s — an attack that cannot be lined up is abandoned
};
const ARMS_OWN_PREVIEW = new Set(['rocket_salvo', 'mortar_loop', 'mortar_once', 'hitch', 'jet_gunrun', 'jet_rockets', 'army_rally', 'wall_add', 'wall_remove']);   // render.js: these draw their own previews

defineGameMethods({
    isStrikeJet(e) { return !!e && e.type === 'strikejet' && e.category === 'vehicle' && e.faction === 'player' && !e._removed; },
    jetGunRounds(j) { return Math.floor((j.ammo && j.ammo.gau8) || 0); },
    jetRockets(j) { return Math.floor((j.ammo && j.ammo.hydra) || 0); },

    // ------------------------------------------------------------------ orders -----------------------------------
    applyStrikeJetOrder(u, o) {
        if (!this.isStrikeJet(u) || u.landed || !this.worldPointValid(o.x, o.y)) return false;
        if (o.kind === 'gunrun' && this.jetGunRounds(u) < STRIKE_JET.perImpact) { this.jetOutOf(u, '30MM'); return false; }
        if (o.kind === 'rocketzone' && this.jetRockets(u) < 1) { this.jetOutOf(u, 'ROCKETS'); return false; }
        const ang = typeof o.ang === 'number' ? o.ang : Math.atan2(o.y - u.y, o.x - u.x);
        u.state = o.kind; u.targetId = null; u.targetPos = null; u.run = null;
        // A-10 line-up fix: `free` = the player did not turn the strip (hold R) — the run then follows the jet's own line
        // of approach, chosen when it commits, instead of an axis fixed at the moment of the click
        const free = o.kind === 'gunrun' && (!!o.free || typeof o.ang !== 'number');
        u.strike = { kind: o.kind, x: o.x, y: o.y, ang, free, phase: 'approach', t: 0, swept: 0, fired: 0, next: 0 };
        return true;
    },

    // attack order on an enemy → a gun run through it (or rockets when the gun is empty)
    applyStrikeJetAttack(u, o) {
        const t = this.getEntityById(o.targetId);
        if (!t || t._removed || !this.areHostile('player', t.faction)) return false;
        if (this.jetGunRounds(u) >= STRIKE_JET.perImpact) return this.applyStrikeJetOrder(u, { kind: 'gunrun', x: t.x, y: t.y, ang: Math.atan2(t.y - u.y, t.x - u.x), free: true });
        if (this.jetRockets(u) > 0) return this.applyStrikeJetOrder(u, { kind: 'rocketzone', x: t.x, y: t.y });
        this.jetOutOf(u, 'AMMUNITION');
        return false;
    },

    jetOutOf(u, what) {
        if (this.selectedIds.has(u.id) && this.elapsedTime - (u._jetMsgAt || -99) > 3) {
            u._jetMsgAt = this.elapsedTime;
            sfx.playRadioAck('alert');
            this.showRadio(`✈ ${u.name.toUpperCase()}: OUT OF ${what} — LAND AT AN AIRBASE TO REARM.`);
        }
    },

    endStrike(u, msg) {
        const s = u.strike;
        u.strike = null;
        if (u.state === 'gunrun' || u.state === 'rocketzone') u.state = 'idle';
        u.orbit = s ? { x: s.x, y: s.y } : { x: u.x, y: u.y };
        if (msg && this.selectedIds.has(u.id)) this.showRadio(msg);
        this.updateSelectionUI();
    },

    // ------------------------------------------------------------------ per frame --------------------------------
    // friendly-units.js, before the ordinary plane flight. Returns true when the attack took the frame.
    updateStrikeJet(p, dt) {
        const s = p.strike;
        if (!s || (p.state !== 'gunrun' && p.state !== 'rocketzone')) { if (s) p.strike = null; return false; }
        const prof = this.getMoveProfile(p) || DEFAULT_VEHICLE_PROFILE;
        p._movedAt = this.elapsedTime;
        s.t += dt;
        if (s.t > STRIKE_JET.timeout) { this.endStrike(p, `✈ ${p.name.toUpperCase()}: ATTACK ABANDONED — COULD NOT LINE UP.`); return true; }
        if (s.kind === 'gunrun') this.updateJetGunRun(p, s, prof, dt);
        else this.updateJetRockets(p, s, prof, dt);
        return true;
    },

    jetStrip(s) {
        const c = Math.cos(s.ang), sn = Math.sin(s.ang), h = STRIKE_JET.len / 2;
        return { x0: s.x - c * h, y0: s.y - sn * h, c, sn, h };
    },

    // A-10 line-up fix: the jet steers straight onto the run axis (no fixed lead-in point to circle) — see jetLineUp
    updateJetGunRun(p, s, prof, dt) {
        if (s.phase === 'line') s.phase = 'approach';   // a strike saved by the old racetrack line-up
        if (s.phase !== 'run') {
            this.jetLineUp(p, s, prof, dt);
            return;
        }
        const g = this.jetStrip(s), ca = g.c, sa = g.sn, half = g.h;
        // the run: fly straight down the axis; the rounds walk along the strip ahead of the nose
        this.steerPlane(p, prof, s.x + ca * (half + 600), s.y + sa * (half + 600), dt, 'direct');
        const along = (p.x - s.x) * ca + (p.y - s.y) * sa;
        const want = Math.max(0, Math.min(STRIKE_JET.len, along + STRIKE_JET.leadFire + half));
        if (want > s.swept) {
            if (this.samAirBlock(p)) { this.endStrike(p, `✈ ${p.name.toUpperCase()}: GUN RUN ABORTED — SAM-DEFENDED AIRSPACE.`); return; }
            if (!s.fired) { sfx.at(s.x, s.y).playGau8(); }
            const nx = Math.cos(p.angle), ny = Math.sin(p.angle);
            while (s.swept < want) {
                if (this.jetGunRounds(p) < STRIKE_JET.perImpact) {
                    this.jetOutOf(p, '30MM');
                    this.endStrike(p, null);
                    return;
                }
                this.useAmmoAmount(p, 'gau8', STRIKE_JET.perImpact);
                s.swept += STRIKE_JET.step; s.fired++;
                const lat = (Math.random() - 0.5) * STRIKE_JET.width;
                const ix = g.x0 + ca * s.swept - sa * lat, iy = g.y0 + sa * s.swept + ca * lat;
                this.applyProjectileImpact({ x: ix, y: iy, splash: STRIKE_JET.splash, damage: Math.round((p.damage || STRIKE_JET.damage) * this.vetDmgMult(p)), weapon: 'strafe', faction: 'player',
                    sx: p.x + nx * 30, sy: p.y + ny * 30, shooterId: p.id, targetId: null, _vu: p });   // owner request (V15 additions): the jet's rank + experience
                p.muzzleFlash = 0.06;
                if (s.fired % 3 === 0 && this.isWorldPointVisible(p.x, p.y) && this.fxNearView(p.x, p.y, 80)) {   // GAU-8 smoke left hanging behind the nose
                    const life = 0.9 + Math.random() * 0.6;
                    this.addParticle({ x: p.x + nx * 34, y: p.y + ny * 34, vx: nx * 40 + (Math.random() - 0.5) * 10, vy: ny * 40 + (Math.random() - 0.5) * 10, smoke: true, pal: 'smokeGrey',
                        alpha: 0.45, v: Math.floor(Math.random() * 4), radius: 4 + Math.random() * 3, expandRate: 14, life, maxLife: life });
                }
                if (this.isWorldPointVisible(ix, iy)) {
                    if (Math.random() < 0.4) this.spawnDebris(ix, iy, 2);
                    if (s.fired % 6 === 0) { this.decals.push({ x: ix, y: iy, radius: 4 + Math.random() * 4, color: 'rgba(15, 17, 20, 0.5)' }); while (this.decals.length > 140) this.decals.shift(); }
                    if (!p._trc) p._trc = [];
                    p._trc.push({ x: ix, y: iy, t: this.elapsedTime });
                    if (p._trc.length > 14) p._trc.shift();
                }
            }
        }
        if (s.swept >= STRIKE_JET.len) {
            this.endStrike(p, `✈ ${p.name.toUpperCase()}: GUN RUN COMPLETE — ${this.jetGunRounds(p)} ROUNDS LEFT.`);
        }
    },

    // A-10 line-up fix. `entry` = the position along the run axis (relative to the strip centre, negative = before it)
    // where the jet's rounds reach the strip start. The run starts when the jet gets there pointing down the axis.
    //  • free strip (not turned with hold R): the axis is the jet's own line of approach — it flies at the strip centre
    //    and commits the axis as soon as its nose points at it from at least `entry` out; closer than that it extends
    //    straight ahead first and turns back in.
    //  • turned strip: it steers at a point on the axis a little ahead of its own projection (converges onto the line
    //    without orbiting anything); if it reaches the entry badly lined up, or starts past it, it flies to a turn-in
    //    point behind the strip on its own side and comes in again.
    jetLineUp(p, s, prof, dt) {
        const half = STRIKE_JET.len / 2, entry = -(half + STRIKE_JET.leadFire);
        const R = Math.max(120, (p.speed || 250) / Math.max(0.3, prof.turn || 1));   // turn radius at full speed
        const startRun = (ang) => {
            const block = this.samAirBlock(p);
            if (block) { this.endStrike(p, `✈ ${p.name.toUpperCase()}: GUN RUN ABORTED — ${block}.`); return; }
            s.ang = ang; s.free = false; s.phase = 'run'; s.swept = 0;
        };
        if (s.free) {
            const d = Math.hypot(s.x - p.x, s.y - p.y), brg = Math.atan2(s.y - p.y, s.x - p.x);
            if (s.phase === 'out') {
                // open the distance: straight out, away from the strip (a jet still pointing at it overflies first)
                const ox = d > 1 ? (p.x - s.x) / d : Math.cos(p.angle), oy = d > 1 ? (p.y - s.y) / d : Math.sin(p.angle);
                const away = this.angleDiff(p.angle, Math.atan2(oy, ox)) < Math.PI / 2;
                if (away) this.steerPlane(p, prof, s.x + ox * (-entry + 2 * R), s.y + oy * (-entry + 2 * R), dt, 'direct');
                else this.steerPlane(p, prof, p.x + Math.cos(p.angle) * 400, p.y + Math.sin(p.angle) * 400, dt, 'direct');
                if (away && d >= -entry + 60) s.phase = 'approach';
                return;
            }
            this.steerPlane(p, prof, s.x, s.y, dt, 'direct');
            if (d < -entry - 10) { s.phase = 'out'; return; }   // too close to sweep the whole strip: extend, come back
            if (this.angleDiff(p.angle, brg) < 0.3) startRun(brg);
            return;
        }
        const ca = Math.cos(s.ang), sa = Math.sin(s.ang);
        const rx = p.x - s.x, ry = p.y - s.y;
        const along = rx * ca + ry * sa, lat = -rx * sa + ry * ca;
        const hdg = this.angleDiff(p.angle, s.ang);
        if (s.phase === 'out') {
            const side = lat >= 0 ? 1 : -1, back = entry - (R * 2 + 250), off = side * R * 1.2;
            this.steerPlane(p, prof, s.x + ca * back - sa * off, s.y + sa * back + ca * off, dt, 'direct');
            const room = 160 + R * Math.sin(Math.min(hdg, Math.PI / 2)) + Math.abs(lat) * 0.7;
            if (along <= entry - room) s.phase = 'approach';
            return;
        }
        if (along >= entry - 10) {
            if (along <= entry + 40 && hdg < STRIKE_JET.lineupTol && Math.abs(lat) < STRIKE_JET.lineupLat) startRun(s.ang);
            else s.phase = 'out';   // past the strip start or badly lined up: go round
            return;
        }
        const look = Math.max(160, Math.min(340, Math.abs(lat) + 140));
        const aim = Math.min(along + look, entry + 400);
        this.steerPlane(p, prof, s.x + ca * aim, s.y + sa * aim, dt, 'direct');
    },

    // rockets: turn onto the zone, ripple the 8 off once inside launch range and pointing at it
    updateJetRockets(p, s, prof, dt) {
        const d = Math.hypot(s.x - p.x, s.y - p.y);
        const bearing = Math.atan2(s.y - p.y, s.x - p.x);
        if (s.phase === 'ripple') {
            this.steerPlane(p, prof, s.x, s.y, dt, 'direct');
            s.next -= dt;
            while (s.next <= 0 && s.fired < STRIKE_JET.rockets) {
                if (this.jetRockets(p) < 1) { this.jetOutOf(p, 'ROCKETS'); break; }
                if (this.samAirBlock(p)) { this.endStrike(p, `✈ ${p.name.toUpperCase()}: ROCKET STRIKE ABORTED — SAM-DEFENDED AIRSPACE.`); return; }
                this.useAmmoAmount(p, 'hydra', 1);
                const a = Math.random() * Math.PI * 2, r = STRIKE_JET.zoneR * Math.sqrt(Math.random());
                const side = (s.fired % 2 ? 1 : -1) * (s.fired % 4 < 2 ? 15 : 19);   // alternate port / starboard, inner / outer pod
                const o = { x: p.x + Math.cos(p.angle) * 12 - Math.sin(p.angle) * side, y: p.y + Math.sin(p.angle) * 12 + Math.cos(p.angle) * side };
                this.fireProjectile(p, s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, 'rockets',
                    { origin: o, targetId: null, extra: { damage: STRIKE_JET.rocketDamage, splash: STRIKE_JET.rocketSplash } });
                s.fired++; s.next += STRIKE_JET.rippleGap;
                p.muzzleFlash = 0.06;
            }
            if (s.fired >= STRIKE_JET.rockets || this.jetRockets(p) < 1) {
                this.endStrike(p, `✈ ${p.name.toUpperCase()}: ${s.fired} ROCKETS AWAY — ${this.jetRockets(p)} LEFT.`);
            }
            return;
        }
        if (s.phase === 'approach' && d < STRIKE_JET.minLaunch + 60) s.phase = 'out';   // too close: extend and come round
        if (s.phase === 'out') {
            this.steerPlane(p, prof, p.x + Math.cos(p.angle) * 400, p.y + Math.sin(p.angle) * 400, dt, 'direct');
            if (d > STRIKE_JET.launchRange * 0.9) s.phase = 'approach';
            return;
        }
        this.steerPlane(p, prof, s.x, s.y, dt, 'direct');
        if (d <= STRIKE_JET.launchRange && d >= STRIKE_JET.minLaunch && this.angleDiff(p.angle, bearing) < 0.22) {
            const block = this.samAirBlock(p);
            if (block) { this.endStrike(p, `✈ ${p.name.toUpperCase()}: ROCKET STRIKE ABORTED — ${block}.`); return; }
            s.phase = 'ripple'; s.next = 0;
        }
    },

    // ammunition taken in bulk (useAmmo takes one round)
    useAmmoAmount(ent, type, n) {
        if (!this.settings.ammo || !ent.ammo || ent.ammo[type] === undefined) return;   // (Ammunition setting OFF = unlimited, like useAmmo)
        ent.ammo[type] = Math.max(0, ent.ammo[type] - n);
    },

    // ------------------------------------------------------------------ targeting -------------------------------
    startStrikeJetTargeting(jets, kind) {
        const mode = kind === 'gunrun' ? 'jet_gunrun' : 'jet_rockets';
        if (this.targetingMode === mode) { this.targetingMode = null; this._jetIds = null; this._jetAngle = null; this.updateCommandGrid(); return; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this.targetingMode = mode;
        this._jetIds = jets.map(j => j.id); this._jetAngle = null;
        sfx.playRadioAck('select');
        this.showRadio(kind === 'gunrun' ? '✈ GUN RUN: CLICK THE STRIP CENTRE — HOLD R + MOVE THE MOUSE TO TURN THE RUN · SHIFT QUEUES · Q CANCELS.'
                                         : `✈ ROCKET STRIKE: CLICK THE TARGET ZONE (${STRIKE_JET.rockets} ROCKETS) · SHIFT QUEUES · Q CANCELS.`);
        this.updateCommandGrid();
    },

    strikeJetTargetUnits() { return (this._jetIds || []).map(id => this.getEntityById(id)).filter(j => this.isStrikeJet(j)); },

    confirmStrikeJetTarget(wx, wy, queue) {
        const kind = this.targetingMode === 'jet_gunrun' ? 'gunrun' : 'rocketzone';
        const jets = this.strikeJetTargetUnits();
        if (!jets.length) { this.targetingMode = null; this._jetIds = null; this._jetAngle = null; this.updateCommandGrid(); return; }
        if (!this.worldPointValid(wx, wy)) { sfx.playRadioAck('alert'); this.showRadio('✈ OUTSIDE THE OPERATIONAL AREA.'); return; }
        const fixed = typeof this._jetAngle === 'number' ? this._jetAngle : null;
        const n = this.issueOrders(jets, j => ({ kind, x: wx, y: wy, ang: fixed !== null ? fixed : Math.atan2(wy - j.y, wx - j.x), free: fixed === null }), queue);
        this.pings.push({ x: wx, y: wy, color: '#ffd166', life: 0.9, maxLife: 0.9 });
        sfx.playRadioAck(n || queue ? 'confirm' : 'alert');
        this.showRadio(n || queue ? `✈ ${jets.length} STRIKE AIRCRAFT: ${kind === 'gunrun' ? 'GUN RUN' : 'ROCKET STRIKE'} ${queue ? 'QUEUED' : 'INBOUND'} — ${this.formatGrid(wx, wy)}.`
                                  : `✈ NO STRIKE AIRCRAFT COULD TAKE THE ORDER (${kind === 'gunrun' ? 'OUT OF 30MM' : 'OUT OF ROCKETS'} OR ON THE GROUND).`);
        this.targetingMode = null; this._jetIds = null; this._jetAngle = null; if (this.rot) this.rot.held = false;
        this.updateCommandGrid(); this.updateSelectionUI();
    },

    // ------------------------------------------------------------------ right-click (commands.js) --------------
    // Returns true when the click was fully handled here: a mortar-only selection bombards (local range, loop — like
    // the howitzer), a tow vehicle clicking a mortar hitches it, a Strike-Aircraft-only selection clicking an enemy
    // flies a gun run through it.
    armsRightClick(wx, wy, queue) {
        const mobile = this.getSelectedMobileForces();
        if (!mobile.length) return false;
        const mortars = mobile.filter(e => this.isMortar(e));
        if (mortars.length && mortars.length === mobile.length) {
            if (this.assignMortarBombardment(mortars, wx, wy, true) > 0) {
                this.pings.push({ x: wx, y: wy, color: '#ffa657', life: 0.7, maxLife: 0.7 });
                sfx.playRadioAck('confirm');
                this.showRadio('MORTAR LOCKED ON A CONTINUOUS BARRAGE — CEASE FIRE [C] TO STOP.');
            }
            this.updateSelectionUI();
            return true;
        }
        const towers = mobile.filter(e => this.canTowMortar(e) && !e.towId);
        if (towers.length) {
            const m = this.mortarAt(wx, wy);
            if (m && !m.towedBy) { this.orderHitch(towers, m, queue); return true; }
        }
        const jets = mobile.filter(e => this.isStrikeJet(e));
        if (jets.length && jets.length === mobile.length) {
            let target = null;
            for (const e of this.entities) {
                if (!this.areHostile('player', e.faction) || e.hp <= 0 || e._removed) continue;
                if (!this.isEntityVisible(e) && !(this.isMemoryEntity(e) && this.knownStructures.has(e.id))) continue;
                if (Math.hypot(e.x - wx, e.y - wy) <= (e.radius || 10) + 10) { target = e; break; }
            }
            if (target) {
                const n = this.issueOrders(jets, j => (this.jetGunRounds(j) >= STRIKE_JET.perImpact ? { kind: 'gunrun', x: target.x, y: target.y, ang: Math.atan2(target.y - j.y, target.x - j.x) } : { kind: 'rocketzone', x: target.x, y: target.y }), queue);
                this.pings.push({ x: target.x, y: target.y, color: '#ffd166', life: 0.7, maxLife: 0.7 });
                sfx.playRadioAck(n || queue ? 'confirm' : 'alert');
                this.showRadio(n || queue ? `✈ STRIKE AIRCRAFT ROLLING IN ON ${this.formatGrid(target.x, target.y)}.` : '✈ STRIKE AIRCRAFT OUT OF AMMUNITION — LAND AT AN AIRBASE TO REARM.');
                return true;
            }
        }
        return false;
    },

    // ------------------------------------------------------------------ UI -----------------------------------
    strikeJetCommandSlots(selected, place) {
        const jets = selected.filter(e => this.isStrikeJet(e));
        if (!jets.length) return;
        const rounds = jets.reduce((a, j) => a + this.jetGunRounds(j), 0), roundsMax = jets.reduce((a, j) => a + ((j.ammoMax && j.ammoMax.gau8) || 0), 0);
        const rk = jets.reduce((a, j) => a + this.jetRockets(j), 0), rkMax = jets.reduce((a, j) => a + ((j.ammoMax && j.ammoMax.hydra) || 0), 0);
        const air = jets.filter(j => !j.landed);
        const gunOk = air.filter(j => this.jetGunRounds(j) >= STRIKE_JET.perImpact);
        const rkOk = air.filter(j => this.jetRockets(j) > 0);
        place(2, {
            icon: 'gun_run', label: 'GUN RUN', hotkey: 'G',
            title: 'Strafe a strip with the 30mm cannon',
            cost: () => `${jets.reduce((a, j) => a + this.jetGunRounds(j), 0)}/${roundsMax} rounds · ${STRIKE_JET.perImpact * Math.round(STRIKE_JET.len / STRIKE_JET.step)} per full run · no cooldown`,
            desc: `Click the centre of a ${Math.round(STRIKE_JET.len / TILE_SIZE)}-tile strip (hold R and move the mouse to turn the run direction). The jet flies a racetrack to line up and walks its 30mm rounds along the strip — everything inside is hit, friendly troops included. No cooldown: it only needs ammunition (${STRIKE_JET.perImpact} rounds per impact point; a run that runs dry stops there). Right-clicking an enemy does the same through it. Shift queues several runs.`,
            active: this.targetingMode === 'jet_gunrun',
            disabled: !gunOk.length && this.targetingMode !== 'jet_gunrun',
            action: () => this.startStrikeJetTargeting(gunOk.length ? gunOk : jets, 'gunrun')
        });
        place(3, {
            icon: 'rocket_zone', label: 'ROCKET STRIKE', hotkey: 'T',
            title: `Fire ${STRIKE_JET.rockets} rockets into a zone`,
            cost: () => `${jets.reduce((a, j) => a + this.jetRockets(j), 0)}/${rkMax} rockets · ${STRIKE_JET.rockets} per order`,
            desc: `Click a target zone: the jet turns onto it and ripples ${STRIKE_JET.rockets} 70mm rockets into a ${Math.round(STRIKE_JET.zoneR * 2 / TILE_SIZE)}-tile circle (${STRIKE_JET.rocketDamage} damage, ${STRIKE_JET.rocketSplash} px blast each). ${rkMax ? Math.floor(rkMax / STRIKE_JET.rockets) : 10} strikes per full load; rearm at an Airbase.`,
            active: this.targetingMode === 'jet_rockets',
            disabled: !rkOk.length && this.targetingMode !== 'jet_rockets',
            action: () => this.startStrikeJetTargeting(rkOk.length ? rkOk : jets, 'rocketzone')
        });
        void rounds; void rk;
    },

    strikeJetStatusParts(ent) {
        const out = [];
        if (!this.isStrikeJet(ent)) return out;
        out.push(`<span class="xd" style="color:#8b949e">GUN RUNS LEFT: ${Math.floor(this.jetGunRounds(ent) / (STRIKE_JET.perImpact * Math.round(STRIKE_JET.len / STRIKE_JET.step)) * 10) / 10} · ROCKET STRIKES LEFT: ${Math.ceil(this.jetRockets(ent) / STRIKE_JET.rockets)}</span>`);
        const s = ent.strike;
        if (s) {
            const what = s.kind === 'gunrun' ? 'GUN RUN' : 'ROCKET STRIKE';
            const ph = s.kind === 'gunrun' ? ({ approach: 'LINING UP', line: 'TURNING IN', run: 'FIRING' }[s.phase] || '') : ({ approach: 'INBOUND', out: 'EXTENDING', ripple: 'FIRING' }[s.phase] || '');
            out.push(`<span style="color:#ffa657">✈ ${what} · ${ph} · ${this.formatGrid(s.x, s.y)}</span>`);
        }
        return out;
    },

    // ------------------------------------------------------------------ jet art (render-entities.js / airstrike.js)
    // aircraft-shaped ground shadow: a black silhouette of the sprite, cached once
    strikeJetShadowSprite() {
        if (SpriteBank.veh_strikejet_shadow) return SpriteBank.veh_strikejet_shadow;
        const src = SpriteBank.veh_strikejet;
        SpriteBank.veh_strikejet_shadow = createPixelCanvas(src.width, src.height, (x) => {
            x.drawImage(src, 0, 0);
            x.globalCompositeOperation = 'source-in'; x.fillStyle = '#000'; x.fillRect(0, 0, src.width, src.height);
        });
        return SpriteBank.veh_strikejet_shadow;
    },
    // called in the vehicle's translated (not yet rotated) frame, instead of the generic shadow ellipse
    drawStrikeJetShadow(ctx, ent, alt) {
        const sh = this.strikeJetShadowSprite();
        ctx.save();
        ctx.translate(10 * alt, 24 * alt);
        ctx.rotate(ent.angle);
        ctx.globalAlpha = 0.28;
        const k = 0.9;
        ctx.drawImage(sh, -sh.width * k / 2, -sh.height * k / 2, sh.width * k, sh.height * k);
        ctx.restore();
    },
    // engine heat at the nacelle exhausts (sprite frame, nose +X)
    drawJetExhaust(ctx, k) {
        const fl = 0.55 + 0.25 * Math.sin(this.elapsedTime * 37) * k;
        for (const y of [-9, 9]) {
            ctx.fillStyle = `rgba(255, 196, 120, ${0.35 * fl})`; ctx.fillRect(-23, y - 2, 4, 4);
            ctx.fillStyle = `rgba(165, 214, 255, ${0.6 * fl})`; ctx.fillRect(-21, y - 1, 2, 2);
        }
    },
    drawJetMuzzleFlash(ctx) {
        ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(34, -1, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255, 166, 87, 0.85)'; ctx.beginPath(); ctx.arc(39, -1, 2.6, 0, Math.PI * 2); ctx.fill();
    },
    // render-entities.js, in the jet's rotated frame right after its sprite
    drawStrikeJetDetail(ctx, ent, alt) {
        if (alt <= 0.02) return;
        this.drawJetExhaust(ctx, alt);
        const s = ent.strike;
        if (ent.muzzleFlash > 0 && s && s.kind === 'gunrun' && s.phase === 'run' && (Math.floor(this.elapsedTime * 25) % 2)) this.drawJetMuzzleFlash(ctx);
    },

    drawGunStrip(ctx, x, y, a, stroke, fill, dashed) {
        ctx.save();
        ctx.translate(x, y); ctx.rotate(a);
        const L = STRIKE_JET.len, W = STRIKE_JET.width;
        ctx.fillStyle = fill; ctx.fillRect(-L / 2, -W / 2, L, W);
        ctx.strokeStyle = stroke; ctx.lineWidth = 2; if (dashed) ctx.setLineDash([8, 6]);
        ctx.strokeRect(-L / 2, -W / 2, L, W); ctx.setLineDash([]);
        ctx.beginPath();
        for (let d = -L / 2 + 30; d < L / 2 - 10; d += 60) { ctx.moveTo(d - 6, -7); ctx.lineTo(d + 2, 0); ctx.lineTo(d - 6, 7); }
        ctx.stroke();
        ctx.restore();
    },

    // main-map overlay for all three systems (render.js, after the Bomber previews)
    renderArmsOverlay(ctx) {
        this.renderRocketSalvoPreview(ctx);
        this.renderMortarOverlay(ctx);
        const now = this.elapsedTime;
        // Strike Aircraft targeting previews
        if (this.targetingMode === 'jet_gunrun') {
            const rotating = this.rotationActive() && this.rot.kind === 'gunrun';
            const cx = rotating ? this.rot.anchor.x : this.mouseWorld.x, cy = rotating ? this.rot.anchor.y : this.mouseWorld.y;
            const j = this.strikeJetTargetUnits()[0];
            const a = typeof this._jetAngle === 'number' ? this._jetAngle : (j ? Math.atan2(cy - j.y, cx - j.x) : 0);
            this.drawGunStrip(ctx, cx, cy, a, rotating ? 'rgba(255, 240, 180, 0.95)' : 'rgba(255, 209, 102, 0.85)', 'rgba(255, 209, 102, 0.12)', true);
            const deg = Math.round((((a * 180 / Math.PI) % 360) + 360) % 360);
            ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = '#ffd166';
            ctx.fillText(`GUN RUN ${this.formatGrid(cx, cy)} · HEADING ${deg}° — EVERYTHING IN THE STRIP IS HIT`, cx - 120, cy - STRIKE_JET.width / 2 - 26);
            ctx.fillStyle = rotating ? '#fff3c4' : 'rgba(255, 209, 102, 0.8)';
            ctx.fillText(rotating ? 'ROTATING — RELEASE R TO KEEP THIS DIRECTION, CLICK TO CONFIRM' : 'HOLD R + MOVE MOUSE: ROTATE · CLICK: CONFIRM · Q: CANCEL', cx - 120, cy - STRIKE_JET.width / 2 - 12);
        } else if (this.targetingMode === 'jet_rockets') {
            const mx = this.mouseWorld.x, my = this.mouseWorld.y;
            ctx.fillStyle = 'rgba(255, 120, 50, 0.12)'; ctx.strokeStyle = '#ffa657'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
            ctx.beginPath(); ctx.arc(mx, my, STRIKE_JET.zoneR, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
            ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = '#ffa657';
            ctx.fillText(`ROCKET STRIKE ×${STRIKE_JET.rockets} ${this.formatGrid(mx, my)} · CLICK TO CONFIRM · Q CANCELS`, mx - 120, my - STRIKE_JET.zoneR - 10);
        }
        // live attacks: the selected jets' strips / zones, and every jet's tracers & muzzle flash
        for (const e of this.entities) {
            if (e.type !== 'strikejet' || e.category !== 'vehicle') continue;
            const s = e.strike;
            if (s && this.selectedIds.has(e.id)) {
                if (s.kind === 'gunrun') this.drawGunStrip(ctx, s.x, s.y, s.ang, s.phase === 'run' ? 'rgba(255, 166, 87, 0.85)' : 'rgba(255, 166, 87, 0.4)', 'rgba(255, 120, 50, 0.07)', s.phase !== 'run');
                else { ctx.strokeStyle = 'rgba(255, 166, 87, 0.6)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.arc(s.x, s.y, STRIKE_JET.zoneR, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
            }
            if (e._trc && e._trc.length) {
                const nx = e.x + Math.cos(e.angle) * 31, ny = e.y + Math.sin(e.angle) * 31;   // the GAU-8 muzzle
                for (const tr of e._trc) {
                    const age = now - tr.t;
                    if (age > 0.14 || age < 0) continue;
                    ctx.strokeStyle = `rgba(255, 230, 140, ${0.9 * (1 - age / 0.14)})`; ctx.lineWidth = 1.5;
                    ctx.beginPath(); ctx.moveTo(nx, ny); ctx.lineTo(tr.x, tr.y); ctx.stroke();
                    ctx.fillStyle = '#fff3c4'; ctx.fillRect(tr.x - 1.5, tr.y - 1.5, 3, 3);
                }
                if (now - e._trc[e._trc.length - 1].t > 1) e._trc = null;
            }
        }
    }
});
