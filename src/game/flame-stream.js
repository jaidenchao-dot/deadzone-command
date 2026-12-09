'use strict';
// V13: FLAME STREAMS — the flamethrower is drawn as one continuous, animated jet of burning fuel
// ---------------------------------------------------------------------------------------------------------------
// GAMEPLAY IS UNCHANGED: every flamethrower shot still fires its ordinary (now invisible) 'flame' projectile through
// fireProjectile — same damage, splash, range, cadence, ammunition, wall blocking and impact. This file only replaces
// what the player SEES: instead of a row of orange dashes, each firing weapon owns one stream record
// (`this.flameStreams[shooterId]`, render-only, never saved) that is drawn every frame from the weapon's CURRENT
// muzzle along its CURRENT turret facing, so it stays attached and turns with the turret while the vehicle moves.
//   • ignition: the jet grows out of the nozzle at the projectile's own speed (it reaches the target when the damage
//     does); sustained fire = one connected stream; when the shots stop (no shot for `gap` s) the nozzle stops
//     emitting at once, the detached remainder flies on briefly, breaks up and is gone after `fadeOut` s
//   • length = distance to the aim point, clipped where the same shot would be stopped by a solid wall
//   • art: the stream is painted column by column into a small low-resolution scratch canvas (1 pixel = `px` world px
//     — the pixel density of the V13 explosion sprites) with flowing value noise (tongues travel outward, the edge is
//     irregular, the tip breaks up), hot core near the nozzle cooling to orange / dark red, then drawn rotated with
//     smoothing off. A few embers and smoke puffs come from the existing particle budget.
// Nothing is allocated per frame except reused scratch canvases; off-screen streams are skipped; zoomed out the
// stream uses coarser pixels.
const FLAME_STREAM = {
    speed: 360,          // px/s — the flame projectile's speed (combat.js NEW_WEAPON_SPEED.flame): ignition front
    gap: 0.27,           // s without a shot = the trigger was released (fireRate 0.18 s)
    fadeOut: 0.32,       // s the detached remainder stays visible after the last shot
    wNozzle: 2.5,        // px half-width at the nozzle
    wTip: 13,            // px half-width at full length
    px: 2,               // world px per art pixel (3 when zoomed out)
    emberEvery: 0.07,    // s between embers per stream (budget permitting)
    smokeEvery: 0.16     // s between smoke puffs at the tip
};
// hot -> cool (core, inner, mid, outer, rim)
const FLAME_COLS = ['#fffbe6', '#ffe27a', '#ffb84a', '#ff7a24', '#c9401a', '#7a2412'];
function flameHash(n, seed) { const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); }

