/*
 * Does an effect work? Asked in the page itself, of the same files as openFiles (from-files.js): no Node, no Python, nothing sent anywhere.
 *
 *   import { checkFiles } from './check-files.js';
 *   const answer = await checkFiles({ files, mount, onStep: (text) => { ... } });
 *   answer.ok        true: it works. false: it does not. null: this browser could not tell (says says why)
 *   answer.says      the whole answer in plain sentences, for a person, and for a helper that is to put it right
 *   answer.problems  [{ what, where, do }]: why it does not work, the likeliest first        answer.look: the same shape, it works all the same
 *   answer.plays     it says of itself that it is a game          answer.fps: pictures a second here, or null
 *
 * It plays the four scenes of the kit's own check (scenes.js) in the shape of a computer and of a phone: about half a minute for an effect that works, on a page
 * narrower than 700 pixels almost a minute (one shape after the other), longer for one that does not end. The person sees it play, in `mount`. It must be in view the whole time, because browsers stop what nobody sees; when
 * the page is hidden the check waits. close: give an AbortSignal as `signal` to end it early.
 * quick: true plays only one sentence in both shapes, about ten seconds, on a narrow page about fifteen: for after every change. The whole check comes before an effect goes out.
 * It plays in real time, so a very slow computer may find a fault that is none. It does not look at memory, and not at SKILL.md beyond its being there:
 * `windy-effects.mjs check` and the check before an effect goes out do both.
 * MUST: the same rules for the page as from-files.js, and own work only. `where` and parts of `what` are the effect's own words: show them as text.
 */
import { openFiles, cleanFiles } from './from-files.js';
import { describeDevice } from './stage.js';
import { everyScene } from './scenes.js';

const TAIL_MS = 60000, SHAPES = [{ name: 'a computer', device: { kind: 'desktop', os: 'linux', form: 'computer', orientation: 'landscape', battery_saver: false }, ratio: 4 / 3 }, { name: 'a phone', device: { kind: 'phone', os: 'android', form: 'phone', orientation: 'portrait', battery_saver: false }, ratio: 392 / 844 }];
const SEEDS = [7, 101, 20271, 77003];                    // as in the kit's own check: another pattern in every scene

const STOPPED = {
  'no-load': ['It never said that it is ready, and 10 seconds went by.', "Draw the first picture, then send { type: 'ready' } to window.windyEffect.port. A large effect sends { type: 'loading', progress } while it loads."],
  silent: ['It stopped answering for 5 seconds.', "Send { type: 'state', fps } about once a second, the whole time, also when nothing moves. If it does, something keeps the page busy for seconds: do less at once."],
  navigated: ['It left its own page.', 'Take out what changes the address: location, links that are clicked by the code, forms, a refresh.'],
  flood: ['It sent far too many messages.', "Send 'state' about once a second and 'done' once, not with every picture."],
  grabbed: ['It took the keyboard away from the page.', "Take out focus() and autofocus. A game gets its keys as messages: see 'A game' in FEED.md."],
};
/** Two mistakes with a better answer than "put this line right", in the words of Chrome, Firefox and Safari. */
const KNOWN = [
  [/import statement outside a module|import declarations may only appear|import call expects|export declarations may only appear|Unexpected token '(export|\{)'.*import call|Unexpected keyword 'export'|Unexpected token 'export'/, 'This file uses import or export, so load it as a module: <script type="module" src="...">.'],
  [/resolve module specifier|bare specifier|Module name, .* does not resolve/, "Nothing loads from the internet, and a bare name leads nowhere: put the library's file into the folder of the effect and import it by its place, such as './three.module.js'."],
];
/** One trouble from inside as { what, where, do }, or null when it is nothing for the maker. */
export function sentence({ kind, text, file, line }) {
  const where = file ? (line ? `${file}, line ${line}` : file) : '';
  if (kind === 'missing') return { what: `It asks for the file "${text}", and there is no such file.`, where, do: 'Add the file, or correct its name: capitals count.' };
  if (kind === 'shut') {
    if (text === 'inline') return { what: 'A script or a handler is written into the page itself, and it does not run.', where, do: 'Put the code into a .js file and load it with <script src="...">.' };
    if (text === 'eval') return { what: 'It uses eval or new Function, and that is shut.', where, do: 'Write the code out, or take a build of the library that does not need it.' };
    const [rule, address] = [text.slice(0, text.indexOf(' ')), text.slice(text.indexOf(' ') + 1)];
    if (rule === 'worker-src') return { what: 'It starts a worker from a file, and that is shut.', where, do: 'Read the file with fetch and start the worker from a Blob of its text.' };
    return { what: `It asks for ${address}, and an effect reaches nothing outside its own files.`, where, do: 'Put what it needs into a file of the effect and use that one.' };
  }
  if (kind === 'console') return { what: `It reports: ${text}`, where, do: '' };
  return { what: `An error in the code: ${text.replace(/^Uncaught (\(in promise\) )?/, '')}`, where, do: KNOWN.find(([words]) => words.test(text))?.[1] ?? (where ? 'Put this line right.' : '') };
}
const RANK = { error: 0, missing: 1, shut: 2, console: 3 };
const line = (p) => `${p.what}${p.where ? ` (${p.where})` : ''}${p.do ? ` ${p.do}` : ''}`;

