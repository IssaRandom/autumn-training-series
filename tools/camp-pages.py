"""One page per upcoming Beyond the Shift camp, at /camps/<slug>/ (SEO action plan item 9).

Run from the repo root:  python tools/camp-pages.py   then   python tools/seo-head.py
Every word on the page comes from data/camps.js and data/events.js (the same text as the homepage
"dates" panel), so nothing is reworded. A camp gets a page when its entry in camps.js has a "slug".
Finished camps are skipped (their old page stays until it is archived by hand).
Also rewrites the camp lines in sitemap.xml.
"""
import datetime, html, json, os, re, urllib.parse

ROOT = os.path.join(os.path.dirname(__file__), "..", "autumn-training-series")
SITE = "https://beyondtheshift.co.uk"
TODAY = datetime.date.today().isoformat()
# Book buttons go to the booking system (/book/?camp=<id>), which offers the Google Form itself when a camp is not open online.
FORM = "https://forms.gle/X7offBwNaL24wZ4t7"
# cache stamp: follow whatever the homepage uses (tools/beta-bust.py bumps it)
STAMP = re.search(r"beta\.css\?v=([0-9a-z]+)", open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()).group(1)
VENUE_INFO = {  # address shown on the page; venue guide link when the guide is public
    "WPNSA": ("Weymouth and Portland National Sailing Academy, Osprey Quay, Portland DT5 1SA", "venues/weymouth/"),
    "Poole Yacht Club": ("Poole Yacht Club, The Yacht Haven, New Harbour Road West, Hamworthy, Poole BH15 4AQ", None),
}
HAND_BUILT = ["volos-worlds-2027"]  # Volos coaching package (Kai's [02] copy), built by hand 2 Dec 2026
WHATSAPP = "https://wa.me/447503175777"
INFO_GROUP = "https://chat.whatsapp.com/Ela5XJPNzAq9mNSzR45p3q"
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
TOWNS = {"WPNSA": "Weymouth", "Poole Yacht Club": "Poole", "Hayling Island SC (TBC)": "Hayling Island", "Royal Lymington YC (TBC)": "Lymington"}


def late_date(f, d):
    """The 'Book by <day> <month>' date in a camp's deadline line, as an ISO date (None if there isn't one)."""
    m = re.search(r"Book by (\d{1,2}) (" + "|".join(MONTHS) + r")", d.get("deadline", ""))
    if not m:
        return None
    start = datetime.date.fromisoformat(f["start"])
    mon = MONTHS.index(m.group(2)) + 1
    year = start.year - 1 if mon > start.month else start.year
    return datetime.date(year, mon, int(m.group(1))).isoformat()


def late_text(f):
    s = datetime.date.fromisoformat(f["start"])
    return f"Late bookings welcome (£20 late fee). Camp starts {s.day} {MONTHS[s.month - 1]}."


def deadline_html(f, d):
    """Deadline line that never goes stale: written for today, and the small script on the page swaps it on the day."""
    late = late_date(f, d)
    if not late:
        return f'<p class="camp-deadline">{e(d["deadline"])}</p>'
    now = late_text(f) if TODAY > late else d["deadline"]
    return f'<p class="camp-deadline" data-late="{late}" data-late-text="{e(late_text(f))}">{e(now)}</p>'


e = lambda s: html.escape(s, quote=True)


def load():
    ev = open(os.path.join(ROOT, "data", "events.js"), encoding="utf-8").read()
    det = open(os.path.join(ROOT, "data", "camps.js"), encoding="utf-8").read()
    details = json.loads(det[det.index("{", det.index("BTS_CAMP_DETAILS")):det.rstrip().rstrip(";").rindex("}") + 1])
    out = []
    for line in ev.splitlines():
        if 'type: "bts-camp"' not in line or "placeholder: true" in line:
            continue
        f = dict(re.findall(r'(\w+): "([^"]*)"', line))
        rigs = re.search(r"rigs: \[([^\]]*)\]", line)
        f["rigs"] = [r.strip() for r in rigs.group(1).split(",") if r.strip()] if rigs else []
        d = details.get(f.get("id"))
        if d and d.get("slug") and f["end"] >= TODAY:
            out.append((f, d))
    return out


