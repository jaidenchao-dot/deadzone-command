'use strict';
// Soundtrack (owner checklist "Add a soundtrack"; code tagged `// Soundtrack`)
// ---------------------------------------------------------------------------------------------------------------
// An ORIGINAL 8-bit style soundtrack, generated live with WebAudio like every other sound in the game (no files, no
// vocals): pulse-wave lead (12.5 / 25 / 50 % duty), pulse arpeggios, a triangle bass and a noise drum kit.
// Tracks are DATA (MUSIC_TRACKS): tempo, key (root + scale), a chord progression (scale degrees, one chord per bar),
// sections of 4 bars (lead melody string + bass / arpeggio / drum styles) and the order they play in (`form`).
//   mood 'calm'  — normal times; one plays, then a short silence, then another one (never the same twice in a row)
//   mood 'tense' — hazardous events, attacks on the base, contract hold-outs; loops while the danger lasts
//   mood 'menu'  — the home screen theme
// The game decides the mood (soundtrack.js `musicMood`); this engine only plays it: a mood change crossfades at the
// next beat. Settings → MUSIC (on / off) and MUSIC VOLUME; the top-bar MUSIC button toggles it too. SFX: ON/OFF does
// not mute the music (and vice versa).
//
// MELODY NOTATION (one character per step; a lead has MUSIC_TRACKS[].grid steps per bar — 8 = eighth notes):
//   '0'-'9', 'a'-'e'  scale degree 0..14 above the lead octave (7 = one octave up)   'Z' 'Y' 'X'  degree -1 / -2 / -3
//   '-'  hold the previous note                                                        '.'  rest
// Bass styles: drone, halftime, pulse, eighth, walk, octave, gallop.  Arp styles: none, up8, up16, updown16, pad.
// Drum patterns: MUSIC_DRUMS (16 steps per bar, 'x' hit, 'o' open hat on the hat line, 'f' = the section's last bar
// uses the pattern's fill).
// Nothing here touches the game state or Math.random (an own random stream picks the next calm track).

