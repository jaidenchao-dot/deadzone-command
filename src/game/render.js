'use strict';
// Main world renderer (terrain, structures, effects, overlays)
// Perf: terrain chunk cache — tiles per chunk side, chunk paints per frame, cached canvases kept (at least / beyond the view)
const TERRAIN_CHUNK = { tiles: 16, buildsPerFrame: 8, minCache: 48, spare: 24 };
defineGameMethods({
    // owner request (V15 balance): the howitzer targeting circle shows the REAL blast (the largest splash among the
    // selected batteries — tier upgrades never change it) and, dashed, blast + the scatter at the farthest battery's
    // distance. It used to be a fixed 64 px circle (close to the old 76 px blast).
    artilleryReticle(x, y) {
        const bats = [...this.selectedIds].map(id => this.getEntityById(id)).filter(e => e && e.category === 'building' && e.type === 'artillery' && e.faction === 'player' && !e.underConstruction);
        if (!bats.length) return { blast: BUILDING_DEFS.artillery.splash, scatter: 0 };
        let blast = 0, scatter = 0;
        for (const b of bats) {
            blast = Math.max(blast, b.splash || BUILDING_DEFS.artillery.splash);
            scatter = Math.max(scatter, this.artilleryDispersion(Math.hypot(x - b.x, y - b.y), b) || 0);
        }
        return { blast, scatter };
    },
    // ========================================================================
    // 11. PIXEL-ART CANVAS & RADAR MINIMAP RENDERING (NYC URBAN ENVIRONMENT)
    // ========================================================================
    render() {
        const ctx = this.ctx;
        const cw = this.canvas.width;
        const ch = this.canvas.height;
        if (!cw || !ch) return;

        // Reset any context state left over from an interrupted frame (transform, alpha, dashes).
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1.0;
        ctx.setLineDash([]);

        ctx.fillStyle = '#090c10';
        ctx.fillRect(0, 0, cw, ch);

        if (!this.terrain || this.terrain.length === 0 || !this.fog || this.fog.length === 0) return;
        this._rFrame = (this._rFrame || 0) + 1;   // V13: render frame counter (building cache budget / LRU)

        const z = this.cam.zoom || 1.0;
        const viewW = cw / z;
        const viewH = ch / z;

        const startCol = Math.max(0, Math.floor(this.cam.x / TILE_SIZE));
        const endCol = Math.min(MAP_COLS - 1, Math.ceil((this.cam.x + viewW) / TILE_SIZE));
        const startRow = Math.max(0, Math.floor(this.cam.y / TILE_SIZE));
        const endRow = Math.min(MAP_ROWS - 1, Math.ceil((this.cam.y + viewH) / TILE_SIZE));
        const reveal = this.fogRevealed();   // V11.2: Fog of War cheat — draw every generated tile, no fog layer

        ctx.save();
        ctx.scale(z, z);
        ctx.translate(-Math.floor(this.cam.x), -Math.floor(this.cam.y));
        // Update 10.1: restrained camera shake (render-only — input keeps using the real camera position)
        const shk = this.shakeOffset();
        if (shk) ctx.translate(shk.x, shk.y);

        // 1. Urban Terrain Layer + NYC Road Markings & Crosswalks
        // Perf: fully explored (or cheat-revealed) 16x16-tile chunks are drawn from cached canvases; the rest tile by tile
        this.renderTerrain(ctx, startCol, endCol, startRow, endRow, reveal);

        // V11.1: bridge structures (rails, piers, towers, cables, checkpoint signs) sit on the terrain
        this.renderBridges(ctx, this.cam.x, this.cam.y, this.cam.x + viewW, this.cam.y + viewH);

        // Update 5: per-city ground palette (Manhattan unchanged)
        if (this.mapDef && this.mapDef.tint) {
            ctx.fillStyle = this.mapDef.tint;
            ctx.fillRect(startCol * TILE_SIZE, startRow * TILE_SIZE, (endCol - startCol + 1) * TILE_SIZE, (endRow - startRow + 1) * TILE_SIZE);
        }
        // Graphics overhaul: wet streets, settling snow, ash dust (atmosphere.js — render-only)
        this.renderGroundWeather(ctx, startCol * TILE_SIZE, startRow * TILE_SIZE, (endCol - startCol + 1) * TILE_SIZE, (endRow - startRow + 1) * TILE_SIZE);

        // 2. District Boundary Dashed Tactical Lines & Subtle Ground Labels
        ctx.save();
        for (const d of this.districts) {
            const x1 = d.c1 * TILE_SIZE;
            const y1 = d.r1 * TILE_SIZE;
            const x2 = (d.c2 + 1) * TILE_SIZE;
            const y2 = (d.r2 + 1) * TILE_SIZE;
            if (x2 < this.cam.x || x1 > this.cam.x + viewW || y2 < this.cam.y || y1 > this.cam.y + viewH) continue;

            ctx.strokeStyle = d.status === 'reclaimed' ? 'rgba(63, 185, 80, 0.35)' :
                              (d.status === 'contested' ? 'rgba(210, 153, 34, 0.35)' : 'rgba(248, 81, 73, 0.25)');
            ctx.lineWidth = 2;
            ctx.setLineDash([8, 6]);
            ctx.strokeRect(x1 + 2, y1 + 2, x2 - x1 - 4, y2 - y1 - 4);
            ctx.setLineDash([]);

            const midC = Math.floor((d.c1 + d.c2) / 2);
            const midR = Math.floor((d.r1 + d.r2) / 2);
            if (reveal || (this.fog[midR] && this.fog[midR][midC] > 0)) {
                ctx.font = 'bold 18px VT323, monospace';
                ctx.fillStyle = d.status === 'reclaimed' ? 'rgba(126, 231, 135, 0.32)' : 'rgba(201, 209, 217, 0.22)';
                ctx.fillText(`${d.name.toUpperCase()} [${d.status.toUpperCase()}]`, x1 + 14, y1 + 22);
            }
        }
        ctx.restore();

        // 2b. Mercenary Territories & Survivor Outposts (marked once explored)
        ctx.save();
        for (const camp of this.mercCamps) {
            if (!camp.discovered) continue;
            if (camp.x + camp.radius < this.cam.x || camp.x - camp.radius > this.cam.x + viewW ||
                camp.y + camp.radius < this.cam.y || camp.y - camp.radius > this.cam.y + viewH) continue;
            const campAliveKnown = camp.knownAlive !== false;
            ctx.strokeStyle = campAliveKnown ? 'rgba(255, 123, 114, 0.34)' : 'rgba(139, 148, 158, 0.22)';
            ctx.lineWidth = 2;
            ctx.setLineDash([10, 7]);
            ctx.beginPath();
            ctx.arc(camp.x, camp.y, camp.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = 'bold 15px VT323, monospace';
            ctx.fillStyle = campAliveKnown ? 'rgba(255, 166, 87, 0.72)' : 'rgba(139, 148, 158, 0.5)';
            ctx.fillText(`BANDIT TERRITORY: ${camp.name.toUpperCase()}${campAliveKnown ? '' : ' [BROKEN]'}`, camp.x - 110, camp.y - camp.radius + 18);
        }
        for (const op of this.outposts) {
            if (!op.discovered) continue;
            if (op.x + 120 < this.cam.x || op.x - 120 > this.cam.x + viewW || op.y + 120 < this.cam.y || op.y - 120 > this.cam.y + viewH) continue;
            const remaining = op.contacted ? 0 : 1;
            ctx.strokeStyle = remaining > 0 ? 'rgba(86, 212, 221, 0.4)' : 'rgba(139, 148, 158, 0.2)';
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.arc(op.x, op.y, op.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = 'bold 14px VT323, monospace';
            ctx.fillStyle = remaining > 0 ? 'rgba(165, 243, 252, 0.75)' : 'rgba(139, 148, 158, 0.5)';
            const opTag = op.contacted ? ' [JOINED YOUR COMMAND]' : '';
            ctx.fillText(`ARMED SURVIVOR OUTPOST: ${op.name.toUpperCase()}${opTag}`, op.x - 100, op.y - op.radius - 6);
        }
        ctx.restore();

        // 3. Ground Decals (Craters & Blood Splatters)
        const dx0 = this.cam.x - 80, dx1 = this.cam.x + viewW + 80, dy0 = this.cam.y - 80, dy1 = this.cam.y + viewH + 80;
        for (const d of this.decals) {
            if (!d.revealed) continue;
            if (d.x < dx0 || d.x > dx1 || d.y < dy0 || d.y > dy1) continue;
            if (d.k === 'cr') { this.drawCraterDecal(ctx, d); continue; }   // V13: pixel-art crater
            ctx.fillStyle = d.color;
            ctx.beginPath();
            ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
            ctx.fill();
        }
        // Update 6: spitter poison puddles
        this.renderAcidPuddles(ctx);
        // Update 10.1: bodies & wrecks lie on the ground under everything that still lives
        this.renderCorpses(ctx, this.cam.x - 80, this.cam.y - 80, this.cam.x + viewW + 80, this.cam.y + viewH + 80);
        this.renderRadZones(ctx);    // V13: radiation zones (faint tint + boundary) under everything
        this.renderFireZones(ctx);
        this.renderBurrowHoles(ctx); // V15: collapsed Burrower tunnels & the cracks over an exit
        this.renderMines(ctx);       // V15: planted mines (Mine Layer)   // V13: napalm fire on the ground
        this.renderBaseDecor(ctx);   // V14 (world update): debris & abandoned equipment of the old base (ground layer)
        this.renderNjGround(ctx, reveal, this.cam.x, this.cam.y, this.cam.x + viewW, this.cam.y + viewH);   // V14 (New Jersey Sector): haze, oil-field / base decor, SAM ruins
        this.renderBiomassGround(ctx, reveal, this.cam.x, this.cam.y, this.cam.x + viewW, this.cam.y + viewH);   // Story (biomass): the creep
        this.renderRailGround(ctx);  // V14: track, platforms, module blueprints
        this.renderTrains(ctx);      // V14: trains on the track

        // 4. Urban Street Props (Wrecked Yellow Taxis, NYPD Cars, Buses, Subway Entrances)
        for (const prop of this.cityProps) {
            if (prop.x < dx0 || prop.x > dx1 || prop.y < dy0 || prop.y > dy1) continue;   // V14 (New Jersey Sector): culled to the view
            const tc = Math.floor(prop.x / TILE_SIZE);
            const tr = Math.floor(prop.y / TILE_SIZE);
            if (!this.fog[tr] || (!this.fog[tr][tc] && !(reveal && this.fog[tr][tc] !== undefined))) continue;
            const spr = SpriteBank['prop_' + prop.type];
            if (!spr) continue;
            ctx.save();
            ctx.translate(prop.x, prop.y);
            ctx.rotate(prop.rot || 0);
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            ctx.restore();
        }

        // 5. NYC Skyscrapers, Brownstones, Warehouses & Ruined Buildings (2.5D Pixel Art)
        for (const b of this.cityStructures) {
            if (b.x + b.pxW < this.cam.x || b.x > this.cam.x + viewW || b.y + b.pxH < this.cam.y || b.y > this.cam.y + viewH) continue;
            let anyExplored = reveal && !!this.fog[b.r] && this.fog[b.r][b.c] !== undefined;
            for (let rr = b.r; rr < b.r + b.h && !anyExplored; rr++) {
                for (let cc = b.c; cc < b.c + b.w; cc++) {
                    if (this.fog[rr] && this.fog[rr][cc] > 0) { anyExplored = true; break; }
                }
            }
            if (!anyExplored) continue;

            // V13: detailed facades / roofs, weathering and localised damage, painted once into a cached canvas
            this.renderCityStructure(ctx, b, z);
        }
        this.renderBiomassGround(ctx, reveal, this.cam.x, this.cam.y, this.cam.x + viewW, this.cam.y + viewH, true);   // Story (biomass): creep over collapsed buildings

        // 5b. V14 (world update): survivor compound platforms (under the defenders) and rooftop survivor camps (on the roofs)
        this.renderCompoundPlatforms(ctx);
        this.renderRoofCamps(ctx);

        // 6. Y-Sorted Entities (Hives, Military Buildings, Vehicles, Infantry, Zombies)
        // Update 3 FOG FIX: non-player units are drawn ONLY while in live vision; structures outside live
        // vision are drawn from the player's last-known snapshot (never from their live state).
        // Update 4: only draw what is on screen (big win with thousands of infected)
        // Perf: the screen test now runs BEFORE the fog checks (same list, same order as before — it used to collect
        // every visible entity of the map and splice the off-screen ones out one by one, which with the Fog of War
        // cheat meant thousands of splices per frame)
        const cullPad = 120;
        const cx0 = this.cam.x - cullPad, cx1 = this.cam.x + viewW + cullPad;
        const cy0 = this.cam.y - cullPad, cy1 = this.cam.y + viewH + cullPad;
        const onScreen = (ve) => !(ve.x < cx0 || ve.x > cx1 || ve.y < cy0 || ve.y > cy1);
        const visibleEntities = [];
        const liveStructs = new Map();
        for (const e of this.entities) {
            if (e.faction === 'player' || e.category === 'depot') {
                if (onScreen(e)) visibleEntities.push(e);
            } else if (this.isMemoryEntity(e)) {
                liveStructs.set(e.id, e);
            } else if (onScreen(e) && this.isEntityVisible(e)) {
                visibleEntities.push(e);
            }
        }
        for (const [id, live] of liveStructs) {
            if (onScreen(live) && this.isEntityVisible(live)) visibleEntities.push(live);
        }
        for (const [id, snap] of this.knownStructures) {
            if (!onScreen(snap)) continue;
            const live = liveStructs.get(id);
            if (live && this.isEntityVisible(live)) continue;
            visibleEntities.push(snap);
        }
        // soldiers on (or climbing) a wall sort below the wall rows they stand on, so no section ever covers them
        const sortY = (e) => e.isAir ? 99999 : (e.category === 'item' ? 99998 : ((e.onWall || e.climbT > 0 || e.topWall || e.climb) ? e.y + 24 : (e.category === 'building' && e.mountedOn ? e.y + 0.5 : e.y)));   // V11: ground items draw above crowds, below aircraft
        visibleEntities.sort((a, b) => sortY(a) - sortY(b));

        this.renderEntityShadows(ctx, visibleEntities, z);   // Graphics overhaul: drop shadows under everything (one pass, below every entity)
        for (const ent of visibleEntities) {
            // V14 (world update): units on a roof (or on its stairwell) are drawn at the roof's height
            const lift = ent.category === 'zombie' ? (ent.climb || ent.topWall || ent.roof ? this.climberLift(ent) : null)   // V15: Climbers
                : (ent.roof || ent.roofClimb) ? this.roofLift(ent) : (ent._alightT !== undefined ? this.railAlightLift(ent) : null);   // + stepping off a train
            if (lift) { ctx.save(); ctx.translate(lift.dx, lift.dy); }
            this.renderEntity(ctx, ent);
            if (lift) ctx.restore();
        }
        // (Graphics overhaul: the drifting cloud shadows are painted into the grade layer — renderNightLighting, below)

        // 7. Projectiles & Tracers
        for (const p of this.projectiles) {
            if (p.weapon === 'flame') continue;   // V13: flamethrower rounds are invisible — drawn as one continuous stream below
            if (p.faction !== 'player' && !this.isWorldPointVisible(p.x, p.y)) continue;
            if (p.acid) {
                // Update 6: lobbed glob — ground shadow + body raised on a parabolic arc with a short trail
                const k = Math.min(1, p.t / p.T);
                const h = p.arcH * 4 * k * (1 - k);
                ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
                ctx.beginPath();
                ctx.ellipse(p.x, p.y, 3.5, 2, 0, 0, Math.PI * 2);
                ctx.fill();
                const k0 = Math.max(0, k - 0.07);
                const tx = p.sx + (p.ex - p.sx) * k0, ty = p.sy + (p.ey - p.sy) * k0 - p.arcH * 4 * k0 * (1 - k0);
                ctx.strokeStyle = 'rgba(126, 231, 135, 0.55)';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(tx, ty);
                ctx.lineTo(p.x, p.y - h);
                ctx.stroke();
                ctx.fillStyle = '#7ee787';
                ctx.fillRect(Math.round(p.x) - 3, Math.round(p.y - h) - 3, 6, 6);
                ctx.fillStyle = '#c3e04a';
                ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y - h) - 2, 2, 2);
                continue;
            }
            if (p.weapon === 'hellfire' || p.weapon === 'rockets' || p.weapon === 'bomb') {
                // Update 10.1: physical missile / rocket / bomb bodies pointing along their flight path, with exhaust
                const spr = p.weapon === 'hellfire' ? SpriteBank.missile_hellfire : (p.weapon === 'rockets' ? SpriteBank.missile_rocket
                    : ((p.payload && BOMB_PAYLOADS[p.payload] && SpriteBank[BOMB_PAYLOADS[p.payload].sprite]) || SpriteBank.bomb_body));   // V13: payload bomb bodies
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(Math.atan2(p.vy, p.vx));
                if (p.weapon !== 'bomb') {
                    const f = 0.6 + Math.random() * 0.4;
                    ctx.fillStyle = 'rgba(255, 166, 87, 0.85)'; ctx.fillRect(-spr.width / 2 - 6 * f, -1.5, 6 * f, 3);
                    ctx.fillStyle = '#fff3c4'; ctx.fillRect(-spr.width / 2 - 2, -1, 2, 2);
                }
                ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
                ctx.restore();
                continue;
            }
            if (p.weapon === 'grenade') {
                // V13: HAVOC incendiary grenade — a dark round with a burning fuse trail
                ctx.strokeStyle = 'rgba(255, 123, 57, 0.6)'; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
                ctx.fillStyle = '#2d333b'; ctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) - 2, 4, 4);
                ctx.fillStyle = '#ff7b39'; ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 2, 2);
                continue;
            }
            if (p.pierce !== undefined) {
                // V11.7: Sniper Turret round — a long, thin, pale streak with a white head (clearly a bullet, not a beam)
                ctx.strokeStyle = 'rgba(201, 209, 217, 0.55)'; ctx.lineWidth = 1;
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
                ctx.strokeStyle = '#e6edf3'; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.012, p.y - p.vy * 0.012); ctx.stroke();
                ctx.fillStyle = '#ffffff'; ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
                continue;
            }
            ctx.strokeStyle = p.weapon === 'acid' ? '#7ee787' : (HEAVY_EXPLOSIVE_WEAPONS.has(p.weapon) ? '#ffa657' :
                              (p.weapon === 'flame' ? '#ff9b42' :
                              (p.faction === 'merc' ? '#ff8e5a' : (p.faction === 'survivor' ? '#a5d6ff' : '#f2cc60'))));
            ctx.lineWidth = p.weapon === 'flame' ? 5 : (HEAVY_EXPLOSIVE_WEAPONS.has(p.weapon) ? 3.5 : 2);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
            ctx.stroke();
            if (p.weapon !== 'flame' && p.weapon !== 'acid') {   // bright tracer head
                ctx.fillStyle = '#fff3c4';
                ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
            }
        }

        // V13: continuous flamethrower streams (render-only; the damage is the invisible flame rounds above)
        this.renderRailSignals(ctx);   // V14: signal posts & aspects above the trains
        this.renderTrackLayAir(ctx);   // V14 (track layer): Chinook rail bundles / sections being lowered, planned routes
        this.renderFlameStreams(ctx);

        // V11.7: laser beams & burning enemies (Laser Turret)
        this.renderTurretEffects(ctx);
        this.renderHeliGrab(ctx);   // V15: infected clinging to helicopters

        // 8. Incoming Tactical Cruise Missiles (Update 10.1: a physical missile body on a smooth arc with an exhaust
        //    trail — the smoke itself is emitted by updateMissileFx along the real path; no more beam from the silo)
        for (const m of this.missiles) {
            const ms = this.missileState(m);
            ctx.strokeStyle = 'rgba(248, 81, 73, 0.55)';
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.arc(m.targetX, m.targetY, 155 * (1 - ms.p * 0.35), 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            // ground shadow follows the flight path at ground level
            const gx = m.startX + (m.targetX - m.startX) * ms.p, gy = m.startY + (m.targetY - m.startY) * ms.p;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
            ctx.beginPath(); ctx.ellipse(gx, gy, 10, 4, Math.atan2(m.targetY - m.startY, m.targetX - m.startX), 0, Math.PI * 2); ctx.fill();
            const spr = SpriteBank.missile_cruise;
            ctx.save();
            ctx.translate(ms.x, ms.y);
            ctx.rotate(ms.heading);
            const f = 0.7 + Math.random() * 0.3;
            ctx.fillStyle = 'rgba(255, 166, 87, 0.9)'; ctx.fillRect(-spr.width / 2 - 10 * f, -2, 10 * f, 4);
            ctx.fillStyle = '#fff3c4'; ctx.fillRect(-spr.width / 2 - 4, -1, 4, 2);
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            ctx.restore();
        }

        // 9. Active Artillery Loop Reticles
        for (const ent of this.entities) {
            if (ent.type === 'artillery' && ent.bombardTarget) {
                ctx.strokeStyle = 'rgba(255, 166, 87, 0.7)';
                ctx.setLineDash([5, 5]);
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(ent.bombardTarget.x, ent.bombardTarget.y, 64, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.font = 'bold 14px VT323, monospace';
                ctx.fillStyle = '#ffa657';
                ctx.fillText(ent.bombardLoop ? 'ARTY LOOP' : 'ARTY SALVO', ent.bombardTarget.x - 24, ent.bombardTarget.y - 68);
            }
        }
        // 9b. V11: artillery ranges, fire mission markers, radio coverage of selected operators, HQ deploy ring
        this.renderFireSupportOverlay(ctx);
        this.renderStorageOverlay(ctx);   // V13 (resource storage): storage ranges / links / collector connections (selection or placement only)
        // 9c. V11: A-10 gun runs (jet, tracers, strafed strip) and the strike-point preview
        this.renderAirstrikes(ctx);
        this.renderParaDrops(ctx);       // owner request (V15): paratroopers under their canopies, the transport
        this.renderHavocOverlays(ctx);   // V13: Bulwark discharges, Obliteration targeting sheaf
        this.renderBomberTargeting(ctx); // V13: Bomber missions, TARGET LOCATION marker / carpet strip preview
        this.renderArmyOverlay(ctx);     // Army Command Center: gathering place & open slots
        this.renderProtectOverlay(ctx);  // V15: PROTECT UNIT ring / tethers (selected protectors or guarded units)
        this.renderShieldWallOverlay(ctx);   // owner request (V15): a selected shield wall's front, ADD TROOPS circle
        this.renderArmsOverlay(ctx);     // rocket truck FIRE SALVO / towed mortar ranges & barrage / Strike Aircraft strips & zones

        // 10. Tactical Order Waypoint Lines (Update 10: + queued orders, strict targets, delivery zones)
        for (const ent of this.entities) {
            if (!this.selectedIds.has(ent.id) || ent.faction !== 'player') continue;
            let lx = ent.x, ly = ent.y;
            if (ent.targetPos) {
                ctx.strokeStyle = 'rgba(86, 211, 100, 0.65)';
                ctx.setLineDash([4, 4]);
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(ent.x, ent.y);
                ctx.lineTo(ent.targetPos.x, ent.targetPos.y);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.fillStyle = '#56d364';
                ctx.fillRect(ent.targetPos.x - 3, ent.targetPos.y - 3, 6, 6);
                lx = ent.targetPos.x; ly = ent.targetPos.y;
            } else if (ent.state !== 'idle' && ent.targetId) {
                const t = this.getEntityById(ent.targetId);
                if (t) { lx = t.x; ly = t.y; }
            }
            if (ent.orders && ent.orders.length) {
                ctx.strokeStyle = 'rgba(86, 212, 221, 0.55)';
                ctx.setLineDash([3, 5]);
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(lx, ly);
                const pts = [];
                for (let oi = 0; oi < ent.orders.length && oi < 24; oi++) {
                    const p = this.orderPoint(ent.orders[oi]);
                    if (!p) continue;
                    ctx.lineTo(p.x, p.y);
                    pts.push([p, ent.orders[oi]]);
                }
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.font = 'bold 11px VT323, monospace';
                pts.forEach(([p, o], k) => {
                    ctx.fillStyle = o.kind === 'attack' ? '#ff7b72' : (o.kind === 'build' ? '#f2cc60' : (o.kind === 'dismantle' ? '#ffa657' : '#56d4dd'));
                    ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
                    ctx.fillStyle = '#a5f3fc';
                    ctx.fillText(String(k + 1), p.x + 5, p.y - 4);
                });
            }
            if (ent.strictTargetId) {
                const t = this.getEntityById(ent.strictTargetId);
                if (t) {
                    const r = (t.radius || 10) + 6;
                    const pulse = 0.6 + Math.sin(performance.now() * 0.01) * 0.3;
                    ctx.strokeStyle = `rgba(255, 123, 114, ${pulse})`;
                    ctx.lineWidth = 2;
                    ctx.setLineDash([2, 3]);
                    ctx.beginPath(); ctx.moveTo(ent.x, ent.y); ctx.lineTo(t.x, t.y); ctx.stroke();
                    ctx.setLineDash([]);
                    // reticle corners
                    ctx.beginPath();
                    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
                        ctx.moveTo(t.x + sx * r, t.y + sy * (r - 6)); ctx.lineTo(t.x + sx * r, t.y + sy * r); ctx.lineTo(t.x + sx * (r - 6), t.y + sy * r);
                    });
                    ctx.stroke();
                    ctx.font = 'bold 12px VT323, monospace';
                    ctx.fillStyle = '#ff7b72';
                    ctx.fillText('STRICT', t.x - 14, t.y - r - 4);
                }
            }
            if (ent.zone && this.hasZoneDuty(ent) && ent.type !== 'droidstation') this.renderDeliveryZone(ctx, ent.zone, false, ent.type === 'mechanic');
        }
        this.renderDroidOverlay(ctx);   // owner request (V15): patrol area & route
        if (this.zoneDrag) this.renderZoneDrag(ctx);

        // 10b. Update 3: RETURN TO HQ range ring when rescued survivors are selected
        if (this.entities.some(e => this.selectedIds.has(e.id) && e.isSurvivor && e.faction === 'player')) {
            const hq = this.entities.find(e => e.faction === 'player' && e.type === 'hq');
            if (hq) {
                ctx.strokeStyle = 'rgba(86, 212, 221, 0.55)';
                ctx.setLineDash([10, 8]);
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(hq.x, hq.y, SURVIVOR_RETURN_RANGE, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.font = 'bold 14px VT323, monospace';
                ctx.fillStyle = 'rgba(165, 243, 252, 0.8)';
                ctx.fillText('RETURN TO HQ RANGE', hq.x - 60, hq.y - SURVIVOR_RETURN_RANGE + 18);
            }
        }

        // 11. Particles & Floating Combat/Resource Text (Update 10.1: fireballs, sparks, debris, smoke in fx.js)
        const pcx0 = this.cam.x - 100, pcx1 = this.cam.x + viewW + 100, pcy0 = this.cam.y - 100, pcy1 = this.cam.y + viewH + 100;
        for (const pt of this.particles) {
            if (pt.x < pcx0 || pt.x > pcx1 || pt.y < pcy0 || pt.y > pcy1) continue;
            if (!pt.global && !this.isWorldPointVisible(pt.x, pt.y)) continue;
            this.renderParticle(ctx, pt);
        }
        ctx.globalAlpha = 1.0;
        // Graphics overhaul: rain splashes & crows, then night / storm darkness with lights (atmosphere.js)
        this.renderAtmosphereWorld(ctx, this.cam.x, this.cam.y, viewW, viewH);
        this.renderNightLighting(ctx, visibleEntities, cw, ch);   // Graphics overhaul: ONE grade layer = night + light holes, cloud shadows, dusk / storm grading, vignette
        this.renderSamMissiles(ctx);      // V14 (New Jersey Sector): guided SAM missiles (smoke trails are particles)
        this.renderRadiationMarks(ctx);   // V14 fix: ☢ markers on the player's units losing health to radiation
        this.renderSamOverlays(ctx);      // V14 (New Jersey Sector): lock brackets on threatened aircraft, radar ring of a selected site
        this.renderNjOverlay(ctx);        // V14 (New Jersey Sector): the discovered landmark's tag
        this.renderAtomicBlasts(ctx);   // V13: atomic flash, shock front & mushroom cloud (above everything on the ground)
        this.renderEventMarkers(ctx);   // Random events: the getaway truck's loot tag
        this.renderContractMarkers(ctx);   // Contracts: zones, tags, convoy / recon / target markers
        this.renderStoryMarkers(ctx);      // Story: the current main-mission objective

        // 12. Pings
        for (const ping of this.pings) {
            // BUGFIX (Update 2): long-lived pings (cruise missile target marker, life 2.3s) previously
            // produced a NEGATIVE radius here, which makes ctx.arc() throw an IndexSizeError, aborting
            // render() mid-frame and killing the requestAnimationFrame loop (freeze + black screen).
            // Expansion is now normalized against the ping's own lifetime; short pings are unchanged.
            const lifeFrac = ping.maxLife ? ping.life / ping.maxLife : ping.life;
            const pingRadius = Math.max(1, (1 - Math.min(1, lifeFrac)) * 28 + 6);
            ctx.strokeStyle = ping.color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(ping.x, ping.y, pingRadius, 0, Math.PI * 2);
            ctx.stroke();
        }

        // 12b. V11.2: formation preview (hold R to rotate it, click to confirm, Q to cancel)
        if (this.formPreview && !this.tacOpen) this.renderFormationPreview(ctx);

        // 13. Building Placement Ghost & Draggable Wall/Gate Preview
        if (this.buildPlacementType && this.isRailPiece(this.buildPlacementType)) {
            this.renderRailPlacement(ctx);   // V14
        } else if (this.buildPlacementType) {
            const def = BUILDING_DEFS[this.buildPlacementType];
            const half = (def.size * TILE_SIZE) / 2;
            this.renderBridgeBoundaries(ctx);   // V11.2: the construction limit of any bridge near the cursor

            if (this.isDragBuilding && this.dragBuildTiles.length > 0) {
                this.dragBuildTiles.forEach(t => {
                    const mw = this.buildPlacementType === 'turret' ? this.findMountableWallAt(t.x, t.y) : null;   // V11: rows of turrets can sit on walls
                    const valid = this.canPlaceBuildingAt(this.buildPlacementType, mw ? mw.x : t.x, mw ? mw.y : t.y, mw);
                    ctx.fillStyle = valid ? 'rgba(63, 185, 80, 0.35)' : 'rgba(248, 81, 73, 0.35)';
                    ctx.strokeStyle = valid ? '#3fb950' : '#f85149';
                    ctx.lineWidth = 2;
                    ctx.fillRect(t.x - half, t.y - half, def.size * TILE_SIZE, def.size * TILE_SIZE);
                    ctx.strokeRect(t.x - half, t.y - half, def.size * TILE_SIZE, def.size * TILE_SIZE);
                });
            } else {
                let gx = (this.buildPlacementType === 'wall' || this.buildPlacementType === 'gate')
                    ? Math.floor(this.mouseWorld.x / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2
                    : Math.round(this.mouseWorld.x / 16) * 16;
                let gy = (this.buildPlacementType === 'wall' || this.buildPlacementType === 'gate')
                    ? Math.floor(this.mouseWorld.y / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2
                    : Math.round(this.mouseWorld.y / 16) * 16;

                if (def.requiresDepot) {
                    const nearDep = this.findNearestFreeDepot(this.mouseWorld.x, this.mouseWorld.y, 56);
                    if (nearDep) {
                        gx = nearDep.x;
                        gy = nearDep.y;
                    }
                }
                // Update 10: a turret snaps onto a finished wall section under the cursor
                let mountWall = null;
                if (this.buildPlacementType === 'turret') {
                    mountWall = this.findMountableWallAt(this.mouseWorld.x, this.mouseWorld.y);
                    if (mountWall) { gx = mountWall.x; gy = mountWall.y; }
                }

                const valid = this.canPlaceBuildingAt(this.buildPlacementType, gx, gy, mountWall);
                if (mountWall && valid) {
                    ctx.font = 'bold 12px VT323, monospace';
                    ctx.fillStyle = '#d4bc90';
                    ctx.fillText('WALL-MOUNTED', gx - 28, gy - 22);
                }
                ctx.fillStyle = valid ? 'rgba(63, 185, 80, 0.32)' : 'rgba(248, 81, 73, 0.32)';
                ctx.strokeStyle = valid ? '#3fb950' : '#f85149';
                ctx.lineWidth = 2;
                ctx.fillRect(gx - half, gy - half, def.size * TILE_SIZE, def.size * TILE_SIZE);
                ctx.strokeRect(gx - half, gy - half, def.size * TILE_SIZE, def.size * TILE_SIZE);
                // V13 (resource storage): how this structure would be paid for at this spot
                const rs = this.placementResStatus(this.buildPlacementType, gx, gy);
                if (rs) this.drawPlacementResLabel(ctx, rs, gx, gy + half + 14);
            }
            if (this.isDragBuilding && this.dragBuildTiles.length > 0) {
                const t0 = this.dragBuildTiles[this.dragBuildTiles.length - 1];
                const rs = this.placementResStatus(this.buildPlacementType, t0.x, t0.y);
                if (rs) this.drawPlacementResLabel(ctx, rs, t0.x, t0.y + half + 14);
            }
        }

        // 14. Targeting Reticle (Cruise Missile / Artillery / Update 10: strict target & delivery zone)
        if (this.targetingMode && this.targetingMode !== 'zone' && this.targetingMode !== 'airstrike' && this.targetingMode !== 'obliterate' && this.targetingMode !== 'bomb_loc' && this.targetingMode !== 'bomb_carpet' && !ARMS_OWN_PREVIEW.has(this.targetingMode) && !(this.targetingMode === 'protect' && this._protPick)) {   // V13: Obliteration / Bomber targeting draw their own previews (+ the rocket truck / mortar / strike jet modes)
            const rad = this.targetingMode === 'missile' ? 155 : ((this.targetingMode === 'treat' || this.targetingMode === 'repair' || this.targetingMode === 'strict' || this.targetingMode === 'protect' || this.targetingMode === 'installitem' || this.targetingMode === 'supplyrun') ? 18 : (this.targetingMode === 'deployitem' ? 12 : 64));
            ctx.strokeStyle = this.targetingMode === 'missile' ? '#f85149' : (this.targetingMode === 'treat' ? '#7ee787' : (this.targetingMode === 'repair' || this.targetingMode === 'installitem' ? '#58a6ff' : (this.targetingMode === 'strict' ? '#ff7b72' : (this.targetingMode === 'deployitem' ? '#d2a8ff' : (this.targetingMode === 'supplyrun' ? '#f2cc60' : (this.targetingMode === 'protect' ? '#79c0ff' : '#ffa657'))))));
            ctx.lineWidth = 2;
            const art = (this.targetingMode === 'artillery_loop' || this.targetingMode === 'artillery_once') ? this.artilleryReticle(this.mouseWorld.x, this.mouseWorld.y) : null;
            ctx.beginPath();
            ctx.arc(this.mouseWorld.x, this.mouseWorld.y, art ? art.blast : rad, 0, Math.PI * 2);
            ctx.stroke();
            if (art && art.scatter > 1) {   // where a shell may actually land and still reach: blast + scatter at this distance
                ctx.save(); ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.setLineDash([5, 5]);
                ctx.beginPath(); ctx.arc(this.mouseWorld.x, this.mouseWorld.y, art.blast + art.scatter, 0, Math.PI * 2); ctx.stroke();
                ctx.restore();
            }
        }

        // 15. Fog of War Layer (V11.2: skipped while the Fog of War cheat reveals the map)
        // Optimization pass: one rect per horizontal run of equal fog state (same pixels — the rects never overlapped —
        // at a fraction of the calls; tile-by-tile it was ~14% of the frame)
        for (let r = reveal ? endRow + 1 : startRow; r <= endRow; r++) {
            const fRow = this.fog[r];
            let c = startCol;
            while (c <= endCol) {
                const state = fRow[c];
                let e = c + 1;
                while (e <= endCol && fRow[e] === state) e++;
                if (state === 0 || state === 1) {
                    ctx.fillStyle = state === 0 ? '#070a0e' : 'rgba(7, 10, 14, 0.56)';
                    ctx.fillRect(c * TILE_SIZE, r * TILE_SIZE, (e - c) * TILE_SIZE, TILE_SIZE);
                }
                c = e;
            }
        }

        // 15b. Survivor Intel Overlay (estimated signal zones, drawn above fog)
        if (this.showIntel && this.survivorIntel.length > 0) {
            const pulse = 0.5 + Math.sin(performance.now() * 0.004) * 0.25;
            ctx.save();
            for (const sig of this.survivorIntel) {
                const cx = sig.status === 'confirmed' ? sig.trueX : sig.x;
                const cy = sig.status === 'confirmed' ? sig.trueY : sig.y;
                const rad = sig.status === 'confirmed' ? 34 : sig.radius;
                if (cx + rad < this.cam.x || cx - rad > this.cam.x + viewW || cy + rad < this.cam.y || cy - rad > this.cam.y + viewH) continue;

                if (sig.status === 'unknown') {
                    ctx.strokeStyle = `rgba(86, 212, 221, ${0.35 + pulse * 0.35})`;
                    ctx.fillStyle = 'rgba(86, 212, 221, 0.05)';
                    ctx.lineWidth = 2;
                    ctx.setLineDash([9, 7]);
                    ctx.beginPath();
                    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.font = 'bold 15px VT323, monospace';
                    ctx.fillStyle = 'rgba(165, 243, 252, 0.85)';
                    ctx.fillText(`? ${sig.label} — ${sig.flavor} (EST.)`, cx - 90, cy - 4);
                    ctx.font = '13px VT323, monospace';
                    ctx.fillStyle = 'rgba(165, 243, 252, 0.6)';
                    ctx.fillText('POSSIBLE SURVIVORS SOMEWHERE IN ZONE', cx - 86, cy + 12);
                } else if (sig.status === 'confirmed') {
                    ctx.strokeStyle = '#56d4dd';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(cx, cy, rad + pulse * 6, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.font = 'bold 14px VT323, monospace';
                    ctx.fillStyle = '#a5f3fc';
                    ctx.fillText(`${sig.label}: SURVIVORS CONFIRMED`, cx - 70, cy - rad - 10);
                } else if (sig.status === 'false') {
                    ctx.globalAlpha = Math.max(0, Math.min(1, sig.fade / 4));
                    ctx.strokeStyle = 'rgba(139, 148, 158, 0.7)';
                    ctx.lineWidth = 2;
                    ctx.setLineDash([4, 8]);
                    ctx.beginPath();
                    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.font = 'bold 15px VT323, monospace';
                    ctx.fillStyle = '#8b949e';
                    ctx.fillText(`${sig.label}: SIGNAL LOST — FALSE LEAD`, cx - 90, cy);
                    ctx.globalAlpha = 1.0;
                }
            }
            ctx.restore();
        }

        ctx.restore();
        this.renderWeatherScreen(ctx, cw, ch);      // Graphics overhaul: rain / snow / ash, lightning
        this.renderEventAtmosphere(ctx, cw, ch);   // Random events: fog / Bloodmoon (screen space, render only)

        // 16. Screen-Space Selection Drag Box
        if (this.isDragging) {
            const bx = Math.min(this.dragStart.x, this.dragEnd.x);
            const by = Math.min(this.dragStart.y, this.dragEnd.y);
            const bw = Math.abs(this.dragEnd.x - this.dragStart.x);
            const bh = Math.abs(this.dragEnd.y - this.dragStart.y);
            ctx.strokeStyle = '#3fb950';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(bx, by, bw, bh);
            ctx.fillStyle = 'rgba(63, 185, 80, 0.14)';
            ctx.fillRect(bx, by, bw, bh);
        }
    },

    // One terrain tile (ground art, edge transitions, shoreline, lane paint) — the old per-tile body of render().
    // Everything here is static (terrain never changes after generation), so it can be painted into a chunk cache.
    drawTerrainTile(ctx, c, r) {
        const tile = this.terrain[r][c];
        const px = c * TILE_SIZE;
        const py = r * TILE_SIZE;
        // V11.1: the designed island carries per-tile render metadata (lane markings, deck direction)
        const meta = this.layout.meta ? this.layout.meta[r * MAP_COLS + c] : -1;
        // V13: 9 variants per ground type (brightness tone from smooth noise × detail layout from a hash) so the
        // city never shows one repeated tile; mainland / checkpoint keep their own art
        const vkey = tile === 'bridge' ? (meta === NYC_META.deckV ? 'bridge_v' : 'bridge_h') : tile;
        const vset = SpriteBank.tileVariants && SpriteBank.tileVariants[vkey];
        const spr = vset ? vset[v13TileVariant(c, r, vset.length)]
                  : (tile === 'bridge' ? (meta === NYC_META.deckV ? SpriteBank.tile_bridge_v : SpriteBank.tile_bridge_h)
                  : (tile === 'mainland' ? SpriteBank.tile_mainland[(c * 7 + r * 13) % SpriteBank.tile_mainland.length] : SpriteBank['tile_' + tile]));
        if (spr) ctx.drawImage(spr, px, py);
        // V13: terrain transitions — grass spilling over paving, kerbs & gutters along the roads
        if (SpriteBank.tileEdges && (tile === 'road' || tile === 'sidewalk' || tile === 'plaza' || tile === 'quay')) {
            const tRow = this.terrain[r], up = this.terrain[r - 1], dn = this.terrain[r + 1];
            const nN = up ? up[c] : undefined, nS = dn ? dn[c] : undefined, nW = tRow[c - 1], nE = tRow[c + 1];
            const E = SpriteBank.tileEdges, hv = (c * 3 + r * 5) & 1;
            if (nN === 'park') ctx.drawImage(E.grass.n[hv], px, py);
            if (nS === 'park') ctx.drawImage(E.grass.s[hv], px, py);
            if (nW === 'park') ctx.drawImage(E.grass.w[hv], px, py);
            if (nE === 'park') ctx.drawImage(E.grass.e[hv], px, py);
            if (tile === 'sidewalk' || tile === 'plaza') {
                if (nN === 'road') ctx.drawImage(E.curb.n[0], px, py);
                if (nS === 'road') ctx.drawImage(E.curb.s[0], px, py);
                if (nW === 'road') ctx.drawImage(E.curb.w[0], px, py);
                if (nE === 'road') ctx.drawImage(E.curb.e[0], px, py);
            } else if (tile === 'road') {
                const kerb = (v) => v === 'sidewalk' || v === 'plaza';
                if (kerb(nN)) ctx.drawImage(E.gutter.n[hv], px, py);
                if (kerb(nS)) ctx.drawImage(E.gutter.s[hv], px, py);
                if (kerb(nW)) ctx.drawImage(E.gutter.w[hv], px, py);
                if (kerb(nE)) ctx.drawImage(E.gutter.e[hv], px, py);
            }
        }

        if (tile === 'water' || tile === 'quay') {
            // V11.1: shoreline — a pale lapping edge on the water side of the island and far shores, a dark
            // seawall cap on the quay side (V13: the lapping edge is irregular pixel foam)
            const tRow = this.terrain[r], up = this.terrain[r - 1], dn = this.terrain[r + 1];
            const isW = (v) => v === 'water';
            if (tile === 'water') {
                const E = SpriteBank.tileEdges, hv = (c * 5 + r * 3) & 1;
                if (E) {
                    if (up && !isW(up[c]) && up[c] !== undefined) ctx.drawImage(E.foam.n[hv], px, py);
                    if (dn && !isW(dn[c]) && dn[c] !== undefined) ctx.drawImage(E.foam.s[hv], px, py);
                    if (!isW(tRow[c - 1]) && tRow[c - 1] !== undefined) ctx.drawImage(E.foam.w[hv], px, py);
                    if (!isW(tRow[c + 1]) && tRow[c + 1] !== undefined) ctx.drawImage(E.foam.e[hv], px, py);
                }
            } else {
                ctx.fillStyle = '#20262d';
                if (up && isW(up[c])) ctx.fillRect(px, py, TILE_SIZE, 3);
                if (dn && isW(dn[c])) ctx.fillRect(px, py + TILE_SIZE - 3, TILE_SIZE, 3);
                if (isW(tRow[c - 1])) ctx.fillRect(px, py, 3, TILE_SIZE);
                if (isW(tRow[c + 1])) ctx.fillRect(px + TILE_SIZE - 3, py, 3, TILE_SIZE);
            }
        } else if (tile === 'road' && meta >= 0) {
            if (meta === NYC_META.avC && r % 2 === 0) {
                ctx.fillStyle = this.laneMarkColor(c, r, 0.45);
                ctx.fillRect(px + 14, py + 4, 2, 10); ctx.fillRect(px + 17, py + 4, 2, 10);
            } else if (meta === NYC_META.stC && c % 2 === 0) {
                ctx.fillStyle = this.laneMarkColor(c, r, 0.45);
                ctx.fillRect(px + 4, py + 14, 10, 2); ctx.fillRect(px + 4, py + 17, 10, 2);
            } else if (meta === NYC_META.avE && r % 2 === 0) {
                ctx.fillStyle = this.laneMarkColor(c, r, 0.4);
                ctx.fillRect(px + 30, py + 4, 2, 10);
            } else if (meta === NYC_META.stE && c % 2 === 0) {
                ctx.fillStyle = this.laneMarkColor(c, r, 0.4);
                ctx.fillRect(px + 4, py + 30, 10, 2);
            } else if (meta === NYC_META.cross) {
                // crosswalk bars at the intersection's edges
                ctx.fillStyle = 'rgba(230, 237, 243, 0.16)';
                const up = this.terrain[r - 1], dn = this.terrain[r + 1], tRow = this.terrain[r];
                if (up && up[c] !== 'road') ctx.fillRect(px + 3, py + 1, 26, 3);
                if (dn && dn[c] !== 'road') ctx.fillRect(px + 3, py + TILE_SIZE - 4, 26, 3);
                if (tRow[c - 1] !== 'road') ctx.fillRect(px + 1, py + 3, 3, 26);
                if (tRow[c + 1] !== 'road') ctx.fillRect(px + TILE_SIZE - 4, py + 3, 3, 26);
            } else if (meta === NYC_META.ring && (c + r) % 2 === 0) {
                // ring highway: faint lane edge studs
                ctx.fillStyle = 'rgba(230, 237, 243, 0.08)';
                ctx.fillRect(px + 15, py + 15, 2, 2);
            }
        } else if (tile === 'road') {
            // Avenue centerlines & intersection crosswalk stripes
            const isAvCenter = this.layout.avenueCenters.includes(c);
            const isStCenter = this.layout.streetCenters.includes(r);
            if (isAvCenter && !isStCenter && r % 2 === 0) {
                ctx.fillStyle = this.laneMarkColor(c, r, 0.45);
                ctx.fillRect(px + 14, py + 4, 2, 10);
                ctx.fillRect(px + 17, py + 4, 2, 10);
            } else if (isStCenter && !isAvCenter && c % 2 === 0) {
                ctx.fillStyle = this.laneMarkColor(c, r, 0.45);
                ctx.fillRect(px + 4, py + 14, 10, 2);
                ctx.fillRect(px + 4, py + 17, 10, 2);
            } else if (isAvCenter && isStCenter) {
                // White crosswalk bars
                ctx.fillStyle = 'rgba(230, 237, 243, 0.22)';
                ctx.fillRect(px + 4, py + 2, 4, 28);
                ctx.fillRect(px + 24, py + 2, 4, 28);
            }
        }
    },

    // Perf: terrain layer. Static ground art is cached per TERRAIN_CHUNK.tiles² chunk once every tile of the chunk is
    // drawn (all explored, or the Fog of War cheat on) — the same tiles, painted in the same order, so the picture is
    // unchanged. Chunks touching unexplored ground (optimization pass) cache only their explored tiles and are redrawn when that count changes; while a rebuild waits for the per-frame budget they use the original per-tile path (the fog edge looks exactly as before).
    renderTerrain(ctx, startCol, endCol, startRow, endRow, reveal) {
        const N = TERRAIN_CHUNK.tiles, S = N * TILE_SIZE;
        let tc = this._terrainChunks;
        if (!tc || tc.terrain !== this.terrain || tc.fog !== this.fog || tc.layout !== this.layout || tc.cols !== MAP_COLS || tc.rows !== MAP_ROWS) {
            tc = this._terrainChunks = { terrain: this.terrain, fog: this.fog, layout: this.layout, cols: MAP_COLS, rows: MAP_ROWS, map: new Map(), built: 0 };
        }
        const frame = this._rFrame || 0;
        let builds = 0;
        const k0 = Math.floor(startCol / N), k1 = Math.floor(endCol / N), q0 = Math.floor(startRow / N), q1 = Math.floor(endRow / N);
        for (let q = q0; q <= q1; q++) {
            for (let k = k0; k <= k1; k++) {
                const key = q * 65536 + k;
                let ch = tc.map.get(key);
                if (!ch) { ch = { k, q, cv: null, full: false, used: 0, part: -1 }; tc.map.set(key, ch); }
                ch.used = frame;
                // Optimization pass: a chunk at the fog frontier is cached too — its canvas holds only the explored tiles
                // (exactly what the per-tile path draws) and is redrawn when that count changes (fog never goes back to 0)
                let explored = -1;
                if (!reveal && !ch.full) {
                    explored = this.terrainChunkExploredCount(k, q);
                    if (explored === -2) { ch.full = true; explored = -1; }
                    else if (ch.cv && ch.part !== explored) { this.dropTerrainChunk(tc, ch); }
                } else if (reveal && ch.cv && ch.part >= 0) {
                    // Fix: a frontier chunk cached before the Fog of War cheat was switched on holds only the tiles explored
                    // back then — with the cheat on every tile must be drawn, so rebuild it complete (it showed as a black block)
                    this.dropTerrainChunk(tc, ch);
                }
                if (!ch.cv && builds < TERRAIN_CHUNK.buildsPerFrame && (reveal || ch.full || explored > 0)) {
                    this.buildTerrainChunk(tc, ch, explored > 0 && !reveal ? explored : -1);
                    builds++;
                }
                if (ch.cv) { ctx.drawImage(ch.cv, k * S, q * S); continue; }
                const c0 = Math.max(startCol, k * N), c1 = Math.min(endCol, k * N + N - 1);
                const r0 = Math.max(startRow, q * N), r1 = Math.min(endRow, q * N + N - 1);
                for (let r = r0; r <= r1; r++) {
                    const fRow = this.fog[r];
                    if (!fRow) continue;
                    for (let c = c0; c <= c1; c++) {
                        if (!fRow[c] && !(reveal && fRow[c] !== undefined)) continue;
                        this.drawTerrainTile(ctx, c, r);
                    }
                }
            }
        }
        const cap = Math.max(TERRAIN_CHUNK.minCache, (k1 - k0 + 1) * (q1 - q0 + 1) + TERRAIN_CHUNK.spare);
        if (tc.built > cap) this.trimTerrainChunks(tc, cap, frame);
    },

    // every in-map tile of the chunk explored (fog only ever goes 0 → 2 → 1 during play, so this stays true;
    // a new game / load replaces the fog array, which resets the cache)
    terrainChunkExplored(k, q) {
        const N = TERRAIN_CHUNK.tiles;
        for (let r = q * N; r < Math.min(MAP_ROWS, q * N + N); r++) {
            const fRow = this.fog[r];
            if (!fRow) return false;
            for (let c = k * N; c < Math.min(MAP_COLS, k * N + N); c++) if (!fRow[c]) return false;
        }
        return true;
    },

    // Optimization pass: explored tiles of a chunk (-2 = all of them, i.e. the chunk is complete for good)
    terrainChunkExploredCount(k, q) {
        const N = TERRAIN_CHUNK.tiles;
        let n = 0, all = true;
        for (let r = q * N; r < Math.min(MAP_ROWS, q * N + N); r++) {
            const fRow = this.fog[r];
            if (!fRow) { all = false; continue; }
            for (let c = k * N; c < Math.min(MAP_COLS, k * N + N); c++) { if (fRow[c]) n++; else all = false; }
        }
        return all ? -2 : n;
    },
    dropTerrainChunk(tc, ch) { if (ch.cv) { tc.spareCv = ch.cv; ch.cv = null; tc.built--; } },

    // `part` ≥ 0: a frontier chunk — only the explored tiles are drawn (the per-tile path's rule), `part` = their count
    buildTerrainChunk(tc, ch, part = -1) {
        const N = TERRAIN_CHUNK.tiles, T = TILE_SIZE;
        const cols = Math.max(0, Math.min(N, MAP_COLS - ch.k * N)), rows = Math.max(0, Math.min(N, MAP_ROWS - ch.q * N));
        if (!cols || !rows) return;
        let cv = tc.spareCv;   // reuse the canvas of a dropped frontier chunk of the same size
        if (cv && cv.width === cols * T && cv.height === rows * T) { tc.spareCv = null; cv.getContext('2d').setTransform(1, 0, 0, 1, 0, 0); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); }
        else { cv = document.createElement('canvas'); cv.width = cols * T; cv.height = rows * T; }
        const cctx = cv.getContext('2d');
        cctx.imageSmoothingEnabled = false;
        cctx.setTransform(1, 0, 0, 1, -ch.k * N * T, -ch.q * N * T);
        for (let r = ch.q * N; r < ch.q * N + rows; r++) {
            if (!this.terrain[r]) continue;
            const fRow = part >= 0 ? this.fog[r] : null;
            if (part >= 0 && !fRow) continue;
            for (let c = ch.k * N; c < ch.k * N + cols; c++) {
                if (fRow && !fRow[c]) continue;
                this.drawTerrainTile(cctx, c, r);
            }
        }
        ch.cv = cv;
        ch.part = part;
        tc.built++;
    },

    // drop the least recently drawn chunk canvases (never one drawn this frame)
    trimTerrainChunks(tc, cap, frame) {
        const old = [];
        for (const ch of tc.map.values()) if (ch.cv && ch.used < frame) old.push(ch);
        old.sort((a, b) => a.used - b.used);
        for (let i = 0; i < old.length && tc.built > cap; i++) { old[i].cv = null; tc.built--; }
    },

    // V13: worn lane paint — each marked tile keeps its own fade (some dashes nearly gone), from a fixed hash
    laneMarkColor(c, r, a) {
        const cache = this._laneCols || (this._laneCols = {});
        const k = (v13Hash(c, r, 41) & 7);
        const key = a + ':' + k;
        return cache[key] || (cache[key] = `rgba(210, 153, 34, ${(a * (k === 0 ? 0.35 : 0.68 + k * 0.05)).toFixed(3)})`);
    },

    // Update 10: Food Delivery operating zone (shown while the runner is selected or while it is being drawn)
    renderDeliveryZone(ctx, z, editing, repair = false) {
        const x1 = Math.min(z.x1, z.x2), y1 = Math.min(z.y1, z.y2), x2 = Math.max(z.x1, z.x2), y2 = Math.max(z.y1, z.y2);
        if (z.rects) { this.renderShapedZone(ctx, z, repair); return; }   // owner request (V15): several connected rectangles
        ctx.save();
        if (repair) {   // Update 10.1 fix: mechanic repair zone (blue)
            ctx.strokeStyle = 'rgba(88, 166, 255, 0.6)'; ctx.fillStyle = 'rgba(88, 166, 255, 0.06)';
            ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
            ctx.fillRect(x1, y1, x2 - x1, y2 - y1); ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
            ctx.setLineDash([]);
            ctx.font = 'bold 13px VT323, monospace'; ctx.fillStyle = 'rgba(165, 214, 255, 0.9)';
            ctx.fillText(repair === 'droid' ? '🤖 PATROL AREA' : '🔧 REPAIR ZONE', x1 + 6, y1 + 14);
            ctx.restore();
            return;
        }
        ctx.strokeStyle = editing ? 'rgba(242, 204, 96, 0.9)' : 'rgba(242, 204, 96, 0.55)';
        ctx.fillStyle = 'rgba(242, 204, 96, 0.06)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
        ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
        ctx.setLineDash([]);
        ctx.font = 'bold 13px VT323, monospace';
        ctx.fillStyle = 'rgba(255, 209, 102, 0.9)';
        ctx.fillText(editing ? `${{ droidstation: '🤖 PATROL AREA', mechanic: '🔧 REPAIR ZONE' }[(this.zoneWorkers()[0] || {}).type] || '🍖 DELIVERY ZONE'} (RELEASE TO SET)` : '🍖 DELIVERY ZONE', x1 + 6, y1 + 14);
        ctx.restore();
    }
});
