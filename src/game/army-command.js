'use strict';
// Formation System Additions (owner checklist): ARMY COMMAND CENTER
// ---------------------------------------------------------------------------------------------------------------
// BUILDING_DEFS.armycmd (3x3, engineer menu [9], unlocked by the Technology-Tree research 'army1' = Organized Army I)
// raises whole ARMIES in the player's own formations:
//   - BLUEPRINT = any custom formation of the Formation Editor library. Every slot says which troop stands there: a
//     SPECIFIC TROOPS role is raised as exactly that unit, a GENERAL role as its default (ARMY_DEFAULT_TROOP). HAVOC
//     slots are skipped — Marines only come from the Battalion HQ.
//   - DEPLOY: pick a blueprint on the ARMY COMMAND screen (#army-modal), click the gathering place (hold R turns the
//     front). The army record keeps its OWN snapshot of the blueprint, so later edits never disturb it.
//   - PRODUCTION: every finished Army Command Center raises one unit at a time through its ordinary `queue` (entry
//     `isArmy`), paid when that unit starts, at (1 - ARMY.discount) of its normal price, in its normal build time and
//     with its normal requirements (Armory troops, population; aircraft need a finished Airbase and start there).
//     Nothing is lost while it has to wait: the order shows why and goes on by itself. Several centres share the work.
//   - Each unit walks to ITS slot (`army.slots[i].uid`, unit field `armyId`) with the slot's stance, and the army fills
//     the first empty squad slot [1]-[6] (kept up to date: new members, units that rode in a vehicle).
//   - FORMATION PER ARMY: with one army selected, moves and the hold-R preview use that army's formation
//     (`formationKeyFor`), not the global one. Picking LINE / WEDGE / ... switches only that army (`army.formKey`).
//   - RESTOCK: the survivors go back to their slots at the chosen place, the army returns to its own formation and the
//     missing troops are raised again at the same reduced price. Moving an army moves its gathering place along, so
//     replacements always walk to where the army went last.
// Saved: `game.armies`, `game.nextArmyId`, `unit.armyId` and the queue entries. Screen / targeting state is transient.
const ARMY = {
    max: 6,              // armies at once (= squad slots)
    discount: 0.10,      // every unit costs this much less than training it one by one
    hazmat: { scrap: 35, fuel: 15, time: 1.5 },   // a sealed suit on top of the soldier's price (the Hazmat Squad's surcharge per head)
    tick: 0.25,
    groups: 9   // V15: hotkeyed squad slots (squads themselves are unlimited — squad-groups.js)
};
// what a GENERAL role is raised as (SPECIFIC TROOPS roles carry their own unit)
const ARMY_DEFAULT_TROOP = {
    any: { type: 'rifleman' }, infantry: { type: 'rifleman' }, vehicle: { type: 'humvee', veh: true }, armor: { type: 'stryker', veh: true },
    air: { type: 'blackhawk', veh: true }, supply: { type: 'supplytruck', veh: true }
};
const ARMY_EXAMPLE = {
    name: 'STRIKE TEAM', spacing: 1, pace: 'together', face: true,
    slots: [
        { c: 0, r: -1, role: 'humvee', stance: 'normal' },
        { c: -2, r: -1, role: 'shotgunner', stance: 'normal' }, { c: 2, r: -1, role: 'shotgunner', stance: 'normal' },
        { c: -1, r: 1, role: 'rifleman', stance: 'normal' }, { c: 1, r: 1, role: 'rifleman', stance: 'normal' },
        { c: -3, r: 1, role: 'rifleman', stance: 'normal' }, { c: 3, r: 1, role: 'rifleman', stance: 'normal' },
        { c: 0, r: 2, role: 'medic', stance: 'hold' }
    ]
};
const ARMY_NAV_PROBE = { faction: 'player' };   // "any soldier of the player" for ground checks
const isArmyFormKey = (k) => typeof k === 'string' && k.startsWith('army:');

