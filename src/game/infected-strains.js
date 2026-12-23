'use strict';
// Infected strains (owner checklist "Revamp zombie mutation and zombie type progression"; still V15, code tagged
// `// Infected strains`)
// ---------------------------------------------------------------------------------------------------------------
// "I don't want the player to experience every single zombie type from the start of the game. It's gotta be a slow
// introduction of new types, like how over time the zombies mutate."
//
// A new game starts with only the BASE strains (Infected Citizens and Feral Runners). Every other type EMERGES at its
// time in STRAIN_PLAN (game minutes, `elapsedTime`). Until then it cannot appear anywhere: every place that picks a
// type for a NEW infected asks `strainType(type)` (locked → its STRAIN_FALLBACK, e.g. a Spitter becomes a walker) —
// starting packs, the ambient infestation, hive guards, hive births, New Jersey, risen soldiers — and the surge mixes
// / mutant births / Alpha rolls ask `strainOpen(type)` on top of their old wave rules. When a strain emerges, a share
// of the ordinary infected that nobody is watching MUTATE into it in place (`mutateInfected`), so the new type shows
// up around the city and not only at the hives; from then on it is born, marches in surges and grows more common
// with every surge (`strainBoost`, the old unlock-wave growth re-anchored on the emergence).
// The first time the player's forces SEE a type (real fog — a unit, vehicle or building has it in sight), an
// important notification arrives (notifications.js, topic 'infected') with what it is and how to fight it.
// State `this.strains = { v, emerged: { type: { t, w } }, seen: { type: time } }` is saved. Older saves (and the test
// harness' `clearWorldUpdate()`) know every strain already: nothing is locked, no notification.
// A tuning change = the numbers in STRAIN_PLAN; a new infected type = one STRAIN_PLAN line + STRAIN_FALLBACK + STRAIN_INFO.

const STRAIN_BASE = ['walker', 'runner'];
// at: game minutes after the start; mutate: share of the unwatched `from` infected that turn into it on emergence
// owner request (V15 balance): one new strain every 8 minutes (the gaps used to be 4–6 minutes: 5, 9, 13 … 42)
const STRAIN_GAP = 8;
const STRAIN_PLAN = [
    { type: 'spitter',     at: 1 * STRAIN_GAP, mutate: 0.07,  from: 'walker' },
    { type: 'bloater',     at: 2 * STRAIN_GAP, mutate: 0.025, from: 'walker' },
    { type: 'brute',       at: 3 * STRAIN_GAP, mutate: 0.035, from: 'walker' },
    { type: 'climber',     at: 4 * STRAIN_GAP, mutate: 0.04,  from: 'runner' },
    { type: 'stalker',     at: 5 * STRAIN_GAP, mutate: 0.06,  from: 'runner' },
    { type: 'screamer',    at: 6 * STRAIN_GAP, mutate: 0.012, from: 'walker' },
    { type: 'burrower',    at: 7 * STRAIN_GAP, mutate: 0.01,  from: 'walker' },
    { type: 'alpha',       at: 8 * STRAIN_GAP, mutate: 0 },     // leads surges / is born asleep (alpha-horde.js rolls), never a mutation
    { type: 'abomination', at: 9 * STRAIN_GAP, mutate: 0 }      // surges only
];
// what a locked type is replaced by (followed until an emerged strain is reached; walkers always exist)
const STRAIN_FALLBACK = { spitter: 'walker', bloater: 'walker', brute: 'walker', climber: 'runner', stalker: 'runner', screamer: 'walker', burrower: 'walker', alpha: 'brute', abomination: 'brute', runner: 'walker' };
const STRAINS = { tick: 0.5, sweepMax: 240, growth: 0.25 };
// the briefing a first sighting brings (word = the envelope's gist)
const STRAIN_INFO = {
    walker:      'Infected citizens: slow, but there are thousands of them. Any weapon works — never let them surround a soldier.',
    runner:      'Fast and fragile. Runners reach your lines first; keep troops together and the guns facing out.',
    spitter:     'Lobs acid from up to 175 px over walls and lines; the splash hurts groups and leaves poison puddles, and it can hit low-flying aircraft. Kill it before it gets into range.',
    bloater:     'Slow and tough — and it BURSTS when it dies, hurting everything around it. Kill it at range, away from your troops and walls.',
    brute:       'A Mutant Juggernaut: 460 HP and crushing blows. Small arms barely slow it — focus fire with heavy machine guns, snipers, armour or turrets.',
    climber:     'Scales walls, gates and buildings to drop INSIDE your defences. Keep a few troops or turrets covering the inner side of the walls.',
    stalker:     'The fastest infected there is, and it hits hard and often. Shotguns, machine guns and Minigun turrets stop it best.',
    screamer:    'Its howl drives every infected nearby into a frenzy. Kill it first, before the pack around it charges.',
    burrower:    'Digs under your fortifications and surfaces inside the base. When the ground trembles, get troops to the warning marker.',
    alpha:       'A horde leader (680 HP). It plans the attack around your guns and goes for weak spots. Kill it and its horde falls apart.',
    abomination: '1,450 HP of armoured flesh with an area smash. Bring artillery, armour, HAVOC — and keep infantry out of its reach.'
};

