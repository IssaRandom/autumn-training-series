import json, sys, glob, os, collections
OUT = sys.argv[1]
for f in sorted(glob.glob(os.path.join(OUT, "*.json"))):
    steps = json.load(open(f))
    tag = os.path.basename(f)[:-5]
    vh = steps[0]["vh"]; H = max(s["H"] for s in steps)
    seen = collections.defaultdict(set)     # line -> states seen (down pass)
    sec_of = {}
    states = collections.Counter()
    coverers = collections.Counter()
    jack = []; jumps = []; overflow = 0
    dead = []; run = 0; run_start = None; readable_prev = set()
    covers_hi = []
    lastH = steps[0]["H"]
    pres = collections.Counter(l[0] for x in steps for l in {(m[0],) : m for m in x["lines"]}.values())
    ign = {b for b, n in pres.items() if n > .8 * len(steps)}
    for x in steps: x["lines"] = [l for l in x["lines"] if l[0] not in ign]
    for s in steps:
        down = s["dir"] == "down"
        for bi, li, st, by in s["lines"]:
            states[st] += 1
            if st == "covered": coverers[by] += 1
            if down: seen[(bi, li)].add(st); sec_of.setdefault((bi, li), s["sec"])
        if s["sw"] > s["cw"] + 1: overflow += 1
        exp = 150 if down else -150
        atend = (down and s["y"] + vh >= s["H"] - 2) or (not down and s["y"] <= 0)
        if abs(s["moved"] - exp) > 25 and not atend: jack.append((s["dir"], s["y"], s["moved"], s["sec"]))
        if abs(s["H"] - lastH) > 30: jumps.append((s["dir"], s["y"], s["H"] - lastH, s["sec"]))
        lastH = s["H"]
        if s["cover"] > .3: covers_hi.append((s["dir"], s["y"], round(s["cover"], 2), max(s["chrome"], key=s["chrome"].get) if s["chrome"] else "", s["sec"]))
        if down:
            readable = {(l[0], l[1]) for l in s["lines"] if l[2] == "ok"}
            new = readable - readable_prev
            if len(new) == 0:
                if run == 0: run_start = (s["y"], s["sec"])
                run += abs(s["moved"])
            else:
                if run >= vh: dead.append((run_start[0], run, run_start[1]))
                run = 0
            readable_prev |= readable
    never = [k for k, v in seen.items() if "ok" not in v]
    never_by = collections.Counter()
    for k in never: never_by[(sec_of[k], "/".join(sorted(seen[k])))] += 1
    print(f"\n=== {tag}  height {H}px = {H / vh:.1f} screens  lines {len(seen)}  never readable {len(never)} ({100 * len(never) / max(1, len(seen)):.0f}%)")
    print("  states:", dict(states), " sideways overflow steps:", overflow)
    if coverers: print("  covered by:", coverers.most_common(6))
    for (sec, st), n in never_by.most_common(12): print(f"   never readable: {n:4d} lines  [{st}]  in '{sec}'")
    if dead: print("  dead scroll (>=1 screen, no new readable text):", [(y, f"{r / vh:.1f} screens", sec) for y, r, sec in dead])
    if jack: print(f"  scroll jacked steps: {len(jack)}", jack[:8])
    if jumps: print(f"  height jumps: {jumps[:6]}")
    if covers_hi:
        byc = collections.Counter((c[0], c[3], c[4]) for c in covers_hi)
        print("  chrome >30% of screen:", [(d, w, sec, n) for (d, w, sec), n in byc.most_common(8)], " max", max(c[2] for c in covers_hi))
