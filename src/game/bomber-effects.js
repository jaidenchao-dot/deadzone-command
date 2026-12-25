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
const RADIATION = { dur: 300, radiusMult: 1.0, linger: 45, check: 0.5, speed: 1.15, dmg: 1.25, fire: 0.88, taken: 0.85,
    // V14 fix: radiation sickness — the player's troops and vehicles inside a zone lose this share of their max HP per
    // second (infantry ~70 s from full health, vehicles shield their crews: ~200 s); aircraft aloft and structures are
    // not affected. Ticks every `check` s, once per entity whatever the number of overlapping zones. Radio warning at
    // most every `warnEvery` s (sooner when a new unit walks in).
    unitFrac: 0.014, vehicleFrac: 0.005, warnEvery: 15, markFor: 1.2 };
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
                if (this._bioCells) this.biomassBurn(z.x, z.y, z.r);   // Story (biomass): napalm burns the creep away
                this.forEachInRadius(z.x, z.y, z.r + MAX_ENTITY_RADIUS, (e) => {
                    if (hit.has(e.id) || e._removed || typeof e.hp !== 'number' || e.hp <= 0 || e.isAir) return;
                    if (!this.inNapalm(z, e.x, e.y)) return;
                    const key = e.category === 'zombie' ? 'zombie' : (e.category === 'merc' || e.category === 'mercstruct' ? 'merc'
                        : (e.faction === 'survivor' ? 'survivor' : (e.category === 'unit' ? 'unit' : (e.category === 'vehicle' || e.category === 'droid' ? 'vehicle' : (e.category === 'building' || e.category === 'hive' || e.category === 'fort' ? 'building' : null)))));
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
                // (V14 fix: once the front has reached its full radius the rest of the list is worked off too — a building
                // whose near edge lies just past the radius used to stay queued for ever, so the blast never finished,
                // was never removed and kept scanning 1,600 px every frame)
                while (w.i < w.list.length && (w.list[w.i].d < fr || bl.t >= ATOMIC.front) && n < ATOMIC.buildsPerFrame) {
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

    // V14 fix: the atomic detonation art (flash, thermal pulse, shock front, base surge and the animated pixel-art
    // mushroom cloud) lives in atomic-art.js — renderAtomicBlasts / the old static mushroomCanvas sprite were replaced

    // ------------------------------------------------------------------ radiation ------------------------------
    updateRadZones(dt) {
        const zones = this.radZones;
        if (!zones || !zones.length) return;
        for (let i = zones.length - 1; i >= 0; i--) { zones[i].t -= dt; if (zones[i].t <= 0) zones.splice(i, 1); }
        if (!zones.length) return;
        this._radT = (this._radT || 0) - dt;
        if (this._radT > 0) return;
        this._radT = RADIATION.check;
        const now = this.elapsedTime;
        let n = 0;
        const sick = new Map();   // V14 fix: player troops / vehicles exposed this tick (id -> { e, z }), once each
        for (const z of zones) {
            // V14 fix: the status never outlasts the zone — when the 5 minutes are up the infected lose it too
            const until = now + Math.min(RADIATION.linger, Math.max(0, z.t));
            this.forEachInRadius(z.x, z.y, z.r + MAX_ENTITY_RADIUS, (e) => {
                if (e._removed || !(e.hp > 0)) return;
                if (Math.hypot(e.x - z.x, e.y - z.y) > z.r) return;
                if (e.category === 'zombie') {
                    if (!(e.radUntil > now)) n++;
                    e.radUntil = Math.max(e.radUntil > now ? e.radUntil : 0, until);   // refreshed — a single status, never stacked
                } else if (this.radiationVictim(e) && !sick.has(e.id)) sick.set(e.id, { e, z });
            });
        }
        if (n > 0 && now - (this._radMsgAt || -99) > 30) { this._radMsgAt = now; this.showRadio(`☢ ${n} INFECTED ENHANCED BY RADIATION — FASTER, STRONGER, HARDER TO KILL.`); }
        // V14 fix: radiation sickness — slow, visible damage (health bars drop, ☢ marker, card status, radio warning)
        if (!sick.size) return;
        let fresh = 0, first = null, lost = 0;
        for (const { e, z } of sick.values()) {
            if (!(e.radHitAt > now - RADIATION.check * 3)) fresh++;   // newly exposed (not hit in the last ticks)
            if (!first) first = z;
            e.radHitAt = now;
            this.damageEntity(e, this.radiationDps(e) * RADIATION.check, 'radiation');
            if (e._removed || !(e.hp > 0)) lost++;
        }
        const since = now - (this._radSickMsgAt || -99);
        if (lost > 0 || since > RADIATION.warnEvery || (fresh > 0 && since > 4)) {
            this._radSickMsgAt = now;
            sfx.playRadioAck('alert');
            const left = sick.size - lost;
            this.showRadio(lost > 0
                ? `☢ ${lost} UNIT${lost === 1 ? '' : 'S'} LOST TO RADIATION SICKNESS${left > 0 ? ` — ${left} MORE STILL INSIDE THE ZONE` : ''} (GRID ${this.formatGrid(first.x, first.y)}, ${this.formatClock(first.t)} LEFT).`
                : `☢ RADIATION: ${sick.size} UNIT${sick.size === 1 ? ' IS' : 'S ARE'} TAKING DAMAGE INSIDE THE ZONE AT GRID ${this.formatGrid(first.x, first.y)} — MOVE THEM OUT (${this.formatClock(first.t)} LEFT).`);
        }
    },

    // V14 fix: who suffers from radiation — the player's troops and ground vehicles (landed aircraft too); never aircraft
    // aloft, structures, train cars, passengers sheltered aboard (they are not in the world) or anything else
    // Fabrication update: hazmat-suited troops and vehicles / aircraft with Rad Protection Equipment installed are immune
    // (radImmune in fabrication.js) — this is the ONE check both the atomic zones and the New Jersey Sector use
    radiationVictim(e) {
        if (!e || e.faction !== 'player' || !(e.hp > 0) || e._removed) return false;
        if (this.radImmune(e)) return false;
        if (e.category === 'unit') return true;
        if (e.category === 'vehicle') return !(e.isAir && !e.landed);
        return false;
    },
    radiationDps(e) {
        if (e && !this.radZoneAt(e.x, e.y) && this.inNjSector(e.x, e.y)) return this.njRadDps(e);   // V14 (New Jersey Sector): the island's own, much slower profile
        return (e.maxHp || e.hp || 100) * (e.category === 'vehicle' ? RADIATION.vehicleFrac : RADIATION.unitFrac);
    },
    // currently taking radiation damage (for the ☢ marker / the card)
    radiationSick(e) { return !!e && e.radHitAt > this.elapsedTime - RADIATION.markFor && (!!this.radZoneAt(e.x, e.y) || this.inNjSector(e.x, e.y)); },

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
        }
        ctx.globalAlpha = 1;
    },

    // V14 fix: boundary markers and the zone label, drawn ABOVE the city (called with the unit markers) so a building
    // never hides where the radiation is
    renderRadZoneOverlay(ctx) {
        const zones = this.radZones;
        if (!zones || !zones.length) return;
        const t = this.elapsedTime;
        for (const z of zones) {
            if (!this.fxNearView(z.x, z.y, z.r)) continue;
            const k = Math.min(1, z.t / 20);
            // V14 fix: hazard markers on the boundary (yellow / black chevrons every ~240 px, always visible)
            const nMark = Math.max(8, Math.round(z.r * Math.PI * 2 / 240));
            const blink = 0.7 + 0.3 * Math.sin(t * 4);
            for (let i = 0; i < nMark; i++) {
                const a = (i / nMark) * Math.PI * 2;
                const px = z.x + Math.cos(a) * z.r, py = z.y + Math.sin(a) * z.r;
                if (!this.fxNearView(px, py, 30)) continue;
                ctx.globalAlpha = 0.9 * k * blink;
                this.drawRadTrefoil(ctx, Math.round(px), Math.round(py), 2);
            }
            // V14 fix: the warning label is ALWAYS shown (top of the zone, and next to the cursor while hovering it) until
            // the zone is gone — the player always knows where the radiation is and how long it lasts
            const m = this.mouseWorld;
            const hover = m && Math.hypot(m.x - z.x, m.y - z.y) <= z.r;
            const z0 = this.cam.zoom || 1;
            ctx.font = `bold ${Math.round(Math.max(14, 15 / z0))}px VT323, monospace`;
            const txt = `☢ RADIATION ZONE — ${this.formatClock(z.t)} LEFT — LETHAL TO TROOPS · INFECTED INSIDE ARE ENHANCED`;
            const w = ctx.measureText(txt).width, fh = Math.round(Math.max(14, 15 / z0));
            const spots = [{ x: z.x - w / 2, y: z.y - z.r - 12 / z0 }];
            if (hover) spots.push({ x: m.x + 14 / z0, y: m.y - 18 / z0 });
            for (const s of spots) {
                if (!this.fxNearView(s.x + w / 2, s.y, w)) continue;
                ctx.globalAlpha = 0.95 * Math.max(0.5, k);
                ctx.fillStyle = 'rgba(12, 16, 6, 0.88)'; ctx.fillRect(s.x - 5, s.y - fh + 2, w + 10, fh + 4);
                ctx.strokeStyle = '#c8f04a'; ctx.lineWidth = 1; ctx.strokeRect(s.x - 5, s.y - fh + 2, w + 10, fh + 4);
                ctx.fillStyle = '#d7ff6a'; ctx.fillText(txt, s.x, s.y);
            }
        }
        ctx.globalAlpha = 1;
    },

    // V14 fix: a small pixel-art radiation trefoil (yellow disc, black blades) — zone boundary and sick-unit markers
    drawRadTrefoil(ctx, x, y, s) {
        const P = [
            '..YYYYY..', '.YYKYKYY.', 'YYKKYKKYY', 'YKKKYKKKY', 'YYYYKYYYY', 'YYYKKKYYY', 'YYKKKKKYY', '.YYKKKYY.', '..YYYYY..'
        ];
        const ox = x - Math.floor(9 * s / 2), oy = y - Math.floor(9 * s / 2);
        ctx.fillStyle = '#0d1117'; ctx.fillRect(ox - s, oy - s, 11 * s, 11 * s);
        for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
            const ch = P[r][c];
            if (ch === '.') continue;
            ctx.fillStyle = ch === 'Y' ? '#ffd23c' : '#151515';
            ctx.fillRect(ox + c * s, oy + r * s, s, s);
        }
    },

    // V14 fix: radiation sickness markers above the player's units that are losing health to it (blinking trefoil +
    // a faint green glow); the health bar itself is drawn by the entity renderer (it shows whenever hp < maxHp)
    renderRadiationMarks(ctx) {
        if ((!this.radZones || !this.radZones.length) && !(this._njExposed > 0)) return;   // V14 (New Jersey Sector): + the island's exposed troops
        this.renderRadZoneOverlay(ctx);
        const now = this.elapsedTime;
        for (const e of this.entities) {
            if (e.faction !== 'player' || !(e.radHitAt > now - RADIATION.markFor) || !this.fxNearView(e.x, e.y, 40)) continue;
            const r = (e.radius || 10);
            const pulse = 0.5 + 0.5 * Math.sin(now * 6 + e.id);
            ctx.globalAlpha = 0.18 + 0.14 * pulse; ctx.fillStyle = '#b6ff3a';
            ctx.beginPath(); ctx.arc(e.x, e.y, r + 5, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.6 + 0.4 * pulse;
            this.drawRadTrefoil(ctx, Math.round(e.x + r + 4), Math.round(e.y - r - 14), 1);
        }
        ctx.globalAlpha = 1;
    },

    // V14 fix: minimap / Tactical Map marker of every radiation zone (pulsing ring) — shown until the zone expires
    drawRadZoneMarkers(ctx, w2s, scale) {
        const zones = this.radZones;
        if (!zones || !zones.length) return;
        const pulse = 0.55 + 0.45 * Math.sin(this.elapsedTime * 4);
        for (const z of zones) {
            const p = w2s(z.x, z.y), R = Math.max(3, z.r * scale);
            ctx.save();
            ctx.globalAlpha = 0.18; ctx.fillStyle = '#b6ff3a';
            ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.55 + 0.4 * pulse; ctx.strokeStyle = '#d7ff6a'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 2]);
            ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
        }
    },

    // V14 fix: the HUD's radiation warning (top centre) — one line per active zone with its grid and remaining time;
    // a click centres the camera on the zone. Signature-gated (only touches the DOM when a second ticks over).
    refreshRadWarning() {
        const el = this._radWarnEl || (this._radWarnEl = document.getElementById('rad-warn'));
        if (!el) return;
        const zones = (this.radZones || []).filter(z => z.t > 0);
        const njN = this.running && this.njLayout() ? (this._njExposed || 0) : 0;   // V14 (New Jersey Sector): troops on the radioactive island
        const sig = zones.map(z => `${z.x | 0},${z.y | 0},${Math.ceil(z.t)}`).join(';') + '|' + njN + (this.running ? '' : 'x');
        if (sig === this._radWarnSig) return;
        this._radWarnSig = sig;
        if (!this.running || (!zones.length && !njN)) { el.classList.add('off'); el.textContent = ''; return; }
        el.classList.remove('off');
        el.textContent = '';
        if (njN) {
            const b = document.createElement('div');
            b.className = 'rad-line';
            b.textContent = `☢ RADIOACTIVE TERRITORY · NEW JERSEY SECTOR · ${njN} UNIT${njN === 1 ? '' : 'S'} EXPOSED`;
            b.title = 'Troops and vehicles on the island slowly lose health. Click to view.';
            b.addEventListener('click', () => { const e = this.getEntityById(this._njFirst); if (e && this.panCameraToWorld) this.panCameraToWorld(e.x, e.y); });
            el.appendChild(b);
        }
        zones.slice(0, 3).forEach((z, i) => {
            const b = document.createElement('div');
            b.className = 'rad-line';
            b.textContent = `☢ RADIATION ZONE · GRID ${this.formatGrid(z.x, z.y)} · ${this.formatClock(z.t)} LEFT`;
            b.title = 'Lethal to troops inside, enhances the infected. Click to view.';
            b.addEventListener('click', () => { if (this.panCameraToWorld) this.panCameraToWorld(z.x, z.y); });
            el.appendChild(b);
        });
        if (zones.length > 3) { const b = document.createElement('div'); b.className = 'rad-line'; b.textContent = `+${zones.length - 3} MORE`; el.appendChild(b); }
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
            if (P.rect) this.drawCarpetRect(ctx, r.x, r.y, r.ang || 0, P.key === 'mines' ? 'rgba(126, 231, 135, 0.8)' : 'rgba(255, 166, 87, 0.8)', P.key === 'mines' ? 'rgba(126, 231, 135, 0.08)' : 'rgba(255, 166, 87, 0.08)', false, P);   // V15: + mines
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
            const mn = P.key === 'mines';   // V15: the Mine Layer draws the same rectangle in green
            this.drawCarpetRect(ctx, cx, cy, a, rotating ? 'rgba(255, 240, 180, 0.95)' : (mn ? 'rgba(126, 231, 135, 0.9)' : 'rgba(255, 166, 87, 0.9)'), mn ? 'rgba(126, 231, 135, 0.12)' : 'rgba(255, 166, 87, 0.12)', true, P);
            if (rotating) { ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(255, 209, 102, 0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(this.mouseWorld.x, this.mouseWorld.y); ctx.stroke(); ctx.restore(); }
            const deg = Math.round((((a * 180 / Math.PI) % 360) + 360) % 360);
            const low = !!P.altReq && units.every(b => b.altM < P.altReq - 0.5);
            ctx.fillStyle = P.color || '#ffa657';
            ctx.fillText(`${P.rectName || 'CARPET BOMBING'} ${this.formatGrid(cx, cy)} · RUN HEADING ${deg}° · ${P.perAttack} ${P.unit || 'BOMBS'}`, cx - 130, cy - P.rect.len / 2 - 26);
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

    drawCarpetRect(ctx, x, y, a, stroke, fill, dots, PL = null) {
        const P = PL && PL.rect ? PL : BOMB_PAYLOADS.carpet, L = P.rect.len, W = P.rect.wid;   // V15: the payload's own rectangle (carpet / mines)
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
