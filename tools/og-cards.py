#!/usr/bin/env python3
"""Link-preview cards (1200x630) for every public page.

Each card = the page's own photo, navy fade, the BTS wordmark, a kicker, the title, one line,
and the positioning line. Rendered with Playwright (Chromium) so the real site fonts are used.

  python tools/og-cards.py            # render every card, write tools/og-cards.json
  python tools/og-cards.py camps      # only cards whose key contains "camps"

Writes  autumn-training-series/assets/og/<name>.jpg  and  tools/og-cards.json
({page: {"img": "/assets/og/<name>.jpg", "alt": "..."}}), which tools/seo-head.py reads.
Run tools/seo-head.py afterwards to put the tags in the pages.
New page? Add a line to PAGES. Camp pages are picked up from data/camps.js automatically.
"""
import html, json, os, re, sys, tempfile, pathlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "autumn-training-series")
OUT = os.path.join(ROOT, "assets", "og")
LINE = "Coached by two British Sailing Squad sailors."
SOLO_LINE = "British Sailing Squad coaching."  # a camp with one coach ("coaches" in data/camps.js)

# page -> (card name, photo under ROOT, kicker, title, one line, photo credit or "")
PAGES = {
    "": ("home", "assets/images/hero-sailing-2048.jpg", "ILCA 4 & 6 coaching · Poole & Weymouth",
         "Beyond the Shift", "Training camps, a season calendar and free guides from James Foster and Kai Wolgram.", ""),
    "camps/christmas-camp-2026/sailors/": ("christmas-camp-sailors", "img/camps/christmas-tree.webp", "Christmas Camp 2026",
         "Your camp report", "Open it with the passcode in your message.", ""),
    "camps/new-year-camp-1-2026/sailors/": ("new-year-camp-1-sailors", "img/camps/harbour-dec-1200.webp", "New Year's Camp 2026",
         "Your camp report", "Open it with the passcode in your message.", ""),
    "advice/": ("advice", "img/camps/upwind-1200.webp", "Free guides",
                "ILCA advice", "Starting out, moving up, selection and venues. Written by coaches who still race.", "Photo: James Foster"),
    "advice/new-to-ilca/": ("new-to-ilca", "advice/new-to-ilca/bts-training-1400.webp", "Free guide · Sailors & parents",
                            "New to ILCAs", "Which rig, buying a boat, boatwork, towing, and UK training and racing.", "Photo: James Foster"),
    "advice/commonwealth-youth-games/": ("commonwealth-youth-games-malta", "advice/commonwealth-youth-games/mellieha-bay-1600.webp",
                                         "Free guide · Optimist & ILCA 4", "Commonwealth Youth Games: Malta 2027",
                                         "Who can sail, which Home Country, and how to apply by 4 January 2027.", "Photo via World Sailing", ""),  # no coaching line: this guide is information, not a camp (James, 31 Dec)
    "advice/volos-guide/": ("volos-guide", "advice/volos-guide/img/fleet-volos-800.webp", "Free guide · Parents & sailors",
                            "Guide to Volos", "The 2027 ILCA 6 Youth Worlds: entry, travel, accommodation, charter and measurement.",
                            "Photo: Nikos Zagas / ZAGAS Photography"),
    "camps/volos-worlds-2027/": ("volos-worlds-2027", "advice/road-to-volos/img/volos-bay-1400.webp", "ILCA 6 Youth Worlds · 18–29 Aug 2027",
                            "Coaching in Volos", "5 days of pre-training, a rest day and 6 days of race support. Residential and charter available.",
                            "Photo: Tsints, CC BY-SA 3.0"),
    "advice/road-to-volos/": ("road-to-volos", "advice/road-to-volos/img/volos-1600.webp", "2027 programme · ILCA 4 & 6",
                              "The road to Volos", "February to August 2027, built towards the ILCA 6 Youth Worlds. Every camp books online.",
                              "Photo: Tsints, CC BY-SA 3.0"),
    "venues/": ("venues", "venues/photos/portland-1024.webp", "Venue guides",
                "Know the venue", "What each wind direction does, tide and swell, launching, and a weekend guide for parents.", "Photo: Portland Port"),
    "venues/weymouth/": ("weymouth", "venues/photos/portland-1024.webp", "Venue guide · WPNSA",
                         "Weymouth & Portland", "Which side pays in each breeze, tide and swell, launching, and a guide for parents.", "Photo: Portland Port"),
    "camps/": ("camps", "img/camps/plane-1200.webp", "ILCA 4 & 6 · Poole, Weymouth, Volos",
               "Training camps", "Winter 2026/27 and the summer 2027 road to Volos, on one page.", "Photo: James Foster"),
    "gallery/": ("gallery", "img/camps/fleet-dec-2000.webp", "ILCA 4 & 6 training camps",
                 "Camp photos", "Our ILCA 4 and 6 sailors on the water at Poole.", "Photo: Beyond the Shift"),
    "calendar/": ("calendar", "img/camps/cliffs-1200.webp", "Season calendar 2026/27",
                  "The UK ILCA calendar", "National Opens, championships, internationals, selection deadlines and our camps. One page.", "Photo: James Foster"),
}

