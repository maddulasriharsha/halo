// Halo — now-playing island + word-by-word lyrics for Spotify / Apple Music on Windows.
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen, globalShortcut, powerMonitor, session, desktopCapturer, clipboard, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
const readline = require('readline');
const { parseLrc } = require('./lyrics');
const IS_MAC = process.platform === 'darwin';
const macMedia = IS_MAC ? require('./media-mac') : null;

if (process.env.HALO_USERDATA) app.setPath('userData', process.env.HALO_USERDATA); // dev only: tests beside a running Halo
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
process.on('uncaughtException', (e) => console.error('[halo] error:', e && e.stack || e));
process.on('unhandledRejection', (e) => console.error('[halo] error:', e && e.stack || e));

// ---------- settings ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const defaults = { island: true, idleLock: true, idleSeconds: 120, color: 'album', stageMode: 'karaoke', lockCover: true,
  lensStyle: 'focus', glassPanels: true, blobs: true, beat: true, textScale: 1, offsets: {},
  islandDisplay: null, stageDisplay: null, autoStart: false, realGlass: true, globalOffset: 0, deviceOffsets: {}, learnTiming: true, timingLearn: {}, offsetBase: {}, flowCard: true, glassSize: 1, lockWallpaper: false, wordBg: 'cover', wordBgFile: null, wordBgVer: 0, viewBg: 'auto', viewBgs: {}, panelNoBar: false,
  islandOpen: 'pause', islandShow: 'loaded', islandHover: 'peek', islandFavs: ['karaoke', 'word'], songPeek: false,
  lyricUnsung: 'dim', lyricGlow: false, panelDesk: false, panelViews: false, panelItems: ['shuffle', 'timer', 'output', 'share'], edgeLight: 'off', edgeColor: 'lyric', glowStrength: 1, lineAnim: 'bounce', tourSeen: false, tips: true, tipNext: 0, tipAt: 0, glassHover: false, escAction: 'twice',
  controlBar: 'hover', lyricsExtra: 'off', translateTo: 'en', shareFormat: 'story', shareCopy: true,
  widget: false, widgetTop: false, widgetPos: null, volumeHud: true, batteryAlert: true, islandTimer: true,
  sleepFade: true, sleepMinutes: 30,
  islandStyle: 'pill', tabY: null, dockX: null, actDownloads: true, actShots: true, actClipboard: false, actCamMic: true, actDevices: true, actNetwork: true,
  calUrl: '', shelf: true, shelfFiles: [], focusMins: 25, breakMins: 5, autoUpdate: IS_MAC ? 'notify' : 'auto' };
if (IS_MAC) Object.assign(defaults, { beat: false, lockCover: false, lockWallpaper: true, notchIsland: true, idleLock: false, lockWidget: true, lockStyle: 'card', lockStrip: false });
let settings = { ...defaults };
function loadSettings() {
  try { settings = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { }
  if (IS_MAC) settings.beat = false; // listening to the Mac's own sound needs a newer macOS capture API
  settings.idleLock = false; // Halo never opens a lock view by itself (Windows: only Win+L locks; Mac: the real lock screen has the player)
  if (IS_MAC && settings.stageMode === 'lock') settings.stageMode = 'karaoke';
}
function saveSettings() { try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch { } broadcast('settings', settings); }

// ---------- see-through glass ----------
// Halo draws a blurred live picture of the screen behind its windows. For that, its own windows must be
// left out of screen capture (Windows' "exclude from capture"), or the glass would show itself.
let setAffinity = null;
if (!IS_MAC) try {
  const koffi = require('koffi');
  const fn = koffi.load('user32.dll').func('bool __stdcall SetWindowDisplayAffinity(void *hwnd, uint32_t aff)');
  setAffinity = (win, on) => { try { fn(koffi.decode(win.getNativeWindowHandle(), 'void *'), on ? 0x11 : 0); } catch { } };
} catch (e) { console.error('[glass] unavailable:', e.message); }
const glassAvailable = IS_MAC || !!setAffinity;
const realGlass = () => glassAvailable && settings.realGlass !== false;
function applyAffinity(win) {
  if (IS_MAC) { if (win && !win.isDestroyed() && win === stage) win.setVibrancy(realGlass() ? 'fullscreen-ui' : null); return; }
  if (!setAffinity || !win || win.isDestroyed()) return;
  // Electron resets it when a window is shown, so set it after showing.
  setTimeout(() => { if (!win.isDestroyed()) setAffinity(win, realGlass()); }, 250);
}
function watchAffinity(win) { win.on('show', () => applyAffinity(win)); }
// The desktop wallpaper, for the Lock view background (Mac: like the real lock screen).
const wallFile = path.join(require('os').tmpdir(), 'halo-wall.jpg');
async function getWallpaper() {
  try {
    let file;
    if (IS_MAC) {
      const run = (cmd, args) => new Promise((res) => require('child_process').execFile(cmd, args, { timeout: 8000 }, (err, out) => res(err ? null : String(out).trim())));
      const pic = await run('osascript', ['-e', 'tell application "System Events" to get picture of current desktop']);
      if (!pic || !fs.existsSync(pic)) return null;
      // sips (built into macOS) turns HEIC / dynamic wallpapers into a plain JPEG Chromium can show
      if (await run('sips', ['-s', 'format', 'jpeg', '-Z', '2560', pic, '--out', wallFile]) === null) return null;
      file = wallFile;
    } else file = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');
    const b = fs.readFileSync(file);
    const mime = b[0] === 0x89 ? 'image/png' : b[0] === 0x42 && b[1] === 0x4d ? 'image/bmp' : 'image/jpeg';
    return `data:${mime};base64,` + b.toString('base64');
  } catch { return null; }
}
ipcMain.handle('wallpaper', () => getWallpaper());
const imageData = (file) => {
  const b = fs.readFileSync(file), ext = path.extname(file).slice(1).toLowerCase();
  const mime = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }[ext] || 'image/jpeg';
  return `data:${mime};base64,` + b.toString('base64');
};
// Spotlight's background: the desktop wallpaper or a picture the user picked (copied into Halo's folder).
ipcMain.handle('word-bg', async () => {
  try {
    if (settings.wordBg === 'desktop') return await getWallpaper();
    if (settings.wordBg === 'custom' && settings.wordBgFile && fs.existsSync(settings.wordBgFile)) return imageData(settings.wordBgFile);
  } catch { }
  return null;
});
// the other views' background (Settings → Full Screen → Background): the wallpaper or the same picture of yours
ipcMain.handle('bg-image', async (_, kind) => {
  try {
    if (kind === 'desktop') return await getWallpaper();
    if (kind === 'custom' && settings.wordBgFile && fs.existsSync(settings.wordBgFile)) return imageData(settings.wordBgFile);
  } catch { }
  return null;
});
ipcMain.handle('pick-word-bg', async (e, forViews) => {
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Choose a background for Spotlight',
    properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return false;
  const src = r.filePaths[0], dest = path.join(app.getPath('userData'), 'spotlight-bg' + path.extname(src).toLowerCase());
  for (const old of fs.readdirSync(app.getPath('userData'))) if (old.startsWith('spotlight-bg')) try { fs.unlinkSync(path.join(app.getPath('userData'), old)); } catch { }
  fs.copyFileSync(src, dest);
  settings.wordBgFile = dest; settings.wordBgVer = Date.now();
  if (forViews) { settings.viewBgs = {}; applySetting('viewBg', 'custom'); } else applySetting('wordBg', 'custom');
  pushAll();
  return true;
});

ipcMain.handle('glass-source', async (e) => {
  if (!realGlass()) return null;
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return null;
  const d = screen.getDisplayMatching(win.getBounds());
  const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const src = srcs.find(x => x.display_id === String(d.id)) || srcs[0];
  return src ? { id: src.id, x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height } : null;
});

// ---------- playback state ----------
let track = null;          // { key, title, artist, album, dur, app, cover }
let playing = false;
let basePos = 0, baseAt = 0; // position (ms) at wall-clock time baseAt
let lyrics = { status: 'none', lines: [] };
let outDevice = '';     // the sound output in use (Windows), e.g. "Headphones (Buds Z2)": each one keeps its own Delay
const lyricCache = new Map();

function currentPos() { return playing ? basePos + (Date.now() - baseAt) : basePos; }

function cleanMeta(s) {
  let title = s.title || '', artist = s.artist || '', album = s.album || '';
  // Apple Music for Windows reports "Artist — Album" in the artist field.
  if (artist.includes(' — ')) {
    const i = artist.indexOf(' — ');
    if (!album) album = artist.slice(i + 3).replace(/\s+-\s+(Single|EP)$/i, '');
    artist = artist.slice(0, i);
  }
  return { title, artist, album };
}

let testFreeze = false; // dev screenshots only
function handleState(s) {
  if (testFreeze) return;
  if (s.type === 'none') {
    if (track) { track = null; playing = false; lyrics = { status: 'none', lines: [] }; pushAll(); }
    return;
  }
  if (s.type === 'vol') { onVolume(s); return; }
  if (s.type === 'dev') { if (s.name && s.name !== outDevice) { outDevice = s.name; pushAll(); } if (acts) acts.onDevice(s); return; }
  if (s.type === 'lockimg') { console.log('[lock screen]', s.ok ? 'set' : 'failed', s.error || ''); return; }
  if (s.type !== 'state' || !s.title) return;
  const meta = cleanMeta(s);
  const key = `${meta.title}|${meta.artist}`;
  const isPlaying = s.status === 'Playing';
  let changed = false;

  if (sleepSong && track && track.key === sleepSong && track.key !== key) { // sleep timer "end of this song"
    sleepSong = null; setTimeout(() => { if (playing) sendCmd('toggle'); }, 400); buildMenu();
  }
  let newSong = false;
  if (!track || track.key !== key) {
    if (track) try { learnSongEnd(track, currentPos()); } catch (e) { console.error('[timing]', e.message); }
    track = { key, ...meta, dur: s.dur, app: /spotify/i.test(s.app) ? 'Spotify' : 'Apple Music', cover: null };
    track.learnCtx = timingCtx(track); track.learnApplied = learnedFor(track.learnCtx);
    changed = true; newSong = true;
    songFix.at = Date.now(); songFix.shift = 0; songFix.first = true; songFix.oldUpd = lastUpd;
    fetchLyrics(track);
  }
  if (s.cover) { track.cover = s.cover; changed = true; }
  if (s.dur && s.dur !== track.dur) { const late = !track.dur && !newSong; track.dur = s.dur; changed = true; if (late) { const t = track; setTimeout(() => lengthCheck(t), 500); } }
  if (s.shuffle !== undefined && (s.shuffle !== track.shuffle || s.repeat !== track.repeat)) { track.shuffle = !!s.shuffle; track.repeat = s.repeat || 'None'; changed = true; }

  const now = Date.now();
  let target;
  if (isPlaying && s.upd > 0 && now - s.upd < 6 * 3600e3) {
    // only a new song or play/pause starts the clock over: the cover or length arriving a moment later must not
    // throw away what earlier reports have already pinned down
    if (!newSong && isPlaying !== playing) songFix.first = false; // after a pause the sound's start says nothing new
    // a new song's first reports can still carry the last song's position (seen: 0:57 for 8 s, sent again and
    // again): a report from before the song changed is ignored, and the song runs on from 0:00
    if (s.pos > 3000 && s.upd === songFix.oldUpd) { sync.reset = true; target = newSong ? 0 : currentPos(); }
    else { const est = clockEstimate(s, newSong || isPlaying !== playing); target = now + est + soundShift(est); }
  } else {
    sync.reset = true;
    target = s.pos;
  }
  lastUpd = s.upd;
  if (track.dur) target = Math.min(target, track.dur);
  const drift = Math.abs(target - currentPos());
  if (changed || isPlaying !== playing || drift > 40) {
    playing = isPlaying; basePos = target; baseAt = now;
    changed = true;
  }
  if (changed) pushAll();
}

// Works out the real song position. The app reports "position P at time U", so the song
// clock is offset C = P - U from the PC clock. Apple Music only reports whole seconds
// (P is rounded down), so one report only says C is somewhere in [P-U, P-U+1000).
// Keeping the highest lower bound across reports narrows that to a few ms within seconds.
// While a song is still loading, Apple Music reports "0:00" again and again as time goes by. Those reports say
// nothing about when the song really starts (they would make the lyrics run up to a second early), so a report
// whose position hasn't moved since the last one, although the app's clock has, is left out.
const sync = { reset: true, lo: 0, hi: 0, est: 0, lastPos: -1, lastUpd: 0 };
// Apple Music's clock sometimes starts a song up to a second behind its sound (measured: 0 to 0.8 s, different every
// song, and it stays that way for the whole song). The beat listener reports when the sound comes back after silence;
// if that is before the moment Apple Music says the song began, the sound is right (a song can't be heard before it
// starts), so the clock is moved forward by the difference, for the rest of the song.
const onsets = [];
const songFix = { at: 0, shift: 0, first: true, oldUpd: -1 };
let lastUpd = -1; // the timestamp on the last report, of whichever song
function soundShift(est) {
  const y = onsets.find(t => t > songFix.at - 1500 && t < songFix.at + 12000);
  if (songFix.first && y) { const d = -y - est; songFix.shift = d > 60 && d < 1200 ? d : 0; if (process.env.HALO_DEBUG_SYNC) console.log('[sync] apple 0:00', new Date(-est).toISOString().slice(17, 23), 'sound', new Date(y).toISOString().slice(17, 23), 'shift', Math.round(songFix.shift)); }
  return songFix.shift;
}
function clockEstimate(s, fresh) {
  const stuck = !fresh && s.pos === sync.lastPos && s.upd - sync.lastUpd > 400;
  if (s.upd !== sync.lastUpd || fresh) { sync.lastPos = s.pos; sync.lastUpd = s.upd; }
  if (stuck) { if (s.pos === 0) sync.reset = true; return sync.est; }
  const lower = s.pos - s.upd;
  const quant = s.pos % 1000 === 0 ? 1000 : 0; // whole seconds = rounded down
  const width = quant;
  const far = Math.abs(lower - sync.est) > 1500; // seek or skip
  if (fresh || sync.reset || far) {
    sync.reset = false; sync.lo = lower; sync.hi = lower + width;
  } else if (quant) {
    const lo = Math.max(sync.lo, lower), hi = Math.min(sync.hi, lower + width);
    if (lo <= hi + 30) { sync.lo = lo; sync.hi = Math.max(lo, hi); }
    else { sync.lo = lower; sync.hi = lower + width; } // the app's clock slipped: start over
  } else {
    sync.lo += (lower - sync.lo) * 0.3; sync.hi = sync.lo; // exact positions: just smooth jitter
  }
  sync.est = (sync.lo + sync.hi) / 2; // middle of what's still possible
  if (s.pos === 0) sync.reset = true; // "0:00" may be a loading report: the first moving one starts the clock afresh
  return sync.est;
}

function payload() {
  return { track, playing, basePos, baseAt, lyrics: viewLyrics(), settings, timers: { timerEnd, timerMins, sleepEnd, sleepSong: !!sleepSong, focus }, update: updateInfo, volume, device: outDevice };
}

