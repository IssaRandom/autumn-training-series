"""Outer ring for the 3D venue (18 Dec, "the world carries on past the box"): a coarse land + sea ring 45 km wide all
round the detailed model, for venue3d.js ?edge=1. See EDGE-RESEARCH.md. Does not touch build.py's own output.

python tools/venue3d/edge.py weymouth [--fetch]     (--fetch: download what is missing first; polite, one at a time)

Warped space: inside the box x is unchanged; outside, r metres past the edge maps to A ln(1 + r / A) (A = 3 km), per
axis. A picture (and a grid) that is regular in warped space is dense at the box edge and coarse far out: ~9 m a pixel
at the seam (4096 px), ~37 m 10 km out, ~140 m 45 km out. venue3d.js uses the same formula (meta.edge.A, .R).
Sources (all already credited in meta.json): OS Terrain 50 land (cache/os/terr50.zip), EMODnet depths (one wider WCS
request -> cache/<v>/emodnet-ring.tif), EOX Sentinel-2 cloudless 2016 tiles z11 / z12 / z13 (cache/<v>/s2ring/).
Writes venues/<v>/3d/: ring-day-<W>.webp (desktop 4096, phone 2048), ring-height.png (RG 16-bit, same encoding as
height.png, warped grid) and patches meta.json 'edge'.
"""
import glob, io, json, math, os, sys, time, urllib.request, zipfile

import numpy as np
import tifffile
from PIL import Image
from pyproj import Transformer
from scipy import ndimage

from venues import VENUES
from build import lonlat, bilinear, clean_land, ROOT

HERE = os.path.dirname(os.path.abspath(__file__))
R = 45000.0          # ring width past the box (metres)
A = 3000.0           # warp scale (metres): density at the seam / (1 + r / A) further out
SIZES = (4096, 2048)
HGRID = 256          # ring-height.png width (~140 m a cell at the seam; the seam itself takes the detailed mesh)
EOX = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'
EMOD = ('https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=2.0.1&request=GetCoverage'
        '&CoverageId=emodnet__mean&subset=Lat({la0},{la1})&subset=Long({lo0},{lo1})&format=image/tiff')
UA = {'User-Agent': 'venue3d-build/1.0 (static site preprocessing)'}
ZOOMS = ((13, 3500), (12, 12000), (11, R + 3000))   # zoom, how far past the box it is fetched (metres)

G = lambda r: A * np.log1p(np.maximum(r, 0) / A)
Gi = lambda g: A * np.expm1(np.maximum(g, 0) / A)


def warp(x, a0, a1):
    return np.where(x < a0, a0 - G(a0 - x), np.where(x > a1, a1 + G(x - a1), x))


def unwarp(w, a0, a1):
    return np.where(w < a0, a0 - Gi(a0 - w), np.where(w > a1, a1 + Gi(w - a1), w))


def tile_of(z, lon, lat):
    n = 2 ** z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


