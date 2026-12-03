"""Frame-by-frame renderer for the Volos reel. Every frame is seeked (never real-time), so the MP4 is perfectly smooth.

  python tools/render.py preview            -> video/preview-360p-15fps.mp4  (quick check, ~22 min; --from/--to for one scene)
  python tools/render.py final              -> video/volos-worlds-story-1080p-60fps.mp4  (~45 min+)
  python tools/render.py stills 12.6,30,55  -> video/stills/t012.60.png ...   (1080x1920 PNGs)
  options: --fps 30 (final at 30 fps -> video/volos-worlds-story-1080p-30fps.mp4), --out name.mp4 (inside video/), --from 20 --to 40  (render only part, preview/final), --speed 1.1 (avoid: James wants 1x)

Starts its own web server on a free port (no launch.json server needed). The page length is read from END in the page.
"""
import argparse, base64, functools, http.server, os, socketserver, subprocess, sys, threading, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # social/volos-worlds-story
ap = argparse.ArgumentParser()
ap.add_argument('mode', choices=['preview', 'final', 'stills'])
ap.add_argument('times', nargs='?', default='')
ap.add_argument('--from', dest='t_from', type=float, default=0)
ap.add_argument('--to', dest='t_to', type=float, default=None)
ap.add_argument('--speed', type=float, default=1.0)
ap.add_argument('--fps', type=int, default=None, help='override frame rate (final default 60; James asked for 30 on 30 Nov)')
ap.add_argument('--out', default=None, help='output file name inside video/ (e.g. preview-changes.mp4)')
a = ap.parse_args()

# preview = same 1080x1920 page, frames scaled to 360x640 by ffmpeg (a 360px viewport stalls the YouTube embed;
# a 1/3 device scale still captures at 1080)
W, H, FPS, DSF = {'preview': (1080, 1920, 15, 1), 'final': (1080, 1920, 60, 1), 'stills': (1080, 1920, 1, 1)}[a.mode]
if a.fps: FPS = a.fps
os.makedirs(os.path.join(HERE, 'video', 'stills'), exist_ok=True)
OUT = os.path.join(HERE, 'video', a.out or ('preview-360p-15fps.mp4' if a.mode == 'preview' else f'volos-worlds-story-1080p-{FPS}fps.mp4'))

# --- tiny static server
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *x): pass
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=HERE)); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://localhost:{PORT}/index.html?t=0'   # YouTube's embed wants a localhost origin, not 127.0.0.1

HIDE_UI = ('.ytp-pause-overlay,.ytp-chrome-top,.ytp-chrome-bottom,.ytp-gradient-top,.ytp-gradient-bottom,.ytp-watermark,'
           '.ytp-spinner,.ytp-large-play-button,.ytp-cued-thumbnail-overlay,.ytp-show-cards-title,.ytp-paid-content-overlay,'
           '.ytp-ce-element,.ytp-iv-player-content,.ytp-bezel,.ytp-bezel-text-wrapper,.ytp-impression-link,.branding-img'
           '{display:none!important;opacity:0!important}'
           ' body * { visibility: hidden !important; } video { visibility: visible !important; }')
DRONE_UNTIL = 9.5   # the drone clip is only on screen in scene 1

with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', headless=True, args=['--autoplay-policy=no-user-gesture-required', '--hide-scrollbars'])
    ctx = b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=DSF)
    pg = ctx.new_page()
    pg.goto(URL)
    END = pg.evaluate('END')
    pg.wait_for_function("typeof player !== 'undefined' && player && player.getPlayerState && player.getPlayerState() === 1", timeout=45000)
    pg.wait_for_timeout(3000)   # let it buffer
    yt = next(f for f in pg.frames if '/embed/' in f.url)
    yt.add_style_tag(content=HIDE_UI)
    pg.evaluate("""() => { looping = true; hide = () => {}; show = () => {};
        wrap.classList.add('on'); wrap.style.transition = 'none'; player.pauseVideo(); }""")
    yt.evaluate("() => { const v = document.querySelector('video'); v.pause(); }")
    cdp = ctx.new_cdp_session(pg)
    if a.mode == 'stills':
        times = [float(x) for x in a.times.split(',') if x]
    else:
        t1 = min(a.t_to if a.t_to is not None else END, END)
        n = int(round((t1 - a.t_from) / a.speed * FPS)) + 1
        times = [a.t_from + i * a.speed / FPS for i in range(n)]
        crf = ['-crf', '15', '-preset', 'slow'] if a.mode == 'final' else ['-vf', 'scale=360:640:flags=lanczos', '-crf', '23', '-preset', 'veryfast']
        enc = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', str(FPS), '-c:v', 'png', '-i', '-',
                                '-c:v', 'libx264', *crf, '-profile:v', 'high', '-pix_fmt', 'yuv420p',
                                '-r', str(FPS), '-movflags', '+faststart', OUT], stdin=subprocess.PIPE)
    print(f'{a.mode}: {len(times)} frames at {'360x640' if a.mode == 'preview' else f'{W}x{H}'}, END={END}', flush=True)
    t0 = time.time(); last_vt = None
    for i, t in enumerate(times):
        if t < DRONE_UNTIL:
            vt = round(76.2 + (t % 27), 4)
            if vt != last_vt:
                yt.evaluate("""async vt => { const v = document.querySelector('video'); if (Math.abs(v.currentTime - vt) < 1e-4) return;
                    await new Promise(r => { const done = () => r(); v.addEventListener('seeked', done, { once: true }); setTimeout(done, 3000); v.currentTime = vt; });
                    if (v.requestVideoFrameCallback) await new Promise(r => { v.requestVideoFrameCallback(() => r()); setTimeout(r, 120); }); }""", vt)
                last_vt = vt
        pg.evaluate("""async t => {
            tHold = t; paused = true; render(t);
            document.getAnimations().forEach(a => { if (!T.includes(a)) { a.pause(); a.currentTime = t * 1000; } });
            wrap.style.opacity = Math.min(1, Math.max(0, (t - 0.15) / 1.1));
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }""", t)
        shot = base64.b64decode(cdp.send('Page.captureScreenshot', {'format': 'png', 'optimizeForSpeed': True, 'captureBeyondViewport': False})['data'])
        if a.mode == 'stills': open(os.path.join(HERE, 'video', 'stills', f't{t:06.2f}.png'), 'wb').write(shot)
        else: enc.stdin.write(shot)
        if i % 150 == 0: print(f'{i}/{len(times)} t={t:.2f} {time.time()-t0:.0f}s', flush=True)
    b.close()
    if a.mode != 'stills': enc.stdin.close(); enc.wait(); print('wrote', OUT)
srv.shutdown()
print('done', len(times), 'frames in', round(time.time() - t0), 's')
