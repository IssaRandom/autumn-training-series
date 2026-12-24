"""Coaching recap: notes (.md) -> one static branded page (.html) + a share image (.png).

    python tools/recap/recap.py recaps/xmas-2026-day1.md          # html + png
    python tools/recap/recap.py recaps/xmas-2026-day1.md --nopng  # html only

Notes format (see tools/recap/EXAMPLE.md):
    # Title                       -> big heading
    sub: Christmas Training Camp | 19-23 December
    foot: Coaches: James Foster & Kai Harris     (optional)
    ## Section title              -> numbered card (numbers are automatic)
    > Small caps subtitle         (optional)
    - bullet, **bold** allowed
    plain line                    -> paragraph
    Optional pictures, only when asked for (one line each, inside a card):
    [steps focus=1-2 label=Current focus low=Lower pressure high=Higher pressure] Test | Learn | Develop | Automatic
    [tiles] Kinetics | Main sheet | Rudder | Controls | Timing
    [split] Wide rabbit: Other boats 30, Technique 70 ; Narrow rabbit: Other boats 65, Technique 35
    [img alt=Moding angles sketch] 2026-12-20/sketch-modes.png   a drawing, embedded (path from the notes' folder)
    [modes] / [course] / [load]   fixed drawings: moding angles, race-course mode guide, flick vs press
    Writing blocks (21 Dec, camp-report-writer skill):
    ## Title {wide}               -> card spans both columns (use for tables with 3+ columns)
    cond: 15-25 kn W, gusts 28 | Poole Harbour | tide dropping   (top line under sub, optional)
    | Head | Head |  + |---|---| + rows    -> table
    1. step                       -> numbered steps
    + do this / x don't do this   -> tick / cross lines
    ### Small heading             -> subheading inside a card
    ::: tip|why|watch|try|kit|quote|qa [Own title]   ...lines...   :::    -> style box
    == Survival | When it goes wrong   -> group band: the cards after it sit in one framed section ("==" alone ends it)
        in qa:  Q: question / A: answer ;  in quote:  last line "-- Name" is the credit
"""
import base64, html, os, pathlib, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
ICON = os.path.join(ROOT, "autumn-training-series", "assets", "icons", "icon-192.png")


def inline(s):
    s = html.escape(s.strip())
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)


def opts(s):
    return {k: v.strip() for k, v in re.findall(r"(\w+)=([^=]+?)(?=\s+\w+=|$)", s)}


def steps(arg, body):
    o, items = opts(arg), [x.strip() for x in body.split("|")]
    f = [int(x) for x in re.findall(r"\d+", o.get("focus", ""))] or [0]
    a, b = f[0], f[-1]
    cells = "".join(f'<li class="{"on" if a <= i + 1 <= b else ""}">{inline(t)}</li>' for i, t in enumerate(items))
    n = len(items)
    focus = (f'<div class="focus" style="--a:{a - 1};--b:{b};--n:{n}"><span>{inline(o.get("label", "Focus"))}</span></div>'
             if a else "")
    axis = (f'<div class="axis"><span>{inline(o.get("low", ""))}</span><span>{inline(o.get("high", ""))}</span></div>'
            if o.get("low") or o.get("high") else "")
    return f'<div class="fig steps">{focus}<ol style="--n:{n}">{cells}</ol>{axis}</div>'


def tiles(arg, body):
    return '<ul class="fig tiles">' + "".join(f"<li>{inline(t)}</li>" for t in body.split("|")) + "</ul>"


def split(arg, body):
    """Proportion bars. Segment names go in one colour key underneath, so a narrow card never cuts a label (James, 20 Dec)."""
    out, keys = [], []
    for bar in body.split(";"):
        name, _, parts = bar.partition(":")
        segs = []
        for i, p in enumerate(parts.split(",")):
            m = re.match(r"\s*(.+?)\s+(\d+)\s*$", p)
            if m:
                segs.append(f'<div class="s{i % 3}" style="flex:{m[2]}" title="{html.escape(m[1].strip())}"></div>')
                if m[1].strip() not in [k for _, k in keys]:
                    keys.append((i % 3, m[1].strip()))
        out.append(f'<div class="bar"><b>{inline(name)}</b><div class="segs">{"".join(segs)}</div></div>')
    key = "".join(f'<span><i class="s{c}"></i>{inline(k)}</span>' for c, k in keys)
    return f'<div class="fig split">{"".join(out)}<div class="key">{key}</div></div>'


