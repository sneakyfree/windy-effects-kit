#!/usr/bin/env node
// The trial run: plays a pack in the real sandbox and says one thing, whether it works. It starts, it keeps running through every
// stage of a dictation, on a computer's screen and a phone's, and it says when it is done. How it looks is the creator's business.
//
//   node tools/check/trial.mjs <pack folder> [--only laptop|phone] [--json]        CHROME=/path/to/chrome for another browser
//
// The pack runs on a clock that this program moves by hand, so a slow machine gives the same answer as a fast one.
// Your own pack: on your own computer. A stranger's pack is a stranger's code: only on a throw-away machine.
// Exit: 0 it works, 1 it does not, 2 this program could not do its work.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLab } from '../../web-stage/serve.mjs';
import { takeMessages } from '../../web-stage/public/take.js';
import { validatePack } from '../validate-pack.mjs';

export const FPS = 60;
const TAKE = JSON.parse(readFileSync(new URL('../../web-stage/public/voice/short-take.json', import.meta.url), 'utf8'));
const TAIL_S = 60;                                      // a finish may be long; a pack that never ends is told so
const HANG_S = 60;                                      // real seconds without a single step forward; a large film on a slow computer may take minutes for a scene

/** Loud speech, `rate` syllables a second, the pitch jumping with every one. */
function shout({ rate, seconds, everySeconds = 0, talkSeconds = seconds, words }) {
  const messages = [{ type: 'moment', name: 'start', t: 0 }];
  for (let i = 0; i < seconds * FPS; i++) {
    const t = (i * 1000) / FPS, into = everySeconds ? t % (everySeconds * 1000) : t, syllable = (t % (1000 / rate)) / (1000 / rate);
    if (into < talkSeconds * 1000) messages.push({ type: 'voice', t, level: 0.12 + 0.88 * Math.exp(-syllable * 3.2), pitch: Math.floor((t * rate) / 1000) % 2 ? 0.95 : 0.45, edge: i % 40 < 6 ? 0.8 : 0.05, beat: syllable < 0.1 ? 1 : 0 });
  }
  for (let s = everySeconds; everySeconds && s < seconds; s += everySeconds) messages.push({ type: 'moment', name: 'start', t: s * 1000 });
  for (let s = 0; s < seconds; s += everySeconds || seconds) {
    const t = (s + talkSeconds) * 1000;
    messages.push({ type: 'moment', name: 'stop', t, durationSec: talkSeconds }, { type: 'moment', name: 'paste', t: t + 1, wordCount: words });
  }
  return messages.sort((a, b) => a.t - b.t);
}
/** Every moment of the feed (FEED.md in the kit), each with time to show itself. */
function everyMoment() {
  const speech = shout({ rate: 4, seconds: 7.8 }).filter((m) => m.type === 'voice').map((m) => (m.t < 3000 || (m.t >= 5000 && m.t < 5800) ? { ...m, level: m.level * 0.6 } : { ...m, level: 0, edge: 0, beat: 0 }));
  const moments = [['start', 0], ['during', 300, { n: 1 }], ['warning', 600, { secondsLeft: 30 }], ['warning', 1800, { secondsLeft: 15 }], ['stop', 3000, { durationSec: 3 }],
    ['process', 3050, { durationSec: 3 }], ['process', 3400, { durationSec: 3 }], ['words', 3500, { count: 12, timings: Array.from({ length: 12 }, (_, i) => ({ t0: 200 + i * 220, t1: 380 + i * 220 })) }], ['paste', 3500, { wordCount: 12 }], ['send', 4300],
    ['start', 5000], ['cancel', 5800, { reason: 'error' }]].map(([name, t, more]) => ({ type: 'moment', name, t, ...more }));
  return [...speech, ...moments].sort((a, b) => a.t - b.t);
}
/** For pictures only: is it dark in a silence, and does the voice wake it? */
export const SILENCE = { name: 'a silence of 3 s, then talking', messages: shout({ rate: 4, seconds: 6, words: 12 }).map((m) => (m.type === 'voice' && m.t < 3000 ? { ...m, level: 0, edge: 0, beat: 0 } : m)), finish: true };
export const SCENES = [
  { name: 'a sentence', messages: takeMessages(TAKE), finish: true },
  { name: 'shouting, 7 syllables a second, then 140 words', messages: shout({ rate: 7, seconds: 3, words: 140 }), finish: true },
  { name: 'a new start every 1.6 s, before the finish is over', messages: shout({ rate: 4, seconds: 6.4, everySeconds: 1.6, talkSeconds: 0.9, words: 140 }) },
  { name: 'every moment there is', messages: everyMoment() },
];

