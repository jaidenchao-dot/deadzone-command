'use strict';
// V13: HAVOC MARINE BATTALION — experimental mechanized super soldiers & recoverable mechanized equipment
// ---------------------------------------------------------------------------------------------------------------
// • Production: only as a complete battalion (BATTALION_DEFS.havoc_battalion) at the Battalion HQ, through the normal
//   production queue (cancel / refund / Instant Production unchanged), after the Project HAVOC research
//   (UPGRADE_DEFS.havoc, Technology Tree). The research unlocks production and starts the escalation clock — it
//   spawns nothing.
// • A HAVOC Marine is an ordinary player unit whose `type` is one of the havoc_* UNIT_DEFS (pop 2, 2 transport seats,
//   main HP exactly 500) wearing a HAVOC Mechanized Equipment Box — a special item (SPECIAL_ITEM_DEFS.havoc_box) whose
//   record is the single source of identity: worn = state 'carried' + equipped by its wearer. `ent.havoc` = role key,
//   `ent.havocBoxId` = the record. The role's live state (ammo, magazines, shield, stimulant, Obliteration cooldown,
//   Medic treatments) lives on the wearer while worn and is packed into `rec.pkg` when the kit comes off (death or
//   REMOVE HAVOC EQUIPMENT) — exactly ONE box results, nothing is scattered. The Commander's Radio and A-10 flare are
//   ordinary item records bound to the kit (`rec.pkgId`): carried while worn, state 'packed' inside the box otherwise.
// • An ordinary soldier picks a box up with the existing pickup order and EQUIPs it as a separate step; equipping
//   checks the Command Pop (+1) and, aboard a transport, the seats (+1). A failed equip leaves the box carried.
// • Weapons: every role has 1-2 weapon "slots" (HAVOC_ROLES) with their own cooldown, magazine, reload and muzzle;
//   one-handed weapons fire at the same time, two-handed ones fill both hands. The primary target comes from the
//   normal combat control (strict target, attack orders, automatic targeting → tryFire → havocTryFire); the other
//   hand may engage its own target inside the frontal arc (strict targeting respected). Melee saws swing per frame.
// • Shield belt: 200 HP absorbed before the main HP; regeneration is LAZY (timestamps, no per-shield timer):
//   value(now) = min(200, shield + 10/s × time since max(last hit + 5 s, last change)).
// • Escalation: HAVOC_ESCALATION.after seconds of game time after the research, once (saved flag); every zombie is
//   escalated lazily and exactly once (`z.esc`).
const HAVOC = {
    hp: 500, seats: 2, radius: 13,
    shieldMax: 200, shieldRegen: 10, shieldDelay: 5,
    stimActive: 60, stimExhaust: 60,
    // multipliers while the stimulant is active / during the exhaustion afterwards
    stim:    { speed: 1.25, fire: 0.8,  accel: 1.4,  melee: 1.35, resist: 0.8,  med: 1.5 },
    exhaust: { speed: 0.8,  fire: 1.25, accel: 0.75, melee: 0.8,  resist: 1.15, med: 0.7 },
    oblitCooldown: 10,   // V13 fix: 180 -> 10 s (owner request)
    secondaryArc: 1.75,        // rad — the off hand engages its own target inside ±100° of the facing
    medPatients: 5, medRange: 165, medRate: 9, medScan: 0.5,
    bulwark: { frontArc: 1.05, frontTaken: 0.45, zapEvery: 4, zapRange: 62, zapArc: 1.3, zapDmg: 34, zapMax: 4 },
    // V13 (shield fix): the Bulwark's HANDHELD shield has its own 500 HP pool — separate from the 200 HP belt and the
    // 500 HP main health. It stops frontal hits only (inside ±frontArc): the hit is taken by the hand shield first, any
    // overflow continues to the belt and then the main HP. Lazy regeneration like the belt. (`frontTaken` is no longer
    // used for damage — a broken hand shield gives no frontal protection.) Saved with the Marine and packed into the
    // box; re-equipping never refills it.
    handShield: { max: 500, regen: 25, delay: 5 },
    flashTime: 0.07,
    boxSize: 2
};
const HAVOC_ESCALATION = { after: 600, hp: 1.10, dmg: 1.10, speed: 1.06, fire: 0.95, scan: 1.14, drop: 1.13, rescan: 0.75, reach: 1.2, pack: 1.3 };

// Role table: weapon slots in hand order. hand 'R' (sprite +Y side), 'L' (−Y side), 'B' (both hands).
//   kind 'gun'   : weapon (projectile type), ammo (AMMO_DEFS type), dmg, range, rate (s between shots), mag, reload,
//                  splash, single (reload after every shot), muzzle {dx, dy} sprite-local, burn / incendiary / spin
//   kind 'melee' : dmg per swing, rate, reach (px beyond the target radius), arc (rad half-angle), heat (ignites)
//   kind 'shield': the Bulwark's directional energy shield (damage hook + zap)   kind 'med': the Medic's Medical Pack
const HAVOC_ROLES = {
    commander: { type: 'havoc_commander', label: 'COMMANDER', kit: ['radio', 'airstrike'], slots: [
        { key: 'saw', name: 'Plasma Razor Saw', hand: 'R', kind: 'melee', dmg: 34, rate: 0.55, reach: 30, arc: 1.25, heat: true },
        { key: 'magnum', name: 'Heavy Combat Magnum', hand: 'L', kind: 'gun', weapon: 'pistol', ammo: 'pistol', dmg: 62, range: 210, rate: 0.9, mag: 6, reload: 2.4, muzzle: { dx: 13, dy: -7 } }
    ] },
    medic: { type: 'havoc_medic', label: 'COMBAT MEDIC', slots: [
        { key: 'pistol', name: 'Heavy Combat Pistol', hand: 'R', kind: 'gun', weapon: 'pistol', ammo: 'pistol', dmg: 40, range: 195, rate: 0.7, mag: 7, reload: 1.9, muzzle: { dx: 12, dy: 7 } },
        { key: 'medpack', name: 'Medical Pack', hand: 'L', kind: 'med' }
    ] },
    bulwark: { type: 'havoc_bulwark', label: 'BULWARK', slots: [
        { key: 'shield', name: 'Energy Shield', hand: 'L', kind: 'shield' },
        { key: 'saw', name: 'Heavy Razor Saw', hand: 'R', kind: 'melee', dmg: 30, rate: 0.5, reach: 30, arc: 1.3 }
    ] },
    incinerator: { type: 'havoc_incinerator', label: 'INCINERATOR', slots: [
        { key: 'flamer', name: 'HAVOC Flamethrower', hand: 'R', kind: 'gun', weapon: 'flame', ammo: 'flame', dmg: 9, range: 135, rate: 0.12, mag: 60, reload: 3.5, splash: 16, burn: true, muzzle: { dx: 15, dy: 7 } },
        { key: 'grenade', name: 'Incendiary Grenade Launcher', hand: 'L', kind: 'gun', weapon: 'grenade', ammo: 'autocannon', dmg: 44, range: 230, rate: 1.6, mag: 6, reload: 3.2, splash: 46, incendiary: true, muzzle: { dx: 13, dy: -7 } }
    ] },
    gunner: { type: 'havoc_gunner', label: 'HEAVY GUNNER', slots: [
        { key: 'minigun', name: 'HAVOC Minigun', hand: 'R', kind: 'gun', weapon: 'lmg', ammo: 'mg', dmg: 10, range: 240, rate: 0.07, mag: 200, reload: 5.5, spin: true, muzzle: { dx: 17, dy: 7 } },
        { key: 'hmg', name: '.50 Cal Heavy Machine Gun', hand: 'L', kind: 'gun', weapon: 'hmg', ammo: 'hmg', dmg: 42, range: 280, rate: 0.55, mag: 50, reload: 4.5, muzzle: { dx: 17, dy: -7 } }
    ] },
    demo: { type: 'havoc_demo', label: 'DEMOLITIONIST', slots: [
        { key: 'cannon', name: 'Portable Abrams Cannon', hand: 'B', kind: 'gun', weapon: 'cannon', ammo: 'tankshell', dmg: 150, range: 320, rate: 1.0, mag: 1, reload: 4.5, splash: 60, single: true, muzzle: { dx: 18, dy: 1 } }
    ] },
    assault: { type: 'havoc_assault', label: 'ASSAULT MARINE', slots: [
        { key: 'smg', name: 'Heavy Assault SMG', hand: 'B', kind: 'gun', weapon: 'rifle', ammo: 'rifle', dmg: 13, range: 195, rate: 0.09, mag: 40, reload: 2.0, muzzle: { dx: 16, dy: 1 } }
    ] }
};
// knockback impulse of the Bulwark's discharge (fx.js reads FX.KB[kind])
FX.KB.shock = 95;

// The equipment box — a special item like the Radio / flare (pickup, drop, HQ storage, deploy, death drop, saves)
SPECIAL_ITEM_DEFS.havoc_box = {
    name: 'HAVOC Mechanized Equipment Box', category: 'Experimental Equipment', icon: '🛡', size: HAVOC.boxSize, equippable: true,
    desc: 'Sealed HAVOC mechanized suit with its weapons, ammunition, shield belt and stimulant. Any ordinary soldier can pick it up ' +
          '(2 size points — empty hands needed) and EQUIP it: the soldier becomes exactly the HAVOC role stored in the box (2 Command Pop, ' +
          '2 transport seats, 500 HP — current health converted proportionally). The box keeps its ammunition, shield charge, used ' +
          'stimulant and every cooldown. REMOVE HAVOC EQUIPMENT turns the Marine back into an ordinary soldier and leaves the box on the ground.',
    compatible(game, ent) { return !!ent && ent.faction === 'player' && ent.category === 'unit' && !ent.isSurvivor && !ent.isAir; },
    incompatibleReason(game, ent) { return ent && ent.category === 'vehicle' ? 'ONLY INFANTRY CAN CARRY A HAVOC EQUIPMENT BOX' : (ent && ent.isSurvivor ? 'RESCUED SURVIVORS CANNOT USE HAVOC EQUIPMENT' : 'THIS UNIT CANNOT CARRY A HAVOC EQUIPMENT BOX'); },
    status(game, rec) { return game.havocBoxStatus(rec); }
};

// V13: HAVOC Core — the rare power source every HAVOC Marine Battalion consumes. Only HAVOC_CORE.count exist per world:
// scattered at random on reachable, unexplored ground far from the LZ (standard map: all at the start; infinite map:
// in newly generated chunks until the count is reached). A battalion order takes one core from the HQ's Special Items
// Storage when it is queued (cancelling the order puts it back).
const HAVOC_CORE = { count: 3, minHqDist: 1400, minApart: 1100 };
SPECIAL_ITEM_DEFS.havoc_core = {
    name: 'HAVOC Core', category: 'Experimental Power Source', icon: '⚛', size: 1, equippable: false,
    desc: 'Unstable fusion cell that powers a HAVOC mechanized suit. Only three exist in the city — find them, carry them home and ' +
          'STORE them at the Command Center: every HAVOC Marine Battalion ordered at the Battalion HQ consumes one core from HQ storage ' +
          '(it is returned if the order is cancelled). Soldiers carry it (1 size point).',
    compatible(game, ent) { return !!ent && ent.faction === 'player' && ent.category === 'unit' && !ent.isAir && !ent.isSurvivor; },
    incompatibleReason(game, ent) { return ent && ent.category === 'vehicle' ? 'ONLY INFANTRY CAN CARRY A HAVOC CORE' : 'THIS UNIT CANNOT CARRY A HAVOC CORE'; },
    status(game, rec) { return rec.state === 'hq' ? 'READY — POWERS ONE HAVOC BATTALION' : 'STORE AT HQ TO USE'; }
};

