// Draws Halo's icon (a vinyl record with a glowing purple-pink label) to build/icon.png. Run with: electron tools/make-icon.js
const { app, nativeImage } = require('electron');
const fs = require('fs'), path = require('path');
app.whenReady().then(() => {
  const S = 512, buf = Buffer.alloc(S * S * 4), c = S / 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x + .5 - c, y + .5 - c), i = (y * S + x) * 4, ang = Math.atan2(y - c, x - c);
    let r = 0, g = 0, b = 0, a = 0;
    if (d < 240) {
      a = 255;
      const groove = (Math.sin(d * 1.1) + 1) * 6, shine = Math.max(0, Math.cos(ang * 2 - .8)) * 28;
      r = g = b = 16 + groove + shine;
    }
    if (d < 100) { const t = (x + y) / (2 * S); r = 140 + 115 * t; g = 70 - 20 * t; b = 255 - 90 * t; }
    if (d < 100 && d > 94) { r *= .7; g *= .7; b *= .7; }
    if (d < 12) { r = g = b = 8; }
    if (d >= 238 && d < 240.5) a = Math.round(255 * (240.5 - d) / 2.5);
    buf[i] = Math.min(255, b); buf[i + 1] = Math.min(255, g); buf[i + 2] = Math.min(255, r); buf[i + 3] = a; // BGRA
  }
  const img = nativeImage.createFromBitmap(buf, { width: S, height: S });
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.png'), img.toPNG());
  app.quit();
});
