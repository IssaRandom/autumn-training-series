/* Save as PDF (James, 30 Dec 2026), on the Camp Reports and the private sailor reports. Three versions: printer friendly, dyslexia
   mode, as on the website. The files are made beforehand by tools/recap/report_pdfs.py and sealed like the report itself, so they
   look the same from every phone. report.js and sailors.js put the buttons in and say how to unlock a file.
   iPhone and iPad: the share sheet (Save to Files, Print, WhatsApp). Everything else: a normal download. */
(() => {
  const line = p => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ARROW = line('<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>'), CLOSE = line('<path d="M6 6l12 12M18 6 6 18"/>');
  // tiny drawings of the three pages
  const sheet = (bg, card, edge, ink, top) => `<svg viewBox="0 0 58 76" aria-hidden="true"><rect width="58" height="76" fill="${bg}"/>${top}${[26, 50].map(y => `<rect x="7" y="${y}" width="44" height="20" rx="2.5" fill="${card}" stroke="${edge}"/><circle cx="13.5" cy="${y + 6.5}" r="2.7" fill="${ink}"/><path d="M19 ${y + 6.5}h20M12 ${y + 12}h33M12 ${y + 16}h25" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>`).join("")}</svg>`;
  const KINDS = [
    ["print", "Printer friendly", "White paper, no background picture", "printer friendly", sheet("#fff", "#fff", "#b9c8de", "#2463eb", '<path d="M7 11h24M7 17h36" stroke="#0a1830" stroke-width="2.4" stroke-linecap="round"/>')],
    ["easy", "Dyslexia mode", "Dyslexic font, bigger, on pale yellow", "dyslexia mode", sheet("#fff", "#fdf0b4", "#e6d99a", "#1c4fc0", '<path d="M7 11h24M7 17h36" stroke="#1d2b40" stroke-width="3" stroke-linecap="round"/>')],
    ["site", "As on the website", "With the pictures and colours", "website look", sheet("#1b4f86", "#fff", "#fff", "#2463eb", '<path d="M0 22 12 10l9 8L36 4l22 18z" fill="#8fb5ff"/><path d="M36 4v18" stroke="#fff" stroke-width="1.5"/>')],
  ];
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  function choose(o, from) {
    const box = document.createElement("dialog"), got = {};
    box.className = "pdf-pop"; box.setAttribute("aria-labelledby", "pdf-h");
    box.innerHTML = `<header><h2 id="pdf-h">Save as PDF</h2><button class="pdf-x" type="button" aria-label="Close">${CLOSE}</button></header>
      <div class="pdf-opts">${KINDS.filter(k => o.ids[k[0]]).map(([id, t, s, , pic]) => `<button class="pdf-o" type="button" data-pdf="${id}">${pic}<span><b>${t}</b><small>${s}</small></span>${ARROW}</button>`).join("")}</div>
      <p class="pdf-msg" role="status"></p>`;
    const msg = box.querySelector(".pdf-msg");
    // fetched as soon as the window opens: the share sheet only opens straight after a tap. A failed one is tried again on the tap
    const get = id => got[id] || (got[id] = o.load(o.ids[id]).then(b => new Blob([b], { type: "application/pdf" })).catch(e => { delete got[id]; throw e; }));
    KINDS.forEach(([id]) => { if (o.ids[id]) get(id).catch(() => {}); });
    box.addEventListener("click", async e => {
      if (e.target === box || e.target.closest(".pdf-x")) return box.close();
      const b = e.target.closest("[data-pdf]"); if (!b || b.classList.contains("is-busy")) return;
      b.classList.add("is-busy"); msg.textContent = "";
      try {
        const kind = KINDS.find(k => k[0] === b.dataset.pdf), name = `${o.name} - ${kind[3]}.pdf`.replace(/[\\/:*?"<>|#]/g, ""), file = new File([await get(kind[0])], name, { type: "application/pdf" });
        const link = () => { const a = document.createElement("a"), u = a.href = URL.createObjectURL(file); a.download = name; box.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); msg.textContent = "Saved. Look in your downloads."; };
        if (ios && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(x => { if (x.name !== "AbortError") link(); });
        else link();
      } catch (x) { msg.textContent = "Couldn't load the PDF. Check your signal and try again."; }
      b.classList.remove("is-busy");
    });
    box.addEventListener("keydown", e => { if (e.key === "Escape") e.stopPropagation(); });   // closes this window, not the report behind it
    box.addEventListener("close", () => { box.remove(); from.focus({ preventScroll: true }); });
    document.body.append(box); box.showModal();
  }

  window.BTSPdf = {
    small: () => `<button class="dr-x dr-pdf" type="button" aria-label="Save as PDF" title="Save as PDF" data-save-pdf><i>PDF</i></button>`,
    button: cls => `<button class="${cls} pdf-btn" type="button" data-save-pdf>${ARROW}Save as PDF</button>`,
    wire: (box, o) => box.querySelectorAll("[data-save-pdf]").forEach(b => b.addEventListener("click", () => choose(o, b))),
  };
})();
