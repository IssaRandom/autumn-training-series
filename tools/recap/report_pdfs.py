"""PDF copies of the Camp Reports and the private sailor reports, for the "Save as PDF" button (James, 30 Dec 2026).

    python tools/recap/report_pdfs.py new-year-camp-1-2026          only what has changed since last time
    python tools/recap/report_pdfs.py new-year-camp-1-2026 --all    every PDF again

camp_notes.py and sailor_reports.py run this themselves, so a new or edited report always gets new PDFs.
Three versions of each report:
    print   printer friendly: white paper, no background picture, no photos; the cards keep their colours
    easy    dyslexia mode: OpenDyslexic letters, bigger, one column, pale yellow cards
    site    as on the website: background picture, photos and colours
Reads the sealed data.json files (so the PDFs always match what is on the page) and writes, beside them:
    camps/<slug>/report/pdf/<id>.bin     sealed with the camp key
    camps/<slug>/sailors/pdf/<id>.bin    sealed with that sailor's own random key, which sits inside their sealed report: another
                                         family's passcode, or the camp password, never opens it
The ids go into the sealed notes, never into anything public. id = hash of the content, so an unchanged report is not made again.
Readable copies for sending by hand: recaps/<slug>/pdf/ (gitignored). The look is report-pdf.css.
"""
import base64, hashlib, hmac, html, io, json, math, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # noqa: E402
from PIL import Image  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SITE = os.path.join(REPO, "autumn-training-series")
MODES = {"print": "printer friendly", "easy": "dyslexia mode", "site": "website look"}
HOST = "http://report.local/"
SAILOR_LOOK = {"christmas-camp-2026": "xmas"}   # every other camp has the New Year look (sr-ny in sailors.css)


def read(path, mode="r"):
    with open(path, mode, **({} if "b" in mode else {"encoding": "utf-8"})) as f:
        return f.read()


def unseal(key, data):
    return AESGCM(key).decrypt(data[:12], data[12:], None)


def camp_name(slug):
    page = os.path.join(SITE, "camps", slug, "index.html")
    m = re.search(r"<h1[^>]*>(.*?)</h1>", read(page), re.S)
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", m[1]))).strip() if m else slug


# ---------- the pages ----------
def lights():
    """The Christmas bulbs, all lit (sailors.js draws the same string)."""
    n, w, col = 13, 720, ["#ffcf7a", "#ff5a5f", "#ffcf7a", "#6fb1ff", "#ffcf7a", "#5fd39a"]
    y = lambda x: 10 + 30 * abs(math.sin(x / w * math.pi * 3))
    grads = "".join(f'<radialGradient id="h{c[1:]}"><stop offset="0" stop-color="{c}" stop-opacity=".8"/><stop offset=".35" stop-color="{c}" stop-opacity=".3"/>'
                    f'<stop offset="1" stop-color="{c}" stop-opacity="0"/></radialGradient>' for c in dict.fromkeys(col))
    bulbs = "".join(f'<g transform="translate({x:.1f} {y(x):.1f})"><circle cy="13" r="30" fill="url(#h{c[1:]})"/><rect x="-4" y="-1" width="8" height="7" rx="2" fill="#123d2d"/>'
                    f'<path d="M-5 6h10c2.6 5 1.4 12-5 18c-6.4-6-7.6-13-5-18z" fill="{c}"/></g>'
                    for x, c in (((i + .5) * w / n, col[i % len(col)]) for i in range(n)))
    line = " ".join(f"{i * w / 60},{y(i * w / 60):.1f}" for i in range(61))
    return f'<svg class="p-lights" viewBox="0 0 {w} 80"><defs>{grads}</defs><polyline points="{line}" fill="none" stroke="#0d2f22" stroke-width="3"/>{bulbs}</svg>'


