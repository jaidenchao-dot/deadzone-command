'use strict';
// ROCKET TRUCK UPDATE (owner request after the Humvee crew update; still V14)
// ---------------------------------------------------------------------------------------------------------------
// • Range 430 -> 860 and rockets 36 -> 72 (VEHICLE_DEFS / LOADOUTS; saves from before keep their trucks, which are
//   brought to the new range and rack size in migrateLoadedEntities — the extra racks start EMPTY, nothing is free).
// • AUTO ATTACK [N] (per truck, `ent.autoAttackOff`, default ON = the old behaviour): OFF = the truck never picks a
//   target by itself (no automatic fire, no Auto Pursue); explicit orders — right-click attack, Strict Target, FIRE
//   SALVO — still fire.
// • FIRE SALVO [F] (like the howitzer's SINGLE SALVO): click a ground point — the truck drives until the point is inside
//   its range, swings the launcher onto it and fires ONE normal 6-rocket salvo there (same damage, spread, ammunition and
//   reload as any salvo), then stands. Order kind 'rsalvo' (Shift queues several), targeting mode 'rocket_salvo'
//   (Q / right-click cancel through the generic targeting step). Visibility is not needed — it is area fire.
const ROCKET_TRUCK = {
    minRange: 110,     // px — the launcher cannot put a salvo on top of itself
    timeout: 90,       // s — an order that cannot be completed (no route, no ammunition arriving) gives up
    rangeMargin: 10    // px inside the maximum range before it stops driving
};

