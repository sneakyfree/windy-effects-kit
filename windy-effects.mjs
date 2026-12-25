#!/usr/bin/env node
// The kit's one tool.   new, preview, pictures, check: see USAGE
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2), command = args.shift();
const option = (name) => { const at = args.indexOf(name); return at < 0 ? null : args.splice(at, 2)[1] ?? ''; };
const stop = (message) => { console.error(message); process.exit(2); };
// MicroPython 1.29.0-6, by sha256.
const ENGINE = {
  'micropython.mjs': '26cc7a99064a16518ab9a695e848efb248bfce504aee56ae73b2af35f3dcbf8b',
  'micropython.wasm': 'd5913c9327072e71d3e7a2e9384ea326f7d784bcc2f50a01b602c52bd2bdcafd',
};
const USAGE = `node windy-effects.mjs new <folder> --name "North Wind" --by "Your Name" [--python]   a new pack that already works
node windy-effects.mjs preview <folder> [--open]                           see it move in your browser (--open opens it)
node windy-effects.mjs pictures <folder> [--scene 1-5] [--at 1.5,3] [--white] [--reduce-motion]
                                         [--quality 1-3] [--battery-saver] [--out DIR]
                                                                           pictures of it, for an agent without a screen
node windy-effects.mjs check <folder>                                      does it work, from the first word to the end? (about a minute)
node windy-effects.mjs check <folder> --only laptop                        only on a computer's screen, or: phone
node windy-effects.mjs check <folder> --quick                              only the form, one second`;

const tool = (file, list) => new Promise((done) => spawn(process.execPath, [join(HERE, 'tools/check', file), ...list], { stdio: 'inherit' }).on('close', (c) => done(c ?? 2)));
async function form(dir) {
  const { validatePack } = await import('./tools/validate-pack.mjs').catch((error) => (error.code === 'ERR_MODULE_NOT_FOUND' ? stop('Run "npm install" in the kit\'s folder first.') : Promise.reject(error)));
  const result = validatePack(dir);
  for (const e of result.errors) console.log(`NO    ${e.message}`);
  const starter = (file) => readFileSync(join(HERE, 'starter', file), 'utf8'), own = (file) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : '');
  if (resolve(dir) !== join(HERE, 'starter') && own('main.js').split('*/').slice(1).join() !== starter('main.js').split('*/').slice(1).join() && own('SKILL.md').includes(starter('SKILL.md').trim().split('\n').at(-1))) result.warnings.push({ message: 'SKILL.md still describes the starter\'s sparks. Say what a person sees in this pack.' });
  for (const w of result.warnings) console.log(`LOOK  ${w.message}`);
  return result;
}