def _svg(cls, box, inner, label):
    return (f'<figure class="fig sv {cls}"><svg viewBox="{box}" role="img" aria-label="{html.escape(label)}">'
            '<defs>' + "".join(
                f'<marker id="ah-{c}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">'
                f'<path class="m-{c}" d="M0,0L10,5L0,10z"/></marker>' for c in ("hi", "lo", "vmg", "wd", "ax")) + '</defs>'
            + re.sub(r'<[^>]*url\(#ah\)[^>]*>', lambda m: m[0].replace("url(#ah)", "url(#ah-%s)" % re.search(r'class="(\w+)"', m[0])[1]), inner)
            + '</svg></figure>')


def _wind(x, y):
    return (f'<line class="wd" x1="{x}" y1="{y}" x2="{x}" y2="{y + 34}" marker-end="url(#ah)"/>'
            f'<text class="cap" x="{x + 8}" y="{y + 14}">Wind</text>')


def modes(arg, body):
    """James's 'Moding angles' sketch: High / VMG / Low headings from one boat (20 Dec)."""
    hull = '<path class="hull" transform="translate(206,196) rotate(-30)" d="M0,-18C6,-8 6,8 4,18L-4,18C-6,8 -6,-8 0,-18Z"/>'
    rays = ('<line class="hi" x1="206" y1="190" x2="156" y2="30" marker-end="url(#ah)"/>'
            '<line class="vmg" x1="206" y1="190" x2="124" y2="46" marker-end="url(#ah)"/>'
            '<line class="lo" x1="206" y1="190" x2="80" y2="82" marker-end="url(#ah)"/>')
    labels = ('<text class="t hi" x="166" y="34">High</text><text class="cap" x="166" y="50">hold lane</text>'
              '<text class="t vmg" x="114" y="40" text-anchor="end">VMG</text>'
              '<text class="t lo" x="70" y="84" text-anchor="end">Low</text><text class="cap" x="70" y="100" text-anchor="end">build speed</text>')
    return _svg("modes", "0 0 320 220", _wind(282, 18) + rays + hull + labels,
                "Moding angles: high mode points higher, low mode sails lower and faster, VMG is the best trade-off between them")


def course(arg, body):
    """James's 'Race course (mode guide)' sketch, redrawn as drawn (20 Dec)."""
    wave = "M0,0 q8,-7 16,0 t16,0 t16,0 t16,0"
    s = [_wind(22, 14),
         # windward mark: low on the way in, high on the way out
         '<line class="lo" x1="96" y1="98" x2="214" y2="44"/><line class="hi" x1="214" y1="44" x2="270" y2="112"/>',
         '<circle class="mk" cx="214" cy="44" r="6"/><text class="cap" x="214" y="28" text-anchor="middle">Windward mark</text>',
         '<text class="t lo" x="146" y="60" text-anchor="middle" transform="rotate(-24 146 60)">Low</text>',
         '<text class="t hi" x="252" y="74">High</text>',
         # pressure patch
         '<g class="gust" transform="translate(70,160)"><ellipse rx="30" ry="25"/>'
         '<path d="M-16,-6 q5,-4 10,0 t10,0 t10,0 M-18,3 q5,-4 10,0 t10,0 t10,0 M-12,12 q5,-4 10,0 t10,0"/></g>',
         # chop vs flat water
         f'<g class="sea"><path transform="translate(170,148)" d="{wave}"/><path transform="translate(170,162)" d="{wave}"/></g>',
         '<text class="cap" x="170" y="132">Chop</text><text class="t lo" x="250" y="162">Low</text>',
         '<g class="sea"><line x1="170" y1="200" x2="234" y2="200"/><line x1="170" y1="210" x2="234" y2="210"/></g>',
         '<text class="cap" x="170" y="190">Flat water</text><text class="t hi" x="250" y="212">High</text>',
         # leeward gate: high on the way out of either side
         '<line class="hi" x1="56" y1="262" x2="28" y2="228"/><line class="hi" x1="90" y1="262" x2="128" y2="226"/>',
         '<circle class="mk" cx="56" cy="262" r="6"/><circle class="mk" cx="90" cy="262" r="6"/>',
         '<text class="t hi" x="73" y="236" text-anchor="middle">High</text><text class="cap" x="73" y="286" text-anchor="middle">Leeward gate</text>',
         # start line: high off the boat end
         '<line class="ln" x1="166" y1="290" x2="292" y2="290"/><circle class="mk" cx="166" cy="290" r="6"/>',
         '<path class="cb" d="M292,296 l11,-22 l11,22z"/><text class="cap" x="166" y="276" text-anchor="middle">Start</text>',
         '<line class="hi" x1="262" y1="282" x2="262" y2="244" marker-end="url(#ah)"/>'
         '<line class="hi" x1="276" y1="282" x2="276" y2="244" marker-end="url(#ah)"/>',
         '<text class="t hi" x="288" y="256">High</text>']
    return _svg("course", "0 0 340 304", "".join(s),
                "Mode guide: low into the windward mark and high away from it, low in chop, high in flat water, "
                "high out of the leeward gate and high off the start line")


