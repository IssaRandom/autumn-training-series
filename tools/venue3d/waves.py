"""Swell field for the 3D wave layer, worked out over the real sea 40 km past the map (21 Dec round 5).

James, 21 Dec: the refraction round the Bill was being shaped by the edge of the calculation, and the swell has to lose
height as it bends ("a NW swell shouldn't really make much of an impact in the bay"). The old version was a port of the
guide's explorer.js waveFx.solve: travel time on a box only 3.6 km bigger than the map, and a height that never fell
below 30% however far the swell had bent. Now, on the wide terrain of domain.py:

  1. trace()   wave rays. From every sea point of the map, NTH directions are followed BACKWARDS over the real depths
               (Snell: rays bend toward shallow water, speed from the dispersion relation at PERIOD s) until they meet
               land or a breakwater, or leave the domain = open sea. Each keeps the direction it had out there and how
               much open water it crossed. This does not depend on the swell direction, so it runs once.
  2. field()   per swell direction: the offshore swell is not one exact direction but a spread of them (cos^2s, S), each
               grown over the water it crossed (reach). Adding up the directions that really reach a point gives
               height = sqrt(energy / energy at the forecast point), which falls away smoothly behind the Bill.
  3. crests()  the crest pattern: first arrival of the front over the wide sea at the speed the depth allows, so it wraps
               round the Bill in clean arcs and packs closer in shallow water. A front cannot make closed rings (rings()
               checks); fitting a pattern to the mean directions instead did, wherever weak seas from both sides met.

Writes waves-<SLICE>.png, RGB 8-bit: R,G = travel time in metres (16-bit, R high byte), B = amplitude 0..255
(grid = the model box, corner to corner, at meta.waves.cell metres; land / inside the harbour = amplitude 0).
Config: VENUES[...]['waves']: gates + harbour seed (the enclosed harbour stays calm), sectors, 'ref' = the point the
forecast height belongs to. The guide page itself still draws its own 2D swell with explorer.js; this no longer copies it.
"""
import math, os

import numpy as np
from PIL import Image, ImageDraw
from numba import njit, prange
from scipy import ndimage

PERIOD = 9.0      # s: a typical Channel swell; sets how much the seabed bends the rays
S = 10            # directional spread cos^2S(d / 2), Goda's value for wind seas: half the energy at 30 deg off, 6% at 60, 0.1% at 90
REACH = 18000.0   # metres of open water that make a full swell, energy 1 - exp(-(F / REACH)^4): 6 km gives 1%, 25 km 98%.
                  # Waves made locally on a short fetch are the chop layer (chop.py), not swell
NTH = 120         # rays per point (every 3 deg)
CELL = 100        # wide terrain grid (m)
MARGIN = 40000


def _paths(d):
    import re
    out = []
    for part in re.split(r'M', d):
        n = list(map(float, re.findall(r'-?\d+(?:\.\d+)?', part)))
        if len(n) >= 4:
            out.append(np.array(n).reshape(-1, 2))
    return out


def _raster(geo, cfg, with_gates):
    """Same as explorer.js grid.raster(): land + walls (filled and stroked 0.9 cell), gates stroked 2.2 cells."""
    X0, Y0, X1, Y1 = cfg['box']; C = cfg['cell']
    gw, gh = round((X1 - X0) / C), round((Y1 - Y0) / C)
    SS = 4
    im = Image.new('L', (gw * SS, gh * SS), 0); dr = ImageDraw.Draw(im)
    tp = lambda p: [((x - X0) / C * SS, (y - Y0) / C * SS) for x, y in p]
    for p in _paths(geo['land']):
        dr.polygon(tp(p), fill=255)
    for w in geo.get('walls', []):
        for p in _paths(w):
            if len(p) > 2:
                dr.polygon(tp(p), fill=255)
            dr.line(tp(p), fill=255, width=max(1, round(.9 * SS)))
    if with_gates:
        for a, b, x, y in cfg.get('gates', []):
            dr.line(tp([(a, b), (x, y)]), fill=255, width=round(2.2 * SS))
            for cx, cy in ((a, b), (x, y)):   # round caps
                r = 1.1 * SS; px, py = (cx - X0) / C * SS, (cy - Y0) / C * SS
                dr.ellipse((px - r, py - r, px + r, py + r), fill=255)
    a = np.asarray(im.resize((gw, gh), Image.BOX), np.float32)
    return (a > 90).astype(np.uint8), gw, gh


