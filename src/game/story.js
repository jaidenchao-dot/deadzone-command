'use strict';
// =====================================================================================================================
// Main story (owner request "main storyline missions" — code tagged `// Story`)
// ---------------------------------------------------------------------------------------------------------------------
// PHASE ONE: ten MAIN MISSIONS in order (one at a time, each 3–5 parts), separate from the government contracts. A main
// mission is longer, harder (bigger forces, scaled by the mission number and the zombie density) and pays much more
// (Scrap & Oil + seasoned troops / special items). It never fails for good: a lost part (relay destroyed, Dr. Voss
// killed, every Oil Rig gone …) is retried after STORY.retry s. The last mission ends in the New Jersey laboratory
// (nj-lab.js: the lab overlay with its rooms, the reactor, the SAM control room, the Locked Laboratory) — opening the
// vault starts the breach cutscene, the biomass hive (biomass.js), a Bloodmoon and PHASE TWO (orders to follow: the
// owner has not described stage two yet, so it is a placeholder mission that never completes).
//
// ADDING A MISSION = one STORY_MISSIONS entry: { id, act, title, brief, intro / outro (DIALOGUES ids), reward, stages }.
// A stage = { k: kind, title, text, …params }; each kind has `stS_<k>(st, d, S)` (start: spawns what it needs, false =
// retry later), `stT_<k>(st, d, S)` (every STORY.tick s: fills d.obj (tracker lines) / d.at (marker), returns 'done' /
// 'fail' — d.back = the part to restart from) and optionally `stE_<k>(st, d, S, how)` (clean-up).
// State `story = { v, phase, mi, st, nextAt, d, m, done, flags, kills, njKills, retryAt, failWhy }` is SAVED;
// `_st*` caches are not.
// =====================================================================================================================
const STORY = {
    firstAt: 75,          // s of game time before the first main mission (after the intro conversation)
    gap: [70, 120],       // s between missions
    tick: 0.5,            // s between director passes
    retry: 40,            // s before a failed part is tried again
    homeR: 320,           // px from the HQ that counts as "home" (people)
    handR: 220,           // px from the HQ to hand over carried cargo
    reachR: 170,          // px a unit must come to an objective
    densRef: 15,          // forces are designed for this zombie density (×0.35 … ×1 below it)
    color: '#ff6b6b'
};
Object.assign(NOTICE_TOPICS, { story: { word: 'MAIN MISSION', head: 'MAIN MISSION', color: STORY.color } });
// the Data Logs list main-mission messages and the laboratory's records under their own headings
DATA_LOG_MSG_CATS.splice(0, 0, { key: 'msg_story', name: 'MESSAGES · MAIN MISSIONS', color: STORY.color });
DATA_LOG_MSG_CATS.push({ key: 'lab_records', name: 'MERIDIAN LABORATORY RECORDS', color: '#79c0ff' });

// ------------------------------------------------------------------ characters & conversations -----------------------
Object.assign(DIALOGUE_SPEAKERS, {
    dr_voss: { name: 'DR. MARA VOSS', role: 'LEAD VIROLOGIST · MERIDIAN LABORATORY', color: '#79c0ff', pitch: 700,
        portrait: { skin: 'brown', head: 'hair', hair: '#1c1410', uniform: 'civ', dirt: true, bg: '#14222a' } },
    rourke: { name: 'CMDR. ROURKE', role: 'MERIDIAN SECURITY · COMPOUND COMMANDER', color: '#ff7b72', pitch: 430,
        portrait: { skin: 'light', head: 'hair', hair: '#5a4632', uniform: 'tan', stubble: true, dirt: true, headset: true, bg: '#2a1712' } }
});
Object.assign(DIALOGUES, {
    st_foothold: { lines: [
        { who: 'sgt_cole', text: "Commander, a word. If we're going to last out here, this landing zone has to be ours. Properly ours." },
        { who: 'sgt_cole', text: 'Clear the streets around us, get that old freight train moving again and put up real walls. Then we see what comes.' }
    ] },
    st_foothold_end: { lines: [
        { who: 'sgt_cole', text: "That's the first night we've held without losing ground. The men noticed. So did something else." },
        { who: 'sgt_cole', text: "There's a signal on the old federal band. Faint, but it repeats. Somebody out there still has power." }
    ] },
    st_deadair: { lines: [
        { who: 'sgt_cole', text: 'The signal comes from a relay mast out in the city. Old federal hardware. If someone is broadcasting, we talk to them.' },
        { who: 'sgt_cole', text: 'Get a team to the mast and hold it while the uplink comes back. The noise will pull in every infected for blocks.' }
    ] },
    st_deadair_call: { lines: [
        { who: 'secretary', text: '...is anyone receiving? This is the Office of Continuity. Identify yourself.' },
        { who: 'secretary', text: 'A functioning command in Manhattan. You have no idea how long I have waited to hear that, Commander.' },
        { who: 'secretary', text: "I'll be honest with you. There are things about this outbreak I can't tell you over an open line. Not yet." },
        { who: 'secretary', text: 'Hold the city. Keep this channel open. I will be in touch.' },
        { who: 'sgt_cole', text: "'Not yet.' Commander, I've heard that tone before. Usually right before a briefing goes sideways." }
    ] },
    st_wolves: { lines: [
        { who: 'sgt_cole', text: 'Contact! Armed men moving on the base. Not infected, not survivors. Organised, military kit.' },
        { who: 'sgt_cole', text: 'They want our supplies. Beat them back, then we find out where they are dug in and pay them a visit.' }
    ] },
    st_wolves_end: { lines: [
        { who: 'sgt_cole', text: "Their dossier says 'Meridian Security'. Private contractors, hired to guard a research site across the Hudson." },
        { who: 'sgt_cole', text: "Guard duty doesn't explain why they shoot at us. Somebody is paying them to keep people away from something." }
    ] },
    st_blackbox: { lines: [
        { who: 'secretary', text: 'Commander, an evacuation flight went down in your sector in the first week. Its flight recorder never reached us.' },
        { who: 'secretary', text: "I need it recovered and brought to your command post. I won't pretend it is for sentimental reasons." }
    ] },
    st_blackbox_reveal: { lines: [
        { who: 'sgt_cole', text: 'Intel cracked the recorder. That flight took off from New Jersey. A place called the Meridian Laboratory Complex.' },
        { who: 'sgt_cole', text: "Last transmission: 'containment lost, reactor scram failed, evacuating Dr. Voss's team.' Then screaming. Then nothing." },
        { who: 'secretary', text: '...Dr. Mara Voss. If she survived, she is the most important person on this continent. Find her, Commander.' }
    ] },
    st_scientist: { lines: [
        { who: 'sgt_cole', text: 'Rooftop SOS matching the Meridian team. A woman, a scientist, with a couple of civilians.' },
        { who: 'sgt_cole', text: 'The streets under that building are crawling. Send infantry up the stairwell, then bring her home in one piece.' }
    ] },
    st_voss_contact: { lines: [
        { who: 'dr_voss', text: "You're real soldiers. Thank God. I'm Mara Voss. Please, get us off this roof before they learn to climb." }
    ] },
    st_voss_debrief: { lines: [
        { who: 'dr_voss', text: 'You want to know what Meridian was. A defense contract. Soldiers that never break. Project HAVOC.' },
        { who: 'dr_voss', text: "The suits worked. The serum didn't. It rewrote the test subjects. We called it the Meridian strain." },
        { who: 'dr_voss', text: "It isn't random, Commander. It mutates on a schedule. We designed it that way. Every new type you meet was on our charts." },
        { who: 'dr_voss', text: 'The reactor was failing when we fled. Without it, the containment vault runs on batteries. They will not last forever.' },
        { who: 'dr_voss', text: 'Whatever is in that vault must never get out. We have to get back inside Meridian before the power dies.' }
    ] },
    st_river: { lines: [
        { who: 'dr_voss', text: 'The lab is across the Hudson, on the New Jersey side. The whole island is contaminated. Reactor leakage, not the virus.' },
        { who: 'sgt_cole', text: 'Then we go in prepared. Radiation research, a forward depot, guns on the far bank. Then we clear a bridgehead.' }
    ] },
    st_river_end: { lines: [
        { who: 'sgt_cole', text: 'We have a foothold in Jersey. The Geiger counters never stop clicking over there.' }
    ] },
    st_oil: { lines: [
        { who: 'sgt_cole', text: "Jersey sits on real oil. Proper reserves, not the dregs we've been scraping. If we push north, we need that fuel." },
        { who: 'sgt_cole', text: 'Put rigs on the rich wells and connect them to storage. The infected will hear the pumps, so expect company.' }
    ] },
    st_oil_end: { lines: [
        { who: 'dr_voss', text: "Good. You'll need every drop. Restarting a reactor is not cheap, and I'm about to tell you what it needs." }
    ] },
    st_core: { lines: [
        { who: 'dr_voss', text: 'The reactor needs a new core. Meridian Security pulled the spare when they cut and ran. It is their bargaining chip.' },
        { who: 'sgt_cole', text: "Recon found their main compound. Walls, guns, and a commander called Rourke. He won't hand it over nicely." }
    ] },
    st_rourke: { lines: [
        { who: 'rourke', text: "That's close enough, soldier. You're on Meridian property. Everything north of the Hudson is." },
        { who: 'rourke', text: 'The government sold us out the day the lab blew. So we sell to whoever is left. Your Secretary knows exactly why.' },
        { who: 'rourke', text: 'You want the core? Come and take it.' }
    ] },
    st_core_end: { lines: [
        { who: 'sgt_cole', text: 'We have the core. Rourke said the Secretary knows why they were abandoned. I would like to ask her about that.' },
        { who: 'secretary', text: "Rourke lost his contract and his nerve. Don't let him poison your judgement, Commander. Keep moving." }
    ] },
    st_fort: { lines: [
        { who: 'sgt_cole', text: 'To reach the lab we go through Fort Meridian, the army base that guarded it. There is a hive in the middle of it now.' },
        { who: 'dr_voss', text: 'The base command post kept copies of everything: access logs, authorisations. I want to know who signed what.' }
    ] },
    st_fort_reveal: { lines: [
        { who: 'dr_voss', text: 'The authorisation for human trials. Signed by the Deputy Secretary for Continuity. Halversen. Before the outbreak.' },
        { who: 'sgt_cole', text: 'So our employer built the thing that ate the world. And now she pays us to clean up after it.' },
        { who: 'secretary', text: 'I signed a program meant to save soldiers. I have regretted it every hour since. Finish this, Commander. Please.' }
    ] },
    st_lab: { lines: [
        { who: 'dr_voss', text: 'This is it. The laboratory. Get a unit to the doors and I will walk you through the rooms over the radio.' },
        { who: 'dr_voss', text: 'Right-click the lab with your troops to go inside. Reactor first: four rad protection kits, the core, and materials.' }
    ] },
    st_reactor_on: { lines: [
        { who: 'dr_voss', text: 'The reactor is online! Containment is back on main power. And look, the radiation readings across the island are falling.' },
        { who: 'sgt_cole', text: 'The Geiger counters just went quiet, Commander. First time since we crossed the river.' }
    ] },
    st_keycard_call: { lines: [
        { who: 'secretary', text: 'Commander, your reactor work shows on my console. There is one more room. The Locked Laboratory. The vault.' },
        { who: 'secretary', text: "It needs a keycard. The lab's director carried it. I'm tracking down where it ended up. Stand by for my call." },
        { who: 'dr_voss', text: 'She wants the vault open? Commander, nobody opens that vault. Not unless they know exactly what is inside.' }
    ] },
    st_breach: { lines: [
        { who: 'sgt_cole', text: "Commander! The lab, it's... gone. Something is growing out of the crater. It's covering everything!" },
        { who: 'dr_voss', text: 'The biomass. It was never a cure. It is the host colony of the Meridian strain. And now it is free, and calling them.' },
        { who: 'secretary', text: '...God help us. Every infected on the coast is converging on your base, Commander. Hold. Whatever it takes.' }
    ] },
    st_phase2: { lines: [
        { who: 'sgt_cole', text: 'We held. But that thing in Jersey keeps growing. Commander, I think the real war just started.' }
    ] }
});

