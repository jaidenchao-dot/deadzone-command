'use strict';
// owner request (V15 — "Make a new special item, single time use, Paratrooper Flare. Upon using, 20 troops (soldiers /
// heavymgs / shotgunners / snipers) drop through parachutes onto the unit that used the flare. 2 randomly spawn on the
// map and can be obtained through government contracts."): the PARATROOPER FLARE.
// ---------------------------------------------------------------------------------------------------------------
// • SPECIAL_ITEM_DEFS.paraflare: infantry carry it, USE needs no target — the drop zone is where the user stands (or its
//   transport). The flare is consumed the moment the drop is accepted; a refused call (New Jersey's SAM-defended airspace,
//   no open ground near the user) spends nothing.
// • A drop is one record in `this.paraDrops` (saved, plain data): a transport flies over the zone, the men jump one by one
//   and glide to their own spot around it. A man becomes an ordinary unit only at touchdown (createUnit), so nobody can be
//   hit, selected or counted for Command Pop in the air; the landing spot is checked again then. Like contract troops, they
//   arrive even above the Command Limit.
// • Two flares per world (`paraPlaced`, saved): random open ground in New York reachable on foot from the HQ, unexplored
//   where possible. Not in New Jersey — no aircraft would come to a flare fired there. Older saves get theirs on load.
// • Government contracts from MODERATE risk pay one now and then (contracts.js CONTRACTS.paraChance).
const PARA = {
    troops: [['rifleman', 9], ['shotgunner', 4], ['heavy', 4], ['sniper', 3]],   // 20
    count: 2, minHq: 1200, minApart: 900,   // px — flares lying in the world
    speed: 300,          // px/s of the transport
    approach: 1500,      // px flown before the drop zone (and past it)
    stick: 360,          // px before / after the zone over which the men jump
    fall: 5.2,           // s under the canopy
    height: 170,         // px drawn above the ground when a man leaves the aircraft
    spacing: 28, maxR: 300,
    chute: 5             // s a collapsed canopy stays on the ground
};

SPECIAL_ITEM_DEFS.paraflare = {
    name: 'Paratrooper Flare', category: 'Single-Use Reinforcements', icon: '🪂', size: 1, equippable: false, usable: true,
    desc: 'Green signal flare on a military airborne frequency. USE it and a transport aircraft drops 20 paratroopers (9 riflemen, 4 shotgunners, ' +
          '4 heavy gunners, 3 snipers) onto the soldier who fired it. They are yours to command. SINGLE USE: the flare burns out. ' +
          'No aircraft will come into SAM-defended New Jersey airspace. Soldiers carry it (1 size point).',
    compatible(game, ent) { return !!ent && ent.faction === 'player' && !ent.isAir && ent.category === 'unit'; },
    incompatibleReason(game, ent) { return ent && ent.category === 'vehicle' ? 'ONLY INFANTRY CAN CARRY AND FIRE A PARATROOPER FLARE' : 'THIS UNIT CANNOT CARRY A FLARE'; },
    status(game, rec) { return rec.state === 'carried' ? 'READY — SINGLE USE' : 'SINGLE USE'; },
    use(game, ent, rec) { return game.callParatroopers(ent, rec); },
    useLabel: 'CALL PARATROOPERS', useIcon: 'paradrop'
};

