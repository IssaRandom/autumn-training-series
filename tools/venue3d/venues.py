"""Venue boxes for the 3D models. Local metres: origin = geo.js origin, x east, y south (same as WEY_GEO)."""

VENUES = {
    'weymouth': {
        'geo': 'autumn-training-series/venues/weymouth/geo.js',
        'origin': (-2.44, 50.585),
        'box': (-9000, -6500, 6000, 9800),          # x0, y0, x1, y1 in local metres
        'lonlat': (-2.567, 50.4969, -2.355, 50.6435),
        'bng': (359500, 66000, 375500, 83500),       # EA LIDAR request box (EPSG:27700)
        'grid': 384,                                  # heightmap cells along the long side
        'labels': [
            ['Weymouth', -2300, -3350], ['Portland Harbour', 600, 300], ['WPNSA', -1275, 1500],
            ['Portland Bill', -1180, 9150], ['Chesil Beach', -5400, -400], ['Weymouth Bay', 1800, -2600],
        ],
        'light': {'name': 'Portland Bill', 'xy': (-1183, 7906), 'height': 43, 'char': 'Fl(4) 20s'},
    },
    # 'poole': {...}   next: same keys + a 'tides' block (see PLAN.md)
}
