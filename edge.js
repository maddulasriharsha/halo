// Edge light: a thin line of light around the whole screen (Settings → Beat Glow → Edge light).
//   steady - the line, breathing softly
//   pulse  - the line, pushing brighter and thicker on strong beats (a slow breath when there's no beat to hear)
//   run    - the line, with a bright comet of light running around it (faster when the music is loud)
// ("beat", the older glow that floods in from the edges with the music, is drawn by the page itself.)
// Used by the full-screen views, the Mac lock screen and the preview in Settings.
function HaloEdge(canvas, read) {
  const x = canvas.getContext('2d');
  let along = Math.random(), last = performance.now(), breath = 0, kick = 0;
  const DPR = () => 1; // a soft glow: drawn at 1x, which is a quarter of the work on a high-DPI screen and looks the same
  let blank = false;

  // a point on the rectangle's outline, d = 0..1 going clockwise from the top-left corner
  function at(d, w, h, m) {
    const W = w - 2 * m, Hh = h - 2 * m, P = 2 * (W + Hh);
    let s = ((d % 1) + 1) % 1 * P;
    if (s < W) return [m + s, m]; s -= W;
    if (s < Hh) return [m + W, m + s]; s -= Hh;
    if (s < W) return [m + W - s, m + Hh]; s -= W;
    return [m, m + Hh - s];
  }
  function outline(w, h, m, r) {
    x.beginPath(); x.roundRect(m, m, w - 2 * m, h - 2 * m, r);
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

    x.save();
    x.strokeStyle = col; x.globalAlpha = Math.max(0, Math.min(1, alpha)); x.lineWidth = width * dpr;
    x.shadowColor = col; x.shadowBlur = blur * dpr;
    outline(cw, ch, m, r); x.stroke();
    x.restore();

    if (o.mode === 'run') {
      along += dt * ((o.playing ? .085 : .03) + level * .12 + kick * .05);
      const tail = .16, steps = 28;
      x.save(); x.lineCap = 'round'; x.shadowColor = col;
      for (let i = 0; i < steps; i++) { // the tail fades out behind the head
        const a0 = along - tail * (i / steps), a1 = along - tail * ((i + 1) / steps), f = 1 - i / steps;
        const [x0, y0] = at(a0, cw, ch, m), [x1, y1] = at(a1, cw, ch, m);
        x.globalAlpha = f * f * .95; x.strokeStyle = i < 4 ? '#fff' : col; x.lineWidth = (1.5 + f * 2.5) * dpr; x.shadowBlur = (6 + f * 18) * dpr;
        x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
      }
      // the head: a small star
      const [hx, hy] = at(along, cw, ch, m), g = x.createRadialGradient(hx, hy, 0, hx, hy, 26 * dpr);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.18, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.globalAlpha = 1; x.shadowBlur = 0; x.fillStyle = g; x.beginPath(); x.arc(hx, hy, 26 * dpr, 0, Math.PI * 2); x.fill();
      x.globalAlpha = .7; x.strokeStyle = '#fff'; x.lineWidth = 1 * dpr;
      const s = (14 + kick * 10) * dpr;
      x.beginPath(); x.moveTo(hx - s, hy); x.lineTo(hx + s, hy); x.moveTo(hx, hy - s); x.lineTo(hx, hy + s); x.stroke();
      x.restore();
    }
  };
}
if (typeof module !== 'undefined') module.exports = { HaloEdge };
