'use strict';
// Soundtrack (owner checklist "Add a soundtrack"): what the music should feel like right now, and its settings.
// The engine and the original tracks live in src/engine/music.js; here the game picks the MOOD every half second:
//   'menu'  — the home screen (also over a running game) and the results screen
//   'tense' — a random event of hazard II+ is running (Large Horde, Train Robbery, Foggy Weather, Bloodmoon), a surge
//             horde is marching on the base, the infected crowd around the HQ, or a contract is at its dangerous part
//             (contracts.js `contractsTense`). It stays tense for MUSIC_MOOD.hold s after the danger is gone.
//   'calm'  — everything else.
// Settings: `settings.music` (default ON) and `settings.musicVol` (0–100, default 60) — Settings tab and the top-bar
// MUSIC button. Real time only; nothing here is saved with a game or touches the simulation.
const MUSIC_MOOD = { tick: 0.5, hold: 30, hqR: 650, hqCrowd: 12, hordeR: 2200, hordeMin: 8 };

defineGameMethods({
    applyMusicSettings() {
        const st = this.settings || {};
        music.setEnabled(st.music !== false);
        music.setVolume(typeof st.musicVol === 'number' ? st.musicVol : MUSIC.defaultVol);
        const b = document.getElementById('btn-music');
        if (b) setPixelLabel(b, st.music !== false ? 'MUSIC: ON' : 'MUSIC: OFF', st.music !== false ? 'music_on' : 'music_off');
        const r = document.getElementById('set-musicvol-val');
        if (r) r.textContent = (typeof st.musicVol === 'number' ? st.musicVol : MUSIC.defaultVol) + '%';
    },
    toggleMusic(on = this.settings.music === false) {
        this.settings.music = !!on;
        this.saveSettings();
        this.applyMusicSettings();
        if (this.refreshSettingsUI) this.refreshSettingsUI();
        sfx.init();
        return this.settings.music;
    },
    // is anything dangerous going on? (cheap: called twice a second)
    musicDanger() {
        const ev = this.randomEvents && this.randomEvents.active;
        if (ev && ev.level >= 2) return 'event';
        if (this.contractsTense && this.contractsTense()) return 'contract';
        if (this.storyTense && this.storyTense()) return 'story';   // Story: assaults, sieges, the breach
        const hq = this.getHqEntity ? this.getHqEntity() : null;
        if (!hq) return '';
        for (const g of this.waveGroups || []) {
            if (g.members >= MUSIC_MOOD.hordeMin && g.phase !== 'muster' && Math.hypot(g.anchorX - hq.x, g.anchorY - hq.y) < MUSIC_MOOD.hordeR) return 'horde';
        }
        if (this.gridBuilt) {
            let n = 0;
            this.forEachInRadius(hq.x, hq.y, MUSIC_MOOD.hqR, (e) => { if (e.category === 'zombie' && e.hp > 0) n++; });
            if (n >= MUSIC_MOOD.hqCrowd) return 'crowd';
        }
        return '';
    },
    musicMood() {
        if (!this.running || this.homeOpen || this.gameOver) return 'menu';
        const now = this._musicClock || 0;
        const why = this.musicDanger();
        if (why) { this._musicTenseUntil = now + MUSIC_MOOD.hold; this._musicWhy = why; }
        return now < (this._musicTenseUntil || 0) ? 'tense' : 'calm';
    },
    // from the main loop, every frame, in REAL time (keeps playing in the tactical pause and on the menu)
    tickMusic(dt) {
        this._musicClock = (this._musicClock || 0) + dt;
        this._musicT = (this._musicT || 0) - dt;
        if (this._musicT <= 0 || this._musicWant === undefined) { this._musicT = MUSIC_MOOD.tick; this._musicWant = this.musicMood(); }
        music.update(this._musicWant);
    }
});
