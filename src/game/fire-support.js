'use strict';
// V11: TACTICAL FIRE SUPPORT — artillery rebalance, radio-directed fire missions, friendly fire & Hold Fire
// ---------------------------------------------------------------------------------------------------------------
// • Two ranges per howitzer: AUTOMATIC ATTACK RANGE (BUILDING_DEFS.artillery.autoRange, short, visible targets only)
//   and MAXIMUM FIRE MISSION RANGE (BUILDING_DEFS.artillery.range, only through a Tactical Map fire mission whose
//   coordinates lie inside the view range of a unit with an EQUIPPED Radio). Right-click / [F] / [G] bombardment
//   orders stay but are limited to the automatic range — they can no longer reach across the map.
// • Accuracy falls off with distance: every shell lands inside a dispersion disc that grows with the firing
//   distance; damage is always computed at the real impact point (Update 10.1 falloff).
// • Friendly fire: artillery shells and the cruise missile hurt the player's own troops, vehicles and structures
//   (and allied survivors) with the same falloff, armour and knockback rules — once per explosion.
// • Hold Fire (per battery): ON = no automatic engagement, fire missions still work. OFF = automatic engagement in
//   the local radius, skipping shots whose expected blast area would touch a friendly BUILDING (never troops).
//   V14: per-battery Allow Friendly Fire (`bld.allowFF`, default OFF = also skips shots endangering friendly troops /
//   vehicles / train cars / survivors; ON = skips nothing). Missions and manual salvos are unaffected.
// • Fire missions (`this.fireMissions`): created by the Tactical Map, executed by the weapon's own firing cycle
//   (artillery: one shell per reload; silo: the existing cruise missile), with live status & impact feedback.
const FIRE_SUPPORT = {
    accuracy: { base: 8, perPx: 0.022, max: 46 },   // dispersion radius (px) = min(max, base + perPx * distance): a bit worse far out, never wild
    barrageRounds: 6,                          // "fire for effect" mission length
    areaSpread: 56,                            // px — spread patterns: each shell / missile scatters inside this radius of its aim point
    patternSpacing: 1.7,                       // × areaSpread between neighbouring aim points (zones overlap: no gaps in the sheaf)
    markerLinger: 8,                           // s a finished mission marker stays visible
    unsafeMemory: 1.5,                         // s an unsafe automatic target is skipped before being re-checked
    friendlyFireWeapons: new Set(['artillery', 'missile', 'strafe']),   // + the A-10 gun run
    missileRange: 4000,                        // px — fallback when BUILDING_DEFS.silo.range is missing (main-map click range)
    missileFlight: 2.3                         // s — V13: flight time up to missileRange; farther tactical strikes keep that speed
};
// Fire mission kinds (one list; the Tactical Map builds its command buttons from it)
const FIRE_MISSION_KINDS = [
    { key: 'arty_salvo',   weapon: 'artillery', label: 'SINGLE SALVO',        rounds: 1, icon: 'salvo', desc: 'One 155mm shell on the designated coordinates.' },
    { key: 'arty_barrage', weapon: 'artillery', label: 'FIRE FOR EFFECT ×6',  rounds: 6, icon: 'barrage', desc: 'Six shells, one per reload, walking the dispersion pattern over the target.' },
    { key: 'missile',      weapon: 'silo',      label: 'CRUISE MISSILE',      rounds: 1, icon: 'missile', desc: `Tactical Cruise Missile strike (${MISSILE_LAUNCH_FUEL} fuel, 155 px blast).` },
    // Towed mortar: radio-directed missions up to MORTAR.missionRange (towed-mortar.js)
    { key: 'mortar_salvo',   weapon: 'mortar', label: 'MORTAR SALVO',            rounds: 1, icon: 'salvo',   desc: 'One 120mm mortar bomb on the designated coordinates (mortar mission range limit applies).' },
    { key: 'mortar_barrage', weapon: 'mortar', label: 'MORTAR FIRE FOR EFFECT ×4', rounds: 4, icon: 'barrage', desc: 'Four 120mm mortar bombs, one per reload (each uses one bomb of the piece\'s limited ammunition).' }
];