def page(kind, mode, camp, title, sub, cards, look="ny", hero=None, fan=(), bg=None, title_tag=""):
    """One report as a web page made for A4. The empty table head and foot repeat on every sheet: they are the top and bottom margins."""
    top = f'<header class="p-top"><p class="p-brand">Beyond the Shift</p><h1>{html.escape(title)}</h1><p class="p-sub">{html.escape(sub)}</p></header>'
    back = end = ""
    if mode == "site" and kind == "sailor":
        own = f'<div class="p-own" style="background-image:url({bg})"></div>' if bg else ""
        back = f'<div class="p-bg p-{look}{" is-own" if bg else ""}"></div>{own}'
        top = (f'<section class="p-hero">{lights() if look == "xmas" else ""}<figure>{f"<img src={hero}>" if hero else ""}<figcaption><h1>{html.escape(title)}</h1>'
               f'<p>{html.escape(sub)}</p></figcaption></figure></section>')
    elif mode == "site":
        photos = "".join(f'<img src="{u}" style="--o:{i - (len(fan) - 1) / 2}">' for i, u in enumerate(fan))
        top = (f'<div class="p-band{"" if hero else " no-photo"}">{f"<i style=background-image:url({hero})></i>" if hero else ""}<header><p>{html.escape(camp)}</p><h1>{html.escape(title)}</h1></header>'
               f'{f"<div class=p-fan>{photos}</div>" if photos else ""}</div>')
    if kind == "sailor":
        words = ("Merry Christmas", "Thanks for a brilliant week on the water. Have a great break, and we'll see you out there next year.") if look == "xmas" else \
                ("Happy New Year", "Thanks for a brilliant camp. See you on the water in 2027.") if look == "ny" else ("Thanks for coming", "See you on the water.")
        end = f'<section class="p-end"><h2>{words[0]}</h2><p>{words[1]}<b>James and Kai</b></p></section>'
    # the last card of a sailor's report is the present (Christmas) or the blue-topped card (New Year), as in sailors.js
    if kind == "sailor":
        i = cards.rfind('<section class="card')
        cards = cards[:i] + cards[i:].replace('<section class="card', '<section class="is-gift card', 1)
        n = iter(range(99))
        cards = re.sub(r'<span class="n">', lambda m: f'<span class="n b{next(n) % 3}">', cards)
    sr = "sr " + ("" if look == "xmas" else "sr-ny ") if kind == "sailor" and mode == "site" else ""
    sheets = ["camps/report.css"] + (["camps/sailors.css"] if sr else []) + ["__pdf.css"]
    return f"""<!doctype html><html lang="en-GB" class="{'easy' if mode == 'easy' else ''}"><head><meta charset="utf-8"><title>{html.escape(title_tag or title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&display=block">
{''.join(f'<link rel="stylesheet" href="{HOST}{s}">' for s in sheets)}</head>
<body class="{sr}p p-{mode} p-{kind}">{back}<table class="p-t"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td>
{top}<div class="rc">{cards}</div>{end}</td></tr></tbody></table></body></html>"""


# ---------- the printer: one Chromium for the whole run, started only if something has changed ----------
class Printer:
    def __init__(self):
        self.pw = self.browser = None
        self.files = {}

    def pic(self, name, data, size):
        im = Image.open(io.BytesIO(data)).convert("RGB")
        im.thumbnail((size, size))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=78, optimize=True)
        self.files[name] = buf.getvalue()
        return HOST + name

    def serve(self, route):
        path = route.request.url[len(HOST):].split("?")[0]
        if path in self.files:
            return route.fulfill(body=self.files[path], content_type="text/html; charset=utf-8" if path.endswith("html") else "image/jpeg")
        file = os.path.join(HERE, "report-pdf.css") if path == "__pdf.css" else os.path.join(SITE, *path.split("/"))
        if path.endswith(".webp"):   # a PDF stores webp uncompressed (1.4 MB a report), a jpeg as it is
            self.pic(path, read(file, "rb"), 1300)
            return route.fulfill(body=self.files[path], content_type="image/jpeg")
        return route.fulfill(path=file) if os.path.isfile(file) else route.abort()

    def pdf(self, doc, mode, kind, foot):
        if not self.browser:
            from playwright.sync_api import sync_playwright
            self.pw = sync_playwright().start()
            self.browser = self.pw.chromium.launch()
        pg = self.browser.new_page(viewport={"width": 1000, "height": 1300})
        failed = []
        pg.on("requestfailed", lambda r: failed.append(r.url))
        pg.route(HOST + "**", self.serve)
        self.files["__doc.html"] = doc.encode()
        pg.goto(HOST + "__doc.html", wait_until="networkidle")
        pg.evaluate("document.fonts.ready")
        display = "OpenDyslexic" if mode == "easy" else "Barlow Condensed"
        if failed or not pg.evaluate("f => [...document.fonts].some(x => x.family.replace(/\"/g, '') === f && x.status === 'loaded')", display):
            sys.exit(f"PDF not made: something didn't load ({display}) {failed}")   # never a PDF in the wrong letters
        opts = {"format": "A4", "print_background": True, "scale": {"print": .8 if kind == "camp" else .9, "easy": .84, "site": .8 if kind == "camp" else .9}[mode], "tagged": True}
        if mode != "site":   # page numbers only on the versions meant for paper
            opts.update(display_header_footer=True, header_template="<span></span>", margin={"top": "12mm", "bottom": "16mm", "left": "12mm", "right": "12mm"},
                        footer_template=f'<div style="width:100%;margin:0 12mm;display:flex;justify-content:space-between;font:{"10px Verdana" if mode == "easy" else "8px Arial"},sans-serif;color:#52627a">'
                                        f'<span>{html.escape(foot)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>')
        out = pg.pdf(**opts)
        pg.close()
        return out

    def close(self):
        if self.browser:
            self.browser.close()
            self.pw.stop()


