'use strict';
// V13 (resource storage): GAME STATISTICS (Control Panel → STATISTICS)
// ---------------------------------------------------------------------------------------------------------------
// `this.stats` (saved with the game) holds the counters that cannot be derived from the world. Each counter is bumped
// at exactly ONE place where the event happens (statAdd), so nothing is counted twice:
//   time      real active seconds: only while a game is running, not paused, not over and not on the menu; measured
//             from requestAnimationFrame timestamps (wall clock, never the simulation's capped / accelerated dt), with
//             frame gaps above 0.25 s ignored (a hidden tab / breakpoint is not play time)
//   unitsLost / buildingsLost / hordes / unitsTrained / vehiclesBuilt / aircraftBuilt / havocBattalions / shells /
//   missions / missiles / volleys / buildingsBuilt / upgrades / scrapIn / fuelIn / scrapOut / fuelOut /
//   resTransported / popPeak
// Counters that already existed keep their own fields and are only displayed here (kills, mercKills,
// survivorsRescued, reclaimed districts); the exploration share is measured from the fog when the screen is open.
// `stats.since` = the game time tracking started: 0 for games started with this version; an older save starts every
// new counter at 0 when it is loaded (and says so on the screen) — nothing is ever estimated backwards.
const STAT_KEYS = ['time', 'unitsLost', 'buildingsLost', 'hordes', 'unitsTrained', 'vehiclesBuilt', 'aircraftBuilt', 'havocBattalions',
    'shells', 'missions', 'missiles', 'volleys', 'buildingsBuilt', 'upgrades', 'scrapIn', 'fuelIn', 'scrapOut', 'fuelOut', 'resTransported', 'popPeak',
    'promotions', 'panics',   // Veterancy & morale
    'events',                 // Random events
    'contracts', 'contractsFailed'];   // Contracts

