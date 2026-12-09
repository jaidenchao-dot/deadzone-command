'use strict';
// V13 (bomber payload update): what the special payloads leave behind — napalm fire zones, the atomic detonation
// (expanding shock front, mushroom cloud, aftermath) and radiation zones — plus the Bomber targeting previews.
// ---------------------------------------------------------------------------------------------------------------
// • Napalm (`this.fireZones`, saved): an irregular burning fuel spill (radius NAPALM.radius modulated by seeded noise —
//   the same shape is used for damage and drawing) that lasts NAPALM.dur seconds of game time. Every NAPALM.tick each
//   entity inside ANY zone is hurt ONCE (overlapping zones never add up), infected / bandits are also set alight
//   through the V11.7 burn system (refresh, never stack). Aircraft are above it. Friendly troops, vehicles and
//   structures standing in it are hurt too (napalm friendly fire). Heavy mutants take half.
// • Atomic (`this.atomicBlasts`, saved; the work queue `_nukeQ` is transient): the shock front expands from the
//   impact to 5 city blocks in ATOMIC.front seconds; everything the front passes is hit exactly once (radius
//   bookkeeping `fr`, so a save mid-blast resumes where it stopped): units / vehicles / zombies / bandits are
//   destroyed, structures (player, bandit, hives) take catastrophic damage, city buildings are gutted section by
//   section (city-destruction.js blastStructure — a few buildings per frame). The releasing Bomber survives only at
//   10,000 m or higher (or outside the radius). Then a 5-minute radiation zone.
// • Radiation (`this.radZones`, saved): infected that are inside get `radUntil` = now + RADIATION.linger (refreshed,
//   never stacked) — while it lasts they move / hit / attack faster and shrug off part of the damage (zombies.js,
//   combat.js). Escalation (HAVOC) and radiation combine multiplicatively once each, never more.
const NAPALM = {
    dur: 60, radius: 105, tick: 0.5, maxZones: 24,
    dps: { zombie: 12, merc: 12, survivor: 8, unit: 10, vehicle: 5, building: 4 },
    heavyMult: 0.5,                       // big mutants are harder to burn down
    ignite: { dps: 6, dur: 4 },           // the V11.7 burn status (refreshed while standing in the fire)
    fade: 10                              // the last seconds burn down visibly
};
const ATOMIC = { front: 1.6, structDmg: 120000, buildingFrac: 1, edgeFrac: 0.55, cloudLife: 50, flash: 0.4, buildsPerFrame: 18 };
const RADIATION = { dur: 300, radiusMult: 1.0, linger: 45, check: 0.5, speed: 1.15, dmg: 1.25, fire: 0.88, taken: 0.85 };
// explosion kinds of the payloads (fx.js spawnExplosion / knockback) — napalm is fire-heavy with a soft shove, a carpet
// stick is a lighter bomb; the atomic blast draws its own art (renderAtomicBlasts) on top of a global 'missile' burst
FX.KINDS.napalm = { fire: 16, smoke: 9, debris: 3, spark: 6, flash: 0.6, ring: 0.4, sound: 1.1, shake: 0.6 };
FX.KINDS.carpet = { fire: 7, smoke: 5, debris: 9, spark: 9, flash: 0.55, ring: 1, sound: 0.9, shake: 0.5 };
FX.STAGES.napalm = { dust: 4, ember: 14, life: 1.5 };
FX.STAGES.carpet = { dust: 8, ember: 4, life: 1.05 };
FX.KB.napalm = 90; FX.KB.carpet = 170;
FIRE_SUPPORT.friendlyFireWeapons.add('napalm'); FIRE_SUPPORT.friendlyFireWeapons.add('carpet'); FIRE_SUPPORT.friendlyFireWeapons.add('atomic');

