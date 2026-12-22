'use strict';
// HUMVEE CREW — the roof gunner, the three window gunners and COMBAT MODE (windows up / down)
// ---------------------------------------------------------------------------------------------------------------
// • A new Humvee comes off the line (and starts the game) with ONE soldier aboard (`VEHICLE_DEFS.humvee.crew`): the
//   first ARMED infantry passenger in boarding order mans the roof-mounted .50 cal and is drawn standing in the gun
//   ring. With no armed soldier aboard the .50 cal is silent (no target search, no turret traverse, no shots).
// • The next three armed infantry passengers (boarding order) take the TOP RIGHT, BOTTOM LEFT and BOTTOM RIGHT windows
//   (positions in the hull sprite's own frame, facing +X). They only fire while the windows are DOWN: each one picks
//   its own target on its side of the vehicle, sticks its weapon out of the window, and fires with its OWN weapon,
//   damage, cadence, magazine and ammunition (nothing is created or shared).
// • COMBAT MODE [G] toggles the windows. UP (default) = full armour (the Humvee's normal max HP). DOWN = the window
//   gunners can fire, max HP × `downHpMult` (the damage proportion is kept both ways, so toggling never heals).
// • Population: the Humvee's Pop cost (2) is vehicle + gunner; the hull itself counts `vehicleOwnPop` (1) and the
//   gunner counts as the ordinary soldier he is (he can be unloaded and used like any rifleman).
const HUMVEE_CREW = {
    downHpMult: 0.85,                 // windows down: 85% of the windows-up max HP
    // window gunner seats in the hull frame (sprite centre = 0,0, nose +X, top = -Y): x, y of the window and its side
    windows: [
        { key: 'TR', name: 'TOP RIGHT',    x: 1,  y: -10, side: -1 },
        { key: 'BL', name: 'BOTTOM LEFT',  x: -8, y: 10,  side: 1 },
        { key: 'BR', name: 'BOTTOM RIGHT', x: 1,  y: 10,  side: 1 }
    ],
    allWindows: [[1, -10], [-8, -10], [1, 10], [-8, 10]],   // every side window (drawn open / glazed)
    arc: 1.45,                        // rad either side of the window's outward normal a gunner can cover
    turn: 7,                          // rad/s the weapon swings at the window
    aimTol: 0.22,                     // rad: fires once aimed this closely
    minInterval: 0.18,                // s: fastest a window gunner fires (an LMG is still capped here)
    scan: 0.18,                       // s between target searches per window
    extend: 6,                        // 1/s the weapon slides out of / back into the window
    holdOut: 1.4,                     // s the weapon stays out after the target is gone
    barrel: 6                         // px the weapon sticks out of the window when fully extended
};

