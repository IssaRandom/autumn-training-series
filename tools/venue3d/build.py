"""Bake a venue into a compact heightmap + day/night textures for venue3d.js.

python tools/venue3d/build.py weymouth   (after fetch.py)

Writes autumn-training-series/venues/<venue>/3d/:
  height.png   RG 16-bit heights (R = high byte), v = (h + 60) * 250, h in metres (land +, seabed -)
  day-2048.jpg day-1024.jpg night-2048.jpg night-1024.jpg   baked light, chart-blue palette
  meta.json    box, grid size, labels (with ground heights), light, walls, credits
"""
import glob, json, math, os, re, sys

import numpy as np
import tifffile
from PIL import Image, ImageDraw, ImageFilter
from pyproj import Transformer
from scipy import ndimage

from venues import VENUES

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
M_LAT = 111320.0


def lonlat(v, x, y):
    lon0, lat0 = v['origin']
    return lon0 + x / (M_LAT * math.cos(math.radians(lat0))), lat0 - y / M_LAT


def paths(d):
    """SVG 'M x y x y ... Z' (several M allowed) -> list of (n,2) arrays."""
    out = []
    for part in re.split(r'M', d):
        n = list(map(float, re.findall(r'-?\d+(?:\.\d+)?', part)))
        if len(n) >= 4:
            out.append(np.array(n).reshape(-1, 2))
    return out


def bilinear(img, fx, fy):
    """Sample img (H,W[,C]) at float pixel coords, edge-clamped."""
    h, w = img.shape[:2]
    fx = np.clip(fx, 0, w - 1.001); fy = np.clip(fy, 0, h - 1.001)
    x0 = fx.astype(int); y0 = fy.astype(int); tx = fx - x0; ty = fy - y0
    if img.ndim == 3:
        tx = tx[..., None]; ty = ty[..., None]
    a = img[y0, x0]; b = img[y0, x0 + 1]; c = img[y0 + 1, x0]; d = img[y0 + 1, x0 + 1]
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


