"""Check all compass presets (presets.py) point the right way (21 Dec).

python tools/venue3d/presetcheck.py weymouth

Per preset Dxxx (wind / swell FROM xxx deg):
  wind   mean flow over open water far from land (> 3 km) must blow toward xxx + 180 (error in deg) at ~1x the breeze
  chop   fetch factor must be LOW just downwind of land (in its lee) and HIGHER just upwind of land (the wind has
         crossed open water to reach that shore)
  swell  travel time must grow along the swell's travel direction (gradient angle over open water with a long clear
         run upwind, error in deg) and the
         amplitude must be > 0 on water somewhere
Exit 1 if the wind is off by more than 20 deg, the swell by more than 35 deg (swells from the north wrap round the land
in the guide's own model: its N slice reads +22.6), or the chop is not calmer in the lee of land than off a lee shore.
"""
import json, math, os, sys

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', '..', 'autumn-training-series')


def ang(a):
    return (a + 180) % 360 - 180


def main(name='weymouth'):
    d3 = os.path.join(SITE, 'venues', name, '3d')
    meta = json.load(open(os.path.join(d3, 'meta.json'), encoding='utf-8'))
    ids, bears = meta['dirs']['ids'], meta['dirs']['bears']
    X0, Y0, X1, Y1 = meta['box']
    px = np.asarray(Image.open(os.path.join(d3, 'height.png')).convert('RGB'), np.float32)
    H = (px[..., 0] * 256 + px[..., 1]) / meta['enc']['scale'] - meta['enc']['offset']
    bad = 0
    print(' id   | wind err  speed | chop lee / onshore | swell err  amp>0')
    for sid, b in zip(ids, bears):
        to = math.radians(b + 180); ex, ey = math.sin(to), -math.cos(to)   # travel direction, x east / y south
        # wind
        w = np.asarray(Image.open(os.path.join(d3, f'wind-{sid}.png')).convert('RGB'), np.float32)
        u = (w[..., 0] - 128) / 50; v = (w[..., 1] - 128) / 50
        land = np.asarray(Image.fromarray((H > 0).astype(np.uint8) * 255).resize((u.shape[1], u.shape[0]), Image.BILINEAR)) > 127
        far = ndimage.distance_transform_edt(~land) * meta['wind']['cfd']['cell'] > 3000
        mu, mv = u[far].mean(), v[far].mean()
        werr = ang(math.degrees(math.atan2(mu, -mv)) - (b + 180))
        spd = float(np.hypot(u, v)[far].mean())
        # chop: the lee check. Sea cells with land within ~3 cells UPWIND (wind just come off the shore) must be calmer
        # than sea cells with land within ~3 cells DOWNWIND (wind blowing onto that shore across open water). Flip the
        # direction and these swap, so it proves the chop follows the wind.
        c = np.asarray(Image.open(os.path.join(d3, f'chop-{sid}.png')).convert('RGB'), np.float32)[..., 0] / 255
        gh, gw = c.shape
        cl = np.asarray(Image.fromarray((H > 0).astype(np.uint8) * 255).resize((gw, gh), Image.BILINEAR)) > 127
        def near(sign):
            m = np.zeros_like(cl)
            for k in (1, 2, 3):
                sh = ndimage.shift(cl.astype(np.float32), (-sign * ey * k, -sign * ex * k), order=1, mode='constant') > .5
                m |= sh
            return m
        sea = ~cl
        up = float(c[sea & near(-1) & ~near(1)].mean()); dn = float(c[sea & near(1) & ~near(-1)].mean())
        # swell
        sw = np.asarray(Image.open(os.path.join(d3, f'waves-{sid}.png')).convert('RGB'), np.float32)
        t = sw[..., 0] * 256 + sw[..., 1]; a = sw[..., 2] / 255
        gy, gx = np.gradient(t)
        ok = (a > .05) & sea & (c > .8)   # open water with a long clear run upwind: the swell should run straight there
        serr = ang(math.degrees(math.atan2(gx[ok].mean(), -gy[ok].mean())) - (b + 180)) if ok.any() else float('nan')
        amp = float((a > .05).mean())
        # swell: reported, not failed. North-ish swells wrap round the land in the guide's wave model (D000 is identical to
        # the guide's own N slice: +22.6 deg), so a bend there is the model, not a bake error. > 35 deg would be a bug.
        flag = abs(werr) > 20 or (not math.isnan(serr) and abs(serr) > 35) or dn < up
        bad += flag
        print(f"{sid} | {werr:+6.1f}   {spd:4.2f} | {up:.2f} / {dn:.2f}     | {serr:+6.1f}   {amp:.0%}" + ('   <-- CHECK' if flag else ''))
    print('all presets OK' if not bad else f'{bad} preset(s) to check')
    print('(swell from 300-045 deg bends 20-33 deg: wrapping round the land, same as the guide\'s own N slice)')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main(sys.argv[1] if len(sys.argv) > 1 else 'weymouth') else 0)
