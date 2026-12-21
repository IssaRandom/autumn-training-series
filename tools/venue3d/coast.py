"""Exact coastline for the 3D mesh (21 Dec round 6, James: "the land to sea border seems to be not at the same level").

python tools/venue3d/coast.py weymouth     adds a B channel to height.png and ring-height.png (build.py / edge.py call it too)

B = signed distance to the coast, 128 = on it, land above, sea below, 1 step = meta.coast.step metres (height.png) or
meta.coast.ring warped metres (ring-height.png). It comes from the same outlines the colour textures use (the site's OSM
coast in the box, OS Terrain 50 in the ring), so venue3d.js can cut its triangles right along the painted shoreline:
water at exactly 0, land starting from 0. The R,G heights are untouched.
"""
import json, os, sys

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage

from venues import VENUES

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
STEP, RING_STEP = 1.0, 8.0


def add(path, land, px, step):
    """land = mask over the same box at px metres per pixel; written at the png's own cell centres."""
    im = np.asarray(Image.open(path).convert('RGB')).copy(); h, w = im.shape[:2]
    d = (ndimage.distance_transform_edt(land) - ndimage.distance_transform_edt(~land)) * px
    d -= np.sign(d) * px / 2                                                  # to the pixel edge, not the next centre
    y = (np.arange(h) + .5) * land.shape[0] / h - .5; x = (np.arange(w) + .5) * land.shape[1] / w - .5
    s = ndimage.map_coordinates(d, np.meshgrid(y, x, indexing='ij'), order=1, mode='nearest')
    im[..., 2] = np.clip(np.round(128 + s / step), 1, 255)
    Image.fromarray(im).save(path, optimize=True)
    print(os.path.basename(path), os.path.getsize(path) // 1024, 'KB', 'land', round(float((s > 0).mean()), 3))


def box(name):
    from build import paths
    v = VENUES[name]; X0, Y0, X1, Y1 = v['box']; TW = 4096; TH = round(TW * (Y1 - Y0) / (X1 - X0))
    s = open(os.path.join(ROOT, v['geo']), encoding='utf8').read(); geo = json.loads(s[s.index('{'):s.rindex('}') + 1])
    im = Image.new('L', (TW, TH), 0); dr = ImageDraw.Draw(im)
    tp = lambda p: [((x - X0) / (X1 - X0) * TW, (y - Y0) / (Y1 - Y0) * TH) for x, y in p]
    for p in paths(geo['land']): dr.polygon(tp(p), fill=255)
    for d in geo.get('water', []):
        for p in paths(d): dr.polygon(tp(p), fill=0)
    add(os.path.join(ROOT, os.path.dirname(v['geo']), '3d', 'height.png'), np.asarray(im) > 0, (X1 - X0) / TW, STEP)


def ring(name):
    from build import lonlat, bilinear
    from edge import os_mosaic, unwarp
    v = VENUES[name]; d3 = os.path.join(ROOT, os.path.dirname(v['geo']), '3d'); X0, Y0, X1, Y1 = v['box']
    e = json.load(open(os.path.join(d3, 'meta.json'), encoding='utf-8'))['edge']; a, b, c, d = e['wbox']
    TW = 4096; TH = round(TW * (d - b) / (c - a))
    xs = unwarp(a + (np.arange(TW) + .5) * (c - a) / TW, X0, X1); ys = unwarp(b + (np.arange(TH) + .5) * (d - b) / TH, Y0, Y1)
    E, N = Transformer.from_crs(4326, 27700, always_xy=True).transform(*lonlat(v, *np.meshgrid(xs, ys)))
    mos, e0, n1, RES = os_mosaic(E.min() - 100, N.min() - 100, E.max() + 100, N.max() + 100)
    add(os.path.join(d3, 'ring-height.png'), bilinear(mos, (E - e0) / RES - .5, (n1 - N) / RES - .5) > .3, (c - a) / TW, RING_STEP)


def patch_meta(name):
    p = os.path.join(ROOT, os.path.dirname(VENUES[name]['geo']), '3d', 'meta.json'); m = json.load(open(p, encoding='utf-8'))
    m['coast'] = {'step': STEP, 'ring': RING_STEP}
    json.dump(m, open(p, 'w', encoding='utf-8'), separators=(',', ':'))


if __name__ == '__main__':
    nm = sys.argv[1] if len(sys.argv) > 1 else 'weymouth'
    box(nm); ring(nm); patch_meta(nm)
