'use strict';
// owner request (V15): DROID PATROL STATION — a building (Technology Tree "Droid Patrol Program") that keeps 1–10 combat
// droids patrolling an area the player draws. The player never commands a droid: he chooses how many of each level, where
// they patrol (the mechanic's zone tool, ADD TO AREA included) and how they behave; the station builds, sends, repairs and
// replaces them.
// • Droids are entities of category 'droid' ({ lvl 1–3, stationId }): no Command Pop, food, morale, infection or radiation.
// • Station settings live in `station.drp` (saved): want[3], on, move, route, contact, auto, retreat, lost[3], job, tm[].
// • Every droid (first or replacement) is paid from the station's storage network when its construction starts.
const DROIDS = {
    max: 10,
    levels: [
        { name: 'SENTRY', hp: 180, damage: 15, fireRate: 0.34, range: 185, speed: 96, radius: 9, vision: 230, guns: 1, scrap: 90, fuel: 30, time: 10, color: '#8fce7a', text: 'One rifle. A little tougher than a soldier.' },
        { name: 'ENFORCER', hp: 320, damage: 22, fireRate: 0.28, range: 205, speed: 100, radius: 10, vision: 250, guns: 1, scrap: 200, fuel: 80, time: 16, color: '#79c0ff', text: 'Heavier rifle, armour plates, faster.' },
        { name: 'JUGGERNAUT', hp: 620, damage: 22, fireRate: 0.15, range: 215, speed: 92, radius: 12, vision: 260, guns: 2, scrap: 420, fuel: 190, time: 26, color: '#ffa657', text: 'Two guns at once and the thickest armour.' }
    ],
    leash: 160,             // px outside the area a droid may go for an enemy
    guardR: 110,            // px — ring around the station while standing by
    retreatAt: 0.35, fixedAt: 0.98,
    healRate: 45,           // HP/s at the station
    healShare: 0.4,         // a full repair costs this share of the price
    recallRefund: 0.5,
    legTime: 45,            // s a team may take for one leg before it goes on to the next point
    think: 0.25
};
// the behaviour choices: one table for the screen, the card and the logic
const DROID_OPTIONS = {
    move: { title: 'MOVEMENT', opts: {
        together: ['TOGETHER', 'All droids walk as one group at the pace of the slowest.'],
        pairs: ['PAIRS', 'Teams of two spread over the route and cover each other.'],
        solo: ['INDIVIDUAL', 'Every droid walks alone: the widest cover, the least support.'] } },
    route: { title: 'ROUTE', opts: {
        sweep: ['SWEEP', 'Up and down the whole area, lane by lane.'],
        edge: ['PERIMETER', 'Round and round along the edge of the area.'],
        random: ['RANDOM', 'Unpredictable points all over the area.'] } },
    contact: { title: 'WHEN THEY SEE AN ENEMY', opts: {
        hold: ['STOP & FIGHT', 'The team stops, shoots until it is clear, then walks on.'],
        moving: ['FIRE ON THE MOVE', 'They keep walking their route and shoot as they go.'],
        chase: ['CHASE', 'They go after it, up to 5 tiles outside the area, then return.'] } }
};
const DROID_PLANS = new WeakMap();   // zone object -> { nav, tiles, sweep, edge } (never saved)

