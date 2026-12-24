'use strict';
// ============================================================================
// V14 (New Jersey Sector): the abandoned base's SAM network — still running.
// • A SAM site is a structure entity (category 'mercstruct', type 'samsite', `samSite: true`, faction 'military').
//   The 'military' faction is hostile to the player only (areHostile): the infected and the mercenaries ignore it,
//   the player's troops / artillery / aircraft can attack it. Saved with the entities: `lockId`, `lockT`, `reloadT`.
// • V14 fix (owner: "the anti aircraft must completely prevent players from landing troops with aircraft or getting to
//   the island with aircraft — the ENTIRE island; any aircraft that goes near it is shot down before it can unload troops
//   or do anything"): the sites share ONE radar picture of the whole defended airspace (`inNjAirspace` = the island + its
//   NJ_SECTOR.airMargin tiles of water; New York land never belongs to it). While at least one site is alive
//   (`samNetworkActive`) that airspace is DENIED (`samDenied`):
//     - every player aircraft in it — flying, taking off, landing or even landed, at ANY altitude up to the 16,000 m
//       ceiling — is a target of EVERY surviving site; the lock takes SAM.lockTime s, at most SAM.maxPerTarget missiles
//       chase one aircraft (the other sites take the next one), and a hit SHOOTS IT DOWN (`samMissileHit`);
//     - an aircraft inside it can do nothing: no landing, fast-roping, rope pickup, unloading, supply hand-over, weapons
//       fire, bomb release, track laying, and no A-10 run through it (`samAirBlock` and the hooks that call it);
//     - an aircraft destroyed over it takes everybody aboard with it (`samLoseAboard`) — nobody bails out onto the island;
//     - no Airbase can be built inside it (aircraft could otherwise start on the island).
//   Destroying EVERY site opens the airspace (the denial lives on the sites, nothing else).
// • Lock: the site tracks one aircraft; the lock builds while the target stays valid and the launcher is loaded, and
//   decays (never progresses) while it is not. A complete lock launches ONE guided missile, then the site reloads.
// • Missiles (`this.samMissiles`, saved): visible bodies with smoke trails, accelerate, turn at a limited rate and
//   home on the target's real position (3-D: they climb to its altitude). They keep guidance while the target is inside
//   the airspace or within SAM.chasePad tiles of it; otherwise they fly on and self-destruct.
// • Warnings: ONE consolidated "SAM WARNING: MISSILE LOCK" line per locked aircraft in #sam-warn (plus MISSILE
//   INBOUND), a red lock bracket around the aircraft, a single beep stream that speeds up with the lock, and a radio
//   warning when an aircraft crosses into the denied airspace.
// • A destroyed site stays destroyed (its name goes to njState.samLost, its ruin is drawn, nothing respawns). All checks
//   run on the cached list of player aircraft.
// ============================================================================
const SAM = {
    hp: 2600, radius: 34, size: 64,
    radar: 1250,             // px — the fire-control radar's own picture (card text); engagement = the whole denied airspace
    lockTime: 1.5,           // V14 fix: 6 -> 1.5 s of tracking before a launch (nothing gets to act over the island)
    lockDecay: 1.5,          // lock lost per second while the target is not valid
    reload: 4,               // s between launches of one site (V14 fix: 9 -> 4)
    acquireEvery: 0.25,
    turnRate: 4,             // launcher traverse (rad/s)
    speed0: 300, speedMax: 900, accel: 800, missileTurn: 3.6, life: 12, fuse: 34,
    maxPerTarget: 2,         // guided missiles in the air at one aircraft at most
    chasePad: 24,            // tiles beyond the denied airspace a missile keeps homing
    warnEvery: 8,            // s between "entered SAM-defended airspace" radio warnings
    altPx: (e) => (!e.isAir || e.landed ? 4 : (e.type === 'bomber' ? Math.max(60, (e.altM || 5000) / 40) : 48)),   // visual / homing height of a target
    trailEvery: 0.035,
    maxMissiles: 24
};
// the single SAM warning beep stream (pitch / length by urgency) — added to the procedural sound engine
TacticalSoundEngine.prototype.playSamBeep = function (inbound) {
    if (!this.canPlay('sambeep', 0.035)) return;
    try {
        if (inbound) { this.tone('square', 1900, 1900, 0.05, 0.035); }
        else { this.tone('square', 1250, 1250, 0.07, 0.03); }
    } catch (e) {}
};

