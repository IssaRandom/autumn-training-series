"""Wind layer data for the 3D venue model, taken from the venue guide itself (no copy that can drift).

python tools/venue3d/wind.py weymouth      -> patches venues/<v>/3d/meta.json with a 'wind' block (no rebuild)
build.py calls bake() too, so a full rebuild keeps it.

The guide (venues/<v>/index.html, window.VENUE_EXPLORER, drawn by venues/explorer.js windFx) defines:
  sectors[]          id, bear (the direction the wind comes FROM), label
  areas[id].field    {SECTOR|'*': {gain, bias}}   line speed = 1.1 + gain * 2.4 * lane^2 (lane .5 unless bias)
  areas[id].zones    {SECTOR: [{k: 'light'|'more', p: [x,y, ...]}]}   x0.45 / x1.55 inside, metres, y south
  areas[id].x,y,span the area's view box (the guide applies that area's field to its whole view)
Node evaluates the config script with a stub window, so comments and JS syntax are no problem.
"""
import json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', '..', 'autumn-training-series')


def guide_config(name):
    html = open(os.path.join(SITE, 'venues', name, 'index.html'), encoding='utf-8').read()
    m = re.search(r'<script>\s*(/\*[^*]*?explorer setup.*?window\.VENUE_EXPLORER\s*=.*?)</script>', html, re.S | re.I)
    if not m:
        m = re.search(r'<script>([^<]*window\.VENUE_EXPLORER\s*=[^<]*)</script>', html, re.S)
    js = 'const window = {}; ' + m.group(1) + '\nconst c = window.VENUE_EXPLORER; delete c.geo; process.stdout.write(JSON.stringify(c));'
    out = subprocess.run(['node', '-e', js], capture_output=True, text=True, encoding='utf-8', check=True).stdout
    return json.loads(out)


def bake(name):
    c = guide_config(name)
    areas = []
    for aid, a in c['areas'].items():
        areas.append({'id': aid, 'box': [a['x'] - a['span'] / 2, a['y'] - a['span'] / 2, a['x'] + a['span'] / 2, a['y'] + a['span'] / 2],
                      'field': a.get('field') or {}, 'zones': a.get('zones') or {}})
    return {'source': f'venues/{name}/index.html VENUE_EXPLORER (explorer.js windFx)',
            'slices': [{'id': s['id'], 'bear': s['bear'], 'label': s['label']} for s in c['sectors']],
            'base': 1.1, 'gainK': 2.4, 'zoneK': {'light': .45, 'more': 1.55},
            'areas': areas}


if __name__ == '__main__':
    name = sys.argv[1] if len(sys.argv) > 1 else 'weymouth'
    path = os.path.join(SITE, 'venues', name, '3d', 'meta.json')
    meta = json.load(open(path, encoding='utf-8'))
    meta['wind'] = bake(name)
    json.dump(meta, open(path, 'w', encoding='utf-8'), separators=(',', ':'))
    w = meta['wind']
    print('wind slices', [s['id'] for s in w['slices']], 'areas', [(a['id'], list(a['field']), {k: len(v) for k, v in a['zones'].items()}) for a in w['areas']])
