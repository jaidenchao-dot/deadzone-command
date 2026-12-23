'use strict';
// V14: railway rendering — track / platforms / module blueprints on the ground (drawn from the cached track index:
// exactly the connections trains use), trains (cars posed along the track), signals with their aspect, train gates,
// and the placement previews (track drag with planned connections, single pieces with the reason they are refused).

defineGameMethods({
    railInView(x, y, m) {
        const z = this.cam.zoom || 1, w = this.canvas.width / z, h = this.canvas.height / z;
        return x > this.cam.x - m && x < this.cam.x + w + m && y > this.cam.y - m && y < this.cam.y + h + m;
    },
    railTileVisible(c, r) {
        if (this.cheatOn('noFog')) return true;
        return !!(this.fog[r] && this.fog[r][c]);
    },
    renderRailGround(ctx) {
        if (!this._railIdx && !this.entities.some(e => e.railFlat || e.railGate)) return;
        const idx = this.railIndex();
        if (!idx.tiles.size) return;
        for (const t of idx.tiles.values()) {
            const x = t.c * TILE_SIZE, y = t.r * TILE_SIZE;
            if (!this.railInView(x + 16, y + 16, 48) || !this.railTileVisible(t.c, t.r)) continue;
            const ghost = !t.done;
            if (t.st) {
                const st = t.st, spr = st.type === 'station' ? RAIL_SPR.plat_h : RAIL_SPR.plat_ext_h;
                if (t.rail && st.underConstruction) this.railDrawTrackTile(ctx, t, true);
                ctx.save();
                ctx.globalAlpha = st.underConstruction ? 0.35 + 0.5 * (st.buildProgress / (st.buildTime || 1)) : 1;
                ctx.translate(x + 16, y + 16);
                if (st.axis === 'v') ctx.rotate(Math.PI / 2);
                ctx.drawImage(spr, -16, -16);
                if (st.ruined) ctx.drawImage(ruinOverlay(32, 32, t.c * 7 + t.r), -16, -16);   // V14 (world update): ruined platform
                ctx.restore();
            } else if (t.gate) this.drawTrainGate(ctx, t.gate, 'base');   // V14 fix: gate floor under the trains
            else if (t.rail) this.railDrawTrackTile(ctx, t, ghost);
            const sel = (t.rail && this.selectedIds.has(t.rail.id)) || (t.st && this.selectedIds.has(t.st.id));
            if (sel) { ctx.strokeStyle = '#3fb950'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 1, y + 1, TILE_SIZE - 2, TILE_SIZE - 2); }
            if ((t.rail && t.rail.dismantle) || (t.st && t.st.dismantle)) { ctx.fillStyle = 'rgba(248,81,73,0.18)'; ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE); }
        }
        // station names (when zoomed in enough to read)
        if ((this.cam.zoom || 1) >= 0.7) {
            ctx.font = 'bold 11px VT323, monospace';
            ctx.textAlign = 'center';
            for (const S of idx.stations.values()) {
                const st = S.st;
                if (!this.railInView(st.x, st.y, 80) || !this.railTileVisible(st.tc, st.tr)) continue;
                const ox = st.axis === 'v' ? 30 : 0, oy = st.axis === 'v' ? 0 : -22;
                ctx.fillStyle = 'rgba(0,0,0,0.6)';
                const w = ctx.measureText(st.stationName).width + 8;
                ctx.fillRect(st.x + ox - w / 2, st.y + oy - 8, w, 12);
                ctx.fillStyle = this.railMgrOk(S) ? '#ece6d2' : '#ffa657';
                ctx.fillText(st.stationName, st.x + ox, st.y + oy + 2);
            }
            ctx.textAlign = 'left';
        }
        // module blueprints / dismantling modules standing on the track
        for (const t of idx.tiles.values()) {
            if (!t.mod) continue;
            const e = t.mod;
            if (!this.railInView(e.x, e.y, 32)) continue;
            ctx.save();
            ctx.globalAlpha = e.underConstruction ? 0.3 + 0.55 * (e.buildProgress / (e.buildTime || 1)) : 0.9;
            ctx.translate(e.x, e.y);
            if (e.axis === 'v') ctx.rotate(Math.PI / 2);
            ctx.drawImage(RAIL_SPR[e.type], -16, -11);
            ctx.restore();
            if (e.underConstruction) { ctx.strokeStyle = 'rgba(88,166,255,0.7)'; ctx.setLineDash([3, 3]); ctx.strokeRect(e.x - 15, e.y - 15, 30, 30); ctx.setLineDash([]); }
            if (this.selectedIds.has(e.id)) { ctx.strokeStyle = '#3fb950'; ctx.lineWidth = 1.5; ctx.strokeRect(e.x - 16, e.y - 16, 32, 32); }
        }
    },
    railDrawTrackTile(ctx, t, ghost) {
        const e = t.rail;
        if (e.ruined) {   // V14 (world update): broken track of the old base — its own bits, rusted, sleepers missing
            // Optimization pass: the three layers are composited once per tile look (same pixels, one draw per frame)
            const conn = e.conn || 0, ax = e.axis0 || 'h', seed = t.c * 13 + t.r * 7, k = (t.c * 5 + t.r * 3) % 4;
            const cache = this._railRuinCv || (this._railRuinCv = new Map());
            const key = conn + ax + ':' + seed + ':' + k;
            let cv = cache.get(key);
            if (!cv) {
                cv = document.createElement('canvas'); cv.width = TILE_SIZE; cv.height = TILE_SIZE;
                const c2 = cv.getContext('2d');
                c2.drawImage(railTrackSprite(conn, ax), 0, 0);
                c2.drawImage(ruinOverlay(32, 32, seed), 0, 0);
                c2.fillStyle = 'rgba(58,55,51,0.85)';
                c2.fillRect(6 + k * 4, 8, 6, 16);   // a missing stretch of rail
                if (cache.size > 400) cache.clear();
                cache.set(key, cv);
            }
            ctx.drawImage(cv, t.c * TILE_SIZE, t.r * TILE_SIZE);
            return;
        }
        const mask = ghost ? (e.conn || 0) : t.m;
        const axis0 = mask === 0 ? ((e.conn & 5) && !(e.conn & 10) ? 'v' : (e.axis0 || 'h')) : 'h';
        const spr = railTrackSprite(mask, axis0);
        if (ghost) {
            ctx.globalAlpha = 0.3 + 0.5 * ((e.buildProgress || 0) / (e.buildTime || 1));
            ctx.drawImage(spr, t.c * TILE_SIZE, t.r * TILE_SIZE);
            ctx.globalAlpha = 1;
            ctx.strokeStyle = 'rgba(88,166,255,0.45)'; ctx.lineWidth = 1;
            ctx.strokeRect(t.c * TILE_SIZE + 2, t.r * TILE_SIZE + 2, TILE_SIZE - 4, TILE_SIZE - 4);
        } else ctx.drawImage(spr, t.c * TILE_SIZE, t.r * TILE_SIZE);
    },
    renderTrains(ctx) {
        const ipv = this.railInsertPreview();   // owner request (V15 additions): cars sliding apart for a car being inserted
        for (const t of this.trains || []) {
            const cars = this.railCars(t);
            const pvT = ipv && ipv.trainId === t.id ? ipv : null;
            const sel = cars.some(c => this.selectedIds.has(c.id));
            for (const c of cars) {
                if (!this.railInView(c.x, c.y, 40)) continue;
                const spr = RAIL_SPR[c.type];
                ctx.save();
                // owner request (cars added to a finished train): the coupling shunt slides the moved cars into place
                let sx = 0, sy = 0;
                if (c._shunt) {
                    const k = Math.min(1, Math.max(0, (this.elapsedTime - c._shunt.t0) / 1.4));
                    if (k >= 1) delete c._shunt;
                    else { const e = 1 - (k * k * (3 - 2 * k)); sx = c._shunt.dx * e; sy = c._shunt.dy * e; }
                }
                let ang = c.angle || 0;
                const tg = pvT ? pvT.targets.get(c.id) : null;
                if (tg) {
                    sx += (tg.x - c.x) * pvT.k; sy += (tg.y - c.y) * pvT.k;
                    let d = tg.ang - ang; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
                    ang += d * pvT.k;
                }
                ctx.translate(c.x + sx, c.y + sy);
                ctx.rotate(ang);
                ctx.fillStyle = 'rgba(0,0,0,0.3)';
                ctx.fillRect(-14, -9, 30, 20);
                if (spr) ctx.drawImage(spr, -16, -11);
                if (c.ruined) ctx.drawImage(ruinOverlay(32, 22, c.id), -16, -11);   // V14 (world update): damaged car of the old base
                if (c.wrecked || c.hp < c.maxHp * 0.7 || this.elapsedTime - (c._hitT || -9) < 0.12) this.drawTrainDamage(ctx, c);   // V14 (train damage)
                if (c.type === 'car_unit') this.drawRailPassengers(ctx, c);           // V14 (world update): the troops / vehicle aboard
                if (c.type === 'tracklayer') this.drawTrackLayerLoad(ctx, c);         // V14 (track layer): rail stack + working gantry
                if (sel) { ctx.strokeStyle = t.valid ? '#3fb950' : '#ffa657'; ctx.lineWidth = 1.5; ctx.strokeRect(-16, -11, 32, 22); }
                ctx.restore();
                if (c.layP) this.drawTrackLayFx(ctx, c);
                if (c.hp < c.maxHp) this.renderHealthBar(ctx, c.x, c.y - 16, 26, c.hp, c.maxHp, c.wrecked ? '#ff4d3a' : (c.ruined ? '#ffa657' : (c.hp < c.maxHp * 0.4 ? '#ff7b72' : '#3fb950')));   // V14 fix: the bar's real signature
            }
            if (sel && cars.length && (this.cam.zoom || 1) >= 0.6) {
                const h = cars[0];
                ctx.font = 'bold 11px VT323, monospace';
                ctx.fillStyle = t.valid ? '#f2cc60' : '#ffa657';
                ctx.fillText(t.name + (t.valid ? '' : (cars.some(c => c.wrecked) ? ' (WRECKED)' : (cars.some(c => c.ruined) ? ' (DAMAGED)' : ' (INCOMPLETE)'))), h.x - 20, h.y - 18);
            }
        }
        this.renderRailBoardFx(ctx);   // V14 (world update): soldiers stepping onto a car
    },
    renderRailSignals(ctx) {
        if (!this._railIdx) return;
        const idx = this._railIdx, held = this._railHeld || new Map(), occ = this._railOcc || new Map();
        for (const t of idx.tiles.values()) {
            if (!t.sig) continue;
            const s = t.sig, x = t.c * TILE_SIZE + 16, y = t.r * TILE_SIZE + 16;
            if (!this.railInView(x, y, 32) || !this.railTileVisible(t.c, t.r)) continue;
            ctx.save();
            if (s.underConstruction) ctx.globalAlpha = 0.45;
            // aspect: red when the signal tile or the block beyond (either side) is taken by a train
            let red = occ.get(t.k) !== undefined;
            if (!red && !s.underConstruction) for (let sd = 0; sd < 4; sd++) { if (!(t.m & (1 << sd))) continue; const n = this.railNeighbor(t, sd); if (n && held.get(n.block) !== undefined) { red = true; break; } }
            const px = s.axis === 'h' ? x : x + 12, py = s.axis === 'h' ? y - 12 : y;
            ctx.fillStyle = '#30363d'; ctx.fillRect(px - 1, py - 1, 2, 6);
            ctx.fillStyle = s.type === 'chain_signal' ? '#1d3b45' : '#14171b';
            ctx.fillRect(px - 4, py - 9, 8, 10);
            ctx.fillStyle = red ? '#ff4d3a' : (s.type === 'chain_signal' ? '#62d6e6' : '#3fdc5a');
            ctx.beginPath(); ctx.arc(px, py - 4, 2.4, 0, Math.PI * 2); ctx.fill();
            if (s.oneway != null) {
                ctx.strokeStyle = '#f4bb35'; ctx.lineWidth = 1.5;
                const ax = RAIL_DC[s.oneway] * 7, ay = RAIL_DR[s.oneway] * 7;
                ctx.beginPath(); ctx.moveTo(x - ax, y - ay); ctx.lineTo(x + ax, y + ay);
                ctx.lineTo(x + ax * 0.4 - ay * 0.5, y + ay * 0.4 + ax * 0.5);
                ctx.moveTo(x + ax, y + ay); ctx.lineTo(x + ax * 0.4 + ay * 0.5, y + ay * 0.4 - ax * 0.5); ctx.stroke();
            }
            if (this.selectedIds.has(s.id)) { ctx.strokeStyle = '#3fb950'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 15, y - 15, 30, 30); }
            ctx.restore();
        }
    },
    // the train gate: track through it, two leaves that slide into the pillars (openT 0..1), tier-3 plating colours
    // layer 'base' = the track and the floor slot (drawn with the ground, UNDER trains); layer 'top' (default, from the
    // entity pass) = leaves, pillars and lamps ABOVE trains — so a train visibly passes through the open gate
    drawTrainGate(ctx, ent, layer = 'top') {
        const o = Math.max(0, Math.min(1, ent.openT !== undefined ? ent.openT : (ent.isOpen ? 1 : 0)));
        const t3 = (ent.tier || 0) >= 3;
        ctx.save();
        ctx.translate(ent.x, ent.y);
        ctx.rotate((ent.rotation || 0) * (Math.PI / 2));
        if (layer === 'base') {
            ctx.drawImage(railTrackSprite(5), -16, -16);
            ctx.fillStyle = 'rgba(22, 27, 34, 0.75)'; ctx.fillRect(-16, -4, 7, 8); ctx.fillRect(9, -4, 7, 8);
            ctx.fillStyle = 'rgba(22, 27, 34, 0.45)'; ctx.fillRect(-9, -4, 18, 1); ctx.fillRect(-9, 3, 18, 1);
            ctx.restore();
            return;
        }
        const pil = t3 ? '#5b6b78' : '#484f58', leaf = t3 ? '#46525c' : '#2d333b';
        const w = 9 * (1 - o);
        ctx.fillStyle = leaf; ctx.fillRect(-9, -4, w, 8); ctx.fillRect(9 - w, -4, w, 8);
        if (w > 1) { ctx.fillStyle = '#d29922'; ctx.fillRect(-9, -1, w, 2); ctx.fillRect(9 - w, -1, w, 2); }
        ctx.fillStyle = pil; ctx.fillRect(-16, -14, 7, 28); ctx.fillRect(9, -14, 7, 28);
        ctx.fillStyle = t3 ? '#8b9aa6' : '#8b949e'; ctx.fillRect(-14, -12, 3, 1); ctx.fillRect(11, -12, 3, 1); ctx.fillRect(-14, 11, 3, 1); ctx.fillRect(11, 11, 3, 1);
        ctx.fillStyle = ent.isOpen ? '#3fb950' : '#f85149'; ctx.fillRect(-14, -2, 3, 4); ctx.fillRect(11, -2, 3, 4);
        ctx.restore();
    },
    renderRailPlacement(ctx) {
        const type = this.buildPlacementType;
        this.renderBridgeBoundaries(ctx);
        const mx = this.mouseWorld.x, my = this.mouseWorld.y;
        if (type === 'rail') {
            const path = (this.isDragBuilding && this._railDrag) ? this._railDrag : [{ c: Math.floor(mx / TILE_SIZE), r: Math.floor(my / TILE_SIZE) }];
            const { plan, status } = this.railPlanDrag(path);
            let n = 0;
            path.forEach((p, i) => {
                const x = p.c * TILE_SIZE, y = p.r * TILE_SIZE, st = status[i];
                const t = this.railTile(p.c, p.r);
                const bits = ((t && t.rail ? t.rail.conn : 0) || 0) | (plan.get(railKey(p.c, p.r)) || 0);
                if (st !== 'bad' && !(t && t.st)) { ctx.globalAlpha = 0.6; ctx.drawImage(railTrackSprite(bits, this.placementRotation % 2 === 1 ? 'v' : 'h'), x, y); ctx.globalAlpha = 1; }
                ctx.fillStyle = st === 'bad' ? 'rgba(248,81,73,0.35)' : (st === 'existing' ? 'rgba(88,166,255,0.18)' : 'rgba(63,185,80,0.22)');
                ctx.strokeStyle = st === 'bad' ? '#f85149' : (st === 'existing' ? '#58a6ff' : '#3fb950');
                ctx.lineWidth = 1;
                ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE); ctx.strokeRect(x + 0.5, y + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
                if (st === 'new') n++;
            });
            const last = path[path.length - 1];
            const lx = last.c * TILE_SIZE + 16, ly = last.r * TILE_SIZE + 16;
            ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = '#ece6d2';
            ctx.fillText(`${n} NEW TILE${n === 1 ? '' : 'S'} · ${n * BUILDING_DEFS.rail.scrap} SCRAP`, lx - 40, ly - 20);
            const rs = this.placementResStatus('rail', lx, ly);
            if (rs && n) this.drawPlacementResLabel(ctx, rs, lx, ly + 30);
            return;
        }
        const chk = this.railPlacementCheck(type, mx, my);
        const cells = chk.tiles || chk.foot || [];
        for (const p of cells) {
            ctx.fillStyle = chk.ok ? 'rgba(63,185,80,0.3)' : 'rgba(248,81,73,0.32)';
            ctx.strokeStyle = chk.ok ? '#3fb950' : '#f85149';
            ctx.lineWidth = 1.5;
            ctx.fillRect(p.c * TILE_SIZE, p.r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
            ctx.strokeRect(p.c * TILE_SIZE + 0.5, p.r * TILE_SIZE + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
        }
        if (chk.ok && (type === 'station' || type === 'station_ext')) {
            for (const p of cells) { ctx.save(); ctx.globalAlpha = 0.55; ctx.translate(p.c * TILE_SIZE + 16, p.r * TILE_SIZE + 16); if (chk.axis === 'v') ctx.rotate(Math.PI / 2); ctx.drawImage(type === 'station' ? RAIL_SPR.plat_h : RAIL_SPR.plat_ext_h, -16, -16); ctx.restore(); }
        } else if (chk.ok && type === 'stationmgr') {   // the 2x1 manager, turned toward its platform
            ctx.save(); ctx.globalAlpha = 0.55; ctx.translate(chk.x, chk.y); ctx.rotate(this.stationMgrArtAngle({ fw: chk.fw, fh: chk.fh, mgrSide: chk.side })); ctx.drawImage(SpriteBank.bld_stationmgr_h, -32, -16); ctx.restore();
        } else if (chk.ok && RAIL_MODULES.includes(type)) {
            ctx.save(); ctx.globalAlpha = 0.6; ctx.translate(chk.x, chk.y); if (chk.axis === 'v') ctx.rotate(Math.PI / 2); ctx.drawImage(RAIL_SPR[type], -16, -11); ctx.restore();
        }
        const cx = chk.x !== undefined ? chk.x : mx, cy = chk.y !== undefined ? chk.y : my;
        ctx.font = 'bold 12px VT323, monospace';
        if (!chk.ok && chk.why) { ctx.fillStyle = '#ff7b72'; ctx.fillText(chk.why, cx - 60, cy - 24); }
        else {
            const rs = this.placementResStatus(type, cx, cy);
            if (rs) this.drawPlacementResLabel(ctx, rs, cx, cy + 30);
        }
    },
    // minimap: track as thin grey marks, trains as yellow dots
    renderRailMinimap(mctx, toX, toY, scale) {
        if (!this._railIdx) return;
        mctx.fillStyle = 'rgba(160,160,150,0.8)';
        const s = Math.max(1, scale * TILE_SIZE);
        for (const t of this._railIdx.tiles.values()) {
            if (!t.kind) continue;
            mctx.fillRect(toX(t.c * TILE_SIZE), toY(t.r * TILE_SIZE), s, s);
        }
        mctx.fillStyle = '#f2cc60';
        for (const tr of this.trains || []) for (const c of this.railCars(tr)) mctx.fillRect(toX(c.x) - 1, toY(c.y) - 1, 3, 3);
    }
});
