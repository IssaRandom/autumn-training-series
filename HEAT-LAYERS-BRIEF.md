# Volos heat scene: layer brief for the artist

This is for an animated scroll scene on a website. We already have two layers from you:
- **Sky/sea backdrop**: 1280 × 2000. Navy at the top, then summer sky, distant hills, the sea, and navy again at the bottom.
- **Island cutout**: 1448 × 1086, transparent. Green hills, white cliffs, a beach and two houses.

Everything below has to sit on those two layers and look like part of the same painting.

## Rules for every layer
- **Style:** match the island exactly. Painted digital illustration, soft gradients, fine texture, no outlines. No text, no people, no logos.
- **Camera:** match the reference composite. It's a high aerial view looking down about 25–30°, and the sea horizon falls at 37% of the image height.
- **Light:** a bright midday summer sun, high and slightly front-left, the same as on the island. Cliffs facing us are bright, and soft shadows fall to the right and back.
- **Colours (from the reference):**
  - deep sea `#012050`
  - sea near the horizon `#56AFEA`
  - bay turquoise `#02B7BC`
  - sky `#6AC0FE`
  - sand `#FEEFCE`
- **Export:** PNG-24 with a real transparent background (no white or checkerboard baked in), sRGB, at the exact pixel sizes given.
- **Filenames:** as listed below.

---

## 1. `heat-bay.png`: the turquoise bay water (most important)
- **Canvas:** 1448 × 1086, the same canvas as the island cutout and lined up pixel-for-pixel, so the island sits exactly on top of it.
- **Contents:** only the water in and around the bay, as in the reference composite:
  - clear turquoise shallows (`#02B7BC`, lighter near the sand);
  - darker patches of seagrass and rock under the water;
  - a few submerged boulders at the foot of the left cliffs.
- **Edges:**
  - **Top edge:** follows the beach and cliff line, running about 20 px *under* the island so no gap ever shows.
  - **Outer edges:** fade from turquoise through teal to fully transparent over about 80 px, so the bay melts into the deep blue sea behind it.
- **Extent:** from the left rocky point to the right edge of the canvas.
- **Leave out:** boats, foam, the island itself, sky.

## 2. `heat-foam.png`: shoreline foam
- **Canvas:** 1448 × 1086, lined up with the island in the same way.
- **Contents:** only thin broken white foam lines (1–4 px wide), at 70–90% white:
  - where the water meets the beach;
  - around the rocks at the foot of the cliffs.
- **Nothing else.** We'll make it pulse gently, like little waves lapping.

## 3. `heat-yacht-a.png`, `heat-yacht-b.png`, `heat-yacht-c.png`: yachts at anchor
- **Canvas:** 480 × 360 each, transparent. One yacht per file.
- **The boat:** a 10–12 m cruising yacht with a white hull and its sails put away (bare mast, and the boom with a navy sail cover). Seen from the same aerial angle as the reference.
  - **a:** side-on, bow pointing left
  - **b:** side-on, bow pointing right
  - **c:** three-quarter view, bow towards the viewer
- **Framing:**
  - the boat fills about 70% of the width;
  - the waterline is flat and level at y = 280 px, and the bottom 80 px is only the reflection.
- **Reflection:** a soft, semi-transparent reflection or shadow under the hull (30–40% opacity, white/grey). It must not have turquoise water painted behind it, because the boats will sit on both turquoise and deep blue water.

## 4. `heat-yacht-sailing.png`: one yacht under sail, far away
- **Canvas:** 360 × 440, transparent.
- **The boat:** white mainsail and jib, heeling slightly, with a short white wake trailing to the left. Same aerial angle.
- **Size on screen:** it will be quite small near the horizon, so keep the shapes bold and simple.

## 5. `heat-wave-1.png` to `heat-wave-4.png`: little waves
- **Canvas:** 240 × 80 each, transparent.
- **Contents:** one small painted wave mark per file:
  - **1:** a single crest
  - **2:** a double crest
  - **3:** a short flat ripple
  - **4:** a small cluster of sparkles
- **Colours:** white highlight on top (about 80%) with a soft blue shadow underneath (`#0B4FA0` at about 40%).
- **How we use them:** dozens are scattered over the sea at different sizes, and each fades in and out.

## 6. `heat-glitter.png`: sun sparkle on the water
- **Canvas:** 2560 × 320, transparent.
- **Tiling:** must repeat seamlessly left to right (the left edge continues the right edge).
- **Contents:** sparse sun sparkles (tiny white flecks and short horizontal glints). Densest in the top 30%, thinning to nothing at the bottom.
- **How we use it:** it sits just below the horizon and drifts slowly sideways.

## 7. `heat-dolphin.png` and `heat-splash.png`: a leaping dolphin
- **`heat-dolphin.png`:**
  - **Canvas:** 900 × 520, transparent.
  - **Contents:** one bottlenose dolphin, whole body, side profile facing right, body roughly level (we rotate it through the leap in code).
  - **Colours:** slate blue-grey back, paler belly, a sun highlight along the back from the top-left. No water or splash in this file.
- **`heat-splash.png`:**
  - **Canvas:** 700 × 360, transparent.
  - **Contents:** a white water splash seen side-on, a crown shape with droplets.
  - **Framing:** the water line is flat at y = 320 px.

## 8. `heat-island-phone.png`: the island for phone screens
- **Canvas:** 1086 × 1448 portrait, transparent. Same treatment as the current cutout (no water).
- **Composition:** the same island, recomposed for a tall screen:
  - the bay, beach and white houses sit in the middle third;
  - the left white cliffs and the right-hand peak are both still in frame (crop tighter or narrow the island).
- **Horizon:** on this canvas it falls at 30% of the height, and the peak may rise above it.
- **Optional:** a matching `heat-bay-phone.png` and `heat-foam-phone.png` lined up to it, briefed the same way as layers 1 and 2.

## 9. `heat-sun.png`: heat glow (optional)
- **Canvas:** 1600 × 1000, transparent.
- **Contents:**
  - a warm sun glow from the top-right corner (core `#FFF6D8`, through `#FFD9A0`, to transparent), with no hard sun disc;
  - a faint warm haze band across the bottom 25% (`#FFE3B0` at about 25%).
- **How we use it:** it fades in as the thermometer on the page climbs to 40 °C.

---

## Priority
1. Bay water (1)
2. Yachts at anchor (3)
3. Foam (2)
4. Phone island (8)
5. Waves and glitter (5, 6)
6. Dolphin (7)
7. Sailing yacht (4)
8. Heat glow (9)

If budget is tight, layers **1, 3 and 8** make the biggest difference.
