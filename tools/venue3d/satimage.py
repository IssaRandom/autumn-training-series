"""One swappable satellite image for the 3D venue (16-17 Dec, James wants to regenerate the imagery with more detail).

python tools/venue3d/satimage.py weymouth      -> cache/<v>/satellite.png + satellite.json (from the z14 tiles)

satellite.png is the whole Sentinel-2 z14 mosaic stitched into one picture, web-mercator (north up, straight
lines of longitude/latitude), and satellite.json gives its corner coordinates. build.py uses satellite.png instead of
the tiles whenever it exists, so: replace satellite.png with a sharper picture of the SAME area (same corners, same
aspect ratio, any size, e.g. 2x or 4x the pixels), then run python tools/venue3d/build.py weymouth.
Delete satellite.png to go back to the tiles.
"""
import glob, json, math, os, sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))


def corners(Z, x0, y0, x1, y1):
    """lon/lat of the outer corners of tiles x0..x1, y0..y1 (inclusive)."""
    n = 2 ** Z
    lon = lambda x: x / n * 360 - 180
    lat = lambda y: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    return {'west': lon(x0), 'east': lon(x1 + 1), 'north': lat(y0), 'south': lat(y1 + 1)}


def export(name):
    s2 = os.path.join(HERE, 'cache', name, 's2')
    Z = 14 if glob.glob(os.path.join(s2, '14_*.jpg')) else 13
    tiles = glob.glob(os.path.join(s2, f'{Z}_*.jpg'))
    txs = sorted({int(os.path.basename(f).split('_')[1]) for f in tiles})
    tys = sorted({int(os.path.basename(f).split('_')[2][:-4]) for f in tiles})
    img = Image.new('RGB', ((txs[-1] - txs[0] + 1) * 256, (tys[-1] - tys[0] + 1) * 256))
    for f in tiles:
        _, tx, ty = os.path.basename(f)[:-4].split('_')
        img.paste(Image.open(f).convert('RGB'), ((int(tx) - txs[0]) * 256, (int(ty) - tys[0]) * 256))
    out = os.path.join(HERE, 'cache', name, 'satellite.png')
    img.save(out, optimize=True)
    info = {'projection': 'web mercator (EPSG:3857), north up', 'zoom_of_source_tiles': Z,
            'size_px': list(img.size), 'metres_per_px_here': round(156543.034 * math.cos(math.radians(50.6)) / 2 ** Z, 2),
            **{k: round(v, 7) for k, v in corners(Z, txs[0], tys[0], txs[-1], tys[-1]).items()},
            'source': 'Sentinel-2 cloudless 2016 by EOX IT Services GmbH (CC BY 4.0)'}
    json.dump(info, open(out[:-4] + '.json', 'w'), indent=1)
    print(out, img.size, info)


def load(cache):
    """(image float 0..1, corners) if cache/satellite.png exists, else None."""
    p = os.path.join(cache, 'satellite.png')
    if not os.path.exists(p):
        return None
    return (np.asarray(Image.open(p).convert('RGB'), np.float32) / 255,
            json.load(open(p[:-4] + '.json')))


if __name__ == '__main__':
    export(sys.argv[1] if len(sys.argv) > 1 else 'weymouth')
