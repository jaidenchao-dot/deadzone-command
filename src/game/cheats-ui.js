'use strict';
// Update 10.1: DEVELOPER CHEAT MENU, COLLAPSIBLE UI PANELS & CENTRAL VERSION LABEL
// ---------------------------------------------------------------------------------------------------------------
// Cheats live in ONE place: `this.infiniteResources` (the V4 cheat, unchanged) and `this.cheats = { instantBuild,
// instantProduction }`. The construction / production code asks `this.cheatOn('instantBuild')` etc.; nothing else
// in the game knows about the menu. Cheat state travels with the save (like ∞ Resources always did) and is cleared
// when a session is torn down.
const CHEAT_DEFS = [
    { key: 'infiniteResources', label: '∞ INFINITE RESOURCES', desc: 'Scrap & Fuel never run out. The real stockpile is restored when switched off.' },
    { key: 'instantBuild', label: '🏗 INSTANT BUILD', desc: 'Newly placed buildings are finished at once — no engineers, no construction time. Costs still apply. Existing blueprints keep their progress.' },
    { key: 'instantProduction', label: '⚡ INSTANT TROOP PRODUCTION', desc: 'Queued troops, battalions & vehicles are produced immediately, and Bomber payloads load / unload at the Airbase instantly (costs, population & armory requirements still apply).' },
    { key: 'infinitePop', label: '👥 INFINITE POPULATION', desc: 'The command limit never blocks production (POP shows ∞). Switching it off restores the normal limit; nothing is deleted.' },
    // V11.2: the toggle shows the FOG state (ON = normal visibility, OFF = the playable map is revealed for testing)
    { key: 'noFog', label: '🌫 FOG OF WAR', fogToggle: true, desc: 'ON: normal exploration & visibility. OFF (cheat active): the whole playable map is shown without fog — units, buildings and terrain included. Exploration data is untouched and radio coverage is NOT granted; switching back ON restores the normal rules at once.' }
];
// Panels that get a collapse arrow. `axis`: which way the panel folds (for the arrow glyph).
// V11.5: the bottom console is gone (its parts are overlays on the battlefield). 'host': an outer element that folds
// together with the panel; 'btnHost': where the arrow sits when that is not the panel itself.
const UI_PANELS = [
    { id: 'selection-panel', key: 'selection', title: 'Unit / building information panel', axis: 'h', label: 'SELECTION' },
    { id: 'command-grid', key: 'commands', title: 'Action panel (hotkeys keep working while hidden)', axis: 'v', label: 'ACTIONS', host: 'action-panel', btnHost: 'action-head' },
    { id: 'minimap-frame', key: 'minimap', title: 'Minimap', axis: 'h', label: 'RADAR' },
    { id: 'squad-dock', key: 'squads', title: 'Formations, squads & general controls', axis: 'h', label: 'CONTROLS' },
    { id: 'res-group', key: 'resources', title: 'Resource readouts', axis: 'h' },
    { id: 'status-group', key: 'status', title: 'Districts / hives / surge readouts', axis: 'h' }
];
const UI_PANEL_STORAGE = 'deadzone_ui_panels';

