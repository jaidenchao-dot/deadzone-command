'use strict';
// V14 (world update): ROGUE MERCENARY FACTIONS — three kinds of mercenary territory (`camp.variant`):
//   * OUTPOST   — the existing bandit camp (scrap barricades, watchtowers, stronghold). Old saves' camps are outposts.
//                 New ones appear periodically in unobserved valid ground (never the player base, the rail network or the
//                 start area), up to a density cap.
//   * FORTRESS  — Level-2 walls (the player's wall mechanics: solid, nav-blocking, upgrade-tier HP, the wall art in the
//                 mercenaries' rust paint), a few gun emplacements, a barracks that trains replacements on a cooldown up
//                 to a cap. After MERC_V14.raidAfter s of ACTIVE play (`elapsedTime`, saved — never reset on load) it
//                 sends RAIDS: 3-6 of its members (defenders always stay home), staggered departures, one raid at a time,
//                 every few minutes; raiders follow the ordinary mercenary AI (they engage what they actually meet) and
//                 return home when the raid is over.
//   * COMMUNITY — Level-3 walls, a large perimeter with four guarded entrances, internal houses, several emplacements,
//                 patrols outside the walls and 1-3 armoured vehicles of existing types (Humvee / MRAP / Stryker) with
//                 their own HP, ammunition, fuel and collision. Raids like a fortress, slightly larger.
// Mercenaries NEVER get artillery, missile silos, rocket artillery, nukes or HAVOC — only small arms, gun emplacements
// and the three armoured cars above. Relative strength: outpost < fortress < community. Frequency: outposts periodic,
// fortresses uncommon, communities rare.

const MERC_V14 = {
    outpostFirst: 600, outpostEvery: 600, outpostCapStd: 7, outpostCapInf: 10,
    raidAfter: 1200, raidEvery: [300, 420], raidMin: 3, raidMax: 6, keepDefenders: 4,
    raidRange: 6500, raidTimeout: 300, hiveGap: 900, raidEngage: 650, raidSelfDefence: 150, stagger: 2.2,
    fortress: { R: 4, tier: 2, turrets: 3, maxMembers: 10, reinforce: 55, loot: [700, 260], doors: 2 },
    community: { R: 6, tier: 3, turrets: 5, maxMembers: 16, reinforce: 45, loot: [1200, 450], doors: 4, vehicles: [1, 3] },
    std: { fortress: 2, community: 1, minHq: 2600, spacing: 1600 },
    inf: { fortress: 0.018, community: 0.007, fortressDist: 4, communityDist: 6 },
    vehAmmo: 420, vehFuel: 100
};

// the new mercenary structures (outposts keep 'wall' / 'tower' / 'bunker')
Object.assign(MERC_STRUCT_DEFS, {
    mwall:     { name: 'Mercenary Wall', hp: 2200, radius: 14, size: 32,
                 desc: 'Concrete-and-steel wall section of a mercenary stronghold (same construction as your own walls, painted in their colours). Solid: shots and movers stop on it.' },
    mturret:   { name: 'Mercenary Gun Emplacement', hp: 900, radius: 16, size: 32, range: 280, damage: 13, fireRate: 0.3, weapon: 'lmg',
                 desc: 'Sandbagged machine-gun pit behind the walls. Fires on anything hostile that comes within range.' },
    mbarracks: { name: 'Mercenary Barracks', hp: 2600, radius: 30, size: 64,
                 desc: 'Recruiting hall. Trains replacement mercenaries on a cooldown, up to the garrison cap. Destroy it to stop reinforcements and raids and to seize the stockpile.' },
    mhouse:    { name: 'Fortified House', hp: 1600, radius: 30, size: 64,
                 desc: 'Patched-up house inside a mercenary community.' }
});

