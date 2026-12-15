"""Before/after bench for the 3D venue model: load time, transfer, frame rate, GPU-synced frame cost.

python tools/venue3d/bench.py [r2 r3] [--gl swiftshader|gpu] [--runs 3]
Needs the worktree served on http://localhost:8816 (launch.json "venue3d"). venues/3d/bench.html does the timing;
?v=r2 loads the frozen round-2 copy (venues/weymouth/3d-r2 + venue3d-r2.js, local only), ?v=r3 the current build.
Each run uses a fresh browser context (cold cache). Prints the median per version and width.
"""
import json, statistics, sys

from playwright.sync_api import sync_playwright

args = sys.argv[1:]
gl = args[args.index('--gl') + 1] if '--gl' in args else 'gpu'
runs = int(args[args.index('--runs') + 1]) if '--runs' in args else 3
vers = [a for a in args if a in ('r2', 'r3')] or ['r2', 'r3']
FLAGS = {'swiftshader': ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
         'gpu': ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']}[gl]

with sync_playwright() as p:
    b = p.chromium.launch(args=FLAGS)
    rows = []
    for w, h, dpr, mob in ((1280, 800, 1, False), (375, 812, 2, True)):
        for v in vers:
            got = []
            for _ in range(runs):
                ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, is_mobile=mob, has_touch=mob)
                pg = ctx.new_page()
                errs = []
                pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' or 'not valid' in m.text else None)
                pg.goto(f'http://localhost:8816/venues/3d/bench.html?v={v}')
                pg.wait_for_function('window.__bench', timeout=90000)
                got.append(pg.evaluate('window.__bench'))
                if errs:   # a shader that fails to compile draws nothing and looks "fast": never trust that run
                    raise SystemExit(f'{v} {w}: page errors, numbers invalid:\n' + '\n'.join(e[:300] for e in errs[:3]))
                if v == 'r3' and not pg.evaluate("(() => { const s = document.getElementById('m').v3d.swellLayer; return !!(s && s.id); })()"):
                    raise SystemExit('r3: swell layer not loaded, numbers invalid')
                if not rows and not got[1:]:
                    print('renderer:', pg.evaluate("(()=>{const g=document.createElement('canvas').getContext('webgl2');const e=g.getExtension('WEBGL_debug_renderer_info');return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'?'})()"))
                ctx.close()
            med = {k: statistics.median(r[k] for r in got) for k in ('loadMs', 'kb', 'fps', 'frameMs')}
            rows.append({'v': v, 'width': w, **med})
            print(json.dumps(rows[-1]), flush=True)
    b.close()