TEMPLATE = """<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Montserrat:wght@500;700;800&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}
html,body{width:1200px;height:630px;overflow:hidden;background:#050e22}
.card{position:relative;width:1200px;height:630px;font-family:Montserrat,sans-serif;color:#fff}
.ph{position:absolute;inset:0 0 0 __PHL__px;background:url("__PHOTO__") center/cover no-repeat;-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 260px);mask-image:linear-gradient(90deg,transparent 0,#000 260px)}
.fade{position:absolute;inset:0;background:
  linear-gradient(90deg,rgba(5,14,34,.96) 0%,rgba(5,14,34,.86) 38%,rgba(5,14,34,.35) 70%,rgba(5,14,34,.1) 100%),
  linear-gradient(0deg,rgba(5,14,34,.85) 0%,rgba(5,14,34,0) 30%)}
.in{position:absolute;inset:0;padding:54px 64px 0;display:flex;flex-direction:column}
.mark{font-weight:800;font-size:28px;letter-spacing:-.01em}.mark b{color:#8fb5ff}
.kick{align-self:flex-start;margin-top:auto;background:#2463eb;border-radius:999px;padding:9px 18px 8px;
  font-weight:700;font-size:19px;letter-spacing:.08em;text-transform:uppercase}
h1{font-family:"Barlow Condensed",sans-serif;font-weight:800;text-transform:uppercase;line-height:.92;
  font-size:__SIZE__px;margin-top:20px;max-width:820px;letter-spacing:.005em;text-wrap:balance}
p{font-weight:500;font-size:27px;line-height:1.3;color:#d5e0f5;max-width:700px;margin-top:18px;text-wrap:pretty}
.foot{margin-top:34px;height:74px;display:flex;align-items:center;justify-content:space-between;
  border-top:3px solid #2463eb;font-size:20px;font-weight:700;color:#fff}
.foot span{color:#8fb5ff;margin-left:auto}
.card:has(.rp) h1{max-width:690px}   /* the report cards sit on the right: keep the title clear of them */
.rp{position:absolute;right:58px;top:118px;width:400px;height:400px;perspective:900px}
.rp .d{position:absolute;width:196px;height:248px;padding:16px;border-radius:16px;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;
  background:linear-gradient(160deg,#2463eb,#0b2a59 58%,#03132e);border:1px solid rgba(143,181,255,.4);
  box-shadow:0 26px 50px rgba(0,0,0,.55),inset 0 0 0 1px rgba(255,255,255,.1)}
.rp .d:nth-child(1){right:0;top:0;transform:rotateY(-14deg) rotateX(6deg) rotate(8deg)}
.rp .d:nth-child(2){right:150px;top:52px;transform:rotateY(12deg) rotateX(4deg) rotate(-7deg)}
.rp .holo{position:absolute;inset:0;mix-blend-mode:color-dodge;opacity:.5;
  background:repeating-linear-gradient(115deg,#ff5fa2 0%,#ffd36e 7%,#6dffb8 14%,#59c7ff 21%,#a98bff 28%,#ff5fa2 35%) 30% 30%/420% 420%,
    repeating-radial-gradient(circle at 30% 30%,rgba(255,255,255,.16) 0 1px,transparent 1px 4px);
  -webkit-mask-image:linear-gradient(160deg,#000 10%,rgba(0,0,0,.3) 55%,#000 95%);mask-image:linear-gradient(160deg,#000 10%,rgba(0,0,0,.3) 55%,#000 95%)}
.rp .sheen{position:absolute;inset:-20%;background:linear-gradient(105deg,transparent 38%,rgba(255,255,255,.5) 48%,rgba(255,255,255,.12) 54%,transparent 62%)}
.rp .d:nth-child(2) .sheen{background:linear-gradient(105deg,transparent 52%,rgba(255,255,255,.4) 60%,rgba(255,255,255,.1) 65%,transparent 72%)}
.rp .n{position:relative;font-family:"Barlow Condensed",sans-serif;font-weight:800;font-size:76px;line-height:.8;text-shadow:0 6px 18px rgba(0,0,0,.45)}
.rp .n small{display:inline-block;margin-bottom:8px;padding:4px 8px;border-radius:6px;background:rgba(3,19,46,.7);font:800 13px/1 Montserrat,sans-serif;letter-spacing:2px;text-shadow:none}
.rp .n em{display:block;font-style:normal;font-size:34px;color:#dbe7ff}
.rp b{position:relative;display:block;margin-top:8px;font-size:17px}
.rp i{position:relative;display:block;margin-top:3px;font-style:normal;font-size:13px;font-weight:700;color:#c9d8f5}
.rp .lk{position:absolute;top:12px;right:12px;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:rgba(3,19,46,.55);box-shadow:inset 0 0 0 1px rgba(255,255,255,.3)}
.rp .tag{position:absolute;left:96px;top:336px;padding:8px 16px;border-radius:999px;background:#fff;color:#03132e;font-weight:800;font-size:18px;
  box-shadow:0 10px 24px rgba(0,0,0,.4)}
.cr{position:absolute;right:16px;top:14px;font-size:13px;font-weight:500;color:rgba(255,255,255,.75);
  text-shadow:0 1px 3px rgba(0,0,0,.6)}
</style></head><body><div class="card"><div class="ph"></div><div class="fade"></div>
<div class="in"><div class="mark">Beyond the <b>Shift</b></div><div class="kick">__KICK__</div><h1>__TITLE__</h1><p>__LINE__</p>
<div class="foot">__POS__<span>beyondtheshift.co.uk</span></div></div>__REPORTS____CREDIT__</div></body></html>"""

