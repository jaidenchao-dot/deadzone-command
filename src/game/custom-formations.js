'use strict';
// Formation System Revamp: CUSTOM FORMATIONS
// ---------------------------------------------------------------------------------------------------------------
// The player draws their own formations in the FORMATION EDITOR (dock: CUSTOM ▾ → FORMATION EDITOR, or the ✎ button)
// and uses them exactly like LINE / WEDGE / BOX: right-click moves, the hold-R preview, Shift waypoints. Nothing about
// the built-in formations changes.
//   • A formation = a list of SLOTS on a grid around the ANCHOR (the point you click; the front is "up" in the editor
//     and turns with the move direction or hold-R). The list order is the FILL ORDER: with fewer troops than slots the
//     lowest numbers fill first.
//   • Every slot has a ROLE (which troops may take it: ANY, INFANTRY, VEHICLE, ARMOR, AIRCRAFT, SUPPLY, RIFLEMAN,
//     SHOTGUN, HEAVY MG, SNIPER, MEDIC, ENGINEER, MECHANIC, HAVOC) and a STANCE (what the unit does once it got there:
//     NORMAL / HOLD / ENGAGE). Specific roles are filled first, then ARMOR / AIRCRAFT, then INFANTRY / VEHICLE, then
//     ANY; inside one tier the slot order decides and the nearest matching unit (in the formation's own frame, so
//     troops on the left stay on the left) takes the slot. Troops no slot accepts line up in rows behind it.
//   • Formation-wide: SPACING (×0.6–×2.0 of the LINE spacing), MOVEMENT (STAY TOGETHER = every ground unit moves at
//     the slowest member's speed / OWN SPEED) and FACE THE FRONT on arrival (soldiers turn, idle turrets rest that way).
// Behaviour lives on the ordinary move order (`o.form = { name, stance, face, pace }`, command-queue.js) so Shift
// queues, Stop, saves and every other order keep working: a new order clears it (`formMove`, `formEngage`,
// `formFace`, `formHome`), arrival applies it (`formationArrive`, from friendly-units.js).
// The library is a player preference kept in localStorage (`FORMATION_STORE`, like the Guidebook progress), not in a
// save; a save remembers the ACTIVE custom formation (`activeFormation` = 'custom:<id>' + the `activeFormDef`
// snapshot) and puts it back into the library on load if it is missing there.
const FORMATION_STORE = 'dz_custom_formations';
const CUSTOM_FORM = {
    maxForms: 12,          // formations in the library
    // V15 (owner: "Remove the formation creator unit cap"): no slot limit any more — a formation holds as many troops as
    // the editor grid has cells (25 x 19 = 475); troops no slot accepts still line up behind it as before
    maxSlots: Infinity,    // slots per formation (was 40)
    half: { c: 12, r: 9 }, // editor grid = 25 x 19 cells around the anchor (V15: was 17 x 13)
    cellPx: 22,            // editor cell (canvas px; V15: 28 -> 22 so the larger grid keeps about the same size)
    worldSpacing: 28,      // world px between neighbouring cells at SPACING x1.0 (= the LINE formation's spacing)
    spacingMin: 0.5, spacingMax: 2.0,
    nameMax: 18, undoMax: 40,
    leash: 28,             // an ENGAGE unit with nothing in sight walks back to its slot once it is further than this
    homeStop: 6
};
// Formation System Additions (owner checklist): the editor's role picker has a GENERAL section (ANY, INFANTRY, VEHICLE…)
// and a SPECIFIC TROOPS section with one tab per branch (`group`). `unit` / `veh` / `hz` = the exact troop behind a
// specific role — what the Army Command Center raises for that slot (army-command.js)
const FORM_ROLE_TABS = [
    { key: 'infantry', label: 'INFANTRY' }, { key: 'vehicles', label: 'VEHICLES' }, { key: 'aircraft', label: 'AIRCRAFT' },
    { key: 'hazmat', label: 'HAZMAT' }, { key: 'havoc', label: 'HAVOC' }
];
const FORM_ARMOR = new Set(['humvee', 'mrap', 'stryker', 'bradley', 'abrams', 'flameapc', 'rockettruck']);
// tier -1 = one exact unit type, 0 = specific troop type, 1 = vehicle / aircraft class, 2 = infantry / vehicle, 3 = anything
const FORM_ROLES = [
    { key: 'any', label: 'ANY', tag: '', tier: 3, col: '#c9d1d9', desc: 'Any unit or vehicle.', match: () => true },
    { key: 'infantry', label: 'INFANTRY', tag: 'IN', tier: 2, col: '#7ee787', desc: 'Any soldier (HAVOC Marines and survivors included).', match: u => u.category === 'unit' },
    { key: 'vehicle', label: 'VEHICLE', tag: 'VH', tier: 2, col: '#ffa657', desc: 'Any ground vehicle.', match: u => u.category === 'vehicle' && !u.canFly },
    { key: 'armor', label: 'ARMOR', tag: 'AR', tier: 1, col: '#ff7b72', desc: 'Combat vehicles: Humvee, MRAP, Stryker, Bradley, Abrams, Flame APC, rocket truck.', match: u => u.category === 'vehicle' && FORM_ARMOR.has(u.type) },
    { key: 'air', label: 'AIRCRAFT', tag: 'AI', tier: 1, col: '#79c0ff', desc: 'Helicopters and planes.', match: u => !!u.canFly },
    { key: 'supply', label: 'SUPPLY', tag: 'SP', tier: 0, col: '#f2cc60', desc: 'Supply trucks.', match: u => u.category === 'vehicle' && !!u.supply && !u.canFly },
    { key: 'rifleman', label: 'RIFLEMAN', tag: 'RF', tier: 0, col: '#7ee787', desc: 'Assault Riflemen (also hazmat riflemen).', match: u => u.type === 'rifleman', group: 'infantry', unit: 'rifleman', icon: 'u_rifleman' },
    { key: 'shotgunner', label: 'SHOTGUN', tag: 'SG', tier: 0, col: '#7ee787', desc: 'Breacher Shotgunners.', match: u => u.type === 'shotgunner', group: 'infantry', unit: 'shotgunner', icon: 'u_shotgunner' },
    { key: 'heavy', label: 'HEAVY MG', tag: 'MG', tier: 0, col: '#7ee787', desc: 'Heavy M249 Gunners.', match: u => u.type === 'heavy', group: 'infantry', unit: 'heavy', icon: 'u_heavy' },
    { key: 'sniper', label: 'SNIPER', tag: 'SN', tier: 0, col: '#7ee787', desc: 'Recon Snipers.', match: u => u.type === 'sniper', group: 'infantry', unit: 'sniper', icon: 'u_sniper' },
    { key: 'medic', label: 'MEDIC', tag: 'MD', tier: 0, col: '#7ee787', desc: 'Combat Medics (and the HAVOC Combat Medic).', match: (u, g) => g.isMedicUnit(u), group: 'infantry', unit: 'medic', icon: 'u_medic' },
    { key: 'engineer', label: 'ENGINEER', tag: 'EN', tier: 0, col: '#7ee787', desc: 'Combat Engineers.', match: u => u.type === 'engineer', group: 'infantry', unit: 'engineer', icon: 'u_engineer' },
    { key: 'mechanic', label: 'MECHANIC', tag: 'MC', tier: 0, col: '#7ee787', desc: 'Combat Mechanics.', match: u => u.type === 'mechanic' || u.type === 'surv_mechanic', group: 'infantry', unit: 'mechanic', icon: 'u_mechanic' },
    { key: 'havoc', label: 'HAVOC', tag: 'HX', tier: 0, col: '#ff9bce', desc: 'HAVOC Marines (any role).', match: u => !!u.havoc },
    // exact unit types (Formation System Additions)
    { key: 'fooddelivery', label: 'FOOD RUNNER', tag: 'FD', tier: -1, col: '#7ee787', desc: 'Food Delivery Personnel.', match: u => u.type === 'fooddelivery', group: 'infantry', unit: 'fooddelivery', icon: 'u_fooddelivery' },
    { key: 'commander', label: 'COMMANDER', tag: 'CO', tier: -1, col: '#f2cc60', desc: 'Field Commanders (command aura + RALLY).', match: u => u.type === 'commander', group: 'infantry', unit: 'commander', icon: 'u_commander' },   // owner request (V15 small additions)
    { key: 'riot', label: 'RIOT SHIELD', tag: 'RS', tier: -1, col: '#79c0ff', desc: 'Riot Shield Troopers.', match: u => u.type === 'riot', group: 'infantry', unit: 'riot', icon: 'u_riot' },   // owner request (V15)
    ...[['humvee', 'HUMVEE', 'HV'], ['mrap', 'MRAP', 'MR'], ['stryker', 'STRYKER', 'SK'], ['bradley', 'BRADLEY', 'BR'], ['abrams', 'ABRAMS', 'AB'], ['flameapc', 'FLAME APC', 'FA'], ['rockettruck', 'ROCKET TRUCK', 'RT']]
        .map(([t, label, tag]) => ({ key: t, label, tag, tier: -1, col: '#ff7b72', desc: VEHICLE_DEFS[t].name + '.', match: u => u.category === 'vehicle' && u.type === t, group: 'vehicles', unit: t, veh: true, icon: 'v_' + t })),
    ...[['supplytruck', 'SUPPLY TRUCK', 'ST'], ['heavysupply', 'HEAVY SUPPLY', 'HS'], ['trackedsupply', 'TRACKED SUP.', 'TS']]
        .map(([t, label, tag]) => ({ key: t, label, tag, tier: -1, col: '#f2cc60', desc: VEHICLE_DEFS[t].name + '.', match: u => u.category === 'vehicle' && u.type === t, group: 'vehicles', unit: t, veh: true, icon: 'v_' + t })),
    ...[['blackhawk', 'BLACK HAWK', 'BH'], ['apache', 'APACHE', 'AP'], ['chinook', 'SUP. CHINOOK', 'CH'], ['chinook_transport', 'TR. CHINOOK', 'TC'], ['bomber', 'BOMBER', 'BM'], ['strikejet', 'STRIKE JET', 'SJ']]
        .map(([t, label, tag]) => ({ key: t, label, tag, tier: -1, col: '#79c0ff', desc: VEHICLE_DEFS[t].name + '.', match: u => u.category === 'vehicle' && u.type === t, group: 'aircraft', unit: t, veh: true, icon: 'v_' + t })),
    ...[['rifleman', 'HZ RIFLEMAN', 'RF'], ['shotgunner', 'HZ SHOTGUN', 'SG'], ['heavy', 'HZ HEAVY MG', 'MG'], ['sniper', 'HZ SNIPER', 'SN'], ['engineer', 'HZ ENGINEER', 'EN']]
        .map(([t, label, tag]) => ({ key: 'hz_' + t, label, tag, tier: -1, col: '#ff9f43', desc: 'Hazmat ' + UNIT_DEFS[t].name + ' — sealed suit, immune to radiation.', match: u => u.type === t && !!u.hazmat, group: 'hazmat', unit: t, hz: true, icon: 'u_' + t })),
    ...[['commander', 'COMMANDER', 'CO'], ['medic', 'H-MEDIC', 'CM'], ['bulwark', 'BULWARK', 'BW'], ['incinerator', 'INCINERATOR', 'IC'], ['gunner', 'H-GUNNER', 'HG'], ['demo', 'DEMOLITION', 'DM'], ['assault', 'ASSAULT', 'AS']]
        .map(([r, label, tag]) => ({ key: 'havoc_' + r, label, tag, tier: -1, col: '#ff9bce', desc: UNIT_DEFS['havoc_' + r].name + '. (HAVOC Marines only come from the Battalion HQ — an Army Command Center cannot raise them.)', match: u => u.havoc === r, group: 'havoc', icon: 't_havoc' }))
];
const FORM_ROLE = Object.fromEntries(FORM_ROLES.map(r => [r.key, r]));
const FORM_STANCES = {
    normal: { label: 'NORMAL', col: '#7ee787', desc: 'Moves to its slot and then behaves as usual (its own Auto Pursue setting).' },
    hold: { label: 'HOLD', col: '#58a6ff', desc: 'Holds the slot once there, like HOLD [H]: never leaves it to chase, engineers / mechanics do not wander off. Still fires at anything in range.' },
    engage: { label: 'ENGAGE', col: '#ff7b72', desc: 'Once there it chases enemies it spots (Auto Pursue for this slot only) and walks back to its slot when nothing is left in sight.' }
};
const FORM_TEMPLATES = [
    { key: 'line', label: 'LINE' }, { key: 'column', label: 'COLUMN' }, { key: 'wedge', label: 'WEDGE' },
    { key: 'vee', label: 'VEE' }, { key: 'echelon', label: 'ECHELON' }, { key: 'box', label: 'BOX' },
    { key: 'ring', label: 'RING' }, { key: 'diamond', label: 'DIAMOND' }, { key: 'staggered', label: 'STAGGERED' }
];
const isCustomFormKey = (k) => typeof k === 'string' && k.startsWith('custom:');

