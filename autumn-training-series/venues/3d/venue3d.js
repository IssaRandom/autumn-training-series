/* 3D venue model (three.js). Usage:
     <div class="v3d" data-venue3d="/venues/weymouth/3d/" data-mode="day|night">
       <img class="v3d-still" src="/venues/weymouth/3d/still-day.webp" alt="">
     </div>
     <script type="module" src="/venues/3d/venue3d.js"></script>
   Loads three.js + the baked data only when the block comes near the screen. Reduced motion or no WebGL:
   the still image stays. Day renders only while the camera moves; night runs while on screen (the light).
   Explore: drag to move, right-drag / two fingers to turn and tilt, wheel / pinch to zoom, place buttons fly there.
   On touch screens the page keeps scrolling until "Explore the 3D map" is tapped.
   15 Dec (round 3): WebP day texture from the sharper z14 imagery, land 1.2x taller (meta.exaggerate), the White Horse
   as a painted decal draped exactly on the mesh, and an exaggerated swell layer from the venue guide's own wave model
   (waves-<slice>.png, tools/venue3d/waves.py): sharp lit crest at the front, soft tail behind, so the direction reads.
   15 Dec (wind): the guide's wind lines as floating streaks with ground shadows (meta.wind from tools/venue3d/wind.py),
   same slice buttons as the swell, "Wind lines" toggles them.
   Day redraws at ~30 fps while the swell runs and full rate while moving; off screen it stops.
   15 Dec (Sculta): the breakwaters are solid rubble-mound walls modelled with Sculta (tools/venue3d/props.py -> walls.bin:
   footprint lofted toe -> waterline -> shoulder -> crest, strict watertight check, light baked from the NW), and the swell
   now surges up their seaward slopes as each crest arrives (same phase texture, so it lands with the crests). Flights
   between places lift and swoop instead of sliding at one height.
   Data: tools/venue3d/build.py. Tidal-stream particles (Poole) plug into addLayer() later, see tools/venue3d/PLAN.md. */
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PHONE = matchMedia('(max-width: 760px)').matches;
// swell look (round 9): Gerstner sharpness Q, slope tilt, sun glint, foam. Phones use a first-order Gerstner step (SWELL_LITE).
// 18 Dec round 10 (James: crests too peaked): Q roughly halved (.65 -> .3 at level 2), so the profile is close to a sine.
const SW_LEVELS = { 1: [.2, .32, .6, .7], 2: [.3, .48, 1, 1], 3: [.4, .68, 1.5, 1.25] };
const SWQ = new URLSearchParams(location.search), SW_OLD = SWQ.get('swell') === 'old', SW_LEVEL = SW_LEVELS[SWQ.get('sw')] ? SWQ.get('sw') : 2;
// round 10: miniature world. MINI = how many times shorter than the guide's swell (650 m) the crests are drawn, so many
// more show across the box and it reads as a model (?mini=1..4; ?swell=old keeps round 8's real scale). Short-period
// wind chop rides on top, grown with fetch (chop-<SLICE>.png, tools/venue3d/chop.py); ?chop=0 turns it off for A/B.
const MINI = SW_OLD ? 1 : Math.min(Math.max(+SWQ.get('mini') || 2.4, 1), 4), CHOP = !SW_OLD && SWQ.get('chop') !== '0';
// chop bands round the wind: [angle off the wind (deg), wavelength (m), slope]. Uneven wavelengths and spread angles, and
// a value-noise warp in the shader, so they never lock into a grid (round 9's crossed sines read as diamonds).
// Toy-scale period T = 0.18 sqrt(wavelength m) s: 1.5 s .. 1.1 s, so it visibly runs downwind.
const CHOP_BANDS = [[-20, 70, .15], [3, 51, .19], [17, 38, .13]], CHOP_REB = [180 - 38, 44, .22];   // rebound: off the wall, back upwind
// 18 Dec (edge round): ?edge=1 = the world carries on past the box (tools/venue3d/EDGE-RESEARCH.md): pale exponential haze
// instead of navy, a sky whose horizon is the haze colour, a coarse land + sea ring 45 km wide (edge.py: ring-day-*.webp,
// ring-height.png, meta.edge) and a rubber-band stop at the box edge. Without the flag nothing changes.
const EDGE = SWQ.get('edge') === '1' || !!document.querySelector('[data-venue3d][data-edge="1"]');   // or data-edge="1" on the block
const HAZE = { day: [0xd3e2ec, 0x5f97cf], night: [0x1f2f4c, 0x061430] };   // haze (= horizon), sky overhead
// 21 Dec (James: "the haze obscures the areas I am interested in"): haze is now mostly about distance PAST THE BOX, not
// from the camera. (1) a light aerial perspective, capped at 30% (hazeL long), so far hills keep their colour; (2) full
// haze only out in the ring, 40% -> 100% of fogFar km past the box (the ring's far edge is never seen); (3) a narrow
// horizon blend (last ~4 degrees under the horizon, only past 18-40 km) so the sea meets the sky softly, not on a hard line.
const HAZE_GLSL = /* glsl */`
  uniform vec2 bHalf;
  float hazeF(float d, vec3 w) {
    float up = normalize(w - cameraPosition).y;
    float past = length(max(abs(w.xz) - bHalf, 0.0));   // km past the detailed model's box
    float air = 0.3 * (1.0 - exp(-max(d - fogNear, 0.0) / hazeL));
    return max(max(air, smoothstep(fogFar * 0.4, fogFar, past)), smoothstep(-0.075, -0.004, up) * smoothstep(18.0, 40.0, d));
  }`;
// 21 Dec round 6: James picked 4, Vivid (now the default).
// Tracer looks, 0 = the first one, 1 = outlined (James's favourite of round 4, "but a little cartooning"). 21 Dec round 5: 2.. are
// steps between the two, most with no outline. w = width x, lo / hi = narrowest / widest on screen (CSS px, whole ribbon),
// len = length x, den = how many; vib = colour strength (0 near white .. .5 the old colours .. 1 vivid), op = opacity,
// ink = strength of the dark edge (0 = none), core = share of the width that is colour (the rest is the dark edge, which
// always fades outwards), soft = how much of the colour's own edge is feathered (0 crisp .. 1 all of it).
// Pick with ?tracer=0..9, data-tracer="n" on the block, or el.v3d.setTracer(n) / el.v3d.wind.tuneTracer({ op: .6 }) live.
const TRACERS = [{ n: 'Before', w: 1, lo: 0, hi: 0, len: 1, den: 1 }, { n: 'Outlined', w: 2.2, lo: 5.5, hi: 10, len: 1.1, den: .8 },
  { n: 'Hairline', w: 1.9, lo: 4.5, hi: 8, len: 1.1, den: .85, vib: .8, op: .95, ink: .5, core: .72, soft: .15 },
  { n: 'Soft shadow', w: 2.2, lo: 5.5, hi: 10, len: 1.15, den: .8, vib: .75, op: .9, ink: .38, core: .58, soft: .45 },
  { n: 'Vivid', w: 1.3, lo: 3, hi: 5.5, len: 1.1, den: .85, vib: 1, op: .95, ink: 0, core: 1, soft: .35 },
  { n: 'Natural', w: 1.3, lo: 3, hi: 5.5, len: 1.15, den: .9, vib: .5, op: .85, ink: 0, core: 1, soft: .5 },
  { n: 'Sheer', w: 1.7, lo: 4, hi: 7.5, len: 1.25, den: .85, vib: .9, op: .5, ink: 0, core: 1, soft: .6 },
  { n: 'Fine', w: .9, lo: 2, hi: 3.6, len: 1.3, den: 1.1, vib: .9, op: .95, ink: 0, core: 1, soft: .3 },
  { n: 'Pale', w: 1.4, lo: 3.4, hi: 6, len: 1.2, den: .85, vib: .12, op: .85, ink: .2, core: .62, soft: .5 },
  { n: 'Whisper', w: 1.2, lo: 2.8, hi: 5, len: 1.35, den: 1, vib: .35, op: .55, ink: 0, core: 1, soft: .7 }];
const THREE_URL = new URL('../../assets/vendor/three-0.170.min.js', import.meta.url).href;
let threeP = null;

function hasGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}

// 22 Dec: every map file gets three goes. A dropped phone signal used to leave the still picture for good, and in Chrome a read
// that joins a preload still on its way can fail right at the end (the second go then comes straight from the browser's store).
async function grab(url, as = 'blob') {
  for (let k = 0; ; k++) {
    try { const r = await fetch(url); if (!r.ok) throw Object.assign(new Error(url + ' ' + r.status), { gone: r.status < 500 }); return await r[as](); }
    catch (e) { if (k === 2 || e.gone) throw e; await new Promise(f => setTimeout(f, k * 900)); }
  }
}

