'use strict';
// V11.7: DEFENSIVE TURRET SPECIALIZATIONS ("V12 update: bomber remodel, turret specializations & building visuals")
// ---------------------------------------------------------------------------------------------------------------
// A finished, unspecialized Sentry Auto-Turret can be converted ONCE into one of four specializations. It stays the
// same entity (`type === 'turret'`, same id, position, wall mount, health proportion) — the choice is stored in
// `bld.spec` ('normal' | 'minigun' | 'sniper' | 'laser'), so every existing turret rule keeps working unchanged:
// wall mounting & collapse, melee immunity on walls, aimed-shot / blast damage, construction, dismantling, saves.
// The original turret (no `spec`) keeps its V10 code path exactly as before.
//   • NORMAL  — heavier general-purpose gun: better damage / range / belt, sturdier mount. No special effect.
//   • MINIGUN — rotating six-barrel gun: very high rate of fire, low damage per round, empties its belt fast (each shot
//               is a 2-round burst), long belt change, half damage against heavy targets (brutes, abominations,
//               structures, vehicles).
//   • SNIPER  — long precision rifle: long range, high damage, slow cycle, small magazine; prefers the toughest target
//               in range; rounds PIERCE up to 3 more enemies along their real flight path (damage x0.65 per penetration,
//               each enemy at most once per round, stopped by structures and walls).
//   • LASER   — compact high-energy emitter: instant narrow beam (hits the first enemy actually on the beam line),
//               modest damage, ignites what it hits. Burning = small damage over time; fire spreads only by CONTACT to
//               a limited number of neighbours (2 per burning enemy, 2 generations, global cap), then burns out.
// Ammunition: turrets have always had an unlimited reserve that is fed through a belt / magazine (reload downtime is
// the consumption cost) — the specializations keep that model with their own belt sizes and reload times.
// Saves: `spec` is a plain entity field; burning is `burnT / burnDps / burnGen / burnSpread` on the enemy + the id list
// `game.burning`; laser beams (`game.beams`) are render-only and not saved.
const TURRET_SPECS = {
    normal: {
        name: 'Heavy Sentry Turret', short: 'NORMAL', hotkey: 'N', icon: 'ts_normal', scrap: 150, fuel: 30,
        damage: 20, fireRate: 0.25, range: 240, vision: 300, hpMult: 1.3, mag: 200, reload: 3.5, barrel: 19, weapon: 'rifle',
        role: 'General purpose',
        desc: 'Upgraded 7.62mm mount: more damage per round, longer reach, a bigger belt and faster belt changes, plus extra armour (+30% max HP). No special effects — simple and reliable against anything.'
    },
    minigun: {
        name: 'Minigun Turret', short: 'MINIGUN', hotkey: 'M', icon: 'ts_minigun', scrap: 260, fuel: 70,
        damage: 7, roundsPerShot: 2, fireRate: 0.12, range: 210, vision: 290, hpMult: 1.0, mag: 360, reload: 7.0, barrel: 20, weapon: 'rifle',
        heavyMult: 0.5, spread: 0.05, role: 'Crowd control',
        desc: 'Six-barrel rotary gun: an enormous rate of fire that shreds crowds of weaker infected. Low damage per round (half against heavy mutants, vehicles and structures), burns through its 360-round belt in about 20 s and needs a long belt change.'
    },
    sniper: {
        name: 'Sniper Turret', short: 'SNIPER', hotkey: 'K', icon: 'ts_sniper', scrap: 300, fuel: 90,
        damage: 130, fireRate: 1.6, range: 380, vision: 390, hpMult: 0.9, mag: 8, reload: 4.5, barrel: 27, weapon: 'sniper',
        pierce: 3, pierceFalloff: 0.65, speed: 1150, preferTough: true, role: 'Precision / high-value targets',
        desc: 'Long-barrel precision rifle: long range and high damage per shot, but a slow cycle and an 8-round magazine. Engages the toughest enemy in range first. PIERCING rounds pass through up to 3 more enemies lined up behind the target (each penetration keeps 65% of the damage); structures and walls stop them.'
    },
    laser: {
        name: 'High Energy Laser Turret', short: 'LASER', hotkey: 'L', icon: 'ts_laser', scrap: 340, fuel: 150,
        damage: 10, fireRate: 0.25, range: 250, vision: 300, hpMult: 1.0, mag: 60, reload: 5.0, barrel: 15, beam: true,
        role: 'Burning / attrition',
        desc: 'Compact high-energy emitter firing a narrow beam that hits the first enemy on its line. Modest direct damage, but every hit IGNITES the target (6 dmg/s for 5 s). Fire spreads only to enemies that physically touch a burning one — at most 2 each, two steps away from the original target — then burns out. The capacitor bank recharges after 60 pulses (5 s).'
    }
};
const TURRET_SPEC_ORDER = ['normal', 'minigun', 'sniper', 'laser'];
// burning (laser): direct ignition vs. contact spread; tick = damage & spread check interval
const BURN = { dps: 6, dur: 5, spreadDps: 4, spreadDur: 3.5, maxGen: 2, maxSpread: 2, contact: 3, tick: 0.5, maxBurning: 80 };

