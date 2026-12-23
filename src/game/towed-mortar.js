'use strict';
// TOWED MORTAR (owner request after the Humvee crew update; still V14)
// ---------------------------------------------------------------------------------------------------------------
// The M120 Heavy Towed Mortar (VEHICLE_DEFS.mortar, Motor Pool [O], needs the Armory) is a field piece with NO engine:
// • It only moves when a Humvee or a supply truck (M977 / HEMTT / M548) TOWS it: select the vehicle → HITCH MORTAR [K]
//   and click the piece (or right-click the piece with the vehicle selected). The vehicle drives to it and hitches it;
//   from then on the mortar follows behind the vehicle as a trailer (`ent.towId` on the vehicle, `towedBy` on the
//   mortar). UNHITCH [K] (on either) leaves it where it stands; it needs MORTAR.setupTime seconds to set up before it
//   can fire. A towing vehicle cannot board a transport or a train. If the tow vehicle is destroyed the mortar stays.
//   Move / attack orders given to the mortar itself are refused (it has no crew to push it around).
// • Weaker than the Howitzer: 70 damage, 50 px splash (V15 fixes: back to the original after the V15 balance halving), one round every 3.6 s, wider dispersion (×1.3, and unlike the
//   howitzer's capped curve it keeps growing over its whole range — up to MORTAR.dispersionMax at the mission limit),
//   local automatic range 680 px (owner fix: doubled from 340; the howitzer: 155mm, 420 px) and LIMITED AMMUNITION — 30 bombs (`ammo.mortar`), refilled by
//   supply vehicles / the HQ like any other ammunition. No bombs = no fire.
// • The artillery's actions: BARRAGE LOOP [G] / SINGLE SALVO [F] (main map, within the local range; right-click = loop),
//   CEASE FIRE [C], HOLD FIRE (no automatic engagement), ALLOW FRIENDLY FIRE [Y] (automatic shots skip targets whose
//   blast would reach friendlies unless ON — the same rule as the howitzer), TACTICAL MAP [T]: radio-directed fire
//   missions MORTAR SALVO / MORTAR FIRE FOR EFFECT ×4 up to MORTAR.missionRange (the howitzer has no limit there).
//   The rounds are ordinary 'artillery' shells (friendly fire, falloff, city damage, horde reaction all unchanged).
// Saved fields (plain): mortar `towedBy`, `deployT`, `bombardTarget`, `bombardLoop`, `holdFire`, `allowFF`;
// vehicle `towId`; transients `_unsafe`, `_autoTid`, `_autoScanAt`, `_mortarIds`, `_hitchIds` are skipped / rebuilt.
const MORTAR = {
    setupTime: 4,          // s after unhitching before the piece can fire
    missionRange: 2800,    // px — Tactical-Map fire missions (radio coverage still required; owner fix: doubled from 1400)
    dispersionMult: 1.3,   // × the howitzer's UNCAPPED dispersion curve at the same distance (8 + 0.022 px per px)
    dispersionMax: 92,     // px — cap, reached only at the mission limit (≈ 30 px at 680, 50 at 1400, 90 at 2800)
    turnRate: 1.8,         // rad/s the crew swings the piece
    shellSpeed: 330,       // px/s — a slow, high lob
    towers: new Set(['humvee', 'supplytruck', 'heavysupply', 'trackedsupply']),
    eye: 14,               // px from the mortar's centre to its tow eye (+X of the sprite)
    hitchGap: 3,           // px behind the tow vehicle's hull where the hitch sits
    hitchReach: 30,        // px beyond the two radii at which the crew can hitch
    hitchTimeout: 60       // s — a hitch run that cannot reach the piece gives up
};

