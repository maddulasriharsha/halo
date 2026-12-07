// More full-screen views (1.2). Each view is a <section class="view" id="v-…"> that this file adds to the page,
// plus a draw() that stage.html calls every frame while the view is showing.
//   Lyrics:  Comet  - the line parts around a bright star as it's sung and slides along; the star swoops between lines
//            Poster - the line as big stacked words, each one landing as it's sung; one word gets a coloured box
//            Metro  - each line is a train line, its words the stations; the train runs through them in time
//            Stack  - one huge word, the word before above it and the next word in a coloured box below
//            Cloud  - the word now, big; it rises in from below, and the words before it shrink and float up
//   Desktop: Vinyl  - a big record at the edge of the screen; turn it to rewind or skip ahead
//            Fade   - the album cover on one side, fading into its own colours
// Everything that moves each frame is drawn on a canvas or moved with transform/opacity only, so no view makes the
// page lay itself out again every frame (that is what made the first versions stutter and fall behind the song).
const HV = (() => {
  const q = (s, r = document) => r.querySelector(s);
  const escH = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const scale = () => (H.s.settings && H.s.settings.textScale) || 1;
  const SERIF = '"New York", "Iowan Old Style", Georgia, "Times New Roman", serif';
  const SANS = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- the views' own styles ----------
  const css = `
  body[data-mode="comet"] #v-comet, body[data-mode="poster"] #v-poster, body[data-mode="metro"] #v-metro,
  body[data-mode="stack"] #v-stack, body[data-mode="cloud"] #v-cloud, body[data-mode="vinyl"] #v-vinyl, body[data-mode="fade"] #v-fade { display: block; }
  .hv-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }

  /* Comet */
  #v-comet { background: radial-gradient(ellipse at 50% 45%, color-mix(in srgb, var(--accent) 6%, #050507), #000 72%); }
  body.seethru #v-comet { background: rgba(0,0,0,.72); }

  /* Poster */
  #po-box { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; }
  .po-row { white-space: nowrap; font-family: ${SANS}; font-weight: 900; text-transform: uppercase; letter-spacing: -.02em; line-height: .92;
    display: flex; align-items: center; gap: .16em; }
  .po-w { position: relative; display: inline-block; padding: 0 .05em; border-radius: .05em; color: #fff; text-shadow: 0 .03em .18em rgba(0,0,0,.3); }
  .po-w.sm { font-family: ${SERIF}; font-style: italic; font-weight: 600; text-transform: none; font-size: .36em; letter-spacing: 0; }
  .po-w.wait { visibility: hidden; }
  .po-w.hl { background: var(--accent); color: var(--on-accent); text-shadow: none; }
  #po-shade { position: absolute; inset: 0; background: rgba(0,0,0,.3); }

  /* Metro: drawn on a canvas */
  #v-metro { background: radial-gradient(ellipse at 50% 50%, color-mix(in srgb, var(--a) 20%, #0b0b12), #050508 75%); }

  /* Stack */
  #st-box { position: absolute; inset: 0 0 8% 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .5vh; text-shadow: 0 2px 18px rgba(0,0,0,.35); }
  #st-box .sw { font-weight: 900; line-height: .95; letter-spacing: -.02em; white-space: nowrap; }
  #st-prev { font-size: var(--small); opacity: .78; }
  #st-cur { font-size: var(--big); color: color-mix(in srgb, var(--accent) 22%, #fff); }
  #st-next { font-size: var(--small); background: var(--accent); color: var(--on-accent); padding: .06em .32em .12em; border-radius: .12em; text-shadow: none; margin-top: .3vh; }
  #st-next:empty { display: none; }
  .hv-pop { animation: hvpop .34s cubic-bezier(.2,1.5,.4,1); }
  @keyframes hvpop { from { transform: scale(.82); opacity: .2; } }
  .hv-rise { animation: hvrise .34s ease-out; }
  @keyframes hvrise { from { transform: translateY(70%); opacity: 0; } }
  .hv-drop { animation: hvdrop .34s ease-out; }
  @keyframes hvdrop { from { transform: translateY(-40%) scale(.9); opacity: 0; } }

  /* Cloud */
  #cl-box { position: absolute; inset: 0; overflow: hidden; }
  .clw { position: absolute; left: 50%; top: 54%; font-family: ${SANS}; font-weight: 900; white-space: nowrap; letter-spacing: -.025em; line-height: 1;
    color: #fff; text-shadow: 0 0 .18em color-mix(in srgb, var(--accent) 55%, transparent), 0 .04em .12em rgba(0,0,0,.35);
    transform-origin: 50% 50%; will-change: transform, opacity;
    transition: transform .55s cubic-bezier(.2,.85,.25,1), opacity .55s ease; }
  #v-cloud > .tint { background: rgba(0,0,0,.42); }

  /* Vinyl */
  #v-vinyl { background: radial-gradient(ellipse at 75% 40%, #1a1a1e, #050506 70%); }
  #vy-disc { position: absolute; width: 112vh; height: 112vh; left: calc(13% - 56vh); top: -6vh; border-radius: 50%; cursor: grab; touch-action: none;
    box-shadow: 0 0 0 1px rgba(255,255,255,.06), 0 30px 80px rgba(0,0,0,.7); }
  #vy-spin { position: absolute; inset: 0; border-radius: 50%; will-change: transform;
    background: radial-gradient(circle, transparent 17.5%, #111 17.6%, #111 18.4%, transparent 18.5%),
      repeating-radial-gradient(circle, #0c0c0d 0, #0c0c0d 2px, #151517 3px, #0c0c0d 4px), #0d0d0e; }
  #vy-label { position: absolute; left: 32%; top: 32%; width: 36%; height: 36%; border-radius: 50%; background: #333 center/cover; box-shadow: 0 0 0 3px rgba(0,0,0,.5); }
  #vy-label::after { content: ''; position: absolute; left: 47.5%; top: 47.5%; width: 5%; height: 5%; border-radius: 50%; background: #000; }
  #vy-sheen { position: absolute; inset: 0; border-radius: 50%; pointer-events: none;
    background: conic-gradient(from 20deg, transparent 0 8%, rgba(255,255,255,.09) 13%, transparent 20% 50%, rgba(255,255,255,.07) 61%, transparent 68%); mix-blend-mode: screen; }
  #vy-info { position: absolute; left: 55%; top: 50%; transform: translateY(-50%); max-width: 38%; }
  #vy-info .tt { font-size: calc(30px * var(--ts, 1)); font-weight: 700; }
  #vy-info .ar { font-size: calc(17px * var(--ts, 1)); opacity: .62; margin-top: 4px; }
  #vy-line { font-size: calc(24px * var(--ts, 1)); font-weight: 700; margin-top: 26px; line-height: 1.3; }
  #vy-time { font-size: 13px; opacity: .45; margin-top: 16px; font-variant-numeric: tabular-nums; }
  .hv-hint { position: absolute; left: 0; right: 0; bottom: 30px; text-align: center; font-size: 13px; opacity: 0; transition: opacity .8s; pointer-events: none; }
  .hv-hint.show { opacity: .5; }
  body.scrubbing, body.scrubbing * { cursor: grabbing !important; }
  #hv-scrub { position: fixed; z-index: 55; padding: 7px 13px; border-radius: 10px; background: rgba(0,0,0,.62); font: 600 15px system-ui; font-variant-numeric: tabular-nums;
    pointer-events: none; opacity: 0; transform: translate(-50%, -150%); transition: opacity .12s; white-space: nowrap; }
  #hv-scrub.show { opacity: 1; }

  /* Fade */
  #fd-bg { position: absolute; inset: -80px; background: #222 center/cover; filter: blur(90px) saturate(1.35) brightness(.8); transform: scale(1.2); }
  #fd-img { position: absolute; left: 0; top: 0; bottom: 0; width: min(100vh, 58%); background: #222 center/cover;
    -webkit-mask-image: linear-gradient(90deg, #000 52%, transparent 100%); mask-image: linear-gradient(90deg, #000 52%, transparent 100%); }
  #fd-info { position: absolute; left: 56%; top: 50%; transform: translateY(-50%); max-width: 36%; text-shadow: 0 1px 12px rgba(0,0,0,.25); }
  #fd-info .tt { font-size: calc(22px * var(--ts, 1)); font-weight: 700; }
  #fd-info .ar { font-size: calc(15px * var(--ts, 1)); opacity: .75; margin-top: 2px; }
  #fd-line { font-size: calc(30px * var(--ts, 1)); font-weight: 700; margin-top: 22px; line-height: 1.25; }
  `;

  const html = `
  <section class="view" id="v-comet"><canvas class="hv-canvas" id="cm-fx"></canvas>
    <div class="corner"><div class="cv cover"></div><div><div class="tt ttl"></div><div class="ar art"></div></div></div></section>
  <section class="view" id="v-poster"><div class="backdrop bgcover"></div><div class="tint"></div><div id="po-shade"></div><div id="po-box"></div>
    <div class="corner"><div class="cv cover"></div><div><div class="tt ttl"></div><div class="ar art"></div></div></div></section>
  <section class="view" id="v-metro"><canvas class="hv-canvas" id="mt-fx"></canvas>
    <div class="corner"><div class="cv cover"></div><div><div class="tt ttl"></div><div class="ar art"></div></div></div></section>
  <section class="view" id="v-stack"><div class="backdrop bgcover"></div><div class="tint"></div>
    <div id="st-box"><div class="sw" id="st-prev"></div><div class="sw" id="st-cur"></div><div class="sw" id="st-next"></div></div>
    <div class="corner"><div class="cv cover"></div><div><div class="tt ttl"></div><div class="ar art"></div></div></div></section>
  <section class="view" id="v-cloud"><div class="backdrop bgcover"></div><div class="tint"></div><canvas class="hv-canvas" id="cl-fx"></canvas><div id="cl-box"></div>
    <div class="corner"><div class="cv cover"></div><div><div class="tt ttl"></div><div class="ar art"></div></div></div></section>
  <section class="view" id="v-vinyl"><div id="vy-disc"><div id="vy-spin"><div id="vy-label" class="cover"></div></div><div id="vy-sheen"></div></div>
    <div id="vy-info"><div class="tt ttl"></div><div class="ar art"></div><div id="vy-line"></div><div id="vy-time"></div></div>
    <div class="hv-hint" id="vy-hint">Turn the record: backwards to rewind, forwards to skip ahead</div></section>
  <section class="view" id="v-fade"><div id="fd-bg" class="bgcover"></div><div id="fd-img" class="bgcover"></div>
    <div id="fd-info"><div class="tt ttl"></div><div class="ar art"></div><div id="fd-line"></div></div></section>
  <div id="hv-scrub"></div>`;

  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  document.body.insertAdjacentHTML('beforeend', html);

  // ---------- shared: every sung word in the song, in order ----------
  let words = [], wordsSig = '';
  function wordList() {
    const L = H.lines(), sig = (H.s.track && H.s.track.key) + '|' + (H.s.lyrics && H.s.lyrics.status) + '|' + L.length + '|' + (L[0] && L[0].text);
    if (sig === wordsSig) return words;
    wordsSig = sig; words = [];
    L.forEach((l, li) => { if (!l.gap) l.words.forEach((w, wi) => { if (w.w && w.w.trim()) words.push({ w: w.w.trim(), t: w.t, end: w.end, li, wi }); }); });
    return words;
  }
  function wordAt(p) {
    const W = wordList(); let lo = 0, hi = W.length - 1, i = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (W[m].t <= p) { i = m; lo = m + 1; } else hi = m - 1; }
    if (i < 0) return -1;
    const next = W[i + 1];
    if (p > W[i].end + 4000 && (!next || next.t - p > 1500)) return -2; // a break in the singing
    return i;
  }
  const emptyText = () => (H.s.track ? H.lyricMessage() || '♪' : '');
  const viewSize = (el) => [el.clientWidth || innerWidth, el.clientHeight || innerHeight];
  // the canvas matches the view; drawn at up to 1.5x (sharp enough for glows and lines, far less work than 2x)
  let fitDpr = 1;
  function fitCanvas(cv) {
    const d = Math.min(1.5, devicePixelRatio || 1), [w, h] = viewSize(cv.parentElement);
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    fitDpr = d;
    const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return [x, w, h];
  }
  const lineAnimOn = () => ((H.s.settings && H.s.settings.lineAnim) || 'bounce') !== 'off';
  const enter = (el, sel = '.w') => { const s = (H.s.settings && H.s.settings.lineAnim) || 'bounce'; if (s !== 'off' && window.HaloLineAnim) HaloLineAnim.play(el, s, sel); };
  function anim(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  const lineWords = (line) => line && !line.gap ? line.words.map((w, i) => `<span class="w" data-i="${i}">${escH(w.w)}</span>`).join(' ') : '';
  const fill = (box, line, p) => { if (line && line.words) for (const el of box.querySelectorAll('.w')) el.style.setProperty('--p', (H.wordProgress(line.words[+el.dataset.i], p) * 100).toFixed(1) + '%'); };
  // a critically damped follow in small fixed steps: smooth at any frame rate, never overshoots, never jitters
  function follow(o, k, tx, ty, dt, stiff) {
    const damp = 2 * Math.sqrt(stiff), n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
    for (let i = 0; i < n; i++) {
      o[k + 'vx'] = (o[k + 'vx'] || 0) + ((tx - o[k + 'x']) * stiff - (o[k + 'vx'] || 0) * damp) * h;
      o[k + 'vy'] = (o[k + 'vy'] || 0) + ((ty - o[k + 'y']) * stiff - (o[k + 'vy'] || 0) * damp) * h;
      o[k + 'x'] += o[k + 'vx'] * h; o[k + 'y'] += o[k + 'vy'] * h;
    }
  }
  // a soft round glow, drawn once and stamped every frame (much cheaper than canvas shadows)
  function glowSprite(rgb) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(.08, `rgba(${rgb},.85)`); g.addColorStop(.22, `rgba(${rgb},.32)`);
    g.addColorStop(.5, `rgba(${rgb},.08)`); g.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 256, 256); return c;
  }
  const STAR = glowSprite('255,246,226'), WHITE = glowSprite('255,255,255');

  // =================== Comet ===================
  // Like the reference: a short line of lyrics with a bright star sitting in a gap right after the word being sung.
  // The words part to let the star through, word by word, and the whole line slides along as it's sung. When a new
  // line starts, the old one drifts away and fades, the new one moves in, and the star swoops round through the
  // screen to its new place, a long three-strand tail of light streaming behind it.
  const cm = { li: -9, wi: -9, words: [], old: [], rows: 1, size: 32, offx: 0, offy: 0, sx: null, sy: null, flight: null, trail: [], dust: [], dir: 1, msg: '', born: 0 };
  const cmMeas = document.createElement('canvas').getContext('2d');
  const CF = (k, on) => `${on ? 'italic 700' : '400'} ${k.toFixed(1)}px ${SERIF}`;
  function cometLay(line, W, Hh) {
    let size = 33 * scale();
    const ws = line.words.map((w, i) => ({ i, text: w.w }));
    const measure = () => { cmMeas.font = CF(size, false); const sp = cmMeas.measureText(' ').width; ws.forEach(w => { w.w = cmMeas.measureText(w.text).width; }); return sp; };
    let sp = measure(), GAP = size * 1.7;
    const total = () => ws.reduce((s, w) => s + w.w, 0) + sp * (ws.length - 1) + GAP;
    const maxW = W * .8;
    if (total() > maxW) { size = Math.max(22 * scale(), size * maxW / total()); sp = measure(); GAP = size * 1.7; }
    // still too long: two rows
    let rows = [ws];
    if (total() > maxW && ws.length > 1) {
      const half = (total() - GAP) / 2; let acc = 0, k = 0;
      while (k < ws.length - 1 && acc + ws[k].w / 2 < half) { acc += ws[k].w + sp; k++; }
      rows = [ws.slice(0, Math.max(1, k)), ws.slice(Math.max(1, k))];
    }
    rows.forEach((r, ri) => {
      const tot = r.reduce((s, w) => s + w.w, 0) + sp * (r.length - 1);
      let x0 = -tot / 2;
      r.forEach(w => { w.bx = x0; w.row = ri; w.ry = (ri - (rows.length - 1) / 2) * size * 1.9; x0 += w.w + sp; });
    });
    return { ws, size, gap: GAP, rows: rows.length };
  }
  function cometNewLine(line, W, Hh, now) {
    // the old line drifts away the other way and fades
    for (const w of cm.words) cm.old.push({ ...w, t0: now, vx: (w.x - W / 2) * .25, vy: -cm.dir * (70 + Math.random() * 40) });
    cm.dir = -cm.dir;
    if (line && !line.gap && line.words.length) {
      const L = cometLay(line, W, Hh); cm.size = L.size; cm.gapW = L.gap; cm.rows = L.rows;
      cm.words = L.ws.map((w, k) => ({ ...w, x: W / 2 + w.bx, y: Hh * .48 + w.ry + cm.dir * 70, vx: 0, vy: 0, born: now + k * 45 }));
      cm.msg = '';
    } else { cm.words = []; cm.msg = line && line.gap ? '' : emptyText(); }
    cm.born = now;
    // the star swoops out towards an edge of the screen and back in to the new line
    if (cm.sx !== null && cm.words.length) {
      const side = Math.floor(Math.random() * 4);
      const ex = [Math.random() * W, W * 1.15, Math.random() * W, -W * .15][side], ey = [-Hh * .2, Math.random() * Hh, Hh * 1.2, Math.random() * Hh][side];
      cm.flight = { x0: cm.sx, y0: cm.sy, cx: ex, cy: ey, t0: now, dur: 850 };
    }
  }
  function cometDraw(p, idx, line, changed, now, dt) {
    const [x, W, Hh] = fitCanvas(q('#cm-fx'));
    dt = Math.min(dt, .1);
    if (changed || cm.li !== idx) { cm.li = idx; cm.wi = -9; cometNewLine(line, W, Hh, now); }
    if (cm.layW !== W) { cm.layW = W; if (line && !line.gap && cm.words.length) { const L = cometLay(line, W, Hh); cm.size = L.size; cm.gapW = L.gap; L.ws.forEach((w, k) => Object.assign(cm.words[k], { bx: w.bx, ry: w.ry, w: w.w, row: w.row })); } }
    const ws = line && !line.gap ? line.words : [], Wd = cm.words;
    let wi = -1; for (let i = 0; i < ws.length; i++) if (p >= ws[i].t) wi = i;
    cm.wi = wi;
    // how far through the line we are, smoothly (for the slide)
    let prog = 0;
    if (Wd.length && wi >= 0) {
      const w = ws[wi], tEnd = ws[wi + 1] ? ws[wi + 1].t : Math.max(w.end, w.t + 1);
      prog = (wi + clamp((p - w.t) / Math.max(1, tEnd - w.t), 0, 1)) / Wd.length;
    }
    // the line slides gently to the left as it's sung, so it's always moving
    const offT = (.5 - prog) * Math.min(W * .14, 200);
    follow(cm, 'off', offT, 0, dt, 18);
    const gapRow = Wd.length ? Wd[Math.max(0, wi)].row : 0, G = cm.gapW || 50;
    // each word springs to its place: before the star or after it, with the gap where the star sits
    for (const w of Wd) {
      const before = w.i <= wi && w.row === gapRow, after = w.i > wi && w.row === gapRow;
      const tx = W / 2 + w.bx + cm.offx + (before ? -G / 2 : after ? G / 2 : 0), ty = Hh * .48 + w.ry;
      if (now < w.born) continue;
      follow(w, '', tx, ty, dt, 140);
    }
    // where the star belongs: in the gap after the word being sung
    let tx = W / 2, ty = Hh * .48;
    if (Wd.length) {
      const row = Wd.filter(w => w.row === gapRow), cur = Wd[wi], nxt = Wd[wi + 1];
      if (wi < 0) { tx = row[0].x - G / 2; ty = row[0].y; }
      else if (nxt && nxt.row === cur.row) { tx = (cur.x + cur.w + nxt.x) / 2; ty = cur.y; }
      else { tx = cur.x + cur.w + G / 2; ty = cur.y; }
    } else { tx = W / 2 + Math.sin(now / 1100) * 30; ty = Hh * .48 + Math.cos(now / 1300) * 12; }
    if (cm.sx === null || !isFinite(cm.sx)) { cm.sx = tx; cm.sy = ty; }
    if (cm.flight) { // the swoop: a curve out towards the edge and back in, quick at the start, settling at the end
      const f = cm.flight, t = clamp((now - f.t0) / f.dur, 0, 1), e = 1 - Math.pow(1 - t, 3), u = 1 - e;
      cm.sx = u * u * f.x0 + 2 * u * e * f.cx + e * e * tx; cm.sy = u * u * f.y0 + 2 * u * e * f.cy + e * e * ty;
      cm.svx = cm.svy = 0;
      if (t >= 1) cm.flight = null;
    } else follow(cm, 's', tx, ty, dt, 170);

    x.clearRect(0, 0, W, Hh);
    const beat = H.s.playing && H.s.settings.beat !== false ? H.beat || 0 : 0;
    // dust
    if (cm.dust.length < 46) cm.dust.push({ x: Math.random() * W, y: Math.random() * Hh, a: Math.random() * .5, s: .2 + Math.random() * .6 });
    x.fillStyle = '#fff';
    for (const d of cm.dust) { d.y -= d.s * dt * 9; if (d.y < 0) { d.y = Hh; d.x = Math.random() * W; } x.globalAlpha = d.a * .35; x.fillRect(d.x, d.y, 1.3, 1.3); }
    // the tail: three strands of light streaming behind the star, fanning out towards their ends
    cm.trail.push({ x: cm.sx, y: cm.sy, t: now });
    const keep = cm.flight ? 900 : 700;
    while (cm.trail.length > 2 && now - cm.trail[0].t > keep) cm.trail.shift();
    const T = cm.trail, n = T.length;
    if (n > 2) {
      x.lineCap = 'round'; x.strokeStyle = '#fff8ea';
      for (const k of [-1, 0, 1]) {
        let px = null, py = null;
        for (let i = n - 1; i >= 1; i--) {
          const a = T[i], b = T[i - 1], f = i / n, age = 1 - f;
          const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
          const spread = k * age * 16, bx = b.x + nx * spread, by = b.y + ny * spread;
          const ax = px === null ? a.x : px, ay = py === null ? a.y : py;
          x.globalAlpha = f * .14; x.lineWidth = 5 * f + 1; x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke();
          x.globalAlpha = f * (k ? .55 : .9); x.lineWidth = .6 + f * 1.3; x.stroke();
          px = bx; py = by;
        }
      }
    }
    // the words
    x.textBaseline = 'middle'; x.textAlign = 'start';
    cm.old = cm.old.filter(o => now - o.t0 < 650);
    for (const o of cm.old) {
      const t = (now - o.t0) / 650;
      x.font = CF(cm.size, false); x.globalAlpha = (1 - t) * .7; x.fillStyle = '#fff';
      x.fillText(o.text, o.x + o.vx * t, o.y + o.vy * t);
    }
    for (const w of Wd) {
      if (now < w.born) continue;
      const on = w.i === wi, sung = w.i < wi, fin = clamp((now - w.born) / 380, 0, 1);
      x.font = CF(cm.size, on);
      if (on) { // the sung word is bold and slanted; squeezed to its normal width so nothing shifts
        const bw = x.measureText(w.text).width;
        x.save(); x.translate(w.x, w.y); x.scale(w.w / bw, 1);
        x.globalAlpha = fin * .5; x.fillStyle = 'rgba(255,236,200,1)'; x.fillText(w.text, 0, 1);
        x.globalAlpha = fin; x.fillStyle = '#fff'; x.fillText(w.text, 0, 0); x.restore();
      } else { x.globalAlpha = fin * (sung ? .95 : .5); x.fillStyle = '#fff'; x.fillText(w.text, w.x, w.y); }
    }
    if (cm.msg) { x.globalAlpha = .6; x.fillStyle = '#fff'; x.font = CF(28 * scale(), false); x.textAlign = 'center'; x.fillText(cm.msg, W / 2, Hh * .48 + 60); x.textAlign = 'start'; }
    // the star: a soft glow, a bright core and a four-point flare
    const px = cm.sx, py = cm.sy, R = 56 * (1 + beat * .3);
    x.globalAlpha = .95; x.drawImage(STAR, px - R, py - R, R * 2, R * 2);
    x.globalAlpha = 1; x.drawImage(WHITE, px - 9, py - 9, 18, 18);
    const fl = 26 + beat * 20;
    for (const [dx, dy, l] of [[1, 0, fl], [0, 1, fl * 1.05]]) {
      const lg = x.createLinearGradient(px - dx * l, py - dy * l, px + dx * l, py + dy * l);
      lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(.5, 'rgba(255,255,255,.95)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
      x.strokeStyle = lg; x.lineWidth = 1.3; x.beginPath(); x.moveTo(px - dx * l, py - dy * l); x.lineTo(px + dx * l, py + dy * l); x.stroke();
    }
    x.globalAlpha = 1;
  }

  // =================== Poster ===================
  // The line as a poster of big words, rows made as wide as each other. Each word lands the moment it's sung;
  // one strong word in the line gets a coloured box. Sizes are measured with a canvas, so nothing ever spills off screen.
  const SMALL = /^(a|an|the|of|in|on|to|and|with|into|for|my|your|at|by|is|it|or|but|so|from|as|i'm|im|oh|i|me|we)$/i;
  const po = { li: -9 };
  const meas = document.createElement('canvas').getContext('2d');
  function textW(text, font, spacing = 0) { meas.font = font; return meas.measureText(text).width + spacing * Array.from(text).length; }
  function posterBuild(line) {
    const box = q('#po-box'), [VW, VH] = viewSize(q('#v-poster'));
    if (!line || line.gap || !line.words.length) {
      box.innerHTML = `<div class="po-row" style="font-size:${Math.round(42 * scale())}px;opacity:.6;text-transform:none;font-weight:700">${escH(line && line.gap ? '♪' : emptyText())}</div>`; return;
    }
    const n = line.words.length;
    const ws = line.words.map((w, i) => ({ i, text: w.w, small: n > 2 && SMALL.test(w.w.replace(/[^\w']/g, '')) }));
    if (ws.every(w => w.small)) ws.forEach(w => { w.small = false; });
    const big = ws.filter(w => !w.small);
    // the coloured box: the longest strong word that isn't the first one (so it's never stuck on the opening word)
    let hl = -1;
    if (big.length >= 3) hl = big.slice(1).reduce((a, b) => (b.text.length >= a.text.length ? b : a)).i;
    // rows of roughly even length
    const chars = big.reduce((s, w) => s + w.text.length, 0) || 1;
    const rowsN = clamp(Math.round(Math.sqrt(chars / 3.4)), 1, 5), per = Math.ceil(chars / rowsN) + 1;
    const rows = []; let cur = [], cnt = 0;
    for (const w of ws) {
      if (!w.small && cnt > 0 && cnt + w.text.length > per) { rows.push(cur); cur = []; cnt = 0; }
      cur.push(w); if (!w.small) cnt += w.text.length;
    }
    if (cur.length) rows.push(cur);
    // measure every row at 100px, then size each row to the same width
    const BIG = `900 100px ${SANS}`, SM = `italic 600 36px ${SERIF}`;
    const widths = rows.map(r => r.reduce((s, w) => s + (w.small ? textW(w.text, SM) : textW(w.text.toUpperCase(), BIG, -2)) + 10, 0) + 16 * (r.length - 1));
    const target = Math.min(VW * .66, 1150);
    let sizes = widths.map(w => Math.min(VH * .21, 100 * target / Math.max(1, w)));
    const tall = sizes.reduce((s, f) => s + f * .92, 0) + 6 * rows.length, maxH = VH * .66;
    if (tall > maxH) sizes = sizes.map(f => f * maxH / tall);
    box.innerHTML = rows.map((r, k) => `<div class="po-row" style="font-size:${sizes[k].toFixed(1)}px">${r.map(w =>
      `<span class="po-w wait${w.small ? ' sm' : ''}" data-i="${w.i}"${w.i === hl ? ' data-hl="1"' : ''}>${escH(w.text)}</span>`).join('')}</div>`).join('');
    // last check against the real page (fonts can differ a little from the canvas)
    const bw = box.offsetWidth, bh = box.offsetHeight;
    const k = Math.min(1, VW * .86 / Math.max(1, bw), VH * .8 / Math.max(1, bh));
    if (k < 1) [...box.children].forEach((el, i) => { el.style.fontSize = (sizes[i] * k).toFixed(1) + 'px'; });
  }
  function posterDraw(p, idx, line, changed) {
    if (changed || po.li !== idx) { po.li = idx; posterBuild(line); }
    if (!line || line.gap) return;
    for (const el of q('#po-box').querySelectorAll('.po-w')) {
      const w = line.words[+el.dataset.i], sung = p >= w.t;
      const state = sung ? (el.dataset.hl ? 'hl' : 'on') : 'wait';
      if (el.dataset.s === state) continue;
      const was = el.dataset.s; el.dataset.s = state;
      el.classList.toggle('wait', state === 'wait'); el.classList.toggle('hl', state === 'hl');
      if (state !== 'wait' && was === 'wait' && el.animate) // lands: grows in quickly with a little spring
        el.animate([{ transform: 'scale(.55) translateY(.12em)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: .6 }, { transform: 'none', opacity: 1 }],
          { duration: lineAnimOn() ? 300 : 1, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
  }

  // =================== Metro ===================
  // Each lyric line is one train line in its own colour, its words the stations, all of it on screen at once.
  // The train runs from station to station in time with the singing; the view only glides on when the next line starts.
  const mt = { sig: '', st: [], lines: [], cx: null, cy: null };
  const MFONT = (k, w = 600) => `${w} ${Math.round(k * scale())}px ${SANS}`;
  function metroLayout(x, W) {
    const Wl = wordList(), sig = wordsSig + '|' + scale() + '|' + Math.round(W);
    if (sig === mt.sig) return;
    mt.sig = sig; mt.st = []; mt.lines = [];
    let px = 0, li = -1, level = 0, rnd = 11, line = null;
    const rand = () => (rnd = (rnd * 9301 + 49297) % 233280) / 233280;
    x.font = MFONT(19);
    for (let k = 0; k < Wl.length; k++) {
      const w = Wl[k], lw = x.measureText(w.w).width;
      if (w.li !== li) { // a new line: a short link, then the track goes on at a new height
        if (line) { line.x1 = px; const nl = [-90, -45, 45, 90][Math.floor(rand() * 4)]; px += 90 + Math.abs(nl); level = clamp(level + nl, -120, 120); }
        li = w.li; line = { x0: px, x1: px, y: level, n: mt.lines.length }; mt.lines.push(line);
      } else {
        const prev = mt.st[mt.st.length - 1];
        px += Math.max(78, (prev.lw + lw) / 2 + 30);
      }
      mt.st.push({ ...w, x: px, y: level, lw, line: line.n });
    }
    if (line) line.x1 = px;
  }
  // a point part-way along the track from station a to b (flat, then a 45° bend up or down to the next height)
  function alongTrack(a, b, t) {
    const mx = Math.max(a.x, b.x - Math.abs(b.y - a.y)), l1 = mx - a.x, l2 = Math.hypot(b.x - mx, b.y - a.y), d = t * (l1 + l2);
    if (d <= l1 || !l2) return [a.x + d, a.y];
    const f = (d - l1) / l2; return [mx + (b.x - mx) * f, a.y + (b.y - a.y) * f];
  }
  function metroColor(n) {
    const c = H.colors || {}, pal = [H.accent(), c.b || '#ff5fa2', '#30d158', '#64d2ff', '#ffd60a', '#bf5af2'];
    return pal[n % pal.length];
  }
  function metroDraw(p, idx, line, changed, now, dt) {
    const [x, W, Hh] = fitCanvas(q('#mt-fx'));
    metroLayout(x, W);
    x.clearRect(0, 0, W, Hh);
    const S = mt.st;
    if (!S.length) { x.globalAlpha = 1; x.fillStyle = 'rgba(255,255,255,.6)'; x.font = MFONT(22); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(emptyText(), W / 2, Hh / 2); return; }
    let i = -1; for (let lo = 0, hi = S.length - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (S[m].t <= p) { i = m; lo = m + 1; } else hi = m - 1; }
    const cur = S[Math.max(0, i)], nxt = S[i + 1];
    // the train: between this station and the next, in time
    let hx, hy;
    if (i < 0) { hx = S[0].x - 50 + 50 * clamp(1 - (S[0].t - p) / 1500, 0, 1); hy = S[0].y; }
    else if (nxt) [hx, hy] = alongTrack(cur, nxt, clamp((p - cur.t) / Math.max(1, nxt.t - cur.t), 0, 1));
    else { hx = cur.x; hy = cur.y; }
    // the view: the whole of the current line in the middle; it glides to the next line just before it starts
    let ln = mt.lines[cur.line];
    if (nxt && nxt.line !== cur.line && nxt.t - p < 650) ln = mt.lines[nxt.line];
    const span = ln.x1 - ln.x0, room = W * .76;
    const camX = span <= room ? (ln.x0 + ln.x1) / 2 : clamp(hx, ln.x0 + room / 2, ln.x1 - room / 2);
    if (mt.cx === null) { mt.cx = camX; mt.cy = ln.y; }
    follow(mt, 'c', camX, ln.y, Math.min(dt, .1), 9);
    const ox = W * .5 - mt.cx, oy = Hh * .5 - mt.cy;
    const vis = (s) => s.x + ox > -220 && s.x + ox < W + 220;
    // the track: done in the line's colour, ahead pale
    x.lineCap = 'round'; x.lineJoin = 'round';
    const seg = (a, b, done, col) => {
      x.beginPath(); x.moveTo(a.x + ox, a.y + oy);
      if (a.y !== b.y) { const mx = b.x - Math.abs(b.y - a.y); x.lineTo(Math.max(a.x, mx) + ox, a.y + oy); }
      x.lineTo(b.x + ox, b.y + oy);
      if (done) { x.strokeStyle = col; x.globalAlpha = .25; x.lineWidth = 18; x.stroke(); x.globalAlpha = 1; x.lineWidth = 7; x.stroke(); }
      else { x.strokeStyle = 'rgba(255,255,255,.22)'; x.globalAlpha = 1; x.lineWidth = 5; x.stroke(); }
    };
    for (let k = 1; k < S.length; k++) {
      const a = S[k - 1], b = S[k];
      if (!vis(a) && !vis(b)) continue;
      const col = metroColor(b.line);
      if (k <= i) seg(a, b, true, col);
      else if (k === i + 1) { seg(a, b, false); x.save(); x.beginPath(); x.rect(0, 0, hx + ox, Hh); x.clip(); seg(a, b, true, col); x.restore(); }
      else seg(a, b, false);
    }
    // stations and their names
    x.textAlign = 'center'; x.textBaseline = 'top';
    for (let k = 0; k < S.length; k++) {
      const s = S[k]; if (!vis(s)) continue;
      const sx = s.x + ox, sy = s.y + oy, isCur = k === i, done = k < i;
      if (isCur) { const R = 34 + (H.beat || 0) * 16; x.globalAlpha = .9; x.drawImage(WHITE, sx - R, sy - R, R * 2, R * 2); }
      x.globalAlpha = 1; x.fillStyle = isCur || done ? '#fff' : '#0c0c12'; x.strokeStyle = done || isCur ? '#fff' : 'rgba(255,255,255,.5)'; x.lineWidth = 3;
      x.beginPath(); x.arc(sx, sy, isCur ? 10 : 7, 0, Math.PI * 2); x.fill(); x.stroke();
      x.font = isCur ? MFONT(24, 800) : MFONT(19);
      x.fillStyle = isCur ? '#fff' : done ? 'rgba(255,255,255,.8)' : 'rgba(255,255,255,.42)';
      x.fillText(s.w, sx, sy + 20);
    }
    // the train itself: a bright light on the track
    if (i >= 0) { x.globalAlpha = 1; x.drawImage(WHITE, hx + ox - 26, hy + oy - 26, 52, 52); x.fillStyle = '#fff'; x.beginPath(); x.arc(hx + ox, hy + oy, 5, 0, Math.PI * 2); x.fill(); }
    x.globalAlpha = 1;
  }

  // =================== Stack ===================
  const sk = { i: -9 };
  function bigSize(word, el, k = 1) {
    const [W, Hh] = viewSize(el), len = Math.max(3, Array.from(word).length);
    return Math.round(Math.min(Hh * .34, W * .84 / (len * .58)) * k * Math.min(1.3, scale()));
  }
  function stackDraw(p) {
    const i = wordAt(p); if (i === sk.i) return; sk.i = i;
    const W = wordList(), cur = W[i], v = q('#v-stack');
    if (!cur) { q('#st-prev').textContent = ''; q('#st-next').textContent = ''; q('#st-cur').innerHTML = `<span class="msg" style="font-size:22px">${escH(emptyText())}</span>`; v.style.setProperty('--big', '22px'); return; }
    const prev = W[i - 1], next = W[i + 1];
    const big = bigSize(cur.w, v), small = Math.max(22, Math.round(Math.min(big * .34, v.clientHeight * .085)));
    v.style.setProperty('--big', big + 'px'); v.style.setProperty('--small', small + 'px');
    q('#st-prev').textContent = prev ? prev.w : ''; q('#st-cur').textContent = cur.w; q('#st-next').textContent = next ? next.w : '';
    anim(q('#st-cur'), 'hv-pop'); anim(q('#st-prev'), 'hv-drop'); anim(q('#st-next'), 'hv-rise');
  }

  // =================== Cloud ===================
  // The word now, big in the middle. It rises in from below with a little motion blur; the words before it shrink
  // and float up above it, smaller and fainter each time, then fade away at the top.
  const cl = { i: -9, els: [], streak: [] };
  const CL_KEEP = 4;
  // r = 0: the word now; 1, 2, 3: the words before it, going up, each a set size whatever its length
  function cloudPlace(el, r, big, VH) {
    const SM = [0, .07, .052, .042, .036];
    let y = 0, px = big;
    if (r) {
      y = -big * .42; // the top of the big word
      for (let k = 1; k <= r; k++) { const s = (SM[k] || .03) * VH; y -= s * (k === 1 ? .75 : 1.1); px = s; }
    }
    const sc = r ? px / el._big : 1;
    const xo = r ? el._side * Math.min(big * .3, 30 + r * 26) : 0;
    el.style.transform = `translate(-50%, -50%) translate(${xo.toFixed(1)}px, ${y.toFixed(1)}px) scale(${sc.toFixed(3)})`;
    el.style.opacity = r === 0 ? 1 : r >= CL_KEEP ? 0 : (1 - r * .18).toFixed(2);
  }
  function cloudDraw(p, idx, line, changed, now, dt) {
    const i = wordAt(p), box = q('#cl-box'), v = q('#v-cloud');
    if (i !== cl.i) {
      const back = i >= 0 && cl.i >= 0 && i < cl.i; // seeked backwards: start the pile again
      cl.i = i;
      const W = wordList(), cur = W[i];
      if (back || !cur) { for (const el of cl.els) el.remove(); cl.els = []; }
      const el = document.createElement('div'); el.className = 'clw';
      let big;
      if (!cur) { el.textContent = emptyText(); big = 26; el.style.fontWeight = 700; el.style.opacity = .7; }
      else { el.textContent = cur.w; big = bigSize(cur.w, v, .78); }
      el.style.fontSize = big + 'px'; el._big = big; el._side = Math.random() < .5 ? -1 : 1;
      box.appendChild(el); cl.els.unshift(el);
      // rise in: from below, stretched and blurred, settling sharp
      const VH = viewSize(v)[1];
      el.style.transition = 'none'; cloudPlace(el, 0, big, VH);
      if (el.animate && cur) el.animate([{ transform: `translate(-50%, -50%) translateY(${(big * .55).toFixed(0)}px) scale(.92, 1.18)`, opacity: 0, filter: 'blur(9px)' },
        { transform: 'translate(-50%, -50%)', opacity: 1, filter: 'blur(0px)' }], { duration: 300, easing: 'cubic-bezier(.2,.8,.25,1)' });
      void el.offsetWidth; el.style.transition = '';
      // everything before it moves up one place, sized to the new word
      cl.els.forEach((e, r) => { if (r) cloudPlace(e, r, Math.max(big, 60), VH); });
      while (cl.els.length > CL_KEEP + 1) { const old = cl.els.pop(); setTimeout(() => old.remove(), 600); }
    }
    // light streaks drifting past
    const [x, W, Hh] = fitCanvas(q('#cl-fx'));
    if (cl.streak.length < 22) cl.streak.push({ x: Math.random() * W, y: Math.random() * Hh, vx: .25 + Math.random() * .6, vy: -.1 - Math.random() * .25, l: 14 + Math.random() * 34, life: 0, max: 240 + Math.random() * 300 });
    x.clearRect(0, 0, W, Hh); x.lineCap = 'round'; x.lineWidth = 1.2; x.strokeStyle = '#fff';
    const sp = (1 + (H.s.playing ? (H.level || 0) * 2 : 0)) * Math.min(3, dt * 60);
    for (const s of cl.streak) {
      s.x += s.vx * sp; s.y += s.vy * sp; s.life += Math.min(3, dt * 60);
      x.globalAlpha = Math.max(0, Math.min(1, s.life / 60, (s.max - s.life) / 60) * .5);
      x.beginPath(); x.moveTo(s.x, s.y); x.lineTo(s.x - s.vx * s.l, s.y - s.vy * s.l); x.stroke();
    }
    x.globalAlpha = 1;
    cl.streak = cl.streak.filter(s => s.life < s.max && s.x < W + 40 && s.y > -40);
  }

  // =================== turn a record to scrub ===================
  // One full turn of the record = 8 seconds of the song. Turn it backwards to rewind, forwards to skip ahead.
  // While you turn it the lyrics follow straight away; the music jumps there when you let go.
  const MS_PER_TURN = 8000;
  const scrub = { active: false, pos: null };
  function attachScrub(el, { getAngle, setAngle }) {
    let last = 0, total = 0, start = 0, base = 0, id = null, cx = 0, cy = 0;
    const tip = q('#hv-scrub');
    const ang = (e) => Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
    const target = () => { const t = H.s.track, dur = (t && t.dur) || Infinity; return clamp(start + total / 360 * MS_PER_TURN, 0, dur - 500); };
    const showTip = (e) => {
      const t = target(), diff = t - start;
      tip.textContent = `${H.fmt(t)}   ${diff >= 0 ? '+' : '−'}${Math.round(Math.abs(diff) / 1000)} s`;
      tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px';
    };
    const move = (e) => {
      if (!scrub.active || e.pointerId !== id) return;
      const a = ang(e); let d = a - last; if (d > 180) d -= 360; if (d < -180) d += 360; last = a; total += d;
      setAngle(base + total);
      scrub.pos = target(); showTip(e);
    };
    const end = (e) => {
      if (!scrub.active || (e && e.pointerId !== id)) return;
      scrub.active = false; tip.classList.remove('show'); document.body.classList.remove('scrubbing');
      removeEventListener('pointermove', move, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
      if (Math.abs(total) > 3) window.halo.cmd('seek ' + Math.round(target())); // main moves the clock at once, so the lyrics stay put
      scrub.pos = null;
    };
    el.addEventListener('pointerdown', (e) => {
      if (!H.s.track || e.button !== 0) return;
      const r = el.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      scrub.active = true; id = e.pointerId; last = ang(e); total = 0; start = H.rawPos(); base = getAngle(); scrub.pos = start;
      try { el.setPointerCapture(e.pointerId); } catch { }
      // follow the pointer anywhere on the page, even off the record
      addEventListener('pointermove', move, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
      document.body.classList.add('scrubbing'); tip.classList.add('show'); showTip(e);
      e.preventDefault(); e.stopPropagation();
    });
  }
  // while turning a record, the lyrics show where you're turning to
  const rawPos0 = H.rawPos.bind(H);
  H.rawPos = function () { return scrub.active && scrub.pos !== null ? scrub.pos : rawPos0(); };

  // =================== Vinyl ===================
  const vy = { angle: 0, li: -9, time: '' };
  attachScrub(q('#vy-disc'), { getAngle: () => vy.angle, setAngle: (a) => { vy.angle = a; } });
  function vinylDraw(p, idx, line, changed, now, dt) {
    const t = H.s.track;
    if (!scrub.active && H.s.playing && (H.s.settings || {}).vinylSpin !== false) vy.angle = (vy.angle + dt * 200) % 360; // Settings can stop it
    q('#vy-spin').style.transform = `rotate(${vy.angle.toFixed(2)}deg)`;
    const ln = q('#vy-line');
    if (changed || vy.li !== idx) { vy.li = idx; ln.innerHTML = line && !line.gap ? lineWords(line) : `<span class="msg">${escH(line && line.gap ? '♪' : emptyText())}</span>`; if (line && !line.gap) enter(ln); }
    fill(ln, line, p);
    const tm = t && t.dur ? `${H.fmt(H.rawPos())} / ${H.fmt(t.dur)}` : '';
    if (tm !== vy.time) { vy.time = tm; q('#vy-time').textContent = tm; }
  }

  // =================== Fade ===================
  const fd = { li: -9 };
  function fadeDraw(p, idx, line, changed) {
    const ln = q('#fd-line');
    if (changed || fd.li !== idx) { fd.li = idx; ln.innerHTML = line && !line.gap ? lineWords(line) : (line && line.gap ? '♪' : ''); if (line && !line.gap) enter(ln); }
    fill(ln, line, p);
  }

  const views = {
    comet: { name: 'Comet', draw: cometDraw },
    poster: { name: 'Poster', draw: posterDraw },
    metro: { name: 'Metro', draw: metroDraw },
    stack: { name: 'Stack', draw: (p) => stackDraw(p) },
    cloud: { name: 'Cloud', draw: cloudDraw },
    vinyl: { name: 'Vinyl', draw: vinylDraw, enter: () => { const h = q('#vy-hint'); h.classList.add('show'); setTimeout(() => h.classList.remove('show'), 5000); } },
    fade: { name: 'Fade', draw: fadeDraw },
  };
  // Forget what was drawn, so the next frame draws the view fresh (new song, new lyrics, view switched).
  function reset() {
    cm.words = []; cm.old = []; cm.flight = null; cm.li = po.li = vy.li = fd.li = -9; sk.i = cl.i = -9; mt.sig = ''; mt.cx = null; cm.sx = null; cm.whips = []; cm.trail = [];
    for (const el of cl.els) el.remove(); cl.els = [];
  }
  return { views, reset, attachScrub, scrub };
})();
