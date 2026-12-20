'use strict';
// V14: RAILWAY OPERATIONS — stations & Station Managers (transfers through the local storage network, never creating
// or losing anything), schedules and departure conditions, manual train control, unit boarding / unloading, module
// upgrades, dismantling, failure handling, the command buttons, selection card / live status and the railway screen
// (#rail-modal: SCHEDULE / STATION / NETWORK).

const RAIL_CONDS = [
    { k: 'done', label: 'TRANSFER DONE' }, { k: 'full', label: 'CARGO FULL' }, { k: 'empty', label: 'CARGO EMPTY' },
    { k: 'time', label: 'WAIT TIME (s)' }, { k: 'amount', label: 'CARGO AMOUNT' }, { k: 'now', label: 'DEPART IMMEDIATELY' }
];
const RAIL_ACTS = [{ k: 'load', label: 'LOAD' }, { k: 'unload', label: 'UNLOAD' }, { k: 'none', label: 'NO TRANSFER' }];
const RAIL_RES = [{ k: 'both', label: 'SCRAP + OIL' }, { k: 'scrap', label: 'SCRAP' }, { k: 'fuel', label: 'OIL' }];

defineGameMethods({
    // ---- stations ----------------------------------------------------------------------------------------------
    railStationAt(ent) {
        if (!ent) return null;
        if (ent.type === 'station') return ent;
        if (ent.type === 'station_ext' || ent.type === 'stationmgr') return ent.stationId ? this.getEntityById(ent.stationId) : null;
        return null;
    },
    railStationList() { return [...this.railIndex().stations.values()].filter(S => !S.st.underConstruction && !S.st.ruined).sort((a, b) => a.st.id - b.st.id); },
    railMgrOk(S) { return !!(S && S.mgr && !S.mgr.underConstruction && !S.mgr._removed && !S.mgr.ruined); },
    // a station was removed: schedules forget it, trains heading there stop
    railStationRemoved(st) {
        for (const t of this.trains || []) {
            const before = t.sched.stops.length;
            const curSt = t.sched.stops[t.sched.cur];
            t.sched.stops = t.sched.stops.filter(s => s.st !== st.id);
            if (t.sched.stops.length !== before) {
                const ni = curSt ? t.sched.stops.indexOf(curSt) : -1;
                t.sched.cur = ni >= 0 ? ni : Math.min(t.sched.cur, Math.max(0, t.sched.stops.length - 1));
                this.showRadio(`🚆 ${t.name.toUpperCase()}: ${(st.stationName || 'STATION').toUpperCase()} REMOVED FROM ITS SCHEDULE.`);
            }
            if (t.dest === st.id || (t.dwell && t.dwell.st === st.id)) {
                t.dwell = null; t.dest = null;
                if (t.mode === 'auto' && t.sched.stops.length) { t.dest = t.sched.stops[t.sched.cur].st; t.routeDest = null; this.railPlanRoute(t, true); }
                else { t.mode = 'idle'; t.status = 'DESTINATION REMOVED'; }
            }
        }
        for (const e of this.entities) if ((e.type === 'stationmgr' || e.type === 'station_ext') && e.stationId === st.id) e.stationId = null;
    },

    // ---- arrival, dwelling, transfers, departure ---------------------------------------------------------------
    railArrive(t) {
        t.dwell = { st: t.dest, t: 0, lastMove: 0, why: [], unitsDone: false, moved: {} };
        t.status = '';
        const S = this.railStation(t.dest);
        if (S && this.selectedIds.has(t.primary)) this.updateSelectionUI();
        if (S && this.isWorldPointVisible(S.st.x, S.st.y)) sfx.at(S.st.x, S.st.y).playTrainHorn();
    },
    railCurStop(t) { return t.mode === 'auto' ? (t.sched.stops[t.sched.cur] || null) : null; },
    updateRailStations(dt) {
        for (const t of this.trains || []) if (t.dwell) this.railDwellTick(t, dt);
        // Station Managers resupply troops around them from their ammunition store
        this._mgrPulse = (this._mgrPulse || 0) - dt;
        const pulse = this._mgrPulse <= 0;
        if (pulse) this._mgrPulse = 1.5;
        for (const S of this.railIndex().stations.values()) {
            const m = S.mgr;
            if (!m || m.underConstruction || m._removed || m.ruined) continue;
            if (m.jobs && m.jobs.length) this.updateSupplyJobs(m, dt);
            if (pulse && this.cargoWeight(m) > 0.5) this.supplyPulse(m, RAIL.mgrSupplyRadius, false);
        }
    },
    railDwellTick(t, dt) {
        const d = t.dwell;
        d.t += dt;
        const S = this.railStation(d.st);
        if (!S) { t.dwell = null; return; }
        const stop = this.railCurStop(t);
        const act = stop ? stop.act : 'none';
        const why = [];
        let moved = 0;
        const cars = this.railCars(t);
        const mgr = this.railMgrOk(S) ? S.mgr : null;
        if (!mgr) why.push('NO STATION MANAGER');
        else {
            const cfg = mgr.rcfg || this.railDefaultCfg();
            const nodes = this.resAccessNodes(mgr);
            const kinds = !stop || stop.res === 'both' ? ['scrap', 'fuel'] : [stop.res];
            for (const car of cars) {
                if (car.type === 'car_res' && act !== 'none') {
                    if (!nodes.length) { why.push('STATION MANAGER NOT CONNECTED TO STORAGE'); continue; }
                    if (act === 'load' && !cfg.resLoad) { why.push('LOADING DISABLED AT THIS STATION'); continue; }
                    if (act === 'unload' && !cfg.resUnload) { why.push('UNLOADING DISABLED AT THIS STATION'); continue; }
                    const cap = this.railCarCap(car);
                    let budget = RAIL.resRate * dt;
                    for (const k of kinds) {
                        if (act === 'load') {
                            let room = cap[k] - car.res[k];
                            if (room <= 0.001) continue;
                            let avail = 0;
                            for (const n of nodes) {
                                const q = Math.min(room, budget, this.holderAvail(n, k));
                                if (q <= 0) continue;
                                this.holderTakeRaw(n, k, q); car.res[k] += q; room -= q; budget -= q; moved += q; avail += q;
                                if (budget <= 0 || room <= 0) break;
                            }
                            if (!avail && room > 0.001 && !nodes.some(n => this.holderAvail(n, k) > 0)) why.push(`STORAGE EMPTY (${k === 'fuel' ? 'OIL' : 'SCRAP'})`);
                        } else {
                            let have = car.res[k];
                            if (have <= 0.001) continue;
                            let put = 0;
                            for (const n of nodes) {
                                const q = Math.min(have, budget, this.holderRoom(n, k));
                                if (q <= 0) continue;
                                car.res[k] -= q; this.resOf(n)[k] += q; have -= q; budget -= q; moved += q; put += q;
                                if (budget <= 0 || have <= 0) break;
                            }
                            if (!put && have > 0.001) why.push(`STORAGE FULL (${k === 'fuel' ? 'OIL' : 'SCRAP'})`);
                        }
                        if (car.res[k] < 1e-6) car.res[k] = 0;
                    }
                    this.resBump();
                } else if (car.type === 'car_ammo' && act !== 'none') {
                    if (act === 'load') { if (!cfg.ammoLoad) why.push('AMMO LOADING DISABLED AT THIS STATION'); else moved += this.railAmmoLoad(car, mgr, dt, why); }
                    else { if (!cfg.ammoUnload) why.push('AMMO UNLOADING DISABLED AT THIS STATION'); else moved += this.railAmmoUnload(car, mgr, dt, why); }
                } else if (car.type === 'car_unit' && stop && stop.units === 'unload' && car.passengers.length && !d.unitsDone) {
                    if (cfg.units) { moved += this.railUnloadUnits(car, true); } else why.push('UNIT UNLOADING DISABLED AT THIS STATION');
                } else if (car.type === 'locomotive' && cfg.refuel && this.railFuelOn() && car.fuel < car.maxFuel - 0.01) {
                    let need = Math.min(car.maxFuel - car.fuel, RAIL.refuelRate * dt), got = 0;
                    for (const n of nodes) { const q = Math.min(need, this.holderAvail(n, 'fuel')); if (q > 0) { this.holderTakeRaw(n, 'fuel', q); car.fuel += q; need -= q; got += q; } if (need <= 0) break; }
                    if (got) { moved += got; this.resBump(); }
                    else if (!nodes.length) why.push('NO OIL FOR REFUELLING (NOT CONNECTED)');
                }
            }
            if (stop && stop.units === 'unload') d.unitsDone = !cars.some(c => c.type === 'car_unit' && c.passengers.length);
        }
        if (moved > 0.0001) d.lastMove = d.t;
        d.why = [...new Set(why)];
        // departure
        if (t.mode !== 'auto' || t.paused) return;
        if (d.t < RAIL.minDwell) return;
        if (!stop) { this.railDepart(t); return; }
        if (stop.maxWait > 0 && d.t >= stop.maxWait) { this.railDepart(t, 'MAX WAIT'); return; }
        if (this.railCondMet(t, stop, d)) this.railDepart(t);
    },
    railCarCap(car) {
        const tier = Math.max(0, Math.min(3, car.tier || 0));
        if (car.type === 'car_res') return RAIL_CAR_CAP.car_res[tier];
        if (car.type === 'car_ammo') return { cargo: RAIL_CAR_CAP.car_ammo[tier].cargo };
        return {};
    },
    railCargo(t) {
        const o = { scrap: 0, fuel: 0, capScrap: 0, capFuel: 0, ammo: 0, ammoCap: 0, units: 0, seats: 0, nRes: 0, nAmmo: 0 };
        for (const c of this.railCars(t)) {
            if (c.wrecked) continue;   // V14 (train damage): a wreck adds no capacity
            if (c.type === 'car_res') { const cap = this.railCarCap(c); o.scrap += c.res.scrap; o.fuel += c.res.fuel; o.capScrap += cap.scrap; o.capFuel += cap.fuel; o.nRes++; }
            else if (c.type === 'car_ammo') { o.ammo += this.cargoWeight(c); o.ammoCap += c.cargoCapacity; o.nAmmo++; }
            else if (c.type === 'car_unit') { o.units += this.passengerLoad(c); o.seats += c.capacity; }
        }
        return o;
    },
    railCondMet(t, stop, d) {
        const cg = this.railCargo(t);
        const kinds = stop.res === 'both' ? ['scrap', 'fuel'] : [stop.res];
        const amt = kinds.reduce((a, k) => a + cg[k], 0), cap = kinds.reduce((a, k) => a + (k === 'scrap' ? cg.capScrap : cg.capFuel), 0);
        const full = (cg.nRes ? amt >= cap - 0.5 : true) && (cg.nAmmo ? cg.ammo >= cg.ammoCap * 0.98 : true);
        const empty = (cg.nRes ? amt <= 0.5 : true) && (cg.nAmmo ? cg.ammo <= 0.5 : true);
        const settled = d.t - d.lastMove > 1.5 && (stop.units !== 'unload' || d.unitsDone);
        switch (stop.cond) {
            case 'now': return stop.units !== 'unload' || d.unitsDone;
            case 'time': return d.t >= Math.max(RAIL.minDwell, +stop.time || 0);
            case 'full': return full;
            case 'empty': return empty;
            case 'amount': return stop.act === 'unload' ? amt <= (+stop.amount || 0) : amt >= (+stop.amount || 0);
            default: return settled;
        }
    },
    railDepart(t, why) {
        t.dwell = null;
        if (t.mode !== 'auto') { t.dest = null; return; }
        const n = t.sched.stops.length;
        if (!n) { t.mode = 'idle'; t.dest = null; return; }
        t.sched.cur++;
        if (t.sched.cur >= n) {
            if (t.sched.repeat) t.sched.cur = 0;
            else { t.mode = 'idle'; t.dest = null; t.sched.cur = 0; t.status = 'SCHEDULE COMPLETE'; this.showRadio(`🚆 ${t.name.toUpperCase()}: SCHEDULE COMPLETE.`); return; }
        }
        t.dest = t.sched.stops[t.sched.cur].st;
        t.routeDest = null;
        if (why) t.status = '';
        this.railPlanRoute(t);
    },
    // ammunition: the manager's own store first, then bought with network Scrap / Oil (AMMO_DEFS prices) up to the
    // car's supply plan; unloading moves rounds into the manager's store (as far as it has room)
    railAmmoLoad(car, mgr, dt, why) {
        let budget = RAIL.ammoRate * dt, moved = 0;
        const plan = (t) => Math.floor(car.cargoCapacity * SUPPLY_PLAN[t] / AMMO_DEFS[t].weight);
        for (const t of AMMO_ORDER) {
            if (budget <= 0) break;
            const w = AMMO_DEFS[t].weight;
            let need = plan(t) - (car.inventory[t] || 0);
            if (need <= 0) continue;
            const fromStore = Math.min(need, Math.floor(mgr.inventory[t] || 0), Math.floor(budget / w));
            if (fromStore > 0) { mgr.inventory[t] -= fromStore; car.inventory[t] = (car.inventory[t] || 0) + fromStore; need -= fromStore; budget -= fromStore * w; moved += fromStore * w; }
            if (need <= 0 || budget <= 0) continue;
            let q = Math.min(need, Math.max(1, Math.floor(budget / w)));
            const ps = AMMO_DEFS[t].scrap || 0, pf = AMMO_DEFS[t].fuel || 0;
            mgr._owS = mgr._owS || 0; mgr._owF = mgr._owF || 0;
            while (q > 0) {
                const s = Math.ceil(mgr._owS + q * ps - 1e-9), f = Math.ceil(mgr._owF + q * pf - 1e-9);
                if (this.infiniteResources || this.cheatOn('infiniteResources') || this.canAffordAt(mgr, s, f)) break;
                q = Math.floor(q / 2);
            }
            if (q <= 0) { why.push('NOT ENOUGH SCRAP TO BUY AMMUNITION'); continue; }
            mgr._owS += q * ps; mgr._owF += q * pf;
            const s = Math.floor(mgr._owS), f = Math.floor(mgr._owF);
            if (s > 0 || f > 0) { this.spendAt(mgr, s, f); mgr._owS -= s; mgr._owF -= f; }
            car.inventory[t] = (car.inventory[t] || 0) + q; budget -= q * w; moved += q * w;
        }
        return moved;
    },
    railAmmoUnload(car, mgr, dt, why) {
        let budget = RAIL.ammoRate * dt, moved = 0;
        let room = (mgr.cargoCapacity || RAIL.mgrAmmoCap) - this.cargoWeight(mgr);
        for (const t of AMMO_ORDER) {
            const have = Math.floor(car.inventory[t] || 0);
            if (have <= 0) continue;
            const w = AMMO_DEFS[t].weight;
            const q = Math.min(have, Math.floor(Math.min(budget, room) / w));
            if (q <= 0) { if (room < w) why.push('STATION AMMO STORE FULL'); continue; }
            car.inventory[t] -= q; mgr.inventory[t] = (mgr.inventory[t] || 0) + q;
            budget -= q * w; room -= q * w; moved += q * w;
            if (budget <= 0) break;
        }
        return moved;
    },

    // ---- units -------------------------------------------------------------------------------------------------
    railSeatsFree(car) { return car.type === 'car_unit' ? car.capacity - this.passengerLoad(car) : 0; },
    railCanBoard(u, car) {
        if (!car || car.type !== 'car_unit') return 'NO TROOP MODULE';
        if (u.isAir || u.canFly || AIRCRAFT_TYPES.has(u.type)) return 'AIRCRAFT CANNOT BOARD TRAINS';
        if (u.category === 'vehicle' && car.passengers.some(p => p.category === 'vehicle')) return 'ONE VEHICLE PER TROOP MODULE';
        if (this.passengerSlots(u) > this.railSeatsFree(car)) return 'NOT ENOUGH SEATS';
        return '';
    },
    // order state 'boardtrain': walk to the train; board only while it stands at a station
    updateBoardTrain(u, dt) {
        const car0 = this.getEntityById(u.targetId);
        const t = car0 ? this.railTrainOfCar(car0) : null;
        if (!t) { u.state = 'idle'; u.targetId = null; this.advanceOrderQueue(u); return true; }
        const cars = this.railCars(t).filter(c => c.type === 'car_unit');
        const car = (car0.type === 'car_unit' && !this.railCanBoard(u, car0)) ? car0 : (cars.find(c => !this.railCanBoard(u, c)) || null);
        if (!car) {
            this.showRadio(`🚆 ${u.name.toUpperCase()} CANNOT BOARD ${t.name.toUpperCase()}: ${cars.length ? this.railCanBoard(u, cars[0]) : 'THE TRAIN HAS NO UNIT TRANSPORT MODULE'}.`);
            u.state = 'idle'; u.targetId = null; this.advanceOrderQueue(u); return true;
        }
        const d = Math.hypot(car.x - u.x, car.y - u.y);
        if (d > 30 + (u.radius || 8)) { this.moveEntityToward(u, car.x, car.y, dt); return true; }
        if (!t.dwell || t.v > 0) { u._railWait = true; return true; }   // waits beside the track until the train stands at a station
        car.passengers.push(u);
        this.noteRailBoard(u, car);   // V14 (world update): boarding animation (render only)
        const i = this.entities.indexOf(u);
        if (i >= 0) this.entities.splice(i, 1);
        u._removed = true; u.state = 'idle'; u.targetId = null; u.orders = []; u._railWait = false;
        this.selectedIds.delete(u.id);
        this.showRadio(`🚆 ${u.name.toUpperCase()} BOARDED ${t.name.toUpperCase()} (${this.passengerLoad(car)}/${car.capacity} SEATS).`);
        sfx.playRadioAck('confirm');
        this.recalcPopulation();
        this.updateSelectionUI();
        return true;
    },
    // passengers step off onto free ground beside the car (never inside structures / water)
    railUnloadUnits(car, quiet) {
        const taken = [];
        const n = car.passengers.length;
        car.passengers.forEach((p, idx) => {
            const spot = this.findEjectSpot(car, taken, idx);
            taken.push(spot);
            p.x = spot.x; p.y = spot.y; p.state = 'idle'; p.targetId = null; p.targetPos = null; p.orders = []; p._removed = false;
            p.vx = 0; p.vy = 0; if (p.nav) p.nav.path = null;
            this.entities.push(p);
            this.noteRailAlight(p, car);   // V14 (world update): steps off the car (render only)
        });
        car.passengers = [];
        if (n && !quiet) this.showRadio(`🚆 ${n} PASSENGER(S) UNLOADED.`);
        if (n) { this.recalcPopulation(); this.updateSelectionUI(); }
        return n;
    },
    railUnloadTrain(t) {
        if (!t.dwell || t.v > 0) { this.showRadio('🚆 UNITS CAN ONLY LEAVE A TRAIN STANDING AT A STATION.'); sfx.playRadioAck('alert'); return; }
        let n = 0;
        for (const c of this.railCars(t)) if (c.type === 'car_unit') n += this.railUnloadUnits(c, true);
        this.showRadio(n ? `🚆 ${t.name.toUpperCase()}: ${n} UNIT(S) UNLOADED.` : `🚆 ${t.name.toUpperCase()} CARRIES NO UNITS.`);
    },
    // right-click: a selected train -> send it to the clicked station; selected ground units -> board the clicked train
    railRightClick(wx, wy, queue) {
        const sel = this.entities.filter(e => this.selectedIds.has(e.id));
        const train = sel.length === 1 && sel[0].category === 'traincar' ? this.railTrainOfCar(sel[0]) : null;
        if (train) {
            const st = this.railStationUnder(wx, wy);
            if (st) this.railSendTo(train, st.id);
            else this.showRadio('🚆 TRAINS ONLY RUN ON TRACK — RIGHT-CLICK A STATION TO SEND IT THERE (OR USE ITS SCHEDULE [M]).');
            return true;
        }
        const car = this.entities.find(e => e.category === 'traincar' && Math.hypot(e.x - wx, e.y - wy) <= e.radius + 8);
        if (!car) return false;
        if (car.ruined && this.getSelectedMobileForces().some(u => u.type === 'engineer' || u.type === 'mechanic')) return false;   // V14 (world update): restore it instead
        const mobile = this.getSelectedMobileForces().filter(u => !u.isAir && !u.canFly);
        if (!mobile.length) return false;
        this.issueOrders(mobile, { kind: 'boardtrain', carId: car.id }, queue);
        const t = this.railTrainOfCar(car);
        this.pings.push({ x: car.x, y: car.y, color: '#f2cc60', life: 0.6 });
        sfx.playRadioAck('confirm');
        this.showRadio(`🚆 ${mobile.length} UNIT(S) ORDERED TO BOARD ${t ? t.name.toUpperCase() : 'THE TRAIN'} — THEY BOARD WHEN IT STANDS AT A STATION.`);
        return true;
    },
    railStationUnder(wx, wy) {
        const t = this.railTile(Math.floor(wx / TILE_SIZE), Math.floor(wy / TILE_SIZE));
        if (t && t.st) return this.railStationAt(t.st);
        const m = this.entities.find(e => { if (e.type !== 'stationmgr') return false; const x = this.bldHalfExt(e); return Math.abs(e.x - wx) < x.hx && Math.abs(e.y - wy) < x.hy; });   // (2x1 / old 2x2 footprint)
        return m ? this.railStationAt(m) : null;
    },

    // ---- manual control ----------------------------------------------------------------------------------------
    railRequireValid(t) {
        if (t.valid) return true;
        this.showRadio(`🚆 ${t.name.toUpperCase()}: ${t.why}.`); sfx.playRadioAck('alert');
        return false;
    },
    railStart(t) {
        if (!this.railRequireValid(t)) return;
        if (!t.sched.stops.length) { this.showRadio(`🚆 ${t.name.toUpperCase()} HAS NO SCHEDULE — ADD STOPS IN SCHEDULE [M].`); sfx.playRadioAck('alert'); this.openRailModal('schedule', t.id); return; }
        t.paused = false;
        t.sched.cur = Math.min(t.sched.cur, t.sched.stops.length - 1);
        const already = t.mode === 'auto' && t.dest === t.sched.stops[t.sched.cur].st;
        t.mode = 'auto';
        if (!already || t.routeDest !== t.dest) { t.dwell = null; t.dest = t.sched.stops[t.sched.cur].st; t.routeDest = null; this.railPlanRoute(t); }
        sfx.playRadioAck('confirm');
        this.showRadio(`🚆 ${t.name.toUpperCase()}: AUTOMATIC SCHEDULE — NEXT STOP ${this.railStationName(t.dest).toUpperCase()}.`);
        this.railUiChanged();
    },
    railPause(t, on) {
        t.paused = on;
        this.showRadio(`🚆 ${t.name.toUpperCase()} ${on ? 'PAUSED (BRAKING TO A STOP)' : 'RESUMED'}.`);
        sfx.playRadioAck('confirm');
        this.railUiChanged();
    },
    railStop(t) {
        t.mode = 'idle'; t.paused = false; t.dest = null; t.dwell = null;
        t.lay = null; t.goTile = null; t.routeGo = null;   // V14 (track layer): STOP ends the track job
        this.showRadio(`🚆 ${t.name.toUpperCase()}: STOP — BRAKING.`);
        sfx.playRadioAck('confirm');
        this.railUiChanged();
    },
    railSendTo(t, stId) {
        if (!this.railRequireValid(t)) return;
        t.mode = 'goto'; t.paused = false; t.dwell = null; t.dest = stId; t.routeDest = null;
        t.lay = null; t.goTile = null; t.routeGo = null;   // V14 (track layer)
        if (this.railPlanRoute(t)) this.showRadio(`🚆 ${t.name.toUpperCase()} SENT TO ${this.railStationName(stId).toUpperCase()}.`);
        sfx.playRadioAck('confirm');
        this.railUiChanged();
    },
    railDepartNow(t) {
        if (!t.dwell) { this.showRadio(`🚆 ${t.name.toUpperCase()} IS NOT WAITING AT A STATION.`); return; }
        if (t.mode === 'goto') { t.mode = t.sched.stops.length ? 'auto' : 'idle'; t.dwell = null; t.dest = null; if (t.mode === 'auto') { t.sched.cur = (t.sched.cur) % t.sched.stops.length; t.dest = t.sched.stops[t.sched.cur].st; t.routeDest = null; this.railPlanRoute(t); } }
        else this.railDepart(t);
        this.showRadio(`🚆 ${t.name.toUpperCase()}: DEPART NOW.`);
        sfx.playRadioAck('confirm');
        this.railUiChanged();
    },
    railUpgradeModules(t) {
        const cars = this.railCars(t).filter(c => (c.type === 'car_res' || c.type === 'car_ammo') && (c.tier || 0) < 3);
        if (!cars.length) { this.showRadio('🚆 NO MODULE LEFT TO UPGRADE.'); return; }
        let n = 0, block = '';
        for (const c of cars.sort((a, b) => (a.tier || 0) - (b.tier || 0))) {
            const up = RAIL_CAR_UPGRADES[c.type][c.tier || 0];
            const why = this.payBlockAt(c, up.scrap, up.fuel);
            if (why && !this.cheatOn('infiniteResources')) { block = why; continue; }
            this.spendAt(c, up.scrap, up.fuel);
            c.tier = (c.tier || 0) + 1;
            if (c.type === 'car_ammo') c.cargoCapacity = RAIL_CAR_CAP.car_ammo[c.tier].cargo;
            n++;
        }
        if (n) { sfx.playRadioAck('build'); this.showRadio(`🚆 ${n} MODULE(S) UPGRADED.`); }
        else this.showRadio(block === 'nostorage' ? '🚆 UPGRADES ARE PAID FROM THE STORAGE NETWORK AT THE TRAIN — MOVE IT INTO A NETWORK (A STATION NEAR A DEPOT).' : '🚆 INSUFFICIENT SCRAP OR OIL FOR THE MODULE UPGRADE.');
        this.updateSelectionUI(); this.railUiChanged();
    },
    // engineers take a STANDING, EMPTY train apart on site (60% refund per module, like any structure)
    // V14 (cargo warning): cargo aboard no longer blocks it — the player is asked first (resources, ammunition and a
    // Track Layer's rails are destroyed on confirm); passengers step off onto free ground
    railCargoKinds(c) { return { res: c.type === 'car_res', inv: c.type === 'car_ammo', rails: c.type === 'tracklayer' }; },
    railDismantleTrain(t, confirmed) {
        if (!t || !this.trains.includes(t)) return;
        if (t.v > 0) { this.showRadio('🚆 STOP THE TRAIN BEFORE DISMANTLING IT.'); sfx.playRadioAck('alert'); return; }
        const cars = this.railCars(t);
        const kinds = (c) => this.railCargoKinds(c);
        const loss = this.cargoLossLines(this.cargoLossTally(cars.filter(c => !c.wrecked), kinds));
        if (loss.length && !confirmed) {
            const id = t.id;
            this.confirmCargoLoss(`Dismantle ${t.name}?`, 'dismantle', loss, () => this.railDismantleTrain(this.railTrain(id), true));
            return;
        }
        for (const c of cars) this.discardCargo(c, kinds(c));
        let off = 0;
        for (const c of cars) if (c.passengers && c.passengers.length) off += this.railUnloadUnits(c, true);
        if (loss.length) this.showRadio(`🚆 ${t.name.toUpperCase()}: CARGO DESTROYED — ${loss.join(', ')}.`);
        if (off) this.showRadio(`🚆 ${t.name.toUpperCase()}: ${off} PASSENGER(S) STEPPED OFF.`);
        this.trains.splice(this.trains.indexOf(t), 1);
        const ids = [];
        for (const c of cars) {
            const tl = this.railTile(Math.floor(c.x / TILE_SIZE), Math.floor(c.y / TILE_SIZE));
            c.category = 'building'; c.railFlat = true; c.railModule = true; c.size = 1; c.vision = 0; c.trainId = null;
            if (tl) { c.tc = tl.c; c.tr = tl.r; c.x = tl.c * TILE_SIZE + 16; c.y = tl.r * TILE_SIZE + 16; }
            ids.push(c.id);
        }
        this.selectedIds.clear();
        this.railMarkDirty(); this._railOcc = null;
        this.dismantleSelectedBuildings(ids);
        this.showRadio(`🚆 ${t.name.toUpperCase()} MARKED FOR DISMANTLING — ENGINEERS TAKE THE ${ids.length} CARS APART.`);
        this.updateSelectionUI();
    },
    railCycleSignal(sigs) {
        for (const s of sigs) {
            const sides = s.axis === 'h' ? [1, 3] : [2, 0];
            s.oneway = s.oneway == null ? sides[0] : (s.oneway === sides[0] ? sides[1] : null);
        }
        this.railMarkDirty();
        for (const t of this.trains || []) if (t.dest != null) t._needPlan = true;
        sfx.playRadioAck('confirm');
        this.updateSelectionUI(); this.updateCommandGrid();
    },
    railSignalDirText(s) { return s.oneway == null ? 'TWO-WAY' : 'ONE-WAY ' + RAIL_SIDE_NAME[s.oneway] + 'BOUND'; },

    // ---- command buttons ---------------------------------------------------------------------------------------
    railEngineerSlots(place) {
        const items = [['rail', 'TRACK (DRAG)'], ['station', 'STATION'], ['station_ext', 'EXTENDER'], ['stationmgr', 'STATION MGR'], ['traingate', 'TRAIN GATE'],
            ['rail_signal', 'RAIL SIGNAL'], ['chain_signal', 'CHAIN SIGNAL'], ['locomotive', 'LOCOMOTIVE'], ['car_res', 'RESOURCE CAR'], ['car_unit', 'TROOP CAR'], ['car_ammo', 'AMMO CAR'], ['tracklayer', 'TRACK LAYER']];   // V14 (track layer)
        items.forEach(([type, label], i) => {
            const def = BUILDING_DEFS[type];
            place(2 + i, {
                icon: 'b_' + type, cat: 'build', label, hotkey: def.hotkey,
                title: `Build ${def.name}`,
                cost: `${def.scrap} Scrap` + (def.fuel ? `, ${def.fuel} Fuel` : '') + ` · ${def.buildTime}s of engineer work`,
                desc: def.desc + ' Placed as a blueprint that engineers build (Shift keeps placing; paid from the storage network covering the site, otherwise an engineer delivers the materials).',
                active: this.buildPlacementType === type,
                disabled: !this.canPayAnywhere(def.scrap, def.fuel),
                action: () => {
                    this.targetingMode = null;
                    this.buildPlacementType = this.buildPlacementType === type ? null : type;
                    if (type === 'station' || type === 'rail') this.placementRotation = this.placementRotation || 0;
                    this.updateRotateButtonUI(); this.updateCommandGrid();
                }
            });
        });
        place(13 + 2, {
            icon: 'rail_back', cat: 'control', label: 'BACK', hotkey: 'B', title: 'Back to the engineer build menu', cost: 'Hotkey: B',
            desc: 'Returns to the ordinary construction menu.', action: () => { this.railMenu = false; this.buildPlacementType = null; this.updateRotateButtonUI(); this.updateCommandGrid(); }
        });
    },
    railCommandSlots(selected, place) {
        const cars = selected.filter(e => e.category === 'traincar');
        if (cars.length === 1 && selected.length === 1) {
            const t = this.railTrainOfCar(cars[0]);
            if (!t) return;
            if (cars[0].type === 'tracklayer') { this.trackLayerCommandSlots(t, place); return; }   // V14 (track layer)
            const mk = (icon, label, hotkey, title, desc, action, extra) => place(0, Object.assign({ icon, cat: 'vehicle', label, hotkey, title, cost: hotkey ? 'Hotkey: ' + hotkey : '', desc, action }, extra || {}));
            mk('rail_schedule', 'SCHEDULE', 'M', 'Train schedule', 'Opens the schedule: stops, load / unload per stop, departure conditions, repeat, and manual controls.', () => this.openRailModal('schedule', t.id));
            if (t.mode === 'auto' && !t.paused) mk('rail_pause', 'PAUSE', 'G', 'Pause the automatic schedule', 'The train brakes to a stop and keeps its schedule; RESUME continues.', () => this.railPause(t, true));
            else if (t.mode === 'auto' && t.paused) mk('rail_start', 'RESUME', 'G', 'Resume the schedule', 'Continues the automatic schedule.', () => this.railPause(t, false));
            else mk('rail_start', 'START', 'G', 'Start the automatic schedule', 'Runs the schedule from its current stop (needs a valid train and at least one stop).', () => this.railStart(t), { disabled: !t.valid });
            mk('stop', 'STOP TRAIN', 'X', 'Stop', 'Ends automatic / manual travel; the train brakes gradually to a stop on the track (the schedule is kept).', () => this.railStop(t));
            mk('rail_send', 'SEND TO', 'T', 'Send to a station', 'Click a station (or right-click one with the train selected): the train drives there and waits.', () => { this.targetingMode = 'railsend'; this._railSendId = t.id; this.showRadio('🚆 CLICK A STATION TO SEND ' + t.name.toUpperCase() + ' THERE.'); this.updateCommandGrid(); }, { disabled: !t.valid, active: this.targetingMode === 'railsend' });
            mk('rail_depart', 'DEPART NOW', 'N', 'Depart now', 'Leaves the current station at once (ignores the departure condition).', () => this.railDepartNow(t), { disabled: !t.dwell });
            const cg = this.railCargo(t);
            if (cg.seats) mk('rail_unload', `UNLOAD (${cg.units})`, 'U', 'Unload units', 'Everyone aboard steps off beside the train — only while it stands at a station. Units board by right-clicking the train.', () => this.railUnloadTrain(t), { disabled: !cg.units || !t.dwell });
            const ups = this.railCars(t).filter(c => (c.type === 'car_res' || c.type === 'car_ammo') && (c.tier || 0) < 3);
            if (cg.nRes || cg.nAmmo) {
                const c0 = ups.slice().sort((a, b) => (a.tier || 0) - (b.tier || 0))[0];
                const up = c0 ? RAIL_CAR_UPGRADES[c0.type][c0.tier || 0] : null;
                mk(up ? 'upgrade' : 'max_tier', up ? 'UPGRADE CARS' : 'CARS MAX TIER', 'I', 'Upgrade freight modules',
                    'One tier per module per click: Resource 2,250 / 750 → 3,000 / 1,000 → 4,500 / 1,500; Ammunition x1.5 / x2 / x3. Paid from the storage network at the train.', () => this.railUpgradeModules(t), { disabled: !up, cost: up ? `next: ${up.scrap} Scrap, ${up.fuel} Fuel per module (${ups.length} upgradable)` : 'All modules at tier 3', cat: 'upgrade' });
            }
            mk('rail_network', 'NETWORK', 'K', 'Railway Network map', 'Opens the Railway Network screen centred on this train: every track, station, signal and train, with their states and controls.', () => this.openRailNet(t.id));
            mk('rail_rename', 'RENAME', 'E', 'Rename the train', 'Opens the schedule screen with the name field.', () => this.openRailModal('schedule', t.id, true));
            mk('dismantle', 'DISMANTLE', 'Z', 'Dismantle the train', 'A standing train is taken apart by engineers (60% refund per car). Cargo aboard is destroyed (you are asked first); passengers step off.', () => this.railDismantleTrain(t), { cat: 'danger' });
            return;
        }
        const blds = selected.filter(e => e.category === 'building' && e.faction === 'player' && !e.underConstruction);
        if (blds.length === 1 && ['station', 'station_ext', 'stationmgr'].includes(blds[0].type)) {
            const st = this.railStationAt(blds[0]);
            if (!st) return;
            place(0, { icon: 'rail_config', cat: 'support', label: 'CONFIGURE', hotkey: 'M', title: 'Station operations', cost: 'Hotkey: M', desc: 'Name, platform length, Station Manager status and what this station may load / unload.', action: () => this.openRailModal('station', st.id) });
            place(0, { icon: 'rail_rename', cat: 'support', label: 'RENAME', hotkey: 'E', title: 'Rename the station', cost: 'Hotkey: E', desc: 'Opens the station screen with the name field.', action: () => this.openRailModal('station', st.id, true) });
            place(0, { icon: 'rail_network', cat: 'support', label: 'NETWORK', hotkey: 'K', title: 'Railway network status', cost: 'Hotkey: K', desc: 'All trains and stations at a glance.', action: () => this.openRailModal('network') });
            return;
        }
        const sigs = blds.filter(e => e.type === 'rail_signal' || e.type === 'chain_signal');
        if (sigs.length && sigs.length === blds.length) {
            place(0, { icon: 'rail_dir', cat: 'control', label: this.railSignalDirText(sigs[0]), hotkey: 'O', title: 'Signal direction', cost: 'Hotkey: O · two-way → one-way → other way', desc: 'One-way signals only let trains pass in their direction (routes respect them) — use them on double track and passing loops.', action: () => this.railCycleSignal(sigs) });
        }
    },
    railGridSig() {
        let s = this.railMenu ? 'R' : '';
        for (const id of this.selectedIds) {
            const e = this.getEntityById(id);
            if (!e) continue;
            if (e.category === 'traincar') { const t = this.railTrainOfCar(e); if (t) s += `t${t.id}${t.mode}${t.paused ? 'p' : ''}${t.dwell ? 'd' : ''}${t.valid ? 'v' : ''}${this.railCargo(t).units}${t.cars.length}`; }
            else if (e.oneway !== undefined) s += 'o' + e.oneway;
        }
        return s;
    },
    executeRailSendClick(wx, wy) {
        const t = this.railTrain(this._railSendId);
        const st = this.railStationUnder(wx, wy);
        this.targetingMode = null;
        if (!t) return;
        if (!st) { this.showRadio('🚆 THAT IS NOT A STATION.'); sfx.playRadioAck('alert'); this.updateCommandGrid(); return; }
        this.railSendTo(t, st.id);
        this.updateCommandGrid();
    },

    // ---- selection card & live status --------------------------------------------------------------------------
    railCardStats(ent) {
        if (ent.category === 'traincar') {
            const t = this.railTrainOfCar(ent);
            if (!t) return null;
            const cg = this.railCargo(t);
            const cond = this.trainCondition(t);   // V14 (train damage)
            const parts = [`<span>${t.valid ? 'TRAIN' : (cond.wrecked ? 'WRECKED' : 'INCOMPLETE')}: ${t.cars.length} CARS</span>`];
            parts.push(`<span style="color:${cond.pct >= 70 ? '#3fb950' : (cond.pct >= 40 ? '#f2cc60' : '#ff7b72')}">CONDITION ${cond.pct}%</span>`);
            if (cg.nRes) parts.push(`<span style="color:#f2cc60">SCRAP ${Math.round(cg.scrap)}/${cg.capScrap} · OIL ${Math.round(cg.fuel)}/${cg.capFuel}</span>`);
            if (cg.nAmmo) parts.push(`<span style="color:#79c0ff">AMMO ${Math.round(cg.ammo)}/${cg.ammoCap}</span>`);
            if (cg.seats) parts.push(`<span style="color:#7ee787">SEATS ${cg.units}/${cg.seats}</span>`);
            const locos = this.railCars(t).filter(c => c.type === 'locomotive');
            if (locos.length && this.railFuelOn()) parts.push(`<span class="xd">LOCO FUEL ${locos.map(l => Math.round(l.fuel)).join(' / ')} OF ${RAIL.fuelTank}</span>`);
            parts.push(`<span class="xd">SPEED ${Math.round(t.v)} / ${Math.round(this.railVmax(t))} PX/S</span>`);
            // DETAILS: the module list
            const list = this.railCars(t).map((c, i) => {
                const nm = BUILDING_DEFS[c.type].name.replace(' Module', '').replace('Storage ', '');
                let x = '';
                if (c.type === 'car_res') x = ` ${Math.round(c.res.scrap)}S/${Math.round(c.res.fuel)}O T${c.tier || 0}`;
                else if (c.type === 'car_ammo') x = ` ${Math.round(this.cargoWeight(c))}/${c.cargoCapacity} T${c.tier || 0}`;
                else if (c.type === 'car_unit') x = ` ${this.passengerLoad(c)}/${c.capacity}`;
                else if (c.type === 'locomotive') x = this.railFuelOn() ? ` FUEL ${Math.round(c.fuel)}` : '';
                else if (c.type === 'tracklayer') x = ` RAILS ${c.rails || 0}`;
                const hp = c.wrecked ? ' WRECK' : ` ${Math.round(c.hp / c.maxHp * 100)}%HP`;   // V14 (train damage)
                return `${i + 1}. ${nm.toUpperCase()}${x}${hp}`;
            });
            parts.push(`<span class="xd rail-mods">${list.join(' · ')}</span>`);
            return { html: parts.join('') + '<span id="sel-live"></span>', desc: (t.valid ? 'Train: ' : 'Incomplete train: ') + 'both locomotives belong to this one train. Schedule [M] runs it automatically between stations; units board by right-clicking it while it stands at a station. ' + BUILDING_DEFS[ent.type].desc, title: t.name };
        }
        if (ent.category === 'building' && !ent.underConstruction && ['station', 'station_ext', 'stationmgr'].includes(ent.type)) {
            const st = this.railStationAt(ent);
            const S = st ? this.railStation(st.id) : null;
            const parts = [];
            if (!S) parts.push('<span style="color:#ff7b72">NOT CONNECTED TO A STATION</span>');
            else {
                parts.push(`<span>${st.stationName.toUpperCase()}</span><span>PLATFORM ${S.len} TILES (TRAINS UP TO ${S.len} CARS)</span>`);
                parts.push(this.railMgrOk(S) ? `<span style="color:#7ee787">MANAGER: ${this.resConnected(S.mgr) ? 'CONNECTED' : 'NO STORAGE CONNECTION'}</span>` : '<span style="color:#ff7b72">NO STATION MANAGER</span>');
                const here = (this.trains || []).filter(t => t.dwell && t.dwell.st === st.id).map(t => t.name);
                if (here.length) parts.push(`<span style="color:#f2cc60">AT PLATFORM: ${here.join(', ').toUpperCase()}</span>`);
                if (ent.type === 'stationmgr') parts.push(`<span class="xd">AMMO STORE ${Math.round(this.cargoWeight(ent))}/${ent.cargoCapacity || RAIL.mgrAmmoCap}</span>`);
            }
            return { html: `<span>HP: ${Math.ceil(ent.hp)}/${ent.maxHp}</span>` + parts.join('') + '<span id="sel-live"></span>', desc: BUILDING_DEFS[ent.type].desc };
        }
        if (ent.category === 'building' && !ent.underConstruction && (ent.type === 'rail_signal' || ent.type === 'chain_signal')) {
            return { html: `<span>${this.railSignalDirText(ent)}</span><span id="sel-live"></span>`, desc: BUILDING_DEFS[ent.type].desc };
        }
        if (ent.category === 'building' && !ent.underConstruction && ent.type === 'rail') {
            const t = this.railTile(ent.tc, ent.tr);
            const m = t ? t.m : 0;
            const n = railBits(m);
            const kind = n === 0 ? 'UNCONNECTED' : n === 1 ? 'DEAD END' : n === 2 ? ((m === 5 || m === 10) ? 'STRAIGHT' : 'CURVE') : 'JUNCTION';
            return { html: `<span>TRACK: ${kind}</span><span class="xd">BLOCK ${t ? t.block : '-'} · LINKS ${[0, 1, 2, 3].filter(s => m & (1 << s)).map(s => RAIL_SIDE_NAME[s]).join('') || '—'}</span><span id="sel-live"></span>`, desc: BUILDING_DEFS.rail.desc };
        }
        return null;
    },
    railStatusParts(ent) {
        const out = [];
        if (ent.category === 'traincar') {
            const t = this.railTrainOfCar(ent);
            if (!t) return out;
            const cond = this.trainCondition(t);   // V14 (train damage)
            if (cond.damaged && !cond.wrecked) out.push(`<span style="color:#ffa657">${cond.damaged} CAR${cond.damaged > 1 ? 'S' : ''} DAMAGED — ENGINEER REPAIR (PAID, TRAIN STOPPED)</span>`);
            if (this.trainRepairHold(t)) out.push('<span style="color:#58a6ff">UNDER REPAIR — HELD IN PLACE</span>');
            if (!t.valid) { out.push(`<span style="color:#ff7b72">${t.why}</span>`); return out; }
            const st = t.dwell ? `AT ${this.railStationName(t.dwell.st).toUpperCase()}` : (t.dest != null ? `→ ${this.railStationName(t.dest).toUpperCase()}` : 'IDLE');
            const mode = t.mode === 'auto' ? (t.paused ? 'PAUSED' : 'AUTO') : (t.mode === 'goto' ? 'MANUAL' : 'STOPPED');
            out.push(`<span style="color:#79c0ff">${mode}: ${st}</span>`);
            if (t.status) out.push(`<span style="color:#ffa657">${t.status}</span>`);
            if (t.dwell && t.dwell.why.length) out.push(`<span style="color:#ff7b72">${t.dwell.why.join(' · ')}</span>`);
            if (t.dwell && t.mode === 'auto') { const s = this.railCurStop(t); if (s) out.push(`<span class="xd">DEPARTS: ${RAIL_CONDS.find(c => c.k === s.cond).label}${s.maxWait ? ` (MAX ${s.maxWait}s)` : ''} · ${Math.floor(t.dwell.t)}s</span>`); }
            if (t.brakeI > 1.2) out.push('<span style="color:#ff7b72">HARD BRAKING</span>');
            if (this.railFuelOn() && this.railPower(t) < 1) out.push('<span style="color:#ff7b72">OUT OF FUEL — RESERVE POWER</span>');
        }
        return out;
    },

    // ---- railway screen ----------------------------------------------------------------------------------------
    railUiChanged() { this.updateCommandGrid(); this.updateSelectionUI(); if (this.railOpen) this.renderRailModal(); },
    openRailModal(mode, id, focusName) {
        const m = document.getElementById('rail-modal');
        if (!m) return;
        // the "listeners attached" flag lives on the DOM element (never on the game: a saved flag made the buttons dead after a load)
        if (!m.dataset.bound) {
            m.dataset.bound = '1';
            document.getElementById('btn-rail-close').addEventListener('click', () => this.closeRailModal());
            document.getElementById('btn-rail-net').addEventListener('click', () => { this.railMode = 'network'; this.renderRailModal(); });
            if (typeof applyPixelIcons === 'function') applyPixelIcons(m);
        }
        if (this.cpOpen) this.closeControlPanel();
        this.railOpen = true; this.railMode = mode; this.railModalId = id;
        this.keys = {};
        m.style.display = 'flex';
        this.renderRailModal();
        if (focusName) { const inp = document.getElementById('rail-name'); if (inp) { inp.focus(); inp.select(); } }
    },
    closeRailModal() {
        const m = document.getElementById('rail-modal');
        if (m) m.style.display = 'none';
        this.railOpen = false;
        this.updateCommandGrid();
    },
    renderRailModal() {
        const body = document.getElementById('rail-body'), title = document.getElementById('rail-title');
        if (!body) return;
        body.textContent = '';
        const el = (tag, cls, txt, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined && txt !== null) e.textContent = txt; (parent || body).appendChild(e); return e; };
        const btn = (label, fn, parent, cls, disabled) => { const b = el('button', 'rail-btn' + (cls ? ' ' + cls : ''), label, parent); b.disabled = !!disabled; b.addEventListener('click', () => { fn(); this.renderRailModal(); }); return b; };
        const sel = (opts, val, fn, parent, noRender) => { const s = el('select', 'rail-sel', null, parent); for (const o of opts) { const op = document.createElement('option'); op.value = o.k; op.textContent = o.label; s.appendChild(op); } s.value = val; if (s.selectedIndex < 0 && opts.length) s.value = opts[0].k; s.addEventListener('change', () => { fn(s.value); if (!noRender) this.renderRailModal(); }); return s; };
        // station pickers (ADD STOP / SEND TO) keep the player's choice across redraws and never redraw the screen themselves
        const pick = (key, opts, parent) => sel(opts, (this._railPick && this._railPick[key]) || opts[0].k, v => { (this._railPick || (this._railPick = {}))[key] = v; }, parent, true);
        const num = (val, fn, parent, w) => { const i = el('input', 'rail-num', null, parent); i.type = 'number'; i.min = '0'; i.value = String(val || 0); if (w) i.style.width = w; i.addEventListener('change', () => { fn(Math.max(0, Math.round(+i.value || 0))); }); return i; };
        const stations = this.railStationList();
        const stOpts = stations.map(S => ({ k: String(S.id), label: `${S.st.stationName} (${S.len})` }));
        this._railModalSig = this.railModalSig();
        if (this.railMode === 'schedule') {
            const t = this.railTrain(this.railModalId);
            if (!t) { title.textContent = 'TRAIN REMOVED'; return; }
            title.textContent = 'SCHEDULE — ' + t.name.toUpperCase();
            const row = el('div', 'rail-row');
            el('span', 'rail-lbl', 'NAME', row);
            const nm = el('input', 'rail-text', null, row); nm.id = 'rail-name'; nm.maxLength = 24; nm.value = t.name;
            nm.addEventListener('change', () => { const v = nm.value.trim().slice(0, 24); if (v) { t.name = v; this.railUiChanged(); } });
            el('span', 'rail-live', '', row).dataset.live = 'train';
            const ctl = el('div', 'rail-row');
            if (t.mode === 'auto' && !t.paused) btn('PAUSE', () => this.railPause(t, true), ctl);
            else if (t.mode === 'auto') btn('RESUME', () => this.railPause(t, false), ctl);
            else btn('START', () => this.railStart(t), ctl, 'go', !t.valid);
            btn('STOP', () => this.railStop(t), ctl);
            btn('DEPART NOW', () => this.railDepartNow(t), ctl, '', !t.dwell);
            if (stOpts.length) {
                const ss = pick('send', stOpts, ctl);
                btn('SEND TO', () => this.railSendTo(t, +ss.value), ctl, '', !t.valid);
            }
            if (!t.valid) el('div', 'rail-warn', t.why);
            el('div', 'rail-sec', 'STOPS');
            const list = el('div', 'rail-stops');
            if (!t.sched.stops.length) el('div', 'rail-empty', 'No stops yet — add stations below.', list);
            t.sched.stops.forEach((s, i) => {
                const r = el('div', 'rail-stop' + (i === t.sched.cur && t.mode === 'auto' ? ' cur' : ''), null, list);
                el('span', 'rail-idx', String(i + 1), r);
                const S = this.railStation(s.st);
                el('span', 'rail-stname', S ? S.st.stationName : '(removed)', r);
                sel(RAIL_ACTS, s.act, v => { s.act = v; }, r);
                sel(RAIL_RES, s.res, v => { s.res = v; }, r);
                sel([{ k: 'keep', label: 'UNITS STAY' }, { k: 'unload', label: 'UNLOAD UNITS' }], s.units || 'keep', v => { s.units = v; }, r);
                sel(RAIL_CONDS, s.cond, v => { s.cond = v; }, r);
                if (s.cond === 'time') num(s.time, v => { s.time = v; }, r);
                if (s.cond === 'amount') num(s.amount, v => { s.amount = v; }, r);
                el('span', 'rail-lbl', 'MAX WAIT', r);
                num(s.maxWait, v => { s.maxWait = v; }, r);
                btn('▲', () => { if (i > 0) { t.sched.stops.splice(i - 1, 0, t.sched.stops.splice(i, 1)[0]); if (t.sched.cur === i) t.sched.cur--; else if (t.sched.cur === i - 1) t.sched.cur++; } }, r, 'sm', i === 0);
                btn('▼', () => { if (i < t.sched.stops.length - 1) { t.sched.stops.splice(i + 1, 0, t.sched.stops.splice(i, 1)[0]); if (t.sched.cur === i) t.sched.cur++; else if (t.sched.cur === i + 1) t.sched.cur--; } }, r, 'sm', i === t.sched.stops.length - 1);
                btn('✕', () => { this.railRemoveStop(t, i); }, r, 'sm danger');
            });
            const add = el('div', 'rail-row');
            if (stOpts.length) {
                const ss = pick('add', stOpts, add);
                btn('ADD STOP', () => this.railAddStop(t, +ss.value), add, 'go');
            } else el('span', 'rail-empty', 'No finished stations on the map yet.', add);
            const rp = el('label', 'rail-chk', null, add);
            const cb = el('input', null, null, rp); cb.type = 'checkbox'; cb.checked = !!t.sched.repeat;
            cb.addEventListener('change', () => { t.sched.repeat = cb.checked; });
            el('span', null, ' REPEAT SCHEDULE', rp);
            el('div', 'rail-sec', 'CONSIST');
            const cl = el('div', 'rail-cars');
            this.railCars(t).forEach((c, i) => {
                let x = BUILDING_DEFS[c.type].name;
                if (c.type === 'car_res') x += ` — ${Math.round(c.res.scrap)} / ${this.railCarCap(c).scrap} Scrap, ${Math.round(c.res.fuel)} / ${this.railCarCap(c).fuel} Oil (tier ${c.tier || 0})`;
                else if (c.type === 'car_ammo') x += ` — ${Math.round(this.cargoWeight(c))} / ${c.cargoCapacity} cargo (tier ${c.tier || 0})`;
                else if (c.type === 'car_unit') x += ` — ${this.passengerLoad(c)} / ${c.capacity} seats${c.passengers.length ? ': ' + c.passengers.map(p => p.name).join(', ') : ''}`;
                else if (c.type === 'locomotive' && this.railFuelOn()) x += ` — fuel ${Math.round(c.fuel)} / ${RAIL.fuelTank}`;
                el('div', 'rail-car', `${i + 1}. ${x}`, cl);
            });
        } else if (this.railMode === 'station') {
            const S = this.railStation(this.railModalId);
            if (!S) { title.textContent = 'STATION REMOVED'; return; }
            const st = S.st;
            title.textContent = 'STATION — ' + st.stationName.toUpperCase();
            const row = el('div', 'rail-row');
            el('span', 'rail-lbl', 'NAME', row);
            const nm = el('input', 'rail-text', null, row); nm.id = 'rail-name'; nm.maxLength = 24; nm.value = st.stationName;
            nm.addEventListener('change', () => { const v = nm.value.trim().slice(0, 24); if (v) { st.stationName = v; this.railUiChanged(); } });
            el('div', 'rail-info', `Platform: ${S.len} tiles — serves trains of up to ${S.len} cars.`);
            if (!this.railMgrOk(S)) el('div', 'rail-warn', 'NO STATION MANAGER — build one touching the side of the platform; trains cannot load or unload here.');
            else {
                const m = S.mgr;
                el('div', 'rail-info', `Station Manager: ${this.resConnected(m) ? 'connected to a storage network' : 'NOT connected to any storage network (build a depot in range)'} · ammunition store ${Math.round(this.cargoWeight(m))} / ${m.cargoCapacity || RAIL.mgrAmmoCap}.`);
                el('div', 'rail-sec', 'STATION RULES');
                const cfg = m.rcfg || (m.rcfg = this.railDefaultCfg());
                const rules = [['resLoad', 'LOAD SCRAP / OIL INTO TRAINS'], ['resUnload', 'UNLOAD SCRAP / OIL FROM TRAINS'], ['ammoLoad', 'LOAD AMMUNITION'], ['ammoUnload', 'UNLOAD AMMUNITION'], ['units', 'UNLOAD UNITS'], ['refuel', 'REFUEL LOCOMOTIVES']];
                const g = el('div', 'rail-rules');
                for (const [k, label] of rules) {
                    const lb = el('label', 'rail-chk', null, g);
                    const cb = el('input', null, null, lb); cb.type = 'checkbox'; cb.checked = cfg[k] !== false;
                    cb.addEventListener('change', () => { cfg[k] = cb.checked; });
                    el('span', null, ' ' + label, lb);
                }
            }
            const here = (this.trains || []).filter(t => t.dwell && t.dwell.st === st.id);
            el('div', 'rail-sec', 'AT THE PLATFORM');
            if (!here.length) el('div', 'rail-empty', 'No train.');
            for (const t of here) el('div', 'rail-car', `${t.name} — ${Math.floor(t.dwell.t)}s${t.dwell.why.length ? ' · ' + t.dwell.why.join(' · ') : ''}`);
        } else {
            title.textContent = 'RAILWAY NETWORK';
            el('div', 'rail-sec', 'TRAINS');
            if (!(this.trains || []).length) el('div', 'rail-empty', 'No trains yet — build a locomotive, a module and a second locomotive on straight track.');
            for (const t of (this.trains || []).slice().sort((a, b) => a.id - b.id)) {
                const r = el('div', 'rail-net-row');
                const cg = this.railCargo(t);
                const where = t.dwell ? 'at ' + this.railStationName(t.dwell.st) : (t.dest != null ? '→ ' + this.railStationName(t.dest) : 'idle');
                el('span', 'rail-stname', t.name, r);
                el('span', null, `${t.valid ? (t.mode === 'auto' ? (t.paused ? 'PAUSED' : 'AUTO') : t.mode === 'goto' ? 'MANUAL' : 'STOPPED') : 'INCOMPLETE'} · ${where} · ${t.cars.length} cars${cg.nRes ? ` · ${Math.round(cg.scrap)}S/${Math.round(cg.fuel)}O` : ''}${cg.seats ? ` · ${cg.units}/${cg.seats} seats` : ''}`, r);
                if (t.status || (t.dwell && t.dwell.why.length)) el('span', 'rail-warn-in', t.status || t.dwell.why.join(' · '), r);
                btn('SELECT', () => { this.selectedIds.clear(); if (t.primary) this.selectedIds.add(t.primary); const c = this.getEntityById(t.primary); if (c) this.panCameraToWorld(c.x, c.y); this.closeRailModal(); this.updateSelectionUI(); this.updateCommandGrid(); }, r, 'sm');
            }
            el('div', 'rail-sec', 'STATIONS');
            if (!stations.length) el('div', 'rail-empty', 'No stations yet.');
            for (const S of stations) {
                const r = el('div', 'rail-net-row');
                el('span', 'rail-stname', S.st.stationName, r);
                el('span', null, `platform ${S.len} · ${this.railMgrOk(S) ? (this.resConnected(S.mgr) ? 'manager connected' : 'manager NOT connected') : 'NO MANAGER'}`, r);
                btn('OPEN', () => { this.railMode = 'station'; this.railModalId = S.id; }, r, 'sm');
            }
            const warn = this.railWarnings();
            if (warn.length) { el('div', 'rail-sec', 'WARNINGS'); for (const w of warn) el('div', 'rail-warn', w); }
        }
    },
    railModalSig() {
        const t = this.railMode === 'schedule' ? this.railTrain(this.railModalId) : null;
        return [this.railMode, this.railModalId, t ? `${t.mode}${t.paused}${t.sched.cur}${t.sched.stops.length}${!!t.dwell}${t.valid}${t.cars.length}` : '', (this.trains || []).length, this.railIndex().stations.size].join('|');
    },
    refreshRailModal() {
        if (!this.railOpen) return;
        const active = document.activeElement;
        const typing = active && (active.tagName === 'INPUT' || active.tagName === 'SELECT') && document.getElementById('rail-modal').contains(active);
        if (this.railModalSig() !== this._railModalSig && !typing) { this.renderRailModal(); return; }
        const live = document.querySelector('#rail-body [data-live="train"]');
        if (live) {
            const t = this.railTrain(this.railModalId);
            if (t) live.textContent = this.railStatusParts(this.getEntityById(t.primary) || { category: 'x' }).map(h => h.replace(/<[^>]+>/g, '')).join(' · ');
        }
    },
    railAddStop(t, stId) {
        t.sched.stops.push({ st: stId, act: 'load', res: 'both', units: 'keep', cond: 'done', time: 20, amount: 500, maxWait: 0 });
    },
    railRemoveStop(t, i) {
        t.sched.stops.splice(i, 1);
        if (t.sched.cur > i) t.sched.cur--;
        if (t.sched.cur >= t.sched.stops.length) t.sched.cur = 0;
        if (!t.sched.stops.length && t.mode === 'auto') { t.mode = 'idle'; t.dest = null; t.dwell = null; }
    },
    railWarnings() {
        const out = [];
        for (const S of this.railStationList()) {
            if (!this.railMgrOk(S)) out.push(`${S.st.stationName}: no Station Manager — trains cannot load or unload.`);
            else if (!this.resConnected(S.mgr)) out.push(`${S.st.stationName}: the Station Manager is not connected to a storage network.`);
        }
        for (const t of this.trains || []) {
            if (!t.valid && t.cars.length > 1) out.push(`${t.name}: ${t.why.toLowerCase()}.`);
            if (t.status && /DEADLOCK|NO ROUTE|TOO SHORT|REMOVED/.test(t.status)) out.push(`${t.name}: ${t.status.toLowerCase()}.`);
        }
        return out;
    }
});
