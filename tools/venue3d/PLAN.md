# 3D venue models: plan

Status 14 Dec 2026 (round 2): Weymouth & Portland, summer satellite colour, drag/zoom controls, box widened to the
White Horse + White Nothe cliffs; on the sign-off board, NOT on any page. Night stays off pages (James: not yet).
White Horse = crisp draped shape from OSM relation 18899260 (`white-horse.json`, also in meta.figure).
Place buttons (Harbour, Bay, White Horse, Cliffs, Portland Bill) live in venue3d.js SPOTS (or meta.spots).

Round 3 (15 Dec 2026, on the board, NOT committed/pushed): z14 imagery + luminance unsharp (same colours), day texture
WebP, land 1.2x (meta.exaggerate.land 2.64; baked shade kept at 2.2), White Horse = painted decal draped on the mesh with
the photo's horse painted out, swell layer from the guide's wave model (waves.py, waves-<SLICE>.png, drawn in the terrain
shader), sea LOD fans, desktop mesh 0.75x. Bench + shots: bench.py, shots.py. Full how-to: skill `venue3d`.

## Pipeline (per venue)
1. `venues.py`: box in local metres (same origin/axes as the venue's `geo.js`), lon/lat box, BNG box, labels, light.
2. `fetch.py <venue>` → `cache/<venue>/` (gitignored): EMODnet depths (WCS), EOX Sentinel-2 cloudless z13 tiles,
   EA LIDAR Composite DTM at 10 m (WCS, 4 km tiles; the service rate-limits hard, 429s: rerun later, it resumes).
   Fallback for land: OS Terrain 50 (`cache/os/terr50.zip`, whole GB, 162 MB, open; unzip the needed 10 km tiles to `cache/os/asc/`).
3. `build.py <venue>` → `autumn-training-series/venues/<venue>/3d/`: `height.png` (RG 16-bit, v = (h+60)*250),
   `day-4096|2048.jpg`, `night-2048|1024.jpg` (Sentinel-2 colour lifted for summer + hillshade, pale steep coast, sand fringe, turquoise→deep-blue sea, crisp coast + walls + White Horse),
   `meta.json` (box, grid, labels with ground heights, light, walls, credits). Uses EA tiles if present, else OS Terrain 50.
4. Stills (`still-<mode>-1280|750.webp`): headless Chromium (--use-angle=swiftshader) screenshot of the `.v3d` block in
   `venues/3d/preview.html` with copy/labels/UI hidden. Delete `cache/<venue>/emodnet.tif` whenever the box grows (it is
   cached and won't refetch; stale depth = stripy sea at the new edges).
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

## Wind lines (15 Dec, round 4)
- `wind.py` bakes `meta.wind` from the guide's own VENUE_EXPLORER (sectors, area fields, zones); `windcheck.py` proves
  direction + speed factors per slice. Client: floating streaks + ground shadows, CPU-moved particles (480 / 240),
  two instanced draws. Same slice buttons as the swell; "Wind" toggles the lines. The tidal-stream layer above can reuse
  this ribbon renderer (swap the speed rule for the tide field).

## Swell round 9 (18 Dec, on the board, NOT committed)
- Ocean look on top of the same phase texture (venue3d.js FRAG `swOcean`): Gerstner profile, phase-gradient direction
  (screen derivatives), NW-sun light + Fresnel + glint (desktop), troughs, short-crested sets, whitecaps on big crests,
  round-8 lip kept. Phones: `SWELL_LITE`. `?sw=1|2|3` strengths, `?swell=old` round 8. Bench: bench.py r8 r4
  (venue3d-r8.js = frozen round 8, local); bench.html also A/Bs oceanOn/oceanOff frame by frame.
- Not done: vertex displacement of the sea (GPU is vertex-bound; sea is LOD fans) and a scrolling normal-map chop
  (crossed sines read as a grid; one value-noise octave near the camera instead).

## Sea round 10 (18 Dec evening, on the board, NOT committed)
- Miniature world: swell drawn 2.4x shorter (`MINI`, `?mini=1..4`), slower by sqrt, upsampled x4; far crests fade
  instead of aliasing. Rounder: Gerstner Q halved, soft crest highlight instead of the white lip, whitecaps only on the
  biggest crests. Phones gain the sets, Fresnel, glint and the chop.
- Wind chop: `chop.py` (python tools/venue3d/chop.py weymouth; also patches meta.json 'chop') bakes chop-<SLICE>.png per
  wind slice: R = fetch factor (upwind distance over water to land/breakwater, rays +-10 deg, box edge = open sea),
  G = rebound band on the walls' windward faces. Shader: 3 short bands round meta.wind's bear (70/51/38 m, ~1-1.5 s),
  warped by a seeded random field JS writes into B, faded by pixel size, added to the swell slopes; rebound band runs
  back off the walls. `?chop=0` = off. Round 9's still micro-noise removed. Wind code untouched.
- Bench (bench.py r9 r4): desktop 14.0 -> 14.2 ms (level), phone 10.3 -> 9.5 ms; chop alone 1.3 / 0.8 ms.
- build.py runs chop.py after cfd.py. Later: chop direction is the slice bearing, not the CFD's
  local wind (could steer bands with wind-<SLICE>.png if James wants chop to bend with the land).

## Edge round (18 Dec, behind ?edge=1, on the board, NOT committed)
- Goal: the world carries on past the box instead of ending at navy. Research + recommendation: `EDGE-RESEARCH.md`.
- `edge.py weymouth [--fetch]` bakes a 45 km outer ring: OS Terrain 50 land, EMODnet depths (cache/<v>/emodnet-ring.tif),
  EOX s2cloudless 2016 z13/z12/z11 (cache/<v>/s2ring/; open sea comes back as a blank PNG). One texture in log-WARPED
  space (r past the box -> A ln(1 + r/A), A 3 km): 8.7 m/px at the seam, 140 m far out, ring-day-4096|2048.webp
  (540 / 191 KB), ring-height.png (256 wide, 117 KB), meta.edge. Same summer grade as build.py, then per-class mean/std
  matched to day-2048.webp on a strip 200-1500 m inside the box (gains within ~5% on land). build.py calls it when the
  ring cache exists.
- Viewer (`?edge=1`): pale haze (day #c9d9e5, night #1f2f4c) = exp distance haze + full by 36 km + a horizon blend
  (~5 deg below the horizon, past 8-24 km only); no box fade; ring mesh = a grid regular in warped space (5k verts phone,
  11k desktop) + a skirt under the detailed edge; seam vertices take the LOWEST detailed-edge point within a ring cell
  (else slits show the sky); swell + chop fade over the last ~2 km; sky = a screen quad from just under the horizon
  line, hidden when the horizon is off screen; camera far 60; rubber-band target (RB 1.1 km, springs back; reduced
  motion jumps); zoom-out capped at 1.3x the fitted view.
- Bench (bench.py r4 edge --runs 7): phone 9.7 -> 9.7 ms, desktop 14.7 -> 15.1 ms, ready-to-drag 602 -> 605 ms phone;
  +294 KB phone / +659 KB desktop after first frame. In-page: ring +0.3 ms phone / 0 desktop, sky 0. A sky DOME cost
  +1.0 / +1.2 ms even with no sky in view (dropped).
- Board: https://claude.ai/artifact/Y4iNBnzdjAED7jFfk2H8Ny (every place button, sea + inland, 375 + 1280, rubber test).
- 21 Dec (James: haze hid the areas he cares about; harsh land seam; White Horse bigger): haze now = distance PAST THE
  BOX (full 16 -> 40 km out) + aerial perspective capped at 30% + a horizon blend only in the last ~4 deg and past 18 km.
  Sky = same screen quad, pale horizon (#d3e2ec = haze) to blue (#5f97cf), faint warm glow toward the hillshade sun (NW).
  Seam = stitch strip: the ring stops one row out and every detailed edge vertex is zipped to that row by perimeter
  position (no step, no skirt); FRAG cross-fades the detailed picture into the ring picture over the last ~800 m.
  Bench (e1 = before, local venue3d-e1.js): phone 10.6 -> 10.5 ms, desktop 16.7 both (vsync), ring 11.4k -> 10.0k verts.
  White Horse (his photo + red circle): same centre, 5x wide x 1.3x north-south (the 5x land exaggeration stretched a
  true-shape decal tall and thin up the slope; squashing it gives the photo's wide squat figure), cream #ede7d4 + grey
  blotches + grain, soft light edge, 1024 canvas, 48x48 drape grid. `?horse=X,Y` to try other scales.
- Open for James: default or not, haze strength, height fog (not built, ask), swell fade near the Bill, night look
  (haze night colour set, not shot).

## 21 Dec round 5: calculate past the edge
- domain.py = one wide terrain grid (40 km past the box, OS Terrain 50 + EMODnet, cached). cfd.py, waves.py and chop.py all
  use it; only the results are cropped to the box. It reads the built height.png + meta.json, so for a NEW venue run
  build.py once, then cfd / waves / chop again. Delete cache/<venue>/wide-*.npz when the box or height.png changes.
- Tracers bunched at the box edge (99th percentile / median: N 5.3 -> 2.4, WSW 4.3 -> 2.0, NW 3.5 -> 1.9, E 2.7 -> 1.9).
- Swell height left in Weymouth Bay (1 = offshore): NW .30 -> .12, W .16, WSW .26, S .76, SE .93.
- Bakes: wind 24 directions 6 s, swell 24 in ~10 s (rays 25 s once, cached), chop 24 in 58 s (was ~1 h).
- Open for James: tracer style + slider numbers, swell fade amount, forecast panel on the guide, merge.

## 21 Dec round 6: level sea, exact coast (James: wind, swell and tracer 4 Vivid approved)
- Was: the sea was painted on the seabed mesh (depth x4), so banks stood up as humps, and triangles over the coast dragged blue up the cliffs.
- Now: all water at exactly 0 (depth lives in the colours). coast.py puts a signed distance to the painted coastline in the B channel of
  height.png / ring-height.png; cutCoast() in venue3d.js cuts every triangle along it, SHORE m inland (18 desktop, 26 phone, 90 ring).
- Check: no sea vertex off 0, no triangle across the coast, none flipped (desktop + phone). Frame cost level.
- Open: forecast panel on the guide?, Poole label, merge.
