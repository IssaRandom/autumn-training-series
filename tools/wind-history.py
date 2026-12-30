"""Usual wind on each event's own dates, from ten years of readings at the nearest weather station (29 Dec 2026).

    python tools/wind-history.py [cache folder]     run after changing event dates or venues, then beta-bust.py

Writes autumn-training-series/data/wind-history.js (window.BTS_WIND), shown in the calendar sheet as "Usual wind".
Data: NOAA Integrated Surface Database (ISD-Lite), hourly, public domain, from NOAA's mirror on AWS.
Window: racing hours 10:00 to 17:00 local time, the event's dates and 3 days either side, YEARS below.
Only venues with a station that says something useful are listed. Left out on purpose: Athens (Elliniko reads far too light), Garda, Kiel, Warnemünde, Greifswald and
Qinhuangdao (no station near enough, or too few readings), inland UK lakes, and events with no fixed venue.
"""
import collections, datetime as dt, gzip, json, os, re, subprocess, sys, tempfile, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "autumn-training-series")
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "bts-wind")
YEARS = range(2015, 2025)
# venue pattern -> (station name shown, file id, time zone, note, venue position for the forecast link)
STATIONS = [
    (r"^WPNSA", "Isle of Portland", "038570", "Europe/London", "The station is on high ground, so it reads windier than the harbour.", "50.572,-2.455"),
    (r"^Poole Yacht Club|^Parkstone", "Bournemouth Airport", "038620", "Europe/London", "Worked out from Bournemouth Airport readings and a Met Office wind model. The windiest winter days can be stronger.", "50.713,-1.998"),
    (r"^Hayling", "Thorney Island", "038720", "Europe/London", "", "50.789,-0.94"),
    (r"^Warsash|Lymington", "Southampton Airport", "038650", "Europe/London", "The airport is inland, so the Solent is often windier.", "50.8,-1.32"),
    (r"^Largs", "Prestwick Airport", "031350", "Europe/London", "Prestwick is on the open coast. Largs sits behind the Cumbrae islands.", "55.78,-4.86"),
    (r"^Hyères", "Hyères Airport", "076670", "Europe/Paris", "", "43.08,6.16"),
    (r"^Volos", "Nea Anchialos Airport", "166650", "Europe/Athens", "About 15 km from Volos, on the same gulf.", "39.35,22.95"),
    (r"^Murcia|Alcázares", "San Javier Airport", "084330", "Europe/Madrid", "", "37.73,-0.85"),
    (r"^Quiberon", "Lorient Airport", "072050", "Europe/Paris", "The airport is inland, so Quiberon is often windier.", "47.49,-3.12"),
    (r"^Fortaleza", "Fortaleza Airport", "823980", "America/Fortaleza", "", "-3.72,-38.48"),
    (r"^Oeiras", "Lisbon Airport", "085360", "Europe/Lisbon", "The airport is inland, so Oeiras can be quite different.", "38.68,-9.32"),
    (r"^Vilamoura", "Faro Airport", "085540", "Europe/Lisbon", "", "37.07,-8.12"),
    (r"^Palma", "Palma Airport", "083060", "Europe/Madrid", "", "39.54,2.7"),
    (r"^Arzachena", "Olbia Airport", "165310", "Europe/Rome", "Olbia is sheltered. Arzachena is nearer the Bonifacio strait and often windier.", "41.1,9.46"),
    (r"^Sandringham", "Moorabbin Airport", "948700", "Australia/Melbourne", "", "-37.95,144.99"),
    (r"^Bruinisse", "Vlissingen", "063100", "Europe/Amsterdam", "Vlissingen is on the open coast, so it reads windier than Bruinisse.", "51.66,4.1"),
]
DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def readings(sid):
    """[(utc time, direction or None, knots)] for every hour on file"""
    out = []
    for y in range(min(YEARS), max(YEARS) + 1):
        f = os.path.join(CACHE, f"{sid}-{y}.gz")
        if not os.path.exists(f):
            url = f"https://noaa-isd-pds.s3.amazonaws.com/isd-lite/data/{y}/{sid}-99999-{y}.gz"
            for go in range(4):
                try:
                    with urllib.request.urlopen(url, timeout=30) as r:
                        data = r.read()
                    break
                except OSError:
                    if go == 3:
                        raise
                    time.sleep(2 * (go + 1))
            with open(f, "wb") as h:
                h.write(data)
        for l in gzip.open(f, "rt"):
            spd = int(l[37:43])
            if spd == -9999:
                continue
            d = int(l[31:37])
            t = dt.datetime(int(l[:4]), int(l[5:7]), int(l[8:10]), int(l[11:13]), tzinfo=dt.timezone.utc)
            out.append((t, d if d != -9999 else None, spd / 10 * 1.94384))   # m/s x 10 -> knots
    return out


