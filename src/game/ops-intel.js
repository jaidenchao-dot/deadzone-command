'use strict';
// V11.5: OPERATIONS INTELLIGENCE on the Tactical Map — the sector / survivor / mercenary status lists that used to fill
// the bottom console whenever nothing was selected. Same data and the same rules as before:
//   • sectors   = this.districts (status, hives / zombies left, liberation bonus; infinite mode: the 12 nearest the
//                 map's centre, as the old list showed the 12 nearest the camera)
//   • survivors = this.survivorIntel signals (estimated zones, false leads hidden, confirmed ones point at the real
//                 spot), plus outposts the player has actually discovered and shelters remembered under fog
//   • mercs     = discovered this.mercCamps only
// Nothing here scans the world: the lists read those small arrays. The panel is built only while the Tactical Map is
// open (refreshTacPanel calls refreshTacIntel) and only when its signature changes; one tab is shown at a time and the
// whole section folds away (OPS INTEL button / section title) when the player concentrates on fire missions.
const OPS_INTEL_TABS = ['sectors', 'survivors', 'mercs'];
const OPS_INTEL_STORAGE = 'deadzone_tac_intel_tab';

defineGameMethods({
    bindOpsIntel() {
        let tab = 'sectors';
        try { tab = localStorage.getItem(OPS_INTEL_STORAGE) || 'sectors'; } catch (e) {}
        this._tacIntelTab = OPS_INTEL_TABS.includes(tab) ? tab : 'sectors';
        document.querySelectorAll('#tac-intel-tabs .tac-tab').forEach(b => {
            b.addEventListener('click', () => this.setTacIntelTab(b.dataset.intel));
        });
        const hb = document.getElementById('btn-tac-intel');
        if (hb) hb.addEventListener('click', () => this.toggleTacIntel());
    },

    tacIntelOpen() { return !(this._tacCollapsed && this._tacCollapsed.intel); },

    // OPS INTEL button: fold / unfold the section; opening it scrolls it into view in the side panel
    toggleTacIntel(force) {
        const want = force !== undefined ? !!force : !this.tacIntelOpen();
        if (want !== this.tacIntelOpen()) this.tacToggleSection('intel');
        if (want) {
            const sec = document.getElementById('tac-intel-sec');
            if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'nearest' });
        }
        this._tacIntelSig = null;
        this.refreshTacIntel(true);
    },

    setTacIntelTab(key) {
        if (!OPS_INTEL_TABS.includes(key)) return;
        this._tacIntelTab = key;
        try { localStorage.setItem(OPS_INTEL_STORAGE, key); } catch (e) {}
        if (!this.tacIntelOpen()) this.tacToggleSection('intel');
        this._tacIntelSig = null;
        this.refreshTacIntel(true);
        sfx.playRadioAck('select');
    },

    // where a list entry points: centre the planning map there and drop the coordinate probe marker on it
    tacIntelLocate(x, y) {
        this.tacCenterOn(x, y);
        this._tacProbe = { x, y, t: performance.now() };
    },

    // the old chip behaviour (pan the battlefield camera there) — closes the planning map
    tacIntelGoTo(x, y) {
        this.closeTacticalMap();
        this.panCameraToWorld(x, y);
    },

    // ---- data (small arrays only) --------------------------------------------------------------------------------
    tacIntelSectors() {
        let list = this.districts || [];
        if (this.infinite && list.length > 12) {
            const cx = this.tac ? this.tac.cx : this.cam.x, cy = this.tac ? this.tac.cy : this.cam.y;
            const dd = (d) => Math.hypot(((d.c1 + d.c2 + 1) / 2) * TILE_SIZE - cx, ((d.r1 + d.r2 + 1) / 2) * TILE_SIZE - cy);
            list = list.slice().sort((a, b) => dd(a) - dd(b)).slice(0, 12);
        }
        return list.map(d => ({
            key: 'd' + d.c1 + ',' + d.r1, cls: d.status,
            x: ((d.c1 + d.c2 + 1) / 2) * TILE_SIZE, y: ((d.r1 + d.r2 + 1) / 2) * TILE_SIZE,
            main: d.name.toUpperCase(),
            tag: d.status === 'reclaimed' ? 'SECURED' : (d.hivesAlive > 0 ? `${d.hivesAlive} HIVE${d.hivesAlive > 1 ? 'S' : ''}` : `${d.zombiesAlive} ZED`),
            title: `${d.name} — Status: ${d.status.toUpperCase()} | Liberation Bonus: +${d.rewardScrap} Scrap, +${d.rewardFuel} Fuel`
        }));
    },

    tacIntelSurvivors() {
        const rows = [];
        for (const sig of (this.survivorIntel || [])) {
            if (sig.status === 'false') continue;   // false leads stay hidden, exactly as before
            const conf = sig.status === 'confirmed';
            rows.push({
                key: 's' + sig.label + sig.status, cls: 'surv' + (conf ? ' confirmed' : ''), group: 'SIGNALS',
                x: conf ? sig.trueX : sig.x, y: conf ? sig.trueY : sig.y,
                main: `📡 ${sig.label}`, tag: conf ? 'CONFIRMED ✓' : 'ESTIMATE ?',
                title: conf ? `${sig.label} — Survivors confirmed.` : `${sig.label} — ${sig.flavor}. Estimated zone only; survivors may be anywhere inside the circle — or nowhere.`
            });
        }
        for (const op of (this.outposts || [])) {
            if (!op.discovered) continue;
            rows.push({
                key: 'o' + op.id + (op.contacted ? 'c' : ''), cls: 'surv' + (op.contacted ? ' ok' : ''), group: 'OUTPOSTS',
                x: op.x, y: op.y, main: `⛺ ${op.name.toUpperCase()}`, tag: op.contacted ? 'JOINED' : 'NO CONTACT',
                title: op.contacted ? `${op.name} — the armed survivors joined your command.` : `${op.name} — armed survivors holding out. Move any unit close to make contact.`
            });
        }
        // V14 (world update): stranded rooftop survivors and roaming groups the player has found
        for (const rc of (this.roofCamps || [])) {
            if (!rc.discovered || rc.lost) continue;
            rows.push({
                key: 'r' + rc.id + (rc.contacted ? 'c' : ''), cls: 'surv' + (rc.contacted ? ' ok' : ''), group: 'ROOFTOPS',
                x: rc.x, y: rc.y, main: `🏢 ${rc.name.toUpperCase()}`, tag: rc.contacted ? 'REACHED' : 'STRANDED',
                title: rc.contacted ? `${rc.name} — reached; the survivors joined your command.` : `${rc.name} — survivors stranded on the roof. Right-click the roof with infantry: they climb the stairwell and make contact.`
            });
        }
        for (const g of (this.roamGroups || [])) {
            if (!g.discovered) continue;
            const lead = this.getEntityById(g.leaderId);
            if (!lead) continue;
            rows.push({
                key: 'g' + g.id + g.mode, cls: 'surv', group: 'ROAMING',
                x: lead.x, y: lead.y, main: `${g.kind === 'civ' ? '👥' : '🛡'} ${g.name.toUpperCase()} (${g.memberIds.length})`, tag: g.kind === 'civ' ? (g.mode === 'flee' ? 'FLEEING' : 'CIVILIANS') : (g.mode === 'fight' ? 'FIGHTING' : (g.mode === 'retreat' ? 'FALLING BACK' : 'MILITIA')),
                title: g.kind === 'civ' ? `${g.name} — civilians on the move. Reach them with any unit and they join you.` : `${g.name} — friendly militia patrol. They fight small groups of infected on their own and avoid hordes.`
            });
        }
        for (const snap of this.knownStructures ? this.knownStructures.values() : []) {
            if (snap.category !== 'shelter') continue;
            const live = this.getEntityById(snap.id);
            const s = live && this.isEntityVisible(live) ? live : snap;   // what the player knows about it
            rows.push({
                key: 'h' + s.id + (s.opened ? 'o' : ''), cls: 'surv' + (s.opened ? ' ok' : ''), group: 'SHELTERS',
                x: s.x, y: s.y, main: `🚪 ${(s.label || 'SHELTER').toUpperCase()}`, tag: s.opened ? 'CLEARED' : 'LOCKED',
                title: s.opened ? `${s.label} — breached; everyone inside has left.` : `${s.label} — civilians barricaded inside. Right-click the door with a ground unit to breach it.`
            });
        }
        return rows;
    },

    tacIntelMercs() {
        // V14 (world update): grouped by kind of territory — OUTPOST / FORTRESS / COMMUNITY (discovered ones only)
        const order = { OUTPOST: 0, FORTRESS: 1, COMMUNITY: 2 };
        const blurb = {
            OUTPOST: 'Scrap barricades, a watchtower and a stronghold that sends reinforcements.',
            FORTRESS: 'Level-2 walls, gun emplacements and a barracks. Raids your positions once the war drags on.',
            COMMUNITY: 'Level-3 walls, guarded entrances, patrols and armoured cars. The strongest mercenary territory; raids too.'
        };
        return (this.mercCamps || []).filter(c => c.discovered).map(camp => {
            const alive = camp.knownAlive !== false;
            const kind = this.mercVariantLabel(camp);
            const raiding = alive && camp.raid && camp.raid.warned;
            return {
                key: 'm' + camp.id + (alive ? '' : 'x') + (raiding ? 'r' : ''), cls: 'merc' + (alive ? '' : ' broken'), group: kind === 'OUTPOST' ? 'OUTPOSTS' : (kind === 'FORTRESS' ? 'FORTRESSES' : 'COMMUNITIES'),
                x: camp.x, y: camp.y, main: `☠ ${camp.name.toUpperCase()}`, tag: alive ? (raiding ? 'RAIDING' : kind) : 'BROKEN',
                title: `${camp.name} — Mercenary ${kind.toLowerCase()}. ${blurb[kind]} ${alive ? 'Destroy the ' + (kind === 'OUTPOST' ? 'stronghold' : 'barracks') + ' to stop reinforcements and seize the stockpile.' : 'Stronghold destroyed.'}`,
                _o: order[kind]
            };
        }).sort((a, b) => a._o - b._o);
    },

    // ---- panel ---------------------------------------------------------------------------------------------------
    refreshTacIntel(force) {
        const box = document.getElementById('tac-intel'), sum = document.getElementById('tac-intel-sum');
        if (!box) return;
        const open = this.tacIntelOpen();
        const hb = document.getElementById('btn-tac-intel');
        if (hb) hb.classList.toggle('active-tac', open);
        if (!open) { this._tacIntelSig = 'closed'; return; }
        const tab = this._tacIntelTab || 'sectors';
        const rows = tab === 'sectors' ? this.tacIntelSectors() : (tab === 'survivors' ? this.tacIntelSurvivors() : this.tacIntelMercs());
        const reclaimed = (this.districts || []).filter(d => d.status === 'reclaimed').length;
        const signals = (this.survivorIntel || []).filter(s => s.status === 'unknown' || s.status === 'confirmed').length;
        const summary = tab === 'sectors'
            ? `SECURED ${reclaimed}/${(this.districts || []).length} · HIVES ${this.entities.filter(e => e.category === 'hive').length} · KILLS ${this.kills}`
            : (tab === 'survivors' ? `RESCUED ${this.survivorsRescued} · ACTIVE SIGNALS ${signals} · OVERLAY ${this.showIntel ? 'ON' : 'OFF'} [J]` : `${rows.filter(r => !r.cls.includes('broken')).length} ACTIVE · ${rows.filter(r => r.cls.includes('broken')).length} BROKEN · BANDITS NEUTRALIZED ${this.mercKills || 0}`);
        const sig = tab + '|' + summary + '|' + rows.map(r => r.key + r.tag).join(',');
        if (!force && sig === this._tacIntelSig) return;
        this._tacIntelSig = sig;
        document.querySelectorAll('#tac-intel-tabs .tac-tab').forEach(b => b.classList.toggle('selected', b.dataset.intel === tab));
        if (sum) sum.textContent = summary;
        box.innerHTML = '';
        if (!rows.length) {
            box.innerHTML = `<div class="tac-empty">${tab === 'sectors' ? 'NO SECTORS' : (tab === 'survivors' ? 'NO SURVIVOR INTEL YET — SIGNALS, OUTPOSTS AND SHELTERS APPEAR HERE ONCE DETECTED' : 'NO MERCENARY TERRITORY DISCOVERED')}</div>`;
            return;
        }
        let group = null;
        for (const r of rows) {
            if (r.group && r.group !== group) {
                group = r.group;
                const h = document.createElement('div'); h.className = 'ti-sub'; h.textContent = group; box.appendChild(h);
            }
            const row = document.createElement('div');
            row.className = 'ti-row ' + r.cls;
            row.title = r.title + ' — click to show it on this map';
            row.innerHTML = `<span class="ti-dot"></span><span class="ti-main"></span><span class="ti-tag"></span>`;
            row.querySelector('.ti-main').textContent = r.main;
            row.querySelector('.ti-tag').textContent = r.tag;
            row.addEventListener('click', () => this.tacIntelLocate(r.x, r.y));
            const go = document.createElement('button');
            go.className = 'ti-go'; go.textContent = 'VIEW'; go.title = 'Close the Tactical Map and move the battlefield camera there';
            go.addEventListener('click', (ev) => { ev.stopPropagation(); this.tacIntelGoTo(r.x, r.y); });
            row.appendChild(go);
            box.appendChild(row);
        }
    }
});