// ---------- volume, timer, sleep timer ----------
let volume = null, fading = false;
let timerEnd = 0, timerMins = 0, timerHandle = null, sleepEnd = 0, sleepSong = null, sleepHandle = null;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
function islandEvent(e) { if (island && !island.isDestroyed()) island.webContents.send('island-event', e); }
function onVolume(s) {
  const first = volume === null;
  volume = { v: s.v, mute: !!s.mute };
  if (!first && !fading && settings.volumeHud !== false) islandEvent({ kind: 'volume', v: s.v, mute: !!s.mute });
  broadcast('volume', volume);
}
ipcMain.on('set-volume', (_, v) => { v = Math.max(0, Math.min(100, Math.round(+v || 0))); setVolume(v); volume = { v, mute: false }; broadcast('volume', volume); });
function setVolume(v) { if (IS_MAC) macMedia.setVolume(v); else if (helper && helper.stdin.writable) helper.stdin.write('vol ' + Math.round(v) + '\n'); }
function startTimer(min) {
  clearTimeout(timerHandle); timerEnd = 0;
  if (min > 0) { timerMins = min; timerEnd = Date.now() + min * 60000; timerHandle = setTimeout(timerDone, min * 60000); }
  pushAll(); buildMenu();
}
function timerDone() {
  timerEnd = 0; pushAll(); buildMenu();
  islandEvent({ kind: 'timer-done', mins: timerMins });
  if (Notification.isSupported()) new Notification({ title: 'Timer done', body: `Your ${timerMins} minute timer is over.` }).show();
}
function startSleep(v) {
  clearTimeout(sleepHandle); sleepEnd = 0; sleepSong = null;
  if (v === 'song') sleepSong = track && track.key;
  else if (+v > 0) { sleepEnd = Date.now() + v * 60000; sleepHandle = setTimeout(sleepNow, v * 60000); settings.sleepMinutes = +v; saveSettings(); }
  pushAll(); buildMenu();
}
async function sleepNow() {
  sleepEnd = 0; pushAll(); buildMenu();
  if (!playing) return;
  const start = volume && !volume.mute ? volume.v : null;
  if (settings.sleepFade !== false && start) { // fade the sound out over 20 seconds, pause, then put the volume back
    fading = true;
    for (let i = 1; i <= 20; i++) { setVolume(start * (1 - i / 20)); await wait(1000); }
  }
  if (playing) sendCmd('toggle');
  if (fading) { await wait(1500); setVolume(start); await wait(1500); fading = false; }
}
ipcMain.on('timer', (_, m) => startTimer(+m || 0));
ipcMain.on('sleep', (_, v) => startSleep(v === 'song' ? 'song' : +v || 0));

// ---------- focus timer: work for 25 minutes, then a 5 minute break (15 after every fourth), over and over ----------
let focus = null, focusHandle = null;
function startFocus(on) {
  clearTimeout(focusHandle); focus = null;
  if (on) focusPhase('focus', 1);
  pushAll(); buildMenu();
}
function focusPhase(phase, round) {
  const mins = phase === 'focus' ? +settings.focusMins || 25 : round % 4 === 0 ? 15 : +settings.breakMins || 5;
  focus = { phase, round, mins, end: Date.now() + mins * 60000 };
  focusHandle = setTimeout(() => {
    const next = phase === 'focus' ? 'break' : 'focus', r = phase === 'focus' ? round : round + 1;
    focusPhase(next, r); pushAll(); buildMenu();
    islandEvent({ kind: 'focus', phase: next, mins: focus.mins, round: r });
    if (Notification.isSupported()) new Notification({ title: next === 'break' ? 'Time for a break' : 'Back to focus', body: next === 'break' ? `Take ${focus.mins} minutes.` : `Round ${r}: ${focus.mins} minutes.` }).show();
  }, mins * 60000);
}
ipcMain.on('focus', (_, v) => startFocus(!!v));

// ---------- file shelf: drop files on the island to keep them handy, drag them out again later ----------
const shelfIcons = new Map();
async function shelfItems() {
  return Promise.all((settings.shelfFiles || []).map(async (p) => {
    let icon = shelfIcons.get(p);
    if (!icon) { try { icon = await app.getFileIcon(p, { size: 'normal' }); shelfIcons.set(p, icon); } catch { } }
    return { path: p, name: path.basename(p), icon: icon && !icon.isEmpty() ? icon.toDataURL() : '', ok: fs.existsSync(p) };
  }));
}
async function pushShelf() { islandEvent({ kind: 'shelf', items: settings.shelf === false ? [] : await shelfItems() }); }
ipcMain.on('shelf', async (e, a, x) => {
  if (a === 'open' || a === 'show') { const p = String(x || ''); if (p && fs.existsSync(p)) a === 'open' ? shell.openPath(p) : shell.showItemInFolder(p); return; }
  if (a === 'get') return pushShelf();
  if (a === 'drag') {
    const p = String(x || ''); if (!fs.existsSync(p)) return;
    let icon = shelfIcons.get(p); if (!icon || icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 32 });
    try { e.sender.startDrag({ file: p, icon }); } catch { }
    return;
  }
  let f = [...(settings.shelfFiles || [])];
  if (a === 'add' && Array.isArray(x)) { const add = x.filter(p => typeof p === 'string' && p && fs.existsSync(p)); f = [...f.filter(p => !add.includes(p)), ...add].slice(-12); }
  if (a === 'remove') f = f.filter(p => p !== x);
  if (a === 'clear') f = [];
  settings.shelfFiles = f; saveSettings(); pushShelf();
});
// Files dragged from another app can't reach a window that lets the mouse through, so while the pointer
// is over the small island it stops letting it through (the island lets go again when the pointer leaves).
let islandRect = null, islandInside = false, catchAt = 0;
ipcMain.on('island-rect', (_, r) => { if (r && isFinite(r.x)) islandRect = r; });
function watchDrops() {
  setInterval(() => {
    if (!island || island.isDestroyed() || !island.isVisible() || !islandRect || settings.shelf === false) return;
    const pt = screen.getCursorScreenPoint(), [wx, wy] = island.getPosition(), r = islandRect, m = 6;
    const over = pt.x >= wx + r.x - m && pt.x <= wx + r.x + r.w + m && pt.y >= wy + r.y - m && pt.y <= wy + r.y + r.h + m;
    if (over && !islandInside && !catchAt) { catchAt = Date.now(); island.setIgnoreMouseEvents(false); }
    else if (catchAt && !over && !islandInside && Date.now() - catchAt > 400) { catchAt = 0; island.setIgnoreMouseEvents(true, { forward: true }); }
    else if (catchAt && islandInside) catchAt = 0;
  }, 120);
}

// ---------- desktop widget ----------
// A small player that stays on the desktop (or on top of everything, in Settings). Same card as the Mac lock-screen player.
let widget = null;
function showWidget(on) {
  if (!on) { if (widget && !widget.isDestroyed()) widget.close(); widget = null; return; }
  if (widget && !widget.isDestroyed()) return;
  const W = 380, Hh = 184, wa = screen.getPrimaryDisplay().workArea;
  let pos = settings.widgetPos;
  if (!pos || !screen.getAllDisplays().some(d => pos.x >= d.bounds.x - 50 && pos.x < d.bounds.x + d.bounds.width && pos.y >= d.bounds.y - 50 && pos.y < d.bounds.y + d.bounds.height)) pos = { x: wa.x + wa.width - W - 28, y: wa.y + 28 };
  widget = new BrowserWindow({
    width: W, height: Hh, x: pos.x, y: pos.y, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, show: false, alwaysOnTop: !!settings.widgetTop, hasShadow: true,
    ...(IS_MAC ? { transparent: true, vibrancy: 'hud', visualEffectState: 'active', backgroundColor: '#00000000', roundedCorners: true }
      : nativeGlass ? { backgroundMaterial: 'acrylic', backgroundColor: '#00000000', roundedCorners: true } : { transparent: true, backgroundColor: '#00000000' }),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  if (IS_MAC) widget.setVisibleOnAllWorkspaces(true);
  widget.loadFile('lockcard.html', { query: { widget: '1', native: nativeGlass ? '1' : '0' } });
  widget.once('ready-to-show', () => widget.showInactive());
  widget.on('moved', () => { if (!widget) return; const b = widget.getBounds(); settings.widgetPos = { x: b.x, y: b.y }; saveSettings(); });
  widget.on('closed', () => { widget = null; });
}

// ---------- updates ----------
// Windows: downloads the new version in the background and installs it when Halo quits ("auto").
// Mac: Halo's own updater does the same (macUpdate below; macOS won't run the usual one without a paid certificate).
// "Just tell me", or a release without Mac update files: a notification that opens the download page.
const REPO = 'maddulasriharsha/halo';
let updateInfo = null, updaterReady = false;
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdates(manual) {
  const how = settings.autoUpdate || 'auto';
  if (how === 'off' && !manual) return { off: true };
  try {
    if (!IS_MAC && how === 'auto' && app.isPackaged) {
      const { autoUpdater } = require('electron-updater');
      if (!updaterReady) {
        updaterReady = true;
        autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true;
        autoUpdater.on('update-downloaded', (i) => {
          updateInfo = { version: i.version, ready: true }; buildMenu(); pushAll();
          if (Notification.isSupported()) { const n = new Notification({ title: `Halo ${i.version} is ready`, body: 'It installs when you quit Halo. Click to restart now.' }); n.on('click', () => { app.isQuitting = true; autoUpdater.quitAndInstall(true, true); }); n.show(); }
        });
      }
      const r = await autoUpdater.checkForUpdates();
      const v = r && r.updateInfo && r.updateInfo.version;
      if (v && newer(v, app.getVersion())) { if (!updateInfo) updateInfo = { version: v, downloading: true }; pushAll(); return { available: true, version: v }; }
      return { available: false, version: app.getVersion() };
    }
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { ...UA, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('GitHub ' + r.status);
    const j = await r.json(), v = String(j.tag_name || '').replace(/^v/, '');
    // Mac, "Install automatically": Halo's own updater, when this release has the signed update files
    if (v && newer(v, app.getVersion()) && IS_MAC && how === 'auto' && app.isPackaged && macUpdate.canSwap()) {
      const a = macUpdate.assets(j, v);
      if (a) {
        if (updateInfo && updateInfo.version === v && (updateInfo.ready || updateInfo.downloading)) return { available: true, version: v };
        updateInfo = { version: v, downloading: true }; buildMenu(); pushAll();
        macUpdate.download(v, a).then(() => {
          updateInfo = { version: v, ready: true }; buildMenu(); pushAll();
          if (Notification.isSupported()) { const n = new Notification({ title: `Halo ${v} is ready`, body: 'It installs when you quit Halo. Click to restart now.' }); n.on('click', () => ipcMain.emit('install-update')); n.show(); }
        }).catch((e) => {
          console.error('[update] mac', e.message);
          updateInfo = { version: v, url: j.html_url }; buildMenu(); pushAll(); // fall back to the download page
        });
        return { available: true, version: v };
      }
    }
    if (v && newer(v, app.getVersion())) {
      const fresh = !updateInfo || updateInfo.version !== v;
      updateInfo = { version: v, url: j.html_url }; buildMenu(); pushAll();
      if (fresh && Notification.isSupported()) { const n = new Notification({ title: `Halo ${v} is out`, body: 'Click to download it.' }); n.on('click', () => shell.openExternal(j.html_url)); n.show(); }
      return { available: true, version: v, url: j.html_url };
    }
    return { available: false, version: app.getVersion() };
  } catch (e) { console.error('[update]', e.message); return { error: e.message }; }
}
ipcMain.handle('check-update', () => checkUpdates(true));
ipcMain.on('install-update', () => {
  if (updateInfo && updateInfo.ready && IS_MAC) {
    // swap the app now (asking for the Mac's password only if Applications needs it), then reopen
    const r = macUpdate.install(true);
    if (r.ok) { app.isQuitting = true; app.relaunch(); app.exit(0); return; }
    if (r.cancelled) return; // they closed the password box: keep the update for when Halo quits
    console.error('[update] mac install', r.error);
    updateInfo = { version: updateInfo.version, url: `https://github.com/${REPO}/releases/latest` }; buildMenu(); pushAll();
    shell.openExternal(updateInfo.url);
  }
  else if (updateInfo && updateInfo.ready) { app.isQuitting = true; require('electron-updater').autoUpdater.quitAndInstall(true, true); } // silent: no setup screens, Halo reopens by itself
  else if (updateInfo && updateInfo.url) shell.openExternal(updateInfo.url);
});

// ---------- Mac updater ----------
// Halo has no paid Apple certificate, so macOS won't run the usual updater. Halo does it itself:
// it downloads the new app (a zip on the GitHub release), checks its Ed25519 signature against the key below
// (only builds signed by Halo's GitHub build pass, see tools/sign-update.js), unpacks it with ditto, checks the
// app's own code seal, then puts it in place of the old one: at once when you click "Restart to update",
// or as Halo quits. Files Halo downloads itself carry no quarantine flag, so macOS opens the new app without
// the "can't be checked" warning. If the app's folder needs an administrator, macOS asks for the password in
// its own box (only after a click, never on quit).
const macUpdate = (() => {
  const KEY = crypto.createPublicKey({ key: Buffer.from('MCowBQYDK2VwAyEAL/U0wImDSwT8gssDyXPurVGlpkxi+RPlqO7+dNUPrdg=', 'base64'), format: 'der', type: 'spki' });
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const dir = () => path.join(app.getPath('temp'), 'halo-update');
  let staged = null; // { version, app: path of the checked new Halo.app }
  const { execFileSync } = require('child_process');
  // the running Halo.app (…/Halo.app/Contents/MacOS/Halo)
  const bundle = () => path.resolve(app.getPath('exe'), '..', '..', '..');
  return {
    // Not from the disk image, and not from a locked copy macOS runs from a hidden place ("App Translocation")
    canSwap() {
      const b = bundle();
      return b.endsWith('.app') && !b.startsWith('/Volumes/') && !b.includes('/AppTranslocation/');
    },
    assets(release, v) {
      const name = `Halo-${v}-${arch}-mac.zip`, list = release.assets || [];
      const zip = list.find(x => x.name === name), sig = list.find(x => x.name === name + '.sig');
      return zip && sig ? { zip: zip.browser_download_url, sig: sig.browser_download_url, size: zip.size } : null;
    },
    async download(v, a) {
      const d = dir(); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true });
      const sigRes = await fetch(a.sig, { headers: UA, signal: AbortSignal.timeout(20000) });
      if (!sigRes.ok) throw new Error('signature ' + sigRes.status);
      const sig = Buffer.from((await sigRes.text()).trim(), 'base64');
      const zipPath = path.join(d, 'update.zip');
      const res = await fetch(a.zip, { headers: UA, signal: AbortSignal.timeout(15 * 60e3) });
      if (!res.ok || !res.body) throw new Error('download ' + res.status);
      const hash = crypto.createHash('sha512'), out = fs.createWriteStream(zipPath);
      for await (const chunk of res.body) { hash.update(chunk); if (!out.write(chunk)) await new Promise(r => out.once('drain', r)); }
      await new Promise((ok, bad) => { out.on('error', bad); out.end(ok); });
      const msg = `halo-update|${v}|${arch}|${hash.digest('hex')}`;
      if (!crypto.verify(null, Buffer.from(msg), KEY, sig)) throw new Error('signature does not match');
      const unpacked = path.join(d, 'new');
      execFileSync('/usr/bin/ditto', ['-x', '-k', zipPath, unpacked]);
      fs.rmSync(zipPath, { force: true });
      const newApp = path.join(unpacked, 'Halo.app');
      if (!fs.existsSync(path.join(newApp, 'Contents', 'MacOS'))) throw new Error('no Halo.app in the update');
      try { execFileSync('/usr/bin/xattr', ['-cr', newApp]); } catch { }
      execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', newApp]); // whole and untouched
      staged = { version: v, app: newApp };
    },
    get ready() { return !!staged && fs.existsSync(staged.app); },
    // Puts the new app in place of the running one. A running app on a Mac can be moved and replaced:
    // it keeps running from the old files until it quits. admin: may ask for the password (after a click only).
    install(admin) {
      if (!this.ready) return { ok: false, error: 'nothing downloaded' };
      const b = bundle(), old = b + '.old-' + process.pid;
      const sh = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
      const swap = `/bin/mv ${sh(b)} ${sh(old)} && /bin/mv ${sh(staged.app)} ${sh(b)} && /bin/rm -rf ${sh(old)} || { [ -d ${sh(old)} ] && [ ! -d ${sh(b)} ] && /bin/mv ${sh(old)} ${sh(b)}; exit 1; }`;
      let writable = true;
      try { fs.accessSync(path.dirname(b), fs.constants.W_OK); fs.accessSync(b, fs.constants.W_OK); } catch { writable = false; }
      try {
        if (writable) execFileSync('/bin/sh', ['-c', swap]);
        else if (admin) execFileSync('/usr/bin/osascript', ['-e', `do shell script ${JSON.stringify(swap)} with administrator privileges with prompt "Halo needs your password to install its update."`]);
        else return { ok: false, error: 'needs an administrator' };
        staged = null;
        return { ok: true };
      } catch (e) {
        const msg = String((e.stderr && e.stderr.toString()) || e.message);
        return { ok: false, cancelled: /-128|User canceled/i.test(msg), error: msg };
      }
    },
  };
})();
ipcMain.on('open-share-folder', () => { const d = path.join(app.getPath('pictures'), 'Halo'); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); });

