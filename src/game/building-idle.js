'use strict';
// V11.7: BUILDING IDLE ANIMATIONS — subtle ambient motion on finished player structures (render-only)
// ---------------------------------------------------------------------------------------------------------------
// Drawn on top of the building sprite, in the sprite's own pixel frame (same translate / rotation as the sprite), by
// renderBuildingIdle(). There is NO per-building state, timer or particle: every effect is a pure function of the
// shared simulation clock (`elapsedTime`, so pausing freezes them) and the entity id (phase offset), and it is only
// drawn for buildings the renderer already decided are on screen. Skipped for blueprints (construction visuals win),
// destroyed structures (removed from the world), walls / gates, and when zoomed far out (IDLE_ANIM.minZoom).
// Turrets / howitzers keep their aiming & recoil untouched — they only get a status LED.
const IDLE_ANIM = { minZoom: 0.5 };

defineGameMethods({
    // a tiny procedural smoke / steam puff column (2 puffs) rising from (x, y) — no particles
    idlePuffs(ctx, x, y, t, seed, col = '200,205,210', size = 1) {
        for (let k = 0; k < 2; k++) {
            const ph = (t * 0.45 + k * 0.5 + seed * 0.137) % 1;
            const a = 0.32 * (1 - ph) * (ph < 0.08 ? ph / 0.08 : 1);
            ctx.fillStyle = `rgba(${col},${a.toFixed(3)})`;
            ctx.beginPath(); ctx.arc(x + Math.sin(ph * 5 + k + seed) * 2, y - ph * 11 * size, (1.3 + ph * 2.4) * size, 0, Math.PI * 2); ctx.fill();
        }
    },
    // blinking lamp: on for `duty` of every `period` seconds
    idleBlink(ctx, x, y, t, seed, col, period = 1.4, duty = 0.35, w = 1, h = 1) {
        if (((t + seed * 0.31) % period) / period < duty) { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); }
    },
    // radar / dish sweep line around (cx, cy)
    idleSweep(ctx, cx, cy, rad, t, speed, seed, col = 'rgba(156,207,255,0.55)') {
        const a = t * speed + seed;
        ctx.strokeStyle = col; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); ctx.stroke();
    },
    // small spinning fan / valve wheel (two crossed blades)
    idleFan(ctx, cx, cy, rad, t, speed, col = '#8b949e') {
        const a = t * speed;
        ctx.fillStyle = col;
        for (let k = 0; k < 4; k++) { const b = a + k * Math.PI / 2; ctx.fillRect(Math.round(cx + Math.cos(b) * rad * 0.6) - 0.5, Math.round(cy + Math.sin(b) * rad * 0.6) - 0.5, 1, 1); ctx.fillRect(Math.round(cx + Math.cos(b) * rad) - 0.5, Math.round(cy + Math.sin(b) * rad) - 0.5, 1, 1); }
    },
    // flag cloth ripple (a moving shade band over a w x h flag)
    idleFlag(ctx, x, y, w, h, t, seed) {
        const p = Math.floor(((t * 3 + seed) % 1) * w);
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + p, y, 1, h);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x + ((p + 2) % w), y, 1, h);
    },

    renderBuildingIdle(ctx, ent, pxSize, mounted, mp, lift) {
        if (ent.underConstruction || ent._removed || !(ent.hp > 0)) return;
        if ((this.cam.zoom || 1) < IDLE_ANIM.minZoom) return;
        const type = ent.type;
        if (type === 'wall' || type === 'gate') return;
        const t = this.elapsedTime || 0, s = ent.id || 0;
        ctx.save();
        if (type === 'watchtower') ctx.translate(ent.x - 16, ent.y - 32);
        else if (type === 'turret') ctx.translate((mounted ? mp.x : ent.x) - 16, (mounted ? mp.y : ent.y) - lift - 16);
        else {
            ctx.translate(ent.x, ent.y);
            if (ent.rotation && type !== 'artillery') ctx.rotate(ent.rotation * (Math.PI / 2));
            ctx.translate(-pxSize / 2, -pxSize / 2);
        }
        switch (type) {
            case 'hq':
                this.idleSweep(ctx, 68, 32, 9, t, 1.1, s);
                this.idleBlink(ctx, 80, 21, t, s, '#ff7b72', 1.2, 0.4);
                this.idleBlink(ctx, 58, 19, t + 0.6, s, '#ff7b72', 1.2, 0.4);
                this.idleFlag(ctx, 87, 61, 6, 4, t, s);
                if (((t * 0.7 + s) % 5) < 0.25) { ctx.fillStyle = 'rgba(13,17,23,0.6)'; ctx.fillRect(40, 66, 4, 3); }   // a window light flickers
                break;
            case 'collector':
                if (ent.oilRig) { this.idleOilRig(ctx, t, s); break; }   // V14 (New Jersey Sector): the rig's pumpjack nods
                this.idleFan(ctx, 46, 16, 2.4, t, 2.2, '#c9d1d9');                    // valve wheel
                this.idlePuffs(ctx, 56, 14, t, s, '220,225,230');                     // steam from the exhaust stack
                this.idleBlink(ctx, 17, 44, t, s, '#ffaba8', 1.0, 0.5, 3, 3);
                ctx.fillStyle = '#161b22'; ctx.fillRect(36 + Math.round((Math.sin(t * 1.3 + s) + 1) * 5), 27, 1, 3);   // gauge needle
                break;
            case 'barracks':
                this.idlePuffs(ctx, 32, 7, t, s, '150,155,160');                      // stove-pipe smoke
                this.idleFlag(ctx, 55, 49, 5, 3, t, s);
                this.idleBlink(ctx, 50, 7, t, s, '#ff7b72', 1.5, 0.3);
                break;
            case 'battalionhq':
                this.idleSweep(ctx, 48, 32, 9, t, -0.9, s);
                this.idleBlink(ctx, 36, 17, t, s, '#ff7b72', 1.2, 0.4);
                this.idleBlink(ctx, 60, 17, t + 0.6, s, '#ff7b72', 1.2, 0.4);
                this.idleFlag(ctx, 13, 86, 6, 3, t, s); this.idleFlag(ctx, 84, 86, 6, 3, t, s + 3);
                break;
            case 'armycmd': {                                                         // Army Command Center
                const d = SpriteBank.armycmd_dish;                                     // the radar dish turns on its pedestal
                if (d) { drawArmyRadarPad(ctx); ctx.save(); ctx.translate(ARMYCMD_PAD.x, ARMYCMD_PAD.y); ctx.rotate(t * 0.8 + s); ctx.drawImage(d, -d.width / 2, -d.height / 2); ctx.restore(); }
                const w = (t * 0.6 + s * 0.17) % 1;                                    // radio waves leave the mast
                ctx.strokeStyle = `rgba(126,231,135,${(0.5 * (1 - w)).toFixed(3)})`; ctx.lineWidth = 1;
                ctx.beginPath(); ctx.arc(75, 11, 3 + w * 9, -0.9, 0.9); ctx.stroke(); ctx.beginPath(); ctx.arc(75, 11, 3 + w * 9, Math.PI - 0.9, Math.PI + 0.9); ctx.stroke();
                this.idleBlink(ctx, 74, 7, t, s, '#ff7b72', 1.2, 0.45, 2, 2);
                this.idleFlag(ctx, 11, 80, 7, 4, t, s);
                this.idleFan(ctx, 52, 52, 2.2, t, 5, '#c9d1d9');
                break;
            }
            case 'motorpool':
                this.idleFan(ctx, 26, 34, 2.6, t, 6, '#c9d1d9');                      // workshop extractor fan
                this.idlePuffs(ctx, 83, 27, t, s, '120,124,130');                     // engine-test exhaust
                if (((t * 1.7 + s) % 3) < 0.5) {                                      // welding sparks in bay 1
                    ctx.fillStyle = ((t * 20) | 0) % 2 ? '#fff3c4' : '#79c0ff';
                    ctx.fillRect(27, 63, 1, 1); ctx.fillRect(28 + ((t * 30) | 0) % 2, 62, 1, 1); ctx.fillRect(26, 64 - ((t * 25) | 0) % 2, 1, 1);
                }
                this.idleBlink(ctx, 48, 50, t, s, '#ffa657', 0.8, 0.5, 2, 1);
                break;
            case 'armory':
                this.idleFan(ctx, 14, 15, 2.2, t, 5);
                this.idleFan(ctx, 50, 15, 2.2, t, -5);
                this.idleBlink(ctx, 54, 38, t, s, '#f85149', 2.0, 0.25);
                ctx.fillStyle = `rgba(156,207,255,${(0.06 + (Math.sin(t * 1.5 + s) + 1) * 0.05).toFixed(3)})`; ctx.fillRect(24, 18, 16, 10);   // lab skylight
                break;
            case 'artillery':
                if (!(ent.cooldown > 0)) this.idleBlink(ctx, 46, 42, t, s, '#3fb950', 1.6, 0.5, 2, 1);   // ready lamp
                break;
            case 'silo':
                this.idleSweep(ctx, 11, 12, 3, t, 2.5, s, 'rgba(156,207,255,0.8)');
                break;
            case 'medictent':
                ctx.fillStyle = `rgba(255,209,102,${(0.25 + (Math.sin(t * 2 + s) + 1) * 0.2).toFixed(3)})`; ctx.fillRect(12, 12, 4, 3);
                ctx.fillStyle = '#9ccfff'; ctx.fillRect(42, 45 + Math.floor((t * 2 + s) % 3), 1, 1);   // IV drip
                break;
            case 'housing':
                this.idleFan(ctx, 16, 14, 2.2, t, 4.5); this.idleFan(ctx, 48, 14, 2.2, t, 4.5);
                this.idleFlag(ctx, 57, 45, 5, 3, t, s);
                { const w = Math.floor((t * 0.25 + s) % 8); ctx.fillStyle = 'rgba(13,17,23,0.55)'; ctx.fillRect(11 + w * 6, 27, 3, 4); }   // lights go on / off along the block
                break;
            case 'airbase':
                for (let i = 0; i < 3; i++) {                                         // helipad lights chase
                    const k = Math.floor(t * 6 + i * 2) % 8, cx = 24 + i * 40, cy = 34;
                    ctx.fillStyle = '#d2ffd6'; ctx.fillRect(Math.round(cx + Math.cos(k * Math.PI / 4) * 14) - 1, Math.round(cy + Math.sin(k * Math.PI / 4) * 14) - 1, 2, 2);
                }
                { const k = Math.floor(t * 8 + s) % 12; ctx.fillStyle = '#fff3c4'; ctx.fillRect(8 + k * 10, 85, 2, 1); ctx.fillRect(8 + k * 10, 112, 2, 1); }   // sequenced runway lights
                this.idleBlink(ctx, 107, 43, t, s, '#ff7b72', 1.0, 0.45, 4, 2);
                this.idleFlag(ctx, 60, 59, 10, 3, t, s);                              // windsock
                break;
            case 'watchtower':
                ctx.fillStyle = `rgba(255,236,160,${(0.15 + (Math.sin(t * 1.2 + s) + 1) * 0.15).toFixed(3)})`; ctx.fillRect(14, 1, 4, 3);
                this.idleBlink(ctx, 22, 2, t, s, '#9ccfff', 1.1, 0.4, 2, 3);
                break;
            case 'turret':
                // sensor / status LED: slow green blink while idle, fast amber while engaging, red while reloading
                if (ent.reloading > 0) this.idleBlink(ctx, 25, 6, t, s, '#f85149', 0.3, 0.5, 2, 2);
                else if (ent._autoTid) this.idleBlink(ctx, 25, 6, t, s, '#ffa657', 0.25, 0.5, 2, 2);
                else this.idleBlink(ctx, 25, 6, t, s, '#3fb950', 1.6, 0.3, 2, 2);
                break;
            default: break;
        }
        ctx.restore();
    }
});
