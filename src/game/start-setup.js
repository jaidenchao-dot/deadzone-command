'use strict';
// V15 (starting situations): on every NEW GAME the player must choose one of three starts (#start-setup-modal):
//   easy        — a base fully enclosed by walls (gates at the back), 2 howitzers + 6 wall turrets at the front, Barracks
//                 Housing, Armory, Barracks, storage, a 20-man battalion, an Abrams, a supply truck, 2 full Humvees
//   medium      — walls at the front only, 1 howitzer + 4 wall turrets, Barracks, Armory, storage, a 10-man battalion,
//                 a supply truck, 2 full Humvees
//   experienced — the classic start (the squad in startNewGame + the ruined perimeter in starting-base.js), unchanged
// The front is north (the city side), the back is south (the harbour). Independent of Settings -> Campaign Difficulty
// (waves, economy). The working depot and the damaged rail yard of starting-base.js exist in every start, and (owner
// follow-up to the V15 supply update) so does a finished, empty SUPPLY FACTORY beside the Command Center
// (START_SUPPLY_FACTORY, placeStartSupplyFactory).
// All positions are tile offsets from the HQ tile; a 2x2 structure at (dc, dr) covers dc-1..dc x dr-1..dr.

const START_SETUP_ORDER = ['easy', 'medium', 'experienced'];
const START_SUPPLY_FACTORY = [5, 3];   // planned tile offset of the 2x2 Supply Factory (covers 4..5 x 2..3), every start
const START_RING = { c0: -12, c1: 13, front: -12, back: 9 };
const START_SETUPS = {
    easy: {
        name: 'EASY', color: '#3fb950',
        blurb: 'A finished fortress and a strong army.',
        list: ['Walls all around the base, gates at the back', '6 turrets on the front wall, 2 howitzers', 'Barracks, Armory, storage depot, Barracks Housing', 'Supply Factory', '20-man battalion', '1 Abrams tank, 2 full Humvees, 1 supply truck'],
        ring: true, gates: [-7, -6, -5, 6, 7, 8],
        turrets: [-10, -6, -2, 3, 7, 11],
        // housing is fully upgraded (+32 Command Pop) so this army fits under the command limit
        blds: [['artillery', -4, -9], ['artillery', 6, -9], ['barracks', -6, -2], ['armory', 7, -2], ['housing', -10, -2, 2]],
        troops: [['rifleman', 9], ['shotgunner', 4], ['heavy', 2], ['sniper', 2], ['medic', 1], ['engineer', 2]],
        vehicles: [['humvee', 114, 34], ['humvee', 160, 34], ['supplytruck', 70, 96], ['abrams', 310, 40]]
    },
    medium: {
        name: 'MEDIUM', color: '#d29922',
        blurb: 'A defended front line. The sides and the back are open.',
        list: ['Walls at the front only', '4 turrets on the front wall, 1 howitzer', 'Barracks, Armory, storage depot', 'Supply Factory', '10-man battalion', '2 full Humvees, 1 supply truck'],
        ring: false, gates: [],
        turrets: [-8, -3, 4, 9],
        blds: [['artillery', 1, -9], ['barracks', -6, -2], ['armory', 7, -2]],
        troops: [['rifleman', 5], ['shotgunner', 2], ['heavy', 1], ['medic', 1], ['engineer', 1]],
        vehicles: [['humvee', 114, 34], ['humvee', 160, 34], ['supplytruck', 70, 96]]
    },
    experienced: {
        name: 'EXPERIENCED', color: '#f85149',
        blurb: 'The classic start: a small squad in the ruins of an old base.',
        list: ['Broken walls you have to repair', 'No turrets, no howitzers', 'Storage depot and Supply Factory', '4 soldiers', '2 Humvees with a gunner each, 1 supply truck'],
        classic: true
    }
};

// every fortification tile of a start: [dc, dr, 'wall' | 'gate', 'h' | 'v']
function startSetupWalls(S) {
    const R = START_RING, out = [];
    for (let c = R.c0; c <= R.c1; c++) out.push([c, R.front, 'wall', 'h']);
    if (!S.ring) return out;
    for (let r = R.front + 1; r < R.back; r++) { out.push([R.c0, r, 'wall', 'v']); out.push([R.c1, r, 'wall', 'v']); }
    for (let c = R.c0; c <= R.c1; c++) out.push([c, R.back, S.gates.includes(c) ? 'gate' : 'wall', 'h']);
    return out;
}

