/* Camp Reports on a camp page: password-locked notes + photos per date (built by tools/recap/camp_notes.py into
   <camp>/report/). data.json holds public counts and the sealed notes; photos are sealed .bin files.
   Unlocks with the camp password (typed, or remembered on this device), or for a signed-in parent with a booking on
   this camp / a coach (Apps Script campNotes). James, 20 Dec 2026: Instagram-style highlights, holographic 3D tilt
   cards that zoom open, photo card fan, one password box with a padlock button; sign in on the page itself.
   Also fills "Who's on the camp" for signed-in parents (whoIsGoing, same as the booking page). */
(() => {
  /* Who's on the camp is on EVERY camp page (James, 21 Dec); the Camp Reports section only once a camp has reports. */
  const whoHost = document.querySelector("[data-dr-who]");
  const sec = window.crypto?.subtle ? document.querySelector("[data-report]") : null;
  if (!sec && !whoHost) return;
  const base = sec?.dataset.report, slug = sec?.dataset.slug, campId = sec?.dataset.camp || whoHost?.dataset.camp;
  const body = sec?.querySelector("[data-dr-body]"), hl = sec?.querySelector("[data-dr-hl]"), cta = document.querySelector("[data-dr-cta]");
  const KEY = "bts-notes:" + slug, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const B = window.BTSBook;
  const SIGNIN = `<button type="button" class="dr-link" data-signin>Sign in</button>`;
  const LOCK_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
  const X_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
  const DL_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g class="dr-dl-arrow"><path d="M12 4v11"/><path d="M7 10.5l5 5 5-5"/></g><path class="dr-dl-tray" d="M5 19.5h14"/><path class="dr-dl-ok" pathLength="1" d="M6 12.5l4.2 4.2L18.5 8"/></svg>`;
  const AA = () => `<button class="dr-x dr-aa" type="button" aria-pressed="${document.documentElement.classList.contains("easy")}" aria-label="Dyslexia mode" title="Dyslexia mode" data-easy><i>Aa</i><span>Dyslexia mode</span></button>`;  // easy.js
  const dlBtn = label => `<button class="dr-x dr-dl" type="button" aria-label="${label}" title="Download">${DL_SVG}</button>`;
  let blobs = {};
  let data, key, notes, pics = {}, lockMsg = null, storyClose = null, popClose = null, galClose = null;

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
  // Patchy signal (22 Dec): a photo that fails is tried up to 4 more times, and is not remembered as failed
  // Public camp photos (James, 24 Dec): plain .jpg files, no password; only the written reports are sealed
  const load = (id, left = 4) => fetch(base + "p/" + id + (data.open ? ".jpg" : ".bin")).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then(a => (data.open ? a : open(key, new Uint8Array(a))))
    .catch(e => { if (!left) throw e; return wait(500 * 2 ** (4 - left) * (1 + Math.random())).then(() => load(id, left - 1)); });
  const img = id => pics[id] || (pics[id] = load(id).then(d => URL.createObjectURL(blobs[id] = new Blob([d], { type: "image/jpeg" })))
    .catch(e => { delete pics[id]; throw e; }));
  const paint = (el, id) => img(id).then(u => { el.style.backgroundImage = `url(${u})`; el.classList.add("is-in"); }).catch(() => {});
  /* Download the full-size photo (James, 22 Dec). Phones open the share sheet, where "Save Image" puts it in Photos;
     computers save the file. The arrow drops into the tray, then turns into a tick. */
  async function save(btn, id, iso, n) {
    if (btn.classList.contains("is-busy")) return;
    btn.classList.remove("is-ok"); btn.classList.add("is-busy");
    let ok = false;
    try {
      const url = await img(id), name = `${slug}-${iso.slice(5)}-${n}.jpg`;
      const file = new File([blobs[id]], name, { type: "image/jpeg" });
      const viaLink = () => { const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); ok = true; };
      if (!fine && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] }).then(() => { ok = true; }, e => { if (e.name !== "AbortError") viaLink(); });
      } else viaLink();
    } catch (e) { shake(btn); }
    btn.classList.remove("is-busy");
    if (!ok) return;
    btn.classList.add("is-ok");
    setTimeout(() => btn.classList.remove("is-ok"), 1800);
  }
  // every photo of a day; a separate main photo (hero file) comes first
  const allOf = d => (d.hero && !d.photos.some(p => p.id === d.hero) ? [{ id: d.hero }, ...d.photos] : d.photos);
  // the days that can be shown: all of them once unlocked; before that, a public camp's photos without the written report
  const daysNow = () => (notes ? notes.days : data.open ? data.days.map(d => ({ date: d.date, hero: d.main, photos: d.pics, html: "", locked: !!d.cards })) : []);
  const priv = iso => daysNow().find(x => x.date === iso);

  /* ---------- highlights (Instagram-style circles, one per date with photos) ---------- */
  function highlights() {
    hl.innerHTML = data.days.filter(d => d.photos || d.hero).map((d, i) => {
      const p = priv(d.date);
      return `<button class="dr-hl-i" type="button" data-hl="${d.date}" style="--i:${i}" aria-label="${p ? `Photos from ${esc(d.long)}` : "Locked: enter the camp password"}">
        <span class="dr-hl-ring"><i${p && p.hero ? ` data-av="${p.hero}"` : ""}>${p ? "" : LOCK_SVG}</i></span><span>${esc(d.short.replace(/^\w+ /, ""))}</span></button>`;
    }).join("");
    hl.querySelectorAll("[data-av]").forEach(el => paint(el, el.dataset.av));
    hl.querySelectorAll("[data-hl]").forEach(b => b.addEventListener("click", () => notes || data.open ? story(b.dataset.hl, null, b.querySelector(".dr-hl-ring")) : askPassword(b)));
  }

  /* ---------- locked: the cards stay clear (James, 20 Dec: don't obscure so much); tapping one, or a highlight,
     pops up the password box. Typed as plain text (it's a shared camp password, easier to get right). ---------- */
  const PAD = `<svg viewBox="0 0 48 48" width="28" height="28" aria-hidden="true"><path class="dr-shackle" d="M15 22v-6a9 9 0 0 1 18 0v6" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/><rect x="9" y="21" width="30" height="22" rx="5" fill="currentColor"/><circle cx="24" cy="31" r="3.4" fill="var(--pad-hole, #2463eb)"/></svg>`;
  function locked() {
    highlights();
    body.innerHTML = `
      <div class="dr-days${data.open ? "" : " is-locked"}">${data.days.slice().reverse().map(dayCard).join("")}</div>
      ${data.open ? allBtn() : ""}
      <p class="dr-lockline">${LOCK_SVG}<span>${data.open ? "The written reports are for" : "Locked for"} the camp's sailors and parents · <button type="button" class="dr-link" data-unlock>Enter the camp password</button></span></p>
      <p class="dr-msg dr-lockmsg" role="status" aria-live="polite"></p>`;
    lockMsg = body.querySelector(".dr-lockmsg");
    body.querySelectorAll(".dr-day").forEach(c => { tilt(c); c.addEventListener("click", () => (data.open ? openDay(c.dataset.day, c) : askPassword(c))); });
    body.querySelectorAll("[data-cover]").forEach(el => paint(el, el.dataset.cover));
    wireAll(); allPhotosLink();
    body.querySelector("[data-unlock]").addEventListener("click", e => askPassword(e.currentTarget));
    return { msg: lockMsg };
  }
  // every photo of the camp, one tap from the reports section
  const allBtn = () => { const n = data.days.reduce((t, d) => t + (d.photos || 0), 0); return n ? `<p class="dr-hint dr-allp"><button type="button" class="dr-all" data-all>${n === 1 ? "See the photo" : `See all ${n} photos`}</button></p>` : ""; };
  const lastPics = () => [...data.days].reverse().find(x => x.photos);
  const wireAll = () => body.querySelector("[data-all]")?.addEventListener("click", e => gallery(lastPics().date, e.currentTarget));
  function allPhotosLink() {   // #all-photos: the gallery button on the individual reports; closing it goes back there
    if (location.hash !== "#all-photos") return;
    sec.scrollIntoView();
    const d = lastPics(), back = /\/sailors\//.test(document.referrer);
    history.replaceState(null, "", "#camp-reports");
    if (d) gallery(d.date, body.querySelector("[data-day]"), () => back && history.back());
  }
  let pop;
  function askPassword(fromEl) {
    if (pop || key) return;
    pop = document.createElement("div");
    pop.className = "dr-pop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-modal", "true"); pop.setAttribute("aria-label", "Camp password");
    pop.innerHTML = `<form class="dr-lock" novalidate>
        <button class="dr-x dr-pop-x" type="button" aria-label="Close">${X_SVG}</button>
        <p class="dr-lock-h">Camp Reports</p>
        <label class="sr-only" for="dr-pw">Camp password</label>
        <div class="dr-row"><input id="dr-pw" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Camp password" required>
          <button class="dr-padbtn" type="submit" aria-label="Unlock the camp reports">${PAD}</button></div>
        <p class="dr-msg" role="status" aria-live="polite"></p>
        <p class="dr-alt">Password in the camp WhatsApp group${B && !B.token ? ` · Booked online? ${SIGNIN}` : ""}</p>
      </form>`;
    document.body.appendChild(pop);
    const f = pop.querySelector("form"), msg = f.querySelector(".dr-msg"), input = f.querySelector("input");
    const close = () => {
      if (!pop) return;
      const p = pop; pop = null; popClose = null; reopen = null;
      if (calm) return p.remove();
      p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" }).onfinish = () => p.remove();
      fromEl?.focus?.({ preventScroll: true });
    };
    pop.addEventListener("click", e => { if (e.target === pop) close(); });
    popClose = close;
    f.querySelector(".dr-pop-x").addEventListener("click", close);
    f.addEventListener("submit", async e => {
      e.preventDefault();
      if (!input.value.trim()) { shake(f); input.focus(); return; }
      msg.className = "dr-msg"; msg.textContent = "";
      if (await tryKey(await derive(input.value.trim()))) return reveal(f.querySelector(".dr-padbtn"));
      msg.className = "dr-msg is-bad"; msg.textContent = "That's not the camp password.";
      shake(f); input.select();
    });
    f.querySelector("[data-signin]")?.addEventListener("click", () => signInHere(f, () => { who(); viaAccount({ msg }); }));
    if (!calm) {
      pop.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
      const r = fromEl?.getBoundingClientRect(), fr = f.getBoundingClientRect();
      const dx = r ? r.left + r.width / 2 - (fr.left + fr.width / 2) : 0, dy = r ? r.top + r.height / 2 - (fr.top + fr.height / 2) : 30;
      f.animate([{ transform: `translate(${dx}px, ${dy}px) scale(.3)`, opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 520, easing: "cubic-bezier(.34,1.3,.64,1)" });
    }
    input.focus({ preventScroll: true });
  }

  /* Sign in right here (email -> 6-digit code), without leaving the camp page (James, 20 Dec). Draws into host,
     puts host's old contents back when done or cancelled. */
  function signInHere(host, done) {
    const kids = [...host.children], box = document.createElement("div");
    box.className = "dr-si";
    kids.forEach(k => { k.style.display = "none"; });
    host.appendChild(box);
    const back = () => { box.remove(); kids.forEach(k => { k.style.display = ""; }); };
    const form = (inner, onSubmit) => {
      box.innerHTML = `${inner}<p class="dr-msg" role="status" aria-live="polite"></p>
        <p class="dr-alt"><button type="button" class="dr-link" data-cancel>Cancel</button></p>`;
      const msg = box.querySelector(".dr-msg"), input = box.querySelector("input"), btn = box.querySelector(".dr-sib");
      box.querySelector("[data-cancel]").addEventListener("click", back);
      const go = async () => {
        if (!input.value.trim()) { shake(box); input.focus(); return; }
        btn.disabled = true; msg.className = "dr-msg"; msg.textContent = "";
        try { await onSubmit(input.value.trim()); }
        catch (e) { msg.className = "dr-msg is-bad"; msg.textContent = e.message || "Something went wrong. Try again."; shake(box); }
        finally { btn.disabled = false; }
      };
      btn.addEventListener("click", go);
      input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); go(); } });
      input.focus();
      return { input, msg };
    };
    const step1 = () => form(`<p class="dr-si-h">Sign in with the email you booked with. We'll email you a code.</p>
        <div class="dr-row"><input type="email" autocomplete="email" inputmode="email" placeholder="Email address" value="${esc(B.email || "")}">
        <button type="button" class="dr-sib">Send code</button></div>`,
      async email => { await B.requestCode(email, box); step2(email); });
    const step2 = email => {
      const { input } = form(`<p class="dr-si-h">${B.mode === "mock" ? "Test mode: the code is <b>123456</b>." : `Code sent to <b>${esc(email)}</b>. Check spam if it's not there in a minute.`}</p>
        <div class="dr-row"><input class="dr-code" autocomplete="one-time-code" inputmode="numeric" maxlength="7" placeholder="6-digit code">
        <button type="button" class="dr-sib">Sign in</button></div>`,
        async code => { await B.verifyCode(email, code); back(); done(); });
      input.addEventListener("input", () => { if (input.value.replace(/\D/g, "").length === 6) input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); });
    };
    step1();
  }
  function shake(el) {
    if (calm) return;
    el.animate([0, -12, 11, -8, 6, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 440, easing: "ease-out" });
    navigator.vibrate?.(60);
  }
  /* Unlock (James, 20 Dec): the padlock opens and turns green, then the unlocked reports wash in from the padlock
     through a soft-edged circle (no rings: he wanted it seamless). */
  async function reveal(btn) {
    const f = pop && pop.querySelector(".dr-lock");
    let at = null;
    if (!calm) {
      const r = (btn || hl).getBoundingClientRect();
      at = btn ? [r.left + r.width / 2, r.top + r.height / 2] : [innerWidth / 2, Math.max(80, Math.min(innerHeight - 80, r.top + 40))];
      if (f) { f.classList.add("is-ok"); navigator.vibrate?.([30, 40, 30]); await wait(420); }
    }
    if (pop) { const p = pop; pop = null; popClose = null; calm ? p.remove() : (p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, fill: "forwards" }).onfinish = () => p.remove()); }
    lockMsg = null;
    if (reopen && panel) { panel.remove(); panel = null; document.documentElement.classList.remove("dr-lockscroll"); }
    unlocked(true, at);
  }

  /* ---------- cards ---------- */
  function dayCard(d, i) {
    const p = priv(d.date), [wd, dd, mon] = d.short.split(" ");
    const meta = [d.cards ? `${d.cards} key points` : "", d.photos ? `${d.photos} photo${d.photos === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
    return `<button class="dr-day" type="button" data-day="${d.date}" style="--n:${i}" aria-label="${esc(d.long)}${notes ? "" : p ? ": photos" : ": locked, enter the camp password"}">
      <span class="dr-cover"${p && p.hero ? ` data-cover="${p.hero}"` : ""}></span><span class="dr-holo"></span><span class="dr-glare"></span>
      <span class="dr-num"><small>${esc(wd)}</small>${esc(dd)}<em>${esc(mon)}</em></span>
      <span class="dr-txt"><b>${d.cards ? "Camp Report" : "Photos"}</b><small>${meta}</small></span>
      <span class="dr-go" aria-hidden="true">${notes ? "Open →" : p ? "Photos →" : LOCK_SVG}</span></button>`;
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

  /* Sparkler round the individual reports card (James, 30 Dec 2026). A burning tip sits on the card's edge, throws sparks and leaves the
     edge glowing behind it. Mouse over the card: it burns brighter and chases the mouse round the rim. Otherwise (and on phones) it walks
     slowly round by itself. Stops when off screen; reduced motion gets a still gold edge (report.css). */
  function sparkler(lit) {
    if (calm) return;
    const PAD = 70, MAX = 320, card = lit.firstElementChild, cv = document.createElement("canvas"), g = cv.getContext("2d");
    cv.className = "dr-spark"; cv.setAttribute("aria-hidden", "true"); lit.appendChild(cv);
    let w = 0, h = 0, pts = [], L = 1, heat, at = 0, v = 0, dir = 1, power = 0, over = false, mouse = null, seen = false, raf = 0, last = 0, due = 0;
    const sparks = [], rnd = (a, b) => a + Math.random() * (b - a);
    const wrap = d => ((d % L) + L) % L, near = d => { d = wrap(d); return d > L / 2 ? d - L : d; };   // near: the short way round
    const spot = d => pts[Math.floor(wrap(d) / L * pts.length) % pts.length];
    function size() {
      w = card.offsetWidth; h = card.offsetHeight; if (!w || !h) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      cv.width = (w + PAD * 2) * dpr; cv.height = (h + PAD * 2) * dpr; g.setTransform(dpr, 0, 0, dpr, PAD * dpr, PAD * dpr);
      const r = parseFloat(getComputedStyle(card).borderRadius) || 0, p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`);
      const was = at / L; L = p.getTotalLength(); at = was * L;
      const n = Math.round(L / 4);
      pts = Array.from({ length: n }, (_, i) => { const q = p.getPointAtLength(i * L / n); return { x: q.x, y: q.y, a: Math.atan2(q.y - h / 2, q.x - w / 2) }; });
      heat = new Float32Array(n);
    }
    // the point of the edge the mouse is pointing at, seen from the middle of the card (no jumps when it crosses a diagonal)
    function aim() {
      const x = mouse.x - w / 2, y = mouse.y - h / 2; if (Math.hypot(x, y) < 14) return at;
      const a = Math.atan2(y, x); let best = 0, gap = 9;
      pts.forEach((p, i) => { const d = Math.abs(Math.atan2(Math.sin(p.a - a), Math.cos(p.a - a))); if (d < gap) { gap = d; best = i; } });
      return best * L / pts.length;
    }
    function spark(x, y, a, speed, life, fork) { if (sparks.length < MAX) sparks.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, t: 0, life, fork }); }
    function frame(now) {
      raf = 0; if (!cv.isConnected || !seen) { last = 0; return; }
      const dt = Math.min(.04, (now - (last || now - 16)) / 1000), from = at; last = now;
      power += ((over ? 1 : .3) - power) * (1 - Math.exp(-dt * (over ? 9 : 2.5)));
      if (over && mouse) { v += (near(aim() - at) * 120 - v * 17) * dt; if (Math.abs(v) > 30) dir = Math.sign(v); }
      else v += (dir * 80 - v) * (1 - Math.exp(-dt * 3));
      at = wrap(at + v * dt);
      const moved = near(at - from), n = pts.length, steps = Math.max(1, Math.ceil(Math.abs(moved) / L * n));
      for (let i = 0; i < n; i++) heat[i] *= Math.exp(-dt * 1.5);
      for (let i = 0; i <= steps; i++) heat[Math.floor(wrap(from + moved * i / steps) / L * n) % n] = 1;
      // new sparks: every direction like a real sparkler, thrown a little outwards and off the back of the movement
      due += dt * (35 + 300 * power);
      for (; due >= 1; due--) {
        const p = spot(from + moved * Math.random());
        spark(p.x, p.y, Math.random() < .6 ? p.a + rnd(-1.5, 1.5) : rnd(0, 6.283), rnd(60, 190 + 190 * power), rnd(.14, .3 + .22 * power), Math.random() < .16 + .16 * power);
      }
      for (let i = sparks.length; i--;) {
        const s = sparks[i], k = Math.exp(-dt * 3.2);
        s.t += dt; s.vx *= k; s.vy = s.vy * k + 190 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.t < s.life) continue;
        sparks[i] = sparks[sparks.length - 1]; sparks.pop();
        if (s.fork) { const a = rnd(0, 6.283); for (let j = 0; j < 5; j++) spark(s.x, s.y, a + j * 1.257, rnd(60, 120), rnd(.09, .17), false); }   // the little stars at the ends
      }
      draw(); raf = requestAnimationFrame(frame);
    }
    function draw() {
      const n = pts.length, tip = spot(at);
      g.clearRect(-PAD, -PAD, w + PAD * 2, h + PAD * 2); g.globalCompositeOperation = "lighter"; g.lineCap = "butt";   // butt: round ends overlap and show as dots
      // the hot edge, cooling from gold to deep orange
      for (const [wide, a] of [[7, .16], [2.2, .95]]) {
        g.lineWidth = wide;
        for (let i = 0; i < n; i++) {
          const q = heat[i]; if (q < .03) continue;
          const b = pts[(i + 1) % n]; g.strokeStyle = `rgba(255,${Math.round(90 + 130 * q)},${Math.round(20 + 130 * q * q)},${(q * a).toFixed(3)})`;
          g.beginPath(); g.moveTo(pts[i].x, pts[i].y); g.lineTo(b.x, b.y); g.stroke();
        }
      }
      g.lineCap = "round";
      // sparks, drawn in three batches: white hot, gold, orange
      [["#fffbe8", 1.7], ["#ffcf5c", 1.35], ["#ff8f2e", 1]].forEach(([c, wide], b) => {
        g.strokeStyle = c; g.lineWidth = wide; g.beginPath();
        sparks.forEach(s => { if (Math.min(2, Math.floor(s.t / s.life * 3)) === b) { g.moveTo(s.x, s.y); g.lineTo(s.x - s.vx * .045, s.y - s.vy * .045); } });
        g.stroke();
      });
      // the burning tip, flickering, and the light it throws on the card
      const R = (34 + 34 * power) * rnd(.9, 1.08), glow = g.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, R);
      glow.addColorStop(0, "rgba(255,250,230,.95)"); glow.addColorStop(.09, "rgba(255,226,150,.75)"); glow.addColorStop(.3, "rgba(255,170,60,.22)"); glow.addColorStop(1, "rgba(255,130,30,0)");
      g.fillStyle = glow; g.beginPath(); g.arc(tip.x, tip.y, R, 0, 6.283); g.fill();
    }
    const run = () => { if (!raf && seen && w) raf = requestAnimationFrame(frame); };
    const place = e => { const r = lit.getBoundingClientRect(); mouse = { x: e.clientX - r.left, y: e.clientY - r.top }; };
    lit.addEventListener("pointerenter", e => {
      place(e); over = true; const p = spot(at); if (p) for (let i = 0; i < 40; i++) spark(p.x, p.y, rnd(0, 6.283), rnd(120, 420), rnd(.2, .5), i % 3 === 0);   // it catches
    });
    lit.addEventListener("pointermove", place);
    ["pointerleave", "pointercancel"].forEach(t => lit.addEventListener(t, () => { over = false; mouse = null; }));
    card.addEventListener("focus", () => { if (card.matches(":focus-visible")) over = true; });
    card.addEventListener("blur", () => { over = !!mouse; });
    size(); new ResizeObserver(() => { size(); run(); }).observe(card);
    new IntersectionObserver(es => { seen = es[es.length - 1].isIntersecting; run(); }).observe(lit);
  }

  /* ---------- unlocked ---------- */
  function unlocked(fresh, at) {
    highlights();
    // Private report per sailor (24 Dec): the link carries the key, the page asks for the sailor's own password
    const own = notes.sailors ? `<div class="dr-lit"${/christmas/.test(slug) ? ' data-lights="card"' : " data-sparkler"}><a class="dr-day dr-mine" href="sailors/#k=${esc(notes.sailors)}">
      <span class="dr-cover"${notes.lead ? ` data-cover="${notes.lead}"` : ""}></span>
      <span class="dr-num">Individual<br>reports</span>
      <span class="dr-txt"><small>Open yours with your own passcode</small></span><span class="dr-go" aria-hidden="true">Open →</span></a></div>` : "";
    body.innerHTML = `<div class="dr-days">${own}${data.days.slice().reverse().map(dayCard).join("")}</div>${allBtn()}`;  // unlocked: every photo can be shown (James, 29 Dec)
    wireAll();
    body.querySelectorAll("[data-cover]").forEach(el => paint(el, el.dataset.cover));
    body.querySelectorAll("[data-day]").forEach(c => { tilt(c); c.addEventListener("click", () => openDay(c.dataset.day, c)); });
    const fizz = body.querySelector("[data-sparkler]");
    if (fizz) sparkler(fizz);   // every camp but Christmas, which has its lights
    const lit = body.querySelector("[data-lights]");
    if (lit) {
      window.BTSLights?.(lit);   // camps.js; if it isn't here yet it lights this up itself when it starts
      lit.firstElementChild.addEventListener("click", () => { try { sessionStorage.removeItem("bts-sailors:" + slug); } catch (e) { /* private mode */ } });  // always asks whose report (families with two sailors)
    }
    if (fresh && !calm) {
      body.querySelectorAll(".dr-day").forEach(c => c.classList.add("is-flash"));
      hl.querySelectorAll(".dr-hl-i").forEach((b, i) => b.animate([{ transform: "scale(.5)", opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 500, delay: 80 * i, easing: "cubic-bezier(.34,1.56,.64,1)", fill: "backwards" }));
    }
    if (at) [hl, body].forEach(el => {
      const r = el.getBoundingClientRect(), x = at[0] - r.left, y = at[1] - r.top;
      const R = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)) + 160;
      el.style.setProperty("--rvx", x + "px"); el.style.setProperty("--rvy", y + "px");
      el.classList.add("dr-reveal");
      el.animate([{ "--rv": "0px" }, { "--rv": R + "px" }], { duration: 1200, easing: "cubic-bezier(.3,.55,.25,1)", fill: "forwards" })
        .onfinish = a => { el.classList.remove("dr-reveal"); a.target.cancel(); };
    });
    if (location.hash === "#camp-reports" && !at) sec.scrollIntoView();
    allPhotosLink();
    if (reopen) { const iso = reopen; reopen = null; openDay(iso, body.querySelector(`[data-day="${iso}"]`)); }  // the password was typed inside a day
  }

  /* ---------- a date zooms open out of its card ---------- */
  let panel, from, reopen = null;
  /* Photo fan: the mouse slides it so the far photos can be reached; off the photos it springs back to the centre (James, 20 Dec).
     The whole fan moves (each card keeps its own spread transition); the photo nearest the middle of the screen sits on top. */
  /* Photos load from the middle outwards. Phones fetch only the ones near the middle of the screen, and the rest as they swipe
     (22 Dec: 60+ photos in a day). The strip uses the small copies ("12s.bin"); the story view opens the full size. */
  function near(fan, c) {
    [...fan.querySelectorAll("i[data-ph]:not([data-on])")].map(el => [Math.abs(el.parentNode.dataset.i - c), el])
      .filter(a => fine || a[0] <= 7).sort((a, b) => a[0] - b[0]).forEach(([, el]) => { el.dataset.on = 1; paint(el, el.dataset.ph + "s"); });
  }
  const BIG = 7;  // the most photos a day's fan shows; more than this: five as a taster and a button to the gallery (James, 22 Dec)
  function slideFan(wrap, fan, k, at) {
    const cards = [...fan.querySelectorAll(".dr-fc")], mid = (k - 1) / 2;
    let x = 0, v = 0, goal = 0, pull = .09, damp = .78, raf = 0, top = null;
    const step = () => innerWidth <= 700 ? innerWidth * .24 : Math.min(innerWidth * .15, 120);
    let last = 0;
    const tick = now => {
      // fixed 60 Hz steps, so a 120 Hz screen springs at the same speed
      for (let n = Math.min(4, Math.max(1, Math.round((now - (last || now - 16.7)) / 16.7))); n--;) { v = (v + (goal - x) * pull) * damp; x += v; }
      last = now;
      if (calm || (Math.abs(goal - x) < .3 && Math.abs(v) < .3)) { x = goal; v = 0; raf = 0; last = 0; } else raf = requestAnimationFrame(tick);
      fan.style.transform = x ? `translateX(${x.toFixed(1)}px)` : "";
      const c = Math.max(0, Math.min(k - 1, Math.round(mid - x / step())));
      if (c !== top) { top = c; near(fan, c); if (at) at.textContent = `${c + 1} of ${k}`; cards.forEach((b, i) => b.style.setProperty("--z", k - Math.abs(i - c) * 2)); }
    };
    const go = g => { goal = g; if (!raf) raf = requestAnimationFrame(tick); };
    const max = () => !fine ? mid * step() : Math.max(0, mid * step() - (wrap.clientWidth / 2 - cards[0].offsetWidth / 2 - 16));
    /* phones (James, 20 Dec): the fan is laid out wide and a sideways swipe slides it, with a little fling;
       past either end it stretches and springs back. Up/down still scrolls the page; a tap still opens the story. */
    let sx = null, sy = 0, x0 = 0, dragged = false, lx = 0, lt = 0, vel = 0;
    if (!fine) wrap.classList.add("is-spread");
    tick(performance.now());
    fan.addEventListener("focusin", e => {   // Tab through the photos: the strip follows
      const b = e.target.closest(".dr-fc"), m = max();
      if (b && b.matches(":focus-visible")) go(Math.max(-m, Math.min(m, (mid - b.dataset.i) * step())));
    });
    wrap.addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse") return;
      sx = lx = e.clientX; sy = e.clientY; x0 = x; lt = e.timeStamp; vel = 0; dragged = false;
    });
    wrap.addEventListener("pointermove", e => {
      if (e.pointerType === "mouse" || sx === null) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragged) {
        if (Math.abs(dx) < 8) return;
        if (Math.abs(dy) > Math.abs(dx)) { sx = null; return; }
        dragged = true; cancelAnimationFrame(raf); raf = 0; v = 0; last = 0;
      }
      const m = max(); let nx = x0 + dx;
      if (nx > m) nx = m + (nx - m) / 3; else if (nx < -m) nx = -m + (nx + m) / 3;
      vel = (e.clientX - lx) / Math.max(1, e.timeStamp - lt); lx = e.clientX; lt = e.timeStamp;
      x = goal = nx; v = 0; tick(performance.now());
    });
    const lift = e => {
      if (e.pointerType === "mouse" || sx === null) return;
      sx = null;
      if (!dragged) return;
      const m = max(); pull = .03; damp = .82;
      go(Math.max(-m, Math.min(m, x + vel * 260)));
    };
    wrap.addEventListener("pointerup", lift); wrap.addEventListener("pointercancel", lift);
    wrap.addEventListener("click", e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
    wrap.addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse") return;
      wrap.classList.add("is-spread");
      const r = wrap.getBoundingClientRect(), f = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - .5) * 2.4));
      pull = .04; damp = .8; go(-f * max());
    });
    wrap.addEventListener("pointerleave", e => { if (e.pointerType !== "mouse") return; wrap.classList.remove("is-spread"); pull = .017; damp = .83; go(0); });  // ~1 s glide home, soft ~3% overshoot (James: smoother, 20 Dec)
  }

  function openDay(iso, card) {
    const d = priv(iso), pub = data.days.find(x => x.date === iso); if (!d) return;
    from = card;
    panel = document.createElement("div");
    panel.className = "dr-open"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", pub.long);
    const all = allOf(d).length, big = d.photos.length > BIG;
    const picks = big ? [0, 1, 2, 3, 4].map(n => Math.round(n * (d.photos.length - 1) / 4)) : d.photos.map((p, i) => i);  // big days: five spread across the day
    const k = picks.length, mid = (k - 1) / 2;
    const tilt1 = Math.min(.2, .5 / (mid || 1)).toFixed(3);  // nearly in line: the end photos lean about 5 degrees (James, 22 Dec)
    panel.innerHTML = `<header class="dr-oh"><div class="dr-oh-in"><div><span>${d.html ? "Camp Report" : "Photos"}</span><h3>${esc(pub.long)}</h3></div>
        <div class="dr-oh-b">${d.html ? AA() : ""}${d.pdf && window.BTSPdf ? BTSPdf.small() : ""}<button class="dr-x" type="button" aria-label="Close" data-close>${X_SVG}</button></div></div></header>
      ${k || d.hero ? `<div class="dr-fanwrap">${d.hero ? `<i class="dr-herobg" data-ph="${d.hero}"></i>${dlBtn("Download the main photo")}` : ""}<div class="dr-fan" style="--k:${k};--t:${tilt1}">${picks.map((n, i) => { const p = d.photos[n]; return `<button class="dr-fc" type="button" data-i="${i}" style="--o:${(i - mid).toFixed(2)};--z:${k - Math.round(Math.abs(i - mid) * 2)};aspect-ratio:${p.w}/${p.h}" aria-label="${big ? `See all ${all} photos` : `Photo ${i + 1} of ${k}`}"><i data-ph="${p.id}"></i></button>`; }).join("")}</div></div>
        ${big ? `<p class="dr-hint"><button type="button" class="dr-all">See all ${all} photos</button></p>` : k ? `<p class="dr-hint"><span data-at></span>${k > 1 ? ` · ${fine ? "Hover to spread" : "Swipe for more"}` : ""} · ${fine ? "click" : "tap"} to open</p>` : ""}` : ""}
      <div class="dr-sheet">${d.html ? `<div class="rc">${d.html}</div>${d.pdf && window.BTSPdf ? `<p class="dr-end">${BTSPdf.button("dr-pdf-go")}</p>` : ""}` : d.locked ? `<div class="dr-none dr-ask"><p>The written report for this day is for the camp's sailors and parents.</p><button type="button" class="btn btn-accent" data-ask>Enter the camp password</button></div>`
        : `<p class="dr-none">No written report for this day, just photos.</p>`}</div>`;
    panel.querySelector("[data-ask]")?.addEventListener("click", e => { reopen = iso; askPassword(e.currentTarget); });
    window.BTSTables?.(panel);   // easy.js
    if (d.pdf) window.BTSPdf?.wire(panel, { name: `${document.querySelector("h1")?.textContent.trim() || "Camp"} report ${pub.short}`, ids: d.pdf,   // Save as PDF (30 Dec): pdf.js
      load: async id => { const r = await fetch(`${base}pdf/${id}.bin`); if (!r.ok) throw new Error(r.status); return open(key, new Uint8Array(await r.arrayBuffer())); } });
    document.body.appendChild(panel);
    document.documentElement.classList.add("dr-lockscroll");
    const bg = panel.querySelector(".dr-herobg"); if (bg) paint(bg, bg.dataset.ph);
    if (k) near(panel.querySelector(".dr-fan"), Math.round(mid));
    const at = panel.querySelector("[data-at]"); if (at) at.textContent = k > 1 ? "" : "1 photo";
    panel.querySelectorAll(".dr-fc").forEach(b => b.addEventListener("click", () => (big ? gallery(iso, b) : story(iso, d.photos[+b.dataset.i].id, b))));
    panel.querySelector(".dr-all")?.addEventListener("click", e => gallery(iso, e.currentTarget));
    if (big) panel.querySelector(".dr-fanwrap").classList.add("is-spread");
    else if (k > 1) slideFan(panel.querySelector(".dr-fanwrap"), panel.querySelector(".dr-fan"), k, at);
    panel.querySelector("[data-close]").addEventListener("click", closeDay);
    panel.querySelector("[data-close]").focus({ preventScroll: true });
    panel.querySelector(".dr-dl")?.addEventListener("click", e => save(e.currentTarget, d.hero, iso, "main"));
    if (calm) return;
    const r = card.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    const clip = `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px round 16px)`;
    panel.animate([{ clipPath: clip }, { clipPath: "inset(0 0 0 0 round 0px)" }], { duration: 520, easing: "cubic-bezier(.16,1,.3,1)" });
    panel.querySelectorAll(".dr-fc").forEach((b, i) => b.animate([{ transform: "translate(-50%, 0) rotate(0deg) translateY(30px)", opacity: 0 }, {}],
      { duration: 600, delay: 260 + 30 * Math.min(20, Math.abs(i - mid)), easing: "cubic-bezier(.34,1.4,.64,1)", fill: "backwards" }));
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

  /* ---------- gallery: every photo of the camp in one grid, newest day first, opened at the day they came from.
     Tap one for the full size (James, 22 Dec) ---------- */
  function gallery(iso, fromEl, after) {
    if (galClose) return;
    document.documentElement.classList.add("dr-lockscroll");
    const days = [...daysNow()].reverse().map(d => ({ d, all: allOf(d), pub: data.days.find(x => x.date === d.date) })).filter(x => x.all.length);
    const n = days.reduce((t, x) => t + x.all.length, 0), camp = document.querySelector("h1")?.textContent.trim() || "Camp";
    const g = document.createElement("div");
    g.className = "dr-open dr-gal"; g.setAttribute("role", "dialog"); g.setAttribute("aria-modal", "true");
    g.setAttribute("aria-label", `${n} photos, ${camp}`);
    g.innerHTML = `<header class="dr-oh"><div class="dr-oh-in"><div><span>${esc(camp)}</span><h3>${n} photos</h3></div>
        <button class="dr-x" type="button" aria-label="${after ? "Close the photos" : "Back to the day"}">${X_SVG}</button></div>
        ${days.length > 1 ? `<nav class="dr-jump" aria-label="Go to a day">${days.map(x => `<button type="button" data-go="${x.d.date}">${esc(x.pub.short.replace(/ \w+$/, ""))}</button>`).join("")}</nav>` : ""}</header>
      <div class="dr-secs">${days.map(({ d, all, pub }) => `<section class="dr-sec" data-day="${d.date}"><h4>${esc(pub.long)} <small>${all.length} photo${all.length > 1 ? "s" : ""}</small></h4>
        <div class="dr-grid">${all.map((p, i) => `<div class="dr-gc"><button class="dr-gb" type="button" data-id="${p.id}" aria-label="${esc(pub.short)}, photo ${i + 1} of ${all.length}"><i data-ph="${p.id}"></i></button>${dlBtn(`Download photo ${i + 1}, ${esc(pub.short)}`)}</div>`).join("")}</div></section>`).join("")}</div>`;
    document.body.appendChild(g);
    const head = g.querySelector(".dr-oh"), secs = [...g.querySelectorAll(".dr-sec")], chips = [...g.querySelectorAll("[data-go]")];
    const topOf = s => s.offsetTop - head.offsetHeight;
    g.style.scrollPaddingTop = `${head.offsetHeight + 8}px`;
    g.scrollTop = topOf(secs.find(s => s.dataset.day === iso) || secs[0]);
    // the day being looked at is lit in the row of dates; at the very bottom that is the last one
    let going = null;
    const mark = () => {
      const end = g.scrollTop + g.clientHeight >= g.scrollHeight - 2;
      const now = going || (end && g.scrollTop > 0 ? secs[secs.length - 1] : secs.filter(s => topOf(s) <= g.scrollTop + g.clientHeight * .3).pop() || secs[0]).dataset.day;
      chips.forEach(c => (c.dataset.go === now ? c.setAttribute("aria-current", "true") : c.removeAttribute("aria-current")));
    };
    going = iso; mark();
    g.addEventListener("scroll", mark, { passive: true });
    ["wheel", "touchmove", "keydown"].forEach(t => g.addEventListener(t, () => { going = null; }, { passive: true }));
    chips.forEach(c => c.addEventListener("click", () => {
      going = c.dataset.go; mark();
      g.scrollTo({ top: topOf(secs.find(s => s.dataset.day === going)), behavior: calm ? "auto" : "smooth" });
    }));
    // small copies, fetched just before they scroll into view
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target); const el = e.target.querySelector("i"); paint(el, el.dataset.ph + "s");
    }), { root: g, rootMargin: "400px 0px" });
    days.forEach(({ d, all }, k) => secs[k].querySelectorAll(".dr-gc").forEach((c, i) => {
      io.observe(c);
      const b = c.querySelector(".dr-gb"), p = all[i];
      b.addEventListener("click", () => story(d.date, p.id, b, g));
      c.querySelector(".dr-dl").addEventListener("click", e => save(e.currentTarget, p.id, d.date, p.id === d.hero ? "main" : i + 1));
    }));
    lift(g);
    galClose = () => {
      galClose = null; io.disconnect();
      const done = () => { g.remove(); if (!panel) document.documentElement.classList.remove("dr-lockscroll"); fromEl.focus({ preventScroll: true }); after?.(); };
      if (calm) return done();
      g.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(24px)" }], { duration: 240, easing: "ease-in", fill: "forwards" }).onfinish = done;
    };
    g.querySelector(".dr-x").addEventListener("click", () => galClose?.());
    g.querySelector(".dr-x").focus({ preventScroll: true });
    if (!calm) g.animate([{ opacity: 0, transform: "translateY(40px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
  }

  /* The photo under the mouse (or keyboard focus) grows out of the grid while the rest dim. It grows away from the
     screen edges, waits a beat so a quick sweep across doesn't flicker, and swaps to the full-size photo once it's up. */
  function lift(g) {
    const grid = g.querySelector(".dr-secs"), head = g.querySelector(".dr-oh"), S = 1.6;
    let up = null, t1, t2;
    const drop = () => { clearTimeout(t1); clearTimeout(t2); up?.classList.remove("is-up"); up = null; grid.classList.remove("has-up"); };
    const raise = c => {
      if (up === c) return;
      clearTimeout(t2); up?.classList.remove("is-up"); up = c;
      const x = c.offsetLeft, y = c.offsetTop - g.scrollTop, w = c.offsetWidth, h = c.offsetHeight, m = 12;
      const part = (at, size, lo, hi) => {   // how far along the tile the growth is pinned: .5 = evenly both ways
        const extra = size * (S - 1), before = Math.max(0, Math.min(extra, at - lo)), after = Math.max(0, Math.min(extra, hi - at - size));
        return before < extra / 2 ? before / extra : after < extra / 2 ? 1 - after / extra : .5;
      };
      c.style.transformOrigin = `${100 * part(x, w, m, g.clientWidth - m)}% ${100 * part(y, h, head.offsetHeight + m, g.clientHeight - m)}%`;
      c.classList.add("is-up"); grid.classList.add("has-up");
      const el = c.querySelector("i"), id = c.querySelector(".dr-gb").dataset.id;
      if (!el.dataset.full) t2 = setTimeout(() => img(id).then(async u => {
        const im = new Image(); im.src = u; await im.decode();
        el.dataset.full = 1; el.style.backgroundImage = `url(${u})`;
      }).catch(() => {}), 260);
    };
    const over = e => {
      if (e.pointerType !== "mouse") return;
      const c = e.target.closest(".dr-gc");
      if (c && c === up) return clearTimeout(t1);
      clearTimeout(t1);
      t1 = setTimeout(() => (c ? raise(c) : drop()), c ? (up ? 40 : 90) : 140);
    };
    if (fine) {
      grid.addEventListener("pointerover", over);
      grid.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { clearTimeout(t1); t1 = setTimeout(drop, 120); } });
    }
    grid.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) raise(e.target.closest(".dr-gc")); });
    grid.addEventListener("focusout", e => { if (!grid.contains(e.relatedTarget) && e.target.closest(".dr-gc") === up && !up?.matches(":hover")) drop(); });
  }

  /* ---------- story viewer (tap-through, like Instagram) ----------
     Opened from the gallery (gal) it is a plain photo viewer: every day in the gallery's order, no timer, swipe or tap the sides to move.
     The photo floats over the dimmed gallery, growing out of its tile and shrinking back into it (James, 22 Dec). */
  const rectClip = (el, R) => {
    const r = el.getBoundingClientRect();
    return `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round ${R ?? Math.min(r.width, r.height) / 2}px)`;
  };
  const onScreen = el => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; };
  function story(iso, pid, fromEl, gal) {
    const seq = [];
    (gal ? [...daysNow()].reverse() : daysNow()).forEach(d => allOf(d).forEach((p, i, all) => seq.push({ d, p, i, n: all.length, pub: data.days.find(x => x.date === d.date) })));
    let at = Math.max(0, seq.findIndex(s => s.d.date === iso && (pid == null || s.p.id === pid))), timer, t0, left = 5000;
    const arrow = (c, label, path) => `<button class="dr-x dr-${c}" type="button" aria-label="${label}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg></button>`;
    const v = document.createElement("div");
    v.className = gal ? "dr-viewer is-still" : "dr-viewer"; v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true"); v.setAttribute("aria-label", "Photo story");
    v.innerHTML = `<div class="dr-bars"></div><div class="dr-vh"><b></b><span class="dr-vb">${dlBtn("Download this photo")}<button class="dr-x dr-vx" type="button" aria-label="Close">${X_SVG}</button></span></div>
      <img alt="">${gal ? arrow("prev", "Previous photo", "M15 5l-7 7 7 7") + arrow("next", "Next photo", "M9 5l7 7-7 7") : `<button class="dr-prev" type="button" aria-label="Previous photo"></button><button class="dr-next" type="button" aria-label="Next photo"></button>`}`;
    document.body.appendChild(v);
    document.documentElement.classList.add("dr-lockscroll");
    const bars = v.querySelector(".dr-bars"), im = v.querySelector("img"), head = v.querySelector(".dr-vh b");
    const R = fromEl && fromEl.matches(".dr-fc, .dr-gb") ? 12 : null;
    let closing = false;
    const close = () => {
      if (closing) return; closing = true; clearTimeout(timer); storyClose = null;
      if (gal) { gal.scrollTo({ top: gal.scrollTop, behavior: "instant" }); fromEl = tile(); fromEl.scrollIntoView({ block: "nearest" }); }  // back to the photo they got to
      const done = () => { v.remove(); gal?.querySelector(".is-out")?.classList.remove("is-out"); if (!panel && !galClose) document.documentElement.classList.remove("dr-lockscroll"); fromEl?.closest("button")?.focus({ preventScroll: true }); };
      if (gal) { v.classList.remove("is-open"); gal.classList.remove("is-viewing"); }
      if (calm) return done();
      if (gal) return fly(true).onfinish = done;
      if (!onScreen(fromEl)) return v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: "forwards" }).onfinish = done;
      v.animate([{ clipPath: "inset(0 0 0 0 round 0px)" }, { clipPath: rectClip(fromEl, R) }], { duration: 400, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" }).onfinish = done;
    };
    const tile = () => gal.querySelector(`[data-id="${seq[at].p.id}"]`);
    // the photo travels between its tile and the middle of the screen, cropped to the tile's shape at the tile end
    const fly = back => {
      const t = tile().getBoundingClientRect(), from = im.getBoundingClientRect();
      im.getAnimations().forEach(a => a.cancel());
      const b = im.getBoundingClientRect(), box = r => { const s = Math.max(r.width / b.width, r.height / b.height), x = Math.max(0, (b.width - r.width / s) / 2), y = Math.max(0, (b.height - r.height / s) / 2);
        return { transform: `translate(${r.left + r.width / 2 - b.left - b.width / 2}px, ${r.top + r.height / 2 - b.top - b.height / 2}px) scale(${s})`, clipPath: `inset(${y}px ${x}px round ${12 / s}px)` }; };
      return im.animate(back ? [box(from), box(t)] : [box(t), { transform: "none", clipPath: "inset(0px 0px round 14px)" }],
        back ? { duration: 340, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" } : { duration: 480, easing: "cubic-bezier(.2,1,.3,1)" });
    };
    let dir = 0;
    // gallery: the small copy shows at once and the full one replaces it; the last photo stays up until then
    function float(s) {
      let got = 0;
      const put = (u, q) => {
        if (seq[at] !== s || closing || q <= got) return;
        const first = !got; got = q;
        if (s.p.w) im.style.setProperty("--r", s.p.w / s.p.h);
        im.src = u;
        if (first && dir && !calm) im.animate([{ opacity: 0, transform: `translateX(${dir * 36}px)` }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,1,.3,1)" });
      };
      const t = tile(), bg = t.querySelector("i").style.backgroundImage.slice(5, -2);
      gal.querySelector(".is-out")?.classList.remove("is-out"); t.classList.add("is-out");
      if (dir) t.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });  // the gallery behind keeps up
      if (bg) put(bg, 1); else { img(s.p.id + "s").then(u => put(u, 1)).catch(() => {}); setTimeout(() => { if (!got && seq[at] === s) im.removeAttribute("src"); }, 200); }
      img(s.p.id).then(async u => { const f = new Image(); f.src = u; await f.decode(); put(u, 2); }).catch(() => {});
      v.querySelector(".dr-prev").disabled = at === 0; v.querySelector(".dr-next").disabled = at === seq.length - 1;
    }
    function show() {
      const s = seq[at], same = seq.filter(x => x.d === s.d);
      head.textContent = `${s.pub.short} · ${s.i + 1} of ${s.n}`;
      if (!gal) bars.innerHTML = same.map((x, i) => `<i class="${i < s.i ? "is-done" : i === s.i ? "is-now" : ""}"><b></b></i>`).join("");
      bars.style.gap = same.length > 30 ? "2px" : "";
      if (gal) float(s);
      else { im.removeAttribute("src"); img(s.p.id).then(u => { if (seq[at] === s) im.src = u; }).catch(() => {}); }
      if (seq[at + 1]) img(seq[at + 1].p.id).catch(() => {});  // next one ready before it is needed
      left = 5000; run();
    }
    function run() {
      if (gal) return;
      clearTimeout(timer); t0 = Date.now();
      const now = bars.querySelector(".is-now b");
      if (now && !calm) now.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 5000, fill: "forwards" }).currentTime = 5000 - left;
      timer = setTimeout(() => go(1), left);
    }
    const go = d => { if (closing || (gal && !seq[at + d])) return; dir = d; at += d; if (at < 0) at = 0; if (at >= seq.length) return close(); show(); };
    v.querySelector(".dr-next").addEventListener("click", () => go(1));
    v.querySelector(".dr-prev").addEventListener("click", () => go(-1));
    v.querySelector(".dr-vx").addEventListener("click", close);
    const dl = v.querySelector(".dr-dl");
    dl.addEventListener("click", () => {   // the story waits while the photo is saved
      const s = seq[at]; if (!gal) { clearTimeout(timer); left -= Date.now() - t0; bars.getAnimations({ subtree: true }).forEach(a => a.pause()); }
      save(dl, s.p.id, s.d.date, s.p.id === s.d.hero ? "main" : s.i + 1).then(() => { if (!closing && !gal && seq[at] === s) { left = Math.max(left, 1800); run(); } });
    });
    // hold to pause: only the progress bar stops. Never while closing, never on the X (that used to freeze the close zoom).
    const held = e => closing || e.target.closest(".dr-x");
    v.addEventListener("pointerdown", e => { if (held(e)) return; clearTimeout(timer); left -= Date.now() - t0; bars.getAnimations({ subtree: true }).forEach(a => a.pause()); });
    v.addEventListener("pointerup", e => { if (!held(e) && v.isConnected) run(); });
    v.addEventListener("keydown", e => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); });
    if (gal) {
      let sx = null, sy = 0, swiped = false;
      v.addEventListener("pointerdown", e => { sx = e.clientX; sy = e.clientY; swiped = false; });
      v.addEventListener("pointerup", e => {
        const dx = e.clientX - sx; if (sx === null) return; sx = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - sy)) { swiped = true; go(dx < 0 ? 1 : -1); }
      });
      v.addEventListener("click", e => { if (swiped) { swiped = false; e.stopPropagation(); } }, true);
      v.addEventListener("click", e => {   // on the photo: its sides move; around it: back to the gallery
        if (e.target === im) { const r = im.getBoundingClientRect(); go(e.clientX < r.left + r.width * .4 ? -1 : 1); } else if (e.target === v) close();
      });
      im.addEventListener("load", () => im.style.setProperty("--r", im.naturalWidth / im.naturalHeight));
    }
    storyClose = close;
    v.tabIndex = -1; v.focus();
    if (!calm && !gal && onScreen(fromEl)) v.animate([{ clipPath: rectClip(fromEl, R) }, { clipPath: "inset(0 0 0 0 round 0px)" }], { duration: 520, easing: "cubic-bezier(.16,1,.3,1)" });
    show();
    if (gal) { if (!calm) fly(); v.offsetWidth; v.classList.add("is-open"); gal.classList.add("is-viewing"); }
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
        <p class="dr-who-note">${B ? SIGNIN : "Sign in"} to see who's going. Names are only shown to signed-in parents.</p>`;
      host.querySelector("[data-signin]")?.addEventListener("click", () => signInHere(host, () => { who(); if (!key) viaAccount(lockMsg ? { msg: lockMsg } : null); }));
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
      host.innerHTML = `<ul class="dr-avs">${items.join("")}</ul><p class="dr-who-note"><span data-places></span>${fine ? "Hover over" : "Tap"} a face</p>`;
      B.camps().then(list => {   // same wording as the booking page: "3 places left", "Full · waitlist open"
        const c = list.find(x => x.camp_id === campId), t = c && B.fmt.placesText(c), el = host.querySelector("[data-places]");
        if (t && el) el.innerHTML = `<b>${esc(t)}</b> · `;
      }).catch(() => {});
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
    } catch (e) {   // a camp not in the Camps tab yet just has no one booked online
      host.innerHTML = `<p class="dr-who-note">${/not found/i.test(e.message) ? "No one has booked online yet." : esc(e.message)}</p>`;
    }
  }

  /* Signed in: Apps Script hands over the camp password if this account booked the camp (or is a coach). */
  // Silent (James, 20 Dec): it opens the reports if it can; otherwise no message, the password box does the job.
  async function viaAccount() {
    if (!B || !B.token || key || !data) return;
    try {
      const r = await B.call("campNotes", { camp_id: campId });
      if (r && r.password && await tryKey(await derive(r.password))) reveal();
    } catch (e) { /* not booked, signed out or offline: say nothing */ }
  }

  /* Esc closes whatever is on top, wherever focus is (James, 20 Dec): the story, then the password box, then the report. */
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const f = storyClose || popClose || galClose || (panel && closeDay);
    if (f) { e.preventDefault(); f(); }
  });

  /* ---------- start ---------- */
  (async () => {
    who();
    if (!sec) return;
    try { data = await (await fetch(base + "data.json", { cache: "no-cache" })).json(); } catch (e) { sec.hidden = true; sec.classList.add("is-off"); cta?.classList.add("is-off"); return; }
    if (!data.days || !data.days.length) { sec.hidden = true; sec.classList.add("is-off"); cta?.classList.add("is-off"); return; }
    sec.hidden = false;
    const last = data.days[data.days.length - 1];
    if (cta) {
      const n = data.days.length, pics = data.days.reduce((t, d) => t + (d.photos || 0), 0);
      const mini = data.days.slice(-3).map((d, i, a) => `<i style="--m:${i - (a.length - 1)}"><b>${d.date.slice(8).replace(/^0/, "")}</b></i>`).join("");
      cta.innerHTML = `<span class="dr-mini" aria-hidden="true">${mini}</span><span class="dr-cta-t">Camp Reports
        <small>${n === 1 ? "1 day" : `${n} days`}${pics ? ` · ${pics} photo${pics === 1 ? "" : "s"}` : ""} · latest ${esc(last.short)}</small></span>`;
      cta.hidden = false;
    }
    const saved = (() => { try { return localStorage.getItem(KEY); } catch (e) { return ""; } })();
    if (saved && await tryKey(b64(saved))) return unlocked();
    const lock = locked();
    if (B && B.token) viaAccount(lock);
  })();
})();