// grid cells of a starting shape with n slots (front = negative r), in fill order
function formTemplateCells(kind, n) {
    const out = [], seen = new Set();
    const add = (c, r) => { const k = c + ',' + r; if (seen.has(k) || Math.abs(c) > CUSTOM_FORM.half.c || Math.abs(r) > CUSTOM_FORM.half.r) return; seen.add(k); out.push({ c, r }); };
    const evenly = (list) => { for (let i = 0; i < n && i < list.length; i++) { const p = list[Math.floor(i * list.length / Math.min(n, list.length))]; add(p.c, p.r); } };
    if (kind === 'line') {
        const cols = Math.min(n, 9);
        for (let i = 0; i < n; i++) { const row = Math.floor(i / cols), col = i % cols, cnt = Math.min(cols, n - row * cols); add(col - Math.floor(cnt / 2), row); }
    } else if (kind === 'column') {
        const w = n > 6 ? 2 : 1;
        for (let i = 0; i < n; i++) add(w === 2 ? (i % 2 ? 1 : -1) : 0, Math.floor(i / w) - Math.floor((Math.ceil(n / w) - 1) / 2));
    } else if (kind === 'wedge' || kind === 'vee') {
        add(0, 0);
        for (let i = 1; i < n; i++) { const k = Math.ceil(i / 2), side = i % 2 ? -1 : 1; add(side * k, kind === 'wedge' ? k : -k); }
    } else if (kind === 'echelon') {
        const off = Math.floor((n - 1) / 2);
        for (let i = 0; i < n; i++) add(i - off, i - off);
    } else if (kind === 'box') {
        const s = Math.ceil(n / 4) + 1, o = Math.floor((s - 1) / 2), per = [];
        for (let i = 0; i < s - 1; i++) per.push({ c: i - o, r: -o });
        for (let i = 0; i < s - 1; i++) per.push({ c: s - 1 - o, r: i - o });
        for (let i = 0; i < s - 1; i++) per.push({ c: s - 1 - i - o, r: s - 1 - o });
        for (let i = 0; i < s - 1; i++) per.push({ c: -o, r: s - 1 - i - o });
        evenly(per);
    } else if (kind === 'diamond') {
        const R = Math.max(1, Math.ceil(n / 4)), per = [];
        for (let i = 0; i < R; i++) per.push({ c: i, r: -R + i });
        for (let i = 0; i < R; i++) per.push({ c: R - i, r: i });
        for (let i = 0; i < R; i++) per.push({ c: -i, r: R - i });
        for (let i = 0; i < R; i++) per.push({ c: -R + i, r: -i });
        evenly(per);
    } else if (kind === 'ring') {
        for (let R = Math.max(1, Math.ceil(n / 5.5)); R <= CUSTOM_FORM.half.r; R++) {
            const pts = [], s2 = new Set();
            for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * Math.PI * 2 / n, c = Math.round(R * Math.cos(a)), r = Math.round(R * Math.sin(a)); if (!s2.has(c + ',' + r)) { s2.add(c + ',' + r); pts.push({ c, r }); } }
            if (pts.length === n || R === CUSTOM_FORM.half.r) { pts.forEach(p => add(p.c, p.r)); break; }
        }
    } else if (kind === 'staggered') {
        const per = Math.ceil(n / 2);
        for (let i = 0; i < n; i++) { const row = i % 2, idx = Math.floor(i / 2); add(idx * 2 - (per - 1) + row, row); }
    }
    // V15 (no slot cap): a shape that runs out of room on the grid (a 60-troop wedge…) gets its remaining slots in rows
    // behind it — the nearest free cells to the back of the shape, centre outward — until n or the grid is full
    if (out.length < n) {
        const H = CUSTOM_FORM.half, back = out.reduce((m, p) => Math.max(m, p.r), -H.r - 1);
        const free = [];
        for (let r = -H.r; r <= H.r; r++) for (let c = -H.c; c <= H.c; c++) if (!seen.has(c + ',' + r)) free.push({ c, r });
        free.sort((a, b) => ((a.r > back ? 0 : 1) - (b.r > back ? 0 : 1)) || (Math.abs(a.r - back - 1) - Math.abs(b.r - back - 1)) || (Math.abs(a.c) - Math.abs(b.c)) || (a.c - b.c));
        for (const p of free) { if (out.length >= n) break; add(p.c, p.r); }
    }
    return out.slice(0, Math.min(n, CUSTOM_FORM.maxSlots));
}

