'use strict';
// =====================================================================================================================
// The Meridian Laboratory (owner request "main storyline missions" — code tagged `// Story (lab)`)
// ---------------------------------------------------------------------------------------------------------------------
// The New Jersey laboratory (NJ_LAB_ID, layouts-nj.js) can be ENTERED: right-click any part of the complex with ground
// units selected → they walk to the doors (`labRightClick`, hooked first in issueRightClickOrder); as soon as one of
// them arrives the LAB OVERLAY opens (`#lab-modal`): a floor plan of four rooms, each interactable while units stand
// at the doors (`labPresentUnits`: within LAB.reach of the doors or right beside the walls; their passengers count).
//   REACTOR ROOM      — 4 Rad Protection Equipment + the Reactor Core (carried by the units at the lab) + 6000 Scrap /
//                       3000 Oil (the storage network at the doors first, then Resource Mode trucks within LAB.truckR)
//                       → the reactor is restored: New Jersey's environmental radiation stops for good
//                       (`njState.reactorFixed`; nj-sector.js) and LAB.keycardDelay s later the Secretary calls about
//                       the keycard of the Locked Laboratory (`keycardCalled`).
//   CONTROL ROOM      — shuts the island's SAM network down (`njState.samOff`; sam-defense.js) — no requirement.
//   LOCKED LABORATORY — needs the reactor online (door power) and the keycard (the owner will say where it is found;
//                       until then the story waits and the cheat gives one): UNLOCK consumes the card, OPEN CONTAINMENT
//                       (confirmed) starts the breach (biomass.js `startLabBreach`).
//   RECORDS ARCHIVE   — lore room: downloads the laboratory's records into the Data Logs (once).
// State lives in the saved `njState` (reactorFixed, keycardCallAt, keycardCalled, keycardUsed, samOff, archiveDone,
// breached, labVisit). `labOpen`, `_labInfo`, `_labSig`, `_labRoom` are transient.
// =====================================================================================================================
const LAB = {
    reach: 190,            // px from the doors that count as "at the lab"
    wallPad: 80,           // … or this close to the complex's walls
    visitLife: 300,        // s a right-click visit waits for its units to arrive
    truckR: 320,           // px: Resource Mode trucks this close to the doors can pay for the reactor
    reactor: { kits: 4, scrap: 6000, oil: 3000 },
    keycardDelay: 90,      // s after the reactor until the Secretary calls about the keycard
    swallowR: 640,         // px around the laboratory swallowed by the breach (biomass.js)
    rooms: ['reactor', 'control', 'vault', 'archive']
};
const LAB_ROOMS = {
    reactor: { name: 'REACTOR ROOM', icon: 'rad_protect',
        desc: ['The laboratory\'s compact research reactor. It scrammed during the outbreak and has been leaking into the island ever since — that is the radiation over New Jersey, not the virus.',
            'A new fuel core, four sets of rad protection equipment for the crew that goes in, and a great deal of material to rebuild the cooling loop will bring it back.'] },
    control: { name: 'CONTROL ROOM', icon: 'radar',
        desc: ['Security and air-defence control. The island\'s SAM sites were slaved to this room as an automatic quarantine: nothing flies in, nothing flies out.',
            'From here the whole network can be ordered to stand down. The sites themselves stay where they are — harmless.'] },
    vault: { name: 'LOCKED LABORATORY', icon: 'generic',
        desc: ['The containment vault. Three blast doors, a director\'s keycard reader and a power interlock. Whatever is behind it was important enough to keep on its own power supply.',
            'Dr. Voss: "Nobody opens that vault. Not unless they know exactly what is inside."'] },
    archive: { name: 'RECORDS ARCHIVE', icon: 'data_logs',
        desc: ['Personnel files, test protocols and the director\'s correspondence, still on the archive servers.',
            'Downloading them puts the laboratory\'s records into your Data Logs.'] }
};
const LAB_RECORDS = [
    { title: 'MERIDIAN — PROJECT HAVOC CHARTER', content: [
        'DEFENSE CONTRACT DC-7741 · MERIDIAN LABORATORY COMPLEX, NEW JERSEY.',
        'Objective: a soldier that does not break. Two tracks: (A) the HAVOC powered suit and its plasma core; (B) the MERIDIAN serum, a cellular rewrite for endurance, healing and fear suppression.',
        'Track A met every milestone. Track B is to be continued under the authorisation of the Office of Continuity.'] },
    { title: 'MERIDIAN — SERUM TRIAL LOG 31', content: [
        'Subjects 19–27: full rewrite within 40 hours. Cognitive loss total. Aggression extreme. Transmissible through bite.',
        'The rewrite does not stop. It steps through stages at fixed intervals — Dr. Voss calls it a schedule. Every stage was on our charts before we saw it.',
        'Recommendation (Voss): terminate track B. Recommendation (Director): move the culture to the vault and continue.'] },
    { title: 'MERIDIAN — THE VAULT', content: [
        'The culture no longer needs subjects. It grows on anything organic and it signals. Every rewritten subject within kilometres turns toward it.',
        'It is kept dormant by cold and by the vault field. Both run on the reactor, with batteries for 90 days.',
        'Director\'s note: the colony is the product. The serum was only the delivery method.'] },
    { title: 'MERIDIAN — LAST ENTRY', content: [
        'Reactor scram failed. Containment on batteries. Evacuating Dr. Voss\'s team by air.',
        'Meridian Security has orders to hold the perimeter and let nobody in. The SAM sites are on automatic.',
        'If anyone reads this: keep the vault shut.'] }
];