defineGameMethods({
    createSamSite(x, y, name) {
        const s = {
            id: this.nextEntityId++,
            category: 'mercstruct', faction: 'military', type: 'samsite', samSite: true,
            name: name || 'SAM SITE',
            x, y, radius: SAM.radius, size: SAM.size, hp: SAM.hp, maxHp: SAM.hp,
            range: SAM.radar, damage: 0, fireRate: 0, splash: 0, weapon: null,
            angle: -Math.PI / 2, cooldown: 0, muzzleFlash: 0, campId: null,
            lockId: null, lockT: 0, reloadT: 0
        };
        this.entities.push(s);
        return s;
    },

    // V14 fix: is any SAM site still standing? (cached per simulation step)
    samNetworkActive() {
        if (!this.njLayout()) return false;
        if (this.njState && this.njState.samOff) return false;   // Story (lab): the control room stood the network down
        if (this._samLiveAt === this.elapsedTime && this._samLive !== undefined) return this._samLive;
        let live = false;
        for (const e of this.entities) if (e.samSite && e.hp > 0 && !e._removed) { live = true; break; }
        this._samLive = live; this._samLiveAt = this.elapsedTime;
        return live;
    },
    // V14 fix: the DENIED airspace — the island + its water margin (never New York land) while the network stands
    samDenied(x, y) {
        const L = this.layout;
        if (!L || !L.nj || !this.inNjAirspace(x, y)) return false;
        if (L.land && L.land(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE))) return false;
        return this.samNetworkActive();
    },
    // V14 fix: one check for every aircraft action (landing, rappel, hoist, unload, supply, weapons, bombs, track laying):
    // '' = allowed, otherwise the reason. Logs one radio line per aircraft every few seconds when `say` is set.
    samAirBlock(h, say = false) {
        if (!h || !(h.isAir || h.canFly) || h.faction !== 'player' || !this.samDenied(h.x, h.y)) return '';
        if (say && this.elapsedTime - (h._samSayAt || -99) > 4) {
            h._samSayAt = this.elapsedTime;
            sfx.playRadioAck('alert');
            this.showRadio(`🚀 ${(h.name || h.type).toUpperCase()}: SAM-DEFENDED NEW JERSEY AIRSPACE — NO LANDING, DROPS OR ATTACKS HERE. TURN BACK BEFORE IT IS SHOT DOWN!`);
        }
        return 'SAM-DEFENDED AIRSPACE';
    },
    // a missile keeps homing while its target is inside the airspace or within SAM.chasePad tiles of it
    samChaseZone(x, y) {
        const NJ = this.njLayout();
        if (!NJ) return false;
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE), p = SAM.chasePad;
        if (NJ.inAir(c, r)) return true;
        const h = Math.round(p * 0.7);
        return NJ.inAir(c - p, r) || NJ.inAir(c + p, r) || NJ.inAir(c, r - p) || NJ.inAir(c, r + p) || NJ.inAir(c - h, r - h) || NJ.inAir(c + h, r + h) || NJ.inAir(c - h, r + h) || NJ.inAir(c + h, r - h);
    },

    // player aircraft in the world (flying or landed; cached per simulation step — every site and missile reads it)
    samAircraft() {
        if (this._samAirAt === this.elapsedTime && this._samAir) return this._samAir;
        const out = [];
        for (const e of this.nonZombieEntities()) if ((e.isAir || e.canFly) && e.category === 'vehicle' && e.faction === 'player' && e.hp > 0 && !e._removed) out.push(e);   // Optimization pass: non-infected list
        this._samAir = out; this._samAirAt = this.elapsedTime;
        return out;
    },
    // V14 fix: any player aircraft in the denied airspace — flying, taking off, landing or landed — at any altitude
    samValidTarget(s, t) {
        if (!t || t._removed || !(t.hp > 0) || !(t.isAir || t.canFly) || t.category !== 'vehicle' || t.faction !== 'player') return false;
        return this.samDenied(t.x, t.y);
    },
    samInbound(id) { let n = 0; for (const m of this.samMissiles || []) if (m.guided && m.tgt === id) n++; return n; },

    // per frame for each site (from updateMercStructure)
    updateSamSite(s, dt) {
        if (s._removed || !(s.hp > 0)) return;
        if (this.njState && this.njState.samOff) { s.lockId = null; s.lockT = 0; return; }   // Story (lab): stood down for good
        if (s.hp < s.maxHp) s.hp = s.maxHp;   // owner request (V15): invincible — a site damaged in an older save is whole again
        s.reloadT = Math.max(0, (s.reloadT || 0) - dt);
        if (s.muzzleFlash > 0) s.muzzleFlash -= dt;
        let t = s.lockId ? this.getEntityById(s.lockId) : null;
        if (!this.samValidTarget(s, t) || (s.reloadT <= 0 && this.samInbound(t.id) >= SAM.maxPerTarget)) t = null;   // V14 fix: enough missiles already chase it
        s._acq = (s._acq || 0) - dt;
        if (!t && s._acq <= 0) {
            s._acq = SAM.acquireEvery;
            let best = null, bd = Infinity;
            for (const a of this.samAircraft()) {
                const d = Math.hypot(a.x - s.x, a.y - s.y) + (this.samInbound(a.id) >= SAM.maxPerTarget ? 1e6 : 0);
                if (d < bd && this.samValidTarget(s, a)) { bd = d; best = a; }
            }
            if (best && bd < 1e6) { if (best.id !== s.lockId) s.lockT = 0; s.lockId = best.id; t = best; }
        }
        if (t) {
            const want = Math.atan2(t.y - s.y, t.x - s.x);
            const d = this.angleDiffSigned ? this.angleDiffSigned(s.angle, want) : Math.atan2(Math.sin(want - s.angle), Math.cos(want - s.angle));
            s.angle += Math.max(-SAM.turnRate * dt, Math.min(SAM.turnRate * dt, d));
            if (s.reloadT <= 0) s.lockT = Math.min(SAM.lockTime, (s.lockT || 0) + dt);   // a loaded launcher builds the lock
            if (s.lockT >= SAM.lockTime && s.reloadT <= 0 && (this.samMissiles || []).length < SAM.maxMissiles) this.launchSamMissile(s, t);
        } else {
            s.lockT = Math.max(0, (s.lockT || 0) - SAM.lockDecay * dt);   // no target: the lock never progresses, it fades
            if (s.lockT <= 0) s.lockId = null;
        }
    },

    launchSamMissile(s, t) {
        const list = this.samMissiles || (this.samMissiles = []);
        const a = s.angle;
        list.push({ x: s.x + Math.cos(a) * 16, y: s.y + Math.sin(a) * 16, z: 4, a, v: SAM.speed0, tgt: t.id, site: s.id, life: SAM.life, guided: true, tr: 0 });
        s.reloadT = SAM.reload; s.lockT = 0; s.muzzleFlash = 0.15;
        if (this.isWorldPointVisible(s.x, s.y) || this.fxNearView(s.x, s.y, 300)) {
            sfx.at(s.x, s.y).playLaunchWhoosh(true);
            for (let i = 0; i < 10; i++) {
                const aa = a + Math.PI + (Math.random() - 0.5) * 1.6, sp = 30 + Math.random() * 70, life = 0.8 + Math.random() * 0.8;
                this.addParticle({ x: s.x, y: s.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, drag: 1.8, smoke: true, ground: true, pal: 'smokeGrey', alpha: 0.6, v: Math.floor(Math.random() * 4), radius: 6 + Math.random() * 5, expandRate: 14, life, maxLife: life });
            }
        }
        const name = (t.name || t.type || 'AIRCRAFT').toUpperCase();
        if (this.elapsedTime - (this._samLaunchMsgAt || -99) > 6) {
            this._samLaunchMsgAt = this.elapsedTime;
            this.showRadio(`⚠ SAM LAUNCH — ${s.name} FIRED ON ${name}! GET OUT OF NEW JERSEY AIRSPACE — A HIT BRINGS IT DOWN.`);
        }
    },

    // missiles in flight (from updateSimulation)
    updateSamMissiles(dt) {
        const list = this.samMissiles;
        if (!list || !list.length) return;
        for (let i = list.length - 1; i >= 0; i--) {
            const m = list[i];
            m.life -= dt;
            const t = m.tgt ? this.getEntityById(m.tgt) : null;
            // guidance: while the target is alive, airborne and within guideMult × radar of the launching site
            if (m.guided) {   // V14 fix: guided while the target is over (or just outside) the island's airspace
                if (!t || t._removed || !(t.hp > 0) || !this.samChaseZone(t.x, t.y)) m.guided = false;
            }
            m.v = Math.min(SAM.speedMax, m.v + SAM.accel * dt);
            if (m.guided && t) {
                const want = Math.atan2(t.y - m.y, t.x - m.x);
                const d = Math.atan2(Math.sin(want - m.a), Math.cos(want - m.a));
                m.a += Math.max(-SAM.missileTurn * dt, Math.min(SAM.missileTurn * dt, d));
                const hd = Math.hypot(t.x - m.x, t.y - m.y), tz = SAM.altPx(t);
                m.z += Math.max(-200 * dt, Math.min(260 * dt, (tz - m.z) / Math.max(0.25, hd / m.v)));
                if (Math.hypot(hd, tz - m.z) <= SAM.fuse) { this.samMissileHit(m, t); list.splice(i, 1); continue; }
            }
            m.x += Math.cos(m.a) * m.v * dt; m.y += Math.sin(m.a) * m.v * dt;
            // smoke trail (render particles only near the view)
            m.tr -= dt;
            if (m.tr <= 0) {
                m.tr = SAM.trailEvery;
                if (this.fxNearView(m.x, m.y, 120)) {
                    const life = 1.4 + Math.random() * 0.8;
                    this.addParticle({ x: m.x - Math.cos(m.a) * 8, y: m.y - this.samDrawLift(m) - Math.sin(m.a) * 8, vx: (Math.random() - 0.5) * 8 + FX.WIND, vy: -4 - Math.random() * 6, drag: 1.2, smoke: true, pal: 'smokeGrey', alpha: 0.5, v: Math.floor(Math.random() * 4), radius: 3 + Math.random() * 2, expandRate: 7, life, maxLife: life });
                }
            }
            if (m.life <= 0 || m.x < 0 || m.y < 0 || m.x > MAP_WIDTH || m.y > MAP_HEIGHT) {
                if (this.fxNearView(m.x, m.y, 100)) this.spawnExplosion(m.x, m.y - this.samDrawLift(m), 14, 'small', { quiet: !this.isWorldPointVisible(m.x, m.y) });
                list.splice(i, 1);
            }
        }
    },
    samDrawLift(m) { return Math.min(26, m.z * 0.5); },
    // V14 fix: a SAM hit SHOOTS THE AIRCRAFT DOWN (through damageEntity, so wreck, statistics and the usual death path run;
    // over the denied airspace nobody aboard survives — samLoseAboard)
    samMissileHit(m, t) {
        this.spawnExplosion(t.x, t.y - 6, 30, 'hellfire', { quiet: false });
        sfx.at(t.x, t.y).playExplosion(0.7, 'cannon');
        const name = (t.name || t.type).toUpperCase(), aboard = t.passengers ? t.passengers.length : 0;
        this.damageEntity(t, (t.maxHp || 1000) * 100 + 1e6, 'military');
        if (!t._removed && t.hp > 0) t.hp = 0, this.killEntity(t, 'military');   // nothing survives a SAM hit
        if (t.faction === 'player') this.showRadio(`💥 ${name} SHOT DOWN BY A SAM OVER NEW JERSEY${aboard ? ` — ALL ${aboard} ABOARD LOST` : ''}.`);
    },
    // V14 fix: an aircraft destroyed over the denied airspace takes everybody aboard with it (nobody bails out onto the
    // island). Each passenger dies through the ordinary killEntity (statistics, items / HAVOC box, corpse), carried
    // vehicles and their crews included. Returns true when it handled the passengers.
    samLoseAboard(veh) {
        if (!veh || !veh.passengers || !veh.passengers.length || !(veh.isAir || veh.canFly) || veh.landed) return false;
        if (!this.samDenied(veh.x, veh.y)) return false;
        const lose = (v) => {
            const list = v.passengers || [];
            v.passengers = [];
            for (const p of list) {
                if (p.passengers && p.passengers.length) lose(p);
                p.x = veh.x; p.y = veh.y; p._removed = false; p.state = 'idle'; p.orders = []; p.targetPos = null; p.targetId = null;
                this.entities.push(p);
                p.hp = 0;
                this.killEntity(p, 'military');
            }
        };
        lose(veh);
        this.recalcPopulation();
        return true;
    },
    // V14 fix: a radio warning when a player aircraft crosses into the denied airspace (per aircraft, throttled)
    updateSamAirspaceWarnings() {
        if (!this.samNetworkActive()) return;
        for (const a of this.samAircraft()) {
            const inside = this.samDenied(a.x, a.y);
            if (inside && !a._samIn && this.elapsedTime - (a._samWarnAt || -99) > SAM.warnEvery) {
                a._samWarnAt = this.elapsedTime;
                sfx.playRadioAck('alert');
                this.showRadio(`🚀 ${(a.name || a.type).toUpperCase()} ENTERED SAM-DEFENDED NEW JERSEY AIRSPACE — IT WILL BE SHOT DOWN. TURN BACK NOW!`);
            }
            a._samIn = inside;
        }
    },

    // a site destroyed: remembered for good (ruin drawn from the layout, never respawned)
    onSamSiteDestroyed(s) {
        if (!this.njState) this.njState = { v: 1, labFound: false, labFoundAt: null, samLost: [] };
        if (!this.njState.samLost.includes(s.name)) this.njState.samLost.push(s.name);
        for (const m of this.samMissiles || []) if (m.site === s.id) m.site = null;   // missiles already in flight go on unguided once out of range
        const left = this.entities.filter(e => e.samSite && e !== s && e.hp > 0).length;
        this.showRadio(`💥 ${s.name} DESTROYED — ${left} SAM SITE${left === 1 ? '' : 'S'} STILL ACTIVE IN THE NEW JERSEY SECTOR.`);
    },

    // ------------------------------------------------------------------ warnings (per frame) --------------------
    // threats per player aircraft: { lock (0..1, the strongest site), inbound (missiles guided at it) }
    samThreats() {
        const out = new Map();
        for (const e of this.nonZombieEntities()) {   // Optimization pass: SAM sites are never of the infected's faction
            if (!e.samSite || !e.lockId || !(e.lockT > 0) || !(e.hp > 0)) continue;
            const r = out.get(e.lockId) || { lock: 0, inbound: 0 };
            r.lock = Math.max(r.lock, e.lockT / SAM.lockTime);
            out.set(e.lockId, r);
        }
        for (const m of this.samMissiles || []) {
            if (!m.guided || !m.tgt) continue;
            const r = out.get(m.tgt) || { lock: 0, inbound: 0 };
            r.inbound++;
            out.set(m.tgt, r);
        }
        return out;
    },
    updateSamWarnings(dt) {
        if (!this.njLayout()) return;
        this.updateSamAirspaceWarnings();   // V14 fix
        const th = this.samThreats();
        this._samTh = th;
        let maxLock = 0, inbound = false;
        for (const [id, r] of th) {
            const a = this.getEntityById(id);
            if (!a || a.faction !== 'player') continue;
            maxLock = Math.max(maxLock, r.lock);
            if (r.inbound) inbound = true;
        }
        // one beep stream for the whole air force: faster as the lock builds, a rapid trill with a missile inbound
        if (maxLock > 0 || inbound) {
            const interval = inbound ? 0.09 : Math.max(0.1, 0.62 - 0.5 * maxLock);
            this._samBeepT = (this._samBeepT || 0) - dt;
            if (this._samBeepT <= 0) { this._samBeepT = interval; sfx.playSamBeep(inbound); }
        } else this._samBeepT = 0;
        this.refreshSamWarning(th);
    },
    // HUD: one consolidated line per threatened aircraft (signature-gated DOM)
    refreshSamWarning(th) {
        const el = this._samWarnEl || (this._samWarnEl = document.getElementById('sam-warn'));
        if (!el) return;
        const rows = [];
        if (this.running && th) for (const [id, r] of th) {
            const a = this.getEntityById(id);
            if (!a || a.faction !== 'player') continue;
            rows.push({ id, name: (a.name || a.type || 'AIRCRAFT').toUpperCase(), lock: r.lock, inbound: r.inbound });
        }
        rows.sort((p, q) => (q.inbound - p.inbound) || (q.lock - p.lock));
        const sig = rows.map(r => `${r.id}:${r.inbound}:${Math.round(r.lock * 10)}`).join(';') + (this.running ? '' : 'x');
        if (sig === this._samWarnSig) return;
        this._samWarnSig = sig;
        el.textContent = '';
        if (!rows.length) { el.classList.add('off'); return; }
        el.classList.remove('off');
        rows.slice(0, 3).forEach(r => {
            const b = document.createElement('div');
            b.className = 'sam-line' + (r.inbound ? ' inbound' : '');
            b.textContent = r.inbound ? `⚠ SAM WARNING: MISSILE INBOUND — ${r.name}` : `⚠ SAM WARNING: MISSILE LOCK — ${r.name} · ${Math.round(r.lock * 100)}%`;
            b.title = 'A SAM site is tracking this aircraft. Leave New Jersey airspace now — one hit brings it down. Click to view.';
            b.addEventListener('click', () => { const a = this.getEntityById(r.id); if (a && this.panCameraToWorld) this.panCameraToWorld(a.x, a.y); });
            el.appendChild(b);
        });
        if (rows.length > 3) { const b = document.createElement('div'); b.className = 'sam-line'; b.textContent = `+${rows.length - 3} MORE AIRCRAFT TRACKED`; el.appendChild(b); }
    },

    // ------------------------------------------------------------------ rendering -------------------------------
    drawSamSite(ctx, ent, isSelected) {
        const base = SpriteBank.mstruct_samsite;
        if (base) ctx.drawImage(base, ent.x - 48, ent.y - 48);
        const loaded = !(ent.reloadT > SAM.reload * 0.5);
        const l = loaded ? SpriteBank.sam_launcher : SpriteBank.sam_launcher_empty;
        if (l) { ctx.save(); ctx.translate(ent.x, ent.y); ctx.rotate(ent.angle || 0); ctx.drawImage(l, -15, -15); ctx.restore(); }
        // radar sweep on the fire-control van and a lock lamp (red while tracking)
        const t = this.elapsedTime || 0;
        if (!ent.isGhost) {
            ctx.strokeStyle = 'rgba(126, 231, 135, 0.7)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(ent.x - 23, ent.y - 27); ctx.lineTo(ent.x - 23 + Math.cos(t * 3) * 7, ent.y - 27 + Math.sin(t * 3) * 4); ctx.stroke();
            const tracking = ent.lockId && ent.lockT > 0;
            ctx.fillStyle = tracking ? ((Math.floor(t * (4 + 10 * (ent.lockT / SAM.lockTime))) % 2) ? '#ff3b30' : '#5a1e1e') : '#3fb950';
            ctx.fillRect(Math.round(ent.x - 15), Math.round(ent.y - 31), 3, 3);
        }
        if (ent.hp < ent.maxHp * 0.5) {   // damaged: smoke from the van
            if (!ent.isGhost && Math.random() < 0.15 && this.fxNearView(ent.x, ent.y, 60)) this.addParticle({ x: ent.x - 22 + Math.random() * 8, y: ent.y - 26, vx: FX.WIND, vy: -12, smoke: true, pal: 'smoke', alpha: 0.4, v: Math.floor(Math.random() * 4), radius: 4, expandRate: 8, life: 1.6, maxLife: 1.6 });
            ctx.fillStyle = 'rgba(13, 14, 16, 0.45)'; ctx.fillRect(ent.x - 26, ent.y - 30, 20, 9);
        }
        if (ent.hp < ent.maxHp || isSelected) this.renderHealthBar(ctx, ent.x, ent.y - 52, 44, ent.hp, ent.maxHp, '#ff7b72');
        if ((this.cam.zoom || 1) >= 0.6) {
            ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = 'rgba(255, 123, 114, 0.85)';
            ctx.fillText(ent.name, ent.x - ent.name.length * 2.6, ent.y + 58);
        }
    },
    // radar circle of the selected site (and while hovering an aircraft order over the island)
    renderSamOverlays(ctx) {
        if (!this.njLayout()) return;
        // V14 fix: a selected site (or an aircraft heading for the island) shows the denied airspace's boundary
        let show = false;
        for (const id of this.selectedIds) { const s = this.getEntityById(id); if (s && (s.samSite || ((s.isAir || s.canFly) && s.faction === 'player'))) { show = true; break; } }
        if (show && this.samNetworkActive()) {
            ctx.strokeStyle = 'rgba(255, 90, 90, 0.5)'; ctx.lineWidth = 2; ctx.setLineDash([12, 8]);
            ctx.stroke(this.samAirspacePath()); ctx.setLineDash([]);
        }
        // lock brackets around threatened aircraft
        const th = this._samTh;
        if (th && th.size) {
            const t = this.elapsedTime || 0;
            for (const [id, r] of th) {
                const a = this.getEntityById(id);
                if (!a || a.faction !== 'player' || !this.fxNearView(a.x, a.y, 60)) continue;
                const R = (a.radius || 20) + 8, blink = r.inbound ? (Math.floor(t * 10) % 2) : (Math.floor(t * (3 + 8 * r.lock)) % 2);
                ctx.strokeStyle = blink ? '#ff3b30' : 'rgba(255, 59, 48, 0.35)'; ctx.lineWidth = 2;
                const L = 7;
                for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                    ctx.beginPath(); ctx.moveTo(a.x + sx * R, a.y + sy * (R - L)); ctx.lineTo(a.x + sx * R, a.y + sy * R); ctx.lineTo(a.x + sx * (R - L), a.y + sy * R); ctx.stroke();
                }
                ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = '#ff7b72';
                ctx.fillText(r.inbound ? 'MISSILE' : `LOCK ${Math.round(r.lock * 100)}%`, a.x - 18, a.y - R - 4);
            }
        }
    },
    // the denied airspace's boundary as one cached Path2D in world pixels (tile edges between inside and outside)
    samAirspacePath() {
        if (this._samAirPath) return this._samAirPath;
        const NJ = this.njLayout(), T = TILE_SIZE, p = new Path2D();
        const inA = (c, r) => NJ.inAir(c, r) && !(this.layout.land && this.layout.land(c, r));
        const M = (NJ_SECTOR.airMargin || 8) + 1, bb = NJ.bbox;
        for (let r = bb.r0 - M; r <= bb.r1 + M; r++) for (let c = bb.c0 - M; c <= bb.c1 + M; c++) {
            if (!inA(c, r)) continue;
            if (!inA(c, r - 1)) { p.moveTo(c * T, r * T); p.lineTo((c + 1) * T, r * T); }
            if (!inA(c, r + 1)) { p.moveTo(c * T, (r + 1) * T); p.lineTo((c + 1) * T, (r + 1) * T); }
            if (!inA(c - 1, r)) { p.moveTo(c * T, r * T); p.lineTo(c * T, (r + 1) * T); }
            if (!inA(c + 1, r)) { p.moveTo((c + 1) * T, r * T); p.lineTo((c + 1) * T, (r + 1) * T); }
        }
        this._samAirPath = p;
        return p;
    },
    renderSamMissiles(ctx) {
        const list = this.samMissiles;
        if (!list || !list.length) return;
        const spr = SpriteBank.sam_missile, t = this.elapsedTime || 0;
        for (const m of list) {
            if (!this.fxNearView(m.x, m.y, 40)) continue;
            const y = m.y - this.samDrawLift(m);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'; ctx.fillRect(Math.round(m.x - 3), Math.round(m.y), 6, 2);   // ground shadow
            ctx.save(); ctx.translate(m.x, y); ctx.rotate(m.a);
            if (spr) ctx.drawImage(spr, -8, -2);
            ctx.fillStyle = (Math.floor(t * 30) % 2) ? '#ffd166' : '#ff9f43'; ctx.fillRect(-12, -1, 4, 3);   // motor plume
            ctx.restore();
        }
    }
});