defineGameMethods({
    // ================================================================== state ===================================
    resetStrains() {
        const emerged = {}, seen = {};
        for (const t of STRAIN_BASE) { emerged[t] = { t: 0, w: 1 }; seen[t] = 0; }
        this.strains = { v: 1, emerged, seen };
        this._strainT = 0;
    },
    // every strain known (older saves, the test harness' clean world): nothing locked, nothing announced
    strainsAllKnown() {
        const emerged = {}, seen = {};
        for (const t of Object.keys(ZOMBIE_DEFS)) { emerged[t] = { t: -1, w: 1 }; seen[t] = -1; }
        this.strains = { v: 1, emerged, seen };
        this._strainT = 0;
    },
    strainsAfterLoad(missing) {
        const S = this.strains;
        if (missing || !S || typeof S !== 'object' || !S.emerged || !S.seen) { this.strainsAllKnown(); return; }
        for (const t of STRAIN_BASE) if (!S.emerged[t]) S.emerged[t] = { t: 0, w: 1 };
        this._strainT = 0;
    },

    // ================================================================== queries =================================
    // may this type exist yet? (no state = never blocks)
    strainOpen(type) {
        const S = this.strains;
        return !S || !S.emerged || !!S.emerged[type];
    },
    // the type a NEW infected of `type` really is right now (a locked strain falls back to an older one)
    strainType(type) {
        let t = type, guard = 0;
        while (t && !this.strainOpen(t) && guard++ < 8) t = STRAIN_FALLBACK[t] || 'walker';
        return ZOMBIE_DEFS[t] ? t : 'walker';
    },
    // how much more common a late mutation (a type with an unlock wave) is in the surge mixes: +25% per surge since it
    // emerged (was: since its unlock wave — the same growth, just started later); the early types keep their weights
    strainBoost(type, w) {
        const e = this.strains && this.strains.emerged && this.strains.emerged[type];
        const unlock = ZOMBIE_DEFS[type] && ZOMBIE_DEFS[type].unlockWave;
        if (!unlock) return 1;
        const from = e && e.t > 0 ? Math.max(e.w || 1, unlock) : unlock;
        return 1 + Math.max(0, w - from) * STRAINS.growth;
    },
    // the next strain to emerge (null = all of them are out)
    nextStrain() {
        return STRAIN_PLAN.find(p => !this.strainOpen(p.type)) || null;
    },

    // ================================================================== per-frame (0.5 s ticks) =================
    updateStrains(dt) {
        if (!this.strains) this.strainsAfterLoad(true);
        this._strainT = (this._strainT || 0) - dt;
        if (this._strainT > 0) return;
        this._strainT = STRAINS.tick;
        const min = (this.elapsedTime || 0) / 60;
        for (const p of STRAIN_PLAN) if (!this.strainOpen(p.type) && min >= p.at) this.emergeStrain(p.type);
        this.checkStrainSightings();
    },
    // a strain emerges: from now on it is born / marches; part of the unwatched infected mutate into it right away
    emergeStrain(type, quiet = false) {
        if (!ZOMBIE_DEFS[type] || this.strainOpen(type)) return 0;
        this.strains.emerged[type] = { t: Math.max(0.001, this.elapsedTime || 0), w: this.surgeWave || 1 };
        const p = STRAIN_PLAN.find(q => q.type === type);
        return !quiet && p && p.mutate > 0 ? this.mutateInfected(type, p.from, p.mutate) : 0;
    },
    // developer cheat: the next strain emerges now
    forceNextStrain() {
        const p = this.nextStrain();
        if (!p) { this.showRadio('🧬 EVERY INFECTED STRAIN HAS ALREADY EMERGED.'); return null; }
        const n = this.emergeStrain(p.type);
        this.showRadio(`🧬 MUTATION (CHEAT MENU): ${ZOMBIE_DEFS[p.type].name.toUpperCase()} HAS EMERGED${n ? ` — ${n} INFECTED MUTATED OUT OF SIGHT` : ''}.`);
        return p.type;
    },
    // a share of the ordinary infected nobody is watching (not marching, not hunting) turns into the new strain
    mutateInfected(type, from, share) {
        const pool = [];
        for (const z of this.entities) {
            if (z.category !== 'zombie' || z.type !== from || z._removed || !(z.hp > 0)) continue;
            if (z.waveGroupId || z.targetId || z.attackHq || z.heliId || z.climb || z.topWall || z.roof) continue;
            if (this.isEntityVisible(z, true)) continue;
            pool.push(z);
        }
        const n = Math.min(STRAINS.sweepMax, Math.round(pool.length * share));
        for (let i = 0; i < n; i++) {
            const j = i + Math.floor(Math.random() * (pool.length - i));
            [pool[i], pool[j]] = [pool[j], pool[i]];
            this.mutateZombie(pool[i], type);
        }
        return n;
    },
    // in place (same id, same spot): the new body's stats, the wound kept in proportion
    mutateZombie(z, type) {
        const def = ZOMBIE_DEFS[type];
        if (!def) return;
        const f = z.maxHp > 0 ? Math.max(0.05, Math.min(1, z.hp / z.maxHp)) : 1;
        z.type = type; z.name = def.name; z.radius = def.radius;
        z.maxHp = def.hp; z.hp = Math.max(1, Math.round(def.hp * f));
        z.speed = def.speed; z.damage = def.damage; z.range = def.range; z.fireRate = def.fireRate;
        z.splash = def.splash || 0; z.scrapReward = def.scrapReward;
        z.cooldown = 0;
        z.esc = 0;   // a HAVOC escalation (havoc.js) is applied again to the new body
    },

    // cheat menu row: NEXT MUTATION (the next strain emerges now, with its mutation sweep)
    buildStrainCheatRow(rows) {
        const row = document.createElement('div');
        row.className = 'cheat-row cheat-strains';
        row.innerHTML = '<div><span class="set-label">🧬 NEXT MUTATION</span><span class="set-help" id="cheat-strain-help"></span></div>';
        const b = document.createElement('button');
        b.className = 'cheat-ev-btn'; b.id = 'cheat-strain-go'; b.textContent = 'EMERGE';
        b.title = 'The next infected strain emerges now (some unwatched infected mutate into it)';
        b.addEventListener('click', () => { if (this.running) { this.forceNextStrain(); this.refreshStrainCheatRow(); } });
        row.appendChild(b);
        rows.appendChild(row);
    },
    refreshStrainCheatRow() {
        const help = document.getElementById('cheat-strain-help');
        if (!help) return;
        const p = this.running ? this.nextStrain() : null;
        help.textContent = !this.running ? 'New infected types emerge over time. Start a game to use this.'
            : (p ? `New infected types emerge over time. Next: ${ZOMBIE_DEFS[p.type].name} (due at ${p.at} min of game time).` : 'Every infected strain has emerged.');
        const b = document.getElementById('cheat-strain-go');
        if (b) b.disabled = !p;
    },

    // ================================================================== first sightings =========================
    checkStrainSightings() {
        const S = this.strains;
        if (!S || !S.seen || !this.running) return;
        let want = null;
        for (const t of Object.keys(ZOMBIE_DEFS)) if (!(t in S.seen)) (want || (want = new Set())).add(t);
        if (!want) return;
        for (const z of this.entities) {
            if (z.category !== 'zombie' || !want.has(z.type) || z._removed || !(z.hp > 0)) continue;
            if (!this.isEntityVisible(z, true)) continue;   // the real fog: something of the player's has it in sight
            want.delete(z.type);
            S.seen[z.type] = this.elapsedTime || 0;
            this.onStrainSpotted(z);
            if (!want.size) break;
        }
    },
    onStrainSpotted(z) {
        const def = ZOMBIE_DEFS[z.type];
        this.showRadio(`☣ NEW INFECTED SPOTTED: ${def.name.toUpperCase()} AT ${this.formatGrid(z.x, z.y)} — NEW MESSAGE (BOTTOM RIGHT).`);
        this.notify({
            topic: 'infected', key: 'strain_' + z.type,
            title: def.name.toUpperCase(),
            text: STRAIN_INFO[z.type] || '',
            sub: `First contact at ${this.formatGrid(z.x, z.y)} · ${Math.round(def.hp)} HP · ${def.range > 60 ? 'ranged' : 'melee'}`,
            x: z.x, y: z.y, follow: z.id, sprite: z.type
        });
    }
});
