'use strict';
// owner request (V15 — "Make it so that now in barracks housing, up to 30 troops/people can go inside and "rest",
// allowing slow passive healing, morale boosts, and food resupply at the cost of supply units which it draws from nearby
// trains or storages in its network"): RESTING IN BARRACKS HOUSING.
// ---------------------------------------------------------------------------------------------------------------
// • Right-click a finished Barracks Housing block with infantry selected (Shift queues): they walk over and go inside
//   (order kind 'rest' → state 'torest'), up to REST.cap = 30 seats per block (a HAVOC Marine takes 2, as in a
//   transport). Vehicles and aircraft do not rest. Engineers / mechanics repair a damaged block instead (as with the
//   Training Center).
// • Inside they are the block's `passengers` (removed from the world like transport / Training Center passengers: Pop,
//   squads, armies, items and saves keep finding them). Every REST.tick seconds each resting soldier
//     – heals REST.heal HP/s (slow — the Medic Tent is the fast way), paid REST.healCost supply points per HP,
//     – eats a ration whenever he is hungry (AMMO_DEFS.food.supply points per ration, RATION_FOOD food each),
//     – regains REST.morale morale/s (free: rest, not supply).
//   The supply comes from the supply stores of the block's storage network (Command Center, Supply Storage Depots, Supply
//   Factories, Station Managers — supply-economy.js) and from the Supply Cars of trains STANDING within REST.trainReach.
//   No supply → no healing and no rations (morale still recovers); the card says so.
// • owner request (V15 fixes — "I want the troops to be able to idle inside the building while being fed and maintained.
//   The building shouldn't kick them out automatically when done."): troops STAY inside — healed, fed and steady — until
//   RELEASE ALL [Y] (or a new order through the squad). AUTO RELEASE [L] is now OFF by default (`restAuto === true` = on);
//   switched on, a soldier who is fully healed, fed and steady walks out by himself as before.
//   A destroyed or dismantled block lets everybody out first.
// • Saved: `bld.passengers`, `bld.restAuto` (true = auto release; older saves' undefined now means OFF). Infection keeps its course inside (only a Medic / Medic Tent cures it).
const REST = {
    cap: 30,
    tick: 1,
    heal: 3,                 // HP per second (a Medic Tent bed heals 14+)
    healCost: 0.5,           // supply points per HP healed
    morale: 6,               // morale per second
    fedAt: 100 - RATION_FOOD,  // eats a ration at or below this food level
    trainReach: 300,         // px — supply cars of a train standing this close to the block feed it too
    doneMor: 90,             // AUTO RELEASE: HP full, food above fedAt, morale at least this
    reach: 16,
    msgEvery: 3
};

