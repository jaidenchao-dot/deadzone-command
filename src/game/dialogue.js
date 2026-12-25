'use strict';
// Dialogue system: characters talking to the player (lore, story beats, briefings)
// ---------------------------------------------------------------------------------------------------------------
// A conversation pops up in the box at the bottom of the battlefield (#dialogue-box): the speaker's pixel-art portrait
// in the top-left corner (portraits.js), their name and role, and the line TYPED OUT letter by letter as if spoken,
// with soft Morse-code blips (the actual Morse of the line) and a talking / blinking face. The game keeps running —
// it is an RTS — and each line moves on by itself after a reading pause; the player can hurry it:
//   ENTER or a click on the box  = finish the line at once, then the next line        SKIP = end this conversation
// Q / Esc are NOT used (they stay the universal cancel, so a cancel never swallows lore by accident). The box waits
// (frozen, nothing lost) while the home screen, a full-screen panel (Tactical Map, Guidebook …), a dialog or the
// results screen is open, and keeps typing during the tactical pause.
//
// ADDING LORE = DATA ONLY (the style stays the same everywhere unless a later update says otherwise):
//   • a CHARACTER is one entry of DIALOGUE_SPEAKERS:
//       my_id: { name: 'CPL. EXAMPLE', role: 'WHAT THEY DO', color: '#hex' (name / frame accent),
//                pitch: 600 (blip pitch in Hz — gives each voice its own sound), portrait: { …spec, see portraits.js } }
//   • a CONVERSATION is one entry of DIALOGUES:
//       my_scene: { once: true (default: plays once per game — remembered in the save), delay: 0 (s before it shows),
//                   lines: [{ who: 'my_id', text: 'One or two sentences.' }, …] }
//     keep a line short (about 150 characters at most — it must fit the box on small screens)
//   • play it from wherever the story happens:  game.playDialogue('my_scene')
//     (or ad hoc lines: game.playDialogue([{ who, text }, …])). A conversation started while another one is running
//     waits in the queue and follows it.
//
// State: `game.dlg = { cur: { id | lines, i, wait } | null, queue: [...], seen: { id: elapsedTime } }` is SAVED (a
// conversation in progress resumes at the start of its current line after a load); the view `_dv` and the DOM are not.
const DIALOGUE = {
    cps: 24,                                                            // letters per second while talking
    pause: { ',': 0.16, ';': 0.22, ':': 0.22, '.': 0.38, '!': 0.38, '?': 0.38, '…': 0.45, '-': 0.1 },   // extra breath after punctuation
    holdBase: 2.6, holdPerChar: 0.04, holdMax: 8,                       // reading time after a line is complete, then the next one
    mouthHz: 10,                                                        // mouth flaps per second while talking
    blink: [2.4, 5.5], blinkDur: 0.13,
    // Morse blips: dot / dash length, gap inside a letter, gap between letters / words (seconds)
    morse: { dot: 0.045, dash: 0.13, gap: 0.045, letter: 0.11, word: 0.22 }
};
const MORSE = {
    A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
    N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
    0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.'
};

const DIALOGUE_SPEAKERS = {
    sgt_cole: { name: 'SGT. COLE', role: 'RIFLE SQUAD · BATTERY PARK LZ', color: '#7ee787', pitch: 640,
        portrait: { skin: 'tan', head: 'helmet', uniform: 'olive', stubble: true, headset: true, dirt: true } },
    // Contracts: the government's voice — introduces the contracts with the first offers (contracts.js)
    secretary: { name: 'SEC. HALVERSEN', role: 'SECRETARY OF CONTINUITY · FEDERAL GOVERNMENT', color: '#f2cc60', pitch: 520,
        portrait: { skin: 'light', head: 'hair', hair: '#8d8f94', uniform: 'suit', headset: true, bg: '#1b2333' } }
};

