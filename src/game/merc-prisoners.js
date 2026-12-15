'use strict';
// V14 (prisoners): SURVIVOR PRISONERS held by rogue mercenaries.
//
// Every mercenary site generated in a NEW game holds captive survivors in prisoner pens (`mpen`, an ordinary
// mercenary structure: 1200 HP, attackable, not solid): outposts a few (2–3), fortresses more (4–6), communities the
// most (6–9), at most 4 per pen. Captives are ordinary survivor entities with `captive: true` and `penId`: they stand
// in the pen, never fight and are never anybody's target (blasts still hurt them).
// RESCUE: a pen opens when one of your units / vehicles reaches it (within PRISONERS.freeR) while no living mercenary
// is within PRISONERS.guardR of it — or at once when the pen is destroyed. Freed captives join your command exactly
// like rescued rooftop survivors (`convertSurvivorGroup`: surv_* units, Return to HQ, abilities, population).
// Saved as plain state (entity fields + `camp.prisoners`); a site is stocked ONCE (`camp.prisonersMade`) and never
// restocked; saves from before this update get no prisoners retroactively.

const PRISONERS = {
    outpost: [2, 3], fortress: [4, 6], community: [6, 9],
    penCap: 4,          // captives per pen
    freeR: 70,          // px: a player unit this close to the pen opens it ...
    guardR: 300,        // ... when no living mercenary is within this radius of the pen
    msgGap: 8
};

Object.assign(MERC_STRUCT_DEFS, {
    mpen: { name: 'Prisoner Pen', hp: 1200, radius: 26, size: 64,
        desc: 'Chain-link pen where the mercenaries hold captured survivors. Clear the guards and send a unit to it to free them (or destroy it — they run out).' }
});

