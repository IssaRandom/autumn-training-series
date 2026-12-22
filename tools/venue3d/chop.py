"""Wind-chop fetch map for the 3D sea (round 10, 18 Dec): how far the wind has blown over open water to reach each
point, per wind slice, so the shader can grow the short wind chop with fetch.

python tools/venue3d/chop.py weymouth     -> venues/<v>/3d/chop-<SLICE>.png + patches meta.json 'chop' (no rebuild)

Per slice (direction = meta.wind.slices[].bear, the way the wind comes FROM; the chop follows the wind, not the swell's
refraction) on a 20 m grid over the model box:
  fetch    march upwind from every sea cell until land (height.png > 0) or a breakwater (meta.walls) is hit, over
           the real coast WIDE m past the box too (domain.py); nothing within FETCH_MAX = open sea. Height factor f = 1 - exp(-fetch / FETCH_L):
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
from numba import njit, prange
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', '..', 'autumn-training-series')
CELL = 20.0           # metres
FETCH_L = 4000.0      # e-folding fetch for the height factor (metres)
FETCH_MAX = 15000.0   # march no further than this; still on water = open sea
WIDE = 15000.0        # metres of real coast past the box that the rays run over
SPREAD = (-10, -5, 0, 5, 10)   # ray angles round the wind (deg)
REB_M = 260.0         # rebound band in front of a wall's windward face (metres)


def masks(name, meta):
    """Land and breakwater masks on the CELL grid over the box + WIDE metres (21 Dec: real coast past the box edge, so the
    fetch no longer jumps to 'open sea' where a ray leaves the map)."""
    from domain import terrain
    X0, Y0, X1, Y1 = meta['box']; m = int(WIDE / CELL)
    gw, gh = round((X1 - X0) / CELL) + 2 * m, round((Y1 - Y0) / CELL) + 2 * m
    d3 = os.path.join(SITE, 'venues', name, '3d')
    H, WX, WY = terrain(name, 100, 40000)
    c0 = lambda n, o, w: ((np.arange(n) + .5 - m) * CELL + o - w) / 100 - .5
    land = ndimage.map_coordinates(H, np.meshgrid(c0(gh, Y0, WY), c0(gw, X0, WX), indexing='ij'), order=1) > 0
    px = np.asarray(Image.open(os.path.join(d3, 'height.png')).convert('RGB'), np.float32)
    h = (px[..., 0] * 256 + px[..., 1]) / meta['enc']['scale'] - meta['enc']['offset']
    land[m:-m, m:-m] = np.asarray(Image.fromarray((h > 0).astype(np.uint8) * 255).resize((gw - 2 * m, gh - 2 * m), Image.BILINEAR)) > 127
    im = Image.new('L', (gw, gh), 0); dr = ImageDraw.Draw(im)
    for poly in meta['walls']:
        p = [((x - X0) / CELL + m, (y - Y0) / CELL + m) for x, y in poly]
        dr.polygon(p, fill=255); dr.line(p + [p[0]], fill=255, width=2)   # thin walls still block (>= 2 cells)
    return land, np.asarray(im) > 0, gw - 2 * m, gh - 2 * m, m


@njit(parallel=True, cache=True)
def march(block, gw, gh, m, ux, uy, sign, max_m):
    """Distance (m) from every cell of the box along sign*(ux, uy) to the first blocked cell; inf if none within max_m."""
    out = np.full((gh, gw), np.inf, np.float32); dx, dy = sign * ux, sign * uy
    for j in prange(gh):
        for i in range(gw):
            if block[j + m, i + m]: continue
            x, y = i + m + .5, j + m + .5
            for s in range(1, int(max_m / CELL) + 1):
                a, b = int(np.floor(x + dx * s)), int(np.floor(y + dy * s))
                if a < 0 or b < 0 or a >= block.shape[1] or b >= block.shape[0]: break
                if block[b, a]: out[j, i] = s * CELL; break
    return out


def bake(name='weymouth', slices=None):
    d3 = os.path.join(SITE, 'venues', name, '3d')
    path = os.path.join(d3, 'meta.json')
    meta = json.load(open(path, encoding='utf-8'))
    land, wall, gw, gh, m = masks(name, meta)
    wide = land | wall; block = wide[m:-m, m:-m]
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
            up = march(wide, gw, gh, m, -math.sin(bb), math.cos(bb), -1, FETCH_MAX)   # distance upwind to land/wall
            F = np.where(np.isinf(up), FETCH_MAX, up)
            f += (1 - np.exp(-F / FETCH_L)) / len(SPREAD)
        f[block] = 0
        dn = march(wall, gw, gh, m, ux, uy, 1, REB_M)                         # distance downwind to a breakwater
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
