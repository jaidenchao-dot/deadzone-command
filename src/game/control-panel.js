'use strict';
// V11.6: CONTROL PANEL — the top-right global access menu (replaces the single TAC MAP button)
// ---------------------------------------------------------------------------------------------------------------
// One button in the top bar opens a compact dropdown listing the game's full-screen control interfaces. The menu is
// DATA-DRIVEN: every entry is one line of CONTROL_PANEL_ENTRIES — a new screen only needs a new line (label, pixel
// icon key, optional hotkey hint, `open`, `isOpen`, optional `available`). The DOM is built once (bindControlPanel);
// opening / closing only toggles a class and refreshes the entries' states (open / unavailable).
// Behaviour: click the button = toggle; choosing an entry opens that screen and closes the menu; a click anywhere
// outside closes it — a click on the battlefield / minimap that closes the menu is swallowed so it never selects,
// deselects or issues an order by accident; Esc / Q close it too (Q through CANCEL_STEPS). Opening the Tactical Map or
// the Technology Tree by any other route (Tab, the Armory's TECH TREE [T]) also closes it. Nothing here is saved.
const CONTROL_PANEL_ENTRIES = [
    {
        key: 'tacmap', label: 'TACTICAL MAP', icon: 'tacmap', hotkey: 'TAB',
        desc: 'Tactical Operations Map — HQ-relative coordinates, radio coverage, fire missions and Operations Intelligence.',
        open: g => g.openTacticalMap(), isOpen: g => !!g.tacOpen
    },
    {
        key: 'techtree', label: 'TECH TREE', icon: 'tech_tree', hotkey: null,
        desc: 'Technology Tree — every research and its requirements (also opened from a selected Armory [T]). Researching still needs a finished Armory.',
        open: g => g.openTechTree(), isOpen: g => !!g.techOpen
    },
    {   // Contracts: government missions — offers, active contracts, record (contracts.js)
        key: 'contracts', label: 'CONTRACTS', icon: 'contracts', hotkey: null,
        desc: 'Government Contracts — three offers every 5–10 minutes: accept or reject each, follow the active ones, see your record.',
        open: g => g.openContracts(), isOpen: g => !!g.contractsOpen
    },
    {   // V13: the intelligence archive (empty until a future update adds records — see data-logs.js)
        key: 'datalogs', label: 'DATA LOGS', icon: 'data_logs', hotkey: null,
        desc: 'Data Logs — the intelligence archive: recovered records, messages and special information.',
        open: g => g.openDataLogs(), isOpen: g => !!g.logsOpen
    },
    {   // V13 (resource storage): game statistics (statistics.js)
        key: 'stats', label: 'STATISTICS', icon: 'statistics', hotkey: null,
        desc: 'Statistics — time played and the survival, military, economy and exploration record of this operation.',
        open: g => g.openStatistics(), isOpen: g => !!g.statsOpen
    },
    {   // V14 (railway network manager): live schematic of tracks, stations, signals and trains (rail-netmap.js)
        key: 'railnet', label: 'RAILWAY NETWORK', icon: 'rail_network', hotkey: null,
        desc: 'Railway Network — every track, station, signal and train on one map: select trains and stations, start / stop / send trains, see waiting and blocked trains.',
        open: g => g.openRailNet(), isOpen: g => !!g.railnetOpen
    },
    {   // V14 (guidebook): the in-game manual (guidebook.js)
        key: 'guide', label: 'GUIDEBOOK', icon: 'guidebook', hotkey: null,
        desc: 'Guidebook — how every system works, with step-by-step tutorials (railroads, track layers, logistics, fire support, survivors…).',
        open: g => g.openGuidebook(), isOpen: g => !!g.guideOpen
    }
];

defineGameMethods({
    bindControlPanel() {
        const btn = document.getElementById('btn-control-panel');
        const menu = document.getElementById('cp-menu');
        if (!btn || !menu || this._cpBound) return;
        this._cpBound = true;
        this.cpOpen = false;
        this.buildControlPanelMenu();
        // one delegated handler for every entry, so rebuilding the list never stacks listeners
        menu.addEventListener('click', (e) => {
            const item = e.target.closest && e.target.closest('.cp-item');
            e.stopPropagation();
            if (item && !item.disabled) this.runControlPanelEntry(item.dataset.entry);
        });
        btn.addEventListener('click', (e) => { e.stopPropagation(); this.toggleControlPanel(); });
        // outside click closes the menu; on the battlefield / minimap that click does nothing else
        document.addEventListener('mousedown', (e) => {
            if (!this.cpOpen) return;
            const wrap = document.getElementById('control-panel');
            if (wrap && wrap.contains(e.target)) return;
            this.closeControlPanel();
            if (e.target === this.canvas || e.target === this.minimap) { e.stopPropagation(); e.preventDefault(); }
        }, true);
        window.addEventListener('blur', () => this.closeControlPanel());
    },

    // (re)builds the entry list from CONTROL_PANEL_ENTRIES — call it again after adding an entry at run time
    buildControlPanelMenu() {
        const menu = document.getElementById('cp-menu');
        if (!menu) return;
        menu.innerHTML = '';
        for (const en of CONTROL_PANEL_ENTRIES) {
            const b = makePixelButton('cp-item', en.icon, en.label, en.desc);
            b.dataset.entry = en.key;
            b.setAttribute('role', 'menuitem');
            if (en.hotkey) { const k = document.createElement('span'); k.className = 'cp-key'; k.textContent = en.hotkey; b.appendChild(k); }
            menu.appendChild(b);
        }
        this.refreshControlPanel();
    },

    toggleControlPanel(force) {
        const open = force === undefined ? !this.cpOpen : !!force;
        if (open) this.openControlPanel(); else this.closeControlPanel();
    },

    openControlPanel() {
        const menu = document.getElementById('cp-menu'), btn = document.getElementById('btn-control-panel');
        if (!menu || !btn || this.homeOpen) return false;
        this.cpOpen = true;
        menu.classList.add('open');
        btn.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
        this.refreshControlPanel();
        sfx.playRadioAck('select');
        return true;
    },

    closeControlPanel() {
        const menu = document.getElementById('cp-menu'), btn = document.getElementById('btn-control-panel');
        if (menu) menu.classList.remove('open');
        if (btn) { btn.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }
        const was = !!this.cpOpen;
        this.cpOpen = false;
        return was;
    },

    runControlPanelEntry(key) {
        const en = CONTROL_PANEL_ENTRIES.find(x => x.key === key);
        this.closeControlPanel();
        if (!en || (en.available && !en.available(this)) || !this.running || this.gameOver) return false;
        if (en.isOpen(this)) { this.refreshControlPanel(); return true; }
        en.open(this);
        this.refreshControlPanel();
        return !!en.isOpen(this);
    },

    // entry states (OPEN marker / unavailable) + the button lights up while one of its screens is open
    refreshControlPanel() {
        const btn = document.getElementById('btn-control-panel');
        let anyOpen = false;
        for (const en of CONTROL_PANEL_ENTRIES) {
            const el = document.querySelector(`#cp-menu .cp-item[data-entry="${en.key}"]`);
            const isOpen = !!en.isOpen(this);
            anyOpen = anyOpen || isOpen;
            if (!el) continue;
            const off = !!(!this.running || this.gameOver || (en.available && !en.available(this)));
            el.classList.toggle('active', isOpen);
            el.classList.toggle('disabled', off);
            el.disabled = off;
        }
        if (btn) btn.classList.toggle('active-tac', anyOpen);
    }
});
