'use strict';
// V11.2: UNIVERSAL HOLD-R ROTATION, FORMATION PREVIEW & Q CANCEL
// ---------------------------------------------------------------------------------------------------------------
// One interaction for every directional preview: while R is HELD the preview's anchor stays fixed and the mouse
// steers its orientation (full circle); releasing R keeps that orientation and the mouse positions the preview
// again; clicking confirms through the action's own rules. Three previews plug in through `rotationKind()`:
//   • 'airstrike'  — the A-10 gun-run strip (airstrike.js): heading stored in `_airstrikeAngle`
//   • 'tac'        — a shaped fire-mission sheaf on the Tactical Map: `_tacLineAngle` (tactical-map.js). V11.3: EVERY
//                    shaped pattern rotates — LINE, COLUMN, SATURATE (the hex sheaf turns around its centre) and RING;
//                    only CONVERGE (a single point) has no orientation
//   • 'formation'  — a troop formation preview (`formPreview`: anchor + facing) confirmed with a click
// A quick TAP of R with no mouse movement is not a rotation: it falls back to the R command hotkey (COLLECTOR,
// RETURN TO HQ…) so nothing existing changes. Q cancels the most immediate active preview / placement / targeting
// (never a completed order); V11.3: Q is reserved for that alone — with nothing active it does nothing.
const ROTATION = { tapMs: 240, minPivotPx: 6 };
const TAC_ROTATABLE = new Set(['line', 'column', 'saturate', 'ring']);   // V11.3: patterns with an orientation

