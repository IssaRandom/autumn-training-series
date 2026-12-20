/* Camp Reports on a camp page: password-locked notes + photos per date (built by tools/recap/camp_notes.py into
   <camp>/report/). data.json holds public counts and the sealed notes; photos are sealed .bin files.
   Unlocks with the camp password (typed, or remembered on this device), or for a signed-in parent with a booking on
   this camp / a coach (Apps Script campNotes). James, 20 Dec 2026: Instagram-style highlights, holographic 3D tilt
   cards that zoom open, photo card fan, big password box with shake on error and an unlock reveal.
   Also fills "Who's on the camp" for signed-in parents (whoIsGoing, same as the booking page). */
(() => {
  const sec = document.querySelector("[data-report]");
  if (!sec || !window.crypto?.subtle) return;
  const base = sec.dataset.report, slug = sec.dataset.slug, campId = sec.dataset.camp;
  const body = sec.querySelector("[data-dr-body]"), hl = sec.querySelector("[data-dr-hl]"), cta = document.querySelector("[data-dr-cta]");
  const KEY = "bts-notes:" + slug, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const B = window.BTSBook;
  const signIn = `/account/?next=${encodeURIComponent(`../camps/${slug}/`)}`;
  const LOCK_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
  let data, key, notes, pics = {};

  const open = (k, buf) => crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, k, buf.slice(12));
  async function derive(pw) {
    const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64(data.salt), iterations: data.rounds }, raw, 256));
  }
  async function tryKey(raw) {
    const k = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    try { notes = JSON.parse(new TextDecoder().decode(await open(k, b64(data.blob)))); } catch (e) { return false; }
    key = k;
    try { localStorage.setItem(KEY, btoa(String.fromCharCode(...raw))); } catch (e) { /* private mode */ }
    return true;
  }
  const img = id => pics[id] || (pics[id] = fetch(base + "p/" + id + ".bin").then(r => r.arrayBuffer())
    .then(a => open(key, new Uint8Array(a))).then(d => URL.createObjectURL(new Blob([d], { type: "image/jpeg" }))));
  const paint = (el, id) => img(id).then(u => { el.style.backgroundImage = `url(${u})`; el.classList.add("is-in"); });
  const priv = iso => notes && notes.days.find(x => x.date === iso);

  /* ---------- highlights (Instagram-style circles, one per date with photos) ---------- */
  function highlights() {
    hl.innerHTML = data.days.filter(d => d.photos || d.hero).map((d, i) => {
      const p = priv(d.date);
      return `<button class="dr-hl-i" type="button" data-hl="${d.date}" style="--i:${i}" aria-label="${notes ? `Photos from ${esc(d.long)}` : "Locked: enter the camp password"}">
        <span class="dr-hl-ring"><i${p && p.hero ? ` data-av="${p.hero}"` : ""}>${p ? "" : LOCK_SVG}</i></span><span>${esc(d.short.replace(/^\w+ /, ""))}</span></button>`;
    }).join("");
    hl.querySelectorAll("[data-av]").forEach(el => paint(el, el.dataset.av));
    hl.querySelectorAll("[data-hl]").forEach(b => b.addEventListener("click", () => notes ? story(b.dataset.hl, 0) : body.querySelector("input")?.focus()));
  }

  /* ---------- locked: one password box and a padlock button (James, 20 Dec: keep it simple) ---------- */
  const PAD = `<svg viewBox="0 0 48 48" width="30" height="30" aria-hidden="true"><path class="dr-shackle" d="M15 22v-6a9 9 0 0 1 18 0v6" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/><rect x="9" y="21" width="30" height="22" rx="5" fill="currentColor"/><circle cx="24" cy="31" r="3.4" fill="var(--pad-hole, #2463eb)"/></svg>`;
  function locked() {
    highlights();
    body.innerHTML = `
      <div class="dr-days is-locked" aria-hidden="true">${data.days.slice().reverse().map(dayCard).join("")}</div>
      <form class="dr-lock" novalidate>
        <label class="sr-only" for="dr-pw">Camp password</label>
        <div class="dr-row"><input id="dr-pw" type="password" autocomplete="current-password" placeholder="Camp password" required>
          <button class="dr-padbtn" type="submit" aria-label="Unlock the camp reports">${PAD}</button></div>
        <p class="dr-msg" role="status" aria-live="polite"></p>
        <p class="dr-alt">Password in the camp WhatsApp group · Booked online? <a href="${signIn}">Sign in</a></p>
      </form>`;
    const f = body.querySelector("form"), msg = f.querySelector(".dr-msg"), input = f.querySelector("input");
    f.addEventListener("submit", async e => {
      e.preventDefault();
      if (!input.value.trim()) { shake(f); input.focus(); return; }
      msg.className = "dr-msg"; msg.textContent = "";
      if (await tryKey(await derive(input.value.trim()))) return reveal();
      msg.className = "dr-msg is-bad"; msg.textContent = "That's not the camp password.";
      shake(f); input.select();
    });
    return { msg };
  }
  function shake(el) {
    if (calm) return;
    el.animate([0, -12, 11, -8, 6, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 440, easing: "ease-out" });
    navigator.vibrate?.(60);
  }
  /* Unlock: the padlock opens and turns green, the box fades, the blurred cards clear where they stand. */
  async function reveal() {
    const f = body.querySelector(".dr-lock"), cards = body.querySelector(".dr-days");
    if (f && !calm) {
      f.classList.add("is-ok");
      navigator.vibrate?.([30, 40, 30]);
      await wait(520);
      f.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" });
      await cards.animate([{ filter: "blur(5px) saturate(.7)", opacity: .55 }, { filter: "blur(0)", opacity: 1 }], { duration: 420, easing: "ease-out", fill: "forwards" }).finished;
    }
    unlocked(true);
  }

  /* ---------- cards ---------- */
  function dayCard(d, i) {
    const p = priv(d.date), [wd, dd, mon] = d.short.split(" ");
    const meta = [d.cards ? `${d.cards} key points` : "", d.photos ? `${d.photos} photos` : ""].filter(Boolean).join(" · ");
    return `<button class="dr-day" type="button" data-day="${d.date}" style="--n:${i}"${notes ? "" : ' tabindex="-1"'} aria-label="${esc(d.long)}">
      <span class="dr-cover"${p && p.hero ? ` data-cover="${p.hero}"` : ""}></span><span class="dr-holo"></span><span class="dr-glare"></span>
      <span class="dr-num"><small>${esc(wd)}</small>${esc(dd)}<em>${esc(mon)}</em></span>
      <span class="dr-txt"><b>${d.cards ? "Camp Report" : "Photos"}</b><small>${meta}</small></span>
      <span class="dr-go" aria-hidden="true">Open →</span></button>`;
  }
  function tilt(card) {
    if (!fine || calm) return;
    card.addEventListener("pointermove", e => {
      const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      card.style.setProperty("--rx", `${(0.5 - y) * 18}deg`); card.style.setProperty("--ry", `${(x - 0.5) * 22}deg`);
      card.style.setProperty("--gx", `${x * 100}%`); card.style.setProperty("--gy", `${y * 100}%`);
    });
    card.addEventListener("pointerleave", () => ["--rx", "--ry"].forEach(v => card.style.setProperty(v, "0deg")));
  }

  /* ---------- unlocked ---------- */
  function unlocked(fresh) {
    highlights();
    body.innerHTML = `<div class="dr-days">${data.days.slice().reverse().map(dayCard).join("")}</div>`;
    body.querySelectorAll("[data-cover]").forEach(el => paint(el, el.dataset.cover));
    body.querySelectorAll(".dr-day").forEach(c => { tilt(c); c.addEventListener("click", () => openDay(c.dataset.day, c)); });
    if (fresh && !calm) {
      body.querySelectorAll(".dr-day").forEach(c => c.classList.add("is-flash"));
      hl.querySelectorAll(".dr-hl-i").forEach((b, i) => b.animate([{ transform: "scale(.5)", opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 500, delay: 80 * i, easing: "cubic-bezier(.34,1.56,.64,1)", fill: "backwards" }));
    }
    if (location.hash === "#camp-reports") sec.scrollIntoView();
  }

  /* ---------- a date zooms open out of its card ---------- */
  let panel, from;
  function openDay(iso, card) {
    const d = priv(iso), pub = data.days.find(x => x.date === iso); if (!d) return;
    from = card;
    panel = document.createElement("div");
    panel.className = "dr-open"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", pub.long);
    const k = d.photos.length, mid = (k - 1) / 2;
    panel.innerHTML = `<header class="dr-oh"><div class="dr-oh-in"><div><span>${d.html ? "Camp Report" : "Photos"}</span><h3>${esc(pub.long)}</h3></div>
        <button class="dr-x" type="button" aria-label="Close">×</button></div></header>
      ${k || d.hero ? `<div class="dr-fanwrap">${d.hero ? `<i class="dr-herobg" data-ph="${d.hero}"></i>` : ""}<div class="dr-fan" style="--k:${k}">${d.photos.map((p, i) =>
        `<button class="dr-fc" type="button" data-i="${i}" style="--o:${(i - mid).toFixed(2)};--z:${k - Math.round(Math.abs(i - mid) * 2)};aspect-ratio:${p.w}/${p.h}" aria-label="Photo ${i + 1} of ${k}"><i data-ph="${p.id}"></i></button>`).join("")}</div></div>
        ${k ? `<p class="dr-hint">${fine ? "Hover to spread the photos" : "Tap a photo"} · tap to watch them as a story</p>` : ""}` : ""}
      <div class="dr-sheet">${d.html ? `<div class="rc">${d.html}</div>` : `<p class="dr-none">No written report for this day, just photos.</p>`}</div>`;
    document.body.appendChild(panel);
    document.documentElement.classList.add("dr-lockscroll");
    panel.querySelectorAll("[data-ph]").forEach(el => paint(el, el.dataset.ph));
    panel.querySelectorAll(".dr-fc").forEach(b => b.addEventListener("click", () => story(iso, +b.dataset.i)));
    panel.querySelector(".dr-x").addEventListener("click", closeDay);
    panel.addEventListener("keydown", e => { if (e.key === "Escape" && !document.querySelector(".dr-viewer")) closeDay(); });
    panel.querySelector(".dr-x").focus({ preventScroll: true });
    if (calm) return;
    const r = card.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    const clip = `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px round 16px)`;
    panel.animate([{ clipPath: clip }, { clipPath: "inset(0 0 0 0 round 0px)" }], { duration: 520, easing: "cubic-bezier(.16,1,.3,1)" });
    panel.querySelectorAll(".dr-fc").forEach((b, i) => b.animate([{ transform: "translate(-50%, 0) rotate(0deg) translateY(30px)", opacity: 0 }, {}],
      { duration: 600, delay: 260 + 50 * i, easing: "cubic-bezier(.34,1.4,.64,1)", fill: "backwards" }));
  }
  function closeDay() {
    if (!panel) return;
    const p = panel, card = from; panel = null;
    const done = () => { p.remove(); document.documentElement.classList.remove("dr-lockscroll"); card?.focus({ preventScroll: true }); };
    if (calm || !card) return done();
    const r = card.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    p.animate([{ clipPath: "inset(0 0 0 0 round 0px)" }, { clipPath: `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px round 16px)` }],
      { duration: 380, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" }).onfinish = done;
  }

  /* ---------- story viewer (tap-through, like Instagram) ---------- */
  function story(iso, start) {
    const seq = [];
    notes.days.forEach(d => (d.photos.length ? d.photos : [{ id: d.hero }]).filter(p => p.id).forEach((p, i, all) => seq.push({ d, p, i, n: all.length, pub: data.days.find(x => x.date === d.date) })));
    let at = Math.max(0, seq.findIndex(s => s.d.date === iso && s.i === start)), timer, t0, left = 5000;
    const v = document.createElement("div");
    v.className = "dr-viewer"; v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true"); v.setAttribute("aria-label", "Photo story");
    v.innerHTML = `<div class="dr-bars"></div><div class="dr-vh"><b></b><button class="dr-x" type="button" aria-label="Close">×</button></div>
      <img alt=""><button class="dr-prev" type="button" aria-label="Previous photo"></button><button class="dr-next" type="button" aria-label="Next photo"></button>`;
    document.body.appendChild(v);
    document.documentElement.classList.add("dr-lockscroll");
    const bars = v.querySelector(".dr-bars"), im = v.querySelector("img"), head = v.querySelector(".dr-vh b");
    const close = () => { clearTimeout(timer); v.remove(); if (!panel) document.documentElement.classList.remove("dr-lockscroll"); };
    function show() {
      const s = seq[at], same = seq.filter(x => x.d === s.d);
      head.textContent = `${s.pub.short} · ${s.i + 1} of ${s.n}`;
      bars.innerHTML = same.map((x, i) => `<i class="${i < s.i ? "is-done" : i === s.i ? "is-now" : ""}"><b></b></i>`).join("");
      im.removeAttribute("src");
      img(s.p.id).then(u => { if (seq[at] === s) im.src = u; });
      left = 5000; run();
    }
    function run() {
      clearTimeout(timer); t0 = Date.now();
      const now = bars.querySelector(".is-now b");
      if (now && !calm) now.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 5000, fill: "forwards" }).currentTime = 5000 - left;
      timer = setTimeout(() => go(1), left);
    }
    const go = d => { at += d; if (at < 0) at = 0; if (at >= seq.length) return close(); show(); };
    v.querySelector(".dr-next").addEventListener("click", () => go(1));
    v.querySelector(".dr-prev").addEventListener("click", () => go(-1));
    v.querySelector(".dr-x").addEventListener("click", close);
    v.addEventListener("pointerdown", () => { clearTimeout(timer); left -= Date.now() - t0; v.getAnimations({ subtree: true }).forEach(a => a.pause()); });
    v.addEventListener("pointerup", () => { if (v.isConnected) run(); });
    v.addEventListener("keydown", e => { if (e.key === "Escape") close(); if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); });
    v.tabIndex = -1; v.focus();
    show();
  }

  /* ---------- who's on the camp: avatar row, each springs out a tooltip card in the booking page's style
     (mystery sailors keep their gold foil and "Could be Ben Ainslie…" names). Signed-in parents only. ---------- */
  const LEGENDS = ["Ben Ainslie", "Blair Tuke", "Tom Slingsby", "Giles Scott", "Hannah Mills", "Matt Wearn",
    "Iain Percy", "Philipp Buhl", "Emma Wilson", "Saskia Clark", "Sam Meech"];
  const shuffled = () => LEGENDS.map(n => [Math.random(), n]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const initials = n => n.replace(/\.$/, "").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
  async function who() {
    const host = document.querySelector("[data-dr-who]");
    if (!host) return;
    const tip = (cls, face, card, i) => `<li class="dr-av ${cls}" style="--i:${i}"><button type="button" class="dr-av-b">${face}</button><span class="dr-tip" role="tooltip">${card}</span></li>`;
    if (!B || !B.token) {
      host.innerHTML = `<ul class="dr-avs is-veiled" aria-hidden="true">${[0, 1, 2, 3, 4].map(i => `<li class="dr-av" style="--i:${i}"><span class="dr-av-b"></span></li>`).join("")}</ul>
        <p class="dr-who-note"><a href="${signIn}">Sign in</a> to see who's going. Names are only shown to signed-in parents.</p>`;
      return;
    }
    try {
      const r = await B.call("whoIsGoing", { camp_id: campId });
      if (!r.booked) { host.innerHTML = `<p class="dr-who-note">No one has booked online yet.</p>`; return; }
      const hidden = r.booked - r.listed.length, names = shuffled(), shown = Math.min(hidden, 3), rest = hidden - shown;
      const items = r.listed.map((x, i) => tip("", esc(initials(x.name)),
        `<b>${esc(x.name)}</b><span>${esc(x.club || "")}${x.rig ? ` · ILCA ${esc(x.rig)}` : ""}</span>`, i));
      for (let k = 0; k < shown; k++) items.push(tip("is-mystery", `<i class="bk-myst-q">?</i>`,
        `<b>Mystery sailor <i class="bk-myst-q">?</i></b><span>Could be <em class="bk-myst-name">${esc(names[k])}</em>…</span>`, items.length));
      if (rest > 0) items.push(tip("is-more", `+${rest}`, `<b>+ ${rest} more</b><span>mystery sailor${rest > 1 ? "s" : ""}</span>`, items.length));
      host.innerHTML = `<ul class="dr-avs">${items.join("")}</ul><p class="dr-who-note">${r.booked} sailor${r.booked === 1 ? "" : "s"} booked · ${fine ? "hover over" : "tap"} a face</p>`;
      host.querySelectorAll(".dr-av").forEach(li => li.addEventListener("pointermove", e => {
        const b = li.getBoundingClientRect(); li.style.setProperty("--tr", `${((e.clientX - b.left) / b.width - .5) * 24}deg`);
      }));
      const els = [...host.querySelectorAll(".bk-myst-name")];
      if (els.length && !calm) {
        let pool = shuffled(), p = 0, turn = 0;
        const t = setInterval(() => {
          if (!els[0].isConnected) return clearInterval(t);
          const el = els[turn++ % els.length]; el.classList.add("is-out");
          setTimeout(() => { if (p >= pool.length) { pool = shuffled(); p = 0; } el.textContent = pool[p++]; el.classList.remove("is-out"); }, 260);
        }, 1800);
      }
    } catch (e) { host.innerHTML = `<p class="dr-who-note">${esc(e.message)}</p>`; }
  }

  /* ---------- start ---------- */
  (async () => {
    who();
    try { data = await (await fetch(base + "data.json", { cache: "no-cache" })).json(); } catch (e) { sec.hidden = true; return; }
    if (!data.days || !data.days.length) { sec.hidden = true; return; }
    sec.hidden = false;
    const last = data.days[data.days.length - 1];
    if (cta) { cta.hidden = false; cta.querySelector("small").textContent = `${last.short} is up`; }
    const saved = (() => { try { return localStorage.getItem(KEY); } catch (e) { return ""; } })();
    if (saved && await tryKey(b64(saved))) return unlocked();
    const lock = locked();
    if (B && B.token) {
      lock.msg.textContent = "Signed in: checking your booking…";
      try {
        const r = await B.call("campNotes", { camp_id: campId });
        if (r && r.password && await tryKey(await derive(r.password))) return reveal();
        lock.msg.textContent = "You're signed in, but this camp's reports aren't linked to accounts yet. Use the camp password.";
      } catch (e) {
        lock.msg.textContent = e.code === "NOT_BOOKED"
          ? `You're signed in${B.email ? ` as ${B.email}` : ""}, but there's no booking for this camp on that account. Use the camp password.`
          : e.code === "AUTH" ? "Your sign-in has expired. Sign in again, or use the camp password."
          : "Couldn't check your booking just now. Use the camp password.";
      }
    }
  })();
})();