defineGameMethods({
    // ------------------------------------------------------------------ ranges & accuracy -----------------------
    artilleryAutoRange(bld) { return bld && bld.type === 'mortar' ? this.mortarAutoRange() : (BUILDING_DEFS.artillery.autoRange || 420); },   // towed mortar: its own local range
    // radio-directed fire missions have no range limit — the only artillery range is the local automatic one
    artilleryMaxRange(bld) { return Infinity; },
    siloMaxRange(bld) { return BUILDING_DEFS.silo.range || FIRE_SUPPORT.missileRange; },

    // V13: `tactical` = a fire mission designated on the Tactical Map. A silo has NO range limit there (radio coverage,
    // fuel, cooldown and the world bounds still apply); the classic main-map / minimap missile click keeps siloMaxRange.
    weaponMaxRange(w, tactical = false) {
        if (w.type === 'silo') return tactical ? Infinity : this.siloMaxRange(w);
        if (w.type === 'mortar') return MORTAR.missionRange;   // towed mortar: radio missions are range-limited
        return this.artilleryMaxRange(w);
    },

    // V13: a cruise missile flies at its classic pace (2.3 s for anything up to the old 4000 px range); a longer
    // tactical strike keeps the same cruise speed, so it takes longer to arrive instead of crossing the map instantly
    missileFlightTime(dist) {
        const base = FIRE_SUPPORT.missileFlight, speed = FIRE_SUPPORT.missileRange / base;
        return Math.max(base, dist / speed);
    },

    // V13: a valid target point of the current world (inside the map's bounds)
    worldPointValid(x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        return x >= 0 && y >= 0 && x <= MAP_WIDTH && y <= MAP_HEIGHT;
    },

    // dispersion radius for a shot over `dist` px (V11.3: a battery's fire-control upgrades tighten it)
    artilleryDispersion(dist, bld = null) {
        const raw = FIRE_SUPPORT.accuracy.base + FIRE_SUPPORT.accuracy.perPx * Math.max(0, dist);
        // towed mortar: less accurate than the howitzer, and its spread keeps growing over its whole (long) range —
        // the howitzer's 46 px cap would make every shot past ~1700 px equally accurate
        if (bld && bld.type === 'mortar') return Math.min(MORTAR.dispersionMax, raw * MORTAR.dispersionMult);
        const base = Math.min(FIRE_SUPPORT.accuracy.max, raw);
        return bld && bld.type === 'artillery' ? base * this.artillerySpec(bld).dispersion : base;
    },

    // where a shell aimed at (tx, ty) actually comes down (uniform inside the dispersion disc)
    artilleryImpactPoint(bld, tx, ty) {
        const R = this.artilleryDispersion(Math.hypot(tx - bld.x, ty - bld.y), bld);
        const a = Math.random() * Math.PI * 2, r = R * Math.sqrt(Math.random());
        return { x: tx + Math.cos(a) * r, y: ty + Math.sin(a) * r, R };
    },

    // one 155mm round: cooldown, muzzle flash, recoil, real impact point; tags the shell with its mission.
    // V11.3: a twin-barrel battery (tier 2) fires its two barrels ALTERNATELY — barrel A, then B after half the
    // per-barrel cycle, then A… — so the battery's rate of fire doubles while each barrel keeps its own recoil and
    // the shell leaves the muzzle that fired. This is the only place a howitzer shell is created.
    fireArtilleryRound(bld, tx, ty, mission = null) {
        if (bld.faction === 'player') this.statAdd('shells', 1);   // V13: statistics
        const ip = this.artilleryImpactPoint(bld, tx, ty);
        const spec = this.artillerySpec(bld);
        const barrel = spec.dual ? ((bld.barrel === 1) ? 1 : 0) : 0;
        bld.cooldown = spec.dual ? bld.fireRate / 2 : bld.fireRate;
        bld.muzzleFlash = 0.14;
        bld.flashBarrel = barrel;
        bld.angle = Math.atan2(ip.y - bld.y, ip.x - bld.x);
        if (spec.dual) {
            if (!Array.isArray(bld.recoilAtB)) bld.recoilAtB = [null, null];
            bld.recoilAtB[barrel] = this.elapsedTime;   // only the barrel that fired kicks back
            bld.barrel = 1 - barrel;                      // the other one is next
        } else {
            bld.recoilAt = this.elapsedTime;
            bld.barrel = 0;
        }
        this.fireProjectile(bld, ip.x, ip.y, 'artillery', { origin: this.artilleryMuzzle(bld, barrel) });
        const p = this.projectiles[this.projectiles.length - 1];
        if (p && mission) p.missionId = mission.id;
        return ip;
    },

    // Would a blast of radius R at (x, y) (plus the shot's dispersion) touch a friendly structure?
    blastThreatensFriendlyBuilding(x, y, R) {
        let hit = false;
        this.forEachInRadius(x, y, R + MAX_ENTITY_RADIUS, (e) => {
            if (hit || e.faction !== 'player' || e.category !== 'building') return;
            if (Math.hypot(e.x - x, e.y - y) <= R + (e.radius || 16)) hit = true;
        });
        return hit;
    },

    // V14: Allow Friendly Fire OFF also protects friendly troops, vehicles, train cars and allied survivors (aircraft in
    // the air are never hit by artillery) — one spatial query
    blastThreatensFriendly(x, y, R) {
        let hit = false;
        this.forEachInRadius(x, y, R + MAX_ENTITY_RADIUS, (e) => {
            if (hit || e.hp <= 0 || e._removed || !(e.faction === 'player' || e.faction === 'survivor')) return;
            if (e.canFly && !e.landed) return;
            if (e.category !== 'building' && e.category !== 'unit' && e.category !== 'vehicle' && e.category !== 'survivor' && e.category !== 'traincar' && e.category !== 'droid') return;
            if (e.railFlat) return;   // track / platforms are inert
            if (Math.hypot(e.x - x, e.y - y) <= R + (e.radius || 10)) hit = true;
        });
        return hit;
    },
    toggleAllowFF(blds) {
        const arties = blds.filter(b => b.type === 'artillery' && b.faction === 'player');
        if (!arties.length) return;
        const on = !arties.every(b => b.allowFF);
        arties.forEach(b => { b.allowFF = on; b._unsafe = {}; b._autoTid = null; });
        sfx.playRadioAck(on ? 'alert' : 'select');
        this.showRadio(on ? `⚠ ALLOW FRIENDLY FIRE ON — ${arties.length} BATTERY${arties.length > 1 ? 'S' : ''} WILL FIRE AUTOMATICALLY EVEN WHEN FRIENDLY TROOPS OR STRUCTURES ARE IN THE BLAST AREA.`
                          : `🛡 ALLOW FRIENDLY FIRE OFF — ${arties.length} BATTERY${arties.length > 1 ? 'S' : ''} SKIP${arties.length > 1 ? '' : 'S'} AUTOMATIC SHOTS THAT WOULD ENDANGER FRIENDLY TROOPS, VEHICLES OR STRUCTURES.`);
        this.updateSelectionUI(); this.updateCommandGrid();
    },

    // friendlies (units / vehicles / structures of the player and allied survivors) inside a blast area
    friendliesInBlast(x, y, R) {
        const out = { units: 0, buildings: 0 };
        this.forEachInRadius(x, y, R + MAX_ENTITY_RADIUS, (e) => {
            if (!(e.faction === 'player' || e.faction === 'survivor')) return;
            if (Math.hypot(e.x - x, e.y - y) > R + (e.radius || 10)) return;
            if (e.category === 'building') out.buildings++;
            else if (e.category === 'unit' || e.category === 'vehicle' || e.category === 'survivor' || e.category === 'droid') out.units++;
        });
        return out;
    },

    // ------------------------------------------------------------------ the howitzer's frame --------------------
    updateArtillery(bld, dt) {
        // 1. an assigned fire mission is the battery's job until its rounds are spent
        const mission = this.activeMissionFor(bld);
        if (mission) {
            bld.angle = Math.atan2(mission.y - bld.y, mission.x - bld.x);
            if (bld.cooldown <= 0) {
                const mp = this.missionAimPoint(mission);
                const ip = this.fireArtilleryRound(bld, mp.x, mp.y, mission);
                mission.fired = (mission.fired || 0) + 1;
                mission.status = mission.fired >= mission.rounds ? 'firing' : 'reloading';
                mission.lastShotAt = this.elapsedTime;
                if (mission.fired >= mission.rounds) mission.allFired = true;
                void ip;
            } else mission.status = mission.fired ? 'reloading' : 'firing';
            return;
        }
        // 2. a manual bombardment order from the main map (limited to the automatic range)
        if (bld.bombardTarget) {
            if (Math.hypot(bld.bombardTarget.x - bld.x, bld.bombardTarget.y - bld.y) > this.artilleryAutoRange(bld)) {
                bld.bombardTarget = null; bld.bombardLoop = false;
                this.showRadio(`💣 ${bld.name.toUpperCase()}: TARGET BEYOND LOCAL RANGE — USE THE TACTICAL MAP [TAB] FOR A RADIO-DIRECTED FIRE MISSION.`);
                this.updateSelectionUI();
                return;
            }
            bld.angle = Math.atan2(bld.bombardTarget.y - bld.y, bld.bombardTarget.x - bld.x);
            if (bld.cooldown <= 0) {
                this.fireArtilleryRound(bld, bld.bombardTarget.x, bld.bombardTarget.y);
                if (!bld.bombardLoop) { bld.bombardTarget = null; this.updateSelectionUI(); }
            }
            return;
        }
        // 3. automatic defence (Hold Fire OFF): visible enemies inside the automatic range. V14: Allow Friendly Fire OFF
        //    (default) skips shots whose blast would reach friendly troops, vehicles or structures; ON skips nothing
        //    (structures were always protected before — the battery owner now accepts that risk explicitly).
        //    Fire missions (1.) and local bombardment orders (2.) are unchanged by either switch.
        if (bld.holdFire) return;
        const range = this.artilleryAutoRange(bld);
        const now = this.elapsedTime;
        if (!bld._unsafe) bld._unsafe = {};
        const safe = (e) => {
            const until = bld._unsafe[e.id];
            if (until && until > now) return false;
            if (until) delete bld._unsafe[e.id];
            if (bld.allowFF) return true;   // V14: friendly fire accepted
            const R = (bld.splash || 0) + this.artilleryDispersion(Math.hypot(e.x - bld.x, e.y - bld.y), bld);
            if (this.blastThreatensFriendly(e.x, e.y, R)) { bld._unsafe[e.id] = now + FIRE_SUPPORT.unsafeMemory; return false; }
            return true;
        };
        let target = bld._autoTid ? this.getEntityById(bld._autoTid) : null;
        if (target && (target.hp <= 0 || !this.areHostile('player', target.faction) || Math.hypot(target.x - bld.x, target.y - bld.y) > range || !this.isEntityVisible(target))) target = null;
        if (!target && now >= (bld._autoScanAt || 0)) {
            bld._autoScanAt = now + 0.25 + Math.random() * 0.1;
            target = this.findNearestEnemy(bld.x, bld.y, range, false, safe);
        }
        if (target && bld.cooldown <= 0 && !safe(target)) { target = null; bld._autoScanAt = 0; }
        bld._autoTid = target ? target.id : null;
        if (target) {
            bld.angle = Math.atan2(target.y - bld.y, target.x - bld.x);
            if (bld.cooldown <= 0) this.fireArtilleryRound(bld, target.x, target.y);
        }
    },

    toggleHoldFire(blds) {
        const arties = blds.filter(b => b.type === 'artillery' && b.faction === 'player');
        if (!arties.length) return;
        const on = !arties.every(b => b.holdFire);
        arties.forEach(b => { b.holdFire = on; if (on) b._autoTid = null; });
        sfx.playRadioAck('select');
        this.showRadio(on ? `🛑 HOLD FIRE ON — ${arties.length} BATTERY${arties.length > 1 ? 'S' : ''} WILL ONLY FIRE ON TACTICAL MAP FIRE MISSIONS.`
                          : `💣 HOLD FIRE OFF — ${arties.length} BATTERY${arties.length > 1 ? 'S' : ''} ENGAGE${arties.length > 1 ? '' : 'S'} ENEMIES WITHIN ${Math.round(this.artilleryAutoRange() / TILE_SIZE)} TILES (${arties.every(b => b.allowFF) ? 'ALLOW FRIENDLY FIRE ON — FRIENDLIES AT RISK' : 'FRIENDLIES PROTECTED UNLESS ALLOW FRIENDLY FIRE IS ON'}).`);
        this.updateSelectionUI();
    },

    // Main-map bombardment orders ([F] / [G] / right-click) only within the automatic range of each battery
    assignLocalBombardment(arties, wx, wy, loop) {
        const ok = [], far = [];
        for (const a of arties) (Math.hypot(wx - a.x, wy - a.y) <= this.artilleryAutoRange(a) ? ok : far).push(a);
        ok.forEach(a => { a.bombardTarget = { x: wx, y: wy }; a.bombardLoop = loop; });
        if (far.length) {
            sfx.playRadioAck('alert');
            this.showRadio(`💣 ${far.length} BATTERY${far.length > 1 ? 'S' : ''} OUT OF LOCAL RANGE (${Math.round(this.artilleryAutoRange() / TILE_SIZE)} TILES) — LONG-RANGE FIRE NEEDS A RADIO-DIRECTED MISSION ON THE TACTICAL MAP [TAB].`);
        }
        return ok.length;
    },

    // ------------------------------------------------------------------ fire support assets ---------------------
    fireSupportAssets() {
        return this.entities.filter(e => e.faction === 'player' && ((e.category === 'building' && (e.type === 'artillery' || e.type === 'silo') && !e.underConstruction) || (e.category === 'vehicle' && e.type === 'mortar' && !e._removed)));   // + towed mortars
    },

    weaponReadyState(w) {
        if (!w || w._removed || w.underConstruction || !(w.hp > 0)) return { ready: false, why: 'DESTROYED / UNFINISHED' };
        if (this.empDisabled(w)) return { ready: false, why: `EMP — RESTARTING ${Math.ceil(w.empUntil - this.elapsedTime)}s` };
        if (w.type === 'silo') {
            if (w.missileCooldown > 0) return { ready: false, why: `ARMING ${Math.ceil(w.missileCooldown)}s` };
            if (!this.canAffordAt(w, 0, MISSILE_LAUNCH_FUEL)) return { ready: false, why: this.resConnected(w) || this.infiniteResources ? `NEEDS ${MISSILE_LAUNCH_FUEL} FUEL` : 'NO STORAGE CONNECTION' };   // V13: the silo's storage network
            return { ready: true, why: 'WARHEAD ARMED' };
        }
        if (w.type === 'mortar') {   // towed mortar
            const ph = this.mortarPhase(w);
            if (ph === 'towed') return { ready: false, why: 'TOWED' };
            if (ph === 'setup') return { ready: false, why: `SETTING UP ${Math.ceil(w.deployT)}s` };
            if (!this.hasAmmo(w)) return { ready: false, why: 'OUT OF MORTAR BOMBS' };
        }
        if (this.activeMissionFor(w)) return { ready: false, why: 'MISSION IN PROGRESS' };
        return { ready: true, why: (w.cooldown > 0 ? `RELOADING ${w.cooldown.toFixed(1)}s` : 'READY') + (w.type === 'mortar' ? ` · ${Math.floor(w.ammo.mortar || 0)} BOMBS` : '') };
    },

    // Every condition a fire mission must meet, with reasons for the UI
    // opts.coverAt: the point that must have radio coverage (a formation's centre) — the aim point itself may lie
    // outside coverage, the observer only has to see the centre of the sheaf
    missionChecks(weapon, kindKey, x, y, opts = {}) {
        const kind = FIRE_MISSION_KINDS.find(k => k.key === kindKey) || null;
        const out = { kind, ok: false, covered: null, inRange: false, ready: false, why: [], dist: 0, blastR: 0, friendly: { units: 0, buildings: 0 }, dispersion: 0 };
        if (!weapon || !kind) { out.why.push('SELECT A WEAPON AND MISSION TYPE'); return out; }
        if (kind.weapon !== weapon.type) { out.why.push(`${kind.label} NEEDS A ${kind.weapon === 'silo' ? 'MISSILE SILO' : (kind.weapon === 'mortar' ? 'TOWED MORTAR' : 'HOWITZER BATTERY')}`); return out; }
        out.dist = Math.hypot(x - weapon.x, y - weapon.y);
        const cx = opts.coverAt ? opts.coverAt.x : x, cy = opts.coverAt ? opts.coverAt.y : y;
        out.covered = this.radioCoverageAt(cx, cy);
        if (!out.covered) out.why.push('NO RADIO COVERAGE — AN EQUIPPED RADIO OPERATOR MUST SEE THE TARGET');
        // artillery: Infinity (any radio-observed point); silo: Infinity on the Tactical Map (V13), else its missile range
        const maxR = this.weaponMaxRange(weapon, !!opts.tactical);
        out.inRange = out.dist <= maxR && this.worldPointValid(x, y);
        if (!this.worldPointValid(x, y)) out.why.push('OUTSIDE THE OPERATIONAL AREA');
        else if (!out.inRange) out.why.push(`OUT OF RANGE (${Math.round(out.dist / TILE_SIZE)} > ${Math.round(maxR / TILE_SIZE)} TILES)`);
        const rs = this.weaponReadyState(weapon);
        out.ready = rs.ready; out.readyText = rs.why;
        if (!rs.ready) out.why.push(rs.why);
        out.dispersion = (weapon.type === 'artillery' || weapon.type === 'mortar') ? this.artilleryDispersion(out.dist, weapon) : 0;
        out.blastR = (weapon.type === 'silo' ? 155 : (weapon.splash || BUILDING_DEFS.artillery.splash)) + out.dispersion;
        out.friendly = this.friendliesInBlast(x, y, out.blastR);
        out.ok = out.why.length === 0;
        return out;
    },

    // Confirmed by the player: records the mission; the silo fires at once, a battery starts on its next reload
    createFireMission(weaponId, kindKey, x, y, opts = {}) {
        const w = this.getEntityById(weaponId);
        const chk = this.missionChecks(w, kindKey, x, y, opts);
        if (!chk.ok) { sfx.playRadioAck('alert'); this.showRadio(`❌ FIRE MISSION REJECTED: ${chk.why[0]}`); return null; }
        if (!this.fireMissions) this.fireMissions = [];
        if (!this.nextMissionId) this.nextMissionId = 1;
        const g = this.worldToGrid(x, y);
        const m = { id: this.nextMissionId++, weaponId: w.id, weaponType: w.type, kind: kindKey, x, y, gx: g.gx, gy: g.gy, rounds: chk.kind.rounds, fired: 0,
                    status: 'designated', createdAt: this.elapsedTime, impacts: [], doneAt: null, observerId: chk.covered.ent.id,
                    spread: Math.max(0, opts.spread || 0), pattern: opts.pattern || 'converge' };   // V11: AREA pattern scatter
        if (opts.tactical) m.tactical = true;   // V13: designated on the Tactical Map (silo: no range limit)
        this.fireMissions.push(m);
        this.statAdd('missions', 1);   // V13: statistics
        if (w.type === 'silo') {
            const mp = this.missionAimPoint(m);
            if (!this.launchCruiseMissile(w, mp.x, mp.y, m)) { this.fireMissions.pop(); return null; }
            m.status = 'firing'; m.fired = 1; m.allFired = true;
        } else {
            w.bombardTarget = null; w.bombardLoop = false;   // the mission takes over the gun
        }
        this.pings.push({ x, y, color: '#ffb547', life: 1.2, maxLife: 1.2 });
        sfx.playRadioAck('confirm');
        this.showRadio(`📻 FIRE MISSION ${m.id} ACCEPTED — ${chk.kind.label} FROM ${w.name.toUpperCase()} ON ${this.formatGrid(x, y)}${chk.friendly.units + chk.friendly.buildings ? ' ⚠ FRIENDLIES IN THE BLAST AREA' : ''}.`);
        return m;
    },

    // V11: where this round of a mission is aimed — the designated point, or (AREA pattern) a random point inside
    // the mission's spread radius so a battery saturates a zone instead of hammering one spot
    missionAimPoint(m) {
        if (!(m.spread > 0)) return { x: m.x, y: m.y };
        const a = Math.random() * Math.PI * 2, r = m.spread * Math.sqrt(Math.random());
        return { x: m.x + Math.cos(a) * r, y: m.y + Math.sin(a) * r };
    },

    activeMissionFor(w) {
        if (!this.fireMissions || !w) return null;
        for (const m of this.fireMissions) if (m.weaponId === w.id && !m.doneAt && !m.allFired) return m;
        return null;
    },

    finishMission(m, status) {
        if (!m || m.doneAt) return;
        m.status = status;
        m.doneAt = Math.max(0.001, this.elapsedTime);   // always truthy — a mission finished at t = 0 must count as done
    },

    cancelFireMission(id) {
        const m = (this.fireMissions || []).find(q => q.id === id);
        if (!m || m.doneAt) return false;
        if (m.weaponType === 'silo' && m.fired) return false;   // a launched missile cannot be recalled
        this.finishMission(m, 'cancelled');
        sfx.playRadioAck('select');
        this.showRadio(`📻 FIRE MISSION ${m.id} CANCELLED.`);
        return true;
    },

    // a tagged shell / missile came down: feedback for the mission marker (actual impact vs. designated point)
    onMissionImpact(missionId, x, y) {
        const m = (this.fireMissions || []).find(q => q.id === missionId);
        if (!m) return;
        m.impacts.push([Math.round(x), Math.round(y)]);
        if (m.impacts.length > 12) m.impacts.shift();
        m.landed = (m.landed || 0) + 1;
        if (m.allFired && m.landed >= m.fired) this.finishMission(m, 'complete');
    },

    updateFireMissions(dt) {
        if (!this.fireMissions || !this.fireMissions.length) return;
        const now = this.elapsedTime;
        for (let i = this.fireMissions.length - 1; i >= 0; i--) {
            const m = this.fireMissions[i];
            if (m.doneAt) { if (now - m.doneAt > FIRE_SUPPORT.markerLinger) this.fireMissions.splice(i, 1); continue; }
            const w = this.getEntityById(m.weaponId);
            if (!w || w._removed || w.underConstruction) { this.finishMission(m, 'unable'); continue; }
            // every round is in the air: wait for the impacts (safety: never longer than 6 s)
            // (V13: + the missile's own flight time — a long tactical strike is still in the air after 6 s)
            if (m.allFired && now - (m.lastShotAt || m.createdAt) > 6 + (m.flightTime || 0)) this.finishMission(m, 'complete');
        }
    },

    // ------------------------------------------------------------------ cruise missile --------------------------
    // The one place a cruise missile leaves its silo (Tactical Map missions and the classic map click both use it)
    launchCruiseMissile(silo, wx, wy, mission = null) {
        if (!silo || silo.underConstruction || silo.missileCooldown > 0) { this.showRadio('NO MISSILE SILO READY.'); return false; }
        if (!this.canAffordAt(silo, 0, MISSILE_LAUNCH_FUEL)) { sfx.playRadioAck('alert'); this.showRadio(this.payBlockAt(silo, 0, MISSILE_LAUNCH_FUEL) === 'nostorage' ? this.payBlockText('nostorage', 'THE MISSILE SILO') : `INSUFFICIENT FUEL IN THE SILO'S STORAGE NETWORK — EACH CRUISE MISSILE LAUNCH NEEDS ${MISSILE_LAUNCH_FUEL} FUEL.`); return false; }
        // V13: a Tactical Map mission has no range limit (same rule as missionChecks — no second hidden check)
        const tactical = !!(mission && mission.tactical);
        const dist = Math.hypot(wx - silo.x, wy - silo.y);
        if (!this.worldPointValid(wx, wy)) { sfx.playRadioAck('alert'); this.showRadio('🚀 TARGET OUTSIDE THE OPERATIONAL AREA.'); return false; }
        if (dist > this.weaponMaxRange(silo, tactical)) { sfx.playRadioAck('alert'); this.showRadio(`🚀 TARGET BEYOND MISSILE RANGE (${Math.round(this.siloMaxRange(silo) / TILE_SIZE)} TILES) — THE TACTICAL MAP [TAB] HAS NO RANGE LIMIT.`); return false; }
        this.spendAt(silo, 0, MISSILE_LAUNCH_FUEL);
        this.statAdd('missiles', 1);
        silo.missileCooldown = silo.missileMaxCooldown;
        const flight = this.missileFlightTime(dist);   // 2.3 s up to the old range, same speed beyond it
        if (mission) mission.flightTime = flight;
        this.missiles.push({ startX: silo.x, startY: silo.y, targetX: wx, targetY: wy, progress: 0, duration: flight, missionId: mission ? mission.id : null });
        // BUGFIX (Update 2): this ping lives as long as the flight — maxLife keeps the ring radius positive
        this.pings.push({ x: wx, y: wy, color: '#f85149', life: flight, maxLife: flight });
        sfx.playMissileLaunch();
        this.spawnLaunchFx(silo, wx, wy);   // Update 10.1: flash, exhaust smoke & sparks at the launcher
        this.showRadio(`TACTICAL CRUISE MISSILE LAUNCHED — IMPACT IN ${flight.toFixed(1)} SECONDS!`);
        return true;
    },

    // Classic main-map / minimap missile click: same radio + range rules as a Tactical Map mission
    requestMissileStrikeAt(wx, wy) {
        const silos = this.entities.filter(e => e.category === 'building' && e.type === 'silo' && e.faction === 'player' && !e.underConstruction);
        if (!silos.length) { this.showRadio('NO MISSILE SILO READY.'); return false; }
        if (!this.isRadioCovered(wx, wy)) {
            sfx.playRadioAck('alert');
            this.showRadio('📻 NO RADIO COVERAGE ON THOSE COORDINATES — A UNIT WITH AN EQUIPPED RADIO MUST OBSERVE THE TARGET (TACTICAL MAP [TAB]).');
            return false;
        }
        const ready = silos.filter(s => s.missileCooldown <= 0 && Math.hypot(wx - s.x, wy - s.y) <= this.siloMaxRange(s));
        if (!ready.length) {
            const inRange = silos.some(s => Math.hypot(wx - s.x, wy - s.y) <= this.siloMaxRange(s));
            this.showRadio(inRange ? 'NO MISSILE SILO READY.' : `🚀 TARGET BEYOND MISSILE RANGE (${Math.round(this.siloMaxRange(silos[0]) / TILE_SIZE)} TILES).`);
            return false;
        }
        const m = this.createFireMission(ready[0].id, 'missile', wx, wy);
        return !!m;
    },

    // ------------------------------------------------------------------ main-map overlay ------------------------
    // Drawn in world space by render(): range rings of selected batteries / silos, fire mission markers with their
    // status and real impacts, the observation radius of selected radio operators and the HQ item deploy ring.
    // Weapon reach of a single selected unit / vehicle / turret: [{ r, label, secondary }] (empty when not applicable)
    selectedWeaponRanges() {
        if (!this.selectedIds || this.selectedIds.size !== 1) return [];
        const [id] = this.selectedIds;
        const e = this.getEntityById(id);
        if (!e || e.faction !== 'player' || e.unarmed || !(e.range > 0) || e.underConstruction) return [];
        if (e.category === 'building' && e.type !== 'turret') return [];   // artillery has its own two rings
        const out = [{ r: this.effectiveRange(e), label: (e.weapon || 'weapon').toUpperCase() + ' RANGE', secondary: false }];
        if (e.secondary && e.secondary.range > 0) out.push({ r: e.secondary.range * (e.onWall ? WALL_RANGE_BONUS : 1) * this.fogRangeMult(e), label: (e.secondary.name || 'SECONDARY').toUpperCase(), secondary: true });
        return out;
    },

    renderFireSupportOverlay(ctx) {
        // V11: a single selected unit shows how far its weapon(s) reach
        const rings = this.selectedWeaponRanges();
        if (rings.length) {
            const [id] = this.selectedIds; const e = this.getEntityById(id);
            for (const rg of rings) {
                ctx.strokeStyle = rg.secondary ? 'rgba(165, 214, 255, 0.4)' : 'rgba(126, 231, 135, 0.5)'; ctx.lineWidth = rg.secondary ? 1 : 1.5; ctx.setLineDash(rg.secondary ? [3, 5] : [6, 5]);
                ctx.beginPath(); ctx.arc(e.x, e.y, rg.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
                ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = rg.secondary ? 'rgba(165, 214, 255, 0.8)' : 'rgba(126, 231, 135, 0.85)';
                ctx.fillText(`${rg.label} ${Math.round(rg.r)}`, e.x - 30, e.y - rg.r - 4);
            }
        }
        for (const id of this.selectedIds) {
            const e = this.getEntityById(id);
            if (!e || e.faction !== 'player') continue;
            if (e.category === 'building' && e.type === 'artillery' && !e.underConstruction) {
                ctx.strokeStyle = 'rgba(255, 181, 71, 0.55)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
                ctx.beginPath(); ctx.arc(e.x, e.y, this.artilleryAutoRange(e), 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = 'rgba(255, 181, 71, 0.85)';
                ctx.fillText(`AUTO RANGE ${Math.round(this.artilleryAutoRange(e) / TILE_SIZE)} TILES${e.holdFire ? ' · HOLD FIRE' : ''}`, e.x - 60, e.y - this.artilleryAutoRange(e) + 16);
            }
            if ((e.category === 'unit' || e.category === 'vehicle') && this.hasRadioEquipped(e)) {
                // (a vehicle with a radio operator aboard shows the operator's own range)
                const opr = this.radioOperators().find(o => o.ent === e || (o.embarked && Math.hypot(o.x - e.x, o.y - e.y) < 1));
                const r = opr ? opr.r : this.entityVision(e);
                ctx.strokeStyle = 'rgba(126, 231, 135, 0.5)'; ctx.lineWidth = 1.5; ctx.setLineDash([8, 6]);
                ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
                ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = 'rgba(126, 231, 135, 0.85)';
                ctx.fillText('📻 RADIO OBSERVATION RANGE', e.x - 74, e.y - r + 16);
            }
        }
        // V11.3: the Command Center's automatic resupply radius (4 Rifleman ranges) while the HQ or a supply vehicle is selected
        {
            let showHq = false;
            let showSup = false;   // owner request (V15 supply economy): every supply store's refill radius
            for (const id of this.selectedIds) { const e = this.getEntityById(id); if (e && e.faction === 'player' && (e.type === 'hq' || e.supply)) { showHq = true; showSup = true; break; } if (e && this.isSupplyHolder(e)) showSup = true; }
            if (showSup) for (const h of this.supplyHolders()) {
                if (h.type === 'hq') continue;
                ctx.strokeStyle = 'rgba(242, 204, 96, 0.35)'; ctx.lineWidth = 1.2; ctx.setLineDash([6, 8]);
                ctx.beginPath(); ctx.arc(h.x, h.y, SUPPLY_ECON.reach, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
                ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = 'rgba(242, 204, 96, 0.75)';
                ctx.fillText(`📦 ${this.fmtSupply(h.sup || 0)} SUPPLY — TRUCKS REFILL HERE`, h.x - 70, h.y - SUPPLY_ECON.reach + 14);
            }
            const hq = showHq ? this.getHqEntity() : null;
            if (hq && !hq.underConstruction) {
                const R = this.hqResupplyRange();
                ctx.strokeStyle = 'rgba(242, 204, 96, 0.45)'; ctx.lineWidth = 1.5; ctx.setLineDash([10, 8]);
                ctx.beginPath(); ctx.arc(hq.x, hq.y, R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
                ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = 'rgba(242, 204, 96, 0.85)';
                ctx.fillText(`📦 HQ RESUPPLY RANGE ${Math.round(R / TILE_SIZE)} TILES — SUPPLY VEHICLES RESTOCK FROM STORED SUPPLY (${this.fmtSupply(hq.sup || 0)})`, hq.x - 150, hq.y - R + 16);
            }
        }
        if (this.targetingMode === 'deployitem') {
            const hq = this.itemStoreSource(this.getItem(this._deployItemId)) || this.getHqEntity();   // Fabrication update: or the Center of Fabrication
            if (hq) {
                ctx.strokeStyle = 'rgba(210, 168, 255, 0.7)'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
                ctx.beginPath(); ctx.arc(hq.x, hq.y, ITEM_RULES.hqDeployRadius, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
                ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = '#d2a8ff';
                ctx.fillText('ITEM DEPLOY ZONE', hq.x - 48, hq.y - ITEM_RULES.hqDeployRadius + 16);
            }
        }
        for (const m of (this.fireMissions || [])) {
            const done = !!m.doneAt;
            const col = done ? (m.status === 'complete' ? 'rgba(139, 148, 158, 0.8)' : 'rgba(255, 123, 114, 0.8)') : '#ffb547';
            ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash(done ? [3, 5] : [6, 5]);
            ctx.beginPath(); ctx.arc(m.x, m.y, 26, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
            ctx.beginPath(); ctx.moveTo(m.x - 34, m.y); ctx.lineTo(m.x - 10, m.y); ctx.moveTo(m.x + 10, m.y); ctx.lineTo(m.x + 34, m.y);
            ctx.moveTo(m.x, m.y - 34); ctx.lineTo(m.x, m.y - 10); ctx.moveTo(m.x, m.y + 10); ctx.lineTo(m.x, m.y + 34); ctx.stroke();
            for (const [ix, iy] of m.impacts) { ctx.strokeStyle = done ? 'rgba(139, 148, 158, 0.7)' : '#ffd166'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ix - 5, iy - 5); ctx.lineTo(ix + 5, iy + 5); ctx.moveTo(ix + 5, iy - 5); ctx.lineTo(ix - 5, iy + 5); ctx.stroke(); }
            ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = col;
            ctx.fillText(`FM${m.id} ${this.missionStatusText(m)} ${this.formatGrid(m.x, m.y)}`, m.x - 40, m.y - 38);
        }
    },

    // ------------------------------------------------------------------ friendly fire ---------------------------
    // Does this blast hurt `ent` even though it is on the shooter's side? (artillery shells & the cruise missile)
    blastHitsFriendly(weapon, srcFaction, ent) {
        if (!FIRE_SUPPORT.friendlyFireWeapons.has(weapon) || srcFaction !== 'player') return false;
        if (ent.faction !== 'player' && ent.faction !== 'survivor') return false;
        return ent.category === 'unit' || ent.category === 'vehicle' || ent.category === 'building' || ent.category === 'survivor' || ent.category === 'fort' || ent.category === 'traincar' || ent.category === 'droid';   // V14 (train damage): + train cars
    }
});
