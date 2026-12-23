/* Beyond the Shift /beta — splash on high-impact buttons (POLISH-AUDIT #46).
   Opt in with data-splash, or match one of the booking selectors below (works for buttons drawn later by JS).
   Fires on press, never delays navigation, no sound. Reduced motion: a quick ring only. */
(() => {
  const SEL = '[data-splash], [data-confirm], a[href*="book/?camp="], a.nav-cta[href$="calendar/"]';
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const EASE_UP = "cubic-bezier(.2, .8, .3, 1)";

  function splash(btn, x, y) {
    const r = btn.getBoundingClientRect();
    if (x == null) { x = r.left + r.width / 2; y = r.top + r.height / 2; }
    btn.classList.add("fx-splashy");

    // ripple ring inside the button, from the tap point
    const ring = document.createElement("span");
    ring.className = "fx-ring"; ring.setAttribute("aria-hidden", "true");
    ring.style.setProperty("--x", `${x - r.left}px`);
    ring.style.setProperty("--y", `${y - r.top}px`);
    ring.style.setProperty("--s", Math.ceil(Math.hypot(r.width, r.height) / 7));
    btn.appendChild(ring);
    ring.addEventListener("animationend", () => ring.remove(), { once: true });
    spray(x, y);
  }

  // spray: droplets thrown up and out like a bow wave hitting a chop, then falling back.
  // o.n droplets, o.size / o.power scale them down for small things (calendar bars landing, 13 Nov)
  function spray(x, y, o = {}) {
    if (reduce.matches) return;
    const n = o.n || 13 + Math.round(Math.random() * 4), sz = o.size || 1, pw = o.power || 1;
    for (let i = 0; i < n; i++) {
      const d = document.createElement("span");
      d.className = "fx-drop"; d.setAttribute("aria-hidden", "true");
      const size = (6 + Math.random() * 6) * sz;
      d.style.setProperty("--d", `${size}px`);
      document.body.appendChild(d);
      const ang = (-90 + (Math.random() * 2 - 1) * 78) * Math.PI / 180;   // mostly upward fan
      const v = (48 + Math.random() * 56) * pw;
      const dx = Math.cos(ang) * v, dy = Math.sin(ang) * v;
      const fall = (26 + Math.random() * 30) * pw;
      const x0 = x - size / 2, y0 = y - size / 2;
      const dur = 460 + Math.random() * 180;
      d.animate([
        { transform: `translate(${x0}px, ${y0}px) scale(.4)`, opacity: 0 },
        { transform: `translate(${x0 + dx * .55}px, ${y0 + dy * .7}px) scale(1)`, opacity: 1, offset: .3, easing: "ease-out" },
        { transform: `translate(${x0 + dx}px, ${y0 + dy}px) scale(.9)`, opacity: .9, offset: .55, easing: "ease-in" },
        { transform: `translate(${x0 + dx * 1.2}px, ${y0 + dy + fall}px) scale(.35)`, opacity: 0 }
      ], { duration: dur, easing: EASE_UP, fill: "forwards" }).finished.then(() => d.remove(), () => d.remove());
    }
  }

  // pointerdown so the spray starts the instant you press (before a link navigates)
  document.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    const btn = e.target.closest(SEL);
    if (btn && !btn.disabled) splash(btn, e.clientX, e.clientY);
  }, { passive: true });
  // keyboard presses (Enter / Space) come through as clicks with detail 0
  document.addEventListener("click", e => {
    if (e.detail !== 0) return;
    const btn = e.target.closest(SEL);
    if (btn && !btn.disabled) splash(btn);
  });

  window.BTSfx = Object.assign(window.BTSfx || {}, { splash, spray });

  /* #9 picture skeletons: fx.css runs a wind-streak shimmer behind an image until it's here (or failed). */
  document.querySelectorAll("img").forEach(img => {
    const done = () => img.classList.add("is-loaded");
    if (img.complete) done();
    else { img.addEventListener("load", done, { once: true }); img.addEventListener("error", done, { once: true }); }
  });
})();

/* ---- Get the Weymouth guide ready before it is opened (22 Dec 2026). Its 3D map is about 2 MB (1 MB on a phone), so any page that
   links to it fetches it quietly: the page, code and loading picture once this page has settled; the big map files only when a link
   has been on screen for a moment, or is pointed at, touched or tabbed to. The list comes from the guide's own <link rel=preload>
   tags, so it never goes out of step. Nothing on Data Saver or a slow connection; on mobile data the big files wait for a touch. ---- */
(() => {
  "use strict";
  const SEL = 'a[href*="venues/weymouth/"], a[href^="weymouth/"]', net = navigator.connection || {};
  if (/\/venues\/weymouth\//.test(location.pathname) || net.saveData || /2g|3g/.test(net.effectiveType || "")) return;
  const isIt = a => a && /\/venues\/weymouth\/$/.test(new URL(a.href, location.href).pathname);
  let small = null, big = null;
  const get = u => fetch(u, { priority: "low" }).then(r => r.blob()).catch(() => {});
  const list = url => small ||= fetch(url, { priority: "low" }).then(r => r.ok ? r.text() : "").then(async html => {
    const d = new DOMParser().parseFromString(html, "text/html"), full = u => new URL(u, url).href;
    const all = [...d.querySelectorAll('link[rel="preload"], link[rel="modulepreload"], link[rel="stylesheet"], script[type="module"][src], script[src*="guide3d"]')]
      .filter(e => !e.media || matchMedia(e.media).matches).map(e => full(e.getAttribute("href") || e.getAttribute("src"))).filter(u => u.startsWith(location.origin));
    const w = /\.\.\/guide-draw\.js\?v=\w+/.exec(html); if (w) all.push(full(w[0]), full("3d/guide-draw.webp"), full("3d/guide-lights.webp"));   /* the loading picture: its worker and what it draws from */
    const heavy = u => /\/3d\/(?!guide-)[^/]+\.(webp|png|bin)$/.test(u);
    await Promise.all(all.filter(u => !heavy(u)).map(get));
    return all.filter(heavy);
  }).catch(() => []);
  const page = a => { const u = new URL(a.href, location.href); u.hash = u.search = ""; return u.href; };
  const everything = a => big ||= list(page(a)).then(async l => { for (const u of l) await get(u); });   /* one at a time: never in the way of this page */
  const start = () => {
    const links = [...document.querySelectorAll(SEL)].filter(isIt);
    if (links.length) {
      list(page(links[0]));
      if (net.type !== "cellular") {
        const t = new Map(), io = new IntersectionObserver(es => es.forEach(e => {
          clearTimeout(t.get(e.target)); if (e.isIntersecting) t.set(e.target, setTimeout(() => { io.disconnect(); everything(e.target); }, 700));
        }));
        links.forEach(a => io.observe(a));
      }
    }
  };
  ["pointerover", "touchstart", "focusin"].forEach(k => addEventListener(k, e => { const a = e.target.closest && e.target.closest(SEL); if (isIt(a)) everything(a); }, { passive: true }));   /* also links added later, as in the calendar */
  const idle = () => (window.requestIdleCallback || (f => setTimeout(f, 600)))(start, { timeout: 4000 });
  if (document.readyState === "complete") idle(); else addEventListener("load", idle, { once: true });
})();
