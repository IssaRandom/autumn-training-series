"""Wind + wave forecast for the 3D venue maps, from ECMWF's own open data (IFS), written to a small JSON on our own site.

    pip install eccodes numpy
    python tools/venue3d/forecast.py [weymouth ...] [--hours 120] [--res 0p1|0p25] [--force]
      -> autumn-training-series/venues/<venue>/3d/forecast.json

Licence: ECMWF open data is CC BY 4.0, commercial use allowed with attribution (the viewer shows the credit).
0.1 degree (~9 km) since Oct 2026, published ~2 h after the 0.25 degree files: the 00z run is there by ~10:00 UTC, 12z by
~22:00 UTC. We take the newest complete run, 0.1 degree if it has it, else 0.25. Each field is a whole-globe GRIB message
(2-4 MB), fetched by byte range from ECMWF's official Google / AWS mirrors, so a full run is ~700 MB: run it twice a day
in GitHub Actions (.github/workflows/forecast.yml), never from a visitor's browser.
Waves are the whole sea (swh, mwd, pp1d: wind waves + swell), the open data has no separate swell direction.
"""
import json, math, os, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import eccodes
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from venues import VENUES

MIRRORS = ['https://storage.googleapis.com/ecmwf-open-data', 'https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com']
WANT = {'oper': ['10u', '10v', '10fg'], 'wave': ['swh', 'mwd', 'pp1d']}
KN = 3600 / 1852
DECODE = threading.Lock()   # ecCodes is not thread-safe: download side by side, decode one at a time


def get(path, rng=None, tries=6):
    """GET from the mirrors in turn; None if the file is not there (404)."""
    err = None
    for k in range(tries):
        rq = urllib.request.Request(MIRRORS[k % len(MIRRORS)] + path, headers={'Range': f'bytes={rng[0]}-{rng[1]}'} if rng else {})
        try:
            with urllib.request.urlopen(rq, timeout=60) as r:
                b = r.read()
            if rng and len(b) != rng[1] - rng[0] + 1:
                raise OSError(f'short read {len(b)}')
            return b
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
            err = e
        except OSError as e:
            err = e
        time.sleep(1.5 * (k + 1))   # 503 SlowDown: back off
    raise RuntimeError(f'{path}: {err}')


def url(run, res, stream, step):
    sfx = '-sfc' if res == '0p1' else ''
    return f'/{run:%Y%m%d}/{run:%H}z/ifs/{res}/{stream}/{run:%Y%m%d%H}0000-{step}h-{stream}-fc{sfx}'


def newest(hours, only):
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    run = now - timedelta(hours=now.hour % 12)       # 00z and 12z go out far enough; 06z / 18z are skipped
    for _ in range(5):
        for res in ([only] if only else ['0p1', '0p25']):
            if all(get(url(run, res, s, hours) + '.index') for s in WANT):   # the last step is there = the run is complete
                return run, res
        run -= timedelta(hours=12)
    raise SystemExit('no complete ECMWF run found')


def sample(blob, pts, sea):
    """Values of one GRIB message at the points: bilinear for wind, nearest sea cell (within 2 cells) for waves."""
    h = eccodes.codes_new_from_message(blob)
    try:
        eccodes.codes_set(h, 'missingValue', 1e20)
        ni, nj = eccodes.codes_get(h, 'Ni'), eccodes.codes_get(h, 'Nj')
        la0, lo0 = eccodes.codes_get(h, 'latitudeOfFirstGridPointInDegrees'), eccodes.codes_get(h, 'longitudeOfFirstGridPointInDegrees')
        dx, dy = eccodes.codes_get(h, 'iDirectionIncrementInDegrees'), eccodes.codes_get(h, 'jDirectionIncrementInDegrees')
        A = eccodes.codes_get_values(h).reshape(nj, ni)
    finally:
        eccodes.codes_release(h)
    out = []
    for lon, lat in pts:
        fx, fy = ((lon - lo0) % 360) / dx, (la0 - lat) / dy
        if sea:
            best = None
            for j in range(round(fy) - 2, round(fy) + 3):
                for i in range(round(fx) - 2, round(fx) + 3):
                    v, d = A[j, i % ni], math.hypot((i - fx) * math.cos(math.radians(lat)), j - fy)
                    if v < 1e19 and (best is None or d < best[0]):
                        best = (d, float(v))
            out.append(best[1] if best else None)
        else:
            i, j = int(fx), int(fy)
            a, b = fx - i, fy - j
            q = A[np.ix_([j, j + 1], [i % ni, (i + 1) % ni])]
            out.append(float((q[0, 0] * (1 - a) + q[0, 1] * a) * (1 - b) + (q[1, 0] * (1 - a) + q[1, 1] * a) * b))
    return out


