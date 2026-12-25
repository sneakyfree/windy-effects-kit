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
 * An effect made by somebody else, also as the beginning of a remix, is not own work until its files were looked at: until then it is played from its
 * own address, where the server adds locks a page cannot add.
 * `mount` is as large as you make it, and the frame in it needs your style: iframe { width: 100%; height: 100%; border: 0 }.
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
  const real = (u, from) => { const p = path(u, from); return p !== null && urls.has(p) ? urls.get(p) : u; };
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
        const text = (await blob.text()).replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])(\.{1,2}\/[^'"]+)\2/g, (_, a, q, u) => `${a}${q}${new URL(u, here).href}${q}`).replaceAll('import.meta.url', JSON.stringify(here));
        urls.set(p, address(new Blob([text], { type: 'text/javascript' }))); imports[here] = urls.get(p);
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
    document.open(); document.write(`<!doctype html>${page.documentElement.outerHTML}`); document.close();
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
export async function openFiles({ files, entry = 'index.html', boot, packId = 'my-effect', ...options }) {
  const list = cleanFiles(files);
  if (!list.some(([p]) => p === entry)) throw new Error(`there is no ${entry}`);
  const first = boot ?? await (await fetch(new URL('./boot.js', import.meta.url))).text();
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''), safe = (text) => text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const policy = `default-src 'none'; script-src 'nonce-${nonce}' 'wasm-unsafe-eval'; style-src blob: 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src data: blob:; worker-src blob:; base-uri 'none'; form-action 'none'; webrtc 'block'`;
  const html = `<!doctype html><meta charset="utf-8"><base href="${BASE}"><meta http-equiv="Content-Security-Policy" content="${policy}"><script nonce="${nonce}">${safe(first)}</script><script nonce="${nonce}">(${safe(inside.toString())})(${JSON.stringify(BASE)},${JSON.stringify(nonce)},${JSON.stringify(entry).replace(/</g, '\\u003c')})</script>`;
  shutFrames();
  const stage = openStage({ ...options, packId, html, pages: 2 });
  const hand = (event) => { if (event.source !== stage.frame.contentWindow || event.data?.type !== 'windy-files-please') return; removeEventListener('message', hand); event.source.postMessage({ type: 'windy-files', files: list }, '*'); };
  addEventListener('message', hand);
  return { ...stage, get open() { return stage.open; }, close() { removeEventListener('message', hand); stage.close(); } };
}
