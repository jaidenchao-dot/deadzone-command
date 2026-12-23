'use strict';
// V15 (owner checklist "Bug Fixes/changes/small additions" — "THIS IS NOW V15 UPDATE"): SQUAD GROUPS
// ---------------------------------------------------------------------------------------------------------------
// • Unlimited squads. `controlGroups` = { [n]: [unit ids] } for n = 1, 2, 3 … (saved with the game as before). Keys
//   1–9 select a squad, Ctrl+1–9 assign one (input.js); squads 10 and above have no hotkey (the owner: "the player only
//   has the keys 1-9") and are reached from the list.
// • The dock shows one SQUADS ▾ button; the list of squads is a dropdown (`#group-menu`, scrolls when long) with
//   + ADD GROUP at the bottom (= the selected units become the lowest free squad: 1–9 first, then 10, 11 …).
// • Each squad remembers the formation it last used (`groupForms` = { [n]: formation key }, saved): assigning a squad
//   stores the current formation, picking LINE / WEDGE / BOX / a custom formation with exactly that squad selected
//   changes it, and `formationKeyFor` (army-command.js) lays the squad out in it — so selecting a squad always brings
//   back the formation the player last used for it. Armies keep their own formation (army.formKey) as before.
const SQUAD_GROUPS = { keyed: 9 };