def page(f, d, nxt=None):
    rigs = " and ".join(f"ILCA {r}" for r in f["rigs"]) or "ILCA"
    addr, guide = VENUE_INFO.get(f["venue"], (f["venue"], None))
    town = TOWNS.get(f["venue"], f["venue"])
    name = d["title"].replace("Winter Training Series - ", "")
    # Google cuts titles at about 60 characters: short months, no years, and drop the dates if still too long
    short = re.sub(r"\s*\b(19|20)\d\d\b", "", d["date"])
    short = re.sub(r"\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b", r"\1", short)
    title = f"{name}, {short} | {rigs.replace(' and ILCA ', ' & ')}, {town}"
    if len(title) > 60:
        title = f"{name} | {rigs.replace(' and ILCA ', ' & ')} training, {town}"
    desc = (f"{d['title']}: {rigs} training at {f['venue']}, {d['date']}. {d['price']}. "
            f"Coached by James Foster and Kai Wolgram. {d['intro']}")
    if len(desc) > 160:
        desc = desc[:157].rsplit(" ", 1)[0] + "…"
    ph = d.get("photo") or "fleet"
    expect = "".join(f"<li>{e(x)}</li>" for x in d["expect"])
    guide_link = f'<a href="../../{guide}">{e(town)} venue guide</a>\n        ' if guide else ""
    if d.get("season") == "summer":
        guide_link += '<a href="../../advice/road-to-volos/">The road to Volos: the whole summer programme</a>\n        '
    tbc = '<p class="camp-deadline"><strong>Venue to be confirmed.</strong></p>\n        ' if f.get("status") == "provisional" else ""
    # Round 2 (approved 12 Dec): a question route under Book, and the next camp after this one
    ask_text = urllib.parse.quote(f"Hi James, I have a question about the {name} ({d['date']}): ")
    ask = (f'<div class="camp-ask"><p><strong>Got a question first?</strong> Times, boats, where to stay: ask James directly.</p>'
           f'<div class="camp-ask-btns"><a class="btn btn-wa" href="{WHATSAPP}?text={ask_text}" target="_blank" rel="noopener">Message James on WhatsApp</a>'
           f'<a class="camp-ask-group" href="{INFO_GROUP}" target="_blank" rel="noopener">Join the information group</a></div></div>')
    nxt_html = ""
    if nxt:
        nf, nhref, nname = nxt
        days, mon = when(nf)
        nxt_html = (f'\n      <a class="camp-next" href="{nhref}"><span class="camp-next-k">Next camp</span>'
                    f'<span class="camp-next-date"><b>{e(days)}</b> {e(mon)}</span><span class="camp-next-name">{e(nname)}</span>'
                    f'<span class="camp-next-meta">{e(TOWNS.get(nf["venue"], nf["venue"]))} <span aria-hidden="true">→</span></span></a>')
    return f"""<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{e(title)}</title>
  <meta name="description" content="{e(desc)}">
  <link rel="icon" href="../../icons/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="../../icons/favicon-32.png" sizes="32x32" type="image/png">
  <link rel="apple-touch-icon" href="../../icons/apple-touch-icon.png">
  <link rel="manifest" href="../../site.webmanifest">
  <meta name="theme-color" content="#03132e">
  <meta name="application-name" content="Beyond the Shift">
  <script>document.documentElement.classList.add("js");</script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Montserrat:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../../beta.css?v={STAMP}">
  <link rel="stylesheet" href="../../fx.css?v={STAMP}">
  <link rel="stylesheet" href="../camps.css?v={STAMP}">
  <script src="../../vt.js?v={STAMP}"></script>
</head>
<body class="legal-page camp-page">
  <a class="sr-only" href="#main">Skip to content</a>
  <header class="nav is-solid" data-nav>
    <div class="wrap nav-inner">
      <a class="logo" href="../../">Beyond the <b>Shift</b></a>
      <nav aria-label="Main">
        <ul class="nav-links" id="nav-links">
          <li><a href="../../advice/">Advice</a></li>
          <li><a href="../../calendar/">Calendar</a></li>
          <li><a href="../../venues/">Venues</a></li>
          <li><a href="../../#about">About</a></li>
          <li><a href="../../account/">My bookings</a></li>
          <li class="mobile-only"><a href="../../">Home</a></li>
        </ul>
      </nav>
      <a class="btn btn-accent nav-cta" href="../../#dates">Book a camp</a>
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav-links" data-nav-toggle><span class="nt-word" aria-hidden="true"><span>Menu</span><span>Close</span></span><span class="nt-sail" aria-hidden="true"><i></i><i></i><i></i></span><span class="sr-only">Menu</span></button>
    </div>
  </header>

  <main id="main" class="legal">
    <div class="wrap legal-wrap camp-wrap">
      <nav class="legal-crumbs" aria-label="Breadcrumb"><a href="../../">Home</a> <span aria-hidden="true">/</span> <a href="../">Training camps</a> <span aria-hidden="true">/</span> {e(d['short'])}: {e(d['focus'])}</nav>
      <article class="legal-card camp-card">
        <figure class="camp-hero">
          <img src="../../img/camps/{ph}-1200.webp" srcset="../../img/camps/{ph}-700.webp 700w, ../../img/camps/{ph}-1200.webp 1200w" sizes="(max-width: 860px) 100vw, 820px" width="1200" height="672" alt="ILCA sailors training with Beyond the Shift" fetchpriority="high" decoding="async">
          <figcaption class="credit">Photo: James Foster</figcaption>
        </figure>
        <p class="eyebrow">{e(rigs)} training camp · {e(f['venue'])}</p>
        <h1>{e(d['title'])}</h1>
        <dl class="camp-facts">
          <div><dt>Dates</dt><dd>{e(d['date'])}</dd></div>
          <div><dt>Price</dt><dd>{e(d['price'])}</dd></div>
          <div><dt>Boats</dt><dd>{e(rigs)}</dd></div>
          <div><dt>Coaches</dt><dd><a href="../../#about">James Foster and Kai Wolgram</a></dd></div>
          <div class="is-wide"><dt>Venue</dt><dd>{e(addr)}</dd></div>
        </dl>
        <p class="camp-lede">{e(d['intro'])}</p>
        <h2>Main focus</h2>
        <p>{e(d['detailFocus'])}</p>
        <h2>What to expect</h2>
        <ul>{expect}</ul>
        <p class="camp-suitable"><strong>Suitable for:</strong> ILCA 4 and 6 sailors, primarily those racing nationally with international aspirations.</p>
        {tbc}{deadline_html(f, d)}
        <div class="camp-actions">
          <a class="btn btn-accent" href="/book/?camp={e(f['id'])}" data-splash>Book this camp <span aria-hidden="true">→</span></a>
          <a class="btn btn-ghost" href="../">See all camp dates</a>
        </div>
        {ask}
      </article>{nxt_html}
      <nav class="legal-more" aria-label="Before you book">
        <a href="../../calendar/">ILCA season calendar 2026/27</a>
        {guide_link}<a href="../../advice/new-to-ilca/">New to ILCAs</a>
        <a href="../../cancellation/">Cancellation policy</a>
        <a href="../../terms/">Terms and conditions</a>
      </nav>
    </div>
  </main>

  <footer class="footer">
    <div class="wrap footer-inner">
      <span>© <span data-year>2026</span> Beyond the Shift · James Foster &amp; Kai Wolgram</span>
      <ul>
        <li><a href="../../calendar/">Calendar</a></li>
        <li><a href="../../privacy/">Privacy</a></li>
        <li><a href="../../terms/">Terms</a></li>
        <li><a href="../../cancellation/">Cancellation</a></li>
      </ul>
    </div>
  </footer>
  <script>
    (() => {{
      const nav = document.querySelector("[data-nav]"), t = document.querySelector("[data-nav-toggle]");
      t.addEventListener("click", () => t.setAttribute("aria-expanded", nav.classList.toggle("is-open")));
      document.querySelectorAll("[data-year]").forEach(el => {{ el.textContent = new Date().getFullYear(); }});
      const dl = document.querySelector("[data-late]"), t0 = new Date(), today = t0.getFullYear() + "-" + String(t0.getMonth() + 1).padStart(2, "0") + "-" + String(t0.getDate()).padStart(2, "0");
      if (dl && today > dl.dataset.late) dl.textContent = dl.dataset.lateText;
    }})();
  </script>
  <script src="../../fx.js?v={STAMP}" defer></script>
</body>
</html>
"""