// ---------- lyrics in English letters, or translated (Settings → Lyrics) ----------
// 'roman': Indian scripts written in English letters instead. 'both': the original with English letters
// under it. 'translate': the original with a translation under it (Google Translate, only when chosen).
const { romanize, hasIndic } = require('./translit');
const translations = new Map(); // "song|language" -> lines (or 'loading' / 'failed')
let viewMemo = { src: null, sig: null, out: null };
function viewLyrics() {
  const mode = settings.lyricsExtra || 'off';
  if (mode === 'off' || lyrics.status !== 'ok' || !track) return lyrics;
  const lang = settings.translateTo || 'en', tkey = track.key + '|' + lang;
  let tr = null;
  if (mode === 'translate') { tr = translations.get(tkey); if (tr === undefined) translateLyrics(track.key, lyrics, lang); }
  const sig = mode + '|' + (Array.isArray(tr) ? tkey : '');
  if (viewMemo.src === lyrics && viewMemo.sig === sig) return viewMemo.out;
  const lines = lyrics.lines.map((l, i) => {
    if (l.gap) return l;
    if (mode === 'roman') return hasIndic(l.text) ? { ...l, text: romanize(l.text), words: l.words.map(w => ({ ...w, w: romanize(w.w) })) } : l;
    if (mode === 'both') return hasIndic(l.text) ? { ...l, sub: romanize(l.text) } : l;
    const t = Array.isArray(tr) ? (tr[i] || '').trim() : '';
    return t && t.toLowerCase() !== l.text.trim().toLowerCase() ? { ...l, sub: t } : l;
  });
  viewMemo = { src: lyrics, sig, out: { ...lyrics, lines, view: sig } };
  return viewMemo.out;
}
async function translateLyrics(key, lyr, lang) {
  const tkey = key + '|' + lang;
  translations.set(tkey, 'loading');
  const saved = diskGet('tr|' + tkey);
  if (saved && Array.isArray(saved.lines) && saved.lines.length === lyr.lines.length) { translations.set(tkey, saved.lines); pushAll(); return; }
  const texts = lyr.lines.map(l => (l.gap ? '' : l.text));
  const ask = async (q) => {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(q)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('translate ' + r.status);
    const d = await r.json();
    return (d[0] || []).map(seg => seg[0] || '').join('');
  };
  try {
    // lines are sent together (one per row) in chunks, and split back into lines
    const out = new Array(texts.length).fill('');
    let chunk = [];
    const flush = async () => {
      if (!chunk.length) return;
      const res = (await ask(chunk.map(i => texts[i]).join('\n'))).split('\n');
      if (res.length === chunk.length) chunk.forEach((i, k) => out[i] = res[k]);
      else for (const i of chunk) out[i] = await ask(texts[i]); // rows got merged: one line at a time
      chunk = [];
    };
    let len = 0;
    for (let i = 0; i < texts.length; i++) {
      if (!texts[i]) continue;
      if (len + texts[i].length > 1500) { await flush(); len = 0; }
      chunk.push(i); len += texts[i].length + 1;
    }
    await flush();
    // songs that mix languages: lines left as they were get a second try on their own
    const left = out.map((t, i) => (texts[i] && hasIndic(texts[i]) && t.trim() === texts[i].trim() ? i : -1)).filter(i => i >= 0).slice(0, 40);
    for (const i of left) { try { out[i] = await ask(texts[i]); } catch { } }
    translations.set(tkey, out); diskPut('tr|' + tkey, { lines: out });
  } catch (e) { console.error('[translate]', e.message); translations.set(tkey, 'failed'); setTimeout(() => translations.delete(tkey), 60000); }
  if (track && track.key === key) pushAll();
}
function pushAll() { broadcast('state', payload()); if (typeof syncDeskPanel === 'function' && app.isReady()) syncDeskPanel(); }
function broadcast(ch, data) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(ch, data);
}

// ---------- lyrics (LRCLIB) ----------
const UA = { 'User-Agent': 'Halo/0.1 (desktop lyrics app)' };
async function getJson(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(7000) });
  if (!r.ok) return null;
  return r.json();
}
// Lyrics found before are kept on disk, so a song you've played shows its lyrics instantly.
const diskFile = () => path.join(app.getPath('userData'), 'lyrics-cache.json');
let disk = null;
function diskGet(key) {
  if (!disk) { try { disk = JSON.parse(fs.readFileSync(diskFile(), 'utf8')); } catch { disk = {}; } }
  return disk[key];
}
function diskPut(key, v) {
  diskGet(key); disk[key] = { ...v, at: Date.now() };
  const keys = Object.keys(disk);
  if (keys.length > 800) keys.sort((x, y) => disk[x].at - disk[y].at).slice(0, keys.length - 800).forEach(k => delete disk[k]);
  fs.promises.writeFile(diskFile(), JSON.stringify(disk)).catch(() => { });
}
function simplifyTitle(t) {
  return t.replace(/\s*[\(\[][^\)\]]*(feat|from|with|remaster|version|edit|live)[^\)\]]*[\)\]]/ig, '')
          .replace(/\s+-\s+.*(remaster|version|edit|live|mix).*$/i, '').trim();
}
// Indian film songs often come in several languages under one title (Telugu, Hindi, Tamil...).
// The player usually says which one in the album or title, e.g. "Peddi ... - TELUGU".
const SCRIPTS = { telugu: /[ఀ-౿]/g, hindi: /[ऀ-ॿ]/g, tamil: /[஀-௿]/g, kannada: /[ಀ-೿]/g,
  malayalam: /[ഀ-ൿ]/g, bengali: /[ঀ-৿]/g, punjabi: /[਀-੿]/g, gujarati: /[઀-૿]/g, odia: /[଀-୿]/g };
const LANG_SCRIPT = { marathi: 'hindi', bhojpuri: 'hindi' };
function wantedScript(t) {
  const txt = `${t.title} ${t.artist} ${t.album}`.toLowerCase();
  for (const l of [...Object.keys(SCRIPTS), ...Object.keys(LANG_SCRIPT)]) if (new RegExp(`(^|[^a-z])${l}([^a-z]|$)`).test(txt)) return LANG_SCRIPT[l] || l;
  for (const [l, re] of Object.entries(SCRIPTS)) if ((t.title.match(re) || []).length >= 2) return l; // title written in that script
  return null;
}
function scriptOf(text) {
  let best = 'latin', n = 15;
  for (const [l, re] of Object.entries(SCRIPTS)) { const c = (String(text).match(re) || []).length; if (c > n) { best = l; n = c; } }
  return best;
}

// How close a version's length must be to the song's. A version a few seconds longer or shorter is usually another
// cut (a longer intro, a radio edit, the film version): every line of it runs early or late by the difference.
const LEN_OK = 3, LEN_MAX = 10; // s
const lenOff = (x, durS) => (!durS ? 0 : x.duration ? Math.abs(x.duration - durS) : 8); // no length listed: a near miss

// Finds the best version of a song's lyrics on LRCLIB: { hit, exact, failed }
async function searchLyrics(t) {
  let failed = 0;
  const durS = t.dur ? Math.round(t.dur / 1000) : null, want = wantedScript(t);
  const q = (o) => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v))).toString();
  const get = (url) => getJson(url).catch(() => { failed++; return null; });
  // Score each version: a length that fits comes first, then lyrics in the song's own language, then the closest
  // length. Lyrics in a different Indian script are never used when the language is known.
  const score = (x) => {
    const d = lenOff(x, durS);
    let v = d + (d > LEN_OK ? 200 : 0);
    if (want) { const sc = scriptOf(x.syncedLyrics); v += sc === want ? -100 : sc === 'latin' ? 30 : 1e4; }
    return v;
  };
  const best = (list) => {
    if (!Array.isArray(list)) return null;
    const ok = list.filter(x => x && x.syncedLyrics && lenOff(x, durS) <= LEN_MAX && score(x) < 5e3);
    ok.sort((a, b) => score(a) - score(b));
    return ok[0] || null;
  };
  // The exact lookup and the searches run at the same time; with a known language the title-only
  // search brings in every language version to choose from.
  const [exact, list, wide] = await Promise.all([
    get(`https://lrclib.net/api/get?${q({ track_name: t.title, artist_name: t.artist, album_name: t.album, duration: durS })}`),
    get(`https://lrclib.net/api/search?${q({ track_name: t.title, artist_name: t.artist })}`),
    want ? get(`https://lrclib.net/api/search?${q({ track_name: simplifyTitle(t.title) })}`) : null,
  ]);
  let hit = best([exact, ...(Array.isArray(list) ? list : []), ...(Array.isArray(wide) ? wide : [])]);
  if (!hit) {
    const firstArtist = t.artist.split(/,|&| x | feat.? /i)[0].trim();
    for (const p of [{ track_name: simplifyTitle(t.title), artist_name: firstArtist }, { q: `${simplifyTitle(t.title)} ${firstArtist}` }]) {
      hit = best(await get(`https://lrclib.net/api/search?${q(p)}`));
      if (hit) break;
    }
  }
  return { hit, exact, failed, durS };
}
const saveHit = (key, hit, extra) => diskPut(key, { synced: hit.syncedLyrics, len: hit.duration || 0, ...extra });

async function fetchLyrics(t) {
  const key = t.key;
  if (lyricCache.has(key)) { lyrics = lyricCache.get(key); pushAll(); return; }
  const saved = diskGet(key), want = wantedScript(t);
  const wrongScript = saved && saved.synced && want && scriptOf(saved.synced) !== want && scriptOf(saved.synced) !== 'latin';
  if (saved && !wrongScript && !(saved.status === 'missing' && Date.now() - saved.at > 3 * 864e5)) {
    const r = saved.synced ? { status: 'ok', lines: parseLrc(saved.synced, t.dur) } : { status: saved.status || 'missing', lines: [] };
    lyricCache.set(key, r); lyrics = r; pushAll();
    // chosen before lengths were checked this closely, or without the song's length: looked at again, once a week at most
    if (saved.synced && !(saved.checked > Date.now() - 7 * 864e5)) setTimeout(() => lengthCheck(t), 2500);
    return;
  }
  lyrics = { status: 'loading', lines: [] }; pushAll();
  // the player sometimes tells the song's length a moment after its name: wait for it, it decides the version
  for (let i = 0; i < 8 && !t.dur && track === t; i++) await new Promise((r) => setTimeout(r, 250));
  let result = { status: 'missing', lines: [] };
  const { hit: found, exact, failed, durS } = await searchLyrics(t);
  let hit = found;
  if (!hit && exact && exact.instrumental) hit = exact;
  if (hit && hit.syncedLyrics) { result = { status: 'ok', lines: parseLrc(hit.syncedLyrics, t.dur) }; saveHit(key, hit, durS ? { checked: Date.now() } : {}); }
  else if (hit && hit.instrumental) { result = { status: 'instrumental', lines: [] }; diskPut(key, { status: 'instrumental' }); }
  else if (failed) result = { status: 'error', lines: [] };   // network trouble: not saved, tried again next time
  else diskPut(key, { status: 'missing' });
  if (result.status !== 'error') lyricCache.set(key, result);
  else setTimeout(() => { if (track && track.key === key && lyrics.status === 'error') fetchLyrics(track); }, 15000);
  if (track && track.key === key) { lyrics = result; pushAll(); }
}

// Saved lyrics whose length doesn't fit the song (or was never compared with it): searched again, and swapped for a
// version that fits better. Nothing changes when the search fails or finds the same lyrics.
async function lengthCheck(t) {
  const key = t.key, saved = diskGet(key);
  if (!saved || !saved.synced || !t.dur || track !== t) return;
  const durS = Math.round(t.dur / 1000);
  if (saved.len && Math.abs(saved.len - durS) <= LEN_OK) { diskPut(key, { ...saved, checked: Date.now() }); return; }
  const { hit, failed } = await searchLyrics(t);
  if (!hit || !hit.syncedLyrics) { if (!failed) diskPut(key, { ...saved, checked: Date.now() }); return; }
  saveHit(key, hit, { checked: Date.now() });
  if (hit.syncedLyrics === saved.synced) return;
  const r = { status: 'ok', lines: parseLrc(hit.syncedLyrics, t.dur) };
  lyricCache.set(key, r);
  // a timing fix made by hand for this song was for the other version
  if (settings.offsets && settings.offsets[key]) {
    const o = { ...settings.offsets }, b = { ...(settings.offsetBase || {}) }; delete o[key]; delete b[key];
    settings.offsets = o; settings.offsetBase = b; saveSettings();
  }
  if (track && track.key === key) { lyrics = r; pushAll(); }
}

// ---------- media helper ----------
let helper = null, helperFails = 0;
// Windows: the small helper/halo-media.exe (about 45 MB) reads the media session. If it's missing or
// keeps failing (blocked by antivirus, say), media.ps1 in PowerShell does the same job (about 130 MB).
function startHelper() {
  if (IS_MAC) { macMedia.start(handleState); macMedia.startVolume(handleState); return; }
  const unpacked = (f) => path.join(__dirname, f).replace('app.asar', 'app.asar.unpacked');
  const exe = unpacked(path.join('helper', 'halo-media.exe'));
  const useExe = helperFails < 3 && fs.existsSync(exe);
  try {
    helper = useExe ? spawn(exe, [], { windowsHide: true })
      : spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', unpacked('media.ps1')], { windowsHide: true });
  } catch (e) { helperFails++; setTimeout(startHelper, 2000); return; }
  const started = Date.now(); let lines = 0;
  readline.createInterface({ input: helper.stdout }).on('line', (line) => {
    lines++;
    try { handleState(JSON.parse(line)); } catch { }
  });
  helper.stderr.on('data', d => console.error('[media]', d.toString()));
  let over = false;
  const ended = () => { // 'error' (could not start) and 'exit' can both come: restart once
    if (over) return; over = true;
    if (useExe && (!lines || Date.now() - started < 10000)) helperFails++; // died at once: count it against the exe
    if (!app.isQuitting) setTimeout(startHelper, 2000);
  };
  helper.on('error', (e) => { console.error('[media]', e.message); ended(); });
  helper.on('exit', ended);
}
function sendCmd(cmd) {
  if (IS_MAC) { if (!cmd.startsWith('lock')) macMedia.cmd(cmd); }
  else if (helper && helper.stdin.writable) helper.stdin.write(cmd + '\n');
  // Optimistic local update so the UI reacts instantly.
  if (cmd === 'toggle' && track) { basePos = currentPos(); baseAt = Date.now(); playing = !playing; pushAll(); }
  if (cmd.startsWith('seek ')) { basePos = +cmd.split(' ')[1]; baseAt = Date.now(); pushAll(); }
  if (cmd === 'shuffle' && track) { track.shuffle = !track.shuffle; pushAll(); }
  if (cmd === 'repeat' && track) { track.repeat = track.repeat === 'List' ? 'Track' : track.repeat === 'Track' ? 'None' : 'List'; pushAll(); }
}

// ---------- Windows lock screen picture ----------
const lockBackup = () => path.join(app.getPath('userData'), 'lockscreen-backup.jpg');
let lockKey = null, lockFlip = false;
const macWallBackup = () => path.join(app.getPath('userData'), 'mac-wallpaper-backup.txt');
const osa = (script) => new Promise((res) => require('child_process').execFile('osascript', ['-e', script], { timeout: 8000 }, (err, out) => res(err ? null : String(out).trim())));
const macSetWallpaper = (file) => osa(`tell application "System Events" to tell every desktop to set picture to POSIX file ${JSON.stringify(file)}`);
async function backupLockScreen() {
  if (!IS_MAC) { if (!fs.existsSync(lockBackup())) sendCmd('lockbackup ' + lockBackup()); return; }
  if (fs.existsSync(macWallBackup())) return;
  const pic = await osa('tell application "System Events" to get picture of current desktop');
  if (pic) fs.writeFileSync(macWallBackup(), pic);
}
function restoreLockScreen() {
  lockKey = null;
  if (!IS_MAC) { if (fs.existsSync(lockBackup())) sendCmd('lockimg ' + lockBackup()); return; }
  if (!fs.existsSync(macWallBackup())) return;
  const pic = fs.readFileSync(macWallBackup(), 'utf8').trim();
  macSetWallpaper(pic).then(() => { try { fs.unlinkSync(macWallBackup()); } catch { } });
}
ipcMain.on('lock-image', (_, { key, data }) => {
  if (!settings.lockCover || key === lockKey) return;
  lockKey = key; lockFlip = !lockFlip; // alternate file names so Windows doesn't reuse a cached picture
  const file = path.join(app.getPath('userData'), lockFlip ? 'lockscreen-a.jpg' : 'lockscreen-b.jpg');
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
  if (IS_MAC) backupLockScreen().then(() => macSetWallpaper(file)); else sendCmd('lockimg ' + file);
});

