// The packs' own origin.
//
// Every pack has an address of its own, <pack id>.<packs host>, that holds nothing else: no account, no cookie, no
// page of ours, no other pack. Browsers then give each pack its own process, so one that hangs stops neither the
// gallery nor the pack that waits behind it (measured 2026-12-24: on one shared address it stopped both). The
// answers below lock the page in three ways at once, so that one mistake is not enough:
//   1. CSP `sandbox allow-scripts`: the page gets an origin of its own that nobody shares, even when it is opened
//      outside the player. No storage, no cookies, no popups, no forms, no top navigation.
//   2. CSP with no network: files only from this pack's own address, no frames. (fetch may read them too, since 2026-12-25: that is
//      how Rust, C++ and most libraries load their parts. It opens nothing new: a picture could always ask this address.)
//   3. Permissions-Policy: no microphone, camera, clipboard, location and so on.
// The fourth lock is the GALLERY page's own CSP `frame-src https://*.<packs host>`: without it a pack could navigate its own
// frame to a stranger's address and carry numbers out in the address. galleryCsp() below writes it.
//
// Pure: a web Request in, a web Response out. The lab server (serve.mjs) and the Cloudflare Worker use this one file.

export const BOOT_PATH = '/__stage/boot.js';

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
  otf: 'font/otf', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4',
  webm: 'video/webm', wasm: 'application/wasm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', ktx2: 'image/ktx2',
  flac: 'audio/flac', aac: 'audio/aac', opus: 'audio/ogg',
};

const DENIED = ['accelerometer', 'bluetooth', 'camera', 'clipboard-read', 'clipboard-write', 'display-capture',
  'encrypted-media', 'fullscreen', 'gamepad', 'geolocation', 'gyroscope', 'hid', 'idle-detection', 'local-fonts',
  'magnetometer', 'microphone', 'midi', 'payment', 'picture-in-picture', 'publickey-credentials-get',
  'screen-wake-lock', 'serial', 'storage-access', 'usb', 'xr-spatial-tracking'];

export const PERMISSIONS_POLICY = DENIED.map((name) => `${name}=()`).join(', ');

/** The pack page's own policy. `origin` is the packs origin, written out: 'self' is not reliable in a sandbox. */
export function packCsp(origin, galleryOrigins) {
  return [
    "default-src 'none'",
    `script-src ${origin} 'wasm-unsafe-eval'`,      // files only, no inline script: the same rule as Windy Word's stage
    `style-src ${origin} 'unsafe-inline'`,
    `img-src ${origin} data: blob:`,
    `media-src ${origin} data: blob:`,
    `font-src ${origin} data:`,
    'worker-src blob:',
    `connect-src ${origin}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "webrtc 'block'",
    `frame-ancestors ${galleryOrigins.length ? galleryOrigins.join(' ') : "'none'"}`,
    'sandbox allow-scripts',
  ].join('; ');
}

/** The policy the GALLERY page must send: its frames may hold packs and nothing else.
 *  packsSource: 'https://*.<packs host>'. */
export function galleryCsp(packsSource) {
  return `default-src 'self'; frame-src ${packsSource}; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
}

// A pack never carries a name that sounds like us
// or that a mail record uses.
export const RESERVED = new Set(['www', 'mail', 'admin', 'account', 'accounts', 'login', 'signin', 'auth', 'api', 'app', 'help',
  'support', 'billing', 'pay', 'send', 'smtp', 'imap', 'mx', 'ns1', 'ns2', 'autoconfig', 'autodiscover', 'status', 'secure', 'windy', 'windydrop', 'windydrops']);

/** /p/<pack id>/<version>/<file path> -> its parts, or null for anything that is not exactly that. */
export function parsePackPath(pathname) {
  let path;
  try { path = decodeURIComponent(pathname); } catch { return null; }
  if (/[\\\0%]/.test(path)) return null;
  const m = /^\/p\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)\/(.+)$/.exec(path);
  if (!m || m[1].length > 63 || RESERVED.has(m[1])) return null;              // 63: the longest name an address may have
  if (m[3].split('/').some((part) => part === '' || part.startsWith('.'))) return null;   // no .., no hidden files
  return { id: m[1], version: m[2], file: m[3] };
}

/** Our script stands in front of everything the pack wrote: nothing of the page is looked at, so nothing in it can come first. Browsers
 *  ignore the page's own doctype after ours. */
export const PREFIX = `<!doctype html><script src="${BOOT_PATH}"></script>`;

/** A file as a stream with one of our lines in front, a byte order mark dropped: a page or a script may be large too. */
function behind(line, body) {
  let first = true;
  return new Response(body).body.pipeThrough(new TransformStream({
    transform(part, out) {
      if (first) { first = false; if (part[0] === 0xEF && part[1] === 0xBB && part[2] === 0xBF) part = part.subarray(3); out.enqueue(new TextEncoder().encode(line(part))); }
      out.enqueue(part);
    },
    flush(out) { if (first) out.enqueue(new TextEncoder().encode(line(new Uint8Array()))); },
  }));
}
export const withBoot = (body) => behind(() => PREFIX, body);

/** A pack can make more documents than its page: an <iframe srcdoc> that no policy forbids, for one. Our script was never in those, so WebRTC,
 *  which the policy does not close in every browser, would be there. But no script runs anywhere in a pack's documents that is not a file of this
 *  host (no inline, no eval, and `nosniff` keeps every other type from being a script). So each script file closes the doors first.
 *  What the pack declares in the same file counts BEFORE its first line (function, let, const, class ...), so our line uses no name, only syntax and
 *  literals; and it fails shut: it throws when a door stays open, and in a module where no script of ours has been, and nothing of that file runs.
 *  The deploy tool compares it letter for letter (see README.md): a change here needs a new tool first. */
