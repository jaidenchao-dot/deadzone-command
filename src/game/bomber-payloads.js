'use strict';
// V13 (bomber payload update — "DEADZONE V13 UPDATE: bomber payload customization, altitude system, new bombs & HAVOC
// shield fixes"; still V13): the Bomber's payloads, altitude, release logic, bombing missions and the Airbase payload
// manager. The fixed-wing flight model (flight-model.js), the Airbase store / deploy runs and servicing (aircraft.js)
// are reused unchanged; this file only adds what the Bomber does with its bomb bay.
// ---------------------------------------------------------------------------------------------------------------
// • Payload state lives on the Bomber: `payload` (BOMB_PAYLOADS key), loaded bombs in the existing `ammo.bombs` field
//   (so every ammunition read-out keeps working), `ammoMax.bombs` = the payload's capacity, `autoDrop`.
//   The Bomber has no magazine any more (magazineSpec → null): bombs leave in VOLLEYS (`volley`: the aim points of one
//   attack, released one by one) and `cooldown` holds the release interval (2 s after a volley's last bomb).
// • Altitude (metres): `altM` = actual altitude, `altTgt` = selected altitude; altM moves toward altTgt at
//   BOMBER_ALT.rate. Every rule (vision, zombie detection, carpet clearance, atomic survival, blast exposure) reads altM.
// • Bombs come ONLY from an Airbase: per-Airbase storage `ab.bombStore[type]`; loading / unloading jobs `b.plJob`
//   move one bomb at a time with a per-payload handling time while the Bomber is STORED at that Airbase. Purchased
//   bombs are paid when the load starts; a cancelled / interrupted load puts the remaining (already paid) bombs into
//   storage — nothing is refunded and nothing is lost or duplicated: every bomb is in exactly one place (loaded,
//   in the loading crew's hands = the job, or stored). The automatic Airbase service keeps rearming DEFAULT bombs
//   (storage first, then bought at the same price as before); special payloads are only loaded through the manager.
//   Supply vehicles and the HQ never hand bombs to a Bomber (supply.js).
// • Release: automatic (Auto Drop ON, ordinary target selection), attack orders, DROP BOMB [B] (one attack right
//   below the aircraft) and TARGET LOCATION [T] (a mission: `state 'bombrun'`, `bombRun`, Shift-queueable as order
//   kind 'bombloc'). A confirmed mission blocks automatic releases until it is completed or cancelled.
// • Impacts (combat.js applyProjectileImpact → onPayloadImpact): payload-specific explosion kinds, napalm fire zones
//   & the atomic detonation (bomber-effects.js), friendly fire for napalm / carpet / atomic, and the releasing
//   Bomber's own exposure to its blast (altitude dependent; the atomic 10,000 m rule overrides it).

const CITY_BLOCK_PX = 10 * TILE_SIZE;   // one New York block = the island grid's street pitch (~10 tiles, layouts-nyc.js)
const BOMBER_ALT = {
    min: 2000, max: 16000, start: 5000, step: 1000,
    rate: 400,                // m/s climb / descent (2.5 s per 1,000 m)
    visionRef: 5000,          // the Bomber's unchanged V13 vision at this altitude
    minVision: 32,            // V13 (resource storage): ground vision kept at the maximum altitude (about one tile)
    zombieCeiling: 6000,      // above this, zombies cannot detect the Bomber
    atomicSafe: 10000,        // minimum altitude to survive its own atomic blast
    exposure: { from: 3500, span: 1500, max: 0.3 }   // own-blast exposure: 0 at >= 3,500 m, 30% of the blast at 2,000 m
};
const BOMBER_FACTORY_LOAD = 12;          // a newly built Bomber leaves the factory with the old 12-bomb load
const BOMB_PAYLOAD_ORDER = ['standard', 'napalm', 'carpet', 'mines', 'atomic'];   // V15: + Mine Layer
// cost per bomb (Scrap / Fuel), handling time per bomb (s) at the Airbase, release pattern & effects
const BOMB_PAYLOADS = {
    standard: { key: 'standard', name: 'Default Bombs', short: 'GP BOMBS', icon: 'pl_standard', sprite: 'bomb_body',
        cap: 45, perAttack: 3, spacing: 0.22, interval: 2, dmgMult: 1, splash: null, speed: 240, fx: 'bomb', ff: null,
        autoDefault: true, scrap: AMMO_DEFS.bombs.scrap, fuel: AMMO_DEFS.bombs.fuel, loadPer: 0.4, unloadPer: 0.15,
        pattern: '3 bombs per release (a short stick along the flight path), 2 s between volleys',
        effect: 'Unchanged 500 lb bomb: full Bomber damage per bomb, 80 px blast, V13 explosions & building damage.',
        limits: 'None. The Airbase service rearms it automatically (stored bombs first).' },
    napalm: { key: 'napalm', name: 'Napalm Bombs', short: 'NAPALM', icon: 'pl_napalm', sprite: 'bomb_napalm',
        cap: 12, perAttack: 1, spacing: 0, interval: 2, dmgMult: 0.8, splash: 90, speed: 220, fx: 'napalm', ff: 'napalm',
        autoDefault: true, scrap: 140, fuel: 90, loadPer: 2.5, unloadPer: 1,
        pattern: '1 bomb per release, 2 s between releases',
        effect: 'Incendiary blast (80% damage, 90 px) + a burning fuel spill for 60 s: ignites the infected, burns units & structures standing in it (heavy mutants take half).',
        limits: 'Friendly fire. Overlapping fires never stack.' },
    carpet: { key: 'carpet', name: 'Carpet Bombs', short: 'CARPET', icon: 'pl_carpet', sprite: 'bomb_carpet',
        cap: 140, perAttack: 20, spacing: 0.07, interval: 3, dmgMult: 0.5, splash: 60, speed: 260, fx: 'carpet', ff: 'carpet',
        autoDefault: false, altReq: 16000, scrap: 16, fuel: 8, loadPer: 0.2, unloadPer: 0.08, rect: { len: 420, wid: 150 },
        runName: 'CARPET RUN', rectName: 'CARPET BOMBING', unit: 'BOMBS', jitter: [26, 16], color: '#ffa657',
        pattern: '7 attacks of 20 bombs spread over a rectangle (hold R to rotate it)',
        effect: '50% of a Default Bomb per bomb, 60 px blasts — wide-area saturation.',
        limits: 'Only at 16,000 m. Friendly fire. Auto Drop OFF by default.' },
    // V15: Mine Layer — 20 anti-personnel mines per attack scattered over a rotatable rectangle (same aimed run as the
    // carpet strip, but at any altitude). They land, arm after MINES.arm s and explode under the infected (bomber-mines.js).
    mines: { key: 'mines', name: 'Mine Layer', short: 'MINES', icon: 'pl_mines', sprite: 'bomb_mine',
        cap: 100, perAttack: 20, spacing: 0.08, interval: 3, dmgMult: 0, splash: 0, speed: 210, fx: null, ff: null,
        autoDefault: false, scrap: 14, fuel: 4, loadPer: 0.25, unloadPer: 0.1, rect: { len: 320, wid: 160 },
        runName: 'MINE RUN', rectName: 'MINE LAYING', unit: 'MINES', scatter: 24, color: '#7ee787',
        pattern: '5 attacks of 20 mines scattered over a rectangle (hold R to rotate it)',
        effect: 'Each mine lands, arms after 2 s and explodes when one of the infected steps on it (160 damage, 46 px). Mines stay until triggered.',
        limits: 'Triggered only by the infected; the blast never hurts your own units. Auto Drop OFF by default. No mines on water.' },
    atomic: { key: 'atomic', name: 'Atomic Bomb', short: 'ATOMIC', icon: 'pl_atomic', sprite: 'bomb_atomic',
        cap: 1, perAttack: 1, spacing: 0, interval: 5, dmgMult: 1, splash: 5 * CITY_BLOCK_PX, speed: 150, fx: 'atomic', ff: 'atomic',
        // owner request (V15): an atomic bomb also needs ONE URANIUM CORE from HQ storage, on top of its 6,000 Scrap /
        // 3,000 Oil (owner follow-up: "keep its old price in addition to the required uranium core")
        autoDefault: false, confirm: true, scrap: 6000, fuel: 3000, core: 'uranium_core', loadPer: 90, unloadPer: 45,
        pattern: 'Single bomb — every release needs a confirmation',
        effect: 'Destroys everything within 5 city blocks (1,600 px): units, vehicles, structures — yours too. Leaves a 5-minute radiation zone that enhances the infected.',
        limits: 'Costs 6,000 Scrap / 3,000 Oil AND one URANIUM CORE from HQ storage per bomb (only two exist). The Bomber must be at 10,000 m or higher to survive its own blast. 1 per Bomber, 90 s to load.' }
};
const BOMBER_CMD = { up: 'E', down: 'C', auto: 'N', drop: 'B', target: 'T', payload: 'M' };