defineGameMethods({
    mercWallHp(tier) { return Math.round(BUILDING_DEFS.wall.hp * Math.pow(2, tier)); },
    isSettlement(camp) { return !!camp && (camp.variant === 'fortress' || camp.variant === 'community'); },
    // is the square of side 2R+1 around (c, r) mostly open, dry, off the bridges and the railway?
    settlementSiteScore(c, r, R) {
        let open = 0, park = 0, tot = 0;
        for (let dr = -R - 1; dr <= R + 1; dr++) for (let dc = -R - 1; dc <= R + 1; dc++) {
            const cc = c + dc, rr = r + dr;
            const t = this.terrain[rr] && this.terrain[rr][cc];
            tot++;
            if (t === 'bridge' || t === 'checkpoint') return -1;
            if (!this.isTileOpen(cc, rr)) continue;
            open++;
            if (t === 'park' || t === 'grass' || t === 'plaza') park++;
        }
        return open / tot + 0.3 * park / tot;
    },
    settlementSiteFree(x, y, R, spacing) {
        const T = TILE_SIZE;
        const hq = this.getHqEntity();
        if (hq && Math.hypot(hq.x - x, hq.y - y) < (this.infinite ? 2200 : MERC_V14.std.minHq)) return false;
        for (const c of this.mercCamps) if (Math.hypot(c.x - x, c.y - y) < spacing) return false;
        for (const o of this.outposts) if (Math.hypot(o.x - x, o.y - y) < spacing * 0.7) return false;
        if (this._hivesAt !== this.elapsedTime || !this._hives) { this._hives = this.entities.filter(e => e.category === 'hive'); this._hivesAt = this.elapsedTime; }   // (cached per sim time: site scans test many spots)
        for (const e of this._hives) if (Math.hypot(e.x - x, e.y - y) < MERC_V14.hiveGap) return false;   // not in a hive's back yard
        for (const rc of this.roofCamps || []) if (Math.hypot(rc.x - x, rc.y - y) < (R + 5) * T) return false;   // never around a rooftop camp
        let clash = false, infected = 0;
        this.forEachInRadius(x, y, (R + 3) * T, (e) => {
            if (clash) return;
            if (e.category === 'zombie' && ++infected > 4) { clash = true; return; }   // not on top of an infected pack
            if (e.faction === 'player' && (e.category === 'building' || e.railFlat)) clash = true;   // the base, any track
            else if (e.category === 'hive' || e.category === 'shelter' || e.category === 'depot') clash = true;
        });
        return !clash;
    },
    placeMercSettlementsStandard() {
        const out = [];
        for (const variant of ['community', 'fortress']) {
            const spec = MERC_V14[variant];
            const need = MERC_V14.std[variant];
            const cands = [];
            for (let r = spec.R + 3; r < MAP_ROWS - spec.R - 3; r += 4) {
                for (let c = spec.R + 3; c < MAP_COLS - spec.R - 3; c += 4) {
                    if (!this.isTileOpen(c, r)) continue;
                    const s = this.settlementSiteScore(c, r, spec.R);
                    if (s < (variant === 'community' ? 0.78 : 0.82)) continue;
                    cands.push({ c, r, s: s + Math.random() * 0.08 });
                }
            }
            cands.sort((a, b) => b.s - a.s);
            let made = 0;
            for (const k of cands) {
                if (made >= need) break;
                if (!this.settlementSiteFree(k.c * TILE_SIZE + 16, k.r * TILE_SIZE + 16, spec.R, MERC_V14.std.spacing)) continue;
                out.push(this.createMercSettlement(variant, k.c, k.r));
                made++;
            }
        }
        return out;
    },
    genChunkMercSettlement(cx, cy, rnd, dist, district) {
        const I = MERC_V14.inf;
        let variant = null;
        const roll = rnd();
        if (dist >= I.communityDist && roll < I.community) variant = 'community';
        else if (dist >= I.fortressDist && roll < I.community + I.fortress) variant = 'fortress';
        if (!variant) return null;
        const spec = MERC_V14[variant];
        for (let k = 0; k < 6; k++) {
            const t = this.infOpenTile(rnd, cx, cy, spec.R + 3);
            if (!t) continue;
            if (this.settlementSiteScore(t.c, t.r, spec.R) < 0.7) continue;
            if (!this.settlementSiteFree(t.c * TILE_SIZE + 16, t.r * TILE_SIZE + 16, spec.R, 1500)) continue;
            return this.createMercSettlement(variant, t.c, t.r, `${district.name} ${variant === 'community' ? 'Free Company' : 'Bastion'}`);
        }
        return null;
    },
    createMercSettlement(variant, c0, r0, name) {
        const T = TILE_SIZE, spec = MERC_V14[variant], R = spec.R;
        const names = variant === 'community' ? ['Ironside Commune', 'Free Company Enclave', 'Red Harbor Collective', 'Steel Covenant'] : ['Blackwater Bastion', 'Rust Fort', 'Gravel Keep', 'Hammerhead Redoubt', 'Crow\'s Bastion'];
        const camp = {
            id: this.nextEntityId++, variant, name: name || names[Math.floor(Math.random() * names.length)],
            x: c0 * T + T / 2, y: r0 * T + T / 2, radius: (R + 2) * T + 60,
            maxMembers: spec.maxMembers, reinforceInterval: spec.reinforce, reinforceTimer: spec.reinforce,
            alertTimer: 0, alive: true, discovered: false, bunkerId: null,
            lootScrap: spec.loot[0], lootFuel: spec.loot[1], tier: spec.tier, nextRaidAt: null, raid: null, raids: 0
        };
        this.mercCamps.push(camp);
        // barracks in the middle (2x2: centred on the tile corner)
        const bar = this.createMercStructure('mbarracks', (c0 + 1) * T, (r0 + 1) * T, camp.id);
        camp.bunkerId = bar.id;
        // houses (community)
        if (variant === 'community') {
            for (const [dc, dr] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
                if (Math.random() < 0.15) continue;
                const hx = (c0 + dc + (dc > 0 ? 1 : 0)) * T, hy = (r0 + dr + (dr > 0 ? 1 : 0)) * T;
                const tc = Math.floor(hx / T), tr = Math.floor(hy / T);
                if (this.isTileOpen(tc - 1, tr - 1) && this.isTileOpen(tc, tr) && this.isTileOpen(tc - 1, tr) && this.isTileOpen(tc, tr - 1)) this.createMercStructure('mhouse', hx, hy, camp.id);
            }
        }
        // the wall ring with its entrances
        const doorList = [[0, -R], [0, R], [-R, 0], [R, 0]].slice(0, spec.doors).map(d => d.join(','));
        const hp = this.mercWallHp(spec.tier);
        for (let dr = -R; dr <= R; dr++) {
            for (let dc = -R; dc <= R; dc++) {
                if (Math.max(Math.abs(dc), Math.abs(dr)) !== R) continue;
                if (doorList.includes(dc + ',' + dr)) continue;
                const c = c0 + dc, r = r0 + dr;
                if (!this.isTileOpen(c, r)) continue;
                const t = this.terrain[r] && this.terrain[r][c];
                if (t === 'bridge') continue;
                const w = this.createMercStructure('mwall', c * T + 16, r * T + 16, camp.id);
                w.hp = w.maxHp = hp; w.tier = spec.tier; w.solidWall = true;
            }
        }
        // gun emplacements on the inner ring (corners first, then the sides)
        const spots = [[R - 1, -(R - 1)], [-(R - 1), R - 1], [-(R - 1), -(R - 1)], [R - 1, R - 1], [-(R - 1), 0], [R - 1, 0], [0, -(R - 1)], [0, R - 1]];
        // (more inner-ring positions between corners and sides, used when a building or a door takes a preferred one)
        if (R >= 5) for (const k of [R - 3, -(R - 3)]) spots.push([R - 1, k], [-(R - 1), k], [k, R - 1], [k, -(R - 1)]);
        let tur = 0;
        for (const [dc, dr] of spots) {
            if (tur >= spec.turrets) break;
            const c = c0 + dc, r = r0 + dr;
            if (!this.isTileOpen(c, r) || doorList.some(d => { const [a, b] = d.split(',').map(Number); return Math.sign(a) === Math.sign(dc) && Math.sign(b) === Math.sign(dr) && (a === 0) === (dc === 0) && (b === 0) === (dr === 0); })) continue;
            this.createMercStructure('mturret', c * T + 16, r * T + 16, camp.id);
            tur++;
        }
        // garrison: entrance guards, wall gunners, marksmen, and (community) patrols outside the walls
        const put = (type, x, y) => {
            const t = this.findOpenTileNear(Math.floor(x / T), Math.floor(y / T), 2);
            return t ? this.createMerc(type, t.c * T + 16, t.r * T + 16, camp.id) : null;
        };
        doorList.forEach((d, i) => {
            const [dc, dr] = d.split(',').map(Number);
            const gx = (c0 + Math.sign(dc) * (R - 1)) * T + 16, gy = (r0 + Math.sign(dr) * (R - 1)) * T + 16;
            for (let k = 0; k < 2; k++) {
                const m = put(k ? 'gunner' : 'marksman', gx + (dr ? (k ? 14 : -14) : 0), gy + (dc ? (k ? 14 : -14) : 0));
                if (m) m.guard = true;
            }
        });
        const inner = variant === 'community' ? 4 : 3;
        for (let k = 0; k < inner; k++) {
            const a = (k / inner) * Math.PI * 2 + 0.3, rad = (R - 2) * T;
            put(k % 2 ? 'raider' : 'gunner', camp.x + Math.cos(a) * rad, camp.y + Math.sin(a) * rad);
        }
        if (variant === 'community') {
            const P = R + 2;
            const pts = [[-P, -P], [P, -P], [P, P], [-P, P]].map(([dc, dr]) => ({ x: (c0 + dc) * T + 16, y: (r0 + dr) * T + 16 }));
            for (let g = 0; g < 2; g++) {
                for (let k = 0; k < 3; k++) {
                    const p0 = pts[(g * 2) % 4];
                    const m = put('raider', p0.x + k * 12, p0.y + k * 8);
                    if (m) m.patrol = { pts, i: (g * 2 + 1) % 4 };
                }
            }
            const nv = spec.vehicles[0] + Math.floor(Math.random() * (spec.vehicles[1] - spec.vehicles[0] + 1));
            const vtypes = ['humvee', 'mrap', 'stryker'];
            for (let k = 0; k < nv; k++) {
                const a = (k / nv) * Math.PI * 2 + 1.1, rad = (R - 3) * T + 8;
                const t = this.findOpenTileNear(Math.floor((camp.x + Math.cos(a) * rad) / T), Math.floor((camp.y + Math.sin(a) * rad) / T), 2);
                if (t) this.createMercVehicle(vtypes[k % vtypes.length], t.c * T + 16, t.r * T + 16, camp.id);
            }
        }
        this.rebuildWallIndex();
        this._navCheckT = 0;
        return camp;
    },
    // an armoured car of an existing type, driven by mercenaries: own HP / ammo / fuel, collision, autocannon
    createMercVehicle(vt, x, y, campId) {
        const d = VEHICLE_DEFS[vt];
        const m = {
            id: this.nextEntityId++, category: 'merc', faction: 'merc', type: 'mv_' + vt, vtype: vt,
            name: 'Mercenary ' + d.name, x, y, radius: d.radius, hp: d.hp, maxHp: d.hp, speed: d.speed * 0.85,
            range: d.range, damage: d.damage, fireRate: d.fireRate * 1.15, splash: 0, vision: d.vision, aggro: Math.round(d.range * 1.25),
            weapon: d.weapon, angle: Math.random() * Math.PI * 2, turretAngle: 0, cooldown: 0, muzzleFlash: 0, campId,
            postX: x, postY: y, thinkTimer: Math.random() * 0.4, targetId: null,
            baseSpeed: d.speed * 0.85, ammo: MERC_V14.vehAmmo, ammoMax: MERC_V14.vehAmmo, mfuel: MERC_V14.vehFuel, mfuelMax: MERC_V14.vehFuel, tracked: false
        };
        this.entities.push(m);
        return m;
    },
    // per-frame vehicle bookkeeping for mercenary cars (fuel burn / refuel & rearm at home). false = cannot drive
    mercVehicleTick(m, dt) {
        const camp = this.mercCamps.find(c => c.id === m.campId);
        const home = camp && Math.hypot(camp.x - m.x, camp.y - m.y) < camp.radius * 0.6;
        const moved = Math.hypot(m.x - (m._lx === undefined ? m.x : m._lx), m.y - (m._ly === undefined ? m.y : m._ly));
        m._lx = m.x; m._ly = m.y;
        m.mfuel = Math.max(0, m.mfuel - moved / 360);
        if (home && !(camp.alertTimer > 0)) {
            m.mfuel = Math.min(m.mfuelMax, m.mfuel + 4 * dt);
            m.ammo = Math.min(m.ammoMax, m.ammo + 18 * dt);
        }
        if (m.turretAngle === undefined) m.turretAngle = m.angle;
        m.speed = (m.baseSpeed || m.speed) * (m.mfuel > 0 ? 1 : 0.25);   // an empty tank: limps home on the reserve
        return m.mfuel > 0;
    },

    // ------------------------------------------------------------------ raids ----------------------------------------
    raidTargetFor(camp) {
        let best = null, bd = MERC_V14.raidRange;
        for (const e of this.entities) {
            if (e.faction !== 'player' || e.category !== 'building' || e.railFlat || e.ruined || e._removed) continue;
            const d = Math.hypot(e.x - camp.x, e.y - camp.y);
            if (d < bd) { bd = d; best = e; }
        }
        return best;
    },
    launchRaid(camp) {
        const target = this.raidTargetFor(camp);
        const retry = () => { camp.nextRaidAt = this.elapsedTime + 120; };
        if (!target) return retry();
        const all = this.entities.filter(e => e.category === 'merc' && e.campId === camp.id && !e.raid);
        const members = all.filter(e => !e.guard);
        const guards = all.length - members.length;   // the entrance guards always stay: they count as defenders
        const avail = members.length - Math.max(0, MERC_V14.keepDefenders - guards);
        const want = MERC_V14.raidMin + Math.floor(Math.random() * (MERC_V14.raidMax - MERC_V14.raidMin + 1)) + (camp.variant === 'community' ? 0 : -1);
        const n = Math.min(MERC_V14.raidMax, Math.max(0, Math.min(avail, Math.max(MERC_V14.raidMin, want))));
        if (n < MERC_V14.raidMin) return retry();
        members.sort((a, b) => (a.vtype ? 1 : 0) - (b.vtype ? 1 : 0) || Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
        const party = members.slice(0, n);
        const T = TILE_SIZE;
        const t = this.findOpenTileNear(Math.floor(target.x / T), Math.floor((target.y + (target.radius || 16) + 20) / T), 4) || { c: Math.floor(target.x / T), r: Math.floor(target.y / T) };
        camp.raid = { ids: party.map(m => m.id), tx: t.c * T + 16, ty: t.r * T + 16, targetId: target.id, startedAt: this.elapsedTime, warned: false };
        party.forEach((m, k) => { m.raid = { campId: camp.id, tx: camp.raid.tx, ty: camp.raid.ty, departAt: this.elapsedTime + k * MERC_V14.stagger, quietT: 0 }; });
        camp.raids = (camp.raids || 0) + 1;
    },
    endRaid(camp) {
        if (camp.raid) for (const id of camp.raid.ids) { const m = this.getEntityById(id); if (m && m.raid) m.raid = null; }
        camp.raid = null;
        camp.nextRaidAt = this.elapsedTime + MERC_V14.raidEvery[0] + Math.random() * (MERC_V14.raidEvery[1] - MERC_V14.raidEvery[0]);
    },
    // a raider's turn; returns true when it acted (false = not departed yet: the normal home behaviour runs)
    updateRaider(m, dt) {
        const R = m.raid;
        if (this.elapsedTime < R.departAt) return false;
        m.thinkTimer -= dt;
        if (m.thinkTimer <= 0) {
            m.thinkTimer = 0.3 + Math.random() * 0.2;
            // on the march only self-defence (stop and shoot what comes close, otherwise keep moving through the
            // infected streets); full aggression near the objective
            const far = Math.hypot(R.tx - m.x, R.ty - m.y) > MERC_V14.raidEngage;
            const t = this.findNearestHostile(m, far ? MERC_V14.raidSelfDefence : Math.max(m.aggro || 0, 300));
            m.targetId = t ? t.id : null;
        }
        const target = m.targetId ? this.getEntityById(m.targetId) : null;
        if (target && target.hp > 0) {
            R.quietT = 0;
            const dist = Math.hypot(target.x - m.x, target.y - m.y);
            if (dist <= m.range + (target.radius || 0) * 0.5 && this.hasFireLine(m, target)) {
                this.mercFireAt(m, target);
            } else this.moveEntityToward(m, target.x, target.y, dt);
            return true;
        }
        const d = Math.hypot(R.tx - m.x, R.ty - m.y);
        if (d > 60) { this.moveEntityToward(m, R.tx, R.ty, dt); return true; }
        // at the objective with nothing to shoot: look for the next structure nearby, else go home
        R.quietT += dt;
        if (R.quietT > 8) {
            let next = null, nd = 700;
            this.forEachInRadius(m.x, m.y, 700, (e) => { if (e.faction === 'player' && e.category === 'building' && !e.railFlat && !e.ruined) { const dd = Math.hypot(e.x - m.x, e.y - m.y); if (dd < nd) { nd = dd; next = e; } } });
            if (next) { const t = this.findOpenTileNear(Math.floor(next.x / TILE_SIZE), Math.floor((next.y + (next.radius || 16) + 20) / TILE_SIZE), 4); if (t) { R.tx = t.c * TILE_SIZE + 16; R.ty = t.r * TILE_SIZE + 16; R.quietT = 0; return true; } }
            m.raid = null;
        }
        return true;
    },
    mercFireAt(m, target) {
        m.angle = m.vtype ? m.angle : Math.atan2(target.y - m.y, target.x - m.x);
        if (m.vtype) m.turretAngle = Math.atan2(target.y - m.y, target.x - m.x);
        if (m.cooldown > 0) return false;
        if (m.vtype) { if (m.ammo <= 0) return false; m.ammo--; }
        m.cooldown = m.fireRate;
        m.muzzleFlash = 0.06;
        m.recoilAt = this.elapsedTime;
        this.fireProjectile(m, target.x, target.y, m.weapon, { targetId: target.id });
        return true;
    },

    // ------------------------------------------------------------------ director ----------------------------------
    findOutpostSite() {
        const T = TILE_SIZE;
        const ok = (c, r) => {
            if (!this.isTileOpen(c, r) || this.isWorldPointVisible(c * T + 16, r * T + 16, true)) return false;   // real fog (No-Fog cheat = display only)
            if (this.settlementSiteScore(c, r, 3) < 0.7) return false;
            if (!this.settlementSiteFree(c * T + 16, r * T + 16, 3, 1200)) return false;
            return !this.nearPlayerBase(c * T + 16, r * T + 16, 1400);
        };
        if (!this.infinite) {
            // standard map: scan a coarse 4-tile grid (cheap tile checks first), then pick one valid site at random —
            // the crowded 1.5x city leaves few legal spots, and random sampling missed them too often
            const found = [];
            for (let r = 6; r < MAP_ROWS - 6; r += 4) for (let c = 6 + (r & 4 ? 2 : 0); c < MAP_COLS - 6; c += 4) {
                if (this.fog[r] && this.fog[r][c] > 0) continue;   // only where the player is not looking / has not looked
                if (ok(c, r)) found.push({ c, r });
            }
            return found.length ? found[Math.floor(Math.random() * found.length)] : null;
        }
        for (let k = 0; k < 160; k++) {   // infinite map: sample around the player's units / structures
            const hq = this.getHqEntity();
            const anchors = this.entities.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'building') && !e.railFlat);
            const a = anchors[Math.floor(Math.random() * anchors.length)] || hq;
            if (!a) return null;
            const ang = Math.random() * Math.PI * 2, d = 1900 + Math.random() * 1400;
            const c = Math.floor((a.x + Math.cos(ang) * d) / T), r = Math.floor((a.y + Math.sin(ang) * d) / T);
            if (!this.blockedGrid[r] || this.blockedGrid[r][c] === undefined) continue;
            if (ok(c, r)) return { c, r };
        }
        return null;
    },
    updateMercSettlements(dt) {
        const W = this.worldEnc;
        // periodic outposts
        if (this.elapsedTime >= W.nextOutpostAt) {
            W.nextOutpostAt = this.elapsedTime + MERC_V14.outpostEvery * (0.8 + Math.random() * 0.4);
            const alive = this.mercCamps.filter(c => c.alive && !this.isSettlement(c)).length;
            if (alive < (this.infinite ? MERC_V14.outpostCapInf : MERC_V14.outpostCapStd)) {
                const s = this.findOutpostSite();
                if (s) {
                    const names = ['Scrap Gang', 'Dog Pack Crew', 'Rust Raiders', 'Chain Boys', 'Lot 9 Gang', 'Gutter Kings'];
                    const camp = this.createMercCamp({ c: s.c, r: s.r, name: names[Math.floor(Math.random() * names.length)], raiders: 3, gunners: 1, marksmen: 1, towers: 1, maxMembers: 6, lootScrap: 300, lootFuel: 110 });
                    camp.variant = 'outpost';
                    camp.spawnedAt = this.elapsedTime;
                } else W.nextOutpostAt = this.elapsedTime + 30;   // no suitable ground this time: look again soon
            }
        }
        // raids (fortresses & communities, after the active-play threshold)
        if (this.elapsedTime < MERC_V14.raidAfter) return;
        this._raidT = (this._raidT || 0) - dt;
        if (this._raidT > 0) return;
        this._raidT = 0.5;
        let stagger = 0;
        for (const camp of this.mercCamps) {
            if (!this.isSettlement(camp)) continue;
            if (!camp.alive) { if (camp.raid) this.endRaid(camp); continue; }
            if (this.infinite && !this.isActivePos(camp.x, camp.y) && !camp.raid) continue;   // a frozen chunk does not raid
            if (camp.nextRaidAt === null || camp.nextRaidAt === undefined) { camp.nextRaidAt = this.elapsedTime + 20 + stagger * 90 + Math.random() * 60; stagger++; continue; }
            if (camp.raid) {
                const live = camp.raid.ids.map(id => this.getEntityById(id)).filter(m => m && m.raid);
                if (!camp.raid.warned) {
                    const seen = live.find(m => this.isEntityVisible(m));
                    if (seen) { camp.raid.warned = true; sfx.playRadioAck('alert'); this.showRadio(`⚠ MERCENARY RAID: ${live.length} RAIDERS FROM ${camp.name.toUpperCase()} ARE MOVING ON YOUR POSITIONS!`); }
                }
                if (!live.length || this.elapsedTime - camp.raid.startedAt > MERC_V14.raidTimeout) this.endRaid(camp);
                continue;
            }
            if (this.elapsedTime >= camp.nextRaidAt) this.launchRaid(camp);
        }
    },
    // Tactical Map rows: kind of territory + state
    mercVariantLabel(camp) { return camp.variant === 'fortress' ? 'FORTRESS' : (camp.variant === 'community' ? 'COMMUNITY' : 'OUTPOST'); }
});