defineGameMethods({
    isDroidStation(b) { return !!b && b.category === 'building' && b.type === 'droidstation' && b.faction === 'player' && !b._removed; },
    initDroidStation(b) {
        b.zone = null;
        b.drp = { want: [0, 0, 0], lost: [0, 0, 0], on: true, move: 'together', route: 'sweep', contact: 'hold', auto: true, retreat: true, job: null, tm: [], seq: 0, why: '' };
        return b.drp;
    },
    droidCfg(b) { return b.drp || this.initDroidStation(b); },
    droidLevel(d) { return DROIDS.levels[(d.lvl || 1) - 1]; },
    // every live droid of a station (one list per frame for all stations)
    droidsOf(b) {
        if (this._drF !== this.frameStamp || this._drN !== this.entities.length) {
            this._drF = this.frameStamp; this._drN = this.entities.length;
            const m = this._drBy = new Map();
            for (const e of this.nonZombieEntities()) if (e.category === 'droid') { if (!m.has(e.stationId)) m.set(e.stationId, []); m.get(e.stationId).push(e); }
        }
        return (this._drBy.get(b.id) || []).filter(d => !d._removed);
    },
    droidStationOf(d) { const b = this.getEntityById(d.stationId); return this.isDroidStation(b) ? b : null; },
    // how many droids of level i (0–2) are missing and will be built
    droidMissing(b, i) {
        const c = this.droidCfg(b), have = this.droidsOf(b).filter(d => d.lvl === i + 1 && !d.recall).length + (c.job && c.job.lvl === i + 1 ? 1 : 0);
        return Math.max(0, c.want[i] - have - (c.auto ? 0 : c.lost[i]));
    },
    droidWanted(b) { return this.droidCfg(b).want.reduce((a, n) => a + n, 0); },

    // ------------------------------------------------------------------ settings ---------------------------------
    // n more (or fewer) droids of level i; lowering the number calls the most damaged ones back for a part refund
    setDroidCount(b, i, n) {
        const c = this.droidCfg(b), others = this.droidWanted(b) - c.want[i];
        n = Math.max(0, Math.min(DROIDS.max - others, Math.floor(n)));
        if (n === c.want[i]) { sfx.playRadioAck('alert'); return false; }
        c.want[i] = n; c.lost[i] = Math.min(c.lost[i], n);
        this.syncDroidRecalls(b);
        if (c.job && c.job.lvl === i + 1 && this.droidsOf(b).filter(d => d.lvl === i + 1 && !d.recall).length + 1 > n) { this.refundAt(b, c.job.s, c.job.f); c.job = null; }
        sfx.playRadioAck('select');
        this.lastGridSig = null;
        return true;
    },
    syncDroidRecalls(b) {
        const c = this.droidCfg(b);
        for (let i = 0; i < 3; i++) {
            const all = this.droidsOf(b).filter(d => d.lvl === i + 1), act = all.filter(d => !d.recall);
            if (act.length > c.want[i]) act.sort((x, y) => x.hp - y.hp).slice(0, act.length - c.want[i]).forEach(d => { d.recall = true; });
            else if (act.length < c.want[i]) all.filter(d => d.recall).slice(0, c.want[i] - act.length).forEach(d => { d.recall = false; });
        }
    },
    setDroidOption(b, key, val) {
        const c = this.droidCfg(b);
        if (DROID_OPTIONS[key]) { if (!DROID_OPTIONS[key].opts[val] || c[key] === val) return false; c[key] = val; if (key !== 'contact') c.tm = []; }
        else if (key === 'auto') { c.auto = !!val; c.lost = [0, 0, 0]; }
        else if (key === 'retreat') { c.retreat = !!val; if (!val) this.droidsOf(b).forEach(d => { d.fix = false; }); }
        else if (key === 'on') { c.on = !!val; c.tm = []; }
        else return false;
        sfx.playRadioAck('select');
        this.lastGridSig = null;
        return true;
    },
    // AUTO-REPLACE off: build the fallen droids again (once)
    rebuildDroids(b) {
        const c = this.droidCfg(b), n = c.lost.reduce((a, v) => a + v, 0);
        if (!n) return false;
        c.lost = [0, 0, 0];
        sfx.playRadioAck('confirm');
        this.showRadio(`🤖 ${n} DROID${n > 1 ? 'S' : ''} WILL BE REBUILT AND REJOIN THE PATROL.`);
        this.lastGridSig = null;
        return true;
    },
    onDroidZoneSet(b, quiet) {
        this.droidCfg(b).tm = [];
        this.droidsOf(b).forEach(d => { if (d.nav) d.nav.path = null; });
        if (quiet) return;
        const n = this.droidPlan(b).tiles.length;
        sfx.playRadioAck(n ? 'confirm' : 'alert');
        this.showRadio(!n ? '🤖 THERE IS NO OPEN GROUND IN THAT AREA — DRAW ANOTHER ONE.' : (this.droidWanted(b) ? '🤖 PATROL AREA SET — THE DROIDS ARE ON THEIR WAY.' : '🤖 PATROL AREA SET. NOW CHOOSE HOW MANY DROIDS IN DROID CONTROL [G].'));
    },

    // ------------------------------------------------------------------ patrol routes ----------------------------
    // the walkable tiles of the area (its largest connected piece; the player's own gates count as open) and its routes
    droidPlan(b) {
        const z = b.zone, empty = { tiles: [], sweep: [], edge: [] };
        if (!z || !this.navBlocked) return empty;
        const nv = this.navVersion || 0, old = DROID_PLANS.get(z);
        if (old && (old.nav === nv || this.elapsedTime - old.at < 5)) return old;
        const T = TILE_SIZE, rects = this.zoneRects(z), C = MAP_COLS;
        const c0 = Math.max(0, Math.floor(z.x1 / T)), r0 = Math.max(0, Math.floor(z.y1 / T)), c1 = Math.min(C - 1, Math.ceil(z.x2 / T) - 1), r1 = Math.min(MAP_ROWS - 1, Math.ceil(z.y2 / T) - 1);
        const w = c1 - c0 + 1, h = r1 - r0 + 1;
        if (w < 1 || h < 1) return empty;
        const inside = new Uint8Array(w * h), lab = new Int32Array(w * h);
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
            const x = (c + c0) * T + T / 2, y = (r + r0) * T + T / 2;
            if (!rects.some(q => x >= q.x1 && x <= q.x2 && y >= q.y1 && y <= q.y2)) continue;
            const i = (r + r0) * C + c + c0, wall = this.wallTiles.get(i);
            inside[r * w + c] = this.navBlocked[i] === 0 || (wall && wall.type === 'gate' && wall.faction === 'player') ? 2 : 1;
        }
        let best = 0, bestN = 0, n = 0;
        const q = [];
        for (let s = 0; s < inside.length; s++) {
            if (inside[s] !== 2 || lab[s]) continue;
            n++; q.length = 0; q.push(s); lab[s] = n;
            for (let k = 0; k < q.length; k++) {
                const i = q[k], c = i % w;
                for (const j of [c > 0 ? i - 1 : -1, c < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < inside.length && inside[j] === 2 && !lab[j]) { lab[j] = n; q.push(j); }
            }
            if (q.length > bestN) { bestN = q.length; best = n; }
        }
        const ok = (c, r) => c >= 0 && r >= 0 && c < w && r < h && best > 0 && lab[r * w + c] === best;
        const pt = (c, r) => ({ x: (c + c0) * T + T / 2, y: (r + r0) * T + T / 2 });
        const plan = { nav: nv, at: this.elapsedTime, tiles: [], sweep: [], edge: [] };
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (ok(c, r)) plan.tiles.push(pt(c, r));
        // SWEEP: lanes 4 tiles apart, alternately left-to-right and back
        const lane = h <= 6 ? 3 : 4;
        for (let r = Math.min(Math.floor(lane / 2), Math.floor(h / 2)), k = 0; r < h; r += lane, k++) {
            const cs = [];
            for (let c = 0; c < w; c++) if (ok(c, r)) cs.push(c);
            if (!cs.length) continue;
            const row = [];
            for (const c of cs) if (c === cs[0] || c === cs[cs.length - 1] || c - row[row.length - 1] >= 7) row.push(c);
            if (k % 2) row.reverse();
            row.forEach(c => plan.sweep.push(pt(c, r)));
        }
        // PERIMETER: follow the outline of the area, points pulled one tile inwards onto open ground
        const has = (c, r) => c >= 0 && r >= 0 && c < w && r < h && inside[r * w + c] > 0;
        let sc = 0; while (sc < w && !has(sc, 0)) sc++;
        if (sc < w) {
            const D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
            let c = sc, r = 0, d = 0, last = null;
            const seen = new Set();
            for (let k = 0; k < 4 * (w + h) * 4; k++) {     // right-hand walk around the outline (the outside is on the left)
                const L = (d + 3) % 4;
                if (has(c + D[L][0], r + D[L][1])) d = L;
                else { let t = 0; while (t < 4 && !has(c + D[d][0], r + D[d][1])) { d = (d + 1) % 4; t++; } if (t === 4) break; }
                const key = `${c},${r},${d}`;
                if (seen.has(key)) break;
                seen.add(key);
                const ic = D[(d + 1) % 4], ax = c + ic[0], ay = r + ic[1];
                let p = null;
                for (let rad = 0; rad <= 3 && !p; rad++) for (let dy = -rad; dy <= rad && !p; dy++) for (let dx = -rad; dx <= rad && !p; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === rad && ok(ax + dx, ay + dy)) p = pt(ax + dx, ay + dy);
                if (p && (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 5 * T)) { plan.edge.push(p); last = p; }
                c += D[d][0]; r += D[d][1];
            }
        }
        if (!plan.edge.length) plan.edge = plan.sweep.slice();
        if (!plan.sweep.length) plan.sweep = plan.tiles.slice(0, 1);
        DROID_PLANS.set(z, plan);
        return plan;
    },
    droidNextPoint(b, team, k, teams) {
        const c = this.droidCfg(b), plan = this.droidPlan(b);
        if (!plan.tiles.length) return null;
        if (c.route === 'random') {
            let p = null;
            for (let t = 0; t < 8; t++) { p = plan.tiles[Math.floor(Math.random() * plan.tiles.length)]; if (team.x === undefined || Math.hypot(p.x - team.x, p.y - team.y) > 5 * TILE_SIZE) break; }
            return p;
        }
        const list = c.route === 'edge' ? plan.edge : plan.sweep;
        if (team.i === undefined) team.i = Math.floor(k * list.length / teams) - 1;   // teams start spread along the route
        if (c.route === 'sweep' && list.length > 2) {                                  // to the end and back again
            const per = list.length * 2 - 2;
            team.i = (team.i + 1) % per;
            return list[team.i < list.length ? team.i : per - team.i];
        }
        team.i = (team.i + 1) % list.length;
        return list[team.i];
    },

    // ------------------------------------------------------------------ per frame --------------------------------
    updateDroidPatrols(dt) {
        const list = this.nonZombieEntities().filter(e => e.category === 'droid' || e.type === 'droidstation');
        for (const b of list) if (this.isDroidStation(b) && !b.underConstruction) this.updateDroidStation(b, dt);
        for (const e of list) if (e.category === 'droid' && !e._removed && !this.droidStationOf(e)) this.killEntity(e, 'station');
        // owner request (V15 fix — "the droids are super slow"): a droid that did not walk this step brakes HERE. The general
        // coast pass runs before the droids get their orders, so it stopped every droid dead in every single step.
        for (const e of list) if (e.category === 'droid' && !e._removed && (e.vx || e.vy) && e._physFrame !== this.frameStamp) this.coastEntity(e, dt);
        if (this.droidOpen) this.refreshDroidScreen();
    },
    updateDroidStation(b, dt) {
        const c = this.droidCfg(b);
        this.updateDroidJob(b, c, dt);
        const all = this.droidsOf(b);
        if (!all.length) { c.tm.length = 0; c.out = false; return; }
        const plan = c.on && b.zone ? this.droidPlan(b) : null, patrol = !!plan && plan.tiles.length > 0;
        const duty = [];
        for (const d of all) {
            d.speed = this.droidLevel(d).speed;   // (droids from older saves walk at today's pace)
            if (d.muzzleFlash > 0) d.muzzleFlash -= dt;
            if (d.cooldown > 0) d.cooldown -= dt;
            if (d.recall || this.droidNeedsFix(b, c, d)) this.droidAtStation(b, d, dt);
            else duty.push(d);
        }
        const size = !patrol ? 1 : (c.move === 'together' ? DROIDS.max : (c.move === 'pairs' ? 2 : 1));
        const teams = Math.ceil(duty.length / size);
        if (!patrol) { duty.forEach((d, i) => this.droidStandBy(b, d, i, duty.length, dt)); c.tm.length = 0; c.out = false; return; }
        // TOGETHER: the group sets out when it is complete (or the next droid cannot be paid); later ones walk after it
        if (!c.out && (c.move !== 'together' || c.why || (!c.job && ![0, 1, 2].some(i => this.droidMissing(b, i))))) c.out = true;
        if (!c.out) { duty.forEach((d, i) => this.droidStandBy(b, d, i, duty.length, dt, 'WAITING FOR THE GROUP')); return; }
        if (c.tm.length > teams) c.tm.length = teams;
        for (let k = 0; k < teams; k++) this.updateDroidTeam(b, c, c.tm[k] || (c.tm[k] = {}), duty.slice(k * size, k * size + size), k, teams, dt);
    },
    // ---- construction: one droid at a time, paid when it starts
    updateDroidJob(b, c, dt) {
        if (!c.job) {
            c.why = '';
            const miss = [0, 1, 2].map(i => this.droidMissing(b, i));
            const i = miss.indexOf(Math.max(...miss));
            if (!miss[i]) return;
            const L = DROIDS.levels[i], block = this.payBlockAt(b, L.scrap, L.fuel);
            if (block || !this.spendAt(b, L.scrap, L.fuel)) { c.why = block || 'funds'; return; }
            c.job = { lvl: i + 1, t: 0, need: L.time, s: L.scrap, f: L.fuel };
        }
        c.job.t += this.cheatOn('instantProduction') ? 1e6 : dt;
        if (c.job.t < c.job.need) return;
        const lvl = c.job.lvl; c.job = null;
        this.spawnDroid(b, lvl);
    },
    spawnDroid(b, lvl) {
        const L = DROIDS.levels[lvl - 1], c = this.droidCfg(b), at = this.findEjectSpot(b, this.droidsOf(b), c.seq);
        const hp = Math.round(L.hp * (this.upgrades.armor ? 1.25 : 1));
        const d = {
            id: this.nextEntityId++, category: 'droid', type: 'droid', faction: 'player', lvl, stationId: b.id, name: `${L.name} DROID ${++c.seq}`,
            x: at.x, y: at.y, radius: L.radius, hp, maxHp: hp, speed: L.speed, range: L.range, damage: Math.round(L.damage * (this.upgrades.ballistics ? 1.25 : 1)),
            fireRate: L.fireRate, vision: L.vision, weapon: 'rifle', cooldown: 0, muzzleFlash: 0, barrel: 0, angle: Math.PI / 2, aim: Math.PI / 2, joined: false
        };
        this.entities.push(d);
        this.statAdd('unitsTrained', 1);
        sfx.at(b.x, b.y).playConstruction();
        return d;
    },
    // ---- a damaged droid walks home, is repaired there (paid) and rejoins its team
    droidNeedsFix(b, c, d) {
        if (d.fix && d.hp >= d.maxHp * DROIDS.fixedAt) { d.fix = false; d.joined = false; }
        else if (!d.fix && c.retreat && d.hp < d.maxHp * DROIDS.retreatAt) d.fix = true;
        return !!d.fix;
    },
    droidAtStation(b, d, dt) {
        d.joined = false; d._paceCap = 0;
        if (this.empDisabled(d)) return;
        const L = this.droidLevel(d);
        this.droidFight(d, dt);
        if (Math.hypot(b.x - d.x, b.y - d.y) > b.radius + d.radius + 26) { d.act = d.recall ? 'RECALLED' : 'RETURNING FOR REPAIRS'; this.droidWalk(d, b.x, b.y, dt); return; }
        if (d.recall) {
            const k = DROIDS.recallRefund * d.hp / d.maxHp;
            this.refundAt(b, Math.round(L.scrap * k), Math.round(L.fuel * k));
            this.removeEntityQuiet(d);
            return;
        }
        const heal = Math.min(d.maxHp - d.hp, DROIDS.healRate * dt);
        d.owe = (d.owe || 0) + L.scrap * DROIDS.healShare * heal / d.maxHp;
        if (d.owe >= 1) { const s = Math.floor(d.owe); if (!this.spendAt(b, s, 0)) { d.owe -= L.scrap * DROIDS.healShare * heal / d.maxHp; d.act = 'WAITING FOR SCRAP'; return; } d.owe -= s; }
        d.hp += heal; d.act = 'IN REPAIR';
    },
    // ---- no area yet / patrol halted: a ring around the station
    droidStandBy(b, d, i, n, dt, note) {
        d.joined = false; d._paceCap = 0;
        if (this.empDisabled(d)) return;
        const a = i / Math.max(1, n) * Math.PI * 2 + Math.PI / 2, x = b.x + Math.cos(a) * DROIDS.guardR, y = b.y + Math.sin(a) * DROIDS.guardR;
        const t = this.droidFight(d, dt);
        const open = this.navOpenAt(x, y);
        d.act = t ? 'FIGHTING' : (note || 'GUARDING THE STATION');
        if (!t && Math.hypot(d.x - x, d.y - y) > (open ? 14 : 70)) this.droidWalk(d, x, y, dt);
        else if (!t) this.droidLook(d, a, dt);
    },
    updateDroidTeam(b, c, tm, list, k, teams, dt) {
        const live = list.filter(d => !this.empDisabled(d) || (d.joined = false));
        if (!live.length) return;
        if (tm.x === undefined) { const p = this.droidNextPoint(b, tm, k, teams); if (!p) return; tm.x = p.x; tm.y = p.y; tm.t = 0; }
        // the team = those who have met up; newcomers walk to it on their own and nobody waits for them
        let core = live.filter(d => d.joined);
        if (!core.length) { live.forEach(d => { d.joined = true; }); core = live; }
        const cx = core.reduce((a, d) => a + d.x, 0) / core.length, cy = core.reduce((a, d) => a + d.y, 0) / core.length;
        const pace = Math.min(...core.map(d => this.droidLevel(d).speed));
        const head = Math.atan2(tm.y - cy, tm.x - cx);
        const far = Math.max(...core.map(d => Math.hypot(d.x - tm.x, d.y - tm.y)));
        const fight = new Map();
        for (const d of live) { const t = this.droidFight(d, dt); if (t) fight.set(d.id, t); }
        const teamFight = core.some(d => fight.has(d.id));
        let here = 0;
        core.forEach((d, i) => {
            const t = fight.get(d.id), D = Math.hypot(d.x - tm.x, d.y - tm.y);
            d._paceCap = core.length > 1 ? (D < far - 80 ? pace * 0.5 : pace) : 0;
            // two files behind the leading pair
            const row = Math.floor(i / 2), side = (i % 2 ? 1 : -1) * (core.length > 1 ? 15 : 0);
            let x = tm.x - Math.cos(head) * row * 30 - Math.sin(head) * side, y = tm.y - Math.sin(head) * row * 30 + Math.cos(head) * side;
            if (!this.navOpenAt(x, y)) { x = tm.x; y = tm.y; }
            const near = Math.hypot(d.x - x, d.y - y);
            if (near < 26 || (D < 60 + row * 30 && core.length > 1)) here++;
            const mayGo = (px, py) => this.droidLeashOk(b, px, py) || this.inZone(b.zone, d.x, d.y) === false;
            if (teamFight && c.contact !== 'moving') {
                d.act = 'FIGHTING';
                const foe = t || fight.values().next().value, fd = Math.hypot(foe.x - d.x, foe.y - d.y), reach = d.range * this.fogRangeMult(d);
                const close = c.contact === 'chase' ? reach * 0.55 : reach * 0.95;
                if ((fd > close || !this.hasFireLine(d, foe)) && (c.contact === 'chase' ? this.droidLeashOk(b, foe.x, foe.y) : fd < reach + 90 && mayGo(foe.x, foe.y))) { d._paceCap = 0; this.droidWalk(d, foe.x, foe.y, dt); }
                return;
            }
            d.act = t ? 'FIGHTING ON THE MOVE' : (this.inZone(b.zone, d.x, d.y) ? 'ON PATROL' : 'WALKING TO THE AREA');
            if (near > 16) this.droidWalk(d, x, y, dt);
        });
        for (const d of live) if (!d.joined) {
            d._paceCap = 0;
            const t = fight.get(d.id);
            d.act = t ? 'FIGHTING' : 'REJOINING THE PATROL';
            if (Math.hypot(d.x - cx, d.y - cy) < 110) d.joined = true;
            else if (!t || c.contact === 'moving') this.droidWalk(d, cx, cy, dt);
        }
        if (!teamFight || c.contact === 'moving') tm.t += dt;
        // a long march to the area gets the time it needs; a leg that takes far too long is skipped
        if (here >= core.length || tm.t > DROIDS.legTime + far / pace) {
            if (here < core.length) c.stuck = (c.stuck || 0) + 1; else c.stuck = 0;
            const p = this.droidNextPoint(b, tm, k, teams);
            if (p) { tm.x = p.x; tm.y = p.y; tm.t = 0; }
        }
    },
    // may a droid go to (x, y)? inside the area or at most `leash` px beside it
    droidLeashOk(b, x, y) { return this.zoneRects(b.zone).some(q => x >= q.x1 - DROIDS.leash && x <= q.x2 + DROIDS.leash && y >= q.y1 - DROIDS.leash && y <= q.y2 + DROIDS.leash); },
    droidWalk(d, x, y, dt) { this.moveEntityToward(d, x, y, dt); if (!d.tid) this.droidLook(d, d.angle, dt); },
    droidLook(d, a, dt) { d.aim = this.rotateToward(d.aim === undefined ? d.angle : d.aim, a, 5 * dt); },
    // aim (independent of the legs) and fire; returns the enemy it is dealing with
    droidFight(d, dt) {
        const reach = d.range * this.fogRangeMult(d);
        d._scan = (d._scan || 0) - dt;
        let t = d.tid ? this.getEntityById(d.tid) : null;
        if (t && (t._removed || !(t.hp > 0) || Math.hypot(t.x - d.x, t.y - d.y) > reach + 90)) t = null;
        if (d._scan <= 0) {
            d._scan = DROIDS.think + (d.id % 5) * 0.02;
            t = this.findNearestEnemy(d.x, d.y, reach, false, (e) => this.hasFireLine(d, e)) || this.findNearestEnemy(d.x, d.y, reach + 70) || null;
        }
        d.tid = t ? t.id : null;
        if (!t) return null;
        const a = Math.atan2(t.y - d.y, t.x - d.x), dist = Math.hypot(t.x - d.x, t.y - d.y);
        d.aim = this.rotateToward(d.aim === undefined ? d.angle : d.aim, a, 9 * dt);
        if (d.cooldown <= 0 && dist <= reach + (t.radius || 0) && this.angleDiff(d.aim, a) < 0.2 && this.hasFireLine(d, t)) {
            const two = this.droidLevel(d).guns === 2;
            d.barrel = two ? 1 - (d.barrel || 0) : 0;
            const s = two ? (d.barrel ? 8 : -8) : 4, m = 13;
            this.fireProjectile(d, t.x, t.y, 'rifle', { origin: { x: d.x + Math.cos(d.aim) * m - Math.sin(d.aim) * s, y: d.y + Math.sin(d.aim) * m + Math.cos(d.aim) * s }, targetId: t.id });
            d.cooldown = d.fireRate; d.muzzleFlash = 0.06; d.recoilAt = this.elapsedTime;
        }
        return t;
    },

    // ------------------------------------------------------------------ losses -----------------------------------
    onDroidLost(d) {
        const b = this.droidStationOf(d);
        this.spawnExplosion(d.x, d.y, 16, 'small');
        if (!b) return;
        const c = this.droidCfg(b);
        if (!d.recall && !c.auto) c.lost[d.lvl - 1] = Math.min(c.want[d.lvl - 1], c.lost[d.lvl - 1] + 1);
        if (this.elapsedTime - (b._drMsg === undefined ? -99 : b._drMsg) > 8) {
            b._drMsg = this.elapsedTime;
            sfx.playRadioAck('alert');
            this.showRadio(`🤖 ${d.name} DESTROYED — ${c.auto ? 'A REPLACEMENT WILL BE BUILT' : 'PRESS REBUILD LOSSES AT THE STATION TO REPLACE IT'}.`);
        }
        this.lastGridSig = null;
    },
    // the station is gone: a droid in construction is refunded when it was dismantled, the others shut down
    onDroidStationLost(b, dismantled) {
        const c = this.droidCfg(b), list = this.droidsOf(b);
        if (this.droidOpen && this._droidUi === b.id) this.closeDroidScreen(true);
        if (dismantled) {
            if (c.job) this.refundAt(b, c.job.s, c.job.f);
            for (const d of list) { const L = this.droidLevel(d), k = DROIDS.recallRefund * d.hp / d.maxHp; this.refundAt(b, Math.round(L.scrap * k), Math.round(L.fuel * k)); this.removeEntityQuiet(d); }
        } else for (const d of list) { d.recall = true; this.killEntity(d, 'station'); }
        c.job = null;
        if (list.length) this.showRadio(`🤖 DROID STATION ${dismantled ? 'DISMANTLED — ITS DROIDS WERE SCRAPPED WITH IT' : 'DESTROYED — ITS DROIDS HAVE SHUT DOWN'}.`);
    },

    // ------------------------------------------------------------------ command buttons & card -------------------
    droidStationState(b) {
        const c = this.droidCfg(b), n = this.droidsOf(b).filter(d => !d.recall).length, want = this.droidWanted(b);
        if (!want) return ['CHOOSE HOW MANY DROIDS YOU WANT', 'warn'];
        if (!b.zone) return ['NO PATROL AREA YET: THE DROIDS GUARD THE STATION', 'warn'];
        if (!this.droidPlan(b).tiles.length) return ['NO OPEN GROUND IN THE PATROL AREA', 'warn'];
        if (!c.on) return ['PATROL HALTED: THE DROIDS GUARD THE STATION', 'warn'];
        if (c.stuck >= 2) return ['THE DROIDS CANNOT REACH THE AREA: IS A WALL IN THE WAY?', 'warn'];
        if (!n) return ['BUILDING THE FIRST DROIDS', ''];
        return ['ON PATROL', 'good'];
    },
    droidStationSlots(blds, place) {
        const B = blds.filter(b => this.isDroidStation(b));
        if (!B.length) return;
        const b = B[0], c = this.droidCfg(b), n = this.droidsOf(b).length, lost = B.reduce((a, x) => a + this.droidCfg(x).lost.reduce((p, q) => p + q, 0), 0);
        place(0, { icon: 'droid_ctrl', cat: 'train', label: 'DROID CONTROL', hotkey: 'G', title: 'Droid Control', cost: `${n}/${this.droidWanted(b)} droids · up to ${DROIDS.max} per station`,
            desc: 'Choose how many droids of each level patrol, how they move, which route they take and what they do when they see an enemy.', active: !!this.droidOpen, action: () => this.openDroidScreen(b.id) });
        const zoneOn = this.targetingMode === 'zone', adding = zoneOn && this._zoneAdd;
        place(1, { icon: 'droid_area', cat: 'tactical', label: b.zone ? 'NEW AREA' : 'SET AREA', hotkey: 'Z', title: 'Set the Patrol Area', cost: 'Click and drag a rectangle anywhere on the map',
            desc: 'The droids walk there by themselves and patrol inside it. The area may be far away from the station.', active: zoneOn && !adding, action: () => this.startDroidZone(false) });
        if (b.zone) place(2, { icon: 'droid_area_add', cat: 'tactical', label: adding ? 'FINISH AREA' : 'ADD TO AREA', hotkey: 'E', title: 'Add a rectangle to the area', cost: `${this.zoneRects(b.zone).length} rectangle(s) · each must touch the area`,
            desc: 'Drag as many more rectangles as you like to give the area any shape. Press again, Q or right-click when done.', active: adding, action: () => this.startDroidZone(true) });
        place(3, { icon: c.on ? 'droid_halt' : 'droid_go', cat: 'control', label: c.on ? 'HALT PATROL' : 'START PATROL', hotkey: 'H', title: c.on ? 'Halt the Patrol' : 'Start the Patrol', cost: c.on ? 'The droids return and guard the station' : 'The droids go back to their area',
            desc: 'Everything else (numbers, area, behaviour) is kept.', active: !c.on, action: () => { const v = !c.on; B.forEach(x => this.setDroidOption(x, 'on', v)); this.updateCommandGrid(); } });
        place(4, { icon: 'droid_rebuild', cat: 'train', label: 'REBUILD LOSSES', hotkey: 'B', title: 'Rebuild destroyed Droids', cost: c.auto ? 'AUTO-REPLACE is on: losses are replaced by themselves' : `${lost} destroyed droid(s) to replace`,
            desc: 'Builds the destroyed droids again at their normal price. They walk out and rejoin the patrol.', disabled: !lost, action: () => { B.forEach(x => this.rebuildDroids(x)); this.updateCommandGrid(); } });
        place(5, { icon: 'droid_find', cat: 'tactical', label: 'SHOW DROIDS', hotkey: 'F', title: 'Show the Droids', cost: 'Moves the camera to the patrol', desc: 'Centres the view on the droids, or on their area when none is out.',
            disabled: !n && !b.zone, action: () => this.showDroids(b) });
    },
    showDroids(b) {
        const l = this.droidsOf(b), z = b.zone, p = l.find(d => d.joined) || l[0] || (z ? { x: (z.x1 + z.x2) / 2, y: (z.y1 + z.y2) / 2 } : b);
        this.panCameraToWorld(p.x, p.y);
    },
    startDroidZone(add) {
        if (add) { this.toggleZoneAdd(false); return; }
        this.buildPlacementType = null; this.updateRotateButtonUI();
        const on = !(this.targetingMode === 'zone' && !this._zoneAdd);
        this.targetingMode = on ? 'zone' : null; this._zoneAdd = false; this.zoneDrag = null;
        if (on) this.showRadio('🤖 CLICK AND DRAG A RECTANGLE: THE DROIDS WILL PATROL IT.');
        this.updateCommandGrid();
    },
    droidCommandSlots(selected, place) {
        const d = selected.find(e => e.category === 'droid'), b = d && this.droidStationOf(d);
        if (!b) return;
        place(0, { icon: 'b_droidstation', cat: 'control', label: 'SELECT STATION', hotkey: 'T', title: 'Select its Droid Patrol Station', cost: 'Droids take no direct orders', desc: 'A droid follows the settings of its station: numbers, area and behaviour are all chosen there.',
            action: () => { this.selectedIds.clear(); this.selectedIds.add(b.id); sfx.playRadioAck('select'); this.updateSelectionUI(); } });
    },
    droidGridSig(e) {
        if (e.type !== 'droidstation' || !e.drp) return '';
        const c = e.drp;
        return `|dr${c.want}${c.lost}${c.on}${c.auto}${e.zone ? this.zoneRects(e.zone).length : 0}${this.droidsOf(e).length}${!!this.droidOpen}`;
    },
    droidStatusParts(e) {
        if (e.category === 'droid') {
            const L = this.droidLevel(e);
            return [`<span style="color:${L.color}">🤖 LEVEL ${e.lvl} · ${e.act || 'STARTING UP'}</span>`, `<span class="xd">DMG: ${e.damage}${L.guns === 2 ? ' (TWO GUNS)' : ''} · RNG: ${e.range}</span>`];
        }
        if (e.type !== 'droidstation' || e.underConstruction || e.category !== 'building') return [];
        const c = this.droidCfg(e), st = this.droidStationState(e), l = this.droidsOf(e), by = [1, 2, 3].map(v => l.filter(d => d.lvl === v && !d.recall).length);
        const parts = [`<span style="color:#79c0ff">🤖 ${by.map((n, i) => `L${i + 1} ${n}/${c.want[i]}`).join(' · ')}</span>`, `<span style="color:${st[1] === 'warn' ? '#ffa657' : '#7ee787'}">${st[0]}</span>`];
        parts.push(`<span class="xd">${DROID_OPTIONS.move.opts[c.move][0]} · ${DROID_OPTIONS.route.opts[c.route][0]} · ${DROID_OPTIONS.contact.opts[c.contact][0]}</span>`);
        const j = this.droidJobText(c);
        if (j) parts.push(`<span style="color:${c.why ? '#ff7b72' : '#f2cc60'}">${j}</span>`);
        return parts;
    },
    droidJobText(c) {
        if (c.job) return `BUILDING ${DROIDS.levels[c.job.lvl - 1].name} ${Math.floor(Math.min(1, c.job.t / c.job.need) * 100)}%`;
        return c.why ? (c.why === 'nostorage' ? 'WAITING: NO STORAGE CONNECTION' : 'WAITING FOR SCRAP / OIL') : '';
    },

    // ------------------------------------------------------------------ DROID CONTROL screen ---------------------
    openDroidScreen(id) {
        const modal = document.getElementById('droid-modal'), b = this.getEntityById(id);
        if (!modal || !this.running || this.homeOpen || this.gameOver || !this.isDroidStation(b) || b.underConstruction) return false;
        this.closeControlPanel(); this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        if (!modal.dataset.bound) {
            modal.dataset.bound = '1';
            modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeDroidScreen(); });
            modal.addEventListener('click', (e) => {
                const t = e.target.closest && e.target.closest('[data-act]'), st = this.getEntityById(this._droidUi);
                if (!t || t.disabled) return;
                e.stopPropagation();
                if (t.dataset.act === 'close') { this.closeDroidScreen(); return; }
                if (!this.isDroidStation(st)) return;
                const c = this.droidCfg(st), a = t.dataset.act, k = t.dataset.k;
                if (a === 'inc' || a === 'dec') this.setDroidCount(st, +k, c.want[+k] + (a === 'inc' ? 1 : -1));
                else if (a === 'opt') this.setDroidOption(st, k, t.dataset.v);
                else if (a === 'flag') this.setDroidOption(st, k, !c[k]);
                else if (a === 'rebuild') this.rebuildDroids(st);
                else if (a === 'show') { this.closeDroidScreen(true); this.showDroids(st); }
                else if (a === 'zone' || a === 'zoneadd') { this.closeDroidScreen(true); this.selectedIds.clear(); this.selectedIds.add(st.id); this.updateSelectionUI(); this.startDroidZone(a === 'zoneadd'); }
                this.refreshDroidScreen(true);
            });
        }
        this._droidUi = id; this._droidSig = null; this.droidOpen = true;
        modal.style.display = 'flex';
        sfx.playRadioAck('select');
        this.refreshDroidScreen(true);
        return true;
    },
    closeDroidScreen(silent = false) {
        const modal = document.getElementById('droid-modal');
        if (modal) modal.style.display = 'none';
        if (!this.droidOpen) return false;
        this.droidOpen = false; this.lastGridSig = null;
        if (!silent) sfx.playRadioAck('select');
        return true;
    },
    refreshDroidScreen(force = false) {
        if (!this.droidOpen) return;
        const b = this.getEntityById(this._droidUi);
        if (!this.isDroidStation(b)) { this.closeDroidScreen(true); return; }
        const c = this.droidCfg(b), l = this.droidsOf(b), st = this.droidStationState(b), av = this.resAvailAt(b), total = this.droidWanted(b);
        const res = this.infiniteResources ? '∞' : `${Math.floor(av.scrap)} SCRAP / ${Math.floor(av.fuel)} OIL`;
        const rows = l.map(d => [d.id, d.lvl, Math.ceil(d.hp / d.maxHp * 20), this.empDisabled(d) ? 'DISABLED BY EMP' : (d.act || ''), d.name]);
        const sig = JSON.stringify([c.want, c.lost, c.on, c.move, c.route, c.contact, c.auto, c.retreat, c.job && [c.job.lvl, Math.floor(c.job.t / c.job.need * 20)], c.why, st, res, rows, b.zone && this.zoneRects(b.zone).length]);
        if (!force && sig === this._droidSig) return;
        this._droidSig = sig;
        const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
        const btn = (cls, txt, act, k, v, dis) => { const e = el('button', cls, txt); e.dataset.act = act; if (k !== undefined) e.dataset.k = k; if (v !== undefined) e.dataset.v = v; e.disabled = !!dis; return e; };
        const head = (host, txt, extra) => { const h = el('div', 'dr-head', txt); if (extra) h.appendChild(el('span', 'dr-extra', extra)); host.appendChild(h); };
        const $ = (i) => document.getElementById(i), state = $('dr-state');
        state.textContent = st[0]; state.className = st[1]; $('dr-res').textContent = `CONNECTED STORAGE: ${res}`;
        // 1 — numbers
        const L = $('dr-left'); L.innerHTML = '';
        head(L, '1. HOW MANY DROIDS', `${total} / ${DROIDS.max}`);
        const cards = el('div', 'dr-cards'); L.appendChild(cards);
        DROIDS.levels.forEach((d, i) => {
            const k = el('div', 'dr-card'); k.style.setProperty('--dc', d.color);
            const cv = el('canvas'); cv.width = cv.height = 36; const cx = cv.getContext('2d'); cx.translate(18, 20); cx.rotate(-Math.PI / 2); this.drawDroidArt(cx, i + 1, 0, 0, 0, 0); k.appendChild(cv);
            k.appendChild(el('div', 'dr-lv', `LEVEL ${i + 1}`)); k.appendChild(el('div', 'dr-nm', d.name)); k.appendChild(el('div', 'dr-tx', d.text));
            k.appendChild(el('div', 'dr-stat', `${d.hp} HP · ${Math.round(d.damage / d.fireRate)} DMG/S`)); k.appendChild(el('div', 'dr-price', `${d.scrap} SCRAP / ${d.fuel} OIL EACH`));
            const s = el('div', 'dr-step'); s.appendChild(btn('dr-pm', '−', 'dec', i, undefined, c.want[i] <= 0)); s.appendChild(el('span', 'dr-n', String(c.want[i]))); s.appendChild(btn('dr-pm', '+', 'inc', i, undefined, total >= DROIDS.max)); k.appendChild(s);
            const have = l.filter(x => x.lvl === i + 1 && !x.recall).length;
            k.appendChild(el('div', 'dr-have', c.want[i] ? `${have} OF ${c.want[i]} READY` : (have ? `${have} RETURNING` : '')));
            cards.appendChild(k);
        });
        const job = this.droidJobText(c); L.appendChild(el('div', 'dr-note' + (c.why ? ' warn' : ''), job || 'Droids are built one after another and paid when their construction starts. They use no Command Pop.'));
        head(L, 'YOUR DROIDS');
        const roll = el('div', 'dr-roll'); L.appendChild(roll);
        if (!rows.length) roll.appendChild(el('div', 'dr-note', 'None yet.'));
        for (const r of rows) { const e = el('div', 'dr-row'), bar = el('span', 'dr-bar'), f = el('i'); f.style.width = r[2] * 5 + '%'; bar.appendChild(f); const nm = el('b', '', r[4]); nm.style.color = DROIDS.levels[r[1] - 1].color; e.append(nm, bar, el('span', 'dr-act', r[3])); roll.appendChild(e); }
        // 2 — area, 3 — behaviour
        const R = $('dr-right'); R.innerHTML = '';
        head(R, '2. WHERE THEY PATROL', b.zone ? 'AREA SET' : 'NOT SET');
        const z = el('div', 'dr-btns'); z.append(btn('tactical-btn', b.zone ? 'DRAW A NEW AREA' : 'DRAW THE AREA', 'zone'), btn('tactical-btn', 'ADD TO AREA', 'zoneadd', undefined, undefined, !b.zone), btn('tactical-btn', 'SHOW DROIDS', 'show', undefined, undefined, !b.zone && !l.length)); R.appendChild(z);
        head(R, '3. HOW THEY BEHAVE');
        for (const key of ['move', 'route', 'contact']) {
            const O = DROID_OPTIONS[key]; R.appendChild(el('div', 'dr-lab', O.title));
            const row = el('div', 'dr-seg'); for (const v of Object.keys(O.opts)) row.appendChild(btn('dr-opt' + (c[key] === v ? ' on' : ''), O.opts[v][0], 'opt', key, v)); R.appendChild(row);
            R.appendChild(el('div', 'dr-help', O.opts[c[key]][1]));
        }
        const flag = (key, name, on, off) => { const e = btn('dr-flag' + (c[key] ? ' on' : ''), '', 'flag', key); e.append(el('b', '', `${name}: ${c[key] ? 'ON' : 'OFF'}`), el('span', '', c[key] ? on : off)); R.appendChild(e); };
        flag('auto', 'REPLACE LOSSES', 'Destroyed droids are rebuilt and paid for by themselves.', 'Destroyed droids are only rebuilt when you say so.');
        const lost = c.lost.reduce((a, v) => a + v, 0);
        if (!c.auto) R.appendChild(btn('tactical-btn', `REBUILD LOSSES (${lost})`, 'rebuild', undefined, undefined, !lost));
        flag('retreat', 'RETREAT TO REPAIR', 'Below 35% health a droid walks home, is repaired for Scrap and comes back.', 'Droids fight to the end.');
        flag('on', 'PATROL', 'The droids are out on patrol.', 'The droids wait at the station and guard it.');
    },

    // ------------------------------------------------------------------ drawing ----------------------------------
    // legs along `leg` (relative), body along 0; `step` = walking swing, `kick` = recoil of the two barrels
    drawDroidArt(ctx, lvl, leg, step, kickL, kickR) {
        ctx.save(); ctx.rotate(leg);
        const w = lvl === 3 ? 6 : 4;
        ctx.fillStyle = '#0d1117'; ctx.fillRect(-4 + step, -w - 3, 8, 5); ctx.fillRect(-4 - step, w - 2, 8, 5);
        ctx.fillStyle = '#59636e'; ctx.fillRect(-3 + step, -w - 2, 6, 3); ctx.fillRect(-3 - step, w - 1, 6, 3);
        ctx.restore();
        const g = SpriteBank['droid_gun_' + lvl], b = SpriteBank['droid_body_' + lvl];
        if (lvl === 3) { ctx.drawImage(g, -2 - kickL, -11); ctx.drawImage(g, -2 - kickR, 5); } else ctx.drawImage(g, -2 - kickR, 1);
        ctx.drawImage(b, -16, -16);
    },
    renderDroid(ctx, d, sel) {
        const moving = this.isAnimMoving(d), dead = this.empDisabled(d), aim = d.aim === undefined ? d.angle : d.aim;
        const kick = this.recoilOffset(d, { dist: 2, kick: 0.02, ret: 0.09 }), two = d.lvl === 3;
        ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(aim);
        this.drawDroidArt(ctx, d.lvl, d.angle - aim, moving && !dead ? Math.sin(this.animPhase(d)) * 3 : 0, two && !d.barrel ? kick : 0, !two || d.barrel ? kick : 0);
        if (d.muzzleFlash > 0) { const s = two ? (d.barrel ? 8 : -8) : 4; ctx.fillStyle = '#ffd166'; ctx.fillRect(14, s - 2, 6, 4); ctx.fillStyle = '#fff'; ctx.fillRect(14, s - 1, 3, 2); }
        ctx.restore();
        if ((d.hp < d.maxHp || sel) && this.overlayOn('health')) this.renderHealthBar(ctx, d.x, d.y - d.radius - 8, 22, d.hp, d.maxHp, this.droidLevel(d).color);
    },
    // station or droid selected: the area, the route and where the teams are heading
    renderDroidOverlay(ctx) {
        const seen = new Set();
        for (const id of this.selectedIds) {
            const e = this.getEntityById(id), b = e && (e.category === 'droid' ? this.droidStationOf(e) : (this.isDroidStation(e) ? e : null));
            if (!b || seen.has(b.id) || !b.zone || b.underConstruction) continue;
            seen.add(b.id);
            this.renderDeliveryZone(ctx, b.zone, false, 'droid');
            const c = this.droidCfg(b), plan = this.droidPlan(b), pts = c.route === 'edge' ? plan.edge : (c.route === 'sweep' ? plan.sweep : []);
            ctx.save();
            ctx.strokeStyle = 'rgba(121, 192, 255, 0.35)'; ctx.lineWidth = 2; ctx.setLineDash([3, 7]);
            ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); if (c.route === 'edge' && pts.length > 2) ctx.closePath(); ctx.stroke();
            ctx.setLineDash([]); ctx.strokeStyle = '#79c0ff';
            if (c.on) for (const t of c.tm) if (t && t.x !== undefined) { ctx.beginPath(); ctx.arc(t.x, t.y, 7, 0, Math.PI * 2); ctx.stroke(); }
            ctx.restore();
        }
    },
    resetDroids() { this.closeDroidScreen(true); this._drF = -1; this._drBy = null; }
});
