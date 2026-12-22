"""guide-lights.webp: where the street lamps are, in the frame of guide-top-2200.webp, for the night of "First light".
R = the lamps, G = the glow over each town, B = lamp colour (warm sodium .. white LED), from OpenStreetMap streets (lights_fetch.py).
Lamps along town and village streets; main roads only where OSM says lit or a town street is close by."""
import json, os, sys, numpy as np
from PIL import Image
from scipy import ndimage as N
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); D = os.path.join(HERE, '../../../autumn-training-series/venues/weymouth/3d/')
W, H = 2200, 1000; rg = np.random.default_rng(7)
P = np.array([[a, b, c, d] for a, b, c, d, _ in json.load(open(os.path.join(HERE, 'hom.json')))]); keep = np.ones(len(P), bool)
for _ in range(4):
    A = []
    for x, y, u, v in P[keep] * [1e-4, 1e-4, 1e-3, 1e-3]: A += [[x, y, 1, 0, 0, 0, -u * x, -u * y, -u], [0, 0, 0, x, y, 1, -v * x, -v * y, -v]]
    M = np.linalg.svd(np.array(A))[2][-1].reshape(3, 3); q = np.c_[P[:, :2] / 1e4, np.ones(len(P))] @ M.T; e = np.hypot(*(q[:, :2] / q[:, 2:] * 1000 - P[:, 2:]).T); keep = e <= np.percentile(e, 70)
R = 6371008.8; m = lambda lo, la: ((lo + 2.44) * np.pi / 180 * R * np.cos(np.radians(50.585)), -(la - 50.585) * np.pi / 180 * R)
def px(p): q = np.c_[p / 1e4, np.ones(len(p))] @ M.T; return q[:, :2] / q[:, 2:] * 1000
E = json.load(open(os.path.join(HERE, '../cache/osm-lights.json'), encoding='utf-8'))['elements']
def walk(g, step):
    p = np.array([m(a['lon'], a['lat']) for a in g]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    if s[-1] < 5: return p[:1]
    t = np.arange(rg.uniform(0, step), s[-1], step); return np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])]
town, main = [], []
for w in E:
    T = w.get('tags', {}); h = T.get('highway')
    if not h or T.get('lit') == 'no': continue
    if h in ('residential', 'living_street', 'pedestrian'): town.append(walk(w['geometry'], 80))
    else: main.append((walk(w['geometry'], 75), T.get('lit') == 'yes'))
town = np.concatenate(town); tr = cKDTree(town)
near = np.array([len(x) for x in tr.query_ball_point(town, 220)]); town = town[near >= 5]; near = near[near >= 5]     # a lone lane in a hamlet has no street lamps
ms = [p[lit | (tr.query(p)[0] < 90)] for p, lit in main]; mp = np.concatenate([p for p in ms if len(p)]); print('lamps', len(town), '+ main roads', len(mp))
from matplotlib.path import Path
wk = []                                                                       # ports, quays, shops, works: a thin scatter of white floodlights
for w in E:
    if w.get('tags', {}).get('landuse') in ('industrial', 'commercial', 'retail') and w.get('geometry'):
        g = np.array([m(a['lon'], a['lat']) for a in w['geometry']]); lo, hi = g.min(0), g.max(0); n = int(np.prod(hi - lo) / 60 ** 2) + 1; c = rg.uniform(lo, hi, (min(n, 4000), 2)); c = c[Path(g).contains_points(c)]
        if len(c): wk.append(c[tr.query(c)[0] < 1500])
wk = np.concatenate(wk); print('working areas', len(wk)); mp = np.concatenate([mp, wk])
L = np.concatenate([town, mp]) + rg.normal(0, 5, (len(town) + len(mp), 2)); b = np.r_[.12 + .88 * rg.random(len(town)) ** 4, .22 + .78 * rg.random(len(mp)) ** 2.5]; warm = np.r_[(rg.random(len(town)) < .7), rg.random(len(mp)) < .35] * 1.
q = px(L); ok = (q[:, 0] > 1) & (q[:, 0] < W - 2) & (q[:, 1] > 1) & (q[:, 1] < H - 2); q, b, warm = q[ok], b[ok], warm[ok]
def splat(v):
    o = np.zeros((H, W)); x, y = q[:, 0] - .5, q[:, 1] - .5; i, j = np.floor(x).astype(int), np.floor(y).astype(int); a, c = x - i, y - j
    for di, dj, w in ((0, 0, (1 - a) * (1 - c)), (1, 0, a * (1 - c)), (0, 1, (1 - a) * c), (1, 1, a * c)): np.add.at(o, (j + dj, i + di), v * w)
    return o
S = splat(b); hot = splat(b * (rg.random(len(b)) < .05) * 3); core = 1 - np.exp(-3.0 * N.gaussian_filter(S, .55) - 5.5 * N.gaussian_filter(hot, .95));   # a few bright ones carry the sparkle
glow = N.gaussian_filter(S, 4) * 1.1 + N.gaussian_filter(S, 17) * 2.2; glow = 1 - np.exp(-3.4 * glow)
col = N.gaussian_filter(splat(b * warm), 1.6) / (N.gaussian_filter(S, 1.6) + 1e-4)
O = np.clip(np.stack([core, glow, col * (core > .02)], -1) * 255, 0, 255).astype('uint8'); O[..., 0] = O[..., 0] // 8 * 8; O[..., 1] = O[..., 1] // 4 * 4; O[..., 2] = O[..., 2] // 64 * 64; f = D + 'guide-lights.webp'; Image.fromarray(O[..., :]).save(f, lossless=True, quality=100, method=6)
print(os.path.getsize(f) // 1024, 'KB')
if len(sys.argv) > 1:
    t = np.asarray(Image.open(D + 'guide-top-2200.webp').convert('RGB')).astype(float); k = np.asarray(Image.open(f))[..., :1] / 255.; Image.fromarray(np.clip(t * .8 * (1 - k) + k * [255, 60, 200], 0, 255).astype('uint8')).crop((950, 250, 2050, 1000)).save(sys.argv[1])