defineGameMethods({
    isRestHouse(b) { return !!b && b.category === 'building' && b.type === 'housing' && b.faction === 'player' && !b.underConstruction && !b._removed && !b.ruined && b.hp > 0; },
    restSeatsUsed(b) { return this.passengerLoad ? this.passengerLoad(b) : (b.passengers || []).length; },
    restCanEnter(u) { return !!u && u.category === 'unit' && u.faction === 'player' && !u._removed; },

    // why unit `u` cannot rest in block `b` ('' = it can)
    restAdmitBlock(b, u) {
        if (!this.isRestHouse(b)) return 'NO BARRACKS HOUSING';
        if (!this.restCanEnter(u)) return 'ONLY TROOPS CAN REST IN BARRACKS HOUSING';
        if (this.passengerSlots(u) > REST.cap - this.restSeatsUsed(b)) return `NO ROOM — ${REST.cap} TROOPS PER BLOCK`;
        return '';
    },

    // right-click with mobile forces on a finished Barracks Housing block. Returns true when the click was used.
    orderRest(mobile, b, queue) {
        const ok = [], why = [];
        let room = REST.cap - this.restSeatsUsed(b);
        for (const u of mobile) {
            if (!this.restCanEnter(u)) continue;   // vehicles / aircraft: the click falls through to an ordinary move for them
            const s = this.passengerSlots(u);
            if (s > room) { why.push(`NO ROOM — ${REST.cap} TROOPS PER BLOCK`); continue; }
            room -= s;
            ok.push(u);
        }
        if (!ok.length) {
            if (!why.length) return false;
            sfx.playRadioAck('alert');
            this.showRadio(`🛏 BARRACKS HOUSING: ${why[0]}.`);
            return true;
        }
        this.issueOrders(ok, { kind: 'rest', targetId: b.id }, queue);
        const rest = mobile.filter(u => !ok.includes(u) && !this.restCanEnter(u));
        if (rest.length) {
            const slots = this.computeFormationPositions(rest, b.x, b.y + (b.size || 2) * TILE_SIZE / 2 + 60);
            this.issueOrders(rest, (u, idx) => ({ kind: 'move', x: slots[idx].x, y: slots[idx].y }), queue);
        }
        this.pings.push({ x: b.x, y: b.y, color: '#7ee787', life: 0.6 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🛏 ${ok.length} ${ok.length === 1 ? 'SOLDIER' : 'SOLDIERS'} ${queue ? 'QUEUED TO REST IN' : 'HEADING INTO'} BARRACKS HOUSING${why.length ? ` — ${why.length} REFUSED (${why[0]})` : ''}.`);
        return true;
    },

    applyRestOrder(u, o) {
        const b = this.getEntityById(o.targetId);
        if (this.restAdmitBlock(b, u)) return false;
        u.state = 'torest'; u.targetId = b.id; u.targetPos = null;
        return true;
    },

    restDoor(b) { return { x: b.x, y: b.y + (b.size || 2) * TILE_SIZE / 2 + 12 }; },

    // from updateFriendlyMobile while state === 'torest'
    updateRestRun(u, dt) {
        const b = this.getEntityById(u.targetId);
        const why = this.restAdmitBlock(b, u);
        if (why) {
            u.state = 'idle'; u.targetId = null; u.targetPos = null;
            if (this.elapsedTime - (this._restMsgAt || -99) > REST.msgEvery) { this._restMsgAt = this.elapsedTime; this.showRadio(`🛏 ${u.name.toUpperCase()} CANNOT REST: ${why}.`); }
            this.advanceOrderQueue && this.advanceOrderQueue(u);
            return;
        }
        const half = (b.size || 2) * TILE_SIZE / 2, door = this.restDoor(b);
        const atDoor = Math.hypot(door.x - u.x, door.y - u.y) <= REST.reach + (u.radius || 8);
        const dx = Math.max(0, Math.abs(u.x - b.x) - half), dy = Math.max(0, Math.abs(u.y - b.y) - half);
        const touching = Math.hypot(dx, dy) <= REST.reach * 0.5 + (u.radius || 8);
        if (!atDoor && !touching) { this.moveEntityToward(u, door.x, door.y, dt); return; }
        this.restAdmit(b, u);
    },

    restAdmit(b, u) {
        if (!Array.isArray(b.passengers)) b.passengers = [];
        u.state = 'idle'; u.targetId = null; u.targetPos = null; u.orders = [];
        u.vx = 0; u.vy = 0; u._fs = 0; u.kbx = 0; u.kby = 0; if (u.nav) u.nav.path = null;
        u.holdPosition = false; u.strictTargetId = null;
        if (u.panic) delete u.panic;
        this.removeEntityQuiet(u);
        u._removed = true;
        this.selectedIds.delete(u.id);
        b.passengers.push(u);
        sfx.playRadioAck('confirm');
        if (this.elapsedTime - (this._restInAt || -99) > 1.5) { this._restInAt = this.elapsedTime; this.showRadio(`🛏 ${u.name.toUpperCase()} IS RESTING IN BARRACKS HOUSING (${this.restSeatsUsed(b)}/${REST.cap}).`); }
        this.recalcPopulation();
        this.updateSelectionUI();
        this.updateCommandGrid();
    },

    // where the block's supply comes from: its network's supply stores, then the Supply Cars of standing trains nearby
    restSupplySources(b) {
        const out = this.supplyHoldersAt(b);
        for (const t of (this.trains || [])) {
            if (!t || t.v > 0.5) continue;
            for (const id of (t.cars || [])) {
                const c = this.getEntityById(id);
                if (c && c.type === 'car_ammo' && !c.wrecked && !c._removed && (c.sup || 0) > 0 && Math.hypot(c.x - b.x, c.y - b.y) <= REST.trainReach) out.push(c);
            }
        }
        return out;
    },
    restSupplyLeft(b) { return this.infiniteResources ? Infinity : this.supplyAvailIn(this.restSupplySources(b)); },

    // per frame from updateBuilding
    updateBarracksRest(b, dt) {
        const list = b.passengers;
        if (!list || !list.length) { b._restWhy = ''; return; }
        b._restT = (b._restT || 0) + dt;
        if (b._restT < REST.tick) return;
        const T = b._restT; b._restT = 0;
        const src = this.restSupplySources(b);
        const inf = this.infiniteResources;
        let pool = inf ? Infinity : this.supplyAvailIn(src), used = 0, starved = false;
        const out = [];
        for (const u of list) {
            // morale: free
            if (this.moraleOn() && typeof u.mor === 'number') u.mor = Math.min(100, u.mor + REST.morale * T);
            else if (this.moraleOn()) u.mor = Math.min(100, (u.mor || 60) + REST.morale * T);
            // rations
            if (u.food !== undefined && u.food <= REST.fedAt) {
                const c = AMMO_DEFS.food.supply;
                if (pool - used >= c) { used += c; u.food = Math.min(100, u.food + RATION_FOOD); u.starving = false; }
                else starved = true;
            }
            // healing (infection is not cured here)
            if (u.hp < u.maxHp) {
                const want = Math.min(u.maxHp - u.hp, REST.heal * T);
                const afford = REST.healCost > 0 ? Math.min(want, (pool - used) / REST.healCost) : want;
                if (afford > 0.01) { u.hp = Math.min(u.maxHp, u.hp + afford); used += afford * REST.healCost; }
                if (afford < want - 0.01) starved = true;
            }
            if (b.restAuto === true && u.hp >= u.maxHp - 0.5 && (u.food === undefined || u.food > REST.fedAt) && (!this.moraleOn() || (u.mor || 0) >= REST.doneMor)) out.push(u);
        }
        if (used > 0 && !inf) this.supplyTakeFrom(src, used);
        b._restWhy = starved ? 'nosupply' : '';
        if (starved && this.elapsedTime - (b._restWarnAt || -99) > 45) {
            b._restWarnAt = this.elapsedTime;
            this.showRadio('🛏 BARRACKS HOUSING: NO SUPPLY FOR THE RESTING TROOPS — STOCK ITS NETWORK\'S SUPPLY DEPOTS OR PARK A SUPPLY TRAIN NEARBY.');
        }
        if (out.length) this.releaseResters(b, out, 'done');
        else if (this.selectedIds.has(b.id)) this.refreshLiveStatus();
    },

    // let soldiers out (RELEASE ALL / rested / the block is lost)
    releaseResters(b, list, reason) {
        if (!b.passengers || !list.length) return 0;
        const taken = [];
        let n = 0;
        for (const u of list.slice()) {
            const k = b.passengers.indexOf(u);
            if (k < 0) continue;
            b.passengers.splice(k, 1);
            u.state = 'idle'; u.targetId = null; u.targetPos = null; u.orders = []; u.holdPosition = false;
            u._removed = false;
            const s = this.findEjectSpot(b, taken, n);
            taken.push(s);
            u.x = s.x; u.y = s.y;
            this.entities.push(u);
            n++;
        }
        // owner request: the rally point of the block (right-click the ground with it selected), like the Barracks'
        if (n && b.rallyPoint && reason !== 'lost') {
            const out = list.filter(u => !u._removed && u.state === 'idle' && this.entities.includes(u));
            const slots = this.computeFormationPositions(out, b.rallyPoint.x, b.rallyPoint.y);
            out.forEach((u, i) => { u.state = 'move'; u.targetPos = slots[i]; });
        }
        if (n) {
            this.recalcPopulation();
            this.updateSelectionUI();
            this.updateCommandGrid();
            if (reason === 'lost') { sfx.playRadioAck('alert'); this.showRadio(`🚨 BARRACKS HOUSING LOST — ${n} RESTING SOLDIER${n > 1 ? 'S' : ''} EVACUATED.`); }
            else if (reason === 'done') { if (this.elapsedTime - (this._restOutAt || -99) > REST.msgEvery) { this._restOutAt = this.elapsedTime; this.showRadio(`🛏 ${n} SOLDIER${n > 1 ? 'S' : ''} RESTED — HEALED, FED AND READY FOR DUTY.`); } }
            else this.showRadio(`🛏 ${n} SOLDIER${n > 1 ? 'S' : ''} LEFT BARRACKS HOUSING.`);
        }
        return n;
    },

    onRestHouseLost(b) {
        if (b.passengers && b.passengers.length) this.releaseResters(b, b.passengers.slice(), 'lost');
    },

    // ------------------------------------------------------------------ interface -------------------------------
    restCommandSlots(blds, place) {
        const B = blds.filter(b => this.isRestHouse(b));
        if (!B.length) return;
        const inside = B.reduce((n, x) => n + (x.passengers || []).length, 0);
        const auto = B.every(x => x.restAuto === true);
        place(2, {
            icon: auto ? 'trn_auto_on' : 'trn_auto_off', cat: 'control', label: auto ? 'AUTO RELEASE' : 'KEEP INSIDE', hotkey: 'L',
            title: 'Auto Release Rested Troops',
            cost: auto ? 'ON — a soldier walks out once healed, fed and steady' : 'OFF (default) — everybody stays inside until RELEASE ALL',
            desc: `Off (the default): resting troops stay inside — healed, fed and kept steady — and keep their place in the squads until you release them. With AUTO RELEASE on, a resting soldier leaves by himself when he is at full health, not hungry and his morale is at least ${REST.doneMor}.`,
            active: auto,
            action: () => { B.forEach(x => { x.restAuto = !auto; }); this.updateCommandGrid(); this.updateSelectionUI(); }
        });
        place(3, {
            icon: 'trn_release', cat: 'control', label: 'RELEASE ALL', hotkey: 'Y',
            title: 'Release All Resting Troops',
            cost: inside ? `${inside} resting` : 'Nobody inside',
            desc: 'Every soldier resting in the selected Barracks Housing steps out at once and walks to the rally point, if you set one: right-click the ground with only the block selected.',
            disabled: inside === 0,
            action: () => { B.forEach(x => this.releaseResters(x, (x.passengers || []).slice(), 'manual')); }
        });
    },
    restGridSig(b) {
        if (!b || b.type !== 'housing') return '';
        return 'R' + (b.passengers || []).length + (b.restAuto === true ? 'a' : 'k');
    },
    restStatusParts(ent) {
        if (!ent || ent.type !== 'housing' || ent.category !== 'building' || ent.faction !== 'player' || ent.underConstruction || ent.ruined) return [];
        const list = ent.passengers || [];
        const parts = [`<span style="color:#7ee787">🛏 RESTING ${this.restSeatsUsed(ent)}/${REST.cap}</span>`];
        const left = this.restSupplyLeft(ent);
        parts.push(`<span class="xd" style="color:#7ee787">🛏 RESTING TROOPS HEAL ${REST.heal} HP/s, EAT WHEN HUNGRY AND REGAIN MORALE · SUPPLY AVAILABLE: ${left === Infinity ? '∞' : this.fmtSupply(left)} (NETWORK STORES + STANDING SUPPLY CARS WITHIN ${Math.round(REST.trainReach / TILE_SIZE)} TILES) · AUTO RELEASE ${ent.restAuto === true ? 'ON' : 'OFF — TROOPS STAY UNTIL RELEASED'}</span>`);
        if (ent._restWhy === 'nosupply') parts.push('<span style="color:#ff7b72">⚠ NO SUPPLY — NO HEALING OR RATIONS (MORALE STILL RECOVERS)</span>');
        parts.push(`<span class="xd" style="color:#3fb950">⚑ ${ent.rallyPoint ? 'RELEASED TROOPS WALK TO THE RALLY POINT' : 'RIGHT-CLICK THE GROUND TO SET A RALLY POINT FOR RELEASED TROOPS'}</span>`);
        if (!list.length) { parts.push('<span class="xd" style="color:#8b949e">EMPTY — RIGHT-CLICK THE BLOCK WITH TROOPS SELECTED TO LET THEM REST.</span>'); return parts; }
        const rows = list.slice(0, 12).map(u => `${(u.name || u.type).toUpperCase()} · HP ${Math.ceil(u.hp)}/${u.maxHp}${u.food !== undefined ? ` · FOOD ${Math.floor(u.food)}%` : ''}${typeof u.mor === 'number' && this.moraleOn() ? ` · MORALE ${Math.floor(u.mor)}` : ''}`);
        parts.push(`<span class="xd" style="color:#c9d1d9">${rows.join('<br>')}${list.length > 12 ? `<br>… +${list.length - 12} MORE` : ''}</span>`);
        return parts;
    }
});
