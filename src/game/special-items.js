'use strict';
// V11: UNIVERSAL SPECIAL ITEMS — unique physical objects that are picked up, carried, equipped, dropped, stored at HQ
// and deployed again. Every item is ONE record in `this.specialItems` (the single source of truth for identity and
// ownership); the record says where the item is:
//   state 'ground'  : lies in the world as an entity of category 'item' (entId) — selectable, remembered under fog
//   state 'carried' : inside the inventory of unit / vehicle `holderId` (mirrored in `ent.itemIds` for fast lookups)
//   state 'hq'      : inside the Command Center's Special Items Storage (`this.hqItems`)
// Moving an item always changes exactly one record, so it can never exist twice. Carried items are UNEQUIPPED until
// the player equips them; an equipped item's function (e.g. radio coverage) stops the moment it leaves the inventory.
// New item types only need an entry in SPECIAL_ITEM_DEFS (compatibility, size, description, optional hooks).
const SPECIAL_ITEM_DEFS = {
    radio: {
        name: 'Radio', category: 'Special Equipment', icon: '📻', size: 1, equippable: true,
        desc: 'Portable tactical radio set. EQUIP it to make the carrier a radio operator: every location inside the carrier\'s ' +
              'own view range can be designated as artillery / cruise-missile target coordinates on the Tactical Map [TAB]. ' +
              'An unequipped radio is just cargo. Soldiers carry it; a COMBAT MECHANIC carrying one can INSTALL it on a ground vehicle ' +
              '(installed = always on; aircraft have a radio built in). Store it at HQ to hand it to someone else.',
        // who may pick it up and carry it: human infantry under the player's command
        compatible(game, ent) {
            return !!ent && ent.faction === 'player' && !ent.isAir && ent.category === 'unit';
        },
        incompatibleReason(game, ent) {
            if (!ent) return 'NO UNIT';
            if (ent.category === 'vehicle') return 'VEHICLES & AIRCRAFT NEED A COMBAT MECHANIC TO INSTALL THE RADIO (MECHANIC WITH A RADIO: INSTALL ON VEHICLE [B])';
            if (ent.category === 'building') return 'BUILDINGS CANNOT CARRY PORTABLE RADIOS';
            return 'THIS UNIT CANNOT CARRY A RADIO';
        },
        // mounted by a mechanic: any vehicle or aircraft under the player's command
        installer: 'mechanic',
        installable(game, veh) { return !!veh && veh.faction === 'player' && veh.category === 'vehicle'; }
    },
    // fire support: an A-10 gun run along a line through the designated point (airstrike.js).
    // V11.4: reusable — `usable` items show a USE button and a `status` line; the flare keeps its own cooldown
    airstrike: {
        name: 'A-10 Airstrike Flare', category: 'Reusable Fire Support', icon: '✈️', size: 1, equippable: false, usable: true,
        desc: 'Signal flare tied to a loitering A-10 Warthog. USE it and click a location: the jet rolls in from the carrier\'s side, ' +
              'and its 30mm GAU-8 cannon shreds a long strip through that point — infected, bandits, your own troops and structures alike. ' +
              'Reusable: after each strike this flare needs 60 seconds before the next one (the cooldown stays with the flare when it is ' +
              'dropped, handed over or stored at HQ). Soldiers carry it (max 2 size points).',
        status(game, rec) { return game.airstrikeStatusText(rec); },
        ready(game, rec) { return game.airstrikeCooldown(rec) <= 0; },
        compatible(game, ent) { return !!ent && ent.faction === 'player' && !ent.isAir && ent.category === 'unit'; },
        incompatibleReason(game, ent) { return ent && ent.category === 'vehicle' ? 'ONLY INFANTRY CAN CARRY AND FIRE AIRSTRIKE FLARES' : 'THIS UNIT CANNOT CARRY A FLARE'; },
        use(game, ent, rec) { return game.startAirstrikeTargeting(ent, rec); },
        useLabel: 'CALL A-10 STRIKE [N]', useIcon: 'airstrike'   // V11.6: pixel-art icon key
    }
};
const ITEM_RULES = {
    unitCapacity: 2,          // size points a soldier can carry (a Radio is 1)
    pickupReach: 12,          // px beyond the two radii
    dropRings: 7,             // search rings (≈ half a tile each) for a valid drop spot
    hqDeployRadius: 224,      // px — stored items can be deployed this far from the Command Center
    hqStoreReach: 36,         // px beyond the two radii to hand an item in at HQ
    sweepInterval: 2.0,       // s — ownership sanity sweep (orphaned items fall to the ground where they were)
    startingRadios: 5,        // Radios in HQ storage at the start of every operation (and for older saves)
    deathBeacon: 25,          // s a recovery beacon marks an item left behind by a destroyed carrier
    installReach: 18,         // px beyond the two radii a mechanic needs to mount a radio on a vehicle
    hiveFlares: 0             // A-10 Airstrike Flares lying next to the hive nearest the starting HQ — Strike Aircraft update: 3 -> 0,
                              // the flare is gone from the world (the Airbase's Strike Aircraft replaces it); only the HAVOC
                              // Commander's kit still carries one (havoc.js)
};

