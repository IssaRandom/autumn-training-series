"""iOS address-bar test: at several depths, shrink the viewport 844 -> 764 (bar collapses) and back, with scroll
anchoring off (Safari has none), and measure how far the text under the reader moves and how much the page height changes."""
import json
from playwright.sync_api import sync_playwright
BASE = "http://127.0.0.1:8765"
PAGES = ["/advice/new-to-ilca/", "/advice/volos-guide/", "/advice/road-to-volos/",
         "/advice/commonwealth-youth-games/", "/venues/weymouth/", "/camps/volos-worlds-2027/"]
JS_ANCHOR = """() => { const el = document.elementFromPoint(innerWidth/2, innerHeight*0.5);
  window.__a = el; return { H: document.documentElement.scrollHeight, top: el ? el.getBoundingClientRect().top : null, y: scrollY,
  sec: [...document.querySelectorAll('h2')].filter(h => h.getBoundingClientRect().top < innerHeight*.4).map(h => h.textContent.trim().slice(0,40)).pop() || '' }; }"""
JS_AFTER = """() => ({ H: document.documentElement.scrollHeight, top: window.__a ? window.__a.getBoundingClientRect().top : null, y: scrollY })"""
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    for url in PAGES:
        pg.goto(BASE + url, wait_until="networkidle"); pg.wait_for_timeout(1200)
        pg.add_style_tag(content="html,body{overflow-anchor:none!important}")
        H = pg.evaluate("document.documentElement.scrollHeight")
        res = []
        for frac in [x / 10 for x in range(1, 10)]:
            pg.evaluate("Object.defineProperty(window, \"innerHeight\", {configurable: true, get: () => 844}); dispatchEvent(new Event(\"resize\"))"); pg.wait_for_timeout(250)
            pg.evaluate(f"scrollTo(0, {int(H * frac)})"); pg.wait_for_timeout(350)
            a = pg.evaluate(JS_ANCHOR)
            pg.evaluate("Object.defineProperty(window, \"innerHeight\", {configurable: true, get: () => 764}); dispatchEvent(new Event(\"resize\"))"); pg.wait_for_timeout(350)
            c = pg.evaluate(JS_AFTER)
            if a["top"] is not None and c["top"] is not None:
                res.append((int(frac * 100), a["sec"], round(c["top"] - a["top"]), c["H"] - a["H"]))
        bad = [r for r in res if abs(r[2]) > 30]
        print(url, "page", H, "px | text moved >30px at", len(bad), "of", len(res), "depths")
        for r in res: print("   ", f"{r[0]}%", f"moved {r[2]:+}px", f"height {r[3]:+}px", r[1])
    b.close()
