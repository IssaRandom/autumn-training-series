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
DAY_SIZES = tuple(int(x) for x in os.environ.get('V3D_DAY', '4096,2048').split(','))
DAY_Q = int(os.environ.get('V3D_Q', '82'))   # 17 Dec night: back to 82 (James: the q88 + two-scale sharpen made no difference)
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


LAND_LOOK = os.environ.get('V3D_LAND', 'clean')   # 'clean' (16 Dec) or 'photo' (the 14-15 Dec per-pixel satellite grade)


def clean_land(g, land, ndimage):
    """16 Dec (James: "the land colours look blotchy, make it cleaner / more real"). The blotches were (1) teal and navy
    greens where the cloud-free mosaic joins scenes or a valley sits in shadow, saturated further by the x1.6 grade, and
    (2) 30-100 m patches of dark / light that swing harder than real fields. Fix, keeping the summer palette:
      - teal pulled back to grass green (blue under green, a touch of red),
      - colour (chroma) from a 3 px (~14 m) blur, so no pixel-to-pixel colour noise; light and shade from the photo,
      - luminance in bands: fine detail (< 2 px: hedges, roads, houses) kept, the 2-20 px patch band at 55%,
      - very dark land patches lifted half way to their surroundings.
    The hillshade and the luminance-only unsharp mask after this are unchanged."""
    W_ = lambda a, s: ndimage.gaussian_filter(a, s)
    Y = np.array([.3, .59, .11], np.float32)
    c = g.copy()
    teal = np.clip((c[..., 2] - c[..., 0]) * 4, 0, 1) * np.clip((c[..., 1] - c[..., 0]) * 4, 0, 1)
    c[..., 2] *= 1 - .45 * teal; c[..., 0] += .05 * teal
    cb = np.stack([W_(c[..., k], 3) for k in range(3)], -1)
    chroma = cb - (cb @ Y)[..., None]
    L = g @ Y
    lo, mid = W_(L, 20), W_(L, 2)
    Lc = lo + .55 * (mid - lo) + (L - mid)
    dark = np.clip((W_(L, 6) - .25) * -8, 0, 1)
    Lc = Lc + dark * (lo - Lc) * .5
    out = np.clip(Lc[..., None] + chroma * 1.08, 0, 1)
    lm = land > 0
    m = lambda x: np.abs(x - W_(x, 20))[lm].mean()
    tl = lambda x: (np.clip((x[..., 2] - x[..., 0]) * 4, 0, 1) * np.clip((x[..., 1] - x[..., 0]) * 4, 0, 1))[lm].mean()
    print(f'clean land: patch-band luminance swing {m(W_(L, 2)):.4f} -> {m(W_(out @ Y, 2)):.4f}, teal share {tl(g):.3f} -> {tl(out):.3f}')
    return out


