'use strict';
// Standard city maps: tile queries, map generation, starting infestation, depots, districts & reclamation
defineGameMethods({
    // ========================================================================
    // UPDATE 2: SURVIVOR POCKETS, ARMED OUTPOSTS, MERC TERRITORIES & INTEL
    // ========================================================================
    isSpawnableTile(c, r) { return this.isTileOpen(c, r); },

    isTileOpen(c, r) {
        return !!(this.blockedGrid[r] && this.blockedGrid[r][c] === false);
    },

    findOpenTileNear(c, r, maxRing = 3) {
        if (this.isTileOpen(c, r)) return { c, r };
        for (let ring = 1; ring <= maxRing; ring++) {
            for (let dr = -ring; dr <= ring; dr++) {
                for (let dc = -ring; dc <= ring; dc++) {
                    if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
                    if (this.isTileOpen(c + dc, r + dr)) return { c: c + dc, r: r + dr };
                }
            }
        }
        return null;
    },

    isSpotClearOfEntities(x, y, pad) {
        for (const e of this.entities) {
            if (e.category === 'zombie') continue;
            if (Math.hypot(e.x - x, e.y - y) < (e.radius || 10) + pad) return false;
        }
        return true;
    },

    // ========================================================================
    // NYC URBAN MAP GENERATION (AVENUES, BLOCKS, SKYSCRAPERS, INFRASTRUCTURE)
    // ========================================================================
    generateNYCMap() {
        // V11: everything comes from the active layout (classic 96x96 or the Manhattan-shaped island)
        const L = this.layout = STD_LAYOUTS[this.layoutId] || STD_LAYOUTS[DEFAULT_STD_LAYOUT];
        this.layoutId = L.id;
        this.terrain = [];
        this.blockedGrid = [];
        this.fog = [];
        this.cityStructures = [];
        this.cityProps = [];
        this.resetCityDestruction();   // V13: a fresh map starts intact (a save re-applies its damage afterwards)

        const avenues = L.avenues, streets = L.streets;
        const isAv = (c) => avenues.some(([a, b]) => c >= a && c <= b);
        const isSt = (r) => streets.some(([a, b]) => r >= a && r <= b);
        const isSidewalk = (c, r) => {
            if (isAv(c) || isSt(r)) return false;
            return avenues.some(([a, b]) => c === a - 1 || c === b + 1) ||
                   streets.some(([a, b]) => r === a - 1 || r === b + 1);
        };
        const inRect = (q, c, r) => c >= q.c1 && c <= q.c2 && r >= q.r1 && r <= q.r2;

        for (let r = 0; r < MAP_ROWS; r++) {
            const tRow = [];
            const bRow = [];
            const fRow = [];
            for (let c = 0; c < MAP_COLS; c++) {
                let tile = 'plaza';
                let blocked = false;
                if (L.tiles) {
                    // V11.1: the designed island comes with its tile classes prebuilt (water, quay, ring highway,
                    // streets, bridges, far shores, checkpoints)
                    const code = L.tiles[r * MAP_COLS + c];
                    tile = L.tileNames[code];
                    blocked = code === NYC_TILE.water || code === NYC_TILE.mainland || code === NYC_TILE.checkpoint;
                } else if (!L.land(c, r)) {
                    // Hudson River, East River & the Harbor
                    tile = 'water';
                    blocked = true;
                } else if (isAv(c) || isSt(r)) {
                    tile = 'road';
                } else if (isSidewalk(c, r)) {
                    tile = 'sidewalk';
                } else if (L.parks.some(p => inRect(p, c, r))) {
                    tile = 'park';                                            // Central Park
                } else if (inRect(L.lz.park, c, r)) {
                    tile = inRect(L.lz.plaza, c, r) ? 'plaza' : 'park';       // Battery Park LZ compound
                }
                tRow.push(tile);
                bRow.push(blocked);
                fRow.push(0);
            }
            this.terrain.push(tRow);
            this.blockedGrid.push(bRow);
            this.fog.push(fRow);
        }

        // The 6 Reclamation Districts
        this.districts = L.districts.map(d => Object.assign({ hivesAlive: 0, zombiesAlive: 0 }, d));

        // Update 5: map variant — district names
        const md = this.mapDef || MAP_DEFS.manhattan;
        if (md.districts) {
            this.districts.forEach(d => {
                const nm = md.districts[d.id];
                if (nm) { d.name = nm[0]; d.shortName = nm[1]; }
            });
        }

        // Populate City Blocks with Skyscrapers, Smaller Buildings, Abandoned Structures & Ruined Infrastructure
        const kc = L.lz.keepClear;
        const addBuildingBlock = (c, r, w, h, kind, label, wallCol, roofCol, heightPx) => {
            // Keep avenues, cross-streets, and Battery Park LZ HQ clear
            for (let rr = r; rr < r + h; rr++) {
                for (let cc = c; cc < c + w; cc++) {
                    if (rr < 2 || rr >= MAP_ROWS - 4 || cc < 4 || cc >= MAP_COLS - 4) return;
                    if (this.terrain[rr][cc] === 'road' || this.terrain[rr][cc] === 'water') return;
                    if (cc >= kc.c1 && cc <= kc.c2 && rr >= kc.r1 && rr <= kc.r2) return;
                }
            }
            for (let rr = r; rr < r + h; rr++) {
                for (let cc = c; cc < c + w; cc++) {
                    this.blockedGrid[rr][cc] = true;
                }
            }
            this.cityStructures.push({
                c, r, w, h,
                x: c * TILE_SIZE,
                y: r * TILE_SIZE,
                pxW: w * TILE_SIZE,
                pxH: h * TILE_SIZE,
                kind,
                label,
                wallCol,
                roofCol,
                heightPx
            });
        };

        // hand-placed landmark blocks (classic) or a procedurally filled grid (island)
        const blockCoords = L.blocks ? L.blocks.map(b => Object.assign({}, b)) : (L.cityBlocks ? this.generateNycBlocks(L, md) : this.generateIslandBlocks(L, md));

        // Update 5: map variant — skyline, building mix, palette and landmark names
        if (md.id !== 'manhattan') {
            blockCoords.forEach((b, i) => {
                if (md.kindMap && md.kindMap[b.kind] && i % 3 !== 2) b.kind = md.kindMap[b.kind];
                if (md.labels && md.labels[i]) b.label = md.labels[i];
                b.hPx = Math.max(8, Math.round(b.hPx * md.heightMult));
                if (md.wallMix) { b.wall = mixHex(b.wall, md.wallMix[0], md.wallMix[1]); b.roof = mixHex(b.roof, md.wallMix[0], md.wallMix[1] * 0.8); }
            });
        }

        blockCoords.forEach(b => addBuildingBlock(b.c, b.r, b.w, b.h, b.kind, b.label, b.wall, b.roof, b.hPx));

        // Destroyed Infrastructure & Rubble Choke Points (collapsed overpasses & cratered ruins)
        L.rubble.forEach(([c, r]) => {
            // V11.1: on the designed island rubble never lands on a road, bridge or quay (roads stay connected)
            if (L.tiles && (!['plaza', 'sidewalk', 'park'].includes((this.terrain[r] || [])[c]) || this.blockedGrid[r][c])) return;
            if (this.terrain[r] && this.terrain[r][c] && this.terrain[r][c] !== 'water') {
                this.terrain[r][c] = 'rubble';
                this.blockedGrid[r][c] = true;
            }
        });

        // Urban Street Props (Abandoned Yellow Taxis, NYPD Cruisers, Burnt Buses, Subway Entrances)
        L.props.forEach(p => {
            if (!L.land(p.c, p.r)) return;
            this.cityProps.push({ type: p.type, x: p.c * TILE_SIZE + (p.dx || 0), y: p.r * TILE_SIZE + (p.dy || 0), rot: p.rot || 0 });
        });

        // V14 (New Jersey Sector): the island's buildings, blocking decor and street props (nj-sector.js)
        if (L.nj) this.generateNjSector(L);

        // V11.1: structural validation before play (road network, bridges, HQ, reachability) — see nyc-map.js
        this.mapReport = L.tiles ? this.validateStandardMap() : null;
    },

    // V11: fills every city block of the island layout with 1-4 buildings (deterministic per city), keeping the
    // objectives (HQ compound, hives, depots, outposts, camps, shelters, crates) and the parks clear.
    generateIslandBlocks(L, md) {
        let seed = 0;
        for (const ch of String(md.id || 'manhattan')) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
        seed = seed || 7;
        const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        const reserved = [];
        reserved.push({ c: L.hq.c, r: L.hq.r, rad: 6 });
        reserved.push({ c: L.startDepot.c, r: L.startDepot.r, rad: 3 });
        L.depots.forEach(([c, r]) => reserved.push({ c, r, rad: 3 }));
        L.hives.forEach(h => reserved.push({ c: h.c, r: h.r, rad: 4 }));
        L.outposts.forEach(o => reserved.push({ c: o.c, r: o.r, rad: 4 }));
        L.camps.forEach(cp => reserved.push({ c: cp.c, r: cp.r, rad: 5 }));
        L.shelters.forEach(s => reserved.push({ c: s.c, r: s.r, rad: 2 }));
        L.crates.forEach(([c, r]) => reserved.push({ c, r, rad: 1 }));
        const isReserved = (c, r) => reserved.some(q => Math.max(Math.abs(q.c - c), Math.abs(q.r - r)) <= q.rad);
        const labels = CLASSIC_BLOCKS.map(b => b.label).concat(LANDMARK_NAMES);
        const colRanges = [], rowRanges = [];
        const av = L.avenues, st = L.streets;
        colRanges.push([2, av[0][0] - 2]);
        for (let i = 0; i < av.length - 1; i++) colRanges.push([av[i][1] + 2, av[i + 1][0] - 2]);
        colRanges.push([av[av.length - 1][1] + 2, L.cols - 3]);
        rowRanges.push([2, st[0][0] - 2]);
        for (let i = 0; i < st.length - 1; i++) rowRanges.push([st[i][1] + 2, st[i + 1][0] - 2]);
        rowRanges.push([st[st.length - 1][1] + 2, L.rows - 3]);
        const out = [];
        let li = 0;
        const free = (c, r) => this.terrain[r] && this.terrain[r][c] === 'plaza' && !isReserved(c, r);
        for (const [r0, r1] of rowRanges) {
            for (const [c0, c1] of colRanges) {
                const cw = c1 - c0 + 1, chh = r1 - r0 + 1;
                if (cw < 5 || chh < 4) continue;
                let open = 0;
                for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (free(c, r)) open++;
                if (open < 18) continue;
                const band = (r0 + r1) / 2 / L.rows;
                const kinds = band < 0.24 ? ['brownstone', 'office', 'brownstone', 'office']
                            : (band < 0.62 ? ['skyscraper', 'office', 'skyscraper', 'brownstone'] : ['skyscraper', 'office', 'warehouse', 'brownstone']);
                const want = 1 + Math.floor(rnd() * 2) + (cw * chh > 170 ? 1 : 0) + (cw * chh > 260 ? 1 : 0);
                const placed = [];
                for (let n = 0; n < want; n++) {
                    for (let t = 0; t < 14; t++) {
                        const w = 4 + Math.floor(rnd() * 3), h = 3 + Math.floor(rnd() * 3);
                        if (w > cw || h > chh) continue;
                        const c = c0 + Math.floor(rnd() * (cw - w + 1)), r = r0 + Math.floor(rnd() * (chh - h + 1));
                        let ok = true;
                        for (let rr = r; rr < r + h && ok; rr++) for (let cc = c; cc < c + w; cc++) if (!free(cc, rr)) { ok = false; break; }
                        if (!ok) continue;
                        if (placed.some(p => c < p.c + p.w + 1 && c + w + 1 > p.c && r < p.r + p.h + 1 && r + h + 1 > p.r)) continue;
                        const kind = kinds[Math.floor(rnd() * kinds.length)];
                        const pal = KIND_PALETTES[kind][Math.floor(rnd() * KIND_PALETTES[kind].length)];
                        const hPx = kind === 'skyscraper' ? 24 + Math.floor(rnd() * 11) : (kind === 'office' ? 12 + Math.floor(rnd() * 11) : (kind === 'brownstone' ? 9 + Math.floor(rnd() * 6) : 11 + Math.floor(rnd() * 4)));
                        const b = { c, r, w, h, kind, label: labels[li] || ('BLOCK ' + (li + 1)), wall: pal[0], roof: pal[1], hPx };
                        li++;
                        placed.push(b); out.push(b);
                        break;
                    }
                }
            }
        }
        return out;
    },

    populateCityInfestation() {
        // Place zombie packs occupying streets, intersections, alleys, and building courtyards (V11: from the layout)
        const streetPacks = (this.layout && this.layout.packs) || [
            // Financial District
            { c: 34, r: 75, count: 5, mix: ['walker', 'runner'] },
            { c: 48, r: 81, count: 6, mix: ['walker', 'walker', 'spitter'] },
            { c: 66, r: 86, count: 6, mix: ['walker', 'runner', 'brute'] },
            { c: 86, r: 76, count: 5, mix: ['walker', 'spitter'] },
            // SoHo & Greenwich Village
            { c: 22, r: 74, count: 5, mix: ['walker', 'runner'] },
            { c: 10, r: 62, count: 5, mix: ['walker', 'walker', 'spitter'] },
            { c: 27, r: 62, count: 6, mix: ['runner', 'walker'] },
            { c: 42, r: 63, count: 5, mix: ['walker', 'brute'] },
            // Lower East Side
            { c: 56, r: 74, count: 6, mix: ['walker', 'runner', 'spitter'] },
            { c: 67, r: 62, count: 6, mix: ['walker', 'walker', 'brute'] },
            { c: 86, r: 66, count: 5, mix: ['runner', 'spitter'] },
            // Midtown & Times Square
            { c: 27, r: 50, count: 7, mix: ['walker', 'runner', 'spitter'] },
            { c: 47, r: 46, count: 8, mix: ['walker', 'runner', 'brute'] },
            { c: 67, r: 48, count: 7, mix: ['walker', 'spitter', 'brute'] },
            { c: 27, r: 30, count: 8, mix: ['runner', 'runner', 'spitter'] },
            { c: 47, r: 28, count: 8, mix: ['walker', 'runner', 'brute'] },
            { c: 67, r: 28, count: 7, mix: ['walker', 'spitter', 'brute'] },
            // Central Park & Upper East Side
            { c: 34, r: 14, count: 7, mix: ['runner', 'spitter', 'brute'] },
            { c: 48, r: 16, count: 8, mix: ['walker', 'runner', 'brute'] },
            { c: 67, r: 12, count: 7, mix: ['spitter', 'brute', 'walker'] }
        ];

        streetPacks.forEach(pack => {
            // Update 4: packs are 4x larger (the rest of the 10x infestation is spread through the blocks)
            const total = Math.max(pack.count, Math.round(pack.count * 4 * Math.min(1, ZOMBIE_POP_MULT / 10)));
            for (let i = 0; i < total; i++) {
                const extra = i >= pack.count;
                const ang = (i / total) * Math.PI * 2 + Math.random() * 0.4;
                const dist = extra ? 30 + Math.random() * 100 : 16 + Math.random() * 44;
                const zx = pack.c * TILE_SIZE + Math.cos(ang) * dist;
                const zy = pack.r * TILE_SIZE + Math.sin(ang) * dist;
                const tc = Math.floor(zx / TILE_SIZE);
                const tr = Math.floor(zy / TILE_SIZE);
                if (extra && this.isInSpawnExclusion(zx, zy)) continue;
                if (this.blockedGrid[tr] && !this.blockedGrid[tr][tc]) {
                    const zType = this.strainType(pack.mix[i % pack.mix.length]);   // Infected strains: base strains only at the start
                    this.createZombie(zType, zx, zy, false);
                }
            }
        });
    },

    // Update 4: keep the extra infestation clear of the player's LZ and of bandit camps / survivor outposts
    isInSpawnExclusion(x, y) {
        const T = TILE_SIZE, L = this.layout || STD_LAYOUTS.classic;
        if (Math.hypot(x - L.hq.c * T, y - L.hq.r * T) < L.lzExclusionRadius) return true; // Battery Park LZ
        for (const p of L.camps.concat(L.outposts)) {
            if (Math.hypot(x - (p.c * T + 16), y - (p.r * T + 16)) < 650) return true;
        }
        for (const p of L.shelters) {
            if (Math.hypot(x - (p.c * T + 16), y - (p.r * T + 16)) < 110) return true;
        }
        // V14 (world update): mercenary fortresses / communities get the same breathing room as the old camps
        for (const m of this.mercCamps || []) if (this.isSettlement && this.isSettlement(m) && Math.hypot(x - m.x, y - m.y) < 650) return true;
        return false;
    },

    // Update 4: fill city blocks, plazas and parks with roaming infected clusters up to ~10x the original population
    populateDenseInfestation() {
        const T = TILE_SIZE;
        // V14 (world update): the 1.5x New York (2.25x the area) carries 25% more ambient infected — thinner per tile,
        // so the larger city is not a crowd, and the per-frame zombie budget stays close to the old map
        const target = Math.round(162 * ZOMBIE_POP_MULT * (this.layout && this.layout.scale > 1 ? 1.25 : 1));
        // V14 (New Jersey Sector): the island's own infected (populateNjSector) never count toward New York's target,
        // and the sampling budget grows with the larger world (New York is a smaller share of the map)
        const nj = !!(this.layout && this.layout.nj);
        let count = this.entities.filter(e => e.category === 'zombie' && !(nj && this.inNjSector(e.x, e.y, 1))).length;
        let attempts = 0;
        const maxAttempts = nj ? 12000 : 6000;
        while (count < target && attempts++ < maxAttempts) {
            const c = 5 + Math.floor(Math.random() * (MAP_COLS - 10));
            const r = 3 + Math.floor(Math.random() * (MAP_ROWS - 8));
            if (!this.isTileOpen(c, r)) continue;
            if (this.layout && this.layout.tiles && (!this.layout.land(c, r) || this.terrain[r][c] === 'bridge')) continue;   // V11.1: island streets only
            const cx = c * T + T / 2, cy = r * T + T / 2;
            if (this.isInSpawnExclusion(cx, cy)) continue;
            const dist = this.getDistrictAtWorld(cx, cy);
            if (!dist || dist.id === 'battery') continue;
            // Deeper (northern) districts hold nastier strains (V14 New Jersey Sector: measured in New York's own rows —
            // nyc4 adds NJ_SECTOR.dy rows north of it, the bands stay exactly where they were)
            const ny0 = this.layout && this.layout.nj ? NJ_SECTOR.dy : 0, nyR = MAP_ROWS - ny0, rr = r - ny0;
            const mix = rr < nyR * 0.23 ? { walker: 0.45, runner: 0.25, spitter: 0.15, brute: 0.15 }
                      : (rr < nyR * 0.6 ? { walker: 0.55, runner: 0.25, spitter: 0.13, brute: 0.07 }
                                : { walker: 0.65, runner: 0.25, spitter: 0.08, brute: 0.02 });
            const size = Math.min(target - count, 6 + Math.floor(Math.random() * 7));
            for (let i = 0; i < size; i++) {
                const zx = cx + (Math.random() - 0.5) * 120;
                const zy = cy + (Math.random() - 0.5) * 120;
                if (!this.isTileOpen(Math.floor(zx / T), Math.floor(zy / T))) continue;
                let roll = Math.random(), type = 'walker';
                for (const [t, w] of Object.entries(mix)) { roll -= w; if (roll <= 0) { type = t; break; } }
                this.createZombie(this.strainType(type), zx, zy, false);   // Infected strains
                count++;
            }
        }
    },

    createSupplyDepot(x, y, scrapRate, fuelRate) {
        const dep = {
            id: this.nextEntityId++,
            category: 'depot',
            faction: 'neutral',
            type: 'depot',
            name: 'Urban Supply Depot',
            x, y,
            radius: 28,
            scrapRate,
            fuelRate,
            claimedBy: null
        };
        this.entities.push(dep);
        return dep;
    },

    getDistrictAtWorld(wx, wy) {
        const c = Math.floor(wx / TILE_SIZE);
        const r = Math.floor(wy / TILE_SIZE);
        return this.districts.find(d => c >= d.c1 && c <= d.c2 && r >= d.r1 && r <= d.r2) || null;
    },

    updateDistrictStates(silent = false) {
        let changed = false;

        for (const d of this.districts) {
            const x1 = d.c1 * TILE_SIZE;
            const y1 = d.r1 * TILE_SIZE;
            const x2 = (d.c2 + 1) * TILE_SIZE;
            const y2 = (d.r2 + 1) * TILE_SIZE;

            let hivesAlive = 0;
            let zombiesAlive = 0;
            let playerUnitsInside = 0;
            let lastZombie = null;

            for (const ent of this.entities) {
                if (ent.x >= x1 && ent.x <= x2 && ent.y >= y1 && ent.y <= y2) {
                    if (ent.category === 'hive') hivesAlive++;
                    else if (ent.category === 'zombie' && !ent.attackHq) {
                        zombiesAlive++;
                        lastZombie = ent;
                    } else if (ent.faction === 'player') {
                        playerUnitsInside++;
                    }
                }
            }

            d.hivesAlive = hivesAlive;
            d.zombiesAlive = zombiesAlive;

            if (d.status !== 'reclaimed') {
                if (hivesAlive === 0 && zombiesAlive === 0) {
                    d.status = 'reclaimed';
                    changed = true;
                    if (!silent) {
                        { const hq = this.resHq(); this.depositIncome(hq ? hq.x : (x1 + x2) / 2, hq ? hq.y : (y1 + y2) / 2, d.rewardScrap, d.rewardFuel); }   // V13: reward into storage
                        const cx = (x1 + x2) / 2;
                        const cy = (y1 + y2) / 2;
                        this.particles.push({
                            x: cx, y: cy, radius: 24, expandRate: 340,
                            color: '#3fb950', life: 0.9, maxLife: 0.9, global: true
                        });
                        sfx.playRadioAck('liberate');
                        this.showRadio(`🗽 DISTRICT RECLAIMED: ${d.name.toUpperCase()} SECURED! (+${d.rewardScrap} SCRAP, +${d.rewardFuel} FUEL)`);
                    }
                } else {
                    const newStatus = (playerUnitsInside > 0 || hivesAlive === 0) ? 'contested' : 'infested';
                    if (d.status !== newStatus) {
                        d.status = newStatus;
                        changed = true;
                    }
                    // If all hives in district are dead and <= 2 zombies remain while player troops are inside, highlight stragglers
                    if (hivesAlive === 0 && zombiesAlive > 0 && zombiesAlive <= 2 && playerUnitsInside > 0 && lastZombie) {
                        const tc = Math.floor(lastZombie.x / TILE_SIZE);
                        const tr = Math.floor(lastZombie.y / TILE_SIZE);
                        if (this.fog[tr] && this.fog[tr][tc] !== undefined) this.fog[tr][tc] = 2;
                        if (Math.random() < 0.25) {
                            this.pings.push({ x: lastZombie.x, y: lastZombie.y, color: '#ffa657', life: 0.7 });
                        }
                    }
                }
            }
        }

        if (changed && this.selectedIds.size === 0) {
            this.updateSelectionUI();
        }
    }
});
