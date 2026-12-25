#!/usr/bin/env node
// The trial run: plays a pack in the real sandbox and says one thing, whether it works. It starts, it keeps running through every
// stage of a dictation, on a computer's screen and a phone's, and it says when it is done. How it looks is the creator's business.
//
//   node tools/check/trial.mjs <pack folder> [--only laptop|phone] [--json]        CHROME=/path/to/chrome for another browser
//
// The pack runs on a clock that this program moves by hand, so a slow machine gives the same answer as a fast one.
// Your own pack: on your own computer. A stranger's pack is a stranger's code: only on a throw-away machine.
// Exit: 0 it works, 1 it does not, 2 this program could not do its work.
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLab } from '../../web-stage/serve.mjs';
import { takeMessages } from '../../web-stage/public/take.js';
import { validatePack } from '../validate-pack.mjs';

export const FPS = 60;
const TAKE = JSON.parse(readFileSync(new URL('../../web-stage/public/voice/short-take.json', import.meta.url), 'utf8'));
const TAIL_S = 60;                                      // a finish may be long; a pack that never ends is told so
const HANG_S = 120;                                     // real seconds: a scene takes about ten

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
  if (byHand) await page.clock.pauseAt(1000);           // install() alone lets the clock run on between our steps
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
  return { context, page, complaints, tick, events, failure, why, now: () => now, send: (messages) => page.evaluate((list) => list.forEach((m) => window.stage.send(m)), messages) };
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
  if (!why) { let timer; await Promise.race([play(), new Promise((r) => { timer = setTimeout(() => { why = 'it hangs: no answer any more'; r(); }, HANG_S * 1000); })]); clearTimeout(timer); }
  await Promise.race([pack.context.close(), new Promise((r) => setTimeout(r, 5000).unref())]);
  return { run, scene: scene.name, ok: !why, ...(why ? { why } : {}), complaints };
}

/** { ok, scenes } for a pack folder that has passed validatePack. `only`: the name of one run. */
export async function trial(dir, { browser, only, seed } = {}) {
  const id = validatePack(dir).manifest.id, lab = await startLab({ folders: { [id]: resolve(dir) }, pages: { '/trial': PAGE } });
  try {
    const scenes = (await Promise.all(RUNS.filter((run) => !only || run.name === only).flatMap((run) => SCENES.map((scene) => playScene(browser, lab, id, scene, run, seed ?? seedFor(scene)))))).flat();
    return { ok: scenes.every((s) => s.ok), scenes };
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
export async function launch() {
  const { chromium } = await import('playwright');
  return chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--site-per-process', ...(process.platform === 'linux' ? ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] : process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : ['--ignore-gpu-blocklist', '--disable-component-update', '--disable-background-networking', '--disable-sync', '--disable-default-apps', '--disable-extensions', '--disable-domain-reliability', '--disable-client-side-phishing-detection'])] });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), option = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : null);
  const only = option('--only'), dir = args.find((a) => !a.startsWith('--')), json = args.includes('--json');
  if (!dir || (only && !RUNS.some((run) => run.name === only))) { console.error('usage: node tools/check/trial.mjs <pack folder> [--only laptop|phone] [--json]'); process.exit(2); }
  const form = validatePack(dir);
  if (form.errors.length) { if (json) console.log(JSON.stringify({ form_errors: form.errors.length })); else form.errors.forEach((e) => console.log(`NO  ${e.message}`)); process.exit(1); }
  try {
    const browser = await launch(), chip = await wakeGraphics(browser), result = await trial(dir, { browser, only });
    if (json) console.log(JSON.stringify({ pack: basename(resolve(dir)), version: form.manifest.version, chip, ...result }, null, 1));
    else for (const s of result.scenes) console.log(`${s.ok ? 'ok ' : 'NO '} ${s.run}, scene ${SCENES.findIndex((one) => one.name === s.scene) + 1}, ${s.scene}: ${s.why || 'it works'}${s.complaints.length ? ` | errors: ${s.complaints[0]}` : ''}`);
    process.exit(result.ok ? 0 : 1);
  } catch (error) { console.error(`the trial run itself failed: ${error.message.split('\n')[0]}`); process.exit(2); }
}
