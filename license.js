// Licence keys. Halo stays locked until a 16-character key is entered.
// Only salted hashes of the keys live here, never the keys themselves.
//   perm  - unlocks for good
//   trial - unlocks for 90 days from the day it is entered on this computer
// The activation is saved in userData, signed so it cannot simply be edited, and tied to this computer.
// A second marker outside userData remembers when a trial started, so deleting Halo's data does not restart it.
// If the clock is turned back, Halo keeps using the latest time it has seen.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SALT = 'halo.lic.v1:7f3c9a';
const KEYS = {
  '7ac37336360a3174f85404b39c568651bec8c807b68bfb7803d44ed4b094dafc': 'perm',
  'ea96140415858424bf895c0f5886be5c47eada9106c87d4256ada7f6cccf080d': 'trial',
};
const TRIAL_DAYS = 90, DAY = 864e5;

const clean = (k) => String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hash = (k) => crypto.createHash('sha256').update(SALT + k).digest('hex');
const machine = () => crypto.createHash('sha256').update(`${os.hostname()}|${os.userInfo().username}|${os.platform()}`).digest('hex').slice(0, 24);
const secret = () => crypto.createHash('sha256').update('halo-sign|' + SALT + '|' + machine()).digest();
const sign = (o) => crypto.createHmac('sha256', secret()).update(JSON.stringify([o.kind, o.at, o.seen, o.mid])).digest('hex');

function create(userData, appData) {
  const file = path.join(userData, 'license.json');
  const marker = path.join(appData, '.halo-' + machine().slice(0, 10));
  const now = () => Math.max(Date.now(), (read() || {}).seen || 0);

  function read() {
    try {
      const o = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (o.mid !== machine() || o.sig !== sign(o)) return null;
      return o;
    } catch { return null; }
  }
  function write(o) {
    o.mid = machine(); o.sig = sign(o);
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(o)); } catch {}
  }
  // When the trial was first started on this computer (survives deleting userData).
  function trialStart() {
    try {
      const [at, sig] = fs.readFileSync(marker, 'utf8').split('.');
      if (crypto.createHmac('sha256', secret()).update('t' + at).digest('hex') === sig) return +at;
    } catch {}
    return 0;
  }
  function markTrial(at) {
    try { fs.writeFileSync(marker, at + '.' + crypto.createHmac('sha256', secret()).update('t' + at).digest('hex')); } catch {}
  }

  // { ok, kind, daysLeft, ends, reason }
  function status() {
    const o = read();
    if (!o) return { ok: false, reason: fs.existsSync(file) ? 'invalid' : 'none' };
    const t = Math.max(Date.now(), o.seen || 0);
    if (Date.now() > (o.seen || 0) + 60e3) { o.seen = Date.now(); write(o); } // remember the latest time seen
    if (o.kind === 'perm') return { ok: true, kind: 'perm' };
    const ends = o.at + TRIAL_DAYS * DAY;
    const daysLeft = Math.ceil((ends - t) / DAY);
    if (daysLeft <= 0) return { ok: false, kind: 'trial', reason: 'expired', ends };
    return { ok: true, kind: 'trial', daysLeft, ends };
  }

  // Returns { ok, kind } or { ok:false, error }.
  function activate(key) {
    const k = clean(key);
    if (k.length !== 16) return { ok: false, error: 'A key has 16 letters and numbers.' };
    const kind = KEYS[hash(k)];
    if (!kind) return { ok: false, error: 'That key isn’t right. Check it and try again.' };
    const cur = read();
    if (kind === 'trial') {
      if (cur && cur.kind === 'perm') return { ok: true, kind: 'perm' };
      const first = trialStart() || (cur && cur.kind === 'trial' && cur.at) || 0;
      const at = first || now();
      if (at + TRIAL_DAYS * DAY <= now()) return { ok: false, error: 'The 3-month trial has already been used on this computer.' };
      if (!first) markTrial(at);
      write({ kind, at, seen: now() });
      return { ok: true, kind };
    }
    write({ kind, at: now(), seen: now() });
    return { ok: true, kind };
  }

  return { status, activate };
}

module.exports = { create, clean, TRIAL_DAYS };
