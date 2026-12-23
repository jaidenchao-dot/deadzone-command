'use strict';
// Important notifications (owner checklist "Important notifications feature"; still V15, code tagged `// Notifications`)
// ---------------------------------------------------------------------------------------------------------------
// "Players are notified of important events or messages at the bottom right of the screen where an envelope will POP
// up (animated to catch the player's attention) in a colour by the message's topic, with a word or two to give a gist
// of the kind of message it is, and an alert sound. They click it to get the message."
// • `notify({ topic, key, title, text, sub, x, y, follow, sprite, level })` = the ONE entry. A topic = one
//   NOTICE_TOPICS line (colour, the envelope's word, the letter's header). Today: 'infected' (a new infected type was
//   spotted — infected-strains.js), 'event' (random events — random-events.js `notifyImportant`), 'quest' (ready for
//   the quests the owner plans; nothing sends one yet) and 'general'. `key` replaces an unread message with the same key.
// • The tray `#notice-tray` (bottom right, left of the action panel; in the corner when the panel is hidden / folded;
//   lifted above the dialogue box while one is open) shows one envelope per UNREAD message — it pops up, glows and
//   wiggles until it is read. Click = open the letter `#notice-letter` (title, text, the infected's portrait, the live
//   state of a running event, LOCATE = camera to it, CLOSE). Right-click = discard unread. Q / Esc close the letter
//   (CANCEL_STEPS 'notice-letter'). Opening it marks the message read: the envelope goes.
// State: `this.notices` (unread messages, plain data) and `noticeSeq` are saved; the open letter and DOM caches are not.

const NOTICE_TOPICS = {
    infected: { word: 'NEW INFECTED', head: 'INFECTED INTEL', color: '#9be04a' },
    event:    { word: 'EVENT',        head: 'RANDOM EVENT',   color: '#ff8c42' },
    quest:    { word: 'QUEST',        head: 'QUEST',          color: '#f2cc60' },
    general:  { word: 'MESSAGE',      head: 'MESSAGE',        color: '#79c0ff' }
};
const NOTICES = { max: 8, shown: 5 };
const NOTICE_ENV_CACHE = new Map();

