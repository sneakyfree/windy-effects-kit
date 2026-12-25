// The flash counter for pictures of ANY pack. The counting core is read from tools/flash/flash.js.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const source = readFileSync(new URL('../flash/flash.js', import.meta.url), 'utf8');
const from = source.indexOf('  var GW = 256'), to = source.indexOf('  function measure(');
if (from < 0 || to < from) throw new Error('tools/flash/flash.js has changed: its counting core was not found');
const core = source.slice(from, to), SIZE = 'var GW = 256, GH = 192,';
if (!core.includes(SIZE)) throw new Error('tools/flash/flash.js has changed: the size of its grid was not found');
const cores = new Map();
/** The counting core for a screen of w x h CSS pixels, in cells of 4 x 4 (the rule's 341 x 256 rectangle stays the same). */
function coreFor(w, h) {
  const key = `${w}x${h}`;
  if (w % 4 || h % 4 || w < 340 || h < 256) throw new Error(`a screen of ${key}: both sides must divide by 4, and the rectangle must fit`);
  if (!cores.has(key)) cores.set(key, new Function('Q1', `${core.replace(SIZE, `var GW = ${w / 4}, GH = ${h / 4},`)}\nreturn { Track, Area, LIN, GW, GH, CELLS, FPS, RW, RH, QUARTER };`)(false));
  return cores.get(key);
}
export const { FPS } = coreFor(1024, 768);

/** An 8-bit PNG without interlace, as browsers write it -> { width, height, channels, data }. */
export function readPng(buffer) {
  let at = 8, width = 0, height = 0, channels = 0;
  const parts = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at), type = buffer.toString('latin1', at + 4, at + 8), body = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = { 2: 3, 6: 4 }[body[9]];
      if (body[8] !== 8 || !channels || body[12]) throw new Error('a PNG of a kind this reader does not know');
    } else if (type === 'IDAT') parts.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)), stride = width * channels, data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = y * (stride + 1) + 1, out = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[out + x - channels] : 0, b = y ? data[out + x - stride] : 0, c = x >= channels && y ? data[out + x - stride - channels] : 0;
      let add = 0;
      if (filter === 1) add = a; else if (filter === 2) add = b; else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      data[out + x] = raw[line + x] + add;
    }
  }
  return { width, height, channels, data };
}

/** Feed it one picture per 1/60 s of a screen of w x h CSS pixels (the background see-through); worst() says how much it flashes. */
export class FlashCount {
  constructor(w = 1024, h = 768) {
    const { Track, Area, CELLS } = this.core = coreFor(w, h);
    // every picture is judged over a black screen and over a white one
    this.screens = [0, 255].map((screen) => ({ screen, points: new Track(0.1), area: new Area(), red: new Track(20), share: new Float32Array(CELLS) }));
    this.frames = 0;
  }

  push({ width, height, channels, data }) {
    const { LIN, GW, GH, CELLS } = this.core, per = width / GW;
    if (!Number.isInteger(per) || height !== GH * per) throw new Error(`a picture of ${width} x ${height}; it must be a multiple of ${GW} x ${GH}`);
    for (const s of this.screens) {
      const lum = new Float32Array(CELLS), red = new Float32Array(CELLS), share = new Float32Array(CELLS);
      for (let y = 0, o = 0; y < height; y++) {
        for (let x = 0; x < width; x++, o += channels) {
          const alpha = channels === 4 ? data[o + 3] / 255 : 1, under = s.screen * (1 - alpha), c = Math.floor(y / per) * GW + Math.floor(x / per);
          const r = LIN[Math.round(data[o] * alpha + under)], g = LIN[Math.round(data[o + 1] * alpha + under)], b = LIN[Math.round(data[o + 2] * alpha + under)];
          lum[c] += 0.2126 * r + 0.7152 * g + 0.0722 * b;
          red[c] += (r - g - b) * 320;
          if (r + g + b > 0) share[c] += r / (r + g + b);
        }
      }
      for (let c = 0; c < CELLS; c++) { lum[c] /= per * per; red[c] /= per * per; share[c] /= per * per; }
      const before = s.share;
      s.points.push(lum, (_c, darker) => darker < 0.8);
      s.area.push(lum);
      s.red.push(red, (c) => Math.max(share[c], before[c]) >= 0.8);
      s.share = share;
    }
    this.frames += 1;
  }

