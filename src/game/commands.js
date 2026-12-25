'use strict';
// Player orders: selection, control groups, formations, right-click orders, targeting modes, unload / stop / hold
defineGameMethods({
    getSelectedMobileForces() {
        return this.entities.filter(e =>
            this.selectedIds.has(e.id) &&
            e.faction === 'player' &&
            (e.category === 'unit' || e.category === 'vehicle')
        );
    },

    // V15 (owner checklist): squads are no longer limited to six slots. `controlGroups` = { [n]: ids } for n = 1, 2, 3…
    // (unlimited); 1–9 keep their keyboard shortcuts (select / Ctrl = assign), 10 and above are reached from the SQUADS ▾
    // dropdown (squad-groups.js). Each squad remembers the formation it last used (`groupForms`).
    assignControlGroup(slot, announce = true) {
        const mobile = this.getSelectedMobileForces();
        if (mobile.length === 0) return;
        slot = Math.floor(+slot);
        if (!(slot >= 1)) return;
        // (squads may overlap, as before: Ctrl+n / ADD GROUP only write squad n)
        this.controlGroups[slot] = mobile.map(m => m.id);
        this.armyGroupAssigned(slot, mobile);   // Army Command Center: an army moved to another slot takes it along
        // V15: the new squad starts with the formation the selection is using right now
        if (!this.groupForms) this.groupForms = {};
        if (!this.armyOfUnits(mobile)) this.groupForms[slot] = this.activeFormation;
        else delete this.groupForms[slot];
        if (this.groupSpc) delete this.groupSpc[slot];   // owner request (V15): formation spacing of the squad that had this number
        this.renderControlGroupsBar();
        this.syncFormationButtons();
        if (announce) {
            sfx.playRadioAck('confirm');
            this.showRadio(`SQUAD GROUP [${slot}] ASSIGNED (${mobile.length} UNITS)${slot <= SQUAD_GROUPS.keyed ? ` — PRESS ${slot} TO SELECT IT` : ' — SELECT IT FROM THE SQUADS ▾ LIST'}.`);
        }
    },

    selectControlGroup(slot) {
        const aliveIds = this.groupLiveIds(slot);
        if (this.controlGroups[slot]) this.controlGroups[slot] = this.groupKeepIds(slot);   // V15 fix: embarked members stay in the squad
        this.renderControlGroupsBar();
        if (aliveIds.length === 0) return;

        const alreadySelected = aliveIds.length === this.selectedIds.size && aliveIds.every(id => this.selectedIds.has(id));
        this.selectedIds.clear();
        aliveIds.forEach(id => this.selectedIds.add(id));
        this.updateSelectionUI();
        this.syncFormationButtons();   // V15: the formation bar shows (and changes) the squad's own last formation
        sfx.playRadioAck('select');
        // V15: say which formation the squad moves in (only when it differs from the bar's previous state)
        const fk = this.formationKeyFor(this.getSelectedMobileForces());
        if (this._lastGroupFormNote !== slot + ':' + fk) { this._lastGroupFormNote = slot + ':' + fk; this.showRadio(`SQUAD [${slot}] SELECTED (${aliveIds.length} UNITS) — FORMATION: ${this.formationLabel(fk)}.`); }

        if (alreadySelected) {
            const members = this.entities.filter(e => aliveIds.includes(e.id));
            if (members.length > 0) {
                const avgX = members.reduce((s, m) => s + m.x, 0) / members.length;
                const avgY = members.reduce((s, m) => s + m.y, 0) / members.length;
                this.panCameraToWorld(avgX, avgY);
            }
        }
    },

    clearControlGroup(slot) {
        // V15: a cleared squad leaves the list (1–9 stay available as keyboard slots)
        delete this.controlGroups[slot];
        if (this.groupForms) delete this.groupForms[slot];
        if (this.groupSpc) delete this.groupSpc[slot];
        const army = this.armyOfGroup(slot); if (army) army.group = null;   // Army Command Center: the squad slot is released, the army stays
        this.renderControlGroupsBar();
    },

    // V15: the squads list lives in the SQUADS ▾ dropdown (scrolls when long); the dock shows only the toggle
    renderControlGroupsBar() {
        const container = document.getElementById('group-chips-container');
        if (!container) return;
        container.innerHTML = '';
        const slots = this.groupSlots();   // prunes dead ids, only squads with live members, ascending
        for (const g of slots) {
            const validIds = this.groupLiveIds(g);   // V15 fix: in the field (members aboard a vehicle / inside a building are listed apart)
            const aboard = this.controlGroups[g].length - validIds.length;
            const chip = document.createElement('div');
            const isActive = validIds.some(id => this.selectedIds.has(id));
            const army = this.armyOfGroup(g), ac = army ? this.armyCount(army) : null;   // Army Command Center
            const keyed = g <= SQUAD_GROUPS.keyed;
            const fk = army ? null : (this.groupForms && this.groupForms[g]) || null;
            chip.className = 'grp-chip has-units' + (isActive ? ' active-grp' : '');
            chip.dataset.group = String(g);
            chip.title = keyed
                ? `Click (or press ${g}) to select Squad [${g}] (${validIds.length} units) | Again to center the camera | Ctrl+${g} overwrites it`
                : `Click to select Squad #${g} (${validIds.length} units) | Again to center the camera | squads above 9 have no hotkey`;
            const name = army ? `⚑ ${army.name} ${ac.n}/${ac.total}` : `GRP ${g} (${validIds.length}${aboard > 0 ? ` +${aboard} ABOARD` : ''})`;
            chip.innerHTML = `<span class="grp-key">${keyed ? `[${g}]` : `#${g}`}</span><span class="grp-name">${name}</span>` +
                (fk ? `<span class="grp-form">${this.formationLabel(fk)}</span>` : '') +
                `<span class="grp-clear" title="Clear Group ${g}">×</span>`;
            chip.addEventListener('click', (e) => {
                if (e.target.classList.contains('grp-clear')) {
                    e.stopPropagation();
                    this.clearControlGroup(g);
                    return;
                }
                this.selectControlGroup(g);
            });
            container.appendChild(chip);
        }
        if (!slots.length) {
            const em = document.createElement('div');
            em.className = 'grp-empty';
            em.textContent = 'NO SQUADS YET — SELECT UNITS, THEN + ADD GROUP (OR CTRL+1–9).';
            container.appendChild(em);
        }
        this.refreshSquadToggle(slots);
    },

    setFormation(formName) {
        if (formName === 'column') formName = 'line';   // V11.3: the Column formation is gone — a LINE rotated with hold-R replaces it
        // Army Command Center: with exactly one army selected only THAT army changes formation ('army:<id>' = its own one)
        const army = this.armyOfUnits(this.getSelectedMobileForces());
        if (isArmyFormKey(formName) && !army) return false;
        this.dissolveShieldWall(this.getSelectedMobileForces());   // owner request (V15): choosing another formation breaks up a shield wall
        if (army) {
            const own = isArmyFormKey(formName);
            if (!own && isCustomFormKey(formName) && !this.customFormDef(formName)) { sfx.playRadioAck('alert'); this.showRadio('THAT CUSTOM FORMATION NO LONGER EXISTS.'); return false; }
            army.formKey = own ? null : formName;
            this._formCache = null;
            this.syncFormationButtons();
            sfx.playRadioAck('select');
            this.showRadio(`⚑ "${army.name}" FORMATION: ${own ? 'ITS OWN' : (isCustomFormKey(formName) ? this.formationLabel(formName) : formName.toUpperCase())}`);
            return true;
        }
        // Formation System Revamp: 'custom:<id>' = one of the player's own formations (custom-formations.js)
        if (isCustomFormKey(formName)) {
            const def = this.customFormDef(formName);
            if (!def) { sfx.playRadioAck('alert'); this.showRadio('THAT CUSTOM FORMATION NO LONGER EXISTS.'); return false; }
            this.activeFormDef = JSON.parse(JSON.stringify(def));
        } else this.activeFormDef = null;
        this.activeFormation = formName;
        // V15: with exactly one squad selected the squad remembers it — selecting that squad later brings it back
        const gs = this.groupOfUnits(this.getSelectedMobileForces());
        if (gs) { if (!this.groupForms) this.groupForms = {}; this.groupForms[gs] = formName; this.renderControlGroupsBar(); }
        this._formCache = null;
        this.syncFormationButtons();
        sfx.playRadioAck('select');
        this.showRadio(`${gs ? `SQUAD [${gs}] ` : ''}FORMATION SET: ${isCustomFormKey(formName) ? this.formationLabel(formName) + ' (CUSTOM)' : formName.toUpperCase()}`);
        return true;
    },

    // V11.2: `facing` (radians) overrides the default heading (units' centre -> destination) — set by the rotated preview
    // Formation System Revamp: `meta` (optional object) receives the heading, the custom formation and each unit's slot
    computeFormationPositions(units, destX, destY, facing = null, meta = null) {
        // owner request (V15): troops of a shield wall keep their tight block, everybody else lines up behind it
        const swu = this.shieldWallUnits(units);
        if (swu.length) return this.formationWithShieldWall(units, swu, destX, destY, facing, meta);
        const n = units.length;
        // (V11: a single unit goes through the same passability snap as a formation — no more parking next to a
        //  building it was ordered into)

        const sorted = [...units].sort((a, b) => {
            const score = (u) => {
                if (u.category === 'vehicle') return 0;
                if (u.type === 'heavy' || u.type === 'shotgunner') return 1;
                if (u.type === 'rifleman') return 2;
                return 3;
            };
            return score(a) - score(b);
        });

        const avgX = sorted.reduce((s, u) => s + u.x, 0) / n;
        const avgY = sorted.reduce((s, u) => s + u.y, 0) / n;
        const heading = typeof facing === 'number' ? facing : Math.atan2(destY - avgY, destX - avgX);
        const fwdX = Math.cos(heading);
        const fwdY = Math.sin(heading);
        const rightX = -fwdY;
        const rightY = fwdX;

        const spacing = this.formSpacingPx(units);   // owner request (V15): formation bar − SPACING + (28 = NORMAL, the distance it always was)
        const dense = spacing < 28, room = (u) => dense && u.category === 'vehicle' ? 28 : spacing;   // hulls never close up further than that
        const posMap = new Map();
        const fkey = this.formationKeyFor(units);   // Army Command Center: an army moves in its own formation
        const cdef = this.customFormDef(fkey);
        if (meta) { meta.heading = heading; meta.def = cdef; meta.info = null; meta.sp = spacing; }

        if (cdef) {
            this.layoutCustomFormation(cdef, sorted, destX, destY, heading, posMap, meta);
        // V11.3: 'column' no longer exists as a formation of its own (older saves may still carry it): it is a LINE
        } else if (fkey === 'line' || fkey === 'column') {
            const cols = Math.min(n, Math.max(3, Math.ceil(Math.sqrt(n * 2.2))));
            const hulls = dense ? sorted.filter(u => u.category === 'vehicle').length : 0;
            if (hulls && hulls < n) {   // closer than normal: vehicles in rows of their own in front, the troops close behind them
                let depth = 0;
                for (const part of [sorted.slice(0, hulls), sorted.slice(hulls)]) {
                    const gap = room(part[0]), per = Math.min(part.length, Math.max(3, Math.ceil(Math.sqrt(part.length * 2.2))));
                    for (let i = 0; i < part.length; i += per) {
                        const row = part.slice(i, i + per);
                        row.forEach((u, k) => { const lateral = (k - (row.length - 1) / 2) * gap; posMap.set(u.id, { x: destX + rightX * lateral + fwdX * depth, y: destY + rightY * lateral + fwdY * depth }); });
                        depth -= i + per < part.length ? gap : 28;
                    }
                }
            } else sorted.forEach((u, i) => {
                const spacing = room(u);
                const row = Math.floor(i / cols);
                const col = i % cols;
                const rowCount = Math.min(cols, n - row * cols);
                const lateral = (col - (rowCount - 1) / 2) * spacing;
                const depth = -row * spacing;
                posMap.set(u.id, {
                    x: destX + rightX * lateral + fwdX * depth,
                    y: destY + rightY * lateral + fwdY * depth
                });
            });
        } else if (fkey === 'wedge') {
            const hulls = dense ? sorted.filter(u => u.category === 'vehicle').length : 0;
            const reach = (rank) => { const hr = Math.min(rank, Math.ceil(hulls / 2)); return hr * 28 + (rank - hr) * spacing; };   // = rank * spacing without vehicles
            sorted.forEach((u, i) => {
                if (i === 0) {
                    posMap.set(u.id, { x: destX, y: destY });
                } else {
                    const rank = Math.ceil(i / 2);
                    const side = (i % 2 === 1) ? -1 : 1;
                    const lateral = side * (reach(rank) * 0.85);
                    const depth = -(reach(rank) * 0.85);
                    posMap.set(u.id, {
                        x: destX + rightX * lateral + fwdX * depth,
                        y: destY + rightY * lateral + fwdY * depth
                    });
                }
            });
        } else {
            const innerCount = Math.max(1, Math.floor(n / 4));
            const outerCount = n - innerCount;
            const ringLen = sorted.slice(0, outerCount).reduce((s, u) => s + room(u), 0);
            const innerR = innerCount === 1 ? 0 : (spacing === 28 ? 18 : Math.max(spacing * 0.6, innerCount * spacing / (2 * Math.PI)));
            const outerRadius = Math.max(dense ? innerR + spacing : 36, ringLen / (2 * Math.PI));
            let along = 0;

            sorted.forEach((u, i) => {
                if (i < outerCount) {
                    const ang = heading + (dense ? along / ringLen : i / outerCount) * Math.PI * 2;
                    along += room(u);
                    posMap.set(u.id, {
                        x: destX + Math.cos(ang) * outerRadius,
                        y: destY + Math.sin(ang) * outerRadius
                    });
                } else {
                    const innerIdx = i - outerCount;
                    const ang = (innerIdx / innerCount) * Math.PI * 2;
                    const r = innerR;
                    posMap.set(u.id, {
                        x: destX + Math.cos(ang) * r,
                        y: destY + Math.sin(ang) * r
                    });
                }
            });
        }

        // Update 6: every unit gets its own reachable spot — slots that land inside a building, wall, rubble or
        // water are moved to the nearest open ground, and no two units are sent to the same point
        const used = [];
        return units.map(u => {
            const pt = posMap.get(u.id) || { x: destX, y: destY };
            let x = Math.max(136, Math.min(MAP_WIDTH - 136, pt.x));
            let y = Math.max(72, Math.min(MAP_HEIGHT - 136, pt.y));
            if (this.navBlocked && !u.isAir) {
                const big = this.navIsBig(u);
                const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
                if (!this.navPassable(r * MAP_COLS + c, u, big)) {
                    const i = this.navNearestPassable(c, r, u, big, 6);
                    if (i >= 0) { x = (i % MAP_COLS) * TILE_SIZE + 16; y = Math.floor(i / MAP_COLS) * TILE_SIZE + 16; }
                }
                const tight = dense && u.category === 'unit';
                const minGap = tight ? Math.min((u.radius || 9) + 8, spacing * 0.9) : (u.radius || 9) + 8;
                for (let k = 0; k < 10 && used.some(q => Math.hypot(q.x - x, q.y - y) < Math.max(minGap, q.gap)); k++) {
                    const a = k * 2.39996, rr = tight ? 7 + 4 * k : 12 + 6 * k;
                    const nx = x + Math.cos(a) * rr, ny = y + Math.sin(a) * rr;
                    if (this.navPassable(Math.floor(ny / TILE_SIZE) * MAP_COLS + Math.floor(nx / TILE_SIZE), u, big)) { x = nx; y = ny; }
                }
                used.push({ x, y, gap: minGap });
            }
            return { x, y };
        });
    },

    // ========================================================================
    // 7. SELECTION, RIGHT-CLICK ORDERS & EMBARK / DISEMBARK
    // ========================================================================
    finishBoxSelection(additive) {
        const p1 = this.screenToWorld(Math.min(this.dragStart.x, this.dragEnd.x), Math.min(this.dragStart.y, this.dragEnd.y));
        const p2 = this.screenToWorld(Math.max(this.dragStart.x, this.dragEnd.x), Math.max(this.dragStart.y, this.dragEnd.y));
        const x1 = p1.x, y1 = p1.y, x2 = p2.x, y2 = p2.y;

        const isClick = (Math.abs(this.dragEnd.x - this.dragStart.x) < 6 && Math.abs(this.dragEnd.y - this.dragStart.y) < 6);
        if (!additive) this.selectedIds.clear();

        if (isClick) {
            let clicked = null;
            for (const ent of this.entities) {
                // Update 3 fog fix: only things the player can currently see are clickable
                if (ent.faction !== 'player' && ent.category !== 'depot' && !this.isEntityVisible(ent)) continue;
                if (ent.category === 'building' && ent.type === 'turret' && ent.mountedOn) continue;   // Update 10.1 fix: the wall is clicked; its menu offers SELECT TURRET
                const sp = (ent.roof || ent.roofClimb) ? this.roofDrawPos(ent) : ent;   // V14 (world update): click the drawn rooftop soldier
                if (Math.hypot(sp.x - x1, sp.y - y1) <= ent.radius + 8) {
                    if (ent.faction === 'player' && (ent.category === 'unit' || ent.category === 'vehicle')) {
                        clicked = ent;
                        break;
                    }
                    if (!clicked || (ent.faction === 'player' && clicked.faction !== 'player') || (clicked.railFlat && !ent.railFlat && ent.faction === 'player')) {
                        clicked = ent;   // V14: anything else beats the track under it
                    }
                }
            }
            if (clicked && clicked.category === 'traincar') { const t = this.railTrainOfCar(clicked); const p = t && this.getEntityById(t.primary); if (p) clicked = p; }   // V14: one train = one selection
            if (clicked) {
                const now = performance.now();
                const isDoubleClick = (now - this.lastClickTime < 340) && this.lastClickedEntType === `${clicked.category}_${clicked.type}`;
                this.lastClickTime = now;
                this.lastClickedEntType = `${clicked.category}_${clicked.type}`;

                const tc = Math.floor(clicked.x / TILE_SIZE);
                const tr = Math.floor(clicked.y / TILE_SIZE);
                if (clicked.faction === 'player' || this.fogRevealed() || (this.fog[tr] && this.fog[tr][tc] > 0)) {
                    if (isDoubleClick && clicked.faction === 'player') {
                        const z = this.cam.zoom || 1.0;
                        const viewW = this.canvas.width / z;
                        const viewH = this.canvas.height / z;
                        for (const ent of this.entities) {
                            if (ent.faction === 'player' && ent.category === clicked.category && ent.type === clicked.type) {
                                if (ent.x >= this.cam.x && ent.x <= this.cam.x + viewW && ent.y >= this.cam.y && ent.y <= this.cam.y + viewH) {
                                    this.selectedIds.add(ent.id);
                                }
                            }
                        }
                    } else if (additive && this.selectedIds.has(clicked.id)) {
                        this.selectedIds.delete(clicked.id);
                    } else {
                        this.selectedIds.add(clicked.id);
                    }
                    if (clicked.faction === 'player') sfx.playRadioAck('select');
                }
            }
        } else {
            let foundUnit = false;
            for (const ent of this.entities) {
                if (ent.faction === 'player' && (ent.category === 'unit' || ent.category === 'vehicle')) {
                    const sp = (ent.roof || ent.roofClimb) ? this.roofDrawPos(ent) : ent;
                    if (sp.x >= x1 && sp.x <= x2 && sp.y >= y1 && sp.y <= y2) {
                        this.selectedIds.add(ent.id);
                        foundUnit = true;
                    }
                }
            }
            if (!foundUnit) {
                for (const ent of this.entities) {
                    if (ent.faction === 'player' && ent.category === 'building' && !ent.railFlat) {   // V14: track only when nothing else is in the box
                        if (ent.x >= x1 && ent.x <= x2 && ent.y >= y1 && ent.y <= y2) {
                            this.selectedIds.add(ent.id);
                            foundUnit = true;
                        }
                    }
                }
            }
            if (foundUnit) sfx.playRadioAck('select');
        }

        this.updateSelectionUI();
    },

    // Update 10: `queue` (Shift held) appends the order to each unit's command queue instead of replacing it
    issueRightClickOrder(wx, wy, queue = false) {
        if (this.getSelectedMobileForces().length) this._tutRc = (this._tutRc || 0) + 1;   // tutorial: "give an order"
        if (this.labRightClick(wx, wy, queue)) return;   // Story (lab): ground forces walk to the laboratory doors — the overlay opens on arrival
        if (this.convoyRightClick(wx, wy)) return;   // owner request (contracts update 2): a convoy follows one of the player's units
        if (this.shieldWallRightClick(wx, wy, queue)) return;   // owner request (V15): join a shield wall / advance with it
        if (this.railRightClick(wx, wy, queue)) return;   // V14: send a train to a station / board a train
        if (this.armsRightClick(wx, wy, queue)) return;   // towed mortar (barrage / hitch) and Strike Aircraft (gun run)
        // Army Command Center selected (no troops): the army being raised gathers here
        if ([...this.selectedIds].some(id => { const e = this.getEntityById(id); return e && e.type === 'armycmd' && e.faction === 'player' && !e.underConstruction; }) && this.getSelectedMobileForces().length === 0) { this.moveArmyRally(wx, wy); return; }
        const selectedProdBlds = this.entities.filter(e =>
            this.selectedIds.has(e.id) &&
            e.faction === 'player' &&
            e.category === 'building' &&
            ['hq', 'barracks', 'battalionhq', 'motorpool', 'housing'].includes(e.type)   // + housing: where released troops go (owner request)
        );
        if (selectedProdBlds.length > 0 && this.getSelectedMobileForces().length === 0) {
            selectedProdBlds.forEach(b => {
                b.rallyPoint = {
                    x: Math.max(136, Math.min(MAP_WIDTH - 136, wx)),
                    y: Math.max(72, Math.min(MAP_HEIGHT - 136, wy))
                };
            });
            this.pings.push({ x: wx, y: wy, color: '#3fb950', life: 0.6 });
            sfx.playRadioAck('confirm');
            this.showRadio(`RALLY POINT SET FOR ${selectedProdBlds.length} BUILDING(S).`);
            return;
        }

        const selectedArty = this.entities.filter(e =>
            this.selectedIds.has(e.id) && e.faction === 'player' && e.type === 'artillery'
        );
        if (selectedArty.length > 0 && this.getSelectedMobileForces().length === 0) {
            // V11: main-map bombardment is limited to each battery's automatic range (long range = Tactical Map mission)
            if (this.assignLocalBombardment(selectedArty, wx, wy, true) > 0) {
                this.pings.push({ x: wx, y: wy, color: '#ffa657', life: 0.7 });
                sfx.playRadioAck('confirm');
                this.showRadio('HOWITZER BATTERY LOCKED ON CONTINUOUS BARRAGE LOOP!');
            }
            this.updateSelectionUI();
            return;
        }

        const mobile = this.getSelectedMobileForces();
        if (mobile.length === 0) return;
        const mobileRepairs = mobile.some(u => u.type === 'engineer' || u.type === 'mechanic');

        let targetEnt = null;
        for (const ent of this.entities) {
            // Update 3 fog fix: unseen units can't be targeted; remembered (last-known) structures still can
            if (ent.faction !== 'player' && ent.category !== 'depot' && !this.isEntityVisible(ent) &&
                !(this.isMemoryEntity(ent) && this.knownStructures.has(ent.id))) continue;
            if (((ent.railFlat && !ent.underConstruction) || ent.category === 'traincar') && !((ent.ruined || (ent.category === 'traincar' && ent.hp < ent.maxHp)) && mobileRepairs)) continue;   // V14: finished track is ground (V14 world update: a ruin is a repair target for engineers)
            if (Math.hypot(ent.x - wx, ent.y - wy) <= ent.radius + 10) {
                targetEnt = ent;
                break;
            }
        }
        // V11: an item lying at a selected unit's feet is what the click means, not the unit itself
        if (targetEnt && mobile.includes(targetEnt)) {
            const it = this.entities.find(e => e.category === 'item' && Math.hypot(e.x - wx, e.y - wy) <= e.radius + 10 &&
                (this.isEntityVisible(e) || this.knownStructures.has(e.id)));
            if (it) targetEnt = it;
        }

        // 0. V14 (world update): infantry + right-click a city building's roof -> up the stairwell (Shift queues it)
        if (!targetEnt || (targetEnt.faction === 'player' && targetEnt.category !== 'building' && targetEnt.category !== 'item')) {
            const hit = this.roofAtPoint(wx, wy);
            const inf = hit ? mobile.filter(u => this.canUseRoof(u)) : [];
            if (hit && inf.length) {
                this.issueRoofOrder(inf, hit, queue);
                const rest = mobile.filter(u => !inf.includes(u));
                if (rest.length) {
                    const b = hit.b, fx = b.x + b.pxW / 2, fy = b.y + b.pxH + 28;
                    const slots = this.computeFormationPositions(rest, fx, fy);
                    this.issueOrders(rest, (u, idx) => ({ kind: 'move', x: slots[idx].x, y: slots[idx].y }), queue);
                }
                return;
            }
        }

        // 0. owner request (V15 additions): right-click a finished Training Center -> the eligible units go in and train
        //    (engineers / mechanics in the selection repair it instead when it is damaged)
        if (targetEnt && this.isTrainingCenter(targetEnt) && !(targetEnt.hp < targetEnt.maxHp && mobile.some(u => u.type === 'engineer' || u.type === 'mechanic'))) {
            if (this.orderTraining(mobile, targetEnt, queue)) return;
        }
        // owner request (V15): right-click a finished Barracks Housing block -> the troops go inside and rest (barracks-rest.js)
        if (targetEnt && this.isRestHouse(targetEnt) && !(targetEnt.hp < targetEnt.maxHp && mobile.some(u => u.type === 'engineer' || u.type === 'mechanic'))) {
            if (this.orderRest(mobile, targetEnt, queue)) return;
        }

        // 0. Update 5: aircraft selected + right-click a finished Airbase -> fly there, land and store
        if (targetEnt && targetEnt.faction === 'player' && targetEnt.type === 'airbase' && !targetEnt.underConstruction) {
            const aircraft = mobile.filter(u => u.canFly);
            if (aircraft.length > 0) {
                this.orderStoreAircraft(aircraft, targetEnt, queue);
                return;
            }
        }

        // 0. Update 10: engineers + right-click an unfinished blueprint -> go and build it (Shift queues it)
        if (targetEnt && targetEnt.faction === 'player' && targetEnt.category === 'building' && targetEnt.underConstruction) {
            const engs = mobile.filter(u => u.type === 'engineer');
            if (engs.length > 0) {
                this.issueOrders(engs, { kind: 'build', bldId: targetEnt.id }, queue);
                this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#f2cc60', life: 0.6 });
                sfx.playRadioAck('confirm');
                this.showRadio(`🏗 ${engs.length} ENGINEER(S) ${queue ? 'QUEUED FOR' : 'MOVING TO BUILD'} ${targetEnt.name.toUpperCase()}.`);
                return;
            }
        }

        // 0. V13 fix: engineers + right-click a structure marked for dismantling -> go and help take it down (Shift queues)
        if (targetEnt && targetEnt.faction === 'player' && targetEnt.category === 'building' && targetEnt.dismantle && !targetEnt.underConstruction) {
            const engs = mobile.filter(u => u.type === 'engineer');
            if (engs.length > 0) {
                this.issueOrders(engs, { kind: 'dismantle', bldId: targetEnt.id }, queue);
                this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#ffa657', life: 0.6 });
                sfx.playRadioAck('confirm');
                this.showRadio(`⛏ ${engs.length} ENGINEER(S) ${queue ? 'QUEUED TO DISMANTLE' : 'MOVING TO DISMANTLE'} ${targetEnt.name.toUpperCase()}.`);
                return;
            }
        }

        // 0. V11: right-click a special item lying on the ground -> the nearest compatible unit goes to pick it up
        if (targetEnt && targetEnt.category === 'item') {
            this.orderPickup(mobile, targetEnt, queue);
            return;
        }

        // 0. Update 10: infantry + right-click a finished wall section -> climb onto it (elevated firing position)
        //    (owner request after the Formation System Revamp: engineers / mechanics in the selection REPAIR a damaged
        //    section instead of climbing it; everyone else still climbs)
        if (targetEnt && this.isMountableWall(targetEnt)) {
            const fixers = this.isRepairable(targetEnt) ? mobile.filter(u => u.type === 'engineer' || u.type === 'mechanic') : [];
            if (fixers.length) {
                this.issueOrders(fixers, { kind: 'repair', targetId: targetEnt.id }, queue);
                this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#3fb950', life: 0.6 });
                sfx.playRadioAck('confirm');
                this.showRadio(targetEnt.ruined ? `🛠 ${fixers.length} REPAIRER(S) RESTORING ${this.ruinName(targetEnt)} — ${this.ruinStatusText(targetEnt)}.` : `🔧 ${fixers.length} REPAIRER(S) ${queue ? 'QUEUED FOR' : 'REPAIRING'} THE WALL SECTION.`);
            }
            const infantry = mobile.filter(u => u.category === 'unit' && !u.isAir && u.onWall !== targetEnt.id && !fixers.includes(u));
            if (fixers.length && !infantry.length) return;
            if (infantry.length > 0) {
                const alloc = this.allocateWallSlots(infantry, targetEnt);
                if (alloc.length === 0) {
                    sfx.playRadioAck('alert');
                    this.showRadio('🧱 NO FREE POSITIONS ON THAT WALL (2 SOLDIERS PER SECTION).');
                    return;
                }
                alloc.forEach(a => this.issueOrders([a.unit], { kind: 'mount', wallId: a.wallId }, queue));
                const left = infantry.length - alloc.length;
                this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#d4bc90', life: 0.6 });
                sfx.playRadioAck('confirm');
                this.showRadio(`🧱 ${alloc.length} SOLDIER(S) CLIMBING ONTO THE WALL${left > 0 ? ` (${left} LEFT BELOW — NO ROOM)` : ''}.`);
                return;
            }
        }

        // 0. Update 6: airborne transport helicopter(s) + right-click a friendly soldier -> fly over & winch them aboard
        if (targetEnt && targetEnt.faction === 'player' && targetEnt.category === 'unit' && !mobile.includes(targetEnt)) {
            const helis = mobile.filter(u => u.canFly && !u.supply && u.capacity > 0 && !PLANE_TYPES.has(u.type));
            if (helis.length > 0 && helis.length === mobile.length) {
                this.queueHoistPickup(helis, targetEnt);
                return;
            }
        }

        // 0a. Update 5: only supply vehicles selected + right-click a friendly -> resupply it (or transfer to a supply vehicle)
        // V13: a right-clicked VEHICLE is never an implicit supply action any more. A compatible transport (the Transport
        // Chinook) is BOARDED — handled by the ordinary boarding rules in step 1 (landed, free seats, seat cost by size,
        // Shift queue, Stop); any other vehicle gets a hint and the ordinary right-click. TRANSFER [F] and DIRECT
        // RESUPPLY [J] in the action panel are the explicit supply actions; right-clicking a friendly SOLDIER still sends
        // the truck over to resupply them (no boarding is possible there, so nothing conflicts).
        let supplyClickHint = null;
        if (targetEnt && mobile.length > 0 && mobile.every(u => u.supply) && targetEnt.faction === 'player' &&
            targetEnt.category === 'vehicle' && !mobile.includes(targetEnt)) {
            if (!(this.isTransportVehicle(targetEnt) && mobile.some(u => !u.isAir))) {
                supplyClickHint = `📦 ${targetEnt.name.toUpperCase()} CANNOT CARRY ${mobile.length > 1 ? 'SUPPLY VEHICLES' : mobile[0].name.toUpperCase()} — USE ${targetEnt.supply ? 'TRANSFER [F]' : 'DIRECT RESUPPLY [J]'} IN THE ACTION PANEL TO ${targetEnt.supply ? 'MOVE SUPPLIES' : 'RESUPPLY IT'}.`;
            }
        } else if (targetEnt && mobile.length > 0 && mobile.every(u => u.supply) && targetEnt.faction === 'player' &&
            targetEnt.category === 'unit' && !mobile.includes(targetEnt)) {
            const sv = mobile[0];
            if (targetEnt.supply) {
                if (queue) this.issueOrders([sv], { kind: 'gotransfer', targetId: targetEnt.id }, true);
                else this.startTransferTo(sv, targetEnt);
            } else {
                const nRun = this.issueOrders(mobile, { kind: 'resupply', targetId: targetEnt.id }, queue);
                this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#f2cc60', life: 0.6 });
                sfx.playRadioAck(nRun || queue ? 'confirm' : 'alert');
                if (!nRun && !queue && mobile.every(u => u.cargoMode === 'resource')) this.showRadio('🚚 RESOURCE MODE — SWITCH THE TRUCK TO SUPPLY MODE [G] TO RESUPPLY TROOPS.');   // V13
                else this.showRadio(`📦 SUPPLY RUN TO ${targetEnt.name.toUpperCase()}${queue ? ' QUEUED' : ''}.`);
            }
            return;
        }

        if (supplyClickHint) { sfx.playRadioAck('alert'); this.showRadio(supplyClickHint); }

        // 0b. Update 3: Medic selected + right-click an infected friendly -> cure them
        if (targetEnt && targetEnt.infected && this.isFriendlyHuman(targetEnt)) {
            const medics = mobile.filter(u => this.isMedicUnit(u));   // V13: + HAVOC Combat Medic
            if (medics.length > 0) {
                const m = queue ? this.queueTreatment(medics, targetEnt) : this.assignTreatment(medics, targetEnt);
                if (m) {
                    sfx.playRadioAck('confirm');
                    this.showRadio(`✚ MEDIC MOVING TO TREAT ${targetEnt.name.toUpperCase()}.`);
                } else {
                    sfx.playRadioAck('alert');
                    this.showRadio('✚ SELECTED MEDICS HAVE NO TREATMENTS LEFT — WAIT FOR RECHARGE.');
                }
                return;
            }
        }

        // 1. Right-click friendly Vehicle -> Embark Infantry up to Capacity
        // (Update 4: abandoned civilian vehicles can be boarded too — the first soldier in becomes the driver)
        if (targetEnt && (targetEnt.faction === 'player' || targetEnt.abandoned) && targetEnt.category === 'vehicle') {
            const infantry = mobile.filter(u => u.category === 'unit' && u.id !== targetEnt.id);
            // Update 10.1 fix: ground vehicles can drive aboard a LANDED Transport Chinook (seat cost by size)
            const transport = this.isTransportVehicle(targetEnt);
            const vehicles = transport ? mobile.filter(u => u.category === 'vehicle' && !u.isAir && u.id !== targetEnt.id) : [];
            if (infantry.length > 0 && targetEnt.canFly && !targetEnt.landed && targetEnt.faction === 'player') {
                // Update 6: an airborne helicopter winches troops up by rope, one at a time
                this.orderHoistToHeli(infantry, targetEnt);
                if (vehicles.length) this.showRadio(`🚁 LAND ${targetEnt.name.toUpperCase()} [O] BEFORE VEHICLES CAN DRIVE ABOARD.`);
                return;
            }
            if (vehicles.length > 0 && targetEnt.canFly && !targetEnt.landed) {
                sfx.playRadioAck('alert');
                this.showRadio(`🚁 LAND ${targetEnt.name.toUpperCase()} [O] BEFORE VEHICLES CAN DRIVE ABOARD.`);
                return;
            }
            const boarders = infantry.concat(vehicles);
            if (boarders.length > 0) {
                if (targetEnt.capacity === 0) {
                    this.showRadio(`${targetEnt.name.toUpperCase()} CARRIES 0 PASSENGERS (CREW ONLY).`);
                    sfx.playRadioAck('alert');
                    return;
                }
                let openSeats = targetEnt.capacity - this.passengerLoad(targetEnt);
                for (const e of this.entities) if ((e.category === 'unit' || e.category === 'vehicle') && e.state === 'board' && e.targetId === targetEnt.id && !boarders.includes(e)) openSeats -= this.passengerSlots(e);
                if (openSeats <= 0) {
                    this.showRadio(`${targetEnt.name.toUpperCase()} IS AT FULL CAPACITY (${this.passengerLoad(targetEnt)}/${targetEnt.capacity}).`);
                    sfx.playRadioAck('alert');
                    return;
                }
                // troops first (1 seat each), then vehicles that still fit
                const boarding = [];
                let left = 0;
                for (const u of boarders) { const s = this.passengerSlots(u); if (s <= openSeats) { boarding.push(u); openSeats -= s; } else left++; }
                if (boarding.length === 0) {
                    sfx.playRadioAck('alert');
                    this.showRadio(`${targetEnt.name.toUpperCase()}: NOT ENOUGH FREE SEATS (${this.passengerLoad(targetEnt)}/${targetEnt.capacity}) FOR THAT VEHICLE.`);
                    return;
                }
                this.issueOrders(boarding, { kind: 'board', targetId: targetEnt.id }, queue);

                this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#58a6ff', life: 0.6 });
                sfx.playRadioAck('confirm');
                const nv = boarding.filter(u => u.category === 'vehicle').length;
                const what = nv ? `${boarding.length - nv} TROOPS + ${nv} VEHICLE(S)` : `${boarding.length} TROOPS`;
                if (left > 0) {
                    this.showRadio(`${what} BOARDING ${targetEnt.name.toUpperCase()} (${left} LEFT OUTSIDE — NOT ENOUGH SEATS).`);
                } else {
                    this.showRadio(`${what} MOVING TO BOARD ${targetEnt.name.toUpperCase()}.`);
                }
                return;
            }
        }

        // 1b. Right-click Locked Survivor Shelter -> Move to door & unlock it
        if (targetEnt && targetEnt.category === 'shelter') {
            if (targetEnt.opened) {
                this.showRadio('THIS SHELTER HAS ALREADY BEEN CLEARED.');
            } else {
                const ground = mobile.filter(u => !u.isAir);
                if (ground.length === 0) {
                    this.showRadio('AIRCRAFT CANNOT REACH THE SHELTER DOOR — SEND A GROUND UNIT.');
                    sfx.playRadioAck('alert');
                    return;
                }
                ground.sort((a, b) => Math.hypot(a.x - targetEnt.x, a.y - targetEnt.y) - Math.hypot(b.x - targetEnt.x, b.y - targetEnt.y));
                const breacher = ground[0];
                this.issueOrders([breacher], { kind: 'unlock', targetId: targetEnt.id }, queue);
                const others = mobile.filter(u => u !== breacher);
                if (others.length > 0) {
                    const slots = this.computeFormationPositions(others, targetEnt.x, targetEnt.y + 40);
                    this.issueOrders(others, (u, idx) => ({ kind: 'move', x: slots[idx].x, y: slots[idx].y }), queue);
                }
                this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#56d4dd', life: 0.7 });
                sfx.playRadioAck('confirm');
                this.showRadio(`${breacher.name.toUpperCase()} MOVING TO BREACH THE LOCKED SHELTER DOOR.`);
                return;
            }
        }

        // 2. Right-click Hostile (Zombie, Hive, Mercenary or Bandit Structure) -> Attack Target
        //    (the V9 behaviour: the unit heads for the target; a strict target, if set, stays the only thing it fires at)
        // owner request (V15): an invincible SAM site is never attacked — the click is an ordinary move
        if (targetEnt && targetEnt.samSite) { this.showRadio('🚀 SAM SITES ARE INVULNERABLE — THEY CANNOT BE DESTROYED.'); targetEnt = null; }
        if (targetEnt && this.areHostile('player', targetEnt.faction)) {
            this.issueOrders(mobile, { kind: 'attack', targetId: targetEnt.id }, queue);
            this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#f85149', life: 0.6 });
            sfx.playRadioAck('confirm');
            return;
        }

        // V13 (resource storage): salvage -> Resource Mode trucks recover it; a storage node -> Resource Mode trucks load /
        // unload there, engineers carrying spare materials return them
        if (targetEnt && (targetEnt.category === 'resdrop' || this.isStorageNode(targetEnt)) && this.resRightClick(mobile, targetEnt, queue)) {
            this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#f2cc60', life: 0.6 });
            return;
        }

        // 3. Right-click Supply Crate -> Scavenge
        if (targetEnt && targetEnt.category === 'crate') {
            this.issueOrders(mobile, { kind: 'scavenge', targetId: targetEnt.id }, queue);
            this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#f2cc60', life: 0.6 });
            sfx.playRadioAck('confirm');
            return;
        }

        // 4. Right-click Unclaimed Supply Depot with Engineer -> Auto-Claim Collector
        //    (Update 10: drops the blueprint and sends the selected engineers to build it)
        if (targetEnt && targetEnt.category === 'depot' && !targetEnt.claimedBy) {
            const engs = mobile.filter(u => u.type === 'engineer');
            if (engs.length) {
                const def = BUILDING_DEFS.collector;
                const pay = this.planSitePayment(targetEnt.x, targetEnt.y, def.scrap, def.fuel || 0, def.size * TILE_SIZE / 2);   // V13: network or engineer delivery
                if (pay.mode) {
                    if (pay.mode === 'direct') this.spendAt(targetEnt, def.scrap, def.fuel || 0);
                    const col = this.createBuilding('collector', targetEnt.x, targetEnt.y, true);
                    this.startConstruction(col);
                    if (pay.mode === 'deliver') this.payOrDeliver(col, def.scrap, def.fuel || 0, 'build', null, {});
                    col.depotId = targetEnt.id;
                    col.scrapRate = targetEnt.scrapRate;
                    col.fuelRate = targetEnt.fuelRate;
                    targetEnt.claimedBy = col.id;
                    this.issueOrders(engs, { kind: 'build', bldId: col.id }, queue);
                    sfx.playRadioAck('build');
                    this.showRadio(`DEPOT CLAIMED — COLLECTOR BLUEPRINT PLACED (${def.buildTime}s OF ENGINEER WORK): +${col.scrapRate} SCRAP, +${col.fuelRate} FUEL.`);
                    this.updateSelectionUI();
                    return;
                } else {
                    this.showRadio(`NEED ${def.scrap} SCRAP TO BUILD RESOURCE COLLECTOR.`);
                    sfx.playRadioAck('alert');
                }
            }
        }

        // 5. Right-click Damaged Friendly Building or Vehicle with Engineer -> Repair
        if (targetEnt && targetEnt.faction === 'player' && (targetEnt.category === 'building' || targetEnt.category === 'vehicle' || targetEnt.category === 'traincar') &&
            targetEnt.hp < targetEnt.maxHp && !targetEnt.underConstruction) {
            const engineers = mobile.filter(u => u.type === 'engineer' || u.type === 'mechanic');
            if (engineers.length > 0) {
                this.issueOrders(engineers, { kind: 'repair', targetId: targetEnt.id }, queue);
                this.pings.push({ x: targetEnt.x, y: targetEnt.y, color: '#3fb950', life: 0.6 });
                sfx.playRadioAck('confirm');
                if (targetEnt.category === 'traincar' && !targetEnt.ruined) { const c = this.trainRepairTotal(targetEnt); this.showRadio(`🔧 REPAIRING ${(this.railTrainOfCar(targetEnt) || { name: 'TRAIN' }).name.toUpperCase()} — ABOUT ${c.scrap} SCRAP${c.fuel ? ' / ' + c.fuel + ' OIL' : ''} FOR THIS CAR (TRAIN HELD WHILE REPAIRED).`); return; }
                this.showRadio(targetEnt.ruined ? `🛠 ${engineers.some(e => e.type === 'mechanic') ? 'MECHANIC' : 'ENGINEER'} RESTORING ${this.ruinName(targetEnt)} — ${this.ruinStatusText(targetEnt)}.` : `${engineers.some(e => e.type === 'mechanic') ? 'MECHANIC' : 'ENGINEER'} REPAIRING ${targetEnt.name.toUpperCase()}.`);
                return;
            }
        }

        // Update 5: landed helicopters had to take off before they could move — V11.6: the move order lifts them off
        // automatically (applyOrder -> ensureAirborneForMove); one that cannot fly (no fuel) reports that itself
        const landedHelis = mobile.filter(u => u.landed && u.canFly && HELI_TYPES.has(u.type) && !this.heliFuelEmpty(u));
        if (landedHelis.length > 0 && !queue) this.showRadio(`🛫 ${landedHelis.length === 1 ? landedHelis[0].name.toUpperCase() : landedHelis.length + ' HELICOPTERS'} LIFTING OFF — PROCEEDING TO THE DESTINATION.`);

        // 6. Standard Tactical Formation Move Order (Update 10: Shift appends a waypoint; V11.2: a rotated formation
        //    preview, if one is active, supplies the facing and is consumed by the order)
        const fp = this.formPreview;
        this.issueFormationMove(mobile, wx, wy, queue, fp && typeof fp.facing === 'number' ? fp.facing : null);
        if (fp && !queue) { this.formPreview = null; this._formCache = null; }
        else if (fp) { fp.x = wx; fp.y = wy; }
    },

    // V11.2: the formation move itself (shared by the right-click order and the formation preview's click)
    issueFormationMove(mobile, wx, wy, queue, facing = null) {
        const meta = {};
        if (this.shieldWallUnits(mobile).length === 1) this.dissolveShieldWall(mobile);   // owner request (V15): one man alone is no shield wall
        const slots = this.computeFormationPositions(mobile, wx, wy, facing, meta);
        const wall = meta.sw ? this.shieldWallForMove(meta.sw, mobile, meta.heading) : null;
        const wallPace = wall ? Math.min(...mobile.filter(u => meta.sw.pos.has(u.id)).map(u => u.speed || 80)) : 0;
        // Formation System Revamp: a custom formation's behaviour travels with each unit's move order (stance, facing, pace)
        const pace = this.formationPace(meta.def, mobile);
        this.issueOrders(mobile, (u, idx) => {
            if (wall && meta.sw.pos.has(u.id)) return this.shieldWallOrder(wall, u, slots[idx], wallPace);
            const o = { kind: 'move', x: slots[idx].x, y: slots[idx].y };
            if (meta.sp < FORM_SPACING_RULES.tightBelow && u.category === 'unit') o.sp = meta.sp;   // owner request (V15): close formation → exact footwork
            const form = this.formationOrderInfo(meta, u, pace);
            if (form) o.form = form;
            return o;
        }, queue);
        this.noteArmyMove(mobile, wx, wy, meta.heading);   // Army Command Center: replacements follow the army
        this.noteFormMove(mobile, wx, wy, meta.heading, queue, slots);   // owner request (V15): − SPACING + re-forms troops that stand there
        this.pings.push({ x: wx, y: wy, color: queue ? '#56d4dd' : '#3fb950', life: 0.55 });
        if (mobile.some(u => u.category === 'vehicle' && !u.canFly)) sfx.playEngine();
        sfx.playRadioAck('confirm');
    },

    unloadVehiclePassengers(veh) {
        if (!veh.passengers || veh.passengers.length === 0) return;
        if (this.samAirBlock(veh, true)) return;   // V14 fix: nothing leaves an aircraft in SAM-defended New Jersey airspace
        // Update 5: airborne helicopters fast-rope troops down one at a time
        if (veh.canFly && !veh.landed) {
            const troops = veh.passengers.filter(p => p.category !== 'vehicle').length;
            if (troops === 0) { sfx.playRadioAck('alert'); this.showRadio(`🚁 ${veh.name.toUpperCase()}: VEHICLES CAN ONLY BE UNLOADED ON THE GROUND — LAND [O] FIRST.`); return; }
            veh.rappelAll = true;
            veh.rappelCooldown = 0;
            this.showRadio(`🪢 ${veh.name.toUpperCase()} FAST-ROPING ${troops} TROOPS — ONE AT A TIME${troops < veh.passengers.length ? ' (VEHICLES STAY ABOARD UNTIL LANDED)' : ''}. STOP [X] INTERRUPTS IT.`);
            return;
        }
        const count = veh.passengers.length;
        veh.passengers.forEach((p, idx) => {
            const ang = (idx / count) * Math.PI * 2;
            p.x = Math.max(136, Math.min(MAP_WIDTH - 136, veh.x + Math.cos(ang) * (veh.radius + 18)));
            p.y = Math.max(72, Math.min(MAP_HEIGHT - 136, veh.y + Math.sin(ang) * (veh.radius + 18)));
            p.state = 'idle';
            p.targetId = null;
            p.targetPos = null;
            p.orders = [];
            p._removed = false;
            this.entities.push(p);
        });
        veh.passengers = [];
        sfx.playRadioAck('confirm');
        this.showRadio(`${veh.name.toUpperCase()} DISEMBARKED ${count} TROOPS.`);
        this.checkAbandonVehicle(veh);
        this.recalcPopulation();
        this.updateSelectionUI();
    },

    // Update 4: a civilian vehicle left with nobody inside is abandoned again (neutral, can't be driven)
    checkAbandonVehicle(veh) {
        if (!veh || !veh.civilian || veh.passengers.length > 0 || veh.abandoned) return;
        veh.abandoned = true;
        veh.faction = 'neutral';
        veh.state = 'idle';
        veh.targetPos = null;
        veh.targetId = null;
        veh.name = veh.name.replace('Commandeered ', 'Abandoned ');
        this.selectedIds.delete(veh.id);
    },

    unloadSinglePassenger(veh, paxIndex) {
        if (!veh.passengers || paxIndex < 0 || paxIndex >= veh.passengers.length) return;
        if (this.samAirBlock(veh, true)) return;   // V14 fix
        if (veh.canFly && !veh.landed) {
            if (veh.passengers[paxIndex].category === 'vehicle') { sfx.playRadioAck('alert'); this.showRadio(`🚁 ${veh.name.toUpperCase()}: VEHICLES CAN ONLY BE UNLOADED ON THE GROUND — LAND [O] FIRST.`); return; }
            this.rappelPassenger(veh, paxIndex); return;
        }
        const [p] = veh.passengers.splice(paxIndex, 1);
        const ang = Math.random() * Math.PI * 2;
        p.x = Math.max(136, Math.min(MAP_WIDTH - 136, veh.x + Math.cos(ang) * (veh.radius + 18)));
        p.y = Math.max(72, Math.min(MAP_HEIGHT - 136, veh.y + Math.sin(ang) * (veh.radius + 18)));
        p.state = 'idle';
        p.targetId = null;
        p.targetPos = null;
        p.orders = [];
        p._removed = false;
        this.entities.push(p);
        sfx.playRadioAck('confirm');
        this.checkAbandonVehicle(veh);
        this.recalcPopulation();
        this.updateSelectionUI();
    },

    // Update 10: STOP also clears the command queue and any strict target; HOLD keeps the strict target
    // V11.3: STOP interrupts EVERY cancellable action a unit is executing — see stopUnit — not only movement
    commandStop() {
        const mobile = this.getSelectedMobileForces();
        mobile.forEach(u => this.stopUnit(u));
        sfx.playRadioAck('select');
        this.updateCommandGrid();
        this.updateSelectionUI();
    },

    // V11.3: the universal Stop for one unit / vehicle / aircraft. Cancels what is still cancellable — movement, attack
    // & pursuit orders, boarding / unloading, construction work (progress stays), repairs, treatments, item errands,
    // supply runs & the waiting list, rope pickups, RAPPEL ALL (troops already down stay down, the rest stay aboard),
    // airbase store runs — and the whole Shift queue. It never reverses what is finished (rounds in the air, a soldier
    // already on the rope or ladder completes that transition), never refunds anything and keeps the unit's settings
    // (Auto Pursue, equipment, zones, Hold is released like before).
    stopUnit(u) {
        if (!u || u._removed) return;
        const wasPlaneStore = u.state === 'tostore';
        this.abortAutoTakeoff(u);   // V11.6: stopped before an automatic takeoff finished -> sets back down
        // rope pickups queued on a helicopter: the waiting soldiers are released; a hoist already on the rope finishes
        if (u.pickupQueue && u.pickupQueue.length) {
            for (const id of u.pickupQueue) { const w = this.getEntityById(id); if (w && (w.state === 'hoistwait' || w.state === 'hoist') && w.targetId === u.id) { w.state = 'idle'; w.targetId = null; } }
            u.pickupQueue = [];
        }
        if (u.rappelAll) { u.rappelAll = false; u.rappelCooldown = 0; }   // the remaining passengers stay aboard
        // construction / repair / treatment / supply jobs in progress. The site / job that was stopped is remembered so the
        // idle engineer (auto-join) or mechanic (auto-repair) does not pick the very same task up again by itself a
        // second later — a new player order (applyOrder) lifts that
        if ((u.state === 'build' || u.state === 'repair' || u.state === 'dismantle') && u.targetId) u._autoBlock = u.targetId;   // V13 fix: + dismantling (the structure stays marked)
        if (u.state === 'dismantle' && u.targetId) { const b = this.getEntityById(u.targetId); if (b && b.dWorkers) { const i = b.dWorkers.indexOf(u.id); if (i !== -1) b.dWorkers.splice(i, 1); } }
        if (u.state === 'build' && u.targetId) { const b = this.getEntityById(u.targetId); if (b && b.workers) { const i = b.workers.indexOf(u.id); if (i !== -1) b.workers.splice(i, 1); } }
        u.building = false; u.repairing = false; u.dismantling = false; u._mountT = 0;
        if (u.supply) { u.pending = []; u._runStarted = null; }
        if (u.fd) { if (this.fdReleaseClaims) this.fdReleaseClaims(u); u.fd.job = null; u.fd.status = u.zone ? 'WAITING' : 'NO ZONE'; }
        u.installItemId = null; u.storeItemId = null;
        u.roofGo = null; u._rpath = null;   // V14 (world update): a roof order ends (a climb in progress finishes, then the unit holds)
        if (u.layJob) { u.layJob = null; u.layP = null; }   // V14 (track layer): STOP ends an aerial track job
        if (u.type === 'bomber' && u.category === 'vehicle') { u.bombRun = null; u.volley = null; }
        if (u.type === 'strikejet' && u.category === 'vehicle') { u.strike = null; }   // Strike Aircraft: abandons the gun run / rocket strike (unused ammunition stays aboard)
        if (u.type === 'mortar' && u.category === 'vehicle') {   // towed mortar: STOP = cease fire and drop its fire mission
            u.bombardTarget = null; u.bombardLoop = false;
            const ms = this.activeMissionFor(u); if (ms) this.finishMission(ms, 'cancelled');
        }
        if (u.state === 'rsalvo') { u._rsFired = false; u._rsT = 0; }   // rocket truck: FIRE SALVO order dropped (a salvo already on the rails finishes)   // V13: aborts a bombing mission / the rest of a volley (unreleased bombs stay aboard)
        this.onResStop(u);   // V13 (resource storage): leaves a material delivery (keeps what it carries); truck loading ends with the state
        this.clearOrders(u);
        u.strictTargetId = null;
        u.state = 'idle';
        u.holdPosition = false;
        { const w = this.shieldWallOf(u); if (w) w.halt = true; }   // owner request (V15): a stopped shield wall closes up where it stands
        this.clearFormationBehaviour(u);   // Formation System Revamp: STOP also ends a custom formation's slot behaviour
        u.targetPos = null;
        u.targetId = null;
        if (u.nav) u.nav.path = null;
        if (!wasPlaneStore && u.canFly && PLANE_TYPES.has(u.type)) { u.orbit = { x: u.x, y: u.y }; u.run = null; }
    },

    commandHold() {
        const mobile = this.getSelectedMobileForces();
        mobile.forEach(u => {
            if (this.isQueueModifier(null) && (u.state !== 'idle' || (u.orders && u.orders.length))) { u.orders.push({ kind: 'hold' }); return; }
            this.clearOrders(u);
            { const w = this.shieldWallOf(u); if (w && u.state === 'move') w.halt = true; }   // owner request (V15): the shield wall holds where it is
            u.state = 'idle';
            u.holdPosition = true;
            u.targetPos = null;
            u.targetId = null;
            u.building = false;
        });
        sfx.playRadioAck('select');
        this.showRadio('SQUAD HOLDING STREET POSITION.');
    },

    // Update 10: Strict Targeting toggle button — enters target selection, or clears an active strict target
    commandStrictTarget() {
        const armed = this.getSelectedMobileForces().filter(u => !u.unarmed);
        if (armed.length === 0) return;
        if (armed.some(u => u.strictTargetId)) {
            armed.forEach(u => { u.strictTargetId = null; });
            this.targetingMode = null;
            sfx.playRadioAck('select');
            this.showRadio('🎯 STRICT TARGETING CLEARED — UNITS RETURN TO NORMAL TARGET SELECTION.');
            this.updateCommandGrid();
            return;
        }
        this.buildPlacementType = null;
        this.updateRotateButtonUI();
        this.targetingMode = (this.targetingMode === 'strict') ? null : 'strict';
        if (this.targetingMode) this.showRadio('🎯 STRICT TARGET: CLICK AN ENEMY — SELECTED UNITS WILL FIRE ONLY AT IT (RIGHT-CLICK TO CANCEL).');
        this.updateCommandGrid();
    },

    // Update 10: medic treatment appended to a medic's queue (Shift)
    queueTreatment(medics, patient) {
        if (!patient || !patient.infected) return null;
        let best = null, bestD = Infinity;
        for (const m of medics) {
            if (m.type !== 'medic' || !(m.treatCharges > 0)) continue;
            const d = Math.hypot(m.x - patient.x, m.y - patient.y);
            if (d < bestD) { bestD = d; best = m; }
        }
        if (!best) return null;
        this.issueOrders([best], { kind: 'treat', targetId: patient.id }, true);
        this.pings.push({ x: patient.x, y: patient.y, color: '#7ee787', life: 0.7 });
        return best;
    },

    executeTargetingClick(wx, wy, queue = false) {
        if (this.targetingMode === 'army_rally') { this.confirmArmyPlacement(wx, wy); return; }   // Army Command Center
        if (this.targetingMode === 'convoy_follow') { this.confirmConvoyFollow(wx, wy); return; }   // owner request (contracts update 2)
        if (this.targetingMode === 'protect') { this.confirmProtectClick(wx, wy, queue); return; }   // V15: PROTECT UNIT
        if (this.targetingMode === 'wall_add') { this.confirmWallAdd(wx, wy); return; }   // owner request (V15): shield wall ADD TROOPS
        if (this.targetingMode === 'wall_remove') { this.confirmWallRemove(wx, wy); return; }   // owner request (V15): shield wall REMOVE TROOPS
        if (this.targetingMode === 'railsend') { this.executeRailSendClick(wx, wy); return; }   // V14
        if (this.targetingMode === 'raillay' || this.targetingMode === 'heliraillay') { this.executeTrackLayClick(wx, wy); return; }   // V14 (track layer)
        // V11: HQ Special Items Storage -> DEPLOY ITEM on open ground near the Command Center
        if (this.targetingMode === 'deployitem') {
            if (this.deployItemFromHq(this._deployItemId, wx, wy)) { this.targetingMode = null; this._deployItemId = null; this.updateSelectionUI(); }
            return;
        }
        // V11: mechanic mounts a radio on a vehicle / aircraft
        if (this.targetingMode === 'installitem') {
            const mech = this.getEntityById(this._installMechId);
            let veh = null, best = Infinity;
            for (const e of this.entities) {
                if (e.category !== 'vehicle' || e.faction !== 'player') continue;
                const d = Math.hypot(e.x - wx, e.y - wy);
                if (d <= (e.radius || 16) + 14 && d < best) { best = d; veh = e; }
            }
            if (!mech || !veh) { sfx.playRadioAck('alert'); this.showRadio('🔧 CLICK A FRIENDLY VEHICLE OR AIRCRAFT (RIGHT-CLICK TO CANCEL).'); return; }
            if (this.orderInstallItem(mech, this._installItemId, veh, queue)) { this.targetingMode = null; this._installItemId = null; this.updateSelectionUI(); }
            return;
        }
        // V13 (bomber payloads): TARGET LOCATION (point) / carpet strip (rotated with hold-R)
        if (this.targetingMode === 'bomb_loc' || this.targetingMode === 'bomb_carpet') {
            this.confirmBomberTarget(wx, wy, queue);
            return;
        }
        // Rocket truck update: FIRE SALVO ground point
        if (this.targetingMode === 'rocket_salvo') { this.confirmRocketSalvo(wx, wy, queue); return; }
        // Towed mortar: barrage / single salvo point, or the piece a tow vehicle should hitch
        if (this.targetingMode === 'mortar_loop' || this.targetingMode === 'mortar_once') { this.confirmMortarBombardment(wx, wy); return; }
        if (this.targetingMode === 'hitch') { this.confirmHitchClick(wx, wy, queue); return; }
        // Strike Aircraft: gun-run strip (hold-R rotates) / rocket zone
        if (this.targetingMode === 'jet_gunrun' || this.targetingMode === 'jet_rockets') { this.confirmStrikeJetTarget(wx, wy, queue); return; }
        // V13: HAVOC Demolitionist — OBLITERATION on the (rotated) sheaf centre
        if (this.targetingMode === 'obliterate') {
            this.executeObliteration(wx, wy);
            return;
        }
        // V11: A-10 strike point
        if (this.targetingMode === 'airstrike') {
            if (this.executeAirstrikeAt(wx, wy)) { this.targetingMode = null; this._useItemId = null; this._useUnitId = null; this._airstrikeAngle = null; if (this.rot) this.rot.held = false; this.updateSelectionUI(); }
            return;
        }
        if (this.targetingMode === 'strict') {
            let target = null, best = Infinity;
            for (const e of this.entities) {
                if (!this.areHostile('player', e.faction) || typeof e.hp !== 'number') continue;
                if (!this.isEntityVisible(e) && !(this.isMemoryEntity(e) && this.knownStructures.has(e.id))) continue;
                const d = Math.hypot(e.x - wx, e.y - wy);
                if (d <= (e.radius || 10) + 12 && d < best) { best = d; target = e; }
            }
            if (!target) {
                sfx.playRadioAck('alert');
                this.showRadio('🎯 CLICK A VISIBLE ENEMY TO ASSIGN AS THE STRICT TARGET (RIGHT-CLICK TO CANCEL).');
                return;
            }
            const n = this.setStrictTarget(this.getSelectedMobileForces(), target, queue);
            this.pings.push({ x: target.x, y: target.y, color: '#ff7b72', life: 0.8, maxLife: 0.8 });
            sfx.playRadioAck('confirm');
            this.showRadio(`🎯 STRICT TARGET ${queue ? 'QUEUED' : 'SET'}: ${n} UNIT(S) WILL ENGAGE ONLY ${target.name.toUpperCase()}.`);
            this.targetingMode = null;
            this.updateCommandGrid();
            return;
        }
        if (this.targetingMode === 'zone') {
            sfx.playRadioAck('alert');
            this.showRadio('🍖 CLICK AND DRAG A RECTANGLE TO SET THE DELIVERY ZONE (RIGHT-CLICK TO CANCEL).');
            return;
        }
        if (this.targetingMode === 'pickup') {
            let unit = null, best = Infinity;
            for (const e of this.entities) {
                if (e.faction !== 'player' || e.category !== 'unit') continue;
                const d = Math.hypot(e.x - wx, e.y - wy);
                if (d <= e.radius + 14 && d < best) { best = d; unit = e; }
            }
            const helis = this.getSelectedMobileForces().filter(u => u.canFly && u.capacity > 0 && !PLANE_TYPES.has(u.type));
            if (!unit) {
                sfx.playRadioAck('alert');
                this.showRadio('🪢 CLICK A FRIENDLY SOLDIER FOR THE HELICOPTER TO WINCH UP.');
                return;
            }
            if (helis.length) this.queueHoistPickup(helis, unit);
            this.targetingMode = null;
            this.updateCommandGrid();
            return;
        }
        if (this.targetingMode === 'missile') {
            // V11: the classic map click goes through the same radio-coverage / range / readiness checks as a
            // Tactical Map mission (launchCruiseMissile in fire-support.js is the only place a missile leaves a silo)
            if (this.requestMissileStrikeAt(wx, wy)) { this.targetingMode = null; this.updateSelectionUI(); }
            else this.updateCommandGrid();   // targeting stays active so a covered spot can be picked (right-click cancels)
        } else if (this.targetingMode === 'transfer') {
            const from = this.entities.find(e => this.selectedIds.has(e.id) && e.faction === 'player' && e.supply);
            let to = null;
            for (const e of this.entities) {
                if (e !== from && e.faction === 'player' && e.supply && Math.hypot(e.x - wx, e.y - wy) <= e.radius + 14) { to = e; break; }
            }
            this.targetingMode = null;
            this.updateCommandGrid();
            if (!from || !to) {
                sfx.playRadioAck('alert');
                this.showRadio('🔁 NO OTHER FRIENDLY SUPPLY VEHICLE THERE.');
                return;
            }
            this.startTransferTo(from, to);
        } else if (this.targetingMode === 'repair') {
            const mechanics = this.entities.filter(e => this.selectedIds.has(e.id) && e.faction === 'player' && e.type === 'mechanic');
            const engineers = this.entities.filter(e => this.selectedIds.has(e.id) && e.faction === 'player' && e.type === 'engineer');
            let target = null;
            for (const e of this.entities) {
                if (this.isRepairable(e) && Math.hypot(e.x - wx, e.y - wy) <= e.radius + 14) { target = e; break; }
            }
            if (!target) {
                sfx.playRadioAck('alert');
                this.showRadio('🔧 NO DAMAGED FRIENDLY BUILDING OR VEHICLE THERE (RIGHT-CLICK TO CANCEL).');
                return;
            }
            // owner request (after the Formation System Revamp): engineer REPAIR [U] — every selected engineer (and
            // mechanic) works on it together; Shift queues it. A mechanic-only selection keeps the old nearest-one rule.
            if (engineers.length) {
                const crew = engineers.concat(mechanics);
                const n = this.issueOrders(crew, { kind: 'repair', targetId: target.id }, queue);
                this.pings.push({ x: target.x, y: target.y, color: '#3fb950', life: 0.6 });
                sfx.playRadioAck(n || queue ? 'confirm' : 'alert');
                this.showRadio(target.ruined ? `🛠 ${crew.length} REPAIRER(S) RESTORING ${this.ruinName(target)} — ${this.ruinStatusText(target)}.` : `🔧 ${crew.length} REPAIRER(S) ${queue ? 'QUEUED FOR' : 'MOVING TO REPAIR'} ${target.name.toUpperCase()}.`);
                if (!queue) this.targetingMode = null;
                this.updateCommandGrid();
                this.updateSelectionUI();
                return;
            }
            const m = this.assignRepair(mechanics, target);
            if (m) {
                sfx.playRadioAck('confirm');
                this.showRadio(`🔧 MECHANIC MOVING TO REPAIR ${target.name.toUpperCase()}.`);
            }
            this.targetingMode = null;
            this.updateSelectionUI();
        } else if (this.targetingMode === 'supplyrun') {
            // V13: DIRECT RESUPPLY — the explicit "drive over and resupply this unit / vehicle" action of a supply vehicle
            const svs = this.entities.filter(e => this.selectedIds.has(e.id) && e.faction === 'player' && e.supply);
            let target = null, best = Infinity;
            for (const e of this.entities) {
                if (e.faction !== 'player' || (e.category !== 'unit' && e.category !== 'vehicle') || svs.includes(e)) continue;
                const d = Math.hypot(e.x - wx, e.y - wy);
                if (d <= (e.radius || 10) + 14 && d < best) { best = d; target = e; }
            }
            if (!svs.length || !target) {
                sfx.playRadioAck('alert');
                this.showRadio('📦 CLICK A FRIENDLY UNIT OR VEHICLE TO RESUPPLY (RIGHT-CLICK / Q TO CANCEL).');
                return;
            }
            if (target.supply) {
                sfx.playRadioAck('alert');
                this.showRadio('📦 THAT IS A SUPPLY VEHICLE — USE TRANSFER [F] TO MOVE SUPPLIES BETWEEN SUPPLY VEHICLES.');
                return;
            }
            this.issueOrders(svs, { kind: 'resupply', targetId: target.id }, queue);
            this.pings.push({ x: target.x, y: target.y, color: '#f2cc60', life: 0.6 });
            sfx.playRadioAck('confirm');
            this.showRadio(`📦 SUPPLY RUN TO ${target.name.toUpperCase()}${queue ? ' QUEUED' : ''}.`);
            this.targetingMode = null;
            this.updateSelectionUI();
        } else if (this.targetingMode === 'treat') {
            const medics = this.entities.filter(e => this.selectedIds.has(e.id) && e.faction === 'player' && this.isMedicUnit(e));
            let patient = null;
            for (const e of this.entities) {
                if (this.isFriendlyHuman(e) && e.infected && Math.hypot(e.x - wx, e.y - wy) <= e.radius + 16) { patient = e; break; }
            }
            if (!patient) {
                sfx.playRadioAck('alert');
                this.showRadio('✚ NO INFECTED FRIENDLY THERE — CLICK A UNIT MARKED ☣ (RIGHT-CLICK TO CANCEL).');
                return;
            }
            const m = this.assignTreatment(medics, patient);
            if (m) {
                sfx.playRadioAck('confirm');
                this.showRadio(`✚ MEDIC MOVING TO TREAT ${patient.name.toUpperCase()}.`);
            } else {
                sfx.playRadioAck('alert');
                this.showRadio('✚ SELECTED MEDICS HAVE NO TREATMENTS LEFT — WAIT FOR RECHARGE.');
            }
            this.targetingMode = null;
            this.updateSelectionUI();
        } else if (this.targetingMode === 'artillery_loop' || this.targetingMode === 'artillery_once') {
            const loop = this.targetingMode === 'artillery_loop';
            const arties = this.entities.filter(e => this.selectedIds.has(e.id) && e.type === 'artillery');
            // V11: only batteries whose automatic range covers the point take the order
            if (this.assignLocalBombardment(arties, wx, wy, loop) > 0) {
                this.pings.push({ x: wx, y: wy, color: '#ffa657', life: 0.9 });
                sfx.playRadioAck('confirm');
                this.showRadio(loop ? 'HOWITZER CONTINUOUS LOOP BARRAGE ENGAGED!' : 'HOWITZER SINGLE SALVO ORDERED!');
            }
            this.targetingMode = null;
            this.updateSelectionUI();
        }
    },

    callMechanicsForSelected() {
        const targets = this.entities.filter(e => this.selectedIds.has(e.id) && this.isRepairable(e));
        const mechanics = this.entities.filter(e => e.faction === 'player' && e.type === 'mechanic');
        let sent = 0;
        targets.forEach(t => {
            if (mechanics.some(m => m.state === 'repair' && m.targetId === t.id)) { sent++; return; }
            if (this.assignRepair(mechanics, t)) sent++;
        });
        if (sent > 0) {
            sfx.playRadioAck('confirm');
            this.showRadio(`🔧 ${sent} REPAIR JOB(S) ASSIGNED TO COMBAT MECHANICS.`);
        } else {
            sfx.playRadioAck('alert');
            this.showRadio('NO COMBAT MECHANIC AVAILABLE — TRAIN ONE AT THE BARRACKS [R].');
        }
    },

    callMedicsForSelected() {
        const patients = this.entities.filter(e => this.selectedIds.has(e.id) && this.isFriendlyHuman(e) && e.infected);
        const medics = this.entities.filter(e => e.faction === 'player' && this.isMedicUnit(e));
        let sent = 0;
        patients.forEach(pt => {
            if (medics.some(m => m.state === 'treat' && m.targetId === pt.id)) { sent++; return; }
            if (this.assignTreatment(medics, pt)) sent++;
        });
        if (sent > 0) {
            sfx.playRadioAck('confirm');
            this.showRadio(`✚ ${sent} MEDIC TREATMENT(S) DISPATCHED TO INFECTED PERSONNEL.`);
        } else {
            sfx.playRadioAck('alert');
            this.showRadio('NO COMBAT MEDIC WITH TREATMENTS AVAILABLE — TRAIN ONE AT THE BARRACKS [M].');
        }
        this.updateSelectionUI();
    },

    commandReturnToHQ(units) {
        const hq = this.entities.find(e => e.faction === 'player' && e.type === 'hq');
        if (!hq || units.length === 0) return;
        units.forEach((u, i) => {
            u.state = 'returnhq';
            u.holdPosition = false;
            u.targetId = hq.id;
            const ang = (i / Math.max(1, units.length)) * Math.PI * 2;
            u.targetPos = { x: hq.x + Math.cos(ang) * 20, y: hq.y + hq.radius + 10 + Math.sin(ang) * 10 };
        });
        this.pings.push({ x: hq.x, y: hq.y, color: '#56d4dd', life: 0.7 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🏠 ${units.length} SURVIVOR(S) HEADING INTO HQ.`);
    }
});
