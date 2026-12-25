'use strict';
// V11.4: TECHNOLOGY TREE — the research screen opened from the Armory.
// ---------------------------------------------------------------------------------------------------------------
// The Armory used to list its upgrades as command buttons; they now live here as NODES of a tree. This file is the
// foundation for a larger research system and deliberately adds NO new technology, timer, resource or rule:
//   • WHAT a technology costs and says is still UPGRADE_DEFS (definitions.js) — one source, unchanged
//   • WHETHER it is researched is still `game.upgrades[key]` — the flag every effect in the game already reads and
//     that every save already stores, so old saves show their research as completed with nothing to migrate
//   • BUYING it still goes through `purchaseUpgrade` (construction-economy.js) — same price, same effect, once
// The tree only adds structure on top: branches (categories), prerequisites (`requires`) and a layout.
//
// ADDING A TECHNOLOGY LATER: put its cost / name / text in UPGRADE_DEFS, its effect where `purchaseUpgrade` applies
// effects, and one line in TECH_TREE below (`branch`, `requires: [...keys]`). A new category is one line in
// TECH_BRANCHES. Columns (dependency depth), rows (lanes per branch), connector lines, scrolling and the inspector
// follow from the data — no layout code or markup changes.
const TECH_BRANCHES = [
    { key: 'core',       name: 'FACILITIES', color: '#f2cc60' },
    { key: 'weapons',    name: 'WEAPONS',    color: '#ff7b72' },
    { key: 'protection', name: 'PROTECTION', color: '#79c0ff' },
    { key: 'command',    name: 'COMMAND',    color: '#7ee787' },   // Formation System Additions: Organized Army I
    { key: 'experimental', name: 'EXPERIMENTAL', color: '#ff7b72' }   // V13: Project HAVOC
];
// kind 'building': completed by owning a finished structure of that type (the tree's root — research needs the lab)
// kind 'upgrade' : an UPGRADE_DEFS entry bought with Scrap & Fuel; `effects` are the inspector's bullet points
const TECH_TREE = [
    { key: 'armory', kind: 'building', building: 'armory', branch: 'core', icon: 'b_armory', requires: [],
      effects: ['Gives access to the Technology Tree', 'Unlocks Snipers, Heavy Gunners, Bradley IFV, Black Hawk, Abrams MBT, Artillery and the Missile Silo'] },
    { key: 'ballistics', kind: 'upgrade', branch: 'weapons', icon: 't_ballistics', requires: ['armory'],
      effects: ['+25% weapon damage for all infantry, turrets and vehicles', 'Applies at once to every unit in the field and to everything produced afterwards'] },
    { key: 'armor', kind: 'upgrade', branch: 'protection', icon: 't_armor', requires: ['armory'],
      effects: ['+25% maximum HP for all infantry, vehicles and structures', 'Applies at once to everything in the field (current health scales with it) and to everything built afterwards'] },
    // Fabrication update: unlocks the Rad Protection Equipment recipe (Center of Fabrication, fabrication.js)
    { key: 'radprotect', kind: 'upgrade', branch: 'protection', icon: 'rad_protect', requires: ['armory'],
      effects: ['Unlocks RAD PROTECTION EQUIPMENT at the Center of Fabrication (crafted from Scrap & Oil)',
                'Installed by a Combat Mechanic — or from HQ storage at an Airbase — on an armored vehicle or an aircraft: complete radiation immunity',
                'Nothing is delivered by the research itself — each kit is crafted and paid for at the Center of Fabrication'] },
    // Formation System Additions: unlocks the Army Command Center (army-command.js)
    { key: 'army1', kind: 'upgrade', branch: 'command', icon: 't_army1', requires: ['armory'],
      effects: ['Unlocks the ARMY COMMAND CENTER (Combat Engineer build menu [9])',
                'Raises whole armies from the blueprints you draw in the Formation Editor, at 10% off every unit\'s normal price',
                'Armies become a squad by themselves, keep their own formation and can be restocked after losses'] },
    { key: 'droids', kind: 'upgrade', branch: 'command', icon: 't_droids', requires: ['armory'],
      effects: ['Unlocks the DROID PATROL STATION (Combat Engineer build menu [`])',
                'Each station keeps 1–10 droids of three levels patrolling an area you draw — they use no Command Pop',
                'Destroyed droids are rebuilt for Scrap and Oil and walk back to their group'] },
    // V13: Project HAVOC — unlocks the HAVOC Marine Battalion (Battalion HQ) and starts the infestation's escalation clock
    { key: 'havoc', kind: 'upgrade', branch: 'experimental', icon: 't_havoc', requires: ['armory'],
      effects: ['Unlocks the HAVOC Marine Battalion at the Battalion HQ: 10 elite mechanized Marines, 20 Command Pop (2 each)',
                'No Marines are delivered by the research itself — each battalion is produced and paid for at the Battalion HQ',
                'WARNING: 10 minutes after the program starts, the infected escalate once: about +10% health and damage, faster and more aggressive pursuit'] }
];
const TECH_UI = { nodeW: 216, nodeH: 84, colGap: 96, rowGap: 28, pad: 34, laneGap: 30 };

