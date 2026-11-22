'use strict';
// Update 10.1: EFFECTS & DESTRUCTION
// ---------------------------------------------------------------------------------------------------------------
// • Explosions: staged flash / fireball / shock ring / sparks / debris (with gravity) / smoke column / crater,
//   scaled to the weapon's real blast radius, with a particle budget so simultaneous strikes stay cheap.
// • Distance-based damage falloff for artillery & missile blasts (blastFalloff).
// • Knockback: blasts shove infantry & zombies away from the centre (heavy vehicles barely move), with tile / wall
//   collision and no effect on orders, state or queues.
// • Corpses & wrecks: every destroyed unit leaves a body (3 poses, thrown by explosions, severe hits add gore);
//   vehicles & aircraft leave type-specific wrecks (crashing aircraft fall first). Settled bodies run no physics,
//   fade out after a while and are capped (oldest / off-screen first).
// • Restrained camera shake for big nearby blasts (render-only — never touches the camera position used for input).
// • Cruise missile / rocket exhaust trails and launch effects.
const FX = {
    MAX_PARTICLES: 1100, MAX_CORPSES: 420, MAX_WRECKS: 70,
    CORPSE_LIFE: 55, WRECK_LIFE: 160, FADE: 4, GRAVITY: 540,
    KINDS: {
        small:     { fire: 2,  smoke: 1,  debris: 3,  spark: 5,  flash: 0.45, ring: 0.6, sound: 0.5,  shake: 0 },
        cannon:    { fire: 5,  smoke: 3,  debris: 6,  spark: 8,  flash: 0.5,  ring: 1,   sound: 0.85, shake: 0 },
        artillery: { fire: 9,  smoke: 6,  debris: 12, spark: 12, flash: 0.6,  ring: 1,   sound: 1.15, shake: 1.0 },
        rockets:   { fire: 5,  smoke: 4,  debris: 7,  spark: 10, flash: 0.55, ring: 1,   sound: 0.8,  shake: 0.35 },
        hellfire:  { fire: 6,  smoke: 4,  debris: 7,  spark: 10, flash: 0.55, ring: 1,   sound: 0.9,  shake: 0.5 },
        bomb:      { fire: 11, smoke: 8,  debris: 14, spark: 14, flash: 0.65, ring: 1,   sound: 1.3,  shake: 1.4 },
        missile:   { fire: 16, smoke: 12, debris: 22, spark: 20, flash: 0.7,  ring: 1,   sound: 1.7,  shake: 2.2 },
        vehicle:   { fire: 8,  smoke: 7,  debris: 12, spark: 10, flash: 0.5,  ring: 0.8, sound: 1.1,  shake: 0.8 },
        building:  { fire: 9,  smoke: 8,  debris: 14, spark: 8,  flash: 0.45, ring: 0.7, sound: 1.1,  shake: 0.9 },
        bloater:   { fire: 0,  smoke: 3,  debris: 6,  spark: 10, flash: 0.4,  ring: 1,   sound: 0.6,  shake: 0, color: '#c3e04a', smokeColor: '#5a6a2a' },
        acid:      { fire: 0,  smoke: 1,  debris: 2,  spark: 6,  flash: 0.3,  ring: 0.5, sound: 0,    shake: 0, color: '#7ee787', smokeColor: '#3f5a2a' },
        flame:     { fire: 3,  smoke: 1,  debris: 0,  spark: 4,  flash: 0.35, ring: 0,   sound: 0,    shake: 0 }
    },
    // peak knockback impulse (px/s) at the blast centre, per kind
    KB: { small: 60, cannon: 140, artillery: 220, rockets: 180, hellfire: 190, bomb: 260, missile: 320, vehicle: 170, building: 150, bloater: 160, acid: 0, flame: 0 },
    KB_MAX: 300,            // px/s — with the 5.5/s decay a living unit slides at most ~55 px (about one building)
    THROW_MAX: 72,          // px — the farthest a body is ever thrown by a blast (one building, ~2 tiles)
    // weapons whose splash damage uses the continuous distance falloff (the cruise missile passes 'missile')
    FALLOFF_WEAPONS: new Set(['artillery', 'hellfire', 'rockets', 'missile'])
};

