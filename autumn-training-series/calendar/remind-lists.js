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

  /* ---------- The chooser (rev 2, 14 Dec 2026, James) ----------
     Your reminders (folded: "16 deadlines · next Sun 3 Jan"), then one fold-out section per rig: ILCA 4, ILCA 6,
     ILCA 7. Each holds "Every ILCA 6 deadline" and that rig's events, grouped (Worlds & Europeans; National Opens
     when their deadlines go in). An event already covered by a ticked rig shows "In every ILCA 6 deadline".
     Sections start open to match the calendar's rig filter: opts.open = [4, 6, 7] (all) or [6] (ILCA 6 only).
     No Save button: callers pass onChange to autosave() below.
     opts: { chosen: [keys], locked: [keys that can't be unticked], open: [rigs] }.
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
    const secs = RIGS.filter(r => rigLists.some(l => l.key === "rig:" + r) || evLists.some(l => rigsOf(l).includes(r)));
    const want = (opts.open || []).map(Number).filter(r => secs.includes(r));
    const open = new Set(want.length ? want : secs);
    let mineOpen = null, fns = [];
    const coveredBy = l => rigLists.find(r => chosen.has(r.key) && l.items.every(d => r.items.includes(d)));
    const n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;

    function row(l, extra) {
      const cov = !chosen.has(l.key) && coveredBy(l), on = chosen.has(l.key) || !!cov;
      return `<label class="rm-list${on ? " is-on" : ""}${cov ? " is-covered" : ""}${extra || ""}">
        <input type="checkbox" value="${l.key}"${on ? " checked" : ""}${locked.has(l.key) || cov ? " disabled" : ""}>
        <span><b>${esc(extra ? `Every ILCA ${l.key.slice(4)} deadline` : l.label)}</b><small>${cov ? `In every ILCA ${cov.key.slice(4)} deadline` : `${n(l.items.length, "deadline")} · next ${day(l.items[0].start)}`}</small></span></label>`;
    }
    function status(r) {
      const rl = rigLists.find(l => l.key === "rig:" + r);
      if (rl && chosen.has(rl.key)) return `<em class="is-on">✓ All on</em>`;
      const k = evLists.filter(l => rigsOf(l).includes(r) && chosen.has(l.key)).length;
      return k ? `<em class="is-on">✓ ${n(k, "event")}</em>` : `<em>None</em>`;
    }
    function draw() {
      const mine = merged([...chosen]);
      if (mineOpen === null) mineOpen = mine.length > 0 && mine.length <= 4;
      host.innerHTML = `
        <details class="rmk-mine"${mineOpen ? " open" : ""}>
          <summary><span class="rm-sub">Your reminders</span><b>${mine.length ? `${n(mine.length, "deadline")} · next ${day(mine[0].start)}` : "None"}</b></summary>
          ${mine.length ? itemsHtml(mine) : `<p class="rmk-none">Tick anything below and we’ll email you the day before.</p>`}
        </details>
        ${secs.map(r => {
          const rl = rigLists.find(l => l.key === "rig:" + r);
          const evs = evLists.filter(l => rigsOf(l).includes(r));
          return `<details class="rmk-sec" data-rmk-sec="${r}"${open.has(r) ? " open" : ""}>
            <summary><b>ILCA ${r}</b>${status(r)}</summary>
            <div class="rmk-body">
              ${rl ? row(rl, " rmk-all") : ""}
              ${GROUPS.map(([name, test]) => {
                const g = evs.filter(l => test(byId[l.key.slice(3)] || {}));
                return g.length ? `<p class="rmk-group">${name}</p>${g.map(l => row(l)).join("")}` : "";
              }).join("")}
            </div>
          </details>`;
        }).join("")}`;
    }
    // remember which sections are open, so a redraw after a tick never folds anything away
    host.addEventListener("toggle", ev => {
      const d = ev.target;
      if (d.matches(".rmk-mine")) mineOpen = d.open;
      else if (d.dataset.rmkSec) { const r = Number(d.dataset.rmkSec); d.open ? open.add(r) : open.delete(r); }
    }, true);
    host.addEventListener("change", ev => {
      const box = ev.target.closest("input[type=checkbox]");
      if (!box) return;
      box.checked ? chosen.add(box.value) : chosen.delete(box.value);
      const sec = box.closest("[data-rmk-sec]"), r = sec && sec.dataset.rmkSec;
      draw();
      // keep keyboard focus on the box just ticked (same list, same section)
      const again = host.querySelector(`[data-rmk-sec="${r}"] input[value="${box.value}"]`) || host.querySelector(`input[value="${box.value}"]`);
      if (again) again.focus({ preventScroll: true });
      fns.forEach(f => f());
    });
    draw();
    return {
      chosen: () => [...chosen],
      added: () => [...chosen].filter(k => !start.has(k)),
      changed: () => chosen.size !== start.size || [...chosen].some(k => !start.has(k)),
      onChange: f => fns.push(f),
    };
  }

  /* ---------- Saving without a button ----------
     Every tick is acknowledged at once ("Saved ✓"); the change itself goes to the sheet after `delay` ms of quiet,
     so a run of ticks is one request (James: "it says it's done, then a 10 or 20 second delay"). Leaving the page
     or hiding the tab sends it straight away (fetch keepalive). send(lists) does the call and returns a promise.
     onFail(err) is told if a send fails (the lists stay queued for the next tick or page hide). */
  function autosave(send, onFail, delay) {
    let pending = null, timer = 0, busy = null;
    async function flush() {
      clearTimeout(timer); timer = 0;
      if (!pending) return busy;
      if (busy) { await busy; return flush(); }
      const lists = pending; pending = null;
      busy = Promise.resolve().then(() => send(lists)).catch(err => { if (!pending) pending = lists; if (onFail) onFail(err); }).finally(() => { busy = null; });
      return busy;
    }
    const away = () => { if (document.visibilityState === "hidden") flush(); };
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", away);
    return {
      queue(lists) { pending = lists; clearTimeout(timer); timer = setTimeout(flush, delay == null ? 10000 : delay); },
      flush,
      pending: () => !!pending,
    };
  }
  /* The line under the chooser after a tick */
  function savedLine(lists) {
    const m = merged(lists);
    if (!lists.length) return "✓ Done. You’re unsubscribed: no more emails unless you tick something again.";
    return `✓ Saved. ${m.length ? `${m.length} deadline${m.length === 1 ? "" : "s"}, next email 9am the day before ${day(m[0].start)}.` : "Nothing coming up yet on these lists."}`;
  }

  window.BTSRemind = { all, keyFor, itemsFor, upcoming, merged, label, shortName, valid, covers, mine, remember, replace, picker, autosave, savedLine, itemsHtml, day };
})();