  /** Which count sees how much: over black and over white, the points that flash together, and the area as [whole pairs, rounded up]. */
  detail() { return this.screens.map((s) => `${s.screen ? 'white' : 'black'}: together ${s.points.worst().together}, area ${s.area.worst().join('-')}, red ${s.red.worst().raw}`).join(' | '); }

  /** The most flashes in any one second. general: half a pair counts as a flash (limit 3). whole: the rule's own count, and only
   *  whole pairs of the stricter area count (limit 1 with "reduce flashing" on: a light that passes once is one flash). red: 0. */
  worst() {
    return {
      general: Math.max(...this.screens.map((s) => Math.max(s.points.worst().together, s.area.worst()[1]))),
      whole: Math.max(...this.screens.map((s) => Math.max(s.points.worst().together, s.area.worst()[0]))),
      red: Math.max(...this.screens.map((s) => s.red.worst().raw)),
    };
  }

  /** Where and when `which` (general, whole or red) first goes over `limit`, so that a creator knows what to calm:
   *  { from, to: pictures, across: [from, to], down: [from, to] in percent of the screen, over: 'black' or 'white' }, or null. */
  where(which, limit) {
    const { GW, GH, CELLS, RW, RH, QUARTER } = this.core, hits = [];
    const points = (track, over) => {
      const sums = new Int32Array((GW + 1) * (GH + 1));
      for (let f = 0; f < track.cum.length; f++) {
        const now = track.cum[f], then = f >= FPS ? track.cum[f - FPS] : null, flashes = (c) => Math.ceil(((now[c] - (then ? then[c] : 0)) & 255) / 2);
        let cells = 0;
        for (let c = 0; c < CELLS; c++) if (flashes(c) > limit) cells++;
        if (cells < QUARTER) continue;
        for (let y = 0; y < GH; y++) for (let x = 0, row = 0; x < GW; x++) { row += flashes(y * GW + x) > limit ? 1 : 0; sums[(y + 1) * (GW + 1) + x + 1] = sums[y * (GW + 1) + x + 1] + row; }
        let best = 0, at = null;
        for (let y = 0; y <= GH - RH; y += 2) for (let x = 0; x <= GW - RW; x += 2) {
          const here = sums[(y + RH) * (GW + 1) + x + RW] - sums[y * (GW + 1) + x + RW] - sums[(y + RH) * (GW + 1) + x] + sums[y * (GW + 1) + x];
          if (here > best) { best = here; at = [x, y]; }
        }
        if (best < QUARTER) continue;
        let from = Math.max(0, f - FPS + 1);                       // the window's start; the first change of a cell that flashes is later
        const moved = (g) => { for (let y = at[1]; y < at[1] + RH; y++) for (let x = at[0]; x < at[0] + RW; x++) { const c = y * GW + x; if (flashes(c) > limit && track.cum[g][c] !== (then ? then[c] : 0)) return true; } return false; };
        while (from < f && !moved(from)) from++;
        hits.push({ from, to: f, x: at[0], y: at[1], over });
        return;
      }
    };
    const areas = (area, over) => area.times.forEach((times, i) => {
      for (let lo = 0, hi = 0; hi < times.length; hi++) {
        while (times[hi] - times[lo] >= FPS) lo++;
        const changes = hi - lo + 1;
        if ((which === 'whole' ? Math.floor(changes / 2) : Math.ceil(changes / 2)) > limit) { hits.push({ from: times[lo], to: times[hi], x: (i % area.nx) * area.STEP, y: Math.floor(i / area.nx) * area.STEP, over }); return; }
      }
    });
    for (const s of this.screens) { const over = s.screen ? 'white' : 'black'; if (which === 'red') points(s.red, over); else { points(s.points, over); areas(s.area, over); } }
    if (!hits.length) return null;
    const first = Math.min(...hits.map((h) => h.to)), same = hits.filter((h) => h.to === first), { from, to, x, y, over } = same[Math.floor(same.length / 2)], percent = (n, all) => Math.round((n / all) * 100);
    return { from, to, across: [percent(x, GW), percent(x + RW, GW)], down: [percent(y, GH), percent(y + RH, GH)], over };
  }
}
