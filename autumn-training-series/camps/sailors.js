/* Private sailor reports (James, 24 Dec 2026). Each report is sealed; it opens with the key in the link (#k=…, from the parent's
   WhatsApp message or the button inside the unlocked Camp Reports) plus the sailor's own 4-digit passcode. Built by tools/recap/sailor_reports.py. */
(() => {
  const $ = s => document.querySelector(s), root = $("[data-sailors]"); if (!root) return;
  const NY = root.classList.contains("sr-ny"), CAMP = NY ? "New Year's Camp" : "Christmas Camp";   // the page's look: Christmas (24 Dec) or New Year (30 Dec)

  /* the Menu button: this page has its own look, so it doesn't load vt.js or camps.js, which run the menu elsewhere */
  const nav = $("[data-nav]"), menu = $("[data-nav-toggle]"), links = $("#nav-links"), phone = matchMedia("(max-width: 820px)");
  const setMenu = open => { nav.classList.toggle("is-open", open); menu.setAttribute("aria-expanded", open); links.inert = phone.matches && !open; };
  const menuOpen = () => nav.classList.contains("is-open");
  const solid = () => nav.classList.toggle("is-solid", scrollY > 60); solid(); addEventListener("scroll", solid, { passive: true });   // dark bar over the white cards
  setMenu(false); phone.addEventListener("change", () => setMenu(false));
  menu.addEventListener("click", e => { const open = !menuOpen(); setMenu(open); if (open && e.detail === 0) links.querySelector("a").focus(); });   // keyboard: on to the first link
  links.addEventListener("click", e => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("click", e => { if (menuOpen() && !nav.contains(e.target)) setMenu(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && menuOpen()) { setMenu(false); menu.focus(); } });

  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, easy = () => document.documentElement.classList.contains("easy"), SLUG = root.dataset.sailors, LINK = "bts-sailors:" + SLUG;
  const lock = $(".sr-lock"), view = $("[data-report-view]"), msg = $(".sr-msg"), form = $(".sr-form"), input = form.querySelector("input"), btn = form.querySelector("button");
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), clean = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const store = (st, k, v) => { try { return v === undefined ? st.getItem(k) : v === null ? st.removeItem(k) : st.setItem(k, v); } catch (e) { return null; } };
  const linkKey = () => { const m = /[#&]k=([\w-]{16,})/.exec(location.hash); if (m) store(localStorage, LINK, m[1]); return m ? m[1] : store(localStorage, LINK); };
  const unseal = async (raw, data) => crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12) }, await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]), data.slice(12));
  let data;
  const getData = async () => data || (data = await fetch("data.json", { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));

  async function openWith(pw) {
    const d = await getData(), base = await crypto.subtle.importKey("raw", new TextEncoder().encode(linkKey() + ":" + clean(pw)), "PBKDF2", false, ["deriveBits"]);
    const key = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64(d.salt), iterations: d.rounds }, base, 256);
    for (const r of d.reports) { try { return JSON.parse(new TextDecoder().decode(await unseal(key, b64(r)))); } catch (e) { /* someone else's */ } }
    return null;
  }

  /* a string of bulbs hung across the top of the photo */
  function lights() {
    const N = innerWidth < 760 ? 9 : 13, W = 720, col = ["#ffcf7a", "#ff5a5f", "#ffcf7a", "#6fb1ff", "#ffcf7a", "#5fd39a"];
    const y = x => 10 + 30 * Math.abs(Math.sin(x / W * Math.PI * 3)), pts = Array.from({ length: 61 }, (_, i) => `${i * W / 60},${y(i * W / 60).toFixed(1)}`).join(" ");
    const r = innerWidth < 760 ? 1.5 : 1;
    return `<svg class="sr-lights" viewBox="0 0 ${W} 80" aria-hidden="true"><defs>${[...new Set(col)].map((c, i) => `<radialGradient id="h${c.slice(1)}"><stop offset="0" stop-color="${c}" stop-opacity=".95"/><stop offset=".35" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join("")}</defs>
      <polyline class="wire" points="${pts}"/>${Array.from({ length: N }, (_, i) => { const x = (i + .5) * W / N, c = col[i % col.length];
        return `<g style="--i:${i}" transform="translate(${x.toFixed(1)} ${y(x).toFixed(1)}) scale(${r})"><circle class="halo" cy="13" r="34" fill="url(#h${c.slice(1)})"/><rect class="cap" x="-4" y="-1" width="8" height="7" rx="2"/><path class="bulb" d="M-5 6h10c2.6 5 1.4 12-5 18c-6.4-6-7.600-13-5-18z" fill="${c}"/><ellipse class="bulb" cx="-1.500" cy="11" rx="1.600" ry="3.200" fill="#fff"/></g>`; }).join("")}</svg>`;
  }

  const BACK = "../#camp-reports", PHOTOS = "../#all-photos";
  const icon = p => `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">${p}</svg>`;
  const PAUSE = icon('<path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z"/>'), PLAY = icon('<path d="M8 5l11 7-11 7z"/>');

  /* The camp's whole gallery as a slideshow (James, 24 Dec). The report holds the camp key, so it can open the sealed photos. It starts
     on the camp's main photo, then goes round the rest in a new order each visit. It rests off screen, in a hidden tab, or when paused. */
  async function slideshow(rep, fig) {
    const raw = b64(rep.camp), d = await again(() => fetch("../report/data.json", { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));
    const notes = JSON.parse(new TextDecoder().decode(await unseal(raw, b64(d.blob))));
    store(localStorage, "bts-notes:" + SLUG, rep.camp);   // the Camp Reports and the gallery open without the camp password too
    let ids = [...new Set(notes.days.flatMap(x => [x.hero, ...x.photos.map(p => p.id)]).filter(Boolean))];
    view.querySelectorAll("[data-count]").forEach(el => { el.textContent = `${el.closest(".sr-links") ? "All" : "See all"} ${ids.length} photos`; });
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    if (notes.lead) ids = [notes.lead, ...ids.filter(x => x !== notes.lead)];
    const small = navigator.connection?.saveData ? "s" : "", btn = fig.querySelector(".sr-pause");
    const make = async id => {
      const buf = await again(() => fetch(`../report/p/${id}${small}.${d.open ? "jpg" : "bin"}`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }));
      const im = new Image(); im.alt = "Photo from the " + CAMP; im.src = URL.createObjectURL(new Blob([d.open ? buf : await unseal(raw, new Uint8Array(buf))], { type: "image/jpeg" }));
      await im.decode(); return im;
    };
    let at = -1, on = !calm && !easy(), seen = true, timer = 0, busy = false, ready = null, now = null;
    const ok = () => on && seen && !document.hidden && fig.isConnected;
    const plan = () => { clearTimeout(timer); if (ok()) timer = setTimeout(next, 4500); };
    async function next() {
      if (busy) return; busy = true;
      let im = null;
      try { im = await (ready || make(ids[(at + 1) % ids.length])); } catch (e) { /* skip a photo that won't load */ }
      at = (at + 1) % ids.length; ready = null; busy = false;
      if (im && fig.isConnected) {
        const old = now; now = im; fig.prepend(im);
        if (old) { old.after(im); im.animate([{ opacity: 0 }, { opacity: 1 }], { duration: calm ? 0 : 900, easing: "ease-in-out" }).onfinish = () => { old.remove(); URL.revokeObjectURL(old.src); }; }
      }
      if (ok()) { ready = make(ids[(at + 1) % ids.length]); ready.catch(() => {}); }   // the next one is ready before it is needed
      plan();
    }
    const label = () => { btn.innerHTML = on ? PAUSE : PLAY; btn.setAttribute("aria-label", on ? "Pause the slideshow" : "Play the slideshow"); };
    btn.addEventListener("click", () => { on = !on; label(); on ? next() : clearTimeout(timer); });
    // easy reading holds the slideshow still; it carries on afterwards only if easy reading was what stopped it
    let held = !calm && easy();
    addEventListener("bts-easy", () => { if (easy()) { held = on; on = false; clearTimeout(timer); } else if (held) { on = true; held = false; plan(); } label(); });
    label(); btn.hidden = false;
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; plan(); }).observe(fig);
    document.addEventListener("visibilitychange", plan);
    await next();
  }
  // patchy signal: a few more goes
  const again = (go, left = 4) => go().catch(e => { if (!left) throw e; return new Promise(r => setTimeout(r, 1500)).then(() => again(go, left - 1)); });

  /* The same bar as an opened day in the Camp Reports: title, Aa, PDF and the cross back to the camp page (James, 30 Dec).
     It takes the place of the site menu while the report is open. */
  const CROSS = $(".sr-x");
  function bar(rep) {
    const h = document.createElement("header"); h.className = "dr-oh sr-oh";
    h.innerHTML = `<div class="dr-oh-in"><div><span>Individual report</span><h3>${CAMP}</h3></div><div class="dr-oh-b">${rep.pdf && window.BTSPdf ? BTSPdf.small() : ""}</div></div>`;
    const box = h.querySelector(".dr-oh-b"), aa = $("[data-easy]");   // Aa and the cross come over from the corner of the locked screen
    if (aa) box.prepend(aa); box.append(CROSS); setMenu(false); nav.hidden = true; nav.after(h); root.classList.add("sr-read");
  }
  // Esc is the cross too, as in the Camp Reports; the Save as PDF window keeps its own Esc (pdf.js)
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !e.defaultPrevented && nav.hidden) location.href = CROSS.href; });

  async function show(rep) {
    lock.hidden = true; view.hidden = false;
    view.innerHTML = `<div class="sr-col"><section class="sr-hero">${NY ? "" : lights()}<figure><button class="sr-pause" type="button" hidden></button>
        <figcaption><h1 tabindex="-1"></h1><p></p></figcaption></figure></section>
      <div class="sr-links"><a href="${BACK}" aria-label="Back to the ${CAMP}">← Camp page</a><a href="${PHOTOS}" data-count>All photos</a></div><div class="rc">${rep.html}</div>
      <section class="sr-end"><h2>${NY ? "Happy New Year" : "Merry Christmas"}</h2><p>${NY ? "Thanks for a brilliant camp. See you on the water in 2027." : "Thanks for a brilliant week on the water. Have a great break, and we'll see you out there next year."}<b>James and Kai</b></p>
        <div><a class="btn btn-accent" href="${BACK}">Back to the ${CAMP}</a><a class="btn btn-line" href="${PHOTOS}" data-count>See all the photos</a><a class="btn btn-line" href="/camps/">See the next camps</a>${rep.pdf && window.BTSPdf ? BTSPdf.button("btn btn-line") : ""}</div></section></div>`;
    bar(rep);
    if (rep.bg) { const b = $(".sr-photo"); b.style.backgroundImage = `url("${rep.bg}")`; b.classList.add("is-own"); root.classList.add("sr-own"); }   // a sailor's own background, sealed inside the report (30 Dec)
    view.querySelector("h1").textContent = rep.name; view.querySelector("figcaption p").textContent = rep.sub;
    window.BTSTables?.(view);   // easy.js
    if (rep.pdf && window.BTSPdf) {   // Save as PDF (30 Dec): sealed with this sailor's own key, which only their report holds
      BTSPdf.wire(document.body, { name: `${rep.name} ${CAMP} report`, ids: rep.pdf, load: async id => { const r = await fetch(`pdf/${id}.bin`); if (!r.ok) throw new Error(r.status); return unseal(b64(rep.pdf.key), new Uint8Array(await r.arrayBuffer())); } });
    }
    const cards = [...view.querySelectorAll(".rc .card")];
    cards.forEach((c, i) => c.querySelector(".n")?.classList.add("b" + i % 3)); cards[cards.length - 1]?.classList.add("is-gift");
    scrollTo(0, 0); view.querySelector("h1").focus({ preventScroll: true });
    slideshow(rep, view.querySelector("figure")).catch(() => {});
    if (!calm && !easy()) {   // the photo settles in, the lights come on one after another, then the cards follow
      view.querySelector("figure").animate([{ opacity: 0, transform: "translateY(26px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 700, easing: "cubic-bezier(.16,1,.3,1)" });
      cards.slice(0, 3).forEach((c, i) => c.animate([{ opacity: 0, transform: "translateY(30px)" }, { opacity: 1, transform: "none" }], { duration: 620, delay: 260 + 110 * i, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" }));
    }
    setTimeout(() => view.querySelector(".sr-lights")?.classList.add("is-on"), calm || easy() ? 0 : 420);
  }

  form.addEventListener("submit", async e => {
    e.preventDefault(); if (btn.disabled) return;
    if (!clean(input.value)) { input.focus(); return; }
    btn.disabled = true; msg.textContent = "";
    try {
      const rep = await openWith(input.value);
      if (rep) { store(sessionStorage, LINK, input.value); show(rep); }
      else {
        msg.textContent = "That passcode didn't work. Check it against your WhatsApp message.";
        if (!calm) form.animate([0, -10, 9, -6, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 400 }); input.select();
      }
    } catch (x) { msg.textContent = "Couldn't load the report. Check your signal and try again."; }
    btn.disabled = false;
  });

  if (!window.crypto?.subtle || !linkKey()) {
    form.hidden = true; $("[data-lock-text]").innerHTML = `This page only opens from the link in your WhatsApp message, or from the button in the <a href="../#camp-reports">Camp Reports</a> once they're unlocked.`;
  } else { const pw = store(sessionStorage, LINK); if (pw) openWith(pw).then(r => r && show(r)).catch(() => {}); }

  /* film: still picture if motion is off or the phone won't autoplay; it rests while the tab is hidden */
  const film = $(".sr-tree video"); if (!film) return;   // New Year: a still photo, no film or snow
  if (calm || easy()) film.removeAttribute("autoplay"), film.pause(); else film.play()?.catch(() => {});

  /* a little snow, behind the report */
  const cv = $(".sr-snow"); if (calm) return;
  const cx = cv.getContext("2d"); let W, H, flakes = [], raf, last = 0;
  const size = () => { const r = Math.min(devicePixelRatio, 1.5); W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; cx.setTransform(r, 0, 0, r, 0, 0);
    const n = Math.min(70, Math.round(W * H / 15000)); flakes = Array.from({ length: n }, (_, i) => flakes[i] || { x: Math.random(), y: Math.random(), z: .35 + Math.random() * .65, p: Math.random() * 6.3 }); };
  const tick = t => { const dt = Math.min(.05, (t - last) / 1000); last = t; cx.clearRect(0, 0, W, H); cx.fillStyle = "#fff";
    for (const f of flakes) { f.y += dt * 38 * f.z / H; f.x += dt * Math.sin(t / 1800 + f.p) * 12 * f.z / W; if (f.y > 1.02) { f.y = -.02; f.x = Math.random(); }
      cx.globalAlpha = .75 * f.z; cx.beginPath(); cx.arc(f.x * W, f.y * H, 2.6 * f.z, 0, 6.3); cx.fill(); } raf = requestAnimationFrame(tick); };
  const run = () => { cancelAnimationFrame(raf); if (document.hidden || easy()) film.pause(); else { film.play()?.catch(() => {}); last = performance.now(); raf = requestAnimationFrame(tick); } };
  size(); addEventListener("resize", size); document.addEventListener("visibilitychange", run); addEventListener("bts-easy", run); run();
})();
