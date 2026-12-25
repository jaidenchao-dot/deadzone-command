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
// V11.4: Q is the UNIVERSAL cancel — after pending actions it also drops a command selection and finally the current
// unit / building selection, one level per press (CANCEL_STEPS).
const ROTATION = { tapMs: 240, minPivotPx: 6 };
const TAC_ROTATABLE = new Set(['line', 'column', 'saturate', 'ring']);   // V11.3: patterns with an orientation

// V11.4: the cancellation registry behind Q. Every interaction mode that can be "in progress" has ONE entry here:
// `active(g)` says whether it is, `cancel(g)` releases all of its temporary state (previews, cursors, pending ids).
// Order = priority; `level` documents the tier (1 pending action, 2 command selection, 3 selection). A new mode only
// needs a new entry — no key handler of its own.
const CANCEL_STEPS = [
    { name: 'start-setup', level: 1, active: g => !!g._startPick, cancel: g => g.cancelStartSetup() },   // V15: choice of the starting situation
    // V11.6: an open Control Panel dropdown is the most immediate thing on screen
    { name: 'control-panel', level: 1, active: g => !!g.cpOpen, cancel: g => g.closeControlPanel() },
    // Formation System Revamp: the formation bar's CUSTOM ▾ menu and the Formation Editor
    { name: 'form-menu', level: 1, active: g => !!g.formMenuOpen, cancel: g => g.closeFormationMenu() },
    { name: 'group-menu', level: 1, active: g => !!g.groupMenuOpen, cancel: g => g.closeGroupMenu() },   // V15: SQUADS ▾ list
    { name: 'overlay-menu', level: 1, active: g => !!g.ovlMenuOpen, cancel: g => g.closeOverlayMenu() },   // owner request (V15): OVERLAYS ▾ checklist
    { name: 'notice-letter', level: 1, active: g => !!g._noticeOpen && !!g.running, cancel: g => g.closeNotice() },   // Notifications: an open message
    // V13 (bomber payloads): a confirmation dialog (cancel button) and the Airbase payload screen
    // (the dialog comes before the editor / army screen: it may have been opened from them)
    { name: 'confirm', level: 1, active: g => !!g.confirmOpen, cancel: g => g.cancelConfirmDialog() },
    { name: 'form-editor', level: 1, active: g => !!g.formEdOpen, cancel: g => g.closeFormationEditor() },
    { name: 'army-screen', level: 1, active: g => !!g.armyOpen, cancel: g => g.closeArmyScreen() },   // Army Command Center
    { name: 'droid-screen', level: 1, active: g => !!g.droidOpen, cancel: g => g.closeDroidScreen() },   // owner request (V15): DROID CONTROL
    { name: 'payload', level: 1, active: g => !!g.payloadOpen, cancel: g => g.closePayloadManager() },
    // --- screens layered over the battlefield: their own pending action first, then their selection, then the screen
    { name: 'tac-pending', level: 1, active: g => g.tacOpen && !!g._tacPending, cancel: g => g.tacCancelPending() },
    { name: 'tac-assets', level: 2, active: g => g.tacOpen && g.tacSelected().length > 0, cancel: g => { g.tacClearSelection(); sfx.playRadioAck('select'); } },
    { name: 'tac-idle', level: 4, noop: true, active: g => g.tacOpen, cancel: () => {} },   // the map stays open (Tab / Esc close it); the units under it stay selected
    { name: 'tech-tree', level: 1, active: g => !!g.techOpen, cancel: g => g.closeTechTree() },
    { name: 'data-logs', level: 1, active: g => !!g.logsOpen, cancel: g => g.closeDataLogs() },   // V13
    { name: 'statistics', level: 1, active: g => !!g.statsOpen, cancel: g => g.closeStatistics() },   // V13 (resource storage)
    { name: 'contracts', level: 1, active: g => !!g.contractsOpen, cancel: g => g.closeContracts() },
    { name: 'lab-modal', level: 1, active: g => !!g.labOpen, cancel: g => g.closeLabModal() },   // Story (lab): the laboratory overlay   // Contracts
    { name: 'rail-modal', level: 1, active: g => !!g.railOpen, cancel: g => g.closeRailModal() },   // V14: railway screen
    // V14 (railway network manager): a pending SEND TO pick first, then the screen
    { name: 'railnet-pick', level: 1, active: g => !!g.railnetOpen && g._rn && g._rn.pickSend != null, cancel: g => { g._rn.pickSend = null; g._rnSig = null; g.refreshRailNetPanel(true); } },
    { name: 'railnet', level: 1, active: g => !!g.railnetOpen, cancel: g => g.closeRailNet() },
    { name: 'guidebook', level: 1, active: g => !!g.guideOpen, cancel: g => g.closeGuidebook() },   // V14 (guidebook)
    // --- level 1: pending targeting / placement / preview on the main map
    { name: 'formation-preview', level: 1, active: g => !!g.formPreview, cancel: g => { g.formPreview = null; g._formCache = null; sfx.playRadioAck('select'); } },
    { name: 'targeting', level: 1, active: g => !!g.targetingMode || !!g.zoneDrag, cancel: g => {
        const shaping = g.targetingMode === 'zone' && g._zoneAdd; g._zoneAdd = false;   // owner request (V15): ADD TO ZONE ends, the shape stays
        g.targetingMode = null; g.zoneDrag = null; g._airstrikeAngle = null; g._oblitUnitId = null;   // V13: Obliteration targeting
        g._bombUnitIds = null; g._carpetAngle = null;   // V13: Bomber TARGET LOCATION / carpet strip
        g._rsUnitIds = null; g._mortarIds = null; g._hitchIds = null; g._jetIds = null; g._jetAngle = null; g._swAddId = null; g._armyPlace = null; g._armyAngle = null;   // rocket truck / mortar / Strike Aircraft targeting
        if (g.cancelTrackLayTargeting) g.cancelTrackLayTargeting();   // V14 (track layer): LAY RAILROAD preview
        g._useItemId = null; g._useUnitId = null; g._deployItemId = null; g._installItemId = null; g._installMechId = null;
        g.showRadio(shaping ? 'ZONE SHAPE FINISHED.' : 'TARGETING CANCELLED.');
        g.updateSelectionUI();
    } },
    { name: 'placement', level: 1, active: g => !!g.buildPlacementType || !!g.isDragBuilding, cancel: g => {
        g.buildPlacementType = null; g.isDragBuilding = false; g.dragBuildTiles = []; g.dragBuildStart = null;
        g.updateRotateButtonUI(); g.updateCommandGrid(); sfx.playRadioAck('select');
    } },
    { name: 'box-select', level: 1, active: g => !!g.isDragging, cancel: g => { g.isDragging = false; } },
    // --- level 2: a command selection waiting for its confirmation
    { name: 'rail-menu', level: 2, active: g => !!g.railMenu, cancel: g => { g.railMenu = false; g.updateCommandGrid(); sfx.playRadioAck('select'); } },   // V14: railway build submenu
    { name: 'item-selected', level: 2, active: g => !!g._selItemId, cancel: g => { g._selItemId = null; sfx.playRadioAck('select'); g.updateSelectionUI(); } },
    // --- level 3: the selection itself
    { name: 'selection', level: 3, active: g => g.selectedIds.size > 0, cancel: g => g.clearSelection() }
];

