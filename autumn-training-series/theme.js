/* Beyond the Shift: light / dark theme (James, 24 Dec 2026).
   - html[data-theme="light" | "dark"] is set here, in <head>, before the first paint, from localStorage "bts-theme".
   - No choice made yet = no attribute: every page keeps its own designed look (dark site, white camp pages).
     The first press flips whatever the page looks like now; after that the choice holds on every page.
   - The new theme soaks out from the button like ink: a view transition whose new picture is clipped to a growing,
     uneven blot with a few drops running ahead of it. Browsers without view transitions just switch.
   Colours live in theme.css. tools/nav.py puts the button and these two files on every page. */
(() => {
  const root = document.documentElement, KEY = "bts-theme";
  const read = () => { try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : null; } catch (e) { return null; } };
  root.classList.add("theme-js");
  const saved = read();
  if (saved) root.dataset.theme = saved;

  const now = () => root.dataset.theme || (document.body && document.body.matches(".cx:not(.cx-gallery)") ? "light" : "dark");
  const label = () => {
    const t = `Switch to ${now() === "light" ? "dark" : "light"} mode`;
    document.querySelectorAll("[data-theme-toggle]").forEach(b => { b.setAttribute("aria-label", t); b.title = t; });
  };
  const apply = t => {
    root.dataset.theme = t;
    label();
    dispatchEvent(new CustomEvent("bts-theme", { detail: t }));   // canvases that read colours can redraw
  };

  /* ---------- The blot ----------
     One closed curve of N points round the button. Each angle has its own pace (a few waves of noise with random
     phases), so fingers run ahead and bays lag; the noise drifts as it grows, so it flows instead of zooming.
     Drops land just ahead of the edge and are swallowed. Every frame has the same path commands, so the browser
     can tween between them. */
  const N = 132, STEPS = 30, TAU = Math.PI * 2;
  const blot = (cx, cy, reach) => {
    const waves = [[2, .08], [3, .09], [5, .09], [9, .075], [14, .055], [23, .035], [37, .014]].map(([f, a]) => ({ f, a, p: Math.random() * TAU, d: (Math.random() - .5) * 2.4 }));
    const noise = (th, t) => waves.reduce((s, w) => s + w.a * Math.sin(w.f * th + w.p + w.d * t), 0);
    const loop = pts => {
      const mid = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
      let s = `M${mid(pts[pts.length - 1], pts[0])}`;
      pts.forEach((p, i) => { s += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${mid(p, pts[(i + 1) % pts.length])}`; });
      return s + "Z";
    };
    const size = t => reach * 1.75 * (.012 + .988 * Math.pow(t, 1.7));
    const edge = (th, t) => size(t) * (1 + noise(th, t));
    const drops = Array.from({ length: 26 }, (_, i) => {
      const th = (i + Math.random()) / 26 * TAU, born = .12 + Math.random() * .5;
      return { th, born, dist: edge(th, born) * (1.1 + Math.random() * .16) + 14, r: 5 + Math.random() * 9 + reach * .024 * Math.random() ** 2 };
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

  let running = null;
  const flip = btn => {
    const next = now() === "light" ? "dark" : "light";
    try { localStorage.setItem(KEY, next); } catch (e) {}
    if (running) running.skipTransition();
    if (!document.startViewTransition) { apply(next); return; }
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;   // fx.css then does a short cross-fade
    const box = btn.getBoundingClientRect();
    root.classList.add("theme-flip");
    if (!calm) root.classList.add("theme-ink");
    const vt = running = document.startViewTransition(() => apply(next));
    if (!calm) vt.ready.then(() => {
      const pic = getComputedStyle(root, "::view-transition");
      const w = parseFloat(pic.width) || innerWidth, h = parseFloat(pic.height) || innerHeight;
      const x = box.left + box.width / 2, y = box.top + box.height / 2 + Math.max(0, h - innerHeight);   // phones: the picture starts under the address bar
      const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
      root.animate({ clipPath: blot(x, y, reach) }, { duration: Math.min(1150, 820 + reach * .16), easing: "linear", fill: "both", pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
    const done = () => { if (running === vt) { running = null; root.classList.remove("theme-flip", "theme-ink"); } };
    vt.finished.then(done, done);
  };

  addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-theme-toggle]"); if (b) flip(b); });
  addEventListener("storage", e => { if (e.key === KEY && read()) apply(read()); });          // other open tabs follow
  addEventListener("pageshow", e => { if (e.persisted && read() && read() !== root.dataset.theme) apply(read()); });   // Back button
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", label); else label();
})();