defineGameMethods({
    // ------------------------------------------------------------------ geometry ---------------------------------
    // the laboratory: the main block (tile rect), its doors (an open tile south of it) and the whole complex's tile rect
    labInfo() {
        if (this._labInfo && this._labInfo.lay === this.layoutId) return this._labInfo;
        const NJ = this.njLayout ? this.njLayout() : null;
        if (!NJ || !NJ.lab) return null;
        const L = NJ.lab, T = TILE_SIZE;
        const t = this.findOpenTileNear(Math.floor(L.c + L.w / 2), L.r + L.h + 1, 8);
        const door = t ? { x: t.c * T + 16, y: t.r * T + 16 } : { x: (L.c + L.w / 2) * T, y: (L.r + L.h + 1) * T };
        // the whole complex (main block, wings, plant) as one rect in px
        let c0 = L.c, r0 = L.r, c1 = L.c + L.w, r1 = L.r + L.h;
        for (const b of this.cityStructures || []) {
            if (b.landmark !== NJ_LAB_ID && b.landmarkPart !== NJ_LAB_ID) continue;
            c0 = Math.min(c0, b.c); r0 = Math.min(r0, b.r); c1 = Math.max(c1, b.c + b.w); r1 = Math.max(r1, b.r + b.h);
        }
        this._labInfo = { lay: this.layoutId, name: L.name, c: L.c, r: L.r, w: L.w, h: L.h, x: (L.c + L.w / 2) * T, y: (L.r + L.h / 2) * T, door,
            rect: { x0: c0 * T, y0: r0 * T, x1: c1 * T, y1: r1 * T } };
        return this._labInfo;
    },
    labIsPart(b) { return !!b && (b.landmark === NJ_LAB_ID || b.landmarkPart === NJ_LAB_ID); },
    labStructAt(wx, wy) {
        if (!this.cityStructAtTile || !this.njLayout || !this.njLayout()) return null;
        const b = this.cityStructAtTile(Math.floor(wx / TILE_SIZE), Math.floor(wy / TILE_SIZE));
        return this.labIsPart(b) ? b : null;
    },
    // is a point "at the lab" (the doors or right beside the complex)?
    labAt(x, y, pad = 0) {
        const L = this.labInfo();
        if (!L) return false;
        if (Math.hypot(x - L.door.x, y - L.door.y) <= LAB.reach + pad) return true;
        const R = L.rect, dx = Math.max(R.x0 - x, 0, x - R.x1), dy = Math.max(R.y0 - y, 0, y - R.y1);
        return Math.hypot(dx, dy) <= LAB.wallPad + pad;
    },
    labGroundUnit(e) { return !!e && e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle') && !e._removed && e.hp > 0 && !e.isAir && !e.canFly; },
    // the player's ground forces at the lab (troops and vehicles; aircraft cannot enter)
    labPresentUnits() {
        const out = [];
        if (!this.labInfo()) return out;
        for (const e of this.entities) if (this.labGroundUnit(e) && this.labAt(e.x, e.y, e.radius || 0)) out.push(e);
        return out;
    },
    // item records of a type carried by the forces at the lab (incl. their passengers; never installed kits)
    labItemsPresent(type) {
        const out = [], seen = new Set();
        const walk = (e) => {
            for (const id of e.itemIds || []) {
                if (seen.has(id)) continue;
                seen.add(id);
                const r = this.getItem(id);
                if (r && r.type === type && !r.installed && !r.pkgId) out.push(r);
            }
            for (const p of e.passengers || []) walk(p);
        };
        for (const e of this.labPresentUnits()) walk(e);
        return out;
    },
    // Resource Mode trucks close to the doors (they can pay for the reactor)
    labTrucks() {
        const L = this.labInfo();
        if (!L) return [];
        return this.entities.filter(e => e.faction === 'player' && e.category === 'vehicle' && e.res && !e._removed && e.hp > 0 &&
            Math.hypot(e.x - L.door.x, e.y - L.door.y) <= LAB.truckR + (e.radius || 0));
    },
    labResAvail() {
        const L = this.labInfo();
        if (!L) return { scrap: 0, fuel: 0, net: { scrap: 0, fuel: 0 } };
        const net = this.resAvailAt(L.door);
        if (this.infiniteResources) return { scrap: Infinity, fuel: Infinity, net };
        let s = net.scrap, f = net.fuel;
        for (const t of this.labTrucks()) { s += this.holderAvail(t, 'scrap'); f += this.holderAvail(t, 'fuel'); }
        return { scrap: s, fuel: f, net };
    },
    labReactorReqs() {
        const a = this.labInfo() ? this.labResAvail() : { scrap: 0, fuel: 0 };
        return { kits: this.labItemsPresent('radprotect').length, core: this.labItemsPresent('reactor_core').length, scrap: a.scrap, oil: a.fuel };
    },

    // ------------------------------------------------------------------ entering ---------------------------------
    // right-click on the complex with ground forces selected: they walk to the doors; the overlay opens when one arrives
    labRightClick(wx, wy, queue) {
        const b = this.labStructAt(wx, wy);
        if (!b) return false;
        const N = this.njState || (this.njState = { v: 1, labFound: false, labFoundAt: null, samLost: [] });
        const sel = this.getSelectedMobileForces();
        if (!sel.length) return false;
        if (N.breached) { this.showRadio('☣ THE LABORATORY IS GONE — ONLY THE BIOMASS IS LEFT.'); return false; }
        const units = sel.filter(u => this.labGroundUnit(u));
        if (!units.length) { this.showRadio('THE LABORATORY CAN ONLY BE ENTERED BY GROUND FORCES.'); return true; }
        const L = this.labInfo();
        const slots = this.computeFormationPositions(units, L.door.x, L.door.y + 24);
        this.issueOrders(units, (u, i) => slots[i] ? { kind: 'move', x: slots[i].x, y: slots[i].y } : null, queue);
        N.labVisit = { ids: units.map(u => u.id), at: Math.round(this.elapsedTime * 10) / 10 };
        this.pings.push({ x: L.door.x, y: L.door.y, color: '#79c0ff', life: 0.8 });
        sfx.playRadioAck('confirm');
        if (!N.labFound) { N.labFound = true; N.labFoundAt = Math.round(this.elapsedTime); }
        if (units.some(u => this.labAt(u.x, u.y, u.radius || 0))) { N.labVisit = null; this.openLabModal(); }
        else this.showRadio(`${units.length} UNIT${units.length > 1 ? 'S' : ''} MOVING TO THE ${L.name} — THE LAB OPENS WHEN THEY REACH THE DOORS.`);
        return true;
    },
    // every story tick: a pending visit opens the overlay when one of its units arrives; the open overlay is refreshed
    updateLabVisits() {
        const N = this.njState;
        if (!N) return;
        const v = N.labVisit;
        if (v) {
            if (N.breached || this.elapsedTime - (v.at || 0) > LAB.visitLife) N.labVisit = null;
            else if (v.ids.some(id => { const u = this.getEntityById(id); return u && this.labGroundUnit(u) && this.labAt(u.x, u.y, u.radius || 0); })) {
                N.labVisit = null;
                if (!this.labOpen && !this.cutscene) this.openLabModal();
            }
        }
        if (this.labOpen) this.refreshLabModal();
    },
    // the keycard call after the reactor
    updateLabEvents() {
        const N = this.njState;
        if (!N || !N.reactorFixed) return;
        if (N.keycardCallAt === undefined || N.keycardCallAt === null) N.keycardCallAt = Math.round(this.elapsedTime + LAB.keycardDelay);
        if (!N.keycardCalled && this.elapsedTime >= N.keycardCallAt) {
            N.keycardCalled = Math.max(1, Math.round(this.elapsedTime));
            this.playDialogue('st_keycard_call');
            this.notify({ topic: 'story', key: 'story_keycard', title: 'THE LOCKED LABORATORY',
                text: 'The Secretary wants the containment vault opened. It needs the laboratory director\'s keycard — she is tracking down where it ended up.',
                sub: 'Orders on where to find the keycard will follow.' });
        }
    },

    // ------------------------------------------------------------------ room actions -----------------------------
    labReactorBlock() {
        const N = this.njState || {};
        if (N.breached) return 'THE LABORATORY IS GONE';
        if (N.reactorFixed) return 'THE REACTOR IS ALREADY ONLINE';
        if (!this.labPresentUnits().length) return 'NO UNITS AT THE LAB';
        const q = this.labReactorReqs(), R = LAB.reactor;
        if (q.kits < R.kits) return `${R.kits} RAD PROTECTION EQUIPMENT NEEDED AT THE LAB (${q.kits} HERE)`;
        if (q.core < 1) return 'THE REACTOR CORE MUST BE CARRIED TO THE LAB';
        if (q.scrap + 1e-6 < R.scrap || q.oil + 1e-6 < R.oil) return `${R.scrap} SCRAP / ${R.oil} OIL NEEDED — FROM A STORAGE NETWORK AT THE LAB OR RESOURCE MODE TRUCKS AT THE DOORS`;
        return '';
    },
    labFixReactor() {
        const why = this.labReactorBlock();
        if (why) { sfx.playRadioAck('error'); this.showRadio('☢ REACTOR: ' + why + '.'); return false; }
        const L = this.labInfo(), R = LAB.reactor, N = this.njState;
        // materials: the storage network at the doors first, then the trucks (moved, never created)
        if (!this.infiniteResources) {
            const a = this.labResAvail();
            const ns = Math.min(R.scrap, a.net.scrap), nf = Math.min(R.oil, a.net.fuel);
            if (!this.spendAt(L.door, ns, nf)) return false;
            let rs = R.scrap - ns, rf = R.oil - nf, ts = 0, tf = 0;
            for (const t of this.labTrucks()) {
                if (rs > 1e-9) { const q = this.holderTakeRaw(t, 'scrap', Math.min(rs, this.holderAvail(t, 'scrap'))); rs -= q; ts += q; }
                if (rf > 1e-9) { const q = this.holderTakeRaw(t, 'fuel', Math.min(rf, this.holderAvail(t, 'fuel'))); rf -= q; tf += q; }
            }
            if (ts || tf) { this.statSpend(ts, tf); this.resBump(); }
        }
        // the kit and the core are used up
        this.labItemsPresent('radprotect').slice(0, R.kits).forEach(r => this.consumeItem(r));
        this.labItemsPresent('reactor_core').slice(0, 1).forEach(r => this.consumeItem(r));
        N.reactorFixed = Math.max(1, Math.round(this.elapsedTime));
        N.keycardCallAt = Math.round(this.elapsedTime + LAB.keycardDelay);
        // the island's radiation stops: markers fade, nobody is exposed any more
        this._njExposed = 0; this._njIn = new Set(); this._tacRadCv = null;
        for (const e of this.entities) if (e.radHitAt !== undefined && this.inNjSector(e.x, e.y) && !this.radZoneAt(e.x, e.y)) e.radHitAt = -999;
        sfx.playRadioAck('liberate');
        this.showRadio('☢ MERIDIAN REACTOR ONLINE — CONTAINMENT ON MAIN POWER. THE RADIATION OVER NEW JERSEY IS GONE.');
        this.notify({ topic: 'story', key: 'story_reactor', title: 'REACTOR ONLINE', x: L.door.x, y: L.door.y,
            text: 'The Meridian reactor runs again. The environmental radiation over the New Jersey Sector has stopped — troops and vehicles no longer lose health on the island.',
            sub: 'The Secretary will be in touch about the Locked Laboratory.' });
        this.playDialogue('st_reactor_on');
        this._labSig = null;
        return true;
    },
    labSamBlock() {
        const N = this.njState || {};
        if (N.breached) return 'THE LABORATORY IS GONE';
        if (N.samOff) return 'THE SAM NETWORK IS ALREADY SHUT DOWN';
        if (!this.labPresentUnits().length) return 'NO UNITS AT THE LAB';
        return '';
    },
    askLabSamShutdown() {
        const why = this.labSamBlock();
        if (why) { sfx.playRadioAck('error'); this.showRadio('CONTROL ROOM: ' + why + '.'); return false; }
        this.showConfirmDialog({ title: 'SHUT DOWN THE SAM NETWORK?',
            lines: ['Every SAM site on the New Jersey island stands down for good.', 'Your aircraft can fly, land, unload and fight over the island again.'],
            buttons: [{ label: 'SHUT DOWN', cls: 'go', action: () => this.labSamShutdown() }, { label: 'CANCEL', cancel: true }] });
        return true;
    },
    labSamShutdown() {
        if (this.labSamBlock()) return false;
        const N = this.njState;
        N.samOff = Math.max(1, Math.round(this.elapsedTime));
        this.samMissiles = [];
        for (const e of this.entities) if (e.samSite) { e.lockId = null; e.lockT = 0; }
        this._samLive = undefined; this._samLiveAt = -1; this._samAirPath = null; this._tacAirCv = null;
        sfx.playRadioAck('liberate');
        this.showRadio('🚀 CONTROL ROOM: THE SAM NETWORK HAS STOOD DOWN — NEW JERSEY AIRSPACE IS OPEN.');
        const L = this.labInfo();
        this.notify({ topic: 'story', key: 'story_sam', title: 'SAM NETWORK OFFLINE', x: L ? L.door.x : null, y: L ? L.door.y : null,
            text: 'The laboratory\'s control room ordered every SAM site on the island to stand down. Aircraft can operate over New Jersey again.' });
        this._labSig = null;
        if (this.refreshSamWarning) this.refreshSamWarning();
        return true;
    },
    labVaultBlock(step) {
        const N = this.njState || {};
        if (N.breached) return 'THE VAULT IS OPEN';
        if (!this.labPresentUnits().length) return 'NO UNITS AT THE LAB';
        if (!N.reactorFixed) return 'THE VAULT DOORS HAVE NO POWER — RESTORE THE REACTOR FIRST';
        if (step === 'unlock') {
            if (N.keycardUsed) return 'ALREADY UNLOCKED';
            if (!this.labItemsPresent('lab_keycard').length) return 'THE KEYCARD MUST BE CARRIED TO THE LAB';
        } else if (!N.keycardUsed) return 'THE VAULT IS LOCKED';
        return '';
    },
    labUnlockVault() {
        const why = this.labVaultBlock('unlock');
        if (why) { sfx.playRadioAck('error'); this.showRadio('LOCKED LABORATORY: ' + why + '.'); return false; }
        const rec = this.labItemsPresent('lab_keycard')[0];
        this.consumeItem(rec);
        this.njState.keycardUsed = Math.max(1, Math.round(this.elapsedTime));
        sfx.playRadioAck('confirm');
        this.showRadio('🗝 LOCKED LABORATORY: KEYCARD ACCEPTED. THE BLAST DOORS ARE UNLOCKED.');
        this._labSig = null;
        return true;
    },
    askLabOpenVault() {
        const why = this.labVaultBlock('open');
        if (why) { sfx.playRadioAck('error'); this.showRadio('LOCKED LABORATORY: ' + why + '.'); return false; }
        this.showConfirmDialog({ title: 'OPEN CONTAINMENT?', danger: true,
            lines: ['Dr. Voss begs you not to. The Secretary insists.', '⚠ WARNING: this cannot be undone.'],
            buttons: [{ label: 'OPEN CONTAINMENT', cls: 'danger', action: () => this.labOpenVault() }, { label: 'CANCEL', cancel: true }] });
        return true;
    },
    labOpenVault() {
        if (this.labVaultBlock('open')) return false;
        this.closeLabModal(true);
        if (this.startLabBreach) this.startLabBreach();
        return true;
    },
    labDownloadRecords() {
        const N = this.njState || {};
        if (N.archiveDone) return false;
        if (!this.labPresentUnits().length) { sfx.playRadioAck('error'); this.showRadio('RECORDS ARCHIVE: NO UNITS AT THE LAB.'); return false; }
        N.archiveDone = Math.max(1, Math.round(this.elapsedTime));
        for (const r of LAB_RECORDS) this.archiveDataLog('lab_records', r.title, r.content);
        sfx.playRadioAck('build');
        this.showRadio(`📁 RECORDS ARCHIVE: ${LAB_RECORDS.length} FILES DOWNLOADED INTO THE DATA LOGS.`);
        this._labSig = null;
        return true;
    },

    // ------------------------------------------------------------------ the overlay ------------------------------
    openLabModal() {
        if (!this.running || this.homeOpen) return false;
        const modal = document.getElementById('lab-modal');
        if (!modal || !this.labInfo()) return false;
        this.bindLabModal();
        if (this.tacOpen) this.closeTacticalMap();
        if (this.techOpen) this.closeTechTree(true);
        if (this.logsOpen) this.closeDataLogs(true);
        if (this.statsOpen) this.closeStatistics(true);
        if (this.railnetOpen) this.closeRailNet(true);
        if (this.guideOpen) this.closeGuidebook(true);
        if (this.contractsOpen) this.closeContracts(true);
        if (this._noticeOpen) this.closeNotice();
        this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach(k => { this.keys[k] = false; });
        this.labOpen = true;
        if (!this._labRoom) this._labRoom = 'reactor';
        this._labSig = null;
        modal.style.display = 'flex';
        if (this.closeControlPanel) { this.closeControlPanel(); this.refreshControlPanel(); }
        sfx.playRadioAck('select');
        this.refreshLabModal(true);
        return true;
    },
    closeLabModal(silent = false) {
        const modal = document.getElementById('lab-modal');
        if (modal) modal.style.display = 'none';
        if (!this.labOpen) return false;
        this.labOpen = false;
        if (!silent) sfx.playRadioAck('select');
        return true;
    },
    bindLabModal() {
        const modal = document.getElementById('lab-modal');
        if (!modal || modal.dataset.bound) return;
        modal.dataset.bound = '1';
        const close = document.getElementById('btn-lab-close');
        if (close) close.addEventListener('click', () => this.closeLabModal());
        modal.addEventListener('click', (e) => {
            const room = e.target.closest('[data-lab-room]');
            if (room) { this._labRoom = room.dataset.labRoom; this._labSig = null; this.refreshLabModal(true); sfx.playRadioAck('select'); return; }
            const b = e.target.closest('[data-lab-act]');
            if (!b || b.disabled) return;
            const act = b.dataset.labAct;
            if (act === 'reactor') this.labFixReactor();
            else if (act === 'sam') this.askLabSamShutdown();
            else if (act === 'unlock') this.labUnlockVault();
            else if (act === 'open') this.askLabOpenVault();
            else if (act === 'records') this.labDownloadRecords();
            this.refreshLabModal(true);
        });
    },
    // one room's state line
    labRoomState(k) {
        const N = this.njState || {};
        if (k === 'reactor') return N.reactorFixed ? { t: 'ONLINE', c: 'ok' } : { t: 'OFFLINE · LEAKING', c: 'bad' };
        if (k === 'control') return N.samOff ? { t: 'SAM NETWORK STOOD DOWN', c: 'ok' } : (this.samNetworkActive && this.samNetworkActive() ? { t: 'SAM NETWORK ACTIVE', c: 'warn' } : { t: 'NO SAM SITES LEFT', c: 'ok' });
        if (k === 'vault') return N.breached ? { t: 'BREACHED', c: 'bad' } : (N.keycardUsed ? { t: 'UNLOCKED', c: 'warn' } : { t: N.reactorFixed ? 'LOCKED · KEYCARD' : 'LOCKED · NO POWER', c: 'idle' });
        if (k === 'archive') return N.archiveDone ? { t: 'DOWNLOADED', c: 'ok' } : { t: 'RECORDS INTACT', c: 'idle' };
        return { t: '', c: 'idle' };
    },
    labCrewText(units) {
        if (!units.length) return 'NOBODY AT THE DOORS — bring ground forces to the lab';
        const n = {};
        for (const u of units) { const nm = u.category === 'vehicle' ? ((VEHICLE_DEFS[u.type] || {}).name || u.type) : ((UNIT_DEFS[u.type] || {}).name || u.type); n[nm] = (n[nm] || 0) + 1; }
        return 'AT THE DOORS: ' + Object.entries(n).map(([k, v]) => `${v}× ${k}`).join(', ');
    },
    refreshLabModal(force = false) {
        if (!this.labOpen) return;
        const N = this.njState || {}, units = this.labPresentUnits(), room = this._labRoom || 'reactor';
        const q = this.labReactorReqs();
        const sig = [room, units.length, units.map(u => u.type).join(','), q.kits, q.core, Math.floor(q.scrap), Math.floor(q.oil),
            N.reactorFixed, N.samOff, N.keycardUsed, N.breached, N.archiveDone, this.labItemsPresent('lab_keycard').length, this.samNetworkActive ? this.samNetworkActive() : 0].join('|');
        if (!force && sig === this._labSig) return;
        this._labSig = sig;
        const crew = document.getElementById('lab-crew');
        if (crew) { crew.textContent = this.labCrewText(units); crew.classList.toggle('none', !units.length); }
        // the floor plan
        const plan = document.getElementById('lab-plan');
        if (plan) {
            plan.textContent = '';
            for (const k of LAB.rooms) {
                const R = LAB_ROOMS[k], s = this.labRoomState(k);
                const card = document.createElement('button'); card.type = 'button';
                card.className = 'lab-room' + (k === room ? ' sel' : '');
                card.dataset.labRoom = k;
                const cv = document.createElement('canvas'); cv.width = 96; cv.height = 56; cv.className = 'lab-art';
                this.labDrawRoom(cv.getContext('2d'), k);
                const nm = document.createElement('div'); nm.className = 'lab-rname'; nm.textContent = R.name;
                const st = document.createElement('div'); st.className = 'lab-rstate ' + s.c; st.textContent = s.t;
                card.append(cv, nm, st);
                plan.appendChild(card);
            }
        }
        // the selected room
        const det = document.getElementById('lab-detail');
        if (!det) return;
        det.textContent = '';
        const R = LAB_ROOMS[room], s = this.labRoomState(room);
        const h = document.createElement('div'); h.className = 'lab-dh'; h.textContent = R.name;
        const st = document.createElement('div'); st.className = 'lab-rstate big ' + s.c; st.textContent = s.t;
        det.append(h, st);
        for (const p of R.desc) { const e = document.createElement('p'); e.className = 'lab-desc'; e.textContent = p; det.appendChild(e); }
        const reqs = document.createElement('div'); reqs.className = 'lab-reqs';
        const row = (txt, ok) => { const r = document.createElement('div'); r.className = 'lab-req' + (ok ? ' ok' : ''); r.textContent = `${ok ? '✔' : '▢'} ${txt}`; reqs.appendChild(r); };
        const btns = document.createElement('div'); btns.className = 'lab-btns';
        const btn = (act, label, why, cls = '') => {
            const b = document.createElement('button'); b.type = 'button'; b.className = 'lab-btn ' + cls; b.dataset.labAct = act; b.textContent = label;
            b.disabled = !!why; b.title = why || label; btns.appendChild(b);
            if (why) { const w = document.createElement('div'); w.className = 'lab-why'; w.textContent = why; btns.appendChild(w); }
        };
        const fmt = (v) => v === Infinity ? '∞' : Math.floor(v);
        const RR = LAB.reactor;
        if (room === 'reactor') {
            if (!N.reactorFixed) {
                row(`Rad Protection Equipment carried by units at the lab: ${q.kits}/${RR.kits}`, q.kits >= RR.kits);
                row('Reactor Core carried by a unit at the lab', q.core >= 1);
                row(`Scrap ${fmt(q.scrap)}/${RR.scrap} (storage network at the doors + Resource Mode trucks)`, q.scrap + 1e-6 >= RR.scrap);
                row(`Oil ${fmt(q.oil)}/${RR.oil}`, q.oil + 1e-6 >= RR.oil);
                btn('reactor', 'RESTORE REACTOR', this.labReactorBlock(), 'go');
            } else row('Reactor online — no more radiation on the island', true);
        } else if (room === 'control') {
            if (!N.samOff) btn('sam', 'SHUT DOWN SAM NETWORK', this.labSamBlock(), 'go');
            else row('Every SAM site stands down — the airspace is open', true);
        } else if (room === 'vault') {
            row('Reactor online (power for the blast doors)', !!N.reactorFixed);
            row('Keycard carried by a unit at the lab', !!N.keycardUsed || this.labItemsPresent('lab_keycard').length > 0);
            if (!N.keycardUsed) btn('unlock', 'UNLOCK WITH KEYCARD', this.labVaultBlock('unlock'));
            else if (!N.breached) btn('open', 'OPEN CONTAINMENT', this.labVaultBlock('open'), 'danger');
            if (!N.keycardCalled && !N.keycardUsed && !this.labItemsPresent('lab_keycard').length) {
                const w = document.createElement('p'); w.className = 'lab-desc dim'; w.textContent = 'Nobody knows where the director\'s keycard ended up.'; det.appendChild(w);
            }
        } else if (room === 'archive') {
            if (!N.archiveDone) btn('records', 'DOWNLOAD RECORDS', units.length ? '' : 'NO UNITS AT THE LAB');
            else row(`${LAB_RECORDS.length} files in the Data Logs (MERIDIAN LABORATORY RECORDS)`, true);
        }
        if (reqs.childNodes.length) det.appendChild(reqs);
        if (btns.childNodes.length) det.appendChild(btns);
    },

    // ------------------------------------------------------------------ room art (pixel art, 96 x 56) ------------
    labDrawRoom(c, k) {
        const N = this.njState || {}, W = 96, H = 56;
        const px = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
        // floor: dark tiles with grime
        px(0, 0, W, H, '#11150f');
        for (let y = 0; y < H; y += 8) for (let x = 0; x < W; x += 8) { const h = v13Hash(x, y, 77); px(x, y, 8, 8, (h & 3) === 0 ? '#151a13' : '#12160f'); if ((h & 31) === 5) px(x + (h >> 5 & 7), y + (h >> 8 & 7), 2, 1, '#0b0d09'); }
        c.strokeStyle = '#2b3326'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, W - 1, H - 1);
        px(0, 0, W, 4, '#20261c');   // back wall
        const hazard = (x, y, w) => { for (let i = 0; i < w; i += 4) px(x + i, y, 2, 2, '#d8b62f'), px(x + i + 2, y, 2, 2, '#1b1b14'); };
        if (k === 'reactor') {
            const on = !!N.reactorFixed, cx = 48, cy = 28;
            px(6, 26, 30, 4, '#3a4048'); px(60, 26, 30, 4, '#3a4048');   // coolant pipes
            px(6, 27, 30, 1, '#57606a'); px(60, 27, 30, 1, '#57606a');
            for (let r = 19; r >= 0; r--) {   // the vessel (pixel disc, lit from the top left)
                const col = r > 16 ? '#2d333b' : r > 13 ? '#57606a' : r > 11 ? '#3a4048' : (on ? (r > 6 ? '#1b6b3a' : r > 3 ? '#3fb950' : '#d2ffd9') : (r > 6 ? '#2a1414' : r > 3 ? '#4a1e1e' : '#7a2a2a'));
                c.fillStyle = col; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
            }
            px(cx - 12, cy - 12, 4, 2, 'rgba(255,255,255,0.18)');
            if (on) { c.fillStyle = 'rgba(126,231,135,0.12)'; c.beginPath(); c.arc(cx, cy, 26, 0, Math.PI * 2); c.fill(); }
            px(cx - 1, cy - 19, 2, 4, on ? '#7ee787' : '#ff3b30');
            hazard(4, 50, 88);
            px(78, 8, 12, 9, '#20261c'); px(79, 9, 10, 7, on ? '#14341d' : '#3a0f0f'); px(80, 11, 8, 1, on ? '#7ee787' : '#ff7b72'); px(80, 13, 5, 1, on ? '#7ee787' : '#ff7b72');
        } else if (k === 'control') {
            const off = !!N.samOff;
            px(10, 6, 76, 24, '#20261c'); px(12, 8, 72, 20, '#08120c');   // the big screen: the island and its SAM sites
            c.fillStyle = off ? '#1e3a26' : '#2a5a36';
            c.beginPath(); c.moveTo(40, 10); c.lineTo(56, 11); c.lineTo(60, 18); c.lineTo(55, 26); c.lineTo(42, 26); c.lineTo(37, 18); c.closePath(); c.fill();
            for (const [x, y] of [[44, 13], [52, 14], [41, 19], [57, 19], [47, 23], [53, 23], [49, 17]]) {
                if (off) { px(x - 1, y - 1, 3, 1, '#57606a'); px(x, y - 2, 1, 3, '#57606a'); }
                else { px(x - 1, y - 1, 3, 3, '#ff3b30'); px(x, y, 1, 1, '#ffd0cc'); }
            }
            px(14, 9, 18, 2, off ? '#3fb950' : '#ff7b72');
            for (const x of [10, 38, 66]) { px(x, 38, 20, 10, '#2d333b'); px(x + 2, 36, 16, 4, '#3a4048'); px(x + 4, 37, 12, 2, off ? '#3fb950' : '#d8b62f'); px(x + 3, 41, 3, 2, '#ff7b72'); px(x + 8, 41, 3, 2, '#79c0ff'); px(x + 13, 41, 3, 2, '#7ee787'); }
        } else if (k === 'vault') {
            const unl = !!N.keycardUsed, br = !!N.breached, cx = 48, cy = 29;
            px(20, 6, 56, 46, '#1c2128');
            for (let r = 21; r >= 0; r--) {
                let col = r > 19 ? '#d8b62f' : r > 17 ? '#3a4048' : r > 5 ? '#57606a' : '#2d333b';
                if (r > 19 && Math.floor(r) === 20) col = '#1b1b14';
                c.fillStyle = col; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
            }
            for (let a = 0; a < 16; a++) { const ang = a / 16 * Math.PI * 2; if (a % 2) continue; c.fillStyle = '#1b1b14'; c.fillRect(Math.round(cx + Math.cos(ang) * 20) - 1, Math.round(cy + Math.sin(ang) * 20) - 1, 2, 2); }
            for (let a = 0; a < 6; a++) { const ang = a / 6 * Math.PI * 2; px(Math.round(cx + Math.cos(ang) * 11) - 1, Math.round(cy + Math.sin(ang) * 11) - 1, 3, 3, '#2d333b'); }
            if (br) {   // torn open: the biomass behind it
                c.fillStyle = '#4a0f1e'; c.beginPath(); c.arc(cx, cy, 14, 0, Math.PI * 2); c.fill();
                for (let i = 0; i < 9; i++) { const ang = i * 0.7, len = 18 + (i * 7) % 14; c.strokeStyle = i % 2 ? '#a3243e' : '#6e1830'; c.lineWidth = 2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len * 0.7); c.stroke(); }
                px(cx - 2, cy - 2, 4, 4, '#ff6b8a');
            }
            px(80, 24, 8, 12, '#2d333b'); px(81, 26, 6, 4, unl || br ? '#3fb950' : '#ff3b30'); px(82, 32, 4, 1, '#d8b62f');   // the card reader
            hazard(20, 52, 56);
        } else if (k === 'archive') {
            const done = !!N.archiveDone;
            for (let s = 0; s < 3; s++) {
                const y = 8 + s * 14;
                px(6, y + 10, 60, 2, '#3a4048');
                for (let i = 0; i < 14; i++) { const h = v13Hash(i, s, 41); px(8 + i * 4, y + (h & 3), 3, 10 - (h & 3), ['#5b4a2a', '#c9a65a', '#2d4a6b', '#6e3a2a', '#48542f'][h % 5]); }
            }
            px(72, 22, 18, 26, '#2d333b'); px(74, 24, 14, 10, done ? '#14341d' : '#0f1d2e');
            for (let i = 0; i < 4; i++) px(75, 25 + i * 2, done ? 12 : 4 + (i * 3) % 9, 1, done ? '#7ee787' : '#79c0ff');
            px(75, 38, 12, 2, '#57606a'); px(75, 42, 3, 3, done ? '#3fb950' : '#d8b62f');
        }
    }
});
