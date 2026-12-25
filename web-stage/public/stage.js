/*
 * The stage's host code: plays ONE pack in a sandboxed frame and speaks windy.effect-feed.v1 to it.
 * No page code in here: the Gallery and this preview use the same file.
 *
 *   const stage = openStage({ mount, url, packId, settings, seed, onEvent });
 *   stage.send({ type: 'moment', name: 'start', t: 0 });
 *   stage.close();
 *
 * onEvent gets: { type: 'loading', progress } | { type: 'ready', plays } | { type: 'state', fps } | { type: 'done' } | { type: 'save', data } | { type: 'failed', why }
 *   why: 'no-load' (nothing drawn in time) | 'silent' (no state for 5 s that this computer had time for) | 'navigated' (it left its page) | 'flood' | 'grabbed' (it took the keyboard)
 *   plays: it can be played. Between stage.play(true) and stage.play(false) the page tells it where the mouse or finger is and which of seven places on the keyboard is pressed.
 *   save: a text the pack wants back as hello.saved the next time (a high score). The page keeps it, on this device; the stage never does.
 * After 'failed' the frame is already gone. The page around it never waits for a pack.
 */
export const LIMITS = { loadMs: 10000, silentMs: 5000, messagesPerSecond: 120 };
const SAVED = 65536;                                    // letters a pack may keep
const TICK = 250;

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

// What a game hears of the keyboard: seven places, never a letter. A pack that draws a sign-in box gets no password.
const PLACES = { ArrowUp: 'up', KeyW: 'up', ArrowLeft: 'left', KeyA: 'left', ArrowDown: 'down', KeyS: 'down', ArrowRight: 'right', KeyD: 'right', Space: 'jump', Enter: 'fire', ShiftLeft: 'run', ShiftRight: 'run' };
/** A clear sheet over the pack: mouse, touch and pen end here and go on as a place on the picture, pressed or not, at most once a picture. */
function catchHands(mount, frame, send) {
  const sheet = document.createElement('div'), held = new Set(), moved = new Map(), heard = new AbortController(), listen = { signal: heard.signal };
  sheet.tabIndex = 0; sheet.setAttribute('aria-label', 'The game'); sheet.setAttribute('role', 'application');
  Object.assign(sheet.style, { position: 'absolute', inset: '0', touchAction: 'none', outline: 'none', zIndex: '1' });
  let waits = 0;
  const flush = () => { waits = 0; moved.forEach((where) => send(where)); moved.clear(); };
  const at = (e, down) => { const box = frame.getBoundingClientRect(); return { type: 'pointer', id: e.pointerId, x: Math.round(e.clientX - box.left), y: Math.round(e.clientY - box.top), down }; };
  const now = (e, down) => { moved.delete(e.pointerId); send(at(e, down)); };                    // a press is never lost, only moves are gathered
  sheet.addEventListener('pointerdown', (e) => { sheet.focus(); try { sheet.setPointerCapture(e.pointerId); } catch { /* it is gone already */ } now(e, true); }, listen);
  sheet.addEventListener('pointermove', (e) => { moved.set(e.pointerId, at(e, e.buttons > 0)); waits ||= requestAnimationFrame(flush); }, listen);
  for (const event of ['pointerup', 'pointercancel']) sheet.addEventListener(event, (e) => now(e, false), listen);
  sheet.addEventListener('contextmenu', (e) => e.preventDefault(), listen);
  const key = (code, down) => {
    const place = PLACES[code], was = [...held].some((other) => PLACES[other] === place);
    if (down) held.add(code); else held.delete(code);
    if (was !== [...held].some((other) => PLACES[other] === place)) send({ type: 'key', place, down });
  };
  addEventListener('keydown', (e) => { if (!Object.hasOwn(PLACES, e.code) || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('button, a, input')) return; e.preventDefault(); if (!held.has(e.code)) key(e.code, true); }, listen);
  addEventListener('keyup', (e) => { if (held.has(e.code)) key(e.code, false); }, listen);
  const release = () => [...held].forEach((code) => key(code, false));
  addEventListener('blur', release, listen);
  mount.append(sheet); sheet.focus();
  return { end() { release(); cancelAnimationFrame(waits); heard.abort(); sheet.remove(); } };
}

