// Halo — now-playing island + word-by-word lyrics for Spotify / Apple Music on Windows.
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen, globalShortcut, powerMonitor, session, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const readline = require('readline');
const { parseLrc } = require('./lyrics');
const IS_MAC = process.platform === 'darwin';
const macMedia = IS_MAC ? require('./media-mac') : null;

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
process.on('uncaughtException', (e) => console.error('[halo] error:', e && e.stack || e));
process.on('unhandledRejection', (e) => console.error('[halo] error:', e && e.stack || e));

// ---------- settings ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const defaults = { island: true, idleLock: true, idleSeconds: 120, color: 'album', stageMode: 'karaoke', lockCover: true,
  lensStyle: 'focus', glassPanels: true, blobs: true, beat: true, textScale: 1, offsets: {},
  islandDisplay: null, stageDisplay: null, autoStart: false, realGlass: true, globalOffset: 0, flowCard: true, glassSize: 1, lockWallpaper: false, wordBg: 'cover', wordBgFile: null, wordBgVer: 0 };
if (IS_MAC) Object.assign(defaults, { beat: false, lockCover: false, lockWallpaper: true, notchIsland: true, idleLock: false, lockWidget: true });
let settings = { ...defaults };
function loadSettings() {
  try { settings = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { }
  if (IS_MAC) settings.beat = false; // listening to the Mac's own sound needs a newer macOS capture API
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
ipcMain.handle('pick-word-bg', async (e) => {
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Choose a background for Spotlight',
    properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return false;
  const src = r.filePaths[0], dest = path.join(app.getPath('userData'), 'spotlight-bg' + path.extname(src).toLowerCase());
  for (const old of fs.readdirSync(app.getPath('userData'))) if (old.startsWith('spotlight-bg')) try { fs.unlinkSync(path.join(app.getPath('userData'), old)); } catch { }
  fs.copyFileSync(src, dest);
  settings.wordBgFile = dest; settings.wordBgVer = Date.now();
  applySetting('wordBg', 'custom');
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
  if (s.type === 'lockimg') { console.log('[lock screen]', s.ok ? 'set' : 'failed', s.error || ''); return; }
  if (s.type !== 'state' || !s.title) return;
  const meta = cleanMeta(s);
  const key = `${meta.title}|${meta.artist}`;
  const isPlaying = s.status === 'Playing';
  let changed = false;

  if (!track || track.key !== key) {
    track = { key, ...meta, dur: s.dur, app: /spotify/i.test(s.app) ? 'Spotify' : 'Apple Music', cover: null };
    changed = true;
    fetchLyrics(track);
  }
  if (s.cover) { track.cover = s.cover; changed = true; }
  if (s.dur && s.dur !== track.dur) { track.dur = s.dur; changed = true; }

  const now = Date.now();
  let target;
  if (isPlaying && s.upd > 0 && now - s.upd < 6 * 3600e3) {
    target = now + clockEstimate(s, changed || isPlaying !== playing);
  } else {
    sync.reset = true;
    target = s.pos;
  }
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
const sync = { reset: true, lo: 0, hi: 0, est: 0 };
function clockEstimate(s, fresh) {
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
  return sync.est;
}

function payload() {
  return { track, playing, basePos, baseAt, lyrics, settings };
}
function pushAll() { broadcast('state', payload()); }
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

async function fetchLyrics(t) {
  const key = t.key;
  if (lyricCache.has(key)) { lyrics = lyricCache.get(key); pushAll(); return; }
  const saved = diskGet(key), want = wantedScript(t);
  const wrongScript = saved && saved.synced && want && scriptOf(saved.synced) !== want && scriptOf(saved.synced) !== 'latin';
  if (saved && !wrongScript && !(saved.status === 'missing' && Date.now() - saved.at > 3 * 864e5)) {
    const r = saved.synced ? { status: 'ok', lines: parseLrc(saved.synced, t.dur) } : { status: saved.status || 'missing', lines: [] };
    lyricCache.set(key, r); lyrics = r; pushAll(); return;
  }
  lyrics = { status: 'loading', lines: [] }; pushAll();
  let result = { status: 'missing', lines: [] }, hit = null, failed = 0;
  const durS = t.dur ? Math.round(t.dur / 1000) : null;
  const q = (o) => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v))).toString();
  const get = (url) => getJson(url).catch(() => { failed++; return null; });
  // Score each version: closest length wins, but lyrics in the song's own language come first, and lyrics
  // in a different Indian script are never used when the language is known.
  const score = (x) => {
    let v = Math.abs((x.duration || durS || 0) - (durS || 0));
    if (want) { const sc = scriptOf(x.syncedLyrics); v += sc === want ? -100 : sc === 'latin' ? 30 : 1e4; }
    return v;
  };
  const best = (list) => {
    if (!Array.isArray(list)) return null;
    const ok = list.filter(x => x && x.syncedLyrics && (!durS || Math.abs((x.duration || durS) - durS) < 15) && score(x) < 5e3);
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
  hit = best([exact, ...(Array.isArray(list) ? list : []), ...(Array.isArray(wide) ? wide : [])]);
  if (!hit) {
    const firstArtist = t.artist.split(/,|&| x | feat.? /i)[0].trim();
    for (const p of [{ track_name: simplifyTitle(t.title), artist_name: firstArtist }, { q: `${simplifyTitle(t.title)} ${firstArtist}` }]) {
      hit = best(await get(`https://lrclib.net/api/search?${q(p)}`));
      if (hit) break;
    }
  }
  if (!hit && exact && exact.instrumental) hit = exact;
  if (hit && hit.syncedLyrics) { result = { status: 'ok', lines: parseLrc(hit.syncedLyrics, t.dur) }; diskPut(key, { synced: hit.syncedLyrics }); }
  else if (hit && hit.instrumental) { result = { status: 'instrumental', lines: [] }; diskPut(key, { status: 'instrumental' }); }
  else if (failed) result = { status: 'error', lines: [] };   // network trouble: not saved, tried again next time
  else diskPut(key, { status: 'missing' });
  if (result.status !== 'error') lyricCache.set(key, result);
  else setTimeout(() => { if (track && track.key === key && lyrics.status === 'error') fetchLyrics(track); }, 15000);
  if (track && track.key === key) { lyrics = result; pushAll(); }
}

// ---------- media helper ----------
let helper = null;
function startHelper() {
  if (IS_MAC) { macMedia.start(handleState); return; }
  helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'media.ps1').replace('app.asar', 'app.asar.unpacked')], { windowsHide: true });
  readline.createInterface({ input: helper.stdout }).on('line', (line) => {
    try { handleState(JSON.parse(line)); } catch { }
  });
  helper.stderr.on('data', d => console.error('[media]', d.toString()));
  helper.on('exit', () => { if (!app.isQuitting) setTimeout(startHelper, 2000); });
}
function sendCmd(cmd) {
  if (IS_MAC) { if (!cmd.startsWith('lock')) macMedia.cmd(cmd); }
  else if (helper && helper.stdin.writable) helper.stdin.write(cmd + '\n');
  // Optimistic local update so the UI reacts instantly.
  if (cmd === 'toggle' && track) { basePos = currentPos(); baseAt = Date.now(); playing = !playing; pushAll(); }
  if (cmd.startsWith('seek ')) { basePos = +cmd.split(' ')[1]; baseAt = Date.now(); pushAll(); }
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
// On a MacBook with a notch the island wraps around it, like the Dynamic Island: macOS makes the menu bar
// taller (about 37 pt instead of 24) on those screens, which is how Halo tells.
function islandShape() {
  const d = displayById(settings.islandDisplay), menuBar = d.workArea.y - d.bounds.y;
  const notch = IS_MAC && settings.notchIsland !== false && !settings.islandPos && menuBar >= 32;
  if (process.env.HALO_FAKE_NOTCH && !settings.islandPos) return { notch: true, height: 37 }; // dev: see the notch look on any PC
  return { notch, height: notch ? menuBar : 0 };
}
function sendIslandShape() { if (island && !island.isDestroyed()) island.webContents.send('island-shape', islandShape()); }
ipcMain.handle('island-shape', () => islandShape());

function displayById(id) {
  return screen.getAllDisplays().find(d => String(d.id) === String(id)) || screen.getPrimaryDisplay();
}
function islandPosition() {
  const p = settings.islandPos;
  if (p && screen.getAllDisplays().some(d => p.x + ISLAND_W / 2 >= d.bounds.x && p.x + ISLAND_W / 2 < d.bounds.x + d.bounds.width && p.y >= d.bounds.y && p.y < d.bounds.y + d.bounds.height)) return p;
  const { bounds } = displayById(settings.islandDisplay);
  return { x: Math.round(bounds.x + bounds.width / 2 - ISLAND_W / 2), y: bounds.y };
}
let dragFrom = null;
ipcMain.on('island-drag', (_, phase, dx, dy) => {
  if (!island) return;
  if (phase === 'start') { const [x, y] = island.getPosition(); dragFrom = { x, y }; }
  else if (phase === 'move' && dragFrom) island.setBounds({ x: dragFrom.x + Math.round(dx), y: dragFrom.y + Math.round(dy), width: ISLAND_W, height: ISLAND_H });
  else if (phase === 'end') { const [x, y] = island.getPosition(); settings.islandPos = { x, y }; saveSettings(); dragFrom = null; sendIslandShape(); }
});

// ---------- Mac: player on the real lock screen ----------
// macOS draws its lock screen above every normal window. Halo puts a small window in its own "space" at the
// lock screen's level, using SkyLight, the private framework the window server itself uses (the same trick
// other lock-screen widgets use). Private API: wrapped so any failure only means no card, never a crash.
let lockCard = null, sky = null, skySpace = 0;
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
function lockCardWindow() {
  if (lockCard && !lockCard.isDestroyed()) return lockCard;
  const W = 380, Hh = 184, { bounds } = screen.getPrimaryDisplay();
  lockCard = new BrowserWindow({
    width: W, height: Hh, x: Math.round(bounds.x + (bounds.width - W) / 2), y: Math.round(bounds.y + bounds.height * .16),
    frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true, focusable: false,
    hasShadow: false, show: false, alwaysOnTop: true,
    vibrancy: 'hud', visualEffectState: 'active', backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  lockCard.setAlwaysOnTop(true, 'screen-saver');
  lockCard.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  lockCard.loadFile('lockcard.html');
  lockCard.on('closed', () => { lockCard = null; });
  return lockCard;
}
function showLockCard(force) {
  if (!IS_MAC || (!force && settings.lockWidget === false) || !track) return;
  const w = lockCardWindow();
  const go = () => { w.showInactive(); putOnLockScreen(w); setTimeout(() => putOnLockScreen(w), 400); pushAll(); };
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go); else go();
}
function hideLockCard() { if (lockCard && !lockCard.isDestroyed()) lockCard.hide(); }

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
  if (mode === 'lens-liquid') { mode = 'lens'; settings.lensStyle = 'liquid'; }
  else if (mode === 'lens') settings.lensStyle = 'focus';
  if (mode) { settings.stageMode = mode; saveSettings(); }
  const lockLike = settings.stageMode === 'lock';
  if (stage && !stage.isDestroyed()) {
    stage.setAlwaysOnTop(lockLike, 'screen-saver');
    stage.show(); stage.focus();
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
  stage.once('ready-to-show', () => { if (IS_MAC) { stage.setSimpleFullScreen(true); applyAffinity(stage); } stage.show(); stage.focus(); });
  stage.on('closed', () => { stage = null; });
}
function closeStage() { if (stage && !stage.isDestroyed()) stage.close(); }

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
    ] },
    { label: 'Desktop', submenu: [
      stageItem('Turntable', 'turntable'),
      stageItem('Sleeve', 'sleeve'),
    ] },
    stageItem(IS_MAC ? 'Lock view   (⌃⌥L)' : 'Lock view   (Ctrl+Alt+L)', 'lock'),
    { label: IS_MAC ? 'Album cover on lock screen and desktop' : 'Album cover on Windows lock screen', type: 'checkbox', checked: settings.lockCover, click: (m) => {
      settings.lockCover = m.checked; saveSettings();
      if (m.checked) { backupLockScreen(); broadcast('lock-refresh'); } else restoreLockScreen();
    } },
    { label: IS_MAC ? 'Restore my original desktop picture' : 'Restore my original lock screen picture', click: () => { settings.lockCover = false; saveSettings(); restoreLockScreen(); buildMenu(); } },
    ...(IS_MAC ? [
      { label: 'Player on the Mac lock screen', type: 'checkbox', checked: settings.lockWidget !== false, click: (m) => applySetting('lockWidget', m.checked) },
      { label: 'Preview lock-screen player (5 s)', enabled: !!track, click: () => { showLockCard(true); setTimeout(hideLockCard, 5000); } },
    ] : []),
    { label: 'Show lock view when idle while music plays', type: 'checkbox', checked: settings.idleLock, click: (m) => { settings.idleLock = m.checked; saveSettings(); } },
    { label: 'Lyric colour', submenu: [
      radio('Follow album', 'color', 'album'), radio('White', 'color', '#ffffff'), radio('Pink', 'color', '#ff5fa2'),
      radio('Cyan', 'color', '#4de8ff'), radio('Gold', 'color', '#ffc94d'), radio('Green', 'color', '#5dff9a'),
    ] },
    { type: 'separator' },
    { label: 'Wrong lyrics? Search again', enabled: !!track, click: refetchLyrics },
    { label: 'Settings…', click: openSettings },
    { label: 'Quit Halo', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

// ---------- settings window ----------
let settingsWin = null;
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 560, height: 760, title: 'Halo Settings', backgroundColor: '#101014', autoHideMenuBar: true, resizable: true,
    icon: trayIcon(), webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  settingsWin.loadFile('settings.html');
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
function applySetting(k, v) {
  settings[k] = v;
  if (k === 'realGlass') for (const w of [island, stage]) if (w && !w.isDestroyed() && (IS_MAC || w.isVisible())) applyAffinity(w);
  if (k === 'notchIsland') sendIslandShape();
  if (k === 'island') v ? island.showInactive() : island.hide();
  if (k === 'islandDisplay') { settings.islandPos = null; island.setBounds({ ...islandPosition(), width: ISLAND_W, height: ISLAND_H }); sendIslandShape(); }
  if (k === 'resetIsland') { delete settings.resetIsland; settings.islandPos = null; island.setBounds({ ...islandPosition(), width: ISLAND_W, height: ISLAND_H }); sendIslandShape(); }
  if (k === 'stageDisplay' && stage) { const { bounds } = displayById(v); stage.setFullScreen(false); stage.setBounds(bounds); stage.setFullScreen(true); }
  if (k === 'lockCover') { if (v) { backupLockScreen(); lockKey = null; } else restoreLockScreen(); }
  if (k === 'restoreLock') { delete settings.restoreLock; settings.lockCover = false; restoreLockScreen(); }
  if (k === 'autoStart') setAutoStart(v);
  if (k === 'lockWidget' && !v) hideLockCard();
  saveSettings(); buildMenu();
}
function nudge(d) {
  if (!track) return;
  const o = { ...(settings.offsets || {}) };
  o[track.key] = d === 0 ? 0 : (o[track.key] || 0) + d;
  if (!o[track.key]) delete o[track.key];
  settings.offsets = o; saveSettings();
}
ipcMain.on('nudge', (_, d) => nudge(+d || 0));
ipcMain.on('set-setting', (_, k, v) => applySetting(String(k), v));
ipcMain.on('open-settings', () => openSettings());
ipcMain.handle('settings-info', () => ({
  settings, platform: process.platform, glassAvailable, track: track && { key: track.key, title: track.title, artist: track.artist },
  displays: screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    label: `Screen ${i + 1}  (${d.size.width}×${d.size.height})${d.id === screen.getPrimaryDisplay().id ? ' — main' : ''}`,
  })),
}));

