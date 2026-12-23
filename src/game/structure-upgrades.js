'use strict';
// V11.3: STRUCTURE UPGRADES & HQ LOGISTICS — Medic Tent tiers, Howitzer tiers (twin-barrel mount), Barracks Housing
// capacity tiers and the Command Center's automatic supply-vehicle refill radius.
// ---------------------------------------------------------------------------------------------------------------
// Every upgradable structure keeps its tier in `ent.tier` (walls & gates do too, see fortifications.js); the tables
// MEDIC_TENT_UPGRADES / ARTILLERY_UPGRADES / HOUSING_UPGRADES (config.js) hold one entry per tier. Tiers are bought
// in order, one per click, per structure. Nothing here creates units or changes a structure's footprint / hitbox.
defineGameMethods({
    // ------------------------------------------------------------------ generic ---------------------------------
    upgradeTableFor(type) {
        if (type === 'medictent') return MEDIC_TENT_UPGRADES;
        if (type === 'artillery') return ARTILLERY_UPGRADES;
        if (type === 'housing') return HOUSING_UPGRADES;
        if (type === 'storage') return STORAGE_UPGRADES;   // V13 (resource storage): Resource Storage Depot capacity tiers
        if (type === 'supplydepot') return SUPPLY_DEPOT_UPGRADES;   // owner request (V15): Supply Storage Depot capacity tiers
        if (type === 'wall' || type === 'gate') return this.fortUpgradeTable(type);
        return null;
    },

    // the next tier a finished structure can buy (null at max / not upgradable)
    nextUpgradeFor(b) {
        const table = b ? this.upgradeTableFor(b.type) : null;
        if (!table || b.underConstruction || b._removed || b.faction !== 'player') return null;
        const t = b.tier || 0;
        return t < table.length ? Object.assign({ tier: t + 1 }, table[t]) : null;
    },

    // Buy ONE tier for every selected finished structure of `type` (lowest tiers first) while resources last.
    // `apply(b)` puts the new tier into effect. Returns the number upgraded.
    // V13 (resource storage): each structure pays from the storage network it is connected to; one outside every network
    // (or whose network is short) gets its materials delivered by an engineer and is upgraded on arrival (the tier is
    // applied by RES_UPGRADE_ACTIONS.tier -> structureTierApply, the same effect as `apply`). A structure whose upgrade
    // is already on its way is skipped. Returns the number of structures upgraded now + ordered for delivery.
    buyStructureTier(blds, type, apply, label) {
        const all = (blds || []).filter(b => b && b.type === type && this.nextUpgradeFor(b));
        const list = all.filter(b => !b.matJob).sort((a, b) => (a.tier || 0) - (b.tier || 0));
        if (!list.length) { sfx.playRadioAck('alert'); this.showRadio(all.length ? `${label}: UPGRADE ALREADY ORDERED — AN ENGINEER IS DELIVERING THE MATERIALS.` : `${label}: NO SELECTED STRUCTURE CAN BE UPGRADED FURTHER.`); return 0; }
        let n = 0, d = 0, spentS = 0, spentF = 0, top = null;
        const batch = {};
        for (const b of list) {
            const up = this.nextUpgradeFor(b);
            const r = this.payOrDeliver(b, up.scrap, up.fuel, 'tier', { tier: up.tier }, batch);
            if (!r) break;
            if (r === 'job') { d++; continue; }
            spentS += up.scrap; spentF += up.fuel;
            b.tier = up.tier;
            apply(b);
            top = up;
            this.statAdd('upgrades', 1);
            this.spawnImpactParticles(b.x, b.y, '#f2cc60', 10);
            n++;
        }
        if (!n && !d) { sfx.playRadioAck('alert'); this.showRadio(this.payFailText(batch, `${label} UPGRADE`)); return 0; }
        sfx.playRadioAck(n ? 'build' : 'confirm');
        const del = d ? `🚚 ${d} ${label}${d > 1 ? 'S' : ''} OUTSIDE THE STORAGE NETWORK — ENGINEER DELIVERY REQUIRED, UPGRADED ON ARRIVAL.` : '';
        if (n) this.showRadio(`⬆ ${n} ${label}${n > 1 ? 'S' : ''} UPGRADED — TIER ${top.tier}: ${top.name.toUpperCase()} (${spentS} SCRAP${spentF ? `, ${spentF} FUEL` : ''}).${del ? ' ' + del : ''}`);
        else this.showRadio(del);
        this.updateSelectionUI();
        return n + d;
    },

    // the effect of a newly bought tier, per structure type (shared by direct purchases and delivered upgrades)
    structureTierApply(b) {
        if (b.type === 'medictent') { const s = this.medicTentSpec(b); b.healRate = s.rate; }
        else if (b.type === 'artillery') this.applyArtilleryTier(b);
        else if (b.type === 'housing') { this.recalcPopulation(); this.updateHUDReadouts(); }
        else if (b.type === 'storage') { this.resMarkDirty(); this.resBump(); }
        else if (b.type === 'supplydepot') { this._supH = null; }
    },

    // ------------------------------------------------------------------ Medic Tent ------------------------------
    // beds & healing rate of a tent at its tier (tier 0 = BUILDING_DEFS values)
    medicTentSpec(tent) {
        const def = BUILDING_DEFS.medictent;
        const t = Math.max(0, Math.min(MEDIC_TENT_UPGRADES.length, (tent && tent.tier) || 0));
        const up = t > 0 ? MEDIC_TENT_UPGRADES[t - 1] : null;
        return { tier: t, slots: up ? up.slots : (def.healSlots || 1), rate: up ? up.rate : def.healRate };
    },

    upgradeMedicTents(blds) {
        return this.buyStructureTier(blds, 'medictent', (b) => this.structureTierApply(b), 'MEDIC TENT');
    },

    // ------------------------------------------------------------------ Howitzer --------------------------------
    // combined multipliers of every tier bought so far (+ whether the mount carries two barrels)
    artillerySpec(bld) {
        const t = Math.max(0, Math.min(ARTILLERY_UPGRADES.length, (bld && bld.tier) || 0));
        let damage = 1, reload = 1, dispersion = 1, dual = false;
        for (let i = 0; i < t; i++) { const u = ARTILLERY_UPGRADES[i]; damage *= u.damage; reload *= u.reload; dispersion *= u.dispersion; dual = dual || !!u.dual; }
        return { tier: t, damage, reload, dispersion, dual };
    },

    // Put a battery's tier into effect: damage & per-barrel reload from the definition (so repeated loads never compound);
    // the Armory's +25% rounds apply on top like for every other structure
    applyArtilleryTier(bld) {
        const def = BUILDING_DEFS.artillery, s = this.artillerySpec(bld);
        const dmgMult = this.upgrades && this.upgrades.ballistics ? 1.25 : 1.0;
        bld.damage = Math.round(def.damage * dmgMult * s.damage);
        bld.fireRate = Math.round(def.fireRate * s.reload * 100) / 100;
        if (!s.dual) { bld.barrel = 0; bld.recoilAtB = null; }
        else if (bld.barrel !== 0 && bld.barrel !== 1) bld.barrel = 0;
    },

    upgradeArtillery(blds) {
        return this.buyStructureTier(blds, 'artillery', (b) => this.structureTierApply(b), 'HOWITZER');
    },

    // the point a shell leaves the gun: the end of the (left / right) barrel of a twin mount, or the single barrel
    artilleryMuzzle(bld, barrel = 0) {
        const s = this.artillerySpec(bld);
        const a = bld.angle || 0, L = 30;
        const side = s.dual ? (barrel === 0 ? -5 : 5) : 0;
        return { x: bld.x + Math.cos(a) * L - Math.sin(a) * side, y: bld.y + Math.sin(a) * L + Math.cos(a) * side };
    },

    // ------------------------------------------------------------------ Barracks Housing ------------------------
    // Command Pop a finished housing block provides (base + every tier bought); unfinished blueprints provide nothing
    housingPopBonus(b) {
        if (!b || b.type !== 'housing' || b.underConstruction || b._removed) return 0;
        let pop = BUILDING_DEFS.housing.popBonus || 0;
        const t = Math.max(0, Math.min(HOUSING_UPGRADES.length, b.tier || 0));
        for (let i = 0; i < t; i++) pop += HOUSING_UPGRADES[i].pop;
        return pop;
    },

    upgradeHousing(blds) {
        const n = this.buyStructureTier(blds, 'housing', () => {}, 'BARRACKS HOUSING');
        if (n) { this.recalcPopulation(); this.updateHUDReadouts(); }
        return n;
    },

    // ------------------------------------------------------------------ HQ resupply radius ----------------------
    // four Rifleman weapon ranges, measured from the Command Center (the one number every refill path uses)
    hqResupplyRange() { return UNIT_DEFS.rifleman.range * 4; }
});
