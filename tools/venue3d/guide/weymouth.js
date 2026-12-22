/* The guide's wind rules (sectors, areas, James's light / more-breeze zones). Moved here from venues/weymouth/index.html on
   21 Dec 2026, when the page changed to the 3D map. wind.py bakes the map's wind from this file. */
/* Weymouth explorer setup. Metres from lon -2.44, lat 50.585 (x east, y south). */
    window.VENUE_EXPLORER = {
      geo: window.WEY_GEO,
      start: { area: "overview", dir: "WSW" },
      /* James 15 Nov: three slices, each snaps to one direction. SW–W is the start (most common).
         Restored 17 Nov: the 16 Nov change to NW–ENE / ENE–SW / SW–NW was never asked for. Matches WEYMOUTH-NOTES.md. */
      sectors: [
        { id: "N",   label: "NW–NE", from: 292.5, to: 67.5,  bear: 0,     name: "Northerly (NW to NE)" },
        { id: "SE",  label: "E–S",   from: 67.5,  to: 202.5, bear: 135,   name: "South-easterly (E to S)" },
        { id: "WSW", label: "SW–W",  from: 202.5, to: 292.5, bear: 247.5, name: "West-south-westerly (SW to W)" }
      ],
      overviewHint: "Tap the harbour or the bay to zoom in",
      overview: { x: 1200, y: 900, span: 15500 },
      areas: {
        harbour: { label: "Portland Harbour", flag: "P", tag: "area-harbour", x: 300, y: 450, span: 5000, hx: 250, hy: 350, layer: "wind",
                   seed: [500, 300], exit: "bay", hint: "Tap or drag past the wall for the bay",
                   field: { WSW: { gain: .6 }, "*": { gain: 0 } },
                   /* James's sketch, 16 Nov (drawn on the harbour view in a WSW): lighter in Portland's shadow along the
                      south wall and out past it, and in under the north shore; more breeze off the WPNSA / Osprey side. */
                   zones: { WSW: [
                     { k: "light", p: [1633,4000, 1400,3440, 1279,2877, 964,2395, 704,2021, 246,2080, -295,2043, -560,1890, -745,1530, -581,1461, -236,1449, 527,1175, 862,1561, 1180,1692, 1300,1729, 1621,2121, 1876,2628, 2162,3210, 2327,3711] },
                     { k: "light", p: [-2117,-19, -2198,-318, -1818,-669, -1383,-1096, -863,-1531, -748,-1886, -707,-2209, -132,-2510, 51,-2175, -306,-1877, -549,-1618, -919,-1245, -1423,-772, -1815,-346, -1977,-104] },
                     { k: "more",  p: [-506,1430, -779,1237, -948,957, -357,737, 54,671, 477,846, 900,1020, 1460,1312, 1740,1459, 1590,1626, 1167,1767, 877,1555, 533,1190, -152,1440] }
                   ] } },
        bay:     { label: "Weymouth Bay", flag: "W", tag: "area-bay", x: 2700, y: -1200, span: 9500, hx: 3300, hy: -2600, layer: "waves", field: { "*": { gain: 0 } },
                   exit: "harbour", hint: "Tap the harbour to go back in" }
      },
      labels: [
        { t: "Weymouth", x: -1700, y: -3600, k: "big" }, { t: "Portland", x: -500, y: 4300, k: "big" },
        { t: "Portland Bill", x: -1200, y: 8500 }, { t: "Chesil Beach", x: -3900, y: 300 },
        { t: "The Nothe", x: -300, y: -2550 }, { t: "WPNSA", x: -1150, y: 1250, k: "spot" },
        { t: "North Ship Channel", x: 568, y: -1137, k: "spot" }, { t: "East Ship Channel", x: 1706, y: -59, k: "spot" }, { t: "Weymouth Bay", x: 4200, y: -3600, k: "sea", zoom: true },
        { t: "English Channel", x: 3600, y: 6600, k: "sea" }
      ],
      waveBox: [-12600, -12800, 15000, 14600], waveCell: 70, waveLength: 650, waveSpeed: 7,
      waveAmp: { WSW: 1, SE: .7, N: .2 },
      /* harbour entrances, wall end to wall end (from geo.js): closed for the swell, so none gets in or leaks back out */
      gates: [[538, -1236, 598, -1037], [1579, -92, 1834, -26], [1383, 1710, 1262, 1743], [830, 1935, 760, 1990], [-670, -1863, -740, -1900]]
    };
