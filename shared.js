// Shared renderer helpers: playback clock, lyric lookup, album colours.
const H = {
  s: { track: null, playing: false, basePos: 0, baseAt: 0, lyrics: { status: 'none', lines: [] }, settings: {} },
  colors: { a: '#8a5cff', b: '#ff5fa2', bg: '#120a1f', text: '#ffffff' },
  listeners: [],
  coverKey: null,

  async init() {
    window.halo.onState((s) => this.update(s));
    window.halo.onSettings((st) => { this.s.settings = st; this.emit(); });
    this.update(await window.halo.getState());
  },
  update(s) {
    this.s = s;
    const cover = s.track && s.track.cover;
    if (cover && cover !== this.coverKey) { this.coverKey = cover; this.extractColors(cover); }
    this.emit();
  },
  on(fn) { this.listeners.push(fn); },
  emit() { for (const fn of this.listeners) fn(this.s); },

  // Real playback position (for progress bars).
  rawPos() {
    const { playing, basePos, baseAt, track } = this.s;
    let p = playing ? basePos + (Date.now() - baseAt) : basePos;
    if (track && track.dur) p = Math.min(p, track.dur);
    return Math.max(0, p);
  },
  // The Delay for the sound output in use (each output keeps its own; one never set uses the Delay for all songs)
  delayFor(st, device) {
    const d = device && st.deviceOffsets ? st.deviceOffsets[device] : undefined;
    return d != null ? d : (st.globalOffset || 0);
  },
  // The timing Halo learned from your nudges for this player on this sound output (see learnSongEnd in main.js)
  learnedFor(st, app, device) {
    if (st.learnTiming === false) return 0;
    const e = (st.timingLearn || {})[(app || '') + (device ? ' · ' + device : '')];
    return (e && e.v) || 0;
  },
  // Your per-song timing fix ([ / ] keys), what Halo learned, and the Delay, in ms. Positive = lyrics show sooner.
  // A song with its own fix keeps the learned amount from when you made it, so it stays where you put it.
  offset() {
    const t = this.s.track, st = this.s.settings || {}, own = (t && st.offsets && st.offsets[t.key]) || 0;
    const learned = !t ? 0 : own ? ((st.offsetBase || {})[t.key] || 0) : H.learnedFor(st, t.app, this.s.device);
    return own + learned + H.delayFor(st, this.s.device);
  },
  // Position used for lyrics (includes the timing fix).
  pos() { return Math.max(0, this.rawPos() + this.offset()); },
  lines() { return (this.s.lyrics && this.s.lyrics.lines) || []; },
  lineIndex(p = this.pos()) {
    const L = this.lines();
    let lo = 0, hi = L.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (L[m].t <= p) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  },
  // 0..1 progress of a word at time p
  wordProgress(w, p = this.pos()) {
    if (p <= w.t) return 0;
    if (p >= w.end) return 1;
    return (p - w.t) / Math.max(1, w.end - w.t);
  },
  accent() {
    const c = this.s.settings && this.s.settings.color;
    return (!c || c === 'album') ? this.colors.a : c === 'album2' ? this.colors.b : c;
  },
  // Is a colour light (so text on it should be black)? Takes #rgb, #rrggbb or rgb(...).
  isLight(c) {
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c).trim()), r, g, b;
    if (m) { let h = m[1]; if (h.length === 3) h = h.replace(/./g, x => x + x); [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
    else if ((m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(String(c)))) [r, g, b] = [m[1], m[2], m[3]].map(Number);
    else return true;
    return 0.299 * r + 0.587 * g + 0.114 * b > 150;
  },
  // Lyric colours (Settings → Lyrics): sung colour (--accent), the colour of words not sung yet (--unsung),
  // and an optional glow (html.lglow). Pages call this every frame; it only writes when something changed.
  paint() {
    const st = this.s.settings || {}, a = this.accent(), u = st.lyricUnsung || 'dim';
    const un = u === 'dim' ? 'rgba(255,255,255,.35)' : u === 'tint' ? 'color-mix(in srgb, var(--accent) 45%, rgba(255,255,255,.28))'
      : `color-mix(in srgb, ${u} 75%, transparent)`;
    const sig = a + '|' + un + '|' + !!st.lyricGlow;
    if (sig === this._painted) return;
    this._painted = sig;
    const r = document.documentElement;
    r.style.setProperty('--accent', a); r.style.setProperty('--unsung', un);
    r.style.setProperty('--on-accent', this.isLight(a) ? '#000' : '#fff');
    r.classList.toggle('lglow', !!st.lyricGlow);
  },
  lyricMessage() {
    const st = this.s.lyrics && this.s.lyrics.status;
    if (!this.s.track) return 'Play something in Spotify or Apple Music';
    if (st === 'loading') return 'Finding lyrics…';
    if (st === 'missing') return 'No synced lyrics for this song';
    if (st === 'instrumental') return 'Instrumental ♪';
    if (st === 'error') return 'Couldn’t reach the lyrics library';
    return '';
  },
  fmt(ms) { ms = Math.max(0, ms || 0); const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; },

  extractColors(src) {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = 40;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, 40, 40);
      const d = x.getImageData(0, 0, 40, 40).data;
      let sum = [0, 0, 0], n = 0; const vivid = [];
      for (let i = 0; i < d.length; i += 4) {
        const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
        sum[0] += r; sum[1] += g; sum[2] += b; n++;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const sat = mx ? (mx - mn) / mx : 0, lum = (mx + mn) / 2;
        if (lum > 50 && lum < 235) vivid.push({ r, g, b, score: sat * (1 - Math.abs(lum - 150) / 150) });
      }
      vivid.sort((p, q) => q.score - p.score);
      const avg = sum.map(v => Math.round(v / n));
      const lift = ({ r, g, b }) => { // make sure the accent is bright enough to read on dark
        const mx = Math.max(r, g, b) || 1, k = Math.max(1, 200 / mx);
        return `rgb(${Math.min(255, r * k | 0)},${Math.min(255, g * k | 0)},${Math.min(255, b * k | 0)})`;
      };
      const a = vivid[0] || { r: avg[0], g: avg[1], b: avg[2] };
      const far = vivid.find(v => Math.abs(v.r - a.r) + Math.abs(v.g - a.g) + Math.abs(v.b - a.b) > 120) || vivid[Math.min(5, vivid.length - 1)] || a;
      this.colors = {
        a: lift(a), b: lift(far),
        bg: `rgb(${avg[0] * 0.35 | 0},${avg[1] * 0.35 | 0},${avg[2] * 0.35 | 0})`,
        text: '#ffffff',
      };
      document.documentElement.style.setProperty('--a', this.colors.a);
      document.documentElement.style.setProperty('--b', this.colors.b);
      document.documentElement.style.setProperty('--bg', this.colors.bg);
      this.emit();
    };
    img.src = src;
  },
};

