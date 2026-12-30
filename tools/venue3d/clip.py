"""Short silent loop of the 3D map for places too small or too busy for the live model (calendar event sheet, 30 Dec 2026).

python tools/venue3d/clip.py OUTDIR [port] [--try]     needs tools/serve.py running on that port (default 8900) and ffmpeg
Writes clip-harbour.mp4 and clip-harbour.webp (its first frame, shown until the clip has loaded). --try = three stills only.
The page's clock is stepped by hand, one frame at a time, so a slow graphics card gives the same smooth clip. The camera
ends where it began; the last second of moving air is blended into the first so the loop has no jump.
"""
import base64, os, shutil, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith('--')]
OUT, PORT = args[0], args[1] if len(args) > 1 else '8900'
W, H, FPS, SECS, BLEND = 720, 405, 24, 8, 1
CLOCK = """(() => { const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance); let q = [], held = null;
  window.requestAnimationFrame = f => held === null ? raf(t => held === null ? f(t) : q.push(f)) : q.push(f);
  performance.now = () => held === null ? now() : held;
  window.__hold = () => { held = now(); };
  window.__step = ms => { held += ms; const r = q; q = []; r.forEach(f => f(held)); }; })()"""
# a slow swing round the harbour, looking upwind into a south-westerly (WSW, the wind the guide opens on)
POSE = "(p => { const s = v.spots[0][1], a = Math.sin(p * 2 * Math.PI), z = Math.cos(p * 2 * Math.PI); v.view.t.copy(s.t); v.view.d = s.d * (1.04 - .06 * z); v.view.az = s.az + .16 * a; v.view.el = s.el + .02 * z; v.moveOn(); })"

tmp = tempfile.mkdtemp()
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': W, 'height': H}, device_scale_factor=1)
    pg.add_init_script(CLOCK)
    pg.goto(f'http://127.0.0.1:{PORT}/venues/3d/preview.html')
    pg.add_style_tag(content='.v3d-ui,.v3d-labels,.copy,.fade,.v3d-credit,.v3d-still,.gap,.band+.gap+.band{display:none!important}.band{height:100vh!important;min-height:0!important}')
    pg.wait_for_function("document.querySelector('.v3d').classList.contains('v3d-live')", timeout=120000)
    pg.wait_for_timeout(4000)
    pg.evaluate("window.v = document.querySelector('.v3d').v3d; v.setWind('WSW'); v.swell('WSW')")
    pg.wait_for_timeout(5000)
    pg.evaluate("window.__hold()")
    n = 3 if '--try' in sys.argv else FPS * (SECS + BLEND)
    for i in range(n):
        t = i / 3 if n == 3 else i / (FPS * SECS)
        for _ in range(30 if n == 3 or i == 0 else 1):
            pg.evaluate(f"{POSE}({t}); window.__step({1000 / FPS})")
        url = pg.evaluate("(() => { v.moveOn(); v.draw(performance.now() / 1000); return v.ren.domElement.toDataURL('image/png'); })()")
        open(os.path.join(tmp, f'{i:04}.png'), 'wb').write(base64.b64decode(url.split(',')[1]))
    b.close()
os.makedirs(OUT, exist_ok=True)
if n == 3:
    for i in range(3):
        shutil.copy(os.path.join(tmp, f'{i:04}.png'), os.path.join(OUT, f'try-{i}.png'))
    sys.exit()
src = os.path.join(tmp, '%04d.png')
f = FPS * BLEND
# frames after the loop point fade out over the opening second, so the last frame runs straight into the first
cut = lambda a: f"{a},setpts=PTS-STARTPTS,settb=1/{FPS},fps={FPS}"
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-framerate', str(FPS), '-i', src, '-filter_complex',
    f"[0]split[a][b];[b]{cut(f'trim=start_frame={FPS*SECS}')}[tail];[a]{cut(f'trim=end_frame={FPS*SECS}')},split[m1][m2];"
    f"[m1]{cut(f'trim=end_frame={f}')}[head];[m2]{cut(f'trim=start_frame={f}')}[rest];"
    f"[tail][head]blend=all_expr='A*(1-N/{f})+B*(N/{f})'[mix];[mix][rest]concat=n=2,scale=640:-2,format=yuv420p[o]",
    '-map', '[o]', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '35', '-profile:v', 'high', '-movflags', '+faststart', os.path.join(OUT, 'clip-harbour.mp4')], check=True)
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', os.path.join(OUT, 'clip-harbour.mp4'), '-frames:v', '1', '-quality', '62', os.path.join(OUT, 'clip-harbour.webp')], check=True)
shutil.rmtree(tmp)
for x in ('clip-harbour.mp4', 'clip-harbour.webp'):
    print(x, os.path.getsize(os.path.join(OUT, x)) // 1024, 'KB')