// ------------------------------------------------------------------ story items ---------------------------------------
const STORY_INFANTRY = (game, ent) => !!ent && ent.faction === 'player' && ent.category === 'unit' && !ent.isAir;
SPECIAL_ITEM_DEFS.reactor_core = {
    name: 'Reactor Core', category: 'Story Item', icon: '⚛', size: 2, equippable: false, story: true,
    desc: 'The spare fuel core of the Meridian Laboratory reactor, taken by Meridian Security. Heavy and shielded (2 size points — one soldier, or a ground vehicle). The Reactor Room of the laboratory needs it, carried there by your forces.',
    compatible(game, ent) { return !!ent && ent.faction === 'player' && (ent.category === 'unit' || ent.category === 'vehicle') && !ent.isAir && !ent.canFly; },
    incompatibleReason() { return 'ONLY INFANTRY OR GROUND VEHICLES CAN CARRY THE REACTOR CORE'; },
    status() { return 'STORY ITEM — FOR THE LABORATORY REACTOR'; }
};
SPECIAL_ITEM_DEFS.lab_keycard = {
    name: 'Locked Laboratory Keycard', category: 'Story Item', icon: '🗝', size: 1, equippable: false, story: true,
    desc: 'The director\'s access card of the Meridian Laboratory. It opens the Locked Laboratory (the containment vault). Carried to the laboratory by your forces.',
    compatible(game, ent) { return !!ent && ent.faction === 'player' && (ent.category === 'unit' || ent.category === 'vehicle') && !ent.isAir && !ent.canFly; },
    incompatibleReason() { return 'ONLY INFANTRY OR GROUND VEHICLES CAN CARRY THE KEYCARD'; },
    status() { return 'STORY ITEM — OPENS THE LOCKED LABORATORY'; }
};
for (const [k, name, desc] of [
    ['story_dossier', 'Meridian Security Dossier', 'Orders, rosters and pay records taken from the mercenary post. Carry it to your Command Center for Intelligence.'],
    ['story_recorder', 'Evacuation Flight Recorder', 'The flight data recorder of the evacuation flight that went down in the first week. Carry it to your Command Center to decode it.'],
    ['story_drive', 'Fort Meridian Command Drive', 'Copies of the base\'s access logs and authorisations. Carry it to your Command Center for Dr. Voss.']]) {
    SPECIAL_ITEM_DEFS[k] = {
        name, category: 'Story Item', icon: '📁', size: 1, equippable: false, story: true, desc: desc + ' Infantry carry it (1 size point).',
        compatible: STORY_INFANTRY, incompatibleReason() { return 'ONLY INFANTRY CAN CARRY IT'; },
        status() { return 'STORY ITEM — BRING IT TO THE HQ'; }
    };
}

// ------------------------------------------------------------------ the missions -------------------------------------
const STORY_MISSIONS = [
    { id: 'foothold', act: 'ACT I · FOOTHOLD', title: 'FOOTHOLD', intro: 'st_foothold', outro: 'st_foothold_end',
        brief: 'Make the landing zone a real base: clear the streets, get a train running, fortify, then hold the line against the assault that follows.',
        reward: { scrap: 2200, oil: 900, troops: [['rifleman', 4, 3], ['medic', 1, 3]] },
        stages: [
            { k: 'kills', title: 'Clear the streets', text: 'Kill infected around the city', n: 45 },
            { k: 'train', title: 'Liberty Freight', text: 'Get a complete train running (restore Liberty Freight — engineers REPAIR its ruined pieces — or build your own)' },
            { k: 'fortify', title: 'Dig in', text: 'Finished wall sections / defensive guns (turrets, howitzers)', walls: 16, guns: 3 },
            { k: 'assault', title: 'Hold the line', text: 'Destroy the hordes attacking the base', n: 70, fronts: 2 }
        ] },
    { id: 'deadair', act: 'ACT I · FOOTHOLD', title: 'DEAD AIR', intro: 'st_deadair',
        brief: 'Reach the federal relay mast in the city, hold it while its uplink comes back, and answer whoever is calling.',
        reward: { scrap: 2800, oil: 1100, items: [['radio', 2], ['airstrike', 1]] },
        stages: [
            { k: 'relay_reach', title: 'The relay mast', text: 'Get a unit to the relay mast', guard: 34 },
            { k: 'relay_hold', title: 'Uplink', text: 'Hold the mast while the uplink restores (stay within 400 px)', hold: 150 },
            { k: 'talk', title: 'Contact', text: 'Answer the call', dlg: 'st_deadair_call' }
        ] },
    { id: 'wolves', act: 'ACT II · TAKE BACK MANHATTAN', title: 'IRON WOLVES', intro: 'st_wolves', outro: 'st_wolves_end',
        brief: 'Mercenaries strike the base. Beat them back, follow them to their forward post, destroy it and recover their orders.',
        reward: { scrap: 3400, oil: 1400, troops: [['shotgunner', 4, 3]], veh: [['bradley', 3]] },
        stages: [
            { k: 'raid', title: 'Strike on the base', text: 'Repel the mercenary raiders' },
            { k: 'camp_destroy', title: 'The forward post', text: 'Destroy the barracks of the mercenary post' },
            { k: 'fetch_home', title: 'Their orders', text: 'Bring the Meridian Security Dossier to the HQ', item: 'story_dossier' }
        ] },
    { id: 'blackbox', act: 'ACT II · TAKE BACK MANHATTAN', title: 'BLACK BOX', intro: 'st_blackbox',
        brief: 'Find the evacuation flight that went down in the first week, recover its flight recorder through the horde and decode it.',
        reward: { scrap: 4000, oil: 1600, troops: [['commander', 1, 5], ['sniper', 3, 4]] },
        stages: [
            { k: 'crash_reach', title: 'The crash site', text: 'Reach the crash site', guard: 64 },
            { k: 'fetch_home', title: 'The recorder', text: 'Bring the flight recorder to the HQ — the horde will follow', item: 'story_recorder', chase: true },
            { k: 'decode', title: 'Decoding', text: 'Intelligence decodes the recorder', t: 75 },
            { k: 'talk', title: 'The truth', text: 'Hear what the recorder says', dlg: 'st_blackbox_reveal' }
        ] },
    { id: 'scientist', act: 'ACT II · TAKE BACK MANHATTAN', title: 'THE SCIENTIST', intro: 'st_scientist',
        brief: 'Dr. Mara Voss of the Meridian Laboratory is stranded on a rooftop. Reach her, bring her home alive, and hear what she knows.',
        reward: { scrap: 4400, oil: 1800, items: [['radprotect', 2]] },
        stages: [
            { k: 'vip_roof', title: 'The rooftop', text: 'Reach Dr. Voss on the roof (infantry: right-click the building to climb)', guard: 46 },
            { k: 'vip_escort', title: 'Bring her home', text: 'Bring Dr. Voss to the HQ alive', back: 0 },
            { k: 'talk', title: 'Debrief', text: 'Hear Dr. Voss out', dlg: 'st_voss_debrief' }
        ] },
    { id: 'river', act: 'ACT III · THE BRIDGE', title: 'ACROSS THE RIVER', intro: 'st_river', outro: 'st_river_end',
        brief: 'Prepare for radiation, cross the George Washington or Riverside bridge, build a forward base in New Jersey and clear a bridgehead.',
        reward: { scrap: 5200, oil: 2300, items: [['radprotect', 2]], troops: [['rifleman', 4, 3, true]] },
        stages: [
            { k: 'research', title: 'Radiation protection', text: 'Research the Radiological Protection Program (Armory → Technology Tree)', key: 'radprotect' },
            { k: 'nj_base', title: 'Forward base', text: 'Finished structures on New Jersey land', depots: 1, guns: 2 },
            { k: 'kills', title: 'Bridgehead', text: 'Kill infected in the New Jersey Sector', n: 150, nj: true }
        ] },
    { id: 'oil', act: 'ACT III · THE BRIDGE', title: 'BLACK GOLD', intro: 'st_oil', outro: 'st_oil_end',
        brief: 'Build Oil Rigs on the rich New Jersey wells, defend them against the counter-attack, and pump the fuel home.',
        reward: { scrap: 5800, oil: 2800, veh: [['abrams', 4]] },
        stages: [
            { k: 'rigs', title: 'Rigs', text: 'Oil Rigs on rich deposits, connected to storage', n: 2 },
            { k: 'rig_defend', title: 'Counter-attack', text: 'Keep at least one Oil Rig standing', dur: 200, back: 0 },
            { k: 'oil', title: 'Pump it home', text: 'Oil collected into your storage', n: 1200 }
        ] },
    { id: 'core', act: 'ACT III · THE BRIDGE', title: 'STOLEN FIRE', intro: 'st_core', outro: 'st_core_end',
        brief: 'Meridian Security holds the reactor\'s spare core in its main compound. Break in, kill Commander Rourke and bring the core home.',
        reward: { scrap: 6800, oil: 3100, items: [['havoc_core', 1]] },
        stages: [
            { k: 'compound_reach', title: 'The compound', text: 'Reach the Meridian Security compound' },
            { k: 'compound_boss', title: 'Commander Rourke', text: 'Destroy the compound barracks and kill Commander Rourke' },
            { k: 'fetch_home', title: 'The core', text: 'Bring the Reactor Core to the HQ (it goes into HQ storage)', item: 'reactor_core', keep: true }
        ] },
    { id: 'fort', act: 'ACT III · THE BRIDGE', title: 'FORT MERIDIAN', intro: 'st_fort',
        brief: 'Destroy the hive inside Fort Meridian, reach the base command post and bring its records home.',
        reward: { scrap: 7800, oil: 3500, items: [['radprotect', 2]] },
        stages: [
            { k: 'hive_nj', title: 'The hive', text: 'Destroy the Meridian Breach Hive' },
            { k: 'milhq', title: 'Command post', text: 'Reach the Fort Meridian command post', guard: 40 },
            { k: 'fetch_home', title: 'The records', text: 'Bring the Fort Meridian Command Drive to the HQ', item: 'story_drive', chase: true },
            { k: 'talk', title: 'Who signed it', text: 'Hear what the records say', dlg: 'st_fort_reveal' }
        ] },
    { id: 'lab', act: 'ACT IV · THE LAB', title: 'THE LAB', intro: 'st_lab',
        brief: 'Enter the Meridian Laboratory, restore its reactor, find the keycard of the Locked Laboratory and open the vault.',
        reward: { scrap: 4000, oil: 2000 },
        stages: [
            { k: 'lab_reach', title: 'The laboratory', text: 'Get a unit to the laboratory doors' },
            { k: 'reactor', title: 'Reactor Room', text: 'Restore the reactor (right-click the lab with your troops → REACTOR ROOM)', reward: { scrap: 6000, oil: 3000 } },
            { k: 'keycard', title: 'The keycard', text: 'Find the keycard of the Locked Laboratory' },
            { k: 'breach', title: 'Locked Laboratory', text: 'Open the Locked Laboratory (bring the keycard → LOCKED LABORATORY)' },
            { k: 'bloodmoon', title: 'Containment breach', text: 'Survive the Bloodmoon' }
        ] },
    { id: 'stage2', act: 'PHASE TWO', title: 'CONTAINMENT BREACH', phase: 2,
        brief: 'The biomass is loose in New Jersey and keeps spreading. New orders will follow.',
        stages: [{ k: 'await', title: 'Awaiting orders', text: 'Destroy biomass growths to slow it down — new orders will follow' }] }
];