defineGameMethods({
    isRocketTruck(e) { return !!e && e.type === 'rockettruck' && e.category === 'vehicle' && e.faction === 'player' && !e._removed; },

    // ------------------------------------------------------------------ AUTO ATTACK toggle ---------------------
    toggleRocketAutoAttack(trucks) {
        trucks = trucks.filter(t => this.isRocketTruck(t));
        if (!trucks.length) return;
        const turnOn = trucks.some(t => t.autoAttackOff);
        trucks.forEach(t => {
            t.autoAttackOff = !turnOn;
            if (!turnOn) { t._autoTid = null; t._autoScanAt = 0; }
        });
        sfx.playRadioAck('select');
        this.showRadio(turnOn ? `🚀 AUTO ATTACK ON — ${trucks.length} ROCKET TRUCK(S) ENGAGE VISIBLE ENEMIES WITHIN ${Math.round(VEHICLE_DEFS.rockettruck.range / TILE_SIZE)} TILES ON THEIR OWN.`
                              : `🛑 AUTO ATTACK OFF — ${trucks.length} ROCKET TRUCK(S) FIRE ONLY ON YOUR ORDERS (ATTACK, STRICT TARGET, FIRE SALVO [F]).`);
        this.updateCommandGrid();
        this.updateSelectionUI();
    },

    // ------------------------------------------------------------------ FIRE SALVO -----------------------------
    startRocketSalvoTargeting(trucks) {
        trucks = trucks.filter(t => this.isRocketTruck(t));
        if (!trucks.length) return;
        if (this.targetingMode === 'rocket_salvo') { this.targetingMode = null; this._rsUnitIds = null; this.updateCommandGrid(); return; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        this.targetingMode = 'rocket_salvo';
        this._rsUnitIds = trucks.map(t => t.id);
        sfx.playRadioAck('select');
        this.showRadio(`🚀 FIRE SALVO: CLICK THE TARGET AREA (UP TO ${Math.round(VEHICLE_DEFS.rockettruck.range / TILE_SIZE)} TILES — FARTHER AND THE TRUCK DRIVES INTO RANGE FIRST) · SHIFT QUEUES · Q CANCELS.`);
        this.updateCommandGrid();
    },

    rocketSalvoUnits() { return (this._rsUnitIds || []).map(id => this.getEntityById(id)).filter(t => this.isRocketTruck(t)); },

    confirmRocketSalvo(wx, wy, queue) {
        const trucks = this.rocketSalvoUnits();
        if (!trucks.length) { this.targetingMode = null; this._rsUnitIds = null; this.updateCommandGrid(); return true; }
        if (!this.worldPointValid(wx, wy)) { sfx.playRadioAck('alert'); this.showRadio('🚀 OUTSIDE THE OPERATIONAL AREA.'); return false; }
        const n = this.issueOrders(trucks, () => ({ kind: 'rsalvo', x: wx, y: wy }), queue);
        this.pings.push({ x: wx, y: wy, color: '#ffa657', life: 0.9, maxLife: 0.9 });
        sfx.playRadioAck(n || queue ? 'confirm' : 'alert');
        this.showRadio(n || queue ? `🚀 ${trucks.length} ROCKET TRUCK(S): SALVO ${queue ? 'QUEUED' : 'ORDERED'} ON ${this.formatGrid(wx, wy)}.` : '🚀 NO ROCKET TRUCK COULD TAKE THE ORDER (OUT OF ROCKETS OR TOO CLOSE).');
        this.targetingMode = null; this._rsUnitIds = null;
        this.updateCommandGrid(); this.updateSelectionUI();
        return true;
    },

    // order kind 'rsalvo' (command-queue.js applyOrder)
    applyRocketSalvoOrder(u, o) {
        if (!this.isRocketTruck(u) || !this.worldPointValid(o.x, o.y)) return false;
        if (!this.hasAmmo(u)) { this.onOutOfAmmo(u); return false; }
        if (Math.hypot(o.x - u.x, o.y - u.y) < ROCKET_TRUCK.minRange) {
            if (this.selectedIds.has(u.id)) this.showRadio(`🚀 ${u.name.toUpperCase()}: TARGET TOO CLOSE — MINIMUM ${ROCKET_TRUCK.minRange} PX.`);
            return false;
        }
        u.state = 'rsalvo'; u.targetId = null; u.targetPos = { x: o.x, y: o.y };
        u._rsFired = false; u._rsT = 0;
        return true;
    },

    endRocketSalvo(u, msg) {
        u.state = 'idle'; u.targetPos = null; u._rsFired = false; u._rsT = 0;
        if (msg && this.selectedIds.has(u.id)) this.showRadio(msg);
    },

    // updateFriendlyMobile → while the truck works a FIRE SALVO order. Returns true when it took the frame.
    updateRocketSalvo(u, dt) {
        if (u.state !== 'rsalvo') return false;
        const p = u.targetPos;
        if (!p) { this.endRocketSalvo(u, null); return false; }
        u._rsT = (u._rsT || 0) + dt;
        // the salvo left the rails: wait until the last rocket of the burst is away, then the order is done
        if (u._rsFired) {
            this.coastEntity(u, dt);
            if (!(u.burstLeft > 0)) this.endRocketSalvo(u, null);
            return true;
        }
        if (u._rsT > ROCKET_TRUCK.timeout) { this.endRocketSalvo(u, `🚀 ${u.name.toUpperCase()}: SALVO ORDER ABANDONED — COULD NOT FIRE.`); return true; }
        if (!this.hasAmmo(u)) { this.onOutOfAmmo(u); this.endRocketSalvo(u, null); return true; }
        const d = Math.hypot(p.x - u.x, p.y - u.y);
        if (d > this.effectiveRange(u) - ROCKET_TRUCK.rangeMargin) {
            this.moveEntityToward(u, p.x, p.y, dt);
            this.aimAt(u, p.x, p.y, dt, false);   // the launcher already swings toward the target on the way
            return true;
        }
        this.coastEntity(u, dt);
        const aligned = this.aimAt(u, p.x, p.y, dt, false);
        u._aimTid = null;
        if (aligned && this.tryFire(u, p.x, p.y)) u._rsFired = true;
        return true;
    },

    // ------------------------------------------------------------------ UI -----------------------------------
    rocketTruckCommandSlots(selected, place) {
        const trucks = selected.filter(e => this.isRocketTruck(e));
        if (!trucks.length) return;
        const allOn = trucks.every(t => !t.autoAttackOff), mixed = !allOn && trucks.some(t => !t.autoAttackOff);
        const tiles = Math.round(VEHICLE_DEFS.rockettruck.range / TILE_SIZE);
        place(15, {
            icon: allOn ? 'auto_atk_on' : 'auto_atk_off', cat: allOn ? 'combat' : 'control',
            label: `AUTO ATTACK: ${allOn ? 'ON' : (mixed ? 'MIXED' : 'OFF')}`, hotkey: 'N',
            title: 'Automatic attack ' + (allOn ? 'ON' : 'OFF'),
            cost: allOn ? `Engages visible enemies within ${tiles} tiles by itself` : 'Fires only on orders (attack, strict target, FIRE SALVO)',
            desc: 'ON (default): the truck picks targets by itself and fires a salvo at any visible enemy inside its range. OFF: it never chooses a target on its own (no automatic fire, no Auto Pursue) — right-click attacks, Strict Target and FIRE SALVO still fire. Each truck remembers its own setting.',
            active: allOn,
            action: () => this.toggleRocketAutoAttack(trucks)
        });
        const loaded = trucks.filter(t => this.hasAmmo(t));
        place(16, {
            icon: 'rkt_salvo', label: 'FIRE SALVO', hotkey: 'F',
            title: 'Fire one salvo on a ground point',
            cost: () => `${trucks.reduce((a, t) => a + Math.floor(t.ammo && t.ammo.rockets !== undefined ? t.ammo.rockets : 0), 0)} rockets aboard · range ${tiles} tiles · Shift queues`,
            desc: `Like the howitzer's SINGLE SALVO: click any ground point — each selected truck drives until the point is inside its ${tiles}-tile range, turns the launcher onto it and fires ONE salvo of ${VEHICLE_DEFS.rockettruck.burst} rockets there (normal damage, spread, ammunition use and reload). The target does not need to be visible. Q / right-click cancels the targeting; STOP cancels the order.`,
            active: this.targetingMode === 'rocket_salvo',
            disabled: !loaded.length && this.targetingMode !== 'rocket_salvo',
            action: () => this.startRocketSalvoTargeting(loaded.length ? loaded : trucks)
        });
    },

    rocketTruckStatusParts(ent) {
        const out = [];
        if (!this.isRocketTruck(ent)) return out;
        out.push(ent.autoAttackOff ? '<span style="color:#8b949e">AUTO ATTACK OFF</span>' : '<span class="xd" style="color:#7ee787">AUTO ATTACK ON</span>');
        if (ent.state === 'rsalvo' && ent.targetPos) {
            const d = Math.hypot(ent.targetPos.x - ent.x, ent.targetPos.y - ent.y);
            out.push(`<span style="color:#ffa657">🚀 ${ent._rsFired ? 'SALVO AWAY' : (d > this.effectiveRange(ent) - ROCKET_TRUCK.rangeMargin ? 'MOVING INTO RANGE' : (ent.reloading > 0 ? 'RELOADING' : 'LAYING THE LAUNCHER'))} · ${this.formatGrid(ent.targetPos.x, ent.targetPos.y)}</span>`);
        }
        return out;
    },

    // targeting preview: the salvo's spread at the cursor and each truck's range
    renderRocketSalvoPreview(ctx) {
        if (this.targetingMode !== 'rocket_salvo') return;
        const mx = this.mouseWorld.x, my = this.mouseWorld.y;
        for (const t of this.rocketSalvoUnits()) {
            const R = this.effectiveRange(t), inR = Math.hypot(mx - t.x, my - t.y) <= R;
            ctx.strokeStyle = inR ? 'rgba(255, 166, 87, 0.45)' : 'rgba(255, 166, 87, 0.2)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
            ctx.beginPath(); ctx.arc(t.x, t.y, R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
            if (!inR) { ctx.strokeStyle = 'rgba(255, 166, 87, 0.35)'; ctx.setLineDash([3, 5]); ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(mx, my); ctx.stroke(); ctx.setLineDash([]); }
        }
        const sp = (VEHICLE_DEFS.rockettruck.burstSpread || 46) / 2 + (VEHICLE_DEFS.rockettruck.splash || 54);
        ctx.fillStyle = 'rgba(255, 120, 50, 0.12)'; ctx.strokeStyle = '#ffa657'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(mx, my, sp, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(mx - 8, my); ctx.lineTo(mx + 8, my); ctx.moveTo(mx, my - 8); ctx.lineTo(mx, my + 8); ctx.stroke();
        ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = '#ffa657';
        ctx.fillText(`ROCKET SALVO ${this.formatGrid(mx, my)} · CLICK TO FIRE · Q CANCELS`, mx - 110, my - sp - 8);
    }
});
