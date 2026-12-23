'use strict';
// owner request (V15 — "Make storages have a variant for supply storage … Rename the ammo car into a supply car." and
// "Make a new building where the player generates supplies … rather than supply trucks automatically converting
// resources from the hq into supply … Supply trucks instead of refilling at hq can now refill from any building that
// stores supplies."): the SUPPLY ECONOMY.
// ---------------------------------------------------------------------------------------------------------------
// Universal supply points (V15, supply.js) are now PRODUCED, STORED and MOVED — nothing converts Scrap / Oil into
// supply on the spot any more (the Command Center's REFILL, the automatic HQ restock, the Station Manager's purchase and
// the ration runner's purchase all used to).
// • SUPPLY HOLDERS = buildings with a supply store (`e.sup`, capacity supplyStoreCap):
//     – the Command Center: a built-in store (SUPPLY_ECON.hqCap; a new game starts with SUPPLY_ECON.hqStart),
//     – SUPPLY STORAGE DEPOTS (`supplydepot`, engineer menu [,]) — the supply variant of the Resource Storage Depot: same
//       2x2 yard, same connection range, it is a node of the ordinary storage NETWORK (it links networks like a resource
//       depot) but holds supply points instead of Scrap / Oil; UPGRADE [U] twice (SUPPLY_DEPOT_UPGRADES),
//     – SUPPLY FACTORIES (`supplyfactory`, engineer menu [.]) — their own output store,
//     – Station Managers (their supply store, as before).
// • The SUPPLY FACTORY produces supply in batches queued like troops (SUPPLY_BATCHES, Instant Production works, Pop 0).
//   owner request (V15 fixes — "make the supply slowly generate so that by the end of the timer, the total generated
//   supply is the amount the player purchased … it will slowly drain the players scrap and oil"): a batch is NOT paid
//   when queued. While it is in production the factory pays its price from its storage network in small slices
//   (every SUPPLY_ECON.payTick s, `item.ps` / `item.pf` = paid so far) and puts the matching share of supply into its
//   outputs at once (`item.made`): at the end of the timer exactly the batch price is paid and exactly its amount made.
//   No Scrap / Oil → production pauses (`_supWhy 'funds'` / 'nostorage'); no room → it pauses (`'full'`). Cancelling
//   keeps the supply already made and refunds nothing (the rest was never paid). Queue entries from older saves were
//   paid when queued (no `grad` flag): they are produced the same way without being charged again, and a cancel refunds
//   the share not yet made. The output goes into the factory's own store; when that is full the factory POURS it into
//   the Supply Storage Depots (and the HQ store) of its network.
// • SUPPLY TRUCKS refill (REFILL [M], and automatically while they stand there) from any supply holder within its reach
//   (the HQ: hqResupplyRange() = 740 px as before; others SUPPLY_ECON.reach) — that holder first, then the other supply
//   holders of its storage network. It is free: the supply was paid for when it was produced.
// • Supply Cars (the renamed ammunition car) load from their Station Manager's store first, then from the supply holders
//   of the manager's network; unloading fills the manager's store, then the network's depots.
// • Barracks Housing (barracks-rest.js) feeds resting troops from the supply holders of its network and from supply
//   cars of trains standing nearby.
// Saved: `sup` on the buildings (plain field), queue entries `isSupply`. Older saves: the Command Center gets the start
// stock once (`supV` marker on the HQ), Station Managers keep theirs.
const SUPPLY_ECON = {
    hqCap: 40000, hqStart: 20000,   // supply points (a standard truck holds 37,500)
    depotCap: 75000,                // a base Supply Storage Depot (two full standard trucks)
    factoryCap: 40000,              // the Supply Factory's own output store
    reach: 320,                     // px — a supply truck this close to a depot / factory / Station Manager refills there (HQ: hqResupplyRange)
    queueMax: 5,
    payTick: 0.25,                  // s between the slices a batch in production pays / produces (owner request, V15 fixes)
    pour: 6000                      // supply points per second a full factory pours into its network's depots
};
const SUPPLY_DEPOT_UPGRADES = [
    { scrap: 260, fuel: 60,  name: 'Extra Racks',       cap: 150000 },
    { scrap: 520, fuel: 140, name: 'Bunkered Magazine', cap: 300000 }
];
// batches: a little cheaper per point than the Command Center's old price (SUPPLY_COST ≈ 0.029 Scrap / 0.013 Oil)
const SUPPLY_BATCHES = {
    sup_s: { key: 'sup_s', name: 'Supply Batch (5,000)',  label: 'SMALL BATCH', amount: 5000,  scrap: 130, fuel: 55,  buildTime: 18,  pop: 0, hotkey: 'F', icon: 'sup_batch_s' },
    sup_m: { key: 'sup_m', name: 'Supply Batch (15,000)', label: 'MEDIUM BATCH', amount: 15000, scrap: 370, fuel: 160, buildTime: 45,  pop: 0, hotkey: 'G', icon: 'sup_batch_m' },
    sup_l: { key: 'sup_l', name: 'Supply Batch (40,000)', label: 'LARGE BATCH', amount: 40000, scrap: 950, fuel: 420, buildTime: 100, pop: 0, hotkey: 'B', icon: 'sup_batch_l' }
};
Object.assign(BUILDING_DEFS, {
    supplydepot: {
        name: 'Supply Storage Depot', hotkey: ',',
        scrap: 160, fuel: 30, size: 2, hp: 900, vision: 240, buildTime: 16,
        desc: 'The supply variant of the Resource Storage Depot: stores 75,000 universal SUPPLY points (ammunition, rations, fuel) instead of Scrap and Oil (UPGRADE [U]: 150,000, then 300,000). It is a storage-network node like any depot (same 13-tile range, links networks). Supply Factories pour their output into it; supply trucks refill next to it (from it first, then from the rest of its network); Barracks Housing feeds resting troops from it.'
    },
    supplyfactory: {
        name: 'Supply Factory', hotkey: '.',
        scrap: 380, fuel: 120, size: 2, hp: 1000, vision: 240, buildTime: 28,
        desc: 'Produces universal SUPPLY (ammunition, rations, fuel) from Scrap & Oil: queue batches of 5,000 / 15,000 / 40,000 points (paid from its storage network when queued, cancel refunds). Output goes into its own 40,000-point store; when that is full it pours into the Supply Storage Depots of its network. Supply trucks refill next to it.'
    }
});