defineGameMethods({
    // ------------------------------------------------------------------ data ------------------------------------
    turretSpec(bld) {
        return (bld && bld.type === 'turret' && bld.spec && TURRET_SPECS[bld.spec]) || null;
    },

    canSpecializeTurret(b) {
        return !!b && b.type === 'turret' && b.faction === 'player' && !b.underConstruction && !b._removed && !b.spec && b.hp > 0;
    },

    // Put a turret's specialization into effect. Stats come from the table (never compounded on repeated loads); the
    // Armory's +25% rounds / +25% plating apply on top like for every other structure; health keeps its proportion.
    // `freshBelt`: a new weapon comes with a full belt (on load the saved belt state is kept).
    applyTurretSpec(bld, freshBelt = false) {
        const s = this.turretSpec(bld);
        if (!s) return;
        const def = BUILDING_DEFS.turret;
        const dmgMult = this.upgrades && this.upgrades.ballistics ? 1.25 : 1.0;
        const hpMult = this.upgrades && this.upgrades.armor ? 1.25 : 1.0;
        bld.name = s.name;
        bld.damage = Math.round(s.damage * dmgMult);
        bld.fireRate = s.fireRate;
        bld.range = s.range;
        bld.vision = s.vision;
        const maxHp = Math.round(def.hp * hpMult * s.hpMult);
        if (bld.maxHp !== maxHp && bld.maxHp > 0) bld.hp = Math.min(maxHp, Math.max(1, Math.round(bld.hp * maxHp / bld.maxHp)));
        bld.maxHp = maxHp;
        if (freshBelt) { bld.mag = s.mag; bld.reloading = 0; }
        this.initMagazine(bld);   // magazineSpec() returns the specialization's belt
    },

    // Convert every selected eligible turret to `key` while resources last (one specialization per turret, ever)
    specializeTurrets(blds, key) {
        const s = TURRET_SPECS[key];
        if (!s) return 0;
        const list = (blds || []).filter(b => this.canSpecializeTurret(b) && !b.matJob);   // V13: a conversion being delivered is skipped
        if (!list.length) { sfx.playRadioAck('alert'); this.showRadio('NO SELECTED TURRET CAN BE SPECIALIZED (FINISHED, UNSPECIALIZED TURRETS ONLY).'); return 0; }
        let n = 0, d = 0;
        const batch = {};
        for (const b of list) {
            // V13 (resource storage): connected network first, otherwise an engineer delivers the parts
            const r = this.payOrDeliver(b, s.scrap, s.fuel, 'turret', { key }, batch);
            if (!r) break;
            if (r === 'job') { d++; continue; }
            this.statAdd('upgrades', 1);
            b.spec = key;
            this.applyTurretSpec(b, true);
            this.spawnImpactParticles(b.x, b.y, '#f2cc60', 10);
            n++;
        }
        if (!n && !d) { sfx.playRadioAck('alert'); this.showRadio(batch.why === 'noeng' ? this.payFailText(batch, `${s.short} TURRET`) : `INSUFFICIENT SCRAP OR FUEL FOR THE ${s.short} TURRET (${s.scrap} SCRAP, ${s.fuel} FUEL).`); return 0; }
        sfx.playRadioAck(n ? 'build' : 'confirm');
        const del = d ? `🚚 ${d} TURRET(S) OUTSIDE THE STORAGE NETWORK — ENGINEER DELIVERY REQUIRED, CONVERTED ON ARRIVAL.` : '';
        this.showRadio(n ? `⬆ ${n} TURRET${n > 1 ? 'S' : ''} CONVERTED — ${s.name.toUpperCase()} (${n * s.scrap} SCRAP, ${n * s.fuel} FUEL).${del ? ' ' + del : ''}` : del);
        this.updateSelectionUI();
        return n + d;
    },

    // one-line weapon summary for tooltips / the selection card
    turretSpecStats(key) {
        const s = TURRET_SPECS[key];
        const dmgMult = this.upgrades && this.upgrades.ballistics ? 1.25 : 1.0;
        const dmg = Math.round(s.damage * dmgMult) * (s.roundsPerShot || 1);
        const rps = 1 / s.fireRate;
        return `DMG ${dmg}${s.roundsPerShot ? ` (${s.roundsPerShot}-RD BURST)` : ''} · ${rps.toFixed(rps < 2 ? 2 : 1)} SHOTS/s · RANGE ${s.range} · BELT ${s.mag} / ${s.reload}s RELOAD` +
            (s.pierce ? ` · PIERCES ${s.pierce}` : '') + (s.beam ? ' · IGNITES' : '') + (s.heavyMult ? ` · x${s.heavyMult} VS HEAVY` : '');
    },

    // ------------------------------------------------------------------ firing ----------------------------------
    // where the specialized gun's round / beam leaves: the end of its barrel at the mount (ground or wall)
    turretMuzzle(bld, s = this.turretSpec(bld)) {
        const a = bld.angle || 0, L = s ? s.barrel : 16;
        if (bld.mountedOn) { const mp = this.turretMountPoint(bld); return { x: mp.x + Math.cos(a) * L, y: mp.y - mp.lift + Math.sin(a) * L }; }
        return { x: bld.x + Math.cos(a) * L, y: bld.y + Math.sin(a) * L };
    },

    // target choice: the original nearest-enemy scan; the Sniper prefers the toughest (highest max HP) enemy in range
    findSpecTurretTarget(bld, s) {
        const R = this.turretRange(bld);   // Random events: Foggy Weather
        if (!s.preferTough) return this.findNearestEnemy(bld.x, bld.y, R, false, (e) => this.hasFireLine(bld, e));
        let best = null, bestScore = -Infinity;
        this.forEachInRadius(bld.x, bld.y, R, (e) => {
            if (e.faction !== 'zombie' && e.faction !== 'merc') return;
            if (typeof e.hp !== 'number' || e.hp <= 0) return;
            const d = Math.hypot(e.x - bld.x, e.y - bld.y);
            if (d > R) return;
            const score = (e.maxHp || e.hp) - d * 0.05;
            if (score <= bestScore) return;
            const tc = Math.floor(e.x / TILE_SIZE), tr = Math.floor(e.y / TILE_SIZE);
            if (!this.fog[tr] || this.fog[tr][tc] < 2) return;
            if (!this.hasFireLine(bld, e)) return;
            best = e; bestScore = score;
        });
        return best;
    },

    // the specialized turret's per-frame combat (same structure as the V10 turret: keep target, rescan, aim, fire)
    updateSpecTurret(bld, dt, s) {
        let target = bld._autoTid ? this.getEntityById(bld._autoTid) : null;
        if (target && (target.hp <= 0 || !this.areHostile('player', target.faction) || Math.hypot(target.x - bld.x, target.y - bld.y) > this.turretRange(bld) || !this.isEntityVisible(target) || !this.hasFireLine(bld, target))) target = null;
        if (!target && this.elapsedTime >= (bld._autoScanAt || 0)) {
            bld._autoScanAt = this.elapsedTime + 0.2 + Math.random() * 0.1;
            target = this.findSpecTurretTarget(bld, s);
        }
        bld._autoTid = target ? target.id : null;
        if (!target) return;
        if (!this.aimAt(bld, target.x, target.y, dt, true) || !this.weaponReady(bld)) return;
        bld.cooldown = bld.fireRate;
        bld.muzzleFlash = s.beam ? 0.09 : (s.roundsPerShot ? 0.05 : 0.07);
        bld.recoilAt = this.elapsedTime;
        const o = this.turretMuzzle(bld, s);
        if (s.beam) { this.fireTurretLaser(bld, target, o); return; }
        const rounds = s.roundsPerShot || 1;
        for (let i = 0; i < rounds; i++) this.spendMagRound(bld);
        let tx = target.x, ty = target.y;
        if (s.spread) {   // rotary gun: a little cone around the aim point
            const a = Math.atan2(ty - o.y, tx - o.x) + (Math.random() * 2 - 1) * s.spread, d = Math.hypot(tx - o.x, ty - o.y);
            tx = o.x + Math.cos(a) * d; ty = o.y + Math.sin(a) * d;
        }
        const n0 = this.projectiles.length;
        this.fireProjectile(bld, tx, ty, s.weapon, { origin: o, targetId: target.id });
        const p = this.projectiles[n0];
        if (!p) return;
        if (rounds > 1) p.damage = bld.damage * rounds;
        if (s.heavyMult) p.heavyMult = s.heavyMult;
        if (s.pierce) {
            // piercing round: flies on to the weapon's full range and damages what it actually passes through
            const sp = s.speed / Math.max(1, Math.hypot(p.vx, p.vy));
            p.vx *= sp; p.vy *= sp;
            p.maxDist = this.turretRange(bld);
            p.pierce = s.pierce;
            p.pierceFalloff = s.pierceFalloff;
            p.hitIds = [];
        }
    },

    // is `ent` a heavy target for the minigun's reduced damage (armoured mutants, vehicles, structures)?
    isHeavyTarget(ent) {
        if (!ent) return false;
        if (ent.category === 'zombie') return !!(ZOMBIE_DEFS[ent.type] && ZOMBIE_DEFS[ent.type].heavy);
        return ent.category === 'vehicle' || ent.category === 'hive' || ent.category === 'mercstruct' || ent.category === 'fort' || ent.category === 'building';
    },

    // hostile entities whose body the segment (x0,y0)->(x1,y1) crosses, ordered along it (t = 0..1)
    entitiesOnSegment(faction, x0, y0, x1, y1, skipIds = null, pad = 2) {
        const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy;
        if (len2 < 0.01) return [];
        const out = [];
        this.forEachInRadius((x0 + x1) / 2, (y0 + y1) / 2, Math.sqrt(len2) / 2 + MAX_ENTITY_RADIUS + pad, (e) => {
            if (!this.areHostile(faction, e.faction) || typeof e.hp !== 'number' || e.hp <= 0 || e._removed || e.isAir) return;
            if (skipIds && skipIds.includes(e.id)) return;
            const t = Math.max(0, Math.min(1, ((e.x - x0) * dx + (e.y - y0) * dy) / len2));
            if (Math.hypot(e.x - (x0 + dx * t), e.y - (y0 + dy * t)) <= (e.radius || 8) + pad) out.push([e, t]);
        });
        out.sort((a, b) => a[1] - b[1]);
        return out;
    },

    // Sniper round movement step (called from the projectile loop after it moved from x0,y0 to p.x,p.y).
    // Returns true when the round is spent.
    stepPiercingRound(p, x0, y0) {
        const hits = this.entitiesOnSegment(p.faction, x0, y0, p.x, p.y, p.hitIds);
        for (const [e] of hits) {
            if (e._removed || e.hp <= 0) continue;
            p.hitIds.push(e.id);                                    // never the same enemy twice with one round
            this.spawnImpactParticles(e.x, e.y, '#e6edf3', 3);
            if (e.category === 'zombie' && p.faction === 'player') this.onZombieHit(e, p);
            this.damageEntity(e, p.damage, p.faction);
            if (e.category !== 'zombie' && e.category !== 'merc' && e.category !== 'unit' && e.category !== 'survivor') return true;   // structures / vehicles stop it
            p.pierce--;
            if (p.pierce < 0) return true;
            p.damage = Math.max(1, Math.round(p.damage * p.pierceFalloff));
        }
        return false;
    },

    // High Energy Laser: instant narrow beam to the first enemy on the line, direct damage + ignition
    fireTurretLaser(bld, target, o) {
        this.spendMagRound(bld);
        this.raiseAlert(bld.x, bld.y, 0.08);
        sfx.at(bld.x, bld.y).playLaserZap();
        // what does the beam actually touch first? (the target, unless another enemy stands in front of it)
        const line = this.entitiesOnSegment('player', o.x, o.y, target.x, target.y, null, 1);
        const hit = line.length ? line[0][0] : target;
        const ang = Math.atan2(hit.y - o.y, hit.x - o.x);
        const ex = hit.x - Math.cos(ang) * (hit.radius || 8) * 0.6, ey = hit.y - Math.sin(ang) * (hit.radius || 8) * 0.6;
        if (!this.beams) this.beams = [];
        if (this.beams.length < 160) this.beams.push({ x0: o.x, y0: o.y, x1: ex, y1: ey, life: 0.09, max: 0.09 });
        this.spawnImpactParticles(ex, ey, '#ffb3a6', 2);
        if (hit.category === 'zombie') this.onZombieHit(hit, { sx: o.x, sy: o.y, shooterId: bld.id, targetId: hit.id });
        this.igniteEntity(hit, BURN.dps, BURN.dur, 0);
        this.damageEntity(hit, bld.damage, 'player');
    },

    // ------------------------------------------------------------------ burning ---------------------------------
    canBurn(e) {
        return !!e && !e._removed && (e.category === 'zombie' || e.category === 'merc') && !e.isAir && typeof e.hp === 'number' && e.hp > 0;
    },

    igniteEntity(e, dps, dur, gen) {
        if (!this.canBurn(e)) return false;
        if (!this.burning) this.burning = [];
        if (e.burnT > 0 && this.burning.includes(e.id)) {           // already burning: refresh, never stack
            e.burnT = Math.max(e.burnT, dur); e.burnDps = Math.max(e.burnDps || 0, dps); e.burnGen = Math.min(e.burnGen || 0, gen);
            return true;
        }
        if (this.burning.length >= BURN.maxBurning) return false;
        e.burnT = dur; e.burnDps = dps; e.burnGen = gen; e.burnSpread = 0; e.burnTick = 0;
        this.burning.push(e.id);
        return true;
    },

    // damage over time in 0.5 s ticks + limited contact spread; burns expire
    updateBurning(dt) {
        const list = this.burning;
        if (!list || !list.length) return;
        for (let i = list.length - 1; i >= 0; i--) {
            const e = this.getEntityById(list[i]);
            if (!e || e._removed || !(e.hp > 0) || !(e.burnT > 0)) { if (e) e.burnT = 0; list.splice(i, 1); continue; }
            e.burnT -= dt;
            e.burnTick = (e.burnTick || 0) + dt;
            if (e.burnTick >= BURN.tick) {
                e.burnTick -= BURN.tick;
                // contact spread: one neighbour per tick, only if bodies actually touch, limited per enemy & generation
                if ((e.burnGen || 0) < BURN.maxGen && (e.burnSpread || 0) < BURN.maxSpread && list.length < BURN.maxBurning) {
                    let best = null, bd = Infinity;
                    this.forEachInRadius(e.x, e.y, (e.radius || 8) + MAX_ENTITY_RADIUS + BURN.contact, (o) => {
                        if (o === e || !this.canBurn(o) || o.burnT > 0) return;
                        const d = Math.hypot(o.x - e.x, o.y - e.y);
                        if (d <= (e.radius || 8) + (o.radius || 8) + BURN.contact && d < bd) { bd = d; best = o; }
                    });
                    if (best && this.igniteEntity(best, BURN.spreadDps, BURN.spreadDur, (e.burnGen || 0) + 1)) e.burnSpread = (e.burnSpread || 0) + 1;
                }
                this.damageEntity(e, Math.max(1, Math.round((e.burnDps || BURN.dps) * BURN.tick)), 'player');
                if (e._removed || !(e.hp > 0)) { list.splice(i, 1); continue; }
            }
            if (e.burnT <= 0) { e.burnT = 0; list.splice(i, 1); }
        }
    },

    updateBeams(dt) {
        const b = this.beams;
        if (!b || !b.length) return;
        for (let i = b.length - 1; i >= 0; i--) { b[i].life -= dt; if (b[i].life <= 0) b.splice(i, 1); }
    },

    // ------------------------------------------------------------------ rendering -------------------------------
    // laser beams (thin core + faint glow, fading) and small controlled flames on burning enemies
    renderTurretEffects(ctx) {
        const beams = this.beams;
        if (beams && beams.length) {
            ctx.save();
            ctx.lineCap = 'round';
            for (const bm of beams) {
                const k = Math.max(0, bm.life / bm.max);
                ctx.strokeStyle = `rgba(255, 70, 60, ${0.28 * k})`; ctx.lineWidth = 3;
                ctx.beginPath(); ctx.moveTo(bm.x0, bm.y0); ctx.lineTo(bm.x1, bm.y1); ctx.stroke();
                ctx.strokeStyle = `rgba(255, 214, 205, ${0.9 * k})`; ctx.lineWidth = 1;
                ctx.beginPath(); ctx.moveTo(bm.x0, bm.y0); ctx.lineTo(bm.x1, bm.y1); ctx.stroke();
                ctx.fillStyle = `rgba(255, 240, 200, ${k})`; ctx.fillRect(bm.x1 - 1, bm.y1 - 1, 2, 2);   // contact spark
            }
            ctx.restore();
        }
        const list = this.burning;
        if (!list || !list.length) return;
        const t = this.elapsedTime;
        for (const id of list) {
            const e = this.getEntityById(id);
            if (!e || !(e.burnT > 0) || !this.isEntityVisible(e)) continue;
            const R = Math.max(4, (e.radius || 8) * 0.55), ph = t * 14 + id * 1.7;
            for (let j = 0; j < 3; j++) {
                const fx = e.x + Math.sin(ph * 0.7 + j * 2.1) * R * 0.6, h = 3 + ((Math.sin(ph + j * 1.9) + 1) * 2);
                const fy = e.y - 2 - j % 2;
                ctx.fillStyle = 'rgba(255, 120, 40, 0.75)'; ctx.fillRect(Math.round(fx) - 1, Math.round(fy - h), 3, Math.round(h));
                ctx.fillStyle = 'rgba(255, 214, 102, 0.9)'; ctx.fillRect(Math.round(fx), Math.round(fy - h * 0.6), 1, Math.round(h * 0.6));
            }
        }
    },

    // The gun of a specialized turret, drawn in the turret's rotated frame (+X = aim). `rec` = recoil (<= 0).
    drawSpecTurretGun(ctx, ent, s, rec) {
        const flash = ent.muzzleFlash > 0;
        if (ent.spec === 'normal') {
            ctx.fillStyle = '#1c2128'; ctx.fillRect(-6, -6, 12, 12);                      // armoured cradle
            ctx.fillStyle = '#3d4651'; ctx.fillRect(-5, -5, 10, 10);
            ctx.fillStyle = '#56606b'; ctx.fillRect(-5, -5, 10, 1); ctx.fillRect(-5, -5, 1, 10);
            ctx.fillStyle = '#2d3b2f'; ctx.fillRect(-4, 4, 6, 4); ctx.fillStyle = '#d29922'; ctx.fillRect(-3, 5, 4, 1);   // side ammo box
            ctx.fillStyle = '#161b22'; ctx.fillRect(rec, -2, 18, 4);                       // heavier barrel
            ctx.fillStyle = '#3a414a'; ctx.fillRect(rec, -2, 18, 1);
            ctx.fillStyle = '#2d333b'; ctx.fillRect(rec + 4, -3, 6, 6);                    // cooling shroud
            ctx.fillStyle = '#4a525c'; for (let x = 5; x < 10; x += 2) ctx.fillRect(rec + x, -3, 1, 6);
            ctx.fillStyle = '#1c2128'; ctx.fillRect(rec + 16, -3, 3, 6);                   // flash hider
            ctx.fillStyle = '#d29922'; ctx.fillRect(-4, -4, 2, 2);                         // upgrade mark
            if (flash) { ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(20 + rec, 0, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(20 + rec, 0, 2, 0, Math.PI * 2); ctx.fill(); }
        } else if (ent.spec === 'minigun') {
            // spin: fast while firing, winds down over ~0.8 s (render-only phase)
            const since = this.elapsedTime - (ent.recoilAt || -99);
            const v = since < 0.15 ? 1 : Math.max(0, 1 - (since - 0.15) / 0.8);
            const now = performance.now() / 1000;
            ent._spinPh = ((ent._spinPh || 0) + v * 28 * Math.max(0, Math.min(0.1, now - (ent._spinAt || now)))) % (Math.PI * 2);
            ent._spinAt = now;
            ctx.fillStyle = '#1c2128'; ctx.fillRect(-7, -6, 11, 12);                       // motor housing
            ctx.fillStyle = '#3a414a'; ctx.fillRect(-6, -5, 9, 10); ctx.fillStyle = '#4f5964'; ctx.fillRect(-6, -5, 9, 1);
            ctx.fillStyle = '#2d3b2f'; ctx.fillRect(-9, -8, 7, 5); ctx.fillStyle = '#d29922'; ctx.fillRect(-8, -7, 5, 1);   // ammo drum
            ctx.fillStyle = '#8b949e'; ctx.fillRect(-3, -4, 1, 2);                         // feed chute
            // six barrels: show the three on top, their lateral offset rotates with the cluster
            for (let k = 0; k < 6; k++) {
                const a = ent._spinPh + k * Math.PI / 3, oy = Math.sin(a) * 2.6, depth = Math.cos(a);
                if (depth < -0.2) continue;
                ctx.fillStyle = depth > 0.6 ? '#4a525c' : '#22272e';
                ctx.fillRect(3, Math.round(oy * 10) / 10 - 0.5, 16, 1);
            }
            ctx.fillStyle = '#1c2128'; ctx.fillRect(8, -4, 2, 8); ctx.fillRect(17, -4, 2, 8); // barrel clamps
            ctx.fillStyle = '#5a626c'; ctx.fillRect(8, -4, 2, 1); ctx.fillRect(17, -4, 2, 1);
            if (flash) {
                const fy = Math.sin(ent._spinPh * 3) * 1.5;
                ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(21, fy, 3.5, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#fff3c4'; ctx.fillRect(20, fy - 1, 3, 2);
            }
        } else if (ent.spec === 'sniper') {
            ctx.fillStyle = '#1c2128'; ctx.fillRect(-6, -5, 10, 10);                       // receiver block
            ctx.fillStyle = '#4a4f3a'; ctx.fillRect(-5, -4, 8, 8); ctx.fillStyle = '#5e6448'; ctx.fillRect(-5, -4, 8, 1);
            ctx.fillStyle = '#0d1117'; ctx.fillRect(rec, -1.5, 27, 3);                     // long precision barrel
            ctx.fillStyle = '#30363d'; ctx.fillRect(rec, -1.5, 27, 1);
            ctx.fillStyle = '#1c2128'; ctx.fillRect(rec + 24, -2.5, 4, 5);                 // muzzle brake
            ctx.fillStyle = '#4a525c'; ctx.fillRect(rec + 25, -2.5, 1, 5);
            ctx.fillStyle = '#161b22'; ctx.fillRect(rec - 2, -6, 11, 3);                    // scope
            ctx.fillStyle = '#58a6ff'; ctx.fillRect(rec + 8, -5, 1, 1);
            ctx.fillStyle = '#d29922'; ctx.fillRect(-4, 2, 2, 2);
            if (flash) {
                ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(29 + rec, 0, 3, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = 'rgba(255, 209, 102, 0.8)'; ctx.fillRect(rec + 25, -5, 2, 2); ctx.fillRect(rec + 25, 3, 2, 2);   // side jets of the brake
            }
        } else if (ent.spec === 'laser') {
            const pulse = 0.5 + Math.sin(performance.now() * 0.004 + ent.id) * 0.5;
            ctx.fillStyle = '#1c2128'; ctx.fillRect(-7, -6, 13, 12);                       // emitter housing
            ctx.fillStyle = '#d0d7de'; ctx.fillRect(-6, -5, 11, 10); ctx.fillStyle = '#8b949e'; ctx.fillRect(-6, 3, 11, 2);
            ctx.fillStyle = '#30363d'; for (let x = -5; x < 4; x += 2) { ctx.fillRect(x, -7, 1, 2); ctx.fillRect(x, 5, 1, 2); }   // cooling fins
            ctx.fillStyle = `rgba(88, 166, 255, ${0.55 + pulse * 0.4})`; ctx.fillRect(-4, -2, 5, 4);   // capacitor glow
            ctx.fillStyle = '#161b22'; ctx.fillRect(5, -2.5, 9, 5);                        // short lens tube
            ctx.fillStyle = '#484f58'; ctx.fillRect(5, -2.5, 9, 1);
            ctx.fillStyle = flash ? '#ffd6cd' : `rgba(255, 90, 80, ${0.45 + pulse * 0.25})`; ctx.fillRect(13, -1.5, 2, 3);   // lens
            if (flash) { ctx.fillStyle = 'rgba(255, 80, 70, 0.35)'; ctx.beginPath(); ctx.arc(15, 0, 3, 0, Math.PI * 2); ctx.fill(); }
        }
    }
});
