#!/usr/bin/env node
// validate-pack: a quick check of an effect-pack folder, for creators.
//
//   node tools/validate-pack.mjs <pack-folder> [--published] [--strict] [--json]
//
// ERRORS (exit 1):
//   - SKILL.md missing, or its frontmatter missing or not YAML;
//   - the frontmatter fails windy.drop.v1 (contracts/vendor/windy.drop.v1.json);
//   - type is not effect-pack, or the effect_pack block is missing;
//   - effect_pack fails windy.effect.v1 (contracts/windy.effect.v1.schema.json);
//   - the entry page or the preview is not in the folder under exactly that name (a capital counts: servers are strict);
//   - no LICENSE file; an id over 63 characters (it becomes part of an address).
// WARNINGS (exit 0, or exit 1 with --strict):
//   - code that looks like it reaches the network (fetch, XMLHttpRequest, WebSocket, http(s):// URLs, and the like);
//   - a top-level `entry` that differs from effect_pack.entry;
//     a checker-written field the author wrote by hand (it is replaced at publish).
// --published: check effect_pack as it must be AFTER the publish checks (heaviness_by_target, size_bytes,
//   preview), plus two cross-field rules (v1.1): heaviness_by_target has a value for EVERY declared target and none for
//   an undeclared one (E_TARGET_MEASURE), and heaviness is present and equal to heaviness_by_target.desktop when
//   desktop is a target (E_DESKTOP_HEAVINESS).
//
// This only WARNS about network code. The real protection is Windy Word's sandbox: a pack there cannot
// reach the network whatever its code says. The trial run is in tools/check/trial.mjs.
//
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, resolve, relative, sep, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse as parseYaml } from 'yaml';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTRACTS = resolve(HERE, '..', 'contracts');