def load(arg, body):
    """Flick vs press: deck pressure against time (20 Dec)."""
    def panel(x, name, path, cap, cls):
        return (f'<text class="t {cls}" x="{x + 10}" y="16">{name}</text>'
                f'<polyline class="ax" points="{x + 8},26 {x + 8},104 {x + 148},104" marker-start="url(#ah)" marker-end="url(#ah)"/>'
                f'<path class="{cls}" transform="translate({x},0)" d="{path}"/>'
                f'<text class="cap" x="{x + 78}" y="124" text-anchor="middle">{cap}</text>')
    s = (panel(0, "Flick", "M8,96 H58 L72,36 L86,96 H140", "Short, sharp load", "lo")
         + panel(168, "Press", "M8,96 H38 L52,56 H104 L118,96 H140", "Sustained load", "hi")
         + '<text class="cap" transform="translate(3,74) rotate(-90)" text-anchor="middle" font-size="8">Deck pressure</text>')
    return _svg("load", "0 0 320 130", s, "Flick is a short, sharp spike in deck pressure; press is a sustained rise held for longer")


BASE = "."  # folder of the notes being parsed; [img] files are relative to it


def img(arg, body):
    """[img alt=...] file.png : James's own drawing, embedded (so it stays inside the sealed report). 20 Dec."""
    import io
    from PIL import Image
    im = Image.open(os.path.join(BASE, body.strip())).convert("RGB")
    im.thumbnail((1000, 1000))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=86, optimize=True)
    alt = html.escape(opts(arg).get("alt", ""))
    return (f'<figure class="fig sketch"><img alt="{alt}" width="{im.width}" height="{im.height}" '
            f'src="data:image/jpeg;base64,{base64.b64encode(buf.getvalue()).decode()}"></figure>')


FIGS = {"img": img, "steps": steps, "tiles": tiles, "split": split, "modes": modes, "course": course, "load": load}


BOX = {  # ::: kind -> default title (James, 21 Dec: richer report boxes; sentence-case titles, no tiny eyebrows)
    "tip": "Coach's tip", "why": "Why it works", "watch": "Watch out", "try": "Try this next session",
    "kit": "Kit check", "quote": "", "qa": "From the debrief"}


