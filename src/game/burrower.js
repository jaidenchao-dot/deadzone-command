'use strict';
// V15 (new infected): THE BURROWER — it tunnels under the fortifications and comes up inside the base.
//
//   1. DIG      a wall or closed gate lies between it and its victim: it stops and digs in (BURROW.dig s, in the open)
//   2. TUNNEL   it leaves the battlefield (a record in `this.burrows`, saved) and moves on underground at a fixed speed;
//               nothing can hurt it there. Faint dust marks its way. Never under water or the far shores.
//   3. WARNING  under its exit: the ground trembles, dust rises, cracks open — BURROW.warn s, with a radio message
//   4. SURFACE  it breaks out on open ground near its victim and is an ordinary infected again, for a while (BURROW.rest)
// Entry and exit stay behind as collapsed holes (`this.burrowHoles`, saved: scenery without any effect).

const BURROW = {
    dig: 2.2, speed: 58, warn: 3.2, emerge: 0.9, rest: 24,
    near: 300,                   // px to the fortification at which it starts to dig
    max: 720,                    // px: longest tunnel
    check: 0.6,
    ringMin: 40, ringMax: 150,   // px from the victim's edge where it comes up
    holeLife: 240, holeFade: 40, holes: 40,
    fromWave: 5, perGroup: 1, groupStep: 3, groupMax: 4   // Burrowers per surge group: 1, one more every 3 surges
};