defineGameMethods({
    // which rotatable preview is active right now (null = none)
    rotationKind() {
        if (!this.running) return null;
        if (this.tacOpen) return (this._tacPending && TAC_ROTATABLE.has(this._tacPattern || 'converge')) ? 'tac' : null;
        if (this.targetingMode === 'airstrike') return 'airstrike';
        if (this.targetingMode || this.buildPlacementType || this.isDragBuilding) return null;
        if (this.formPreview) return 'formation';
        if (this.getSelectedMobileForces().filter(u => !u.landed).length >= 2) return 'formation';
        return null;
    },

    // R pressed: fix the anchor, start steering the orientation with the mouse. Returns false when nothing rotates.
    beginRotation() {
        const kind = this.rotationKind();
        if (!kind || (this.rot && this.rot.held)) return false;
        let anchor;
        if (kind === 'tac') anchor = { x: this._tacPending.x, y: this._tacPending.y };
        else if (kind === 'airstrike') anchor = { x: this.mouseWorld.x, y: this.mouseWorld.y };
        else {
            if (!this.formPreview) this.formPreview = { x: this.mouseWorld.x, y: this.mouseWorld.y, facing: null, fresh: true };
            anchor = { x: this.formPreview.x, y: this.formPreview.y };
        }
        this.rot = { held: true, kind, anchor, moved: false, at: performance.now() };
        return true;
    },

    // mouse moved while R is held: the preview turns to face the cursor from its anchor (smooth, every event)
    updateRotation() {
        const r = this.rot;
        if (!r || !r.held) return;
        const mp = r.kind === 'tac' ? this._tacHover : this.mouseWorld;
        if (!mp) return;
        if (Math.hypot(mp.x - r.anchor.x, mp.y - r.anchor.y) < ROTATION.minPivotPx) return;   // on the pivot: no direction yet
        r.moved = true;
        this.applyRotationAngle(r.kind, Math.atan2(mp.y - r.anchor.y, mp.x - r.anchor.x));
    },

    applyRotationAngle(kind, a) {
        if (kind === 'tac') {
            // the mouse points along the LINE itself (a COLUMN runs along the line of fire, a LINE across it);
            // V11.3: for SATURATE / RING the mouse direction is the sheaf's own orientation (first ring point / spoke)
            this._tacLineAngle = this._tacPattern === 'line' ? a - Math.PI / 2 : a;
            if (this._tacPending) { this._tacPending = this.tacBuildPending(this._tacPending.x, this._tacPending.y); this._tacPanelSig = null; }
        } else if (kind === 'airstrike') {
            this._airstrikeAngle = a;
        } else if (this.formPreview) {
            this.formPreview.facing = a; this.formPreview.fresh = false; this._formCache = null;
        }
    },

    // R released: the orientation stays, positioning is back to normal. Returns true for a quick TAP (no rotation).
    endRotation() {
        const r = this.rot;
        if (!r || !r.held) return false;
        r.held = false;
        const tap = !r.moved && performance.now() - r.at < ROTATION.tapMs;
        if (r.kind === 'formation' && this.formPreview && this.formPreview.fresh && !r.moved) { this.formPreview = null; this._formCache = null; }   // nothing was chosen
        return tap;
    },

    rotationActive() { return !!(this.rot && this.rot.held); },

    // the point an action is confirmed at while R is held: the fixed anchor, not the cursor
    rotationPoint(wx, wy) { const r = this.rot; return (r && r.held && r.anchor) ? { x: r.anchor.x, y: r.anchor.y } : { x: wx, y: wy }; },

    // Q / Escape: cancel the most immediate active action. Completed orders, buildings and queues are never touched;
    // no resource or item is spent by cancelling. Returns true if something was cancelled.
    cancelActiveAction() {
        if (this.rot && this.rot.held) this.rot.held = false;
        if (this.tacOpen) {
            if (this._tacPending) { this.tacCancelPending(); return true; }
            return false;
        }
        if (this.formPreview) { this.formPreview = null; this._formCache = null; sfx.playRadioAck('select'); return true; }
        if (this.targetingMode) {
            this.targetingMode = null; this.zoneDrag = null; this._airstrikeAngle = null;
            this._useItemId = null; this._useUnitId = null; this._deployItemId = null; this._installItemId = null;
            this.showRadio('TARGETING CANCELLED.');
            this.updateCommandGrid();
            return true;
        }
        if (this.buildPlacementType || this.isDragBuilding) {
            this.buildPlacementType = null; this.isDragBuilding = false; this.dragBuildTiles = []; this.dragBuildStart = null;
            this.updateRotateButtonUI(); this.updateCommandGrid(); sfx.playRadioAck('select');
            return true;
        }
        return false;
    },

    // ------------------------------------------------------------------ formation preview -----------------------
    // default heading of a formation placed at (x, y): from the selected units' centre toward it (the V9 rule)
    formationHeading(x, y) {
        const m = this.getSelectedMobileForces();
        if (!m.length) return 0;
        const ax = m.reduce((s, u) => s + u.x, 0) / m.length, ay = m.reduce((s, u) => s + u.y, 0) / m.length;
        return Math.atan2(y - ay, x - ax);
    },

    // slot positions of the preview, recomputed only when its inputs change (not every frame)
    formationPreviewSlots() {
        const fp = this.formPreview;
        if (!fp) return null;
        const mobile = this.getSelectedMobileForces().filter(u => !u.landed);
        if (!mobile.length) return null;
        const key = [Math.round(fp.x), Math.round(fp.y), fp.facing === null ? 'd' : fp.facing.toFixed(3), this.activeFormation, mobile.map(u => u.id).join('.'), this.navVersion || 0].join(',');
        if (this._formCache && this._formCache.key === key) return this._formCache.slots;
        const slots = this.computeFormationPositions(mobile, fp.x, fp.y, fp.facing);
        this._formCache = { key, slots, units: mobile };
        return slots;
    },

    // click on the preview: the formation move with the chosen facing (Shift keeps the preview for more waypoints)
    confirmFormationPreview(wx, wy, queue) {
        const mobile = this.getSelectedMobileForces();
        const fp = this.formPreview;
        if (!mobile.length) { this.formPreview = null; this._formCache = null; return false; }
        this.issueFormationMove(mobile, wx, wy, queue, fp && typeof fp.facing === 'number' ? fp.facing : null);
        if (!queue) { this.formPreview = null; this._formCache = null; }
        else { fp.x = wx; fp.y = wy; }
        return true;
    },

    renderFormationPreview(ctx) {
        const fp = this.formPreview;
        if (!fp) return;
        const slots = this.formationPreviewSlots();
        if (!slots) { this.formPreview = null; this._formCache = null; return; }
        const units = this._formCache.units;
        const heading = typeof fp.facing === 'number' ? fp.facing : this.formationHeading(fp.x, fp.y);
        const rotating = this.rotationActive() && this.rot.kind === 'formation';
        ctx.save();
        ctx.lineWidth = 1.5;
        slots.forEach((s, i) => {
            const u = units[i], r = u && u.category === 'vehicle' ? Math.max(8, (u.radius || 16) * 0.6) : 6;
            ctx.strokeStyle = 'rgba(126, 231, 135, 0.9)'; ctx.fillStyle = 'rgba(63, 185, 80, 0.22)';
            ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + Math.cos(heading) * (r + 5), s.y + Math.sin(heading) * (r + 5)); ctx.stroke();
        });
        // anchor, heading arrow and (while rotating) the steering line to the cursor
        ctx.strokeStyle = rotating ? '#ffd166' : 'rgba(126, 231, 135, 0.95)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(fp.x, fp.y, 5, 0, Math.PI * 2); ctx.stroke();
        const L = 46, ex = fp.x + Math.cos(heading) * L, ey = fp.y + Math.sin(heading) * L;
        ctx.beginPath(); ctx.moveTo(fp.x, fp.y); ctx.lineTo(ex, ey);
        ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(heading - 0.5) * 11, ey - Math.sin(heading - 0.5) * 11);
        ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(heading + 0.5) * 11, ey - Math.sin(heading + 0.5) * 11); ctx.stroke();
        if (rotating) { ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(255, 209, 102, 0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(fp.x, fp.y); ctx.lineTo(this.mouseWorld.x, this.mouseWorld.y); ctx.stroke(); ctx.setLineDash([]); }
        ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = rotating ? '#ffd166' : '#7ee787';
        const deg = Math.round((((heading * 180 / Math.PI) % 360) + 360) % 360);
        ctx.fillText(`${this.activeFormation.toUpperCase()} · FACING ${deg}° · ${rotating ? 'RELEASE R TO KEEP' : 'HOLD R: ROTATE'} · CLICK: CONFIRM · Q: CANCEL`, fp.x - 118, fp.y - 56);
        ctx.restore();
    }
});
