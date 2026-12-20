'use strict';
// V15: Mine Layer payload — the planted minefield.
// A mine bomb from the Bomber (BOMB_PAYLOADS.mines, bomber-payloads.js) does not explode on impact: onPayloadImpact
// calls plantMine, which lays one anti-personnel mine on the ground (never on water). A mine arms after MINES.arm s and
// then waits until one of the infected steps on it; the explosion goes through the ordinary splash code
// (applyProjectileImpact) as a player blast, so it only hurts hostiles (no friendly fire — like the Default bombs).
// Records live in `this.mines` ({ id, x, y, armAt, seed }, saved with the game); `nextMineId` too.
// Performance: one small spatial query per armed mine every MINES.check s, and a global cap.
const MINES = {
    arm: 2.0,            // s after landing before a mine can go off
    trigR: 12,           // px: a zombie's edge within this distance of the mine sets it off
    damage: 160,         // blast damage (V5 splash falloff, never below 40%)
    splash: 46,          // px blast radius
    check: 0.15,         // s between trigger scans
    cap: 600,            // planted mines in the world (a mine dropped past the cap is a dud)
    chain: 0.12          // s: a blast sets off armed mines inside its radius after this delay (sympathetic detonation)
};
FX.KINDS.mine = { fire: 5, smoke: 4, debris: 11, spark: 7, flash: 0.45, ring: 0.8, sound: 0.75, shake: 0.25 };
FX.STAGES.mine = { dust: 9, ember: 3, life: 0.95 };
FX.KB.mine = 150;

defineGameMethods({
    // onPayloadImpact → a mine bomb reached the ground
    plantMine(x, y) {
        if (!Array.isArray(this.mines)) this.mines = [];
        if (!this.worldPointValid(x, y) || this.surfaceMaterialAt(x, y) === 'water') {
            this.spawnSmoke(x, y, 2, 0.8);   // sinks in the river: lost
            return null;
        }
        if (this.mines.length >= MINES.cap) return null;
        const m = { id: (this.nextMineId = (this.nextMineId || 0) + 1), x, y, armAt: this.elapsedTime + MINES.arm, seed: Math.floor(Math.random() * 1000) };
        this.mines.push(m);
        this.spawnImpactParticles(x, y, '#8b7d5a', 4);   // a puff of dirt where it lands
        return m;
    },

    mineArmed(m) { return this.elapsedTime >= m.armAt; },

    updateMines(dt) {
        const list = this.mines;
        if (!list || !list.length) return;
        this._mineT = (this._mineT || 0) + dt;
        if (this._mineT < MINES.check) return;
        this._mineT = 0;
        const now = this.elapsedTime;
        const boom = [];
        for (const m of list) {
            if (m.chainAt !== undefined) { if (now >= m.chainAt) boom.push(m); continue; }
            if (now < m.armAt) continue;
            let hit = false;
            this.forEachInRadius(m.x, m.y, MINES.trigR + MAX_ENTITY_RADIUS, (e) => {
                if (hit || e.category !== 'zombie' || !(e.hp > 0) || e._removed) return;
                if (Math.hypot(e.x - m.x, e.y - m.y) <= MINES.trigR + (e.radius || 8)) hit = true;
            });
            if (hit) boom.push(m);
        }
        for (const m of boom) this.detonateMine(m);
    },

    detonateMine(m) {
        const i = this.mines.indexOf(m);
        if (i === -1) return;
        this.mines.splice(i, 1);
        // the ordinary heavy-explosive splash: staged explosion, structures, falloff, knockback — hostiles only
        this.applyProjectileImpact({ x: m.x, y: m.y, weapon: 'bomb', fxKind: 'mine', damage: MINES.damage, splash: MINES.splash, faction: 'player', mine: true });
        this.raiseAlert(m.x, m.y, 1);
        if (this.statAdd) this.statAdd('minesTriggered', 1);
        // sympathetic detonation of armed mines very close by (a short ripple, not the whole field)
        for (const o of this.mines) {
            if (o.chainAt === undefined && this.mineArmed(o) && Math.hypot(o.x - m.x, o.y - m.y) <= MINES.splash * 0.5) o.chainAt = this.elapsedTime + MINES.chain;
        }
    },

    // ground layer, under units (render.js, right after the napalm fires)
    renderMines(ctx) {
        const list = this.mines;
        if (!list || !list.length) return;
        const spr = SpriteBank.mine_planted;
        if (!spr) return;
        const t = this.elapsedTime, zoom = this.cam.zoom || 1;
        const prevSm = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        for (const m of list) {
            if (!this.fxNearView(m.x, m.y, 12)) continue;
            ctx.drawImage(spr, Math.round(m.x - spr.width / 2), Math.round(m.y - spr.height / 2));
            // status lamp: amber while arming, a slow red blink once armed
            const armed = t >= m.armAt;
            const on = armed ? ((t * 1.2 + m.seed * 0.137) % 1) < 0.18 : ((t * 4) % 1) < 0.5;
            if (on && zoom >= 0.45) {
                ctx.fillStyle = armed ? '#ff4d3a' : '#ffd166';
                ctx.fillRect(Math.round(m.x) - 1, Math.round(m.y) - 1, 2, 2);
                ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(m.x, m.y, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
            }
        }
        ctx.imageSmoothingEnabled = prevSm;
    },

    mineCount() { return (this.mines || []).length; }
});
