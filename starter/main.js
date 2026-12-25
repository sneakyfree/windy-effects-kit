/*
 * Example Spark: the smallest complete Windy Effects pack (windy.effect-feed.v1).
 *
 * The stage hands the pack ONE MessagePort, window.windyEffect.port. Nothing else is used: no network, no storage,
 * no other window, no file outside this folder.
 *
 * In (Word -> pack):  hello, voice (~60 a second on a computer; fewer on a phone), moment (start, paste, cancel
 *                     are drawn; the rest are ignored), settings, device (v1.1: the phone turned), bye.
 * Out (pack -> Word): ready (after the first frame is drawn), state {fps} once a second, done (the finish is over).
 *
 * Drawing: a 2D canvas. A glow along the bottom follows the voice; each beat sends up a few sparks; start opens a
 * small ring; paste bursts sparks where the words land (paste.at) or at the centre; cancel turns the sparks grey and
 * lets them fall. Randomness comes only from hello.seed, so the same feed gives the same
 * pictures.
 *
 * One pack for every device (v1.1): it sizes itself from hello.display and hello.device, never from fixed pixels.
 * Sizes and speeds scale with the shorter side of the screen (720 CSS px = 1); on a phone it spends fewer sparks,
 * keeps a thinner glow and lifts its floor above the phone's record button and home bar; with battery_saver on it
 * spends fewer still. A `device` message mid-take (the phone turned) resizes it without starting over.
 */
