#!/usr/bin/env python3
"""Daily date check for the season calendar (James, 14 Dec 2026; every event since 24 Dec 2026).

For every event in autumn-training-series/data/events.js that has not finished:
  deadlines (src: [label, url])  the date (or its checkDate) must still be on the page or PDF
  all other events               first and last day must be on the event page (url), one of its links, or the NoR
  bts-camp                       must match the booking sheet (the live booking API)
  nor: url                       the event site must still link that Notice of Race; a newer one is noted
Optional fields on an event: checkDates: [iso, ...] look for these instead of start/end;
checkText: ["words", ...] for a source that writes its dates without a year (all must be there).

Writes autumn-training-series/data/checks.js (window.BTS_CHECKS), which the calendar reads. It never changes
events.js: a changed date is flagged for James, never copied over automatically.
A date must be missing two days running before visitors or James are told, and a source must be unreachable for
three: on 17, 20 and 22 Dec 2026 all 11 ILCA Worlds deadlines were flagged by mistake and were back next day.

Needs: node (to read events.js) and pdftotext (poppler-utils) for PDFs.
Usage: python tools/check-sources.py [--report problems.md]
Exit code 0 always; problems are listed in the report file (the GitHub workflow turns it into an issue).
"""
import datetime as dt
import html
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EVENTS = os.path.join(ROOT, "autumn-training-series", "data", "events.js")
OUT = os.path.join(ROOT, "autumn-training-series", "data", "checks.js")
# No "Mozilla" in it: ilca-worlds.org drops browser-looking agents that are not real browsers (14 Dec 2026)
UA = "BTS-calendar-source-check/1.0 (+https://beyondtheshift.co.uk/calendar/)"

MONTHS = {m: i + 1 for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"])}
MON = {k[:3]: v for k, v in MONTHS.items()}
MON["sept"] = 9
# French and German names (Hyères, Kiel). Only ones that cannot be mistaken for something else.
MONTHS.update({"janvier": 1, "février": 2, "mars": 3, "avril": 4, "mai": 5, "juin": 6, "juillet": 7, "août": 8, "septembre": 9,
               "octobre": 10, "novembre": 11, "décembre": 12, "januar": 1, "februar": 2, "märz": 3, "juni": 6, "juli": 7,
               "oktober": 10, "dezember": 12})
MON_RE = "(" + "|".join(sorted(set(MONTHS) | set(MON), key=len, reverse=True)) + r")\.?"


def load_events():
    js = "global.window={};require(process.argv[1]);console.log(JSON.stringify(window.BTS_EVENTS))"
    return json.loads(subprocess.run(["node", "-e", js, EVENTS], capture_output=True, text=True, check=True).stdout)


def load_previous():
    try:
        s = open(OUT, encoding="utf-8").read()
        return json.loads(s[s.index("{"):s.rindex("}") + 1])
    except (OSError, ValueError):
        return {}


_cache = {}


def fetch(url):
    """fetch_once with one retry, so a passing hiccup is not a problem. Failures are remembered too."""
    if url not in _cache:
        for again in (True, False):
            try:
                _cache[url] = fetch_once(url)
                break
            except Exception as err:
                _cache[url] = err
                if again:
                    time.sleep(5)
    if isinstance(_cache[url], Exception):
        raise _cache[url]
    return _cache[url]


def fetch_once(url):
    """Return (text, raw_html_or_None) for a URL, or raise."""
    # curl, not urllib: the ILCA Worlds sites drop Python's client but serve curl (checked 14 Dec 2026)
    r = subprocess.run(["curl", "-sSL", "--fail", "--max-time", "60", "-A", UA, "-w", "\n%{content_type}", url],
                       capture_output=True, check=True)
    body, _, ctype = r.stdout.rpartition(b"\n")
    ctype = ctype.decode("ascii", "replace")
    if body[:5] == b"%PDF-" or "pdf" in ctype:
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "f.pdf")
            open(p, "wb").write(body)
            text = subprocess.run(["pdftotext", "-layout", p, "-"], capture_output=True, text=True, check=True).stdout
        if len(text.strip()) < 200:
            raise ValueError("empty PDF")
        res = (text, None)
    elif url.lower().split("?")[0].endswith(".pdf"):
        raise ValueError("a web page came back instead of the PDF")  # a block page is not a changed date
    else:
        raw = body.decode("utf-8", errors="replace")
        t = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", raw)
        t = html.unescape(re.sub(r"<[^>]+>", " ", t))
        if re.search(r"temporarily restricted|anti-robot|captcha|just a moment", t, re.I) and not dates_in(t):
            raise ValueError("page is closed or blocked")
        res = (t, raw)
    return res


