# Making the 3D venue feel endless (18 Dec 2026)

The Weymouth & Portland model is a 19 x 21 km box. Today the terrain fades to navy at its edge (`fade` in the terrain
shader) and the fog and background are the same navy, so the model reads as a tile floating in the dark. Games and 3D
maps never show where their world ends. They use a few cheap tricks together. Below: what each trick is, what it costs on
a phone GPU (our phone tier, Intel HD 530 as the stand-in: about 0.04 ms per 1,000 vertices, ALU almost free, extra
texture reads and overdraw are what cost), and where it comes from.

## 1. Distance fog and aerial perspective
Far things get paler and bluer until they match the sky. Real air does it (Rayleigh scattering), so the eye reads it as
"far away", never as "the end".
- How: per pixel, `f = 1 - exp(-(dist - start) / length)`, colour = mix(scene, haze, f). Exponential, not linear: it
  never shows a hard "fog wall" line.
- Phone cost: one `exp` and a mix per pixel, already in our shader (we use a smoothstep). Effectively free.
- References: three.js `Fog` / `FogExp2` (threejs.org/docs, Scene fog); Mapbox GL JS `setFog` (range, color,
  high-color, horizon-blend; docs.mapbox.com/mapbox-gl-js/style-spec/fog); Inigo Quilez, "Better fog"
  (iquilezles.org/articles/fog), which also covers sun-tinted fog.

## 2. Sky and horizon gradient matched to the fog
The sky's colour at the horizon must equal the fog colour, so far land and sky meet with no seam. Above that the sky
deepens to blue.
- How: a large sphere round the camera, coloured by the view direction's height: haze at the horizon, blue overhead.
  Drawn after the terrain with the depth test on, so only pixels the terrain doesn't cover are shaded.
- Phone cost: a few hundred vertices; only the uncovered sky pixels are shaded (most of our views show little or no
  sky: the camera looks down at 20 to 40 degrees). Negligible.
- References: three.js example `webgl_shaders_sky` (Preetham model); Preetham, Shirley & Smits, "A Practical Analytic
  Model for Daylight" (SIGGRAPH 1999); Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering
  Technique" (EGSR 2020, used in Unreal's Sky Atmosphere). Mapbox's `horizon-blend` is the same idea as a single knob.

## 3. Low-detail outer terrain ring (far LOD, far-field mesh, skirt)
Past the detailed area, a coarse mesh with a coarse picture carries the land and sea on. It only has to hold up through
haze, so it can be very cheap: cells hundreds of metres to kilometres wide, imagery at 25 to 100 m a pixel.
- How: detail falls with distance from the box (geometry clipmaps / quadtree LOD). A skirt (a short curtain hanging from
  the detailed mesh's edge) hides cracks where coarse meets fine.
- Phone cost: the vertices are the cost. Dense near the box and coarse far away, a ring 45 km wide needs only a few
  thousand vertices (~0.1 to 0.3 ms). One texture read per pixel, on pixels that were flat navy before.
- References: Losasso & Hoppe, "Geometry Clipmaps" (SIGGRAPH 2004) and Asirvatham & Hoppe, GPU Gems 2 ch. 2; Ulrich,
  "Rendering Massive Terrains using Chunked Level of Detail Control" (SIGGRAPH 2002 course); CesiumJS / 3D Tiles
  screen-space error (`maximumScreenSpaceError`): coarse tiles further out, the same thing Google Earth does.

## 4. Sea that runs to the horizon
Open water has no edge in real life, so it must not have one here. Games use a huge plane, or a grid that follows the
camera, and let fog swallow the far end.
- How: the ring's sea is part of the coarse mesh, coloured from real depths with the same palette as the model, out to
  45 km; the sky's below-horizon colour is the haze, so even past that nothing shows.
- Phone cost: as the ring (no extra draw). A camera-following animated ocean would cost more; not needed here.
- References: three.js example `webgl_shaders_ocean` (a 10,000-unit `Water` plane); Johanson, "Real-time water
  rendering: introducing the projected grid concept" (Lund University thesis, 2004); Crest Ocean System (Unity, open
  source): concentric LOD rings that follow the camera.