// ---------------------------------------------------------------------------
// Liquid Glass: real refraction through an SVG displacement map used as a backdrop filter.
// Each glass element gets its own filter whose map matches its size and corner radius.
// The rim bends what's behind it (like the edge of a curved lens), the middle magnifies a little,
// and the red / green / blue channels bend by slightly different amounts (chromatic fringe).
// ---------------------------------------------------------------------------
Object.assign(H, {
  _glassMaps: new Map(),
  _glassId: 0,

  glassMap(w, h, r, bezel) {
    w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h));
    const key = `${w}x${h}x${Math.round(r)}x${Math.round(bezel)}`;
    if (this._glassMaps.has(key)) return this._glassMaps.get(key);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'), img = x.createImageData(w, h), d = img.data;
    r = Math.min(r, w / 2, h / 2);
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
      const X = px + .5 - w / 2, Y = py + .5 - h / 2;
      const qx = Math.abs(X) - (w / 2 - r), qy = Math.abs(Y) - (h / 2 - r);
      const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const sd = out + Math.min(Math.max(qx, qy), 0) - r;          // signed distance to the edge (<0 inside)
      let nx = 0, ny = 0;                                             // outward normal
      if (qx > 0 && qy > 0) { nx = qx / out * Math.sign(X); ny = qy / out * Math.sign(Y); }
      else if (qx > qy) nx = Math.sign(X); else ny = Math.sign(Y);
      const t = Math.min(1, Math.max(0, 1 + sd / bezel));             // 0 in the middle, 1 at the rim
      const rim = t * t * (3 - 2 * t);
      // rim: sample from further out (bends the outside in); middle: slight zoom toward the centre
      let dx = nx * rim * .5 - X / w * .12, dy = ny * rim * .5 - Y / h * .12;
      const i = (py * w + px) * 4;
      d[i] = 128 + dx * 255; d[i + 1] = 128 + dy * 255; d[i + 2] = 128; d[i + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    const url = c.toDataURL();
    this._glassMaps.set(key, url);
    return url;
  },

  // Turn an element into Liquid Glass. Call again (or use the returned update) when its size changes.
  glass(el, { radius, bezel = 26, strength = 70, blur = 1.5, tone = 'saturate(1.5) brightness(1.06)' } = {}) {
    if (!el._glassId) {
      el._glassId = 'lg' + (++this._glassId);
      const ns = 'http://www.w3.org/2000/svg';
      let svg = document.getElementById('lg-defs');
      if (!svg) { svg = document.createElementNS(ns, 'svg'); svg.id = 'lg-defs'; svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.style.position = 'absolute'; document.body.appendChild(svg); }
      const f = document.createElementNS(ns, 'filter');
      f.id = el._glassId; f.setAttribute('color-interpolation-filters', 'sRGB');
      f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', '100%'); f.setAttribute('height', '100%');
      f.innerHTML = `
        <feImage result="map" x="0" y="0" preserveAspectRatio="none"/>
        <feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G" result="dr"/>
        <feColorMatrix in="dr" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="r"/>
        <feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G" result="dg"/>
        <feColorMatrix in="dg" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="g"/>
        <feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G" result="db"/>
        <feColorMatrix in="db" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="b"/>
        <feBlend in="r" in2="g" mode="screen" result="rg"/>
        <feBlend in="rg" in2="b" mode="screen"/>`;
      svg.appendChild(f);
      el.classList.add('lg');
    }
    const f = document.getElementById(el._glassId);
    const w = el.offsetWidth, h = el.offsetHeight;
    if (!w || !h) return;
    const rad = radius != null ? radius : parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    const img = f.querySelector('feImage');
    img.setAttribute('width', w); img.setAttribute('height', h);
    img.setAttribute('href', this.glassMap(w, h, rad, Math.min(bezel, h / 2, w / 2)));
    const maps = f.querySelectorAll('feDisplacementMap');
    maps[0].setAttribute('scale', strength); maps[1].setAttribute('scale', strength * .92); maps[2].setAttribute('scale', strength * .84);
    el.style.backdropFilter = `url(#${el._glassId}) blur(${blur}px) ${tone}`;
  },
  glassOff(el) { el.style.backdropFilter = ''; el.classList.remove('lg'); },
});

