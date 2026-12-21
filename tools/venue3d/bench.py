"""Before/after bench for the 3D venue model: load time, transfer, frame rate, GPU-synced frame cost.

python tools/venue3d/bench.py [r2 r3] [--gl swiftshader|gpu] [--runs 3]
Needs the worktree served on http://localhost:8816 (launch.json "venue3d"). venues/3d/bench.html does the timing;
?v=r2 loads the frozen round-2 copy (venues/weymouth/3d-r2 + venue3d-r2.js, local only), ?v=r3 the current build.
Each run uses a fresh browser context (cold cache). Prints the median per version and width.
"""
import json, os, statistics, sys

from playwright.sync_api import sync_playwright

PORT = os.environ.get('V3D_PORT', '8816')   # another worktree can serve on its own port

args = sys.argv[1:]
gl = args[args.index('--gl') + 1] if '--gl' in args else 'gpu'
runs = int(args[args.index('--runs') + 1]) if '--runs' in args else 3
vers = [a for a in args if a in ('r2', 'r3c', 'r3', 'r4p', 'r4', 'r8', 'r9', 'edge', 'e1', 'e3', 'e4')] or ['r2', 'r3']   # e1 = edge round before 21 Dec (local copy); e3 / e4 = before 21 Dec round 5 / 6; r4p = walls+wind before CFD (local copy); r3c = round 3 as committed (venue3d-r3.js, local)
FLAGS = {'swiftshader': ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
         'gpu': ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']}[gl]

with sync_playwright() as p:
    b = p.chromium.launch(args=FLAGS)
    rows = []
    for w, h, dpr, mob in ((1280, 800, 1, False), (375, 812, 2, True)):
        got = {v: [] for v in vers}
        for run in range(runs):
            for v in vers:   # interleaved: A B C A B C ..., so GPU clocks and drift hit every version alike
                ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, is_mobile=mob, has_touch=mob)
                pg = ctx.new_page()
                errs = []
                pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' or 'not valid' in m.text else None)
                pg.goto(f'http://localhost:{PORT}/venues/3d/bench.html?' + ('v=r4&edge=1' if v == 'edge' else f'v={v}&edge=1' if v in ('e1', 'e3', 'e4') else f'v={v}'))
                pg.wait_for_function('window.__bench', timeout=90000)
                got[v].append(pg.evaluate('window.__bench'))
                if errs:   # a shader that fails to compile draws nothing and looks "fast": never trust that run
                    raise SystemExit(f'{v} {w}: page errors, numbers invalid:\n' + '\n'.join(e[:300] for e in errs[:3]))
                if v in ('r3', 'r3c', 'r4p', 'r4', 'r8', 'r9') and not pg.evaluate("(() => { const s = document.getElementById('m').v3d.swellLayer; return !!(s && s.id); })()"):
                    raise SystemExit(f'{v}: swell layer not loaded, numbers invalid')
                if not rows and run == 0 and v == vers[0]:
                    print('renderer:', pg.evaluate("(()=>{const g=document.createElement('canvas').getContext('webgl2');const e=g.getExtension('WEBGL_debug_renderer_info');return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'?'})()"))
                ctx.close()
        for v in vers:
            med = {k: statistics.median(r[k] for r in got[v]) for k in ('loadMs', 'kb', 'fps', 'frameMs', 'swellOn', 'swellOff', 'oceanOn', 'oceanOff', 'chopOn', 'chopOff', 'windOn', 'windOff', 'ringOn', 'ringOff', 'skyOn', 'skyOff', 'ringVerts') if all(k in r for r in got[v])}
            rows.append({'v': v, 'width': w, **med})
            print(json.dumps(rows[-1]), flush=True)
    b.close()
