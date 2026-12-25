'use strict';
// Update 10: WALLS & FORTIFICATIONS — solid wall collision, connected wall pieces (corners / junctions), L-shaped
// drag placement, infantry positions on top of walls, wall-mounted turrets, wall destruction consequences.
// ---------------------------------------------------------------------------------------------------------------
// `wallTiles` (tile index -> wall / gate entity) is the single collision + line-of-sight index for finished player
// fortifications; `wallVis` also contains blueprints so unfinished sections already join up visually.
defineGameMethods({
    rebuildWallIndex() {
        const solid = this.wallTiles || (this.wallTiles = new Map());
        const vis = this.wallVis || (this.wallVis = new Map());
        const visF = this.wallVisF || (this.wallVisF = new Map());
        solid.clear(); vis.clear(); visF.clear();
        for (const e of this.entities) {
            // V14 (world update): survivor compound walls & mercenary walls are solid fortifications too (own draw mask)
            if (e.solidWall && (e.category === 'fort' || e.category === 'mercstruct')) {
                const k = Math.floor(e.y / TILE_SIZE) * MAP_COLS + Math.floor(e.x / TILE_SIZE);
                solid.set(k, e); visF.set(k, e);
                continue;
            }
            if (e.category !== 'building' || e.faction !== 'player') continue;
            if (e.type !== 'wall' && e.type !== 'gate') continue;
            const i = Math.floor(e.y / TILE_SIZE) * MAP_COLS + Math.floor(e.x / TILE_SIZE);
            vis.set(i, e);
            if (!e.underConstruction && !e.ruined) solid.set(i, e);   // V14 (world update): broken sections are not solid
        }
        this.wallVersion = (this.wallVersion || 0) + 1;
    },

    // Is the tile at (tc,tr) a solid fortification for this mover? Open gates let everyone through.
    wallBlocksTile(ent, tc, tr) {
        if (!this.wallTiles || this.wallTiles.size === 0) return false;
        const w = this.wallTiles.get(tr * MAP_COLS + tc);
        if (!w) return false;
        if (w.type === 'gate' && w.isOpen) return false;
        return true;
    },

    // 4-bit neighbour mask for drawing (N=1, E=2, S=4, W=8); cached per wall until the fortification set changes
    wallMask(w) {
        if (w._maskV === this.wallVersion && w._mask !== undefined) return w._mask;
        const vis = this.wallVis;
        const c = Math.floor(w.x / TILE_SIZE), r = Math.floor(w.y / TILE_SIZE);
        let m = 0;
        if (vis && vis.size) {
            if (vis.has((r - 1) * MAP_COLS + c)) m |= 1;
            if (vis.has(r * MAP_COLS + c + 1)) m |= 2;
            if (vis.has((r + 1) * MAP_COLS + c)) m |= 4;
            if (vis.has(r * MAP_COLS + c - 1)) m |= 8;
        }
        w._mask = m; w._maskV = this.wallVersion;
        return m;
    },

    // 'h' or 'v': the way a section runs (from its neighbours, else from how it was placed)
    wallOrientation(w) {
        const m = this.wallMask(w);
        if (m === 1 || m === 4 || m === 5) return 'v';
        if (m === 2 || m === 8 || m === 10) return 'h';
        if (m === 0) return w.orient || ((w.rotation % 2) ? 'v' : 'h');
        return 'x'; // corner / junction
    },

    // ---- V11.2: wall upgrades (V11.3: gates share the whole tier system through GATE_UPGRADES) ---------------
    fortUpgradeTable(type) { return type === 'gate' ? GATE_UPGRADES : WALL_UPGRADES; },

    // Maximum health of a wall / gate section at `tier` (0-3): base x 2^tier, with the Armory's +25% plating like every structure
    fortMaxHp(type, tier) {
        const hpMult = this.upgrades && this.upgrades.armor ? 1.25 : 1.0;
        const table = this.fortUpgradeTable(type);
        const t = Math.max(0, Math.min(table.length, tier || 0));
        return Math.round(BUILDING_DEFS[type === 'gate' ? 'gate' : 'wall'].hp * Math.pow(2, t) * hpMult);
    },

    wallMaxHp(tier) { return this.fortMaxHp('wall', tier); },
    gateMaxHp(tier) { return this.fortMaxHp('gate', tier); },

    // Moves a section (wall or gate) to a tier keeping its damage proportion (no free repair, never above the new maximum)
    setWallTier(w, tier) {
        const frac = w.maxHp > 0 ? Math.max(0, Math.min(1, w.hp / w.maxHp)) : 1;
        const table = this.fortUpgradeTable(w.type);
        w.tier = Math.max(0, Math.min(table.length, tier));
        w.maxHp = this.fortMaxHp(w.type, w.tier);
        w.hp = Math.min(w.maxHp, Math.max(1, Math.round(w.maxHp * frac)));
        w._maskV = -1;   // sprite set may change (tier 3)
    },

    // UPGRADE WALL / GATE: every selected finished section goes up ONE tier (lowest tiers first) while resources last.
    // V11.3: gates are upgraded by the same command with their own price list (GATE_UPGRADES); walls and gates may be
    // selected together.
    upgradeWalls(walls) {
        const all = (walls || []).filter(w => w && (w.type === 'wall' || w.type === 'gate') && w.category === 'building' && w.faction === 'player' && !w.underConstruction && !w._removed && !w.ruined && (w.tier || 0) < this.fortUpgradeTable(w.type).length);   // V14: a broken section is restored first
        const list = all.filter(w => !w.matJob).sort((a, b) => (a.tier || 0) - (b.tier || 0));   // V13: a section whose upgrade is being delivered is skipped
        if (!list.length) { sfx.playRadioAck('alert'); this.showRadio(all.length ? '🧱 UPGRADE ALREADY ORDERED — AN ENGINEER IS DELIVERING THE MATERIALS.' : '🧱 NO SELECTED WALL OR GATE SECTION CAN BE UPGRADED FURTHER.'); return 0; }
        let n = 0, spentS = 0, spentF = 0, top = 0, topType = 'wall', gates = 0, d = 0;
        const batch = {};
        for (const w of list) {
            const cost = this.fortUpgradeTable(w.type)[w.tier || 0];
            // V13 (resource storage): connected network first, otherwise one engineer delivery for every such section
            const r = this.payOrDeliver(w, cost.scrap, cost.fuel, 'fort', { tier: (w.tier || 0) + 1 }, batch);
            if (!r) break;
            if (r === 'job') { d++; continue; }
            spentS += cost.scrap; spentF += cost.fuel;
            this.statAdd('upgrades', 1);
            this.setWallTier(w, (w.tier || 0) + 1);
            if (w.tier >= top) { top = w.tier; topType = w.type; }
            if (w.type === 'gate') gates++;
            this.spawnImpactParticles(w.x, w.y, w.tier >= 3 ? '#c9d1d9' : '#8b949e', 6);
            n++;
        }
        if (!n && !d) { sfx.playRadioAck('alert'); this.showRadio(this.payFailText(batch, 'UPGRADE')); return 0; }
        if (!n) { sfx.playRadioAck('confirm'); this.showRadio(`🚚 ${d} SECTION(S) OUTSIDE THE STORAGE NETWORK — ENGINEER DELIVERY REQUIRED, UPGRADED ON ARRIVAL.`); this.updateSelectionUI(); return d; }
        sfx.playRadioAck('build');
        const what = gates === n ? 'GATE' : (gates ? 'WALL / GATE' : 'WALL');
        this.showRadio(`🧱 ${n} ${what} SECTION(S) UPGRADED (TIER ${top}: ${this.fortUpgradeTable(topType)[top - 1].name.toUpperCase()}, MAX HP ${this.fortMaxHp(topType, top)}) — ${spentS} SCRAP${spentF ? `, ${spentF} FUEL` : ''}${d ? ` · ${d} BY ENGINEER DELIVERY` : ''}${n + d < list.length ? ` · ${list.length - n - d} LEFT (RESOURCES)` : ''}.`);
        this.updateSelectionUI();
        return n + d;
    },

    // ---- V11.3: paid repair of walls & gates ---------------------------------------------------------------
    // Scrap (and a little fuel) per 1000 missing HP, dearer for higher tiers; 0 at full health. Instant, never above max.
    fortRepairCost(w) {
        if (!w || (w.type !== 'wall' && w.type !== 'gate') || w.underConstruction || w._removed || !(w.maxHp > 0)) return { scrap: 0, fuel: 0, missing: 0 };
        const missing = Math.max(0, w.maxHp - w.hp);
        if (missing <= 0) return { scrap: 0, fuel: 0, missing: 0 };
        const mult = 1 + FORT_REPAIR.tierMult * (w.tier || 0);
        return { scrap: Math.max(1, Math.ceil(missing / 1000 * FORT_REPAIR.scrapPer1000 * mult)), fuel: Math.ceil(missing / 1000 * FORT_REPAIR.fuelPer1000 * mult), missing };
    },

    // ---- V11.4: repair cooldown & enemy restriction -----------------------------------------------------------
    // Seconds until this section may be repaired again. `repairAt` is the game-clock time (elapsedTime — it only runs
    // with the simulation, so pause and game speed treat it like every other timer) of the last PAID repair; it is an
    // ordinary entity field, saved with the wall. Sections that were never repaired (and older saves) have none.
    fortRepairCooldown(w) {
        if (!w || typeof w.repairAt !== 'number') return 0;
        const since = this.elapsedTime - w.repairAt;
        return since < 0 ? 0 : Math.max(0, FORT_REPAIR.cooldown - since);   // (a clock that went backwards never locks a wall)
    },

    // Is a living hostile unit (infected, bandit) within the danger radius of the section? Measured to the enemy's edge
    // from the section's centre, through the wall, whether or not the player can see it. One spatial-grid query.
    fortEnemyNear(w) {
        let near = false;
        const R = FORT_REPAIR.dangerRadius;
        this.forEachInRadius(w.x, w.y, R + MAX_ENTITY_RADIUS, (e) => {
            if (near || e._removed || !(e.hp > 0) || (e.category !== 'zombie' && e.category !== 'merc')) return;
            if (!this.areHostile('player', e.faction)) return;
            if (Math.hypot(e.x - w.x, e.y - w.y) - (e.radius || 0) <= R) near = true;
        });
        return near;
    },

    // The same answer for the interface, remembered for a quarter of a second per section so a selected wall line is
    // not re-scanned every frame (the repair itself always asks fortEnemyNear directly)
    fortEnemyNearCached(w) {
        if (!this._fortDanger) this._fortDanger = new Map();
        const now = performance.now(), c = this._fortDanger.get(w.id);
        if (c && now - c.at < 250) return c.v;
        if (this._fortDanger.size > 600) this._fortDanger.clear();
        const v = this.fortEnemyNear(w);
        this._fortDanger.set(w.id, { at: now, v });
        return v;
    },

    // Why a section can or cannot be repaired right now, checked in the required order:
    // exists & repairable -> damaged -> off cooldown -> no enemy near -> affordable.  -> { ok, why, remain, cost }
    fortRepairStatus(w, cached = false) {
        const cost = this.fortRepairCost(w);
        if (!w || (w.type !== 'wall' && w.type !== 'gate') || w.category !== 'building' || w.faction !== 'player' || w.underConstruction || w._removed || !(w.hp > 0)) return { ok: false, why: 'gone', remain: 0, cost };
        if (!(w.hp < w.maxHp)) return { ok: false, why: 'full', remain: 0, cost };
        const remain = this.fortRepairCooldown(w);
        if (remain > 0) return { ok: false, why: 'cooldown', remain, cost };
        if (cached ? this.fortEnemyNearCached(w) : this.fortEnemyNear(w)) return { ok: false, why: 'enemies', remain: 0, cost };
        // V13 (resource storage): repairs are paid from the storage network the section is connected to (no delivery)
        const pb = this.payBlockAt(w, cost.scrap, cost.fuel);
        if (pb) return { ok: false, why: pb, remain: 0, cost };
        return { ok: true, why: '', remain: 0, cost };
    },

    formatClock(sec) { const s = Math.max(0, Math.ceil(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; },

    // REPAIR: every selected damaged finished wall / gate that passes the checks above is restored to full health, most
    // damaged first, while the player can pay. Each section is validated and paid for in one step (status -> pay -> heal
    // -> stamp the cooldown), so a second click finds it at full health and on cooldown: no double charge, no double
    // repair. Sections on cooldown or with enemies near are skipped without cost and without starting a cooldown.
    // Tiers, mounted turrets and soldiers on top are untouched; destroyed sections cannot be repaired.
    repairFortifications(walls) {
        const list = (walls || []).filter(w => w && (w.type === 'wall' || w.type === 'gate') && w.category === 'building' && w.faction === 'player' && !w.underConstruction && !w._removed && !w.ruined && w.hp < w.maxHp)
            .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp));
        if (!list.length && (walls || []).some(w => w && w.ruined)) { sfx.playRadioAck('alert'); this.showRadio('🧱 BROKEN SECTIONS MUST BE RESTORED BY ENGINEERS — SELECT AN ENGINEER AND RIGHT-CLICK THE SECTION.'); return 0; }
        if (!list.length) { sfx.playRadioAck('alert'); this.showRadio('🧱 THE SELECTED SECTIONS ARE ALREADY AT FULL HEALTH.'); return 0; }
        let n = 0, spentS = 0, spentF = 0, hpTotal = 0, cooling = 0, danger = 0, broke = 0, nostore = 0, soonest = Infinity;
        for (const w of list) {
            const st = this.fortRepairStatus(w);
            if (st.why === 'cooldown') { cooling++; soonest = Math.min(soonest, st.remain); continue; }
            if (st.why === 'enemies') { danger++; continue; }
            if (st.why === 'funds') { broke++; continue; }        // V13: sections in other networks may still be paid
            if (st.why === 'nostorage') { nostore++; continue; }
            if (!st.ok) continue;
            const c = st.cost;
            if (!this.spendAt(w, c.scrap, c.fuel)) { broke++; continue; }
            spentS += c.scrap; spentF += c.fuel; hpTotal += c.missing;
            w.hp = w.maxHp;                       // exactly the maximum, never above
            w.repairAt = this.elapsedTime;        // this section's own cooldown starts now
            if (this._fortDanger) this._fortDanger.delete(w.id);
            this.spawnImpactParticles(w.x, w.y, '#58a6ff', 5);
            this.particles.push({ x: w.x, y: w.y - 18, vy: -16, text: `+${Math.round(c.missing)}`, color: '#58a6ff', life: 0.9, maxLife: 0.9 });
            n++;
        }
        const skipped = `${danger ? ` · ${danger} SKIPPED (ENEMIES NEARBY)` : ''}${cooling ? ` · ${cooling} ON COOLDOWN` : ''}${broke ? ` · ${broke} LEFT (RESOURCES)` : ''}${nostore ? ` · ${nostore} OUTSIDE THE STORAGE NETWORK` : ''}`;
        if (!n) {
            sfx.playRadioAck('alert');
            if (danger) this.showRadio(`🧱 CANNOT REPAIR WHILE ENEMIES ARE NEARBY${cooling ? ` (${cooling} MORE SECTION(S) ON COOLDOWN)` : ''}.`);
            else if (cooling) this.showRadio(`🧱 REPAIR AVAILABLE IN ${this.formatClock(soonest)} — EACH SECTION WAITS ${Math.round(FORT_REPAIR.cooldown / 60)} MINUTES BETWEEN PAID REPAIRS.`);
            else if (nostore && !broke) this.showRadio('🧱 NO STORAGE CONNECTION — THE SELECTED SECTION(S) ARE OUTSIDE EVERY STORAGE NETWORK. BUILD A RESOURCE STORAGE DEPOT NEARBY.');
            else this.showRadio('INSUFFICIENT SCRAP OR OIL IN THE CONNECTED STORAGE NETWORK TO REPAIR THE SELECTED SECTION(S).');
            return 0;
        }
        sfx.playRadioAck('build');
        this.showRadio(`🧱 ${n} SECTION(S) REPAIRED (+${Math.round(hpTotal)} HP) — ${spentS} SCRAP${spentF ? `, ${spentF} FUEL` : ''}${skipped}. NEXT REPAIR OF THESE SECTIONS IN ${this.formatClock(FORT_REPAIR.cooldown)}.`);
        this.updateSelectionUI();
        return n;
    },

    // One line for the selection panel / the REPAIR button: what the selected sections are waiting for
    fortRepairSummary(sections) {
        const damaged = sections.filter(w => !w.underConstruction && w.hp < w.maxHp);
        const sts = damaged.map(w => this.fortRepairStatus(w, true));
        const ready = sts.filter(s => s.ok || s.why === 'funds' || s.why === 'nostorage');
        const cooling = sts.filter(s => s.why === 'cooldown'), danger = sts.filter(s => s.why === 'enemies');
        const soonest = cooling.reduce((m, s) => Math.min(m, s.remain), Infinity);
        const tot = ready.reduce((a, s) => { a.s += s.cost.scrap; a.f += s.cost.fuel; a.hp += s.cost.missing; return a; }, { s: 0, f: 0, hp: 0 });
        const affordable = sts.some(s => s.ok);
        let text = '', state = 'none';
        if (!damaged.length) { text = ''; state = 'none'; }
        else if (ready.length) { state = affordable ? 'ready' : 'funds'; text = `${tot.s} Scrap${tot.f ? `, ${tot.f} Fuel` : ''} for +${Math.round(tot.hp)} HP`; }
        else if (danger.length) { state = 'enemies'; text = 'Cannot repair while enemies are nearby'; }
        else { state = 'cooldown'; text = `Repair available in ${this.formatClock(soonest)}`; }
        return { damaged, ready, cooling, danger, soonest, tot, affordable, state, text };
    },

    // ---- V11.3: wall-mounted turret geometry ----------------------------------------------------------------
    // Where a turret mounted on `w` stands and fires from: the centre of the section's walkway (the same point for a
    // horizontal, vertical or upgraded section — the sprites are symmetric about the tile centre), raised by the
    // walkway height so rounds leave the gun above the barrier. No orientation-specific pixel offsets.
    wallMountPoint(w) {
        if (!w) return null;
        return { x: w.x, y: w.y, lift: 2 };
    },

    // A mounted turret is drawn and fires from its wall's mount point (the entity itself sits on the wall's tile centre)
    turretMountPoint(t) {
        const w = t && t.mountedOn ? this.getEntityById(t.mountedOn) : null;
        return w ? this.wallMountPoint(w) : { x: t.x, y: t.y, lift: 0 };
    },

    // V11.4: is this a turret standing on top of a wall section? Such a gun is out of reach of everything that fights
    // at ground level with claws, fists or a body slam: melee attackers hit the wall under it. Ranged fire aimed at it
    // (Spitter acid, bandit bullets) and artillery / missile blasts still reach it; a turret on the ground is not covered.
    isElevatedTurret(e) {
        return !!e && e.category === 'building' && e.type === 'turret' && !!e.mountedOn && !e._removed;
    },

    // What a ground-level melee attacker actually strikes when it goes for `target`: the supporting wall instead of a
    // wall-mounted turret (null when that wall is gone), the target itself otherwise.
    meleeStrikeTarget(target) {
        if (!this.isElevatedTurret(target)) return target;
        const w = this.getEntityById(target.mountedOn);
        return (w && !w._removed && w.hp > 0) ? w : null;
    },

    // THE ONE PLACE ground-level melee damage is dealt (claws, smashes, bursts at the foot of a wall). An elevated turret
    // never takes it — nothing is forwarded to it from its wall, and nothing is forwarded from it to the wall either.
    meleeDamage(target, amount, srcFaction) {
        if (!target || this.isElevatedTurret(target)) return false;
        if (target.roof && srcFaction === 'zombie' && !(this._hitFrom && this._hitFrom.roof === target.roof)) return false;   // V14 (world update): claws never reach a rooftop (V15: except a Climber's on that roof)
        this.damageEntity(target, amount, srcFaction);
        return true;
    },

    isMountableWall(e) {
        return !!e && e.category === 'building' && e.type === 'wall' && e.faction === 'player' && !e.underConstruction && !e.mountedTurret && !e._removed && !e.ruined;
    },

    validateWallOccupants(w) {
        if (!w.occupants) w.occupants = [];
        let k = 0;
        for (const id of w.occupants) {
            const u = this.getEntityById(id);
            if (u && u.onWall === w.id && !u.wallWalk) w.occupants[k++] = id;
        }
        w.occupants.length = k;
        return w.occupants.length;
    },

    wallFreeSlots(w, forUnit) {
        const n = this.validateWallOccupants(w);
        // units already walking to this wall also claim a slot
        let heading = 0;
        for (const e of this.entities) if (e.state === 'mount' && e.targetId === w.id && e !== forUnit && (e.onWall !== w.id || e.wallWalk)) heading++;
        return Math.max(0, WALL_SLOTS - n - heading);
    },

    // The two standing positions on a section sit on the walkway, spaced along the run (or on the pillar block)
    wallSlotPos(w, slot) {
        const o = this.wallOrientation(w);
        const k = slot === 0 ? -1 : 1;
        if (o === 'v') return { x: w.x, y: w.y + k * 7 };
        if (o === 'h') return { x: w.x + k * 7, y: w.y };
        return { x: w.x + k * 4, y: w.y + k * 4 };
    },

    // Keep a mounted soldier exactly on its walkway position (sections can change shape when neighbours are added)
    snapToWallSlot(u) {
        const w = this.getEntityById(u.onWall);
        if (!w || w._removed || w.type !== 'wall') { u.onWall = null; u.mountSlot = null; return false; }
        if (u.wallWalk) return true;   // on its way along the wall (walkWallTop moves it)
        const p = this.wallSlotPos(w, u.mountSlot || 0);
        u.x = p.x; u.y = p.y;
        u.vx = 0; u.vy = 0; u._fs = 0;
        return true;
    },

    // Close enough to the barrier to grab the ladder: touching it from any side
    canClimbFrom(u, w) {
        return Math.abs(u.x - w.x) <= 16 + u.radius + 8 && Math.abs(u.y - w.y) <= 16 + u.radius + 8;
    },

    // Ground tiles around a wall from which a soldier can climb on (the ladder faces) — nearest to `from` first
    wallAccessPoints(w, from) {
        const c = Math.floor(w.x / TILE_SIZE), r = Math.floor(w.y / TILE_SIZE);
        const pts = [];
        for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
            const cc = c + dc, rr = r + dr;
            if (cc < 0 || rr < 0 || cc >= MAP_COLS || rr >= MAP_ROWS) continue;
            if (!this.isTileOpen(cc, rr)) continue;
            if (this.wallTiles && this.wallTiles.has(rr * MAP_COLS + cc)) continue;
            if (!this.navOpenAt(cc * TILE_SIZE + 16, rr * TILE_SIZE + 16)) continue;   // not inside another structure
            pts.push({ x: cc * TILE_SIZE + 16, y: rr * TILE_SIZE + 16 });
        }
        if (from) pts.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
        return pts;
    },

    // Spread a squad over the clicked wall and the sections connected to it; returns [{unit, wallId}]
    allocateWallSlots(units, wall) {
        const out = [];
        const seen = new Set([wall.id]);
        const queue = [wall];
        let ui = 0;
        while (queue.length && ui < units.length) {
            const w = queue.shift();
            let free = this.wallFreeSlots(w, null);
            while (free > 0 && ui < units.length) { out.push({ unit: units[ui++], wallId: w.id }); free--; }
            // connected neighbours
            const c = Math.floor(w.x / TILE_SIZE), r = Math.floor(w.y / TILE_SIZE);
            for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
                const n = this.wallTiles && this.wallTiles.get((r + dr) * MAP_COLS + c + dc);
                if (n && !seen.has(n.id) && this.isMountableWall(n)) { seen.add(n.id); queue.push(n); }
            }
            if (seen.size > 60) break;
        }
        return out;
    },

    // Order side: walk to an access tile, then climb (state 'mount'). Returns true while busy.
    updateMountOrder(u, dt) {
        const w = this.getEntityById(u.targetId);
        if (!this.isMountableWall(w) || this.wallFreeSlots(w, u) <= 0) { u.state = 'idle'; u.targetId = null; return false; }
        if (u.onWall) { if (u.wallExit) { this.walkToWallExit(u, dt); return true; } return this.walkWallTop(u, w, dt); }
        if (this.canClimbFrom(u, w)) { this.startClimb(u, w); return true; }
        // up the nearest connected section and along the wall when that is shorter than walking to the target section itself
        const plan = this.wallEntryPlan(u, w);
        if (plan) {
            const entry = this.getEntityById(plan.id);
            u._mountT = (u._mountT || 0) + dt;
            const at = Math.hypot(plan.x - u.x, plan.y - u.y);
            if (this.canClimbFrom(u, entry) && (at < 22 || (u._mountT > 6 && at < 48))) { this.startClimb(u, entry, entry !== w); return true; }
            this.moveEntityToward(u, plan.x, plan.y, dt);
            return true;
        }
        const pts = this.wallAccessPoints(w, u);
        if (pts.length === 0) { u.state = 'idle'; u.targetId = null; this.showRadio(`⚠ ${u.name.toUpperCase()}: NO WAY UP ONTO THAT WALL (NO OPEN GROUND BESIDE IT).`); return false; }
        const a = this.pickWallAccess(w, pts, u);   // V11.2: from the soldier's own side of the barrier
        // stuck short of the access tile for a while (crowd in the way): still fine if we are touching the wall
        u._mountT = (u._mountT || 0) + dt;
        if (u._mountT > 6 && Math.hypot(w.x - u.x, w.y - u.y) < 60) { this.startClimb(u, w); return true; }
        this.moveEntityToward(u, a.x, a.y, dt);
        return true;
    },

    // V11.2: wall access from any direction. The ladder tile is chosen on the SOLDIER'S side of the barrier whenever
    // that side has open ground (the plain nearest tile could lie across the wall, sending the soldier the long way
    // round or leaving it pushing against the barrier), and must be walkable: straight line first, else a real route.
    // The choice is kept for a moment so it cannot flip from frame to frame. Nothing ever passes through a wall tile.
    pickWallAccess(w, pts, u) {
        if (pts.length === 1) return pts[0];
        if (u._mountPt && u._mountWall === w.id && this.elapsedTime - (u._mountPtAt || 0) < 1.5 && pts.some(p => p.x === u._mountPt.x && p.y === u._mountPt.y)) return u._mountPt;
        const o = this.wallOrientation(w);
        let side = pts;
        if (o === 'h') { const s = Math.sign(u.y - w.y); const same = pts.filter(p => Math.abs(p.y - w.y) > 8 && Math.sign(p.y - w.y) === s); if (same.length) side = same; }
        else if (o === 'v') { const s = Math.sign(u.x - w.x); const same = pts.filter(p => Math.abs(p.x - w.x) > 8 && Math.sign(p.x - w.x) === s); if (same.length) side = same; }
        let pick = null;
        for (const p of side) { if (this.navLineClear(u, u.x, u.y, p.x, p.y)) { pick = p; break; } }
        if (!pick) {
            for (const p of side.concat(pts.filter(q => !side.includes(q)))) {
                const path = this.navFindPath(u, u.x, u.y, p.x, p.y, 3000);
                if (path && path.length && Math.hypot(path[path.length - 1][0] - p.x, path[path.length - 1][1] - p.y) < 20) { pick = p; break; }
            }
        }
        if (!pick) pick = side[0];
        u._mountPt = pick; u._mountWall = w.id; u._mountPtAt = this.elapsedTime;
        return pick;
    },

    // pass: only the way up — the soldier keeps his mount order and walks on along the wall, without taking a position here
    startClimb(u, w, pass = false) {
        u.wallWalk = pass;
        if (pass) {
            u.onWall = w.id; u.mountSlot = null; u._mountT = 0;
            u.climbT = u.climbTotal = CLIMB_TIME;
            u.climbFrom = { x: u.x, y: u.y }; u.climbTo = { x: w.x, y: w.y };
            u.angle = Math.atan2(w.y - u.y, w.x - u.x);
            u.vx = 0; u.vy = 0; u._fs = 0;
            if (u.nav) u.nav.path = null;
            return true;
        }
        this.validateWallOccupants(w);
        let slot = 0;
        const taken = new Set(w.occupants.map(id => { const o = this.getEntityById(id); return o ? o.mountSlot : -1; }));
        while (taken.has(slot) && slot < WALL_SLOTS) slot++;
        if (slot >= WALL_SLOTS) { u.state = 'idle'; u.targetId = null; return false; }
        w.occupants.push(u.id);
        u.onWall = w.id;
        u.mountSlot = slot;
        u._mountT = 0;
        u.climbT = CLIMB_TIME;
        u.climbTotal = CLIMB_TIME;
        u.climbFrom = { x: u.x, y: u.y };
        u.climbTo = this.wallSlotPos(w, slot);
        u.angle = Math.atan2(u.climbTo.y - u.y, u.climbTo.x - u.x);
        u.state = 'idle'; u.targetId = null; u.targetPos = null;
        u.vx = 0; u.vy = 0; u._fs = 0;
        if (u.nav) u.nav.path = null;
        if (this.isWorldPointVisible(u.x, u.y)) sfx.playRadioAck('select');
        return true;
    },

    // ------------------------------------------------------------------ walking along the walls (owner request, V15) --
    // Finished player wall sections that touch each other form one walkway. A mount order uses it: a soldier on a wall walks
    // over to the target section, a soldier on the ground climbs up where it is nearest IN TOTAL (ground + wall), so a corner
    // is reached from inside over its neighbour instead of around the outside. Sections with a turret or two soldiers can be
    // passed; a gate interrupts the walkway. While passing: `wallWalk` = true, `onWall` = the section underfoot, no position
    // taken (`mountSlot` null) — elevated like anyone on a wall.
    isWallTop(e) { return !!e && e.category === 'building' && e.type === 'wall' && e.faction === 'player' && !e.underConstruction && !e._removed && !e.ruined; },

    // every section connected to `w`: id -> { d: sections to walk, next: id of the next one toward w }; + ways up from the ground
    wallTopField(w) {
        const v = (this.wallVersion || 0) + ':' + (this.navVersion || 0);
        if (!this._wallFields || this._wallFields.v !== v) this._wallFields = { v, m: new Map() };
        let F = this._wallFields.m.get(w.id);
        if (F) return F;
        F = { map: new Map([[w.id, { d: 0, next: null, w }]]), goals: null };
        for (const [id, n] of F.map) {   // a Map grows while it is iterated: breadth first
            const c = Math.floor(n.w.x / TILE_SIZE), r = Math.floor(n.w.y / TILE_SIZE);
            for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
                const o = this.wallTiles.get((r + dr) * MAP_COLS + c + dc);
                if (o && !F.map.has(o.id) && this.isWallTop(o)) F.map.set(o.id, { d: n.d + 1, next: id, w: o });
            }
        }
        this._wallFields.m.set(w.id, F);
        return F;
    },

    // where a soldier on the ground should climb up to reach `w`: { id: section, x, y: ground tile } or null (too far away yet /
    // no way found: the direct approach below). One bounded flood over the ground, kept for a while.
    wallEntryPlan(u, w) {
        const key = w.id + ':' + (this.wallVersion || 0);
        const P = u._wallPlan;
        if (P && P.key === key && this.elapsedTime < P.until && (!P.id || this.isWallTop(this.getEntityById(P.id)))) return P.id ? P : null;
        const cols = MAP_COLS, sc = Math.floor(u.x / TILE_SIZE), sr = Math.floor(u.y / TILE_SIZE);
        let best = null;
        if (Math.hypot(u.x - w.x, u.y - w.y) < 40 * TILE_SIZE) {
            const F = this.wallTopField(w);
            if (!F.goals) {
                F.goals = new Map();
                for (const [id, n] of F.map) for (const p of this.wallAccessPoints(n.w, null)) {
                    const i = Math.floor(p.y / TILE_SIZE) * cols + Math.floor(p.x / TILE_SIZE), g = F.goals.get(i);
                    if (!g || g.d > n.d) F.goals.set(i, { d: n.d, id });
                }
            }
            const pass = (c, r) => c >= 0 && r >= 0 && c < cols && r < MAP_ROWS && this.navPassable(r * cols + c, u, false);
            // buckets of tenths of a tile: a plain Dijkstra flood without a heap
            const dist = new Map([[sr * cols + sc, 0]]), buckets = [[sr * cols + sc]];
            for (let b = 0, seen = 0; b < buckets.length && seen < 6000; b++) {
                if (best && b / 10 >= best.t) break;
                for (const i of buckets[b] || []) {
                    if (dist.get(i) !== b) continue;
                    seen++;
                    const c = i % cols, r = (i - c) / cols, g = F.goals.get(i);
                    if (g && (!best || b / 10 + g.d + (g.d ? 0.5 : 0) < best.t)) best = { t: b / 10 + g.d + (g.d ? 0.5 : 0), id: g.id, x: c * TILE_SIZE + 16, y: r * TILE_SIZE + 16 };
                    for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
                        if ((!dc && !dr) || !pass(c + dc, r + dr) || (dc && dr && (!pass(c + dc, r) || !pass(c, r + dr)))) continue;
                        const j = (r + dr) * cols + c + dc, nd = b + (dc && dr ? 14 : 10), od = dist.get(j);
                        if (od !== undefined && od <= nd) continue;
                        dist.set(j, nd); (buckets[nd] = buckets[nd] || []).push(j);
                    }
                }
            }
        }
        u._wallPlan = best ? { key, id: best.id, x: best.x, y: best.y, until: this.elapsedTime + 8 } : { key, id: null, until: this.elapsedTime + 1.5 + (u.id % 10) * 0.1 };
        return best ? u._wallPlan : null;
    },

    // one frame along the walkway toward section `w` (state 'mount' while standing on a wall)
    walkWallTop(u, w, dt) {
        const cur = this.getEntityById(u.onWall), node = this.isWallTop(cur) ? this.wallTopField(w).map.get(cur.id) : null;
        if (!node) { this.dismountFromWall(u, w); if (u.wallExit) this.walkToWallExit(u, dt); return true; }   // not connected: down, over the ground, up again
        this.leaveWallSlot(u, cur);
        const next = node.next ? this.getEntityById(node.next) : null;
        let goal = next, slot = 0;
        if (!next) {
            this.validateWallOccupants(w);
            const taken = new Set(w.occupants.map(id => { const o = this.getEntityById(id); return o ? o.mountSlot : -1; }));
            while (taken.has(slot) && slot < WALL_SLOTS) slot++;
            if (slot >= WALL_SLOTS) { u.state = 'idle'; u.targetId = null; return false; }   // settleOnWall finds another place
            goal = this.wallSlotPos(w, slot);
        }
        if (this.wallTopStep(u, goal, next, dt)) {
            w.occupants.push(u.id);
            u.mountSlot = slot; u.wallWalk = false; u._fs = 0; u._mountT = 0;
            u.state = 'idle'; u.targetId = null; u.targetPos = null;
            return true;
        }
        if (!u.unarmed) this.autoEngage(u, dt, false);   // fires on the move at what is in range
        return true;
    },

    leaveWallSlot(u, cur) {
        if (u.wallWalk) return;
        const i = cur.occupants ? cur.occupants.indexOf(u.id) : -1;
        if (i !== -1) cur.occupants.splice(i, 1);
        u.wallWalk = true; u.mountSlot = null;
    },
    // moves a soldier on the walkway toward `goal` (`next` = the section it belongs to, null = a position on this one):
    // true when he has arrived at a position
    wallTopStep(u, goal, next, dt) {
        const v = Math.max(40, (u.speed || 90) * 0.9), dx = goal.x - u.x, dy = goal.y - u.y, d = Math.hypot(dx, dy), k = Math.min(1, v * dt / (d || 1));
        u.x += dx * k; u.y += dy * k;
        u.vx = 0; u.vy = 0; u._fs = v;   // walking animation
        if (d > 1) u.angle = Math.atan2(dy, dx);
        if (!next) return k >= 1;
        if (Math.floor(u.x / TILE_SIZE) === Math.floor(next.x / TILE_SIZE) && Math.floor(u.y / TILE_SIZE) === Math.floor(next.y / TILE_SIZE)) u.onWall = next.id;
        return false;
    },

    // The way DOWN follows the same rule: when this section has no open ground on the destination's side of the walls (a
    // corner, seen from inside the base) the soldier walks to the nearest section that has. { id, x, y: ground tile, to }
    // or null = climb down right here.
    wallExitFor(u, w, to) {
        const reg = this.isWallTop(w) ? this.zombieRegionAt(to.x, to.y) : 0;   // region label = ground connected without crossing walls
        if (!reg) return null;
        const own = (n) => this.wallAccessPoints(n, to).filter(p => this.zombieRegionAt(p.x, p.y) === reg);
        let best = null;
        for (const [id, n] of this.wallTopField(w).map) {
            if (best && n.d * TILE_SIZE >= best.t) break;
            for (const p of own(n.w)) {
                const t = n.d * TILE_SIZE + Math.hypot(p.x - to.x, p.y - to.y);
                if (!best || t < best.t) best = { t, id, x: p.x, y: p.y };
            }
            if (!n.d && best) break;   // open ground right here: down at once
        }
        return best && { id: best.id, x: best.x, y: best.y, to: { x: to.x, y: to.y } };
    },
    walkToWallExit(u, dt) {
        const X = u.wallExit, cur = this.getEntityById(u.onWall), end = this.getEntityById(X.id);
        const node = this.isWallTop(cur) && this.isWallTop(end) ? this.wallTopField(end).map.get(cur.id) : null;
        if (!node) { u.wallExit = null; this.dismountFromWall(u, X.to); return; }   // the walkway changed: look again
        this.leaveWallSlot(u, cur);
        const next = node.next ? this.getEntityById(node.next) : null;
        if (next) { this.wallTopStep(u, next, next, dt); if (!u.unarmed) this.autoEngage(u, dt, false); return; }
        this.climbDownTo(u, { x: X.x, y: X.y });
    },

    // stopped (or the place was taken) halfway along: the nearest free position on this wall, else down to the ground
    settleOnWall(u) {
        const cur = this.getEntityById(u.onWall);
        if (this.isWallTop(cur)) for (const n of this.wallTopField(cur).map.values()) {
            if (!this.isMountableWall(n.w) || this.wallFreeSlots(n.w, u) <= 0) continue;
            u.state = 'mount'; u.targetId = n.w.id;
            return;
        }
        this.dismountFromWall(u, null);
    },

    // Climbing up or down: the unit is carried between its two points (returns true while in transit)
    updateClimb(u, dt) {
        if (!(u.climbT > 0)) return false;
        u.climbT = Math.max(0, u.climbT - dt);
        const total = u.climbTotal || CLIMB_TIME;
        const k = 1 - u.climbT / total;
        if (u.climbFrom && u.climbTo) {
            u.x = u.climbFrom.x + (u.climbTo.x - u.climbFrom.x) * k;
            u.y = u.climbFrom.y + (u.climbTo.y - u.climbFrom.y) * k;
        }
        if (u.climbT === 0) { if (u.climbTo) { u.x = u.climbTo.x; u.y = u.climbTo.y; } u.climbFrom = null; u.climbTo = null; u.climbTotal = 0; return false; }
        return true;
    },

    // Step down from a wall onto the access tile nearest the place we are heading for
    dismountFromWall(u, toward) {
        const w = this.getEntityById(u.onWall);
        u.wallExit = null;
        if (w && toward) {
            const X = this.wallExitFor(u, w, toward);
            if (X && X.id !== w.id) { u.wallExit = X; return; }   // walkToWallExit takes him there first
            if (X) { this.leaveWallSlot(u, w); this.climbDownTo(u, { x: X.x, y: X.y }); return; }
        }
        if (w && w.occupants) { const i = w.occupants.indexOf(u.id); if (i !== -1) w.occupants.splice(i, 1); }
        let pts = w ? this.wallAccessPoints(w, toward || u) : [];
        let dest = pts[0];
        if (!dest) {
            const c = Math.floor(u.x / TILE_SIZE), r = Math.floor(u.y / TILE_SIZE);
            const i = this.navNearestPassable(c, r, u, false, 3);
            dest = i >= 0 ? { x: (i % MAP_COLS) * TILE_SIZE + 16, y: Math.floor(i / MAP_COLS) * TILE_SIZE + 16 } : { x: u.x, y: u.y + 24 };
        }
        this.climbDownTo(u, dest);
    },
    climbDownTo(u, dest) {
        u.onWall = null; u.mountSlot = null; u.wallWalk = false; u.wallExit = null; u._fs = 0;
        u.climbFrom = { x: u.x, y: u.y };
        u.climbTo = dest;
        u.climbTotal = CLIMB_TIME * 0.75;
        u.climbT = u.climbTotal;
    },

    // A wall section fell: anyone on it drops to the ground, a mounted turret collapses
    onWallDestroyed(w) {
        // soldiers just passing over the section fall with those who stand on it
        for (const u of this.entities) if (u.wallWalk && u.onWall === w.id) { u.wallWalk = false; u.wallExit = null; (w.occupants = w.occupants || []).push(u.id); }
        if (w.occupants && w.occupants.length) {
            const taken = [];
            for (const id of w.occupants.slice()) {
                const u = this.getEntityById(id);
                if (!u || u.onWall !== w.id) continue;
                u.onWall = null; u.mountSlot = null; u.climbT = 0; u.climbFrom = null; u.climbTo = null;
                const spot = this.findEjectSpot(w, taken, taken.length);
                taken.push(spot);
                u.x = spot.x; u.y = spot.y;
                u.hp = Math.max(1, u.hp - Math.round(u.maxHp * 0.1));
                this.spawnImpactParticles(u.x, u.y, '#8b949e', 4);
            }
            this.showRadio(`⚠ WALL SECTION DESTROYED — ${w.occupants.length} SOLDIER(S) FELL TO THE GROUND!`);
            w.occupants.length = 0;
        }
        if (w.mountedTurret) {
            const t = this.getEntityById(w.mountedTurret);
            w.mountedTurret = null;
            if (t && !t._removed) {
                this.showRadio('💥 WALL-MOUNTED TURRET COLLAPSED WITH ITS WALL!');
                this.killEntity(t, 'collapse');
            }
        }
        this._navCheckT = 0;
    },

    // A finished wall section under the cursor that can take a turret
    findMountableWallAt(wx, wy) {
        let best = null, bd = 18;
        this.forEachInRadius(wx, wy, 24 + MAX_ENTITY_RADIUS, (e) => {
            if (!this.isMountableWall(e)) return;
            if (this.validateWallOccupants(e) > 0) return;
            const d = Math.hypot(e.x - wx, e.y - wy);
            if (d < bd) { bd = d; best = e; }
        });
        return best;
    },

    // Drag path for walls / gates: straight along the dominant axis, with an L-bend when the drag clearly turned
    dragBuildPath(start, endX, endY) {
        const dx = endX - start.x, dy = endY - start.y;
        const nx = Math.round(Math.abs(dx) / TILE_SIZE), ny = Math.round(Math.abs(dy) / TILE_SIZE);
        const sx = dx >= 0 ? TILE_SIZE : -TILE_SIZE, sy = dy >= 0 ? TILE_SIZE : -TILE_SIZE;
        const horizFirst = nx >= ny;
        const major = Math.min(24, horizFirst ? nx : ny);
        const minor = (horizFirst ? ny : nx) >= 2 ? Math.min(24 - major, horizFirst ? ny : nx) : 0;
        const tiles = [];
        let x = start.x, y = start.y;
        tiles.push({ x, y, orient: horizFirst ? 'h' : 'v' });
        for (let i = 0; i < major; i++) {
            if (horizFirst) x += sx; else y += sy;
            tiles.push({ x, y, orient: horizFirst ? 'h' : 'v' });
        }
        if (minor > 0) tiles[tiles.length - 1].orient = 'x';
        for (let i = 0; i < minor; i++) {
            if (horizFirst) y += sy; else x += sx;
            tiles.push({ x, y, orient: horizFirst ? 'v' : 'h' });
        }
        return tiles;
    }
});