const MUSIC = {
    lookahead: 0.3,          // s of notes scheduled ahead of the audio clock
    master: 0.5,             // full-volume gain of the music bus (slider 100 %)
    fade: 2.2,               // s crossfade between tracks
    calmGap: [5, 11],        // s of silence between two calm tracks
    calmLoops: 2,            // a calm track plays its form this many times before the next one
    defaultVol: 60
};
const MUSIC_SCALES = {
    minor:    [0, 2, 3, 5, 7, 8, 10],
    dorian:   [0, 2, 3, 5, 7, 9, 10],
    major:    [0, 2, 4, 5, 7, 9, 11],
    harmonic: [0, 2, 3, 5, 7, 8, 11],
    phrydom:  [0, 1, 4, 5, 7, 8, 10]     // phrygian dominant
};
const MUSIC_DRUMS = {
    soft:    { k: 'x.......x.......', s: '................', h: '..x...x...x...x.' },
    softsn:  { k: 'x.......x.......', s: '....x.......x...', h: '..x...x...x...x.', sv: 0.45 },
    sparse:  { k: 'x...............', s: '................', h: '........x.......' },
    march:   { k: 'x...x...x...x...', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', fill: '....x...x.x.xxxx', sv: 0.6 },
    drive:   { k: 'x...x...x...x...', s: '....x.......x..x', h: 'xxxxxxxxxxxxxxxx', fill: '....x...xxxxxxxx' },
    surge:   { k: 'x.x...x.x.x...x.', s: '....x.......x...', h: 'x.x.x.x.x.x.x.xo', fill: '....x..x.xxxxxxx' },
    contact: { k: 'x...x..xx...x...', s: '....x.......x.x.', h: 'xxxxxxxxxxxxxxxx', fill: '....x.x.xxxxxxxx' },
    blood:   { k: 'x.xxx.x.x.xxx.x.', s: '....x..x....x.xx', h: 'x.x.x.x.x.x.x.xo', fill: 'x.x.xxxxxxxxxxxx' },
    theme:   { k: 'x.....x.x.......', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', fill: '....x...x.xxx.xx', sv: 0.75 }
};
const MUSIC_TRACKS = [
    // ---------------------------------------------------------------- calm ----------------------------------------
    { id: 'ashfall', name: 'ASHFALL', mood: 'calm', bpm: 84, root: 57, scale: 'minor', prog: [0, 5, 2, 6], grid: 8, duty: 0.25,
      sections: {
          A: { lead: '4---3-2-' + '0---Z-0-' + '2---4-7-' + '6-----..', bass: 'halftime', arp: 'up8', drums: 'soft' },
          B: { lead: '7-6-4---' + '5-4-2---' + '4-2-1-2-' + '1-----..', bass: 'halftime', arp: 'up16', drums: 'softsn' },
          C: { lead: '', bass: 'drone', arp: 'up8', drums: 'sparse' } },
      form: ['C', 'A', 'A', 'B', 'A'] },
    { id: 'avenues', name: 'EMPTY AVENUES', mood: 'calm', bpm: 92, root: 50, scale: 'dorian', prog: [0, 3, 0, 6], grid: 8, duty: 0.125,
      sections: {
          A: { lead: '0-2-4---' + '3-2-3-5-' + '4---2-0-' + 'Z---....', bass: 'walk', arp: 'none', drums: 'soft' },
          B: { lead: '7---6-4-' + '5---4-3-' + '4-2-0-2-' + 'Z-0-----', bass: 'walk', arp: 'up8', drums: 'softsn' } },
      form: ['A', 'A', 'B', 'B', 'A'] },
    { id: 'nightwatch', name: 'NIGHT WATCH', mood: 'calm', bpm: 76, root: 52, scale: 'minor', prog: [0, 3, 5, 4], grid: 8, duty: 0.5,
      sections: {
          A: { lead: '4-------' + '3---2---' + '0-------' + '1---Z---', bass: 'drone', arp: 'updown16', drums: 'sparse' },
          B: { lead: '........' + '7---6---' + '4---2---' + '1-------', bass: 'drone', arp: 'pad', drums: 'sparse' } },
      form: ['B', 'A', 'B', 'A'] },
    { id: 'rebuild', name: 'REBUILD', mood: 'calm', bpm: 100, root: 48, scale: 'major', prog: [0, 4, 5, 3], grid: 8, duty: 0.25,
      sections: {
          A: { lead: '0-2-4-7-' + '6-4-1-4-' + '5-4-2-0-' + '3-2-1---', bass: 'pulse', arp: 'up8', drums: 'march' },
          B: { lead: '4-4-5-4-' + '1-1-2-4-' + '2-4-7-5-' + '5---4---', bass: 'octave', arp: 'up16', drums: 'march' } },
      form: ['A', 'B', 'A', 'B'] },
    // ---------------------------------------------------------------- tense ---------------------------------------
    { id: 'surge', name: 'SURGE', mood: 'tense', bpm: 150, root: 52, scale: 'minor', prog: [0, 0, 5, 6], grid: 8, duty: 0.25,
      sections: {
          A: { lead: '0-0-3-4-' + '0-0-6-4-' + '5-4-2-0-' + '6-6-5-4-', bass: 'gallop', arp: 'none', drums: 'surge' },
          B: { lead: '7-6-7-9-' + '7-6-4-3-' + '5-7-5-4-' + '6---9---', bass: 'eighth', arp: 'up16', drums: 'drive' } },
      form: ['A', 'A', 'B', 'A'] },
    { id: 'contact', name: 'CONTACT', mood: 'tense', bpm: 138, root: 55, scale: 'harmonic', prog: [0, 5, 3, 4], grid: 8, duty: 0.125,
      sections: {
          A: { lead: '4-3-2-0-' + '2-0-Z-0-' + '3-2-0-2-' + '1-Z-1-4-', bass: 'octave', arp: 'up16', drums: 'contact' },
          B: { lead: '7---4---' + '5-4-2-4-' + '3-5-7-5-' + '6---4---', bass: 'eighth', arp: 'updown16', drums: 'drive' } },
      form: ['A', 'B', 'A', 'B'] },
    { id: 'bloodmoon', name: 'BLOODMOON', mood: 'tense', bpm: 160, root: 50, scale: 'phrydom', prog: [0, 1, 0, 6], grid: 8, duty: 0.25,
      sections: {
          A: { lead: '0-1-0-Z-' + '1-2-1-0-' + '4-3-2-1-' + '0-------', bass: 'gallop', arp: 'up16', drums: 'blood' },
          B: { lead: '7-8-7-6-' + '8-7-5-4-' + '5-4-2-1-' + '2-1-0-Z-', bass: 'eighth', arp: 'updown16', drums: 'blood' } },
      form: ['A', 'A', 'B', 'B'] },
    // ---------------------------------------------------------------- menu ----------------------------------------
    { id: 'theme', name: 'DEADZONE COMMAND', mood: 'menu', bpm: 108, root: 57, scale: 'minor', prog: [0, 5, 2, 6], grid: 8, duty: 0.25,
      sections: {
          A: { lead: '0-0-2-4-' + '5---4-2-' + '4-4-2-4-' + '6---4---', bass: 'octave', arp: 'up8', drums: 'theme' },
          B: { lead: '7-7-6-4-' + '5---4-2-' + '4-2-1-2-' + '0-----..', bass: 'pulse', arp: 'up16', drums: 'theme' },
          C: { lead: '', bass: 'drone', arp: 'updown16', drums: 'sparse' } },
      form: ['C', 'A', 'B', 'A', 'B'] }
];

const MUSIC_VOICE = { lead: 0.085, arp: 0.032, pad: 0.022, bass: 0.13, kick: 0.32, snare: 0.13, hat: 0.035 };

class ChiptuneMusic {
    constructor() {
        this.enabled = true;          // Settings → MUSIC
        this.vol = MUSIC.defaultVol;  // 0..100
        this.mood = null;
        this.cur = null;              // { track, bus, step, next, loops }
        this.gapUntil = 0;
        this.lastCalm = null;
        this.notes = 0;               // notes scheduled so far (tests / diagnostics)
        this._rs = 0x9e3779b9;        // own random stream (never Math.random)
        this._waves = new WeakMap();
        this._noise = new WeakMap();
        this.master = null;
    }
    rnd() { let s = this._rs; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; this._rs = s; return s / 4294967296; }
    trackById(id) { return MUSIC_TRACKS.find(t => t.id === id) || null; }
    tracksFor(mood) { return MUSIC_TRACKS.filter(t => t.mood === mood); }
    gainFor(vol = this.vol) { return Math.pow(Math.max(0, Math.min(100, vol)) / 100, 1.5) * MUSIC.master; }
    setVolume(v) {
        this.vol = Math.max(0, Math.min(100, Math.round(+v || 0)));
        if (this.master && this.ctx) { try { this.master.gain.setTargetAtTime(this.enabled ? this.gainFor() : 0, this.ctx.currentTime, 0.08); } catch (e) { /* ignore */ } }
    }
    setEnabled(on) {
        this.enabled = !!on;
        if (!this.enabled) this.stop();
        this.setVolume(this.vol);
    }
    get ctx() { return sfx.ctx; }
    // the music bus is created lazily on the SFX AudioContext (created by the first user gesture / sound)
    ensureBus() {
        const ctx = this.ctx;
        if (!ctx) return false;
        if (!this.master || this.master.context !== ctx) {
            try {
                this.master = ctx.createGain();
                this.master.gain.value = this.enabled ? this.gainFor() : 0;
                this.master.connect(ctx.destination);
            } catch (e) { this.master = null; return false; }
        }
        return true;
    }
    // called by the game every frame (real time) with the mood it wants
    update(mood) {
        if (!this.enabled || this.vol <= 0) { if (this.cur) this.stop(); this.mood = mood; return; }
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running' || !this.ensureBus()) { this.mood = mood; return; }
        const now = ctx.currentTime;
        if (mood !== this.mood) {
            const was = this.mood;
            this.mood = mood;
            if (!this.cur || this.cur.track.mood !== mood) {
                // calm after tense: a short breath first; anything else crossfades straight in
                this.fadeOut();
                this.gapUntil = (was === 'tense' && mood === 'calm') ? now + 2.5 : now + 0.05;
            }
        }
        if (!this.cur) {
            if (now < this.gapUntil) return;
            this.start(this.pick(mood), now + 0.06);
        }
        const c = this.cur;
        if (!c) return;
        if (c.next < now - 0.25) c.next = now + 0.05;   // the tab slept: resync instead of a burst of old notes
        while (c.next < now + MUSIC.lookahead) {
            this.scheduleStep(c, c.next);
            c.next += 60 / c.track.bpm / 4;   // one step = a sixteenth
            c.step++;
            if (c.step >= c.total) {
                c.step = 0; c.loops++;
                if (c.track.mood === 'calm' && c.loops >= MUSIC.calmLoops) {   // calm: on to the next piece after a pause
                    this.fadeOut(1.2);
                    const g = MUSIC.calmGap;
                    this.gapUntil = now + g[0] + this.rnd() * (g[1] - g[0]);
                    return;
                }
            }
        }
    }
    pick(mood) {
        const pool = this.tracksFor(mood);
        if (!pool.length) return null;
        let list = pool.length > 1 && this.lastCalm ? pool.filter(t => t.id !== this.lastCalm) : pool;
        if (!list.length) list = pool;
        const t = list[Math.floor(this.rnd() * list.length)];
        this.lastCalm = t.id;
        return t;
    }
    start(track, at) {
        if (!track) return;
        const ctx = this.ctx;
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(0.0001, at);
        bus.gain.exponentialRampToValueAtTime(1, at + 0.8);
        bus.connect(this.master);
        const bars = track.form.length * 4;
        this.cur = { track, bus, step: 0, total: bars * 16, next: at, loops: 0 };
    }
    fadeOut(t = MUSIC.fade) {
        const c = this.cur;
        this.cur = null;
        if (!c || !this.ctx) return;
        const now = this.ctx.currentTime;
        try {
            c.bus.gain.cancelScheduledValues(now);
            c.bus.gain.setValueAtTime(Math.max(0.0001, c.bus.gain.value), now);
            c.bus.gain.exponentialRampToValueAtTime(0.0001, now + t);
            setTimeout(() => { try { c.bus.disconnect(); } catch (e) { /* ignore */ } }, (t + MUSIC.lookahead + 0.5) * 1000);
        } catch (e) { /* ignore */ }
    }
    stop() { this.fadeOut(0.4); this.mood = null; }
    state() { return { enabled: this.enabled, vol: this.vol, mood: this.mood, track: this.cur ? this.cur.track.id : null, notes: this.notes }; }

    // ------------------------------------------------------------------ composition -----------------------------
    // the note (MIDI) of scale degree `deg` (any integer) above `root`
    degNote(track, root, deg) {
        const sc = MUSIC_SCALES[track.scale] || MUSIC_SCALES.minor;
        const o = Math.floor(deg / 7), i = ((deg % 7) + 7) % 7;
        return root + 12 * o + sc[i];
    }
    chordOf(track, bar) {
        const d = track.prog[bar % track.prog.length];
        return [d, d + 2, d + 4].map(x => this.degNote(track, track.root, x));
    }
    leadDeg(ch) {
        if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48;
        if (ch >= 'a' && ch <= 'e') return 10 + ch.charCodeAt(0) - 97;
        if (ch === 'Z') return -1;
        if (ch === 'Y') return -2;
        if (ch === 'X') return -3;
        return null;
    }
    // everything that sounds on one sixteenth of the track (at audio time t)
    scheduleStep(c, t, dest = c.bus) {
        const tr = c.track;
        const barAll = Math.floor(c.step / 16), s16 = c.step % 16;
        const secIdx = Math.floor(barAll / 4), barInSec = barAll % 4;
        const sec = tr.sections[tr.form[secIdx]] || {};
        const spb = 60 / tr.bpm;            // seconds per beat
        const st = spb / 4;                 // seconds per sixteenth
        const chord = this.chordOf(tr, barAll);
        const root = chord[0];
        // --- lead
        if (sec.lead) {
            const per = 16 / tr.grid;       // sixteenths per melody step
            if (s16 % per === 0) {
                const li = barInSec * tr.grid + s16 / per;
                const ch = sec.lead[li];
                const d = ch ? this.leadDeg(ch) : null;
                if (d !== null) {
                    let n = 1;
                    while (sec.lead[li + n] === '-') n++;
                    this.voicePulse(dest, this.midiHz(this.degNote(tr, tr.root + 12, d)), t, n * per * st * 0.95, tr.duty, MUSIC_VOICE.lead, n * per * st > 0.45);
                }
            }
        }
        // --- bass (triangle, an octave under the chord)
        const b = root - 12;
        const bs = sec.bass || 'pulse';
        const hit = (pat) => pat[s16] === 'x';
        if (bs === 'drone' && s16 === 0) this.voiceTri(dest, this.midiHz(b), t, 16 * st * 0.98, MUSIC_VOICE.bass * 0.8);
        else if (bs === 'halftime' && (s16 === 0 || s16 === 8)) this.voiceTri(dest, this.midiHz(b), t, 7 * st, MUSIC_VOICE.bass);
        else if (bs === 'pulse' && s16 % 4 === 0) this.voiceTri(dest, this.midiHz(b), t, 3 * st, MUSIC_VOICE.bass);
        else if (bs === 'eighth' && s16 % 2 === 0) this.voiceTri(dest, this.midiHz(b), t, 1.6 * st, MUSIC_VOICE.bass);
        else if (bs === 'octave' && s16 % 2 === 0) this.voiceTri(dest, this.midiHz(b + (s16 % 4 ? 12 : 0)), t, 1.6 * st, MUSIC_VOICE.bass);
        else if (bs === 'walk' && s16 % 4 === 0) this.voiceTri(dest, this.midiHz(b + [0, 7, 12, 7][s16 / 4]), t, 3.2 * st, MUSIC_VOICE.bass);
        else if (bs === 'gallop' && hit('x.xxx.xxx.xxx.xx')) this.voiceTri(dest, this.midiHz(b), t, 0.9 * st, MUSIC_VOICE.bass);
        // --- arpeggio (thin pulse, an octave over the chord)
        const ar = sec.arp || 'none';
        const tone = (k) => chord[((k % 3) + 3) % 3] + 12 * (1 + Math.floor(k / 3));
        if (ar === 'up8' && s16 % 2 === 0) this.voicePulse(dest, this.midiHz(tone(s16 / 2 % 3)), t, 1.7 * st, 0.125, MUSIC_VOICE.arp);
        else if (ar === 'up16') this.voicePulse(dest, this.midiHz(tone(s16 % 4 === 3 ? 3 : s16 % 4)), t, 0.85 * st, 0.125, MUSIC_VOICE.arp * 0.85);
        else if (ar === 'updown16') { const seq = [0, 1, 2, 3, 2, 1]; this.voicePulse(dest, this.midiHz(tone(seq[s16 % 6])), t, 0.85 * st, 0.125, MUSIC_VOICE.arp * 0.85); }
        else if (ar === 'pad' && s16 === 0) for (let k = 0; k < 3; k++) this.voicePulse(dest, this.midiHz(chord[k] + 12), t, 16 * st * 0.97, 0.5, MUSIC_VOICE.pad);
        // --- drums
        const kit = MUSIC_DRUMS[sec.drums];
        if (kit) {
            const fill = barInSec === 3 && kit.fill && (secIdx + 1) % 2 === 0;
            if (kit.k[s16] === 'x') this.drumKick(dest, t);
            if ((fill ? kit.fill : kit.s)[s16] === 'x') this.drumSnare(dest, t, kit.sv || 1);
            const h = kit.h[s16];
            if (h === 'x' || h === 'o') this.drumHat(dest, t, h === 'o');
        }
    }
    midiHz(n) { return 440 * Math.pow(2, (n - 69) / 12); }

    // ------------------------------------------------------------------ voices ----------------------------------
    pulseWave(ctx, duty) {
        let m = this._waves.get(ctx);
        if (!m) { m = {}; this._waves.set(ctx, m); }
        if (m[duty]) return m[duty];
        const N = 48, re = new Float32Array(N), im = new Float32Array(N);
        for (let k = 1; k < N; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty) * 1;   // Fourier series of a pulse
        for (let k = 1; k < N; k++) { re[k] = im[k]; im[k] = 0; }
        m[duty] = ctx.createPeriodicWave(re, im);
        return m[duty];
    }
    noiseBuf(ctx) {
        let b = this._noise.get(ctx);
        if (b) return b;
        const len = Math.floor(ctx.sampleRate * 0.5);
        b = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = b.getChannelData(0);
        let s = 0x2545f491;
        for (let i = 0; i < len; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; d[i] = (s / 4294967296) * 2 - 1; }
        this._noise.set(ctx, b);
        return b;
    }
    voicePulse(dest, hz, t, dur, duty, vol, vib = false) {
        const ctx = dest.context;
        try {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.setPeriodicWave(this.pulseWave(ctx, duty));
            o.frequency.setValueAtTime(hz, t);
            if (vib) {   // late, gentle vibrato on long notes (8-bit style)
                const steps = Math.min(24, Math.floor(dur / 0.06));
                for (let i = 4; i < steps; i++) o.frequency.setValueAtTime(hz * (1 + 0.006 * Math.sin(i * 1.9)), t + i * 0.06);
            }
            const end = t + Math.max(0.04, dur);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
            g.gain.exponentialRampToValueAtTime(vol * 0.6, t + Math.min(dur * 0.6, 0.12));
            g.gain.setValueAtTime(vol * 0.6, Math.max(t + 0.01, end - 0.03));
            g.gain.exponentialRampToValueAtTime(0.0001, end);
            o.connect(g); g.connect(dest);
            o.start(t); o.stop(end + 0.02);
            this.notes++;
        } catch (e) { /* ignore */ }
    }
    voiceTri(dest, hz, t, dur, vol) {
        const ctx = dest.context;
        try {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'triangle';
            o.frequency.setValueAtTime(hz, t);
            const end = t + Math.max(0.05, dur);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
            g.gain.setValueAtTime(vol * 0.85, Math.max(t + 0.01, end - 0.04));
            g.gain.exponentialRampToValueAtTime(0.0001, end);
            o.connect(g); g.connect(dest);
            o.start(t); o.stop(end + 0.02);
            this.notes++;
        } catch (e) { /* ignore */ }
    }
    drumKick(dest, t) {
        const ctx = dest.context;
        try {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'triangle';
            o.frequency.setValueAtTime(150, t);
            o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
            g.gain.setValueAtTime(MUSIC_VOICE.kick, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
            o.connect(g); g.connect(dest);
            o.start(t); o.stop(t + 0.18);
            this.notes++;
        } catch (e) { /* ignore */ }
    }
    noiseHit(dest, t, dur, type, freq, vol) {
        const ctx = dest.context;
        try {
            const src = ctx.createBufferSource();
            src.buffer = this.noiseBuf(ctx);
            const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
            const g = ctx.createGain();
            g.gain.setValueAtTime(vol, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            src.connect(f); f.connect(g); g.connect(dest);
            src.start(t, (t * 7.31) % 0.4); src.stop(t + dur + 0.02);
            this.notes++;
        } catch (e) { /* ignore */ }
    }
    drumSnare(dest, t, k = 1) {
        this.noiseHit(dest, t, 0.13, 'bandpass', 1900, MUSIC_VOICE.snare * k);
        const ctx = dest.context;
        try {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'triangle'; o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.06);
            g.gain.setValueAtTime(MUSIC_VOICE.snare * 0.7 * k, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
            o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.1);
        } catch (e) { /* ignore */ }
    }
    drumHat(dest, t, open) { this.noiseHit(dest, t, open ? 0.14 : 0.03, 'highpass', 7200, MUSIC_VOICE.hat * (open ? 0.8 : 1)); }

    // ------------------------------------------------------------------ offline render (tests / previews) -------
    // schedules `seconds` of a track into any AudioContext node (e.g. an OfflineAudioContext's destination)
    renderInto(dest, trackId, seconds, t0 = 0) {
        const track = this.trackById(trackId);
        if (!track) return 0;
        const c = { track, bus: dest, step: 0, total: track.form.length * 64, next: t0, loops: 0 };
        let n = 0;
        while (c.next < t0 + seconds) {
            this.scheduleStep(c, c.next, dest);
            c.next += 60 / track.bpm / 4;
            c.step = (c.step + 1) % c.total;
            n++;
        }
        return n;
    }
}

const music = new ChiptuneMusic();   // Soundtrack
