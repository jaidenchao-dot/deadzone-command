// ============================================================================
// 2. PROCEDURAL WEB AUDIO SOUND SYNTHESIZER
// ============================================================================
class TacticalSoundEngine {
    constructor() {
        this.ctx = null;
        this.muted = false;
        this.lastTimes = {};
    }

    init() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) this.ctx = new AudioCtx();
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
    }

    canPlay(key, minInterval = 0.06) {
        if (this.muted) return false;
        this.init();
        if (!this.ctx) return false;
        const now = this.ctx.currentTime;
        if (this.lastTimes[key] && now - this.lastTimes[key] < minInterval) return false;
        this.lastTimes[key] = now;
        return true;
    }

    // Update 5: positional attenuation — sounds far from the camera are quieter (and very distant ones skipped)
    at(x, y) {
        if (this.listener && x !== undefined) {
            const d = Math.hypot(x - this.listener.x, y - this.listener.y);
            this._att = Math.max(0, Math.min(1, 1.15 - d / this.listener.range));
        } else {
            this._att = 1;
        }
        return this;
    }

    takeAtt() {
        const a = this._att === undefined ? 1 : this._att;
        this._att = 1;
        return a;
    }

    playGunshot(type = 'rifle') {
        const att = this.takeAtt();
        if (att < 0.06) return;
        if (!this.canPlay('gun_' + type, type === 'lmg' ? 0.045 : 0.065)) return;
        try {
            const now = this.ctx.currentTime;
            const duration = (type === 'cannon' || type === 'artillery') ? 0.56 :
                             (type === 'sniper' ? 0.34 : (type === 'shotgun' ? 0.28 : 0.13));
            const bufferSize = Math.floor(this.ctx.sampleRate * duration);
            const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                const env = Math.exp(-i / (bufferSize * 0.22));
                const crack = i < bufferSize * 0.08 ? (Math.random() * 2 - 1) * 1.45 : (Math.random() * 2 - 1);
                data[i] = Math.max(-1, Math.min(1, crack * env));
            }

            const noise = this.ctx.createBufferSource();
            noise.buffer = buffer;

            const filter = this.ctx.createBiquadFilter();
            filter.type = (type === 'cannon' || type === 'artillery') ? 'lowpass' : 'bandpass';
            filter.frequency.setValueAtTime(
                type === 'artillery' ? 320 : (type === 'cannon' ? 410 : (type === 'autocannon' ? 760 : (type === 'sniper' ? 1150 : (type === 'shotgun' ? 680 : 1480)))),
                now
            );
            filter.Q.value = type === 'sniper' ? 2.2 : 1.1;

            const gain = this.ctx.createGain();
            const vol = att * ((type === 'cannon' || type === 'artillery') ? 0.42 : (type === 'sniper' ? 0.30 : (type === 'shotgun' ? 0.28 : 0.15)));
            gain.gain.setValueAtTime(vol, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

            noise.connect(filter);
            filter.connect(gain);
            gain.connect(this.ctx.destination);
            noise.start(now);

            const osc = this.ctx.createOscillator();
            const oscGain = this.ctx.createGain();
            osc.type = (type === 'cannon' || type === 'artillery') ? 'sine' : 'triangle';
            osc.frequency.setValueAtTime((type === 'cannon' || type === 'artillery') ? 105 : (type === 'shotgun' ? 165 : 225), now);
            osc.frequency.exponentialRampToValueAtTime(24, now + duration * 0.85);
            oscGain.gain.setValueAtTime(vol * 1.05, now);
            oscGain.gain.exponentialRampToValueAtTime(0.001, now + duration * 0.85);
            osc.connect(oscGain);
            oscGain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + duration);

            if (type === 'sniper' || type === 'rifle') {
                const snap = this.ctx.createOscillator();
                const snapGain = this.ctx.createGain();
                snap.type = 'sawtooth';
                snap.frequency.setValueAtTime(type === 'sniper' ? 2450 : 1850, now);
                snap.frequency.exponentialRampToValueAtTime(320, now + 0.045);
                snapGain.gain.setValueAtTime(0.085, now);
                snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
                snap.connect(snapGain);
                snapGain.connect(this.ctx.destination);
                snap.start(now);
                snap.stop(now + 0.055);
            }
        } catch (e) {}
    }

    // Update 10.1: `kind` shapes the sound — heavy blasts (artillery / bombs / missiles / vehicles / buildings) get a
    // sharper crack, a longer low rumble and a debris crackle tail; small ones stay short. Throttled per kind so a
    // dozen simultaneous impacts don't stack into noise.
    playExplosion(scale = 1.0, kind = 'cannon') {
        const att = this.takeAtt();
        if (att < 0.06) return;
        scale *= att;
        const heavy = kind === 'missile' || kind === 'bomb' || kind === 'artillery' || kind === 'building' || kind === 'vehicle';
        if (!this.canPlay('explosion' + (heavy ? '_heavy' : ''), heavy ? 0.12 : 0.08)) return;
        try {
            const now = this.ctx.currentTime;
            const dur = Math.min(heavy ? 1.6 : 1.1, (heavy ? 0.6 : 0.45) * scale);
            if (heavy) {
                this.tone('sawtooth', 1200, 90, 0.07, Math.min(0.2, 0.12 * scale));                                  // initial crack
                this.noiseBurst(0.5 * Math.min(2, scale), 'bandpass', 2600, 700, Math.min(0.12, 0.05 * scale), 0.12);   // debris crackle
                this.tone('sine', 48, 26, dur * 1.1, Math.min(0.5, 0.3 * scale), 0.03);                             // sub rumble
            } else if (kind === 'cannon' || kind === 'rockets' || kind === 'hellfire') {
                this.tone('square', 900, 120, 0.05, Math.min(0.14, 0.09 * scale));
            }
            const bufferSize = Math.floor(this.ctx.sampleRate * dur);
            const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
            }
            const noise = this.ctx.createBufferSource();
            noise.buffer = buffer;

            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(360, now);
            filter.frequency.exponentialRampToValueAtTime(55, now + dur);

            const gain = this.ctx.createGain();
            gain.gain.setValueAtTime(Math.min(0.55, 0.34 * scale), now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

            noise.connect(filter);
            filter.connect(gain);
            gain.connect(this.ctx.destination);
            noise.start(now);

            const boom = this.ctx.createOscillator();
            const boomGain = this.ctx.createGain();
            boom.type = 'sine';
            boom.frequency.setValueAtTime(92, now);
            boom.frequency.exponentialRampToValueAtTime(20, now + dur * 0.9);
            boomGain.gain.setValueAtTime(Math.min(0.6, 0.38 * scale), now);
            boomGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.9);
            boom.connect(boomGain);
            boomGain.connect(this.ctx.destination);
            boom.start(now);
            boom.stop(now + dur);
        } catch (e) {}
    }

    playMissileLaunch() {
        if (!this.canPlay('missile', 0.2)) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(280, now);
            osc.frequency.exponentialRampToValueAtTime(980, now + 0.55);
            gain.gain.setValueAtTime(0.16, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.62);
        } catch (e) {}
    }

    playRadioAck(kind = 'confirm') {
        if (!this.canPlay('radio_' + kind, 0.07)) return;
        try {
            const now = this.ctx.currentTime;
            const freqs = kind === 'alert' ? [520, 380, 520] :
                          (kind === 'build' ? [440, 660, 880] :
                          (kind === 'liberate' ? [523, 659, 784, 1046] :
                          (kind === 'select' ? [740, 920] : [620, 840])));
            freqs.forEach((f, idx) => {
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.type = 'square';
                osc.frequency.setValueAtTime(f, now + idx * 0.045);
                gain.gain.setValueAtTime(0.065, now + idx * 0.045);
                gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.055);
                osc.connect(gain);
                gain.connect(this.ctx.destination);
                osc.start(now + idx * 0.045);
                osc.stop(now + idx * 0.045 + 0.06);
            });
        } catch (e) {}
    }

    // Dialogue system: one soft Morse element (dot or dash) of a talking character — a sine with a short attack and
    // release (no clicks) through a gentle low-pass, quiet enough to sit under the battle
    playMorseBlip(freq = 620, dur = 0.05) {
        if (!this.canPlay('morse', 0.03)) return;
        try {
            const now = this.ctx.currentTime;
            const o = this.ctx.createOscillator(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
            o.type = 'sine';
            o.frequency.setValueAtTime(freq, now);
            f.type = 'lowpass'; f.frequency.value = 1800;
            g.gain.setValueAtTime(0.0001, now);
            g.gain.linearRampToValueAtTime(0.045, now + 0.006);
            g.gain.setValueAtTime(0.045, now + Math.max(0.008, dur - 0.012));
            g.gain.linearRampToValueAtTime(0.0001, now + dur);
            o.connect(f); f.connect(g); g.connect(this.ctx.destination);
            o.start(now); o.stop(now + dur + 0.02);
        } catch (e) {}
    }

    // Notifications: a new message envelope pops up — a paper flick, then a bright rising three-note chime that cuts
    // through the battle without sounding like a weapon or a radio click
    playNotice() {
        if (!this.canPlay('notice', 0.6)) return;
        try {
            this.noiseBurst(0.07, 'highpass', 5200, 2600, 0.05);
            [[784, 0.05], [1047, 0.15], [1319, 0.25]].forEach(([f, d]) => {
                this.tone('triangle', f, f * 1.004, 0.32, 0.075, d);
                this.tone('sine', f * 2, f * 2, 0.16, 0.022, d);
            });
        } catch (e) {}
    }

    playDismantle() {
        if (!this.canPlay('dismantle', 0.1)) return;
        try {
            const now = this.ctx.currentTime;
            [320, 210, 140].forEach((freq, i) => {
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(freq, now + i * 0.06);
                osc.frequency.exponentialRampToValueAtTime(60, now + i * 0.06 + 0.12);
                gain.gain.setValueAtTime(0.11, now + i * 0.06);
                gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.13);
                osc.connect(gain);
                gain.connect(this.ctx.destination);
                osc.start(now + i * 0.06);
                osc.stop(now + i * 0.06 + 0.14);
            });
        } catch (e) {}
    }

    // V14: train brake screech — louder and higher the harder the train brakes (0..1)
    // V14 fix: ONE continuous brake event per braking period — a thin steel-on-steel wheel squeal (sine partials with a
    // slow wobble, smooth swell and fade, pitch sagging as the train slows) over a low rolling rumble; no harsh
    // sawtooth / square beeps retriggered every frame
    playTrainBrake(intensity = 0.5, duration = 1.5) {
        const i = Math.max(0.15, Math.min(1, intensity));
        if (!this.canPlay('trainbrake', 0.8)) { this.takeAtt(); return; }
        const att = this.takeAtt();
        if (att <= 0.02 || !this.ctx) return;
        try {
            const ctx = this.ctx, now = ctx.currentTime, dur = Math.max(0.5, Math.min(3.5, duration));
            const out = ctx.createGain();
            const peak = (0.018 + 0.03 * i) * att;
            out.gain.setValueAtTime(0.0001, now);
            out.gain.exponentialRampToValueAtTime(peak, now + 0.18);
            out.gain.setValueAtTime(peak, now + dur * 0.55);
            out.gain.exponentialRampToValueAtTime(0.0001, now + dur);
            const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3000; bp.Q.value = 1.2;
            bp.connect(out); out.connect(ctx.destination);
            const base = 2300 + 500 * i + Math.random() * 300;
            const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
            lfo.frequency.value = 5 + Math.random() * 3; lfoGain.gain.value = base * 0.012;
            lfo.connect(lfoGain);
            [[1, 1], [1.5, 0.35], [2.02, 0.18]].forEach(([mul, g]) => {
                const o = ctx.createOscillator(), og = ctx.createGain();
                o.type = 'sine';
                o.frequency.setValueAtTime(base * mul, now);
                o.frequency.linearRampToValueAtTime(base * mul * 0.82, now + dur);
                lfoGain.connect(o.frequency);
                og.gain.value = g;
                o.connect(og); og.connect(bp);
                o.start(now); o.stop(now + dur + 0.05);
            });
            lfo.start(now); lfo.stop(now + dur + 0.05);
            // low wheel / bogie rumble under the squeal
            this.noiseBurst(dur, 'lowpass', 260, 140, 0.05 * att);
        } catch (e) { /* audio unavailable */ }
    }

    // V14 fix: a dull thud when a train at full speed runs someone over
    playTrainHit() {
        if (!this.canPlay('trainhit', 0.12)) { this.takeAtt(); return; }
        const att = this.takeAtt();
        if (att <= 0.02) return;
        try { this.noiseBurst(0.14, 'lowpass', 520, 120, 0.12 * att); this.tone('sine', 110, 55, 0.12, 0.05 * att); } catch (e) { /* audio unavailable */ }
    }

    // owner request (V15): claws on a ballistic shield, a baton landing
    playShieldHit() {
        if (!this.canPlay('shieldhit', 0.09)) { this.takeAtt(); return; }
        const att = this.takeAtt();
        if (att <= 0.02) return;
        try { this.noiseBurst(0.07, 'bandpass', 1500, 500, 0.07 * att); this.tone('triangle', 240, 130, 0.08, 0.045 * att); } catch (e) { /* audio unavailable */ }
    }
    playBaton() {
        if (!this.canPlay('baton', 0.07)) { this.takeAtt(); return; }
        const att = this.takeAtt();
        if (att <= 0.02) return;
        try { this.noiseBurst(0.09, 'lowpass', 900, 180, 0.1 * att); this.tone('sine', 150, 70, 0.08, 0.05 * att); } catch (e) { /* audio unavailable */ }
    }

    // V14 fix: the air brakes release when a train comes to a standstill — a soft falling hiss
    playTrainHiss() {
        if (!this.canPlay('trainhiss', 1.2)) { this.takeAtt(); return; }
        const att = this.takeAtt();
        if (att <= 0.02) return;
        try { this.noiseBurst(0.9, 'highpass', 4200, 1800, 0.045 * att); } catch (e) { /* audio unavailable */ }
    }

    // V14: two-tone horn when a train arrives at a station
    playTrainHorn() {
        if (!this.canPlay('trainhorn', 2.5)) { this.takeAtt(); return; }
        const att = this.takeAtt();
        if (att <= 0.02) return;
        try { this.tone('sawtooth', 311, 305, 0.7, 0.028 * att); this.tone('sawtooth', 370, 362, 0.7, 0.022 * att); } catch (e) { /* audio unavailable */ }
    }

    playGateToggle(opening = true) {
        if (!this.canPlay('gate', 0.15)) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(opening ? 130 : 210, now);
            osc.frequency.linearRampToValueAtTime(opening ? 220 : 115, now + 0.18);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.21);
        } catch (e) {}
    }

    // ===== Update 5: new sound effects =====
    noiseBurst(duration, filterType, freqStart, freqEnd, vol, delay = 0) {
        const now = this.ctx.currentTime + delay;
        const size = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
        const buf = this.ctx.createBuffer(1, size, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < size; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (size * 0.4));
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const f = this.ctx.createBiquadFilter();
        f.type = filterType;
        f.frequency.setValueAtTime(freqStart, now);
        f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vol, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + duration);
        src.connect(f); f.connect(g); g.connect(this.ctx.destination);
        src.start(now);
    }

    tone(type, f0, f1, dur, vol, delay = 0) {
        const now = this.ctx.currentTime + delay;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, now);
        o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
        g.gain.setValueAtTime(vol, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur);
        o.connect(g); g.connect(this.ctx.destination);
        o.start(now); o.stop(now + dur + 0.02);
    }

    playDryFire() {
        if (!this.canPlay('dry', 0.6)) return;
        try { this.tone('square', 1800, 900, 0.03, 0.05); this.tone('square', 1500, 700, 0.03, 0.04, 0.08); } catch (e) {}
    }

    playResupply() {
        if (!this.canPlay('resupply', 0.5)) return;
        try {
            this.noiseBurst(0.08, 'bandpass', 2200, 1200, 0.12);          // crate latch
            this.tone('triangle', 330, 300, 0.12, 0.08, 0.06);            // thunk
            this.noiseBurst(0.06, 'highpass', 4000, 3000, 0.07, 0.16);    // magazine click
        } catch (e) {}
    }

    playRotorTransition(up) {
        if (!this.canPlay('rotor', 0.4)) return;
        try {
            const now = this.ctx.currentTime;
            for (let i = 0; i < 9; i++) {
                const t = i * 0.12;
                const v = up ? 0.04 + i * 0.012 : 0.14 - i * 0.012;
                this.noiseBurst(0.07, 'lowpass', 900, 300, Math.max(0.02, v), t);
            }
            this.tone('sawtooth', up ? 70 : 140, up ? 140 : 60, 1.1, 0.05);
        } catch (e) {}
    }

    playRappel() {
        if (!this.canPlay('rappel', 0.3)) return;
        try { this.noiseBurst(0.45, 'bandpass', 3000, 900, 0.07); } catch (e) {}
    }

    playCrash() {
        if (!this.canPlay('crash', 0.5)) return;
        try {
            this.noiseBurst(0.9, 'lowpass', 500, 60, 0.5);
            this.tone('sine', 120, 30, 0.9, 0.4);
            this.noiseBurst(0.3, 'highpass', 3000, 1500, 0.12, 0.15); // metal shriek
        } catch (e) {}
    }

    // V15: the ground trembles (Burrower): a low rolling rumble; k = strength
    playTremor(k = 1) {
        if (!this.canPlay('tremor', 0.25)) { this.takeAtt(); return; }
        const att = this.takeAtt() * Math.min(1.5, k);
        if (att <= 0.02) return;
        try { this.noiseBurst(0.7, 'lowpass', 170, 60, 0.2 * att); this.tone('sine', 52, 30, 0.6, 0.11 * att); if (k > 1) this.noiseBurst(0.35, 'bandpass', 900, 260, 0.12 * att, 0.05); } catch (e) { /* audio unavailable */ }
    }

    // V15: the Alpha — a deep, long roar (dying: falling away)
    // Graphics overhaul (atmosphere.js): a rolling thunderclap (k ≈ loudness 0.5–1.6) and a looping rain bed whose
    // level follows the weather (0 = silent; the loop is created once, on the first rain)
    playThunder(k = 1) {
        if (!this.canPlay('thunder', 1.5)) return;
        const v = Math.max(0.2, Math.min(1.6, k));
        try {
            this.noiseBurst(0.18, 'highpass', 2400, 900, 0.07 * v);
            this.noiseBurst(2.6, 'lowpass', 420, 45, 0.24 * v, 0.05);
            this.noiseBurst(1.8, 'lowpass', 260, 40, 0.16 * v, 0.6);
            this.tone('sine', 48, 26, 2.2, 0.08 * v, 0.1);
        } catch (e) { /* audio unavailable */ }
    }

    setRainLevel(level) {
        const want = this.muted ? 0 : Math.max(0, Math.min(1, level)) * 0.05;
        if (!this._rain) {
            if (want <= 0.001 || !this.ctx) return;
            try {
                const len = Math.floor(this.ctx.sampleRate * 2), buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
                for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
                const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
                const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1600; f.Q.value = 0.5;
                const g = this.ctx.createGain(); g.gain.value = 0;
                src.connect(f); f.connect(g); g.connect(this.ctx.destination); src.start();
                this._rain = { g, level: 0 };
            } catch (e) { this._rain = null; return; }
        }
        if (Math.abs(this._rain.level - want) < 0.002) return;
        this._rain.level = want;
        try { this._rain.g.gain.setTargetAtTime(want, this.ctx.currentTime, 0.8); } catch (e) { /* ignore */ }
    }

    playAlphaRoar(dying = false) {
        if (!this.canPlay('alpharoar', 1)) { this.takeAtt(); return; }
        const att = this.takeAtt();
        if (att <= 0.02) return;
        try {
            this.tone('sawtooth', dying ? 150 : 92, dying ? 34 : 64, 1.1, 0.075 * att);
            this.tone('sawtooth', dying ? 157 : 97, dying ? 31 : 58, 1.1, 0.06 * att, 0.03);
            this.noiseBurst(1.0, 'bandpass', dying ? 700 : 420, 180, 0.09 * att);
        } catch (e) { /* audio unavailable */ }
    }

    playConstruction() {
        if (!this.canPlay('construct', 0.3)) return;
        try { for (let i = 0; i < 3; i++) this.tone('square', 520, 260, 0.05, 0.06, i * 0.11); this.noiseBurst(0.1, 'bandpass', 1500, 800, 0.06, 0.05); } catch (e) {}
    }

    playEngine() {
        if (!this.canPlay('engine', 0.8)) return;
        try { this.tone('sawtooth', 55, 95, 0.5, 0.07); this.noiseBurst(0.5, 'lowpass', 400, 150, 0.06); } catch (e) {}
    }

    playLaunchWhoosh(heavy) {
        const att = this.takeAtt();
        if (att < 0.06 || !this.canPlay('whoosh', 0.09)) return;
        try { this.noiseBurst(heavy ? 0.6 : 0.35, 'bandpass', 600, 2400, 0.12 * att); } catch (e) {}
    }

    playBombWhistle() {
        const att = this.takeAtt();
        if (att < 0.06 || !this.canPlay('whistle', 0.4)) return;
        try { this.tone('sine', 1400, 500, 0.5, 0.06 * att); } catch (e) {}
    }

    // V11.7: High Energy Laser Turret pulse — a short, quiet electric zap
    playLaserZap() {
        const att = this.takeAtt();
        if (att < 0.06 || !this.canPlay('laser', 0.12)) return;
        try { this.tone('sawtooth', 2400, 900, 0.07, 0.035 * att); this.noiseBurst(0.05, 'highpass', 5000, 3500, 0.03 * att); } catch (e) {}
    }

    playFlame() {
        const att = this.takeAtt();
        if (att < 0.06 || !this.canPlay('flame', 0.15)) return;
        try { this.noiseBurst(0.25, 'lowpass', 900, 300, 0.16 * att); } catch (e) {}
    }

    playZombieGroan() {
        if (!this.canPlay('groan', 1.4)) return;
        try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(98 + Math.random() * 25, now);
            osc.frequency.linearRampToValueAtTime(62, now + 0.38);
            gain.gain.setValueAtTime(0.055, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.42);
        } catch (e) {}
    }

    // V11: A-10 fly-by — a turbofan whine that swells, passes with a doppler drop and fades (about 5 s, global)
    playJetFlyby() {
        if (!this.canPlay('jet', 1.5)) return;
        try {
            const now = this.ctx.currentTime, dur = 5.2;
            // roaring fan noise with a sweeping band-pass (approach brightens, pass darkens)
            const size = Math.floor(this.ctx.sampleRate * dur);
            const buf = this.ctx.createBuffer(1, size, this.ctx.sampleRate);
            const d = buf.getChannelData(0);
            for (let i = 0; i < size; i++) d[i] = (Math.random() * 2 - 1);
            const src = this.ctx.createBufferSource(); src.buffer = buf;
            const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
            f.frequency.setValueAtTime(380, now); f.frequency.exponentialRampToValueAtTime(1900, now + 1.7); f.frequency.exponentialRampToValueAtTime(420, now + 3.4); f.frequency.exponentialRampToValueAtTime(220, now + dur);
            const g = this.ctx.createGain();
            g.gain.setValueAtTime(0.004, now); g.gain.exponentialRampToValueAtTime(0.16, now + 1.6); g.gain.setValueAtTime(0.16, now + 2.0); g.gain.exponentialRampToValueAtTime(0.03, now + 3.6); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
            src.connect(f); f.connect(g); g.connect(this.ctx.destination); src.start(now); src.stop(now + dur);
            // turbine whine: two detuned sawtooths with a doppler pitch drop at the pass
            for (const [f0, f1, f2, v] of [[170, 290, 120, 0.05], [255, 430, 180, 0.03]]) {
                const o = this.ctx.createOscillator(), og = this.ctx.createGain();
                o.type = 'sawtooth';
                o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(f1, now + 1.8); o.frequency.setValueAtTime(f1, now + 2.1); o.frequency.exponentialRampToValueAtTime(f2, now + 3.2); o.frequency.exponentialRampToValueAtTime(f2 * 0.7, now + dur);
                og.gain.setValueAtTime(0.002, now); og.gain.exponentialRampToValueAtTime(v, now + 1.7); og.gain.setValueAtTime(v, now + 2.2); og.gain.exponentialRampToValueAtTime(0.001, now + dur);
                const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
                o.connect(lp); lp.connect(og); og.connect(this.ctx.destination); o.start(now); o.stop(now + dur);
            }
        } catch (e) {}
    }

    // owner request (V15): the Paratrooper Flare's own sounds (it used the A-10 fly-by). The flare hisses alight, then a
    // four-engine turboprop transport drones in, passes overhead after `over` s and fades: beating propeller hum, no jet
    // whine — and every canopy opens with a soft "whump" (playChute)
    playTransportFlyover(over = 5) {
        if (!this.canPlay('transport', 1.5)) return;
        try {
            const now = this.ctx.currentTime, end = now + over * 2;
            this.noiseBurst(1.3, 'highpass', 3200, 5200, 0.05);   // flare
            const g = this.ctx.createGain(), lp = this.ctx.createBiquadFilter();
            lp.type = 'lowpass'; lp.frequency.setValueAtTime(240, now); lp.frequency.exponentialRampToValueAtTime(900, now + over); lp.frequency.exponentialRampToValueAtTime(200, end);
            g.gain.setValueAtTime(0.004, now); g.gain.exponentialRampToValueAtTime(0.17, now + over); g.gain.exponentialRampToValueAtTime(0.001, end);
            lp.connect(g); g.connect(this.ctx.destination);
            // blade-pass tones of the four propellers, slightly out of step: the slow beat of a heavy prop aircraft
            for (const [f, v] of [[68, 0.5], [69.3, 0.5], [70.1, 0.4], [137, 0.22], [206, 0.1]]) {
                const o = this.ctx.createOscillator(), og = this.ctx.createGain();
                o.type = 'sawtooth'; og.gain.value = v;
                o.frequency.setValueAtTime(f * 1.05, now); o.frequency.setValueAtTime(f * 1.05, now + over * 0.8); o.frequency.exponentialRampToValueAtTime(f * 0.93, now + over * 1.25);
                o.connect(og); og.connect(lp); o.start(now); o.stop(end);
            }
        } catch (e) {}
    }

    playChute() {
        const att = this.takeAtt();
        if (att < 0.06 || !this.canPlay('chute', 0.14)) return;
        try { this.noiseBurst(0.24, 'lowpass', 900, 180, 0.13 * att); this.tone('sine', 120, 55, 0.16, 0.06 * att); } catch (e) {}
    }

    // V11: GAU-8 Avenger burst — ~65 rounds/s pulses of noise + a 65 Hz fundamental, low-passed (the "BRRRT"), with
    // the echo that reaches the ground after the burst
    playGau8() {
        const att = this.takeAtt();
        if (att < 0.05 || !this.canPlay('gau8', 0.5)) return;
        try {
            const now = this.ctx.currentTime, dur = 1.35, rate = 65;
            const sr = this.ctx.sampleRate, size = Math.floor(sr * dur);
            const buf = this.ctx.createBuffer(1, size, sr);
            const d = buf.getChannelData(0);
            for (let i = 0; i < size; i++) {
                const t = i / sr, ph = (t * rate) % 1;
                const pulse = ph < 0.42 ? Math.exp(-ph * 9) : 0.08;                  // sharp per-round transient
                const env = Math.min(1, t * 18) * (t > dur - 0.25 ? (dur - t) / 0.25 : 1);
                d[i] = ((Math.random() * 2 - 1) * 0.75 + Math.sin(2 * Math.PI * rate * t) * 0.6 + Math.sin(2 * Math.PI * rate * 2 * t) * 0.25) * pulse * env;
            }
            const src = this.ctx.createBufferSource(); src.buffer = buf;
            const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1500; f.Q.value = 0.7;
            const g = this.ctx.createGain(); g.gain.value = Math.min(0.5, 0.42 * att);
            src.connect(f); f.connect(g); g.connect(this.ctx.destination); src.start(now);
            // rolling echo off the city after the burst
            this.noiseBurst(0.9, 'lowpass', 500, 120, 0.09 * att, dur - 0.1);
            this.tone('sine', 60, 38, 0.8, 0.12 * att, dur - 0.15);
        } catch (e) {}
    }
}

const sfx = new TacticalSoundEngine();
