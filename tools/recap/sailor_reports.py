"""Private sailor reports page for a camp: one sealed report per sailor, opened with that sailor's own 4-digit passcode.

    python tools/recap/sailor_reports.py christmas-camp-2026

Sources (gitignored, private): recaps/<camp-slug>/sailors/
    messages.json   one entry per sailor: id, name, pw = [passcode], a random 4-digit code, different for every sailor (James, 24 Dec); the same code goes in msg
    <id>.md         the report (same format as recap.py)
    link-key.txt    random key that is only ever in the link's # part (made on the first run; keep it, sent links depend on it)
Output (committed, deployed): autumn-training-series/camps/<camp-slug>/sailors/data.json
    The photos at the top are the camp's own gallery (../report/p/): each sealed report carries the camp key, so opening one
    also opens the gallery and the Camp Reports. The first photo is recaps/<camp-slug>/lead.txt.
    Sealed with AES-GCM. Key = PBKDF2-SHA256(link key + ":" + password). 4 digits are quick to try, and the repo
    is public, so the link key does the real work: without the link nobody can test guesses against these files.
    No names, no count of who is who: entries are shuffled.
camp_notes.py puts the same link key inside the locked Camp Reports, for the button there.
"""
import base64, hashlib, html, json, os, random, re, secrets, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from recap import parse, render_cards  # noqa: E402
from camp_notes import ROUNDS, REPO, SITE, camp_key, seal  # noqa: E402


def clean(pw):
    return re.sub(r"[^a-z0-9]", "", pw.lower())  # the page does the same to what is typed


def link_key(srcdir, make=False):
    f = os.path.join(srcdir, "link-key.txt")
    if not os.path.exists(f):
        if not make:
            return None
        open(f, "w", encoding="utf-8").write(secrets.token_urlsafe(16))
    return open(f, encoding="utf-8").read().strip()


def main(slug):
    src = os.path.join(REPO, "recaps", slug, "sailors")
    out = os.path.join(SITE, "camps", slug, "sailors")
    token = link_key(src, make=True)
    salt = hashlib.sha256(f"bts-sailors:{slug}".encode()).digest()[:16]
    people = json.load(open(os.path.join(src, "messages.json"), encoding="utf-8"))
    pws = [clean(p) for x in people for p in x["pw"]]
    if len(set(pws)) != len(pws):
        sys.exit("two sailors share a password: " + ", ".join(sorted({p for p in pws if pws.count(p) > 1})))
    camp = base64.b64encode(camp_key(slug)[1]).decode()
    blobs = []
    for p in people:
        title, meta, cards = parse(open(os.path.join(src, p["id"] + ".md"), encoding="utf-8").read(), src)
        doc = {"name": p.get("first") or p["name"].split()[0], "sub": " · ".join(html.unescape(x.strip()) for x in meta.get("sub", "").split("|")),
               "camp": camp, "html": render_cards(cards)}
        if p.get("bg"):   # the sailor's own background picture, sealed with the report so it is never a public file
            doc["bg"] = "data:image/jpeg;base64," + base64.b64encode(open(os.path.join(src, p["bg"]), "rb").read()).decode()
        for pw in p["pw"]:
            key = hashlib.pbkdf2_hmac("sha256", f"{token}:{clean(pw)}".encode(), salt, ROUNDS, 32)
            blobs.append(base64.b64encode(seal(key, json.dumps(doc).encode())).decode())
    random.shuffle(blobs)
    json.dump({"salt": base64.b64encode(salt).decode(), "rounds": ROUNDS, "reports": blobs}, open(os.path.join(out, "data.json"), "w", encoding="utf-8"))
    print(f"{len(people)} reports sealed ({len(blobs)} passwords) -> {os.path.relpath(out, REPO)}")
    from report_pdfs import attach   # the Save as PDF files (30 Dec)
    attach(slug)


if __name__ == "__main__":
    main(sys.argv[1])
