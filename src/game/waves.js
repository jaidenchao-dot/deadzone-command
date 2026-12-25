'use strict';
// Zombie surge waves and horde formation
defineGameMethods({
    // ========================================================================
    // UPDATE 3: ORGANIZED ZOMBIE WAVE DIRECTOR
    // ========================================================================
    triggerZombieSurge() {
        const hives = this.entities.filter(e => e.category === 'hive' && !e.njHive);   // V14 (New Jersey Sector): the island hive never sends New York's surges
        if (hives.length === 0) return;

        const w = this.surgeWave;
        // Pick a wave theme — first two waves are fixed introductions, later waves rotate without repeats
        let theme;
        if (w === 1) theme = WAVE_TYPES[0];
        else if (w === 2) theme = WAVE_TYPES[1];
        else {
            const eligible = WAVE_TYPES.filter(t => t.minWave <= w && t.key !== this.lastWaveTheme);
            // Late game favours the nastiest themes
            const pool = eligible.concat(eligible.filter(t => t.minWave >= 5 && w >= 8));
            theme = pool[Math.floor(Math.random() * pool.length)];
        }
        this.lastWaveTheme = theme.key;

        // Sources: hives (and subway tunnels for Tunnel Breach)
        let sources = hives.map(h => ({ x: h.x, y: h.y, r: h.radius, hiveId: h.id, label: h.name }));
        if (theme.subways) {
            const subs = this.cityProps.filter(pr => pr.type === 'subway').map(pr => ({ x: pr.x, y: pr.y, r: 24, hiveId: null, label: 'SUBWAY TUNNEL' }));
            if (subs.length > 0) sources = subs;
        }
        for (let i = sources.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [sources[i], sources[j]] = [sources[j], sources[i]];
        }

        // Escalating budget, softened if the city is already crawling with infected (New Jersey's own infected do not count)
        const active = (this.zombieCount !== undefined ? this.zombieCount : this.entities.filter(e => e.category === 'zombie').length) - (this._njZ || 0);
        let budget = this.surgeBudget(w, true);
        if (active > HIVE_POP_CAP * 2) budget = Math.round(budget * 0.5);
        budget = Math.max(4, Math.round(budget * this.diffMult('wave')));

        const hq = this.entities.find(e => e.faction === 'player' && e.type === 'hq');
        const base = hq || this.entities.find(e => e.faction === 'player' && e.category === 'building' && !e.railFlat) || this.entities.find(e => e.faction === 'player');
        if (!base) return;
        // Owner request (bigger hordes): the surge splits into FRONTS, each staging on its own side of the base; the fronts
        // hold there until all of them are in position, then hit the base together (see SURGE in config.js)
        const plan = this.surgeFrontPlan(base, sources, SURGE.fronts(w));
        const led = this.rollWaveAlpha(w);   // V15: rarely an Alpha leads the first group (it takes its share of the budget)
        const sync = 'surge' + w + '_' + Math.round(this.elapsedTime || 0);
        let total = 0, sides = 0;
        for (let gi = 0; gi < plan.length; gi++) {
            const { src, via } = plan[gi];
            const alpha = led && gi === 0;
            const types = this.composeWave(theme, Math.max(4, budget / plan.length - (alpha ? WAVE_COST.alpha : 0)), w);
            if (types.length === 0) continue;
            if (alpha) types.unshift('alpha');
            // Target: the player's structure on that front's side of the base (walls / gates only when nothing else stands)
            // — without a staging point the old rule: the HQ, or the structure nearest the hive
            let target = via ? this.evNearestStructure(via.x, via.y) : hq;
            if (!via && (gi > 0 || Math.random() < 0.35)) {
                let best = null, bestD = Infinity;
                for (const e of this.entities) {
                    if (e.faction !== 'player' || e.category !== 'building' || e.type === 'wall' || e.type === 'gate' || e.railFlat) continue;
                    const d = Math.hypot(e.x - src.x, e.y - src.y);
                    if (d < bestD) { bestD = d; best = e; }
                }
                if (best) target = best;
            }
            if (!target) target = base;
            const g = this.createWaveGroup(theme, src, types, target, w);
            // an Alpha plans its own route (alpha-horde.js), so its horde gets no staging point and never holds the others
            if (via && !alpha) { g.via = { x: via.x, y: via.y }; g.syncHold = true; g.sync = sync; g.maxHold = SURGE.maxHold; sides++; }
            total += types.length;
        }
        if (!total) return;

        sfx.playZombieGroan();
        const fromSides = sides >= 2 ? ` — CLOSING IN FROM ${sides + (led && plan.length > sides ? 1 : 0)} SIDES AT ONCE` : '';
        this.showRadio(`⚠️ WAVE #${w}: ${theme.name} — ~${total} INFECTED MUSTERING${fromSides}!${led ? ' ☠ AN ALPHA IS LEADING THEM!' : ''}`);
    },

    // The budget of one surge at wave w (also the yardstick of the random-event hordes — random-events.js evWaveBudget).
    // Owner request (bigger hordes): x SURGE.boost, and the density above 10x grows it (15x = x1.5), cap included.
    surgeDensityScale() { return Math.max(1, ZOMBIE_POP_MULT / SURGE.densRef); },
    surgeBudget(w, raw) {
        const dens = this.surgeDensityScale();
        // Update 4: hordes scale with the infestation — ramping from ~1.75x at wave 1 to 4x by wave 10
        const waveMult = Math.min(4, 1.5 + 0.25 * w);
        const b = Math.min(SURGE.cap * dens, Math.round((14 + (w - 1) * 5 + Math.floor(w * w * 0.15)) * waveMult * SURGE.boost * dens));
        return raw ? Math.round(b) : Math.max(4, Math.round(b * this.diffMult('wave')));
    },

    // Owner request (bigger hordes): up to `want` fronts = { src, via } — staging points on open ground around the base,
    // as far apart (seen from the base) as the ground allows, each reachable from its source on the ground (the infected's
    // region map, player walls closed); every front marches from the source nearest its staging point (a source already
    // used costs more, so the fronts come from different hives where possible). No staging point anywhere = the old
    // plan: one group per source, straight at the base.
    surgeFrontPlan(base, sources, want) {
        const regs = this.zombieRegions && this.zombieRegions();
        const srcs = sources.map(s => {
            const ang = Math.atan2(base.y - s.y, base.x - s.x);
            const p = this.evGroundPoint(s.x + Math.cos(ang) * (s.r + 70), s.y + Math.sin(ang) * (s.r + 70), 4) || this.evGroundPoint(s.x, s.y, 6);
            return { s, reg: p ? p.reg : -1, uses: 0 };
        });
        const regOk = new Set(srcs.filter(x => x.reg > 0).map(x => x.reg));
        const cands = [];
        if (regs && regOk.size) {
            const rot = Math.random() * Math.PI * 2;
            for (let i = 0; i < SURGE.bearings; i++) {
                const ang = rot + i / SURGE.bearings * Math.PI * 2;
                const p = this.evPointOnBearing(base.x, base.y, ang, SURGE.viaR);
                if (p && regOk.has(p.reg)) cands.push(Object.assign(p, { ang }));
            }
        }
        const fallback = () => sources.slice(0, Math.max(1, Math.min(4, sources.length, want))).map(src => ({ src, via: null }));
        if (!cands.length) return fallback();
        const angGap = (a, b) => { const d = Math.abs(a - b) % (Math.PI * 2); return Math.min(d, Math.PI * 2 - d); };
        // the first front comes from the side of the nearest source (the natural approach), the others spread out
        let near = null, nd = Infinity;
        for (const x of srcs) { if (x.reg <= 0) continue; const d = Math.hypot(x.s.x - base.x, x.s.y - base.y); if (d < nd) { nd = d; near = x; } }
        const out = [];
        const pool = cands.slice();
        while (out.length < want && pool.length) {
            let bi = -1, bs = -Infinity;
            for (let i = 0; i < pool.length; i++) {
                const p = pool[i];
                const s = out.length ? Math.min(...out.map(o => angGap(o.ang, p.ang))) + Math.random() * 0.05
                    : (near ? -angGap(p.ang, Math.atan2(near.s.y - base.y, near.s.x - base.x)) : Math.random());
                if (s > bs) { bs = s; bi = i; }
            }
            if (out.length && bs < SURGE.minSep) break;   // the remaining open ground is all on sides already taken
            out.push(pool.splice(bi, 1)[0]);
        }
        const plan = [];
        for (const via of out) {
            let best = null, bd = Infinity;
            for (const x of srcs) {
                if (x.reg !== via.reg) continue;
                const d = Math.hypot(x.s.x - via.x, x.s.y - via.y) * (1 + 0.6 * x.uses);
                if (d < bd) { bd = d; best = x; }
            }
            if (!best) continue;
            best.uses++;
            plan.push({ src: best.s, via });
        }
        return plan.length ? plan : fallback();
    },

    composeWave(theme, budget, w) {
        // Infected strains: a type marches only once it has EMERGED (infected-strains.js) and its old unlock wave is reached
        const entries = Object.entries(theme.mix).filter(([t]) => (!ZOMBIE_DEFS[t].unlockWave || ZOMBIE_DEFS[t].unlockWave <= w) && this.strainOpen(t))
            .map(([t, wt]) => {
                // Mutated strains grow more common the further the infestation progresses (counted from their emergence)
                return [t, wt * this.strainBoost(t, w)];
            });
        if (entries.length === 0) return [];
        const totalW = entries.reduce((s, e) => s + e[1], 0);
        const maxAbom = w >= 7 ? 1 + Math.floor((w - 7) / 4) : 0;
        const types = [];
        let spent = 0, aboms = 0, guard = 0, burrowers = 0;
        const maxBur = this.burrowerCap(w);   // V15: only a few tunnel into the base at once
        while (spent < budget && guard++ < 300) {
            let roll = Math.random() * totalW;
            let pick = entries[0][0];
            for (const [t, wt] of entries) {
                roll -= wt;
                if (roll <= 0) { pick = t; break; }
            }
            if (pick === 'abomination') {
                if (aboms >= maxAbom) continue;
                aboms++;
            }
            if (pick === 'burrower' && ++burrowers > maxBur) { if (entries.length === 1) break; continue; }
            const cost = WAVE_COST[pick] || 1;
            if (spent + cost > budget + 1 && types.length > 0) {
                if (budget - spent >= 1) { types.push('walker'); spent += 1; continue; }
                break;
            }
            types.push(pick);
            spent += cost;
        }
        // Heavy/slow types lead the column so the pack moves as one
        return types;
    },

    createWaveGroup(theme, src, types, target, waveNum) {
        const heading = Math.atan2(target.y - src.y, target.x - src.x);
        const rallyX = src.x + Math.cos(heading) * (src.r + 70);
        const rallyY = src.y + Math.sin(heading) * (src.r + 70);
        const speeds = types.map(t => ZOMBIE_DEFS[t].speed).sort((a, b) => a - b);
        const speed = theme.fast ? Math.max(70, speeds[Math.floor(speeds.length / 2)] * 0.8) : Math.max(38, speeds[0] * 0.95);
        const grp = {
            id: this.nextWaveGroupId++,
            waveNum,
            theme: theme.key,
            name: theme.name,
            formation: theme.formation,
            sourceX: src.x, sourceY: src.y, sourceR: src.r, sourceHiveId: src.hiveId,
            anchorX: rallyX, anchorY: rallyY,
            heading,
            speed,
            targetId: target.id,
            queue: types.slice(),
            spawned: 0,
            spawnTimer: 0,
            musterTimer: 0,
            phase: 'muster',
            members: 0
        };
        this.waveGroups.push(grp);
        return grp;
    },

    // Update 6: every wave marches as one dense HORDE — no military wedges, lines or columns. Slots are a packed
    // sunflower cluster (slightly longer front-to-back), close enough to look like a single mass but spaced so
    // individual zombies don't stack on one spot.
    getWaveSlotOffset(formation, i) {
        const r = HORDE_SPACING * Math.sqrt(i + 0.35);
        const a = i * 2.39996 + 0.6;
        return { f: Math.cos(a) * r * 1.18, l: Math.sin(a) * r * 0.88 };
    },

    // Re-deal the slots when a horde sets off: heavy bruisers take the leading edge, ranged spitters & screamers
    // shelter in the core / rear, the common infected fill the rest.
    organizeHorde(g, members) {
        if (!members || members.length === 0) return;
        const offs = [];
        for (let i = 0; i < members.length; i++) offs.push(this.getWaveSlotOffset('horde', i));
        offs.sort((a, b) => b.f - a.f);
        const rank = { abomination: 0, brute: 1, bloater: 2, runner: 3, stalker: 3, climber: 3, walker: 4, burrower: 5, screamer: 6, spitter: 7 };
        const sorted = members.slice().sort((a, b) => (rank[a.type] ?? 4) - (rank[b.type] ?? 4));
        sorted.forEach((z, i) => { z.slotF = offs[i].f; z.slotL = offs[i].l; });
        // V15: an Alpha walks in the middle of its horde
        const lead = g.alphaId ? sorted.find(z => z.id === g.alphaId) : null;
        if (lead) {
            const mid = sorted.reduce((a, b) => (Math.hypot(b.slotF, b.slotL) < Math.hypot(a.slotF, a.slotL) ? b : a));
            [lead.slotF, lead.slotL, mid.slotF, mid.slotL] = [mid.slotF, mid.slotL, lead.slotF, lead.slotL];
        }
    },

    getWaveSlotPosition(grp, z) {
        const cosH = Math.cos(grp.heading), sinH = Math.sin(grp.heading);
        const f = z.slotF || 0, l = z.slotL || 0;
        let x = grp.anchorX + cosH * f - sinH * l;
        let y = grp.anchorY + sinH * f + cosH * l;
        // Update 6: slots that fall on a building / wall / water squeeze back toward the horde's centre, so the mass
        // flows around obstacles instead of zombies piling against walls
        if (!this.navOpenAt(x, y)) {
            for (let k = 1; k <= 4; k++) {
                const t = k / 4;
                const nx = x + (grp.anchorX - x) * t, ny = y + (grp.anchorY - y) * t;
                if (this.navOpenAt(nx, ny)) { x = nx; y = ny; break; }
                if (k === 4) { x = grp.anchorX; y = grp.anchorY; }
            }
        }
        return { x, y };
    },

    updateWaveGroups(dt) {
        if (this.waveGroups.length === 0) return;
        // Update 4: one pass over the entity list builds every group's member list
        const membersByGroup = new Map();
        for (const e of this.entities) {
            if (e.category !== 'zombie' || !e.waveGroupId) continue;
            let arr = membersByGroup.get(e.waveGroupId);
            if (!arr) { arr = []; membersByGroup.set(e.waveGroupId, arr); }
            arr.push(e);
        }
        const counts = { get: (id) => (membersByGroup.get(id) || []).length };

        for (let i = this.waveGroups.length - 1; i >= 0; i--) {
            const g = this.waveGroups[i];
            g.members = counts.get(g.id) || 0;

            // Source hive destroyed mid-muster: the remaining spawns are cancelled
            if (g.sourceHiveId && g.queue.length > 0 && !this.entities.some(e => e.id === g.sourceHiveId)) {
                g.queue = [];
            }

            if (g.phase === 'muster') {
                g.spawnTimer -= dt;
                if (g.queue.length > 0 && g.spawnTimer <= 0) {
                    // Update 4: large hordes muster in ~6s instead of trickling out one at a time
                    g.spawnTimer = Math.min(0.22, 6 / Math.max(1, g.queue.length + g.spawned));
                    const type = g.queue.shift();
                    for (let tries = 0; tries < 6; tries++) {
                        const ang = Math.random() * Math.PI * 2;
                        const sx = g.sourceX + Math.cos(ang) * (g.sourceR + 16);
                        const sy = g.sourceY + Math.sin(ang) * (g.sourceR + 16);
                        if (!this.isSpawnableTile(Math.floor(sx / TILE_SIZE), Math.floor(sy / TILE_SIZE))) continue;
                        const z = this.createZombie(type, sx, sy, true);
                        const off = this.getWaveSlotOffset(g.formation, g.spawned);
                        z.waveGroupId = g.id;
                        if (type === 'alpha' && !g.broken) g.alphaId = z.id;   // V15: this horde has a leader (alpha-horde.js)
                        z.slotF = off.f;
                        z.slotL = off.l;
                        g.spawned++;
                        g.members++;
                        break;
                    }
                } else if (g.queue.length === 0) {
                    g.musterTimer += dt;
                    if (g.musterTimer >= 3) {
                        g.phase = 'march';
                        this.organizeHorde(g, membersByGroup.get(g.id) || []);
                        if (g.broken) g.phase = 'assault';   // V15: its Alpha died before it set off — a mindless mob
                    }
                }
                if (g.queue.length === 0 && g.members === 0 && g.musterTimer > 0.5) this.waveGroups.splice(i, 1);
                continue;
            }

            if (g.members === 0) {
                this.waveGroups.splice(i, 1);
                this.statAdd('hordes', 1);   // V13: a marching horde with no member left = defeated (counted once: the group is removed)
                continue;
            }

            // Target lost? Fall back to the HQ (or any player asset)
            let tgt = this.getEntityById(g.targetId);
            if (!tgt) {
                tgt = this.entities.find(e => e.faction === 'player' && e.type === 'hq') || this.entities.find(e => e.faction === 'player');
                g.targetId = tgt ? tgt.id : null;
                if (!tgt) continue;
            }

            // V15: a horde with a living Alpha is led — its own route, objectives and discipline (alpha-horde.js)
            if (g.alphaId && this.updateAlphaGroup(g, membersByGroup.get(g.id) || [], dt)) continue;

            // V11.3: a group under fire reacts as a group (see onZombieHit): once enough members have been hit it turns
            // on a reachable attacker that is closer than its objective, and it never idles under fire — the anchor
            // stops waiting for stragglers and a horde that is close to the shooter goes straight into the assault
            const th = g._threat && this.elapsedTime - g._threat.t < HORDE_AI.threatMemory ? g._threat : null;
            if (th && g.phase === 'march' && th.n >= HORDE_AI.threatHits && this.elapsedTime >= (g._retargetAt || 0)) {
                g._retargetAt = this.elapsedTime + HORDE_AI.retargetCooldown;
                const attacker = th.id !== null ? this.getEntityById(th.id) : null;
                const dA = Math.hypot(th.x - g.anchorX, th.y - g.anchorY), dT = Math.hypot(tgt.x - g.anchorX, tgt.y - g.anchorY);
                if (attacker && attacker.faction === 'player' && !attacker.isAir && !attacker._removed && (attacker.category === 'building' || attacker.category === 'unit' || attacker.category === 'vehicle' || attacker.category === 'droid') && dA < dT * 0.85) {
                    g.targetId = attacker.id; tgt = attacker; g.path = null; g.pathT = 0;   // the attacker is the new objective
                }
                if (dA < 320) { g.phase = 'assault'; continue; }   // the shooters are right there: charge
            }

            if (g.phase === 'march') {
                // Measure how far the pack has strung out; the anchor waits for stragglers
                let lagSum = 0, n = 0;
                for (const e of (membersByGroup.get(g.id) || [])) {
                    const slot = this.getWaveSlotPosition(g, e);
                    lagSum += Math.hypot(slot.x - e.x, slot.y - e.y);
                    n++;
                }
                const avgLag = n ? lagSum / n : 0;
                // Random events: a Large Horde front first swings out to its flank point, then turns on its objective
                if (g.via && Math.hypot(g.via.x - g.anchorX, g.via.y - g.anchorY) < LARGE_HORDE.viaReach) { g.via = null; g.path = null; g.pathT = 0; if (g.syncHold) { g.hold = true; g.holdAt = this.elapsedTime; } }
                // … and waits there until every front is in position (or it comes under fire), then they all go in together
                if (g.hold) { if (th || this.evReleaseHold(g)) g.hold = false; else continue; }
                const goal = g.via || tgt;
                const dx = tgt.x - g.anchorX, dy = tgt.y - g.anchorY;
                const dist = Math.hypot(dx, dy);
                if (dist < 240) {
                    g.phase = 'assault';
                    continue;
                }
                // V11.3: no indefinite waits — the anchor waits for stragglers for a bounded time only (immediately moves
                // on while under fire), and a horde whose centre makes no progress re-plans its route; if it still cannot
                // get anywhere its objective becomes the nearest player structure (walls & gates included), which the
                // members then attack instead of standing in the open
                g._lagT = avgLag < 120 ? 0 : (g._lagT || 0) + dt;
                const forceMove = th || g._lagT > HORDE_AI.lagWait || g.relentless;   // Random events: a Bloodmoon horde never waits for stragglers
                if (g._progX === undefined || Math.hypot(g.anchorX - g._progX, g.anchorY - g._progY) > 24) { g._progX = g.anchorX; g._progY = g.anchorY; g._progT = 0; }
                else {
                    g._progT = (g._progT || 0) + dt;
                    if (g._progT > HORDE_AI.stuckTime) {
                        g._progT = 0; g._stuckN = (g._stuckN || 0) + 1;
                        g.path = null; g.pathT = 0; g._lagT = HORDE_AI.lagWait + 1;
                        if (g._stuckN >= 2) {
                            g.via = null;   // Random events: a flank route that leads nowhere is given up
                            let best = null, bd = Infinity;
                            for (const e of this.entities) {
                                if (e.faction !== 'player' || e.category !== 'building' || e.isAir || e.railFlat) continue;
                                const d = Math.hypot(e.x - g.anchorX, e.y - g.anchorY);
                                if (d < bd) { bd = d; best = e; }
                            }
                            if (best && best.id !== g.targetId) { g.targetId = best.id; tgt = best; g._stuckN = 0; }
                            if (best && bd < 420) { g.phase = 'assault'; continue; }
                        }
                    }
                }
                // Update 6: the horde's centre follows a street route (A*) instead of a straight line through blocks;
                // re-planned only every few seconds or when the target moves away
                g.pathT = (g.pathT || 0) - dt;
                if (!g.path || g.pathT <= 0 || Math.hypot((g.pathGX || 0) - goal.x, (g.pathGY || 0) - goal.y) > 160) {
                    g.pathT = 6;
                    g.pathGX = goal.x; g.pathGY = goal.y;
                    const pth = this.navFindPath({ radius: 10, category: 'zombie', faction: 'zombie' }, g.anchorX, g.anchorY, goal.x, goal.y, 5000);
                    g.path = pth && pth.length ? pth : null;
                    g.pathI = 0;
                }
                let wx = goal.x, wy = goal.y;
                if (g.path) {
                    while (g.pathI < g.path.length && Math.hypot(g.path[g.pathI][0] - g.anchorX, g.path[g.pathI][1] - g.anchorY) < 20) g.pathI++;
                    if (g.pathI < g.path.length) { wx = g.path[g.pathI][0]; wy = g.path[g.pathI][1]; }
                    else g.path = null;
                }
                const sdx = wx - g.anchorX, sdy = wy - g.anchorY;
                const sd = Math.max(1, Math.hypot(sdx, sdy));
                // turn gradually so the mass wheels around corners instead of snapping
                const want = Math.atan2(sdy, sdx);
                let dh = want - g.heading;
                while (dh > Math.PI) dh -= Math.PI * 2;
                while (dh < -Math.PI) dh += Math.PI * 2;
                g.heading += Math.max(-1.6 * dt, Math.min(1.6 * dt, dh));
                if (avgLag < 120 || forceMove) {   // V11.3: bounded wait (never while under fire)
                    const stepLen = Math.min(sd, g.speed * dt);
                    g.anchorX += (sdx / sd) * stepLen;
                    g.anchorY += (sdy / sd) * stepLen;
                }
            } else if (g.phase === 'assault' && th && th.id !== null && this.elapsedTime >= (g._retargetAt || 0)) {
                // V11.3: an assaulting horde whose objective is out of reach (e.g. walled in) keeps hunting the guns that
                // hit it: the attacker becomes the shared objective when it is nearer than the current one
                const attacker = this.getEntityById(th.id);
                if (attacker && attacker.faction === 'player' && !attacker.isAir && !attacker._removed && (attacker.category === 'building' || attacker.category === 'unit' || attacker.category === 'vehicle' || attacker.category === 'droid')) {
                    const dA = Math.hypot(attacker.x - g.anchorX, attacker.y - g.anchorY), dT = Math.hypot(tgt.x - g.anchorX, tgt.y - g.anchorY);
                    if (dA < dT * 0.85) { g.targetId = attacker.id; g._retargetAt = this.elapsedTime + HORDE_AI.retargetCooldown; }
                }
            }
        }
    }
});