/** Every start on the web has another random pattern, so every scene plays one of its own: never judge a pack by a single one.
 *  (2026-12-25: until then all four had 7. The first five packs were counted with 7, 101, 20271 and 77003 in every scene.) */
const SEEDS = [7, 101, 20271, 77003];
export const seedFor = (scene) => SEEDS[SCENES.indexOf(scene)] ?? SEEDS[0];

export const LAPTOP = { width: 1024, height: 768, device: { kind: 'desktop', os: 'linux', form: 'computer', orientation: 'landscape', battery_saver: false } };
export const PHONE = { width: 392, height: 844, device: { kind: 'phone', os: 'android', form: 'phone', orientation: 'portrait', battery_saver: false } };
export const RUNS = [{ name: 'laptop', screen: LAPTOP }, { name: 'phone', screen: PHONE }];

export const PAGE = '<!DOCTYPE html><title>Trial run</title><div id="mount"></div>';      // its style is set by script: the Gallery's rules allow no other

const packFrameOf = (page, id) => page.frames().find((f) => f.url().includes(`/p/${id}/`));

/** Opens the pack in the real stage. `byHand`: its clock stands still and moves only with tick(). */
export async function openPack(browser, lab, id, { screen, scale = 1, byHand = true, behind = '', seed = 7, settings = {} }) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, deviceScaleFactor: scale });
  const page = await context.newPage(), complaints = [];
  page.on('pageerror', (error) => complaints.push(error.message.slice(0, 200)));
  if (byHand) await page.clock.install({ time: 0 });
  await page.goto(`${lab.galleryOrigin}/trial`);
  if (byHand) await page.clock.pauseAt(60000);          // install() alone lets the clock run on between our steps; a minute, because it cannot go back and a slow page needs its seconds
  await page.evaluate(async ({ id: packId, port, device, behind: colour, seed: random, settings: more }) => {
    document.documentElement.style.background = colour;
    const { openStage, DEFAULT_SETTINGS } = await import('/stage.js');
    window.events = [];
    Object.assign(document.getElementById('mount').style, { position: 'fixed', inset: '0' });
    window.stage = openStage({ mount: document.getElementById('mount'), packId, url: `http://${packId}.localhost:${port}/p/${packId}/1.0.0/index.html`, seed: random,
      settings: { ...DEFAULT_SETTINGS, intensity: 1, ...more }, onEvent: (event) => window.events.push(event),
      device: () => device });
  }, { id, port: lab.packsPort, device: screen.device, behind, seed, settings });
  await page.evaluate(() => Object.assign(window.stage.frame.style, { width: '100%', height: '100%', border: '0' }));
  let now = 0, frame = 0;
  const tick = async () => { const to = Math.round((++frame * 1000) / FPS); if (byHand) await page.clock.runFor(to - now); now = to; };
  const events = () => page.evaluate(() => window.events);
  const failure = (list) => list.find((e) => e.type === 'failed')?.why;

  // the page loads in real time, so give the network its time before the clock moves on
  // (a large pack says how far it is; the stage itself ends the wait when it gets no further)
  const waits = (list, i) => !list.some((e) => e.type === 'ready' || e.type === 'failed') && (i < 10 * FPS || list.some((e) => e.type === 'loading'));
  for (let i = 0; i < 300 * FPS && waits(await events(), i); i++) { await tick(); await new Promise((r) => setTimeout(r, byHand ? 5 : 17)); }
  const said = await events(), why = said.some((e) => e.type === 'ready') ? null : `it never said ready (${failure(said) || 'no answer in 10 s'})`;
  const plays = said.some((e) => e.type === 'ready' && e.plays);
  return { context, page, complaints, tick, events, failure, why, plays, now: () => now, send: (messages) => page.evaluate((list) => list.forEach((m) => window.stage.send(m)), messages) };
}

const HANGS = 'it hangs: no answer any more';
const oneByOne = async (plays) => { const done = []; for (const play of plays) done.push(await play()); return done; };
/** mp4 or aac inside. Playwright's own Chromium plays neither (their makers ask for a licence); the browsers people use do. */
const hasFilm = (dir) => readdirSync(dir, { recursive: true }).some((file) => /\.(mp4|m4v|mov|m4a|aac)$/i.test(file));

/** Waits for the play to end. true: its clock has not moved for HANG_S real seconds. */
async function hangs(pack, playing) {
  let timer, seen = pack.now(), since = Date.now();
  const stuck = new Promise((done) => { timer = setInterval(() => { if (pack.now() !== seen) { seen = pack.now(); since = Date.now(); } else if (Date.now() - since > HANG_S * 1000) done(true); }, 1000); });
  try { return await Promise.race([playing.then(() => false), stuck]); } finally { clearInterval(timer); }
}

