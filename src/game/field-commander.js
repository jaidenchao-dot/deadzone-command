'use strict';
// Owner request (V15 small additions — "a new unit called the commander in the barracks"): the FIELD COMMANDER.
// ---------------------------------------------------------------------------------------------------------------
// • Trained at the Barracks [C] (UNIT_DEFS.commander). An ordinary infantry soldier (pistol, rank, morale, orders,
//   transports …) with two extras:
// • COMMAND AURA (passive, COMMANDER.radius ≈ 9 tiles): every OTHER player soldier near a commander that is not
//   panicking hits a bit harder (× COMMANDER.dmg), aims a bit truer (+ COMMANDER.acc), reacts faster
//   (× COMMANDER.react), settles at a higher morale (+ COMMANDER.morEq) and gains morale at a steady
//   COMMANDER.morRate per second. Several commanders do not stack. Detection rides on the soldier's own morale scan
//   (vetMoraleTick, every 0.5 s — veterancy-morale.js): `u._cmdUntil` / `u._cmdId`, so a shot costs nothing extra.
//   Works with Settings → TROOP MORALE off too (then only the combat bonuses apply).
// • RALLY [G] (active, COMMANDER.rallyCd = 3 minutes, `c.rallyAt` saved): every player soldier within the aura —
//   the commander included — goes to at least COMMANDER.rallyMorale (90) morale; panicking soldiers stop panicking
//   at once and obey orders again. Needs the commander on the ground and in control of himself.
// • Infantry only (category 'unit'), like veterancy & morale: vehicles, aircraft and turrets have no morale or rank.
const COMMANDER = {
    radius: 300,        // px — command aura & RALLY range (rifle range 185, soldier vision ~270)
    dmg: 1.10,          // × damage of soldiers in the aura
    acc: 0.05,          // + marksmanship (hit chance)
    react: 0.85,        // × reaction time
    morEq: 10,          // + to the morale level the soldier settles at
    morRate: 2,         // morale per second, steadily, while in the aura
    stay: 0.8,          // s the aura lasts after the last scan that saw the commander (scans every 0.5 s)
    rallyCd: 180,       // s
    rallyMorale: 90,
    startRank: 5,       // owner request (V15 fixes): a new Field Commander is a Veteran (rank 5 of 7)
    fx: 1.4,            // s of the RALLY shock-ring
    // owner request (V15 additions — "the commander themselves should rarely desert"): a commander (Field Commander or
    // HAVOC Commander) keeps his nerve: higher morale level, a third of the shocks, slower fall, panics only below 8
    resolve: { eq: 22, shock: 0.35, fall: 0.5, panicAt: 6 }   // V15 balance: 8 -> 6 (ordinary soldiers now panic below 15, was 22)
};