defineGameMethods({
    // ------------------------------------------------------------------ data -------------------------------------
    // the squad's members that are in the world right now (what selecting the squad selects)
    groupLiveIds(slot) {
        const ids = this.controlGroups && this.controlGroups[slot];
        if (!Array.isArray(ids) || !ids.length) return [];
        return ids.filter(id => !!this.getEntityById(id));
    },
    // owner request (V15 — "when troops that are in a group get in a building or vehicle, they become ungrouped after
    // exiting"): a member riding in a vehicle / train, parked at an Airbase, training or resting inside a building is
    // NOT dropped from his squad any more — only members that no longer exist are. (armyLive = every player unit /
    // vehicle anywhere, cached for the frame.)
    groupMemberMap() {
        const key = (this.frameStamp || 0) + ':' + this.entities.length;
        if (!this._grpLive || this._grpLive.key !== key) this._grpLive = { key, m: this.armyLive() };
        return this._grpLive.m;
    },
    groupKeepIds(slot) {
        const ids = this.controlGroups && this.controlGroups[slot];
        if (!Array.isArray(ids) || !ids.length) return [];
        const L = this.groupMemberMap();
        return ids.filter(id => L.has(id) || !!this.getEntityById(id));
    },
    // every squad with members, ascending (prunes dead members and empty squads above the keyed slots; members aboard a
    // vehicle / inside a building stay in the squad — V15 fix)
    groupSlots() {
        if (!this.controlGroups || typeof this.controlGroups !== 'object') this.controlGroups = {};
        const out = [];
        for (const k of Object.keys(this.controlGroups)) {
            const n = Math.floor(+k);
            if (!(n >= 1)) { delete this.controlGroups[k]; continue; }
            const live = this.groupKeepIds(n);
            this.controlGroups[n] = live;
            if (live.length) out.push(n);
            else if (n > SQUAD_GROUPS.keyed && !this.armyOfGroup(n)) { delete this.controlGroups[n]; if (this.groupForms) delete this.groupForms[n]; }
        }
        return out.sort((a, b) => a - b);
    },
    // the lowest squad number with no live members and no army waiting for it
    nextFreeGroupSlot() {
        for (let g = 1; g < 100000; g++) {
            if (this.groupLiveIds(g).length) continue;
            if ((this.armies || []).some(a => a.group === g)) continue;
            return g;
        }
        return null;
    },
    // + ADD GROUP: the selection becomes a new squad (never overwrites a squad that has troops)
    addSquadGroup() {
        const mobile = this.getSelectedMobileForces();
        if (mobile.length === 0) {
            sfx.playRadioAck('alert');
            this.showRadio('SELECT UNITS OR VEHICLES FIRST TO CREATE A SQUAD GROUP.');
            return null;
        }
        const g = this.nextFreeGroupSlot();
        if (!g) return null;
        this.assignControlGroup(g, true);
        return g;
    },
    // the one (non-army) squad whose live members are exactly these units — null otherwise
    groupOfUnits(units) {
        if (!units || !units.length || !this.controlGroups) return null;
        const ids = new Set(units.map(u => u.id));
        for (const k of Object.keys(this.controlGroups)) {
            const list = this.controlGroups[k];
            if (!Array.isArray(list) || list.length < ids.size) continue;
            let n = 0, ok = true;
            for (const id of list) {
                if (ids.has(id)) { n++; continue; }
                if (!!this.getEntityById(id)) { ok = false; break; }   // a live member that is not selected
            }
            if (ok && n === ids.size) {
                const g = Math.floor(+k);
                if (this.armyOfGroup(g)) return null;   // an army's squad: the army's formation rules
                return g;
            }
        }
        return null;
    },
    // the formation a squad last used (null: not a squad / nothing remembered / that custom formation is gone)
    squadFormationKey(units) {
        const g = this.groupOfUnits(units);
        if (!g || !this.groupForms) return null;
        const k = this.groupForms[g];
        if (!k) return null;
        if (isCustomFormKey(k) && !this.customFormDef(k)) { delete this.groupForms[g]; return null; }
        if (isArmyFormKey(k)) { delete this.groupForms[g]; return null; }
        return k;
    },

    // ------------------------------------------------------------------ dock dropdown ---------------------------
    bindSquadGroups() {
        const tg = document.getElementById('btn-squads');
        if (!tg || tg.dataset.bound) return;
        tg.dataset.bound = '1';
        tg.addEventListener('click', (e) => { e.stopPropagation(); this.groupMenuOpen ? this.closeGroupMenu() : this.openGroupMenu(); });
        const add = document.getElementById('btn-create-group');
        if (add) add.addEventListener('click', (e) => { e.stopPropagation(); this.addSquadGroup(); });
        const menu = document.getElementById('group-menu');
        if (menu) menu.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });   // the list scrolls; the map does not zoom
        // a click anywhere else closes the list (the click itself still does what it does)
        window.addEventListener('mousedown', (e) => {
            if (!this.groupMenuOpen) return;
            if (e.target.closest && (e.target.closest('#group-menu') || e.target.closest('#btn-squads'))) return;
            this.closeGroupMenu();
        }, true);
        this.renderControlGroupsBar();
    },
    openGroupMenu() {
        const menu = document.getElementById('group-menu');
        if (!menu || !this.running) return false;
        if (this.formMenuOpen) this.closeFormationMenu();
        this.renderControlGroupsBar();
        menu.style.display = 'flex';
        this.groupMenuOpen = true;
        document.getElementById('btn-squads')?.classList.add('active');
        sfx.playRadioAck('select');
        return true;
    },
    closeGroupMenu() {
        const menu = document.getElementById('group-menu');
        if (menu) menu.style.display = 'none';
        document.getElementById('btn-squads')?.classList.remove('active');
        const was = !!this.groupMenuOpen;
        this.groupMenuOpen = false;
        return was;
    },
    // the dock button: number of squads and the selected squad
    refreshSquadToggle(slots) {
        const tg = document.getElementById('btn-squads');
        if (!tg) return;
        const sel = this.groupOfUnits(this.getSelectedMobileForces());
        const t = tg.querySelector('.px-txt') || tg;
        t.textContent = `SQUADS (${slots.length})${sel ? ` · ${sel <= SQUAD_GROUPS.keyed ? '[' + sel + ']' : '#' + sel}` : ''} ▾`;
        tg.title = `Your squad groups (${slots.length}) — click for the list and + ADD GROUP. Keys 1–9 select squads 1–9, Ctrl+1–9 assign them; squads 10+ are selected from the list.`;
    }
});