// 22 Dec: pictures are unpacked off the main thread (createImageBitmap). As an <img> the browser unpacked them while handing
// them to the graphics card, which froze the page for a second or more. Same pixels: no colour conversion, flipped here.
async function picture(THREE, url) {
  try {
    const bmp = await createImageBitmap(await grab(url), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const t = new THREE.Texture(bmp); t.flipY = false; t.needsUpdate = true; return t;
  } catch (e) { return new THREE.TextureLoader().loadAsync(url); }   // browsers without those options
}

async function heights(url, wave) {
  const blob = await grab(url);
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  const px = x.getImageData(0, 0, c.width, c.height).data, out = new Float32Array(c.width * c.height);
  if (wave) {   // waves-<slice>.png: travel time (m) in RG, amplitude 0..1 in B
    const a = new Float32Array(out.length);
    for (let k = 0; k < out.length; k++) { out[k] = px[k * 4] * 256 + px[k * 4 + 1]; a[k] = px[k * 4 + 2] / 255; }
    return { w: c.width, h: c.height, t: out, a };
  }
  const shore = new Float32Array(out.length);   // B: signed steps to the coast, land +, sea - (tools/venue3d/coast.py)
  for (let k = 0; k < out.length; k++) { out[k] = (px[k * 4] * 256 + px[k * 4 + 1]) / 250 - 60; shore[k] = px[k * 4 + 2] - 128; }
  return { w: c.width, h: c.height, d: out, shore };
}

// 21 Dec round 6 (James: land and sea "not at the same level", parts of the sea higher): the sea used to be painted on the
// seabed (4x depth), so banks stood up as humps, and every triangle over the coast dragged a strip of sea up the cliff.
// Now all water is at exactly 0 and triangles that cross the coast are cut along it, the cut also at 0.
// V = vertex list {p: [x, y, z...], u: [u, v...], d: [signed distance to the coast...]}, I = triangles, at(ux, uv) = the
// distance anywhere. Returns the new triangles; adds the cut points to V; cuts maps an edge to its cut point.
function cutCoast(V, I, at) {
  const out = [], cuts = new Map(), n0 = V.d.length;
  const cut = (a, b) => {
    const key = Math.min(a, b) * n0 + Math.max(a, b); let c = cuts.get(key); if (c != null) return c;
    let lo = V.d[a] > 0 ? a : b, hi = lo === a ? b : a, t0 = 0, t1 = 1;   // lo = the land end; halve towards the painted shoreline
    const U = V.u, uu = t => U[lo * 2] + (U[hi * 2] - U[lo * 2]) * t, vv = t => U[lo * 2 + 1] + (U[hi * 2 + 1] - U[lo * 2 + 1]) * t;
    for (let k = 0; k < 7; k++) { const t = (t0 + t1) / 2; if (at(uu(t), vv(t)) > 0) t0 = t; else t1 = t; }
    const t = Math.min(Math.max((t0 + t1) / 2, .02), .98), P = V.p; c = V.d.length;
    P.push(P[lo * 3] + (P[hi * 3] - P[lo * 3]) * t, 0, P[lo * 3 + 2] + (P[hi * 3 + 2] - P[lo * 3 + 2]) * t); U.push(uu(t), vv(t)); V.d.push(0);
    cuts.set(key, c); return c;
  };
  for (let k = 0; k < I.length; k += 3) {
    let a = I[k], b = I[k + 1], c = I[k + 2]; const A = V.d[a], B = V.d[b], C = V.d[c];
    if (!((A > 0 || B > 0 || C > 0) && (A < 0 || B < 0 || C < 0))) { out.push(a, b, c); continue; }
    if (A * B * C === 0) {   // one corner already on the coast: one cut
      if (B === 0) [a, b, c] = [b, c, a]; else if (C === 0) [a, b, c] = [c, a, b];
      const m = cut(b, c); out.push(a, b, m, a, m, c); continue;
    }
    if ((A > 0) === (C > 0)) [a, b, c] = [b, c, a]; else if ((A > 0) === (B > 0)) [a, b, c] = [c, a, b];   // a = the odd one out
    const m = cut(a, b), n = cut(c, a); out.push(a, m, n, m, b, c, m, c, n);
  }
  return { I: out, cuts, n0 };
}

const VERT = /* glsl */`
  varying vec2 vUv; varying vec3 vW; varying float vH; varying float vDist;
  attribute float hgt;
  void main() {
    vUv = uv; vH = hgt;
    vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    vec4 mv = viewMatrix * w; vDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = /* glsl */`
  #define MIPBIAS -0.35
  uniform sampler2D map, wmap; uniform vec3 fogCol; uniform float fogNear, fogFar, night, time, rot, shimmer, swellOn, wN, wM, lambda, speed; uniform vec2 rotCS;
  uniform float shore; uniform float swOcean; uniform vec4 swK; uniform vec3 sunDir;   // round 9 ocean swell: look on/off, (Gerstner Q, tilt, glint, foam), sun
  uniform sampler2D cmap; uniform vec2 cSz; uniform float chopOn, chopK; uniform vec4 cB0, cB1, cB2, cBr, cIk;   // round 10 chop: fetch map, bands (k.xz per km, phase, slope), 1/|k| per band
  uniform vec3 lightPos; uniform vec2 edge; uniform float hazeL;
  #ifdef EDGE
  uniform sampler2D rMap; uniform float rOn; uniform vec4 rUv;
  #endif
  varying vec2 vUv; varying vec3 vW; varying float vH; varying float vDist;
  ${HAZE_GLSL}
  void main() {
    vec2 e = min(vUv, 1.0 - vUv) / edge;
    float fade = smoothstep(0.0, 1.0, min(e.x, e.y));   // 1 inside, 0 at the box edge (~1.3 km band)
    vec3 c = texture2D(map, vUv, MIPBIAS).rgb;   // 15 Dec: slight negative mip bias = crisper at a distance, no extra bytes
    #ifdef EDGE
    // 21 Dec seam: over the last ~800 m the detailed picture cross-fades into the ring's own picture of the same ground,
    // so the colour and sharpness carry on past the box instead of changing on a line (only edge pixels read it)
    float eM = min(e.x, e.y);
    if (rOn > 0.5 && eM < 0.6) {
      vec3 rc = texture2D(rMap, rUv.xy + vUv * rUv.zw).rgb;
      if (night > 0.5) { float l = dot(rc, vec3(0.3, 0.59, 0.11)); rc = mix(mix(rc, vec3(l), 0.75) * vec3(0.30, 0.37, 0.56), vec3(0.0007, 0.0033, 0.012), 0.12); }
      c = mix(rc, c, smoothstep(0.0, 0.6, eM));
    }
    #endif
    float sea = step(vH, -shore);
    // day: a faint moving shimmer on the water
    if (shimmer > 0.5) c *= 1.0 + sea * (1.0 - night) * 0.035 * sin(vW.x * 9.0 + vW.z * 5.0 + time * 0.8) * sin(vW.z * 7.0 - time * 0.6);
    // swell (15 Dec): the guide's wave model, drawn in this same pass (no second plane, no blending: cheap on phones).
    // wmap = cos/sin of the travel-time phase + amplitude per 70 m cell. Crest at s = 0, moving towards growing s:
    // a sharp white lip at the front with a shadowed steep face ahead of it, a soft bright back slope behind = direction.
    if (swellOn > 0.5 && sea > 0.5) {
      vec2 st = (vUv * vec2(wN - 1.0, wM - 1.0) + 0.5) / vec2(wN, wM);
      vec3 w = texture2D(wmap, st).rgb;
      vec2 cs = w.rg * 2.0 - 1.0;
      float A = w.b;
      #ifdef EDGE
      A *= smoothstep(0.0, 1.0, min(e.x, e.y) / 1.6);   // edge round (~2 km): the ring's sea is still water, so the swell dies away before the box edge instead of stopping on a line
      #endif
      // psi = phase - time, rotated with the per-frame cos/sin in rotCS (no trig per pixel). cos psi = 1 on the crest;
      // sin psi > 0 ahead of it (the front), < 0 behind it (the back slope).
      float cp = cs.x * rotCS.x + cs.y * rotCS.y, sp = cs.y * rotCS.x - cs.x * rotCS.y;
      float k = clamp(1.0 - vDist * 0.012, 0.55, 0.92);                 // crest width: wider far away, so it never sparkles
      float q = clamp((cp - k) / (1.0 - k), 0.0, 1.0);
      float front = clamp(sp * 14.0, 0.0, 1.0);                         // 0 behind the crest, 1 just ahead of it: a sharp edge
      if (swOcean > 0.5) {
        // 18 Dec (round 9): rolling ocean swell, still driven by the same travel-time phase.
        // (1) local travel direction = phase gradient (two neighbour texels), so the lighting bends with the refraction
        // from the GPU's screen derivatives (no extra texture reads; two neighbour fetches cost more): per 2x2 pixels, fine for light
        vec2 tx = vec2(cs.x * dFdx(cs.y) - cs.y * dFdx(cs.x), cs.x * dFdy(cs.y) - cs.y * dFdy(cs.x));
        vec2 ex = dFdx(vW.xz), ey = dFdy(vW.xz);
        float dt = ex.x * ey.y - ex.y * ey.x;
        vec2 g = vec2(tx.x * ey.y - tx.y * ex.y, tx.y * ex.x - tx.x * ey.x) / (abs(dt) > 1e-12 ? dt : 1e-12);
        float gl = length(g); vec2 kd = g / max(gl, 1e-4);
        // round 10: the miniature crests are close together; where one swell wavelength is under ~8 px on screen (zoomed
        // out, far away) fade the swell instead of letting it alias into moire. tx = phase change per pixel.
        A *= 1.0 - smoothstep(0.4, 0.9, length(tx));
        // (2) Gerstner (trochoid) profile: phase = th0 - Q sin th0. Round 10: low Q (~.3), so it is nearly a sine: round crests
        float Q = swK.x * smoothstep(0.03, 0.5, A);
        float c0 = cp - Q * sp * sp, s0 = sp + Q * sp * cp;              // first-order step, no trig (round 10: with Q ~.3 the exact step looks the same)
        float dh = clamp(-s0 / max(1.0 - Q * c0, 0.2), -1.6, 1.6);       // dh/dpsi; crest h = +1, trough -1
        dh *= sp > 0.0 ? 1.12 : 0.88;                                    // a little steeper in front (round 9: 1.3/.7 = peaked)
        float kk = clamp(gl * lambda / 6283.0, 0.6, 1.8);                // local / open-sea wavenumber: shorter waves in the shallows stand steeper
        // short-crested: each crest swells and fades along its length (slow, two scales), so it reads as sets of
        // rolling swell, not ruled stripes. Never below .55, so every crest line still shows the way.
        float along = dot(vW.xz, vec2(-kd.y, kd.x)), acr = dot(vW.xz, kd);
        float sets = 0.775 + 0.225 * (0.6 * sin(along * 2.1 + acr * 0.7 + 1.3) + 0.4 * sin(along * 5.3 - acr * 1.1));   // round 10: phones too
        vec2 sl = kd * dh * swK.y * kk * A * sets;                       // world slope dh/dx, dh/dz
        // (3) round 10: wind chop on top of the swell (round 9's static value-noise micro texture is gone; its time pays
        // for this). Three short bands spread round the WIND (not the swell: chop does not refract), each grown with the
        // fetch from chop-<SLICE>.png (0 on a shore the wind blows off, building downwind, 0 again in a wall's lee).
        // A baked random field (fetch map's B) warps the phases and sets which band leads where, so the sum never reads as a grid.
        // Rebound: on a wall's windward face a 4th band runs back off the wall = confused water. Slopes add to the swell's.
        float hc = 0.0, cfx = 0.0; vec2 wn = vec2(0.5, 0.0);
        float lp = 6.283 / max(max(length(ex), length(ey)), 1e-7);        // 2 pi / (km per pixel): band wavelength in px = lp / |k|
        if (chopOn > 0.5 && lp * cIk.x > 3.0) {                            // skipped (no texture read) where even the longest band is < 3 px
          vec3 cf = texture2D(cmap, (vUv * (cSz - 1.0) + 0.5) / cSz).rgb; // fetch factor, rebound, random field (warp, filled in JS)
          cf.xy *= chopK;                                                  // 21 Dec: wind strength, 1 = 15 kn
          float cfade = cf.x;
          #ifdef EDGE
          float sf = smoothstep(0.0, 1.0, min(e.x, e.y) / 1.6); cfade *= sf; cf.x *= sf;
          #endif
          if (cfade > 0.004) {
            wn.x = cf.z;                                                   // 0..1 blobs (~150 m), baked: no noise maths per pixel
            float wp = cf.z * 7.0, gA = 0.55 + 0.9 * cf.z, gB = 1.45 - 0.9 * cf.z;
            // each band fades out as its wavelength drops under ~3-6 px (no shimmer at a distance)
            vec3 fb = smoothstep(3.0, 6.5, lp * cIk.xyz);
            float p0 = dot(vW.xz, cB0.xy) - cB0.z + wp, p1 = dot(vW.xz, cB1.xy) - cB1.z - wp * 0.7, p2 = dot(vW.xz, cB2.xy) - cB2.z + wp * 1.3;
            vec3 a = vec3(cB0.w * gA, cB1.w, cB2.w * gB) * fb;
            vec3 co = cos(vec3(p0, p1, p2)), si = sin(vec3(p0, p1, p2));
            vec2 csl = cB0.xy * (a.x * cIk.x * co.x) + cB1.xy * (a.y * cIk.y * co.y) + cB2.xy * (a.z * cIk.z * co.z);   // k / |k| = the band's direction
            hc = dot(a, si);
            float hn = cB0.w + cB1.w + cB2.w;
            if (cf.y > 0.01) {                                             // rebound off the wall: crossing, lumpy water
              float pr = dot(vW.xz, cBr.xy) - cBr.z - wp, ar = cBr.w * cf.y * fb.y;
              csl += cBr.xy * (ar * cIk.w * cos(pr)); hc += ar * sin(pr); hn += ar;
            }
            sl += csl * cfade * (1.0 + 0.4 * max(c0, 0.0));               // a little steeper riding up a swell crest
            hc = hc / hn * cfade;                                          // -1..1 x how much chop is here
            cfx = cf.x;
          }
        }
        // (4) light relative to a flat sea, so the average colour stays the satellite's
        float trough = 0.5 - 0.5 * c0; trough *= trough;
        vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y)), V = normalize(cameraPosition - vW);
        float ndl = dot(n, sunDir) - sunDir.y;                           // + faces the sun, - faces away
        float fz = 1.0 - max(dot(n, V), 0.0), f0 = 1.0 - max(V.y, 0.0);
        fz *= fz * fz; f0 *= f0 * f0;                                    // ~Fresnel, cubed (fifth power is too faint at these view angles)
        c += (vec3(0.70, 0.82, 0.95) - c) * clamp((fz - f0) * 2.2, 0.0, 0.5);   // faces tipped away from you show more sky
        vec3 Hh = normalize(sunDir + V);
        float sg = max(dot(n, Hh), 0.0); sg *= sg; sg *= sg; sg *= sg; sg *= sg; sg *= sg; sg *= sg;   // ^64 by squaring (no pow)
        c += vec3(1.0, 0.96, 0.86) * sg * swK.z * max(smoothstep(0.02, 0.2, A), cfx * 0.8);   // sun glint on swell faces and chop
        c *= 1.0 + clamp(ndl, -0.5, 0.5) * 0.5;
        c = mix(c, c * vec3(0.74, 0.80, 0.88), A * trough * sets * 0.5 * swK.y / 0.48);   // darker troughs
        // round 10: a soft lit band across the front of each crest instead of a sharp edge = rounded, not peaked
        float soft = clamp(sp * 4.0, 0.0, 1.0);
        c += vec3(0.02, 0.10, 0.10) * A * max(c0, 0.0) * soft * swK.y;            // light through the face under the crest
        // (5) whitecaps: only on the biggest crests (round 10: higher cut), broken by the chop so they read as white water
        // broken up by the chop and the warp field (round 10: no streak sines), patchy close up, solid far away
        float br = mix(1.0, 0.25 + 0.75 * clamp(wn.x + 0.5 * hc, 0.0, 1.0), 1.0 - smoothstep(2.0, 7.0, vDist));
        float lq = clamp((cp - 0.55) / 0.45, 0.0, 1.0);                  // round 10: a wide soft crest highlight, brighter on the back
        float lip = lq * lq * (1.0 - 0.6 * soft) * 0.42;                 // (direction), no hard leading edge = round, not a white rule
        float cap = smoothstep(0.86, 0.99, c0) * (1.0 - soft * 0.85) * smoothstep(0.45, 0.85, A * sets) * br;
        // chop white horses: the tops of the biggest chop where the fetch is long (and on the walls' windward faces)
        float wh = smoothstep(0.55, 0.85, hc) * smoothstep(0.5, 0.85, cfx) * smoothstep(0.45, 0.7, wn.x + 0.25 * max(c0, 0.0));
        c = mix(c, vec3(1.0), clamp(A * lip * 0.85 + cap * 0.8 + wh * 0.55, 0.0, 1.0) * min(swK.w, 1.0));
      } else {
        float lip = q * q * (1.0 - front);
        float b = 0.5 + 0.5 * cp; b *= b; b *= b;                          // (.5 + .5 cos)^4: rises towards the crest
        float back = b * clamp(-sp * 3.0 + 0.2, 0.0, 1.0);
        float face = front * clamp(cp * 1.4 - 0.25, 0.0, 1.0);             // the steep face just ahead of the crest, in shadow
        c = mix(c, vec3(0.86, 0.95, 1.0), A * back * 0.42);
        c = mix(c, c * vec3(0.55, 0.62, 0.75), A * face * 0.5);
        c = mix(c, vec3(1.0), A * lip * 0.92);
      }
    }
    if (night > 0.5) {
      vec2 d = vW.xz - lightPos.xz; float r = length(d);
      float a = atan(d.y, d.x), b = 0.0;
      for (int k = 0; k < 4; k++) {
        float da = mod(a - rot + float(k) * 0.42 + 3.14159, 6.28318) - 3.14159;
        b += exp(-da * da / 0.006);
      }
      float fall = smoothstep(0.08, 0.5, r) / (1.0 + r * 0.22);
      c += vec3(1.0, 0.93, 0.78) * b * fall * mix(0.1, 0.2, sea);
      c += vec3(1.0, 0.85, 0.6) * 0.5 * exp(-r * r / 0.02);   // pool of light round the tower
    }
    #ifdef EDGE
    gl_FragColor = vec4(mix(c, fogCol, hazeF(vDist, vW)), 1.0);   // no box fade: the ring carries on past it
    #else
    // soft square edge + distance haze into the section navy
    float fog = smoothstep(fogNear, fogFar, vDist);
    gl_FragColor = vec4(mix(fogCol, c, fade * (1.0 - fog)), 1.0);
    #endif
    #include <colorspace_fragment>
  }`;

// Sculta breakwaters: baked colour + the swell running up the seaward slopes. The sea is sampled 90 m out from each face
// (along its normal), so open-sea faces get the surf and harbour-side faces stay calm. Few pixels: costs next to nothing.
const WALL_VERT = /* glsl */`
  attribute vec3 col; varying vec3 vC, vN, vW; varying float vH, vDist;
  void main() {
    vC = col; vN = normal; vH = position.y * 1000.0;
    vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    vec4 mv = viewMatrix * w; vDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const WALL_FRAG = /* glsl */`
  uniform sampler2D wmap; uniform vec3 fogCol; uniform float fogNear, fogFar, night, time, swellOn, wN, wM, hazeL; uniform vec2 rotCS, box;
  varying vec3 vC, vN, vW; varying float vH, vDist;
  ${HAZE_GLSL}
  void main() {
    vec3 c = vC;
    vec2 out2 = vN.xz; float sl = length(out2);
    float side = smoothstep(0.12, 0.55, sl);                          // the slopes, not the flat crest road
    // armour stones: ~4 m blocks of slightly different shade on the slopes, faded out with distance (no shimmer)
    vec3 q = floor(vW * 250.0);
    float hsh = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float stones = side * (hsh - 0.5) * 0.16 * (1.0 - smoothstep(1.2, 3.0, vDist));
    float f = 0.0;
    if (swellOn > 0.5) {
      vec2 p = vW.xz + (sl > 0.01 ? out2 / sl : vec2(0.0)) * 0.09;
      vec2 uv = vec2(p.x / box.x + 0.5, 0.5 - p.y / box.y);
      vec3 w = texture2D(wmap, (uv * vec2(wN - 1.0, wM - 1.0) + 0.5) / vec2(wN, wM)).rgb;
      vec2 cs = w.rg * 2.0 - 1.0;
      float cp = cs.x * rotCS.x + cs.y * rotCS.y;                     // 1 = a crest is at the foot of the wall
      float A = smoothstep(0.04, 0.35, w.b);                          // exposed faces only
      float b = 0.5 + 0.5 * cp; b *= b; b *= b;
      float runup = -3.0 + A * b * 19.0 + 2.2 * A * b * sin(vW.x * 90.0 + vW.z * 70.0 + time * 0.7);   // world m up the rock; ragged edge
      float wet = A * smoothstep(runup + 6.0, runup, vH);             // darker rock the surge has just left
      float foam = smoothstep(runup + 0.5, runup - 3.5, vH) * smoothstep(-6.0, -3.5, vH);
      foam *= 0.84 + 0.16 * sin(dot(vW.xz, vec2(140.0, 210.0)) - time * 1.6 + 3.0 * sin(dot(vW.xz, vec2(-60.0, 45.0))));   // streaks, no grid
      c *= 1.0 - 0.35 * wet * side;
      f = clamp(foam * side * A * 1.15, 0.0, 1.0);
      c = mix(c, vec3(1.0), f);
    }
    c *= 1.0 + stones * (1.0 - f);                                     // foam hides the stones
    if (night > 0.5) c *= vec3(0.42, 0.52, 0.72);
    #ifdef EDGE
    gl_FragColor = vec4(mix(c, fogCol, hazeF(vDist, vW)), 1.0);
    #else
    gl_FragColor = vec4(mix(fogCol, c, 1.0 - smoothstep(fogNear, fogFar, vDist)), 1.0);
    #endif
    #include <colorspace_fragment>
  }`;

// edge round: the outer ring (coarse land + sea past the box) and its skirt. Baked colour, the same haze; night = the
// build's moonlit transform done here (no night file for the ring).
const RING_VERT = /* glsl */`
  varying vec2 vUv; varying float vDist; varying vec3 vW;
  void main() {
    vUv = uv; vW = (modelMatrix * vec4(position, 1.0)).xyz;
    vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const RING_FRAG = /* glsl */`
  uniform sampler2D map; uniform vec3 fogCol; uniform float fogNear, fogFar, hazeL, night;
  varying vec2 vUv; varying float vDist; varying vec3 vW;
  ${HAZE_GLSL}
  void main() {
    vec3 c = texture2D(map, vUv).rgb;
    if (night > 0.5) { float l = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(mix(c, vec3(l), 0.75) * vec3(0.30, 0.37, 0.56), vec3(0.0007, 0.0033, 0.012), 0.12); }
    gl_FragColor = vec4(mix(c, fogCol, hazeF(vDist, vW)), 1.0);
    #include <colorspace_fragment>
  }`;
// sky: haze at the horizon, deepening to blue overhead. A screen quad from just under the horizon line to the top of the
// frame (yb, set per frame), hidden when the horizon is off screen: most views look down and draw no sky at all. (A sky
// dome round the camera cost ~1 ms on phones even with no sky in view: every covered pixel was still rasterised.)
// Each corner's world ray comes from the projection (view offset included), so the gradient follows the real horizon.
const SKY_VERT = /* glsl */`
  uniform float yb; varying vec3 vD;
  void main() {
    vec2 n = vec2(position.x, position.y > 0.0 ? 1.0 : yb);
    vec3 dv = vec3((n.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (n.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.0);
    vD = transpose(mat3(viewMatrix)) * dv;
    gl_Position = vec4(n, 1.0, 1.0);   // at the far plane: drawn after the land, only where nothing else is
  }`;
const SKY_FRAG = /* glsl */`
  uniform vec3 fogCol, top, sunDir; uniform float night;
  varying vec3 vD;
  void main() {
    // 21 Dec: a plain summer sky that agrees with the baked light: pale at the horizon (= the haze, so land and sea fade
    // into it with no line), clear blue overhead, and a soft warm glow on the side of the sun (NW, 38 deg up, the same
    // sun as the hillshade). Only sky pixels run this, and only when the horizon is on screen.
    vec3 r = normalize(vD);
    vec3 c = mix(fogCol, top, pow(smoothstep(0.0, 0.55, r.y), 0.65));
    float s = max(dot(r, sunDir), 0.0), s2 = s * s, s4 = s2 * s2;
    c += (1.0 - night) * vec3(1.0, 0.93, 0.78) * (0.10 * s4 + 0.22 * s4 * s4 * s4) * (1.0 - 0.5 * smoothstep(0.0, 0.4, r.y));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

async function build(el) {
  threeP ||= import(THREE_URL);
  const base = el.dataset.venue3d, night = el.dataset.mode === 'night';
  // data-ui="guide" (21 Dec, Weymouth guide): the page drives the map. It starts on the guide's own wind (not the forecast), the
  // wheel scrolls the page and touch leaves the page scrolling until the map is opened full screen (el.v3d.active(true)).
  const GUIDE = el.dataset.ui === 'guide';
  const dayTex = threeP.then(T => picture(T, base + (night ? (PHONE ? 'night-1024.jpg' : 'night-2048.jpg') : (PHONE ? 'day-2048.webp' : 'day-4096.webp'))));
  dayTex.catch(() => {});   // reported where it is awaited
  const [THREE, meta, H, wallBin] = await Promise.all([threeP, grab(base + 'meta.json', 'json'), heights(base + 'height.png'),
    grab(base + 'walls.bin', 'arrayBuffer').catch(() => null)]);   // Sculta walls (optional)
  const tex = await dayTex;
  tex.colorSpace = THREE.SRGBColorSpace;

  const [X0, Y0, X1, Y1] = meta.box, W = (X1 - X0) / 1000, D = (Y1 - Y0) / 1000;
  const ex = meta.exaggerate, KM = 1000;
  const cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2;
  const toW = (x, y, h) => new THREE.Vector3((x - cx) / KM, h / KM, (y - cy) / KM);   // local metres -> world (km), y south = +z
  const hAt = (x, y) => {   // bilinear height (m, real) at local metres
    const fx = Math.min(Math.max((x - X0) / (X1 - X0) * H.w - .5, 0), H.w - 1.001), fy = Math.min(Math.max((y - Y0) / (Y1 - Y0) * H.h - .5, 0), H.h - 1.001);
    const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = j * H.w + i;
    return (H.d[k] * (1 - tx) + H.d[k + 1] * tx) * (1 - ty) + (H.d[k + H.w] * (1 - tx) + H.d[k + H.w + 1] * tx) * ty;
  };
  const lift = h => Math.max(h, 0) * ex.land;   // 21 Dec: the sea is flat, at 0 (its depth is in the colours only)
  const bil = (G, A, u, v) => {   // bilinear, u, v 0..1 from the west / north edge, cell centres
    const fx = Math.min(Math.max(u * G.w - .5, 0), G.w - 1.001), fy = Math.min(Math.max(v * G.h - .5, 0), G.h - 1.001), i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, k = j * G.w + i;
    return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + G.w] * (1 - a) + A[k + G.w + 1] * a) * b;
  };
  // The cut runs SHORE m inland of the painted waterline: the coast wiggles inside one mesh cell, and any blue on the land side
  // of the cut climbs the cliff as a tooth. The strip between the two is a sliver of beach at sea level.
  const SHORE = (PHONE ? 26 : 18) / ((meta.coast || {}).step || 1), RSHORE = 90 / ((meta.coast || {}).ring || 8);
  const shoreUv = (u, v) => bil(H, H.shore, u, 1 - v) - SHORE || -.01;   // never exactly 0: that means "cut here"
  const surf = (h, d) => d > 0 ? lift(Math.max(h, .3)) / KM : 0;   // world height of a mesh vertex

  // terrain
  // 15 Dec: desktop mesh ~57 m (OS Terrain 50 is 50 m, so the old 43 m mesh drew no extra detail); phones ~86 m as before
  const SX = PHONE ? Math.round(H.w / 2) : Math.round(H.w * .75), SZ = Math.round(SX * D / W);
  const geo = new THREE.PlaneGeometry(W, D, SX, SZ); geo.rotateX(-Math.PI / 2);
  let pos = geo.attributes.position; const hg = new Float32Array(pos.count), uv0 = geo.attributes.uv;   // hg = distance to the coast (the shader only needs its sign)
  for (let k = 0; k < pos.count; k++) {
    const h = hAt(pos.getX(k) * KM + cx, pos.getZ(k) * KM + cy);
    hg[k] = shoreUv(uv0.getX(k), uv0.getY(k)); pos.setY(k, surf(h, hg[k]));
  }
  // 15 Dec LOD: flat blocks of 8x8 cells (open sea, smooth seabed) become a fan from the block centre to every edge vertex.
  // Edges keep full resolution, so neighbours always match (no cracks), and the block's inner vertices are never shaded.
  // Coast, cliffs and hills fail the flatness test and keep every triangle. Saves ~40% of the vertex work.
  {
    const B = 8, R = SX + 1, Yw = (i, j) => pos.getY(j * R + i), idx = [], tol = .012;   // 12 m world = 3 m real on the seabed; it is unlit (shading is baked), so this cannot be seen
    for (let bj = 0; bj < SZ; bj += B) for (let bi = 0; bi < SX; bi += B) {
      const i1 = Math.min(bi + B, SX), j1 = Math.min(bj + B, SZ);
      let flat = i1 - bi === B && j1 - bj === B;
      if (flat) {   // every inner vertex within tol of the bilinear surface through the block's corners and centre
        const a = Yw(bi, bj), b = Yw(i1, bj), c = Yw(bi, j1), d = Yw(i1, j1), m = Yw(bi + B / 2, bj + B / 2);
        const off = m - (a + b + c + d) / 4;
        for (let j = bj; j <= j1 && flat; j++) for (let i = bi; i <= i1; i++) {
          const u = (i - bi) / B, w = (j - bj) / B, bil = (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + d * u) * w;
          const cone = 1 - Math.max(Math.abs(u - .5), Math.abs(w - .5)) * 2;          // fan surface ~ bilinear + centre lift
          if (Math.abs(Yw(i, j) - (bil + off * cone)) > tol || hg[j * R + i] > 0) { flat = false; break; }
        }
      }
      if (flat) {
        const ctr = (bj + B / 2) * R + bi + B / 2, ring = [];
        for (let i = bi; i < i1; i++) ring.push(bj * R + i);          // north edge, west to east
        for (let j = bj; j < j1; j++) ring.push(j * R + i1);          // east edge, north to south
        for (let i = i1; i > bi; i--) ring.push(j1 * R + i);          // south edge, east to west
        for (let j = j1; j > bj; j--) ring.push(j * R + bi);          // west edge, south to north
        for (let k = 0; k < ring.length; k++) idx.push(ctr, ring[(k + 1) % ring.length], ring[k]);
      } else {
        for (let j = bj; j < j1; j++) for (let i = bi; i < i1; i++) {   // same split as PlaneGeometry
          const a = j * R + i, b = a + R, c = b + 1, d = a + 1;
          idx.push(a, b, d, b, c, d);
        }
      }
    }
    const V = { p: Array.from(pos.array), u: Array.from(uv0.array), d: Array.from(hg) }, c = cutCoast(V, idx, shoreUv);
    geo.deleteAttribute('normal'); geo.setIndex(c.I); geo.cuts = c;
    geo.setAttribute('position', pos = new THREE.Float32BufferAttribute(V.p, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(V.u, 2));
    geo.setAttribute('hgt', new THREE.Float32BufferAttribute(V.d, 1));
  }
  // world height of the terrain mesh itself at local metres (same two triangles per cell as PlaneGeometry), so a decal sits on it
  const meshY = (x, y) => {
    const fu = Math.min(Math.max((x - X0) / (X1 - X0) * SX, 0), SX - 1e-6), fv = Math.min(Math.max((y - Y0) / (Y1 - Y0) * SZ, 0), SZ - 1e-6);
    const i = fu | 0, j = fv | 0, u = fu - i, w = fv - j, PA = pos.array, Y = (a, b) => PA[(b * (SX + 1) + a) * 3 + 1];   // raw array: 10x faster than getY (wind calls this ~1,400 times a frame)
    const a = Y(i, j), b = Y(i, j + 1), c = Y(i + 1, j + 1), d = Y(i + 1, j);
    return u + w <= 1 ? a + u * (d - a) + w * (b - a) : c + (1 - u) * (b - c) + (1 - w) * (d - c);
  };
  const navy = new THREE.Color(0x03132e);
  const LP = toW(...meta.light.xy, lift(meta.light.ground) + 43 * ex.land);
  const uni = {
    map: { value: tex }, fogCol: { value: navy }, fogNear: { value: 18 }, fogFar: { value: 40 },
    shore: { value: SHORE }, night: { value: night ? 1 : 0 }, time: { value: 0 }, shimmer: { value: 1 },
    wmap: { value: null }, swellOn: { value: 0 }, wN: { value: 2 }, wM: { value: 2 }, lambda: { value: 650 }, speed: { value: 170 / Math.sqrt(MINI) }, rotCS: { value: new THREE.Vector2(1, 0) }, rot: { value: 0 }, lightPos: { value: LP },
    edge: { value: new THREE.Vector2(.07, .06) }, hazeL: { value: 15 }, bHalf: { value: new THREE.Vector2(W / 2, D / 2) },
    // 21 Dec seam: the ring's texture, cross-faded in over the detailed model's last ~800 m (rUv = ring uv offset + scale)
    rMap: { value: null }, rOn: { value: 0 }, rUv: { value: new THREE.Vector4(0, 0, 1, 1) },
    // round 9 (18 Dec): ocean look for the swell. ?swell=old = round-8 stripes; ?sw=1|2|3 = calm / medium / strong
    swOcean: { value: SW_OLD ? 0 : 1 }, swK: { value: new THREE.Vector4(...SW_LEVELS[SW_LEVEL]) },
    sunDir: { value: new THREE.Vector3(-Math.sin(.785) * Math.cos(.663), Math.sin(.663), -Math.cos(.785) * Math.cos(.663)) },   // the baked hillshade's sun: NW, 38 deg up
    // round 10 chop: fetch map (R fetch factor, G rebound), its size, on/off, and the bands (set per slice + per frame)
    cmap: { value: null }, cSz: { value: new THREE.Vector2(2, 2) }, chopOn: { value: 0 }, chopK: { value: 1 },
    cB0: { value: new THREE.Vector4() }, cB1: { value: new THREE.Vector4() }, cB2: { value: new THREE.Vector4() }, cBr: { value: new THREE.Vector4() }, cIk: { value: new THREE.Vector4(1, 1, 1, 1) },
  };
  const scene = new THREE.Scene(); scene.background = navy;
  const EG = EDGE ? meta.edge || {} : null;   // ?edge=1 (haze + sky even before / without the ring files)
  const defs = { ...(PHONE ? { SWELL_LITE: '' } : {}), ...(EG ? { EDGE: '' } : {}) };
  if (EG) {
    const [hz, top] = HAZE[night ? 'night' : 'day'];
    uni.fogCol.value = new THREE.Color(hz); scene.background = uni.fogCol.value;
    EG.sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { fogCol: uni.fogCol, top: { value: new THREE.Color(top) }, yb: { value: -1 }, sunDir: uni.sunDir, night: uni.night }, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      depthWrite: false }));
    EG.sky.frustumCulled = false; EG.sky.renderOrder = 1; scene.add(EG.sky);   // after the land (opaque, renderOrder 0)
  }
  scene.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: VERT, fragmentShader: FRAG, defines: defs })));

  // breakwaters: Sculta solids (walls.bin, see WALL_FRAG); without the file, the round-3 raised strips
  if (wallBin) {
    const dv = new DataView(wallBin), nV = dv.getUint32(0, true), nI = dv.getUint32(4, true), P = new Float32Array(nV * 3), N = new Float32Array(nV * 3), C = new Float32Array(nV * 3);
    for (let k = 0, o = 8; k < nV; k++, o += 14) {
      P[k * 3] = (dv.getInt16(o, true) - cx) / KM; P[k * 3 + 2] = (dv.getInt16(o + 2, true) - cy) / KM; P[k * 3 + 1] = dv.getInt16(o + 4, true) / 10 / KM;
      for (let q = 0; q < 3; q++) { N[k * 3 + q] = dv.getInt8(o + 6 + q) / 127; C[k * 3 + q] = Math.pow(dv.getUint8(o + 10 + q) / 255, 2.2); }   // sRGB -> linear
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('col', new THREE.BufferAttribute(C, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(wallBin, 8 + nV * 14, nI), 1));
    const wu = { box: { value: new THREE.Vector2(W, D) } };
    for (const k of ['wmap', 'fogCol', 'fogNear', 'fogFar', 'night', 'time', 'swellOn', 'wN', 'wM', 'rotCS', 'hazeL', 'bHalf']) wu[k] = uni[k];   // shared: the surf moves with the swell
    scene.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: wu, vertexShader: WALL_VERT, fragmentShader: WALL_FRAG, defines: EG ? { EDGE: '' } : {} })));
  } else {
    { const P = [], C = [], top = new THREE.Color(night ? 0x8ea6c8 : 0xf2f6fc), side = new THREE.Color(night ? 0x46597a : 0xa9bdd8);
      const half = 13, hTop = 5 * ex.land;
      for (const w of meta.walls) for (let m = 0; m + 1 < w.length; m++) {
        const [ax, ay] = w[m], [bx, by] = w[m + 1], len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len * half, ny = (bx - ax) / len * half;
        const q = [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
        const t = q.map(([x, y]) => toW(x, y, hTop)), b = q.map(([x, y]) => toW(x, y, -6));
        const quad = (a, b2, c, d, col) => { for (const v of [a, b2, c, a, c, d]) { P.push(v.x, v.y, v.z); C.push(col.r, col.g, col.b); } };
        quad(t[0], t[1], t[2], t[3], top); quad(b[0], b[1], t[1], t[0], side); quad(t[3], t[2], b[2], b[3], side);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    }
  }

  // night: Portland Bill lighthouse, glow and four sweeping beams (Fl(4) 20s)
  let beams = null;
  if (night) {
    const g0 = toW(...meta.light.xy, lift(meta.light.ground));
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(.018, .026, LP.y - g0.y, 12), new THREE.MeshBasicMaterial({ color: 0xdfe6f0 }));
    tower.position.set(g0.x, (LP.y + g0.y) / 2, g0.z); scene.add(tower);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(.0222, .0232, (LP.y - g0.y) * .25, 12), new THREE.MeshBasicMaterial({ color: 0xc8323a }));
    band.position.set(g0.x, g0.y + (LP.y - g0.y) * .5, g0.z); scene.add(band);
    const gc = document.createElement('canvas'); gc.width = gc.height = 64;
    const gx = gc.getContext('2d'), gr = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,246,220,1)'); gr.addColorStop(.25, 'rgba(255,220,150,.55)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
    gx.fillStyle = gr; gx.fillRect(0, 0, 64, 64);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.position.copy(LP); glow.scale.setScalar(.55); scene.add(glow);
    // a beam = long thin wedge, bright at the lamp, fading out over ~9 km; two crossed planes read as a shaft
    const bm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      // fades with distance from the lamp, and away again where a beam swings close to the viewer
      vertexShader: 'varying vec2 vUv; varying float vD; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec2 vUv; varying float vD; void main(){ float a = (1.0 - vUv.x); a = a * a * a * 0.3 * smoothstep(6.0, 12.0, vD); float s = 1.0 - abs(vUv.y - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.94, 0.8) * a * s * s * s, 1.0); }',
    });
    // a flat wedge that slopes from the lamp down to the sea, so it never sits edge-on to the camera
    const wedge = (L, w, drop) => { const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, L, -drop, -w, L, -drop, w], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, .5, 1, 0, 1, 1], 2)); return g; };
    beams = new THREE.Group(); beams.position.copy(LP);
    for (let k = 0; k < 4; k++) {
      const arm = new THREE.Group(); arm.rotation.y = -k * .42;
      arm.add(new THREE.Mesh(wedge(6, .5, LP.y * 1.1), bm)); beams.add(arm);
    }
    scene.add(beams);
  }

  // labels: crisp HTML over the canvas
  const lay = document.createElement('div'); lay.className = 'v3d-labels'; lay.setAttribute('aria-hidden', 'true');
  const labels = meta.labels.map(([t, x, y, h]) => {
    const s = document.createElement('span'); s.textContent = t; if (t === 'WPNSA') s.className = 'gold';
    lay.appendChild(s); return { s, p: toW(x, y, lift(Math.max(h, 0)) + 30) };
  });
  // 21 Dec (James): clickable places out in the edge ring (meta.links, e.g. Poole Harbour -> the camps page), so only with
  // ?edge=1 (the ring's vertices sit at their real positions; only its grid spacing is warped). A real link: own layer,
  // not aria-hidden, focusable only while it is on screen.
  let linkLay = null;
  if (EDGE && meta.edge && meta.edge.A && meta.links) {
    const links = document.createElement('div'); links.className = 'v3d-labels v3d-links';
    for (const k of meta.links) {
      const a = document.createElement('a'); a.href = k.href; a.className = 'v3d-link';
      a.innerHTML = '<b></b><i aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 14V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></i><small></small>'; a.firstChild.textContent = k.t; a.lastChild.textContent = k.sub || '';
      a.setAttribute('aria-label', k.t + (k.sub ? ': ' + k.sub : '')); links.appendChild(a);
      labels.push({ s: a, link: true, p: toW(k.xy[0], k.xy[1], lift(Math.max(k.h || 0, 0)) + 60) });
    }
    linkLay = links;
  }

  // the Osmington White Horse (George III riding east): painted chalk decal from its OSM outline, draped exactly on the
  // terrain mesh, so it reads as the real cut figure at any zoom and never sinks into the hill
  let dtex = null;
  // 21 Dec (James, with a photo + a red circle on his screenshot): 5x wide, 1.3x north-south, about its own centre.
  // The land is drawn 5x taller than real, so a true-shape decal on the slope came out tall and thin; squashing it up the
  // slope gives the wide, squat figure you see from the bay (his photo) and fills his circle. Solid cream chalk with grey
  // weathering patches, no dark outline. ?horse=X,Y tries other scales (1,1 = true size, 82 x 84 m).
  const FQ = (SWQ.get('horse') || '').split(',').map(Number), FX = FQ[0] > 0 ? FQ[0] : 5, FY = FQ[1] > 0 ? FQ[1] : FQ[0] > 0 ? FQ[0] : 1.3, FIG = Math.max(FX, FY);
  if (meta.figure) {
    const all0 = meta.figure.flat(), fcx = (Math.min(...all0.map(p => p[0])) + Math.max(...all0.map(p => p[0]))) / 2, fcy = (Math.min(...all0.map(p => p[1])) + Math.max(...all0.map(p => p[1]))) / 2;
    const fig = meta.figure.map(r => r.map(([x, y]) => [fcx + (x - fcx) * FX, fcy + (y - fcy) * FY]));
    const all = fig.flat(), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    const m = 14 * Math.sqrt(FIG), bx0 = Math.min(...xs) - m, by0 = Math.min(...ys) - m, bx1 = Math.max(...xs) + m, by1 = Math.max(...ys) + m;
    const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d'), sx = S / (bx1 - bx0), sy = S / (by1 - by0);
    const path = new Path2D();
    fig.forEach(r => r.forEach(([x, y], k) => path[k ? 'lineTo' : 'moveTo']((x - bx0) * sx, (y - by0) * sy)));
    g.lineJoin = 'round';
    g.strokeStyle = night ? 'rgba(120,130,150,.35)' : 'rgba(150,150,120,.35)'; g.lineWidth = 5; g.stroke(path);   // soft trodden turf edge
    g.fillStyle = night ? '#a3adbf' : '#ede7d4'; g.fill(path, 'evenodd');                                        // chalk (photo: warm cream)
    g.save(); g.clip(path, 'evenodd');
    let r = 7; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 260; k++) {   // weathering: soft grey-beige blotches, as in the photo
      const x = rnd() * S, y = rnd() * S, rr = 6 + rnd() * 26, gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, rnd() < .7 ? 'rgba(170,164,140,.32)' : 'rgba(255,253,245,.45)'); gr.addColorStop(1, 'rgba(170,164,140,0)');
      g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    for (let k = 0; k < 2600; k++) { const v = rnd(); g.fillStyle = v < .5 ? 'rgba(165,160,138,.25)' : 'rgba(255,255,255,.35)'; g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1 + rnd() * 2); }   // grain
    g.restore();
    dtex = new THREE.CanvasTexture(cv); dtex.colorSpace = THREE.SRGBColorSpace; dtex.anisotropy = 8;
    const N = 48, P = [], U = [], I = [];   // ~9 m cells across: hugs the hill at 5x size
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = bx0 + (bx1 - bx0) * i / N, y = by0 + (by1 - by0) * j / N, w = toW(x, y, 0);
      P.push(w.x, meshY(x, y) + .0015, w.z); U.push(i / N, 1 - j / N);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); dg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); dg.setIndex(I);
    scene.add(new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ map: dtex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })));
  }

  // edge round (?edge=1): the outer ring, 45 km of coarse land and sea all round the box (tools/venue3d/edge.py).
  // Warped space (same formula as edge.py): inside the box x is unchanged, r metres past it maps to A ln(1 + r / A).
  // A grid that is regular in warped space is dense at the seam and coarse far out, and its texture coordinates are
  // exactly linear in it. Seam vertices sit on the detailed mesh (meshY); a short skirt under the detailed mesh's edge
  // hides the slivers where the coarse edge cuts below the fine one. Loaded after the first frame (no load-time cost).
  const ring = { mesh: null };
  const loadRing = async () => {
    if (!EG || !EG.wbox || ring.mesh) return;
    try {
      const [RH, rtex] = await Promise.all([heights(base + 'ring-height.png'),
        picture(THREE, base + 'ring-day-' + (PHONE ? EG.tex[1] : EG.tex[0]) + '.webp')]);
      rtex.colorSpace = THREE.SRGBColorSpace; rtex.anisotropy = Math.min(4, ren.capabilities.getMaxAnisotropy());
      const [wx0, wy0, wx1, wy1] = EG.wbox, EA = EG.A;
      const unw = (w, a0, a1) => w < a0 ? a0 - EA * Math.expm1((a0 - w) / EA) : w > a1 ? a1 + EA * Math.expm1((w - a1) / EA) : w;
      const rh = (wx, wy) => {   // bilinear on the warped height grid (cell centres)
        const fx = Math.min(Math.max((wx - wx0) / (wx1 - wx0) * RH.w - .5, 0), RH.w - 1.001), fy = Math.min(Math.max((wy - wy0) / (wy1 - wy0) * RH.h - .5, 0), RH.h - 1.001);
        const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, k = j * RH.w + i;
        return (RH.d[k] * (1 - a) + RH.d[k + 1] * a) * (1 - b) + (RH.d[k + RH.w] * (1 - a) + RH.d[k + RH.w + 1] * a) * b;
      };
      const step = PHONE ? 650 : 400;   // warped metres per cell: ~400 m at the seam, kilometres far out
      const lines = (a0, a1, w0, w1) => {
        const no = Math.max(2, Math.round((a0 - w0) / step)), ni = Math.max(2, Math.round((a1 - a0) / step)), L = [];
        for (let k = 0; k < no; k++) L.push(w0 + (a0 - w0) * k / no);
        for (let k = 0; k < ni; k++) L.push(a0 + (a1 - a0) * k / ni);
        for (let k = 0; k <= no; k++) L.push(a1 + (w1 - a1) * k / no);
        return L;
      };
      const LX = lines(X0, X1, wx0, wx1), LY = lines(Y0, Y1, wy0, wy1), nx = LX.length, P = [], U = [], I = [], D2 = [];   // D2 = distance to the coast
      const rShore = (u, v) => bil(RH, RH.shore, u, 1 - v) - RSHORE || -.01;
      const uvOf = (wx, wy) => [(wx - wx0) / (wx1 - wx0), 1 - (wy - wy0) / (wy1 - wy0)];
      for (const wy of LY) for (const wx of LX) {
        const x = unw(wx, X0, X1), y = unw(wy, Y0, Y1);
        const uv = uvOf(wx, wy), sd = rShore(...uv); D2.push(sd);
        P.push((x - cx) / KM, surf(rh(wx, wy), sd), (y - cy) / KM); U.push(...uv);
      }
      // 21 Dec seam (James: "a harsh change at the boundary on the land"): the old seam put the ring's first row ON the box
      // edge at the lowest nearby height, so a step + skirt showed as a zig-zag wall. Now the ring stops one row out
      // (iA..iB, jA..jB) and a stitch strip zips every detailed edge vertex (exact same position = no crack, no step) to that
      // row, by position round the box. The FRAG cross-fade does the same for the colour.
      const iA = LX.indexOf(X0) - 1, iB = LX.indexOf(X1) + 1, jA = LY.indexOf(Y0) - 1, jB = LY.indexOf(Y1) + 1;
      for (let j = 0; j + 1 < LY.length; j++) for (let i = 0; i + 1 < nx; i++) {
        if (i >= iA && i < iB && j >= jA && j < jB) continue;   // the detailed model + the stitch strip are there
        const a = j * nx + i, b = a + nx;
        I.push(a, b, a + 1, b, b + 1, a + 1);
      }
      const PW = X1 - X0, PD = Y1 - Y0, PL = 2 * (PW + PD), cl = (v, a0, a1) => Math.min(Math.max(v, a0), a1);
      const perim = (x, y, side) => side === 0 ? cl(x, X0, X1) - X0 : side === 1 ? PW + cl(y, Y0, Y1) - Y0 :
        side === 2 ? PW + PD + X1 - cl(x, X0, X1) : 2 * PW + PD + Y1 - cl(y, Y0, Y1);   // clockwise from the NW corner
      const outer = [], fine = [];
      const addO = (i, j, side) => { const k = j * nx + i; outer.push([k, perim(P[k * 3] * KM + cx, P[k * 3 + 2] * KM + cy, side)]); };
      for (let i = iA; i <= iB; i++) addO(i, jA, 0);
      for (let j = jA + 1; j <= jB; j++) addO(iB, j, 1);
      for (let i = iB - 1; i >= iA; i--) addO(i, jB, 2);
      for (let j = jB - 1; j > jA; j--) addO(iA, j, 3);
      outer.push([outer[0][0], PL]);
      const R1 = SX + 1, PA = pos.array, s0 = P.length / 3;
      const addF = (q, side) => {
        const x = PA[q * 3] * KM + cx, y = PA[q * 3 + 2] * KM + cy;
        fine.push([P.length / 3, perim(x, y, side)]); P.push(PA[q * 3], PA[q * 3 + 1], PA[q * 3 + 2]); U.push(...uvOf(x, y)); D2.push(geo.attributes.hgt.array[q]);
        const nq = side === 0 ? q + 1 : side === 1 ? q + R1 : side === 2 ? q - 1 : q - R1;   // the coast cut between here and the next edge vertex, if any
        const c = q < geo.cuts.n0 ? geo.cuts.cuts.get(Math.min(q, nq) * geo.cuts.n0 + Math.max(q, nq)) : null;
        if (c != null) { const cx2 = PA[c * 3] * KM + cx, cy2 = PA[c * 3 + 2] * KM + cy; fine.push([P.length / 3, perim(cx2, cy2, side)]); P.push(PA[c * 3], 0, PA[c * 3 + 2]); U.push(...uvOf(cx2, cy2)); D2.push(0); }
      };
      for (let i = 0; i <= SX; i++) addF(i, 0);
      for (let j = 1; j <= SZ; j++) addF(j * R1 + SX, 1);
      for (let i = SX - 1; i >= 0; i--) addF(SZ * R1 + i, 2);
      for (let j = SZ - 1; j > 0; j--) addF(j * R1, 3);
      fine.push([s0, PL]);
      for (let a = 0, b = 0; a < fine.length - 1 || b < outer.length - 1;) {   // zip the two loops by perimeter position
        if (b === outer.length - 1 || (a < fine.length - 1 && fine[a + 1][1] <= outer[b + 1][1])) { I.push(fine[a][0], outer[b][0], fine[a + 1][0]); a++; }
        else { I.push(fine[a][0], outer[b][0], outer[b + 1][0]); b++; }
      }
      const g = new THREE.BufferGeometry(), RI = cutCoast({ p: P, u: U, d: D2 }, I, rShore).I;
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setIndex(RI);
      const ru = { map: { value: rtex } };
      for (const k of ['fogCol', 'fogNear', 'fogFar', 'hazeL', 'night', 'bHalf']) ru[k] = uni[k];
      // the detailed model's uv -> the ring texture's uv (warped space is the identity inside the box), for the cross-fade
      const WX = wx1 - wx0, WY = wy1 - wy0;
      uni.rUv.value.set((X0 - wx0) / WX, 1 - (Y1 - wy0) / WY, (X1 - X0) / WX, (Y1 - Y0) / WY); uni.rMap.value = rtex; uni.rOn.value = 1;
      ring.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: ru, vertexShader: RING_VERT, fragmentShader: RING_FRAG, side: THREE.DoubleSide }));
      ring.mesh.frustumCulled = false; ring.verts = P.length / 3; ring.tris = RI.length / 3;
      ren.initTexture(rtex); await ren.compileAsync(ring.mesh, cam, scene).catch(() => {});
      scene.add(ring.mesh); moving = true;
    } catch (e) { console.warn('venue3d edge ring', e); }
  };

  // round 10 chop: the slice's fetch map (chop-<SLICE>.png, tools/venue3d/chop.py) as its own small texture at the swell
  // grid (70 m, GPU bilinear: the field is smooth), and the chop bands turned to the slice's WIND direction (meta.wind).
  // 21 Dec: 24 compass presets every 15 deg (tools/venue3d/presets.py, meta.dirs): wind-/chop-/waves-D000..D345.png =
  // wind or swell FROM that bearing. The forecast picks the nearest one for the wind (flow + chop) and, separately, the
  // nearest one for the swell (its own direction, height scales the crests). The guide's three slices still work.
  const DIRS = meta.dirs && meta.dirs.ids ? meta.dirs : null;
  const bearOf = id => { const s = [...((meta.wind && meta.wind.slices) || []), ...((meta.waves && meta.waves.slices) || [])].find(w => w.id === id); return s ? s.bear : /^D\d{3}$/.test(id) ? +id.slice(1) : 0; };
  const presetOf = deg => { const st = DIRS.step; return 'D' + String(Math.round((((deg % 360) + 360) % 360) / st) * st % 360).padStart(3, '0'); };
  const CP = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
  const compass = deg => Object.keys(CP)[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
  // which guide slice (and so which of Kai's speed zones) a bearing belongs to: inside the slice's label range (SW–W = 225..270)
  const guideKey = b => { for (const s of (meta.wind && meta.wind.slices) || []) { const [a, z] = s.label.split(/[^A-Z]+/).map(n => CP[n]); if (a == null || z == null) continue; if ((((b - a) % 360) + 360) % 360 <= (((z - a) % 360) + 360) % 360 + 1e-6) return s.id; } return null; };
  let calm = false;
  const chop = { tex: null, k: [] };
  const loadChop = async id => {
    try {
      const bmp = await createImageBitmap(await (await fetch(base + 'chop-' + id + '.png')).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
      const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
      const src = x.getImageData(0, 0, cv.width, cv.height).data, n = cv.width, m = cv.height, px = new Uint8Array(n * m * 4);
      for (let j = 0; j < m; j++) px.set(src.subarray(j * n * 4, (j + 1) * n * 4), (m - 1 - j) * n * 4);   // first PNG row = north = vUv.y 1
      // B = smooth random field (the chop's phase warp, ~150 m blobs): seeded random values every 2 cells, bilinear between
      { let sd = 1215; const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
        const gn = (n >> 1) + 2, gm = (m >> 1) + 2, G = Float32Array.from({ length: gn * gm }, rnd);
        for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
          const fx = i / 2, fy = j / 2, x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, k = y0 * gn + x0;
          const s = tx * tx * (3 - 2 * tx), u = ty * ty * (3 - 2 * ty);
          px[(j * n + i) * 4 + 2] = Math.round(255 * ((G[k] * (1 - s) + G[k + 1] * s) * (1 - u) + (G[k + gn] * (1 - s) + G[k + gn + 1] * s) * u));
        } }
      const t = new THREE.DataTexture(px, n, m, THREE.RGBAFormat);
      t.flipY = false; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
      if (chop.tex) chop.tex.dispose();
      chop.tex = t; uni.cmap.value = t; uni.cSz.value.set(n, m);
      const b = bearOf(id) * Math.PI / 180;   // 21 Dec: guide slice or compass preset
      chop.k = [...CHOP_BANDS, CHOP_REB].map(([deg, lam, a]) => {
        const r = b + deg * Math.PI / 180, kw = Math.PI * 2 / (lam / 1000);   // per km (world units)
        return [-Math.sin(r) * kw, Math.cos(r) * kw, Math.PI * 2 / (0.18 * Math.sqrt(lam)), a];   // k.x, k.z (y south = +z), omega, slope
      });
      uni.cIk.value.set(...chop.k.map(([kx, kz]) => 1 / Math.hypot(kx, kz)));
      uni.chopOn.value = calm ? 0 : 1; chop.id = id;
    } catch (e) { console.warn('venue3d chop', e); uni.chopOn.value = 0; }
  };
  const chopStep = t => {   // per frame: band phases wrapped on the CPU (keeps the shader's phase small and precise)
    if (!chop.k.length) return;
    [uni.cB0, uni.cB1, uni.cB2, uni.cBr].forEach((u, i) => { const [kx, kz, w, a] = chop.k[i]; u.value.set(kx, kz, (w * t) % (Math.PI * 2), a); });
  };

  // swell (day only): the guide's wave model, exaggerated, drawn by the terrain shader from a small phase texture.
  // Loaded after the first frame so it never delays the map.
  const swell = { id: null, tex: null, want: null, job: null };
  // 22 Dec (James: the parents' guide gets the same map without the wind and waves): still sea, no wind lines, and no
  // redrawing while nothing moves. Whatever wind and sea was set before comes straight back.
  const setCalm = on => {
    calm = on; wind.on = !!WN && !on; wind.meshes.forEach(m => { m.visible = wind.on; });
    uni.swellOn.value = !on && swell.id ? 1 : 0; uni.chopOn.value = !on && chop.id ? 1 : 0; moving = true;
  };
  // 21 Dec: o.wind = wind preset for the chop + streaks (else the same id), o.amp = crest height x. One at a time, and the
  // newest request always wins (dragging the wind dial asks for many in a row).
  const loadSwell = (id, o = {}) => {
    if (night || !meta.waves) return Promise.resolve();
    swell.want = [id, o];
    return swell.job ||= (async () => { while (swell.want) { const w = swell.want; swell.want = null; await loadSwell1(...w); } swell.job = null; })();
  };
  const loadSwell1 = async (id, o) => {
    try {
     if (swell.id !== id || swell.amp !== (o.amp ?? 1)) {
      const Wv = await heights(base + 'waves-' + id + '.png', true), L = meta.waves.length / MINI;   // round 10: miniature wavelength
      // upsample x3 on the CPU by interpolating the travel time itself (smooth), then take cos/sin: the GPU then filters
      // 23 m cells (~28 per wavelength) instead of 70 m (~9), so crest edges stay smooth close up. No extra download.
      // Round 10: x4 (17.5 m cells) once the crests are drawn shorter, so a wavelength still spans ~15 texels.
      const amp = o.amp ?? 1, U = MINI > 1.5 ? 4 : 3, ow = (Wv.w - 1) * U + 1, oh = (Wv.h - 1) * U + 1, px = new Uint8Array(ow * oh * 4);
      for (let j = 0; j < oh; j++) {
        const fy = j / U, y0 = Math.min(fy | 0, Wv.h - 2), ty = fy - y0;
        const row = (oh - 1 - j) * ow;   // the PNG's first row is the north edge = vUv.y 1 = the texture's last row
        for (let i = 0; i < ow; i++) {
          const fx = i / U, x0 = Math.min(fx | 0, Wv.w - 2), tx = fx - x0, k = y0 * Wv.w + x0;
          const bl = (A, q) => (A[q] * (1 - tx) + A[q + 1] * tx) * (1 - ty) + (A[q + Wv.w] * (1 - tx) + A[q + Wv.w + 1] * tx) * ty;
          const th = bl(Wv.t, k) / L * Math.PI * 2, q = (row + i) * 4;
          px[q] = Math.round(127.5 + 127.5 * Math.cos(th)); px[q + 1] = Math.round(127.5 + 127.5 * Math.sin(th));
          px[q + 2] = Math.min(255, Math.round(bl(Wv.a, k) * 255 * amp)); px[q + 3] = 255;
        }
      }
      const t = new THREE.DataTexture(px, ow, oh, THREE.RGBAFormat);
      t.flipY = false; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
      if (swell.tex) swell.tex.dispose();
      swell.tex = t; uni.wmap.value = t; uni.wN.value = ow; uni.wM.value = oh; uni.lambda.value = L;
     }
      const wid = o.wind || id;
      if (CHOP && meta.chop && chop.id !== wid) await loadChop(wid);
      uni.swellOn.value = calm ? 0 : 1; uni.shimmer.value = 0;   // the swell replaces the old shimmer
      swell.id = id; swell.amp = o.amp ?? 1; moving = true; if (wind.id !== wid) setWind(wid);
      el.querySelectorAll('[data-swell]').forEach(b => b.setAttribute('aria-pressed', String(o.fc ? b.dataset.swell === 'fc' : b.dataset.swell === id)));
    } catch (e) { console.warn('venue3d swell', e); }
  };

  // 21 Dec round 4: conditions = one state (wind from, kn, waves from, m, s), set by the forecast or by hand in the panel.
  // Forecast = <venue>/forecast.json on our own site: ECMWF open data (IFS, CC BY 4.0, commercial use allowed), 5 days
  // every 3 h, written twice a day by tools/venue3d/forecast.py. Wind -> nearest wind preset + strength (chop height, tracer
  // speed); waves (whole sea: wind waves + swell) -> nearest swell preset + crest height.
  // Test without the forecast: ?wdir=240&ws=18&sdir=255&sh=1.2 (degrees FROM, knots, metres).
  const swAmp = h => Math.min(1.2, h <= 0 ? 0 : Math.min(h / .3, 1) * .15 + h * .55);   // 0.5 m -> .43, 1 m -> .7, 1.5 m -> .98, 2 m+ -> 1.2
  const fc = { data: null, i: -1, now: 0, st: null };
  const getForecast = () => fc.job ||= (async () => {
    const res = await fetch(base + 'forecast.json', { cache: 'no-cache' }); if (!res.ok) throw new Error('forecast ' + res.status);
    const j = await res.json(), T = j.t.map(Date.parse), n = Date.now();
    if (T[T.length - 1] < n) throw new Error('forecast is out of date');
    fc.now = T.reduce((b, t, i) => Math.abs(t - n) < Math.abs(T[b] - n) ? i : b, 0);
    return (fc.data = j);
  })();
  const setStrength = ws => { uni.chopK.value = ws == null ? 1 : Math.min(1.4, Math.pow(ws / 15, 1.2)); wind.str = ws == null ? 1 : .4 + .6 * Math.min(ws / 15, 2.2); };   // 15 kn = the look James signed off
  let onState = () => {}, stT = 0;
  const applyState = (st, wait = 0) => {   // readouts at once; the map once the dial rests for `wait` ms
    fc.st = st; fc.wind = presetOf(st.wd); fc.swell = presetOf(st.sd);
    setStrength(st.ws); moving = true;
    const t = el.querySelector('.v3d-fc');
    if (t) t.textContent = `${compass(st.wd)} ${Math.round(st.ws)} kn \u00b7 waves ${st.sh.toFixed(1)} m ${compass(st.sd)}`;
    onState(st);
    clearTimeout(stT);
    return new Promise(ok => { stT = setTimeout(() => { if (wind.id !== fc.wind) setWind(fc.wind); ok(loadSwell(fc.swell, { wind: fc.wind, amp: swAmp(st.sh), fc: true })); }, wait); });
  };
  const applyForecast = async (i, wait) => {   // i = index into the forecast times (default: now)
    if (SWQ.has('wdir') && i == null) { const wd = +SWQ.get('wdir'), q = (k, d) => SWQ.has(k) ? +SWQ.get(k) : d; fc.i = -1; return applyState({ wd, ws: q('ws', 15), sd: q('sdir', wd), sh: q('sh', 1), own: true }); }
    const f = await getForecast(); fc.i = Math.min(Math.max(i ?? fc.now, 0), f.t.length - 1); i = fc.i;
    const near = (A, d) => A[i] ?? d;
    return applyState({ t: f.t[i], wd: f.wd[i], ws: f.ws[i], gust: f.gust[i], sd: near(f.hd, f.wd[i]), sh: near(f.hs, .3), tp: f.tp[i] }, wait);
  };

  // wind (day only, 15 Dec): the guide's wind lines (venues/explorer.js windFx; meta.wind is read from the guide page by
  // tools/venue3d/wind.py) as curved streaks floating above the water and bending over the hills (17 Dec: shadows removed,
  // James). Speed rules are the guide's:
  // 1.1 + gain*2.4*lane^2 (lane .5, no Weymouth slice uses bias) in an area, x0.45 / x1.55 in its zones, eased in and out.
  // A few hundred particles moved on the CPU (as in the guide), drawn as one draw of 7-point ribbons.
  const WN = !night && meta.wind ? meta.wind : null;
  const wind = { on: !!WN, str: 1, sty: TRACERS[SWQ.get('tracer') ?? el.dataset.tracer] ? +(SWQ.get('tracer') ?? el.dataset.tracer) : 4, id: null, dir: [0, 1], kAt: () => 1, t: 0, ps: [], ex: 1, zd: .8, nAct: 0,
    gd: .65, dv: .8, lc: .5, st: .2, dl: 51 };   // ex: speed exaggeration, zd: zoom dependence (17 Dec night: James's picks ex 1, zd .8, gd .65, dv .8, lc .5, st .2, dl 51)
  // 17 Dec night: st = how hard the flow model steers the air sideways round high ground while it is over LAND (1 = all of
  // it; the thin-layer model sends air round hills rather than over them, median 9 deg / worst 40 deg off the breeze on the
  // slopes, which read as the streaks swinging sideways on the way down); dl = how far the lee reaches downwind, in
  // heights of the ground upwind (cfd.py used a fixed 30; now a slider)
  // 17 Dec late (James): gd = gust patches (how much of the sheltered low ground gets mixed-down gusts), dv = how far the
  // wind swings as the land drops away, lc = land conformity (1 = hug the ground tightly, 0 = a soft blanket over it)
  let setWind = () => {}, windStep = () => {};
  if (WN) {
    // 17 Dec (James): each tracer is a CURVED ribbon of S points traced back along the flow, every point floating a set
    // height above the ground under it, so a tracer bends over a hill like the land does (was: one straight segment whose
    // ends eased up and down, which read as sliding downhill). No ground shadows any more.
    // 17 Dec pm (James): denser when zoomed out. N = the most tracers; how many run depends on zoom (wind.nAct, below)
    const N = PHONE ? 1200 : 2400, P = wind.ps, M = 6, S = M + 1, NV = N * S * 2;
    const g = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(NV * 3), 3).setUsage(THREE.DynamicDrawUsage);   // world point
    const tg = new THREE.BufferAttribute(new Float32Array(NV * 3), 3).setUsage(THREE.DynamicDrawUsage);    // world tangent (to the head)
    const ak = new THREE.BufferAttribute(new Float32Array(NV * 2), 2).setUsage(THREE.DynamicDrawUsage);    // alpha, speed factor k
    const q = new Float32Array(NV * 2), idx = new Uint32Array(N * M * 6);
    for (let n = 0, o = 0; n < N; n++) for (let i = 0; i < S; i++) for (const sd of [-1, 1]) { q[o++] = i / M; q[o++] = sd; }
    for (let n = 0, o = 0; n < N; n++) for (let i = 0; i < M; i++) { const v = (n * S + i) * 2; idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], o); o += 6; }
    g.setAttribute('position', pos); g.setAttribute('tg', tg); g.setAttribute('ak', ak); g.setAttribute('q', new THREE.BufferAttribute(q, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const wu = { res: { value: new THREE.Vector2(1, 1) }, hw: { value: .01 }, fogNear: uni.fogNear, fogFar: uni.fogFar, sty: { value: 0 }, wpx: { value: new THREE.Vector2(1.3, 5) }, look: { value: new THREE.Vector4(1, 1, 0, 1) }, soft: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: wu, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,   // else three draws a transparent DoubleSide mesh twice
      vertexShader: /* glsl */`
        uniform float fogNear, fogFar, hw; uniform vec2 res, wpx;
        attribute vec3 tg; attribute vec2 ak, q;
        varying vec2 vQ; varying float vA, vK;
        void main() {
          mat4 pv = projectionMatrix * viewMatrix;
          vec4 c = pv * vec4(position, 1.0), c2 = pv * vec4(position + tg, 1.0);   // a ribbon facing the camera, along the curve
          vec2 asp = vec2(res.x / res.y, 1.0), sd = normalize((c2.xy / c2.w - c.xy / c.w) * asp + 1e-6);
          float w = clamp(hw * projectionMatrix[1][1], wpx.x / res.y * c.w, wpx.y / res.y * c.w);   // wpx = narrowest / widest, device px across (fill rate)
          c.xy += vec2(-sd.y, sd.x) / asp * w * q.y;
          // 18 Dec (James: tracers "pointing vertically upwards"): a ribbon seen end-on (running at the camera) shrinks to a
          // short upright stick that flickers; fade it as it turns within ~25 deg of the line of sight (down to 20%)
          float face = abs(dot(normalize(tg + 1e-6), normalize(position - cameraPosition)));
          vQ = q; vK = ak.y; vA = ak.x * (1.0 - smoothstep(fogNear, fogFar, c.w)) * (1.0 - .8 * smoothstep(.9, .99, face));
          gl_Position = c;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ; varying float vA, vK; uniform float sty, soft; uniform vec4 look;
        void main() {
          if (sty > 0.5) {   // t = tail 0 .. head 1, y = 0 centre .. 1 edge
            float t = vQ.x, y = abs(vQ.y), aa = fwidth(vQ.y), k = vK;
            const vec3 navy = vec3(0.01, 0.06, 0.16);
            vec3 viv = k < 1.0 ? mix(vec3(0.36, 0.82, 1.0), vec3(0.20, 0.96, 0.40), smoothstep(0.45, 1.0, k)) : mix(vec3(0.20, 0.96, 0.40), vec3(1.0, 0.45, 0.05), smoothstep(1.0, 1.5, k));
            float h = mix(0.45, 1.0, t) * sqrt(clamp((1.0 - t) / 0.06, 0.0, 1.0)); vec4 o;
            if (sty < 1.5) {   // 1 outlined, exactly as in round 4
              float core = h * 0.56, inC = core > 0.0 ? 1.0 - smoothstep(core - aa, core + aa, y) : 0.0, inH = h > 0.0 ? 1.0 - smoothstep(h - 1.5 * aa, h, y) : 0.0;
              o = vec4(mix(navy, viv, inC), max(inC, inH * 0.8) * smoothstep(0.0, 0.35, t));
            } else {   // round 5: look = (vib, op, ink, core), soft
              vec3 nat = k < 1.0 ? mix(vec3(0.66, 0.85, 1.0), vec3(0.27, 0.83, 0.42), smoothstep(0.45, 1.0, k)) : mix(vec3(0.27, 0.83, 0.42), vec3(1.0, 0.54, 0.12), smoothstep(1.0, 1.5, k));
              vec3 cc = look.x < 0.5 ? mix(mix(nat, vec3(1.0), 0.8), nat, look.x * 2.0) : mix(nat, viv, look.x * 2.0 - 1.0);
              float core = h * look.w, inC = core > 0.0 ? 1.0 - smoothstep(min(core * (1.0 - soft), core - aa), core + aa * 0.5, y) : 0.0;
              float edge = look.z > 0.0 && h > 0.0 ? look.z * (1.0 - smoothstep(core * 0.8, h, y)) : 0.0;
              float ca = inC * look.y, a = ca + edge * (1.0 - ca);             // colour laid over its own soft dark edge
              o = vec4((cc * ca + navy * edge * (1.0 - ca)) / max(a, 1e-4), a * smoothstep(0.0, 0.6, t));
            }
            gl_FragColor = vec4(pow(o.rgb, vec3(2.2)), o.a * vA);
            #include <colorspace_fragment>
            return;
          }
          float t = vQ.x, s = 1.0 - vQ.y * vQ.y;
          float a = t * t * smoothstep(1.0, 0.86, t) * s * vA;      // faint tail, bright just behind a soft head
          // 16 Dec: coloured by the CFD speed factor k: pale blue (slow) .. green (the open-sea breeze) .. orange (squeezed)
          float k = vK;
          // 17 Dec pm: k here is the EXAGGERATED speed (wind.ex), so the ramps are wider: blue by 0.45, orange by 1.5
          vec3 col = k < 1.0 ? mix(vec3(0.66, 0.85, 1.0), vec3(0.27, 0.83, 0.42), smoothstep(0.45, 1.0, k))   // pale sky blue: still reads on the blue sea
                             : mix(vec3(0.27, 0.83, 0.42), vec3(1.0, 0.54, 0.12), smoothstep(1.0, 1.5, k));
          gl_FragColor = vec4(pow(col, vec3(2.2)), a * 0.95);
          #include <colorspace_fragment>
        }`,
    });
    const lines = new THREE.Mesh(g, mat);
    lines.frustumCulled = false; lines.renderOrder = 2;
    scene.add(lines); wind.meshes = [lines]; wind.res = wu.res;
    for (let n = 0; n < N; n++) P.push({ x: 0, y: 0, age: 9, max: 0, k: null, h: null, ph: 0 });
    wind.setTracer = n => {
      const T = TRACERS[n]; if (!T) return; const pr = Math.min(devicePixelRatio, PHONE ? 1.75 : 2);
      wind.sty = +n; wu.sty.value = +n; wu.wpx.value.set(...(n > 0 ? [T.lo * pr, T.hi * pr] : [1.3, 5])); wind.T = { ...T };
      if (n > 1) { wu.look.value.set(T.vib, T.op, T.ink, T.core); wu.soft.value = T.soft; }
    };
    // test page sliders: change the current look without touching TRACERS. size = x the style's own width
    wind.tuneTracer = o => {
      if (wind.sty < 2) return; const T = Object.assign(wind.T, o), B = TRACERS[wind.sty], z = T.size || 1, pr = Math.min(devicePixelRatio, PHONE ? 1.75 : 2);
      T.w = B.w * z; wu.wpx.value.set(B.lo * pr * z, B.hi * pr * z); if (T.ink > 0 && B.ink === 0) T.core = .6; else T.core = B.core;
      wu.look.value.set(T.vib, T.op, T.ink, T.core); wu.soft.value = T.soft; moving = true;
    };
    wind.setTracer(wind.sty);
    const N0 = PHONE ? 480 : 960;   // tracers when zoomed in (d 3): the density James likes

    // zones of the current slice as a 40 m lookup grid (same Catmull-Rom outline as the guide), feathered one cell
    const smoothPath = p => {
      const Q = []; for (let i = 0; i < p.length; i += 2) Q.push([p[i], p[i + 1]]);
      const n = Q.length, at = i => Q[(i + n) % n], path = new Path2D(); path.moveTo(...Q[0]);
      for (let i = 0; i < n; i++) { const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        path.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]); }
      path.closePath(); return path;
    };
    const zoneAt = id => {
      const z = WN.areas.flatMap(a => (a.zones[id] || []));
      if (!z.length) return () => 1;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      z.forEach(o => { for (let i = 0; i < o.p.length; i += 2) { x0 = Math.min(x0, o.p[i]); x1 = Math.max(x1, o.p[i]); y0 = Math.min(y0, o.p[i + 1]); y1 = Math.max(y1, o.p[i + 1]); } });
      const C = 40; x0 -= 2 * C; y0 -= 2 * C;
      const gw = Math.ceil((x1 - x0) / C) + 3, gh = Math.ceil((y1 - y0) / C) + 3;
      const m = document.createElement('canvas'); m.width = gw; m.height = gh;
      const c = m.getContext('2d', { willReadFrequently: true });
      c.filter = 'blur(1px)'; c.setTransform(1 / C, 0, 0, 1 / C, -x0 / C, -y0 / C);
      z.forEach(o => { c.fillStyle = o.k === 'more' ? '#00ff00' : '#ff0000'; c.fill(smoothPath(o.p)); });
      const px = c.getImageData(0, 0, gw, gh).data, v = new Float32Array(gw * gh);
      for (let i = 0; i < v.length; i++) { const kk = px[i * 4 + 1] > px[i * 4] ? WN.zoneK.more : WN.zoneK.light; v[i] = 1 + (kk - 1) * px[i * 4 + 3] / 255; }
      return (x, y) => { const i = Math.floor((x - x0) / C), j = Math.floor((y - y0) / C); return i < 0 || j < 0 || i >= gw || j >= gh ? 1 : v[j * gw + i]; };
    };
    // the area's speed (the guide applies it to the whole area view; here inside its box, feathered over 800 m)
    const mulAt = (id, x, y) => {
      for (const a of WN.areas) {
        const [ax0, ay0, ax1, ay1] = a.box, f = a.field[id] || a.field['*'];
        if (!f || x < ax0 || y < ay0 || x > ax1 || y > ay1) continue;
        const w = Math.min(1, Math.min(x - ax0, ax1 - x, y - ay0, ay1 - y) / 800);
        return WN.base + (f.gain ?? .9) * WN.gainK * .25 * w;
      }
      return WN.base;
    };
    // 16 Dec: basic CFD (tools/venue3d/cfd.py): thin-layer flow under a lid 20% above the Bill, one 100 m grid of the
    // local wind (u east, v south, 1 = the open-sea breeze) per slice, ~24 KB, fetched when the slice is picked.
    const CF = WN.cfd, FM = (CF && CF.margin) || 0, flows = {};   // FM: metres the flow grid runs past the box (21 Dec)
    let flow = null;
    const loadFlow = id => flows[id] || (flows[id] = (async () => {
      const bmp = await createImageBitmap(await (await fetch(base + 'wind-' + id + '.png')).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
      const px = x.getImageData(0, 0, c.width, c.height).data, n = c.width * c.height, u = new Float32Array(n), v = new Float32Array(n);
      for (let k = 0; k < n; k++) { u[k] = (px[k * 4] - CF.enc.mid) / CF.enc.k; v[k] = (px[k * 4 + 1] - CF.enc.mid) / CF.enc.k; }
      return { id, w: c.width, h: c.height, u, v };
    })());
    const flowAt = (x, y) => {   // bilinear, cell centres; outside the grid = the plain breeze
      const f = flow; if (!f) return null;
      const fx = (x - meta.box[0] + FM) / CF.cell - .5, fy = (y - meta.box[1] + FM) / CF.cell - .5;
      const i = Math.max(0, Math.min(f.w - 2, fx | 0)), j = Math.max(0, Math.min(f.h - 2, fy | 0));
      const a = Math.max(0, Math.min(1, fx - i)), b = Math.max(0, Math.min(1, fy - j)), q = j * f.w + i;
      const bl = A => (A[q] * (1 - a) + A[q + 1] * a) * (1 - b) + (A[q + f.w] * (1 - a) + A[q + f.w + 1] * a) * b;
      return [bl(f.u), bl(f.v)];
    };
    wind.flowAt = flowAt;
    wind.fetch = id => loadFlow(id).then(f => { flows[id].done = f; if (wind.id === id) { flow = f; moving = true; } }).catch(e => { wind.noFlow = true; console.warn('venue3d wind', e); });   // after the first frame (wind.live), like the swell
    // 17 Dec: more tracers where the wind is stronger. A fast tracer also leaves sooner, so uniform spawning makes fast
    // water look EMPTIER; spawn with odds ~ exp(6(k-1)) (up to 6 tries): the CFD's 10-20% squeeze becomes ~2x the tracers.
    // 17 Dec pm: only on the model (zoomed out, most of the spawn circle was off the box = invisible tracers), and the
    // odds never drop below k 0.7's, so the sheltered lee still has (slow, short, blue) tracers instead of none.
    // 21 Dec round 5 (James: "the boundaries are causing some interference ... clustering"): tracers used to start on a straight
    // line across the wind (3 in 10) and only inside the box, so they bunched along its upwind edge (11x the normal
    // number in a northerly). Now they start evenly over an area that reaches past the box on the UPWIND side (live.x0..y1, up
    // to FM metres, on the wide flow of cfd.py) and is moved upwind by the distance a tracer drifts in half a life, so they
    // arrive on the map already spread out. Out there they are worked out but not drawn.
    const live = { x0: 0, y0: 0, x1: 0, y1: 0, sh: 0 };
    // crowding: slow air behind a coast or hill holds on to its tracers, so they piled up in lanes. OCC counts them once a frame
    // and windStep ages the ones in a cell with more than its share faster (fast water may hold up to 1.6x)
    const OCN = 20, OCC = new Uint16Array(OCN * OCN), occ = { x: 0, y: 0, c: 1, mean: 1 };   // tracers per cell of a 20 x 20 grid over the view circle
    const occAt = (x, y) => { const i = Math.floor((x - occ.x) / occ.c), j = Math.floor((y - occ.y) / occ.c); return i < 0 || j < 0 || i >= OCN || j >= OCN ? -1 : j * OCN + i; };
    const spawn = (p, tx, ty, R) => {
      const [dx, dy] = wind.dir, ox = tx - dx * live.sh, oy = ty - dy * live.sh;
      for (let tries = 0; tries < 12; tries++) {
        const r = R * Math.sqrt(Math.random()), a = Math.random() * 6.2832; p.x = ox + r * Math.cos(a); p.y = oy + r * Math.sin(a);
        if (p.x < live.x0 || p.x > live.x1 || p.y < live.y0 || p.y > live.y1) continue;
        // over land the pull toward fast air is halved: the hill tops are always "fast", and drew a clump each
        const k = Math.min(Math.max(gustK(wind.kAt(p.x, p.y), p.x, p.y), .7), 1.6), land = hAt(p.x, p.y) > 2;
        if (Math.random() < .35 * (land ? Math.min(Math.exp(3 * (k - 1)), 1.5) : Math.exp(6 * (k - 1)))) break;   // k 1.1 -> x1.8 odds, 0.85 -> x0.4
      }
      p.max = 1.3 + Math.random() * 1.7; p.age = p.first ? Math.random() * .75 * p.max : 0; p.k = null; p.ph = Math.random() * 6.2832;   // first: mixed ages, or they all blink out together
    };
    // 17 Dec late: what the land upwind does to the air. obs = how far the ground under a point sits below the high ground
    // upwind of it (metres, real), fading over 3 km downwind of the hill: 0 in open water or on a summit, ~150 in the
    // lee of the Bill. One 100 m grid per slice, built once when the slice is picked (~40k cells x 30 steps).
    // 17 Dec night: the same march now also makes the wind SHADOW (moved here from cfd.py lee() so its length is a slider):
    // behind ground dz metres higher, x upwind, the speed is cut by .7 * (1 - x / (dl * dz)), faded in for dz 5..40 m.
    // obs fades over the same dl * dz, so the gusts and swings end where the shadow ends.
    const [OX0, OY0, OX1, OY1] = meta.box, OC = 100, OW = Math.ceil((OX1 - OX0) / OC), OH = Math.ceil((OY1 - OY0) / OC), obsGrids = {};
    let obs = null, shade = null;
    const blur = a => {   // two passes of a 1-2-1 kernel each way ~ the old gaussian 1.2 (soft edges, no grid steps)
      const b = new Float32Array(a.length);
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) { const q = j * OW + i; b[q] = (a[i > 0 ? q - 1 : q] + 2 * a[q] + a[i < OW - 1 ? q + 1 : q]) * .25; }
        for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) { const q = j * OW + i; a[q] = (b[j > 0 ? q - OW : q] + 2 * b[q] + b[j < OH - 1 ? q + OW : q]) * .25; }
      }
      return a;
    };
    const buildObs = id => {
      const key = id + '|' + wind.dl; if (obsGrids[key]) return obsGrids[key];
      const [dx, dy] = wind.dir, o = new Float32Array(OW * OH), f = new Float32Array(OW * OH), dl = wind.dl, far = Math.min(dl * 160, 15000);
      for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) {
        const x = OX0 + (i + .5) * OC, y = OY0 + (j + .5) * OC, here = Math.max(hAt(x, y), 0);
        let m = 0, sh = 0;
        for (let s = 100; s <= far; s += 100) {
          const dz = Math.max(hAt(x - dx * s, y - dy * s), 0) - here; if (dz <= 0) continue;
          const fade = 1 - s / (dl * dz); if (fade <= 0) continue;
          m = Math.max(m, dz * fade); sh = Math.max(sh, Math.min(1, Math.max(0, (dz - 5) / 35)) * fade);
        }
        o[j * OW + i] = m; f[j * OW + i] = sh;
      }
      blur(f); for (let q = 0; q < f.length; q++) f[q] = 1 - .7 * f[q];
      return (obsGrids[key] = { o, f });
    };
    const grid = (A, x, y) => {   // bilinear on a 100 m grid
      const fx = Math.min(Math.max((x - OX0) / OC - .5, 0), OW - 1.001), fy = Math.min(Math.max((y - OY0) / OC - .5, 0), OH - 1.001);
      const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, q = j * OW + i;
      return (A[q] * (1 - a) + A[q + 1] * a) * (1 - b) + (A[q + OW] * (1 - a) + A[q + OW + 1] * a) * b;
    };
    const obsAt = (x, y) => obs ? grid(obs, x, y) : 0;          // metres below the high ground upwind
    const shadeAt = (x, y) => shade ? grid(shade, x, y) : 1;    // wind shadow multiplier (1 open, .3 fully sheltered)
    // 18 Dec (James: tracers "pointing vertically upwards as they descend ... glitch about a little"): the height each
    // tracer floats at used to be worked out per tracer, per frame (a held head height, look-ahead, tail cut, nose-up
    // guard). Those rules switched on and off as tracers moved, so ribbons jumped in length and height from frame to
    // frame. Now there is ONE smooth air surface per slice (50 m grid, world heights): never below the ground, climbing at
    // most `rise` ahead of a hill, gliding down at most `sink` after one (two sweeps along the wind, semi-Lagrangian with a
    // 2-cell step so every value read is already final). Every ribbon point floats on it: same place, same height, always.
    const EC = 50, EW = Math.ceil((OX1 - OX0) / EC), EH = Math.ceil((OY1 - OY0) / EC), envGrids = {};
    let env = null;
    const envSample = (A, x, y) => {
      const fx = Math.min(Math.max((x - OX0) / EC - .5, 0), EW - 1.001), fy = Math.min(Math.max((y - OY0) / EC - .5, 0), EH - 1.001);
      const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, q = j * EW + i;
      return (A[q] * (1 - a) + A[q + 1] * a) * (1 - b) + (A[q + EW] * (1 - a) + A[q + EW + 1] * a) * b;
    };
    const buildEnv = id => {
      const key = id + '|' + wind.lc; if (envGrids[key]) return envGrids[key];
      // lc .5: climb <= 22 deg, glide <= 12 deg (world); the old .76 climb (37 deg) stood up like hairs on Portland's west cliffs
      const lc = wind.lc, rise = .15 + .5 * lc, sink = .06 + .3 * lc, [dx, dy] = wind.dir, n = EW * EH, hh = EC * .5;
      const e = new Float32Array(n), pr = new Float32Array(n), ord = new Uint32Array(n);
      for (let j = 0; j < EH; j++) for (let i = 0; i < EW; i++) {
        const q = j * EW + i, x = OX0 + (i + .5) * EC, y = OY0 + (j + .5) * EC;
        e[q] = Math.max(0, meshY(x, y), meshY(x - hh, y), meshY(x + hh, y), meshY(x, y - hh), meshY(x, y + hh));   // the cell's highest ground (mesh triangles are ~57 m)
        pr[q] = x * dx + y * dy; ord[q] = q;
      }
      ord.sort((a, b) => pr[a] - pr[b]);
      const S2 = EC * 2, ds = S2 / KM, inG = (x, y) => x > OX0 + EC && x < OX1 - EC && y > OY0 + EC && y < OY1 - EC;
      for (let k = 0; k < n; k++) {   // downwind sweep: glide
        const q = ord[k], x = OX0 + (q % EW + .5) * EC, y = OY0 + ((q / EW | 0) + .5) * EC, ux = x - dx * S2, uy = y - dy * S2;
        if (inG(ux, uy)) e[q] = Math.max(e[q], envSample(e, ux, uy) - sink * ds);
      }
      for (let k = n - 1; k >= 0; k--) {   // upwind sweep: start climbing before a hill
        const q = ord[k], x = OX0 + (q % EW + .5) * EC, y = OY0 + ((q / EW | 0) + .5) * EC, ux = x + dx * S2, uy = y + dy * S2;
        if (inG(ux, uy)) e[q] = Math.max(e[q], envSample(e, ux, uy) - rise * ds);
      }
      return (envGrids[key] = e);
    };
    const envAt = (x, y) => env ? envSample(env, x, y) : 0;
    // sideways steering by the flow model, eased off over land by wind.st (water keeps all of it: the bend round Portland)
    const steer = (x, y, fx, fy) => {
      const l = Math.min(1, Math.max(0, hAt(x, y) / 10)); if (l <= 0) return [fx, fy];
      const s = 1 - (1 - wind.st) * l, [dx, dy] = wind.dir, ax = dx + (fx - dx) * s, ay = dy + (fy - dy) * s, n = Math.hypot(ax, ay) || 1;
      return [ax / n, ay / n];
    };
    // smooth value noise (0..1), for the gust patches and the direction swings: random but coherent, so neighbouring
    // tracers gust and turn together instead of each flickering on its own
    const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const vn = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, sa = a * a * (3 - 2 * a), sb = b * b * (3 - 2 * b);
      return (hash(i, j) * (1 - sa) + hash(i + 1, j) * sa) * (1 - sb) + (hash(i, j + 1) * (1 - sa) + hash(i + 1, j + 1) * sa) * sb;
    };
    // gusts: in the sheltered low ground below a hill the stronger air above mixes down in patches. A patch is where the
    // noise (stretched along the wind, drifting downwind ~250 m/s on screen) tops a threshold set by wind.gd; there the
    // speed is pulled up to 1.3x the open-sea breeze. Nothing changes where nothing upwind is higher (obs 0).
    const gustK = (k, x, y) => {
      if (wind.gd <= 0) return k;
      const sh = Math.min(1, Math.max(0, (obsAt(x, y) - 12) / 50)); if (sh <= 0) return k;
      const [dx, dy] = wind.dir, a = x * dx + y * dy, c = y * dx - x * dy, t = wind.t;
      const n = .6 * vn(a / 700 - t * .35, c / 380) + .4 * vn(a / 420 - t * .55 + 17.3, c / 260 + 31.7);
      const th = .78 - .45 * wind.gd, m = Math.min(1, Math.max(0, (n - th) / .08));
      return k + (Math.max(k, 1.3) - k) * m * m * (3 - 2 * m) * sh;
    };
    // direction: the flow swings either way below high ground, more the bigger the drop from the hill upwind
    // (wind.dv 1 = up to ~45 degrees below the Bill), slowly wandering in time
    const turn = (x, y, ux, uy) => {
      if (wind.dv <= 0) return [ux, uy];
      const o = obsAt(x, y); if (o < 3) return [ux, uy];
      const [dx, dy] = wind.dir, a = x * dx + y * dy, c = y * dx - x * dy;
      const r = wind.dv * .8 * Math.min(o / 120, 1.25) * (2 * vn(a / 1100 - wind.t * .12 + 53.1, c / 700 + 7.7) - 1) * 1.6;
      const cs = Math.cos(r), sn = Math.sin(r);
      return [ux * cs - uy * sn, ux * sn + uy * cs];
    };
    setWind = id => {
      const s = WN.slices.find(w => w.id === id); if (!s && !(DIRS && DIRS.ids.includes(id))) return;
      const gk = s ? id : guideKey(bearOf(id)), b = bearOf(id) * Math.PI / 180, zk = zoneAt(gk);   // 21 Dec: presets use the zones of the guide slice they fall in
      wind.id = id; wind.dir = [-Math.sin(b), Math.cos(b)];   // the way the wind blows (bear = where it comes from), y south
      ({ o: obs, f: shade } = buildObs(id)); { const t0 = performance.now(); env = buildEnv(id); wind.envMs = Math.round(performance.now() - t0); }
      Object.assign(wind, { obsAt, shadeAt, envAt, steer, gustK, turn, meshY, hAt });   // for tests (el.v3d.wind)
      wind.relee = () => { if (!wind.id) return; const t0 = performance.now(); ({ o: obs, f: shade } = buildObs(wind.id)); env = buildEnv(wind.id); wind.leeMs = Math.round(performance.now() - t0); };
      wind.kAt = (x, y) => { const f = flowAt(x, y); return (f ? Math.hypot(f[0], f[1]) * shadeAt(x, y) : mulAt(gk, x, y) / WN.base) * zk(x, y); };
      if (CF) { flow = flows[id] && flows[id].done ? flows[id].done : null; if (wind.live) wind.fetch(id); }
      P.forEach(p => { p.age = 9; p.max = 0; p.first = true; }); wind.t0 = wind.t; wind.fade = .5;   // t0: the new lines fade in together
      moving = true;
    };
    const [BX0, BY0, BX1, BY1] = meta.box;
    windStep = (t) => {
      const dt = Math.min(Math.max(t - wind.t, 0), .1); wind.t = t;
      if (!wind.on) return;
      // 23 Dec (James: "i don't want a flicker of tracers as we are zooming in, i only want the real tracers"): none while the
      // opening waits up high and drops (they were drawn for the wrong height, blinked out, came back and re-formed). Once the
      // camera has all but landed and the wind grid is here, one fresh set fades in and stays.
      if (wind.hold) {
        const wait = wind.hold === 1 || (fly && fly.log && t - fly.t0 < fly.dur * .8) || (CF && !flow && !wind.noFlow);
        if (wait) { wind.meshes.forEach(m => { m.visible = false; }); return; }
        wind.hold = 0; wind.t0 = t; wind.fade = .9; P.forEach(p => { p.age = 9; p.max = 0; p.first = true; }); wind.meshes.forEach(m => { m.visible = true; });
      }
      const d = view.d || fitDist(), tx = view.t.x * KM + cx, ty = view.t.z * KM + cy;
      const T = wind.T, R = d * KM * .6, V = d * KM * .11 * wind.str, V0 = d * KM * .11, hov = d * .016, w = d * .0017 * T.w, [dx, dy] = wind.dir;
      const ek = 1 - Math.exp(-dt * 7.5);
      const PA = pos.array, TA = tg.array, KA = ak.array, X = new Float32Array(S), Yy = new Float32Array(S), H = new Float32Array(S), G = new Float32Array(S), Gm = new Float32Array(M);
      wu.hw.value = w;
      // 17 Dec pm (James: "too much zoom dependency, prefer the higher densities"): how many tracers run. A = the area they
      // cover (spawn circle clipped to the model), A0 = the same zoomed in (d 3). nAct = N0 * (A / A0)^(1 - wind.zd):
      // zd 1 = the old behaviour (same count at every zoom, so sparse on the water when zoomed out), zd 0 = the same
      // density on the water at every zoom (capped at N). wind.zd is the test slider (?tune).
      const up = Math.min(FM, V * .9) , D5 = .05; live.sh = Math.min(V * .75, R * .4);
      live.x0 = BX0 + (BX1 - BX0) * D5 - up * Math.max(dx, 0) * 1.3; live.x1 = BX1 - (BX1 - BX0) * D5 + up * Math.max(-dx, 0) * 1.3;
      live.y0 = BY0 + (BY1 - BY0) * D5 - up * Math.max(dy, 0) * 1.3; live.y1 = BY1 - (BY1 - BY0) * D5 + up * Math.max(-dy, 0) * 1.3;
      const side = (c, lo, hi) => Math.max(0, Math.min(c + R, hi) - Math.max(c - R, lo));
      const A = side(tx, BX0, BX1) * side(ty, BY0, BY1) * .785, R0 = 3 * KM * .6, A0 = 4 * R0 * R0 * .785;
      // + the ones upwind of the map that are not drawn (LA / A of them), so the map itself is as full as before
      const ox = tx - dx * live.sh, oy = ty - dy * live.sh, LA = side(ox, live.x0, live.x1) * side(oy, live.y0, live.y1) * .785;
      const nAct = Math.min(N, Math.round(T.den * N0 * Math.pow(Math.max(A / A0, 1), 1 - wind.zd) * Math.min(Math.max(A > 0 ? LA / A : 1, 1), 1.5)));
      const fadeIn = Math.min(1, Math.max(0, (t - (wind.t0 || 0)) / (wind.fade || .5)));
      if (nAct !== wind.nAct) { for (let n = nAct; n < (wind.nAct || N); n++) { P[n].age = 9; P[n].max = 0; P[n].first = true; } wind.nAct = nAct; g.setDrawRange(0, nAct * M * 6); }
      occ.c = R * 2.4 / OCN; occ.x = ox - R * 1.2; occ.y = oy - R * 1.2; occ.mean = Math.max(1, nAct * occ.c * occ.c / Math.max(LA, occ.c * occ.c)); OCC.fill(0);
      for (let n = 0; n < nAct; n++) { const p = P[n]; if (p.age > p.max) continue; const q = occAt(p.x, p.y); if (q >= 0) OCC[q]++; }
      for (let n = 0; n < nAct; n++) {
        const p = P[n], rx = p.x - tx, ry = p.y - ty;
        if (p.age > p.max || rx * rx + ry * ry > R * R * 2.1) { spawn(p, tx, ty, R); p.first = false; }
        const k = gustK(wind.kAt(p.x, p.y), p.x, p.y); p.k = p.k == null ? k : p.k + (k - p.k) * ek;   // 17 Dec late: + mixed-down gusts   // ease into and out of a zone, like the guide
        const f = flowAt(p.x, p.y), fs = f ? Math.hypot(f[0], f[1]) : 0, [ux, uy] = turn(p.x, p.y, ...(fs > .05 ? steer(p.x, p.y, f[0] / fs, f[1] / fs) : [dx, dy]));   // CFD: bend round Portland; then the swing below hills
        // 17 Dec pm (James: "exaggerate the difference in the speeds"): drawn speed = 1 + (k - 1) x wind.ex, so a 20%
        // squeeze reads as ~45% and the sheltered lee (k ~0.4-0.6) nearly stalls
        const kx = Math.min(Math.max(1 + (p.k - 1) * wind.ex, .2), 2.6);
        const v = V * kx; p.x += ux * v * dt; p.y += uy * v * dt; p.age += dt;
        { const q = occAt(p.x, p.y), over = q < 0 ? 0 : OCC[q] / (occ.mean * Math.min(Math.max(1 + 2.5 * (p.k - 1), .8), 1.6)) - 1.15; if (over > 0) p.age += dt * Math.min(over * 2.5, 3); }   // crowded: fade out sooner, start again elsewhere
        const u = (p.x - BX0) / (BX1 - BX0), qq = (p.y - BY0) / (BY1 - BY0);
        const edge = Math.min(1, Math.max(0, Math.min(u, 1 - u) / .07), Math.max(0, Math.min(qq, 1 - qq) / .06));   // fade where the model fades
        const rx2 = p.x - tx, ry2 = p.y - ty, rr = Math.sqrt(rx2 * rx2 + ry2 * ry2) / R, far = rr < .65 ? 1 : Math.max(0, 1 - (rr - .65) / .35);   // soft rim: no band of far ticks
        const al0 = Math.min(1, p.age / .3) * Math.min(1, Math.max(0, (p.max - p.age) / .4)) * edge * far * fadeIn;
        if (al0 <= .004) { for (let o = n * S * 2; o < (n + 1) * S * 2; o++) KA[o * 2] = 0; continue; }   // off the map or not born yet: worked out, not drawn
        // trace the tail back along the flow (curves round Portland too); each point floats hov above the ground under it,
        // lifted a little early where the ground ahead rises, so the ribbon bends over a hill like the land
        const L = Math.max(V0 * Math.min(wind.str, 1.3) * kx * .5, V0 * .22) * T.len, st = L / M, bob = hov * (1 + .2 * Math.sin(p.ph + t * 1.4));
        X[M] = p.x; Yy[M] = p.y;
        for (let i = M - 1; i >= 0; i--) {
          const fi = flowAt(X[i + 1], Yy[i + 1]), fl = fi ? Math.hypot(fi[0], fi[1]) : 0;
          const [wx0, wy0] = fl > .05 ? turn(X[i + 1], Yy[i + 1], ...steer(X[i + 1], Yy[i + 1], fi[0] / fl, fi[1] / fl)) : [ux, uy];
          X[i] = X[i + 1] - wx0 * st; Yy[i] = Yy[i + 1] - wy0 * st;
        }
        // G = ground under each point, Gm = ground half way between points; each point floats on the air surface (envAt,
        // land conformity sets its rise / glide when it is built), never below the ground under it
        for (let i = 0; i < S; i++) G[i] = Math.max(meshY(X[i], Yy[i]), 0);
        for (let i = 0; i < M; i++) Gm[i] = Math.max(meshY((X[i] + X[i + 1]) * .5, (Yy[i] + Yy[i + 1]) * .5), 0);
        for (let i = 0; i < S; i++) H[i] = envAt(X[i], Yy[i]);
        // float hov above the envelope, then make sure no segment cuts into the ground between its two ends
        for (let i = 0; i < S; i++) H[i] = Math.max(H[i], G[i]) + bob;
        for (let i = 0; i < M; i++) { const lack = Gm[i] + bob * .6 - (H[i] + H[i + 1]) * .5; if (lack > 0) { H[i] += lack; H[i + 1] += lack; } }
        // 18 Dec: a tracer gliding off high ground fades out once the air surface floats well clear of the ground (full up to 2x the
        // normal float height, gone by 3.5x), instead of hanging in the air over the lee
        const clr = (envAt(X[M], Yy[M]) - G[M]) / hov, lift2 = Math.min(1, Math.max(0, (3.5 - clr) / 1.5));
        const al = al0 * lift2;
        for (let i = 0; i < S; i++) {
          const a = Math.max(i - 1, 0), b2 = Math.min(i + 1, M);
          const wx = (X[i] - cx) / KM, wz = (Yy[i] - cy) / KM, tx2 = (X[b2] - X[a]) / KM, ty2 = H[b2] - H[a], tz2 = (Yy[b2] - Yy[a]) / KM;
          for (let sd = 0; sd < 2; sd++) {
            const o = (n * S + i) * 2 + sd;
            PA[o * 3] = wx; PA[o * 3 + 1] = H[i]; PA[o * 3 + 2] = wz;
            TA[o * 3] = tx2; TA[o * 3 + 1] = ty2; TA[o * 3 + 2] = tz2;
            KA[o * 2] = al; KA[o * 2 + 1] = kx;
          }
        }
      }
      pos.needsUpdate = tg.needsUpdate = ak.needsUpdate = true;
    };
  }

  // renderer + camera
  const ren =new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  ren.setPixelRatio(Math.min(devicePixelRatio, PHONE ? 1.75 : 2));
  tex.anisotropy = ren.capabilities.getMaxAnisotropy();
  ren.domElement.className = 'v3d-canvas'; ren.domElement.setAttribute('aria-hidden', 'true');
  const cam = new THREE.PerspectiveCamera(30, 1, .01, EG ? 60 : 90);
  const HOME = { t: toW(-250, 1300, 0), az: Math.PI + .2, el: .68, d: 0 };
  const view = { t: HOME.t.clone(), az: HOME.az, el: HOME.el, d: 0 }, VIEW = view;   // d = 0: fit to the frame
  const mo = { on: false, hold: false };   // guide page <-> full screen, see morph()
  let wid = 0, hei = 0, scrollP = .5, moving = true, onScreen = true, touched = false, fly = null;
  const fitDist = () => 12.5 / Math.min(1, Math.pow(cam.aspect / 1.55, cam.aspect < 1 ? .5 : .7));
  const upNow = () => GUIDE && el.v3d && el.v3d.cover && el.classList.contains('v3d-active') ? el.v3d.cover() / 2 : 0;   // px of the bottom covered by the forecast sheet: the middle of the map sits in the space above it
  // 22 Dec round 4: px of the block's left covered by the page's words (wide screens): the middle of the map sits in the space beside them
  const sideNow = () => GUIDE && el.v3d && el.v3d.side && !el.classList.contains('v3d-active') ? el.v3d.side() / 2 : 0;
  // 22 Dec: px of the block's bottom that carry on UNDER the page's buttons (phones: glass over the map). The picture above
  // that line is exactly what it would be without them; the extra strip only shows more of the same view.
  const underNow = () => GUIDE && el.v3d && el.v3d.under && !el.classList.contains('v3d-active') ? el.v3d.under() : 0;
  const offs = () => { const un = underNow(); if (un) cam.setViewOffset(wid, hei - un, 0, 0, wid, hei); else if (upNow() || sideNow()) cam.setViewOffset(wid, hei, -sideNow(), upNow(), wid, hei); else cam.clearViewOffset(); };
  const fit = () => {
    const h0 = hei; const w0 = wid; wid = el.clientWidth; hei = el.clientHeight; if (wid !== w0 || hei !== h0) ren.setSize(wid, hei, false); else if (mo.on) return;
    if (GUIDE && h0 && h0 !== hei && !mo.hold && el.classList.contains('v3d-active')) {   // full screen changed shape (phone turned): widen or narrow the lens, so the map keeps its place and size
      if (mo.on) { mo.f0 *= hei / h0; mo.f1 *= hei / h0; } else cam.fov = Math.atan(Math.tan(cam.fov * Math.PI / 360) * hei / h0) * 360 / Math.PI; }
    cam.aspect = wid / (hei - underNow());
    // tall frames (phones): copy sits on top, so drop the model into the lower part of the frame (until explored)
    if (cam.aspect < 1 && !GUIDE && !el.classList.contains('v3d-active')) cam.setViewOffset(wid, hei, 0, -hei * .13, wid, hei); else offs();
    cam.updateProjectionMatrix();
    if (wind.res) { const pr = ren.getPixelRatio(); wind.res.value.set(wid * pr, hei * pr); }
    labels.forEach(l => { l.s.style.fontSize = (wid < 500 ? 10 : 11.5) + 'px'; l.w = 0; });
    moving = true;
  };
  // edge round: soft bounds. While dragging, the view target follows a "raw" point through a rubber band: past the box
  // edge it moves less and less and never more than RB km out (iOS-style RB (1 - 1 / (1 + over / RB))); let go and it
  // eases back to the edge (draw()). Zoom-out is capped near the fitted view, so the camera stays near the box.
  const RB = 1.1;
  const rubber = (v, lo, hi) => v < lo ? lo - RB * (1 - 1 / (1 + (lo - v) / RB)) : v > hi ? hi + RB * (1 - 1 / (1 + (v - hi) / RB)) : v;
  const unrub = (v, lo, hi) => { const o = v < lo ? lo - v : v > hi ? v - hi : 0, r = RB * (1 / (1 - Math.min(o, RB * .98) / RB) - 1); return v < lo ? lo - r : v > hi ? hi + r : v; };
  const clampView = (view = VIEW) => {   // 21 Dec: also clamps a flight's end view (zoom buttons)
    view.d = Math.min(Math.max(view.d || fitDist(), .5), EG ? fitDist() * 1.1 : 32);   // 21 Dec: 1.3 -> 1.1 (James: a little less zoom-out)
    view.el = Math.min(Math.max(view.el, .16), 1.5);
    const m = EG ? RB : 0;
    view.t.x = Math.min(Math.max(view.t.x, -W / 2 - m), W / 2 + m); view.t.z = Math.min(Math.max(view.t.z, -D / 2 - m), D / 2 + m);
    if (EG) {
      // 21 Dec (James): zoomed out with a low tilt, the CAMERA could sit 15-25 km past the box (only the point it looks at
      // was held), so dragging walked you off the map. Keep the camera itself within CM km of the box: first cap the
      // distance so its ground offset fits, then slide the target in so the camera lands inside.
      // CM grows on tall phone frames, where the fitted home view itself already sits further out (never moves home)
      const hd = fitDist() * Math.cos(HOME.el), hOver = Math.max(Math.abs(HOME.t.z + Math.cos(HOME.az) * hd) - D / 2, Math.abs(HOME.t.x + Math.sin(HOME.az) * hd) - W / 2, 0);
      const CM = Math.max(2.5, hOver * 1.05 + .5), ce = Math.cos(view.el), ox = Math.sin(view.az) * ce, oz = Math.cos(view.az) * ce;
      const reach = Math.min(Math.abs(ox) > 1e-3 ? (W + CM + m) / Math.abs(ox) : 1e9, Math.abs(oz) > 1e-3 ? (D + CM + m) / Math.abs(oz) : 1e9);
      if (view.d > reach) view.d = reach;
      const lx = W / 2 + CM, lz = D / 2 + CM;
      view.t.x = Math.min(Math.max(view.t.x, -lx - ox * view.d), lx - ox * view.d);
      view.t.z = Math.min(Math.max(view.t.z, -lz - oz * view.d), lz - oz * view.d);
    }
    view.t.y = Math.max(0, lift(hAt(view.t.x * KM + cx, view.t.z * KM + cy)) / KM);
  };
  const place = () => {
    // until someone drags it, the view drifts a little with the page scroll (viewer north over Weymouth, looking south)
    const drift = touched ? 0 : scrollP - .5;
    const d = (view.d || fitDist()) * (touched ? 1 : 1.04 - .08 * scrollP), az = view.az + drift * .32, e2 = view.el - drift * .06, t = view.t;
    cam.position.set(t.x + Math.sin(az) * Math.cos(e2) * d, t.y + Math.sin(e2) * d, t.z + Math.cos(az) * Math.cos(e2) * d);
    cam.lookAt(t);
    if (EG && EG.sky) {   // sky quad: from just under the horizon line (NDC) to the top; off when the horizon is above the frame
      cam.updateMatrixWorld(); cam.getWorldDirection(skyV); skyV.y = 0; skyV.normalize().multiplyScalar(1e4).add(cam.position).project(cam);
      EG.sky.visible = skyV.y < 1.02; EG.sky.material.uniforms.yb.value = Math.max(-1, skyV.y - .03);
    }
    if (EG) { uni.fogNear.value = d + 6; uni.hazeL.value = d * .5 + 25; uni.fogFar.value = 40; }   // fogFar = km PAST THE BOX (the ring runs 45)
    else { uni.fogNear.value = d + 6; uni.fogFar.value = d * 1.6 + 20; }
  };
  let lastT = 0; const LINK_UP = 30;
  const springBack = t => {   // edge round: after a drag past the box edge, ease back to it (reduced motion: jump)
    const dt = Math.min(Math.max(t - lastT, 0), .1); lastT = t;
    if (!EG || ptrs.size || fly || mo.on) return;
    const x = Math.min(Math.max(view.t.x, -W / 2), W / 2), z = Math.min(Math.max(view.t.z, -D / 2), D / 2);
    if (x === view.t.x && z === view.t.z) return;
    const k = REDUCE ? 1 : 1 - Math.exp(-dt * 9);
    view.t.x += (x - view.t.x) * k; view.t.z += (z - view.t.z) * k;
    if (Math.abs(x - view.t.x) + Math.abs(z - view.t.z) < 1e-4) { view.t.x = x; view.t.z = z; }
    view.t.y = Math.max(0, lift(hAt(view.t.x * KM + cx, view.t.z * KM + cy)) / KM); moving = true;
  };
  const v = new THREE.Vector3(), skyV = new THREE.Vector3(); let arrow = null;
  const draw = t => {
    if (fly) {   // eased flight between views
      const k = Math.min(1, (t - fly.t0) / fly.dur), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const arc = Math.sin(Math.PI * (k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2));   // 0 -> 1 -> 0, smooth at both ends
      view.t.lerpVectors(fly.a.t, fly.b.t, e); view.d = (fly.a.d + (fly.b.d - fly.a.d) * e) * (1 + fly.hop * arc);   // lift and swoop
      if (fly.log) view.d = fly.a.d * Math.pow(fly.b.d / fly.a.d, e);   // the opening drop: the same share of the height each moment, so it never rushes the ground
      view.az = fly.a.az + (fly.b.az - fly.a.az) * e; view.el = fly.a.el + (fly.b.el - fly.a.el) * e + fly.hop * .12 * arc;
      if (k >= 1) fly = null;
    }
    if (mo.on) morphStep(t); springBack(t); place(); uni.time.value = t; windStep(t); chopStep(t);
    { const r = t * uni.speed.value / uni.lambda.value * Math.PI * 2; uni.rotCS.value.set(Math.cos(r), Math.sin(r)); }
    if (beams) { const r = t * Math.PI * 2 / 20; beams.rotation.y = -r; uni.rot.value = r; }
    ren.render(scene, cam);
    if (panel) panel.turn(view.az + (touched ? 0 : (scrollP - .5) * .32));
    if (arrow && swell.id) {   // swell travel direction on screen (from the slice bearing), at the view target
      const b = bearOf(swell.id) * Math.PI / 180;
      v.copy(view.t).project(cam); const ax = v.x, ay = v.y;
      v.set(view.t.x - Math.sin(b), view.t.y, view.t.z + Math.cos(b)).project(cam);
      const ang = Math.atan2(-(v.y - ay) * hei, (v.x - ax) * wid) * 180 / Math.PI;
      const r = Math.round(ang); if (r !== arrow._r) { arrow._r = r; arrow.style.transform = `rotate(${r}deg)`; }   // only touch the DOM when it turns
    }
    for (const l of labels) {
      v.copy(l.p).project(cam);
      // 21 Dec (James): a far-off link label sat on the horizon line at low tilts; lift it on a longer stalk as the view gets lower
      const y0 = (-v.y * .5 + .5) * hei;
      const up = l.link ? Math.round(Math.min(Math.max(y0 - 38, 0), LINK_UP * (1 - Math.min(Math.max((view.el - .2) / .45, 0), 1)))) : 0;   // 22 Dec: a shorter stalk near the top edge, so the label stays
      if (l.link && l.up !== up) { l.up = up; l.s.style.setProperty('--up', up + 'px'); }
      const x = (v.x * .5 + .5) * wid, y = (-v.y * .5 + .5) * hei, hw = (l.w ||= l.s.offsetWidth) / 2 + 6;
      l.sx = x; l.sy = y;
      const on = v.z < 1 && x > hw && x < wid - hw && y > 30 + up && y < hei - 12;
      l.s.style.opacity = on ? 1 : 0;   // whole label on screen or none
      // 22 Dec (James: "we have lost the Poole Harbour pointer"): out of the picture, the link waits at the side of the map
      // it lies towards, as a small button with an arrow that keeps pointing at the place. Only where the page asks (data-far).
      const off = l.link && !on && el.dataset.far === '1';
      if (l.link && l.off !== off) { l.off = off; l.w = 0; l.s.classList.toggle('is-off', off); if (!off) l.s.firstChild.nextSibling.style.transform = ''; }
      if (off) {
        const dx = l.p.x - cam.position.x, dz = l.p.z - cam.position.z, sa = Math.sin(view.az), ca = Math.cos(view.az), r = dx * ca - dz * sa, f = -dx * sa - dz * ca;
        const H1 = hei - underNow() - upNow() * 2, wd = (l.w ||= l.s.offsetWidth), px = r >= 0 ? wid - 14 - wd / 2 : 14 + sideNow() * 2 + wd / 2, py = Math.max(H1 * (.5 - .1 * f / Math.hypot(r, f)) + 22, el.classList.contains('v3d-active') ? 174 : 0);   // clear of the close button and compass
        l.s.firstChild.nextSibling.style.transform = `rotate(${Math.round(Math.atan2(r, f) * 180 / Math.PI)}deg)`;
        l.s.style.opacity = 1; l.s.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-100%)`;
        for (const o of labels) if (!o.link && Math.abs(o.sx - px) < wd / 2 + o.w / 2 && Math.abs(o.sy + 14 - py) < 34) o.s.style.opacity = 0;   // no place name half under it
        if (l.on !== 'off') { l.on = 'off'; l.s.tabIndex = 0; l.s.style.pointerEvents = 'auto'; }
        continue;
      }
      if (l.link && l.on !== on) { l.on = on; l.s.tabIndex = on ? 0 : -1; l.s.style.pointerEvents = on ? 'auto' : 'none'; }
      l.s.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
    if (el.v3d && el.v3d.after) el.v3d.after();
  };
  const pv = new THREE.Vector3();
  const project = (x, y) => { pv.copy(toW(x, y, lift(Math.max(hAt(x, y), 0)))).project(cam); return [(pv.x * .5 + .5) * wid, (-pv.y * .5 + .5) * hei, pv.z < 1]; };   // local metres -> px in the block
  el.append(ren.domElement, lay); if (linkLay) el.append(linkLay); fit();
  new ResizeObserver(() => { fit(); if (GUIDE && el.v3d) draw(performance.now() / 1000); }).observe(el);   // redraw at once: a resized canvas is blank

  // ---- explore: drag to move, right-drag / two fingers to turn and tilt, wheel / pinch to zoom ----
  const flyTo = (b, dur = 1.3) => {
    touched = true; if (wind.hold) wind.hold = 2;
    const a = { t: view.t.clone(), d: view.d || fitDist(), az: view.az, el: view.el };
    const bb = { t: b.t.clone(), d: b.d || fitDist(), az: b.az, el: b.el };
    clampView(bb);   // 21 Dec: a zoom-out flight can't end past the limits either
    bb.az = a.az + (((bb.az - a.az) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;   // shortest turn
    // long hops between places rise first, so the ground slides by underneath instead of the camera skimming through hills
    const hop = dur > .8 ? Math.min(.7, a.t.distanceTo(bb.t) / Math.max(a.d, bb.d) * .45) : 0;
    fly = { a, b: bb, hop, t0: performance.now() / 1000, dur: dur * (1 + hop * .35) }; moving = true;
  };
  // 21 Dec: the guide's opening: start far up, looking almost straight down, and drop onto the first view
  const HIGH = 44;
  const high = b => { touched = true; fly = null; view.t.copy(b.t); view.d = HIGH; view.az = b.az + .5; view.el = 1.35; wind.hold = 1; moving = true; };   // hold: 1 = no tracers up here, 2 = on the way down, 0 = as normal
  const drop = (b, dur = 3.6) => { flyTo(b, dur); fly.hop = 0; fly.dur = dur; fly.log = true; };
  // 21 Dec (James: the place must not move when the full-screen map opens or closes): `change` resizes the block; the first
  // frame afterwards is the same picture in the same spot, only with more (or less) map round it. Then it glides to the new middle.
  const TAN = Math.tan(15 * Math.PI / 180);
  // The camera never moves: a bigger block gets a wider lens, so what was there stays pixel for pixel. Closing goes back to 30 deg.
  const morph = (change, dur = .8) => {
    touched = true; fly = null; view.d ||= fitDist(); if (wind.hold) wind.hold = 2;
    const r0 = ren.domElement.getBoundingClientRect(), u0 = upNow(), s0 = sideNow(), h0 = hei - underNow(), f = Math.tan(cam.fov * Math.PI / 360);
    mo.hold = true; change(); fit(); mo.hold = false;
    const r1 = ren.domElement.getBoundingClientRect(), h1 = hei - underNow(), f0 = f * h1 / h0;
    Object.assign(mo, { on: true, t0: performance.now() / 1000, dur: REDUCE ? .01 : dur, f0, f1: el.classList.contains('v3d-active') ? f0 : TAN,
      ox: r0.x + s0 + r0.width / 2 - r1.x - r1.width / 2, oy: r0.y + h0 / 2 - u0 - r1.y - h1 / 2 });
    draw(performance.now() / 1000);   // now, not next frame: no flash of the wrong size
  };
  const morphStep = t => {
    const k = Math.min(1, Math.max(0, (t - mo.t0) / mo.dur)), e = k * k * (3 - 2 * k);
    cam.fov = Math.atan(mo.f0 + (mo.f1 - mo.f0) * e) * 360 / Math.PI;
    if (k < 1) cam.setViewOffset(wid, hei - underNow(), -mo.ox * (1 - e) - sideNow() * e, -mo.oy * (1 - e) + upNow() * e, wid, hei); else { mo.on = false; offs(); }
    cam.updateProjectionMatrix(); moving = true;
  };
  const spot = (x, y, d, az = Math.PI, e2 = .6) => ({ t: toW(x, y, lift(Math.max(hAt(x, y), 0))), d, az, el: e2 });   // aim at the ground, not sea level
  const SPOTS = (meta.spots || [
    ['Harbour', -300, 600, 4.2], ['Bay', 2800, -2600, 7.5], ['White Horse', 2520, -8110, 1.9, .15, .36],
    ['Cliffs', 6900, -5000, 4.6, -.6, .3], ['Portland Bill', -1200, 8300, 3.2, .4, .5],
  ]).map(([n, x, y, d, az, e2]) => [n, spot(x, y, d, az, e2)]);
  const ui = document.createElement('div'); ui.className = 'v3d-ui';
  const SW = !night && meta.waves ? meta.waves.slices : [];
  ui.innerHTML = (SW.length ? '<div class="v3d-swell" role="group" aria-label="Wind and swell direction"><span>' + (WN ? 'Wind &amp; swell' : 'Swell') + '</span><i class="v3d-arrow" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M3 10h11M10 5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></i>' +
      (DIRS && (meta.forecast || SWQ.has('wdir')) ? '<button type="button" data-swell="fc" aria-pressed="false" aria-expanded="false" title="Wind and waves from the forecast, or set your own">Forecast</button>' : '') +
      SW.map(w => `<button type="button" data-swell="${w.id}" aria-pressed="false" title="Wind and swell from ${w.label}">${w.label}</button>`).join('') +
      (WN ? '<button type="button" class="v3d-windt" aria-pressed="true" title="Show or hide the wind lines">Wind</button>' +
        (DIRS ? '<small class="v3d-fc" aria-live="polite"></small>' : '') +
        (WN.cfd ? '<small class="v3d-wkey" title="Wind line colour: blue slower, green the open-sea breeze, orange squeezed faster"><b>slower</b><i aria-hidden="true"></i><b>faster</b></small>' : '') : '') + '</div>' : '') +
    '<button type="button" class="v3d-go">Explore the 3D map</button>' +
    '<div class="v3d-tools" role="toolbar" aria-label="3D map controls">' +
    '<div class="v3d-spots">' + SPOTS.map(([n], k) => `<button type="button" data-spot="${k}">${n}</button>`).join('') + '</div>' +
    '<div class="v3d-pad"><button type="button" data-z="-1" aria-label="Zoom in">+</button><button type="button" data-z="1" aria-label="Zoom out">&minus;</button>' +
    '<button type="button" data-r="1" aria-label="Turn left">&#8634;</button><button type="button" data-r="-1" aria-label="Turn right">&#8635;</button>' +
    '<button type="button" data-home aria-label="Reset view">&#8962;</button><button type="button" class="v3d-done">Done</button></div>' +
    '<p class="v3d-hint">' + (matchMedia('(pointer: coarse)').matches ? 'One finger to move, two to turn, tilt and zoom' : 'Drag to move \u00b7 right-drag to turn and tilt \u00b7 scroll to zoom') + '</p></div>';
  el.append(ui);
  const panel = !GUIDE && SW.length && DIRS && (meta.forecast || SWQ.has('wdir')) ? conditionsPanel() : null;
  if (panel && el.dataset.panel === 'open') panel.open(true);
  arrow = ui.querySelector('.v3d-arrow');
  // 21 Dec round 4 (James: "rotate the wind around myself ... click through the forecast times"): a compass that turns with the
  // map (so the arrow on it points the way it blows on screen), wind handle on the outer ring, waves on the inner one, sliders
  // for strength and height, and the forecast times. Everything goes through applyState().
  function conditionsPanel() {
    const p = document.createElement('section'); p.className = 'v3d-cond'; p.hidden = true; p.setAttribute('aria-label', 'Wind and waves');
    const tick = b => `<line x1="0" y1="${b % 90 ? -57 : -55}" x2="0" y2="-61" transform="rotate(${b})"/>`;
    p.innerHTML = '<div class="v3d-when"><button type="button" data-step="-1" aria-label="Earlier">&#8249;</button><b aria-live="polite">Loading the forecast</b><button type="button" data-step="1" aria-label="Later">&#8250;</button><button type="button" data-now aria-pressed="false">Now</button></div>' +
      '<input type="range" class="v3d-time" min="0" max="1" step="1" value="0" aria-label="Forecast time"><button type="button" class="v3d-more" aria-expanded="false">Turn the wind yourself</button>' +
      '<div class="v3d-set"><svg class="v3d-dial" viewBox="-76 -76 152 152" role="group" aria-label="Directions the wind and waves come from"><circle r="74" class="bg"/><g class="ring"><g class="ticks">' +
      Array.from({ length: 24 }, (_, i) => tick(i * 15)).join('') + '</g>' + [['N', 0], ['E', 90], ['S', 180], ['W', 270]].map(([t, b]) => `<text data-b="${b}">${t}</text>`).join('') +
      '<circle r="29" class="in"/><g class="wv" tabindex="0" role="slider" aria-label="Waves from" aria-valuemin="0" aria-valuemax="345"><circle cy="-29" r="13" class="hit"/><path d="M-7,-34 L7,-34 L0,-21 Z"/><line x1="0" y1="-22" x2="0" y2="-8"/></g>' +
      '<g class="wd" tabindex="0" role="slider" aria-label="Wind from" aria-valuemin="0" aria-valuemax="345"><circle cy="-52" r="14" class="hit"/><path d="M-9,-58 L9,-58 L0,-41 Z"/></g></g></svg>' +
      '<div class="v3d-vals"><label class="wd"><span>Wind <i></i></span><b></b><input type="range" min="0" max="35" step="1" aria-label="Wind strength, knots"></label>' +
      '<label class="wv"><span>Waves <i></i></span><b></b><input type="range" min="0" max="3" step="0.1" aria-label="Wave height, metres"></label></div></div>' +
      '<small class="v3d-src"></small>';
    el.append(p);
    ['pointerdown', 'wheel', 'touchstart'].forEach(e => p.addEventListener(e, ev => ev.stopPropagation(), { passive: true }));
    const $ = q => p.querySelector(q), dial = $('.v3d-dial'), ring = $('.ring'), when = $('.v3d-when b'), time = $('.v3d-time');
    const [wIn, sIn] = p.querySelectorAll('.v3d-vals input'), [wB, sB] = p.querySelectorAll('.v3d-vals b'), [wI, sI] = p.querySelectorAll('.v3d-vals i'), nowB = $('[data-now]'), more = $('.v3d-more');
    more.onclick = () => { const on = p.classList.toggle('more'); more.setAttribute('aria-expanded', String(on)); more.textContent = on ? 'Hide the compass' : 'Turn the wind yourself'; };
    const own = (o, wait = 120) => { fc.i = -1; const { t, gust, tp, ...st } = fc.st || { wd: 240, ws: 15, sd: 225, sh: 1 }; applyState({ ...st, ...o, own: true }, wait); };
    const go = (i, wait = 120) => applyForecast(i, wait).catch(e => { console.warn('venue3d forecast', e); when.textContent = 'No forecast right now'; });
    const when2 = t => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
    const deg = b => String(Math.round(b) % 360).padStart(3, '0') + '\u00b0';
    onState = st => {
      const f = fc.data;
      when.textContent = st.t ? when2(st.t) : 'Your own settings';
      if (f) { time.max = f.t.length - 1; if (fc.i >= 0) time.value = fc.i; time.setAttribute('aria-valuetext', when.textContent);
        const r = f.res === '0p1' ? '9 km' : '25 km';
        $('.v3d-src').innerHTML = `Adapted from ECMWF ${r}, run ${new Date(f.run).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>`; }
      p.classList.toggle('own', !!st.own); nowB.setAttribute('aria-pressed', String(!!f && fc.i === fc.now)); time.disabled = !f; p.querySelectorAll('.v3d-when button').forEach(b => b.disabled = !f);
      const W5 = +presetOf(st.wd).slice(1), S5 = +presetOf(st.sd).slice(1);
      $('.ring .wd').setAttribute('transform', `rotate(${W5})`); $('.ring .wv').setAttribute('transform', `rotate(${S5})`);
      $('.ring .wd').setAttribute('aria-valuenow', W5); $('.ring .wv').setAttribute('aria-valuenow', S5);
      wI.textContent = `${compass(st.wd)} ${deg(st.wd)}`; sI.textContent = `${compass(st.sd)} ${deg(st.sd)}`;
      wB.textContent = `${Math.round(st.ws)} kn` + (st.gust > st.ws + 1 ? `, gusts ${Math.round(st.gust)}` : '');
      sB.textContent = `${st.sh.toFixed(1)} m` + (st.tp ? `, ${Math.round(st.tp)} s` : '');
      wIn.value = st.ws; sIn.value = st.sh;
    };
    p.querySelectorAll('[data-step]').forEach(b => b.onclick = () => go((fc.i < 0 ? +time.value : fc.i) + +b.dataset.step));
    nowB.onclick = () => go(fc.now);
    time.oninput = () => go(+time.value);
    wIn.oninput = () => own({ ws: +wIn.value }); sIn.oninput = () => own({ sh: +sIn.value });
    let drag = null, az = null;
    const bear = e => { const r = dial.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2; return { b: Math.atan2(x, -y) * 180 / Math.PI - view.az * 180 / Math.PI, r: Math.hypot(x, y) / r.width * 152 }; };
    const turnTo = b => { b = +presetOf(b).slice(1); if (!fc.st || presetOf(fc.st[drag]) !== presetOf(b) || !fc.st.own) own({ [drag]: b }); };
    dial.addEventListener('pointerdown', e => { const { b, r } = bear(e); drag = r > 40 ? 'wd' : 'sd'; dial.setPointerCapture(e.pointerId); turnTo(b); });
    dial.addEventListener('pointermove', e => { if (drag) turnTo(bear(e).b); });
    ['pointerup', 'pointercancel'].forEach(n => dial.addEventListener(n, () => { drag = null; }));
    [['.ring .wd', 'wd'], ['.ring .wv', 'sd']].forEach(([q, k]) => $(q).addEventListener('keydown', e => {
      const s = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15 }[e.key]; if (!s || !fc.st) return; e.preventDefault(); own({ [k]: (+presetOf(fc.st[k]).slice(1) + s + 360) % 360 }); }));
    const fb = ui.querySelector('[data-swell="fc"]');
    return { isOpen: () => !p.hidden, open: on => { p.hidden = !on; el.classList.toggle('v3d-condon', on); fb.setAttribute('aria-expanded', String(on)); az = null; moving = true; },
      guide: label => { fc.i = -1; when.textContent = 'Guide wind: ' + label; nowB.setAttribute('aria-pressed', 'false'); },
      turn: a => { if (p.hidden || a === az) return; az = a; const d = a * 180 / Math.PI; ring.setAttribute('transform', `rotate(${d.toFixed(1)})`);
        ring.querySelectorAll('text').forEach(t => t.setAttribute('transform', `rotate(${t.dataset.b}) translate(0,-66) rotate(${(-t.dataset.b - d).toFixed(1)})`)); } };
  }
  const setActive = on => { el.classList.toggle('v3d-active', on); fit(); };
  // mouse: always live; touch: only once "Explore" is on, so the page still scrolls past it
  if (!matchMedia('(pointer: coarse)').matches) el.classList.add('v3d-mouse');
  ui.querySelector('.v3d-go').onclick = () => { setActive(true); if (!touched) flyTo(HOME); };
  ui.querySelector('.v3d-done').onclick = () => setActive(false);
  ui.querySelector('[data-home]').onclick = () => flyTo({ ...HOME, d: 0 });
  const slice = id => {   // one of the guide's own winds (N, SE, WSW), at the strength James signed off
    const w = SW.find(s => s.id === id); if (!w) return;
    clearTimeout(stT); setStrength(null); if (panel) panel.guide(w.label); setWind(id); return loadSwell(id);
  };
  const groundAt = (px, py) => {   // screen point -> local metres on the sea level plane (null above the horizon)
    const r = ren.domElement.getBoundingClientRect(), q = new THREE.Vector3((px - r.left) / r.width * 2 - 1, 1 - (py - r.top) / r.height * 2, .5).unproject(cam).sub(cam.position);
    if (q.y > -1e-4) return null; const k = -cam.position.y / q.y;
    return [(cam.position.x + q.x * k) * KM + cx, (cam.position.z + q.z * k) * KM + cy];
  };
  ui.querySelectorAll('[data-swell]').forEach(b => b.onclick = () => { if (b.dataset.swell === 'fc') { const on = b.getAttribute('aria-pressed') !== 'true'; if (on) applyForecast().catch(e => console.warn('venue3d forecast', e)); panel.open(on || !panel.isOpen()); return; } slice(b.dataset.swell); });
  const wt = ui.querySelector('.v3d-windt');
  // 17 Dec pm: test sliders for James (only with ?tune in the address): zoom dependence of the tracer count, speed exaggeration;
  // 17 Dec late: + gust patches, direction change, land conformity
  if (WN && /[?&]tune\b/.test(location.search)) {
    const tp = document.createElement('div'); tp.className = 'v3d-tune';
    tp.style.cssText = 'position:absolute;z-index:5;right:12px;top:12px;background:rgba(3,19,46,.88);color:#eef3fb;padding:10px 12px;border-radius:12px;font:12px/1.4 Montserrat,system-ui,sans-serif;width:230px';
    const row = (key, label, min, max, st) => `<label style="display:block;margin:2px 0 8px">${label} <b data-v="${key}">${wind[key]}</b><input type="range" data-k="${key}" min="${min}" max="${max}" step="${st}" value="${wind[key]}" style="width:100%"></label>`;
    tp.innerHTML = row('zd', 'Zoom dependence', 0, 1, .05) + row('ex', 'Speed exaggeration', 1, 4, .1) +
      row('gd', 'Gust patches (below hills)', 0, 1, .05) + row('dv', 'Direction change as land drops', 0, 1, .05) + row('lc', 'Land conformity', 0, 1, .05) +
      row('st', 'Sideways steering over land', 0, 1, .05) + row('dl', 'Lee length downwind (x hill height)', 5, 80, 1) + '<small>Tracers running: <b data-n></b> (zoom out to compare)</small>';
    el.appendChild(tp);
    ['pointerdown', 'wheel', 'touchstart'].forEach(e => tp.addEventListener(e, ev => ev.stopPropagation(), { passive: true }));
    let relee = 0;   // the lee grid takes a moment to rebuild: only once the slider stops moving
    tp.querySelectorAll('input').forEach(i => i.oninput = () => {
      wind[i.dataset.k] = +i.value; tp.querySelector(`[data-v="${i.dataset.k}"]`).textContent = i.value; moving = true;
      if (i.dataset.k === 'dl' || i.dataset.k === 'lc') { clearTimeout(relee); relee = setTimeout(() => { if (wind.relee) wind.relee(); }, 200); }
    });
    setInterval(() => { tp.querySelector('[data-n]').textContent = wind.nAct; }, 300);
  }
  if (wt) wt.onclick = () => { wind.on = !wind.on; wt.setAttribute('aria-pressed', String(wind.on)); wind.meshes.forEach(m => m.visible = wind.on); el.classList.toggle('v3d-nowind', !wind.on); moving = true; };
  ui.querySelectorAll('[data-spot]').forEach(b => b.onclick = () => flyTo(SPOTS[+b.dataset.spot][1]));
  ui.querySelectorAll('[data-z]').forEach(b => b.onclick = () => flyTo({ ...view, t: view.t.clone(), d: (view.d || fitDist()) * (b.dataset.z > 0 ? 1.6 : .62) }, .5));
  ui.querySelectorAll('[data-r]').forEach(b => b.onclick = () => flyTo({ ...view, t: view.t.clone(), az: view.az + b.dataset.r * .6 }, .6));

  const live = () => el.classList.contains('v3d-active') || el.classList.contains('v3d-mouse');
  const ptrs = new Map(); let last2 = null;
  const pan = (dx, dy) => {   // screen pixels -> ground km, along the view direction
    const d = view.d || fitDist(), s = 2 * d * Math.tan(cam.fov * Math.PI / 360) / hei;
    const sa = Math.sin(view.az), ca = Math.cos(view.az);
    const mx = (dx * ca + dy * sa / Math.sin(Math.max(view.el, .3))) * s;   // right = (cos az, -sin az); forward = -(sin az, cos az)
    const mz = (-dx * sa + dy * ca / Math.sin(Math.max(view.el, .3))) * s;
    if (EG) {   // rubber band at the box edge (raw point set on pointerdown)
      view.raw ||= { x: unrub(view.t.x, -W / 2, W / 2), z: unrub(view.t.z, -D / 2, D / 2) };
      view.raw.x -= mx; view.raw.z -= mz;
      view.t.x = rubber(view.raw.x, -W / 2, W / 2); view.t.z = rubber(view.raw.z, -D / 2, D / 2);
    } else { view.t.x -= mx; view.t.z -= mz; }
  };
  const two = () => { const [a, b] = [...ptrs.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; };
  ren.domElement.addEventListener('contextmenu', e => e.preventDefault());
  ren.domElement.addEventListener('pointerdown', e => {
    if (!live()) return;
    ren.domElement.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, turn: e.button === 2 || e.shiftKey || e.ctrlKey });
    if (!touched) { touched = true; view.d = view.d || fitDist(); }
    fly = null; if (wind.hold) wind.hold = 2; last2 = ptrs.size === 2 ? two() : null; el.classList.add('v3d-dragging'); view.raw = null;
  });
  ren.domElement.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (ptrs.size === 1) {
      if (p.turn) { view.az -= dx * .006; view.el += dy * .004; } else pan(dx, dy);
    }
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2) {
      const n = two();
      if (last2) {
        view.d *= last2.d / Math.max(n.d, 1);
        view.az += n.a - last2.a;
        view.el += (n.y - last2.y) * .004;
        pan(n.x - last2.x, 0);
      }
      last2 = n;
    }
    clampView(); moving = true;
  });
  const up = e => { ptrs.delete(e.pointerId); last2 = ptrs.size === 2 ? two() : null; if (!ptrs.size) { el.classList.remove('v3d-dragging'); view.raw = null; moving = true; } };
  ren.domElement.addEventListener('pointerup', up); ren.domElement.addEventListener('pointercancel', up);
  ren.domElement.addEventListener('wheel', e => {
    if (!live() || (GUIDE && !e.ctrlKey && !el.classList.contains('v3d-active'))) return;
    e.preventDefault(); touched = true; fly = null; if (wind.hold) wind.hold = 2;
    view.d = (view.d || fitDist()) * Math.exp(e.deltaY * (e.deltaMode ? .05 : .0015)); clampView(); moving = true;
  }, { passive: false });

  // 22 Dec: hand the big picture and the shaders to the graphics card in separate steps and wait for them without blocking,
  // so the loading picture keeps moving (this was one freeze of 1-4 s)
  if (WN) setWind(meta.waves ? meta.waves.start : WN.slices[0].id);
  const breathe = () => new Promise(r => setTimeout(r, 0));
  await breathe(); ren.initTexture(tex); await breathe();
  await ren.compileAsync(scene, cam).catch(() => {}); await breathe();
  const onScroll = () => {
    const r = el.getBoundingClientRect();
    scrollP = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height))); if (!touched) moving = true;
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  new IntersectionObserver(es => { onScreen = es[0].isIntersecting; if (onScreen) { moving = true; requestAnimationFrame(loop); } }).observe(el);
  let lastDraw = 0;
  function loop(now) {
    if (!onScreen) return;
    if (night || moving || fly || mo.on || (!calm && (swell.id || (wind.on && wind.id)) && now - lastDraw > 32)) { draw(now / 1000); moving = false; lastDraw = now; }
    requestAnimationFrame(loop);
  }
  clampView(); view.d = 0;
  draw(0);
  el.classList.add('v3d-live');
  el.v3d = { swLevels: SW_LEVELS, windStep: t => windStep(t), flyTo, spots: SPOTS, view, ren, draw, spot, slice, groundAt, high, drop, morph, fit, project, calm: setCalm, active: setActive, moveOn: () => { moving = true; }, ring, edgeReady: null, swell: loadSwell, swellLayer: swell, forecast: fc, applyForecast, applyState, tracers: TRACERS, setTracer: n => { if (wind.setTracer) wind.setTracer(n); moving = true; }, panel, presetOf, chop, wind, setWind, scene, uni };   // handy for previews, tests, bench.html
  requestAnimationFrame(loop);
  el.dispatchEvent(new CustomEvent('v3d:live'));
  // after the first frame: upload the decal (else it uploads mid-drag when the horse first comes into view = a hitch), then the swell
  setTimeout(() => { if (EG) el.v3d.edgeReady = loadRing(); if (dtex) ren.initTexture(dtex); if (meta.waves && !night) { if (!GUIDE && DIRS && (meta.forecast || SWQ.has('wdir'))) applyForecast().catch(e => { console.warn('venue3d forecast', e); loadSwell(meta.waves.start); }); else if (!GUIDE) loadSwell(meta.waves.start); } wind.live = true; if (wind.fetch && wind.id) wind.fetch(wind.id); }, 50);
}

function init() {
  const els = document.querySelectorAll('[data-venue3d]');
  if (!els.length || REDUCE || !hasGL()) return;
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; io.unobserve(e.target);
    build(e.target).catch(err => { console.warn('venue3d', err); e.target.dispatchEvent(new CustomEvent('v3d:fail')); });
  }), { rootMargin: '300px 0px' });
  els.forEach(el => io.observe(el));
}
init();
