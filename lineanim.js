// How a new lyric line arrives (Settings → Lyrics → New line). Each word comes in on its own, one just after
// another, moved by a real spring: it rises, goes a touch past its place, and settles back down.
//   bounce - rises from below, overshoots a little, settles (the default)
//   glide  - floats up out of a soft blur, no overshoot
//   jelly  - rises with a small wobble, like it landed
//   pop    - grows from small with a springy bounce
//   off    - no animation
const HaloLineAnim = (() => {
  // Sample a damped spring (0 → 1) into a CSS linear() easing, so the browser plays it smoothly on its own.
  const cache = {};
  function spring(stiff, damp) {
    const key = stiff + '/' + damp;
    if (cache[key]) return cache[key];
    let x = 0, v = 0, t = 0;
    const dt = 1 / 240, pts = [0];
    while (t < 2.5) {
      for (let k = 0; k < 4; k++) { const a = stiff * (1 - x) - damp * v; v += a * dt; x += v * dt; t += dt; }
      pts.push(+x.toFixed(4));
      if (t > .25 && Math.abs(1 - x) < .0015 && Math.abs(v) < .02) break;
    }
    pts[pts.length - 1] = 1;
    return (cache[key] = { easing: `linear(${pts.join(', ')})`, duration: Math.round(t * 1000) });
  }
  const STYLES = {
    bounce: { from: 'translateY(.62em) scale(.96)', s: [190, 15], blur: 6 },
    glide: { from: 'translateY(.42em)', s: [70, 17], blur: 10 },
    jelly: { from: 'translateY(.55em) rotate(-7deg) scale(.94)', s: [240, 11], blur: 4, origin: '50% 90%' },
    pop: { from: 'scale(.55)', s: [300, 16], blur: 5 },
  };
  // container: the line; sel: its words (if none are found, the whole line moves as one)
  function play(container, style = 'bounce', sel = '.w') {
    const S = STYLES[style];
    if (!container || !S || !container.animate) return;
    let els = [...container.querySelectorAll(sel)];
    if (!els.length) els = [container];
    const sp = spring(S.s[0], S.s[1]), gap = Math.min(55, 420 / Math.max(1, els.length));
    els.forEach((el, i) => {
      if (getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
      if (S.origin) el.style.transformOrigin = S.origin;
      const delay = i * gap;
      el.getAnimations().forEach(a => { if (a.id === 'halo-line') a.cancel(); });
      const a = el.animate([{ transform: S.from }, { transform: 'none' }], { duration: sp.duration, easing: sp.easing, delay, fill: 'backwards' });
      a.id = 'halo-line';
      const b = el.animate([{ opacity: 0, filter: `blur(${S.blur}px)` }, { opacity: 1, filter: 'blur(0px)' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)', delay, fill: 'backwards' });
      b.id = 'halo-line';
    });
  }
  return { play, styles: Object.keys(STYLES) };
})();
if (typeof module !== 'undefined') module.exports = { HaloLineAnim };
