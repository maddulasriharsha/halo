// Edge light: a thin line of light around the whole screen (Settings → Beat Glow → Edge light).
//   steady - the line, breathing softly
//   pulse  - the line, pushing brighter and thicker on strong beats (a slow breath when there's no beat to hear)
//   run    - a thick bar of light hugging the edge, wrapping a corner; it lunges round on strong beats and new lyric lines
// ("beat", the older glow that floods in from the edges with the music, is drawn by the page itself.)
// Used by the full-screen views, the Mac lock screen and the preview in Settings.
function HaloEdge(canvas, read) {
  const x = canvas.getContext('2d');
  let along = Math.random(), last = performance.now(), breath = 0, kick = 0;
  const DPR = () => 1; // a soft glow: drawn at 1x, which is a quarter of the work on a high-DPI screen and looks the same
  let blank = false, glow = null, gx = null, target = along, wasBeat = false, lastLine = null;

  // a point on the rectangle's outline, d = 0..1 going clockwise from the top-left corner
  function at(d, w, h, m, top = 0) {
    const W = w - 2 * m, Hh = h - 2 * m - top, P = 2 * (W + Hh), t = m + top;
    let s = ((d % 1) + 1) % 1 * P;
    if (s < W) return [m + s, t]; s -= W;
    if (s < Hh) return [m + W, t + s]; s -= Hh;
    if (s < W) return [m + W - s, t + Hh]; s -= W;
    return [m, t + Hh - s];
  }
  // the screen's edge; top = where the top edge runs (below a covered menu bar), n = a MacBook notch to go round
  function outline(w, h, m, r, top, n) {
    const t = m + top;
    x.beginPath();
    if (!n || top) { x.roundRect(m, t, w - 2 * m, h - m - t, r); return; }
    const k = Math.min(8, n.h / 2), L = (w - n.w) / 2 - m, R = (w + n.w) / 2 + m, B = n.h + m;
    x.moveTo(m + r, t);
    x.lineTo(L - k, t); x.arcTo(L, t, L, t + k, k);            // down the notch's left side,
    x.lineTo(L, B - k); x.arcTo(L, B, L + k, B, k);            // along its bottom,
    x.lineTo(R - k, B); x.arcTo(R, B, R, B - k, k);            // and up its right side
    x.lineTo(R, t + k); x.arcTo(R, t, R + k, t, k);
    x.lineTo(w - m - r, t); x.arcTo(w - m, t, w - m, t + r, r);
    x.lineTo(w - m, h - m - r); x.arcTo(w - m, h - m, w - m - r, h - m, r);
    x.lineTo(m + r, h - m); x.arcTo(m, h - m, m, h - m - r, r);
    x.lineTo(m, t + r); x.arcTo(m, t, m + r, t, r);
    x.closePath();
  }

  return function draw() {
    const o = read();
    const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
    const dpr = DPR(), cw = Math.round(canvas.clientWidth * dpr), ch = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    if (!o || !o.mode || o.mode === 'off' || o.mode === 'beat' || o.hidden) { if (!blank) { x.clearRect(0, 0, cw, ch); blank = true; } return; }
    blank = false; x.clearRect(0, 0, cw, ch);

    const col = o.color || '#fff', m = 1.5 * dpr, r = (o.radius || 12) * dpr;
    breath += dt;
    const heard = o.beatOn && o.playing;
    const beat = heard ? o.beat || 0 : 0, level = heard ? o.level || 0 : 0;
    kick = Math.max(beat, kick - dt * 2.2); // a strong beat lights it up, then it settles back

    let alpha = .55, width = 2, blur = 16;
    if (o.mode === 'steady') { alpha = .5 + Math.sin(breath * 1.3) * .12; }
    if (o.mode === 'pulse') {
      const k = heard ? kick : Math.pow((Math.sin(breath * 2.2) + 1) / 2, 3) * .7; // no beat to hear: a slow breath
      alpha = .3 + k * .7; width = 2 + k * 4; blur = 12 + k * 34;
    }
    if (o.mode === 'run') { alpha = .4 + level * .25; }
    if (!o.playing && o.mode !== 'steady') alpha *= .6;

    // the running light (like the reference): a thick, bright bar of light hugging the screen's edge, about a third
    // of the way round, so it wraps a corner in a sharp L. It rests almost still, then lunges forward clockwise on
    // every strong beat and further when a new lyric line starts.
    if (o.mode === 'run') {
      if (heard && beat > .8 && !wasBeat) target += .07 + level * .06;
      wasBeat = heard && beat > .8;
      if (o.line !== undefined && o.line !== lastLine) { if (lastLine !== null && o.playing && o.line >= 0) target += .2; lastLine = o.line; }
      target += (o.playing ? .012 : .003) * dt;          // a slow creep between beats
      if (target - along > .6) along = target - .6;       // never more than a lap behind
      const prev = along;
      along += (target - along) * (1 - Math.exp(-dt * 7)); // the lunge: fast at first, then it settles
      const speed = (along - prev) / Math.max(dt, .001);
      const len = .34 + Math.min(.1, speed * .05);       // stretches a little while it's moving
      const top = (o.top || 0) * dpr, mm = 6 * dpr, head = along, tail = along - len, dim = o.playing ? 1 : .55;
      // points along the bar, with the screen's corners put in exactly so it bends sharp round them
      const W = cw - 2 * mm, Hh = ch - 2 * mm - top, P = 2 * (W + Hh), cs = [0, W / P, (W + Hh) / P, (2 * W + Hh) / P];
      const ds = []; for (let i = 0; i <= 64; i++) ds.push(tail + len * i / 64);
      for (let k = Math.floor(tail); k <= Math.ceil(head); k++) for (const c of cs) if (k + c > tail && k + c < head) ds.push(k + c);
      ds.sort((u, v) => u - v);
      const pts = ds.map(d => { const q = at(d, cw, ch, mm, top), u = (d - tail) / len; return [q[0], q[1], Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.04)), .55)]; });
      // thickest in the middle, thinning to a point at both ends
      const bar = (c, wd, al, sc, colr) => { // in tiers: each a continuous stroke, thicker towards the middle
        c.lineCap = 'round'; c.lineJoin = 'miter'; c.strokeStyle = colr || col;
        for (let t = 0; t < 8; t++) {
          const thr = .06 + t / 8 * .9; let on = false; c.beginPath();
          for (const q of pts) if (q[2] >= thr) { if (!on) { c.moveTo(q[0] * sc, q[1] * sc); on = true; } else c.lineTo(q[0] * sc, q[1] * sc); }
          if (!on) break;
          c.globalAlpha = al; c.lineWidth = Math.max(.6, wd * (thr + .06)) * sc; c.stroke();
        }
      };
      // the bloom: drawn small and blurred (cheap), then stretched over the screen
      const gs = .25, gw = Math.max(1, Math.round(cw * gs)), gh = Math.max(1, Math.round(ch * gs));
      if (!glow) { glow = document.createElement('canvas'); gx = glow.getContext('2d'); }
      if (glow.width !== gw || glow.height !== gh) { glow.width = gw; glow.height = gh; }
      gx.clearRect(0, 0, gw, gh); gx.filter = 'blur(2.5px)'; bar(gx, 18, .35, gs); gx.filter = 'none';
      x.save();
      x.globalAlpha = .75 * dim; x.drawImage(glow, 0, 0, cw, ch);
      bar(x, 11 * dpr, dim, 1);                      // the bar itself, in its colour
      bar(x, 3 * dpr, dim, 1, '#fff');                     // a white-hot core
      x.restore();
      return;
    }

    x.save();
    x.strokeStyle = col; x.globalAlpha = Math.max(0, Math.min(1, alpha)); x.lineWidth = width * dpr;
    x.shadowColor = col; x.shadowBlur = blur * dpr;
    outline(cw, ch, m, r, (o.top || 0) * dpr, o.notch && { w: o.notch.w * dpr, h: o.notch.h * dpr }); x.stroke();
    x.restore();
  };
}
if (typeof module !== 'undefined') module.exports = { HaloEdge };
