'use strict';
// ============================================================================
// Graphics overhaul (owner request: "more immersive environment — weather and more particles"; still V15, code tagged
// `// Graphics overhaul`): weather, day / night, lighting, cloud shadows, drop shadows and ambient life.
// ----------------------------------------------------------------------------
// EVERYTHING HERE IS RENDER-ONLY: no unit stat, vision, range, order or random number of the simulation is touched,
// nothing but the opening sky `this.sky` { kind, tod } is written into saves (all other state lives in the transient `this._atm`), and the game RNG (Math.random) is never
// drawn from (own seeded stream `atmRnd`). Gameplay fog (the Foggy Weather random event) stays in random-events.js.
//   • Weather follows a deterministic schedule from the game clock (`elapsedTime`): segments of WEATHER.segment s, the
//     kind picked by a hash of the segment index + the world (HQ tile), WEATHER.blend s cross-fades. A new game opens
//     with rain (START_SKY); a loaded save shows exactly the weather of its moment. Kinds: clear, overcast, rain, storm (rain +
//     lightning + thunder), snow (ground slowly whitens), ash (falling ash & embers over the ruined city).
//   • Day / night: DAYNIGHT.day s per day (a game starts at midnight, START_SKY). Night / storms darken the battlefield through a
//     quarter-resolution LIGHT MAP: the player's soldiers carry lights, vehicles have headlights, player structures have
//     floodlights, and muzzle flashes, fire, explosions, napalm, burning infected and hives light the dark.
//   • Drop shadows for every entity (renderEntityShadows) — the sun's direction and length follow the time of day.
//   • Cloud shadows drifting with the wind, rain splashes, crows crossing the city, a soft vignette.
// Settings: WEATHER EFFECTS (`settings.weather`), DAY / NIGHT CYCLE (`settings.dayNight`), REDUCED EFFECTS (`settings.lowFx`:
// no infantry / infected shadows, half the weather particles, no light map — for slow machines).
// Test / cheat hooks: `setWeather(kind, instant)`, `setTimeOfDay(f)` (0 = midnight, 0.5 = noon), `atmosphere()`.
// ============================================================================
const WEATHER = {
    segment: 210,          // s of game time per weather segment
    blend: 24,             // s cross-fade between segments
    kinds: ['clear', 'overcast', 'rain', 'storm', 'snow', 'ash'],
    weights: [34, 20, 18, 9, 10, 9],
    // per kind: rain / snow / ash amount, cloud cover, extra darkness, wetness, wind (px/s on screen)
    def: {
        clear:    { rain: 0,   snow: 0,   ash: 0,   cloud: 0.18, dark: 0,    wet: 0,    wind: 14 },
        overcast: { rain: 0,   snow: 0,   ash: 0,   cloud: 0.62, dark: 0.10, wet: 0,    wind: 30 },
        rain:     { rain: 0.6, snow: 0,   ash: 0,   cloud: 0.75, dark: 0.14, wet: 0.7,  wind: 60 },
        storm:    { rain: 1,   snow: 0,   ash: 0,   cloud: 0.95, dark: 0.26, wet: 1,    wind: 120 },
        snow:     { rain: 0,   snow: 0.8, ash: 0,   cloud: 0.7,  dark: 0.08, wet: 0,    wind: 26 },
        ash:      { rain: 0,   snow: 0,   ash: 0.8, cloud: 0.45, dark: 0.12, wet: 0,    wind: 40 }
    },
    maxRain: 420, maxSnow: 300, maxAsh: 220, splashes: 90
};
const DAYNIGHT = {
    day: 960,              // s of game time per full day
    start: 0.30,           // time of day at elapsedTime 0 (07:12) in games without a `sky` record (older saves)
    nightDark: 0.50,       // max darkness (alpha of the night layer)
    nightCol: [8, 12, 30], duskCol: [40, 18, 30]
};
// owner request (V15): "for each scenario, start the game at midnight with rainy weather" — copied into `game.sky` (saved)
// by startNewGame; a save from before it has no `sky` and keeps the clear morning its clock was counted from
const START_SKY = { kind: 'rain', tod: 0 };
const ATM_LIGHT = { scale: 2, max: 160, unit: 64, vehicle: 96, head: 150, bldBase: 42, bldPer: 30, flash: 70, fire: 1.8 };

