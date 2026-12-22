'use strict';
// owner request (V15 additions — "Make a small basic tutorial at the beginning (also an option to skip it). Shouldn't
// be too complex of a tutorial. Just to teach the basic mechanics and stuff."): BASIC TRAINING.
// ---------------------------------------------------------------------------------------------------------------
// • The starting-situation screen has a TUTORIAL: ON / OFF switch (#btn-start-tutorial). It is ON until the player has
//   finished or skipped the tutorial once (localStorage TUTORIAL_STORE — a player preference, not part of a save).
// • With it on, a small card (#tutorial-card) walks through TUTORIAL_STEPS after Sgt. Cole's
//   intro conversation is over: camera, selecting, moving, building with an engineer, resources, combat basics and the
//   Control Panel / Guidebook. The card sits where the dialogue box does (bottom centre) and steps aside while a
//   character is talking. Action steps tick off by themselves when the player does the thing (`done(game, st)`),
//   info steps have NEXT; every step has SKIP TUTORIAL. The game keeps running underneath (nothing is paused or locked).
// • A new step = one TUTORIAL_STEPS entry { id, title, text, done?(game, st), begin?(game, st) }.
// • State `game.tut = { step, mark }` is saved (a loaded game resumes the step); `_tutEl`, `_tutSig`, `_tutOk` are not.
const TUTORIAL_STORE = 'dz_tutorial_done';
const TUTORIAL = { startDelay: 1.5, okHold: 1.4 };

const TUTORIAL_STEPS = [
    { id: 'camera', title: 'LOOK AROUND',
        text: 'Move the camera with W A S D. Zoom in and out with the mouse wheel.',
        begin: (g, st) => { st.cx = g.cam.x; st.cy = g.cam.y; st.cz = g.cam.zoom || 1; },
        done: (g, st) => Math.hypot(g.cam.x - st.cx, g.cam.y - st.cy) > 220 || Math.abs((g.cam.zoom || 1) - st.cz) > 0.15 },
    { id: 'select', title: 'SELECT YOUR TROOPS',
        text: 'Left-click one of your soldiers, or hold the left button and drag a box around several of them.',
        begin: (g, st) => { st.sig = [...g.selectedIds].sort().join(','); },
        done: (g, st) => {   // a NEW selection of troops (the starting squad is already selected when the game begins)
            const sig = [...g.selectedIds].sort().join(',');
            if (!g.selectedIds.size) st.empty = true;
            return g.getSelectedMobileForces().length > 0 && (st.empty || sig !== st.sig);
        } },
    { id: 'move', title: 'GIVE AN ORDER',
        text: 'With troops selected, right-click open ground to send them there. Right-click an enemy to attack it. Hold R before you click to turn the formation.',
        begin: (g, st) => { st.rc = g._tutRc || 0; },
        done: (g, st) => (g._tutRc || 0) > st.rc },
    { id: 'build', title: 'BUILD SOMETHING',
        text: 'Select an ENGINEER: his build menu appears on the right. Pick a building (a TURRET [T] is a good start) and click open ground. Engineers walk over and build it.',
        begin: (g, st) => { st.id = g.entities.reduce((m, e) => Math.max(m, e.id || 0), 0); },
        done: (g, st) => g.entities.some(e => e.category === 'building' && e.faction === 'player' && e.id > st.id) },
    { id: 'resources', title: 'SCRAP & OIL',
        text: 'SCRAP and OIL (top left) pay for everything. They sit in the Command Center and in Storage Depots, so build close to them. Collectors on resource deposits bring in more.' },
    { id: 'combat', title: 'FIGHTING',
        text: 'Your troops shoot the infected on their own. STOP is [X], HOLD POSITION is [H], and Q cancels whatever you are placing or aiming. Keep your soldiers fed, armed and together.' },
    { id: 'guide', title: 'WHERE TO LEARN MORE',
        text: 'Open the CONTROL PANEL (top right) and pick GUIDEBOOK. It explains everything else: walls, artillery, aircraft, railroads and more.',
        done: (g) => !!g.guideOpen }
];

