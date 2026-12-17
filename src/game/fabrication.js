'use strict';
// FABRICATION UPDATE (no version change — still V14): counter-radiation units, the Center of Fabrication, Rad
// Protection Equipment and Airbase installation of HQ-stored items on aircraft.
// ---------------------------------------------------------------------------------------------------------------
// • HAZMAT SQUAD (BATTALION_DEFS.hazmat_squad, Battalion HQ [Z]): 2 engineers, 2 shotgunners, 6 riflemen, 2 heavy
//   M249 gunners, 2 snipers. They are the ORDINARY unit types (every rule keyed on `type` — engineers building, snipers
//   needing the Armory … — keeps working) with `ent.hazmat = true`: an orange suit (`unit_hz_<type>` art, sprites-hd.js)
//   and complete radiation immunity. Plain saved field, no migration.
// • RADIATION IMMUNITY: `radImmune(e)` — read by `radiationVictim` (bomber-effects.js), the ONE check used by the
//   atomic radiation zones AND the New Jersey Sector's environmental radiation. Immune: hazmat troops, and vehicles /
//   aircraft with Rad Protection Equipment INSTALLED. Blasts, bullets and claws are unchanged.
// • CENTER OF FABRICATION (BUILDING_DEFS.fabrication, engineer menu [K]): crafts special items. A craft order is an
//   ordinary production-queue entry with `isCraft` (`queueDefOf` in construction-economy.js): paid when queued from the
//   workshop's storage network, 5 per building, cancel = exact refund, Instant Production honoured, Pop 0. A finished
//   item becomes a special-item record with state 'fab' (`rec.fabId` = the workshop) — its storage is derived from the
//   records (`storedItemIds`), so it can never be listed twice. DEPLOY ITEM [K] works exactly like the HQ's
//   (`startItemDeploy(id, src)` / `deployItemFromHq`, same radius around the workshop). A destroyed / dismantled
//   workshop leaves its items on the ground (`updateSpecialItems`). Recipes = FAB_RECIPES (a new one = one entry).
// • RAD PROTECTION EQUIPMENT (SPECIAL_ITEM_DEFS.radprotect): crafted only after the Technology-Tree research
//   'radprotect'; soldiers carry it (size 1) like a Radio; a COMBAT MECHANIC installs it (INSTALL RAD KIT [B]) on an
//   ARMORED vehicle (RAD_ARMORED_TYPES) or an aircraft — never infantry, soft trucks or civilian cars; one per vehicle.
// • AIRBASE → INSTALL ITEM [E]: any installable item in HQ storage can be installed on an aircraft stored at / landed
//   on that Airbase (`airbaseServiceList`). The record moves HQ → aircraft in one step (never duplicated).
const RAD_ARMORED_TYPES = new Set(['humvee', 'mrap', 'stryker', 'bradley', 'abrams', 'flameapc', 'rockettruck', 'trackedsupply']);

SPECIAL_ITEM_DEFS.radprotect = {
    name: 'Rad Protection Equipment', category: 'Vehicle Equipment', icon: '☢', size: 1, equippable: false, unique: true,
    desc: 'Sealed NBC filtration, lead-lined crew liners and an over-pressure system. It does nothing in a backpack: a COMBAT MECHANIC ' +
          'carrying it INSTALLs it on an ARMORED vehicle (Humvee, MRAP, Stryker, Bradley, Abrams, Flame APC, Rocket Truck, Tracked Supply ' +
          'Carrier) or an aircraft, which then takes NO radiation damage (atomic radiation zones and the New Jersey Sector). An Airbase can ' +
          'also install one from HQ storage on an aircraft parked there (INSTALL ITEM [E]). One per vehicle; installed equipment is always on. ' +
          'Crafted at the Center of Fabrication.',
    compatible(game, ent) { return !!ent && ent.faction === 'player' && !ent.isAir && ent.category === 'unit'; },
    incompatibleReason(game, ent) {
        if (ent && ent.category === 'vehicle') return 'A COMBAT MECHANIC MUST INSTALL RAD PROTECTION ON A VEHICLE (MECHANIC CARRYING IT: INSTALL RAD KIT [B])';
        return 'THIS UNIT CANNOT CARRY RAD PROTECTION EQUIPMENT';
    },
    installer: 'mechanic',
    installable(game, veh) { return game.radProtectFits(veh); },
    installReason(game, veh) { return veh && veh.category === 'vehicle' ? `${veh.name.toUpperCase()} IS NOT ARMORED — RAD PROTECTION FITS ONLY ARMORED VEHICLES AND AIRCRAFT` : 'RAD PROTECTION FITS ONLY ARMORED VEHICLES AND AIRCRAFT'; },
    installTargets: 'ARMORED VEHICLE OR AIRCRAFT',
    installLabel: 'INSTALL RAD KIT', installIcon: 'rad_protect',
    installDesc: 'The mechanic walks to the chosen ARMORED vehicle or aircraft and installs the Rad Protection Equipment it carries: from then on the vehicle takes no radiation damage. Always on; one per vehicle. Shift-click queues it.',
    installedMsg() { return 'COMPLETELY IMMUNE TO RADIATION'; }
};

