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
  webm: 'video/webm', wasm: 'application/wasm', glb: 'model/gltf-binary',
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

/** Our script goes in front of everything the pack wrote, right after its doctype. */
export function withBoot(html) {
  const tag = `<script src="${BOOT_PATH}"></script>`;
  const m = /^\uFEFF?(?:\s|<!--[\s\S]*?-->)*<!doctype[^>]*>/i.exec(html);
  return m ? m[0] + tag + html.slice(m[0].length) : tag + html;
}

/**
 * @param {Request} request
 * @param {{ getFile: (id: string, version: string, file: string) => Promise<Uint8Array|null>, boot: string | (() => Promise<Uint8Array|null>),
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
  const bytes = mine && await env.getFile(want.id, want.version, want.file);
  if (!bytes) return answer(404, 'not here', TYPES.txt, 'no-store');
  const ext = want.file.includes('.') ? want.file.split('.').pop().toLowerCase() : '';
  const type = TYPES[ext] || 'application/octet-stream';
  const forever = 'public, max-age=31536000, immutable';   // a version never changes
  if (ext === 'html') return answer(200, withBoot(new TextDecoder().decode(bytes)), type, 'public, max-age=300');
  return answer(200, bytes, type, forever);
}
