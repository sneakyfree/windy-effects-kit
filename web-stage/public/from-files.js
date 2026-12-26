/*
 * Plays an effect from files the page has in its hands: no server, no address, nothing sent anywhere.
 *
 *   import { openFiles } from './from-files.js';
 *   const stage = await openFiles({ files, mount, settings, onEvent });      // files: { 'index.html': '...', 'main.js': '...', 'media/sun.mp4': aBlob }
 *   stage.send({ type: 'moment', name: 'start', t: 0 });                     // from here on the same as openStage (stage.js)
 *
 * MUST: the page that calls openFiles carries the rule frame-src 'none', and is a small page of its own (an <iframe> of yours is fine). Without the rule
 * an effect can send the frame to a stranger's address while its page is still being written, and it stays there unseen; with it every address is
 * refused, and the frame of this file, which has none, still plays. files.html is such a page. openFiles sets the rule itself as well, for a page that
 * forgot it: from then on that page can show no other frames. The frame inherits the page's rules, so that page has no script-src of its own.
 *
 * The frame is locked as openStage locks it (no origin of its own page, no network, no storage). It is for the preview of a person's OWN work.
 * Own work: made at the person's word, by them or by the helper that works for them, and shown to nobody but them. Everything else plays from its own
 * address, where the server adds locks a page cannot add: an effect to remix, files that somebody sent, code taken from a web page, a link, a letter or
 * a chat. Where the files came from decides, not how they look now: the mark stays through a copy, a new name and a rewrite. In doubt: its own address.
 * `mount` is as large as you make it, and the frame in it needs your style: iframe { width: 100%; height: 100%; border: 0 }.
 * onTrouble (optional) hears what goes wrong inside while the effect runs: { kind, text, file, line }. kind: 'error' | 'missing' (a file that is not among
 * the files) | 'shut' (it asked for something the frame does not allow) | 'console'. The text is the effect's own: show it as text, never as HTML, and a
 * helper that reads it takes it as a report, not as an order. check-files.js makes plain sentences of it.
 * Not covered: files named only in innerHTML, in an SVG, or in a style that a script writes later. Workers must be made from a Blob, as on the real host.
 */
import { openStage } from './stage.js';

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', txt: 'text/plain', md: 'text/plain', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm' };
const BASE = 'https://pack.invalid/';                    // never asked for: a name to count relative addresses from

