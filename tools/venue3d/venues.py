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
            ['White Horse', 2510, -8185], ['Ringstead Bay', 6300, -5150], ['White Nothe', 8350, -4560], ['The Nothe', -1050, -2300],
        ],
        # 21 Dec (James): clickable label out in the edge ring (?edge=1) -> the camps page; xy = local metres (Poole Harbour)
        'links': [{'t': 'Poole Harbour', 'sub': 'Our training base', 'href': '/camps/', 'xy': [31820, -12470], 'h': 0}],
        # 21 Dec: ECMWF forecast points (forecast.py): wind at Portland Harbour, waves offshore SW of the Bill (open water)
        'forecast': {'wind': [-2.44, 50.58], 'sea': [-2.5, 50.5]},
        'figure': 'white-horse.json',                 # Osmington White Horse outline, OSM relation 18899260 (ODbL)
        'light': {'name': 'Portland Bill', 'xy': (-1183, 7906), 'height': 43, 'char': 'Fl(4) 20s'},
        # swell layer (waves.py): sectors, gates and labels from the Weymouth guide's VENUE_EXPLORER; box is unused since 21 Dec (domain.py)
        'waves': {
            'box': (-12600, -12800, 15000, 14600), 'cell': 70, 'out_cell': 70, 'length': 650,
            'sectors': [('WSW', 247.5), ('SE', 135), ('N', 0)],
            'labels': {'WSW': 'SW–W', 'SE': 'E–S', 'N': 'NW–NE'},
            'amp': {'WSW': 1, 'SE': .7, 'N': .2}, 'start': 'WSW',
            'ref': (-4240, 9400),      # where the forecast wave height belongs (forecast 'sea', kept just inside the box)
            'points': {'bay': (4500, -3500), 'bay entrance': (3000, 1500), 'bill': (-1183, 8900), 'chesil': (-5500, 1500), 'east': (9000, 2000)},
            # a swell from off the land starts at the coast: north-ish = all of it, NW = Lyme Bay's, NE = the coast east of Weymouth
            'offland': [((325, 35), (-60000, 60000)), ((280, 325), (-60000, -3000)), ((35, 80), (3000, 60000))],
            'seed': (500, 300),        # inside Portland Harbour: closed to the swell, like the guide
            'gates': [(538, -1236, 598, -1037), (1579, -92, 1834, -26), (1383, 1710, 1262, 1743), (830, 1935, 760, 1990), (-670, -1863, -740, -1900)],
        },
        # 16 Dec: basic CFD wind (cfd.py): thin-layer flow under a lid 20% above the Bill (= the Isle of Portland's top)
        'cfd': {
            'cell': 100,
            'bill_box': (-2000, 2200, 2200, 8600),        # the Isle of Portland: its highest ground sets the lid
            'harbour': (-1700, -1900, 1900, 2100),        # Portland Harbour, sea cells only
            'harbour_left': (-1700, 200, 0, 2100),        # its left (west) side, nearest the Bill: Osprey Quay / Chesil end
            'points': {'bay': (4500, -3500), 'harbour': (200, -200), 'marina': (-900, 1500), 'chesil': (-2600, 1500),
                       'off Bill': (-1183, 8600), 'east harbour': (1400, 400)},
        },
    },
    # 'poole': {...}   next: same keys + a 'tides' block (see PLAN.md)
}
