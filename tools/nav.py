"""One menu for every page (James, 17 Nov 2026: "home should be at the top", "the order seems weird",
"different on some of the pages"). Rewrites the <ul class="nav-links"> and the bar's main button on every page
that has the site nav, so the menu is identical everywhere and only the highlighted (current) item changes.

Phones (the menu sheet), top to bottom: Home, Camps & booking, Calendar, Venues, Gallery, Advice, About, My bookings.
Desktop bar: Calendar, Venues, Gallery, Advice, About, My bookings + the "Book a camp" button
(Home and Camps & booking are phone-only rows: on desktop the logo is Home and the button is booking).

Never link to /coaching/: that was the old KW | JF site (see _redirects). Safe to run again.
Usage: python tools/nav.py
"""
import glob, os, re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "autumn-training-series")

# (label, href, phone-only, section prefix that makes it the current item)
ITEMS = [
    ("Home", "/", True, ""),
    ("Camps &amp; booking", "/camps/", True, "camps/"),  # /camps/ hub since 11 Dec 2026 (was /#dates)
    ("Calendar", "/calendar/", False, "calendar/"),
    ("Venues", "/venues/", False, "venues/"),
    ("Gallery", "/gallery/", False, "gallery/"),
    ("Advice", "/advice/", False, "advice/"),
    ("About", "/#about", False, None),
    ("My bookings", "/account/", False, "account/"),
]
CTA = '<a class="btn btn-accent nav-cta" href="/camps/">Book a camp</a>'


# Light / dark button (24 Dec 2026): sits before the Menu button; theme.css + theme.js go in <head>, theme.css last.
THEME = ('<button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch between light and dark mode">'
         '<svg class="tt-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M18.7 5.3l-1.5 1.5M6.8 17.2l-1.5 1.5"/></svg>'
         '<svg class="tt-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2z"/></svg></button>')


def theme(t):
    """Add the theme button and files to one page. Leaves a page alone if it already has them."""
    if "vt.js" not in t:   # pages with their own look (the private sailor reports): no theme files, so no button
        return re.sub(r'\n *<button class="theme-toggle".*?</button>', "", t)
    if "data-theme-toggle" not in t:
        t = re.sub(r'\n( *)(<button class="nav-toggle")', lambda m: f"\n{m[1]}{THEME}\n{m[1]}{m[2]}", t, count=1)
    if "theme.js" not in t:
        t = re.sub(r'\n( *)<script src="([^"]*)vt\.js(\?v=[^"]*)?"></script>',
                   lambda m: f'\n{m[1]}<link rel="stylesheet" href="{m[2]}theme.css{m[3] or ""}">\n{m[1]}<script src="{m[2]}theme.js{m[3] or ""}"></script>{m[0]}', t, count=1)
    return t


def count(t):
    """Page counting (count.js, 26 Dec 2026) goes after fx.js. Not on the private sailor reports, which have no theme."""
    if "count.js" in t or "vt.js" not in t:
        return t
    return re.sub(r'\n( *)<script src="([^"]*)fx\.js(\?v=[^"]*)?" defer></script>',
                  lambda m: f'{m[0]}\n{m[1]}<script src="{m[2]}count.js{m[3] or ""}" defer></script>', t, count=1)


def current(rel_dir):
    """Which item is 'you are here' for a page in rel_dir ('' = home, 'venues/weymouth/' ...)."""
    if rel_dir == "":
        return "Home"
    for label, _, _, prefix in ITEMS:
        if prefix and rel_dir.startswith(prefix):
            return label
    return None


def menu(rel_dir, indent):
    cur = current(rel_dir)
    out = []
    for label, href, phone, _ in ITEMS:
        cls = ' class="mobile-only"' if phone else ""
        here = ' aria-current="page"' if label == cur and rel_dir.count("/") <= 1 else (' aria-current="true"' if label == cur else "")
        out.append(f'{indent}  <li{cls}><a href="{href}"{here}>{label}</a></li>')
    return "\n".join(out)


def run():
    n = 0
    for path in sorted(glob.glob(os.path.join(ROOT, "**", "*.html"), recursive=True)):
        rel = os.path.relpath(path, ROOT).replace(os.sep, "/")
        if rel.startswith("coaching/") or rel == "font-options.html":
            continue
        raw = open(path, encoding="utf-8", newline="").read()
        nl = "\r\n" if "\r\n" in raw else "\n"
        t = raw.replace("\r\n", "\n")
        m = re.search(r'( *)<ul class="nav-links" id="nav-links">\n.*?\n *</ul>', t, re.S)
        if not m:
            continue
        indent = m.group(1)
        rel_dir = os.path.dirname(rel) + "/" if "/" in rel else ""
        if rel == "index.html":
            rel_dir = ""
        new_ul = f'{indent}<ul class="nav-links" id="nav-links">\n{menu(rel_dir, indent)}\n{indent}</ul>'
        t = t[:m.start()] + new_ul + t[m.end():]
        t = re.sub(r'<a class="btn btn-accent nav-cta"[^>]*>[^<]*</a>', CTA, t, count=1)
        t = re.sub(r'<a class="logo" href="[^"]*">', '<a class="logo" href="/">', t, count=1)
        t = count(theme(t))
        if t != raw.replace("\r\n", "\n"):
            open(path, "w", encoding="utf-8", newline="").write(t.replace("\n", nl))
            n += 1
    print(n, "pages updated")


if __name__ == "__main__":
    run()
