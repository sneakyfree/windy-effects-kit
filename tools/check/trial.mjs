#!/usr/bin/env node
// The trial run (part of windy-effects.mjs check): plays a pack in the real sandbox and says whether it works and how much it flashes.
//
//   node tools/check/trial.mjs <pack folder> [--only NAME] [--json] [--save DIR]
//   --seed N: this random pattern in all four scenes (without it each scene has its own).
//   --detail: says in which moment each count grew, and which count it was.
//   NAME: one of laptop, phone, laptop-reduced, phone-reduced, so that a long check runs side by side.        CHROME=/path/to/chrome for another browser
//
// The pack runs on a clock that this program moves by hand, 1/60 s at a time, and every single picture is looked at: a
// slow machine gives the same answer as a fast one. For the same reason this says nothing about how heavy a pack is.
// It runs code that strangers wrote: only on a throw-away machine, never on a server or on somebody's computer.
// The bar: every pack, every setting, phone and laptop, the worst second: at most 3 flashes, no large
// red one; with "reduce flashing" on, at most 1 whole one.
// Exit: 0 it works and is within the bar, 1 it is not, 2 this program could not do its work.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLab } from '../../web-stage/serve.mjs';
import { takeMessages } from '../../web-stage/public/take.js';
import { validatePack } from '../validate-pack.mjs';
import { LIMITS, packSum, within } from './bar.mjs';
import { FlashCount, FPS, readPng } from './flash-count.mjs';

const TAKE = JSON.parse(readFileSync(new URL('../../web-stage/public/voice/short-take.json', import.meta.url), 'utf8'));
const TAIL_S = 6;                                       // a finish may take this long; a pack that never ends is told so

/** Loud speech, `rate` syllables a second, the pitch jumping with every one: the hardest a voice can drive a pack. */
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
/** Every moment of the feed (contracts/windy.effect-feed.v1.md, section 4), each with time to show itself: a pack may flash in just one. */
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

/** Every start on the web has another random pattern, so every scene plays one of its own: never judge a pack by a single one. */
const SEEDS = [7, 101, 20271, 77003];
export const seedFor = (scene) => SEEDS[SCENES.indexOf(scene)] ?? SEEDS[0];

export const LAPTOP = { width: 1024, height: 768, device: { kind: 'desktop', os: 'linux', form: 'computer', orientation: 'landscape', battery_saver: false } };
export const PHONE = { width: 392, height: 844, device: { kind: 'phone', os: 'android', form: 'phone', orientation: 'portrait', battery_saver: false } };
export const RUNS = [
  { name: 'laptop', screen: LAPTOP, reduceFlashing: false }, { name: 'phone', screen: PHONE, reduceFlashing: false },
  { name: 'laptop-reduced', screen: LAPTOP, reduceFlashing: true }, { name: 'phone-reduced', screen: PHONE, reduceFlashing: true },
];

export const PAGE = '<!DOCTYPE html><title>Trial run</title><div id="mount"></div>';      // its style is set by script: the Gallery's rules allow no other

const packFrameOf = (page, id) => page.frames().find((f) => f.url().includes(`/p/${id}/`));

/** Half resolution is enough to count and much faster, but some browsers (Chrome and Edge 159) then show a pack only a quarter of
 *  the frame. So: half where the pack sees the whole screen, full everywhere else. */
async function pickScale(browser, lab, id) {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 0.5 }), page = await context.newPage();
  await page.goto(`${lab.galleryOrigin}/trial`);
  await page.evaluate((url) => new Promise((done) => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'; f.onload = done; f.src = url; document.body.append(f); }), `http://${id}.localhost:${lab.packsPort}/p/${id}/1.0.0/index.html`);
  const width = await packFrameOf(page, id).evaluate(() => innerWidth);
  await context.close();
  return width === 1024 ? 0.5 : 1;
}

/** Opens the pack in the real stage. `byHand`: its clock stands still and moves only with tick(). */
export async function openPack(browser, lab, id, { screen, reduceFlashing, scale = 1, byHand = true, behind = '', seed = 7, settings = {} }) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, deviceScaleFactor: scale });
  const page = await context.newPage(), complaints = [];
  page.on('pageerror', (error) => complaints.push(error.message.slice(0, 200)));
  if (byHand) await page.clock.install({ time: 0 });
  await page.goto(`${lab.galleryOrigin}/trial`);
  if (byHand) await page.clock.pauseAt(1000);           // install() alone lets the clock run on between our steps
  await page.evaluate(async ({ id: packId, port, reduceFlashing: reduce, device, behind: colour, seed: random, settings: more }) => {
    document.documentElement.style.background = colour;
    const { openStage, DEFAULT_SETTINGS } = await import('/stage.js');
    window.events = [];
    Object.assign(document.getElementById('mount').style, { position: 'fixed', inset: '0' });
    window.stage = openStage({ mount: document.getElementById('mount'), packId, url: `http://${packId}.localhost:${port}/p/${packId}/1.0.0/index.html`, seed: random,
      settings: { ...DEFAULT_SETTINGS, intensity: 1, reduce_flashing: reduce, ...more }, onEvent: (event) => window.events.push(event),
      device: () => device });
  }, { id, port: lab.packsPort, reduceFlashing, device: screen.device, behind, seed, settings });
  await page.evaluate(() => Object.assign(window.stage.frame.style, { width: '100%', height: '100%', border: '0' }));
  let now = 0, frame = 0;
  const tick = async () => { const to = Math.round((++frame * 1000) / FPS); if (byHand) await page.clock.runFor(to - now); now = to; };
  const events = () => page.evaluate(() => window.events);
  const failure = (list) => list.find((e) => e.type === 'failed')?.why;

  // the page loads in real time, so give the network its time before the clock moves on
  for (let i = 0; i < 10 * FPS && !(await events()).some((e) => e.type === 'ready' || e.type === 'failed'); i++) { await tick(); await new Promise((r) => setTimeout(r, byHand ? 5 : 17)); }
  const said = await events(), why = said.some((e) => e.type === 'ready') ? null : `it never said ready (${failure(said) || 'no answer in 10 s'})`;
  return { context, page, complaints, tick, events, failure, why, now: () => now, send: (messages) => page.evaluate((list) => list.forEach((m) => window.stage.send(m)), messages) };
}

