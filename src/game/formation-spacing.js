'use strict';
// ============================================================================
// owner request (V15): how CLOSE together the troops of a formation stand (formation bar: − SPACING +).
// Six steps from SHOULDER TO SHOULDER (15 px between two soldiers = the width of a soldier's shoulders) to WIDE.
// The setting works for every formation (LINE / WEDGE / BOX and the player's own ones, whose SPACING factor it scales)
// and is remembered per army, per squad and for everybody else (`army.spc`, `groupSpc[n]`, `formSpc`), exactly like the
// formation itself. NORMAL = the 28 px every formation always had (nothing changes until the player touches it).
//
// Tight slots (below `tightBelow`) need finer footwork: the move order carries `sp`, the soldier remembers it as
// `formTight`, walks up to his exact spot (`formSlot`, settleInFormation), and two soldiers of a tight formation no longer
// push each other apart at the ordinary 20 px (movement-physics.js). Any new order ends it (clearFormationBehaviour).
// ============================================================================
const FORM_SPACING = [
    { key: 'touch', px: 15, label: 'SHOULDER TO SHOULDER', short: 'TOUCHING' },
    { key: 'tight', px: 18, label: 'TIGHT', short: 'TIGHT' },
    { key: 'close', px: 22, label: 'CLOSE', short: 'CLOSE' },
    { key: 'normal', px: 28, label: 'NORMAL', short: 'NORMAL' },
    { key: 'loose', px: 38, label: 'LOOSE', short: 'LOOSE' },
    { key: 'wide', px: 52, label: 'WIDE', short: 'WIDE' }
];
const FORM_SPACING_RULES = {
    normal: 3,          // index of the default step
    minPx: 15,          // nobody stands closer than shoulder to shoulder, whatever the factors say
    tightBelow: 26,     // slots closer than this use the exact footwork above
    settleSpeed: 34,    // px/s of the last few steps into the slot
    settleReach: 40,    // pushed further away than this = no longer in the slot
    reformReach: 260    // changing the spacing re-forms the troops where they stand if they are still about here
};

defineGameMethods({
    // ------------------------------------------------------------------ the setting -----------------------------
    formSpacingIdx(units = this.getSelectedMobileForces()) {
        const ok = (i) => Number.isInteger(i) && i >= 0 && i < FORM_SPACING.length;
        const army = this.armyOfUnits(units);
        if (army && ok(army.spc)) return army.spc;
        const g = army ? null : this.groupOfUnits(units);
        if (g && this.groupSpc && ok(this.groupSpc[g])) return this.groupSpc[g];
        return ok(this.formSpc) ? this.formSpc : FORM_SPACING_RULES.normal;
    },
    formSpacingPx(units) { return FORM_SPACING[this.formSpacingIdx(units)].px; },

    setFormSpacing(i, units = this.getSelectedMobileForces()) {
        i = Math.max(0, Math.min(FORM_SPACING.length - 1, Math.floor(i)));
        const army = this.armyOfUnits(units), g = army ? null : this.groupOfUnits(units);
        if (army) army.spc = i;
        else if (g) { if (!this.groupSpc) this.groupSpc = {}; this.groupSpc[g] = i; }
        else this.formSpc = i;
        this._formCache = null;
        this.syncFormSpacing();
        const redo = this.reformAtSpacing(units);
        sfx.playRadioAck('select');
        this.showRadio(`${army ? `⚑ "${army.name}" ` : (g ? `SQUAD [${g}] ` : '')}FORMATION SPACING: ${FORM_SPACING[i].label}${redo ? ' — CLOSING UP' : ''}`);
        return i;
    },
    changeFormSpacing(d) { return this.setFormSpacing(this.formSpacingIdx() + d); },

    // the troops still stand where their last formation move sent them: take up the new spacing at once
    reformAtSpacing(units) {
        const L = this._lastFormMove;
        // (still on the way to a slot of that very move counts too: several clicks on − in a row)
        const onWay = (u) => { const p = L.at.get(u.id); return u.state === 'move' && !!p && !!u.targetPos && Math.hypot(u.targetPos.x - p.x, u.targetPos.y - p.y) < 1; };
        if (!L || units.length < 2 || units.length !== L.ids.size || !units.every(u => L.ids.has(u.id) && (u.state === 'idle' || onWay(u)) && !(u.orders && u.orders.length) && !u.onWall && !u.roof && !u.landed)) return false;
        if (this.shieldWallUnits(units).length === units.length) return false;   // a shield wall is always shoulder to shoulder
        if (!units.every(u => onWay(u) || Math.hypot(u.x - L.x, u.y - L.y) < FORM_SPACING_RULES.reformReach + units.length * 8)) return false;
        this.issueFormationMove(units, L.x, L.y, false, L.heading);
        return true;
    },
    noteFormMove(units, x, y, heading, queue, slots) {
        this._lastFormMove = queue ? null : { ids: new Set(units.map(u => u.id)), at: new Map(units.map((u, i) => [u.id, slots[i]])), x, y, heading };
    },

    // ------------------------------------------------------------------ formation bar ----------------------------
    bindFormSpacing() {
        for (const [id, d] of [['btn-form-closer', -1], ['btn-form-wider', 1]]) {
            const b = document.getElementById(id);
            if (!b || b.dataset.bound) continue;
            b.dataset.bound = '1';
            b.addEventListener('click', (e) => { e.stopPropagation(); this.changeFormSpacing(d); b.blur(); });
        }
        this.syncFormSpacing();
    },
    syncFormSpacing() {
        const lab = document.getElementById('form-spacing-val');
        if (!lab) return;
        const wall = this.formationKeyFor(this.getSelectedMobileForces()) === 'shieldwall';
        const i = wall ? 0 : this.formSpacingIdx();
        lab.textContent = FORM_SPACING[i].short;
        lab.parentElement.title = `Formation spacing: ${FORM_SPACING[i].label} (${FORM_SPACING[i].px} px between soldiers). − brings the troops closer together (down to shoulder to shoulder), + spreads them out. Vehicles always keep the room their hulls need.`;
        const c = document.getElementById('btn-form-closer'), w = document.getElementById('btn-form-wider');
        if (c) c.disabled = wall || i === 0;
        if (w) w.disabled = wall || i === FORM_SPACING.length - 1;
        document.querySelectorAll('#form-spacing-bar i').forEach((p, k) => p.classList.toggle('on', k === i));
    },

    // ------------------------------------------------------------------ footwork ---------------------------------
    // friendly-units.js: idle troops of a tight formation take the last steps into their exact slot (and back into it
    // when something nudged them). Walks — never jumps. Returns true while still stepping.
    settleInFormation(ent, dt) {
        const s = ent.formSlot;
        if (!s) return false;
        const dx = s.x - ent.x, dy = s.y - ent.y, d = Math.hypot(dx, dy);
        if (d > FORM_SPACING_RULES.settleReach) { ent.formSlot = null; return false; }
        if (d < 0.4) return false;
        const k = Math.min(d, FORM_SPACING_RULES.settleSpeed * dt) / d;
        const nx = ent.x + dx * k, ny = ent.y + dy * k;
        if (this.isWorldTileBlockedFor(ent, nx, ny)) return false;
        ent.x = nx; ent.y = ny;
        return d > 1.5;
    }
});
