'use strict';
// V13 (bomber payload update): a small generic confirmation dialog (`#confirm-modal`) and the building dismantle
// confirmation that uses it.
// • showConfirmDialog({ title, lines, buttons: [{ label, cls, cancel, action }], danger }) — text is set with
//   textContent only; the first click on any button closes the dialog and runs that button's action exactly once
//   (double clicks never run two actions). Q / Esc close it like the button marked `cancel` (rotation-controls.js
//   CANCEL_STEPS 'confirm'; input.js blocks the other hotkeys while it is open). `confirmOpen` is not saved.
// • requestDismantle(): captures the exact building ids at request time. Settings → Confirm Building Dismantling
//   (`settings.confirmDismantle`, default ON) shows "Dismantle this building?" with DISMANTLE / CANCEL / DON'T ASK
//   AGAIN (turns the setting off, saved, then dismantles). Q never dismantles.
// • V14 (cargo warning): actions that used to be REFUSED until a vehicle / train was emptied by hand (Supply Chinook →
//   Track mode, supply truck Resource → Supply mode, dismantling a train) now ask instead: `confirmCargoLoss` lists
//   exactly what would be destroyed (Scrap, Oil, supply cargo, ammunition, rails) with DESTROY CARGO & CONTINUE /
//   CANCEL — I'LL EMPTY IT (Q / Esc = cancel). `cargoLossTally` / `cargoLossLines` describe it, `discardCargo`
//   removes it (resources leave the totals through resBump — nothing is moved or refunded). People are never
//   destroyed: passengers simply step off.
defineGameMethods({
    showConfirmDialog(opts) {
        const m = document.getElementById('confirm-modal');
        if (!m) { const b = (opts.buttons || [])[0]; if (b && b.action) b.action(); return; }
        this.closeConfirmDialog();
        const token = {};
        this.confirmOpen = { token, opts };
        const frame = document.getElementById('confirm-frame');
        if (frame) frame.classList.toggle('danger', !!opts.danger);
        const t = document.getElementById('confirm-title');
        if (t) t.textContent = opts.title || 'CONFIRM';
        const body = document.getElementById('confirm-body');
        if (body) {
            body.innerHTML = '';
            for (const ln of (opts.lines || [])) { const p = document.createElement('p'); p.textContent = ln; if (/^⚠|WARNING/.test(ln)) p.className = 'warn'; body.appendChild(p); }
        }
        const row = document.getElementById('confirm-btns');
        if (row) {
            row.innerHTML = '';
            (opts.buttons || []).forEach((bd, i) => {
                const b = document.createElement('button');
                b.className = 'tactical-btn confirm-btn' + (bd.cls ? ' ' + bd.cls : '');
                b.textContent = bd.label;
                b.dataset.cfIdx = String(i);
                b.addEventListener('click', (e) => { e.stopPropagation(); this.pressConfirmButton(token, i); });
                row.appendChild(b);
            });
        }
        m.style.display = 'flex';
        sfx.playRadioAck('select');
    },

    // runs button i once (only for the dialog instance it was created for)
    pressConfirmButton(token, i) {
        const c = this.confirmOpen;
        if (!c || c.token !== token) return false;
        const bd = (c.opts.buttons || [])[i];
        this.closeConfirmDialog();
        if (bd && typeof bd.action === 'function') bd.action();
        return true;
    },

    // Q / Esc: the button marked `cancel` (if any) — never the confirming action
    cancelConfirmDialog() {
        const c = this.confirmOpen;
        if (!c) return false;
        const i = (c.opts.buttons || []).findIndex(b => b.cancel);
        if (i >= 0) this.pressConfirmButton(c.token, i); else this.closeConfirmDialog();
        return true;
    },

    // V14 (cargo warning) ---------------------------------------------------------------------------------------
    // kinds: { res: Scrap / Oil hold, inv: supply / ammunition cargo, rails: Track Layer rails }
    cargoLossTally(ents, kinds) {
        const T = { scrap: 0, fuel: 0, inv: {}, rails: 0 };
        for (const e of ents) {
            if (!e) continue;
            const k = typeof kinds === 'function' ? kinds(e) : kinds;
            if (k.res && e.res) { T.scrap += e.res.scrap || 0; T.fuel += e.res.fuel || 0; }
            if (k.inv && e.inventory) for (const t in e.inventory) if (e.inventory[t] > 0.5) T.inv[t] = (T.inv[t] || 0) + e.inventory[t];
            if (k.rails && e.rails > 0) T.rails += e.rails;
        }
        return T;
    },
    cargoLossLines(T) {
        const out = [];
        if (T.scrap >= 0.5) out.push(`${Math.floor(T.scrap)} SCRAP`);
        if (T.fuel >= 0.5) out.push(`${Math.floor(T.fuel)} OIL`);
        for (const t in T.inv) out.push(`${Math.floor(T.inv[t])} × ${((AMMO_DEFS[t] && AMMO_DEFS[t].name) || t).toUpperCase()}`);
        if (T.rails > 0) out.push(`${T.rails} RAIL${T.rails === 1 ? '' : 'S'} (WORTH ${T.rails * BUILDING_DEFS.rail.scrap} SCRAP)`);
        return out;
    },
    discardCargo(e, kinds) {
        if (!e) return;
        if (kinds.res && e.res && (e.res.scrap > 0 || e.res.fuel > 0)) { e.res.scrap = 0; e.res.fuel = 0; this.resBump(); }
        if (kinds.inv && e.inventory) {
            for (const j of (e.jobs || []).slice()) if (j && j.plan && e.reserved) this.releaseSupplyJob(e, j);
            for (const t in e.inventory) e.inventory[t] = 0;
            if (e.reserved) for (const t in e.reserved) e.reserved[t] = 0;
            e.jobs = []; e.pending = []; e._runStarted = null; e._hqAuto = false;
            if (e.state === 'resupply' || e.state === 'gotransfer') { e.state = 'idle'; e.targetId = null; }
        }
        if (kinds.rails && e.rails > 0) e.rails = 0;
    },
    // what: the action ('CONVERT TO TRACK MODE' …); lines: cargoLossLines(...); action: runs once on confirm
    confirmCargoLoss(title, what, lossLines, action) {
        const lines = ['⚠ WARNING: THIS WILL DESTROY THE CARGO ABOARD:'];
        for (const l of lossLines) lines.push('• ' + l);
        lines.push(`Cancel and unload it yourself first (nothing is lost), or ${what.toLowerCase()} now and the cargo is gone for good.`);
        sfx.playRadioAck('alert');
        this.showConfirmDialog({ title, danger: true, lines, buttons: [
            { label: 'DESTROY CARGO & CONTINUE', cls: 'danger', action },
            { label: "CANCEL — I'LL EMPTY IT", cancel: true, action: () => { this.showRadio('📦 CANCELLED — NOTHING WAS DESTROYED.'); } }
        ] });
    },

    closeConfirmDialog() {
        this.confirmOpen = null;
        const m = typeof document !== 'undefined' && document.getElementById('confirm-modal');
        if (m) m.style.display = 'none';
    },

    // DISMANTLE [X]
    dismantleTargets() {
        return this.entities.filter(e => this.selectedIds.has(e.id) && e.faction === 'player' && e.category === 'building' && e.type !== 'hq').map(e => e.id);
    },

    requestDismantle() {
        const ids = this.dismantleTargets();
        if (!ids.length) return;
        // V13 fix: everything selected is already being taken down -> the button cancels that (nothing to confirm)
        const sel = ids.map(id => this.getEntityById(id)).filter(Boolean);
        if (sel.length && sel.every(b => b.dismantle && !b.underConstruction)) { this.cancelDismantle(ids); return; }
        if (!this.settings || this.settings.confirmDismantle === false) { this.dismantleSelectedBuildings(ids); return; }
        const blds = ids.map(id => this.getEntityById(id)).filter(Boolean);
        const name = (b) => (BUILDING_DEFS[b.type] && BUILDING_DEFS[b.type].name) || b.type;
        const ref = blds.reduce((a, b) => { const r = this.dismantleRefund(b); a.s += r.scrap; a.f += r.fuel; return a; }, { s: 0, f: 0 });
        const lines = [blds.length === 1 ? `${name(blds[0]).toUpperCase()}${blds[0].underConstruction ? ' (BLUEPRINT)' : ''}` : `${blds.length} STRUCTURES: ${[...new Set(blds.map(name))].join(', ').toUpperCase()}`,
            `SALVAGE: +${ref.s} SCRAP, +${ref.f} FUEL. This cannot be undone.`];
        // V13 fix: finished structures are taken down by Combat Engineers on site (blueprints are cancelled at once)
        if (blds.some(b => !b.underConstruction)) lines.splice(1, 0, 'Combat Engineers will walk there and take it down; the salvage is paid when it comes down.');
        this.showConfirmDialog({
            title: blds.length === 1 ? 'Dismantle this building?' : `Dismantle these ${blds.length} buildings?`,
            lines,
            buttons: [
                { label: 'DISMANTLE', cls: 'danger', action: () => this.dismantleSelectedBuildings(ids) },
                { label: 'CANCEL', cancel: true, action: () => {} },
                { label: "DON'T ASK AGAIN", action: () => {
                    this.settings.confirmDismantle = false;
                    this.saveSettings();
                    if (this.refreshSettingsUI) this.refreshSettingsUI();
                    this.dismantleSelectedBuildings(ids);
                } }
            ]
        });
    }
});