/** What a creator needs to mend a scene over the bar: the second, the place, and what had just happened. */
function whereItFlashes(count, runName, worst, scene) {
  const [which, limit] = worst.red ? ['red', 0] : LIMITS[runName], at = count.where(which, limit);
  if (!at) return null;
  const seconds = (picture) => Math.round((picture / FPS) * 10) / 10, last = scene.messages.filter((m) => m.type === 'moment' && m.t <= (at.to * 1000) / FPS).at(-1);
  return { from: seconds(at.from), to: seconds(at.to), across: at.across, down: at.down, over: at.over, after: last.name, after_at: Math.round(last.t / 100) / 10 };
}

async function playScene(browser, lab, id, scene, { name: runName, screen, reduceFlashing }, scale, save, detail, seed) {
  const { context, page, complaints, tick, events, failure, why: never, now, send } = await openPack(browser, lab, id, { screen, reduceFlashing, scale, seed });
  if (never) { await context.close(); return { run: runName, scene: scene.name, ok: false, why: never, complaints }; }
  let said = [];

  // If the pack's clock moves by itself, every number below is wrong (2026-12-24: it did, and clean packs "flashed").
  const packFrame = packFrameOf(page, id), clock = () => packFrame.evaluate(() => performance.now());
  const before = await clock();
  await new Promise((r) => setTimeout(r, 60));
  if ((await clock()) !== before) throw new Error('the clock of the pack does not stand still between two pictures');

  const inside = await packFrame.evaluate(() => `${innerWidth} x ${innerHeight}`);
  if (inside !== `${screen.width} x ${screen.height}`) throw new Error(`the pack sees a screen of ${inside}, not ${screen.width} x ${screen.height}: only a part of it would be counted`);

  const count = new FlashCount(screen.width, screen.height), start = now(), last = scene.messages.at(-1).t;
  const landing = scene.finish ? scene.messages.find((m) => m.name === 'paste')?.t : undefined;
  let next = 0, done = false, talking = null, seen = '';
  while (now() - start <= last || (scene.finish && !done && now() - start < last + TAIL_S * 1000)) {
    const t = now() - start, due = [];
    if (talking === null && t >= landing) talking = count.worst().general;      // up to here only the voice; the finish comes now
    while (next < scene.messages.length && scene.messages[next].t <= t) due.push(scene.messages[next++]);
    if (due.length) await send(due);
    await tick();
    const picture = await page.screenshot({ type: 'png', omitBackground: true, scale: 'device', animations: 'allow', caret: 'initial' });
    count.push(readPng(picture));
    if (save && count.frames % 30 === 0) writeFileSync(join(save, `${id}-${runName}-${SCENES.indexOf(scene)}-${String(count.frames).padStart(4, '0')}.png`), picture);
    if (detail && count.frames % 6 === 0) { const tells = count.detail(); if (tells !== seen) console.log(`   ${runName}, ${scene.name}, ${(count.frames / FPS).toFixed(1)} s: ${seen = tells}`); }
    if (count.frames % 15 === 0) { said = await events(); if (failure(said)) break; done = next === scene.messages.length && said.some((e) => e.type === 'done'); }
  }
  said = await events();
  await context.close();
  const why = failure(said) ? `it stopped (${failure(said)})` : scene.finish && !done ? `it never said done, ${TAIL_S} s after the words landed` : null;
  const worst = count.worst(), fits = within(runName, worst), where = fits ? null : whereItFlashes(count, runName, worst, scene);
  return { run: runName, scene: scene.name, ok: !why, within_bar: fits, ...(where ? { where } : {}), ...(why ? { why } : {}), pictures: count.frames, ...worst, ...(talking === null ? {} : { talking }), complaints };
}

