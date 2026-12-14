"""Venue boxes for the 3D models. Local metres: origin = geo.js origin, x east, y south (same as WEY_GEO)."""

VENUES = {
    'weymouth': {
        'geo': 'autumn-training-series/venues/weymouth/geo.js',
        'origin': (-2.44, 50.585),
        'box': (-9000, -11000, 10000, 9800),      # 14 Dec v2: north + east to the White Horse and White Nothe cliffs; x0, y0, x1, y1 in local metres
        'lonlat': (-2.5675, 50.4969, -2.2985, 50.6840),
        'bng': (359500, 66000, 379500, 88000),       # EA LIDAR request box (EPSG:27700)
        'grid': 480,                                  # heightmap cells along the long side
        'labels': [
            ['Weymouth', -2300, -3350], ['Portland Harbour', 600, 300], ['WPNSA', -1275, 1500],
            ['Portland Bill', -1180, 8250], ['Chesil Beach', -5400, -400], ['Weymouth Bay', 1800, -2600],
            ['White Horse', 2520, -8120], ['Ringstead Bay', 6300, -5150], ['White Nothe', 8350, -4560], ['The Nothe', -1050, -2300],
        ],
        'figure': 'white-horse.json',                 # Osmington White Horse outline, OSM relation 18899260 (ODbL)
        'light': {'name': 'Portland Bill', 'xy': (-1183, 7906), 'height': 43, 'char': 'Fl(4) 20s'},
    },
    # 'poole': {...}   next: same keys + a 'tides' block (see PLAN.md)
}