defineGameMethods({
    // ------------------------------------------------------------------ state --------------------------------
    isBomber(e) { return !!e && e.type === 'bomber' && e.category === 'vehicle'; },
    bomberPayload(b) { return BOMB_PAYLOADS[(b && b.payload) || 'standard'] || BOMB_PAYLOADS.standard; },

    // new Bomber (fresh = factory) or one restored from a save / an older save (keeps its bombs, never adds any)
    initBomber(b, fresh = false) {
        if (!b) return;
        if (!BOMB_PAYLOADS[b.payload]) b.payload = 'standard';
        const P = BOMB_PAYLOADS[b.payload];
        if (!b.ammo) b.ammo = {};
        if (!b.ammoMax) b.ammoMax = {};
        b.ammoType = 'bombs';
        b.ammoMax.bombs = P.cap;
        if (fresh) b.ammo.bombs = Math.min(P.cap, BOMBER_FACTORY_LOAD);
        b.ammo.bombs = Math.max(0, Math.min(P.cap, Math.floor(+b.ammo.bombs || 0)));
        if (typeof b.autoDrop !== 'boolean') b.autoDrop = P.autoDefault;
        const clampAlt = v => Math.max(BOMBER_ALT.min, Math.min(BOMBER_ALT.max, v));
        b.altM = typeof b.altM === 'number' && isFinite(b.altM) ? clampAlt(b.altM) : BOMBER_ALT.start;
        b.altTgt = typeof b.altTgt === 'number' && isFinite(b.altTgt) ? clampAlt(Math.round(b.altTgt / 1000) * 1000) : BOMBER_ALT.start;
        b.magSize = 0; b.mag = 0; b.reloading = 0;   // released in volleys, no magazine
        if (b.volley && !(Array.isArray(b.volley.pts) && b.volley.i < b.volley.pts.length)) b.volley = null;
        if (b.bombRun && !(typeof b.bombRun.x === 'number' && BOMB_PAYLOADS[b.bombRun.payload])) b.bombRun = null;
        if (b.state === 'bombrun' && !b.bombRun) b.state = 'idle';
        if (b.plJob && !(b.plJob.left > 0 && BOMB_PAYLOADS[b.plJob.type])) b.plJob = null;
    },

    // Airbase bomb storage (one per Airbase — never shared)
    airbaseBombStore(ab) {
        if (!ab) return {};
        if (!ab.bombStore || typeof ab.bombStore !== 'object') ab.bombStore = {};
        for (const k of BOMB_PAYLOAD_ORDER) ab.bombStore[k] = Math.max(0, Math.floor(+ab.bombStore[k] || 0));
        return ab.bombStore;
    },

    // ammunition limits: the default payload follows the AMMUNITION setting like before; the special payloads are
    // always counted (no free napalm / carpet / atomic bombs with ammunition limits switched off)
    bomberCountsAmmo(b) { return this.settings.ammo || (b && b.payload !== 'standard'); },
    bomberAmmo(b) {
        if (!this.bomberCountsAmmo(b)) return Infinity;
        return Math.max(0, Math.floor((b.ammo && b.ammo.bombs) || 0));
    },
    bomberSpendBomb(b) {
        if (!this.bomberCountsAmmo(b)) return true;
        if (!(b.ammo.bombs >= 1)) return false;
        b.ammo.bombs = Math.floor(b.ammo.bombs) - 1;
        return true;
    },
    bomberAirborne(b) { return !!b && !b._removed && b.isAir && !b.landed && b.state !== 'stored' && this.entities.includes(b); },

    // ------------------------------------------------------------------ altitude --------------------------------
    setBomberAltitude(bombers, delta) {
        let n = 0;
        for (const b of bombers) {
            const v = Math.max(BOMBER_ALT.min, Math.min(BOMBER_ALT.max, (b.altTgt || BOMBER_ALT.start) + delta));
            if (v !== b.altTgt) { b.altTgt = v; n++; }
        }
        sfx.playRadioAck(n ? 'confirm' : 'alert');
        const b0 = bombers[0];
        if (b0) this.showRadio(n ? `✈ ${bombers.length > 1 ? `${bombers.length} BOMBERS` : b0.name.toUpperCase()}: ${delta > 0 ? 'CLIMBING' : 'DESCENDING'} TO ${this.fmtAlt(b0.altTgt)}.`
            : `✈ ALTITUDE LIMIT — ${delta > 0 ? `MAXIMUM ${this.fmtAlt(BOMBER_ALT.max)}` : `MINIMUM ${this.fmtAlt(BOMBER_ALT.min)}`}.`);
        this.updateCommandGrid();
        this.updateSelectionUI();
    },

    fmtAlt(m) { return `${Math.round(m).toLocaleString('en-US')}m`; },

    updateBomberAltitude(b, dt) {
        if (typeof b.altM !== 'number') this.initBomber(b);
        const d = b.altTgt - b.altM;
        if (Math.abs(d) < 0.01) { b.altM = b.altTgt; return; }
        b.altM += Math.sign(d) * Math.min(Math.abs(d), BOMBER_ALT.rate * dt);
    },

    // V(A) = V × (16,000 − A) / 11,000 — 1.00 V at 5,000 m, ~0.55 V at 10,000 m, 0 at 16,000 m, ~1.27 V at 2,000 m
    bomberVisionFactor(b) {
        const A = typeof b.altM === 'number' ? b.altM : BOMBER_ALT.start;
        return Math.max(0, (BOMBER_ALT.max - A) / (BOMBER_ALT.max - BOMBER_ALT.visionRef));
    },
    // V13 (resource storage): the ground vision actually granted. Up to 5,000 m exactly V × bomberVisionFactor (unchanged);
    // above it the vision runs linearly from V at 5,000 m down to BOMBER_ALT.minVision (32 px ≈ one tile) at 16,000 m —
    // continuous at 5,000 m, never zero
    bomberVision(b) {
        const A = typeof b.altM === 'number' ? b.altM : BOMBER_ALT.start;
        const V = b.vision || 0;
        if (A <= BOMBER_ALT.visionRef) return V * this.bomberVisionFactor(b);
        const t = Math.max(0, Math.min(1, (BOMBER_ALT.max - A) / (BOMBER_ALT.max - BOMBER_ALT.visionRef)));
        return BOMBER_ALT.minVision + (Math.max(BOMBER_ALT.minVision, V) - BOMBER_ALT.minVision) * t;
    },
    bomberHiddenFromZombies(b) { return this.isBomber(b) && b.isAir && !b.landed && (b.altM || 0) > BOMBER_ALT.zombieCeiling; },

    // share of its own blast that reaches a Bomber flying through it (0 above 3,500 m)
    bomberExposure(alt) {
        const E = BOMBER_ALT.exposure;
        return Math.max(0, Math.min(1, (E.from - alt) / E.span)) * E.max;
    },

    // ------------------------------------------------------------------ release ---------------------------------
    // '' when the current payload can be released right now, otherwise the reason
    bomberReleaseBlock(b, opts = {}) {
        const P = this.bomberPayload(b);
        if (!this.bomberAirborne(b)) return 'NOT AIRBORNE';
        if (this.samAirBlock(b)) return 'SAM-DEFENDED AIRSPACE';   // V14 fix: no release over New Jersey
        if (this.bomberAmmo(b) <= 0) return `NO ${P.short} LOADED — REARM AT AN AIRBASE`;
        if (P.altReq && b.altM < P.altReq - 0.5) return `${P.short} NEEDS ${this.fmtAlt(P.altReq)} (NOW ${this.fmtAlt(b.altM)})`;
        if (!opts.ignoreTiming) {
            if (b.volley) return 'RELEASE IN PROGRESS';
            if (b.cooldown > 0) return `RELEASE INTERVAL ${b.cooldown.toFixed(1)}s`;
        }
        return '';
    },

    // combat-control tryFire hook (automatic engagement and attack orders)
    bomberTryFire(b, tx, ty) {
        const P = this.bomberPayload(b);
        const manual = !!this._bomberManual;
        if (b.bombRun) return false;                       // a confirmed mission has priority over everything automatic
        if (!manual && !b.autoDrop) return false;          // Auto Drop OFF: no automatic release
        if (P.confirm && !b.autoDrop) return false;        // atomic: only confirmed commands (or Auto Drop armed with a confirmation)
        if (this.bomberReleaseBlock(b)) return false;
        return this.startBomberVolley(b, tx, ty, { ang: b.angle || 0, manual });
    },

    // aim points of one attack around (tx, ty); `ang` = run direction
    bomberAttackPoints(b, P, tx, ty, ang, n) {
        const pts = [];
        const ca = Math.cos(ang), sa = Math.sin(ang);
        if (P.key === 'standard') {
            for (let i = 0; i < n; i++) {
                const k = i - (n - 1) / 2;
                pts.push({ x: tx + ca * k * 34 + (Math.random() - 0.5) * 10, y: ty + sa * k * 34 + (Math.random() - 0.5) * 10 });
            }
        } else if (P.scatter) {
            // V15 fix: mines tumble out in an irregular scatter over the whole rectangle — no rows or columns. Every mine
            // takes the most open of a few random spots, so the field has uneven gaps but no clumps closer than `scatter` px
            const L = P.rect.len, W = P.rect.wid, laid = [];
            for (let i = 0; i < n; i++) {
                let best = null, bestD = -1;
                for (let k = 0; k < 12; k++) {
                    const al = (Math.random() - 0.5) * L, ac = (Math.random() - 0.5) * W;
                    let d = 1e9;
                    for (const q of laid) d = Math.min(d, Math.hypot(q.al - al, q.ac - ac));
                    if (d > bestD) { bestD = d; best = { al, ac }; }
                    if (k >= 1 && bestD >= P.scatter) break;   // roomy enough: keep it random instead of evenly spread
                }
                laid.push(best);
            }
            for (const { al, ac } of laid) pts.push({ x: tx + ca * al - sa * ac, y: ty + sa * al + ca * ac, al });
        } else if (P.rect) {
            // 4 rows along the run x 5 columns across it, modest dispersion, released in flight order (carpet)
            const L = P.rect.len, W = P.rect.wid, J = P.jitter || [26, 16];
            for (let i = 0; i < n; i++) {
                const row = Math.floor(i / 5), col = i % 5;
                const al = -L / 2 + L * (row + 0.5) / 4 + (Math.random() - 0.5) * J[0];
                const ac = -W / 2 + W * (col + 0.5) / 5 + (Math.random() - 0.5) * J[1];
                pts.push({ x: tx + ca * al - sa * ac, y: ty + sa * al + ca * ac, al });
            }
        } else {
            pts.push({ x: tx, y: ty });
        }
        return pts;
    },

    // one attack: the volley's bombs are released by updateBomberVolley (spacing between bombs, ammo per bomb)
    startBomberVolley(b, tx, ty, opts = {}) {
        const P = this.bomberPayload(b);
        const n = Math.min(P.perAttack, this.bomberAmmo(b));
        if (!(n > 0)) return false;
        const ang = typeof opts.ang === 'number' ? opts.ang : (b.angle || 0);
        const pts = opts.pts || this.bomberAttackPoints(b, P, tx, ty, ang, n);
        b.volley = { pts, i: 0, t: 0, payload: P.key, spacing: P.spacing, manual: !!opts.manual };
        if (b.faction === 'player') this.statAdd('volleys', 1);   // V13: statistics
        b.cooldown = Math.max(b.cooldown || 0, P.interval + (pts.length - 1) * P.spacing);
        b.muzzleFlash = 0.06;
        this.updateBomberVolley(b, 0);
        return true;
    },

    updateBomberVolley(b, dt) {
        const v = b.volley;
        if (!v) return;
        v.t -= dt;
        while (v && v.t <= 0 && v.i < v.pts.length) {
            if (v.payload !== b.payload || !this.bomberAirborne(b) || this.samAirBlock(b)) { b.volley = null; return; }   // V14 fix: + SAM-defended airspace
            const pt = v.pts[v.i];
            if (!this.bomberSpendBomb(b)) { b.volley = null; this.onOutOfBombs(b); return; }   // never creates a bomb
            this.releaseBomb(b, pt.x, pt.y, v.i);
            v.i++;
            v.t += v.spacing > 0 ? v.spacing : 0;
            if (!(v.spacing > 0)) v.t = Math.max(v.t, 0);
        }
        if (v.i >= v.pts.length) b.volley = null;
    },

    onOutOfBombs(b) {
        if (!b._bombWarned && this.elapsedTime - (this.lastAmmoRadio || -99) > 5) {
            b._bombWarned = true; this.lastAmmoRadio = this.elapsedTime;
            this.showRadio(`⚠ ${b.name.toUpperCase()}: ${this.bomberPayload(b).short} EXPENDED — RETURN TO AN AIRBASE TO REARM (RIGHT-CLICK THE AIRBASE).`);
        }
    },

    // a single falling bomb: a real projectile from the bomb bay to its aim point (payload-specific body & blast)
    releaseBomb(b, x, y, idx = 0) {
        const P = this.bomberPayload(b);
        const dmg = Math.round(b.damage * P.dmgMult);
        const splash = P.splash || b.splash || 80;
        // the Bomber itself is the shooter (sounds, hive alert, faction); the payload's damage / blast replace its own
        this.fireProjectile(b, x, y, 'bomb', {
            origin: { x: b.x, y: b.y }, targetId: null, speed: P.speed, quiet: !!P.rect && idx % 4 !== 0,
            extra: { damage: dmg, splash, payload: P.key, fxKind: P.fx, ffw: P.ff, bomberId: b.id }
        });
        b._bombWarned = false;
        if (P.key === 'atomic') this.showRadio(`☢ ${b.name.toUpperCase()}: ATOMIC BOMB RELEASED — ${b.altM >= BOMBER_ALT.atomicSafe ? 'SAFE ALTITUDE, EGRESSING' : 'BELOW 10,000m — BRACE'}!`);
    },

    // ------------------------------------------------------------------ impacts --------------------------------
    // combat.js: called first by applyProjectileImpact for every bomb from a Bomber. Returns true when the impact was
    // fully handled here (atomic), false to let the ordinary heavy-explosive splash code run (it then uses fxKind / ffw).
    onPayloadImpact(p) {
        const b = p.bomberId !== undefined ? this.getEntityById(p.bomberId) : null;
        if (p.payload === 'atomic') {
            this.detonateAtomic(p.x, p.y, p.splash, p.bomberId);
            return true;
        }
        if (p.payload === 'mines') { this.plantMine(p.x, p.y); return true; }   // V15: a mine lands and arms (bomber-mines.js)
        // the releasing Bomber's exposure to its own blast (altitude dependent; never above 3,500 m)
        if (b && this.bomberAirborne(b)) {
            const d = Math.hypot(b.x - p.x, b.y - p.y);
            const ex = this.bomberExposure(b.altM || BOMBER_ALT.start);
            if (ex > 0 && d <= p.splash + b.radius) {
                const f = Math.max(0.4, 1 - d / (p.splash + b.radius + 10));
                const dmg = Math.round(p.damage * ex * f);
                if (dmg > 0) {
                    this.damageEntity(b, dmg, 'player');
                    if (!b._lowBlastWarned || this.elapsedTime - b._lowBlastWarned > 15) { b._lowBlastWarned = this.elapsedTime; this.showRadio(`⚠ ${b.name.toUpperCase()} HIT BY ITS OWN BLAST — CLIMB ABOVE 3,500m FOR SAFE BOMBING.`); }
                }
            }
        }
        if (p.payload === 'napalm') this.spawnNapalmZone(p.x, p.y);
        return false;
    },

    // ------------------------------------------------------------------ per-frame --------------------------------
    // updateFriendlyMobile → every frame for an airborne Bomber. Returns true when the mission flight took the frame.
    updateBomberSystems(b, dt) {
        this.updateBomberAltitude(b, dt);
        if (b.volley) this.updateBomberVolley(b, dt);
        if (b.state === 'bombrun') { this.updateBomberRun(b, dt); return true; }
        if (b.bombRun) b.bombRun = null;
        return false;
    },

    // ------------------------------------------------------------------ manual commands ------------------------
    selectedBombers() {
        return (this.selectedIds.size ? this.nonZombieEntities() : []).filter(e => this.selectedIds.has(e.id) && e.faction === 'player' && this.isBomber(e) && this.bomberAirborne(e));
    },

    toggleBomberAutoDrop(bombers, confirmed = false) {
        if (!bombers.length) return;
        const on = !bombers.every(b => b.autoDrop);
        if (on && !confirmed && bombers.some(b => this.bomberPayload(b).confirm)) {
            const ids = bombers.map(b => b.id);
            this.showConfirmDialog({
                title: 'ARM AUTOMATIC ATOMIC RELEASE?',
                lines: ['With Auto Drop ON, a Bomber carrying the Atomic Bomb releases it on the first valid target it engages — without asking again.',
                    'The blast destroys everything within 5 city blocks, including your own units and structures, and leaves a 5-minute radiation zone.',
                    'Below 10,000m the Bomber is destroyed by its own blast.'],
                buttons: [
                    { label: 'ARM AUTO DROP', cls: 'danger', action: () => this.toggleBomberAutoDrop(ids.map(id => this.getEntityById(id)).filter(Boolean), true) },
                    { label: 'CANCEL', cancel: true, action: () => {} }
                ]
            });
            return;
        }
        bombers.forEach(b => { b.autoDrop = on; });
        sfx.playRadioAck('select');
        this.showRadio(on ? `💣 AUTO DROP ON — ${bombers.length} BOMBER(S) WILL ATTACK VALID TARGETS THEY PASS OVER.` : `🛑 AUTO DROP OFF — ${bombers.length} BOMBER(S) RELEASE ONLY ON YOUR COMMAND.`);
        this.updateCommandGrid();
        this.updateSelectionUI();
    },

    // DROP BOMB: one complete attack right below the aircraft (a carpet attack needs its rectangle → targeting)
    commandDropBomb(bombers, confirmed = false) {
        if (!bombers.length) return;
        if (bombers.some(b => this.bomberPayload(b).rect)) { this.startBomberTargeting(bombers.filter(b => this.bomberPayload(b).rect)); return; }   // V15: carpet & mines
        if (!confirmed && bombers.some(b => this.bomberPayload(b).confirm)) {
            const ids = bombers.map(b => b.id);
            this.showAtomicConfirm(bombers, () => this.commandDropBomb(ids.map(id => this.getEntityById(id)).filter(Boolean), true));
            return;
        }
        let n = 0; const why = [];
        for (const b of bombers) {
            const block = this.bomberReleaseBlock(b);
            if (block) { why.push(block); continue; }
            const lead = 60, a = b.angle || 0;
            if (this.startBomberVolley(b, b.x + Math.cos(a) * lead, b.y + Math.sin(a) * lead, { ang: a, manual: true })) n++;
        }
        sfx.playRadioAck(n ? 'confirm' : 'alert');
        this.showRadio(n ? `💣 ${n} BOMBER(S): BOMBS AWAY.` : `💣 CANNOT RELEASE — ${why[0] || 'NO VALID BOMBER'}.`);
        this.updateCommandGrid();
    },

    // TARGET LOCATION: point targeting (carpet: the rotatable rectangle)
    startBomberTargeting(bombers) {
        if (!bombers.length) return;
        // V15: every rectangle payload (carpet, mines) uses the rotatable rectangle; one payload type per rectangle
        const rb = bombers.find(b => this.bomberPayload(b).rect);
        const RP = rb ? this.bomberPayload(rb) : null;
        const carpet = !!RP;
        const mode = carpet ? 'bomb_carpet' : 'bomb_loc';
        if (this.targetingMode === mode) { this.targetingMode = null; this._bombUnitIds = null; this._carpetAngle = null; this.updateCommandGrid(); return; }
        const list = carpet ? bombers.filter(b => this.bomberPayload(b).key === RP.key) : bombers;
        if (carpet && RP.altReq) {
            const low = list.filter(b => b.altM < RP.altReq - 0.5);
            if (low.length === list.length) { sfx.playRadioAck('alert'); this.showRadio(`✈ ${RP.rectName} ONLY AT ${this.fmtAlt(RP.altReq)} — RAISE ALTITUDE [${BOMBER_CMD.up}] FIRST (NOW ${this.fmtAlt(list[0].altM)}).`); return; }
        }
        this.targetingMode = mode;
        this._bombUnitIds = list.map(b => b.id);
        this._carpetAngle = null;
        sfx.playRadioAck('select');
        this.showRadio(carpet ? `▭ ${RP.rectName}: PLACE THE TARGET RECTANGLE · HOLD R + MOUSE TO ROTATE · CLICK TO CONFIRM · Q TO CANCEL.`
            : '🎯 TARGET LOCATION: CLICK THE POINT TO BOMB · Q TO CANCEL.');
        this.updateCommandGrid();
    },

    bombTargetingUnits() { return (this._bombUnitIds || []).map(id => this.getEntityById(id)).filter(b => b && this.bomberAirborne(b)); },

    // the run direction of a carpet rectangle: the held-R angle, otherwise from the (first) Bomber toward the point
    carpetHeading(x, y) {
        if (typeof this._carpetAngle === 'number') return this._carpetAngle;
        const b = this.bombTargetingUnits()[0];
        return b ? Math.atan2(y - b.y, x - b.x) : 0;
    },

    // click while bomb targeting is active
    confirmBomberTarget(wx, wy, queue, confirmed = false) {
        const bombers = this.bombTargetingUnits();
        if (!bombers.length) { this.targetingMode = null; this._bombUnitIds = null; return true; }
        const carpet = this.targetingMode === 'bomb_carpet';
        const ang = carpet ? this.carpetHeading(wx, wy) : null;
        if (!this.worldPointValid(wx, wy)) { sfx.playRadioAck('alert'); this.showRadio('🎯 OUTSIDE THE OPERATIONAL AREA.'); return false; }
        if (!confirmed && bombers.some(b => this.bomberPayload(b).confirm)) {
            const mode = this.targetingMode, ids = this._bombUnitIds.slice(), ca = this._carpetAngle;
            this.showAtomicConfirm(bombers, () => { this.targetingMode = mode; this._bombUnitIds = ids; this._carpetAngle = ca; this.confirmBomberTarget(wx, wy, queue, true); }, { x: wx, y: wy });
            return false;
        }
        const n = this.issueOrders(bombers, b => ({ kind: 'bombloc', x: wx, y: wy, ang, payload: this.bomberPayload(b).key, confirmed: true }), queue);
        const RP = this.bomberPayload(bombers[0]);   // V15: carpet or mines
        this.pings.push({ x: wx, y: wy, color: carpet ? (RP.color || '#ffa657') : '#ff7b72', life: 0.8, maxLife: 0.8 });
        sfx.playRadioAck(n ? 'confirm' : 'alert');
        this.showRadio(n ? `🎯 ${n} BOMBER(S) ${queue ? 'QUEUED A' : 'ON A'} ${carpet ? (RP.rect ? RP.runName : 'CARPET BOMBING RUN') : 'BOMBING RUN'} TO ${this.formatGrid(wx, wy)}.` : '🎯 NO BOMBER COULD TAKE THE MISSION.');
        this.targetingMode = null; this._bombUnitIds = null; this._carpetAngle = null;
        if (this.rot) this.rot.held = false;
        this.updateCommandGrid();
        this.updateSelectionUI();
        return true;
    },

    showAtomicConfirm(bombers, onConfirm, at = null) {
        const low = bombers.filter(b => b.altM < BOMBER_ALT.atomicSafe);
        const lines = [
            'MASSIVE DESTRUCTION: every unit, vehicle and structure within 5 city blocks (1,600 px) of the impact is destroyed — city buildings collapse.',
            'FRIENDLY FIRE: your own troops, vehicles and buildings in the blast are NOT spared.',
            `SAFE ALTITUDE: the Bomber must be at ${this.fmtAlt(BOMBER_ALT.atomicSafe)} or higher to survive its own blast.`,
            'RADIATION: the area stays irradiated for 5 minutes — infected inside it are temporarily enhanced.',
            'LIMITED AMMUNITION: one Atomic Bomb per Bomber; a replacement must be bought and loaded at an Airbase (90 s).'
        ];
        if (low.length) lines.unshift('⚠ WARNING: Atomic release below 10,000m may destroy the Bomber.', `CURRENT ALTITUDE: ${this.fmtAlt(low[0].altM)} — RAISE ALTITUDE [${BOMBER_CMD.up}] BEFORE RELEASE.`);
        if (at) lines.push(`TARGET: ${this.formatGrid(at.x, at.y)}`);
        this.showConfirmDialog({ title: 'CONFIRM ATOMIC STRIKE?', danger: true, lines,
            buttons: [{ label: 'CONFIRM STRIKE', cls: 'danger', action: onConfirm }, { label: 'CANCEL', cancel: true, action: () => { this.showRadio('☢ ATOMIC STRIKE CANCELLED.'); } }] });
    },

    // order kind 'bombloc' (command-queue.js applyOrder)
    applyBombOrder(u, o) {
        if (!this.isBomber(u) || !this.bomberAirborne(u) || !BOMB_PAYLOADS[o.payload] || o.payload !== u.payload) return false;
        if (BOMB_PAYLOADS[o.payload].confirm && !o.confirmed) return false;
        if (this.bomberAmmo(u) <= 0) { this.onOutOfBombs(u); return false; }
        u.state = 'bombrun'; u.targetId = null; u.targetPos = null;
        u.orbit = null; u.run = null;
        u.bombRun = { x: o.x, y: o.y, ang: typeof o.ang === 'number' ? o.ang : null, payload: o.payload, phase: 'approach', t: 0, rel: 0 };
        return true;
    },

    endBomberRun(b, msg) {
        const r = b.bombRun;
        b.bombRun = null;
        if (b.state === 'bombrun') { b.state = 'idle'; b.orbit = r ? { x: r.x, y: r.y } : { x: b.x, y: b.y }; }
        if (msg) this.showRadio(msg);
        if (this.selectedIds.has(b.id)) { this.updateCommandGrid(); this.updateSelectionUI(); }
    },

    // mission flight: point missions fly straight at the target and release over it; carpet missions line up on the
    // rectangle's axis (lead-in point), wait in a holding pattern there until 16,000 m, then release progressively
    updateBomberRun(b, dt) {
        const r = b.bombRun;
        const prof = this.getMoveProfile(b) || DEFAULT_VEHICLE_PROFILE;
        b._movedAt = this.elapsedTime;
        if (!r) { b.state = 'idle'; return; }
        r.t += dt;
        const P = BOMB_PAYLOADS[r.payload];
        if (r.payload !== b.payload) { this.endBomberRun(b, `${b.name.toUpperCase()}: PAYLOAD CHANGED — MISSION CANCELLED.`); return; }
        if (P.rect) { this.updateCarpetRun(b, r, P, prof, dt); return; }   // V15: carpet & mines fly the same aimed run
        const d = Math.hypot(r.x - b.x, r.y - b.y);
        if (r.phase === 'hold') {
            // circling the target until the release interval allows another attack
            this.steerPlane(b, prof, r.x, r.y, dt, 'orbit');
            if (!b.volley && !(b.cooldown > 0)) r.phase = 'approach';
            return;
        }
        this.steerPlane(b, prof, r.x, r.y, dt, 'direct');
        const fx = Math.cos(b.angle), fy = Math.sin(b.angle);
        const passed = (r.x - b.x) * fx + (r.y - b.y) * fy < 0;
        if (d <= 48 || (passed && d < 120)) {
            const block = this.bomberReleaseBlock(b);
            if (!block) {
                this.startBomberVolley(b, r.x, r.y, { ang: b.angle, manual: true });
                this.endBomberRun(b, null);
                return;
            }
            if (b.volley || b.cooldown > 0) { r.phase = 'hold'; return; }
            this.endBomberRun(b, `🎯 ${b.name.toUpperCase()}: MISSION ABORTED — ${block}.`);
        }
    },

    updateCarpetRun(b, r, P, prof, dt) {
        const ang = typeof r.ang === 'number' ? r.ang : (r.ang = Math.atan2(r.y - b.y, r.x - b.x));
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const half = P.rect.len / 2;
        // racetrack: fly to a lead-in point well behind the rectangle ('approach' / 'climb'), turn onto the axis toward
        // the target ('line'); once the heading matches, the run starts. Not ready yet (altitude / release interval) →
        // back out to the lead-in point and come round again — never a release below 16,000 m.
        const leadD = half + Math.max(420, this.planeOrbitRadius(b, prof) * 2.4);
        const lx = r.x - ca * leadD, ly = r.y - sa * leadD;
        const lowAlt = !!P.altReq && b.altM < P.altReq - 0.5;   // V15: the Mine Layer has no altitude requirement
        const RN = P.runName || 'CARPET RUN';
        if (lowAlt && b.altTgt < P.altReq) { this.endBomberRun(b, `▭ ${b.name.toUpperCase()}: ${RN} ABORTED — ALTITUDE BELOW ${this.fmtAlt(P.altReq)}.`); return; }
        const ready = !lowAlt && !b.volley && !(b.cooldown > 0);
        if (r.phase === 'approach' || r.phase === 'climb') {
            r.phase = lowAlt ? 'climb' : 'approach';
            this.steerPlane(b, prof, lx, ly, dt, 'direct');
            // passing the lead-in point while already pointing roughly at the target: turn in
            if (Math.hypot(lx - b.x, ly - b.y) < 170 && this.angleDiff(b.angle, ang) < 1.3) r.phase = 'line';
            if (r.t > 300) this.endBomberRun(b, `▭ ${b.name.toUpperCase()}: ${RN} ABORTED — COULD NOT LINE UP.`);
            return;
        }
        if (r.phase === 'line') {
            this.steerPlane(b, prof, r.x, r.y, dt, 'direct');
            const s0 = (b.x - r.x) * ca + (b.y - r.y) * sa;   // still before the rectangle?
            if (!ready) { r.phase = lowAlt ? 'climb' : 'approach'; return; }
            if (this.angleDiff(b.angle, ang) < 0.3 && s0 < -half + 40) { r.phase = 'run'; r.pts = null; }
            else {
                if (s0 > -half + 40) r.phase = 'approach';   // overshot without lining up: go round again
                if (r.t > 300) this.endBomberRun(b, `▭ ${b.name.toUpperCase()}: ${RN} ABORTED — COULD NOT LINE UP.`);
                return;
            }
        }
        // the run: straight along the axis, each bomb released as the aircraft reaches its row
        const ex = r.x + ca * (half + 400), ey = r.y + sa * (half + 400);
        this.steerPlane(b, prof, ex, ey, dt, 'direct');
        if (!r.pts) {
            const block = this.bomberReleaseBlock(b, { ignoreTiming: true });
            if (block) { this.endBomberRun(b, `▭ ${b.name.toUpperCase()}: ${RN} ABORTED — ${block}.`); return; }
            const n = Math.min(P.perAttack, this.bomberAmmo(b));
            r.pts = this.bomberAttackPoints(b, P, r.x, r.y, ang, n);
            r.pts.sort((p1, p2) => p1.al - p2.al);
            r.rel = 0;
        }
        if (P.altReq && b.altM < P.altReq - 0.5) { this.endBomberRun(b, `▭ ${b.name.toUpperCase()}: ${RN} STOPPED — DESCENDED BELOW ${this.fmtAlt(P.altReq)} (${r.pts.length - r.rel} ${P.unit || 'BOMBS'} KEPT).`); return; }
        const s = (b.x - r.x) * ca + (b.y - r.y) * sa;   // the aircraft's position along the axis
        while (r.rel < r.pts.length && (s >= r.pts[r.rel].al - 30 || s > half + 20)) {
            if (!this.bomberSpendBomb(b)) { this.onOutOfBombs(b); r.rel = r.pts.length; break; }
            const pt = r.pts[r.rel];
            this.releaseBomb(b, pt.x, pt.y, r.rel);
            r.rel++;
        }
        if (r.rel >= r.pts.length) {
            b.cooldown = Math.max(b.cooldown || 0, P.interval);
            this.endBomberRun(b, `▭ ${b.name.toUpperCase()}: ${P.key === 'mines' ? 'MINEFIELD LAID' : 'CARPET ATTACK COMPLETE'} — ${Math.floor(this.bomberAmmo(b) / P.perAttack)} ATTACK(S) LEFT.`);
        }
    },

    // ------------------------------------------------------------------ Airbase payload management -------------
    // the Airbase a stored Bomber sits in (and its runway index)
    bomberBase(b) {
        for (const ab of this.entities) {
            if (ab.type !== 'airbase' || ab.category !== 'building' || !ab.storedPlanes) continue;
            const i = ab.storedPlanes.indexOf(b);
            if (i !== -1) return { ab, i };
        }
        return null;
    },

    payloadJobBusy(b) { return !!(b && b.plJob && b.plJob.left > 0); },

    // switch payload: the loaded bombs go back into this Airbase's storage one by one, then the new type is fitted
    bomberEquipPayload(ab, b, key) {
        const P = BOMB_PAYLOADS[key];
        if (!P || !ab || !b || !ab.storedPlanes.includes(b) || this.payloadJobBusy(b) || ab.underConstruction) return false;
        if (key === b.payload) return false;
        const loaded = Math.max(0, Math.floor(b.ammo.bombs || 0));
        b.plJob = { kind: 'unload', type: b.payload, next: key, left: loaded, per: this.bomberPayload(b).unloadPer, t: 0, total: loaded };
        if (loaded === 0) this.finishPayloadSwitch(ab, b);
        sfx.playRadioAck('confirm');
        this.showRadio(`🛠 ${b.name.toUpperCase()}: ${loaded ? `UNLOADING ${loaded} ${this.bomberPayload(b).short} TO STORAGE, THEN ` : ''}FITTING ${P.short}.`);
        if (b.plJob && this.cheatOn('instantProduction')) this.updateBomberPayloadJobs(ab, 0);   // cheat: done on the click
        this.refreshPayloadModal(true);
        return true;
    },

    finishPayloadSwitch(ab, b) {
        const next = b.plJob && b.plJob.next;
        b.plJob = null;
        if (!BOMB_PAYLOADS[next]) return;
        b.payload = next;
        b.ammoMax.bombs = BOMB_PAYLOADS[next].cap;
        b.ammo.bombs = 0;
        b.autoDrop = BOMB_PAYLOADS[next].autoDefault;   // each payload brings its own default (changeable afterwards)
        b.volley = null;
        this.showRadio(`🛠 ${b.name.toUpperCase()}: ${BOMB_PAYLOADS[next].short} RACKS FITTED — LOAD BOMBS FROM THE PAYLOAD MANAGER. AUTO DROP ${b.autoDrop ? 'ON' : 'OFF'}.`);
    },

    // what loading the current payload to capacity would take: from storage, to buy, cost (optionally stored only)
    payloadLoadPlan(ab, b, storedOnly = false) {
        const P = this.bomberPayload(b);
        const store = this.airbaseBombStore(ab);
        const room = Math.max(0, P.cap - Math.floor(b.ammo.bombs || 0));
        const fromStore = Math.min(room, store[P.key] || 0);
        const buy = storedOnly ? 0 : room - fromStore;
        return this.payloadPlanPrice({ P, room, fromStore, buy }, ab);
    },
    // the price of `plan.buy` bombs: Scrap / Oil from the Airbase's storage network (V13); an atomic bomb also takes
    // one Uranium Core from HQ storage (owner request, V15)
    payloadPlanPrice(plan, ab) {
        const P = plan.P, buy = plan.buy;
        plan.scrap = buy * P.scrap; plan.fuel = buy * P.fuel;
        plan.cores = P.core ? buy : 0;
        plan.coresHave = P.core ? this.uraniumCoresInHq().length : 0;
        plan.afford = this.canAffordAt(ab, plan.scrap, plan.fuel) && plan.coresHave >= plan.cores;
        return plan;
    },

    bomberStartLoad(ab, b, storedOnly = false) {
        if (!ab || !b || !ab.storedPlanes.includes(b) || this.payloadJobBusy(b) || ab.underConstruction) return false;
        let plan = this.payloadLoadPlan(ab, b, storedOnly);
        if (plan.room <= 0) { this.showRadio(`🛠 ${b.name.toUpperCase()}: ${plan.P.short} ALREADY AT CAPACITY.`); return false; }
        // carpet bombs / mines are racked in sticks of 20 (one attack)
        if (plan.P.rect) {
            const want = Math.floor(plan.room / plan.P.perAttack) * plan.P.perAttack || plan.room;
            const fromStore = Math.min(want, plan.fromStore), buy = storedOnly ? 0 : want - fromStore;
            plan = this.payloadPlanPrice(Object.assign(plan, { fromStore, buy }), ab);
        }
        if (plan.fromStore + plan.buy <= 0) { sfx.playRadioAck('alert'); this.showRadio(`🛠 NO ${plan.P.short} IN THIS AIRBASE'S STORAGE.`); return false; }
        if (plan.coresHave < plan.cores) { sfx.playRadioAck('alert'); this.showRadio(`☢ AN ATOMIC BOMB NEEDS A URANIUM CORE IN HQ STORAGE — ${plan.coresHave} STORED. FIND ONE (NORTH OF THE CITY / NEAR THE NEW JERSEY LABORATORY) AND STORE IT AT THE COMMAND CENTER.`); return false; }
        if (!plan.afford) { sfx.playRadioAck('alert'); this.showRadio(this.payBlockAt(ab, plan.scrap, plan.fuel) === 'nostorage' ? this.payBlockText('nostorage', 'THE AIRBASE') : `🛠 NOT ENOUGH RESOURCES IN THE AIRBASE'S STORAGE NETWORK — ${plan.buy} ${plan.P.short} COST ${plan.scrap} SCRAP & ${plan.fuel} FUEL.`); return false; }
        // pay for the purchased bombs and take the stored ones out of storage NOW: from here on they are in the job
        if (!this.spendAt(ab, plan.scrap, plan.fuel)) return false;
        for (let i = 0; i < plan.cores; i++) this.takeUraniumCore();   // owner request (V15): one Uranium Core per atomic bomb bought
        this.airbaseBombStore(ab)[plan.P.key] -= plan.fromStore;
        const n = plan.fromStore + plan.buy;
        b.plJob = { kind: 'load', type: plan.P.key, left: n, per: plan.P.loadPer, t: 0, total: n, bought: plan.buy, stored: plan.fromStore };
        sfx.playRadioAck('build');
        this.showRadio(`🛠 ${b.name.toUpperCase()}: LOADING ${n} ${plan.P.short} (${plan.fromStore} FROM STORAGE${plan.buy ? `, ${plan.buy} ${plan.cores ? `PURCHASED FOR ${plan.scrap} SCRAP / ${plan.fuel} FUEL + ${plan.cores} URANIUM CORE${plan.cores > 1 ? 'S' : ''} FROM HQ STORAGE` : `PURCHASED FOR ${plan.scrap} SCRAP / ${plan.fuel} FUEL`}` : ''}) — ~${Math.ceil(n * plan.P.loadPer)}s.`);
        if (this.cheatOn('instantProduction')) this.updateBomberPayloadJobs(ab, 0);   // cheat: done on the click
        this.refreshPayloadModal(true);
        this.updateCommandGrid();
        return true;
    },

    // interrupting a job: a load's remaining (paid / taken) bombs return to storage; an unload simply stops
    bomberCancelJob(ab, b, quiet = false) {
        const j = b && b.plJob;
        if (!j) return false;
        if (j.kind === 'load' && j.left > 0 && ab) this.airbaseBombStore(ab)[j.type] += j.left;
        const left = j.left;
        b.plJob = null;
        if (!quiet) this.showRadio(`🛠 ${b.name.toUpperCase()}: SERVICING STOPPED${j.kind === 'load' && left ? ` — ${left} ${BOMB_PAYLOADS[j.type].short} MOVED TO STORAGE` : ''}.`);
        this.refreshPayloadModal(true);
        return true;
    },

    // airbase update: payload jobs of the stored Bombers advance with game time, one bomb per handling interval
    updateBomberPayloadJobs(ab, dt) {
        if (!ab.storedPlanes || !ab.storedPlanes.length) return;
        const instant = this.cheatOn('instantProduction');   // owner checklist (cheat menu): payloads load / unload at once
        for (const b of ab.storedPlanes) {
            const j = b.plJob;
            if (!j) continue;
            j.t = instant ? j.per * j.left + j.t + 1 : j.t + dt;
            let changed = false;
            while (j.left > 0 && j.t >= j.per) {
                j.t -= j.per;
                j.left--;
                changed = true;
                if (j.kind === 'load') {
                    if (j.type !== b.payload) { this.airbaseBombStore(ab)[j.type] += 1; continue; }
                    b.ammo.bombs = Math.min(b.ammoMax.bombs, Math.floor(b.ammo.bombs || 0) + 1);
                } else if (b.ammo.bombs >= 1) {
                    b.ammo.bombs = Math.floor(b.ammo.bombs) - 1;
                    this.airbaseBombStore(ab)[j.type] += 1;
                }
            }
            if (j.left <= 0) {
                if (j.kind === 'unload') this.finishPayloadSwitch(ab, b);
                else { b.plJob = null; this.showRadio(`🛠 ${b.name.toUpperCase()}: ${BOMB_PAYLOADS[j.type].short} LOADED (${Math.floor(b.ammo.bombs)}/${b.ammoMax.bombs}).`); }
                changed = true;
            }
            if (changed) this.refreshPayloadModal(false);
        }
    },

    // the automatic Airbase service rearms only the DEFAULT payload, and takes stored bombs before buying any
    airbaseServicesBombs(a) { return this.isBomber(a) && a.payload === 'standard' && !this.payloadJobBusy(a); },

    // ------------------------------------------------------------------ payload manager screen ----------------
    openPayloadManager(abId, bomberId) {
        const ab = this.getEntityById(abId);
        const b = ab && ab.storedPlanes ? ab.storedPlanes.find(p => p.id === bomberId) : null;
        if (!ab || !b) return;
        this.payloadOpen = { abId, bomberId };
        this._plSig = null;
        const m = document.getElementById('payload-modal');
        if (m) m.style.display = 'flex';
        this.refreshPayloadModal(true);
        sfx.playRadioAck('select');
    },

    closePayloadManager() {
        if (!this.payloadOpen) return;
        this.payloadOpen = null;
        const m = document.getElementById('payload-modal');
        if (m) m.style.display = 'none';
    },

    bindPayloadModal() {
        if (this._plBound) return;
        const m = document.getElementById('payload-modal');
        if (!m) return;
        this._plBound = true;
        m.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-pl-act]');
            if (!btn) { if (e.target === m) this.closePayloadManager(); return; }
            if (btn.disabled) return;
            const o = this.payloadOpen;
            const ab = o && this.getEntityById(o.abId);
            const b = ab && ab.storedPlanes ? ab.storedPlanes.find(p => p.id === o.bomberId) : null;
            const act = btn.dataset.plAct;
            if (act === 'close') { this.closePayloadManager(); return; }
            if (!ab || !b) { this.closePayloadManager(); return; }
            if (act === 'equip') this.bomberEquipPayload(ab, b, btn.dataset.key);
            else if (act === 'load') this.bomberStartLoad(ab, b, false);
            else if (act === 'loadstored') this.bomberStartLoad(ab, b, true);
            else if (act === 'cancel') this.bomberCancelJob(ab, b);
            this.refreshPayloadModal(true);
            this.updateCommandGrid();
        });
    },

    // signature-gated rebuild (only while open)
    refreshPayloadModal(force) {
        const o = this.payloadOpen;
        if (!o) return;
        const ab = this.getEntityById(o.abId);
        const b = ab && ab.storedPlanes ? ab.storedPlanes.find(p => p.id === o.bomberId) : null;
        if (!ab || !b) { this.closePayloadManager(); return; }
        const store = this.airbaseBombStore(ab);
        const j = b.plJob;
        const sig = [b.payload, Math.floor(b.ammo.bombs), j ? `${j.kind}${j.left}:${Math.ceil(j.left * j.per - j.t)}` : '', BOMB_PAYLOAD_ORDER.map(k => store[k]).join(','), this.resStr(this.resAvailAt(ab))].join('|');
        if (!force && sig === this._plSig) return;
        this._plSig = sig;
        const body = document.getElementById('pl-body');
        if (!body) return;
        const P = this.bomberPayload(b);
        const runway = ab.storedPlanes.indexOf(b) + 1;
        const el = (tag, cls, txt) => { const d = document.createElement(tag); if (cls) d.className = cls; if (txt !== undefined) d.textContent = txt; return d; };
        body.innerHTML = '';
        const head = el('div', 'pl-head');
        head.appendChild(el('div', 'pl-title', `${b.name.toUpperCase()} — RUNWAY BAY ${runway}`));
        const cur = el('div', 'pl-cur');
        cur.appendChild(el('span', 'pl-chip', `CURRENT PAYLOAD: ${P.name.toUpperCase()}`));
        cur.appendChild(el('span', 'pl-chip', `LOADED ${Math.floor(b.ammo.bombs)}/${P.cap}`));
        cur.appendChild(el('span', 'pl-chip', `AUTO DROP ${b.autoDrop ? 'ON' : 'OFF'}`));
        cur.appendChild(el('span', 'pl-chip', `AIRBASE NETWORK ${this.resStr(this.resAvailAt(ab))}`));
        head.appendChild(cur);
        if (j) {
            const tot = Math.max(1, j.total), done = tot - j.left + Math.min(1, j.t / j.per);
            const pr = el('div', 'pl-job');
            pr.appendChild(el('span', '', j.kind === 'load' ? `LOADING ${BOMB_PAYLOADS[j.type].short}: ${tot - j.left}/${tot} · ${Math.ceil(j.left * j.per - j.t)}s LEFT`
                : `UNLOADING ${BOMB_PAYLOADS[j.type].short} TO STORAGE: ${tot - j.left}/${tot} · ${Math.ceil(j.left * j.per - j.t)}s LEFT, THEN ${BOMB_PAYLOADS[j.next].short} RACKS`));
            const bar = el('div', 'pl-bar'); const fill = el('div', 'pl-fill'); fill.style.width = `${Math.round(done / tot * 100)}%`; bar.appendChild(fill); pr.appendChild(bar);
            const cb = el('button', 'tactical-btn', j.kind === 'load' ? 'STOP LOADING (REST GOES TO STORAGE)' : 'STOP UNLOADING'); cb.dataset.plAct = 'cancel'; pr.appendChild(cb);
            head.appendChild(pr);
        }
        body.appendChild(head);
        const tbl = el('div', 'pl-table');
        for (const k of BOMB_PAYLOAD_ORDER) {
            const Q = BOMB_PAYLOADS[k], isCur = k === b.payload;
            const row = el('div', 'pl-row' + (isCur ? ' current' : ''));
            const ic = el('div', 'pl-icon'); ic.innerHTML = uiIconHTML(Q.icon); row.appendChild(ic);
            const info = el('div', 'pl-info');
            info.appendChild(el('div', 'pl-name', `${Q.name.toUpperCase()}${isCur ? ' (EQUIPPED)' : ''}`));
            info.appendChild(el('div', 'pl-line', `CAPACITY ${Q.cap} · ${Q.pattern}`));
            info.appendChild(el('div', 'pl-line', `EFFECT: ${Q.effect}`));
            info.appendChild(el('div', 'pl-line warn', `RESTRICTIONS: ${Q.limits}`));
            row.appendChild(info);
            const st = el('div', 'pl-stock');
            st.appendChild(el('div', 'pl-stored', `STORED HERE: ${store[k]}`));
            st.appendChild(el('div', 'pl-price', Q.core ? `BUY: ${Q.scrap} SCRAP + ${Q.fuel} FUEL + 1 URANIUM CORE / BOMB (${this.uraniumCoresInHq().length} IN HQ)` : `BUY: ${Q.scrap} SCRAP + ${Q.fuel} FUEL / BOMB`));
            st.appendChild(el('div', 'pl-price', `LOAD TIME ${Q.loadPer}s / BOMB`));
            row.appendChild(st);
            const acts = el('div', 'pl-acts');
            if (isCur) {
                const plan = this.payloadLoadPlan(ab, b, false);
                const lb = el('button', 'deploy-btn', plan.room <= 0 ? 'FULL' : `LOAD TO ${Q.cap}: ${plan.fromStore} STORED + ${plan.buy} BOUGHT (${plan.scrap} S / ${plan.fuel} F${plan.cores ? ` + ${plan.cores} URANIUM CORE${plan.cores > 1 ? 'S' : ''}` : ''})`);
                lb.dataset.plAct = 'load'; lb.disabled = !!j || plan.room <= 0 || !plan.afford || ab.underConstruction;
                if (!plan.afford && plan.room > 0) lb.title = plan.coresHave < plan.cores ? 'An atomic bomb needs a Uranium Core in HQ storage' : 'Not enough Scrap / Fuel for the bombs that must be purchased';
                acts.appendChild(lb);
                const sb = el('button', 'tactical-btn', `LOAD STORED ONLY (${plan.fromStore}, FREE)`);
                sb.dataset.plAct = 'loadstored'; sb.disabled = !!j || plan.fromStore <= 0;
                acts.appendChild(sb);
            } else {
                const eb = el('button', 'tactical-btn', `EQUIP${Math.floor(b.ammo.bombs) ? ` (UNLOADS ${Math.floor(b.ammo.bombs)} ${P.short} TO STORAGE)` : ''}`);
                eb.dataset.plAct = 'equip'; eb.dataset.key = k; eb.disabled = !!j;
                acts.appendChild(eb);
            }
            row.appendChild(acts);
            tbl.appendChild(row);
        }
        body.appendChild(tbl);
        body.appendChild(el('div', 'pl-note', 'Bombs are only loaded here, while the Bomber is parked at this Airbase. Unloaded bombs stay in THIS Airbase\'s storage (no refund, never lost) and are reused before anything is bought. Purchased bombs are paid when loading starts. Fuel and hull repairs continue automatically.'));
    },

    // ------------------------------------------------------------------ command grid ---------------------------
    // airborne Bombers in the selection: RAISE / LOWER ALTITUDE, AUTO DROP, DROP BOMB, TARGET LOCATION (placed after the
    // ordinary vehicle commands, so they only take free slots)
    bomberCommandSlots(selected, place) {
        const bombers = selected.filter(e => e.faction === 'player' && this.isBomber(e) && this.bomberAirborne(e));
        if (!bombers.length) return;
        const b0 = bombers[0], P0 = this.bomberPayload(b0);
        const same = bombers.every(b => b.payload === b0.payload);
        const tgtTxt = bombers.length > 1 ? `${bombers.length} bombers` : this.fmtAlt(b0.altTgt);
        const atMax = bombers.every(b => b.altTgt >= BOMBER_ALT.max), atMin = bombers.every(b => b.altTgt <= BOMBER_ALT.min);
        place(15, { icon: 'alt_up', label: 'RAISE ALT', hotkey: BOMBER_CMD.up, title: 'Raise Altitude (+1,000m)',
            cost: `Now ${this.fmtAlt(b0.altM)} · target ${tgtTxt} · max ${this.fmtAlt(BOMBER_ALT.max)}`,
            desc: 'Climb 1,000m (smoothly). Higher = safer from its own blasts and, above 6,000m, invisible to the infected — but ground vision shrinks to nothing at 16,000m. Carpet bombing needs 16,000m; an atomic release needs 10,000m to survive.',
            disabled: atMax, action: () => this.setBomberAltitude(bombers, BOMBER_ALT.step) });
        place(16, { icon: 'alt_down', label: 'LOWER ALT', hotkey: BOMBER_CMD.down, title: 'Lower Altitude (−1,000m)',
            cost: `Now ${this.fmtAlt(b0.altM)} · target ${tgtTxt} · min ${this.fmtAlt(BOMBER_ALT.min)}`,
            desc: 'Descend 1,000m (smoothly). Lower = better ground vision, but at 6,000m and below acid spitters can detect it, and below 3,500m its own bombs damage it.',
            disabled: atMin, action: () => this.setBomberAltitude(bombers, -BOMBER_ALT.step) });
        const allAuto = bombers.every(b => b.autoDrop);
        place(17, { icon: allAuto ? 'auto_drop_on' : 'auto_drop_off', label: `AUTO DROP: ${allAuto ? 'ON' : 'OFF'}`, hotkey: BOMBER_CMD.auto,
            title: 'Auto Drop ' + (allAuto ? 'ON' : 'OFF'), active: allAuto,
            cost: `Default for ${P0.name}: ${P0.autoDefault ? 'ON' : 'OFF'}`,
            desc: 'ON: the Bomber releases on enemies it engages by itself. OFF: it only bombs on DROP BOMB, TARGET LOCATION or an attack order. Manual missions always take priority. Never bypasses altitude rules; arming it with an Atomic Bomb asks for confirmation.',
            action: () => this.toggleBomberAutoDrop(bombers) });
        const blocks = bombers.map(b => this.bomberReleaseBlock(b, { ignoreTiming: true }));
        const dropOk = blocks.some(x => !x);
        place(18, { icon: 'drop_bomb', label: P0.rect && same ? P0.runName : 'DROP BOMB', hotkey: BOMBER_CMD.drop,
            title: same ? `Drop ${P0.name}` : 'Drop Bomb', cooldown: b0.cooldown > 0 && P0.interval ? Math.min(1, b0.cooldown / P0.interval) : 0,
            cost: dropOk ? `${P0.pattern}` : `Unavailable: ${blocks[0]}`,
            desc: P0.key === 'mines' ? 'Mine laying is aimed: pick the rectangle (hold R to rotate) and the Bomber flies a run along it, scattering 20 mines.' : P0.rect ? 'Carpet bombing is aimed: pick the strip (hold R to rotate) and the Bomber flies a run along it, releasing 20 bombs.' : (P0.confirm ? 'Release the Atomic Bomb ahead of the Bomber — asks "Confirm Atomic Strike?" first.' : 'Release one attack straight ahead of the Bomber now.'),
            disabled: !dropOk, action: () => this.commandDropBomb(bombers) });
        place(19, { icon: 'target_loc', label: 'TARGET LOC', hotkey: BOMBER_CMD.target, title: P0.rect && same ? `Target Location (${P0.key === 'mines' ? 'minefield' : 'carpet strip'})` : 'Target Location',
            active: this.targetingMode === 'bomb_loc' || this.targetingMode === 'bomb_carpet',
            cost: 'Click the map · Shift queues · Q cancels' + (P0.rect ? ' · hold R rotates' : ''),
            desc: 'Mark a point; the Bomber flies there and releases one attack on it (carpet / mines: the whole rectangle). Atomic targets ask for confirmation. A manual mission overrides Auto Drop; STOP aborts it.',
            disabled: !dropOk, action: () => this.startBomberTargeting(bombers) });
    },

    // Airbase: MANAGE PAYLOAD for each Bomber parked on its runway
    airbasePayloadSlots(ab, place) {
        ab.storedPlanes.forEach((a, i) => {
            if (!this.isBomber(a)) return;
            const P = this.bomberPayload(a), j = a.plJob;
            place(20 + i, { icon: 'payload', label: `PAYLOAD ${i + 1}`, hotkey: i === 0 ? BOMBER_CMD.payload : null,
                title: `Manage Bomber Payload — ${a.name} (runway bay ${i + 1})`,
                cost: `${P.name}: ${Math.floor(a.ammo.bombs)}/${P.cap}${j ? ` · ${j.kind === 'load' ? 'LOADING' : 'UNLOADING'}` : ''}`,
                desc: 'Choose the payload (Default / Napalm / Carpet / Mine Layer / Atomic), load bombs from this Airbase storage or buy them. Only possible while the Bomber is parked here.',
                disabled: !!ab.underConstruction, action: () => this.openPayloadManager(ab.id, a.id) });
        });
    },

    // ------------------------------------------------------------------ HUD ---------------------------------------
    bomberStatusParts(b) {
        const P = this.bomberPayload(b), parts = [];
        const n = this.bomberAmmo(b);
        const ammoTxt = n === Infinity ? '∞' : `${n}/${P.cap}`;
        parts.push(`<span style="color:${n <= 0 ? '#f85149' : '#ffd166'}">💣 ${P.short} ${ammoTxt}${P.rect && n !== Infinity ? ` (${Math.floor(n / P.perAttack)} ATTACKS)` : ''}</span>`);
        const climbing = Math.abs((b.altTgt || 0) - (b.altM || 0)) > 1;
        parts.push(`<span style="color:#a5d6ff">⇧ ALT ${this.fmtAlt(b.altM)}${climbing ? ` → ${this.fmtAlt(b.altTgt)}` : ''}</span>`);
        parts.push(`<span class="cmp" style="color:${b.autoDrop ? '#ffa657' : '#8b949e'}">AUTO DROP ${b.autoDrop ? 'ON' : 'OFF'}</span>`);
        if (P.altReq && b.altM < P.altReq - 0.5) parts.push(`<span style="color:#ff7b72">⚠ ${P.short} NEEDS ${this.fmtAlt(P.altReq)}</span>`);
        if (P.confirm && b.altM < BOMBER_ALT.atomicSafe) parts.push(`<span style="color:#ff7b72">☢ BELOW SAFE ATOMIC ALTITUDE (${this.fmtAlt(BOMBER_ALT.atomicSafe)})</span>`);
        if (b.state === 'bombrun' && b.bombRun) parts.push(`<span style="color:#ff7b72">🎯 ${BOMB_PAYLOADS[b.bombRun.payload] && BOMB_PAYLOADS[b.bombRun.payload].rect ? (BOMB_PAYLOADS[b.bombRun.payload].runName + (b.bombRun.phase === 'run' ? ' — RELEASING' : (b.bombRun.phase === 'climb' ? ' — HOLDING FOR ALTITUDE' : ' — LINING UP'))) : 'BOMBING RUN'} ${this.formatGrid(b.bombRun.x, b.bombRun.y)}</span>`);
        const vis = Math.round(this.entityVision(b));
        parts.push(`<span class="xd" style="color:#a5d6ff">👁 GROUND VISION ${vis} PX (${Math.round(vis / Math.max(1, b.vision) * 100)}% OF ${b.vision} AT ${this.fmtAlt(BOMBER_ALT.visionRef)})${vis <= BOMBER_ALT.minVision ? ' — ABOUT ONE TILE AT MAXIMUM ALTITUDE' : ''}</span>`);
        parts.push(`<span class="xd" style="color:${this.bomberHiddenFromZombies(b) ? '#7ee787' : '#ffa657'}">${this.bomberHiddenFromZombies(b) ? '🛡 ABOVE 6,000m — THE INFECTED CANNOT DETECT IT' : '⚠ AT OR BELOW 6,000m — ACID SPITTERS CAN DETECT IT'}</span>`);
        const ex = this.bomberExposure(b.altM);
        parts.push(`<span class="xd" style="color:${ex > 0 ? '#ff7b72' : '#8b949e'}">${ex > 0 ? `⚠ LOW ALTITUDE — ITS OWN BLASTS HIT IT (${Math.round(ex * 100)}%)` : 'OWN-BLAST EXPOSURE: NONE (ABOVE 3,500m)'}</span>`);
        parts.push(`<span class="xd" style="color:#c9d1d9">${P.name.toUpperCase()}: ${P.pattern.toUpperCase()} · ${P.limits.toUpperCase()}</span>`);
        if (b.cooldown > 0 && !b.volley) parts.push(`<span class="xd" style="color:#8b949e">RELEASE INTERVAL ${b.cooldown.toFixed(1)}s</span>`);
        return parts;
    }
});