def parse(text, base=None):
    global BASE
    BASE = base or "."
    meta, cards, title = {}, [], ""
    card, box, table, group = None, None, None, None
    for raw in text.splitlines():
        line = raw.rstrip()
        if not line.strip():
            table = None
            continue
        st = line.strip()
        tgt = box["body"] if box is not None else card["body"] if card else None
        if st.startswith(":::") and card is not None:
            kind = st[3:].strip()
            if box is not None and not kind:
                box = None
            elif kind:
                k, _, own = kind.partition(" ")
                box = {"k": k if k in BOX else "tip", "t": own.strip() or BOX.get(k, ""), "body": []}
                card["body"].append(("box", box))
            table = None
            continue
        if st.startswith("|") and tgt is not None:
            cells = [c.strip() for c in st.strip("|").split("|")]
            if all(re.fullmatch(r":?-{2,}:?", c) for c in cells):
                continue
            if table is None:
                table = {"head": cells, "rows": []}
                tgt.append(("table", table))
            else:
                table["rows"].append(cells)
            continue
        table = None
        if line.startswith("==") and box is None:  # group band (James, 21 Dec: survival cards grouped)
            t, _, gs = line[2:].strip().partition("|")
            group = {"h": t.strip(), "sub": gs.strip()} if t.strip() else None
            card = None
            continue
        if line.startswith("# "):
            title = line[2:]
        elif line.startswith("## "):
            h = line[3:]
            card = {"h": re.sub(r"\s*\{wide\}\s*$", "", h), "wide": "{wide}" in h, "sub": "", "body": [], "group": group}
            cards.append(card)
            box = None
        elif card is None and re.match(r"^(sub|foot|cond):", line):
            k, _, v = line.partition(":")
            meta[k] = v.strip()
        elif card is None:
            continue
        elif line.startswith("> ") and box is None:
            card["sub"] = line[2:]
        elif line.startswith("### "):
            tgt.append(("h3", line[4:]))
        elif re.match(r"^\s*[-*] ", line):
            tgt.append(("li", re.sub(r"^\s*[-*] ", "", line)))
        elif m := re.match(r"^\s*\d+[.)] (.*)$", line):
            tgt.append(("ol", m[1]))
        elif m := re.match(r"^\s*([+x]) (.*)$", line):
            tgt.append(("do" if m[1] == "+" else "dont", m[2]))
        elif box is not None and (m := re.match(r"^(Q|A):\s*(.*)$", st)):
            tgt.append((m[1].lower(), m[2]))
        elif box is not None and st.startswith("-- "):
            tgt.append(("by", st[3:]))
        elif m := re.match(r"^\[(\w+)([^\]]*)\]\s*(.*)$", st):
            if m[1] in FIGS:
                tgt.append(("fig", FIGS[m[1]](m[2], m[3])))
        else:
            tgt.append(("p", line))
    return title, meta, cards


LISTS = {"li": ("ul", ""), "ol": ("ol", ' class="num"'), "do": ("ul", ' class="dd"'), "dont": ("ul", ' class="dd"')}


def table_html(t):
    th = "".join(f"<th>{inline(c)}</th>" for c in t["head"])
    rows = "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in t["rows"])
    return f'<div class="tb"><table><thead><tr>{th}</tr></thead><tbody>{rows}</tbody></table></div>'


def body_html(items):
    parts, open_ = [], None
    for kind, v in items:
        grp = LISTS.get(kind)
        tag = grp[0] + grp[1] if grp else None
        if open_ and tag != open_:
            parts.append(f"</{open_[:2]}>")
            open_ = None
        if grp and not open_:
            parts.append(f"<{tag}>")
            open_ = tag
        if kind in ("li", "ol"):
            parts.append(f"<li>{inline(v)}</li>")
        elif kind in ("do", "dont"):
            parts.append(f'<li class="{kind}">{inline(v)}</li>')
        elif kind == "p":
            parts.append(f"<p>{inline(v)}</p>")
        elif kind == "h3":
            parts.append(f"<h3>{inline(v)}</h3>")
        elif kind == "table":
            parts.append(table_html(v))
        elif kind in ("q", "a"):
            parts.append(f'<p class="{kind}"><b>{kind.upper()}</b>{inline(v)}</p>')
        elif kind == "by":
            parts.append(f'<p class="by">{inline(v)}</p>')
        elif kind == "box":
            t = f'<p class="bx-t">{inline(v["t"])}</p>' if v["t"] else ""
            parts.append(f'<div class="bx bx-{v["k"]}">{t}{body_html(v["body"])}</div>')
        else:
            parts.append(v)
    if open_:
        parts.append(f"</{open_[:2]}>")
    return "".join(parts)


def render_card(n, c, full=False):
    sub = f'<p class="sub">{inline(c["sub"])}</p>' if c["sub"] else ""
    return (f'<section class="card{" wide" if full else ""}"><header><span class="n">{n}</span><div><h2>{inline(c["h"])}</h2>{sub}</div></header>'
            f'{body_html(c["body"])}</section>')


