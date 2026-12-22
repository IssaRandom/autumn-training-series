"""Streets, built-up areas and places round Weymouth from OpenStreetMap (ODbL), for the night lights of the loading picture.
Cached in tools/venue3d/cache/ (not in git)."""
import json, os, time, urllib.request, urllib.parse
C = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'cache', 'osm-lights.json')
BB = '50.44,-2.86,50.85,-2.02'
Q = f'''[out:json][timeout:170];(
way["highway"~"^(residential|living_street|primary|secondary|tertiary|trunk|pedestrian)$"]({BB});
way["landuse"~"^(residential|commercial|industrial|retail)$"]({BB});relation["landuse"="residential"]({BB});
node["place"~"^(city|town|village|suburb|hamlet)$"]({BB}););out geom qt;'''
for u in ('https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'):
    try:
        t = time.time(); r = urllib.request.urlopen(urllib.request.Request(u, urllib.parse.urlencode({'data': Q}).encode(), {'User-Agent': 'map-build-script/1.0'}), timeout=85).read()
        E = json.loads(r)['elements']; assert len(E) > 1000, len(E); open(C, 'wb').write(r); print(u, len(E), len(r) // 1024, 'KB', round(time.time() - t), 's'); break
    except Exception as e: print(u, repr(e)[:150])