(function (root) {
  'use strict';

  var win = root.window || root;
  var effect = win.windyEffect;
  if (!effect || !effect.port) return;          // not inside a stage: do nothing
  var port = effect.port;
  var doc = win.document;
  var canvas = doc.getElementById('stage');
  var g = canvas.getContext('2d');
  var raf = function (f) { return win.requestAnimationFrame(f); };

  // ---- state -------------------------------------------------------------------------------------------------
  var W = 800, H = 600, dpr = 1;
  var settings = { intensity: 1, volume: 1, reduce_flashing: false, reduce_motion: false, quality: 1, height: 1, color: '' };
  var device = { kind: 'desktop', os: 'linux', form: 'computer', orientation: 'landscape', battery_saver: false };
  var scale = 1;                                 // sizes and speeds: the shorter screen side / 720, kept in 0.4..2
  var rand = mulberry32(0);
  var voice = { level: 0, pitch: 0.35, edge: 0, beat: 0 };
  var glow = { level: 0, pitch: 0.35 };          // what the glow shows: the voice, followed slowly (see step)
  var lastBeat = 0;
  var sparks = [];                               // { x, y, vx, vy, life, max, hue, grey }
  var rings = [];                                // { x, y, r, life, max }
  var finishing = false;                         // paste or cancel came: say done when nothing is left
  var saidReady = false, saidDone = false, closed = false;
  var lastT = null, stateAt = null, framesSince = 0;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp01(v) { return typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; }
  function say(msg) { try { port.postMessage(msg); } catch (_) { /* the stage went away */ } }

  // How much to draw: the person's intensity, lighter at quality 2 and 3, lighter on a phone and on battery saver.
  function amount(n) {
    var q = settings.quality === 3 ? 0.35 : settings.quality === 2 ? 0.65 : 1;
    var budget = (device.kind === 'phone' ? 0.6 : 1) * (device.battery_saver ? 0.5 : 1);
    return Math.max(1, Math.round(n * (0.25 + 0.75 * clamp01(settings.intensity)) * q * budget));
  }
  function phone() { return device.kind === 'phone'; }
  // Where sparks rise from: the bottom edge on a computer; on a phone, above the record button and the home bar.
  function floorY() { return phone() ? H * 0.8 : H - 6; }
  function sparkSize() { return Math.max(3, Math.round(4 * scale)); }

  function applyDevice(d) {
    if (!d || typeof d !== 'object') return;
    if (d.kind === 'desktop' || d.kind === 'phone') device.kind = d.kind;
    if (typeof d.os === 'string') device.os = d.os;
    if (typeof d.form === 'string') device.form = d.form;
    if (d.orientation === 'portrait' || d.orientation === 'landscape') device.orientation = d.orientation;
    if (typeof d.battery_saver === 'boolean') device.battery_saver = d.battery_saver;
  }
  function motion() { return settings.reduce_motion ? 0.25 : 1; }

  function applySettings(s) {
    if (!s || typeof s !== 'object') return;
    if (isFinite(s.intensity)) settings.intensity = clamp01(s.intensity);
    if (isFinite(s.volume)) settings.volume = clamp01(s.volume);
    if (typeof s.reduce_flashing === 'boolean') settings.reduce_flashing = s.reduce_flashing;
    if (typeof s.reduce_motion === 'boolean') settings.reduce_motion = s.reduce_motion;
    if (s.quality === 1 || s.quality === 2 || s.quality === 3) settings.quality = s.quality;
    settings.height = s.height > 0 ? s.height / 100 : 1;          // the person's own look: missing = yours
    settings.color = typeof s.color === 'string' ? s.color : '';
  }

  function resize(d) {
    if (d && d.w > 0 && d.h > 0) { W = d.w; H = d.h; }
    if (d && d.dpr > 0) dpr = d.dpr;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (g.setTransform) g.setTransform(dpr, 0, 0, dpr, 0, 0);
    scale = Math.max(0.4, Math.min(2, Math.min(W, H) / 720));
  }

  // ---- reactions -----------------------------------------------------------------------------------------------
  function spray(x, y, n, speed, hue) {
    for (var i = 0; i < n; i++) {
      var a = rand() * Math.PI * 2, v = speed * scale * (0.3 + rand() * 0.7) * motion();
      var max = 0.6 + rand() * 0.9;
      sparks.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * scale * 0.3 * motion(), life: max, max: max, hue: hue + rand() * 30, grey: false });
    }
  }

  function onStart() {
    finishing = false; saidDone = false;
    for (var i = 0; i < sparks.length; i++) sparks[i].life = Math.min(sparks[i].life, 0.8);     // the old finish makes room
    rings.push({ x: W / 2, y: floorY() - 18 * scale, r: 8 * scale, life: 0.7, max: 0.7 });
  }

  function onBeat() {
    var n = amount(4);
    for (var i = 0; i < n; i++) spray(rand() * W, floorY(), 1, 160, 20 + voice.pitch * 40);
  }

  function onPaste(m) {
    var words = Math.max(0, Math.min(400, Math.floor(m.wordCount || 0)));
    var at = m.at && isFinite(m.at.x) && isFinite(m.at.y) ? m.at : { x: W / 2, y: H / 2 };
    spray(at.x, at.y, amount(24 + words * 0.8), 260 + Math.min(words, 200) * 2, 15);
    rings.push({ x: at.x, y: at.y, r: 6 * scale, life: 0.6, max: 0.6 });
    finishing = true;
  }

  function onCancel() {
    for (var i = 0; i < sparks.length; i++) { sparks[i].grey = true; sparks[i].vx *= 0.2; sparks[i].vy = Math.abs(sparks[i].vy) * 0.2; }
    finishing = true;
  }

  // ---- the feed ------------------------------------------------------------------------------------------------
  port.onmessage = function (e) {
    var m = e && e.data;
    if (!m || typeof m !== 'object' || closed) return;
    switch (m.type) {
      case 'hello':
        rand = mulberry32(m.seed >>> 0);
        applySettings(m.settings);
        applyDevice(m.device);
        resize(m.display);
        break;
      case 'device':                              // v1.1: the phone turned, the window resized, battery saver changed
        applyDevice(m.device);
        resize(m.display);
        break;
      case 'voice':
        voice.level = clamp01(m.level); voice.pitch = clamp01(m.pitch); voice.edge = clamp01(m.edge); voice.beat = clamp01(m.beat);
        if (voice.beat > 0.8 && lastBeat <= 0.8) onBeat();
        lastBeat = voice.beat;
        break;
      case 'moment':
        if (m.name === 'start') onStart();
        else if (m.name === 'paste') onPaste(m);
        else if (m.name === 'cancel') onCancel();
        break;                                    // other moments: not drawn by this pack
      case 'settings':
        applySettings(m.settings);
        break;
      case 'bye':
        closed = true;
        sparks.length = 0; rings.length = 0;
        g.clearRect(0, 0, W, H);
        break;
      default:
        break;
    }
  };
  if (typeof port.start === 'function') port.start();

  // ---- drawing -------------------------------------------------------------------------------------------------
  function step(dt) {
    // The glow rises with the voice in 0.1 s and sinks in 0.6 s, like something that burns. Make both shorter and it jumps with
    // every syllable, longer and it flows.
    glow.level += (voice.level - glow.level) * (1 - Math.exp(-dt / (voice.level > glow.level ? 0.1 : 0.6)));
    glow.pitch += (voice.pitch - glow.pitch) * (1 - Math.exp(-dt / 0.6));
    for (var i = sparks.length - 1; i >= 0; i--) {
      var s = sparks[i];
      s.vy += (s.grey ? 420 : 260) * scale * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.life -= dt * (s.grey ? 1.4 : 1);
      if (s.life <= 0 || s.y > H + 20) sparks.splice(i, 1);
    }
    for (var j = rings.length - 1; j >= 0; j--) {
      var r = rings[j];
      r.r += 220 * scale * dt * motion();
      r.life -= dt;
      if (r.life <= 0) rings.splice(j, 1);
    }
  }

  function draw() {
    g.clearRect(0, 0, W, H);
    // the voice glow along the bottom
    var level = glow.level * (0.4 + 0.6 * clamp01(settings.intensity));
    var band = phone() ? H * (0.01 + 0.05 * level) : H * (0.02 + 0.10 * level);
    band *= settings.height;
    var hue = settings.color === 'rainbow' ? Math.round(lastT / 20) % 360 : Math.round(210 - glow.pitch * 190);
    g.globalAlpha = 0.15 + 0.45 * level;
    g.fillStyle = settings.color.charAt(0) === '#' ? settings.color : 'hsl(' + hue + ', 90%, 55%)';
    g.fillRect(0, H - band, W, band);
    // rings
    for (var j = 0; j < rings.length; j++) {
      var r = rings[j];
      g.globalAlpha = 0.7 * (r.life / r.max);
      g.strokeStyle = 'hsl(40, 100%, 70%)';
      g.lineWidth = Math.max(2, 3 * scale);
      g.beginPath(); g.arc(r.x, r.y, r.r, 0, Math.PI * 2); g.stroke();
    }
    var peak = settings.reduce_flashing ? 0.6 : 1;
    for (var i = 0; i < sparks.length; i++) {
      var s = sparks[i];
      g.globalAlpha = peak * Math.max(0, s.life / s.max);
      g.fillStyle = s.grey ? 'hsl(0, 0%, 60%)' : 'hsl(' + Math.round(s.hue) + ', 100%, 60%)';
      var z = sparkSize();
      g.fillRect(s.x - z / 2, s.y - z / 2, z, z);
    }
    g.globalAlpha = 1;
  }

  function frame(now) {
    if (closed) return;
    var dt = lastT === null ? 0 : Math.max(0, Math.min(0.1, (now - lastT) / 1000));
    lastT = now;
    step(dt);
    draw();
    if (!saidReady) { saidReady = true; say({ type: 'ready' }); }
    framesSince += 1;
    if (stateAt === null) stateAt = now;
    else if (now - stateAt >= 1000) {
      say({ type: 'state', fps: Math.round(framesSince * 1000 / (now - stateAt)) });
      stateAt = now; framesSince = 0;
    }
    if (finishing && !saidDone && sparks.length === 0 && rings.length === 0) { saidDone = true; say({ type: 'done' }); }
    raf(frame);
  }

  resize(null);
  raf(frame);
}(typeof window !== 'undefined' ? { window: window } : globalThis));