// ---------- windows ----------
let island = null, stage = null, tray = null;
const ISLAND_W = 520, ISLAND_H = IS_MAC ? 330 : 280;
// The MacBook's notch, asked of macOS itself (NSScreen, macOS 12 and newer): how tall it is (the safe area at the
// top) and how wide (the screen less the menu bar areas left and right of it). Apple silicon only: Intel Macs
// have no notch, and their calling convention for this needs another function. Any failure means "no notch".
let objc = null; const notchCache = new Map();
function hardwareNotch(d) {
  if (!IS_MAC || process.arch !== 'arm64' || objc === false) return null;
  if (notchCache.has(d.id)) return notchCache.get(d.id);
  let out = null;
  try {
    if (!objc) {
      const koffi = require('koffi'), L = koffi.load('/usr/lib/libobjc.A.dylib');
      const Rect = koffi.struct('HaloRect', { x: 'double', y: 'double', w: 'double', h: 'double' });
      const Ins = koffi.struct('HaloInsets', { top: 'double', left: 'double', bottom: 'double', right: 'double' });
      objc = { cls: L.func('void *objc_getClass(const char *)'), sel: L.func('void *sel_registerName(const char *)'),
        id: L.func('objc_msgSend', 'void *', ['void *', 'void *']), at: L.func('objc_msgSend', 'void *', ['void *', 'void *', 'uint64_t']),
        n: L.func('objc_msgSend', 'uint64_t', ['void *', 'void *']), has: L.func('objc_msgSend', 'bool', ['void *', 'void *', 'void *']),
        rect: L.func('objc_msgSend', Rect, ['void *', 'void *']), ins: L.func('objc_msgSend', Ins, ['void *', 'void *']) };
    }
    const O = objc, S = (n) => O.sel(n), list = O.id(O.cls('NSScreen'), S('screens'));
    for (let i = 0, n = Number(O.n(list, S('count'))); i < n; i++) {
      const sc = O.at(list, S('objectAtIndex:'), i), f = O.rect(sc, S('frame'));
      if (Math.round(f.w) !== d.bounds.width || Math.round(f.h) !== d.bounds.height || Math.round(f.x) !== d.bounds.x) continue;
      // never send a message a screen doesn't know (older macOS): that would crash, not throw
      if (!O.has(sc, S('respondsToSelector:'), S('safeAreaInsets')) || !O.has(sc, S('respondsToSelector:'), S('auxiliaryTopLeftArea'))) break;
      const top = O.ins(sc, S('safeAreaInsets')).top;
      if (top > 0) {
        const l = O.rect(sc, S('auxiliaryTopLeftArea')), r = O.rect(sc, S('auxiliaryTopRightArea'));
        const w = Math.round(f.w - l.w - r.w);
        out = { height: Math.round(top), width: w > 80 && w < 400 ? w : 204 };
      }
      break;
    }
  } catch (e) { console.error('[notch]', e.message); if (!objc) objc = false; }
  notchCache.set(d.id, out);
  return out;
}
if (IS_MAC) app.whenReady().then(() => screen.on('display-metrics-changed', () => notchCache.clear()));
// On a Mac the island hangs from the top edge of the screen, like the Dynamic Island: around the notch on a
// MacBook that has one, and as a small black tab of the same shape on a screen that hasn't (no gap above it).
// (Settings → Island → Around the notch; dragging the island somewhere else makes it a floating pill again.)
function islandShape() {
  const d = displayById(settings.islandDisplay), menuBar = d.workArea.y - d.bounds.y;
  const pill = islandStyle() === 'pill', hw = hardwareNotch(d);
  const cut = IS_MAC ? hw || (menuBar >= 32 ? { height: menuBar, width: 204 } : null) : null; // the notch itself, for the edge light
  const notch = pill && IS_MAC && settings.notchIsland !== false && !settings.islandPos;
  if (pill && process.env.HALO_FAKE_NOTCH && !settings.islandPos) return { notch: true, height: 37, width: 204, style: 'pill', cut: { height: 37, width: 204 } }; // dev: see the notch look on any PC
  const height = cut ? cut.height : Math.max(24, Math.min(40, menuBar || 24));
  return { notch, height: notch ? height : 0, width: notch ? (cut ? cut.width : 180) : 0, style: islandStyle(), cut, menuBar };
}
function sendIslandShape() { if (island && !island.isDestroyed()) island.webContents.send('island-shape', islandShape()); }
ipcMain.handle('island-shape', () => islandShape());

function displayById(id) {
  return screen.getAllDisplays().find(d => String(d.id) === String(id)) || screen.getPrimaryDisplay();
}
// The island can't be dragged off the screen: the open player (490 x 238, centred in the 520-wide window,
// 6 px from its top) always stays inside the work area (above the taskbar) of the screen it is on.
const PILL_X = (ISLAND_W - 490) / 2, PILL_TOP = 6, PILL_H = 262;
// Island shapes (Settings → Island → Shape): pill (the usual), bubble (a round cover you can put anywhere),
// line (a thin glowing line at the top), tab (on the right edge of the screen), dock (at the bottom).
const islandStyle = () => ['bubble', 'line', 'tab', 'dock'].includes(settings.islandStyle) ? settings.islandStyle : 'pill';
const clamp = (v, a, b) => Math.round(Math.min(Math.max(v, a), b));
function styledPos(x, y) {
  const d = displayById(settings.islandDisplay), wa = d.workArea, st = islandStyle();
  if (st === 'tab') return { x: wa.x + wa.width - ISLAND_W, y: clamp(y ?? wa.y + wa.height * .28, wa.y - PILL_TOP, wa.y + wa.height - PILL_TOP - PILL_H) };
  if (st === 'dock') return { x: clamp(x ?? wa.x + wa.width / 2 - ISLAND_W / 2, wa.x - PILL_X, wa.x + wa.width - PILL_X - 490), y: wa.y + wa.height - ISLAND_H };
  return { x: Math.round(d.bounds.x + d.bounds.width / 2 - ISLAND_W / 2), y: d.bounds.y }; // line
}
function keepOnScreen(x, y) {
  const wa = screen.getDisplayNearestPoint({ x: Math.round(x + ISLAND_W / 2), y: Math.round(y + PILL_TOP + 18) }).workArea;
  return {
    x: Math.round(Math.min(Math.max(x, wa.x - PILL_X), wa.x + wa.width - PILL_X - 490)),
    y: Math.round(Math.min(Math.max(y, wa.y - PILL_TOP), wa.y + wa.height - PILL_TOP - PILL_H)),
  };
}
function islandPosition() {
  const st = islandStyle();
  if (st === 'tab') return styledPos(null, settings.tabY);
  if (st === 'dock') return styledPos(settings.dockX, null);
  if (st === 'line') return styledPos();
  const p = settings.islandPos && keepOnScreen(settings.islandPos.x, settings.islandPos.y);
  if (p && screen.getAllDisplays().some(d => p.x + ISLAND_W / 2 >= d.bounds.x && p.x + ISLAND_W / 2 < d.bounds.x + d.bounds.width && p.y >= d.bounds.y && p.y < d.bounds.y + d.bounds.height)) return p;
  const { bounds } = displayById(settings.islandDisplay);
  return { x: Math.round(bounds.x + bounds.width / 2 - ISLAND_W / 2), y: bounds.y };
}
let dragFrom = null;
ipcMain.on('island-drag', (_, phase, dx, dy) => {
  if (!island) return;
  if (phase === 'start') { const [x, y] = island.getPosition(); dragFrom = { x, y }; }
  else if (phase === 'move' && dragFrom) {
    const st = islandStyle(), nx = dragFrom.x + Math.round(dx), ny = dragFrom.y + Math.round(dy);
    if (st === 'line') return;
    island.setBounds({ ...(st === 'tab' ? styledPos(null, ny) : st === 'dock' ? styledPos(nx, null) : keepOnScreen(nx, ny)), width: ISLAND_W, height: ISLAND_H });
  } else if (phase === 'end' && dragFrom) {
    const [x, y] = island.getPosition(), st = islandStyle();
    if (st === 'tab') settings.tabY = y; else if (st === 'dock') settings.dockX = x; else if (st !== 'line') settings.islandPos = keepOnScreen(x, y);
    island.setBounds({ ...islandPosition(), width: ISLAND_W, height: ISLAND_H }); saveSettings(); dragFrom = null; sendIslandShape();
  }
});

// ---------- Mac: player on the real lock screen ----------
// macOS draws its lock screen above every normal window. Halo puts a small window in its own "space" at the
// lock screen's level, using SkyLight, the private framework the window server itself uses (the same trick
// other lock-screen widgets use). Private API: wrapped so any failure only means no card, never a crash.
let sky = null, skySpace = 0;
function skyLight() {
  if (sky !== null) return sky;
  sky = false;
  try {
    const koffi = require('koffi');
    const SL = koffi.load('/System/Library/PrivateFrameworks/SkyLight.framework/Versions/A/SkyLight');
    const CF = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
    sky = {
      conn: SL.func('int32_t SLSMainConnectionID()'),
      create: SL.func('int32_t SLSSpaceCreate(int32_t, int32_t, int32_t)'),
      level: SL.func('int32_t SLSSpaceSetAbsoluteLevel(int32_t, int32_t, int32_t)'),
      show: SL.func('int32_t SLSShowSpaces(int32_t, void *)'),
      add: SL.func('int32_t SLSSpaceAddWindowsAndRemoveFromSpaces(int32_t, int32_t, void *, int32_t)'),
      num: CF.func('void *CFNumberCreate(void *, long, int64_t *)'),
      arr: CF.func('void *CFArrayCreate(void *, void **, long, void *)'),
      release: CF.func('void CFRelease(void *)'),
    };
  } catch (e) { console.error('[lockcard] SkyLight unavailable:', e.message); }
  return sky;
}
function skyCall(n, fn) { // fn gets a one-item CFArray holding the number n
  const num = sky.num(null, 4, [n]); // kCFNumberSInt64Type
  const arr = sky.arr(null, [num], 1, null);
  try { return fn(arr); } finally { sky.release(arr); sky.release(num); }
}
function putOnLockScreen(win) {
  const S = skyLight(); if (!S || !win || win.isDestroyed()) return false;
  try {
    const wid = +String(win.getMediaSourceId()).split(':')[1];
    if (!wid) return false;
    const cid = S.conn();
    if (!skySpace) {
      skySpace = S.create(cid, 1, 0);
      S.level(cid, skySpace, 400); // above the lock screen
      skyCall(skySpace, (a) => S.show(cid, a));
    }
    skyCall(wid, (a) => S.add(cid, skySpace, a, 7));
    return true;
  } catch (e) { console.error('[lockcard]', e.message); return false; }
}
// Three windows can go on the lock screen (Settings → Lock Screen):
//  card   - the Now Playing card, under the clock
//  lyrics - the lyrics, big, between the clock and your picture ("Stack" or "Cloud" style); clicks go through it
//  strip  - round buttons and a volume slider at the left edge
const lockWins = {};
function lockGeo(kind) {
  const { bounds: b } = screen.getPrimaryDisplay(), r = Math.round;
  // the card: under the clock, or lower down, above your picture and the password box (Settings → Lock Screen)
  if (kind === 'card') return { width: 400, height: 168, x: r(b.x + (b.width - 400) / 2), y: r(b.y + b.height * (settings.lockCardPos === 'clock' ? .30 : .55)) };
  if (kind === 'lyrics') return { width: b.width, height: r(b.height * .48), x: b.x, y: r(b.y + b.height * .30) };
  if (kind === 'edge') return { width: b.width, height: b.height, x: b.x, y: b.y };
  return { width: 132, height: 240, x: r(b.x + Math.max(24, b.width * .03)), y: r(b.y + (b.height - 240) / 2) };
}
function lockWin(kind) {
  const old = lockWins[kind]; if (old && !old.isDestroyed()) return old;
  const w = new BrowserWindow({
    ...lockGeo(kind), frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true, focusable: false,
    hasShadow: false, show: false, alwaysOnTop: true, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (kind === 'lyrics' || kind === 'edge') w.setIgnoreMouseEvents(true);
  if (kind === 'card') w.loadFile('lockcard.html', { query: { lock: '1' } }); else w.loadFile('lockfx.html', { query: { part: kind } });
  w.on('closed', () => { lockWins[kind] = null; });
  return (lockWins[kind] = w);
}
const lockKinds = () => [...(settings.edgeLight && settings.edgeLight !== 'off' ? ['edge'] : []), settings.lockStyle === 'stack' || settings.lockStyle === 'cloud' ? 'lyrics' : 'card', ...(settings.lockStrip !== false ? ['strip'] : [])];
function showLockCard(force) {
  if ((!IS_MAC && !force) || (!force && settings.lockWidget === false) || !track) return;
  const kinds = lockKinds();
  for (const k of ['edge', 'card', 'lyrics', 'strip']) if (!kinds.includes(k) && lockWins[k] && !lockWins[k].isDestroyed()) lockWins[k].hide();
  for (const k of kinds) {
    const w = lockWin(k);
    const go = () => { w.showInactive(); if (IS_MAC) { putOnLockScreen(w); setTimeout(() => putOnLockScreen(w), 400); } pushAll(); };
    if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go); else go();
  }
}
function hideLockCard() { for (const w of Object.values(lockWins)) if (w && !w.isDestroyed()) w.hide(); }
// The card and the desktop widget fit their window to the card's real height (no empty space at the bottom).
ipcMain.on('card-size', (e, h, width) => {
  const w = BrowserWindow.fromWebContents(e.sender); h = Math.round(+h);
  if (!w || w.isDestroyed() || w === panelWin || !(h > 60 && h < 700)) return;
  const [cw, ch] = w.getContentSize(), nw = width > 40 && width < 600 ? Math.round(+width) : cw;
  if (ch === h && cw === nw) return;
  w.setContentSize(nw, h);
  if (w === lockWins.strip) { const { bounds: b } = screen.getPrimaryDisplay(); w.setPosition(Math.round(b.x + Math.max(24, b.width * .03)), Math.round(b.y + (b.height - h) / 2)); }
});
// Side panel buttons for the system's sound output and Bluetooth settings
ipcMain.on('open-sys', (_, k) => {
  const url = IS_MAC ? (k === 'bluetooth' ? 'x-apple.systempreferences:com.apple.BluetoothSettings' : 'x-apple.systempreferences:com.apple.Sound-Settings.extension')
    : (k === 'bluetooth' ? 'ms-settings:bluetooth' : 'ms-settings:sound');
  shell.openExternal(url);
});

// ---------- side panel at the left edge of the desktop ----------
// A see-through strip down the left edge; the panel slides out when the mouse touches the edge.
let panelWin = null;
function syncDeskPanel() {
  const want = settings.panelDesk !== false && !!track && !(stage && !stage.isDestroyed() && stage.isVisible());
  if (!want) { if (panelWin && !panelWin.isDestroyed() && panelWin.isVisible()) panelWin.hide(); return; }
  if (!panelWin || panelWin.isDestroyed()) {
    const wa = screen.getPrimaryDisplay().workArea;
    panelWin = new BrowserWindow({ x: wa.x, y: wa.y, width: 170, height: wa.height, frame: false, transparent: true, resizable: false, movable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false, focusable: false, show: false, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, 'preload.js') } });
    panelWin.setAlwaysOnTop(true, 'floating');
    panelWin.setVisibleOnAllWorkspaces(true);
    panelWin.setIgnoreMouseEvents(true, { forward: true });
    panelWin.loadFile('lockfx.html', { query: { part: 'desk' } });
    panelWin.once('ready-to-show', () => syncDeskPanel());
    panelWin.on('closed', () => { panelWin = null; });
    return;
  }
  if (!panelWin.isVisible() && !panelWin.webContents.isLoading()) panelWin.showInactive();
}
ipcMain.on('panel-mouse', (_, inside) => { if (panelWin && !panelWin.isDestroyed()) panelWin.setIgnoreMouseEvents(!inside, { forward: true }); });

