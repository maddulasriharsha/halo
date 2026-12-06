// Side panel: round buttons and a volume slider in two columns (Settings → Side Panel).
// The same panel is used in the full-screen views, at the left edge of the desktop and on the Mac lock screen.
//   HaloPanel(root, where)   where = 'view' | 'desk' | 'lock'
// Always there: previous, play/pause, next, volume. The rest can be switched on and off in Settings:
//   shuffle (shuffle + repeat), timer (timer + sleep timer), output (sound output + Bluetooth), share (share + full screen)
// Needs shared.js (H) and, for sharing, share.js.
(function () {
  const P = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  const IC = {
    prev: P('M6 6h2v12H6zm3.5 6 8.5 6V6z'), next: P('M16 6h2v12h-2zM6 18l8.5-6L6 6z'),
    play: P('M8 5v14l11-7z'), pause: P('M6 5h4v14H6zm8 0h4v14h-4z'),
    shuffle: P('M10.6 9.2 5.4 4 4 5.4l5.2 5.2zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4zm.3 9.4-1.4 1.4 3.1 3.1L14.5 20H20v-5.5l-2 2z'),
    repeat: P('M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z'),
    timer: P('M9 2h6v2H9zm3 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm1 8.6V9h-2v6.4l4 2.3 1-1.7z'),
    sleep: P('M12.3 2A10 10 0 1 0 22 13.3 7.5 7.5 0 0 1 12.3 2z'),
    output: P('M12 3a9 9 0 0 0-9 9v7a2 2 0 0 0 2 2h2v-8H5v-1a7 7 0 0 1 14 0v1h-2v8h2a2 2 0 0 0 2-2v-7a9 9 0 0 0-9-9z'),
    bt: P('M17.7 7.7 12 2h-1v7.6L6.4 5 5 6.4l5.6 5.6L5 17.6 6.4 19l4.6-4.6V22h1l5.7-5.7-4.3-4.3zM13 5.8l1.9 1.9L13 9.6zm1.9 10.5L13 18.2v-3.8z'),
    share: P('M18 16a3 3 0 0 0-2.2 1l-7-4a3 3 0 0 0 0-2l7-4A3 3 0 1 0 15 5l-7 4a3 3 0 1 0 0 6l7 4a3 3 0 1 0 3-3z'),
    full: P('M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z'),
    views: P('M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z'),
    vol: P('M4 9h4l5-4v14l-5-4H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z'),
    mute: P('M4 9h4l5-4v14l-5-4H4zm12.6 3 2.4-2.4-1.4-1.4-2.4 2.4-2.4-2.4-1.4 1.4 2.4 2.4-2.4 2.4 1.4 1.4 2.4-2.4 2.4 2.4 1.4-1.4z'),
    back: P('M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z'),
  };
  const CSS = `
  .hp { display: flex; gap: 12px; padding: 12px; box-sizing: border-box; border-radius: 30px; position: relative; color: #fff;
    font-family: -apple-system, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; user-select: none; }
  /* no box behind it: only the glassy buttons float on whatever is underneath */
  .hp-col { display: flex; flex-direction: column; gap: 10px; align-items: center; }
  .hp-b { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; position: relative; flex: none;
    background: rgba(255,255,255,.13); backdrop-filter: blur(14px) saturate(1.4); box-shadow: inset 0 1px 0 rgba(255,255,255,.3), inset 0 0 0 1px rgba(255,255,255,.14), 0 3px 12px rgba(0,0,0,.18);
    transition: background .15s, transform .1s; }
  .hp-b svg { filter: drop-shadow(0 1px 2px rgba(0,0,0,.35)); }
  .hp-b:hover { background: rgba(255,255,255,.28); } .hp-b:active { transform: scale(.9); }
  .hp-b svg { width: 18px; height: 18px; fill: #fff; }
  .hp-b.big { width: 46px; height: 46px; background: rgba(255,255,255,.92); } .hp-b.big svg { width: 22px; height: 22px; fill: #111; }
  .hp-b.on { background: var(--accent, #fff); } .hp-b.on svg { fill: var(--on-accent, #000); }
  .hp-b .n { position: absolute; bottom: -2px; right: -4px; font-size: 9.5px; font-weight: 700; background: #fff; color: #000; border-radius: 7px; padding: 0 4px; line-height: 14px; font-variant-numeric: tabular-nums; }
  .hp-b .n:empty { display: none; }
  .hp-vol { position: relative; width: 40px; height: 150px; border-radius: 20px; overflow: hidden; cursor: ns-resize; touch-action: none; flex: none;
    background: rgba(255,255,255,.13); backdrop-filter: blur(14px) saturate(1.4); box-shadow: inset 0 1px 0 rgba(255,255,255,.3), inset 0 0 0 1px rgba(255,255,255,.14), 0 3px 12px rgba(0,0,0,.18); }
  .hp-vol b { position: absolute; left: 0; right: 0; bottom: 0; height: var(--v, 50%); background: rgba(255,255,255,.9); transition: height .08s; }
  .hp-vol .ic { position: absolute; left: 0; right: 0; bottom: 6px; height: 28px; display: grid; place-items: center; cursor: pointer; }
  .hp-vol .ic svg { width: 17px; height: 17px; fill: #fff; mix-blend-mode: difference; }
  /* the list that opens for the timers */
  .hp-menu { position: absolute; inset: 0; padding: 12px; box-sizing: border-box; display: none; flex-direction: column; gap: 7px; align-items: stretch; border-radius: 30px;
    background: rgba(10,10,14,.5); backdrop-filter: blur(18px) saturate(1.4); box-shadow: inset 0 0 0 1px rgba(255,255,255,.12); }
  .hp.menu .hp-menu { display: flex; }
  .hp.menu .hp-col { visibility: hidden; }
  .hp-menu .t { font-size: 11px; font-weight: 700; opacity: .6; text-align: center; margin: 2px 0 2px; letter-spacing: .04em; text-transform: uppercase; }
  .hp-menu button { border: 0; border-radius: 14px; background: rgba(255,255,255,.14); color: #fff; font: inherit; font-size: 12.5px; font-weight: 600; padding: 7px 4px; cursor: pointer; }
  .hp-menu button:hover { background: rgba(255,255,255,.26); }
  .hp-menu button.stop { background: rgba(255,69,58,.85); }
  .hp-menu button.bk { background: none; opacity: .7; }
  .hp-note { position: absolute; left: 50%; bottom: -30px; transform: translateX(-50%); white-space: nowrap; font-size: 11.5px; font-weight: 600;
    background: rgba(0,0,0,.75); padding: 4px 9px; border-radius: 9px; opacity: 0; transition: opacity .2s; pointer-events: none; }
  .hp-note.show { opacity: 1; }`;

  window.HaloPanel = function (root, where) {
    if (!document.getElementById('hp-css')) { const st = document.createElement('style'); st.id = 'hp-css'; st.textContent = CSS; document.head.appendChild(st); }
    const el = document.createElement('div'); el.className = 'hp'; root.appendChild(el);
    let sig = '', vol = 50, beforeMute = 40, dragging = false, lastSent = 0, menu = null, noteT = null;

    const items = () => { const s = H.s.settings || {}; return Array.isArray(s.panelItems) ? s.panelItems : ['shuffle', 'timer', 'output', 'share']; };
    function build() {
      const it = items(), has = (k) => it.includes(k) && !(where === 'lock' && (k === 'output' || k === 'share'));
      const a = [], b = [];
      if (has('shuffle')) a.push(`<div class="hp-b" data-c="shuffle" title="Shuffle">${IC.shuffle}</div>`);
      a.push(`<div class="hp-b" data-c="prev" title="Previous">${IC.prev}</div>`, `<div class="hp-b big" data-c="toggle" data-pp title="Play / pause"></div>`, `<div class="hp-b" data-c="next" title="Next">${IC.next}</div>`);
      if (has('shuffle')) a.push(`<div class="hp-b" data-c="repeat" title="Repeat">${IC.repeat}<span class="n" data-rp></span></div>`);
      if (has('timer')) a.push(`<div class="hp-b" data-m="timer" title="Timer">${IC.timer}<span class="n" data-tn></span></div>`, `<div class="hp-b" data-m="sleep" title="Sleep timer">${IC.sleep}<span class="n" data-sn></span></div>`);
      b.push(`<div class="hp-vol" data-vol title="Volume"><b></b><div class="ic" data-mute></div></div>`);
      if (has('output')) b.push(`<div class="hp-b" data-sys="sound" title="Sound output">${IC.output}</div>`, `<div class="hp-b" data-sys="bluetooth" title="Bluetooth">${IC.bt}</div>`);
      if (has('share')) b.push(`<div class="hp-b" data-share title="Share this lyric as a picture">${IC.share}</div>`,
        where === 'view' ? `<div class="hp-b" data-nextview title="Next view">${IC.views}</div>` : `<div class="hp-b" data-open title="Open full screen">${IC.full}</div>`);
      el.innerHTML = `<div class="hp-col">${a.join('')}</div><div class="hp-col">${b.join('')}</div><div class="hp-menu"></div><div class="hp-note"></div>`;
      el.classList.toggle('boxed', where !== 'lock');
      showVol(vol); paint(true);
      if (window.halo.cardSize) requestAnimationFrame(() => { const r = el.getBoundingClientRect(); window.halo.cardSize(Math.ceil(r.height), Math.ceil(r.width)); });
    }
    const note = (t) => { const n = el.querySelector('.hp-note'); if (!n) return; n.textContent = t; n.classList.add('show'); clearTimeout(noteT); noteT = setTimeout(() => n.classList.remove('show'), 1800); };

    // ---- volume ----
    function showVol(v) { vol = v; const s = el.querySelector('[data-vol]'); if (!s) return; s.style.setProperty('--v', v + '%'); s.querySelector('[data-mute]').innerHTML = v === 0 ? IC.mute : IC.vol; }
    function sendVol(v, force) { const now = Date.now(); if (force || now - lastSent > 60) { lastSent = now; window.halo.setVolume(v); } }
    const volAt = (y) => { const r = el.querySelector('[data-vol]').getBoundingClientRect(); return Math.round(Math.min(1, Math.max(0, (r.bottom - y) / r.height)) * 100); };
    el.addEventListener('pointerdown', (e) => {
      const s = e.target.closest('[data-vol]'); if (!s || e.target.closest('[data-mute]')) return;
      dragging = true; try { s.setPointerCapture(e.pointerId); } catch { } showVol(volAt(e.clientY)); sendVol(vol);
    });
    el.addEventListener('pointermove', (e) => { if (dragging) { showVol(volAt(e.clientY)); sendVol(vol); } });
    el.addEventListener('pointerup', () => { if (dragging) { dragging = false; sendVol(vol, true); } });
    if (window.halo.onVolume) window.halo.onVolume((v) => { if (!dragging && v) showVol(v.mute ? 0 : v.v); });

    // ---- timers: a little list opens in the panel ----
    function openMenu(kind) {
      menu = kind; const tm = H.s.timers || {}, m = el.querySelector('.hp-menu');
      const opts = kind === 'timer' ? [[5, '5 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour']] : [[15, '15 min'], [30, '30 min'], [60, '1 hour'], ['song', 'End of song']];
      const running = kind === 'timer' ? tm.timerEnd > Date.now() : tm.sleepEnd > Date.now() || tm.sleepSong;
      m.innerHTML = `<div class="t">${kind === 'timer' ? 'Timer' : 'Sleep'}</div>` + opts.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('')
        + (running ? `<button class="stop" data-v="0">Stop</button>` : '') + `<button class="bk" data-bk>${'Back'}</button>`;
      el.classList.add('menu');
    }
    function closeMenu() { menu = null; el.classList.remove('menu'); }

    el.addEventListener('click', (e) => {
      const t = e.target;
      if (el.classList.contains('menu')) {
        const btn = t.closest('.hp-menu button'); if (!btn) return;
        if (btn.dataset.bk === undefined) {
          const v = btn.dataset.v;
          if (menu === 'timer') { window.halo.timer(+v); note(+v ? `Timer: ${btn.textContent}` : 'Timer stopped'); }
          else { window.halo.sleep(v === 'song' ? 'song' : +v); note(v === '0' ? 'Sleep timer off' : `Sleep: ${btn.textContent}`); }
        }
        closeMenu(); return;
      }
      const c = t.closest('[data-c]'); if (c) { window.halo.cmd(c.dataset.c); return; }
      const m = t.closest('[data-m]'); if (m) { openMenu(m.dataset.m); return; }
      if (t.closest('[data-mute]')) { if (vol > 0) { beforeMute = vol; showVol(0); sendVol(0, true); } else { showVol(beforeMute || 40); sendVol(vol, true); } return; }
      const sy = t.closest('[data-sys]'); if (sy && window.halo.openSys) { window.halo.openSys(sy.dataset.sys); return; }
      if (t.closest('[data-share]') && window.haloShare) { note('Making the picture…'); window.haloShare(note); return; }
      if (t.closest('[data-open]')) { window.halo.openStage(); return; }
      if (t.closest('[data-nextview]') && window.nextView) window.nextView();
    });

    // ---- keep it up to date ----
    const left = (ms) => { const m = Math.ceil(ms / 60000); return m >= 60 ? Math.floor(m / 60) + 'h' : m + 'm'; };
    function paint(force) {
      const s = H.s, t = s.track || {}, tm = s.timers || {}, now = Date.now();
      const pp = el.querySelector('[data-pp]'); if (pp) { const h = s.playing ? IC.pause : IC.play; if (force || pp.dataset.st !== String(!!s.playing)) { pp.innerHTML = h; pp.dataset.st = String(!!s.playing); } }
      const sh = el.querySelector('[data-c="shuffle"]'); if (sh) sh.classList.toggle('on', !!t.shuffle);
      const rp = el.querySelector('[data-c="repeat"]'); if (rp) { rp.classList.toggle('on', t.repeat === 'List' || t.repeat === 'Track'); rp.querySelector('[data-rp]').textContent = t.repeat === 'Track' ? '1' : ''; }
      const tb = el.querySelector('[data-m="timer"]'); if (tb) { const on = tm.timerEnd > now; tb.classList.toggle('on', on); tb.querySelector('[data-tn]').textContent = on ? left(tm.timerEnd - now) : ''; }
      const sb = el.querySelector('[data-m="sleep"]'); if (sb) { const on = tm.sleepEnd > now || !!tm.sleepSong; sb.classList.toggle('on', on); sb.querySelector('[data-sn]').textContent = tm.sleepSong ? '♪' : on ? left(tm.sleepEnd - now) : ''; }
    }
    H.on((s) => {
      const k = items().join() + '|' + where;
      if (k !== sig) { sig = k; build(); }
      if (s.volume && !dragging) showVol(s.volume.mute ? 0 : s.volume.v);
      paint();
    });
    setInterval(() => paint(), 1000);
    if (H.s.settings) { sig = items().join() + '|' + where; build(); }
    return el;
  };
})();