LOCK = ('<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#fff" stroke-width="2.2"><rect x="5" y="11" width="14" height="10" rx="2"/>'
        '<path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>')


def reports(rel):
    """Camp pages with Camp Reports (James, 20 Dec): the latest two report cards, holographic foil caught mid-shimmer,
    over the photo. Public counts only (dates, key points, photos); the photos themselves stay locked."""
    m = re.match(r"camps/([^/]+)/$", rel)
    f = m and os.path.join(ROOT, "camps", m[1], "report", "data.json")
    if not f or not os.path.exists(f):
        return "", 0
    days = json.load(open(f, encoding="utf-8")).get("days", [])[-2:]
    cards = []
    for d in days:
        wd, dd, mon = d["short"].split(" ")
        meta = " · ".join(x for x in [f'{d["cards"]} key points' if d.get("cards") else "", f'{d["photos"]} photos' if d.get("photos") else ""] if x)
        cards.append(f'<div class="d"><div class="holo"></div><div class="sheen"></div><div class="lk">{LOCK}</div>'
                     f'<div class="n"><small>{html.escape(wd.upper())}</small><br>{html.escape(dd)}<em>{html.escape(mon.upper())}</em></div>'
                     f'<b>{"Camp Report" if d.get("cards") else "Photos"}</b><i>{html.escape(meta)}</i></div>')
    return f'<div class="rp">{"".join(cards)}<div class="tag">Camp Reports · {len(json.load(open(f, encoding="utf-8"))["days"])} days</div></div>', len(days)


