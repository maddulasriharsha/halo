// Stands in for the desktop app (Electron's preload.js) when the full-screen page runs inside the Android app.
// The page calls window.halo; the Android side is reached through window.HaloNative (see LyricsActivity.Bridge).
(function () {
  const N = window.HaloNative;
  const stateFns = [], settingsFns = [];
  let lastSettings = '';
  // the app pushes a fresh state whenever the song, playback, lyrics or settings change
  window.__haloState = (s) => {
    for (const fn of stateFns) fn(s);
    const st = JSON.stringify(s.settings || {});
    if (st !== lastSettings) { lastSettings = st; for (const fn of settingsFns) fn(s.settings); }
  };
  const none = async () => null, noop = () => {};
  window.halo = {
    platform: 'android',
    getState: async () => { const s = JSON.parse(N.getState()); lastSettings = JSON.stringify(s.settings || {}); return s; },
    onState: (fn) => stateFns.push(fn),
    onSettings: (fn) => settingsFns.push(fn),
    cmd: (c) => N.cmd(String(c)),
    setSetting: (k, v) => N.setSetting(String(k), JSON.stringify(v === undefined ? null : v)),
    setMode: (m) => N.setSetting('stageMode', JSON.stringify(m)),
    nudge: (d) => N.nudge(+d || 0),
    closeStage: () => N.close(),
    // desktop-only things: windows, wallpapers, screen pictures, sound from the PC
    stageWindow: noop, onStageWindowed: noop, bgImage: none, wordBg: none, wallpaper: none, glassSource: none,
    soundOnset: noop, shareImage: none, openSettings: noop, openShareFolder: noop,
  };
  // a phone has no keyboard: drop the shortcut hints, like "(G)" or "(Esc)", from buttons and messages
  const strip = (el) => {
    const t = el.textContent, s = t.replace(/\s*\((G|B|Esc)\)/g, '').replace(/\s+·\s+[A-Z\-\[\]\\+ ]{1,3}(\s|$).*$/, '');
    if (s !== t) el.textContent = s;
  };
  // ---------- changing the view: swipe left/right, or the Views button ----------
  // Glass is the Lens view with its liquid style; Lock is left out (it copies a computer's lock screen)
  const VIEWS = [['karaoke', 'Flow'], ['lens', 'Lens'], ['lens-liquid', 'Glass'], ['stars', 'Stars'], ['word', 'Spotlight'], ['terminal', 'Terminal'],
    ['turntable', 'Turntable'], ['sleeve', 'Sleeve'], ['poster', 'Poster'], ['metro', 'Metro'], ['stack', 'Stack'], ['cloud', 'Cloud'],
    ['vinyl', 'Vinyl'], ['fade', 'Fade'], ['comet', 'Comet', true]];
  const liquid = () => { try { return H.s.settings.lensStyle === 'liquid'; } catch (e) { return false; } };
  const current = () => (mode === 'lens' && liquid() ? 'lens-liquid' : mode);
  const nameOf = (id) => (VIEWS.find((v) => v[0] === id) || [id, id])[1];
  function pick(id, say) {
    if (id === 'lens' || id === 'lens-liquid') window.halo.setSetting('lensStyle', id === 'lens' ? 'focus' : 'liquid');
    setMode(id === 'lens-liquid' ? 'lens' : id); // the app remembers it, so lyrics open in this view next time
    if (id === 'lens-liquid') H.s.settings.lensStyle = 'liquid'; else if (id === 'lens') H.s.settings.lensStyle = 'focus';
    if (say) label(nameOf(id));
    markPicked();
  }
  let labelTimer;
  function label(t) {
    const l = document.getElementById('vlabel'); l.textContent = t; l.classList.add('show');
    clearTimeout(labelTimer); labelTimer = setTimeout(() => l.classList.remove('show'), 1100);
  }
  function step(d) {
    const i = Math.max(0, VIEWS.findIndex((v) => v[0] === current()));
    pick(VIEWS[(i + d + VIEWS.length) % VIEWS.length][0], true);
  }
  function markPicked() {
    const c = current();
    document.querySelectorAll('#vpick .vt').forEach((t) => t.classList.toggle('on', t.dataset.v === c));
  }
  function buildPicker() {
    const btn = document.createElement('div'); btn.id = 'vbtn';
    btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z"/></svg>Views';
    const sheet = document.createElement('div'); sheet.id = 'vpick';
    sheet.innerHTML = '<div class="vbox"><div class="vh">Views<span class="vx">✕</span></div><div class="vgrid">' +
      VIEWS.map(([id, n, beta]) => `<div class="vt" data-v="${id}">${n}${beta ? ' <b class="beta">Beta</b>' : ''}</div>`).join('') +
      '</div><div class="vhint">Or swipe left and right on the lyrics</div></div>';
    const lab = document.createElement('div'); lab.id = 'vlabel';
    document.body.append(btn, sheet, lab);
    btn.addEventListener('click', (e) => { e.stopPropagation(); markPicked(); sheet.classList.add('show'); });
    sheet.addEventListener('click', (e) => {
      const t = e.target.closest('.vt');
      if (t) pick(t.dataset.v, false);
      if (t || !e.target.closest('.vbox') || e.target.closest('.vx')) sheet.classList.remove('show');
    });
    for (const ev of ['pointerdown', 'touchstart']) sheet.addEventListener(ev, (e) => e.stopPropagation()); // don't let the view underneath react
  }
  // a quick sideways swipe changes the view; not while turning the record (Vinyl)
  let sw = null;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    sw = e.touches.length === 1 && !e.target.closest('#vpick, #vbtn, .seek, .prog, #ctl') && !document.body.classList.contains('scrubbing')
      ? { x: t.clientX, y: t.clientY, at: Date.now(), glass: current() === 'lens-liquid' } : null;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!sw) return;
    const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    // in Glass a finger also moves the glass, so there it takes a quicker, longer flick
    const quick = sw.glass ? 350 : 700, far = sw.glass ? 140 : 70;
    if (Date.now() - sw.at < quick && Math.abs(dx) > far && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
    sw = null;
  }, { passive: true });

  document.addEventListener('DOMContentLoaded', () => {
    try { const i = MODES.indexOf('lock'); if (i >= 0) MODES.splice(i, 1); } catch (e) { }
    buildPicker();
    for (const id of ['x', 'flow-mode', 'lens-mode', 'word-mode', 'toast']) {
      const el = document.getElementById(id);
      if (!el) continue;
      strip(el);
      new MutationObserver(() => strip(el)).observe(el, { childList: true, characterData: true, subtree: true });
    }
  });
})();
