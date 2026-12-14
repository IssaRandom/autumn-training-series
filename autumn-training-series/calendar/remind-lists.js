/* Email deadline reminders: the lists people can join (14 Dec 2026, James).
   A list is a key the Apps Script understands too (apps-script/Code.gs, remindItems_):
     ev:<event id>  every deadline row whose `of` is that event (e.g. ev:i6-youth-euros)
     rig:4|6|7      every deadline for that rig
   New deadline rows in data/events.js (type "deadline", with `of`) join their lists on their own,
   so National Open entry deadlines only need adding there when the dates are firm.
   We email at 9am (UK time) the day before each deadline. */
(function () {
  const EV = window.BTS_EVENTS || [];
  const byId = Object.fromEntries(EV.map(e => [e.id, e]));
  const pad = n => String(n).padStart(2, "0");
  const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const deadlines = () => EV.filter(e => e.type === "deadline").sort((a, b) => a.start < b.start ? -1 : 1);
  // An email can still go out if the deadline is at least tomorrow
  const upcoming = list => list.filter(d => d.start > todayIso());

  function itemsFor(key) {
    const [kind, v] = String(key).split(":");
    if (kind === "ev") return deadlines().filter(d => d.of === v);
    if (kind === "rig") return deadlines().filter(d => (d.rigs || []).includes(Number(v)));
    return [];
  }
  function label(key) {
    const [kind, v] = String(key).split(":");
    if (kind === "rig") return `All ILCA ${v} deadlines`;
    const e = byId[v];
    return e ? e.name.replace(/^ILCA (?=Senior|U21)/, "") : v;
  }
  /* Every list with at least one deadline still to come: rigs first, then events by date */
  function all() {
    const keys = ["rig:4", "rig:6", "rig:7"];
    const evs = [...new Set(deadlines().map(d => d.of).filter(Boolean))]
      .filter(id => byId[id]).sort((a, b) => byId[a].start < byId[b].start ? -1 : 1);
    return keys.concat(evs.map(id => "ev:" + id))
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
      const base = ev.name.replace(/^ILCA (?=Senior|U21)/, "");
      if (n.startsWith(base + " ")) n = n.slice(base.length + 1);
      else if (n.startsWith(ev.name + " ")) n = n.slice(ev.name.length + 1);
      n = n.charAt(0).toUpperCase() + n.slice(1);
    }
    return n;
  }
  const valid = k => /^(ev:[a-z0-9-]{1,40}|rig:[467])$/.test(k);

  /* What this browser has joined, so the panel can say "you're on the list" next time.
     The real list lives in the sheet; removing happens from the link in every email. */
  const STORE = "bts.remind";
  const mine = () => { try { return JSON.parse(localStorage.getItem(STORE)) || { email: "", lists: [] }; } catch (e) { return { email: "", lists: [] }; } };
  const remember = (email, lists) => {
    const m = mine();
    const next = { email, lists: email === m.email ? [...new Set(m.lists.concat(lists))] : lists };
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch (e) { /* private mode */ }
    return next;
  };

  window.BTSRemind = { all, keyFor, itemsFor, upcoming, merged, label, shortName, valid, mine, remember };
})();
