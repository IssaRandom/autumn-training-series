"""The public photo gallery (James, 24 Dec 2026): /gallery/ and the photo wall on the homepage, /camps/ and the camp pages.

    python tools/gallery.py

Reads every camps/<slug>/report/data.json with "open": true (made public by recaps/<slug>/public.txt, see tools/recap/camp_notes.py,
which runs this script itself) and writes gallery/index.html plus the wall between the photo-wall markers in index.html.
tools/camp-pages.py asks wall() for the camp pages. Afterwards, as after camp-pages.py: camp-pages, seo-head, nav, beta-bust.
To take a photo down: delete it from recaps/<slug>/<date>/ and run camp_notes.py again.
"""
import datetime, glob, html, importlib.util, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "autumn-training-series")
e = html.escape


def tool(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), os.path.join(HERE, name + ".py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def camps():
    """Public camps, newest first."""
    det = open(os.path.join(ROOT, "data", "camps.js"), encoding="utf-8").read()
    det = json.loads(det[det.index("{", det.index("BTS_CAMP_DETAILS")):det.rstrip().rstrip(";").rindex("}") + 1])
    by_slug = {d["slug"]: d for d in det.values() if d.get("slug")}
    out = []
    for f in glob.glob(os.path.join(ROOT, "camps", "*", "report", "data.json")):
        doc = json.load(open(f, encoding="utf-8"))
        slug = os.path.basename(os.path.dirname(os.path.dirname(f)))
        if not doc.get("open") or slug not in by_slug:
            continue
        d = by_slug[slug]
        days = []
        for x in doc["days"]:
            pics = list(x["pics"])
            if x.get("mainSize"):
                pics.insert(0, {"id": x["main"], "w": x["mainSize"][0], "h": x["mainSize"][1]})
            if pics:
                days.append({"date": x["date"], "short": x["short"], "long": x["long"], "pics": pics})
        out.append({"slug": slug, "name": re.sub(r"^.* - ", "", d["title"]), "when": re.sub(r" \d{4}$", "", d["date"]), "days": days,
                    "n": sum(len(x["pics"]) for x in days), "picks": doc.get("picks") or [], "last": doc["days"][-1]["date"]})
    return sorted(out, key=lambda c: c["last"], reverse=True)


def tile(c, day, i, sizes, cls="", mid=()):
    p = day["pics"][i]
    src = f'/camps/{c["slug"]}/report/p/{p["id"]}'
    s = 640 / max(p["w"], p["h"])
    ss = f' srcset="{src}s.jpg {round(p["w"] * s)}w, {src}m.jpg {round(p["w"] * min(1, 1100 / max(p["w"], p["h"])))}w" sizes="{sizes}"' if p["id"] in mid else ""
    return (f'<a class="ph-t{cls}" href="{src}.jpg" data-id="{p["id"]}" data-camp="{c["slug"]}" data-day="{e(day["short"])}" data-n="{i + 1}" style="--r:{p["w"] / p["h"]:.4f}">'
            f'<img src="{src}s.jpg"{ss} width="{p["w"]}" height="{p["h"]}" alt="{e(c["name"])}, {e(day["long"])}, photo {i + 1} of {len(day["pics"])}" loading="lazy" decoding="async" draggable="false"></a>')


def wall(title=None, lede=None, light=False):
    """Two rows of the best photos of the newest public camp. Swipe or drag a row; both drift as the page scrolls."""
    cs = [c for c in camps() if c["picks"]]
    if not cs:
        return ""
    c = cs[0]
    where = {p["id"]: (d, i) for d in c["days"] for i, p in enumerate(d["pics"])}
    mid = set(where)
    rows = "".join(f'\n      <div class="ph-row" data-ph-row>{"".join(tile(c, *where[x], "(min-width: 900px) 440px, 200px", mid=mid) for x in r)}</div>' for r in c["picks"][:2])
    return f"""
    <section class="ph-wall{' is-light' if light else ''}" id="photos" aria-labelledby="ph-h">
      <div class="wrap ph-top">
        <div><h2 class="h2" id="ph-h">{e(title or "Photos from the last camp")}</h2>
        <p class="lede">{e(lede or f"{c['name']} at Poole, {c['when']}. Swipe along, or open one to save or share it.")}</p></div>
        <a class="btn btn-accent" href="/gallery/">See all {sum(x["n"] for x in camps())} photos <span aria-hidden="true">→</span></a>
      </div>
      <div class="ph-rows" data-ph-set>{rows}
      </div>
    </section>
"""


def holes(big, cols):
    """Lay the tiles out the way CSS grid's dense packing does. True if the block ends with a gap in it."""
    used, put = set(), 0
    for b in big:
        k = 2 if b else 1
        at = 0
        while True:
            r, c = divmod(at, cols)
            cells = {(r + y, c + x) for y in range(k) for x in range(k)}
            if c + k <= cols and not cells & used:
                used |= cells
                break
            at += 1
    return len(used) != (max(r for r, _ in used) + 1) * cols


def big_ones(n, liked, skip=()):
    """Which tiles are drawn double size: James's picks first, and a number of them that leaves no gap in 4 or 2 columns."""
    order = [i for i in range(n) if i in liked] + [i for i in sorted(range(n), key=lambda i: (i * 7) % n) if i not in liked]
    order = [i for i in order if i not in skip]
    want = max(1, len(liked))
    for b in sorted(range(0, len(order) + 1), key=lambda b: abs(b - want)):
        big = set(order[:b])
        flags = [i in big for i in range(n)]
        if not holes(flags, 4) and not holes(flags, 2):
            return big
    return set()


def page():
    cp, nav = tool("camp-pages"), tool("nav")
    cs = camps()
    total = sum(c["n"] for c in cs)
    det = cp.load_all_details()
    nxt = [{"start": f["start"], "name": re.sub(r"^.* - ", "", det[f["id"]]["title"]), "when": det[f["id"]]["date"], "href": f'/camps/{det[f["id"]]["slug"]}/'}
           for f in cp.all_events() if f["start"] > cp.TODAY and det.get(f["id"], {}).get("slug")]
    n0 = nxt[0] if nxt else {"name": "Training camps", "when": "", "href": "/camps/"}
    name0 = cs[0]["name"]
    title = "Camp photos | ILCA 4 & 6 training at Poole | Beyond the Shift"
    desc = f"{total} photos from our ILCA training camps: the {name0} at Poole Yacht Club, {cs[0]['when']}. Open, save or share any photo."
    secs, chips, first = [], [], True
    for c in cs:
        liked = {x for r in c["picks"] for x in r}
        blocks = []
        for d in reversed(c["days"]):
            tiles = [tile(c, d, i, "(min-width: 900px) 50vw, 100vw", mid=liked) for i in range(len(d["pics"]))]
            hits = {i for i, p in enumerate(d["pics"]) if p["id"] in liked}
            skip = ()
            if first:   # the next camp sits among the photos, as one of the tiles
                k = min(5, len(tiles))
                tiles.insert(k, f'<a class="ph-next" href="{n0["href"]}" data-ph-next><span>Next camp</span><b>{e(n0["name"])}</b><em>{e(n0["when"])}</em><i>See the camp <span aria-hidden="true">→</span></i></a>')
                hits, skip, first = {i + (i >= k) for i in hits}, (k,), False
            big = big_ones(len(tiles), hits, skip)
            tiles = [t.replace('class="ph-t', 'class="ph-t is-big', 1) if i in big else t for i, t in enumerate(tiles)]
            blocks.append(f'\n        <section class="ph-day" id="d-{d["date"]}" aria-labelledby="h-{d["date"]}"><h3 id="h-{d["date"]}">{e(d["long"])} <small>{len(d["pics"])} photos</small></h3>\n          <div class="ph-grid">{"".join(tiles)}</div></section>')
            if len(cs) == 1:
                chips.append(f'<a href="#d-{d["date"]}">{e(re.sub(r" [A-Z][a-z]+$", "", d["short"]))}</a>')
        if len(cs) > 1:
            chips.append(f'<a href="#{c["slug"]}">{e(c["name"])}</a>')
        secs.append(f'\n      <section class="ph-camp" id="{c["slug"]}" aria-labelledby="c-{c["slug"]}">'
                    f'<div class="ph-camphead"><h2 class="h2" id="c-{c["slug"]}">{e(c["name"])}</h2><p>{e(c["when"])} · {c["n"]} photos · <a href="/camps/{c["slug"]}/">About the camp</a></p></div>{"".join(blocks)}</section>')
    head = cp.head(title, desc, "../", f'\n  <link rel="stylesheet" href="../gallery/photos.css?v={cp.STAMP}">')
    body = f"""<body class="cx cx-gallery">
{cp.nav_html("../")}
  <main id="main">
    <section class="cx-hero is-hub is-gallery" aria-labelledby="cx-title">
      <img class="cx-hero-img" src="../img/camps/fleet-dec-1200.webp" srcset="../img/camps/fleet-dec-700.webp 700w, ../img/camps/fleet-dec-1200.webp 1200w, ../img/camps/fleet-dec-2000.webp 2000w" sizes="100vw" width="1200" height="672" alt="ILCA sailors racing in a tight fleet at a Beyond the Shift camp" fetchpriority="high" decoding="async">
      <div class="wrap cx-hero-in">
        <h1 id="cx-title" class="cx-title">Camp photos</h1>
        <p class="cx-hero-lede"><b>{total} photos of our ILCA 4 and 6 sailors.</b> Open one to see it full size, save it or share it.</p>
      </div>
    </section>
    <nav class="ph-jump" aria-label="Go to a day"><div class="wrap">{"".join(chips)}</div></nav>
    <div class="wrap ph-all" data-ph-set>{"".join(secs)}
    </div>
    <section class="ph-end" aria-labelledby="ph-end-h"><div class="wrap">
      <h2 class="h2" id="ph-end-h">Come to the next one</h2>
      <p class="lede">Camps for ILCA 4 and 6 sailors at Poole all winter, then the summer programme on the road to Volos.</p>
      <p class="ph-endbtns"><a class="btn btn-accent" href="/camps/">See the camps <span aria-hidden="true">→</span></a></p>
      <p class="ph-small">Photos: Beyond the Shift. Want a photo taken down? <a href="/contact/">Message us</a> and we'll remove it. See our <a href="/photography/">photography page</a>.</p>
    </div></section>
    <script type="application/json" data-ph-camps>{json.dumps(nxt, ensure_ascii=False).replace("<", chr(92) + "u003c")}</script>
  </main>
""" + cp.foot_html("../").replace('<script src="../camps/camps.js', f'<script src="../gallery/photos.js?v={cp.STAMP}" defer></script>\n  <script src="../camps/camps.js')
    m = re.search(r'( *)<ul class="nav-links" id="nav-links">\n.*?\n *</ul>', body, re.S)
    body = body[:m.start()] + f'{m[1]}<ul class="nav-links" id="nav-links">\n{nav.menu("gallery/", m[1])}\n{m[1]}</ul>' + body[m.end():]
    os.makedirs(os.path.join(ROOT, "gallery"), exist_ok=True)
    open(os.path.join(ROOT, "gallery", "index.html"), "w", encoding="utf-8", newline="").write(head + body)
    print(f"gallery -> {len(cs)} camp(s), {total} photos")


def home():
    f = os.path.join(ROOT, "index.html")
    t = open(f, encoding="utf-8", newline="").read()
    new = re.sub(r"(<!-- photo-wall:start[^>]*-->).*?( *<!-- photo-wall:end -->)", lambda m: m[1] + wall().replace("\n", "\r\n" if "\r\n" in t else "\n") + m[2], t, flags=re.S)
    if new != t:
        open(f, "w", encoding="utf-8", newline="").write(new)


if __name__ == "__main__":
    page()
    home()
