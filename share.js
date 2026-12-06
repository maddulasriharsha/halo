// Share: the current lyric line on the album cover, saved as a picture (Pictures › Halo) and copied.
// Used by the full-screen views (S key, control bar) and the side panel. Needs shared.js (H).
const loadImg = (src) => new Promise((res) => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
function wrapText(x, text, maxW) {
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}
let sharing = false;
async function haloShare(toast) {
  const t = H.s.track; if (!t || sharing) return;
  sharing = true;
  try {
    const L = H.lines(); let i = H.lineIndex();
    while (i > 0 && L[i] && L[i].gap) i--; // on a pause, take the line just sung
    const line = L[i] && !L[i].gap ? L[i] : null;
    const fmt = H.s.settings.shareFormat || 'story';
    const [W, Hh] = fmt === 'square' ? [1080, 1080] : fmt === 'wide' ? [1920, 1080] : [1080, 1920];
    const c = document.createElement('canvas'); c.width = W; c.height = Hh;
    const x = c.getContext('2d'), img = await loadImg(t.cover), font = getComputedStyle(document.body).fontFamily;
    // background: the cover, blurred and darkened (or the album colours)
    if (img) { const sc = Math.max(W / img.width, Hh / img.height) * 1.2; x.filter = 'blur(70px) saturate(1.5) brightness(.55)'; x.drawImage(img, (W - img.width * sc) / 2, (Hh - img.height * sc) / 2, img.width * sc, img.height * sc); x.filter = 'none'; }
    else { const g = x.createLinearGradient(0, 0, W, Hh); g.addColorStop(0, H.colors.a); g.addColorStop(1, H.colors.bg); x.fillStyle = g; x.fillRect(0, 0, W, Hh); }
    x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(0, 0, W, Hh);
    const wide = fmt === 'wide', pad = wide ? 120 : 96;
    const cs = wide ? 560 : fmt === 'square' ? 300 : 620, cx = wide ? pad : (W - cs) / 2, cy = wide ? (Hh - cs) / 2 : fmt === 'square' ? 110 : 260;
    // the cover with rounded corners and a soft shadow
    x.save(); x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 60; x.shadowOffsetY = 24;
    x.beginPath(); x.roundRect(cx, cy, cs, cs, 36); x.fillStyle = '#222'; x.fill(); x.restore();
    if (img) { x.save(); x.beginPath(); x.roundRect(cx, cy, cs, cs, 36); x.clip(); x.drawImage(img, cx, cy, cs, cs); x.restore(); }
    // the lyric
    const tx = wide ? cx + cs + 90 : pad, tw = wide ? W - tx - pad : W - pad * 2;
    let ty = wide ? Hh / 2 - 120 : cy + cs + (fmt === 'square' ? 90 : 150);
    const text = line ? line.text : t.title, size = fmt === 'square' ? 62 : 76;
    x.fillStyle = '#fff'; x.textBaseline = 'top'; x.textAlign = wide ? 'left' : 'center';
    x.font = `800 ${size}px ${font}`;
    const ax = wide ? tx : W / 2;
    let rows = wrapText(x, text, tw); if (rows.length > 4) rows = rows.slice(0, 4);
    for (const r of rows) { x.fillText(r, ax, ty); ty += size * 1.22; }
    if (line && line.sub) { x.font = `600 ${Math.round(size * .5)}px ${font}`; x.globalAlpha = .7; for (const r of wrapText(x, line.sub, tw).slice(0, 3)) { x.fillText(r, ax, ty + 8); ty += size * .62; } x.globalAlpha = 1; }
    // song, artist and a small Halo mark
    x.font = `700 ${Math.round(size * .46)}px ${font}`; x.globalAlpha = .9; x.fillText(t.title, ax, ty + 40);
    x.font = `500 ${Math.round(size * .4)}px ${font}`; x.globalAlpha = .6; x.fillText(t.artist, ax, ty + 40 + size * .6);
    x.font = `700 26px ${font}`; x.globalAlpha = .45; x.textAlign = 'center'; x.fillText('Halo', W / 2, Hh - 70);
    const res = await window.halo.shareImage(c.toDataURL('image/png'), `${t.title} - ${t.artist}`);
    toast(res && res.ok ? (res.copied ? 'Saved to Pictures › Halo and copied' : 'Saved to Pictures › Halo') : 'Could not save the picture');
  } finally { sharing = false; }
}