if (command === 'new') {
  const python = args.includes('--python') && args.splice(args.indexOf('--python'), 1).length > 0, name = option('--name'), by = option('--by'), id = option('--id'), dir = args[0] && resolve(args[0]);
  if (!dir || !name || !by) stop(USAGE);
  if (existsSync(dir)) stop(`${dir} is there already. Choose a new folder.`);
  const packId = id || basename(dir).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(packId) || packId.length > 63) stop('The id may hold small letters, digits and single hyphens, at most 63. Give one with --id my-pack.');
  const engine = join(HERE, 'node_modules/@micropython/micropython-webassembly-pyscript');
  if (python && !existsSync(engine)) stop('Run "npm install" in the kit\'s folder first.');
  cpSync(join(HERE, 'starter'), dir, { recursive: true });
  if (python) {
    cpSync(join(HERE, 'starter-python'), dir, { recursive: true });
    for (const [file, sum] of Object.entries(ENGINE)) {
      const bytes = readFileSync(join(engine, file));
      if (createHash('sha256').update(bytes).digest('hex') !== sum) stop(`${file} is not the file this kit was made with. In the kit's folder: delete node_modules, then "npm ci".`);
      writeFileSync(join(dir, file), bytes);
    }
    writeFileSync(join(dir, 'LICENSE'), `${readFileSync(join(dir, 'LICENSE'), 'utf8').trimEnd()}\n\nmicropython.mjs and micropython.wasm: MicroPython, https://micropython.org, MIT License, see LICENSE-micropython.txt.\n`);
  }
  const skill = join(dir, 'SKILL.md'), text = readFileSync(skill, 'utf8');
  writeFileSync(skill, text.replace(/^id: .*$/m, () => `id: ${packId}`).replace(/^name: .*$/m, () => `name: ${JSON.stringify(name)}`).replace(/^version: .*$/m, 'version: 0.1.0').replace(/^author: .*$/m, () => `author: [{ name: ${JSON.stringify(by)} }]`).replace(/^# .*$/m, () => `# ${name.replace(/\s+/g, ' ')}`));
  const plain = name.replace(/[<>&*/]/g, ' ').replace(/\s+/g, ' ').trim(), edit = (file, change) => writeFileSync(join(dir, file), change(readFileSync(join(dir, file), 'utf8')));
  edit('index.html', (t) => t.replace(/Example Spark: the entry page Windy Word's stage loads\./, () => `${plain}: the page the stage opens.`).replace('<title>Example Spark</title>', () => `<title>${plain}</title>`));
  edit('main.js', (t) => t.replace('Example Spark: the smallest complete Windy Effects pack', () => `${plain}, made from the starter of the Windy Effects kit`));
  edit('LICENSE', (t) => t.replace('Copyright (c) 2026 Windstorm Labs LLC', (line) => `Copyright (c) ${new Date().getFullYear()} ${by.replace(/\s+/g, ' ')}\n${line} (the starter)`));
  const { ok } = await form(dir);
  console.log(ok ? `Made ${dir}\nNext: node windy-effects.mjs preview ${JSON.stringify(args[0])}` : 'The new pack does not pass yet, see above.'); process.exit(ok ? 0 : 1);
} else if (command === 'preview') {
  const show = args.includes('--open') && args.splice(args.indexOf('--open'), 1).length > 0, port = Number(option('--port') || 8720), dir = args[0] && resolve(args[0]);
  if (!dir) stop(USAGE);
  const { ok, manifest } = await form(dir);
  if (!ok) process.exit(1);
  const { startLab } = await import('./web-stage/serve.mjs');
  const lab = await startLab({ galleryPort: port, packsPort: port + 1, folders: { [manifest.id]: dir }, about: { [manifest.id]: { name: manifest.name } }, pages: { '/': readFileSync(join(HERE, 'web-stage/public/preview.html'), 'utf8') } }).catch((error) => stop(error.code === 'EADDRINUSE' ? `Port ${port} is taken. Try --port 8730.` : error.message));
  console.log(`Open ${lab.galleryOrigin} and press Start. Load the page again after a change. Stop with Ctrl+C.`);
  if (show) { // a computer without a screen has nothing to open: the address above is enough
    const [opener, ...before] = { darwin: ['open'], win32: ['rundll32', 'url.dll,FileProtocolHandler'] }[process.platform] ?? ['xdg-open'];
    spawn(opener, [...before, lab.galleryOrigin], { stdio: 'ignore', detached: true }).on('error', () => console.log('No browser could be opened here. Open the address yourself.')).unref();
  }
} else if (command === 'pictures') {
  if (!args.length) stop(USAGE);
  process.exit(await tool('pictures.mjs', args));
} else if (command === 'check') {
  const only = option('--only'), quick = args.includes('--quick') && args.splice(args.indexOf('--quick'), 1), dir = args[0] && resolve(args[0]);
  if (!dir) stop(USAGE);
  const { ok, warnings } = await form(dir);
  if (!ok) { console.log('NOT READY: mend the lines with NO.'); process.exit(1); }
  if (quick) { console.log('The form is right. Run it without --quick before you send the pack anywhere.'); process.exit(0); }
  const all = ['laptop', 'phone'];
  if (only !== null && !all.includes(only)) stop(`--only: one of ${all.join(', ')}`);
  let worst = 0;
  for (const run of only ? [only] : all) {
    if (!only) console.log(`-- ${run}, ${all.indexOf(run) + 1} of 2`);
    const code = await tool('trial.mjs', [args[0], '--only', run]);
    if (code === 2) stop('The check could not do its work, so it says nothing about the pack. Is the browser there? npx playwright install chromium');
    worst = Math.max(worst, code);
  }
  if (only && !worst) { console.log('This run is right. READY needs both: run check without --only.'); process.exit(0); }
  console.log(worst ? 'NOT READY: see the lines with NO.' : `READY${warnings.length ? ', but read the lines with LOOK' : ''}.`); process.exit(worst);
} else stop(USAGE);