defineGameMethods({
    // owner request (V15 fixes — "Make the commander start off with veterancy at stage 5"): a new Field Commander is
    // a Veteran (rank 5 of 7: its XP, HP and damage multipliers); one from an older save below that is raised on load
    commanderStartRank(u) {
        if (!u || u.type !== 'commander' || u.category !== 'unit') return;
        const v = this.vetOf(u), L = VET_LEVELS[COMMANDER.startRank - 1];
        if (v.lv >= L.lv) return;
        v.lv = L.lv; v.xp = Math.max(v.xp || 0, L.xp);
        this.vetSyncHp(u, false);   // the extra max HP comes as health (a new commander stays at full health)
    },
    isFieldCommander(e) { return !!e && e.type === 'commander' && e.faction === 'player' && e.category === 'unit' && !e._removed && e.hp > 0; },

    // the aura on a soldier right now (null = none). Refreshed by the soldier's morale scan.
    cmdAura(u) { return u && u._cmdUntil > this.elapsedTime ? COMMANDER : null; },

    // owner request (V15 additions): the HAVOC Commander gives the same command aura (no RALLY — G is his stimulant)
    isCommanderUnit(c) { return !!c && (c.type === 'commander' || c.havoc === 'commander') && c.category === 'unit' && c.faction === 'player'; },
    // the commander's own steadiness (null for everyone else)
    cmdResolve(u) { return this.isCommanderUnit(u) ? COMMANDER.resolve : null; },

    // from vetMoraleTick's scan: may commander `c` (at distance d) inspire soldier `u`?
    cmdInspires(c, u, d) { return c !== u && this.isCommanderUnit(c) && c.hp > 0 && !c.panic && d <= COMMANDER.radius; },

    commanderRallyLeft(c) {
        if (!c || typeof c.rallyAt !== 'number') return 0;
        return Math.max(0, c.rallyAt + COMMANDER.rallyCd - this.elapsedTime);
    },
    // why RALLY cannot be used now ('' = it can)
    commanderRallyBlock(c) {
        if (!this.isFieldCommander(c)) return 'NO COMMANDER';
        if (!this.moraleOn()) return 'TROOP MORALE IS OFF (SETTINGS)';
        if (!this.entities.includes(c)) return 'NOT ON THE GROUND';
        if (c.panic) return 'THE COMMANDER IS PANICKING';
        const left = this.commanderRallyLeft(c);
        if (left > 0) return 'READY IN ' + this.formatClock(left);
        return '';
    },

    commanderRally(c) {
        const why = this.commanderRallyBlock(c);
        if (why) { sfx.playRadioAck('alert'); this.showRadio(`📣 RALLY UNAVAILABLE — ${why}.`); return false; }
        let n = 0, freed = 0;
        this.forEachInRadius(c.x, c.y, COMMANDER.radius, (e) => {
            if (!this.vetEligible(e) || e._removed || !(e.hp > 0)) return;
            if (Math.hypot(e.x - c.x, e.y - c.y) > COMMANDER.radius) return;
            if (e.panic) { delete e.panic; freed++; }
            e.mor = Math.max(typeof e.mor === 'number' ? e.mor : 0, COMMANDER.rallyMorale);
            n++;
        });
        c.rallyAt = this.elapsedTime;
        c._rallyFx = this.elapsedTime;
        sfx.playRadioAck('confirm');
        this.showRadio(`📣 ${c.name.toUpperCase()}: "ON ME! HOLD THE LINE!" — ${n} SOLDIER${n === 1 ? '' : 'S'} RALLIED TO ${COMMANDER.rallyMorale} MORALE${freed ? `, ${freed} BACK FROM PANIC` : ''}.`);
        this.updateSelectionUI();
        this.updateCommandGrid();
        return true;
    },

    // ------------------------------------------------------------------ interface -------------------------------
    commanderCommandSlots(selected, place) {
        const cmds = selected.filter(e => this.isFieldCommander(e));
        if (!cmds.length) return;
        const ready = cmds.filter(c => !this.commanderRallyBlock(c));
        const first = cmds.slice().sort((a, b) => this.commanderRallyLeft(a) - this.commanderRallyLeft(b))[0];
        const left = this.commanderRallyLeft(first);
        place(8, {
            icon: left > 0 ? 'cooldown' : 'cmd_rally', cat: 'combat', hotkey: 'G',
            label: ready.length ? (cmds.length > 1 ? `RALLY ${ready.length}/${cmds.length}` : 'RALLY') : (left > 0 ? `RALLY ${this.formatClock(left)}` : 'RALLY'),
            cooldown: ready.length ? 0 : left / COMMANDER.rallyCd,
            title: 'Rally the Troops',
            cost: () => { const w = this.commanderRallyBlock(first); return w ? w : `Every soldier within ~${Math.round(COMMANDER.radius / TILE_SIZE)} tiles → ${COMMANDER.rallyMorale} morale · ${COMMANDER.rallyCd / 60}-minute cooldown`; },
            desc: `The commander calls his troops together: every soldier within his command aura (himself included) goes to at least ${COMMANDER.rallyMorale} morale, and panicking soldiers pull themselves together at once and follow orders again. ${COMMANDER.rallyCd / 60}-minute cooldown per commander.`,
            disabled: ready.length === 0,
            action: () => { for (const c of ready) this.commanderRally(c); }
        });
    },
    commanderGridSig(e) {
        if (!e || e.type !== 'commander') return '';
        return 'C' + Math.ceil(this.commanderRallyLeft(e)) + (e.panic ? 'p' : '') + (this.moraleOn() ? '' : 'm');
    },

    // selection card lines: the commander's own aura / RALLY, and a soldier inside an aura
    commanderStatusParts(ent) {
        if (!this.vetEligible(ent)) return [];
        const parts = [];
        if (ent.havoc === 'commander') {
            parts.push(`<span class="cmp" style="color:#f2cc60">★ COMMAND AURA</span>`);
            parts.push(`<span class="xd" style="color:#f2cc60">★ COMMAND AURA ~${Math.round(COMMANDER.radius / TILE_SIZE)} TILES: +${Math.round((COMMANDER.dmg - 1) * 100)}% DMG · +${Math.round(COMMANDER.acc * 100)}% AIM · ${Math.round((1 - COMMANDER.react) * 100)}% FASTER REACTIONS · +${COMMANDER.morRate} MORALE/s</span>`);
            if (this.cmdAura(ent)) parts.push(`<span class="xd" style="color:#f2cc60">★ ANOTHER COMMANDER NEAR (+${Math.round((COMMANDER.dmg - 1) * 100)}% DMG)</span>`);
        } else if (ent.type === 'commander') {
            const w = this.commanderRallyBlock(ent);
            parts.push(`<span class="cmp" style="color:#f2cc60">★ RALLY ${w ? w.replace('READY IN ', '') : 'READY'}</span>`);
            parts.push(`<span class="xd" style="color:#f2cc60">★ COMMAND AURA ~${Math.round(COMMANDER.radius / TILE_SIZE)} TILES: +${Math.round((COMMANDER.dmg - 1) * 100)}% DMG · +${Math.round(COMMANDER.acc * 100)}% AIM · ${Math.round((1 - COMMANDER.react) * 100)}% FASTER REACTIONS · +${COMMANDER.morRate} MORALE/s · RALLY ${w || 'READY'}</span>`);
        } else if (this.cmdAura(ent)) {
            parts.push(`<span style="color:#f2cc60">★ COMMANDER NEAR (+${Math.round((COMMANDER.dmg - 1) * 100)}% DMG)</span>`);
        }
        return parts;
    },

    // world overlay: the aura ring of a selected commander, the RALLY shock-ring
    renderCommanderAura(ctx, ent, isSelected) {
        if (!this.isCommanderUnit(ent)) return;
        const z = this.cam.zoom || 1;
        if (isSelected && this.overlayOn('cmdaura')) {
            ctx.save();
            ctx.strokeStyle = 'rgba(242, 204, 96, 0.55)';
            ctx.lineWidth = 1.5 / z;
            ctx.setLineDash([8 / z, 6 / z]);
            ctx.lineDashOffset = -this.elapsedTime * 12 / z;
            ctx.beginPath(); ctx.arc(ent.x, ent.y, COMMANDER.radius, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(242, 204, 96, 0.05)';
            ctx.fill();
            ctx.restore();
        }
        if (typeof ent._rallyFx === 'number') {
            const k = (this.elapsedTime - ent._rallyFx) / COMMANDER.fx;
            if (k < 0 || k >= 1) { delete ent._rallyFx; return; }
            ctx.save();
            ctx.strokeStyle = `rgba(255, 214, 102, ${(1 - k) * 0.9})`;
            ctx.lineWidth = (4 * (1 - k) + 1) / z;
            ctx.beginPath(); ctx.arc(ent.x, ent.y, COMMANDER.radius * (0.15 + 0.85 * k), 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
        }
    }
});
