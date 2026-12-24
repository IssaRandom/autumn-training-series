/* Easy reading switch on the private sailor reports (James, 24 Dec 2026), for dyslexic sailors.
   - html.easy is set in <head> before the first paint, from localStorage "bts-easy"; the choice is remembered on this device.
   - The new look soaks out from the switch like ink, the same as the light / dark button (theme.js). The blot is a copy:
     once theme.js is on master the two can share one.
   - "bts-easy" tells sailors.js to hold the film, the snow and the slideshow. The look itself is in sailors.css. */
(() => {
  const root = document.documentElement, KEY = "bts-easy", btn = document.querySelector("[data-easy]"); if (!btn) return;
  const isOn = () => root.classList.contains("easy"), label = () => btn.setAttribute("aria-checked", isOn());
  const apply = on => { root.classList.toggle("easy", on); label(); dispatchEvent(new CustomEvent("bts-easy", { detail: on })); };
  // the letters are fetched before the ink starts, so it never spreads over the wrong font; a slow line stops waiting
  const letters = () => Promise.race([Promise.all([400, 700].map(w => document.fonts.load(w + " 1em OpenDyslexic"))), new Promise(r => setTimeout(r, 2500))]).catch(() => {});

  /* ---------- The blot ----------
     One closed curve of N points round the button. Each angle has its own pace (a few waves of noise with random
     phases), so fingers run ahead and bays lag; the noise drifts as it grows, so it flows instead of zooming.
     Drops land just ahead of the edge and are swallowed. Every frame has the same path commands, so the browser
     can tween between them. */
  const N = 84, STEPS = 30, TAU = Math.PI * 2;
  const blot = (cx, cy, reach) => {
    const waves = [[2, .10], [3, .10], [5, .09], [8, .06], [13, .035], [21, .018]].map(([f, a]) => ({ f, a, p: Math.random() * TAU, d: (Math.random() - .5) * 2.4 }));
    const noise = (th, t) => waves.reduce((s, w) => s + w.a * Math.sin(w.f * th + w.p + w.d * t), 0);
    const loop = pts => {
      const mid = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
      let s = `M${mid(pts[pts.length - 1], pts[0])}`;
      pts.forEach((p, i) => { s += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${mid(p, pts[(i + 1) % pts.length])}`; });
      return s + "Z";
    };
    const size = t => reach * 1.75 * (.012 + .988 * Math.pow(t, 1.7));
    const edge = (th, t) => size(t) * (1 + noise(th, t));
    const drops = Array.from({ length: 16 }, (_, i) => {
      const th = (i + Math.random()) / 16 * TAU, born = .12 + Math.random() * .5;
      return { th, born, dist: edge(th, born) * (1.1 + Math.random() * .16) + 14, r: 5 + Math.random() * 8 + reach * .016 * Math.random() };
    });
    return Array.from({ length: STEPS + 1 }, (_, k) => {
      const t = k / STEPS, pts = [];
      for (let i = 0; i < N; i++) { const th = i / N * TAU, r = edge(th, t); pts.push([cx + Math.cos(th) * r, cy + Math.sin(th) * r]); }
      let d = loop(pts);
      for (const o of drops) {
        const g = Math.max(0, Math.min(1, (t - o.born) / .1)), r = o.r * g * (2 - g), x = cx + Math.cos(o.th) * o.dist, y = cy + Math.sin(o.th) * o.dist;
        d += loop(Array.from({ length: 8 }, (_, i) => { const a = i / 8 * TAU, q = r * (1 + .16 * Math.sin(i * 2.4 + o.th * 9)); return [x + Math.cos(a) * q, y + Math.sin(a) * q]; }));
      }
      return `path("${d}")`;
    });
  };

  let running = null, want = isOn();
  btn.addEventListener("click", async () => {
    const on = want = !want;
    try { on ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); } catch (e) {}
    if (on) await letters();
    if (want !== on || isOn() === on) return;   // pressed again while the letters loaded
    if (running) running.skipTransition();
    if (!document.startViewTransition) { apply(on); return; }
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, box = btn.querySelector("span").getBoundingClientRect();
    root.classList.add("easy-flip"); if (!calm) root.classList.add("easy-ink");
    const vt = running = document.startViewTransition(() => apply(on));
    if (!calm) vt.ready.then(() => {
      const pic = getComputedStyle(root, "::view-transition"), w = parseFloat(pic.width) || innerWidth, h = parseFloat(pic.height) || innerHeight;
      const x = box.left + box.width / 2, y = box.top + box.height / 2 + Math.max(0, h - innerHeight);   // phones: the picture starts under the address bar
      const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
      root.animate({ clipPath: blot(x, y, reach) }, { duration: Math.min(1150, 820 + reach * .16), easing: "linear", fill: "both", pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
    const done = () => { if (running === vt) { running = null; root.classList.remove("easy-flip", "easy-ink"); } };
    vt.finished.then(done, done);
  });
  label();
})();