const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.html', '.htm', '.css', '.svg', '.glsl', '.frag', '.vert', '.wgsl']);
// [code, label, regex]. Each match is one warning with its file and line.
const NETWORK = [
  ['fetch', 'fetch(', /\bfetch\s*\(/],
  ['xhr', 'XMLHttpRequest', /\bXMLHttpRequest\b/],
  ['websocket', 'WebSocket', /\bWebSocket\b/],
  ['url', 'an http(s):// URL', /\bhttps?:\/\/(?!www\.w3\.org\/)[^\s'"`)<>]+/i],
  ['protocol-relative', 'a //host URL in src or href', /\b(?:src|href)\s*=\s*["']\/\/[^"']/i],
  ['beacon', 'navigator.sendBeacon', /\bsendBeacon\b/],
  ['eventsource', 'EventSource', /\bEventSource\b/],
  ['webrtc', 'RTCPeerConnection', /\bRTCPeerConnection\b/],
];

function loadJson(p) { return JSON.parse(readFileSync(p, 'utf8')); }

let compiled = null;
function validators() {
  if (compiled) return compiled;
  const drop = loadJson(join(CONTRACTS, 'vendor', 'windy.drop.v1.json'));
  const effect = loadJson(join(CONTRACTS, 'windy.effect.v1.schema.json'));
  const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
  ajv.addSchema(drop);
  ajv.addSchema(effect);
  compiled = {
    drop: ajv.getSchema(drop.$id),
    effect: ajv.getSchema(effect.$id),
    published: ajv.getSchema(effect.$id + '#/$defs/published'),
  };
  return compiled;
}

function ajvLines(errors, prefix = '') {
  return (errors || []).map((e) => `${(prefix + e.instancePath) || '(top)'} ${e.message}${e.params && e.params.allowedValues ? ' ' + JSON.stringify(e.params.allowedValues) : ''}${e.params && e.params.additionalProperty ? ` (${e.params.additionalProperty})` : ''}`);
}

/** The YAML between the first two `---` lines of SKILL.md, or null. */
export function frontmatterOf(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?(?:\n|$)/.exec(text);
  return m ? m[1] : null;
}

/** A real file at exactly this name. Mac and Windows forgive a capital, a server does not, so the names are read from the folder. */
function isFile(root, rel) {
  let dir = root;
  const parts = rel.split('/');
  return parts.every((part, i) => {
    let found;
    try { found = readdirSync(dir, { withFileTypes: true }).find((e) => e.name === part); } catch { return false; }
    dir = join(dir, part);
    return !!found && (i === parts.length - 1 ? found.isFile() : found.isDirectory());
  });
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out); else if (st.isFile()) out.push(p);
  }
  return out;
}

/** Scan the pack's code files for network use. [{ code, file, line, what }] */
export function scanNetwork(dir) {
  const found = [];
  for (const file of walk(dir)) {
    if (!CODE_EXT.has(extname(file).toLowerCase())) continue;
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((text, i) => {
      for (const [code, what, re] of NETWORK) {
        if (re.test(text)) found.push({ code, file: relative(dir, file).split(sep).join('/'), line: i + 1, what });
      }
    });
  }
  return found;
}

/**
 * Validate one pack folder. Returns { ok, errors: [{code, message}], warnings: [{code, message}], manifest }.
 * ok is false when there is any error (or, with strict, any warning).
 */
export function validatePack(dirIn, opts = {}) {
  const dir = resolve(dirIn);
  const errors = [];
  const warnings = [];
  const err = (code, message) => errors.push({ code, message });
  const warn = (code, message) => warnings.push({ code, message });
  const done = (manifest) => ({ ok: errors.length === 0 && !(opts.strict && warnings.length), errors, warnings, manifest });

  if (!existsSync(dir) || !statSync(dir).isDirectory()) { err('E_NO_FOLDER', `${dirIn} is not a folder`); return done(null); }
  const skill = join(dir, 'SKILL.md');
  if (!existsSync(skill)) { err('E_NO_SKILL', 'SKILL.md is missing'); return done(null); }
  const yamlText = frontmatterOf(readFileSync(skill, 'utf8'));
  if (yamlText === null) { err('E_FRONTMATTER', 'SKILL.md has no frontmatter (a block between two --- lines at the top)'); return done(null); }
  let fm;
  try { fm = parseYaml(yamlText); } catch (e) { err('E_FRONTMATTER', `the frontmatter is not valid YAML: ${String(e.message).split('\n')[0]}`); return done(null); }
  if (!fm || typeof fm !== 'object' || Array.isArray(fm)) { err('E_FRONTMATTER', 'the frontmatter is not a YAML mapping'); return done(null); }

  const v = validators();
  // Both rule books read the effect_pack block. A mistake there is told once, by windy.effect.v1; the drop's own word on it
  // is kept only when windy.effect.v1 finds nothing, so no mistake is ever lost.
  if (fm.effect_pack && typeof fm.effect_pack === 'object') delete fm.effect_pack.flash_label;      // an old word: not refused, dropped
  const dropErrors = v.drop(fm) ? [] : [...v.drop.errors], inBlock = (e) => e.instancePath.startsWith('/effect_pack');
  const tellDrop = (list) => { if (list.length) for (const l of ajvLines(list)) err('E_DROP_SCHEMA', `windy.drop.v1: ${l}`); };
  tellDrop(dropErrors.filter((e) => !inBlock(e)));
  if (fm.type !== 'effect-pack') err('E_NOT_EFFECT_PACK', `type is ${JSON.stringify(fm.type)}, not "effect-pack"`);
  const ep = fm.effect_pack;
  if (ep === undefined) { err('E_NO_EFFECT_BLOCK', 'the effect_pack block is missing'); return done(fm); }
  const check = opts.published ? v.published : v.effect;
  if (!check(ep)) for (const l of ajvLines(check.errors, 'effect_pack')) err('E_EFFECT_SCHEMA', `windy.effect.v1${opts.published ? ' (published)' : ''}: ${l}`);
  else tellDrop(dropErrors.filter(inBlock));

  if (ep && typeof ep === 'object') {
    const entry = typeof ep.entry === 'string' ? ep.entry : null;
    if (entry) {
      const p = resolve(dir, entry);
      if (!(p + sep).startsWith(dir + sep) || !isFile(dir, entry)) err('E_NO_ENTRY', `the entry page ${entry} is not in the pack folder`);
      else if (/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy/i.test(readFileSync(p, 'utf8'))) warn('W_OWN_CSP', `${entry} brings its own Content-Security-Policy. Take it out: the stage sets a stricter one, and with 'self' in yours Safari refuses the pack's own files (measured 2026-12-24)`);
    }
    if (typeof fm.entry === 'string' && entry && fm.entry !== entry) warn('W_ENTRY_MISMATCH', `top-level entry (${fm.entry}) differs from effect_pack.entry (${entry}); the stage uses effect_pack.entry`);
    if (opts.published && Array.isArray(ep.targets)) {
      const by = ep.heaviness_by_target && typeof ep.heaviness_by_target === 'object' ? ep.heaviness_by_target : {};
      for (const t of ep.targets) if (typeof t === 'string' && !(t in by)) err('E_TARGET_MEASURE', `targets has ${t} but heaviness_by_target has no ${t} value: every declared device must be measured`);
      for (const k of Object.keys(by)) if (!ep.targets.includes(k)) err('E_TARGET_MEASURE', `heaviness_by_target has ${k}, which is not in targets`);
      if (ep.targets.includes('desktop') && ep.heaviness !== by.desktop) err('E_DESKTOP_HEAVINESS', `heaviness (${JSON.stringify(ep.heaviness)}) must equal heaviness_by_target.desktop (${JSON.stringify(by.desktop)}) when desktop is a target`);
    }
    if (typeof ep.preview === 'string' && !isFile(dir, ep.preview)) err('E_NO_PREVIEW', `effect_pack.preview ${ep.preview} is not in the pack folder`);
    if (!opts.published) {
      for (const k of ['heaviness', 'heaviness_by_target', 'plays', 'size_bytes']) if (k in ep) warn('W_CHECKER_FIELD', `effect_pack.${k} is measured and written by the publish checks; your value will be replaced`);
    }
  }
  if (!['LICENSE', 'LICENSE.md', 'LICENSE.txt'].some((name) => isFile(dir, name))) err('E_NO_LICENSE', 'add a file named LICENSE that says what others may do with your pack');
  if (String(fm.id).length > 63) err('E_ID_TOO_LONG', 'the id has more than 63 characters; it becomes part of an address, and one part holds 63');
  // fetch and XMLHttpRequest reach the pack's own files, and that is how WebAssembly and most libraries load their parts.
  for (const f of scanNetwork(dir)) if (!/^(fetch|XMLHttpRequest)/.test(f.what) && !f.file.endsWith('micropython.mjs')) warn('W_NETWORK', `${f.file}:${f.line} uses ${f.what}. The stage opens only the pack's own folder: anything else stays shut.`);
  return done(fm);
}

function main(argv) {
  const args = argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const dirs = args.filter((a) => !a.startsWith('--'));
  const unknown = [...flags].filter((f) => !['--published', '--strict', '--json'].includes(f));
  if (dirs.length !== 1 || unknown.length) {
    process.stderr.write('usage: node tools/validate-pack.mjs <pack-folder> [--published] [--strict] [--json]\n');
    return 2;
  }
  const r = validatePack(dirs[0], { published: flags.has('--published'), strict: flags.has('--strict') });
  if (flags.has('--json')) {
    process.stdout.write(JSON.stringify({ ok: r.ok, errors: r.errors, warnings: r.warnings }, null, 2) + '\n');
  } else {
    for (const e of r.errors) process.stdout.write(`ERROR ${e.code}: ${e.message}\n`);
    for (const w of r.warnings) process.stdout.write(`WARN  ${w.code}: ${w.message}\n`);
    process.stdout.write(r.ok ? `OK ${dirs[0]} (${r.errors.length} errors, ${r.warnings.length} warnings)\n` : `FAILED ${dirs[0]} (${r.errors.length} errors, ${r.warnings.length} warnings)\n`);
  }
  return r.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv);