defineGameMethods({
    // ------------------------------------------------------------------ data & rules ----------------------------
    techNode(key) { return TECH_TREE.find(n => n.key === key) || null; },

    techName(node) {
        if (node.kind === 'building') return BUILDING_DEFS[node.building].name;
        return (UPGRADE_DEFS[node.key] || {}).name || node.key;
    },

    techDesc(node) {
        if (node.kind === 'building') return BUILDING_DEFS[node.building].desc;
        return (UPGRADE_DEFS[node.key] || {}).desc || '';
    },

    // the price is read from the upgrade's own definition every time — the tree never keeps a copy of it
    techCost(node) {
        if (node.kind !== 'upgrade') return null;
        const d = UPGRADE_DEFS[node.key];
        return d ? { scrap: d.scrap || 0, fuel: d.fuel || 0 } : null;
    },

    techDone(node) {
        if (!node) return false;
        if (node.kind === 'building') return this.hasCompletedBuilding(node.building);
        return !!(this.upgrades && this.upgrades[node.key]);
    },

    // -> { state: 'done' | 'available' | 'locked', missing: [nodes still required], affordable, why }
    techState(node) {
        if (this.techDone(node)) return { state: 'done', missing: [], affordable: true, why: node.kind === 'building' ? 'OPERATIONAL' : 'RESEARCHED' };
        const missing = (node.requires || []).map(k => this.techNode(k)).filter(n => n && !this.techDone(n));
        if (node.kind === 'building') return { state: 'locked', missing, affordable: false, why: `BUILD AN ${this.techName(node).toUpperCase()} WITH A COMBAT ENGINEER` };
        if (missing.length) return { state: 'locked', missing, affordable: false, why: 'REQUIRES ' + missing.map(n => this.techName(n).toUpperCase()).join(', ') };
        const c = this.techCost(node);
        const site = this.researchSite();   // V13 (resource storage): research pays from the Armory's storage network
        const affordable = !!c && this.canAffordAt(site, c.scrap, c.fuel);
        return { state: 'available', missing, affordable, why: affordable ? 'AVAILABLE' : (this.payBlockAt(site, c ? c.scrap : 0, c ? c.fuel : 0) === 'nostorage' ? 'ARMORY HAS NO STORAGE CONNECTION' : 'NOT ENOUGH SCRAP OR FUEL') };
    },

    techProgress() {
        const ups = TECH_TREE.filter(n => n.kind === 'upgrade');
        let done = 0, available = 0;
        for (const n of ups) { const s = this.techState(n).state; if (s === 'done') done++; else if (s === 'available') available++; }
        return { done, available, total: ups.length };
    },

    // RESEARCH: validates the node (exists, not researched, prerequisites met, affordable) and hands over to the
    // game's existing purchase routine, which charges once and applies the effect once. Returns true when it was bought.
    buyTech(key) {
        const node = this.techNode(key);
        if (!node || node.kind !== 'upgrade' || !UPGRADE_DEFS[key]) return false;
        const st = this.techState(node);
        if (st.state === 'done') return false;
        if (st.state === 'locked') { sfx.playRadioAck('alert'); this.showRadio(`🔬 ${this.techName(node).toUpperCase()} IS LOCKED — ${st.why}.`); return false; }
        const before = !!this.upgrades[key];
        this.purchaseUpgrade(key);
        const bought = !before && !!this.upgrades[key];
        if (bought) this._techSig = null;
        return bought;
    },

    // ------------------------------------------------------------------ layout ----------------------------------
    // Columns = dependency depth (a node sits one column right of its deepest prerequisite); rows = one lane per
    // branch, nodes of the same branch and depth stacked inside it; root nodes are centred on everything they lead to.
    techLayout() {
        const U = TECH_UI, depth = new Map();
        const depthOf = (n, seen = new Set()) => {
            if (depth.has(n.key)) return depth.get(n.key);
            if (seen.has(n.key)) return 0;   // (a dependency cycle in the data never hangs the screen)
            seen.add(n.key);
            const reqs = (n.requires || []).map(k => this.techNode(k)).filter(Boolean);
            const d = reqs.length ? 1 + Math.max(...reqs.map(r => depthOf(r, seen))) : 0;
            depth.set(n.key, d);
            return d;
        };
        TECH_TREE.forEach(n => depthOf(n));
        const pos = new Map(), lanes = [];
        let y = U.pad;
        const roots = TECH_TREE.filter(n => depth.get(n.key) === 0);
        for (const br of TECH_BRANCHES) {
            const nodes = TECH_TREE.filter(n => n.branch === br.key && depth.get(n.key) > 0);
            if (!nodes.length) continue;
            const byDepth = new Map();
            nodes.forEach(n => { const d = depth.get(n.key); if (!byDepth.has(d)) byDepth.set(d, []); byDepth.get(d).push(n); });
            const rows = Math.max(...[...byDepth.values()].map(a => a.length));
            const h = rows * U.nodeH + (rows - 1) * U.rowGap;
            lanes.push({ branch: br, top: y - U.laneGap / 2, height: h + U.laneGap });
            for (const [d, arr] of byDepth) arr.forEach((n, i) => {
                const off = (h - (arr.length * U.nodeH + (arr.length - 1) * U.rowGap)) / 2;
                pos.set(n.key, { x: U.pad + d * (U.nodeW + U.colGap), y: y + off + i * (U.nodeH + U.rowGap) });
            });
            y += h + U.laneGap;
        }
        const bottom = Math.max(y - U.laneGap, U.pad + roots.length * (U.nodeH + U.rowGap) - U.rowGap);
        roots.forEach((n, i) => {
            const total = roots.length * U.nodeH + (roots.length - 1) * U.rowGap;
            pos.set(n.key, { x: U.pad, y: U.pad + (bottom - U.pad - total) / 2 + i * (U.nodeH + U.rowGap) });
        });
        const maxDepth = Math.max(0, ...depth.values());
        return { pos, lanes, width: U.pad * 2 + (maxDepth + 1) * U.nodeW + maxDepth * U.colGap, height: bottom + U.pad };
    },

    // ------------------------------------------------------------------ screen ----------------------------------
    openTechTree() {
        if (!this.running || this.homeOpen || this.gameOver) return false;
        const modal = document.getElementById('tech-modal');
        if (!modal) return false;
        if (this.tacOpen) this.closeTacticalMap();
        if (this.logsOpen) this.closeDataLogs(true);   // V13: one full screen at a time
        if (this.statsOpen) this.closeStatistics(true); if (this.contractsOpen) this.closeContracts(true);
        if (this.railnetOpen) this.closeRailNet(true);   // V14
        if (this.guideOpen) this.closeGuidebook(true);
        // battlefield commands in progress do not carry into the research screen, and the camera stops scrolling under it
        this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach(k => { this.keys[k] = false; });
        if (!this._techBuilt) this.buildTechTree();
        if (!this._techSel || !this.techNode(this._techSel)) {
            const first = TECH_TREE.find(n => n.kind === 'upgrade' && this.techState(n).state === 'available') || TECH_TREE.find(n => n.kind === 'upgrade') || TECH_TREE[0];
            this._techSel = first ? first.key : null;
        }
        this.techOpen = true;
        this._techSig = null;
        modal.style.display = 'flex';
        this.closeControlPanel(); this.refreshControlPanel();   // V11.6
        sfx.playRadioAck('select');
        this.refreshTechTree();
        this.updateCommandGrid();
        return true;
    },

    closeTechTree(silent = false) {
        const modal = document.getElementById('tech-modal');
        if (modal) modal.style.display = 'none';
        if (!this.techOpen) return false;
        this.techOpen = false;
        if (!silent) { sfx.playRadioAck('select'); if (this.running) this.updateCommandGrid(); }
        return true;
    },

    // Builds the node elements and connector lines ONCE from TECH_TREE (the first time the screen is opened);
    // afterwards refreshTechTree only changes classes and text.
    buildTechTree() {
        const stage = document.getElementById('tech-stage');
        if (!stage) return;
        const U = TECH_UI, L = this.techLayout();
        stage.innerHTML = '';
        stage.style.width = L.width + 'px';
        stage.style.height = L.height + 'px';
        for (const lane of L.lanes) {
            const band = document.createElement('div');
            band.className = 'tech-lane';
            band.style.top = lane.top + 'px'; band.style.height = lane.height + 'px';
            band.style.setProperty('--lane', lane.branch.color);
            band.innerHTML = `<span class="tech-lane-name">${lane.branch.name}</span>`;
            stage.appendChild(band);
        }
        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('class', 'tech-links'); svg.setAttribute('width', L.width); svg.setAttribute('height', L.height);
        for (const n of TECH_TREE) for (const rk of (n.requires || [])) {
            const a = L.pos.get(rk), b = L.pos.get(n.key);
            if (!a || !b) continue;
            const x1 = a.x + U.nodeW, y1 = a.y + U.nodeH / 2, x2 = b.x, y2 = b.y + U.nodeH / 2, mx = (x1 + x2) / 2;
            const p = document.createElementNS(NS, 'path');
            p.setAttribute('d', `M${x1},${y1} H${mx} V${y2} H${x2}`);
            p.setAttribute('class', 'tech-link'); p.dataset.from = rk; p.dataset.to = n.key;
            svg.appendChild(p);
        }
        stage.appendChild(svg);
        for (const n of TECH_TREE) {
            const p = L.pos.get(n.key);
            if (!p) continue;
            const br = TECH_BRANCHES.find(b => b.key === n.branch) || TECH_BRANCHES[0];
            const el = document.createElement('button');
            el.className = 'tech-node'; el.dataset.key = n.key;
            el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.width = U.nodeW + 'px'; el.style.height = U.nodeH + 'px';
            el.style.setProperty('--lane', br.color);
            el.innerHTML = `<span class="tn-icon">${uiIconHTML(n.icon || 'generic', 'px-ico2')}</span><span class="tn-text"><span class="tn-name"></span><span class="tn-status"></span></span>`;
            el.addEventListener('click', () => { this._techSel = n.key; this._techSig = null; sfx.playRadioAck('select'); this.refreshTechTree(); });
            stage.appendChild(el);
        }
        const close = document.getElementById('btn-tech-close');
        if (close) close.addEventListener('click', () => this.closeTechTree());
        const modal = document.getElementById('tech-modal');
        // a click on the dark surround closes the screen; clicks inside the frame never reach the battlefield
        if (modal) modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeTechTree(); });
        this._techBuilt = true;
    },

    // Called every frame WHILE THE SCREEN IS OPEN: compares a short signature (states, affordability, selection,
    // resources) and touches the DOM only when it changed.
    refreshTechTree() {
        if (!this.techOpen) return;
        const states = TECH_TREE.map(n => this.techState(n));
        const sig = states.map(s => s.state[0] + (s.affordable ? 1 : 0)).join('') + '|' + this._techSel + '|' + this.resStr(this.resAvailAt(this.researchSite()));
        if (sig === this._techSig) return;
        this._techSig = sig;
        const stage = document.getElementById('tech-stage');
        if (!stage) return;
        TECH_TREE.forEach((n, i) => {
            const el = stage.querySelector(`.tech-node[data-key="${n.key}"]`);
            if (!el) return;
            const st = states[i], c = this.techCost(n);
            el.className = 'tech-node ' + st.state + (st.state === 'available' && !st.affordable ? ' poor' : '') + (this._techSel === n.key ? ' selected' : '');
            el.querySelector('.tn-name').textContent = this.techName(n).toUpperCase();
            el.querySelector('.tn-status').textContent = st.state === 'done' ? `✔ ${st.why}` : (st.state === 'locked' ? '🔒 LOCKED' : `${c.scrap} SCRAP · ${c.fuel} FUEL`);
        });
        stage.querySelectorAll('.tech-link').forEach(p => {
            const from = this.techNode(p.dataset.from), to = this.techNode(p.dataset.to);
            p.setAttribute('class', 'tech-link' + (this.techDone(from) ? (this.techDone(to) ? ' done' : ' open') : ''));
        });
        const tp = this.techProgress();
        const prog = document.getElementById('tech-progress');
        if (prog) prog.textContent = `${tp.done}/${tp.total} RESEARCHED`;
        const res = document.getElementById('tech-res');
        if (res) { const a = this.resAvailAt(this.researchSite()); res.textContent = this.infiniteResources ? 'SCRAP ∞ · FUEL ∞' : `ARMORY NETWORK: SCRAP ${Math.floor(a.scrap)} · FUEL ${Math.floor(a.fuel)}`; }
        this.renderTechInspector();
    },

    // right-hand panel: everything about the selected technology, and the RESEARCH button
    renderTechInspector() {
        const box = document.getElementById('tech-inspect');
        if (!box) return;
        const node = this.techNode(this._techSel);
        box.innerHTML = '';
        if (!node) { box.innerHTML = '<div class="ti-empty">SELECT A TECHNOLOGY</div>'; return; }
        const st = this.techState(node), c = this.techCost(node);
        const br = TECH_BRANCHES.find(b => b.key === node.branch) || TECH_BRANCHES[0];
        const add = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; box.appendChild(d); return d; };
        add('ti-branch', br.name).style.color = br.color;
        add('ti-name', this.techName(node)).insertAdjacentHTML('afterbegin', uiIconHTML(node.icon || 'generic', 'px-ico2'));   // V11.6
        add('ti-state ' + st.state, st.state === 'done' ? `✔ ${st.why}` : (st.state === 'locked' ? `🔒 LOCKED — ${st.why}` : (st.affordable ? '● AVAILABLE' : '● AVAILABLE — NOT ENOUGH RESOURCES')));
        add('ti-desc', this.techDesc(node));
        if (node.effects && node.effects.length) {
            add('ti-head', 'EFFECT');
            node.effects.forEach(e => add('ti-line', '• ' + e));
        }
        if (c) {
            add('ti-head', 'COST');
            const row = add('ti-cost', '');
            const paid = st.state === 'done';
            const av = this.resAvailAt(this.researchSite());
            row.innerHTML = `<span class="${paid || av.scrap >= c.scrap ? 'ok' : 'short'}">${c.scrap} SCRAP</span> · <span class="${paid || av.fuel >= c.fuel ? 'ok' : 'short'}">${c.fuel} FUEL</span>${paid ? ' <span class="ok">(PAID)</span>' : ''}`;
        }
        add('ti-head', 'REQUIRES');
        const reqs = (node.requires || []).map(k => this.techNode(k)).filter(Boolean);
        if (!reqs.length) add('ti-line', node.kind === 'building' ? '• Built by a Combat Engineer' : '• Nothing');
        reqs.forEach(r => { const ok = this.techDone(r); add('ti-line ' + (ok ? 'ok' : 'short'), `${ok ? '✔' : '✖'} ${this.techName(r)}`); });
        if (node.kind === 'upgrade') {
            const b = document.createElement('button');
            const can = st.state === 'available' && st.affordable;
            b.className = 'tech-buy' + (can ? '' : ' disabled') + (st.state === 'done' ? ' done' : '');
            b.id = 'btn-tech-buy';
            b.textContent = st.state === 'done' ? '✔ RESEARCHED' : (st.state === 'locked' ? '🔒 LOCKED' : (st.affordable ? `RESEARCH — ${c.scrap} SCRAP, ${c.fuel} FUEL` : 'NOT ENOUGH RESOURCES'));
            b.addEventListener('click', () => { if (this.techState(node).state === 'available') { this.buyTech(node.key); this._techSig = null; this.refreshTechTree(); } });
            box.appendChild(b);
        }
    }
});