class Shelf:
    """The sealed files of one folder: makes what is missing, keeps what is unchanged, removes what nobody links to."""

    def __init__(self, folder, plain, printer, fresh):
        self.folder, self.plain, self.printer, self.fresh, self.keep, self.made = folder, plain, printer, fresh, set(), 0
        # a change to the cards makes new PDFs; a change to buttons or other parts of the page doesn't
        cards = [ln for f in ("report.css", "sailors.css") for ln in read(os.path.join(SITE, "camps", f)).splitlines() if ".rc" in ln]
        self.look = "\n".join([read(os.path.join(HERE, "report-pdf.css")), read(os.path.abspath(__file__))] + cards).encode()

    def put(self, key, name, kind, foot, docs):
        from camp_notes import seal
        ids = {}
        for mode, doc in docs.items():
            pics = b"".join(self.printer.files.get(u, b"") for u in re.findall(re.escape(HOST) + r"(__\w+\.jpg)", doc))
            fid = hmac.new(key, self.look + doc.encode() + pics, "sha256").hexdigest()[:16]
            file, copy = os.path.join(self.folder, fid + ".bin"), os.path.join(self.plain, f"{name} - {MODES[mode]}.pdf")
            if self.fresh or not os.path.exists(file):
                data = self.printer.pdf(doc, mode, kind, foot)
                os.makedirs(self.folder, exist_ok=True)
                with open(file, "wb") as f:
                    f.write(seal(key, data))
                self.made += 1
                print(f"  {name} - {MODES[mode]}: {len(data) // 1024} KB")
            os.makedirs(self.plain, exist_ok=True)
            with open(copy, "wb") as f:
                f.write(unseal(key, read(file, "rb")))
            ids[mode] = fid
            self.keep.add(fid + ".bin")
        return ids

    def tidy(self):
        for f in os.listdir(self.folder) if os.path.isdir(self.folder) else []:
            if f.endswith(".bin") and f not in self.keep:
                os.remove(os.path.join(self.folder, f))


