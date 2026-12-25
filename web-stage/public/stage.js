/*
 * The stage's host code: plays ONE pack in a sandboxed frame and speaks windy.effect-feed.v1 to it.
 * No page code in here: the Gallery and this preview use the same file.
 *
 *   const stage = openStage({ mount, url, packId, settings, seed, onEvent });
 *   stage.send({ type: 'moment', name: 'start', t: 0 });
 *   stage.close();
 *
 * onEvent gets: { type: 'loading', progress } | { type: 'ready' } | { type: 'state', fps } | { type: 'done' } | { type: 'failed', why }
 *   why: 'no-load' (nothing drawn in time) | 'silent' (no state for 2 s) | 'navigated' (it left its page) | 'flood'
 * After 'failed' the frame is already gone. The page around it never waits for a pack.
 */
export const LIMITS = { loadMs: 10000, silentMs: 2000, messagesPerSecond: 120 };

export const DEFAULT_SETTINGS = Object.freeze({
  intensity: 0.8, volume: 0.6, reduce_flashing: false, reduce_motion: false, quality: 1,
});

/** What the pack may know about the device: coarse on purpose (contract, section 6). */
export function describeDevice(win = window) {
  const ua = win.navigator.userAgent;
  const touch = win.navigator.maxTouchPoints > 1;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch);
  const android = /Android/.test(ua);
  const os = ios ? 'ios' : android ? 'android' : /Windows/.test(ua) ? 'windows' : /Mac/.test(ua) ? 'macos' : 'linux';
  const phone = ios || android;
  const tablet = phone && Math.min(win.screen.width, win.screen.height) >= 700;
  return {
    kind: phone ? 'phone' : 'desktop', os, form: !phone ? 'computer' : tablet ? 'tablet' : 'phone',
    orientation: win.innerWidth >= win.innerHeight ? 'landscape' : 'portrait', battery_saver: false,
  };
}

export function openStage({ mount, url, html, packId, settings = DEFAULT_SETTINGS, seed = 1, onEvent = () => {}, limits = LIMITS,
  device = describeDevice, allow = { words: false, caret: false } }) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');       // never allow-same-origin
  frame.setAttribute('allow', 'autoplay');              // sound only; everything else stays refused
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('title', `Effect pack ${packId}`);
  frame.tabIndex = -1;

  let port = null, closed = false, ready = false, loads = 0, loaded = -1;
  let current = { ...settings };
  let lastSign = performance.now(), second = 0, inSecond = 0;
  const queue = [];

  const size = () => {
    const box = mount.getBoundingClientRect();
    return { w: Math.max(1, Math.round(box.width)), h: Math.max(1, Math.round(box.height)), dpr: window.devicePixelRatio || 1 };
  };

  function send(message) {
    if (closed) return;
    if (port) port.postMessage(message); else if (message.type !== 'voice') queue.push(message);
  }
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    observer.disconnect();
    window.removeEventListener('message', takePort);
    document.removeEventListener('visibilitychange', wake);
    if (port) { port.onmessage = null; port.close(); }
    frame.remove();
  }
  function fail(why) { if (!closed) { close(); onEvent({ type: 'failed', why }); } }

  function takePort(event) {
    if (event.source !== frame.contentWindow || port || closed) return;       // the first one only
    if (!event.data || event.data.type !== 'windy-stage-port' || !event.ports[0]) return;
    port = event.ports[0];
    port.onmessage = ({ data }) => fromPack(data);
    const now = device();
    port.postMessage({
      type: 'hello', feed: 1, pack_id: packId, seed, display: size(), settings: current, os: now.os, device: now,
      allow,                                            // the web never offers the words; the app asks the person
    });
    queue.splice(0).forEach((message) => port.postMessage(message));
  }

  function fromPack(data) {
    if (closed) return;
    const now = performance.now();
    if (now - second > 1000) { second = now; inSecond = 0; }
    if (++inSecond > limits.messagesPerSecond) { fail('flood'); return; }
    if (!data || typeof data !== 'object') return;
    if (data.type === 'loading' && !ready) {       // a large pack buys time only by getting further
      const progress = Math.min(1, Number(data.progress));
      if (progress > loaded) { loaded = progress; lastSign = now; onEvent({ type: 'loading', progress }); }
    } else if (data.type === 'ready' && !ready) { ready = true; lastSign = now; onEvent({ type: 'ready' }); }
    else if (data.type === 'state' && Number.isFinite(data.fps)) { lastSign = now; onEvent({ type: 'state', fps: Math.max(0, data.fps) }); }
    else if (data.type === 'done') { lastSign = now; onEvent({ type: 'done' }); }
  }

  // A hidden tab draws nothing, so silence there is not the pack's fault.
  function wake() { lastSign = performance.now(); }
  const timer = setInterval(() => {
    if (document.hidden) return;
    const quiet = performance.now() - lastSign;
    if (!ready && quiet > limits.loadMs) fail('no-load');
    else if (ready && quiet > limits.silentMs) fail('silent');
  }, 250);

  const observer = new ResizeObserver(() => send({ type: 'device', device: device(), display: size() }));

  window.addEventListener('message', takePort);
  document.addEventListener('visibilitychange', wake);
  frame.addEventListener('load', () => { loads += 1; if (loads > 1) fail('navigated'); });
  if (html) frame.srcdoc = html; else frame.src = url;        // html: a pack that lies inside the app (phone-stage)
  mount.append(frame);
  observer.observe(mount);

  return {
    frame, send, close,
    settings(next) { current = { ...current, ...next }; send({ type: 'settings', settings: current }); },
    get open() { return !closed; },
  };
}
