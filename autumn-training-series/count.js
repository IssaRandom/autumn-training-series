/* Beyond the Shift: page counting (26 Dec 2026). Cloudflare Web Analytics: totals only, no cookies.
   - Loaded by the pages themselves, not switched on for everything in Cloudflare, so three things hold:
     1. nobody is counted who pressed the button on the privacy page (localStorage "bts-no-count"), or whose browser
        sends Do Not Track or Global Privacy Control;
     2. private pages are never counted (their addresses carry personal keys): sailor reports, reminders, account;
     3. previews on this computer are never counted.
   - The privacy page is not counted either, so pressing the button there stops everything at once.
   - TOKEN is public (it is in every page's code by design). Empty = counting is off everywhere.
   What the privacy page says must match this file. tools/nav.py puts this file on the pages. */
(() => {
  "use strict";
  const TOKEN = "0515d09ca02745439f143f4ee335a509", HOST = /^(www\.)?beyondtheshift\.co\.uk$/, KEY = "bts-no-count";
  const PRIVATE = /^\/(privacy|account|reminders)(\/|$)|\/sailors(\/|$)/;
  const asked = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === "1";
  const off = () => { try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; } };
  const allowed = (host, path) => !!TOKEN && HOST.test(host) && !PRIVATE.test(path) && !asked() && !off();
  window.BTScount = { allowed };

  if (allowed(location.hostname, location.pathname)) {
    const s = document.createElement("script");
    s.type = "module";
    s.src = "https://static.cloudflareinsights.com/beacon.min.js";
    s.setAttribute("data-cf-beacon", JSON.stringify({ token: TOKEN }));
    document.head.append(s);
  }

  /* The button on the privacy page */
  const btn = document.querySelector("[data-count-toggle]"), say = document.querySelector("[data-count-state]");
  if (!btn || !say) return;
  const show = () => {
    btn.hidden = asked();
    btn.textContent = off() ? "Count my visits again" : "Don\u2019t count my visits";
    say.textContent = asked() ? "Your browser asks sites not to track you, so your visits are not counted."
      : off() ? "Your visits are not counted on this device." : "Your visits are included in our totals.";
  };
  btn.addEventListener("click", () => {
    try { off() ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, "1"); }
    catch (e) { say.textContent = "Your browser blocked this choice from being saved."; return; }
    show();
  });
  show();
})();