/** Plays one scene. Time goes on only while pictures are drawn, so a hidden page and a hiccup are nobody's fault. */
function playScene({ files, entry, boot, box, scene, seed, shape, signal, tailMs }) {
  return new Promise((yes, no) => {
    const found = { why: null, plays: false, fps: [], troubles: [] };
    let stage = null, raf = 0, t = 0, last = null, next = 0, ready = false, done = false, over = false;
    const end = () => { if (over) return; over = true; cancelAnimationFrame(raf); signal?.removeEventListener('abort', end); stage?.close(); yes(found); };
    const step = (now) => {
      raf = requestAnimationFrame(step);
      if (last !== null && ready) t += Math.min(100, now - last);
      last = now; if (!ready) return;
      let voice = null;
      while (next < scene.messages.length && scene.messages[next].t <= t) { const m = scene.messages[next++]; if (m.type === 'voice') voice = m; else stage.send(m); }
      if (voice) stage.send(voice);
      if (next < scene.messages.length) return;
      if (!scene.finish || done) end(); else if (t > scene.messages.at(-1).t + tailMs) { found.why = 'endless'; end(); }
    };
    signal?.addEventListener('abort', end);
    openFiles({ files, entry, boot, mount: box, seed, device: () => shape.device, onTrouble: (x) => { if (!over) found.troubles.push(x); }, onEvent(e) {
      if (e.type === 'ready') { ready = true; found.plays = e.plays; } else if (e.type === 'state' && ready) found.fps.push(e.fps);
      else if (e.type === 'done' && next === scene.messages.length) done = true;
      else if (e.type === 'failed') { found.why = e.why; setTimeout(end, 100); }
    } }).then((s) => { stage = s; stage.frame.style.cssText = 'width:100%;height:100%;border:0'; if (over) stage.close(); else raf = requestAnimationFrame(step); }, no);
  });
}

