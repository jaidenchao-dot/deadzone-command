'use strict';
// V13: DATA LOGS — the intelligence archive screen (Control Panel → DATA LOGS)
// ---------------------------------------------------------------------------------------------------------------
// This update ships the SCREEN AND ITS FOUNDATION ONLY. There are no records yet: the archive shows its empty state
// ("No data logs available."), nothing in the game unlocks anything, nothing is collected and no notification is
// ever raised. Future updates add content as DATA — the screen code does not change:
//
//   • a CATEGORY is one line of DATA_LOG_CATEGORIES:  { key: 'intel', name: 'INTELLIGENCE', color: '#79c0ff' }
//   • a RECORD is one line of DATA_LOGS:
//       { id: 'log_0001', title: '...', category: 'intel', content: ['paragraph', 'paragraph'] | 'text',
//         unlocked: false }        // true = available from the start; false = waits for unlockDataLog(id)
//   • whatever discovers a record calls `game.unlockDataLog(id)` — the discovery is stored in `game.dataLogs`
//     (saved with the game: { unlocked: { id: elapsedTime }, read: { id: true } }); old saves get an empty archive.
//
// The list (left) groups the available records by category; the reader (right) shows the selected one. The DOM is
// built once; the list is rebuilt only when the screen opens or the archive changes (signature-gated) — nothing runs
// per frame and nothing is drawn while the screen is closed.
const DATA_LOG_CATEGORIES = [];   // (none yet)
const DATA_LOGS = [];             // (no records yet — do not add placeholder content)