def main(name):
    v = VENUES[name]
    cache = os.path.join(HERE, 'cache', name)
    out = os.path.join(ROOT, os.path.dirname(v['geo']), '3d')
    os.makedirs(out, exist_ok=True)
    X0, Y0, X1, Y1 = v['box']
    TW = 2048; TH = int(round(TW * (Y1 - Y0) / (X1 - X0)))          # texture grid (~7.3 m)
    xs = X0 + (np.arange(TW) + .5) * (X1 - X0) / TW
    ys = Y0 + (np.arange(TH) + .5) * (Y1 - Y0) / TH
    GX, GY = np.meshgrid(xs, ys)
    LON, LAT = lonlat(v, GX, GY)

    # ---- land mask from the site's own OSM coastline (crisp, matches the 2D explorer) ----
    s = open(os.path.join(ROOT, v['geo']), encoding='utf8').read()
    geo = json.loads(s[s.index('{'):s.rindex('}') + 1])
    SS = 3
    mimg = Image.new('L', (TW * SS, TH * SS), 0); dr = ImageDraw.Draw(mimg)
    tp = lambda p: [((x - X0) / (X1 - X0) * TW * SS, (y - Y0) / (Y1 - Y0) * TH * SS) for x, y in p]
    for p in paths(geo['land']):
        dr.polygon(tp(p), fill=255)
    for d in geo.get('water', []):
        for p in paths(d):
            dr.polygon(tp(p), fill=0)
    landA = np.asarray(mimg.resize((TW, TH), Image.BOX), dtype=np.float32) / 255   # anti-aliased 0..1
    land = landA > .5

    # ---- land heights: EA LIDAR mosaic (BNG, 10 m) ----
    to_bng = Transformer.from_crs(4326, 27700, always_xy=True)
    E, N = to_bng.transform(LON, LAT)
    e0, n0, e1, n1 = v['bng']
    ea = glob.glob(os.path.join(cache, 'ea', '*.tif'))
    LAND_SRC = 'ea' if ea else 'os50'
    if ea:   # EA LIDAR composite, 10 m tiles named <e>_<n>.tif (south-west corner)
        RES = 10
        mos = np.full(((n1 - n0) // RES, (e1 - e0) // RES), np.nan, np.float32)
        for f in ea:
            te, tn = map(int, os.path.basename(f)[:-4].split('_'))
            a = tifffile.imread(f).astype(np.float32)
            a[(a < -100) | (a > 2000)] = np.nan
            r0 = (n1 - (tn + a.shape[0] * RES)) // RES; c0 = (te - e0) // RES
            mos[r0:r0 + a.shape[0], c0:c0 + a.shape[1]] = a
    else:    # OS Terrain 50 ASCII grids (cache/os/asc/*.asc); missing tiles are open sea
        RES = 50
        e0, n0 = e0 // 10000 * 10000, n0 // 10000 * 10000
        e1, n1 = -(-e1 // 10000) * 10000, -(-n1 // 10000) * 10000
        mos = np.zeros(((n1 - n0) // RES, (e1 - e0) // RES), np.float32)
        for f in glob.glob(os.path.join(HERE, 'cache', 'os', 'asc', '*.asc')):
            hdr = {}
            with open(f) as fh:
                for _ in range(5):
                    k, val = fh.readline().split(); hdr[k.lower()] = float(val)
                a = np.loadtxt(fh, dtype=np.float32)
            te, tn = int(hdr['xllcorner']), int(hdr['yllcorner'])
            if not (e0 <= te < e1 and n0 <= tn < n1):
                continue
            r0 = (n1 - (tn + a.shape[0] * RES)) // RES; c0 = (te - e0) // RES
            mos[r0:r0 + a.shape[0], c0:c0 + a.shape[1]] = a
    miss = np.isnan(mos)
    print('land source', LAND_SRC, 'coverage', round(1 - miss.mean(), 3))
    if miss.any():   # fill holes from the nearest known cell
        idx = ndimage.distance_transform_edt(miss, return_distances=False, return_indices=True)
        mos = mos[tuple(idx)]
    hland = bilinear(mos, (E - e0) / RES - .5, (n1 - N) / RES - .5)

    # ---- depths: EMODnet (lat/lon grid) ----
    with tifffile.TiffFile(os.path.join(cache, 'emodnet.tif')) as t:
        dep = t.asarray().astype(np.float32)
        tags = t.pages[0].tags
        if 'ModelTransformationTag' in tags:
            m = tags['ModelTransformationTag'].value; sc = (m[0], -m[5]); tie = (0, 0, 0, m[3], m[7])
        else:
            sc = tags['ModelPixelScaleTag'].value; tie = tags['ModelTiepointTag'].value
    dep[(dep < -500) | (dep > 500)] = np.nan
    if np.isnan(dep).any():
        idx = ndimage.distance_transform_edt(np.isnan(dep), return_distances=False, return_indices=True)
        dep = dep[tuple(idx)]
    hsea = bilinear(dep, (LON - tie[3]) / sc[0] - .5, (tie[4] - LAT) / sc[1] - .5)
    # coast: seabed rises to ~0 at the shoreline over ~120 m, never above -0.5 m
    px_m = (X1 - X0) / TW
    dist_sea = ndimage.distance_transform_edt(~land) * px_m
    hsea = np.minimum(hsea, -0.5) * np.clip(dist_sea / 120, .08, 1) ** .6
    hsea = ndimage.gaussian_filter(hsea, 5)            # EMODnet is 115 m: soften the blocks
    H = np.where(land, np.maximum(hland, 0.6), np.minimum(hsea, -0.4)).astype(np.float32)

    # ---- heightmap PNG for the mesh ----
    G = v['grid']; GW = G if TW >= TH else int(G * TW / TH); GH = int(round(GW * TH / TW))
    small = np.asarray(Image.fromarray(H).resize((GW, GH), Image.BOX), dtype=np.float32)
    # keep the coast honest after averaging: land cells stay >= 0.3, sea <= -0.3
    lm = np.asarray(Image.fromarray(landA).resize((GW, GH), Image.BILINEAR)) > .5
    small = np.where(lm, np.maximum(small, .3), np.minimum(small, -.3))
    enc = np.clip(np.round((small + 60) * 250), 0, 65535).astype(np.uint16)
    rg = np.zeros((GH, GW, 3), np.uint8); rg[..., 0] = enc >> 8; rg[..., 1] = enc & 255
    Image.fromarray(rg).save(os.path.join(out, 'height.png'), optimize=True)

    # ---- imagery: EOX Sentinel-2 cloudless mosaic (web mercator z13) ----
    tiles = glob.glob(os.path.join(cache, 's2', '13_*.jpg'))
    txs = sorted({int(os.path.basename(f).split('_')[1]) for f in tiles})
    tys = sorted({int(os.path.basename(f).split('_')[2][:-4]) for f in tiles})
    img = np.zeros(((tys[-1] - tys[0] + 1) * 256, (txs[-1] - txs[0] + 1) * 256, 3), np.float32)
    for f in tiles:
        _, tx, ty = os.path.basename(f)[:-4].split('_')
        img[(int(ty) - tys[0]) * 256:(int(ty) - tys[0] + 1) * 256, (int(tx) - txs[0]) * 256:(int(tx) - txs[0] + 1) * 256] = \
            np.asarray(Image.open(f).convert('RGB'), np.float32) / 255
    n = 2 ** 13 * 256
    px = (LON + 180) / 360 * n - txs[0] * 256
    py = (1 - np.arcsinh(np.tan(np.radians(LAT))) / math.pi) / 2 * n - tys[0] * 256
    sat = bilinear(img, px - .5, py - .5)
    lum = sat @ np.array([.3, .59, .11], np.float32)
    chroma = np.abs(sat - lum[..., None]).sum(-1)

    # ---- baked light: hillshade from the NW, land x2.2, seabed x4 ----
    ex = np.where(land, 2.2, 4.0)
    Z = H * ex
    gy, gx = np.gradient(ndimage.gaussian_filter(Z, .8), px_m)
    az, alt = math.radians(315), math.radians(38)
    lx, ly, lz = math.cos(alt) * math.sin(az), -math.cos(alt) * math.cos(az), math.sin(alt)   # y is south
    shade = (-gx * lx - gy * ly + lz) / np.sqrt(gx * gx + gy * gy + 1)
    shade = np.clip(shade / lz, 0, 1.6)

    def mix(a, b, t):
        t = np.asarray(t, np.float32)[..., None] if np.ndim(t) == 2 else t
        return a * (1 - t) + b * t
    C = lambda h: np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)

    # land: chart-blue ramp by height, modulated by the imagery's light/dark detail
    th = np.clip(H / 140, 0, 1)[..., None]
    base = mix(C('#3d5f8f'), C('#9db6d6'), th ** .7)
    detail = np.clip((lum - ndimage.uniform_filter(lum, 25)) * 1.8 + 1, .7, 1.3)[..., None]
    urban = np.clip((lum - .32) * 4, 0, 1) * np.clip(1 - chroma * 5, 0, 1)   # grey + bright = buildings/roads
    landc = base * detail * (.62 + .5 * shade[..., None])
    landc = mix(landc, C('#c9d6e8') * (.7 + .3 * shade[..., None]), urban * .2)
    # sea: depth ramp, 5 m contour hairlines, a light shallow fringe
    d = np.clip(-H, 0, 60)
    sea = mix(C('#2a6fb4'), C('#0a2652'), np.clip(d / 28, 0, 1) ** .75)
    sea = sea * (.85 + .25 * shade[..., None])
    frac = np.abs(((d + 2.5) % 5) - 2.5)
    contour = np.clip(1 - frac / .22, 0, 1) * (d > 2)
    sea = mix(sea, C('#8fb4de'), contour * .12)
    sea = mix(sea, C('#6fa3d8'), np.clip(1 - dist_sea / 45, 0, 1) * .5)
    day = mix(sea, landc, landA)

    # crisp lines: coastline + breakwaters
    lines = Image.new('L', (TW * SS, TH * SS), 0); ld = ImageDraw.Draw(lines)
    for p in paths(geo['land']):
        ld.line(tp(p), fill=150, width=int(1.4 * SS))
    wl = Image.new('L', (TW * SS, TH * SS), 0); wd = ImageDraw.Draw(wl)
    walls = []
    for w in geo.get('walls', []):
        for p in paths(w):
            wd.line(tp(p), fill=255, width=int(3.2 * SS), joint='curve')
            if p.astype(int).tolist() not in walls:
                walls.append(p.astype(int).tolist())
    la = np.asarray(lines.resize((TW, TH), Image.BOX), np.float32)[..., None] / 255
    wa = np.asarray(wl.resize((TW, TH), Image.BOX), np.float32)[..., None] / 255
    day = mix(day, C('#e6eef8'), la * .55)
    day = mix(day, C('#f4f8fd'), wa)

    # night: same world, moonlit navy, warm town lights
    night = day * np.array([.30, .37, .56], np.float32)
    night = mix(night, C('#020b1c'), 0.12)
    rng = np.random.default_rng(7)
    lights = (urban * land * (rng.random(urban.shape) < .07 + .35 * urban)).astype(np.float32)
    glow = ndimage.gaussian_filter(lights, 1.4) * 2.2 + lights * .8
    night = night + np.clip(glow, 0, 1.2)[..., None] * C('#ffc46b') * .9
    night = mix(night, C('#9fb6d6'), wa * .35)

    for nm, arr in (('day', day), ('night', night)):
        im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
        im.save(os.path.join(out, f'{nm}-2048.jpg'), quality=82, optimize=True, progressive=True)
        im.resize((1024, int(TH / 2)), Image.LANCZOS).save(os.path.join(out, f'{nm}-1024.jpg'), quality=82, optimize=True, progressive=True)

    def ground(x, y):
        i = int(np.clip((x - X0) / (X1 - X0) * TW, 0, TW - 1)); j = int(np.clip((y - Y0) / (Y1 - Y0) * TH, 0, TH - 1))
        return round(float(max(H[j, i], 0)), 1)
    meta = {
        'box': v['box'], 'grid': [GW, GH], 'enc': {'offset': 60, 'scale': 250},
        'exaggerate': {'land': 2.2, 'sea': 4.0},
        'labels': [[t, x, y, ground(x, y)] for t, x, y in v['labels']],
        'light': {**v['light'], 'ground': ground(*v['light']['xy'])},
        'walls': walls,
        'credits': ('Heights: Environment Agency LIDAR Composite DTM (OGL v3). ' if LAND_SRC == 'ea' else 'Heights: contains OS data \u00a9 Crown copyright and database right 2026 (OS Terrain 50, OGL v3). ') + 'Depths: EMODnet Bathymetry (CC BY 4.0). '
                   'Imagery: Sentinel-2 cloudless 2016 by EOX IT Services GmbH, contains modified Copernicus Sentinel data (CC BY 4.0). '
                   'Coastline: © OpenStreetMap contributors (ODbL).',
    }
    json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'), separators=(',', ':'))
    for f in sorted(os.listdir(out)):
        print(f, os.path.getsize(os.path.join(out, f)) // 1024, 'KB')
    print('H range', float(H.min()), float(H.max()))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'weymouth')