defineGameMethods({
    // ------------------------------------------------------------------ records ---------------------------------
    itemDef(rec) { return rec ? SPECIAL_ITEM_DEFS[rec.type] || null : null; },

    getItem(id) {
        if (id === null || id === undefined || !this.specialItems) return null;
        for (let i = 0; i < this.specialItems.length; i++) if (this.specialItems[i].id === id) return this.specialItems[i];
        return null;
    },

    createSpecialItem(type) {
        if (!SPECIAL_ITEM_DEFS[type]) return null;
        if (!this.specialItems) this.specialItems = [];
        if (!this.nextItemId) this.nextItemId = 1;
        const rec = { id: this.nextItemId++, type, state: 'hq', x: 0, y: 0, holderId: null, entId: null, equipped: false };
        this.specialItems.push(rec);
        return rec;
    },

    // Called after anything changed ownership / equipment: refresh the panels that show items and the radio cache
    markItemsChanged() {
        this._radioOpsFrame = -1;
        if (this.running) this.updateSelectionUI();
    },

    // Radios waiting in HQ storage at the start of an operation (the only source of Radios in V11)
    grantStartingItems() {
        if (!this.hqItems) this.hqItems = [];
        for (let i = 0; i < ITEM_RULES.startingRadios; i++) {
            const rec = this.createSpecialItem('radio');
            rec.state = 'hq';
            this.hqItems.push(rec.id);
        }
    },

    // ------------------------------------------------------------------ carrying rules --------------------------
    itemCapacity(ent) {
        if (!ent) return 0;
        if (ent.category === 'unit') return ITEM_RULES.unitCapacity;
        if (ent.category === 'vehicle') return Math.max(3, Math.round((ent.radius || 16) / 5));
        return 0;
    },

    itemLoad(ent) {
        let n = 0;
        // V13: a worn HAVOC suit and the kit items bound to it (Commander's Radio / flare) take no carrying space
        if (ent && ent.itemIds) for (const id of ent.itemIds) { const r = this.getItem(id); if (r && !this.havocItemLocked(r)) n += (this.itemDef(r).size || 1); }
        return n;
    },

    // Can `ent` take `rec` into its inventory? -> { ok, why }
    canCarryItem(ent, rec) {
        const def = this.itemDef(rec);
        if (!def) return { ok: false, why: 'UNKNOWN ITEM' };
        if (!def.compatible(this, ent)) return { ok: false, why: def.incompatibleReason ? def.incompatibleReason(this, ent) : 'INCOMPATIBLE UNIT' };
        if (ent.category === 'unit' && (def.size || 1) > ITEM_RULES.unitCapacity) return { ok: false, why: `${def.name.toUpperCase()} IS TOO HEAVY FOR ONE SOLDIER — USE A VEHICLE` };
        if (this.itemLoad(ent) + (def.size || 1) > this.itemCapacity(ent)) return { ok: false, why: `${ent.name.toUpperCase()} HAS NO ROOM FOR MORE SPECIAL ITEMS (${this.itemLoad(ent)}/${this.itemCapacity(ent)})` };
        return { ok: true, why: '' };
    },

    canEquipItem(ent, rec) {
        const def = this.itemDef(rec);
        if (!def || !def.equippable || !rec || rec.state !== 'carried' || rec.holderId !== ent.id) return false;
        if (rec.type === 'havoc_box' && (ent.havoc || rec.equipped)) return false;   // V13: one suit at a time
        if (ent.category === 'vehicle') return !!rec.installed;   // vehicles only run gear a mechanic installed
        return def.compatible(this, ent);
    },

    // Can mechanic `mech` mount `rec` on vehicle `veh`? -> { ok, why }
    canInstallItem(mech, rec, veh) {
        const def = this.itemDef(rec);
        if (!def || !def.installable) return { ok: false, why: 'THAT ITEM CANNOT BE INSTALLED' };
        if (!mech || mech.type !== (def.installer || 'mechanic')) return { ok: false, why: 'ONLY A COMBAT MECHANIC CAN INSTALL IT' };
        if (!rec || rec.state !== 'carried' || rec.holderId !== mech.id) return { ok: false, why: 'THE MECHANIC MUST CARRY THE ITEM' };
        if (rec.type === 'radio' && this.hasBuiltinRadio(veh)) return { ok: false, why: 'AIRCRAFT HAVE A BUILT-IN RADIO — NO INSTALLATION NEEDED' };   // V14 fix
        if (!def.installable(this, veh)) return { ok: false, why: def.installReason ? def.installReason(this, veh) : 'NOT A FRIENDLY VEHICLE OR AIRCRAFT' };   // Fabrication update: item-specific reason
        if (def.unique && (veh.itemIds || []).some(id => { const r = this.getItem(id); return r && r.type === rec.type && r.installed; })) return { ok: false, why: `${veh.name.toUpperCase()} ALREADY HAS ${def.name.toUpperCase()} INSTALLED` };
        if (this.itemLoad(veh) + (def.size || 1) > this.itemCapacity(veh)) return { ok: false, why: `${veh.name.toUpperCase()} HAS NO ROOM FOR MORE EQUIPMENT` };
        return { ok: true, why: '' };
    },

    // Removes an item record for good (a future single-use item, test set-up). V11.4: the A-10 flare no longer calls it.
    consumeItem(rec) {
        if (!rec) return false;
        const h = this.findItemHolder(rec.id);
        if (h && h.holder && h.holder.itemIds) h.holder.itemIds = h.holder.itemIds.filter(i => i !== rec.id);
        if (this.hqItems) this.hqItems = this.hqItems.filter(i => i !== rec.id);
        if (rec.state === 'ground' && rec.entId) { const e = this.getEntityById(rec.entId); if (e) this.removeEntityQuiet(e); }
        this.specialItems = this.specialItems.filter(r => r !== rec);
        if (this._selItemId === rec.id) this._selItemId = null;
        this.markItemsChanged();
        return true;
    },

    // A-10 Airstrike Flares next to the hive nearest the starting HQ (at the start). `hive` optional: the hive to use.
    grantAirstrikeFlares(hive = null) {
        if (this._flaresPlaced) return 0;
        const hq = this.getHqEntity();
        if (!hive) {
            let best = Infinity;
            for (const e of this.entities) if (e.category === 'hive' && hq) { const d = Math.hypot(e.x - hq.x, e.y - hq.y); if (d < best) { best = d; hive = e; } }
        }
        if (!hive) return 0;
        this._flaresPlaced = true;
        let n = 0;
        for (let i = 0; i < ITEM_RULES.hiveFlares; i++) {
            const rec = this.createSpecialItem('airstrike');
            const a = (i / ITEM_RULES.hiveFlares) * Math.PI * 2 + 0.6;
            if (this.spawnItemOnGround(rec, hive.x + Math.cos(a) * (hive.radius + 40), hive.y + Math.sin(a) * (hive.radius + 40), true)) n++;
        }
        return n;
    },

    // ------------------------------------------------------------------ ground items ----------------------------
    // Nearest valid spot for an item near (x, y): open ground, not inside a structure, not on another item.
    findItemDropSpot(x, y) {
        const onItem = (px, py) => this.entities.some(e => e.category === 'item' && Math.hypot(e.x - px, e.y - py) < 14);
        const okAt = (px, py) => this.isSpotWalkable(px, py, []) && !onItem(px, py) && !this.wallAtPoint(px, py);
        if (okAt(x, y)) return { x, y };
        for (let ring = 1; ring <= ITEM_RULES.dropRings; ring++) {
            const rad = ring * 16, steps = 6 + ring * 4;
            for (let k = 0; k < steps; k++) {
                const a = (k / steps) * Math.PI * 2 + ring * 0.37;
                const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
                if (okAt(px, py)) return { x: px, y: py };
            }
        }
        return null;
    },

    // Puts the item's record on the ground as an entity. Returns the entity, or null when no valid spot exists
    // (the record is left untouched so the item is never lost).
    spawnItemOnGround(rec, x, y, force = false) {
        if (!rec) return null;
        const def = this.itemDef(rec);
        let spot = this.findItemDropSpot(x, y);
        if (!spot && force) spot = { x, y };
        if (!spot) return null;
        // leaving an inventory / HQ storage
        if (rec.state === 'carried') { const h = this.findItemHolder(rec.id); if (h && h.holder && h.holder.itemIds) h.holder.itemIds = h.holder.itemIds.filter(i => i !== rec.id); }
        if (rec.state === 'hq' && this.hqItems) this.hqItems = this.hqItems.filter(i => i !== rec.id);
        if (rec.state === 'ground' && rec.entId) { const old = this.getEntityById(rec.entId); if (old) this.removeEntityQuiet(old); }
        if (rec.fabId) rec.fabId = null;   // Fabrication update: leaving the workshop's storage
        const ent = {
            id: this.nextEntityId++, category: 'item', faction: 'neutral', type: rec.type, itemId: rec.id,
            name: def ? def.name : rec.type, x: spot.x, y: spot.y, radius: 7
        };
        this.entities.push(ent);
        rec.state = 'ground'; rec.x = spot.x; rec.y = spot.y; rec.holderId = null; rec.entId = ent.id; rec.equipped = false; rec.installed = false;
        this.rememberItem(ent);
        this.markItemsChanged();
        return ent;
    },

    // An item the player's own forces put down (dropped, deployed, left by a casualty) is known to the player even
    // when nobody sees the spot any more — e.g. the only observer just died there. Without this the item would stay
    // invisible under grey fog until the area was scouted again.
    rememberItem(ent) {
        if (!ent || !this.knownStructures) return;
        const row = this.fog[Math.floor(ent.y / TILE_SIZE)];
        if (!row || !(row[Math.floor(ent.x / TILE_SIZE)] > 0)) return;
        const snap = Object.assign({}, ent);
        snap.isGhost = true;
        this.knownStructures.set(ent.id, snap);
    },

    // ------------------------------------------------------------------ pickup ----------------------------------
    // The unit has reached the ground item: take it (unequipped). First come, first served — a second unit arriving
    // finds no entity any more and its order simply ends.
    pickUpItem(ent, itemEnt) {
        if (!ent || !itemEnt || itemEnt._removed || itemEnt.category !== 'item') return false;
        const rec = this.getItem(itemEnt.itemId);
        if (!rec || rec.state !== 'ground' || rec.entId !== itemEnt.id) { this.removeEntityQuiet(itemEnt); return false; }
        const can = this.canCarryItem(ent, rec);
        if (!can.ok) { sfx.playRadioAck('alert'); this.showRadio(`❌ ${can.why}`); return false; }
        this.removeEntityQuiet(itemEnt);
        this.knownStructures.delete(itemEnt.id);
        rec.state = 'carried'; rec.holderId = ent.id; rec.entId = null; rec.equipped = false; rec.x = ent.x; rec.y = ent.y;
        if (!ent.itemIds) ent.itemIds = [];
        if (!ent.itemIds.includes(rec.id)) ent.itemIds.push(rec.id);
        sfx.playRadioAck('build');
        const def = this.itemDef(rec);
        this.showRadio(`🎒 ${ent.name.toUpperCase()} PICKED UP A ${def.name.toUpperCase()} (UNEQUIPPED — SELECT THE UNIT TO EQUIP IT).`);
        this.markItemsChanged();
        return true;
    },

    // Right-click on a ground item: the nearest compatible selected unit goes to fetch it (Shift queues the trip)
    orderPickup(units, itemEnt, queue = false) {
        const rec = this.getItem(itemEnt.itemId);
        if (!rec) return false;
        let best = null, bestD = Infinity, why = null;
        for (const u of units) {
            const can = this.canCarryItem(u, rec);
            if (!can.ok) { if (!why) why = can.why; continue; }
            const d = Math.hypot(u.x - itemEnt.x, u.y - itemEnt.y);
            if (d < bestD) { bestD = d; best = u; }
        }
        if (!best) {
            sfx.playRadioAck('alert');
            this.showRadio(`❌ ${why || 'NO SELECTED UNIT CAN CARRY THAT ITEM'}.`);
            return false;
        }
        this.issueOrders([best], { kind: 'pickup', targetId: itemEnt.id }, queue);
        this.pings.push({ x: itemEnt.x, y: itemEnt.y, color: '#d2a8ff', life: 0.7 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🎒 ${best.name.toUpperCase()} ${queue ? 'WILL PICK UP' : 'MOVING TO PICK UP'} THE ${itemEnt.name.toUpperCase()}.`);
        return true;
    },

    // per-frame handler for state 'pickup' (returns true while it owns the unit this frame)
    updatePickupOrder(ent, dt) {
        const it = this.getEntityById(ent.targetId);
        if (!it || it.category !== 'item') { ent.state = 'idle'; ent.targetId = null; return true; }
        const rec = this.getItem(it.itemId);
        if (!rec || !this.canCarryItem(ent, rec).ok) { ent.state = 'idle'; ent.targetId = null; return true; }
        if (Math.hypot(it.x - ent.x, it.y - ent.y) <= ent.radius + it.radius + ITEM_RULES.pickupReach) {
            this.pickUpItem(ent, it);
            ent.state = 'idle'; ent.targetId = null;
            return true;
        }
        this.moveEntityToward(ent, it.x, it.y, dt);
        if (!ent.unarmed) this.autoEngage(ent, dt, false);
        return true;
    },

    // ------------------------------------------------------------------ equip / unequip -------------------------
    equipItem(ent, itemId) {
        const rec = this.getItem(itemId);
        if (rec && rec.type === 'havoc_box') return this.havocEquipBox(ent, rec);   // V13: Command Pop / seat checks, becomes the stored role
        if (!rec || !ent || !this.canEquipItem(ent, rec)) { sfx.playRadioAck('alert'); this.showRadio('❌ THIS UNIT CANNOT EQUIP THAT ITEM.'); return false; }
        if (rec.equipped) return true;
        rec.equipped = true;
        sfx.playRadioAck('confirm');
        if (rec.type === 'radio') this.showRadio(`📻 ${ent.name.toUpperCase()} IS NOW A RADIO OPERATOR — OBSERVES ${Math.round(this.entityVision(ent))} PX FOR FIRE MISSIONS (TACTICAL MAP [TAB]).`);
        this.markItemsChanged();
        return true;
    },

    unequipItem(ent, itemId) {
        const rec = this.getItem(itemId);
        if (!rec || !rec.equipped) return false;
        if (rec.type === 'havoc_box') return this.havocRemove(ent);   // V13: taking the suit off = REMOVE HAVOC EQUIPMENT
        if (rec.installed) { sfx.playRadioAck('alert'); this.showRadio('🔧 INSTALLED EQUIPMENT IS ALWAYS ON — DROP IT OR STORE IT AT HQ TO REMOVE IT.'); return false; }
        rec.equipped = false;
        sfx.playRadioAck('select');
        if (rec.type === 'radio') this.showRadio(`📻 ${ent ? ent.name.toUpperCase() : 'UNIT'} UNEQUIPPED THE RADIO — NO LONGER PROVIDES OBSERVATION COVERAGE.`);
        this.markItemsChanged();
        return true;
    },

    // ------------------------------------------------------------------ drop ------------------------------------
    dropItem(ent, itemId) {
        const rec = this.getItem(itemId);
        if (!rec || !ent || rec.state !== 'carried' || rec.holderId !== ent.id) return false;
        if (this.havocItemLocked(rec)) return false;   // V13: a worn suit / the kit bound to it stays with the Marine
        const wasEquipped = rec.equipped;
        const ground = this.spawnItemOnGround(rec, ent.x + Math.cos(ent.angle || 0) * (ent.radius + 10), ent.y + Math.sin(ent.angle || 0) * (ent.radius + 10));
        if (!ground) { sfx.playRadioAck('alert'); this.showRadio('❌ NO CLEAR GROUND HERE TO DROP THE ITEM — MOVE INTO THE OPEN.'); return false; }
        ent.itemIds = (ent.itemIds || []).filter(i => i !== itemId);
        sfx.playRadioAck('select');
        this.showRadio(`🎒 ${ent.name.toUpperCase()} DROPPED THE ${ground.name.toUpperCase()}${wasEquipped ? ' (DEACTIVATED)' : ''}.`);
        this.markItemsChanged();
        return true;
    },

    // Everything a destroyed unit / vehicle carried falls to the ground next to it (one ground entity per record)
    dropItemsOnDeath(ent) {
        if (!ent || !ent.itemIds || !ent.itemIds.length) return;
        if (ent.havoc) this.havocPackForDeath(ent);   // V13: the whole HAVOC kit goes into its ONE box (nothing scattered)
        const ids = ent.itemIds.slice();
        ent.itemIds = [];
        let n = 0;
        ids.forEach((id, k) => {
            const rec = this.getItem(id);
            if (!rec || rec.state !== 'carried' || rec.holderId !== ent.id) return;
            const a = k * 2.1;
            const g = this.spawnItemOnGround(rec, ent.x + Math.cos(a) * 14, ent.y + Math.sin(a) * 14, true);
            if (!g) return;
            n++;
            // recovery beacon + ping so the item is found even in the middle of a horde
            rec.beaconUntil = this.elapsedTime + ITEM_RULES.deathBeacon;
            this.pings.push({ x: g.x, y: g.y, color: '#d2a8ff', life: 1.4, maxLife: 1.4 });
        });
        if (n && ent.faction === 'player') { sfx.playRadioAck('alert'); this.showRadio(`🎒 ${n} SPECIAL ITEM${n > 1 ? 'S' : ''} LEFT BEHIND WHERE ${ent.name.toUpperCase()} FELL (${this.formatGrid(ent.x, ent.y)}) — SEND A UNIT TO RECOVER ${n > 1 ? 'THEM' : 'IT'}.`); }
    },

    // ------------------------------------------------------------------ HQ storage ------------------------------
    storeItemInHq(ent, itemId) {
        const rec = this.getItem(itemId);
        if (!rec || rec.state !== 'carried') return false;
        if (this.havocItemLocked(rec)) return false;   // V13
        if (ent && ent.itemIds) ent.itemIds = ent.itemIds.filter(i => i !== itemId);
        if (!this.hqItems) this.hqItems = [];
        rec.state = 'hq'; rec.holderId = null; rec.entId = null; rec.equipped = false; rec.installed = false;
        if (!this.hqItems.includes(itemId)) this.hqItems.push(itemId);
        sfx.playRadioAck('build');
        this.showRadio(`🏭 ${this.itemDef(rec).name.toUpperCase()} STORED AT THE COMMAND CENTER (${this.hqItems.length} ITEM${this.hqItems.length > 1 ? 'S' : ''} IN STORAGE).`);
        this.markItemsChanged();
        return true;
    },

    // "STORE IN HQ": the unit physically walks to the Command Center (Shift appends the trip to its queue)
    orderStoreItem(ent, itemId, queue = false) {
        const hq = this.getHqEntity();
        if (!hq) { sfx.playRadioAck('alert'); this.showRadio('❌ NO COMMAND CENTER TO STORE ITEMS AT.'); return false; }
        const rec = this.getItem(itemId);
        if (!rec || rec.holderId !== ent.id) return false;
        if (this.havocItemLocked(rec)) return false;   // V13
        this.issueOrders([ent], { kind: 'storeitem', targetId: hq.id, itemId }, queue);
        this.pings.push({ x: hq.x, y: hq.y, color: '#d2a8ff', life: 0.7 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🏭 ${ent.name.toUpperCase()} ${queue ? 'WILL DELIVER' : 'DELIVERING'} THE ${this.itemDef(rec).name.toUpperCase()} TO HQ.`);
        return true;
    },

    // ------------------------------------------------------------------ mechanic installation -------------------
    // "INSTALL ON VEHICLE": the mechanic carries the radio to the vehicle / aircraft and mounts it (Shift queues it)
    orderInstallItem(mech, itemId, veh, queue = false) {
        const rec = this.getItem(itemId);
        const can = this.canInstallItem(mech, rec, veh);
        if (!can.ok) { sfx.playRadioAck('alert'); this.showRadio(`❌ ${can.why}.`); return false; }
        this.issueOrders([mech], { kind: 'install', targetId: veh.id, itemId }, queue);
        this.pings.push({ x: veh.x, y: veh.y, color: '#58a6ff', life: 0.7 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🔧 ${mech.name.toUpperCase()} ${queue ? 'WILL INSTALL' : 'MOVING TO INSTALL'} THE ${this.itemDef(rec).name.toUpperCase()} ON ${veh.name.toUpperCase()}.`);
        return true;
    },

    updateInstallOrder(ent, dt) {
        const veh = this.getEntityById(ent.targetId);
        const rec = this.getItem(ent.installItemId);
        if (!veh || !this.canInstallItem(ent, rec, veh).ok) { ent.state = 'idle'; ent.targetId = null; ent.installItemId = null; return true; }
        if (Math.hypot(veh.x - ent.x, veh.y - ent.y) <= veh.radius + ent.radius + ITEM_RULES.installReach) {
            this.installItem(ent, veh, rec);
            ent.state = 'idle'; ent.targetId = null; ent.installItemId = null;
            return true;
        }
        this.moveEntityToward(ent, veh.x, veh.y, dt);
        return true;
    },

    installItem(mech, veh, rec) {
        const can = this.canInstallItem(mech, rec, veh);
        if (!can.ok) return false;
        mech.itemIds = (mech.itemIds || []).filter(i => i !== rec.id);
        if (!veh.itemIds) veh.itemIds = [];
        veh.itemIds.push(rec.id);
        rec.holderId = veh.id; rec.state = 'carried'; rec.installed = true; rec.equipped = true; rec.x = veh.x; rec.y = veh.y;
        sfx.playRadioAck('build');
        this.spawnImpactParticles(veh.x, veh.y, '#58a6ff', 8);
        const idef = this.itemDef(rec);
        this.showRadio(`🔧 ${idef.name.toUpperCase()} INSTALLED ON ${veh.name.toUpperCase()} — ${idef.installedMsg ? idef.installedMsg(this, veh) : `IT IS NOW A RADIO OPERATOR (OBSERVES ${Math.round(this.entityVision(veh))} PX)`}.`);   // Fabrication update: per item
        this.markItemsChanged();
        return true;
    },

    // panel button / [B]: pick the vehicle on the map
    startInstallTargeting(mech, itemId) {
        const rec = this.getItem(itemId);
        if (!mech || !rec || !this.itemDef(rec).installable) return false;
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this._installItemId = rec.id; this._installMechId = mech.id;
        this.targetingMode = this.targetingMode === 'installitem' ? null : 'installitem';
        if (this.targetingMode) this.showRadio(`🔧 CLICK THE FRIENDLY ${this.itemDef(rec).installTargets || 'VEHICLE OR AIRCRAFT'} THAT SHOULD GET THE ${this.itemDef(rec).name.toUpperCase()} (RIGHT-CLICK TO CANCEL).`);
        this.updateCommandGrid();
        return true;
    },

    updateStoreItemOrder(ent, dt) {
        const hq = this.getEntityById(ent.targetId);
        const rec = this.getItem(ent.storeItemId);
        if (!hq || hq.type !== 'hq' || hq.faction !== 'player' || !rec || rec.state !== 'carried' || rec.holderId !== ent.id) {
            ent.state = 'idle'; ent.targetId = null; ent.storeItemId = null; return true;
        }
        if (Math.hypot(hq.x - ent.x, hq.y - ent.y) <= hq.radius + ent.radius + ITEM_RULES.hqStoreReach) {
            this.storeItemInHq(ent, rec.id);
            ent.state = 'idle'; ent.targetId = null; ent.storeItemId = null;
            return true;
        }
        this.moveEntityToward(ent, hq.x, hq.y, dt);
        if (!ent.unarmed) this.autoEngage(ent, dt, false);
        return true;
    },

    // HQ "DEPLOY ITEM": the item appears on valid ground within hqDeployRadius of the Command Center
    // Fabrication update: the same DEPLOY ITEM works for the Center of Fabrication's own storage (record state 'fab',
    // `rec.fabId` = the workshop) — the item appears within the same radius of THAT building
    deployItemFromHq(itemId, wx, wy) {
        const rec = this.getItem(itemId);
        const src = this.itemStoreSource(rec);
        const atHq = !!rec && rec.state === 'hq';
        const where = atHq ? 'THE COMMAND CENTER' : 'THE CENTER OF FABRICATION';
        if (!src || !rec || (atHq && (!this.hqItems || !this.hqItems.includes(itemId)))) { sfx.playRadioAck('alert'); this.showRadio(`❌ THAT ITEM IS NOT IN ${atHq || !rec ? 'HQ' : 'FABRICATION'} STORAGE.`); return false; }
        if (Math.hypot(wx - src.x, wy - src.y) > ITEM_RULES.hqDeployRadius) {
            sfx.playRadioAck('alert');
            this.showRadio(`❌ DEPLOY WITHIN ${Math.round(ITEM_RULES.hqDeployRadius / TILE_SIZE)} TILES OF ${where} (INSIDE THE RING).`);
            return false;
        }
        const ent = this.spawnItemOnGround(rec, wx, wy);
        if (!ent) { sfx.playRadioAck('alert'); this.showRadio(`❌ NO VALID GROUND THERE — CHOOSE AN OPEN SPOT NEAR ${atHq ? 'HQ' : where}.`); return false; }
        if (this.hqItems) this.hqItems = this.hqItems.filter(i => i !== itemId);
        this.pings.push({ x: ent.x, y: ent.y, color: '#d2a8ff', life: 0.8 });
        sfx.playRadioAck('confirm');
        this.showRadio(`📦 ${ent.name.toUpperCase()} DEPLOYED NEXT TO ${atHq ? 'HQ' : where} — RIGHT-CLICK IT WITH A UNIT TO PICK IT UP.`);
        this.markItemsChanged();
        return true;
    },

    // the building a stored item is deployed from: the Command Center (state 'hq') or the Center of Fabrication that
    // crafted it (state 'fab')
    itemStoreSource(rec) {
        if (!rec) return null;
        if (rec.state === 'hq') return this.getHqEntity();
        if (rec.state === 'fab') { const b = this.getEntityById(rec.fabId); return b && !b._removed && b.type === 'fabrication' && b.faction === 'player' ? b : null; }
        return null;
    },

    // ids stored in a building: the HQ's Special Items Storage, or a Center of Fabrication's finished items
    storedItemIds(bld) {
        if (!bld) return [];
        if (bld.type === 'hq') return (this.hqItems || []).slice();
        if (bld.type === 'fabrication') return (this.specialItems || []).filter(r => r.state === 'fab' && r.fabId === bld.id).map(r => r.id);
        return [];
    },

    // ------------------------------------------------------------------ ownership bookkeeping -------------------
    // Where is a carried item right now? Looks through live entities, vehicle passengers (recursively) and aircraft
    // parked at an Airbase. `embarked` = the holder is not in the world itself (inside a vehicle / stored).
    findItemHolder(itemId) {
        const inList = (list, embarked, px, py) => {
            for (const e of list) {
                if (e.itemIds && e.itemIds.includes(itemId)) return { holder: e, x: embarked ? px : e.x, y: embarked ? py : e.y, embarked };
                if (e.passengers && e.passengers.length) { const r = inList(e.passengers, true, embarked ? px : e.x, embarked ? py : e.y); if (r) return r; }
                if (e.type === 'airbase' && e.storedHelis) { const r = inList(e.storedHelis.concat(e.storedPlanes || []), true, e.x, e.y); if (r) return r; }
            }
            return null;
        };
        return inList(this.entities, false, 0, 0);
    },

    // Items inside a freshly completed structure's footprint are moved to the nearest open ground
    evictItemsFromFootprint(bld) {
        const ext = this.bldHalfExt(bld), half = Math.max(ext.hx, ext.hy);   // (2x1 Station Manager: its own extents)
        for (const e of this.entities.slice()) {
            if (e.category !== 'item' || Math.abs(e.x - bld.x) > ext.hx || Math.abs(e.y - bld.y) > ext.hy) continue;
            const rec = this.getItem(e.itemId);
            const dx = e.x - bld.x, dy = e.y - bld.y, d = Math.max(1, Math.hypot(dx, dy));
            if (rec) this.spawnItemOnGround(rec, bld.x + dx / d * (half + 20), bld.y + dy / d * (half + 20), true);
        }
    },

    // Low-frequency sanity sweep: records track their holder's position; an item whose holder vanished without
    // dropping it (starved inside a vehicle, turned, …) falls to the ground where it last was.
    updateSpecialItems(dt) {
        if (!this.specialItems || !this.specialItems.length) return;
        this._itemSweepT = (this._itemSweepT || 0) - dt;
        if (this._itemSweepT > 0) return;
        this._itemSweepT = ITEM_RULES.sweepInterval;
        for (const rec of this.specialItems.slice()) {
            // V13: kit items packed inside a HAVOC box live in that box (if the box is gone they fall to the ground)
            if (rec.state === 'packed') { if (!this.getItem(rec.boxId)) this.spawnItemOnGround(rec, rec.x, rec.y, true); continue; }
            if (rec.state === 'carried') {
                const h = this.findItemHolder(rec.id);
                if (h) {
                    rec.holderId = h.holder.id; rec.x = h.x; rec.y = h.y; rec.embarked = !!h.embarked;
                    // V13: keep a worn box's stored state current (a wearer who vanishes without dying leaves a sane box)
                    if (rec.type === 'havoc_box' && rec.equipped && h.holder.havoc && h.holder.havocBoxId === rec.id) this.havocPackKit(h.holder, rec, false);
                    continue;
                }
                // V13: a kit item whose wearer vanished goes back into its box instead of lying around on its own
                if (rec.pkgId && this.havocRepack(rec)) continue;
                this.spawnItemOnGround(rec, rec.x, rec.y, true);
            } else if (rec.state === 'ground') {
                const e = rec.entId ? this.getEntityById(rec.entId) : null;
                if (!e || e.category !== 'item') this.spawnItemOnGround(rec, rec.x, rec.y, true);
            } else if (rec.state === 'hq') {
                if (!this.hqItems) this.hqItems = [];
                if (!this.hqItems.includes(rec.id)) this.hqItems.push(rec.id);
            } else if (rec.state === 'fab') {
                // Fabrication update: a workshop that was destroyed / dismantled leaves its finished items on the ground
                if (!this.itemStoreSource(rec)) { const g = this.spawnItemOnGround(rec, rec.x, rec.y, true); if (g) { rec.beaconUntil = this.elapsedTime + ITEM_RULES.deathBeacon; this.pings.push({ x: g.x, y: g.y, color: '#d2a8ff', life: 1.4, maxLife: 1.4 }); } }
            }
        }
    },

    // Save migration: older saves have no items at all (they get the starting Radios); V11 saves are reconciled so
    // every record has exactly one home and every inventory mirrors the records.
    migrateSpecialItems(isOlderSave) {
        if (!Array.isArray(this.specialItems)) this.specialItems = [];
        if (!Array.isArray(this.hqItems)) this.hqItems = [];
        if (!Array.isArray(this.fireMissions)) this.fireMissions = [];
        this.specialItems = this.specialItems.filter(r => r && SPECIAL_ITEM_DEFS[r.type]);
        const seen = new Set();
        this.specialItems = this.specialItems.filter(r => { if (seen.has(r.id)) return false; seen.add(r.id); return true; });
        let maxId = 0; for (const r of this.specialItems) maxId = Math.max(maxId, r.id);
        if (!this.nextItemId || this.nextItemId <= maxId) this.nextItemId = maxId + 1;
        // inventories follow the records (not the other way round)
        const clear = (list) => { for (const e of list) { if (e.category === 'unit' || e.category === 'vehicle') e.itemIds = []; if (e.passengers) clear(e.passengers); if (e.storedHelis) clear(e.storedHelis.concat(e.storedPlanes || [])); } };
        clear(this.entities);
        const groundEnts = new Map();
        for (const e of this.entities) if (e.category === 'item') groundEnts.set(e.itemId, e);
        const byHolder = (id) => {
            const find = (list) => { for (const e of list) { if (e.id === id && (e.category === 'unit' || e.category === 'vehicle')) return e; if (e.passengers) { const r = find(e.passengers); if (r) return r; } if (e.storedHelis) { const r = find(e.storedHelis.concat(e.storedPlanes || [])); if (r) return r; } } return null; };
            return find(this.entities);
        };
        const hq = new Set();
        for (const rec of this.specialItems) {
            // V13: kit items packed in a HAVOC box stay there while the box exists
            if (rec.state === 'packed') { const box = this.getItem(rec.boxId); if (box && box.type === 'havoc_box') { rec.equipped = false; continue; } rec.state = 'ground'; rec.entId = null; }
            if (rec.state === 'carried') {
                const h = byHolder(rec.holderId);
                if (h) {
                    if (!h.itemIds) h.itemIds = []; h.itemIds.push(rec.id);
                    if (!this.itemDef(rec).equippable) rec.equipped = false;
                    if (h.category === 'vehicle' && this.itemDef(rec).installable) { rec.installed = true; rec.equipped = true; }   // earlier V11 builds let crews carry radios: count them as installed
                    continue;
                }
                rec.state = 'ground'; rec.entId = null;   // owner gone: back on the ground below
            }
            if (rec.state === 'hq') { hq.add(rec.id); rec.equipped = false; continue; }
            if (rec.state === 'fab') { rec.equipped = false; if (this.entities.some(e => e.id === rec.fabId && e.category === 'building' && e.type === 'fabrication')) continue; rec.state = 'ground'; rec.entId = null; rec.fabId = null; }   // Fabrication update: workshop gone -> on the ground below
            rec.equipped = false;
            const e = groundEnts.get(rec.id);
            if (e) { rec.entId = e.id; rec.x = e.x; rec.y = e.y; groundEnts.delete(rec.id); }
            else this.spawnItemOnGround(rec, rec.x, rec.y, true);
        }
        // ground entities without a record (should not happen) are dropped rather than duplicating anything
        for (const e of groundEnts.values()) this.removeEntityQuiet(e);
        this.hqItems = [...hq];
        if (isOlderSave && this.specialItems.length === 0 && this.getHqEntity()) this.grantStartingItems();
        this._radioOpsFrame = -1;
    },

    // ------------------------------------------------------------------ radio coverage --------------------------
    // Live radio operators: every alive unit / vehicle in the world with an EQUIPPED Radio. Cached per frame; the
    // observation radius is the carrier's own current view range (walls, blueprints etc. already included).
    // Each entry: { ent (the radio's holder), x, y (where it is — the carrier's position for troops riding inside a
    // vehicle; V11 lets them keep operating from the passenger bay), r (its own view range), rec, embarked }
    radioOperators() {
        if (this._radioOps && this._radioOpsFrame === this.frameStamp) return this._radioOps;
        const ops = [], seen = new Set();
        if (this.specialItems) for (const rec of this.specialItems) {
            if (rec.type !== 'radio' || rec.state !== 'carried' || !rec.equipped) continue;
            let ent = this.getEntityById(rec.holderId), x, y, embarked = false;
            if (ent) { x = ent.x; y = ent.y; }
            else {
                const h = this.findItemHolder(rec.id);
                if (!h || !h.embarked) continue;
                ent = h.holder; x = h.x; y = h.y; embarked = true;
            }
            if (!ent || (ent._removed && !embarked) || !(ent.hp > 0) || ent.faction !== 'player' || seen.has(ent.id)) continue;   // one operator per unit, however many radios it carries (a passenger is flagged _removed while aboard)
            seen.add(ent.id);
            ops.push({ ent, x, y, r: this.entityVision(ent), rec, embarked });
        }
        // V14 fix: every aircraft under the player's command has a radio built in (always on, no item, nothing to install)
        for (const e of this.entities) {
            if (!this.hasBuiltinRadio(e) || seen.has(e.id)) continue;
            seen.add(e.id);
            ops.push({ ent: e, x: e.x, y: e.y, r: this.entityVision(e), rec: null, embarked: false, builtin: true });
        }
        this._radioOps = ops;
        this._radioOpsFrame = this.frameStamp;
        return ops;
    },

    radioCoverageAt(x, y) {
        for (const op of this.radioOperators()) if (Math.hypot(op.x - x, op.y - y) <= op.r) return op;
        return null;
    },

    isRadioCovered(x, y) { return !!this.radioCoverageAt(x, y); },

    // V14 fix: aircraft (helicopters, Chinooks, the Bomber) carry a pre-installed radio — a live player aircraft in the world
    hasBuiltinRadio(ent) {
        return !!ent && ent.isAir === true && ent.category === 'vehicle' && ent.faction === 'player' && !ent._removed && ent.hp > 0;
    },

    hasRadioEquipped(ent) {
        if (!ent) return false;
        if (this.hasBuiltinRadio(ent)) return true;
        if (ent.itemIds) for (const id of ent.itemIds) { const r = this.getItem(id); if (r && r.type === 'radio' && r.equipped) return true; }
        // V11: a vehicle carrying a radio operator in its passenger bay counts too
        if (ent.passengers) for (const p of ent.passengers) if (this.hasRadioEquipped(p)) return true;
        return false;
    },

    // V11: items usable from inside a transport — every passenger's inventory, with its owner
    passengerItemEntries(veh) {
        const out = [];
        if (!veh || !veh.passengers) return out;
        const walk = (list) => { for (const p of list) { if (p.itemIds) for (const id of p.itemIds) { const r = this.getItem(id); if (r) out.push({ rec: r, owner: p }); } if (p.passengers) walk(p.passengers); } };
        walk(veh.passengers);
        return out;
    },

    // position an item's user acts from (a passenger acts from its transport)
    itemUserPos(rec) {
        const h = this.findItemHolder(rec.id);
        return h ? { ent: h.holder, x: h.x, y: h.y, embarked: !!h.embarked } : null;
    },

    // ------------------------------------------------------------------ art & indicators ------------------------
    itemSprite(type) {
        const key = 'item_' + type;
        if (SpriteBank[key]) return SpriteBank[key];
        SpriteBank[key] = createPixelCanvas(16, 16, (c) => {
            if (type === 'airstrike') {
                // V11.2: signal flare — red tube with white bands, orange striker cap, burning tip & a smoke wisp
                c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(2, 13, 12, 2);
                c.fillStyle = '#5a1414'; c.fillRect(1, 7, 12, 6);                 // outline / shadow side
                c.fillStyle = '#d93025'; c.fillRect(2, 8, 10, 4);                 // tube
                c.fillStyle = '#ff6b5c'; c.fillRect(2, 8, 10, 1);                 // highlight
                c.fillStyle = '#f0f0f0'; c.fillRect(4, 8, 1, 4); c.fillRect(8, 8, 1, 4);   // white bands
                c.fillStyle = '#ff9f1c'; c.fillRect(12, 7, 3, 6);                 // striker cap
                c.fillStyle = '#ffd166'; c.fillRect(13, 8, 1, 4);
                c.fillStyle = '#1c2128'; c.fillRect(0, 9, 2, 2);                  // end cap
                c.fillStyle = '#fff3c4'; c.fillRect(14, 4, 2, 3);                 // burning tip
                c.fillStyle = '#ffa657'; c.fillRect(13, 5, 1, 2); c.fillRect(15, 3, 1, 1);
                c.fillStyle = 'rgba(200, 200, 200, 0.55)'; c.fillRect(14, 1, 1, 2); c.fillRect(15, 0, 1, 1);   // smoke wisp
                return;
            }
            // field radio: olive case, dark face, dial, handset cord, whip antenna
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(3, 13, 11, 2);
            c.fillStyle = '#3b4a2a'; c.fillRect(3, 6, 10, 8);
            c.fillStyle = '#55683c'; c.fillRect(3, 6, 10, 1); c.fillRect(3, 6, 1, 8);
            c.fillStyle = '#161b22'; c.fillRect(5, 8, 6, 4);
            c.fillStyle = '#7ee787'; c.fillRect(6, 9, 1, 1);
            c.fillStyle = '#c9d1d9'; c.fillRect(9, 9, 1, 1); c.fillRect(11, 12, 1, 1);
            c.fillStyle = '#8b949e'; c.fillRect(11, 1, 1, 6);
            c.fillStyle = '#e6edf3'; c.fillRect(11, 1, 1, 1);
            c.fillStyle = '#1c2128'; c.fillRect(13, 9, 2, 3);
        });
        return SpriteBank[key];
    },

    renderGroundItem(ctx, ent, isSelected) {
        const spr = this.itemSprite(ent.type);
        const bob = ent.isGhost ? 0 : Math.sin(performance.now() * 0.004 + (ent.id || 0)) * 1.5;
        if (ent.isGhost) ctx.globalAlpha = 0.6;
        if (ent.type === 'havoc_core' && !ent.isGhost) this.renderHavocCoreGlow(ctx, ent);   // V13: pulsing plasma aura
        if (ent.type === 'uranium_core' && !ent.isGhost) this.renderUraniumGlow(ctx, ent);   // owner request (V15): Uranium Core
        ctx.drawImage(spr, Math.round(ent.x - 8), Math.round(ent.y - 9 + bob * 0.3));
        if (!ent.isGhost) {
            // soft pickup glint so dropped gear is noticed on the street
            ctx.strokeStyle = `rgba(210, 168, 255, ${0.35 + (bob + 1.5) / 3 * 0.35})`;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(ent.x, ent.y, 11 + bob, 0, Math.PI * 2); ctx.stroke();
        }
        if ((this.cam.zoom || 1) >= 0.75 || isSelected) {
            ctx.font = 'bold 11px VT323, monospace';
            ctx.fillStyle = ent.isGhost ? 'rgba(210, 168, 255, 0.55)' : '#d2a8ff';
            ctx.fillText(ent.name.toUpperCase(), ent.x - ent.name.length * 2.6, ent.y - 13);
        }
        // recovery beacon on gear a casualty left behind: tall marker + expanding rings, visible through a crowd
        const rec = this.getItem(ent.itemId);
        if (rec && rec.beaconUntil > this.elapsedTime) {
            const t = performance.now() / 1000;
            const k = (t % 1.2) / 1.2;
            ctx.strokeStyle = `rgba(210, 168, 255, ${0.8 * (1 - k)})`; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(ent.x, ent.y, 10 + k * 34, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = '#d2a8ff'; ctx.fillRect(ent.x - 1, ent.y - 44, 2, 30);
            ctx.beginPath(); ctx.moveTo(ent.x - 6, ent.y - 44); ctx.lineTo(ent.x + 6, ent.y - 40); ctx.lineTo(ent.x - 6, ent.y - 36); ctx.closePath(); ctx.fill();
            ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = '#e9d5ff';
            ctx.fillText('RECOVER', ent.x - 20, ent.y - 48);
        }
        ctx.globalAlpha = 1;
    },

    // Small markers above a unit / vehicle: a pack glyph = "carries a special item" (equipped or not); a radio
    // glyph with a blinking light = "radio operator" (equipped Radio). Drawn clear of the health / reload bars.
    renderItemIndicators(ctx, ent, lift = 0) {
        if (!ent.itemIds || !ent.itemIds.length) return;
        if (!this.overlayOn('items')) return;   // OVERLAYS ▾ (owner request, V15)
        const top = ent.y - (ent.radius || 10) - 16 - lift;
        const x = ent.x + (ent.radius || 10) + 2;
        // pack
        ctx.fillStyle = '#0d1117'; ctx.fillRect(x - 1, top - 1, 9, 9);
        ctx.fillStyle = '#b08968'; ctx.fillRect(x, top + 1, 7, 6);
        ctx.fillStyle = '#7a5a3c'; ctx.fillRect(x, top + 1, 7, 1); ctx.fillRect(x + 2, top, 3, 2);
        ctx.fillStyle = '#d2a8ff'; ctx.fillRect(x + 3, top + 4, 1, 1);
        if (ent.itemIds.length > 1) { ctx.font = 'bold 10px VT323, monospace'; ctx.fillStyle = '#d2a8ff'; ctx.fillText(String(ent.itemIds.length), x + 9, top + 8); }
        if (this.hasRadioEquipped(ent)) {
            const rx = ent.x - (ent.radius || 10) - 11;
            ctx.fillStyle = '#0d1117'; ctx.fillRect(rx - 1, top - 3, 10, 11);
            ctx.fillStyle = '#3b4a2a'; ctx.fillRect(rx, top + 1, 8, 6);
            ctx.fillStyle = '#161b22'; ctx.fillRect(rx + 1, top + 2, 4, 3);
            ctx.fillStyle = '#8b949e'; ctx.fillRect(rx + 6, top - 3, 1, 5);
            ctx.fillStyle = (Math.floor(performance.now() / 500) % 2) ? '#7ee787' : '#1f5a2a'; ctx.fillRect(rx + 6, top + 3, 1, 1);
        }
    },

    // ------------------------------------------------------------------ panel UI --------------------------------
    // Inventory list for a selected unit / vehicle, or the Special Items Storage of the selected HQ
    renderItemPanel(ent) {
        const box = document.getElementById('item-inv');
        if (!box) return;
        box.innerHTML = '';
        box.style.display = 'none';
        if (!ent || !this.running) return;
        // Fabrication update: a Center of Fabrication lists its finished items exactly like the HQ storage (isHq = "a store")
        const isFab = ent.category === 'building' && ent.type === 'fabrication' && ent.faction === 'player' && !ent.underConstruction;
        const isHq = (ent.category === 'building' && ent.type === 'hq' && ent.faction === 'player') || isFab;
        const own = isHq ? this.storedItemIds(ent) : ((ent.category === 'unit' || ent.category === 'vehicle') && ent.faction === 'player' ? (ent.itemIds || []) : null);
        if (!own) return;
        // V11: troops riding inside a transport keep their gear usable from the passenger bay
        const paxEntries = (!isHq && ent.category === 'vehicle') ? this.passengerItemEntries(ent) : [];
        const ids = own.concat(paxEntries.map(e => e.rec.id));
        const ownerOf = (id) => { const e = paxEntries.find(q => q.rec.id === id); return e ? e.owner : ent; };
        if (!isHq && ids.length === 0 && this.itemCapacity(ent) === 0) return;
        box.style.display = 'flex';
        box.classList.toggle('hq', isHq);
        const head = document.createElement('span');
        head.className = 'item-head';
        head.textContent = isHq ? (isFab ? `🛠 FABRICATION STORAGE (${ids.length})` : `📦 HQ SPECIAL ITEMS STORAGE (${ids.length})`) : `🎒 SPECIAL ITEMS ${this.itemLoad(ent)}/${this.itemCapacity(ent)}`;
        box.appendChild(head);
        if (ids.length === 0) {
            const e = document.createElement('span'); e.className = 'item-empty';
            e.textContent = isHq ? (isFab ? 'EMPTY — CRAFTED ITEMS APPEAR HERE (CRAFT WITH THE COMMANDS ON THE RIGHT)' : 'EMPTY — UNITS CAN STORE ITEMS HERE') : 'NONE — RIGHT-CLICK AN ITEM ON THE GROUND TO PICK IT UP';
            box.appendChild(e);
            return;
        }
        if (isHq && !this._selItemId) {
            const e = document.createElement('span'); e.className = 'item-empty';
            e.textContent = '← CLICK AN ITEM, THEN DEPLOY IT (OR PRESS K)';
            box.appendChild(e);
        }
        // HQ storage groups identical items; a unit lists each one
        const groups = new Map();
        for (const id of ids) { const r = this.getItem(id); if (!r) continue; const k = isHq ? r.type : String(id); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
        if (this._selItemId && !ids.includes(this._selItemId)) this._selItemId = null;
        for (const [k, recs] of groups) {
            const rec = recs[0], def = this.itemDef(rec);
            const chip = document.createElement('span');
            const sel = this._selItemId === rec.id || (isHq && this._selItemId && recs.some(r => r.id === this._selItemId));
            chip.className = 'item-chip' + (rec.equipped ? ' equipped' : '') + (sel ? ' selected' : '');
            const owner = ownerOf(rec.id);
            chip.textContent = `${def.icon} ${def.name.toUpperCase()}${rec.pkgId ? ' (HAVOC KIT)' : ''}${owner !== ent ? ` (${(UNIT_DEFS[owner.type] && UNIT_DEFS[owner.type].shortLabel) || owner.type.toUpperCase()})` : ''}${isHq && recs.length > 1 ? ` ×${recs.length}` : ''}${rec.equipped ? (rec.installed ? ' · INSTALLED' : ' · EQUIPPED') : (def.status ? '' : (isHq ? '' : ' · STOWED'))}`;
            // V11.4: a usable item shows its own state (A10 READY / COOLDOWN: 0:35) — kept current by refreshItemStatus()
            if (def.status) { const st = document.createElement('span'); st.className = 'item-status'; st.dataset.item = String(rec.id); chip.appendChild(st); }
            chip.title = def.desc;
            chip.addEventListener('click', () => { this._selItemId = (sel ? null : rec.id); this.updateSelectionUI(); });
            box.appendChild(chip);
        }
        const selRec = this._selItemId ? this.getItem(this._selItemId) : null;
        if (selRec) {
            const def = this.itemDef(selRec);
            // the description replaces the unit / building text (keeps the panel to two short rows, nothing cut off)
            const desc = document.getElementById('sel-desc');
            if (desc) desc.textContent = `${def.icon} ${def.name} — ${def.category}. ${def.desc}`;
            const row = document.createElement('span'); row.className = 'item-actions';
            // V11.6: pixel-art icon buttons (ui-icons.js) — the label text itself is unchanged
            const mk = (icon, label, title, fn, cls) => { const b = makePixelButton('item-btn' + (cls ? ' ' + cls : ''), icon, label, title); b.addEventListener('click', fn); row.appendChild(b); };
            if (isHq) {
                mk('deploy_item', 'DEPLOY ITEM [K]', `Click a spot within ${Math.round(ITEM_RULES.hqDeployRadius / TILE_SIZE)} tiles of the ${isFab ? 'Center of Fabrication' : 'Command Center'} to put this item on the ground there (right-click cancels)`, () => this.startItemDeploy(selRec.id, ent), 'deploy' + (this.targetingMode === 'deployitem' ? ' active' : ''));
            } else if (ownerOf(selRec.id) !== ent) {
                // a passenger's item: equip / use from inside the vehicle; dropping or storing needs the troop outside
                const owner = ownerOf(selRec.id);
                if (def.usable && def.use) mk(def.useIcon || 'generic', def.useLabel || 'USE', def.desc, () => def.use(this, owner, selRec), 'deploy use-btn' + (this.targetingMode === 'airstrike' ? ' active' : '') + (def.ready && !def.ready(this, selRec) ? ' disabled' : ''));
                if (def.equippable) {
                    if (selRec.equipped) mk('unequip', 'UNEQUIP', 'Deactivate the item; it stays with the passenger', () => this.unequipItem(owner, selRec.id));
                    else mk('equip', 'EQUIP', 'Activate the item for the passenger (works from inside the vehicle)', () => this.equipItem(owner, selRec.id), this.canEquipItem(owner, selRec) ? '' : 'disabled');
                }
                const s = document.createElement('span'); s.className = 'item-empty'; s.textContent = '(CARRIED BY A PASSENGER — UNLOAD TO DROP / STORE IT)'; row.appendChild(s);
            } else {
                if (def.usable && def.use) mk(def.useIcon || 'generic', def.useLabel || 'USE', def.desc, () => def.use(this, ent, selRec), 'deploy use-btn' + (this.targetingMode === 'airstrike' ? ' active' : '') + (def.ready && !def.ready(this, selRec) ? ' disabled' : ''));
                if ((def.equippable || def.installable) && ent.category === 'vehicle') {
                    // installed gear is always on; a mechanic (or, for aircraft, the Airbase) put it there and the crew can
                    // only remove it (drop / store)
                    const s = document.createElement('span'); s.className = 'item-empty'; s.textContent = selRec.installed ? '(INSTALLED — ALWAYS ON)' : '(NEEDS A MECHANIC TO INSTALL)'; row.appendChild(s);
                } else if (def.equippable && selRec.type === 'havoc_box') {
                    // V13: the HAVOC suit — EQUIP turns the soldier into the stored role, REMOVE leaves the box on the ground
                    if (selRec.equipped) mk('havoc_remove', 'REMOVE HAVOC', 'Take the HAVOC suit off: ordinary soldier again, the box is left on the ground', () => this.havocRemove(ent));
                    else mk('havoc_equip', 'EQUIP', 'Put the HAVOC suit on (needs 1 free Command Pop, and a free seat when aboard a transport)', () => this.equipItem(ent, selRec.id), this.canEquipItem(ent, selRec) ? '' : 'disabled');
                } else if (def.equippable) {
                    if (selRec.equipped) mk('unequip', 'UNEQUIP', 'Deactivate the item; it stays in the inventory', () => this.unequipItem(ent, selRec.id));
                    else mk('equip', 'EQUIP', 'Activate the item\'s function for this unit', () => this.equipItem(ent, selRec.id), this.canEquipItem(ent, selRec) ? '' : 'disabled');
                }
                if (def.installable && ent.type === (def.installer || 'mechanic') && !selRec.pkgId) mk('install_radio', 'INSTALL ON VEHICLE [B]', 'Click a friendly vehicle or aircraft: the mechanic walks over and mounts the item (always on)', () => this.startInstallTargeting(ent, selRec.id), this.targetingMode === 'installitem' ? 'active' : '');
                if (this.havocItemLocked(selRec)) {
                    const s = document.createElement('span'); s.className = 'item-empty'; s.textContent = selRec.pkgId ? '(PART OF THE HAVOC KIT — TRAVELS IN THE EQUIPMENT BOX)' : '(WORN — REMOVE HAVOC EQUIPMENT TO DROP OR STORE IT)'; row.appendChild(s);
                } else {
                    mk('drop', 'DROP', 'Put the item on the ground next to the unit (deactivates it)', () => this.dropItem(ent, selRec.id));
                    mk('store_hq', 'STORE IN HQ', 'The unit walks to the Command Center and hands the item in (Shift queues the trip)', () => this.orderStoreItem(ent, selRec.id, this.isQueueModifier(null)));
                }
            }
            box.appendChild(row);
        }
        this._itemStatusSig = null;
        this.refreshItemStatus();
    },

    // V11.4: keeps the status text of usable items in the open inventory panel current (cooldown countdown) without
    // rebuilding the panel: only the text of the few `.item-status` spans changes, and only when a second ticks over.
    // The panel is rebuilt once when an item becomes ready again so its USE button is enabled.
    refreshItemStatus() {
        const box = document.getElementById('item-inv');
        if (!box || box.style.display === 'none') return;
        const spans = box.querySelectorAll('.item-status');
        if (!spans.length) return;
        let sig = '', ready = '';
        const texts = [];
        spans.forEach(sp => {
            const rec = this.getItem(Number(sp.dataset.item)), def = this.itemDef(rec);
            const t = rec && def && def.status ? def.status(this, rec) : '';
            texts.push(t); sig += t + '|';
            ready += (rec && def && def.ready && def.ready(this, rec)) ? '1' : '0';
        });
        if (sig === this._itemStatusSig) return;
        const wasReady = this._itemReadySig;
        this._itemStatusSig = sig; this._itemReadySig = ready;
        spans.forEach((sp, i) => { sp.textContent = texts[i] ? ' · ' + texts[i] : ''; sp.classList.toggle('cooling', texts[i].startsWith('COOLDOWN')); });
        if (wasReady !== undefined && wasReady !== null && wasReady.length === ready.length && wasReady !== ready && this._selItemId) this.updateSelectionUI();
    },

    // HQ: enter the deploy-targeting mode for a stored item (panel button or the DEPLOY ITEM [K] command)
    // Fabrication update: `src` = the store to deploy from (the HQ by default, or a Center of Fabrication)
    startItemDeploy(itemId, src = null) {
        const stored = src ? this.storedItemIds(src) : (this.hqItems || []);
        const id = (itemId && (!src || stored.includes(itemId))) ? itemId : ((this._selItemId && stored.includes(this._selItemId)) ? this._selItemId : stored[0]);
        const rec = this.getItem(id);
        if (!rec || (rec.state !== 'hq' && rec.state !== 'fab')) { sfx.playRadioAck('alert'); this.showRadio(src && src.type === 'fabrication' ? '🛠 FABRICATION STORAGE IS EMPTY — NOTHING TO DEPLOY.' : '📦 HQ STORAGE IS EMPTY — NOTHING TO DEPLOY.'); return false; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this._selItemId = rec.id;
        this._deployItemId = rec.id;
        this.targetingMode = (this.targetingMode === 'deployitem' && this._deployItemId === rec.id) ? null : 'deployitem';
        if (this.targetingMode) this.showRadio(`📍 CLICK OPEN GROUND NEAR THE ${rec.state === 'fab' ? 'CENTER OF FABRICATION' : 'COMMAND CENTER'} TO DEPLOY THE ${this.itemDef(rec).name.toUpperCase()} (RIGHT-CLICK TO CANCEL).`);
        this.updateSelectionUI();
        return true;
    }
});
