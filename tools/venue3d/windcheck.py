"""Check the 3D wind layer against the Weymouth guide's wind (venues/weymouth/index.html VENUE_EXPLORER + explorer.js windFx).

python tools/venue3d/windcheck.py        (needs the worktree served on http://localhost:8816)
For each slice: the direction the lines travel (from the slice bearing) and the speed factor at sample points.
16 Dec: the local speed is the CFD field (cfd.py, wind-<SLICE>.png) times the guide's zones, so the check is
k / |cfd| = 1 outside zones and x0.45 (light) / x1.55 (more) inside the WSW zones, plus the CFD itself: with SW-W the
harbour's left side nearest the Bill is faster than the rest of the harbour. Exits non-zero on a mismatch.
"""
import json, math, sys

import os
from playwright.sync_api import sync_playwright
PORT = os.environ.get('V3D_PORT', '8816')

BEAR = {'WSW': 247.5, 'SE': 135, 'N': 0}
PTS = {'bay': (4500, -3500), 'harbour': (200, -200), 'light_south': (700, 1800), 'light_north': (-1400, -930), 'more': (300, 1000)}
WANT = {'WSW': {'bay': 1, 'harbour': 1, 'light_south': .45, 'light_north': .45, 'more': 1.55}}
LEFT = [(-1300, 1500), (-900, 1500), (-1100, 1100), (-600, 1800), (-500, 1200)]     # harbour, west side by Portland
REST = [(200, -200), (1000, -800), (1400, 400), (-200, -1200), (600, -1400), (1200, 1200)]

JS = """(pts) => { const v = document.getElementById('m').v3d, out = {};
  return (async () => { for (const id of %s) { v.setWind(id);
    for (let i = 0; i < 100 && !(v.wind.flowAt(0, 0)); i++) await new Promise(r => setTimeout(r, 50));
    const sp = (x, y) => Math.hypot(...v.wind.flowAt(x, y));
    out[id] = { dir: v.wind.dir, cfd: !!v.wind.flowAt(0, 0),
      k: Object.fromEntries(Object.entries(pts.p).map(([n, [x, y]]) => [n, v.wind.kAt(x, y) / sp(x, y) / (v.wind.shadeAt ? v.wind.shadeAt(x, y) : 1)])),
      shade: Object.fromEntries(Object.entries(pts.p).map(([n, [x, y]]) => [n, v.wind.shadeAt ? +v.wind.shadeAt(x, y).toFixed(2) : 1])),
      left: pts.l.map(([x, y]) => sp(x, y)), rest: pts.r.map(([x, y]) => sp(x, y)) }; }
  return out; })(); }""" % json.dumps(list(BEAR))

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1280, 'height': 800})
    pg.goto(f'http://localhost:{PORT}/venues/3d/bench.html?v=r4&shots=1')
    pg.wait_for_function("document.getElementById('m').classList.contains('v3d-live')", timeout=60000)
    pg.wait_for_function("(() => { const v = document.getElementById('m').v3d; return v.swellLayer.id && !v.swellLayer.job; })()", timeout=30000)   # 21 Dec: let the live forecast land first, or it turns the wind mid-check
    got = pg.evaluate(JS, {'p': PTS, 'l': LEFT, 'r': REST})
    b.close()

bad = 0
for sid, bear in BEAR.items():
    r = math.radians(bear); want_dir = (-math.sin(r), math.cos(r))
    d = got[sid]['dir']
    ok_dir = abs(d[0] - want_dir[0]) < 1e-3 and abs(d[1] - want_dir[1]) < 1e-3
    want = WANT.get(sid, {n: 1 for n in PTS})
    row = []
    for n, k in got[sid]['k'].items():
        ok = abs(k - want[n]) < .03
        bad += not ok
        row.append(f"{n} {k:.3f}{'' if ok else ' (want %.3f)' % want[n]}")
    bad += not ok_dir + (not got[sid]['cfd'])
    l, r_ = sum(got[sid]['left']) / len(LEFT), sum(got[sid]['rest']) / len(REST)
    if sid == 'WSW':
        ok_lr = l > r_ * 1.03 and l > 1
        bad += not ok_lr
        row.append(f"CFD harbour left/Bill side {l:.3f} vs rest {r_:.3f} {'ok' if ok_lr else 'WRONG'}")
    row.append('lee ' + ' '.join(f'{n} {v}' for n, v in got[sid].get('shade', {}).items()))
    print(f"{sid:4} dir {'ok' if ok_dir else 'WRONG'} ({d[0]:.3f},{d[1]:.3f})  " + ', '.join(row))
print('wind matches the guide zones + CFD' if not bad else f'{bad} mismatches')
sys.exit(1 if bad else 0)