def dates_in(text):
    """Every calendar date written in the text, as ISO strings."""
    t = re.sub(r"\s+", " ", text.lower())
    found = set()

    def add(y, m, d):
        try:
            found.add(dt.date(int(y), int(m), int(d)).isoformat())
        except ValueError:
            pass

    def mnum(name):
        name = name.rstrip(".")
        return MONTHS.get(name) or MON.get(name)

    # 22 February 2027 · Fri 22nd of January 2027 · 22 Feb. 2027
    for d, m, y in re.findall(r"\b(\d{1,2})(?:st|nd|rd|th)?(?: of)? " + MON_RE + r",? (20\d\d)\b", t):
        add(y, mnum(m), d)
    # February 22, 2027
    for m, d, y in re.findall(r"\b" + MON_RE + r" (\d{1,2})(?:st|nd|rd|th)?,? (20\d\d)\b", t):
        add(y, mnum(m), d)
    # ranges in one month: 13 - 20 August 2027 / 13–20 August 2027 (both ends)
    for d1, d2, m, y in re.findall(r"\b(\d{1,2})\s?[-–—]\s?(\d{1,2}) " + MON_RE + r",? (20\d\d)\b", t):
        add(y, mnum(m), d1)
        add(y, mnum(m), d2)
    # ranges with names, "th" and "to": Sat 13th - Sun 14 March 2027 · 28th July - 1 August 2027 · 17 au 24 avril 2027
    day = r"(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]* )?(\d{1,2})(?:st|nd|rd|th)?"
    for d1, m1, y1, d2, m2, y in re.findall(r"\b" + day + r"(?: " + MON_RE + r")?(?:,? (20\d\d))? ?(?:-|–|—|to|to the|au|bis) ?" + day
                                            + r" " + MON_RE + r",? (20\d\d)\b", t):
        add(y1 or y, mnum(m1 or m2), d1)
        add(y, mnum(m2), d2)
    # 2027-02-22
    for y, m, d in re.findall(r"\b(20\d\d)-(\d{2})-(\d{2})\b", t):
        add(y, m, d)
    # 22/02/2027 or 22.02.2027 (UK/European order)
    for d, m, y in re.findall(r"\b(\d{1,2})[/.](\d{1,2})[/.](20\d\d)\b", t):
        add(y, m, d)
    return found


def nor_links(raw):
    hrefs = re.findall(r'href="([^"]+\.pdf)"', raw or "", flags=re.I)
    return [h for h in dict.fromkeys(hrefs) if re.search(r"(notice[-_ ]?of[-_ ]?race|(^|[/_-])nor[-_])", h, re.I)]


def booking_camps():
    """{camp_id: (start, end)} for the camps open in the booking sheet, from the same public API the booking page uses."""
    cfg = open(os.path.join(ROOT, "autumn-training-series", "booking", "config.js"), encoding="utf-8").read()
    api = re.search(r'\bapi:\s*"([^"]+)"', cfg)[1]
    r = subprocess.run(["curl", "-sSL", "--fail", "--max-time", "60", "-H", "Content-Type: text/plain;charset=utf-8",
                        "--data", '{"action":"camps"}', api], capture_output=True, check=True)
    d = json.loads(r.stdout.decode("utf-8"))
    if not d.get("ok") or not d.get("data"):
        raise ValueError("booking list is empty")
    return {c["camp_id"]: (c["title"], c["start"], c["end"]) for c in d["data"]}


def nice(iso):
    d = dt.date.fromisoformat(iso)
    return f"{d.day} {d:%b %Y}"


def event_urls(e):
    return list(dict.fromkeys(u for u in [e.get("url"), e.get("nor"), *[l[1] for l in e.get("links", [])]] if u))


def look(e):
    """(state, detail) for one event: ok | missing | unreachable."""
    deadline = bool(e.get("src"))
    want = [e.get("checkDate", e["start"])] if deadline else e.get("checkDates") or [e["start"], e["end"]]
    urls = [e["src"][1]] if deadline else event_urls(e)
    errors, seen = [], False
    for u in urls:
        try:
            text, _ = fetch(u)
        except Exception as err:
            errors.append(f"{u} ({err if isinstance(err, ValueError) else type(err).__name__})")
            continue
        seen = True
        if e.get("checkText"):
            flat = re.sub(r"\s+", " ", text.lower())
            if all(w.lower() in flat for w in e["checkText"]):
                return "ok", u
        elif set(want) <= dates_in(text):
            return "ok", u
    # a source we could not read might be the one with the date, so only call it missing when every one was read
    return ("missing", urls[0]) if seen and not errors else ("unreachable", "; ".join(errors))


