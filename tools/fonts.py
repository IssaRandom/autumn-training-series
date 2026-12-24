"""Build the site's own Montserrat files (24 Dec 2026, speed: no wait for Google before the page can draw).

Run only if the font ever needs rebuilding. Needs fontTools + brotli (Anaconda has both):
    C:/ProgramData/Anaconda3/python.exe tools/fonts.py path/to/Montserrat-VariableFont_wght.ttf
Writes assets/fonts/montserrat-latin.woff2 and montserrat-latin-ext.woff2 (all weights in one file) and prints
the size-matching numbers for the "Montserrat Fallback" stand-in faces in beta.css.
Files in /assets/ are cached for a year: if the font changes, give the files a new name.
Montserrat is under the SIL Open Font License, see assets/fonts/montserrat-LICENSE.txt.
"""
import os, sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

OUT = os.path.join(os.path.dirname(__file__), "..", "autumn-training-series", "assets", "fonts")
LATIN = "0000-00FF,0131,0152-0153,02BB-02BC,02C6,02DA,02DC,0304,0308,0329,2000-206F,20AC,2122,2191,2193,2212,2215,FEFF,FFFD"
EXT = "0100-0130,0132-0151,0154-02BA,02BD-02C5,02C7-02CC,02CE-02D7,02DD-02FF,1E00-1E9F,1EF2-1EFF,20A0-20AB,20AD-20C0,2113,2C60-2C7F,A720-A7FF"
FREQ = dict(zip("abcdefghijklmnopqrstuvwxyz ", [8.2,1.5,2.8,4.3,12.7,2.2,2,6.1,7,.15,.77,4,2.4,6.7,7.5,1.9,.1,6,6.3,9.1,2.8,1,2.4,.15,2,.07,19]))


def width(f):
    m, h = f.getBestCmap(), f["hmtx"]
    return sum(h[m[ord(c)]][0] * n for c, n in FREQ.items()) / sum(FREQ.values()) / f["head"].unitsPerEm


def main(src):
    for name, ranges in (("latin", LATIN), ("latin-ext", EXT)):
        f = TTFont(src)   # every weight, one file
        o = subset.Options()
        o.layout_features += ["tnum", "lnum"]   # tabular figures: used by dates and counters
        o.flavor = "woff2"
        s = subset.Subsetter(o)
        s.populate(unicodes=subset.parse_unicodes(ranges))
        s.subset(f)
        path = os.path.join(OUT, f"montserrat-{name}.woff2")
        subset.save_font(f, path, o)
        print(name, os.path.getsize(path), "bytes")
    for wght, arial in ((400, "arial.ttf"), (700, "arialbd.ttf")):
        f = instancer.instantiateVariableFont(TTFont(src), {"wght": wght})
        adj = width(f) / width(TTFont("C:/Windows/Fonts/" + arial))
        hh, em = f["hhea"], f["head"].unitsPerEm
        print(wght, f"size-adjust {adj:.1%} ascent {hh.ascent/em/adj:.1%} descent {-hh.descent/em/adj:.1%} line-gap {hh.lineGap/em:.0%}")


if __name__ == "__main__":
    main(sys.argv[1])