// ---------------------------------------------------------------------------
// Moving background: soft blobs in the album's colours, drawn small and blurred by CSS.
// ---------------------------------------------------------------------------
Object.assign(H, {
  blobs(canvas) {
    const x = canvas.getContext('2d');
    canvas.width = 160; canvas.height = 90;
    const seeds = Array.from({ length: 6 }, (_, i) => ({ ph: i * 1.7, sx: .07 + i * .013, sy: .05 + i * .011, r: .35 + (i % 3) * .12 }));
    return (now) => {
      const W = canvas.width, Hh = canvas.height, t = now / 1000, lv = this.level || 0;
      x.globalCompositeOperation = 'source-over';
      x.fillStyle = this.colors.bg; x.fillRect(0, 0, W, Hh);
      x.globalCompositeOperation = 'lighter';
      seeds.forEach((s, i) => {
        const cx = W * (.5 + .42 * Math.sin(t * s.sx * 2 + s.ph)), cy = Hh * (.5 + .4 * Math.cos(t * s.sy * 2 + s.ph * 1.3));
        const rr = W * s.r * (1 + lv * .25);
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
        const col = i % 2 ? this.colors.b : this.colors.a;
        g.addColorStop(0, col.replace('rgb(', 'rgba(').replace(')', ',.55)'));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(0, 0, W, Hh);
      });
    };
  },
});