defineGameMethods({
    burrowerCap(w) { return Math.min(BURROW.groupMax, BURROW.perGroup + Math.max(0, Math.floor((w - BURROW.fromWave) / BURROW.groupStep))); },

    // first fortification on the straight line (or null)
    fortOnLine(x0, y0, x1, y1) {
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 10));
        for (let i = 0; i <= n; i++) {
            const w = this.wallAtPoint(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n);
            if (w && !(w.type === 'gate' && w.isOpen)) return w;
        }
        return null;
    },
    burrowGroundOk(x0, y0, x1, y1) {
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 20));
        for (let i = 0; i <= n; i++) {
            const c = Math.floor((x0 + (x1 - x0) * i / n) / TILE_SIZE), r = Math.floor((y0 + (y1 - y0) * i / n) / TILE_SIZE);
            const t = this.terrain[r] && this.terrain[r][c];
            if (!t || t === 'water' || t === 'mainland' || t === 'checkpoint' || t === 'bridge') return false;
        }
        return true;
    },
    // open ground it can come up on: nothing built there, no water, not a wall
    burrowExitOk(x, y) {
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        return this.isTileOpen(c, r) && this.navBlocked[r * MAP_COLS + c] === 0 && !this.wallAtPoint(x, y);
    },
    // where to surface: beside the victim, on ITS side of the wall
    findBurrowExit(z, target) {
        const R0 = (target.radius || 12) + BURROW.ringMin, back = Math.atan2(z.y - target.y, z.x - target.x);
        let best = null, bs = Infinity;
        for (let i = 0; i < 28; i++) {
            const a = back + (Math.random() - 0.5) * Math.PI * 2 * Math.min(1, 0.35 + i / 28), d = R0 + Math.random() * (BURROW.ringMax - BURROW.ringMin);
            const x = target.x + Math.cos(a) * d, y = target.y + Math.sin(a) * d;
            if (!this.burrowExitOk(x, y) || this.fortOnLine(x, y, target.x, target.y) || !this.fortOnLine(z.x, z.y, x, y) || !this.burrowGroundOk(z.x, z.y, x, y)) continue;
            const s = d + Math.hypot(x - z.x, y - z.y) * 0.25;
            if (s < bs) { bs = s; best = { x, y }; }
        }
        return best;
    },

    // from updateZombieCore, with the target it is after. true = digging, nothing else this frame
    burrowerThink(z, target, dt) {
        if (z.emergeT > 0) return true;                      // still climbing out of its hole
        if (z.dig) {
            z.dig.t += dt;
            z.angle += dt * 5;
            z._mvFrame = this.frameStamp;
            this.burrowDust(z.x, z.y, 10, dt * 14);
            if (z.dig.t < BURROW.dig) return true;
            const D = z.dig;
            z.dig = null;
            if (!this.burrowExitOk(D.ex, D.ey)) { z.burrowAt = this.elapsedTime + 1; return false; }   // built over while it was digging
            this.startBurrow(z, D);
            return true;
        }
        if (!target || target.isAir || target.roof || this.elapsedTime < (z.burrowAt || 0)) return false;
        z._burT = (z._burT === undefined ? Math.random() * BURROW.check : z._burT) - dt;
        if (z._burT > 0) return false;
        z._burT = BURROW.check;
        const d = Math.hypot(target.x - z.x, target.y - z.y);
        if (d > BURROW.max || d < z.range + (target.radius || 0)) return false;
        const w = this.fortOnLine(z.x, z.y, target.x, target.y);
        if (!w || Math.hypot(w.x - z.x, w.y - z.y) > BURROW.near) return false;
        const ex = this.findBurrowExit(z, target);
        if (!ex) { z.burrowAt = this.elapsedTime + 4; return false; }
        z.dig = { t: 0, ex: ex.x, ey: ex.y, foe: target.faction };
        if (this.isWorldPointVisible(z.x, z.y)) sfx.at(z.x, z.y).playTremor(0.5);
        return true;
    },

    startBurrow(z, D) {
        this.addBurrowHole(z.x, z.y, 'in');
        this.spawnDustBurst(z.x, z.y, 12);
        this.removeEntityQuiet(z);
        z.targetId = null; z.nav = null; z.hiveGoal = null;
        this.burrows.push({ z, x: z.x, y: z.y, ex: D.ex, ey: D.ey, foe: D.foe, warn: -1, tick: 0 });
    },

    // every frame (game.js updateSimulation)
    updateBurrows(dt) {
        const now = this.elapsedTime;
        for (let i = this.burrows.length - 1; i >= 0; i--) {
            const b = this.burrows[i];
            if (b.warn < 0) {
                const d = Math.hypot(b.ex - b.x, b.ey - b.y), s = BURROW.speed * dt;
                if (d > s) { b.x += (b.ex - b.x) / d * s; b.y += (b.ey - b.y) / d * s; this.burrowDust(b.x, b.y, 6, dt * 3); continue; }
                b.x = b.ex; b.y = b.ey; b.warn = 0;
                this.burrowWarning(b);
            }
            b.warn += dt;
            const k = Math.min(1, b.warn / BURROW.warn);
            this.burrowDust(b.ex, b.ey, 8 + k * 14, dt * (6 + k * 22));
            b.tick -= dt;
            if (b.tick <= 0) {
                b.tick = 0.45;
                if (this.isWorldPointVisible(b.ex, b.ey)) { this.addShake(0.25 + k * 0.45, b.ex, b.ey); sfx.at(b.ex, b.ey).playTremor(0.5 + k * 0.5); }
            }
            if (b.warn < BURROW.warn) continue;
            this.burrows.splice(i, 1);
            this.surfaceBurrower(b);
        }
        while (this.burrowHoles.length && now - this.burrowHoles[0].at > BURROW.holeLife) this.burrowHoles.shift();   // old holes fill in
    },

    burrowWarning(b) {
        if (b.foe !== 'player') return;
        this.pings.push({ x: b.ex, y: b.ey, color: '#ffa657', life: BURROW.warn, maxLife: BURROW.warn });
        if (this.elapsedTime - (this._tremorAt === undefined ? -99 : this._tremorAt) < 5) return;
        this._tremorAt = this.elapsedTime;
        sfx.playRadioAck('alert');
        this.showRadio('⚠ GROUND TREMOR INSIDE THE PERIMETER — SOMETHING IS DIGGING ITS WAY UP!');
    },

    surfaceBurrower(b) {
        const z = b.z;
        let x = b.ex, y = b.ey;
        if (!this.burrowExitOk(x, y)) {                      // built over meanwhile: the nearest open spot on the same side
            let bd = Infinity;
            const c = Math.floor(b.ex / TILE_SIZE), r = Math.floor(b.ey / TILE_SIZE);
            for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
                const px = (c + dc) * TILE_SIZE + 16, py = (r + dr) * TILE_SIZE + 16, d = dc * dc + dr * dr + (this.fortOnLine(b.ex, b.ey, px, py) ? 100 : 0);
                if (d < bd && this.burrowExitOk(px, py)) { bd = d; x = px; y = py; }
            }
        }
        z.x = x; z.y = y;
        z._removed = false;
        z.emergeT = BURROW.emerge;
        z.burrowAt = this.elapsedTime + BURROW.rest;
        z.attackHq = true;
        if (z.waveGroupId && !this.waveGroups.some(g => g.id === z.waveGroupId)) z.waveGroupId = null;
        this.entities.push(z);
        this.addBurrowHole(x, y, 'out');
        this.spawnDustBurst(x, y, 22);
        this.spawnDebris(x, y, 6);
        if (this.isWorldPointVisible(x, y)) { this.addShake(1, x, y); sfx.at(x, y).playTremor(1.4); }
        return z;
    },

    // ------------------------------------------------------------------ holes & dust -------------------------------
    addBurrowHole(x, y, k) {
        this.burrowHoles.push({ x, y, k, at: this.elapsedTime, s: Math.floor(Math.random() * 1000) });
        while (this.burrowHoles.length > BURROW.holes) this.burrowHoles.shift();
    },
    burrowDust(x, y, R, n) {
        if (Math.random() > n || !this.fxNearView(x, y, 40) || !this.isWorldPointVisible(x, y)) return;
        const a = Math.random() * Math.PI * 2, d = Math.random() * R;
        this.addParticle({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.7, vx: (Math.random() - 0.5) * 14, vy: -10 - Math.random() * 16, radius: 3 + Math.random() * 4, expandRate: 9, smoke: true,
            color: Math.random() < 0.5 ? '#8a7656' : '#6e5d44', life: 0.6 + Math.random() * 0.5, maxLife: 1.1 });
    },
    spawnDustBurst(x, y, n) {
        if (!this.fxNearView(x, y, 60) || !this.isWorldPointVisible(x, y)) return;
        for (let i = 0; i < n; i++) {
            const a = i / n * Math.PI * 2 + Math.random() * 0.4, s = 30 + Math.random() * 60;
            this.addParticle({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7 - 12, radius: 4 + Math.random() * 5, expandRate: 12, smoke: true, color: i % 2 ? '#8a7656' : '#5e5038', life: 0.7 + Math.random() * 0.6, maxLife: 1.3 });
            if (i % 2) this.addParticle({ x, y, vx: Math.cos(a) * s * 1.6, vy: Math.sin(a) * s * 1.6 - 40, size: 2 + Math.random() * 2, color: i % 4 === 1 ? '#6e5d44' : '#4a3d2a', life: 0.5 + Math.random() * 0.3, maxLife: 0.8 });
        }
    },
    // ground layer (render.js): collapsed holes, and the cracks opening over an exit
    renderBurrowHoles(ctx) {
        const now = this.elapsedTime;
        for (const h of this.burrowHoles) {
            if (!this.fxNearView(h.x, h.y, 30)) continue;
            const c = Math.floor(h.x / TILE_SIZE), r = Math.floor(h.y / TILE_SIZE);
            if (!this.fogRevealed() && !(this.fog[r] && this.fog[r][c] > 0)) continue;
            const s = burrowHoleSprite(h.s % 3);
            ctx.globalAlpha = Math.max(0, Math.min(1, (BURROW.holeLife - (now - h.at)) / BURROW.holeFade));
            ctx.drawImage(s, Math.round(h.x - s.width / 2), Math.round(h.y - s.height / 2));
            ctx.globalAlpha = 1;
        }
        for (const b of this.burrows) {
            if (b.warn < 0 || !this.fxNearView(b.ex, b.ey, 40) || !this.isWorldPointVisible(b.ex, b.ey)) continue;
            const k = Math.min(1, b.warn / BURROW.warn), jx = this.paused ? 0 : Math.round(Math.random() * 2 - 1);
            ctx.save();
            ctx.translate(Math.round(b.ex) + jx, Math.round(b.ey));
            ctx.fillStyle = `rgba(74, 58, 38, ${(0.35 + 0.4 * k).toFixed(2)})`;                 // the ground bulges
            ctx.beginPath(); ctx.ellipse(0, 0, 6 + 12 * k, 4 + 8 * k, 0, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#14100a'; ctx.lineWidth = 1.5; ctx.beginPath();                    // cracks spread
            for (let i = 0; i < 7; i++) {
                const a = i * 0.9 + (b.z.id % 7), L = (8 + (i * 5 % 9)) * (0.3 + k);
                ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * L * 0.5 + 1.5, Math.sin(a) * L * 0.35 - 1.5); ctx.lineTo(Math.cos(a) * L, Math.sin(a) * L * 0.7);
            }
            ctx.stroke();
            const p = (now * 1.6) % 1;
            ctx.strokeStyle = `rgba(255, 166, 87, ${(0.8 * (1 - p)).toFixed(2)})`; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(0, 0, 14 + 20 * p, 10 + 14 * p, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
        }
    }
});