defineGameMethods({
    // ------------------------------------------------------------------ holders ---------------------------------
    isSupplyHolder(e) {
        if (!e || e.category !== 'building' || e.faction !== 'player' || e._removed || e.underConstruction || e.ruined || !(e.hp > 0)) return false;
        return e.type === 'hq' || e.type === 'supplydepot' || e.type === 'supplyfactory' || e.type === 'stationmgr';
    },
    supplyStoreCap(e) {
        if (!e) return 0;
        if (e.type === 'hq') return SUPPLY_ECON.hqCap;
        if (e.type === 'supplyfactory') return SUPPLY_ECON.factoryCap;
        if (e.type === 'supplydepot') { const t = Math.max(0, Math.min(SUPPLY_DEPOT_UPGRADES.length, e.tier || 0)); return t ? SUPPLY_DEPOT_UPGRADES[t - 1].cap : SUPPLY_ECON.depotCap; }
        if (e.type === 'stationmgr') return e.cargoCapacity || RAIL.mgrAmmoCap;
        return 0;
    },
    supplyStoreRoom(e) { return Math.max(0, this.supplyStoreCap(e) - (+e.sup || 0)); },
    supplyReach(e) { return e.type === 'hq' ? this.hqResupplyRange() : SUPPLY_ECON.reach; },

    // every supply holder (cached for the frame)
    supplyHolders() {
        const key = (this.frameStamp || 0) + ':' + this.entities.length;
        if (this._supH && this._supH.key === key) return this._supH.list;
        const list = this.nonZombieEntities().filter(e => this.isSupplyHolder(e));   // Optimization pass: non-infected list (same order)
        for (const e of list) if (typeof e.sup !== 'number') e.sup = 0;
        this._supH = { key, list };
        return list;
    },
    // the storage networks a holder belongs to (a node: its own network; a factory / manager: the networks covering it)
    supplyNetsOf(e) {
        if (this.isStorageNode(e)) { const n = this.netOfNode(e); return n ? [n] : []; }
        return this.resNetsAt(e.x, e.y, this.resPad(e));
    },
    // the supply holders of the networks covering `at` (a building: its footprint), nearest first
    supplyHoldersAt(at, opts = {}) {
        const nets = opts.nets || (at.category === 'building' && this.isStorageNode(at) ? this.supplyNetsOf(at) : this.resNetsAt(at.x, at.y, this.resPad(at)));
        if (!nets.length) return [];
        const out = this.supplyHolders().filter(h => h !== opts.not && (!opts.noMgr || h.type !== 'stationmgr') && this.supplyNetsOf(h).some(n => nets.includes(n)));
        return out.sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y) || a.id - b.id);
    },
    supplyAvailIn(list) { let n = 0; for (const h of list) n += this.supplyAvail(h); return n; },
    // take up to q points from the holders in order -> taken
    supplyTakeFrom(list, q) {
        let got = 0;
        for (const h of list) {
            if (got >= q - 1e-9) break;
            const t = Math.min(q - got, this.supplyAvail(h));
            if (t > 0) { h.sup -= t; got += t; }
        }
        return got;
    },
    // put up to q points into the holders in order (capacity respected) -> stored
    supplyPutInto(list, q) {
        let put = 0;
        for (const h of list) {
            if (put >= q - 1e-9) break;
            const t = Math.min(q - put, this.supplyStoreRoom(h));
            if (t > 0) { h.sup = (+h.sup || 0) + t; put += t; }
        }
        return put;
    },

    // where a supply truck can refill right now: holders within their reach first (nearest), then the other holders of
    // their networks. [] = nowhere.
    supplySourcesFor(sv) {
        const near = this.supplyHolders().filter(h => Math.hypot(h.x - sv.x, h.y - sv.y) <= this.supplyReach(h) + (sv.radius || 0))
            .sort((a, b) => Math.hypot(a.x - sv.x, a.y - sv.y) - Math.hypot(b.x - sv.x, b.y - sv.y) || a.id - b.id);
        if (!near.length) return [];
        const out = near.slice();
        for (const h of near) for (const o of this.supplyHoldersAt(h, { nets: this.supplyNetsOf(h) })) if (!out.includes(o)) out.push(o);
        return out;
    },

    // ------------------------------------------------------------------ Supply Factory --------------------------
    queueSupplyBatch(bld, key) {
        const B = SUPPLY_BATCHES[key];
        if (!B || !bld || bld._removed || bld.type !== 'supplyfactory' || bld.underConstruction || bld.ruined) return false;
        if (!bld.queue) bld.queue = [];
        if (bld.queue.length >= SUPPLY_ECON.queueMax) { sfx.playRadioAck('alert'); this.showRadio(`🏭 SUPPLY FACTORY QUEUE FULL (${SUPPLY_ECON.queueMax}).`); return false; }
        // owner request (V15 fixes): nothing is paid now — the batch draws its Scrap / Oil while it is made. Only a factory
        // outside every storage network is refused (it could never pay).
        if (!this.infiniteResources && !this.resConnected(bld)) {
            sfx.playRadioAck('alert');
            this.showRadio(this.payBlockText('nostorage', 'THE SUPPLY FACTORY') + '.');
            return false;
        }
        bld.queue.push({ unitType: key, isSupply: true, isVehicle: false, isBattalion: false, progress: 0, totalTime: B.buildTime, grad: true, ps: 0, pf: 0, made: 0 });
        return true;
    },
    supplyBatchAcross(blds, key) {
        const list = blds.filter(b => b.type === 'supplyfactory' && !b.underConstruction && !b.ruined).sort((a, b) => a.queue.length - b.queue.length);
        if (!list.length) return false;
        const ok = this.queueSupplyBatch(list[0], key);
        if (ok) {
            const B = SUPPLY_BATCHES[key];
            sfx.playRadioAck('confirm');
            this.showRadio(`🏭 SUPPLY FACTORY: ${B.label} QUEUED — ${this.fmtSupply(B.amount)} SUPPLY OVER ${B.buildTime}s, DRAWING ${B.scrap} SCRAP & ${B.fuel} OIL AS IT WORKS.`);
            this.updateSelectionUI();
        }
        return ok;
    },
    // where a factory's output can go: its own store, then the depots (and the HQ) of its network
    supplyOutputs(bld) {
        return [bld].concat(this.supplyHoldersAt(bld, { nets: this.supplyNetsOf(bld), not: bld, noMgr: true }).filter(h => h.type !== 'supplyfactory'));
    },
    supplyOutputRoom(bld) { let n = 0; for (const h of this.supplyOutputs(bld)) n += this.supplyStoreRoom(h); return n; },

    // per frame from updateBuilding
    updateSupplyFactory(bld, dt) {
        if (typeof bld.sup !== 'number') bld.sup = 0;
        // a full factory pours into the depots of its network
        if (this.supplyStoreRoom(bld) < 1) {
            const outs = this.supplyOutputs(bld).slice(1);
            const q = Math.min(bld.sup, SUPPLY_ECON.pour * dt);
            const put = q > 0 ? this.supplyPutInto(outs, q) : 0;
            if (put > 0) bld.sup -= put;
            bld._supPour = put > 0;
        } else bld._supPour = false;
        const instant = this.cheatOn('instantProduction');
        if (!bld.queue || !bld.queue.length) { bld._supWhy = ''; bld._supT = 0; return; }
        // owner request (V15 fixes): the batch in production pays and produces in slices (every payTick s)
        bld._supT = (bld._supT || 0) + dt;
        if (!instant && bld._supT < SUPPLY_ECON.payTick) return;
        let T = instant ? Infinity : bld._supT;
        bld._supT = 0;
        bld._supWhy = '';
        while (bld.queue.length && T > 1e-9) {
            const item = bld.queue[0], B = SUPPLY_BATCHES[item.unitType];
            if (!B) { bld.queue.shift(); continue; }
            const total = Math.max(1e-6, item.totalTime || B.buildTime);
            const rate = B.amount / total;                       // supply per second of production
            if (typeof item.made !== 'number') item.made = B.amount * Math.min(1, (item.progress || 0) / total);   // older save: what its progress stands for
            let step = Math.min(total - item.progress, T);
            const room = this.supplyOutputRoom(bld);
            if (room < 1 && step > 1e-9) { bld._supWhy = 'full'; break; }
            step = Math.min(step, room / rate);
            if (item.grad && !this.infiniteResources) {
                let s = B.scrap * step / total, f = B.fuel * step / total;
                const a = this.resAvailAt(bld);
                const k = Math.min(1, s > 0 ? a.scrap / s : 1, f > 0 ? a.fuel / f : 1);
                if (k < 1) { step *= k * 0.999; s = B.scrap * step / total; f = B.fuel * step / total; }
                if (step < 1e-4 || !this.spendAt(bld, s, f)) { bld._supWhy = this.resConnected(bld) ? 'funds' : 'nostorage'; break; }
                item.ps = (item.ps || 0) + s; item.pf = (item.pf || 0) + f;
                if (k < 1) bld._supWhy = 'funds';
            }
            const amt = Math.min(B.amount - item.made, rate * step);
            if (amt > 0) item.made += this.supplyPutInto(this.supplyOutputs(bld), amt);
            item.progress += step;
            T -= step;
            if (item.progress >= total - 1e-6) {
                bld.queue.shift();
                this.finishSupplyBatch(bld, item);
                continue;
            }
            if (bld._supWhy) break;
        }
        if (this.selectedIds.has(bld.id) && bld._supWhy !== bld._supWhyShown) { bld._supWhyShown = bld._supWhy; this.updateSelectionUI(); }
    },
    // a finished batch (owner request, V15 fixes: its supply was put out while it was made — only a rounding remainder
    // is left; announced here)
    finishSupplyBatch(bld, item) {
        const B = SUPPLY_BATCHES[item.unitType];
        if (!B) return 0;
        const rem = Math.max(0, B.amount - (typeof item.made === 'number' ? item.made : 0));
        if (rem > 1e-6) item.made = (item.made || 0) + this.supplyPutInto(this.supplyOutputs(bld), rem);
        const put = Math.min(B.amount, item.made || 0);
        this.statProduced && this.statProduced('supply');
        sfx.playRadioAck('build');
        this.spawnImpactParticles(bld.x, bld.y, '#f2cc60', 8);
        const lost = B.amount - put;
        if (this.elapsedTime - (bld._supMsgAt || -99) > 3) {
            bld._supMsgAt = this.elapsedTime;
            this.showRadio(`🏭 SUPPLY FACTORY: +${this.fmtSupply(put)} SUPPLY PRODUCED (STORE ${this.fmtSupply(bld.sup)}/${this.fmtSupply(this.supplyStoreCap(bld))})${lost > 0.5 ? ` — ${this.fmtSupply(lost)} DID NOT FIT ANYWHERE` : ''}.`);
        }
        if (this.selectedIds.has(bld.id)) this.updateSelectionUI();
        return put;
    },

    // ------------------------------------------------------------------ loss --------------------------------------
    // a supply depot / factory destroyed: its supply is lost; dismantled: moved into its network's other holders first
    onSupplyHolderLost(ent, how) {
        const q = +ent.sup || 0;
        if (q <= 0) return;
        ent.sup = 0;
        if (how === 'dismantle') {
            const put = this.supplyPutInto(this.supplyHoldersAt(ent, { nets: this.supplyNetsOf(ent), not: ent, noMgr: true }).filter(h => h.type !== 'supplyfactory'), q);
            this.showRadio(`📦 ${this.fmtSupply(put)} SUPPLY MOVED INTO THE NETWORK${q - put > 0.5 ? ` — ${this.fmtSupply(q - put)} HAD NO ROOM AND WAS LOST` : ''}.`);
        } else this.showRadio(`💥 ${ent.name.toUpperCase()} DESTROYED — ${this.fmtSupply(q)} SUPPLY LOST.`);
    },

    // ------------------------------------------------------------------ old saves ---------------------------------
    // the Command Center of a save from before the supply economy gets the start stock once
    migrateSupplyEconomy(e) {
        if (e && e.category === 'building' && e.type === 'hq' && e.faction === 'player' && !e.supV) {
            e.supV = 1;
            if (!(e.sup > 0)) e.sup = SUPPLY_ECON.hqStart;
        }
    },

    // ------------------------------------------------------------------ interface ---------------------------------
    supplyFactorySlots(blds, place) {
        const live = blds.filter(b => b.type === 'supplyfactory' && !b.underConstruction && !b.ruined);
        if (!live.length) return;
        Object.values(SUPPLY_BATCHES).forEach((B, i) => {
            place(4 + i, {
                icon: B.icon, cat: 'build', label: B.label, hotkey: B.hotkey,
                title: `Produce ${B.name}`,
                cost: `${B.scrap} Scrap, ${B.fuel} Oil over ${B.buildTime}s · +${this.fmtSupply(B.amount)} supply`,
                desc: `Queues one batch of ${this.fmtSupply(B.amount)} universal supply points (ammunition, rations, fuel). Nothing is paid up front: while the batch is made the factory draws its Scrap & Oil from its storage network bit by bit and the supply comes out at the same pace (paused while the network is short). Cancelling keeps what was already made. The supply goes into the factory's store (${this.fmtSupply(SUPPLY_ECON.factoryCap)}), then into the Supply Storage Depots of its network; production waits while there is no room anywhere. Up to ${SUPPLY_ECON.queueMax} batches.`,
                disabled: (!this.infiniteResources && !live.some(b => this.resConnected(b))) || live.every(b => (b.queue || []).length >= SUPPLY_ECON.queueMax),
                action: () => this.supplyBatchAcross(live, B.key)
            });
        });
    },

    supplyStoreStatusParts(ent) {
        if (!ent || ent.category !== 'building' || ent.faction !== 'player' || ent.underConstruction) return [];
        if (!['hq', 'supplydepot', 'supplyfactory'].includes(ent.type)) return [];
        const P = [], cap = this.supplyStoreCap(ent), n = Math.floor(+ent.sup || 0);
        const tierTxt = ent.type === 'supplydepot' ? this.tierChip(ent.tier || 0, SUPPLY_DEPOT_UPGRADES.length) : '';
        P.push(`<span style="color:#f2cc60">📦 SUPPLY ${this.fmtSupply(n)}/${this.fmtSupply(cap)}</span>${tierTxt}`);
        const nets = this.supplyNetsOf(ent);
        if (nets.length) {
            const hs = this.supplyHoldersAt(ent, { nets });
            let tot = 0, totCap = 0;
            for (const h of hs) { tot += +h.sup || 0; totCap += this.supplyStoreCap(h); }
            P.push(`<span class="xd" style="color:#7ee787">🔗 NETWORK SUPPLY: ${this.fmtSupply(tot)}/${this.fmtSupply(totCap)} IN ${hs.length} STORE${hs.length === 1 ? '' : 'S'} · TRUCKS REFILL WITHIN ${Math.round(this.supplyReach(ent) / TILE_SIZE)} TILES</span>`);
        } else if (ent.type !== 'hq') P.push('<span class="xd" style="color:#ffa657">⚠ OUTSIDE EVERY STORAGE NETWORK — ONLY TRUCKS RIGHT HERE CAN USE IT</span>');
        if (ent.type === 'supplyfactory') {
            if (ent._supWhy === 'full') P.push('<span style="color:#ffa657">⚠ SUPPLY STORAGE FULL — PRODUCTION WAITING (BUILD A SUPPLY STORAGE DEPOT NEARBY)</span>');
            else if (ent._supWhy === 'funds') P.push('<span style="color:#ff7b72">⚠ NOT ENOUGH SCRAP / OIL IN THE NETWORK — PRODUCTION SLOWED OR PAUSED</span>');
            else if (ent._supWhy === 'nostorage') P.push('<span style="color:#ff7b72">⚠ NO STORAGE CONNECTION — PRODUCTION PAUSED</span>');
            else if (ent._supPour) P.push('<span class="xd" style="color:#7ee787">⇢ FULL — POURING INTO THE NETWORK\'S SUPPLY DEPOTS</span>');
            const q = ent.queue || [];
            if (q.length) P.push(`<span class="cmp" style="color:#c9d1d9">🏭 ${q.length} BATCH${q.length > 1 ? 'ES' : ''} QUEUED</span>`);
            const h = q[0], HB = h && SUPPLY_BATCHES[h.unitType];
            if (HB) P.push(`<span class="xd" style="color:#c9d1d9">🏭 IN PRODUCTION: ${HB.label} — ${this.fmtSupply(Math.floor(h.made || 0))}/${this.fmtSupply(HB.amount)} MADE${h.grad ? ` · PAID ${Math.floor(h.ps || 0)}/${HB.scrap} SCRAP, ${Math.floor(h.pf || 0)}/${HB.fuel} OIL` : ' · PREPAID'}</span>`);
        }
        if (ent.type === 'supplydepot' && (ent.tier || 0) < SUPPLY_DEPOT_UPGRADES.length) {
            const up = SUPPLY_DEPOT_UPGRADES[ent.tier || 0];
            P.push(`<span class="xd" style="color:#8b949e">UPGRADE [U]: ${up.name.toUpperCase()} (${this.fmtSupply(up.cap)})</span>`);
        }
        return P;
    },
    supplyDepotSpriteKey(b) { const t = b.tier || 0; return t >= 2 ? 'bld_supplydepot_t2' : (t === 1 ? 'bld_supplydepot_t1' : 'bld_supplydepot'); }
});
