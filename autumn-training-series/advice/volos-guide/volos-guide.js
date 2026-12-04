/* Guide to Volos: page-only behaviour. Runs after advice.js + article.js (they own nav, contents, reveals, notes, figure cards).
   Everything here is presentation: Kai's words are never changed. Reduced motion → end states, no movement. No dependencies,
   except Leaflet (cdnjs), loaded only when the map comes near. */
(() => {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const store = {
    get(k, d) { try { const v = localStorage.getItem("vg." + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("vg." + k, JSON.stringify(v)); } catch (e) { /* private mode: fine */ } },
  };

  /* In view → .is-in; fully out → removed, so it replays (James, 13 Nov: animations replay). */
  const inView = (els, opts = {}) => {
    els = els.filter(Boolean);
    if (!els.length) return;
    if (reduce || !("IntersectionObserver" in window)) { els.forEach(el => { el.classList.add("is-in"); opts.on && opts.on(el); }); return; }
    const enter = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting && e.intersectionRatio >= (opts.threshold || 0) - .01 && !e.target.classList.contains("is-in")) { e.target.classList.add("is-in"); opts.on && opts.on(e.target); }
    }), { rootMargin: opts.margin || "0px 0px -15% 0px", threshold: opts.threshold || 0 });
    const leave = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting && e.target.classList.contains("is-in")) { e.target.classList.remove("is-in"); opts.off && opts.off(e.target); }
    }), { rootMargin: "60px 0px 60px 0px" });
    els.forEach(el => { enter.observe(el); if (!opts.once) leave.observe(el); });
  };

  /* Count a number up (0 → target) */
  const countUp = (el, to, ms = 900) => {
    if (reduce) { el.textContent = to; return; }
    const t0 = performance.now();
    const step = t => { const k = Math.min(1, (t - t0) / ms); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };

  /* ---------- Hero drone loop (desktop, motion OK, not on data saver) ---------- */
  const drone = $("[data-drone]");
  const conn = navigator.connection || {};
  if (drone && !reduce && !conn.saveData && matchMedia("(min-width: 900px)").matches) {
    const id = drone.dataset.drone, start = +drone.dataset.start || 0, end = +drone.dataset.end || 0;
    const boot = () => {
      const host = document.createElement("div");
      drone.appendChild(host);
      const make = () => {
        const p = new YT.Player(host, {
          host: "https://www.youtube-nocookie.com", videoId: id,
          playerVars: { autoplay: 1, mute: 1, controls: 0, start, end, playsinline: 1, rel: 0, disablekb: 1, iv_load_policy: 3, modestbranding: 1, fs: 0, cc_load_policy: 0 },
          events: {
            onReady: e => { const f = e.target.getIframe && e.target.getIframe(); if (f) { f.tabIndex = -1; f.setAttribute("aria-hidden", "true"); f.title = "Background video"; } e.target.mute(); try { e.target.unloadModule("captions"); e.target.unloadModule("cc"); } catch (err) { /* no captions module */ } e.target.playVideo(); },
            onStateChange: e => {
              if (e.data === 1) { const cc = () => { try { e.target.unloadModule("captions"); e.target.setOption && e.target.setOption("captions", "track", {}); } catch (err) { /* fine */ } }; cc(); setTimeout(cc, 1200); setTimeout(cc, 3500); drone.classList.add("is-on"); drone.closest(".vg-hero").classList.add("has-drone"); }
              if (e.data === 0) { e.target.seekTo(start, true); e.target.playVideo(); }
            },
          },
        });
        /* pause when the hero is off screen */
        new IntersectionObserver(([e]) => { try { e.isIntersecting ? p.playVideo() : p.pauseVideo(); } catch (err) { /* not ready */ } }).observe(drone);
      };
      if (window.YT && YT.Player) make();
      else {
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => { prev && prev(); make(); };
        const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; s.async = true; document.head.appendChild(s);
      }
    };
    const later = () => setTimeout(boot, 900);
    document.readyState === "complete" ? later() : addEventListener("load", later, { once: true });
  }

  /* ---------- Videos: poster + play; the player loads on tap, muted (no sound unless the reader turns it on) ---------- */
  $$(".vg-video[data-yt]").forEach(fig => {
    const btn = $(".vg-video__play", fig);
    btn.addEventListener("click", () => {
      const q = new URLSearchParams({ autoplay: 1, mute: 1, playsinline: 1, rel: 0, modestbranding: 1 });
      if (fig.dataset.start) q.set("start", fig.dataset.start);
      const f = document.createElement("iframe");
      f.src = `https://www.youtube-nocookie.com/embed/${fig.dataset.yt}?${q}`;
      f.title = btn.getAttribute("aria-label").replace(/^Play video: /, "");
      f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      f.allowFullscreen = true;
      btn.replaceWith(f);
      f.focus();
    });
  });

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = t => t * t * t * (t * (t * 6 - 15) + 10);   // smootherstep: dwells at 0 and 1
  const seg = (p, a, b) => clamp((p - a) / (b - a), 0, 1);
  const pad2 = n => String(n).padStart(2, "0");
  /* scroll work batched into one rAF per frame */
  const onScroll = [];
  let sRaf = 0;
  const tick = () => { sRaf = 0; onScroll.forEach(f => f()); };
  addEventListener("scroll", () => { if (!sRaf) sRaf = requestAnimationFrame(tick); }, { passive: true });
  addEventListener("resize", () => { if (!sRaf) sRaf = requestAnimationFrame(tick); });
  /* a section pinned to the top fills the screen: tell article.js so the phone contents pill steps aside */
  const pinnedNow = el => { if (!el || !el.classList.contains("is-pin")) return false; const r = el.getBoundingClientRect(); return r.top <= 1 && r.bottom >= innerHeight - 1; };

  /* ---------- Hero boarding pass (James, 4 Dec): as you start scrolling the stub flips letter by letter to NOW BOARDING and a
     BOARDED stamp lands. The hero holds for under half a screen, then the guide follows straight on. ---------- */
  const hwrap = $("[data-herowrap]");
  if (hwrap) {
    const pass = $("[data-pass]", hwrap), flapEl = $("[data-pass-flap]", hwrap);
    hwrap.dataset.hero = "stamp";
    const WORD = "NOW BOARDING", AZ = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    flapEl.innerHTML = [...WORD].map(c => `<span class="ch${c === " " ? " sp" : ""}">${c === " " ? "&nbsp;" : ""}</span>`).join("");
    const tiles = $$(".ch", flapEl);
    let flapped = false;
    const flapTo = on => {
      flapped = on;
      tiles.forEach((c, i) => {
        if (WORD[i] === " ") return;
        const real = on ? WORD[i] : "";
        clearInterval(c._iv);
        if (reduce) { c.textContent = real; return; }
        let n = 0; const turns = 2 + (i % 3);
        setTimeout(() => {
          c._iv = setInterval(() => {
            c.textContent = n >= turns ? real : AZ[(i * 7 + n * 5) % 26];
            if (n++ >= turns) clearInterval(c._iv);
          }, 45);
        }, i * 25);
      });
    };
    let hOn = false;
    const hLayout = () => { hOn = !reduce && innerHeight >= 480; hwrap.classList.toggle("is-pin", hOn); };
    const hUpd = () => {
      if (!hOn) return;
      const r = hwrap.getBoundingClientRect(), P = clamp(-r.top / Math.max(1, hwrap.offsetHeight - innerHeight), 0, 1);
      pass.classList.toggle("is-go", P > .06);
      pass.classList.toggle("is-done", P > .45);
      if ((P > .06) !== flapped) flapTo(P > .06);
    };
    addEventListener("resize", () => { hLayout(); hUpd(); });
    hLayout(); hUpd(); onScroll.push(hUpd);
  }

  /* ---------- Hero countdown (boarding pass) ---------- */
  $$("[data-countdown]").forEach(el => {
    const d = Math.ceil((new Date(el.dataset.countdown + "T09:00:00+03:00") - Date.now()) / 864e5);
    el.textContent = d > 1 ? `in ${d} days` : d === 1 ? "tomorrow" : "racing now";
  });

  /* ---------- Event week + counters ---------- */
  inView([$("[data-week]")], { on: el => $$("[data-count-to]", el).forEach(n => countUp(n, +n.dataset.countTo, 1400)) });

  /* ---------- Eligibility: each card ticks itself as it crosses the middle of the screen (James, 3 Dec) ---------- */
  const elig = $("[data-elig]");
  if (elig) {
    const lis = $$(".vg-elig__list li", elig), n = $("[data-elig-n]", elig);
    const upd = () => {
      const line = innerHeight * .62;
      let k = 0;
      lis.forEach(li => { const r = li.getBoundingClientRect(); const on = reduce || r.top + r.height * .5 < line; li.classList.toggle("is-on", on); if (on) k++; });
      n.textContent = k;
      elig.classList.toggle("is-done", k === lis.length);
    };
    onScroll.push(upd); upd();
  }

  /* ---------- Entry road: a pinned sideways stage (F1-style) — scroll down, the dates travel across ----------
     Layers: month names (slow), the wake + a boat (camera follows it), the date cards. Each date dwells in the centre.
     Short screens / reduced motion: the plain sideways swipe strip. Sideways finger swipes step the dates (sideways-swipe rule). */
  const road = $("[data-road]");
  if (road) {
    const sc = $(".vg-road__scroller", road), ol = $(".vg-road__stops", road), stops = $$("li", ol), N = stops.length;
    const fill = $("[data-road-fill]", road), wake = $(".vg-road__wake", road), sky = $(".vg-road__sky", road), nEl = $("[data-road-n]", road);
    let on = false, L = {}, cur = -1;
    /* the rail: every date as a dot at the foot of the stage (tap to jump) */
    const rail = document.createElement("div"); rail.className = "vg-road__rail"; rail.setAttribute("aria-hidden", "true");
    rail.innerHTML = stops.map(s => `<span><em>${$(".vg-road__date", s).textContent}</em></span>`).join("");
    $(".vg-road__pin", road).appendChild(rail);
    const dotsR = [...rail.children];
    dotsR.forEach((d, i) => d.addEventListener("click", () => goTo(i)));
    const layout = () => {
      /* stable height (scroll audit 3 Dec): innerHeight changes with the phone address bar and re-sized the road, jumping the page */
      const vw = document.documentElement.clientWidth, vh = window.btsStableVh ? window.btsStableVh() : innerHeight;
      on = !reduce && vh >= 540;
      road.classList.toggle("is-pin", on);
      if (on) {
        const cw = Math.round(Math.min(vw * .74, 340)), gap = vw < 700 ? 20 : 34;
        road.style.setProperty("--fw", vw + "px");
        road.style.setProperty("--ml", -Math.round(road.parentElement.getBoundingClientRect().left) + "px");
        road.style.setProperty("--cw", cw + "px"); road.style.setProperty("--gap", gap + "px");
        road.style.height = Math.round(vh + (N - 1) * vh * .5) + "px";
        L = { vw, vh, cw, gap, step: cw + gap };
      } else { road.style.height = ""; }
      wake.style.left = (ol.offsetLeft + stops[0].offsetLeft + 9) + "px";
      wake.style.width = (stops[N - 1].offsetLeft - stops[0].offsetLeft) + "px";
    };
    const show = f => {
      const k = Math.round(f);
      fill.parentElement.style.setProperty("--p", (f / (N - 1)).toFixed(4)); rail.style.setProperty("--p", (f / (N - 1)).toFixed(4));
      road.style.setProperty("--bx", (f * (on ? L.step : (stops[1].offsetLeft - stops[0].offsetLeft))).toFixed(1) + "px");
      if (k !== cur) {
        cur = k;
        stops.forEach((s, i) => { s.classList.toggle("is-on", i === k); s.classList.toggle("is-past", i <= k); });
        dotsR.forEach((d, i) => { d.classList.toggle("on", i === k); d.classList.toggle("past", i < k); });
        if (nEl) nEl.textContent = `${pad2(k + 1)} / ${pad2(N)}`;
      }
    };
    const upd = () => {
      if (on) {
        const r = road.getBoundingClientRect(), p = clamp(-r.top / (road.offsetHeight - L.vh), 0, 1);
        const raw = p * (N - 1), i = Math.min(N - 2, Math.floor(raw)), f = i + smooth(clamp(raw - i, 0, 1));
        road.style.setProperty("--tx", ((L.vw - L.cw) / 2 - f * L.step).toFixed(1) + "px");
        road.style.setProperty("--sx", (-p * Math.max(0, sky.scrollWidth - L.vw)).toFixed(1) + "px");
        show(f);
      } else {
        const max = sc.scrollWidth - sc.clientWidth;
        const f = max > 0 ? clamp(sc.scrollLeft / max, 0, 1) * (N - 1) : N - 1;
        show(road.classList.contains("is-in") || reduce ? f : 0);
      }
    };
    /* jump the page to date k (pinned) or scroll the strip (unpinned) */
    function goTo(k) {
      k = clamp(k, 0, N - 1);
      if (on) {
        const top = road.getBoundingClientRect().top + scrollY;
        scrollTo({ top: Math.round(top + k / (N - 1) * (road.offsetHeight - L.vh)) + 2, behavior: reduce ? "auto" : "smooth" });
      } else sc.scrollTo({ left: stops[k].offsetLeft - 18, behavior: reduce ? "auto" : "smooth" });
    }
    $$("[data-road-step]", road).forEach(b => b.addEventListener("click", () => goTo(cur + +b.dataset.roadStep)));
    sc.addEventListener("keydown", e => { if (on && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { e.preventDefault(); goTo(cur + (e.key === "ArrowRight" ? 1 : -1)); } });
    let x0 = null, y0 = 0;
    const pin = $(".vg-road__pin", road);
    pin.addEventListener("touchstart", e => { if (!on) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    pin.addEventListener("touchend", e => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) goTo(cur + (dx < 0 ? 1 : -1));
    }, { passive: true });
    sc.addEventListener("scroll", () => { if (!on) upd(); const h = $(".vg-road__hint", road); if (h && sc.scrollLeft > 20) h.style.opacity = 0; }, { passive: true });
    addEventListener("resize", () => { layout(); upd(); });
    layout(); upd();
    onScroll.push(upd);
    inView([road], { on: upd, off: upd });
    /* reminder: 22 Apr 09:00 UK, the day before applications close */
    const r = { title: "ILCA 6 Youth Worlds: applications close tomorrow (23 Apr, 23:59 US Central)", details: "Apply for the 2027 ILCA 6 Youth Worlds in Volos.", url: "https://events.ilcasailing.org/site/event-site/174/apply", d: "20270422" };
    const g = $('[data-remind="gcal"]', road);
    if (g) g.href = "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: r.title, dates: `${r.d}T090000/${r.d}T091500`, ctz: "Europe/London", details: `${r.details}\n\n${r.url}` });
    const ics = $('[data-remind="ics"]', road);
    if (ics) ics.addEventListener("click", () => {
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
      const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Beyond the Shift//Volos guide//EN", "BEGIN:VEVENT", "UID:volos-apply-2027@beyondtheshift.co.uk",
        `DTSTAMP:${stamp}`, `DTSTART:${r.d}T090000`, `DTEND:${r.d}T091500`, `SUMMARY:${r.title}`, `DESCRIPTION:${r.details} ${r.url}`, `URL:${r.url}`,
        "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${r.title}`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
      a.download = "volos-applications-close.ics";
      document.body.appendChild(a); a.click(); a.remove();
    });
  }

  /* ---------- Who raced in 2026 (4 Dec, Kai): one dot per sailor by nation, from the official Aarhus final results.
     [IOC code, ISO code for the flag, name, men, women]. Top 10 show; the rest open with "Show all". ---------- */
  const nat = $("[data-nations]");
  if (nat) {
    const N = [["GER","de","Germany",37,11],["USA","us","United States",28,14],["ITA","it","Italy",26,6],["SWE","se","Sweden",18,5],["GBR","gb","Great Britain",16,6],
      ["ESP","es","Spain",10,6],["DEN","dk","Denmark",10,4],["IRL","ie","Ireland",10,3],["NED","nl","Netherlands",10,3],["GRE","gr","Greece",8,6],
      ["POL","pl","Poland",9,6],["SUI","ch","Switzerland",9,4],["CAN","ca","Canada",7,5],["NOR","no","Norway",7,5],["BEL","be","Belgium",10,1],
      ["CZE","cz","Czechia",6,4],["CRO","hr","Croatia",6,3],["AUS","au","Australia",5,3],["NZL","nz","New Zealand",8,1],["FRA","fr","France",6,1],
      ["EST","ee","Estonia",5,2],["TUR","tr","Türkiye",4,3],["BAH","bs","Bahamas",4,2],["ISR","il","Israel",4,2],["FIN","fi","Finland",3,2],
      ["POR","pt","Portugal",3,2],["SGP","sg","Singapore",3,2],["BRA","br","Brazil",3,1],["HKG","hk","Hong Kong",2,2],["JPN","jp","Japan",2,2],
      ["LAT","lv","Latvia",4,0],["LTU","lt","Lithuania",4,0],["AHO","cw","Netherlands Antilles",3,0],["CHI","cl","Chile",2,1],["HUN","hu","Hungary",3,0],
      ["MLT","mt","Malta",2,1],["PER","pe","Peru",2,1],["PUR","pr","Puerto Rico",2,0],["SLO","si","Slovenia",2,0],["AUT","at","Austria",0,1],
      ["CAY","ky","Cayman Islands",0,1],["MEX","mx","Mexico",1,0],["UKR","ua","Ukraine",1,0],["URU","uy","Uruguay",1,0],["VIN","vc","St Vincent & the Grenadines",1,0]];
    N.sort((a, b) => (b[3] + b[4]) - (a[3] + a[4]) || b[3] - a[3]);
    const TOP = 10;
    $("[data-nat-rows]", nat).innerHTML = N.map(([c, iso, name, m, w], i) => {
      let d = ""; for (let k = 0; k < m + w; k++) d += `<i class="${k < m ? "m" : "w"}" style="--d:${k * 18}"></i>`;
      return `<li class="${c === "GBR" ? "is-us " : ""}${i >= TOP ? "is-more" : ""}" aria-label="${name}: ${m} men, ${w} women">` +
        `<span class="vg-nat__who" aria-hidden="true"><img src="https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/4x3/${iso}.svg" width="20" height="15" alt="" loading="lazy" decoding="async"><b>${c}</b></span>` +
        `<span class="vg-nat__dots" aria-hidden="true">${d}</span><span class="vg-nat__n" aria-hidden="true"><b class="m">${m}</b> <b class="w">${w}</b></span></li>`;
    }).join("");
    const more = $("[data-nat-more]", nat);
    more.addEventListener("click", () => {
      const open = nat.classList.toggle("is-all");
      more.setAttribute("aria-expanded", open);
      more.textContent = open ? "Show the top 10" : "Show all 45 nations";
      if (!open) nat.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    });
    inView([nat], { margin: "0px 0px -20% 0px", threshold: .25, once: true, on: el => $$("[data-count-to]", el).forEach(n => countUp(n, +n.dataset.countTo, 1100)) });
  }

  /* ---------- Waiting-list simulator (Kai's rule; GBR = his 2026 figures, the rest are examples) ----------
     3 Dec: game framing — a big offer counter, an envelope that flies to the country that gets it, "Try me", and Play. */
  const sim = $("[data-sim]");
  if (sim) {
    const START = [
      { c: "GBR", have: 7, target: 21, gbr: true },
      { c: "Example A", have: 30, target: 40 },
      { c: "Example B", have: 12, target: 20 },
      { c: "Example C", have: 5, target: 10 },
    ];
    let rows, offers, busy = false, timer = 0;
    const list = $("[data-sim-rows]", sim), log = $("[data-sim-log]", sim), go = $("[data-sim-go]", sim), play = $("[data-sim-play]", sim);
    const nEl = $("[data-sim-n]", sim), toEl = $("[data-sim-to]", sim), ticket = $(".vg-sim__ticket", sim);
    const pct = r => r.have / r.target;
    const nextUp = () => rows.filter(r => r.have < r.target).sort((a, b) => pct(a) - pct(b))[0];
    const draw = () => {
      const nx = nextUp();
      list.innerHTML = rows.map((r, i) => `<li data-i="${i}" class="${r.gbr ? "is-gbr" : ""}${r === nx ? " is-next" : ""}"><b>${r.c}</b><span class="vg-sim__bar"><i style="--f:${Math.min(1, pct(r)).toFixed(3)}"></i></span><span class="vg-sim__pct">${r.have}/${r.target}</span></li>`).join("");
      go.disabled = !nx; play.disabled = !nx;
    };
    const playLab = $("[data-sim-play-lab]", sim);
    const stop = () => { clearInterval(timer); timer = 0; sim.classList.remove("is-ff"); playLab.textContent = offers && nextUp() ? "Keep fast-forwarding" : "Fast-forward"; };
    const reset = () => { rows = START.map(r => ({ ...r })); offers = 0; nEl.textContent = "00"; toEl.textContent = "Tap to send"; draw(); stop(); sim.classList.remove("is-played"); log.textContent = "GBR: 7 of 21 places so far. Next offer goes to the country furthest below its target."; };
    const land = r => {
      const was = Math.round(pct(r) * 100);
      r.have++; offers++;
      draw();
      const li = list.children[rows.indexOf(r)];
      li.classList.add("is-hit");
      nEl.textContent = pad2(offers); toEl.textContent = "→ " + r.c;
      ticket.classList.remove("is-bump"); void ticket.offsetWidth; ticket.classList.add("is-bump");
      const g = rows[0];
      log.textContent = nextUp() ? `Offer ${offers} → ${r.c} (was ${was}% of its target). GBR now ${g.have} of ${g.target}.` : `Every country has reached its target after ${offers} offers.`;
      if (!nextUp()) stop();
    };
    const send = () => {
      const r = nextUp(); if (!r || busy) return;
      sim.classList.add("is-tried");
      const li = list.children[rows.indexOf(r)];
      if (reduce || !li || !Element.prototype.animate) { land(r); return; }
      busy = true;
      const box = sim.getBoundingClientRect(), a = go.getBoundingClientRect(), b = li.getBoundingClientRect();
      const env = document.createElement("span"); env.className = "vg-sim__fly"; env.textContent = "✉"; env.setAttribute("aria-hidden", "true");
      sim.appendChild(env);
      const x0 = a.left - box.left + 18, y0 = a.top - box.top + a.height / 2 - 14, x1 = b.left - box.left + b.width * .55, y1 = b.top - box.top + b.height / 2 - 14;
      env.animate([{ transform: `translate(${x0}px,${y0}px) scale(.8)`, opacity: 0 }, { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 40}px) scale(1.25) rotate(-12deg)`, opacity: 1, offset: .45 }, { transform: `translate(${x1}px,${y1}px) scale(.7)`, opacity: .2 }],
        { duration: timer ? 380 : 620, easing: "cubic-bezier(.45,0,.2,1)" }).onfinish = () => { env.remove(); busy = false; land(r); };
    };
    go.addEventListener("click", () => { send(); sim.classList.add("is-nudge"); });
    play.addEventListener("click", () => {
      if (timer) { stop(); return; }
      sim.classList.add("is-tried", "is-ff", "is-played"); sim.classList.remove("is-nudge");
      playLab.textContent = "Pause";
      send(); timer = setInterval(send, reduce ? 300 : 430);
    });
    $("[data-sim-reset]", sim).addEventListener("click", reset);
    reset();
  }

  /* ---------- Bottom-line tick, rest strip, pitfall stamps ---------- */
  inView([$(".vg-bottom")]);
  inView([$("[data-rest]")]);
  inView([...document.querySelectorAll(".vp-end")]);
  inView($$(".vg-fails li"), {
    on: li => { if (!reduce) li._t = setTimeout(() => li.classList.add("is-fixed"), 1500); },
    off: li => { clearTimeout(li._t); li.classList.remove("is-fixed"); },
  });

  /* ---------- Airport race: one clock, four vehicles, SKG by car wins (James, 3 Dec) ---------- */
  const race = $("[data-race]");
  if (race) {
    const lanes = $$(".vg-race__lanes li", race), clock = $("[data-race-clock]", race);
    const mins = lanes.map(l => +l.style.getPropertyValue("--m"));
    const places = mins.map(m => 1 + mins.filter(x => x < m).length);   // 165 → 1st, 225/225 → =2nd, 360 → 4th
    const ord = n => n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : n + "th";
    let raf2 = 0;
    const fmt = m => `${Math.floor(m / 60)}h${pad2(Math.floor(m % 60))}`;
    const at = t => {
      clock.textContent = fmt(t);
      lanes.forEach((l, i) => {
        l.style.setProperty("--k", Math.min(1, t / mins[i]).toFixed(4));
        const done = t >= mins[i];
        if (done && !l.classList.contains("is-done")) { l.classList.add("is-done"); l.dataset.place = (mins.filter(x => x === mins[i]).length > 1 ? "=" : "") + ord(places[i]); }
        if (!done) { l.classList.remove("is-done"); delete l.dataset.place; }
      });
      race.classList.toggle("is-over", t >= 360);
    };
    let auto = false;
    const run = () => {
      cancelAnimationFrame(raf2);
      if (reduce) { at(360); return; }
      auto = true;
      const t0 = performance.now(), D = 5200;
      const f = now => { const k = Math.min(1, (now - t0) / D); at(k * 360); if (k < 1) raf2 = requestAnimationFrame(f); else auto = false; };
      raf2 = requestAnimationFrame(f);
    };
    /* 4 Dec (Kai): the scroll-driven race was over before you could see it. Now it waits until the whole board is on screen,
       pauses a beat, then runs on a clock; leaving resets it so it races again next time. */
    let wait = 0;
    at(reduce ? 360 : 0);
    inView([race], { threshold: .8, margin: "0px 0px -8% 0px",
      on: () => { clearTimeout(wait); wait = setTimeout(run, 650); },
      off: () => { clearTimeout(wait); cancelAnimationFrame(raf2); auto = false; at(0); } });
    $("[data-race-go]", race).addEventListener("click", run);
  }

  /* ---------- Departures board (4 Dec): split-flap tiles; rows open Google Flights.
     Every 15 s (only while on screen) the top flight departs, the rest roll up and every tile flaps, the clock moves on;
     then the Info column runs through real-board words (Boarding, Gate open, Last call, On time — never Delayed or
     Cancelled) before flipping back to the green SEARCH button. Hover / focus / touch flaps a row. ---------- */
  const board = $("[data-board]");
  if (board) {
    const AZ = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", W = 9;
    const list = $(".vg-board__rows", board), clockEl = $("[data-board-time]", board);
    const tiles = (el, word) => { el.dataset.word = word; el.setAttribute("aria-hidden", "true");
      el.innerHTML = [...word].map(ch => `<span class="ch${ch === " " ? " sp" : ""}">${ch === " " ? "&nbsp;" : ch}</span>`).join(""); };
    $$("[data-flap], .vg-board__gate, [data-t]", board).forEach(el => tiles(el, el.textContent));
    const pad = w => (w + " ".repeat(W)).slice(0, W);
    $$("[data-st]", board).forEach(el => tiles(el, pad("SEARCH ↗")));
    const flap = (el, word = el.dataset.word, delay = 0) => {
      el.dataset.word = word;
      const cs = $$(".ch", el);
      cs.forEach((c, i) => {
        const real = word[i] || " ";
        c.classList.toggle("sp", real === " ");
        clearInterval(c._iv); clearTimeout(c._to);
        if (reduce) { c.innerHTML = real === " " ? "&nbsp;" : real; return; }
        let n = 0; const turns = 1 + (i % 2);
        c._to = setTimeout(() => {
          c._iv = setInterval(() => {
            const up = real.toUpperCase(), done = n >= turns;
            c.innerHTML = done ? (real === " " ? "&nbsp;" : real) : /[A-Z]/.test(up) ? AZ[(AZ.indexOf(up) + turns - n + 26) % 26] : /\d/.test(real) ? String((+real + turns - n) % 10) : AZ[(i * 3 + n * 7) % 26];
            c.classList.remove("flip"); void c.offsetWidth; c.classList.add("flip");
            if (n++ >= turns) clearInterval(c._iv);
          }, 38);
        }, delay + i * 10);
      });
    };
    const rowsNow = () => $$("li", list);
    const flapRow = (li, d = 0) => $$("[data-flap], .vg-board__gate, [data-t]", li).forEach(el => flap(el, el.dataset.word, d));
    const STATUS = ["BOARDING", "GATE OPEN", "LAST CALL", "ON TIME", "ON TIME", "ON TIME", "ON TIME", "ON TIME"];
    const CLS = { "BOARDING": "is-board", "GATE OPEN": "is-gate", "LAST CALL": "is-last", "ON TIME": "is-time" };
    let stT = 0;
    const statuses = () => {
      clearTimeout(stT);
      rowsNow().forEach((li, i) => {
        const st = $("[data-st]", li), w = STATUS[i] || "ON TIME";
        setTimeout(() => { st.className = "vg-board__st " + CLS[w]; flap(st, pad(w)); }, 200 + i * 60);
      });
      stT = setTimeout(() => rowsNow().forEach((li, i) => {
        const st = $("[data-st]", li);
        setTimeout(() => { st.className = "vg-board__st is-go"; flap(st, pad("SEARCH ↗")); }, i * 60);
      }), 2800);
    };
    const all = () => { rowsNow().forEach((li, i) => flapRow(li, i * 30)); statuses(); };
    let stIv = 0;
    rowsNow().forEach(li => {
      li.addEventListener("mouseenter", () => flapRow(li));
      li.addEventListener("touchstart", () => flapRow(li), { passive: true });
      li.addEventListener("focusin", () => flapRow(li));
    });
    const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5), fmt = m => `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
    let iv = 0, seen = false;
    const refresh = () => {
      if (document.hidden || !seen) return;
      const first = list.firstElementChild, lastT = toMin(list.lastElementChild.querySelector("[data-t]").dataset.word);
      const roll = () => {
        /* the others slide up (FLIP); only the departed row's new time and the Info column flap */
        const rest = rowsNow().filter(li => li !== first), before = rest.map(li => li.getBoundingClientRect().top);
        list.appendChild(first);
        if (!reduce) rest.forEach((li, i) => { const dy = before[i] - li.getBoundingClientRect().top; li.style.transition = "none"; li.style.transform = `translateY(${dy}px)`; li.getBoundingClientRect(); li.style.transition = "transform .45s var(--ease)"; li.style.transform = ""; });
        const t = $("[data-t]", first); flap(t, fmt(lastT + 9 + Math.round(Math.random() * 8)));
        clockEl.textContent = fmt(toMin($("[data-t]", list.firstElementChild).dataset.word) - 7);
        statuses();
      };
      if (reduce) { roll(); return; }
      first.classList.add("is-gone");
      setTimeout(() => { first.classList.remove("is-gone"); roll(); }, 300);
    };
    if (!reduce) inView([board], { threshold: .4, on: () => { seen = true; all(); clearInterval(iv); clearInterval(stIv); iv = setInterval(refresh, 15000); stIv = setInterval(() => { if (!document.hidden) statuses(); }, 6500); }, off: () => { seen = false; clearInterval(iv); clearInterval(stIv); clearTimeout(stT); } });
    $$("[data-st]", board).forEach(s => s.classList.add("is-go"));
  }

  inView([$("[data-drive]")], { threshold: .4 });

  /* ---------- Thermometer: 18 → 42 °C on a timer (4 Dec, Kai: tied to scroll it only hit 40 once you were past the text).
     Starts when the thermometer comes on screen, climbs on its own (fast, then creeping into the red), resets when it leaves. ---------- */
  const therm = $("[data-therm]");
  if (therm && !reduce) {
    const read = $("[data-therm-n]", therm);
    let rafT = 0, waitT = 0;
    const set = t => {
      therm.style.setProperty("--h", ((t - 15) / 30).toFixed(3));
      therm.style.setProperty("--glow", clamp((t - 32) / 9, 0, 1).toFixed(2));
      read.textContent = Math.round(t);
    };
    const climb = () => {
      const t0 = performance.now(), D = 6500;
      const f = now => { const k = Math.min(1, (now - t0) / D); set(18 + (1 - Math.pow(1 - k, 2.2)) * 24); if (k < 1) rafT = requestAnimationFrame(f); };
      rafT = requestAnimationFrame(f);
    };
    set(18);
    inView([therm], { threshold: .6, margin: "0px 0px -10% 0px",
      on: () => { clearTimeout(waitT); waitT = setTimeout(climb, 400); },
      off: () => { clearTimeout(waitT); cancelAnimationFrame(rafT); set(18); } });
  } else if (therm) $("[data-therm-n]", therm).textContent = "42";

  /* ---------- Heat scene (James, 3 Dec, round 2 on his painted layers): sky → island rises with yachts at anchor → deep sea → page.
     One number p (0–1) for how far through the pinned stretch you are; every layer reads its own slice of it. ---------- */
  const heat = $("[data-heat]");
  if (heat && !reduce) {
    heat.classList.add("is-on");
    const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    /* 4 Dec (James: the island lagged behind the scroll): no easing any more, and no CSS variables on the whole block
       (changing those every frame restyled everything inside, card included). Each frame moves just the two layers and the fades,
       in pixels, in the same frame as the scroll. Speeds still come from the CSS settings (--st, --tr, --px), read on resize. */
    const stage = $(".vg-heat__stage", heat), world = $(".vg-heat__world", heat), isle = $(".vg-heat__isle", heat);
    const fTop = $(".vg-heat__fade.is-top", heat), fBot = $(".vg-heat__fade.is-bot", heat);
    let unit = 8, st = 52, tr = 80, px = 26, isleH = 0, live = false;
    const num = (k, d) => { const v = parseFloat(getComputedStyle(heat).getPropertyValue(k)); return isNaN(v) ? d : v; };
    const size = () => {
      const col = heat.parentElement.getBoundingClientRect(), vw = document.documentElement.clientWidth;
      heat.style.setProperty("--fw", vw + "px");
      heat.style.setProperty("--ml", -Math.round(col.left) + "px");
      heat.style.setProperty("--cl", Math.round(col.left) + "px");
      heat.style.setProperty("--colw", Math.round(col.width) + "px");
      unit = (stage.offsetHeight || innerHeight) / 100;   // 1svh in px
      st = num("--st", 52); tr = num("--tr", 80); px = num("--px", 26); isleH = isle.offsetHeight;
    };
    const upd = () => {
      const r = heat.getBoundingClientRect(), vh = innerHeight;
      const on = r.top < vh && r.bottom > 0;
      if (on !== live) { live = on; heat.classList.toggle("is-live", on); }
      if (!on) return;
      const p = clamp(-r.top / Math.max(1, r.height - vh), 0, 1), enter = clamp((vh - r.top) / vh, 0, 1);
      world.style.transform = `translate3d(0, ${(-(st + p * tr) * unit).toFixed(1)}px, 0)`;
      isle.style.transform = `translate3d(0, ${(-.48 * isleH + (.12 - p) * px * unit).toFixed(1)}px, 0)`;
      fTop.style.opacity = (1 - ss(.8, 1, enter)).toFixed(3);
      fBot.style.opacity = ss(.55, 1, p).toFixed(3);
    };
    size(); upd();
    addEventListener("resize", () => { size(); upd(); });
    onScroll.push(upd);
  }


  /* ---------- Map (Kai's request): club + supermarkets, pharmacies, hospital (OpenStreetMap, 2 Dec 2026).
     3 Dec: chips instead of a slider; the view never zooms out past street level (a 20 min ring may run off the edges). ---------- */
  const mapFig = $("[data-map]");
  if (mapFig) {
    const POIS = [["p",39.352813,22.962804,"Ζολώτα Χριστίνα"],["s",39.353077,22.962625,"AB Vassilopoulos"],["p",39.353426,22.962063,"Τσιότσιος Αθανάσιος"],["h",39.352516,22.961015,"Volos General Hospital"],["p",39.353722,22.961773,"Παπαγεωργίου Αργύριος"],["p",39.354633,22.959924,"Πιτόπουλος Ευάγγελος"],["p",39.358599,22.964405,"Παπαγεωργίου-Λιάπη Ολυμπία"],["p",39.359136,22.967452,"Κλίμα Κατερίνα"],["p",39.356081,22.957042,"Μεφσούτ Χρήστος"],["s",39.359515,22.964223,"My market"],["p",39.359493,22.963581,"Μεφσούτ Νικόλαος"],["s",39.357041,22.955064,"Statha store"],["p",39.361062,22.965602,"Τσεργάς Χρυσόστομος-Αθανάσιος"],["p",39.358199,22.95527,"Σιτοκωνσταντίνου Χρήστος"],["p",39.357663,22.953976,"Μητσιού Παναγιώτα"],["p",39.360613,22.956879,"Αλεξανδρόπουλος Άγγελος"],["p",39.361925,22.959418,"Αλεξανδρόπουλος Ιωάννης"],["s",39.362227,22.957239,"My market"],["s",39.358524,22.950762,"AB Vassilopoulos"],["p",39.364418,22.962931,"Τσικρικά Παρασκευή"],["p",39.35953,22.950536,"Κόκκαλης Ιωάννης"],["p",39.36191,22.953523,"Τσιόλκα Αποστολία"],["p",39.359027,22.949963,"Μπατζιάκας Κωνσταντίνος"],["p",39.363551,22.956382,"Στάθης Αριστείδης"],["p",39.359104,22.949801,"Ρούσσου Εριφύλη"],["p",39.35973,22.949935,"Οισπιρίκος Άγγελος"],["p",39.359183,22.94902,"Διδάγγελος Νικόλαος"]];
    const KIND = { s: ["supermarket", "Supermarket"], p: ["pharmacy", "Pharmacy"], h: ["hospital", "Hospital"] };
    const club = [+mapFig.dataset.lat, +mapFig.dataset.lon];
    const canvas = $("[data-map-canvas]", mapFig), chips = $$("[data-walkchips] button", mapFig), minsEl = $("[data-walk-n]", mapFig);
    const M_PER_MIN = 80;
    let mins = 10, onChange = () => {};
    const dist = (a, b) => { const R = 6371000, r = Math.PI / 180, dl = (b[0] - a[0]) * r, dn = (b[1] - a[1]) * r;
      const h = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
    const counts = () => {
      const m = mins * M_PER_MIN, c = { supermarket: 0, pharmacy: 0, hospital: 0 };
      POIS.forEach(p => { if (dist(club, [p[1], p[2]]) <= m) c[KIND[p[0]][0]]++; });
      Object.entries(c).forEach(([k, v]) => { const el = $(`[data-c="${k}"]`, mapFig); if (el) { el.textContent = v; el.classList.remove("is-bump"); void el.offsetWidth; el.classList.add("is-bump"); } });
      minsEl.textContent = mins;
    };
    chips.forEach(b => b.addEventListener("click", () => {
      mins = +b.dataset.min;
      chips.forEach(x => x.setAttribute("aria-pressed", x === b));
      counts(); onChange();
    }));
    counts();
    const load = (src, css) => new Promise((ok, no) => {
      const el = document.createElement(css ? "link" : "script");
      if (css) { el.rel = "stylesheet"; el.href = src; } else { el.src = src; }
      el.crossOrigin = ""; el.onload = ok; el.onerror = no; document.head.appendChild(el);
    });
    const build = () => {
      const map = L.map(canvas, { zoomControl: true, scrollWheelZoom: false, maxZoom: 18, zoomSnap: .25, dragging: !matchMedia("(pointer: coarse)").matches, tap: false, attributionControl: true }).setView(club, 15);
      const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/";
      L.tileLayer(ESRI + "World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, maxNativeZoom: 16, attribution: "Esri" }).addTo(map);
      L.tileLayer(ESRI + "World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, maxNativeZoom: 16, pane: "overlayPane" }).addTo(map);
      const ring = L.circle(club, { radius: mins * M_PER_MIN, color: "#ffb547", weight: 2, dashArray: "6 6", fillColor: "#ffb547", fillOpacity: .08 }).addTo(map);
      L.marker(club, { icon: L.divIcon({ className: "", html: '<span class="vg-club" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 2.5c5 3.2 8.2 8 8.6 13.5H9z"/><path d="M8 2.5h1V17H8z"/><path d="M3 18h18c-.6 1.9-2 3-4 3H6.5C4.8 21 3.6 19.9 3 18z"/></svg></span>', iconSize: [40, 40], iconAnchor: [20, 20] }), zIndexOffset: 1000 })
        .bindTooltip("Sailing venue: Nautical Club of Volos", { direction: "top", offset: [0, -18] }).addTo(map);
      const pins = POIS.map(p => {
        const [k, label] = KIND[p[0]];
        const mk = L.marker([p[1], p[2]], { icon: L.divIcon({ className: "", html: `<span class="vg-pin k-${k}"></span>`, iconSize: [14, 14], iconAnchor: [7, 7] }) })
          .bindTooltip(`${label}: ${p[3]}<small>Open in Google Maps ↗</small>`, { direction: "top", offset: [0, -6] }).addTo(map);
        /* 4 Dec (Kai): a dot opens that place in Google Maps (searched by name around its spot, so the listing comes up) */
        mk.on("click", () => window.open(`https://www.google.com/maps/search/${encodeURIComponent(p[3])}/@${p[1]},${p[2]},19z`, "_blank", "noopener"));
        return { mk, d: dist(club, [p[1], p[2]]) };
      });
      const MINZ = 14.25, MAXZ = 16.25;
      const view = animate => {
        const m = mins * M_PER_MIN;
        ring.setRadius(m);
        pins.forEach(p => { const el = p.mk.getElement(); if (el) el.firstChild.classList.toggle("is-out", p.d > m); });
        const z = clamp(map.getBoundsZoom(ring.getBounds().pad(.04)), MINZ, MAXZ);
        if (animate && !reduce) map.flyTo(club, z, { duration: .9, easeLinearity: .2 }); else map.setView(club, z);
      };
      onChange = () => view(true);
      view(false);
    };
    const go = () => {
      canvas.querySelector(".vg-map__fallback").textContent = "Loading the map…";
      load("https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css", true);
      load("https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js").then(() => { canvas.querySelector(".vg-map__fallback").remove(); build(); })
        .catch(() => { canvas.querySelector(".vg-map__fallback").innerHTML = 'The map could not load. <a href="https://maps.app.goo.gl/xMCd1ziyLBM1jVYk9" target="_blank" rel="noopener">Open it in Google Maps</a>.'; });
    };
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); go(); } }, { rootMargin: "800px 0px" });
      io.observe(mapFig);
    } else go();
  }

  /* ---------- Booking checklist on a clipboard (James, 3 Dec): each line ticks itself as it is read ---------- */
  const stay = $("[data-stay]");
  if (stay) {
    const items = $$(".vg-stay__list li", stay), nEl = $("[data-stay-n]", stay), track = $("[data-stay-fill]", stay).parentElement;
    const upd = () => {
      const line = innerHeight * .55;
      let k = 0;
      items.forEach(li => { const on = reduce ? true : li.getBoundingClientRect().top + 60 < line; li.classList.toggle("is-on", on); if (on) k++; });
      nEl.textContent = k;
      track.style.setProperty("--p", k / items.length);
      stay.classList.toggle("is-done", k === items.length);
      if (!reduce) { const r = stay.getBoundingClientRect(); stay.style.setProperty("--tilt", (clamp((r.top + r.height / 2 - innerHeight / 2) / innerHeight, -1, 1) * -.45).toFixed(3) + "deg"); }
    };
    onScroll.push(upd); upd();
    inView(items, { margin: "0px 0px -20% 0px" });
  }

  /* ---------- Charter kit bag (remembered on this device) ---------- */
  const kit = $("[data-kit]");
  if (kit) {
    const boxes = $$(".vg-kit__list input", kit), saved = store.get("kit", []), ring = $("[data-kit-ring]", kit), msg = $("[data-kit-msg]", kit);
    const C = 2 * Math.PI * 18;
    const upd = () => {
      const k = boxes.filter(b => b.checked).length;
      ring.style.setProperty("--o", (C * (1 - k / boxes.length)).toFixed(1));
      $("[data-kit-n]", kit).textContent = `${k}/${boxes.length}`;
      store.set("kit", boxes.map(b => b.checked));
    };
    boxes.forEach((b, i) => { b.checked = !!saved[i]; b.addEventListener("change", upd); });
    upd();
    $("[data-kit-copy]", kit).addEventListener("click", async () => {
      const text = "Volos charter: what to bring\n" + boxes.map(b => `${b.checked ? "[x]" : "[ ]"} ${b.nextElementSibling.textContent}`).join("\n") + "\n\nFrom Beyond the Shift's Guide to Volos: " + location.origin + location.pathname + "#charter";
      try { await navigator.clipboard.writeText(text); msg.textContent = "Copied. Paste it into your group chat."; }
      catch (e) { msg.textContent = "Copy didn't work here: select the list and copy it instead."; }
      setTimeout(() => { msg.textContent = ""; }, 4000);
    });
    $("[data-kit-clear]", kit).addEventListener("click", () => { boxes.forEach(b => { b.checked = false; }); upd(); });
  }

  /* ---------- Openness dial (3 Dec): a marker slides to the cluster being read; one description at a time (no overlap, no jump) ---------- */
  const spec = $("[data-spec]");
  const stayBar = $(".vg-stay__bar");
  let specUpd = () => false;
  if (spec) {
    const stage = $(".vg-spec__stage", spec), paras = $$(".vg-spec__text p", spec), parts = $$(".vg-spec__st, .vg-spec__desc em", spec);
    const X = { closed: 0, semi: .5, open: 1 };
    let last = "";
    specUpd = () => {
      const line = innerHeight * .55;
      let cur = paras[0].dataset.c;
      paras.forEach(p => { if (p.getBoundingClientRect().top < line) cur = p.dataset.c; });
      if (cur !== last) {
        last = cur;
        paras.forEach(p => p.classList.toggle("is-on", p.dataset.c === cur));
        parts.forEach(b => b.classList.toggle("is-on", b.dataset.c === cur));
        spec.style.setProperty("--x", X[cur]);
        spec.dataset.cur = cur;
      }
      if (reduce) return false;
      const r = spec.getBoundingClientRect(), s = stage.getBoundingClientRect();
      return r.top < s.top - 2 && r.bottom > s.bottom + 40;
    };
  }
  /* the checklist bar is sticking whenever its section spans the top of the screen (audit 2 Dec: comparing CSS `top` missed it at 768) */
  const stuck = el => { if (!el) return false; const p = el.parentElement.getBoundingClientRect(); return p.top < 130 && p.bottom > 260; };
  /* article.js clears "pinned" in its own rAF; ours is queued after it, so the flag survives */
  /* While one of our pinned things is on screen: body.pinned (the phone contents pill steps aside) and body.pin-calm
     (article.js then keeps the header away on small scroll-ups; phones get only the contents bar back, with Menu).
     Sticky bars change their `top` in one step when the header/contents come or go; FLIP plays that as a transform. */
  const flipEls = [stayBar, spec && $(".vg-spec__stage", spec)].filter(Boolean);
  const lastTop = new Map();
  const remember = () => flipEls.forEach(el => lastTop.set(el, el.getBoundingClientRect().top));
  /* 4 Dec fix (James: "absolute top priority"): only react when the header or contents bar really comes or goes, and only
     for a bar that is stuck at the top right now. Before, every body-class change (article.js resets "pinned" each frame)
     restarted the move, so the openness panel kept snapping back, and the checklist bar jumped whenever scrolling began. */
  const chromeKey = () => (document.body.classList.contains("nav-hid") ? "H" : "") + (document.body.classList.contains("chrome-lite") ? "L" : "");
  let lastKey = chromeKey();
  new MutationObserver(() => {
    const k = chromeKey(); if (k === lastKey) return; lastKey = k;
    if (reduce) return;
    flipEls.forEach(el => {
      const before = lastTop.get(el);
      if (!el._stuck || before == null) return;
      el.style.transition = "none"; el.style.transform = "";
      const dy = before - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 1 || Math.abs(dy) > 160) { el.style.transition = ""; return; }
      el.style.transform = `translateY(${dy}px)`; el.getBoundingClientRect();
      el.style.transition = "transform var(--dur-slow) var(--ease)"; el.style.transform = "";
    });
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  let calm = false;
  const pinUpd = () => {
    const sp = !!specUpd(), st = stuck(stayBar);
    if (spec) $(".vg-spec__stage", spec)._stuck = sp;
    if (stayBar) stayBar._stuck = st;
    const on = sp || st || pinnedNow(road) || pinnedNow(hwrap);
    if (on) document.body.classList.add("pinned");
    if (on !== calm) { calm = on; document.body.classList.toggle("pin-calm", on); if (!on) document.body.classList.remove("chrome-lite"); }
    remember();
  };
  onScroll.push(pinUpd);
  pinUpd();

  /* ---------- Inspection slots (3 Dec): verdicts hidden until tapped — find Kai's pick ---------- */
  const slots = $("[data-slots]");
  if (slots) {
    const all = $$(".vg-slot", slots), why = $("[data-slots-why]", slots), word = $("[data-slots-word]", slots), v = $("[data-slots-v]", slots);
    const WORD = { "is-best": "Kai’s pick ★", "is-good": "Good choice", "is-meh": "Not ideal", "is-risk": "Risky", "is-shut": "Too late" };
    const days = $$(".vg-slots__day", slots).map(d => d.textContent).filter(Boolean), cols = ["early", "midday", "late"];
    all.forEach((b, i) => {
      const q = Object.keys(WORD).find(c => b.classList.contains(c));
      b.dataset.q = q; b.classList.remove(q);
      b.innerHTML = `<span class="vg-slot__in" aria-hidden="true"><span class="vg-slot__f"><i>?</i></span><span class="vg-slot__b ${q}"><i>${b.textContent}</i><em>${WORD[q].replace(" ★", "")}</em></span></span>`;
      b.style.setProperty("--n", i);
      b.setAttribute("aria-label", `${days[Math.floor(i / 3)]}, ${cols[i % 3]}`);
      b.setAttribute("aria-pressed", "false");
    });
    const reveal = b => b.classList.add("is-shown");
    all.forEach(b => b.addEventListener("click", () => {
      const first = !slots.classList.contains("is-tried");
      slots.classList.add("is-tried");
      if (first && !reduce) { void b.offsetWidth; requestAnimationFrame(() => requestAnimationFrame(() => reveal(b))); } else reveal(b);
      all.forEach(x => { x.classList.toggle("is-sel", x === b); x.setAttribute("aria-pressed", x === b); });
      word.textContent = WORD[b.dataset.q]; why.textContent = b.dataset.why;
      v.className = "vg-slots__verdict " + b.dataset.q;
      if (!reduce) { v.classList.add("is-pop"); }
    }));
    $("[data-slots-all]", slots).addEventListener("click", () => { slots.classList.add("is-tried"); all.forEach((b, i) => setTimeout(() => reveal(b), reduce ? 0 : i * 70)); });
  }

  /* Contact forms: contact/contact-form.js (4 Dec: they email us now, not WhatsApp). */
})();