defineGameMethods({
    // ------------------------------------------------------------------ archive state ---------------------------
    // the saved archive (created on demand — new games and pre-V13-logs saves start empty)
    dataLogState() {
        const d = this.dataLogs;
        if (!d || typeof d !== 'object' || Array.isArray(d)) this.dataLogs = { unlocked: {}, read: {} };
        if (!this.dataLogs.unlocked || typeof this.dataLogs.unlocked !== 'object') this.dataLogs.unlocked = {};
        if (!this.dataLogs.read || typeof this.dataLogs.read !== 'object') this.dataLogs.read = {};
        return this.dataLogs;
    },

    dataLogDef(id) { return DATA_LOGS.find(l => l.id === id) || null; },

    dataLogUnlocked(log) {
        if (!log) return false;
        if (log.unlocked === true) return true;
        return Object.prototype.hasOwnProperty.call(this.dataLogState().unlocked, log.id);
    },

    // available records, in registry order (the list groups them by category)
    dataLogEntries() {
        if (!DATA_LOGS.length) return [];
        return DATA_LOGS.filter(l => this.dataLogUnlocked(l));
    },

    // marks a record as discovered (silently — no radio message, no notification). Returns true when it was new.
    unlockDataLog(id) {
        const log = this.dataLogDef(id);
        if (!log || this.dataLogUnlocked(log)) return false;
        this.dataLogState().unlocked[id] = Math.round((this.elapsedTime || 0) * 10) / 10;
        this._logsSig = null;
        if (this.logsOpen) this.refreshDataLogs();
        return true;
    },

    dataLogCategory(key) { return DATA_LOG_CATEGORIES.find(c => c.key === key) || { key: key || 'misc', name: String(key || 'UNCATEGORISED').toUpperCase(), color: '#8b949e' }; },

    // ------------------------------------------------------------------ screen ----------------------------------
    bindDataLogs() {
        if (this._logsBound) return;
        this._logsBound = true;
        const close = document.getElementById('btn-logs-close');
        if (close) close.addEventListener('click', () => this.closeDataLogs());
        const modal = document.getElementById('logs-modal');
        // a click on the dark surround closes the screen; clicks inside the frame never reach the battlefield
        if (modal) modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeDataLogs(); });
        const list = document.getElementById('logs-list');
        if (list) list.addEventListener('click', (e) => {
            const it = e.target.closest && e.target.closest('.logs-item');
            if (it) this.selectDataLog(it.dataset.id);
        });
    },

    openDataLogs() {
        if (!this.running || this.homeOpen || this.gameOver) return false;
        const modal = document.getElementById('logs-modal');
        if (!modal) return false;
        this.bindDataLogs();
        if (this.tacOpen) this.closeTacticalMap();
        if (this.techOpen) this.closeTechTree(true);
        if (this.statsOpen) this.closeStatistics(true);   // V13 (resource storage): one full screen at a time
        if (this.railnetOpen) this.closeRailNet(true);   // V14
        if (this.guideOpen) this.closeGuidebook(true);
        // battlefield commands in progress do not carry into the archive, and the camera stops scrolling under it
        this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach(k => { this.keys[k] = false; });
        this.logsOpen = true;
        this._logsSig = null;
        modal.style.display = 'flex';
        this.closeControlPanel(); this.refreshControlPanel();
        sfx.playRadioAck('select');
        this.refreshDataLogs();
        return true;
    },

    closeDataLogs(silent = false) {
        const modal = document.getElementById('logs-modal');
        if (modal) modal.style.display = 'none';
        if (!this.logsOpen) return false;
        this.logsOpen = false;
        if (!silent) sfx.playRadioAck('select');
        this.refreshControlPanel();
        return true;
    },

    toggleDataLogs() { return this.logsOpen ? this.closeDataLogs() : this.openDataLogs(); },

    selectDataLog(id) {
        if (!this.dataLogDef(id)) return;
        this._logsSel = id;
        this.dataLogState().read[id] = true;
        this._logsSig = null;
        sfx.playRadioAck('select');
        this.refreshDataLogs();
    },

    // rebuilds the list / reader only while open and only when the archive or the selection changed
    refreshDataLogs() {
        if (!this.logsOpen) return;
        const entries = this.dataLogEntries();
        if (this._logsSel && !entries.some(l => l.id === this._logsSel)) this._logsSel = null;
        if (!this._logsSel && entries.length) this._logsSel = entries[0].id;
        const st = this.dataLogState();
        const sig = entries.map(l => l.id + (st.read[l.id] ? '1' : '0')).join(',') + '|' + this._logsSel;
        if (sig === this._logsSig) return;
        this._logsSig = sig;
        const listEl = document.getElementById('logs-list'), viewEl = document.getElementById('logs-view'), countEl = document.getElementById('logs-count');
        if (countEl) countEl.textContent = `${entries.length} ENTR${entries.length === 1 ? 'Y' : 'IES'}`;
        if (listEl) {
            listEl.innerHTML = '';
            const cats = [];
            for (const l of entries) if (!cats.includes(l.category)) cats.push(l.category);
            for (const ck of cats) {
                const cat = this.dataLogCategory(ck);
                const h = document.createElement('div');
                h.className = 'logs-cat'; h.style.setProperty('--cat', cat.color); h.textContent = cat.name;
                listEl.appendChild(h);
                for (const l of entries.filter(e => e.category === ck)) {
                    const b = document.createElement('button');
                    b.className = 'logs-item' + (l.id === this._logsSel ? ' selected' : '') + (st.read[l.id] ? '' : ' unread');
                    b.dataset.id = l.id;
                    b.style.setProperty('--cat', cat.color);
                    const idEl = document.createElement('span'); idEl.className = 'li-id'; idEl.textContent = l.id.toUpperCase();
                    const tEl = document.createElement('span'); tEl.className = 'li-title'; tEl.textContent = l.title;
                    b.appendChild(idEl); b.appendChild(tEl);
                    listEl.appendChild(b);
                }
            }
            if (!entries.length) { const e = document.createElement('div'); e.className = 'logs-list-empty'; e.textContent = '—'; listEl.appendChild(e); }
        }
        if (viewEl) this.renderDataLogEntry(viewEl, entries.find(l => l.id === this._logsSel) || null);
    },

    // the reader: header (ID / category / discovery time), title, then the content paragraphs (always plain text)
    renderDataLogEntry(viewEl, log) {
        viewEl.innerHTML = '';
        if (!log) {
            const e = document.createElement('div');
            e.className = 'logs-empty';
            e.textContent = 'No data logs available.';
            viewEl.appendChild(e);
            return;
        }
        const cat = this.dataLogCategory(log.category);
        const head = document.createElement('div'); head.className = 'logs-meta'; head.style.setProperty('--cat', cat.color);
        const at = this.dataLogState().unlocked[log.id];
        head.textContent = `${log.id.toUpperCase()} · ${cat.name}${typeof at === 'number' ? ' · RECOVERED T+' + Math.floor(at / 60) + ':' + String(Math.floor(at % 60)).padStart(2, '0') : ''}`;
        const title = document.createElement('div'); title.className = 'logs-title-big'; title.textContent = log.title;
        const body = document.createElement('div'); body.className = 'logs-content';
        const paras = Array.isArray(log.content) ? log.content : String(log.content || '').split(/\n{2,}/);
        for (const p of paras) { const el = document.createElement('p'); el.textContent = p; body.appendChild(el); }
        viewEl.appendChild(head); viewEl.appendChild(title); viewEl.appendChild(body);
    }
});