const DIALOGUES = {
    // every new game: a soldier at the landing zone tells the Commander where things stand
    intro: { once: true, delay: 1.2, lines: [
        { who: 'sgt_cole', text: 'Commander? Oh, thank God. When the radio went quiet, we figured nobody was coming.' },
        { who: 'sgt_cole', text: "I'm Sergeant Cole. Sorry about the welcome. There was a base here before us. It didn't hold." },
        { who: 'sgt_cole', text: "Here's where we are. The city is full of the infected, and they keep coming out of these nests. Hives, we call them." },
        { who: 'sgt_cole', text: 'But there are still people out there. Sometimes we catch them on the radio, asking for help.' },
        { who: 'sgt_cole', text: "We've got some scrap, a little fuel, and good people who haven't slept in days. It's not much, but it's a start." },
        { who: 'sgt_cole', text: 'So we dig in, we get stronger, and we take this city back one block at a time. Just tell us where you need us.' }
    ] },
    // Contracts: the first government offers arrive
    contracts_intro: { once: true, delay: 0.6, lines: [
        { who: 'secretary', text: 'Commander, this is Secretary Halversen, Office of Continuity. What is left of the federal government, anyway.' },
        { who: 'secretary', text: "We've been watching your work in New York. Frankly, yours is the only functioning command we have left on the coast." },
        { who: 'secretary', text: "I can't send you troops. What I can send you is work: government contracts, three at a time, every few minutes." },
        { who: 'secretary', text: 'Each one is a job beyond your walls. People to pull out, cargo to recover, threats to remove. Take the ones you can handle.' },
        { who: 'secretary', text: 'Finish a job and we pay. Scrap and fuel, mostly. Seasoned troops or rare equipment when the job is worth it.' },
        { who: 'secretary', text: 'Your first offers are on the wire. Open CONTRACTS from your Control Panel. Good luck, Commander.' }
    ] }
};