def main():
    report_path = None
    if "--report" in sys.argv:
        report_path = sys.argv[sys.argv.index("--report") + 1]
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    before = load_previous()
    prev, new_day = before.get("items", {}), before.get("checked") != today
    items, problems, unpublished = {}, [], []
    events = [e for e in load_events() if e["end"] >= today]
    sourced = [e for e in events if e["type"] != "bts-camp"]

    # read every page once, a few at a time
    with ThreadPoolExecutor(5) as pool:
        def warm(u):
            try:
                fetch(u)
            except Exception:
                pass
        list(pool.map(warm, dict.fromkeys(u for e in sourced for u in ([e["src"][1]] if e.get("src") else []) + event_urls(e))))

    for e in sourced:
        last = prev.get(e["id"], {})
        ok, days = last.get("ok"), last.get("n", 0)
        dates = nice(e["start"]) + ("" if e["end"] == e["start"] else " to " + nice(e["end"]))
        rec = {}
        if e.get("src") or event_urls(e):
            state, detail = look(e)
            if state == "ok":
                rec = {"s": "ok", "ok": today}
            elif e.get("status") == "provisional" and not ok:
                rec = {"s": "unpublished"}  # our estimate; nothing official to match yet
                unpublished.append(f"{e['name']} ({dates})")
            else:
                same = last.get("w") == state
                n = (days + (1 if new_day else 0)) if same else 1
                rec = {"s": last.get("s", "ok"), "w": state, "n": n}
                if ok:
                    rec["ok"] = ok
                if n >= (2 if state == "missing" else 3):
                    rec["s"] = "changed" if state == "missing" else "unreachable"
                    problems.append(f"- **{e['name']}** ({dates}): the date is not on the source any more. {detail}" if state == "missing"
                                    else f"- {e['name']} ({dates}): could not read the source for {n} days. {detail}")
        else:
            rec = {"s": "nosource"}
            unpublished.append(f"{e['name']} ({dates}), no web page to check")
        if e.get("nor") and e.get("url"):
            try:
                links = nor_links(fetch(e["url"])[1])
                newer = [l for l in links if l != e["nor"]]
                if links and e["nor"] not in links and newer:
                    rec["nor"] = newer[0]
                    problems.append(f"- **{e['name']}**: the event site now links a different Notice of Race: {newer[0]} (we show {e['nor']}). Re-read its dates.")
            except Exception:
                pass  # look() already counted it
        items[e["id"]] = rec

    # our own camps against the booking sheet
    ours = {e["id"]: e for e in events if e["type"] == "bts-camp"}
    camps_ok = True
    try:
        sheet = booking_camps()
        for cid, (title, a, b) in sheet.items():
            if b < today:
                continue
            e = ours.get(cid)
            if not e:
                problems.append(f"- **{title}** ({nice(a)} to {nice(b)}) can be booked online but is not on the calendar. If it is cancelled, close it in the Online camps tab.")
            elif (e["start"], e["end"]) != (a, b):
                problems.append(f"- **{title}**: the calendar says {nice(e['start'])} to {nice(e['end'])}, the booking sheet says {nice(a)} to {nice(b)}.")
    except Exception as err:
        camps_ok = False
        print(f"could not read the booking sheet: {type(err).__name__}")

    good = sum(r.get("s") == "ok" for r in items.values())
    data = {"checked": today, "items": items}
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("/* Written by tools/check-sources.py (daily GitHub workflow). Do not edit by hand.\n"
                "   s: ok | changed | unreachable | unpublished (our estimate) | nosource · ok: last day the source showed the date\n"
                "   w, n: what went wrong today and for how many days · nor: newer Notice of Race. */\n")
        f.write("window.BTS_CHECKS = " + json.dumps(data, indent=1, ensure_ascii=False) + ";\n")
    print(f"checked {len(items)} events: {good} match; {len(ours)} of our camps ({'read' if camps_ok else 'NOT read'}); {len(problems)} problem(s)")
    for p in problems:
        print(p)
    for e in events:
        r = items.get(e["id"], {})
        if r.get("w"):
            print(f"  watching {e['id']}: {r['w']}, day {r['n']}")
    print("no official date to match yet:", "; ".join(unpublished) or "none")
    if report_path:
        with open(report_path, "w", encoding="utf-8") as f:
            if problems:
                f.write("The daily calendar check found:\n\n" + "\n".join(problems) +
                        "\n\nThe calendar tells visitors to go by the official page where a date has gone. "
                        "Update `autumn-training-series/data/events.js` (or the booking sheet) once you have checked. "
                        "This issue closes itself when everything matches again.\n")


if __name__ == "__main__":
    main()
