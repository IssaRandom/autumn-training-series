"""Basic CFD wind field for the 3D venue model: a 2D thin-layer (depth-averaged) incompressible flow over the terrain.

python tools/venue3d/cfd.py weymouth          -> venues/<v>/3d/wind-<SLICE>.png per wind slice + meta.wind.cfd (no rebuild)
python tools/venue3d/cfd.py weymouth --bear 225 --report   print the speed-up at named points, write nothing

The model (16 Dec, James: "show compression near the Bill"):
  * The air is a layer between the ground z(x, y) and a flat lid at TOP = 1.2 x the Bill's height (Isle of Portland's
    highest ground, measured from height.png inside VENUES[v]['cfd']['bill_box']). Column depth h = TOP - max(z, 0).
    Ground at or above the lid is solid (h = a tiny floor, so almost no air gets through).
  * Mass conservation in the layer: div(h u) = 0, with an irrotational velocity u = grad(phi) (potential flow):
    div(h grad(phi)) = 0, a 5-point finite-volume Poisson problem, harmonic-mean face conductances.
  * Far field: phi = U . r on the outer edge (uniform breeze of speed 1 from the slice bearing).
  So air squeezed over Portland's high ground speeds up, and most of it is pushed round the island: faster on the
  flanks (with a SW breeze: the Chesil / west side of Portland Harbour, by the north end of the island), slower in
  front and behind. No wake, no friction, no stability: it is "basic CFD", a cheap, honest picture of compression.

Output per slice: wind-<SLICE>.png, RGB 8-bit, R/G = u/v (east/south) as 128 + 50 * component (so +-2.56 x the breeze),
B = 255 * min(speed / 2, 1). Grid = the model box at meta.wind.cfd.cell metres, rows north to south like height.png.
"""
import json, math, os, sys

import numpy as np
from PIL import Image
from scipy import ndimage, sparse
from scipy.sparse.linalg import spsolve

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', '..', 'autumn-training-series')
sys.path.insert(0, HERE)


def heights(out):
    """Real heights (m, land +, seabed -) and the model box from a built venue folder."""
    meta = json.load(open(os.path.join(out, 'meta.json'), encoding='utf-8'))
    a = np.asarray(Image.open(os.path.join(out, 'height.png'))).astype(np.float32)
    enc = meta['enc']
    return (a[..., 0] * 256 + a[..., 1]) / enc['scale'] - enc['offset'], meta


def grid(H, box, cell):
    """Ground height (sea = 0) block-averaged onto a cell-metre grid over the box."""
    X0, Y0, X1, Y1 = box
    gw, gh = round((X1 - X0) / cell), round((Y1 - Y0) / cell)
    z = np.maximum(H, 0)
    zy = np.linspace(0, z.shape[0] - 1, gh); zx = np.linspace(0, z.shape[1] - 1, gw)
    zs = ndimage.gaussian_filter(z, .5 * z.shape[1] / gw)   # anti-alias before sampling
    return ndimage.map_coordinates(zs, np.meshgrid(zy, zx, indexing='ij'), order=1)


def top_of(H, box, bill_box):
    """The lid: 20% above the Bill's height (highest ground inside bill_box)."""
    X0, Y0, X1, Y1 = box; bx0, by0, bx1, by1 = bill_box
    ys = np.linspace(Y0, Y1, H.shape[0]); xs = np.linspace(X0, X1, H.shape[1])
    sel = (ys[:, None] >= by0) & (ys[:, None] <= by1) & (xs[None, :] >= bx0) & (xs[None, :] <= bx1)
    bill = float(H[sel].max())
    return bill, 1.2 * bill