defineGameMethods({
    isMortar(e) { return !!e && e.type === 'mortar' && e.category === 'vehicle' && e.faction === 'player' && !e._removed; },
    canTowMortar(v) { return !!v && v.category === 'vehicle' && v.faction === 'player' && !v._removed && MORTAR.towers.has(v.type) && !v.isAir; },
    mortarAutoRange() { return VEHICLE_DEFS.mortar.range; },
    // 'towed' / 'setup' / 'ready'
    mortarPhase(m) { return m.towedBy ? 'towed' : ((m.deployT || 0) > 0 ? 'setup' : 'ready'); },
    mortarMuzzle(m) { const a = m.angle || 0; return { x: m.x + Math.cos(a) * 10, y: m.y + Math.sin(a) * 10 - 3 }; },

    // ------------------------------------------------------------------ per frame (from updateFriendlyMobile) ----
    updateMortar(m, dt) {
        m.vx = 0; m.vy = 0;   // no engine: only the tow moves it (updateTowing)
        if (m.state !== 'idle') { m.state = 'idle'; m.targetPos = null; m.targetId = null; }
        if (m.orders && m.orders.length) m.orders = [];
        if (m.towedBy) {
            const v = this.getEntityById(m.towedBy);
            if (!v || v._removed || v.hp <= 0 || v.towId !== m.id) { this.detachMortar(m, true); }
            else {
                const ms = this.activeMissionFor(m);
                if (ms) { this.finishMission(ms, 'unable'); }
                if (m.bombardTarget) { m.bombardTarget = null; m.bombardLoop = false; }
                m._autoTid = null;
                return;
            }
        }
        if ((m.deployT || 0) > 0) { m.deployT = Math.max(0, m.deployT - dt); return; }
        const aimTo = (x, y) => {
            const want = Math.atan2(y - m.y, x - m.x);
            m.angle = this.rotateToward(m.angle || 0, want, MORTAR.turnRate * dt);
            return this.angleDiff(m.angle, want) <= 0.15;
        };
        // 1. a radio-directed fire mission
        const mission = this.activeMissionFor(m);
        if (mission) {
            if (!this.hasAmmo(m)) { this.finishMission(mission, 'unable'); this.onOutOfAmmo(m); return; }
            const ok = aimTo(mission.x, mission.y);
            if (ok && m.cooldown <= 0 && this.weaponReady(m)) {
                const mp = this.missionAimPoint(mission);
                this.fireMortarRound(m, mp.x, mp.y, mission);
                mission.fired = (mission.fired || 0) + 1;
                mission.status = mission.fired >= mission.rounds ? 'firing' : 'reloading';
                mission.lastShotAt = this.elapsedTime;
                if (mission.fired >= mission.rounds) mission.allFired = true;
                else if (!this.hasAmmo(m)) { mission.allFired = true; mission.rounds = mission.fired; }   // out of bombs mid-mission
            } else mission.status = mission.fired ? 'reloading' : 'firing';
            return;
        }
        // 2. a local bombardment order (barrage loop / single salvo)
        if (m.bombardTarget) {
            const t = m.bombardTarget;
            if (Math.hypot(t.x - m.x, t.y - m.y) > this.mortarAutoRange()) { m.bombardTarget = null; m.bombardLoop = false; this.updateSelectionUI(); return; }
            if (!this.hasAmmo(m)) { m.bombardTarget = null; m.bombardLoop = false; this.onOutOfAmmo(m); this.updateSelectionUI(); return; }
            if (aimTo(t.x, t.y) && m.cooldown <= 0 && this.weaponReady(m)) {
                this.fireMortarRound(m, t.x, t.y);
                if (!m.bombardLoop) { m.bombardTarget = null; this.updateSelectionUI(); }
            }
            return;
        }
        // 3. automatic defence (Hold Fire OFF), visible enemies inside the local range; Allow Friendly Fire OFF skips any
        //    target whose blast (splash + dispersion) would reach friendlies — the howitzer's rule
        if (m.holdFire || !this.hasAmmo(m)) { m._autoTid = null; return; }
        const range = this.mortarAutoRange(), now = this.elapsedTime;
        if (!m._unsafe) m._unsafe = {};
        const safe = (e) => {
            const until = m._unsafe[e.id];
            if (until && until > now) return false;
            if (until) delete m._unsafe[e.id];
            if (Math.hypot(e.x - m.x, e.y - m.y) < 60) return false;   // never on top of its own crew
            if (m.allowFF) return true;
            const R = (m.splash || 0) + this.artilleryDispersion(Math.hypot(e.x - m.x, e.y - m.y), m);
            if (this.blastThreatensFriendly(e.x, e.y, R)) { m._unsafe[e.id] = now + FIRE_SUPPORT.unsafeMemory; return false; }
            return true;
        };
        let target = m._autoTid ? this.getEntityById(m._autoTid) : null;
        if (target && (target.hp <= 0 || target._removed || !this.areHostile('player', target.faction) || Math.hypot(target.x - m.x, target.y - m.y) > range || !this.isEntityVisible(target) || (target.canFly && !target.landed))) target = null;
        if (!target && now >= (m._autoScanAt || 0)) {
            m._autoScanAt = now + 0.3 + Math.random() * 0.1;
            target = this.findNearestEnemy(m.x, m.y, range, false, e => !(e.canFly && !e.landed) && safe(e));
        }
        if (target && m.cooldown <= 0 && !safe(target)) { target = null; m._autoScanAt = 0; }
        m._autoTid = target ? target.id : null;
        if (target && aimTo(target.x, target.y) && m.cooldown <= 0 && this.weaponReady(m)) this.fireMortarRound(m, target.x, target.y);
    },

    // one 120mm bomb: ammunition, cooldown, flash, recoil, real impact point (dispersion); tagged with its mission
    fireMortarRound(m, tx, ty, mission = null) {
        if (!this.hasAmmo(m)) { this.onOutOfAmmo(m); return null; }
        this.useAmmo(m, 'mortar');
        this.statAdd('shells', 1);
        const ip = this.artilleryImpactPoint(m, tx, ty);
        m.cooldown = m.fireRate;
        m.muzzleFlash = 0.14;
        m.recoilAt = this.elapsedTime;
        this.fireProjectile(m, ip.x, ip.y, 'artillery', { origin: this.mortarMuzzle(m), targetId: null, speed: MORTAR.shellSpeed });
        const p = this.projectiles[this.projectiles.length - 1];
        if (p && mission) p.missionId = mission.id;
        return ip;
    },

    // ------------------------------------------------------------------ orders -----------------------------------
    selectedMortars() { return this.entities.filter(e => this.selectedIds.has(e.id) && this.isMortar(e)); },

    startMortarTargeting(mortars, loop) {
        const mode = loop ? 'mortar_loop' : 'mortar_once';
        if (this.targetingMode === mode) { this.targetingMode = null; this._mortarIds = null; this.updateCommandGrid(); return; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this.targetingMode = mode;
        this._mortarIds = mortars.map(m => m.id);
        this.showRadio(loop ? 'CLICK THE TARGET AREA FOR A CONTINUOUS MORTAR BARRAGE (WITHIN THE LOCAL RANGE) · Q CANCELS.' : 'CLICK THE TARGET AREA FOR ONE MORTAR ROUND (WITHIN THE LOCAL RANGE) · Q CANCELS.');
        this.updateCommandGrid();
    },

    confirmMortarBombardment(wx, wy) {
        const loop = this.targetingMode === 'mortar_loop';
        const ms = (this._mortarIds || []).map(id => this.getEntityById(id)).filter(m => this.isMortar(m));
        this.targetingMode = null; this._mortarIds = null;
        if (ms.length && this.assignMortarBombardment(ms, wx, wy, loop) > 0) {
            this.pings.push({ x: wx, y: wy, color: '#ffa657', life: 0.7, maxLife: 0.7 });
            sfx.playRadioAck('confirm');
            this.showRadio(loop ? 'MORTAR LOCKED ON A CONTINUOUS BARRAGE — CEASE FIRE [C] TO STOP.' : 'MORTAR: ONE ROUND ON THE WAY.');
        }
        this.updateCommandGrid(); this.updateSelectionUI();
    },

    // Main-map bombardment (G / F / right-click): only pieces that are set up, loaded and within their local range
    assignMortarBombardment(mortars, wx, wy, loop) {
        const ok = [], why = [];
        for (const m of mortars) {
            const ph = this.mortarPhase(m);
            if (ph === 'towed') { why.push('TOWED — UNHITCH IT FIRST'); continue; }
            if (!this.hasAmmo(m)) { why.push('OUT OF MORTAR BOMBS'); continue; }
            if (Math.hypot(wx - m.x, wy - m.y) > this.mortarAutoRange()) { why.push(`BEYOND THE LOCAL RANGE (${Math.round(this.mortarAutoRange() / TILE_SIZE)} TILES) — USE A FIRE MISSION ON THE TACTICAL MAP [TAB]`); continue; }
            const ms = this.activeMissionFor(m); if (ms) this.finishMission(ms, 'cancelled');
            m.bombardTarget = { x: wx, y: wy }; m.bombardLoop = !!loop;
            ok.push(m);
        }
        if (why.length) { sfx.playRadioAck('alert'); this.showRadio(`💣 ${why.length} MORTAR${why.length > 1 ? 'S' : ''} CANNOT FIRE: ${why[0]}.`); }
        return ok.length;
    },

    mortarCeaseFire(mortars) {
        mortars.forEach(m => { m.bombardTarget = null; m.bombardLoop = false; });
        this.showRadio('MORTAR CEASED FIRE.');
        this.updateSelectionUI(); this.updateCommandGrid();
    },

    toggleMortarHoldFire(mortars) {
        if (!mortars.length) return;
        const on = !mortars.every(m => m.holdFire);
        mortars.forEach(m => { m.holdFire = on; if (on) m._autoTid = null; });
        sfx.playRadioAck('select');
        this.showRadio(on ? `🛑 HOLD FIRE ON — ${mortars.length} MORTAR(S) FIRE ONLY ON ORDERS AND FIRE MISSIONS.`
                          : `💣 HOLD FIRE OFF — ${mortars.length} MORTAR(S) ENGAGE VISIBLE ENEMIES WITHIN ${Math.round(this.mortarAutoRange() / TILE_SIZE)} TILES.`);
        this.updateSelectionUI(); this.updateCommandGrid();
    },

    toggleMortarFF(mortars) {
        if (!mortars.length) return;
        const on = !mortars.every(m => m.allowFF);
        mortars.forEach(m => { m.allowFF = on; m._unsafe = {}; m._autoTid = null; });
        sfx.playRadioAck(on ? 'alert' : 'select');
        this.showRadio(on ? '⚠ ALLOW FRIENDLY FIRE ON — THE MORTAR FIRES AUTOMATICALLY EVEN WHEN FRIENDLIES ARE IN THE BLAST AREA.'
                          : '🛡 ALLOW FRIENDLY FIRE OFF — AUTOMATIC MORTAR ROUNDS THAT WOULD ENDANGER FRIENDLIES ARE SKIPPED.');
        this.updateSelectionUI(); this.updateCommandGrid();
    },

    // ------------------------------------------------------------------ towing -----------------------------------
    startHitchTargeting(vehicles) {
        if (this.targetingMode === 'hitch') { this.targetingMode = null; this._hitchIds = null; this.updateCommandGrid(); return; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this.targetingMode = 'hitch';
        this._hitchIds = vehicles.map(v => v.id);
        this.showRadio('🔗 CLICK THE MORTAR TO HITCH (OR RIGHT-CLICK IT WITH THE VEHICLE SELECTED) · Q CANCELS.');
        this.updateCommandGrid();
    },

    mortarAt(wx, wy) {
        let best = null, bd = Infinity;
        for (const e of this.entities) {
            if (!this.isMortar(e)) continue;
            const d = Math.hypot(e.x - wx, e.y - wy);
            if (d <= e.radius + 12 && d < bd) { bd = d; best = e; }
        }
        return best;
    },

    confirmHitchClick(wx, wy, queue) {
        const vehicles = (this._hitchIds || []).map(id => this.getEntityById(id)).filter(v => this.canTowMortar(v) && !v.towId);
        const m = this.mortarAt(wx, wy);
        if (!m) { sfx.playRadioAck('alert'); this.showRadio('🔗 CLICK A MORTAR (RIGHT-CLICK TO CANCEL).'); return; }
        this.targetingMode = null; this._hitchIds = null;
        this.orderHitch(vehicles, m, queue);
        this.updateCommandGrid();
    },

    // the nearest free vehicle of the list goes for the piece (one tow per mortar)
    orderHitch(vehicles, m, queue) {
        if (m.towedBy) { sfx.playRadioAck('alert'); this.showRadio('🔗 THAT MORTAR IS ALREADY BEING TOWED.'); return false; }
        const free = vehicles.filter(v => this.canTowMortar(v) && !v.towId).sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y));
        if (!free.length) { sfx.playRadioAck('alert'); this.showRadio('🔗 ONLY A HUMVEE OR A SUPPLY TRUCK THAT IS NOT TOWING ALREADY CAN HITCH A MORTAR.'); return false; }
        const n = this.issueOrders([free[0]], { kind: 'hitch', targetId: m.id }, queue);
        sfx.playRadioAck(n || queue ? 'confirm' : 'alert');
        if (n || queue) this.showRadio(`🔗 ${free[0].name.toUpperCase()} ${queue ? 'WILL HITCH' : 'MOVING TO HITCH'} ${m.name.toUpperCase()}.`);
        return true;
    },

    // order kind 'hitch' (command-queue.js applyOrder)
    applyHitchOrder(u, o) {
        if (!this.canTowMortar(u) || u.towId) return false;
        const m = this.getEntityById(o.targetId);
        if (!this.isMortar(m) || m.towedBy) return false;
        u.state = 'hitch'; u.targetId = m.id; u.targetPos = null; u._hitchT = 0;
        return true;
    },

    updateHitchRun(u, dt) {
        const m = this.getEntityById(u.targetId);
        const end = (msg) => { u.state = 'idle'; u.targetId = null; u._hitchT = 0; if (msg && this.selectedIds.has(u.id)) this.showRadio(msg); };
        if (!this.isMortar(m) || m.towedBy || u.towId) { end(null); return false; }
        u._hitchT = (u._hitchT || 0) + dt;
        if (u._hitchT > MORTAR.hitchTimeout) { end(`🔗 ${u.name.toUpperCase()}: COULD NOT REACH THE MORTAR.`); return true; }
        if (Math.hypot(m.x - u.x, m.y - u.y) <= u.radius + m.radius + MORTAR.hitchReach) {
            this.attachMortar(u, m);
            end(null);
            return true;
        }
        const ex = m.x + Math.cos(m.angle || 0) * (MORTAR.eye + u.radius), ey = m.y + Math.sin(m.angle || 0) * (MORTAR.eye + u.radius);
        this.moveEntityToward(u, ex, ey, dt);
        return true;
    },

    attachMortar(v, m) {
        v.towId = m.id; m.towedBy = v.id; m.deployT = 0;
        m.bombardTarget = null; m.bombardLoop = false; m._autoTid = null;
        const ms = this.activeMissionFor(m); if (ms) this.finishMission(ms, 'cancelled');
        sfx.playGateToggle(false);
        this.showRadio(`🔗 ${m.name.toUpperCase()} HITCHED TO ${v.name.toUpperCase()} — UNHITCH [K] TO SET IT UP.`);
        this.updateCommandGrid(); this.updateSelectionUI();
    },

    // quiet = the tow vehicle was lost
    detachMortar(m, quiet = false) {
        const v = m.towedBy ? this.getEntityById(m.towedBy) : null;
        if (v && v.towId === m.id) v.towId = null;
        m.towedBy = null;
        m.deployT = MORTAR.setupTime;
        m.vx = 0; m.vy = 0;
        if (!quiet) { sfx.playRadioAck('confirm'); this.showRadio(`🔗 ${m.name.toUpperCase()} UNHITCHED — SETTING UP (${MORTAR.setupTime} s).`); }
        else if (this.selectedIds.has(m.id)) this.showRadio(`🔗 ${m.name.toUpperCase()} LOST ITS TOW VEHICLE — SETTING UP WHERE IT STANDS.`);
        this.updateCommandGrid(); this.updateSelectionUI();
    },

    // UNHITCH [K] — selection may hold tow vehicles and / or mortars
    unhitchSelected(list) {
        const done = new Set();
        for (const e of list) {
            const m = this.isMortar(e) ? e : (e.towId ? this.getEntityById(e.towId) : null);
            if (m && m.towedBy && !done.has(m.id)) { done.add(m.id); this.detachMortar(m); }
        }
    },

    // after the coast pass (game.js): every towed mortar follows its vehicle as a trailer — the tow eye sits on the
    // vehicle's rear hitch, the piece trails behind it (no teleport: it swings around the hitch as the vehicle turns)
    updateTowing(dt) {
        for (const v of this.nonZombieEntities()) {   // Optimization pass: only the player's vehicles tow
            if (!v.towId || v.category !== 'vehicle') continue;
            const m = this.getEntityById(v.towId);
            if (!m || m._removed || m.towedBy !== v.id) { v.towId = null; continue; }
            const a = v.angle || 0;
            const hx = v.x - Math.cos(a) * (v.radius + MORTAR.hitchGap), hy = v.y - Math.sin(a) * (v.radius + MORTAR.hitchGap);
            let dx = hx - m.x, dy = hy - m.y, d = Math.hypot(dx, dy);
            if (d < 0.01) { dx = Math.cos(a); dy = Math.sin(a); d = 1; }
            const nx = hx - (dx / d) * MORTAR.eye, ny = hy - (dy / d) * MORTAR.eye;
            const moved = Math.hypot(nx - m.x, ny - m.y);
            m.x = nx; m.y = ny; m.angle = Math.atan2(dy, dx);
            m.vx = 0; m.vy = 0; m._physFrame = this.frameStamp;
            m._fs = dt > 0 ? moved / dt : 0; m._odo = (m._odo || 0) + moved;
        }
    },

    // ------------------------------------------------------------------ UI -----------------------------------
    mortarCommandSlots(selected, place, slots) {
        const mortars = selected.filter(e => this.isMortar(e));
        const towers = selected.filter(e => this.canTowMortar(e));
        const onlyMortars = mortars.length > 0 && selected.every(e => this.isMortar(e));
        if (mortars.length) {
            const tiles = Math.round(this.mortarAutoRange() / TILE_SIZE);
            const ammo = mortars.reduce((s, m) => s + Math.floor((m.ammo && m.ammo.mortar) || 0), 0);
            const ammoMax = mortars.reduce((s, m) => s + ((m.ammoMax && m.ammoMax.mortar) || 0), 0);
            const anyReady = mortars.some(m => this.mortarPhase(m) !== 'towed' && this.hasAmmo(m));
            place(2, {
                icon: 'barrage', label: 'BARRAGE LOOP', hotkey: 'G',
                title: 'Continuous mortar barrage', cost: `Within ${tiles} tiles · ${ammo}/${ammoMax} bombs`,
                desc: `Bombards a point inside the local range (${tiles} tiles) one round per reload until CEASE FIRE or the bombs run out (right-click the map does the same). Longer shots: a fire mission on the Tactical Map [T] (up to ${Math.round(MORTAR.missionRange / TILE_SIZE)} tiles).`,
                active: this.targetingMode === 'mortar_loop', disabled: !anyReady && this.targetingMode !== 'mortar_loop',
                action: () => this.startMortarTargeting(mortars, true)
            });
            place(3, {
                icon: 'salvo', label: 'SINGLE SALVO', hotkey: 'F',
                title: 'One mortar round', cost: `Within ${tiles} tiles · ${ammo}/${ammoMax} bombs`,
                desc: `Fires ONE 120mm bomb at the clicked point inside the local range (${tiles} tiles). Weaker and less accurate than the 155mm howitzer.`,
                active: this.targetingMode === 'mortar_once', disabled: !anyReady && this.targetingMode !== 'mortar_once',
                action: () => this.startMortarTargeting(mortars, false)
            });
            place(4, {
                icon: 'cease_fire', label: 'CEASE FIRE', hotkey: 'C', title: 'Stop the barrage', cost: 'Hotkey: C',
                desc: 'Cancels the barrage / salvo order; the piece returns to automatic defence (unless HOLD FIRE is on).',
                disabled: !mortars.some(m => m.bombardTarget),
                action: () => this.mortarCeaseFire(mortars)
            });
            const allHold = mortars.every(m => m.holdFire);
            const hf = {
                icon: allHold ? 'hold_fire_on' : 'hold_fire_off', label: `HOLD FIRE: ${allHold ? 'ON' : (mortars.some(m => m.holdFire) ? 'MIXED' : 'OFF')}`, hotkey: onlyMortars ? 'H' : 'N',
                title: 'Hold Fire ' + (allHold ? 'ON' : 'OFF'),
                cost: allHold ? 'No automatic engagement — orders & fire missions only' : `Automatic engagement within ${tiles} tiles`,
                desc: 'OFF: the mortar engages visible enemies inside its local range by itself (friendly fire is the separate switch). ON: it only fires on BARRAGE / SALVO orders and Tactical-Map fire missions.',
                active: allHold, action: () => this.toggleMortarHoldFire(mortars)
            };
            if (onlyMortars && slots) slots[1] = hf;   // a lone mortar has no use for HOLD POSITION: the howitzer's HOLD FIRE [H] takes its place
            else place(5, hf);
            const allFF = mortars.every(m => m.allowFF);
            place(6, {
                icon: allFF ? 'ff_on' : 'ff_off', cat: allFF ? 'danger' : 'support', label: `FRIENDLY FIRE: ${allFF ? 'ON' : (mortars.some(m => m.allowFF) ? 'MIXED' : 'OFF')}`, hotkey: 'Y',
                title: 'Allow Friendly Fire ' + (allFF ? 'ON' : 'OFF'),
                cost: allFF ? 'Automatic rounds ignore friendlies in the blast area — RISKY' : 'Automatic rounds that would hit friendlies are skipped',
                desc: 'Same rule as the howitzer: OFF (default) skips automatic shots whose blast (splash + dispersion) would reach friendly troops, vehicles or structures. Orders and fire missions are unchanged.',
                active: allFF, action: () => this.toggleMortarFF(mortars)
            });
            place(7, {
                icon: 'tacmap', label: 'TACTICAL MAP', hotkey: 'T',
                title: 'Open the Tactical Operations Map', cost: `Fire missions up to ${Math.round(MORTAR.missionRange / TILE_SIZE)} tiles · radio coverage needed`,
                desc: 'Select the mortar on the Tactical Map, pick MORTAR SALVO or MORTAR FIRE FOR EFFECT ×4 and click coordinates a radio operator can see.',
                active: !!this.tacOpen, action: () => this.toggleTacticalMap()
            });
            if (mortars.some(m => m.towedBy)) place(8, {
                icon: 'unhitch', label: 'UNHITCH', hotkey: 'K', title: 'Unhitch and set up',
                cost: `Set-up ${MORTAR.setupTime} s`, desc: 'Leaves the mortar where it stands; the crew sets it up and it can fire again.',
                action: () => this.unhitchSelected(mortars)
            });
        }
        if (towers.length) {
            const towing = towers.filter(v => v.towId);
            if (towing.length) place(12, {
                icon: 'unhitch', label: 'UNHITCH MORTAR', hotkey: 'K', title: 'Unhitch the towed mortar',
                cost: `${towing.length} towing · set-up ${MORTAR.setupTime} s`, desc: 'Drops the towed mortar where it stands; it needs a few seconds to set up before it can fire.',
                action: () => this.unhitchSelected(towing)
            });
            else if (this.entities.some(e => this.isMortar(e) && !e.towedBy)) place(12, {
                icon: 'hitch', label: 'HITCH MORTAR', hotkey: 'K', title: 'Hitch a towed mortar',
                cost: 'Click the mortar (or right-click it)', desc: 'The vehicle drives to the mortar and hitches it; the piece then follows it as a trailer. A towing vehicle cannot board a transport or a train.',
                active: this.targetingMode === 'hitch', action: () => this.startHitchTargeting(towers)
            });
        }
    },

    mortarStatusParts(ent) {
        const out = [];
        if (this.isMortar(ent)) {
            const ph = this.mortarPhase(ent);
            const tow = ph === 'towed' ? this.getEntityById(ent.towedBy) : null;
            out.push(ph === 'towed' ? `<span style="color:#79c0ff">🔗 TOWED${tow ? ' BY ' + tow.name.toUpperCase() : ''}</span>`
                : (ph === 'setup' ? `<span style="color:#f2cc60">SETTING UP ${Math.ceil(ent.deployT)}s</span>` : '<span class="xd" style="color:#7ee787">SET UP</span>'));
            const ms = this.activeMissionFor(ent);
            if (ms) out.push(`<span style="color:#ffb547">📻 MISSION ${ms.id} ${ms.fired || 0}/${ms.rounds}</span>`);
            else if (ent.bombardTarget) out.push(`<span style="color:#ffa657">💣 ${ent.bombardLoop ? 'BARRAGE' : 'SALVO'} ${this.formatGrid(ent.bombardTarget.x, ent.bombardTarget.y)}</span>`);
            if (ent.holdFire) out.push('<span style="color:#8b949e">HOLD FIRE</span>');
            if (ent.allowFF) out.push('<span style="color:#ff7b72">FF ON</span>');
        } else if (ent.towId) {
            const m = this.getEntityById(ent.towId);
            if (m) out.push(`<span style="color:#79c0ff">🔗 TOWING ${m.name.toUpperCase()}</span>`);
        } else if (ent.state === 'hitch') out.push('<span style="color:#79c0ff">🔗 GOING TO HITCH</span>');
        return out;
    },

    // render (vehicle branch of render-entities.js): the sprite for the phase, then the tube on the deployed piece
    mortarSprite(ent) { return ent.towedBy ? SpriteBank.veh_mortar : SpriteBank.veh_mortar_set; },
    drawMortarDetail(ctx, ent) {
        if (ent.towedBy) return;
        const rec = ent.recoilAt !== undefined && ent.recoilAt !== null ? Math.max(0, 1 - (this.elapsedTime - ent.recoilAt) / 0.5) : 0;
        const kick = rec > 0 ? Math.round(3 * rec * rec) : 0;
        const setup = (ent.deployT || 0) > 0 ? Math.min(1, ent.deployT / MORTAR.setupTime) : 0;
        const len = Math.round(17 * (1 - 0.6 * setup));
        const x0 = -6 - kick;
        ctx.fillStyle = '#0d1117'; ctx.fillRect(x0 - 1, -3, len + 2, 6);
        ctx.fillStyle = '#4b5a3a'; ctx.fillRect(x0, -2, len, 4);
        ctx.fillStyle = '#6c7f50'; ctx.fillRect(x0, -2, len, 1);
        ctx.fillStyle = '#33402a'; ctx.fillRect(x0, 1, len, 1);
        ctx.fillStyle = '#1b1f24'; ctx.fillRect(x0 + len - 2, -1, 2, 2);   // muzzle bore
        if (ent.muzzleFlash > 0) {
            ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(x0 + len + 3, 0, 5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = 'rgba(230, 230, 230, 0.5)'; ctx.beginPath(); ctx.arc(x0 + len + 7, 0, 7, 0, Math.PI * 2); ctx.fill();
        }
    },

    // main-map overlay: local range of a selected mortar, its barrage point, and the tow link
    renderMortarOverlay(ctx) {
        for (const id of this.selectedIds) {
            const m = this.getEntityById(id);
            if (!this.isMortar(m)) continue;
            ctx.strokeStyle = m.towedBy ? 'rgba(255, 181, 71, 0.18)' : 'rgba(255, 181, 71, 0.45)'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]);
            ctx.beginPath(); ctx.arc(m.x, m.y, this.mortarAutoRange(), 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
            if (m.bombardTarget) {
                const t = m.bombardTarget;
                ctx.strokeStyle = '#ffa657'; ctx.beginPath(); ctx.arc(t.x, t.y, m.splash || 25, 0, Math.PI * 2); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(t.x - 7, t.y); ctx.lineTo(t.x + 7, t.y); ctx.moveTo(t.x, t.y - 7); ctx.lineTo(t.x, t.y + 7); ctx.stroke();
            }
        }
        if (this.targetingMode === 'mortar_loop' || this.targetingMode === 'mortar_once') {
            const mx = this.mouseWorld.x, my = this.mouseWorld.y;
            const ms = (this._mortarIds || []).map(id => this.getEntityById(id)).filter(m => this.isMortar(m));
            const inR = ms.some(m => Math.hypot(mx - m.x, my - m.y) <= this.mortarAutoRange());
            for (const m of ms) { ctx.strokeStyle = 'rgba(255, 166, 87, 0.4)'; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.arc(m.x, m.y, this.mortarAutoRange(), 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
            ctx.strokeStyle = inR ? '#ffa657' : '#ff7b72'; ctx.fillStyle = inR ? 'rgba(255, 120, 50, 0.12)' : 'rgba(255, 60, 60, 0.1)'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(mx, my, VEHICLE_DEFS.mortar.splash, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = ctx.strokeStyle;
            ctx.fillText(inR ? `MORTAR ${this.targetingMode === 'mortar_loop' ? 'BARRAGE' : 'SALVO'} · CLICK TO FIRE` : 'OUT OF LOCAL RANGE — USE THE TACTICAL MAP', mx - 90, my - 58);
        }
        if (this.targetingMode === 'hitch') {
            const m = this.mortarAt(this.mouseWorld.x, this.mouseWorld.y);
            if (m) { ctx.strokeStyle = '#79c0ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(m.x, m.y, m.radius + 8, 0, Math.PI * 2); ctx.stroke(); }
        }
    }
});
