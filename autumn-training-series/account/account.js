/* /beta/account/: code sign-in, My bookings, sailors and contact details. Tabs use the URL hash
   (#bookings, #sailors, #details; #families for a coach).
   Coach view: an account the script marks as master sees every family and can open one as that parent sees it, read only. ?next=<path> returns to the booking page after sign-in. */
(function () {
  "use strict";
  const B = window.BTSBook, U = window.BTSUI;
  const { esc, money, range, day, dueText, parse, today, placesText } = B.fmt;
  const $ = (s, r = document) => r.querySelector(s);
  const view = $("[data-view]");
  const signOutBtn = $("[data-signout]");
  const whoAmI = $("[data-who-am-i]");
  $("[data-banner]").appendChild(U.banner());

  let me = null;
  let own = null, viewing = null, families = null;   // coach view: own = the coach's account while me is a family's
  const TABS = [["bookings", "Bookings"], ["sailors", "Sailors"], ["details", "Your details"]];
  const tabs = () => (me.master && !viewing ? [["families", "Families"]] : []).concat(TABS);
  const tab = () => { const h = location.hash.slice(1), all = tabs(); return all.some(t => t[0] === h) ? h : all[0][0]; };

  /* Only follow ?next= to our own booking page. */
  function nextUrl() {
    const n = new URLSearchParams(location.search).get("next") || "";
    return /^\.\.\/(book\/\?camp=[\w-]+|camps\/[\w-]+\/(#camp-reports)?)$/.test(n) ? n : "";
  }

  function start() {
    if (B.mode === "off") { U.offNotice(view); return; }
    if (!B.signedIn) {
      signOutBtn.hidden = true;
      whoAmI.textContent = "Sign in to see your bookings and payment details.";
      U.signIn(view, { title: "Sign in", onDone: () => { const n = nextUrl(); n ? location.replace(n) : load(); } });
      return;
    }
    load();
  }

  async function load() {
    view.innerHTML = `<p class="bk-muted bk-loading" data-loader="start">Loading your bookings…</p>`;
    try {
      me = await B.call("me");
    } catch (e) {
      if (e.code === "AUTH") { start(); return; }
      view.innerHTML = `<div class="bk-card"><p class="bk-error" role="alert">${U.errorHtml(e)}</p><button class="btn btn-line" type="button" data-retry>Try again</button></div>`;
      $("[data-retry]", view).addEventListener("click", load);
      return;
    }
    signOutBtn.hidden = false;
    whoAmI.innerHTML = `Signed in as <b>${esc(me.profile.email)}</b>`;
    render();
  }

  function render() {
    const t = tab();
    const needsProfile = !me.profile.name || !me.profile.phone || !me.profile.emergency_phone;
    view.innerHTML = `${viewing ? coachCard() : ""}
      <nav class="bk-tabs" aria-label="Account sections">${tabs().map(([k, l]) => `<a href="#${k}" aria-current="${k === t}">${l}${k === "sailors" ? ` (${me.sailors.length})` : ""}</a>`).join("")}</nav>
      ${needsProfile && t !== "details" && t !== "families" ? `<p class="bk-warn">Please <a href="#details">add your contact and emergency details</a> before booking.</p>` : ""}
      <div data-panel></div>`;
    const panel = $("[data-panel]", view);
    ({ bookings, sailors, details, families: familyList })[t](panel);
  }
  /* The medical form opens in a new tab. When the parent comes back, re-check so "done" shows without a reload. */
  let formOpened = false, checking = false;
  view.addEventListener("click", e => {
    if (e.target.closest(".bk-med-link")) formOpened = true;
    const again = e.target.closest("[data-med-recheck]");
    if (again) { e.preventDefault(); recheck(true); }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && formOpened) recheck(false); });
  async function recheck(manual) {
    if (viewing || checking || !me || !me.sailors.some(s => !s.medical_done)) return;
    checking = true;
    const before = me.sailors.filter(s => s.medical_done).length;
    try { me = await B.call("me"); } catch (e) { checking = false; return; }
    checking = false;
    const after = me.sailors.filter(s => s.medical_done).length;
    render();
    const msg = document.createElement("p");
    msg.setAttribute("role", "status");
    if (after > before) {
      formOpened = me.sailors.some(s => !s.medical_done);
      msg.className = "bk-error is-ok";
      msg.textContent = "Medical & image release form received. Thank you, we've emailed you a receipt.";
    } else {
      msg.className = "bk-warn";
      msg.innerHTML = `Sent the form? It can take a minute to reach us. <a href="#" data-med-recheck>Check again</a>`;
    }
    $("[data-panel]").prepend(msg);
    if (manual || after > before) msg.scrollIntoView({ block: "nearest" });
  }
  window.addEventListener("hashchange", () => {
    if (!me) return;
    if (viewing && !TABS.some(t => t[0] === location.hash.slice(1))) { closeFamily(); return; }   // the browser's Back button
    render(); window.scrollTo({ top: 0 });
  });

  /* ---------- Coach view ---------- */
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const isUpcoming = b => b.status !== "Cancelled" && (!b.end || parse(b.end) >= today());
  let find = "", only = "all";

  /* What needs chasing for one family, from its upcoming bookings. */
  function chase(f) {
    const up = f.bookings.filter(isUpcoming), going = new Set(up.map(b => b.sailor_id));
    const owed = up.filter(b => b.status === "Awaiting payment");
    return { up, owed, overdue: owed.some(b => b.payment_due && parse(b.payment_due) < today()),
      forms: f.sailors.filter(s => going.has(s.sailor_id) && !s.medical_done) };
  }

  async function familyList(panel) {
    panel.innerHTML = `<p class="bk-muted bk-loading">Loading the families…</p>`;
    if (!families) {
      try { families = (await B.call("families")).families.filter(f => f.email !== me.profile.email); }
      catch (e) {
        if (e.code === "AUTH") { start(); return; }
        panel.innerHTML = `<div class="bk-card"><p class="bk-error" role="alert">${U.errorHtml(e)}</p><button class="btn btn-line" type="button" data-retry>Try again</button></div>`;
        $("[data-retry]", panel).addEventListener("click", () => familyList(panel));
        return;
      }
      families.forEach(f => { f.chase = chase(f); });
      const next = f => f.chase.up.map(b => b.start || "9").sort()[0] || "99";
      families.sort((a, b) => next(a).localeCompare(next(b)) || (a.name || a.email).localeCompare(b.name || b.email));
      if (!panel.isConnected) return;
    }
    const FILTERS = [["all", "All", () => true], ["owed", "Payment owed", f => f.chase.owed.length], ["forms", "Form missing", f => f.chase.forms.length]];
    panel.innerHTML = `<section class="bk-card">
      <div><h2 class="bk-h">Families</h2><p class="bk-muted">Open one to see My bookings as they see it.</p></div>
      <label class="bk-field"><span>Find a parent, sailor or camp</span><input type="search" data-find autocomplete="off" value="${esc(find)}"></label>
      <div class="bk-rigs" role="group" aria-label="Show">${FILTERS.map(([k, l, fn]) => `<label class="bk-chip"><input type="radio" name="fam-only" value="${k}" ${only === k ? "checked" : ""}><span>${l} (${families.filter(fn).length})</span></label>`).join("")}</div>
      <p class="sr-only" role="status" data-count></p>
      <div class="bk-pick" data-list></div></section>`;
    const list = $("[data-list]", panel);
    const draw = () => {
      const words = find.toLowerCase().split(/\s+/).filter(Boolean), keep = FILTERS.find(x => x[0] === only)[2];
      const show = families.filter(f => {
        const text = [f.name, f.email, f.phone, ...f.sailors.map(s => s.name), ...f.bookings.map(b => b.camp_title)].join(" ").toLowerCase();
        return keep(f) && words.every(w => text.includes(w));
      });
      list.innerHTML = show.map(familyRow).join("") || `<p class="bk-muted">No families match.</p>`;
      $("[data-count]", panel).textContent = `${show.length} shown`;
    };
    $("[data-find]", panel).addEventListener("input", e => { find = e.target.value; draw(); });
    panel.querySelectorAll("[name=fam-only]").forEach(r => r.addEventListener("change", () => { only = r.value; draw(); }));
    list.addEventListener("click", e => { const b = e.target.closest("[data-family]"); if (b) openFamily(b); });
    draw();
  }

  function familyRow(f) {
    const c = f.chase, due = c.owed.reduce((t, b) => t + b.amount, 0);
    const camps = [...new Set(c.up.map(b => b.camp_title))];
    return `<button type="button" class="bk-pick-item bk-family" data-family="${esc(f.email)}">
      <span class="bk-grow"><span class="bk-pick-name">${esc(f.name || f.email)}</span>
        <span class="bk-pick-sub">${f.sailors.map(s => `${esc(s.name)} (ILCA ${esc(s.rig)})`).join(", ") || "No sailors added"}</span>
        <span class="bk-pick-sub">${camps.map(esc).join(" · ") || "Nothing coming up"}</span>
        ${due || c.forms.length ? `<span class="bk-flags">${due ? `<span class="bk-pill bk-pill-${c.overdue ? "late" : "due"}">${money(due)} ${c.overdue ? "overdue" : "owed"}</span>` : ""}${c.forms.length ? `<span class="bk-pill bk-pill-due">${plural(c.forms.length, "form")} missing</span>` : ""}</span>` : ""}</span>
      <span class="bk-family-go">View</span></button>`;
  }

  async function openFamily(btn) {
    btn.disabled = true; btn.classList.add("is-busy");
    let r;
    try { r = await B.call("viewAs", { email: btn.dataset.family }); }
    catch (e) { btn.disabled = false; btn.classList.remove("is-busy"); if (e.code === "AUTH") start(); else alert(e.message); return; }
    if (!me || !btn.isConnected) return;   // moved on while it loaded
    own = me; me = r.me; viewing = r.coach; B.viewOnly = true;
    whoAmI.innerHTML = `Signed in as <b>${esc(me.profile.email)}</b>`;
    signOutBtn.hidden = true;
    const bar = document.createElement("div");
    bar.className = "bk-viewbar";
    bar.innerHTML = `<p role="status" data-viewnote>Viewing as <b>${esc(me.profile.name || me.profile.email)}</b>. View only.</p><button type="button" class="btn btn-accent" data-leave>Back to families</button>`;
    $("[data-leave]", bar).addEventListener("click", () => { closeFamily(); history.replaceState(null, "", "#families"); });
    document.body.appendChild(bar);
    document.body.classList.add("is-viewing");
    if (location.hash === "#bookings") render(); else location.hash = "bookings";
    window.scrollTo({ top: 0 });
  }

  function leaveView() {
    if (!viewing) return;
    me = own; own = viewing = null; B.viewOnly = false;
    $(".bk-viewbar").remove();
    document.body.classList.remove("is-viewing");
    signOutBtn.hidden = false;
  }
  function closeFamily() {
    const email = me.profile.email;
    leaveView();
    whoAmI.innerHTML = `Signed in as <b>${esc(me.profile.email)}</b>`;
    history.replaceState(null, "", "#families");
    render();
    const row = $(`[data-family="${CSS.escape(email)}"]`, view);
    if (row) { row.scrollIntoView({ block: "center" }); row.focus({ preventScroll: true }); }
  }

  /* The extra lines only a coach sees, above the parent's page. */
  function coachCard() {
    const p = me.profile, when = d => (d ? B.fmt.dayYear(d) : "not known");
    const notes = viewing.bookings.filter(b => b.admin_notes);
    return `<aside class="bk-card bk-coach" aria-label="Coach notes">
      <div><h2 class="bk-h3">Only you see this box</h2><p class="bk-muted">Everything below it is the parent's own page.</p></div>
      <ul class="bk-facts">
        <li>Phone <b>${p.phone ? `<a href="tel:${esc(p.phone.replace(/[^\d+]/g, ""))}">${esc(p.phone)}</a>` : "not given"}</b></li>
        <li>Account opened <b>${esc(when(viewing.joined))}</b></li>
        <li>Last signed in <b>${esc(viewing.last_sign_in ? when(viewing.last_sign_in) : "not in the last 90 days")}</b></li>
      </ul>
      ${viewing.bookings.length ? `<details class="bk-details" ${notes.length ? "open" : ""}><summary>Booking dates and sheet notes</summary><div class="bk-wrap" style="width:100%;gap:8px">${viewing.bookings.map(b =>
        `<p class="bk-hint"><b>${esc(b.sailor_name)}, ${esc(b.camp_title)}</b>: booked ${esc(when(b.created))}, ${esc(b.status.toLowerCase())}${b.admin_notes ? `. Note: ${esc(b.admin_notes)}` : ""}</p>`).join("")}</div></details>` : ""}
    </aside>`;
  }

  /* While viewing, forms open so the coach sees them, but anything that saves, removes, books or leaves the page is stopped
     here. api.js refuses the save as well. */
  view.addEventListener("click", e => {
    if (!viewing) return;
    const el = e.target.closest("a, button");
    if (!el || el.matches('[data-copy], [data-edit], [data-add-btn], [data-cancel], [data-retry], a[href^="tel:"], a[href="#bookings"], a[href="#sailors"], a[href="#details"]')) return;
    e.preventDefault(); e.stopPropagation();
    $("[data-viewnote]").innerHTML = `<b>View only.</b> That button works for the parent, not from here.`;
  }, true);

  /* ---------- Bookings ---------- */
  function bookings(panel) {
    const now = today();
    const upcoming = me.bookings.filter(b => b.status !== "Cancelled" && (!b.end || parse(b.end) >= now))
      .sort((a, b) => (a.start || "9").localeCompare(b.start || "9"));
    const past = me.bookings.filter(b => !upcoming.includes(b));
    const sailorsById = Object.fromEntries(me.sailors.map(s => [s.sailor_id, s]));

    panel.innerHTML = `
      <div class="bk-wrap" style="width:100%">
        ${upcoming.length ? upcoming.map(b => card(b, sailorsById[b.sailor_id])).join("") : `
          <div class="bk-card bk-empty"><h2 class="bk-h">No upcoming bookings</h2>
          <p class="bk-muted">Pick a camp from the calendar or the list below.</p></div>`}
        <section class="bk-card" data-open-camps><h2 class="bk-h3">Open for booking</h2><p class="sr-only" role="status">Loading camps…</p>
          <div class="bk-pick" aria-hidden="true">${[[62, 80], [48, 70], [55, 76]].map(([a, b], i) => `<div class="bk-pick-item"><span style="flex:1"><span class="skel skel-line" style="--w:${a}%;--i:${i}"></span><span class="skel skel-line" style="--w:${b}%;--i:${i};font-size:14px"></span><span class="skel skel-line skel-phone" style="--w:${b - 30}%;--i:${i};font-size:14px"></span></span><span class="skel skel-line" style="--w:44px;--i:${i}"></span></div>`).join("")}</div></section>
        ${past.length ? `<details class="bk-card bk-details"><summary>Past and cancelled (${past.length})</summary><div class="bk-wrap" style="width:100%">${past.map(b => card(b, sailorsById[b.sailor_id], true)).join("")}</div></details>` : ""}
      </div>`;

    panel.querySelectorAll("details[data-who]").forEach(d => d.addEventListener("toggle", () => {
      if (d.open && !d.dataset.loaded) { d.dataset.loaded = "1"; U.who($("[data-who-list]", d), d.dataset.who); }
    }, { once: false }));

    openCamps($("[data-open-camps]", panel));
  }

  function card(b, sailor, past) {
    const now = today();
    const awaiting = b.status === "Awaiting payment";
    const overdue = awaiting && b.payment_due && parse(b.payment_due) < now;
    const med = sailor && !past && b.status !== "Cancelled"
      ? sailor.medical_done
        ? `<p class="bk-med is-done">✓ Medical &amp; image release form done for ${esc(sailor.first_name)} this season</p>`
        : `<p class="bk-med is-due">⚠ Medical &amp; image release form needed for ${esc(sailor.first_name)} <a class="bk-med-link" href="${esc(sailor.medical_link || me.medical_form_url)}" target="_blank" rel="noopener">Complete the form ↗</a></p>`
      : "";
    return `<article class="bk-card bk-booking">
      <div class="bk-booking-top">
        <div><h2 class="bk-h3">${esc(b.camp_title)}</h2><p class="bk-muted">${esc(b.sailor_name)}</p></div>
        ${U.pill(b.status)}
      </div>
      <ul class="bk-facts">
        ${b.start ? `<li><b>${esc(range(b.start, b.end))}</b></li>` : ""}
        ${b.venue ? `<li>${esc(b.venue)}</li>` : ""}
        <li>${money(b.amount)}${b.late_fee_applied ? " incl. late fee" : ""}</li>
        <li>Ref <b>${esc(b.reference)}</b></li>
      </ul>
      ${b.status === "Waitlist" ? `<p class="bk-hint">The camp is full, so you're on the waitlist. Please don't pay yet: we'll be in touch if a place comes up.</p>` : ""}
      ${overdue ? `<p class="bk-late">Payment was due ${esc(day(b.payment_due))}. Please pay as soon as you can, or reply to your booking email if something's wrong.</p>` : ""}
      ${awaiting ? `<details class="bk-details" ${overdue || parse(b.payment_due || "2999-01-01") - now < 8 * 864e5 ? "open" : ""}><summary>Payment details · due ${esc(dueText(b.payment_due))}</summary>
          <div>${U.bankBlock(me.bank, [{ name: b.sailor_name, amount: b.amount, reference: b.reference }], b.payment_due, me.payment_note)}</div></details>` : ""}
      ${b.status === "Paid" ? `<p class="bk-hint">Payment received. James or Kai will be in touch to confirm your place.</p>` : ""}
      ${med}
      ${!past && b.status !== "Cancelled" ? `<details class="bk-details" data-who="${esc(b.camp_id)}"><summary>Who's going</summary><div data-who-list></div></details>` : ""}
    </article>`;
  }

  async function openCamps(host) {
    try {
      const camps = await B.camps();
      host.innerHTML = `<h2 class="bk-h3">Open for booking</h2>` + (camps.length
        ? `<div class="bk-pick">${camps.map(c => `<a class="bk-pick-item" href="../book/?camp=${encodeURIComponent(c.camp_id)}" style="text-decoration:none">
            <span style="flex:1"><span class="bk-pick-name">${esc(c.title)}</span><span class="bk-pick-sub">${esc(range(c.start, c.end))} · ${esc(c.venue)}${placesText(c) ? ` · ${esc(placesText(c))}` : ""}</span></span>
            <span class="arrow" aria-hidden="true" style="font-weight:700;color:var(--blue)">${money(c.price_now)}</span></a>`).join("")}</div>`
        : `<p class="bk-muted">No camps are open for online booking right now. See the <a href="../calendar/">calendar</a> for dates.</p>`);
    } catch (e) {
      host.innerHTML = `<h2 class="bk-h3">Open for booking</h2><p class="bk-muted">${esc(e.message)}</p>`;
    }
  }

  /* ---------- Sailors ---------- */
  function sailors(panel) {
    panel.innerHTML = `<div class="bk-wrap" style="width:100%">
      ${me.sailors.map(s => `<article class="bk-card">
        <div class="bk-sailor">
          <div><h2 class="bk-h3">${esc(s.first_name)} ${esc(s.surname)}</h2>
            <p class="bk-muted">ILCA ${esc(s.rig)}${s.sail_number ? ` · ${esc(s.sail_number)}` : ""}${s.club ? ` · ${esc(s.club)}` : ""}</p></div>
          <div class="bk-actions"><button class="btn btn-line" type="button" data-edit="${esc(s.sailor_id)}">Edit</button></div>
        </div>
        ${s.medical_done
          ? `<p class="bk-med is-done">✓ Medical &amp; image release form done this season</p>`
          : `<p class="bk-med is-due">⚠ Medical &amp; image release form needed <a class="bk-med-link" href="${esc(s.medical_link || me.medical_form_url)}" target="_blank" rel="noopener">Complete the form ↗</a></p>`}
        <p class="bk-hint">Photo &amp; video consent: ${s.medical_done ? (s.image_consent ? "given" : "not given") : "on the form"} · Who's going lists: ${s.show_on_list ? "shown" : "hidden"}</p>
        <div data-form-for="${esc(s.sailor_id)}"></div>
      </article>`).join("")}
      <section class="bk-card" data-add>
        ${me.sailors.length ? `<button class="btn btn-accent" type="button" data-add-btn>+ Add a sailor</button>` : `<h2 class="bk-h">Add your sailor</h2><div data-add-form></div>`}
      </section>
    </div>`;

    const add = $("[data-add]", panel);
    const showAdd = () => {
      add.innerHTML = `<h2 class="bk-h">Add a sailor</h2><div data-add-form></div>`;
      U.sailorForm($("[data-add-form]", add), null, { onSaved: saved, onCancel: me.sailors.length ? render : null });
    };
    if (me.sailors.length) $("[data-add-btn]", add).addEventListener("click", showAdd);
    else showAdd();

    panel.querySelectorAll("[data-edit]").forEach(btn => btn.addEventListener("click", () => {
      const s = me.sailors.find(x => x.sailor_id === btn.dataset.edit);
      const host = $(`[data-form-for="${CSS.escape(s.sailor_id)}"]`, panel);
      btn.hidden = true;
      U.sailorForm(host, s, { onSaved: saved, onCancel: render });
      host.insertAdjacentHTML("beforeend", `<p class="bk-row-links" style="margin-top:12px"><button type="button" class="bk-link" data-remove style="color:var(--t-dl-tx)">Remove this sailor</button></p>`);
      $("[data-remove]", host).addEventListener("click", ev => {
        if (!confirm(`Remove ${s.first_name} ${s.surname} from your account?`)) return;
        U.quiet(U.busy(ev.currentTarget, $("form", host), async () => { me = await B.call("deleteSailor", { sailor_id: s.sailor_id }); render(); }));
      });
    }));
  }
  function saved(next) { me = next; render(); }

  /* ---------- Details ---------- */
  function details(panel) {
    panel.innerHTML = `<section class="bk-card"><h2 class="bk-h">Your details</h2>
      <p class="bk-muted">Email: <b>${esc(me.profile.email)}</b></p><div data-profile></div></section>`;
    U.profileForm($("[data-profile]", panel), me.profile, {
      onSaved: next => {
        me = next;
        const n = nextUrl();
        if (n) { location.href = n; return; }
        render();
        const ok = document.createElement("p");
        ok.className = "bk-error is-ok"; ok.textContent = "Details saved.";
        $("[data-panel]").prepend(ok);
      },
    });
  }

  signOutBtn.addEventListener("click", async () => {
    signOutBtn.disabled = true;
    await B.signOut();
    me = families = null; find = ""; only = "all";
    location.hash = "";
    signOutBtn.disabled = false;
    start();
  });

  start();
})();