def solve(z, top, bear, cell, floor=.01, pad=30):
    """Thin-layer potential flow. Returns u (east), v (south) in units of the open-sea breeze, and the depth h.
    The terrain is padded by `pad` cells (edge values) so the fixed far-field edge sits away from the coast, then cropped;
    speeds are divided by the median over open sea (> 2 km from land), so 1 = the breeze out at sea."""
    z0 = z
    z = np.pad(z, pad, mode='edge')
    gh, gw = z.shape
    h = np.maximum(top - z, floor * top)          # at or above the lid: solid, a trickle only
    b = math.radians(bear)
    Ux, Uy = -math.sin(b), math.cos(b)           # the way the air moves (bear = where it comes from), y south
    X = (np.arange(gw) + .5) * cell; Y = (np.arange(gh) + .5) * cell
    phi_far = Ux * X[None, :] + Uy * Y[:, None]  # uniform breeze
    n = gw * gh; idx = np.arange(n).reshape(gh, gw)
    edge = np.zeros((gh, gw), bool); edge[0] = edge[-1] = edge[:, 0] = edge[:, -1] = True
    rows, cols, vals = [], [], []
    rhs = np.zeros(n)
    diag = np.zeros((gh, gw))
    # interior faces, harmonic mean of the two columns (a thin column chokes the face)
    for (sl_a, sl_b) in (((slice(None), slice(0, -1)), (slice(None), slice(1, None))),
                         ((slice(0, -1), slice(None)), (slice(1, None), slice(None)))):
        ha, hb = h[sl_a], h[sl_b]
        k = 2 * ha * hb / (ha + hb)
        ia, ib = idx[sl_a].ravel(), idx[sl_b].ravel(); kk = k.ravel()
        rows += [ia, ib]; cols += [ib, ia]; vals += [-kk, -kk]
        np.add.at(diag.ravel(), ia, kk); np.add.at(diag.ravel(), ib, kk)
    A = sparse.coo_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)).tocsr()
    A = A + sparse.diags(diag.ravel())
    # Dirichlet edge: phi = far field
    e = edge.ravel(); pf = phi_far.ravel()
    rhs -= A[:, e] @ pf[e]
    inner = ~e
    Ai = A[inner][:, inner]
    phi = pf.copy()
    phi[inner] = spsolve(Ai.tocsc(), rhs[inner])
    phi = phi.reshape(gh, gw)
    v, u = np.gradient(phi, cell)                # rows = y (south), cols = x (east)
    crop = (slice(pad, -pad), slice(pad, -pad))
    u, v, h = u[crop], v[crop], h[crop]
    sea = z0 <= .5
    ref = np.median(np.hypot(u, v)[sea & (ndimage.distance_transform_edt(sea) * cell > 2000)])
    return u / ref, v / ref, h


def lee(z, bear, cell, reach=30.0, max_dist=5000, depth=.7):
    """17 Dec (James: "exaggerate the really slow bits in the lee of the high land"). Potential flow has no wake, so add
    a simple wind shadow: behind ground that stands dz metres above a cell, upwind at distance x, the wind is cut by
    depth * (1 - x / (reach * dz)) (reach 30: the 100 m grid softens cliffs, so 12 heights barely left the shore), faded in for dz 5..40 m so
    small bumps don't shelter. Returns a speed multiplier (1 = open, 1 - depth = fully sheltered)."""
    b = math.radians(bear)
    Ux, Uy = -math.sin(b), math.cos(b)                       # the way the air moves, y south (rows)
    gh, gw = z.shape
    yy, xx = np.mgrid[0:gh, 0:gw].astype(np.float32)
    zs = np.maximum(z, 0)
    f = np.zeros_like(zs)
    for s in np.arange(cell, max_dist + 1, cell):
        up = ndimage.map_coordinates(zs, [yy - Uy * s / cell, xx - Ux * s / cell], order=1, mode='nearest')
        dz = up - zs
        w = np.clip((dz - 5) / 35, 0, 1)
        f = np.maximum(f, w * np.clip(1 - s / (reach * np.maximum(dz, 1e-3)), 0, 1))
    f = ndimage.gaussian_filter(f, 1.2)                        # soft edges, no grid steps
    return 1 - depth * f


def encode(u, v):
    s = np.hypot(u, v)
    rgb = np.stack([128 + 50 * u, 128 + 50 * v, 255 * np.minimum(s / 2, 1)], -1)
    return np.clip(np.round(rgb), 0, 255).astype(np.uint8)


