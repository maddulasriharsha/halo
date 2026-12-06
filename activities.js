// Live activities for the island, beyond music: things happening on the computer that the island shows
// for a moment (an alert) or keeps showing while they last (an activity).
//   downloads   - a file downloading in the Downloads folder (with its size), then "Downloaded" when done
//   screenshots - a screenshot was saved: a little picture of it, click to open
//   clipboard   - "Copied" and the start of what was copied (off unless turned on)
//   camMic      - camera / microphone in use, with the app's name (Windows)
//   devices     - headphones or speakers switched (Windows), with the battery of Bluetooth headphones when Windows knows it
//   calendar    - the next event from a calendar link (.ics), counting down from 15 minutes before
// Everything here stays on this computer; the only thing fetched is the calendar link the user gives.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const TEMP_EXT = /\.(crdownload|part|partial|download|opdownload|tmp|!ut)$/i;
const IMG_EXT = /\.(png|jpe?g|webp|heic)$/i;

function create({ app, clipboard, nativeImage, isMac, getSettings, emit }) {
  const on = (k, d = true) => { const v = getSettings()[k]; return v === undefined ? d : v !== false; };
  const acts = {}; // what is going on right now, shown in the small island
  let actsSig = '';
  function pushActs() {
    const sig = JSON.stringify(acts);
    if (sig !== actsSig) { actsSig = sig; emit({ kind: 'acts', acts: JSON.parse(sig) }); }
  }
  const timers = [];
  const every = (ms, fn) => timers.push(setInterval(fn, ms));
  const run = (cmd, args, ms = 6000) => new Promise((res) => execFile(cmd, args, { timeout: ms, windowsHide: true }, (err, out) => res(err ? '' : String(out))));

  // ---------- downloads ----------
  const dlDir = (() => { try { return app.getPath('downloads'); } catch { return null; } })();
  const known = new Set(), active = new Map();
  if (dlDir) {
    try { for (const f of fs.readdirSync(dlDir)) known.add(f); } catch { }
    try {
      fs.watch(dlDir, (ev, f) => { if (f) setTimeout(() => dlCheck(String(f)), 300); });
    } catch { }
  }
  function dlCheck(f) {
    if (!on('actDownloads')) return;
    const p = path.join(dlDir, f);
    let st; try { st = fs.statSync(p); } catch { active.delete(f); return; }
    if (!st.isFile()) return;
    if (TEMP_EXT.test(f)) { if (!active.has(f)) active.set(f, { size: st.size, at: Date.now() }); return; }
    if (known.has(f) || f.startsWith('.') || /^desktop\.ini$/i.test(f)) return;
    if (Date.now() - st.mtimeMs > 60e3) { known.add(f); return; }
    // wait until it stops growing, then say it's done
    let last = -1;
    const t = setInterval(() => {
      let s; try { s = fs.statSync(p).size; } catch { clearInterval(t); return; }
      if (s === last && s > 0) {
        clearInterval(t); if (known.has(f)) return; known.add(f);
        emit({ kind: 'download', name: f, path: p, size: s });
      }
      last = s;
    }, 700);
  }
  every(1000, () => {
    if (!dlDir) return;
    if (!on('actDownloads')) { if (acts.dl) { delete acts.dl; pushActs(); } return; }
    let best = null;
    for (const [f, a] of active) {
      let s; try { s = fs.statSync(path.join(dlDir, f)).size; } catch { active.delete(f); continue; }
      a.speed = Math.max(0, (s - a.size)); a.size = s;
      if (!best || a.at > best.at) best = { ...a, name: f.replace(TEMP_EXT, '') };
    }
    if (best && /^Unconfirmed \d+/i.test(best.name)) best.name = 'a file';
    const v = best ? { name: best.name, size: best.size, speed: best.speed, n: active.size } : null;
    if (v) acts.dl = v; else delete acts.dl;
    pushActs();
  });

  // ---------- screenshots ----------
  const shotDirs = isMac ? [app.getPath('desktop')] : [path.join(app.getPath('pictures'), 'Screenshots')];
  const shotSeen = new Set();
  for (const d of shotDirs) {
    try { fs.mkdirSync(d, { recursive: true }); for (const f of fs.readdirSync(d)) shotSeen.add(f); } catch { }
    try {
      fs.watch(d, (ev, f) => {
        f = String(f || '');
        if (!IMG_EXT.test(f) || shotSeen.has(f) || f.startsWith('.')) return;
        if (isMac && !/^(Screenshot|Screen Shot)/i.test(f)) return;
        shotSeen.add(f);
        if (!on('actShots')) return;
        const p = path.join(d, f);
        setTimeout(() => {
          let thumb = '';
          try { const img = nativeImage.createFromPath(p); if (!img.isEmpty()) thumb = img.resize({ height: 72 }).toDataURL(); } catch { }
          emit({ kind: 'shot', path: p, thumb });
        }, 600);
      });
    } catch { }
  }

  // ---------- clipboard ----------
  let clipLast = null;
  every(800, () => {
    if (!on('actClipboard', false)) { clipLast = null; return; }
    let sig, e;
    try {
      const fmts = clipboard.availableFormats();
      if (fmts.some(f => f.startsWith('image/'))) {
        const img = clipboard.readImage(); const sz = img.getSize();
        sig = 'img:' + sz.width + 'x' + sz.height + ':' + img.toBitmap().length;
        e = { kind: 'copy', image: img.resize({ height: 48 }).toDataURL() };
      } else {
        const t = clipboard.readText();
        sig = 'txt:' + t.length + ':' + t.slice(0, 200);
        e = { kind: 'copy', text: t.replace(/\s+/g, ' ').trim().slice(0, 80) };
        if (!e.text) e = null;
      }
    } catch { return; }
    if (clipLast === null) { clipLast = sig; return; } // what was already there when it was turned on
    if (sig !== clipLast) { clipLast = sig; if (e) emit(e); }
  });

  // ---------- camera and microphone in use (Windows) ----------
  // Windows notes when each app last started and stopped using them; "stopped" = 0 means it's using them now.
  const CAP = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\';
  const appName = (key) => {
    let n = key.split('\\').pop();
    if (n.includes('#')) n = n.split('#').pop().replace(/\.exe$/i, '');
    else n = n.replace(/_[a-z0-9]{13}$/i, '').split('.').pop();
    const nice = { 'WindowsCamera': 'Camera', 'ms-teams': 'Teams', 'Teams': 'Teams', 'zoom': 'Zoom', 'Zoom': 'Zoom', 'chrome': 'Chrome', 'msedge': 'Edge', 'firefox': 'Firefox', 'Discord': 'Discord', 'obs64': 'OBS' };
    return nice[n] || n;
  };
  async function inUse(what) {
    const out = await run('reg', ['query', CAP + what, '/s', '/v', 'LastUsedTimeStop']);
    const apps = []; let key = '';
    for (const line of out.split(/\r?\n/)) {
      if (line.startsWith('HKEY_')) key = line.trim();
      else if (/LastUsedTimeStop\s+REG_QWORD\s+0x0\s*$/.test(line) && key && !/\\NonPackaged$/.test(key)) {
        const n = appName(key);
        if (!/^(electron|halo)$/i.test(n) && !apps.includes(n)) apps.push(n);
      }
    }
    return apps;
  }
  let camWas = '', micWas = '';
  if (!isMac) every(3000, async () => {
    if (!on('actCamMic')) { if (acts.cam || acts.mic) { delete acts.cam; delete acts.mic; pushActs(); } return; }
    const [cam, mic] = await Promise.all([inUse('webcam'), inUse('microphone')]);
    const c = cam.join(', '), m = mic.join(', ');
    if (c && c !== camWas) emit({ kind: 'cam', app: c });
    else if (m && m !== micWas && !c) emit({ kind: 'mic', app: m });
    camWas = c; micWas = m;
    if (c) acts.cam = c; else delete acts.cam;
    if (m) acts.mic = m; else delete acts.mic;
    pushActs();
  });

  // ---------- sound output switched (Windows: sent by the media helper) ----------
  let devWas = null;
  async function onDevice({ ff, name }) {
    const first = devWas === null; const same = devWas === name; devWas = name;
    if (first || same || !name || !on('actDevices')) return;
    const head = ff === 3 || ff === 5 || /head|ear|buds|airpods|bluetooth|hands-free/i.test(name);
    const inner = (name.match(/\(([^()]+(?:\([^()]*\))?[^()]*)\)\s*$/) || [])[1] || name;
    const e = { kind: 'device', name: inner.replace(/\s*(Stereo|Hands-Free( AG)?( Audio)?)\s*$/i, ''), head };
    emit(e);
    if (head && !isMac) { // Bluetooth headphones: ask Windows for the battery level
      const ps = `$d = Get-PnpDevice -Class Bluetooth -Status OK -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -like '*${e.name.replace(/'/g, "''").replace(/[*?[\]]/g, '')}*' } | Select-Object -First 1; if ($d) { (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue).Data }`;
      const out = (await run('powershell', ['-NoProfile', '-Command', ps], 9000)).trim();
      if (/^\d+$/.test(out)) emit({ ...e, battery: +out, again: true });
    }
  }

  // ---------- calendar (.ics link) ----------
  let events = [], calAt = 0, calUrl = '', warned = new Set();
  async function loadCal() {
    const url = String(getSettings().calUrl || '').trim().replace(/^webcal:/i, 'https:');
    calUrl = url; calAt = Date.now();
    if (!/^https:\/\//i.test(url)) { events = []; return; }
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (r.ok) events = parseIcs(await r.text());
    } catch { }
  }
  every(15000, () => {
    const s = getSettings();
    if (!s.calUrl) { events = []; if (acts.meet) { delete acts.meet; pushActs(); } return; }
    if (s.calUrl !== calUrl || Date.now() - calAt > 10 * 60e3) loadCal();
    const now = Date.now();
    const next = upcoming(events, now, now + 15 * 60e3)[0];
    if (next) {
      acts.meet = { title: next.title, start: next.start };
      const k = next.title + next.start;
      if (!warned.has(k + 'soon') && next.start - now <= 10 * 60e3 && next.start - now > 60e3) { warned.add(k + 'soon'); emit({ kind: 'meet', title: next.title, start: next.start }); }
      if (!warned.has(k + 'now') && next.start - now <= 60e3) { warned.add(k + 'now'); emit({ kind: 'meet', title: next.title, start: next.start, now: true }); }
    } else delete acts.meet;
    pushActs();
  });
  setTimeout(loadCal, 4000);

  return { onDevice, acts: () => acts, reloadCalendar: loadCal };
}

