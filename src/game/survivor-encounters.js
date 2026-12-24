'use strict';
// V14 (world update): SURVIVOR SYSTEM OVERHAUL.
//   * Civilian shelters generated from now on hold 5-10 survivors (old saves keep theirs); a breached shelter lets its
//     people out onto separate, valid, non-overlapping spots (`shelterSpawnSpots`).
//   * Armed outposts are FORTIFIED COMPOUNDS: a ring of sandbag / scrap-panel walls (category 'fort', type 'fwall',
//     `solidWall` — solid for every mover through the ordinary wall index, survivors' own rounds pass over them, hostile
//     rounds stop on them), two entrances, raised firing platforms. The defenders read the threat as a group (one think
//     per compound every SURV_V14.thinkT s) and man the platforms / the wall side facing it; calm compounds rotate guards.
//     Survivor ammunition stays unlimited, as before. Contact rules unchanged (they join when your forces arrive).
//   * STRANDED ROOFTOP SURVIVORS (`this.roofCamps`): a tarp shelter, supplies and an SOS on an intact roof; they are
//     reached through the building's stairwell (rooftops.js) — a player unit on that roof makes contact, the survivors
//     join and are led down the same way. No automatic helicopter, no teleport; if the roof collapses they fall.
//   * ROAMING GROUPS (`this.roamGroups`): civilians (2-6) who wander, flee the infected they actually notice and join
//     the first player unit that reaches them; militia patrols (3-7) that fight small groups, fall back from hordes and
//     keep away from player bases. Group-level AI (one think per group), followers keep a loose formation on the leader.
//     Capped, spawned periodically in unexplored ground, discovered through the fog like everything else.

const SURV_V14 = {
    shelterMin: 5, shelterMax: 10,
    wallHp: 1800,
    compoundR: 3,             // Chebyshev radius of the compound perimeter (tiles)
    threatR: 380,             // a compound notices threats inside this radius
    thinkT: 0.5,
    roof: { std: 4, min: 2, max: 4, contactR: 120, minHq: 1300, spacing: 900, flareEvery: 7 },
    roam: {
        civCap: 3, milCap: 2,
        firstAt: 900, spawnEvery: 160,   // Contracts: roaming groups only after 15 min (was 90 s) — no survivors at the start
        civMin: 2, civMax: 6, milMin: 3, milMax: 7,
        civSight: 290, campGap: 900, milSight: 320,        // limited perception (px)
        hordeLimit: 6,                       // militia fall back from this many infected
        baseAvoid: 640,                      // never closer than this to a player structure
        contactR: 150, wander: 900, thinkT: 0.5, minHq: 1500
    }
};