defineGameMethods({
    // ------------------------------------------------------------------ the call ----------------------------------
    callParatroopers(ent, rec) {
        if (!ent || !rec || rec.type !== 'paraflare' || rec.state !== 'carried' || rec.holderId !== ent.id) return false;
        const up = this.itemUserPos(rec);   // a passenger fires it from its transport
        if (!up) return false;
        const refuse = (msg) => { sfx.playRadioAck('alert'); this.showRadio('🪂 ' + msg); return false; };
        for (const [dx, dy] of [[0, 0], [PARA.maxR, 0], [-PARA.maxR, 0], [0, PARA.maxR], [0, -PARA.maxR]]) {
            if (this.samDenied(up.x + dx, up.y + dy)) return refuse('"NEGATIVE, WE CANNOT ENTER THAT AIRSPACE" — NEW JERSEY IS SAM-DEFENDED. THE FLARE WAS NOT USED.');
        }
        const types = [];
        for (const [t, n] of PARA.troops) for (let i = 0; i < n; i++) types.push(t);
        const spots = this.paraSpots(up.x, up.y, types.length);
        if (!spots.length) return refuse('NO OPEN GROUND TO LAND ON HERE. THE FLARE WAS NOT USED.');
        const a = this.paraHeading(up.x, up.y);
        // the men leave in track order: the one with the spot furthest back along the flight line jumps first
        const c = Math.cos(a), s = Math.sin(a), along = (p) => (p.x - up.x) * c + (p.y - up.y) * s;
        spots.sort((p, q) => along(p) - along(q));
        // weapons are mixed through the stick instead of landing in blocks (7 shares no factor with 20)
        const men = spots.map((p, i) => {
            const k = types.length > 1 ? i / (types.length - 1) : 0.5;
            return { type: types[(i * 7) % types.length], x: Math.round(p.x), y: Math.round(p.y), at: (PARA.approach - PARA.stick + 2 * PARA.stick * k) / PARA.speed, down: 0 };
        });
        if (!this.paraDrops) this.paraDrops = [];
        this.paraDrops.push({ x: up.x, y: up.y, a, t: 0, men, landed: 0, told: false });
        this.consumeItem(rec);
        sfx.playTransportFlyover(PARA.approach / PARA.speed);   // owner request (V15): its own sound, not the A-10's fly-by
        sfx.playRadioAck('confirm');
        this.pings.push({ x: up.x, y: up.y, color: '#7ee787', life: 1.6, maxLife: 1.6 });
        this.showRadio(`🪂 "GREEN SMOKE IN SIGHT, STAND BY" — ${men.length} PARATROOPERS DROPPING ON ${this.formatGrid(up.x, up.y)}.`);
        this.updateSelectionUI();
        return true;
    },

    // landing spots around (x, y), nearest first; on cramped ground the found ones are shared (the men step apart)
    paraSpots(x, y, n) {
        const out = [], near = (px, py) => out.some(p => Math.hypot(p.x - px, p.y - py) < PARA.spacing - 1);
        for (let rad = PARA.spacing; rad <= PARA.maxR && out.length < n; rad += PARA.spacing) {
            const steps = Math.max(6, Math.floor(Math.PI * 2 * rad / PARA.spacing));
            for (let k = 0; k < steps && out.length < n; k++) {
                const g = (k / steps) * Math.PI * 2 + rad * 0.13, px = x + Math.cos(g) * rad, py = y + Math.sin(g) * rad;
                if (!near(px, py) && this.paraGround(px, py)) out.push({ x: px, y: py });
            }
        }
        for (let i = 0, m = out.length; m && out.length < n; i++) out.push({ x: out[i % m].x + (i % 3 - 1) * 5, y: out[i % m].y + (i % 2 ? 5 : -5) });
        return out;
    },
    paraGround(x, y) { return this.isSpotWalkable(x, y, []) && !this.wallAtPoint(x, y); },

    // the transport comes from the HQ's side; another heading when that line would cross the SAM-defended airspace
    paraHeading(x, y) {
        const hq = this.getHqEntity();
        const base = hq && Math.hypot(x - hq.x, y - hq.y) > 60 ? Math.atan2(y - hq.y, x - hq.x) : -Math.PI / 2;
        for (let i = 0; i < 12; i++) {
            const a = base + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI / 6;
            let ok = true;
            for (let d = -PARA.approach; d <= PARA.approach && ok; d += 100) if (this.samDenied(x + Math.cos(a) * d, y + Math.sin(a) * d)) ok = false;
            if (ok) return a;
        }
        return base;
    },

    // ------------------------------------------------------------------ simulation --------------------------------
    updateParaDrops(dt) {
        const list = this.paraDrops;
        if (!list || !list.length) return;
        for (let i = list.length - 1; i >= 0; i--) {
            const D = list[i];
            D.t += dt;
            let n = 0;
            for (const m of D.men) {
                if (D.t >= m.at && D.t - dt < m.at) sfx.at(D.x, D.y).playChute();
                if (m.down || D.t < m.at + PARA.fall) continue;
                m.down = D.t;
                // something may have been built on the spot in the meantime
                const p = this.paraGround(m.x, m.y) ? m : this.findEjectSpot({ x: m.x, y: m.y, radius: 4 }, [], D.landed);
                m.x = p.x; m.y = p.y;
                const u = this.createUnit(m.type, p.x, p.y);
                u.angle = Math.atan2(p.y - D.y, p.x - D.x);
                D.landed++; n++;
            }
            if (n) this.recalcPopulation();
            if (!D.told && D.landed >= D.men.length) {
                D.told = true;
                sfx.playRadioAck('confirm');
                this.showRadio(`🪂 ALL ${D.landed} PARATROOPERS ARE ON THE GROUND AND AWAIT ORDERS.`);
            }
            if (D.told && D.t * PARA.speed > PARA.approach * 2 && D.men.every(m => D.t > m.down + PARA.chute)) list.splice(i, 1);
        }
    },

    // ------------------------------------------------------------------ the flares in the world --------------------
    placeParaFlares() {
        if (typeof this.paraPlaced !== 'number') this.paraPlaced = 0;
        const hq = this.getHqEntity();
        if (!hq || this.paraPlaced >= PARA.count) return 0;
        const C = MAP_COLS, T = TILE_SIZE;
        const at = (i) => ({ c: i % C, r: Math.floor(i / C), x: (i % C) * T + 16, y: Math.floor(i / C) * T + 16 });
        const all = this.uraniumReachTiles().filter(i => { const p = at(i); return !this.inNjTile(p.c, p.r) && Math.hypot(p.x - hq.x, p.y - hq.y) >= PARA.minHq; });
        if (!all.length) return 0;
        const hidden = all.filter(i => { const p = at(i); return !(this.fog[p.r] && this.fog[p.r][p.c] > 0); });
        const mine = [];
        let placed = 0;
        for (let tries = 0; tries < 400 && this.paraPlaced < PARA.count; tries++) {
            const pool = hidden.length && tries < 250 ? hidden : all, p = at(pool[Math.floor(Math.random() * pool.length)]);
            if (this.wallTiles && this.wallTiles.has(p.r * C + p.c)) continue;
            if (tries < 300 && mine.some(q => Math.hypot(q.x - p.x, q.y - p.y) < PARA.minApart)) continue;
            const rec = this.createSpecialItem('paraflare');
            if (!this.spawnItemOnGround(rec, p.x, p.y)) { this.specialItems = this.specialItems.filter(q => q !== rec); continue; }
            mine.push({ x: rec.x, y: rec.y });
            this.paraPlaced++; placed++;
        }
        return placed;
    },

    // ------------------------------------------------------------------ rendering ---------------------------------
    renderParaDrops(ctx) {
        const list = this.paraDrops;
        if (!list || !list.length) return;
        for (const D of list) {
            const c = Math.cos(D.a), s = Math.sin(D.a);
            const last = D.men.length ? D.men[D.men.length - 1].at + PARA.fall : 0;
            // the burning flare and its green smoke (drifts with the clock, no particles spent)
            if (D.t < last) {
                const k = Math.min(1, (last - D.t) / 1.5);
                for (let i = 0; i < 12; i++) {
                    const p = ((D.t * 0.32 + i / 12) % 1);
                    ctx.fillStyle = `rgba(${86 + i * 4}, 211, 110, ${(0.34 * (1 - p) * k).toFixed(3)})`;
                    ctx.beginPath(); ctx.arc(D.x + p * 34 + Math.sin(i * 2.1 + D.t) * 6 * p, D.y - p * 62, 4 + p * 15, 0, Math.PI * 2); ctx.fill();
                }
                ctx.fillStyle = Math.floor(D.t * 14) % 2 ? '#d2ffd8' : '#7ee787';
                ctx.fillRect(D.x - 2, D.y - 2, 4, 4);
            }
            for (const m of D.men) {
                if (m.down) {   // collapsed canopy beside the man, fading out
                    const left = 1 - (D.t - m.down) / PARA.chute;
                    if (left > 0) { ctx.globalAlpha = Math.min(1, left * 1.6); ctx.drawImage(SpriteBank.para_flat, Math.round(m.x - 26), Math.round(m.y - 2)); ctx.globalAlpha = 1; }
                    continue;
                }
                if (D.t < m.at) continue;
                const P = this.paraManPos(D, m), spr = SpriteBank['unit_' + m.type];
                ctx.fillStyle = `rgba(0, 0, 0, ${(0.12 + 0.22 * P.k).toFixed(3)})`;
                ctx.beginPath(); ctx.ellipse(P.gx, P.gy + 3, 6 + 5 * (1 - P.k), 3 + 2 * (1 - P.k), 0, 0, Math.PI * 2); ctx.fill();
                ctx.save();
                ctx.translate(P.gx + P.sway, P.gy - P.h);
                ctx.rotate(P.sway * 0.02);
                const open = Math.min(1, (D.t - m.at) / 0.7);
                ctx.drawImage(SpriteBank.para_canopy, -15 * open, -14 - 20 * open, 30 * open, 20 * open + 4);
                if (spr) ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
                ctx.restore();
            }
            // the transport and its shadow
            const d = -PARA.approach + PARA.speed * D.t;
            if (d < PARA.approach) {
                const x = D.x + c * d, y = D.y + s * d, spr = SpriteBank.plane_c130;
                const fade = Math.min(1, (PARA.approach - Math.abs(d)) / 250);
                for (const sh of [true, false]) {
                    ctx.save();
                    ctx.translate(x + (sh ? 26 : 0), sh ? y : y - PARA.height);
                    ctx.rotate(D.a);
                    ctx.globalAlpha = Math.max(0, fade) * (sh ? 0.28 : 1);
                    const im = sh ? spriteShadow(spr) : spr, w = spr.width * (sh ? 1 : 1.35), h = spr.height * (sh ? 1 : 1.35);
                    ctx.drawImage(im, -w / 2, -h / 2, w, h);
                    ctx.restore();
                }
            }
        }
    },
    // ground point under a man, his height above it, sway and fall progress k (0 = at the door, 1 = touchdown)
    paraManPos(D, m) {
        const k = Math.max(0, Math.min(1, (D.t - m.at) / PARA.fall)), d = -PARA.approach + PARA.speed * m.at;
        const jx = D.x + Math.cos(D.a) * d, jy = D.y + Math.sin(D.a) * d, q = 1 - (1 - k) * (1 - k);
        return { k, gx: jx + (m.x - jx) * q, gy: jy + (m.y - jy) * q, h: PARA.height * (1 - k), sway: Math.sin(D.t * 1.9 + m.at * 9) * 5 * (1 - k) };
    }
});