## 5. Soft camera bounds (rubber band)
The camera can't leave the area, but it never hits a wall: dragging past the edge gets heavier, and letting go springs
back.
- How: the drag moves a "raw" position; the shown position is the edge plus `L * (1 - 1 / (1 + over / L))` (iOS-style:
  approaches L, never passes it); on release it eases back to the edge.
- Phone cost: CPU only, a few lines per frame. None on the GPU.
- References: Motion "Drag Constraints" / `dragElastic` (motion.dev/examples); Leaflet `maxBoundsViscosity`
  (leafletjs.com reference, 0 = soft, 1 = solid); Google Maps JS `restriction` with `strictBounds: false`; Apple
  UIScrollView rubber-banding (the formula above is the widely used reconstruction of it).

## 6. Height fog (haze that changes with height)
Thicker low down, thinner up high: valleys fill with mist, hill tops stand out, the far coast sits in haze. Matches
James's "slightly misty" idea.
- How: analytic integral along the view ray of density `a * exp(-b * height)` (closed form, no ray marching).
- Phone cost: one more `exp` and a divide per pixel: small (~0.1 ms at phone resolution). Volumetric (ray-marched) fog
  would be far too heavy; not proposed.
- References: Unreal Engine "Exponential Height Fog" (docs.unrealengine.com); Godot 4 `Environment` fog height /
  height density; Quilez, "Better fog" (height-based section).

## Recommendation: haze + matched sky + coarse ring + soft stop (behind `?edge=1`)
One combined set, each piece small, and together they remove every place where the world visibly ends:

1. **Pale haze instead of navy.** Exponential distance haze in the terrain, wall and ring shaders (same uniforms), in a
   pale summer blue-grey. It starts a little beyond the view target and reaches full haze by ~38 km, so the ring's far
   edge (45 km out) is never seen. The box-edge `fade` goes (only with the flag).
2. **Sky dome** whose horizon colour is the haze colour and whose top is a soft blue, drawn last with depth test (only
   uncovered pixels). Scene background = haze.
3. **Outer ring, 45 km all round**, baked by a new `tools/venue3d/edge.py` (does not touch build.py's output):
   - heights: OS Terrain 50 on land (already on disk), EMODnet depths at sea (one more small WCS request for the wider
     area); imagery: EOX Sentinel-2 cloudless 2016 (CC BY, the same layer), z13 near the box, z12 to ~12 km, z11 beyond.
   - one texture in a **log-warped** space: full density at the box edge (~9 m/px desktop, ~17 m phone), falling to
     ~100 m a pixel 40 km out. A mesh that is a regular grid in that same warped space is automatically dense at the
     seam and coarse far away (~6k vertices desktop, ~3k phone).
   - same summer grade and sea palette as build.py, then matched to the real day texture on a strip just inside the
     box, so the seam doesn't show a colour step. Night = the same moonlit transform in the shader.
   - a skirt under the detailed mesh's edge hides the coarse/fine cracks.
   - loaded after the first frame, so ready-to-drag time doesn't change.
4. **Swell and chop fade out over the last ~1 km inside the box** (the ring's sea is still water, so crests that stop at
   a straight line would give the edge away).
5. **Rubber-band bounds**: the view target can be dragged up to ~1 km past the box, getting heavier, and springs back
   on release; zoom-out capped at 1.3x the fitted view so the camera stays near the box. Reduced motion: no spring (the
   3D model is not loaded at all under reduced motion today, so this is belt and braces).

Not built yet, needs James's yes: **height fog** (item 6). It would sit on top of (1) with two knobs (density, height
fall-off).

Phones: if the ring costs too much, phones fall back to haze + sky only (no ring), which already removes the navy edge.
