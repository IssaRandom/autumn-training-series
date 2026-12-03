"""Scroll usability probe: wheel through each long page, down then up, and measure per step
- which text lines are readable (on screen, not faded, not covered by something painted on top)
- how much of the screen is covered by fixed/sticky chrome
- scroll jacking (actual scroll delta vs the wheel delta), layout height jumps, sideways overflow
- dead scroll (long runs where no new text line becomes readable)
Usage: python -I scrollprobe.py OUTDIR [page ...]"""
import json, sys, os, time
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8765"
PAGES = ["/advice/new-to-ilca/", "/advice/volos-guide/", "/advice/road-to-volos/",
         "/advice/commonwealth-youth-games/", "/venues/weymouth/", "/camps/volos-worlds-2027/"]
OUT = sys.argv[1]
if len(sys.argv) > 2: PAGES = [p for p in PAGES if any(k in p for k in sys.argv[2:])]
STEP = 150

JS = r"""
(dir) => {
  const vw = innerWidth, vh = innerHeight;
  const effOpacity = el => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); o *= +cs.opacity; if (cs.visibility === 'hidden' || cs.display === 'none') return 0; } return o; };
  const paints = el => {
    if (/^(IMG|SVG|VIDEO|CANVAS|IFRAME|PICTURE)$/i.test(el.tagName) || el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg' && el.closest('svg') ) return true;
    const cs = getComputedStyle(el);
    if (cs.backgroundImage && cs.backgroundImage !== 'none') return true;
    const m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean); const a = p.length > 3 ? parseFloat(p[3]) : 1; if (a > .5) return true; }
    if (cs.backdropFilter && cs.backdropFilter !== 'none') return true;
    return false;
  };
  const fixedAnc = el => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return e; } return null; };
  const label = el => { if (!el) return ''; let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; const c = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2); if (c.length) s += '.' + c.join('.'); return s; };
  if (!window.__pp) { const st = document.createElement('style'); st.textContent = '*{pointer-events:auto!important}'; document.head.append(st); window.__pp = st; }
  // nearest heading
  const hs = [...document.querySelectorAll('main h2, article h2, h2')];
  let sec = ''; for (const h of hs) { if (h.getBoundingClientRect().top < vh * .4) sec = h.textContent.trim().slice(0, 50); }
  // text blocks
  if (!window.__blocks) window.__blocks = [...document.querySelectorAll('main p, main li, main h2, main h3, main h4, main td, main th, main figcaption, main blockquote, main dd, main dt')]
      .filter(b => !b.querySelector('p, li, h2, h3, h4, td, blockquote') && b.textContent.trim().length > 2 && !b.closest('nav, [aria-hidden="true"], .season__pin'));
  const lines = [];
  const covers = {};
  window.__blocks.forEach((b, bi) => {
    const br = b.getBoundingClientRect();
    if (br.bottom < 0 || br.top > vh || br.width === 0) return;
    const r = document.createRange(); r.selectNodeContents(b);
    const rects = [...r.getClientRects()].filter(q => q.width > 4 && q.height > 4);
    // merge into lines by y
    const ls = []; rects.forEach(q => { const l = ls.find(l => Math.abs(l.y - (q.top + q.height / 2)) < q.height * .4); if (l) { l.x0 = Math.min(l.x0, q.left); l.x1 = Math.max(l.x1, q.right); } else ls.push({ y: q.top + q.height / 2, x0: q.left, x1: q.right, h: q.height }); });
    ls.sort((a, c) => a.y - c.y);
    const op = effOpacity(b);
    ls.forEach((l, li) => {
      if (l.y < 2 || l.y > vh - 2 || l.x1 < 0 || l.x0 > vw) return;
      let state = 'ok', by = '';
      if (op < .55) state = 'faded';
      else {
        const xs = [l.x0 + 6, (l.x0 + l.x1) / 2, l.x1 - 6].filter(x => x > 0 && x < vw);
        let hidden = 0;
        for (const x of xs) {
          const stack = document.elementsFromPoint(x, l.y);
          for (const e of stack) {
            if (e === b || b.contains(e)) break;
            if (e.contains(b)) continue;
            if (effOpacity(e) < .3) continue;
            if (paints(e)) { hidden++; by = label(fixedAnc(e) || e); break; }
          }
        }
        if (hidden >= 2) state = 'covered';
        if (l.x0 < -2 || l.x1 > vw + 2) state = state === 'ok' ? 'clipped' : state;
      }
      lines.push([bi, li, state, by]);
      if (state === 'covered') covers[by] = (covers[by] || 0) + 1;
    });
  });
  // chrome cover: rows where the top painting element at 3 x positions sits under a fixed/sticky ancestor
  let covRows = 0, rows = 0; const chrome = {};
  for (let y = 4; y < vh; y += 8) {
    rows++; let all = true, who = '';
    for (const x of [vw * .2, vw * .5, vw * .8]) {
      const stack = document.elementsFromPoint(x, y); let hit = null;
      for (const e of stack) { if (effOpacity(e) < .3) continue; if (paints(e)) { hit = e; break; } }
      const fa = hit && fixedAnc(hit);
      // a sticky pin that is itself the content (pinned picture) counts as chrome too: it's not text you scroll past
      if (!fa || (getComputedStyle(fa).position === 'sticky' && fa.getBoundingClientRect().height > vh * .9 && false)) { all = false; break; }
      who = label(fa);
    }
    if (all) { covRows++; chrome[who] = (chrome[who] || 0) + 1; }
  }
  return { y: scrollY, H: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
           vh, sec, lines, covers, cover: covRows / rows, chrome, body: document.body.className };
}
"""