MON3 = [m[:3] for m in MONTHS]


def when(f):
    """Big days + small month for a row's date block: ("19–23", "Dec") or ("29–6", "May–Jun")."""
    a, b = datetime.date.fromisoformat(f["start"]), datetime.date.fromisoformat(f["end"])
    if a == b:
        return str(a.day), MON3[a.month - 1]
    if a.month == b.month:
        return f"{a.day}–{b.day}", MON3[a.month - 1]
    return f"{a.day}–{b.day}", f"{MON3[a.month - 1]}–{MON3[b.month - 1]}"


def all_events():
    """Every upcoming BTS camp in events.js (with or without its own page), in date order."""
    ev = open(os.path.join(ROOT, "data", "events.js"), encoding="utf-8").read()
    out = []
    for line in ev.splitlines():
        if 'type: "bts-camp"' not in line or "placeholder: true" in line:
            continue
        f = dict(re.findall(r'(\w+): "([^"]*)"', line))
        if f.get("end", "") >= TODAY:
            out.append(f)
    return sorted(out, key=lambda f: f["start"])


def hub(camps):
    """/camps/: every upcoming camp on one server-rendered page (marketing audit 10 Dec, approved by James 11 Dec)."""
    det = {f["id"]: d for f, d in camps}
    rows = {"winter": [], "summer": []}
    items = []
    first = True
    for f in all_events():
        d = det.get(f["id"])
        days, mon = when(f)
        town = TOWNS.get(f["venue"], f["venue"])
        if f["id"] == "volos-support":
            href, name, meta, season = "volos-worlds-2027/", "ILCA 6 Youth Worlds coaching package", "Volos, Greece · ILCA 6 · pre-training and race support", "summer"
            focus = "Five days of pre-training, a rest day and six days of race support at the Worlds."
        elif d:
            href, name, season = f"{d['slug']}/", d["title"].replace("Winter Training Series - ", ""), d.get("season", "winter")
            n = (datetime.date.fromisoformat(f["end"]) - datetime.date.fromisoformat(f["start"])).days + 1
            meta = f"{town} · ILCA {' & '.join(re.findall(r'\d', f.get('rigs', '') or '46')) or '4 & 6'} · {n} {'day' if n == 1 else 'days'} · {d['price']}"
            focus = d["intro"]
        elif f.get("prog"):
            href, name, season = "../advice/road-to-volos/" + f["prog"], f["name"], "summer"
            meta, focus = f"{town} · ILCA 4 & 6", f.get("note", "").split(" · ")[-1].split(". ")[0].rstrip(".") + "."
        else:
            continue
        tags = []
        if first:
            tags.append('<span class="ch-tag is-next">Next up</span>')
        if f.get("status") == "provisional":
            tags.append('<span class="ch-tag">Venue TBC</span>')
        first = False
        rows[season].append(f"""          <li class="ch-row">
            <a class="ch-link" href="{e(href)}">
              <span class="ch-date"><b>{e(days)}</b><small>{e(mon)}</small></span>
              <span class="ch-main"><strong>{e(name)}</strong>{''.join(tags)}<small>{e(meta)}</small><span class="ch-focus">{e(focus)}</span></span>
              <span class="ch-go">See camp <span aria-hidden="true">→</span></span>
            </a>
          </li>""")
        if not href.startswith(".."):
            items.append(f"{SITE}/camps/{href}")
    ld = json.dumps({"@context": "https://schema.org", "@type": "ItemList", "name": "Beyond the Shift ILCA training camps",
                     "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": u} for i, u in enumerate(items)]}, ensure_ascii=False)
    winter = "\n".join(rows["winter"])
    summer = "\n".join(rows["summer"])
    win_block = f"""        <section class="ch-season" aria-labelledby="ch-winter">
          <h2 id="ch-winter">Winter 2026/27 <span>Poole Yacht Club</span></h2>
          <ol class="ch-list">
{winter}
          </ol>
        </section>
""" if winter else ""
    return f"""<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>ILCA 4 &amp; 6 training camps 2026/27 | Beyond the Shift</title>
  <meta name="description" content="ILCA 4 and 6 training camps at Poole and Weymouth, winter 2026/27 and summer 2027, coached by British Sailing Squad sailors James Foster and Kai Wolgram.">
  <link rel="icon" href="../icons/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="../icons/favicon-32.png" sizes="32x32" type="image/png">
  <link rel="apple-touch-icon" href="../icons/apple-touch-icon.png">
  <link rel="manifest" href="../site.webmanifest">
  <meta name="theme-color" content="#03132e">
  <meta name="application-name" content="Beyond the Shift">
  <script>document.documentElement.classList.add("js");</script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Montserrat:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../beta.css?v={STAMP}">
  <link rel="stylesheet" href="../fx.css?v={STAMP}">
  <link rel="stylesheet" href="camps.css?v={STAMP}">
  <script type="application/ld+json">{ld}</script>
  <script src="../vt.js?v={STAMP}"></script>
</head>
<body class="legal-page camp-page camps-hub">
  <a class="sr-only" href="#main">Skip to content</a>
  <header class="nav is-solid" data-nav>
    <div class="wrap nav-inner">
      <a class="logo" href="/">Beyond the <b>Shift</b></a>
      <nav aria-label="Main">
        <ul class="nav-links" id="nav-links">
          <li><a href="/advice/">Advice</a></li>
        </ul>
      </nav>
      <a class="btn btn-accent nav-cta" href="/camps/">Book a camp</a>
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav-links" data-nav-toggle><span class="nt-word" aria-hidden="true"><span>Menu</span><span>Close</span></span><span class="nt-sail" aria-hidden="true"><i></i><i></i><i></i></span><span class="sr-only">Menu</span></button>
    </div>
  </header>

  <main id="main" class="legal">
    <div class="wrap legal-wrap camp-wrap">
      <nav class="legal-crumbs" aria-label="Breadcrumb"><a href="../">Home</a> <span aria-hidden="true">/</span> Training camps</nav>
      <article class="legal-card camp-card ch-card">
        <p class="eyebrow">ILCA 4 &amp; 6 · Poole, Weymouth and the road to Volos</p>
        <h1>ILCA 4 &amp; 6 training camps</h1>
        <p class="camp-lede">The same two British Sailing Squad coaches, every camp. For ILCA 4 and 6 sailors with national and international ambition.</p>
        <p class="ch-incl">Every camp is coached by <a href="../#about">James Foster and Kai Wolgram</a>, with video and GPS analysis, individual feedback and a personalised post-camp summary.</p>
{win_block}        <section class="ch-season" aria-labelledby="ch-summer">
          <h2 id="ch-summer">Summer 2027 <span>the road to Volos</span></h2>
          <p class="ch-sub">Eight stops from the February half-term to the ILCA 6 Youth Worlds. <a href="../advice/road-to-volos/">Why each venue, and how it fits together</a>.</p>
          <ol class="ch-list">
{summer}
          </ol>
        </section>
        <aside class="ch-ask" aria-label="Questions about a camp">
          <h2>Questions about a camp?</h2>
          <p>Message James on WhatsApp and he'll get back to you, or join the information group for camp dates and updates first.</p>
          <div class="camp-actions">
            <a class="btn btn-accent" href="{WHATSAPP}" target="_blank" rel="noopener">Message James on WhatsApp</a>
            <a class="btn btn-ghost" href="{INFO_GROUP}" target="_blank" rel="noopener">Join the information group</a>
          </div>
        </aside>
      </article>
      <nav class="legal-more" aria-label="Before you book">
        <a href="../calendar/">ILCA season calendar 2026/27</a>
        <a href="../advice/new-to-ilca/">New to ILCAs</a>
        <a href="../cancellation/">Cancellation policy</a>
        <a href="../terms/">Terms and conditions</a>
      </nav>
    </div>
  </main>

  <footer class="footer">
    <div class="wrap footer-inner">
      <span>© <span data-year>2026</span> Beyond the Shift · James Foster &amp; Kai Wolgram</span>
      <ul>
        <li><a href="../calendar/">Calendar</a></li>
        <li><a href="../privacy/">Privacy</a></li>
        <li><a href="../terms/">Terms</a></li>
        <li><a href="../cancellation/">Cancellation</a></li>
      </ul>
    </div>
  </footer>
  <script>
    (() => {{
      const nav = document.querySelector("[data-nav]"), t = document.querySelector("[data-nav-toggle]");
      t.addEventListener("click", () => t.setAttribute("aria-expanded", nav.classList.toggle("is-open")));
      document.querySelectorAll("[data-year]").forEach(el => {{ el.textContent = new Date().getFullYear(); }});
    }})();
  </script>
  <script src="../fx.js?v={STAMP}" defer></script>
</body>
</html>
"""