defineGameMethods({
    // ---------------------------------------------------------------- state
    atmState() {
        if (!this._atm) this._atm = { seed: 7, rs: 1234567, last: 0, parts: [], splashes: [], birds: null, birdAt: 0, bolt: null, boltAt: 0,
            camX: null, camY: null, light: null, lctx: null, vig: null, vigKey: '', cloudTex: null, frame: -1, cur: null, force: null, todOff: 0, snowCover: 0 };
        return this._atm;
    },
    atmRnd() { const a = this.atmState(); a.rs = (a.rs * 1664525 + 1013904223) >>> 0; return a.rs / 4294967296; },
    atmHash(n) { let h = (n * 374761393 + this.atmWorldSeed() * 668265263) >>> 0; h = ((h ^ (h >>> 13)) * 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; },
    atmWorldSeed() { const hq = this.getHqEntity && this.getHqEntity(); return hq ? (Math.floor(hq.x / 32) * 31 + Math.floor(hq.y / 32)) : 7; },
    weatherOn() { return !this.settings || this.settings.weather !== false; },
    dayNightOn() { return !this.settings || this.settings.dayNight !== false; },
    lowFx() { return !!(this.settings && this.settings.lowFx); },

    weatherKindAt(seg) {
        if (seg <= 0) return this.sky && WEATHER.def[this.sky.kind] ? this.sky.kind : 'clear';   // the weather the game opened with
        let r = this.atmHash(seg + 101) * WEATHER.weights.reduce((a, b) => a + b, 0);
        for (let i = 0; i < WEATHER.kinds.length; i++) { r -= WEATHER.weights[i]; if (r < 0) return WEATHER.kinds[i]; }
        return 'clear';
    },
    dayStart() { return this.sky && typeof this.sky.tod === 'number' ? this.sky.tod : DAYNIGHT.start; },
    setWeather(kind, instant = true) {
        const a = this.atmState();
        a.force = WEATHER.def[kind] ? { kind, at: this.elapsedTime || 0, instant } : null;
        a.frame = -1;
    },
    setTimeOfDay(f) {
        const a = this.atmState();
        const base = ((this.elapsedTime || 0) / DAYNIGHT.day + this.dayStart()) % 1;
        a.todOff = ((f - base) % 1 + 1) % 1;
        a.frame = -1;
    },
    timeOfDay() { const a = this.atmState(); return (((this.elapsedTime || 0) / DAYNIGHT.day + this.dayStart() + a.todOff) % 1 + 1) % 1; },
    resetTimeOfDay() { const a = this.atmState(); a.todOff = 0; a.todPick = null; a.frame = -1; },

    // owner request (contracts fixes) — Cheat Menu: "I want to be able to test all the available weather." One row with
    // a WEATHER dropdown (AUTO = the schedule again, every kind of WEATHER.kinds, and the three strengths of the Foggy
    // Weather random event — the only weather with gameplay rules) and a TIME OF DAY dropdown. Applied on change; render
    // only, nothing saved (a loaded game shows the schedule again).
    buildWeatherCheatRow(rows) {
        const row = document.createElement('div');
        row.className = 'cheat-row cheat-weather';
        row.innerHTML = '<div><span class="set-label">🌦 WEATHER</span><span class="set-help">Show any weather now (AUTO = back to the schedule). FOG starts the Foggy Weather event (−50 / −60 / −70 % sight & range). Needs Settings → WEATHER EFFECTS for the sky.</span></div>';
        const wrap = document.createElement('div'); wrap.className = 'cheat-ev-btns';
        const mkSel = (id, opts, title, fn) => {
            const sel = document.createElement('select');
            sel.id = id; sel.className = 'cheat-ev-select'; sel.title = title;
            for (const [v, label] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = label; sel.appendChild(o); }
            sel.addEventListener('change', () => { if (this.running) fn(sel.value); this.refreshWeatherCheatRow(); });
            wrap.appendChild(sel);
            return sel;
        };
        const wOpts = [['auto', 'AUTO (SCHEDULE)']].concat(WEATHER.kinds.map(k => [k, k.toUpperCase()]),
            (typeof FOG_WEATHER !== 'undefined' ? FOG_WEATHER.tiers : []).map((t, i) => ['fog' + i, t.name + ' (EVENT IV)']));
        mkSel('cheat-weather-select', wOpts, 'Weather', (v) => this.cheatSetWeather(v));
        mkSel('cheat-tod-select', [['auto', 'TIME: AUTO'], ['0.17', 'DAWN'], ['0.3', 'MORNING'], ['0.5', 'NOON'], ['0.83', 'DUSK'], ['0', 'MIDNIGHT']], 'Time of day', (v) => this.cheatSetTimeOfDay(v));
        row.appendChild(wrap);
        rows.appendChild(row);
    },
    cheatSetWeather(v) {
        const R = this.randomEvents, fogOn = !!(R && R.active && R.active.key === 'fog');
        if (/^fog\d$/.test(v)) {
            const tier = +v.slice(3);
            if (R && R.active) this.forceEndRandomEvent();   // one event at a time: the running one makes room
            this._cheatFogTier = tier;
            this.startRandomEvent('fog', true);
            this._cheatFogTier = undefined;
        } else {
            if (fogOn) this.forceEndRandomEvent();
            this.setWeather(v === 'auto' ? null : v, true);
        }
        if (!this.weatherOn()) this.showRadio('🌦 WEATHER EFFECTS ARE OFF IN SETTINGS — THE SKY STAYS CLEAR (FOG STILL APPLIES ITS RULES).');
        else this.showRadio(`🌦 WEATHER (CHEAT): ${v === 'auto' ? 'BACK TO THE SCHEDULE' : (/^fog/.test(v) ? FOG_WEATHER.tiers[+v.slice(3)].name : v.toUpperCase())}.`);
    },
    cheatSetTimeOfDay(v) {
        if (v === 'auto') this.resetTimeOfDay();
        else { this.setTimeOfDay(+v); this.atmState().todPick = v; }
        if (!this.dayNightOn()) this.showRadio('🌙 DAY / NIGHT CYCLE IS OFF IN SETTINGS — IT STAYS DAYLIGHT.');
    },
    // the dropdowns show what is in force (the cheat menu opening, an event ending …)
    refreshWeatherCheatRow() {
        const ws = document.getElementById('cheat-weather-select'), ts = document.getElementById('cheat-tod-select');
        if (!ws || !ts) return;
        const a = this.atmState(), R = this.randomEvents;
        const fog = R && R.active && R.active.key === 'fog' ? 'fog' + (R.active.data.tier || 0) : null;
        ws.value = fog || (a.force ? a.force.kind : 'auto');
        ts.value = a.todOff && a.todPick ? a.todPick : 'auto';
    },

    // owner request: "somewhere in the top left section, the player can see the current weather and time" — the strip under
    // the minimap: weather icon + name (the Foggy Weather event counts as weather) and the clock (24 h = DAYNIGHT.day s of
    // game time, shown in 5-minute steps) with DAWN / DAY / DUSK / NIGHT. Hover = the meaning in words.
    envInfo() {
        const A = this.atmosphere(), R = this.randomEvents, ev = R && R.active;
        const fog = ev && ev.key === 'fog' ? (ev.data.name || 'FOG') : null;
        const clock = this.dayNightOn(), tod = clock ? this.timeOfDay() : 0.5, m = Math.floor(tod * 288) * 5;
        const phase = tod >= 0.88 || tod < 0.12 ? 'NIGHT' : (tod >= 0.78 ? 'DUSK' : (tod < 0.22 ? 'DAWN' : 'DAY'));
        const kind = fog ? 'fog' : A.kind;
        return {
            icon: kind === 'clear' && clock && phase === 'NIGHT' ? 'wx_night' : 'wx_' + kind, weather: fog || A.kind.toUpperCase(),
            time: clock ? String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') : '', phase: clock ? phase : '', fog: !!fog, red: fog ? ev.data.red : 0
        };
    },
    refreshEnvHud() {
        const el = document.getElementById('env-hud');
        if (!el) return;
        const I = this.envInfo(), sig = [I.icon, I.weather, I.time, I.phase].join('|');
        if (el.dataset.sig === sig) return;
        el.dataset.sig = sig;
        el.innerHTML = '';
        const img = document.createElement('img'); img.src = uiIconURL(I.icon); img.alt = '';
        const w = document.createElement('span'); w.className = 'env-w' + (I.fog ? ' fog' : ''); w.textContent = I.weather;
        el.append(img, w);
        if (I.time) {
            const t = document.createElement('span'); t.className = 'env-t'; t.textContent = I.time;
            const p = document.createElement('span'); p.className = 'env-p ' + I.phase.toLowerCase(); p.textContent = I.phase;
            el.append(t, p);
        }
        el.title = `Weather: ${I.weather}${I.fog ? ` — your troops and defences see and shoot ${Math.round(I.red * 100)}% less far` : ' (no effect on combat)'}${I.time ? ` · Time of day: ${I.time}, ${I.phase.toLowerCase()} (a full day lasts ${Math.round(DAYNIGHT.day / 60)} minutes)` : ''}`;
    },

    // The current atmosphere (computed once per render frame): weather mix, darkness, tint, sun / shadow vector
    atmosphere() {
        const a = this.atmState();
        if (a.frame === this._rFrame && a.cur) return a.cur;
        const t = this.elapsedTime || 0;
        const W = {};
        for (const k of ['rain', 'snow', 'ash', 'cloud', 'dark', 'wet', 'wind']) W[k] = 0;
        let kind = 'clear';
        if (!this.weatherOn()) { Object.assign(W, WEATHER.def.clear); W.cloud = 0.12; }
        else if (a.force) { Object.assign(W, WEATHER.def[a.force.kind]); kind = a.force.kind; }
        else {
            const seg = Math.floor(t / WEATHER.segment), into = t - seg * WEATHER.segment;
            const cur = WEATHER.def[this.weatherKindAt(seg)], prev = WEATHER.def[this.weatherKindAt(seg - 1)];
            const k = Math.min(1, into / WEATHER.blend), s = k * k * (3 - 2 * k);
            for (const key of Object.keys(W)) W[key] = prev[key] + (cur[key] - prev[key]) * s;
            kind = this.weatherKindAt(seg);
        }
        // time of day
        let tod = 0.5, night = 0, dusk = 0;
        if (this.dayNightOn()) {
            tod = this.timeOfDay();
            // night 0.88 → 0.12, twilight ramps 0.78–0.88 (dusk) and 0.12–0.22 (dawn)
            if (tod >= 0.88 || tod < 0.12) night = 1;
            else if (tod >= 0.78) { night = (tod - 0.78) / 0.1; dusk = Math.sin(night * Math.PI); }
            else if (tod < 0.22) { night = 1 - (tod - 0.12) / 0.1; dusk = Math.sin(night * Math.PI) * 0.7; }
            night = night * night * (3 - 2 * night);
        }
        const dark = Math.min(0.62, night * DAYNIGHT.nightDark + W.dark * (1 - night * 0.5));
        // sun: east at dawn → south at noon → west at dusk; shadows fall away from it, longer when it is low
        const sunA = (tod - 0.5) * Math.PI * 1.6;   // 0 at noon
        const len = 6 + Math.min(1, Math.abs(tod - 0.5) * 3) * 8;
        const shadowA = (1 - night) * (1 - Math.min(0.75, W.cloud * 0.8)) ;
        a.cur = { kind, W, tod, night, dusk, dark, sun: { dx: Math.cos(Math.PI * 0.25 - sunA) * len * 0.9, dy: 2 + Math.abs(Math.sin(Math.PI * 0.25 - sunA)) * len * 0.55, a: Math.max(0.25, shadowA) } };
        a.frame = this._rFrame;
        return a.cur;
    },

    // ---------------------------------------------------------------- drop shadows (below every entity)
    renderEntityShadows(ctx, list, z) {
        const A = this.atmosphere();
        const sdx = A.sun.dx, sdy = A.sun.dy, sa = A.sun.a;
        if (sa <= 0.02) return;
        const blobs = !this.lowFx() && z >= 0.45;
        ctx.save();
        ctx.globalAlpha = POLISH.shadowAlpha * sa * 1.4;
        let base = null;
        for (const e of list) {
            const cat = e.category;
            if (e.railFlat || cat === 'traincar' || cat === 'item' || cat === 'depot' || cat === 'resdrop' || cat === 'fort') continue;
            if (cat === 'unit' || cat === 'droid' || cat === 'merc' || cat === 'survivor' || cat === 'zombie') {
                if (!blobs || e.onWall || e.roof || e.roofClimb || e.climb || e.topWall || e.dig || e.hoistTimer > 0 || e.rappelTimer > 0 || e._pileLift) continue;
                const r = cat === 'zombie' ? (e.radius || 8) + 2 : (e.havoc ? 12 : 8.5);
                const s = blobShadow(r);
                ctx.drawImage(s, e.x + sdx * 0.45 - s.width / 2, e.y + sdy * 0.45 - s.height / 2);
                continue;
            }
            if (cat === 'vehicle' || e.vtype) {
                if (e.canFly && (e.altitude === undefined ? 1 : e.altitude) > 0.02) continue;   // aircraft aloft draw their own
                const spr = e.vtype ? SpriteBank['veh_' + e.vtype] : (e.type === 'mortar' ? (this.mortarSprite && this.mortarSprite(e)) : SpriteBank['veh_' + e.type]);
                if (!spr) continue;
                const sh = spriteShadow(spr);
                if (!base) base = ctx.getTransform();   // one setTransform per hull instead of save / translate / rotate / restore
                const co = Math.cos(e.angle || 0), si = Math.sin(e.angle || 0), tx = e.x + sdx * 0.8, ty = e.y + sdy * 0.8;
                ctx.setTransform(base.a * co + base.c * si, base.b * co + base.d * si, -base.a * si + base.c * co, -base.b * si + base.d * co,
                    base.a * tx + base.c * ty + base.e, base.b * tx + base.d * ty + base.f);
                ctx.drawImage(sh, -sh.width / 2, -sh.height / 2);
                ctx.setTransform(base);
                continue;
            }
            if (cat === 'hive') { const s = blobShadow((e.radius || 30) * 0.9); ctx.drawImage(s, e.x + sdx - s.width / 2, e.y + sdy - s.height / 2); continue; }
            if (cat === 'building' || cat === 'mercstruct' || cat === 'shelter') {
                if (e.type === 'wall' || e.type === 'mwall' || (e.type === 'gate' && !e.railGate) || e.ruined && e.type === 'wall') {
                    // a low wall: a short, hard strip along its footprint
                    ctx.fillStyle = '#05070b';
                    ctx.fillRect(e.x - 16 + sdx * 0.35, e.y - 16 + sdy * 0.35 + 2, 32, 32);
                    continue;
                }
                const key = cat === 'mercstruct' ? 'mstruct_' + e.type : (cat === 'shelter' ? 'shelter_locked' : ((e.type === 'turret' && e.spec && 'bld_turret_' + e.spec) || 'bld_' + e.type));
                const spr = SpriteBank[key];
                const tall = e.type === 'watchtower' ? 2.6 : (e.type === 'silo' || e.type === 'armycmd' || e.type === 'hq' ? 1.9 : 1.5);
                if (e.type === 'turret' && e.mountedOn) continue;   // has its own lift shadow
                if (spr && (cat !== 'building' || !e.fw)) {
                    const sh = spriteShadow(spr);
                    const w = cat === 'building' ? (e.size || 1) * TILE_SIZE : spr.width, h = cat === 'building' ? w : spr.height;
                    const k = w / spr.width;
                    ctx.drawImage(sh, e.x - w / 2 - k + sdx * tall, e.y - h / 2 - k + sdy * tall + (e.type === 'watchtower' ? -8 : 0), sh.width * k, sh.height * k);
                } else {
                    const ext = this.bldHalfExt ? this.bldHalfExt(e) : { hx: 16, hy: 16 };
                    ctx.fillStyle = '#05070b';
                    ctx.fillRect(e.x - ext.hx + sdx * tall, e.y - ext.hy + sdy * tall, ext.hx * 2, ext.hy * 2);
                }
            }
        }
        ctx.restore();
    },

    // ---------------------------------------------------------------- ground weather (right after the terrain)
    renderGroundWeather(ctx, x0, y0, w, h) {
        const A = this.atmosphere(), W = A.W, a = this.atmState();
        // snow settles slowly and melts slowly (real time, render-only)
        const target = W.snow > 0.05 ? Math.min(1, W.snow) : 0;
        const now = performance.now();
        const dt = a.lastG ? Math.min(0.25, Math.max(0, (now - a.lastG) / 1000)) : 0; a.lastG = now;
        a.snowCover += (target - a.snowCover) * Math.min(1, dt * (target > a.snowCover ? 0.04 : 0.02));
        if (a.force && a.force.instant) a.snowCover = target;
        if (W.wet > 0.02) { ctx.fillStyle = `rgba(14, 24, 40, ${0.16 * W.wet})`; ctx.fillRect(x0, y0, w, h); }
        if (a.snowCover > 0.01) { ctx.fillStyle = `rgba(226, 234, 244, ${0.22 * a.snowCover})`; ctx.fillRect(x0, y0, w, h); }
        if (W.ash > 0.02) { ctx.fillStyle = `rgba(70, 66, 62, ${0.14 * W.ash})`; ctx.fillRect(x0, y0, w, h); }
    },

    // ---------------------------------------------------------------- cloud shadows (over the ground & everything on it)
    cloudTexture() {
        const a = this.atmState();
        if (a.cloudTex) return a.cloudTex;
        const N = 128, cv = document.createElement('canvas'); cv.width = N; cv.height = N;
        const c = cv.getContext('2d');
        let s = 99;
        const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
        for (let i = 0; i < 26; i++) {
            const x = rnd() * N, y = rnd() * N, r = 10 + rnd() * 26;
            for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N], [N, N], [-N, -N], [N, -N], [-N, N]]) {   // wraps seamlessly
                const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
                g.addColorStop(0, 'rgba(0, 0, 0, 0.55)'); g.addColorStop(0.6, 'rgba(0, 0, 0, 0.3)'); g.addColorStop(1, 'rgba(0, 0, 0, 0)');
                c.fillStyle = g; c.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
            }
        }
        a.cloudTex = cv;
        return cv;
    },
    // cloud shadows are painted into the quarter-resolution grade layer (renderNightLighting) — one blit per frame
    paintCloudShadows(lc, A, kz, S) {
        const k = A.W.cloud * (1 - A.night * 0.85);
        if (k < 0.05) return;
        const tex = this.cloudTexture(), TS = 14, T = tex.width * TS;   // one texture tile = 1792 world px
        const t = this.elapsedTime || 0;
        const ox = ((t * (6 + A.W.wind * 0.12)) % T + T) % T, oy = ((t * 2.5) % T + T) % T;
        const vx = this.cam.x, vy = this.cam.y, vw = lc.canvas.width / kz, vh = lc.canvas.height / kz;
        lc.globalAlpha = Math.min(0.6, 0.12 + k * 0.38);
        const sx = Math.floor((vx - ox) / T) * T + ox, sy = Math.floor((vy - oy) / T) * T + oy;
        for (let x = sx; x < vx + vw; x += T) for (let y = sy; y < vy + vh; y += T) lc.drawImage(tex, (x - vx) * kz, (y - vy) * kz, T * kz, T * kz);
        lc.globalAlpha = 1;
    },

    // ---------------------------------------------------------------- world-space ambience: rain splashes, crows
    renderAtmosphereWorld(ctx, vx, vy, vw, vh) {
        const A = this.atmosphere(), a = this.atmState();
        const now = performance.now(), dt = a.lastW ? Math.min(0.1, Math.max(0, (now - a.lastW) / 1000)) : 0; a.lastW = now;
        // rain splashes: tiny rings on the ground inside the view
        const rain = A.W.rain * (this.lowFx() ? 0.5 : 1);
        if (rain > 0.03 && !this.paused) {
            const want = Math.round(WEATHER.splashes * rain * dt * 4);
            for (let i = 0; i < want && a.splashes.length < WEATHER.splashes; i++) a.splashes.push({ x: vx + this.atmRnd() * vw, y: vy + this.atmRnd() * vh, t: 0, T: 0.22 + this.atmRnd() * 0.18 });
        }
        if (a.splashes.length) {
            ctx.strokeStyle = 'rgba(190, 215, 240, 0.55)'; ctx.lineWidth = 1;
            ctx.beginPath();
            let w = 0;
            for (const s of a.splashes) {
                s.t += dt;
                if (s.t >= s.T) continue;
                a.splashes[w++] = s;
                const k = s.t / s.T, r = 1 + k * 3.5;
                ctx.moveTo(s.x + r, s.y); ctx.ellipse(s.x, s.y, r, r * 0.55, 0, 0, Math.PI * 2);
            }
            a.splashes.length = w;
            ctx.globalAlpha = 0.8; ctx.stroke(); ctx.globalAlpha = 1;
        }
        // crows: a flock crosses the city now and then in daylight, wings flapping, shadows on the ground
        if (!a.birds && now > a.birdAt && A.night < 0.3 && A.W.rain < 0.3 && A.W.snow < 0.5 && !this.paused) {
            if (a.birdAt) {
                const ang = this.atmRnd() * Math.PI * 2, n = 5 + Math.floor(this.atmRnd() * 6);
                const cx = vx + vw / 2, cy = vy + vh / 2, R = Math.max(vw, vh) * 0.75;
                const sx = cx - Math.cos(ang) * R, sy = cy - Math.sin(ang) * R;
                a.birds = { x: sx, y: sy, vx: Math.cos(ang) * 120, vy: Math.sin(ang) * 120, t: 0, T: (R * 2) / 120, list: [] };
                for (let i = 0; i < n; i++) a.birds.list.push({ ox: (this.atmRnd() - 0.5) * 70, oy: (this.atmRnd() - 0.5) * 70, ph: this.atmRnd() * 6, alt: 40 + this.atmRnd() * 30 });
            }
            a.birdAt = now + 35000 + this.atmRnd() * 55000;
        }
        if (a.birds) {
            const B = a.birds;
            B.t += dt; B.x += B.vx * dt; B.y += B.vy * dt;
            if (B.t > B.T) a.birds = null;
            else {
                const ang = Math.atan2(B.vy, B.vx);
                for (const b of B.list) {
                    const wob = Math.sin(B.t * 1.3 + b.ph) * 6;
                    const x = B.x + b.ox + Math.cos(ang + 1.57) * wob, y = B.y + b.oy + Math.sin(ang + 1.57) * wob;
                    ctx.globalAlpha = 0.22; ctx.fillStyle = '#000';
                    ctx.fillRect(Math.round(x + b.alt * 0.5) - 2, Math.round(y + b.alt) - 1, 4, 2);
                    ctx.globalAlpha = 1;
                    const flap = Math.sin(now * 0.018 + b.ph * 3) > 0;
                    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(ang);
                    ctx.fillStyle = '#16181c';
                    ctx.fillRect(-2, -1, 5, 2);   // body
                    ctx.fillRect(2, -1, 2, 1);    // head
                    if (flap) { ctx.fillRect(-1, -4, 2, 3); ctx.fillRect(-1, 2, 2, 3); } else { ctx.fillRect(-2, -3, 3, 2); ctx.fillRect(-2, 1, 3, 2); }
                    ctx.restore();
                }
            }
        }
    },

    // ---------------------------------------------------------------- light map (night / storm darkness with light holes)
    lightSprite(kind) {
        const a = this.atmState();
        a.ls = a.ls || {};
        if (a.ls[kind]) return a.ls[kind];
        const N = 64, cv = document.createElement('canvas'); cv.width = N; cv.height = kind === 'cone' ? N / 2 : N;
        const c = cv.getContext('2d');
        if (kind === 'cone') {   // headlight: a wedge fading forward (+X), apex at the left edge centre
            const g = c.createRadialGradient(0, N / 4, 0, 0, N / 4, N);
            g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.7, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
            c.fillStyle = g; c.beginPath(); c.moveTo(0, N / 4 - 3); c.lineTo(N, 0); c.lineTo(N, N / 2); c.lineTo(0, N / 4 + 3); c.closePath(); c.fill();
        } else {
            const col = kind === 'warm' ? '255, 170, 80' : (kind === 'red' ? '255, 60, 50' : '255, 255, 255');
            const g = c.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
            g.addColorStop(0, `rgba(${col}, 1)`); g.addColorStop(0.45, `rgba(${col}, 0.55)`); g.addColorStop(1, `rgba(${col}, 0)`);
            c.fillStyle = g; c.fillRect(0, 0, N, N);
        }
        a.ls[kind] = cv;
        return cv;
    },
    collectLights(list) {
        const L = [], glow = [];
        const max = ATM_LIGHT.max;
        const add = (x, y, r, k, warm) => { if (L.length < max) L.push(x, y, r, k); if (warm && glow.length < max * 4) glow.push(x, y, r, k, warm); };
        for (const e of list) {
            if (L.length >= max * 4) break;
            const pl = e.faction === 'player';
            if (e.muzzleFlash > 0) add(e.x, e.y, ATM_LIGHT.flash, 1, 'warm');
            if (!pl) {
                if (e.category === 'hive') add(e.x, e.y, (e.radius || 30) * 2.4, 0.5, 'red');
                if (e.burnT > 0) add(e.x, e.y, 46, 0.8, 'warm');
                continue;
            }
            if (e.category === 'unit' || e.category === 'droid') add(e.x, e.y, ATM_LIGHT.unit, 0.75);
            else if (e.category === 'vehicle') {
                const fly = e.canFly && (e.altitude === undefined ? 1 : e.altitude) > 0.02;
                add(e.x, e.y, fly ? 70 : ATM_LIGHT.vehicle * 0.75, 0.7);
                if (!fly) L.push(null, e, 0, 0);   // headlight marker
            } else if (e.category === 'building' && !e.underConstruction && !e.ruined) {
                if (e.type === 'wall' || e.type === 'gate') { if ((e.id % 3) === 0) add(e.x, e.y, 52, 0.5); continue; }
                add(e.x, e.y, ATM_LIGHT.bldBase + (e.size || 1) * ATM_LIGHT.bldPer, 0.85, e.size >= 2 && (e.id % 2) ? 'warm' : null);
            }
        }
        // fire, flashes & napalm
        let nf = 0;
        for (const p of this.particles) {
            if (nf > 60) break;
            if (!(p.fire || p.flash) || p.delay > 0 || (p.radius || 0) < 4) continue;
            nf++;
            const f = Math.max(0, p.life / (p.maxLife || 0.5));
            add(p.x, p.y, p.radius * (p.flash ? 5 : 3.2), Math.min(1, f * 1.5), 'warm');
        }
        if (this.fireZones) for (const z of this.fireZones) add(z.x, z.y, z.r * 1.8, 0.9, 'warm');
        if (this.paraDrops) for (const d of this.paraDrops) if (!d.told) add(d.x, d.y, 150, 0.9);   // the Paratrooper Flare
        if (this.flameStreams) for (const k of Object.keys(this.flameStreams)) { const s = this.flameStreams[k]; if (s && s.x !== undefined) add(s.x, s.y, 110, 0.9, 'warm'); }
        return { L, glow };
    },
    // Optimization pass: ONE quarter-resolution "grade" layer per frame holds the night darkness (with the light holes),
    // the cloud shadows, the dusk / storm grading and the vignette — all source-over layers, so compositing them first and
    // blitting once looks the same as three full-screen passes and costs a third. Fire / flash glow is added on top.
    renderNightLighting(ctx, list, cw, ch) {
        const A = this.atmosphere(), a = this.atmState(), W = A.W;
        const dark = A.dark;
        if (this.lowFx()) {   // reduced effects: a flat night tint only — no light map, cloud shadows or vignette
            if (dark >= 0.02) {
                ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.fillStyle = `rgba(${DAYNIGHT.nightCol.join(',')}, ${dark * 0.8})`; ctx.fillRect(0, 0, cw, ch);
                ctx.restore();
            }
            return;
        }
        const S = ATM_LIGHT.scale, lw = Math.ceil(cw / S), lh = Math.ceil(ch / S);
        if (!a.light || a.light.width !== lw || a.light.height !== lh) { a.light = document.createElement('canvas'); a.light.width = lw; a.light.height = lh; a.lctx = a.light.getContext('2d'); }
        const lc = a.lctx, z = this.cam.zoom || 1;
        const cx = Math.floor(this.cam.x), cy = Math.floor(this.cam.y);
        const kz = z / S;
        lc.globalCompositeOperation = 'source-over'; lc.globalAlpha = 1;
        lc.clearRect(0, 0, lw, lh);
        lc.imageSmoothingEnabled = true;
        let glow = null;
        if (dark >= 0.02) {
            const col = A.dusk > 0.05 && A.night < 0.9 ? DAYNIGHT.nightCol.map((v, i) => Math.round(v + (DAYNIGHT.duskCol[i] - v) * A.dusk)) : DAYNIGHT.nightCol;
            lc.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${dark})`;
            lc.fillRect(0, 0, lw, lh);
            lc.globalCompositeOperation = 'destination-out';
            const lights = this.collectLights(list), L = lights.L;
            glow = lights.glow;
            const spr = this.lightSprite('white'), cone = this.lightSprite('cone');
            for (let i = 0; i < L.length; i += 4) {
                if (L[i] === null) {   // vehicle headlights
                    const e = L[i + 1];
                    lc.save(); lc.globalAlpha = 0.9;
                    lc.translate((e.x - cx) * kz, (e.y - cy) * kz); lc.rotate(e.angle || 0);
                    const len = ATM_LIGHT.head * kz;
                    lc.drawImage(cone, (e.radius || 14) * kz * 0.6, -len / 4, len, len / 2);
                    lc.restore();
                    continue;
                }
                const r = L[i + 2] * kz;
                lc.globalAlpha = L[i + 3];
                lc.drawImage(spr, (L[i] - cx) * kz - r, (L[i + 1] - cy) * kz - r, r * 2, r * 2);
            }
            lc.globalAlpha = 1; lc.globalCompositeOperation = 'source-over';
        }
        this.paintCloudShadows(lc, A, kz, S);
        // dusk / dawn warmth and storm desaturation
        if (A.dusk > 0.05) { lc.fillStyle = `rgba(255, 120, 60, ${0.07 * A.dusk})`; lc.fillRect(0, 0, lw, lh); }
        if (W.cloud > 0.6 && A.night < 0.8) { lc.fillStyle = `rgba(70, 80, 95, ${0.08 * (W.cloud - 0.6) / 0.4})`; lc.fillRect(0, 0, lw, lh); }
        // soft vignette (cached per layer size)
        const vk = lw + 'x' + lh;
        if (a.vigKey !== vk) {
            a.vig = document.createElement('canvas'); a.vig.width = lw; a.vig.height = lh;
            const vc = a.vig.getContext('2d');
            const g = vc.createRadialGradient(lw / 2, lh / 2, Math.min(lw, lh) * 0.42, lw / 2, lh / 2, Math.hypot(lw, lh) * 0.56);
            g.addColorStop(0, 'rgba(0, 0, 0, 0)'); g.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
            vc.fillStyle = g; vc.fillRect(0, 0, lw, lh);
            a.vigKey = vk;
        }
        lc.drawImage(a.vig, 0, 0);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;   // half-resolution layer, pixel-exact 2x: soft gradients show no steps and a smoothed upscale costs ~6x more on software canvases
        ctx.drawImage(a.light, 0, 0, lw * S, lh * S);
        ctx.imageSmoothingEnabled = true;
        // warm glow of fire and flashes on top (additive)
        if (glow && glow.length) {
            ctx.globalCompositeOperation = 'lighter';
            const warm = this.lightSprite('warm'), red = this.lightSprite('red');
            for (let i = 0; i < glow.length; i += 5) {
                const r = glow[i + 2] * z * 0.8;
                ctx.globalAlpha = glow[i + 3] * 0.22 * Math.min(1, dark * 2.2);
                ctx.drawImage(glow[i + 4] === 'red' ? red : warm, (glow[i] - cx) * z - r, (glow[i + 1] - cy) * z - r, r * 2, r * 2);
            }
            ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
        }
        ctx.imageSmoothingEnabled = sm;
        ctx.restore();
    },

    // ---------------------------------------------------------------- screen space: precipitation, lightning, grading, vignette
    renderWeatherScreen(ctx, cw, ch) {
        const A = this.atmosphere(), a = this.atmState(), W = A.W;
        const now = performance.now(), dt = a.lastS ? Math.min(0.1, Math.max(0, (now - a.lastS) / 1000)) : 0; a.lastS = now;
        const z = this.cam.zoom || 1;
        // the camera moved: particles stay anchored to the world (parallax 0.9)
        const dcx = a.camX === null ? 0 : (this.cam.x - a.camX) * z * 0.9, dcy = a.camY === null ? 0 : (this.cam.y - a.camY) * z * 0.9;
        a.camX = this.cam.x; a.camY = this.cam.y;
        const jump = Math.abs(dcx) > cw * 0.25 || Math.abs(dcy) > ch * 0.25;   // the camera jumped (HQ, minimap): refill anywhere
        const lf = this.lowFx() ? 0.5 : 1;
        const want = { r: Math.round(WEATHER.maxRain * W.rain * lf), s: Math.round(WEATHER.maxSnow * W.snow * lf), a: Math.round(WEATHER.maxAsh * W.ash * lf) };
        const P = a.parts;
        const count = { r: 0, s: 0, a: 0 };
        for (const p of P) count[p.k]++;
        for (const k of ['r', 's', 'a']) for (let i = count[k]; i < want[k]; i++) P.push(this.newWeatherPart(k, cw, ch, true));
        const wind = W.wind;
        const frozen = this.paused;
        const rainPath = [], snowPts = [], ashPts = [];
        let w = 0;
        for (const p of P) {
            if (count[p.k] > want[p.k]) { count[p.k]--; continue; }   // thinning out
            if (!frozen) {
                p.x += (p.vx + wind * (p.k === 'r' ? 1.4 : 1)) * dt - dcx; p.y += p.vy * dt - dcy;
                if (p.k !== 'r') p.x += Math.sin(now * 0.0012 * p.sw + p.ph) * 12 * dt;
            } else { p.x -= dcx; p.y -= dcy; }
            // panning / jumping the camera wraps the particles around the screen (density stays even); only drops
            // that fell out at the bottom start again at the top
            if (p.x < -40) p.x += cw + 80; else if (p.x > cw + 40) p.x -= cw + 80;
            if (p.y < -60) p.y += ch + 70;
            if (p.y > ch + 10) Object.assign(p, this.newWeatherPart(p.k, cw, ch, jump));
            if (p.x < -40 || p.x > cw + 40 || p.y < -60 || p.y > ch + 10) Object.assign(p, this.newWeatherPart(p.k, cw, ch, true));   // a jump larger than the screen
            P[w++] = p;
            if (p.k === 'r') rainPath.push(p); else if (p.k === 's') snowPts.push(p); else ashPts.push(p);
        }
        P.length = w;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (rainPath.length) {
            ctx.strokeStyle = 'rgba(185, 208, 236, 0.6)'; ctx.lineWidth = 1;
            ctx.beginPath();
            for (const p of rainPath) { const sx = (p.vx + wind * 1.4) * 0.028, sy = p.vy * 0.028; ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - sx * p.l, p.y - sy * p.l); }
            ctx.stroke();
        }
        if (snowPts.length) {
            ctx.fillStyle = 'rgba(240, 245, 252, 0.85)';
            for (const p of snowPts) { const s = p.sz; ctx.fillRect(Math.round(p.x), Math.round(p.y), s, s); }
        }
        if (ashPts.length) {
            for (const p of ashPts) {
                if (p.ember) { ctx.fillStyle = (Math.floor(now / 140 + p.ph * 7) % 3) ? '#ff9b42' : '#ffd166'; ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2); }
                else { ctx.fillStyle = p.sz > 2 ? 'rgba(120, 116, 110, 0.8)' : 'rgba(170, 166, 160, 0.7)'; ctx.fillRect(Math.round(p.x), Math.round(p.y), p.sz, Math.max(1, p.sz - 1)); }
            }
        }
        // lightning (storms): a double flicker + a delayed thunderclap
        if (W.rain > 0.85 && A.kind === 'storm' && !frozen) {
            if (!a.boltAt) a.boltAt = now + 4000 + this.atmRnd() * 6000;
            if (now > a.boltAt) {
                a.bolt = { t0: now, d: 0.12 + this.atmRnd() * 0.12 };
                a.boltAt = now + 5000 + this.atmRnd() * 11000;
                const delay = 0.3 + this.atmRnd() * 1.4;
                if (typeof sfx !== 'undefined' && sfx.playThunder) setTimeout(() => sfx.playThunder(1.6 - delay * 0.5), delay * 1000);
            }
        }
        if (a.bolt) {
            const t = (now - a.bolt.t0) / 1000;
            const f = t < 0.06 ? 1 : (t < 0.11 ? 0.2 : (t < 0.11 + a.bolt.d ? 0.75 : Math.max(0, 0.75 - (t - 0.11 - a.bolt.d) * 2.2)));
            if (f <= 0 && t > 0.5) a.bolt = null;
            else { ctx.fillStyle = `rgba(215, 225, 255, ${0.42 * f})`; ctx.fillRect(0, 0, cw, ch); }
        }
        // (dusk / storm grading and the vignette live in the grade layer — renderNightLighting)
        ctx.restore();
        if (typeof sfx !== 'undefined' && sfx.setRainLevel) sfx.setRainLevel(this.homeOpen || this.paused ? 0 : W.rain);
    },
    newWeatherPart(k, cw, ch, anywhere) {
        const r = () => this.atmRnd();
        const y = anywhere ? r() * ch : -10 - r() * 40;
        if (k === 'r') return { k, x: r() * (cw + 80) - 40, y, vx: -10 + r() * 20, vy: 620 + r() * 260, l: 1.1 + r() * 0.8 };
        if (k === 's') return { k, x: r() * (cw + 80) - 40, y, vx: -8 + r() * 16, vy: 34 + r() * 40, sz: r() < 0.25 ? 3 : (r() < 0.6 ? 2 : 1), sw: 0.6 + r(), ph: r() * 6 };
        return { k, x: r() * (cw + 80) - 40, y, vx: -6 + r() * 12, vy: 22 + r() * 30, sz: r() < 0.3 ? 3 : 2, sw: 0.5 + r(), ph: r() * 6, ember: r() < 0.12 };
    },
    resetAtmosphere() { const a = this.atmState(); a.parts.length = 0; a.splashes.length = 0; a.birds = null; a.bolt = null; a.force = null; a.todOff = 0; a.snowCover = 0; a.frame = -1; a.camX = a.camY = null; }
});