// Fabrication recipes: one entry per craftable item (`item` = SPECIAL_ITEM_DEFS key; `research` = UPGRADE_DEFS key that
// unlocks it, or null). Same fields the production queue reads (name, shortLabel, scrap, fuel, pop, buildTime).
const FAB_RECIPES = {
    radprotect: {
        item: 'radprotect', name: 'Rad Protection Equipment', shortLabel: 'RAD PROTECT', label: 'RAD PROTECTION',
        hotkey: 'R', icon: 'rad_protect', scrap: 450, fuel: 320, pop: 0, buildTime: 30, research: 'radprotect',
        desc: 'Crafts one RAD PROTECTION EQUIPMENT kit (into this workshop\'s storage — DEPLOY ITEM [K] puts it on the ground). A Combat Mechanic installs it on an armored vehicle or aircraft (or an Airbase installs it from HQ storage on an aircraft): complete radiation immunity.'
    }
};
const FAB_RULES = { queueMax: 5 };

defineGameMethods({
    // ------------------------------------------------------------------ hazmat & immunity -----------------------
    makeHazmat(u) {
        if (!u) return u;
        u.hazmat = true;
        const def = UNIT_DEFS[u.type];
        u.name = 'Hazmat ' + (def ? def.name : u.name);
        return u;
    },

    radProtectFits(veh) {
        return !!veh && veh.faction === 'player' && veh.category === 'vehicle' && (!!veh.isAir || RAD_ARMORED_TYPES.has(veh.type));
    },

    hasRadProtection(e) {
        if (!e || !e.itemIds || !e.itemIds.length) return false;
        for (const id of e.itemIds) { const r = this.getItem(id); if (r && r.type === 'radprotect' && r.installed) return true; }
        return false;
    },

    radImmune(e) {
        if (!e) return false;
        if (e.category === 'unit' && e.hazmat) return true;
        return e.category === 'vehicle' && this.hasRadProtection(e);
    },

    radProtectStatusParts(ent) {
        if (!ent || ent.faction !== 'player') return [];
        if (ent.category === 'unit' && ent.hazmat) return ['<span class="cmp" style="color:#ffa657">☢ HAZMAT</span>', '<span class="xd" style="color:#ffa657">☢ HAZMAT SUIT — COMPLETELY IMMUNE TO RADIATION (BLASTS, BULLETS AND CLAWS STILL HURT)</span>'];
        if (ent.category === 'vehicle' && this.hasRadProtection(ent)) return ['<span class="cmp" style="color:#ffa657">☢ RAD-PROOF</span>', '<span class="xd" style="color:#ffa657">☢ RAD PROTECTION EQUIPMENT INSTALLED — COMPLETELY IMMUNE TO RADIATION</span>'];
        return [];
    },

    // ------------------------------------------------------------------ Center of Fabrication -------------------
    fabRecipeLocked(key) {
        const R = FAB_RECIPES[key];
        if (!R) return true;
        return !!R.research && !(this.upgrades && this.upgrades[R.research]);
    },

    // one craft order on the workshop (paid now from its storage network; refunded exactly by a queue cancel)
    queueFabrication(bld, key) {
        const R = FAB_RECIPES[key];
        if (!R || !bld || bld._removed || bld.type !== 'fabrication' || bld.underConstruction || bld.ruined) return false;
        if (this.fabRecipeLocked(key)) {
            sfx.playRadioAck('alert');
            this.showRadio(`🔒 ${R.name.toUpperCase()} IS LOCKED — RESEARCH ${UPGRADE_DEFS[R.research].name.toUpperCase()} (ARMORY → TECHNOLOGY TREE [T]).`);
            return false;
        }
        if (!bld.queue) bld.queue = [];
        if (bld.queue.length >= FAB_RULES.queueMax) { sfx.playRadioAck('alert'); this.showRadio(`🛠 FABRICATION QUEUE FULL (${FAB_RULES.queueMax}).`); return false; }
        if (!this.canAffordAt(bld, R.scrap, R.fuel)) {
            sfx.playRadioAck('alert');
            this.showRadio(this.payBlockAt(bld, R.scrap, R.fuel) === 'nostorage' ? this.payBlockText('nostorage', bld.name.toUpperCase()) : 'INSUFFICIENT SCRAP OR OIL IN THE CONNECTED STORAGE NETWORK.');
            return false;
        }
        if (!this.spendAt(bld, R.scrap, R.fuel)) return false;
        bld.queue.push({ unitType: key, isCraft: true, isVehicle: false, isBattalion: false, progress: 0, totalTime: R.buildTime });
        if (this.cheatOn('instantProduction')) this.flushProductionQueue(bld);
        return true;
    },

    // button: one order on the selected workshop with the shortest queue
    craftAcrossFabs(blds, key) {
        const list = blds.filter(b => b.type === 'fabrication' && !b.underConstruction && !b.ruined).sort((a, b) => a.queue.length - b.queue.length);
        if (!list.length) return false;
        const ok = this.queueFabrication(list[0], key);
        if (ok) {
            sfx.playRadioAck('confirm');
            const R = FAB_RECIPES[key];
            if (list[0].queue.length) this.showRadio(`🛠 FABRICATING ${R.name.toUpperCase()} (${R.buildTime}s) — −${R.scrap} SCRAP, −${R.fuel} OIL.`);
            this.recalcPopulation();
            this.updateSelectionUI();
        }
        return ok;
    },

    // a craft order is finished (spawnQueuedItem): the item record goes into the workshop's storage
    finishFabrication(bld, item) {
        const R = FAB_RECIPES[item.unitType];
        if (!R) return null;
        const rec = this.createSpecialItem(R.item);
        if (!rec) return null;
        rec.state = 'fab'; rec.fabId = bld.id; rec.x = bld.x; rec.y = bld.y;
        sfx.playRadioAck('build');
        this.spawnImpactParticles(bld.x, bld.y, '#ffa657', 10);
        this.showRadio(`🛠 ${R.name.toUpperCase()} READY AT THE CENTER OF FABRICATION (${this.storedItemIds(bld).length} IN ITS STORAGE) — DEPLOY ITEM [K] PUTS IT ON THE GROUND.`);
        this.markItemsChanged();
        return rec;
    },

    fabCardHtml(ent) {
        const n = this.storedItemIds(ent).length;
        const recipes = Object.keys(FAB_RECIPES).map(k => `${FAB_RECIPES[k].name.toUpperCase()}${this.fabRecipeLocked(k) ? ' (LOCKED — RESEARCH NEEDED)' : ''}`).join(' · ');
        return `<span style="color:#ffa657">🛠 STORAGE: ${n} ITEM${n === 1 ? '' : 'S'}</span>` +
               `<span class="xd" style="color:#ffa657">🛠 RECIPES: ${recipes} · CRAFTED ITEMS WAIT HERE UNTIL DEPLOYED [K]</span>`;
    },

    fabCommandSlots(blds, place) {
        const live = blds.filter(b => b.type === 'fabrication' && !b.underConstruction && !b.ruined);
        if (!live.length) return;
        Object.entries(FAB_RECIPES).forEach(([key, R], i) => {
            const locked = this.fabRecipeLocked(key);
            const full = live.every(b => (b.queue || []).length >= FAB_RULES.queueMax);
            place(i, {
                icon: R.icon, cat: 'upgrade', label: R.label || R.shortLabel, hotkey: R.hotkey,
                title: `Craft ${R.name}` + (locked ? ' [LOCKED]' : ''),
                cost: `${R.scrap} Scrap, ${R.fuel} Oil · ${R.buildTime}s` + (full ? ' · QUEUE FULL' : '') + ' · paid from this building\'s storage network',
                desc: (locked ? `LOCKED — research ${UPGRADE_DEFS[R.research].name} (Armory → Technology Tree [T]). ` : '') + R.desc,
                disabled: locked || full || !this.canAffordAny(live, R.scrap, R.fuel),
                action: () => this.craftAcrossFabs(live, key)
            });
        });
        const stored = live.reduce((a, b) => a + this.storedItemIds(b).length, 0);
        place(5, {
            icon: 'deploy_item', label: stored ? `DEPLOY ITEM (${stored})` : 'NO ITEMS', hotkey: 'K',
            title: 'Deploy a crafted item from this workshop',
            cost: stored ? `${stored} item(s) in storage · within ${Math.round(ITEM_RULES.hqDeployRadius / TILE_SIZE)} tiles of the workshop` : 'Storage is empty — craft something first',
            desc: 'Puts the selected crafted item (see FABRICATION STORAGE in the panel; the first one if none is selected) on the ground near the Center of Fabrication so a soldier can pick it up. Right-click cancels.',
            active: this.targetingMode === 'deployitem',
            disabled: stored === 0,
            action: () => { const b = live.find(x => this.storedItemIds(x).includes(this._selItemId)) || live.find(x => this.storedItemIds(x).length); if (b) this.startItemDeploy(this._selItemId, b); }
        });
    },

    // ------------------------------------------------------------------ Airbase: install HQ items on aircraft ----
    // -> { ok, why }: may `rec` (in HQ storage) be installed on aircraft `a` at an Airbase?
    canAirbaseInstall(rec, a) {
        const def = this.itemDef(rec);
        if (!def || !def.installable) return { ok: false, why: 'THAT ITEM CANNOT BE INSTALLED' };
        if (rec.state !== 'hq') return { ok: false, why: 'THE ITEM MUST BE IN HQ STORAGE' };
        if (!a || a.category !== 'vehicle' || !a.isAir || a.faction !== 'player' || !(a.hp > 0)) return { ok: false, why: 'ONLY AIRCRAFT AT THE AIRBASE' };
        if (rec.type === 'radio') return { ok: false, why: 'AIRCRAFT HAVE A BUILT-IN RADIO' };
        if (!def.installable(this, a)) return { ok: false, why: def.installReason ? def.installReason(this, a) : 'NOT COMPATIBLE' };
        if (def.unique && (a.itemIds || []).some(id => { const r = this.getItem(id); return r && r.type === rec.type && r.installed; })) return { ok: false, why: 'ALREADY INSTALLED' };
        if (this.itemLoad(a) + (def.size || 1) > this.itemCapacity(a)) return { ok: false, why: 'NO ROOM FOR MORE EQUIPMENT' };
        return { ok: true, why: '' };
    },

    // the HQ-stored item types that could go on an aircraft at all (one record per type: the first stored)
    airbaseInstallableRecs() {
        const out = new Map();
        for (const id of (this.hqItems || [])) {
            const r = this.getItem(id), d = this.itemDef(r);
            if (!r || r.state !== 'hq' || !d || !d.installable || r.type === 'radio' || out.has(r.type)) continue;
            out.set(r.type, r);
        }
        return [...out.values()];
    },

    airbaseSpotName(ab, a) {
        let i = ab.storedHelis.indexOf(a); if (i >= 0) return `HELIPAD ${i + 1}`;
        i = ab.storedPlanes.indexOf(a); if (i >= 0) return `RUNWAY ${i + 1}`;
        return 'APRON';
    },

    airbaseInstallSlot(ab, place) {
        const recs = this.airbaseInstallableRecs();
        const air = ab.underConstruction ? [] : this.airbaseServiceList(ab);
        const pairs = recs.reduce((n, r) => n + air.filter(a => this.canAirbaseInstall(r, a).ok).length, 0);
        place(23, {
            icon: 'install_air', label: 'INSTALL ITEM', hotkey: 'E',
            title: 'Install a special item from HQ storage on an aircraft at this Airbase',
            cost: `${recs.length ? recs.map(r => this.itemDef(r).name).join(', ') : 'No installable item'} in HQ storage · ${air.length} aircraft here`,
            desc: 'Takes an installable special item (e.g. Rad Protection Equipment) out of the Command Center\'s storage and installs it on an aircraft stored at this Airbase or landed on its apron — no mechanic needed. Installed equipment is always on; the crew can drop it or store it at HQ again later.',
            disabled: !!ab.underConstruction || pairs === 0,
            action: () => this.openAirbaseInstall(ab)
        });
    },

    // step 1 (several item types in HQ storage): choose the item; step 2: choose the aircraft
    openAirbaseInstall(ab, type = null) {
        if (!ab || ab._removed) return false;
        const recs = this.airbaseInstallableRecs();
        const air = this.airbaseServiceList(ab);
        const usable = recs.filter(r => air.some(a => this.canAirbaseInstall(r, a).ok));
        if (!usable.length) { sfx.playRadioAck('alert'); this.showRadio('❌ NOTHING TO INSTALL — PUT AN INSTALLABLE ITEM (E.G. RAD PROTECTION EQUIPMENT) IN HQ STORAGE AND PARK AN AIRCRAFT HERE.'); return false; }
        if (!type && usable.length > 1) {
            this.showConfirmDialog({
                title: 'INSTALL ITEM — CHOOSE THE ITEM',
                lines: ['Items in HQ storage that can be installed on an aircraft at this Airbase:'],
                buttons: usable.map(r => ({ label: this.itemDef(r).name.toUpperCase(), action: () => this.openAirbaseInstall(ab, r.type) }))
                    .concat([{ label: 'CANCEL', cancel: true, action: () => {} }])
            });
            return true;
        }
        const rec = usable.find(r => r.type === (type || usable[0].type));
        if (!rec) return false;
        const def = this.itemDef(rec);
        const lines = [`${def.name.toUpperCase()} — ${(this.hqItems || []).filter(id => { const r = this.getItem(id); return r && r.type === rec.type; }).length} IN HQ STORAGE.`, 'Choose the aircraft:'];
        const buttons = [];
        for (const a of air) {
            const can = this.canAirbaseInstall(rec, a);
            const nm = `${(VEHICLE_DEFS[a.type] && VEHICLE_DEFS[a.type].shortLabel) || a.name.toUpperCase()} (${this.airbaseSpotName(ab, a)})`;
            if (can.ok) buttons.push({ label: nm, action: () => this.airbaseInstallItem(ab, rec.id, a.id) });
            else lines.push(`${nm}: ${can.why}`);
        }
        buttons.push({ label: 'CANCEL', cancel: true, action: () => {} });
        this.showConfirmDialog({ title: `INSTALL ${def.name.toUpperCase()} ON AN AIRCRAFT`, lines, buttons });
        return true;
    },

    // moves the record HQ storage -> the aircraft in one step (validated again: the dialog may be stale)
    airbaseInstallItem(ab, recId, aId) {
        const rec = this.getItem(recId);
        const a = ab && !ab._removed ? this.airbaseServiceList(ab).find(x => x.id === aId) : null;
        const can = a ? this.canAirbaseInstall(rec, a) : { ok: false, why: 'THE AIRCRAFT IS NO LONGER AT THIS AIRBASE' };
        if (!rec || !(this.hqItems || []).includes(rec.id)) { sfx.playRadioAck('alert'); this.showRadio('❌ THAT ITEM IS NO LONGER IN HQ STORAGE.'); return false; }
        if (!can.ok) { sfx.playRadioAck('alert'); this.showRadio(`❌ ${can.why}.`); return false; }
        this.hqItems = this.hqItems.filter(i => i !== rec.id);
        if (!a.itemIds) a.itemIds = [];
        a.itemIds.push(rec.id);
        rec.state = 'carried'; rec.holderId = a.id; rec.entId = null; rec.installed = true; rec.equipped = true; rec.x = ab.x; rec.y = ab.y;
        if (this._selItemId === rec.id) this._selItemId = null;
        const def = this.itemDef(rec);
        sfx.playRadioAck('build');
        this.spawnImpactParticles(ab.x, ab.y, '#58a6ff', 8);
        this.showRadio(`🔧 ${def.name.toUpperCase()} INSTALLED ON ${a.name.toUpperCase()} AT THE AIRBASE — ${def.installedMsg ? def.installedMsg(this, a) : 'ALWAYS ON'}.`);
        this.markItemsChanged();
        this.updateCommandGrid();
        return true;
    }
});