def get(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return
    wait = 20
    for _ in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                data = r.read()
            if data[:3] != b'\xff\xd8\xff' and data[:4] not in (b'II*\x00', b'MM\x00*', b'\x89PNG'):   # open sea = a blank PNG
                raise IOError(data[:120])
            open(path, 'wb').write(data)
            return
        except Exception as e:
            print('retry', os.path.basename(path), str(e)[:80], flush=True)
            time.sleep(wait); wait = min(wait * 2, 240)
    raise SystemExit('gave up on ' + url)


def fetch(name):
    v = VENUES[name]; cache = os.path.join(HERE, 'cache', name)
    X0, Y0, X1, Y1 = v['box']
    lo0, la0 = lonlat(v, X0 - R - 3000, Y1 + R + 3000); lo1, la1 = lonlat(v, X1 + R + 3000, Y0 - R - 3000)
    get(EMOD.format(la0=la0, la1=la1, lo0=lo0, lo1=lo1), os.path.join(cache, 'emodnet-ring.tif'))
    os.makedirs(os.path.join(cache, 's2ring'), exist_ok=True)
    for z, m in ZOOMS:
        a = lonlat(v, X0 - m, Y1 + m); b = lonlat(v, X1 + m, Y0 - m)
        x0, y0 = tile_of(z, a[0], b[1]); x1, y1 = tile_of(z, b[0], a[1])
        n = 0
        for ty in range(y0, y1 + 1):
            for tx in range(x0, x1 + 1):
                old = os.path.join(cache, 's2', f'{z}_{tx}_{ty}.jpg')
                p = os.path.join(cache, 's2ring', f'{z}_{tx}_{ty}.jpg')
                if os.path.exists(old) and not os.path.exists(p):
                    open(p, 'wb').write(open(old, 'rb').read())
                get(EOX.format(z=z, x=tx, y=ty), p); n += 1
        print('z', z, n, 'tiles', flush=True)
    # OS Terrain 50: unzip every 10 km tile the ring touches into cache/os/asc (build.py filters by its own box)
    to_bng = Transformer.from_crs(4326, 27700, always_xy=True)
    e0, n0 = to_bng.transform(lo0, la0); e1, n1 = to_bng.transform(lo1, la1)
    out = os.path.join(HERE, 'cache', 'os', 'asc'); os.makedirs(out, exist_ok=True)
    zz = zipfile.ZipFile(os.path.join(HERE, 'cache', 'os', 'terr50.zip'))
    names = {os.path.basename(k).split('_')[0].upper(): k for k in zz.namelist() if k.endswith('.zip')}
    for e in range(int(e0) // 10000 * 10000, int(e1) + 1, 10000):
        for nn in range(max(int(n0), 0) // 10000 * 10000, int(n1) + 1, 10000):
            sq =bng_letters(e, nn) + f'{(e % 100000) // 10000}{(nn % 100000) // 10000}'
            dst = os.path.join(out, sq + '.asc')
            if os.path.exists(dst) or sq not in names:
                continue
            inner = zipfile.ZipFile(io.BytesIO(zz.read(names[sq])))
            asc = [k for k in inner.namelist() if k.lower().endswith('.asc')][0]
            open(dst, 'wb').write(inner.read(asc))
            print('os', sq, flush=True)


def bng_letters(e, n):
    L = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'
    e100, n100 = e // 100000, n // 100000
    l1 = (19 - n100) - (19 - n100) % 5 + (e100 + 10) // 5
    l2 = (19 - n100) * 5 % 25 + e100 % 5
    return L[l1] + L[l2]


def mosaic(cache, z):
    tiles = glob.glob(os.path.join(cache, 's2ring', f'{z}_*.jpg'))
    txs = sorted({int(os.path.basename(f).split('_')[1]) for f in tiles})
    tys = sorted({int(os.path.basename(f).split('_')[2][:-4]) for f in tiles})
    img = np.zeros(((tys[-1] - tys[0] + 1) * 256, (txs[-1] - txs[0] + 1) * 256, 3), np.float32)
    for f in tiles:
        _, tx, ty = os.path.basename(f)[:-4].split('_')
        img[(int(ty) - tys[0]) * 256:(int(ty) - tys[0] + 1) * 256, (int(tx) - txs[0]) * 256:(int(tx) - txs[0] + 1) * 256] = \
            np.asarray(Image.open(f).convert('RGB'), np.float32) / 255
    return img, txs[0], tys[0]


def os_mosaic(e0, n0, e1, n1):
    RES = 50
    e0, n0 = int(e0) // 10000 * 10000, max(int(n0), 0) // 10000 * 10000
    e1, n1 = -(-int(e1) // 10000) * 10000, -(-int(n1) // 10000) * 10000
    mos = np.zeros(((n1 - n0) // RES, (e1 - e0) // RES), np.float32)
    for f in glob.glob(os.path.join(HERE, 'cache', 'os', 'asc', '*.asc')):
        hdr = {}
        with open(f) as fh:
            for _ in range(5):
                k, val = fh.readline().split(); hdr[k.lower()] = float(val)
            te, tn = int(hdr['xllcorner']), int(hdr['yllcorner'])
            if not (e0 <= te < e1 and n0 <= tn < n1):
                continue
            a = np.loadtxt(fh, dtype=np.float32)
        r0 = (n1 - (tn + a.shape[0] * RES)) // RES; c0 = (te - e0) // RES
        mos[r0:r0 + a.shape[0], c0:c0 + a.shape[1]] = a
    return mos, e0, n1, RES


def bake(name):
    v = VENUES[name]; cache = os.path.join(HERE, 'cache', name)
    out = os.path.join(ROOT, os.path.dirname(v['geo']), '3d')
    X0, Y0, X1, Y1 = v['box']
    wx0, wx1, wy0, wy1 = X0 - float(G(R)), X1 + float(G(R)), Y0 - float(G(R)), Y1 + float(G(R))
    TW = SIZES[0]; TH = int(round(TW * (wy1 - wy0) / (wx1 - wx0)))
    wxs = wx0 + (np.arange(TW) + .5) * (wx1 - wx0) / TW
    wys = wy0 + (np.arange(TH) + .5) * (wy1 - wy0) / TH
    xs, ys = unwarp(wxs, X0, X1), unwarp(wys, Y0, Y1)
    mx = np.gradient(xs) * np.ones((TH, 1)); my = (np.gradient(ys) * np.ones((TW, 1))).T    # metres per pixel, per axis
    GX, GY = np.meshgrid(xs, ys)
    LON, LAT = lonlat(v, GX, GY)
    print('ring texture', TW, 'x', TH, 'seam m/px', round(float(mx.min()), 1), 'far', round(float(mx.max()), 1), flush=True)

    # heights: OS Terrain 50 on land, EMODnet at sea
    to_bng = Transformer.from_crs(4326, 27700, always_xy=True)
    E, N = to_bng.transform(LON, LAT)
    mos, e0, n1, RES = os_mosaic(E.min() - 100, N.min() - 100, E.max() + 100, N.max() + 100)
    hland = bilinear(mos, (E - e0) / RES - .5, (n1 - N) / RES - .5)
    with tifffile.TiffFile(os.path.join(cache, 'emodnet-ring.tif')) as t:
        dep = t.asarray().astype(np.float32); tags = t.pages[0].tags
        if 'ModelTransformationTag' in tags:
            m = tags['ModelTransformationTag'].value; sc = (m[0], -m[5]); tie = (0, 0, 0, m[3], m[7])
        else:
            sc = tags['ModelPixelScaleTag'].value; tie = tags['ModelTiepointTag'].value
    dep[(dep < -500) | (dep > 500)] = np.nan
    if np.isnan(dep).any():
        idx = ndimage.distance_transform_edt(np.isnan(dep), return_distances=False, return_indices=True); dep = dep[tuple(idx)]
    hsea = bilinear(dep, (LON - tie[3]) / sc[0] - .5, (tie[4] - LAT) / sc[1] - .5)
    land = hland > .3
    landA = np.clip(ndimage.gaussian_filter(land.astype(np.float32), 1.0), 0, 1)
    # coast: seabed rises to 0 at the shore over ~300 m (in real metres, so the pixel size counts)
    dist_sea = ndimage.distance_transform_edt(~land) * np.minimum(mx, my)
    hsea = np.minimum(hsea, -0.5) * np.clip(dist_sea / 300, .08, 1) ** .6
    H = np.where(land, np.maximum(hland, .6), np.minimum(hsea, -.4)).astype(np.float32)

    # imagery: finest zoom that covers each pixel and is sharp enough to matter there
    sat = np.zeros((TH, TW, 3), np.float32); have = np.zeros((TH, TW), bool); texel = np.maximum(mx, my)
    for z, lim in ((13, 18), (12, 40), (11, 1e9)):
        img, tx0, ty0 = mosaic(cache, z)
        n = 2 ** z * 256
        px = (LON + 180) / 360 * n - tx0 * 256
        py = (1 - np.arcsinh(np.tan(np.radians(LAT))) / math.pi) / 2 * n - ty0 * 256
        inside = (px > 1) & (py > 1) & (px < img.shape[1] - 2) & (py < img.shape[0] - 2) & (texel < lim) & ~have
        sat[inside] = bilinear(img, px[inside] - .5, py[inside] - .5)
        have |= inside
        print('zoom', z, 'pixels', int(inside.sum()), flush=True)
    lum = sat @ np.array([.3, .59, .11], np.float32)
    chroma = np.abs(sat - lum[..., None]).sum(-1)

    # the same summer grade as build.py (land), hillshade from the NW (land x2.2, seabed x4)
    def mix(a, b, t):
        t = np.asarray(t, np.float32)[..., None] if np.ndim(t) == 2 else t
        return a * (1 - t) + b * t
    C = lambda h: np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)
    Z = ndimage.gaussian_filter(H * np.where(land, 2.2, 4.0), 2)
    gy, gx = np.gradient(Z); gx /= mx; gy /= my
    az, alt = math.radians(315), math.radians(38)
    lx, ly, lz = math.cos(alt) * math.sin(az), -math.cos(alt) * math.cos(az), math.sin(alt)
    shade = np.clip((-gx * lx - gy * ly + lz) / np.sqrt(gx * gx + gy * gy + 1) / lz, 0, 1.6)
    g = np.clip(sat * 1.35, 0, 1) ** .8
    gl = (g @ np.array([.3, .59, .11], np.float32))[..., None]
    g = np.clip(gl + (g - gl) * 1.6, 0, 1)
    veg = np.clip((g[..., 1] - g[..., 0]) * 6 + .3, 0, 1) * np.clip((g[..., 1] - g[..., 2]) * 6, 0, 1)
    g = mix(g, g * np.array([.88, 1.07, .7], np.float32) + np.array([.03, .04, 0], np.float32), veg * .6)
    urban = np.clip((lum - .32) * 4, 0, 1) * np.clip(1 - chroma * 5, 0, 1)
    g = mix(g, C('#d9cfc0'), urban * .35)
    g = clean_land(g, land, ndimage)
    landc = g * (.5 + .6 * shade[..., None])
    d = np.clip(-H, 0, 60)
    sea = mix(C('#43d3cf'), C('#1593c9'), np.clip(d / 7, 0, 1) ** .8)
    sea = mix(sea, C('#0b4d9b'), np.clip((d - 7) / 28, 0, 1) ** .8)
    sea = sea * (.88 + .22 * shade[..., None])
    sea = mix(sea, C('#bff3ec'), np.clip(1 - dist_sea / 30, 0, 1) * .55)
    day = mix(sea, landc, landA)

    # match the real day texture on a strip just inside the box (200..1500 m in), land and sea apart, so the seam
    # shows no colour step: per channel, mean and spread of the ring = those of the model's own texture there
    inner = np.asarray(Image.open(os.path.join(out, 'day-2048.webp')).convert('RGB'), np.float32) / 255
    ih, iw = inner.shape[:2]
    inb = (GX > X0) & (GX < X1) & (GY > Y0) & (GY < Y1)
    din = np.minimum.reduce([GX - X0, X1 - GX, GY - Y0, Y1 - GY])
    strip = inb & (din > 200) & (din < 1500)
    ref = bilinear(inner, (GX[strip] - X0) / (X1 - X0) * iw - .5, (GY[strip] - Y0) / (Y1 - Y0) * ih - .5)
    for cls, m_ in (('land', landA > .9), ('sea', landA < .1)):
        sel = m_[strip]
        if sel.sum() < 500:
            continue
        a, b = day[strip][sel], ref[sel]
        gain = b.std(0) / np.maximum(a.std(0), 1e-3); gain = np.clip(gain, .6, 1.6)
        off = b.mean(0) - a.mean(0) * gain
        w = (landA if cls == 'land' else 1 - landA)[..., None]
        day = day * (1 - w) + np.clip(day * gain + off, 0, 1) * w
        print('match', cls, 'gain', gain.round(3), 'offset', off.round(3), flush=True)
    # inside the box (never drawn, only filtered into the seam): blur, so it compresses to nothing
    deep = inb & (din > 1200)
    if deep.any():
        blur = np.stack([ndimage.gaussian_filter(day[..., k], 25) for k in range(3)], -1)
        day[deep] = blur[deep]

    for f in glob.glob(os.path.join(out, 'ring-day-*.webp')):
        os.remove(f)
    im = Image.fromarray((np.clip(day, 0, 1) * 255).astype(np.uint8))
    for w in SIZES:
        r = im if w == TW else im.resize((w, int(round(TH * w / TW))), Image.LANCZOS)
        r.save(os.path.join(out, f'ring-day-{w}.webp'), quality=78, method=6)
    # heights on a coarse warped grid (cell centres -> corners: the JS samples it bilinear by warped position)
    HH = int(round(HGRID * TH / TW))
    small = np.asarray(Image.fromarray(H).resize((HGRID, HH), Image.BOX), np.float32)
    lm = np.asarray(Image.fromarray(landA).resize((HGRID, HH), Image.BILINEAR)) > .5
    small = np.where(lm, np.maximum(small, .3), np.minimum(small, -.3))
    enc = np.clip(np.round((small + 60) * 250), 0, 65535).astype(np.uint16)
    rg = np.zeros((HH, HGRID, 3), np.uint8); rg[..., 0] = enc >> 8; rg[..., 1] = enc & 255
    Image.fromarray(rg).save(os.path.join(out, 'ring-height.png'), optimize=True)

    path = os.path.join(out, 'meta.json'); meta = json.load(open(path, encoding='utf-8'))
    meta['edge'] = {'R': R, 'A': A, 'wbox': [wx0, wy0, wx1, wy1], 'tex': list(SIZES), 'hgrid': [HGRID, HH]}
    json.dump(meta, open(path, 'w', encoding='utf-8'), separators=(',', ':'))
    for f in ('ring-height.png',) + tuple(f'ring-day-{w}.webp' for w in SIZES):
        print(f, os.path.getsize(os.path.join(out, f)) // 1024, 'KB')


if __name__ == '__main__':
    nm = next((a for a in sys.argv[1:] if not a.startswith('--')), 'weymouth')
    if '--fetch' in sys.argv:
        fetch(nm)
    bake(nm)
    __import__('coast').ring(nm); __import__('coast').patch_meta(nm)   # exact coastline in ring-height.png's B channel