defineGameMethods({
    // ------------------------------------------------------------------ damage falloff --------------------------
    // 1 at the centre, 0.75 half-way out, 0 at (and beyond) the blast radius — quadratic, continuous.
    blastFalloff(dist, radius) {
        if (!(radius > 0)) return dist <= 0 ? 1 : 0;
        const t = Math.max(0, Math.min(1, dist / radius));
        return t >= 1 ? 0 : 1 - t * t;
    },

    // ------------------------------------------------------------------ particle budget -------------------------
    fxBudget() {
        const n = this.particles.length;
        return n < 500 ? 1 : (n < 850 ? 0.55 : (n < FX.MAX_PARTICLES ? 0.25 : 0));
    },

    addParticle(p) {
        if (this.particles.length >= FX.MAX_PARTICLES) return null;
        this.particles.push(p);
        return p;
    },

    // ------------------------------------------------------------------ explosions ------------------------------
    // x,y: centre · R: the real damage radius · kind: FX.KINDS key · opts: { global, quiet, scale }
    spawnExplosion(x, y, R, kind = 'cannon', opts = {}) {
        const K = FX.KINDS[kind] || FX.KINDS.cannon;
        const rad = Math.max(12, R || 12) * (opts.scale || 1);
        const visible = opts.global || this.isWorldPointVisible(x, y);
        if (K.sound > 0 && !opts.quiet) (opts.global ? sfx : sfx.at(x, y)).playExplosion(K.sound, kind);
        // crater / scorch (always — it is remembered ground state)
        if (K.fire > 0 || kind === 'bloater') {
            this.decals.push({ x, y, radius: rad * 0.42, color: kind === 'bloater' ? 'rgba(110, 138, 44, 0.35)' : 'rgba(15, 17, 20, 0.55)' });
            if (rad >= 50) this.decals.push({ x, y, radius: rad * 0.22, color: 'rgba(8, 9, 11, 0.6)' });
            while (this.decals.length > 140) this.decals.shift();
        }
        if (!visible) return;
        const b = this.fxBudget();
        const col = K.color || '#ffa657';
        // 1. flash core
        this.addParticle({ x, y, radius: rad * K.flash, flash: true, color: K.color ? K.color : '#fff3c4', life: 0.1, maxLife: 0.1 });
        // 2. shock ring
        if (K.ring > 0) this.addParticle({ x, y, radius: rad * 0.15, expandRate: rad * 3.2 * K.ring, ring: true, color: col, life: 0.28, maxLife: 0.28 });
        // 3. fireballs: expand outward, rise a little, burn down through white -> orange -> dark red
        const nf = Math.round(K.fire * b);
        for (let i = 0; i < nf; i++) {
            const a = Math.random() * Math.PI * 2, d = Math.random() * rad * 0.45, sp = 20 + Math.random() * rad * 0.9;
            this.addParticle({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 14, fire: true, drag: 3.5,
                radius: rad * (0.12 + Math.random() * 0.16), grow: rad * (0.5 + Math.random() * 0.5), life: 0.3 + Math.random() * 0.3, maxLife: 0.6 });
        }
        // 4. sparks
        const ns = Math.round(K.spark * b);
        for (let i = 0; i < ns; i++) {
            const a = Math.random() * Math.PI * 2, sp = 120 + Math.random() * rad * 4.5;
            this.addParticle({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, spark: true, drag: 2.5, color: i % 3 ? '#ffd166' : '#fff3c4', life: 0.18 + Math.random() * 0.28, maxLife: 0.46 });
        }
        // 5. debris: thrown up and out, falls back under gravity
        const nd = Math.round(K.debris * b);
        for (let i = 0; i < nd; i++) {
            const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * rad * 2.6;
            this.addParticle({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, z: 2, vz: 90 + Math.random() * rad * 3.2, g: true, debris: true,
                size: 2 + Math.random() * 2.5, color: i % 4 === 0 ? '#ffa657' : (i % 3 ? '#8b949e' : '#3a3f47'), life: 0.9 + Math.random() * 0.9, maxLife: 1.8 });
        }
        // 6. smoke column: starts after the fireball, drifts up, expands and thins out
        const nm = Math.round(K.smoke * b);
        for (let i = 0; i < nm; i++) {
            const a = Math.random() * Math.PI * 2, d = Math.random() * rad * 0.4;
            this.addParticle({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: (Math.random() - 0.5) * 16, vy: -10 - Math.random() * 20, smoke: true, delay: 0.08 + Math.random() * 0.25,
                radius: rad * (0.16 + Math.random() * 0.18), expandRate: rad * (0.25 + Math.random() * 0.2), color: K.smokeColor || (i % 2 ? '#3a3f47' : '#4b525c'),
                life: 1.3 + Math.random() * 1.4, maxLife: 2.7 });
        }
        // 7. camera shake for the big ones
        if (K.shake > 0) this.addShake(K.shake, x, y);
    },

    // Short, restrained shake: magnitude scales with the blast and fades with distance from the view centre.
    addShake(strength, x, y) {
        const z = this.cam.zoom || 1;
        const cx = this.cam.x + this.canvas.width / (2 * z), cy = this.cam.y + this.canvas.height / (2 * z);
        const d = Math.hypot(x - cx, y - cy);
        const att = Math.max(0, 1 - d / 900);
        if (att <= 0) return;
        const mag = Math.min(6, strength * 2.2 * att);
        if (!this.shake) this.shake = { mag: 0, t: 0, dur: 0.35 };
        this.shake.mag = Math.max(this.shake.mag, mag);
        this.shake.t = Math.max(this.shake.t, 0.22 + 0.08 * strength);
        this.shake.dur = this.shake.t;
    },

    updateShake(dt) {
        if (this.shake && this.shake.t > 0) { this.shake.t -= dt; if (this.shake.t <= 0) { this.shake.t = 0; this.shake.mag = 0; } }
    },

    shakeOffset() {
        if (!this.shake || this.shake.t <= 0 || this.shake.mag <= 0) return null;
        const k = this.shake.t / Math.max(0.01, this.shake.dur);
        const m = this.shake.mag * k;
        return { x: (Math.random() - 0.5) * 2 * m, y: (Math.random() - 0.5) * 2 * m };
    },

    // ------------------------------------------------------------------ knockback -------------------------------
    knockbackMass(ent) {
        if (!ent || ent.isAir || ent.onWall || ent.climbT > 0 || ent.hoistTimer > 0 || ent.rappelTimer > 0 || ent.landed) return 0;
        if (ent.category === 'zombie') { const zd = ZOMBIE_DEFS[ent.type]; return zd && zd.heavy ? (ent.type === 'abomination' ? 0.12 : 0.3) : 1; }
        if (ent.category === 'unit' || ent.category === 'merc' || ent.category === 'survivor') return ent.type === 'heavy' ? 0.8 : 1;
        if (ent.category === 'vehicle') { const vd = VEHICLE_DEFS[ent.type]; if (!vd) return 0; return (vd.radius >= 24 || ent.tracked || ent.type === 'abrams' || ent.type === 'bradley') ? 0.03 : 0.1; }
        return 0;
    },

    // Shove everything in `hits` ([ent, dist] pairs) away from the blast. Never touches state / orders.
    applyBlastKnockback(x, y, R, kind, hits) {
        const base = FX.KB[kind] || 0;
        if (!(base > 0) || !(R > 0)) return;
        for (const [ent, d] of hits) {
            if (!ent || ent._removed) continue;
            const m = this.knockbackMass(ent);
            if (m <= 0) continue;
            const t = Math.min(1, d / (R + (ent.radius || 0)));
            const imp = base * (1 - t) * m;
            if (imp < 6) continue;
            let dx = ent.x - x, dy = ent.y - y;
            let dd = Math.hypot(dx, dy);
            if (dd < 0.5) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a); dy = Math.sin(a); dd = 1; }
            ent.kbx = (ent.kbx || 0) + (dx / dd) * imp;
            ent.kby = (ent.kby || 0) + (dy / dd) * imp;
            const mag = Math.hypot(ent.kbx, ent.kby);
            if (mag > FX.KB_MAX) { ent.kbx *= FX.KB_MAX / mag; ent.kby *= FX.KB_MAX / mag; }
            ent.kbT = Math.max(ent.kbT || 0, 0.35);
            if (!ent._kbIn) { ent._kbIn = true; (this.kbList || (this.kbList = [])).push(ent); }
        }
    },

    updateKnockback(dt) {
        const list = this.kbList;
        if (!list || !list.length) return;
        const k = Math.exp(-5.5 * dt);
        for (let i = list.length - 1; i >= 0; i--) {
            const e = list[i];
            if (!e || e._removed || !(e.kbx || e.kby)) { if (e) { e._kbIn = false; e.kbx = 0; e.kby = 0; e.kbT = 0; } list.splice(i, 1); continue; }
            const nx = Math.max(20, Math.min(MAP_WIDTH - 20, e.x + e.kbx * dt));
            const ny = Math.max(20, Math.min(MAP_HEIGHT - 20, e.y + e.kby * dt));
            if (!e.isAir) {
                const blocked = (wx, wy) => this.isWorldTileBlockedFor(e, wx, wy);
                if (blocked(nx, ny)) {
                    if (!blocked(nx, e.y)) { e.x = nx; e.kby = 0; }
                    else if (!blocked(e.x, ny)) { e.y = ny; e.kbx = 0; }
                    else { e.kbx = 0; e.kby = 0; }
                } else { e.x = nx; e.y = ny; }
            } else { e.x = nx; e.y = ny; }
            e.kbx *= k; e.kby *= k;
            if (e.kbT > 0) e.kbT -= dt;
            if (Math.hypot(e.kbx, e.kby) < 8) { e.kbx = 0; e.kby = 0; e.kbT = 0; e._kbIn = false; list.splice(i, 1); }
        }
    },

    // ------------------------------------------------------------------ corpses & wrecks ------------------------
    corpseKeyFor(ent) {
        if (ent.category === 'zombie') return 'zombie_' + ent.type;
        if (ent.category === 'merc') return 'merc_' + ent.type;
        if (ent.category === 'survivor') return this.getSurvivorSpriteKey(ent);
        if (ent.category === 'unit') { const k = this.getUnitSpriteKey(ent); return k.startsWith('unit_surv_') ? k.slice(5) : k; }
        return null;
    },

    // blast: { x, y, R, kind, power } when the death came from an explosion (set by the impact code)
    spawnCorpse(ent, blast = null, severe = false) {
        if (!SpriteBank.corpses) return null;
        const key = this.corpseKeyFor(ent);
        if (!key || !SpriteBank.corpses[key]) return null;
        const c = {
            k: key, p: Math.floor(Math.random() * 3), x: ent.x, y: ent.y, a: ent.angle || 0, t0: this.elapsedTime, life: FX.CORPSE_LIFE,
            fall: 0.32, fa: ent.angle || 0, lv: ent.variant || 0, z: 0, vz: 0, vx: 0, vy: 0, sp: 0, big: (ent.radius || 10) >= 14
        };
        if (blast) {
            let dx = ent.x - blast.x, dy = ent.y - blast.y, dd = Math.hypot(dx, dy);
            if (dd < 0.5) { const an = Math.random() * Math.PI * 2; dx = Math.cos(an); dy = Math.sin(an); dd = 1; }
            const t = Math.min(1, dd / (blast.R + (ent.radius || 0)));
            const massK = c.big ? 0.4 : 1;
            // Update 10.1 fix: the throw is a short, believable toss — its horizontal travel is chosen first (capped at
            // one building) and the launch speed derived from the flight time, so bodies never sail across the map
            const throwD = Math.min(FX.THROW_MAX, (22 + 48 * (1 - t) * (blast.power || 200) / 220) * massK + Math.random() * 8);
            if (throwD > 14) {
                const vz = (55 + 65 * (1 - t)) * massK + Math.random() * 15;
                const air = Math.max(0.2, 2 * vz / (FX.GRAVITY * 0.55));
                const sp = throwD / air;
                c.vx = (dx / dd) * sp + (Math.random() - 0.5) * 12; c.vy = (dy / dd) * sp + (Math.random() - 0.5) * 12;
                c.z = 0.02; c.vz = vz; c.sp = (Math.random() - 0.5) * 5 * massK;
                c.fall = 0;
            }
            c.a = (ent.angle || 0) + (Math.random() - 0.5) * 2.2;
        } else {
            c.a = (ent.angle || 0) + (Math.random() - 0.5) * 0.9;
        }
        if (severe) {
            c.gore = true;
            this.spawnGore(ent.x, ent.y, blast, c.big ? 12 : 8);
        }
        this.corpses.push(c);
        if (c.z > 0 || c.fall > 0) (this.corpseActive || (this.corpseActive = [])).push(c);
        this.trimCorpses();
        return c;
    },

    spawnGore(x, y, blast, n) {
        if (!this.isWorldPointVisible(x, y)) return;
        const b = this.fxBudget();
        const cnt = Math.round(n * b);
        for (let i = 0; i < cnt; i++) {
            let a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 160;
            if (blast) { const ba = Math.atan2(y - blast.y, x - blast.x); a = ba + (Math.random() - 0.5) * 1.6; sp += 80; }
            this.addParticle({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, z: 2, vz: 60 + Math.random() * 200, g: true, debris: true, gib: true,
                size: 2 + Math.random() * 3, color: i % 3 ? '#8a1c2a' : '#5c1828', life: 1.2 + Math.random() * 0.8, maxLife: 2 });
        }
        this.decals.push({ x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10, radius: 11 + Math.random() * 8, color: 'rgba(92, 24, 34, 0.5)' });
        while (this.decals.length > 140) this.decals.shift();
    },

    spawnWreck(ent, blast = null) {
        if (!SpriteBank.wrecks || !SpriteBank.wrecks[ent.type]) return null;
        const w = { w: ent.type, x: ent.x, y: ent.y, a: ent.angle || 0, t0: this.elapsedTime, life: FX.WRECK_LIFE, smoke: 14, fire: 7, z: 0, vx: 0, vy: 0 };
        if (ent.isAir && !ent.landed) {
            // crashing aircraft: keeps its momentum, falls for ~0.9s, then blows up where it hits the ground
            const alt = ent.altitude !== undefined ? ent.altitude : 1;
            const sp = Math.max(40, Math.hypot(ent.vx || 0, ent.vy || 0) || (ent.speed || 100) * 0.5);
            const h = Math.hypot(ent.vx || 0, ent.vy || 0) > 5 ? Math.atan2(ent.vy, ent.vx) : (ent.angle || 0);
            w.z = Math.max(0.3, alt); w.vz = -w.z / 0.9; w.vx = Math.cos(h) * sp * 0.8; w.vy = Math.sin(h) * sp * 0.8; w.spin = (Math.random() - 0.5) * 3;
            w.air = true; w.smoke = 0; w.fire = 0;
        }
        if (blast) { const dd = Math.max(1, Math.hypot(ent.x - blast.x, ent.y - blast.y)); w.a += (Math.random() - 0.5) * 0.5; w.vx += (ent.x - blast.x) / dd * 20; w.vy += (ent.y - blast.y) / dd * 20; w.slide = 0.3; }
        this.wrecks.push(w);
        if (w.z > 0 || w.slide) (this.corpseActive || (this.corpseActive = [])).push(w);
        while (this.wrecks.length > FX.MAX_WRECKS) this.wrecks.shift();
        return w;
    },

    // Oldest (and preferably off-screen) bodies go first once the cap is reached — a few per call
    trimCorpses() {
        const list = this.corpses;
        if (list.length <= FX.MAX_CORPSES) return;
        const z = this.cam.zoom || 1, vw = this.canvas.width / z, vh = this.canvas.height / z;
        const onScreen = (c) => c.x > this.cam.x - 60 && c.x < this.cam.x + vw + 60 && c.y > this.cam.y - 60 && c.y < this.cam.y + vh + 60;
        let n = list.length - FX.MAX_CORPSES;
        for (let i = 0; i < list.length && n > 0; i++) { if (!onScreen(list[i]) && !(list[i].z > 0)) { list.splice(i, 1); i--; n--; } }
        while (n > 0 && list.length) { list.shift(); n--; }
    },

    updateCorpses(dt) {
        // thrown / falling bodies and crashing aircraft run physics until they settle
        const act = this.corpseActive;
        if (act && act.length) {
            for (let i = act.length - 1; i >= 0; i--) {
                const c = act[i];
                let done = false;
                if (c.w) {
                    // wreck: crashing aircraft or short slide
                    if (c.air) {
                        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.a += (c.spin || 0) * dt;
                        if (this.isWorldPointVisible(c.x, c.y) && this.fxBudget() > 0.3) {
                            this.addParticle({ x: c.x + (Math.random() - 0.5) * 10, y: c.y - c.z * 26, vx: -c.vx * 0.1, vy: -c.vy * 0.1 - 10, smoke: true, radius: 6 + Math.random() * 6, expandRate: 14, color: '#2d333b', life: 0.9, maxLife: 0.9 });
                            if (Math.random() < 0.5) this.addParticle({ x: c.x, y: c.y - c.z * 26, vx: -c.vx * 0.2, vy: -c.vy * 0.2, fire: true, drag: 2, radius: 4 + Math.random() * 4, grow: 6, life: 0.35, maxLife: 0.35 });
                        }
                        if (c.z <= 0) {
                            c.z = 0; c.air = false; c.vx = 0; c.vy = 0; c.smoke = 16; c.fire = 8; c.t0 = this.elapsedTime;
                            c.x = Math.max(24, Math.min(MAP_WIDTH - 24, c.x)); c.y = Math.max(24, Math.min(MAP_HEIGHT - 24, c.y));
                            const vd = VEHICLE_DEFS[c.w];
                            this.spawnExplosion(c.x, c.y, (vd ? vd.radius : 20) * 1.8, 'vehicle', { global: true });
                            this.decals.push({ x: c.x - c.vx * 0.05, y: c.y, radius: 18, color: 'rgba(10, 12, 15, 0.5)' });
                            done = true;
                        }
                    } else if (c.slide > 0) {
                        c.slide -= dt; c.x += c.vx * dt; c.y += c.vy * dt; c.vx *= 0.9; c.vy *= 0.9;
                        if (c.slide <= 0) done = true;
                    } else done = true;
                } else {
                    if (c.z > 0 || c.vz > 0) {
                        c.vz -= FX.GRAVITY * 0.55 * dt;
                        c.z += c.vz * dt;
                        const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
                        // bodies don't fly through walls / buildings: stop at the obstacle
                        if (this.isWorldTileBlockedFor({ radius: 6, category: 'corpse' }, nx, ny)) { c.vx = 0; c.vy = 0; }
                        else { c.x = Math.max(20, Math.min(MAP_WIDTH - 20, nx)); c.y = Math.max(20, Math.min(MAP_HEIGHT - 20, ny)); }
                        c.a += c.sp * dt;
                        if (c.z <= 0) {
                            c.z = 0;
                            if (c.vz < -90 && !c.bounced) { c.bounced = true; c.vz = -c.vz * 0.25; c.vx *= 0.45; c.vy *= 0.45; c.sp *= 0.4; }
                            else { c.vz = 0; c.vx = 0; c.vy = 0; c.sp = 0; c.fall = 0; done = true; }
                        }
                    } else if (c.fall > 0) {
                        c.fall -= dt;
                        if (c.fall <= 0) { c.fall = 0; done = true; }
                    } else done = true;
                }
                if (done) act.splice(i, 1);
            }
        }
        // wrecks smoulder for a while (only when on screen — nothing is simulated for distant wrecks)
        this._wreckT = (this._wreckT || 0) - dt;
        if (this._wreckT <= 0) {
            this._wreckT = 0.28;
            const b = this.fxBudget();
            for (const w of this.wrecks) {
                if (w.air || !(w.smoke > 0)) continue;
                w.smoke -= 0.28;
                if (b < 0.3 || !this.isWorldPointVisible(w.x, w.y)) continue;
                this.addParticle({ x: w.x + (Math.random() - 0.5) * 14, y: w.y + (Math.random() - 0.5) * 10, vx: (Math.random() - 0.5) * 8, vy: -14 - Math.random() * 10, smoke: true, radius: 5 + Math.random() * 5, expandRate: 10, color: Math.random() < 0.5 ? '#2d333b' : '#3a3f47', life: 1.6, maxLife: 1.6 });
                if (w.fire > 0) { w.fire -= 0.28; this.addParticle({ x: w.x + (Math.random() - 0.5) * 12, y: w.y + (Math.random() - 0.5) * 8, vx: 0, vy: -16, fire: true, drag: 1, radius: 3 + Math.random() * 4, grow: 5, life: 0.3 + Math.random() * 0.2, maxLife: 0.5 }); }
            }
        }
        // expiry sweep (once a second): old bodies fade out, very distant ones are dropped (infinite map hygiene)
        this._corpseSweep = (this._corpseSweep || 0) - dt;
        if (this._corpseSweep <= 0) {
            this._corpseSweep = 1;
            const now = this.elapsedTime;
            const z = this.cam.zoom || 1, cx = this.cam.x + this.canvas.width / (2 * z), cy = this.cam.y + this.canvas.height / (2 * z);
            const farLimit = this.infinite ? 5000 : 1e9;
            for (let i = this.corpses.length - 1; i >= 0; i--) { const c = this.corpses[i]; if (now - c.t0 > c.life || Math.hypot(c.x - cx, c.y - cy) > farLimit) this.corpses.splice(i, 1); }
            for (let i = this.wrecks.length - 1; i >= 0; i--) { const w = this.wrecks[i]; if (!w.air && (now - w.t0 > w.life || Math.hypot(w.x - cx, w.y - cy) > farLimit)) this.wrecks.splice(i, 1); }
        }
    },

    renderCorpses(ctx, x0, y0, x1, y1) {
        const now = this.elapsedTime;
        const tileOk = (x, y) => { const row = this.fog[Math.floor(y / TILE_SIZE)]; return !!(row && row[Math.floor(x / TILE_SIZE)]); };
        for (const c of this.corpses) {
            if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1 || !tileOk(c.x, c.y)) continue;
            const set = SpriteBank.corpses[c.k];
            if (!set) continue;
            const spr = set[c.p];
            const age = now - c.t0;
            const fade = c.life - age < FX.FADE ? Math.max(0, (c.life - age) / FX.FADE) : 1;
            if (c.gore) { ctx.globalAlpha = 0.55 * fade; ctx.fillStyle = '#5c1828'; ctx.beginPath(); ctx.ellipse(c.x + 2, c.y + 3, spr.width * 0.32, spr.height * 0.22, c.a, 0, Math.PI * 2); ctx.fill(); }
            ctx.save();
            if (c.z > 0) {
                ctx.globalAlpha = 0.3 * fade; ctx.fillStyle = '#000';
                ctx.beginPath(); ctx.ellipse(c.x, c.y + 3, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = fade;
                // Update 10.1 fix: c.z is altitude in pixels (a thrown body hops 5–30 px high) — it used to be scaled
                // x22 here, which drew a low toss as a sky-high arc
                ctx.translate(c.x, c.y - c.z);
                ctx.rotate(c.a);
                const s = 0.92 + Math.min(1, c.z / 40) * 0.18;
                ctx.scale(s, s);
                ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            } else if (c.fall > 0) {
                // collapse: the standing sprite shrinks and fades into the corpse sprite
                const k = 1 - c.fall / 0.32;
                const live = this.liveSpriteForCorpse(c);
                ctx.translate(c.x, c.y);
                if (live) { ctx.save(); ctx.rotate(c.fa); ctx.globalAlpha = (1 - k) * fade; ctx.scale(1 - 0.3 * k, 1 - 0.3 * k); ctx.drawImage(live, -live.width / 2, -live.height / 2); ctx.restore(); }
                ctx.rotate(c.a); ctx.globalAlpha = k * fade; ctx.scale(0.75 + 0.25 * k, 0.75 + 0.25 * k);
                ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            } else {
                ctx.globalAlpha = fade;
                ctx.translate(c.x, c.y); ctx.rotate(c.a);
                ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            }
            ctx.restore();
        }
        for (const w of this.wrecks) {
            if (w.x < x0 - 40 || w.x > x1 + 40 || w.y < y0 - 40 || w.y > y1 + 40 || !tileOk(w.x, w.y)) continue;
            const age = now - w.t0;
            const fade = !w.air && w.life - age < FX.FADE ? Math.max(0, (w.life - age) / FX.FADE) : 1;
            ctx.save();
            if (w.air) {
                // still falling: the intact hull tumbles down toward its shadow
                const spr = SpriteBank['veh_' + w.w];
                ctx.globalAlpha = 0.35; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(w.x + 6 * w.z, w.y + 18 * w.z, 22, 12, 0, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
                ctx.translate(w.x, w.y - w.z * 30); ctx.rotate(w.a);
                const s = 0.86 + 0.14 * w.z; ctx.scale(s, s * (0.8 + 0.2 * w.z));
                if (spr) ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            } else {
                const spr = SpriteBank.wrecks[w.w];
                ctx.globalAlpha = fade;
                ctx.translate(w.x, w.y); ctx.rotate(w.a);
                if (spr) ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
                if (w.fire > 0) { ctx.rotate(-w.a); const f = 0.6 + Math.sin(performance.now() * 0.02 + w.x) * 0.4; ctx.globalAlpha = 0.55 * f; ctx.fillStyle = '#ffa657'; ctx.beginPath(); ctx.arc(2, -2, 4 + f * 3, 0, Math.PI * 2); ctx.fill(); }
            }
            ctx.restore();
        }
        ctx.globalAlpha = 1;
    },

    liveSpriteForCorpse(c) {
        if (c.k.startsWith('zombie_')) { const vs = SpriteBank.zombieVariants && SpriteBank.zombieVariants[c.k.slice(7)]; return vs ? vs[c.lv % vs.length].full : SpriteBank[c.k]; }
        return SpriteBank[c.k] || SpriteBank['unit_' + c.k] || null;
    },

    // ------------------------------------------------------------------ missiles --------------------------------
    missileState(m) {
        const p = Math.max(0, Math.min(1, m.progress));
        const x = m.startX + (m.targetX - m.startX) * p;
        const y = m.startY + (m.targetY - m.startY) * p - Math.sin(p * Math.PI) * 140;
        // heading = derivative of the flight path (climbs out of the launcher, dives onto the target)
        const dx = (m.targetX - m.startX), dy = (m.targetY - m.startY) - Math.cos(p * Math.PI) * Math.PI * 140;
        return { x, y, heading: Math.atan2(dy, dx), p };
    },

    spawnLaunchFx(silo, tx, ty) {
        const a = Math.atan2(ty - silo.y, tx - silo.x);
        this.addParticle({ x: silo.x, y: silo.y, radius: 26, flash: true, color: '#fff3c4', life: 0.12, maxLife: 0.12 });
        for (let i = 0; i < 10; i++) this.addParticle({ x: silo.x - Math.cos(a) * 10 + (Math.random() - 0.5) * 20, y: silo.y - Math.sin(a) * 10 + (Math.random() - 0.5) * 20, vx: -Math.cos(a) * (20 + Math.random() * 40), vy: -Math.sin(a) * (20 + Math.random() * 40) - 10, smoke: true, radius: 8 + Math.random() * 8, expandRate: 18, color: i % 2 ? '#8b949e' : '#c9d1d9', life: 1.6 + Math.random(), maxLife: 2.6 });
        for (let i = 0; i < 8; i++) this.addParticle({ x: silo.x, y: silo.y, vx: (Math.random() - 0.5) * 160, vy: (Math.random() - 0.5) * 160, spark: true, drag: 3, color: '#ffd166', life: 0.3, maxLife: 0.3 });
        this.addShake(0.6, silo.x, silo.y);
    },

    updateMissileFx(m, dt) {
        m._trailT = (m._trailT || 0) - dt;
        if (m._trailT > 0) return;
        m._trailT = 0.035;
        const s = this.missileState(m);
        if (!this.isWorldPointVisible(s.x, s.y) && this.fxBudget() < 0.6) return;
        this.addParticle({ x: s.x - Math.cos(s.heading) * 10, y: s.y - Math.sin(s.heading) * 10, vx: (Math.random() - 0.5) * 10, vy: -6, smoke: true, radius: 3 + Math.random() * 3, expandRate: 9, color: '#c9d1d9', life: 1.1, maxLife: 1.1, global: true });
    },

    // small rockets / Hellfires leave a short exhaust trail along their actual path
    projectileTrail(p, moved) {
        if (p.weapon !== 'hellfire' && p.weapon !== 'rockets') return;
        p._trail = (p._trail || 0) + moved;
        if (p._trail < 16) return;
        p._trail = 0;
        if (!this.isWorldPointVisible(p.x, p.y) || this.fxBudget() < 0.4) return;
        this.addParticle({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 6, vy: -4, smoke: true, radius: 2 + Math.random() * 2, expandRate: 7, color: p.weapon === 'hellfire' ? '#c9d1d9' : '#8b949e', life: 0.7, maxLife: 0.7 });
    },

    // ------------------------------------------------------------------ particles ------------------------------
    // Generic particle integration (replaces the V5 loop): drag, gravity (z / vz), delayed smoke, expansion.
    updateParticles(dt) {
        const ps = this.particles;
        for (let i = ps.length - 1; i >= 0; i--) {
            const pt = ps[i];
            if (pt.delay > 0) { pt.delay -= dt; continue; }
            if (pt.drag) { const k = Math.max(0, 1 - pt.drag * dt); pt.vx *= k; pt.vy *= k; }
            pt.x += (pt.vx || 0) * dt;
            pt.y += (pt.vy || 0) * dt;
            if (pt.g) {
                pt.vz -= FX.GRAVITY * dt;
                pt.z += pt.vz * dt;
                if (pt.z <= 0) {
                    pt.z = 0;
                    if (pt.vz < -60 && !pt.bounced) { pt.bounced = true; pt.vz = -pt.vz * 0.3; pt.vx *= 0.5; pt.vy *= 0.5; }
                    else { pt.vz = 0; pt.vx = 0; pt.vy = 0; pt.g = false; pt.life = Math.min(pt.life, 0.5 + Math.random() * 0.6); if (pt.gib) { this.decals.push({ x: pt.x, y: pt.y, radius: 2 + Math.random() * 2, color: 'rgba(92, 24, 34, 0.55)' }); while (this.decals.length > 140) this.decals.shift(); } }
                }
            }
            if (pt.expandRate) pt.radius += pt.expandRate * dt;
            if (pt.grow) { pt.radius += pt.grow * dt * (pt.life / pt.maxLife); }
            pt.life -= dt;
            if (pt.life <= 0) ps.splice(i, 1);
        }
    },

    // Draws one particle (world space). Called by the main renderer for every visible particle.
    renderParticle(ctx, pt) {
        const f = Math.max(0, pt.life / (pt.maxLife || 0.5));
        if (pt.delay > 0) return;
        if (pt.text) {
            ctx.globalAlpha = f; ctx.font = 'bold 16px VT323, monospace'; ctx.fillStyle = pt.color; ctx.fillText(pt.text, pt.x - 28, pt.y);
        } else if (pt.smoke) {
            ctx.globalAlpha = f * 0.42; ctx.fillStyle = pt.color;
            ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = f * 0.18; ctx.fillStyle = '#6e7681';
            ctx.beginPath(); ctx.arc(pt.x - pt.radius * 0.25, pt.y - pt.radius * 0.3, pt.radius * 0.55, 0, Math.PI * 2); ctx.fill();
        } else if (pt.fire) {
            // layered fireball: dark smoky rim, orange body, yellow heart, white-hot core — cooling as it burns out
            const r = pt.radius;
            ctx.globalAlpha = Math.min(1, f * 1.3) * 0.55; ctx.fillStyle = f > 0.3 ? '#8a3a16' : '#3a1a12';
            ctx.beginPath(); ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = Math.min(1, f * 1.4) * 0.9; ctx.fillStyle = f > 0.55 ? '#ff8c42' : (f > 0.3 ? '#d9541e' : '#6a2414');
            ctx.beginPath(); ctx.arc(pt.x - r * 0.08, pt.y - r * 0.1, r * 0.72, 0, Math.PI * 2); ctx.fill();
            if (f > 0.35) { ctx.globalAlpha = Math.min(1, (f - 0.35) * 1.8); ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(pt.x - r * 0.12, pt.y - r * 0.15, r * 0.42, 0, Math.PI * 2); ctx.fill(); }
            if (f > 0.6) { ctx.globalAlpha = Math.min(1, (f - 0.6) * 2.5); ctx.fillStyle = '#fff8e0'; ctx.beginPath(); ctx.arc(pt.x - r * 0.15, pt.y - r * 0.18, r * 0.2, 0, Math.PI * 2); ctx.fill(); }
        } else if (pt.flash) {
            ctx.globalAlpha = f * 0.85; ctx.fillStyle = pt.color;
            ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2); ctx.fill();
        } else if (pt.ring) {
            ctx.globalAlpha = f * 0.8; ctx.strokeStyle = pt.color; ctx.lineWidth = 1 + 3 * f;
            ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2); ctx.stroke();
        } else if (pt.expandRate) {
            ctx.globalAlpha = f; ctx.strokeStyle = pt.color; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2); ctx.stroke();
        } else if (pt.spark) {
            ctx.globalAlpha = f; ctx.strokeStyle = pt.color; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(pt.x - pt.vx * 0.03, pt.y - pt.vy * 0.03); ctx.stroke();
        } else if (pt.debris) {
            const z = pt.z || 0;
            if (z > 1) { ctx.globalAlpha = 0.25; ctx.fillStyle = '#000'; ctx.fillRect(pt.x - 1, pt.y, pt.size, 1); }
            ctx.globalAlpha = Math.min(1, f * 2); ctx.fillStyle = pt.color;
            ctx.fillRect(pt.x - pt.size / 2, pt.y - z - pt.size / 2, pt.size, pt.size);
        } else {
            ctx.globalAlpha = f; ctx.fillStyle = pt.color;
            ctx.fillRect(pt.x - 1.5, pt.y - 1.5, pt.size || 3, pt.size || 3);
        }
    }
});
