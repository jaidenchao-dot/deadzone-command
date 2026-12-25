'use strict';
// The 12-button command grid for every selection type (hotkeys live here)
defineGameMethods({
    updateCommandGrid() {
        const grid = document.getElementById('command-grid');
        // V11.5: the scroll position survives a rebuild for the same selection (cooldown ticks, toggles) and starts at the
        // top when the selection changes
        const selKey = [...this.selectedIds].sort((a, b) => a - b).join(',');
        const keepScroll = selKey === this._gridSelKey ? grid.scrollTop : 0;
        // V11.6: a rebuild for another selection removes the hovered button without a mouseleave — hide its tooltip
        if (selKey !== this._gridSelKey) { const tt = document.getElementById('cmd-tooltip'); if (tt) tt.style.display = 'none'; }
        this._gridSelKey = selKey;
        grid.querySelectorAll('.cmd-btn').forEach(b => b.remove());   // Update 10.1: keeps the panel's collapse arrow
        // Update 10: the grid grew from 12 to 15 slots (a fifth column) for Auto Pursue, Strict Target & the Watchtower
        const slots = new Array(15).fill(null);
        // V11.3: DYNAMIC LAYOUT — a command goes into its usual slot; if another command already sits there it takes the
        // first free slot instead, and the grid grows beyond 15 (a sixth column, then scrolling rows) when a selection
        // needs more. Buttons therefore never overwrite / overlap each other (e.g. a helicopter carrying an A-10 flare
        // keeps both LAND and A-10 STRIKE).
        const place = (want, slot) => {
            if (!slots[want]) { slots[want] = slot; return want; }
            let i = slots.findIndex(s => !s);
            if (i === -1) { i = slots.length; slots.push(null); }
            slots[i] = slot;
            return i;
        };

        const selected = this.entities.filter(e => this.selectedIds.has(e.id));
        const hasMobile = selected.some(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle'));
        const hasEngineer = selected.some(e => e.faction === 'player' && e.type === 'engineer');
        const loadedVehicles = selected.filter(e => e.faction === 'player' && e.category === 'vehicle' && e.passengers.length > 0);
        const selectedPlayerBlds = selected.filter(e => e.faction === 'player' && e.category === 'building');
        // Update 4: buildings still under construction offer no commands except cancelling (dismantle)
        const allSameBldType = selectedPlayerBlds.length > 0 && selectedPlayerBlds.every(b => b.type === selectedPlayerBlds[0].type && !b.underConstruction);
        const sharedBldType = allSameBldType ? selectedPlayerBlds[0].type : null;
        const singleBld = selectedPlayerBlds.length === 1 ? selectedPlayerBlds[0] : null;
        const hasArmory = this.hasCompletedBuilding('armory');
        const hasBarracks = this.hasCompletedBuilding('barracks');

        if (hasMobile) {
            slots[0] = { icon: 'stop', label: 'STOP', hotkey: 'X', title: 'Stop Order', cost: 'Hotkey: X', desc: 'Halt movement, cancel the current target, clear the command queue and any strict target.', action: () => this.commandStop() };
            slots[1] = { icon: 'hold', label: 'HOLD', hotkey: 'H', title: 'Hold Position', cost: 'Hotkey: H', desc: 'Hold street/block position and fire at enemies in range without chasing. (Shift+H queues a hold after the current orders.)', action: () => this.commandHold() };
        }

        // Update 10: Auto Pursue toggle & Strict Targeting for every armed mobile selection
        // (the towed mortar and the Strike Aircraft never pursue or hold a strict target: they fire on orders / fire missions)
        const armedMobile = selected.filter(e => e.faction === 'player' && (e.category === 'unit' || e.category === 'vehicle') && !e.unarmed && e.type !== 'mortar' && e.type !== 'strikejet');
        if (armedMobile.length > 0) {
            const allOn = armedMobile.every(u => u.autoPursue);
            const mixed = !allOn && armedMobile.some(u => u.autoPursue);
            slots[13] = {
                icon: allOn ? 'pursue_on' : 'pursue_off', label: `PURSUE: ${allOn ? 'ON' : (mixed ? 'MIXED' : 'OFF')}`, hotkey: 'P',
                title: 'Auto Pursue ' + (allOn ? 'ON' : 'OFF'),
                cost: allOn ? 'Units chase enemies they detect' : 'Units stay put, fire only at enemies in range (default)',
                desc: 'OFF (default): units never leave walls, checkpoints or formations on their own — they still shoot anything inside weapon range. ON: the V9 behaviour, units close in on enemies they spot. Toggles the whole selection; each unit remembers its own setting.',
                active: allOn,
                action: () => this.toggleAutoPursue(armedMobile)
            };
            const anyStrict = armedMobile.some(u => u.strictTargetId);
            slots[14] = {
                icon: 'strict', label: anyStrict ? 'STRICT: ON' : 'STRICT TARGET', hotkey: 'V',
                title: anyStrict ? 'Clear Strict Target' : 'Strict Targeting',
                cost: anyStrict ? 'Click to release the strict target' : 'Then click one enemy',
                desc: 'Strict Targeting: the unit fires ONLY at the designated enemy — it never switches to a closer one or to whatever is attacking it, while standing, moving or pursuing. Ends automatically when the target dies. Works with rotating turrets. Shift-click queues the strict attack.',
                active: this.targetingMode === 'strict' || anyStrict,
                action: () => this.commandStrictTarget()
            };
        }

        // Update 10: Food Delivery Personnel operating zone — Update 10.1 fix: mechanics get the same SET ZONE (repair zone)
        const selRunners = selected.filter(e => e.faction === 'player' && e.category === 'unit' && this.hasZoneDuty(e));
        if (selRunners.length > 0 && !hasEngineer) {
            const hasZone = selRunners.some(u => u.zone);
            const onlyMech = selRunners.every(u => u.type === 'mechanic');
            slots[12] = {
                icon: onlyMech ? 'zone_repair' : 'zone_food', label: hasZone ? 'ZONE: SET' : (onlyMech ? 'SET REPAIR ZONE' : 'SET DELIVERY ZONE'), hotkey: 'Z',
                title: onlyMech ? 'Set Repair Zone' : 'Set Delivery Zone',
                cost: hasZone ? 'Drag a new rectangle to move the zone' : 'Click & drag a rectangle on the map',
                desc: onlyMech
                    ? 'Inside the zone the mechanic automatically repairs every damaged friendly vehicle and building (most damaged first) and walks back into the zone when idle. Shift-drag queues the zone change. Right-click while dragging cancels.'
                    : 'Inside the zone the runner collects rations from supply vehicles (or buys them at the Command Center for scrap) and feeds up to 5 hungry troops at a time, automatically. Shift-drag queues the zone change. Right-click while dragging cancels.',
                active: this.targetingMode === 'zone' && !this._zoneAdd,
                action: () => {
                    this.buildPlacementType = null;
                    this.updateRotateButtonUI();
                    this.targetingMode = (this.targetingMode === 'zone' && !this._zoneAdd) ? null : 'zone';
                    this._zoneAdd = false;
                    if (this.targetingMode) this.showRadio(onlyMech ? '🔧 CLICK AND DRAG A RECTANGLE TO SET THE REPAIR ZONE.' : '🍖 CLICK AND DRAG A RECTANGLE TO SET THE DELIVERY ZONE.');
                    this.updateCommandGrid();
                }
            };
            // owner request (V15): build a shaped zone out of several connected rectangles
            if (hasZone) {
                const adding = this.targetingMode === 'zone' && this._zoneAdd;
                const n = Math.max(...selRunners.map(u => u.zone ? this.zoneRects(u.zone).length : 0));
                place(11, {
                    icon: onlyMech ? 'zone_repair' : 'zone_food', label: adding ? 'FINISH ZONE' : 'ADD TO ZONE', hotkey: 'E',
                    title: adding ? 'Finish the zone shape' : 'Add a rectangle to the zone',
                    cost: `${n} rectangle${n === 1 ? '' : 's'} so far · drag as many as you like, then press again (or Q)`,
                    desc: 'Drag more rectangles to give the zone any shape you need. Each new one must overlap the zone or share an edge with it (at least one tile wide); it snaps to the tile grid. The preview is green when it connects and red when it does not. SET ZONE [Z] starts over with a new rectangle.',
                    active: adding,
                    action: () => this.toggleZoneAdd(onlyMech)
                });
            }
        }

        if (loadedVehicles.length > 0) {
            const flyingLoaded = loadedVehicles.some(v => v.canFly && !v.landed);
            slots[2] = {
                icon: flyingLoaded ? 'rappel' : 'unload', label: flyingLoaded ? 'RAPPEL ALL' : 'UNLOAD', hotkey: 'U',
                title: flyingLoaded ? 'Fast-Rope Troops (one at a time)' : 'Disembark All Passengers', cost: 'Hotkey: U',
                desc: flyingLoaded
                    ? 'Airborne helicopters stay in the air and drop troops one at a time by rope. Click a passenger chip to choose who goes next.'
                    : 'Unload all embarked infantry around the vehicle.',
                action: () => loadedVehicles.forEach(v => this.unloadVehiclePassengers(v))
            };
        }

        // Update 5: helicopter LAND / TAKE OFF
        const selHelis = selected.filter(e => e.faction === 'player' && e.canFly && HELI_TYPES.has(e.type));
        if (selHelis.length > 0) {
            const allLanded = selHelis.every(h => h.landed);
            place(8, {
                icon: allLanded ? 'takeoff' : 'land', label: allLanded ? 'TAKE OFF' : 'LAND', hotkey: 'O',
                title: allLanded ? 'Take Off' : 'Land Helicopter',
                cost: allLanded ? 'Lift off (fuel use resumes)' : 'Needs clear open ground below',
                desc: allLanded
                    ? 'Spin up and climb back to flight altitude. (V11.6: a normal right-click move order also takes a landed helicopter off automatically and flies it to the destination.)'
                    : 'Set down on open ground. While landed: no fuel use, troops can board/exit, but it can be hit by melee zombies. Planes cannot land here — they must use an Airbase runway.',
                action: () => {
                    selHelis.forEach(h => allLanded ? this.startTakeoff(h) : this.startLanding(h));
                    this.updateCommandGrid();
                }
            });
        }

        // Update 3: Survivor, Medic & infection actions (build slots take priority when an engineer is selected)
        if (!hasEngineer) {
            const selSurvivors = selected.filter(e => e.faction === 'player' && e.category === 'unit' && e.isSurvivor);
            const selMedics = selected.filter(e => e.faction === 'player' && this.isMedicUnit(e));   // V13: + HAVOC Combat Medic
            const selInfected = selected.filter(e => this.isFriendlyHuman(e) && e.infected);

            if (selSurvivors.length > 0) {
                const hq = this.entities.find(e => e.faction === 'player' && e.type === 'hq');
                const inRange = hq ? selSurvivors.filter(u => Math.hypot(u.x - hq.x, u.y - hq.y) <= SURVIVOR_RETURN_RANGE) : [];
                const nearest = hq ? Math.min(...selSurvivors.map(u => Math.hypot(u.x - hq.x, u.y - hq.y))) : Infinity;
                slots[3] = {
                    icon: 'return_hq',
                    label: inRange.length > 0 ? 'RETURN TO HQ' : 'TOO FAR',
                    hotkey: 'R',
                    title: 'Return to HQ' + (inRange.length > 0 ? '' : ' [OUT OF RANGE]'),
                    cost: !hq ? 'HQ destroyed' : (inRange.length > 0
                        ? `${inRange.length}/${selSurvivors.length} survivor(s) within HQ range`
                        : `Too far from HQ — move ${Math.ceil((nearest - SURVIVOR_RETURN_RANGE) / TILE_SIZE)} more blocks closer`),
                    desc: `Send selected rescued survivors inside the HQ to join your base (they leave the field and grant their rescue bonus). Only available within ${Math.round(SURVIVOR_RETURN_RANGE / TILE_SIZE)} tiles of the HQ (cyan ring).`,
                    disabled: inRange.length === 0,
                    action: () => this.commandReturnToHQ(inRange)
                };
            }

            if (selMedics.length > 0) {
                const ready = selMedics.filter(m => m.treatCharges > 0);
                const charges = selMedics.reduce((sum, m) => sum + (m.treatCharges || 0), 0);
                const maxCharges = selMedics.reduce((sum, m) => sum + (m.treatMax || 0), 0);
                const minCd = Math.min(...selMedics.map(m => m.treatCharges > 0 ? Infinity : m.treatCooldown));
                slots[4] = {
                    icon: 'treat',
                    label: ready.length > 0 ? `TREAT ${charges}/${maxCharges}` : `RECHARGE ${Math.ceil(minCd)}s`,
                    cooldown: ready.length > 0 ? 0 : minCd / (UNIT_DEFS.medic.treatCooldown || 40),
                    hotkey: 'T',
                    title: 'Anti-Viral Treatment',
                    cost: ready.length > 0 ? `${charges}/${maxCharges} treatments left` : `All treatments spent — recharging (${Math.ceil(minCd)}s)`,
                    desc: 'Click an infected (☣) friendly soldier or survivor to send the medic to cure them before they turn. Each medic carries 6 treatments, then needs 40s to recharge. (Or right-click the infected unit.)',
                    active: this.targetingMode === 'treat',
                    disabled: ready.length === 0,
                    action: () => {
                        this.targetingMode = (this.targetingMode === 'treat') ? null : 'treat';
                        if (this.targetingMode) this.showRadio('✚ CLICK AN INFECTED (☣) FRIENDLY UNIT TO TREAT.');
                        this.updateCommandGrid();
                    }
                };
            }

            if (selInfected.length > 0) {
                const anyMedic = this.entities.some(e => e.faction === 'player' && this.isMedicUnit(e) && e.treatCharges > 0);
                slots[5] = {
                    icon: 'call_medic',
                    label: 'CALL MEDIC',
                    hotkey: 'C',
                    title: 'Call Medic for Infected Units',
                    cost: anyMedic ? `${selInfected.length} infected selected` : 'No medic with treatments available',
                    desc: 'Dispatch the nearest Combat Medic with treatments left to cure each selected infected unit before it turns.',
                    disabled: !anyMedic,
                    action: () => this.callMedicsForSelected()
                };
            }

            // Update 4: Combat Mechanic repair order
            const selMechanics = selected.filter(e => e.faction === 'player' && e.type === 'mechanic');
            if (selMechanics.length > 0) {
                slots[6] = {
                    icon: 'repair', label: 'REPAIR', hotkey: 'Y',
                    title: 'Repair Building / Vehicle',
                    cost: `Buildings ${UNIT_DEFS.mechanic.repairBuilding} HP/s · Vehicles ${UNIT_DEFS.mechanic.repairVehicle} HP/s`,
                    desc: 'Click a damaged friendly building or vehicle — the mechanic moves to it and restores its health over time. (Or right-click the damaged target.)',
                    active: this.targetingMode === 'repair',
                    action: () => {
                        this.targetingMode = (this.targetingMode === 'repair') ? null : 'repair';
                        if (this.targetingMode) this.showRadio('🔧 CLICK A DAMAGED FRIENDLY BUILDING OR VEHICLE TO REPAIR.');
                        this.updateCommandGrid();
                    }
                };
            }

            // V11: mechanic carrying an installable item -> INSTALL ON VEHICLE; infantry carrying a flare -> CALL A-10
            const installer = selected.find(e => e.faction === 'player' && e.type === 'mechanic' && (e.itemIds || []).some(id => { const r = this.getItem(id); return r && this.itemDef(r).installable; }));
            if (installer) {
                const rid = installer.itemIds.find(id => { const r = this.getItem(id); return r && this.itemDef(r).installable; });
                const idf = this.itemDef(this.getItem(rid));   // Fabrication update: the label / text follow the item (Radio, Rad Protection …)
                const isRadio = !idf || !idf.installLabel;
                place(7, {
                    icon: isRadio ? 'install_radio' : (idf.installIcon || 'install_radio'), label: isRadio ? 'INSTALL RADIO' : idf.installLabel, hotkey: 'B',
                    title: isRadio ? 'Install the Radio on a vehicle or aircraft' : `Install the ${idf.name}`, cost: isRadio ? 'Then click a friendly vehicle / aircraft' : `Then click a friendly ${(idf.installTargets || 'vehicle or aircraft').toLowerCase()}`,
                    desc: isRadio ? 'The mechanic walks to the chosen vehicle or aircraft and mounts the radio it carries. An installed radio is always on: the vehicle becomes a radio operator with its own (larger) view range. Shift-click queues it.' : idf.installDesc,
                    active: this.targetingMode === 'installitem',
                    action: () => this.startInstallTargeting(installer, rid)
                });
            }
            // (V11: a flare carried by a passenger of a selected transport can be used from inside)
            // V11.4: every flare in the selection (carried, or with a passenger) counts on its own cooldown — the button
            // uses a READY one when there is one, otherwise it shows the shortest remaining cooldown and is disabled
            const flares = [];
            for (const e of selected) {
                if (e.faction !== 'player') continue;
                if (e.category === 'unit') for (const id of (e.itemIds || [])) { const r = this.getItem(id); if (r && r.type === 'airstrike') flares.push({ owner: e, rec: r }); }
                if (e.category === 'vehicle' && e.passengers) for (const pe of this.passengerItemEntries(e)) if (pe.rec.type === 'airstrike') flares.push({ owner: pe.owner, rec: pe.rec });
            }
            if (flares.length) {
                flares.sort((a, b) => this.airstrikeCooldown(a.rec) - this.airstrikeCooldown(b.rec));
                const fl = flares[0], cd = this.airstrikeCooldown(fl.rec);
                // V11.3: a transport helicopter carrying a flare keeps its LAND / TAKE OFF button — the strike takes a free slot
                place(8, {
                    icon: cd > 0 ? 'cooldown' : 'airstrike', cooldown: cd > 0 ? cd / AIRSTRIKE.cooldown : 0, label: cd > 0 ? `A-10 ${this.formatClock(cd)}` : 'A-10 STRIKE', hotkey: 'N',
                    title: cd > 0 ? 'A-10 rearming' : 'Call an A-10 gun run (reusable flare)',
                    cost: () => { const c = this.airstrikeCooldown(fl.rec); return c > 0 ? `Cooldown: ${this.formatClock(c)}` : `A10 Ready · click the strike point · ${AIRSTRIKE.cooldown} s cooldown afterwards`; },
                    desc: SPECIAL_ITEM_DEFS.airstrike.desc,
                    active: this.targetingMode === 'airstrike',
                    disabled: cd > 0 && this.targetingMode !== 'airstrike',
                    action: () => this.startAirstrikeTargeting(fl.owner, fl.rec)
                });
            }

            // owner request (V15): Paratrooper Flare — no targeting, the drop zone is the carrier itself
            for (const e of selected) {
                if (e.faction !== 'player') continue;
                const own = e.category === 'unit' ? (e.itemIds || []).map(id => ({ owner: e, rec: this.getItem(id) })) : (e.category === 'vehicle' && e.passengers && e.passengers.length ? this.passengerItemEntries(e) : []);
                const pf = own.find(o => o.rec && o.rec.type === 'paraflare');
                if (!pf) continue;
                place(9, {
                    icon: 'paradrop', label: 'PARATROOPERS', hotkey: 'F',
                    title: 'Call Paratroopers (single-use flare)', cost: '20 troops drop on the soldier with the flare · the flare is used up',
                    desc: SPECIAL_ITEM_DEFS.paraflare.desc,
                    action: () => { this.callParatroopers(pf.owner, pf.rec); this.updateCommandGrid(); }
                });
                break;
            }

            // Update 5: supply vehicle commands
            const selSupply = selected.filter(e => e.faction === 'player' && e.supply);
            // V13 (resource storage): Supply Mode / Resource Mode. In Resource Mode the supply commands are replaced by
            // LOAD / UNLOAD (nearest storage node, or right-click one), the load mix and the mode switch; salvage is
            // recovered by right-clicking it
            const selResTrucks = selSupply.filter(e => e.cargoMode === 'resource');
            if (selSupply.length > 0) {
                const toRes = selSupply.some(t => t.cargoMode !== 'resource');
                place(13, {
                    icon: toRes ? 'res_mode' : 'sup_mode', label: toRes ? 'RESOURCE MODE' : 'SUPPLY MODE', hotkey: 'G',
                    title: toRes ? 'Switch to Resource Mode (haul Scrap & Oil)' : 'Switch back to Supply Mode',
                    cost: toRes ? `Hold: ${selSupply.map(t => this.truckResCap(t)).join(' / ')} Scrap + Oil (supplies aboard stay sealed, untouched)` : 'Scrap / Oil still aboard is destroyed (you are asked first — unload it to keep it)',
                    desc: 'RESOURCE MODE turns the truck into a Scrap & Oil hauler: load at one storage node, unload at another (or let engineers take materials from it), and recover salvage left by destroyed depots, trucks or engineers. Its ammunition, rations and fuel are NOT converted — they stay sealed aboard and shrink the resource space; supply actions are off. SUPPLY MODE needs the resource hold empty; nothing is ever deleted when switching.',
                    action: () => this.toggleCargoMode(selSupply)
                });
            }
            if (selResTrucks.length > 0) {
                const load = selResTrucks.reduce((a, t) => a + this.truckResLoad(t), 0);
                const mix = selResTrucks[0].resMix || 'both';
                place(9, {
                    icon: 'res_load', label: 'LOAD', hotkey: 'L',
                    title: 'Load Scrap / Oil at a storage node',
                    cost: `Nearest node with stock (or right-click one) · ${RES_LOGI.truckRate}/s · loads ${mix === 'both' ? 'Scrap & Oil' : (mix === 'scrap' ? 'Scrap only' : 'Oil only')}`,
                    desc: 'Drives to the nearest storage node with Scrap / Oil and loads gradually until the truck is full or the node is empty (partial loads are fine; Stop ends it). Stock reserved for engineer deliveries is left alone.',
                    disabled: selResTrucks.every(t => this.truckResRoom(t) < 0.5),
                    action: () => this.commandResTruck(selResTrucks, 'resload', null, this.isQueueModifier(null))
                });
                place(12, {
                    icon: 'res_unload', label: 'UNLOAD', hotkey: 'Y',
                    title: 'Unload Scrap / Oil into a storage node',
                    cost: `${Math.round(load)} aboard · nearest node with room (or right-click one) · ${RES_LOGI.truckRate}/s`,
                    desc: 'Drives to the nearest storage node with room and unloads gradually; what does not fit stays aboard. The unloaded Scrap / Oil joins that node\'s network.',
                    disabled: load < 0.5,
                    action: () => this.commandResTruck(selResTrucks, 'resunload', null, this.isQueueModifier(null))
                });
                place(10, {
                    icon: 'res_mix', label: mix === 'both' ? 'LOAD: BOTH' : (mix === 'scrap' ? 'LOAD: SCRAP' : 'LOAD: OIL'), hotkey: 'O',
                    title: 'What LOAD takes on board',
                    cost: 'Both (half each, the rest of whichever is left) → Scrap only → Oil only',
                    desc: 'Chooses which resource the truck loads at a storage node.',
                    action: () => this.cycleResMix(selResTrucks)
                });
            }
            if (selSupply.length > 0 && selResTrucks.length < selSupply.length) {
                const hq = this.getHqEntity();
                const atHq = selSupply.filter(v => this.supplySourcesFor(v).length > 0);   // owner request (V15 supply economy): next to ANY supply store
                slots[9] = {
                    icon: 'resupply', label: 'RESUPPLY', hotkey: 'E',
                    title: 'Resupply Nearby Units',
                    cost: `Radius ${Math.round(SUPPLY_ORDER_RADIUS / TILE_SIZE)} tiles · ammo, rations & fuel`,
                    desc: 'Immediately hand out ammunition (only types each unit uses), rations and vehicle fuel to every friendly unit & vehicle nearby. Supply vehicles also auto-resupply units right next to them. DIRECT RESUPPLY [J] (or right-clicking a friendly soldier) drives over to one unit or vehicle.',
                    action: () => selSupply.forEach(v => this.supplyPulse(v, SUPPLY_ORDER_RADIUS, true))
                };
                // V13: the explicit targeted resupply (a right-clicked VEHICLE is boarded / ignored, never resupplied implicitly)
                place(12, {
                    icon: 'resupply', label: 'DIRECT RESUPPLY', hotkey: 'J',
                    title: 'Drive over and resupply one unit or vehicle',
                    cost: 'Click a friendly unit or vehicle · Shift queues',
                    desc: 'Choose a friendly soldier, vehicle or aircraft: the supply vehicle drives to it and hands over the ammunition it uses, rations and fuel (same rules and range as before). Right-clicking a Transport Chinook boards it instead; right-clicking other vehicles no longer starts a supply action.',
                    active: this.targetingMode === 'supplyrun',
                    action: () => {
                        this.buildPlacementType = null;
                        this.targetingMode = (this.targetingMode === 'supplyrun') ? null : 'supplyrun';
                        if (this.targetingMode) this.showRadio('📦 CLICK THE FRIENDLY UNIT OR VEHICLE TO RESUPPLY.');
                        this.updateCommandGrid();
                    }
                });
                slots[10] = {
                    icon: 'transfer', label: 'TRANSFER', hotkey: 'F',
                    title: 'Transfer Supplies to Another Supply Vehicle',
                    cost: 'Choose types & quantities',
                    desc: 'Click another friendly supply vehicle. This vehicle drives over and opens the transfer screen where you pick which supplies and how many to move. (V13: right-clicking a vehicle no longer opens a transfer — a Transport Chinook is boarded instead.)',
                    active: this.targetingMode === 'transfer',
                    action: () => {
                        this.targetingMode = (this.targetingMode === 'transfer') ? null : 'transfer';
                        if (this.targetingMode) this.showRadio('🔁 CLICK THE SUPPLY VEHICLE THAT SHOULD RECEIVE SUPPLIES.');
                        this.updateCommandGrid();
                    }
                };
                slots[11] = {
                    icon: 'refill', label: atHq.length ? 'REFILL AT HQ' : 'REFILL (GO TO HQ)', hotkey: 'M',   // V11.3: was Q (Q only cancels now)
                    title: 'Refill from a Supply Store',
                    cost: atHq.length ? 'Free — takes supply already STORED (Command Center, Supply Depots, Supply Factories, Station Managers)' : `Drive within ${Math.round(this.hqResupplyRange() / TILE_SIZE)} tiles of the Command Center or ${Math.round(SUPPLY_ECON.reach / TILE_SIZE)} tiles of a Supply Depot / Supply Factory / Station Manager`,
                    desc: `Fill this supply vehicle at once from the supply store it stands next to, then from the other supply stores of that store's network. Supply is produced at a SUPPLY FACTORY (Scrap & Oil); refilling itself is free. (Next to a store supply vehicles also restock automatically, a bit at a time.)`,
                    disabled: atHq.length === 0,
                    action: () => atHq.forEach(v => this.refillSupplyVehicle(v))
                };
            }

            // Humvee crew update: COMBAT MODE — windows up (full armour, default) / down (window gunners fire)
            const selHumvees = selected.filter(e => this.isPlayerHumvee(e));
            if (selHumvees.length > 0) {
                const allDown = selHumvees.every(v => v.windowsDown);
                const mixedW = !allDown && selHumvees.some(v => v.windowsDown);
                place(10, {
                    icon: allDown ? 'win_down' : 'win_up', cat: allDown ? 'combat' : 'vehicle',
                    label: allDown ? 'WINDOWS DOWN' : (mixedW ? 'WINDOWS MIXED' : 'WINDOWS UP'), hotkey: 'G',
                    title: allDown ? 'Combat Mode ON — raise the windows' : 'Combat Mode OFF — lower the windows',
                    cost: () => {
                        const n = selHumvees.reduce((a, v) => a + this.humveeCrew(v).windows.filter(Boolean).length, 0);
                        return allDown ? `Window gunners firing: ${n} · armour −${Math.round((1 - HUMVEE_CREW.downHpMult) * 100)}%` : `Full armour · ${n} window gunner(s) holding fire`;
                    },
                    desc: `WINDOWS UP (default): full armour, the soldiers inside cannot shoot out. WINDOWS DOWN (combat mode): soldiers 2–4 aboard fire from the top-right, bottom-left and bottom-right windows — each with its own weapon and ammunition, at enemies on its side of the Humvee — but the Humvee has ${Math.round((1 - HUMVEE_CREW.downHpMult) * 100)}% less max HP (damage proportion kept). The first soldier aboard always mans the roof .50 cal; with nobody aboard the .50 cal is silent.`,
                    active: allDown,
                    action: () => this.toggleHumveeWindows(selHumvees)
                });
            }

            // Update 4: damaged vehicles selected -> call a mechanic to them
            const selDamagedVeh = selected.filter(e => this.isRepairable(e) && e.category === 'vehicle');
            if (selDamagedVeh.length > 0) {
                const anyMech = this.entities.some(e => e.faction === 'player' && e.type === 'mechanic');
                place(7, {
                    icon: 'call_mechanic', label: 'CALL MECHANIC', hotkey: 'I',
                    title: 'Call Mechanic to Damaged Vehicles',
                    cost: anyMech ? `${selDamagedVeh.length} damaged vehicle(s) selected` : 'No Combat Mechanic available',
                    desc: 'Send the nearest Combat Mechanic to repair each selected damaged vehicle.',
                    disabled: !anyMech,
                    action: () => this.callMechanicsForSelected()
                });
            }
        }

        // Update 6: rope pickup by airborne helicopters (player picks the soldier)
        const pickupHelis = selected.filter(e => e.faction === 'player' && e.canFly && HELI_TYPES.has(e.type) && e.capacity > 0 && !e.landed);
        if (pickupHelis.length > 0 && pickupHelis.length === selected.length) {
            const freeSlot = [3, 4, 5, 6, 7, 9, 10, 11].find(i => !slots[i]);
            const seats = pickupHelis.reduce((a, h) => a + this.heliSeatsFree(h), 0);
            if (freeSlot !== undefined) slots[freeSlot] = {
                icon: 'rope_pickup', label: 'ROPE PICKUP', hotkey: 'K',
                title: 'Winch Up a Soldier (helicopter stays airborne)',
                cost: `${seats} free seat(s) · one soldier at a time`,
                desc: 'Click a friendly soldier: the helicopter flies over, hovers and winches them aboard by rope. Queue several clicks to pick up more, one at a time. You can also right-click a soldier with the helicopter selected, or right-click the hovering helicopter with troops selected.',
                active: this.targetingMode === 'pickup',
                disabled: seats <= 0,
                action: () => {
                    this.buildPlacementType = null;
                    this.targetingMode = (this.targetingMode === 'pickup') ? null : 'pickup';
                    if (this.targetingMode) this.showRadio('🪢 CLICK A FRIENDLY SOLDIER TO WINCH UP.');
                    this.updateCommandGrid();
                }
            };
        }

        if (!hasEngineer && this.railMenu) this.railMenu = false;   // V14
        if (hasEngineer && this.railMenu) {
            this.railEngineerSlots(place);   // V14: Railroads & Trains submenu
        } else if (hasEngineer) {
            // V14: one button opens the railway submenu
            place(17, {
                icon: 'railroads', cat: 'build', label: 'RAILROADS', hotkey: 'E',
                title: 'Railroads & Trains', cost: 'Track, stations, signals, train gates, locomotives & modules',
                desc: 'Opens the railway construction menu: track (drag), Station Starter / Extender / Manager, Train Gate, Rail & Chain Signals, Locomotive and the Resource / Unit Transport modules and the Supply Car. BACK [B] returns.',
                action: () => { this.railMenu = true; this.buildPlacementType = null; this.updateRotateButtonUI(); this.updateCommandGrid(); }
            });
            // Update 10: + Watchtower; every building is placed as a blueprint the engineer walks to and builds (Shift = queue sites)
            // V11.3: + Barracks Housing (the 16th command — the grid grows a sixth column for it)
            // owner request (after the Formation System Revamp): + Airbase and Medic Tent (they used to be HQ commands)
            const bldTypes = ['collector', 'barracks', 'battalionhq', 'motorpool', 'armory', 'artillery', 'silo', 'turret', 'wall', 'gate', 'watchtower', 'housing', 'storage', 'fabrication', 'airbase', 'medictent', 'armycmd', 'trainingcenter', 'supplydepot', 'supplyfactory', 'droidstation'];   // + Army Command Center + Training Center (owner request, V15 additions) + Supply Storage Depot + Supply Factory (owner request, V15 supply economy)
            const slotOrder = [4, 5, 6, 7, 8, 9, 10, 11, 2, 3, 12, 15, 16, 18, 19, 20, 22, 24, 25, 26, 27];   // V13 (resource storage): + Resource Storage Depot; Fabrication update: + Center of Fabrication
            bldTypes.forEach((bType, idx) => {
                const def = BUILDING_DEFS[bType];
                const techLocked = !!def.requiresTech && !this.upgrades[def.requiresTech];   // Army Command Center: Technology-Tree research first
                const locked = techLocked || (def.requiresArmory && !hasArmory) || (def.requiresBarracks && !hasBarracks);
                const labels = {
                    collector: 'COLLECTOR', barracks: 'BARRACKS', battalionhq: 'BATTALION HQ', motorpool: 'MOTORPOOL', armory: 'ARMORY',
                    artillery: 'ARTILLERY', silo: 'MISSILE SILO', turret: 'TURRET', wall: 'WALL (DRAG)', gate: 'GATE (DRAG)', watchtower: 'WATCHTOWER', housing: 'HOUSING (+14 POP)', storage: 'STORAGE DEPOT', fabrication: 'FABRICATION',
                    airbase: 'AIRBASE', medictent: 'MEDIC TENT', armycmd: 'ARMY COMMAND', trainingcenter: 'TRAINING CTR', supplydepot: 'SUPPLY DEPOT', supplyfactory: 'SUPPLY FACTORY', droidstation: 'DROID STATION'
                };
                place(slotOrder[idx], {
                    icon: 'b_' + bType,   // V11.6: pixel-art icon key (ui-icons.js)
                    label: labels[bType],
                    hotkey: def.hotkey,
                    title: `Build ${def.name}` + (locked ? ' [LOCKED]' : ''),
                    cost: `${def.scrap} Scrap` + (def.fuel ? `, ${def.fuel} Fuel` : '') + ` · ${def.buildTime}s of engineer work`,
                    desc: (techLocked ? `Research "${UPGRADE_DEFS[def.requiresTech].name}" first (Armory → Technology Tree [T]). ` + def.desc + ' ' : locked ? (def.requiresBarracks ? 'Build Infantry Barracks [B] first. ' : 'Build Armory & Tech Lab [Y] first. ') : def.desc + ' ') +
                          'Places a blueprint; the selected engineer(s) walk over and build it. Click-and-drag places a whole row of them; hold Shift to keep placing.' +
                          ' Paid from the storage network covering the site — outside it an engineer fetches the materials first (shown while placing).',
                    active: this.buildPlacementType === bType,
                    disabled: locked || !this.canPayAnywhere(def.scrap, def.fuel),
                    action: () => {
                        this.targetingMode = null;
                        this.buildPlacementType = (this.buildPlacementType === bType) ? null : bType;
                        this.updateRotateButtonUI();
                        this.updateCommandGrid();
                    }
                });
            });
            // owner request (after the Formation System Revamp): engineers repair damaged structures (and vehicles) like
            // mechanics — free, over time, several engineers together; they work from anywhere within their build reach
            const engDef = UNIT_DEFS.engineer;
            place(21, {
                icon: 'repair', label: 'REPAIR', hotkey: 'U',
                title: 'Repair Building / Vehicle',
                cost: `${engDef.repairBuilding} HP/s per engineer · free · Shift queues`,
                desc: 'Click a damaged friendly structure (any building, wall, gate or turret) or vehicle: the selected engineers walk within reach and restore its health over time — several engineers repair together. Right-clicking a damaged structure does the same. Ruins of the old base are restored this way too (paid once). Unlike the paid wall / gate REPAIR [Y], this takes time but costs nothing and has no cooldown.',
                active: this.targetingMode === 'repair',
                action: () => {
                    this.buildPlacementType = null;
                    this.updateRotateButtonUI();
                    this.targetingMode = (this.targetingMode === 'repair') ? null : 'repair';
                    if (this.targetingMode) this.showRadio('🔧 CLICK A DAMAGED FRIENDLY BUILDING OR VEHICLE TO REPAIR.');
                    this.updateCommandGrid();
                }
            });
        } else if (sharedBldType) {
            const countBadge = selectedPlayerBlds.length > 1 ? ` (x${selectedPlayerBlds.length})` : '';

            if (sharedBldType === 'hq') {
                // Update 5: supply-vehicle refilling from the Command Center (owner request after the Formation System Revamp:
                // the AIRBASE and MEDIC TENT buttons moved from here to the engineer build menu)
                const nearSup = this.entities.filter(e => e.faction === 'player' && e.supply && Math.hypot(e.x - selectedPlayerBlds[0].x, e.y - selectedPlayerBlds[0].y) <= this.hqResupplyRange()).length;
                slots[2] = {
                    icon: 'refill_supply', label: 'REFILL SUPPLY', hotkey: 'M',   // V11.3: was Q (Q only cancels now)
                    title: 'Refill Supply Vehicles',
                    cost: nearSup ? `${nearSup} supply vehicle(s) within ${Math.round(this.hqResupplyRange() / TILE_SIZE)} tiles · HQ store ${this.fmtSupply(selectedPlayerBlds[0].sup || 0)} supply` : `No supply vehicles within ${Math.round(this.hqResupplyRange() / TILE_SIZE)} tiles of HQ`,
                    desc: `Restock every supply vehicle within ${Math.round(this.hqResupplyRange() / TILE_SIZE)} tiles (4 rifle ranges) of the Command Center at once from its supply store (${this.fmtSupply(SUPPLY_ECON.hqCap)}), then from the other supply stores of its network. Free: supply is produced at a SUPPLY FACTORY. (Vehicles inside that radius also restock automatically, a bit at a time.)`,
                    disabled: nearSup === 0,
                    action: () => this.refillAllSupplyNearHQ()
                };
                const def = UNIT_DEFS.engineer;
                slots[0] = {
                    icon: 'u_engineer', label: 'ENGINEER', hotkey: def.hotkey,
                    title: `Train ${def.name}${countBadge}`, cost: `${def.scrap} Scrap | ${def.pop} Pop`,
                    desc: def.desc,
                    disabled: !this.canAffordAny(selectedPlayerBlds, def.scrap, 0) || this.popUsed + def.pop > this.popMax,
                    action: () => this.queueAcrossSelectedBuildings(selectedPlayerBlds, 'engineer', 'unit')
                };

                // V11: Special Items Storage — deploy the selected (or first) stored item on open ground near the HQ
                const stored = (this.hqItems || []).length;
                slots[5] = {
                    icon: 'deploy_item', label: stored ? `DEPLOY ITEM (${stored})` : 'NO ITEMS', hotkey: 'K',
                    title: 'Deploy a Special Item from HQ storage',
                    cost: stored ? `${stored} item(s) in storage · within ${Math.round(ITEM_RULES.hqDeployRadius / TILE_SIZE)} tiles of HQ` : 'Storage is empty',
                    desc: 'Puts the selected stored item (see SPECIAL ITEMS STORAGE in the panel; the first one if none is selected) on the ground near the Command Center so a soldier or ground vehicle can pick it up. Right-click cancels.',
                    active: this.targetingMode === 'deployitem',
                    disabled: stored === 0,
                    action: () => this.startItemDeploy(this._selItemId)
                };
                const silos = this.entities.filter(e => e.category === 'building' && e.type === 'silo' && !e.underConstruction);
                if (silos.length > 0) {
                    const readySilo = silos.find(s => s.missileCooldown <= 0);
                    slots[3] = {
                        icon: 'missile', cooldown: readySilo ? 0 : silos[0].missileCooldown / (silos[0].missileMaxCooldown || 1), label: readySilo ? 'MISSILE STRIKE' : 'SILO RELOAD', hotkey: 'L',
                        title: 'Launch Tactical Cruise Missile',
                        cost: readySilo ? `Warhead Armed — ${MISSILE_LAUNCH_FUEL} Fuel per launch` : `Reloading (${Math.ceil(silos[0].missileCooldown)}s)`,
                        desc: `Click target coordinates in ${(this.mapDef || MAP_DEFS.manhattan).cityLong} that a unit with an EQUIPPED Radio can see (V11) for a supersonic Tactical Cruise Missile strike — or plan it on the Tactical Map [TAB].`,
                        active: this.targetingMode === 'missile',
                        disabled: !readySilo || !this.canAffordAt(readySilo, 0, MISSILE_LAUNCH_FUEL),
                        action: () => {
                            this.targetingMode = (this.targetingMode === 'missile') ? null : 'missile';
                            this.showRadio('CLICK RADIO-COVERED COORDINATES ON THE MAP OR MINIMAP FOR A CRUISE MISSILE STRIKE (OR USE THE TACTICAL MAP [TAB]).');
                            this.updateCommandGrid();
                        }
                    };
                }
            } else if (sharedBldType === 'battalionhq') {
                const batKeys = ['platoon_rifle', 'platoon_breacher', 'platoon_recon', 'platoon_company', 'havoc_battalion', 'hazmat_squad', 'riot_battalion'];   // V13: + HAVOC; Fabrication update: + Hazmat Squad
                batKeys.forEach((bKey, idx) => {
                    const def = BATTALION_DEFS[bKey];
                    const havocLocked = !!def.requiresHavoc && this.havocLocked();   // V13: Project HAVOC research
                    const locked = (def.requiresArmory && !hasArmory) || havocLocked;
                    const cores = def.requiresCore ? this.havocCoresInHq().length : 0;   // V13: HAVOC Cores in HQ storage
                    const noCore = !!def.requiresCore && cores === 0;
                    slots[idx] = {
                        icon: bKey,
                        label: def.shortLabel,
                        hotkey: def.hotkey,
                        title: `Deploy ${def.name}${countBadge}` + (locked ? ' [LOCKED]' : ''),
                        cost: `${def.scrap} Scrap, ${def.fuel} Fuel | ${def.pop} Pop` + (def.requiresCore ? ` | 1 HAVOC Core (${cores} in HQ)` : ''),
                        desc: havocLocked ? 'LOCKED — research Project HAVOC: Mechanized Warfare Program (Armory → Technology Tree). ' + def.desc : (locked ? 'Requires Armory & Tech Lab [Y]. ' + def.desc : (noCore ? 'NO HAVOC CORE IN HQ STORAGE — find one in the city and store it at the Command Center. ' + def.desc : this.popLimitNote(def.pop) + def.desc)),
                        disabled: locked || noCore || !this.canAffordAny(selectedPlayerBlds, def.scrap, def.fuel) || this.popUsed + def.pop > this.popMax,
                        action: () => this.queueAcrossSelectedBuildings(selectedPlayerBlds, bKey, 'battalion')
                    };
                });
            } else if (sharedBldType === 'barracks') {
                // Update 10: + Food Delivery Personnel
                const troops = ['rifleman', 'shotgunner', 'sniper', 'heavy', 'medic', 'mechanic', 'fooddelivery', 'commander', 'riot'];   // owner request (V15 small additions): + Field Commander [C]
                troops.forEach((uType, idx) => {
                    const def = UNIT_DEFS[uType];
                    const locked = def.requiresArmory && !hasArmory;
                    slots[idx] = {
                        icon: 'u_' + uType,
                        label: uType === 'fooddelivery' ? 'FOOD RUNNER' : (uType === 'riot' ? 'RIOT SHIELD' : uType.toUpperCase()),
                        hotkey: def.hotkey,
                        title: `Train ${def.name}${countBadge}` + (locked ? ' [LOCKED]' : ''),
                        cost: `${def.scrap} Scrap` + (def.fuel ? `, ${def.fuel} Fuel` : '') + ` | ${def.pop} Pop`,
                        desc: locked ? 'Requires Armory & Tech Lab [Y].' : this.popLimitNote(def.pop) + def.desc,
                        disabled: locked || !this.canAffordAny(selectedPlayerBlds, def.scrap, def.fuel) || this.popUsed + def.pop > this.popMax,
                        action: () => this.queueAcrossSelectedBuildings(selectedPlayerBlds, uType, 'unit')
                    };
                });
            } else if (sharedBldType === 'motorpool') {
                // Update 5: aircraft are now built at the Airbase; supply trucks join the Motor Pool line-up
                const vehKeys = ['humvee', 'mrap', 'stryker', 'bradley', 'abrams', 'rockettruck', 'flameapc', 'supplytruck', 'heavysupply', 'trackedsupply', 'mortar'];
                vehKeys.forEach((vKey, idx) => {
                    const def = VEHICLE_DEFS[vKey];
                    const locked = def.requiresArmory && !hasArmory;
                    slots[idx] = {
                        icon: 'v_' + vKey,
                        label: def.towed ? (def.shortLabel || vKey.toUpperCase()) : `${def.shortLabel || vKey.toUpperCase()} [${def.capacity}]`,
                        hotkey: def.hotkey,
                        title: `Build ${def.name} (Cap: ${def.capacity})${countBadge}` + (locked ? ' [LOCKED]' : ''),
                        cost: `${def.scrap} Scrap, ${def.fuel} Fuel | ${def.pop} Pop`,
                        desc: locked ? 'Requires Armory & Tech Lab [Y].' : this.popLimitNote(def.pop) + def.desc,
                        disabled: locked || !this.canAffordAny(selectedPlayerBlds, def.scrap, def.fuel) || this.popUsed + def.pop > this.popMax,
                        action: () => this.queueAcrossSelectedBuildings(selectedPlayerBlds, vKey, 'vehicle')
                    };
                });
            } else if (sharedBldType === 'airbase') {
                const ab = selectedPlayerBlds[0];
                ['blackhawk', 'apache', 'bomber', 'chinook', 'chinook_transport'].forEach((vKey, idx) => {
                    const def = VEHICLE_DEFS[vKey];
                    const locked = def.requiresArmory && !hasArmory;
                    slots[idx < 4 ? idx : 10] = {   // the transport sits below the runway bays
                        icon: 'v_' + vKey,
                        label: `${def.shortLabel || vKey.toUpperCase()}`,
                        hotkey: def.hotkey,
                        title: `Build ${def.name}${countBadge}` + (locked ? ' [LOCKED]' : ''),
                        cost: `${def.scrap} Scrap, ${def.fuel} Fuel | ${def.pop} Pop · ${def.buildTime}s`,
                        desc: locked ? 'Requires Armory & Tech Lab [Y].' : this.popLimitNote(def.pop) + def.desc,
                        disabled: locked || !this.canAffordAny(selectedPlayerBlds, def.scrap, def.fuel) || this.popUsed + def.pop > this.popMax,
                        action: () => this.queueAcrossSelectedBuildings(selectedPlayerBlds, vKey, 'vehicle')
                    };
                });
                for (let i = 0; i < 3; i++) {
                    const a = ab.storedHelis[i];
                    slots[4 + i] = a ? {
                        icon: 'v_' + a.type, label: `DEPLOY ${VEHICLE_DEFS[a.type].shortLabel || a.type.toUpperCase()}`,
                        title: `Deploy ${a.name} from Helipad ${i + 1}`,
                        cost: `Fuel ${Math.floor(a.fuel)}/${a.fuelMax || '∞'} · HP ${Math.ceil(a.hp)}/${a.maxHp}`,
                        desc: 'Lift this stored helicopter off its pad and return it to active service.',
                        action: () => this.deployStoredAircraft(ab, false, i)
                    } : { icon: 'pad_empty', label: `HELIPAD ${i + 1}`, title: `Helipad ${i + 1} (empty)`, cost: 'Empty', desc: 'Right-click this Airbase with a helicopter selected to land & store it here.', disabled: true };
                }
                for (let i = 0; i < 3; i++) {
                    const a = ab.storedPlanes[i];
                    slots[7 + i] = a ? {
                        icon: 'v_' + a.type, label: `DEPLOY ${VEHICLE_DEFS[a.type].shortLabel || a.type.toUpperCase()}`,
                        title: `Launch ${a.name} from Runway bay ${i + 1}`,
                        cost: `Fuel ${Math.floor(a.fuel)}/${a.fuelMax || '∞'} · HP ${Math.ceil(a.hp)}/${a.maxHp}`,
                        desc: 'Launch this stored plane from the runway back into active service.',
                        action: () => this.deployStoredAircraft(ab, true, i)
                    } : { icon: 'runway_empty', label: `RUNWAY ${i + 1}`, title: `Runway bay ${i + 1} (empty)`, cost: 'Empty', desc: 'Right-click this Airbase with a plane selected to land & park it here. Planes can only land at an Airbase runway.', disabled: true };
                }
                // Strike Aircraft (A-10 type): built here like the other aircraft
                {
                    const def = VEHICLE_DEFS.strikejet, locked = def.requiresArmory && !hasArmory;
                    place(12, {
                        icon: 'v_strikejet', label: def.shortLabel, hotkey: def.hotkey,
                        title: `Build ${def.name}${countBadge}` + (locked ? ' [LOCKED]' : ''),
                        cost: `${def.scrap} Scrap, ${def.fuel} Fuel | ${def.pop} Pop · ${def.buildTime}s`,
                        desc: locked ? 'Requires Armory & Tech Lab [Y].' : this.popLimitNote(def.pop) + def.desc,
                        disabled: locked || !this.canAffordAny(selectedPlayerBlds, def.scrap, def.fuel) || this.popUsed + def.pop > this.popMax,
                        action: () => this.queueAcrossSelectedBuildings(selectedPlayerBlds, 'strikejet', 'vehicle')
                    });
                }
                this.airbasePayloadSlots(ab, place);   // V13: MANAGE BOMBER PAYLOAD per parked Bomber
                this.airbaseInstallSlot(ab, place);    // Fabrication update: install a special item from HQ storage on an aircraft here
                this.bindPayloadModal();
            } else if (sharedBldType === 'artillery') {
                const autoTiles = Math.round(this.artilleryAutoRange() / TILE_SIZE);
                slots[0] = {
                    icon: 'barrage', label: 'BARRAGE LOOP', hotkey: 'G',
                    title: `Continuous Area Bombardment Loop${countBadge}`, cost: `Hotkey: G (or Right-Click Map) · within ${autoTiles} tiles`,
                    desc: `Bombard a target zone repeatedly on an infinite loop until ordered to Cease Fire. V11: only within the battery's local range (${autoTiles} tiles) — longer shots need a radio-directed fire mission on the Tactical Map [T].`,
                    active: this.targetingMode === 'artillery_loop',
                    action: () => {
                        this.targetingMode = (this.targetingMode === 'artillery_loop') ? null : 'artillery_loop';
                        this.showRadio('CLICK TARGET AREA FOR CONTINUOUS ARTILLERY BARRAGE LOOP.');
                        this.updateCommandGrid();
                    }
                };
                slots[1] = {
                    icon: 'salvo', label: 'SINGLE SALVO', hotkey: 'F',
                    title: `Single Area Salvo${countBadge}`, cost: `Hotkey: F · within ${autoTiles} tiles`,
                    desc: `Fire a single 155mm shell at the designated coordinates (local range ${autoTiles} tiles; accuracy drops with distance).`,
                    active: this.targetingMode === 'artillery_once',
                    action: () => {
                        this.targetingMode = (this.targetingMode === 'artillery_once') ? null : 'artillery_once';
                        this.showRadio('CLICK TARGET AREA FOR SINGLE ARTILLERY SALVO.');
                        this.updateCommandGrid();
                    }
                };
                slots[2] = {
                    icon: 'cease_fire', label: 'CEASE FIRE', hotkey: 'C',
                    title: 'Stop Bombardment Loop', cost: 'Hotkey: C',
                    desc: 'Cancel active bombardment loop and return Howitzer to auto-defense.',
                    disabled: !selectedPlayerBlds.some(a => a.bombardTarget),
                    action: () => {
                        selectedPlayerBlds.forEach(a => { a.bombardTarget = null; a.bombardLoop = false; });
                        this.showRadio('HOWITZER BATTERY CEASED FIRE.');
                        this.updateSelectionUI();
                    }
                };
                // V11: Hold Fire toggle & Tactical Map shortcut
                const allHold = selectedPlayerBlds.every(a => a.holdFire);
                slots[3] = {
                    icon: allHold ? 'hold_fire_on' : 'hold_fire_off', label: `HOLD FIRE: ${allHold ? 'ON' : (selectedPlayerBlds.some(a => a.holdFire) ? 'MIXED' : 'OFF')}`, hotkey: 'H',
                    title: 'Hold Fire ' + (allHold ? 'ON' : 'OFF'),
                    cost: allHold ? 'No automatic engagement — fire missions only' : `Automatic engagement within ${autoTiles} tiles`,
                    desc: 'Hold Fire OFF: the battery automatically attacks visible enemies within its local range (whether it may endanger friendlies is the separate ALLOW FRIENDLY FIRE switch). ' +
                          'Hold Fire ON: the battery will not automatically engage enemies; radio-directed fire missions from the Tactical Map still work.',
                    active: allHold,
                    action: () => this.toggleHoldFire(selectedPlayerBlds)
                };
                // V14: Allow Friendly Fire (per battery, default OFF) — independent of Hold Fire
                const allFF = selectedPlayerBlds.every(a => a.allowFF), someFF = selectedPlayerBlds.some(a => a.allowFF);
                slots[6] = {
                    icon: allFF ? 'ff_on' : 'ff_off', cat: allFF ? 'danger' : 'support', label: `FRIENDLY FIRE: ${allFF ? 'ON' : (someFF ? 'MIXED' : 'OFF')}`, hotkey: 'Y',
                    title: 'Allow Friendly Fire ' + (allFF ? 'ON' : 'OFF'),
                    cost: allFF ? 'Automatic shots ignore friendlies in the blast area — RISKY' : 'Automatic shots that would hit friendlies are skipped',
                    desc: 'OFF (default): automatic fire skips any target whose expected blast area (splash + dispersion) would reach friendly troops, vehicles, train cars, allied survivors or structures — the battery waits for a safe shot. ON: the battery fires on any valid target even when friendlies are in the blast area (faster, but friendly units and structures can be hit). Hold Fire stays a separate switch; Tactical-Map fire missions and manual salvos / barrages are unchanged.',
                    active: allFF,
                    action: () => this.toggleAllowFF(selectedPlayerBlds)
                };
                slots[4] = {
                    icon: 'tacmap', label: 'TACTICAL MAP', hotkey: 'T',
                    title: 'Open the Tactical Operations Map', cost: 'Fire missions at any distance a radio operator observes',
                    desc: 'Opens the military planning map: select this battery, pick SINGLE SALVO or FIRE FOR EFFECT, click coordinates that a unit with an EQUIPPED Radio can see, confirm. Long-range fire is only possible this way; dispersion grows slightly with distance.',
                    active: !!this.tacOpen,
                    action: () => this.toggleTacticalMap()
                };
                // V11.3: two sequential battery upgrades (fire control & shells, then the twin-barrel mount)
                slots[5] = this.upgradeSlot(selectedPlayerBlds, 'artillery', 'HOWITZER', (up, b) => up.dual
                    ? 'Second barrel on the mount: the two barrels fire ALTERNATELY (each keeps the tier-1 cycle), doubling the battery\'s rate of fire — and its ammunition use per minute. +25% shell damage and 40% less dispersion over tier 1 as well. Range limits, radio rules, Hold Fire, friendly fire and fire missions are unchanged.'
                    : 'Improved HE shells (+25% damage), faster hydraulics (reload -15%) and fire-control optics (30% less dispersion). Single barrel, same ranges and radio rules.',
                    (b) => { const s = this.artillerySpec(b); return `DMG ${b.damage} · CYCLE ${b.fireRate}s${s.dual ? ' PER BARREL (x2 RATE)' : ''} · DISPERSION x${s.dispersion.toFixed(2)}`; });
            } else if (sharedBldType === 'silo') {
                const readySilo = selectedPlayerBlds.find(s => s.missileCooldown <= 0);
                slots[0] = {
                    icon: 'missile', cooldown: readySilo ? 0 : selectedPlayerBlds[0].missileCooldown / (selectedPlayerBlds[0].missileMaxCooldown || 1), label: readySilo ? 'LAUNCH MISSILE' : `RELOAD ${Math.ceil(selectedPlayerBlds[0].missileCooldown)}s`, hotkey: 'L',
                    title: 'Launch Tactical Cruise Missile',
                    cost: readySilo ? `Warhead Armed — ${MISSILE_LAUNCH_FUEL} Fuel per launch` : `Cooldown: ${Math.ceil(selectedPlayerBlds[0].missileCooldown)}s`,
                    desc: 'Click target coordinates that a unit with an EQUIPPED Radio can see (V11) to launch a high-explosive Tactical Cruise Missile — or plan the strike on the Tactical Map [TAB]. The 155 px blast hits friend and foe.',
                    active: this.targetingMode === 'missile',
                    disabled: !readySilo || !this.canAffordAt(readySilo, 0, MISSILE_LAUNCH_FUEL),
                    action: () => {
                        this.targetingMode = (this.targetingMode === 'missile') ? null : 'missile';
                        this.showRadio('CLICK RADIO-COVERED COORDINATES ON THE MAP OR MINIMAP FOR A CRUISE MISSILE STRIKE (OR USE THE TACTICAL MAP [TAB]).');
                        this.updateCommandGrid();
                    }
                };
                // V11: the silo is a Tactical Map fire support asset
                slots[1] = {
                    icon: 'tacmap', label: 'TACTICAL MAP', hotkey: 'T',
                    title: 'Open the Tactical Operations Map', cost: `Tactical Map: no range limit · map click: ${Math.round(this.siloMaxRange(selectedPlayerBlds[0]) / TILE_SIZE)} tiles · needs a radio operator`,
                    desc: 'Opens the military planning map: select this silo, click coordinates inside a radio operator\'s view range, confirm the cruise missile strike.',
                    active: !!this.tacOpen,
                    action: () => this.toggleTacticalMap()
                };
            } else if (sharedBldType === 'gate') {
                slots[0] = {
                    icon: 'gate_toggle', label: 'TOGGLE GATE', hotkey: 'O',
                    title: `Toggle Blast Gate Lock${countBadge}`, cost: 'Hotkey: O',
                    desc: 'Cycle between Auto-Proximity Sensor, Locked Open, or Sealed Shut.',
                    action: () => {
                        selectedPlayerBlds.forEach(g => {
                            if (g.manualGateState === null) { g.manualGateState = 'open'; g.isOpen = true; }
                            else if (g.manualGateState === 'open') { g.manualGateState = 'closed'; g.isOpen = false; }
                            else { g.manualGateState = null; }
                        });
                        sfx.playGateToggle(true);
                        this.updateSelectionUI();
                    }
                };
                // V11.3: gates get the wall tier system and the paid repair
                slots[1] = this.fortUpgradeSlot(selectedPlayerBlds, countBadge);
                slots[2] = this.fortRepairSlot(selectedPlayerBlds);
            } else if (sharedBldType === 'wall' && !hasMobile) {
                // V11.2: three sequential durability upgrades, one tier at a time per section (tier 3 = armoured plating)
                slots[1] = this.fortUpgradeSlot(selectedPlayerBlds, countBadge);
                slots[2] = this.fortRepairSlot(selectedPlayerBlds);   // V11.3: paid repair
            } else if (sharedBldType === 'turret' && !hasMobile) {
                // V11.7: four mutually exclusive specializations for finished default turrets (hover = inspect stats & cost)
                const eligible = selectedPlayerBlds.filter(b => this.canSpecializeTurret(b));
                if (eligible.length) {
                    const badge = eligible.length > 1 ? ` (x${eligible.length})` : '';
                    TURRET_SPEC_ORDER.forEach((key, i) => {
                        const s = TURRET_SPECS[key];
                        slots[1 + i] = {
                            icon: s.icon, cat: 'upgrade', label: s.short + badge, hotkey: s.hotkey,
                            title: `Specialize: ${s.name} — ${s.role}`,
                            cost: `${s.scrap} Scrap, ${s.fuel} Fuel per turret${eligible.length > 1 ? ` (all selected: ${s.scrap * eligible.length} Scrap, ${s.fuel * eligible.length} Fuel)` : ''} · ${this.turretSpecStats(key)}`,
                            desc: s.desc + ' One specialization per turret, permanent (dismantle & rebuild to choose again); position, wall mount and health proportion are kept.',
                            disabled: !this.canPayAnywhere(s.scrap, s.fuel),
                            action: () => this.specializeTurrets(eligible, key)
                        };
                    });
                } else {
                    const sp = selectedPlayerBlds.map(b => this.turretSpec(b)).find(Boolean);
                    if (sp) slots[1] = {
                        icon: sp.icon, cat: 'upgrade', label: sp.short, title: `Specialized: ${sp.name}`,
                        cost: this.turretSpecStats(TURRET_SPEC_ORDER.find(k => TURRET_SPECS[k] === sp)),
                        desc: sp.desc + ' A turret can carry only one specialization.', disabled: true
                    };
                }
            } else if (sharedBldType === 'medictent') {
                // V11.3: two upgrades — more beds, faster treatment
                slots[0] = this.upgradeSlot(selectedPlayerBlds, 'medictent', 'MEDIC TENT', (up) => `${up.slots} patients treated at once at ${up.rate} HP/s (a Combat Medic: one at ${MEDIC_HEAL_RATE} HP/s). Same radius, same rules — the 10 infection treatments are not changed by upgrades.`,
                    (b) => { const s = this.medicTentSpec(b); return `${s.slots} BEDS · ${s.rate} HP/s`; });
            } else if (sharedBldType === 'storage') {
                // V13 (resource storage): two capacity tiers for the Resource Storage Depot
                slots[0] = this.upgradeSlot(selectedPlayerBlds, 'storage', 'STORAGE DEPOT', (up) => `Capacity ${up.capScrap} Scrap / ${up.capFuel} Oil (now ${this.storageCap(selectedPlayerBlds[0]).scrap} / ${this.storageCap(selectedPlayerBlds[0]).fuel}). Range and network links unchanged; the stock already stored stays.`,
                    (b) => { const c = this.storageCap(b); return `${c.scrap} SCRAP · ${c.fuel} OIL`; });
            } else if (sharedBldType === 'housing') {
                // V11.3: two capacity upgrades
                slots[0] = this.upgradeSlot(selectedPlayerBlds, 'housing', 'BARRACKS HOUSING', (up) => `+${up.pop} Command Population on top of this block's current capacity (counted once, removed if the block is destroyed).`,
                    (b) => `+${this.housingPopBonus(b)} POP NOW`);
                this.restCommandSlots(selectedPlayerBlds, place);   // owner request (V15): troops resting inside
            } else if (sharedBldType === 'supplydepot') {
                // owner request (V15 supply economy): Supply Storage Depot capacity tiers
                slots[0] = this.upgradeSlot(selectedPlayerBlds, 'supplydepot', 'SUPPLY DEPOT', (up) => `Capacity ${this.fmtSupply(up.cap)} supply (now ${this.fmtSupply(this.supplyStoreCap(selectedPlayerBlds[0]))}). Range and network links unchanged; the supply already stored stays.`,
                    (b) => `${this.fmtSupply(this.supplyStoreCap(b))} SUPPLY`);
            } else if (sharedBldType === 'supplyfactory') {
                this.supplyFactorySlots(selectedPlayerBlds, place);   // owner request (V15 supply economy): batches
            } else if (singleBld && singleBld.type === 'collector') {
                const maxed = singleBld.level >= 3;
                const upgScrap = singleBld.level === 1 ? 240 : 380;
                const upgFuel = singleBld.level === 1 ? 70 : 140;
                slots[0] = {
                    icon: maxed ? 'max_tier' : 'upgrade',
                    label: maxed ? 'MAX LVL' : `LVL ${singleBld.level + 1}`,
                    hotkey: 'U',
                    title: maxed ? 'Collector Maxed (Level 3)' : `Upgrade Collector to Level ${singleBld.level + 1}`,
                    cost: maxed ? 'Max Output Reached' : `${upgScrap} Scrap, ${upgFuel} Fuel`,
                    desc: maxed ? 'Operating at maximum automated extraction efficiency.' : 'Increases Scrap & Fuel output by +45% and reinforces structure armor.',
                    disabled: maxed || !!singleBld.matJob || !this.canPayAnywhere(upgScrap, upgFuel),
                    action: () => this.upgradeCollector(singleBld)
                };
            } else if (sharedBldType === 'fabrication') {
                this.fabCommandSlots(selectedPlayerBlds, place);   // Fabrication update: recipes + DEPLOY ITEM
            } else if (sharedBldType === 'armycmd') {
                this.armyBuildingSlots(selectedPlayerBlds, place);   // Army Command Center
            } else if (sharedBldType === 'droidstation') {
                this.droidStationSlots(selectedPlayerBlds, place);   // owner request (V15): Droid Patrol Station
            } else if (sharedBldType === 'trainingcenter') {
                this.trainingCommandSlots(selectedPlayerBlds, place);   // owner request (V15 additions): Training Center
            } else if (sharedBldType === 'armory') {
                // V11.4: the Armory's research moved into the Technology Tree screen (tech-tree.js) — every upgrade that
                // used to be a button here is a node there, with the same cost, effect and completion state
                const tp = this.techProgress();
                slots[0] = {
                    icon: 'tech_tree', label: 'TECH TREE', hotkey: 'T',
                    title: 'Open the Technology Tree',
                    cost: `${tp.done}/${tp.total} technologies researched${tp.available ? ` · ${tp.available} available` : ''}`,
                    desc: 'Opens the research screen: inspect every technology, its cost, effect and prerequisites, and research the ones that are available. All Armory upgrades are found there.',
                    active: !!this.techOpen,
                    action: () => this.openTechTree()
                };
            }
        }

        if (!hasMobile && !selectedPlayerBlds.length) this.droidCommandSlots(selected, place);   // owner request (V15): a droid only leads to its station
        // Update 10.1 fix: a wall carrying a turret offers SELECT TURRET (clicking the spot always selects the wall);
        // the mounted turret offers the way back to its wall
        if (singleBld && singleBld.type === 'wall' && singleBld.mountedTurret && !hasMobile) {
            const tur = this.getEntityById(singleBld.mountedTurret);
            if (tur) slots[0] = {
                icon: 'select_turret', label: 'SELECT TURRET', hotkey: 'T',
                title: 'Select the Wall-Mounted Turret', cost: `${tur.name} · HP ${Math.ceil(tur.hp)}/${tur.maxHp}${tur.underConstruction ? ' (BLUEPRINT)' : ''}`,
                desc: 'Selects the turret sitting on top of this wall section (its belt, reload state and dismantle option).',
                action: () => { this.selectedIds.clear(); this.selectedIds.add(tur.id); sfx.playRadioAck('select'); this.updateSelectionUI(); }
            };
        }
        if (singleBld && singleBld.type === 'turret' && singleBld.mountedOn && !hasMobile) {
            const wl = this.getEntityById(singleBld.mountedOn);
            if (wl) slots[0] = {
                icon: 'select_wall', label: 'SELECT WALL', hotkey: 'T',
                title: 'Select the Wall Under This Turret', cost: `${wl.name} · HP ${Math.ceil(wl.hp)}/${wl.maxHp}`,
                desc: 'Selects the wall section this turret is mounted on.',
                action: () => { this.selectedIds.clear(); this.selectedIds.add(wl.id); sfx.playRadioAck('select'); this.updateSelectionUI(); }
            };
        }

        // V11.3: a mixed selection of walls AND gates still offers the shared upgrade / repair commands
        if (!sharedBldType && !hasEngineer && !hasMobile && selectedPlayerBlds.length > 1 && selectedPlayerBlds.every(b => (b.type === 'wall' || b.type === 'gate') && !b.underConstruction)) {
            slots[1] = this.fortUpgradeSlot(selectedPlayerBlds, ` (x${selectedPlayerBlds.length})`);
            slots[2] = this.fortRepairSlot(selectedPlayerBlds);
        }

        // Update 4: damaged finished buildings selected -> call a mechanic
        const damagedBlds = selectedPlayerBlds.filter(b => this.isRepairable(b));
        if (damagedBlds.length > 0 && !hasEngineer) {
            const anyMech = this.entities.some(e => e.faction === 'player' && e.type === 'mechanic');
            place(10, {
                icon: 'call_mechanic', label: 'CALL MECHANIC', hotkey: 'I',
                title: 'Call Mechanic to Repair',
                cost: anyMech ? `${damagedBlds.length} damaged structure(s)` : 'No Combat Mechanic available',
                desc: 'Send the nearest Combat Mechanic to repair the selected damaged building(s).',
                disabled: !anyMech,
                action: () => this.callMechanicsForSelected()
            });
        }

        const dismantlable = selectedPlayerBlds.filter(b => b.type !== 'hq');
        if (dismantlable.length > 0 && !hasEngineer && !hasMobile) {
            // V13 fix: finished structures are taken down by engineers on site; when everything selected is already
            // marked, the same button cancels the dismantling
            const allMarked = dismantlable.every(b => b.dismantle && !b.underConstruction);
            const anyEng = this.entities.some(e => e.faction === 'player' && e.type === 'engineer');
            slots[11] = allMarked ? {
                icon: 'close',
                label: 'CANCEL DISMANTLE',
                hotkey: 'X',
                title: `Cancel Dismantling${dismantlable.length > 1 ? ` (x${dismantlable.length})` : ''}`,
                cost: 'Progress is lost · nothing is refunded until a structure comes down',
                desc: 'Stops the engineers taking the selected structure(s) down; the structures stay as they are and keep working.',
                action: () => this.cancelDismantle(dismantlable.map(b => b.id))
            } : {
                icon: 'dismantle',
                label: 'DISMANTLE',
                hotkey: 'X',
                title: `Dismantle Structure${dismantlable.length > 1 ? ` (x${dismantlable.length})` : ''}`,
                cost: dismantlable.some(b => b.underConstruction) ? 'Blueprints are cancelled at once (refund up to 100%) · finished structures: engineers, 60%' : `Combat Engineers take it down on site · refunds 60% Scrap & Fuel${anyEng ? '' : ' · NO ENGINEER YET'}`,
                desc: 'Marks the selected finished structure(s) for dismantling: Combat Engineers walk there and take them down over time (more engineers work faster); the 60% salvage is paid into the covering storage network when a structure comes down. An unfinished blueprint is cancelled at once (an untouched one refunds everything) and its engineers are released.',
                action: () => this.requestDismantle()   // V13: confirmation (Settings → Confirm Building Dismantling)
            };
        }

        // V13: HAVOC Marines (stimulant, remove equipment, Obliteration) and soldiers carrying a HAVOC box (equip) —
        // placed last so they always take free slots and never displace an existing command
        if (hasMobile) this.rocketTruckCommandSlots(selected, place);   // Rocket truck update: AUTO ATTACK [N] / FIRE SALVO [F]
        if (hasMobile) this.mortarCommandSlots(selected, place, slots);         // Towed mortar: fire control on the piece, HITCH / UNHITCH on tow vehicles
        if (hasMobile) this.strikeJetCommandSlots(selected, place);      // Strike Aircraft: GUN RUN [G] / ROCKET STRIKE [T]
        if (hasMobile) this.bomberCommandSlots(selected, place);   // V13: altitude / Auto Drop / Drop Bomb / Target Location
        if (hasMobile) this.havocCommandSlots(selected, place);
        if (hasMobile) this.commanderCommandSlots(selected, place);   // owner request (V15): Field Commander RALLY [G]
        if (hasMobile) this.riotCommandSlots(selected, place);   // owner request (V15): SHIELD WALL / JOIN / RANKS / ADD TROOPS / AUTO JOIN
        if (hasMobile) this.armyCommandSlots(selected, place);   // Army Command Center: RESTOCK [0]
        if (hasMobile) this.protectCommandSlots(selected, place);   // V15: PROTECT UNIT [B] (placed late: it never takes an established key)
        this.convoyCommandSlots(selected, place);   // owner request (contracts update 2): STOP / FOLLOW / DRIVE ON of a selected contract convoy
        this.railCommandSlots(selected, place);   // V14: trains, stations, signals
        { const ch = selected.filter(e => e.category === 'vehicle' && e.faction === 'player' && e.type === 'chinook' && !e._removed); if (ch.length && ch.length === selected.length) this.heliRailSlots(ch, place); }   // V14 (track layer): Supply Chinook TRACK / SUPPLY MODE

        const tooltip = document.getElementById('cmd-tooltip');
        // V11.3: commands that want the same slot never overwrite each other (place() above)
        // two commands of a mixed selection may want the same key (helicopter LAND / engineer WATCHTOWER, both O): the
        // first keeps it, the other gets a free letter — never W A S D (camera), Q (cancel) or J (intel)
        const taken = new Set(slots.filter(s => s && s.hotkey).map(s => s.hotkey)), seenKeys = new Set();
        for (const s of slots) {
            if (!s || !s.hotkey) continue;
            if (seenKeys.has(s.hotkey)) {
                const free = [...'EFCVXZRTGBYHNUMKLOPI0[];,./\'`'].find(k => !taken.has(k)) || null;   // (0 [ ] ; , . / \' ` once every letter is taken — V15: 1-9 select squads, - / = zoom; V15 balance: , and . are the supply buildings, so \' and ` follow)
                if (typeof s.cost === 'string') s.cost = s.cost.replace('Hotkey: ' + s.hotkey, free ? 'Hotkey: ' + free : 'No hotkey');
                s.hotkey = free;
                if (free) taken.add(free);
            }
            if (s.hotkey) seenKeys.add(s.hotkey);
        }
        // V11.5: the right-side ACTION PANEL lists every command in exactly two columns and scrolls when they do not
        // fit — no empty filler buttons. Movement & control (stop, hold, pursue, strict) come first, then the
        // selection's own actions in their usual order (transport, abilities, items, construction, upgrades…).
        const order = [0, 1, 13, 14];
        for (let i = 0; i < slots.length; i++) if (!order.includes(i)) order.push(i);
        const live = order.map(i => slots[i]).filter(Boolean);
        const panel = document.getElementById('action-panel');
        if (panel) panel.classList.toggle('idle', live.length === 0);
        const cnt = document.getElementById('action-count');
        if (cnt) cnt.textContent = live.length ? String(live.length) : '';
        for (const slot of live) {
            const btn = document.createElement('button');
            // V11.6: pixel-art action button — `slot.icon` is a UI_ICONS key (ui-icons.js); its category gives the accent
            // colour; `slot.cooldown` (0..1 remaining) shades the icon plate; `slot.cat` may override the category
            const cd = Math.max(0, Math.min(1, +slot.cooldown || 0));
            btn.className = 'cmd-btn px-btn' + (slot.active ? ' active' : '') + (slot.disabled ? ' disabled' : '') + (cd > 0 ? ' cooldown' : '');
            btn.dataset.cat = uiIconCat(slot.icon, slot.cat);
            if (cd > 0) btn.style.setProperty('--cd', (cd * 100).toFixed(1) + '%');
            if (slot.hotkey && !'WASDQ'.includes(slot.hotkey)) btn.dataset.hotkey = slot.hotkey;   // V11.3: Q never binds a command
            btn.innerHTML = `<span class="cmd-icon">${uiIconHTML(slot.icon)}${slot.hotkey ? `<span class="cmd-hotkey">${slot.hotkey}</span>` : ''}</span><span class="cmd-label">${slot.label}</span>`;
            btn.addEventListener('click', () => {
                if (!slot.disabled && slot.action) slot.action();
            });
            btn.addEventListener('mouseenter', (e) => {
                document.getElementById('tt-title').textContent = slot.title;
                document.getElementById('tt-cost').textContent = typeof slot.cost === 'function' ? slot.cost() : slot.cost;   // V11.4: live lines (cooldowns)
                document.getElementById('tt-desc').textContent = slot.desc;
                tooltip.style.display = 'block';
                // V11.5: shown beside the action panel (never on top of the buttons)
                const r = btn.getBoundingClientRect(), pr = panel ? panel.getBoundingClientRect() : r;
                tooltip.style.left = Math.max(6, Math.min(window.innerWidth - 290, pr.left - 290)) + 'px';
                tooltip.style.top = Math.max(10, Math.min(window.innerHeight - tooltip.offsetHeight - 10, r.top - 10)) + 'px';
            });
            btn.addEventListener('mouseleave', () => {
                tooltip.style.display = 'none';
            });
            grid.appendChild(btn);
        }
        grid.scrollTop = keepScroll;
    },

    // ---- V11.3: shared command-slot builders --------------------------------------------------------------------
    // UPGRADE [U] for walls / gates (one tier per section per click, lowest first; gates have their own price list)
    fortUpgradeSlot(sections, countBadge = '') {
        const upgradable = sections.filter(w => (w.tier || 0) < this.fortUpgradeTable(w.type).length);
        const lowest = upgradable.length ? Math.min(...upgradable.map(w => w.tier || 0)) : 3;
        const cheapest = upgradable.filter(w => (w.tier || 0) === lowest).sort((a, b) => this.fortUpgradeTable(a.type)[lowest].scrap - this.fortUpgradeTable(b.type)[lowest].scrap)[0] || null;
        const next = cheapest ? this.fortUpgradeTable(cheapest.type)[lowest] : null;
        const tot = upgradable.reduce((a, w) => { const c = this.fortUpgradeTable(w.type)[w.tier || 0]; a.s += c.scrap; a.f += c.fuel; return a; }, { s: 0, f: 0 });
        const gates = sections.filter(w => w.type === 'gate').length;
        const what = gates === sections.length ? 'GATE' : (gates ? 'WALL / GATE' : 'WALL');
        return {
            icon: next ? 'upgrade' : 'max_tier', label: next ? `UPGRADE ${what}${countBadge}` : 'MAX TIER (3)', hotkey: 'U',
            title: next ? `${what.charAt(0) + what.slice(1).toLowerCase()} Upgrade — tier ${lowest + 1}: ${next.name}` : 'Sections at maximum tier',
            cost: next ? `${next.scrap} Scrap${next.fuel ? `, ${next.fuel} Fuel` : ''} per section (all selected: ${tot.s} Scrap${tot.f ? `, ${tot.f} Fuel` : ''})` : 'Armoured plating — 8x base health',
            desc: 'Each tier doubles a section\'s maximum health (tier 1 x2, tier 2 x4, tier 3 x8 with armoured plating sprites). Walls and gates have their own price lists. Tiers are bought in order, one per section per click; the damage proportion is kept (no free repair). Applies to every selected finished section as far as resources allow.',
            disabled: !next || !this.canPayAnywhere(next.scrap, next.fuel),
            action: () => this.upgradeWalls(sections)
        };
    },

    // REPAIR [Y] for damaged walls / gates: paid, instant, scales with the missing health and the tier
    // V11.4: unavailable (greyed out, with the reason) while every damaged section is on its 3-minute cooldown or has
    // enemies within the danger radius; the tooltip line is computed when it is shown, so the countdown is current
    fortRepairSlot(sections) {
        const sum = this.fortRepairSummary(sections);
        const n = sum.damaged.length, nReady = sum.ready.length;
        const line = () => {
            const s = this.fortRepairSummary(sections);
            if (!s.damaged.length) return 'Nothing to repair';
            const extra = `${s.ready.length && s.cooling.length ? ` · ${s.cooling.length} on cooldown (${this.formatClock(s.soonest)})` : ''}${s.ready.length && s.danger.length ? ` · ${s.danger.length} blocked by nearby enemies` : ''}`;
            return s.ready.length ? `${s.text} (${FORT_REPAIR.scrapPer1000} Scrap per 1000 HP, more per tier)${extra}` : s.text + '.';
        };
        return {
            icon: sum.state === 'cooldown' ? 'cooldown' : (sum.state === 'enemies' ? 'warning' : 'repair_wall'),
            cooldown: sum.state === 'cooldown' ? sum.soonest / FORT_REPAIR.cooldown : 0,
            label: sum.state === 'cooldown' ? `REPAIR ${this.formatClock(sum.soonest)}` : (sum.state === 'enemies' ? 'ENEMIES NEAR' : (nReady ? `REPAIR${nReady > 1 ? ` (x${nReady})` : ''}` : 'REPAIR')), hotkey: 'Y',
            title: sum.state === 'cooldown' ? 'Repair on cooldown' : (sum.state === 'enemies' ? 'Cannot repair while enemies are nearby' : (n ? `Repair ${nReady} damaged section(s)` : 'Repair (sections at full health)')),
            cost: line,
            desc: `Pays Scrap (and a little Fuel) to restore the selected damaged wall / gate sections to full health at once — most damaged first, as far as resources allow. Each section can be repaired once every ${Math.round(FORT_REPAIR.cooldown / 60)} minutes, and not while an enemy is within ${Math.round(FORT_REPAIR.dangerRadius / TILE_SIZE)} tiles of it (on either side, seen or not). Never above the maximum, tiers and mounted turrets untouched; destroyed sections must be rebuilt by an engineer. (Combat Mechanics still repair for free, slowly.)`,
            disabled: sum.state !== 'ready',
            action: () => this.repairFortifications(sections)
        };
    },

    // UPGRADE [U] for a tiered structure type (Medic Tent, Howitzer, Barracks Housing) — `benefit(up, b)` describes the
    // next tier, `now(b)` the current state shown when maxed out
    upgradeSlot(blds, type, label, benefit, now) {
        const list = blds.filter(b => b.type === type && !b.underConstruction);
        const nexts = list.map(b => this.nextUpgradeFor(b)).filter(Boolean).sort((a, b) => a.tier - b.tier);
        const next = nexts[0] || null;
        const maxTier = (this.upgradeTableFor(type) || []).length;
        const badge = list.length > 1 ? ` (x${list.length})` : '';
        return {
            icon: next ? 'upgrade' : 'max_tier', label: next ? `UPGRADE${badge}` : `MAX TIER (${maxTier})`, hotkey: 'U',
            title: next ? `${label} upgrade — tier ${next.tier}: ${next.name}` : `${label} at maximum tier`,
            cost: next ? `${next.scrap} Scrap${next.fuel ? `, ${next.fuel} Fuel` : ''}${nexts.length > 1 ? ` each (${nexts.length} structures)` : ''} · now: ${now(list[0])}` : `Now: ${now(list[0])}`,
            desc: (next ? benefit(next, list[0]) + ' ' : '') + 'Tiers are bought in order, one per structure per click; the upgrade is kept in saves.',
            disabled: !next || !this.canPayAnywhere(next.scrap, next.fuel),
            action: () => type === 'medictent' ? this.upgradeMedicTents(list) : (type === 'artillery' ? this.upgradeArtillery(list) : (type === 'storage' ? this.upgradeStorage(list) : (type === 'supplydepot' ? this.buyStructureTier(list, 'supplydepot', (b) => this.structureTierApply(b), 'SUPPLY DEPOT') : this.upgradeHousing(list))))
        };
    }
});