// ---------- ipc ----------
ipcMain.handle('get-state', () => payload());
ipcMain.on('cmd', (_, c) => sendCmd(String(c)));
ipcMain.on('island-mouse', (_, inside) => { if (island) island.setIgnoreMouseEvents(!inside, { forward: true }); });
ipcMain.on('open-stage', (_, m) => openStage(m));
ipcMain.on('close-stage', () => closeStage());
ipcMain.on('set-mode', (_, m) => { settings.stageMode = m; saveSettings(); if (stage) stage.setAlwaysOnTop(m === 'lock', 'screen-saver'); });

app.whenReady().then(() => {
  if (IS_MAC) { if (app.dock) app.dock.hide(); } else app.setAppUserModelId('Halo');
  loadSettings();
  if (settings.autoStart) setAutoStart(true);
  createIsland();
  startHelper();
  if (settings.lockCover) setTimeout(backupLockScreen, 1500);
  tray = new Tray(trayIcon());
  tray.setToolTip('Halo');
  buildMenu();
  tray.on('click', () => openStage());
  setInterval(buildMenu, 5000); // keep the "now playing" label fresh

  globalShortcut.register('Control+Alt+L', () => openStage('lock'));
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
    if (!settings.idleLock || !playing || stage) return;
    if (powerMonitor.getSystemIdleTime() >= settings.idleSeconds) openStage('lock');
  }, 5000);
  // Windows' own lock / sleep: re-sync after coming back.
  powerMonitor.on('unlock-screen', () => { hideLockCard(); pushAll(); });
  // Mac: the Now Playing card on the real lock screen.
  powerMonitor.on('lock-screen', () => showLockCard());

  // Dev only: HALO_SHOTS=<folder> saves a screenshot of the island and every view, then quits.
  if (process.env.HALO_SHOTS) setTimeout(async () => {
    const dir = process.env.HALO_SHOTS, wait = (ms) => new Promise(r => setTimeout(r, ms));
    if (process.env.HALO_TEST_LRC && track && lyrics.status !== 'ok') { // test lyrics so the word-by-word views have something to show
      lyrics = { status: 'ok', lines: parseLrc(fs.readFileSync(process.env.HALO_TEST_LRC, 'utf8'), track.dur) };
      lyricCache.set(track.key, lyrics); pushAll();
    }
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...payload(), track: track && { ...track, cover: !!track.cover } }, null, 1));
    fs.writeFileSync(path.join(dir, 'island.png'), (await island.webContents.capturePage()).toPNG());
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
    closeStage(); openSettings(); await wait(2000);
    if (settingsWin) fs.writeFileSync(path.join(dir, 'settings.png'), (await settingsWin.webContents.capturePage()).toPNG());
    app.isQuitting = true; app.quit();
  }, 7000);
});

// Print page errors to the console while developing.
if (!app.isPackaged) app.on('web-contents-created', (_, wc) => wc.on('console-message', (e, level, message, line, src) => { if (level >= 2) console.error('[page]', path.basename(wc.getURL()), message, src + ':' + line); }));

app.on('window-all-closed', (e) => e.preventDefault());
app.on('will-quit', () => {
  globalShortcut.unregisterAll(); if (helper) helper.kill(); if (macMedia) macMedia.stop();
  // Mac: put the user's own desktop picture back (the album cover only stays while Halo runs)
  if (IS_MAC && fs.existsSync(macWallBackup())) try {
    const pic = fs.readFileSync(macWallBackup(), 'utf8').trim();
    require('child_process').execFileSync('osascript', ['-e', `tell application "System Events" to tell every desktop to set picture to POSIX file ${JSON.stringify(pic)}`], { timeout: 5000 });
    fs.unlinkSync(macWallBackup()); lockKey = null;
  } catch { }
});
