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

// owner request (V15 — "Have past messages appear in the data log. Data log will serve as an information bank on messages
// and documents."): besides the authored DATA_LOGS documents, the archive keeps a copy of every MESSAGE the player
// received — each notification (envelope) as it arrives, with an event's outcome added later — and every TRANSMISSION
// (a dialogue conversation, line by line as it is spoken: nothing is revealed before it was heard). These records are
// generated, not authored: they live in the saved archive `dataLogs.msgs` (newest kept, DATA_LOG_ARCHIVE.max) and are
// listed under their own categories, newest first, above the documents.
const DATA_LOG_ARCHIVE = { max: 300 };
const DATA_LOG_MSG_CATS = [
    { key: 'msg_infected',  name: 'MESSAGES · INFECTED INTEL', color: '#9be04a' },
    { key: 'msg_event',     name: 'MESSAGES · RANDOM EVENTS',  color: '#ff8c42' },
    { key: 'msg_quest',     name: 'MESSAGES · QUESTS',         color: '#f2cc60' },
    { key: 'msg_general',   name: 'MESSAGES',                  color: '#79c0ff' },
    { key: 'transmission',  name: 'TRANSMISSIONS',             color: '#7ee787' }
];

defineGameMethods({
    // ------------------------------------------------------------------ archive state ---------------------------
    // the saved archive (created on demand — new games and pre-V13-logs saves start empty)
    dataLogState() {
        const d = this.dataLogs;
        if (!d || typeof d !== 'object' || Array.isArray(d)) this.dataLogs = { unlocked: {}, read: {} };
        if (!this.dataLogs.unlocked || typeof this.dataLogs.unlocked !== 'object') this.dataLogs.unlocked = {};
        if (!this.dataLogs.read || typeof this.dataLogs.read !== 'object') this.dataLogs.read = {};
        if (!Array.isArray(this.dataLogs.msgs)) this.dataLogs.msgs = [];   // V15: archived messages & transmissions
        return this.dataLogs;
    },

    dataLogDef(id) { return DATA_LOGS.find(l => l.id === id) || this.dataLogState().msgs.find(l => l.id === id) || null; },

    // ------------------------------------------------------------------ V15: message archive -------------------
    // one archived record { id, title, category, content: [paragraphs], at, key? } — returns it
    archiveDataLog(category, title, content, key) {
        const st = this.dataLogState();
        st.seq = (st.seq || 0) + 1;
        const rec = { id: 'msg_' + String(st.seq).padStart(4, '0'), title: String(title || 'MESSAGE'), category,
            content: (Array.isArray(content) ? content : [content]).filter(p => p !== undefined && p !== null && String(p).trim() !== '').map(String),
            at: Math.round((this.elapsedTime || 0) * 10) / 10 };
        if (key) rec.key = key;
        st.msgs.push(rec);
        while (st.msgs.length > DATA_LOG_ARCHIVE.max) { const old = st.msgs.shift(); delete st.read[old.id]; }
        this._logsSig = null;
        if (this.logsOpen) this.refreshDataLogs();
        return rec;
    },
    // notifications.js notify(): a copy of the message
    archiveNotice(n) {
        if (!n) return null;
        const cat = 'msg_' + (NOTICE_TOPICS[n.topic] ? n.topic : 'general');
        const head = this.noticeTopic ? this.noticeTopic(n).head : '';
        return this.archiveDataLog(cat, n.title || head || 'MESSAGE', [n.text, n.sub, n.outcome ? 'OUTCOME: ' + n.outcome : ''], n.key || null);
    },
    // notifications.js noticePatch(): an event's outcome is added to its archived message
    archiveNoticePatch(key, patch) {
        if (!key || !patch || !patch.outcome) return;
        const st = this.dataLogState();
        for (let i = st.msgs.length - 1; i >= 0; i--) {
            const r = st.msgs[i];
            if (r.key !== key) continue;
            r.content = r.content.filter(p => !p.startsWith('OUTCOME: '));
            r.content.push('OUTCOME: ' + patch.outcome);
            this._logsSig = null;
            if (this.logsOpen) this.refreshDataLogs();
            return;
        }
    },
    // dialogue.js showDialogueLine(): each line is added to its conversation's transcript when it is spoken
    archiveDialogueLine(conv, line, sp) {
        if (!conv || !line) return;
        const st = this.dataLogState();
        let rec = conv.logId ? st.msgs.find(r => r.id === conv.logId) : null;
        if (!rec) {
            const def = conv.id ? DIALOGUES[conv.id] : null;
            rec = this.archiveDataLog('transmission', (def && def.title) || `TRANSMISSION — ${sp.name}`, []);
            conv.logId = rec.id; conv.logN = 0;
        }
        if ((conv.logN || 0) > conv.i) return;   // already archived (a conversation resumed after a load)
        rec.content.push(`${sp.name}${sp.role ? ' (' + sp.role + ')' : ''}: ${line.text}`);
        conv.logN = conv.i + 1;
        delete st.read[rec.id];   // new lines: unread again
        this._logsSig = null;
        if (this.logsOpen) this.refreshDataLogs();
    },
    // read every archived record (an older save's archive starts empty)
    dataLogMsgCategory(key) { return DATA_LOG_MSG_CATS.find(c => c.key === key) || null; },

    dataLogUnlocked(log) {
        if (!log) return false;
        if (log.unlocked === true || log.at !== undefined) return true;   // (archived messages are always available)
        return Object.prototype.hasOwnProperty.call(this.dataLogState().unlocked, log.id);
    },

    // available records: archived messages / transmissions (category order of DATA_LOG_MSG_CATS, newest first), then the
    // documents in registry order (the list groups them by category)
    dataLogEntries() {
        const msgs = this.dataLogState().msgs;
        const out = [];
        for (const c of DATA_LOG_MSG_CATS) for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].category === c.key) out.push(msgs[i]);
        if (DATA_LOGS.length) out.push(...DATA_LOGS.filter(l => this.dataLogUnlocked(l)));
        return out;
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

    dataLogCategory(key) { return DATA_LOG_CATEGORIES.find(c => c.key === key) || DATA_LOG_MSG_CATS.find(c => c.key === key) || { key: key || 'misc', name: String(key || 'UNCATEGORISED').toUpperCase(), color: '#8b949e' }; },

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
        if (this.statsOpen) this.closeStatistics(true); if (this.contractsOpen) this.closeContracts(true);   // V13 (resource storage): one full screen at a time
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
        const sig = entries.map(l => l.id + (st.read[l.id] ? '1' : '0') + (l.at !== undefined ? ':' + l.content.length : '')).join(',') + '|' + this._logsSel;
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
        const at = log.at !== undefined ? log.at : this.dataLogState().unlocked[log.id];
        head.textContent = `${log.id.toUpperCase()} · ${cat.name}${typeof at === 'number' ? (log.at !== undefined ? ' · RECEIVED T+' : ' · RECOVERED T+') + Math.floor(at / 60) + ':' + String(Math.floor(at % 60)).padStart(2, '0') : ''}`;
        const title = document.createElement('div'); title.className = 'logs-title-big'; title.textContent = log.title;
        const body = document.createElement('div'); body.className = 'logs-content';
        const paras = Array.isArray(log.content) ? log.content : String(log.content || '').split(/\n{2,}/);
        for (const p of paras) { const el = document.createElement('p'); el.textContent = p; body.appendChild(el); }
        viewEl.appendChild(head); viewEl.appendChild(title); viewEl.appendChild(body);
    }
});