def attach(slug, fresh=False):
    from camp_notes import camp_key, seal
    from sailor_reports import clean, link_key
    src, camp_dir, camp = os.path.join(REPO, "recaps", slug), os.path.join(SITE, "camps", slug), camp_name(slug)
    key, plain, printer = camp_key(slug)[1], os.path.join(src, "pdf"), Printer()
    file = os.path.join(camp_dir, "report", "data.json")
    data = json.loads(read(file))
    notes = json.loads(unseal(key, base64.b64decode(data["blob"])))
    was = json.dumps(notes)

    def photo(pid, name, size):
        raw = read(os.path.join(camp_dir, "report", "p", f"{pid}.{'jpg' if data.get('open') else 'bin'}"), "rb")
        return printer.pic(name, raw if data.get("open") else unseal(key, raw), size)

    try:
        shelf = Shelf(os.path.join(camp_dir, "report", "pdf"), plain, printer, fresh)
        long = {d["date"]: d["long"] for d in data["days"]}
        for d in notes["days"]:
            d.pop("pdf", None)
            if not d["html"]:
                continue
            title, k = long[d["date"]], len(d["photos"])
            hero = photo(d["hero"], f"__h{d['date'].replace('-', '')}.jpg", 1500) if d["hero"] else None
            picks = d["photos"] if k <= 5 else [d["photos"][round(i * (k - 1) / 4)] for i in range(5)]
            fan = [photo(p["id"], f"__f{i}_{d['date'].replace('-', '')}.jpg", 520) for i, p in enumerate(picks)]
            foot = f"Beyond the Shift · {camp} · {title}"
            docs = {m: page("camp", m, camp, title, f"Camp Report · {camp}", d["html"], hero=hero if m == "site" else None, fan=fan if m == "site" else (),
                            title_tag=f"{camp}, {title}") for m in MODES}
            d["pdf"] = shelf.put(key, f"{camp}, {d['date']}", "camp", foot, docs)
        shelf.tidy()
        if json.dumps(notes) != was:
            data["blob"] = base64.b64encode(seal(key, json.dumps(notes).encode())).decode()
            with open(file, "w", encoding="utf-8") as f:
                f.write(json.dumps(data))
        made = shelf.made

        file, people_f = os.path.join(camp_dir, "sailors", "data.json"), os.path.join(src, "sailors", "messages.json")
        if os.path.exists(file) and os.path.exists(people_f):
            sealed, token, people = json.loads(read(file)), link_key(os.path.join(src, "sailors")), json.loads(read(people_f))
            keys_f = os.path.join(src, "sailors", "pdf-keys.json")   # private, like link-key.txt: one random key per sailor
            keys = json.loads(read(keys_f)) if os.path.exists(keys_f) else {}
            shelf = Shelf(os.path.join(camp_dir, "sailors", "pdf"), os.path.join(plain, "sailors"), printer, fresh)
            look, changed, found = SAILOR_LOOK.get(slug, "ny"), False, set()
            hero = photo(notes["lead"], "__lead.jpg", 1500) if notes.get("lead") else None
            for p in people:
                keys.setdefault(p["id"], base64.b64encode(os.urandom(32)).decode())
                own = base64.b64decode(keys[p["id"]])
                for pw in p["pw"]:
                    k = hashlib.pbkdf2_hmac("sha256", f"{token}:{clean(pw)}".encode(), base64.b64decode(sealed["salt"]), sealed["rounds"], 32)
                    for i, r in enumerate(sealed["reports"]):
                        try:
                            rep = json.loads(unseal(k, base64.b64decode(r)))
                        except Exception:
                            continue
                        found.add(p["id"])
                        old = rep.pop("pdf", None)
                        foot = f"Beyond the Shift · {camp} · {rep['name']}"
                        docs = {m: page("sailor", m, camp, rep["name"], rep["sub"], rep["html"], look=look, hero=hero, bg=rep.get("bg"),
                                        title_tag=f"{rep['name']}, {camp}") for m in MODES}
                        rep["pdf"] = {"key": keys[p["id"]], **shelf.put(own, f"{p['name']}, {camp}", "sailor", foot, docs)}
                        if rep["pdf"] != old:
                            sealed["reports"][i], changed = base64.b64encode(seal(k, json.dumps(rep).encode())).decode(), True
                        break
            if missing := {p["id"] for p in people} - found:
                sys.exit(f"no sealed report for {missing}: run sailor_reports.py {slug} first")
            with open(keys_f, "w", encoding="utf-8") as f:
                json.dump(keys, f, indent=1)
            shelf.tidy()
            if changed:
                with open(file, "w", encoding="utf-8") as f:
                    json.dump(sealed, f)
            made += shelf.made
    finally:
        printer.close()
    print(f"PDFs: {made} made; readable copies in {os.path.relpath(plain, REPO)}")


if __name__ == "__main__":
    attach(sys.argv[1], "--all" in sys.argv)