// ---------------------------------------------------------------------------
// Beat detection: listens to what the PC is playing (system audio loopback, stays on this PC)
// and exposes H.level (loudness 0..1), H.bass (0..1) and H.beat (a kick that decays).
// ---------------------------------------------------------------------------
Object.assign(H, {
  level: 0, bass: 0, beat: 0, bins: null, _beatOn: false,
  // See-through glass: a live, scaled-down picture of the screen behind this window.
  // draw(canvas, x, y, w, h) paints the part of the screen under the given screen rectangle (CSS px) into canvas.
  // Halo's own windows are left out of the capture by the main process, so the glass never shows itself.
  seeThrough({ maxWidth = 640, fps = 20 } = {}) {
    const video = document.createElement('video');
    video.muted = true; video.autoplay = true; video.playsInline = true;
    let stream = null, src = null, want = false, starting = false;
    const stop = () => { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; };
    const start = async () => {
      if (starting) return; starting = true;
      try {
        const s = await window.halo.glassSource();
        if (!s || !want) { stop(); src = null; return; }
        if (stream && src && src.id === s.id) { src = s; return; }
        stop(); src = s;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: {
          chromeMediaSource: 'desktop', chromeMediaSourceId: s.id, maxWidth, maxHeight: Math.round(maxWidth * s.height / s.width), maxFrameRate: fps } } });
        if (!want) { stop(); return; }
        video.srcObject = stream; video.play().catch(() => { });
      } catch (e) { console.warn('glass capture failed', e && e.message); stop(); }
      finally { starting = false; }
    };
    return {
      set(on) { if (on === want) return; want = on; on ? start() : stop(); },
      refresh() { if (want) start(); },          // after moving to another screen
      get live() { return !!stream && video.readyState >= 2; },
      draw(canvas, x, y, w, h) {
        if (!this.live || !src) return false;
        const k = video.currentTime + '|' + x + '|' + y + '|' + w + '|' + h + '|' + canvas.width;
        if (k === canvas._seeKey) return true; // nothing new on the screen behind
        canvas._seeKey = k;
        const kx = video.videoWidth / src.width, ky = video.videoHeight / src.height;
        // Keep the source area on the screen (slide it in at the edges; nobody sees the shift under the blur).
        const sw = Math.min(w * kx, video.videoWidth), sh = Math.min(h * ky, video.videoHeight);
        const sx = Math.max(0, Math.min((x - src.x) * kx, video.videoWidth - sw));
        const sy = Math.max(0, Math.min((y - src.y) * ky, video.videoHeight - sh));
        canvas.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        return true;
      },
    };
  },

  async startBeat() {
    if (this._beatOn) return; this._beatOn = true;
    try {
      // Windows desktop-audio loopback (Chromium needs a video track alongside; it's stopped right away).
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { mandatory: { chromeMediaSource: 'desktop' } },
        video: { mandatory: { chromeMediaSource: 'desktop', maxWidth: 16, maxHeight: 16, maxFrameRate: 1 } },
      });
      stream.getVideoTracks().forEach(t => t.stop());
      if (!stream.getAudioTracks().length) return;
      const ac = new AudioContext(), src = ac.createMediaStreamSource(stream), an = ac.createAnalyser();
      an.fftSize = 1024; an.smoothingTimeConstant = .6; src.connect(an);
      const buf = new Uint8Array(an.frequencyBinCount); this.bins = buf;
      let peak = .05, bassAvg = 0, last = 0;
      // Song starts: the sound coming back after a moment of silence. Apple Music's clock sometimes starts a song up to
      // a second behind its sound, so the moment the sound really starts is sent to Halo to line the lyrics up with.
      const wave = new Float32Array(an.fftSize); let typ = 0, quietSince = 0;
      const loop = () => {
        an.getByteFrequencyData(buf);
        an.getFloatTimeDomainData(wave);
        let e = 0; for (let i = 0; i < wave.length; i++) e += wave[i] * wave[i];
        e = Math.sqrt(e / wave.length);
        const tNow = Date.now();
        if (typ && e < typ * .1) { if (!quietSince) quietSince = tNow; }
        else {
          if (quietSince && tNow - quietSince > 150 && e > typ * .25 && window.halo && window.halo.soundOnset) window.halo.soundOnset(tNow - 10);
          if (e >= typ * .1) quietSince = 0;
        }
        if (e > typ * .1) typ = typ ? typ * .995 + e * .005 : e; // the usual loudness, from the sound itself
        let sum = 0, bass = 0;
        for (let i = 0; i < buf.length; i++) { const v = buf[i] / 255; sum += v * v; if (i < 12) bass += v; }
        const rms = Math.sqrt(sum / buf.length); bass /= 12;
        peak = Math.max(rms, peak * .995);
        this.level = this.level * .6 + Math.min(1, rms / peak) * .4;
        this.bass = bass;
        const now = performance.now();
        if (bass > bassAvg * 1.25 && bass > .35 && now - last > 180) { this.beat = 1; last = now; }
        bassAvg = bassAvg * .95 + bass * .05;
        this.beat *= .9;
        if (this._beatOn) requestAnimationFrame(loop);
      };
      loop();
    } catch (e) { console.warn('beat detection unavailable', e); this._beatOn = false; }
  },
});
