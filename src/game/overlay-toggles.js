'use strict';
// Owner request (V15 small additions — "a small button somewhere that lets the player edit what overlays they see"):
// OVERLAYS ▾ in the left control column opens a checklist of the markers drawn over the player's units. Each entry is
// one key of OVERLAY_DEFS; the renderers ask `overlayOn(key)` before drawing (everything defaults to ON, so the game
// looks exactly as before until the player unticks something). A player preference like the panel folds and the
// formation library: kept in localStorage (OVERLAY_STORE), not in saves; `_ovl` / `ovlMenuOpen` are transient.
// A new overlay = one OVERLAY_DEFS line + an `overlayOn('key')` check where it is drawn.
const OVERLAY_STORE = 'dz_overlays';
const OVERLAY_DEFS = [
    { key: 'rank',    label: 'RANK BADGES',          desc: 'Veterancy badge above a selected soldier.' },
    { key: 'items',   label: 'ITEM & RADIO MARKERS', desc: 'Pack icon of a unit carrying special items, radio icon of a radio operator.' },
    { key: 'morale',  label: 'MORALE WARNINGS',      desc: 'Red "!" over panicking soldiers (and the yellow one over a selected shaken soldier).' },
    { key: 'health',  label: 'UNIT HEALTH BARS',     desc: 'Health bars over soldiers and vehicles (selected or damaged).' },
    { key: 'reload',  label: 'RELOAD BARS',          desc: 'Reload progress under units, vehicles and turrets.' },
    { key: 'fatigue', label: 'RIOT SHIELD FATIGUE',  desc: 'Fatigue meter over riot shield troopers (selected or tired); the notch marks where they are exhausted.' },
    { key: 'cmdaura', label: 'COMMANDER AURA',       desc: 'Range ring around a selected Field Commander.' }
];

defineGameMethods({
    overlayPrefs() {
        if (this._ovl) return this._ovl;
        let p = {};
        try { p = JSON.parse(localStorage.getItem(OVERLAY_STORE) || '{}') || {}; } catch (e) { p = {}; }
        const out = {};
        for (const d of OVERLAY_DEFS) out[d.key] = p[d.key] !== false;
        this._ovl = out;
        return out;
    },
    overlayOn(key) { const p = this._ovl || this.overlayPrefs(); return p[key] !== false; },
    setOverlay(key, on) {
        const p = this.overlayPrefs();
        if (!(key in p)) return;
        p[key] = !!on;
        try { localStorage.setItem(OVERLAY_STORE, JSON.stringify(p)); } catch (e) { /* private mode: this session only */ }
        this.refreshOverlayMenu();
    },
    setAllOverlays(on) { for (const d of OVERLAY_DEFS) this.overlayPrefs()[d.key] = !!on; this.setOverlay(OVERLAY_DEFS[0].key, on); },

    // ------------------------------------------------------------------ dock dropdown ---------------------------
    bindOverlayMenu() {
        const tg = document.getElementById('btn-overlays');
        if (!tg || tg.dataset.bound) return;
        tg.dataset.bound = '1';
        tg.addEventListener('click', (e) => { e.stopPropagation(); this.ovlMenuOpen ? this.closeOverlayMenu() : this.openOverlayMenu(); });
        const menu = document.getElementById('overlay-menu');
        if (menu) {
            menu.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
            menu.addEventListener('change', (e) => {
                const k = e.target && e.target.dataset ? e.target.dataset.ovl : null;
                if (k) this.setOverlay(k, e.target.checked);
            });
            menu.addEventListener('click', (e) => {
                const b = e.target.closest && e.target.closest('[data-ovl-all]');
                if (b) { e.stopPropagation(); this.setAllOverlays(b.dataset.ovlAll === '1'); }
            });
        }
        // a click anywhere else closes the list (the click itself still does what it does)
        window.addEventListener('mousedown', (e) => {
            if (!this.ovlMenuOpen) return;
            if (e.target.closest && (e.target.closest('#overlay-menu') || e.target.closest('#btn-overlays'))) return;
            this.closeOverlayMenu();
        }, true);
        this.buildOverlayMenu();
    },
    buildOverlayMenu() {
        const menu = document.getElementById('overlay-menu');
        if (!menu) return;
        menu.textContent = '';
        const head = document.createElement('div');
        head.className = 'ov-head';
        head.textContent = 'SHOW OVER YOUR UNITS';
        menu.appendChild(head);
        for (const d of OVERLAY_DEFS) {
            const row = document.createElement('label');
            row.className = 'ov-row';
            row.title = d.desc;
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.dataset.ovl = d.key;
            const t = document.createElement('span');
            t.textContent = d.label;
            row.appendChild(cb); row.appendChild(t);
            menu.appendChild(row);
        }
        const foot = document.createElement('div');
        foot.className = 'ov-foot';
        for (const [lbl, v] of [['ALL ON', '1'], ['ALL OFF', '0']]) {
            const b = document.createElement('button');
            b.className = 'tactical-btn';
            b.dataset.ovlAll = v;
            b.textContent = lbl;
            foot.appendChild(b);
        }
        menu.appendChild(foot);
        this.refreshOverlayMenu();
    },
    refreshOverlayMenu() {
        const menu = document.getElementById('overlay-menu');
        if (!menu) return;
        const p = this.overlayPrefs();
        menu.querySelectorAll('input[data-ovl]').forEach(cb => { cb.checked = p[cb.dataset.ovl] !== false; });
        const off = OVERLAY_DEFS.filter(d => p[d.key] === false).length;
        const tg = document.getElementById('btn-overlays');
        if (tg) {
            tg.classList.toggle('ov-some-off', off > 0);
            if (typeof setPixelLabel === 'function') setPixelLabel(tg, off ? `OVERLAYS ${OVERLAY_DEFS.length - off}/${OVERLAY_DEFS.length} ▾` : 'OVERLAYS ▾');
        }
    },
    openOverlayMenu() {
        const menu = document.getElementById('overlay-menu');
        if (!menu) return false;
        if (this.groupMenuOpen) this.closeGroupMenu();
        if (this.formMenuOpen) this.closeFormationMenu();
        this.refreshOverlayMenu();
        menu.style.display = 'flex';
        this.ovlMenuOpen = true;
        document.getElementById('btn-overlays')?.classList.add('active');
        sfx.playRadioAck('select');
        return true;
    },
    closeOverlayMenu() {
        const menu = document.getElementById('overlay-menu');
        if (menu) menu.style.display = 'none';
        document.getElementById('btn-overlays')?.classList.remove('active');
        const was = !!this.ovlMenuOpen;
        this.ovlMenuOpen = false;
        return was;
    }
});
