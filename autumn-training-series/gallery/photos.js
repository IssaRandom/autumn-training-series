/* Camp photos (James, 24 Dec 2026): photo wall, /gallery/ and the viewer. Tiles are plain links to the full photo, so they work without this.
   Built by tools/gallery.py. */
(() => {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const icon = p => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>`;
  const btn = (c, label, p) => `<button type="button" class="ph-b ${c}" aria-label="${label}">${icon(p)}</button>`;

  /* ---------- the wall: each row is a normal sideways scroller (fingers swipe it), and the page's own scroll drifts it ---------- */
  document.querySelectorAll(".ph-rows").forEach(wall => {
    const rows = [...wall.querySelectorAll("[data-ph-row]")];
    let near = false, last = scrollY, held = null, queued = false;
    rows.forEach((r, i) => {
      if (i % 2) r.scrollLeft = r.scrollWidth;   // the second row runs the other way
      r.addEventListener("touchstart", () => { held = r; }, { passive: true });
      r.addEventListener("scroll", () => { if (held === r) r.dataset.mine = 1; }, { passive: true });
      // mouse: drag the row
      let x0 = null, s0 = 0, moved = false;
      r.addEventListener("pointerdown", ev => { if (ev.pointerType === "mouse" && !ev.button) { x0 = ev.clientX; s0 = r.scrollLeft; moved = false; } });
      addEventListener("pointermove", ev => {
        if (x0 === null) return;
        const dx = ev.clientX - x0;
        if (!moved && Math.abs(dx) < 6) return;
        moved = true; r.dataset.mine = 1; r.classList.add("is-drag"); r.scrollLeft = s0 - dx;
      });
      addEventListener("pointerup", () => { x0 = null; r.classList.remove("is-drag"); });
      r.addEventListener("click", ev => { if (moved) { ev.preventDefault(); ev.stopPropagation(); moved = false; } }, true);
    });
    if (calm) return;
    new IntersectionObserver(([en]) => { near = en.isIntersecting; last = scrollY; }).observe(wall);
    addEventListener("scroll", () => {
      if (!near || queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const d = scrollY - last; last = scrollY;
        rows.forEach((r, i) => { if (!r.dataset.mine) r.scrollLeft += d * (i % 2 ? -.45 : .45); });   // a row they have moved themselves stays put
      });
    }, { passive: true });
  });

  /* ---------- viewer ---------- */
  let v, im, tiles = [], at = 0, opener = null, closing = false, onGallery = document.body.classList.contains("cx-gallery");
  function build() {
    v = document.createElement("dialog"); v.className = "ph-view"; v.setAttribute("aria-label", "Photo");
    v.innerHTML = `<div class="ph-bar"><span aria-live="polite"></span><div>${btn("is-share", "Share this photo", "M12 15V3m0 0L8 7m4-4l4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7")}${btn("is-save", "Save this photo", "M12 4v11m0 0l-4-4m4 4l4-4M5 20h14")}${btn("is-x", "Close", "M6 6l12 12M18 6L6 18")}</div></div>
      <img alt="">${btn("ph-arrow is-prev", "Previous photo", "M15 5l-7 7 7 7")}${btn("ph-arrow is-next", "Next photo", "M9 5l7 7-7 7")}`;
    document.body.appendChild(v);
    im = v.querySelector("img");
    const q = s => v.querySelector(s);
    q(".is-prev").addEventListener("click", () => go(-1)); q(".is-next").addEventListener("click", () => go(1));
    q(".is-x").addEventListener("click", close);
    q(".is-share").addEventListener("click", ev => share(ev.currentTarget)); q(".is-save").addEventListener("click", ev => save(ev.currentTarget));
    v.addEventListener("cancel", ev => { ev.preventDefault(); close(); });
    v.addEventListener("keydown", ev => { if (ev.key === "ArrowRight") go(1); if (ev.key === "ArrowLeft") go(-1); });
    let x = null, y = 0, swiped = false;
    v.addEventListener("pointerdown", ev => { x = ev.isPrimary ? ev.clientX : null; y = ev.clientY; swiped = false; });
    v.addEventListener("pointerup", ev => {
      if (x === null) return;
      const dx = ev.clientX - x, dy = ev.clientY - y; x = null;
      if (visualViewport && visualViewport.scale > 1.05) return;   // pinched in: a drag looks around the photo
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { swiped = true; go(dx < 0 ? 1 : -1); }
    });
    v.addEventListener("click", ev => {
      if (swiped) { swiped = false; return; }
      if (ev.target === v) close();
      else if (ev.target === im) { const r = im.getBoundingClientRect(); go(ev.clientX < r.left + r.width * .4 ? -1 : 1); }
    });
  }
  const seen = el => { const r = el.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  function fly(back) {   // between the tile and the middle of the screen, cropped to the tile's shape at the tile end
    const t = tiles[at].getBoundingClientRect(), b = im.getBoundingClientRect(), s = Math.max(t.width / b.width, t.height / b.height);
    const x = Math.max(0, (b.width - t.width / s) / 2), y = Math.max(0, (b.height - t.height / s) / 2);
    const small = { transform: `translate(${t.left + t.width / 2 - b.left - b.width / 2}px, ${t.top + t.height / 2 - b.top - b.height / 2}px) scale(${s})`, clipPath: `inset(${y}px ${x}px round ${12 / s}px)` };
    const full = { transform: "none", clipPath: "inset(0px 0px round 14px)" };
    return im.animate(back ? [full, small] : [small, full], { duration: back ? 320 : 460, easing: back ? "cubic-bezier(.4,0,.2,1)" : "cubic-bezier(.2,1,.3,1)", fill: back ? "forwards" : "none" });
  }
  function show(dir) {
    const t = tiles[at], full = new Image();
    document.querySelectorAll(".ph-t.is-out").forEach(x => x.classList.remove("is-out")); t.classList.add("is-out");
    im.style.setProperty("--r", getComputedStyle(t).getPropertyValue("--r"));
    const ti = t.querySelector("img");
    im.alt = ti.alt; im.src = ti.complete && ti.currentSrc ? ti.currentSrc : ti.src;   // the small copy at once, then the full photo
    full.src = t.href; full.decode().then(() => { if (tiles[at] === t && !closing) im.src = t.href; }).catch(() => {});
    v.querySelector("span").textContent = `${t.dataset.day} · ${at + 1} of ${tiles.length}`;
    v.querySelector(".is-prev").disabled = at === 0; v.querySelector(".is-next").disabled = at === tiles.length - 1;
    if (dir && !calm) im.animate([{ opacity: 0, transform: `translateX(${dir * 36}px)` }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,1,.3,1)" });
    if (dir) t.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    if (onGallery) history.replaceState(null, "", "#" + t.dataset.id);
    if (tiles[at + 1]) new Image().src = tiles[at + 1].href;
  }
  const go = d => { if (closing || !tiles[at + d]) return; at += d; show(d); };
  function open(t) {
    if (!v) build();
    if (v.open) return;
    tiles = [...t.closest("[data-ph-set]").querySelectorAll(".ph-t")]; at = tiles.indexOf(t); opener = t; closing = false;
    im.getAnimations().forEach(a => a.cancel());
    v.showModal(); document.documentElement.style.overflow = "hidden";
    show(0);
    if (!calm && seen(t)) fly();
    v.offsetWidth; v.classList.add("is-open");
  }
  function close() {
    if (closing) return; closing = true;
    v.classList.remove("is-open");
    const done = () => {
      v.close(); document.documentElement.style.overflow = ""; closing = false;
      document.querySelectorAll(".ph-t.is-out").forEach(x => x.classList.remove("is-out"));
      tiles[at].focus({ preventScroll: true });
      if (onGallery) history.replaceState(null, "", location.pathname);
    };
    if (calm || !seen(tiles[at])) return done();
    fly(true).onfinish = done;
  }
  const ok = b => { b.classList.add("is-ok"); setTimeout(() => b.classList.remove("is-ok"), 1600); };
  const say = s => { const el = v.querySelector("span"), was = el.textContent; el.textContent = s; setTimeout(() => { if (el.textContent === s) el.textContent = was; }, 1800); };
  async function share(b) {
    const url = `${location.origin}/gallery/#${tiles[at].dataset.id}`;
    if (!fine && navigator.share) { try { await navigator.share({ title: "Beyond the Shift camp photo", url }); } catch (e) { /* closed the sheet */ } return; }
    try { await navigator.clipboard.writeText(url); ok(b); say("Link copied"); } catch (e) { prompt("Copy this link", url); }
  }
  // phones: the share sheet has "Save Image"; computers save the file
  async function save(b) {
    const t = tiles[at], name = `${t.dataset.camp}-${t.dataset.day.split(" ")[1]}-${t.dataset.n}.jpg`;
    const link = () => { const a = document.createElement("a"); a.href = t.href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); ok(b); };
    if (fine || !navigator.canShare) return link();
    try {
      const file = new File([await (await fetch(t.href)).blob()], name, { type: "image/jpeg" });
      if (!navigator.canShare({ files: [file] })) return link();
      await navigator.share({ files: [file] }); ok(b);
    } catch (e) { if (e.name !== "AbortError") link(); }
  }
  document.addEventListener("click", ev => {
    const t = ev.target.closest?.(".ph-t");
    if (!t || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.defaultPrevented) return;
    ev.preventDefault(); open(t);
  });

  /* ---------- /gallery/ ---------- */
  if (!onGallery) return;
  const chips = [...document.querySelectorAll(".ph-jump a")], secs = chips.map(a => document.querySelector(a.getAttribute("href")));
  const mark = () => {
    let k = -1; secs.forEach((s, i) => { if (s.getBoundingClientRect().top < innerHeight * .4) k = i; });
    chips.forEach((c, i) => (i === k ? c.setAttribute("aria-current", "true") : c.removeAttribute("aria-current")));
  };
  addEventListener("scroll", mark, { passive: true }); mark();
  chips.forEach((c, i) => c.addEventListener("click", ev => { ev.preventDefault(); secs[i].scrollIntoView({ behavior: calm ? "auto" : "smooth" }); }));
  // the next camp that hasn't started yet
  try {
    const now = new Date(), day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const n = JSON.parse(document.querySelector("[data-ph-camps]").textContent).find(c => c.start > day), el = document.querySelector("[data-ph-next]");
    if (n && el) { el.href = n.href; el.querySelector("b").textContent = n.name; el.querySelector("em").textContent = n.when; }
  } catch (e) { /* the built-in one stays */ }
  // a shared link opens its photo
  const shared = () => { const id = location.hash.slice(1), t = /^[0-9a-f]{10}$/.test(id) && document.querySelector(`[data-id="${id}"]`); if (t) { t.scrollIntoView({ block: "center" }); open(t); } };
  shared(); addEventListener("hashchange", shared);
})();
