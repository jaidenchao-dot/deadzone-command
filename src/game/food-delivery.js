'use strict';
// Update 10: FOOD DELIVERY PERSONNEL — automatic ration runner inside a player-drawn operating zone
// ---------------------------------------------------------------------------------------------------------------
// Inside its zone the runner collects rations from supply vehicles (free, from their cargo) or from the Command
// Center (paying the ration's scrap price, exactly like REFILL AT HQ does) and hands them to hungry troops — at
// most FOOD_DELIVERY.maxRecipients at a time, one hand-over at a time. Food is never created: every ration is
// debited from its source. Several runners coordinate through short claims on recipients.
const ZONE_OUTLINES = new WeakMap();   // shaped zone object -> its fill runs & outline (zoneOutline)
defineGameMethods({
    // Units that work an operating zone: the ration runner (delivery zone) and, Update 10.1 fix, the mechanic (repair zone)
    hasZoneDuty(u) { return !!u && (u.type === 'fooddelivery' || u.type === 'mechanic' || u.type === 'droidstation'); },
    // everything selected that takes a zone: units, or (owner request, V15) a finished Droid Patrol Station
    zoneWorkers() {
        const u = this.getSelectedMobileForces().filter(x => this.hasZoneDuty(x));
        return u.length ? u : [...this.selectedIds].map(id => this.getEntityById(id)).filter(b => this.isDroidStation(b) && !b.underConstruction);
    },

    setDeliveryZone(u, zone, quiet) {
        if (!u || !this.hasZoneDuty(u) || !zone) return;
        const x1 = Math.min(zone.x1, zone.x2), x2 = Math.max(zone.x1, zone.x2);
        const y1 = Math.min(zone.y1, zone.y2), y2 = Math.max(zone.y1, zone.y2);
        u.zone = { x1: Math.round(x1), y1: Math.round(y1), x2: Math.round(Math.max(x1 + 64, x2)), y2: Math.round(Math.max(y1 + 64, y2)) };
        if (zone.rects && zone.rects.length > 1) u.zone.rects = zone.rects;   // owner request (V15): a shape (addZoneRect); x1..y2 = its bounds
        if (u.type === 'droidstation') { this.onDroidZoneSet(u, quiet); return; }   // owner request (V15): patrol area
        const tiles = u.zone.rects ? `${u.zone.rects.length} RECTANGLES` : `${Math.round((u.zone.x2 - u.zone.x1) / TILE_SIZE)}x${Math.round((u.zone.y2 - u.zone.y1) / TILE_SIZE)} TILES`;
        if (u.type === 'mechanic') {
            u.autoRepairScan = 0;
            // V11.2: the zone is a hard boundary — drop a job outside the new rectangle, forget unreachable-task memory,
            // and lock the mechanic in as soon as it stands inside (it walks in first if the zone was drawn elsewhere)
            u._badJobs = null;
            if (u.state === 'repair' && u.targetId) { const t = this.getEntityById(u.targetId); if (!t || !this.inZone(u.zone, t.x, t.y)) { u.state = 'idle'; u.targetId = null; u.repairing = false; } }
            if (u.state === 'move' && u.targetPos && !this.inZone(u.zone, u.targetPos.x, u.targetPos.y)) { u.state = 'idle'; u.targetPos = null; }
            if (u.orders) u.orders = u.orders.filter(o => { const p = this.orderPoint(o); return !p || this.inZone(u.zone, p.x, p.y) || o.kind === 'setzone' || o.kind === 'hold'; });
            if (u.nav) { u.nav.path = null; u.nav.losT = 0; }
            this.syncZoneBounds(u);
            if (!quiet) { sfx.playRadioAck('confirm'); this.showRadio(`🔧 ${u.name.toUpperCase()}: REPAIR ZONE SET (${tiles}) — STAYS INSIDE IT AND REPAIRS EVERYTHING THERE.`); }
            return;
        }
        u.fd = { job: null, status: 'WAITING', scan: 0 };
        if (u.foodCargo === undefined) u.foodCargo = 0;
        if (!quiet) {
            sfx.playRadioAck('confirm');
            this.showRadio(`🍖 ${u.name.toUpperCase()}: DELIVERY ZONE SET (${tiles}).`);
        }
    },

    clearDeliveryZone(u) {
        if (!u) return;
        u.zone = null;
        u._bnd = null; u._zoneLocked = false; u._badJobs = null;   // V11.2
        if (u.fd) this.fdReleaseClaims(u);
        u.fd = { job: null, status: 'NO ZONE', scan: 0 };
    },

    inZone(z, x, y) { return !!z && x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2 && (!z.rects || z.rects.some(q => x >= q.x1 && x <= q.x2 && y >= q.y1 && y <= q.y2)); },

    // ---- owner request (V15): zones made of several connected rectangles ------------------------------------------
    // `zone.rects` (only when there are two or more) lists the pieces, all snapped to the tile grid so that touching pieces
    // really meet; zone.x1..y2 stays the bounding box. A zone object is never changed in place, always replaced.
    zoneRects(z) { return z.rects || [z]; },
    zoneSnap(z) {
        const T = TILE_SIZE, x1 = Math.min(z.x1, z.x2), x2 = Math.max(z.x1, z.x2), y1 = Math.min(z.y1, z.y2), y2 = Math.max(z.y1, z.y2);
        return { x1: Math.max(0, Math.floor(x1 / T) * T), y1: Math.max(0, Math.floor(y1 / T) * T), x2: Math.min(MAP_WIDTH, Math.ceil(x2 / T) * T), y2: Math.min(MAP_HEIGHT, Math.ceil(y2 / T) * T) };
    },
    // snapped rectangles that overlap or share an edge at least one tile long (touching corners are no way through)
    zoneTouches(a, b) {
        const ox = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1), oy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
        return (ox >= TILE_SIZE && oy >= 0) || (oy >= TILE_SIZE && ox >= 0);
    },
    // how a dragged rectangle relates to a zone: 'ok' = extends it, 'inside' = nothing new, 'apart' = not connected
    zoneFit(z, rect) {
        const n = this.zoneSnap(rect), cur = this.zoneRects(z).map(q => this.zoneSnap(q));
        if (cur.some(q => n.x1 >= q.x1 && n.y1 >= q.y1 && n.x2 <= q.x2 && n.y2 <= q.y2)) return 'inside';
        return cur.some(q => this.zoneTouches(q, n)) ? 'ok' : 'apart';
    },
    // ADD TO ZONE: returns 'ok' / 'inside' / 'apart'; a unit without a zone simply gets the rectangle as its zone
    addZoneRect(u, rect, quiet) {
        if (!u || !this.hasZoneDuty(u) || !rect) return 'apart';
        if (!u.zone) { this.setDeliveryZone(u, rect, quiet); return 'ok'; }
        const fit = this.zoneFit(u.zone, rect);
        if (fit !== 'ok') return fit;
        const n = this.zoneSnap(rect);
        const rects = this.zoneRects(u.zone).map(q => this.zoneSnap(q)).filter(q => !(q.x1 >= n.x1 && q.y1 >= n.y1 && q.x2 <= n.x2 && q.y2 <= n.y2));
        rects.push(n);
        const lo = (k) => Math.min(...rects.map(q => q[k])), hi = (k) => Math.max(...rects.map(q => q[k]));
        this.setDeliveryZone(u, { x1: lo('x1'), y1: lo('y1'), x2: hi('x2'), y2: hi('y2'), rects }, quiet);
        return 'ok';
    },
    toggleZoneAdd(onlyMech) {
        this.buildPlacementType = null; this.updateRotateButtonUI();
        const on = !(this.targetingMode === 'zone' && this._zoneAdd);
        this.targetingMode = on ? 'zone' : null; this._zoneAdd = on; this.zoneDrag = null;
        this.showRadio(on ? `${this.zoneWorkers().some(b => b.type === 'droidstation') ? '🤖' : (onlyMech ? '🔧' : '🍖')} DRAG MORE RECTANGLES — EACH MUST TOUCH THE ZONE. PRESS AGAIN, Q OR RIGHT-CLICK WHEN DONE.` : 'ZONE SHAPE FINISHED.');
        this.updateCommandGrid();
    },
    // tile runs and outline of a shaped zone (cached per zone object)
    zoneOutline(z) {
        let o = ZONE_OUTLINES.get(z);
        if (o) return o;
        const T = TILE_SIZE, c0 = z.x1 / T, r0 = z.y1 / T, c1 = z.x2 / T, r1 = z.y2 / T;
        const has = (c, r) => z.rects.some(q => c * T >= q.x1 && r * T >= q.y1 && (c + 1) * T <= q.x2 && (r + 1) * T <= q.y2);
        o = { runs: [], lines: [] };
        for (let r = r0; r <= r1; r++) for (let c = c0, s = -1, e = -1; c <= c1; c++) {
            const a = has(c, r), edge = a !== has(c, r - 1);
            if (a && s < 0) s = c; else if (!a && s >= 0) { o.runs.push([s * T, r * T, (c - s) * T, T]); s = -1; }
            if (edge && e < 0) e = c; else if (!edge && e >= 0) { o.lines.push([e * T, r * T, c * T, r * T]); e = -1; }
        }
        for (let c = c0; c <= c1; c++) for (let r = r0, e = -1; r <= r1; r++) {
            const edge = has(c, r) !== has(c - 1, r);
            if (edge && e < 0) e = r; else if (!edge && e >= 0) { o.lines.push([c * T, e * T, c * T, r * T]); e = -1; }
        }
        ZONE_OUTLINES.set(z, o);
        return o;
    },
    renderShapedZone(ctx, z, repair) {
        const o = this.zoneOutline(z), top = o.runs[0];
        ctx.save();
        ctx.fillStyle = repair ? 'rgba(88, 166, 255, 0.06)' : 'rgba(242, 204, 96, 0.06)';
        for (const q of o.runs) ctx.fillRect(q[0], q[1], q[2], q[3]);
        ctx.strokeStyle = repair ? 'rgba(88, 166, 255, 0.6)' : 'rgba(242, 204, 96, 0.55)'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
        ctx.beginPath();
        for (const l of o.lines) { ctx.moveTo(l[0], l[1]); ctx.lineTo(l[2], l[3]); }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = repair ? 'rgba(165, 214, 255, 0.9)' : 'rgba(255, 209, 102, 0.9)';
        if (top) ctx.fillText(repair === 'droid' ? '🤖 PATROL AREA' : (repair ? '🔧 REPAIR ZONE' : '🍖 DELIVERY ZONE'), top[0] + 6, top[1] + 14);
        ctx.restore();
    },
    // the rectangle being dragged; while adding it shows the snapped piece, green = connected, red = not
    renderZoneDrag(ctx) {
        const units = this._zoneAdd ? this.zoneWorkers() : [];
        if (!units.some(u => u.zone)) { this.renderDeliveryZone(ctx, this.zoneDrag, true); return; }
        const n = this.zoneSnap(this.zoneDrag), ok = units.some(u => !u.zone || this.zoneFit(u.zone, n) !== 'apart');
        ctx.save();
        ctx.fillStyle = ok ? 'rgba(126, 231, 135, 0.12)' : 'rgba(248, 81, 73, 0.12)'; ctx.strokeStyle = ok ? '#7ee787' : '#f85149';
        ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
        ctx.fillRect(n.x1, n.y1, n.x2 - n.x1, n.y2 - n.y1); ctx.strokeRect(n.x1, n.y1, n.x2 - n.x1, n.y2 - n.y1);
        ctx.setLineDash([]);
        ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = ok ? '#7ee787' : '#ff7b72';
        ctx.fillText(ok ? 'RELEASE TO ADD' : 'NOT CONNECTED TO THE ZONE', n.x1 + 6, n.y1 + 14);
        ctx.restore();
    },

    // ---- V11.2: strict operating zone (mechanic) -------------------------------------------------------------
    // Once the mechanic stands inside its rectangle it is LOCKED in: pathfinding, straight-line moves and formation
    // snapping treat every tile outside as solid (ent._bnd, see navPassable) and its body is clamped to the zone each
    // frame, so it can neither chase a job across the boundary nor be pushed out. A mechanic outside a freshly drawn
    // zone is not locked yet — it walks in first (the idle logic in updateFriendlyMobile), then the lock engages.
    syncZoneBounds(u) {
        if (!u || u.type !== 'mechanic' || !u.zone) { if (u) { u._bnd = null; u._zoneLocked = false; } return false; }
        if (!this.inZone(u.zone, u.x, u.y)) { u._bnd = null; u._zoneLocked = false; return false; }
        const z = u.zone;
        u._bnd = { c0: Math.floor(z.x1 / TILE_SIZE), r0: Math.floor(z.y1 / TILE_SIZE), c1: Math.floor((z.x2 - 1) / TILE_SIZE), r1: Math.floor((z.y2 - 1) / TILE_SIZE) };
        if (z.rects) u._bnd.rs = z.rects.map(q => [q.x1 / TILE_SIZE, q.y1 / TILE_SIZE, q.x2 / TILE_SIZE - 1, q.y2 / TILE_SIZE - 1]);
        u._zoneLocked = true;
        return true;
    },

    // keep a locked mechanic's whole body inside the rectangle (collision pushes never carry it across the line)
    clampToZone(u) {
        if (!u._zoneLocked || !u.zone) return;
        const z = u.zone, r = u.radius || 9;
        let nx, ny;
        if (z.rects) {   // shaped zone: only the sides of its tile that face out of the zone hold it back
            const T = TILE_SIZE, c = Math.floor(u.x / T), w = Math.floor(u.y / T), b = u._bnd;
            const has = (cc, rr) => b.rs.some(q => cc >= q[0] && rr >= q[1] && cc <= q[2] && rr <= q[3]);
            nx = u.x; ny = u.y;
            if (has(c, w)) {
                if (!has(c - 1, w)) nx = Math.max(nx, c * T + r);
                if (!has(c + 1, w)) nx = Math.min(nx, (c + 1) * T - r);
                if (!has(c, w - 1)) ny = Math.max(ny, w * T + r);
                if (!has(c, w + 1)) ny = Math.min(ny, (w + 1) * T - r);
            } else {     // pushed out: back to the nearest point inside
                let bd = Infinity;
                for (const q of z.rects) {
                    const px = Math.max(q.x1 + r, Math.min(q.x2 - r, u.x)), py = Math.max(q.y1 + r, Math.min(q.y2 - r, u.y)), d = Math.hypot(px - u.x, py - u.y);
                    if (d < bd) { bd = d; nx = px; ny = py; }
                }
            }
        } else { nx = Math.max(z.x1 + r, Math.min(z.x2 - r, u.x)); ny = Math.max(z.y1 + r, Math.min(z.y2 - r, u.y)); }
        if (nx !== u.x || ny !== u.y) { u.x = nx; u.y = ny; u.vx = 0; u.vy = 0; u._fs = 0; }
    },

    // the point an out-of-zone mechanic walks to: the open tile nearest the zone's centre
    zoneEntryPoint(u) {
        let z = u.zone;
        if (z.rects) { const d = (q) => Math.hypot((q.x1 + q.x2) / 2 - u.x, (q.y1 + q.y2) / 2 - u.y); z = z.rects.reduce((a, b) => d(b) < d(a) ? b : a); }   // the middle of the bounds may lie outside the shape
        const cx = (z.x1 + z.x2) / 2, cy = (z.y1 + z.y2) / 2;
        const i = this.navNearestPassable(Math.floor(cx / TILE_SIZE), Math.floor(cy / TILE_SIZE), u, false, 6);
        return i >= 0 ? { x: (i % MAP_COLS) * TILE_SIZE + 16, y: Math.floor(i / MAP_COLS) * TILE_SIZE + 16 } : { x: cx, y: cy };
    },

    // can the mechanic reach `target` without leaving its zone? Unreachable targets are remembered for a while so the
    // same impossible job is not re-tried every scan
    zoneTaskReachable(u, target) {
        if (!u._zoneLocked) return true;
        if (u._badJobs && u._badJobs[target.id] > this.elapsedTime) return false;
        const path = this.navFindPath(u, u.x, u.y, target.x, target.y, 4000);
        const end = path && path.length ? path[path.length - 1] : null;
        const ok = !!end && Math.hypot(end[0] - target.x, end[1] - target.y) <= (target.radius || 14) + u.radius + 40;
        if (!ok) { if (!u._badJobs) u._badJobs = {}; u._badJobs[target.id] = this.elapsedTime + 20; }
        return ok;
    },

    // an order aimed outside a zoned mechanic's rectangle is refused (direct and Shift-queued alike)
    zoneRejectsOrder(u, o) {
        if (!u || u.type !== 'mechanic' || !u.zone || !o) return false;
        if (o.kind === 'hold' || o.kind === 'stop' || o.kind === 'setzone') return false;
        const p = this.orderPoint(o);
        if (!p || this.inZone(u.zone, p.x, p.y)) return false;
        if (this.elapsedTime - (u._zoneMsgAt || -9) > 2) { u._zoneMsgAt = this.elapsedTime; sfx.playRadioAck('alert'); this.showRadio(`🔧 ${u.name.toUpperCase()}: THAT IS OUTSIDE ITS REPAIR ZONE — ORDER REFUSED (MOVE THE ZONE [Z] TO SEND IT THERE).`); }
        return true;
    },

    // Food sources inside the zone: supply vehicles carrying rations, and (owner request, V15 supply economy) any supply
    // store — Command Center, Supply Storage Depot, Supply Factory, Station Manager — paying rations in stored supply points
    // (the Command Center no longer buys rations with Scrap)
    fdSources(u) {
        const out = [];
        for (const e of this.entities) {
            if (e.faction !== 'player' || e._removed) continue;
            if (e.supply && e.cargoMode !== 'resource' && this.supplyAvail(e) >= AMMO_DEFS.food.supply && this.inZone(u.zone, e.x, e.y)) out.push(e);   // V15: rations paid from the universal supply   // V13: Resource Mode keeps its supplies sealed
            else if (this.isSupplyHolder(e) && this.inZone(u.zone, e.x, e.y) && (this.infiniteResources || this.supplyAvail(e) >= AMMO_DEFS.food.supply)) out.push(e);
        }
        return out;
    },

    fdNeedsFood(e) {
        return !!e && e.category === 'unit' && e.faction === 'player' && !e._removed && e.food !== undefined &&
            e.type !== 'fooddelivery' && e.food < FOOD_DELIVERY.needBelow;
    },

    fdNeedy(u) {
        const out = [];
        for (const e of this.entities) {
            if (!this.fdNeedsFood(e) || !this.inZone(u.zone, e.x, e.y)) continue;
            if (e._fdClaim && e._fdClaim.id !== u.id && e._fdClaim.t > this.elapsedTime) continue;
            out.push(e);
        }
        out.sort((a, b) => (Math.hypot(a.x - u.x, a.y - u.y) + a.food * 1.5) - (Math.hypot(b.x - u.x, b.y - u.y) + b.food * 1.5));
        return out;
    },

    fdReleaseClaims(u) {
        if (!u.fd || !u.fd.rec) return;
        for (const id of u.fd.rec) { const e = this.getEntityById(id); if (e && e._fdClaim && e._fdClaim.id === u.id) e._fdClaim = null; }
        u.fd.rec = null;
    },

    // Called every frame for an idle runner (manual orders, hold and the queue take priority over zone duty)
    updateFoodDelivery(u, dt) {
        if (!u.zone) { if (u.fd) u.fd.status = 'NO ZONE'; return false; }
        if (!u.fd) u.fd = { job: null, status: 'WAITING', scan: 0 };
        if (u.foodCargo === undefined) u.foodCargo = 0;
        const fd = u.fd;
        // the runner eats from the crate before starving
        if (u.food !== undefined && u.food < 40 && u.foodCargo >= 1) { u.foodCargo--; u.food = Math.min(100, u.food + RATION_FOOD); }

        if (fd.job === 'collect') {
            const src = this.getEntityById(fd.srcId);
            if (!src || !this.inZone(u.zone, src.x, src.y)) { fd.job = null; return true; }
            if (Math.hypot(src.x - u.x, src.y - u.y) <= (src.radius || 14) + u.radius + FOOD_DELIVERY.reach) {
                const room = FOOD_DELIVERY.carry - u.foodCargo;
                let n = 0;
                if (src.supply) {
                    n = Math.min(room, Math.floor(this.supplyAvail(src) / AMMO_DEFS.food.supply));   // V15: universal supply
                    src.sup -= n * AMMO_DEFS.food.supply;
                } else if (this.isSupplyHolder(src)) {   // owner request (V15 supply economy): stored supply points
                    n = this.infiniteResources ? room : Math.min(room, Math.floor(this.supplyAvail(src) / AMMO_DEFS.food.supply));
                    if (!this.infiniteResources) src.sup -= n * AMMO_DEFS.food.supply;
                }
                u.foodCargo += n;
                if (n > 0) {
                    this.particles.push({ x: u.x - 10, y: u.y - 16, vy: -14, text: `+${n} RATIONS`, color: '#f2cc60', life: 1.1, maxLife: 1.1 });
                    if (this.isWorldPointVisible(u.x, u.y)) sfx.playResupply();
                }
                fd.job = null; fd.status = 'WAITING';
                return true;
            }
            fd.status = 'COLLECTING';
            this.moveEntityToward(u, src.x, src.y, dt);
            return true;
        }

        if (fd.job === 'deliver') {
            // drop recipients that left or were fed (Update 10.1 fix: soldiers on walls are served from the ground beside the wall)
            fd.rec = (fd.rec || []).filter(id => { const e = this.getEntityById(id); return e && this.fdNeedsFood(e); });
            if (fd.rec.length === 0 || u.foodCargo <= 0) { this.fdReleaseClaims(u); fd.job = null; fd.status = u.foodCargo <= 0 ? 'OUT OF RATIONS' : 'WAITING'; return true; }
            const recs = fd.rec.map(id => this.getEntityById(id));
            const near = recs.filter(e => Math.hypot(e.x - u.x, e.y - u.y) <= FOOD_DELIVERY.reach + e.radius + (e.onWall ? 12 : 0));
            if (near.length === 0) {
                fd.handT = 0;
                recs.sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y));
                fd.status = 'DELIVERING';
                const ap = this.fdApproachPoint(u, recs[0]);
                this.moveEntityToward(u, ap.x, ap.y, dt);
                return true;
            }
            // hand-over takes a moment per recipient batch
            fd.status = 'HANDING OUT RATIONS';
            fd.handT = (fd.handT || 0) + dt;
            u.angle = Math.atan2(near[0].y - u.y, near[0].x - u.x);
            if (fd.handT >= FOOD_DELIVERY.handoverTime) {
                fd.handT = 0;
                for (const e of near) {
                    if (u.foodCargo <= 0) break;
                    const need = Math.max(1, Math.round((100 - e.food) / RATION_FOOD));
                    const q = Math.min(need, u.foodCargo);
                    if (q <= 0) continue;
                    u.foodCargo -= q;
                    e.food = Math.min(100, e.food + q * RATION_FOOD);
                    e.starveTimer = 0; e._hungryWarned = false;
                    if (e._fdClaim && e._fdClaim.id === u.id) e._fdClaim = null;
                    this.particles.push({ x: e.x - 8, y: e.y - 16, vy: -16, text: `🍖 +${q}`, color: '#7ee787', life: 1.1, maxLife: 1.1 });
                }
                if (this.isWorldPointVisible(u.x, u.y)) sfx.playResupply();
                fd.rec = fd.rec.filter(id => { const e = this.getEntityById(id); return e && this.fdNeedsFood(e); });
            }
            return true;
        }

        // no job: decide what to do next (scanned on a timer, not every frame)
        fd.scan = (fd.scan || 0) - dt;
        if (fd.scan > 0) return true;
        fd.scan = FOOD_DELIVERY.scanInterval;
        const needy = this.fdNeedy(u);
        if (u.foodCargo >= 1 && needy.length) {
            const pick = needy.slice(0, FOOD_DELIVERY.maxRecipients);
            pick.forEach(e => { e._fdClaim = { id: u.id, t: this.elapsedTime + 20 }; });
            fd.rec = pick.map(e => e.id);
            fd.job = 'deliver'; fd.handT = 0;
            return true;
        }
        if (u.foodCargo < FOOD_DELIVERY.carry && (needy.length || u.foodCargo < FOOD_DELIVERY.carry * 0.5)) {
            const srcs = this.fdSources(u);
            if (srcs.length) {
                srcs.sort((a, b) => (Math.hypot(a.x - u.x, a.y - u.y) + (a.type === 'hq' ? 120 : 0)) - (Math.hypot(b.x - u.x, b.y - u.y) + (b.type === 'hq' ? 120 : 0)));
                fd.job = 'collect'; fd.srcId = srcs[0].id;
                return true;
            }
            fd.status = u.foodCargo <= 0 ? 'NO FOOD SOURCE IN ZONE' : 'WAITING';
            return true;
        }
        fd.status = needy.length ? 'OUT OF RATIONS' : 'WAITING (TROOPS FED)';
        return true;
    },

    // Where the runner walks to reach a recipient: the recipient itself, or — for a soldier on top of a wall — the
    // nearest open ground tile next to that wall section (the wall tile is solid, so it can't be the goal)
    fdApproachPoint(u, e) {
        if (!e.onWall) return { x: e.x, y: e.y };
        const tc = Math.floor(e.x / TILE_SIZE), tr = Math.floor(e.y / TILE_SIZE);
        let best = null, bd = Infinity;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const px = (tc + dc) * TILE_SIZE + 16, py = (tr + dr) * TILE_SIZE + 16;
            if (this.isWorldTileBlockedFor(u, px, py)) continue;
            const d = Math.hypot(px - u.x, py - u.y) + (dr && dc ? 8 : 0);
            if (d < bd) { bd = d; best = { x: px, y: py }; }
        }
        return best || { x: e.x, y: e.y };
    },

    fdStatusText(u) {
        if (!u.zone) return 'NO DELIVERY ZONE — SET ONE [Z]';
        const fd = u.fd || {};
        return `${fd.status || 'WAITING'} · CARRYING ${u.foodCargo || 0}/${FOOD_DELIVERY.carry} RATIONS`;
    },

    // Zone drawing from the targeting mode (mouse drag in world space)
    commitZoneDrag(queue) {
        const z = this.zoneDrag;
        this.zoneDrag = null;
        if (!z) return;
        const runners = this.zoneWorkers();
        if (runners.length === 0) return;
        if (runners[0].category === 'building') queue = false;   // a station has no command queue
        if (Math.abs(z.x2 - z.x1) < 24 && Math.abs(z.y2 - z.y1) < 24) {
            sfx.playRadioAck('alert');
            this.showRadio('DRAG A RECTANGLE TO SET THE ZONE (RIGHT-CLICK TO CANCEL).');
            return;
        }
        if (this._zoneAdd) {   // owner request (V15): another piece of the shape; the mode stays on for the next one
            if (queue) { this.issueOrders(runners, () => ({ kind: 'setzone', add: true, zone: Object.assign({}, z) }), true); this.updateSelectionUI(); return; }
            const res = runners.map(u => this.addZoneRect(u, z, true));
            if (res.includes('ok')) {
                const u = runners[res.indexOf('ok')], n = this.zoneRects(u.zone).length;
                sfx.playRadioAck('confirm');
                this.showRadio(`${u.type === 'droidstation' ? '🤖 PATROL' : (u.type === 'mechanic' ? '🔧 REPAIR' : '🍖 DELIVERY')} ZONE EXTENDED (${n} RECTANGLE${n === 1 ? '' : 'S'}). DRAG ANOTHER, OR Q WHEN DONE.`);
            } else {
                sfx.playRadioAck('alert');
                this.showRadio(res.includes('inside') ? 'THAT PART IS ALREADY IN THE ZONE.' : 'NOT ADDED: THE RECTANGLE MUST OVERLAP THE ZONE OR SHARE AN EDGE WITH IT.');
            }
            this.updateSelectionUI();
            return;
        }
        if (queue) this.issueOrders(runners, () => ({ kind: 'setzone', zone: Object.assign({}, z) }), true);
        else runners.forEach((u, i) => this.setDeliveryZone(u, z, i > 0));
        this.targetingMode = null;
        this.updateSelectionUI();
    }
});