defineGameMethods({
    // ------------------------------------------------------------------ library (localStorage) -----------------
    formLib() {
        if (!this._formLib) {
            let data = null;
            try { data = JSON.parse(localStorage.getItem(FORMATION_STORE) || 'null'); } catch (e) { data = null; }
            const list = data && Array.isArray(data.forms) ? data.forms : [];
            this._formLib = list.map(d => this.sanitizeFormDef(d)).filter(Boolean).slice(0, CUSTOM_FORM.maxForms);
        }
        return this._formLib;
    },
    formLibSave() {
        this._formLibVer = (this._formLibVer || 0) + 1;
        this._formCache = null;
        // the save snapshot of the active custom formation follows its edits
        const act = this.customFormDef(this.activeFormation);
        if (act) this.activeFormDef = JSON.parse(JSON.stringify(act));
        try { localStorage.setItem(FORMATION_STORE, JSON.stringify({ v: 1, forms: this.formLib() })); } catch (e) { /* storage blocked / full: the library lives for this session only */ }
    },
    // names are typed by the player: keep them to letters, digits and a few signs (they appear on cards built as HTML)
    cleanFormName(s) {
        return String(s || '').toUpperCase().replace(/[^A-Z0-9 \-_.#+!?()]/g, '').replace(/\s+/g, ' ').slice(0, CUSTOM_FORM.nameMax);
    },
    sanitizeFormDef(d) {
        if (!d || typeof d !== 'object') return null;
        const H = CUSTOM_FORM.half, seen = new Set(), slots = [];
        for (const s of Array.isArray(d.slots) ? d.slots : []) {
            if (!s) continue;
            const c = Math.round(+s.c), r = Math.round(+s.r);
            if (!Number.isFinite(c) || !Number.isFinite(r) || Math.abs(c) > H.c || Math.abs(r) > H.r || seen.has(c + ',' + r)) continue;
            seen.add(c + ',' + r);
            slots.push({ c, r, role: FORM_ROLE[s.role] ? s.role : 'any', stance: FORM_STANCES[s.stance] ? s.stance : 'normal' });
            if (slots.length >= CUSTOM_FORM.maxSlots) break;
        }
        const sp = +d.spacing;
        return {
            id: typeof d.id === 'string' && /^[a-z0-9]{1,24}$/.test(d.id) ? d.id : this.newFormId(),
            name: this.cleanFormName(d.name) || 'CUSTOM',
            slots,
            spacing: Number.isFinite(sp) ? Math.max(CUSTOM_FORM.spacingMin, Math.min(CUSTOM_FORM.spacingMax, Math.round(sp * 10) / 10)) : 1,
            pace: d.pace === 'free' ? 'free' : 'together',
            face: d.face !== false
        };
    },
    newFormId() { return 'f' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); },
    formDefById(id) { return this.formLib().find(d => d.id === id) || null; },
    // the custom formation behind an activeFormation key ('custom:<id>'), null for the built-in ones
    customFormDef(key) {
        if (isArmyFormKey(key)) { const a = this.armyById(+key.slice(5)); return a ? a.def : null; }   // Army Command Center: an army's own blueprint
        if (!isCustomFormKey(key)) return null;
        const id = key.slice(7);
        return this.formDefById(id) || (this.activeFormDef && this.activeFormDef.id === id ? this.activeFormDef : null);
    },
    formationLabel(key = this.activeFormation) {
        const d = this.customFormDef(key);
        if (d) return d.name;
        if (key === 'shieldwall') return 'SHIELD WALL';   // owner request (V15)
        return String(key || 'line').toUpperCase();   // built-in formations: the label they always had
    },
    // load: a key that no longer resolves falls back to LINE; an active custom formation missing from this browser's
    // library comes back from the save's snapshot
    validateFormationKey() {
        const k = this.activeFormation;
        if (isCustomFormKey(k)) {
            const id = k.slice(7);
            if (!this.formDefById(id) && this.activeFormDef && this.activeFormDef.id === id && this.formLib().length < CUSTOM_FORM.maxForms) {
                const d = this.sanitizeFormDef(this.activeFormDef);
                if (d) { d.id = id; this.formLib().push(d); this.formLibSave(); }
            }
            if (this.formDefById(id)) return;
        } else if (['line', 'wedge', 'perimeter'].includes(k)) { this.activeFormDef = null; return; }
        this.activeFormation = 'line';   // V11.3: the old Column (or a formation that no longer exists) continues as a LINE
        this.activeFormDef = null;
    },
    // (Army Command Center: with one army selected the bar shows — and changes — THAT army's formation)
    syncFormationButtons() {
        this.syncFormSpacing();   // owner request (V15): − SPACING +
        const cur = this.currentFormationKey();
        const custom = isCustomFormKey(cur) || isArmyFormKey(cur);
        document.querySelectorAll('.form-btn[data-formation]').forEach(btn => btn.classList.toggle('active', btn.dataset.formation === cur));
        const cb = document.getElementById('btn-form-custom');
        if (cb) {
            cb.classList.toggle('active', custom);
            const d = custom ? this.customFormDef(cur) : null;
            const t = cb.querySelector('.px-txt');
            if (t) t.textContent = d ? d.name + ' ▾' : 'CUSTOM ▾';
            cb.title = d ? `Custom formation "${d.name}" (${d.slots.length} slots) — click for your formations, F3 = next custom formation` :
                'Your own formations: click to pick one or open the FORMATION EDITOR · F3 = next custom formation';
        }
    },
    // F3: the next custom formation in the library (none yet -> the editor opens)
    cycleCustomFormation() {
        const lib = this.formLib();
        if (!lib.length) { this.openFormationEditor(); return; }
        const key = this.currentFormationKey();
        const cur = isCustomFormKey(key) ? lib.findIndex(d => 'custom:' + d.id === key) : -1;
        this.setFormation('custom:' + lib[(cur + 1) % lib.length].id);
    },

    // ------------------------------------------------------------------ layout & slot assignment ----------------
    // which slot each unit takes. Local frame: lateral (right of the front) / depth (toward the front); the units'
    // own centre is laid over the slots' centre so their present arrangement is kept as far as the roles allow.
    formAssign(def, units, heading) {
        const sp = CUSTOM_FORM.worldSpacing * def.spacing;
        const fx = Math.cos(heading), fy = Math.sin(heading), rx = -fy, ry = fx;
        const slotOf = new Map(), free = new Set(units);
        if (!units.length) return { slotOf, extra: [] };
        const sl = def.slots.map(s => ({ lat: s.c * sp, dep: -s.r * sp }));
        const scl = sl.length ? sl.reduce((a, s) => a + s.lat, 0) / sl.length : 0, scd = sl.length ? sl.reduce((a, s) => a + s.dep, 0) / sl.length : 0;
        const cx = units.reduce((a, u) => a + u.x, 0) / units.length, cy = units.reduce((a, u) => a + u.y, 0) / units.length;
        const loc = new Map(units.map(u => { const dx = u.x - cx, dy = u.y - cy; return [u.id, { lat: dx * rx + dy * ry + scl, dep: dx * fx + dy * fy + scd }]; }));
        const order = def.slots.map((s, i) => i).sort((a, b) => ((FORM_ROLE[def.slots[a].role] || FORM_ROLE.any).tier - (FORM_ROLE[def.slots[b].role] || FORM_ROLE.any).tier) || a - b);
        for (const si of order) {
            if (!free.size) break;
            const role = FORM_ROLE[def.slots[si].role] || FORM_ROLE.any;
            let best = null, bd = Infinity;
            for (const u of free) {
                if (!role.match(u, this)) continue;
                const p = loc.get(u.id), d = (p.lat - sl[si].lat) ** 2 + (p.dep - sl[si].dep) ** 2;
                if (d < bd) { bd = d; best = u; }
            }
            if (best) { slotOf.set(best.id, si); free.delete(best); }
        }
        return { slotOf, extra: units.filter(u => free.has(u)) };
    },
    // fills posMap (unit id -> world point) for a custom formation; meta.info gets each unit's slot & stance
    layoutCustomFormation(def, units, destX, destY, heading, posMap, meta) {
        const sp = Math.max(FORM_SPACING_RULES.minPx, this.formSpacingPx(units) * def.spacing);   // owner request (V15): formation bar spacing × the formation's own factor
        if (meta) meta.sp = sp;
        const fx = Math.cos(heading), fy = Math.sin(heading), rx = -fy, ry = fx;
        const at = (lat, dep) => ({ x: destX + rx * lat + fx * dep, y: destY + ry * lat + fy * dep });
        const info = new Map();
        const a = def.armyId ? this.armyAssign(def, units) : this.formAssign(def, units, heading);   // an army: every member keeps its own slot
        if (units.length === 1) {   // a lone unit goes to the point clicked (like every built-in formation), with its slot's stance
            const u = units[0], si = a.slotOf.has(u.id) ? a.slotOf.get(u.id) : -1;
            posMap.set(u.id, { x: destX, y: destY });
            info.set(u.id, { slot: si, stance: si >= 0 ? def.slots[si].stance : 'normal', role: si >= 0 ? def.slots[si].role : null });
        } else {
            let rear = Infinity, latSum = 0;
            for (const [id, si] of a.slotOf) {
                const s = def.slots[si], lat = s.c * sp, dep = -s.r * sp;
                posMap.set(id, at(lat, dep));
                info.set(id, { slot: si, stance: s.stance, role: s.role });
                rear = Math.min(rear, dep); latSum += lat;
            }
            // troops no slot accepts: rows behind the formation (the LINE rule), centred on it
            const k = a.extra.length;
            if (k) {
                const cols = Math.min(k, Math.max(3, Math.ceil(Math.sqrt(k * 2.2))));
                const d0 = a.slotOf.size ? rear - sp : 0, lc = a.slotOf.size ? latSum / a.slotOf.size : 0;
                a.extra.forEach((u, i) => {
                    const row = Math.floor(i / cols), col = i % cols, cnt = Math.min(cols, k - row * cols);
                    posMap.set(u.id, at(lc + (col - (cnt - 1) / 2) * sp, d0 - row * sp));
                    info.set(u.id, { slot: -1, stance: 'normal', role: null });
                });
            }
        }
        if (meta) meta.info = info;
    },
    // STAY TOGETHER: the slowest ground member's speed (aircraft fly free; a lone unit is never slowed)
    formationPace(def, units) {
        if (!def || def.pace !== 'together') return 0;
        const ground = units.filter(u => !u.canFly && !u.isAir && (u.speed || 0) > 0);
        if (ground.length < 2) return 0;
        return Math.min(...ground.map(u => u.speed));
    },
    // the order payload a formation move carries for one unit (null for the built-in formations)
    formationOrderInfo(meta, u, pace) {
        if (!meta || !meta.def) return null;
        const inf = meta.info && meta.info.get(u.id);
        return { name: meta.def.name, stance: inf ? inf.stance : 'normal', face: meta.def.face ? meta.heading : null, pace: (!u.canFly && pace > 0 && u.speed > pace) ? pace : 0 };
    },

    // ------------------------------------------------------------------ behaviour (move order -> arrival) ----------
    formationArrive(ent, tp) {
        const f = ent.formMove;
        ent.formMove = null;
        if (!f) return;
        if (f.stance === 'hold') ent.holdPosition = true;
        if (f.stance === 'engage') { ent.formEngage = true; if (tp) ent.formHome = { x: tp.x, y: tp.y }; }
        if (typeof f.face === 'number') { ent.formFace = f.face; if (ent.category === 'unit' && !ent.onWall && !ent.roof) ent.angle = f.face; }
        if (this.selectedIds.has(ent.id)) this.updateSelectionUI();
    },
    // ENGAGE slot with nothing left in sight: walk back to the slot (hysteresis: go beyond the leash, stop near it)
    formationReturnHome(ent, dt) {
        const h = ent.formHome;
        if (!h) return false;
        const d = Math.hypot(h.x - ent.x, h.y - ent.y);
        if (!ent._formRet && d <= CUSTOM_FORM.leash) return false;
        if (d <= CUSTOM_FORM.homeStop) { ent._formRet = false; return false; }
        ent._formRet = true;
        this.moveEntityToward(ent, h.x, h.y, dt);
        return true;
    },
    clearFormationBehaviour(u) {
        u.formMove = null; u.formEngage = false; u.formFace = null; u.formHome = null; u._formRet = false;
        u.formTight = 0; u.formSlot = null;   // owner request (V15): close formation
    },
    formationStatusParts(ent) {
        const p = [];
        if (ent.formMove) {
            const st = FORM_STANCES[ent.formMove.stance] || FORM_STANCES.normal;
            p.push(`<span style="color:#d2a8ff">◆ FORMING UP: ${this.cleanFormName(ent.formMove.name)}${ent.formMove.stance !== 'normal' ? ' · ' + st.label : ''}${ent.formMove.pace ? '<span class="xd"> · PACE ' + Math.round(ent.formMove.pace) + '</span>' : ''}</span>`);
        } else if (ent.formEngage) {
            p.push(`<span style="color:#ff7b72">◆ FORMATION: ENGAGE<span class="xd"> — CHASES WHAT IT SPOTS, THEN RETURNS TO ITS SLOT</span></span>`);
        } else if (ent.holdPosition && typeof ent.formFace === 'number') {
            p.push(`<span style="color:#58a6ff">◆ FORMATION: HOLDING SLOT</span>`);
        }
        return p;
    },

    // ------------------------------------------------------------------ dock: CUSTOM ▾ menu ---------------------
    bindFormationUI() {
        this.bindFormSpacing();
        const cb = document.getElementById('btn-form-custom');
        if (!cb || cb.dataset.bound) return;
        cb.dataset.bound = '1';
        cb.addEventListener('click', (e) => { e.stopPropagation(); this.formMenuOpen ? this.closeFormationMenu() : this.openFormationMenu(); });
        const eb = document.getElementById('btn-form-edit');
        if (eb) eb.addEventListener('click', (e) => { e.stopPropagation(); this.closeFormationMenu(); this.openFormationEditor(); });
        const menu = document.getElementById('form-menu');
        if (menu) menu.addEventListener('click', (e) => {
            e.stopPropagation();
            const it = e.target.closest && e.target.closest('.fm-item');
            if (!it) return;
            this.closeFormationMenu();
            if (it.dataset.act === 'edit') this.openFormationEditor();
            else if (it.dataset.army) this.setFormation('army:' + it.dataset.army);
            else if (it.dataset.id) this.setFormation('custom:' + it.dataset.id);
        });
        // a click anywhere else closes the menu (the click itself still does what it does)
        window.addEventListener('mousedown', (e) => {
            if (!this.formMenuOpen) return;
            if (e.target.closest && (e.target.closest('#form-menu') || e.target.closest('#btn-form-custom'))) return;
            this.closeFormationMenu();
        }, true);
        this.bindFormationEditor();
        this.syncFormationButtons();
    },
    openFormationMenu() {
        const menu = document.getElementById('form-menu');
        if (!menu || !this.running) return false;
        menu.innerHTML = '';
        const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
        const lib = this.formLib(), cur = this.currentFormationKey();
        // Army Command Center: the selected army's own formation comes first
        const army = this.armyOfUnits(this.getSelectedMobileForces());
        if (army) {
            menu.appendChild(el('div', 'fm-head', 'THIS ARMY'));
            const b = el('button', 'fm-item' + (isArmyFormKey(cur) ? ' active' : ''));
            b.dataset.army = army.id;
            b.appendChild(el('span', 'fm-name', army.name));
            b.appendChild(el('span', 'fm-n', 'ARMY FORMATION'));
            b.title = 'The formation this army was raised in — every unit keeps its own slot';
            menu.appendChild(b);
        }
        menu.appendChild(el('div', 'fm-head', 'MY FORMATIONS'));
        if (!lib.length) menu.appendChild(el('div', 'fm-empty', 'None yet — draw one in the editor.'));
        lib.forEach(d => {
            const b = el('button', 'fm-item' + ('custom:' + d.id === cur ? ' active' : ''));
            b.dataset.id = d.id;
            b.appendChild(el('span', 'fm-name', d.name));
            b.appendChild(el('span', 'fm-n', d.slots.length + ' SLOTS'));
            b.title = this.formSummaryText(d);
            menu.appendChild(b);
        });
        const ed = el('button', 'fm-item fm-edit'); ed.dataset.act = 'edit';
        ed.appendChild(el('span', 'fm-name', '✎ FORMATION EDITOR…'));
        menu.appendChild(ed);
        menu.style.display = 'flex';
        this.formMenuOpen = true;
        document.getElementById('btn-form-custom').classList.add('open');
        sfx.playRadioAck('select');
        return true;
    },
    closeFormationMenu() {
        const menu = document.getElementById('form-menu');
        if (menu) menu.style.display = 'none';
        const cb = document.getElementById('btn-form-custom');
        if (cb) cb.classList.remove('open');
        const was = !!this.formMenuOpen;
        this.formMenuOpen = false;
        return was;
    },
    formSummaryText(d) {
        const roles = {}, stances = {};
        d.slots.forEach(s => { roles[s.role] = (roles[s.role] || 0) + 1; stances[s.stance] = (stances[s.stance] || 0) + 1; });
        const r = Object.entries(roles).map(([k, n]) => n + ' ' + FORM_ROLE[k].label).join(', ');
        const s = Object.entries(stances).filter(([k]) => k !== 'normal').map(([k, n]) => n + ' ' + FORM_STANCES[k].label).join(', ');
        return `${d.slots.length} slots${r ? ': ' + r : ''}${s ? ' · ' + s : ''} · spacing ×${d.spacing.toFixed(1)} · ${d.pace === 'together' ? 'stays together' : 'own speed'}${d.face ? ' · faces the front' : ''}`;
    },

    // ------------------------------------------------------------------ FORMATION EDITOR -------------------------
    feState() {
        if (!this._fe) this._fe = { id: null, sel: null, brush: { role: 'any', stance: 'normal' }, mirror: true, drag: null, undo: [] };
        return this._fe;
    },
    feDef() { const f = this.feState(); return f.id ? this.formDefById(f.id) : null; },
    bindFormationEditor() {
        const modal = document.getElementById('formation-modal');
        if (!modal || modal.dataset.bound) return;
        modal.dataset.bound = '1';
        const on = (id, fn) => { const b = document.getElementById(id); if (b) b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); };
        on('btn-fe-close', () => this.closeFormationEditor());
        on('btn-fe-use', () => { const d = this.feDef(); if (d && d.slots.length) { this.setFormation('custom:' + d.id); this.closeFormationEditor(true); } });
        on('btn-fe-new', () => this.feNew());
        on('btn-fe-copy', () => this.feCopy());
        on('btn-fe-del', () => this.feDelete());
        on('btn-fe-capture', () => this.feCapture());
        on('btn-fe-mirror', () => { const f = this.feState(); f.mirror = !f.mirror; this.refreshFormationEditor(); });
        on('btn-fe-undo', () => this.feUndo());
        on('btn-fe-clear', () => { const d = this.feDef(); if (!d || !d.slots.length) return; this.fePush(); d.slots = []; this.feState().sel = null; this.feCommit(); });
        modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeFormationEditor(); });
        const list = document.getElementById('fe-list');
        if (list) list.addEventListener('click', (e) => { const it = e.target.closest && e.target.closest('.fe-item'); if (it) this.feSelectDef(it.dataset.id); });
        const tpl = document.getElementById('fe-templates');
        if (tpl && !tpl.children.length) FORM_TEMPLATES.forEach(t => {
            const b = document.createElement('button');
            b.className = 'tactical-btn fe-tpl'; b.dataset.tpl = t.key; b.textContent = t.label;
            b.title = `Replace the slots with a ${t.label} shape`;
            tpl.appendChild(b);
        });
        if (tpl) tpl.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-tpl]'); if (b) this.feTemplate(b.dataset.tpl); });
        const name = document.getElementById('fe-name');
        if (name) name.addEventListener('input', () => {
            const d = this.feDef(); if (!d) return;
            const v = this.cleanFormName(name.value);
            if (name.value !== v) name.value = v;
            d.name = v || 'CUSTOM';
            this.formLibSave(); this.refreshFormationEditor(true);
        });
        const props = document.getElementById('fe-props');
        if (props) {
            props.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-act]'); if (b && !b.disabled) this.feAction(b.dataset.act, b.dataset.v); });
            props.addEventListener('input', (e) => {
                if (e.target.id !== 'fe-spacing') return;
                const d = this.feDef(); if (!d) return;
                d.spacing = Math.max(CUSTOM_FORM.spacingMin, Math.min(CUSTOM_FORM.spacingMax, (+e.target.value || 100) / 100));
                this.formLibSave();
                const lab = document.getElementById('fe-spacing-val');
                if (lab) lab.textContent = `×${d.spacing.toFixed(1)} (${Math.round(CUSTOM_FORM.worldSpacing * d.spacing)} px)`;
            });
            props.addEventListener('change', (e) => { if (e.target.id === 'fe-spacing') this.refreshFormationEditor(); });
        }
        const cv = document.getElementById('fe-canvas');
        if (cv) {
            cv.addEventListener('contextmenu', (e) => e.preventDefault());
            cv.addEventListener('mousedown', (e) => { e.preventDefault(); this.feMouse('down', e); });
            cv.addEventListener('mousemove', (e) => this.feMouse('move', e));
            window.addEventListener('mouseup', () => { const f = this._fe; if (f && f.drag) { f.drag = null; this.feCommit(); } });
        }
    },
    openFormationEditor(id) {
        if (!this.running || this.homeOpen || this.gameOver) return false;
        const modal = document.getElementById('formation-modal');
        if (!modal) return false;
        this.bindFormationEditor();
        if (this.tacOpen) this.closeTacticalMap();
        if (this.techOpen) this.closeTechTree(true);
        if (this.logsOpen) this.closeDataLogs(true);
        if (this.statsOpen) this.closeStatistics(true); if (this.contractsOpen) this.closeContracts(true);
        if (this.railnetOpen) this.closeRailNet(true);
        if (this.guideOpen) this.closeGuidebook(true);
        if (this.armyOpen) this.closeArmyScreen(true);
        this.closeFormationMenu();
        this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach(k => { this.keys[k] = false; });
        const f = this.feState();
        const lib = this.formLib();
        if (id && this.formDefById(id)) f.id = id;
        else if (!f.id || !this.formDefById(f.id)) {
            const act = this.customFormDef(this.activeFormation);
            f.id = act && this.formDefById(act.id) ? act.id : (lib[0] ? lib[0].id : null);
        }
        if (!f.id) this.feNew(true);
        f.sel = null; f.drag = null; f.undo = [];
        this.formEdOpen = true;
        modal.style.display = 'flex';
        this.closeControlPanel();
        sfx.playRadioAck('select');
        this.refreshFormationEditor();
        return true;
    },
    closeFormationEditor(silent = false) {
        const modal = document.getElementById('formation-modal');
        if (modal) modal.style.display = 'none';
        if (!this.formEdOpen) return false;
        this.formEdOpen = false;
        if (this._fe) this._fe.drag = null;
        const ae = document.activeElement; if (ae && ae.id === 'fe-name') ae.blur();
        if (!silent) sfx.playRadioAck('select');
        this.syncFormationButtons();
        // opened from the Army Command screen (EDIT BLUEPRINTS): closing it goes back there with the blueprint selected
        const back = this._feBack; this._feBack = null;
        if (back && !silent) this.openArmyScreen(back, this._fe ? this._fe.id : null);
        return true;
    },
    // keys while the editor is open (Esc / Q / Space are handled by input.js)
    formEdKey(e) {
        const f = this.feState();
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); this.feUndo(); return; }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if ((e.code === 'Delete' || e.code === 'Backspace') && f.sel !== null) { e.preventDefault(); this.feAction('remove'); }
        else if (e.code === 'KeyM') { f.mirror = !f.mirror; this.refreshFormationEditor(); }
    },
    fePush() {
        const d = this.feDef(), f = this.feState();
        if (!d) return;
        f.undo.push(JSON.stringify(d));
        if (f.undo.length > CUSTOM_FORM.undoMax) f.undo.shift();
    },
    feUndo() {
        const f = this.feState(), d = this.feDef();
        if (!d || !f.undo.length) return;
        const prev = this.sanitizeFormDef(JSON.parse(f.undo.pop()));
        Object.assign(d, prev, { id: d.id });
        f.sel = null;
        this.feCommit();
    },
    feCommit() { this.formLibSave(); this.refreshFormationEditor(); },
    feNew(quiet) {
        const lib = this.formLib(), f = this.feState();
        if (lib.length >= CUSTOM_FORM.maxForms) { if (!quiet) { sfx.playRadioAck('alert'); this.feNote(`LIBRARY FULL (${CUSTOM_FORM.maxForms}) — DELETE ONE FIRST.`); } return null; }
        let k = lib.length + 1; while (lib.some(d => d.name === 'FORMATION ' + k)) k++;
        const d = this.sanitizeFormDef({ name: 'FORMATION ' + k, slots: [], spacing: 1, pace: 'together', face: true });
        lib.push(d);
        f.id = d.id; f.sel = null; f.undo = [];
        this.formLibSave();
        if (!quiet) this.refreshFormationEditor();
        return d;
    },
    feCopy() {
        const d = this.feDef(), lib = this.formLib(), f = this.feState();
        if (!d) return;
        if (lib.length >= CUSTOM_FORM.maxForms) { sfx.playRadioAck('alert'); this.feNote(`LIBRARY FULL (${CUSTOM_FORM.maxForms}) — DELETE ONE FIRST.`); return; }
        const c = this.sanitizeFormDef(JSON.parse(JSON.stringify(d)));
        c.id = this.newFormId(); c.name = this.cleanFormName(d.name.slice(0, CUSTOM_FORM.nameMax - 5) + ' COPY');
        lib.splice(lib.indexOf(d) + 1, 0, c);
        f.id = c.id; f.sel = null; f.undo = [];
        this.feCommit();
    },
    feDelete() {
        const d = this.feDef();
        if (!d) return;
        this.showConfirmDialog({ title: 'DELETE FORMATION', danger: true, lines: [`Delete the formation "${d.name}" (${d.slots.length} slots)?`, 'This cannot be undone.'], buttons: [
            { label: 'DELETE', cls: 'danger', action: () => {
                const lib = this.formLib(), i = lib.indexOf(d), f = this.feState();
                if (i < 0) return;
                lib.splice(i, 1);
                if (this.activeFormation === 'custom:' + d.id) { this.activeFormation = 'line'; this.activeFormDef = null; this.syncFormationButtons(); this.showRadio('FORMATION SET: LINE'); }
                f.id = lib.length ? lib[Math.min(i, lib.length - 1)].id : null; f.sel = null; f.undo = [];
                this.formLibSave();
                if (!f.id) this.feNew(true);
                this.refreshFormationEditor();
            } },
            { label: 'CANCEL', cancel: true, action: () => {} }
        ] });
    },
    feSelectDef(id) {
        const f = this.feState();
        if (!this.formDefById(id) || f.id === id) return;
        f.id = id; f.sel = null; f.undo = [];
        sfx.playRadioAck('select');
        this.refreshFormationEditor();
    },
    feNote(t) { const n = document.getElementById('fe-status'); if (n) { n.textContent = t; n.classList.add('warn'); } this._feNoteT = performance.now(); },
    feTemplateCount() {
        const n = this.getSelectedMobileForces().length;
        return Math.max(2, Math.min(CUSTOM_FORM.maxSlots, n >= 2 ? n : 8));
    },
    feTemplate(kind) {
        const d = this.feDef(), f = this.feState();
        if (!d) return;
        this.fePush();
        d.slots = formTemplateCells(kind, this.feTemplateCount()).map(p => ({ c: p.c, r: p.r, role: f.brush.role, stance: f.brush.stance }));
        f.sel = null;
        sfx.playRadioAck('select');
        this.feCommit();
    },
    // the role a unit would get when its arrangement is captured
    formRoleForUnit(u) {
        for (const t of [-1, 0]) for (const r of FORM_ROLES) if (r.tier === t && r.match(u, this)) return r.key;   // the exact type first
        if (FORM_ROLE.armor.match(u)) return 'armor';
        if (u.canFly) return 'air';
        return u.category === 'unit' ? 'infantry' : 'vehicle';
    },
    // CAPTURE: the selected troops' present arrangement (north = front) becomes the formation, each slot keeps the
    // troop type standing there as its role
    feCapture() {
        const d = this.feDef(), f = this.feState();
        if (!d) return;
        const units = this.getSelectedMobileForces().slice(0, CUSTOM_FORM.maxSlots);
        if (units.length < 2) { sfx.playRadioAck('alert'); this.feNote('SELECT AT LEAST 2 TROOPS ON THE MAP FIRST, THEN CAPTURE.'); return; }
        this.fePush();
        const sp = CUSTOM_FORM.worldSpacing * d.spacing, H = CUSTOM_FORM.half;
        const cx = units.reduce((a, u) => a + u.x, 0) / units.length, cy = units.reduce((a, u) => a + u.y, 0) / units.length;
        const want = units.map(u => ({ u, c: Math.round((u.x - cx) / sp), r: Math.round((u.y - cy) / sp) }))
            .sort((a, b) => (a.r - b.r) || (a.c - b.c));
        const used = new Set(), slots = [];
        for (const w of want) {
            let best = null;
            for (let rad = 0; rad <= 12 && !best; rad++) {
                for (let dr = -rad; dr <= rad && !best; dr++) for (let dc = -rad; dc <= rad && !best; dc++) {
                    if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
                    const c = Math.max(-H.c, Math.min(H.c, w.c)) + dc, r = Math.max(-H.r, Math.min(H.r, w.r)) + dr;
                    if (Math.abs(c) > H.c || Math.abs(r) > H.r || used.has(c + ',' + r)) continue;
                    best = { c, r };
                }
            }
            if (!best) continue;
            used.add(best.c + ',' + best.r);
            slots.push({ c: best.c, r: best.r, role: this.formRoleForUnit(w.u), stance: f.brush.stance });
        }
        d.slots = slots;
        f.sel = null;
        sfx.playRadioAck('confirm');
        this.feCommit();
    },
    feSlotAt(c, r) { const d = this.feDef(); return d ? d.slots.findIndex(s => s.c === c && s.r === r) : -1; },
    feMirrorOf(i) { const d = this.feDef(); if (!d || i === null || i < 0 || !d.slots[i] || d.slots[i].c === 0) return -1; return this.feSlotAt(-d.slots[i].c, d.slots[i].r); },
    feAddSlot(c, r) {
        const d = this.feDef(), f = this.feState();
        if (!d || this.feSlotAt(c, r) >= 0) return -1;
        if (d.slots.length >= CUSTOM_FORM.maxSlots) { this.feNote(`A FORMATION HOLDS AT MOST ${CUSTOM_FORM.maxSlots} SLOTS.`); return -1; }
        d.slots.push({ c, r, role: f.brush.role, stance: f.brush.stance });
        const idx = d.slots.length - 1;
        if (f.mirror && c !== 0 && this.feSlotAt(-c, r) < 0 && d.slots.length < CUSTOM_FORM.maxSlots) d.slots.push({ c: -c, r, role: f.brush.role, stance: f.brush.stance });
        return idx;
    },
    feRemoveSlot(i) {
        const d = this.feDef(), f = this.feState();
        if (!d || i < 0 || !d.slots[i]) return;
        const m = f.mirror ? this.feMirrorOf(i) : -1;
        const gone = new Set([i, m].filter(x => x >= 0));
        d.slots = d.slots.filter((s, k) => !gone.has(k));
        f.sel = null;
    },
    feCellFromEvent(e) {
        const cv = document.getElementById('fe-canvas');
        const R = cv.getBoundingClientRect(), H = CUSTOM_FORM.half, cp = CUSTOM_FORM.cellPx;
        const x = (e.clientX - R.left) * cv.width / R.width, y = (e.clientY - R.top) * cv.height / R.height;
        const c = Math.floor(x / cp) - H.c, r = Math.floor(y / cp) - H.r;
        return (Math.abs(c) <= H.c && Math.abs(r) <= H.r) ? { c, r } : null;
    },
    // left: empty cell = place (drag paints), slot = select (drag moves it); right: remove (drag erases)
    feMouse(kind, e) {
        const f = this.feState(), d = this.feDef();
        if (!d) return;
        const cell = this.feCellFromEvent(e);
        if (kind === 'down') {
            if (!cell) return;
            const i = this.feSlotAt(cell.c, cell.r);
            if (e.button === 2 || i < 0) this.fePush();   // a move records its undo step when it really moves
            if (e.button === 2) { if (i >= 0) this.feRemoveSlot(i); f.drag = { mode: 'erase' }; }
            else if (i >= 0) { f.sel = i; f.brush = { role: d.slots[i].role, stance: d.slots[i].stance }; f.drag = { mode: 'move', idx: i, moved: false }; }
            else { const n = this.feAddSlot(cell.c, cell.r); if (n >= 0) f.sel = n; f.drag = { mode: 'paint' }; }
            this.refreshFormationEditor();
            return;
        }
        if (!f.drag || !cell) return;
        const i = this.feSlotAt(cell.c, cell.r);
        if (f.drag.mode === 'erase' && i >= 0) { this.feRemoveSlot(i); this.renderFormationEditorCanvas(); }
        else if (f.drag.mode === 'paint' && i < 0) { const n = this.feAddSlot(cell.c, cell.r); if (n >= 0) { f.sel = n; this.renderFormationEditorCanvas(); } }
        else if (f.drag.mode === 'move' && i < 0 && d.slots[f.drag.idx]) { if (!f.drag.moved) this.fePush(); d.slots[f.drag.idx].c = cell.c; d.slots[f.drag.idx].r = cell.r; f.drag.moved = true; this.renderFormationEditorCanvas(); }
    },
    feAction(act, v) {
        const d = this.feDef(), f = this.feState();
        if (!d) return;
        const sel = f.sel !== null && d.slots[f.sel] ? f.sel : null;
        const both = (fn) => { if (sel === null) return; const m = f.mirror ? this.feMirrorOf(sel) : -1; fn(d.slots[sel]); if (m >= 0) fn(d.slots[m]); };
        if (act === 'role-tab') { f.tab = v; this.refreshFormationEditor(); return; }   // which SPECIFIC TROOPS are listed (no change to the formation)
        if (act === 'role' && FORM_ROLE[v]) { f.brush.role = v; if (sel !== null) { this.fePush(); both(s => { s.role = v; }); } }
        else if (act === 'stance' && FORM_STANCES[v]) { f.brush.stance = v; if (sel !== null) { this.fePush(); both(s => { s.stance = v; }); } }
        else if (act === 'all-stance' && FORM_STANCES[v]) { this.fePush(); d.slots.forEach(s => { s.stance = v; }); f.brush.stance = v; }
        else if (act === 'earlier' && sel !== null && sel > 0) { this.fePush(); [d.slots[sel - 1], d.slots[sel]] = [d.slots[sel], d.slots[sel - 1]]; f.sel = sel - 1; }
        else if (act === 'later' && sel !== null && sel < d.slots.length - 1) { this.fePush(); [d.slots[sel + 1], d.slots[sel]] = [d.slots[sel], d.slots[sel + 1]]; f.sel = sel + 1; }
        else if (act === 'first' && sel !== null && sel > 0) { this.fePush(); const [s] = d.slots.splice(sel, 1); d.slots.unshift(s); f.sel = 0; }
        else if (act === 'remove' && sel !== null) { this.fePush(); this.feRemoveSlot(sel); }
        else if (act === 'deselect') { f.sel = null; }
        else if (act === 'pace') { this.fePush(); d.pace = v === 'free' ? 'free' : 'together'; }
        else if (act === 'face') { this.fePush(); d.face = v === 'on'; }
        else return;
        sfx.playRadioAck('select');
        this.feCommit();
    },
    // the selected troops laid into the formation (north = front) — the canvas shows which slots they would fill
    fePreviewFill(d) {
        const units = this.getSelectedMobileForces().filter(u => !u.landed);
        if (!units.length) return null;
        const a = this.formAssign(d, units, -Math.PI / 2);
        const bySlot = new Map();
        for (const [id, si] of a.slotOf) bySlot.set(si, units.find(u => u.id === id));
        return { n: units.length, bySlot, extra: a.extra.length };
    },
    renderFormationEditorCanvas() {
        const cv = document.getElementById('fe-canvas');
        const d = this.feDef(), f = this.feState();
        if (!cv) return;
        const ctx = cv.getContext('2d'), H = CUSTOM_FORM.half, cp = CUSTOM_FORM.cellPx;
        const W = (H.c * 2 + 1) * cp, Ht = (H.r * 2 + 1) * cp;
        if (cv.width !== W) cv.width = W;
        if (cv.height !== Ht) cv.height = Ht;
        ctx.fillStyle = '#0c1210'; ctx.fillRect(0, 0, W, Ht);
        // grid
        ctx.strokeStyle = '#1b2723'; ctx.lineWidth = 1;
        for (let i = 0; i <= H.c * 2 + 1; i++) { ctx.beginPath(); ctx.moveTo(i * cp + 0.5, 0); ctx.lineTo(i * cp + 0.5, Ht); ctx.stroke(); }
        for (let j = 0; j <= H.r * 2 + 1; j++) { ctx.beginPath(); ctx.moveTo(0, j * cp + 0.5); ctx.lineTo(W, j * cp + 0.5); ctx.stroke(); }
        // mirror axis, front arrow, anchor
        const ax = H.c * cp + cp / 2, ay = H.r * cp + cp / 2;
        if (f.mirror) { ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(210, 168, 255, 0.35)'; ctx.beginPath(); ctx.moveTo(ax, 0); ctx.lineTo(ax, Ht); ctx.stroke(); ctx.setLineDash([]); }
        ctx.fillStyle = 'rgba(242, 204, 96, 0.8)'; ctx.font = '14px VT323, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText('▲ FRONT ▲', ax, 2);
        ctx.strokeStyle = 'rgba(242, 204, 96, 0.9)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(ax, ay, 9, 0, Math.PI * 2); ctx.moveTo(ax - 13, ay); ctx.lineTo(ax + 13, ay); ctx.moveTo(ax, ay - 13); ctx.lineTo(ax, ay + 13); ctx.stroke();
        if (!d) return;
        const fill = this.fePreviewFill(d);
        ctx.textBaseline = 'middle';
        d.slots.forEach((s, i) => {
            const x = (s.c + H.c) * cp + cp / 2, y = (s.r + H.r) * cp + cp / 2;
            const role = FORM_ROLE[s.role] || FORM_ROLE.any, st = FORM_STANCES[s.stance] || FORM_STANCES.normal;
            const filled = fill && fill.bySlot.has(i);
            ctx.fillStyle = filled ? 'rgba(126, 231, 135, 0.30)' : (fill ? 'rgba(22, 30, 27, 0.9)' : 'rgba(30, 44, 39, 0.95)');
            ctx.beginPath(); ctx.arc(x, y, cp / 2 - 3, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = st.col; ctx.lineWidth = i === f.sel ? 3 : 2;
            if (fill && !filled) ctx.setLineDash([3, 3]);
            ctx.stroke(); ctx.setLineDash([]);
            if (i === f.sel) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.strokeRect(x - cp / 2 + 1.5, y - cp / 2 + 1.5, cp - 3, cp - 3); }
            ctx.fillStyle = role.tag ? role.col : '#e6edf3'; ctx.font = '13px VT323, monospace';
            ctx.fillText(role.tag || String(i + 1), x, role.tag ? y - 4 : y);
            if (role.tag) { ctx.fillStyle = '#8b949e'; ctx.font = '11px VT323, monospace'; ctx.fillText(String(i + 1), x, y + 6); }
        });
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    },
    // rebuilds the side list, the properties column and the canvas (called after every change — not per frame)
    refreshFormationEditor(nameOnly = false) {
        if (!this.formEdOpen) return;
        const d = this.feDef(), f = this.feState(), lib = this.formLib();
        const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
        // library list
        const list = document.getElementById('fe-list');
        if (list) {
            list.innerHTML = '';
            lib.forEach(x => {
                const b = el('button', 'fe-item' + (d && x.id === d.id ? ' selected' : '') + ('custom:' + x.id === this.activeFormation ? ' in-use' : ''));
                b.dataset.id = x.id;
                b.appendChild(el('span', 'fi-name', x.name));
                b.appendChild(el('span', 'fi-n', x.slots.length + ' SLOTS' + ('custom:' + x.id === this.activeFormation ? ' · IN USE' : '')));
                b.title = this.formSummaryText(x);
                list.appendChild(b);
            });
        }
        if (nameOnly) return;
        const name = document.getElementById('fe-name');
        if (name && d && document.activeElement !== name) name.value = d.name;
        const mb = document.getElementById('btn-fe-mirror');
        if (mb) { const t = mb.querySelector('.px-txt') || mb; t.textContent = 'MIRROR: ' + (f.mirror ? 'ON' : 'OFF') + ' [M]'; mb.classList.toggle('active-tac', f.mirror); }
        const ub = document.getElementById('btn-fe-undo'); if (ub) ub.disabled = !f.undo.length;
        const use = document.getElementById('btn-fe-use');
        if (use) { use.disabled = !d || !d.slots.length; use.title = d && d.slots.length ? `Use "${d.name}" for your move orders (also: CUSTOM ▾ in the formation bar, F3 cycles)` : 'Place at least one slot first'; }
        const nb = document.getElementById('btn-fe-new'); if (nb) nb.disabled = lib.length >= CUSTOM_FORM.maxForms;
        const cb = document.getElementById('btn-fe-copy'); if (cb) cb.disabled = !d || lib.length >= CUSTOM_FORM.maxForms;
        const tn = document.getElementById('fe-tpl-note');
        if (tn) tn.textContent = `Shapes use ${this.feTemplateCount()} slots (${this.getSelectedMobileForces().length >= 2 ? 'your selection' : 'select troops to match their number'}) and the current role / stance.`;
        const st = document.getElementById('fe-status');
        if (st && (!this._feNoteT || performance.now() - this._feNoteT > 4000)) { st.classList.remove('warn'); st.textContent = d ? `${d.slots.length} SLOT${d.slots.length === 1 ? "" : "S"} (NO LIMIT) · ${lib.length} / ${CUSTOM_FORM.maxForms} FORMATIONS · SAVED AUTOMATICALLY` : ''; }
        // selection fill summary under the canvas
        const fillEl = document.getElementById('fe-fill');
        if (fillEl && d) {
            const fill = this.fePreviewFill(d);
            fillEl.textContent = fill ? `YOUR SELECTION: ${fill.n} UNIT${fill.n > 1 ? 'S' : ''} → ${fill.bySlot.size} IN SLOTS${fill.extra ? `, ${fill.extra} EXTRA (ROWS BEHIND — NO SLOT ACCEPTS THEM)` : ''}${d.slots.length > fill.bySlot.size ? ` · ${d.slots.length - fill.bySlot.size} SLOT(S) STAY EMPTY (DASHED)` : ''}.`
                : 'Select troops on the map to see which slots they would fill.';
        }
        // properties column
        const props = document.getElementById('fe-props');
        if (props && d) {
            props.innerHTML = '';
            const sel = f.sel !== null && d.slots[f.sel] ? f.sel : null;
            const cur = sel !== null ? d.slots[sel] : f.brush;
            const btn = (label, act, v, on, title, cls) => { const b = el('button', 'fe-opt' + (on ? ' on' : '') + (cls ? ' ' + cls : ''), label); b.dataset.act = act; if (v !== undefined) b.dataset.v = v; if (title) b.title = title; return b; };
            props.appendChild(el('div', 'fe-sec', sel !== null ? `SLOT #${sel + 1}${f.mirror && this.feMirrorOf(sel) >= 0 ? ' (+ MIRRORED SLOT)' : ''}` : 'NEW SLOTS'));
            props.appendChild(el('div', 'fe-hint', sel !== null ? 'Changes apply to this slot.' : 'Click a slot to edit it — or pick what new slots get.'));
            const roleBtn = (r) => {
                const b = btn('', 'role', r.key, cur.role === r.key, r.desc);
                if (r.icon) { b.classList.add('ico'); const im = document.createElement('img'); im.src = uiIconURL(r.icon); im.className = 'px-ico'; im.alt = ''; im.draggable = false; b.appendChild(im); }
                b.appendChild(el('span', '', r.label));
                b.style.setProperty('--rc', r.col);
                return b;
            };
            props.appendChild(el('div', 'fe-lab', 'ROLE — GENERAL'));
            const rg = el('div', 'fe-grid fe-general');
            FORM_ROLES.filter(r => !r.group).forEach(r => rg.appendChild(roleBtn(r)));
            props.appendChild(rg);
            // SPECIFIC TROOPS: one tab per branch; editing a slot opens the tab its troop is on
            props.appendChild(el('div', 'fe-lab', 'ROLE — SPECIFIC TROOPS'));
            const curGroup = (FORM_ROLE[cur.role] || {}).group;
            const tabKey = sel + '|' + cur.role;
            if (f.tabFor !== tabKey) { f.tabFor = tabKey; if (curGroup) f.tab = curGroup; }
            if (!f.tab) f.tab = 'infantry';
            const tabs = el('div', 'fe-tabs');
            FORM_ROLE_TABS.forEach(t => tabs.appendChild(btn(t.label, 'role-tab', t.key, f.tab === t.key, 'Show the ' + t.label.toLowerCase() + ' troop types', curGroup === t.key ? 'has' : '')));
            props.appendChild(tabs);
            const xg = el('div', 'fe-grid fe-specific');
            FORM_ROLES.filter(r => r.group === f.tab).forEach(r => xg.appendChild(roleBtn(r)));
            props.appendChild(xg);
            props.appendChild(el('div', 'fe-lab', 'STANCE — WHAT IT DOES THERE'));
            const sg = el('div', 'fe-row3');
            Object.entries(FORM_STANCES).forEach(([k, s]) => { const b = btn(s.label, 'stance', k, cur.stance === k, s.desc); b.style.setProperty('--rc', s.col); sg.appendChild(b); });
            props.appendChild(sg);
            props.appendChild(el('div', 'fe-desc', (FORM_STANCES[cur.stance] || FORM_STANCES.normal).desc));
            if (sel !== null) {
                props.appendChild(el('div', 'fe-lab', `FILL ORDER — #${sel + 1} OF ${d.slots.length}`));
                const og = el('div', 'fe-row3');
                const e1 = btn('◀ EARLIER', 'earlier', undefined, false, 'Fill this slot sooner'); e1.disabled = sel === 0;
                const e2 = btn('LATER ▶', 'later', undefined, false, 'Fill this slot later'); e2.disabled = sel === d.slots.length - 1;
                const e3 = btn('FIRST', 'first', undefined, false, 'This slot fills first'); e3.disabled = sel === 0;
                og.appendChild(e1); og.appendChild(e2); og.appendChild(e3);
                props.appendChild(og);
                const rr = el('div', 'fe-row3');
                rr.appendChild(btn('REMOVE [DEL]', 'remove', undefined, false, 'Remove this slot (and its mirror when MIRROR is on)', 'warn'));
                rr.appendChild(btn('DONE', 'deselect', undefined, false, 'Stop editing this slot'));
                props.appendChild(rr);
            } else if (d.slots.length) {
                props.appendChild(el('div', 'fe-lab', 'SET EVERY SLOT TO'));
                const ag = el('div', 'fe-row3');
                Object.entries(FORM_STANCES).forEach(([k, s]) => { const b = btn(s.label, 'all-stance', k, false, `Every slot: ${s.label}`); b.style.setProperty('--rc', s.col); ag.appendChild(b); });
                props.appendChild(ag);
            }
            props.appendChild(el('div', 'fe-sec', 'WHOLE FORMATION'));
            props.appendChild(el('div', 'fe-lab', 'SPACING'));
            const sr = el('div', 'fe-spacing');
            const rng = document.createElement('input'); rng.type = 'range'; rng.id = 'fe-spacing';
            rng.min = String(CUSTOM_FORM.spacingMin * 100); rng.max = String(CUSTOM_FORM.spacingMax * 100); rng.step = '10'; rng.value = String(Math.round(d.spacing * 100));
            sr.appendChild(rng);
            const sv = el('span', '', `×${d.spacing.toFixed(1)} (${Math.round(CUSTOM_FORM.worldSpacing * d.spacing)} px)`); sv.id = 'fe-spacing-val';
            sr.appendChild(sv);
            props.appendChild(sr);
            props.appendChild(el('div', 'fe-lab', 'MOVEMENT'));
            const pg = el('div', 'fe-row2');
            pg.appendChild(btn('STAY TOGETHER', 'pace', 'together', d.pace === 'together', 'Every ground unit moves at the slowest member\'s speed, so the formation arrives together (aircraft fly free).'));
            pg.appendChild(btn('OWN SPEED', 'pace', 'free', d.pace === 'free', 'Every unit moves at its own speed (fast vehicles arrive first).'));
            props.appendChild(pg);
            props.appendChild(el('div', 'fe-lab', 'ON ARRIVAL'));
            const fg = el('div', 'fe-row2');
            fg.appendChild(btn('FACE THE FRONT', 'face', 'on', d.face, 'Soldiers turn toward the formation\'s front when they reach their slot; idle vehicle turrets rest that way.'));
            fg.appendChild(btn('KEEP HEADING', 'face', 'off', !d.face, 'Units keep whatever heading they arrived with.'));
            props.appendChild(fg);
            props.appendChild(el('div', 'fe-sum', this.formSummaryText(d)));
        }
        this.renderFormationEditorCanvas();
    }
});