def run(page, url, tag, shots):
    page.goto(BASE + url, wait_until="networkidle")
    page.wait_for_timeout(1500)
    vw = page.viewport_size["width"]; vh = page.viewport_size["height"]
    page.mouse.move(vw / 2, vh / 2)
    steps = []
    nshot = 0; lastshot = -10**9
    for direction in ("down", "up"):
        guard = 0
        while guard < 900:
            guard += 1
            before = page.evaluate("scrollY")
            page.mouse.wheel(0, STEP if direction == "down" else -STEP)
            page.wait_for_timeout(110)
            s = page.evaluate(JS, direction)
            s["dir"] = direction; s["moved"] = s["y"] - before
            steps.append(s)
            bad = sum(1 for l in s["lines"] if l[2] != "ok")
            if (s["cover"] > .4 or bad >= 4) and nshot < shots and abs(s["y"] - lastshot) > vh * 1.2:
                p = os.path.join(OUT, f"{tag}-{direction}-{int(s['y'])}.jpg")
                page.screenshot(path=p, type="jpeg", quality=55)
                nshot += 1; lastshot = s["y"]
            if direction == "down" and s["y"] + vh >= s["H"] - 2 and s["moved"] < 2: break
            if direction == "up" and s["y"] <= 0: break
            if abs(s["moved"]) < 1 and guard > 3:
                # stuck? try once more then leave
                page.mouse.wheel(0, STEP if direction == "down" else -STEP); page.wait_for_timeout(200)
                if abs(page.evaluate("scrollY") - s["y"]) < 1: break
    return steps

def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        for vname, ctxargs in (("phone", dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=1)),
                               ("desk", dict(viewport={"width": 1280, "height": 800}))):
            ctx = b.new_context(**ctxargs)
            pg = ctx.new_page()
            for url in PAGES:
                tag = vname + "-" + url.strip("/").replace("/", "_")
                t = time.time()
                try:
                    steps = run(pg, url, tag, 8)
                except Exception as e:
                    print("ERR", tag, e); continue
                json.dump(steps, open(os.path.join(OUT, tag + ".json"), "w"))
                print(tag, len(steps), "steps", round(time.time() - t), "s", flush=True)
            ctx.close()
        b.close()

main()