defineGameMethods({
    isPlayerHumvee(ent) {
        return !!ent && ent.category === 'vehicle' && ent.type === 'humvee' && ent.faction === 'player';
    },

    // population of the hull alone (a vehicle that ships with a crew lists vehicle + crew as its Pop cost)
    vehicleOwnPop(type) {
        const def = VEHICLE_DEFS[type];
        if (!def) return 0;
        const crew = def.crew && UNIT_DEFS[def.crew] ? UNIT_DEFS[def.crew].pop : 0;
        return Math.max(0, def.pop - crew);
    },

    // a new vehicle's built-in crew member (one soldier, aboard from the start)
    crewNewVehicle(v) {
        const def = VEHICLE_DEFS[v.type];
        if (!def || !def.crew || !UNIT_DEFS[def.crew]) return null;
        const u = this.createUnit(def.crew, v.x, v.y);
        const idx = this.entities.indexOf(u);
        if (idx !== -1) this.entities.splice(idx, 1);
        u._removed = true;
        u.angle = v.angle;
        v.passengers.push(u);
        return u;
    },

    // can this passenger handle a gun (roof .50 cal / a window)?
    humveeCanShoot(p) {
        return !!p && p.category === 'unit' && !p.unarmed && (!p.isSurvivor || p.armed) && !p.captive;
    },

    // { gunner, windows: [TR, BL, BR] } in boarding order (each null when empty)
    humveeCrew(ent) {
        const out = { gunner: null, windows: [null, null, null] };
        if (!ent || !ent.passengers) return out;
        let w = 0;
        for (const p of ent.passengers) {
            if (!this.humveeCanShoot(p)) continue;
            if (!out.gunner) { out.gunner = p; continue; }
            if (w < 3) out.windows[w++] = p;
        }
        return out;
    },

    humveeGunner(ent) {
        if (!ent || !ent.passengers) return null;
        for (const p of ent.passengers) if (this.humveeCanShoot(p)) return p;
        return null;
    },

    // the .50 cal needs a soldier in the gun ring
    humveeGunUnmanned(ent) {
        return ent.type === 'humvee' && ent.category === 'vehicle' && ent.faction === 'player' && !this.humveeGunner(ent);
    },

    // seat tag of one passenger (passenger chips on the card): 'MG' / 'TR' / 'BL' / 'BR' / ''
    humveeSeatTag(ent, p) {
        if (!this.isPlayerHumvee(ent)) return '';
        const c = this.humveeCrew(ent);
        if (c.gunner === p) return 'MG';
        const i = c.windows.indexOf(p);
        return i >= 0 ? HUMVEE_CREW.windows[i].key : '';
    },

    // ------------------------------------------------------------------ combat mode -----------------------------
    setHumveeWindows(v, down) {
        down = !!down;
        if (!!v.windowsDown === down) return false;
        const m = HUMVEE_CREW.downHpMult;
        const frac = v.maxHp > 0 ? Math.max(0, Math.min(1, v.hp / v.maxHp)) : 1;
        const upMax = v.windowsDown ? v.maxHp / m : v.maxHp;
        v.windowsDown = down;
        v.maxHp = Math.max(1, Math.round(down ? upMax * m : upMax));
        if (v.hp > 0) v.hp = Math.max(1, Math.min(v.maxHp, Math.round(frac * v.maxHp * 100) / 100));
        if (!down && v._win) v._win.forEach(w => { if (w) w.tid = null; });
        return true;
    },

    toggleHumveeWindows(list) {
        const hv = (list || []).filter(v => this.isPlayerHumvee(v));
        if (!hv.length) return;
        const down = !hv.every(v => v.windowsDown);
        hv.forEach(v => this.setHumveeWindows(v, down));
        sfx.playRadioAck('select');
        const shooters = hv.reduce((a, v) => a + this.humveeCrew(v).windows.filter(Boolean).length, 0);
        this.showRadio(down
            ? `🪟 WINDOWS DOWN — COMBAT MODE: ${shooters} WINDOW GUNNER(S) READY TO FIRE (−${Math.round((1 - HUMVEE_CREW.downHpMult) * 100)}% ARMOUR).`
            : '🛡 WINDOWS UP — FULL ARMOUR, WINDOW GUNNERS HOLD FIRE.');
        this.updateCommandGrid();
        this.updateSelectionUI();
    },

    // ------------------------------------------------------------------ window gunners --------------------------
    humveeWindowPos(ent, wd) {
        const ca = Math.cos(ent.angle || 0), sa = Math.sin(ent.angle || 0);
        return { x: ent.x + wd.x * ca - wd.y * sa, y: ent.y + wd.x * sa + wd.y * ca };
    },

    humveeWindowTargetOk(ent, wd, pos, shooter, t) {
        if (!t || t._removed || typeof t.hp !== 'number' || t.hp <= 0 || !this.areHostile('player', t.faction)) return false;
        const range = (shooter.range || 0) * this.fogRangeMult(ent);   // Random events: Foggy Weather
        const d = Math.hypot(t.x - pos.x, t.y - pos.y);
        if (d > range + (t.radius || 0) * 0.5) return false;
        const normal = (ent.angle || 0) + wd.side * Math.PI / 2;
        if (this.angleDiff(Math.atan2(t.y - pos.y, t.x - pos.x), normal) > HUMVEE_CREW.arc) return false;
        if (!this.isEntityVisible(t)) return false;
        return this.hasFireLine({ x: pos.x, y: pos.y, faction: 'player', weapon: shooter.weapon }, t);
    },

    // per frame (from updateFriendlyMobile): window gunners of a player Humvee
    updateHumveeCrew(ent, dt) {
        const crew = this.humveeCrew(ent);
        const st = ent._win || (ent._win = [null, null, null]);
        for (let i = 0; i < 3; i++) {
            const p = crew.windows[i];
            const w = st[i] || (st[i] = { rel: HUMVEE_CREW.windows[i].side * Math.PI / 2, out: 0, tid: null, scanAt: 0, seenAt: -99, flash: 0, pid: null });
            if (w.flash > 0) w.flash = Math.max(0, w.flash - dt);
            if (p) {
                p.cooldown = Math.max(0, (p.cooldown || 0) - dt);
                this.updateReload(p, dt);
                p.x = ent.x; p.y = ent.y;
            }
            if (!p || w.pid !== (p && p.id)) { w.tid = null; w.pid = p ? p.id : null; }
            const canFire = !!p && ent.windowsDown && p.weapon !== 'flame' && !(ent.canFly && !ent.landed);
            let t = null;
            if (canFire) {
                const wd = HUMVEE_CREW.windows[i];
                const pos = this.humveeWindowPos(ent, wd);
                if (ent.strictTargetId) {
                    // strict targeting: only the vehicle's strict target, from whichever window can see it
                    const s = this.getEntityById(ent.strictTargetId);
                    t = this.humveeWindowTargetOk(ent, wd, pos, p, s) ? s : null;
                } else {
                    t = w.tid ? this.getEntityById(w.tid) : null;
                    if (t && !this.humveeWindowTargetOk(ent, wd, pos, p, t)) t = null;
                    if (!t && this.elapsedTime >= w.scanAt) {
                        w.scanAt = this.elapsedTime + HUMVEE_CREW.scan + Math.random() * 0.08;
                        t = this.findNearestEnemy(pos.x, pos.y, (p.range || 0) * this.fogRangeMult(ent), false, (e) => this.humveeWindowTargetOk(ent, wd, pos, p, e));
                    }
                }
                w.tid = t ? t.id : null;
                if (t) {
                    w.seenAt = this.elapsedTime;
                    const want = Math.atan2(t.y - pos.y, t.x - pos.x) - (ent.angle || 0);
                    w.rel = this.rotateToward(w.rel, want, HUMVEE_CREW.turn * dt);
                    w.out = Math.min(1, w.out + HUMVEE_CREW.extend * dt);
                    const aligned = this.angleDiff(w.rel, want) <= HUMVEE_CREW.aimTol;
                    if (aligned && w.out >= 1 && this.weaponReady(p)) this.fireHumveeWindow(ent, w, p, t, pos, HUMVEE_CREW.windows[i].key);
                }
            }
            if (!t) {
                const keep = canFire && this.elapsedTime - w.seenAt < HUMVEE_CREW.holdOut;
                if (!keep) w.out = Math.max(0, w.out - HUMVEE_CREW.extend * dt);
            }
        }
    },

    fireHumveeWindow(ent, w, p, t, pos, seat = '') {
        if (!this.hasAmmo(p)) { this.onOutOfAmmo(p); return false; }
        p.cooldown = Math.max(p.fireRate || 0.5, HUMVEE_CREW.minInterval);
        this.useAmmo(p, p.ammoType);          // the passenger's own ammunition
        this.spendMagRound(p);                // … and its own magazine (reloads while seated)
        p.muzzleFlash = 0.06;
        w.flash = 0.07;
        let tx = t.x, ty = t.y;
        if (p.food !== undefined && p.food <= 0) { tx += (Math.random() - 0.5) * 90; ty += (Math.random() - 0.5) * 90; }   // starving aim (Update 5)
        const a = (ent.angle || 0) + w.rel;
        const ox = pos.x + Math.cos(a) * HUMVEE_CREW.barrel, oy = pos.y + Math.sin(a) * HUMVEE_CREW.barrel;
        // the round is the soldier's (weapon, damage, splash); credit / horde response go to the Humvee it fires from
        this.fireProjectile({ id: ent.id, category: 'unit', type: p.type, faction: 'player', x: pos.x, y: pos.y,
            damage: p.damage, splash: p.splash || 0, weapon: p.weapon, seat, vetUnit: p }, tx, ty, p.weapon, { origin: { x: ox, y: oy }, targetId: t.id });   // Veterancy: the gunner's own skill / rank
        return true;
    },

    // ------------------------------------------------------------------ rendering -------------------------------
    // hull frame (already translated / rotated to the vehicle, sprite centre = 0,0): side windows, window gunners
    drawHumveeWindows(ctx, ent) {
        const down = !!ent.windowsDown;
        const rowOf = (y) => (y < 0 ? y : y - 2);   // the opening sits just inside the hull outline on both sides
        for (const [x, y] of HUMVEE_CREW.allWindows) {
            const y0 = rowOf(y);
            ctx.fillStyle = '#0d1117'; ctx.fillRect(x - 3, y0, 6, 2);
            if (down) { ctx.fillStyle = '#161b22'; ctx.fillRect(x - 2, y0, 4, 2); }
            else { ctx.fillStyle = '#3a4a5c'; ctx.fillRect(x - 2, y0, 4, 2); ctx.fillStyle = '#79c0ff'; ctx.fillRect(x - 2, y0, 1, 1); }
        }
        if (!down) return;
        const crew = this.humveeCrew(ent);
        for (let i = 0; i < 3; i++) {
            const p = crew.windows[i], w = ent._win && ent._win[i];
            if (!p) continue;
            const wd = HUMVEE_CREW.windows[i];
            const ey = wd.side < 0 ? -11 : 10;   // the hull's side edge at this window
            // the weapon, pushed out of the window toward the target (receiver at the sill, barrel outside)
            if (w && w.out > 0.02) {
                ctx.save();
                ctx.translate(wd.x, ey);
                ctx.rotate(w.rel);
                const len = 1 + HUMVEE_CREW.barrel * w.out;
                ctx.fillStyle = '#0d1117'; ctx.fillRect(-2, -1.5, 5, 3); ctx.fillRect(2, -1, len, 2);
                ctx.fillStyle = '#262b33'; ctx.fillRect(-1, -0.5, 3, 1);
                ctx.fillStyle = '#4a525c'; ctx.fillRect(2, -0.5, len - 1, 1);
                if (w.flash > 0) {
                    ctx.fillStyle = '#ffd166';
                    ctx.beginPath(); ctx.arc(len + 3, 0, 2.5, 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = '#fff3c4'; ctx.fillRect(len + 2, -0.5, 2, 1);
                }
                ctx.restore();
            }
            // the soldier leaning into the open window: an outlined helmet straddling the sill
            const hy = wd.side < 0 ? ey - 1 : ey - 2;
            ctx.fillStyle = '#0d1117'; ctx.fillRect(wd.x - 2, hy - 1, 5, 4);
            ctx.fillStyle = p.havoc ? '#4a5a6a' : '#5f6f4e'; ctx.fillRect(wd.x - 1, hy, 3, 2);
            ctx.fillStyle = p.havoc ? '#8aa0b4' : '#8a9a74'; ctx.fillRect(wd.x - 1, hy, 1, 1);
        }
    },

    // turret frame (gun ring centre = 0,0, gun along +X): the gunner standing in the ring behind the .50 cal
    drawHumveeGunner(ctx, ent) {
        const g = this.humveeGunner(ent);
        if (!g) return;
        const key = g.havoc ? 'veh_humvee_gunner_havoc' : 'veh_humvee_gunner';
        if (!SpriteBank[key]) {
            const P = { k: '#0d1117', O: g.havoc ? '#2c3846' : '#36422c', o: g.havoc ? '#3f5163' : '#4d5c3d', H: g.havoc ? '#4a5a6a' : '#56654a', h: g.havoc ? '#6d8093' : '#748565', s: '#c69c6d' };
            const rows = [
                '...kkkk.....',
                '..kOooOkkkk.',
                '.kOoooOooosk',
                '.kOHHHHkkkk.',
                '.kOHhhHk....',
                '.kOHhhHk....',
                '.kOHHHHkkkk.',
                '.kOoooOooosk',
                '..kOooOkkkk.',
                '...kkkk.....'
            ];
            SpriteBank[key] = createPixelCanvas(12, 10, (c) => {
                rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const col = P[row[x]]; if (col) { c.fillStyle = col; c.fillRect(x, y, 1, 1); } } });
            });
        }
        const spr = SpriteBank[key];
        ctx.drawImage(spr, -8, -5);
    },

    // selection card readout (compact chips + DETAILS line)
    humveeCardHtml(ent) {
        const c = this.humveeCrew(ent);
        const n = c.windows.filter(Boolean).length;
        const down = !!ent.windowsDown;
        return `<span style="color:${c.gunner ? '#7ee787' : '#ff7b72'}">${c.gunner ? '.50 CAL MANNED' : 'NO GUNNER — .50 CAL SILENT'}</span>` +
            `<span style="color:${down ? '#ffa657' : '#79c0ff'}">WINDOWS ${down ? 'DOWN' : 'UP'}</span>` +
            `<span class="xd">WINDOW GUNNERS ${n}/3 (${HUMVEE_CREW.windows.map((w, i) => w.key + (c.windows[i] ? '✓' : '–')).join(' ')})${down ? ' · FIRING AT WILL' : ' · LOWER THE WINDOWS [G] TO FIRE'}</span>`;
    }
});