async function playScene(browser, lab, id, scene, { name: run, screen }, seed) {
  const pack = await openPack(browser, lab, id, { screen, seed }), { page, complaints, tick, events, failure, now, send } = pack;
  let said = [], done = false, why = pack.why;
  const play = async () => {
    const start = now(), last = scene.messages.at(-1).t;
    let next = 0;
    for (let n = 1; now() - start <= last || (scene.finish && !done && now() - start < last + TAIL_S * 1000); n++) {
      const due = [];
      while (next < scene.messages.length && scene.messages[next].t <= now() - start) due.push(scene.messages[next++]);
      if (due.length) await send(due);
      await tick();
      if (n % 15 === 0) { said = await events(); if (failure(said)) break; done = next === scene.messages.length && said.some((e) => e.type === 'done'); }
    }
    said = await events();
    why = failure(said) ? `it stopped (${failure(said)})` : scene.finish && !done ? `it never said done, ${TAIL_S} s after the words landed` : null;
  };
  if (!why && await hangs(pack, play())) why = HANGS;
  await Promise.race([pack.context.close(), new Promise((r) => setTimeout(r, 5000).unref())]);
  return { run, scene: scene.name, ok: !why, ...(why ? { why } : {}), complaints, plays: pack.plays };
}

/**
 * Does it keep more memory with every dictation? Short dictations, one after the other, in one open pack; after each the browser cleans up and is
 * asked what is still held (script, buffers, WebAssembly; not the graphics chip). A NOTE for its maker and a number for us, never a no: a large
 * effect that fetches another world each time grows honestly, and makers build it however they want.
 */
const AGAIN = { name: 'dictation after dictation: does it keep more every time?', times: 8, step: 8e6, most: 600e6 };
export function eats(held) {
  const more = held.slice(1).map((bytes, i) => bytes - held[i]), last = more.slice(-5);
  const all = held.at(-1) - held[0], each = `${Math.round(all / more.length / 1e6)} MB`;
  return all > AGAIN.most || (more.length >= AGAIN.times - 1 && last.every((bytes) => bytes > AGAIN.step)) ? `it keeps about ${each} more with every dictation. On a phone that can end the app, and the person's words come without it` : null;
}
async function playAgain(browser, lab, id, { name: run, screen }) {
  const pack = await openPack(browser, lab, id, { screen }), held = [];
  let note = null;
  let why = pack.why;
  const play = async () => {
    const frame = packFrameOf(pack.page, id), cdp = await pack.context.newCDPSession(frame);
    const messages = shout({ rate: 4, seconds: 0.8, words: 12 });
    for (let take = 0; take < AGAIN.times && !why && !note; take++) {
      const start = pack.now(); let next = 0;
      while (pack.now() - start < 1600) {
        const due = []; while (next < messages.length && messages[next].t <= pack.now() - start) due.push(messages[next++]);
        if (due.length) await pack.send(due);
        await pack.tick();
      }
      const stopped = pack.failure(await pack.events());
      if (stopped) { why = `it stopped (${stopped})`; return; }
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize, backingStorageSize = 0, embedderHeapUsedSize = 0 } = await cdp.send('Runtime.getHeapUsage');
      held.push(usedSize + backingStorageSize + embedderHeapUsedSize);
      if (take) note = eats(held);                         // it stops here: this computer is not to be filled up either
    }
  };
  if (!why && await hangs(pack, play().catch((error) => { why = why || `it broke down (${error.message.split('\n')[0].slice(0, 80)})`; }))) why = HANGS;
  await Promise.race([pack.context.close(), new Promise((r) => setTimeout(r, 5000).unref())]);
  return { run, scene: AGAIN.name, ok: !why, ...(why ? { why } : {}), ...(note ? { note } : {}), held: held.map((bytes) => Math.round(bytes / 1e5) / 10), complaints: pack.complaints };
}

/** The scenes one run answers with, in this order: the shop's carrier counts on it (tools/shop/carrier.mjs). */
const again = (name) => name === RUNS[0].name;
export const scenesOf = (name) => [...SCENES.map((scene) => scene.name), ...(again(name) ? [AGAIN.name] : [])];