defineGameMethods({
    // ------------------------------------------------------------------ state -----------------------------------
    dlgState() {
        const d = this.dlg;
        if (!d || typeof d !== 'object' || Array.isArray(d)) this.dlg = { cur: null, queue: [], seen: {} };
        const s = this.dlg;
        if (!Array.isArray(s.queue)) s.queue = [];
        if (!s.seen || typeof s.seen !== 'object') s.seen = {};
        if (s.cur && typeof s.cur !== 'object') s.cur = null;
        return s;
    },
    dlgLines(conv) {
        if (!conv) return [];
        const lines = Array.isArray(conv.lines) ? conv.lines : (DIALOGUES[conv.id] && DIALOGUES[conv.id].lines);
        return Array.isArray(lines) ? lines.filter(l => l && typeof l.text === 'string') : [];
    },
    dlgSpeaker(who) { return DIALOGUE_SPEAKERS[who] || { name: String(who || 'UNKNOWN').toUpperCase(), role: 'UNIDENTIFIED SIGNAL', color: '#8b949e', pitch: 560, portrait: null }; },
    dialogueActive() { const d = this.dlg; return !!(d && d.cur); },

    // queue a conversation (id from DIALOGUES, or an array of { who, text }). Returns false when a once-only
    // conversation was already played in this game (or there is nothing to say).
    playDialogue(what, opts = {}) {
        const d = this.dlgState();
        let conv;
        if (typeof what === 'string') {
            const def = DIALOGUES[what];
            if (!def) return false;
            if (def.once !== false && d.seen[what] !== undefined && !opts.force) return false;
            d.seen[what] = Math.round((this.elapsedTime || 0) * 10) / 10;
            conv = { id: what, i: 0, wait: opts.delay !== undefined ? opts.delay : (def.delay || 0) };
        } else if (Array.isArray(what)) {
            conv = { lines: what.map(l => ({ who: l.who, text: String(l.text || '') })), i: 0, wait: opts.delay || 0 };
        } else return false;
        if (!this.dlgLines(conv).length) return false;
        if (d.cur) d.queue.push(conv); else d.cur = conv;
        return true;
    },

    // ENTER / click: finish the line being typed, otherwise go on to the next line. A line that is not on screen yet
    // (the lead-in delay, the frame right after the previous line) is never skipped unseen.
    advanceDialogue() {
        const d = this.dlg, v = this._dv;
        if (!d || !d.cur || !v || v.conv !== d.cur || v.i !== d.cur.i) return false;
        if (v.n < v.len) { v.n = v.len; v.hold = 0; this.renderDialogueText(); return true; }
        d.cur.i++;
        d.cur.wait = 0;
        if (d.cur.i >= this.dlgLines(d.cur).length) this.nextConversation();
        return true;
    },
    // SKIP: this conversation ends; anything queued after it still plays
    skipDialogue() {
        const d = this.dlg;
        if (!d || !d.cur) return false;
        this.nextConversation();
        sfx.playRadioAck('select');
        return true;
    },
    nextConversation() {
        const d = this.dlgState();
        d.cur = d.queue.length ? d.queue.shift() : null;
        this._dv = null;
        if (!d.cur) this.hideDialogueBox();
    },
    // everything stops (new game, main menu, test helpers); `forget` also clears which conversations were seen
    endDialogue(forget = false) {
        const d = this.dlgState();
        d.cur = null; d.queue = [];
        if (forget) d.seen = {};
        this._dv = null;
        this.hideDialogueBox();
    },
    // after a load: a conversation in progress starts again at its current line
    dialogueAfterLoad() {
        const d = this.dlgState();
        d.queue = d.queue.filter(c => c && this.dlgLines(c).length);
        if (d.cur && (!this.dlgLines(d.cur).length || !(d.cur.i >= 0) || d.cur.i >= this.dlgLines(d.cur).length)) d.cur = null;
        if (!d.cur && d.queue.length) d.cur = d.queue.shift();
        this._dv = null;
        this.hideDialogueBox();
    },

    // something covers the battlefield (or nothing is running): the conversation waits where it is
    dialogueHeld() {
        return !this.running || this.homeOpen || this.gameOver || !!this._startPick || this.tacOpen || this.techOpen || this.logsOpen || this.statsOpen || this.contractsOpen || this.labOpen || !!this.cutscene ||
            this.railOpen || this.railnetOpen || this.guideOpen || this.formEdOpen || this.armyOpen || this.droidOpen || this.payloadOpen || this.confirmOpen || !!this.transferPair;
    },

    // ------------------------------------------------------------------ per frame (real time, from loop) --------
    tickDialogue(dt) {
        const d = this.dlg;
        if (!d || !d.cur) { if (this._dv) { this._dv = null; this.hideDialogueBox(); } return; }
        if (this.dialogueHeld()) return;
        dt = Math.max(0, Math.min(0.1, dt || 0));
        if (d.cur.wait > 0) { d.cur.wait -= dt; return; }
        let v = this._dv;
        if (!v || v.conv !== d.cur || v.i !== d.cur.i) v = this.showDialogueLine();
        if (!v) return;
        v.t += dt;
        if (v.n < v.len) {
            const n0 = v.n;
            while (v.n < v.len && v.at[v.n] <= v.t) v.n++;
            if (v.n !== n0) this.renderDialogueText();
            // Morse blips only while the voice is actually talking (not in a breath after a full stop)
            const talking = v.n < v.len && v.at[v.n] - v.t < 0.12;
            while (talking && v.t >= v.mt && v.code.length) {
                const tok = v.code[v.mi % v.code.length];
                v.mi++;
                const M = DIALOGUE.morse;
                if (tok === '.' || tok === '-') { sfx.playMorseBlip(v.pitch, tok === '-' ? M.dash : M.dot); v.mt += (tok === '-' ? M.dash : M.dot) + M.gap; }
                else v.mt += tok === '/' ? M.word : M.letter;
            }
            if (!talking) v.mt = Math.max(v.mt, v.t);
            // mouth: flaps open on letters (wide on vowels), shut on spaces / punctuation and between flaps
            const ch = v.text[Math.max(0, v.n - 1)] || ' ';
            v.mouth = (!talking || Math.floor(v.t * DIALOGUE.mouthHz) % 2) ? 0 : (/[AEIOUaeiou]/.test(ch) ? 2 : /[A-Za-z0-9]/.test(ch) ? 1 : 0);
        } else {
            v.mouth = 0;
            v.hold += dt;
            if (v.hold >= v.holdMax) { this.advanceDialogue(); return; }
        }
        if (v.t >= v.blinkAt) { v.blinkUntil = v.t + DIALOGUE.blinkDur; v.blinkAt = v.t + DIALOGUE.blink[0] + Math.random() * (DIALOGUE.blink[1] - DIALOGUE.blink[0]); }
        this.drawDialogueFace();
    },

    // a new line: timing of every letter, the Morse of the line, the box contents
    showDialogueLine() {
        const d = this.dlg, conv = d.cur, lines = this.dlgLines(conv);
        const line = lines[conv.i];
        if (!line) { this.nextConversation(); return null; }
        const sp = this.dlgSpeaker(line.who), text = line.text;
        this.archiveDialogueLine(conv, line, sp);   // owner request (V15): the transcript goes into the Data Logs
        const at = new Array(text.length);
        let t = 0;
        for (let i = 0; i < text.length; i++) {
            at[i] = t;
            t += 1 / DIALOGUE.cps + (DIALOGUE.pause[text[i]] && (i + 1 >= text.length || text[i + 1] === ' ') ? DIALOGUE.pause[text[i]] : 0);
        }
        const code = [];
        for (const ch of text.toUpperCase()) {
            if (ch === ' ') { if (code.length && code[code.length - 1] !== '/') code.push('/'); continue; }
            const m = MORSE[ch];
            if (!m) continue;
            for (const s of m) code.push(s);
            code.push(' ');
        }
        const v = this._dv = {
            conv, i: conv.i, who: line.who, sp, text, at, len: text.length, n: 0, t: 0, hold: 0,
            holdMax: Math.min(DIALOGUE.holdMax, DIALOGUE.holdBase + text.length * DIALOGUE.holdPerChar),
            code, mi: 0, mt: 0, pitch: sp.pitch || 600, mouth: 0, blinkAt: 1 + Math.random() * 2, blinkUntil: -1, face: null
        };
        const el = this.dialogueEls();
        if (!el) return v;
        el.box.style.setProperty('--dlg-col', sp.color || '#7ee787');
        el.name.textContent = sp.name;
        el.role.textContent = sp.role || '';
        el.count.textContent = lines.length > 1 ? `${conv.i + 1}/${lines.length}` : '';
        el.box.style.display = 'flex';
        el.box.classList.add('open');
        this.renderDialogueText();
        this.drawDialogueFace(true);
        // the bottom-centre radiation warning moves above the box while it is open
        const wrap = document.getElementById('game-wrapper');
        if (wrap) { wrap.classList.add('dlg-open'); wrap.style.setProperty('--dlg-h', el.box.offsetHeight + 'px'); }
        return v;
    },
    renderDialogueText() {
        const v = this._dv, el = this.dialogueEls();
        if (!v || !el) return;
        // the whole line is laid out from the start (the untyped rest is invisible), so words never jump between lines
        el.shown.textContent = v.text.slice(0, v.n);
        el.rest.textContent = v.text.slice(v.n);
        el.box.classList.toggle('done', v.n >= v.len);
    },
    drawDialogueFace(force) {
        const v = this._dv, el = this.dialogueEls();
        if (!v || !el) return;
        const blink = v.t < v.blinkUntil;
        const key = v.who + '|' + v.mouth + '|' + blink;
        if (!force && v.face === key) return;
        v.face = key;
        const ctx = el.face.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, el.face.width, el.face.height);
        ctx.drawImage(portraitCanvas(v.sp.portrait, v.mouth, blink), 0, 0);
    },
    hideDialogueBox() {
        const el = this.dialogueEls();
        if (!el) return;
        el.box.style.display = 'none';
        el.box.classList.remove('open', 'done');
        const wrap = document.getElementById('game-wrapper');
        if (wrap) wrap.classList.remove('dlg-open');
    },

    // ------------------------------------------------------------------ DOM -------------------------------------
    dialogueEls() {
        if (this._dlgEl && this._dlgEl.box.isConnected) return this._dlgEl;
        const $ = (id) => document.getElementById(id);
        const box = $('dialogue-box');
        if (!box) return null;
        this._dlgEl = { box, face: $('dlg-face'), name: $('dlg-name'), role: $('dlg-role'), count: $('dlg-count'), shown: $('dlg-shown'), rest: $('dlg-rest') };
        return this._dlgEl;
    },
    bindDialogue() {
        const el = this.dialogueEls();
        if (!el || el.box.dataset.bound) return;   // flagged on the element (never a saved game field)
        el.box.dataset.bound = '1';
        // the box never takes keyboard focus (Space / Enter must not "press" its buttons) and never reaches the map
        el.box.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
        el.box.addEventListener('contextmenu', (e) => e.preventDefault());
        el.box.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
        el.box.addEventListener('click', (e) => {
            if (e.button !== 0) return;
            sfx.init();
            if (e.target.closest('#dlg-skip')) this.skipDialogue();
            else this.advanceDialogue();
        });
    }
});