def camp_pages():
    det = open(os.path.join(ROOT, "data", "camps.js"), encoding="utf-8").read()
    details = json.loads(det[det.index("{", det.index("BTS_CAMP_DETAILS")):det.rstrip().rstrip(";").rindex("}") + 1])
    ev = open(os.path.join(ROOT, "data", "events.js"), encoding="utf-8").read()
    venues = {}
    for line in ev.splitlines():
        f = dict(re.findall(r'(\w+): "([^"]*)"', line))
        if f.get("id"):
            venues[f["id"]] = f.get("venue", "")
    out = {}
    for cid, d in details.items():
        if not d.get("slug") or not os.path.isdir(os.path.join(ROOT, "camps", d["slug"])):
            continue
        title = d["title"].replace("Winter Training Series - ", "")
        place = {"WPNSA": "WPNSA, Weymouth", "Hayling Island SC (TBC)": "Hayling Island", "Royal Lymington YC (TBC)": "Lymington"}.get(venues.get(cid, ""), "Poole Yacht Club")
        out[f"camps/{d['slug']}/"] = (d["slug"], f"img/camps/{d.get('photo') or 'fleet'}-1200.webp",
                                      f"Training camp · {place}", title, f"{d['date']} · ILCA 4 & 6 · coached by {' and '.join(d.get('coaches') or ['James Foster', 'Kai Wolgram'])}.",
                                      d.get("credit") or "Photo: James Foster", SOLO_LINE if len(d.get("coaches") or "12") == 1 else LINE)
    return out


def main():
    only = sys.argv[1] if len(sys.argv) > 1 else ""
    pages = {**PAGES, **camp_pages()}
    os.makedirs(OUT, exist_ok=True)
    index_path = os.path.join(HERE, "og-cards.json")
    index = json.load(open(index_path, encoding="utf-8")) if os.path.exists(index_path) else {}
    e = lambda s: html.escape(s)
    with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1200, "height": 630})
        for rel, (name, photo, kick, title, line, credit, *foot) in pages.items():
            if only and only not in (rel or "home"):
                continue
            src = pathlib.Path(os.path.join(ROOT, photo)).resolve()
            if not src.exists():
                print("MISSING photo", photo, "for", rel or "/")
                continue
            size = 104 if len(title) <= 18 else 88 if len(title) <= 28 else 74
            doc = (TEMPLATE.replace("__PHOTO__", src.as_uri()).replace("__KICK__", e(kick)).replace("__TITLE__", e(title))
                   .replace("__LINE__", e(line)).replace("__POS__", e(foot[0] if foot else LINE)).replace("__SIZE__", str(size)).replace("__PHL__", "380" if rel.startswith("camps/") else "0")
                   .replace("__REPORTS__", reports(rel)[0])
                   .replace("__CREDIT__", f'<div class="cr">{e(credit)}</div>' if credit else ""))
            f = os.path.join(tmp, name + ".html")
            open(f, "w", encoding="utf-8").write(doc)
            pg.goto(pathlib.Path(f).as_uri())
            pg.evaluate("document.fonts.ready")
            pg.wait_for_load_state("networkidle")
            out = os.path.join(OUT, name + ".jpg")
            pg.screenshot(path=out, type="jpeg", quality=86)
            index[rel] = {"img": f"/assets/og/{name}.jpg", "alt": f"{title}: {line}"}
            print("card", rel or "/", "->", out, os.path.getsize(out) // 1024, "KB")
        b.close()
    json.dump(dict(sorted(index.items())), open(index_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