def sample(field, box, cell, x, y):
    X0, Y0 = box[0], box[1]
    return float(ndimage.map_coordinates(field, [[(y - Y0) / cell - .5], [(x - X0) / cell - .5]], order=1)[0])


def harbour_sides(s, z, box, cell, cfg):
    """Mean speed on the harbour's left side nearest the Bill vs the rest of the harbour (sea cells only)."""
    X0, Y0 = box[0], box[1]
    gh, gw = s.shape
    X = X0 + (np.arange(gw) + .5) * cell; Y = Y0 + (np.arange(gh) + .5) * cell
    hx0, hy0, hx1, hy1 = cfg['harbour']
    sea = z <= .5
    inh = sea & (X[None, :] >= hx0) & (X[None, :] <= hx1) & (Y[:, None] >= hy0) & (Y[:, None] <= hy1)
    lx0, ly0, lx1, ly1 = cfg['harbour_left']
    left = inh & (X[None, :] >= lx0) & (X[None, :] <= lx1) & (Y[:, None] >= ly0) & (Y[:, None] <= ly1)
    return float(s[left].mean()), float(s[inh & ~left].mean()), int(left.sum()), int((inh & ~left).sum())


def bake(name, out=None, report=False, bears=None):
    from venues import VENUES
    cfg = VENUES[name]['cfd']
    out = out or os.path.join(SITE, 'venues', name, '3d')
    H, meta = heights(out)
    box = meta['box']; cell = cfg['cell']
    bill, top = top_of(H, box, cfg['bill_box'])
    z = grid(H, box, cell)
    slices = bears or [(s['id'], s['bear']) for s in meta['wind']['slices']]
    res = {}
    for sid, bear in slices:
        u, v, h = solve(z, top, bear, cell)
        if os.environ.get('V3D_LEE') == '1':                       # 17 Dec night: the wind shadow now lives in the viewer
            sh = lee(z, bear, cell); u, v = u * sh, v * sh         # (venue3d.js buildObs, slider wind.dl), so the png is the
                                                                   # bare flow; V3D_LEE=1 for the old baked shadow
        s = np.hypot(u, v)
        res[sid] = (u, v, s)
        left, rest, nl, nr = harbour_sides(s, z, box, cell, cfg)
        pts = ', '.join(f"{k} {sample(s, box, cell, *p):.2f}" for k, p in cfg['points'].items())
        print(f"{sid:4} from {bear:5.1f} deg  harbour left/Bill side {left:.2f} ({nl} cells)  rest of harbour {rest:.2f} ({nr})  "
              f"max over water {s[z <= .5].max():.2f}  |  {pts}")
        if not report:
            Image.fromarray(encode(u, v)).save(os.path.join(out, f'wind-{sid}.png'), optimize=True)
    gh, gw = z.shape
    info = {'cell': cell, 'grid': [gw, gh], 'top': round(top, 1), 'bill': round(bill, 1), 'enc': {'mid': 128, 'k': 50},
            'model': '2D thin-layer potential flow, lid 1.2 x Bill height (tools/venue3d/cfd.py)'}
    print(f"lid {top:.0f} m = 1.2 x Bill {bill:.0f} m; grid {gw} x {gh} at {cell} m; solid cells (ground >= lid) {(z >= top).sum()}")
    if not report:
        path = os.path.join(out, 'meta.json')
        meta = json.load(open(path, encoding='utf-8'))
        meta['wind']['cfd'] = info
        json.dump(meta, open(path, 'w', encoding='utf-8'), separators=(',', ':'))
    return info, res, z


if __name__ == '__main__':
    args = sys.argv[1:]
    name = next((a for a in args if not a.startswith('--') and not a.replace('.', '').isdigit()), 'weymouth')
    bears = None
    if '--bear' in args:
        b = float(args[args.index('--bear') + 1]); bears = [(f'{b:g}', b)]
    bake(name, report='--report' in args, bears=bears)
