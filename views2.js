// More full-screen views (1.2). Each view is a <section class="view" id="v-…"> that this file adds to the page,
// plus a draw() that stage.html calls every frame while the view is showing.
//   Lyrics:  Comet  - a small line of lyrics with a bright star on the sung word, whipping light lines behind it
//            Poster - the line as big stacked words, built up as they're sung, with a coloured box for the next word
//            Metro  - the words as stations on a train line that runs across the screen
//            Stack  - one huge word, the word before above it and the next word in a coloured box below
//            Cloud  - the word now, big and glowing; the words before it drift up and away, blurred
//   Desktop: Vinyl  - a big record at the edge of the screen; drag it to rewind or skip ahead
//            Fade   - the album cover on one side, fading into its own colours
const HV = (() => {
  const q = (s, r = document) => r.querySelector(s);
  const escH = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const scale = () => (H.s.settings && H.s.settings.textScale) || 1;
  const SERIF = '"New York", "Iowan Old Style", Georgia, "Times New Roman", serif';

  // ---------- the views' own styles ----------
  const css = `
  body[data-mode="comet"] #v-comet, body[data-mode="poster"] #v-poster, body[data-mode="metro"] #v-metro,
  body[data-mode="stack"] #v-stack, body[data-mode="cloud"] #v-cloud, body[data-mode="vinyl"] #v-vinyl, body[data-mode="fade"] #v-fade { display: block; }
  .hv-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }

  /* Comet */
  #v-comet { background: radial-gradient(ellipse at 50% 45%, color-mix(in srgb, var(--accent) 7%, #050507), #000 70%); }
  body.seethru #v-comet { background: rgba(0,0,0,.72); }
  #cm-line { position: absolute; left: 6%; right: 6%; top: 45%; transform: translateY(-50%); text-align: center; font-family: ${SERIF};
    font-size: calc(30px * var(--ts, 1)); line-height: 1.5; color: rgba(255,255,255,.42); letter-spacing: .01em; }
  #cm-line .cw2 { transition: color .3s, opacity .3s; }
  #cm-line .cw2.sung { color: rgba(255,255,255,.86); }
  #cm-line .cw2.on { color: #fff; font-weight: 700; font-style: italic; }
  #cm-line .msg { font-family: inherit; }

  /* Poster */
  #po-box { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; }
  .po-row { white-space: nowrap; font-weight: 900; text-transform: uppercase; letter-spacing: -.02em; line-height: .9; display: flex; align-items: center; gap: .16em; }
  .po-w { position: relative; display: inline-block; padding: 0 .04em; border-radius: .05em; color: #fff; text-shadow: 0 .04em .2em rgba(0,0,0,.25); }
  .po-w.sm { font-family: ${SERIF}; font-style: italic; font-weight: 600; text-transform: none; font-size: .36em; letter-spacing: 0; align-self: center; }
  .po-w.wait { visibility: hidden; }
  .po-w.box { color: transparent; text-shadow: none; background: var(--accent); }
  .po-w.box.sm { background: var(--accent); }
  .po-w.hl { background: var(--accent); color: var(--on-accent); text-shadow: none; }
  .po-w.in { animation: poin .32s cubic-bezier(.2,1.5,.4,1); }
  @keyframes poin { from { transform: scale(.7) translateY(.1em); opacity: 0; } }
  #po-shade { position: absolute; inset: 0; background: rgba(0,0,0,.28); }

  /* Metro: drawn on a canvas */
  #v-metro { background: radial-gradient(ellipse at 50% 50%, color-mix(in srgb, var(--a) 22%, #0b0b12), #050508 75%); }

  /* Stack */
  #st-box { position: absolute; inset: 0 0 8% 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .5vh; text-shadow: 0 2px 18px rgba(0,0,0,.35); }
  #st-box .sw { font-weight: 900; line-height: .95; letter-spacing: -.02em; white-space: nowrap; }
  #st-prev { font-size: var(--small); opacity: .78; }
  #st-cur { font-size: var(--big); color: color-mix(in srgb, var(--accent) 22%, #fff); }
  #st-next { font-size: var(--small); background: var(--accent); color: var(--on-accent); padding: .06em .32em .12em; border-radius: .12em; text-shadow: none; margin-top: .3vh; }
  #st-next:empty { display: none; }
  .hv-pop { animation: hvpop .38s cubic-bezier(.2,1.5,.4,1); }
  @keyframes hvpop { from { transform: scale(.82); opacity: .2; } }
  .hv-rise { animation: hvrise .38s ease-out; }
  @keyframes hvrise { from { transform: translateY(70%); opacity: 0; } }
  .hv-drop { animation: hvdrop .38s ease-out; }
  @keyframes hvdrop { from { transform: translateY(-40%) scale(.9); opacity: 0; } }

  /* Cloud */
  #cl-box { position: absolute; inset: 0; }
  .clw { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); font-weight: 900; white-space: nowrap; letter-spacing: -.02em;
    text-shadow: 0 0 22px color-mix(in srgb, var(--accent) 70%, transparent), 0 0 60px color-mix(in srgb, var(--accent) 40%, transparent), 0 3px 14px rgba(0,0,0,.35);
    transition: transform 1.6s cubic-bezier(.2,.7,.2,1), opacity 1.6s ease, filter 1.6s ease; }
  .clw.in { animation: clin .45s cubic-bezier(.2,1.3,.4,1); }
  @keyframes clin { from { opacity: 0; filter: blur(10px); transform: translate(-50%, -40%) scale(.9); } }
  .clw.fly { opacity: 0; filter: blur(5px); }
  #v-cloud > .tint { background: rgba(0,0,0,.4); }

  /* Vinyl */
  #v-vinyl { background: radial-gradient(ellipse at 75% 40%, #1a1a1e, #050506 70%); }
  #vy-disc { position: absolute; width: 112vh; height: 112vh; left: calc(13% - 56vh); top: -6vh; border-radius: 50%; cursor: grab; touch-action: none;
    box-shadow: 0 0 0 1px rgba(255,255,255,.06), 0 30px 80px rgba(0,0,0,.7); }
  #vy-disc:active { cursor: grabbing; }
  #vy-spin { position: absolute; inset: 0; border-radius: 50%;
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
  #hv-scrub { position: fixed; z-index: 55; padding: 6px 12px; border-radius: 10px; background: rgba(0,0,0,.6); font: 600 15px system-ui; font-variant-numeric: tabular-nums;
    pointer-events: none; opacity: 0; transform: translate(-50%, -140%); transition: opacity .15s; }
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
  <section class="view" id="v-comet"><canvas class="hv-canvas" id="cm-fx"></canvas><div id="cm-line"></div>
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
    <div class="hv-hint" id="vy-hint">Drag the record: backwards to rewind, forwards to skip ahead</div></section>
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
  function fitCanvas(cv) {
    const d = Math.min(2, devicePixelRatio || 1), [w, h] = viewSize(cv.parentElement);
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return [x, w, h];
  }
  const enter = (el, sel = '.w') => { const s = (H.s.settings && H.s.settings.lineAnim) || 'bounce'; if (s !== 'off' && window.HaloLineAnim) HaloLineAnim.play(el, s, sel); };
  function anim(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  const lineWords = (line) => line && !line.gap ? line.words.map((w, i) => `<span class="w" data-i="${i}">${escH(w.w)}</span>`).join(' ') : '';
  const fill = (box, line, p) => { if (line && line.words) for (const el of box.querySelectorAll('.w')) el.style.setProperty('--p', (H.wordProgress(line.words[+el.dataset.i], p) * 100).toFixed(1) + '%'); };
  function spring(o, k, tx, ty, dt, stiff = 140, damp = 18) {
    o[k + 'vx'] = (o[k + 'vx'] || 0) + ((tx - o[k + 'x']) * stiff - (o[k + 'vx'] || 0) * damp) * dt;
    o[k + 'vy'] = (o[k + 'vy'] || 0) + ((ty - o[k + 'y']) * stiff - (o[k + 'vy'] || 0) * damp) * dt;
    o[k + 'x'] += o[k + 'vx'] * dt; o[k + 'y'] += o[k + 'vy'] * dt;
  }

  // =================== Comet ===================
  const cm = { li: -9, wi: -9, sx: null, sy: null, trail: [], whips: [], dust: [] };
  function cometDraw(p, idx, line, changed, now, dt) {
    const box = q('#cm-line');
    document.documentElement.style.setProperty('--ts', scale());
    if (changed || cm.li !== idx) {
      cm.li = idx; cm.wi = -9;
      box.innerHTML = line && !line.gap ? line.words.map((w, i) => `<span class="cw2" data-i="${i}">${escH(w.w)}</span>`).join(' ') : `<span class="msg">${escH(line && line.gap ? '♪' : emptyText())}</span>`;
      if (line && !line.gap) enter(box, '.cw2');
    }
    let wi = -1;
    if (line && !line.gap) line.words.forEach((w, i) => { if (p >= w.t) wi = i; });
    const spans = box.querySelectorAll('.cw2');
    if (wi !== cm.wi) { spans.forEach((s, i) => { s.classList.toggle('sung', i < wi); s.classList.toggle('on', i === wi); }); }
    const [x, W, Hh] = fitCanvas(q('#cm-fx'));
    const vr = q('#v-comet').getBoundingClientRect();
    // where the star wants to be: running through the word being sung
    let tx = W / 2, ty = Hh * .45;
    const target = spans[Math.max(0, wi)];
    if (target && wi >= 0) {
      const r = target.getBoundingClientRect(), pr = H.wordProgress(line.words[wi], p);
      tx = r.left - vr.left + r.width * (.15 + pr * .7); ty = r.top - vr.top + r.height * .55;
    } else if (spans[0]) { const r = spans[0].getBoundingClientRect(); tx = r.left - vr.left - 18; ty = r.top - vr.top + r.height * .55; }
    if (cm.sx === null) { cm.sx = tx; cm.sy = ty; }
    spring(cm, 's', tx, ty, Math.min(dt, .05), 120, 16);
    if (wi !== cm.wi) { // a new word: crack a whip or two of light
      if (wi >= 0) for (let k = 0; k < (Math.random() < .35 ? 2 : 1); k++) {
        const a = Math.random() * Math.PI * 2, len = Math.hypot(W, Hh) * (.25 + Math.random() * .4);
        const ex = cm.sx + Math.cos(a) * len, ey = cm.sy + Math.sin(a) * len * .7;
        const bend = (Math.random() - .5) * len * .6;
        cm.whips.push({ x0: cm.sx, y0: cm.sy, cx: (cm.sx + ex) / 2 - Math.sin(a) * bend, cy: (cm.sy + ey) / 2 + Math.cos(a) * bend, x1: ex, y1: ey, t: 0 });
      }
      cm.wi = wi;
    }
    x.clearRect(0, 0, W, Hh);
    const col = H.accent(), beat = H.s.playing ? H.beat || 0 : 0;
    // dust
    if (cm.dust.length < 40) cm.dust.push({ x: Math.random() * W, y: Math.random() * Hh, a: Math.random() * .5, s: .2 + Math.random() * .6 });
    x.fillStyle = '#fff';
    for (const d of cm.dust) { d.y -= d.s * dt * 8; if (d.y < 0) d.y = Hh; x.globalAlpha = d.a * .35; x.fillRect(d.x, d.y, 1.2, 1.2); }
    // whips: the line draws itself out fast, then fades
    x.lineCap = 'round';
    for (const wp of cm.whips) {
      wp.t += dt;
      const grow = Math.min(1, wp.t / .28), fade = Math.max(0, 1 - Math.max(0, wp.t - .28) / 1.1);
      const steps = 40, n = Math.round(steps * grow);
      x.save(); x.shadowColor = col; x.shadowBlur = 10; x.strokeStyle = '#fff';
      for (let s = 0; s < n; s++) {
        const a0 = s / steps, a1 = (s + 1) / steps;
        const bx = (t) => (1 - t) * (1 - t) * wp.x0 + 2 * (1 - t) * t * wp.cx + t * t * wp.x1, by = (t) => (1 - t) * (1 - t) * wp.y0 + 2 * (1 - t) * t * wp.cy + t * t * wp.y1;
        x.globalAlpha = fade * (1 - a0 * .7) * .9; x.lineWidth = 2.2 - a0 * 1.6;
        x.beginPath(); x.moveTo(bx(a0), by(a0)); x.lineTo(bx(a1), by(a1)); x.stroke();
      }
      x.restore();
    }
    cm.whips = cm.whips.filter(w => w.t < 1.5);
    // the star's own tail
    cm.trail.push({ x: cm.sx, y: cm.sy, t: now });
    cm.trail = cm.trail.filter(t => now - t.t < 450);
    x.save(); x.shadowColor = col; x.shadowBlur = 8;
    for (let i = 1; i < cm.trail.length; i++) {
      const f = i / cm.trail.length; x.globalAlpha = f * .8; x.strokeStyle = '#fff'; x.lineWidth = .5 + f * 2;
      x.beginPath(); x.moveTo(cm.trail[i - 1].x, cm.trail[i - 1].y); x.lineTo(cm.trail[i].x, cm.trail[i].y); x.stroke();
    }
    x.restore();
    // the star: a soft glow, a bright core and a four-point flare
    const R = 46 * (1 + beat * .35);
    const g = x.createRadialGradient(cm.sx, cm.sy, 0, cm.sx, cm.sy, R);
    g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(.12, 'rgba(255,250,235,.55)');
    g.addColorStop(.4, 'rgba(255,240,200,.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.globalAlpha = 1; x.fillStyle = g; x.beginPath(); x.arc(cm.sx, cm.sy, R, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 1.2;
    const fl = 26 + beat * 22;
    for (const [dx, dy, l] of [[1, 0, fl * 1.5], [0, 1, fl]]) {
      const lg = x.createLinearGradient(cm.sx - dx * l, cm.sy - dy * l, cm.sx + dx * l, cm.sy + dy * l);
      lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(.5, 'rgba(255,255,255,.95)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
      x.strokeStyle = lg; x.beginPath(); x.moveTo(cm.sx - dx * l, cm.sy - dy * l); x.lineTo(cm.sx + dx * l, cm.sy + dy * l); x.stroke();
    }
  }

  // =================== Poster ===================
  const SMALL = /^(a|an|the|of|in|on|to|and|with|into|for|my|your|at|by|is|it|or|but|so|from|as|i'm|im|oh)$/i;
  const po = { li: -9, sig: '' };
  function posterBuild(line) {
    const box = q('#po-box');
    if (!line || line.gap || !line.words.length) { box.innerHTML = `<div class="po-row" style="font-size:${Math.round(42 * scale())}px;opacity:.6;text-transform:none;font-weight:700">${escH(line && line.gap ? '♪' : emptyText())}</div>`; return; }
    const ws = line.words.map((w, i) => ({ i, text: w.w, small: SMALL.test(w.w.replace(/[^\w']/g, '')) && line.words.length > 2, dur: w.end - w.t }));
    const big = ws.filter(w => !w.small);
    const hl = big.length > 2 ? big.reduce((a, b) => (b.dur > a.dur ? b : a)).i : -1; // the word held longest gets a coloured box
    const chars = big.reduce((n, w) => n + w.text.length, 0) || 1;
    const rowsN = Math.max(1, Math.min(5, Math.round(Math.sqrt(chars / 3.2))));
    const per = Math.ceil(chars / rowsN) + 1;
    const rows = []; let cur = [], n = 0;
    for (const w of ws) {
      if (!w.small && n > 0 && n + w.text.length > per) { rows.push(cur); cur = []; n = 0; }
      cur.push(w); if (!w.small) n += w.text.length;
    }
    if (cur.length) rows.push(cur);
    box.innerHTML = rows.map(r => `<div class="po-row">${r.map(w => `<span class="po-w wait${w.small ? ' sm' : ''}" data-i="${w.i}"${w.i === hl ? ' data-hl="1"' : ''}>${escH(w.text)}</span>`).join('')}</div>`).join('');
    // every row as wide as the poster; then shrink the whole poster if it's too tall
    const [VWd, VHt] = viewSize(q('#v-poster')), target = Math.min(VWd * .62, 1100);
    const els = [...box.children];
    els.forEach(el => { el.style.fontSize = '100px'; });
    els.forEach(el => { const w = el.scrollWidth || 1; el.style.fontSize = Math.min(VHt * .22, 100 * target / w) + 'px'; });
    const hgt = box.scrollHeight, maxH = VHt * .7;
    if (hgt > maxH) els.forEach(el => { el.style.fontSize = parseFloat(el.style.fontSize) * maxH / hgt + 'px'; });
  }
  function posterDraw(p, idx, line, changed) {
    if (changed || po.li !== idx) { po.li = idx; posterBuild(line); }
    if (!line || line.gap) return;
    let nextShown = false;
    for (const el of q('#po-box').querySelectorAll('.po-w')) {
      const w = line.words[+el.dataset.i], sung = p >= w.t;
      const state = sung ? (el.dataset.hl ? 'hl' : 'on') : (!nextShown ? 'box' : 'wait');
      if (!sung && !nextShown) nextShown = true;
      if (el.dataset.s === state) continue;
      el.dataset.s = state;
      el.classList.toggle('wait', state === 'wait'); el.classList.toggle('box', state === 'box'); el.classList.toggle('hl', state === 'hl');
      if (state === 'on' || state === 'hl') { if (((H.s.settings && H.s.settings.lineAnim) || 'bounce') === 'off') anim(el, 'in'); else enter(el, '.none'); }
    }
  }

  // =================== Metro ===================
  const mt = { sig: '', st: [], cx: null, cy: null };
  function metroLayout(x) {
    const W = wordList(), sig = wordsSig + '|' + scale();
    if (sig === mt.sig) return;
    mt.sig = sig; mt.st = [];
    let px = 0, li = -1, level = 0, rnd = 7;
    const rand = () => (rnd = (rnd * 9301 + 49297) % 233280) / 233280;
    x.font = `600 ${Math.round(17 * scale())}px system-ui, "Segoe UI", sans-serif`;
    for (const w of W) {
      const lw = x.measureText(w.w).width;
      if (w.li !== li) { // a new line: the track bends to a new level
        if (li >= 0) { const nl = [-110, -55, 0, 55, 110][Math.floor(rand() * 5)]; px += 70 + Math.abs(nl - level); level = nl; }
        li = w.li;
      }
      px += Math.max(70, lw * .5 + 30);
      mt.st.push({ ...w, x: px, y: level, lw });
      px += Math.max(70, lw * .5 + 30);
    }
  }
  // a point part-way along the track from station a to b (flat, then a 45° bend down or up to the next level)
  function alongTrack(a, b, t) {
    const mx = Math.max(a.x, b.x - Math.abs(b.y - a.y)), l1 = mx - a.x, l2 = Math.hypot(b.x - mx, b.y - a.y), d = t * (l1 + l2);
    if (d <= l1 || !l2) return [a.x + d, a.y];
    const f = (d - l1) / l2; return [mx + (b.x - mx) * f, a.y + (b.y - a.y) * f];
  }
  function metroColor(li) {
    const c = H.colors || {}, pal = [H.accent(), c.b || '#ff5fa2', '#30d158', '#64d2ff', '#ffd60a', '#bf5af2'];
    return pal[li % pal.length];
  }
  function metroDraw(p, idx, line, changed, now, dt) {
    const [x, W, Hh] = fitCanvas(q('#mt-fx'));
    metroLayout(x);
    x.clearRect(0, 0, W, Hh);
    const S = mt.st;
    if (!S.length) { x.fillStyle = 'rgba(255,255,255,.6)'; x.font = '600 22px system-ui'; x.textAlign = 'center'; x.fillText(emptyText(), W / 2, Hh / 2); return; }
    let i = wordAt(p); if (i === -2) { const W2 = wordList(); i = 0; for (let k = 0; k < W2.length; k++) if (W2[k].t <= p) i = k; }
    const cur = S[Math.max(0, i)], nxt = S[Math.max(0, i) + 1];
    const pr = i < 0 ? 0 : nxt ? Math.min(1, Math.max(0, (p - cur.t) / Math.max(1, nxt.t - cur.t))) : 1;
    let hx = cur.x, hy = cur.y;
    if (i < 0) hx = cur.x - 60;
    else if (nxt) [hx, hy] = alongTrack(cur, nxt, pr);
    if (mt.cx === null) { mt.cx = hx; mt.cy = hy; }
    spring(mt, 'c', hx, hy, Math.min(dt, .05), 30, 11);
    const ox = W * .42 - mt.cx, oy = Hh * .52 - mt.cy;
    const vis = (s) => s.x + ox > -200 && s.x + ox < W + 200;
    // the track: behind the train in each line's colour, ahead of it pale
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (let k = 1; k < S.length; k++) {
      const a = S[k - 1], b = S[k];
      if (!vis(a) && !vis(b)) continue;
      const passed = k <= i, half = k === i + 1;
      const draw = (x0, y0, x1, y1, done) => {
        x.save(); x.lineWidth = done ? 7 : 5; x.strokeStyle = done ? metroColor(b.li) : 'rgba(255,255,255,.28)';
        if (done) { x.shadowColor = metroColor(b.li); x.shadowBlur = 14; }
        x.beginPath(); x.moveTo(x0 + ox, y0 + oy);
        if (a.y !== b.y) { const mx = x1 - Math.abs(y1 - y0); x.lineTo(Math.max(x0, mx) + ox, y0 + oy); } // a 45° bend into the new level
        x.lineTo(x1 + ox, y1 + oy); x.stroke(); x.restore();
      };
      if (half) { draw(a.x, a.y, b.x, b.y, false); x.save(); x.beginPath(); x.rect(0, 0, hx + ox, Hh); x.clip(); draw(a.x, a.y, b.x, b.y, true); x.restore(); }
      else draw(a.x, a.y, b.x, b.y, passed);
    }
    // stations and names
    x.textAlign = 'center'; x.textBaseline = 'top';
    S.forEach((s, k) => {
      if (!vis(s)) return;
      const sx = s.x + ox, sy = s.y + oy, isCur = k === i, done = k < i;
      x.save();
      if (isCur) { x.shadowColor = '#fff'; x.shadowBlur = 24 + (H.beat || 0) * 20; }
      x.fillStyle = isCur ? '#fff' : '#0c0c12'; x.strokeStyle = done || isCur ? '#fff' : 'rgba(255,255,255,.55)'; x.lineWidth = 3;
      x.beginPath(); x.arc(sx, sy, isCur ? 11 : 7.5, 0, Math.PI * 2); x.fill(); x.stroke(); x.restore();
      const up = k % 2 === 1;
      x.font = `${isCur ? 800 : 600} ${Math.round((isCur ? 22 : 17) * scale())}px system-ui, "Segoe UI", sans-serif`;
      x.fillStyle = isCur ? '#fff' : done ? 'rgba(255,255,255,.78)' : 'rgba(255,255,255,.42)';
      x.textBaseline = up ? 'bottom' : 'top';
      x.fillText(s.w, sx, sy + (up ? -20 : 20));
    });
    // the train
    if (i >= 0) {
      const g = x.createRadialGradient(hx + ox, hy + oy, 0, hx + ox, hy + oy, 30);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.3, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(hx + ox, hy + oy, 30, 0, Math.PI * 2); x.fill();
    }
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
  const cl = { i: -9, streak: [] };
  function cloudDraw(p, idx, line, changed, now, dt) {
    const i = wordAt(p), box = q('#cl-box'), v = q('#v-cloud');
    if (i !== cl.i) {
      cl.i = i;
      const [W, Hh] = viewSize(v), cur = wordList()[i];
      for (const el of box.querySelectorAll('.clw:not(.fly)')) {
        const dx = (Math.random() - .5) * W * .32, dy = -Hh * (.18 + Math.random() * .16), sc = .3 + Math.random() * .12;
        el.classList.add('fly'); el.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${sc})`;
        setTimeout(() => el.remove(), 1700);
      }
      const el = document.createElement('div'); el.className = 'clw in';
      if (!cur) { el.innerHTML = `<span class="msg">${escH(emptyText())}</span>`; el.style.fontSize = '22px'; }
      else { el.textContent = cur.w; el.style.fontSize = bigSize(cur.w, v, .82) + 'px'; }
      box.appendChild(el);
      while (box.children.length > 8) box.firstChild.remove();
    }
    const [x, W, Hh] = fitCanvas(q('#cl-fx'));
    if (cl.streak.length < 26) cl.streak.push({ x: Math.random() * W, y: Math.random() * Hh, vx: .25 + Math.random() * .6, vy: -.1 - Math.random() * .25, l: 12 + Math.random() * 30, life: 0, max: 240 + Math.random() * 300 });
    x.clearRect(0, 0, W, Hh); x.lineCap = 'round'; x.lineWidth = 1.2;
    const sp = 1 + (H.s.playing ? (H.level || 0) * 2 : 0);
    for (const s of cl.streak) {
      s.x += s.vx * sp; s.y += s.vy * sp; s.life++;
      const a = Math.max(0, Math.min(1, s.life / 60, (s.max - s.life) / 60) * .55);
      x.strokeStyle = `rgba(255,255,255,${a})`; x.beginPath(); x.moveTo(s.x, s.y); x.lineTo(s.x - s.vx * s.l, s.y - s.vy * s.l); x.stroke();
    }
    cl.streak = cl.streak.filter(s => s.life < s.max && s.x < W + 40 && s.y > -40);
  }

  // =================== drag a record to scrub ===================
  // One full turn of the record = 6 seconds of the song. Backwards rewinds, forwards skips ahead; it seeks when you let go.
  const MS_PER_TURN = 6000;
  const scrub = { active: false };
  function attachScrub(el, { getAngle, setAngle }) {
    let a0 = 0, last = 0, total = 0, start = 0, base = 0;
    const tip = q('#hv-scrub');
    const ang = (e) => { const r = el.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI; };
    const target = () => { const t = H.s.track, dur = (t && t.dur) || Infinity; return Math.max(0, Math.min(dur - 500, start + total / 360 * MS_PER_TURN)); };
    el.addEventListener('pointerdown', (e) => {
      if (!H.s.track || e.button !== 0) return;
      try { el.setPointerCapture(e.pointerId); } catch { }
      scrub.active = true; last = ang(e); total = 0; start = H.rawPos(); base = getAngle();
      tip.textContent = H.fmt(start); tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; tip.classList.add('show');
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      if (!scrub.active) return;
      const a = ang(e); let d = a - last; if (d > 180) d -= 360; if (d < -180) d += 360; last = a; total += d;
      setAngle(base + total);
      const t = target(), diff = t - start;
      tip.textContent = `${H.fmt(t)}   ${diff >= 0 ? '+' : '−'}${Math.round(Math.abs(diff) / 1000)}s`;
      tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px';
    });
    const end = () => {
      if (!scrub.active) return; scrub.active = false; tip.classList.remove('show');
      if (Math.abs(total) > 4) window.halo.cmd('seek ' + Math.round(target()));
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }

  // =================== Vinyl ===================
  const vy = { angle: 0, li: -9, hintAt: 0 };
  attachScrub(q('#vy-disc'), { getAngle: () => vy.angle, setAngle: (a) => { vy.angle = a; q('#vy-spin').style.transform = `rotate(${a}deg)`; } });
  function vinylDraw(p, idx, line, changed, now, dt) {
    document.documentElement.style.setProperty('--ts', scale());
    const t = H.s.track;
    if (!scrub.active) { if (H.s.playing) vy.angle = (vy.angle + dt * 200) % 360; q('#vy-spin').style.transform = `rotate(${vy.angle}deg)`; }
    const ln = q('#vy-line');
    if (changed || vy.li !== idx) { vy.li = idx; ln.innerHTML = line && !line.gap ? lineWords(line) : `<span class="msg">${escH(line && line.gap ? '♪' : emptyText())}</span>`; if (line && !line.gap) enter(ln); }
    fill(ln, line, p);
    q('#vy-time').textContent = t && t.dur ? `${H.fmt(H.rawPos())} / ${H.fmt(t.dur)}` : '';
  }

  // =================== Fade ===================
  const fd = { li: -9 };
  function fadeDraw(p, idx, line, changed) {
    document.documentElement.style.setProperty('--ts', scale());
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
  function reset() { cm.li = po.li = vy.li = fd.li = -9; sk.i = cl.i = -9; mt.sig = ''; mt.cx = null; cm.sx = null; }
  return { views, reset, attachScrub, scrub };
})();
