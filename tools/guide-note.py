"""Write the small "check the official source" note into the footer of every published guide.

    python tools/guide-note.py           # write / refresh the notes
    python tools/guide-note.py --check   # change nothing, exit 1 if a note is missing or out of date

The wording for each guide is in NOTES below: edit it here, not in the pages.
The legal part is section 8 of /terms/ (#guides). Pages still "Under construction" get no note;
once a guide is written the script lists it until it has a line here.
"""
import pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent / "autumn-training-series"

NOTES = {
    "advice/new-to-ilca": "We do our best to keep this guide right, but prices, dates and class rules change. Check with ILCA UK and the event’s Notice of Race before you buy, enter or travel.",
    "advice/commonwealth-youth-games": "We do our best to keep this guide right, but selection rules, eligibility and deadlines can change. The RYA’s own documents are the final word, so check them before you apply.",
    "advice/road-to-volos": "We do our best to keep this guide right, but qualification rules, places and dates can change. Check the official Notice of Race and ILCA UK before you apply, enter or book travel.",
    "advice/volos-guide": "We do our best to keep this guide right, but event dates, flights, prices and entry rules change. Check the official Notice of Race and your travel provider before you enter or book.",
    "venues/weymouth": "We do our best to keep this guide right, but the wind and sea on the day can differ from it, and prices and opening times change. Check the forecast, the Sailing Instructions and local harbour notices before you go afloat.",
}
END = "This is general information, not personal advice."

BLOCK = re.compile(r"    <!-- guide-note:start.*?guide-note:end -->\n", re.S)
FOOT = '  <footer class="footer">\n'


def block(text):
    return (
        "    <!-- guide-note:start (written by tools/guide-note.py, do not edit by hand) -->\n"
        f'    <p class="wrap footer-note">{text} {END} <a href="../../terms/#guides">About our guides</a></p>\n'
        "    <!-- guide-note:end -->\n"
    )


def main():
    check, bad = "--check" in sys.argv, 0
    for rel, text in NOTES.items():
        page = root / rel / "index.html"
        old = page.read_bytes().decode("utf-8")
        crlf = "\r\n" in old
        new = BLOCK.sub("", old.replace("\r\n", "\n"))
        if new.count(FOOT) != 1:
            sys.exit(f"{rel}: expected one site footer, found {new.count(FOOT)}")
        new = new.replace(FOOT, FOOT + block(text))
        if crlf:
            new = new.replace("\n", "\r\n")
        if new != old:
            bad += check
            print("needs updating" if check else "wrote", rel)
            if not check:
                page.write_bytes(new.encode("utf-8"))
    for page in sorted([*root.glob("advice/*/index.html"), *root.glob("venues/*/index.html")]):
        rel = page.parent.relative_to(root).as_posix()
        if rel not in NOTES and "Under construction" not in page.read_text(encoding="utf-8"):
            bad += 1
            print("no note written for", rel)
    print("guide notes:", "problems found" if bad else "ok")
    sys.exit(1 if bad else 0)


main()