defineGameMethods({
    // which rotatable preview is active right now (null = none)
    rotationKind() {
        if (!this.running) return null;
        if (this.tacOpen) return (this._tacPending && TAC_ROTATABLE.has(this._tacPattern || 'converge')) ? 'tac' : null;
        if (this.targetingMode === 'airstrike') return 'airstrike';
        if (this.targetingMode === 'obliterate') return 'obliterate';   // V13: the Demolitionist's SATURATE sheaf
        if (this.targetingMode === 'bomb_carpet') return 'carpet';      // V13: the carpet-bombing strip
        if (this.targetingMode === 'army_rally') return 'army';   // Army Command Center: the front of the gathering army
        if (this.targetingMode === 'jet_gunrun') return 'gunrun';       // Strike Aircraft: the gun-run strip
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
        else if (kind === 'airstrike' || kind === 'obliterate' || kind === 'carpet' || kind === 'gunrun' || kind === 'army') anchor = { x: this.mouseWorld.x, y: this.mouseWorld.y };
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
        } else if (kind === 'carpet') {
            this._carpetAngle = a;   // V13: the run direction along the strip
        } else if (kind === 'gunrun') {
            this._jetAngle = a;      // Strike Aircraft: the run direction along the gun strip
        } else if (kind === 'army') {
            this._armyAngle = a;   // Army Command Center
        } else if (kind === 'obliterate') {
            this._oblitAngle = a;   // V13: the sheaf's orientation (first ring point toward the mouse)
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

    // Q: THE universal cancel (V11.4). One press cancels exactly ONE thing — the most immediate interaction that is
    // active, found by walking CANCEL_STEPS (below) from the top:
    //   1. an active targeting / placement / rotation / preview   2. a command selection awaiting confirmation
    //   3. the current unit / building / group selection          4. nothing active -> nothing happens
    // So Q during A-10 targeting drops the targeting and keeps the squad selected; a second Q deselects the squad.
    // It never issues an order (no Stop, no ability), never touches completed orders, queues, projectiles, buildings
    // or units, and spends nothing. Returns true if something was cancelled.
    cancelActiveAction() {
        if (this.rot && this.rot.held) this.rot.held = false;
        for (const step of CANCEL_STEPS) {
            if (!step.active(this)) continue;
            if (step.noop) return false;
            step.cancel(this);
            return true;
        }
        return false;
    },

    // level 1 only (pending targeting / placement / preview), for callers that must not touch the selection
    cancelPendingAction() {
        for (const step of CANCEL_STEPS) {
            if (step.level !== 1 || !step.active(this)) continue;
            if (this.rot && this.rot.held) this.rot.held = false;
            step.cancel(this);
            return true;
        }
        return false;
    },

    // Q on an empty selection does nothing; otherwise everything selected is released (orders and queues untouched)
    clearSelection() {
        if (!this.selectedIds.size) return false;
        this.selectedIds.clear();
        this._selItemId = null;
        sfx.playRadioAck('select');
        this.updateSelectionUI();
        return true;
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
        const key = [Math.round(fp.x), Math.round(fp.y), fp.facing === null ? 'd' : fp.facing.toFixed(3), this.formationKeyFor(mobile), this.formSpacingPx(mobile), this._formLibVer || 0, mobile.map(u => u.id).join('.'), this.navVersion || 0].join(',');
        if (this._formCache && this._formCache.key === key) return this._formCache.slots;
        const meta = {};
        const slots = this.computeFormationPositions(mobile, fp.x, fp.y, fp.facing, meta);
        this._formCache = { key, slots, units: mobile, meta };
        return slots;
    },

    // click on the preview: the formation move with the chosen facing (Shift keeps the preview for more waypoints)
    confirmFormationPreview(wx, wy, queue) {
        const mobile = this.getSelectedMobileForces();
        if (mobile.length) this._tutRc = (this._tutRc || 0) + 1;   // tutorial: "give an order"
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
        // Formation System Revamp: a custom formation colours each slot by its stance (HOLD blue, ENGAGE red) and draws
        // troops no slot accepts (the rows behind) dashed grey
        const info = this._formCache.meta && this._formCache.meta.info;
        slots.forEach((s, i) => {
            const u = units[i], r = u && u.category === 'vehicle' ? Math.max(8, (u.radius || 16) * 0.6) : Math.min(6, (this._formCache.meta && this._formCache.meta.sw ? RIOT.sp : this.formSpacingPx(units)) * 0.36);
            const fi = info && u ? info.get(u.id) : null;
            ctx.strokeStyle = 'rgba(126, 231, 135, 0.9)'; ctx.fillStyle = 'rgba(63, 185, 80, 0.22)';
            if (fi && fi.slot < 0) { ctx.strokeStyle = 'rgba(139, 148, 158, 0.9)'; ctx.fillStyle = 'rgba(139, 148, 158, 0.15)'; ctx.setLineDash([3, 3]); }
            else if (fi && fi.stance === 'hold') { ctx.strokeStyle = 'rgba(88, 166, 255, 0.95)'; ctx.fillStyle = 'rgba(88, 166, 255, 0.22)'; }
            else if (fi && fi.stance === 'engage') { ctx.strokeStyle = 'rgba(255, 123, 114, 0.95)'; ctx.fillStyle = 'rgba(255, 123, 114, 0.22)'; }
            ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.setLineDash([]);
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
        ctx.fillText(`${this.formationLabel(this.formationKeyFor(units))} · FACING ${deg}° · ${rotating ? 'RELEASE R TO KEEP' : 'HOLD R: ROTATE'} · CLICK: CONFIRM · Q: CANCEL`, fp.x - 118, fp.y - 56);
        ctx.restore();
    }
});
