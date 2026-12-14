# 3D venue models: plan

Status 14 Dec 2026: Weymouth & Portland built (day + night), on a sign-off board, NOT on the site.

## Pipeline (per venue)
1. `venues.py`: box in local metres (same origin/axes as the venue's `geo.js`), lon/lat box, BNG box, labels, light.
2. `fetch.py <venue>` → `cache/<venue>/` (gitignored): EMODnet depths (WCS), EOX Sentinel-2 cloudless z13 tiles,
   EA LIDAR Composite DTM at 10 m (WCS, 4 km tiles; the service rate-limits hard, 429s: rerun later, it resumes).
   Fallback for land: OS Terrain 50 (`cache/os/terr50.zip`, whole GB, 162 MB, open; unzip the needed 10 km tiles to `cache/os/asc/`).
3. `build.py <venue>` → `autumn-training-series/venues/<venue>/3d/`: `height.png` (RG 16-bit, v = (h+60)*250),
   `day|night-1024|2048.jpg` (baked hillshade, chart-blue palette, imagery as light/dark detail, crisp coast + walls),
   `meta.json` (box, grid, labels with ground heights, light, walls, credits). Uses EA tiles if present, else OS Terrain 50.
4. Stills (`still-<mode>-1280|750.webp`): headless Chromium screenshot of `venues/3d/preview.html` (scratch script `stills.py`).
5. Page: `<div class="v3d" data-venue3d="/venues/<venue>/3d/" data-mode="day|night">` + still `<picture>`, `venue3d.css`,
   `<script type="module" src="/venues/3d/venue3d.js">`. three.js r170 vendored at `/assets/vendor/three-0.170.min.js` (MIT),
   loaded only when the block nears the screen; reduced motion / no WebGL keep the still.

## Poole Harbour (next)
- Coastline: no `venues/poole/geo.js` yet. Fetch OSM `natural=coastline` + harbour islands (Brownsea, Round, Long, Green,
  Furzey) + training walls/chain-ferry slipways with the same generator approach as Weymouth (Overpass, ODbL credit).
- Box: about x -9 km .. +6 km around Poole Bridge/Sandbanks; include the Swash channel and Studland Bay.
- Depths: EMODnet is ~115 m, too coarse for the harbour channels. Use UKHO INSPIRE bathymetry (ADMIRALTY Marine Data
  Portal, OGL) for Poole Harbour surveys at 2–4 m; resample to the 10 m grid. Intertidal flats matter: keep heights
  relative to chart datum and store `meta.datumOffset` so a tide height can flood/drain the flats in the shader
  (water plane at y = tideHeight; flats show as sand when dry).
- Labels: Poole, Sandbanks, Brownsea Island, Poole Yacht Club (gold), Harbour entrance, Studland, Old Harry.

## Tidal-stream particles (later, Poole first)
- Data: a vector field per half-hour relative to HW Poole (or HW Portsmouth), u/v in knots on a coarse grid
  (e.g. 60x60 over the box). Sources to check: the Race Navigator tidal models (bts-race-navigator plugin has
  Poole + Portland), ADMIRALTY tidal diamonds as anchors; store `tides.json` = {grid, times[], u[][], v[][]}.
- Render: a `THREE.Points` layer of ~3–6k particles (phones ~2k) advected on the CPU each frame by bilinear
  sampling of the current time slice (lerp between slices), respawned at random wet cells after ~4–8 s; trails via
  short line segments or by fading a render target. Hook: `venue3d.js` build() keeps `scene`, `toW`, `hAt`; add an
  `addLayer(scene, ctx)` export that a `tides.js` module can call so the base model stays light.
- UI: a small time scrubber (HW −6 … +6) and "now" from the real tide time; off under reduced motion (show arrows).
- Portland version: the same layer works for the Portland Race and the harbour entrances once a field exists.