defineGameMethods({
    // ------------------------------------------------------------------ HAVOC Cores ----------------------------
    havocCoresInHq() {
        const ids = this.hqItems || [];
        return (this.specialItems || []).filter(r => r.type === 'havoc_core' && r.state === 'hq' && ids.includes(r.id));
    },

    // Standard map: scatter the remaining cores on reachable, unexplored open ground far from the LZ (BFS over open
    // tiles from the HQ, so a core never lands on an unreachable roof, island or far shore)
    placeHavocCores() {
        if (typeof this.havocCoresSpawned !== 'number') this.havocCoresSpawned = 0;
        const want = HAVOC_CORE.count - this.havocCoresSpawned;
        const hq = this.getHqEntity();
        if (want <= 0 || !hq) return 0;
        const T = TILE_SIZE, C = MAP_COLS, R = MAP_ROWS;
        const c0 = Math.floor(hq.x / T), r0 = Math.floor(hq.y / T);
        const seen = new Uint8Array(C * R);
        const q = [];
        // start from the open tiles around the HQ footprint
        for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
            const c = c0 + dc, r = r0 + dr;
            if (c < 0 || r < 0 || c >= C || r >= R || !this.isTileOpen(c, r) || seen[r * C + c]) continue;
            seen[r * C + c] = 1; q.push(r * C + c);
        }
        const hidden = [], seenOnes = [];   // unexplored spots are preferred; explored ones only when nothing else is left (late old saves)
        for (let h = 0; h < q.length; h++) {
            const i = q[h], c = i % C, r = (i - c) / C;
            const x = c * T + 16, y = r * T + 16;
            if (Math.hypot(x - hq.x, y - hq.y) >= HAVOC_CORE.minHqDist && (!this.terrain || this.terrain[r][c] !== 'bridge') && !this.inNjTile(c, r)) {   // V14 (New Jersey Sector): New York only
                if (this.fog[r] && this.fog[r][c] > 0) seenOnes.push(i); else hidden.push(i);
            }
            for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nc = c + dc, nr = r + dr;
                if (nc < 0 || nr < 0 || nc >= C || nr >= R) continue;
                const k = nr * C + nc;
                if (seen[k] || !this.isTileOpen(nc, nr)) continue;
                seen[k] = 1; q.push(k);
            }
        }
        const existing = (this.specialItems || []).filter(r => r.type === 'havoc_core' && r.state === 'ground').map(r => ({ x: r.x, y: r.y }));
        let placed = 0;
        for (let tries = 0; placed < want && tries < 600; tries++) {
            const cands = hidden.length && tries < 400 ? hidden : seenOnes.concat(hidden);
            if (!cands.length) break;
            const i = cands[Math.floor(Math.random() * cands.length)], c = i % C, r = (i - c) / C;
            const x = c * T + 16, y = r * T + 16;
            if (existing.some(p => Math.hypot(p.x - x, p.y - y) < HAVOC_CORE.minApart)) continue;
            // V14 (world update): never on / inside a walled compound or mercenary settlement
            if (this.wallTiles && this.wallTiles.has(r * C + c)) continue;
            if (this.isSettlement && (this.mercCamps || []).some(m => this.isSettlement(m) && Math.hypot(m.x - x, m.y - y) < ((MERC_V14[m.variant] || {}).R || 6) * T + 3 * T)) continue;
            const rec = this.createSpecialItem('havoc_core');
            if (!this.spawnItemOnGround(rec, x, y)) { this.specialItems = this.specialItems.filter(q2 => q2 !== rec); continue; }
            existing.push({ x: rec.x, y: rec.y });
            this.havocCoresSpawned++;
            placed++;
        }
        return placed;
    },


    // a battalion order takes one core out of HQ storage (null = none there)
    takeHavocCore() {
        const core = this.havocCoresInHq()[0];
        if (!core) return null;
        this.consumeItem(core);
        return core;
    },

    // a cancelled battalion order puts its core back into HQ storage
    returnHavocCore() {
        const rec = this.createSpecialItem('havoc_core');
        rec.state = 'hq';
        if (!this.hqItems) this.hqItems = [];
        this.hqItems.push(rec.id);
        this.markItemsChanged();
        return rec;
    },

    // render-only aura under a HAVOC Core on the ground: pulsing cyan / magenta light, two orbiting sparks
    renderHavocCoreGlow(ctx, ent) {
        const t = performance.now() / 1000 + (ent.id || 0) * 0.37;
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.1);
        const x = ent.x, y = ent.y - 1;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const rad = 22 + pulse * 6;
        const gr = ctx.createRadialGradient(x, y, 1, x, y, rad);
        gr.addColorStop(0, `rgba(165, 243, 255, ${0.55 + pulse * 0.25})`);
        gr.addColorStop(0.35, `rgba(63, 208, 230, ${0.28 + pulse * 0.12})`);
        gr.addColorStop(0.7, `rgba(192, 58, 168, ${0.12 + pulse * 0.08})`);
        gr.addColorStop(1, 'rgba(192, 58, 168, 0)');
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
        for (let k = 0; k < 2; k++) {
            const a = t * 2.4 + k * Math.PI;
            const sx = Math.round(x + Math.cos(a) * 13), sy = Math.round(y + Math.sin(a) * 7);
            ctx.fillStyle = k ? '#ff7bd5' : '#a5f3ff';
            ctx.fillRect(sx - 1, sy - 1, 2, 2);
        }
        ctx.restore();
    },

    // ------------------------------------------------------------------ data helpers ---------------------------
    havocRole(ent) { return ent && ent.havoc ? HAVOC_ROLES[ent.havoc] || null : null; },
    havocRoleOfType(type) { const d = UNIT_DEFS[type]; return d && d.havoc ? d.havoc : null; },
    isMedicUnit(e) { return !!e && (e.type === 'medic' || e.type === 'havoc_medic'); },
    havocState0() { return { unlockedAt: null, escalated: false, bnSeq: 0 }; },

    // live HAVOC Marines (in the world)
    havocMarines() { return this.entities.filter(e => e.havoc && e.faction === 'player'); },

    // ------------------------------------------------------------------ research & escalation ------------------
    // purchaseUpgrade('havoc') -> unlocks production and starts the clock (once; a reload never restarts it)
    onHavocResearched() {
        if (!this.havocState) this.havocState = this.havocState0();
        if (this.havocState.unlockedAt === null || this.havocState.unlockedAt === undefined) this.havocState.unlockedAt = this.elapsedTime;
        sfx.playRadioAck('alert');
        this.showRadio('☢ PROJECT HAVOC ONLINE — HAVOC MARINE BATTALIONS CAN NOW BE DEPLOYED FROM THE BATTALION HQ [H]. INTEL WARNS: THE INFECTED ARE REACTING — EXPECT THEM TO GROW MORE AGGRESSIVE.');
        this.updateCommandGrid();
    },

    havocEscalationLeft() {
        const s = this.havocState;
        if (!s || s.unlockedAt === null || s.unlockedAt === undefined || s.escalated) return null;
        return Math.max(0, s.unlockedAt + HAVOC_ESCALATION.after - this.elapsedTime);
    },

    // called once per simulation step: flips the one-way escalation flag when the clock runs out
    updateHavocEscalation() {
        const s = this.havocState;
        if (!s || s.escalated || s.unlockedAt === null || s.unlockedAt === undefined) return;
        if (this.elapsedTime < s.unlockedAt + HAVOC_ESCALATION.after) return;
        s.escalated = true;
        sfx.playRadioAck('alert');
        this.showRadio('☣ WARNING: THE INFECTED HAVE ADAPTED TO PROJECT HAVOC — THEY ARE TOUGHER, HIT HARDER AND HUNT MORE AGGRESSIVELY.');
    },

    // applied lazily from updateZombie, exactly once per zombie (`esc` is saved with the entity)
    escalateZombie(z) {
        if (z.esc) return;
        z.esc = 1;
        const E = HAVOC_ESCALATION;
        if (typeof z.maxHp === 'number') { const f = z.maxHp > 0 ? z.hp / z.maxHp : 1; z.maxHp = Math.round(z.maxHp * E.hp); z.hp = Math.max(1, Math.round(z.maxHp * f)); }
        if (typeof z.damage === 'number') z.damage = Math.round(z.damage * E.dmg * 10) / 10;
        if (typeof z.speed === 'number') z.speed = z.speed * E.speed;
        if (typeof z.fireRate === 'number') z.fireRate = z.fireRate * E.fire;
    },

    // ------------------------------------------------------------------ battalion production -------------------
    havocLocked() { return !this.upgrades || !this.upgrades.havoc; },

    // spawnQueuedItem → a finished HAVOC Marine Battalion: ten Marines on open ground in front of the Battalion HQ
    spawnHavocBattalion(bld, item, k = 0) {
        const def = BATTALION_DEFS[item.unitType];
        if (!this.havocState) this.havocState = this.havocState0();
        const bn = ++this.havocState.bnSeq;
        const types = [];
        def.composition.forEach(g => { for (let i = 0; i < g.count; i++) types.push(g.type); });
        const spots = this.havocSpawnSpots(bld, types.length, k);
        const troops = [];
        types.forEach((type, i) => {
            const p = spots[i];
            const u = this.createUnit(type, p.x, p.y);
            this.initHavocMarine(u, this.havocRoleOfType(type), null, bn);
            troops.push(u);
        });
        if (bld.rallyPoint && troops.length) {
            const slots = this.computeFormationPositions(troops, bld.rallyPoint.x, bld.rallyPoint.y);
            troops.forEach((u, i) => { u.state = 'move'; u.targetPos = slots[i]; });
        }
        sfx.playRadioAck('build');
        this.showRadio(`☢ HAVOC MARINE BATTALION ${bn} DEPLOYED — ${troops.length} MECHANIZED MARINES (COMMANDER, MEDIC, 2 BULWARK, INCINERATOR, HEAVY GUNNER, DEMOLITIONIST, 3 ASSAULT).`);
        this.markItemsChanged();
        return troops;
    },

    // open ground in rows in front of the building (wide spacing — the suits are big)
    havocSpawnSpots(bld, n, k = 0) {
        const out = [];
        const ok = (x, y) => this.isSpotWalkable(x, y, []) && !out.some(p => Math.hypot(p.x - x, p.y - y) < 28);
        const y0 = bld.y + (bld.radius || 32) + 30 + k * 16;
        for (let row = 0; row < 8 && out.length < n; row++) {
            for (let col = 0; col < 7 && out.length < n; col++) {
                const x = bld.x + (col - 3) * 32, y = y0 + row * 32;
                if (ok(x, y)) out.push({ x, y });
            }
        }
        for (let ring = 1; out.length < n && ring < 14; ring++) {
            const rad = (bld.radius || 32) + 24 + ring * 26, steps = 10 + ring * 4;
            for (let s = 0; s < steps && out.length < n; s++) {
                const a = (s / steps) * Math.PI * 2;
                const x = bld.x + Math.cos(a) * rad, y = bld.y + Math.sin(a) * rad;
                if (ok(x, y)) out.push({ x, y });
            }
        }
        while (out.length < n) out.push({ x: bld.x + (out.length % 5 - 2) * 30, y: bld.y + (bld.radius || 32) + 30 });
        return out;
    },

    // ------------------------------------------------------------------ suit state -----------------------------
    // Turns `u` (any player infantry, created or converted) into the HAVOC role. `pkg` = the box's stored state (null
    // = factory-fresh). For battalion-born Marines (pkg null) the box record and the Commander kit are created here.
    initHavocMarine(u, role, pkg, bn) {
        const R = HAVOC_ROLES[role];
        if (!R) return null;
        const def = UNIT_DEFS[R.type];
        let rec = null;
        if (!pkg) {
            // factory-fresh: a new box record, worn by this Marine
            rec = this.createSpecialItem('havoc_box');
            rec.state = 'carried'; rec.holderId = u.id; rec.entId = null; rec.equipped = true; rec.x = u.x; rec.y = u.y;
            rec.pkg = { role, bn: bn || 0 };
            if (!u.itemIds) u.itemIds = [];
            u.itemIds.push(rec.id);
            u.havocBorn = true;
        }
        u.type = R.type;
        u.name = def.name;
        u.havoc = role;
        u.havocBn = (pkg && pkg.bn) || bn || 0;
        if (rec) u.havocBoxId = rec.id;
        u.radius = HAVOC.radius;
        u.speed = def.speed; u.range = def.range; u.fireRate = def.fireRate; u.splash = 0; u.vision = def.vision; u.weapon = def.weapon;
        u.damage = Math.round(def.damage * (this.upgrades && this.upgrades.ballistics ? 1.25 : 1));
        u.unarmed = false;
        u.frontRank = !!def.frontRank;
        // ammunition: the box's own stock (never refilled by equipping), or a full factory load
        const lo = LOADOUTS[R.type];
        const ammoMult = this.diffMult ? this.diffMult('ammo') : 1;
        u.ammoType = lo.primary || null;
        u.ammoMax = {}; u.ammo = {};
        for (const [t, q] of Object.entries(lo.ammo)) {
            u.ammoMax[t] = Math.round(q * ammoMult);
            u.ammo[t] = pkg && pkg.ammo && typeof pkg.ammo[t] === 'number' ? Math.max(0, Math.min(u.ammoMax[t], pkg.ammo[t])) : u.ammoMax[t];
        }
        delete u.secondary; u.secCooldown = 0;
        u.magSize = 0; u.mag = 0; u.reloading = 0; u.reloadTime = 0;
        // weapon slots: magazine / cooldown / reload per hand
        u.hw = R.slots.map((s, i) => {
            const st = { cd: 0, rel: 0, mag: 0, at: -99 };
            if (s.kind === 'gun') {
                const saved = pkg && pkg.hw && pkg.hw[i];
                const avail = this.settings.ammo ? Math.floor(u.ammo[s.ammo] || 0) : s.mag;
                st.mag = saved && typeof saved.mag === 'number' ? Math.max(0, Math.min(s.mag, saved.mag, avail)) : Math.min(s.mag, avail);
                st.rel = saved && saved.rel > 0 ? saved.rel : 0;
            }
            return st;
        });
        // shield belt (lazy regeneration; a packed box keeps its charge and its remaining regen delay)
        const now = this.elapsedTime;
        u.shield = pkg && typeof pkg.shield === 'number' ? Math.max(0, Math.min(HAVOC.shieldMax, pkg.shield)) : HAVOC.shieldMax;
        u.shieldAt = now;
        u.shieldHitAt = pkg && pkg.delayLeft > 0 ? now - HAVOC.shieldDelay + pkg.delayLeft : now - HAVOC.shieldDelay;
        // V13: the Bulwark's handheld shield (an old box without the field starts full)
        if (role === 'bulwark') {
            const HS = HAVOC.handShield;
            u.hshield = pkg && typeof pkg.hshield === 'number' ? Math.max(0, Math.min(HS.max, pkg.hshield)) : HS.max;
            u.hshieldAt = now;
            u.hshieldHitAt = pkg && pkg.hdelayLeft > 0 ? now - HS.delay + pkg.hdelayLeft : now - HS.delay;
        } else { delete u.hshield; delete u.hshieldAt; delete u.hshieldHitAt; }
        // stimulant (absolute timeline, travels with the box) & Obliteration cooldown
        u.stimAt = pkg && typeof pkg.stimAt === 'number' ? pkg.stimAt : null;
        u.stimUsed = !!(pkg && pkg.stimUsed);
        if (role === 'demo') u.oblitReadyAt = pkg && typeof pkg.oblitReadyAt === 'number' ? pkg.oblitReadyAt : null;
        else delete u.oblitReadyAt;
        // medic: 12 treatments of its own (40 s recharge, the same as the ordinary Medic)
        if (role === 'medic') {
            u.treatMax = def.treatCharges;
            u.treatCharges = pkg && typeof pkg.treatCharges === 'number' ? Math.max(0, Math.min(u.treatMax, pkg.treatCharges)) : u.treatMax;
            u.treatCooldown = pkg && pkg.treatCooldown > 0 ? pkg.treatCooldown : 0;
            u.medIds = [];
        } else { delete u.treatCharges; delete u.treatMax; delete u.treatCooldown; delete u.medIds; }
        // main HP: exactly 500 (never multiplied by the armor research)
        u.maxHp = HAVOC.hp;
        if (!pkg) u.hp = HAVOC.hp;
        // the Commander's Radio & A-10 flare (bound to the kit — they travel in the box)
        if (!pkg && R.kit) {
            for (const t of R.kit) {
                const it = this.createSpecialItem(t);
                if (!it) continue;
                it.state = 'carried'; it.holderId = u.id; it.pkgId = rec.id; it.equipped = t === 'radio'; it.x = u.x; it.y = u.y;
                u.itemIds.push(it.id);
            }
        }
        return u;
    },

    // current shield charge (lazy regeneration)
    havocShield(ent) {
        if (!ent || !ent.havoc) return 0;
        const now = this.elapsedTime;
        const from = Math.max((ent.shieldHitAt || 0) + HAVOC.shieldDelay, ent.shieldAt || 0);
        return Math.min(HAVOC.shieldMax, (ent.shield || 0) + HAVOC.shieldRegen * Math.max(0, now - from));
    },

    // V13: the Bulwark's handheld shield charge (lazy regeneration; 0 for every other role)
    havocHandShield(ent) {
        if (!ent || ent.havoc !== 'bulwark' || typeof ent.hshield !== 'number') return 0;
        const HS = HAVOC.handShield, now = this.elapsedTime;
        const from = Math.max((ent.hshieldHitAt || 0) + HS.delay, ent.hshieldAt || 0);
        return Math.min(HS.max, ent.hshield + HS.regen * Math.max(0, now - from));
    },

    // 'available' | 'active' | 'exhaust' | 'consumed' (+ seconds left in that phase)
    havocStimPhase(ent) {
        if (!ent || ent.stimAt === null || ent.stimAt === undefined) return { phase: ent && ent.stimUsed ? 'consumed' : 'available', left: 0 };
        const t = this.elapsedTime - ent.stimAt;
        if (t < HAVOC.stimActive) return { phase: 'active', left: HAVOC.stimActive - t };
        if (t < HAVOC.stimActive + HAVOC.stimExhaust) return { phase: 'exhaust', left: HAVOC.stimActive + HAVOC.stimExhaust - t };
        return { phase: 'consumed', left: 0 };
    },

    // personal exhaustion of the soldier (survives REMOVE HAVOC EQUIPMENT / swapping boxes)
    havocExhausted(ent) { return !!ent && ent.exhaustUntil > this.elapsedTime; },

    havocMods(ent) {
        const ph = ent.havoc ? this.havocStimPhase(ent).phase : null;
        if (ph === 'active') return HAVOC.stim;
        if (ph === 'exhaust' || this.havocExhausted(ent)) return HAVOC.exhaust;
        return null;
    },

    // movement profile (game.js getMoveProfile hook): the heavy suit, sharpened by the stimulant
    havocMoveProfile(ent) {
        const base = MOVE_PROFILES[ent.type] || DEFAULT_INFANTRY_PROFILE;
        const m = this.havocMods(ent);
        if (!m) return base;
        const key = (m === HAVOC.stim ? 's' : 'x') + ent.type;
        const cache = this._havocProf || (this._havocProf = {});
        if (!cache[key]) cache[key] = Object.assign({}, base, { accel: base.accel * m.accel, brake: base.brake * m.accel });
        return cache[key];
    },

    // ------------------------------------------------------------------ stimulant ------------------------------
    useHavocStim(ent) {
        if (!ent || !ent.havoc) return false;
        const ph = this.havocStimPhase(ent);
        if (ph.phase !== 'available' || ent.stimUsed) { sfx.playRadioAck('alert'); this.showRadio(`💉 ${ent.name.toUpperCase()}: COMBAT STIMULANT ${ph.phase === 'active' ? 'ALREADY ACTIVE' : (ph.phase === 'exhaust' ? 'SPENT — EXHAUSTED' : 'ALREADY CONSUMED')}.`); return false; }
        if (this.havocExhausted(ent)) { sfx.playRadioAck('alert'); this.showRadio(`💉 ${ent.name.toUpperCase()} IS STILL EXHAUSTED FROM A STIMULANT — IT CANNOT TAKE ANOTHER YET.`); return false; }
        ent.stimAt = this.elapsedTime;
        ent.stimUsed = true;
        this.spawnImpactParticles(ent.x, ent.y, '#ff4d3a', 10);
        sfx.playRadioAck('confirm');
        this.showRadio(`💉 ${ent.name.toUpperCase()}: COMBAT STIMULANT INJECTED — 60 s OF PEAK PERFORMANCE, THEN 60 s OF EXHAUSTION.`);
        this.updateCommandGrid();
        return true;
    },

    // ------------------------------------------------------------------ equip / remove -------------------------
    // the transport a unit is riding in (null when it is in the world)
    findTransportOf(ent) {
        const walk = (list) => { for (const v of list) { if (v.passengers && v.passengers.includes(ent)) return v; if (v.passengers && v.passengers.length) { const r = walk(v.passengers); if (r) return r; } } return null; };
        return walk(this.entities);
    },

    // why `ent` cannot put on box `rec` right now (null = it can)
    havocEquipBlock(ent, rec) {
        if (!ent || !rec || rec.type !== 'havoc_box') return 'NOT A HAVOC EQUIPMENT BOX';
        if (rec.state !== 'carried' || rec.holderId !== ent.id) return 'THE SOLDIER MUST CARRY THE BOX FIRST (RIGHT-CLICK IT TO PICK IT UP)';
        if (rec.equipped) return 'THAT BOX IS ALREADY WORN';
        if (ent.havoc) return `${ent.name.toUpperCase()} IS ALREADY WEARING HAVOC EQUIPMENT`;
        if (!SPECIAL_ITEM_DEFS.havoc_box.compatible(this, ent)) return SPECIAL_ITEM_DEFS.havoc_box.incompatibleReason(this, ent);
        if (!(ent.hp > 0)) return 'NO LIVING WEARER';
        if (ent.hoistTimer > 0 || ent.rappelTimer > 0 || ent.climbT > 0 || ent.state === 'hoist' || ent.state === 'hoistwait') return 'NOT WHILE ON A ROPE OR CLIMBING';
        const role = rec.pkg && rec.pkg.role;
        if (!HAVOC_ROLES[role]) return 'THE BOX IS DAMAGED (UNKNOWN ROLE)';
        // Command Pop: the soldier already counts 1, the suit makes it 2
        if (!this.cheatOn('infinitePop')) {
            this.recalcPopulation();
            const add = (UNIT_DEFS[HAVOC_ROLES[role].type].pop || 2) - ((UNIT_DEFS[ent.type] && UNIT_DEFS[ent.type].pop) || 0);
            if (this.popUsed + add > this.popMax) return `COMMAND LIMIT REACHED (${this.popUsed}/${this.popMax}) — A HAVOC MARINE NEEDS ${add} MORE POP`;
        }
        // transport seats: aboard a vehicle the suit needs one more seat
        const veh = this.findTransportOf(ent);
        if (veh) {
            const add = HAVOC.seats - this.passengerSlots(ent);
            if (this.passengerLoad(veh) + add > (veh.capacity || 0)) return `NO ROOM ABOARD ${veh.name.toUpperCase()} (${this.passengerLoad(veh)}/${veh.capacity} SEATS) — A HAVOC MARINE NEEDS 2 SEATS`;
        }
        return null;
    },

    havocEquipBox(ent, rec) {
        const why = this.havocEquipBlock(ent, rec);
        if (why) { sfx.playRadioAck('alert'); this.showRadio(`❌ CANNOT EQUIP HAVOC GEAR: ${why}.`); return false; }
        const pkg = rec.pkg;
        const inWorld = this.entities.includes(ent);
        if (inWorld) this.stopUnit(ent);
        // stash the soldier's own kit (restored exactly when the suit comes off; no healing, no free ammunition)
        const k = {
            type: ent.type, name: ent.name, maxHp: ent.maxHp, speed: ent.speed, range: ent.range, damage: ent.damage, fireRate: ent.fireRate,
            splash: ent.splash || 0, vision: ent.vision, weapon: ent.weapon, unarmed: !!ent.unarmed, radius: ent.radius || 10, frontRank: ent.frontRank,
            ammoType: ent.ammoType, ammo: Object.assign({}, ent.ammo || {}), ammoMax: Object.assign({}, ent.ammoMax || {}),
            mag: ent.mag || 0, reloading: ent.reloading || 0, secMag: ent.secMag, secondary: ent.secondary ? Object.assign({}, ent.secondary) : null,
            vetHm: ent.vet ? (ent.vet.hm || 1) : 1   // Veterancy: the rank HP multiplier baked into maxHp above
        };
        if (ent.treatMax) { k.treatCharges = ent.treatCharges; k.treatMax = ent.treatMax; k.treatCooldown = ent.treatCooldown; }
        if (ent.type === 'fooddelivery') { k.foodCargo = ent.foodCargo || 0; k.zone = ent.zone || null; }
        const frac = ent.maxHp > 0 ? Math.max(0, Math.min(1, ent.hp / ent.maxHp)) : 1;
        ent._baseKit = k;
        ent.havocBoxId = rec.id;
        ent.havocBorn = false;
        if (ent.type === 'fooddelivery') { ent.zone = null; ent._bnd = null; }
        this.initHavocMarine(ent, pkg.role, pkg, pkg.bn);
        ent.hp = Math.max(1, Math.round(HAVOC.hp * frac));   // proportional — no healing exploit
        if (ent.vet) { ent.vet.hm = 1; this.vetSyncHp(ent, true); }   // Veterancy: the soldier's rank applies to the suit's 500 HP
        // unpack the Commander's Radio & flare
        const contents = (pkg.contents || []).slice();
        for (const id of contents) {
            const it = this.getItem(id);
            if (!it || it.state !== 'packed' || it.boxId !== rec.id) continue;
            it.state = 'carried'; it.holderId = ent.id; it.pkgId = rec.id; it.boxId = null; it.entId = null;
            it.equipped = it.type === 'radio' ? it.wasEquipped !== false : false;
            if (!ent.itemIds.includes(it.id)) ent.itemIds.push(it.id);
        }
        pkg.contents = [];
        rec.equipped = true;
        this.spawnImpactParticles(ent.x, ent.y, '#62d6e6', 10);
        sfx.playRadioAck('build');
        this.showRadio(`🛡 ${k.name.toUpperCase()} SUITED UP AS A HAVOC ${HAVOC_ROLES[pkg.role].label} (2 POP, 2 SEATS · ${Math.ceil(ent.hp)}/${HAVOC.hp} HP).`);
        this.recalcPopulation();
        this.markItemsChanged();
        this.updateCommandGrid();
        return true;
    },

    // Writes the wearer's live HAVOC state into the box record (and packs the bound kit items into it)
    havocPackKit(ent, rec, packContents = true) {
        if (!ent || !rec) return;
        const now = this.elapsedTime;
        const R = this.havocRole(ent);
        const pkg = rec.pkg || (rec.pkg = {});
        pkg.role = ent.havoc;
        pkg.bn = ent.havocBn || pkg.bn || 0;
        pkg.ammo = Object.assign({}, ent.ammo || {});
        pkg.hw = (ent.hw || []).map(w => ({ mag: w.mag || 0, rel: w.rel > 0 ? w.rel : 0 }));
        pkg.shield = Math.round(this.havocShield(ent) * 10) / 10;
        pkg.delayLeft = Math.max(0, (ent.shieldHitAt || 0) + HAVOC.shieldDelay - now);
        if (ent.havoc === 'bulwark') {   // V13: the handheld shield travels with the box (never refilled by re-equipping)
            pkg.hshield = Math.round(this.havocHandShield(ent) * 10) / 10;
            pkg.hdelayLeft = Math.max(0, (ent.hshieldHitAt || 0) + HAVOC.handShield.delay - now);
        }
        pkg.stimAt = typeof ent.stimAt === 'number' ? ent.stimAt : null;
        pkg.stimUsed = !!ent.stimUsed;
        if (ent.havoc === 'demo') pkg.oblitReadyAt = typeof ent.oblitReadyAt === 'number' ? ent.oblitReadyAt : null;
        if (ent.havoc === 'medic') { pkg.treatCharges = ent.treatCharges; pkg.treatCooldown = ent.treatCooldown || 0; }
        if (!packContents) return;
        if (!pkg.contents) pkg.contents = [];
        for (const id of (ent.itemIds || []).slice()) {
            const it = this.getItem(id);
            if (!it || it.pkgId !== rec.id) continue;
            it.wasEquipped = !!it.equipped;
            it.state = 'packed'; it.boxId = rec.id; it.holderId = null; it.entId = null; it.equipped = false; it.installed = false;
            if (!pkg.contents.includes(it.id)) pkg.contents.push(it.id);
            ent.itemIds = ent.itemIds.filter(i => i !== it.id);
        }
        void R;
        rec.equipped = false;
    },

    // REMOVE HAVOC EQUIPMENT: back to an ordinary soldier; the box (exactly one) lands next to him
    havocRemove(ent, quiet = false) {
        if (!ent || !ent.havoc) return false;
        if (!this.entities.includes(ent)) { if (!quiet) { sfx.playRadioAck('alert'); this.showRadio('❌ UNLOAD THE MARINE FIRST — HAVOC EQUIPMENT CAN ONLY BE REMOVED ON THE GROUND.'); } return false; }
        if (ent.climbT > 0 || ent.hoistTimer > 0 || ent.rappelTimer > 0) return false;
        let rec = this.getItem(ent.havocBoxId);
        if (!rec || rec.type !== 'havoc_box') {
            // should never happen (a worn suit always has its record) — recreate the one box rather than losing the kit
            rec = this.createSpecialItem('havoc_box');
            rec.state = 'carried'; rec.holderId = ent.id; rec.pkg = { role: ent.havoc };
            if (!ent.itemIds.includes(rec.id)) ent.itemIds.push(rec.id);
            ent.havocBoxId = rec.id;
        }
        const ph = this.havocStimPhase(ent);
        this.stopUnit(ent);
        this.havocPackKit(ent, rec, true);
        // the stimulant's crash stays with the soldier (swapping equipment never skips the exhaustion)
        if (ph.phase === 'active' || ph.phase === 'exhaust') ent.exhaustUntil = ent.stimAt + HAVOC.stimActive + HAVOC.stimExhaust;
        const frac = Math.max(0, Math.min(1, ent.hp / (ent.maxHp || HAVOC.hp)));   // (= HAVOC.hp unless a rank raised it)
        this.havocRestoreBase(ent);
        ent.hp = Math.max(1, Math.round(ent.maxHp * frac));
        this.vetSyncHp(ent, true);   // Veterancy: the soldier's rank applies to his own kit again
        // the box goes on the ground next to the soldier (forced when nothing is clear — it is never lost)
        const a = (ent.angle || 0) + Math.PI;
        this.spawnItemOnGround(rec, ent.x + Math.cos(a) * (ent.radius + 14), ent.y + Math.sin(a) * (ent.radius + 14), true);
        this.recalcPopulation();
        if (!quiet) { sfx.playRadioAck('select'); this.showRadio(`📦 ${ent.name.toUpperCase()} REMOVED THE HAVOC EQUIPMENT — THE BOX IS ON THE GROUND (${Math.ceil(ent.hp)}/${ent.maxHp} HP).`); }
        this.markItemsChanged();
        this.updateCommandGrid();
        return true;
    },

    // back to the stashed kit, or a fresh Assault Rifleman kit for a battalion-born Marine
    havocRestoreBase(ent) {
        let k = ent._baseKit;
        if (!k) {
            const d = UNIT_DEFS.rifleman, hpM = this.upgrades && this.upgrades.armor ? 1.25 : 1, dmM = this.upgrades && this.upgrades.ballistics ? 1.25 : 1;
            const lo = LOADOUTS.rifleman, am = this.diffMult ? this.diffMult('ammo') : 1;
            const ammo = {}, ammoMax = {};
            for (const [t, q] of Object.entries(lo.ammo)) { ammoMax[t] = Math.round(q * am); ammo[t] = ammoMax[t]; }
            k = { type: 'rifleman', name: d.name, maxHp: Math.round(d.hp * hpM), speed: d.speed, range: d.range, damage: Math.round(d.damage * dmM), fireRate: d.fireRate,
                  splash: d.splash || 0, vision: d.vision, weapon: d.weapon, unarmed: false, radius: 10, frontRank: d.frontRank, ammoType: lo.primary, ammo, ammoMax, mag: undefined, reloading: 0, secondary: null };
        }
        if (ent.vet) ent.vet.hm = k.vetHm || 1;   // Veterancy: what the stashed max HP already includes (re-synced by the caller)
        ent.type = k.type; ent.name = k.name; ent.maxHp = k.maxHp; ent.speed = k.speed; ent.range = k.range; ent.damage = k.damage; ent.fireRate = k.fireRate;
        ent.splash = k.splash; ent.vision = k.vision; ent.weapon = k.weapon; ent.radius = k.radius || 10; ent.frontRank = k.frontRank;
        if (k.unarmed) ent.unarmed = true; else delete ent.unarmed;
        ent.ammoType = k.ammoType; ent.ammo = Object.assign({}, k.ammo); ent.ammoMax = Object.assign({}, k.ammoMax);
        ent.mag = k.mag; ent.reloading = k.reloading || 0;
        if (k.secondary) { ent.secondary = Object.assign({}, k.secondary); ent.secMag = k.secMag; ent.secCooldown = 0; } else delete ent.secondary;
        if (k.treatMax) { ent.treatCharges = k.treatCharges; ent.treatMax = k.treatMax; ent.treatCooldown = k.treatCooldown || 0; }
        else { delete ent.treatCharges; delete ent.treatMax; delete ent.treatCooldown; }
        if (k.type === 'fooddelivery') { ent.foodCargo = k.foodCargo || 0; ent.zone = k.zone || null; if (!ent.fd) ent.fd = { job: null, status: 'NO ZONE', scan: 0 }; }
        for (const f of ['havoc', 'havocBoxId', 'havocBn', 'havocBorn', 'hw', 'shield', 'shieldAt', 'shieldHitAt', 'shieldFlashAt', 'frontFlashAt', 'hshield', 'hshieldAt', 'hshieldHitAt', 'stimAt', 'stimUsed',
            'oblitReadyAt', 'medIds', '_medScan', '_medFx', '_baseKit', '_hvAmmoWarn']) delete ent[f];
        this.initMagazine(ent);
    },

    // death / infection of a wearer: the kit is packed so exactly one box falls (dropItemsOnDeath then drops it)
    havocPackForDeath(ent) {
        if (!ent || !ent.havoc) return;
        const rec = this.getItem(ent.havocBoxId);
        if (!rec || rec.state !== 'carried' || rec.holderId !== ent.id) return;
        this.havocPackKit(ent, rec, true);
    },

    // a worn suit, or a kit item bound to the suit its holder is wearing: cannot be dropped / stored on its own and
    // takes no carrying space
    havocItemLocked(rec) {
        if (!rec || rec.state !== 'carried') return false;
        if (rec.type === 'havoc_box') return !!rec.equipped;
        if (!rec.pkgId) return false;
        const box = this.getItem(rec.pkgId);
        return !!box && box.type === 'havoc_box' && box.equipped && box.holderId === rec.holderId;
    },

    // ownership sweep: a kit item whose holder vanished goes back to its suit's wearer, or into the box
    havocRepack(rec) {
        const box = this.getItem(rec.pkgId);
        if (!box || box.type !== 'havoc_box') return false;
        if (box.state === 'carried' && box.equipped) {
            const h = this.findItemHolder(box.id);
            if (h && h.holder.havocBoxId === box.id) {
                rec.holderId = h.holder.id;
                if (!h.holder.itemIds.includes(rec.id)) h.holder.itemIds.push(rec.id);
                return true;
            }
        }
        rec.wasEquipped = !!rec.equipped;
        rec.state = 'packed'; rec.boxId = box.id; rec.holderId = null; rec.entId = null; rec.equipped = false; rec.installed = false;
        const pkg = box.pkg || (box.pkg = {});
        if (!pkg.contents) pkg.contents = [];
        if (!pkg.contents.includes(rec.id)) pkg.contents.push(rec.id);
        return true;
    },

    // human-readable box state (item chip / panel)
    havocBoxStatus(rec) {
        const p = rec && rec.pkg;
        if (!p || !HAVOC_ROLES[p.role]) return '';
        const R = HAVOC_ROLES[p.role];
        if (rec.equipped) return `${R.label} KIT · WORN`;
        let stim = 'STIM READY';
        if (typeof p.stimAt === 'number') {
            const t = this.elapsedTime - p.stimAt;
            stim = t < HAVOC.stimActive ? 'STIM ACTIVE' : (t < HAVOC.stimActive + HAVOC.stimExhaust ? 'STIM EXHAUSTION' : 'STIM USED');
        } else if (p.stimUsed) stim = 'STIM USED';
        const sh = typeof p.shield === 'number' ? Math.floor(p.shield) : HAVOC.shieldMax;
        const hs = p.role === 'bulwark' ? ` · HAND SHIELD ${typeof p.hshield === 'number' ? Math.floor(p.hshield) : HAVOC.handShield.max}/${HAVOC.handShield.max}` : '';   // V13
        return `${R.label} KIT · SHIELD ${sh}/${HAVOC.shieldMax}${hs} · ${stim}`;
    },

    // ------------------------------------------------------------------ damage hook ----------------------------
    // damageEntity → the share of `amount` that reaches the main HP: stimulant / exhaustion resistance, the Bulwark's
    // frontal shield, then the 200 HP belt shield (excess carries over).
    havocAbsorb(ent, amount) {
        if (!(amount > 0)) return amount;
        const m = this.havocMods(ent);
        if (m) amount *= m.resist;
        const now = this.elapsedTime;
        if (ent.havoc === 'bulwark') {
            const src = this._hitFrom || this._blast;
            if (src && typeof src.x === 'number') {
                const a = Math.atan2(src.y - ent.y, src.x - ent.x);
                if (Math.hypot(src.x - ent.x, src.y - ent.y) > 1 && this.angleDiff(a, ent.angle || 0) <= HAVOC.bulwark.frontArc) {
                    // V13: a frontal hit is taken by the handheld shield's own 500 HP first; the overflow carries on
                    const hs = this.havocHandShield(ent);
                    if (hs > 0) {
                        const ht = Math.min(hs, amount);
                        ent.hshield = hs - ht; ent.hshieldAt = now; ent.hshieldHitAt = now;
                        amount -= ht;
                        ent.frontFlashAt = now;
                    } else if (typeof ent.hshield === 'number') { ent.hshield = 0; ent.hshieldAt = now; ent.hshieldHitAt = now; }   // broken: regen waits
                    if (!(amount > 0)) return 0;
                }
            }
        }
        const sh = this.havocShield(ent);
        const take = Math.min(sh, amount);
        ent.shield = sh - take;
        ent.shieldAt = now;
        ent.shieldHitAt = now;
        if (take > 0) ent.shieldFlashAt = now;
        return amount - take;
    },

    // ------------------------------------------------------------------ per-frame unit update ------------------
    // called at the very start of updateFriendlyMobile for Marines and for exhausted ex-Marines
    updateHavocUnit(ent, dt) {
        if (!ent.havoc) {
            // an ordinary soldier still crashing from a stimulant taken in a suit
            const def = UNIT_DEFS[ent.type];
            if (!def) return;
            if (this.havocExhausted(ent)) { ent.speed = def.speed * HAVOC.exhaust.speed; ent.fireRate = def.fireRate * HAVOC.exhaust.fire; }
            else { ent.speed = def.speed; ent.fireRate = def.fireRate; delete ent.exhaustUntil; }
            return;
        }
        const def = UNIT_DEFS[ent.type];
        const m = this.havocMods(ent);
        ent.speed = def.speed * (m ? m.speed : 1);
        if (ent.exhaustUntil && !this.havocExhausted(ent)) delete ent.exhaustUntil;
        const R = this.havocRole(ent);
        if (!R || !ent.hw) return;
        // timers per slot (cooldowns & reloads run in parallel)
        for (let i = 0; i < R.slots.length; i++) {
            const s = R.slots[i], w = ent.hw[i] || (ent.hw[i] = { cd: 0, rel: 0, mag: 0, at: -99 });
            if (w.cd > 0) w.cd = Math.max(0, w.cd - dt);
            if (s.kind === 'gun' && w.rel > 0) {
                w.rel = Math.max(0, w.rel - dt);
                if (w.rel === 0) w.mag = Math.min(s.mag, w.mag + Math.max(0, Math.min(s.mag, this.havocReserve(ent, s, w))));
            }
        }
        if (ent.hoistTimer > 0 || ent.rappelTimer > 0 || ent.climbT > 0) return;
        // off-hand guns (every gun after the first) with their own target, melee saws, the Bulwark's shield, the
        // Medical Pack. The first gun only ever fires through the normal combat control (havocTryFire), so attack
        // orders and the strict target keep their priority.
        const primary = R.slots.findIndex(q => q.kind === 'gun');
        for (let i = 0; i < R.slots.length; i++) {
            const s = R.slots[i];
            if (s.kind === 'gun') { if (i !== primary) this.havocSecondaryFire(ent, i, s); }
            else if (s.kind === 'melee') this.havocMelee(ent, i, s, m);
            else if (s.kind === 'shield') this.havocBulwarkZap(ent, i, s, dt);
            else if (s.kind === 'med') this.havocMedPack(ent, dt, m);
        }
    },

    havocReserve(ent, s, w) {
        if (!this.settings.ammo || !ent.ammo || ent.ammo[s.ammo] === undefined) return Infinity;
        return Math.max(0, Math.floor(ent.ammo[s.ammo]) - (w.mag || 0));
    },

    havocStartReload(ent, s, w) {
        if (w.rel > 0 || w.mag >= s.mag) return false;
        if (this.havocReserve(ent, s, w) <= 0) return false;
        w.rel = s.reload;
        return true;
    },

    // world position of a weapon slot's muzzle (combat-control muzzlePoint hook; flame stream follows it)
    havocMuzzle(ent, idx = null) {
        const R = this.havocRole(ent);
        let s = null;
        if (R) {
            if (idx !== null && R.slots[idx]) s = R.slots[idx];
            else s = R.slots.find(q => q.weapon === 'flame') || R.slots.find(q => q.kind === 'gun') || null;
        }
        const mz = s && s.muzzle ? s.muzzle : { dx: 12, dy: 0 };
        const a = ent.angle || 0, ca = Math.cos(a), sa = Math.sin(a);
        const lift = ent.onWall || ent.elevated ? 7 : 0;
        return { x: ent.x + mz.dx * ca - mz.dy * sa, y: ent.y + mz.dx * sa + mz.dy * ca - lift };
    },

    // tryFire hook: the primary target (strict / attack order / automatic) — every gun in range shoots at it
    havocTryFire(ent, tx, ty) {
        const R = this.havocRole(ent);
        if (!R || !ent.hw) return false;
        const tid = ent._aimTid !== undefined ? ent._aimTid : null;
        const t = tid !== null ? this.getEntityById(tid) : null;
        const d = Math.hypot(tx - ent.x, ty - ent.y) - (t ? (t.radius || 0) * 0.5 : 0);
        const rangeMul = (ent.onWall ? WALL_RANGE_BONUS : 1) * this.fogRangeMult(ent);   // Random events: Foggy Weather
        let any = false;
        for (let i = 0; i < R.slots.length; i++) {
            const s = R.slots[i];
            if (s.kind !== 'gun' || d > s.range * rangeMul) continue;
            if (this.havocFireSlot(ent, i, s, tx, ty, tid)) any = true;
        }
        return any;
    },

    // off hand: its own target inside the frontal arc (or the strict target only)
    havocSecondaryFire(ent, i, s) {
        const w = ent.hw[i];
        if (!w || w.cd > 0 || w.rel > 0) return;
        if (ent.unarmed || ent.state === 'board') return;
        const range = s.range * (ent.onWall ? WALL_RANGE_BONUS : 1) * this.fogRangeMult(ent);   // Random events: Foggy Weather
        let tgt = null;
        // the target the Marine is already engaging comes first (both hands on it), then a target of its own
        const prim = ent._aimTid ? this.getEntityById(ent._aimTid) : null;
        const usable = (t) => !!t && t.hp > 0 && this.areHostile('player', t.faction) && Math.hypot(t.x - ent.x, t.y - ent.y) <= range + (t.radius || 0) * 0.5 && this.isEntityVisible(t) && this.hasFireLine(ent, t);
        if (prim && (!ent.strictTargetId || prim.id === ent.strictTargetId) && usable(prim)) tgt = prim;
        else if (ent.strictTargetId) {
            const t = this.getEntityById(ent.strictTargetId);
            if (usable(t)) tgt = t;
        } else {
            // cached per slot, re-scanned on a short staggered timer (never a full search every frame)
            let t = w.tid ? this.getEntityById(w.tid) : null;
            if (t && (t.hp <= 0 || !this.areHostile('player', t.faction) || Math.hypot(t.x - ent.x, t.y - ent.y) > range || !this.isEntityVisible(t))) t = null;
            if (!t && this.elapsedTime >= (w.scanAt || 0)) {
                w.scanAt = this.elapsedTime + 0.2 + Math.random() * 0.12;
                t = this.findNearestEnemy(ent.x, ent.y, range, false, (e) => this.angleDiff(Math.atan2(e.y - ent.y, e.x - ent.x), ent.angle || 0) <= HAVOC.secondaryArc && this.hasFireLine(ent, e));
            }
            w.tid = t ? t.id : null;
            tgt = t;
        }
        if (!tgt) return;
        if (this.angleDiff(Math.atan2(tgt.y - ent.y, tgt.x - ent.x), ent.angle || 0) > HAVOC.secondaryArc) return;
        this.havocFireSlot(ent, i, s, tgt.x, tgt.y, tgt.id);
    },

    // one shot from one weapon slot: own cooldown, own magazine, own reload, own muzzle
    havocFireSlot(ent, i, s, tx, ty, tid) {
        if (ent.panic && (ent.panic.k === 'flee' || ent.panic.k === 'cower')) return false;   // Veterancy & morale
        const w = ent.hw[i];
        if (!w || w.cd > 0 || w.rel > 0) return false;
        if (this.settings.ammo && !(ent.ammo[s.ammo] > 0)) { this.havocOutOfAmmo(ent, s); return false; }
        if (w.mag <= 0) { this.havocStartReload(ent, s, w); return false; }
        const m = this.havocMods(ent);
        this.useAmmo(ent, s.ammo);
        w.mag = Math.max(0, w.mag - 1);
        if (w.mag <= 0 || s.single) this.havocStartReload(ent, s, w);
        w.cd = s.rate * (m ? m.fire : 1);
        w.at = this.elapsedTime;
        ent.recoilAt = this.elapsedTime;
        if (ent.food !== undefined && ent.food <= 0) { tx += (Math.random() - 0.5) * 90; ty += (Math.random() - 0.5) * 90; }
        const proxy = Object.create(ent);   // id, position, faction, elevation of the Marine — the slot's own weapon stats
        proxy.damage = Math.round(s.dmg * (this.upgrades && this.upgrades.ballistics ? 1.25 : 1));
        proxy.splash = s.splash || 0;
        proxy.weapon = s.weapon;
        const extra = s.burn ? { burn: true } : (s.incendiary ? { incendiary: true } : null);
        this.fireProjectile(proxy, tx, ty, s.weapon, { origin: this.havocMuzzle(ent, i), targetId: tid, extra });
        return true;
    },

    havocOutOfAmmo(ent, s) {
        if (ent._hvAmmoWarn && this.elapsedTime - ent._hvAmmoWarn < 20) return;
        ent._hvAmmoWarn = this.elapsedTime;
        if (this.elapsedTime - (this.lastAmmoRadio || -99) > 5) {
            this.lastAmmoRadio = this.elapsedTime;
            this.showRadio(`⚠ ${ent.name.toUpperCase()}: ${s.name.toUpperCase()} IS OUT OF ${AMMO_DEFS[s.ammo].name.toUpperCase()} — SEND A SUPPLY VEHICLE!`);
        }
    },

    // impact extras of HAVOC rounds (combat.js applyProjectileImpact): flamethrower ignites what it touches, the
    // incendiary grenade bursts in a V13 explosion and sets everything in the blast alight
    havocImpactExtras(p) {
        if (p.incendiary) {
            this.spawnExplosion(p.x, p.y, Math.max(20, p.splash || 30), 'rockets', { scale: 0.75 });
            this.forEachInRadius(p.x, p.y, (p.splash || 30) + MAX_ENTITY_RADIUS, (e) => {
                if (!this.areHostile(p.faction, e.faction)) return;
                if (Math.hypot(e.x - p.x, e.y - p.y) <= (p.splash || 30) + (e.radius || 0)) this.igniteEntity(e, BURN.dps, BURN.dur, 0);
            });
        } else if (p.burn) {
            this.forEachInRadius(p.x, p.y, (p.splash || 12) + MAX_ENTITY_RADIUS, (e) => {
                if (!this.areHostile(p.faction, e.faction)) return;
                if (Math.hypot(e.x - p.x, e.y - p.y) <= (p.splash || 12) + (e.radius || 0)) this.igniteEntity(e, BURN.dps, BURN.dur, 0);
            });
        }
    },

    // melee saw: one swing hits every enemy inside the arc once (strict target: swings only when it is in reach)
    havocMelee(ent, i, s, m) {
        const w = ent.hw[i];
        if (w.cd > 0 || ent.state === 'board') return;
        const reach = s.reach, arc = s.arc, a0 = ent.angle || 0;
        const hits = [];
        this.forEachInRadius(ent.x, ent.y, ent.radius + reach + MAX_ENTITY_RADIUS, (e) => {
            if (e.isAir || e._removed || !(e.hp > 0) || !this.areHostile('player', e.faction)) return;
            if (e.category !== 'zombie' && e.category !== 'merc' && e.category !== 'hive' && e.category !== 'mercstruct' && e.category !== 'fort') return;
            const d = Math.hypot(e.x - ent.x, e.y - ent.y);
            if (d > ent.radius + reach + (e.radius || 0)) return;
            if (d > 2 && this.angleDiff(Math.atan2(e.y - ent.y, e.x - ent.x), a0) > arc) return;
            hits.push(e);
        });
        if (!hits.length) return;
        if (ent.strictTargetId && !hits.some(e => e.id === ent.strictTargetId)) return;
        w.cd = s.rate * (m ? m.fire : 1);
        w.at = this.elapsedTime;
        const dmg = Math.round(s.dmg * (m ? m.melee : 1) * (this.upgrades && this.upgrades.ballistics ? 1.25 : 1) * this.vetDmgMult(ent));   // Veterancy: rank damage
        const src = { sx: ent.x, sy: ent.y, shooterId: ent.id, targetId: null };
        for (const e of hits) {
            if (e._removed) continue;
            if (e.category === 'zombie') this.onZombieHit(e, src);
            if (s.heat) this.igniteEntity(e, BURN.dps, 3, 0);
            const prevBy = this._dmgBy; this._dmgBy = ent;   // Veterancy: melee experience
            this.damageEntity(e, dmg, 'player');
            this._dmgBy = prevBy;
            this.spawnImpactParticles(e.x, e.y, s.heat ? '#ff9b42' : '#c9d1d9', 3);
        }
        if (this.isWorldPointVisible(ent.x, ent.y)) sfx.at(ent.x, ent.y).playGunshot('shotgun');
        this.raiseAlert(ent.x, ent.y, 0.08);
    },

    // Bulwark: an electrical discharge from the shield every few seconds (modest damage + a shove, front arc only)
    havocBulwarkZap(ent, i, s, dt) {
        const w = ent.hw[i];
        if (w.cd > 0 || ent.state === 'board') return;
        const B = HAVOC.bulwark, a0 = ent.angle || 0;
        const hits = [];
        this.forEachInRadius(ent.x, ent.y, B.zapRange + MAX_ENTITY_RADIUS, (e) => {
            if (hits.length >= B.zapMax || e.isAir || e._removed || !(e.hp > 0) || !this.areHostile('player', e.faction)) return;
            if (e.category !== 'zombie' && e.category !== 'merc') return;
            const d = Math.hypot(e.x - ent.x, e.y - ent.y);
            if (d > B.zapRange + (e.radius || 0)) return;
            if (this.angleDiff(Math.atan2(e.y - ent.y, e.x - ent.x), a0) > B.zapArc) return;
            hits.push([e, d]);
        });
        if (!hits.length) return;
        w.cd = B.zapEvery;
        w.at = this.elapsedTime;
        const sx = ent.x + Math.cos(a0) * 12, sy = ent.y + Math.sin(a0) * 12;
        const src = { sx: ent.x, sy: ent.y, shooterId: ent.id, targetId: null };
        if (!this.havocZaps) this.havocZaps = [];
        const dmg = Math.round(B.zapDmg * (this.upgrades && this.upgrades.ballistics ? 1.25 : 1));
        for (const [e] of hits) {
            this.havocZaps.push({ x1: sx, y1: sy, x2: e.x, y2: e.y, t0: this.elapsedTime, seed: Math.random() * 1000 });
            if (e.category === 'zombie') this.onZombieHit(e, src);
            this.damageEntity(e, dmg, 'player');
        }
        if (this.havocZaps.length > 40) this.havocZaps.splice(0, this.havocZaps.length - 40);
        this.applyBlastKnockback(ent.x, ent.y, B.zapRange, 'shock', hits.filter(([e]) => !e._removed));
        this.spawnImpactParticles(sx, sy, '#a5d6ff', 6);
        if (this.isWorldPointVisible(ent.x, ent.y)) sfx.at(ent.x, ent.y).playGunshot('pistol');
    },

    // Medic: Medical Pack — up to 5 patients at once (the Medic included), re-chosen on a short scan timer
    havocMedPack(ent, dt, m) {
        ent._medScan = (ent._medScan || 0) - dt;
        const R = HAVOC.medRange;
        const valid = (p) => !!p && !p._removed && p.hp > 0 && p.hp < p.maxHp && (p === ent || (this.isHealable(ent, p) && Math.hypot(p.x - ent.x, p.y - ent.y) <= R + 30));
        let ids = (ent.medIds || []).filter(id => valid(id === ent.id ? ent : this.getEntityById(id)));
        // the Medic is one of its own five patients: a wounded Medic always treats itself (it takes a place at once)
        if (valid(ent) && !ids.includes(ent.id)) { if (ids.length >= HAVOC.medPatients) ids.pop(); ids.unshift(ent.id); }
        if (ent._medScan <= 0 && ids.length < HAVOC.medPatients) {
            ent._medScan = HAVOC.medScan;
            const cands = [];
            this.forEachInRadius(ent.x, ent.y, R, (p) => {
                if (ids.includes(p.id) || p === ent || !this.isHealable(ent, p) || Math.hypot(p.x - ent.x, p.y - ent.y) > R) return;
                cands.push([p, p.hp / p.maxHp]);
            });
            cands.sort((a, b) => a[1] - b[1]);
            for (const [p] of cands) { if (ids.length >= HAVOC.medPatients) break; ids.push(p.id); }
        }
        ent.medIds = ids;
        if (!ids.length) return;
        const rate = HAVOC.medRate * (m ? m.med : 1) * dt;
        for (const id of ids) {
            const p = id === ent.id ? ent : this.getEntityById(id);
            if (!p) continue;
            p.hp = Math.min(p.maxHp, p.hp + rate);
        }
        ent._medFx = (ent._medFx || 0) + dt;
        if (ent._medFx >= 0.8) {
            ent._medFx = 0;
            for (const id of ids) { const p = id === ent.id ? ent : this.getEntityById(id); if (p) this.particles.push({ x: p.x + (Math.random() - 0.5) * 10, y: p.y - 14, vy: -16, text: '+', color: '#7ee787', life: 0.7, maxLife: 0.7 }); }
        }
    },

    // ------------------------------------------------------------------ Obliteration (Demolitionist) -----------
    // V13 fix: capped at the current cooldown, so a save / packed box from the 180 s era never waits longer than 10 s
    havocOblitCooldown(ent) { return ent && typeof ent.oblitReadyAt === 'number' ? Math.min(HAVOC.oblitCooldown, Math.max(0, ent.oblitReadyAt - this.elapsedTime)) : 0; },

    // finished friendly howitzers that could take a salvo right now (operational, no mission running)
    havocOblitBatteries() {
        return this.fireSupportAssets().filter(w => w.type === 'artillery' && this.weaponReadyState(w).ready);
    },

    // SATURATE sheaf (hex packing like the Tactical Map's): centre, then rings, rotated by `rot`
    havocSaturatePoints(x, y, n, rot = 0) {
        const d = FIRE_SUPPORT.areaSpread * FIRE_SUPPORT.patternSpacing;
        const pts = [{ x, y }];
        for (let mm = 1; pts.length < n; mm++) {
            for (let side = 0; side < 6 && pts.length < n; side++) {
                const a0 = rot + side * Math.PI / 3, a1 = rot + (side + 1) * Math.PI / 3;
                const cx0 = x + Math.cos(a0) * mm * d, cy0 = y + Math.sin(a0) * mm * d, cx1 = x + Math.cos(a1) * mm * d, cy1 = y + Math.sin(a1) * mm * d;
                for (let j = 0; j < mm && pts.length < n; j++) pts.push({ x: cx0 + (cx1 - cx0) * j / mm, y: cy0 + (cy1 - cy0) * j / mm });
            }
        }
        return pts.slice(0, Math.max(1, n));
    },

    startObliteration(ent) {
        if (!ent || ent.havoc !== 'demo') return false;
        const cd = this.havocOblitCooldown(ent);
        if (cd > 0) { sfx.playRadioAck('alert'); this.showRadio(`💥 OBLITERATION RECHARGING — ${this.formatClock(cd)}.`); return false; }
        if (!this.havocOblitBatteries().length) { sfx.playRadioAck('alert'); this.showRadio('💥 OBLITERATION UNAVAILABLE — NO OPERATIONAL HOWITZER BATTERY IS READY TO FIRE.'); return false; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        if (this.targetingMode === 'obliterate') { this.targetingMode = null; this._oblitUnitId = null; this.updateCommandGrid(); return true; }
        this.targetingMode = 'obliterate';
        this._oblitUnitId = ent.id;
        if (typeof this._oblitAngle !== 'number') this._oblitAngle = 0;
        this.showRadio('💥 OBLITERATION: CLICK A RADIO-COVERED POINT — EVERY READY HOWITZER FIRES ONE SALVO IN A SATURATE SHEAF (HOLD R TO ROTATE, Q / RIGHT-CLICK CANCELS).');
        this.updateCommandGrid();
        return true;
    },

    // confirm: one SINGLE SALVO fire mission per eligible battery on the sheaf's aim points (normal mission rules:
    // radio coverage at the centre, readiness, range, Hold Fire kept, twin barrels alternate as always)
    executeObliteration(x, y) {
        const ent = this.getEntityById(this._oblitUnitId);
        if (!ent || ent.havoc !== 'demo' || !(ent.hp > 0)) { this.targetingMode = null; this._oblitUnitId = null; return false; }
        if (this.havocOblitCooldown(ent) > 0) { sfx.playRadioAck('alert'); this.showRadio('💥 OBLITERATION IS STILL RECHARGING.'); return false; }
        if (!this.isRadioCovered(x, y)) { sfx.playRadioAck('alert'); this.showRadio('❌ OBLITERATION REJECTED: NO RADIO COVERAGE — AN EQUIPPED RADIO OPERATOR MUST SEE THE TARGET.'); return false; }
        const bats = this.havocOblitBatteries();
        if (!bats.length) { sfx.playRadioAck('alert'); this.showRadio('❌ OBLITERATION REJECTED: NO OPERATIONAL HOWITZER BATTERY IS READY.'); return false; }
        const pts = this.havocSaturatePoints(x, y, bats.length, this._oblitAngle || 0);
        const radio = this.showRadio;
        let made = 0;
        try {
            this.showRadio = () => {};   // one summary message instead of one per battery
            bats.forEach((b, i) => {
                const pt = pts[i % pts.length];
                const opts = { coverAt: { x, y }, pattern: 'saturate', spread: FIRE_SUPPORT.areaSpread };
                if (!this.missionChecks(b, 'arty_salvo', pt.x, pt.y, opts).ok) return;
                const mis = this.createFireMission(b.id, 'arty_salvo', pt.x, pt.y, opts);
                if (mis) { mis.oblit = true; made++; }
            });
        } finally { this.showRadio = radio; }
        if (!made) { sfx.playRadioAck('alert'); this.showRadio('❌ OBLITERATION REJECTED: NO BATTERY COULD ACCEPT THE MISSION.'); return false; }
        ent.oblitReadyAt = this.elapsedTime + HAVOC.oblitCooldown;
        this.targetingMode = null; this._oblitUnitId = null; if (this.rot) this.rot.held = false;
        this.pings.push({ x, y, color: '#ff4d3a', life: 1.4, maxLife: 1.4 });
        sfx.playRadioAck('confirm');
        this.showRadio(`💥 OBLITERATION CALLED ON ${this.formatGrid(x, y)} — ${made} HOWITZER${made > 1 ? 'S' : ''} FIRING ONE SALVO EACH. NEXT CALL IN ${this.formatClock(HAVOC.oblitCooldown)}.`);
        this.updateCommandGrid();
        this.updateSelectionUI();
        return true;
    },

    // ------------------------------------------------------------------ command grid ---------------------------
    // HAVOC buttons for the current selection (command-grid.js calls this with its `place` helper)
    havocCommandSlots(selected, place) {
        const marines = selected.filter(e => e.havoc && e.faction === 'player');
        if (marines.length) {
            const ready = marines.filter(u => this.havocStimPhase(u).phase === 'available' && !this.havocExhausted(u));
            const first = marines[0], ph = this.havocStimPhase(first);
            const label = ready.length ? (marines.length > 1 ? `STIMULANT ${ready.length}/${marines.length}` : 'STIMULANT')
                : (ph.phase === 'active' ? `STIM ${this.formatClock(ph.left)}` : (ph.phase === 'exhaust' ? `EXHAUST ${this.formatClock(ph.left)}` : 'STIM USED'));
            place(8, {
                icon: 'havoc_stim', label, hotkey: 'G', cat: 'combat',
                cooldown: ready.length ? 0 : (ph.phase === 'active' ? ph.left / HAVOC.stimActive : (ph.phase === 'exhaust' ? ph.left / HAVOC.stimExhaust : 0)),
                title: 'Combat Stimulant (single use per box)',
                cost: () => { const p = this.havocStimPhase(first); return ready.length ? `Available on ${ready.length}/${marines.length} Marine(s)` : (p.phase === 'active' ? `ACTIVE — ${this.formatClock(p.left)} left` : (p.phase === 'exhaust' ? `EXHAUSTION — ${this.formatClock(p.left)} left` : 'CONSUMED')); },
                desc: `One injection per HAVOC box. ${HAVOC.stimActive} s: +25% speed, faster weapons and handling, +35% melee damage, 20% less damage taken, +50% healing (Medic). Then ${HAVOC.stimExhaust} s of exhaustion (slower, weaker, more vulnerable). Cannot stack; dropping or swapping the equipment does not reset it.`,
                disabled: ready.length === 0,
                active: ph.phase === 'active',
                action: () => { ready.forEach(u => this.useHavocStim(u)); }
            });
            const ground = marines.filter(u => this.entities.includes(u));
            place(9, {
                icon: 'havoc_remove', label: 'REMOVE HAVOC', hotkey: 'K', cat: 'control',
                title: 'Remove HAVOC Equipment',
                cost: `${ground.length}/${marines.length} on the ground`,
                desc: 'The Marine takes the suit off: it becomes an ordinary soldier again (its previous kit — a rifle for battalion-born Marines), health converted proportionally, 1 Command Pop, normal sprite. Exactly one HAVOC Equipment Box with all ammunition, shield charge, stimulant state and cooldowns is left on the ground.',
                disabled: ground.length === 0,
                action: () => { ground.forEach(u => this.havocRemove(u)); }
            });
            const demos = marines.filter(u => u.havoc === 'demo');
            if (demos.length) {
                const d = demos.slice().sort((a, b) => this.havocOblitCooldown(a) - this.havocOblitCooldown(b))[0];
                const cd = this.havocOblitCooldown(d);
                const n = this.havocOblitBatteries().length;
                place(10, {
                    icon: cd > 0 ? 'cooldown' : 'havoc_oblit', label: cd > 0 ? `OBLIT ${this.formatClock(cd)}` : 'OBLITERATION', hotkey: 'O', cat: 'danger',
                    cooldown: cd > 0 ? cd / HAVOC.oblitCooldown : 0,
                    title: 'Obliteration (radio-directed artillery saturation)',
                    cost: () => { const c = this.havocOblitCooldown(d); return c > 0 ? `Cooldown: ${this.formatClock(c)}` : `${this.havocOblitBatteries().length} howitzer(s) ready · radio coverage needed · ${HAVOC.oblitCooldown} s cooldown`; },
                    desc: 'Click a radio-covered point: every operational friendly howitzer that is ready fires ONE salvo in a SATURATE sheaf around it (hold R to rotate the sheaf). Normal fire-mission rules apply — Hold Fire batteries take part and keep their setting, twin barrels alternate, no free shells. Nothing happens without eligible artillery.',
                    disabled: cd > 0 || n === 0,
                    active: this.targetingMode === 'obliterate',
                    action: () => this.startObliteration(d)
                });
            }
        }
        // ordinary soldiers carrying a box: EQUIP shortcut (the item panel offers the same)
        const carriers = [];
        for (const e of selected) {
            if (e.havoc || e.faction !== 'player' || e.category !== 'unit' || !e.itemIds) continue;
            for (const id of e.itemIds) { const r = this.getItem(id); if (r && r.type === 'havoc_box' && !r.equipped) { carriers.push([e, r]); break; } }
        }
        if (carriers.length) {
            const [e, r] = carriers[0];
            const why = this.havocEquipBlock(e, r);
            place(11, {
                icon: 'havoc_equip', label: 'EQUIP HAVOC', hotkey: 'I', cat: 'train',
                title: 'Equip the HAVOC Equipment Box',
                cost: why ? why : `Becomes a HAVOC ${HAVOC_ROLES[r.pkg.role].label} (+1 Command Pop, 2 seats)`,
                desc: 'Puts on the carried HAVOC Mechanized Equipment Box: the soldier becomes the role stored in it, with the box\'s ammunition, shield charge, stimulant state and cooldowns. Needs 1 free Command Pop (and a free seat when aboard a transport).',
                disabled: !!why,
                action: () => { carriers.forEach(([u, rr]) => this.havocEquipBox(u, rr)); }
            });
        }
    },

    // grid signature part (cooldown / phase changes rebuild the buttons)
    havocGridSig(e) {
        if (e.havoc) {
            const ph = this.havocStimPhase(e);
            let s = 'H' + ph.phase[0] + Math.ceil(ph.left) + (this.havocExhausted(e) ? 'x' : '') + (this.entities.includes(e) ? 'g' : '');
            if (e.havoc === 'demo') s += 'o' + Math.ceil(this.havocOblitCooldown(e)) + ':' + this.havocOblitBatteries().length;
            return s;
        }
        if (e.itemIds && e.itemIds.length) for (const id of e.itemIds) { const r = this.getItem(id); if (r && r.type === 'havoc_box') return 'hb' + (r.equipped ? 1 : 0) + this.popUsed + '/' + this.popMax; }
        return '';
    },

    // ------------------------------------------------------------------ panel readouts -------------------------
    havocStatusParts(ent) {
        const parts = [];
        const R = this.havocRole(ent);
        if (!R) return parts;
        const sh = Math.floor(this.havocShield(ent));
        parts.push(`<span class="cmp" style="color:#ff7b72">☢ ${R.label}${ent.havocBn ? ` · BN ${ent.havocBn}` : ''}</span>`,
            `<span class="xd" style="color:#ff7b72">☢ HAVOC ${R.label}${ent.havocBn ? ` — BATTALION ${ent.havocBn}` : ''} · 2 POP · 2 SEATS</span>`);
        const regen = this.elapsedTime < (ent.shieldHitAt || 0) + HAVOC.shieldDelay;
        parts.push(`<span style="color:${sh <= 0 ? '#f85149' : '#62d6e6'}">🛡 ${ent.havoc === 'bulwark' ? 'BELT' : 'SHIELD'}: ${sh}/${HAVOC.shieldMax}</span>`);
        if (ent.havoc === 'bulwark') {   // V13: HP / BELT / SHIELD — the handheld shield is its own pool
            const hs = Math.floor(this.havocHandShield(ent)), HS = HAVOC.handShield;
            parts.push(`<span style="color:${hs <= 0 ? '#f85149' : '#79c0ff'}">⛨ SHIELD: ${hs}/${HS.max}</span>`);
            if (hs < HS.max) parts.push(`<span class="xd" style="color:#79c0ff">HAND SHIELD ${this.elapsedTime < (ent.hshieldHitAt || 0) + HS.delay ? `REGEN IN ${Math.ceil((ent.hshieldHitAt || 0) + HS.delay - this.elapsedTime)}s` : `REGENERATING ${HS.regen}/s`} · BLOCKS FRONTAL HITS ONLY</span>`);
        }
        if (sh < HAVOC.shieldMax) parts.push(`<span class="xd" style="color:#62d6e6">${regen ? `REGEN IN ${Math.ceil((ent.shieldHitAt || 0) + HAVOC.shieldDelay - this.elapsedTime)}s` : `REGENERATING ${HAVOC.shieldRegen}/s`}</span>`);
        R.slots.forEach((s, i) => {
            const w = (ent.hw && ent.hw[i]) || {};
            if (s.kind === 'gun') {
                const tot = Math.floor((ent.ammo && ent.ammo[s.ammo]) || 0), mx = (ent.ammoMax && ent.ammoMax[s.ammo]) || 0;
                const col = tot <= 0 ? '#f85149' : (mx && tot / mx < 0.25 ? '#ffa657' : '#c9d1d9');
                const short = s.key.toUpperCase();
                parts.push(`<span style="color:${col}">🔫 ${short} ${s.single ? (w.rel > 0 ? 'LOADING' : 'LOADED') : `${Math.floor(w.mag || 0)}/${s.mag}`}${w.rel > 0 && !s.single ? ' RELOADING' : ''} · ${Math.max(0, tot - Math.floor(w.mag || 0))} RES</span>`);
                parts.push(`<span class="xd" style="color:#8b949e">(${s.name}, ${s.hand === 'B' ? 'two-handed' : (s.hand === 'R' ? 'right hand' : 'left hand')}, ${AMMO_DEFS[s.ammo].short}${s.splash ? `, blast ${s.splash}` : ''})</span>`);
            } else if (s.kind === 'melee') {
                parts.push(`<span class="xd" style="color:${s.heat ? '#ffa657' : '#c9d1d9'}">⚙ ${s.name.toUpperCase()} — ${s.dmg} PER SWING, HITS EVERY ENEMY IN THE ARC${s.heat ? ', SETS THEM ALIGHT' : ''}</span>`);
            } else if (s.kind === 'shield') {
                parts.push(`<span class="xd" style="color:#79c0ff">⛨ ENERGY SHIELD — ${HAVOC.handShield.max} HP, STOPS FRONTAL HITS · DISCHARGE ${w.cd > 0 ? `IN ${Math.ceil(w.cd)}s` : 'READY'}</span>`);
            } else if (s.kind === 'med') {
                const n = (ent.medIds || []).length;
                parts.push(`<span style="color:#7ee787">✚ MED PACK: ${n ? `HEALING ${n}/${HAVOC.medPatients}` : 'READY'}</span>`);
            }
        });
        const ph = this.havocStimPhase(ent);
        const stimTxt = ph.phase === 'available' ? (this.havocExhausted(ent) ? 'EXHAUSTED' : 'AVAILABLE') : (ph.phase === 'active' ? `ACTIVE ${this.formatClock(ph.left)}` : (ph.phase === 'exhaust' ? `EXHAUSTION ${this.formatClock(ph.left)}` : 'CONSUMED'));
        parts.push(`<span style="color:${ph.phase === 'active' ? '#ff7b72' : (ph.phase === 'exhaust' ? '#d29922' : (ph.phase === 'available' ? '#7ee787' : '#8b949e'))}">💉 STIM: ${stimTxt}</span>`);
        if (ent.havoc === 'demo') { const cd = this.havocOblitCooldown(ent); parts.push(`<span style="color:${cd > 0 ? '#ffa657' : '#ff7b72'}">💥 OBLITERATION: ${cd > 0 ? this.formatClock(cd) : 'READY'}</span>`); }
        return parts;
    },

    // ------------------------------------------------------------------ rendering -----------------------------
    // drawInfantry hook (sprite space: translated to the Marine, rotated to its facing)
    drawHavocMarine(ctx, ent) {
        const key = 'unit_' + ent.type;
        const full = SpriteBank[key], body = SpriteBank[key + '_body'];
        if (!full) return false;
        const H = HAVOC_SPRITE / 2;
        const now = this.elapsedTime;
        const anim = (this.cam.zoom || 1) >= 0.7;
        const moving = anim && this.isAnimMoving(ent);
        const R = this.havocRole(ent);
        // heavy recoil: the cannon kicks the whole suit back
        let kick = 0;
        if (R && ent.hw) R.slots.forEach((s, i) => { const w = ent.hw[i]; if (w && s.kind === 'gun' && now - w.at < 0.2) kick = Math.min(kick, s.weapon === 'cannon' ? -3.5 * (1 - (now - w.at) / 0.2) : -1); });
        const ph = this.havocStimPhase(ent);
        if (ph.phase === 'active') {   // stimulant: a red pulse around the suit
            const k = 0.35 + 0.25 * Math.sin(performance.now() * 0.012);
            ctx.fillStyle = `rgba(255, 77, 58, ${k * 0.45})`;
            ctx.beginPath(); ctx.ellipse(0, 0, H - 2, H - 4, 0, 0, Math.PI * 2); ctx.fill();
        }
        if (moving && body) {
            const p = this.animPhase(ent) * 0.82;   // heavier, slower stride
            const sw = Math.sin(p) * 4.5;
            ctx.fillStyle = HAVOC_BOOT.color;
            ctx.fillRect(-H + HAVOC_BOOT.x + sw, -H + HAVOC_BOOT.y1, HAVOC_BOOT.w, HAVOC_BOOT.h);
            ctx.fillRect(-H + HAVOC_BOOT.x - sw, -H + HAVOC_BOOT.y2, HAVOC_BOOT.w, HAVOC_BOOT.h);
            ctx.fillStyle = HAVOC_BOOT.hi;
            ctx.fillRect(-H + HAVOC_BOOT.x + sw + 1, -H + HAVOC_BOOT.y1 + 1, 3, 1);
            ctx.fillRect(-H + HAVOC_BOOT.x - sw + 1, -H + HAVOC_BOOT.y2 + 1, 3, 1);
            ctx.save();
            ctx.translate(Math.abs(Math.sin(p)) * -0.9 + kick, Math.sin(p) * 0.7);   // weight shifting from foot to foot
            ctx.rotate(Math.sin(p) * 0.025);
            ctx.drawImage(body, -H, -H);
            ctx.restore();
        } else if (kick) { ctx.save(); ctx.translate(kick, 0); ctx.drawImage(full, -H, -H); ctx.restore(); }
        else ctx.drawImage(full, -H, -H);
        if (!R || !ent.hw || !anim) return true;
        R.slots.forEach((s, i) => {
            const w = ent.hw[i];
            if (!w) return;
            const mz = s.muzzle || { dx: 14, dy: s.hand === 'L' ? -7 : 7 };
            if (s.kind === 'gun') {
                if (s.spin && now - w.at < 0.45) {   // spinning barrels
                    const f = Math.floor(performance.now() / 40) % 3;
                    ctx.fillStyle = '#c9d1d9';
                    ctx.fillRect(mz.dx - 8, mz.dy - 2 + f * 2, 8, 1);
                }
                if (now - w.at < HAVOC.flashTime && s.weapon !== 'flame') {
                    const big = s.weapon === 'cannon' ? 2.2 : (s.weapon === 'hmg' || s.weapon === 'grenade' ? 1.4 : 1);
                    ctx.fillStyle = '#ffd166';
                    ctx.beginPath(); ctx.arc(mz.dx + 2, mz.dy, 3.5 * big, 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = '#fff3c4';
                    ctx.beginPath(); ctx.arc(mz.dx + 2, mz.dy, 1.8 * big, 0, Math.PI * 2); ctx.fill();
                }
                if (w.rel > 0 && s.reload) {   // reload: magazine / shell swapped at that hand
                    const k = 1 - w.rel / s.reload;
                    const off = Math.sin(k * Math.PI) * 5;
                    ctx.fillStyle = s.weapon === 'cannon' ? '#d29922' : '#1c2128';
                    ctx.fillRect(mz.dx - 10, mz.dy + (s.hand === 'L' ? -3 - off : 2 + off), s.weapon === 'cannon' ? 4 : 3, 3);
                }
            } else if (s.kind === 'melee' && now - w.at < 0.26) {   // saw swing: a sweeping arc in front of the hand
                const k = (now - w.at) / 0.26;
                const a = (-s.arc + k * 2 * s.arc) * (s.hand === 'L' ? -1 : 1);
                ctx.strokeStyle = s.heat ? `rgba(255, 140, 50, ${0.9 * (1 - k)})` : `rgba(220, 230, 240, ${0.85 * (1 - k)})`;
                ctx.lineWidth = 3;
                ctx.beginPath(); ctx.arc(0, 0, 24, Math.min(a, a - 0.6 * Math.sign(a || 1)), Math.max(a, a - 0.6 * Math.sign(a || 1))); ctx.stroke();
                if (s.heat) { ctx.fillStyle = `rgba(255, 209, 102, ${0.8 * (1 - k)})`; ctx.fillRect(Math.cos(a) * 24 - 1, Math.sin(a) * 24 - 1, 3, 3); }
            } else if (s.kind === 'melee' && s.heat) {   // the plasma bar glows
                ctx.fillStyle = `rgba(255, 140, 50, ${0.25 + 0.2 * Math.sin(performance.now() * 0.01)})`;
                ctx.fillRect(6, 5, 12, 5);
            }
        });
        // Bulwark: frontal shield flash when it stopped a hit
        if (ent.havoc === 'bulwark' && now - (ent.frontFlashAt || -99) < 0.25) {
            const k = 1 - (now - ent.frontFlashAt) / 0.25;
            ctx.strokeStyle = `rgba(121, 192, 255, ${0.9 * k})`; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(0, 0, 20, -HAVOC.bulwark.frontArc, HAVOC.bulwark.frontArc); ctx.stroke();
        }
        return true;
    },

    // world-space extras above a Marine: shield bar, belt-shield impact flash, medic links, stim / exhaustion marker
    renderHavocBars(ctx, ent, lift, isSelected) {
        const now = this.elapsedTime;
        const sh = this.havocShield(ent);
        if (now - (ent.shieldFlashAt || -99) < 0.22) {
            const k = 1 - (now - ent.shieldFlashAt) / 0.22;
            ctx.strokeStyle = `rgba(98, 214, 230, ${0.75 * k})`; ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let j = 0; j <= 6; j++) { const a = j / 6 * Math.PI * 2 + 0.3; const px = ent.x + Math.cos(a) * 17, py = ent.y - lift + Math.sin(a) * 17; if (j) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
            ctx.stroke();
        }
        if (sh < HAVOC.shieldMax || isSelected || ent.hp < ent.maxHp) {
            const w = 28, x = ent.x - w / 2, y = ent.y - 27 - lift;
            ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 1, y - 1, w + 2, 4);
            ctx.fillStyle = '#62d6e6'; ctx.fillRect(x, y, Math.round(w * sh / HAVOC.shieldMax), 2);
            if (ent.havoc === 'bulwark') {   // V13: handheld shield bar right above the belt bar
                const hs = this.havocHandShield(ent);
                ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 1, y - 4, w + 2, 3);
                ctx.fillStyle = '#79c0ff'; ctx.fillRect(x, y - 3, Math.round(w * hs / HAVOC.handShield.max), 1);
            }
        }
        const ph = this.havocStimPhase(ent);
        if (ph.phase === 'active' || ph.phase === 'exhaust' || this.havocExhausted(ent)) {
            ctx.fillStyle = ph.phase === 'active' ? '#ff4d3a' : '#d29922';
            ctx.fillRect(ent.x + 15, ent.y - 24 - lift, 2, 6);
            ctx.fillRect(ent.x + 14, ent.y - 24 - lift, 4, 1);
        }
        if (ent.havoc === 'medic' && ent.medIds && ent.medIds.length) {
            const pulse = 0.5 + Math.sin(performance.now() * 0.01) * 0.5;
            ctx.strokeStyle = `rgba(126, 231, 135, ${0.3 + pulse * 0.35})`; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
            for (const id of ent.medIds) {
                if (id === ent.id) continue;
                const p = this.getEntityById(id);
                if (!p) continue;
                ctx.beginPath(); ctx.moveTo(ent.x, ent.y - lift); ctx.lineTo(p.x, p.y); ctx.stroke();
            }
            ctx.setLineDash([]);
        }
    },

    // world overlays: Bulwark discharges and the Obliteration targeting preview (render.js, after the airstrikes)
    renderHavocOverlays(ctx) {
        const now = this.elapsedTime;
        if (this.havocZaps && this.havocZaps.length) {
            for (let i = this.havocZaps.length - 1; i >= 0; i--) {
                const z = this.havocZaps[i];
                const age = now - z.t0;
                if (age > 0.2 || age < 0) { this.havocZaps.splice(i, 1); continue; }
                const k = 1 - age / 0.2;
                let s = z.seed;
                const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 - 0.5; };
                for (const [col, wd] of [[`rgba(121, 192, 255, ${0.5 * k})`, 3.5], [`rgba(230, 244, 255, ${k})`, 1.4]]) {
                    s = z.seed;
                    ctx.strokeStyle = col; ctx.lineWidth = wd;
                    ctx.beginPath(); ctx.moveTo(z.x1, z.y1);
                    for (let j = 1; j < 6; j++) { const t = j / 6; ctx.lineTo(z.x1 + (z.x2 - z.x1) * t + rnd() * 10, z.y1 + (z.y2 - z.y1) * t + rnd() * 10); }
                    ctx.lineTo(z.x2, z.y2); ctx.stroke();
                }
            }
        }
        if (this.targetingMode === 'obliterate') {
            const ent = this.getEntityById(this._oblitUnitId);
            const anchor = this.rotationPoint(this.mouseWorld.x, this.mouseWorld.y);
            const n = Math.max(1, this.havocOblitBatteries().length);
            const pts = this.havocSaturatePoints(anchor.x, anchor.y, Math.max(n, 1), this._oblitAngle || 0);
            const covered = this.isRadioCovered(anchor.x, anchor.y);
            const col = covered ? 'rgba(255, 77, 58, 0.85)' : 'rgba(139, 148, 158, 0.8)';
            const R = (BUILDING_DEFS.artillery.splash || 60);
            ctx.lineWidth = 1.5;
            for (const p of pts) {
                ctx.strokeStyle = col; ctx.setLineDash([4, 3]);
                ctx.beginPath(); ctx.arc(p.x, p.y, FIRE_SUPPORT.areaSpread, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                ctx.fillStyle = covered ? 'rgba(255, 77, 58, 0.14)' : 'rgba(139, 148, 158, 0.1)';
                ctx.beginPath(); ctx.arc(p.x, p.y, R * 0.6, 0, Math.PI * 2); ctx.fill();
            }
            // orientation tick (hold R)
            const a = this._oblitAngle || 0;
            ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(anchor.x, anchor.y); ctx.lineTo(anchor.x + Math.cos(a) * 60, anchor.y + Math.sin(a) * 60); ctx.stroke();
            ctx.font = 'bold 13px VT323, monospace';
            ctx.fillStyle = covered ? '#ff7b72' : '#8b949e';
            ctx.fillText(covered ? `OBLITERATION · ${n} BATTER${n > 1 ? 'IES' : 'Y'}` : 'NO RADIO COVERAGE', anchor.x - 52, anchor.y - FIRE_SUPPORT.areaSpread * 2.2);
            void ent;
        }
    }
});