defineGameMethods({
    // called by fireProjectile for every flame shot (origin = the muzzle the round left from)
    noteFlameShot(shooter, tx, ty, o) {
        if (!shooter || shooter.id === undefined) return;
        const fs = this.flameStreams || (this.flameStreams = {});
        const now = this.elapsedTime || 0;
        let s = fs[shooter.id];
        if (!s) s = fs[shooter.id] = { id: shooter.id, igniteAt: now, lastShot: now, stopAt: null, len: 0, seed: (shooter.id * 7.31) % 97, ox: o.x, oy: o.y, ang: 0, emT: 0, smT: 0 };
        else if (s.stopAt !== null) { s.igniteAt = now; s.stopAt = null; }   // trigger pulled again: a new jet develops
        s.lastShot = now;
        s.len = this.flameClipLength(shooter, o.x, o.y, tx, ty);
    },

    // distance the jet reaches: the aim point, or the first solid wall the same (ground) shot would stop at
    flameClipLength(shooter, x0, y0, tx, ty) {
        const d = Math.hypot(tx - x0, ty - y0);
        if (!this.wallTiles || this.wallTiles.size === 0 || shooter.isAir || shooter.elevated || shooter.onWall) return d;
        const step = 12, n = Math.floor(d / step);
        for (let i = 2; i <= n; i++) {   // (the projectile ignores walls in its first 24 px — same here)
            const k = (i * step) / d;
            const w = this.wallAtPoint(x0 + (tx - x0) * k, y0 + (ty - y0) * k);
            if (w && !(w.type === 'gate' && w.isOpen)) return i * step;
        }
        return d;
    },

    // origin & facing of a live shooter, exactly as the shot leaves it (turret facing for turreted vehicles)
    flameStreamPose(s) {
        const e = this.getEntityById(s.id);
        if (!e || e._removed || e.hp <= 0) return false;
        const o = this.muzzlePoint(e);
        s.ox = o.x; s.oy = o.y;
        s.ang = this.hasTurret(e) && e.turretAngle !== undefined && e.turretAngle !== null ? e.turretAngle : (e.angle || 0);
        return true;
    },

    // visible extent of a stream along its axis at time `now`: [start, end] in px from the nozzle, + fade 0..1
    flameStreamExtent(s, now) {
        const S = FLAME_STREAM;
        const grown = Math.min(s.len, (now - s.igniteAt) * S.speed + 6);
        if (s.stopAt === null) return { a: 0, b: grown, fade: 1 };
        const t = now - s.stopAt;
        return { a: Math.min(grown, t * S.speed * 1.3), b: Math.min(s.len + 10, grown + t * S.speed * 0.25), fade: Math.max(0, 1 - t / S.fadeOut) };
    },

    // per frame (simulation): detect the released trigger, expire streams, emit embers & smoke
    updateFlameStreams(dt) {
        const fs = this.flameStreams;
        if (!fs) return;
        const S = FLAME_STREAM, now = this.elapsedTime;
        for (const k in fs) {
            const s = fs[k];
            const alive = this.flameStreamPose(s);
            if (s.stopAt === null && (!alive || now - s.lastShot > S.gap)) s.stopAt = now;   // the nozzle stops emitting
            if (s.stopAt !== null && now - s.stopAt > S.fadeOut) { delete fs[k]; continue; }
            if (!this.isWorldPointVisible(s.ox, s.oy) || !this.fxNearView(s.ox, s.oy, s.len + 40)) continue;
            const ex = this.flameStreamExtent(s, now);
            if (ex.b - ex.a < 8) continue;
            const ca = Math.cos(s.ang), sa = Math.sin(s.ang);
            s.emT -= dt; s.smT -= dt;
            if (s.emT <= 0 && this.fxBudget() > 0.35) {
                s.emT = S.emberEvery * (0.6 + Math.random() * 0.8);
                const d = ex.a + (ex.b - ex.a) * (0.45 + Math.random() * 0.55), lat = (Math.random() - 0.5) * S.wTip;
                const sp = 30 + Math.random() * 60;
                this.addParticle({ x: s.ox + ca * d - sa * lat, y: s.oy + sa * d + ca * lat, vx: ca * sp + (Math.random() - 0.5) * 40, vy: sa * sp - 20 - Math.random() * 30,
                    spark: true, drag: 2.5, color: Math.random() < 0.5 ? '#ffd166' : '#ff9b42', life: 0.35 + Math.random() * 0.35, maxLife: 0.7 });
            }
            if (s.smT <= 0 && this.fxBudget() > 0.5) {
                s.smT = S.smokeEvery * (0.7 + Math.random() * 0.6);
                const d = ex.b * (0.85 + Math.random() * 0.15);
                this.addParticle({ x: s.ox + ca * d, y: s.oy + sa * d, vx: ca * 14 + FX.WIND, vy: sa * 14 - 16 - Math.random() * 10, smoke: true, pal: Math.random() < 0.7 ? 'smoke' : 'smokeGrey', alpha: 0.35,
                    radius: 4 + Math.random() * 4, expandRate: 10, color: '#4a4f56', life: 0.9 + Math.random() * 0.6, maxLife: 1.5 });
            }
        }
    },

    clearFlameStreams() { this.flameStreams = {}; },

    // ------------------------------------------------------------------ render ---------------------------------
    // smooth 1-D value noise in 0..1 (cheap, deterministic per stream seed)
    flameNoise(v, seed) {
        const i = Math.floor(v), f = v - i, u = f * f * (3 - 2 * f);
        const a = flameHash(i, seed);
        return a + (flameHash(i + 1, seed) - a) * u;
    },

    // world-space render (called by render() inside the camera transform, after projectiles)
    renderFlameStreams(ctx) {
        const fs = this.flameStreams;
        if (!fs) return;
        const S = FLAME_STREAM, now = this.elapsedTime, z = this.cam.zoom || 1;
        const px = z < 0.6 ? 3 : S.px;
        for (const k in fs) {
            const s = fs[k];
            if (s.stopAt === null) this.flameStreamPose(s);   // follow the turret between simulation steps (render-only)
            const ex = this.flameStreamExtent(s, now);
            if (ex.b - ex.a < 2 || ex.fade <= 0) continue;
            if (!this.fxNearView(s.ox, s.oy, ex.b + 40)) continue;
            const cv = this.paintFlameStream(s, ex, now, px);
            if (!cv) continue;
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            ctx.translate(s.ox, s.oy);
            ctx.rotate(s.ang);
            ctx.globalAlpha = ex.fade < 1 ? 0.35 + 0.65 * ex.fade : 1;
            // a faint additive glow under the jet (light it casts on the ground), then the pixel art itself
            // (soft radial pools along the jet — no hard edges)
            ctx.globalCompositeOperation = 'lighter';
            for (let k = 1; k <= 3; k++) {
                const gx = ex.a + (ex.b - ex.a) * (k / 3.4), gr = S.wTip * (1.2 + k * 0.45);
                const grd = ctx.createRadialGradient(gx, 0, 0, gx, 0, gr);
                grd.addColorStop(0, 'rgba(255, 130, 40, 0.16)'); grd.addColorStop(1, 'rgba(255, 130, 40, 0)');
                ctx.fillStyle = grd; ctx.fillRect(gx - gr, -gr, gr * 2, gr * 2);
            }
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cv, 0, 0, cv._w, cv._h, ex.a - px, -cv._h * px / 2, cv._w * px, cv._h * px);
            ctx.restore();
        }
    },

    // paints one stream into a reused low-resolution scratch canvas (local x = along the jet from `ex.a`)
    paintFlameStream(s, ex, now, px) {
        const S = FLAME_STREAM;
        const W = Math.max(2, Math.ceil((ex.b - ex.a) / px) + 2);
        const H = Math.ceil((S.wTip * 2.2 * 2) / px) + 4;
        const pool = this._flameCvs || (this._flameCvs = []);
        const idx = (this._flameCvIdx = ((this._flameCvIdx || 0) + 1) % 6);
        let cv = pool[idx];
        if (!cv) { cv = pool[idx] = document.createElement('canvas'); cv.width = 160; cv.height = 64; }
        if (cv.width < W || cv.height < H) { cv.width = Math.max(cv.width, W); cv.height = Math.max(cv.height, H); }
        const g = cv.getContext('2d');
        g.clearRect(0, 0, W + 2, H + 2);
        cv._w = W; cv._h = H;
        const mid = H / 2, seed = s.seed, L = Math.max(24, s.len);
        const flow = now * S.speed;            // noise is sampled at (distance - flow): every feature travels outward
        const stopping = s.stopAt !== null;
        for (let i = 0; i < W; i++) {
            const d = ex.a + (i - 1) * px;      // world distance from the nozzle
            if (d < 0) continue;
            const u = Math.min(1.15, d / L);
            const q = d - flow;
            const hw = (S.wNozzle + (S.wTip - S.wNozzle) * Math.pow(Math.min(1, u), 0.7)) / px;
            // turbulence: a wandering centreline and two independently flowing edges (tongues of flame)
            const n1 = this.flameNoise(q * 0.045, seed), n2 = this.flameNoise(q * 0.11 + 17, seed), n3 = this.flameNoise(q * 0.11 + 53, seed);
            const wob = (Math.sin(d * 0.05 - now * 13 + seed) * 0.5 + (n1 - 0.5) * 1.4) * hw * 0.55 * Math.min(1, u * 1.4);
            let top = hw * (0.7 + 0.6 * n2), bot = hw * (0.7 + 0.6 * n3);
            // the far end breaks up into separate licks (and so does a detached remainder at its trailing edge)
            const tipU = Math.max(0, (u - 0.72) / 0.35);
            const nb = this.flameNoise(q * 0.16 + 91, seed);
            if (tipU > 0 && nb < tipU * 0.85) { top *= 0.45; bot *= 0.45; if (nb < tipU * 0.45) continue; }
            if (stopping && i < 4 && ex.a > 0) { top *= 0.5; bot *= 0.5; }
            const c = mid + wob;
            // layers from the rim inward; the hot core only exists near the nozzle and cools with distance
            const cool = Math.min(1, u);
            for (let li = 0; li < 5; li++) {
                let f, col;
                if (li === 0) { f = 1.0; col = cool > 0.8 ? FLAME_COLS[5] : FLAME_COLS[4]; }
                else if (li === 1) { f = 0.78; col = cool > 0.75 ? FLAME_COLS[4] : FLAME_COLS[3]; }
                else if (li === 2) { f = 0.55 - cool * 0.12; col = cool > 0.6 ? FLAME_COLS[3] : FLAME_COLS[2]; }
                else if (li === 3) { f = 0.36 - cool * 0.3; col = FLAME_COLS[1]; }
                else { f = 0.2 - cool * 0.35; col = FLAME_COLS[0]; }
                if (f <= 0.02) continue;
                const y0 = Math.round(c - top * f), y1 = Math.round(c + bot * f);
                if (y1 < y0) continue;
                g.fillStyle = col;
                g.fillRect(i, y0, 1, y1 - y0 + 1);
            }
            // flicker: occasional bright pixels inside the body
            if (this.flameNoise(q * 0.3 + i, seed + 5) > 0.86) { g.fillStyle = FLAME_COLS[1]; g.fillRect(i, Math.round(c + (n2 - 0.5) * hw), 1, 1); }
        }
        // nozzle flare: a white-hot knot right at the muzzle while the trigger is held
        if (!stopping && ex.a <= 0) {
            g.fillStyle = FLAME_COLS[0];
            g.fillRect(1, Math.round(mid) - 1, 2, 3);
        }
        return cv;
    }
});
