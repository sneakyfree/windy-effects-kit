// Two small servers on this computer: the preview page on one address, the pack on another, as on the web.
// Each pack has its own address, <id>.localhost: a different site from the gallery and from every other pack.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, dirname, extname, posix } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { servePack, galleryCsp } from './pack-origin.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
// Only this computer: a creator's folder is nobody else's business in a cafe network.
const listen = (server, port) => new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', () => done(server.address().port)));
/** A file of the pack's folder, read in pieces: a pack may be a gigabyte. */
async function onDisk(path) {
  const about = await stat(path).catch(() => null);
  return about?.isFile() ? { size: about.size, read: (part) => Readable.toWeb(createReadStream(path, part ? { start: part.offset, end: part.offset + part.length - 1 } : {})) } : null;
}
/** Another text whenever a file of the folder changes, comes or goes. Hidden files do not count. */
async function stamp(folder) {
  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).filter((path) => !/(^|[\\/])\./.test(path.slice(folder.length)));
  let newest = 0, bytes = 0;
  for (const about of await Promise.all(files.map((path) => stat(path).catch(() => null)))) if (about) { newest = Math.max(newest, about.mtimeMs); bytes += about.size; }
  return `${files.length} ${bytes} ${newest}`;
}
/** A broken address (a lone percent sign, a host that is none) gets a 404. It must not end the preview. */
const outlive = (handle) => (req, res) => handle(req, res).catch(() => { if (res.headersSent) { res.destroy(); return; } res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('not here'); });

/**
 * @param {{ galleryPort?: number, packsPort?: number, folders: Record<string, string>,
 *   about?: Record<string, { name: string, by: string, say: string, license: string }>, unlocked?: boolean, swap?: [string, string], pages?: Record<string, string> }} options  folders: pack id -> folder;
 *   pages: path -> HTML, more pages beside the Gallery (the trial run's); unlocked and swap are for tests only:
 *   unlocked takes the locks off (to prove that the test would hear a leak), swap replaces a text in the pack's code.
 */
export async function startLab({ galleryPort = 0, packsPort = 0, folders, about = {}, unlocked = false, swap = null, pages = {} }) {
  const boot = await readFile(join(PUBLIC, 'boot.js'), 'utf8');
  let galleryOrigin = '', port = 0;

  const packs = createServer(outlive(async (req, res) => {
    const answer = await servePack(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: Object.fromEntries(['sec-fetch-dest', 'range'].filter((name) => req.headers[name]).map((name) => [name, req.headers[name]])) }), {
      boot, galleryOrigins: [galleryOrigin],
      getFile: async (id, _version, file) => {
        if (!Object.hasOwn(folders, id)) return null;
        const path = join(folders[id], file);
        return swap && file.endsWith('.js') ? Buffer.from((await readFile(path, 'utf8')).replaceAll(...swap)) : onDisk(path);
      },
    });
    if (unlocked) for (const lock of ['Content-Security-Policy', 'Permissions-Policy']) answer.headers.delete(lock);
    answer.headers.set('Cache-Control', 'no-store');      // here a version does change, under its maker's hands
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    if (answer.body) await pipeline(Readable.fromWeb(answer.body), res); else res.end();
  }));
  const gallery = createServer(outlive(async (req, res) => {
    const path = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const headers = { ...(unlocked ? {} : { 'Content-Security-Policy': galleryCsp(`http://*.localhost:${port}`) }), 'Permissions-Policy': 'microphone=(self)', 'Cache-Control': 'no-store' };
    if (path === '/packs.json') {
      res.writeHead(200, { ...headers, 'Content-Type': TYPES['.json'] });
      res.end(JSON.stringify({ packs: Object.keys(folders).map((id) => ({ id, ...about[id], url: `http://${id}.localhost:${port}/p/${id}/1.0.0/index.html` })) }));
      return;
    }
    if (path === '/changed') { // ?id: the preview asks once a second and starts again when the answer is another one
      const id = new URL(req.url, 'http://x').searchParams.get('id');
      if (Object.hasOwn(folders, id)) { const now = await stamp(folders[id]); res.writeHead(200, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }); res.end(now); return; }
    }
    if (Object.hasOwn(pages, path)) { res.writeHead(200, { ...headers, 'Content-Type': TYPES['.html'] }); res.end(pages[path]); return; }
    const file = join(PUBLIC, path === '/' ? 'index.html' : path);
    const bytes = file.startsWith(PUBLIC) ? await readFile(file).catch(() => null) : null;
    res.writeHead(bytes ? 200 : 404, { ...headers, 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8' });
    res.end(bytes || 'not here');
  }));
  galleryOrigin = `http://localhost:${await listen(gallery, galleryPort)}`;
  port = await listen(packs, packsPort);
  return { galleryOrigin, packsPort: port, close: () => { for (const s of [gallery, packs]) { s.closeAllConnections(); s.close(); } } };
}
