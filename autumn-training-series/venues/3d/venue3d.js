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
   Day redraws at ~30 fps while the swell runs and full rate while moving; off screen it stops.
   Data: tools/venue3d/build.py. Tidal-stream particles (Poole) plug into addLayer() later, see tools/venue3d/PLAN.md. */
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PHONE = matchMedia('(max-width: 760px)').matches;
const THREE_URL = new URL('../../assets/vendor/three-0.170.min.js', import.meta.url).href;
let threeP = null;

function hasGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}

async function heights(url, wave) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  const px = x.getImageData(0, 0, c.width, c.height).data, out = new Float32Array(c.width * c.height);
  if (wave) {   // waves-<slice>.png: travel time (m) in RG, amplitude 0..1 in B
    const a = new Float32Array(out.length);
    for (let k = 0; k < out.length; k++) { out[k] = px[k * 4] * 256 + px[k * 4 + 1]; a[k] = px[k * 4 + 2] / 255; }
    return { w: c.width, h: c.height, t: out, a };
  }
  for (let k = 0; k < out.length; k++) out[k] = (px[k * 4] * 256 + px[k * 4 + 1]) / 250 - 60;
  return { w: c.width, h: c.height, d: out };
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
  uniform vec3 lightPos; uniform vec2 edge;
  varying vec2 vUv; varying vec3 vW; varying float vH; varying float vDist;
  void main() {
    vec3 c = texture2D(map, vUv, MIPBIAS).rgb;   // 15 Dec: slight negative mip bias = crisper at a distance, no extra bytes
    float sea = step(vH, 0.0);
    // day: a faint moving shimmer on the water
    if (shimmer > 0.5) c *= 1.0 + sea * (1.0 - night) * 0.035 * sin(vW.x * 9.0 + vW.z * 5.0 + time * 0.8) * sin(vW.z * 7.0 - time * 0.6);
    // swell (15 Dec): the guide's wave model, drawn in this same pass (no second plane, no blending: cheap on phones).
    // wmap = cos/sin of the travel-time phase + amplitude per 70 m cell. Crest at s = 0, moving towards growing s:
    // a sharp white lip at the front with a shadowed steep face ahead of it, a soft bright back slope behind = direction.
    if (swellOn > 0.5 && sea > 0.5) {
      vec3 w = texture2D(wmap, (vUv * vec2(wN - 1.0, wM - 1.0) + 0.5) / vec2(wN, wM)).rgb;
      vec2 cs = w.rg * 2.0 - 1.0;
      // psi = phase - time, rotated with the per-frame cos/sin in rotCS (no trig per pixel). cos psi = 1 on the crest;
      // sin psi > 0 ahead of it (the front), < 0 behind it (the back slope).
      float cp = cs.x * rotCS.x + cs.y * rotCS.y, sp = cs.y * rotCS.x - cs.x * rotCS.y;
      float k = clamp(1.0 - vDist * 0.012, 0.55, 0.92);                 // crest width: wider far away, so it never sparkles
      float q = clamp((cp - k) / (1.0 - k), 0.0, 1.0);
      float front = clamp(sp * 14.0, 0.0, 1.0);                         // 0 behind the crest, 1 just ahead of it: a sharp edge
      float lip = q * q * (1.0 - front);
      float b = 0.5 + 0.5 * cp; b *= b; b *= b;                          // (.5 + .5 cos)^4: rises towards the crest
      float back = b * clamp(-sp * 3.0 + 0.2, 0.0, 1.0);
      float face = front * clamp(cp * 1.4 - 0.25, 0.0, 1.0);             // the steep face just ahead of the crest, in shadow
      c = mix(c, vec3(0.86, 0.95, 1.0), w.b * back * 0.42);
      c = mix(c, c * vec3(0.55, 0.62, 0.75), w.b * face * 0.5);
      c = mix(c, vec3(1.0), w.b * lip * 0.92);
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
    // soft square edge + distance haze into the section navy
    vec2 e = min(vUv, 1.0 - vUv) / edge;
    float fade = smoothstep(0.0, 1.0, min(e.x, e.y));
    float fog = smoothstep(fogNear, fogFar, vDist);
    gl_FragColor = vec4(mix(fogCol, c, fade * (1.0 - fog)), 1.0);
    #include <colorspace_fragment>
  }`;

async function build(el) {
  const THREE = await (threeP ||= import(THREE_URL));
  const base = el.dataset.venue3d, night = el.dataset.mode === 'night';
  const [meta, H] = await Promise.all([fetch(base + 'meta.json').then(r => r.json()), heights(base + 'height.png')]);
  const tex = await new THREE.TextureLoader().loadAsync(base + (night ? (PHONE ? 'night-1024.jpg' : 'night-2048.jpg') : (PHONE ? 'day-2048.webp' : 'day-4096.webp')));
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
  const lift = h => h * (h > 0 ? ex.land : ex.sea);

  // terrain
  // 15 Dec: desktop mesh ~57 m (OS Terrain 50 is 50 m, so the old 43 m mesh drew no extra detail); phones ~86 m as before
  const SX = PHONE ? Math.round(H.w / 2) : Math.round(H.w * .75), SZ = Math.round(SX * D / W);
  const geo = new THREE.PlaneGeometry(W, D, SX, SZ); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, hg = new Float32Array(pos.count);
  for (let k = 0; k < pos.count; k++) {
    const h = hAt(pos.getX(k) * KM + cx, pos.getZ(k) * KM + cy);
    hg[k] = h; pos.setY(k, lift(h) / KM);
  }
  geo.setAttribute('hgt', new THREE.BufferAttribute(hg, 1));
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
    geo.setIndex(idx);
  }
  // world height of the terrain mesh itself at local metres (same two triangles per cell as PlaneGeometry), so a decal sits on it
  const meshY = (x, y) => {
    const fu = Math.min(Math.max((x - X0) / (X1 - X0) * SX, 0), SX - 1e-6), fv = Math.min(Math.max((y - Y0) / (Y1 - Y0) * SZ, 0), SZ - 1e-6);
    const i = fu | 0, j = fv | 0, u = fu - i, w = fv - j, Y = (a, b) => pos.getY(b * (SX + 1) + a);
    const a = Y(i, j), b = Y(i, j + 1), c = Y(i + 1, j + 1), d = Y(i + 1, j);
    return u + w <= 1 ? a + u * (d - a) + w * (b - a) : c + (1 - u) * (b - c) + (1 - w) * (d - c);
  };
  const navy = new THREE.Color(0x03132e);
  const LP = toW(...meta.light.xy, lift(meta.light.ground) + 43 * ex.land);
  const uni = {
    map: { value: tex }, fogCol: { value: navy }, fogNear: { value: 18 }, fogFar: { value: 40 },
    night: { value: night ? 1 : 0 }, time: { value: 0 }, shimmer: { value: 1 },
    wmap: { value: null }, swellOn: { value: 0 }, wN: { value: 2 }, wM: { value: 2 }, lambda: { value: 650 }, speed: { value: 170 }, rotCS: { value: new THREE.Vector2(1, 0) }, rot: { value: 0 }, lightPos: { value: LP },
    edge: { value: new THREE.Vector2(.07, .06) },
  };
  const scene = new THREE.Scene(); scene.background = navy;
  scene.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: VERT, fragmentShader: FRAG })));

  // breakwaters: raised strips so they read crisply at any angle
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

  // the Osmington White Horse (George III riding east): painted chalk decal from its OSM outline, draped exactly on the
  // terrain mesh, so it reads as the real cut figure at any zoom and never sinks into the hill
  let dtex = null;
  if (meta.figure) {
    const all = meta.figure.flat(), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    const m = 12, bx0 = Math.min(...xs) - m, by0 = Math.min(...ys) - m, bx1 = Math.max(...xs) + m, by1 = Math.max(...ys) + m;
    const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d'), sx = S / (bx1 - bx0), sy = S / (by1 - by0);
    const path = new Path2D();
    meta.figure.forEach(r => r.forEach(([x, y], k) => path[k ? 'lineTo' : 'moveTo']((x - bx0) * sx, (y - by0) * sy)));
    g.lineJoin = 'round';
    g.strokeStyle = night ? 'rgba(40,52,72,.5)' : 'rgba(92,104,70,.55)'; g.lineWidth = 4.5; g.stroke(path);   // worn turf edge
    g.fillStyle = night ? '#a3adbf' : '#f7f4ea'; g.fill(path, 'evenodd');                                    // chalk
    g.save(); g.clip(path, 'evenodd');                                                                    // chalk grain + weathering
    let r = 7; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 1300; k++) { const v = rnd(); g.fillStyle = v < .5 ? 'rgba(190,184,160,.22)' : 'rgba(255,255,255,.35)'; g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2.5, 1 + rnd() * 2); }
    g.restore();
    dtex = new THREE.CanvasTexture(cv); dtex.colorSpace = THREE.SRGBColorSpace; dtex.anisotropy = 8;
    const N = 20, P = [], U = [], I = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = bx0 + (bx1 - bx0) * i / N, y = by0 + (by1 - by0) * j / N, w = toW(x, y, 0);
      P.push(w.x, meshY(x, y) + .0015, w.z); U.push(i / N, 1 - j / N);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); dg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); dg.setIndex(I);
    scene.add(new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ map: dtex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })));
  }

  // swell (day only): the guide's wave model, exaggerated, drawn by the terrain shader from a small phase texture.
  // Loaded after the first frame so it never delays the map.
  const swell = { id: null, busy: false, tex: null };
  const loadSwell = async id => {
    if (night || !meta.waves || swell.busy) return;
    swell.busy = true;
    try {
      const Wv = await heights(base + 'waves-' + id + '.png', true), L = meta.waves.length;
      // upsample x3 on the CPU by interpolating the travel time itself (smooth), then take cos/sin: the GPU then filters
      // 23 m cells (~28 per wavelength) instead of 70 m (~9), so crest edges stay smooth close up. No extra download.
      const U = 3, ow = (Wv.w - 1) * U + 1, oh = (Wv.h - 1) * U + 1, px = new Uint8Array(ow * oh * 4);
      for (let j = 0; j < oh; j++) {
        const fy = j / U, y0 = Math.min(fy | 0, Wv.h - 2), ty = fy - y0;
        const row = (oh - 1 - j) * ow;   // the PNG's first row is the north edge = vUv.y 1 = the texture's last row
        for (let i = 0; i < ow; i++) {
          const fx = i / U, x0 = Math.min(fx | 0, Wv.w - 2), tx = fx - x0, k = y0 * Wv.w + x0;
          const bl = (A, q) => (A[q] * (1 - tx) + A[q + 1] * tx) * (1 - ty) + (A[q + Wv.w] * (1 - tx) + A[q + Wv.w + 1] * tx) * ty;
          const th = bl(Wv.t, k) / L * Math.PI * 2, o = (row + i) * 4;
          px[o] = Math.round(127.5 + 127.5 * Math.cos(th)); px[o + 1] = Math.round(127.5 + 127.5 * Math.sin(th));
          px[o + 2] = Math.round(bl(Wv.a, k) * 255); px[o + 3] = 255;
        }
      }
      const t = new THREE.DataTexture(px, ow, oh, THREE.RGBAFormat);
      t.flipY = false; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
      if (swell.tex) swell.tex.dispose();
      swell.tex = t; uni.wmap.value = t; uni.wN.value = ow; uni.wM.value = oh; uni.lambda.value = L;
      uni.swellOn.value = 1; uni.shimmer.value = 0;   // the swell replaces the old shimmer
      swell.id = id; moving = true;
      el.querySelectorAll('[data-swell]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.swell === id)));
    } catch (e) { console.warn('venue3d swell', e); }
    swell.busy = false;
  };

  // renderer + camera
  const ren = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  ren.setPixelRatio(Math.min(devicePixelRatio, PHONE ? 1.75 : 2));
  tex.anisotropy = ren.capabilities.getMaxAnisotropy();
  ren.domElement.className = 'v3d-canvas'; ren.domElement.setAttribute('aria-hidden', 'true');
  const cam = new THREE.PerspectiveCamera(30, 1, .01, 90);
  const HOME = { t: toW(-250, 1300, 0), az: Math.PI + .2, el: .68, d: 0 };
  const view = { t: HOME.t.clone(), az: HOME.az, el: HOME.el, d: 0 };   // d = 0: fit to the frame
  let wid = 0, hei = 0, scrollP = .5, moving = true, onScreen = true, touched = false, fly = null;
  const fitDist = () => 12.5 / Math.min(1, Math.pow(cam.aspect / 1.55, cam.aspect < 1 ? .5 : .7));
  const fit = () => {
    wid = el.clientWidth; hei = el.clientHeight; ren.setSize(wid, hei, false);
    cam.aspect = wid / hei;
    // tall frames (phones): copy sits on top, so drop the model into the lower part of the frame (until explored)
    if (cam.aspect < 1 && !el.classList.contains('v3d-active')) cam.setViewOffset(wid, hei, 0, -hei * .13, wid, hei); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    labels.forEach(l => { l.s.style.fontSize = (wid < 500 ? 10 : 11.5) + 'px'; l.w = 0; });
    moving = true;
  };
  const clampView = () => {
    view.d = Math.min(Math.max(view.d || fitDist(), .5), 32);
    view.el = Math.min(Math.max(view.el, .16), 1.5);
    view.t.x = Math.min(Math.max(view.t.x, -W / 2), W / 2); view.t.z = Math.min(Math.max(view.t.z, -D / 2), D / 2);
    view.t.y = Math.max(0, lift(hAt(view.t.x * KM + cx, view.t.z * KM + cy)) / KM);
  };
  const place = () => {
    // until someone drags it, the view drifts a little with the page scroll (viewer north over Weymouth, looking south)
    const drift = touched ? 0 : scrollP - .5;
    const d = (view.d || fitDist()) * (touched ? 1 : 1.04 - .08 * scrollP), az = view.az + drift * .32, e2 = view.el - drift * .06, t = view.t;
    cam.position.set(t.x + Math.sin(az) * Math.cos(e2) * d, t.y + Math.sin(e2) * d, t.z + Math.cos(az) * Math.cos(e2) * d);
    cam.lookAt(t);
    uni.fogNear.value = d + 6; uni.fogFar.value = d * 1.6 + 20;
  };
  const v = new THREE.Vector3(); let arrow = null;
  const draw = t => {
    if (fly) {   // eased flight between views
      const k = Math.min(1, (t - fly.t0) / fly.dur), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      view.t.lerpVectors(fly.a.t, fly.b.t, e); view.d = fly.a.d + (fly.b.d - fly.a.d) * e;
      view.az = fly.a.az + (fly.b.az - fly.a.az) * e; view.el = fly.a.el + (fly.b.el - fly.a.el) * e;
      if (k >= 1) fly = null;
    }
    place(); uni.time.value = t;
    { const r = t * uni.speed.value / uni.lambda.value * Math.PI * 2; uni.rotCS.value.set(Math.cos(r), Math.sin(r)); }
    if (beams) { const r = t * Math.PI * 2 / 20; beams.rotation.y = -r; uni.rot.value = r; }
    ren.render(scene, cam);
    if (arrow && swell.id) {   // swell travel direction on screen (from the slice bearing), at the view target
      const b = meta.waves.slices.find(w => w.id === swell.id).bear * Math.PI / 180;
      v.copy(view.t).project(cam); const ax = v.x, ay = v.y;
      v.set(view.t.x - Math.sin(b), view.t.y, view.t.z + Math.cos(b)).project(cam);
      const ang = Math.atan2(-(v.y - ay) * hei, (v.x - ax) * wid) * 180 / Math.PI;
      const r = Math.round(ang); if (r !== arrow._r) { arrow._r = r; arrow.style.transform = `rotate(${r}deg)`; }   // only touch the DOM when it turns
    }
    for (const l of labels) {
      v.copy(l.p).project(cam);
      const x = (v.x * .5 + .5) * wid, y = (-v.y * .5 + .5) * hei, hw = (l.w ||= l.s.offsetWidth) / 2 + 6;
      l.s.style.opacity = v.z < 1 && x > hw && x < wid - hw && y > 30 && y < hei - 12 ? 1 : 0;   // whole label on screen or none
      l.s.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
  };
  el.append(ren.domElement, lay); fit();
  new ResizeObserver(fit).observe(el);

  // ---- explore: drag to move, right-drag / two fingers to turn and tilt, wheel / pinch to zoom ----
  const flyTo = (b, dur = 1.3) => {
    touched = true;
    const a = { t: view.t.clone(), d: view.d || fitDist(), az: view.az, el: view.el };
    const bb = { t: b.t.clone(), d: b.d || fitDist(), az: b.az, el: b.el };
    bb.az = a.az + (((bb.az - a.az) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;   // shortest turn
    fly = { a, b: bb, t0: performance.now() / 1000, dur }; moving = true;
  };
  const spot = (x, y, d, az = Math.PI, e2 = .6) => ({ t: toW(x, y, lift(Math.max(hAt(x, y), 0))), d, az, el: e2 });   // aim at the ground, not sea level
  const SPOTS = (meta.spots || [
    ['Harbour', -300, 600, 4.2], ['Bay', 2800, -2600, 7.5], ['White Horse', 2520, -8110, 1.9, .15, .36],
    ['Cliffs', 6900, -5000, 4.6, -.6, .3], ['Portland Bill', -1200, 8300, 3.2, .4, .5],
  ]).map(([n, x, y, d, az, e2]) => [n, spot(x, y, d, az, e2)]);
  const ui = document.createElement('div'); ui.className = 'v3d-ui';
  const SW = !night && meta.waves ? meta.waves.slices : [];
  ui.innerHTML = (SW.length ? '<div class="v3d-swell" role="group" aria-label="Swell direction"><span>Swell</span><i class="v3d-arrow" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M3 10h11M10 5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></i>' +
      SW.map(w => `<button type="button" data-swell="${w.id}" aria-pressed="false" title="Wind and swell from ${w.label}">${w.label}</button>`).join('') + '</div>' : '') +
    '<button type="button" class="v3d-go">Explore the 3D map</button>' +
    '<div class="v3d-tools" role="toolbar" aria-label="3D map controls">' +
    '<div class="v3d-spots">' + SPOTS.map(([n], k) => `<button type="button" data-spot="${k}">${n}</button>`).join('') + '</div>' +
    '<div class="v3d-pad"><button type="button" data-z="-1" aria-label="Zoom in">+</button><button type="button" data-z="1" aria-label="Zoom out">&minus;</button>' +
    '<button type="button" data-r="1" aria-label="Turn left">&#8634;</button><button type="button" data-r="-1" aria-label="Turn right">&#8635;</button>' +
    '<button type="button" data-home aria-label="Reset view">&#8962;</button><button type="button" class="v3d-done">Done</button></div>' +
    '<p class="v3d-hint">' + (matchMedia('(pointer: coarse)').matches ? 'One finger to move, two to turn, tilt and zoom' : 'Drag to move \u00b7 right-drag to turn and tilt \u00b7 scroll to zoom') + '</p></div>';
  el.append(ui);
  arrow = ui.querySelector('.v3d-arrow');
  const setActive = on => { el.classList.toggle('v3d-active', on); fit(); };
  // mouse: always live; touch: only once "Explore" is on, so the page still scrolls past it
  if (!matchMedia('(pointer: coarse)').matches) el.classList.add('v3d-mouse');
  ui.querySelector('.v3d-go').onclick = () => { setActive(true); if (!touched) flyTo(HOME); };
  ui.querySelector('.v3d-done').onclick = () => setActive(false);
  ui.querySelector('[data-home]').onclick = () => flyTo({ ...HOME, d: 0 });
  ui.querySelectorAll('[data-swell]').forEach(b => b.onclick = () => loadSwell(b.dataset.swell));
  ui.querySelectorAll('[data-spot]').forEach(b => b.onclick = () => flyTo(SPOTS[+b.dataset.spot][1]));
  ui.querySelectorAll('[data-z]').forEach(b => b.onclick = () => flyTo({ ...view, t: view.t.clone(), d: (view.d || fitDist()) * (b.dataset.z > 0 ? 1.6 : .62) }, .5));
  ui.querySelectorAll('[data-r]').forEach(b => b.onclick = () => flyTo({ ...view, t: view.t.clone(), az: view.az + b.dataset.r * .6 }, .6));

  const live = () => el.classList.contains('v3d-active') || el.classList.contains('v3d-mouse');
  const ptrs = new Map(); let last2 = null;
  const pan = (dx, dy) => {   // screen pixels -> ground km, along the view direction
    const d = view.d || fitDist(), s = 2 * d * Math.tan(cam.fov * Math.PI / 360) / hei;
    const sa = Math.sin(view.az), ca = Math.cos(view.az);
    view.t.x -= (dx * ca + dy * sa / Math.sin(Math.max(view.el, .3))) * s;   // right = (cos az, -sin az); forward = -(sin az, cos az)
    view.t.z -= (-dx * sa + dy * ca / Math.sin(Math.max(view.el, .3))) * s;
  };
  const two = () => { const [a, b] = [...ptrs.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; };
  ren.domElement.addEventListener('contextmenu', e => e.preventDefault());
  ren.domElement.addEventListener('pointerdown', e => {
    if (!live()) return;
    ren.domElement.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, turn: e.button === 2 || e.shiftKey || e.ctrlKey });
    if (!touched) { touched = true; view.d = view.d || fitDist(); }
    fly = null; last2 = ptrs.size === 2 ? two() : null; el.classList.add('v3d-dragging');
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
  const up = e => { ptrs.delete(e.pointerId); last2 = ptrs.size === 2 ? two() : null; if (!ptrs.size) el.classList.remove('v3d-dragging'); };
  ren.domElement.addEventListener('pointerup', up); ren.domElement.addEventListener('pointercancel', up);
  ren.domElement.addEventListener('wheel', e => {
    if (!live()) return;
    e.preventDefault(); touched = true; fly = null;
    view.d = (view.d || fitDist()) * Math.exp(e.deltaY * (e.deltaMode ? .05 : .0015)); clampView(); moving = true;
  }, { passive: false });

  const onScroll = () => {
    const r = el.getBoundingClientRect();
    scrollP = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height))); if (!touched) moving = true;
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  new IntersectionObserver(es => { onScreen = es[0].isIntersecting; if (onScreen) { moving = true; requestAnimationFrame(loop); } }).observe(el);
  let lastDraw = 0;
  function loop(now) {
    if (!onScreen) return;
    if (night || moving || fly || (swell.id && now - lastDraw > 32)) { draw(now / 1000); moving = false; lastDraw = now; }
    requestAnimationFrame(loop);
  }
  clampView(); view.d = 0;
  draw(0);
  el.classList.add('v3d-live');
  el.v3d = { flyTo, spots: SPOTS, view, ren, draw, moveOn: () => { moving = true; }, swell: loadSwell, swellLayer: swell, scene, uni };   // handy for previews, tests, bench.html
  requestAnimationFrame(loop);
  // after the first frame: upload the decal (else it uploads mid-drag when the horse first comes into view = a hitch), then the swell
  setTimeout(() => { if (dtex) ren.initTexture(dtex); if (meta.waves && !night) loadSwell(meta.waves.start); }, 50);
}

function init() {
  const els = document.querySelectorAll('[data-venue3d]');
  if (!els.length || REDUCE || !hasGL()) return;
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; io.unobserve(e.target);
    build(e.target).catch(err => console.warn('venue3d', err));
  }), { rootMargin: '300px 0px' });
  els.forEach(el => io.observe(el));
}
init();