/** files, entry, boot: as for openFiles. take: the text or object of voice/short-take.json, or nothing to load it from beside this file. */
export async function checkFiles({ files, mount, entry = 'index.html', boot, take, onStep = () => {}, quick = false, signal, tailMs = TAIL_MS }) {
  const answer = { ok: false, says: '', problems: [], look: [], plays: false, fps: null };
  const finish = () => {
    const head = answer.ok === null ? '' : answer.ok ? `${quick ? 'It works so far: it starts, it plays one sentence on a computer and on a phone, and it ends.' : 'It works: it starts, it goes through every stage of a dictation on a computer and on a phone, and it ends.'}${answer.fps ? ` It draws about ${answer.fps} pictures a second here${answer.fps <= 31 && describeDevice().os === 'ios' ? ' (30 is all that an iPhone gives an effect until a finger touches it)' : ''}.` : ''}` : 'It does not work yet.';
    answer.says = [head, ...answer.problems.map(line), ...(answer.look.length ? [answer.ok ? 'Worth a look:' : 'Also:', ...answer.look.map(line)] : [])].filter(Boolean).join('\n');
    return answer;
  };
  const cannot = (why) => { answer.ok = null; answer.problems = [{ what: why, where: '', do: '' }]; return finish(); };
  let names;
  try { names = cleanFiles(files).map(([name]) => name); } catch (error) { answer.problems.push({ what: `${error.message}.`, where: '', do: 'Give the file a plain name inside the folder of the effect.' }); return finish(); }
  if (!names.includes(entry)) { answer.problems.push({ what: `There is no ${entry}, the page an effect begins with.`, where: '', do: `Add ${entry}; it loads your script with <script type="module" src="main.js"></script>.` }); return finish(); }
  const room = mount.getBoundingClientRect();
  if (room.width < 100 || room.height < 100) return cannot('The effect needs a place on the page to play in while it is checked, at least 100 by 100 pixels.');
  const all = everyScene(typeof take === 'string' ? JSON.parse(take) : take ?? await (await fetch(new URL('./voice/short-take.json', import.meta.url))).json()), scenes = quick ? all.slice(0, 1) : all;

  const both = room.width >= 700, troubles = new Map(), stops = new Map(), rates = [];
  let count = 0;
  const run = async (shape) => {
    const box = document.createElement('div'), wide = both ? room.width * (shape.ratio > 1 ? 0.66 : 0.32) : room.width, high = Math.min(room.height, wide / shape.ratio);
    box.style.cssText = `position:absolute;top:0;${shape.ratio > 1 ? 'left' : both ? 'right' : 'left'}:0;width:${Math.round(high * shape.ratio)}px;height:${Math.round(high)}px;overflow:hidden`;
    mount.append(box);
    try {
      for (const [i, scene] of scenes.entries()) {
        if (signal?.aborted) return;
        onStep(`Playing on ${shape.name}, ${i + 1} of ${scenes.length}: ${scene.name}`);
        const got = await playScene({ files, entry, boot, box, scene, seed: SEEDS[i], shape, signal, tailMs }); count += 1;
        answer.plays ||= got.plays; rates.push(...got.fps.slice(1));
        for (const x of got.troubles) troubles.set(JSON.stringify(x), x);
        if (got.why) { stops.set(got.why, stops.get(got.why) || { shape: shape.name, scene: scene.name }); return; }      // the same fault three more times helps nobody
      }
    } finally { box.remove(); }
  };
  const style = getComputedStyle(mount).position; if (style === 'static') mount.style.position = 'relative';
  try { if (both) await Promise.all(SHAPES.map(run)); else for (const shape of SHAPES) if (!stops.size) await run(shape); } catch (error) { return cannot(`The check itself could not work: ${error.message}`); } finally { if (style === 'static') mount.style.position = ''; }
  if (signal?.aborted) return cannot('The check was ended before it was finished.');

  const inside = [...troubles.values()].sort((a, b) => RANK[a.kind] - RANK[b.kind]).map(sentence).filter((x, i, all) => all.findIndex((y) => y.what === x.what && y.where === x.where) === i);
  const stopped = [...stops].map(([why, { shape, scene }]) => { const [what, todo] = why === 'endless' ? ['It never said that it is done, a minute after the words landed.', "Send { type: 'done' } when the finish is over and nothing is left to draw."] : STOPPED[why] || [`It stopped (${why}).`, '']; return { what: `${what.replace(/\.$/, '')}, on ${shape}, in the scene "${scene}".`, where: '', do: todo }; });
  rates.sort((a, b) => a - b); answer.fps = rates.length ? Math.round(rates[Math.floor(rates.length / 2)]) : null;
  answer.ok = stops.size === 0 && count === SHAPES.length * scenes.length;
  // What stopped it, and before that the errors that most likely made it stop. Of an effect that works they are only worth a look.
  if (answer.ok) answer.look = inside; else { answer.problems = [...inside.slice(0, 5), ...stopped]; answer.look = inside.slice(5); }
  if (!names.includes('SKILL.md')) answer.look.push({ what: 'There is no SKILL.md yet.', where: '', do: 'It carries the name, the maker and the licence, and is needed before the effect goes to others.' });
  if (!names.some((name) => /^LICENSE(\.md|\.txt)?$/.test(name))) answer.look.push({ what: 'There is no LICENSE yet.', where: '', do: 'It says what others may do with the effect, and is needed before the effect goes to others.' });
  return finish();
}