defineGameMethods({
    // ------------------------------------------------------------------ counters ---------------------------------
    resetStats(since = 0) {
        const s = { since: Math.round(since * 10) / 10, legacy: since > 0 };
        for (const k of STAT_KEYS) s[k] = 0;
        this.stats = s;
        this._statsSig = null;
    },
    // old saves (no stats object) start tracking now; a partial object (future counters) gets the missing keys at 0
    migrateStats() {
        if (!this.stats || typeof this.stats !== 'object' || Array.isArray(this.stats)) { this.resetStats(Math.max(0.1, this.elapsedTime || 0)); return; }
        for (const k of STAT_KEYS) if (typeof this.stats[k] !== 'number' || !Number.isFinite(this.stats[k])) this.stats[k] = 0;
        if (typeof this.stats.since !== 'number') this.stats.since = 0;
    },
    statAdd(key, n = 1) {
        if (!this.stats) this.resetStats(0);
        if (!(n > 0) && key !== 'scrapOut' && key !== 'fuelOut') return;
        this.stats[key] = (this.stats[key] || 0) + n;
    },
    // resources really spent (negative = a refund of something paid earlier; never below zero). Infinite Resources
    // spends nothing, so nothing is counted.
    statSpend(s, f) {
        if (!this.stats) this.resetStats(0);
        if (this.infiniteResources) return;
        if (s) this.stats.scrapOut = Math.max(0, (this.stats.scrapOut || 0) + s);
        if (f) this.stats.fuelOut = Math.max(0, (this.stats.fuelOut || 0) + f);
    },
    // resources that entered storage (harvests, bounties, crates, rewards) — only what actually fitted
    statCollect(s, f) {
        if (!this.stats) this.resetStats(0);
        if (s > 0) this.stats.scrapIn += s;
        if (f > 0) this.stats.fuelIn += f;
    },
    // a production item came off the line (spawnQueuedItem)
    statProduced(type) {
        const bd = BATTALION_DEFS[type];
        if (bd) {
            if (bd.havoc) { this.statAdd('havocBattalions', 1); return; }
            this.statAdd('unitsTrained', (bd.composition || []).reduce((a, g) => a + (g.count || 0), 0));
            return;
        }
        const v = VEHICLE_DEFS[type];
        if (v) { this.statAdd(v.isAir ? 'aircraftBuilt' : 'vehiclesBuilt', 1); return; }
        if (UNIT_DEFS[type]) this.statAdd('unitsTrained', 1);
    },
    // a player entity was destroyed (killEntity — dismantling never comes through here)
    statLoss(ent) {
        if (!ent || ent.faction !== 'player') return;
        if (ent.category === 'building') { if (!ent.underConstruction) this.statAdd('buildingsLost', 1); }
        else if (ent.category === 'unit' || ent.category === 'vehicle' || ent.category === 'droid') this.statAdd('unitsLost', 1);
    },
    tickPopPeak() {
        if (!this.stats) return;
        const p = this.popUsed || 0;
        if (p > (this.stats.popPeak || 0)) this.stats.popPeak = p;
    },

    // real active play time, from the frame timestamps (called from loop)
    tickPlayTime(ts) {
        const active = this.running && !this.paused && !this.gameOver && !this.homeOpen;
        const last = this._playTs;
        this._playTs = ts;
        if (!active || typeof last !== 'number' || !this.stats) return;
        const d = (ts - last) / 1000;
        if (d > 0 && d <= 0.25) this.stats.time += d;
    },

    // share of the map explored (tiles ever seen)
    exploredShare() {
        const key = (this._fogVer || 0) + ':' + Math.floor((this.elapsedTime || 0) / 5);
        if (this._exploreCache && this._exploreCache.key === key) return this._exploreCache.v;
        let seen = 0, total = 0;
        for (let r = 0; r < MAP_ROWS; r++) {
            const row = this.fog && this.fog[r];
            if (!row) continue;
            for (let c = 0; c < MAP_COLS; c++) {
                if (this.terrain && this.terrain[r] && (this.terrain[r][c] === 'water' || this.terrain[r][c] === 'mainland' || this.terrain[r][c] === 'checkpoint')) continue;
                total++;
                if (row[c] > 0) seen++;
            }
        }
        const v = { pct: total ? seen / total * 100 : 0 };
        this._exploreCache = { key, v };
        return v;
    },

    fmtDuration(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
        return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
    },

    // the screen's content: sections of [label, value] rows (everything measured, nothing estimated)
    statisticsSections() {
        if (!this.stats) this.resetStats(0);
        const S = this.stats, n = (v) => Math.round(v || 0).toLocaleString('en-US');
        const tot = this.resTotals();
        const districts = (this.districts || []);
        const reclaimed = districts.filter(d => d.status === 'reclaimed').length;
        const ex = this.exploredShare();
        return [
            { key: 'survival', title: 'SURVIVAL', icon: 'statistics', rows: [
                ['Time Played', this.fmtDuration(S.time)],
                ['Infected Eliminated', n(this.kills)],
                ['Hordes Defeated', n(S.hordes)],
                ['Random Events', n(S.events)],   // Random events
                ['Contracts Completed / Failed', `${n(S.contracts)} / ${n(S.contractsFailed)}`],   // Contracts
                ['Units & Vehicles Lost', n(S.unitsLost)],
                ['Structures Lost', n(S.buildingsLost)],
                ['Command Population (Current / Peak)', `${n(this.popUsed)} / ${n(Math.max(S.popPeak, this.popUsed || 0))}`]
            ] },
            { key: 'military', title: 'MILITARY', icon: 'barrage', rows: [
                ['Troops Trained', n(S.unitsTrained)],
                ['Vehicles Built', n(S.vehiclesBuilt)],
                ['Aircraft Built', n(S.aircraftBuilt)],
                ['HAVOC Battalions Deployed', n(S.havocBattalions)],
                ['Artillery Shells Fired', n(S.shells)],
                ['Fire Missions Called', n(S.missions)],
                ['Cruise Missiles Launched', n(S.missiles)],
                ['Bomb Volleys Released', n(S.volleys)],
                ['Bandits Neutralized', n(this.mercKills)],
                ['Soldier Promotions', n(S.promotions)],   // Veterancy & morale
                ['Panic Episodes', n(S.panics)]
            ] },
            { key: 'economy', title: 'ECONOMY', icon: 'b_storage', rows: [
                ['Scrap Collected', n(S.scrapIn)],
                ['Oil Collected', n(S.fuelIn)],
                ['Scrap Spent', n(S.scrapOut)],
                ['Oil Spent', n(S.fuelOut)],
                ['Scrap / Oil Owned Now', `${n(tot.scrap)} / ${n(tot.fuel)}`],
                ['Structures Built', n(S.buildingsBuilt)],
                ['Upgrades Completed', n(S.upgrades)],
                ['Resources Transported', n(S.resTransported)]
            ] },
            { key: 'exploration', title: 'EXPLORATION', icon: 'tacmap', rows: [
                ['City Explored', `${(ex.pct || 0).toFixed(1)}%`],
                ['Districts Secured', `${n(reclaimed)}${districts.length ? ' / ' + districts.length : ''}`],
                ['Survivors Rescued', n(this.survivorsRescued)]
            ] }
        ];
    },

    // ------------------------------------------------------------------ screen ----------------------------------
    bindStatistics() {
        if (this._statsBound) return;
        this._statsBound = true;
        const close = document.getElementById('btn-stats-close');
        if (close) close.addEventListener('click', () => this.closeStatistics());
        const modal = document.getElementById('stats-modal');
        if (modal) modal.addEventListener('mousedown', (e) => { if (e.target === modal) this.closeStatistics(); });
    },
    openStatistics() {
        if (!this.running || this.homeOpen) return false;
        const modal = document.getElementById('stats-modal');
        if (!modal) return false;
        this.bindStatistics();
        if (this.tacOpen) this.closeTacticalMap();
        if (this.techOpen) this.closeTechTree(true);
        if (this.logsOpen) this.closeDataLogs(true);
        if (this.railnetOpen) this.closeRailNet(true);   // V14
        if (this.guideOpen) this.closeGuidebook(true);
        this.cancelPendingAction();
        WASD_CODES.forEach(k => { this.keys[k] = false; });
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach(k => { this.keys[k] = false; });
        this.statsOpen = true;
        this._statsSig = null;
        modal.style.display = 'flex';
        this.closeControlPanel(); this.refreshControlPanel();
        sfx.playRadioAck('select');
        this.refreshStatistics();
        return true;
    },
    closeStatistics(silent = false) {
        const modal = document.getElementById('stats-modal');
        if (modal) modal.style.display = 'none';
        if (!this.statsOpen) return false;
        this.statsOpen = false;
        if (!silent) sfx.playRadioAck('select');
        this.refreshControlPanel();
        return true;
    },
    toggleStatistics() { return this.statsOpen ? this.closeStatistics() : this.openStatistics(); },

    // rebuilt only while open, at most when a shown value changed (time ticks once a second)
    refreshStatistics() {
        if (!this.statsOpen) return;
        const secs = this.statisticsSections();
        const sig = JSON.stringify(secs.map(s => s.rows));
        if (sig === this._statsSig) return;
        this._statsSig = sig;
        const body = document.getElementById('stats-body');
        if (!body) return;
        body.innerHTML = '';
        for (const sec of secs) {
            const box = document.createElement('div');
            box.className = 'stats-sec'; box.dataset.sec = sec.key;
            const h = document.createElement('div');
            h.className = 'stats-sec-head';
            h.innerHTML = uiIconHTML(sec.icon);
            const t = document.createElement('span'); t.textContent = sec.title; h.appendChild(t);
            box.appendChild(h);
            for (const [label, value] of sec.rows) {
                const row = document.createElement('div'); row.className = 'stats-row';
                const l = document.createElement('span'); l.className = 'stats-l'; l.textContent = label;
                const v = document.createElement('span'); v.className = 'stats-v'; v.textContent = value;
                row.appendChild(l); row.appendChild(v);
                box.appendChild(row);
            }
            body.appendChild(box);
        }
        const note = document.getElementById('stats-note');
        if (note) note.textContent = this.stats && this.stats.legacy
            ? `Counters marked as new in this version started when this save was first loaded (game time ${this.fmtDuration(this.stats.since)}); earlier events were not recorded and are not estimated.`
            : 'All values are recorded from the start of this operation.';
    }
});
