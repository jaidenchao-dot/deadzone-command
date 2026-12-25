'use strict';
// Update 10: UNIVERSAL COMMAND QUEUE (hold Shift while giving an order to append it)
// ---------------------------------------------------------------------------------------------------------------
// Every controllable unit / vehicle carries `ent.orders` — the list of PENDING orders. The order that is currently
// being executed is expressed exactly as before through `ent.state / ent.targetId / ent.targetPos`, so all existing
// AI code keeps working unchanged. When a unit finishes its current order (its state falls back to 'idle') the next
// queued order is applied through `applyOrder`, which sets the same fields the old right-click code used to set.
// Automatic combat never touches `ent.state`, so defensive firing can never clear or skip queued orders.
// Invalid or expired orders (target destroyed, blueprint cancelled…) are skipped — a queue can never freeze a unit.
defineGameMethods({
    // Give one order to a list of units. `factory(unit, index)` builds the order object for each unit.
    // queue=false (no Shift): replaces the current order and the whole pending queue (the V9 behaviour).
    // queue=true  (Shift)   : appends; a unit that is idle with an empty queue starts the order at once.
    issueOrders(units, factory, queue) {
        let n = 0;
        units.forEach((u, i) => {
            const o = typeof factory === 'function' ? factory(u, i) : factory;
            if (!o) return;
            if (!u.orders) u.orders = [];
            if (queue && (u.state !== 'idle' || u.orders.length > 0 || u.climbT > 0)) {
                if (u.orders.length < 64) { u.orders.push(o); n++; }
                return;
            }
            u.orders = [];
            if (this.applyOrder(u, o)) n++;
        });
        if (n) this.notePanicOrders(units);   // Veterancy & morale: panicking soldiers keep the order for later
        return n;
    },

    // Give a whole sequence of orders (e.g. every segment of a dragged wall) to each unit
    issueOrderList(units, orders, queue) {
        units.forEach(u => {
            if (!u.orders) u.orders = [];
            const list = orders.slice(0, 64);
            if (queue && (u.state !== 'idle' || u.orders.length > 0 || u.climbT > 0)) { u.orders.push(...list); return; }
            u.orders = [];
            let i = 0;
            while (i < list.length && !this.applyOrder(u, list[i])) i++;
            u.orders.push(...list.slice(i + 1));
        });
    },

    // Called whenever a unit is idle: start the next valid pending order. Returns true if one started.
    advanceOrderQueue(ent) {
        if (!ent.orders || ent.orders.length === 0) return false;
        let guard = 0;
        while (ent.orders.length && guard++ < 64) {
            const o = ent.orders.shift();
            if (this.applyOrder(ent, o)) return true;
        }
        return false;
    },

    clearOrders(ent) {
        if (ent.orders) ent.orders.length = 0;
    },

    // Translate an order into the unit's state machine. Returns false if the order is (no longer) valid.
    applyOrder(u, o) {
        if (!o || !u || u._removed) return false;
        if (u.spinOut) return false;   // V15: an overrun helicopter spinning out takes no orders
        const live = (id, pred) => { const e = this.getEntityById(id); return e && !e._removed && (!pred || pred(e)) ? e : null; };
        if (this.zoneRejectsOrder(u, o)) return false;   // V11.2: a zoned mechanic never takes an order outside its zone
        // Towed mortar: no engine and no crew to push it — it only moves on a tow (HITCH from a Humvee / supply truck)
        if (u.type === 'mortar' && u.category === 'vehicle' && o.kind !== 'hold') return false;
        // ... and a vehicle towing one cannot drive aboard a transport or a train
        if (u.towId && (o.kind === 'board' || o.kind === 'boardtrain')) return false;
        // Strike Aircraft: an attack order on an enemy is flown as a gun run through it
        if (u.type === 'strikejet' && u.category === 'vehicle' && o.kind === 'attack') return this.applyStrikeJetAttack(u, o);
        u._autoBlock = null;   // V11.3: a new order lifts the "do not resume what STOP cancelled" memory
        u._resStop = false;    // V13 (resource storage): ... and lets the logistics dispatcher use the engineer again
        // leaving an elevated wall position first climbs down (handled by the climb timer)
        if (u.onWall && o.kind !== 'mount' && o.kind !== 'hold' && o.kind !== 'setzone' && o.kind !== 'stop') {
            this.dismountFromWall(u, o.x !== undefined ? o : (o.targetId && this.getEntityById(o.targetId)) || null);
        }
        u.holdPosition = false;
        this.clearFormationBehaviour(u);   // Formation System Revamp: a new order takes the unit out of its formation slot
        if (u.sw && o.kind !== 'hold' && o.kind !== 'setzone' && !(o.kind === 'move' && o.sw)) u.sw = null;   // owner request (V15): any other errand leaves the shield wall
        switch (o.kind) {
            case 'move':
                // V11.6: a landed (or landing) helicopter takes off by itself and then flies the move; anything else that is
                // on the ground (or a helicopter without fuel) still refuses the order
                if ((u.landed || (u.flightTransition > 0 && u.flightDir < 0)) && !this.ensureAirborneForMove(u)) return false;
                u.state = 'move'; u.targetId = null; u.targetPos = { x: o.x, y: o.y };
                if (o.sp) u.formTight = o.sp;   // owner request (V15): a close formation
                if (o.sw && this.shieldWallById(o.sw)) u.sw = o.sw;
                if (o.form) u.formMove = o.form;   // custom formation: stance / facing / pace, applied on arrival (formationArrive)
                return true;
            case 'hold':
                u.state = 'idle'; u.targetId = null; u.targetPos = null; u.holdPosition = true;
                return true;
            case 'attack': {
                const t = live(o.targetId, e => this.areHostile('player', e.faction));
                if (!t) { if (o.strict && u.strictTargetId === o.targetId) u.strictTargetId = null; return false; }
                if (u.unarmed) { u.state = 'move'; u.targetId = null; u.targetPos = { x: t.x, y: t.y }; return true; }
                u.state = 'attack'; u.targetId = t.id; u.targetPos = null;
                if (o.strict) u.strictTargetId = t.id;
                return true;
            }
            case 'board': {
                const v = live(o.targetId, e => e.category === 'vehicle' && (e.faction === 'player' || e.abandoned));
                if (!v) return false;
                // Update 10.1 fix: ground vehicles may board a LANDED Transport Chinook (seat cost by size)
                const vehicleBoarder = u.category === 'vehicle' && !u.isAir && this.isTransportVehicle(v);
                if (u.category !== 'unit' && !vehicleBoarder) return false;
                if (v.canFly && !v.landed && v.faction === 'player') { if (vehicleBoarder) return false; u.state = 'hoist'; u.targetId = v.id; u.targetPos = null; return true; }
                if (this.passengerLoad(v) + this.passengerSlots(u) > v.capacity) return false;
                u.state = 'board'; u.targetId = v.id; u.targetPos = null;
                return true;
            }
            case 'scavenge': {
                const c = live(o.targetId, e => e.category === 'crate');
                if (!c) return false;
                u.state = 'scavenge'; u.targetId = c.id; u.targetPos = null;
                return true;
            }
            case 'repair': {
                const t = live(o.targetId, e => this.isRepairable(e));
                if (!t || (u.type !== 'engineer' && u.type !== 'mechanic')) return false;
                u.state = 'repair'; u.targetId = t.id; u.targetPos = null;
                return true;
            }
            case 'unlock': {
                const sh = live(o.targetId, e => e.category === 'shelter' && !e.opened);
                if (!sh || u.isAir) return false;
                u.state = 'unlock'; u.targetId = sh.id; u.targetPos = null;
                return true;
            }
            case 'treat': {
                const pt = live(o.targetId, e => e.infected && this.isFriendlyHuman(e));
                if (!pt || !this.isMedicUnit(u) || !(u.treatCharges > 0)) return false;   // V13: + HAVOC Combat Medic
                u.state = 'treat'; u.targetId = pt.id; u.targetPos = null;
                return true;
            }
            case 'build': {
                const b = live(o.bldId, e => e.category === 'building' && e.faction === 'player' && e.underConstruction);
                if (!b || u.type !== 'engineer') return false;
                u.state = 'build'; u.targetId = b.id; u.targetPos = null; u.building = false;
                return true;
            }
            // V13 fix: take a structure marked for dismantling down (engineer-dismantle.js)
            case 'dismantle': {
                const b = live(o.bldId, e => e.category === 'building' && e.faction === 'player' && !!e.dismantle && !e.underConstruction);
                if (!b || u.type !== 'engineer') return false;
                u.state = 'dismantle'; u.targetId = b.id; u.targetPos = null; u.dismantling = false;
                return true;
            }
            // V13 (resource storage): Resource Mode trucks — load from / unload into a storage node, recover salvage
            case 'resload':
            case 'resunload': {
                const n = live(o.targetId, e => this.isStorageNode(e));
                if (!n || !this.isResTruck(u)) return false;
                u.state = o.kind; u.targetId = n.id; u.targetPos = null;
                return true;
            }
            case 'respickup': {
                const d = live(o.targetId, e => e.category === 'resdrop');
                if (!d || !this.isResTruck(u)) return false;
                u.state = 'respickup'; u.targetId = d.id; u.targetPos = null;
                return true;
            }
            case 'mount': {
                u.wallExit = null;
                const w = live(o.wallId, e => this.isMountableWall(e));
                if (!w || u.category !== 'unit' || u.isAir) return false;
                if (u.onWall === w.id) { u.state = 'idle'; u.targetId = null; u.targetPos = null; return false; }
                if (this.wallFreeSlots(w, u) <= 0) return false;
                u.state = 'mount'; u.targetId = w.id; u.targetPos = null;
                return true;
            }
            case 'resupply': {
                const t = live(o.targetId, e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle'));
                if (!t || !u.supply || u.cargoMode === 'resource') return false;   // V13: Resource Mode keeps the supplies sealed
                u.state = 'resupply'; u.targetId = t.id; u.targetPos = null;
                return true;
            }
            case 'gotransfer': {
                const t = live(o.targetId, e => e.supply && e.faction === 'player');
                if (!t || !u.supply || u.cargoMode === 'resource' || t.cargoMode === 'resource') return false;
                u.state = 'gotransfer'; u.targetId = t.id; u.targetPos = null;
                return true;
            }
            case 'tostore': {
                const ab = live(o.targetId, e => e.type === 'airbase' && !e.underConstruction);
                if (!ab || !u.canFly) return false;
                if (u.landed && !this.startTakeoff(u)) return false;   // V11.6: no fuel -> stays landed, order refused
                u.state = 'tostore'; u.targetId = ab.id; u.targetPos = null;
                return true;
            }
            case 'returnhq': {
                const hq = this.getHqEntity();
                if (!hq || !u.isSurvivor) return false;
                u.state = 'returnhq'; u.targetId = hq.id;
                u.targetPos = { x: hq.x, y: hq.y + hq.radius + 10 };
                return true;
            }
            case 'setzone':
                if (!this.hasZoneDuty(u) || !o.zone) return false;
                if (o.add) this.addZoneRect(u, o.zone, true); else this.setDeliveryZone(u, o.zone, true);   // owner request (V15): ADD TO ZONE
                return false; // completes instantly — carry on with the next queued order
            // V11: special items — walk to a ground item and take it / carry an item to the Command Center
            case 'roof': {   // V14 (world update): climb onto a city building's roof through its stairwell access
                if (!this.canUseRoof(u)) return false;
                if (!this.structByKey(o.key)) return false;
                u.state = 'roofgo'; u.roofGo = { key: o.key, x: o.x, y: o.y }; u.targetId = null; u.targetPos = null;
                return true;
            }
            case 'boardtrain': {   // V14: walk to a train and board it while it stands at a station
                const car = live(o.carId, e => e.category === 'traincar');
                if (!car) return false;
                u.state = 'boardtrain'; u.targetId = car.id; u.targetPos = null;
                return true;
            }
            case 'pickup': {
                const it = live(o.targetId, e => e.category === 'item');
                if (!it) return false;
                const rec = this.getItem(it.itemId);
                if (!rec || rec.state !== 'ground' || !this.canCarryItem(u, rec).ok) return false;
                u.state = 'pickup'; u.targetId = it.id; u.targetPos = null;
                return true;
            }
            case 'install': {
                const veh = live(o.targetId, e => e.category === 'vehicle');
                const rec = this.getItem(o.itemId);
                if (!veh || !this.canInstallItem(u, rec, veh).ok) return false;
                u.state = 'install'; u.targetId = veh.id; u.targetPos = null; u.installItemId = rec.id;
                return true;
            }
            case 'storeitem': {
                const hq = live(o.targetId, e => e.type === 'hq' && e.faction === 'player');
                const rec = this.getItem(o.itemId);
                if (!hq || !rec || rec.state !== 'carried' || rec.holderId !== u.id) return false;
                u.state = 'storeitem'; u.targetId = hq.id; u.targetPos = null; u.storeItemId = rec.id;
                return true;
            }
            case 'bombloc':   // V13: Bomber TARGET LOCATION mission (point or carpet strip; atomic only when confirmed)
                return this.applyBombOrder(u, o);
            case 'rsalvo':    // Rocket truck update: FIRE SALVO on a ground point
                return this.applyRocketSalvoOrder(u, o);
            case 'hitch':     // Towed mortar: a Humvee / supply truck hitches a mortar
                return this.applyHitchOrder(u, o);
            case 'train':     // owner request (V15 additions): go into a Training Center (training-center.js)
                return this.applyTrainOrder(u, o);
            case 'rest':      // owner request (V15): go into Barracks Housing and rest (barracks-rest.js)
                return this.applyRestOrder(u, o);
            case 'protect':   // V15: follow / surround a friendly unit (protect-unit.js)
                return this.applyProtectOrder(u, o);
            case 'gunrun':    // Strike Aircraft: GAU-8 gun run along a strip
            case 'rocketzone':   // Strike Aircraft: 8-rocket volley on a zone
                return this.applyStrikeJetOrder(u, o);
            default:
                return false;
        }
    },

    // Shift key state (tracked from keyboard events; mouse events also pass their own shiftKey)
    isQueueModifier(e) {
        return !!((e && e.shiftKey) || this.shiftDown);
    },

    // World position an order heads for (for drawing queued waypoints); null if it has none
    orderPoint(o) {
        if (!o) return null;
        if (o.x !== undefined && o.y !== undefined) return { x: o.x, y: o.y };
        const id = o.targetId !== undefined ? o.targetId : (o.bldId !== undefined ? o.bldId : o.wallId);
        const e = this.getEntityById(id);
        return e ? { x: e.x, y: e.y } : null;
    },

    // Drop every order that references a destroyed entity (called from killEntity for the victim's id)
    purgeOrdersFor(id) {
        for (const e of this.entities) {
            if (!e.orders || e.orders.length === 0) continue;
            let w = 0;
            for (let i = 0; i < e.orders.length; i++) {
                const o = e.orders[i];
                if (o.targetId === id || o.bldId === id || o.wallId === id) continue;
                e.orders[w++] = o;
            }
            e.orders.length = w;
        }
    }
});
