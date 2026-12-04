/* Website question forms (4 Dec 2026, Kai): every form[data-contact] sends to the booking Apps Script
   ("contact" action), which saves it on the "Website contacts" tab and emails James and Kai; we answer by email.
   The "Message James" panels stay on WhatsApp, so people get two ways in.
   Each question carries where it came from: the form's label (data-contact), the page, the section it sits in,
   and the page the person was on before. If sending fails (or the script hasn't been redeployed yet), the form
   offers WhatsApp with the message written out instead, so no question is lost.
   On localhost nothing is sent unless the URL has ?live=1 (same rule as the booking pages). */
(() => {
  const API = (window.BTS_BOOKING && window.BTS_BOOKING.api) ||
    "https://script.google.com/macros/s/AKfycbzNqYWLGQAdU0Hi_5mqaOOegH9W2a8ZtYrN0NTKkC9h8Vr-Aa3lzxcIJsTfetAMBHKZGg/exec";
  const WA = "447503175777", GROUP = "https://chat.whatsapp.com/Ela5XJPNzAq9mNSzR45p3q";
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !/[?&]live=1/.test(location.search);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* The page someone came from: another page on this site, or another site (search engine, Facebook…). */
  const cameFrom = () => {
    const r = document.referrer;
    if (!r) return "Typed in, a bookmark or an app";
    try { const u = new URL(r); return u.host === location.host ? "This site: " + u.pathname : u.host + u.pathname; } catch (e) { return r.slice(0, 200); }
  };

  document.querySelectorAll("form[data-contact]").forEach(form => {
    const el = n => form.elements[n];
    const out = form.querySelector("[data-contact-msg]");
    const btn = form.querySelector('button[type="submit"]');
    const call = el("call"), phone = el("phone");
    if (call && phone) call.addEventListener("change", () => {
      form.classList.toggle("wants-call", call.checked);
      phone.required = call.checked;
      if (call.checked) phone.focus();
    });
    form.addEventListener("submit", async e => {
      e.preventDefault();
      const v = n => (el(n) && el(n).value ? el(n).value.trim() : "");
      for (const n of ["name", "email"]) {
        const f = el(n);
        if (f && (!f.value.trim() || !f.checkValidity())) { f.required = true; f.reportValidity(); f.focus(); return; }
      }
      if (call && call.checked && !v("phone")) { phone.required = true; phone.reportValidity(); phone.focus(); return; }

      const interests = [...form.querySelectorAll('fieldset input[type="checkbox"]:checked')].map(x => x.parentElement.textContent.trim());
      const sec = form.closest("section[id], [id]");
      const body = {
        action: "contact",
        name: v("name"), email: v("email"), phone: v("phone"), call: !!(call && call.checked),
        topic: v("topic"), interests: interests.join(", "), message: v("msg"),
        source: form.dataset.contact || document.title, page: location.pathname,
        section: sec ? sec.id : "", came_from: cameFrom(),
        website: v("website"),   // honeypot: people never see it
      };
      /* WhatsApp fallback with the same message written out */
      const wa = `https://wa.me/${WA}?text=` + encodeURIComponent([`Hi James, it's ${body.name}.`, `(${body.source})`,
        body.topic ? `About: ${body.topic}.` : "", body.interests ? `Interested in: ${body.interests}.` : "", body.message,
        `Email: ${body.email}`, body.call ? `Please call me on ${body.phone}.` : ""].filter(Boolean).join("\n"));

      btn.disabled = true; const lab = btn.textContent; btn.textContent = "Sending…";
      out.classList.remove("is-err", "is-ok");
      try {
        let res;
        if (local) { await new Promise(r => setTimeout(r, 600)); res = { ok: true }; console.info("[contact] localhost: not sent", body); }
        else res = await (await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })).json();
        if (!res.ok) throw new Error(res.error || "Not sent");
        out.classList.add("is-ok");
        out.innerHTML = `Thanks ${esc(body.name.split(" ")[0])}, your question is with us. We’ll reply by email to <b>${esc(body.email)}</b>${body.call ? " and call you to arrange a time" : ""}.` +
          `<br>For updates before anyone else, <a href="${GROUP}" target="_blank" rel="noopener noreferrer">join our WhatsApp information group</a>.`;
        form.reset(); form.classList.remove("wants-call");
        btn.textContent = "Sent ✓";
        setTimeout(() => { btn.disabled = false; btn.textContent = lab; }, 4000);
      } catch (err) {
        out.classList.add("is-err");
        out.innerHTML = `Sorry, that didn’t send. <a href="${wa}" target="_blank" rel="noopener">Send it to James on WhatsApp instead</a> (your message is written out for you), or try again in a minute.`;
        btn.disabled = false; btn.textContent = lab;
      }
    });
  });
})();
