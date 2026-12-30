"""One page per upcoming Beyond the Shift camp, at /camps/<slug>/ (SEO action plan item 9).

Run from the repo root:  python tools/camp-pages.py   then   python tools/seo-head.py
Every word on the page comes from data/camps.js and data/events.js (the same text as the homepage
"dates" panel), so nothing is reworded. A camp gets a page when its entry in camps.js has a "slug".
Finished camps keep their page (Camp Reports live there) but it says Completed, hides booking and links the
next camp: camps.js does it on the day, and a re-run writes it into the page. They leave the hub and sitemap.
Also rewrites the camp lines in sitemap.xml.
"""
import datetime, html, json, os, re, sys, urllib.parse

ROOT = os.path.join(os.path.dirname(__file__), "..", "autumn-training-series")
SITE = "https://beyondtheshift.co.uk"
TODAY = datetime.date.today().isoformat()
# Book buttons go to the booking system (/book/?camp=<id>), which offers the Google Form itself when a camp is not open online.
FORM = "https://forms.gle/X7offBwNaL24wZ4t7"
# cache stamp: follow whatever the homepage uses (tools/beta-bust.py bumps it)
STAMP = re.search(r"beta\.css\?v=([0-9a-z]+)", open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()).group(1)
VENUE_INFO = {  # address shown on the page; venue guide link when the guide is public
    "WPNSA": ("Weymouth and Portland National Sailing Academy, Osprey Quay, Portland DT5 1SA", "venues/weymouth/"),
    "Largs SC": ("Largs Sailing Club, Largs, North Ayrshire", None),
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
        return f'<p class="camp-deadline cx-live">{e(d["deadline"])}</p>'
    now = late_text(f) if TODAY > late else d["deadline"]
    return f'<p class="camp-deadline cx-live" data-late="{late}" data-late-text="{e(late_text(f))}">{e(now)}</p>'


e = lambda s: html.escape(s, quote=True)


def load(past=False):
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
        if d and d.get("slug") and (f["end"] < TODAY) == past:
            out.append((f, d))
    return out


# page() lives with hub() below (design pass 12 Dec).

MON3 = [m[:3] for m in MONTHS]


def when(f):
    """Big days + small month for a row's date block: ("19–23", "Dec") or ("29 May–6", "Jun")."""
    a, b = datetime.date.fromisoformat(f["start"]), datetime.date.fromisoformat(f["end"])
    if a == b:
        return str(a.day), MON3[a.month - 1]
    if a.month == b.month:
        return f"{a.day}–{b.day}", MON3[a.month - 1]
    return f"{a.day} {MON3[a.month - 1]}–{b.day}", MON3[b.month - 1]


def all_events(include_past=False):
    """Every upcoming BTS camp in events.js (with or without its own page), in date order."""
    ev = open(os.path.join(ROOT, "data", "events.js"), encoding="utf-8").read()
    out = []
    for line in ev.splitlines():
        if 'type: "bts-camp"' not in line or "placeholder: true" in line:
            continue
        f = dict(re.findall(r'(\w+): "([^"]*)"', line))
        if include_past or f.get("end", "") >= TODAY:
            out.append(f)
    return sorted(out, key=lambda f: f["start"])


# ---------- Design (12 Dec 2026): camps as adverts. Photo heroes, reel-style road to Volos, coach faces, clear CTAs ----------
PHOTO_CREDIT_JF = "Photo: James Foster"
PHOTO_FOCUS = {"santa": "32% 50%"}  # where to hold a camp photo when a narrow card crops it
VENUE_PHOTOS = {  # venue photo for the road and the venue block: (path from site root, credit HTML)
    "Poole Yacht Club": ("venues/photos/poole-800.webp", 'Photo: <a href="https://www.directferries.co.uk/england/things-to-do/poole" target="_blank" rel="noopener">Direct Ferries</a>'),
    "WPNSA": ("venues/photos/portland-1024.webp", 'Photo: <a href="https://www.portland-port.co.uk/marine-information/port-capabilities/" target="_blank" rel="noopener">Portland Port</a>'),
    "Hayling Island SC (TBC)": ("venues/photos/hayling-800.webp", 'Photo: <a href="https://www.portsmouth.co.uk/news/this-hampshire-beach-is-one-of-the-best-in-the-uk-8759489" target="_blank" rel="noopener">The Portsmouth News</a>'),
    "Royal Lymington YC (TBC)": ("advice/road-to-volos/img/lymington-800.webp", 'Photo: <a href="https://commons.wikimedia.org/wiki/File:Dinghy_sailing_in_the_Solent,_off_Lymington,_Hampshire,_England.jpg" target="_blank" rel="noopener">ITookSomePhotos</a>, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>'),
    "Largs SC": ("advice/road-to-volos/img/largs-800.webp", 'Photo: <a href="https://commons.wikimedia.org/wiki/File:Largs_Yacht_Haven_-_geograph.org.uk_-_5164119.jpg" target="_blank" rel="noopener">Raibeart MacAoidh</a>, <a href="https://creativecommons.org/licenses/by-sa/2.0/" target="_blank" rel="noopener">CC BY-SA 2.0</a>'),
    "Volos, Greece": ("advice/road-to-volos/img/volos-800.webp", 'Photo: <a href="https://commons.wikimedia.org/wiki/File:Volos_Promenade_City@20171022.JPG" target="_blank" rel="noopener">Hajotthu</a>, <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a>, cropped'),
}
TOWNS.update({"Largs SC": "Largs", "Volos, Greece": "Volos"})
EXPECT_ICONS = [  # simple line icons for the "what to expect" tiles, in order
    '<path d="M3 17c3-2 6-2 9 0s6 2 9 0M12 3v10M12 3l6 8h-6"/>',
    '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
    '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7M9 8h4"/>',
]
COACHES = [  # (name, role, image, width, height, focus) — wording as on the homepage coach cards
    ("Kai Wolgram", "ILCA 7 · British Sailing Squad", "assets/images/kai-wolgram.webp", 900, 900, "50% 8%"),
    ("James Foster", "ILCA 7 · British Sailing Squad", "assets/images/james-foster-portrait.webp", 1200, 900, "50% 22%"),
]


NUM_WORDS = {1: "One", 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine"}


WA_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.3-.5 0-1 .3-3.3-.7a11.5 11.5 0 0 1-4.5-4c-.3-.5-1-1.5-1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.2 1.4 2.5 1.6.3.1.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l2 .9c.3.2.5.2.5.4.1.1.1.7-.1 1.3z"/></svg>'
GROUP_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.2c2.6 0 4.4 1.4 5 4.3"/></svg>'


def days_n(f):
    return (datetime.date.fromisoformat(f["end"]) - datetime.date.fromisoformat(f["start"])).days + 1


def head(title, desc, up, extra=""):
    return f"""<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{e(title)}</title>
  <meta name="description" content="{e(desc)}">
  <link rel="icon" href="{up}icons/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="{up}icons/favicon-32.png" sizes="32x32" type="image/png">
  <link rel="apple-touch-icon" href="{up}icons/apple-touch-icon.png">
  <link rel="manifest" href="{up}site.webmanifest">
  <meta name="theme-color" content="#03132e">
  <meta name="application-name" content="Beyond the Shift">
  <script>document.documentElement.classList.add("js");</script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="preload" as="style" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&display=swap" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&display=swap"></noscript>
  <link rel="stylesheet" href="{up}beta.css?v={STAMP}">
  <link rel="stylesheet" href="{up}fx.css?v={STAMP}">
  <link rel="stylesheet" href="{up}camps/camps.css?v={STAMP}">{extra}
  <script src="{up}vt.js?v={STAMP}"></script>
</head>
"""


def nav_html(up):
    return f"""  <a class="sr-only" href="#main">Skip to content</a>
  <header class="nav" data-nav>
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
"""


def foot_html(up):
    return f"""  <footer class="footer">
    <div class="wrap footer-inner">
      <span>© <span data-year>2026</span> Beyond the Shift · James Foster &amp; Kai Wolgram</span>
      <ul>
        <li><a href="{up}calendar/">Calendar</a></li>
        <li><a href="{up}privacy/">Privacy</a></li>
        <li><a href="{up}terms/">Terms</a></li>
        <li><a href="{up}cancellation/">Cancellation</a></li>
      </ul>
    </div>
  </footer>
  <script src="{up}camps/camps.js?v={STAMP}" defer></script>
  <script src="{up}fx.js?v={STAMP}" defer></script>
</body>
</html>
"""


def coaches_html(up, heading_tag="h2", only=None):
    """only = the camp's own "coaches" list in data/camps.js, for a camp one of us can't make."""
    crew = [c for c in COACHES if not only or c[0] in only]
    solo = len(crew) == 1
    kicker = "Your coach" if solo else "Your coaches"
    names = " &amp; ".join(e(c[0]) for c in crew)
    line = ("A current British Sailing Squad sailor. A clear, modern and technically detailed approach to coaching." if solo
            else "Two current British Sailing Squad sailors. One shared approach to clear, modern and technically detailed coaching.")
    about = f"Read about {e(crew[0][0].split()[0])}" if solo else "Read about the coaches"
    where = f"#coach-{crew[0][0].split()[0].lower()}" if solo else "#about"
    cards = "".join(f"""
        <a class="cx-coach" href="{up}#coach-{n.split()[0].lower()}" aria-label="About {e(n)}">
          <img src="{up}{img}" alt="Coach {e(n)}" width="{w}" height="{h}" loading="lazy" decoding="async" style="object-position:{fp}">
          <span class="cx-coach-cap"><small>{e(r)}</small><b>{e(n)}</b><span class="cx-coach-more">About {e(n.split()[0])} <span aria-hidden="true">→</span></span></span>
        </a>""" for n, r, img, w, h, fp in crew)
    return f"""
    <section class="cx-coaches" aria-labelledby="cx-coaches-h">
      <div class="wrap cx-coaches-in">
        <div class="cx-coaches-copy">
          <p class="cx-kicker">{kicker}</p>
          <{heading_tag} id="cx-coaches-h" class="cx-h">{names}</{heading_tag}>
          <p>{line}</p>
          <a class="cx-textlink" href="{up}{where}">{about} <span aria-hidden="true">→</span></a>
        </div>
        <div class="cx-coach-pair{" is-solo" if solo else ""}">{cards}
        </div>
      </div>
    </section>"""


def ask_band(up, text_q):
    return f"""
    <section class="cx-askband" aria-labelledby="cx-ask-h">
      <div class="wrap cx-askband-in">
        <div>
          <h2 id="cx-ask-h" class="cx-h">Got a question first?</h2>
          <p>Times, boats, where to stay, which camp suits your sailor: message James directly, or join the information group for camp dates and updates.</p>
        </div>
        <div class="cx-askband-btns">
          <a class="btn cx-btn-wa" href="{WHATSAPP}?text={text_q}" target="_blank" rel="noopener"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.3-.5 0-1 .3-3.3-.7a11.5 11.5 0 0 1-4.5-4c-.3-.5-1-1.5-1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.2 1.4 2.5 1.6.3.1.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l2 .9c.3.2.5.2.5.4.1.1.1.7-.1 1.3z"/></svg>Message James on WhatsApp</a>
          <a class="btn cx-btn-wa" href="{INFO_GROUP}" target="_blank" rel="noopener">{GROUP_ICON}Join the information group</a>
        </div>
      </div>
    </section>"""


# Camp Reports (password-locked notes + photos per date, built by tools/recap/camp_notes.py, shown by camps/report.js).
# Once camps/<slug>/report/data.json exists the page gets a hero button, the section under the at-a-glance strip,
# and its styles/scripts (James, 20 Dec 2026: the main thing families come to the page for during and after a camp).
REPORT_CTA = ('<a class="btn dr-cta" href="#camp-reports" data-dr-cta hidden>Camp Reports <small>Notes and photos</small> '
              '<span aria-hidden="true">↓</span></a>\n          ')
REPORT_SEC = ('\n    <section class="dr" id="camp-reports" data-report="report/" data-camp="{camp}" data-slug="{slug}" aria-labelledby="dr-h" hidden>'
              '<div class="wrap"><div class="dr-top"><h2 id="dr-h">Camp Reports</h2><div class="dr-hl" data-dr-hl></div></div>'
              '<div data-dr-body></div></div></section>\n')
REPORT_WHO = ('\n          <div class="dr-crew"><h3 class="cx-h3">Who\u2019s on the camp</h3><div data-dr-who data-camp="{camp}"></div></div>')
REPORT_HEAD = '\n  <link rel="stylesheet" href="../../camps/report.css?v={stamp}">'
REPORT_JS = ('<script src="../../booking/config.js?v={stamp}"></script>\n  <script src="../../booking/api.js?v={stamp}"></script>\n  '
             '<script src="../../camps/report.js?v={stamp}" defer></script>\n  ')


def meta_desc(name, f, d, rigs):
    """Whole sentences only, never cut off mid-sentence (Google shows about 155 characters)."""
    rest = f"{rigs.replace(' and ILCA ', ' and ')} training at {f['venue']}, {d['date']}. {d['price']}. Coached by "
    for lead in (f"{name}: {NUM_WORDS.get(days_n(f), str(days_n(f))).lower()} days of ", f"{name}: "):
        for who in (("British Sailing Squad sailor James Foster.", "James Foster.") if d.get("coaches") == ["James Foster"] else ("British Sailing Squad sailors James Foster and Kai Wolgram.", "James Foster and Kai Wolgram.")):
            if len(lead + rest + who) <= 160:
                return lead + rest + who
    raise SystemExit(f"meta description too long for {d['slug']}")


def next_info(ev, href, name, d=None):
    dd, mon = when(ev)
    img, cred = VENUE_PHOTOS.get(ev["venue"], ("", ""))
    if d and ev["venue"] == "Poole Yacht Club" and d.get("photo"):  # our own camp photo, not the same harbour shot every time
        img, cred = f"img/camps/{d['photo']}-1200.webp", d.get("credit") or PHOTO_CREDIT_JF
    return {"start": ev["start"], "href": href, "dd": dd, "mon": mon, "name": name, "img": img and "../../" + img,
            "credit": re.sub(r"<[^>]+>", "", cred), "meta": f"{TOWNS.get(ev['venue'], ev['venue'])} · {days_n(ev)} days"}


# Sets is-done before anything is drawn, so a finished camp never flashes its Book button (?asof=2027-01-15 previews a date).
DONE_JS = ('<script>(function(b){var a=/[?&]asof=(\\d{4}-\\d\\d-\\d\\d)/.exec(location.search),d=new Date(),p=function(n){return(n<10?"0":"")+n};'
           'if(b.dataset.end<(a?a[1]:d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())))b.classList.add("is-done")})(document.body)</script>')


# "Good to know" on every camp page still to come. Facts confirmed by James, 24 Dec 2026; what to bring, safety cover and
# weather come from /terms/ and /cancellation/, so change those pages too. James's rule: no mention of insurance,
# a safeguarding contact or boat charter here.
STAY = {
    "Poole Yacht Club": "Poole Yacht Club has campervan spaces with electric hook-up.",
    "WPNSA": 'We recommend this <a href="https://www.airbnb.co.uk/rooms/953515090064901854" target="_blank" rel="noopener">fisherman’s cottage on Chesil Beach</a> in Portland, on Airbnb. It sleeps four, and James knows the host personally.',
}


# Poole Bridge works (BCP Council, checked 30 Dec 2026). If the council changes the end date, change it here.
BRIDGE_SHUT = ("2027-01-11", "2027-10-31")
BRIDGE_TEXT = ('Poole Bridge is closed from 11 January to October 2027, so traffic from the town side uses Twin Sails Bridge. It lifts for boats at 9:30am, so aim to be '
               'across before then. <a href="https://www.bcpcouncil.gov.uk/bridge-upgrades" target="_blank" rel="noopener">Bridge details</a>.')


def facts_html(f, d):
    names = [n.split()[0] for n in d.get("coaches") or ["James Foster", "Kai Wolgram"]]
    both = len(names) > 1
    quals = (f"{' and '.join(names)} {'both hold' if both else 'holds'} RYA coaching qualifications, the RYA Powerboat Level 2 certificate and "
             f"{'valid first aid certificates' if both else 'a valid first aid certificate'}. {'Both are' if both else 'James is' if names == ['James'] else 'Kai is'} DBS checked and {'have' if both else 'has'} completed the RYA Safe and Fun course.")
    rows = [
        ("The day", "We usually meet at 9:30am and finish by around 4pm. Times change with the weather and the daylight."),
        ("Group size", "No more than 8 sailors to each coach."),
        ("What to bring", "Your own ILCA in race-ready condition, clothing for the conditions, a buoyancy aid that fits, and food and water for the day."),
        ("Your coaches" if both else "Your coach", quals),
        ("On the water", "Coaching runs from coach boats with safety cover. A parent or guardian fills in our medical form before the sailor goes afloat."),
        ("If we can’t sail", 'We work ashore instead: video review, rigging, tactics and fitness. See the <a href="../../cancellation/">cancellation policy</a>.'),
    ]
    if f["venue"] == "Poole Yacht Club" and f["start"] <= BRIDGE_SHUT[1] and f["end"] >= BRIDGE_SHUT[0]:
        rows.append(("Getting there", BRIDGE_TEXT))
    if f["venue"] in STAY:
        rows.append(("Where to stay", STAY[f["venue"]]))
    items = "".join(f"\n          <div><dt>{k}</dt><dd>{v}</dd></div>" for k, v in rows)
    return f"""
    <section class="cx-facts cx-live" aria-labelledby="cx-facts-h">
      <div class="wrap">
        <h2 id="cx-facts-h" class="cx-h">Good to know</h2>
        <dl>{items}
        </dl>
      </div>
    </section>"""


def page(f, d, later=()):
    """One camp page, built as an advert for the camp (design pass 12 Dec)."""
    rigs = " and ".join(f"ILCA {r}" for r in f["rigs"]) or "ILCA"
    rigs_short = "ILCA " + " & ".join(f["rigs"]) if f["rigs"] else "ILCA"
    addr, guide = VENUE_INFO.get(f["venue"], (f["venue"], None))
    town = TOWNS.get(f["venue"], f["venue"])
    name = d["title"].replace("Winter Training Series - ", "")
    has_report = os.path.exists(os.path.join(ROOT, "camps", d["slug"], "report", "data.json"))
    series = "Winter Training Series" if d.get("season") == "winter" else "Summer 2027 · the road to Volos"
    short = re.sub(r"\s*\b(19|20)\d\d\b", "", d["date"])
    short = re.sub(r"\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b", r"\1", short)
    title = f"{name}, {short} | {rigs.replace(' and ILCA ', ' & ')}, {town}"
    if len(title) > 60:
        title = f"{name} | {rigs.replace(' and ILCA ', ' & ')} training, {town}"
    desc = meta_desc(name, f, d, rigs)
    done = f["end"] < TODAY
    ph = d.get("photo") or "fleet"
    n = days_n(f)
    dd, mon = when(f)
    tiles = "".join(f'<li><svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{EXPECT_ICONS[i % 4]}</svg><span>{e(x)}</span></li>' for i, x in enumerate(d["expect"]))
    provisional = f.get("status") == "provisional"
    ask_q = urllib.parse.quote(f"Hi James, I have a question about the {name} ({d['date']}): ")
    big = f", ../../img/camps/{ph}-2000.webp 2000w" if os.path.exists(os.path.join(ROOT, "img", "camps", ph + "-2000.webp")) else ""
    vimg, vcredit = VENUE_PHOTOS.get(f["venue"], (None, ""))
    venue_guide = f'<a class="cx-textlink" href="../../{guide}">{e(town)} venue guide <span aria-hidden="true">→</span></a>' if guide else ""
    venue_block = f"""
    <section class="cx-venue" aria-labelledby="cx-venue-h">
      <div class="wrap cx-venue-in">
        <figure class="cx-venue-img"><img src="../../{vimg}" alt="" width="800" height="533" loading="lazy" decoding="async"><figcaption class="cx-credit">{vcredit}</figcaption></figure>
        <div>
          <p class="cx-kicker">The venue</p>
          <h2 id="cx-venue-h" class="cx-h">{e(town)}</h2>
          <p>{e(addr)}{'. The club will be confirmed before booking closes.' if provisional else ''}</p>
          {venue_guide}
        </div>
      </div>
    </section>""" if vimg else ""
    summer_link = '<a href="../../advice/road-to-volos/">The road to Volos: the whole summer programme</a>\n        ' if d.get("season") == "summer" else ""
    nxt_html, nx = "", later[0] if later else None
    if nx:
        nimg = f'<img src="{nx["img"]}" alt="" loading="lazy" decoding="async"><span class="cx-credit cx-next-credit">{nx["credit"]}</span>' if nx["img"] else ""
        nxt_html = f"""
    <section class="cx-nextwrap" aria-label="Next camp">
      <div class="wrap">
        <a class="cx-next" href="{nx["href"]}">{nimg}
          <span class="cx-next-k">Next camp</span>
          <span class="cx-next-date"><b>{e(nx["dd"])}</b> {e(nx["mon"])}</span>
          <span class="cx-next-name">{e(nx["name"])}</span>
          <span class="cx-next-meta">{e(nx["meta"])} <span aria-hidden="true">→</span></span>
        </a>
      </div>
    </section>
    <script type="application/json" data-later-camps>{json.dumps(list(later), ensure_ascii=False).replace("<", "\\u003c")}</script>"""
    nx_href, nx_text = (nx["href"], f"Next camp: {nx['dd']} {nx['mon']}") if nx else ("../", "See all camps")
    nx_btn = f'<a class="btn btn-accent cx-btn-book cx-done" href="{nx_href}" data-next-btn><span data-next-text>{e(nx_text)}</span> <span aria-hidden="true">→</span></a>'
    # Only on a finished camp: Google reads hidden text, and quoted "Completed" for a camp still to come (24 Dec 2026).
    # Until the page is rebuilt after the camp, camps.js adds these lines on the day.
    done_btn = f"          {nx_btn}\n" if done else ""
    done_price = '          <p class="cx-bookcard-price cx-done">Completed</p>\n' if done else ""
    done_over = f'          <p class="cx-bookcard-over cx-done">This camp has finished.</p>\n{done_btn}' if done else ""
    return report(has_report, f, d, head(title, desc, "../../", REPORT_HEAD.format(stamp=STAMP)) + f"""<body class="cx cx-page{' is-done' if done else ''}" data-start="{f['start']}" data-end="{f['end']}">
{DONE_JS}
{nav_html("../../")}
  <main id="main">
    <section class="cx-hero is-{ph}" aria-labelledby="cx-title">
      <img class="cx-hero-img" src="../../img/camps/{ph}-1200.webp" srcset="../../img/camps/{ph}-700.webp 700w, ../../img/camps/{ph}-1200.webp 1200w{big}" sizes="100vw" width="1200" height="672" alt="ILCA sailors training with Beyond the Shift" fetchpriority="high" decoding="async">
      <div class="wrap cx-hero-in">
        <a class="cx-back" href="../#{d['slug']}"><span aria-hidden="true">←</span> Back to all camps</a>
        <p class="cx-eyebrow">{e(series)}</p>
        <h1 id="cx-title" class="cx-title">{e(name).replace("Half-Term", '<span class="cx-nb">Half-Term</span>')}</h1>
        <p class="cx-status" data-countdown data-nosnippet><span class="cx-dot" aria-hidden="true"></span><span data-countdown-text>{'Completed' if done else 'Booking open'}</span>{' · <b>Venue TBC</b>' if provisional else ''}</p>
        <p class="cx-hero-lede">{e(d['intro'])}</p>
        <div class="cx-ctas">
          {REPORT_CTA if has_report else ""}<a class="btn btn-accent cx-btn-book cx-live" href="/book/?camp={e(f['id'])}" data-splash>Book this camp <span aria-hidden="true">→</span></a>
{done_btn}          <a class="btn cx-btn-wa cx-live" href="{WHATSAPP}?text={ask_q}" target="_blank" rel="noopener">Ask James a question</a>
        </div>
      </div>
      <p class="cx-credit cx-hero-credit">{e(d.get("credit") or PHOTO_CREDIT_JF)}</p>
    </section>

    <div class="wrap">
      <dl class="cx-hud" aria-label="Camp at a glance">
        <div><dt>Dates</dt><dd><b>{e(dd)}</b> {e(mon)}</dd></div>
        <div><dt>Coached days</dt><dd><b>{n}</b></dd></div>
        <div><dt>Venue</dt><dd><b class="cx-hud-town">{e(town)}</b></dd></div>
        <div><dt>Boats</dt><dd><b>{e(rigs_short.replace('ILCA ', ''))}</b> ILCA</dd></div>
        <div class="cx-hud-price"><dt>Price</dt><dd><b>{e(d['price'])}</b></dd></div>
      </dl>
    </div>

    <section class="cx-body">
      <div class="wrap cx-body-in">
        <div class="cx-body-main">
          <p class="cx-kicker">Main focus</p>
          <h2 class="cx-h">{e(NUM_WORDS.get(n, str(n)))} days at {e(town)}</h2>
          <p class="cx-lede">{e(d['detailFocus'])}</p>{f"""
          <p>{e(d['about'])}</p>""" if d.get("about") else ""}
          <h3 class="cx-h3">What to expect</h3>
          <ul class="cx-tiles">{tiles}</ul>
          <p class="cx-suit"><strong>Suitable for:</strong> ILCA 4 and 6 sailors, primarily those racing nationally with international aspirations.</p>
        </div>
        <aside class="cx-bookcard" aria-label="Booking">
          <p class="cx-bookcard-k">{e(d['date'])}</p>
{done_price}          <p class="cx-bookcard-price cx-live">{e(d['price'])} <small>per sailor</small></p>
          <p class="cx-bookcard-meta">{n} coached days · {e(town)} · {e(rigs)}</p>
          {deadline_html(f, d)}
{done_over}          <a class="btn btn-accent cx-btn-book cx-live" href="/book/?camp={e(f['id'])}" data-splash>Book this camp <span aria-hidden="true">→</span></a>
          <p class="cx-bookcard-or">Questions first? Both open WhatsApp:</p>
          <div class="cx-wa-pair">
            <a class="btn cx-btn-wa" href="{INFO_GROUP}" target="_blank" rel="noopener">{GROUP_ICON}Join the info group</a>
            <a class="btn cx-btn-wa" href="{WHATSAPP}?text={ask_q}" target="_blank" rel="noopener">{WA_ICON}Message James</a>
          </div>
        </aside>
      </div>
    </section>{"" if done else facts_html(f, d)}
{coaches_html("../../", only=d.get("coaches"))}
{venue_block}
{nxt_html}
    <div class="wrap cx-backwrap"><a class="btn cx-btn-line cx-back-btn" href="../#{d['slug']}"><span aria-hidden="true">←</span> Back to all camps</a></div>
    <nav class="wrap cx-more" aria-label="Before you book">
      <a href="../../calendar/">ILCA season calendar 2026/27</a>
      {summer_link}<a href="../../advice/new-to-ilca/">New to ILCAs</a>
      <a href="../../cancellation/">Cancellation policy</a>
      <a href="../../terms/">Terms and conditions</a>
    </nav>
  </main>

  <div class="cx-bar cx-live" data-bookbar aria-hidden="true">
    <span><b>{e(d['price'])}</b> · {e(dd)} {e(mon)}</span>
    <a class="btn btn-accent" href="/book/?camp={e(f['id'])}" tabindex="-1">Book</a>
  </div>
""" + foot_html("../../"))


def photo_wall(html_, before, up, title=None, lede=None):
    """The best photos of the last public camp (tools/gallery.py), with its styles and viewer (James, 24 Dec 2026)."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from gallery import wall
    w = wall(title, lede)
    if not w:
        return html_
    html_ = html_.replace(before, w.strip("\n") + "\n\n" + before, 1)
    html_ = html_.replace(f'  <script src="{up}vt.js', f'  <link rel="stylesheet" href="{up}gallery/photos.css?v={STAMP}">\n  <script src="{up}vt.js', 1)
    return html_.replace(f'<script src="{up}camps/camps.js', f'<script src="{up}gallery/photos.js?v={STAMP}" defer></script>\n  <script src="{up}camps/camps.js', 1)


def report(on, f, d, html_):
    """Who's on the camp under What to expect and the scripts on EVERY camp page (James, 21 Dec 2026: families liked
    seeing who's booked); the Camp Reports section under the at-a-glance strip only once the camp has reports."""
    if on:
        html_ = html_.replace('    <section class="cx-body">', REPORT_SEC.format(camp=e(f["id"]), slug=e(d["slug"])) + '    <section class="cx-body">', 1)
        html_ = html_.replace('<script src="../../camps/camps.js', f'<script src="../../camps/easy.js?v={STAMP}" defer></script>\n  <script src="../../camps/pdf.js?v={STAMP}" defer></script>\n  <script src="../../camps/camps.js', 1)  # Aa, easy reading
    elif f["end"] >= TODAY:
        html_ = photo_wall(html_, '    <section class="cx-coaches"', "../../", "What a camp looks like")
    html_ = re.sub(r'(<p class="cx-suit">.*?</p>)', lambda m: m.group(1) + REPORT_WHO.format(camp=e(f["id"])), html_, count=1)
    return html_.replace('<script src="../../camps/camps.js', REPORT_JS.format(stamp=STAMP) + '<script src="../../camps/camps.js', 1)


def load_all_details():
    det = open(os.path.join(ROOT, "data", "camps.js"), encoding="utf-8").read()
    return json.loads(det[det.index("{", det.index("BTS_CAMP_DETAILS")):det.rstrip().rstrip(";").rindex("}") + 1])


# Past series for the track record. Autumn comes from the event data; summer 2026 needs James's facts (dates, venues).
PAST_SERIES = [
    {"key": "autumn", "title": "Autumn Training Series 2026", "line": "Weekend series and race camps at WPNSA and Poole Yacht Club, September to November 2026.",
     "ids": ["ats1", "ats2", "ats3", "ats4", "race1", "race2", "ats5"]},
]


def track_record(det):
    """'Already on the water': the series we have run, each camp ticked off (12 Dec, James: history gives the programme authority)."""
    ev = {f["id"]: f for f in all_events(include_past=True)}
    allw = load_all_details()
    blocks = []
    for sr in PAST_SERIES:
        fs = [ev[i] for i in sr["ids"] if i in ev and ev[i]["end"] < TODAY]
        if not fs:
            continue
        days = sum(days_n(f) for f in fs)
        venues = sorted({TOWNS.get(f["venue"], f["venue"]) for f in fs})
        rows = "".join(f"""
            <li><span class="cx-tick" aria-hidden="true">✓</span><b>{e(' '.join(when(f)))}</b><span class="cx-past-focus">{e(allw.get(f['id'], {}).get('focus') or f.get('note', ''))}</span><small>{e(TOWNS.get(f['venue'], f['venue']))}</small></li>""" for f in fs)
        blocks.append(f"""
        <details class="cx-past">
          <summary>
            <span class="cx-tick" aria-hidden="true">✓</span>
            <span class="cx-past-title"><strong>{e(sr['title'])}</strong><span>{len(fs)} camps · {days} coached days · {e(' & '.join(venues))}</span></span>
            <span class="cx-past-more" aria-hidden="true"><span class="cx-past-open">See every camp</span><span class="cx-past-close">Hide</span></span>
          </summary>
          <ol class="cx-past-list">{rows}
          </ol>
        </details>""")
    if not blocks:
        return ""
    return f"""
    <section class="cx-track" aria-labelledby="cx-track-h">
      <div class="wrap">
        <div class="cx-sechead">
          <p class="cx-kicker">Already on the water</p>
          <h2 id="cx-track-h" class="cx-h">Our track record</h2>
          <p>Already run, with the same two coaches. The winter programme carries on from here.</p>
        </div>{''.join(blocks)}
      </div>
    </section>"""


def hub(camps):
    """/camps/: every upcoming camp, as an advert for the programme (design pass 12 Dec)."""
    det = {f["id"]: d for f, d in camps}
    evs = all_events()
    every = all_events(include_past=True)
    items, cards, stops = [], [], []
    nxt = next((f for f in evs if f["id"] in det), None)
    feb = next((f for f in evs if f["id"] == "winterFebruary"), None)
    stop_list = [f for f in evs if (det.get(f["id"], {}).get("season") == "summer") or f["id"] in ("bts-pre-nats", "volos-support")]
    total = len(stop_list)
    allwin = load_all_details()
    for f in every:
        d = det.get(f["id"]) or (allwin.get(f["id"]) if allwin.get(f["id"], {}).get("season") == "winter" else None)
        if d and d.get("season") == "winter" and d.get("slug"):
            dd, mon = when(f)
            n = days_n(f)
            ph = d.get("photo") or "fleet"
            name = d["title"].replace("Winter Training Series - ", "")
            tag = '<span class="cx-pill is-next">Next up</span>' if nxt and f["id"] == nxt["id"] else ""
            wi = len(cards) + 1
            cards.append(f"""
          <li class="cx-stop" id="{d['slug']}" data-stop data-start="{f['start']}" data-end="{f['end']}" data-when="{e(dd)} {e(mon)}"{f' data-keep="{d["keep"]}"' if d.get("keep") else ""}>
            <span class="cx-stop-pin" aria-hidden="true">{wi}</span>
            <a class="cx-stop-card" href="{d['slug']}/">
              <span class="cx-stop-img"><img src="../img/camps/{ph}-700.webp" alt="" loading="lazy" decoding="async"{f' style="object-position:{PHOTO_FOCUS[ph]}"' if ph in PHOTO_FOCUS else ""}><span class="cx-credit">{e(d.get("credit") or PHOTO_CREDIT_JF)}</span></span>
              <span class="cx-stop-body">
                <span class="cx-stop-k">{e(dd)} {e(mon)}{tag}</span>
                <strong class="cx-stop-town">{e(name)}</strong>
                <span class="cx-stop-when">{n} days · {e(TOWNS.get(f['venue'], f['venue']))} · {e(d['price'])}</span>
                <span class="cx-stop-name">{e(d['intro'])}</span>
                <span class="cx-stop-go">See the camp <span aria-hidden="true">→</span></span>
              </span>
            </a>
          </li>""")
            items.append(f"{SITE}/camps/{d['slug']}/")
    for i, f in enumerate(stop_list):
        d = det.get(f["id"])
        dd, mon = when(f)
        town = TOWNS.get(f["venue"], f["venue"])
        img, credit = VENUE_PHOTOS.get(f["venue"], ("", ""))
        if d and f["venue"] == "Poole Yacht Club":  # home venue: show our own camp photo, not the same harbour shot three times
            img, credit = f"img/camps/{d.get('photo') or 'fleet'}-700.webp", PHOTO_CREDIT_JF
        if f["id"] == "volos-support":
            href, label = "volos-worlds-2027/", "ILCA 6 Youth Worlds coaching package"
        elif d:
            href, label = f"{d['slug']}/", d["title"].replace("Winter Training Series - ", "")
        else:
            href, label = "../advice/road-to-volos/" + f.get("prog", ""), f["name"]
        pills = ""
        if f["id"] == "volos-support":
            pills += '<span class="cx-pill is-goal">The goal</span>'
        if f.get("status") == "provisional":
            pills += '<span class="cx-pill">Venue TBC</span>'
        if f["id"] == "bts-pre-nats":
            pills += '<span class="cx-pill">Pre-Nationals</span>'
        sid = f' id="{d["slug"]}"' if d and d.get("season") == "summer" else (' id="volos-worlds-2027"' if f["id"] == "volos-support" else "")
        stops.append(f"""
          <li class="cx-stop{' is-goal' if f['id'] == 'volos-support' else ''}"{sid} data-stop data-start="{f['start']}" data-end="{f['end']}" data-when="{e(dd)} {e(mon)}">
            <span class="cx-stop-pin" aria-hidden="true">{i + 1}</span>
            <a class="cx-stop-card" href="{e(href)}">
              <span class="cx-stop-img"><img src="../{img}" alt="" loading="lazy" decoding="async"><span class="cx-credit">{re.sub(r"<[^>]+>", "", credit)}</span></span>
              <span class="cx-stop-body">
                <span class="cx-stop-k">Stop {i + 1}<i>/{total}</i>{pills}</span>
                <strong class="cx-stop-town">{e(town)}</strong>
                <span class="cx-stop-when">{e(dd)} {e(mon)} · {days_n(f)} days</span>
                <span class="cx-stop-name">{e(label)} <span aria-hidden="true">→</span></span>
              </span>
            </a>
          </li>""")
        if not href.startswith(".."):
            items.append(f"{SITE}/camps/{href}")
    ld = json.dumps({"@context": "https://schema.org", "@type": "ItemList", "name": "Beyond the Shift ILCA training camps",
                     "itemListElement": [{"@type": "ListItem", "position": i + 1, "url": u} for i, u in enumerate(dict.fromkeys(items))]}, ensure_ascii=False)
    venues = len({f["venue"] for f in evs if f["id"] in det or f["id"] in ("bts-pre-nats", "volos-support")})
    feat = ""
    if nxt:
        d = det[nxt["id"]]
        dd, mon = when(nxt)
        ph = d.get("photo") or "fleet"
        name = d["title"].replace("Winter Training Series - ", "")
        feat = f"""
    <section class="cx-feature" aria-labelledby="cx-feature-h" data-start="{nxt['start']}" data-end="{nxt['end']}">
      <div class="wrap">
        <div class="cx-feature-card">
          <a class="cx-feature-img" href="{d['slug']}/" tabindex="-1" aria-hidden="true"><img src="../img/camps/{ph}-1200.webp" alt="" width="1200" height="672" loading="lazy" decoding="async"><span class="cx-card-date is-big"><b>{e(dd)}</b>{e(mon)}</span></a>
          <div class="cx-feature-body">
            <p class="cx-status is-dark" data-countdown data-nosnippet><span class="cx-dot" aria-hidden="true"></span><span data-countdown-text>Next up</span></p>
            <h2 id="cx-feature-h" class="cx-h">{e(name)}</h2>
            <p class="cx-feature-meta">{e(d['date'])} · {days_n(nxt)} coached days · {e(TOWNS.get(nxt['venue'], nxt['venue']))} · {e(d['price'])}</p>
            <p>{e(d['intro'])}</p>
            <div class="cx-ctas">
              <a class="btn btn-accent" href="/book/?camp={e(nxt['id'])}" data-splash>Book this camp <span aria-hidden="true">→</span></a>
              <a class="btn cx-btn-line" href="{d['slug']}/">See the camp</a>
            </div>
          </div>
        </div>
      </div>
    </section>"""
    winter = f"""
    <section class="cx-winter" id="winter" aria-labelledby="cx-winter-h">
      <div class="wrap">
        <div class="cx-sechead">
          <p class="cx-kicker">Winter 2026/27 · booking open</p>
          <h2 id="cx-winter-h" class="cx-h">Winter at Poole</h2>
          <p>Weekend blocks and school-holiday weeks at Poole Yacht Club, building through the winter towards the spring season.</p>
        </div>
        <ol class="cx-stops is-light" data-road>
          <li class="cx-road-line" aria-hidden="true"><i data-road-fill></i></li>{''.join(cards)}
        </ol>
      </div>
    </section>""" if cards else ""
    q = urllib.parse.quote("Hi James, I have a question about the camps: ")
    hero_img = "plane"
    return head("ILCA 4 & 6 training camps 2026/27 | Beyond the Shift",
                "ILCA 4 and 6 training camps at Poole and Weymouth, winter 2026/27 and summer 2027, coached by British Sailing Squad sailors James Foster and Kai Wolgram.",
                "../", f'\n  <script type="application/ld+json">{ld}</script>') + f"""<body class="cx cx-hub">
{nav_html("../")}
  <main id="main">
    <section class="cx-hero is-hub" aria-labelledby="cx-title">
      <img class="cx-hero-img" src="../img/camps/{hero_img}-1200.webp" srcset="../img/camps/{hero_img}-700.webp 700w, ../img/camps/{hero_img}-1200.webp 1200w" sizes="100vw" width="1200" height="672" alt="ILCA sailor planing downwind at a Beyond the Shift camp" fetchpriority="high" decoding="async">
      <div class="wrap cx-hero-in">
        <nav class="cx-crumbs" aria-label="Breadcrumb"><a href="../">Home</a> <span aria-hidden="true">/</span> Training camps</nav>
        <p class="cx-eyebrow">ILCA 4 &amp; 6 · Poole · Weymouth · the road to Volos</p>
        <h1 id="cx-title" class="cx-title"><span>ILCA 4 &amp; 6</span> Training camps</h1>
        <p class="cx-hero-lede"><b>Two British Sailing Squad coaches.</b> For ILCA (Laser) 4 and 6 sailors with national and international ambition.</p>
        <div class="cx-faces">
          <span class="cx-faces-pics" aria-hidden="true"><img src="../{COACHES[0][2]}" alt="" style="object-position:{COACHES[0][5]}"><img src="../{COACHES[1][2]}" alt="" style="object-position:{COACHES[1][5]}"></span>
          <span>Coached by <b>Kai Wolgram</b> &amp; <b>James Foster</b></span>
        </div>
        <div class="cx-ctas">
          <a class="btn btn-accent cx-btn-book" href="#winter">See the camps <span aria-hidden="true">↓</span></a>
          <a class="btn cx-btn-wa" href="{WHATSAPP}?text={q}" target="_blank" rel="noopener">Message James</a>
        </div>
      </div>
      <p class="cx-credit cx-hero-credit">{PHOTO_CREDIT_JF}</p>
    </section>

    <div class="wrap">
      <dl class="cx-hud" aria-label="The programme at a glance">
        <div><dt>Camps</dt><dd><b>{len(items)}</b></dd></div>
        <div><dt>Venues</dt><dd><b>{venues}</b></dd></div>
        <div><dt>Coaches</dt><dd><b>2</b> James &amp; Kai</dd></div>
        <div class="cx-hud-price"><dt>Next camp</dt><dd data-hud-next data-start="{nxt['start'] if nxt else ''}"><b>{e(when(nxt)[0] + ' ' + when(nxt)[1]) if nxt else '—'}</b></dd></div>
      </dl>
    </div>
{feat}
{track_record(det)}
{winter}
    <section class="cx-road" id="summer" aria-labelledby="cx-road-h">
      <div class="wrap">
        <div class="cx-sechead is-dark">
          <p class="cx-kicker">Summer 2027 · booking open</p>
          <h2 id="cx-road-h" class="cx-h">The road to Volos</h2>
          <p>{total} summer stops, building to the ILCA 6 Youth Worlds in Volos, Greece.</p>
        </div>
        <div class="cx-vlinks" data-vlinks>
          <a class="cx-vlink is-guide" href="../advice/volos-guide/">
            <span class="cx-vlink-img"><img src="../advice/road-to-volos/img/volos-800.webp" alt="" loading="lazy" decoding="async"></span>
            <span class="cx-vlink-badge">Start here</span>
            <span class="cx-vlink-body">
              <span class="cx-vlink-k">Kai's Guide to Volos</span>
              <strong>Everything for the trip</strong>
              <span>Entry, travel, accommodation, charter boats and coaching for the 2027 Youth Worlds.</span>
              <span class="cx-vlink-go">Open the guide <span aria-hidden="true">→</span></span>
            </span>
          </a>
          <a class="cx-vlink" href="../advice/road-to-volos/">
            <span class="cx-vlink-img"><img src="../advice/road-to-volos/img/volos-bay-750.webp" alt="" loading="lazy" decoding="async"></span>
            <span class="cx-vlink-body">
              <span class="cx-vlink-k">The road to Volos</span>
              <strong>Why each venue</strong>
              <span>How the summer camps fit together on the way to the Worlds.</span>
              <span class="cx-vlink-go">Read the plan <span aria-hidden="true">→</span></span>
            </span>
          </a>
        </div>
        <p class="cx-vlink-credit">Photos: <a href="https://commons.wikimedia.org/wiki/File:Volos_Promenade_City@20171022.JPG" target="_blank" rel="noopener">Hajotthu</a> and <a href="https://commons.wikimedia.org/wiki/File:Volos_view_from_Pelion.JPG" target="_blank" rel="noopener">Tsints</a>, <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a></p>
        <ol class="cx-stops" data-road>
          <li class="cx-road-line" aria-hidden="true"><i data-road-fill></i></li>{''.join(stops)}
        </ol>
      </div>
    </section>

    <section class="cx-incl" aria-labelledby="cx-incl-h">
      <div class="wrap">
        <div class="cx-sechead">
          <p class="cx-kicker">At every camp</p>
          <h2 id="cx-incl-h" class="cx-h">What you get</h2>
        </div>
        <ul class="cx-tiles is-4">
          <li><svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{EXPECT_ICONS[0]}</svg><span>High-intensity on-water sessions</span></li>
          <li><svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{EXPECT_ICONS[1]}</svg><span>Video analysis</span></li>
          <li><svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{EXPECT_ICONS[2]}</svg><span>Individual feedback</span></li>
          <li><svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{EXPECT_ICONS[3]}</svg><span>Personalised post-camp summary</span></li>
        </ul>
      </div>
    </section>
{coaches_html("../")}
{ask_band("../", q)}
    <nav class="wrap cx-more" aria-label="Before you book">
      <a href="../calendar/">ILCA season calendar 2026/27</a>
      <a href="../advice/new-to-ilca/">New to ILCAs</a>
      <a href="../cancellation/">Cancellation policy</a>
      <a href="../terms/">Terms and conditions</a>
    </nav>
  </main>
""" + foot_html("../")


def main():
    camps = load()
    open(os.path.join(ROOT, "camps", "index.html"), "w", encoding="utf-8", newline="\n").write(photo_wall(hub(camps), '    <section class="cx-road" id="summer"', "../"))
    print("wrote camps/ (hub)")
    urls = [f"{SITE}/camps/"]
    # the next camp after each one: any later camp with its own page (or the Volos package)
    det = {f["id"]: d for f, d in camps}
    order = []
    for ev in all_events():
        if ev["id"] in det:
            order.append((ev, "../" + det[ev["id"]]["slug"] + "/", det[ev["id"]]["title"].replace("Winter Training Series - ", ""), det[ev["id"]]))
        elif ev["id"] == "volos-support":
            order.append((ev, "../volos-worlds-2027/", "ILCA 6 Youth Worlds coaching package"))
    later = [next_info(*o) for o in order]
    for f, d in load(past=True) + camps:
        folder = os.path.join(ROOT, "camps", d["slug"])
        os.makedirs(folder, exist_ok=True)
        open(os.path.join(folder, "index.html"), "w", encoding="utf-8", newline="\n").write(page(f, d, [x for x in later if x["start"] > f["start"]]))
        if f["end"] >= TODAY:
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
    if os.path.exists(os.path.join(ROOT, "gallery", "index.html")) and "/gallery/</loc>" not in sm:
        lines = f"\n  <url><loc>{SITE}/gallery/</loc><lastmod>{TODAY}</lastmod><priority>0.7</priority></url>" + lines
    sm = sm.replace("\n</urlset>", lines + "\n</urlset>")
    open(sm_path, "w", encoding="utf-8", newline="\n").write(sm)
    print(len(urls), "camp pages; sitemap updated")


if __name__ == "__main__":
    main()
