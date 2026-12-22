// Dialogue system verification (owner checklist "New Dialogue System"): the box at the bottom of the screen, the line
// typed out letter by letter, the speaker's portrait top left, Morse-style blips, the intro greeting on every new game,
// controls (ENTER / click / SKIP; Q and WASD untouched), waiting under screens, saves, and lore added as data.
//   run:  node tests/dialogue.mjs   (after npm run build; part of npm test)   DLG_ONLY=2,5 runs only those sections
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || path.join(root, 'dist', 'index.html');
const url = target.startsWith('http') ? target : pathToFileURL(target).href;
const ONLY = process.env.DLG_ONLY ? new Set(process.env.DLG_ONLY.split(',').map(Number)) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? '  PASS' : '  FAIL'}  ${msg}`); if (!ok) failed++; };
const report = (o) => { for (const [k, v] of Object.entries(o)) check(v === true, k + (v === true ? '' : ` -> ${JSON.stringify(v)}`)); };

// a new game with the dialogue clock in the test's hands: the real rAF loop no longer ticks it, `tick(s)` does
async function open(start = 'experienced', viewport = { width: 1400, height: 860 }) {
    const page = await browser.newPage({ viewport });
    page.errors = [];
    page.on('pageerror', e => page.errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('net::')) page.errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.game);
    await page.evaluate(() => {
        localStorage.clear(); const g = window.game; g.settings = Object.assign({}, DEFAULT_SETTINGS);
        const real = g.tickDialogue.bind(g);
        g.tickDialogue = () => {};
        window.tick = (s, dt = 0.05) => { for (let i = 0; i < Math.round(s / dt); i++) real(dt); };
        window.blips = 0;
        const blip = sfx.playMorseBlip.bind(sfx);
        sfx.playMorseBlip = (...a) => { window.blips++; return blip(...a); };
        window.$ = (id) => document.getElementById(id);
        window.shown = () => $('dialogue-box').style.display !== 'none';
        window.R = (el) => (typeof el === 'string' ? $(el) : el).getBoundingClientRect();
        window.overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    });
    await page.click('#btn-deploy');
    await page.click(`.ss-card[data-start="${start}"]`);
    await page.evaluate(() => { game.paused = true; game.showEndModal = () => {}; });
    return page;
}
const section = (n, name) => { if (ONLY && !ONLY.has(n)) return false; console.log(`\n${n}. ${name}`); return true; };

if (section(1, 'Intro greeting, box, portrait, typing')) {
    const p = await open();
    report(await p.evaluate(() => {
        const o = {}, g = game;
        o['a new game queues the intro (Sergeant Cole, 6 lines)'] = g.dialogueActive() && g.dlg.cur.id === 'intro' && g.dlgLines(g.dlg.cur).length === 6 && g.dlgLines(g.dlg.cur).every(l => l.who === 'sgt_cole');
        o['it waits a moment before it appears'] = !shown();
        tick(1.3);
        o['the box pops up at the bottom of the screen'] = shown() && R('dialogue-box').bottom > innerHeight - 60 && Math.abs((R('dialogue-box').left + R('dialogue-box').right) / 2 - innerWidth / 2) < innerWidth * 0.12;
        o['the speaker is named'] = $('dlg-name').textContent === 'SGT. COLE' && $('dlg-role').textContent.length > 0 && $('dlg-count').textContent === '1/6';
        const face = R('dlg-face'), box = R('dialogue-box');
        o['the portrait sits in the top-left corner of the box'] = face.left - box.left < 20 && face.top - box.top < 20 && face.width >= 96;
        const d = $('dlg-face').getContext('2d').getImageData(0, 0, 64, 64).data;
        const cols = new Set(); for (let i = 0; i < d.length; i += 4) cols.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]);
        o['the portrait is drawn (detailed pixel art, not a flat placeholder): ' + cols.size + ' colours'] = cols.size >= 30;
        const full = g.dlgLines(g.dlg.cur)[0].text;
        const typed = () => $('dlg-shown').textContent;
        o['the words do not appear all at once'] = typed().length > 0 && typed().length < full.length * 0.4;
        o['the untyped rest is laid out but invisible (words never jump lines)'] = typed() + $('dlg-rest').textContent === full && getComputedStyle($('dlg-rest')).visibility === 'hidden';
        const h0 = R('dialogue-box').height, n0 = typed().length;
        tick(1);
        // speech pace: ~24 letters/s, plus a breath after , . ? ! (so one second holds 8–30 letters)
        o['typed at a speaking pace (' + DIALOGUE.cps + '/s + breaths): ' + (typed().length - n0) + ' letters in 1 s'] = DIALOGUE.cps >= 15 && DIALOGUE.cps <= 35 && typed().length - n0 >= 8 && typed().length - n0 <= 30;
        o['the box keeps its size while the line is typed'] = Math.abs(R('dialogue-box').height - h0) < 0.5;
        o['the speaker blips in Morse while talking'] = blips > 5;
        // the face talks and blinks
        const faces = new Set(); for (let i = 0; i < 40; i++) { tick(0.05); faces.add(g._dv.mouth); }
        o['the mouth moves while talking (closed / half / open)'] = faces.has(0) && (faces.has(1) || faces.has(2));
        tick(4);
        o['the line finishes'] = typed() === full && $('dialogue-box').classList.contains('done');
        const b = blips; tick(1);
        o['silence while the line is being read'] = blips === b && g._dv.mouth === 0;
        tick(DIALOGUE.holdMax + 0.5);
        o['after a reading pause the next line follows by itself'] = g.dlg.cur.i === 1 && $('dlg-count').textContent === '2/6';
        return o;
    }));
    // every line fits the box at 1024 x 640 (small screen) and is a plain, short human sentence
    report(await p.evaluate(() => ({
        'every intro line is short (<= 150 letters)': DIALOGUES.intro.lines.every(l => l.text.length <= 150),
        'Morse table covers every letter of the intro': DIALOGUES.intro.lines.every(l => [...l.text.toUpperCase()].filter(c => /[A-Z0-9]/.test(c)).every(c => MORSE[c]))
    })));
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
}

if (section(2, 'Controls: ENTER, click, SKIP; Q / WASD untouched')) {
    const p = await open();
    await p.evaluate(() => tick(1.6));
    const line = () => p.evaluate(() => ({ i: game.dlg.cur ? game.dlg.cur.i : -1, n: game._dv ? game._dv.n : -1, len: game._dv ? game._dv.len : -1 }));
    let a = await line();
    await p.keyboard.press('Enter');
    let b = await line();
    check(a.i === 0 && a.n < a.len && b.i === 0 && b.n === b.len, 'ENTER while typing shows the whole line at once');
    await p.keyboard.press('Enter'); await p.evaluate(() => tick(0.1));
    check((await line()).i === 1, 'ENTER on a finished line goes to the next one');
    await p.click('#dlg-text'); await p.click('#dlg-text'); await p.evaluate(() => tick(0.1));
    check((await line()).i === 2, 'clicking the box does the same (finish, then next)');
    const sel = await p.evaluate(() => game.selectedIds.size);
    await p.keyboard.press('q');
    check(await p.evaluate((s) => game.dialogueActive() && game.dlg.cur.i === 2 && game.selectedIds.size === 0 && s > 0, sel), 'Q stays the cancel key (deselects) and never skips the dialogue');
    const cam = await p.evaluate(() => ({ ...game.cam }));
    await p.keyboard.down('w'); await p.waitForTimeout(250); await p.keyboard.up('w');
    check(await p.evaluate((c) => game.cam.y < c.y && game.dialogueActive() && game.dlg.cur.i === 2, cam), 'W still moves the camera (and nothing else) while someone talks');
    const units = await p.evaluate(() => game.entities.filter(e => e.faction === 'player' && e.category === 'unit').length);
    await p.click('#dlg-skip');
    check(await p.evaluate(() => !game.dialogueActive() && !shown()), 'SKIP ends the conversation and hides the box');
    check(await p.evaluate((n) => game.entities.filter(e => e.faction === 'player' && e.category === 'unit').length === n && !game.isDragging, units), 'clicks on the box never reach the battlefield');
    check(await p.evaluate(() => game.playDialogue('intro') === false), 'the intro plays only once per game');
    // Enter without a dialogue does nothing harmful; focus never sits on the SKIP button
    await p.keyboard.press('Enter');
    check(await p.evaluate(() => document.activeElement !== $('dlg-skip') && game.running), 'ENTER with no dialogue is harmless; the box never takes focus');
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
}

if (section(3, 'Waiting under screens, tactical pause, game over')) {
    const p = await open();
    report(await p.evaluate(() => {
        const o = {}, g = game;
        tick(1.5);
        const n = g._dv.n;
        g.openTacticalMap(); tick(2);
        o['under the Tactical Map the line waits'] = g._dv.n === n;
        g.closeTacticalMap(); tick(0.5);
        o['and goes on when it closes'] = g._dv.n > n;
        const m = g._dv.n;
        g.openGuidebook(); tick(2); o['the Guidebook too'] = g._dv.n === m; g.closeGuidebook();
        g.openHome('briefing'); tick(2); o['the main menu too'] = g._dv.n === m; g.closeHome();
        g.paused = true; tick(0.5);
        o['the tactical pause does NOT stop the talking (orders and reading go together)'] = g._dv.n > m;
        return o;
    }));
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
}

if (section(4, 'Saves, main menu, new games')) {
    const p = await open();
    report(await p.evaluate(() => {
        const o = {}, g = game;
        o['ENTER during the lead-in never skips the first line unseen'] = g.advanceDialogue() === false && g.dlg.cur.i === 0;
        tick(1.5); for (let k = 0; k < 4; k++) { g.advanceDialogue(); tick(0.05); } tick(0.5);   // finish 1, 2 -> line 3 typing
        o['setup: line 3 of 6 is being typed'] = g.dlg.cur.i === 2 && g._dv.n > 0 && g._dv.n < g._dv.len;
        g.openHome('saves'); const okS = g.saveToSlot('slot2', false); const okL = g.loadFromSlot('slot2'); g.closeHome(); g.paused = true;
        o['save + load work'] = okS && okL;
        o['the conversation resumes at the start of the same line'] = g.dialogueActive() && g.dlg.cur.id === 'intro' && g.dlg.cur.i === 2 && !g._dv && !shown();
        tick(0.3);
        o['…and is typed again from its first letter'] = shown() && g._dv.n > 0 && g._dv.n < 12 && $('dlg-count').textContent === '3/6';
        o['the saved game remembers the intro was played'] = g.playDialogue('intro') === false;
        // an older save (no dialogue state) loads without any conversation and does not greet again
        const data = g.serializeGame(); delete data.state.dlg;
        g.restoreGame(data); g.paused = true; tick(2);
        o['an older save loads with no conversation (no greeting mid-game)'] = !g.dialogueActive() && !shown();
        g.endSession();
        o['RETURN TO MAIN MENU clears the box'] = !g.dialogueActive() && !shown() && !$('game-wrapper').classList.contains('dlg-open');
        return o;
    }));
    await p.click('#btn-deploy'); await p.click('.ss-card[data-start="easy"]');
    check(await p.evaluate(() => { game.paused = true; return game.dialogueActive() && game.dlg.cur.id === 'intro' && game.dlg.cur.i === 0; }), 'every new game greets the player (EASY too)');
    await p.evaluate(() => { game.openHome('briefing'); });
    await p.click('#btn-deploy'); await p.click('#btn-deploy'); await p.click('.ss-card[data-start="medium"]');
    check(await p.evaluate(() => game.dialogueActive() && game.dlg.cur.i === 0 && game.dlg.queue.length === 0), 'a second new game starts the intro afresh (nothing left over, nothing doubled)');
    check(await p.evaluate(() => { game.clearWorldUpdate(); return !game.dialogueActive() && !shown(); }), 'the legacy test helper clearWorldUpdate() leaves no conversation running');
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
}

if (section(5, 'Lore as data: new characters & conversations, queue, unknown speaker')) {
    const p = await open();
    report(await p.evaluate(() => {
        const o = {}, g = game;
        DIALOGUE_SPEAKERS.test_doc = { name: 'DR. TEST', role: 'FIELD HOSPITAL', color: '#79c0ff', pitch: 520, portrait: { skin: 'dark', head: 'hair', uniform: 'civ' } };
        DIALOGUES.test_scene = { lines: [{ who: 'test_doc', text: 'Second scene, first line.' }, { who: 'nobody_known', text: 'Who is this?' }] };
        o['a new conversation is queued behind the running one'] = g.playDialogue('test_scene') === true && g.dlg.cur.id === 'intro' && g.dlg.queue.length === 1;
        o['once-only by default'] = g.playDialogue('test_scene') === false;
        tick(1.5); g.skipDialogue(); tick(0.5);
        o['after the intro, the queued one plays'] = g.dlg.cur.id === 'test_scene' && $('dlg-name').textContent === 'DR. TEST';
        o['each character keeps the same box style, with their own accent colour'] = getComputedStyle($('dialogue-box')).getPropertyValue('--dlg-col').trim() === '#79c0ff';
        o['…and their own voice pitch'] = g._dv.pitch === 520;
        g.advanceDialogue(); g.advanceDialogue(); tick(0.3);
        o['an unknown speaker still works (name + silhouette portrait)'] = $('dlg-name').textContent === 'NOBODY_KNOWN' && g._dv.sp.portrait === null;
        g.advanceDialogue(); g.advanceDialogue();
        o['the box closes after the last line'] = !g.dialogueActive() && !shown();
        o['ad-hoc lines work too'] = g.playDialogue([{ who: 'sgt_cole', text: 'Hold the line.' }]) === true && g.dlg.cur.lines.length === 1;
        o['nothing to say = nothing happens'] = g.playDialogue('no_such_scene') === false && g.playDialogue([]) === false;
        o['text is set as text, never HTML'] = (g.endDialogue(), g.playDialogue([{ who: 'sgt_cole', text: '<b>x</b>' }]), tick(2), $('dlg-text').querySelector('b') === null);
        return o;
    }));
    check(p.errors.length === 0, 'no JS errors ' + p.errors.join(' | '));
    await p.close();
}

if (section(6, 'Layout: never over the side panels; radiation warning moves above')) {
    for (const vp of [{ width: 1400, height: 860 }, { width: 1024, height: 640 }, { width: 1920, height: 1080 }]) {
        const p = await open('experienced', vp);
        report(await p.evaluate((w) => {
            const o = {}, g = game;
            tick(1.5);
            const box = R('dialogue-box');
            o[`${w}: clear of the action panel`] = !overlap(box, R('action-panel'));
            o[`${w}: clear of the selection card`] = !overlap(box, R('selection-panel'));
            o[`${w}: on screen`] = box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
            g.toggleSelectionDetails(true); g.updateSelectionUI();
            o[`${w}: clear of the selection card with DETAILS open`] = getComputedStyle($('selection-panel')).display === 'none' || !overlap(R('dialogue-box'), R('selection-panel')) || innerWidth < 1100;
            g.toggleSelectionDetails(false);
            const rw = $('rad-warn'); rw.classList.remove('off'); rw.innerHTML = '<div class="rad-line">TEST</div>';
            o[`${w}: the radiation warning sits above the box`] = R(rw).bottom <= R('dialogue-box').top;
            return o;
        }, vp.width));
        check(p.errors.length === 0, `${vp.width}: no JS errors ` + p.errors.join(' | '));
        await p.close();
    }
}

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll dialogue checks passed.');
process.exit(failed ? 1 : 0);
