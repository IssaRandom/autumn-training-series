"""24 compass presets, every 15 deg (21 Dec): the 3D map follows the live forecast by snapping its wind direction and
its swell direction to the nearest preset.

python tools/venue3d/presets.py weymouth [--only wind|chop|waves] [--step 15]
  -> venues/<v>/3d/wind-D000.png .. wind-D345.png   CFD flow for a wind FROM that bearing (cfd.py)
     venues/<v>/3d/chop-D000.png .. chop-D345.png   wind-chop fetch map for that wind (chop.py)
     venues/<v>/3d/waves-D000.png .. waves-D345.png swell travel time + shelter for a swell FROM that bearing (waves.py),
                                                    amplitude baked at 1: the viewer scales it by the forecast height
     meta.json 'dirs' = {step, ids, bears}
Swell and wind are separate on purpose: the swell follows the forecast swell direction, the chop on top follows the wind.
The guide's three slices (N / SE / WSW) stay as they are for the guide's own speed zones.
"""
import json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.join(HERE, '..', '..')
SITE = os.path.join(ROOT, 'autumn-training-series')


def main(name, only=None, step=15, part=None):
    from venues import VENUES
    v = VENUES[name]
    out = os.path.join(SITE, 'venues', name, '3d')
    bears = [b for b in range(0, 360, step)]
    ids = [f'D{b:03d}' for b in bears]
    all_ids, all_bears = ids, bears
    if part:   # --part k/n: every n-th preset from k (run n processes side by side; the last to finish writes meta)
        k, n = map(int, part.split('/')); bears = bears[k::n]; ids = ids[k::n]
    t0 = time.time()
    if only in (None, 'wind'):
        import cfd
        cfd.bake(name, out, bears=list(zip(ids, map(float, bears))))
        print('wind done', round(time.time() - t0), 's', flush=True)
    if only in (None, 'chop'):
        import chop
        chop.bake(name, slices=[{'id': i, 'bear': float(b)} for i, b in zip(ids, bears)])
        print('chop done', round(time.time() - t0), 's', flush=True)
    if only in (None, 'waves'):
        import waves
        s = open(os.path.join(ROOT, v['geo']), encoding='utf8').read()
        geo = json.loads(s[s.index('{'):s.rindex('}') + 1])
        cfg = dict(v['waves'])
        cfg['sectors'] = list(zip(ids, map(float, bears)))
        cfg['labels'] = {i: f'{b}\u00b0' for i, b in zip(ids, bears)}
        cfg['amp'] = {i: 1 for i in ids}
        cfg['start'] = ids[0]
        waves.bake({**v, 'waves': cfg}, geo, out)
        print('waves done', round(time.time() - t0), 's', flush=True)
    path = os.path.join(out, 'meta.json')
    meta = json.load(open(path, encoding='utf-8'))
    meta['dirs'] = {'step': step, 'ids': all_ids, 'bears': all_bears}
    json.dump(meta, open(path, 'w', encoding='utf-8'), separators=(',', ':'))


if __name__ == '__main__':
    a = sys.argv[1:]
    only = a[a.index('--only') + 1] if '--only' in a else None
    step = int(a[a.index('--step') + 1]) if '--step' in a else 15
    part = a[a.index('--part') + 1] if '--part' in a else None
    main(next((x for x in a if not x.startswith('--') and not x.isdigit() and x not in ('wind', 'chop', 'waves') and '/' not in x), 'weymouth' if True else ''), only, step, part)