defineGameMethods({
    // ---------------------------------------------------------------- cheats ----------------------------------
    cheatOn(key) {
        if (key === 'infiniteResources') return !!this.infiniteResources;
        return !!(this.cheats && this.cheats[key]);
    },

    setCheat(key, on) {
        on = !!on;
        if (key === 'infiniteResources') {
            if (this.infiniteResources !== on) this.toggleInfiniteResources();
            return;
        }
        if (!this.cheats) this.cheats = { instantBuild: false, instantProduction: false, infinitePop: false, noFog: false };
        if (this.cheats[key] === on) return;
        this.cheats[key] = on;
        sfx.playRadioAck('select');
        if (key === 'noFog') {   // V11.2: the real fog data is kept; only what is DISPLAYED / targetable changes
            this._tacLayer = null; this._miniCache = null;
            this.showRadio(on ? '🌫 FOG OF WAR OFF — THE PLAYABLE MAP IS REVEALED (DEVELOPMENT VIEW; RADIO COVERAGE UNCHANGED).' : '🌫 FOG OF WAR ON — NORMAL VISIBILITY RESTORED.');
        }
        if (key === 'infinitePop') { this.showRadio(on ? '👥 INFINITE POPULATION ENABLED — COMMAND LIMIT LIFTED.' : '👥 INFINITE POPULATION DISABLED — NORMAL COMMAND LIMIT RESTORED.'); if (this.running) { this.recalcPopulation(); this.updateHUDReadouts(); } }
        if (key === 'instantBuild') this.showRadio(on ? '🏗 INSTANT BUILD ENABLED — NEW BLUEPRINTS COMPLETE IMMEDIATELY.' : '🏗 INSTANT BUILD DISABLED — ENGINEERS BUILD BLUEPRINTS AGAIN.');
        if (key === 'instantProduction') {
            this.showRadio(on ? '⚡ INSTANT TROOP PRODUCTION ENABLED — QUEUES COMPLETE IMMEDIATELY.' : '⚡ INSTANT TROOP PRODUCTION DISABLED — NORMAL TRAINING TIMES RESTORED.');
            // anything already waiting in a queue comes out now (owner checklist: running Bomber payload jobs finish too)
            if (on && this.running) for (const b of this.entities) {
                if (b.category !== 'building' || b.faction !== 'player' || b.underConstruction) continue;
                if (b.queue && b.queue.length) this.flushProductionQueue(b);
                if (b.type === 'airbase' && b.storedPlanes && b.storedPlanes.length) this.updateBomberPayloadJobs(b, 0);
            }
        }
        this.syncCheatUI();
    },

    // V11: every cheat on / off with one click
    setAllCheats(on) {
        for (const def of CHEAT_DEFS) this.setCheat(def.key, !!on);
        this.showRadio(on ? '⚡ ALL CHEATS ENABLED.' : '⚡ ALL CHEATS DISABLED — NORMAL GAMEPLAY.');
        this.syncCheatUI();
    },

    toggleCheatMenu(force) {
        const panel = document.getElementById('cheat-panel');
        if (!panel) return;
        const open = force !== undefined ? !!force : panel.style.display === 'none' || !panel.style.display;
        panel.style.display = open ? 'block' : 'none';
        const btn = document.getElementById('btn-cheats');
        if (btn) btn.classList.toggle('active-cheat-menu', open);
        if (open) this.syncCheatUI();
    },

    // Rebuilds the toggle rows once (no duplicate handlers) and refreshes their ON / OFF state
    syncCheatUI() {
        const rows = document.getElementById('cheat-rows');
        const btn = document.getElementById('btn-cheats');
        if (!rows) return;
        if (!rows.dataset.built) {
            rows.dataset.built = '1';
            rows.innerHTML = '';
            // V11: one button for everything
            const allRow = document.createElement('div');
            allRow.className = 'cheat-row cheat-all';
            allRow.innerHTML = '<div><span class="set-label">⚡ ALL CHEATS</span><span class="set-help">Switch every cheat below on (or off) at once.</span></div>';
            const allBtn = document.createElement('button');
            allBtn.className = 'cheat-all-btn'; allBtn.id = 'btn-cheats-all';
            allBtn.addEventListener('click', () => this.setAllCheats(!CHEAT_DEFS.every(d => this.cheatOn(d.key))));
            allRow.appendChild(allBtn); rows.appendChild(allRow);
            for (const def of CHEAT_DEFS) {
                const row = document.createElement('div');
                row.className = 'cheat-row';
                row.innerHTML = `<div><span class="set-label">${def.label}</span><span class="set-help">${def.desc}</span></div>`;
                const tg = document.createElement('button');
                tg.className = 'cheat-toggle';
                tg.dataset.cheat = def.key;
                tg.addEventListener('click', () => this.setCheat(def.key, !this.cheatOn(def.key)));
                row.appendChild(tg);
                rows.appendChild(row);
            }
            this.buildEventCheatRow(rows);   // Random events: start an event on demand (testing)
            this.buildWeatherCheatRow(rows); // owner request (contracts fixes): every weather / time of day on demand (testing)
            this.buildStrainCheatRow(rows);  // Infected strains: the next mutation on demand (testing)
            this.buildStoryCheatRow(rows);      // Story: jump to a main mission / complete a part / keycard / lab kit
            this.buildContractCheatRow(rows);   // Contracts: three new offers on demand (testing)
        }
        this.refreshStrainCheatRow();
        this.refreshWeatherCheatRow();
        let active = 0;
        rows.querySelectorAll('.cheat-toggle').forEach(tg => {
            const on = this.cheatOn(tg.dataset.cheat);
            const def = CHEAT_DEFS.find(d => d.key === tg.dataset.cheat);
            if (on) active++;
            // V11.2: the Fog of War row reads as the fog state (cheat active = fog OFF)
            tg.textContent = def && def.fogToggle ? (on ? 'OFF' : 'ON') : (on ? 'ON' : 'OFF');
            tg.classList.toggle('on', on);
        });
        const allBtn = document.getElementById('btn-cheats-all');
        if (allBtn) { const allOn = active === CHEAT_DEFS.length; allBtn.textContent = allOn ? 'ALL OFF' : 'ALL ON'; allBtn.classList.toggle('on', allOn); }
        if (btn) {
            setPixelLabel(btn, active ? `CHEATS: ${active} ON` : 'CHEAT MENU', 'cheats');
            btn.classList.toggle('infinite-on', active > 0);
        }
        const note = document.getElementById('cheat-active-note');
        if (note) note.textContent = active ? `${active} CHEAT${active > 1 ? 'S' : ''} ACTIVE` : 'NO CHEATS ACTIVE — NORMAL GAMEPLAY';
    },

    // ---------------------------------------------------------------- version ---------------------------------
    applyVersionLabels() {
        const full = `${GAME_TITLE} ${GAME_VERSION}`;
        const t = document.querySelector('#start-modal .modal-title');
        if (t) t.innerHTML = `${GAME_TITLE} <span class="ver-tag">${GAME_VERSION}</span>`;
        const tag = document.getElementById('version-tag');
        if (tag) tag.textContent = full;
        return full;
    },

    // ---------------------------------------------------------------- collapsible panels ----------------------
    loadPanelState() {
        try { return JSON.parse(localStorage.getItem(UI_PANEL_STORAGE) || '{}') || {}; } catch (e) { return {}; }
    },

    savePanelState() {
        try { localStorage.setItem(UI_PANEL_STORAGE, JSON.stringify(this.uiPanels || {})); } catch (e) {}
    },

    initPanelToggles() {
        this.uiPanels = this.loadPanelState();
        for (const p of UI_PANELS) {
            const el = document.getElementById(p.id);
            const bh = p.btnHost ? document.getElementById(p.btnHost) : el;
            if (!el || !bh || bh.querySelector(':scope > .panel-toggle')) continue;
            if (p.label) el.dataset.collapsedLabel = p.label;
            const b = document.createElement('button');
            b.className = 'panel-toggle';
            b.dataset.panel = p.key;
            b.title = `Collapse / expand: ${p.title}`;
            b.addEventListener('click', (ev) => { ev.stopPropagation(); this.togglePanel(p.key); });
            b.addEventListener('mousedown', (ev) => ev.stopPropagation());
            bh.appendChild(b);
            this.applyPanelState(p, !!this.uiPanels[p.key]);
        }
        // V11.5: compact / detailed selection card (a UI preference, remembered like the collapsed panels)
        const det = document.getElementById('btn-sel-details');
        if (det && !det.dataset.bound) {
            det.dataset.bound = '1';
            det.addEventListener('click', (ev) => { ev.stopPropagation(); this.toggleSelectionDetails(); });
        }
        this.applySelectionDetails();
    },

    // V11.5: DETAILS ▸ shows everything the pre-V11.5 bottom panel showed (descriptions, weapon statistics, the full
    // inventory text); the compact card keeps only the essentials. Pure CSS switch — nothing is rebuilt or recomputed.
    toggleSelectionDetails(force) {
        if (!this.uiPanels) this.uiPanels = {};
        this.uiPanels.selDetails = force !== undefined ? !!force : !this.uiPanels.selDetails;
        this.savePanelState();
        this.applySelectionDetails();
    },

    selectionDetailsOpen() { return !!(this.uiPanels && this.uiPanels.selDetails); },

    applySelectionDetails() {
        const on = this.selectionDetailsOpen();
        const panel = document.getElementById('selection-panel');
        if (panel) panel.classList.toggle('expanded', on);
        const det = document.getElementById('btn-sel-details');
        if (det) det.textContent = on ? '◂ COMPACT' : 'DETAILS ▸';
    },

    togglePanel(key, force) {
        const p = UI_PANELS.find(q => q.key === key);
        if (!p) return;
        const collapsed = force !== undefined ? !!force : !this.uiPanels[key];
        this.uiPanels[key] = collapsed;
        this.applyPanelState(p, collapsed);
        this.savePanelState();
        // the canvas may have grown / shrunk
        this.resizeCanvas();
    },

    isPanelCollapsed(key) { return !!(this.uiPanels && this.uiPanels[key]); },

    applyPanelState(p, collapsed) {
        const el = document.getElementById(p.id);
        if (!el) return;
        el.classList.toggle('collapsed', collapsed);
        const host = p.host ? document.getElementById(p.host) : null;
        if (host) host.classList.toggle('collapsed', collapsed);
        const b = (p.btnHost ? document.getElementById(p.btnHost) : el).querySelector(':scope > .panel-toggle');
        if (b) {
            b.textContent = p.axis === 'v' ? (collapsed ? '▲' : '▼') : (collapsed ? '▶' : '◀');
            b.classList.toggle('is-collapsed', collapsed);
        }
    }
});