function createIsland() {
  const { bounds } = screen.getPrimaryDisplay();
  island = new BrowserWindow({
    width: ISLAND_W, height: ISLAND_H,
    ...islandPosition(),
    frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true,
    alwaysOnTop: true, hasShadow: false, focusable: true, show: false,
    ...(IS_MAC ? { enableLargerThanScreen: true, type: 'panel' } : {}), // Mac: allowed to sit over the menu bar
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  island.setAlwaysOnTop(true, 'screen-saver');
  island.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (IS_MAC) screen.on('display-metrics-changed', sendIslandShape);
  island.setIgnoreMouseEvents(true, { forward: true });
  island.loadFile('island.html');
  watchAffinity(island);
  island.once('ready-to-show', () => { if (settings.island) island.showInactive(); });
  // Keep it above everything (taskbar / fullscreen apps can steal topmost).
  setInterval(() => { if (island && !island.isDestroyed() && island.isVisible()) island.moveTop(); }, 4000);
}

function openStage(mode) {
  if (IS_MAC && (mode === 'lock' || (!mode && settings.stageMode === 'lock'))) mode = 'karaoke'; // Mac: the real lock screen has the player, so no Lock view
  if (mode === 'lens-liquid') { mode = 'lens'; settings.lensStyle = 'liquid'; }
  else if (mode === 'lens') settings.lensStyle = 'focus';
  if (mode) { settings.stageMode = mode; saveSettings(); }
  const lockLike = settings.stageMode === 'lock';
  if (stage && !stage.isDestroyed()) {
    stage.setAlwaysOnTop(lockLike, 'screen-saver');
    stage.show(); stage.focus(); syncDeskPanel();
    return;
  }
  const { bounds } = displayById(settings.stageDisplay);
  stage = new BrowserWindow({
    ...bounds, frame: false, skipTaskbar: true, backgroundColor: '#000000', show: false,
    fullscreen: !IS_MAC, simpleFullscreen: IS_MAC, alwaysOnTop: lockLike,
    ...(IS_MAC ? { transparent: true, backgroundColor: '#00000000', visualEffectState: 'active' } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  if (lockLike) stage.setAlwaysOnTop(true, 'screen-saver');
  stage.loadFile('stage.html');
  watchAffinity(stage);
  stage.once('ready-to-show', () => { if (IS_MAC) { stage.setSimpleFullScreen(true); applyAffinity(stage); } stage.show(); stage.focus(); syncDeskPanel(); });
  stage.on('closed', () => { stage = null; syncDeskPanel(); syncMenuBar(); });
  stage.on('show', () => setTimeout(syncMenuBar, 300)); stage.on('hide', syncMenuBar);
}
// F key / Esc setting: switch the full-screen views between full screen and a normal window.
function toggleStageWindow() {
  if (!stage || stage.isDestroyed()) return;
  const full = IS_MAC ? stage.isSimpleFullScreen() : stage.isFullScreen();
  const { workArea } = displayById(settings.stageDisplay);
  if (full) {
    if (IS_MAC) stage.setSimpleFullScreen(false); else stage.setFullScreen(false);
    const w = Math.round(workArea.width * .62), h = Math.round(workArea.height * .66);
    stage.setResizable(true); stage.setMinimumSize(480, 320);
    stage.setBounds({ x: workArea.x + Math.round((workArea.width - w) / 2), y: workArea.y + Math.round((workArea.height - h) / 2), width: w, height: h });
  } else if (IS_MAC) stage.setSimpleFullScreen(true);
  else { stage.setBounds(displayById(settings.stageDisplay).bounds); stage.setFullScreen(true); }
  stage.webContents.send('stage-windowed', full);
  setTimeout(syncMenuBar, 300);
}
ipcMain.on('stage-window', toggleStageWindow);
// Share: save the lyric picture to Pictures/Halo and (Settings) copy it, ready to paste into a story or chat.
ipcMain.handle('share-image', (_, data, name) => {
  try {
    const img = nativeImage.createFromDataURL(String(data));
    const dir = path.join(app.getPath('pictures'), 'Halo'); fs.mkdirSync(dir, { recursive: true });
    const safe = String(name || 'lyric').replace(/[\\/:*?"<>|]+/g, '').slice(0, 80).trim() || 'lyric';
    const file = path.join(dir, `${safe} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`);
    fs.writeFileSync(file, img.toPNG());
    if (settings.shareCopy !== false) clipboard.writeImage(img);
    return { ok: true, file, copied: settings.shareCopy !== false };
  } catch (e) { return { ok: false, error: e.message }; }
});
function closeStage() { if (stage && !stage.isDestroyed()) stage.close(); }
// Mac: Halo has no Dock icon, so it never owns the menu bar: while a full-screen view is open, the app that was in
// front before keeps its menus up there. So a strip covers the menu bar (Settings → Full Screen → Menu bar):
//   black  - plain black, joined with the notch and the island: the screen looks like a real full-screen app (default)
//   colour - the view's blurred cover, stepping aside when the mouse goes up to use the menu
//   show   - nothing: the menu bar stays as it is
const menuBarStyle = () => ['black', 'colour', 'show'].includes(settings.menuBarStyle) ? settings.menuBarStyle : settings.menuBarColor === false ? 'show' : 'black';
let barWin = null, barPoll = null, barKind = '';
function syncMenuBar() {
  const fake = !!process.env.HALO_FAKE_MENUBAR, kind = menuBarStyle();
  const d = displayById(settings.stageDisplay), h = fake ? 30 : (hardwareNotch(d) || {}).height || d.workArea.y - d.bounds.y;
  const want = (IS_MAC || fake) && kind !== 'show' && stage && !stage.isDestroyed() && stage.isVisible() && h > 0
    && (IS_MAC ? stage.isSimpleFullScreen() : true);
  if (!want) { clearInterval(barPoll); barPoll = null; if (barWin && !barWin.isDestroyed()) barWin.hide(); return; }
  const b = { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: h };
  if (barWin && !barWin.isDestroyed() && barKind !== kind) barWin.destroy();
  if (!barWin || barWin.isDestroyed()) {
    barKind = kind;
    barWin = new BrowserWindow({ ...b, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false, show: false,
      enableLargerThanScreen: true, backgroundColor: '#000000', webPreferences: { preload: path.join(__dirname, 'preload.js') } });
    // black: clicks stop here (no menu opening unseen underneath); colour: they go through to the menu
    barWin.setIgnoreMouseEvents(kind === 'colour');
    barWin.setAlwaysOnTop(true, 'pop-up-menu');
    if (IS_MAC) barWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (kind === 'colour') barWin.loadFile('lockfx.html', { query: { part: 'bar', sh: String(d.bounds.height) } });
    barWin.on('closed', () => { barWin = null; });
  }
  barWin.setBounds(b);
  clearInterval(barPoll); barPoll = null;
  if (kind === 'colour') barPoll = setInterval(() => { // step aside while the mouse is up at the menu bar
    if (!barWin || barWin.isDestroyed()) return;
    const c = screen.getCursorScreenPoint(), near = c.y < b.y + b.height + 6 && c.x >= b.x && c.x < b.x + b.width;
    if (near && barWin.isVisible()) barWin.hide(); else if (!near && !barWin.isVisible()) barWin.showInactive();
  }, 150);
  barWin.showInactive();
  if (island && !island.isDestroyed() && island.isVisible()) island.moveTop(); // the island stays above the strip
}

// ---------- tray ----------
function trayIcon() {
  const file = path.join(__dirname, 'build', 'icon.png');
  const px = IS_MAC ? 18 : 32;
  if (fs.existsSync(file)) return nativeImage.createFromPath(file).resize({ width: px, height: px, quality: 'best' });
  // 32x32 record icon drawn in code (BGRA).
  const S = 32, buf = Buffer.alloc(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - 15.5, y - 15.5), i = (y * S + x) * 4;
    let a = 0, c = [20, 20, 20];
    if (d < 15) { a = 255; c = (Math.round(d) % 3 === 0) ? [60, 60, 60] : [25, 25, 25]; }
    if (d < 6) c = [140, 80, 255];
    if (d < 1.6) c = [0, 0, 0];
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = a;
  }
  return nativeImage.createFromBitmap(buf, { width: S, height: S });
}
function buildMenu() {
  const radio = (label, key, val, extra) => ({ label, type: 'radio', checked: settings[key] === val, click: () => { settings[key] = val; saveSettings(); buildMenu(); extra && extra(); } });
  const stageItem = (label, mode) => ({ label, click: () => openStage(mode) });
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: track ? `${track.title} — ${track.artist}` : 'Nothing playing', enabled: false },
    { type: 'separator' },
    { label: 'Play / Pause', click: () => sendCmd('toggle') },
    { label: 'Next', click: () => sendCmd('next') },
    { label: 'Previous', click: () => sendCmd('prev') },
    { type: 'separator' },
    { label: 'Show island', type: 'checkbox', checked: settings.island, click: (m) => { settings.island = m.checked; saveSettings(); settings.island ? island.showInactive() : island.hide(); } },
    { label: 'Reset island position', click: () => { settings.islandPos = null; saveSettings(); island.setBounds({ ...islandPosition(), width: ISLAND_W, height: ISLAND_H }); sendIslandShape(); } },
    { label: 'Lyrics (full screen)', submenu: [
      stageItem('Flow — line by line', 'karaoke'),
      stageItem('Stars — constellations', 'stars'),
      stageItem('Lens — words come into focus', 'lens'),
      stageItem('Lens — Liquid Glass', 'lens-liquid'),
      stageItem('Terminal — typed like code', 'terminal'),
      stageItem('Spotlight — one word at a time', 'word'),
      stageItem('Comet — a star on the sung word (Beta)', 'comet'),
      stageItem('Poster — big stacked words', 'poster'),
      stageItem('Metro — words as stations', 'metro'),
      stageItem('Stack — one huge word', 'stack'),
      stageItem('Cloud — words drift away', 'cloud'),
    ] },
    { label: 'Desktop', submenu: [
      stageItem('Turntable', 'turntable'),
      stageItem('Sleeve', 'sleeve'),
      stageItem('Vinyl — drag the record', 'vinyl'),
      stageItem('Fade — cover fading into colour', 'fade'),
    ] },
    ...(IS_MAC ? [] : [stageItem('Lock view   (Ctrl+Alt+L)', 'lock')]),
    { label: IS_MAC ? 'Album cover on lock screen and desktop' : 'Album cover on Windows lock screen', type: 'checkbox', checked: settings.lockCover, click: (m) => {
      settings.lockCover = m.checked; saveSettings();
      if (m.checked) { backupLockScreen(); broadcast('lock-refresh'); } else restoreLockScreen();
    } },
    { label: IS_MAC ? 'Restore my original desktop picture' : 'Restore my original lock screen picture', click: () => { settings.lockCover = false; saveSettings(); restoreLockScreen(); buildMenu(); } },
    ...(IS_MAC ? [
      { label: 'Player on the Mac lock screen', type: 'checkbox', checked: settings.lockWidget !== false, click: (m) => applySetting('lockWidget', m.checked) },
      { label: 'Preview lock-screen player (8 s)', enabled: !!track, click: () => { showLockCard(true); setTimeout(hideLockCard, 8000); } },
    ] : []),
    { label: 'Show lock view when idle while music plays', type: 'checkbox', checked: settings.idleLock, click: (m) => { settings.idleLock = m.checked; saveSettings(); } },
    { label: 'Lyric colour', submenu: [
      radio('Follow album', 'color', 'album'), radio('White', 'color', '#ffffff'), radio('Pink', 'color', '#ff5fa2'),
      radio('Cyan', 'color', '#4de8ff'), radio('Gold', 'color', '#ffc94d'), radio('Green', 'color', '#5dff9a'),
    ] },
    { type: 'separator' },
    { label: 'Wrong lyrics? Search again', enabled: !!track, click: refetchLyrics },
    { label: 'Timer', submenu: [
      ...(timerEnd ? [{ label: `Running: ends at ${new Date(timerEnd).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, enabled: false }, { label: 'Cancel timer', click: () => startTimer(0) }, { type: 'separator' }] : []),
      ...[1, 5, 10, 15, 25, 45, 60].map(m => ({ label: `${m} min`, click: () => startTimer(m) })),
    ] },
    { label: 'Focus timer', submenu: [
      ...(focus ? [{ label: `${focus.phase === 'focus' ? 'Focusing' : 'On a break'}: until ${new Date(focus.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, enabled: false }, { label: 'Stop focus timer', click: () => startFocus(false) }]
        : [{ label: `Start (${settings.focusMins || 25} min focus, ${settings.breakMins || 5} min break)`, click: () => startFocus(true) }]),
    ] },
    { label: 'Sleep timer', submenu: [
      ...(sleepEnd || sleepSong ? [{ label: sleepSong ? 'Pauses after this song' : `Pauses at ${new Date(sleepEnd).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, enabled: false }, { label: 'Cancel sleep timer', click: () => startSleep(0) }, { type: 'separator' }] : []),
      ...[15, 30, 45, 60, 90].map(m => ({ label: `${m} min`, click: () => startSleep(m) })),
      { label: 'End of this song', enabled: !!track, click: () => startSleep('song') },
    ] },
    { label: 'Desktop widget', type: 'checkbox', checked: !!settings.widget, click: (m) => applySetting('widget', m.checked) },
    ...(updateInfo ? [{ label: updateInfo.ready ? `Restart to update to ${updateInfo.version}` : updateInfo.url ? `Download Halo ${updateInfo.version}` : `Downloading Halo ${updateInfo.version}…`, enabled: !!(updateInfo.ready || updateInfo.url), click: () => ipcMain.emit('install-update') }] : []),
    { label: 'Settings…', click: openSettings },
    { label: 'Quit Halo', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

// ---------- settings window ----------
let settingsWin = null;
// Real frosted glass behind the Settings window: macOS vibrancy, or Windows 11's acrylic (22H2, build 22621, and newer).
const nativeGlass = IS_MAC || (process.platform === 'win32' && +require('os').release().split('.')[2] >= 22621);
function openSettings(page) {
  const goTo = () => { if (page && typeof page === 'string' && /^\w+$/.test(page)) settingsWin.webContents.executeJavaScript(`go('${page}')`).catch(() => {}); };
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); goTo(); return; }
  settingsWin = new BrowserWindow({
    width: 900, height: 700, minWidth: 720, minHeight: 460, title: 'Halo Settings', backgroundColor: '#1b2436', autoHideMenuBar: true, resizable: true,
    ...(IS_MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 20 }, vibrancy: 'under-window', visualEffectState: 'active', backgroundColor: '#00000000' }
      : { frame: false, roundedCorners: true, ...(nativeGlass ? { backgroundMaterial: 'acrylic', backgroundColor: '#00000000' } : {}) }),
    icon: trayIcon(), webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  settingsWin.loadFile('settings.html');
  settingsWin.webContents.once('did-finish-load', goTo);
  settingsWin.on('closed', () => { settingsWin = null; });
}
function setAutoStart(on) {
  app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
}
function refetchLyrics() {
  if (!track) return;
  lyricCache.delete(track.key); diskGet(track.key); delete disk[track.key];
  fetchLyrics(track);
}
ipcMain.on('refetch-lyrics', refetchLyrics);
ipcMain.on('settings-window', (_, a) => { if (!settingsWin || settingsWin.isDestroyed()) return; if (a === 'close') settingsWin.close(); if (a === 'min') settingsWin.minimize(); });
function applySetting(k, v) {
  // the Delay belongs to the sound output in use: speakers and Bluetooth headphones lag by different amounts.
  // An output never set uses the Delay for all songs (globalOffset), as before.
  if (k === 'delay') {
    v = Math.max(-3000, Math.min(3000, Math.round(+v || 0)));
    if (outDevice) settings.deviceOffsets = { ...(settings.deviceOffsets || {}), [outDevice]: v }; else settings.globalOffset = v;
    saveSettings(); return;
  }
  // forget what was learned for the player and output in use (or everything, with 'all')
  if (k === 'timingLearnReset') {
    const all = { ...(settings.timingLearn || {}) };
    if (v === 'all') settings.timingLearn = {}; else { delete all[track ? timingCtx(track) : '']; settings.timingLearn = all; }
    saveSettings(); pushAll(); return;
  }
  settings[k] = v;
  if (k === 'realGlass') for (const w of [island, stage]) if (w && !w.isDestroyed() && (IS_MAC || w.isVisible())) applyAffinity(w);
  if (k === 'notchIsland') sendIslandShape();
  if (k === 'island') v ? island.showInactive() : island.hide();
  if (k === 'islandDisplay') { settings.islandPos = null; island.setBounds({ ...islandPosition(), width: ISLAND_W, height: ISLAND_H }); sendIslandShape(); }
  if (k === 'islandStyle') { island.setBounds({ ...islandPosition(), width: ISLAND_W, height: ISLAND_H }); setTimeout(sendIslandShape, 50); }
  if (k === 'shelf' || k === 'shelfClear') { if (k === 'shelfClear') { delete settings.shelfClear; settings.shelfFiles = []; } setTimeout(pushShelf, 50); }
  if (k === 'calUrl' && acts) setTimeout(() => acts.reloadCalendar(), 50);
  if (k === 'resetIsland') { delete settings.resetIsland; settings.islandPos = null; settings.tabY = null; settings.dockX = null; island.setBounds({ ...islandPosition(), width: ISLAND_W, height: ISLAND_H }); sendIslandShape(); }
  if (k === 'stageDisplay' && stage) { const { bounds } = displayById(v); stage.setFullScreen(false); stage.setBounds(bounds); stage.setFullScreen(true); }
  if (k === 'lockCover') { if (v) { backupLockScreen(); lockKey = null; } else restoreLockScreen(); }
  if (k === 'restoreLock') { delete settings.restoreLock; settings.lockCover = false; restoreLockScreen(); }
  if (k === 'autoStart') setAutoStart(v);
  if (k === 'lyricsExtra' || k === 'translateTo') setTimeout(pushAll, 0);
  if (k === 'widget') showWidget(v);
  if (k === 'menuBarColor' || k === 'menuBarStyle') syncMenuBar();
  if (k === 'widgetTop' && widget && !widget.isDestroyed()) widget.setAlwaysOnTop(!!v);
  if (k === 'autoUpdate' && v !== 'off') setTimeout(() => checkUpdates(false), 500);
  if (k === 'lockWidget' && !v) hideLockCard();
  if (k === 'panelDesk') syncDeskPanel();
  if (k === 'lockPreview') { delete settings.lockPreview; showLockCard(true); setTimeout(hideLockCard, 8000); }
  if (k === 'lockCardPos' && lockWins.card && !lockWins.card.isDestroyed()) { const g = lockGeo('card'); lockWins.card.setPosition(g.x, g.y); }
  if (k === 'lockStyle' || k === 'lockStrip' || k === 'edgeLight' || k === 'lockCardPos') { const vis = Object.values(lockWins).some(w => w && !w.isDestroyed() && w.isVisible()); if (vis) showLockCard(true); }
  saveSettings(); buildMenu();
}
function nudge(d) {
  if (!track) return;
  const o = { ...(settings.offsets || {}) }, base = { ...(settings.offsetBase || {}) };
  // A song's own fix is made on top of what Halo had learned at that moment, so remember that amount with it:
  // later changes to the learned timing then don't shift a song you've already put right by hand.
  if (!o[track.key] && d) base[track.key] = learnedFor(timingCtx(track));
  o[track.key] = d === 0 ? 0 : (o[track.key] || 0) + d;
  if (!o[track.key]) { delete o[track.key]; delete base[track.key]; }
  settings.offsets = o; settings.offsetBase = base; saveSettings();
}

// ---------- learning your timing from your [ ] nudges ----------
// Each player on each sound output (say Apple Music on Bluetooth headphones) can run a little early or late
// on every song. Every song you nudge says what the timing should have been; a song you hear for a minute
// without nudging says the timing was fine. Once 3 or more nudged songs agree, Halo applies the middle value
// to every song on that player and output by itself. Settings → Lyrics → Timing for all songs.
const LEARN_KEEP = 12, LEARN_MIN = 3, LEARN_SPREAD = 350, LEARN_OUTLIER = 2500;
function timingCtx(t) { return (t ? t.app : '') + (outDevice ? ' · ' + outDevice : ''); }
function learnedFor(ctx) {
  if (settings.learnTiming === false) return 0;
  const e = settings.timingLearn && settings.timingLearn[ctx];
  return (e && e.v) || 0;
}
// Weighted middle value: half the weight on each side, so a few odd songs can't drag it.
function weightedMedian(s) {
  const a = [...s].sort((x, y) => x.v - y.v), half = a.reduce((n, x) => n + x.w, 0) / 2;
  let acc = 0; for (const x of a) { acc += x.w; if (acc >= half) return x.v; }
  return a.length ? a[a.length - 1].v : 0;
}
function learnValue(samples) {
  const hand = samples.filter(x => x.w >= 1);
  if (hand.length < LEARN_MIN) return 0;
  const m = weightedMedian(samples);
  // the nudged songs must agree: more than half of them within 0.35 s of the middle value
  // (one odd song can't block it; songs split into two camps learn nothing)
  const close = hand.filter(x => Math.abs(x.v - m) <= LEARN_SPREAD).length;
  if (close * 2 <= hand.length || Math.abs(m) < 100) return 0;
  return Math.round(m / 50) * 50;
}
// Called as a song ends (another starts): what did this song teach?
function learnSongEnd(t, reached) {
  if (!t || settings.learnTiming === false || !t.learnCtx) return;
  if (lyrics.status !== 'ok' || !lyrics.lines || !lyrics.lines.length) return; // no synced lyrics: nothing to judge
  const own = (settings.offsets || {})[t.key] || 0;
  if (Math.abs(own) > LEARN_OUTLIER) return; // a big one-off fix: most likely another version of the song
  if (!own && reached < 60000) return;        // skipped early: says nothing
  const base = own ? ((settings.offsetBase || {})[t.key] || 0) : t.learnApplied;
  const all = { ...(settings.timingLearn || {}) }, e = { s: [], v: 0, ...(all[t.learnCtx] || {}) };
  e.s = [...e.s, { v: base + own, w: own ? 1 : 0.3 }].slice(-LEARN_KEEP);
  const before = e.v; e.v = learnValue(e.s);
  all[t.learnCtx] = e; settings.timingLearn = all; saveSettings();
  if (e.v !== before) { console.log('[timing] learned', t.learnCtx, before, '->', e.v); pushAll(); }
}
ipcMain.on('nudge', (_, d) => nudge(+d || 0));
ipcMain.on('sound-onset', (_, t) => { t = +t; if (process.env.HALO_DEBUG_SYNC) console.log('[sync] sound starts', new Date(t).toISOString().slice(17, 23)); if (t > 0 && !onsets.some(o => Math.abs(o - t) < 300)) { onsets.push(t); if (onsets.length > 12) onsets.shift(); } });
ipcMain.on('set-setting', (_, k, v) => applySetting(String(k), v));
ipcMain.on('open-settings', (_, page) => openSettings(page));
// ---------- welcome tour: shown once after installing (and again from Settings → System) ----------
let welcomeWin = null;
function openWelcome() {
  if (welcomeWin && !welcomeWin.isDestroyed()) { welcomeWin.show(); welcomeWin.focus(); return; }
  welcomeWin = new BrowserWindow({ width: 620, height: 500, frame: false, transparent: true, resizable: false, maximizable: false, alwaysOnTop: true, skipTaskbar: false,
    title: 'Welcome to Halo', backgroundColor: '#00000000', hasShadow: false, show: false, icon: trayIcon(), webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  welcomeWin.loadFile('welcome.html');
  welcomeWin.once('ready-to-show', () => { welcomeWin.show(); welcomeWin.focus(); });
  welcomeWin.on('closed', () => { welcomeWin = null; if (!settings.tourSeen) { settings.tourSeen = true; saveSettings(); } });
}
ipcMain.on('welcome', (_, a) => { if (a === 'open') return openWelcome(); if (a === 'done' && welcomeWin && !welcomeWin.isDestroyed()) welcomeWin.close(); });
ipcMain.handle('settings-info', () => ({
  settings, license: lic && lic.status(), platform: process.platform, glassAvailable, nativeGlass, version: app.getVersion(), device: outDevice, track: track && { key: track.key, title: track.title, artist: track.artist, app: track.app },
  displays: screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    label: `Screen ${i + 1}  (${d.size.width}×${d.size.height})${d.id === screen.getPrimaryDisplay().id ? ' — main' : ''}`,
  })),
}));

// ---------- ipc ----------
ipcMain.handle('get-state', () => payload());
ipcMain.on('cmd', (_, c) => sendCmd(String(c)));
ipcMain.on('island-mouse', (_, inside) => { islandInside = !!inside; catchAt = 0; if (island) island.setIgnoreMouseEvents(!inside, { forward: true }); });
ipcMain.on('open-stage', (_, m) => openStage(m));
ipcMain.on('close-stage', () => closeStage());
ipcMain.on('set-mode', (_, m) => { settings.stageMode = m; saveSettings(); if (stage) stage.setAlwaysOnTop(m === 'lock', 'screen-saver'); });

app.whenReady().then(() => {
  if (IS_MAC) { if (app.dock) app.dock.hide(); } else app.setAppUserModelId('Halo');
  loadSettings();
  lic = require('./license').create(app.getPath('userData'), app.getVersion());
  // The key is asked in the Windows installer, never here. Running from the source folder (Start Halo.cmd) needs no key.
  // The activation window only shows when there is no good licence: a Mac's first start, a key switched off on the
  // admin page, a trial that ended, or 30 days without reaching the licence server.
  (async () => {
    if (!app.isPackaged && !process.env.HALO_SHOT_LICENSE) return startApp();
    let st = lic.status();
    if (!st.ok && st.reason === 'offline') { await lic.refresh(); st = lic.status(); }
    if (st.ok) startApp(); else openLicense(st.reason);
  })();
});

// ---------- licence ----------
// Without a good licence Halo stays locked. Closing the activation window then quits Halo.
let lic = null, licWin = null, started = false, acts = null;
function openLicense(why = 'none') {
  if (licWin && !licWin.isDestroyed()) { licWin.show(); licWin.focus(); return; }
  licWin = new BrowserWindow({ width: 500, height: 470, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, alwaysOnTop: true,
    title: 'Activate Halo', backgroundColor: '#00000000', hasShadow: false, show: false, center: true, icon: trayIcon(), webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  licWin.loadFile('license.html', { query: { why } });
  licWin.once('ready-to-show', () => { licWin.show(); licWin.focus(); });
  // Dev only: HALO_SHOT_LICENSE screenshots the window, a wrong key, then HALO_TEST_KEY being accepted.
  if (process.env.HALO_SHOT_LICENSE && why !== 'change') licWin.webContents.once('did-finish-load', async () => {
    const dir = process.env.HALO_SHOTS, wait = (ms) => new Promise(r => setTimeout(r, ms)), w = licWin;
    const shot = async (n) => fs.writeFileSync(path.join(dir, n + '.png'), (await w.webContents.capturePage()).toPNG());
    await wait(1200); await shot('lic-1-' + why);
    await w.webContents.executeJavaScript(`fillKey('ABCD1234EFGH5678'); go()`); await wait(700); await shot('lic-2-wrong');
    if (process.env.HALO_TEST_KEY) { await w.webContents.executeJavaScript(`fillKey(${JSON.stringify(process.env.HALO_TEST_KEY)}); go()`); await wait(500); await shot('lic-3-ok'); }
  });
  licWin.on('closed', () => { licWin = null; if (!started) { if (lic.status().ok) startApp(); else { app.isQuitting = true; app.quit(); } } });
}
ipcMain.handle('license', (_, a, k) => {
  if (a === 'activate') return lic.activate(k).then(r => { if (r.ok && started) setTimeout(() => broadcast('settings', settings), 50); return r; });
  if (a === 'status') return lic.status();
  if (a === 'open') return openLicense('change');
  if ((a === 'done' || a === 'close') && licWin && !licWin.isDestroyed()) licWin.close();
});
// Trial: a reminder in the last week, and lock again once it ends.
async function checkLicense() {
  await lic.refresh();
  const s = lic.status();
  if (!s.ok) { app.isQuitting = true; app.relaunch(); app.exit(0); return; } // starts again at the activation window
  if (s.kind === 'trial' && s.daysLeft <= 7) {
    const today = new Date().toDateString();
    if (settings.licWarned !== today && Notification.isSupported()) {
      settings.licWarned = today; saveSettings();
      const n = new Notification({ title: s.daysLeft <= 1 ? 'Your Halo trial ends today' : `Your Halo trial ends in ${s.daysLeft} days`, body: 'Ask the person who gave you Halo for a licence key. Click to enter one.' });
      n.on('click', () => openLicense('change')); n.show();
    }
  }
}

function startApp() {
  if (started) return;
  started = true;
  if (app.isPackaged && !process.env.HALO_SHOTS) { setTimeout(checkLicense, 8000); setInterval(checkLicense, 6 * 3600e3); }
  acts = require('./activities').create({ app, clipboard, nativeImage, isMac: IS_MAC, getSettings: () => settings, emit: islandEvent });
  watchDrops();
  if (settings.autoStart) setAutoStart(true);
  createIsland();
  if (settings.widget) setTimeout(() => showWidget(true), 1200);
  if (!settings.tourSeen && !process.env.HALO_SHOTS) setTimeout(openWelcome, 2500);
  if (app.isPackaged) { setTimeout(() => checkUpdates(false), 20000); setInterval(() => checkUpdates(false), 6 * 3600e3); }
  startHelper();
  if (settings.lockCover) setTimeout(backupLockScreen, 1500);
  tray = new Tray(trayIcon());
  tray.setToolTip('Halo');
  buildMenu();
  tray.on('click', () => openStage());
  setInterval(buildMenu, 5000); // keep the "now playing" label fresh

  if (!IS_MAC) globalShortcut.register('Control+Alt+L', () => openStage('lock'));
  globalShortcut.register('Control+Alt+K', () => openStage(settings.stageMode === 'lock' ? 'karaoke' : undefined));
  globalShortcut.register('Control+Alt+Space', () => sendCmd('toggle'));
  globalShortcut.register('Control+Alt+[', () => nudge(250));
  globalShortcut.register('Control+Alt+]', () => nudge(-250));

  // Beat detection listens to the PC's own sound output (loopback); nothing leaves the PC.
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then(src => cb({ video: src[0], audio: 'loopback' })).catch(() => cb({}));
  });

  // Lock view after being idle while music plays (like a lock screen).
  setInterval(() => {
    if (!IS_MAC || !settings.idleLock || !playing || stage) return;
    if (powerMonitor.getSystemIdleTime() >= settings.idleSeconds) openStage('lock');
  }, 5000);
  // Windows' own lock / sleep: re-sync after coming back.
  powerMonitor.on('unlock-screen', () => { hideLockCard(); pushAll(); });
  // Mac: the Now Playing card on the real lock screen.
  powerMonitor.on('lock-screen', () => showLockCard());

  // Dev only: HALO_SHOTS=<folder> saves a screenshot of the island and every view, then quits.
  if (process.env.HALO_SHOTS) setTimeout(async () => {
    const dir = process.env.HALO_SHOTS, wait = (ms) => new Promise(r => setTimeout(r, ms));
    if (process.env.HALO_TEST_LRC && track && (lyrics.status !== 'ok' || process.env.HALO_TEST_LRC_FORCE)) { // test lyrics so the word-by-word views have something to show
      lyrics = { status: 'ok', lines: parseLrc(fs.readFileSync(process.env.HALO_TEST_LRC, 'utf8'), track.dur) };
      lyricCache.set(track.key, lyrics); pushAll();
    }
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...payload(), track: track && { ...track, cover: !!track.cover } }, null, 1));
    fs.writeFileSync(path.join(dir, 'island.png'), (await island.webContents.capturePage()).toPNG());
    if (process.env.HALO_SHOT_ISLANDS) { // every shape, the activities and the shelf
      const ishot = async (n) => { island.webContents.invalidate(); await wait(150); fs.writeFileSync(path.join(dir, 'is-' + n + '.png'), (await island.webContents.capturePage()).toPNG()); };
      const js = (c) => island.webContents.executeJavaScript(c);
      if (!track) { track = { key: 'Test|Halo', title: 'Test song', artist: 'Halo', dur: 200000, app: 'Spotify', cover: null }; playing = true; basePos = 60000; baseAt = Date.now(); }
      testFreeze = true; pushAll(); await wait(500);
      const f1 = path.join(__dirname, 'README.md'), f2 = path.join(__dirname, 'build', 'icon.png');
      settings.shelfFiles = [f1, f2]; await pushShelf();
      for (const st of ['pill', 'bubble', 'line', 'tab', 'dock']) {
        applySetting('islandStyle', st); await wait(900); await ishot(st + '-1');
        await js("setMode('full')"); await wait(900); await ishot(st + '-2');
        await js("setMode('compact')"); await wait(700);
      }
      applySetting('islandStyle', 'pill'); await wait(800);
      startFocus(true); islandEvent({ kind: 'acts', acts: { dl: { name: 'big.zip', size: 48e6, n: 1 }, cam: 'Zoom', meet: { title: 'Standup', start: Date.now() + 7 * 60e3 } } }); await wait(1200); await ishot('acts');
      const evs = [['download', { name: 'Halo-Setup-1.2.0.exe', path: f1, size: 98e6 }], ['shot', { path: f2, thumb: nativeImage.createFromPath(f2).resize({ height: 72 }).toDataURL() }],
        ['copy', { text: 'and I just keep on singing all night long' }], ['cam', { app: 'Zoom' }], ['device', { name: 'WH-1000XM4', head: true, battery: 70 }],
        ['meet', { title: 'Design review', start: Date.now() + 9 * 60e3 }], ['focus', { phase: 'break', mins: 5, round: 1 }]];
      for (const [k, e] of evs) { islandEvent({ kind: k, ...e }); await wait(700); await ishot('ev-' + k); }
      await js("pill.classList.add('dropping'); pill.classList.remove('hidden')"); await wait(600); await ishot('drop');
      await js("pill.classList.remove('dropping')"); startFocus(false); islandEvent({ kind: 'acts', acts: {} });
      if (settingsWin) settingsWin.close();
      openSettings('island'); await wait(2500);
      for (const [pg, y] of [['island', 0], ['island', 700], ['island', 1300], ['timers', 0]]) {
        await settingsWin.webContents.executeJavaScript(`go('${pg}'); document.querySelector('.page[data-page="${pg}"]').scrollTop = ${y}; document.querySelectorAll('main, .main, .content').forEach(e => e.scrollTop = ${y})`); await wait(700);
        settingsWin.webContents.invalidate(); await wait(200);
        fs.writeFileSync(path.join(dir, `is-set-${pg}-${y}.png`), (await settingsWin.webContents.capturePage()).toPNG());
      }
      app.isQuitting = true; app.quit(); return;
    }
    await island.webContents.executeJavaScript("setMode('full')"); await wait(900);
    fs.writeFileSync(path.join(dir, 'island-full.png'), (await island.webContents.capturePage()).toPNG());
    const modes = (process.env.HALO_SHOT_MODES || 'karaoke,stars,lens,terminal,word,turntable,sleeve,lock').split(',');
    for (const m of modes) {
      const wallBefore = settings.lockWallpaper;
      if (m === 'lock-wall') applySetting('lockWallpaper', true);
      openStage(m === 'lock-wall' ? 'lock' : m); await wait(2500);
      if (!stage) break;
      fs.writeFileSync(path.join(dir, `${m}.png`), (await stage.webContents.capturePage()).toPNG());
      if (m === 'lock-wall') applySetting('lockWallpaper', wallBefore);
      if (m === 'word') console.log('[word]', JSON.stringify(await stage.webContents.executeJavaScript('({ wfx: !!wfx, gl: $("#v-word").classList.contains("gl"), cover: !!(H.s.track && H.s.track.cover), coverStart: H.s.track && H.s.track.cover && H.s.track.cover.slice(0, 30) })')));
      if (m === 'word' && process.env.HALO_SHOT_TOUCH) { // drag a glass piece, then click the clear picture, then the desktop background
        const ev = (type, x, y) => `$('#v-word').dispatchEvent(new PointerEvent('${type}', { clientX: ${x}, clientY: ${y}, button: 0, bubbles: true, pointerId: 1 }));`;
        const B = await stage.webContents.executeJavaScript('(() => { const W = innerWidth, Hh = innerHeight; return { W, Hh } })()');
        await stage.webContents.executeJavaScript(ev('pointermove', B.W * .3, B.Hh * .5) + ev('pointerdown', B.W * .3, B.Hh * .5));
        for (let k = 1; k <= 12; k++) { await stage.webContents.executeJavaScript(ev('pointermove', B.W * (.3 + k * .03), B.Hh * (.5 - k * .015))); await wait(40); }
        fs.writeFileSync(path.join(dir, 'word-drag.png'), (await stage.webContents.capturePage()).toPNG());
        await stage.webContents.executeJavaScript(ev('pointerup', B.W * .66, B.Hh * .32)); await wait(1500);
        await stage.webContents.executeJavaScript(ev('pointermove', B.W * .5, B.Hh * .85) + ev('pointerdown', B.W * .5, B.Hh * .85) + ev('pointerup', B.W * .5, B.Hh * .85)); await wait(250);
        fs.writeFileSync(path.join(dir, 'word-click.png'), (await stage.webContents.capturePage()).toPNG());
        const before = settings.wordBg; applySetting('wordBg', 'desktop'); await wait(2500);
        fs.writeFileSync(path.join(dir, 'word-desktop.png'), (await stage.webContents.capturePage()).toPNG());
        applySetting('wordBg', before || 'cover');
      }
      if (m === 'word') for (const k of [1, 2, 3, 4]) { await wait(350); fs.writeFileSync(path.join(dir, `word-${k}.png`), (await stage.webContents.capturePage()).toPNG()); }
      if (process.env.HALO_SHOT_BEAT) console.log('[beat]', m, JSON.stringify(await stage.webContents.executeJavaScript('({on: H._beatOn, level: +H.level.toFixed(3), bass: +H.bass.toFixed(3), bins: H.bins ? Math.max(...H.bins) : null})')));
    }
    if (process.env.HALO_SHOT_LENSFX && lyrics.lines.length > 8 && stage) { // line-change animations in Lens and Flow
      for (const m of ['lens', 'karaoke']) {
        openStage(m); await wait(1500); if (!stage) break;
        const js = m === 'lens'
          ? "(() => { const i = Math.max(1, H.lineIndex()); drawLens(H.pos(), i + 1, true); return { outgoing: document.querySelectorAll('.lens-out').length, lineAnims: $('#lens-line').getAnimations().length, nextAnims: $('#lens-next').getAnimations().length }; })()"
          : "(() => { const on = document.querySelector('.kl.on'); const cs = getComputedStyle(on); return { filter: cs.filter, transition: cs.transitionProperty }; })()";
        console.log('[fx]', m, JSON.stringify(await stage.webContents.executeJavaScript(js)));
        await wait(200);
        fs.writeFileSync(path.join(dir, `fx-${m}.png`), (await stage.webContents.capturePage()).toPNG());
      }
      const before = { glassSize: settings.glassSize, lensStyle: settings.lensStyle };
      for (const [gs, m] of [[1, 'karaoke'], [1.6, 'karaoke'], [1, 'lens-liquid'], [1.6, 'lens-liquid']]) {
        applySetting('glassSize', gs); openStage(m); await wait(2200); if (!stage) break;
        fs.writeFileSync(path.join(dir, `size-${m}-${gs}.png`), (await stage.webContents.capturePage()).toPNG());
      }
      applySetting('glassSize', before.glassSize); applySetting('lensStyle', before.lensStyle);
    }
    if (modes.includes('stars') && lyrics.lines.length > 8 && stage) { // a few different lines, frozen near their end
      openStage('stars'); testFreeze = true;
      for (const i of [0, 2, 5, 7, 9, 12, 14, 17]) {
        const ln = lyrics.lines[i]; if (!ln) continue;
        playing = false; basePos = ln.end - 50; baseAt = Date.now(); pushAll(); await wait(1500);
        if (stage) fs.writeFileSync(path.join(dir, `stars-${i}.png`), (await stage.webContents.capturePage()).toPNG());
      }
    }
    if (process.env.HALO_SHOT_ESC) { // Esc pressed once shows a hint; F makes a window
      const log = (...a) => fs.appendFileSync(path.join(dir, 'esc.log'), a.join(' ') + '\n');
      log('[esc] stage open at start:', !!stage);
      if (!stage) { openStage('word'); await wait(2500); }
      await stage.webContents.executeJavaScript('onEsc()'); await wait(400);
      log('[esc] after one Esc, still open:', !!stage);
      if (stage) fs.writeFileSync(path.join(dir, 'esc-once.png'), (await stage.webContents.capturePage()).toPNG());
      toggleStageWindow(); await wait(1500);
      log('[esc] windowed bounds:', stage && JSON.stringify(stage.getBounds()), 'full:', stage && stage.isFullScreen());
      if (stage) fs.writeFileSync(path.join(dir, 'windowed.png'), (await stage.webContents.capturePage()).toPNG());
      toggleStageWindow(); await wait(1500);
      log('[esc] back to full:', stage && stage.isFullScreen());
      await stage.webContents.executeJavaScript('onEsc(); onEsc()'); await wait(800);
      log('[esc] after two Esc, closed:', !stage);
    }
    if (process.env.HALO_SHOT_NEW) { // the newer features, one by one, with a log
      const log = (...a) => fs.appendFileSync(path.join(dir, 'new.log'), a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n');
      app.setPath('pictures', dir);
      const shot = async (w, name) => { if (!w || w.isDestroyed()) return log('no window for', name); w.webContents.invalidate(); await wait(300); fs.writeFileSync(path.join(dir, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
      log('track', track && track.title, 'lyrics', lyrics.status, lyrics.lines.length);
      for (const mode of ['both', 'roman', 'translate']) {
        applySetting('lyricsExtra', mode); await wait(mode === 'translate' ? 6000 : 800);
        const v = viewLyrics(); log(mode, 'lines with sub:', v.lines.filter(l => l.sub).length, 'sample:', (v.lines.find(l => l.sub) || v.lines.find(l => !l.gap) || {}).sub || (v.lines.find(l => !l.gap) || {}).text);
        openStage('karaoke'); await wait(2200); await shot(stage, 'flow-' + mode);
      }
      openStage('lens'); await wait(2000); await shot(stage, 'lens-translate');
      await stage.webContents.executeJavaScript('ctlPoke({clientY: 10})'); await wait(800); await shot(stage, 'controlbar');
      const shareRes = await stage.webContents.executeJavaScript('shareLyric().then(() => true)'); await wait(1500);
      const saved = fs.existsSync(path.join(dir, 'Halo')) ? fs.readdirSync(path.join(dir, 'Halo')) : [];
      log('share saved:', saved);
      applySetting('shareFormat', 'wide'); await stage.webContents.executeJavaScript('shareLyric()'); await wait(1500);
      applySetting('shareFormat', 'story');
      applySetting('lyricsExtra', 'off');
      closeStage();
      applySetting('widget', true); await wait(2500); await shot(widget, 'widget');
      log('widget bounds', widget && widget.getBounds());
      startTimer(5); await wait(1200); await shot(island, 'island-timer');
      islandEvent({ kind: 'volume', v: 42, mute: false }); await wait(500); await shot(island, 'island-volume');
      await wait(2000);
      islandEvent({ kind: 'timer-done', mins: 5 }); await wait(600); await shot(island, 'island-timerdone');
      startTimer(0); startSleep(30); log('sleep', sleepEnd > Date.now()); startSleep(0);
      log('volume now', volume);
      applySetting('widget', false);
      log('update check', await checkUpdates(true));
      openSettings(); await wait(2500);
      applySetting('widget', true); await wait(1500);
      settingsWin.show(); settingsWin.focus(); await wait(1500);
      { const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: screen.getPrimaryDisplay().size }); if (src[0]) fs.writeFileSync(path.join(dir, 'screen.png'), src[0].thumbnail.toPNG()); }
      applySetting('widget', false);
      for (const pg of ['timers', 'share', 'widget', 'lyrics', 'system', 'island', 'lock']) {
        settingsWin.show(); settingsWin.focus(); settingsWin.moveTop(); await settingsWin.webContents.executeJavaScript(`go('${pg}')`); await wait(800); await shot(settingsWin, 'set-' + pg);
      }
    }
    if (process.env.HALO_SHOT_STEP1) { // island visibility, hover, seek bar, Views grid, clamping, lyric colours
      const log = (...a) => fs.appendFileSync(path.join(dir, 'step1.log'), a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n');
      const shot = async (w, name) => { if (!w || w.isDestroyed()) return log('no window for', name); w.webContents.invalidate(); await wait(300); fs.writeFileSync(path.join(dir, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
      const ij = (js) => island.webContents.executeJavaScript(js);
      log('track', track && track.title, 'playing', playing);
      await ij("setMode('full')"); await wait(800); await shot(island, 's1-full');
      // seek bar hit area: points 8 px above and below the thin rail still land on it
      log('seek hits', await ij("(() => { const r = $('seek').querySelector('.rail').getBoundingClientRect(), y = r.top + r.height / 2, x = r.left + r.width * .4; return [-8, 0, 8].map(d => !!(document.elementFromPoint(x, y + d) || {}).closest && !!document.elementFromPoint(x, y + d).closest('#seek')); })()"));
      // scrubbing (no release, so the real song is not moved)
      await ij("(() => { const r = $('seek').getBoundingClientRect(), y = r.top + r.height / 2; const ev = (t, x) => $('seek').dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, button: 0, bubbles: true, pointerId: 7 })); ev('pointerdown', r.left + r.width * .3); ev('pointermove', r.left + r.width * .62); $('seek').classList.add('scrub'); })()");
      await wait(300); await shot(island, 's1-scrub');
      log('scrub', await ij("({ fill: $('fill').style.width, cur: $('cur').textContent, tip: $('tip').textContent, mode })"));
      await ij("$('seek').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 7 }))");
      // Views grid and pinning
      await ij("pill.classList.add('viewing')"); await wait(600); await shot(island, 's1-views');
      await ij("togglePin('stars')"); await wait(600); log('favs after pin', settings.islandFavs);
      await ij("pill.classList.remove('viewing')"); await wait(500); await shot(island, 's1-full-pinned');
      // hover opens the full player
      await ij("setMode('compact')"); applySetting('islandHover', 'full'); applySetting('islandOpen', 'instant'); saveSettings(); await wait(400);
      await ij("pill.dispatchEvent(new MouseEvent('mouseenter'))"); await wait(700); log('hover full -> mode', await ij('mode'));
      await ij("hover = false; setMode('compact')"); applySetting('islandHover', 'peek'); saveSettings(); await wait(400);
      await ij("pill.dispatchEvent(new MouseEvent('mouseenter'))"); await wait(700); log('hover peek -> mode', await ij('mode'));
      await ij("hover = false; setMode('compact')"); await wait(400);
      // when to show
      for (const v of ['loaded', 'playing', 'alerts']) { applySetting('islandShow', v); saveSettings(); await wait(800); log('show', v, 'hidden:', await ij("pill.classList.contains('hidden')"), 'playing', playing); }
      startTimer(5); await wait(900); log('alerts + timer hidden:', await ij("pill.classList.contains('hidden')")); await shot(island, 's1-alerts-timer'); startTimer(0);
      await wait(900); log('alerts, no timer, hidden:', await ij("pill.classList.contains('hidden')"));
      applySetting('islandShow', 'loaded'); saveSettings();
      // keep on screen
      const wa = screen.getPrimaryDisplay().workArea;
      log('workArea', wa, 'off left/bottom ->', keepOnScreen(wa.x - 900, wa.y + wa.height + 400), 'off right/top ->', keepOnScreen(wa.x + wa.width + 500, wa.y - 300), 'inside ->', keepOnScreen(wa.x + 300, wa.y + 200));
      // lyric colours
      applySetting('color', '#ffd60a'); applySetting('lyricUnsung', 'tint'); applySetting('lyricGlow', true); saveSettings();
      openStage('karaoke'); await wait(2500); await shot(stage, 's1-flow-gold');
      log('stage vars', await stage.webContents.executeJavaScript("({ a: getComputedStyle(document.documentElement).getPropertyValue('--accent'), u: getComputedStyle(document.documentElement).getPropertyValue('--unsung'), glow: document.documentElement.classList.contains('lglow') })"));
      await ij("setMode('full')"); await wait(800); await shot(island, 's1-full-gold');
      closeStage(); openSettings(); await wait(2500);
      for (const pg of ['island', 'lyrics']) { settingsWin.show(); settingsWin.focus(); settingsWin.moveTop(); await settingsWin.webContents.executeJavaScript(`go('${pg}')`); await wait(800); await shot(settingsWin, 's1-set-' + pg); }
    }
    if (process.env.HALO_SHOT_PANEL) { // side panel: in views, the timer list, on the desktop edge, on the lock screen, Settings
      const log = (...a) => fs.appendFileSync(path.join(dir, 'panel.log'), a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n');
      const grab = async (name) => { const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: screen.getPrimaryDisplay().size }); if (src[0]) fs.writeFileSync(path.join(dir, name + '.png'), src[0].thumbnail.toPNG()); };
      const shot = async (w, name) => { if (!w || w.isDestroyed()) return log('no window for', name); w.webContents.invalidate(); await wait(300); fs.writeFileSync(path.join(dir, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
      log('track', track && track.title, 'shuffle', track && track.shuffle, 'repeat', track && track.repeat, 'volume', volume);
      applySetting('panelViews', true);
      for (const m of ['karaoke', 'turntable', 'word', 'lens']) { openStage(m); await wait(2600); await shot(stage, 'p-view-' + m); }
      log('view --pl', await stage.webContents.executeJavaScript("getComputedStyle(document.body).getPropertyValue('--pl')"));
      await stage.webContents.executeJavaScript("document.querySelector('#sidepanel [data-m=\"timer\"]').click()"); await wait(500); await shot(stage, 'p-view-timermenu');
      await stage.webContents.executeJavaScript("document.querySelector('#sidepanel .hp-menu .bk').click()");
      applySetting('panelViews', false); closeStage(); await wait(1500);
      log('desk panel', !!panelWin, panelWin && panelWin.isVisible(), panelWin && panelWin.getBounds());
      if (panelWin) { await panelWin.webContents.executeJavaScript("document.body.classList.add('out')"); await wait(900); await grab('p-desk'); await panelWin.webContents.executeJavaScript("document.body.classList.remove('out')"); }
      applySetting('lockStyle', 'card'); showLockCard(true); await wait(2500); await grab('p-lock');
      log('lock strip', lockWins.strip && lockWins.strip.getBounds()); hideLockCard();
      openSettings(); await wait(2500); settingsWin.show(); settingsWin.focus(); settingsWin.moveTop();
      await settingsWin.webContents.executeJavaScript(`document.querySelectorAll('.macOnly').forEach(r => r.style.display = ''); go('panel')`); await wait(800); await shot(settingsWin, 'p-settings');
    }
    if (process.env.HALO_SHOT_VIEWS2) { // the newer views, fed fixed test lyrics and their own clock so the song playing doesn't matter
      const shot = async (w, name) => { if (!w || w.isDestroyed()) return; w.webContents.invalidate(); await wait(300); fs.writeFileSync(path.join(dir, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
      const L = parseLrc(fs.readFileSync(process.env.HALO_TEST_LRC, 'utf8'), 600000);
      const at = +(process.env.HALO_SHOT_AT || 9000);
      const inject = `(() => { const L = ${JSON.stringify(L)}; const t0 = performance.now() - ${at};
        const u = H.update.bind(H); H.update = (s) => u({ ...s, playing: true, lyrics: { status: 'ok', lines: L } });
        H.pos = () => performance.now() - t0; H.rawPos = H.pos; H.update(H.s); rebuild(); HV.reset(); })()`;
      for (const m of (process.env.HALO_SHOT_V2MODES || 'comet,poster,metro,stack,cloud,vinyl,fade').split(',')) {
        closeStage(); await wait(700); openStage(m); await wait(2200);
        await stage.webContents.executeJavaScript(inject); await wait(1600); await shot(stage, 'v2-' + m);
        await wait(900); await shot(stage, 'v2-' + m + '-b');
        if (process.env.HALO_SHOT_FPS) fs.appendFileSync(path.join(dir, 'fps.txt'), m + ' ' + JSON.stringify(await stage.webContents.executeJavaScript('new Promise(r => { const ts = []; const f = (t) => { ts.push(t); if (ts.length < 180) requestAnimationFrame(f); else { const d = ts.slice(1).map((t, i) => t - ts[i]); d.sort((a, b) => a - b); r({ fps: Math.round(1000 * (ts.length - 1) / (ts[ts.length - 1] - ts[0])), p95: +d[Math.floor(d.length * .95)].toFixed(1), worst: +d[d.length - 1].toFixed(1) }); } }; requestAnimationFrame(f); })')) + String.fromCharCode(10));
        if (m === 'karaoke' || m === 'lens') { // catch the new-line animation part-way
          await stage.webContents.executeJavaScript(m === 'karaoke' ? "lineAnim(document.querySelector('#k-lines .kl.on'))" : "lineAnim(document.querySelector('#lens-line'), 'span')");
          await wait(90); await shot(stage, 'v2-' + m + '-anim');
        }
      }
      if (process.env.HALO_FAKE_MENUBAR) {
        await wait(800); const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: screen.getPrimaryDisplay().size });
        if (src[0]) fs.writeFileSync(path.join(dir, 'v2-menubar.png'), src[0].thumbnail.crop({ x: 0, y: 0, width: 1920, height: 120 }).toPNG());
      }
      closeStage(); openSettings('lyrics'); await wait(2500); settingsWin.show(); settingsWin.focus();
      await settingsWin.webContents.executeJavaScript("document.querySelector('#lineAnim [data-v=jelly]').click()"); await wait(140); await shot(settingsWin, 'v2-settings-anim');
      await wait(1500); await shot(settingsWin, 'v2-settings');
      await settingsWin.webContents.executeJavaScript("document.querySelector('#lineAnim [data-v=bounce]').click()");
    }
    if (process.env.HALO_SHOT_SCRUB) { // drag the Turntable / Vinyl record with real mouse input and see where it seeks
      for (const m of ['turntable', 'vinyl']) {
        closeStage(); await wait(700); openStage(m); await wait(2500);
        const r = await stage.webContents.executeJavaScript(`(() => { const e = document.querySelector(${JSON.stringify(m === 'turntable' ? '#v-turntable .vinyl' : '#vy-disc')}).getBoundingClientRect(); const cx = e.left + e.width / 2, cy = e.top + e.height / 2, R = Math.min(e.width, e.height) * .38; const hit = document.elementFromPoint(cx + R, cy); return { cx, cy, R, hit: hit && (hit.id || hit.className), pos: H.rawPos(), track: !!H.s.track }; })()`);
        const before = r.pos;
        const ev = (type, x, y) => stage.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
        ev('mouseMove', r.cx + r.R, r.cy); ev('mouseDown', r.cx + r.R, r.cy);
        for (let k = 1; k <= 30; k++) { const a = k / 30 * Math.PI * 1.5; ev('mouseMove', r.cx + Math.cos(a) * r.R, r.cy + Math.sin(a) * r.R); await wait(16); }
        ev('mouseUp', r.cx + Math.cos(Math.PI * 1.5) * r.R, r.cy + Math.sin(Math.PI * 1.5) * r.R); await wait(400);
        const after = await stage.webContents.executeJavaScript('H.rawPos()');
        fs.appendFileSync(path.join(dir, 'scrub.txt'), m + ' ' + JSON.stringify(r) + ' before ' + Math.round(before) + ' after ' + Math.round(after) + ' basePos ' + basePos + String.fromCharCode(10));
      }
      closeStage();
    }
    if (process.env.HALO_SHOT_WELCOME) { // the welcome tour, a tip in a view, and Settings → System
      const shot = async (w, name) => { if (!w || w.isDestroyed()) return; w.webContents.invalidate(); await wait(300); fs.writeFileSync(path.join(dir, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
      fs.writeFileSync(path.join(dir, 'w-defaults.json'), JSON.stringify({ edgeLight: settings.edgeLight, panelDesk: settings.panelDesk, islandFavs: settings.islandFavs, tourSeen: settings.tourSeen }));
      openWelcome(); await wait(2000);
      for (let k = 0; k < 6; k++) { await welcomeWin.webContents.executeJavaScript('goStep(' + k + ')'); await wait(700); await shot(welcomeWin, 'w-step' + k); }
      await welcomeWin.webContents.executeJavaScript("document.getElementById('next').click()"); await wait(800);
      fs.appendFileSync(path.join(dir, 'w-defaults.json'), ' after done: tourSeen ' + settings.tourSeen + ' window ' + !!welcomeWin);
      closeStage(); await wait(1000); applySetting('tipAt', 0); saveSettings(); openStage('karaoke'); await wait(8000); await shot(stage, 'w-tip'); closeStage(); await wait(800);
      openSettings('system'); await wait(2500); await shot(settingsWin, 'w-settings');
    }
    if (process.env.HALO_SHOT_EDGE) { // edge light styles in a full-screen view, then the Settings page
      const shot = async (w, name) => { if (!w || w.isDestroyed()) return; w.webContents.invalidate(); await wait(300); fs.writeFileSync(path.join(dir, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
      for (const m of ['run', 'steady', 'pulse']) { applySetting('edgeLight', m); openStage('karaoke'); await wait(2500); await shot(stage, 'e-' + m); if (m === 'run') { await wait(700); await shot(stage, 'e-run-2'); } }
      applySetting('edgeLight', 'beat'); closeStage();
      openSettings(); await wait(2500); settingsWin.show(); settingsWin.focus(); settingsWin.moveTop();
      applySetting('edgeLight', 'run'); await settingsWin.webContents.executeJavaScript(`go('beat')`); await wait(1200); await shot(settingsWin, 'e-settings');
      applySetting('edgeLight', 'beat');
    }
    if (process.env.HALO_SHOT_LOCK) { // Mac lock screen layers, over a pretend lock screen (clock and user picture drawn like macOS)
      const log = (...a) => fs.appendFileSync(path.join(dir, 'lock.log'), a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n');
      const grab = async (name) => { const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: screen.getPrimaryDisplay().size }); if (src[0]) fs.writeFileSync(path.join(dir, name + '.png'), src[0].thumbnail.toPNG()); };
      const shot = async (w, name) => { if (!w || w.isDestroyed()) return log('no window for', name); w.webContents.invalidate(); await wait(300); fs.writeFileSync(path.join(dir, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
      log('track', track && track.title, 'lyrics', lyrics.status, lyrics.lines.length);
      await island.webContents.executeJavaScript("setMode('full')"); await wait(900); await shot(island, 'k-island-full');
      await island.webContents.executeJavaScript("pill.classList.add('viewing')"); await wait(700); await shot(island, 'k-island-views');
      await island.webContents.executeJavaScript("pill.classList.remove('viewing'); setMode('compact')");
      const { bounds: B } = screen.getPrimaryDisplay();
      const back = new BrowserWindow({ ...B, frame: false, show: false, skipTaskbar: true, backgroundColor: '#000', webPreferences: { contextIsolation: true } });
      back.setAlwaysOnTop(true, 'floating');
      const now = new Date(), hh = now.getHours() % 12 || 12, mm = String(now.getMinutes()).padStart(2, '0');
      for (const st of ['card', 'stack', 'cloud']) {
        applySetting('lockStyle', st); applySetting('lockStrip', true);
        const pic = await island.webContents.executeJavaScript(`composeLock(H.s.track, '${st}')`);
        const html = `<body style="margin:0;height:100vh;background:#000 url('${pic}') center/cover;font-family:-apple-system,'Segoe UI';color:#fff;overflow:hidden">
          <div style="position:absolute;top:9%;width:100%;text-align:center;font-size:2.6vh;font-weight:600;opacity:.8">${now.toDateString().slice(0, 10)}</div>
          <div style="position:absolute;top:12%;width:100%;text-align:center;font-size:13vh;font-weight:700;opacity:.82;letter-spacing:-.02em">${hh}:${mm}</div>
          <div style="position:absolute;top:83%;left:50%;transform:translateX(-50%);width:5vh;height:5vh;border-radius:50%;background:#89a"></div>
          <div style="position:absolute;top:89%;width:100%;text-align:center;font-size:1.5vh;opacity:.8">Touch ID or Enter Password</div></body>`;
        await back.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); back.showInactive(); await wait(600);
        showLockCard(true); await wait(st === 'card' ? 2500 : 3500);
        log(st, 'windows', Object.entries(lockWins).filter(([, w]) => w && !w.isDestroyed() && w.isVisible()).map(([k, w]) => [k, w.getBounds()]));
        await grab('k-lock-' + st);
        if (st !== 'card') { await wait(900); await grab('k-lock-' + st + '-2'); }
        hideLockCard();
      }
      back.close();
      applySetting('lockStyle', 'card');
      openSettings(); await wait(2500);
      settingsWin.show(); settingsWin.focus(); settingsWin.moveTop();
      await settingsWin.webContents.executeJavaScript(`document.querySelectorAll('.macOnly').forEach(r => r.style.display = ''); go('lock')`); await wait(800); await shot(settingsWin, 'k-set-lock');
      await settingsWin.webContents.executeJavaScript(`go('now')`); await wait(800); await shot(settingsWin, 'k-set-now');
      await settingsWin.webContents.executeJavaScript(`go('island')`); await wait(800); await shot(settingsWin, 'k-set-island');
    }
    closeStage(); openSettings(); await wait(2000);
    if (settingsWin) fs.writeFileSync(path.join(dir, 'settings.png'), (await settingsWin.webContents.capturePage()).toPNG());
    if (settingsWin && process.env.HALO_SHOT_SETTINGS) for (const pg of ['now', 'island', 'lock', 'spot', 'full', 'keys']) {
      settingsWin.show(); settingsWin.focus(); settingsWin.moveTop(); await settingsWin.webContents.executeJavaScript(`go('${pg}')`); await wait(900); settingsWin.webContents.invalidate(); await wait(200);
      fs.writeFileSync(path.join(dir, `settings-${pg}.png`), (await settingsWin.webContents.capturePage()).toPNG());
    }
    if (settingsWin && process.env.HALO_SHOT_SETTINGS) { await settingsWin.webContents.executeJavaScript(`$('q').value='glass'; search()`); await wait(400); fs.writeFileSync(path.join(dir, 'settings-search.png'), (await settingsWin.webContents.capturePage()).toPNG()); }
    app.isQuitting = true; app.quit();
  }, 7000);
}

// Print page errors to the console while developing.
if (!app.isPackaged) app.on('web-contents-created', (_, wc) => wc.on('console-message', (e, level, message, line, src) => { if (level >= 2) console.error('[page]', path.basename(wc.getURL()), message, src + ':' + line); }));

app.on('window-all-closed', (e) => e.preventDefault());
app.on('will-quit', () => {
  globalShortcut.unregisterAll(); if (helper) helper.kill(); if (macMedia) macMedia.stop();
  // Mac: a downloaded update goes in as Halo quits, like on Windows (never asks for a password here)
  if (IS_MAC && macUpdate.ready) try { const r = macUpdate.install(false); if (!r.ok) console.error('[update] mac on quit', r.error); } catch { }
  // Mac: put the user's own desktop picture back (the album cover only stays while Halo runs)
  if (IS_MAC && fs.existsSync(macWallBackup())) try {
    const pic = fs.readFileSync(macWallBackup(), 'utf8').trim();
    require('child_process').execFileSync('osascript', ['-e', `tell application "System Events" to tell every desktop to set picture to POSIX file ${JSON.stringify(pic)}`], { timeout: 5000 });
    fs.unlinkSync(macWallBackup()); lockKey = null;
  } catch { }
});
