// Halo's licence. On Windows the key is asked in the installer, which activates it with the key server and saves the
// licence it gets back (userData/licence.json). Halo never keeps the key itself, only that signed licence.
//   - The licence is signed by the key server; Halo checks the signature with the public key below, so it can't be faked.
//   - It is tied to this computer (a hash of the computer's own ID, the same one the installer uses).
//   - Halo checks in with the server now and then: a key that is switched off, or a computer removed from it on the
//     admin page, stops working. Without internet, a licence stays good for 30 days from the last check-in.
//   - A trial ends on its date even offline. If the clock is turned back, Halo keeps the latest time it has seen.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SERVER = process.env.HALO_KEYS_URL || 'https://halo-keys.halo-keys.workers.dev'; // the env value is for testing only
const PUBLIC_KEY = crypto.createPublicKey({ key: Buffer.from('MCowBQYDK2VwAyEAI/V886CdEQpAuVVYUdCcAu+BdZJ39YZUwD/h0TQ59ms=', 'base64'), format: 'der', type: 'spki' });
const DAY = 864e5;

let deviceId = null;
function device() {
  if (deviceId) return deviceId;
  let raw = '';
  try {
    if (process.platform === 'win32') raw = (execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { windowsHide: true }).toString().match(/MachineGuid\s+REG_SZ\s+(\S+)/) || [])[1] || '';
    else if (process.platform === 'darwin') raw = (execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']).toString().match(/"IOPlatformUUID" = "([^"]+)"/) || [])[1] || '';
  } catch { }
  if (!raw) raw = require('os').hostname() + '|' + require('os').userInfo().username;
  return (deviceId = crypto.createHash('sha256').update('halo:' + raw.toLowerCase()).digest('hex').slice(0, 32));
}

function read(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  try {
    if (!crypto.verify(null, Buffer.from(body), PUBLIC_KEY, Buffer.from(sig, 'base64url'))) return null;
    return JSON.parse(Buffer.from(body, 'base64url').toString());
  } catch { return null; }
}

async function call(p, body) {
  try {
    const r = await fetch(SERVER + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    return await r.json();
  } catch { return { ok: false, net: true, error: 'Couldn’t reach the licence server. Check the internet connection and try again.' }; }
}

function create(userData, version) {
  const file = path.join(userData, 'licence.json');
  const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  const save = (o) => { try { fs.mkdirSync(userData, { recursive: true }); fs.writeFileSync(file, JSON.stringify(o)); } catch { } };

  // { ok, kind, daysLeft, ends, reason: none | invalid | expired | offline }
  function status() {
    const f = load();
    if (!f || !f.licence) return { ok: false, reason: 'none' };
    const l = read(f.licence);
    if (!l || l.device !== device()) return { ok: false, reason: 'invalid' };
    const now = Math.max(Date.now(), f.seen || 0);
    if (Date.now() > (f.seen || 0) + 60e3) { f.seen = Date.now(); save(f); }
    if (l.expires && now >= l.expires) return { ok: false, kind: 'trial', reason: 'expired', ends: l.expires };
    if (now > l.until) return { ok: false, kind: l.kind, reason: 'offline' };
    if (l.kind === 'perm') return { ok: true, kind: 'perm' };
    return { ok: true, kind: 'trial', ends: l.expires, daysLeft: Math.ceil((l.expires - now) / DAY) };
  }
  // Check in with the server and keep the fresh licence. Returns the server's answer; a network failure changes nothing.
  async function refresh() {
    const f = load(); if (!f || !f.licence) return { ok: false };
    const r = await call('/api/check', { licence: f.licence, version });
    if (r.ok && read(r.licence)) save({ ...f, licence: r.licence });
    else if (!r.net && r.code) save({ ...f, licence: null, lost: r.code }); // switched off, removed or expired on the server
    return r;
  }
  // For a computer the installer didn't activate (a Mac, or a key that was switched off): activate with a typed key.
  async function activate(key) {
    const k = String(key || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (k.length !== 16) return { ok: false, error: 'A key has 16 letters and numbers.' };
    const r = await call('/api/activate', { key: k, device: device(), name: require('os').hostname(), os: process.platform === 'darwin' ? 'mac' : 'win', version });
    if (!r.ok) return { ok: false, error: r.error || 'That key didn’t work.' };
    if (!read(r.licence)) return { ok: false, error: 'The licence server sent something unexpected. Try again later.' };
    save({ licence: r.licence, seen: Date.now() });
    return { ok: true, kind: r.kind };
  }
  return { status, refresh, activate, device };
}

module.exports = { create, SERVER };
