/* Easy reading (James, 24 Dec 2026), for dyslexic sailors: the small Aa button on the private sailor reports and the Camp Reports.
   - Any [data-easy] button works, also one drawn later (report.js puts one in each opened day).
   - html.easy comes from localStorage "bts-easy" (sailor reports set it in <head>, before the first paint), so the choice is
     remembered on this device and is the same in both places.
   - The new look soaks out from the button like ink, the same as the light / dark button (theme.js). The blot is a copy:
     once theme.js is on master the two can share one.
   - Until someone knows it is there, the button is a white pill that says "Dyslexia mode" (html.easy-new). It shrinks to the
     small Aa once pressed, or after about 8 seconds in view in an open report; from the fourth visit it starts small.
   - "bts-easy" tells sailors.js to hold the film, the snow and the slideshow. The look itself is in tools/recap/report.css. */
(() => {
  const root = document.documentElement, KEY = "bts-easy";
  try { root.classList.toggle("easy", localStorage.getItem(KEY) === "1"); } catch (e) {}
  const isOn = () => root.classList.contains("easy"), label = () => document.querySelectorAll("[data-easy]").forEach(b => b.setAttribute("aria-pressed", isOn()));
  // the line being read stays where it is while the text round it grows or shrinks
  const place = () => {
    const box = document.querySelector(".dr-open"), rc = (box || document).querySelector(".rc"); if (!rc || rc.getBoundingClientRect().top > 90) return () => {};
    const el = [...rc.querySelectorAll("h2, h3, li, p, tr")].find(x => x.getBoundingClientRect().top >= 90); if (!el) return () => {};
    const was = el.getBoundingClientRect().top;
    return () => (box || window).scrollBy({ top: el.getBoundingClientRect().top - was, behavior: "instant" });
  };
  /* ---------- Clear at first, small later (localStorage "bts-easy-met" = visits it has been shown on; 9 = has used it) ---------- */
  const MET = "bts-easy-met", met = () => { try { return +localStorage.getItem(MET) || 0; } catch (e) { return 0; } };
  const settle = n => { if (!root.classList.contains("easy-new")) return; root.classList.remove("easy-new"); clearInterval(watch); try { localStorage.setItem(MET, n); } catch (e) {} };
  root.classList.toggle("easy-new", !isOn() && met() < 3);
  let seen = 0;
  const watch = root.classList.contains("easy-new") && setInterval(() => {   // only time really on screen counts, and never on the locked page
    const b = document.querySelector(".dr-oh [data-easy], .sr-links [data-easy]"); if (!b || document.hidden) return;
    const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (b.contains(top) && (seen += .5) >= 8) settle(met() + 1);
  }, 500);
  const apply = on => { const keep = place(); root.classList.toggle("easy", on); settle(9); label(); keep(); dispatchEvent(new CustomEvent("bts-easy", { detail: on })); };
  // on a phone easy reading stacks the tables (report.css), so each cell carries its column's name
  window.BTSTables = box => box.querySelectorAll(".rc .tb table").forEach(t => {
    const h = [...t.querySelectorAll("th")].map(x => x.textContent.trim());
    t.querySelectorAll("tbody tr").forEach(r => [...r.children].forEach((c, i) => { if (i && h[i]) c.dataset.l = h[i]; }));
  });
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
  document.addEventListener("click", async ev => {
    const btn = ev.target.closest?.("[data-easy]"); if (!btn) return;
    const on = want = !want;
    try { on ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); } catch (e) {}
    if (on) await letters();
    if (want !== on || isOn() === on) return;   // pressed again while the letters loaded
    if (running) running.skipTransition();
    if (!document.startViewTransition) { apply(on); return; }
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, box = btn.getBoundingClientRect();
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
