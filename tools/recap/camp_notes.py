"""Camp Reports (password-locked camp notes) for a camp page: every day's recap + photos, encrypted so the public repo holds no readable notes.

    python tools/recap/camp_notes.py christmas-camp-2026

Sources (gitignored, private): recaps/<camp-slug>/
    password.txt          the password sailors type (one line)
    2026-12-19.md ...     the written Camp Report for that date (same format as recap.py, see SKILL.md); optional
    2026-12-19/ ...       photos for that date (jpg/png/webp, filename order); optional. A date needs one or the other.
                          A photo named hero*.jpg is the day's hero (behind the photo fan, card cover, highlight);
                          without one the first photo is used.
Output (committed, deployed): autumn-training-series/camps/<camp-slug>/report/
    data.json             public counts (days, cards, photos) + the notes sealed with AES-GCM
    p/<n>.bin             each photo, sealed the same way (full size: story view, hero)
    p/<n>s.bin            a small copy for the photo strip (James, 22 Dec)
    camps/report.css      shared styles (recap.css scoped under .rc + report.css); camps/report.js shows it all
Key = PBKDF2-SHA256(password, salt from the slug, 310k rounds). The camp page unlocks it in the browser (WebCrypto);
a correct password is remembered on that device. Signed-in parents booked on the camp get the password from Apps Script. Re-run after adding a day: the page is rebuilt from all days, and the share PNGs + link-preview card are refreshed too.
"""
import base64, datetime, hashlib, html, io, json, os, re, sys
from concurrent.futures import ThreadPoolExecutor
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from recap import parse, render_cards  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SITE = os.path.join(REPO, "autumn-training-series")
ROUNDS = 310000


def seal(key, data):
    iv = os.urandom(12)
    return iv + AESGCM(key).encrypt(iv, data, None)


def scoped_css():
    """recap.css with every rule put under .rc, so it can't touch the site's own styles."""
    css = re.sub(r"/\*.*?\*/", "", open(os.path.join(HERE, "recap.css"), encoding="utf-8").read(), flags=re.S)

    def fix(m):
        sel = m[3].strip()
        if sel.startswith(":root") or sel in ("body", "*", "b", ".recap", "footer", "h1"):
            sel = ".rc-x" if sel != ":root" else ".rc"  # variables move to .rc; page-level rules are dropped
        else:
            sel = ", ".join(".rc " + s.strip() for s in sel.split(","))
        return f"{m[1]}{m[2]}{sel} {{"
    return re.sub(r"([{}]|^)(\s*)([^{};@]+?)\s*\{", fix, css)


def cond_html(meta):
    """cond: line (conditions / venue / tide) as one quiet line above the cards (21 Dec)."""
    if not meta.get("cond"):
        return ""
    return '<p class="cond">' + " <i>·</i> ".join(html.escape(x.strip()) for x in meta["cond"].split("|")) + "</p>"


def photo(path, size=1600):
    im = Image.open(path)
    im.draft("RGB", (size, size))  # big phone JPEGs decode at the nearest size up: much quicker, same result
    im = im.convert("RGB")
    im.thumbnail((size, size))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=82, optimize=True)  # re-saving drops EXIF (no GPS or phone details)
    small, sbuf = im.copy(), io.BytesIO()
    small.thumbnail((640, 640))
    small.save(sbuf, "JPEG", quality=72, optimize=True)
    return buf.getvalue(), im.size, sbuf.getvalue()


