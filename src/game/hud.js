'use strict';
// HUD readouts, selection panel, live status, radio, intel toggle, win / loss
defineGameMethods({
    toggleIntel() {
        if (!this.running) return;
        this.showIntel = !this.showIntel;
        const btn = document.getElementById('btn-intel');
        if (btn) setPixelLabel(btn, this.showIntel ? 'INTEL [J]' : 'INTEL: OFF', 'intel');
        sfx.playRadioAck('select');
        const open = this.survivorIntel.filter(s => s.status === 'unknown' || s.status === 'confirmed').length;
        this.showRadio(this.showIntel ? `📡 SURVIVOR INTEL OVERLAY ON — ${open} ACTIVE SIGNAL(S). ZONES ARE ESTIMATES.` : '📡 SURVIVOR INTEL OVERLAY HIDDEN.');
    },

    // V13 fix: production tooltips — population is one base-wide pool (no storage range), say so when it is the blocker
    popLimitNote(pop) {
        if (this.popUsed + pop <= this.popMax) return '';
        return `COMMAND LIMIT (${this.popUsed}/${this.popMax} POP): population is shared by the whole base — build Barracks Housing [C] anywhere, it does not need to be near this building or a storage depot. `;
    },

    updateHUDReadouts() {
        // V13 (resource storage): the total OWNED — every storage node plus Resource Mode trucks and materials engineers carry
        const tot = this.resTotals();
        document.getElementById('ui-scrap').textContent = this.infiniteResources ? '∞' : Math.floor(tot.scrap);
        document.getElementById('ui-fuel').textContent = this.infiniteResources ? '∞' : Math.floor(tot.fuel);
        // V13 fix: "SCRAP: 100/2000" — out of the total storage capacity (HQ + every finished depot)
        const cap = this.resCapacity();
        document.getElementById('ui-scrap-cap').textContent = this.infiniteResources ? '' : '/' + Math.floor(cap.scrap);
        document.getElementById('ui-fuel-cap').textContent = this.infiniteResources ? '' : '/' + Math.floor(cap.fuel);
        document.getElementById('ui-pop').textContent = `${this.popUsed}/${this.cheatOn('infinitePop') ? '∞' : this.popMax}`;
        this.refreshRadWarning();   // V14 fix: radiation zone warning (location + time left) until every zone is gone
        this.refreshImportantNotes();   // Random events: the important notifications (signature-gated)
        this.refreshEnvHud();           // owner request: weather & time of day (top left)
        this.refreshNotices();          // Notifications: envelopes + the open letter (signature-gated)
        document.getElementById('ui-survivors').textContent = this.survivorsRescued;

        const reclaimedCount = this.districts.filter(d => d.status === 'reclaimed').length;
        document.getElementById('ui-districts').textContent = `${reclaimedCount}/${this.districts.length}`;

        const hivesLeft = this.entities.filter(e => e.category === 'hive' && !e.biomass && !e.biomassNode).length;   // (Story: the biomass is not a hive objective)
        document.getElementById('ui-hives').textContent = hivesLeft;

        const mins = Math.floor(this.surgeTimer / 60);
        const secs = Math.floor(this.surgeTimer % 60);
        document.getElementById('ui-surge').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

        if (this.selectedIds.size === 1) {
            const [id] = this.selectedIds;
            const ent = this.entities.find(e => e.id === id);
            if (ent && ent.maxHp) {
                document.getElementById('hp-bar-inner').style.width = `${Math.max(0, (ent.hp / ent.maxHp) * 100)}%`;
            }
            if (ent && ent.category === 'building' && ent.queue && ent.queue.length > 0) {
                const item = ent.queue[0];
                document.getElementById('queue-progress-fill').style.width = `${(item.progress / item.totalTime) * 100}%`;
            }
        }

        // Update 3: live infection / medic / survivor status without rebuilding the panel every frame
        this.refreshLiveStatus();
        this.refreshItemStatus();   // V11.4: item cooldown text
        const sig = this.computeCommandGridSignature();
        if (sig !== this.lastGridSig) {
            this.lastGridSig = sig;
            this.updateCommandGrid();
        }
    },

    refreshLiveStatus() {
        const live = document.getElementById('sel-live');
        if (!live || this.selectedIds.size !== 1) return;
        const [id] = this.selectedIds;
        const ent = this.entities.find(e => e.id === id);
        if (!ent) return;
        const parts = [];
        if (ent.underConstruction) {
            const pct = Math.floor((ent.buildProgress / ent.buildTime) * 100);
            const n = ent.workerCount || 0;
            if (n > 0) {
                const left = Math.ceil((ent.buildTime - ent.buildProgress) / this.constructionRate(n));
                parts.push(`<span style="color:#f2cc60">🏗 CONSTRUCTION ${pct}% — ${left}s LEFT · ${n} ENGINEER${n > 1 ? 'S' : ''} WORKING (x${this.constructionRate(n).toFixed(2)})</span>`);
            } else {
                parts.push(`<span style="color:#56d4dd">🏗 BLUEPRINT ${pct}% — ${ent.matJob ? 'WAITING FOR ITS MATERIALS' : 'AWAITING ENGINEER (SELECT ONE & RIGHT-CLICK THE SITE)'}</span>`);
            }
        }
        // V13 fix: structure being taken down by engineers
        if (ent.dismantle && !ent.underConstruction && ent.category === 'building') {
            const D = ent.dismantle, pct = D.t > 0 ? Math.floor(Math.min(1, (D.p || 0) / D.t) * 100) : 0, n = ent.dWorkerCount || 0;
            if (n > 0) parts.push(`<span style="color:#ffa657">⛏ DISMANTLING ${pct}% — ${Math.ceil((D.t - (D.p || 0)) / this.constructionRate(n))}s LEFT · ${n} ENGINEER${n > 1 ? 'S' : ''} WORKING</span>`);
            else parts.push(`<span style="color:#d29922">⛏ MARKED FOR DISMANTLING ${pct}% — ${this.dismantleAssigned(ent) ? 'ENGINEER ON THE WAY' : 'AWAITING AN ENGINEER'} · CANCEL [X]</span>`);
        }
        parts.push(...this.vetStatusParts(ent), ...this.moraleStatusParts(ent), ...this.commanderStatusParts(ent), ...this.trainingStatusParts(ent));   // + Training Center (owner request, V15 additions)   // + Field Commander (owner request, V15)   // Veterancy & morale: rank / XP / skill, morale state
        parts.push(...this.riotStatusParts(ent));    // owner request (V15): shield wall
        parts.push(...this.droidStatusParts(ent));   // owner request (V15): Droid Patrol Station & droids
        parts.push(...this.empStatusParts(ent));     // random event EMP BURST
        parts.push(...this.worldStatusParts(ent));   // V14 (world update): ruins of the old base, rooftop position, survivor groups
        parts.push(...this.resStatusParts(ent));
        parts.push(...this.supplyStoreStatusParts(ent), ...this.restStatusParts(ent));   // owner request (V15): supply stores, troops resting in Barracks Housing
        parts.push(...this.armyStatusParts(ent));   // Army Command Center: the army this unit belongs to / every army
        parts.push(...this.trackLayerStatusParts(ent));   // V14 (track layer): rails aboard / job
        parts.push(...this.prisonerStatusParts(ent));     // V14 (prisoners): captives / pens
        parts.push(...this.rocketTruckStatusParts(ent));   // rocket truck update: AUTO ATTACK state, FIRE SALVO progress
        parts.push(...this.mortarStatusParts(ent));        // towed mortar: towed / setting up / mission / barrage (and the tow vehicle)
        parts.push(...this.strikeJetStatusParts(ent));     // Strike Aircraft: gun run / rocket strike progress
        parts.push(...this.railStatusParts(ent));   // V14: train mode / destination / transfers / waiting reasons   // V13 (resource storage): storage / network / delivery / carry / truck cargo
        if (ent.infected) {
            parts.push(`<span style="color:#a6e22e">☣ INFECTED — TURNS IN ${Math.ceil(ent.infectionTimer)}s (MEDIC CAN CURE)</span>`);
        }
        // Update 5: ammunition per type, fuel, food — Update 10: loaded magazine vs reserve, reload state
        // V13: a HAVOC Marine lists role, belt shield, each weapon slot (magazine · reserve), stimulant, Obliteration
        if (ent.havoc) {
            parts.push(...this.havocStatusParts(ent));
        } else if (ent.type === 'bomber' && ent.category === 'vehicle' && ent.faction === 'player') {
            parts.push(...this.bomberStatusParts(ent));   // V13: payload, loaded / max, altitude, Auto Drop (+ vision / exposure in DETAILS)
        } else if (ent.ammoMax && Object.keys(ent.ammoMax).length > 0) {
            const ammoTxt = Object.keys(ent.ammoMax).map(t => {
                const cur = Math.floor(ent.ammo[t]), mx = ent.ammoMax[t];
                const col = cur <= 0 ? '#f85149' : (cur / mx < 0.25 ? '#ffa657' : '#c9d1d9');
                let mag = '';
                if (t === ent.ammoType && ent.magSize) mag = ` [${ent.magSingle ? (ent.reloading > 0 ? 'LOADING' : 'LOADED') : `MAG ${Math.floor(ent.mag || 0)}/${ent.magSize}`}${!ent.magSingle && ent.reloading > 0 ? ` · RELOADING ${ent.reloading.toFixed(1)}s` : ''} · RES ${Math.max(0, cur - Math.floor(ent.mag || 0))}]`;
                else if (ent.secondary && t === ent.secondary.ammoType && ent.secMagSize) mag = ` [MAG ${Math.floor(ent.secMag || 0)}/${ent.secMagSize}${ent.secReloading > 0 ? ' · RELOADING' : ''}]`;
                return `<span style="color:${col}">${AMMO_DEFS[t].short}: ${cur}/${mx}${mag}</span>`;
            }).join(' ');
            parts.push(`<span>🔫 ${ammoTxt}</span>`);
        } else if (ent.magSize && ent.category === 'building') {
            parts.push(`<span style="color:${ent.reloading > 0 ? '#ffa657' : '#c9d1d9'}">🔫 BELT ${Math.floor(ent.mag || 0)}/${ent.magSize}${ent.reloading > 0 ? ` · RELOADING ${ent.reloading.toFixed(1)}s` : ''}${ent.mountedOn ? ' · WALL-MOUNTED' : ''}</span>`);
        }
        // Update 10: combat stance, strict target, queue, wall position
        if ((ent.category === 'unit' || ent.category === 'vehicle') && ent.faction === 'player' && !ent.unarmed) {
            parts.push(`<span class="xd" style="color:${ent.autoPursue ? '#ffa657' : '#8b949e'}">${ent.autoPursue ? '🏃 AUTO PURSUE ON' : '🧍 HOLDS GROUND (PURSUE OFF)'}</span>`);
            if (ent.strictTargetId) {
                const st = this.getEntityById(ent.strictTargetId);
                parts.push(`<span style="color:#ff7b72">🎯 STRICT TARGET: ${st ? st.name.toUpperCase() : '—'}</span>`);
            }
        }
        // Formation System Revamp: forming up in a custom formation / the slot's stance once there
        if ((ent.category === 'unit' || ent.category === 'vehicle') && ent.faction === 'player') parts.push(...this.formationStatusParts(ent), ...this.protectStatusParts(ent), ...this.heliGrabStatusParts(ent));   // V15: + PROTECT UNIT
        // V14 fix: radiation sickness (losing health inside a radiation zone)
        if (this.radiationSick(ent)) {
            const z = this.radZoneAt(ent.x, ent.y);
            parts.push(`<span style="color:#d7ff6a">☢ RADIATION −${this.radiationDps(ent).toFixed(1)} HP/s</span>`);
            if (z) parts.push(`<span class="xd" style="color:#d7ff6a">☢ INSIDE A RADIATION ZONE (${this.formatClock(z.t)} LEFT) — LOSING HEALTH, MOVE OUT OF THE ZONE</span>`);
            else if (this.inNjSector(ent.x, ent.y)) parts.push(`<span class="xd" style="color:#d7ff6a">☢ RADIOACTIVE TERRITORY (NEW JERSEY SECTOR) — SLOW HEALTH LOSS WHILE ON THE ISLAND; MEDICS AND MEDIC TENTS HEAL IT</span>`);   // V14 (New Jersey Sector)
        }
        parts.push(...this.radProtectStatusParts(ent));   // Fabrication update: hazmat suit / installed Rad Protection Equipment
        // V11: radio operator status & item errands
        if ((ent.category === 'unit' || ent.category === 'vehicle') && this.hasRadioEquipped(ent)) parts.push('<span class="cmp" style="color:#7ee787">📻 RADIO OPERATOR</span>', `<span class="xd" style="color:#7ee787">📻 RADIO OPERATOR — OBSERVES ${Math.round(this.entityVision(ent))} PX (${Math.round(this.entityVision(ent) / TILE_SIZE)} TILES) FOR FIRE MISSIONS</span>`);
        if (ent.state === 'pickup') parts.push('<span style="color:#d2a8ff">🎒 MOVING TO PICK UP AN ITEM</span>');
        if (ent.state === 'storeitem') parts.push('<span style="color:#d2a8ff">🏭 DELIVERING AN ITEM TO HQ</span>');
        if (ent.state === 'install') { const v = this.getEntityById(ent.targetId), ir = this.getItem(ent.installItemId), idf = this.itemDef(ir); parts.push(`<span style="color:#79c0ff">🔧 INSTALLING ${idf ? 'THE ' + idf.name.toUpperCase() : 'A RADIO'} ON ${v ? v.name.toUpperCase() : 'A VEHICLE'}</span>`); }
        if (ent.orders && ent.orders.length) parts.push(`<span style="color:#56d4dd">⏭ ${ent.orders.length} QUEUED ORDER${ent.orders.length > 1 ? 'S' : ''}</span>`);
        if (ent.onWall) parts.push('<span class="cmp" style="color:#d4bc90">🧱 ON WALL</span>', '<span class="xd" style="color:#d4bc90">🧱 ON WALL — ELEVATED (+15% RANGE, FIRES OVER WALLS)</span>');
        if (ent.state === 'build' && ent.targetId) {
            const b = this.getEntityById(ent.targetId);
            if (b) parts.push(`<span style="color:#f2cc60">🏗 ${ent.building ? 'BUILDING' : 'EN ROUTE TO'} ${b.name.toUpperCase()} (${Math.floor((b.buildProgress / b.buildTime) * 100)}%)</span>`);
        }
        if (ent.state === 'dismantle' && ent.targetId) {   // V13 fix
            const b = this.getEntityById(ent.targetId);
            if (b && b.dismantle) parts.push(`<span style="color:#ffa657">⛏ ${ent.dismantling ? 'DISMANTLING' : 'EN ROUTE TO DISMANTLE'} ${b.name.toUpperCase()} (${Math.floor(Math.min(1, (b.dismantle.p || 0) / (b.dismantle.t || 1)) * 100)}%)</span>`);
        }
        if (ent.type === 'fooddelivery') parts.push(`<span style="color:#f2cc60">🍖 ${this.fdStatusText(ent)}</span>`);
        // V11.4: paid repair of a wall / gate — cost, the section's own cooldown, or the enemy restriction (live)
        if ((ent.type === 'wall' || ent.type === 'gate') && ent.category === 'building' && ent.faction === 'player' && !ent.underConstruction) {
            const st = this.fortRepairStatus(ent, true);
            if (st.why === 'cooldown') parts.push(`<span style="color:#ffa657">⏳ REPAIR AVAILABLE IN ${this.formatClock(st.remain)}</span>`);
            else if (st.why === 'enemies') parts.push('<span style="color:#ff7b72">⚠ CANNOT REPAIR WHILE ENEMIES ARE NEARBY</span>');
            else if (st.cost.missing > 0) parts.push(`<span style="color:#79c0ff">🔩 REPAIR [Y]: ${st.cost.scrap} SCRAP${st.cost.fuel ? `, ${st.cost.fuel} FUEL` : ''} FOR +${Math.round(st.cost.missing)} HP${st.why === 'funds' ? ' (NOT ENOUGH RESOURCES)' : (st.why === 'nostorage' ? ' (NO STORAGE CONNECTION)' : '')}</span>`);
        }
        if (ent.type === 'wall' && !ent.underConstruction) {
            const occ = this.validateWallOccupants(ent);
            parts.push(`<span class="xd" style="color:#d4bc90">🧱 POSITIONS ON TOP: ${occ}/${WALL_SLOTS}${ent.mountedTurret ? ' · TURRET MOUNTED' : ''} — RIGHT-CLICK WITH INFANTRY TO MAN IT</span>`);
        }
        if (ent.canFly && PLANE_TYPES.has(ent.type)) parts.push(`<span style="color:#a5d6ff">✈ ${ent.strike ? 'ATTACK RUN' : ent.state === 'attack' ? (ent.run === 'out' ? 'EGRESS — TURNING FOR ANOTHER PASS' : 'BOMBING RUN INBOUND') : (ent.state === 'move' ? 'EN ROUTE' : 'HOLDING PATTERN')} · ${Math.round(ent._fs || 0)} px/s</span>`);
        if (ent.fuelMax) {
            const fp = ent.fuel / ent.fuelMax;
            parts.push(`<span style="color:${fp <= 0 ? '#f85149' : (fp < 0.25 ? '#ffa657' : '#79c0ff')}">⛽ FUEL: ${Math.ceil(ent.fuel)}/${ent.fuelMax}${ent.fuel <= 0 ? (ent.isAir ? '' : ' — IMMOBILIZED') : ''}</span>`);
        } else if (ent.supply) {
            parts.push('<span class="xd" style="color:#8b949e">⛽ FUEL: EXEMPT (LOGISTICS)</span>');
        }
        if (ent.food !== undefined) {
            const f = Math.ceil(ent.food);
            parts.push(ent.food > 0
                ? `<span style="color:${f < 25 ? '#ffa657' : '#7ee787'}">🍖 FOOD: ${f}%</span>`
                : `<span style="color:#f85149">🍖 STARVING — DIES IN ${Math.ceil(STARVE_DEATH_TIME - ent.starveTimer)}s</span>`);
        }
        if (ent.canFly && HELI_TYPES.has(ent.type)) {
            parts.push(`<span style="color:#a5d6ff">✈ ${ent.landed ? 'LANDED' : (ent.flightTransition > 0 ? 'TRANSITIONING' : 'AIRBORNE')}</span>`);
        }
        if (ent.supply) {
            const used = this.cargoWeight(ent);
            const jobs = ent.jobs || [];
            parts.push(`<span style="color:#f2cc60">📦 SUPPLY ${this.fmtSupply(used)}/${this.fmtSupply(ent.cargoCapacity)}</span>`);   // V15: universal supply pool
            if (ent._hqAuto) parts.push('<span style="color:#f2cc60">🏭 RESTOCKING FROM STORED SUPPLY (AUTOMATIC)</span>');   // V11.3
            parts.push(`<span class="xd" style="color:#f2cc60">🤝 SERVING ${jobs.filter(j => j.kind === 'unit').length}/${SUPPLY_SLOTS.units} TROOPS · ${jobs.filter(j => j.kind === 'vehicle').length}/${SUPPLY_SLOTS.vehicles} VEHICLE${(ent.pending && ent.pending.length) ? ` · ${ent.pending.length} WAITING` : ''}</span>`);
        }
        if (ent.type === 'mechanic') {
            const tg = ent.state === 'repair' ? this.getEntityById(ent.targetId) : null;
            parts.push(tg
                ? `<span style="color:#79c0ff">🔧 ${ent.repairing ? 'REPAIRING' : 'EN ROUTE TO'} ${tg.name.toUpperCase()}: ${Math.ceil(tg.hp)}/${tg.maxHp} HP</span>`
                : (ent.zone ? (ent._zoneLocked ? '<span style="color:#79c0ff">🔧 REPAIR ZONE — LOCKED INSIDE IT, SERVICES EVERYTHING THERE</span>' : '<span style="color:#79c0ff">🔧 REPAIR ZONE SET — WALKING INTO IT</span>') : '<span class="cmp" style="color:#8b949e">🔧 IDLE</span><span class="xd" style="color:#8b949e">🔧 IDLE — AUTO-REPAIRS NEARBY DAMAGED EQUIPMENT (SET A REPAIR ZONE [Z])</span>'));
        }
        if (ent.type === 'medic') {
            const pt = ent.healTargetId ? this.getEntityById(ent.healTargetId) : null;
            parts.push(pt
                ? `<span style="color:#7ee787">✚ HEALING ${pt.name.toUpperCase()}: ${Math.ceil(pt.hp)}/${pt.maxHp} HP</span>`
                : '<span class="xd" style="color:#8b949e">✚ PASSIVE HEAL READY (NO INJURED NEARBY)</span>');
        }
        // V13: Airbase servicing of this aircraft (stored ones are not selectable; this is a helicopter landed on the pads)
        if (ent.category === 'vehicle' && AIRCRAFT_TYPES.has(ent.type)) { const sv = this.aircraftServiceStatus(ent); if (sv) parts.push(`<span style="color:#f2cc60">${sv}</span>`); }
        if (ent.treatMax) {
            const tl = ent.category === 'building' ? 'INFECTION TREATMENTS' : 'TREATMENTS';   // V13: Medic Tent cures
            parts.push(ent.treatCharges > 0
                ? `<span style="color:#7ee787">✚ ${tl}: ${ent.treatCharges}/${ent.treatMax}</span>`
                : `<span style="color:#d29922">✚ ${ent.category === 'building' ? 'TREATMENTS ' : ''}RECHARGING: ${Math.ceil(ent.treatCooldown)}s</span>`);
        }
        if (ent.isSurvivor && ent.faction === 'player') {
            const hq = this.entities.find(e => e.faction === 'player' && e.type === 'hq');
            const d = hq ? Math.hypot(hq.x - ent.x, hq.y - ent.y) : Infinity;
            parts.push(d <= SURVIVOR_RETURN_RANGE
                ? '<span style="color:#56d4dd">🏠 IN HQ RANGE — RETURN TO HQ [R] AVAILABLE</span>'
                : `<span style="color:#8b949e">🏠 TOO FAR FROM HQ (${Math.ceil((d - SURVIVOR_RETURN_RANGE) / TILE_SIZE)} BLOCKS OUT)</span>`);
        }
        const html = parts.join('&nbsp;&nbsp; ');
        if (live.innerHTML !== html) live.innerHTML = html;
        // Update 5: supply inventory list
        const inv = document.getElementById('supply-inv');
        if (inv) {
            if (ent.supply) {
                // V15: one universal supply pool — the chips show what it would still buy of each type (supply cost per
                // unit in the tooltip); the Airbase-only munitions (bombs / 30mm / Hydra) are not listed
                const free = this.supplyAvail(ent);
                const ih = `<span class="inv-chip sup-pool" title="Universal supply: pays for any ammunition, rations or fuel when handed over">SUPPLY ${this.fmtSupply(ent.sup || 0)}${ent.supRes > 0.5 ? ` (${this.fmtSupply(ent.supRes)} PROMISED)` : ''}</span>` +
                    AMMO_ORDER.filter(t => !AMMO_DEFS[t].noSupply).map(t => { const n = Math.floor((free + 1e-6) / AMMO_DEFS[t].supply); return `<span class="inv-chip xd${n > 0 ? '' : ' empty'}" title="${AMMO_DEFS[t].name}: ${AMMO_DEFS[t].supply} supply each">≈${n} ${AMMO_DEFS[t].short}</span>`; }).join('');
                if (inv.innerHTML !== ih) inv.innerHTML = ih;
                inv.style.display = 'flex';
            } else if (inv.style.display !== 'none') {
                inv.style.display = 'none';
            }
        }
    },

    // Rebuild the command grid only when something it displays actually changes
    computeCommandGridSignature() {
        if (this.selectedIds.size === 0) return '';
        const hq = this.entities.find(e => e.faction === 'player' && e.type === 'hq');
        let sig = '';
        for (const id of this.selectedIds) {
            const e = this.entityInList(id);   // Optimization pass: id map instead of a scan per selected unit
            if (!e) continue;
            if (e.isSurvivor && hq) sig += (Math.hypot(hq.x - e.x, hq.y - e.y) <= SURVIVOR_RETURN_RANGE ? 'R' : 'r') +
                (Math.hypot(hq.x - e.x, hq.y - e.y) > SURVIVOR_RETURN_RANGE ? Math.ceil((Math.hypot(hq.x - e.x, hq.y - e.y) - SURVIVOR_RETURN_RANGE) / TILE_SIZE) : '');
            if (e.treatMax) sig += 'm' + e.treatCharges + ':' + (e.treatCharges > 0 ? 0 : Math.ceil(e.treatCooldown));
            if (e.infected) sig += 'i';
            if (e.underConstruction) sig += 'u';
            if (e.category === 'vehicle' || e.category === 'building') sig += (e.hp < e.maxHp ? 'd' : '');
            // Update 10
            if (e.autoPursue) sig += 'P';
            if (e.strictTargetId) sig += 'S';
            if (e.formMove) sig += 'f'; else if (e.formEngage) sig += 'e'; else if (e.holdPosition) sig += 'h';   // Formation System Revamp
            if (e.zone) sig += 'Z' + (e.zone.rects ? e.zone.rects.length : 1);
            if (e.itemIds && e.itemIds.length) sig += 'i' + e.itemIds.length;
            if (e.landed) sig += 'L';
            if (e.mountedTurret) sig += 'T';
            // V11
            if (e.holdFire) sig += 'F';
            if (e.allowFF) sig += 'X';   // V14: Allow Friendly Fire
            if (e.bombardTarget) sig += 'b';
            if (e.category === 'building' && e.tier !== undefined) sig += 't' + (e.tier || 0);   // V11.2 walls, V11.3 gates / tents / batteries / housing
            // V11.4: the REPAIR button follows each section's cooldown / enemy restriction, the A-10 button its flare
            if (e.category === 'building' && (e.type === 'wall' || e.type === 'gate') && e.faction === 'player' && e.hp < e.maxHp) { const st = this.fortRepairStatus(e, true); sig += 'y' + st.why[0] + (st.why === 'cooldown' ? Math.ceil(st.remain) : ''); }
            if (e.itemIds && e.itemIds.length) for (const iid of e.itemIds) { const r = this.getItem(iid); if (r && r.type === 'airstrike') sig += 'a' + Math.ceil(this.airstrikeCooldown(r)); }
            if (e.category === 'vehicle' && e.passengers && e.passengers.length) for (const pe of this.passengerItemEntries(e)) if (pe.rec.type === 'airstrike') sig += 'a' + Math.ceil(this.airstrikeCooldown(pe.rec));
            if (e.rappelAll) sig += 'A';   // V11.3
            if (e.matJob) sig += 'J';      // V13 (resource storage): delivery pending
            if (e.dismantle) sig += 'D';   // V13 fix: marked for dismantling (DISMANTLE <-> CANCEL DISMANTLE)
            if (e.supply && e.faction === 'player') sig += this.supplyHolders().some(h => Math.hypot(h.x - e.x, h.y - e.y) <= this.supplyReach(h) + (e.radius || 0)) ? 'n' : 'f';   // owner request (V15): REFILL follows the nearest supply store
            if (e.supply) sig += 'c' + (e.cargoMode === 'resource' ? 'r' + (this.truckResLoad(e) >= 0.5 ? 1 : 0) + (this.truckResRoom(e) >= 0.5 ? 1 : 0) + (e.resMix || 'b')[0] : 's');
            sig += this.riotGridSig(e) + this.droidGridSig(e);   // owner request (V15): shield wall
            sig += this.havocGridSig(e);   // V13: HAVOC stimulant / Obliteration / equip state
            sig += this.commanderGridSig(e) + this.trainingGridSig(e) + this.restGridSig(e) + (e.type === 'supplyfactory' ? `|sf${(e.queue || []).length}` : '');   // + Training Center (owner request, V15 additions)   // owner request (V15): Field Commander RALLY cooldown
        }
        sig += this.armyGridSig() + !!(this.upgrades && this.upgrades.army1) + !!(this.upgrades && this.upgrades.droids);   // Army Command Center
        sig += '|' + !!(this.upgrades && this.upgrades.havoc) + ':' + this.havocCoresInHq().length;   // V13: HAVOC battalion unlock & cores in HQ
        sig += '|' + this.entities.some(e => e.faction === 'player' && e.type === 'mechanic');
        sig += '|' + this.entities.some(e => e.faction === 'player' && this.isMedicUnit(e) && e.treatCharges > 0);
        sig += this.railGridSig();   // V14
        return sig;
    },

    checkWinLossConditions() {
        const hqAlive = this.entities.some(e => e.category === 'building' && e.type === 'hq');
        const allReclaimed = this.districts.length > 0 && this.districts.every(d => d.status === 'reclaimed');

        // Update 10: a result screen that was dismissed with CONTINUE GAME is not shown again for the same condition
        if (!this.endShown) this.endShown = { defeat: false, victory: false };
        if (!hqAlive && !this.endShown.defeat) {
            this.showEndModal('defeat');
            document.getElementById('end-title').textContent = 'BATTERY PARK HQ FALLEN';
            document.getElementById('end-title').style.color = '#ff7b72';
            document.getElementById('end-sub').textContent = 'NEW YORK CITY LOST TO THE INFECTED HORDE';
            const reclaimed = this.districts.filter(d => d.status === 'reclaimed').length;
            document.getElementById('end-stats').innerHTML =
                `• Districts Reclaimed: <strong>${reclaimed}/${this.districts.length}</strong><br>` +
                `• Survival Time: <strong>${Math.floor(this.elapsedTime)}s</strong><br>` +
                `• Infected Eliminated: <strong>${this.kills}</strong><br>` +
                `• Survivors Rescued: <strong>${this.survivorsRescued}</strong> &bull; Bandits Neutralized: <strong>${this.mercKills}</strong>`;
        } else if (allReclaimed && !this.endShown.victory) {
            this.showEndModal('victory');
            document.getElementById('end-title').textContent = 'NEW YORK CITY RECLAIMED';
            document.getElementById('end-title').style.color = '#7ee787';
            document.getElementById('end-sub').textContent = 'ALL 6 CITY DISTRICTS & 7 HIVES LIBERATED';
            document.getElementById('end-stats').innerHTML =
                `• Operation Completion Time: <strong>${Math.floor(this.elapsedTime)}s</strong><br>` +
                `• Total Infected Eliminated: <strong>${this.kills}</strong><br>` +
                `• Survivors Rescued: <strong>${this.survivorsRescued}</strong> &bull; Bandits Neutralized: <strong>${this.mercKills}</strong><br>` +
                `• Remaining War Reserves: <strong>${Math.floor(this.scrap)} Scrap, ${Math.floor(this.fuel)} Fuel</strong>`;
        }
    },

    // V11.5: "TIER n/m" chip for the compact card (the full tier / upgrade line is a DETAILS line)
    tierChip(tier, max, extra = '') {
        return `<span class="cmp" style="color:#d4bc90">⬆ TIER ${tier}/${max}${extra ? ' · ' + extra : ''}</span>`;
    },

    // V11.5: compact group summary for a multi-selection — count, composition and the conditions worth acting on.
    // The cards below still select a single unit on click; the group's commands are in the action panel.
    renderGroupSummary(selected) {
        const counts = new Map();
        let worn = 0, hp = 0, hpMax = 0, infected = 0, dry = 0, hungry = 0, noFuel = 0, pax = 0;
        for (const u of selected) {
            const def = UNIT_DEFS[u.type] || VEHICLE_DEFS[u.type] || BUILDING_DEFS[u.type];
            const name = ((def && (def.shortLabel || def.name)) || u.name || u.type).toUpperCase();
            counts.set(name, (counts.get(name) || 0) + 1);
            if (u.maxHp) { hp += Math.max(0, u.hp); hpMax += u.maxHp; }
            if (u.infected) infected++;
            if (u.type === 'riot' && u.category === 'unit' && this.riotTired(u)) worn++;   // owner request (V15)
            if (u.ammoType && this.settings.ammo && !this.hasAmmo(u)) dry++;
            if (u.food !== undefined && u.food <= 0) hungry++;
            if (u.fuelMax && u.fuel <= 0) noFuel++;
            if (u.passengers) pax += u.passengers.length;
        }
        const army = this.armyOfUnits(selected), ac = army ? this.armyCount(army) : null;   // Army Command Center
        document.getElementById('sel-title').textContent = army ? `⚑ ${army.name}` : `${selected.length} SELECTED`;
        const comp = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ×${c}`).join(' · ');
        const warn = [];
        if (infected) warn.push(`<span style="color:#a6e22e">☣ ${infected} INFECTED</span>`);
        if (worn) warn.push(`<span style="color:#ff5a4f">💧 ${worn} EXHAUSTED</span>`);
        if (dry) warn.push(`<span style="color:#f85149">⊘ ${dry} OUT OF AMMO</span>`);
        if (hungry) warn.push(`<span style="color:#f85149">🍖 ${hungry} STARVING</span>`);
        if (noFuel) warn.push(`<span style="color:#f85149">⛽ ${noFuel} NO FUEL</span>`);
        document.getElementById('sel-stats').innerHTML =
            (army ? `<span style="color:${ac.n < ac.total ? '#ffa657' : '#7ee787'}">STRENGTH ${ac.n}/${ac.total}${ac.n < ac.total ? (army.fill ? ' · RAISING' : ' · RESTOCK [0]') : ''}</span>` : '') +
            (hpMax ? `<span>HP ${Math.round(hp / hpMax * 100)}%</span>` : '') +
            (pax ? `<span style="color:#f2cc60">${pax} EMBARKED</span>` : '') +
            warn.join('') +
            `<span style="color:#c9d1d9; flex-basis:100%">${comp}</span>`;
        document.getElementById('sel-desc').textContent = 'Click a card to inspect that unit on its own. The group\'s commands are listed in the action panel on the right.';
    },

    showRadio(msg) {
        const banner = document.getElementById('radio-banner');
        banner.textContent = msg;
        banner.classList.add('visible');
        this.radioTimer = 4.0;
    },

    // ========================================================================
    // 10. SELECTION UI & 4x3 COMMAND GRID
    // ========================================================================
    updateSelectionUI() {
        this.renderControlGroupsBar();
        if (this.armies && this.armies.length) this.syncFormationButtons();   // Army Command Center: the bar shows the selected army's formation
        const selected = this.entities.filter(e => this.selectedIds.has(e.id));
        const portraitBox = document.getElementById('portrait-box');
        const detailsBox = document.getElementById('details-box');
        const multiGrid = document.getElementById('multi-grid');
        const paxBay = document.getElementById('passenger-bay');
        const qCont = document.getElementById('queue-container');
        // V11.5: the card is hidden with nothing selected (the sector / survivor / mercenary status that used to fill it
        // lives on the Tactical Map now — refreshTacIntel in ops-intel.js)
        const selPanel = document.getElementById('selection-panel');
        if (selPanel) selPanel.classList.toggle('idle', selected.length === 0);

        paxBay.style.display = 'none';
        paxBay.innerHTML = '';
        qCont.style.display = 'none';
        const qList = document.getElementById('queue-list');   // V11.2
        if (qList) { qList.style.display = 'none'; qList.innerHTML = ''; }
        const sInv = document.getElementById('supply-inv');
        if (sInv) { sInv.style.display = 'none'; sInv.innerHTML = ''; }
        const iInv = document.getElementById('item-inv');   // V11: special item inventory / HQ storage panel
        if (iInv) { iInv.style.display = 'none'; iInv.innerHTML = ''; }

        if (selected.length === 0) {
            portraitBox.style.display = 'none';
            multiGrid.style.display = 'none';
            detailsBox.style.display = 'flex';
            document.getElementById('sel-title').textContent = 'NO SELECTION';
            document.getElementById('sel-stats').innerHTML = '';
            document.getElementById('sel-desc').textContent = '';
        } else if (selected.length === 1) {
            const ent = selected[0];
            portraitBox.style.display = 'flex';
            multiGrid.style.display = 'none';
            detailsBox.style.display = 'flex';

            const pctx = document.getElementById('portrait-canvas').getContext('2d');
            pctx.imageSmoothingEnabled = false;
            pctx.clearRect(0, 0, 56, 56);
            const spKey = ent.category === 'unit' ? this.getUnitSpriteKey(ent) :
                          (ent.category === 'vehicle' ? 'veh_' + ent.type :
                          (ent.category === 'building' ? (ent.type === 'gate' ? 'bld_gate_closed' : (ent.type === 'storage' ? this.storageSpriteKey(ent) : (ent.type === 'supplydepot' ? this.supplyDepotSpriteKey(ent) : 'bld_' + ent.type))) :
                          (ent.category === 'resdrop' ? 'res_drop' :
                          (ent.category === 'zombie' ? 'zombie_' + ent.type :
                          (ent.category === 'droid' ? 'droid_' + ent.lvl : ent.category === 'depot' ? 'depot_node' :
                          (ent.category === 'crate' ? 'crate' :
                          (ent.category === 'merc' ? 'merc_' + ent.type :
                          (ent.category === 'mercstruct' ? 'mstruct_' + ent.type :
                          (ent.category === 'survivor' ? this.getSurvivorSpriteKey(ent) :
                          (ent.category === 'shelter' ? (ent.opened ? 'shelter_open' : 'shelter_locked') :
                          (ent.category === 'fort' ? 'fort_barricade' : ent.type)))))))))));
            const spr = ent.category === 'item' ? this.itemSprite(ent.type) : SpriteBank[spKey];   // V11
            if (spr) pctx.drawImage(spr, 6, 6, 44, 44);

            const hpPct = ent.maxHp ? Math.max(0, (ent.hp / ent.maxHp) * 100) : 100;
            document.getElementById('hp-bar-inner').style.width = `${hpPct}%`;
            document.getElementById('sel-title').textContent = ent.name.toUpperCase();

            const railCard = this.railCardStats(ent);   // V14: trains, stations, signals, track
            if (railCard) {
                if (railCard.title) document.getElementById('sel-title').textContent = railCard.title.toUpperCase();
                document.getElementById('sel-stats').innerHTML = railCard.html;
                document.getElementById('sel-desc').textContent = railCard.desc;
                this.refreshLiveStatus();
            } else if (ent.category === 'unit') {
                document.getElementById('sel-stats').innerHTML =
                    `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                    (ent.unarmed ? '<span>UNARMED</span>' : (ent.havoc ? '' : `<span class="xd">DMG: ${Math.round(ent.damage * this.vetDmgMult(ent))}</span><span class="xd">RNG: ${ent.range}</span>`)) +
                    `<span id="sel-live"></span>`;
                document.getElementById('sel-desc').textContent = UNIT_DEFS[ent.type].desc;
                this.refreshLiveStatus();
                this.renderItemPanel(ent);   // V11
            } else if (ent.category === 'vehicle') {
                const capText = ent.capacity > 0 ? `PASSENGERS: ${this.passengerLoad(ent)}/${ent.capacity}${this.isTransportVehicle(ent) ? ' SEATS' : ''}` : 'PASSENGERS: 0/0 (TANK CREW)';
                document.getElementById('sel-stats').innerHTML =
                    `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                    (ent.unarmed || ent.supply ? '' : `<span class="xd">DMG: ${Math.round(ent.damage * this.vetDmgMult(ent))}</span>`) +
                    ((ent.capacity > 0 || !ent.supply) && !(ent.capacity <= 0 && (ent.type === 'mortar' || ent.type === 'strikejet')) ? `<span style="color:#f2cc60">${capText}</span>` : '') +   // towed mortar / Strike Aircraft: no crew line
                    (this.isPlayerHumvee(ent) ? this.humveeCardHtml(ent) : '') +   // Humvee crew update: gunner & combat mode
                    `<span id="sel-live"></span>`;
                document.getElementById('sel-desc').textContent = VEHICLE_DEFS[ent.type].desc + (ent.abandoned ? '' : '');
                this.refreshLiveStatus();
                this.renderItemPanel(ent);   // V11

                if (ent.passengers && ent.passengers.length > 0) {
                    paxBay.style.display = 'flex';
                    ent.passengers.forEach((p, idx) => {
                        const chip = document.createElement('span');
                        chip.className = 'pax-chip';
                        const seat = this.humveeSeatTag(ent, p);   // Humvee crew update: MG = roof gunner, TR / BL / BR = window
                        chip.textContent = (seat ? `[${seat}] ` : '') + (p.category === 'vehicle'
                            ? `🚙 ${(VEHICLE_DEFS[p.type] && VEHICLE_DEFS[p.type].shortLabel) || p.type.toUpperCase()} (${this.passengerSlots(p)}) ×`
                            : `${p.infected ? '☣' : ''}${(UNIT_DEFS[p.type] && UNIT_DEFS[p.type].shortLabel) || p.type.toUpperCase()} ×`);
                        chip.title = `Click to disembark ${p.name}` + (seat === 'MG' ? ' (roof .50 cal gunner)' : (seat ? ' (window gunner)' : ''));
                        chip.addEventListener('click', () => this.unloadSinglePassenger(ent, idx));
                        paxBay.appendChild(chip);
                    });
                }
            } else if (ent.category === 'droid') {   // owner request (V15): a patrol droid (view only)
                document.getElementById('sel-stats').innerHTML = `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span><span id="sel-live"></span>`;
                document.getElementById('sel-desc').textContent = 'Autonomous patrol droid. It takes no direct orders: numbers, patrol area and behaviour are set at its Droid Patrol Station.';
                this.refreshLiveStatus();
            } else if (ent.category === 'building' && ent.underConstruction) {
                document.getElementById('sel-stats').innerHTML =
                    `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span><span id="sel-live"></span>`;
                document.getElementById('sel-desc').textContent =
                    `Blueprint — not operational until Combat Engineers have built it. Engineers must walk to the site and stand next to it; more engineers build faster (with diminishing returns) and progress is kept if they leave. Dismantle [X] cancels it (refund up to 100%). ${BUILDING_DEFS[ent.type].desc}`;
                this.refreshLiveStatus();
            } else if (ent.category === 'building') {
                if (ent.type === 'collector') {
                    const ym = this.getCollectorYieldMult();
                    const mb = Math.min(0.5, this.rescued.mechanic * 0.10);   // V11.2: base x1.5, rescued mechanics on top
                    const bonusTxt = ` <span class="xd" style="color:#56d4dd">(x${COLLECTOR_YIELD_MULT} REFINING${mb > 0 ? `, +${Math.round(mb * 100)}% MECHANICS` : ''})</span>`;
                    document.getElementById('sel-stats').innerHTML =
                        `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                        `<span style="color:#f2cc60">TIER: LVL ${ent.level}/3</span>` +
                        `<span style="color:#7ee787">OUTPUT: +${Math.round(ent.scrapRate * ym)} SCRAP, +${Math.round(ent.fuelRate * ym)} FUEL / 5s${bonusTxt}</span>` +
                        `<span id="sel-live"></span>`;
                    document.getElementById('sel-desc').textContent = BUILDING_DEFS.collector.desc + ' V13: it only produces while connected to a storage network with room (Resource Storage Depot or the Command Center in range).';
                    this.refreshLiveStatus();
                } else if (ent.type === 'gate') {
                    const st = ent.manualGateState ? `MANUAL (${ent.manualGateState.toUpperCase()})` : (ent.isOpen ? 'AUTO-OPEN' : 'SEALED');
                    // V11.4: the repair line (cost / cooldown / enemies nearby) is part of the live status below
                    document.getElementById('sel-stats').innerHTML =
                        `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                        `<span style="color:${ent.isOpen ? '#3fb950' : '#d29922'}">GATE: ${st}</span>` +
                        this.tierChip(ent.tier || 0, GATE_UPGRADES.length) +
                        `<span class="xd" style="color:#d4bc90">🚧 TIER ${ent.tier || 0}/${GATE_UPGRADES.length}${(ent.tier || 0) >= GATE_UPGRADES.length ? ' — ARMOURED PLATING' : ` — UPGRADE [U]: ${GATE_UPGRADES[ent.tier || 0].name.toUpperCase()} (MAX HP x2)`}</span>` +
                        `<span id="sel-live"></span>`;
                    document.getElementById('sel-desc').textContent = BUILDING_DEFS.gate.desc;
                    this.refreshLiveStatus();
                } else if (ent.type === 'airbase') {
                    document.getElementById('sel-stats').innerHTML =
                        `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                        `<span style="color:#a5d6ff">🚁 HELIPADS: ${ent.storedHelis.length}/3</span>` +
                        `<span style="color:#a5d6ff">✈ RUNWAY: ${ent.storedPlanes.length}/3</span>`;
                    const list = ent.storedHelis.concat(ent.storedPlanes).map(a => `${VEHICLE_DEFS[a.type].shortLabel || a.type} ${Math.round(a.fuel / a.fuelMax * 100) || 100}%`).join(', ');
                    // V13: servicing status (fuel · ammunition · hull) of everything stored / landed on the pads
                    const svc = this.airbaseServiceList(ent);
                    const busy = svc.filter(a => this.aircraftServiceNeeds(a).any).length;
                    document.getElementById('sel-stats').innerHTML += `<span style="color:${busy ? '#f2cc60' : '#7ee787'}">🛠 ${busy ? `SERVICING ${busy} AIRCRAFT` : (svc.length ? 'ALL AIRCRAFT SERVICED' : 'SERVICE: LAND OR STORE AIRCRAFT')}</span>`;
                    document.getElementById('sel-desc').textContent = (list ? `STORED (fuel): ${list}. ` : 'No aircraft stored. ') + BUILDING_DEFS.airbase.desc;
                } else if (ent.type === 'artillery') {
                    // V11: fire mission / local bombardment / auto-defence / hold fire, plus both ranges
                    const fm = this.activeMissionFor(ent);
                    const mode = fm ? `FIRE MISSION FM${fm.id} — ${this.missionStatusText(fm)}` : (ent.bombardTarget ? (ent.bombardLoop ? 'LOCAL LOOP BARRAGE' : 'LOCAL SINGLE SALVO') : (ent.holdFire ? 'HOLD FIRE — MISSIONS ONLY' : 'AUTO-DEFENSE (LOCAL RANGE)'));
                    const as = this.artillerySpec(ent);   // V11.3
                    document.getElementById('sel-stats').innerHTML =
                        `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                        `<span style="color:#ffa657">MODE: ${mode}</span><span id="sel-live"></span>` +
                        this.tierChip(as.tier, ARTILLERY_UPGRADES.length, as.dual ? 'TWIN BARREL' : '') +
                        `<span class="xd" style="color:#f2cc60">⬆ TIER ${as.tier}/${ARTILLERY_UPGRADES.length}${as.dual ? ' — TWIN BARREL (ALTERNATING, x2 RATE)' : (as.tier ? ' — FIRE CONTROL' : '')} · DMG ${ent.damage} · ${ent.fireRate}s${as.dual ? ' PER BARREL' : ''} · DISPERSION x${as.dispersion.toFixed(2)}${as.tier < ARTILLERY_UPGRADES.length ? ` · UPGRADE [U]: ${ARTILLERY_UPGRADES[as.tier].name.toUpperCase()}` : ''}</span>` +
                        `<span class="xd" style="color:#ffb547">AUTO RANGE ${Math.round(this.artilleryAutoRange(ent) / TILE_SIZE)} TILES · FIRE MISSIONS: ANY RADIO-OBSERVED TARGET (DISPERSION GROWS SLIGHTLY WITH DISTANCE)</span>` +
                        `<span style="color:${ent.holdFire ? '#ff7b72' : '#8b949e'}">${ent.holdFire ? '🛑 HOLD FIRE ON' : '💣 HOLD FIRE OFF'}</span>` +
                        `<span style="color:${ent.allowFF ? '#ff7b72' : '#7ee787'}">${ent.allowFF ? '⚠ FRIENDLY FIRE: ON — FRIENDLIES AT RISK' : '🛡 FRIENDLY FIRE: OFF'}</span>`;   // V14
                    document.getElementById('sel-desc').textContent = BUILDING_DEFS.artillery.desc;
                    this.refreshLiveStatus();
                } else {
                    const ms = ent.type === 'medictent' ? this.medicTentSpec(ent) : null;
                    document.getElementById('sel-stats').innerHTML = `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                        (ent.type === 'watchtower' ? `<span class="xd" style="color:#79c0ff">👁 SIGHT RANGE: ${ent.vision} px</span>` : '') +
                        (ent.type === 'wall' ? this.tierChip(ent.tier || 0, WALL_UPGRADES.length) + `<span class="xd" style="color:#d4bc90">🧱 TIER ${ent.tier || 0}/${WALL_UPGRADES.length}${(ent.tier || 0) >= WALL_UPGRADES.length ? ' — ARMOURED PLATING' : ` — UPGRADE [U]: ${WALL_UPGRADES[ent.tier || 0].name.toUpperCase()} (MAX HP x2)`}</span>` : '') +   // V11.2
                        (ent.type === 'armory' ? `<span style="color:#7ee787">🔬 TECHNOLOGY: ${this.techProgress().done}/${this.techProgress().total} RESEARCHED — OPEN THE TECHNOLOGY TREE [T]</span>` : '') +   // V11.4
                        (ent.type === 'fabrication' ? this.fabCardHtml(ent) : '') +   // Fabrication update
                        (ms ? this.tierChip(ms.tier, MEDIC_TENT_UPGRADES.length, `${ms.slots} BEDS · TREATING ${(ent.healTargetIds || []).length}`) + `<span class="xd" style="color:#ff7b72">✚ TIER ${ms.tier}/${MEDIC_TENT_UPGRADES.length} · ${ms.slots} BEDS AT ${ms.rate} HP/s · TREATING ${(ent.healTargetIds || []).length}${ms.tier < MEDIC_TENT_UPGRADES.length ? ` · UPGRADE [U]: ${MEDIC_TENT_UPGRADES[ms.tier].name.toUpperCase()} (${MEDIC_TENT_UPGRADES[ms.tier].slots} BEDS, ${MEDIC_TENT_UPGRADES[ms.tier].rate} HP/s)` : ''}</span>` : '') +   // V11.3
                        (ent.type === 'housing' ? this.tierChip(ent.tier || 0, HOUSING_UPGRADES.length, `+${this.housingPopBonus(ent)} POP`) + `<span class="xd" style="color:#7ee787">👥 +${this.housingPopBonus(ent)} COMMAND POP · TIER ${ent.tier || 0}/${HOUSING_UPGRADES.length}${(ent.tier || 0) < HOUSING_UPGRADES.length ? ` · UPGRADE [U]: ${HOUSING_UPGRADES[ent.tier || 0].name.toUpperCase()} (+${HOUSING_UPGRADES[ent.tier || 0].pop})` : ''}</span>` : '') +   // V11.3
                        (ent.type === 'turret' ? (() => {   // V11.7: specialization (or the choice still open)
                            const ts = this.turretSpec(ent);
                            return ts ? `<span class="cmp" style="color:#f2cc60">⬆ ${ts.short}</span><span class="xd" style="color:#f2cc60">⬆ ${ts.name.toUpperCase()} — ${this.turretSpecStats(ent.spec)}</span>`
                                : `<span class="cmp" style="color:#8b949e">STANDARD</span><span class="xd" style="color:#8b949e">STANDARD TURRET — SPECIALIZE: NORMAL [N] / MINIGUN [M] / SNIPER [K] / LASER [L]</span>`;
                        })() : '') +
                        `<span id="sel-live"></span>`;
                    document.getElementById('sel-desc').textContent = (this.turretSpec(ent) || BUILDING_DEFS[ent.type]).desc;
                    this.refreshLiveStatus();
                    if (ent.type === 'hq' || ent.type === 'fabrication') this.renderItemPanel(ent);   // V11: Special Items Storage (Fabrication update: + the workshop's own storage)
                }

                if (ent.queue && ent.queue.length > 0) {
                    qCont.style.display = 'flex';
                    const item = ent.queue[0];
                    const itemDef = this.queueDefOf(item), itemName = itemDef ? itemDef.name : item.unitType;
                    document.getElementById('queue-label').textContent = `${item.isCraft ? 'FABRICATING' : (item.isArmy ? 'RAISING' : 'BUILDING')} ${itemName.toUpperCase()}`;   // Fabrication update
                    document.getElementById('queue-progress-fill').style.width = `${(item.progress / item.totalTime) * 100}%`;
                    document.getElementById('queue-count').textContent = `x${ent.queue.length}`;
                    // V11.2: one chip per pending order, each with a cancel button (refunds that order's cost)
                    if (qList) {
                        qList.style.display = 'flex';
                        ent.queue.forEach((q, i) => {
                            const d = this.queueDefOf(q);
                            const chip = document.createElement('span');
                            chip.className = 'q-chip' + (i === 0 ? ' first' : '');
                            chip.title = `${d ? d.name : q.unitType}${i === 0 ? ' — in production' : ' — waiting'} · ${q.isSupply && q.grad ? 'paid while it is made — cancel keeps the supply made so far, nothing to refund' : `cancel refunds ${d ? d.scrap : 0} Scrap${d && d.fuel ? ` + ${d.fuel} Fuel` : ''}`}`;   // owner request (V15 fixes): supply batches pay as they go
                            chip.innerHTML = `<span>${i + 1}. ${(d ? (d.shortLabel || d.name) : q.unitType).toUpperCase()}</span>`;
                            const x = document.createElement('span'); x.className = 'q-x'; x.textContent = '✕'; x.title = 'Cancel this order (cost refunded)';
                            x.addEventListener('click', (ev) => { ev.stopPropagation(); this.cancelQueuedProduction(ent, i); });
                            chip.appendChild(x);
                            qList.appendChild(chip);
                        });
                    }
                } else if (ent.type === 'silo' && ent.missileCooldown > 0) {
                    qCont.style.display = 'flex';
                    document.getElementById('queue-label').textContent = `SILO RELOADING (${Math.ceil(ent.missileCooldown)}s)`;
                    document.getElementById('queue-progress-fill').style.width = `${((ent.missileMaxCooldown - ent.missileCooldown) / ent.missileMaxCooldown) * 100}%`;
                    document.getElementById('queue-count').textContent = 'ARMING';
                }
            } else if ((ent.contractId || ent.relay) && this.applyContractCard(ent)) {
                // Contracts: convoy vehicles, the relay tower, the boss, stranded people, airdrop crates (contracts.js)
            } else if (ent.category === 'depot') {
                document.getElementById('sel-stats').innerHTML =
                    `<span style="color:#f2cc60">YIELD: +${Math.round(ent.scrapRate * this.getCollectorYieldMult())} SCRAP, +${Math.round(ent.fuelRate * this.getCollectorYieldMult())} FUEL / 5s (WITH A COLLECTOR)</span>` +
                    `<span>STATUS: ${ent.claimedBy ? 'CLAIMED' : 'UNCLAIMED'}</span>`;
                document.getElementById('sel-desc').textContent = 'Select a Combat Engineer and build a Resource Collector [R] (or right-click this depot) to automate urban resource extraction.';
            } else if (ent.category === 'item') {
                // V11: a special item lying in the world
                const rec = this.getItem(ent.itemId), def = this.itemDef(rec);
                document.getElementById('sel-stats').innerHTML = `<span style="color:#d2a8ff">${def ? def.icon + ' ' + def.category.toUpperCase() : 'SPECIAL ITEM'}</span><span>ON THE GROUND AT ${this.formatGrid(ent.x, ent.y)}</span>`;
                document.getElementById('sel-desc').textContent = (def ? def.desc + ' ' : '') + 'Right-click it with a compatible unit to pick it up — it arrives in the inventory unequipped.';
            } else if (ent.category === 'resdrop') {
                // V13 (resource storage): salvage on the ground
                document.getElementById('sel-stats').innerHTML = `<span style="color:#f2cc60">SALVAGE: ${Math.round(ent.res.scrap)} SCRAP, ${Math.round(ent.res.fuel)} OIL</span><span>AT ${this.formatGrid(ent.x, ent.y)}</span>`;
                document.getElementById('sel-desc').textContent = 'Scrap and Oil spilled by a destroyed depot, truck or engineer (or a refund that found no room). Not part of your stock until a supply truck in RESOURCE MODE recovers it: select the truck and right-click the salvage.';
            } else if (ent.category === 'crate') {
                document.getElementById('sel-stats').innerHTML = `<span style="color:#f2cc60">+${ent.scrapValue} SCRAP, +${ent.fuelValue} FUEL</span>`;
                document.getElementById('sel-desc').textContent = 'Right-click with any unit to scavenge these emergency CEDA military supplies.';
            } else if (ent.category === 'hive') {
                const dist = this.getDistrictAtWorld(ent.x, ent.y);
                document.getElementById('sel-stats').innerHTML =
                    `<span style="color:#ff7b72">HIVE BIOMASS HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                    `<span style="color:#ffa657">DISTRICT: ${dist ? dist.name.toUpperCase() : (this.mapDef || MAP_DEFS.manhattan).city}</span>` +
                    this.biomassStatusParts(ent).join('');   // Story (biomass)
                document.getElementById('sel-desc').textContent = ent.desc || 'Mutated zombie hive nest. Destroy all hives and clear hostiles to reclaim this district.';
            } else if (ent.category === 'merc') {
                const camp = this.mercCamps.find(c => c.id === ent.campId);
                document.getElementById('sel-stats').innerHTML =
                    `<span style="color:#ff7b72">HOSTILE HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                    `<span>DMG: ${ent.damage}</span><span>RNG: ${ent.range}</span>` +
                    `<span style="color:#ffa657">GANG: ${camp ? camp.name.toUpperCase() : 'UNKNOWN'}</span>`;
                document.getElementById('sel-desc').textContent = 'Hostile mercenary bandit. Defends its gang\'s territory and opens fire on your forces, the infected and civilian survivors alike.';
            } else if (ent.category === 'mercstruct' && ent.samSite) {   // V14 (New Jersey Sector)
                const tgt = ent.lockId ? this.getEntityById(ent.lockId) : null;
                document.getElementById('sel-stats').innerHTML =
                    `<span style="color:#ff7b72">SAM SITE: INVULNERABLE</span>` +
                    `<span>COVERS: ALL NEW JERSEY AIRSPACE</span>` +
                    `<span style="color:${tgt ? '#ff7b72' : '#8b949e'}">${tgt ? `TRACKING ${(tgt.name || tgt.type).toUpperCase()} · LOCK ${Math.round((ent.lockT / SAM.lockTime) * 100)}%` : 'SEARCHING'}</span>` +
                    (ent.reloadT > 0 ? `<span>RELOADING ${Math.ceil(ent.reloadT)}s</span>` : '<span>LOADED</span>');
                document.getElementById('sel-desc').textContent = 'Automated surface-to-air missile site of the abandoned base, still active. The network covers the WHOLE New Jersey island and the water around it: any aircraft there — at any altitude, flying or landed — is locked within seconds and shot down by one missile, and no aircraft can land, drop troops, resupply, fire or bomb inside that airspace. The sites are invulnerable: nothing can destroy them, so the island can only be reached on the ground, over the GW and Riverside bridges.';
            } else if (ent.category === 'mercstruct') {
                const camp = this.mercCamps.find(c => c.id === ent.campId);
                const lootTxt = (ent.type === 'bunker' && camp) ? `<span style="color:#f2cc60">STOCKPILE: +${camp.lootScrap} SCRAP, +${camp.lootFuel} FUEL</span>` : '';
                document.getElementById('sel-stats').innerHTML =
                    `<span style="color:#ff7b72">STRUCTURE HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                    `<span style="color:#ffa657">GANG: ${camp ? camp.name.toUpperCase() : 'UNKNOWN'}</span>` + lootTxt;
                document.getElementById('sel-desc').textContent = MERC_STRUCT_DEFS[ent.type].desc;
            } else if (ent.category === 'survivor') {
                const def = SURVIVOR_DEFS[ent.type];
                const status = 'HOLDING OUTPOST';
                document.getElementById('sel-stats').innerHTML =
                    `<span style="color:#56d4dd">HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                    `<span style="color:#a5f3fc">STATUS: ${status}</span>` +
                    (ent.armed ? `<span>ARMED: DMG ${ent.damage}</span>` : '<span>UNARMED</span>');
                document.getElementById('sel-desc').textContent =
                    `Armed survivors holding out. Move any of your units close to this outpost to make contact — the whole group then joins your command as controllable units. Rescue bonus (via RETURN TO HQ): ${def.bonusDesc}`;
            } else if (ent.category === 'shelter') {
                document.getElementById('sel-stats').innerHTML = ent.opened
                    ? `<span style="color:#8b949e">STATUS: BREACHED & CLEARED</span>`
                    : `<span style="color:#56d4dd">STATUS: LOCKED — MUFFLED VOICES INSIDE</span>` +
                      `<span style="color:#f2cc60">BREACH: ${Math.floor((ent.unlockProgress / ent.unlockTime) * 100)}%</span>`;
                document.getElementById('sel-desc').textContent = ent.opened
                    ? `${ent.label}. Everyone inside has left the shelter.`
                    : `${ent.label}. Civilians are barricaded inside. Right-click this door with any ground unit — it will move next to the door and unlock it (${ent.unlockTime}s).`;
            } else if (ent.category === 'fort') {
                const op = this.outposts.find(o => o.id === ent.outpostId);
                document.getElementById('sel-stats').innerHTML =
                    `<span style="color:#56d4dd">HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` +
                    `<span>OUTPOST: ${op ? op.name.toUpperCase() : 'SURVIVOR OUTPOST'}</span>`;
                document.getElementById('sel-desc').textContent = 'Improvised barricade built by armed survivors. Shields the outpost from infected assaults.';
            } else {
                document.getElementById('sel-stats').innerHTML = `<span style="color:#ff7b72">HOSTILE HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>`;
                document.getElementById('sel-desc').textContent = 'Infected urban hostile occupying New York City.';
            }
        } else {
            portraitBox.style.display = 'none';
            detailsBox.style.display = 'flex';   // V11.5: group summary above the unit cards
            multiGrid.style.display = 'grid';
            multiGrid.innerHTML = '';
            this.renderGroupSummary(selected);

            selected.forEach(u => {
                const card = document.createElement('div');
                card.className = 'multi-unit-card';
                const hpPct = u.maxHp ? Math.max(0, (u.hp / u.maxHp) * 100) : 100;
                const badge = u.category === 'vehicle' && u.capacity > 0 ? ` ${this.passengerLoad(u)}/${u.capacity}` :
                              (u.category === 'building' && u.queue && u.queue.length > 0 ? ` Q:${u.queue.length}` : '');
                card.innerHTML = `
                    <span style="font-size:12px; color:${u.infected ? '#a6e22e' : (u.panic ? '#ff7b72' : '#fff')};">${this.vetRanked(u) ? this.vetBadgeHTML(this.vetOf(u).lv, 'vet-mini') : ''}${u.panic ? '!' : ''}${u.infected ? '☣' : ''}${(UNIT_DEFS[u.type] && UNIT_DEFS[u.type].shortLabel) || u.type.slice(0, 4).toUpperCase()}${badge}${u.treatMax ? (u.treatCharges > 0 ? ` T${u.treatCharges}` : ' CD') : ''}${(u.ammoType && this.settings.ammo && !this.hasAmmo(u)) ? ' ⊘' : ''}${(u.food !== undefined && u.food <= 0) ? ' 🍖' : ''}${(u.fuelMax && u.fuel <= 0) ? ' ⛽' : ''}</span>
                    <div class="multi-unit-hp"><div class="multi-unit-hp-fill" style="width:${hpPct}%"></div></div>
                `;
                card.addEventListener('click', () => {
                    this.selectedIds.clear();
                    this.selectedIds.add(u.id);
                    this.updateSelectionUI();
                });
                multiGrid.appendChild(card);
            });
        }

        this.updateCommandGrid();
    },

    // V13: FPS READOUT (Settings → Show FPS, ON by default). Counts REAL rendered frames (requestAnimationFrame
    // timestamps — not simulation ticks, which are capped at 50 ms) and rewrites the text twice a second only when the
    // number changed. With the setting OFF the element is hidden and nothing is written.
    tickFps(ts) {
        if (!Number.isFinite(ts)) return;
        if (!this._fps) { this._fps = { t0: ts, n: 0, shown: -1, el: null }; return; }   // the first timestamp only starts the clock
        const f = this._fps;
        f.n++;
        const span = ts - f.t0;
        if (span < 500) return;
        const fps = Math.round((f.n * 1000) / span);
        f.t0 = ts; f.n = 0;
        f.value = fps;
        if (!this.settings || this.settings.showFps === false) return;
        const el = f.el || (f.el = document.getElementById('fps-meter'));
        if (!el || fps === f.shown) return;
        f.shown = fps;
        el.textContent = 'FPS ' + fps;
        el.classList.toggle('low', fps < 45 && fps >= 25);
        el.classList.toggle('bad', fps < 25);
    },

    applyFpsSetting() {
        const el = document.getElementById('fps-meter');
        if (!el) return;
        const on = !this.settings || this.settings.showFps !== false;
        el.classList.toggle('off', !on);
        if (on && this._fps && this._fps.value) { this._fps.shown = this._fps.value; el.textContent = 'FPS ' + this._fps.value; }
    }
});