// ---------- a small .ics reader: single events, plus daily and weekly repeats ----------
function parseIcs(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const out = []; let ev = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') ev = {};
    else if (l === 'END:VEVENT') { if (ev && ev.start) out.push(ev); ev = null; }
    else if (ev) {
      const i = l.indexOf(':'); if (i < 0) continue;
      const k = l.slice(0, i), v = l.slice(i + 1), name = k.split(';')[0];
      if (name === 'SUMMARY') ev.title = v.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ');
      else if (name === 'DTSTART') { if (/VALUE=DATE(;|$)/.test(k) || /^\d{8}$/.test(v)) ev.allDay = true; ev.start = icsTime(v); }
      else if (name === 'RRULE') ev.rrule = v;
      else if (name === 'STATUS' && v === 'CANCELLED') ev.cancelled = true;
    }
  }
  return out.filter(e => !e.allDay && !e.cancelled && e.start).map(e => ({ ...e, title: e.title || 'Event' }));
}
function icsTime(v) {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
  if (!m) return 0;
  const a = [+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)];
  return m[7] ? Date.UTC(...a) : new Date(...a).getTime(); // times with a time zone name are taken as this computer's time
}
function upcoming(events, from, to) {
  const DAY = 864e5, res = [];
  for (const e of events) {
    let t = e.start;
    if (e.rrule) {
      const f = (e.rrule.match(/FREQ=(\w+)/) || [])[1], n = +((e.rrule.match(/INTERVAL=(\d+)/) || [])[1] || 1);
      const until = (e.rrule.match(/UNTIL=(\w+)/) || [])[1];
      const step = f === 'DAILY' ? DAY * n : f === 'WEEKLY' ? 7 * DAY * n : 0;
      if (step && t < from) t += Math.ceil((from - t) / step) * step;
      if (until && t > icsTime(until)) continue;
    }
    if (t >= from - 60e3 && t <= to) res.push({ title: e.title, start: t });
  }
  return res.sort((a, b) => a.start - b.start);
}

module.exports = { create, parseIcs, upcoming };
