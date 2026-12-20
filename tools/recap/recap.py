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


FIGS = {"steps": steps, "tiles": tiles, "split": split}


def parse(text):
    meta, cards, title = {}, [], ""
    card, ul = None, False
    for raw in text.splitlines():
        line = raw.rstrip()
        if not line.strip():
            continue
        if line.startswith("# "):
            title = line[2:]
        elif line.startswith("## "):
            card = {"h": line[3:], "sub": "", "body": []}
            cards.append(card)
        elif card is None and re.match(r"^(sub|foot):", line):
            k, _, v = line.partition(":")
            meta[k] = v.strip()
        elif card is None:
            continue
        elif line.startswith("> "):
            card["sub"] = line[2:]
        elif re.match(r"^\s*[-*] ", line):
            card["body"].append(("li", re.sub(r"^\s*[-*] ", "", line)))
        elif m := re.match(r"^\[(\w+)([^\]]*)\]\s*(.*)$", line.strip()):
            if m[1] in FIGS:
                card["body"].append(("fig", FIGS[m[1]](m[2], m[3])))
        else:
            card["body"].append(("p", line))
    return title, meta, cards


def render_card(n, c):
    parts, in_ul = [], False
    for kind, v in c["body"]:
        if kind == "li" and not in_ul:
            parts.append("<ul>")
            in_ul = True
        if kind != "li" and in_ul:
            parts.append("</ul>")
            in_ul = False
        parts.append(f"<li>{inline(v)}</li>" if kind == "li" else f"<p>{inline(v)}</p>" if kind == "p" else v)
    if in_ul:
        parts.append("</ul>")
    sub = f'<p class="sub">{inline(c["sub"])}</p>' if c["sub"] else ""
    return (f'<section class="card"><header><span class="n">{n}</span><div><h2>{inline(c["h"])}</h2>{sub}</div></header>'
            f'{"".join(parts)}</section>')


def build(src):
    title, meta, cards = parse(open(src, encoding="utf-8").read())
    css = open(os.path.join(HERE, "recap.css"), encoding="utf-8").read()
    sub = " <i>|</i> ".join(inline(s) for s in meta.get("sub", "").split("|")) if meta.get("sub") else ""
    foot = inline(meta.get("foot", ""))
    body = "".join(render_card(i + 1, c) for i, c in enumerate(cards))
    return f"""<!DOCTYPE html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>{html.escape(title)} | Beyond the Shift</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Montserrat:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>{css}</style></head><body><main class="recap">
<header class="top"><div><h1>{inline(title)}</h1><p class="meta">{sub}</p></div></header>
<div class="grid">{body}</div>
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