def main():
    a = sys.argv[1:]
    opt = lambda k, d: a[a.index(k) + 1] if k in a else d
    hours, only = int(opt('--hours', 120)), opt('--res', None)
    names = [v for v in VENUES if VENUES[v].get('forecast') and (v in a or not any(n in a for n in VENUES))]
    outs = {v: os.path.join(HERE, '..', '..', 'autumn-training-series', 'venues', v, '3d', 'forecast.json') for v in names}
    run, res = newest(hours, only)
    stamp = f'{run:%Y-%m-%dT%H}:00Z'

    def same(p):
        try:
            with open(p, encoding='utf-8') as f:
                j = json.load(f)
            return j['run'] == stamp and j['res'] == res and len(j['t']) == hours // 3 + 1
        except (OSError, ValueError, KeyError):
            return False
    if '--force' not in a and all(same(p) for p in outs.values()):
        print('already have', stamp, res); return
    steps = list(range(0, hours + 1, 3))
    wind, sea = [VENUES[v]['forecast']['wind'] for v in names], [VENUES[v]['forecast']['sea'] for v in names]

    def job(ss):
        stream, step = ss
        u = url(run, res, stream, step)
        idx = [json.loads(l) for l in get(u + '.index').decode().splitlines() if l]
        r = {}
        for m in idx:
            if m['param'] in WANT[stream] and m.get('levtype') == 'sfc':
                blob = get(u + '.grib2', (m['_offset'], m['_offset'] + m['_length'] - 1))
                with DECODE:
                    r[m['param']] = sample(blob, sea if stream == 'wave' else wind, stream == 'wave')
        return ss, r
    t0 = time.time()
    with ThreadPoolExecutor(6) as ex:
        R = dict(ex.map(job, [(s, k) for k in steps for s in WANT]))
    rnd = lambda v, n: None if v is None else round(v, n)
    for n, v in enumerate(names):
        J = {'source': 'ECMWF IFS open data, CC BY 4.0', 'run': stamp, 'res': res, 'step': 3, 't': [], 'ws': [], 'wd': [], 'gust': [], 'hs': [], 'hd': [], 'tp': []}
        for k in steps:
            o, w = R[('oper', k)], R[('wave', k)]
            x, y = o['10u'][n], o['10v'][n]
            J['t'].append(f'{run + timedelta(hours=k):%Y-%m-%dT%H}:00Z')
            J['ws'].append(rnd(math.hypot(x, y) * KN, 1)); J['wd'].append(round(math.degrees(math.atan2(-x, -y)) % 360) % 360)
            J['gust'].append(rnd(o['10fg'][n] * KN, 1) if k and '10fg' in o else None)     # no gust at step 0
            J['hs'].append(rnd(w['swh'][n], 2)); J['hd'].append(None if w['mwd'][n] is None else round(w['mwd'][n]) % 360); J['tp'].append(rnd(w['pp1d'][n], 1))
        with open(outs[v], 'w', encoding='utf-8', newline='\n') as f:
            json.dump(J, f, separators=(',', ':'))
        print(v, stamp, res, len(steps), 'times', f'{time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()