export function openStage({ mount, url, html, packId, settings = DEFAULT_SETTINGS, seed = 1, onEvent = () => {}, limits = LIMITS,
  device = describeDevice, allow = { words: false, caret: false }, saved = null, pages = 1 }) {
  const frame = document.createElement('iframe');      // pages: how often its page may load; two only when the page's files are handed over (from-files.js)
  frame.setAttribute('sandbox', 'allow-scripts');       // never allow-same-origin
  frame.setAttribute('allow', 'autoplay');              // sound only; everything else stays refused
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('title', `Effect pack ${packId}`);
  frame.tabIndex = -1;
  frame.inert = true;                                   // no focus, no click, whatever its page tries: it has no use for either
  // Browsers let a page inside take the focus all the same (measured 2026-12-25), and with it what is typed: that ends the pack at once.
  const guard = () => { if (document.activeElement === frame) fail('grabbed'); };
  addEventListener('blur', guard);

  let port = null, closed = false, ready = false, loads = 0, loaded = -1;
  let current = { ...settings };
  let lastSign = performance.now(), second = lastSign, inSecond = 0, most = limits.messagesPerSecond, hands = null;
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
    hands?.end(); closed = true; removeEventListener('blur', guard);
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
      ...(typeof saved === 'string' ? { saved } : {}),
    });
    queue.splice(0).forEach((message) => port.postMessage(message));
  }

  function fromPack(data) {
    if (closed) return;
    const now = performance.now();
    if (now - second > 1000) { most = limits.messagesPerSecond * Math.min(10, (now - second) / 1000); second = now; inSecond = 0; }      // after a busy moment they come all at once
    if (++inSecond > most) { fail('flood'); return; }
    if (!data || typeof data !== 'object') return;
    if (data.type === 'loading' && !ready) {       // a large pack buys time only by getting further
      const progress = Math.min(1, Number(data.progress));
      if (progress > loaded) { loaded = progress; lastSign = now; onEvent({ type: 'loading', progress }); }
    } else if (data.type === 'ready' && !ready) { ready = true; lastSign = now; onEvent({ type: 'ready', plays: data.plays === true }); }
    else if (data.type === 'state' && Number.isFinite(data.fps)) { lastSign = now; onEvent({ type: 'state', fps: Math.max(0, data.fps) }); }
    else if (data.type === 'done') { lastSign = now; onEvent({ type: 'done' }); }
    // A pack that is given the words keeps nothing: what a person dictated is never left behind on the disk.
    else if (data.type === 'save' && !allow.words && typeof data.data === 'string' && data.data.length <= SAVED) onEvent({ type: 'save', data: data.data });
  }

  // A hidden tab draws nothing, so silence there is not the pack's fault.
  function wake() { lastSign = performance.now(); }
  let ticked = performance.now();
  const timer = setInterval(() => {
    const now = performance.now(), late = now - ticked - TICK;
    ticked = now;
    if (late > TICK) lastSign = Math.min(now, lastSign + late);      // the page itself came late: the computer was busy, not the pack
    guard();
    if (closed || document.hidden) return;
    const quiet = now - lastSign;
    if (!ready && quiet > limits.loadMs) fail('no-load');
    else if (ready && quiet > limits.silentMs) fail('silent');
  }, TICK);

  const observer = new ResizeObserver(() => send({ type: 'device', device: device(), display: size() }));

  window.addEventListener('message', takePort);
  document.addEventListener('visibilitychange', wake);
  frame.addEventListener('load', () => { loads += 1; if (loads > pages) fail('navigated'); });
  if (html) frame.srcdoc = html; else frame.src = url;        // html: a pack that lies inside the app (phone-stage)
  mount.append(frame);
  observer.observe(mount);

  return {
    frame, send, close,
    /** The person pressed "Play it" (or stopped). The pack never gets a real key or click: the page catches them (catchHands). */
    play(on) {
      if (closed || on === !!hands) return;
      if (hands) { hands.end(); hands = null; } else hands = catchHands(mount, frame, send);
      send({ type: 'play', on });
    },
    settings(next) { current = { ...current, ...next }; send({ type: 'settings', settings: current }); },
    get open() { return !closed; },
  };
}
