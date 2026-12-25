#!/usr/bin/env node
// Pictures of a pack without a screen, for an agent: on a computer and on a phone, while the voice speaks and after the words land.
//
//   node tools/check/pictures.mjs <pack folder> [--scene N] [--at 1.5,3,4.2] [--bright] [--white] [--out DIR]
//   --scene: 1 to 4, the scenes of the check (1 is a spoken sentence); 5 is a silence, then talking.   --at: seconds into the scene.
//   --bright: "less flashing" off (it is on unless the person turned it off).   --white: a white page behind the pack, not black.
//   --reduce-motion, --quality 1 to 3, --battery-saver: what a person may have chosen.
//   --box 33,66,50,83: draws a frame there, in percent across and down (the check tells the place).
// The folder holds the pictures of the last run only.
//
// The pictures come from the same clock moved by hand as the check, so "5.2 s" means the same in both. At the end the pack runs
// once in real time and this program says how many pictures a second it made here.
// Exit: 0 the pictures are there, 1 the pack did not work, 2 this program could not do its work.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLab } from '../../web-stage/serve.mjs';
import { validatePack } from '../validate-pack.mjs';
import { LAPTOP, launch, openPack, PAGE, PHONE, SCENES, seedFor, SILENCE, wakeGraphics } from './trial.mjs';

const SIZES = { laptop: { screen: LAPTOP, scale: 1 }, phone: { screen: PHONE, scale: 2 } };

/** Where to look when nobody says: a spoken sentence twice in the middle and four times after its words land; else every second. */
export function timesFor(scene) {
  const landing = scene.finish && scene.messages.find((m) => m.name === 'paste').t / 1000, end = scene.messages.at(-1).t / 1000;
  if (!landing) return Array.from({ length: Math.floor(end) }, (_, i) => i + 1);
  return [landing * 0.4, landing * 0.8, landing + 0.3, landing + 0.8, landing + 1.5, landing + 2.5].map((t) => Math.round(t * 10) / 10);
}

async function shoot(browser, lab, id, scene, size, { at, bright, white, out, settings, saver, box }) {
  const { screen, scale } = SIZES[size], pack = await openPack(browser, lab, id, { screen: { ...screen, device: { ...screen.device, battery_saver: saver } }, scale, settings, seed: seedFor(scene), reduceFlashing: !bright, behind: white ? '#fff' : '#000' }), shots = [];
  try {
    if (pack.why) return { why: pack.why, complaints: pack.complaints };
    if (box) await pack.page.evaluate(([left, right, top, bottom]) => { const frame = document.createElement('div'); Object.assign(frame.style, { position: 'fixed', left: `${left}%`, width: `${right - left}%`, top: `${top}%`, height: `${bottom - top}%`, border: '2px solid #f0f', boxSizing: 'border-box', zIndex: 9 }); document.body.append(frame); }, box);
    const start = pack.now();
    let next = 0;
    for (const seconds of at) {
      while (pack.now() - start < seconds * 1000) {
        const due = [];
        while (next < scene.messages.length && scene.messages[next].t <= pack.now() - start) due.push(scene.messages[next++]);
        if (due.length) await pack.send(due);
        await pack.tick();
      }
      const why = pack.failure(await pack.events());
      if (why) return { why: `it stopped (${why})`, complaints: pack.complaints };
      const last = scene.messages.slice(0, next).filter((m) => m.type === 'moment').at(-1), file = join(out, `${size}-${seconds.toFixed(2)}s.png`);
      const data = await pack.page.screenshot({ path: file, animations: 'allow' });
      shots.push({ file, data, says: `${size}, ${seconds.toFixed(2)} s, after "${last?.name ?? 'nothing'}"` });
    }
    return { shots, complaints: pack.complaints };
  } finally { await pack.context.close(); }
}

/** One picture of them all, to be looked at first. */
async function sheet(browser, shots, file) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 400 } });
  await page.setContent(`<body style="margin:0;background:#444;color:#fff;font:14px sans-serif;display:flex;flex-wrap:wrap;gap:8px;padding:8px">${shots.map((s) => `<figure style="margin:0"><img style="display:block;height:360px" src="data:image/png;base64,${s.data.toString('base64')}"><figcaption>${s.says}</figcaption></figure>`).join('')}`);
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
}

