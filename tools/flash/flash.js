// The counting core: it looks at every picture and counts flashes as WCAG 2.3.1 defines them.
  var GW = 256, GH = 192, CELLS = GW * GH, RW = 85, RH = 64, QUARTER = Math.ceil(RW * RH * 0.25), FPS = 60, CW = Q1 ? 768 : 512, CH = Q1 ? 576 : 384, CP = Q1 ? 3 : 2;
  var LIN = new Float32Array(256); for (var i = 0; i < 256; i++) { var c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  // pitch programmes: 'low' wanders 0.1 to 0.5; 'high' sits at 0.9; 'step' jumps 0.45 <-> 0.95 with every syllable (what
  // voicing snaps do); 'octave' drops to half pitch on every third syllable (what an octave error does)
  function voice(rate, loud, pitchMode) { return function (i) { var t = i * 1000 / FPS, per = 1000 / rate, syl = (t % per) / per, k = Math.floor(t / per), pitch;
    if (pitchMode === 'high') pitch = 0.9; else if (pitchMode === 'step') pitch = k % 2 ? 0.95 : 0.45; else if (pitchMode === 'octave') pitch = k % 3 === 2 ? 0.42 : 0.85;
    else pitch = 0.3 + 0.2 * Math.sin(t / 900);
    return { t: t, level: loud * (0.12 + 0.88 * Math.exp(-syl * 3.2)), pitch: pitch, edge: (i % 40) < 6 ? 0.8 : 0.05 }; }; }
  function Track(thr, needDark) { this.ext = new Float32Array(CELLS); this.dir = new Int8Array(CELLS); this.aux = new Float32Array(CELLS); this.thr = thr; this.needDark = needDark; this.cum = []; this.count = new Uint8Array(CELLS); this.first = true; this.ev = []; }
  Track.prototype.push = function (val, ok) { // val per cell; ok(cell, darker, a, b) says whether a change counts
    var ext = this.ext, dir = this.dir, thr = this.thr, n = this.count;
    var ev = new Int8Array(CELLS); // +1: this cell got brighter by the threshold at this frame, -1: darker
    if (this.first) { ext.set(val); this.first = false; }
    else for (var c = 0; c < CELLS; c++) { var v = val[c], e = ext[c], d = dir[c];
      if (d >= 0 && v > e && d === 1) ext[c] = v;
      else if (d <= 0 && v < e && d === -1) ext[c] = v;
      else if (v - e >= thr && d <= 0) { if (ok(c, e, v)) { n[c]++; ev[c] = 1; } dir[c] = 1; ext[c] = v; }
      else if (e - v >= thr && d >= 0) { if (ok(c, v, e)) { n[c]++; ev[c] = -1; } dir[c] = -1; ext[c] = v; } }
    this.cum.push(new Uint8Array(n));
  };
  // Worst one-second window. raw: the most flashes N (rounded up) that a quarter of some rectangle's cells EACH make.
  // together: the same, but only where those cells are also inside their flashes at the same time over a quarter of
  // the rectangle (the rule's "occurring concurrently"). A cell is inside a flash between its 1st and 2nd change, 3rd
  // and 4th...; both ways of pairing are tried and the kinder one must still reach a quarter. A thin spike scrolling
  // past makes every point flash, but only a few percent of the area is flashing at any instant.
  Track.prototype.worst = function () {
    var cum = this.cum, F = cum.length, zero = new Uint8Array(CELLS), k = new Uint8Array(CELLS), ps = new Int32Array((GW + 1) * (GH + 1));
    var RX = GW - RW + 1, RY = GH - RH + 1, raw = 0, together = 0, po = new Int32Array((GW + 1) * (GH + 1)), pe = new Int32Array((GW + 1) * (GH + 1));
    function sum(a, x0, y0) { return a[(y0 + RH) * (GW + 1) + x0 + RW] - a[y0 * (GW + 1) + x0 + RW] - a[(y0 + RH) * (GW + 1) + x0] + a[y0 * (GW + 1) + x0]; }
    for (var f = 0; f < F; f++) { var a = f >= FPS ? cum[f - FPS] : zero, b = cum[f], any = 0;
      for (var c = 0; c < CELLS; c++) { k[c] = (b[c] - a[c]) & 255; if (k[c] > any) any = k[c]; }
      var notTogether = false; // once N flashes are not concurrent in this window, more than N (fewer cells) cannot be
      for (var N = Math.min(raw, together) + 1; N <= 12; N++) {
        if (Math.ceil(any / 2) < N) break;
        for (var y = 0; y < GH; y++) { var row = 0; for (var x = 0; x < GW; x++) { row += Math.ceil(k[y * GW + x] / 2) >= N ? 1 : 0; ps[(y + 1) * (GW + 1) + x + 1] = ps[y * (GW + 1) + x + 1] + row; } }
        var hits = [];
        for (var y0 = 0; y0 < RY; y0 += 2) for (var x0 = 0; x0 < RX; x0 += 2) if (sum(ps, x0, y0) >= QUARTER) hits.push(x0, y0);
        if (!hits.length) break;
        if (N > raw) raw = N;
        if (N <= together) continue;
        if (N <= 3) { together = N; continue; } // under the limit either way: no need to ask whether they flash together
        if (notTogether) continue; // keep counting `raw`
        var peakO = new Int32Array(hits.length / 2), peakE = new Int32Array(hits.length / 2), ok = false;
        for (var g = Math.max(0, f - FPS + 1); g <= f; g += 3) { var cg = cum[g];
          for (var y2 = 0; y2 < GH; y2++) { var ro = 0, re = 0; for (var x2 = 0; x2 < GW; x2++) { var ci = y2 * GW + x2;
            if (Math.ceil(k[ci] / 2) >= N) { if ((cg[ci] - a[ci]) & 1) ro++; else re++; }
            po[(y2 + 1) * (GW + 1) + x2 + 1] = po[y2 * (GW + 1) + x2 + 1] + ro; pe[(y2 + 1) * (GW + 1) + x2 + 1] = pe[y2 * (GW + 1) + x2 + 1] + re; } }
          for (var h = 0; h < peakO.length; h++) { var so = sum(po, hits[h * 2], hits[h * 2 + 1]), se = sum(pe, hits[h * 2], hits[h * 2 + 1]); if (so > peakO[h]) peakO[h] = so; if (se > peakE[h]) peakE[h] = se; } }
        for (var h2 = 0; h2 < peakO.length; h2++) if (Math.min(peakO[h2], peakE[h2]) >= QUARTER) { ok = true; break; }
        if (ok) together = N; else notTogether = true;
      } }
    return { raw: raw, together: together };
  };
  // WHOLE AREA count: the average luminance of every 340x256 rectangle (stepped 16 pixels) is followed over time; a
  // change is a swing of 0.025 or more (a quarter of the rectangle moving by 0.10, or all of it by 0.025: stricter
  // than the rule); opposing swings pair up into flashes. A shape that MOVES through the rectangle does not swing its
  // average; a fire that pulses with the voice does. The rule's "darker state under 0.80" is NOT applied here: it
  // belongs to the points that flash, and applied to an average it made the count blind over a white screen (two
  // halves dimming in turn passed). So this count is stricter than the rule: bright-only flicker counts too.
  function Area() { this.STEP = 4; this.nx = Math.floor((GW - RW) / this.STEP) + 1; this.ny = Math.floor((GH - RH) / this.STEP) + 1; var n = this.nx * this.ny;
    this.ext = new Float32Array(n); this.dir = new Int8Array(n); this.times = []; for (var r = 0; r < n; r++) this.times.push([]); this.first = true; this.f = 0; this.ps = new Float64Array((GW + 1) * (GH + 1)); }
  Area.prototype.push = function (val) {
    var ps = this.ps, st = this.STEP, inv = 1 / (RW * RH), ri = 0;
    for (var y = 0; y < GH; y++) { var row = 0; for (var x = 0; x < GW; x++) { row += val[y * GW + x]; ps[(y + 1) * (GW + 1) + x + 1] = ps[y * (GW + 1) + x + 1] + row; } }
    for (var yy = 0; yy < this.ny; yy++) for (var xx = 0; xx < this.nx; xx++, ri++) { var y0 = yy * st, x0 = xx * st;
      var v = (ps[(y0 + RH) * (GW + 1) + x0 + RW] - ps[y0 * (GW + 1) + x0 + RW] - ps[(y0 + RH) * (GW + 1) + x0] + ps[y0 * (GW + 1) + x0]) * inv;
      if (this.first) { this.ext[ri] = v; continue; }
      var e = this.ext[ri], d = this.dir[ri];
      if (d === 1 && v > e) this.ext[ri] = v; else if (d === -1 && v < e) this.ext[ri] = v;
      else if (v - e >= 0.025 && d <= 0) { this.times[ri].push(this.f); this.dir[ri] = 1; this.ext[ri] = v; }
      else if (e - v >= 0.025 && d >= 0) { this.times[ri].push(this.f); this.dir[ri] = -1; this.ext[ri] = v; } }
    this.first = false; this.f++;
  };
  Area.prototype.worst = function () { var worst = 0;
    for (var q = 0; q < this.times.length; q++) { var t = this.times[q], lo = 0; for (var hi = 0; hi < t.length; hi++) { while (t[hi] - t[lo] >= FPS) lo++; if (hi - lo + 1 > worst) worst = hi - lo + 1; } }
    return [Math.floor(worst / 2), Math.ceil(worst / 2)]; };
  function measure() {}
