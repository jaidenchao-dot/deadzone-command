'use strict';
// Building placement, construction timers, production queues, upgrades, building updates, population & resources
defineGameMethods({
    // Update 4: Infinite resources — the real stockpile is saved and restored when switched off
    // V13 (resource storage): the real stockpile lives in the storage nodes and is simply left untouched while the cheat
    // is on (every payment check / withdrawal short-circuits), so switching it off restores exactly what was stored
    toggleInfiniteResources() {
        this.infiniteResources = !this.infiniteResources;
        this.resBump();
        this.syncInfiniteUI();   // Update 10.1: lives in the cheat menu now
        sfx.playRadioAck('select');
        this.showRadio(this.infiniteResources ? '∞ INFINITE RESOURCES ENABLED — SCRAP & FUEL UNLIMITED.' : '∞ INFINITE RESOURCES DISABLED — NORMAL ECONOMY RESTORED.');
        this.updateHUDReadouts();
        this.updateSelectionUI();
    },

    applyInfiniteResources() {
        // V13 (resource storage): nothing to do — Infinite Resources no longer overwrites the stockpile (see toggleInfiniteResources)
    },

    // ========================================================================
    // 8. BASE BUILDING, DRAGGABLE WALLS, UPGRADES, ARTILLERY & MISSILES
    // ========================================================================
    findNearestFreeDepot(wx, wy, maxDist = 56) {
        let best = null;
        let bestDist = maxDist;
        for (const ent of this.entities) {
            if (ent.category === 'depot' && !ent.claimedBy) {
                const d = Math.hypot(ent.x - wx, ent.y - wy);
                if (d < bestDist) {
                    bestDist = d;
                    best = ent;
                }
            }
        }
        return best;
    },

    // Update 10: `mountWall` — a turret may sit on top of a finished, empty wall section (overlap rules don't apply)
    canPlaceBuildingAt(type, sx, sy, mountWall = null) {
        const def = BUILDING_DEFS[type];
        const half = (def.size * TILE_SIZE) / 2;
        if (sx - half < 128 || sx + half > MAP_WIDTH - 128 || sy - half < 64 || sy + half > MAP_HEIGHT - 128) {
            return false;
        }
        if (type === 'turret' && mountWall) {
            return this.isMountableWall(mountWall) && this.validateWallOccupants(mountWall) === 0 && Math.hypot(mountWall.x - sx, mountWall.y - sy) < 4;
        }

        if (def.requiresTech && !(this.upgrades && this.upgrades[def.requiresTech])) return false;   // Army Command Center: Organized Army I first
        if (type === 'airbase' && this.samDenied(sx, sy)) return false;   // V14 fix: no aircraft start inside SAM-defended New Jersey airspace
        if (def.requiresDepot) {
            const dep = this.findNearestFreeDepot(sx, sy, 20);
            return !!dep;
        }

        const cMin = Math.floor((sx - half + 4) / TILE_SIZE);
        const cMax = Math.floor((sx + half - 4) / TILE_SIZE);
        const rMin = Math.floor((sy - half + 4) / TILE_SIZE);
        const rMax = Math.floor((sy + half - 4) / TILE_SIZE);

        for (let r = rMin; r <= rMax; r++) {
            for (let c = cMin; c <= cMax; c++) {
                if (!this.fog[r] || (this.fog[r][c] === 0 && !this.cheatOn('noFog'))) return false;
                if (this.blockedGrid[r] && this.blockedGrid[r][c]) return false;
                if (!this.bridgeBuildAllowed(c, r)) return false;   // V11.2: nothing past the midpoint of a bridge
                if (this._bioCells && this.biomassBlocksTile(c, r)) return false;   // Story (biomass): nothing is built on the creep
            }
        }

        // V14: nothing but railway pieces goes on a track tile (track, platforms, train gates, modules)
        if (!this.isRailPiece(type)) {
            for (let r = rMin; r <= rMax; r++) for (let c = cMin; c <= cMax; c++) { const rt = this.railTile(c, r); if (rt && (rt.rail || rt.st || rt.gate)) return false; }
        }
        for (const ent of this.entities) {
            if (ent.railFlat) continue;   // V14: track pieces are checked per tile above
            if (ent.category === 'building' || ent.category === 'hive' || ent.category === 'depot' ||
                ent.category === 'mercstruct' || ent.category === 'fort' || ent.category === 'shelter') {
                const minDist = half + ent.radius - 4;
                if (Math.hypot(ent.x - sx, ent.y - sy) < minDist) return false;
            }
        }
        return true;
    },

    // Update 10: places a BLUEPRINT and sends the selected engineers to build it (`queue` = Shift: keep placing,
    // and append the site to the engineers' queues). Without an engineer selected the nearest free one is assigned.
    tryPlaceBuilding(wx, wy, queue = false) {
        const type = this.buildPlacementType;
        if (!type) return;
        const def = BUILDING_DEFS[type];

        let sx = (type === 'wall' || type === 'gate')
            ? Math.floor(wx / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2
            : Math.round(wx / 16) * 16;
        let sy = (type === 'wall' || type === 'gate')
            ? Math.floor(wy / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2
            : Math.round(wy / 16) * 16;

        // Update 10: a turret dropped on a finished wall section becomes a wall-mounted turret
        let mountWall = null;
        if (type === 'turret') {
            mountWall = this.findMountableWallAt(wx, wy);
            if (mountWall) { sx = mountWall.x; sy = mountWall.y; }
        }

        let targetDepot = null;
        if (def.requiresDepot) {
            targetDepot = this.findNearestFreeDepot(wx, wy, 56);
            if (!targetDepot) {
                this.showRadio('RESOURCE COLLECTORS MUST BE PLACED ON AN UNCLAIMED SUPPLY DEPOT.');
                sfx.playRadioAck('alert');
                return;
            }
            sx = targetDepot.x;
            sy = targetDepot.y;
        }

        if (!this.canPlaceBuildingAt(type, sx, sy, mountWall)) {
            if (type === 'airbase' && this.samDenied(sx, sy)) { this.showRadio('AIRBASE REFUSED — NEW JERSEY AIRSPACE IS SAM-DEFENDED. DESTROY EVERY SAM SITE FIRST.'); sfx.playRadioAck('alert'); return; }   // V14 fix
            this.showRadio(mountWall ? 'THAT WALL SECTION IS OCCUPIED — TURRETS NEED AN EMPTY FINISHED SECTION.' : 'INVALID BUILD LOCATION — OBSTRUCTED BY CITY STRUCTURE OR UNEXPLORED.');
            sfx.playRadioAck('alert');
            return;
        }

        // V13 (resource storage): paid from the storage network covering the site, otherwise an engineer delivers the
        // materials from wherever they are stored (the blueprint waits for them); nothing affordable -> refused
        const pay = this.planSitePayment(sx, sy, def.scrap, def.fuel, def.size * TILE_SIZE / 2);
        if (!pay.mode) {
            this.showRadio(pay.why === 'noeng' ? 'NO ENGINEER AVAILABLE TO DELIVER THE MATERIALS — THE SITE IS OUTSIDE THE STORAGE NETWORK.' : 'INSUFFICIENT SCRAP OR OIL FOR CONSTRUCTION (CONNECTED NETWORK AND DELIVERABLE STOCK).');
            sfx.playRadioAck('alert');
            return;
        }
        if (pay.mode === 'direct') this.spendAt({ x: sx, y: sy }, def.scrap, def.fuel);
        const bld = this.createBuilding(type, sx, sy, true, this.placementRotation);
        this.startConstruction(bld);
        if (pay.mode === 'deliver') this.payOrDeliver(bld, def.scrap, def.fuel, 'build', null, {});
        if (mountWall) { bld.mountedOn = mountWall.id; bld.elevated = true; mountWall.mountedTurret = bld.id; }

        if (targetDepot) {
            bld.depotId = targetDepot.id;
            bld.scrapRate = targetDepot.scrapRate;
            bld.fuelRate = targetDepot.fuelRate;
            targetDepot.claimedBy = bld.id;
            if (targetDepot.rich) bld.oilRig = true;   // V14 (New Jersey Sector): an Oil Rig on a rich deposit (same collector rules & storage networks)
        }

        this.spawnImpactParticles(sx, sy, '#8b949e', 14);
        sfx.playRadioAck('build');
        sfx.playConstruction();

        // Update 10.1: INSTANT BUILD cheat — the blueprint is finished on the spot, no engineer is dispatched
        // V13 (resource storage): ... unless its materials still have to be delivered: it completes when they arrive
        if (this.cheatOn('instantBuild') && !bld.matJob) {
            this.completeConstruction(bld, true);
            this.showRadio(`🛠 INSTANT BUILD: ${def.name.toUpperCase()} COMPLETED IMMEDIATELY.`);
            if (type !== 'wall' && type !== 'gate' && !queue) {
                this.buildPlacementType = null;
                this.updateRotateButtonUI();
            }
            this.recalcPopulation();
            this.updateSelectionUI();
            return;
        }

        // Update 10: who builds it
        const engs = this.getSelectedMobileForces().filter(u => u.type === 'engineer');
        if (engs.length > 0) {
            this.issueOrders(engs, { kind: 'build', bldId: bld.id }, queue);
            this.showRadio(`🏗 BLUEPRINT PLACED: ${def.name.toUpperCase()} — ${engs.length} ENGINEER(S) ${queue ? 'QUEUED' : 'MOVING TO BUILD IT'} (${def.buildTime || 0}s OF WORK)${bld.matJob ? ' · ENGINEER DELIVERY REQUIRED' : ''}.`);
        } else {
            const e = this.autoAssignEngineer(bld);
            this.showRadio(e ? `🏗 BLUEPRINT PLACED: ${def.name.toUpperCase()} — ${e.name.toUpperCase()} DISPATCHED TO BUILD IT.`
                             : `🏗 BLUEPRINT PLACED: ${def.name.toUpperCase()} — NO ENGINEER AVAILABLE. SELECT ONE AND RIGHT-CLICK THE SITE.`);
        }

        if (type !== 'wall' && type !== 'gate' && !queue) {
            this.buildPlacementType = null;
            this.updateRotateButtonUI();
        }
        this.recalcPopulation();
        this.updateSelectionUI();
    },

    // Update 10: horizontal, vertical or L-shaped drag (bends get a corner piece); orientation follows the drag
    updateDragBuildLine(wx, wy) {
        if (!this.dragBuildStart) return;
        const type = this.buildPlacementType;
        if (type === 'rail') {   // V14: track drags follow the tile grid (L-shaped)
            this._railDrag = this.railDragTiles(this._railDragStart.c, this._railDragStart.r, Math.floor(wx / TILE_SIZE), Math.floor(wy / TILE_SIZE));
            this.dragBuildTiles = this._railDrag.map(p => ({ x: p.c * TILE_SIZE + 16, y: p.r * TILE_SIZE + 16 }));
            return;
        }
        if (type !== 'wall' && type !== 'gate') {
            // V11: a row of same-size structures (spacing = footprint), straight or L-shaped like a wall drag
            this.dragBuildTiles = this.dragBuildPathSized(this.dragBuildStart, Math.round(wx / 16) * 16, Math.round(wy / 16) * 16, BUILDING_DEFS[type].size || 1);
            return;
        }
        const endX = Math.floor(wx / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2;
        const endY = Math.floor(wy / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2;
        this.dragBuildTiles = this.dragBuildPath(this.dragBuildStart, endX, endY);
    },

    // V11: positions for a drag of `size`-tile structures (first at the start point, then every size*TILE px along the
    // major axis, bending once into the minor axis); at most 16 per drag
    dragBuildPathSized(start, endX, endY, size) {
        const step = Math.max(1, size) * TILE_SIZE;
        const dx = endX - start.x, dy = endY - start.y;
        const nx = Math.round(Math.abs(dx) / step), ny = Math.round(Math.abs(dy) / step);
        const sx = dx >= 0 ? step : -step, sy = dy >= 0 ? step : -step;
        const horizFirst = nx >= ny;
        const major = Math.min(15, horizFirst ? nx : ny);
        const minor = (horizFirst ? ny : nx) >= 1 ? Math.min(15 - major, horizFirst ? ny : nx) : 0;
        const pts = [{ x: start.x, y: start.y }];
        let x = start.x, y = start.y;
        for (let i = 0; i < major; i++) { if (horizFirst) x += sx; else y += sy; pts.push({ x, y }); }
        for (let i = 0; i < minor; i++) { if (horizFirst) y += sy; else x += sx; pts.push({ x, y }); }
        return pts;
    },

    // Update 10: every segment is a blueprint; the selected engineers build them in order (nearest end first)
    commitDragBuildLine(queue = false) {
        const type = this.buildPlacementType;
        if (!type || this.dragBuildTiles.length === 0) return;
        if (type === 'rail') { this.commitRailDrag(this._railDrag, queue); this._railDrag = null; return; }   // V14 (placement stays active, like walls)
        const def = BUILDING_DEFS[type];
        const generic = type !== 'wall' && type !== 'gate';
        // V11: a non-wall drag of one = the classic single placement (depot snapping, wall mounting, messages)
        if (generic && this.dragBuildTiles.length === 1) {
            const st = this.dragBuildStart || this.dragBuildTiles[0];
            this.tryPlaceBuilding(st.clickX !== undefined ? st.clickX : st.x, st.clickY !== undefined ? st.clickY : st.y, queue);
            return;
        }
        let builtCount = 0;
        const placed = [];
        const dragged = this.dragBuildTiles.length > 1;
        const batch = {};   // V13 (resource storage): the sections needing a delivery share one engineer delivery

        for (const tile of this.dragBuildTiles) {
            // V11: a turret in the row lands on a finished wall section when one is under it
            const mountWall = (generic && type === 'turret') ? this.findMountableWallAt(tile.x, tile.y) : null;
            const px = mountWall ? mountWall.x : tile.x, py = mountWall ? mountWall.y : tile.y;
            if (this.canPlaceBuildingAt(type, px, py, mountWall)) {
                const pay = this.planSitePayment(px, py, def.scrap, def.fuel, def.size * TILE_SIZE / 2);
                if (!pay.mode) break;   // nothing left to pay with (network or delivery)
                if (pay.mode === 'direct') this.spendAt({ x: px, y: py }, def.scrap, def.fuel);
                // a dragged gate / wall takes the drag direction; a single click keeps the manual [R] rotation
                let rot = this.placementRotation;
                if (!generic && dragged && tile.orient === 'v') rot = 1;
                else if (!generic && dragged && tile.orient === 'h') rot = 0;
                const b = this.createBuilding(type, px, py, true, rot);
                if (type === 'wall') b.orient = tile.orient === 'v' ? 'v' : 'h';
                if (mountWall) { b.mountedOn = mountWall.id; b.elevated = true; mountWall.mountedTurret = b.id; }
                this.startConstruction(b);
                if (pay.mode === 'deliver') this.payOrDeliver(b, def.scrap, def.fuel, 'build', null, batch);
                if (this.cheatOn('instantBuild') && !b.matJob) this.completeConstruction(b, true);   // Update 10.1 (V13: delivered sites complete on arrival)
                placed.push(b);
                builtCount++;
            }
        }

        if (builtCount > 0 && this.cheatOn('instantBuild') && !placed.some(b => b.matJob)) {
            sfx.playRadioAck('build');
            this.showRadio(`🛠 INSTANT BUILD: ${builtCount}x ${def.name.toUpperCase()} COMPLETED IMMEDIATELY.`);
            this._navCheckT = 0;
            this.updateSelectionUI();
        } else if (builtCount > 0) {
            const engs = this.getSelectedMobileForces().filter(u => u.type === 'engineer');
            if (engs.length > 0) {
                const cx = engs.reduce((a, e) => a + e.x, 0) / engs.length, cy = engs.reduce((a, e) => a + e.y, 0) / engs.length;
                const first = placed[0], last = placed[placed.length - 1];
                if (Math.hypot(last.x - cx, last.y - cy) < Math.hypot(first.x - cx, first.y - cy)) placed.reverse();
                this.issueOrderList(engs, placed.map(b => ({ kind: 'build', bldId: b.id })), queue);
            } else {
                this.autoAssignEngineer(placed[0]);
                if (placed.length > 1) {
                    const e = this.entities.find(u => u.state === 'build' && u.targetId === placed[0].id) ||
                              this.entities.find(u => u.faction === 'player' && u.type === 'engineer' && u.orders && u.orders.some(o => o.bldId === placed[0].id));
                    if (e) this.issueOrderList([e], placed.slice(1).map(b => ({ kind: 'build', bldId: b.id })), true);
                }
            }
            sfx.playRadioAck('build');
            this.showRadio(`🏗 ${builtCount}x ${def.name.toUpperCase()} BLUEPRINT(S) PLACED — ENGINEERS BUILD THEM ONE AFTER ANOTHER (${def.buildTime || 0}s EACH).`);
            this._navCheckT = 0;
            this.updateSelectionUI();
        }
        // V11: a dragged row of ordinary structures leaves placement mode like a single placement does (Shift keeps it)
        if (generic && !queue) { this.buildPlacementType = null; this.updateRotateButtonUI(); this.updateCommandGrid(); }
    },

    // V13: `ids` = the exact buildings captured when the dismantle was requested (the confirmation dialog binds to
    // them); without it the current selection is used as before. Already-removed buildings are skipped, so a second
    // confirmation can never dismantle (or refund) the same structure twice.
    // V13 fix: this is now the END of a dismantle — reached when engineers have taken a structure down (or a blueprint
    // is cancelled, or Instant Build is on); DISMANTLE [X] itself only marks it (dismantleSelectedBuildings,
    // engineer-dismantle.js). `opts.byEngineers`: one structure finished on site (walls / gates come down quietly).
    finishDismantle(ids = null, opts = {}) {
        const pick = ids ? new Set(ids) : this.selectedIds;
        const selectedBlds = this.entities.filter(e =>
            pick.has(e.id) && !e._removed &&
            e.faction === 'player' &&
            e.category === 'building' &&
            e.type !== 'hq'
        );
        if (selectedBlds.length === 0) return;

        let refundScrap = 0;
        let refundFuel = 0;
        const refunds = [];
        selectedBlds.forEach(bld => {
            // Update 10: blueprints refund what was never built; engineers on the site are released
            const r = this.dismantleRefund(bld);
            refundScrap += r.scrap;
            refundFuel += r.fuel;
            if (bld.type === 'collector' && bld.depotId) {
                const dep = this.entities.find(d => d.id === bld.depotId);
                if (dep) dep.claimedBy = null;
            }
            this.releaseSiteWorkers(bld);
            this.purgeOrdersFor(bld.id);
            // V13 (resource storage): an undelivered site gives its reservation back (nothing was paid); a storage node
            // moves its stock into the rest of its network (the remainder is left as salvage); the refund goes into the
            // network covering the structure (no room -> salvage on the spot)
            if (bld.matJob) { const j = this.resJob(bld.matJob); if (j) this.dropJobTarget(j, bld.id); bld.matJob = null; }
            if (bld.type === 'storage' || bld.type === 'hq' || bld.type === 'supplydepot') this.onStorageNodeLost(bld, 'dismantle');
            if (r.scrap > 0 || r.fuel > 0) refunds.push([bld.x, bld.y, r.scrap, r.fuel]);
            if (bld.type === 'wall') this.onWallDestroyed(bld);
            if (bld.type === 'trainingcenter') this.onTrainingCenterLost(bld);   // owner request (V15 additions): trainees step out first
            if (bld.type === 'droidstation') { bld._removed = true; this.onDroidStationLost(bld, true); }   // owner request (V15): droids scrapped with it
            if (bld.type === 'housing') this.onRestHouseLost(bld);               // owner request (V15): resting troops step out first
            if (bld.type === 'supplydepot' || bld.type === 'supplyfactory') this.onSupplyHolderLost(bld, 'dismantle');
            if (bld.railFlat || bld.railGate || (BUILDING_DEFS[bld.type] && BUILDING_DEFS[bld.type].rail)) this._railRemoved = (this._railRemoved || []).concat([bld]);   // V14
            if (bld.type === 'turret' && bld.mountedOn) { const w = this.getEntityById(bld.mountedOn); if (w && w.mountedTurret === bld.id) w.mountedTurret = null; }
            this.spawnImpactParticles(bld.x, bld.y, '#d29922', 12);
            const idx = this.entities.indexOf(bld);
            if (idx !== -1) this.entities.splice(idx, 1);
            bld._removed = true;
            this.selectedIds.delete(bld.id);
        });
        this._navCheckT = 0;
        this.resMarkDirty();
        if (this._railRemoved) { for (const b of this._railRemoved) this.onRailPieceRemoved(b); this._railRemoved = null; }   // V14: neighbours / schedules
        for (const [x, y, s, f] of refunds) this.refundAt({ x, y }, s, f);
        sfx.playDismantle();
        if (!opts.byEngineers) this.showRadio(`DISMANTLED ${selectedBlds.length} STRUCTURE(S) — SALVAGED +${refundScrap} SCRAP, +${refundFuel} FUEL.`);
        else if (selectedBlds[0].type !== 'wall' && selectedBlds[0].type !== 'gate') this.showRadio(`⛏ ENGINEERS DISMANTLED ${(selectedBlds[0].name || 'A STRUCTURE').toUpperCase()} — SALVAGED +${refundScrap} SCRAP, +${refundFuel} FUEL.`);
        this.recalcPopulation();
        this.updateSelectionUI();
    },

    upgradeCollector(col) {
        if (col.level >= 3) return;
        if (col.matJob) { sfx.playRadioAck('alert'); this.showRadio('COLLECTOR UPGRADE ALREADY ORDERED — AN ENGINEER IS DELIVERING THE MATERIALS.'); return; }
        const upgScrap = col.level === 1 ? 240 : 380;
        const upgFuel = col.level === 1 ? 70 : 140;
        // V13 (resource storage): paid from the connected network, otherwise an engineer delivers the materials
        const batch = {};
        const r = this.payOrDeliver(col, upgScrap, upgFuel, 'collector', { level: col.level }, batch);
        if (!r) {
            this.showRadio(this.payFailText(batch, 'COLLECTOR UPGRADE'));
            sfx.playRadioAck('alert');
            return;
        }
        if (r === 'job') {
            sfx.playRadioAck('confirm');
            this.showRadio(`🚚 COLLECTOR UPGRADE ORDERED — ENGINEER DELIVERY REQUIRED (${upgScrap} SCRAP, ${upgFuel} OIL).`);
            this.updateSelectionUI();
            return;
        }
        this.statAdd('upgrades', 1);
        this.applyCollectorLevel(col);
    },

    // one collector level (shared by the direct purchase and a delivered upgrade)
    applyCollectorLevel(col) {
        col.level++;
        col.scrapRate = Math.round(col.scrapRate * 1.45);
        col.fuelRate = Math.round(col.fuelRate * 1.45);
        col.maxHp += 220;
        col.hp = col.maxHp;
        this.spawnImpactParticles(col.x, col.y, '#f2cc60', 16);
        sfx.playRadioAck('build');
        this.showRadio(`RESOURCE COLLECTOR UPGRADED TO LEVEL ${col.level}!`);
        this.updateSelectionUI();
    },

    purchaseUpgrade(uKey) {
        if (this.upgrades[uKey]) return;
        const def = UPGRADE_DEFS[uKey];
        // V13 (resource storage): research is paid from the storage network of the Armory (no delivery)
        const site = this.researchSite();
        if (!this.spendAt(site, def.scrap, def.fuel)) {
            this.showRadio(this.payBlockAt(site, def.scrap, def.fuel) === 'nostorage' ? this.payBlockText('nostorage', 'THE ARMORY') : 'INSUFFICIENT SCRAP OR OIL IN THE ARMORY\'S STORAGE NETWORK FOR RESEARCH.');
            sfx.playRadioAck('alert');
            return;
        }
        this.upgrades[uKey] = true;
        this.statAdd('upgrades', 1);

        this.entities.forEach(e => {
            if (e.faction !== 'player') return;
            // V13: a HAVOC Marine's main HP stays exactly 500 — only the soldier's own stashed kit gets the research
            if (e.havoc) {
                if (e._baseKit && uKey === 'armor') e._baseKit.maxHp = Math.round(e._baseKit.maxHp * 1.25);
                if (e._baseKit && uKey === 'ballistics' && e._baseKit.damage) e._baseKit.damage = Math.round(e._baseKit.damage * 1.25);
                if (uKey === 'armor') return;
            }
            if (uKey === 'ballistics' && e.damage) {
                e.damage = Math.round(e.damage * 1.25);
            } else if (uKey === 'armor') {
                e.maxHp = Math.round(e.maxHp * 1.25);
                e.hp = Math.min(e.maxHp, Math.round(e.hp * 1.25));
            }
        });
        if (uKey === 'havoc') this.onHavocResearched();   // V13: unlocks the HAVOC Marine Battalion & starts the escalation clock (nothing spawns)

        sfx.playRadioAck('build');
        this.showRadio(`TECH RESEARCHED: ${def.name.toUpperCase()}!`);
        this.updateSelectionUI();
    },

    queueUnitProduction(bld, unitType, mode = 'unit') {
        const isVehicle = mode === 'vehicle';
        const isBattalion = mode === 'battalion';
        const def = isBattalion ? BATTALION_DEFS[unitType] : (isVehicle ? VEHICLE_DEFS[unitType] : UNIT_DEFS[unitType]);

        if (bld.queue.length >= 5) return false;
        // V13 (resource storage): production is paid from the storage network connected to the production building
        if (!this.canAffordAt(bld, def.scrap, def.fuel)) {
            this.showRadio(this.payBlockAt(bld, def.scrap, def.fuel) === 'nostorage' ? this.payBlockText('nostorage', bld.name.toUpperCase()) : 'INSUFFICIENT SCRAP OR OIL IN THE CONNECTED STORAGE NETWORK.');
            sfx.playRadioAck('alert');
            return false;
        }
        // Command Population is ONE base-wide pool (recalcPopulation): unlike Scrap / Oil it has no storage range — every
        // finished housing block / barracks / Battalion HQ / Motor Pool / Airbase counts wherever it stands
        // owner request (V15 fix): counted NOW — the running total was only refreshed by the simulation, so while the game was
        // paused (or with several buildings selected) any number of orders passed this check
        this.recalcPopulation();
        if (this.popUsed + def.pop > this.popMax) {
            this.showRadio(`COMMAND LIMIT REACHED (${this.popUsed}/${this.popMax} POP, NEEDS ${def.pop}). POPULATION IS SHARED BASE-WIDE — BUILD BARRACKS HOUSING [C] ANYWHERE (NO STORAGE RANGE NEEDED), OR A BARRACKS, BATTALION HQ OR MOTOR POOL.`);
            sfx.playRadioAck('alert');
            return false;
        }
        if (def.requiresArmory && !this.hasCompletedBuilding('armory')) {
            this.showRadio('REQUIRES ARMORY & TECH LAB.');
            sfx.playRadioAck('alert');
            return false;
        }
        // V13: the HAVOC Marine Battalion needs the Project HAVOC research (Technology Tree)
        if (def.requiresHavoc && this.havocLocked()) {
            this.showRadio('REQUIRES PROJECT HAVOC: MECHANIZED WARFARE PROGRAM (ARMORY → TECHNOLOGY TREE).');
            sfx.playRadioAck('alert');
            return false;
        }
        // V13: every HAVOC battalion consumes one HAVOC Core from the Command Center's Special Items Storage
        if (def.requiresCore && !this.havocCoresInHq().length) {
            this.showRadio('REQUIRES A HAVOC CORE IN HQ STORAGE — FIND ONE IN THE CITY AND STORE IT AT THE COMMAND CENTER.');
            sfx.playRadioAck('alert');
            return false;
        }

        if (!this.spendAt(bld, def.scrap, def.fuel)) return false;
        const qItem = { unitType, isVehicle, isBattalion, progress: 0, totalTime: def.buildTime };
        if (def.requiresCore && this.takeHavocCore()) qItem.coreUsed = true;   // V13: consumed now, returned on cancel
        bld.queue.push(qItem);
        // Update 10.1: INSTANT TROOP PRODUCTION cheat — the order (cost already paid) completes right away
        if (this.cheatOn('instantProduction') && !bld.underConstruction) this.flushProductionQueue(bld);
        this.recalcPopulation();
        return true;
    },

    // The definition behind one production-queue entry (unit / vehicle / battalion, or — Fabrication update — a crafted
    // special item, `isCraft`, from FAB_RECIPES). Every place that reads a queue entry's cost / name / Pop uses this.
    queueDefOf(q) {
        if (!q) return null;
        if (q.isCraft) return FAB_RECIPES[q.unitType] || null;
        if (q.isSupply) return SUPPLY_BATCHES[q.unitType] || null;   // owner request (V15 supply economy): a Supply Factory batch
        if (q.isArmy) return this.armyUnitDef(q.unitType, q.isVehicle, q.hz);   // Army Command Center: the reduced price (also what a cancel refunds)
        return q.isBattalion ? BATTALION_DEFS[q.unitType] : (q.isVehicle ? VEHICLE_DEFS[q.unitType] : UNIT_DEFS[q.unitType]);
    },

    // V11.2: cancel ONE pending production order. Its price was paid when it was queued, so exactly that is refunded
    // (once — the item is gone from the queue afterwards); the rest of the queue is untouched and, if the item in
    // production was cancelled, the next order starts on the normal cycle.
    cancelQueuedProduction(bld, index) {
        if (!bld || !Array.isArray(bld.queue) || index < 0 || index >= bld.queue.length) return false;
        const [item] = bld.queue.splice(index, 1);
        const def = this.queueDefOf(item);
        const army = item.isArmy ? this.armyItemCancelled(item) : null;   // Army Command Center: its order is paused, not restarted at once
        // owner request (V15 fixes): a Supply Factory batch pays while it is made — what was paid became supply, so a cancel
        // refunds nothing; an older save's prepaid batch refunds the share not made yet
        let rs = def ? def.scrap || 0 : 0, rf = def ? def.fuel || 0 : 0;
        if (def && item.isSupply) {
            if (item.grad) rs = rf = 0;
            else { const left = Math.max(0, 1 - (item.made || 0) / Math.max(1, def.amount || 1)); rs = Math.floor(rs * left); rf = Math.floor(rf * left); }
        }
        if (def && !item.refunded) { item.refunded = true; if (rs > 0 || rf > 0) this.refundAt(bld, rs, rf); if (item.coreUsed) this.returnHavocCore(); }   // V13: the HAVOC Core goes back to HQ storage
        sfx.playRadioAck('select');
        const refTxt = def ? (rs > 0 || rf > 0 ? ` — +${rs} SCRAP${rf ? `, +${rf} FUEL` : ''} REFUNDED` : (item.isSupply ? ' — THE SUPPLY ALREADY MADE IS KEPT, NOTHING ELSE WAS PAID' : '')) : '';
        this.showRadio(`❎ PRODUCTION CANCELLED: ${def ? def.name.toUpperCase() : 'ORDER'}${refTxt}.${army ? ` ARMY "${army.name}" IS PAUSED.` : ''}`);
        this.recalcPopulation();
        this.updateHUDReadouts();
        this.updateSelectionUI();
        return true;
    },

    // Update 10.1: every queued item is produced now (one spawn per item, each paid for exactly once at queue time)
    flushProductionQueue(bld) {
        if (!bld || bld._removed || bld.underConstruction || !bld.queue) return 0;
        if (bld.type === 'supplyfactory') return 0;   // owner request (V15): batches finish in updateSupplyFactory (only as many as there is room for)
        let n = 0;
        while (bld.queue.length > 0) {
            const item = bld.queue.shift();
            bld._spawnSeq = ((bld._spawnSeq || 0) + 1) % 8;   // rolling slot so back-to-back instant spawns don't stack
            this.spawnQueuedItem(bld, item, bld._spawnSeq);
            n++;
        }
        if (n > 0) { this.recalcPopulation(); this.updateSelectionUI(); }
        return n;
    },

    // Deploys one finished production item next to its building (`k` spreads simultaneous spawns apart)
    spawnQueuedItem(bld, item, k = 0) {
        if (item.isCraft) { this.finishFabrication(bld, item); return; }
        if (item.isSupply) { this.finishSupplyBatch(bld, item); return; }   // owner request (V15 supply economy)   // Fabrication update: a crafted item goes into the workshop's storage
        this.statProduced(item.unitType);   // V13: statistics (one count per item that comes off the line)
        if (item.isArmy) { this.spawnArmyUnit(bld, item, k); return; }   // Army Command Center: into its slot of the army
        // V11.3 fix: simultaneous (instant) spawns take fixed 24 px lanes (k = 1 left, 2 right, 3 further left …) with only a
        // little jitter, so two troops produced in the same tick can no longer land on top of each other; k = 0 stays centred
        const lane = k ? (k % 2 ? -1 : 1) * Math.ceil(k / 2) : 0;
        const spawnX = bld.x + (Math.random() - 0.5) * 8 + lane * 24;
        const spawnY = bld.y + bld.radius + 22 + Math.floor(k / 4) * 22;

        if (item.isBattalion && BATTALION_DEFS[item.unitType] && BATTALION_DEFS[item.unitType].havoc) {
            this.spawnHavocBattalion(bld, item, k);   // V13: ten HAVOC Marines, each with its own equipment box record
        } else if (item.isBattalion) {
            const batDef = BATTALION_DEFS[item.unitType];
            if (batDef.shieldWall) { this.spawnRiotBattalion(bld, batDef); sfx.playRadioAck('confirm'); return; }   // owner request (V15): already formed up
            const spawnedTroops = [];
            let idx = 0;
            batDef.composition.forEach(group => {
                for (let i = 0; i < group.count; i++) {
                    const ang = (idx / batDef.pop) * Math.PI * 2;
                    const rad = 22 + Math.floor(idx / 6) * 18 + k * 12;
                    const u = this.createUnit(group.type, bld.x + Math.cos(ang) * rad, bld.y + bld.radius + 24 + Math.sin(ang) * rad);
                    if (batDef.hazmat) this.makeHazmat(u);   // Fabrication update: Hazmat Squad — same trooper, sealed suit (radiation immune)
                    spawnedTroops.push(u);
                    idx++;
                }
            });
            if (bld.rallyPoint && spawnedTroops.length > 0) {
                const slots = this.computeFormationPositions(spawnedTroops, bld.rallyPoint.x, bld.rallyPoint.y);
                spawnedTroops.forEach((u, i) => {
                    u.state = 'move';
                    u.targetPos = slots[i];
                });
            }
            this.showRadio(`BATTALION DEPLOYED: ${batDef.name.toUpperCase()} (${spawnedTroops.length} TROOPS)!`);
        } else if (item.isVehicle) {
            const v = this.createVehicle(item.unitType, spawnX, spawnY);
            if (bld.rallyPoint) {
                v.state = 'move';
                v.targetPos = { x: bld.rallyPoint.x, y: bld.rallyPoint.y };
            }
            this.showRadio(`VEHICLE DEPLOYED: ${VEHICLE_DEFS[item.unitType].name.toUpperCase()}`);
        } else {
            const u = this.createUnit(item.unitType, spawnX, spawnY);
            if (item.unitType === 'riot' && this.riotTrained(u)) { /* AUTO JOIN: on his way to the shield wall */ }
            else if (bld.rallyPoint) {
                u.state = 'move';
                u.targetPos = { x: bld.rallyPoint.x, y: bld.rallyPoint.y };
            }
            this.showRadio(`UNIT READY: ${UNIT_DEFS[item.unitType].name.toUpperCase()}`);
        }
        sfx.playRadioAck('confirm');
    },

    queueAcrossSelectedBuildings(blds, unitType, mode = 'unit') {
        let queuedCount = 0;
        const sorted = [...blds].sort((a, b) => a.queue.length - b.queue.length);
        for (const b of sorted) {
            if (this.queueUnitProduction(b, unitType, mode)) {
                queuedCount++;
            } else {
                break;
            }
        }
        if (queuedCount > 0) {
            sfx.playRadioAck('confirm');
            if (queuedCount > 1) {
                this.showRadio(`QUEUED PRODUCTION ACROSS ${queuedCount} BUILDINGS SIMULTANEOUSLY.`);
            }
            this.updateHUDReadouts();   // Scrap / Oil / Pop follow the order at once, also while paused
            this.updateSelectionUI();
        }
    },

    // ========================================================================
    // UPDATE 4: CONSTRUCTION TIMERS
    // ========================================================================
    startConstruction(bld) {
        const def = BUILDING_DEFS[bld.type];
        if (!def || !def.buildTime) return bld;
        bld.underConstruction = true;
        bld.blueprint = true;          // Update 10: progresses only while engineers work on it
        bld.workers = [];
        bld.buildTime = def.buildTime;
        bld.buildProgress = 0;
        bld.hp = Math.max(1, Math.round(bld.maxHp * 0.1));
        return bld;
    },

    hasCompletedBuilding(type) {
        return this.entities.some(e => e.category === 'building' && e.faction === 'player' && e.type === type && !e.underConstruction);
    },

    // Update 10: work only comes from engineers standing within reach; several cooperate with diminishing returns
    updateConstruction(bld, dt) {
        // V13 (resource storage): a site whose materials are still being delivered makes no progress
        if (bld.matJob) { bld.workerCount = 0; bld.buildAssisted = false; return; }
        const n = this.countActiveWorkers(bld);
        bld.workerCount = n;
        bld.buildAssisted = n > 1;
        if (n === 0) return;                   // stalled: progress is kept until an engineer returns
        const step = dt * this.constructionRate(n);
        bld.buildProgress = Math.min(bld.buildTime, bld.buildProgress + step);
        bld.hp = Math.min(bld.maxHp, bld.hp + (bld.maxHp * 0.9) * (step / bld.buildTime));
        if (bld.buildProgress >= bld.buildTime) this.completeConstruction(bld, false);
    },

    // The single place a blueprint turns into a working structure (engineers finishing it, or Instant Build).
    // `instant`: full health at once, no radio chatter per wall segment, no duplicate records.
    completeConstruction(bld, instant) {
        if (!bld || bld._removed || !bld.underConstruction) return;
        bld.buildProgress = bld.buildTime;
        bld.underConstruction = false;
        bld.blueprint = false;
        bld.workerCount = 0;
        bld.buildAssisted = false;
        if (instant) bld.hp = bld.maxHp;
        this.releaseSiteWorkers(bld);
        this.purgeOrdersFor(bld.id);        // queued "build this" orders for a finished site are moot
        if (!bld.railFlat) {   // V14: track pieces are walked over — nobody is pushed off them
            this.evictFromFootprint(bld);
            this.evictItemsFromFootprint(bld);   // V11: special items never end up inside a structure
        }
        this._navCheckT = 0;               // collision / nav / wall index pick the finished structure up at once
        if (bld.matJob) { const j = this.resJob(bld.matJob); if (j) this.dropJobTarget(j, bld.id); bld.matJob = null; }
        this.resMarkDirty();               // V13 (resource storage): a finished depot joins the storage network
        if (bld.railFlat || bld.railGate || bld.type === 'stationmgr') this.railMarkDirty();   // V14: the track index picks it up
        if (bld.faction === 'player') this.statAdd('buildingsBuilt', 1);
        this.spawnImpactParticles(bld.x, bld.y, '#3fb950', 12);
        if (bld.type !== 'wall' && bld.type !== 'gate' && !instant) {
            sfx.playRadioAck('build');
            this.showRadio(`CONSTRUCTION COMPLETE: ${BUILDING_DEFS[bld.type].name.toUpperCase()}`);
        }
        this.recalcPopulation();
        this.updateSelectionUI();
    },

    updateBuilding(bld, dt) {
        // V13 fix: engineers taking a marked structure down (it keeps working until the last piece comes off)
        if (bld.dismantle && this.updateDismantleSite(bld, dt)) return;
        // Structures do nothing (no production, harvesting, firing or gate operation) until built
        if (bld.underConstruction) {
            this.updateConstruction(bld, dt);
            return;
        }
        if (bld.railFlat) return;   // V14: track pieces do nothing on their own (trains / stations run in rail-*.js)
        // Update 6: Medic Tent treats one wounded friendly soldier at a time
        if (bld.type === 'medictent') this.updateMedicTent(bld, dt);
        if (bld.type === 'trainingcenter') this.updateTrainingCenter(bld, dt);   // owner request (V15 additions): ranks trained inside
        if (bld.type === 'housing') this.updateBarracksRest(bld, dt);            // owner request (V15): troops resting inside
        if (bld.type === 'supplyfactory') { this.updateSupplyFactory(bld, dt); return; }   // owner request (V15 supply economy): batches, pouring
        // Update 5: stored aircraft refuel gradually at the Airbase
        // V13: ... and are rearmed and fully repaired; helicopters LANDED on the Airbase are serviced too (paid, gradual)
        if (bld.type === 'airbase') { this.updateAirbaseService(bld, dt); this.updateBomberPayloadJobs(bld, dt); }   // V13: payload loading / unloading
        // V13 (resource storage): collectors (and future producers, RESOURCE_PRODUCERS) only produce into a connected
        // storage network with room — same 5 s cycle and yield (rescued mechanics still boost it)
        if (this.isResourceProducer(bld)) {
            this.updateResourceProducer(bld, dt);
            return;
        }

        if (bld.type === 'silo' && bld.missileCooldown > 0) {
            bld.missileCooldown = Math.max(0, bld.missileCooldown - dt);
        }

        if (bld.type === 'gate') {
            if (bld.manualGateState === 'open') {
                bld.isOpen = true;
            } else if (bld.manualGateState === 'closed') {
                bld.isOpen = false;
            } else {
                let friendlyNear = this.entities.some(e =>
                    e.faction === 'player' &&
                    (e.category === 'unit' || e.category === 'vehicle' || e.category === 'droid') &&   // owner request (V15 fix): + patrol droids
                    !e.isAir &&
                    Math.hypot(e.x - bld.x, e.y - bld.y) < 56
                );
                // V14: a train gate also opens for trains (called ahead of the head, held while any car is on it)
                if (bld.railGate && !friendlyNear && this.railGateWanted(bld)) friendlyNear = true;
                if (friendlyNear !== bld.isOpen) {
                    bld.isOpen = friendlyNear;
                    sfx.playGateToggle(bld.isOpen);
                }
            }
            return;
        }

        if (bld.type === 'turret') {
            // Update 10: smooth traverse, 150-round belt with reloads, no firing through walls (mounted turrets are elevated)
            if (bld.mountedOn) {
                const w = this.getEntityById(bld.mountedOn);
                if (!w || w._removed) { this.showRadio('💥 WALL-MOUNTED TURRET LOST ITS WALL AND COLLAPSED!'); this.killEntity(bld, 'collapse'); return; }
            }
            if (this.empDisabled(bld)) return;   // owner request (EMP burst): dead until its systems restart
            // V11.7: a specialized turret (Normal / Minigun / Sniper / Laser) fires through turret-specs.js; the
            // original turret below is unchanged
            const tSpec = this.turretSpec(bld);
            if (tSpec) { this.updateSpecTurret(bld, dt, tSpec); return; }
            let target = bld._autoTid ? this.getEntityById(bld._autoTid) : null;
            if (target && (target.hp <= 0 || !this.areHostile('player', target.faction) || Math.hypot(target.x - bld.x, target.y - bld.y) > this.turretRange(bld) || !this.isEntityVisible(target) || !this.hasFireLine(bld, target))) target = null;   // Random events: turretRange = range × fog
            if (!target && this.elapsedTime >= (bld._autoScanAt || 0)) {
                bld._autoScanAt = this.elapsedTime + 0.2 + Math.random() * 0.1;
                target = this.findNearestEnemy(bld.x, bld.y, this.turretRange(bld), false, (e) => this.hasFireLine(bld, e));
            }
            bld._autoTid = target ? target.id : null;
            if (target) {
                if (this.aimAt(bld, target.x, target.y, dt, true) && this.weaponReady(bld)) {
                    bld.cooldown = bld.fireRate;
                    bld.muzzleFlash = 0.06;
                    bld.recoilAt = this.elapsedTime;   // Update 10.1: gun recoil animation
                    this.spendMagRound(bld);
                    this.fireProjectile(bld, target.x, target.y, 'rifle', { targetId: target.id });   // V11.3: aimed target tagged
                }
            }
            return;
        }

        if (bld.type === 'artillery') {
            // V11: fire missions, local bombardment, Hold Fire & building-safe automatic engagement (fire-support.js)
            if (this.empDisabled(bld)) return;   // owner request (EMP burst): a running mission / barrage carries on afterwards
            this.updateArtillery(bld, dt);
            return;
        }

        if (bld.queue.length > 0) {
            // Update 10.1: with Instant Troop Production on, anything still waiting (queued before the toggle) comes out now
            if (this.cheatOn('instantProduction')) { this.flushProductionQueue(bld); return; }
            const item = bld.queue[0];
            item.progress += dt;
            if (item.progress >= item.totalTime) {
                bld.queue.shift();
                this.spawnQueuedItem(bld, item, 0);
                this.recalcPopulation();
                this.updateSelectionUI();
            }
        }
    },

    getCollectorYieldMult() {
        return COLLECTOR_YIELD_MULT * (1 + Math.min(0.5, this.rescued.mechanic * 0.10));   // V11.2: x1.5 base output
    },

    recalcPopulation() {
        let used = 0;
        let max = 10;
        for (const ent of this.entities) {
            if (ent.faction !== 'player') continue;
            if (ent.category === 'unit') {
                used += UNIT_DEFS[ent.type].pop;
            } else if (ent.category === 'vehicle') {
                used += this.vehicleOwnPop(ent.type);   // Humvee crew update: a crewed vehicle's Pop cost includes its crew, who count as passengers
                if (ent.passengers) used += this.popOfPassengers(ent.passengers);
            } else if (ent.category === 'traincar') {
                if (ent.passengers) used += this.popOfPassengers(ent.passengers);   // V14: troops riding a train
            } else if (ent.category === 'building') {
                const def = BUILDING_DEFS[ent.type];
                if (ent.type === 'housing') max += this.housingPopBonus(ent);   // V11.3: base + capacity tiers, finished blocks only (counted once)
                else if (def.popBonus && ent.type !== 'hq' && !ent.underConstruction) max += def.popBonus;
                // Stored aircraft still count against the command limit
                if (ent.type === 'airbase') ent.storedHelis.concat(ent.storedPlanes).forEach(a => { used += VEHICLE_DEFS[a.type].pop; });
                if ((ent.type === 'trainingcenter' || ent.type === 'housing') && ent.passengers) used += this.popOfPassengers(ent.passengers);   // + troops resting in Barracks Housing (owner request, V15)   // owner request (V15 additions): trainees
                if (ent.queue) {
                    ent.queue.forEach(q => {
                        const qDef = this.queueDefOf(q);
                        used += (qDef && qDef.pop) || 0;
                    });
                }
            }
        }
        // Rescued survivors working as base support staff
        max += this.getSurvivorPopBonus();
        this.popUsed = used;
        this.popMax = max;
        // Update 10.1 fix: INFINITE POPULATION cheat — the command limit never blocks production (display shows ∞)
        if (this.cheatOn('infinitePop')) this.popMax = Math.max(9999, used);
    },

    // Update 10.1 fix: population of a passenger list — rescued survivors are free, carried vehicles count with their
    // own passengers (Transport Chinook)
    popOfPassengers(list) {
        let n = 0;
        for (const p of list) {
            if (p.category === 'vehicle') { n += this.vehicleOwnPop(p.type) + (p.passengers ? this.popOfPassengers(p.passengers) : 0); }
            else if (!p.isSurvivor && UNIT_DEFS[p.type]) n += UNIT_DEFS[p.type].pop;
        }
        return n;
    }
});
