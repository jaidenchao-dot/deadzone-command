'use strict';
// V14 (world update): visible passengers on Unit Transport Modules. Render-only — seats, capacity, boarding and
// unloading rules are rail-ops.js's, unchanged. Infantry ride seated in two rows (HAVOC Marines bigger, they take two
// seats), a carried vehicle stands in the middle of the flatbed; everything is drawn in the car's own frame so it turns
// with the car. Boarding: a short ghost of the soldier stepping onto the car (the real unit is already a passenger —
// never two); unloading: the real unit slides from the car to its spot over RAIL_PAX.stepTime s.

const RAIL_PAX = { stepTime: 0.45, inf: 0.5, havoc: 0.62 };

defineGameMethods({
    railPaxKey(p) {
        if (p.havoc) return SpriteBank['unit_havoc_' + p.havoc] ? 'unit_havoc_' + p.havoc : 'unit_rifleman';
        const k = this.getUnitSpriteKey ? this.getUnitSpriteKey(p) : null;
        return k && SpriteBank[k] ? k : ('unit_' + p.type);
    },
    // seat layout in the car frame (car sprite 32 x 22 facing +X): returns [{ p, x, y, s, veh }]
    railPaxLayout(car) {
        const out = [];
        const list = car.passengers || [];
        const veh = list.find(p => p.category === 'vehicle');
        let slots;
        if (veh) {
            out.push({ p: veh, x: -3, y: 0, veh: true });
            slots = [[11, -5], [11, 5], [-13, -6], [-13, 6], [13, 0], [-14, 0]];
        } else {
            slots = [];
            for (let row = 0; row < 2; row++) for (let col = 0; col < 6; col++) slots.push([-12.5 + col * 5, row ? 4.5 : -4.5]);
        }
        let si = 0;
        for (const p of list) {
            if (p === veh) continue;
            if (si >= slots.length) break;
            const big = !!p.havoc;
            const [x, y] = slots[si];
            out.push({ p, x: big ? x + 2.5 : x, y, s: big ? RAIL_PAX.havoc : RAIL_PAX.inf });
            si += big ? 2 : 1;
        }
        return out;
    },
    drawRailPassengers(ctx, car) {
        if (!car.passengers || !car.passengers.length || (this.cam.zoom || 1) < 0.45) return;
        for (const it of this.railPaxLayout(car)) {
            const p = it.p;
            if (p._boardAt !== undefined && this.elapsedTime - p._boardAt < RAIL_PAX.stepTime) continue;   // still stepping on (drawn by the ghost)
            if (it.veh) {
                const spr = SpriteBank['veh_' + p.type];
                if (!spr) continue;
                const k = Math.min(26 / spr.width, 18 / spr.height);
                ctx.save(); ctx.translate(it.x, it.y); ctx.scale(k, k);
                ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
                const tSpr = SpriteBank['veh_' + p.type + '_turret'];
                if (tSpr) { const piv = TURRET_PIVOTS[p.type] || { dx: 0, dy: 0 }; ctx.drawImage(tSpr, piv.dx - tSpr.width / 2, piv.dy - tSpr.height / 2); }
                ctx.restore();
                continue;
            }
            const spr = SpriteBank[this.railPaxKey(p)];
            if (!spr) continue;
            ctx.save(); ctx.translate(it.x, it.y); ctx.scale(it.s, it.s);
            ctx.rotate(it.y < 0 ? -Math.PI / 2 : Math.PI / 2);   // seated facing outward, rifles over the sides
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            ctx.restore();
        }
    },
    // a soldier boards: a ghost walks the last step onto the car (render only)
    noteRailBoard(u, car) {
        u._boardAt = this.elapsedTime;
        const fx = this.railBoardFx || (this.railBoardFx = []);
        fx.push({ id: u.id, carId: car.id, key: u.category === 'vehicle' ? 'veh_' + u.type : this.railPaxKey(u), veh: u.category === 'vehicle', fx: u.x, fy: u.y, a: u.angle || 0, t0: this.elapsedTime, s: u.havoc ? RAIL_PAX.havoc : RAIL_PAX.inf });
        if (fx.length > 40) fx.shift();
    },
    // a passenger steps off: the real unit slides from the car to its spot
    noteRailAlight(p, car) {
        p._alightT = this.elapsedTime; p._alightX = car.x; p._alightY = car.y;
        delete p._boardAt;
    },
    railAlightLift(ent) {
        if (ent._alightT === undefined) return null;
        const k = (this.elapsedTime - ent._alightT) / RAIL_PAX.stepTime;
        if (k >= 1 || k < 0) { delete ent._alightT; delete ent._alightX; delete ent._alightY; return null; }
        const e = 1 - k * k * (3 - 2 * k);
        return { dx: (ent._alightX - ent.x) * e, dy: (ent._alightY - ent.y) * e };
    },
    renderRailBoardFx(ctx) {
        const fx = this.railBoardFx;
        if (!fx || !fx.length) return;
        for (let i = fx.length - 1; i >= 0; i--) {
            const f = fx[i], k = (this.elapsedTime - f.t0) / RAIL_PAX.stepTime;
            const car = this.getEntityById(f.carId);
            if (k >= 1 || k < 0 || !car) { fx.splice(i, 1); continue; }
            const e = k * k * (3 - 2 * k);
            const x = f.fx + (car.x - f.fx) * e, y = f.fy + (car.y - f.fy) * e;
            if (!this.railInView(x, y, 40)) continue;
            const spr = SpriteBank[f.key];
            if (!spr) continue;
            const sc = f.veh ? 1 - 0.45 * e : 1 - (1 - f.s) * e;
            ctx.save(); ctx.globalAlpha = 1 - 0.25 * e; ctx.translate(x, y - 3 * Math.sin(Math.PI * k)); ctx.rotate(f.a + ((car.angle || 0) - f.a) * e); ctx.scale(sc, sc);
            ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
            ctx.restore();
        }
    }
});
