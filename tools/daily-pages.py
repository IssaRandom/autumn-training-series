"""Keep two dated bits of the site right on their own (24 Dec 2026). Run daily by .github/workflows/check-sources.yml.

    python tools/daily-pages.py            # or with a date, to see the page on that day: 2027-01-05

1. calendar/index.html: every date still to come, as a plain list between <!-- dates:start --> and <!-- dates:end -->.
   The calendar itself is drawn by script, so without this a search engine sees no dates at all.
   Comes straight from data/events.js; run it after changing a date there.
2. TITLES: a page title with a deadline in it goes back to the plain one the day after the deadline.
"""
import datetime, html, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "autumn-training-series")
TODAY = datetime.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else datetime.date.today()
MONTHS = "January February March April May June July August September October November December".split()

# page -> (last day, [(text with the deadline, text for afterwards)])
TITLES = {
    "advice/commonwealth-youth-games/": ("2027-01-04", [
        ("Commonwealth Youth Games sailing 2027: apply by 4 January", "Commonwealth Youth Games sailing: Malta 2027 — Beyond the Shift"),
        ("Optimist and ILCA 4 sailors: apply by 09:00 on Monday 4 January 2027 to sail at the Commonwealth Youth Games in Malta. Who can sail and how to apply.",
         "Sailing at the first Commonwealth Youth Games: Optimist and ILCA 4 in Malta, Oct–Nov 2027. Who can sail and how the teams are chosen."),
    ]),
}


def read(p):
    return open(p, encoding="utf-8", newline="").read()


def write(p, s):
    open(p, "w", encoding="utf-8", newline="").write(s)


def day(iso):
    return datetime.date.fromisoformat(iso)


def when(a, b):
    if a == b:
        return f"{a.day} {MONTHS[a.month - 1]}"
    if a.month == b.month:
        return f"{a.day}–{b.day} {MONTHS[a.month - 1]}"
    return f"{a.day} {MONTHS[a.month - 1]} – {b.day} {MONTHS[b.month - 1]}"


def dates_list():
    slugs = {}
    camps = read(os.path.join(ROOT, "data", "camps.js"))
    for m in re.finditer(r'"([\w-]+)":\s*\{[^{}]*?"slug":\s*"([^"]+)"', camps):
        slugs[m[1]] = m[2]
    evs = []
    for line in read(os.path.join(ROOT, "data", "events.js")).splitlines():
        if not re.match(r"\s*\{ id:", line) or "optional: true" in line or "placeholder: true" in line:
            continue
        f = dict(re.findall(r'(\w+): "([^"]*)"', line))
        if "start" not in f:   # the venue list further down the file
            continue
        f.setdefault("end", f["start"])
        if day(f["end"]) < TODAY:
            continue
        rigs = re.search(r"rigs: \[([^\]]*)\]", line)
        f["rigs"] = [r.strip() for r in rigs[1].split(",") if r.strip()] if rigs else []
        evs.append(f)
    evs.sort(key=lambda f: (f["start"], f["end"], f["name"]))
    out, month = [], None
    e = lambda s: html.escape(s, quote=False)
    for f in evs:
        a, b = day(f["start"]), day(f["end"])
        key = f"{MONTHS[a.month - 1]} {a.year}"
        if key != month:
            out += (["      </ul>"] if month else []) + [f"      <h2>{key}</h2>", "      <ul>"]
            month = key
        name = e(f["name"])
        if f["type"] == "bts-camp" and f["id"] in slugs:
            name = f'<a href="../camps/{slugs[f["id"]]}/">Beyond the Shift: {name}</a>'
        elif f["type"] == "bts-camp":
            name = "Beyond the Shift: " + name
        bits = [e(f["venue"])] if f.get("venue") else []
        if f["rigs"]:
            r = f["rigs"]
            bits.append("ILCA " + (r[0] if len(r) == 1 else ", ".join(r[:-1]) + " and " + r[-1]))
        if f.get("status") == "provisional":
            bits.append("provisional")
        out.append(f'        <li><time datetime="{f["start"]}">{when(a, b)}</time> <span><b>{name}</b>{" · ".join([""] + bits)}</span></li>')
    out.append("      </ul>")
    return len(evs), "\n".join(out)


def main():
    p = os.path.join(ROOT, "calendar", "index.html")
    s = read(p)
    n, body = dates_list()
    assert n > 10, f"only {n} dates found in data/events.js: list left as it was"
    new = re.sub(r"(<!-- dates:start[^>]*-->\r?\n)[\s\S]*?(\s*<!-- dates:end -->)", lambda m: m[1] + body + "\n" + m[2].lstrip("\r\n"), s)
    assert "<!-- dates:start" in s, "calendar/index.html has lost its dates block"
    if new != s:
        write(p, new)
    print(n, "dates in the calendar list", "(updated)" if new != s else "(no change)")

    for rel, (last, pairs) in TITLES.items():
        p = os.path.join(ROOT, rel, "index.html")
        s = new = read(p)
        for before, after in pairs:
            old, use = (before, after) if TODAY > day(last) else (after, before)
            new = new.replace(old, use)
        if new != s:
            write(p, new)
        print(rel, "deadline passed" if TODAY > day(last) else f"deadline {last}", "(updated)" if new != s else "(no change)")


if __name__ == "__main__":
    main()