defineGameMethods({
    // ================================================================== state ===================================
    storyState() {
        if (!this.story || typeof this.story !== 'object') this.resetStory();
        const S = this.story;
        if (!S.d || typeof S.d !== 'object') S.d = {};
        if (!S.m || typeof S.m !== 'object') S.m = {};
        if (!Array.isArray(S.done)) S.done = [];
        if (!S.flags || typeof S.flags !== 'object') S.flags = {};
        return S;
    },
    resetStory(at = STORY.firstAt) {
        this.story = { v: 1, phase: 1, mi: 0, st: -1, nextAt: at, d: {}, m: {}, done: [], flags: {}, kills: 0, njKills: 0, retryAt: null, failWhy: '' };
        this._stSig = null; this._stT = 0;
        if (this.closeLabModal) this.closeLabModal(true);
        this.ensureStorySprites();
    },
    // older saves start the story now (the first mission one minute after loading)
    storyAfterLoad(older) {
        if (older || !this.story) this.resetStory((this.elapsedTime || 0) + 60);
        this.storyState();
        this._stSig = null; this._stT = 0;
        this.ensureStorySprites();
        if (this.biomassAfterLoad) this.biomassAfterLoad();
    },
    storyMission() { const S = this.story; return S ? STORY_MISSIONS[S.mi] || null : null; },
    storyStage() { const M = this.storyMission(), S = this.story; return M && S && S.st >= 0 ? M.stages[S.st] || null : null; },
    storyMainCount() { return STORY_MISSIONS.filter(m => !m.phase).length; },

    // ================================================================== director ================================
    updateStory(dt) {
        const S = this.storyState();
        this._stT = (this._stT || 0) - dt;
        if (this._stT > 0) return;
        this._stT = STORY.tick;
        if (this.updateLabVisits) this.updateLabVisits();
        if (this.updateLabEvents) this.updateLabEvents();
        const M = this.storyMission();
        if (M) {
            if (S.st < 0) {
                if (this.elapsedTime >= S.nextAt && this.evBase()) this.storyBeginMission();
            } else if (S.retryAt !== null && S.retryAt !== undefined) {
                if (this.elapsedTime >= S.retryAt) { S.retryAt = null; S.failWhy = ''; this.storyBeginStage(S.st); }
            } else {
                const st = this.storyStage();
                const fn = st && this['stT_' + st.k];
                const r = fn ? fn.call(this, st, S.d, S) : 'done';
                if (r === 'done') this.storyAdvance();
                else if (r === 'fail') this.storyFail(st);
            }
        }
        this.refreshStoryTracker();
    },
    storyBeginMission() {
        const S = this.story, M = this.storyMission();
        if (!M) return;
        S.m = {}; S.missionAt = Math.round(this.elapsedTime);
        if (M.phase) S.phase = M.phase;
        if (M.intro) this.playDialogue(M.intro);
        const n = STORY_MISSIONS.indexOf(M) + 1, main = !M.phase;
        sfx.playRadioAck('alert');
        this.showRadio(`★ ${main ? `MAIN MISSION ${n}/${this.storyMainCount()}` : M.act}: ${M.title} — ${M.brief}`);
        this.notify({ topic: 'story', key: 'story_m' + M.id, title: `${main ? `MAIN MISSION ${n}: ` : ''}${M.title}`, text: M.brief,
            sub: `${M.act} · ${M.stages.length} PART${M.stages.length > 1 ? 'S' : ''}${M.reward ? ` · REWARD ${M.reward.scrap} SCRAP / ${M.reward.oil} OIL${this.storyRewardExtras(M.reward)}` : ''}` });
        this.storyBeginStage(0);
    },
    storyBeginStage(i) {
        const S = this.story, M = this.storyMission();
        S.st = i; S.d = { at0: Math.round(this.elapsedTime * 10) / 10 }; S.retryAt = null;
        const st = M && M.stages[i];
        if (!st) return;
        const fn = this['stS_' + st.k];
        const ok = fn ? fn.call(this, st, S.d, S) : true;
        if (ok === false) { S.retryAt = this.elapsedTime + 20; S.failWhy = S.d.why || 'WAITING FOR A SUITABLE SITE'; return; }
        if (st.k !== 'await') this.showRadio(`★ ${M.title} — PART ${i + 1}/${M.stages.length}: ${st.title.toUpperCase()}. ${st.text}.`);
        this._stSig = null;
    },
    storyAdvance() {
        const S = this.story, M = this.storyMission(), st = this.storyStage();
        if (st && this['stE_' + st.k]) this['stE_' + st.k](st, S.d, S, 'done');
        if (st && st.reward) {
            const txt = this.payStory(st.reward);
            sfx.playRadioAck('liberate');
            this.showRadio(`★ ${M.title} — ${st.title.toUpperCase()} COMPLETE: ${txt}.`);
        }
        if (M && S.st + 1 < M.stages.length) {
            sfx.playRadioAck('build');
            this.storyBeginStage(S.st + 1);
            return;
        }
        this.storyCompleteMission();
    },
    storyCompleteMission() {
        const S = this.story, M = this.storyMission();
        if (!M) return;
        S.done.push(M.id);
        let txt = '';
        if (M.reward) txt = this.payStory(M.reward);
        if (M.outro) this.playDialogue(M.outro);
        sfx.playRadioAck('liberate');
        this.showRadio(`★ MAIN MISSION COMPLETE: ${M.title}${txt ? ' — ' + txt : ''}.`);
        const hq = this.evBase();
        this.notify({ topic: 'story', key: 'story_m' + M.id, title: `MISSION COMPLETE: ${M.title}`, text: txt ? `Reward: ${txt}.` : 'Well done, Commander.', x: hq ? hq.x : null, y: hq ? hq.y : null });
        S.mi++; S.st = -1; S.d = {}; S.m = {};
        S.nextAt = this.elapsedTime + STORY.gap[0] + Math.random() * (STORY.gap[1] - STORY.gap[0]);
        this._stSig = null;
    },
    storyFail(st) {
        const S = this.story, M = this.storyMission(), d = S.d;
        if (st && this['stE_' + st.k]) this['stE_' + st.k](st, d, S, 'fail');
        S.failWhy = d.failWhy || 'PART FAILED';
        S.retryAt = this.elapsedTime + STORY.retry;
        if (d.back !== undefined && d.back !== null) S.st = d.back;
        S.d = {};
        sfx.playRadioAck('alert');
        this.showRadio(`★ ${M ? M.title : 'MAIN MISSION'}: ${S.failWhy} — WE TRY AGAIN IN ${STORY.retry} S.`);
        this.notify({ topic: 'story', key: 'story_fail', title: 'MAIN MISSION SETBACK', text: `${S.failWhy}. The part restarts in ${STORY.retry} seconds.` });
        this._stSig = null;
    },
    storyRewardExtras(r) {
        const out = [];
        for (const [t, n] of r.troops || []) out.push(`${n} ${(UNIT_DEFS[t] ? UNIT_DEFS[t].name : t).toUpperCase()}`);
        for (const [t] of r.veh || []) out.push(`${(VEHICLE_DEFS[t] ? VEHICLE_DEFS[t].name : t).toUpperCase()}`);
        for (const [t, n] of r.items || []) out.push(`${n} ${(SPECIAL_ITEM_DEFS[t] ? SPECIAL_ITEM_DEFS[t].name : t).toUpperCase()}`);
        return out.length ? ' + ' + out.join(', ') : '';
    },
    // the reward: Scrap / Oil into the HQ store (+ its reserve), ranked troops beside the HQ, items into HQ storage
    payStory(r) {
        const s = r.scrap || 0, o = r.oil || 0;
        const hq = this.resHq();
        if (hq) { this.depositAt(hq, s, o, { reserve: true }); this.statCollect(s, o); }
        else { const b = this.evBase(); if (b) this.depositIncome(b.x, b.y, s, o); }
        const out = [`+${s} SCRAP`, `+${o} OIL`];
        const base = hq || this.evBase();
        if (base && ((r.troops && r.troops.length) || (r.veh && r.veh.length))) {
            const taken = [];
            let i = 0;
            const spot = () => { const sp = this.findEjectSpot(base, taken, i++); taken.push(sp); return sp; };
            const rank = (u, lv) => { if (!this.vetRanked(u)) return; const v = this.vetOf(u), L = VET_LEVELS[Math.min(VET_LEVELS.length, lv) - 1]; if (v.lv < L.lv) { v.lv = L.lv; v.xp = Math.max(v.xp || 0, L.xp); this.vetSyncHp(u, false); } };
            for (const [t, lv] of r.veh || []) { const sp = spot(); rank(this.createVehicle(t, sp.x, sp.y), lv); out.push(`${(VEHICLE_DEFS[t] || {}).name || t} (RANK ${lv})`.toUpperCase()); }
            for (const [t, n, lv, hz] of r.troops || []) {
                for (let k = 0; k < n; k++) { const sp = spot(); const u = this.createUnit(t, sp.x, sp.y); if (hz) this.makeHazmat(u); rank(u, lv); }
                out.push(`${n} ${hz ? 'HAZMAT ' : ''}${(UNIT_DEFS[t] || {}).name || t}${n > 1 ? 'S' : ''}`.toUpperCase());
            }
            this.recalcPopulation();
        }
        for (const [t, n] of r.items || []) {
            if (!SPECIAL_ITEM_DEFS[t]) continue;
            for (let k = 0; k < n; k++) { const rec = this.createSpecialItem(t); if (rec) { rec.state = 'hq'; if (!this.hqItems) this.hqItems = []; this.hqItems.push(rec.id); } }
            out.push(`${n} ${SPECIAL_ITEM_DEFS[t].name} IN HQ STORAGE`.toUpperCase());
        }
        if (r.items && r.items.length) this.markItemsChanged();
        return out.join(', ');
    },

    // from killEntity
    storyOnKill(ent, byPlayer) {
        const S = this.story;
        if (!S) return;
        if (ent.category === 'zombie') {
            if (byPlayer) { S.kills = (S.kills || 0) + 1; if (this.inNjSector(ent.x, ent.y)) S.njKills = (S.njKills || 0) + 1; }
            return;
        }
        if (ent.storyVip) S.m.vipDead = true;
        if (ent.storyBoss && !S.m.coreDropped) {   // Rourke falls: the core lies where he fell (whoever killed him)
            S.m.coreDropped = true;
            if (!this.stItem('reactor_core')) { const rec = this.stSpawnItem('reactor_core', ent.x, ent.y); if (rec) { rec.beaconUntil = this.elapsedTime + 600; S.m.coreId = rec.id; } }
            this.showRadio('★ COMMANDER ROURKE IS DOWN — THE REACTOR CORE LIES WHERE HE FELL. PICK IT UP.');
        }
    },

    // ================================================================== helpers =================================
    stIndex() { return this.story ? this.story.mi : 0; },
    stScale() { const dens = Math.max(0.35, Math.min(1, (ZOMBIE_POP_MULT || STORY.densRef) / STORY.densRef)); return (1 + 0.08 * this.stIndex()) * dens; },
    stN(n) { return Math.max(3, Math.round(n * this.stScale())); },
    stTypes(base) { return this.ctFoeTypes({ lvl: 1 + this.stIndex() }, base); },
    stTag() { const S = this.story; return 'st' + S.mi + '_' + S.st; },
    // an open walkable ground point: where 'ny' = New York only, 'nj' = the island only, null = anywhere
    stPoint(x, y, ring = 3, where = null) {
        if (x < 64 || y < 64 || x >= MAP_WIDTH - 64 || y >= MAP_HEIGHT - 64) return null;
        const t = this.findOpenTileNear(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE), ring);
        if (!t || !this.isSpawnableTile(t.c, t.r)) return null;
        const i = t.r * MAP_COLS + t.c;
        if (this.navBlocked && this.navBlocked[i] !== 0) return null;
        const px = t.c * TILE_SIZE + 16, py = t.r * TILE_SIZE + 16, nj = this.inNjSector(px, py);
        if ((where === 'ny' && nj) || (where === 'nj' && !nj)) return null;
        const reg = this.zombieRegions();
        return { x: px, y: py, reg: reg ? reg[i] : 0 };
    },
    // a site reachable from the HQ (same ground region) between minD and maxD px from it
    stSite(minD, maxD, where = 'ny', tries = 160) {
        const hq = this.evBase();
        if (!hq) return null;
        const home = this.ctHomeRegion();
        let fallback = null;
        for (let k = 0; k < tries; k++) {
            const a = Math.random() * Math.PI * 2, d = minD + Math.random() * (maxD - minD);
            const p = this.stPoint(hq.x + Math.cos(a) * d, hq.y + Math.sin(a) * d, 4, where);
            if (!p || (home && p.reg !== home)) continue;
            if (this.nearPlayerBase && this.nearPlayerBase(p.x, p.y, 500)) continue;
            if (!this.isWorldPointVisible(p.x, p.y, true)) return p;
            if (!fallback) fallback = p;
        }
        return fallback;
    },
    // a site near a given point (New Jersey objectives)
    stSiteNear(x, y, r0, r1, where = null, tries = 60) {
        for (let k = 0; k < tries; k++) {
            const a = Math.random() * Math.PI * 2, d = r0 + Math.random() * (r1 - r0);
            const p = this.stPoint(x + Math.cos(a) * d, y + Math.sin(a) * d, 3, where);
            if (p) return p;
        }
        return null;
    },
    stPack(x, y, n, r0, r1, types, tag = null, where = null) {
        const ids = [], at = this.stPoint(x, y, 4, where);
        for (let i = 0, k = 0; i < n && k < n * 6; k++) {
            const a = Math.random() * Math.PI * 2, d = r0 + Math.random() * (r1 - r0);
            const p = this.stPoint(x + Math.cos(a) * d, y + Math.sin(a) * d, 2, where);
            if (!p || (at && p.reg !== at.reg)) continue;
            const z = this.createZombie(this.strainType(types[Math.floor(Math.random() * types.length)]), p.x + (Math.random() - 0.5) * 10, p.y + (Math.random() - 0.5) * 10, false);
            if (tag) z.storyTag = tag;
            ids.push(z.id); i++;
        }
        return ids;
    },
    stWave(x, y, n, r0, r1, types, tag = null, where = null) {
        const ids = this.stPack(x, y, n, r0, r1, types, tag, where);
        for (const id of ids) { const z = this.getEntityById(id); if (z) { z.hiveGoal = { x: x + (Math.random() - 0.5) * 40, y: y + (Math.random() - 0.5) * 40 }; z.hiveGoalTime = 80; } }
        return ids;
    },
    stAliveCount(ids) { let n = 0; for (const id of ids || []) if (this.ctAlive(id)) n++; return n; },
    stNear(x, y, r) { return this.findNearestPlayerMobile(x, y, r); },
    stItem(type) { return (this.specialItems || []).find(r => r.type === type) || null; },
    stSpawnItem(type, x, y) {
        const rec = this.createSpecialItem(type);
        if (!rec) return null;
        if (!this.spawnItemOnGround(rec, x, y, true)) { rec.state = 'hq'; if (!this.hqItems) this.hqItems = []; this.hqItems.push(rec.id); }
        this.markItemsChanged();
        return rec;
    },
    // where an item record is: { x, y, carried, holder }
    stItemPos(rec) {
        if (!rec) return null;
        if (rec.state === 'ground') { const e = rec.entId ? this.getEntityById(rec.entId) : null; return { x: e ? e.x : rec.x, y: e ? e.y : rec.y, carried: false }; }
        if (rec.state === 'carried') { const h = this.findItemHolder(rec.id); if (h) return { x: h.x, y: h.y, carried: true, holder: h.holder }; }
        const hq = this.getHqEntity();
        return hq ? { x: hq.x, y: hq.y, carried: false, hq: true } : null;
    },
    // carried within STORY.handR of the HQ (or already in HQ storage) → handed over: kept in HQ storage or consumed
    stItemHome(rec, keep) {
        if (!rec) return false;
        const hq = this.getHqEntity();
        if (rec.state === 'hq') { if (!keep) this.consumeItem(rec); return true; }
        if (rec.state !== 'carried' || !hq) return false;
        const p = this.stItemPos(rec);
        if (!p || Math.hypot(p.x - hq.x, p.y - hq.y) > STORY.handR + (hq.radius || 0)) return false;
        if (keep) { const h = this.findItemHolder(rec.id); if (h && h.holder) this.storeItemInHq(h.holder, rec.id); }
        else this.consumeItem(rec);
        return true;
    },
    stHqDist(x, y) { const hq = this.getHqEntity() || this.evBase(); return hq ? Math.hypot(x - hq.x, y - hq.y) : Infinity; },
    stGrid(p) { return p ? this.formatGrid(p.x, p.y) : '?'; },
    stLine(t, done, n, need) { return { t, done: !!done, n: n === undefined ? null : n, need: need === undefined ? null : need }; },

    // ================================================================== stage kinds =============================
    // ---- kill count (whole map, or New Jersey only) ----
    stS_kills(st, d, S) { d.k0 = st.nj ? (S.njKills || 0) : (S.kills || 0); },
    stT_kills(st, d, S) {
        const n = (st.nj ? (S.njKills || 0) : (S.kills || 0)) - (d.k0 || 0), need = this.stN(st.n);
        d.obj = [this.stLine(st.text, n >= need, Math.min(n, need), need)];
        if (st.nj) { const NJ = this.njLayout(); if (NJ) { const bb = NJ.bbox; d.at = { x: ((bb.c0 + bb.c1) / 2) * TILE_SIZE, y: (bb.r1 - 25) * TILE_SIZE, r: 0 }; } }
        return n >= need ? 'done' : undefined;
    },
    // ---- a complete, working train ----
    stT_train(st, d) {
        let ok = false;
        for (const t of this.trains || []) {
            if (!t.valid || this.isTrackLayerTrain && this.isTrackLayerTrain(t)) continue;
            if ((t.cars || []).every(id => { const c = this.getEntityById(id); return c && !c.ruined && !c.wrecked; })) { ok = true; break; }
        }
        const sb = this.startBase, tr = sb && sb.trainId ? (this.trains || []).find(t => t.id === sb.trainId) : null;
        const car = tr && tr.cars && tr.cars.length ? this.getEntityById(tr.cars[0]) : null;
        d.at = car ? { x: car.x, y: car.y, r: 90 } : null;
        let ruined = 0;
        if (tr) for (const id of tr.cars || []) { const c = this.getEntityById(id); if (c && (c.ruined || c.wrecked)) ruined++; }
        d.obj = [this.stLine(st.text, ok)];
        if (!ok && tr && ruined) d.obj.push(this.stLine(`Ruined cars of Liberty Freight: ${ruined}`, false));
        return ok ? 'done' : undefined;
    },
    // ---- fortifications ----
    stT_fortify(st, d) {
        let walls = 0, guns = 0;
        for (const e of this.entities) {
            if (e.faction !== 'player' || e.category !== 'building' || e.underConstruction || e.ruined) continue;
            if (e.type === 'wall' || e.type === 'gate') walls++;
            else if (e.type === 'turret' || e.type === 'artillery') guns++;
        }
        d.obj = [this.stLine('Wall sections & gates', walls >= st.walls, Math.min(walls, st.walls), st.walls), this.stLine('Turrets & howitzers', guns >= st.guns, Math.min(guns, st.guns), st.guns)];
        return walls >= st.walls && guns >= st.guns ? 'done' : undefined;
    },
    // ---- an assault on the base from several sides (ordinary wave groups, tagged) ----
    stS_assault(st, d) {
        const hq = this.evBase();
        if (!hq) return false;
        const w = Math.max(1, this.surgeWave || 1), total = this.stN(st.n), fronts = st.fronts || 2;
        const a0 = Math.random() * Math.PI * 2;
        d.tag = this.stTag(); d.spawned = 0; d.pts = [];
        // each front tries its own bearing first, then turns step by step (the HQ often has water on one side)
        const pts = [];
        for (let f = 0; f < fronts; f++) {
            const base = a0 + f * (Math.PI * 2 / fronts) + (Math.random() - 0.5) * 0.6;
            for (let k = 0; k < 9; k++) {
                const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.35;
                const p = this.evPointOnBearing(hq.x, hq.y, a, [1300, 1150, 1000, 1500, 850]);
                if (p && !pts.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 500)) { pts.push(p); break; }
            }
        }
        for (const p of pts) {
            const theme = this.evTheme(w);
            const types = this.composeWave(theme, total / pts.length, w);   // a front without ground: its share goes to the others
            if (!types.length) continue;
            const tgt = this.evNearestStructure(p.x, p.y);
            if (!tgt) continue;
            const g = this.createWaveGroup(theme, { x: p.x, y: p.y, r: 30, hiveId: null, label: 'MAIN MISSION' }, types, tgt, w);
            g.name = 'ASSAULT HORDE'; g.storyTag = d.tag;
            d.spawned += types.length; d.pts.push({ x: p.x, y: p.y });
        }
        if (!d.spawned) { d.why = 'NO GROUND FOR THE ASSAULT'; return false; }
        sfx.playZombieGroan(); sfx.playRadioAck('alert');
        this.showRadio(`★ ${d.spawned} INFECTED CLOSING IN FROM ${d.pts.length} SIDE${d.pts.length > 1 ? 'S' : ''} — HOLD THE LINE!`);
    },
    stT_assault(st, d) {
        let alive = 0;
        for (const g of this.waveGroups || []) if (g.storyTag === d.tag) alive += (g.members || 0) + (g.queue ? g.queue.length : 0);
        const left = Math.max(2, Math.round((d.spawned || 0) * 0.06));
        d.obj = [this.stLine(st.text, alive <= left, Math.max(0, (d.spawned || 0) - alive), d.spawned || 0)];
        const hq = this.evBase();
        d.at = hq ? { x: hq.x, y: hq.y, r: 0 } : null;
        return (this.elapsedTime - d.at0 > 20 && alive <= left) || this.elapsedTime - d.at0 > 420 ? 'done' : undefined;
    },
    // ---- the relay mast ----
    stS_relay_reach(st, d, S) {
        let t = S.m.relayId ? this.ctAlive(S.m.relayId) : null;
        if (!t) {
            const site = this.stSite(1500, 2500, 'ny');
            if (!site) return false;
            const hp = 4200;
            t = { id: this.nextEntityId++, category: 'fort', faction: 'survivor', type: 'relay', relay: true, storyRelay: true, name: 'Federal Relay Mast',
                x: site.x, y: site.y, radius: 16, hp, maxHp: hp };
            this.entities.push(t);
            S.m.relayId = t.id;
            this.stPack(site.x, site.y, this.stN(st.guard), 60, 320, this.stTypes(['walker', 'walker', 'runner', 'spitter']), this.stTag());
        }
    },
    stT_relay_reach(st, d, S) {
        const t = this.ctAlive(S.m.relayId);
        if (!t) { S.m.relayId = null; d.failWhy = 'THE RELAY MAST WAS DESTROYED'; return 'fail'; }
        t.hp = t.maxHp;   // nothing happens to it before your forces arrive
        d.at = { x: t.x, y: t.y, r: 140 };
        d.obj = [this.stLine(`${st.text} (GRID ${this.stGrid(t)})`, false)];
        return this.stNear(t.x, t.y, STORY.reachR + 60) ? 'done' : undefined;
    },
    stS_relay_hold(st, d) { d.prog = 0; d.waveAt = this.elapsedTime + 4; },
    stT_relay_hold(st, d, S) {
        const t = this.ctAlive(S.m.relayId);
        if (!t) { S.m.relayId = null; d.failWhy = 'THE RELAY MAST WAS DESTROYED'; d.back = 0; return 'fail'; }
        const guarded = !!this.stNear(t.x, t.y, 400);
        if (guarded) d.prog = (d.prog || 0) + STORY.tick;
        if (this.elapsedTime >= d.waveAt) {
            d.waveAt = this.elapsedTime + 20;
            this.stWave(t.x, t.y, this.stN(11), 560, 820, this.stTypes(['walker', 'runner', 'runner', 'spitter', 'brute']), this.stTag());
        }
        d.at = { x: t.x, y: t.y, r: 400 };
        d.obj = [this.stLine(`Uplink ${Math.round(Math.min(1, d.prog / st.hold) * 100)}% — ${guarded ? ctMmss(st.hold - d.prog) + ' left' : 'STALLED: nobody near the mast'}`, d.prog >= st.hold),
            this.stLine(`Mast ${Math.round((t.hp / t.maxHp) * 100)}%`, false)];
        return d.prog >= st.hold ? 'done' : undefined;
    },
    // ---- a conversation ----
    stS_talk(st, d) { d.started = this.playDialogue(st.dlg); },
    stT_talk(st, d) {
        d.obj = [this.stLine(st.text, false)];
        const busy = this.dialogueActive() || (this.dlg && this.dlg.queue && this.dlg.queue.length);
        return !d.started || (!busy && this.elapsedTime - d.at0 > 1) || this.elapsedTime - d.at0 > 120 ? 'done' : undefined;
    },
    // ---- the mercenary strike (Iron Wolves) ----
    stS_raid(st, d, S) {
        let camp = S.m.campId ? (this.mercCamps || []).find(c => c.id === S.m.campId && c.alive) : null;
        if (!camp) {
            camp = this.stMakeStronghold('fortress', 1900, 3200, 'Meridian Forward Post');
            if (!camp) { d.why = 'NO ROOM FOR THE MERCENARY POST'; return false; }
            S.m.campId = camp.id;
        }
        const target = this.raidTargetFor ? this.raidTargetFor(Object.assign({}, camp, { x: camp.x, y: camp.y })) : null;
        const tgt = target || this.evBase();
        if (!tgt) return false;
        const T = TILE_SIZE, tt = this.findOpenTileNear(Math.floor(tgt.x / T), Math.floor((tgt.y + (tgt.radius || 16) + 20) / T), 4) || { c: Math.floor(tgt.x / T), r: Math.floor(tgt.y / T) };
        const n = Math.min(14, this.stN(8));
        d.ids = [];
        for (let k = 0; k < n; k++) {
            const p = this.stPoint(camp.x + Math.cos(k * 1.3) * 90, camp.y + Math.sin(k * 1.3) * 90, 3, 'ny');
            if (!p) continue;
            const m = this.createMerc(k % 4 === 3 ? 'marksman' : (k % 4 === 2 ? 'gunner' : 'raider'), p.x, p.y, camp.id);
            m.raid = { campId: camp.id, tx: tt.c * T + 16, ty: tt.r * T + 16, departAt: this.elapsedTime + k * 1.5, quietT: 0 };
            m.storyRaider = true;
            d.ids.push(m.id);
        }
        if (!d.ids.length) return false;
        camp.raid = { ids: d.ids.slice(), tx: tt.c * T + 16, ty: tt.r * T + 16, targetId: tgt.id, startedAt: this.elapsedTime, warned: true };
        camp.nextRaidAt = 1e9;
        d.total = d.ids.length;
    },
    stT_raid(st, d, S) {
        let alive = 0, ax = 0, ay = 0;
        for (const id of d.ids || []) { const m = this.ctAlive(id); if (m && m.raid) { alive++; ax += m.x; ay += m.y; } }
        d.at = alive ? { x: ax / alive, y: ay / alive, r: 120 } : null;
        d.obj = [this.stLine(st.text, !alive, (d.total || 0) - alive, d.total || 0)];
        if (!alive || this.elapsedTime - d.at0 > 600) {
            const camp = (this.mercCamps || []).find(c => c.id === S.m.campId);
            if (camp) { camp.raid = null; camp.discovered = true; camp.nextRaidAt = 1e9; }
            return 'done';
        }
    },
    // a mercenary stronghold for the story (a V14 settlement where it fits, otherwise an ordinary camp)
    stMakeStronghold(variant, minD, maxD, name) {
        const hq = this.evBase();
        if (!hq) return null;
        const spec = MERC_V14[variant] || MERC_V14.fortress, T = TILE_SIZE;
        let best = null;
        for (let k = 0; k < 260; k++) {
            const a = Math.random() * Math.PI * 2, dd = minD + Math.random() * (maxD - minD);
            const c = Math.floor((hq.x + Math.cos(a) * dd) / T), r = Math.floor((hq.y + Math.sin(a) * dd) / T);
            if (c < spec.R + 3 || r < spec.R + 3 || c >= MAP_COLS - spec.R - 3 || r >= MAP_ROWS - spec.R - 3 || !this.isTileOpen(c, r)) continue;
            if (this.settlementSiteScore(c, r, spec.R) < 0.7) continue;
            if (!this.settlementSiteFree(c * T + 16, r * T + 16, spec.R, 700)) continue;
            best = { c, r }; break;
        }
        let camp;
        if (best) camp = this.createMercSettlement(variant, best.c, best.r, name);
        else {
            const p = this.stSite(minD, maxD, 'ny');
            if (!p) return null;
            camp = this.createMercCamp({ c: Math.floor(p.x / T), r: Math.floor(p.y / T), name, raiders: 4, gunners: 2, marksmen: 2, towers: 2, maxMembers: 10, lootScrap: 600, lootFuel: 220 });
            camp.variant = 'outpost';
        }
        camp.story = true; camp.discovered = true; camp.nextRaidAt = 1e9; camp.spawnedAt = this.elapsedTime;
        return camp;
    },
    stCampAlive(S) {
        const camp = (this.mercCamps || []).find(c => c.id === S.m.campId);
        if (!camp || !camp.alive) return null;
        const b = camp.bunkerId ? this.ctAlive(camp.bunkerId) : null;
        return b || (camp.bunkerId ? null : camp);
    },
    stT_camp_destroy(st, d, S) {
        const camp = (this.mercCamps || []).find(c => c.id === S.m.campId);
        const b = this.stCampAlive(S);
        if (camp) { d.at = { x: camp.x, y: camp.y, r: 260 }; camp.discovered = true; }
        d.obj = [this.stLine(`${st.text} (${camp ? camp.name : 'post'}, GRID ${this.stGrid(camp)})`, !b)];
        if (!b) {
            S.m.itemAt = camp ? { x: camp.x, y: camp.y } : null;
            return 'done';
        }
    },
    // ---- an item to bring to the HQ ----
    stS_fetch_home(st, d, S) {
        let rec = this.stItem(st.item);
        if (!rec) {
            const at = S.m.itemAt || this.evBase();
            if (!at) return false;
            const p = this.stPoint(at.x, at.y, 4, null) || at;
            rec = this.stSpawnItem(st.item, p.x, p.y);
            if (!rec) return false;
            rec.beaconUntil = this.elapsedTime + 600;
        }
        d.recId = rec.id; d.chaseAt = this.elapsedTime + 25;
    },
    stT_fetch_home(st, d, S) {
        let rec = this.getItem(d.recId) || this.stItem(st.item);
        if (!rec) {   // the record vanished (should not happen): it is placed again where it was found
            const at = S.m.itemAt || this.evBase();
            if (!at) return;
            rec = this.stSpawnItem(st.item, at.x, at.y);
            if (!rec) return;
        }
        d.recId = rec.id;
        const def = SPECIAL_ITEM_DEFS[st.item];
        if (this.stItemHome(rec, !!st.keep)) { d.obj = [this.stLine(st.text, true)]; return 'done'; }
        const p = this.stItemPos(rec);
        d.at = p ? { x: p.x, y: p.y, r: p.carried ? 40 : 70 } : null;
        d.obj = [this.stLine(`Pick up the ${def.name}${p && !p.carried ? ` (GRID ${this.stGrid(p)})` : ''}`, !!(p && p.carried)), this.stLine(`Bring it to the HQ${p && p.carried ? ` — ${Math.round(Math.max(0, this.stHqDist(p.x, p.y) - STORY.handR) / TILE_SIZE)} tiles to go` : ''}`, false)];
        if (st.chase && p && p.carried && this.elapsedTime >= d.chaseAt) {   // the horde hunts the carrier
            d.chaseAt = this.elapsedTime + 30;
            if (this.stHqDist(p.x, p.y) > 900) this.stWave(p.x, p.y, this.stN(9), 520, 760, this.stTypes(['runner', 'runner', 'walker', 'stalker']), this.stTag(), this.inNjSector(p.x, p.y) ? 'nj' : 'ny');
        }
    },
    // ---- the evacuation crash ----
    stS_crash_reach(st, d, S) {
        if (!S.m.site) {
            const site = this.stSite(2000, 3200, 'ny');
            if (!site) return false;
            S.m.site = { x: site.x, y: site.y };
            S.m.itemAt = { x: site.x + 20, y: site.y + 12 };
            const h = Math.random() * Math.PI * 2;
            this.spawnWreck({ type: 'chinook', x: site.x, y: site.y, angle: h, isAir: true, landed: true, altitude: 0 });
            for (const w of this.wrecks || []) if (Math.abs(w.x - site.x) < 2 && Math.abs(w.y - site.y) < 2) w.life = 1e9;   // the story wreck stays
            this.stPack(site.x, site.y, this.stN(st.guard), 70, 380, this.stTypes(['walker', 'walker', 'runner', 'brute', 'spitter', 'bloater']), this.stTag());
        }
    },
    stT_crash_reach(st, d, S) {
        const s = S.m.site;
        d.at = { x: s.x, y: s.y, r: 160 };
        d.obj = [this.stLine(`${st.text} (GRID ${this.stGrid(s)})`, false)];
        return this.stNear(s.x, s.y, STORY.reachR + 40) ? 'done' : undefined;
    },
    stT_decode(st, d) {
        const left = st.t - (this.elapsedTime - d.at0);
        d.obj = [this.stLine(`${st.text} — ${ctMmss(Math.max(0, left))}`, left <= 0)];
        d.at = null;
        return left <= 0 ? 'done' : undefined;
    },
    // ---- Dr. Voss on a rooftop ----
    stS_vip_roof(st, d, S) {
        S.m.vipDead = false;
        const hq = this.evBase();
        if (!hq) return false;
        const cand = (this.cityStructures || []).filter(b => !b.nj && !b.seg && b.w * b.h >= 4 && b.w * b.h <= 40).filter(b => { const dd = Math.hypot(b.x - hq.x, b.y - hq.y); return dd > 1500 && dd < 3000; });
        for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
        let camp = null;
        for (const b of cand.slice(0, 80)) {
            if (this.structStateOf && this.structStateOf(b) === 'collapsed') continue;
            if (!this.roofCampSiteOk(b)) continue;
            camp = this.createRoofCamp(b);
            break;
        }
        if (!camp) { d.why = 'NO ROOFTOP FOUND'; return false; }
        camp.name = 'Dr. Voss\'s Rooftop'; camp.discovered = true; camp.story = true;
        const members = this.entities.filter(e => e.category === 'survivor' && e.roofCampId === camp.id);
        let vip = members.find(m => m.type === 'medic') || members[0];
        if (vip && vip.type !== 'medic') {   // the scientist is a medic survivor (she treats the wounded)
            const nv = this.createSurvivor('medic', vip.x, vip.y, camp.groupId);
            Object.assign(nv, { roof: vip.roof, roofCampId: camp.id, state: 'guard', postX: vip.x, postY: vip.y });
            this.removeEntityQuiet(vip); vip = nv;
        }
        if (!vip) return false;
        vip.storyVip = true; vip.name = 'Dr. Mara Voss';
        S.m.campRoof = camp.id; S.m.vipAt = { x: camp.x, y: camp.y };
        this.stPack(camp.x, camp.y, this.stN(st.guard), 80, 360, this.stTypes(['walker', 'runner', 'runner', 'climber', 'spitter']), this.stTag());
    },
    stVip() {
        for (const e of this.entities) if (e.storyVip && !e._removed) return { e, x: e.x, y: e.y };
        for (const v of this.entities) if (v.passengers && v.passengers.length) { const p = v.passengers.find(q => q.storyVip); if (p) return { e: p, x: v.x, y: v.y, carrier: v }; }
        return null;
    },
    stT_vip_roof(st, d, S) {
        const v = this.stVip();
        if (!v || S.m.vipDead) { d.failWhy = 'DR. VOSS WAS KILLED'; return 'fail'; }
        d.at = { x: v.x, y: v.y, r: 110 };
        d.obj = [this.stLine(`${st.text} (GRID ${this.stGrid(v)})`, v.e.category === 'unit')];
        if (v.e.category === 'unit') { this.playDialogue('st_voss_contact'); return 'done'; }
    },
    stE_vip_roof(st, d, S, how) {
        if (how !== 'fail') return;
        const camp = (this.roofCamps || []).find(c => c.id === S.m.campRoof);
        if (camp) { camp.contacted = true; camp.lost = true; }
        for (const e of this.entities.filter(e => e.category === 'survivor' && e.roofCampId === S.m.campRoof)) this.removeEntityQuiet(e);
    },
    stS_vip_escort(st, d) { d.chaseAt = this.elapsedTime + 30; },
    stT_vip_escort(st, d, S) {
        const v = this.stVip();
        if (!v || S.m.vipDead) { d.failWhy = 'DR. VOSS WAS KILLED — ANOTHER SIGNAL FROM HER TEAM COMES IN'; d.back = 0; return 'fail'; }
        const home = this.stHqDist(v.x, v.y) <= STORY.homeR;
        d.at = { x: v.x, y: v.y, r: 40 };
        d.obj = [this.stLine(st.text + (v.e.downed ? ' — SHE IS DOWN: stand next to her to help her up' : ''), home), this.stLine(`Distance to the HQ: ${Math.round(Math.max(0, this.stHqDist(v.x, v.y) - STORY.homeR) / TILE_SIZE)} tiles`, home)];
        if (home && !v.e.downed) {   // she is taken to the bunker under the HQ (out of harm's way for the rest of the game)
            if (v.carrier) v.carrier.passengers = v.carrier.passengers.filter(p => p !== v.e);
            else this.removeEntityQuiet(v.e);
            this.selectedIds.delete(v.e.id);
            S.flags.voss = true;
            this.recalcPopulation();
            return 'done';
        }
        if (this.elapsedTime >= d.chaseAt && !v.carrier) {
            d.chaseAt = this.elapsedTime + 35;
            if (this.stHqDist(v.x, v.y) > 800) this.stWave(v.x, v.y, this.stN(10), 520, 760, this.stTypes(['runner', 'runner', 'walker', 'climber']), this.stTag(), 'ny');
        }
    },
    // Dr. Voss is never simply killed by a hit: she goes down and waits for help (the infected leave her alone)
    storyVipDowned(ent) {
        ent.hp = 1; ent.downed = true; ent.downT = 0; ent.targetId = null; ent.holdPosition = true;
        if (ent.vx) ent.vx = 0; if (ent.vy) ent.vy = 0;
        sfx.playRadioAck('alert');
        this.showRadio(`★ DR. VOSS IS DOWN (GRID ${this.formatGrid(ent.x, ent.y)}) — GET A SOLDIER NEXT TO HER TO HELP HER UP!`);
    },
    // per frame while downed (from updateFriendlyMobile): true = she does nothing else
    storyDownedTick(ent, dt) {
        let helper = null;
        this.forEachInRadius(ent.x, ent.y, 70, (u) => { if (!helper && u !== ent && u.faction === 'player' && u.category === 'unit' && !u.downed) helper = u; });
        if (helper) ent.downT = (ent.downT || 0) + dt * (helper.type === 'medic' || helper.type === 'surv_medic' ? 3 : 1);
        if ((ent.downT || 0) >= 6) {
            ent.downed = false; ent.downT = 0; ent.holdPosition = false;
            ent.hp = Math.max(ent.hp, Math.round(ent.maxHp * 0.4));
            this.showRadio('★ DR. VOSS IS BACK ON HER FEET.');
        }
        return !!ent.downed;
    },
    // ---- research ----
    stT_research(st, d) {
        const ok = !!(this.upgrades && this.upgrades[st.key]);
        d.obj = [this.stLine(st.text, ok)];
        d.at = null;
        return ok ? 'done' : undefined;
    },
    // ---- a forward base in New Jersey ----
    stT_nj_base(st, d) {
        let depots = 0, guns = 0, ax = 0, ay = 0, n = 0;
        for (const e of this.entities) {
            if (e.faction !== 'player' || e.category !== 'building' || e.underConstruction || e.ruined || !this.inNjSector(e.x, e.y)) continue;
            if (e.type === 'storage') { depots++; ax += e.x; ay += e.y; n++; } else if (e.type === 'turret' || e.type === 'artillery') guns++;
        }
        const NJ = this.njLayout();
        const lk = NJ && NJ.links && NJ.links[0];
        d.at = n ? { x: ax / n, y: ay / n, r: 0 } : (lk && lk.c !== undefined ? { x: lk.c * TILE_SIZE, y: lk.r * TILE_SIZE, r: 0 } : null);
        d.obj = [this.stLine('Resource Storage Depot in New Jersey', depots >= st.depots, Math.min(depots, st.depots), st.depots), this.stLine('Turrets / howitzers in New Jersey', guns >= st.guns, Math.min(guns, st.guns), st.guns)];
        return depots >= st.depots && guns >= st.guns ? 'done' : undefined;
    },
    // ---- Oil Rigs ----
    stRigs() { return this.entities.filter(e => e.faction === 'player' && e.type === 'collector' && e.oilRig && !e.underConstruction && !e._removed); },
    stT_rigs(st, d) {
        const rigs = this.stRigs(), linked = rigs.filter(b => this.producerLinkStatus(b) !== 'none');
        const NJ = this.njLayout();
        let at = null;
        if (NJ && NJ.oil && NJ.oil.length) {   // the nearest rich deposit without a rig
            const hq = this.evBase();
            let bd = Infinity;
            for (const e of this.entities) if (e.category === 'depot' && e.rich && !e.claimedBy) { const dd = hq ? Math.hypot(e.x - hq.x, e.y - hq.y) : 0; if (dd < bd) { bd = dd; at = { x: e.x, y: e.y, r: 50 }; } }
        }
        d.at = at;
        d.obj = [this.stLine(st.text, linked.length >= st.n, Math.min(linked.length, st.n), st.n)];
        if (rigs.length > linked.length) d.obj.push(this.stLine(`${rigs.length - linked.length} rig(s) without a storage connection`, false));
        return linked.length >= st.n ? 'done' : undefined;
    },
    stS_rig_defend(st, d) { d.waveAt = this.elapsedTime + 8; d.waves = 0; },
    stT_rig_defend(st, d) {
        const rigs = this.stRigs();
        if (!rigs.length) { d.failWhy = 'EVERY OIL RIG WAS DESTROYED'; d.back = 0; return 'fail'; }
        const left = st.dur - (this.elapsedTime - d.at0);
        if (this.elapsedTime >= d.waveAt && left > 15) {
            d.waveAt = this.elapsedTime + 32; d.waves++;
            const r = rigs[Math.floor(Math.random() * rigs.length)];
            this.stWave(r.x, r.y, this.stN(16), 650, 950, this.stTypes(['walker', 'runner', 'runner', 'brute', 'spitter']), this.stTag(), 'nj');
            if (d.waves === 1) { sfx.playZombieGroan(); this.showRadio('★ THE PUMPS ARE LOUD — INFECTED CONVERGING ON THE OIL RIGS!'); }
        }
        const r0 = rigs[0];
        d.at = { x: r0.x, y: r0.y, r: 200 };
        d.obj = [this.stLine(`${st.text} — ${ctMmss(Math.max(0, left))}`, left <= 0, rigs.length, null)];
        return left <= 0 ? 'done' : undefined;
    },
    stS_oil(st, d) { d.f0 = (this.stats && this.stats.fuelIn) || 0; },
    stT_oil(st, d) {
        const n = Math.max(0, Math.round(((this.stats && this.stats.fuelIn) || 0) - (d.f0 || 0)));
        d.obj = [this.stLine(st.text, n >= st.n, Math.min(n, st.n), st.n)];
        d.at = null;
        return n >= st.n ? 'done' : undefined;
    },
    // ---- the Meridian Security compound & Commander Rourke ----
    stS_compound_reach(st, d, S) {
        let camp = S.m.campId ? (this.mercCamps || []).find(c => c.id === S.m.campId && c.alive) : null;
        if (!camp) {
            camp = this.stMakeStronghold('community', 2400, 4200, 'Meridian Security Compound');
            if (!camp) { d.why = 'NO ROOM FOR THE COMPOUND'; return false; }
            S.m.campId = camp.id;
            camp.maxMembers = Math.max(camp.maxMembers || 0, 16);
            const p = this.stPoint(camp.x + 40, camp.y + 30, 3, 'ny') || { x: camp.x, y: camp.y };
            const b = this.createMerc('gunner', p.x, p.y, camp.id);
            b.name = 'Commander Rourke'; b.storyBoss = true; b.boss = true;
            b.hp = b.maxHp = Math.round(b.maxHp * 9 * (1 + 0.05 * this.stIndex()));
            b.damage = Math.round(b.damage * 1.8 * 10) / 10;
            S.m.bossId = b.id;
            for (let k = 0; k < Math.min(14, this.stN(8)); k++) {
                const q = this.stPoint(camp.x + Math.cos(k * 0.9) * 110, camp.y + Math.sin(k * 0.9) * 110, 2, 'ny');
                if (q) this.createMerc(k % 3 === 2 ? 'marksman' : (k % 3 === 1 ? 'gunner' : 'raider'), q.x, q.y, camp.id);
            }
        }
    },
    stT_compound_reach(st, d, S) {
        const camp = (this.mercCamps || []).find(c => c.id === S.m.campId);
        if (!camp) { S.m.campId = null; d.failWhy = 'THE COMPOUND IS GONE'; return 'fail'; }
        camp.discovered = true;
        d.at = { x: camp.x, y: camp.y, r: 300 };
        d.obj = [this.stLine(`${st.text} (GRID ${this.stGrid(camp)})`, false)];
        if (this.stNear(camp.x, camp.y, 480)) { this.playDialogue('st_rourke'); return 'done'; }
    },
    stT_compound_boss(st, d, S) {
        const camp = (this.mercCamps || []).find(c => c.id === S.m.campId);
        const bar = this.stCampAlive(S), boss = this.ctAlive(S.m.bossId);
        if (camp) d.at = { x: camp.x, y: camp.y, r: 300 };
        if (boss && this.isEntityVisible(boss)) d.at = { x: boss.x, y: boss.y, r: 40 };
        d.obj = [this.stLine('Destroy the compound barracks', !bar), this.stLine(`Kill Commander Rourke${boss ? ` (${Math.round((boss.hp / boss.maxHp) * 100)}%)` : ''}`, !boss)];
        if (!boss && !S.m.coreDropped) this.storyOnKill({ storyBoss: true, x: camp ? camp.x : 0, y: camp ? camp.y : 0 }, false);   // (Rourke vanished some other way)
        if (!bar && !boss) { S.m.itemAt = camp ? { x: camp.x, y: camp.y } : null; return 'done'; }
    },
    // ---- Fort Meridian ----
    stT_hive_nj(st, d) {
        const h = this.entities.find(e => e.category === 'hive' && e.njHive && !e.biomass && !e.biomassNode && !e._removed);
        d.at = h ? { x: h.x, y: h.y, r: 160 } : null;
        d.obj = [this.stLine(st.text + (h ? ` (${Math.round((h.hp / h.maxHp) * 100)}%)` : ''), !h)];
        return h ? undefined : 'done';
    },
    stMilHq() { return (this.cityStructures || []).find(b => b.nj && b.kind === 'milhq') || null; },
    stS_milhq(st, d, S) {
        const b = this.stMilHq();
        const NJ = this.njLayout();
        const c = b ? { x: (b.c + b.w / 2) * TILE_SIZE, y: (b.r + b.h + 1) * TILE_SIZE } : (NJ ? { x: NJ.lab.c * TILE_SIZE, y: (NJ.lab.r + NJ.lab.h + 12) * TILE_SIZE } : null);
        if (!c) return false;
        const p = this.stPoint(c.x, c.y, 6, 'nj') || c;
        S.m.site = { x: p.x, y: p.y }; S.m.itemAt = { x: p.x, y: p.y };
        this.stPack(p.x, p.y, this.stN(st.guard), 80, 360, this.stTypes(['walker', 'runner', 'brute', 'brute', 'stalker', 'spitter']), this.stTag(), 'nj');
    },
    stT_milhq(st, d, S) {
        const s = S.m.site;
        d.at = { x: s.x, y: s.y, r: 140 };
        d.obj = [this.stLine(`${st.text} (GRID ${this.stGrid(s)})`, false)];
        return this.stNear(s.x, s.y, STORY.reachR + 30) ? 'done' : undefined;
    },
    // ---- the laboratory (nj-lab.js does the rooms) ----
    stT_lab_reach(st, d) {
        const L = this.labInfo();
        if (!L) { d.obj = [this.stLine(st.text, false)]; return; }
        d.at = { x: L.door.x, y: L.door.y, r: 120 };
        d.obj = [this.stLine(`${st.text} (GRID ${this.stGrid(L.door)})`, false)];
        return this.stNear(L.door.x, L.door.y, LAB.reach + 60) ? 'done' : undefined;
    },
    stT_reactor(st, d) {
        const L = this.labInfo(), N = this.njState || {};
        if (L) d.at = { x: L.door.x, y: L.door.y, r: 120 };
        const req = this.labReactorReqs();
        d.obj = [this.stLine(st.text, !!N.reactorFixed),
            this.stLine(`Rad Protection kits at the lab`, req.kits >= LAB.reactor.kits, Math.min(req.kits, LAB.reactor.kits), LAB.reactor.kits),
            this.stLine('Reactor Core at the lab', req.core >= 1),
            this.stLine(`${LAB.reactor.scrap} Scrap / ${LAB.reactor.oil} Oil reachable at the lab`, req.scrap >= LAB.reactor.scrap && req.oil >= LAB.reactor.oil)];
        if (!N.samOff) d.obj.push(this.stLine('(optional) Shut the SAM network down — CONTROL ROOM', false));
        return N.reactorFixed ? 'done' : undefined;
    },
    stT_keycard(st, d) {
        const N = this.njState || {}, rec = this.stItem('lab_keycard');
        const called = !!N.keycardCalled;
        if (N.keycardUsed) return 'done';
        const p = rec ? this.stItemPos(rec) : null;
        d.at = p && !p.hq ? { x: p.x, y: p.y, r: 50 } : null;
        d.obj = [this.stLine(called ? st.text : 'Wait for the Secretary\'s call', !!rec)];
        if (called && !rec) d.obj.push(this.stLine('Location: AWAITING INTEL — orders will follow', false));
        return rec ? 'done' : undefined;
    },
    stT_breach(st, d) {
        const N = this.njState || {}, L = this.labInfo();
        if (L) d.at = { x: L.door.x, y: L.door.y, r: 120 };
        d.obj = [this.stLine('Bring the keycard to the laboratory', !!N.keycardUsed || this.labItemsPresent('lab_keycard').length > 0), this.stLine(st.text, !!N.breached)];
        if (N.breached && !this.cutscene) return 'done';
    },
    stS_bloodmoon(st, d) { d.seen = false; },
    stT_bloodmoon(st, d) {
        const ev = this.randomEvents && this.randomEvents.active;
        if (this.cutscene) { d.obj = [this.stLine(st.text, false)]; return; }
        if (ev && ev.key === 'bloodmoon') { d.seen = true; d.obj = [this.stLine(`${st.text} — ${ctMmss(Math.max(0, (ev.until || 0) - this.elapsedTime))}`, false)]; const hq = this.evBase(); d.at = hq ? { x: hq.x, y: hq.y, r: 0 } : null; return; }
        if (!d.seen && this.elapsedTime - d.at0 < 6) return;
        this.playDialogue('st_phase2');
        return 'done';
    },
    stT_await(st, d) {
        const B = this.biomass;
        const n = B ? this.biomassNodeCount() : 0;
        d.obj = [this.stLine(st.text, false), this.stLine(`Biomass growths alive: ${n} · tiles covered: ${B ? this.biomassCellCount() : 0}`, false)];
        d.at = B && B.hx ? { x: B.hx, y: B.hy, r: 0 } : null;
    },

    // ================================================================== tracker / markers =======================
    refreshStoryTracker(force = false) {
        const el = document.getElementById('story-tracker');
        if (!el) return;
        const S = this.story, M = this.storyMission(), st = this.storyStage();
        const on = !!this.running && !!S && !!M && (S.st >= 0 || S.retryAt);
        const d = S ? S.d || {} : {};
        const lines = on ? (d.obj || []) : [];
        const sig = on ? [S.mi, S.st, S.retryAt ? Math.ceil(S.retryAt - this.elapsedTime) : '', lines.map(l => l.t + (l.done ? '+' : '') + l.n + '/' + l.need).join('|')].join('#') : 'off';
        if (!force && sig === this._stSig) return;
        this._stSig = sig;
        el.classList.toggle('off', !on);
        el.textContent = '';
        if (!on) return;
        const main = !M.phase, n = STORY_MISSIONS.indexOf(M) + 1;
        const h = document.createElement('div'); h.className = 'stk-head';
        h.textContent = main ? `★ MAIN MISSION ${n}/${this.storyMainCount()}` : `★ ${M.act}`;
        h.title = M.brief + ' (click: briefing)';
        h.dataset.act = 'brief';
        const t = document.createElement('div'); t.className = 'stk-title'; t.textContent = M.title;
        el.append(h, t);
        if (st) { const p = document.createElement('div'); p.className = 'stk-part'; p.textContent = `PART ${S.st + 1}/${M.stages.length} · ${st.title.toUpperCase()}`; el.appendChild(p); }
        if (S.retryAt) {
            const f = document.createElement('div'); f.className = 'stk-line fail';
            f.textContent = `✖ ${S.failWhy || 'SETBACK'} — retry in ${ctMmss(Math.max(0, S.retryAt - this.elapsedTime))}`;
            el.appendChild(f);
        }
        for (const l of lines) {
            const r = document.createElement('button'); r.type = 'button'; r.className = 'stk-line' + (l.done ? ' done' : ''); r.dataset.act = 'locate';
            r.textContent = `${l.done ? '✔' : '▢'} ${l.t}${l.need !== null && l.need !== undefined ? ` ${l.n}/${l.need}` : (l.n !== null && l.n !== undefined ? ` (${l.n})` : '')}`;
            r.title = 'Click: centre the camera on the objective';
            el.appendChild(r);
        }
        if (!el._bound) {
            el._bound = true;
            el.addEventListener('click', (e) => {
                const b = e.target.closest('[data-act]');
                if (!b) return;
                if (b.dataset.act === 'brief') this.storyBriefing();
                else this.storyLocate();
            });
        }
    },
    storyBriefing() {
        const M = this.storyMission(), st = this.storyStage();
        if (!M) return;
        const n = STORY_MISSIONS.indexOf(M) + 1;
        this.notify({ topic: 'story', key: 'story_m' + M.id, title: `${M.phase ? '' : `MAIN MISSION ${n}: `}${M.title}`, text: M.brief,
            sub: st ? `PART ${this.story.st + 1}/${M.stages.length}: ${st.title.toUpperCase()} — ${st.text}` : M.act });
    },
    storyLocate() {
        const d = this.story && this.story.d, p = d && d.at;
        if (!p) return;
        this.panCameraToWorld(p.x, p.y);
        this.pings.push({ x: p.x, y: p.y, color: STORY.color, life: 1.4, maxLife: 1.4 });
    },
    renderStoryMarkers(ctx) {
        const S = this.story, M = this.storyMission();
        const p = S && S.st >= 0 && !S.retryAt && S.d ? S.d.at : null;
        if (!p || !M || !this.fxNearView(p.x, p.y, (p.r || 0) + 300)) return;
        const z = this.cam.zoom || 1, pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 3.4);
        ctx.save();
        const R = p.r || 0;
        if (R > 0) {
            ctx.strokeStyle = `rgba(255, 107, 107, ${0.5 + 0.35 * pulse})`;
            ctx.lineWidth = 2.5 / z;
            ctx.setLineDash([12 / z, 6 / z]);
            ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
        }
        const s = 9 / Math.max(0.6, z), top = p.y - R - 4;
        ctx.fillStyle = STORY.color; ctx.strokeStyle = '#2a0b0b'; ctx.lineWidth = 1.5 / z;
        ctx.beginPath(); ctx.moveTo(p.x, top - s * 2); ctx.lineTo(p.x + s, top - s); ctx.lineTo(p.x, top); ctx.lineTo(p.x - s, top - s); ctx.closePath(); ctx.fill(); ctx.stroke();
        const fs = Math.round(15 / Math.max(0.55, z));
        ctx.font = `bold ${fs}px VT323, monospace`;
        const st = this.storyStage();
        const txt = `★ MAIN · ${st ? st.title.toUpperCase() : M.title}`;
        const w = ctx.measureText(txt).width;
        ctx.fillStyle = 'rgba(30, 8, 8, 0.85)';
        ctx.fillRect(p.x - w / 2 - 4, top - s * 2 - fs - 4, w + 8, fs + 4);
        ctx.fillStyle = '#ffb3ad';
        ctx.fillText(txt, p.x - w / 2, top - s * 2 - 6);
        ctx.restore();
    },
    drawStoryMinimap(mctx, toMini) {
        const S = this.story, p = S && S.st >= 0 && !S.retryAt && S.d ? S.d.at : null;
        if (!p) return;
        const q = toMini(p);
        mctx.save();
        mctx.fillStyle = STORY.color; mctx.strokeStyle = '#1a0606'; mctx.lineWidth = 1;
        mctx.beginPath(); mctx.moveTo(q.x, q.y - 5); mctx.lineTo(q.x + 5, q.y); mctx.lineTo(q.x, q.y + 5); mctx.lineTo(q.x - 5, q.y); mctx.closePath(); mctx.fill(); mctx.stroke();
        mctx.restore();
    },
    // the story music: the assault, the relay siege, the rig counter-attack and the breach are tense
    storyTense() {
        const S = this.story, st = this.storyStage();
        if (!S || !st || S.retryAt) return false;
        return ['assault', 'relay_hold', 'rig_defend', 'raid', 'bloodmoon'].includes(st.k) || !!this.cutscene;
    },

    // ================================================================== story item art ==========================
    ensureStorySprites() {
        if (typeof SpriteBank === 'undefined' || SpriteBank.item_reactor_core) return;
        SpriteBank.item_reactor_core = createPixelCanvas(16, 16, (c) => {
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(2, 13, 12, 2);
            c.fillStyle = '#2d333b'; c.fillRect(4, 1, 8, 13);
            c.fillStyle = '#57606a'; c.fillRect(5, 2, 6, 11);
            c.fillStyle = '#1b6b3a'; c.fillRect(6, 4, 4, 7);
            c.fillStyle = '#7ee787'; c.fillRect(7, 5, 2, 5);
            c.fillStyle = '#d2ffd9'; c.fillRect(7, 6, 1, 2);
            c.fillStyle = '#d8b62f'; c.fillRect(4, 1, 8, 1); c.fillRect(4, 13, 8, 1);
            c.fillStyle = '#151515'; c.fillRect(5, 1, 1, 1); c.fillRect(8, 1, 1, 1); c.fillRect(6, 13, 1, 1); c.fillRect(9, 13, 1, 1);
        });
        SpriteBank.item_lab_keycard = createPixelCanvas(16, 16, (c) => {
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(2, 12, 13, 2);
            c.fillStyle = '#1c2128'; c.fillRect(2, 4, 12, 8);
            c.fillStyle = '#e6edf3'; c.fillRect(3, 5, 10, 6);
            c.fillStyle = '#d93025'; c.fillRect(3, 5, 10, 2);
            c.fillStyle = '#d8b62f'; c.fillRect(4, 8, 3, 2);
            c.fillStyle = '#57606a'; c.fillRect(9, 8, 3, 1); c.fillRect(9, 10, 2, 1);
            c.fillStyle = '#1c2128'; c.fillRect(7, 2, 2, 3);
        });
        SpriteBank.item_story_dossier = createPixelCanvas(16, 16, (c) => {
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(2, 13, 12, 2);
            c.fillStyle = '#5b4a2a'; c.fillRect(2, 3, 12, 10);
            c.fillStyle = '#c9a65a'; c.fillRect(3, 4, 10, 8);
            c.fillStyle = '#e8d29a'; c.fillRect(3, 4, 10, 1);
            c.fillStyle = '#b02a2a'; c.fillRect(5, 6, 6, 2);
            c.fillStyle = '#5b4a2a'; c.fillRect(5, 9, 6, 1); c.fillRect(5, 11, 4, 1);
        });
        SpriteBank.item_story_recorder = SpriteBank.item_gov_recorder || createPixelCanvas(16, 16, (c) => {
            c.fillStyle = '#7a3a0c'; c.fillRect(2, 4, 12, 9);
            c.fillStyle = '#ff7b1a'; c.fillRect(3, 5, 10, 7);
        });
        SpriteBank.item_story_drive = createPixelCanvas(16, 16, (c) => {
            c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(2, 13, 12, 2);
            c.fillStyle = '#1c2128'; c.fillRect(2, 4, 12, 9);
            c.fillStyle = '#3f4a26'; c.fillRect(3, 5, 10, 7);
            c.fillStyle = '#7d8f4a'; c.fillRect(3, 5, 10, 1);
            c.fillStyle = '#e6edf3'; c.fillRect(4, 7, 4, 2);
            c.fillStyle = '#ff7b72'; c.fillRect(11, 10, 1, 1);
        });
    },

    // ================================================================== cheat menu ==============================
    buildStoryCheatRow(rows) {
        const row = document.createElement('div');
        row.className = 'cheat-row cheat-story';
        row.innerHTML = '<div><span class="set-label">★ MAIN STORY</span><span class="set-help">JUMP = start that main mission now (earlier ones count as done, no rewards). PART = complete the current part. KEYCARD = a Locked Laboratory keycard into HQ storage. LAB KIT = 4 Rad Protection kits + a Reactor Core into HQ storage.</span></div>';
        const wrap = document.createElement('div'); wrap.className = 'cheat-ev-btns';
        const sel = document.createElement('select'); sel.id = 'cheat-story-select'; sel.className = 'cheat-ev-select'; sel.title = 'Main mission';
        STORY_MISSIONS.forEach((m, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = `${m.phase ? 'P2' : i + 1}. ${m.title}`; sel.appendChild(o); });
        const mk = (id, label, tip, fn) => { const b = document.createElement('button'); b.className = 'cheat-ev-btn'; b.id = id; b.textContent = label; b.title = tip; b.addEventListener('click', () => { if (this.running) fn(); }); return b; };
        wrap.append(sel,
            mk('cheat-story-jump', 'JUMP', 'Start the chosen main mission now', () => this.cheatStoryJump(+sel.value)),
            mk('cheat-story-part', 'PART', 'Complete the current part of the main mission', () => this.cheatStoryPart()),
            mk('cheat-story-key', 'KEYCARD', 'A Locked Laboratory keycard into HQ storage', () => this.cheatStoryItems(['lab_keycard'])),
            mk('cheat-story-kit', 'LAB KIT', '4 Rad Protection kits and a Reactor Core into HQ storage', () => this.cheatStoryItems(['radprotect', 'radprotect', 'radprotect', 'radprotect', 'reactor_core'])));
        row.appendChild(wrap);
        rows.appendChild(row);
    },
    cheatStoryJump(i) {
        const S = this.storyState(), st = this.storyStage();
        if (st && this['stE_' + st.k]) this['stE_' + st.k](st, S.d, S, 'abandoned');
        S.done = STORY_MISSIONS.slice(0, i).map(m => m.id);
        S.mi = Math.max(0, Math.min(STORY_MISSIONS.length - 1, i)); S.st = -1; S.d = {}; S.m = {}; S.retryAt = null; S.nextAt = this.elapsedTime;
        S.phase = STORY_MISSIONS[S.mi].phase || 1;
        this._stT = 0; this._stSig = null;
        this.updateStory(0);
    },
    cheatStoryPart() {
        const S = this.storyState();
        if (S.st < 0) { S.nextAt = this.elapsedTime; this._stT = 0; this.updateStory(0); return; }
        if (S.retryAt) { S.retryAt = this.elapsedTime; this._stT = 0; this.updateStory(0); return; }
        const st = this.storyStage();
        if (!st || st.k === 'await') return;
        if (st.k === 'reactor' && this.njState) this.njState.reactorFixed = Math.max(1, Math.round(this.elapsedTime));
        if (st.k === 'breach') { this.showRadio('★ OPEN THE LOCKED LABORATORY FROM THE LAB SCREEN (KEYCARD BUTTON GIVES ONE).'); return; }
        this.storyAdvance();
        this._stSig = null; this.refreshStoryTracker(true);
    },
    cheatStoryItems(types) {
        if (!this.hqItems) this.hqItems = [];
        for (const t of types) { const rec = this.createSpecialItem(t); if (rec) { rec.state = 'hq'; this.hqItems.push(rec.id); } }
        this.markItemsChanged();
        this.showRadio(`★ CHEAT: ${types.length} ITEM${types.length > 1 ? 'S' : ''} PUT INTO HQ STORAGE.`);
    }
});