def main():
    camps = load()
    open(os.path.join(ROOT, "camps", "index.html"), "w", encoding="utf-8", newline="\n").write(hub(camps))
    print("wrote camps/ (hub)")
    urls = [f"{SITE}/camps/"]
    # the next camp after each one: any later camp with its own page (or the Volos package)
    det = {f["id"]: d for f, d in camps}
    order = []
    for ev in all_events():
        if ev["id"] in det:
            order.append((ev, "../" + det[ev["id"]]["slug"] + "/", det[ev["id"]]["title"].replace("Winter Training Series - ", "")))
        elif ev["id"] == "volos-support":
            order.append((ev, "../volos-worlds-2027/", "ILCA 6 Youth Worlds coaching package"))
    ids = [o[0]["id"] for o in order]
    for f, d in camps:
        i = ids.index(f["id"]) if f["id"] in ids else -1
        nxt = order[i + 1] if 0 <= i < len(order) - 1 else None
        folder = os.path.join(ROOT, "camps", d["slug"])
        os.makedirs(folder, exist_ok=True)
        open(os.path.join(folder, "index.html"), "w", encoding="utf-8", newline="\n").write(page(f, d, nxt))
        urls.append(f"{SITE}/camps/{d['slug']}/")
        print("wrote camps/" + d["slug"] + "/")
    # hand-built camp pages (not generated here) stay in the sitemap
    for slug in HAND_BUILT:
        if os.path.exists(os.path.join(ROOT, "camps", slug, "index.html")):
            urls.append(f"{SITE}/camps/{slug}/")
    sm_path = os.path.join(ROOT, "sitemap.xml")
    sm = open(sm_path, encoding="utf-8").read()
    sm = re.sub(r"\n  <url><loc>[^<]*/camps/[^<]*</loc>.*?</url>", "", sm)
    lines = "".join(f"\n  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod><priority>0.8</priority></url>" for u in urls)
    sm = sm.replace("\n</urlset>", lines + "\n</urlset>")
    open(sm_path, "w", encoding="utf-8", newline="\n").write(sm)
    print(len(urls), "camp pages; sitemap updated")


if __name__ == "__main__":
    main()