def main(slug):
    srcdir = os.path.join(REPO, "recaps", slug)
    pw = open(os.path.join(srcdir, "password.txt"), encoding="utf-8").read().strip()
    salt = hashlib.sha256(f"bts-notes:{slug}".encode()).digest()[:16]
    key = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, ROUNDS, 32)
    out = os.path.join(SITE, "camps", slug, "report")
    os.makedirs(os.path.join(out, "p"), exist_ok=True)
    for f in os.listdir(os.path.join(out, "p")):
        os.remove(os.path.join(out, "p", f))

    public, private, n = [], [], 0
    pool = ThreadPoolExecutor(4)  # photos are resized side by side
    # One entry per date (James, 20 Dec): YYYY-MM-DD.md (the written report) and/or a YYYY-MM-DD/ photo folder.
    dates = sorted({f[:10] for f in os.listdir(srcdir) if re.fullmatch(r"\d{4}-\d\d-\d\d(\.md)?", f)})
    for iso in dates:
        day = datetime.date.fromisoformat(iso)
        md = os.path.join(srcdir, iso + ".md")
        title, meta, cards = parse(open(md, encoding="utf-8").read(), os.path.dirname(md)) if os.path.exists(md) else ("", {}, [])
        pics, hero = [], None
        pdir = os.path.join(srcdir, iso)
        if os.path.isdir(pdir):
            files = [f for f in sorted(os.listdir(pdir), key=lambda f: (not f.lower().startswith("hero"), f))
                     if f.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))]
            done = pool.map(lambda f: photo(os.path.join(pdir, f), 2000 if f.lower().startswith("hero") else 1600), files)
            for f, (data, (w, h), small) in zip(files, done):
                if data:
                    is_hero = f.lower().startswith("hero")
                    n += 1
                    open(os.path.join(out, "p", f"{n}.bin"), "wb").write(seal(key, data))
                    if is_hero:
                        hero = n  # hero-*.jpg: the day's big photo behind the fan, on the card and highlight (not in the fan)
                    else:
                        pics.append({"id": n, "w": w, "h": h})
                    open(os.path.join(out, "p", f"{n}s.bin"), "wb").write(seal(key, small))  # small copy: fan and gallery
        total = len(pics) + bool(hero)  # a separate main photo counts too: the gallery shows it
        hero = hero or (pics[0]["id"] if pics else None)
        if not cards and not pics and not hero:
            continue
        short, long = f"{day:%a} {day.day} {day:%b}", f"{day:%A} {day.day} {day:%B}"
        public.append({"date": iso, "short": short, "long": long, "cards": len(cards), "photos": total, "hero": bool(hero)})
        private.append({"date": iso, "hero": hero, "title": re.sub(r"^Day\s*\d+\s*[–—:-]\s*", "", title) or "Camp Report", "photos": pics,
                        "html": (cond_html(meta) + render_cards(cards)) if cards else ""})
    if not public:
        sys.exit("no YYYY-MM-DD.md files or photo folders in " + srcdir)
    blob = base64.b64encode(seal(key, json.dumps({"days": private}).encode())).decode()
    doc = {"salt": base64.b64encode(salt).decode(), "rounds": ROUNDS, "days": public, "photos": n, "blob": blob}
    open(os.path.join(out, "data.json"), "w", encoding="utf-8").write(json.dumps(doc))
    css = scoped_css() + "\n" + open(os.path.join(HERE, "report.css"), encoding="utf-8").read()
    open(os.path.join(SITE, "camps", "report.css"), "w", encoding="utf-8").write(css)
    print(f"report -> {os.path.relpath(out, REPO)}  ({len(public)} date(s), {n} photo(s)); camps/report.css rebuilt")
    refresh_cards(slug, srcdir, dates)


def refresh_cards(slug, srcdir, dates):
    """Every update also refreshes the cards (James, 21 Dec): the share PNG of any report whose notes are newer than
    its image, and the camp page's link-preview card (report counts: key points, photos)."""
    import subprocess
    for iso in dates:
        md, png = os.path.join(srcdir, iso + ".md"), os.path.join(srcdir, iso + ".png")
        if os.path.exists(md) and (not os.path.exists(png) or os.path.getmtime(png) < os.path.getmtime(md)):
            subprocess.run([sys.executable, os.path.join(HERE, "recap.py"), md], check=True)
    subprocess.run([sys.executable, os.path.join(REPO, "tools", "og-cards.py"), f"camps/{slug}/"], check=True)


if __name__ == "__main__":
    main(sys.argv[1])