// a 22x16 pixel-art envelope in the topic's colour (data URL, cached per colour)
function noticeEnvelopeURL(color) {
    if (NOTICE_ENV_CACHE.has(color)) return NOTICE_ENV_CACHE.get(color);
    const W = 22, H = 16;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const base = rgb(color);
    const mix = (to, k) => { const t = to === 'w' ? [255, 255, 255] : [0, 0, 0]; return `rgb(${base.map((v, i) => Math.round(v + (t[i] - v) * k)).join(',')})`; };
    const px = (x, y, col, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    const ink = '#0b0d10';
    // paper body
    px(1, 2, mix('w', 0.62), 20, 13);
    // bottom folds (two shallow diagonals meeting under the seal)
    for (let k = 0; k <= 6; k++) { const y = 14 - k; px(1 + Math.round(k * 1.45), y, mix('w', 0.38)); px(20 - Math.round(k * 1.45), y, mix('w', 0.38)); }
    // the flap: a filled triangle in the topic colour with a darker edge
    for (let k = 0; k <= 7; k++) {
        const y = 2 + k, l = Math.round(1 + k * 1.3), r = W - 1 - l;
        px(l, y, color, r - l + 1, 1);
        px(l, y, mix('b', 0.38)); px(r, y, mix('b', 0.38));
    }
    px(2, 2, mix('w', 0.35), 18, 1);   // top highlight
    // wax seal
    px(10, 8, '#8f1d16', 2, 3); px(9, 9, '#8f1d16', 4, 1); px(10, 8, '#d94c3d');
    // outline
    px(1, 1, ink, 20, 1); px(1, 15, ink, 20, 1); px(0, 2, ink, 1, 13); px(21, 2, ink, 1, 13);
    const url = cv.toDataURL();
    NOTICE_ENV_CACHE.set(color, url);
    return url;
}

defineGameMethods({
    // ================================================================== state ===================================
    resetNotices() {
        this.notices = [];
        this.noticeSeq = 0;
        this._noticeOpen = null;
        this._noticeSig = null;
        this.refreshNotices(true);
    },
    noticesAfterLoad(missing) {
        if (missing || !Array.isArray(this.notices)) this.notices = [];
        this.notices = this.notices.filter(n => n && typeof n.id === 'string' && NOTICE_TOPICS[n.topic]);
        if (typeof this.noticeSeq !== 'number') this.noticeSeq = this.notices.length;
        this._noticeOpen = null;
        this._noticeSig = null;
        this.refreshNotices(true);
    },
    noticeTopic(n) { return NOTICE_TOPICS[n && n.topic] || NOTICE_TOPICS.general; },
    noticeWord(n) {
        if (n.word) return n.word;
        if (n.topic === 'event' && n.level) return 'EVENT ' + EVENT_ROMAN[n.level];
        return this.noticeTopic(n).word;
    },

    // ================================================================== sending =================================
    notify(o) {
        if (!Array.isArray(this.notices)) this.notices = [];
        const topic = NOTICE_TOPICS[o.topic] ? o.topic : 'general';
        const n = {
            id: 'n' + (this.noticeSeq = (this.noticeSeq || 0) + 1), topic, key: o.key || null, word: o.word || '',
            title: o.title || '', text: o.text || '', sub: o.sub || '', level: o.level || 0, sprite: o.sprite || null,
            x: o.x ?? null, y: o.y ?? null, follow: o.follow || null, at: this.elapsedTime || 0, outcome: '', action: o.action || ''
        };
        if (n.key) this.notices = this.notices.filter(m => m.key !== n.key);
        this.notices.push(n);
        this.archiveNotice(n);   // owner request (V15): a copy goes into the Data Logs
        while (this.notices.length > NOTICES.max) this.notices.shift();
        sfx.playNotice();
        this._noticeSig = null;
        this.refreshNotices(true);
        return n;
    },
    // a message changed after it was sent (an event's outcome): unread and open copies alike
    noticePatch(key, patch) {
        if (!key) return;
        for (const n of this.notices || []) if (n.key === key) Object.assign(n, patch);
        this.archiveNoticePatch(key, patch);   // owner request (V15): the Data Logs copy gets the outcome too
        if (this._noticeOpen && this._noticeOpen.key === key) Object.assign(this._noticeOpen, patch);
        this._noticeSig = null;
    },

    // ================================================================== reading =================================
    openNotice(id) {
        const n = (this.notices || []).find(m => m.id === id);
        if (!n) return false;
        this.notices = this.notices.filter(m => m !== n);   // read
        this._noticeOpen = n;
        sfx.playRadioAck('select');
        this._noticeSig = null;
        this.refreshNotices(true);
        return true;
    },
    discardNotice(id) {
        const before = (this.notices || []).length;
        this.notices = (this.notices || []).filter(m => m.id !== id);
        this._noticeSig = null;
        this.refreshNotices(true);
        return this.notices.length < before;
    },
    closeNotice() {
        if (!this._noticeOpen) return false;
        this._noticeOpen = null;
        this._noticeSig = null;
        this.refreshNotices(true);
        return true;
    },
    // the camera to what the message is about (a followed entity while it lives, else the stored point)
    locateNotice(n = this._noticeOpen) {
        if (!n || !this.running) return false;
        const f = n.follow ? this.getEntityById(n.follow) : null;
        const x = f && !f._removed ? f.x : n.x, y = f && !f._removed ? f.y : n.y;
        if (x === null || y === null || x === undefined || y === undefined) return false;
        this.panCameraToWorld(x, y);
        sfx.playRadioAck('select');
        return true;
    },
    // Contracts: the letter's action button
    noticeAction(n) {
        if (!n || !n.action) return false;
        this.closeNotice();
        if (n.action === 'contracts') return this.openContracts();
        return false;
    },
    // the live state of the random event a message announced (its top-centre status line, random-events.js)
    noticeLive(n) {
        if (!n || !n.key) return '';
        const imp = (this.impNotes || []).find(m => m.key === n.key);
        if (!imp) return n.outcome || '';
        if (imp.ended !== null) return imp.outcome || n.outcome || 'OVER.';
        const now = this.elapsedTime || 0;
        const left = imp.until !== null ? Math.max(0, Math.ceil(imp.until - now)) : null;
        const t = left !== null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} LEFT` : 'IN PROGRESS';
        return t + (imp.sub ? ' — ' + imp.sub : '');
    },

    // ================================================================== interface ===============================
    bindNotices() {
        const tray = document.getElementById('notice-tray'), letter = document.getElementById('notice-letter');
        if (!tray || !letter || tray.dataset.bound) return;
        tray.dataset.bound = '1';
        for (const el of [tray, letter]) {
            el.addEventListener('mousedown', (e) => e.stopPropagation());
            el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
        }
        tray.addEventListener('click', (e) => {
            const env = e.target.closest('.nt-env');
            if (env) { sfx.init(); this.openNotice(env.dataset.id); return; }
            if (e.target.closest('.nt-more') && this.notices.length) this.openNotice(this.notices[0].id);   // the oldest hidden one
        });
        tray.addEventListener('contextmenu', (e) => {
            const env = e.target.closest('.nt-env');
            e.preventDefault();
            if (env) this.discardNotice(env.dataset.id);
        });
        letter.addEventListener('contextmenu', (e) => e.preventDefault());
        letter.addEventListener('click', (e) => {
            if (e.target.closest('.nl-close') || e.target.closest('.nl-x')) this.closeNotice();
            else if (e.target.closest('.nl-goto')) this.locateNotice();
            else if (e.target.closest('.nl-act')) this.noticeAction(this._noticeOpen);   // Contracts: OPEN CONTRACTS
        });
    },
    // from updateHUDReadouts (every frame) and on changes; DOM work only when something visible changed
    refreshNotices(force = false) {
        const tray = document.getElementById('notice-tray'), letter = document.getElementById('notice-letter');
        if (!tray || !letter) return;
        this.bindNotices();
        const on = !!this.running;
        const list = on && Array.isArray(this.notices) ? this.notices : [];
        const open = on ? this._noticeOpen : null;
        const live = open ? this.noticeLive(open) : '';
        const sig = list.map(n => n.id).join(',') + '|' + (open ? open.id + (open.outcome || '') + live : '');
        if (!force && sig === this._noticeSig) return;
        this._noticeSig = sig;
        // envelopes: the newest NOTICES.shown, newest nearest the corner; older ones behind a "+n" chip
        tray.classList.toggle('off', list.length === 0);
        const shown = list.slice(-NOTICES.shown), hidden = list.length - shown.length;
        const els = new Map([...tray.querySelectorAll('.nt-env')].map(c => [c.dataset.id, c]));
        for (const [id, el] of els) if (!shown.some(n => n.id === id)) el.remove();
        let more = tray.querySelector('.nt-more');
        if (hidden > 0) {
            if (!more) { more = document.createElement('button'); more.type = 'button'; more.className = 'nt-more'; tray.prepend(more); }
            more.textContent = `+${hidden} MORE`;
            more.title = 'Open the oldest unread message';
        } else if (more) more.remove();
        let prev = more || null;
        for (const n of shown) {
            let el = els.get(n.id);
            if (el) { prev = el; continue; }
            {
                el = document.createElement('button');
                el.type = 'button';
                el.className = 'nt-env';
                el.dataset.id = n.id;
                el.dataset.topic = n.topic;
                const col = this.noticeTopic(n).color;
                el.style.setProperty('--nt', col);
                const w = document.createElement('span'); w.className = 'nt-word'; w.textContent = this.noticeWord(n);
                const img = document.createElement('img'); img.className = 'nt-icon'; img.alt = ''; img.src = noticeEnvelopeURL(col);
                el.append(w, img);
                el.title = (n.title ? n.title + ' — ' : '') + 'click to read · right-click to discard';
                // only NEW envelopes are inserted (moving one would replay its pop-up), in order: newest at the bottom
                if (prev) prev.after(el); else tray.prepend(el);
                prev = el;
            }
        }
        // the letter
        letter.classList.toggle('off', !open);
        if (!open) return;
        const T = this.noticeTopic(open);
        letter.style.setProperty('--nt', T.color);
        letter.dataset.topic = open.topic;
        letter.querySelector('.nl-env').src = noticeEnvelopeURL(T.color);
        const lv = open.topic === 'event' && open.level ? open.level : 0;
        letter.querySelector('.nl-topic').textContent = T.head;
        const badge = letter.querySelector('.nl-hazard');
        badge.style.display = lv ? '' : 'none';
        if (lv) { badge.textContent = 'HAZARD ' + EVENT_ROMAN[lv]; badge.style.background = EVENT_COLOR[lv]; }
        const at = Math.max(0, Math.floor(open.at || 0));
        letter.querySelector('.nl-time').textContent = `T+${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`;
        letter.querySelector('.nl-title').textContent = open.title;
        letter.querySelector('.nl-text').textContent = open.text;
        letter.querySelector('.nl-sub').textContent = open.sub || '';
        letter.querySelector('.nl-live').textContent = live;
        const act = letter.querySelector('.nl-act');   // Contracts: a message can carry one action button
        if (act) { act.style.display = open.action ? '' : 'none'; act.textContent = open.action === 'contracts' ? '✎ OPEN CONTRACTS' : ''; }
        const cv = letter.querySelector('.nl-sprite');
        const spr0 = open.sprite ? SpriteBank['zombie_' + open.sprite] : null;   // the full art of variant 0 (sprites-hd.js)
        const spr = spr0 && spr0.width ? spr0 : null;
        cv.style.display = spr ? '' : 'none';
        if (spr && cv.dataset.spr !== open.sprite) {
            cv.dataset.spr = open.sprite;
            const c = cv.getContext('2d');
            c.clearRect(0, 0, cv.width, cv.height);
            c.imageSmoothingEnabled = false;
            const s = Math.max(1, Math.floor(Math.min((cv.width - 4) / spr.width, (cv.height - 4) / spr.height) * 2) / 2);
            const w = spr.width * s, h = spr.height * s;
            c.save();
            c.translate(cv.width / 2, cv.height / 2);
            c.rotate(-Math.PI / 2);   // the art faces +X: stand it up, facing the reader
            c.drawImage(spr, -w / 2, -h / 2, w, h);
            c.restore();
        }
        if (!spr) cv.dataset.spr = '';
        const f = open.follow ? this.getEntityById(open.follow) : null;
        letter.querySelector('.nl-goto').style.display = (f && !f._removed) || (open.x !== null && open.y !== null) ? '' : 'none';
    }
});