def main(name):
    v = VENUES[name]
    cache = os.path.join(HERE, 'cache', name)
    out = os.path.join(ROOT, os.path.dirname(v['geo']), '3d')
    os.makedirs(out, exist_ok=True)
    X0, Y0, X1, Y1 = v['box']
    TW = 4096; TH = int(round(TW * (Y1 - Y0) / (X1 - X0)))          # texture grid (~4.6 m)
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
    Z = 14 if glob.glob(os.path.join(cache, 's2', '14_*.jpg')) else 13      # 15 Dec: z14 = ~6 m here (z13 ~12 m), same 2016 layer
    tiles = glob.glob(os.path.join(cache, 's2', f'{Z}_*.jpg'))
    txs = sorted({int(os.path.basename(f).split('_')[1]) for f in tiles})
    tys = sorted({int(os.path.basename(f).split('_')[2][:-4]) for f in tiles})
    img = np.zeros(((tys[-1] - tys[0] + 1) * 256, (txs[-1] - txs[0] + 1) * 256, 3), np.float32)
    for f in tiles:
        _, tx, ty = os.path.basename(f)[:-4].split('_')
        img[(int(ty) - tys[0]) * 256:(int(ty) - tys[0] + 1) * 256, (int(tx) - txs[0]) * 256:(int(tx) - txs[0] + 1) * 256] = \
            np.asarray(Image.open(f).convert('RGB'), np.float32) / 255
    n = 2 ** Z * 256
    px = (LON + 180) / 360 * n - txs[0] * 256
    py = (1 - np.arcsinh(np.tan(np.radians(LAT))) / math.pi) / 2 * n - tys[0] * 256
    # 17 Dec: one swappable picture (satimage.py): cache/<v>/satellite.png + .json corners, any resolution, wins over tiles
    custom = __import__('satimage').load(cache)
    if custom:
        img, cn = custom
        mx = lambda lon: (lon + 180) / 360
        my = lambda lat: (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2
        px = (mx(LON) - mx(cn['west'])) / (mx(cn['east']) - mx(cn['west'])) * img.shape[1]
        py = (my(LAT) - my(cn['north'])) / (my(cn['south']) - my(cn['north'])) * img.shape[0]
        print('imagery: satellite.png', img.shape[1], 'x', img.shape[0], 'px')
    sat = bilinear(img, px - .5, py - .5)
    # 15 Dec: the real chalk figure shows in the satellite photo as a soft pale blur; fill it (plus ~25 m) from the
    # surrounding grass, so only the crisp painted decal (venue3d.js) shows: "painted on, not taken from imagery"
    if v.get('figure'):
        rings = json.load(open(os.path.join(HERE, v['figure'])))
        fm = Image.new('L', (TW, TH), 0); fdr = ImageDraw.Draw(fm)
        fdr.polygon([((x - X0) / (X1 - X0) * TW, (y - Y0) / (Y1 - Y0) * TH) for x, y in rings[0]], fill=255)
        hole = ndimage.binary_dilation(np.asarray(fm) > 0, iterations=int(round(25 / ((X1 - X0) / TW))))
        keep = (~hole).astype(np.float32)
        for _ in range(3):   # normalised blur from outside the hole, applied only inside it
            num = ndimage.gaussian_filter(sat * keep[..., None], (14, 14, 0)); den = ndimage.gaussian_filter(keep, 14)[..., None]
            sat = np.where(hole[..., None], num / np.maximum(den, 1e-4), sat)
            keep = np.maximum(keep, hole.astype(np.float32) * .999)
    lum = sat @ np.array([.3, .59, .11], np.float32)
    chroma = np.abs(sat - lum[..., None]).sum(-1)

    # ---- baked light: hillshade from the NW, land x2.2, seabed x4 ----
    EX_LAND = 5.0                                         # 17 Dec pm: 5x real heights (James; was 2.2 x 1.7 = 3.74); mesh only, the shade below keeps 2.2 so colours stay
    ex = np.where(land, 2.2, 4.0)
    Z = H * ex
    gy, gx = np.gradient(ndimage.gaussian_filter(Z, 1.5 if LAND_SRC == 'ea' else 5), px_m)   # OS 50 m: smooth the terraces
    az, alt = math.radians(315), math.radians(38)
    lx, ly, lz = math.cos(alt) * math.sin(az), -math.cos(alt) * math.cos(az), math.sin(alt)   # y is south
    shade = (-gx * lx - gy * ly + lz) / np.sqrt(gx * gx + gy * gy + 1)
    shade = np.clip(shade / lz, 0, 1.6)

    def mix(a, b, t):
        t = np.asarray(t, np.float32)[..., None] if np.ndim(t) == 2 else t
        return a * (1 - t) + b * t
    C = lambda h: np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)

    # ---- summer colour (14 Dec v2: James wants real satellite colour, vivid, summery) ----
    # land: the Sentinel-2 colour itself, lifted and saturated, greens pushed lush, relief from the hillshade
    g = np.clip(sat * 1.35, 0, 1) ** .8
    gl = (g @ np.array([.3, .59, .11], np.float32))[..., None]
    g = np.clip(gl + (g - gl) * 1.6, 0, 1)
    veg = np.clip((g[..., 1] - g[..., 0]) * 6 + .3, 0, 1) * np.clip((g[..., 1] - g[..., 2]) * 6, 0, 1)
    g = mix(g, g * np.array([.88, 1.07, .7], np.float32) + np.array([.03, .04, 0], np.float32), veg * .6)
    urban = np.clip((lum - .32) * 4, 0, 1) * np.clip(1 - chroma * 5, 0, 1)   # grey + bright = buildings/roads
    g = mix(g, C('#d9cfc0'), urban * .35)                                   # Portland-stone town, warm not grey
    if os.environ.get('V3D_DUMP'):   # tuning aid: the photo grade + masks, so clean_land can be tried on crops in seconds
        np.savez_compressed(os.environ['V3D_DUMP'], g=g, land=land, shade=shade, sat=sat)
    if LAND_LOOK == 'clean':
        g = clean_land(g, land, ndimage)
    # cliffs: steep land pale limestone/chalk; beaches: a sand fringe on the low shore
    slope = np.hypot(*np.gradient(ndimage.gaussian_filter(np.maximum(H, 0), 1.5 if LAND_SRC == 'ea' else 4), px_m))
    dist_land = ndimage.distance_transform_edt(land) * px_m
    cliff = np.clip((slope - .18) * 3, 0, 1) * land * np.clip(1 - dist_land / 180, 0, 1)
    g = mix(g, C('#ece3cf'), cliff * .8)
    beach = land * np.clip(1 - dist_land / 22, 0, 1) * np.clip(1 - (H - 2) / 10, 0, 1) * (1 - cliff)
    g = mix(g, C('#eadcb4'), beach * .85)
    landc = g * (.5 + .6 * shade[..., None])
    # 15 Dec "HD": unsharp mask on luminance only (r 1.6 px, 0.9), so fields, hedges and streets edge up; colours unchanged
    # 17 Dec pm (James: "still blurry"): two-scale unsharp, fine edges + field/hedge-scale contrast (the clean-land grade
    # damps the 2-20 px band, this gives some of it back as crispness). V3D_SHARP="r:amount,..."; "1.6:0.9" = the old one.
    ll = landc @ np.array([.3, .59, .11], np.float32)
    sh = np.zeros_like(ll)
    for rr, amt in (map(float, t.split(':')) for t in os.environ.get('V3D_SHARP', '1.6:0.9').split(',')):
        sh += amt * (ll - ndimage.gaussian_filter(ll, rr))
    landc = np.clip(landc + np.clip(sh, -.25, .25)[..., None], 0, 1)
    # sea: turquoise shallows to deep blue, a little of the imagery's texture, soft 5 m contours
    d = np.clip(-H, 0, 60)
    sea = mix(C('#43d3cf'), C('#1593c9'), np.clip(d / 7, 0, 1) ** .8)
    sea = mix(sea, C('#0b4d9b'), np.clip((d - 7) / 28, 0, 1) ** .8)
    sea = sea * (.88 + .22 * shade[..., None]) * np.clip((lum - ndimage.uniform_filter(lum, 25)) * 1.2 + 1, .9, 1.1)[..., None]
    frac = np.abs(((d + 2.5) % 5) - 2.5)
    contour = np.clip(1 - frac / .22, 0, 1) * (d > 2)
    sea = mix(sea, C('#bfeaf2'), contour * .07)
    sea = mix(sea, C('#bff3ec'), np.clip(1 - dist_sea / 30, 0, 1) * .55)    # surf line
    day = mix(sea, landc, landA)

    # the Osmington White Horse: 15 Dec moved to a painted decal in venue3d.js (meta.figure); bake=True brings it back here
    if v.get('figure') and v.get('bake_figure'):
        rings = json.load(open(os.path.join(HERE, v['figure'])))
        fi = Image.new('L', (TW * SS, TH * SS), 0); fd = ImageDraw.Draw(fi)
        for k, r in enumerate(rings):
            fd.polygon(tp(r), fill=0 if k else 255)
        fa = np.asarray(fi.resize((TW, TH), Image.BOX), np.float32) / 255
        day = mix(day, C('#fbf8ef') * (.82 + .22 * shade[..., None]), fa)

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
    dl = (day @ np.array([.3, .59, .11], np.float32))[..., None]
    night = mix(day, dl, .75) * np.array([.30, .37, .56], np.float32)
    night = mix(night, C('#020b1c'), 0.12)
    rng = np.random.default_rng(7)
    lights = (urban * land * (rng.random(urban.shape) < .07 + .35 * urban)).astype(np.float32)
    glow = ndimage.gaussian_filter(lights, 1.4) * 2.2 + lights * .8
    night = night + np.clip(glow, 0, 1.2)[..., None] * C('#ffc46b') * .9
    night = mix(night, C('#9fb6d6'), wa * .35)

    for f in glob.glob(os.path.join(out, 'day-*.*')) + glob.glob(os.path.join(out, 'night-*.jpg')):
        os.remove(f)
    # day: WebP (15 Dec: ~35% smaller than the jpg at the same look, so the sharper texture costs no extra bytes)
    for nm, arr, sizes, fmt in (('day', day, DAY_SIZES, 'webp'), ('night', night, (2048, 1024), 'jpg')):
        im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
        for w in sizes:
            r = im if w == TW else im.resize((w, int(round(TH * w / TW))), Image.LANCZOS)
            if fmt == 'webp':
                r.save(os.path.join(out, f'{nm}-{w}.webp'), quality=DAY_Q, method=6)
            else:
                r.save(os.path.join(out, f'{nm}-{w}.jpg'), quality=80, optimize=True, progressive=True)

    # ---- swell: the venue guide's own travel-time field per wind slice (waves.py), baked for the 3D wave layer ----
    if v.get('waves'):
        import waves
        meta_waves = waves.bake(v, geo, out)
    else:
        meta_waves = None

    def ground(x, y):
        i = int(np.clip((x - X0) / (X1 - X0) * TW, 0, TW - 1)); j = int(np.clip((y - Y0) / (Y1 - Y0) * TH, 0, TH - 1))
        return round(float(max(H[j, i], 0)), 1)
    meta = {
        'box': v['box'], 'grid': [GW, GH], 'links': v.get('links', []), 'forecast': v.get('forecast'), 'enc': {'offset': 60, 'scale': 250},
        'exaggerate': {'land': EX_LAND, 'sea': 4.0, 'walls': 2.2 * 1.2},   # 17 Dec: walls keep their round-3 height (props.py)
        'labels': [[t, x, y, ground(x, y)] for t, x, y in v['labels']],
        'light': {**v['light'], 'ground': ground(*v['light']['xy'])},
        'walls': walls,
        'figure': json.load(open(os.path.join(HERE, v['figure']))) if v.get('figure') else None,
        'waves': meta_waves,
        'wind': __import__('wind').bake(name) if v.get('waves') else None,   # 15 Dec: wind lines from the guide's own config (wind.py)
        'credits': ('Heights: Environment Agency LIDAR Composite DTM (OGL v3). ' if LAND_SRC == 'ea' else 'Heights: contains OS data \u00a9 Crown copyright and database right 2026 (OS Terrain 50, OGL v3). ') + 'Depths: EMODnet Bathymetry (CC BY 4.0). '
                   'Imagery: Sentinel-2 cloudless 2016 by EOX IT Services GmbH, contains modified Copernicus Sentinel data (CC BY 4.0). '
                   'Coastline: © OpenStreetMap contributors (ODbL).',
    }
    json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'), separators=(',', ':'))
    if meta['wind']:
        __import__('cfd').bake(name, out)   # 16 Dec: basic CFD wind field per slice (cfd.py) -> wind-<SLICE>.png, meta.wind.cfd
    __import__('coast').box(name); __import__('coast').patch_meta(name)   # 21 Dec: exact coastline in height.png's B channel
    if meta['waves']:
        __import__('chop').bake(name)   # 18 Dec round 10: wind-chop fetch map per slice (chop.py) -> chop-<SLICE>.png, meta.chop
    if os.path.exists(os.path.join(cache, 'emodnet-ring.tif')):
        __import__('edge').bake(name)   # 18 Dec edge round: outer ring for ?edge=1 (edge.py) -> ring-*.webp, ring-height.png, meta.edge
    for f in sorted(os.listdir(out)):
        print(f, os.path.getsize(os.path.join(out, f)) // 1024, 'KB')
    print('H range', float(H.min()), float(H.max()))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'weymouth')
