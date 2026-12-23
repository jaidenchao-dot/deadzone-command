'use strict';
// V15 (owner checklist: "Add a 'Protect Unit' action that will make selected troops follow/surround a certain unit"):
// PROTECT UNIT [B]
// ---------------------------------------------------------------------------------------------------------------
// • Select troops / vehicles / helicopters, press PROTECT [B] (targetingMode 'protect') and click a FRIENDLY unit or
//   vehicle (the VIP). Each protector gets the order kind 'protect' { targetId } (Shift queues it like any order;
//   Stop or any new order ends it — protecting never ends by itself while the VIP lives).
// • Formation: the protectors share a ring around the VIP (`protectSlot`): evenly spread, its radius grows with their
//   number and size, turned with the VIP's heading so the ring keeps its shape while it moves. A protector walks /
//   drives / flies to its spot and keeps following it; one that has reached its spot faces outward.
// • Guarding: every 0.4 s each protector looks for the nearest visible enemy within PROTECT.guardR of the VIP. In
//   weapon range it engages it (ordinary aiming, line of fire, magazines, strict targeting); out of range it moves
//   toward it — but never further than PROTECT.leash from the VIP — and falls back to its spot when the threat is gone.
//   Automatic fire at anything else in range carries on while moving (autoEngage), exactly as for a move order.
// • The VIP boards a transport → the protectors follow that vehicle; the VIP dies → the order ends with a radio note.
// • Planes (fixed-wing), the towed mortar and train cars cannot protect (planes never hover; the mortar has no engine).
// Saved: the order and `protectId` are plain unit fields; `_prot*` timers are transient (re-created on demand).
const PROTECT = {
    ring: 26,          // ring radius for a lone protector (px) …
    perUnit: 4,        // … + this much per protector (the circumference has to hold them)
    tol: 14,           // close enough to its spot
    guardR: 230,       // enemies this close to the VIP are engaged
    leash: 150,        // a protector never chases further than this from the VIP
    rescan: 0.4
};

