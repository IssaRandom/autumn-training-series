#!/usr/bin/env python3
"""Daily source check for the season calendar (James, 14 Dec 2026).

For every event in autumn-training-series/data/events.js that has
  src: [label, url]  -> fetch the page or PDF and check the event's date (or its checkDate) still appears in it
  nor: url           -> check the event site (url) still links that Notice of Race, and note a newer one

Writes autumn-training-series/data/checks.js (window.BTS_CHECKS), which the calendar reads to say
"checked daily, last checked <date>" or to warn that a source has moved. It never changes events.js:
a changed date is flagged for James, never copied over automatically.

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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EVENTS = os.path.join(ROOT, "autumn-training-series", "data", "events.js")
OUT = os.path.join(ROOT, "autumn-training-series", "data", "checks.js")
# No "Mozilla" in it: ilca-worlds.org drops browser-looking agents that are not real browsers (14 Dec 2026)
UA = "BTS-calendar-source-check/1.0 (+https://beyondtheshift.co.uk/calendar/)"

MONTHS = {m: i + 1 for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"])}
MON = {k[:3]: v for k, v in MONTHS.items()}
MON["sept"] = 9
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
    """Return (text, raw_html_or_None) for a URL, or raise."""
    if url in _cache:
        return _cache[url]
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
        res = (text, None)
    else:
        raw = body.decode("utf-8", errors="replace")
        t = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", raw)
        t = html.unescape(re.sub(r"<[^>]+>", " ", t))
        res = (t, raw)
    _cache[url] = res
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


def main():
    report_path = None
    if "--report" in sys.argv:
        report_path = sys.argv[sys.argv.index("--report") + 1]
    now = dt.datetime.now(dt.timezone.utc)
    today = now.date().isoformat()
    prev = load_previous().get("items", {})
    items, problems = {}, []

    for e in load_events():
        if not (e.get("src") or e.get("nor")):
            continue
        last = prev.get(e["id"], {})
        rec = {}
        if e.get("src"):
            label, url = e["src"]
            try:
                text, _ = fetch(url)
                # checkDate: a date worked out from a published one (e.g. offers = applications close + 15 days)
                if e.get("checkDate", e["start"]) in dates_in(text):
                    rec.update(s="ok", ok=today)
                else:
                    rec.update(s="changed", ok=last.get("ok"))
                    problems.append(f"- **{e['name']}** ({e['start']}): that date is no longer on the source. [{label}]({url})")
            except Exception as err:  # unreachable: keep the last good date
                rec.update(s="unreachable", ok=last.get("ok"))
                problems.append(f"- {e['name']}: could not read the source ({type(err).__name__}). {url}")
        if e.get("nor") and e.get("url"):
            try:
                _, raw = fetch(e["url"])
                links = nor_links(raw)
                newer = [l for l in links if l != e["nor"]]
                if links and e["nor"] not in links and newer:
                    rec["nor"] = newer[0]
                    problems.append(f"- **{e['name']}**: the event site now links a different Notice of Race: {newer[0]} (we show {e['nor']}). Re-read its dates.")
                rec.setdefault("s", "ok")
                rec.setdefault("ok", today)
            except Exception as err:
                rec.setdefault("s", "unreachable")
                rec.setdefault("ok", last.get("ok"))
                problems.append(f"- {e['name']}: could not read the event site ({type(err).__name__}). {e['url']}")
        items[e["id"]] = rec

    data = {"checked": today, "items": items}
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("/* Written by tools/check-sources.py (daily GitHub workflow). Do not edit by hand.\n"
                "   s: ok | changed | unreachable · ok: last day the source still showed the date · nor: newer Notice of Race. */\n")
        f.write("window.BTS_CHECKS = " + json.dumps(data, indent=1, ensure_ascii=False) + ";\n")
    print(f"checked {len(items)} events, {len(problems)} problem(s)")
    for p in problems:
        print(p)
    if report_path:
        with open(report_path, "w", encoding="utf-8") as f:
            if problems:
                f.write(f"The daily calendar source check on {today} found:\n\n" + "\n".join(problems) +
                        "\n\nThe calendar now tells visitors to go by the official page for these. "
                        "Update `autumn-training-series/data/events.js` once you have checked, then close this issue.\n")


if __name__ == "__main__":
    main()