# Poole Harbour has no public record of its own (30 Dec 2026), so the airport's readings are scaled to it: harbour / airport wind in the
# Met Office 2 km model (Open-Meteo, Apr 2022 to Aug 2025, 10:00-17:00) for N, NE, E ... NW. Checked the same way against stations with
# real readings: mean 14.0 kn worked out v 13.7 measured at Portland, 11.1 v 11.0 at Thorney Island. It under-counts days over 20 kn in
# winter (21% v 30% at Portland), hence the note. A year of the club's own readings would replace this.
SCALE = {"50.713,-1.998": ("Poole Harbour", [1.00, 1.02, 1.18, 1.14, 1.04, 1.10, 1.07, 1.03], 1.07)}


def scaled(rows, ll):
    if ll not in SCALE:
        return rows
    by, every = SCALE[ll][1:]
    return [(t, d, k * (by[round(d / 45) % 8] if d is not None else every)) for t, d, k in rows]


def summary(rows, start, end, tz):
    zone, use = ZoneInfo(tz), []
    s, e = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    wins = [(dt.date(y, s.month, min(s.day, 28) if s.month == 2 else s.day) - dt.timedelta(3), (e - s).days + 6) for y in YEARS]
    days = {a + dt.timedelta(i) for a, n in wins for i in range(n + 1)}
    for t, d, k in rows:
        loc = t.astimezone(zone)
        if loc.date() in days and 10 <= loc.hour <= 17:
            use.append((d, k))
    if len(use) < 200:
        return None
    ks = sorted(k for _, k in use); q = lambda p: ks[int(p * (len(ks) - 1))]
    c = collections.Counter(DIRS[round(d / 45) % 8] for d, k in use if d is not None and k >= 3)
    top, n = c.most_common(1)[0]; tot = sum(c.values())
    second, m = c.most_common(2)[1]
    return {"lo": round(q(.25)), "hi": round(q(.75)), "dir": top, "share": round(100 * n / tot), "dir2": second, "share2": round(100 * m / tot),
            "light": round(100 * sum(k < 6 for k in ks) / len(ks)), "strong": round(100 * sum(k > 20 for k in ks) / len(ks)), "n": len(use)}


def main():
    os.makedirs(CACHE, exist_ok=True)
    js = "global.window={};require(process.argv[1]);console.log(JSON.stringify(window.BTS_EVENTS))"
    evs = json.loads(subprocess.run(["node", "-e", js, os.path.abspath(os.path.join(ROOT, "data", "events.js"))], capture_output=True, check=True).stdout.decode("utf-8"))
    today, pick = dt.date.today().isoformat(), {}
    for e in evs:
        if e["end"] < today or e["type"] == "deadline" or e.get("reg"):
            continue
        st = next((s for s in STATIONS if re.search(s[0], e.get("venue", ""))), None)
        if st:
            pick.setdefault(st, []).append(e)
    with ThreadPoolExecutor(6) as x:
        data = dict(zip(pick, x.map(lambda s: readings(s[2]), pick)))
    out = {}
    for st, es in pick.items():
        for e in es:
            r = summary(scaled(data[st], st[5]), e["start"], e["end"], st[3])
            if r:
                n = r.pop("n"); r["at"] = SCALE[st[5]][0] if st[5] in SCALE else st[1]; r["ll"] = st[5]
                if st[4]:
                    r["note"] = st[4]
                out[e["id"]] = r
                print(f"{e['id']:26}{st[1]:24}{r['lo']:>3}-{r['hi']:<3}kn {r['dir']:>2} {r['share']}% {r['dir2']:>2} {r['share2']}%  under 6: {r['light']}%  over 20: {r['strong']}%  ({n} readings)")
    with open(os.path.join(ROOT, "data", "wind-history.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write("/* Written by tools/wind-history.py, do not edit by hand. Usual wind on each event's dates: NOAA ISD-Lite station readings,\n"
                f"   {min(YEARS)}-{max(YEARS)}, 10:00-17:00 local time, 3 days either side. lo-hi = the middle half of readings, knots. */\n"
                f"window.BTS_WIND_YEARS = \"{min(YEARS)} to {max(YEARS)}\";\nwindow.BTS_WIND = {json.dumps(out, ensure_ascii=False, indent=1)};\n")
    print(len(out), "events written")


if __name__ == "__main__":
    main()
