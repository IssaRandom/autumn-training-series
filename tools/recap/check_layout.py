"""Measure a report's spacing: python tools/recap/check_layout.py recaps/<slug>/YYYY-MM-DD.html [more.html]
Fails if any gap between neighbouring cards differs, anything runs off the side, or a card has a big empty bottom.
Run camp_notes.py first if recap.css or report.css changed (the site check reads camps/report.css). --shots saves pictures."""
import pathlib, re, sys
from concurrent.futures import ThreadPoolExecutor
from playwright.sync_api import sync_playwright

JS = """() => { const out = {gaps: [], blank: [], over: 0};
 const kids = e => [...e.children].map(c => c.getBoundingClientRect());
 document.querySelectorAll('.cards,.col,.grp').forEach(e => { const k = kids(e); for (let i = 1; i < k.length; i++) out.gaps.push(Math.round(k[i].top - k[i-1].bottom)); });
 document.querySelectorAll('.row').forEach(e => { const [a, b] = kids(e); out.gaps.push(Math.round(b.left > a.right ? b.left - a.right : b.top - a.bottom)); });
 document.querySelectorAll('.card').forEach(c => { const r = c.getBoundingClientRect(), l = c.lastElementChild.getBoundingClientRect();
   out.blank.push([c.querySelector('.n').textContent, Math.round(r.bottom - l.bottom - parseFloat(getComputedStyle(c).paddingBottom) - 1)]); });
 out.over = [...document.querySelectorAll('.cards *')].filter(e => !e.closest('.tb') && e.getBoundingClientRect().right > innerWidth + 1).length;
 return out; }"""


SITE = pathlib.Path(__file__).resolve().parents[2] / "autumn-training-series"


def check(job):
    """One report in one place: "page" = the standalone .html, "site" = the same cards with the camp page's own CSS."""
    path, where = pathlib.Path(job[0]).with_suffix(".html").resolve(), job[1]
    msgs, ok = [], True
    with sync_playwright() as p:
        b = p.chromium.launch()
        for w in (1080, 375):
            pg = b.new_page(viewport={"width": w, "height": 900})
            pg.goto(path.as_uri(), wait_until="networkidle")
            if where == "site":
                cards = pg.evaluate("document.querySelector('.cards').outerHTML")
                camp = SITE / "camps" / path.parent.name / "index.html"
                css = [c.split("?")[0] for c in re.findall(r'<link[^>]+href="([^"]+\.css[^"]*)"', camp.read_text(encoding="utf-8")) if not c.startswith("http")]
                pg.evaluate("h => { document.querySelectorAll('style').forEach(s => s.remove()); document.body.innerHTML = '<div class=\"dr-open\" style=\"position:static;transform:none;opacity:1\"><div class=\"dr-sheet\"><div class=\"rc\">' + h + '</div></div></div>'; }", cards)
                for c in css:
                    pg.add_style_tag(path=str(SITE / c.lstrip("/") if c.startswith("/") else (camp.parent / c).resolve()))
            pg.evaluate("document.fonts.ready.then(() => 1)")
            m = pg.evaluate(JS)
            big = [x for x in m["blank"] if x[1] > 120]
            good = len(set(m["gaps"])) == 1 and not m["over"] and not big
            ok &= good
            msgs.append(f"{'OK  ' if good else 'FAIL'} {path.stem} {where} {w}px gaps={sorted(set(m['gaps']))} off-side={m['over']} most-empty={max(x[1] for x in m['blank'])}px{' cards ' + str(big) if big else ''}")
            if "--shots" in sys.argv:
                pg.screenshot(path=str(path.with_name(f"{path.stem}.{where}{w}.check.png")), full_page=True)
        b.close()
    return ok, msgs


if __name__ == "__main__":
    with ThreadPoolExecutor(4) as ex:
        res = list(ex.map(check, [(a, w) for a in sys.argv[1:] if not a.startswith('--') for w in ("page", "site")]))
    print("\n".join(m for _, ms in res for m in ms))
    sys.exit(0 if all(o for o, _ in res) else 1)
