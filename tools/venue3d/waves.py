"""Swell field for the 3D wave layer: a straight port of the venue guide's explorer.js waveFx.solve(), so the 3D
crests bend round Portland Bill and the harbour wall exactly like the guide's 2D swell.

Per wind slice it solves a travel-time grid (Dijkstra, 16 neighbours, slower near the shore, land + walls + harbour
gates blocked, the enclosed harbour blocked) and the amplitude (weaker where the swell bent round something, and close
to the shore). Then it resamples both onto the 3D model's box and writes:

  waves-<SLICE>.png   RGB 8-bit: R,G = travel time in metres (16-bit, R high byte), B = amplitude 0..255
                      (grid = the model box at meta.waves.cell metres; land / behind the gates = amplitude 0)

Config: VENUES[...]['waves'] copies the guide's VENUE_EXPLORER waveBox / waveCell / waveLength / waveAmp / gates /
sectors and the harbour seed. Keep them in step with venues/<venue>/index.html if the guide changes.
"""
import heapq, math, os

import numpy as np
from PIL import Image, ImageDraw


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
    INF = 1e9; dist = np.where(land > 0, 0.0, INF)
    D1, D2 = C, C * 1.414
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
    return wall, dist, gw, gh


OFF = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1),
       (2, 1), (2, -1), (-2, 1), (-2, -1), (1, 2), (1, -2), (-1, 2), (-1, -2)]


def solve(wall, dist, gw, gh, C, bear, A0):
    """explorer.js solve(d): travel time t (metres of straight travel) and amplitude a, row-major (gh, gw)."""
    b = math.radians(bear); kx, ky = -math.sin(b), math.cos(b)   # direction the swell travels (y south)
    blk = wall.ravel(); dl = dist.ravel(); n = gw * gh
    speed = .4 + .6 * np.minimum(1, dl / 1400)
    t = np.full(n, np.inf); done = np.zeros(n, bool)
    xs, ys = np.meshgrid(np.arange(gw), np.arange(gh))
    proj = ((xs * kx + ys * ky) * C).ravel(); pmin = proj.min()
    h = []
    def seed(x, y):
        i = y * gw + x
        if blk[i]: return
        v = proj[i] - pmin
        if v < t[i]: t[i] = v; heapq.heappush(h, (v, i))
    if kx > .05: [seed(0, y) for y in range(gh)]
    if kx < -.05: [seed(gw - 1, y) for y in range(gh)]
    if ky > .05: [seed(x, 0) for x in range(gw)]
    if ky < -.05: [seed(x, gh - 1) for x in range(gw)]
    steps = [(dx, dy, math.hypot(dx, dy) * C * 2) for dx, dy in OFF]
    while h:
        v, i = heapq.heappop(h)
        if done[i]: continue
        done[i] = True
        x, y = i % gw, i // gw; si = speed[i]
        for dx, dy, L in steps:
            nx, ny = x + dx, y + dy
            if nx < 0 or ny < 0 or nx >= gw or ny >= gh: continue
            j = ny * gw + nx
            if blk[j] or done[j]: continue
            if abs(dx) + abs(dy) == 3:   # knight move: both cells it brushes must be water
                ax = x + (int(math.copysign(1, dx)) if abs(dx) == 2 else 0)
                ay = y + (int(math.copysign(1, dy)) if abs(dy) == 2 else 0)
                if blk[ay * gw + ax] or blk[(y + int(math.copysign(1, dy))) * gw + x + int(math.copysign(1, dx))]: continue
            nv = v + L / (si + speed[j])
            if nv < t[j]: t[j] = nv; heapq.heappush(h, (nv, j))
    straight = proj - pmin
    bend = np.maximum(0, t - straight)
    a = A0 * np.maximum(.3, 1 - bend / 7000) * np.minimum(1, .35 + dl / 500)
    a[(blk > 0) | ~np.isfinite(t)] = 0
    return t.reshape(gh, gw), a.reshape(gh, gw)


def bake(v, geo, out):
    cfg = v['waves']; C = cfg['cell']
    wall, dist, gw, gh = _grid(geo, cfg)
    WX0, WY0 = cfg['box'][:2]
    X0, Y0, X1, Y1 = v['box']
    oc = cfg.get('out_cell', C)
    mw, mh = round((X1 - X0) / oc) + 1, round((Y1 - Y0) / oc) + 1     # vertices on the model box (corner to corner)
    mx = X0 + np.arange(mw) * (X1 - X0) / (mw - 1); my = Y0 + np.arange(mh) * (Y1 - Y0) / (mh - 1)
    MX, MY = np.meshgrid(mx, my)
    fx = (MX - WX0) / C - .5; fy = (MY - WY0) / C - .5
    slices = []
    for sid, bear in cfg['sectors']:
        t, a = solve(wall, dist, gw, gh, C, bear, cfg['amp'].get(sid, .6))
        # smooth the travel time over water only (the 16-neighbour grid leaves straight kinks in the crests);
        # the guide draws at 70 m cells where they barely show, the 3D view zooms in so they would
        from scipy import ndimage
        wet = np.isfinite(t) & (wall == 0)
        w = ndimage.gaussian_filter(wet.astype(np.float64), cfg.get('smooth', 2.5))
        ts = ndimage.gaussian_filter(np.where(wet, t, 0), cfg.get('smooth', 2.5)) / np.maximum(w, 1e-6)
        t = np.where(wet, ts, np.inf)
        # fill unreachable cells from the nearest reached one, so bilinear sampling never meets inf
        bad = ~np.isfinite(t)
        if bad.any():
            idx = ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True)
            t = t[tuple(idx)]
        def bil(img):
            x = np.clip(fx, 0, gw - 1.001); y = np.clip(fy, 0, gh - 1.001); x0 = x.astype(int); y0 = y.astype(int); tx = x - x0; ty = y - y0
            return (img[y0, x0] * (1 - tx) + img[y0, x0 + 1] * tx) * (1 - ty) + (img[y0 + 1, x0] * (1 - tx) + img[y0 + 1, x0 + 1] * tx) * ty
        tm = bil(t); am = bil(a)
        tm -= tm.min()
        enc = np.clip(np.round(tm), 0, 65535).astype(np.uint16)
        rgb = np.zeros((mh, mw, 3), np.uint8)
        rgb[..., 0] = enc >> 8; rgb[..., 1] = enc & 255; rgb[..., 2] = np.clip(np.round(am * 255), 0, 255)
        Image.fromarray(rgb).save(os.path.join(out, f'waves-{sid}.png'), optimize=True)
        slices.append({'id': sid, 'bear': bear, 'label': cfg['labels'][sid]})
        print('waves', sid, 'max t', int(tm.max()), 'KB', os.path.getsize(os.path.join(out, f'waves-{sid}.png')) // 1024, flush=True)
    return {'grid': [mw, mh], 'length': cfg['length'], 'slices': slices, 'start': cfg['start']}
