"""Wind-chop fetch map for the 3D sea (round 10, 18 Dec): how far the wind has blown over open water to reach each
point, per wind slice, so the shader can grow the short wind chop with fetch.

python tools/venue3d/chop.py weymouth     -> venues/<v>/3d/chop-<SLICE>.png + patches meta.json 'chop' (no rebuild)

Per slice (direction = meta.wind.slices[].bear, the way the wind comes FROM; the chop follows the wind, not the swell's
refraction) on a 20 m grid over the model box:
  fetch    march upwind from every sea cell until land (height.png > 0) or a breakwater (meta.walls) is hit. Leaving
           the box = open sea upwind (fetch counted as FETCH_OPEN). Height factor f = 1 - exp(-fetch / FETCH_L):
           0 on a shore with the wind blowing off it (Chesil Beach inside the harbour in a SW), ~0.6 after 3.5 km,
           ~0.95 after 12 km. Calm in the lee of a wall (fetch restarts at 0 there), building again beyond it.
  rebound  sea cells just UPWIND of a breakwater (downwind ray hits a wall within REB_M metres): the chop slaps the
           wall and comes back = confused water on the wall's windward face. 1 at the wall, 0 at REB_M, x the fetch.
Written on the swell grid (meta.waves.grid, corner to corner, first row = north) so the JS upsamples both alike:
  chop-<SLICE>.png   RGB 8-bit: R = fetch factor 0..255, G = rebound 0..255, B = 0 (venue3d.js fills B with a seeded
                     smooth random field at load: the chop's phase warp, no bytes to download)
"""
import json, math, os, sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', '..', 'autumn-training-series')
CELL = 20.0           # metres
FETCH_L = 4000.0      # e-folding fetch for the height factor (metres)
FETCH_MAX = 15000.0   # march no further than this; still on water = open sea
FETCH_OPEN = 30000.0  # fetch given to rays that leave the box (open sea upwind)
SPREAD = (-10, -5, 0, 5, 10)   # ray angles round the wind (deg)
REB_M = 260.0         # rebound band in front of a wall's windward face (metres)


def masks(meta, d3):
    X0, Y0, X1, Y1 = meta['box']
    gw, gh = round((X1 - X0) / CELL), round((Y1 - Y0) / CELL)
    px = np.asarray(Image.open(os.path.join(d3, 'height.png')).convert('RGB'), np.float32)
    H = (px[..., 0] * 256 + px[..., 1]) / meta['enc']['scale'] - meta['enc']['offset']
    land = np.asarray(Image.fromarray((H > 0).astype(np.uint8) * 255).resize((gw, gh), Image.BILINEAR)) > 127
    im = Image.new('L', (gw, gh), 0); dr = ImageDraw.Draw(im)
    for poly in meta['walls']:
        p = [((x - X0) / CELL, (y - Y0) / CELL) for x, y in poly]
        dr.polygon(p, fill=255); dr.line(p + [p[0]], fill=255, width=2)   # thin walls still block (>= 2 cells)
    wall = np.asarray(im) > 0
    return land, wall, gw, gh


def march(block, gw, gh, ux, uy, sign, max_m):
    """Distance (m) from every cell along sign*(ux, uy) to the first blocked cell; inf if none within max_m;
    -1 where the ray left the box first."""
    ys, xs = np.mgrid[0:gh, 0:gw].astype(np.float32)
    xs += .5; ys += .5
    out = np.full((gh, gw), np.inf, np.float32)
    live = ~block
    dx, dy = sign * ux, sign * uy
    for s in range(1, int(max_m / CELL) + 1):
        ix = np.floor(xs + dx * s).astype(np.int32); iy = np.floor(ys + dy * s).astype(np.int32)
        gone = live & ((ix < 0) | (iy < 0) | (ix >= gw) | (iy >= gh))
        out[gone] = -1; live &= ~gone
        hit = live & block[np.clip(iy, 0, gh - 1), np.clip(ix, 0, gw - 1)]
        out[hit] = s * CELL; live &= ~hit
        if not live.any():
            break
    return out


def bake(name='weymouth', slices=None):
    d3 = os.path.join(SITE, 'venues', name, '3d')
    path = os.path.join(d3, 'meta.json')
    meta = json.load(open(path, encoding='utf-8'))
    land, wall, gw, gh = masks(meta, d3)
    block = land | wall
    X0, Y0, X1, Y1 = meta['box']
    mw, mh = meta['waves']['grid']
    # output vertices (corner to corner) in fine-grid cell coordinates
    fx = np.linspace(0, gw, mw) - .5; fy = np.linspace(0, gh, mh) - .5
    FY, FX = np.meshgrid(fy, fx, indexing='ij')
    preset = slices is not None   # 21 Dec: presets.py passes the 24 compass presets and keeps meta['chop'] as it is
    slices = slices or (meta['wind']['slices'] if meta.get('wind') else meta['waves']['slices'])
    for s in slices:
        b = math.radians(s['bear']); ux, uy = -math.sin(b), math.cos(b)   # the way the wind blows (y south)
        # fetch averaged over rays spread +-10 deg round the wind: chop entering through a harbour gap fans out
        # (diffraction) instead of a hard streak, and ragged coasts cast soft shadows
        f = np.zeros((gh, gw), np.float32)
        for da in SPREAD:
            bb = b + math.radians(da)
            up = march(block, gw, gh, -math.sin(bb), math.cos(bb), -1, FETCH_MAX)   # distance upwind to land/wall
            F = np.where(up < 0, FETCH_OPEN, np.where(np.isinf(up), FETCH_MAX, up))
            f += (1 - np.exp(-F / FETCH_L)) / len(SPREAD)
        f[block] = 0
        dn = march(wall, gw, gh, ux, uy, 1, REB_M)                         # distance downwind to a breakwater
        reb = np.where((dn > 0) & np.isfinite(dn), 1 - dn / REB_M, 0) * f
        reb[block] = 0
        # soften to the output grid (70 m): gaussian over the fine grid, then sample at the vertices
        f = ndimage.gaussian_filter(f.astype(np.float32), 1.6)
        reb = ndimage.gaussian_filter(reb.astype(np.float32), 2.0)
        R = ndimage.map_coordinates(f, [FY, FX], order=1, mode='nearest')
        G = ndimage.map_coordinates(reb, [FY, FX], order=1, mode='nearest')
        rgb = np.zeros((mh, mw, 3), np.uint8)
        rgb[..., 0] = np.clip(np.round(R * 255), 0, 255); rgb[..., 1] = np.clip(np.round(G * 255 * 1.4), 0, 255)
        Image.fromarray(rgb).save(os.path.join(d3, f'chop-{s["id"]}.png'), optimize=True)
        print('chop', s['id'], 'KB', os.path.getsize(os.path.join(d3, f'chop-{s["id"]}.png')) // 1024,
              'fetch>0.5', round(float((R > .5).mean()), 2), 'rebound cells', int((G > .1).sum()), flush=True)
    if preset:
        return
    meta['chop'] = {'grid': [mw, mh], 'fetchL': FETCH_L, 'reb': REB_M, 'slices': [s['id'] for s in slices]}
    json.dump(meta, open(path, 'w', encoding='utf-8'), separators=(',', ':'))


if __name__ == '__main__':
    bake(sys.argv[1] if len(sys.argv) > 1 else 'weymouth')