defineGameMethods({
    // ------------------------------------------------------------------ napalm ---------------------------------
    // irregular outline: radius factor (0.72 .. 1.0) at an angle, fixed by the zone's seed
    napalmShape(z, a) {
        const n = v13Noise((Math.cos(a) + 1.3) * 2.2, (Math.sin(a) + 1.3) * 2.2, z.seed);
        return 0.72 + 0.28 * n;
    },
    inNapalm(z, x, y) {
        const dx = x - z.x, dy = y - z.y, d = Math.hypot(dx, dy);
        if (d > z.r) return false;
        return d <= z.r * this.napalmShape(z, Math.atan2(dy, dx));
    },

    spawnNapalmZone(x, y) {
        if (!this.fireZones) this.fireZones = [];
        if (this.surfaceMaterialAt(x, y) === 'water') { this.spawnSmoke(x, y, 4, 1.4); return null; }   // burns out on the river
        const z = { x: Math.round(x), y: Math.round(y), r: NAPALM.radius, t: NAPALM.dur, T: NAPALM.dur, seed: (Math.random() * 1e9) >>> 0, tick: 0 };
        this.fireZones.push(z);
        while (this.fireZones.length > NAPALM.maxZones) this.fireZones.shift();
        this.decals.push({ x: z.x, y: z.y, radius: z.r * 0.7, color: 'rgba(18, 14, 10, 0.5)' });
        while (this.decals.length > 140) this.decals.shift();
        this.raiseAlert(x, y, 0.6);
        return z;
    },

    updateFireZones(dt) {
        const zones = this.fireZones;
        if (!zones || !zones.length) return;
        this._fzTick = (this._fzTick || 0) + dt;
        const doTick = this._fzTick >= NAPALM.tick;
        if (doTick) this._fzTick -= NAPALM.tick;
        const hit = doTick ? new Set() : null;
        for (let i = zones.length - 1; i >= 0; i--) {
            const z = zones[i];
            z.t -= dt;
            if (z.t <= 0) { zones.splice(i, 1); continue; }
            const k = Math.min(1, z.t / NAPALM.fade);   // burning down at the end
            if (doTick) {
                this.forEachInRadius(z.x, z.y, z.r + MAX_ENTITY_RADIUS, (e) => {
                    if (hit.has(e.id) || e._removed || typeof e.hp !== 'number' || e.hp <= 0 || e.isAir) return;
                    if (!this.inNapalm(z, e.x, e.y)) return;
                    const key = e.category === 'zombie' ? 'zombie' : (e.category === 'merc' || e.category === 'mercstruct' ? 'merc'
                        : (e.faction === 'survivor' ? 'survivor' : (e.category === 'unit' ? 'unit' : (e.category === 'vehicle' ? 'vehicle' : (e.category === 'building' || e.category === 'hive' || e.category === 'fort' ? 'building' : null)))));
                    if (!key || e.faction === 'neutral') return;
                    hit.add(e.id);   // once per tick, whatever the number of overlapping fires
                    let dmg = NAPALM.dps[key] * NAPALM.tick * (0.5 + 0.5 * k);
                    if (e.category === 'zombie' && ZOMBIE_DEFS[e.type] && ZOMBIE_DEFS[e.type].heavy) dmg *= NAPALM.heavyMult;
                    if (e.category === 'zombie' || e.category === 'merc') this.igniteEntity(e, NAPALM.ignite.dps, NAPALM.ignite.dur, 1);
                    this.damageEntity(e, Math.max(1, Math.round(dmg)), 'player');
                });
            }
            // smoke & embers (visual only, only near the view)
            z.fx = (z.fx || 0) - dt;
            if (z.fx <= 0) {
                z.fx = 0.22;
                if (this.isWorldPointVisible(z.x, z.y) && this.fxNearView(z.x, z.y, z.r + 120) && this.fxBudget() > 0.25) {
                    const a = Math.random() * Math.PI * 2, rr = z.r * this.napalmShape(z, a) * Math.sqrt(Math.random()) * 0.9;
                    const px = z.x + Math.cos(a) * rr, py = z.y + Math.sin(a) * rr;
                    const life = 2.2 + Math.random() * 1.6;
                    this.addParticle({ x: px, y: py, vx: FX.WIND + (Math.random() - 0.5) * 8, vy: -18 - Math.random() * 16, smoke: true, pal: Math.random() < 0.7 ? 'smoke' : 'smokeGrey', alpha: 0.5 * (0.4 + 0.6 * k),
                        v: Math.floor(Math.random() * 4), radius: 9 + Math.random() * 9, expandRate: 12, life, maxLife: life });
                    if (Math.random() < 0.8 * k) this.addParticle({ x: px, y: py, vx: (Math.random() - 0.5) * 30, vy: -30 - Math.random() * 40, ember: true, drag: 1.2, life: 0.6 + Math.random() * 0.8, maxLife: 1.4 });
                }
            }
        }
    },

    // animated flame tongues (pixel art, generated once): 3 sizes x 4 frames
    napalmFlameSprite(size, frame) {
        const key = size * 10 + frame;
        const cache = this._flameSprites || (this._flameSprites = {});
        if (cache[key]) return cache[key];
        const W = [6, 8, 11][size], H = [9, 13, 17][size];
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const g = cv.getContext('2d');
        const rnd = v13Rng(v13Hash(size + 3, frame + 11, 97));
        const pal = ['#fff6c8', '#ffe27a', '#ffb84a', '#ff8a2a', '#e0521c', '#9a2c12'];
        for (let y = 0; y < H; y++) {
            const t = y / (H - 1);   // 0 tip .. 1 base
            const sway = Math.sin(frame * 1.6 + t * 3.2) * (1 - t) * W * 0.18;
            const half = Math.max(0.6, (W / 2) * Math.pow(t, 0.75) * (0.85 + rnd() * 0.25));
            for (let x = 0; x < W; x++) {
                const dx = Math.abs(x + 0.5 - (W / 2 + sway));
                if (dx > half) continue;
                const core = 1 - dx / half;
                let band = Math.round((1 - core) * 3 + (1 - t) * 2.2 + (rnd() - 0.5) * 0.8);
                if (t > 0.85) band = Math.max(band, 2);
                band = Math.max(0, Math.min(pal.length - 1, band));
                g.fillStyle = pal[band]; g.fillRect(x, y, 1, 1);
            }
        }
        cache[key] = cv;
        return cv;
    },

    // the burnt fuel spill under the flames (cached per zone, irregular outline, dark scorched pool with glowing pockets)
    napalmPoolCanvas(z) {
        const cache = this._poolCache || (this._poolCache = new Map());
        let cv = cache.get(z.seed);
        if (cv) return cv;
        const S = Math.ceil(z.r * 2 / 2);   // half resolution, drawn x2 (chunky pixels)
        cv = document.createElement('canvas'); cv.width = cv.height = S;
        const g = cv.getContext('2d'), img = g.createImageData(S, S), d = img.data;
        for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
            const dx = (px + 0.5) * 2 - z.r, dy = (py + 0.5) * 2 - z.r, dist = Math.hypot(dx, dy);
            const lim = z.r * this.napalmShape(z, Math.atan2(dy, dx));
            if (dist > lim) continue;
            const edge = dist / lim;
            const n = v13Noise(px * 0.35, py * 0.35, z.seed & 1023);
            const o = (py * S + px) * 4;
            const hot = n > 0.62 && edge < 0.85;
            const col = hot ? [120 + n * 60, 40 + n * 30, 10] : [22 + n * 18, 17 + n * 12, 12 + n * 8];
            d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2];
            d[o + 3] = Math.round(255 * (edge > 0.88 ? 0.55 : 0.82));
        }
        g.putImageData(img, 0, 0);
        cache.set(z.seed, cv);
        if (cache.size > 40) cache.delete(cache.keys().next().value);
        return cv;
    },

    // flame positions of a zone (seeded, inside the outline; denser towards the middle)
    napalmFlames(z) {
        if (z._fl && z._fl.seed === z.seed) return z._fl.list;
        const rnd = v13Rng(z.seed ^ 0x5bd1e995), list = [];
        const N = 46;
        for (let i = 0; i < N; i++) {
            const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * z.r * this.napalmShape(z, a) * 0.92;
            list.push({ x: Math.cos(a) * rr, y: Math.sin(a) * rr, s: rr < z.r * 0.45 ? (rnd() < 0.6 ? 2 : 1) : (rnd() < 0.5 ? 1 : 0), ph: rnd() * 4, sp: 7 + rnd() * 5 });
        }
        list.sort((p, q) => p.y - q.y);
        Object.defineProperty(z, '_fl', { value: { seed: z.seed, list }, enumerable: false, writable: true, configurable: true });
        return list;
    },

    renderFireZones(ctx) {
        const zones = this.fireZones;
        if (!zones || !zones.length) return;
        const t = this.elapsedTime;
        const prevSm = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        for (const z of zones) {
            if (!this.fxNearView(z.x, z.y, z.r + 40)) continue;
            if (!this.isWorldPointVisible(z.x, z.y) && !this.isWorldPointVisible(z.x + z.r * 0.6, z.y) && !this.isWorldPointVisible(z.x - z.r * 0.6, z.y)) continue;
            const k = Math.min(1, z.t / NAPALM.fade), age = z.T - z.t;
            const pool = this.napalmPoolCanvas(z);
            ctx.globalAlpha = Math.min(1, age / 0.4) * (0.55 + 0.45 * k);
            ctx.drawImage(pool, z.x - z.r, z.y - z.r, z.r * 2, z.r * 2);
            // glow
            ctx.globalAlpha = 0.16 * k * (0.85 + 0.15 * Math.sin(t * 7 + z.seed));
            ctx.fillStyle = '#ff7b39';
            ctx.beginPath(); ctx.ellipse(z.x, z.y, z.r * 0.8, z.r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
            // flames: intensity varies per flame, the fire thins out as it burns down
            const fl = this.napalmFlames(z);
            for (let i = 0; i < fl.length; i++) {
                const f = fl[i];
                if (k < 1 && (i / fl.length) > k * 1.05) continue;
                const fr = Math.floor(t * f.sp + f.ph) & 3;
                const lvl = Math.max(0, f.s - (k < 0.4 ? 1 : 0));
                const spr = this.napalmFlameSprite(lvl, fr);
                const sc = 2;
                ctx.globalAlpha = 0.92;
                ctx.drawImage(spr, Math.round(z.x + f.x - spr.width * sc / 2), Math.round(z.y + f.y - spr.height * sc + 2), spr.width * sc, spr.height * sc);
            }
        }
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = prevSm;
    },

    // ------------------------------------------------------------------ atomic ---------------------------------
    detonateAtomic(x, y, R, bomberId) {
        if (!this.atomicBlasts) this.atomicBlasts = [];
        const blast = { x: Math.round(x), y: Math.round(y), R, t: 0, fr: 0, fb: -1, bomberId: bomberId === undefined ? null : bomberId, seed: (Math.random() * 1e9) >>> 0, done: false };
        this.atomicBlasts.push(blast);
        // the releasing Bomber: below 10,000 m it is destroyed when the shock front reaches it (the explicit survival
        // rule, checked in updateAtomicBlasts for every aircraft the front passes)
        const b = bomberId !== null && bomberId !== undefined ? this.getEntityById(bomberId) : null;
        if (b && this.bomberAirborne(b) && Math.hypot(b.x - x, b.y - y) <= R + b.radius) {
            this.showRadio(b.altM < BOMBER_ALT.atomicSafe ? `☢ ${b.name.toUpperCase()} IS INSIDE ITS OWN BLAST AT ${this.fmtAlt(b.altM)} — BELOW THE SAFE ALTITUDE!`
                : `☢ ${b.name.toUpperCase()} RIDES OUT THE SHOCKWAVE AT ${this.fmtAlt(b.altM)}.`);
        }
        // sound, crater, alert, camera shake (render-only), a first burst of particles
        sfx.playExplosion(2.2, 'missile');
        setTimeout(() => { try { sfx.playExplosion(1.6, 'missile'); } catch (e) {} }, 320);
        if (this.surfaceMaterialAt(x, y) !== 'water') {
            this.decals.push({ x, y, radius: R * 0.16, color: 'rgba(10, 10, 9, 0.78)', k: 'cr', m: 'soil', v: 2 });
            this.decals.push({ x, y, radius: R * 0.42, color: 'rgba(20, 16, 12, 0.32)' });
            while (this.decals.length > 140) this.decals.shift();
        }
        this.spawnExplosion(x, y, 160, 'missile', { global: true, quiet: true });
        this.addShake(3, x, y);
        this.raiseAlert(x, y, 4);
        if (!this.radZones) this.radZones = [];
        this.radZones.push({ x: blast.x, y: blast.y, r: Math.round(R * RADIATION.radiusMult), t: RADIATION.dur, T: RADIATION.dur });
        this.showRadio('☢ ATOMIC DETONATION — RADIATION ZONE ACTIVE FOR 5:00. THE INFECTED INSIDE IT WILL BE ENHANCED.');
        return blast;
    },

    // the work list of a blast: city buildings by distance (transient — rebuilt after a load from `fr`)
    nukeQueue(bl) {
        const q = this._nukeQ || (this._nukeQ = new Map());
        let w = q.get(bl);
        if (w) return w;
        const list = [];
        if (this.cityStructures && this.cityStructures.length) {
            const T = TILE_SIZE, reach = bl.R + 12;
            const c0 = Math.floor((bl.x - reach) / T), c1 = Math.floor((bl.x + reach) / T), r0 = Math.floor((bl.y - reach) / T), r1 = Math.floor((bl.y + reach) / T);
            const idx = this.structIndex(), seen = new Set();
            for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
                const s = idx.get(r * MAP_COLS + c);
                if (!s || seen.has(s)) continue;
                seen.add(s);
                const cx = (s.c + s.w / 2) * T, cy = (s.r + s.h / 2) * T, d = Math.hypot(cx - bl.x, cy - bl.y);
                if (d - Math.max(s.w, s.h) * T * 0.7 > bl.R) continue;
                list.push({ s, d: Math.max(0, d - Math.max(s.w, s.h) * T * 0.5) });
            }
        }
        list.sort((a, b) => a.d - b.d);
        w = { list, i: 0 };
        while (w.i < w.list.length && w.list[w.i].d < bl.fb) w.i++;   // resumed after a load: already processed
        q.set(bl, w);
        return w;
    },

    updateAtomicBlasts(dt) {
        const list = this.atomicBlasts;
        if (!list || !list.length) return;
        for (let i = list.length - 1; i >= 0; i--) {
            const bl = list[i];
            bl.t += dt;
            if (!bl.done) {
                const prev = bl.fr;
                const fr = Math.min(bl.R, bl.R * Math.min(1, bl.t / ATOMIC.front));
                // everything the shock front passed this frame — hit exactly once
                const hits = [];
                this.forEachInRadius(bl.x, bl.y, fr + MAX_ENTITY_RADIUS, (e) => {
                    if (e._removed || typeof e.hp !== 'number' || e.hp <= 0) return;
                    // aircraft: a Bomber at 10,000 m or higher rides it out (the survival rule); everything lower is caught
                    if (e.isAir && !e.landed && this.isBomber(e) && e.altM >= BOMBER_ALT.atomicSafe) return;
                    if (e.category === 'item' || e.category === 'crate' || e.category === 'shelter') return;
                    const structure = e.category === 'building' || e.category === 'hive' || e.category === 'mercstruct' || e.category === 'fort';
                    const d = Math.max(0, Math.hypot(e.x - bl.x, e.y - bl.y) - (e.radius || 0));
                    // the window [previous front, front): structures never move (exactly once); a few px of slack for
                    // anything walking inward (it is destroyed by its first hit, so it can never be hit twice)
                    if (d < prev - (structure ? 0 : 8) || d >= fr || d > bl.R) return;
                    hits.push([e, d]);
                });
                for (const [e, d] of hits) {
                    if (e._removed) continue;
                    const structure = e.category === 'building' || e.category === 'hive' || e.category === 'mercstruct' || e.category === 'fort';
                    let dmg;
                    if (structure) {
                        const edge = d / bl.R;
                        const frac = edge < 0.7 ? ATOMIC.buildingFrac : ATOMIC.buildingFrac - (1 - ATOMIC.edgeFrac) * ((edge - 0.7) / 0.3);
                        dmg = Math.ceil((e.maxHp || e.hp) * frac);
                    } else dmg = (Math.max(e.hp, e.maxHp || 0) + 2000) * 20;   // units, vehicles, zombies, bandits, survivors: eliminated (through any shield / resistance)
                    this._blast = { x: bl.x, y: bl.y, R: Math.min(bl.R, 320), kind: 'missile', power: FX.KB.missile, dmg: 9999, dist: Math.min(d, 300) };
                    this.damageEntity(e, dmg, 'player');
                    this._blast = null;
                }
                // city buildings the front reached (a budget per frame; the front is what limits them)
                const w = this.nukeQueue(bl);
                let n = 0;
                while (w.i < w.list.length && w.list[w.i].d < fr && n < ATOMIC.buildsPerFrame) {
                    this.blastStructure(w.list[w.i].s, bl.x, bl.y, bl.R, ATOMIC.structDmg);
                    bl.fb = w.list[w.i].d;
                    w.i++; n++;
                }
                bl.fr = fr;
                if (bl.t >= ATOMIC.front && w.i >= w.list.length) { bl.fr = bl.R; bl.done = true; this._nukeQ.delete(bl); }
                // fires breaking out behind the front (visual)
                if (this.fxBudget() > 0.3 && this.fxNearView(bl.x, bl.y, bl.R)) {
                    for (let k = 0; k < 3; k++) {
                        const a = Math.random() * Math.PI * 2, rr = fr * (0.3 + Math.random() * 0.7);
                        const px = bl.x + Math.cos(a) * rr, py = bl.y + Math.sin(a) * rr;
                        if (!this.fxNearView(px, py, 60)) continue;
                        this.addParticle({ x: px, y: py, vx: Math.cos(a) * 60, vy: Math.sin(a) * 60 - 10, fire: true, drag: 3, v: k % 3, radius: 6 + Math.random() * 10, grow: 18, toSmoke: true, life: 0.6 + Math.random() * 0.5, maxLife: 1.1 });
                        this.addParticle({ x: px, y: py, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, smoke: true, pal: 'dustConcrete', alpha: 0.6, v: k & 3, radius: 10 + Math.random() * 12, expandRate: 30, life: 1.4, maxLife: 1.4 });
                    }
                }
            }
            // the aftermath: lingering dust while the cloud is up
            if (bl.done && bl.t < ATOMIC.cloudLife && this.fxBudget() > 0.4 && this.fxNearView(bl.x, bl.y, bl.R)) {
                bl._dust = (bl._dust || 0) - dt;
                if (bl._dust <= 0) {
                    bl._dust = 0.18;
                    const a = Math.random() * Math.PI * 2, rr = bl.R * Math.sqrt(Math.random()) * 0.8;
                    const life = 3 + Math.random() * 2;
                    this.addParticle({ x: bl.x + Math.cos(a) * rr, y: bl.y + Math.sin(a) * rr, vx: FX.WIND * 2, vy: -6, smoke: true, pal: Math.random() < 0.5 ? 'dustConcrete' : 'smokeGrey', alpha: 0.35, v: Math.floor(Math.random() * 4), radius: 16 + Math.random() * 18, expandRate: 10, life, maxLife: life });
                }
            }
            if (bl.done && bl.t >= ATOMIC.cloudLife) list.splice(i, 1);
        }
    },

    // the mushroom cloud: low-resolution pixel art painted once per blast (hot and cooled versions), drawn x6
    mushroomCanvas(seed, hot) {
        const cache = this._mushCache || (this._mushCache = new Map());
        const key = seed * 2 + (hot ? 1 : 0);
        if (cache.has(key)) return cache.get(key);
        const W = 150, H = 170;
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const g = cv.getContext('2d'), img = g.createImageData(W, H), d = img.data;
        const cx = W / 2;
        const palHot = ['#fff1b0', '#ffc152', '#ff8a2a', '#e0521c', '#9a2c12', '#5a2414', '#3a1d14'];
        const palCool = ['#c9c2b6', '#a69d90', '#857d72', '#6b645b', '#524c45', '#3d3833', '#2a2724'];
        const pal = (hot ? palHot : palCool).map(v13Rgb);
        const s = seed & 4095;
        for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
            const x = px + 0.5, y = py + 0.5;
            const n = v13Noise(px * 0.13, py * 0.13, s), n2 = v13Noise(px * 0.32, py * 0.32, s + 7);
            const lump = (n - 0.5) * 0.34 + (n2 - 0.5) * 0.14;
            // cap (a lumpy flattened dome), its rolled skirt, the stem, and the base surge
            const capE = ((x - cx) / 66) ** 2 + ((y - 40) / (y < 40 ? 34 : 22)) ** 2;
            const skirt = ((x - cx) / 50) ** 2 + ((y - 60) / 8) ** 2;
            const stemW = 10 + Math.max(0, (y - 120)) * 0.35 + (n - 0.5) * 5;
            const stem = y > 52 && y < 158 && Math.abs(x - cx + Math.sin(y * 0.07 + s) * 2) < stemW;
            const base = ((x - cx) / 70) ** 2 + ((y - 156) / 11) ** 2;
            let inside = 0, lit = 0;
            if (capE < 1 + lump) { inside = 1; lit = 0.7 - (y - 10) / 70 - (x - cx) / 160; }
            else if (skirt < 1 + lump * 1.4) { inside = 2; lit = 0.15 - (x - cx) / 150; }
            else if (stem) { inside = 3; lit = 0.35 - Math.abs(x - cx) / (stemW * 2.2) - (x - cx) / 90; }
            else if (base < 1 + lump * 1.6) { inside = 4; lit = 0.25 - (y - 150) / 30 - (x - cx) / 160; }
            if (!inside) continue;
            const dth = BAYER4[(py & 3) * 4 + (px & 3)];
            // the hot version glows in the cap's underside and the stem's core
            let heat = 0;
            if (hot) heat = inside === 3 ? 1 - Math.abs(x - cx) / stemW : (inside === 1 ? Math.max(0, (y - 30) / 30) * (1 - Math.abs(x - cx) / 66) : (inside === 2 ? 0.6 : 0.25));
            let v = 0.5 + 0.5 * lit + (n2 - 0.5) * 0.5;
            if (hot) v = v * 0.5 + heat * 0.7;
            let band = Math.round((1 - Math.max(0, Math.min(1, v))) * (pal.length - 1) + (dth - 0.5) * 1.1);
            band = Math.max(0, Math.min(pal.length - 1, band));
            const c = pal[band], o = (py * W + px) * 4;
            d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
        }
        g.putImageData(img, 0, 0);
        cache.set(key, cv);
        if (cache.size > 6) cache.delete(cache.keys().next().value);
        return cv;
    },

    renderAtomicBlasts(ctx) {
        const list = this.atomicBlasts;
        if (!list || !list.length) return;
        const prevSm = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        for (const bl of list) {
            if (!this.fxNearView(bl.x, bl.y, bl.R * 1.4)) continue;
            const t = bl.t, R = bl.R;
            // 1. flash (bright, short, never a full white-out)
            if (t < ATOMIC.flash) {
                const k = 1 - t / ATOMIC.flash;
                ctx.globalAlpha = 0.5 * k; ctx.fillStyle = '#fffbe6';
                ctx.beginPath(); ctx.arc(bl.x, bl.y, R * (0.35 + 0.65 * (1 - k)), 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 0.9 * k;
                const fs = Math.round(R * 0.22);
                ctx.drawImage(fxFlashSprite(fxSizeIdx(160), (bl.seed & 3)), bl.x - fs, bl.y - fs, fs * 2, fs * 2);
            }
            // 2. shock front: a ring of dust lumps riding the expanding radius
            if (t < ATOMIC.front + 1.2) {
                const fr = R * Math.min(1, t / ATOMIC.front);
                const k = t < ATOMIC.front ? 1 : 1 - (t - ATOMIC.front) / 1.2;
                const N = 48;
                for (let i = 0; i < N; i++) {
                    const a = (i / N) * Math.PI * 2 + (bl.seed % 7) * 0.1;
                    const px = bl.x + Math.cos(a) * fr, py = bl.y + Math.sin(a) * fr;
                    if (!this.fxNearView(px, py, 80)) continue;
                    const D = Math.round(26 + 34 * ((v13Hash(i, bl.seed) & 255) / 255));
                    ctx.globalAlpha = 0.75 * k;
                    ctx.drawImage(fxBlobSprite('dustConcrete', fxSizeIdx(D), i & 3), Math.round(px - D / 2), Math.round(py - D / 2), D, D);
                }
            }
            // 3. fireball at ground zero (lumpy, cooling)
            if (t < 9) {
                const grow = Math.min(1, t / 1.2), cool = Math.max(0, (t - 1.5) / 7.5);
                const fr = R * 0.2 * (0.4 + 0.6 * grow);
                for (let i = 0; i < 14; i++) {
                    const h = v13Hash(i, bl.seed, 5);
                    const a = (h & 1023) / 1023 * Math.PI * 2, dd = ((h >> 10) & 255) / 255 * fr * 0.7;
                    const D = Math.round(fr * (0.6 + ((h >> 18) & 63) / 63 * 0.6));
                    const pal = cool < 0.25 ? 'fireHot' : (cool < 0.6 ? 'fireBurn' : 'fireCool');
                    ctx.globalAlpha = Math.min(1, 1.4 - cool);
                    const s = Math.min(160, D);
                    ctx.drawImage(fxBlobSprite(pal, fxSizeIdx(s), i % 3), Math.round(bl.x + Math.cos(a) * dd - D / 2), Math.round(bl.y + Math.sin(a) * dd - D / 2 - grow * 20), D, D);
                }
            }
            // 4. mushroom cloud: rises and widens, glows then cools, finally thins away
            if (t > 0.8 && t < ATOMIC.cloudLife) {
                const rise = Math.min(1, (t - 0.8) / 12);
                const ease = 1 - (1 - rise) * (1 - rise);
                const scale = (R / 1600) * 6 * (0.45 + 0.55 * ease);
                const W = 150 * scale, H = 170 * scale;
                const fade = t > ATOMIC.cloudLife - 18 ? (ATOMIC.cloudLife - t) / 18 : 1;
                const baseA = Math.min(1, (t - 0.8) / 1.2) * fade * (t > 10 ? 0.62 : 0.85);
                const dx = bl.x - W / 2 + (t * FX.WIND * 0.6), dy = bl.y - H * (0.55 + 0.4 * ease);
                const hotA = Math.max(0, 1 - (t - 2) / 14);
                if (hotA < 1) { ctx.globalAlpha = baseA; ctx.drawImage(this.mushroomCanvas(bl.seed, false), Math.round(dx), Math.round(dy), Math.round(W), Math.round(H)); }
                if (hotA > 0) { ctx.globalAlpha = baseA * hotA; ctx.drawImage(this.mushroomCanvas(bl.seed, true), Math.round(dx), Math.round(dy), Math.round(W), Math.round(H)); }
            }
        }
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = prevSm;
    },

    // ------------------------------------------------------------------ radiation ------------------------------
    updateRadZones(dt) {
        const zones = this.radZones;
        if (!zones || !zones.length) return;
        for (let i = zones.length - 1; i >= 0; i--) { zones[i].t -= dt; if (zones[i].t <= 0) zones.splice(i, 1); }
        if (!zones.length) return;
        this._radT = (this._radT || 0) - dt;
        if (this._radT > 0) return;
        this._radT = RADIATION.check;
        const until = this.elapsedTime + RADIATION.linger;
        let n = 0;
        for (const z of zones) {
            this.forEachInRadius(z.x, z.y, z.r, (e) => {
                if (e.category !== 'zombie' || e._removed || !(e.hp > 0)) return;
                if (Math.hypot(e.x - z.x, e.y - z.y) > z.r) return;
                if (!(e.radUntil > this.elapsedTime)) n++;
                e.radUntil = until;   // refreshed — a single status, never stacked
            });
        }
        if (n > 0 && this.elapsedTime - (this._radMsgAt || -99) > 30) { this._radMsgAt = this.elapsedTime; this.showRadio(`☢ ${n} INFECTED ENHANCED BY RADIATION — FASTER, STRONGER, HARDER TO KILL.`); }
    },

    zombieIrradiated(z) { return z.radUntil > this.elapsedTime; },

    radZoneAt(x, y) {
        const zones = this.radZones;
        if (!zones) return null;
        for (const z of zones) if (Math.hypot(x - z.x, y - z.y) <= z.r) return z;
        return null;
    },

    renderRadZones(ctx) {
        const zones = this.radZones;
        if (!zones || !zones.length) return;
        const t = this.elapsedTime;
        for (const z of zones) {
            if (!this.fxNearView(z.x, z.y, z.r)) continue;
            const k = Math.min(1, z.t / 20);
            // faint tint + a dashed, slowly turning boundary (never an opaque overlay)
            ctx.globalAlpha = 0.05 * k; ctx.fillStyle = '#b6ff3a';
            ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.4 * k; ctx.strokeStyle = '#c8f04a'; ctx.lineWidth = 2;
            ctx.setLineDash([14, 10]); ctx.lineDashOffset = -t * 8;
            ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
            // drifting motes
            ctx.globalAlpha = 0.55 * k; ctx.fillStyle = '#d7ff6a';
            for (let i = 0; i < 70; i++) {
                const h = v13Hash(i, z.x | 0, z.y | 0);
                const a = (h & 1023) / 1023 * Math.PI * 2 + t * 0.02 * ((h >> 20) & 1 ? 1 : -1);
                const rr = Math.sqrt(((h >> 10) & 1023) / 1023) * z.r;
                const px = z.x + Math.cos(a) * rr, py = z.y + Math.sin(a) * rr - ((t * 6 + i * 13) % 30);
                if (((t * 2 + i) | 0) % 3 === 0) continue;
                ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
            }
            // warning label where the player looks: hovering the zone, or a selected unit inside it
            const m = this.mouseWorld;
            const hover = m && Math.hypot(m.x - z.x, m.y - z.y) <= z.r;
            let selIn = false;
            if (!hover) for (const id of this.selectedIds) { const e = this.getEntityById(id); if (e && Math.hypot(e.x - z.x, e.y - z.y) <= z.r) { selIn = true; break; } }
            if (hover || selIn) {
                const lx = hover ? m.x + 14 : z.x - 150, ly = hover ? m.y - 18 : z.y - z.r - 10;
                ctx.globalAlpha = 0.95; ctx.font = 'bold 14px VT323, monospace';
                const txt = `☢ RADIATION ZONE ${this.formatClock(z.t)} — INFECTED INSIDE ARE ENHANCED`;
                const w = ctx.measureText(txt).width;
                ctx.fillStyle = 'rgba(12, 16, 6, 0.85)'; ctx.fillRect(lx - 4, ly - 13, w + 8, 17);
                ctx.fillStyle = '#d7ff6a'; ctx.fillText(txt, lx, ly);
            }
        }
        ctx.globalAlpha = 1;
    },

    // ------------------------------------------------------------------ targeting previews ----------------------
    renderBomberTargeting(ctx) {
        const sel = this.selectedBombers ? this.selectedBombers() : [];
        // missions of the selected Bombers
        for (const b of sel) {
            const r = b.bombRun;
            if (!r) continue;
            const P = BOMB_PAYLOADS[r.payload];
            ctx.globalAlpha = 0.6;
            ctx.setLineDash([6, 6]); ctx.strokeStyle = '#ff7b72'; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(r.x, r.y); ctx.stroke(); ctx.setLineDash([]);
            if (P.key === 'carpet') this.drawCarpetRect(ctx, r.x, r.y, r.ang || 0, 'rgba(255, 166, 87, 0.8)', 'rgba(255, 166, 87, 0.08)', false);
            else this.drawBombMarker(ctx, r.x, r.y, P);
            ctx.globalAlpha = 1;
        }
        if (this.targetingMode !== 'bomb_loc' && this.targetingMode !== 'bomb_carpet') return;
        const units = this.bombTargetingUnits();
        if (!units.length) return;
        const P = this.bomberPayload(units[0]);
        const rotating = this.rotationActive() && this.rot.kind === 'carpet';
        const cx = rotating ? this.rot.anchor.x : this.mouseWorld.x, cy = rotating ? this.rot.anchor.y : this.mouseWorld.y;
        ctx.font = 'bold 13px VT323, monospace';
        if (this.targetingMode === 'bomb_carpet') {
            const a = this.carpetHeading(cx, cy);
            this.drawCarpetRect(ctx, cx, cy, a, rotating ? 'rgba(255, 240, 180, 0.95)' : 'rgba(255, 166, 87, 0.9)', 'rgba(255, 166, 87, 0.12)', true);
            if (rotating) { ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(255, 209, 102, 0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(this.mouseWorld.x, this.mouseWorld.y); ctx.stroke(); ctx.restore(); }
            const deg = Math.round((((a * 180 / Math.PI) % 360) + 360) % 360);
            const low = units.every(b => b.altM < P.altReq - 0.5);
            ctx.fillStyle = '#ffa657';
            ctx.fillText(`CARPET BOMBING ${this.formatGrid(cx, cy)} · RUN HEADING ${deg}° · 20 BOMBS`, cx - 130, cy - P.rect.len / 2 - 26);
            ctx.fillStyle = low ? '#ff7b72' : (rotating ? '#fff3c4' : 'rgba(255, 209, 102, 0.85)');
            ctx.fillText(low ? `⚠ NEEDS ${this.fmtAlt(P.altReq)} — RAISE ALTITUDE FIRST` : (rotating ? 'ROTATING — RELEASE R TO KEEP THIS DIRECTION, CLICK TO CONFIRM' : 'HOLD R + MOVE MOUSE: ROTATE · CLICK: CONFIRM · SHIFT: QUEUE · Q: CANCEL'), cx - 130, cy - P.rect.len / 2 - 12);
        } else {
            this.drawBombMarker(ctx, cx, cy, P);
            ctx.fillStyle = '#ff7b72';
            ctx.fillText(`${P.short} TARGET ${this.formatGrid(cx, cy)} — CLICK TO CONFIRM · SHIFT: QUEUE · Q: CANCEL`, cx + 14, cy - 14);
            if (P.confirm && units.some(b => b.altM < BOMBER_ALT.atomicSafe)) { ctx.fillStyle = '#ffd166'; ctx.fillText('⚠ WARNING: Atomic release below 10,000m may destroy the Bomber.', cx + 14, cy + 2); }
        }
    },

    drawBombMarker(ctx, x, y, P) {
        const R = P.key === 'atomic' ? P.splash : (P.key === 'napalm' ? NAPALM.radius : (P.splash || 80));
        ctx.save();
        ctx.strokeStyle = P.key === 'atomic' ? 'rgba(255, 209, 102, 0.9)' : 'rgba(255, 123, 114, 0.9)';
        ctx.fillStyle = P.key === 'atomic' ? 'rgba(255, 209, 102, 0.06)' : 'rgba(255, 123, 114, 0.08)';
        ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(x - 10, y); ctx.lineTo(x + 10, y); ctx.moveTo(x, y - 10); ctx.lineTo(x, y + 10); ctx.stroke();
        ctx.restore();
    },

    drawCarpetRect(ctx, x, y, a, stroke, fill, dots) {
        const P = BOMB_PAYLOADS.carpet, L = P.rect.len, W = P.rect.wid;
        ctx.save();
        ctx.translate(x, y); ctx.rotate(a);
        ctx.fillStyle = fill; ctx.fillRect(-L / 2, -W / 2, L, W);
        ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.setLineDash([8, 5]);
        ctx.strokeRect(-L / 2, -W / 2, L, W); ctx.setLineDash([]);
        // run direction: arrow along the axis, out past the far edge
        ctx.beginPath(); ctx.moveTo(-L / 2 - 60, 0); ctx.lineTo(L / 2 + 40, 0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(L / 2 + 40, 0); ctx.lineTo(L / 2 + 24, -9); ctx.lineTo(L / 2 + 24, 9); ctx.closePath(); ctx.fillStyle = stroke; ctx.fill();
        if (dots) {
            ctx.fillStyle = stroke;
            for (let row = 0; row < 4; row++) for (let col = 0; col < 5; col++) ctx.fillRect(-L / 2 + L * (row + 0.5) / 4 - 2, -W / 2 + W * (col + 0.5) / 5 - 2, 4, 4);
        }
        ctx.restore();
    }
});
