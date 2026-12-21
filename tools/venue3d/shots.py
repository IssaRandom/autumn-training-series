"""Preview shots and loading stills for the 3D venue model (headless Chromium, real GPU via ANGLE d3d11).

python tools/venue3d/shots.py OUTDIR [r2 r3]       board shots <ver>-<width>-<view>.jpg (views below), 1280 and 375 @2x
python tools/venue3d/shots.py --stills VENUEDIR     loading stills still-day-1280.webp + still-day-750.webp for the page
Serves from http://localhost:8816 (launch.json "venue3d"). Shots use venues/3d/bench.html (?v=r2 = frozen round-2 copy,
local only; ?v=r3 = current) with the timing off (&shots=1). Stills use venues/3d/preview.html with UI/labels/copy hidden.
Headless WebGL works with --use-angle=d3d11 on this PC (Intel HD 530); the Browser pane shows nothing when hidden.
"""
import os, sys

from playwright.sync_api import sync_playwright

PORT = os.environ.get('V3D_PORT', '8816')   # another worktree can serve on its own port

GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
VIEWS = {k: v for k, v in {   # name: JS run with v = el.v3d before the shot (flyTo with a short duration)
    'home': None,
    'bay': "v.flyTo({t: v.spots[1][1].t, d: v.spots[1][1].d*.55, az: Math.PI+.35, el: .42}, .05)",
    'horse': "v.flyTo({t: v.spots[2][1].t, d: .9, az: .05, el: .3}, .05)",
    'cliffs': "v.flyTo(v.spots[3][1], .05)",
    'harbour': "v.swell('SE'); v.flyTo({t: v.spots[0][1].t, d: 3.2, az: Math.PI + .9, el: .42}, .05)",
    'wall': "v.swell('SE'); v.flyTo({t: v.spots[0][1].t.clone().add({x: 1.75, y: 0, z: .35}), d: 1.15, az: 1.2, el: .34}, .05)",
    'home-es': "v.swell('SE'); v.flyTo({t: v.spots[0][1].t, d: 13, az: Math.PI + .2, el: .68}, .05)",
}.items() if not os.environ.get('V3D_VIEWS') or k in os.environ['V3D_VIEWS'].split(',')}
WIND_VIEWS = {   # 15 Dec wind round: --wind (r3 = with wind, r3c = round 3 as committed, for before/after)
    'home-wsw': "v.setWind('WSW'); v.swell('WSW')",   # first: the start view, before any fly-to
    'harbour-wsw': "v.setWind('WSW'); v.swell('WSW'); v.flyTo(v.spots[0][1], .05)",
    'bay-se': "v.setWind('SE'); v.swell('SE'); v.flyTo({t: v.spots[1][1].t, d: v.spots[1][1].d*.55, az: Math.PI+.35, el: .42}, .05)",
    'cliffs-n': "v.setWind('N'); v.swell('N'); v.flyTo(v.spots[3][1], .05)",
    # 17 Dec pm: the sheltered lee under Portland in an E-S wind (marina ~0.45 of the breeze), and zoomed right out
    'lee-se': "v.setWind('SE'); v.swell('SE'); v.flyTo({t: v.spots[0][1].t.clone().add({x: -.6, y: 0, z: .9}), d: 3.4, az: Math.PI + .5, el: .5}, .05)",
    'far-wsw': "v.setWind('WSW'); v.swell('WSW'); v.flyTo({t: v.spots[0][1].t, d: 24, az: Math.PI + .2, el: .75}, .05)",
}
CHOP_VIEWS = {   # 18 Dec round 10: wind chop + miniature swell, SW-W slice (--chop)
    'harbour-sw': "v.setWind('WSW'); v.swell('WSW'); v.flyTo(v.spots[0][1], .05)",
    'chesil-sw': "v.setWind('WSW'); v.swell('WSW'); v.flyTo({t: v.spots[0][1].t.clone().add({x: -.9, y: 0, z: .2}), d: 1.9, az: Math.PI + .9, el: .45}, .05)",
    'bay-sw': "v.setWind('WSW'); v.swell('WSW'); v.flyTo(v.spots[1][1], .05)",
}
SIZES = ((1280, 800, 1, False), (375, 812, 2, True))


def ctx_for(b, w, h, dpr, mob):
    return b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, is_mobile=mob, has_touch=mob)


def shots(out, vers, views=None):
    views = views or VIEWS
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(args=GPU)
        for w, h, dpr, mob in SIZES:
            for ver in vers:
                ctx = ctx_for(b, w, h, dpr, mob); pg = ctx.new_page()
                pg.goto(f'http://localhost:{PORT}/venues/3d/bench.html?' + ('v=r4&edge=1' if ver == 'edge' else f'v={ver}') + '&shots=1')
                pg.wait_for_function("document.getElementById('m').classList.contains('v3d-live')", timeout=90000)
                pg.wait_for_timeout(1800)
                for name, js in views.items():
                    if 'swell' in (js or '') and ver == 'r2':
                        continue   # round 2 had no swell
                    if js and ver == 'r3c':
                        js = js.replace("v.setWind('WSW'); ", '').replace("v.setWind('SE'); ", '').replace("v.setWind('N'); ", '')   # no wind in round 3
                    if js:
                        pg.evaluate("(() => { const v = document.getElementById('m').v3d; " + js + "; })()")
                        pg.wait_for_timeout(3500 if name in WIND_VIEWS or name in CHOP_VIEWS else 1200)   # 17 Dec pm: wind needs ~3 s to settle after setWind (respawn)
                    if name in ('harbour', 'wall'):   # surf: a few phases, so a crest landing is caught
                        for f in range(3):
                            pg.wait_for_timeout(700)
                            pg.locator('#m').screenshot(path=os.path.join(out, f'{ver}-{w}-{name}-{f}.jpg'), quality=86, type='jpeg')
                    pg.locator('#m').screenshot(path=os.path.join(out, f'{ver}-{w}-{name}.jpg'), quality=86, type='jpeg')
                    print('shot', ver, w, name, flush=True)
                ctx.close()
        b.close()


def stills(out):
    from PIL import Image
    with sync_playwright() as p:
        b = p.chromium.launch(args=GPU)
        for (w, h, dpr, mob), name in zip(SIZES, ('still-day-1280', 'still-day-750')):
            ctx = ctx_for(b, w, h, dpr, mob); pg = ctx.new_page()
            pg.goto(f'http://localhost:{PORT}/venues/3d/preview.html')
            pg.add_style_tag(content='.v3d-ui,.v3d-labels,.copy,.fade,.v3d-credit,.v3d-still{display:none!important}')
            pg.wait_for_function("document.querySelector('.v3d').classList.contains('v3d-live')", timeout=90000)
            pg.wait_for_timeout(2500)
            tmp = os.path.join(out, name + '.png')
            pg.locator('.v3d').first.screenshot(path=tmp)
            Image.open(tmp).convert('RGB').save(os.path.join(out, name + '.webp'), quality=60, method=6)
            os.remove(tmp)
            print('still', name, os.path.getsize(os.path.join(out, name + '.webp')) // 1024, 'KB', flush=True)
            ctx.close()
        b.close()


if __name__ == '__main__':
    if sys.argv[1] == '--stills':
        stills(sys.argv[2])
    else:
        shots(sys.argv[1], [a for a in sys.argv[2:] if a in ('r2', 'r3c', 'r3', 'r4p', 'r4', 'r8', 'r9', 'edge')] or ['r2', 'r3'], WIND_VIEWS if '--wind' in sys.argv else CHOP_VIEWS if '--chop' in sys.argv else None)
