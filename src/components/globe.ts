// The card's globe, drawn per pixel (same maths as scripts/paddy-3d/globe.py): the Earth from NASA's Blue Marble
// and Black Marble imagery (public domain), lit by a low sun from the right, city lights on the night side.
/* eslint-disable */
// @ts-nocheck
export function startGlobe(canvas, dayUrl, auxUrl, opts) {
  opts = opts || {};
  var LON0 = (opts.lon == null ? 70 : opts.lon) * Math.PI / 180, SPEED = opts.speed == null ? 0.16 : opts.speed; // rad/s
  var PAD = 0.16, TILT = 23.4 * Math.PI / 180, LAT0 = 14 * Math.PI / 180;
  var sx = 0.70, sy = 0.32, sz = 0.38, sl = Math.hypot(sx, sy, sz); sx /= sl; sy /= sl; sz /= sl;
  var hx = sx, hy = sy, hz = sz + 1, hl = Math.hypot(hx, hy, hz); hx /= hl; hy /= hl; hz /= hl;
  var still = opts.still || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var stopped = false, raf = 0, visible = true, io = null;
  var LIN = new Float32Array(256); for (var i = 0; i < 256; i++) { var c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  var SR = new Uint8ClampedArray(4096); for (i = 0; i < 4096; i++) { c = i / 4095; SR[i] = 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055); }
  function load(url) { return new Promise(function (ok, no) { var im = new Image(); im.crossOrigin = "anonymous"; im.onload = function () { ok(im); }; im.onerror = no; im.src = url; }); }
  function pixels(im) { var c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; var x = c.getContext("2d"); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; }
  Promise.all([load(dayUrl), load(auxUrl)]).then(function (ims) {
    if (stopped) return;
    var TW = ims[0].naturalWidth, TH = ims[0].naturalHeight, DAY = pixels(ims[0]), AUX = pixels(ims[1]);
    var dpr = Math.min(window.devicePixelRatio || 1, 2), N = Math.round(canvas.clientWidth * dpr);
    if (!N) return;
    canvas.width = N; canvas.height = N;
    var ctx = canvas.getContext("2d"), img = ctx.createImageData(N, N), out = img.data;
    var D = N / (1 + 2 * PAD), r = D / 2, cc = N / 2;
    var ca = Math.cos(LAT0), sa = Math.sin(LAT0), cb = Math.cos(TILT), sb = Math.sin(TILT);
    var idx = [], lonB = [], row = [], kL = [], kN = [], kS = [], fR = [], fG = [], fB = [], dR = [], dG = [], dB = [], ed = [];
    for (var py = 0; py < N; py++) for (var px = 0; px < N; px++) {
      var x = (px + 0.5 - cc) / r, y = -(py + 0.5 - cc) / r, d2 = x * x + y * y, dd = Math.sqrt(d2), o = (py * N + px) * 4;
      if (d2 > 1) {                                            // halo, drawn once
        var halo = Math.pow(Math.max(0, 1 - (dd - 1) / (PAD * 1.6)), 2.4), side = Math.min(1, Math.max(0, 0.25 + 0.75 * (x * sx + y * sy) / dd));
        var edge0 = Math.min(1, Math.max(0, (1 - dd) * r + 0.5)), a = Math.max(edge0, halo * side * 0.6);
        out[o] = 158; out[o + 1] = 194; out[o + 2] = 255; out[o + 3] = 255 * a;
        if (edge0 <= 0) continue;
      }
      var z = Math.sqrt(Math.max(0, 1 - d2));
      var X1 = x * cb + y * sb, Y1 = -x * sb + y * cb, Y2 = Y1 * ca + z * sa, Z2 = -Y1 * sa + z * ca;
      var lat = Math.asin(Math.max(-1, Math.min(1, Y2))), lon = Math.atan2(X1, Z2);
      var ndl = x * sx + y * sy + z * sz, lit = Math.pow(Math.min(1, Math.max(0, (ndl + 0.06) / 1.06)), 0.9);
      var dusk = Math.exp(-Math.pow((ndl - 0.01) / 0.06, 2)) * 0.05, ndh = Math.max(0, x * hx + y * hy + z * hz);
      var fres = Math.pow(1 - z, 2.6) * Math.min(1, Math.max(0, ndl * 1.2 + 0.35)) * 0.9;
      idx.push(o); lonB.push(lon); row.push(Math.min(TH - 1, Math.max(0, Math.floor((0.5 - lat / Math.PI) * (TH - 1)))) * TW);
      kL.push(lit * 1.25); kN.push((1 - Math.min(1, Math.max(0, (ndl + 0.08) / 0.22))) * 1.1);
      kS.push(ndl > 0 ? Math.pow(ndh, 140) * 0.35 + Math.pow(ndh, 14) * 0.025 : 0);
      fR.push(0.35 * fres + 0.45 * dusk); fG.push(0.55 * fres + 0.16 * dusk); fB.push(0.95 * fres + 0.03 * dusk);
      ed.push(Math.min(1, Math.max(0, (1 - dd) * r + 0.5)));
    }
    var M = idx.length, TAU = Math.PI * 2;
    function draw(rot) {
      for (var k = 0; k < M; k++) {
        var u = ((lonB[k] + LON0 + rot) / TAU + 0.5) % 1; if (u < 0) u += 1;
        var t = (row[k] + Math.floor(u * (TW - 1))) * 4, L = kL[k], n = AUX[t] / 255 * kN[k], s = AUX[t + 1] / 255 * kS[k];
        var R = LIN[DAY[t]] * L + n + s + fR[k], G = LIN[DAY[t + 1]] * L + n * 0.55 + s * 0.93 + fG[k], B = LIN[DAY[t + 2]] * L + n * 0.2 + s * 0.82 + fB[k];
        var o = idx[k], e = ed[k];
        R = SR[Math.min(4095, R * 4095 | 0)]; G = SR[Math.min(4095, G * 4095 | 0)]; B = SR[Math.min(4095, B * 4095 | 0)];
        out[o] = R * e + 158 * (1 - e); out[o + 1] = G * e + 194 * (1 - e); out[o + 2] = B * e + 255 * (1 - e); out[o + 3] = 255 * Math.max(e, out[o + 3] / 255);
      }
      ctx.putImageData(img, 0, 0);
    }
    var t0 = performance.now(), last = 0;
    function frame(now) {
      if (stopped) return;
      raf = requestAnimationFrame(frame);
      if (!visible || now - last < 40) return;               // ~25 fps is plenty for a slow turn
      last = now; draw(-(now - t0) / 1000 * SPEED);   // west to east, as seen from space with north up
    }
    draw(0); canvas.style.opacity = 1;
    if (!still) {
      if (window.IntersectionObserver) { io = new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }); io.observe(canvas); }
      raf = requestAnimationFrame(frame);
    }
  }).catch(function () { /* the still picture underneath stays */ });
  return function stop() { stopped = true; cancelAnimationFrame(raf); if (io) io.disconnect(); };
}

