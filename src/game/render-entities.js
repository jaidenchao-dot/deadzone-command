'use strict';
// Per-entity drawing, health bars, logistics & infection markers, sprite keys
// Update 10.1: sprite-local track bands / tyre positions used for the rolling animation (facing +X)
const VEHICLE_TRACK_ART = {
    abrams: { x: 3, w: 48, yTop: 1, yBot: 27, th: 6 }, bradley: { x: 3, w: 42, yTop: 1, yBot: 26, th: 5 },
    flameapc: { x: 3, w: 38, yTop: 1, yBot: 26, th: 5 }, trackedsupply: { x: 2, w: 42, yTop: 1, yBot: 24, th: 5 }
};
const VEHICLE_WHEEL_ART = {
    humvee: { xs: [7, 25], yTop: 1, yBot: 23, h: 4 }, mrap: { xs: [7, 18, 29], yTop: 1, yBot: 25, h: 4 }, stryker: { xs: [6, 15, 26, 35], yTop: 1, yBot: 25, h: 4 },
    rockettruck: { xs: [6, 16, 36], yTop: 1, yBot: 25, h: 4 }, supplytruck: { xs: [6, 17, 28], yTop: 1, yBot: 21, h: 4 }, heavysupply: { xs: [6, 22, 40], yTop: 1, yBot: 25, h: 4 },
    civ_sedan: { xs: [6, 24], yTop: 1, yBot: 17, h: 4 }, civ_pickup: { xs: [7, 27], yTop: 1, yBot: 19, h: 4 }, civ_van: { xs: [8, 31], yTop: 1, yBot: 21, h: 4 }
};
// Update 10.1: visual gun recoil (render-only, no effect on the simulation). After each shot the gun slides back fast
// ("kick", eased out so it decelerates into the buffer) and then returns at the slower counter-recoil rate ("ret",
// smoothstep — no snap at either end). dist = travel in px; clipX = sprite-local x of the mount's face on the gun layer
// (whatever slides behind it disappears into the mantlet / cradle). Timing runs on the sim clock, so it pauses with it.
const RECOIL_PROFILES = {
    abrams:    { dist: 5,   kick: 0.05, ret: 0.45, clipX: 39 },   // 120mm smoothbore: long throw, slow hydraulic return
    bradley:   { dist: 3,   kick: 0.03, ret: 0.20, clipX: 28 },   // 25mm Bushmaster
    humvee:    { dist: 1.5, kick: 0.02, ret: 0.09, clipX: 22 },   // M2 .50 cal on the ring mount
    mrap:      { dist: 1.5, kick: 0.02, ret: 0.09, clipX: 16 },   // RWS gun
    stryker:   { dist: 1.5, kick: 0.02, ret: 0.09, clipX: 18 },   // RWS gun
    turret:    { dist: 2,   kick: 0.02, ret: 0.10 },              // 7.62 defence turret (ground or wall-mounted, procedural barrel)
    turret_normal:  { dist: 2.5, kick: 0.02, ret: 0.12 },         // V11.7 specializations: heavy sentry gun
    turret_minigun: { dist: 0.8, kick: 0.01, ret: 0.05 },         //   rotary gun: tiny buzz, the barrels spin instead
    turret_sniper:  { dist: 4.5, kick: 0.03, ret: 0.40 },         //   precision rifle: long, slow counter-recoil
    turret_laser:   { dist: 0,   kick: 0.01, ret: 0.01 },         //   laser: no recoil (lens glow only)
    artillery: { dist: 7,   kick: 0.09, ret: 1.00 },              // 155mm howitzer: barrel runs back through the shield, creeps forward again
    tower:     { dist: 1.5, kick: 0.02, ret: 0.09 }               // bandit watchtower LMG
};
defineGameMethods({
    // Rearward displacement (px, >= 0) of a gun `prof` for the time since `ent` last fired (ent.recoilAt, sim clock)
    recoilOffset(ent, prof) {
        if (!prof || ent.recoilAt === undefined || ent.recoilAt === null) return 0;
        const t = this.elapsedTime - ent.recoilAt;
        if (!(t >= 0) || t >= prof.kick + prof.ret) return 0;
        if (t < prof.kick) return prof.dist * Math.sin((t / prof.kick) * Math.PI / 2);
        const u = (t - prof.kick) / prof.ret;
        return prof.dist * (1 - u * u * (3 - 2 * u));
    },

    renderEntity(ctx, ent) {
        if (ent.railFlat || ent.category === 'traincar') return;   // V14: drawn by the railway passes (rail-render.js)
        const isSelected = this.selectedIds.has(ent.id);

        if (isSelected) {
            ctx.strokeStyle = ent.faction === 'player' ? '#3fb950' :
                              ((ent.faction === 'zombie' || ent.faction === 'merc') ? '#f85149' :
                              ((ent.faction === 'survivor' || ent.category === 'shelter') ? '#56d4dd' : '#f2cc60'));
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(ent.x, ent.y, ent.radius + 5, 0, Math.PI * 2);
            ctx.stroke();
        }

        if (ent.category === 'depot') {
            ctx.drawImage((ent.rich && SpriteBank.depot_oil_rich) || SpriteBank.depot_node, ent.x - 32, ent.y - 32);   // V14 (New Jersey Sector): rich Oil deposit
            if (!ent.claimedBy) {
                ctx.font = 'bold 13px VT323, monospace';
                ctx.fillStyle = '#f2cc60';
                ctx.fillText(`+${ent.scrapRate}S/+${ent.fuelRate}F`, ent.x - 24, ent.y - 35);
            }
            return;
        }

        if (ent.category === 'crate') {
            ctx.drawImage(SpriteBank.crate, ent.x - 12, ent.y - 12);
            return;
        }
        if (ent.category === 'resdrop') { this.renderResDrop(ctx, ent); return; }   // V13 (resource storage): salvaged Scrap & Oil

        // V11: a special item lying on the ground (live or remembered under fog)
        if (ent.category === 'item') {
            this.renderGroundItem(ctx, ent, isSelected);
            return;
        }

        // ===== Update 2: Survivor shelters, outposts, survivors & mercenaries =====
        if (ent.category === 'shelter') {
            ctx.drawImage(ent.opened ? SpriteBank.shelter_open : SpriteBank.shelter_locked, ent.x - 16, ent.y - 16);
            if (!ent.opened) {
                ctx.font = 'bold 12px VT323, monospace';
                ctx.fillStyle = '#56d4dd';
                ctx.fillText('LOCKED SHELTER', ent.x - 30, ent.y - 22);
                if (ent.unlockProgress > 0) {
                    this.renderHealthBar(ctx, ent.x, ent.y + 20, 30, ent.unlockProgress, ent.unlockTime, '#56d4dd');
                }
            }
            return;
        }

        if (ent.category === 'fort') {
            if (ent.relay) { this.drawRelayTower(ctx, ent, isSelected); return; }   // Contracts: the federal relay tower
            if (ent.type === 'fwall') {   // V14 (world update): survivor compound wall run (sandbag / scrap panels)
                const m = this.foreignWallMask(ent);
                const set = ent.kind === 'scrap' ? SpriteBank.fwall_scrap : SpriteBank.fwall_sandbag;
                ctx.drawImage(set[m] || set[10], ent.x - 16, ent.y - 16);
            } else ctx.drawImage(SpriteBank.fort_barricade, ent.x - 16, ent.y - 16);
            if (ent.hp < ent.maxHp || isSelected) {
                this.renderHealthBar(ctx, ent.x, ent.y - 20, 24, ent.hp, ent.maxHp, '#56d4dd');
            }
            return;
        }

        if (ent.category === 'mercstruct') {
            if (ent.samSite) { this.drawSamSite(ctx, ent, isSelected); return; }   // V14 (New Jersey Sector)
            if (ent.type === 'mwall') {   // V14 (world update): the wall art in mercenary paint (tier 3 = armoured plating)
                const m = this.foreignWallMask(ent), t3 = (ent.tier || 0) >= 3;
                const spr = m === 0 ? (t3 ? SpriteBank.mwall_lone_v_t3 : SpriteBank.mwall_lone_v) : (t3 ? SpriteBank.mwall_mask_t3[m] : SpriteBank.mwall_mask[m]);
                if (spr) ctx.drawImage(spr, ent.x - spr.width / 2, ent.y - spr.height / 2);
                if (ent.hp < ent.maxHp || isSelected) this.renderHealthBar(ctx, ent.x, ent.y - 20, 24, ent.hp, ent.maxHp, '#ffa657');
                return;
            }
            const spr = (ent.open && SpriteBank['mstruct_' + ent.type + '_open']) || SpriteBank['mstruct_' + ent.type];   // V14 (prisoners): an opened pen
            if (spr) ctx.drawImage(spr, ent.x - spr.width / 2, ent.y - spr.height / 2);
            if (ent.type === 'mpen' && (ent.hp < ent.maxHp || isSelected)) this.renderHealthBar(ctx, ent.x, ent.y - 36, 40, ent.hp, ent.maxHp, '#ffa657');
            if (ent.type === 'tower' || ent.type === 'mturret') {
                ctx.save();
                ctx.translate(ent.x, ent.y);
                ctx.rotate(ent.angle);
                const trec = this.recoilOffset(ent, RECOIL_PROFILES.tower);   // Update 10.1: LMG recoil
                ctx.fillStyle = '#161b22';
                ctx.fillRect(-trec, -2, 18, 4);
                if (ent.muzzleFlash > 0) {
                    ctx.fillStyle = '#ffd166';
                    ctx.beginPath();
                    ctx.arc(20 - trec, 0, 4, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
            }
            if (ent.type === 'bunker') {
                ctx.font = 'bold 13px VT323, monospace';
                ctx.fillStyle = '#ffa657';
                ctx.fillText('BANDIT STRONGHOLD', ent.x - 38, ent.y - ent.radius - 12);
            }
            if (ent.type === 'mbarracks') {   // V14 (world update)
                const camp = this.mercCamps.find(c => c.id === ent.campId);
                const lbl = camp && camp.variant === 'community' ? 'MERC COMMUNITY' : 'MERC FORTRESS';
                ctx.font = 'bold 13px VT323, monospace';
                ctx.fillStyle = '#ffa657';
                ctx.fillText(lbl, ent.x - lbl.length * 3, ent.y - ent.radius - 12);
            }
            if (ent.hp < ent.maxHp || isSelected || ent.type === 'bunker' || ent.type === 'mbarracks') {
                const w = ent.type === 'bunker' || ent.type === 'mbarracks' ? 60 : (ent.type === 'tower' ? 36 : 24);
                this.renderHealthBar(ctx, ent.x, ent.y - ent.radius - 6, w, ent.hp, ent.maxHp, '#ffa657');
            }
            return;
        }

        if (ent.vtype) {   // V14 (world update): a mercenary armoured car — the vehicle art + its turret, rust faction marks
            const spr = SpriteBank['veh_' + ent.vtype], tSpr = SpriteBank['veh_' + ent.vtype + '_turret'];
            ctx.save();
            ctx.translate(ent.x, ent.y);
            ctx.rotate(ent.angle);
            if (spr) { ctx.drawImage(spr, -spr.width / 2, -spr.height / 2); this.drawVehicleMotion(ctx, ent, spr); }
            ctx.fillStyle = 'rgba(160, 40, 28, 0.55)';
            ctx.fillRect(-6, -3, 12, 6);
            if (tSpr) {
                const piv = TURRET_PIVOTS[ent.vtype] || { dx: 0, dy: 0 };
                ctx.translate(piv.dx, piv.dy);
                ctx.rotate((ent.turretAngle !== undefined ? ent.turretAngle : ent.angle) - ent.angle);
                ctx.drawImage(tSpr, -tSpr.width / 2, -tSpr.height / 2);
                if (ent.muzzleFlash > 0) {
                    const ml = (VEHICLE_DEFS[ent.vtype] && VEHICLE_DEFS[ent.vtype].muzzle) || 14;
                    ctx.fillStyle = '#ffd166';
                    ctx.beginPath(); ctx.arc(ml + 2, 0, 4, 0, Math.PI * 2); ctx.fill();
                }
            }
            ctx.restore();
            if (ent.hp < ent.maxHp || isSelected) this.renderHealthBar(ctx, ent.x, ent.y - ent.radius - 6, 32, ent.hp, ent.maxHp, '#ffa657');
            return;
        }

        if (ent.category === 'droid') { this.renderDroid(ctx, ent, isSelected); return; }   // owner request (V15): droid-patrol.js

        if (ent.category === 'merc' || ent.category === 'survivor') {
            ctx.save();
            ctx.translate(ent.x, ent.y);
            ctx.rotate(ent.angle);
            this.drawInfantry(ctx, ent, ent.category === 'merc' ? 'merc_' + ent.type : this.getSurvivorSpriteKey(ent));   // Update 10.1: animated
            ctx.restore();

            if (ent.category === 'survivor' && ent.state !== 'follow') {
                // Bobbing cyan marker: "rescue me"
                const bob = Math.sin(performance.now() * 0.006 + ent.id) * 2;
                ctx.fillStyle = '#56d4dd';
                ctx.beginPath();
                ctx.moveTo(ent.x - 4, ent.y - 22 + bob);
                ctx.lineTo(ent.x + 4, ent.y - 22 + bob);
                ctx.lineTo(ent.x, ent.y - 16 + bob);
                ctx.closePath();
                ctx.fill();
            }
            if (ent.hp < ent.maxHp || isSelected) {
                this.renderHealthBar(ctx, ent.x, ent.y - 15, 20, ent.hp, ent.maxHp, ent.category === 'merc' ? '#ffa657' : '#56d4dd');
            }
            if (ent.infected) this.renderInfectionMarker(ctx, ent);
            return;
        }

        if (ent.category === 'hive' && (ent.biomass || ent.biomassNode)) { this.drawBiomassHive(ctx, ent); return; }   // Story (biomass)
        if (ent.category === 'hive') {
            const pulse = 1 + Math.sin(performance.now() * 0.005 + ent.id) * 0.04;
            const spr = SpriteBank[ent.type] || SpriteBank.hive_subway;
            ctx.save();
            ctx.translate(ent.x, ent.y);
            ctx.scale(pulse, pulse);
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            ctx.restore();

            ctx.font = 'bold 13px VT323, monospace';
            ctx.fillStyle = '#ff7b72';
            ctx.fillText(ent.name.toUpperCase(), ent.x - 42, ent.y - ent.radius - 12);
            this.renderHealthBar(ctx, ent.x, ent.y - ent.radius - 8, 60, ent.hp, ent.maxHp, '#f85149');
            return;
        }

        if (ent.category === 'building') {
            const pxSize = ent.size * TILE_SIZE;
            // the 2x1 Station Manager (owner request after the Formation System Revamp) is the one non-square structure:
            // pxW x pxH is its real footprint (= pxSize x pxSize for everything else)
            const pxExt = this.bldHalfExt(ent), pxW = pxExt.hx * 2, pxH = pxExt.hy * 2;
            const mounted = ent.type === 'turret' && ent.mountedOn;   // Update 10: wall-mounted turret sits above its wall
            // V11.3: a mounted turret is centred on its wall section's mount point (the same geometry for horizontal,
            // vertical and upgraded sections — no fixed 9 px offset that only suited one orientation); its elevation is
            // shown by a drop shadow and a small lift, not by sliding it off the wall
            const mp = mounted ? this.turretMountPoint(ent) : null;
            const lift = mounted ? mp.lift : 0;
            if (mounted) {
                ctx.fillStyle = 'rgba(0,0,0,0.35)';
                ctx.beginPath(); ctx.ellipse(mp.x + 1, mp.y + 3, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
            }
            // Update 10.1: the structure's art is drawn by one closure so a blueprint can show it as a ghost that
            // fills in from the ground up as engineers work (see drawBlueprint)
            const drawBody = () => {
                if (ent.type === 'gate' && ent.railGate) {
                    this.drawTrainGate(ctx, ent);   // V14
                } else if (ent.type === 'gate') {
                    ctx.save();
                    ctx.translate(ent.x, ent.y);
                    ctx.rotate((ent.rotation || 0) * (Math.PI / 2));
                    // V11.3: a tier-3 gate draws the armoured set (matches the tier-3 walls); lower tiers keep the original art
                    const t3 = (ent.tier || 0) >= 3 && SpriteBank.bld_gate_closed_t3;
                    const gSpr = ent.isOpen ? (t3 ? SpriteBank.bld_gate_open_t3 : SpriteBank.bld_gate_open) : (t3 ? SpriteBank.bld_gate_closed_t3 : SpriteBank.bld_gate_closed);
                    ctx.drawImage(gSpr, -16, -16);
                    ctx.restore();
                } else if (ent.type === 'wall') {
                    // Update 10: connected wall pieces (corners / junctions / ladders follow the neighbour mask)
                    const m = this.wallMask(ent);
                    // V11.2: tier 3 draws the armoured plating set (same keys / masks / footprint); tiers 0-2 the original art
                    const t3 = (ent.tier || 0) >= 3 && SpriteBank.wall_mask_t3;
                    const spr = ent.ruined ? this.ruinWallSprite(ent, m) : (m === 0 ? (this.wallOrientation(ent) === 'v' ? (t3 ? SpriteBank.wall_lone_v_t3 : SpriteBank.wall_lone_v) : (t3 ? SpriteBank.wall_lone_h_t3 : SpriteBank.wall_lone_h)) : (t3 ? SpriteBank.wall_mask_t3[m] : SpriteBank.wall_mask[m]));   // V14 (world update): broken sections
                    ctx.drawImage(spr, ent.x - 16, ent.y - 16);
                } else if (ent.type === 'watchtower') {
                    const spr = SpriteBank.bld_watchtower;
                    ctx.drawImage(spr, ent.x - 16, ent.y - 32);
                } else if (ent.type === 'stationmgr' && ent.fw) {
                    // 2x1 Station Manager: the 64x32 art turned so its loading edge faces the platform
                    ctx.save();
                    ctx.translate(ent.x, ent.y);
                    ctx.rotate(this.stationMgrArtAngle(ent));
                    ctx.drawImage(SpriteBank.bld_stationmgr_h, -32, -16);
                    ctx.restore();
                } else {
                    // V11.7: a specialized turret stands on its own mount art (same 32x32 footprint)
                    const spr = (ent.type === 'turret' && ent.spec && SpriteBank['bld_turret_' + ent.spec]) || (ent.type === 'storage' && SpriteBank[this.storageSpriteKey(ent)]) || (ent.type === 'supplydepot' && SpriteBank[this.supplyDepotSpriteKey(ent)]) || (ent.type === 'collector' && ent.oilRig && SpriteBank.bld_oilrig) || (ent.type === 'stationmgr' && SpriteBank.bld_stationmgr_2x2) || SpriteBank['bld_' + ent.type];   // (a 2x2 manager from an older save)   // V13 (resource storage): depot tier art   // V14 (New Jersey Sector): Oil Rig
                    if (spr) {
                        ctx.save();
                        ctx.translate(mounted ? mp.x : ent.x, (mounted ? mp.y : ent.y) - lift);
                        if (mounted) {
                            // steel firing platform bolted onto the wall top (centred on the section like the gun)
                            ctx.fillStyle = '#30363d';
                            ctx.fillRect(-13, -13, 26, 26);
                            ctx.fillStyle = '#484f58';
                            ctx.fillRect(-11, -11, 22, 22);
                        }
                        if (ent.rotation && ent.type !== 'turret' && ent.type !== 'artillery') {
                            ctx.rotate(ent.rotation * (Math.PI / 2));
                        }
                        ctx.drawImage(spr, -pxSize / 2, -pxSize / 2, pxSize, pxSize);
                        ctx.restore();
                    }
                }
            };
            if (ent.underConstruction) this.drawBlueprint(ctx, ent, pxW, drawBody, pxH);
            else if (ent.ruined) { drawBody(); if (ent.type !== 'wall') this.drawRuinOverlay(ctx, ent, pxW, pxH); }   // V14 (world update): ruins of the old base (no idle animation)
            else { drawBody(); this.renderBuildingIdle(ctx, ent, pxSize, mounted, mp, lift); }   // V11.7: ambient idle animation
            // Update 10.1: the launcher shows an empty tube while the next cruise missile is being armed
            if (ent.type === 'silo' && !ent.underConstruction && ent.missileCooldown > 0) {
                ctx.fillStyle = '#161b22';
                ctx.fillRect(ent.x - 32 + 18, ent.y - 32 + 22, 28, 3);
                ctx.fillStyle = (Math.floor(performance.now() / 400) % 2) ? '#f85149' : '#5a1e1e';
                ctx.fillRect(ent.x - 32 + 11, ent.y - 32 + 49, 2, 2);
            }

            if (ent.type === 'airbase' && !ent.underConstruction) this.renderAirbaseStorage(ctx, ent);
            if (ent.type === 'medictent' && !ent.underConstruction) {
                const R = ent.healRadius || BUILDING_DEFS.medictent.healRadius;
                if (this.selectedIds.has(ent.id) || this.buildPlacementType === 'medictent') {
                    ctx.strokeStyle = 'rgba(255, 123, 114, 0.55)';
                    ctx.setLineDash([8, 6]);
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(ent.x, ent.y, R, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.fillStyle = 'rgba(255, 123, 114, 0.05)';
                    ctx.fill();
                }
                // V11.3: a treatment link to every patient in a bed (the tent treats several at once)
                const pts = Array.isArray(ent.healTargetIds) && ent.healTargetIds.length ? ent.healTargetIds : (ent.healTargetId ? [ent.healTargetId] : []);
                for (const pid of pts) {
                    const pt = this.getEntityById(pid);
                    if (!pt) continue;
                    const pulse = 0.5 + Math.sin(performance.now() * 0.01 + pid) * 0.5;
                    ctx.strokeStyle = `rgba(255, 123, 114, ${0.3 + pulse * 0.4})`;
                    ctx.lineWidth = 2;
                    ctx.setLineDash([3, 4]);
                    ctx.beginPath();
                    ctx.moveTo(ent.x, ent.y);
                    ctx.lineTo(pt.x, pt.y);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.fillStyle = '#e6edf3';
                    ctx.fillRect(pt.x - 4, pt.y - 25, 9, 9);
                    ctx.fillStyle = '#da3633';
                    ctx.fillRect(pt.x - 1, pt.y - 24, 3, 7);
                    ctx.fillRect(pt.x - 3, pt.y - 22, 7, 3);
                }
                if ((ent.tier || 0) > 0 || isSelected) {
                    ctx.font = 'bold 12px VT323, monospace'; ctx.fillStyle = '#ff7b72';
                    const ms = this.medicTentSpec(ent);
                    ctx.fillText(`${pts.length}/${ms.slots} BEDS${ms.tier ? ` · T${ms.tier}` : ''}`, ent.x - 26, ent.y - pxSize / 2 - 10);
                }
            }
            if (ent.type === 'turret' || ent.type === 'artillery') {
                ctx.save();
                ctx.translate(mounted ? mp.x : ent.x, (mounted ? mp.y : ent.y) - lift);
                ctx.rotate(ent.angle);
                if (ent.underConstruction) ctx.globalAlpha = 0.35;
                // Update 10.1: detailed guns with smooth recoil (fast kick back, slow counter-recoil — RECOIL_PROFILES)
                const arty = ent.type === 'artillery';
                const spec = arty ? this.artillerySpec(ent) : null;
                const dual = !!(spec && spec.dual);
                const tSpec = arty ? null : this.turretSpec(ent);   // V11.7
                const rec = dual ? 0 : -this.recoilOffset(ent, RECOIL_PROFILES[tSpec ? 'turret_' + ent.spec : ent.type]);
                if (tSpec) {
                    this.drawSpecTurretGun(ctx, ent, tSpec, rec);   // V11.7: Normal / Minigun / Sniper / Laser guns (own flashes)
                } else if (arty && dual) {
                    // V11.3: TWIN-BARREL mount (tier 2) — one wider shield, two 155mm barrels side by side, each with its OWN
                    // recoil (the barrel that fired slides back through the shield while the other stays put) and its own
                    // muzzle flash; both turn with the mount
                    ctx.fillStyle = '#3a3f46'; ctx.fillRect(-7, -13, 12, 26);           // wide gun shield
                    ctx.fillStyle = '#4a525c'; ctx.fillRect(-6, -12, 10, 1); ctx.fillRect(-6, 11, 10, 1);
                    ctx.fillStyle = '#5a626c'; ctx.fillRect(-6, -1, 10, 2);              // centre rib
                    const rb = Array.isArray(ent.recoilAtB) ? ent.recoilAtB : [null, null];
                    for (let b = 0; b < 2; b++) {
                        const oy = b === 0 ? -5 : 5;
                        const rk = -this.recoilOffset({ recoilAt: rb[b] }, RECOIL_PROFILES.artillery);
                        ctx.fillStyle = '#161b22'; ctx.fillRect(rk, oy - 3, 28, 6);        // barrel
                        ctx.fillStyle = '#2d333b'; ctx.fillRect(rk, oy - 3, 28, 2);
                        ctx.fillStyle = '#1c2128'; ctx.fillRect(rk + 22, oy - 4, 6, 8);    // muzzle brake
                        ctx.fillStyle = '#30363d'; ctx.fillRect(rk + 23, oy - 3, 4, 6);
                        if (ent.muzzleFlash > 0 && (ent.flashBarrel || 0) === b) {
                            ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(30 + rk, oy, 6, 0, Math.PI * 2); ctx.fill();
                            ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(30 + rk, oy, 3, 0, Math.PI * 2); ctx.fill();
                        }
                    }
                    ctx.fillStyle = '#d29922'; ctx.fillRect(-6, -11, 2, 2); ctx.fillRect(-6, 9, 2, 2);   // tier marks
                } else if (arty) {
                    ctx.fillStyle = '#3a3f46'; ctx.fillRect(-6, -9, 10, 18);            // gun shield
                    ctx.fillStyle = '#4a525c'; ctx.fillRect(-5, -8, 8, 1);
                    ctx.fillStyle = '#161b22'; ctx.fillRect(rec, -4, 28, 8);            // 155mm barrel
                    ctx.fillStyle = '#2d333b'; ctx.fillRect(rec, -4, 28, 2);
                    ctx.fillStyle = '#1c2128'; ctx.fillRect(rec + 22, -5, 6, 10);       // muzzle brake
                    ctx.fillStyle = '#30363d'; ctx.fillRect(rec + 23, -4, 4, 8);
                    if (spec && spec.tier >= 1) { ctx.fillStyle = '#d29922'; ctx.fillRect(-5, -7, 2, 2); }   // V11.3: fire-control upgrade mark
                } else {
                    ctx.fillStyle = '#30363d'; ctx.fillRect(-4, -4, 8, 8);              // cradle
                    ctx.fillStyle = '#161b22'; ctx.fillRect(rec, -2, 16, 4);            // 7.62mm barrel
                    ctx.fillStyle = '#3a414a'; ctx.fillRect(rec, -2, 16, 1);
                    ctx.fillStyle = '#1c2128'; ctx.fillRect(rec + 13, -3, 3, 6);        // flash hider
                }
                if (ent.muzzleFlash > 0 && !dual && !tSpec) {
                    ctx.fillStyle = '#ffd166';
                    ctx.beginPath();
                    ctx.arc((arty ? 30 : 18) + rec, 0, arty ? 6 : 4, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#fff3c4';
                    ctx.beginPath();
                    ctx.arc((arty ? 30 : 18) + rec, 0, arty ? 3 : 2, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
                // Update 10: belt reload indicator
                if (ent.reloading > 0 && !ent.underConstruction && this.overlayOn('reload')) this.renderReloadBar(ctx, ent.x, ent.y - lift - pxSize / 2 - 12, 22, ent.reloading, ent.reloadTime, isSelected);
            }

            if (ent.type === 'collector') {
                ctx.font = 'bold 14px VT323, monospace';
                ctx.fillStyle = '#f2cc60';
                ctx.fillText(`LVL ${ent.level}`, ent.x - 14, ent.y - pxSize / 2 - 10);
            }

            if (ent.rallyPoint && isSelected) {
                ctx.strokeStyle = '#3fb950';
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.moveTo(ent.x, ent.y);
                ctx.lineTo(ent.rallyPoint.x, ent.rallyPoint.y);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.fillStyle = '#3fb950';
                ctx.fillRect(ent.rallyPoint.x - 4, ent.rallyPoint.y - 4, 8, 8);
            }

            ctx.globalAlpha = 1.0;
            // Update 4: scaffolding frame + construction progress bar
            // Update 10: blueprints — foundation outline in cyan while untouched, worker count, "awaiting engineer"
            if (ent.underConstruction) {
                const half = pxH / 2, hw = pxW / 2;
                const pct = ent.buildProgress / ent.buildTime;
                const workers = ent.workerCount || 0;
                ctx.strokeStyle = workers > 0 ? '#d29922' : (pct > 0 ? '#a08a4a' : '#56d4dd');
                ctx.lineWidth = 2;
                ctx.setLineDash([5, 4]);
                ctx.strokeRect(ent.x - hw + 1, ent.y - half + 1, pxW - 2, pxH - 2);
                ctx.setLineDash([]);
                ctx.strokeStyle = workers > 0 ? 'rgba(210, 153, 34, 0.55)' : 'rgba(86, 212, 221, 0.35)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(ent.x - hw, ent.y - half); ctx.lineTo(ent.x + hw, ent.y + half);
                ctx.moveTo(ent.x + hw, ent.y - half); ctx.lineTo(ent.x - hw, ent.y + half);
                ctx.stroke();
                if (pct === 0 && pxSize >= 64) {
                    // surveyed foundation pegs
                    ctx.fillStyle = '#56d4dd';
                    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => ctx.fillRect(ent.x + sx * (half - 6) - 2, ent.y + sy * (half - 6) - 2, 4, 4));
                }
                const bw = Math.max(28, pxSize * 0.8);
                ctx.fillStyle = '#0d1117';
                ctx.fillRect(ent.x - bw / 2 - 1, ent.y + half + 3, bw + 2, 6);
                ctx.fillStyle = workers > 0 ? '#f2cc60' : '#8b949e';
                ctx.fillRect(ent.x - bw / 2, ent.y + half + 4, bw * pct, 4);
                if (ent.size >= 2 || isSelected) {
                    ctx.font = 'bold 12px VT323, monospace';
                    ctx.fillStyle = workers > 0 ? '#f2cc60' : '#56d4dd';
                    const txt = workers > 0 ? `BUILDING ${Math.floor(pct * 100)}% · ${workers} ENG` : (pct > 0 ? `PAUSED ${Math.floor(pct * 100)}% · NEEDS ENGINEER` : 'BLUEPRINT · AWAITING ENGINEER');
                    ctx.fillText(txt, ent.x - txt.length * 2.6, ent.y + half + 20);
                }
            }

            // V13 fix: structure marked for dismantling — orange outline, take-down progress, crew size
            if (ent.dismantle && !ent.underConstruction) {
                const half = pxH / 2;
                const pct = ent.dismantle.t > 0 ? Math.min(1, (ent.dismantle.p || 0) / ent.dismantle.t) : 0;
                const workers = ent.dWorkerCount || 0;
                ctx.strokeStyle = workers > 0 ? '#ffa657' : '#b0703a';
                ctx.lineWidth = 2;
                ctx.setLineDash([3, 4]);
                ctx.strokeRect(ent.x - pxW / 2 + 1, ent.y - half + 1, pxW - 2, pxH - 2);
                ctx.setLineDash([]);
                const bw = Math.max(28, pxSize * 0.8);
                ctx.fillStyle = '#0d1117';
                ctx.fillRect(ent.x - bw / 2 - 1, ent.y + half + 3, bw + 2, 6);
                ctx.fillStyle = workers > 0 ? '#ffa657' : '#8b949e';
                ctx.fillRect(ent.x - bw / 2, ent.y + half + 4, bw * pct, 4);
                if (ent.size >= 2 || isSelected) {
                    ctx.font = 'bold 12px VT323, monospace';
                    ctx.fillStyle = workers > 0 ? '#ffa657' : '#d29922';
                    const txt = workers > 0 ? `DISMANTLING ${Math.floor(pct * 100)}% · ${workers} ENG` : `DISMANTLE ${Math.floor(pct * 100)}% · NEEDS ENGINEER`;
                    ctx.fillText(txt, ent.x - txt.length * 2.6, ent.y + half + 20);
                }
            }

            if (ent.hp < ent.maxHp || isSelected) {
                this.renderHealthBar(ctx, ent.x, ent.y - pxH / 2 - 6, Math.max(26, pxW * 0.75), ent.hp, ent.maxHp, '#3fb950');
            }
            return;
        }

        if (ent.category === 'unit' && ent.hoistTimer > 0) {
            // Update 6: winched up on a rope to a hovering helicopter
            const k = 1 - ent.hoistTimer / HOIST_TIME;
            const hx = ent.hoistFromX, hy = ent.hoistFromY;
            const sx = ent.hoistStartX !== undefined ? ent.hoistStartX : ent.x, sy = ent.hoistStartY !== undefined ? ent.hoistStartY : ent.y;
            const ux = sx + (hx - sx) * k, uy = sy + (hy - sy) * k;
            ctx.strokeStyle = 'rgba(201, 209, 217, 0.85)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(hx, hy);
            ctx.lineTo(ux, uy);
            ctx.stroke();
            ctx.save();
            ctx.translate(ux, uy);
            ctx.scale(1 - 0.3 * k, 1 - 0.3 * k);
            const hs = SpriteBank[this.getUnitSpriteKey(ent)] || SpriteBank['unit_' + ent.type];
            if (hs) ctx.drawImage(hs, -12, -12);
            ctx.restore();
            return;
        }

        if (ent.category === 'unit' && ent.rappelTimer > 0) {
            // Update 5: fast-rope descent from a hovering helicopter
            const k = 1 - ent.rappelTimer / 1.0;
            const hx = ent.rappelFromX, hy = ent.rappelFromY;
            const ux = hx + (ent.x - hx) * k, uy = hy + (ent.y - hy) * k;
            ctx.strokeStyle = 'rgba(201, 209, 217, 0.85)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(hx, hy);
            ctx.lineTo(ux, uy);
            ctx.stroke();
            ctx.save();
            ctx.translate(ux, uy);
            ctx.scale(0.75 + 0.25 * k, 0.75 + 0.25 * k);
            const rs = SpriteBank[this.getUnitSpriteKey(ent)] || SpriteBank['unit_' + ent.type];
            if (rs) ctx.drawImage(rs, -12, -12);
            ctx.restore();
            return;
        }

        if (ent.category === 'unit') {
            // Update 10: soldiers on a wall (or climbing one) are drawn raised, with a drop shadow on the ground
            let lift = 0;
            if (ent.onWall) lift = 7;
            if (ent.climbT > 0 && ent.climbTo && ent.climbFrom) {
                const total = ent.climbTotal || CLIMB_TIME;
                const k = 1 - ent.climbT / total;
                lift = ent.onWall ? 7 * k : 7 * (1 - k);
            }
            if (lift > 0.5) {
                ctx.fillStyle = 'rgba(0,0,0,0.3)';
                ctx.beginPath();
                ctx.ellipse(ent.x + 1, ent.y + 2, 8, 3.5, 0, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.save();
            ctx.translate(ent.x, ent.y - lift);
            ctx.rotate(ent.angle);
            this.drawInfantry(ctx, ent, SpriteBank[this.getUnitSpriteKey(ent)] ? this.getUnitSpriteKey(ent) : 'unit_' + ent.type);   // Update 10.1: walking / reloading / recoil animation
            ctx.restore();

            // Update 10: engineer at work — sparks toward the site
            // V13 fix: + engineers dismantling a structure (orange sparks)
            if ((ent.building && ent.state === 'build') || (ent.dismantling && ent.state === 'dismantle')) {
                const b = this.getEntityById(ent.targetId);
                if (b) {
                    const dm = ent.state === 'dismantle';
                    ctx.strokeStyle = (Math.floor(performance.now() / 110) % 2) ? (dm ? '#ffa657' : '#f2cc60') : (dm ? '#ff7b42' : '#ffd166');
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    ctx.moveTo(ent.x, ent.y);
                    ctx.lineTo(b.x + (Math.random() - 0.5) * b.radius, b.y + (Math.random() - 0.5) * b.radius);
                    ctx.stroke();
                }
            }

            if ((ent.hp < ent.maxHp || isSelected) && this.overlayOn('health')) {   // OVERLAYS ▾ (owner request, V15)
                // V13: the bigger HAVOC suit carries its bars higher and wider
                this.renderHealthBar(ctx, ent.x, ent.y - (ent.havoc ? 22 : 16) - lift, ent.havoc ? 28 : 22, ent.hp, ent.maxHp, ent.isSurvivor ? '#56d4dd' : '#3fb950');
            }
            if (ent.havoc) this.renderHavocBars(ctx, ent, lift, isSelected);   // V13: belt shield bar, shield impact, medic links, stimulant marker
            this.renderVetMorale(ctx, ent, lift, isSelected);   // Veterancy & morale: rank badge (selected) + panic / shaken marker
            if (ent.type === 'riot') this.renderRiotFatigue(ctx, ent, lift, isSelected);   // owner request (V15): fatigue meter
            if (ent.type === 'commander' || ent.havoc === 'commander') this.renderCommanderAura(ctx, ent, isSelected);   // + the HAVOC Commander (owner request, V15 additions)   // owner request (V15): Field Commander aura ring / RALLY ring
            if (ent.reloading > 0 && this.overlayOn('reload')) this.renderReloadBar(ctx, ent.x, ent.y - 21 - lift, 22, ent.reloading, ent.reloadTime, isSelected);
            // Update 4: medic healing link & mechanic repair link
            if (ent.type === 'medic' && ent.healTargetId) {
                const pt = this.getEntityById(ent.healTargetId);
                if (pt) {
                    const pulse = 0.5 + Math.sin(performance.now() * 0.01) * 0.5;
                    ctx.strokeStyle = `rgba(126, 231, 135, ${0.35 + pulse * 0.4})`;
                    ctx.lineWidth = 2;
                    ctx.setLineDash([3, 3]);
                    ctx.beginPath();
                    ctx.moveTo(ent.x, ent.y);
                    ctx.lineTo(pt.x, pt.y);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.fillStyle = '#7ee787';
                    ctx.fillRect(pt.x - 1, pt.y - 22, 3, 7);
                    ctx.fillRect(pt.x - 3, pt.y - 20, 7, 3);
                }
            }
            if (ent.type === 'mechanic' && ent.state === 'repair' && ent.repairing) {
                const tg = this.getEntityById(ent.targetId);
                if (tg) {
                    ctx.strokeStyle = (Math.floor(performance.now() / 90) % 2) ? '#58a6ff' : '#a5d6ff';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.moveTo(ent.x, ent.y);
                    ctx.lineTo(tg.x + (Math.random() - 0.5) * 8, tg.y + (Math.random() - 0.5) * 8);
                    ctx.stroke();
                    ctx.font = 'bold 12px VT323, monospace';
                    ctx.fillStyle = '#79c0ff';
                    ctx.fillText(`REPAIRING ${Math.floor((tg.hp / tg.maxHp) * 100)}%`, tg.x - 30, tg.y + (tg.radius || 16) + 14);
                }
            }

            // Update 3: Combat Medic treatment pips / recharge bar
            if (ent.treatMax && (isSelected || ent.treatCharges < ent.treatMax)) {
                if (ent.treatCharges > 0) {
                    for (let i = 0; i < ent.treatMax; i++) {
                        ctx.fillStyle = i < ent.treatCharges ? '#7ee787' : '#30363d';
                        ctx.fillRect(ent.x - 11 + i * 4, ent.y + 13, 3, 3);
                    }
                } else {
                    const pct = 1 - ent.treatCooldown / UNIT_DEFS.medic.treatCooldown;
                    ctx.fillStyle = '#0d1117';
                    ctx.fillRect(ent.x - 12, ent.y + 12, 24, 5);
                    ctx.fillStyle = '#d29922';
                    ctx.fillRect(ent.x - 11, ent.y + 13, 22 * Math.max(0, Math.min(1, pct)), 3);
                }
            }
            if (ent.infected) this.renderInfectionMarker(ctx, ent);
            this.renderItemIndicators(ctx, ent, lift);   // V11: special item / radio operator markers
            this.renderLogisticsMarkers(ctx, ent, isSelected);
            return;
        }

        if (ent.category === 'vehicle') {
            ctx.save();
            ctx.translate(ent.x, ent.y);
            // Update 5: altitude (landing/takeoff) drives shadow offset & sprite scale
            const alt = ent.canFly ? (ent.altitude !== undefined ? ent.altitude : 1) : 0;
            if (alt > 0.02 && ent.type === 'strikejet') this.drawStrikeJetShadow(ctx, ent, alt);   // Strike Aircraft: aircraft-shaped ground shadow
            else if (alt > 0.02) {
                // owner request (V15): the aircraft's own silhouette (+ the faint rotor discs) instead of an oval
                const sh = spriteShadow(SpriteBank['veh_' + ent.type]);
                ctx.save();
                ctx.translate(6 * alt, 18 * alt); ctx.rotate(ent.angle);
                ctx.globalAlpha = 0.34;
                if (sh) ctx.drawImage(sh, -sh.width * 0.45, -sh.height * 0.45, sh.width * 0.9, sh.height * 0.9);
                if (ent.hasRotor) { ctx.globalAlpha = 0.10; ctx.fillStyle = '#05070b'; for (const o of ent.twinRotor ? [-16, 16] : [0]) { ctx.beginPath(); ctx.arc(o, 0, 22, 0, Math.PI * 2); ctx.fill(); } }
                ctx.restore();
            }
            ctx.rotate(ent.angle);
            const sc = ent.canFly ? 0.86 + 0.14 * alt : 1;
            if (sc !== 1) ctx.scale(sc, sc);
            // Update 10: aircraft attitude — planes bank (wings foreshorten), helicopters pitch & roll subtly
            if (ent.canFly && alt > 0.02) {
                const bank = Math.max(-1, Math.min(1, ent.bank || 0));
                const pitch = Math.max(0, Math.min(1, ent.tiltF || 0));
                const plane = PLANE_TYPES.has(ent.type);
                ctx.scale(plane ? 1 : 1 - 0.07 * pitch, plane ? 1 - 0.3 * Math.abs(bank) : 1 - 0.14 * Math.abs(bank));
                ctx.translate(0, (plane ? 5 : 3) * bank);
            }
            const spr = ent.type === 'mortar' ? this.mortarSprite(ent) : SpriteBank['veh_' + ent.type];   // towed mortar: travel / deployed art
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            this.drawVehicleMotion(ctx, ent, spr);   // Update 10.1: tracks / tyres roll while driving
            if (ent.type === 'mortar') this.drawMortarDetail(ctx, ent);   // towed mortar: the tube (points at the target, recoils)
            if (ent.type === 'strikejet') this.drawStrikeJetDetail(ctx, ent, alt);   // Strike Aircraft: engine heat, gun smoke
            if (ent.type === 'humvee') this.drawHumveeWindows(ctx, ent);   // Humvee crew update: side windows (up / down) & window gunners
            // Update 10: independent turret layer (tanks, IFV, roof guns, flame turret, rocket launcher)
            const tSpr = SpriteBank['veh_' + ent.type + '_turret'];
            if (tSpr && ent.turretAngle !== undefined && ent.turretAngle !== null) {
                const piv = TURRET_PIVOTS[ent.type] || { dx: 0, dy: 0 };
                ctx.save();
                ctx.translate(piv.dx, piv.dy);
                ctx.rotate(ent.turretAngle - ent.angle);
                // Update 10.1: gun recoil — the mount stays put while the gun layer slides back into it (clipped at the
                // mantlet face) and eases forward again; at rest the complete turret sprite is drawn as before
                const prof = RECOIL_PROFILES[ent.type], gunSpr = SpriteBank['veh_' + ent.type + '_gun'];
                const rec = prof && gunSpr ? this.recoilOffset(ent, prof) : 0;
                if (rec > 0.01) {
                    ctx.drawImage(SpriteBank['veh_' + ent.type + '_turretBody'], -tSpr.width / 2, -tSpr.height / 2);
                    ctx.save();
                    ctx.beginPath(); ctx.rect(prof.clipX - tSpr.width / 2, -tSpr.height / 2, tSpr.width, tSpr.height); ctx.clip();
                    ctx.drawImage(gunSpr, -tSpr.width / 2 - rec, -tSpr.height / 2);
                    ctx.restore();
                } else {
                    ctx.drawImage(tSpr, -tSpr.width / 2, -tSpr.height / 2);
                }
                if (ent.type === 'humvee') this.drawHumveeGunner(ctx, ent);   // Humvee crew update: the soldier manning the .50 cal
                if (ent.muzzleFlash > 0) {
                    const ml = (VEHICLE_DEFS[ent.type] && VEHICLE_DEFS[ent.type].muzzle) || 14;
                    ctx.fillStyle = '#ffd166';
                    ctx.beginPath();
                    ctx.arc(ml + 2 - rec, 0, ent.weapon === 'cannon' ? 6 : 4, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
            }

            if (ent.hasRotor) this.drawRotor(ctx, ent, alt);   // Update 10.1: blurred rotor disc + blades
            ctx.restore();

            if (ent.capacity > 0 && (ent.passengers.length > 0 || isSelected)) {
                ctx.font = 'bold 13px VT323, monospace';
                ctx.fillStyle = '#f2cc60';
                ctx.fillText(`${this.passengerLoad(ent)}/${ent.capacity}`, ent.x - 10, ent.y - ent.radius - 11);   // Update 10.1 fix: seats, same as the panel
            }

            if ((ent.hp < ent.maxHp || isSelected) && this.overlayOn('health')) {   // OVERLAYS ▾ (owner request, V15)
                this.renderHealthBar(ctx, ent.x, ent.y - ent.radius - 6, 36, ent.hp, ent.maxHp, '#3fb950');
            }
            if (isSelected && ent.faction === 'player') this.renderVetMorale(ctx, ent, ent.capacity > 0 ? 8 : 0, isSelected);   // owner request (V15 additions): vehicle rank badge
            if (ent.reloading > 0 && !ent.supply && this.overlayOn('reload')) this.renderReloadBar(ctx, ent.x, ent.y - ent.radius - 11, 36, ent.reloading, ent.reloadTime, isSelected, ent.magSingle);
            // Update 10: supply hand-overs in progress (thin links from the truck to each recipient)
            if (ent.supply && ent.jobs && ent.jobs.length) {
                for (const j of ent.jobs) {
                    const t = this.getEntityById(j.id);
                    if (!t) continue;
                    const f = Math.min(1, j.t / j.dur);
                    if (isSelected) {
                        ctx.strokeStyle = 'rgba(242, 204, 96, 0.5)';
                        ctx.setLineDash([3, 4]);
                        ctx.lineWidth = 1.5;
                        ctx.beginPath(); ctx.moveTo(ent.x, ent.y); ctx.lineTo(t.x, t.y); ctx.stroke();
                        ctx.setLineDash([]);
                    }
                    const by = t.y + (t.radius || 10) + 14;
                    ctx.fillStyle = '#0d1117';
                    ctx.fillRect(t.x - 11, by, 22, 4);
                    ctx.fillStyle = '#f2cc60';
                    ctx.fillRect(t.x - 10, by + 1, 20 * f, 2);
                }
            }
            this.renderItemIndicators(ctx, ent, 0);   // V11
            this.renderLogisticsMarkers(ctx, ent, isSelected);
            return;
        }

        if (ent.category === 'zombie') {
            if (ent.type === 'alpha') this.renderAlphaAura(ctx, ent);   // V15
            ctx.save();
            ctx.translate(ent.x, ent.y - (ent._pileLift || 0));   // V15: zombies piling under a helicopter stand on each other
            if (ent.dig || ent.emergeT > 0) {   // V15: a Burrower sinking into / climbing out of the ground
                const k = ent.dig ? 1 - 0.55 * Math.min(1, ent.dig.t / BURROW.dig) : 1 - 0.6 * Math.min(1, ent.emergeT / BURROW.emerge);
                ctx.beginPath(); ctx.ellipse(0, 0, 40, 40, 0, 0, Math.PI * 2); ctx.scale(k, k);
            }
            ctx.rotate(ent.angle);
            this.drawZombie(ctx, ent);   // Update 10.1: palette variants, shambling legs, sway & attack lunge
            ctx.restore();

            if (ent.hp < ent.maxHp || isSelected) {
                this.renderHealthBar(ctx, ent.x, ent.y - ent.radius - 6, Math.max(20, ent.radius * 2), ent.hp, ent.maxHp, '#f85149');
            }
            if (ent.type === 'alpha') this.renderAlphaMark(ctx, ent);   // V15
        }
    },

    // Update 5: food bar / ammo / fuel warnings drawn under player units & vehicles
    renderLogisticsMarkers(ctx, ent, isSelected) {
        if (ent.faction !== 'player') return;
        const by = ent.y + (ent.radius || 10) + 6;
        if (ent.food !== undefined && (isSelected || ent.food < 30)) {
            ctx.fillStyle = '#0d1117';
            ctx.fillRect(ent.x - 12, by + 8, 24, 4);
            ctx.fillStyle = ent.food <= 0 ? '#f85149' : (ent.food < 25 ? '#ffa657' : '#d29922');
            ctx.fillRect(ent.x - 11, by + 9, 22 * Math.max(0.05, ent.food / 100), 2);
        }
        if (ent.fuelMax && (isSelected || ent.fuel / ent.fuelMax < 0.25)) {
            const w = Math.max(24, ent.radius * 1.6);
            ctx.fillStyle = '#0d1117';
            ctx.fillRect(ent.x - w / 2 - 1, by, w + 2, 4);
            ctx.fillStyle = ent.fuel <= 0 ? '#f85149' : '#58a6ff';
            ctx.fillRect(ent.x - w / 2, by + 1, w * (ent.fuel / ent.fuelMax), 2);
        }
        const warn = [];
        if (ent.type === 'fooddelivery' && (isSelected || ent.fd && ent.fd.job)) {
            ctx.font = 'bold 11px VT323, monospace';
            ctx.fillStyle = '#f2cc60';
            ctx.fillText(`🍖 ${ent.foodCargo || 0}`, ent.x - 10, by + 22);
        }
        if (ent.ammoType && this.settings.ammo && !this.hasAmmo(ent)) warn.push('NO AMMO');
        else if (ent.ammoMax && this.settings.ammo && this.ammoFraction(ent) < 0.2) warn.push('LOW AMMO');
        if (ent.fuelMax && ent.fuel <= 0 && this.settings.fuel) warn.push('NO FUEL');
        if (ent.food !== undefined && ent.food <= 0 && this.settings.hunger) warn.push('STARVING');
        if (warn.length) {
            ctx.font = 'bold 11px VT323, monospace';
            ctx.fillStyle = warn[0] === 'LOW AMMO' ? '#ffa657' : '#f85149';
            ctx.fillText(warn.join(' · '), ent.x - warn.join(' · ').length * 2.2, by + 22);
        }
    },

    getUnitSpriteKey(ent) {
        if (ent.type === 'surv_civilian') return 'unit_surv_civilian' + (ent.variant || 0);
        if (ent.hazmat && SpriteBank['unit_hz_' + ent.type]) return 'unit_hz_' + ent.type;   // Fabrication update: Hazmat Squad suit
        if (ent.type === 'riot' && ent.riotMode === 'baton') return 'unit_riot_baton';   // owner request (V15): SHIELD & BATON
        return 'unit_' + ent.type;
    },

    // ===================================================================================================
    // Update 10.1: animation helpers (render-only — nothing here touches simulation state)
    // ===================================================================================================
    animPhase(ent) {
        return performance.now() * (0.004 + (ent.speed || 90) * 0.00005) + (ent.id || 0) * 0.7;
    },

    isAnimMoving(ent) {
        if (this.paused) return false;
        if (ent.category === 'zombie') return ent._mvFrame === this.frameStamp;
        return (ent._fs || 0) > 4 || Math.hypot(ent.kbx || 0, ent.kby || 0) > 20;
    },

    // Soldier / bandit / survivor in sprite space (origin = body centre, facing +X): walking boots under a
    // leg-less body, a small stride bob, recoil when firing and a magazine swap while reloading.
    drawInfantry(ctx, ent, key) {
        if (ent.type === 'riot' && this.drawRiotTrooper(ctx, ent)) return;   // owner request (V15): shield & swinging baton
        if (ent.havoc && this.drawHavocMarine(ctx, ent)) return;   // V13: 36 px mechanized suit, heavy stride, per-hand weapon effects
        const full = SpriteBank[key], body = SpriteBank[key + '_body'];
        const anim = (this.cam.zoom || 1) >= 0.7;
        const moving = anim && this.isAnimMoving(ent);
        const recoil = ent.muzzleFlash > 0 ? -1.5 * Math.min(1, ent.muzzleFlash / 0.06) : 0;
        if (moving && body) {
            const ph = this.animPhase(ent);
            const sw = Math.sin(ph) * 3.5;
            ctx.fillStyle = SOLDIER_BOOT.color;
            ctx.fillRect(-12 + SOLDIER_BOOT.x + sw, -12 + SOLDIER_BOOT.y1, 3, 3);
            ctx.fillRect(-12 + SOLDIER_BOOT.x - sw, -12 + SOLDIER_BOOT.y2, 3, 3);
            ctx.save();
            ctx.translate(Math.sin(ph * 2) * 0.6 + recoil, 0);
            ctx.drawImage(body, -12, -12);
            ctx.restore();
        } else if (full) {
            if (recoil) { ctx.save(); ctx.translate(recoil, 0); ctx.drawImage(full, -12, -12); ctx.restore(); }
            else ctx.drawImage(full, -12, -12);
        }
        if (anim && ent.reloading > 0 && ent.reloadTime) {
            const k = 1 - ent.reloading / ent.reloadTime;
            const off = Math.sin(k * Math.PI) * 4;
            ctx.fillStyle = '#1c2128';
            ctx.fillRect(2, 4 + off, 2, 3);          // magazine drops out and goes back in
        }
        if (ent.muzzleFlash > 0) {
            ctx.fillStyle = '#ffd166';
            ctx.beginPath(); ctx.arc(14, 2, 4, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#fff3c4';
            ctx.beginPath(); ctx.arc(14, 2, 2, 0, Math.PI * 2); ctx.fill();
        }
    },

    // Zombie in sprite space: palette variant, uneven shambling feet, body sway and a short lunge on each attack
    drawZombie(ctx, ent) {
        const vs = SpriteBank.zombieVariants && SpriteBank.zombieVariants[ent.type];
        const v = vs ? vs[(ent.variant || 0) % vs.length] : null;
        const full = v ? v.full : SpriteBank['zombie_' + ent.type];
        if (!full) return;
        const body = v ? v.body : null;
        const w = full.width, h = full.height;
        const anim = (this.cam.zoom || 1) >= 0.7;
        const moving = anim && this.isAnimMoving(ent);
        const feet = SpriteBank.zombieFeet && SpriteBank.zombieFeet[ent.type];
        const lunge = ent.attackT > 0 ? Math.sin(Math.min(1, ent.attackT / 0.22) * Math.PI) * 4 : 0;
        if (moving && body && feet) {
            const ph = this.animPhase(ent);
            const s1 = Math.sin(ph) * 3, s2 = Math.sin(ph + 2.4) * 2.6;    // uneven shamble
            const fs = feet.big ? 5 : 3;
            ctx.fillStyle = feet.color;
            ctx.fillRect(-w / 2 + feet.x + s1, -h / 2 + feet.y1, fs, fs);
            ctx.fillRect(-w / 2 + feet.x - s2, -h / 2 + feet.y2, fs, fs);
            ctx.save();
            ctx.rotate(Math.sin(ph) * 0.07);
            ctx.translate(lunge + Math.sin(ph * 2) * 0.5, 0);
            ctx.drawImage(body, -w / 2, -h / 2);
            ctx.restore();
        } else if (lunge) {
            ctx.save(); ctx.translate(lunge, 0); ctx.drawImage(full, -w / 2, -h / 2); ctx.restore();
        } else {
            ctx.drawImage(full, -w / 2, -h / 2);
        }
    },

    // Rolling tread blocks over the track bands / tyres while the vehicle drives (odometer-driven, so it matches speed)
    drawVehicleMotion(ctx, ent, spr) {
        if ((this.cam.zoom || 1) < 0.7 || this.paused || !((ent._fs || 0) > 3)) return;
        const off = 3 - Math.floor((ent._odo || 0) % 4);
        const x0 = -spr.width / 2, y0 = -spr.height / 2;
        ctx.fillStyle = 'rgba(8, 10, 14, 0.6)';
        const t = VEHICLE_TRACK_ART[ent.type];
        if (t) {
            for (const y of [t.yTop, t.yBot]) for (let x = t.x + 2 + off; x < t.x + t.w - 2; x += 4) ctx.fillRect(x0 + x, y0 + y + 1, 1, t.th - 2);
            return;
        }
        const wh = VEHICLE_WHEEL_ART[ent.type];
        if (wh) for (const wx of wh.xs) { ctx.fillRect(x0 + wx + 1 + (off % 4), y0 + wh.yTop + 1, 1, wh.h - 2); ctx.fillRect(x0 + wx + 1 + (off % 4), y0 + wh.yBot + 1, 1, wh.h - 2); }
    },

    // Helicopter rotors (owner request, V15): narrow dark blades with yellow tip caps, each trailing its motion blur; three
    // per rotor and counter-rotating on the Chinooks, four on the others; the Apache carries its radar dome on the mast.
    drawRotor(ctx, ent, alt) {
        const twin = !!ent.twinRotor, n = twin ? 3 : 4, R = twin ? 22 : 26, flying = alt > 0.02;
        for (const o of twin ? [-18, 18] : [0]) {
            const dir = o > 0 ? -1 : 1;
            ctx.save();
            ctx.translate(o, 0);
            if (flying) {
                ctx.fillStyle = 'rgba(200, 208, 214, 0.07)';
                ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
            }
            ctx.rotate(flying ? dir * (ent.rotorAngle || 0) : 0.6 + (o > 0 ? 0.5 : 0));
            for (let b = 0; b < n; b++) {
                ctx.rotate(Math.PI * 2 / n);
                if (flying) for (const [w, al] of [[0.55, 0.07], [0.28, 0.12]]) {
                    ctx.fillStyle = `rgba(190, 198, 204, ${al})`;
                    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, dir > 0 ? -w : 0, dir > 0 ? 0 : w); ctx.closePath(); ctx.fill();
                }
                ctx.fillStyle = flying ? 'rgba(28, 31, 33, 0.72)' : '#24282a';
                ctx.fillRect(2, -0.6, 5, 1.2); ctx.fillRect(6, -1.1, R - 6, 2.2);
                ctx.fillStyle = flying ? 'rgba(120, 128, 132, 0.45)' : '#5a6063';
                ctx.fillRect(6, -1.1, R - 8, 0.7);
                ctx.fillStyle = flying ? 'rgba(214, 176, 82, 0.6)' : '#b8963f';
                ctx.fillRect(R - 2, -1.1, 2, 2.2);
            }
            const dome = ent.type === 'apache';
            ctx.fillStyle = '#16191b'; ctx.beginPath(); ctx.arc(0, 0, dome ? 4 : 2.8, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = dome ? '#5a6148' : '#565c5f'; ctx.beginPath(); ctx.arc(0, 0, dome ? 3.1 : 1.6, 0, Math.PI * 2); ctx.fill();
            if (dome) { ctx.fillStyle = '#7d8565'; ctx.beginPath(); ctx.arc(0, 0, 1.5, 0, Math.PI * 2); ctx.fill(); }
            ctx.restore();
        }
    },

    // Blueprint stages: a cyan-tinted ghost of the finished structure that fills in from the ground up as
    // construction progresses, with scaffold poles & braces while work is under way.
    // (pxH: the footprint height when it differs from the width — the 2x1 Station Manager)
    drawBlueprint(ctx, ent, pxSize, drawBody, pxH = pxSize) {
        const pct = Math.max(0, Math.min(1, ent.buildTime ? ent.buildProgress / ent.buildTime : 1));
        const half = pxSize / 2;
        const tall = ent.type === 'watchtower';
        const top = tall ? ent.y - 32 : ent.y - pxH / 2, hgt = tall ? 48 : pxH;
        ctx.save(); ctx.globalAlpha = 0.3; drawBody(); ctx.restore();
        ctx.fillStyle = 'rgba(86, 212, 221, 0.10)';
        ctx.fillRect(ent.x - half, ent.y - pxH / 2, pxSize, pxH);
        if (pct > 0) {
            ctx.save();
            ctx.beginPath(); ctx.rect(ent.x - half - 6, top + hgt * (1 - pct), pxSize + 12, hgt * pct + 2); ctx.clip();
            drawBody();
            ctx.restore();
            ctx.fillStyle = 'rgba(210, 153, 34, 0.8)';
            ctx.fillRect(ent.x - half, Math.round(top + hgt * (1 - pct)), pxSize, 1);
        }
        if (pct > 0 && pct < 1) {
            ctx.strokeStyle = 'rgba(139, 148, 158, 0.7)'; ctx.lineWidth = 1;
            const n = Math.max(2, Math.round(pxSize / 32) + 1);
            ctx.beginPath();
            for (let i = 0; i < n; i++) { const px = Math.round(ent.x - half + 3 + (pxSize - 6) * i / (n - 1)) + 0.5; ctx.moveTo(px, top + 2); ctx.lineTo(px, top + hgt - 2); }
            ctx.moveTo(ent.x - half + 3, top + 2); ctx.lineTo(ent.x + half - 3, top + hgt - 2);
            ctx.moveTo(ent.x + half - 3, top + 2); ctx.lineTo(ent.x - half + 3, top + hgt - 2);
            ctx.stroke();
        }
    },

    // Update 3: pulsing green biohazard ring + countdown bar on infected humans
    renderInfectionMarker(ctx, ent) {
        const t = performance.now() * 0.008;
        const pulse = 0.5 + Math.sin(t + ent.id) * 0.5;
        ctx.strokeStyle = `rgba(166, 226, 46, ${0.45 + pulse * 0.5})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ent.x, ent.y, ent.radius + 4 + pulse * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = 'bold 14px VT323, monospace';
        ctx.fillStyle = '#a6e22e';
        ctx.fillText('☣', ent.x + ent.radius - 2, ent.y - ent.radius - 2);
        const pct = Math.max(0, Math.min(1, ent.infectionTimer / INFECTION_TIME));
        ctx.fillStyle = '#0d1117';
        ctx.fillRect(ent.x - 12, ent.y + 17, 24, 4);
        ctx.fillStyle = pct > 0.35 ? '#a6e22e' : '#f85149';
        ctx.fillRect(ent.x - 11, ent.y + 18, 22 * pct, 2);
    },

    getSurvivorSpriteKey(ent) {
        return ent.type === 'civilian' ? 'surv_civilian' + (ent.variant || 0) : 'surv_' + ent.type;
    },

    // Update 10: small amber reload indicator (bar for everyone; label only on the selected unit)
    renderReloadBar(ctx, cx, y, width, left, total, isSelected, single = false) {
        const pct = total > 0 ? Math.max(0, Math.min(1, 1 - left / total)) : 1;
        ctx.fillStyle = '#0d1117';
        ctx.fillRect(cx - width / 2 - 1, y - 1, width + 2, 4);
        ctx.fillStyle = '#ffa657';
        ctx.fillRect(cx - width / 2, y, width * pct, 2);
        if (isSelected) {
            ctx.font = 'bold 11px VT323, monospace';
            ctx.fillStyle = '#ffa657';
            ctx.fillText(single ? 'LOADING' : 'RELOADING', cx - 22, y - 3);
        }
    },

    renderHealthBar(ctx, cx, y, width, hp, maxHp, color) {
        const pct = Math.max(0, Math.min(1, hp / maxHp));
        ctx.fillStyle = '#0d1117';
        ctx.fillRect(cx - width / 2 - 1, y - 1, width + 2, 5);
        ctx.fillStyle = color;
        ctx.fillRect(cx - width / 2, y, width * pct, 3);
    }
});
