// Halo media reader for macOS: asks Spotify / Apple Music (the "Music" app) what's playing, using
// macOS's own scripting (osascript). Produces the same state objects as media.ps1 on Windows.
// macOS asks once for permission ("Halo wants to control Spotify / Music").
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function osa(script, lang = 'JavaScript') {
  return new Promise((res) => execFile('osascript', ['-l', lang, '-e', script], { timeout: 5000 }, (err, out) => res(err ? null : String(out).trim())));
}

// One call reads both players. It checks `running()` first so it never launches an app by itself.
const READ = `
function run() {
  const found = [];
  for (const [name, id] of [['Spotify', 'spotify'], ['Music', 'applemusic']]) {
    try {
      const a = Application(name);
      if (!a.running()) continue;
      const st = a.playerState();
      if (st === 'stopped') continue;
      const t = a.currentTrack();
      const dur = id === 'spotify' ? t.duration() : t.duration() * 1000;
      let art = '';
      if (id === 'spotify') { try { art = t.artworkUrl(); } catch (e) {} }
      let shuffle = false, repeat = 'None';
      try {
        if (id === 'spotify') { shuffle = a.shuffling(); repeat = a.repeating() ? 'List' : 'None'; }
        else { shuffle = a.shuffleEnabled(); const r = a.songRepeat(); repeat = r === 'one' ? 'Track' : r === 'all' ? 'List' : 'None'; }
      } catch (e) {}
      found.push({ app: id, title: t.name(), artist: t.artist(), album: t.album(), status: st === 'playing' ? 'Playing' : 'Paused',
                   pos: Math.round(a.playerPosition() * 1000), dur: Math.round(dur), art, shuffle, repeat });
    } catch (e) {}
  }
  const p = found.find(x => x.status === 'Playing') || found[0];
  return JSON.stringify(p || null);
}`;

// Apple Music keeps its artwork inside the app, so it is written to a temporary file first.
const ART_FILE = path.join(os.tmpdir(), 'halo-music-art.bin');
const MUSIC_ART = `
try
  tell application "Music" to set d to raw data of artwork 1 of current track
  set f to open for access (POSIX file "${ART_FILE}") with write permission
  set eof of f to 0
  write d to f
  close access f
  return "ok"
on error
  return "none"
end try`;

async function coverFor(s) {
  try {
    if (s.app === 'spotify' && s.art) {
      const r = await fetch(s.art, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return null;
      return 'data:image/jpeg;base64,' + Buffer.from(await r.arrayBuffer()).toString('base64');
    }
    if (s.app === 'applemusic' && (await osa(MUSIC_ART, 'AppleScript')) === 'ok') {
      const b = fs.readFileSync(ART_FILE);
      return `data:${b[0] === 0x89 ? 'image/png' : 'image/jpeg'};base64,` + b.toString('base64');
    }
  } catch { }
  return null;
}

let current = null, timer = null, busy = false, lastKey = '', coverTries = 0, coverBusy = false;

function start(onState) {
  const poll = async () => {
    if (busy) return; busy = true;
    const t0 = Date.now();
    const out = await osa(READ);
    const t1 = Date.now();
    busy = false;
    let s = null;
    try { s = out ? JSON.parse(out) : null; } catch { }
    current = s;
    if (!s) { lastKey = ''; onState({ type: 'none' }); return; }
    const key = s.title + '|' + s.artist;
    if (key !== lastKey) { lastKey = key; coverTries = 0; }
    let cover = null;
    if (coverTries < 3 && !coverBusy) {
      coverTries++; coverBusy = true;
      coverFor(s).then((c) => { coverBusy = false; if (c && key === lastKey) { coverTries = 99; onState({ ...state(s, t0, t1), cover: c }); } });
    }
    onState({ ...state(s, t0, t1), cover });
  };
  // The position was read somewhere between t0 and t1, so the middle is the best guess.
  const state = (s, t0, t1) => ({ type: 'state', app: s.app, title: s.title, artist: s.artist, album: s.album, status: s.status,
    pos: s.pos, dur: s.dur, upd: Math.round((t0 + t1) / 2), now: t1, cover: null, shuffle: !!s.shuffle, repeat: s.repeat || 'None' });
  poll();
  timer = setInterval(poll, 500);
}

function cmd(c) {
  if (!current) return;
  const name = current.app === 'spotify' ? 'Spotify' : 'Music';
  const [k, v] = c.trim().split(' ');
  const js = {
    toggle: `Application('${name}').playpause()`,
    next: `Application('${name}').nextTrack()`,
    prev: `Application('${name}').previousTrack()`,
    seek: `Application('${name}').playerPosition = ${(+v || 0) / 1000}`,
    shuffle: name === 'Spotify' ? `const a = Application('Spotify'); a.shuffling = !a.shuffling()` : `const a = Application('Music'); a.shuffleEnabled = !a.shuffleEnabled()`,
    repeat: name === 'Spotify' ? `const a = Application('Spotify'); a.repeating = !a.repeating()`
      : `const a = Application('Music'), r = a.songRepeat(); a.songRepeat = r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'`,
  }[k];
  if (js) osa(js);
}

// System volume: for the island's volume display and the sleep timer's fade-out.
let volTimer = null, lastVol = '';
function startVolume(onVol) {
  const poll = async () => {
    const out = await osa('set s to get volume settings\nreturn (output volume of s as text) & "|" & (output muted of s as text)', 'AppleScript');
    if (!out || out === lastVol) return;
    lastVol = out;
    const [v, m] = out.split('|');
    if (v !== 'missing value') onVol({ type: 'vol', v: +v, mute: m === 'true' });
  };
  poll(); volTimer = setInterval(poll, 700);
}
function setVolume(v) { osa(`set volume output volume ${Math.max(0, Math.min(100, Math.round(v)))}`, 'AppleScript'); }

function stop() { clearInterval(timer); clearInterval(volTimer); }

module.exports = { start, cmd, stop, startVolume, setVolume };
