"""Fetch open source data for the 3D venue models into tools/venue3d/cache/ (gitignored).

  land heights : Environment Agency LIDAR Composite DTM 1 m (OGL v3), WCS, resampled to 10 m
  depths       : EMODnet Bathymetry DTM (CC-BY 4.0), WCS, ~115 m
  imagery      : Sentinel-2 cloudless 2016 by EOX (CC-BY 4.0), WMTS tiles z13 + z14 (z14 = ~6 m here, used by build.py when present).
                 Only the 2016 layer is CC-BY; EOX's later years are CC BY-NC-SA (not for a commercial site).

python tools/venue3d/fetch.py weymouth [--imagery-only]     (--imagery-only skips EA LIDAR; polite: one request at a time, backs off on 429)
"""
import math, os, sys, time, urllib.request

from venues import VENUES

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {'User-Agent': 'venue3d-build/1.0 (static site preprocessing)'}
EA = ('https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wcs'
      '?service=WCS&version=2.0.1&request=GetCoverage'
      '&CoverageId=13787b9a-26a4-4775-8523-806d13af58fc__Lidar_Composite_Elevation_DTM_1m'
      '&subset=E({e0},{e1})&subset=N({n0},{n1})&SCALESIZE=E({px}),N({py})&format=image/tiff')
EMOD = ('https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=2.0.1&request=GetCoverage'
        '&CoverageId=emodnet__mean&subset=Lat({la0},{la1})&subset=Long({lo0},{lo1})&format=image/tiff')
EOX = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'


def get(url, path, tries=8):
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return
    wait = 30
    for _ in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
                data = r.read()
            if data[:5] in (b'<html', b'<?xml', b'<HTML'):
                raise IOError(data[:200])
            with open(path, 'wb') as f:
                f.write(data)
            print('ok', os.path.basename(path), len(data), flush=True)
            return
        except Exception as e:  # 429 / 5xx: back off
            print('retry', os.path.basename(path), str(e)[:80], 'in', wait, 's', flush=True)
            time.sleep(wait)
            wait = min(wait * 2, 300)
    raise SystemExit('gave up on ' + url)


def main(name):
    v = VENUES[name]
    cache = os.path.join(HERE, 'cache', name)
    os.makedirs(cache, exist_ok=True)
    # bathymetry: one small request
    lo0, la0, lo1, la1 = v['lonlat']
    get(EMOD.format(la0=la0 - .01, la1=la1 + .01, lo0=lo0 - .01, lo1=lo1 + .01), os.path.join(cache, 'emodnet.tif'))
    # imagery: EOX tiles over the box, z13 (12 m here) and z14 (6 m, sharper; build.py prefers it)
    os.makedirs(os.path.join(cache, 's2'), exist_ok=True)
    for z in (13, 14):
        def tile(lon, lat):
            n = 2 ** z
            return (int((lon + 180) / 360 * n),
                    int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n))
        x0, y0 = tile(lo0, la1); x1, y1 = tile(lo1, la0)
        for ty in range(y0, y1 + 1):
            for tx in range(x0, x1 + 1):
                get(EOX.format(z=z, x=tx, y=ty), os.path.join(cache, 's2', f'{z}_{tx}_{ty}.jpg'))
    if '--imagery-only' in sys.argv:
        print('done (imagery only)', name); return
    # land: EA LIDAR in 4 km tiles at 10 m, a pause between requests
    e0, n0, e1, n1 = v['bng']
    step, res = 4000, 10
    os.makedirs(os.path.join(cache, 'ea'), exist_ok=True)
    for n in range(n0, n1, step):
        for e in range(e0, e1, step):
            ee, nn = min(e + step, e1), min(n + step, n1)
            p = os.path.join(cache, 'ea', f'{e}_{n}.tif')
            if os.path.exists(p):
                continue
            get(EA.format(e0=e, e1=ee, n0=n, n1=nn, px=(ee - e) // res, py=(nn - n) // res), p)
            time.sleep(15)
    print('done', name)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'weymouth')