def est(items, w=46):
    """Rough height in px of a card body in a half-width column (w = letters per line). Only used to choose pairs."""
    h = 0
    for k, v in items:
        lines = lambda t, less=0: -(-len(t.replace("**", "")) // (w - less)) * 25
        if k == "box":
            h += 46 + (24 if v["t"] else 0) + est(v["body"], w - 4)
        elif k == "table":
            cw = max(8, w // len(v["head"]) - 3)
            h += 56 + sum(18 + 20 * max(-(-len(c) // cw) for c in r) for r in v["rows"])
        elif k == "fig":
            m = re.search(r'width="(\d+)" height="(\d+)"', v) or re.search(r'viewBox="0 0 (\d+) (\d+)"', v)
            h += min(440, int(m[1]) * 2) * int(m[2]) / int(m[1]) + 30 if m else 110
        else:
            h += {"li": 6, "p": 6, "ol": 12, "do": 9, "dont": 9, "h3": 38}.get(k, 6) + (0 if k == "h3" else lines(v, 4 if k in ("ol", "do", "dont") else 0))
    return h


def rows(cards):
    """Split cards, in reading order, into rows of (left stack, right stack) with the closest heights (James, 22 Dec:
    uniform spacing, no holes). A {wide} card is always a row of its own. A lone card goes full width."""
    hs = [98 + (24 if len(c["h"]) > 27 else 0) + est(c["body"]) for c in cards]
    n, best = len(cards), {len(cards): (0, [])}
    for i in range(n - 1, -1, -1):
        opts_ = []
        if cards[i]["wide"]:
            opts_.append((best[i + 1][0], [([i], [])] + best[i + 1][1]))
        else:
            alone = 80 if i == n - 1 and hs[i] < 230 else 260  # a short closing card may sit full width
            opts_.append((best[i + 1][0] + alone ** 2, [([i], [])] + best[i + 1][1]))
            for a in (1, 2, 3):
                for b in (1, 2, 3):
                    k = i + a + b
                    if k > n or any(c["wide"] for c in cards[i:k]):
                        continue
                    l, r = sum(hs[i:i + a]) + 18 * (a - 1), sum(hs[i + a:k]) + 18 * (b - 1)
                    cost = (l - r) ** 2 / (a if l < r else b) + 900 * (a + b - 2)
                    opts_.append((best[k][0] + cost, [(list(range(i, i + a)), list(range(i + a, k)))] + best[k][1]))
        best[i] = min(opts_, key=lambda o: o[0])
    return best[0][1]


def render_cards(cards):
    """Rows of cards with one gap everywhere; a run of cards in one group sits in a framed band with its own heading."""
    out, i = [], 0
    while i < len(cards):
        g, j = cards[i].get("group"), i
        while j < len(cards) and cards[j].get("group") is g:
            j += 1
        part, inner = cards[i:j], []
        for left, right in rows(part):
            col = lambda ks: '<div class="col">' + "".join(render_card(i + k + 1, part[k]) for k in ks) + "</div>"
            inner.append('<div class="row">' + col(left) + col(right) + "</div>" if right else render_card(i + left[0] + 1, part[left[0]], True))
        inner = "".join(inner)
        if g:
            gs = f'<p class="sub">{inline(g["sub"])}</p>' if g["sub"] else ""
            inner = f'<section class="grp"><header class="grp-h"><h2>{inline(g["h"])}</h2>{gs}</header>{inner}</section>'
        out.append(inner)
        i = j
    return '<div class="cards">' + "".join(out) + "</div>"


def build(src):
    title, meta, cards = parse(open(src, encoding="utf-8").read(), os.path.dirname(os.path.abspath(src)))
    css = open(os.path.join(HERE, "recap.css"), encoding="utf-8").read()
    sub = " <i>|</i> ".join(inline(s) for s in meta.get("sub", "").split("|")) if meta.get("sub") else ""
    foot = inline(meta.get("foot", ""))
    cond = ('<p class="cond">' + " <i>·</i> ".join(inline(x) for x in meta["cond"].split("|")) + "</p>") if meta.get("cond") else ""
    body = render_cards(cards)
    return f"""<!DOCTYPE html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>{html.escape(title)} | Beyond the Shift</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Montserrat:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>{css}</style></head><body><main class="recap">
<header class="top"><div><h1>{inline(title)}</h1><p class="meta">{sub}</p>{cond}</div></header>
{body}
<footer>{foot + ' · ' if foot else ''}beyondtheshift.co.uk</footer>
</main></body></html>"""


def png(html_path, out):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1080, "height": 1350}, device_scale_factor=2)
        pg.goto(pathlib.Path(html_path).resolve().as_uri())
        pg.wait_for_load_state("networkidle")
        pg.evaluate("document.fonts.ready")
        pg.screenshot(path=out, full_page=True)
        b.close()


if __name__ == "__main__":
    src = sys.argv[1]
    base = os.path.splitext(src)[0]
    open(base + ".html", "w", encoding="utf-8").write(build(src))
    print("html ->", base + ".html")
    if "--nopng" not in sys.argv:
        png(base + ".html", base + ".png")
        print("png  ->", base + ".png")