/** Pictures a second in real time, as the pack itself tells the stage. */
async function speed(browser, lab, id, size) {
  const pack = await openPack(browser, lab, id, { ...SIZES[size], reduceFlashing: true, byHand: false });
  try {
    if (pack.why) return null;
    await pack.send([{ type: 'moment', name: 'start', t: 0 }]);
    for (let i = 0; i < 50; i++) { await pack.send([{ type: 'voice', t: i * 100, level: i % 3 ? 0.7 : 0.3, pitch: 0.5, edge: 0.1, beat: i % 3 ? 0 : 1 }]); await new Promise((r) => setTimeout(r, 100)); }
    const told = (await pack.events()).filter((e) => e.type === 'state').slice(1).map((e) => e.fps).sort((a, b) => a - b);
    return told.length ? told[Math.floor(told.length / 2)] : null;
  } finally { await pack.context.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), option = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : null), flag = (name) => args.includes(name);
  const number = Number(option('--scene') ?? 1), scene = [...SCENES, SILENCE][number - 1], times = option('--at'), box = option('--box')?.split(',').map(Number), quality = Number(option('--quality') ?? 1), given = option('--out'), dir = args.find((a) => !a.startsWith('--'));
  const at = times ? times.split(',').map(Number).sort((a, b) => a - b) : scene && timesFor(scene), out = resolve(given || `${resolve(dir || '.')}-pictures`);
  if (!dir || !scene || at.some((t) => !(t >= 0 && t < 60)) || ![1, 2, 3].includes(quality) || (box && (box.length !== 4 || box.some(Number.isNaN)))) { console.error('usage: node tools/check/pictures.mjs <pack folder> [--scene 1 to 5] [--at 1.5,3,4.2] [--bright] [--white] [--reduce-motion] [--quality 1 to 3] [--battery-saver] [--box left,right,top,bottom] [--out DIR]'); process.exit(2); }
  const { errors, manifest } = validatePack(dir);
  if (errors.length) { errors.forEach((e) => console.log(`NO  ${e.message}`)); process.exit(1); }
  if (`${out}/`.startsWith(`${resolve(dir)}/`)) { console.error('--out: choose a folder outside the pack, or the pictures become a part of it.'); process.exit(2); }
  mkdirSync(out, { recursive: true });
  for (const old of readdirSync(out)) if (/^(laptop|phone)-(all|\d+\.\d+s)\.png$/.test(old)) rmSync(join(out, old));      // only what this program writes
  try {
    const browser = await launch(), chip = await wakeGraphics(browser), lab = await startLab({ folders: { [manifest.id]: resolve(dir) }, pages: { '/trial': PAGE } });
    let bad = 0;
    for (const size of Object.keys(SIZES)) {
      const { why, shots, complaints } = await shoot(browser, lab, manifest.id, scene, size, { at, bright: flag('--bright'), white: flag('--white'), saver: flag('--battery-saver'), settings: { reduce_motion: flag('--reduce-motion'), quality }, box, out });
      if (complaints.length) console.log(`errors in the pack on a ${size}: ${complaints.slice(0, 3).join(' | ')}`);
      if (why) { console.log(`NO  ${size}: ${why}`); bad = 1; continue; }
      await sheet(browser, shots, join(out, `${size}-all.png`));
      console.log(`${join(out, `${size}-all.png`)}   scene ${number}, "${scene.name}", at ${at.map((t) => t.toFixed(1)).join(', ')} s; each one alone: ${size}-...s.png`);
      if (!times) console.log(`    in real time on this computer: ${(await speed(browser, lab, manifest.id, size)) ?? 'no'} pictures a second (60 is full speed; drawn by ${chip}. An ordinary laptop or phone may be much slower)`);
    }
    await browser.close(); lab.close();
    if (!bad) console.log(`Now look at them. "Less flashing" was ${flag('--bright') ? 'off' : 'on, as it is for most people; --bright turns it off'}.`);
    process.exit(bad);
  } catch (error) { console.error(`the pictures could not be made: ${error.message.split('\n')[0]}`); process.exit(2); }
}