defineGameMethods({
    // who may protect: player units & vehicles that move by themselves (helicopters yes, planes / mortar / train cars no)
    canProtect(u) {
        return !!u && u.faction === 'player' && !u._removed && (u.category === 'unit' || u.category === 'vehicle') &&
            u.type !== 'mortar' && !(u.canFly && PLANE_TYPES.has(u.type));
    },
    // who may be protected: any friendly unit or vehicle (aircraft included — ground troops follow underneath)
    canBeProtected(e) {
        return !!e && e.faction === 'player' && !e._removed && (e.category === 'unit' || e.category === 'vehicle') && e.hp > 0;
    },

    // ------------------------------------------------------------------ command ---------------------------------
    protectCommandSlots(selected, place) {
        const pro = selected.filter(e => this.canProtect(e));
        if (!pro.length) return;
        const on = pro.filter(u => u.state === 'protect');
        const vip = on.length ? this.protectVip(on[0]) : null;
        place(23, {
            icon: 'protect', cat: 'control', label: on.length ? 'PROTECT: ON' : 'PROTECT', hotkey: 'B',
            title: on.length && vip ? `Protecting ${vip.name}` : 'Protect Unit',
            cost: 'Then click a friendly unit or vehicle · Shift queues · Stop ends it',
            desc: 'The selected troops follow the unit you click and surround it in a ring that moves with it. Enemies that come close to it are engaged — protectors chase them only a short way and return to their spot. Works for soldiers, vehicles and helicopters (planes cannot hover). If the protected unit boards a transport they follow the transport.',
            active: this.targetingMode === 'protect' || on.length > 0,
            action: () => this.startProtectTargeting()
        });
    },
    startProtectTargeting() {
        if (this.targetingMode === 'protect') { this.targetingMode = null; this.updateCommandGrid(); return; }
        const pro = this.getSelectedMobileForces().filter(u => this.canProtect(u));
        if (!pro.length) { sfx.playRadioAck('alert'); this.showRadio('🛡 NOTHING SELECTED THAT CAN PROTECT (PLANES AND THE TOWED MORTAR CANNOT).'); return; }
        this.buildPlacementType = null;
        this.updateRotateButtonUI();
        this.targetingMode = 'protect';
        sfx.playRadioAck('select');
        this.showRadio('🛡 PROTECT: CLICK THE FRIENDLY UNIT OR VEHICLE TO GUARD · SHIFT QUEUES · Q CANCELS.');
        this.updateCommandGrid();
    },
    // click while targeting: the nearest friendly unit / vehicle under the cursor
    confirmProtectClick(wx, wy, queue) {
        let vip = null, best = Infinity;
        for (const e of this.entities) {
            if (!this.canBeProtected(e)) continue;
            const d = Math.hypot(e.x - wx, e.y - wy);
            if (d <= (e.radius || 10) + 14 && d < best) { best = d; vip = e; }
        }
        if (!vip) { sfx.playRadioAck('alert'); this.showRadio('🛡 CLICK A FRIENDLY UNIT OR VEHICLE TO PROTECT (Q CANCELS).'); return false; }
        const pro = this.getSelectedMobileForces().filter(u => this.canProtect(u) && u.id !== vip.id);
        if (!pro.length) { sfx.playRadioAck('alert'); this.showRadio('🛡 A UNIT CANNOT PROTECT ITSELF — SELECT OTHER TROOPS FIRST.'); return false; }
        const n = this.issueOrders(pro, { kind: 'protect', targetId: vip.id }, queue);
        this.pings.push({ x: vip.x, y: vip.y, color: '#79c0ff', life: 0.8, maxLife: 0.8 });
        sfx.playRadioAck(n || queue ? 'confirm' : 'alert');
        this.showRadio(`🛡 ${pro.length} UNIT(S) ${queue ? 'WILL PROTECT' : 'PROTECTING'} ${vip.name.toUpperCase()}.`);
        this.targetingMode = null;
        this.updateCommandGrid();
        this.updateSelectionUI();
        return true;
    },
    // order kind 'protect' (command-queue.js applyOrder)
    applyProtectOrder(u, o) {
        if (!this.canProtect(u) || o.targetId === u.id) return false;
        const vip = this.getEntityById(o.targetId) || this.protectCarrierOf(o.targetId);
        if (!vip || vip.faction !== 'player') return false;
        // a landed helicopter lifts off first (same rule as a move order)
        if ((u.landed || (u.flightTransition > 0 && u.flightDir < 0)) && !this.ensureAirborneForMove(u)) return false;
        u.state = 'protect'; u.protectId = o.targetId; u.targetId = null; u.targetPos = null;
        u._protT = 0; u._protThreat = null;
        return true;
    },

    // ------------------------------------------------------------------ lookups ---------------------------------
    // the vehicle carrying passenger `id` (checked at most twice a second per protector)
    protectCarrierOf(id) {
        for (const e of this.entities) if (e.passengers && e.passengers.length && e.passengers.some(p => p.id === id)) return e;
        return null;
    },
    // the entity a protector guards right now (the VIP itself, or the transport it rides in)
    protectVip(u) {
        const v = this.getEntityById(u.protectId);
        if (v && v.hp > 0) return v;
        if (u._protCarT > this.elapsedTime && u._protCar) { const c = this.getEntityById(u._protCar); if (c) return c; }
        const c = this.protectCarrierOf(u.protectId);
        u._protCar = c ? c.id : null; u._protCarT = this.elapsedTime + 0.5;
        return c;
    },
    // every unit protecting `vip` (by id), stable order
    protectorsOf(vipId) {
        return this.entities.filter(e => e.state === 'protect' && e.protectId === vipId && e.faction === 'player').sort((a, b) => a.id - b.id);
    },
    // this protector's spot on the ring around the VIP
    protectSlot(u, vip) {
        const k = this.frameStamp + ':' + u.protectId;
        if (!this._protRing || this._protRing.k !== k) {
            const list = this.protectorsOf(u.protectId);
            const big = list.reduce((m, e) => Math.max(m, e.radius || 10), 0);
            this._protRing = { k, ids: list.map(e => e.id), R: PROTECT.ring + PROTECT.perUnit * list.length + (vip.radius || 10) + big };
        }
        const ring = this._protRing, n = Math.max(1, ring.ids.length), i = Math.max(0, ring.ids.indexOf(u.id));
        const a = (vip.angle || 0) + (i / n) * Math.PI * 2;
        return { x: vip.x + Math.cos(a) * ring.R, y: vip.y + Math.sin(a) * ring.R, a };
    },

    // ------------------------------------------------------------------ per frame -------------------------------
    // friendly-units.js: called while state === 'protect'. Returns true (it handled the frame).
    updateProtect(ent, dt) {
        const vip = this.protectVip(ent);
        if (!vip || vip === ent) {
            const nm = ent._protName || 'THE PROTECTED UNIT';
            ent.state = 'idle'; ent.protectId = null; ent._protThreat = null;
            if (!this._protLostAt || this.elapsedTime - this._protLostAt > 3) { this._protLostAt = this.elapsedTime; this.showRadio(`🛡 ${nm.toUpperCase()} WAS LOST — PROTECTORS HOLD WHERE THEY ARE.`); }
            if (this.selectedIds.has(ent.id)) { this.updateCommandGrid(); this.updateSelectionUI(); }
            return true;
        }
        ent._protName = vip.name;
        // threat near the VIP (visible enemies only, same fog rule as Auto Pursue)
        ent._protT = (ent._protT || 0) - dt;
        if (ent._protT <= 0) {
            ent._protT = PROTECT.rescan + Math.random() * 0.1;
            const t = ent.unarmed ? null : this.findNearestEnemy(vip.x, vip.y, PROTECT.guardR, false, e => e.hp > 0 && this.areHostile('player', e.faction));
            ent._protThreat = t ? t.id : null;
        }
        const threat = ent._protThreat ? this.getEntityById(ent._protThreat) : null;
        if (threat && threat.hp > 0 && !ent.unarmed && this.hasAmmo(ent)) {
            const d = Math.hypot(threat.x - ent.x, threat.y - ent.y), rng = this.effectiveRange(ent);
            if (d <= rng) { this.engageTarget(ent, threat, dt); return true; }
            // close in along the line to the threat, never beyond the leash around the VIP
            const k = Math.max(0, (d - rng * 0.85) / d);
            let px = ent.x + (threat.x - ent.x) * k, py = ent.y + (threat.y - ent.y) * k;
            const dv = Math.hypot(px - vip.x, py - vip.y);
            if (dv > PROTECT.leash) { px = vip.x + (px - vip.x) * PROTECT.leash / dv; py = vip.y + (py - vip.y) * PROTECT.leash / dv; }
            if (Math.hypot(px - ent.x, py - ent.y) > PROTECT.tol) {
                this.moveEntityToward(ent, px, py, dt);
                this.autoEngage(ent, dt, false);
                return true;
            }
            this.autoEngage(ent, dt, true);
            return true;
        }
        const s = this.protectSlot(ent, vip);
        const d = Math.hypot(s.x - ent.x, s.y - ent.y);
        if (d > PROTECT.tol) {
            this.moveEntityToward(ent, s.x, s.y, dt);
            if (!ent.unarmed) this.autoEngage(ent, dt, false);
            return true;
        }
        // on its spot: face outward (infantry body; turrets rest that way) and fire at anything in range
        if (!ent.unarmed && this.autoEngage(ent, dt, true)) return true;
        if (ent.category === 'unit' && !ent.canFly) {
            const da = Math.atan2(Math.sin(s.a - ent.angle), Math.cos(s.a - ent.angle));
            ent.angle += Math.sign(da) * Math.min(Math.abs(da), dt * 4);
        }
        return true;
    },

    // ------------------------------------------------------------------ HUD / render ----------------------------
    protectStatusParts(ent) {
        const p = [];
        if (ent.state === 'protect') {
            const v = this.protectVip(ent);
            if (v) p.push(`<span style="color:#79c0ff">🛡 PROTECTING ${v.name.toUpperCase()}${v.id !== ent.protectId ? ' (ABOARD)' : ''}</span>`);
        }
        const n = this.entities.reduce((a, e) => a + (e.state === 'protect' && e.protectId === ent.id ? 1 : 0), 0);
        if (n) p.push(`<span class="cmp" style="color:#79c0ff">🛡 GUARDED BY ${n}</span>`);
        return p;
    },
    // dashed ring + tethers while a protector or a guarded unit is selected
    renderProtectOverlay(ctx) {
        if (!this.selectedIds.size) return;
        const vips = new Set();
        // Optimization pass: the protected ids are collected ONCE per frame (it used to scan every entity for every selected unit)
        let guarded = null;
        for (const id of this.selectedIds) {
            const e = this.getEntityById(id);
            if (!e) continue;
            if (e.state === 'protect' && e.protectId !== null && e.protectId !== undefined) { vips.add(e.protectId); }
            else {
                if (!guarded) { guarded = new Set(); for (const o of this.entities) if (o.state === 'protect') guarded.add(o.protectId); }
                if (guarded.has(e.id)) vips.add(e.id);
            }
            if (vips.size > 6) break;
        }
        if (!vips.size) return;
        ctx.save();
        for (const vid of vips) {
            const pro = this.protectorsOf(vid);
            if (!pro.length) continue;
            const vip = this.protectVip(pro[0]);
            if (!vip) continue;
            const R = PROTECT.ring + PROTECT.perUnit * pro.length + (vip.radius || 10) + pro.reduce((m, e) => Math.max(m, e.radius || 10), 0);
            ctx.strokeStyle = 'rgba(121, 192, 255, 0.55)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
            ctx.beginPath(); ctx.arc(vip.x, vip.y, R, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = 'rgba(121, 192, 255, 0.18)'; ctx.setLineDash([2, 6]);
            ctx.beginPath(); ctx.arc(vip.x, vip.y, PROTECT.guardR, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
            ctx.strokeStyle = 'rgba(121, 192, 255, 0.35)'; ctx.lineWidth = 1;
            for (const u of pro) { ctx.beginPath(); ctx.moveTo(u.x, u.y); ctx.lineTo(vip.x, vip.y); ctx.stroke(); }
            ctx.fillStyle = '#79c0ff'; ctx.font = '11px VT323, monospace'; ctx.textAlign = 'center';
            ctx.fillText(`🛡 ${pro.length}`, vip.x, vip.y - (vip.radius || 10) - 10);
        }
        ctx.restore();
    }
});
