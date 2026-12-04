// Parses LRC (and "enhanced" LRC with <mm:ss.xx> word stamps) into lines with per-word timing.
// LRCLIB mostly times whole lines; for those, word timing is estimated from word length.

const TS = /\[(\d+):(\d+(?:[.:]\d+)?)\]/g;
const WORD_TS = /<(\d+):(\d+(?:[.:]\d+)?)>/g;
const toMs = (m, s) => Math.round((+m * 60 + parseFloat(String(s).replace(':', '.'))) * 1000);

// Rough number of sung syllables in a word, for any script.
const VIRAMA = /[्্੍્୍்్್്]/g;
function syllables(w) {
  const cjk = (w.match(/[぀-ヿ㐀-鿿가-힯]/g) || []).length;
  if (cjk) return cjk;                                   // Japanese / Chinese / Korean: one per character
  if (/[ऀ-෿]/.test(w)) {                       // Indian scripts: letters, minus joined consonants
    const letters = (w.match(/\p{L}/gu) || []).length;
    return Math.max(1, letters - (w.match(VIRAMA) || []).length);
  }
  return Math.max(1, (w.toLowerCase().match(/[aeiouyàáâãäåèéêëìíîïòóôõöùúûü]+/g) || []).length);
}

function parseLrc(text, durMs) {
  const raw = [];
  for (const line of text.split(/\r?\n/)) {
    const stamps = [...line.matchAll(TS)];
    if (!stamps.length) continue;
    const body = line.replace(TS, '').trim();
    for (const st of stamps) raw.push({ t: toMs(st[1], st[2]), body });
  }
  raw.sort((a, b) => a.t - b.t);

  const lines = [];
  for (let i = 0; i < raw.length; i++) {
    const { t, body } = raw[i];
    const next = i + 1 < raw.length ? raw[i + 1].t : (durMs || t + 6000);
    const end = Math.max(t + 300, next);
    let words = [];

    if (WORD_TS.test(body)) {
      WORD_TS.lastIndex = 0;
      const parts = body.split(WORD_TS); // [pre, m, s, word, m, s, word, ...]
      const stamped = [];
      for (let k = 1; k + 2 < parts.length + 1; k += 3) {
        const w = (parts[k + 2] || '').trim();
        if (w) stamped.push({ w, t: toMs(parts[k], parts[k + 1]) });
      }
      words = stamped.map((x, k) => ({ ...x, end: k + 1 < stamped.length ? stamped[k + 1].t : end }));
    } else if (body) {
      const tokens = body.split(/\s+/).filter(Boolean);
      // How long the line is sung: singers mostly fill the time until the next line, so a line
      // up to 7 s long gets 92% of it. Before a long gap (an instrumental) it's estimated from syllables.
      const units = tokens.map(syllables);
      const sylls = units.reduce((a, b) => a + b, 0);
      const gap = end - t;
      const guess = sylls * 230 + tokens.length * 40;
      const span = gap <= 7000 ? Math.max(300, gap * .92) : Math.min(gap - 120, Math.max(700, guess));
      const weights = units.map(u => u + .5);
      const total = weights.reduce((a, b) => a + b, 0);
      let acc = t;
      words = tokens.map((w, k) => {
        const d = span * weights[k] / total;
        const o = { w, t: Math.round(acc), end: Math.round(acc + d) };
        acc += d;
        return o;
      });
    }
    const textOut = words.length ? words.map(w => w.w).join(' ') : body;
    lines.push({ t, end, text: textOut, words, gap: !textOut });
  }
  return lines;
}

module.exports = { parseLrc };
