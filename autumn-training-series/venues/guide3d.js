/* Venue guide built round the 3D map (21 Dec 2026, Weymouth first). Loaded after advice.js, venues.js and 3d/venue3d.js.
   - One map stays on screen. As you read, the [data-scene] under the reading line decides what it shows.
   - Harbour / Bay + three winds pick one of six notes; the map flies there and looks UPWIND, so left in the notes is left on screen.
   - The forecast strip (3d/forecast.json) puts any time from the next five days on the map.
   - Full screen = the same map over the whole window, with the viewer's own forecast panel, place buttons and touch control.
   Without WebGL, or with reduced motion, the still picture stays and all the words and buttons still work. */
(() => {
  "use strict";
  const root = document.querySelector("[data-venue-map]");
  if (!root) return;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const still = matchMedia("(prefers-reduced-motion: reduce)"), stacked = matchMedia("(max-width: 1000px) and (min-height: 501px), (max-width: 640px)");
  const el = $("[data-venue3d]", root), stage = $("[data-stage]", root), box = $("[data-box]", root);
  const smooth = () => still.matches ? "auto" : "smooth";

  /* ---- Views. x east, y south, metres from the model's origin; d = km from the camera; el = tilt ---- */
  const RAD = Math.PI / 180;
  const WINDS = { N: { bear: 0, t: "N" }, SE: { bear: 135, t: "SE" }, WSW: { bear: 247.5, t: "WSW" } };
  const VIEWS = {
    overview: { x: 1100, y: 500, d: 13.5, el: .74 },
    harbour: { x: 300, y: 350, d: 7, el: .72 },
    "harbour-WSW": { x: 350, y: 1000, d: 7.2, el: .78 },        /* a little further south: Portland's wind shadow is in the notes */
    bay: { x: 2500, y: -1700, d: 9.6, el: .62 },
    /* phones and tablets: James's own three harbour angles, solved from his screenshots (21 Dec); turn = degrees off dead upwind */
    "m-harbour-WSW": { x: -470, y: 545, d: 8.1, el: .45 },
    "m-harbour-SE": { x: 170, y: 490, d: 5.6, el: .31, turn: 17 },
    "m-harbour-N": { x: 310, y: 340, d: 7.05, el: .515 },
    "tide-bay": { x: 900, y: 3300, d: 13, el: .66 },
    forecast: { x: 900, y: 100, d: 11.5, el: .74 },
    swell: { x: 1300, y: 3000, d: 14, el: .5 }
  };
  const upwind = bear => (Math.PI - (bear + 180) * RAD);        /* camera downwind, looking into the wind */
  const sectorOf = b => b >= 292.5 || b < 67.5 ? "N" : b < 202.5 ? "SE" : "WSW";
  const compass = b => ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(b / 22.5) % 16];

  const S = { keep: false, fullFc: false, area: "harbour", wind: "WSW", scene: "overview", fcArea: null, northUp: false, full: false, lent: false };
  let api = null, shownWind = null, shownView = "", first = true;

  /* where the camera goes for a view, whatever shape the map's frame is */
  const under = () => !S.full && !S.lent && stacked.matches ? 60 : 0;   /* phones: the map carries on under the glass buttons */
  const target = w => {
    const k = el.clientWidth / Math.max(1, el.clientHeight - under()), id = w.view + "-" + w.wind, m = stacked.matches && VIEWS["m-" + id], v = m || VIEWS[id] || VIEWS[w.view];
    const far = m ? Math.max(.8, 1.42 / k) : k < 1 ? 1.16 : k > 1.5 ? .92 : 1;   /* narrower frame: step back so both sides fit */
    const az = S.northUp ? 0 : upwind(w.bear) + (v.turn || 0) * RAD;
    return { key: w.view + "|" + w.wind + "|" + az.toFixed(2) + "|" + far.toFixed(2), v, az, d: v.d * far };
  };

  /* what the map should show right now */
  const want = () => {
    if (S.scene === "forecast" && F.pick) return { view: S.fcArea || "forecast", bear: F.pick.wd, fc: F.pick.i };
    const w = S.scene === "notes" ? S.wind : "WSW";
    const view = S.scene === "notes" ? S.area : S.scene === "tide-harbour" ? "harbour" : S.scene;
    return { view, bear: WINDS[w].bear, wind: w };
  };
  /* no live map (reduced motion, no WebGL): a still per view, same angle, so left in the notes is still left on the picture */
  const pic = $(".v3d-still", el), noMap = still.matches || !window.WebGL2RenderingContext;
  const stillFor = w => {
    if (!noMap || !pic) return;
    const n = (w.view === "harbour" || w.view === "bay") && w.wind ? w.view + "-" + w.wind.toLowerCase() : "overview";
    const src = el.dataset.venue3d + "guide-" + n + (stacked.matches ? "-750" : "-1000") + ".webp";
    if (pic.getAttribute("src") === src) return;
    const s = pic.parentNode.querySelector("source"); if (s) s.remove();
    pic.src = src;
  };
  const upT = $("[data-up-t]", root);
  const paint = () => {
    const w = want();
    upT.textContent = compass(w.bear);
    $$("[data-area]", root).forEach(b => b.setAttribute("aria-pressed", String(w.view === b.dataset.area)));
    const sec = sectorOf(w.bear);
    $$("[data-breeze]", root).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.breeze === sec)));
    if (!api) { stillFor(w); return; }
    el.dataset.far = w.view === "overview" ? "1" : "";            /* the Poole Harbour pointer: first view and full screen, not over the notes */
    if (S.full || S.lent) return;
    const windKey = w.wind || "f" + w.fc;
    if (windKey !== shownWind) { shownWind = windKey; if (w.wind) api.slice(w.wind); else api.applyForecast(w.fc).catch(() => {}); }
    const g = target(w);
    if (S.keep) { S.keep = false; shownView = g.key; return; }   /* just out of full screen: leave the map where they had it */
    if (g.key === shownView) return;
    shownView = g.key;
    const to = api.spot(g.v.x, g.v.y, g.d, g.az, g.v.el);
    if (first) { first = false; opening(to); } else { landed(); api.flyTo(to, S.jump ? .01 : 1.9); }
    S.jump = false;
  };

  /* ---- Opening: the map starts far up and drops onto the first view, once enough of it is on screen ---- */
  let opener = null, landT = 0;
  const landed = () => { clearTimeout(landT); if (opener) { opener.disconnect(); opener = null; } root.classList.remove("is-high"); };
  const opening = to => {
    api.high(to); root.classList.add("is-high");
    opener = new IntersectionObserver(es => {
      if (es[es.length - 1].intersectionRatio < .3) return;
      opener.disconnect(); opener = null; landT = setTimeout(landed, 3000);
      setTimeout(() => { if (root.classList.contains("is-high") && !S.full) api.drop(to, 3.6); }, 500);
    }, { threshold: [0, .3, .6] });
    opener.observe(stage);
  };

  /* ---- Six notes: one shows, the rest are a tap away (all stay in the page for search and for no-JS) ---- */
  const notes = $$("[data-note]", root), wrap = $("[data-notes]", root), wind = $("#wind");
  const showNote = () => notes.forEach(n => { n.hidden = n.dataset.note !== S.area + "-" + S.wind; });
  const line = () => stacked.matches ? stage.offsetHeight + (parseFloat(getComputedStyle(stage).top) || 0) + 24 : 84;   /* where the map sits once pinned, not where it is now */
  let hold = 0;                                                  /* while the page scrolls itself, scenes wait */
  const toNotes = always => {
    const top = wrap.getBoundingClientRect().top, y = line();
    if (!always && Math.abs(top - y) < 6) return;
    if (!always && top > y && top < innerHeight * .6) return;     /* already in view */
    hold = performance.now() + (still.matches ? 0 : 900);
    scrollTo({ top: scrollY + top - y, behavior: smooth() });
  };
  const pick = (area, w, jump) => {
    S.area = area; S.wind = w; S.scene = "notes"; S.northUp = false; north(); shownView = "";
    showNote(); paint(); if (jump) toNotes(false);
    history.replaceState(history.state, "", "#" + area + "-" + w.toLowerCase());
  };
  $$("[data-area]", root).forEach(b => b.addEventListener("click", () => {
    if (S.scene === "forecast" && F.pick) { S.fcArea = S.fcArea === b.dataset.area ? null : b.dataset.area; shownView = ""; paint(); return; }
    pick(b.dataset.area, S.wind, true);
  }));
  $$("[data-breeze]", root).forEach(b => b.addEventListener("click", () => pick(S.area, b.dataset.breeze, true)));
  root.addEventListener("click", e => { const b = e.target.closest("[data-pick]"); if (b) { const [a, w] = b.dataset.pick.split("-"); pick(a, w, true); } });
  const fromHash = () => { const m = location.hash.match(/^#(harbour|bay)-(n|se|wsw)$/); if (!m) return false; S.area = m[1]; S.wind = m[2].toUpperCase(); S.scene = "notes"; showNote(); requestAnimationFrame(() => toNotes(true)); return true; };

  /* ---- Scenes: the last [data-scene] above the reading line wins ---- */
  const scenes = $$("[data-scene]", root);
  let q = 0, settle = 0;
  const read = () => {
    q = 0;
    if (S.full || performance.now() < hold) return;
    const y = stacked.matches ? stage.getBoundingClientRect().bottom + (innerHeight - stage.getBoundingClientRect().bottom) * .5 : innerHeight * .5;
    let s = scenes[0];
    for (const x of scenes) if (x.getBoundingClientRect().top <= y) s = x;
    if (s.dataset.scene === S.scene) return;
    clearTimeout(settle);                                        /* a fast scroll past three sections flies once, not three times */
    settle = setTimeout(() => { S.scene = s.dataset.scene; S.fcArea = null; S.northUp = false; north(); paint(); }, 90);
  };
  const onScroll = () => {
    document.body.classList.toggle("vm-past", root.firstElementChild.getBoundingClientRect().bottom < 120);
    document.body.classList.toggle("vm-glass", root.getBoundingClientRect().bottom > 90);   /* contents capsule: glass over the map part, solid over the white part */
    if (!q) q = requestAnimationFrame(read);
  };
  addEventListener("scroll", onScroll, { passive: true });
  let rs = 0;
  new ResizeObserver(() => { clearTimeout(rs); rs = setTimeout(() => { onScroll(); paint(); }, 150); }).observe(el);

  /* ---- Compass: points north, tap for north up ---- */
  const nb = $("[data-north]", root), needle = $("i", nb);
  const north = () => { nb.setAttribute("aria-pressed", String(S.northUp)); };
  nb.addEventListener("click", () => { if (S.full) { api.flyTo({ ...api.view, t: api.view.t.clone(), az: 0 }, .9); return; } S.northUp = !S.northUp; north(); paint(); });
  let seen = false, lastAz = null;
  const spin = () => { if (!seen) return; if (api && api.view.az !== lastAz) { lastAz = api.view.az; needle.style.transform = `rotate(${(lastAz / RAD).toFixed(1)}deg)`; } requestAnimationFrame(spin); };
  new IntersectionObserver(es => { const on = es[0].isIntersecting; if (on && !seen) { seen = true; requestAnimationFrame(spin); } seen = on; }).observe(stage);

  /* ---- Tap the harbour or the bay on the map itself ---- */
  let down = null;
  el.addEventListener("pointerdown", e => { down = [e.clientX, e.clientY]; });
  el.addEventListener("click", e => {
    if (S.full || S.lent || !api || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6 || e.target.closest("a,button")) return;
    const g = api.groundAt(e.clientX, e.clientY); if (!g) return;
    const [x, y] = g, inHarbour = Math.hypot(x - 300, y - 300) < 2100, inBay = !inHarbour && x > -1700 && y < 3200 && y > -9000;
    if (inHarbour || inBay) { const a = inHarbour ? "harbour" : "bay"; if (S.scene === "forecast" && F.pick) { S.fcArea = a; paint(); } else pick(a, S.wind, true); }
  });

  /* ---- Five-day forecast strip ---- */
  const F = { d: null, pick: null }, fbox = $("[data-forecast]", root);
  const lon = (t, o) => new Date(t).toLocaleString("en-GB", { timeZone: "Europe/London", ...o });
  const hourOf = t => +lon(t, { hour: "2-digit", hourCycle: "h23" });
  const dayKey = t => lon(t, { year: "numeric", month: "2-digit", day: "2-digit" });
  /* one strip on the page, the same one in full screen: both always show the same day and time */
  const set = (q, html) => $$(q, root).forEach(e => { e.innerHTML = html; });
  const choose = i => {
    F.pick = { i, wd: F.d.wd[i] }; strip();
    if (S.full) { S.fullFc = true; strip(); api.applyForecast(i).catch(() => {}); } else paint();
  };
  const strip = () => {
    const f = F.d; if (!f || !F.pick) return;
    const i = F.pick.i, on = !S.full || S.fullFc, day = dayKey(f.t[i]);   /* full screen opened from a note: the note's wind stays until a time is tapped */
    $$("[data-vf-day]", root).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.vfDay === day)));
    set("[data-vf-times]", F.slots.filter(s => s.day === day).map(s => `<button type="button" data-i="${s.i}" aria-pressed="${on && s.i === i}"><small>${s.h}</small><i style="transform:rotate(${Math.round(f.wd[s.i])}deg)" aria-hidden="true"><svg viewBox="0 0 16 22" width="13" height="18"><path d="M8 1v17M2 12.5 8 19l6-6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></i><b>${Math.round(f.ws[s.i])}<span> kn</span></b><small>${compass(f.wd[s.i])}</small></button>`).join(""));
    const g = f.gust[i], h = f.hs[i], hd = f.hd[i], sec = sectorOf(f.wd[i]);
    set("[data-vf-now]", on ? `<b>${lon(f.t[i], { weekday: "long", hour: "2-digit", minute: "2-digit" })}</b> ${compass(f.wd[i])} ${Math.round(f.ws[i])} knots${g > f.ws[i] + 1 ? `, gusting ${Math.round(g)}` : ""}${h == null ? "" : `. Waves ${h.toFixed(1)} m${hd == null ? "" : " from the " + compass(hd)}`}.`
      : `<b>Tap a time</b> to see the forecast on the map.`);
    $("[data-vf-notes]", fbox).innerHTML = `Our notes for this wind: <button type="button" data-pick="harbour-${sec}">Harbour</button> <button type="button" data-pick="bay-${sec}">Bay</button>`;
  };
  const loadForecast = async () => {
    const r = await fetch(el.dataset.venue3d + "forecast.json", { cache: "no-cache" }); if (!r.ok) throw new Error(r.status);
    const f = F.d = await r.json(), now = Date.now();
    F.slots = f.t.map((t, i) => ({ i, t: Date.parse(t), day: dayKey(t), n: hourOf(t), h: lon(t, { hour: "2-digit", minute: "2-digit" }) }))
      .filter(s => s.n >= 6 && s.n <= 21 && s.t > now - 54e5);  /* daytime, from now on */
    if (!F.slots.length) throw new Error("out of date");
    const days = [...new Map(F.slots.map(s => [s.day, s])).values()].slice(0, 5);
    set("[data-vf-days]", days.map(s => `<button type="button" data-vf-day="${s.day}" aria-pressed="false">${lon(s.t, { weekday: "short" })}<b>${lon(s.t, { day: "numeric" })}</b></button>`).join(""));
    [fbox, $("[data-ff]", box)].forEach(host => host.addEventListener("click", e => {
      const d = e.target.closest("[data-vf-day]"), t = e.target.closest("[data-i]");
      if (d) { const list = F.slots.filter(s => s.day === d.dataset.vfDay); choose((list.find(s => s.n >= 12) || list[list.length - 1]).i); }
      else if (t) { const i = +t.dataset.i; choose(i); const b = $(`[data-i="${i}"]`, host); if (b) b.focus({ preventScroll: true }); }
    }));
    set("[data-vf-src]", `Adapted from ECMWF open data, ${f.res === "0p1" ? "9" : "25"} km model, run ${lon(f.run, { weekday: "short", hour: "2-digit", minute: "2-digit" })}. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. A guide, not race-committee data.`);
    fbox.hidden = false; box.classList.add("has-fc"); choose((F.slots.find(s => s.n >= 9 && s.n <= 18) || F.slots[0]).i);   /* the next sailing hour, not 21:00 tonight */
  };
  loadForecast().catch(() => { fbox.hidden = true; $("[data-vf-none]", root).hidden = false; });

  /* ---- Full screen ---- */
  const others = () => [".nav", ".footer", ".toc", ".vm-hero", ".vm-text", ".vl", ".vm-end"].map(s => $(s)).filter(Boolean);
  let back = null, fsT = 0, turnT = 0, y0 = 0;
  const turn = on => { clearTimeout(turnT); box.classList.toggle("is-turn", on); if (on) turnT = setTimeout(() => turn(false), 3600); };
  const upright = matchMedia("(orientation: portrait)");
  upright.addEventListener("change", () => turn(false));
  const open = (fc, from) => {
    if (S.full || !api) return;
    giveBack();
    const r = box.getBoundingClientRect(); y0 = scrollY;
    landed(); back = from; S.fullFc = !!F.pick && (fc || S.scene === "forecast");
    api.morph(() => {                                             /* same place, same size: the map only grows round it */
      S.full = true; stage.classList.add("is-full"); document.documentElement.classList.add("vm-lock"); el.dataset.far = "1"; api.active(true);
    });
    box.animate([{ clipPath: `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px)` }, { clipPath: "inset(0)" }], { duration: 480, easing: "cubic-bezier(.3, .7, .2, 1)" });
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "3D map of Weymouth and Portland");
    others().forEach(x => { x.inert = true; });
    const wide = matchMedia("(pointer: fine)").matches;
    if (document.fullscreenEnabled && wide) fsT = setTimeout(() => box.requestFullscreen().catch(() => {}), 900);   /* once the map has settled */
    if (!wide && upright.matches) setTimeout(() => { if (S.full && upright.matches) turn(true); }, 900);
    strip(); if (S.fullFc) api.applyForecast(F.pick.i).catch(() => {});
    history.scrollRestoration = "manual";                         /* or the browser scrolls the page itself when this step comes off */
    history.pushState({ vmFull: 1 }, "");
    $("[data-close]", box).focus({ preventScroll: true });
  };
  const close = () => {
    if (!S.full) return;
    clearTimeout(fsT); turn(false);
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }   /* fullscreenchange comes back here once the window has its size again */
    api.morph(() => {
      S.full = false; stage.classList.remove("is-full"); document.documentElement.classList.remove("vm-lock"); api.active(false); scrollTo({ top: y0, behavior: "instant" });
    });
    ["role", "aria-modal", "aria-label"].forEach(a => box.removeAttribute(a)); others().forEach(x => { x.inert = false; });
    if (S.fullFc) shownWind = S.scene === "forecast" ? "f" + F.pick.i : null;   /* a note gets its own wind back */
    S.fullFc = false; S.keep = true; strip(); paint();
    /* the address still names a note (#harbour-n), and the browser jumps to it as the step comes off: undo that before it is drawn */
    const stay = () => { if (Math.abs(scrollY - y0) > 2) scrollTo({ top: y0, behavior: "instant" }); };
    addEventListener("scroll", stay); setTimeout(() => removeEventListener("scroll", stay), 250);
    if (history.state && history.state.vmFull) history.back(); else history.scrollRestoration = "auto";
    if (back) back.focus({ preventScroll: true });
  };
  $$("[data-full]", root).forEach(b => b.addEventListener("click", () => open(b.dataset.full === "forecast", b)));
  $("[data-close]", box).addEventListener("click", close);
  addEventListener("keydown", e => { if (e.key === "Escape" && S.full) close(); });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && S.full) close(); });
  addEventListener("popstate", () => { if (S.full) close(); else history.scrollRestoration = "auto"; });
  addEventListener("hashchange", () => { if (fromHash()) paint(); });

  /* ---- Parents' guide: the same map again, without wind or waves, behind our picks. It is the one live map, moved: as the
     picks come near, it goes into their frame (north up, still sea); as they leave, it goes back. venues.js still runs the list
     and tells us what is being read. No live map: the drawn map stays. ---- */
  const recs = $("[data-recs]"), rmap = recs && $("[data-recs-map]", recs), homeAt = document.createComment("map");
  const recCards = recs ? $$(".rec", recs) : [];
  let pinLay = null, pins = [], seenGroup = "";
  const pinUp = () => {
    $$(".v3d-labels span", el).forEach(s => s.classList.toggle("vp-hide", !["Weymouth", "Portland", "Portland Harbour", "Weymouth Bay", "WPNSA", "Chesil Beach"].includes(s.textContent)));   /* fewer names behind the pins */
    pinLay = document.createElement("div"); pinLay.className = "vp-pins";
    pins = recCards.map((c, i) => {
      if (!c.dataset.x) return null;
      const b = document.createElement("button"), t = $("h3", c).textContent;
      b.type = "button"; b.className = "vp-pin " + [...c.classList].filter(k => k.startsWith("c-")).join(" ") + (c.dataset.zone ? " is-zone" : "");
      b.innerHTML = "<i></i><b></b>"; b.lastChild.textContent = t; b.setAttribute("aria-label", t);
      b.addEventListener("click", () => recs.dispatchEvent(new CustomEvent("recs:go", { detail: i })));
      pinLay.append(b);
      return { b, c, x: +c.dataset.x, y: +c.dataset.y };
    }).filter(Boolean);
  };
  const pinsTo = () => { if (!S.lent) return; const W = el.clientWidth;
    pins.forEach(p => { const [x, y] = api.project(p.x, p.y); p.b.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; p.b.classList.toggle("is-left", x > W * .56); }); };
  const showPicks = jump => {
    if (!S.lent) return;
    const g = recs.dataset.group || "stay", mine = pins.filter(p => p.c.dataset.cat.split(" ").includes(g));
    pins.forEach(p => { const on = p.c.classList.contains("is-on"), has = mine.includes(p); p.b.classList.toggle("is-on", on && has); p.b.classList.toggle("is-out", !has); p.b.tabIndex = has ? 0 : -1; });
    if (!mine.length || (g === seenGroup && !jump)) return;
    seenGroup = g;
    const xs = mine.map(p => p.x), ys = mine.map(p => p.y), sx = Math.max(...xs) - Math.min(...xs), sy = Math.max(...ys) - Math.min(...ys), tilt = .95;
    const k = el.clientWidth / Math.max(1, el.clientHeight), d = Math.max((sx + 2600) / (536 * k), (sy + 1900) * Math.sin(tilt) / 536, 5);   /* .536 = what the 30 degree lens sees at 1 km */
    api.flyTo(api.spot((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, d, 0, tilt), jump ? .01 : 1.3);
  };
  const lend = () => {
    if (S.lent || S.full || !api) return;
    landed(); pinUp();
    el.before(homeAt); S.lent = true; el.dataset.far = ""; recs.classList.add("is-3d"); rmap.append(el); el.append(pinLay);
    api.calm(true); api.after = pinsTo; api.fit(); showPicks(true);
  };
  const giveBack = () => {
    if (!S.lent) return;
    S.lent = false; pinLay.remove(); $$(".vp-hide", el).forEach(s => s.classList.remove("vp-hide")); homeAt.replaceWith(el); recs.classList.remove("is-3d");
    api.after = null; api.calm(false); api.fit(); shownView = ""; S.keep = false; S.jump = true; first = false; paint();
  };
  const lendWhenNear = () => {
    if (!recs || noMap) return;
    recs.addEventListener("recs:change", () => showPicks(false));
    new IntersectionObserver(es => { if (es[es.length - 1].isIntersecting) lend(); else giveBack(); }, { rootMargin: "60% 0px" }).observe(recs);
    let wq = 0; new ResizeObserver(() => { clearTimeout(wq); wq = setTimeout(() => showPicks(true), 150); }).observe(rmap);
  };

  /* ---- Parents' day: the line fills and each time lights as you pass it ---- */
  const road = $("[data-road]");
  if (road) {
    const stops = $$("[data-stop]", road), fill = $(".vl-line i", road);
    if (still.matches) stops.forEach(s => s.classList.add("is-lit"));
    else {
      const run = () => { const r = road.getBoundingClientRect(), m = innerHeight * .62; if (r.bottom < -200 || r.top > innerHeight + 200) return;
        fill.style.transform = `scaleY(${Math.min(1, Math.max(0, (m - r.top) / r.height)).toFixed(3)})`;
        stops.forEach(s => { const b = s.getBoundingClientRect(); s.classList.toggle("is-lit", b.top + 24 < m); }); };
      addEventListener("scroll", () => requestAnimationFrame(run), { passive: true }); run();
    }
  }

  /* ---- Live wind card: the foil and the tilt follow the pointer, as on the Camp Reports cards ---- */
  const live = $("[data-live-card]", root);
  if (live && !still.matches && matchMedia("(pointer: fine)").matches) {
    live.addEventListener("pointermove", e => {
      const r = live.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, set = (k, v) => live.style.setProperty(k, v);
      set("--rx", (.5 - y) * 12 + "deg"); set("--ry", (x - .5) * 14 + "deg"); set("--gx", x * 100 + "%"); set("--gy", y * 100 + "%");
    });
    live.addEventListener("pointerleave", () => ["--rx", "--ry"].forEach(k => live.style.setProperty(k, "0deg")));
  }

  /* ---- Opened on a note (#bay-n): on a slow phone the browser jumps to where the note was before the page took shape.
     Hold the note in place until a moment after everything has loaded, or until the reader scrolls. ---- */
  const holdNote = () => {
    let on = true, end = Infinity;
    const stop = () => { on = false; };
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach(k => addEventListener(k, stop, { once: true, passive: true }));
    const loaded = () => { end = performance.now() + 1200; };
    if (document.readyState === "complete") loaded(); else addEventListener("load", loaded, { once: true });
    const check = () => {
      if (!on || S.full) return;
      const off = wrap.getBoundingClientRect().top - line();
      if (Math.abs(off) > 6) { hold = performance.now() + 300; scrollTo({ top: scrollY + off, behavior: "instant" }); }
      if (performance.now() < end) setTimeout(check, 120);
    };
    check();
  };

  /* ---- Go ---- */
  root.classList.add("is-on");
  showNote(); if (fromHash()) holdNote(); onScroll(); paint();
  const ready = () => { api = el.v3d; api.under = under; api.cover = () => box.classList.contains("has-fc") ? $("[data-ff]", box).offsetHeight : 0; root.classList.add("is-live"); api.fit(); paint(); lendWhenNear(); };
  if (el.v3d) ready(); else el.addEventListener("v3d:live", ready, { once: true });
})();
