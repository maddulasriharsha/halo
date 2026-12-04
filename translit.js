// Writes Indian-script lyrics in English letters (Telugu, Hindi, Tamil, Kannada, Malayalam, Bengali,
// Punjabi, Gujarati, Odia), the way people type them in chats: "నువ్వు" → "nuvvu", "दिल" → "dil".
// All these scripts come from one family and Unicode lays them out the same way, so one table by
// position inside each script's block covers them all.
const BLOCKS = { 0x0900: 'deva', 0x0980: 'beng', 0x0A00: 'guru', 0x0A80: 'gujr', 0x0B00: 'orya', 0x0B80: 'taml', 0x0C00: 'telu', 0x0C80: 'knda', 0x0D00: 'mlym' };
// North Indian scripts drop the silent "a" at the end of a word (दिल = dil, not dila).
const DROP_FINAL_A = new Set(['deva', 'guru', 'gujr', 'beng']);

const VOWELS = { 0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ee', 0x09: 'u', 0x0A: 'oo', 0x0B: 'ru', 0x0C: 'lu', 0x0D: 'e', 0x0E: 'e', 0x0F: 'e',
  0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au', 0x60: 'ru', 0x61: 'lu' };
const SIGNS = { 0x3E: 'aa', 0x3F: 'i', 0x40: 'ee', 0x41: 'u', 0x42: 'oo', 0x43: 'ru', 0x44: 'ru', 0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai',
  0x49: 'o', 0x4A: 'o', 0x4B: 'o', 0x4C: 'au', 0x57: 'au', 0x62: 'lu', 0x63: 'lu' };
const CONS = { 0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'ng', 0x1A: 'ch', 0x1B: 'chh', 0x1C: 'j', 0x1D: 'jh', 0x1E: 'ny',
  0x1F: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n', 0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n',
  0x2A: 'p', 0x2B: 'ph', 0x2C: 'b', 0x2D: 'bh', 0x2E: 'm', 0x2F: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'zh',
  0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h', 0x58: 'q', 0x59: 'kh', 0x5A: 'gh', 0x5B: 'z', 0x5C: 'r', 0x5D: 'rh', 0x5E: 'f', 0x5F: 'y' };
const VIRAMA = 0x4D, NUKTA = 0x3C, ANUSVARA = 0x02, CANDRA = 0x01, VISARGA = 0x03;
// Bengali and Odia say "b" and "j" for some letters
const OVERRIDE = { beng: { 0x2F: 'j', 0x35: 'b' }, orya: { 0x2F: 'j', 0x35: 'b' } };

function blockOf(cp) {
  const base = cp & ~0x7F;
  return BLOCKS[base] ? [base, BLOCKS[base]] : null;
}
const hasIndic = (s) => /[ऀ-ൿ]/.test(s || '');

function romanizeWord(word) {
  let out = '', pendingA = false, script = null, letters = 0;
  const cps = Array.from(word).map(c => c.codePointAt(0));
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i], b = blockOf(cp);
    if (!b) { if (pendingA) { out += 'a'; pendingA = false; } out += String.fromCodePoint(cp); continue; }
    const [base, sc] = b, off = cp - base; script = sc;
    if (CONS[off] !== undefined) {
      if (pendingA) out += 'a';
      out += (OVERRIDE[sc] && OVERRIDE[sc][off]) || CONS[off];
      pendingA = true; letters++;
    } else if (SIGNS[off] !== undefined) { out += SIGNS[off]; pendingA = false; }
    else if (off === VIRAMA) pendingA = false;
    else if (off === NUKTA) { /* dot under a letter: sound already close enough */ }
    else if (VOWELS[off] !== undefined) { if (pendingA) out += 'a'; pendingA = false; out += VOWELS[off]; letters++; }
    else if (off === ANUSVARA || off === CANDRA) {
      if (pendingA) { out += 'a'; pendingA = false; }
      const next = cps[i + 1] !== undefined && blockOf(cps[i + 1]) ? CONS[cps[i + 1] - blockOf(cps[i + 1])[0]] : null;
      out += next && /^[pbm]/.test(next) ? 'm' : next ? 'n' : (sc === 'deva' || sc === 'guru' || sc === 'gujr' || sc === 'beng' ? 'n' : 'm');
    }
    else if (off === VISARGA) { if (pendingA) { out += 'a'; pendingA = false; } out += 'h'; }
    else if (off >= 0x66 && off <= 0x6F) { if (pendingA) { out += 'a'; pendingA = false; } out += String(off - 0x66); }
    else if (off === 0x50) { out += 'om'; pendingA = false; }
    else if (off === 0x64 || off === 0x65) { if (pendingA) { out += 'a'; pendingA = false; } out += '.'; }
    // other marks (Tamil aytham, length marks...) are left out
  }
  if (pendingA && !(DROP_FINAL_A.has(script) && letters > 1)) out += 'a';
  return out;
}

// Whole line: word by word, keeping spaces and punctuation.
function romanize(text) {
  if (!hasIndic(text)) return text;
  return String(text).split(/(\s+)/).map(w => (/\s/.test(w) ? w : romanizeWord(w))).join('');
}

module.exports = { romanize, romanizeWord, hasIndic };