defineGameMethods({
    // ------------------------------------------------------------------ shelters ---------------------------------
    rollShelterOccupants(base, rnd = Math.random) {
        const S = SURV_V14;
        const n = S.shelterMin + Math.floor(rnd() * (S.shelterMax - S.shelterMin + 1));
        const out = [];
        for (const t of base || []) if (t !== 'civilian' && out.length < 3) out.push(t);   // the layout's specialists stay
        while (out.length < n) { const r = rnd(); out.push(r < 0.12 ? 'medic' : (r < 0.22 ? 'mechanic' : 'civilian')); }
        return out;
    },
    // separate, walkable, non-overlapping exit spots around a breached shelter (fanned toward the rescuer)
    shelterSpawnSpots(sh, n, baseAng) {
        const T = TILE_SIZE, out = [];
        const ok = (x, y) => this.isTileOpen(Math.floor(x / T), Math.floor(y / T)) && this.navOpenAt(x, y) &&
            out.every(p => Math.hypot(p.x - x, p.y - y) >= 14) && this.isSpotClearOfEntities(x, y, 4);
        for (let ring = 0; ring < 6 && out.length < n; ring++) {
            const rad = 22 + ring * 14, cnt = Math.max(6, Math.round(2 * Math.PI * rad / 15));
            for (let k = 0; k < cnt && out.length < n; k++) {
                const a = baseAng + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (2 * Math.PI / cnt);
                const x = sh.x + Math.cos(a) * rad, y = sh.y + Math.sin(a) * rad;
                if (ok(x, y)) out.push({ x, y, a });
            }
        }
        while (out.length < n) { const k = out.length; out.push({ x: sh.x + (k % 3 - 1) * 6, y: sh.y + (Math.floor(k / 3) % 3 - 1) * 6, a: baseAng }); }
        return out;
    },

    // ------------------------------------------------------------------ fortified compounds ----------------------
    buildSurvivorCompound(op, sp) {
        const T = TILE_SIZE, R = SURV_V14.compoundR;
        op.compound = true;
        op.radius = (R + 1) * T;
        op.platforms = [];
        op.spots = [];
        const bridgeAt = (c, r) => this.terrain[r] && this.terrain[r][c] === 'bridge';
        // two entrances: the first two open side-midpoints (N, S, then W, E)
        const doors = [];
        for (const [dc, dr] of [[0, -R], [0, R], [-R, 0], [R, 0]]) {
            if (doors.length < 2 && this.isTileOpen(sp.c + dc, sp.r + dr)) doors.push(dc + ',' + dr);
        }
        for (let dr = -R; dr <= R; dr++) {
            for (let dc = -R; dc <= R; dc++) {
                if (Math.max(Math.abs(dc), Math.abs(dr)) !== R) continue;
                if (doors.includes(dc + ',' + dr)) continue;
                const c = sp.c + dc, r = sp.r + dr;
                if (!this.isTileOpen(c, r) || bridgeAt(c, r)) continue;
                const bx = c * T + T / 2, by = r * T + T / 2;
                if (!this.isSpotClearOfEntities(bx, by, 12)) continue;
                const kind = ((c * 7 + r * 3) % 5) < 2 ? 'scrap' : 'sandbag';
                this.entities.push({
                    id: this.nextEntityId++, category: 'fort', faction: 'survivor', type: 'fwall', kind,
                    name: kind === 'scrap' ? 'Scrap-Panel Wall' : 'Sandbag Wall',
                    x: bx, y: by, radius: 14, hp: SURV_V14.wallHp, maxHp: SURV_V14.wallHp, outpostId: op.id, solidWall: true
                });
            }
        }
        // raised firing platforms on two inner corners, firing spots along the inner ring
        for (const [dc, dr] of [[R - 1, -(R - 1)], [-(R - 1), R - 1], [-(R - 1), -(R - 1)], [R - 1, R - 1]]) {
            if (op.platforms.length >= 2) break;
            const c = sp.c + dc, r = sp.r + dr;
            if (this.isTileOpen(c, r)) op.platforms.push({ x: c * T + 16, y: r * T + 16 });
        }
        for (let dr = -(R - 1); dr <= R - 1; dr++) {
            for (let dc = -(R - 1); dc <= R - 1; dc++) {
                if (Math.max(Math.abs(dc), Math.abs(dr)) !== R - 1) continue;
                const c = sp.c + dc, r = sp.r + dr;
                if (!this.isTileOpen(c, r)) continue;
                const x = c * T + 16, y = r * T + 16;
                op.spots.push({ x, y, plat: op.platforms.some(p => p.x === x && p.y === y) });
            }
        }
        this.rebuildWallIndex();
    },
    outpostById(id) {
        const m = this._opIdx;
        if (m && m.n === this.outposts.length && m.map.has(id)) return m.map.get(id);
        this._opIdx = { n: this.outposts.length, map: new Map(this.outposts.map(o => [o.id, o])) };
        return this._opIdx.map.get(id) || null;
    },
    // one group decision per compound: who mans which firing position
    compoundThink(op) {
        if (this.elapsedTime < (op._thinkAt || 0)) return;
        op._thinkAt = this.elapsedTime + SURV_V14.thinkT;
        let threat = null, td = Infinity;
        this.forEachInRadius(op.x, op.y, SURV_V14.threatR, (e) => {
            if (!(e.hp > 0) || e.isAir) return;
            if (e.category !== 'zombie' && e.category !== 'merc') return;
            const d = Math.hypot(e.x - op.x, e.y - op.y);
            if (d < td) { td = d; threat = e; }
        });
        const members = [];
        this.forEachInRadius(op.x, op.y, op.radius + 80, (e) => { if (e.category === 'survivor' && e.outpostId === op.id) members.push(e); });
        const armed = members.filter(m => m.armed), civ = members.filter(m => !m.armed);
        const spots = op.spots && op.spots.length ? op.spots : [{ x: op.x, y: op.y }];
        const assign = {};
        if (threat) {
            op.alertUntil = this.elapsedTime + 6;
            op.threatX = threat.x; op.threatY = threat.y;
        }
        if (this.elapsedTime < (op.alertUntil || 0)) {
            const tx = op.threatX, ty = op.threatY;
            const ranked = spots.slice().sort((a, b) => (Math.hypot(a.x - tx, a.y - ty) - (a.plat ? 50 : 0)) - (Math.hypot(b.x - tx, b.y - ty) - (b.plat ? 50 : 0)));
            armed.forEach((m, k) => { assign[m.id] = ranked[k % ranked.length]; });
            // non-combatants shelter on the side away from the threat
            const a = Math.atan2(op.y - ty, op.x - tx);
            civ.forEach((m, k) => {
                const x = op.x + Math.cos(a) * 18 + (k - (civ.length - 1) / 2) * 9, y = op.y + Math.sin(a) * 18;
                assign[m.id] = this.isTileOpen(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE)) ? { x, y } : { x: m.postX, y: m.postY };
            });
            op._calm = null;
        } else {
            // calm: guards walk their rounds (one new post each every 6-11 s), civilians keep their places
            if (!op._calm || this.elapsedTime > (op._calmAt || 0)) {
                op._calmAt = this.elapsedTime + 6 + Math.random() * 5;
                op._calm = {};
                armed.forEach(m => { op._calm[m.id] = Math.random() < 0.6 ? spots[Math.floor(Math.random() * spots.length)] : { x: m.postX, y: m.postY }; });
            }
            Object.assign(assign, op._calm);
        }
        op._assign = assign;
    },
    updateCompoundDefender(s, dt) {
        const op = this.outpostById(s.outpostId);
        if (!op || !op.compound) return false;
        this.compoundThink(op);
        this.runSurvivorAbilities(s, dt);
        if (s.hp < s.maxHp) s.hp = Math.min(s.maxHp, s.hp + 1.2 * dt);
        const p = (op._assign && op._assign[s.id]) || { x: s.postX, y: s.postY };
        const d = Math.hypot(p.x - s.x, p.y - s.y);
        if (d > 6) this.moveEntityToward(s, p.x, p.y, (op.alertUntil || 0) > this.elapsedTime ? dt : dt * 0.6);
        s.elevated = !!(p.plat && d < 9);   // on a platform: fires over the parapet
        return true;
    },
    // compound walls and other non-player solid walls: same-faction neighbour mask (drawn like a player wall run)
    foreignWallMask(w) {
        if (w._maskV === this.wallVersion && w._mask !== undefined) return w._mask;
        const vis = this.wallVisF;
        const c = Math.floor(w.x / TILE_SIZE), r = Math.floor(w.y / TILE_SIZE);
        let m = 0;
        if (vis) {
            const same = (k) => { const o = vis.get(k); return !!o && o.faction === w.faction; };
            if (same((r - 1) * MAP_COLS + c)) m |= 1;
            if (same(r * MAP_COLS + c + 1)) m |= 2;
            if (same((r + 1) * MAP_COLS + c)) m |= 4;
            if (same(r * MAP_COLS + c - 1)) m |= 8;
        }
        w._mask = m; w._maskV = this.wallVersion;
        return m;
    },
    // do rounds of `faction` stop on wall `w`? Player walls stop everything (as before); other walls let their own
    // side and its allies shoot over them
    wallStopsShot(w, faction) {
        if (!w) return false;
        if (w.faction === 'player' || !faction) return true;
        return this.areHostile(faction, w.faction);
    },
    renderCompoundPlatforms(ctx) {
        for (const op of this.outposts) {
            if (!op.platforms || !op.platforms.length) continue;
            for (const p of op.platforms) {
                const c = Math.floor(p.x / TILE_SIZE), r = Math.floor(p.y / TILE_SIZE);
                if (!this.fogRevealed() && !(this.fog[r] && this.fog[r][c] > 0)) continue;
                if (!this.isWorldPointNear(p.x, p.y)) continue;
                ctx.drawImage(SpriteBank.fort_platform, p.x - 16, p.y - 16);
            }
        }
    },
    isWorldPointNear(x, y, pad = 80) {
        const z = this.cam.zoom || 1;
        return x > this.cam.x - pad && y > this.cam.y - pad && x < this.cam.x + this.canvas.width / z + pad && y < this.cam.y + this.canvas.height / z + pad;
    },

    // ------------------------------------------------------------------ rooftop survivors ---------------------------
    roofCampSiteOk(b) {
        if (!b || b.nj || b.w * b.h < 4 || !this.roofHasIntact(b)) return false;   // V14 (New Jersey Sector): New York only
        if (b.cells && b.cells.some(v => v <= 0)) return false;
        if (!this.roofAccessList(b).length) return false;
        const key = this.structKey(b);
        if (this.roofCamps.some(c => c.key === key)) return false;
        return true;
    },
    createRoofCamp(b, rnd = Math.random) {
        const key = this.structKey(b);
        const camp = { id: this.nextEntityId++, key, name: `${b.label || 'Tower'} Rooftop`, groupId: null, discovered: false, contacted: false, decor: [] };
        camp.groupId = 'roof_' + camp.id;
        const n = SURV_V14.roof.min + Math.floor(rnd() * (SURV_V14.roof.max - SURV_V14.roof.min + 1));
        const cells = [];
        for (let i = 0; i < b.w * b.h; i++) cells.push(i);
        cells.sort((a, c) => rnd() - 0.5);
        const ctr = this.roofCellCenter(b, Math.floor(b.h / 2) * b.w + Math.floor(b.w / 2));
        camp.x = ctr.x; camp.y = ctr.y;
        camp.decor.push({ k: 'roof_tarp', x: ctr.x, y: ctr.y - 4 });
        const c1 = this.roofCellCenter(b, cells[0]);
        camp.decor.push({ k: 'roof_supplies', x: c1.x + 6, y: c1.y + 4 });
        camp.decor.push({ k: 'roof_sos', x: ctr.x + (b.w > 2 ? 10 : 0), y: ctr.y + 12 });
        for (let k = 0; k < n; k++) {
            const cc = this.roofCellCenter(b, cells[(k + 1) % cells.length]);
            const type = k === 0 && rnd() < 0.4 ? 'medic' : 'civilian';
            const s = this.createSurvivor(type, cc.x + (k % 2 ? 5 : -5), cc.y + (k % 3 - 1) * 4, camp.groupId);
            s.roof = key; s.roofCampId = camp.id; s.state = 'guard'; s.postX = s.x; s.postY = s.y;
        }
        this.roofCamps.push(camp);
        this.addIntelSignal(camp.x, camp.y, 'roofcamp', camp.id);
        return camp;
    },
    placeRoofCampsStandard(count) {
        const hq = this.getHqEntity();
        // cheap distance filter first; the roof-access check (per building, cached) only for the candidates tried
        const cand = this.cityStructures.filter(b => b.w * b.h >= 4 && (!hq || Math.hypot(b.x - hq.x, b.y - hq.y) > SURV_V14.roof.minHq));
        for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
        let made = 0;
        for (const b of cand) {
            if (made >= count) break;
            if (this.roofCamps.some(c => Math.hypot(c.x - b.x, c.y - b.y) < SURV_V14.roof.spacing)) continue;
            if (!this.roofCampSiteOk(b)) continue;
            this.createRoofCamp(b);
            made++;
        }
        return made;
    },
    roofCampById(id) { return this.roofCamps.find(c => c.id === id) || null; },
    updateRoofCamps() {
        for (const camp of this.roofCamps) {
            if (camp.contacted) continue;
            const members = this.entities.filter(e => e.category === 'survivor' && e.roofCampId === camp.id);
            if (!members.length) { camp.contacted = true; camp.lost = true; continue; }
            if (!camp.discovered) {
                const c = Math.floor(camp.x / TILE_SIZE), r = Math.floor(camp.y / TILE_SIZE);
                if (this.fog[r] && this.fog[r][c] > 0) {
                    camp.discovered = true;
                    sfx.playRadioAck('alert');
                    this.showRadio(`🏢 SOS ON A ROOFTOP: SURVIVORS STRANDED ON ${camp.name.toUpperCase()} — SEND INFANTRY UP THE STAIRWELL (RIGHT-CLICK THE ROOF).`);
                }
            }
            // contact: a player unit on the same roof (or near the ones who fell to the street)
            let rescuer = null;
            for (const m of members) {
                if (m.roof) {
                    this.forEachInRadius(m.x, m.y, SURV_V14.roof.contactR, (u) => { if (!rescuer && u.faction === 'player' && u.category === 'unit' && u.roof === m.roof) rescuer = u; });
                } else if (this.findNearestPlayerMobile(m.x, m.y, 120)) rescuer = true;
                if (rescuer) break;
            }
            if (!rescuer) continue;
            camp.contacted = true;
            const n = this.convertSurvivorGroup(members);
            sfx.playRadioAck('liberate');
            this.showRadio(`🏢 ROOFTOP REACHED — ${n} SURVIVOR(S) FROM ${camp.name.toUpperCase()} JOIN YOUR COMMAND. LEAD THEM DOWN THE STAIRWELL & RETURN TO HQ [R].`);
            this.updateSelectionUI();
        }
    },
    // survivors (outpost, roof, roaming) become player units in place (rooftop ones stay on their roof)
    convertSurvivorGroup(members) {
        members.forEach(m => {
            const u = this.createUnit('surv_' + m.type, m.x, m.y);
            u.groupId = m.groupId;
            u.angle = m.angle;
            u.hp = Math.max(1, Math.round(u.maxHp * (m.hp / m.maxHp)));
            if (m.infected) { u.infected = true; u.infectionTimer = m.infectionTimer; }
            if (m.roof) u.roof = m.roof;
            if (u.armed) u.holdPosition = true;
            if (m.ctHold) this.ctGrace(u);   // owner request (contracts fixes): a short grace after a contract contact
            if (m.storyVip) { u.storyVip = true; u.name = m.name; }   // Story: Dr. Voss stays Dr. Voss
            this.removeEntityQuiet(m);
        });
        this.recalcPopulation();
        return members.length;
    },
    renderRoofCamps(ctx) {
        if (!this.roofCamps || !this.roofCamps.length) return;
        for (const camp of this.roofCamps) {
            if (camp.contacted && camp.lost) continue;
            const b = this.structByKey(camp.key);
            if (!b) continue;
            const c = Math.floor(camp.x / TILE_SIZE), r = Math.floor(camp.y / TILE_SIZE);
            if (!this.fogRevealed() && !(this.fog[r] && this.fog[r][c] > 0)) continue;
            if (!this.isWorldPointNear(camp.x, camp.y, 120)) continue;
            const off = this.roofOffOf(b);
            for (const d of camp.decor) {
                if (this.roofCellAt(b, d.x, d.y) < 0) continue;   // that part of the roof is gone
                const spr = SpriteBank[d.k];
                if (spr) ctx.drawImage(spr, Math.round(d.x - off * 0.35 - spr.width / 2), Math.round(d.y - off - spr.height / 2));
            }
            // distress flare above an uncontacted camp (render-only)
            if (!camp.contacted && camp.discovered) {
                const t = (this.elapsedTime + camp.id * 1.7) % SURV_V14.roof.flareEvery;
                if (t < 2.2) {
                    const h = 10 + t * 26, fx = camp.x - off * 0.35 + 8, fy = camp.y - off - h;
                    ctx.fillStyle = `rgba(255, 90, 60, ${Math.max(0, 1 - t / 2.2)})`;
                    ctx.beginPath(); ctx.arc(fx, fy, 2.5, 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = `rgba(255, 200, 150, ${0.35 * Math.max(0, 1 - t / 2.2)})`;
                    ctx.beginPath(); ctx.arc(fx, fy, 6, 0, Math.PI * 2); ctx.fill();
                }
            }
        }
    },

    // ------------------------------------------------------------------ roaming groups -----------------------------
    roamById(id) { return this.roamGroups.find(g => g.id === id) || null; },
    roamCaps() {
        const R = SURV_V14.roam;
        return { civ: R.civCap, militia: R.milCap };
    },
    nearPlayerBase(x, y, r) {
        let near = false;
        this.forEachInRadius(x, y, r, (e) => { if (!near && e.faction === 'player' && e.category === 'building' && !e.railFlat && !e.ruined) near = true; });
        return near;
    },
    // a valid spawn / patrol tile: open ground, no bridge deck, away from player structures (and the start)
    roamTileOk(c, r, opts = {}) {
        if (!this.isTileOpen(c, r)) return false;
        if (this.inNjTile(c, r)) return false;   // V14 (New Jersey Sector): nobody lives out there
        const t = this.terrain[r] && this.terrain[r][c];
        if (t === 'bridge' || t === 'water') return false;
        const x = c * TILE_SIZE + 16, y = r * TILE_SIZE + 16;
        if (!this.navOpenAt(x, y)) return false;
        if (this.nearPlayerBase(x, y, SURV_V14.roam.baseAvoid)) return false;
        if (opts.unseen && this.fog[r] && this.fog[r][c] > 0) return false;
        if (opts.hqMin) { const hq = this.getHqEntity(); if (hq && Math.hypot(hq.x - x, hq.y - y) < opts.hqMin) return false; }
        return true;
    },
    zombiesNear(x, y, r, cap) {
        let n = 0;
        this.forEachInRadius(x, y, r, (e) => { if (e.category === 'zombie' && e.hp > 0) n++; });
        return n > cap;
    },
    findRoamSpawnTile(kind = 'civ') {
        const T = TILE_SIZE;
        for (let k = 0; k < 120; k++) {
            const c = 2 + Math.floor(Math.random() * (MAP_COLS - 4)), r = 2 + Math.floor(Math.random() * (MAP_ROWS - 4));
            if (!this.roamTileOk(c, r, { unseen: true, hqMin: SURV_V14.roam.minHq })) continue;
            // people survive out there only where the street is (nearly) clear of the infected
            if (this.zombiesNear(c * T + 16, r * T + 16, kind === 'civ' ? 620 : 520, kind === 'civ' ? 0 : 2)) continue;
            // ...and not under the guns of a mercenary camp
            if ((this.mercCamps || []).some(m => m.alive !== false && Math.hypot(m.x - (c * T + 16), m.y - (r * T + 16)) < SURV_V14.roam.campGap)) continue;
            return { c, r };
        }
        return null;
    },
    spawnRoamGroup(kind, tile) {
        const R = SURV_V14.roam, T = TILE_SIZE;
        if (!tile) return null;
        const g = { id: this.nextEntityId++, kind, memberIds: [], leaderId: null, dest: null, destAt: 0, mode: 'wander', thinkAt: 0, discovered: false, contacted: false, met: false };
        const names = kind === 'civ' ? ['Refugee Band', 'Family Group', 'Scavenger Party', 'Lost Commuters', 'Street Survivors'] : ['Militia Patrol', 'Neighbourhood Watch', 'Volunteer Guard', 'Free Rangers', 'Block Defenders'];
        g.name = names[Math.floor(Math.random() * names.length)];
        g.groupId = 'roam_' + g.id;
        const n = kind === 'civ' ? R.civMin + Math.floor(Math.random() * (R.civMax - R.civMin + 1)) : R.milMin + Math.floor(Math.random() * (R.milMax - R.milMin + 1));
        const cx = tile.c * T + 16, cy = tile.r * T + 16;
        for (let k = 0; k < n; k++) {
            const a = k * 2.4, rad = k ? 12 + 5 * Math.floor(k / 5) : 0;
            let x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
            if (!this.isTileOpen(Math.floor(x / T), Math.floor(y / T))) { x = cx; y = cy; }
            const rr = Math.random();
            const type = kind === 'civ' ? (rr < 0.12 ? 'medic' : (rr < 0.22 ? 'mechanic' : 'civilian')) : 'militia';
            const s = this.createSurvivor(type, x, y, g.groupId);
            s.rgroup = g.id; s.state = 'roam'; s.roamK = k;
            g.memberIds.push(s.id);
        }
        g.leaderId = g.memberIds[0];
        this.roamGroups.push(g);
        return g;
    },
    roamPickDest(g, leader) {
        const R = SURV_V14.roam, T = TILE_SIZE;
        for (let k = 0; k < 14; k++) {
            const a = Math.random() * Math.PI * 2, d = 260 + Math.random() * (R.wander - 260);
            const t = this.findOpenTileNear(Math.floor((leader.x + Math.cos(a) * d) / T), Math.floor((leader.y + Math.sin(a) * d) / T), 2);
            if (!t || !this.roamTileOk(t.c, t.r)) continue;
            const x = t.c * T + 16, y = t.r * T + 16;
            if (g.avoid && this.elapsedTime < g.avoid.until && Math.hypot(x - g.avoid.x, y - g.avoid.y) < 480) continue;   // not back into the danger it fled
            return { x, y };
        }
        return null;
    },
    roamAway(leader, fromX, fromY, dist) {
        const T = TILE_SIZE, a0 = Math.atan2(leader.y - fromY, leader.x - fromX);
        for (const da of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
            const t = this.findOpenTileNear(Math.floor((leader.x + Math.cos(a0 + da) * dist) / T), Math.floor((leader.y + Math.sin(a0 + da) * dist) / T), 2);
            if (t && this.isTileOpen(t.c, t.r) && !this.inNjTile(t.c, t.r) && this.navOpenAt(t.c * T + 16, t.r * T + 16)) return { x: t.c * T + 16, y: t.r * T + 16 };   // V14 fix: never onto the New Jersey island
        }
        return null;
    },
    roamThink(g) {
        const R = SURV_V14.roam;
        g.memberIds = g.memberIds.filter(id => { const e = this.getEntityById(id); return e && e.category === 'survivor' && e.rgroup === g.id; });
        if (!g.memberIds.length) return false;
        if (!g.memberIds.includes(g.leaderId)) g.leaderId = g.memberIds[0];
        const leader = this.getEntityById(g.leaderId);

        if (!g.discovered && this.isEntityVisible(leader)) {
            g.discovered = true;
            this.showRadio(g.kind === 'civ'
                ? `👥 CIVILIANS SPOTTED: A ${g.name.toUpperCase()} (${g.memberIds.length}) ON THE MOVE — REACH THEM WITH ANY UNIT AND THEY JOIN YOU.`
                : `🛡 FRIENDLY MILITIA SPOTTED: ${g.name.toUpperCase()} (${g.memberIds.length} ARMED) — THEY PATROL AND FIGHT THE INFECTED ON THEIR OWN.`);
        }
        // contact
        if (this.findNearestPlayerMobile(leader.x, leader.y, R.contactR)) {
            if (g.kind === 'civ') {
                const members = g.memberIds.map(id => this.getEntityById(id));
                const n = this.convertSurvivorGroup(members);
                sfx.playRadioAck('liberate');
                this.showRadio(`👥 CONTACT: ${n} CIVILIANS OF THE ${g.name.toUpperCase()} JOIN YOUR COMMAND — RETURN TO HQ [R] NEAR BASE.`);
                this.updateSelectionUI();
                return false;
            }
            if (!g.met) { g.met = true; this.showRadio(`🛡 ${g.name.toUpperCase()}: "GOOD TO SEE THE ARMY. WE'LL KEEP THESE STREETS CLEAR."`); }
        }
        // perception (limited radius around the leader)
        const sight = g.kind === 'civ' ? R.civSight : R.milSight;
        let n = 0, sx = 0, sy = 0, mercs = 0, near = null, nd = Infinity;
        this.forEachInRadius(leader.x, leader.y, sight, (e) => {
            if (!(e.hp > 0)) return;
            if (e.category === 'zombie') { n++; sx += e.x; sy += e.y; }
            else if (e.category === 'merc') { mercs++; sx += e.x; sy += e.y; }
            else return;
            const d = Math.hypot(e.x - leader.x, e.y - leader.y);
            if (d < nd) { nd = d; near = e; }
        });
        const threats = n + mercs;
        if (g.kind === 'civ') {
            if (threats > 0) { g.mode = 'flee'; g.avoid = { x: sx / threats, y: sy / threats, until: this.elapsedTime + 60 }; g.dest = this.roamAway(leader, sx / threats, sy / threats, 360) || g.dest; g.destAt = this.elapsedTime; return true; }
        } else {
            if (n >= R.hordeLimit) { g.mode = 'retreat'; g.avoid = { x: sx / threats, y: sy / threats, until: this.elapsedTime + 60 }; g.dest = this.roamAway(leader, sx / threats, sy / threats, 420) || g.dest; g.destAt = this.elapsedTime; return true; }
            if (threats > 0 && (this.elapsedTime >= (g.ignoreUntil || 0) || nd < 150)) {
                // a small group: close to firing distance and shoot it out; give up on an unreachable fight
                if (g.mode !== 'fight') { g.mode = 'fight'; g.fightAt = this.elapsedTime; g.fightN = threats; }
                if (threats < g.fightN) { g.fightN = threats; g.fightAt = this.elapsedTime; }
                if (this.elapsedTime - g.fightAt > 25) {
                    g.ignoreUntil = this.elapsedTime + 30;
                    g.mode = 'wander'; g.dest = this.roamPickDest(g, leader); g.destAt = this.elapsedTime;
                    return true;
                }
                if (nd > 150) {
                    const a = Math.atan2(leader.y - near.y, leader.x - near.x);
                    g.dest = { x: near.x + Math.cos(a) * 140, y: near.y + Math.sin(a) * 140 };
                    if (this.inNjSector(g.dest.x, g.dest.y, 2)) { g.ignoreUntil = this.elapsedTime + 30; g.mode = 'wander'; g.dest = this.roamPickDest(g, leader); g.destAt = this.elapsedTime; }   // V14 fix: no fight on the island
                } else g.dest = null;
                return true;
            }
            if (this.nearPlayerBase(leader.x, leader.y, R.baseAvoid)) {   // somebody built near them: move on
                const b = this.findNearestPlayerBuilding ? this.findNearestPlayerBuilding(leader.x, leader.y) : null;
                if (b) { g.mode = 'wander'; g.dest = this.roamAway(leader, b.x, b.y, R.baseAvoid + 200) || g.dest; g.destAt = this.elapsedTime; return true; }
            }
        }
        if (g.mode !== 'wander' || !g.dest || Math.hypot(g.dest.x - leader.x, g.dest.y - leader.y) < 40 || this.elapsedTime - g.destAt > 70) {
            g.mode = 'wander';
            g.dest = this.roamPickDest(g, leader);
            g.destAt = this.elapsedTime;
        }
        return true;
    },
    findNearestPlayerBuilding(x, y) {
        let best = null, bd = Infinity;
        this.forEachInRadius(x, y, SURV_V14.roam.baseAvoid + 40, (e) => {
            if (e.faction !== 'player' || e.category !== 'building' || e.railFlat) return;
            const d = Math.hypot(e.x - x, e.y - y);
            if (d < bd) { bd = d; best = e; }
        });
        return best;
    },
    updateRoamMember(s, dt) {
        const g = this.roamById(s.rgroup);
        if (!g) { s.rgroup = null; s.state = 'guard'; s.postX = s.x; s.postY = s.y; return false; }
        this.runSurvivorAbilities(s, dt);
        if (s.hp < s.maxHp) s.hp = Math.min(s.maxHp, s.hp + 1.0 * dt);
        const leader = this.getEntityById(g.leaderId);
        if (!leader) return true;
        const pace = g.mode === 'flee' || g.mode === 'retreat' ? dt : dt * 0.55;
        if (s.id === g.leaderId) {
            if (g.dest && Math.hypot(g.dest.x - s.x, g.dest.y - s.y) > 20) this.moveEntityToward(s, g.dest.x, g.dest.y, pace);
            return true;
        }
        // loose formation around the leader (it never waits for stragglers — they catch up at full pace)
        const k = Math.max(1, g.memberIds.indexOf(s.id));
        const a = (leader.angle || 0) + Math.PI + (k % 2 ? 1 : -1) * (0.5 + 0.35 * Math.ceil(k / 2));
        const rad = 16 + 7 * Math.floor((k - 1) / 4);
        const tx = leader.x + Math.cos(a) * rad, ty = leader.y + Math.sin(a) * rad;
        const d = Math.hypot(tx - s.x, ty - s.y);
        if (d > 10) this.moveEntityToward(s, tx, ty, d > 60 ? dt : pace);
        return true;
    },

    // TEST HARNESS ONLY (never called by the game): strip this update's world content — the ruined starting base, rooftop
    // camps, roaming groups and mercenary fortresses / communities — so the older regression suites keep the clean world
    // they were written for (the new content is covered by tests/v14-2.mjs). Compounds and bigger shelters stay.
    clearWorldUpdate() {
        const sb = this.startBase;
        const drop = new Set();
        for (const e of this.entities) {
            if (e.oldBase || e.roofCampId || e.rgroup || e.captive || (e.category === 'mercstruct' && e.type === 'mpen') || (sb && e.id === sb.depotId) || e.startFactory) drop.add(e);   // + the starting Supply Factory (V15)   // V14 (prisoners): + captives & pens
            else if (e.campId && this.isSettlement(this.mercCamps.find(c => c.id === e.campId))) drop.add(e);
        }
        if (sb && sb.trainId) this.trains = this.trains.filter(t => t.id !== sb.trainId);
        for (const e of drop) this.removeEntityQuiet(e);
        this.mercCamps = this.mercCamps.filter(c => !this.isSettlement(c));
        this.survivorIntel = this.survivorIntel.filter(s => s.refType !== 'roofcamp');
        this.roofCamps = []; this.roamGroups = []; this.startBase = null;
        this.worldEnc = { v: 1, nextRoamAt: 1e9, nextOutpostAt: 1e9 };
        if (this.railMarkDirty) this.railMarkDirty();
        this.rebuildWallIndex(); this.resMarkDirty();
        this.gridBuilt = false; this.buildSpatialGrid(); this._navKey = null; this.buildNavGrid(true);
        this.recalcPopulation(); this.updateHUDReadouts();
        this.endDialogue();   // Dialogue system: the intro conversation is not part of the clean test world
        this.endTutorial(false);   // Tutorial: nor is the tutorial card
        if (this.randomEvents) this.randomEvents.nextAt = 1e9;   // Random events: the clean test world has no event director
        if (this.contracts) this.contracts.nextAt = 1e9;   // Contracts: nor government offers
        if (this.story) { this.story.nextAt = 1e9; this.story.st = -1; this.story.d = {}; this.story.retryAt = null; }   // Story: nor main missions
        // owner request (V15): nor Paratrooper Flares, nor the midnight rain the suites' pixel checks were not written for
        (this.specialItems || []).filter(r => r.type === 'paraflare' && r.state === 'ground').forEach(r => this.consumeItem(r));
        this.sky = null;
        this.strainsAllKnown(); this.resetNotices();   // Infected strains: every type available, no first-sighting messages (as the suites were written)
        return drop.size;
    },

    // ------------------------------------------------------------------ world encounter director -------------------
    // new standard game: rooftop camps, the first roaming groups, mercenary settlements (merc-settlements.js)
    populateWorldEncounters() {
        this.worldEnc = { v: 1, nextRoamAt: SURV_V14.roam.firstAt, nextOutpostAt: MERC_V14.outpostFirst };
        this.gridBuilt = false;
        this.buildSpatialGrid();   // placement checks query the spatial grid: it must hold the freshly generated world
        // Contracts: no rooftop camps, roaming groups or prisoners at the start any more (placeStartingSurvivors has them)
        this.placeMercSettlementsStandard();
    },
    updateWorldEncounters(dt) {
        if (!this.worldEnc) this.worldEnc = { v: 1, nextRoamAt: this.elapsedTime + SURV_V14.roam.firstAt, nextOutpostAt: this.elapsedTime + MERC_V14.outpostFirst };
        const W = this.worldEnc;
        this._encT = (this._encT || 0) - dt;
        if (this._encT <= 0) {
            this._encT = SURV_V14.roam.thinkT;
            this.updateRoofCamps();
            this.updateMercPrisoners();   // V14 (prisoners)
            for (let i = this.roamGroups.length - 1; i >= 0; i--) if (!this.roamThink(this.roamGroups[i])) this.roamGroups.splice(i, 1);
        }
        if (this.elapsedTime >= W.nextRoamAt) {
            W.nextRoamAt = this.elapsedTime + SURV_V14.roam.spawnEvery * (0.8 + Math.random() * 0.4);
            const caps = this.roamCaps();
            const civ = this.roamGroups.filter(g => g.kind === 'civ').length, mil = this.roamGroups.length - civ;
            let made = true;
            if (civ < caps.civ) made = !!this.spawnRoamGroup('civ', this.findRoamSpawnTile('civ'));
            else if (mil < caps.militia) made = !!this.spawnRoamGroup('militia', this.findRoamSpawnTile('militia'));
            if (!made) W.nextRoamAt = this.elapsedTime + 20;   // no quiet street this time: look again soon
        }
        this.updateMercSettlements(dt);
    }
});
