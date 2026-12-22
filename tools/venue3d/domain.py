"""The wide calculation area round a venue (21 Dec round 5, James: calculate past the edge, the boundary was causing the
clustering). Wind, swell and chop are all worked out on this grid and only then cropped to the model box.

terrain(name, cell, margin) -> (H, X0, Y0): real heights (m, land +, seabed -) at cell centres, row 0 = north, from the
detailed height.png inside the box and OS Terrain 50 + EMODnet (edge.py's own files, no new download) outside, joined
over the last 600 m. Cached in cache/<venue>/wide-<cell>-<margin>.npz; delete it if the box or the sources change.
"""
import json, math, os

import numpy as np
import tifffile
from PIL import Image
from pyproj import Transformer
from scipy import ndimage

from venues import VENUES

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', '..', 'autumn-training-series')


def terrain(name, cell=100, margin=40000):
    v = VENUES[name]; cache = os.path.join(HERE, 'cache', name)
    path = os.path.join(cache, f'wide-{cell}-{margin}.npz')
    X0, Y0, X1, Y1 = v['box']
    if os.path.exists(path):
        return np.load(path)['H'], X0 - margin, Y0 - margin
    from build import lonlat, bilinear
    from edge import os_mosaic
    xs = np.arange(X0 - margin + cell / 2, X1 + margin, cell); ys = np.arange(Y0 - margin + cell / 2, Y1 + margin, cell)
    GX, GY = np.meshgrid(xs, ys)
    LON, LAT = lonlat(v, GX, GY)
    E, N = Transformer.from_crs(4326, 27700, always_xy=True).transform(LON, LAT)
    mos, e0, n1, RES = os_mosaic(E.min() - 100, N.min() - 100, E.max() + 100, N.max() + 100)
    if mos.max() < 1:
        raise SystemExit('OS Terrain 50 is missing (cache/os/asc): run edge.py --fetch')
    hl = bilinear(ndimage.uniform_filter(mos, max(1, round(cell / RES))), (E - e0) / RES - .5, (n1 - N) / RES - .5)
    with tifffile.TiffFile(os.path.join(cache, 'emodnet-ring.tif')) as t:
        dep = t.asarray().astype(np.float32); tags = t.pages[0].tags
        if 'ModelTransformationTag' in tags:
            m = tags['ModelTransformationTag'].value; sc = (m[0], -m[5]); tie = (0, 0, 0, m[3], m[7])
        else:
            sc = tags['ModelPixelScaleTag'].value; tie = tags['ModelTiepointTag'].value
    bad = ~np.isfinite(dep) | (np.abs(dep) > 500)
    if bad.any():
        dep = dep[tuple(ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True))]
    hs = bilinear(dep, (LON - tie[3]) / sc[0] - .5, (tie[4] - LAT) / sc[1] - .5)
    out = np.where(hl > .3, np.maximum(hl, .6), np.minimum(hs, -.4))
    # inside the box: the model's own heights
    d3 = os.path.join(SITE, 'venues', name, '3d'); meta = json.load(open(os.path.join(d3, 'meta.json'), encoding='utf-8'))
    a = np.asarray(Image.open(os.path.join(d3, 'height.png')).convert('RGB'), np.float32)
    h = (a[..., 0] * 256 + a[..., 1]) / meta['enc']['scale'] - meta['enc']['offset']
    px = (X1 - X0) / (h.shape[1] - 1)
    inn = bilinear(ndimage.gaussian_filter(h, .35 * cell / px), (GX - X0) / px, (GY - Y0) / ((Y1 - Y0) / (h.shape[0] - 1)))
    w = np.clip(np.minimum.reduce([GX - X0, X1 - GX, GY - Y0, Y1 - GY]) / 600, 0, 1)
    H = (out * (1 - w) + inn * w).astype(np.float32)
    np.savez_compressed(path, H=H)
    return H, X0 - margin, Y0 - margin


def crop_grid(box, cell, margin):
    """Cell counts of a box + margin grid."""
    return round((box[2] - box[0] + 2 * margin) / cell), round((box[3] - box[1] + 2 * margin) / cell)