defineGameMethods({
    // deterministic per camp (the game RNG is untouched — generation elsewhere stays identical)
    prisonerRng(seed) {
        let s = (seed * 2654435761) >>> 0 || 1;
        return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    },
    // a free 2x2 spot inside the site (tile-corner centre), away from the stronghold; null if none
    findPenSpot(camp, R, rnd) {
        const T = TILE_SIZE, c0 = Math.floor(camp.x / T), r0 = Math.floor(camp.y / T);
        const cand = [];
        for (let dc = -(R - 2); dc <= R - 1; dc++) for (let dr = -(R - 2); dr <= R - 1; dr++) {
            const cx = c0 + dc, cy = r0 + dr;   // pen centre = corner between tiles (cx-1..cx, cy-1..cy)
            const far = Math.max(Math.abs(dc - 0.5), Math.abs(dr - 0.5));
            if (far < 2 || far > R - 1.5) continue;
            let ok = true;
            for (let c = cx - 1; c <= cx && ok; c++) for (let r = cy - 1; r <= cy; r++) if (!this.isTileOpen(c, r) || (this.terrain[r] && this.terrain[r][c] === 'bridge')) { ok = false; break; }
            if (!ok) continue;
            const x = cx * T, y = cy * T;
            if (this.entities.some(e => (e.category === 'mercstruct' || e.category === 'vehicle' || e.category === 'building') && Math.abs(e.x - x) < (e.size || 32) / 2 + 30 && Math.abs(e.y - y) < (e.size || 32) / 2 + 30)) continue;
            cand.push({ x, y, k: rnd() });
        }
        cand.sort((a, b) => a.k - b.k);
        return cand[0] || null;
    },
    addMercPrisoners(camp) {
        if (!camp || camp.prisonersMade) return 0;
        camp.prisonersMade = true;
        const variant = camp.variant === 'fortress' || camp.variant === 'community' ? camp.variant : 'outpost';
        const rnd = this.prisonerRng(camp.id * 31 + 7);
        const [lo, hi] = PRISONERS[variant];
        let n = lo + Math.floor(rnd() * (hi - lo + 1));
        const R = variant === 'outpost' ? 7 : MERC_V14[variant].R;   // outposts: just outside the barricade ring (radius 3)
        let made = 0;
        camp.prisoners = 0;
        while (n > 0) {
            const spot = this.findPenSpot(camp, R, rnd);
            if (!spot) break;
            const pen = this.createMercStructure('mpen', spot.x, spot.y, camp.id);
            pen.angle = 0;
            const k = Math.min(PRISONERS.penCap, n);
            for (let i = 0; i < k; i++) {
                const rr = rnd();
                const type = rr < 0.15 ? 'medic' : (rr < 0.3 ? 'mechanic' : 'civilian');
                const s = this.createSurvivor(type, spot.x - 12 + (i % 2) * 24, spot.y - 10 + Math.floor(i / 2) * 20, 'pris_' + camp.id);
                s.captive = true; s.penId = pen.id; s.campId = null; s.state = 'guard'; s.postX = s.x; s.postY = s.y;
                s.angle = Math.PI / 2;
            }
            n -= k; made += k;
        }
        camp.prisoners = made;
        return made;
    },
    // stock every mercenary site of a NEW game (called from populateWorldEncounters; periodic outposts on creation)
    stockMercPrisoners() {
        let n = 0;
        for (const camp of this.mercCamps || []) if (camp.alive && !camp.prisonersMade) n += this.addMercPrisoners(camp);
        return n;
    },
    captivesOf(pen) { return this.entities.filter(e => e.captive && e.penId === pen.id && !e._removed && e.hp > 0); },
    mercGuardNear(x, y, r) {
        let any = false;
        this.forEachInRadius(x, y, r, (e) => { if (!any && e.faction === 'merc' && (e.category === 'merc' || e.category === 'vehicle') && e.hp > 0 && !e._removed) any = true; });
        return any;
    },
    // 0.5 s tick (updateWorldEncounters): discovery, opening, destroyed pens
    updateMercPrisoners() {
        const captives = this.entities.filter(e => e.captive && !e._removed);
        if (!captives.length) return;
        const byPen = new Map();
        for (const s of captives) { if (!byPen.has(s.penId)) byPen.set(s.penId, []); byPen.get(s.penId).push(s); }
        for (const [penId, list] of byPen) {
            const pen = this.getEntityById(penId);
            const alive = list.filter(s => s.hp > 0);
            if (!alive.length) continue;
            const camp = pen ? this.mercCamps.find(c => c.id === pen.campId) : null;
            if (!pen || pen._removed || pen.hp <= 0) { this.freeCaptives(alive, camp, 'destroyed'); continue; }
            if (!pen.seen && this.isEntityVisible(pen)) {
                pen.seen = true;
                if (camp) camp.prisSeen = true;
                sfx.playRadioAck('alert');
                this.showRadio(`⛓ PRISONERS SIGHTED: ${alive.length} SURVIVOR${alive.length > 1 ? 'S' : ''} HELD IN A PEN AT ${camp ? camp.name.toUpperCase() : 'A MERCENARY SITE'} — CLEAR THE GUARDS AND SEND A UNIT TO THE PEN.`);
            }
            if (pen.open) { this.freeCaptives(alive, camp, 'open'); continue; }
            const rescuer = this.findNearestPlayerMobile(pen.x, pen.y, PRISONERS.freeR + pen.radius);
            if (!rescuer) continue;
            if (this.mercGuardNear(pen.x, pen.y, PRISONERS.guardR)) {
                if ((this._prisMsgAt || -99) + PRISONERS.msgGap < this.elapsedTime) { this._prisMsgAt = this.elapsedTime; this.showRadio('⛓ THE PEN IS STILL GUARDED — CLEAR THE MERCENARIES AROUND IT FIRST.'); }
                continue;
            }
            pen.open = true;
            this.freeCaptives(alive, camp, 'open');
        }
    },
    prisonerStatusParts(ent) {
        if (ent.captive) return ['<span style="color:#ffa657">⛓ PRISONER OF THE MERCENARIES — CLEAR THE GUARDS, THEN SEND A UNIT TO THE PEN</span>'];
        if (ent.category === 'mercstruct' && ent.type === 'mpen') {
            const n = this.captivesOf(ent).length;
            return [`<span style="color:#ffa657">⛓ ${n} PRISONER${n === 1 ? '' : 'S'}${ent.open ? ' · OPEN' : ''}${n && !ent.open ? (this.mercGuardNear(ent.x, ent.y, PRISONERS.guardR) ? ' · GUARDED — CLEAR THE MERCENARIES NEARBY' : ' · UNGUARDED — SEND A UNIT TO FREE THEM') : ''}</span>`];
        }
        return [];
    },
    freeCaptives(list, camp, how) {
        for (const s of list) { s.captive = false; s.penId = null; }
        const n = this.convertSurvivorGroup(list);
        if (camp) camp.prisoners = Math.max(0, (camp.prisoners || 0) - n);
        sfx.playRadioAck('liberate');
        this.showRadio(`⛓ ${n} PRISONER${n > 1 ? 'S' : ''} FREED${camp ? ' FROM ' + camp.name.toUpperCase() : ''}${how === 'destroyed' ? ' (THE PEN WAS DESTROYED)' : ''} — THEY JOIN YOUR COMMAND. RETURN TO HQ [R] FOR THEIR BONUS.`);
        this.updateSelectionUI();
        return n;
    }
});