/** { ok, within_bar, scenes } for a pack folder that has passed validatePack. `only`: the name of one run. */
export async function trial(dir, { browser, save, only, detail, seed } = {}) {
  const { manifest } = validatePack(dir), id = manifest.id;
  const lab = await startLab({ folders: { [id]: resolve(dir) }, pages: { '/trial': PAGE } });
  try {
    const scenes = [], scale = await pickScale(browser, lab, id);
    for (const run of RUNS) if (!only || run.name === only) scenes.push(...await Promise.all(SCENES.map((scene) => playScene(browser, lab, id, scene, run, scale, save, detail, seed ?? seedFor(scene)))));
    return { ok: scenes.every((s) => s.ok), within_bar: scenes.every((s) => s.ok && s.within_bar), scenes };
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

/** The number that counts for this run, and how much room is left below the limit. */
const flashes = (s) => {
  const [which, limit] = LIMITS[s.run], got = s[which];
  return `${got} flash${got === 1 ? '' : 'es'} in the worst second, ${limit} allowed${got === limit && limit > 1 ? ', NO ROOM LEFT' : ''}${s.red ? `, and ${s.red} large red, 0 allowed` : ''}`;
};

/** The browser as every check starts it. Linux without a graphics chip: Mesa draws, 2.5 times faster than SwiftShader. */
export async function launch() {
  const { chromium } = await import('playwright');
  return chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--site-per-process', ...(process.platform === 'linux' ? ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] : process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : ['--ignore-gpu-blocklist', '--disable-component-update', '--disable-background-networking', '--disable-sync', '--disable-default-apps', '--disable-extensions', '--disable-domain-reliability', '--disable-client-side-phishing-detection'])] });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), option = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : null);
  const save = option('--save'), only = option('--only'), seed = Number(option('--seed')) || undefined, dir = args.find((a) => !a.startsWith('--'));
  if (only && !RUNS.some((run) => run.name === only)) { console.error(`--only: one of ${RUNS.map((run) => run.name).join(', ')}`); process.exit(2); }
  if (!dir) { console.error('usage: node tools/check/trial.mjs <pack folder> [--only NAME] [--json] [--save DIR]'); process.exit(2); }
  const form = validatePack(dir);
  if (form.errors.length) { form.errors.forEach((e) => console.log(`NO  ${e.message}`)); process.exit(1); }
  if (save) mkdirSync(save, { recursive: true });
  try {
    const browser = await launch();
    const chip = await wakeGraphics(browser);
    const result = await trial(dir, { browser, save, only, seed, detail: args.includes('--detail') });
    await browser.close();
    if (args.includes('--json')) console.log(JSON.stringify({ pack: basename(resolve(dir)), version: form.manifest.version, sum: packSum(dir), chip, seeds: seed ? [seed] : SEEDS, ...result }, null, 1));
    else {
      console.log(`drawn by: ${chip}`);
      for (const s of result.scenes) { console.log(`${s.ok && s.within_bar ? 'ok ' : 'NO '} ${s.run}, scene ${SCENES.findIndex((one) => one.name === s.scene) + 1}, ${s.scene}: ${s.why || `${flashes(s)} (${s.pictures} pictures)`}${s.complaints.length ? ` | errors: ${s.complaints[0]}` : ''}`); if (s.where) console.log(`    where: ${s.where.from} to ${s.where.to} s, after "${s.where.after}" at ${s.where.after_at} s; ${s.where.across.join(' to ')} % across, ${s.where.down.join(' to ')} % down the screen; seen over a ${s.where.over} page`); }
      const look = result.scenes.find((s) => s.where);
      if (look) console.log(`See the first one: node tools/check/pictures.mjs ${dir} --scene ${SCENES.findIndex((one) => one.name === look.scene) + 1} --box ${[...look.where.across, ...look.where.down].join(',')} --at ${[0, 1, 2, 3].map((i) => (look.where.from + ((look.where.to - look.where.from) * i) / 3).toFixed(2)).join(',')}${look.run.endsWith('-reduced') ? '' : ' --bright'}${look.where.over === 'white' ? ' --white' : ''}`);
      console.log(`${result.ok ? 'WORKS' : 'DOES NOT WORK'}, ${result.within_bar ? 'within the bar' : 'OVER THE BAR'}`);
    }
    process.exit(result.within_bar ? 0 : 1);
  } catch (error) { console.error(`the trial run itself failed: ${error.message.split('\n')[0]}`); process.exit(2); }
}
