/* /camps/ and camp pages (design pass 12 Dec 2026): nav, countdowns, late-booking line,
   the road to Volos lighting up as you scroll, and the phone booking bar. No libraries. */
(() => {
  const nav = document.querySelector("[data-nav]"), toggle = document.querySelector("[data-nav-toggle]");
  if (toggle) toggle.addEventListener("click", () => toggle.setAttribute("aria-expanded", nav.classList.toggle("is-open")));
  const solid = () => nav && nav.classList.toggle("is-solid", scrollY > 60);
  solid();
  addEventListener("scroll", solid, { passive: true });
  addEventListener("load", solid);
  addEventListener("hashchange", () => requestAnimationFrame(solid));
  document.querySelectorAll("[data-year]").forEach(el => { el.textContent = new Date().getFullYear(); });

  /* ?asof=2027-01-15 previews the page as it will look on that date (finished camps ticked off). */
  const asof = (new URLSearchParams(location.search).get("asof") || "").match(/^\d{4}-\d{2}-\d{2}$/);
  const t0 = asof ? new Date(asof[0] + "T12:00:00") : new Date(), iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const today = iso(t0);
  const daysTo = s => Math.round((new Date(s + "T00:00:00") - new Date(today + "T00:00:00")) / 864e5);
  const away = n => n <= 0 ? "On now" : n === 1 ? "Starts tomorrow" : n < 15 ? `Starts in ${n} days` : n < 60 ? `Starts in ${Math.round(n / 7)} weeks` : `Starts in ${Math.round(n / 30.4)} months`;

  /* Late-booking line swaps on the day (the generator writes it for the day it ran). */
  const dl = document.querySelector("[data-late]");
  if (dl && today > dl.dataset.late) dl.textContent = dl.dataset.lateText;

  /* A finished camp's own page (is-done is set at the top of <body>): Completed, no booking, and the next camp that hasn't started. */
  const over = document.body.classList.contains("is-done");
  if (over) {
    const data = document.querySelector("[data-later-camps]");
    const nx = data && JSON.parse(data.textContent).find(c => c.start > today);
    document.querySelectorAll("[data-next-btn]").forEach(a => {
      a.href = nx ? nx.href : "../";
      a.querySelector("[data-next-text]").textContent = nx ? `Next camp: ${nx.dd} ${nx.mon}` : "See all camps";
    });
    const card = document.querySelector(".cx-next");
    if (card && !nx) card.closest(".cx-nextwrap").hidden = true;
    else if (card) {
      card.href = nx.href;
      const im = card.querySelector("img"), cr = card.querySelector(".cx-next-credit"), dt = card.querySelector(".cx-next-date");
      if (im && nx.img) { im.src = nx.img; cr.textContent = nx.credit; }
      dt.querySelector("b").textContent = nx.dd; dt.lastChild.textContent = " " + nx.mon;
      card.querySelector(".cx-next-name").textContent = nx.name;
      card.querySelector(".cx-next-meta").firstChild.textContent = nx.meta + " ";
    }
  }

  /* "Starts in 7 days" pills: camp page hero + hub feature. */
  document.querySelectorAll("[data-countdown]").forEach(el => {
    const host = el.closest("[data-start]") || document.body;
    const s = host.dataset.start;
    const tx = el.querySelector("[data-countdown-text]");
    if (over && tx) tx.textContent = "Completed";
    else if (s && tx) tx.textContent = (el.closest(".cx-feature") ? "Next up · " : "Booking open · ") + away(daysTo(s));
  });

  /* Finished camps: ticked off in the timelines, "Next up" moves on, the feature hides once its camp has run. */
  const stopsAll = [...document.querySelectorAll("[data-stop][data-end]")];
  stopsAll.forEach(li => {
    if (li.dataset.end >= today) return;
    li.classList.add("is-done");
    const pin = li.querySelector(".cx-stop-pin"); if (pin) pin.textContent = "✓";
    const k = li.querySelector(".cx-stop-k");
    if (k) { k.querySelectorAll(".cx-pill").forEach(p => p.remove()); k.insertAdjacentHTML("beforeend", '<span class="cx-pill is-done">Completed</span>'); }
    const go = li.querySelector(".cx-stop-go"); if (go) go.textContent = "Completed";
  });
  document.querySelectorAll(".cx-winter [data-stop]").forEach(li => li.querySelector(".cx-pill.is-next")?.remove());
  const nextLi = document.querySelector(".cx-winter [data-stop]:not(.is-done)") || document.querySelector(".cx-road [data-stop]:not(.is-done)");
  if (nextLi) nextLi.querySelector(".cx-stop-k")?.insertAdjacentHTML("beforeend", '<span class="cx-pill is-next">Next up</span>');
  const feat = document.querySelector(".cx-feature");
  if (feat && feat.dataset.end < today) feat.hidden = true;
  const hudNext = document.querySelector("[data-hud-next]");
  if (hudNext && nextLi && hudNext.dataset.start < nextLi.dataset.start) { hudNext.dataset.start = nextLi.dataset.start; hudNext.innerHTML = "<b>" + nextLi.dataset.when + "</b>"; }

  const hn = document.querySelector("[data-hud-next]");
  if (hn && hn.dataset.start) { const n = daysTo(hn.dataset.start); if (n > 0 && n < 60) hn.insertAdjacentHTML("beforeend", ` <span>${n < 15 ? n + " days" : Math.round(n / 7) + " wks"}</span>`); }

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Road to Volos: stops light up and the blue line fills as you scroll (all lit with reduced motion). */
  document.querySelectorAll("[data-road]").forEach(road => {
    const stops = [...road.querySelectorAll("[data-stop]")], fill = road.querySelector("[data-road-fill]");
    if (reduce || !("IntersectionObserver" in window)) stops.forEach(s => s.classList.add("is-lit"));
    else {
      fill.style.setProperty("--fill", "0%");
      let raf = 0;
      const update = () => {
        raf = 0;
        const r = road.getBoundingClientRect(), mark = innerHeight * 0.6;
        const p = Math.max(0, Math.min(1, (mark - r.top) / r.height));
        fill.style.setProperty("--fill", (p * 100).toFixed(1) + "%");
        stops.forEach(s => { const b = s.getBoundingClientRect(); s.classList.toggle("is-lit", b.top + b.height / 2 < mark); });
      };
      addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(update); }, { passive: true });
      addEventListener("resize", update);
      update();
    }
  });

  /* Volos doors: slide in and start glowing when they scroll into view. */
  const vl = document.querySelector("[data-vlinks]");
  if (vl) {
    if (!("IntersectionObserver" in window)) vl.classList.add("is-in");
    else { const io = new IntersectionObserver(([en]) => { if (en.isIntersecting) { vl.classList.add("is-in"); io.disconnect(); } }, { threshold: .3 }); io.observe(vl); }
  }

  /* Browser toolbars that cover the page bottom (Chrome on iPhone): how much of the layout viewport is hidden. */
  if (window.visualViewport) {
    const vv = visualViewport, gap = () => document.documentElement.style.setProperty("--vv-gap", (vv.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))) + "px");
    vv.addEventListener("resize", gap); vv.addEventListener("scroll", gap); gap();
  }

  /* Phone booking bar: shows once the hero's Book button has scrolled away, hides again at the booking card. */
  const bar = document.querySelector("[data-bookbar]"), heroCtas = document.querySelector(".cx-hero .cx-ctas"), card = document.querySelector(".cx-bookcard");
  if (bar && heroCtas && "IntersectionObserver" in window) {
    let heroGone = false, cardIn = false;
    const set = () => { const on = heroGone && !cardIn; bar.classList.toggle("is-on", on); bar.setAttribute("aria-hidden", String(!on)); bar.querySelector("a").tabIndex = on ? 0 : -1; };
    new IntersectionObserver(([en]) => { heroGone = !en.isIntersecting && en.boundingClientRect.top < 0; set(); }).observe(heroCtas);
    if (card) new IntersectionObserver(([en]) => { cardIn = en.isIntersecting; set(); }).observe(card);
  }
})();
