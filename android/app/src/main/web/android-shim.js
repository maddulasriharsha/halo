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
    const t = el.textContent, s = t.replace(/\s*\((G|Esc)\)/g, '').replace(/\s+·\s+[A-Z\-\[\]\\+ ]{1,3}(\s|$).*$/, '');
    if (s !== t) el.textContent = s;
  };
  document.addEventListener('DOMContentLoaded', () => {
    for (const id of ['x', 'flow-mode', 'lens-mode', 'toast']) {
      const el = document.getElementById(id);
      if (!el) continue;
      strip(el);
      new MutationObserver(() => strip(el)).observe(el, { childList: true, characterData: true, subtree: true });
    }
  });
})();