defineGameMethods({
    tutorialDoneBefore() { try { return localStorage.getItem(TUTORIAL_STORE) === '1'; } catch (e) { return false; } },
    tutorialRemember() { try { localStorage.setItem(TUTORIAL_STORE, '1'); } catch (e) { /* storage blocked */ } },

    // the switch on the starting-situation screen (start-setup.js builds the screen; this keeps the button current)
    tutorialWanted() { return this._tutWant !== undefined ? !!this._tutWant : !this.tutorialDoneBefore(); },
    bindTutorialToggle() {
        const b = document.getElementById('btn-start-tutorial');
        if (!b) return;
        const sync = () => {
            const on = this.tutorialWanted();
            b.textContent = on ? 'TUTORIAL: ON' : 'TUTORIAL: OFF';
            b.classList.toggle('on', on);
            b.title = on ? 'A short Basic Training card guides your first minutes (you can skip it at any time).' : 'No tutorial.';
        };
        if (!b.dataset.bound) { b.dataset.bound = '1'; b.addEventListener('click', () => { this._tutWant = !this.tutorialWanted(); sync(); }); }
        sync();
    },

    // new game (startNewGame): queue the tutorial when the switch is on; otherwise make sure none is running
    startTutorialIfWanted() {
        this.endTutorial(false);
        if (!this.tutorialWanted()) return;
        this.tut = { step: -1, wait: TUTORIAL.startDelay, mark: {} };
    },
    endTutorial(remember) {
        this.tut = null;
        this._tutOk = 0;
        if (remember) this.tutorialRemember();
        if (remember) this._tutWant = undefined;
        this.hideTutorialCard();
    },
    skipTutorial() {
        sfx.playRadioAck('select');
        this.endTutorial(true);
        this.showRadio('📘 TUTORIAL SKIPPED — THE GUIDEBOOK (CONTROL PANEL) EXPLAINS EVERYTHING IN DETAIL.');
    },
    tutorialStep() { const T = this.tut; return T && T.step >= 0 ? TUTORIAL_STEPS[T.step] || null : null; },
    tutorialGo(i) {
        const T = this.tut;
        if (!T) return;
        if (i >= TUTORIAL_STEPS.length) {
            this.endTutorial(true);
            sfx.playRadioAck('confirm');
            this.showRadio('📘 BASIC TRAINING COMPLETE — GOOD LUCK, COMMANDER. THE GUIDEBOOK (CONTROL PANEL) HAS THE REST.');
            return;
        }
        T.step = i; T.mark = {}; this._tutOk = 0;
        const S = TUTORIAL_STEPS[i];
        if (S.begin) S.begin(this, T.mark);
        this._tutSig = null;
        this.renderTutorialCard();
    },
    tutorialNext() { if (this.tut) { sfx.playRadioAck('select'); this.tutorialGo(Math.max(0, this.tut.step + 1)); } },

    // real time, from loop (like the dialogue): waits under screens and while a conversation is running
    tickTutorial(dt) {
        const T = this.tut;
        if (!T) return;
        if (!this.running || this.homeOpen || this.gameOver || this._startPick) { this.hideTutorialCard(); return; }
        const held = this.dialogueHeld() || this.dialogueActive();   // a full-screen panel / dialog is open or someone is talking: the card hides (the steps still tick off)
        if (T.step < 0) {   // first step only once the intro conversation is over
            if (held || this.dialogueActive()) return;
            T.wait = (T.wait || 0) - Math.min(0.1, dt || 0);
            if (T.wait > 0) return;
            this.tutorialGo(0);
            return;
        }
        const S = this.tutorialStep();
        if (!S) { this.endTutorial(true); return; }
        if (this._tutOk > 0) {   // ticked off: a short "done" flash, then the next step
            this._tutOk -= Math.min(0.1, dt || 0);
            if (this._tutOk <= 0) this.tutorialGo(T.step + 1);
            else if (held) this.hideTutorialCard(); else this.renderTutorialCard();
            return;
        }
        if (S.done && S.done(this, T.mark)) { this._tutOk = TUTORIAL.okHold; sfx.playRadioAck('confirm'); this._tutSig = null; }
        if (held) this.hideTutorialCard(); else this.renderTutorialCard();
    },
    // after a load: the saved step carries on (a step's own marks start again)
    tutorialAfterLoad() {
        const T = this.tut;
        if (!T || typeof T !== 'object' || !(T.step >= -1) || T.step >= TUTORIAL_STEPS.length) { this.tut = null; this.hideTutorialCard(); return; }
        this._tutSig = null; this._tutOk = 0;
        if (T.step >= 0) this.tutorialGo(T.step); else this.hideTutorialCard();
    },

    // ------------------------------------------------------------------ the card ---------------------------------
    tutorialCardEl() {
        if (this._tutEl && this._tutEl.isConnected) return this._tutEl;
        const host = document.getElementById('game-wrapper');
        if (!host) return null;
        const el = document.createElement('div');
        el.id = 'tutorial-card';
        el.style.display = 'none';
        const mk = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; (parent || el).appendChild(e); return e; };
        const head = mk('div', 'tut-head');
        const face = mk('canvas', 'tut-face', head); face.width = 64; face.height = 64;
        const hx = mk('div', 'tut-htxt', head);
        mk('div', 'tut-kicker', hx);
        mk('div', 'tut-title', hx);
        mk('div', 'tut-text');
        const bar = mk('div', 'tut-dots');
        const btns = mk('div', 'tut-btns');
        const next = mk('button', 'tut-next', btns); next.type = 'button'; next.textContent = 'NEXT ▸';
        const skip = mk('button', 'tut-skip', btns); skip.type = 'button'; skip.textContent = 'SKIP TUTORIAL';
        next.addEventListener('click', (e) => { e.stopPropagation(); this.tutorialNext(); });
        skip.addEventListener('click', (e) => { e.stopPropagation(); this.skipTutorial(); });
        el.addEventListener('mousedown', (e) => e.stopPropagation());
        try { const sp = DIALOGUE_SPEAKERS.sgt_cole; face.getContext('2d').drawImage(portraitCanvas(sp.portrait, 0, false), 0, 0); } catch (e) { /* no portrait */ }
        bar.dataset.n = '';
        host.appendChild(el);
        this._tutEl = el;
        return el;
    },
    hideTutorialCard() { if (this._tutEl) this._tutEl.style.display = 'none'; this._tutSig = null; },
    renderTutorialCard() {
        const T = this.tut, S = this.tutorialStep();
        if (!T || !S) { this.hideTutorialCard(); return; }
        const ok = this._tutOk > 0;
        const sig = T.step + ':' + (ok ? 1 : 0);
        const el = this.tutorialCardEl();
        if (!el) return;
        el.style.display = '';
        if (this._tutSig === sig) return;
        this._tutSig = sig;
        el.classList.toggle('ok', ok);
        el.querySelector('.tut-kicker').textContent = `BASIC TRAINING · STEP ${T.step + 1}/${TUTORIAL_STEPS.length}`;
        el.querySelector('.tut-title').textContent = (ok ? '✔ ' : '') + S.title;
        el.querySelector('.tut-text').textContent = ok ? 'Well done.' : S.text;
        const dots = el.querySelector('.tut-dots');
        dots.textContent = '';
        TUTORIAL_STEPS.forEach((_, i) => { const d = document.createElement('span'); d.className = 'tut-dot' + (i < T.step || (i === T.step && ok) ? ' done' : (i === T.step ? ' cur' : '')); dots.appendChild(d); });
        const next = el.querySelector('.tut-next');
        next.textContent = S.done ? 'SKIP STEP ▸' : (T.step === TUTORIAL_STEPS.length - 1 ? 'FINISH ✔' : 'NEXT ▸');
        next.style.visibility = ok ? 'hidden' : '';
    }
});