/** { ok, plays, scenes } for a pack folder that has passed validatePack. `only`: the name of one run. */
export async function trial(dir, { browser, only, seed } = {}) {
  const id = validatePack(dir).manifest.id, lab = await startLab({ folders: { [id]: resolve(dir) }, pages: { '/trial': PAGE } });
  try {
    const due = RUNS.filter((run) => !only || run.name === only).flatMap((run) => [...SCENES.map((scene) => () => playScene(browser, lab, id, scene, run, seed ?? seedFor(scene))),
      ...(again(run.name) ? [() => playAgain(browser, lab, id, run)] : [])]);
    // all at once is quick; a film is heavy without a graphics chip, so its scenes come one after the other
    const scenes = hasFilm(dir) ? await oneByOne(due) : await Promise.all(due.map((play) => play()));
    // "It hangs" is never said of a computer that was only too busy: one of them is tried again alone, and if that one works, so are the others.
    const hung = scenes.flatMap((scene, i) => (scene.why === HANGS ? [i] : []));
    for (const i of hung) { scenes[i] = await due[i](); if (scenes[i].why === HANGS) break; }
    // plays: it says of itself that it is a game. Measured here, never believed from the author's SKILL.md.
    return { ok: scenes.every((s) => s.ok), plays: scenes.some((s) => s.plays), scenes };
  } finally { lab.close(); }
}

/** One page alone first: on a small Windows laptop three at once, at the very start, got no graphics at all (2026-12-25), and
 *  the packs looked broken. Answers which chip or program draws. */
export async function wakeGraphics(browser) {
  const page = await browser.newPage();
  const chip = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'), more = gl?.getExtension('WEBGL_debug_renderer_info'); return gl && gl.getParameter(more ? more.UNMASKED_RENDERER_WEBGL : gl.RENDERER); });
  await page.close();
  if (!chip) throw new Error('this browser has no WebGL2 here, so it cannot judge a pack');
  return chip;
}

/** The browser as every check starts it. Linux without a graphics chip: Mesa draws, 2.5 times faster than SwiftShader. */
export async function launch(dir = null) {
  const { chromium } = await import('playwright');
  const film = dir && !process.env.CHROME && hasFilm(dir);      // such a pack is tried in an installed Chrome or Edge
  for (const channel of film ? ['chrome', 'msedge'] : []) { try { return installed(await chromium.launch({ channel, args: ARGS })); } catch { /* it is not installed here */ } }
  if (film) console.error('NOTE: this pack has mp4, mov or aac files. The browser of this check cannot play them, Chrome and Edge can: install Chrome (npx playwright install chrome) and run this again.');
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ARGS });
  return process.env.CHROME ? installed(browser) : browser;
}
/** An installed Chrome or Edge draws a page from another address at half its size when we ask for a sharp phone screen (deviceScaleFactor 2):
 *  the effect fills a quarter. Playwright's own does not. Pictures ask here how sharp they may be. */
const INSTALLED = new WeakSet(), installed = (browser) => { INSTALLED.add(browser); return browser; };
export const sharpness = (browser, wanted) => (INSTALLED.has(browser) ? 1 : wanted);
const ARGS = ['--site-per-process', ...(process.platform === 'linux' ? ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] : process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : ['--ignore-gpu-blocklist', '--disable-component-update', '--disable-background-networking', '--disable-sync', '--disable-default-apps', '--disable-extensions', '--disable-domain-reliability', '--disable-client-side-phishing-detection'])];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), option = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : null);
  const only = option('--only'), dir = args.find((a) => !a.startsWith('--')), json = args.includes('--json');
  if (!dir || (only && !RUNS.some((run) => run.name === only))) { console.error('usage: node tools/check/trial.mjs <pack folder> [--only laptop|phone] [--json]'); process.exit(2); }
  const form = validatePack(dir);
  if (form.errors.length) { if (json) console.log(JSON.stringify({ form_errors: form.errors.length })); else form.errors.forEach((e) => console.log(`NO  ${e.message}`)); process.exit(1); }
  try {
    const browser = await launch(dir), chip = await wakeGraphics(browser), result = await trial(dir, { browser, only });
    if (json) console.log(JSON.stringify({ pack: basename(resolve(dir)), version: form.manifest.version, chip, ...result }, null, 1));
    else for (const s of result.scenes) console.log(`${s.ok ? 'ok ' : 'NO '} ${s.run}, scene ${SCENES.findIndex((one) => one.name === s.scene) + 1 || SCENES.length + 1}, ${s.scene}: ${s.why || 'it works'}${s.complaints.length ? ` | errors: ${s.complaints[0]}` : ''}${s.note ? `\nLOOK  ${s.note}.` : ''}`);
    process.exit(result.ok ? 0 : 1);
  } catch (error) { console.error(`the trial run itself failed: ${error.message.split('\n')[0]}`); process.exit(2); }
}