def _grid(geo, cfg):
    land, gw, gh = _raster(geo, cfg, False)
    block, _, _ = _raster(geo, cfg, True)
    X0, Y0 = cfg['box'][:2]; C = cfg['cell']
    zone = land.copy()
    sx, sy = cfg['seed']; s = (int((sy - Y0) // C), int((sx - X0) // C))
    if not block[s]:   # flood the enclosed harbour from its seed, 4-neighbour, inside the gates
        q = [s]; zone[s] = 2
        while q:
            y, x = q.pop()
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                ny, nx = y + dy, x + dx
                if 0 <= nx < gw and 0 <= ny < gh and not block[ny, nx] and zone[ny, nx] != 2:
                    zone[ny, nx] = 2; q.append((ny, nx))
    wall = ((block > 0) | (zone >= 2)).astype(np.uint8)
    # chamfer distance to land (metres), two passes, same weights as the guide
    dist = _chamfer(np.where(land > 0, 0.0, 1e9), float(C))
    return wall, dist, gw, gh


@njit(cache=True)
def _chamfer(dist, C):
    gh, gw = dist.shape; D1, D2 = C, C * 1.414
    for y in range(gh):
        for x in range(gw):
            d = dist[y, x]
            if x > 0: d = min(d, dist[y, x - 1] + D1)
            if y > 0:
                d = min(d, dist[y - 1, x] + D1)
                if x > 0: d = min(d, dist[y - 1, x - 1] + D2)
                if x < gw - 1: d = min(d, dist[y - 1, x + 1] + D2)
            dist[y, x] = d
    for y in range(gh - 1, -1, -1):
        for x in range(gw - 1, -1, -1):
            d = dist[y, x]
            if x < gw - 1: d = min(d, dist[y, x + 1] + D1)
            if y < gh - 1:
                d = min(d, dist[y + 1, x] + D1)
                if x < gw - 1: d = min(d, dist[y + 1, x + 1] + D2)
                if x > 0: d = min(d, dist[y + 1, x - 1] + D2)
            dist[y, x] = d
    return dist


def _speed(h, T=PERIOD):
    """Wave speed over deep-water speed at depth h (m) for period T: tanh(kh) from the dispersion relation."""
    w2 = (2 * math.pi / T) ** 2 / 9.81
    x = w2 * np.maximum(h, .3); kh = x / np.sqrt(np.tanh(x))       # Eckart start, then Newton
    for _ in range(6):
        t = np.tanh(kh); kh -= (kh * t - x) / (t + kh * (1 - t * t))
    return np.tanh(kh)


@njit(parallel=True, fastmath=True, cache=True)
def trace(px, py, wet, land, cx, cy, fine, FX0, FY0, FC, X0, Y0, C, nth):
    """Back-trace nth rays from every wet point. land = wide mask, fine = the map's own coast + walls (FC m cells).
    cx, cy = gradient of ln(c). Returns the direction each ray had offshore (travel direction, rad) and the metres of
    water it crossed (1e6 = open sea)."""
    n = px.shape[0]; gh, gw = land.shape; fh, fw = fine.shape
    th0 = np.zeros((n, nth), np.float32); F = np.zeros((n, nth), np.float32)
    for a in prange(n):
        if not wet[a]: continue
        for k in range(nth):
            th = 2 * math.pi * k / nth; x = px[a]; y = py[a]; d = 0.0
            while True:
                fx = (x - FX0) / FC; fy = (y - FY0) / FC
                near = 0 <= fx < fw and 0 <= fy < fh
                st = 35.0 if near else 140.0
                i = int((x - X0) / C); j = int((y - Y0) / C)
                if i < 1 or j < 1 or i >= gw - 1 or j >= gh - 1:
                    d = 1e6; break
                if near:
                    if fine[int(fy), int(fx)]: break
                elif land[j, i]: break
                # ray equation: d(theta)/ds = sin(theta) dlnc/dx - cos(theta) dlnc/dy, followed backwards
                c, s = math.cos(th), math.sin(th)
                th -= (s * cx[j, i] - c * cy[j, i]) * st
                x -= math.cos(th) * st; y -= math.sin(th) * st; d += st
                if d > 150000: d = 1e6; break
            th0[a, k] = th; F[a, k] = d
    return th0, F


def field(th0, F, bear):
    """Energy (1 = nothing in the way) at every point for a swell FROM bear."""
    b = math.radians(bear); to = math.atan2(math.cos(b), -math.sin(b))          # travel direction, x east / y south
    D = np.abs(np.cos((th0 - to) / 2)) ** (2 * S)
    w = D * (1 - np.exp(-(F / REACH) ** 4))
    th = 2 * np.pi * np.arange(F.shape[1]) / F.shape[1]
    norm = (np.cos((th - to) / 2) ** (2 * S)).sum()
    return w.sum(1) / norm


@njit(fastmath=True, cache=True)
def front(t, blk, slow, C, sweeps=12):
    """First arrival of the wave front from the seeded cells (t finite), slowness 1 / slow: fast sweeping, Godunov
    upwind (exact for a straight crest in any direction, so the crests no longer lean the way the old 16-neighbour
    search made them)."""
    gh, gw = t.shape
    for it in range(sweeps):
        ch = 0.0
        for q in range(4):
            for j0 in range(gh):
                j = j0 if q < 2 else gh - 1 - j0
                for i0 in range(gw):
                    i = i0 if q % 2 == 0 else gw - 1 - i0
                    if blk[j, i]: continue
                    a = min(t[j, i - 1] if i > 0 else 1e12, t[j, i + 1] if i < gw - 1 else 1e12)
                    b = min(t[j - 1, i] if j > 0 else 1e12, t[j + 1, i] if j < gh - 1 else 1e12)
                    if a > 1e11 and b > 1e11: continue
                    f = C / slow[j, i]; d = a - b
                    v = min(a, b) + f if abs(d) >= f else .5 * (a + b + math.sqrt(2 * f * f - d * d))
                    if v < t[j, i] - 1e-3: ch = max(ch, t[j, i] - v); t[j, i] = v
        if ch < 1: break
    return t


def crests(P, cfg, bear):
    """Travel time on the wide grid for a swell FROM bear. It comes in through the open sides of the domain; when it blows
    off the land (cfg 'offland': bearing range -> x range of coast) it starts at that coast instead."""
    blk = P['blk']; gh, gw = blk.shape; b = math.radians(bear); kx, ky = -math.sin(b), math.cos(b)
    X = P['WX'] + (np.arange(gw) + .5) * CELL; Y = P['WY'] + (np.arange(gh) + .5) * CELL
    pr = X[None, :] * kx + Y[:, None] * ky; pr -= pr.min()
    seed = np.zeros_like(blk); slow = P['wslow']
    if kx > .05: seed[:, 0] = True
    if kx < -.05: seed[:, -1] = True
    if ky > .05: seed[0] = True
    if ky < -.05: seed[-1] = True
    for (lo, hi), (xa, xb) in cfg.get('offland', []):
        if (bear - lo) % 360 <= (hi - lo) % 360:
            seed |= P['coast'] & (X[None, :] >= xa) & (X[None, :] <= xb)
            slow = P['wslow0']      # young, short waves off a beach hardly feel the seabed, so they keep the wind's direction
    return front(np.where(seed & ~blk, pr, 1e12), blk, slow, float(CELL))


KEYS = ('th0', 'F', 'wet', 'dl', 'blk', 'coast', 'wslow', 'wslow0')


def prepare(v, geo, name='weymouth'):
    """Everything that does not depend on the swell direction (about 20 s, cached in cache/<venue>/rays-<hash>.npz; the
    hash covers the settings, coast, gates and terrain, so a change makes a new one)."""
    import hashlib
    from domain import terrain
    cfg = v['waves']; X0, Y0, X1, Y1 = v['box']; oc = cfg.get('out_cell', cfg['cell'])
    mw, mh = round((X1 - X0) / oc) + 1, round((Y1 - Y0) / oc) + 1               # vertices on the box, corner to corner
    mx = X0 + np.arange(mw) * (X1 - X0) / (mw - 1); my = Y0 + np.arange(mh) * (Y1 - Y0) / (mh - 1)
    MX, MY = np.meshgrid(mx, my)
    H, WX, WY = terrain(name, CELL, MARGIN)
    key = hashlib.md5(repr(('v3', PERIOD, NTH, CELL, MARGIN, v['box'], oc, cfg['gates'], cfg['seed'])).encode() + str(geo['land']).encode() + str(geo.get('walls')).encode() + H.tobytes()).hexdigest()[:10]
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache', name, f'rays-{key}.npz')
    if os.path.exists(path):
        z = np.load(path); return {**{k: z[k] for k in KEYS}, 'WX': WX, 'WY': WY, 'shape': (mh, mw), 'x': mx, 'y': my}
    land = H > 0
    lc = np.log(_speed(ndimage.gaussian_filter(np.where(land, 0, -H), 3)))       # ~300 m smoothing: bends, not scatter
    cy, cx = np.gradient(lc, CELL)
    # the map's own coast, walls and closed harbour at the guide's 35 m
    fc = {**cfg, 'box': (X0 - 600, Y0 - 600, X1 + 600, Y1 + 600), 'cell': 35}
    wall, dist, gw, gh = _grid(geo, fc)
    FX0, FY0 = fc['box'][:2]; at = lambda A, o=1: ndimage.map_coordinates(A.astype(np.float32), [(MY - FY0) / 35 - .5, (MX - FX0) / 35 - .5], order=o, mode='nearest')
    dl = at(dist); wet = at(wall) < .5
    th0, F = trace(MX.ravel(), MY.ravel(), wet.ravel(), land, cx, cy, wall > 0, FX0, FY0, 35., WX, WY, float(CELL), NTH)
    # wide mask + speed for the crests; coast = water next to land
    wb = land.copy(); j0, i0 = round((FY0 - WY) / CELL), round((FX0 - WX) / CELL)
    for jj in range(int(gh * 35 / CELL)):
        for ii in range(int(gw * 35 / CELL)):
            c = wall[int(jj * CELL / 35):int((jj + 1) * CELL / 35) + 1, int(ii * CELL / 35):int((ii + 1) * CELL / 35) + 1]
            wb[j0 + jj, i0 + ii] = c.mean() > .35
    coast = ndimage.binary_dilation(wb) & ~wb
    dep = ndimage.gaussian_filter(np.maximum(-H, 0), 2)
    r = {'th0': th0, 'F': F, 'wet': wet, 'dl': dl, 'blk': wb, 'coast': coast,
         'wslow': np.maximum(_speed(dep), .4), 'wslow0': np.maximum(_speed(dep, 3.5), .7)}
    np.savez(path, **r)
    return {**r, 'WX': WX, 'WY': WY, 'shape': (mh, mw), 'x': mx, 'y': my}


def solve(P, v, bear, amp=1.0):
    """(travel time m, height 0..1) on the map's vertices for a swell FROM bear."""
    cfg = v['waves']; mh, mw = P['shape']; wet = P['wet']
    E = field(P['th0'], P['F'], bear).reshape(mh, mw)
    rx, ry = cfg['ref']; ri, rj = np.abs(P['x'] - rx).argmin(), np.abs(P['y'] - ry).argmin()
    Eref = max(E[rj - 3:rj + 4, ri - 3:ri + 4].mean(), .12)                      # the forecast height belongs here; a wind straight
    E = E / Eref                                                               # off the land stays small even there
    E = ndimage.gaussian_filter(np.where(wet, E, 0), 4) / np.maximum(ndimage.gaussian_filter(wet.astype(float), 4), 1e-6)
    a = np.where(wet, amp * np.sqrt(np.clip(E, 0, 1)) * np.minimum(1, .35 + P['dl'] / 500), 0)
    t = crests(P, cfg, bear); ok = t < 1e11
    w = ndimage.gaussian_filter(ok.astype(float), 1.6)                           # soften the line where two fronts meet
    ts = ndimage.gaussian_filter(np.where(ok, t, 0), 1.6) / np.maximum(w, 1e-6)
    ts = ts[tuple(ndimage.distance_transform_edt(~ok, return_distances=False, return_indices=True))]
    Yg, Xg = np.meshgrid((P['y'] - P['WY']) / CELL - .5, (P['x'] - P['WX']) / CELL - .5, indexing='ij')
    t = ndimage.map_coordinates(ts, [Yg, Xg], order=1)
    return t - t.min(), a


def rings(t, wet):
    """Closed crest rings = a lowest or highest point of the travel time out in open water. Must be 0."""
    deep = ndimage.binary_erosion(wet, iterations=9)
    lo = (t == ndimage.minimum_filter(t, 15)) & deep; hi = (t == ndimage.maximum_filter(t, 15)) & deep
    lo[:9] = lo[-9:] = hi[:9] = hi[-9:] = False; lo[:, :9] = lo[:, -9:] = hi[:, :9] = hi[:, -9:] = False
    return int(lo.sum() + hi.sum())


def bake(v, geo, out):
    cfg = v['waves']; P = prepare(v, geo); mh, mw = P['shape']
    slices = []
    for sid, bear in cfg['sectors']:
        tm, am = solve(P, v, bear, cfg['amp'].get(sid, .6))
        enc = np.clip(np.round(tm), 0, 65535).astype(np.uint16)
        rgb = np.zeros((mh, mw, 3), np.uint8)
        rgb[..., 0] = enc >> 8; rgb[..., 1] = enc & 255; rgb[..., 2] = np.clip(np.round(am * 255), 0, 255)
        Image.fromarray(rgb).save(os.path.join(out, f'waves-{sid}.png'), optimize=True)
        slices.append({'id': sid, 'bear': bear, 'label': cfg['labels'][sid]})
        nr = rings(tm, P['wet'])
        pts = {k: am[np.abs(P['y'] - y).argmin(), np.abs(P['x'] - x).argmin()] for k, (x, y) in cfg.get('points', {}).items()}
        print('waves', sid, 'max t', int(tm.max()), 'KB', os.path.getsize(os.path.join(out, f'waves-{sid}.png')) // 1024,
              ' '.join(f'{k} {a:.2f}' for k, a in pts.items()), 'RINGS %d' % nr if nr else '', flush=True)
    return {'grid': [mw, mh], 'length': cfg['length'], 'slices': slices, 'start': cfg['start']}


if __name__ == '__main__':      # python waves.py [weymouth]: the guide's own slices only, no rebuild (presets.py does the 24)
    import json, sys
    from venues import VENUES
    nm = sys.argv[1] if len(sys.argv) > 1 else 'weymouth'; v = VENUES[nm]
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
    s = open(os.path.join(root, v['geo']), encoding='utf8').read()
    bake(v, json.loads(s[s.index('{'):s.rindex('}') + 1]), os.path.join(root, os.path.dirname(v['geo']), '3d'))