defineGameMethods({
    // ------------------------------------------------------------------ the choice --------------------------------
    // Opens the chooser; `onPick(key)` runs once with the chosen start, `onCancel` when it is closed without a choice.
    openStartSetup(onPick, onCancel) {
        const modal = document.getElementById('start-setup-modal');
        this._startPick = { onPick, onCancel };
        const wrap = document.getElementById('start-setup-cards');
        wrap.textContent = '';
        const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
        for (const key of START_SETUP_ORDER) {
            const S = START_SETUPS[key];
            const card = el('button', 'ss-card');
            card.type = 'button';
            card.dataset.start = key;
            card.style.setProperty('--ss-col', S.color);
            card.appendChild(el('span', 'ss-title', S.name));
            card.appendChild(this.startSetupPreview(S));
            card.appendChild(el('span', 'ss-blurb', S.blurb));
            const ul = el('span', 'ss-list');
            for (const line of S.list) ul.appendChild(el('span', 'ss-item', line));
            card.appendChild(ul);
            card.addEventListener('click', () => this.pickStartSetup(key));
            wrap.appendChild(card);
        }
        const cancel = document.getElementById('btn-start-setup-cancel');
        cancel.onclick = () => this.cancelStartSetup();
        this.bindTutorialToggle();   // Tutorial: TUTORIAL ON / OFF for this game
        modal.style.display = 'flex';
    },
    closeStartSetup() {
        const p = this._startPick;
        delete this._startPick;
        document.getElementById('start-setup-modal').style.display = 'none';
        return p;
    },
    pickStartSetup(key) {
        const p = this.closeStartSetup();
        if (p && p.onPick) p.onPick(key);
    },
    cancelStartSetup() {
        const p = this.closeStartSetup();
        if (p && p.onCancel) p.onCancel();
    },
    // small plan of the base, drawn from the same tables that build it (north = up)
    startSetupPreview(S) {
        const cv = document.createElement('canvas'), p = 6, C0 = -14, R0 = -14;
        cv.width = 30 * p; cv.height = 26 * p; cv.className = 'ss-plan';
        const x = cv.getContext('2d');
        const box = (dc, dr, w, h, col) => { x.fillStyle = col; x.fillRect((dc - C0) * p, (dr - R0) * p, w * p, h * p); };
        const dot = (dc, dr, r, col) => { x.fillStyle = col; x.fillRect(Math.round((dc - C0) * p - r), Math.round((dr - R0) * p - r), r * 2, r * 2); };
        x.fillStyle = '#1f2329'; x.fillRect(0, 0, cv.width, cv.height);
        box(START_BASE_PLAN.railSpan[0], START_BASE_PLAN.railRows[0] + 0.35, START_BASE_PLAN.railSpan[1] - START_BASE_PLAN.railSpan[0] + 1, 0.3, '#4a4038');
        box(-1.5, -1.5, 3, 3, '#58a6ff');
        const [sc, sr] = START_BASE_PLAN.depot[0];
        box(sc - 1, sr - 1, 2, 2, '#a88b5a');
        box(START_SUPPLY_FACTORY[0] - 1, START_SUPPLY_FACTORY[1] - 1, 2, 2, '#56d4dd');   // the Supply Factory (every start)
        if (S.classic) {
            for (const [c, r, k] of START_BASE_PLAN.walls) box(c + 0.15, r + 0.15, 0.7, 0.7, k === 's' ? '#8b949e' : '#484f58');
            for (const [px, py] of [[66, 18], [46, -46], [76, -40], [94, -12]]) dot(px / 32, py / 32, 1.5, '#7ee787');
            for (const [px, py] of [[114, 34], [70, 96], [152, -8]]) dot(px / 32, py / 32, 3, '#3fb950');
            return cv;
        }
        for (const [c, r, t] of startSetupWalls(S)) box(c, r, 1, 1, t === 'gate' ? '#d29922' : '#8b949e');
        for (const c of S.turrets) box(c + 0.1, START_RING.front - 0.4, 0.8, 1.2, '#ff7b72');
        for (const [t, dc, dr] of S.blds) box(dc - 1, dr - 1, 2, 2, t === 'artillery' ? '#ff7b72' : '#a371f7');
        for (const o of this.startTroopSpots(S)) dot(o.dx / 32, o.dy / 32, 1.5, '#7ee787');
        for (const [, dx, dy] of S.vehicles) dot(dx / 32, dy / 32, 3, '#3fb950');
        return cv;
    },

    // ------------------------------------------------------------------ building the start ------------------------
    // the battalion parades in rows of ten between the rail yard and the Command Center, facing the city
    startTroopSpots(S) {
        const types = [];
        for (const [t, n] of S.troops) for (let i = 0; i < n; i++) types.push(t);
        return types.map((type, i) => ({ type, dx: ((i % 10) - 4.5) * 28, dy: -124 + Math.floor(i / 10) * 30 }));
    },
    // nearest free 2x2 ground to the planned offset (the plan itself on the New York map)
    startFindGround(hc, hr, dc, dr) {
        for (let d = 0; d <= 5; d++) for (let y = -d; y <= d; y++) for (let x = -d; x <= d; x++) {
            if (Math.max(Math.abs(x), Math.abs(y)) !== d) continue;
            if (this.sbGround(hc + dc + x - 1, hr + dr + y - 1, 2)) return { x: (hc + dc + x) * TILE_SIZE, y: (hr + dr + y) * TILE_SIZE };
        }
        return null;
    },
    // owner follow-up (V15 supply update): every start has a finished Supply Factory beside the Command Center. It
    // starts EMPTY (the HQ already holds its 20,000 starting supply); nearest free 2x2 ground that no unit / vehicle
    // stands on, so nobody has to be moved (no random numbers drawn).
    placeStartSupplyFactory(hq) {
        if (!hq) return null;
        const T = TILE_SIZE, hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T), [dc, dr] = START_SUPPLY_FACTORY;
        const clearOfMobiles = (x, y) => !this.entities.some(e => !e._removed && (e.category === 'unit' || e.category === 'vehicle' || e.category === 'zombie' || e.category === 'survivor' || e.category === 'merc')
            && Math.abs(e.x - x) < T + (e.radius || 12) && Math.abs(e.y - y) < T + (e.radius || 12));
        for (let d = 0; d <= 8; d++) for (let y = -d; y <= d; y++) for (let x = -d; x <= d; x++) {
            if (Math.max(Math.abs(x), Math.abs(y)) !== d) continue;
            const c = hc + dc + x, r = hr + dr + y;
            if (!this.sbGround(c - 1, r - 1, 2) || !clearOfMobiles(c * T, r * T)) continue;
            const b = this.createBuilding('supplyfactory', c * T, r * T, true);
            b.startFactory = true;   // (the harness's clearWorldUpdate() takes it away with the rest of the starting base)
            const sb = this.startBase;
            if (sb && sb.decor) sb.decor = sb.decor.filter(o => !(Math.abs(o.x - b.x) < T + 24 && Math.abs(o.y - b.y) < T + 24));
            this.resMarkDirty(); this._supH = null;
            return b;
        }
        return null;
    },
    deployStartSetup(S, hq) {
        const T = TILE_SIZE, hc = Math.floor(hq.x / T), hr = Math.floor(hq.y / T), north = -Math.PI / 2;
        // 1. walls & gates, then the turrets mounted on the front sections
        const front = new Map();
        for (const [dc, dr, type, o] of startSetupWalls(S)) {
            if (!this.sbGround(hc + dc, hr + dr)) continue;
            const w = this.createBuilding(type, (hc + dc) * T + 16, (hr + dr) * T + 16, true, o === 'v' ? 1 : 0);
            if (dr === START_RING.front) front.set(dc, w);
        }
        for (const dc of S.turrets) {
            const w = front.get(dc);
            if (!w) continue;
            const t = this.createBuilding('turret', w.x, w.y, true);
            t.mountedOn = w.id; t.elevated = true; t.angle = north;
            w.mountedTurret = t.id;
        }
        this.rebuildWallIndex();
        // 2. buildings and howitzers
        for (const [type, dc, dr, tier] of S.blds) {
            const p = this.startFindGround(hc, hr, dc, dr);
            if (!p) continue;
            const b = this.createBuilding(type, p.x, p.y, true);
            if (tier) b.tier = tier;
            if (type === 'artillery') b.angle = north;
        }
        // 3. the old base's litter is cleared away from everything that stands now
        const sb = this.startBase;
        if (sb) sb.decor = sb.decor.filter(d => !this.entities.some(e => e.category === 'building' && !e.railFlat && Math.abs(e.x - d.x) < this.bldHalfExt(e).hx + 24 && Math.abs(e.y - d.y) < this.bldHalfExt(e).hy + 24));
        // 4. the battalion = squad 1 (selected), the vehicles = squad 2
        const vehicles = S.vehicles.map(([type, dx, dy]) => {
            const v = this.createStartVehicle(type, hq.x, hq.y, [[dx, dy], [dx + 40, dy + 60], [dx - 30, dy + 90]]);
            v.angle = north;
            if (v.turretAngle !== undefined) v.turretAngle = north;
            // a full Humvee: the gunner it ships with + riflemen on every other seat
            if (type === 'humvee') while (this.passengerLoad(v) < v.capacity && this.crewNewVehicle(v));
            return v;
        });
        const troops = this.startTroopSpots(S).map(o => { const u = this.createUnit(o.type, hq.x + o.dx, hq.y + o.dy); u.angle = north; return u; });
        this.selectedIds = new Set(vehicles.map(v => v.id));
        this.assignControlGroup(2, false);
        this.selectedIds = new Set(troops.map(u => u.id));
        this.assignControlGroup(1, false);
        this.resMarkDirty();
    }
});