export const SHUT = "{if(this===void 0){if(!({}).constructor.__windyShut)throw'no script before the stage'}else{const d=({}).constructor.defineProperty;for(const n of['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel','WebTransport']){d(this,n,{value:void 0,writable:false,configurable:false});if(this[n]!==void 0)throw'a door is open'}if(!({}).constructor.__windyShut)d(({}).constructor,'__windyShut',{value:true})}}";
/** A file that begins with 'use strict' keeps it. */
export const withShut = (body) => behind((start) => `${/^\s*(['"])use strict\1/.test(new TextDecoder().decode(start.subarray(0, 200))) ? "'use strict';" : ''}${SHUT}`, body);

/** 'bytes=10-19' and the size -> { offset, length }; null: no range asked, or a kind we answer with the whole file; false: outside the file. */
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null;
  const first = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), last = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[1] && m[2] && Number(m[2]) < Number(m[1])) return null;
  return first >= size || (!m[1] && Number(m[2]) === 0) ? false : { offset: first, length: last - first + 1 };
}

/**
 * A file is { size, read(range?) }: read gives the bytes or a stream of them, and nothing is read before it is asked for. So a pack may
 * be a gigabyte and the host never holds more than a piece of it. undefined: it was taken down since we looked.
 * @param {Request} request
 * @param {{ getFile: (id: string, version: string, file: string) => Promise<Uint8Array|{size: number, read: Function}|null>, boot: string | (() => Promise<Uint8Array|null>),
 *           galleryOrigins: string[] }} env
 */
export async function servePack(request, env) {
  const url = new URL(request.url);
  const headers = {
    'Content-Security-Policy': packCsp(url.origin, env.galleryOrigins),
    'Permissions-Policy': PERMISSIONS_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Origin-Agent-Cluster': '?1',                   // a process per pack, even where the addresses share a domain
    'Access-Control-Allow-Origin': '*',             // the sandboxed page is nobody's origin: its own modules and textures need this
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'X-Robots-Tag': 'noindex',
    'X-DNS-Prefetch-Control': 'off',                // no name looked up ahead for a link to a stranger's address
  };
  const answer = (status, body, type, cache) => new Response(request.method === 'HEAD' ? null : body, {
    status, headers: { ...headers, 'Content-Type': type, 'Cache-Control': cache },
  });
  if (request.method !== 'GET' && request.method !== 'HEAD') return answer(405, 'no', TYPES.txt, 'no-store');
  if (url.pathname === BOOT_PATH) return answer(200, typeof env.boot === 'function' ? await env.boot() : env.boot, TYPES.js, 'public, max-age=300');
  // A pack is a picture inside the Gallery, never a page of its own: nobody can send a pack's address around as a website.
  if (request.headers.get('Sec-Fetch-Dest') === 'document') return answer(403, 'Effects play at https://windyword.ai/effects', TYPES.txt, 'no-store');
  const want = parsePackPath(url.pathname);
  const mine = want && url.hostname.split('.')[0] === want.id;   // a pack's address answers for that pack only
  const got = mine && await env.getFile(want.id, want.version, want.file);
  const file = got instanceof Uint8Array ? { size: got.length, read: (part) => (part ? got.subarray(part.offset, part.offset + part.length) : got) } : got;
  if (!file) return answer(404, 'not here', TYPES.txt, 'no-store');
  const ext = want.file.includes('.') ? want.file.split('.').pop().toLowerCase() : '';
  const type = TYPES[ext] || 'application/octet-stream';
  // A version never changes, so its files may be kept for a year. But not those that carry a lock of ours: a new lock must reach everybody within a day.
  const forever = ['js', 'mjs', 'svg'].includes(ext) ? 'public, max-age=86400' : 'public, max-age=31536000, immutable';
  // As a document only a page of the pack: an svg can hold scripts, and a picture of it cannot. Where the browser does not say what it wants, the svg's own policy runs none.
  if (ext !== 'html' && ['iframe', 'frame', 'object', 'embed'].includes(request.headers.get('Sec-Fetch-Dest'))) return answer(403, 'no', TYPES.txt, 'no-store');
  if (ext === 'svg') headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace(/script-src [^;]*/, "script-src 'none'");
  if (ext === 'html' || ext === 'js' || ext === 'mjs') {      // whole, never in pieces: our line stands in front
    const body = request.method === 'HEAD' ? null : await file.read();
    if (body === undefined) return answer(404, 'not here', TYPES.txt, 'no-store');
    return answer(200, body && (ext === 'html' ? withBoot : withShut)(body), type, ext === 'html' ? 'public, max-age=300' : forever);
  }
  const part = parseRange(request.headers.get('Range'), file.size);      // video, sound and large files come in pieces
  if (part === false) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${file.size}`, 'Cache-Control': 'no-store' } });
  const body = request.method === 'HEAD' ? null : await file.read(part);
  if (body === undefined) return answer(404, 'not here', TYPES.txt, 'no-store');      // taken down a moment ago
  return new Response(body, { status: part ? 206 : 200, headers: { ...headers, 'Content-Type': type, 'Cache-Control': forever,
    'Accept-Ranges': 'bytes', 'Content-Length': String(part ? part.length : file.size), ...(part ? { 'Content-Range': `bytes ${part.offset}-${part.offset + part.length - 1}/${file.size}` } : {}) } });
}
