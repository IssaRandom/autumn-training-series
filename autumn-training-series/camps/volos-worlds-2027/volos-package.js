/* Volos coaching package page (Kai's [02] copy). Small page script: phone book bar, and "Add the residential / charter" links that pre-tick the interest form.
   The shared bits (videos, drone loop, day tiles, contact form) come from advice/volos-guide/volos-guide.js. */
(() => {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  /* nav, contents bar, progress, title reveal and header hide now come from advice.js + article.js (3 Dec) */
  const book = $("[data-bar]"), hero = $(".vp-hero"), form = $("#interest");
  const upd = () => {
    const past = hero.getBoundingClientRect().bottom < 0, near = form.getBoundingClientRect().top < innerHeight;
    book.classList.toggle("is-on", past && !near);
  };
  let raf = 0;
  addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; upd(); }); }, { passive: true });
  addEventListener("resize", upd); upd();

  /* programme line fills as you read */
  const prog = $("[data-prog]");
  if (prog) {
    /* 3 Dec: big outline dates from Kai's headings ("18-22 August | …"), and a boat that sails down the line */
    const lis = [...prog.children];
    lis.forEach(li => {
      const m = (li.querySelector(".vp-prog__h strong") || li).textContent.match(/^(\d+(?:-\d+)?)\s+August/);
      if (m) li.insertAdjacentHTML("afterbegin", `<span class="vp-prog__big" aria-hidden="true">${m[1].replace("-", "–")}<em>Aug</em></span>`);
    });
    prog.insertAdjacentHTML("afterbegin", '<span class="vp-prog__boat" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M10 3c4.5 3 7 7 7.4 12H10z"/><path d="M9 3h1v12H9z"/><path d="M4 16h16c-.6 1.8-1.8 3-3.6 3H7.4C5.8 19 4.6 17.9 4 16z"/></svg></span>');
    const boat = prog.querySelector(".vp-prog__boat");
    const pu = () => {
      const r = prog.getBoundingClientRect(), line = innerHeight * .6;
      const p = Math.min(1, Math.max(0, (line - r.top) / r.height));
      prog.style.setProperty("--p", p.toFixed(3));
      boat.style.transform = `translate3d(0, ${(p * (r.height - 20)).toFixed(1)}px, 0)`;
      let now = -1;
      lis.forEach((li, i) => { const past = li.getBoundingClientRect().top < line; li.classList.toggle("is-past", past); if (past) now = i; });
      lis.forEach((li, i) => li.classList.toggle("is-now", i === now));
    };
    addEventListener("scroll", () => requestAnimationFrame(pu), { passive: true }); pu();
  }

  /* "Add the residential / charter" → tick that option in the interest form */
  $$("[data-want]").forEach(a => a.addEventListener("click", () => {
    const box = $(`[data-opt="${a.dataset.want}"]`); if (box) box.checked = true;
  }));

  $$("[data-nights] li").forEach((li, i) => li.style.setProperty("--n", i * 70));

  /* reveals that replay */
  const rev = $$(".vp-inc li, [data-nights], .vp-duty, .vp-why__card");
  if ("IntersectionObserver" in window && !reduce) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) e.target.classList.add("is-in"); }), { rootMargin: "0px 0px -12% 0px" });
    const out = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) e.target.classList.remove("is-in"); }), { rootMargin: "60px 0px" });
    rev.forEach(el => { io.observe(el); out.observe(el); });
  } else rev.forEach(el => el.classList.add("is-in"));
})();