defineGameMethods({
    // ------------------------------------------------------------------ lookups ----------------------------------
    armyById(id) { return (this.armies || []).find(a => a.id === id) || null; },
    // the one army ALL these units belong to (null: none, or a mixed selection)
    armyOfUnits(units) {
        if (!this.armies || !this.armies.length || !units || !units.length) return null;
        const id = units[0].armyId;
        if (!id || !units.every(u => u.armyId === id)) return null;
        return this.armyById(id);
    },
    // the formation these units move in: their army's own one, otherwise the formation bar's
    formationKeyFor(units) {
        const a = this.armyOfUnits(units);
        if (this.shieldWalls && this.shieldWalls.length && units.length && units[0].sw && units.every(u => u.sw === units[0].sw) && this.shieldWallOf(units[0])) return 'shieldwall';   // owner request (V15)
        if (!a) return this.squadFormationKey(units) || this.activeFormation;   // V15: a squad moves in the formation it last used
        if (isCustomFormKey(a.formKey) && !this.customFormDef(a.formKey)) a.formKey = null;   // that custom formation was deleted
        return a.formKey || 'army:' + a.id;
    },
    currentFormationKey() { return this.formationKeyFor(this.getSelectedMobileForces()); },   // V15: squads have their own formation too

    armyCentres() {
        return this.nonZombieEntities().filter(e => e.type === 'armycmd' && e.category === 'building' && e.faction === 'player' && !e.underConstruction && !e.ruined && !e._removed);
    },
    // which unit a blueprint slot is raised as: { type, veh, hz } — null for a HAVOC slot
    armySlotSpec(role) {
        const r = FORM_ROLE[role];
        if (r && r.unit) return { type: r.unit, veh: !!VEHICLE_DEFS[r.unit], hz: !!r.hz };
        const d = ARMY_DEFAULT_TROOP[role];
        return d ? { type: d.type, veh: !!d.veh, hz: false } : null;
    },
    // price, time and requirements of one army unit (the normal definition, 10% cheaper)
    armyUnitDef(type, veh, hz) {
        const d = veh ? VEHICLE_DEFS[type] : UNIT_DEFS[type];
        if (!d) return null;
        const full = { scrap: (d.scrap || 0) + (hz ? ARMY.hazmat.scrap : 0), fuel: (d.fuel || 0) + (hz ? ARMY.hazmat.fuel : 0) };
        return {
            name: (hz ? 'Hazmat ' : '') + d.name, shortLabel: (hz ? 'HZ ' : '') + (d.shortLabel || type.toUpperCase()), full,
            scrap: Math.round(full.scrap * (1 - ARMY.discount)), fuel: Math.round(full.fuel * (1 - ARMY.discount)),
            pop: d.pop || 0, buildTime: (d.buildTime || 0) + (hz ? ARMY.hazmat.time : 0),
            armory: !!d.requiresArmory || !!hz, airbase: !!d.isAir
        };
    },
    // totals of a blueprint (or of an army's missing slots)
    armyBill(specs) {
        const t = { n: 0, scrap: 0, fuel: 0, fullScrap: 0, fullFuel: 0, pop: 0, time: 0, armory: false, airbase: false, list: new Map() };
        for (const s of specs) {
            const d = s && s.type ? this.armyUnitDef(s.type, s.veh, s.hz) : null;
            if (!d) continue;
            t.n++; t.scrap += d.scrap; t.fuel += d.fuel; t.fullScrap += d.full.scrap; t.fullFuel += d.full.fuel; t.pop += d.pop; t.time += d.buildTime;
            t.armory = t.armory || d.armory; t.airbase = t.airbase || d.airbase;
            const k = (s.hz ? 'hz:' : '') + s.type, e = t.list.get(k) || { n: 0, d, type: s.type, veh: !!s.veh, hz: !!s.hz };
            e.n++; t.list.set(k, e);
        }
        return t;
    },
    // every living unit of the player: id -> { e, field } (field = standing in the world, not aboard / parked)
    armyLive() {
        const m = new Map();
        // (a unit aboard a vehicle / train or inside a building carries `_removed` — it is out of the world, not gone)
        const add = (e, field) => { if (!e || (field && e._removed) || !(e.hp > 0)) return; m.set(e.id, { e, field }); if (e.passengers) e.passengers.forEach(p => add(p, false)); };
        for (const e of this.entities) {
            if (e.faction !== 'player') continue;
            if (e.category === 'unit' || e.category === 'vehicle') add(e, true);
            else if (e.category === 'traincar') (e.passengers || []).forEach(p => add(p, false));
            else if (e.type === 'airbase') (e.storedHelis || []).concat(e.storedPlanes || []).forEach(a => add(a, false));
            else if (e.category === 'building' && Array.isArray(e.passengers)) e.passengers.forEach(p => add(p, false));   // owner request (V15 additions): in training; V15: resting in Barracks Housing
        }
        return m;
    },
    armyCount(a) { let n = 0, total = 0; for (const s of a.slots) if (s.type) { total++; if (s.uid) n++; } return { n, total }; },
    armyField(a, live) { const L = live || this.armyLive(); return a.slots.filter(s => s.uid && L.has(s.uid) && L.get(s.uid).field).map(s => L.get(s.uid).e); },
    armyPrune(a, live) {
        for (const s of a.slots) if (s.uid) { const r = live.get(s.uid); if (!r || r.e.armyId !== a.id) s.uid = null; }
    },
    armyMissing(a) { return a.slots.filter(s => s.type && !s.uid); },

    // ------------------------------------------------------------------ deploy / restock / disband ---------------
    deployArmy(def, x, y, facing) {
        if (!this.armies) { this.armies = []; this.nextArmyId = 1; }
        const fail = (msg) => { sfx.playRadioAck('alert'); this.showRadio(msg); return null; };
        if (!this.armyCentres().length) return fail('AN OPERATIONAL ARMY COMMAND CENTER IS NEEDED TO RAISE AN ARMY.');
        if (this.armies.length >= ARMY.max) return fail(`ALL ${ARMY.max} ARMIES ARE IN USE — DISBAND ONE FIRST.`);
        const slots = def.slots.map(s => Object.assign({ type: null, veh: false, hz: false, uid: null }, this.armySlotSpec(s.role) || {}));
        if (!slots.some(s => s.type)) return fail('THIS BLUEPRINT HAS NO TROOPS AN ARMY COMMAND CENTER CAN RAISE.');
        const id = Math.max(this.nextArmyId || 1, 1 + Math.max(0, ...this.armies.map(a => a.id)));
        this.nextArmyId = id + 1;
        let name = def.name, k = 2;
        while (this.armies.some(a => a.name === name)) name = this.cleanFormName(def.name.slice(0, CUSTOM_FORM.nameMax - 3) + ' ' + k++);
        const snap = JSON.parse(JSON.stringify(def));
        snap.armyId = id; snap.name = name;
        const p = this.armyGround(x, y) || { x, y };
        const a = { id, name, def: snap, slots, group: null, x: p.x, y: p.y, facing: typeof facing === 'number' ? facing : 0, formKey: null, fill: true, paused: false, why: '', had: 0 };
        a.group = this.nextFreeGroupSlot();   // V15: squads are unlimited — the lowest free one (1–9 first, so it gets a hotkey when one is free)
        this.armies.push(a);
        const b = this.armyBill(slots);
        sfx.playRadioAck('confirm');
        this.showRadio(`⚑ RAISING ARMY "${name}": ${b.n} UNITS${a.group ? ` → SQUAD [${a.group}]` : ' (NO FREE SQUAD SLOT — SELECT IT ON THE ARMY COMMAND SCREEN)'}.`);
        this.armyWork();
        this.armyChanged();
        return a;
    },
    // the nearest open ground to a chosen gathering place (null = nothing open near it)
    armyGround(x, y) {
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        if (c < 4 || r < 2 || c >= MAP_COLS - 4 || r >= MAP_ROWS - 4) return null;
        if (!this.navBlocked || this.navPassable(r * MAP_COLS + c, ARMY_NAV_PROBE, false)) return { x, y };
        const i = this.navNearestPassable(c, r, ARMY_NAV_PROBE, false, 6);
        return i >= 0 ? { x: (i % MAP_COLS) * TILE_SIZE + 16, y: Math.floor(i / MAP_COLS) * TILE_SIZE + 16 } : null;
    },
    // RESTOCK: survivors re-form on their slots at (x, y), the army's own formation is back, the losses are raised again
    restockArmy(a, x = a.x, y = a.y, facing = a.facing) {
        if (!a || !this.armies.includes(a)) return false;
        const live = this.armyLive();
        this.armyPrune(a, live);
        const miss = this.armyMissing(a).length;
        if (miss && !this.armyCentres().length) { sfx.playRadioAck('alert'); this.showRadio('AN OPERATIONAL ARMY COMMAND CENTER IS NEEDED TO RESTOCK AN ARMY.'); return false; }
        const p = this.armyGround(x, y) || { x: a.x, y: a.y };
        a.x = p.x; a.y = p.y; a.facing = facing; a.formKey = null; a.paused = false; a.why = '';
        a.fill = miss > 0;
        this.armyFormUp(a, this.armyField(a, live));
        sfx.playRadioAck('confirm');
        this.showRadio(miss ? `⚑ RESTOCKING "${a.name}": ${miss} REPLACEMENT${miss > 1 ? 'S' : ''} ORDERED, SURVIVORS RE-FORMING.` : `⚑ "${a.name}" IS RE-FORMING (NO LOSSES TO REPLACE).`);
        this.syncArmyGroup(a, live);
        this.armyWork();
        this.armyChanged();
        return true;
    },
    // every army with losses, each where it is now (the building's one-click button)
    restockAllArmies() {
        const live = this.armyLive();
        const list = (this.armies || []).filter(a => { this.armyPrune(a, live); return this.armyMissing(a).length > 0 && (!a.fill || a.paused); });
        if (!list.length) { sfx.playRadioAck('alert'); this.showRadio('NO ARMY HAS LOSSES TO REPLACE.'); return 0; }
        let n = 0;
        for (const a of list) if (this.restockArmy(a)) n++;
        if (n > 1) this.showRadio(`⚑ RESTOCKING ${n} ARMIES WHERE THEY STAND.`);
        return n;
    },
    toggleArmyPause(a) {
        if (!a || !a.fill) return false;
        a.paused = !a.paused; a.why = '';
        sfx.playRadioAck('select');
        this.showRadio(a.paused ? `⚑ "${a.name}": NO MORE TROOPS WILL BE STARTED UNTIL YOU RESUME.` : `⚑ "${a.name}": RAISING TROOPS AGAIN.`);
        this.armyWork();
        this.armyChanged();
        return true;
    },
    // the army ends; its troops stay on the map as an ordinary squad, a unit still in production is refunded
    disbandArmy(a) {
        const i = (this.armies || []).indexOf(a);
        if (i < 0) return false;
        for (const b of this.entities) {
            if (b.type !== 'armycmd' || !b.queue) continue;
            for (let k = b.queue.length - 1; k >= 0; k--) if (b.queue[k].isArmy && b.queue[k].armyId === a.id) this.cancelQueuedProduction(b, k);
        }
        this.armies.splice(i, 1);
        for (const { e } of this.armyLive().values()) if (e.armyId === a.id) delete e.armyId;
        sfx.playRadioAck('select');
        this.showRadio(`⚑ ARMY "${a.name}" DISBANDED — ITS TROOPS STAY AS AN ORDINARY SQUAD.`);
        this.armyWork();   // the centre is free for the next army
        this.armyChanged();
        return true;
    },
    askDisbandArmy(a) {
        if (!a) return;
        const c = this.armyCount(a);
        this.showConfirmDialog({ title: 'DISBAND ARMY', danger: true, lines: [`Disband "${a.name}" (${c.n}/${c.total} units)?`, 'Its troops stay on the map as an ordinary squad, but the army can no longer be restocked.'],
            buttons: [{ label: 'DISBAND', cls: 'danger', action: () => this.disbandArmy(a) }, { label: 'CANCEL', cancel: true, action: () => {} }] });
    },
    armyChanged() {
        this._formCache = null;
        this.renderControlGroupsBar();
        this.syncFormationButtons();
        this.updateSelectionUI();
        this.refreshArmyScreen();
    },

    // ------------------------------------------------------------------ formation of an army ---------------------
    // slot assignment for an army's own formation: every member keeps ITS slot (no reshuffling)
    armyAssign(def, units) {
        const a = this.armyById(def.armyId), slotOf = new Map();
        if (a) units.forEach(u => { const i = a.slots.findIndex(s => s.uid === u.id); if (i >= 0) slotOf.set(u.id, i); });
        return { slotOf, extra: units.filter(u => !slotOf.has(u.id)) };
    },
    armySlotWorld(def, i, x, y, facing) {
        const s = def.slots[i], own = this.armyById(def.armyId), st = own && FORM_SPACING[own.spc], sp = st ? Math.max(FORM_SPACING_RULES.minPx, st.px * def.spacing) : CUSTOM_FORM.worldSpacing * def.spacing, fx = Math.cos(facing), fy = Math.sin(facing);
        const lat = s.c * sp, dep = -s.r * sp;
        return { x: x - fy * lat + fx * dep, y: y + fx * lat + fy * dep };
    },
    // send these members to their places around the army's gathering point
    armyFormUp(a, units) {
        if (!units.length) return;
        const key = this.formationKeyFor(units);
        if (!isArmyFormKey(key)) {   // the player switched this army to another formation: they line up in that one
            const all = this.armyField(a), pts = this.computeFormationPositions(all, a.x, a.y, a.facing);
            this.issueOrders(units, (u) => { const p = pts[all.indexOf(u)]; return p ? { kind: 'move', x: p.x, y: p.y } : null; }, false);
            return;
        }
        const pace = this.formationPace(a.def, units);
        this.issueOrders(units, (u) => {
            const i = a.slots.findIndex(s => s.uid === u.id);
            if (i < 0) return null;
            const w = this.armySlotWorld(a.def, i, a.x, a.y, a.facing);
            const p = this.computeFormationPositions([u], w.x, w.y, a.facing)[0];   // one unit: snapped to passable ground
            return { kind: 'move', x: p.x, y: p.y, form: { name: a.name, stance: a.def.slots[i].stance, face: a.def.face ? a.facing : null, pace: (!u.canFly && pace > 0 && u.speed > pace) ? pace : 0 } };
        }, false);
    },
    // a move order for (most of) an army: its gathering place follows, replacements walk there
    noteArmyMove(units, x, y, heading) {
        const a = this.armyOfUnits(units);
        if (!a || units.length * 2 < this.armyField(a).length) return;
        a.x = x; a.y = y;
        if (typeof heading === 'number') a.facing = heading;
    },
    // right-click with an Army Command Center selected: the army being raised gathers there instead
    moveArmyRally(x, y) {
        const a = (this.armies || []).find(o => o.fill);
        if (!a) { sfx.playRadioAck('alert'); this.showRadio('NO ARMY IS BEING RAISED — OPEN ARMY COMMAND [E] TO DEPLOY ONE.'); return false; }
        const p = this.armyGround(x, y);
        if (!p) { sfx.playRadioAck('alert'); this.showRadio('CHOOSE OPEN GROUND FOR THE ARMY TO GATHER.'); return false; }
        a.x = p.x; a.y = p.y;
        this.armyFormUp(a, this.armyField(a));
        this.pings.push({ x: p.x, y: p.y, color: '#7ee787', life: 0.6 });
        sfx.playRadioAck('confirm');
        this.showRadio(`⚑ "${a.name}" NOW GATHERS HERE.`);
        this.armyChanged();
        return true;
    },

    // ------------------------------------------------------------------ squads -----------------------------------
    // keeps the army's squad slot equal to its members in the field
    syncArmyGroup(a, live) {
        if (!a.group) return;
        const L = live || this.armyLive();
        const ids = a.slots.filter(s => s.uid && L.has(s.uid)).map(s => s.uid);   // V15 fix: members aboard a vehicle / inside a building stay in the squad
        const cur = this.controlGroups[a.group] || [];
        if (cur.length === ids.length && ids.every((id, i) => cur[i] === id)) return;
        this.controlGroups[a.group] = ids;
        this.renderControlGroupsBar();
    },
    // Ctrl+number: an army moved to another slot takes it along; anything else assigned there releases the slot
    armyGroupAssigned(slot, units) {
        if (!this.armies || !this.armies.length) return;
        const own = this.armyOfUnits(units);
        for (const a of this.armies) if (a !== own && a.group === slot) a.group = null;
        if (own && units.length === this.armyField(own).length) {
            if (own.group && own.group !== slot) this.controlGroups[own.group] = [];
            own.group = slot;
        } else if (own && own.group === slot) own.group = null;
    },
    armyOfGroup(slot) { return (this.armies || []).find(a => a.group === slot) || null; },
    selectArmy(a) {
        const units = a ? this.armyField(a) : [];
        if (!units.length) { sfx.playRadioAck('alert'); this.showRadio('THIS ARMY HAS NO TROOPS IN THE FIELD.'); return false; }
        this.closeArmyScreen(true);
        this.selectedIds.clear();
        units.forEach(u => this.selectedIds.add(u.id));
        this.panCameraToWorld(units.reduce((s, u) => s + u.x, 0) / units.length, units.reduce((s, u) => s + u.y, 0) / units.length);
        sfx.playRadioAck('select');
        this.updateSelectionUI();
        return true;
    },

    // ------------------------------------------------------------------ production -------------------------------
    updateArmies(dt) {
        this._armyT = (this._armyT || 0) + dt;
        if (this._armyT < ARMY.tick) return;
        this._armyT = 0;
        if (this.armies && this.armies.length) {
            const live = this.armyLive();
            let changed = false;
            for (const a of this.armies) {
                this.armyPrune(a, live);
                const c = this.armyCount(a);
                if (c.n !== a.had) {
                    if (c.n === 0 && a.had > 0 && !a.fill) this.showRadio(`⚑ ARMY "${a.name}" HAS BEEN WIPED OUT — RESTOCK IT AT AN ARMY COMMAND CENTER.`);
                    a.had = c.n; changed = true;
                }
                this.syncArmyGroup(a, live);
                if (a.fill && c.n === c.total) {
                    a.fill = false; a.paused = false; a.why = ''; changed = true;
                    if (a.formKey) this.armyFormUp(a, this.armyField(a, live).filter(u => u.state === 'idle' && !(u.orders && u.orders.length)));   // a LINE / WEDGE grew while troops arrived
                    sfx.playRadioAck('confirm');
                    this.showRadio(`⚑ ARMY "${a.name}" IS AT FULL STRENGTH (${c.total} UNITS)${a.group ? ` — SQUAD [${a.group}]` : ''}.`);
                }
            }
            this.armyWork();
            if (changed) { this.renderControlGroupsBar(); this.syncFormationButtons(); }
        }
        if (this.armyOpen) this.refreshArmyScreen();
    },
    // every idle centre starts the next unit
    armyWork() {
        if (!this.armies || !this.armies.some(a => a.fill && !a.paused)) return;
        for (const b of this.armyCentres()) {
            let guard = 0;
            while (b.queue.length === 0 && guard++ < 1000 && this.armyStartNext(b)) { /* Instant Troop Production empties the queue at once: go on */ }
        }
    },
    armyStartNext(b) {
        const busy = new Set();
        for (const e of this.entities) if (e.type === 'armycmd' && e.queue) for (const q of e.queue) if (q.isArmy) busy.add(q.armyId + ':' + q.slot);
        for (const a of this.armies) {
            if (!a.fill || a.paused) continue;
            // ground troops in fill order, aircraft last (they would only burn fuel waiting for the others)
            const order = a.slots.map((s, i) => i).filter(i => a.slots[i].type && !a.slots[i].uid && !busy.has(a.id + ':' + i));
            order.sort((p, q) => (this.armyIsAir(a.slots[p]) - this.armyIsAir(a.slots[q])) || p - q);
            let why = '';
            for (const i of order) {
                const s = a.slots[i], d = this.armyUnitDef(s.type, s.veh, s.hz);
                if (d.armory && !this.hasCompletedBuilding('armory')) { why = why || `${d.name.toUpperCase()} NEEDS AN ARMORY`; continue; }   // the others can still be raised
                if (d.airbase && !this.hasCompletedBuilding('airbase')) { why = why || `${d.name.toUpperCase()} NEEDS AN AIRBASE`; continue; }
                if (this.popUsed + d.pop > this.popMax) { a.why = `COMMAND LIMIT ${this.popUsed}/${this.popMax} POP — BUILD HOUSING`; return false; }
                const pay = this.payBlockAt(b, d.scrap, d.fuel);
                if (pay) { a.why = pay === 'nostorage' ? 'THE COMMAND CENTER HAS NO STORAGE CONNECTION' : `NEEDS ${d.scrap} SCRAP${d.fuel ? ` / ${d.fuel} OIL` : ''} FOR ${d.shortLabel}`; return false; }
                if (!this.spendAt(b, d.scrap, d.fuel)) return false;
                a.why = '';
                b.queue.push({ unitType: s.type, isVehicle: !!s.veh, isBattalion: false, isArmy: true, hz: !!s.hz, armyId: a.id, slot: i, progress: 0, totalTime: d.buildTime });
                if (this.cheatOn('instantProduction')) this.flushProductionQueue(b);
                this.recalcPopulation();
                if (this.selectedIds.has(b.id)) this.updateSelectionUI();
                return true;
            }
            a.why = why;
        }
        return false;
    },
    armyIsAir(s) { return s.veh && VEHICLE_DEFS[s.type] && VEHICLE_DEFS[s.type].isAir ? 1 : 0; },
    // a unit comes off the line (spawnQueuedItem): into its slot, its squad and on its way
    spawnArmyUnit(bld, item, k = 0) {
        let x = bld.x + (Math.random() - 0.5) * 8 + (k ? (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 24 : 0), y = bld.y + bld.radius + 22;
        if (item.isVehicle && VEHICLE_DEFS[item.unitType].isAir) {   // aircraft take off from the nearest Airbase
            const ab = this.entities.filter(e => e.type === 'airbase' && e.faction === 'player' && !e.underConstruction && !e._removed).sort((p, q) => Math.hypot(p.x - bld.x, p.y - bld.y) - Math.hypot(q.x - bld.x, q.y - bld.y))[0];
            if (ab) { x = ab.x; y = ab.y + ab.radius + 22; }
        }
        const u = item.isVehicle ? this.createVehicle(item.unitType, x, y) : this.createUnit(item.unitType, x, y);
        if (item.hz) this.makeHazmat(u);
        const a = this.armyById(item.armyId), s = a && a.slots[item.slot];
        if (s && !s.uid) {
            s.uid = u.id; u.armyId = a.id;
            this.armyFormUp(a, [u]);
            this.syncArmyGroup(a);
        }
        return u;
    },
    // x on the production chip: refunded like any order, and the army waits for RESUME instead of ordering it again
    armyItemCancelled(item) {
        const a = this.armyById(item.armyId);
        if (a) { a.paused = true; a.why = ''; }
        return a;
    },

    // ------------------------------------------------------------------ choosing the gathering place -------------
    // what: { mode: 'deploy', formId } | { mode: 'restock', armyId }
    startArmyPlacement(what) {
        const def = this.armyPlaceDef(what);
        if (!def) return false;
        this.closeArmyScreen(true);
        this.cancelPendingAction();
        this.targetingMode = 'army_rally';
        this._armyPlace = what; this._armyAngle = null;
        sfx.playRadioAck('select');
        this.showRadio(what.mode === 'restock' ? `⚑ CLICK WHERE "${def.name}" SHOULD RE-FORM (HOLD R: TURN THE FRONT).` : `⚑ CLICK WHERE "${def.name}" SHOULD GATHER (HOLD R: TURN THE FRONT).`);
        this.updateCommandGrid();
        return true;
    },
    armyPlaceDef(what = this._armyPlace) {
        if (!what) return null;
        if (what.mode === 'restock') { const a = this.armyById(what.armyId); return a ? a.def : null; }
        return this.formDefById(what.formId);
    },
    armyPlaceFacing(x, y) {
        if (typeof this._armyAngle === 'number') return this._armyAngle;
        const w = this._armyPlace;
        if (w && w.mode === 'restock') { const a = this.armyById(w.armyId); if (a) return a.facing; }
        const b = this.armyCentres().sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0];
        return b ? Math.atan2(y - b.y, x - b.x) : -Math.PI / 2;
    },
    confirmArmyPlacement(x, y) {
        const w = this._armyPlace, def = this.armyPlaceDef(w);
        if (!def) { this.targetingMode = null; this._armyPlace = null; return false; }
        if (!this.armyGround(x, y)) { sfx.playRadioAck('alert'); this.showRadio('CHOOSE OPEN GROUND FOR THE ARMY TO GATHER.'); return false; }
        const facing = this.armyPlaceFacing(x, y);
        this.targetingMode = null; this._armyPlace = null; this._armyAngle = null; if (this.rot) this.rot.held = false;
        this.pings.push({ x, y, color: '#7ee787', life: 0.7 });
        const ok = w.mode === 'restock' ? this.restockArmy(this.armyById(w.armyId), x, y, facing) : !!this.deployArmy(def, x, y, facing);
        this.updateSelectionUI();
        return ok;
    },

    // ------------------------------------------------------------------ map overlay ------------------------------
    renderArmyOverlay(ctx) {
        if (this.targetingMode === 'army_rally') {
            const def = this.armyPlaceDef();
            if (def) {
                const rotating = this.rotationActive() && this.rot.kind === 'army';
                const p = rotating ? this.rot.anchor : this.mouseWorld, f = this.armyPlaceFacing(p.x, p.y), ok = !!this.armyGround(p.x, p.y);
                this.drawArmyShape(ctx, def, p.x, p.y, f, null, ok ? 1 : 0.35);
                ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = !ok ? '#f85149' : (rotating ? '#ffd166' : '#7ee787');
                ctx.fillText(ok ? `⚑ ${def.name} · ${rotating ? 'RELEASE R TO KEEP THIS FRONT' : 'HOLD R: TURN THE FRONT'} · CLICK: CONFIRM · Q: CANCEL` : 'NO OPEN GROUND HERE', p.x - 130, p.y - 70);
            }
        }
        if (!this.armies || !this.armies.length) return;
        const centre = [...this.selectedIds].some(id => { const e = this.getEntityById(id); return e && e.type === 'armycmd'; });
        for (const a of this.armies) {
            if (!a.fill) continue;
            if (!centre && !a.slots.some(s => s.uid && this.selectedIds.has(s.uid))) continue;
            const filled = new Set(); a.slots.forEach((s, i) => { if (s.uid || !s.type) filled.add(i); });
            this.drawArmyShape(ctx, a.def, a.x, a.y, a.facing, filled, 0.6);
            const c = this.armyCount(a);
            ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = 'rgba(126, 231, 135, 0.9)';
            ctx.fillText(`⚑ ${a.name} ${c.n}/${c.total}`, a.x + 9, a.y - 12);
        }
    },
    // slots of a blueprint on the map; `filled` (army being raised): only the open places are drawn, dashed
    drawArmyShape(ctx, def, x, y, facing, filled, alpha) {
        ctx.save();
        ctx.globalAlpha = alpha; ctx.lineWidth = 1.5;
        def.slots.forEach((s, i) => {
            if (filled && filled.has(i)) return;
            const spec = this.armySlotSpec(s.role);
            if (!spec) return;
            const p = this.armySlotWorld(def, i, x, y, facing), r = spec.veh ? 13 : 6;
            ctx.strokeStyle = (FORM_STANCES[s.stance] || FORM_STANCES.normal).col; ctx.fillStyle = 'rgba(63, 185, 80, 0.18)';
            ctx.setLineDash(filled ? [3, 3] : []);
            ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(facing) * (r + 4), p.y + Math.sin(facing) * (r + 4)); ctx.stroke();
        });
        // flag at the gathering point + the front
        ctx.strokeStyle = '#e6edf3'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y + 2); ctx.lineTo(x, y - 18); ctx.stroke();
        ctx.fillStyle = '#3fb950'; ctx.beginPath(); ctx.moveTo(x, y - 18); ctx.lineTo(x + 12, y - 14); ctx.lineTo(x, y - 9); ctx.fill();
        const L = 48, ex = x + Math.cos(facing) * L, ey = y + Math.sin(facing) * L;
        ctx.strokeStyle = '#7ee787'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey);
        ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(facing - 0.5) * 10, ey - Math.sin(facing - 0.5) * 10);
        ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(facing + 0.5) * 10, ey - Math.sin(facing + 0.5) * 10); ctx.stroke();
        ctx.restore();
    },

    // ------------------------------------------------------------------ selection card & commands ----------------
    armyStatusText(a) {
        const c = this.armyCount(a);
        if (a.fill && a.paused) return 'PAUSED';
        if (a.fill) return a.why ? 'WAITING: ' + a.why : (this.armyCentres().length ? 'RAISING TROOPS' : 'WAITING: NO ARMY COMMAND CENTER');
        return c.n === c.total ? 'FULL STRENGTH' : (c.n ? `${c.total - c.n} LOST — RESTOCK IT` : 'WIPED OUT — RESTOCK IT');
    },
    armyStatusParts(ent) {
        if (ent.type === 'armycmd' && ent.category === 'building' && ent.faction === 'player' && !ent.underConstruction) return this.armyListParts();
        const a = ent.armyId ? this.armyById(ent.armyId) : null;
        if (!a) return [];
        const c = this.armyCount(a);
        return [`<span style="color:#7ee787">⚑ ${a.name} ${c.n}/${c.total}<span class="xd"> · ${this.armyStatusText(a)}</span></span>`];
    },
    armyListParts() {
        const list = this.armies || [];
        return [`<span style="color:#7ee787">⚑ ARMIES: ${list.length}/${ARMY.max}</span>`].concat(
            list.map(a => { const c = this.armyCount(a); return `<span style="color:${a.fill ? (a.why || a.paused ? '#ffa657' : '#79c0ff') : (c.n < c.total ? '#f85149' : '#8b949e')}">${a.name} ${c.n}/${c.total}<span class="xd"> · ${this.armyStatusText(a)}</span></span>`; }));
    },
    armyGridSig() {
        const n = this.armyCentres().length;
        if (!this.armies || !this.armies.length) return '|am' + n;
        return '|am' + n + ':' + this.armies.map(a => { const c = this.armyCount(a); return a.id + ':' + c.n + (a.fill ? (a.paused ? 'p' : 'f') : ''); }).join(',');
    },
    armyBuildingSlots(blds, place) {
        const list = this.armies || [], live = this.armyLive();
        list.forEach(a => this.armyPrune(a, live));
        const lossy = list.filter(a => this.armyMissing(a).length && (!a.fill || a.paused));
        place(0, {
            icon: 'army_cmd', cat: 'tactical', label: 'ARMY COMMAND', hotkey: 'E',
            title: 'Army Command', cost: `${this.formLib().length} blueprint(s) · ${list.length}/${ARMY.max} armies`,
            desc: 'Opens the Army Command screen: pick one of your formations as the blueprint, deploy it as an army, and manage the armies you have — select, restock, pause or disband them.',
            action: () => this.openArmyScreen(blds[0].id)
        });
        const bill = this.armyBill(lossy.flatMap(a => this.armyMissing(a)));
        place(1, {
            icon: 'army_restock', cat: 'support', label: lossy.length ? `RESTOCK ALL (${bill.n})` : 'RESTOCK ALL', hotkey: 'R',
            title: 'Restock every army with losses',
            cost: lossy.length ? `${bill.n} replacement(s): ${bill.scrap} Scrap, ${bill.fuel} Oil · ${bill.pop} Pop — paid one by one` : 'No army has losses',
            desc: 'Every army that lost troops goes back into its own formation where it stands, and the missing troops are raised and sent to it. To re-form an army somewhere else, select it and use RESTOCK [0].',
            disabled: !lossy.length,
            action: () => this.restockAllArmies()
        });
        const filling = list.filter(a => a.fill);
        if (filling.length) {
            const allPaused = filling.every(a => a.paused);
            place(2, {
                icon: allPaused ? 'army_deploy' : 'army_pause', cat: 'control', label: allPaused ? 'RESUME ARMY' : 'PAUSE ARMY', hotkey: 'P',
                title: allPaused ? 'Go on raising troops' : 'Pause after the unit in production', cost: filling.map(a => a.name).join(', '),
                desc: 'Pausing starts no further troops (nothing more is paid) until you resume. The unit in production is still finished. Right-click the ground to move the gathering place of the army being raised.',
                active: allPaused,
                action: () => { filling.forEach(a => { if (a.paused === allPaused) this.toggleArmyPause(a); }); }
            });
        }
    },
    // an army selected in the field: RESTOCK
    armyCommandSlots(selected, place) {
        const a = this.armyOfUnits(selected);
        if (!a) return;
        this.armyPrune(a, this.armyLive());
        const miss = this.armyMissing(a), b = this.armyBill(miss), centre = this.armyCentres().length > 0;
        place(15, {
            icon: 'army_restock', cat: 'support', label: miss.length ? `RESTOCK (${miss.length})` : 'RE-FORM ARMY', hotkey: '0',
            title: miss.length ? `Restock "${a.name}"` : `Re-form "${a.name}"`,
            cost: miss.length ? (centre ? `${b.n} replacement(s): ${b.scrap} Scrap, ${b.fuel} Oil · ${b.pop} Pop — paid one by one` : 'No operational Army Command Center') : 'No losses — puts everyone back on their slot',
            desc: 'Click where the army should re-form (hold R turns its front): the survivors go back to their own slots, the army returns to the formation it was raised in, and the Army Command Center raises the missing troops and sends them there. If you move the army meanwhile, the replacements follow it.',
            active: this.targetingMode === 'army_rally',
            disabled: miss.length > 0 && !centre,
            action: () => this.startArmyPlacement({ mode: 'restock', armyId: a.id })
        });
    },

    // ------------------------------------------------------------------ ARMY COMMAND screen ----------------------
    bindArmyScreen() {
        const modal = document.getElementById('army-modal');
        if (!modal || modal.dataset.bound) return;
        modal.dataset.bound = '1';
        const on = (id, fn) => { const b = document.getElementById(id); if (b) b.addEventListener('click', (e) => { e.stopPropagation(); if (!b.disabled) fn(); }); };
        on('btn-am-close', () => this.closeArmyScreen());
        on('btn-am-edit', () => this.armyEditBlueprint(false));
        on('btn-am-new', () => this.armyEditBlueprint(true));
        on('btn-am-example', () => this.armyAddExample());
        on('btn-am-deploy', () => { if (this._armyUi && this._armyUi.formId) this.startArmyPlacement({ mode: 'deploy', formId: this._armyUi.formId }); });
        modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeArmyScreen(); });
        document.getElementById('am-forms').addEventListener('click', (e) => {
            const it = e.target.closest && e.target.closest('.fe-item');
            if (it) { this._armyUi.formId = it.dataset.id; sfx.playRadioAck('select'); this.refreshArmyScreen(true); }
        });
        document.getElementById('am-armies').addEventListener('click', (e) => {
            const b = e.target.closest && e.target.closest('[data-act]');
            if (!b || b.disabled) return;
            const a = this.armyById(+b.dataset.id);
            if (!a) return;
            if (b.dataset.act === 'select') this.selectArmy(a);
            else if (b.dataset.act === 'here') this.restockArmy(a);
            else if (b.dataset.act === 'place') this.startArmyPlacement({ mode: 'restock', armyId: a.id });
            else if (b.dataset.act === 'pause') this.toggleArmyPause(a);
            else if (b.dataset.act === 'disband') this.askDisbandArmy(a);
        });
    },
    openArmyScreen(bldId, formId) {
        if (!this.running || this.homeOpen || this.gameOver) return false;
        const modal = document.getElementById('army-modal');
        if (!modal) return false;
        this.bindArmyScreen();
        if (this.tacOpen) this.closeTacticalMap();
        if (this.formEdOpen) this.closeFormationEditor(true);
        this.closeFormationMenu(); this.closeControlPanel();
        this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach(k => { this.keys[k] = false; });
        const lib = this.formLib(), prev = formId || (this._armyUi && this._armyUi.formId);
        this._armyUi = { bld: typeof bldId === 'number' ? bldId : null, formId: lib.some(d => d.id === prev) ? prev : (lib.find(d => d.slots.length) || lib[0] || { id: null }).id, sig: null };
        this.armyOpen = true;
        modal.style.display = 'flex';
        sfx.playRadioAck('select');
        this.refreshArmyScreen(true);
        return true;
    },
    closeArmyScreen(silent = false) {
        const modal = document.getElementById('army-modal');
        if (modal) modal.style.display = 'none';
        if (!this.armyOpen) return false;
        this.armyOpen = false;
        if (!silent) sfx.playRadioAck('select');
        return true;
    },
    // into the Formation Editor and (on CLOSE) back here
    armyEditBlueprint(fresh) {
        const back = (this._armyUi && this._armyUi.bld) || true, id = this._armyUi ? this._armyUi.formId : null;
        if (!this.openFormationEditor(fresh ? null : id)) return;
        this._feBack = back;
        if (fresh && this.feDef() && this.feDef().slots.length) this.feNew();
    },
    armyAddExample() {
        const lib = this.formLib();
        if (lib.length >= CUSTOM_FORM.maxForms) return;
        const d = this.sanitizeFormDef(ARMY_EXAMPLE);
        lib.push(d); this.formLibSave();
        this._armyUi.formId = d.id;
        sfx.playRadioAck('confirm');
        this.refreshArmyScreen(true);
    },
    armyTimeText(sec) { const s = Math.round(sec); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} MIN` : `${s} S`; },
    // rebuilt only when something shown changed; the progress bar of the unit in production is moved in place
    refreshArmyScreen(force = false) {
        if (!this.armyOpen) return;
        const ui = this._armyUi, lib = this.formLib(), armies = this.armies || [], centres = this.armyCentres();
        const pay = centres.find(b => b.id === ui.bld) || centres[0] || null;
        const avail = pay ? this.resAvailAt(pay) : { scrap: 0, fuel: 0 };
        const def = this.formDefById(ui.formId);
        const bill = def ? this.armyBill(def.slots.map(s => this.armySlotSpec(s.role))) : null;
        const inProd = new Map();
        for (const b of centres) for (const q of b.queue) if (q.isArmy) inProd.set(q.armyId, q);
        const fit = (n) => this.infiniteResources ? '∞' : Math.floor(n);
        const status = `${armies.length}/${ARMY.max} ARMIES · ${centres.length ? centres.length + ' COMMAND CENTER' + (centres.length > 1 ? 'S' : '') + ' WORKING' : 'NO OPERATIONAL COMMAND CENTER'} · CONNECTED STORAGE: ${fit(avail.scrap)} SCRAP / ${fit(avail.fuel)} OIL · POP ${this.popUsed}/${this.popMax}`;
        const st = document.getElementById('am-status');
        if (st.textContent !== status) st.textContent = status;
        const sig = JSON.stringify([this._formLibVer || 0, lib.length, ui.formId, centres.length, this.popUsed, this.popMax, this.hasCompletedBuilding('armory'), this.hasCompletedBuilding('airbase'),
            armies.map(a => [a.id, a.name, a.fill, a.paused, a.why, a.group, a.slots.map(s => s.uid ? 1 : 0).join(''), inProd.has(a.id) ? inProd.get(a.id).unitType : ''])]);
        if (force || sig !== ui.sig) {
            ui.sig = sig;
            this.buildArmyForms(lib, ui, def);
            this.buildArmyDetails(def, bill, centres, armies);
            this.buildArmyCards(armies, centres, inProd);
        }
        document.querySelectorAll('#am-armies [data-prod]').forEach(f => { const q = inProd.get(+f.dataset.prod); f.style.width = q ? `${Math.min(100, q.progress / q.totalTime * 100)}%` : '0%'; });
    },
    amEl(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; },
    amChips(list, host) {
        for (const t of list.values()) {
            const c = this.amEl('span', 'am-chip' + (t.hz ? ' hz' : '')), role = FORM_ROLES.find(r => r.unit === t.type && !!r.hz === t.hz);
            const im = document.createElement('img'); im.src = uiIconURL(role ? role.icon : 'generic'); im.className = 'px-ico'; im.alt = ''; im.draggable = false;
            c.appendChild(im); c.appendChild(this.amEl('span', '', `${t.n}× ${t.d.shortLabel}`));
            c.title = `${t.d.name}: ${t.d.scrap} Scrap${t.d.fuel ? `, ${t.d.fuel} Oil` : ''} each (normally ${t.d.full.scrap}${t.d.full.fuel ? ` / ${t.d.full.fuel}` : ''})`;
            host.appendChild(c);
        }
    },
    buildArmyForms(lib, ui, def) {
        const fl = document.getElementById('am-forms'); fl.innerHTML = '';
        lib.forEach(d => {
            const b = this.amEl('button', 'fe-item' + (d.id === ui.formId ? ' selected' : '')); b.dataset.id = d.id;
            const t = this.armyBill(d.slots.map(s => this.armySlotSpec(s.role)));
            b.appendChild(this.amEl('span', 'fi-name', d.name));
            b.appendChild(this.amEl('span', 'fi-n', t.n ? `${t.n} UNITS · ${t.scrap} / ${t.fuel}` : 'EMPTY'));
            fl.appendChild(b);
        });
        if (!lib.length) fl.appendChild(this.amEl('div', 'am-note', 'No blueprints yet. NEW opens the Formation Editor, EXAMPLE adds a ready-made strike team.'));
        const full = lib.length >= CUSTOM_FORM.maxForms;
        document.getElementById('btn-am-edit').disabled = !def;
        document.getElementById('btn-am-new').disabled = full;
        document.getElementById('btn-am-example').disabled = full;
    },
    buildArmyDetails(def, bill, centres, armies) {
        document.getElementById('am-name').textContent = def ? def.name : 'CHOOSE A BLUEPRINT';
        const comp = document.getElementById('am-comp'); comp.innerHTML = '';
        if (bill) this.amChips(bill.list, comp);
        const info = document.getElementById('am-info'); info.innerHTML = '';
        const line = (t, cls) => info.appendChild(this.amEl('div', 'am-line' + (cls ? ' ' + cls : ''), t));
        if (bill && bill.n) {
            line(`COST: ${bill.scrap} SCRAP / ${bill.fuel} OIL — ${Math.round(ARMY.discount * 100)}% OFF (NORMALLY ${bill.fullScrap} / ${bill.fullFuel})`, 'good');
            line(`${bill.n} UNITS · ${bill.pop} POP · ABOUT ${this.armyTimeText(bill.time)} WITH ONE COMMAND CENTER`);
            line('Each unit is paid when it is started, so you can begin before you have the full price.', 'dim');
            const gen = [...new Set(def.slots.filter(s => ARMY_DEFAULT_TROOP[s.role]).map(s => s.role))];
            if (gen.length) line('General slots are raised as: ' + gen.map(r => `${FORM_ROLE[r].label} → ${this.armyUnitDef(ARMY_DEFAULT_TROOP[r].type, ARMY_DEFAULT_TROOP[r].veh).shortLabel}`).join(', ') + '. Use SPECIFIC TROOPS in the editor to choose the exact unit.', 'dim');
            const hx = def.slots.filter(s => !this.armySlotSpec(s.role)).length;
            if (hx) line(`${hx} HAVOC slot(s) stay empty: Marines only come from the Battalion HQ.`, 'warn');
            if (bill.armory && !this.hasCompletedBuilding('armory')) line('Some of these troops need an Armory. They wait until one is finished.', 'warn');
            if (bill.airbase && !this.hasCompletedBuilding('airbase')) line('The aircraft need an Airbase. They wait until one is finished.', 'warn');
            if (this.popUsed + bill.pop > this.popMax) line(`Command limit: ${bill.pop} Pop needed, ${Math.max(0, this.popMax - this.popUsed)} free. The rest waits for more housing.`, 'warn');
        } else line(def ? 'This blueprint has no slots an Army Command Center can fill. EDIT it and place some troops.' : 'Draw a formation in the Formation Editor: it is the blueprint of your army.', 'dim');
        const dep = document.getElementById('btn-am-deploy');
        dep.disabled = !bill || !bill.n || !centres.length || armies.length >= ARMY.max;
        dep.title = armies.length >= ARMY.max ? `All ${ARMY.max} armies are in use — disband one first` : (centres.length ? 'Choose where the army gathers; its troops are then raised one by one' : 'No operational Army Command Center');
        this.drawArmyBlueprint(def);
    },
    buildArmyCards(armies, centres, inProd) {
        const el = (...x) => this.amEl(...x), al = document.getElementById('am-armies'), top = al.scrollTop;
        al.innerHTML = '';
        if (!armies.length) al.appendChild(el('div', 'am-note', 'No armies yet. Choose a blueprint and press DEPLOY ARMY.'));
        armies.forEach(a => {
            const c = this.armyCount(a), miss = this.armyMissing(a), mb = this.armyBill(miss), q = inProd.get(a.id);
            const card = el('div', 'am-card' + (a.fill ? ' fill' : (miss.length ? ' loss' : '')));
            const h = el('div', 'am-ch'); h.appendChild(el('span', 'am-cn', '⚑ ' + a.name)); h.appendChild(el('span', 'am-cs', `${a.group ? `SQUAD [${a.group}] · ` : ''}${c.n}/${c.total}`)); card.appendChild(h);
            const bar = el('div', 'am-bar'), f = el('div', 'am-bar-f'); f.style.width = `${c.total ? c.n / c.total * 100 : 0}%`; bar.appendChild(f); card.appendChild(bar);
            card.appendChild(el('div', 'am-st' + (a.fill && (a.why || a.paused) ? ' warn' : ''), this.armyStatusText(a)));
            if (q) { const pb = el('div', 'am-bar prod'), pf = el('div', 'am-bar-f'); pf.dataset.prod = a.id; pb.appendChild(pf); card.appendChild(el('div', 'am-st', `IN PRODUCTION: ${this.queueDefOf(q).name.toUpperCase()}`)); card.appendChild(pb); }
            if (miss.length) { const m = el('div', 'am-comp'); this.amChips(mb.list, m); card.appendChild(m); card.appendChild(el('div', 'am-st dim', `MISSING ${mb.n}: ${mb.scrap} SCRAP / ${mb.fuel} OIL`)); }
            const row = el('div', 'am-btns');
            const btn = (act, label, title, dis, cls) => { const b = el('button', 'tactical-btn' + (cls ? ' ' + cls : ''), label); b.dataset.act = act; b.dataset.id = a.id; b.title = title; b.disabled = !!dis; row.appendChild(b); };
            const noC = miss.length > 0 && !centres.length;
            btn('select', 'SELECT', 'Select this army and go to it', !c.n);
            if (a.fill) btn('pause', a.paused ? 'RESUME' : 'PAUSE', a.paused ? 'Go on raising its troops' : 'Start no further troops for this army until you resume');
            if (!a.fill || a.paused) btn('here', miss.length ? 'RESTOCK HERE' : 'RE-FORM', miss.length ? 'Survivors re-form where the army stands; the missing troops are raised and sent there' : 'Everyone goes back to their own slot', noC, 'go');
            btn('place', miss.length ? 'RESTOCK AT…' : 'RE-FORM AT…', 'The same, at a place you click on the map (hold R turns the front)', noC);
            btn('disband', 'DISBAND', 'Ends the army; its troops stay as an ordinary squad', false, 'danger');
            card.appendChild(row);
            al.appendChild(card);
        });
        al.scrollTop = top;
    },
    // the blueprint with the real unit sprites on their slots (front = up)
    drawArmyBlueprint(def) {
        const cv = document.getElementById('am-canvas');
        if (!cv) return;
        const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#0c1210'; ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = '#16211c'; ctx.lineWidth = 1;
        for (let x = 20; x < W; x += 20) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
        for (let y = 20; y < H; y += 20) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
        ctx.fillStyle = 'rgba(242, 204, 96, 0.8)'; ctx.font = '14px VT323, monospace'; ctx.textAlign = 'center'; ctx.fillText('▲ FRONT ▲', W / 2, 13); ctx.textAlign = 'start';
        if (!def || !def.slots.length) return;
        const sp = CUSTOM_FORM.worldSpacing * def.spacing;
        const cs = def.slots.map(s => s.c), rs = def.slots.map(s => s.r);
        const c0 = (Math.min(...cs) + Math.max(...cs)) / 2, r0 = (Math.min(...rs) + Math.max(...rs)) / 2;
        const k = Math.min(1.6, (W - 60) / ((Math.max(...cs) - Math.min(...cs)) * sp + 40), (H - 60) / ((Math.max(...rs) - Math.min(...rs)) * sp + 40));
        def.slots.forEach((s) => {
            const x = W / 2 + (s.c - c0) * sp * k, y = H / 2 + 6 + (s.r - r0) * sp * k, spec = this.armySlotSpec(s.role);
            ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
            ctx.strokeStyle = (FORM_STANCES[s.stance] || FORM_STANCES.normal).col; ctx.lineWidth = 1 / k; ctx.globalAlpha = 0.7;
            ctx.beginPath(); ctx.arc(0, 0, spec && spec.veh ? 22 : 11, 0, Math.PI * 2); if (!spec) ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
            if (spec) {
                ctx.rotate(-Math.PI / 2);
                const spr = SpriteBank[spec.veh ? 'veh_' + spec.type : (spec.hz ? 'unit_hz_' : 'unit_') + spec.type];
                if (spr) ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
                const tur = spec.veh ? SpriteBank['veh_' + spec.type + '_turret'] : null;
                if (tur) { const pv = TURRET_PIVOTS[spec.type] || { dx: 0, dy: 0 }; ctx.drawImage(tur, (pv.dx || 0) - tur.width / 2, (pv.dy || 0) - tur.height / 2); }
            }
            ctx.restore();
        });
    },

    // ------------------------------------------------------------------ session / saves --------------------------
    resetArmies() {
        this.closeArmyScreen(true);
        this.armies = []; this.nextArmyId = 1; this._armyPlace = null; this._armyAngle = null; this._armyT = 0; this._feBack = null; this._armyUi = null;
    },
    // after a load: only well-formed armies survive; members they lost meanwhile are noticed by the next tick
    armiesAfterLoad() {
        const ok = [];
        for (const a of Array.isArray(this.armies) ? this.armies : []) {
            if (!a || typeof a.id !== 'number' || !a.def || !Array.isArray(a.slots)) continue;
            const d = this.sanitizeFormDef(a.def);
            if (!d || d.slots.length !== a.slots.length || ok.some(o => o.id === a.id)) continue;
            d.armyId = a.id; a.def = d; a.name = d.name;
            a.slots = a.slots.map(s => (s && s.type && (s.veh ? VEHICLE_DEFS : UNIT_DEFS)[s.type]) ? s : { type: null, veh: false, hz: false, uid: null });
            if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) { const hq = this.getHqEntity(); a.x = hq ? hq.x : MAP_WIDTH / 2; a.y = hq ? hq.y - 160 : MAP_HEIGHT / 2; }
            ok.push(a);
        }
        this.armies = ok;
        this.nextArmyId = Math.max(+this.nextArmyId || 1, 1 + Math.max(0, ...ok.map(a => a.id)));
        const live = this.armyLive();
        for (const a of ok) { this.armyPrune(a, live); a.had = this.armyCount(a).n; }
        for (const { e } of live.values()) if (e.armyId && !this.armyById(e.armyId)) delete e.armyId;
        for (const b of this.entities) if (b.type === 'armycmd' && b.queue) b.queue = b.queue.filter(q => !q.isArmy || (this.armyById(q.armyId) && this.armyUnitDef(q.unitType, q.isVehicle, q.hz)));
        this._armyPlace = null; this._armyAngle = null; this._armyT = 0; this._feBack = null;
        this.syncFormationButtons();
    }
});
