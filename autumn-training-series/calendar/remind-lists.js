/* Email deadline reminders: the lists people can join (14 Dec 2026, James).
   A list is a key the Apps Script understands too (apps-script/Code.gs, remindItems_):
     ev:<event id>  every deadline row whose `of` is that event (e.g. ev:i6-youth-euros)
     rig:4|6|7      every deadline for that rig
   New deadline rows in data/events.js (type "deadline", with `of`) join their lists on their own,
   so National Open entry deadlines only need adding there when the dates are firm.
   We email at 9am (UK time) the day before each deadline.
   picker() draws the list chooser used by the calendar panel and /reminders/. */
(function () {
  const EV = window.BTS_EVENTS || [];
  const byId = Object.fromEntries(EV.map(e => [e.id, e]));
  const RIGS = [4, 6, 7];
  const pad = n => String(n).padStart(2, "0");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], W = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const day = iso => { const [y, m, d] = iso.split("-").map(Number); return `${W[new Date(y, m - 1, d).getDay()]} ${d} ${M[m - 1]}`; };
  const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const deadlines = () => EV.filter(e => e.type === "deadline").sort((a, b) => a.start < b.start ? -1 : 1);
  // An email can still go out if the deadline is at least tomorrow
  const upcoming = list => list.filter(d => d.start > todayIso());
  const evName = e => e.name.replace(/^ILCA (?=Senior|U21)/, "");

  function itemsFor(key) {
    const [kind, v] = String(key).split(":");
    if (kind === "ev") return deadlines().filter(d => d.of === v);
    if (kind === "rig") return deadlines().filter(d => (d.rigs || []).includes(Number(v)));
    return [];
  }
  function label(key) {
    const [kind, v] = String(key).split(":");
    if (kind === "rig") return `All ILCA ${v} deadlines`;
    return byId[v] ? evName(byId[v]) : v;
  }
  /* Every list with at least one deadline still to come */
  function all() {
    const evs = [...new Set(deadlines().map(d => d.of).filter(Boolean))]
      .filter(id => byId[id]).sort((a, b) => byId[a].start < byId[b].start ? -1 : 1);
    return RIGS.map(r => "rig:" + r).concat(evs.map(id => "ev:" + id))
      .map(key => ({ key, label: label(key), items: upcoming(itemsFor(key)) }))
      .filter(l => l.items.length);
  }
  /* The list a calendar event belongs to: a deadline's event, or the event itself */
  function keyFor(e) {
    if (!e) return null;
    const id = e.type === "deadline" ? e.of : e.id;
    return id && upcoming(itemsFor("ev:" + id)).length ? "ev:" + id : null;
  }
  /* Every upcoming deadline across several lists, once each, by date */
  function merged(keys) {
    const seen = new Map();
    keys.forEach(k => upcoming(itemsFor(k)).forEach(d => seen.set(d.id, d)));
    return [...seen.values()].sort((a, b) => a.start < b.start ? -1 : 1);
  }
  /* "ILCA 6 Youth Europeans applications open" under the ILCA 6 Youth Europeans list → "Applications open" */
  function shortName(d, key) {
    const ev = d.of && byId[d.of];
    let n = d.name;
    if (key && key.startsWith("ev:") && ev) {
      const base = evName(ev);
      if (n.startsWith(base + " ")) n = n.slice(base.length + 1);
      else if (n.startsWith(ev.name + " ")) n = n.slice(ev.name.length + 1);
      n = n.charAt(0).toUpperCase() + n.slice(1);
    }
    return n;
  }
  /* Is every upcoming deadline of key already on these lists (directly or through a whole-rig list)? */
  function covers(lists, key) {
    if (lists.includes(key)) return true;
    const have = new Set(merged(lists).map(d => d.id)), need = upcoming(itemsFor(key));
    return need.length > 0 && need.every(d => have.has(d.id));
  }
  const valid = k => /^(ev:[a-z0-9-]{1,40}|rig:[467])$/.test(k);
  const itemsHtml = (list, key) => `<ul class="rm-items">${list.map(d => `<li><b>${day(d.start)}</b><span>${esc(shortName(d, key))}</span></li>`).join("")}</ul>`;

  /* What this browser has joined, so the panel can say "you're on the list" next time.
     t = the manage token, only kept by the browser that signed the address up: it lets this browser
     untick lists too. Without it (same email, other device) lists can only be added here. */
  const STORE = "bts.remind";
  const mine = () => { try { return Object.assign({ email: "", lists: [], t: "" }, JSON.parse(localStorage.getItem(STORE))); } catch (e) { return { email: "", lists: [], t: "" }; } };
  const save = o => { try { localStorage.setItem(STORE, JSON.stringify(o)); } catch (e) { /* private mode */ } return o; };
  const remember = (email, lists, t) => {
    const m = mine(), same = email === m.email;
    return save({ email, lists: same ? [...new Set(m.lists.concat(lists))] : lists, t: t || (same ? m.t : "") });
  };
  const replace = (email, lists, t) => save({ email, lists, t });

  /* ---------- The chooser ----------
     Your reminders (folded: "16 deadlines · next Sun 3 Jan") → Whole rig chips → events, one rig tab at a time,
     grouped (Worlds & Europeans now; National Opens when their deadlines go in). An event already covered by a
     ticked rig shows "In All ILCA 6". opts: { chosen: [keys], locked: [keys that can't be unticked], rig: 4|6|7 }.
     Returns { chosen(), changed(), onChange(fn) }. */
  const GROUPS = [["Worlds & Europeans", e => e.type !== "national-open"], ["National Opens", e => e.type === "national-open"]];
  function picker(host, opts) {
    // a fresh element each time, so drawing again on the same page never doubles the listeners
    const root = document.createElement("div"); root.className = "rmk"; host.replaceChildren(root); host = root;
    const lists = all();
    const rigLists = lists.filter(l => l.key.startsWith("rig:"));
    const evLists = lists.filter(l => l.key.startsWith("ev:"));
    const start = new Set(opts.chosen || []), locked = new Set(opts.locked || []);
    const chosen = new Set(start);
    const rigsOf = l => [...new Set(l.items.flatMap(d => d.rigs || []))];
    const tabs = RIGS.filter(r => evLists.some(l => rigsOf(l).includes(r)));
    let tab = tabs.includes(opts.rig) ? opts.rig : tabs[0];
    let fns = [];
    const coveredBy = l => rigLists.find(r => chosen.has(r.key) && l.items.every(d => r.items.includes(d)));

    function draw() {
      const all = merged([...chosen]);
      const evs = evLists.filter(l => rigsOf(l).includes(tab));
      host.innerHTML = `
        <details class="rmk-mine"${all.length && all.length <= 4 ? " open" : ""}>
          <summary><span class="rm-sub">Your reminders</span><b>${all.length ? `${all.length} deadline${all.length === 1 ? "" : "s"} · next ${day(all[0].start)}` : "None yet"}</b></summary>
          ${itemsHtml(all)}
        </details>
        <p class="rm-sub">Every deadline for a rig</p>
        <div class="rmk-rigs">${rigLists.map(l => `<label class="rmk-chip${chosen.has(l.key) ? " is-on" : ""}${locked.has(l.key) ? " is-locked" : ""}">
          <input type="checkbox" value="${l.key}"${chosen.has(l.key) ? " checked" : ""}${locked.has(l.key) ? " disabled" : ""}>
          <b>ILCA ${l.key.slice(4)}</b><small>(${l.items.length})</small></label>`).join("")}</div>
        <p class="rm-sub">Or single events</p>
        <div class="rmk-tabs" role="tablist" aria-label="Rig">${tabs.map(r => `<button type="button" role="tab" aria-selected="${r === tab}" data-rmk-tab="${r}">ILCA ${r}</button>`).join("")}</div>
        <div class="rmk-evs" role="tabpanel">${GROUPS.map(([name, test]) => {
          const g = evs.filter(l => test(byId[l.key.slice(3)] || {}));
          return g.length ? `<p class="rmk-group">${name}</p>${g.map(l => {
            const cov = !chosen.has(l.key) && coveredBy(l), on = chosen.has(l.key) || !!cov;
            return `<label class="rm-list${on ? " is-on" : ""}${cov ? " is-covered" : ""}">
              <input type="checkbox" value="${l.key}"${on ? " checked" : ""}${locked.has(l.key) || cov ? " disabled" : ""}>
              <span><b>${esc(l.label)}</b><small>${cov ? `In ${esc(cov.label)}` : `${l.items.length} deadline${l.items.length === 1 ? "" : "s"} · next ${day(l.items[0].start)}`}</small></span></label>`;
          }).join("")}` : "";
        }).join("")}</div>`;
    }
    host.addEventListener("change", ev => {
      const box = ev.target.closest("input[type=checkbox]");
      if (!box) return;
      box.checked ? chosen.add(box.value) : chosen.delete(box.value);
      const open = host.querySelector(".rmk-mine").open;
      draw();
      host.querySelector(".rmk-mine").open = open;
      fns.forEach(f => f());
    });
    host.addEventListener("click", ev => {
      const t = ev.target.closest("[data-rmk-tab]");
      if (!t) return;
      tab = Number(t.dataset.rmkTab);
      const open = host.querySelector(".rmk-mine").open;
      draw();
      host.querySelector(".rmk-mine").open = open;
      host.querySelector(`[data-rmk-tab="${tab}"]`).focus();
    });
    draw();
    return {
      chosen: () => [...chosen],
      added: () => [...chosen].filter(k => !start.has(k)),
      changed: () => chosen.size !== start.size || [...chosen].some(k => !start.has(k)),
      onChange: f => fns.push(f),
    };
  }

  window.BTSRemind = { all, keyFor, itemsFor, upcoming, merged, label, shortName, valid, covers, mine, remember, replace, picker, itemsHtml, day };
})();