// a collapsed tunnel mouth: broken rim, crumbled earth, a dark throat (3 variants, made on first use)
const BURROW_HOLE_ART = [];
function burrowHoleSprite(v) {
    if (BURROW_HOLE_ART[v]) return BURROW_HOLE_ART[v];
    return (BURROW_HOLE_ART[v] = createPixelCanvas(44, 34, (ctx) => {
        let s = 77 + v * 131;
        const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
        const cx = 22, cy = 17, lobes = [];
        for (let i = 0; i < 12; i++) lobes.push(0.78 + rnd() * 0.3);
        const rad = (a) => { const f = ((a / (Math.PI * 2)) % 1 + 1) % 1 * 12, i = Math.floor(f), t = f - i; return lobes[i % 12] * (1 - t) + lobes[(i + 1) % 12] * t; };
        for (let y = 0; y < 34; y++) for (let x = 0; x < 44; x++) {
            const dx = (x + 0.5 - cx) / 20, dy = (y + 0.5 - cy) / 15, d = Math.hypot(dx, dy) / rad(Math.atan2(dy, dx)), n = rnd();
            let c = null;
            if (d < 0.42) c = '#0c0906';
            else if (d < 0.55) c = n < 0.5 ? '#171009' : '#20170d';
            else if (d < 0.68) c = dy < 0 ? '#2c2114' : '#443522';                 // the far lip is in shadow, the near one catches light
            else if (d < 0.84) c = dy < 0 ? (n < 0.4 ? '#7a6546' : '#665338') : (n < 0.4 ? '#5a4930' : '#4c3d27');
            else if (d < 1 && n < 1.6 - d) c = n < 0.3 ? '#8a7656' : '#5e4e36';
            else if (d < 1.2 && n < 0.16) c = '#6e5d44';                            // crumbs
            if (c) { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1); }
        }
        for (let i = 0; i < 6; i++) {                                              // broken paving at the rim
            const a = rnd() * Math.PI * 2, x = Math.round(cx + Math.cos(a) * 16), y = Math.round(cy + Math.sin(a) * 12);
            ctx.fillStyle = i % 2 ? '#9a9182' : '#767064'; ctx.fillRect(x, y, 3, 2); ctx.fillStyle = '#4a463e'; ctx.fillRect(x, y + 2, 3, 1);
        }
    }));
}