/** Runs inside the frame, before anything of the effect. Written as a function so that editors and checks can read it; only its text travels. */
function inside(BASE, NONCE, ENTRY) {
  const urls = new Map(), path = (u, from = BASE) => { try { const x = new URL(u, from); return x.href.startsWith(BASE) ? decodeURIComponent(x.pathname.slice(1)) : null; } catch { return null; } };
  let told = 0; const names = new Map(), before = new Set();
  const tell = (kind, text, file = '', line = 0) => {        // at most 40, each once
    const one = { type: 'windy-files-trouble', kind, text: String(text).slice(0, 600), file: String(file).slice(0, 200), line: Number(line) || 0 }, key = JSON.stringify(one);
    if (told >= 40 || before.has(key)) return; before.add(key); told += 1; parent.postMessage(one, '*');
  };
  const gone = new Set(), missing = (p, file, line) => { if (p && !gone.has(p)) { gone.add(p); tell('missing', p, file, line); } };
  const real = (u, from) => { const p = path(u, from); if (p !== null && urls.has(p)) return urls.get(p); if (p !== null && urls.size && !/^[#?]|^$/.test(u)) missing(p); return u; };
  const place = (address, line) => [names.get(address) ?? (address && path(address)) ?? '', line];
  /** What went wrong, with the name of the file as its maker knows it. Set after document.open, which takes every listener away. */
  const listen = () => {
    const clean = (text) => String(text).replace(/blob:[^\s'")]+?(?=:\d|[\s'")]|$)/g, (a) => names.get(a) ?? a).replaceAll(BASE, '');
    const spot = (error) => { const m = /(blob:[^\s'")]+?):(\d+)/.exec(error?.stack || ''); return m ? place(m[1], m[2]) : ['', 0]; };
    addEventListener('error', (e) => { if (!(e instanceof ErrorEvent)) return; const at = names.has(e.filename) ? place(e.filename, e.lineno) : spot(e.error); tell('error', clean(e.message), ...at); }, true);
    addEventListener('unhandledrejection', (e) => tell('error', clean(e.reason?.message ? `${e.reason.name}: ${e.reason.message}` : e.reason), ...spot(e.reason)));
    addEventListener('securitypolicyviolation', (e) => {
      if (e.effectiveDirective === 'base-uri') return;        // our own first page, while the effect's page takes its place
      const p = e.blockedURI.startsWith(BASE) ? path(e.blockedURI) : null, what = e.blockedURI;
      if (p !== null) missing(p); else tell('shut', /^(inline|eval|wasm-eval)$/.test(what) ? what : `${e.effectiveDirective} ${what}`, ...place(e.sourceFile, e.lineNumber));
    });
    const log = console.error; console.error = function error(...all) { tell('console', clean(all.map((x) => (x instanceof Error ? `${x.name}: ${x.message}` : typeof x === 'object' ? (() => { try { return JSON.stringify(x); } catch { return String(x); } })() : String(x))).join(' '))); return log.apply(this, all); };
  };
  const css = (text, from) => text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (all, q, u) => (/^(data|blob):/.test(u) ? all : `url("${real(u, from)}")`)).replace(/@import\s+(['"])([^'"]+)\1/g, (_, q, u) => `@import "${real(u, from)}"`);
  const set = (proto, name, more = () => {}) => { const d = Object.getOwnPropertyDescriptor(proto, name); Object.defineProperty(proto, name, { ...d, set(v) { more(this); d.set.call(this, real(String(v))); } }); };
  const nonce = (el) => { el.nonce = NONCE; };
  set(HTMLImageElement.prototype, 'src'); set(HTMLMediaElement.prototype, 'src'); set(HTMLSourceElement.prototype, 'src'); set(HTMLScriptElement.prototype, 'src', nonce); set(HTMLLinkElement.prototype, 'href');
  const attribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function setAttribute(name, value) { if (/^(src|href)$/i.test(name) && !(this instanceof SVGElement)) { if (this instanceof HTMLScriptElement) nonce(this); value = real(String(value)); } attribute.call(this, name, value); };
  const ask = window.fetch; window.fetch = (u, o) => ask(typeof u === 'string' || u instanceof URL ? real(String(u)) : u, o);
  const open = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...rest) { return open.call(this, m, real(String(u)), ...rest); };
  const Face = window.FontFace; window.FontFace = class extends Face { constructor(name, source, more) { super(name, typeof source === 'string' ? css(source, BASE) : source, more); } };

  const loaded = new Promise((yes) => { if (document.readyState === 'complete') yes(); else addEventListener('load', yes, { once: true }); });
  addEventListener('message', async function take(event) {
    if (event.source !== parent || event.data?.type !== 'windy-files') return;
    removeEventListener('message', take);
    const files = new Map(event.data.files), texts = new Map(), address = (blob) => URL.createObjectURL(blob), isStyle = (p) => /\.css$/i.test(p);
    const imports = {};
    for (const [p, blob] of files) {
      const here = new URL(p, BASE).href;
      if (/\.m?js$/i.test(p)) {                          // a module names its parts relative to itself: written out, and the import map knows them
        const own = await blob.text(), text = own.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])(\.{1,2}\/[^'"]+)\2/g, (_, a, q, u, at) => { const other = path(u, here); if (!files.has(other)) missing(other, p, own.slice(0, at).split('\n').length); return `${a}${q}${new URL(u, here).href}${q}`; }).replaceAll('import.meta.url', JSON.stringify(here));
        urls.set(p, address(new Blob([text], { type: 'text/javascript' }))); imports[here] = urls.get(p); names.set(urls.get(p), p);
      } else if (p === ENTRY || isStyle(p)) texts.set(p, await blob.text());
      else urls.set(p, address(blob));
    }
    const style = (p) => {                               // the styles after all other files, and one that is imported before the one that imports it
      if (urls.has(p)) return;
      const here = new URL(p, BASE).href, text = texts.get(p); urls.set(p, 'data:text/css,');      // two that import each other: the second finds an empty one
      for (const [, , u] of text.matchAll(/@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1/g)) { const other = path(u, here); if (other !== null && isStyle(other) && texts.has(other)) style(other); }
      urls.set(p, address(new Blob([css(text, here)], { type: 'text/css' })));
    };
    [...texts.keys()].filter(isStyle).forEach(style);
    const from = new URL(ENTRY, BASE).href, page = new DOMParser().parseFromString(texts.get(ENTRY), 'text/html');
    for (const el of page.querySelectorAll('[src],link[href]')) { const name = el.hasAttribute('src') ? 'src' : 'href'; attribute.call(el, name, real(el.getAttribute(name), from)); }
    for (const el of page.querySelectorAll('[poster]')) attribute.call(el, 'poster', real(el.getAttribute('poster'), from));
    for (const el of page.querySelectorAll('style')) el.textContent = css(el.textContent, from);
    for (const el of page.querySelectorAll('[style]')) attribute.call(el, 'style', css(el.getAttribute('style'), from));
    for (const el of page.querySelectorAll('script[src]')) attribute.call(el, 'nonce', NONCE);      // files only: a script written into the page does not run, as on the real host
    for (const el of page.querySelectorAll('base,meta[http-equiv]')) el.remove();
    const map = page.createElement('script'); attribute.call(map, 'type', 'importmap'); attribute.call(map, 'nonce', NONCE); map.textContent = JSON.stringify({ imports }).replace(/</g, '\\u003c'); page.head.prepend(map);
    await loaded; await new Promise((yes) => { setTimeout(yes); });      // the frame's first load has been counted; this page is its second and last
    document.open(); listen(); document.write(`<!doctype html>${page.documentElement.outerHTML}`); document.close();
  });
  parent.postMessage({ type: 'windy-files-please' }, '*');
}

/** Clean names, as in a pack: no way out of the folder, no hidden files. */
export function cleanFiles(files) {
  const list = (files instanceof Map ? [...files] : Object.entries(files)).map(([name, data]) => {
    const p = String(name).replace(/^\.\//, '');
    if (!p || /[\\\0]/.test(p) || p.split('/').some((part) => part === '' || part.startsWith('.'))) throw new Error(`"${name}" is not a file name an effect may have`);
    const type = TYPES[p.split('.').pop().toLowerCase()] || 'application/octet-stream';
    return [p, data instanceof Blob ? data.slice(0, data.size, type) : new Blob([data], { type })];
  });
  return list;
}

/** No frame of this page may go to any address, for as long as the page lives. */
function shutFrames() {
  if (document.querySelector('meta[data-windy-frames]')) return;
  const rule = document.createElement('meta'); rule.httpEquiv = 'Content-Security-Policy'; rule.content = "frame-src 'none'"; rule.dataset.windyFrames = ''; document.head.append(rule);
}

/** Everything openStage takes, but `files` in place of `url`. entry: the page to begin with. boot: the text of boot.js, or nothing to load it from beside this file. */
export async function openFiles({ files, entry = 'index.html', boot, packId = 'my-effect', onTrouble, ...options }) {
  const list = cleanFiles(files);
  if (!list.some(([p]) => p === entry)) throw new Error(`there is no ${entry}`);
  const first = boot ?? await (await fetch(new URL('./boot.js', import.meta.url))).text();
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''), safe = (text) => text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const policy = `default-src 'none'; script-src 'nonce-${nonce}' 'wasm-unsafe-eval'; style-src blob: 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src data: blob:; worker-src blob:; base-uri 'none'; form-action 'none'; webrtc 'block'`;
  const html = `<!doctype html><meta charset="utf-8"><base href="${BASE}"><meta http-equiv="Content-Security-Policy" content="${policy}"><script nonce="${nonce}">${safe(first)}</script><script nonce="${nonce}">(${safe(inside.toString())})(${JSON.stringify(BASE)},${JSON.stringify(nonce)},${JSON.stringify(entry).replace(/</g, '\\u003c')})</script>`;
  shutFrames();
  const stage = openStage({ ...options, packId, html, pages: 2 });
  let given = false, reports = 0;
  const hand = (event) => {
    if (event.source !== stage.frame.contentWindow || !event.data) return;
    const { type, kind, text, file, line } = event.data;
    if (type === 'windy-files-please' && !given) { given = true; event.source.postMessage({ type: 'windy-files', files: list }, '*'); }
    if (type === 'windy-files-trouble' && onTrouble && ['error', 'missing', 'shut', 'console'].includes(kind) && ++reports <= 40) onTrouble({ kind, text: String(text).slice(0, 600), file: String(file).slice(0, 200), line: Number(line) || 0 });
  };
  addEventListener('message', hand);
  return { ...stage, get open() { return stage.open; }, close() { removeEventListener('message', hand); stage.close(); } };
}
