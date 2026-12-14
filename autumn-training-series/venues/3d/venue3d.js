/* 3D venue model (three.js). Usage:
     <div class="v3d" data-venue3d="/venues/weymouth/3d/" data-mode="day|night">
       <img class="v3d-still" src="/venues/weymouth/3d/still-day.webp" alt="">
     </div>
     <script type="module" src="/venues/3d/venue3d.js"></script>
   Loads three.js + the baked data only when the block comes near the screen. Reduced motion or no WebGL:
   the still image stays. Day renders only while the camera moves; night runs while on screen (the light).
   Explore: drag to move, right-drag / two fingers to turn and tilt, wheel / pinch to zoom, place buttons fly there.
   On touch screens the page keeps scrolling until "Explore the 3D map" is tapped.
   Data: tools/venue3d/build.py. Tidal-stream particles (Poole) plug into addLayer() later, see tools/venue3d/PLAN.md. */
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PHONE = matchMedia('(max-width: 760px)').matches;
const THREE_URL = new URL('../../assets/vendor/three-0.170.min.js', import.meta.url).href;
let threeP = null;

function hasGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}

async function heights(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  const px = x.getImageData(0, 0, c.width, c.height).data, out = new Float32Array(c.width * c.height);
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
  uniform sampler2D map; uniform vec3 fogCol; uniform float fogNear, fogFar, night, time, rot;
  uniform vec3 lightPos; uniform vec2 edge;
  varying vec2 vUv; varying vec3 vW; varying float vH; varying float vDist;
  void main() {
    vec3 c = texture2D(map, vUv).rgb;
    float sea = step(vH, 0.0);
    // day: a faint moving shimmer on the water
    c *= 1.0 + sea * (1.0 - night) * 0.035 * sin(vW.x * 9.0 + vW.z * 5.0 + time * 0.8) * sin(vW.z * 7.0 - time * 0.6);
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
  const tex = await new THREE.TextureLoader().loadAsync(base + (night ? (PHONE ? 'night-1024' : 'night-2048') : (PHONE ? 'day-2048' : 'day-4096')) + '.jpg');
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
  const SX = PHONE ? Math.round(H.w / 2) : H.w - 1, SZ = Math.round(SX * D / W);
  const geo = new THREE.PlaneGeometry(W, D, SX, SZ); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, hg = new Float32Array(pos.count);
  for (let k = 0; k < pos.count; k++) {
    const h = hAt(pos.getX(k) * KM + cx, pos.getZ(k) * KM + cy);
    hg[k] = h; pos.setY(k, lift(h) / KM);
  }
  geo.setAttribute('hgt', new THREE.BufferAttribute(hg, 1));
  const navy = new THREE.Color(0x03132e);
  const LP = toW(...meta.light.xy, lift(meta.light.ground) + 43 * ex.land);
  const uni = {
    map: { value: tex }, fogCol: { value: navy }, fogNear: { value: 18 }, fogFar: { value: 40 },
    night: { value: night ? 1 : 0 }, time: { value: 0 }, rot: { value: 0 }, lightPos: { value: LP },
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

  // the Osmington White Horse: a crisp draped shape from its OSM outline, sharp at any zoom
  if (meta.figure) {
    const ring = r => r.map(([x, y]) => { const w = toW(x, y, 0); return new THREE.Vector2(w.x, w.z); });
    const shape = new THREE.Shape(ring(meta.figure[0]));
    meta.figure.slice(1).forEach(r => shape.holes.push(new THREE.Path(ring(r))));
    const sg = new THREE.ShapeGeometry(shape), sp = sg.attributes.position;
    for (let k = 0; k < sp.count; k++) {
      const wx = sp.getX(k), wz = sp.getY(k);
      sp.setXYZ(k, wx, lift(hAt(wx * KM + cx, wz * KM + cy)) / KM + .004, wz);
    }
    sg.computeBoundingSphere();
    scene.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: night ? 0x8d99ad : 0xfbf8ef, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
  }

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
  const v = new THREE.Vector3();
  const draw = t => {
    if (fly) {   // eased flight between views
      const k = Math.min(1, (t - fly.t0) / fly.dur), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      view.t.lerpVectors(fly.a.t, fly.b.t, e); view.d = fly.a.d + (fly.b.d - fly.a.d) * e;
      view.az = fly.a.az + (fly.b.az - fly.a.az) * e; view.el = fly.a.el + (fly.b.el - fly.a.el) * e;
      if (k >= 1) fly = null;
    }
    place(); uni.time.value = t;
    if (beams) { const r = t * Math.PI * 2 / 20; beams.rotation.y = -r; uni.rot.value = r; }
    ren.render(scene, cam);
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
  const spot = (x, y, d, az = Math.PI, e2 = .6) => ({ t: toW(x, y, 0), d, az, el: e2 });
  const SPOTS = (meta.spots || [
    ['Harbour', -300, 600, 4.2], ['Bay', 2800, -2600, 7.5], ['White Horse', 2520, -8110, 1.9, .15, .36],
    ['Cliffs', 6900, -5000, 4.6, -.6, .3], ['Portland Bill', -1200, 8300, 3.2, .4, .5],
  ]).map(([n, x, y, d, az, e2]) => [n, spot(x, y, d, az, e2)]);
  const ui = document.createElement('div'); ui.className = 'v3d-ui';
  ui.innerHTML = '<button type="button" class="v3d-go">Explore the 3D map</button>' +
    '<div class="v3d-tools" role="toolbar" aria-label="3D map controls">' +
    '<div class="v3d-spots">' + SPOTS.map(([n], k) => `<button type="button" data-spot="${k}">${n}</button>`).join('') + '</div>' +
    '<div class="v3d-pad"><button type="button" data-z="-1" aria-label="Zoom in">+</button><button type="button" data-z="1" aria-label="Zoom out">&minus;</button>' +
    '<button type="button" data-r="1" aria-label="Turn left">&#8634;</button><button type="button" data-r="-1" aria-label="Turn right">&#8635;</button>' +
    '<button type="button" data-home aria-label="Reset view">&#8962;</button><button type="button" class="v3d-done">Done</button></div>' +
    '<p class="v3d-hint">' + (matchMedia('(pointer: coarse)').matches ? 'One finger to move, two to turn, tilt and zoom' : 'Drag to move \u00b7 right-drag to turn and tilt \u00b7 scroll to zoom') + '</p></div>';
  el.append(ui);
  const setActive = on => { el.classList.toggle('v3d-active', on); fit(); };
  // mouse: always live; touch: only once "Explore" is on, so the page still scrolls past it
  if (!matchMedia('(pointer: coarse)').matches) el.classList.add('v3d-mouse');
  ui.querySelector('.v3d-go').onclick = () => { setActive(true); if (!touched) flyTo(HOME); };
  ui.querySelector('.v3d-done').onclick = () => setActive(false);
  ui.querySelector('[data-home]').onclick = () => flyTo({ ...HOME, d: 0 });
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
  function loop(now) {
    if (!onScreen) return;
    if (night || moving || fly) { draw(now / 1000); moving = false; }
    requestAnimationFrame(loop);
  }
  clampView(); view.d = 0;
  draw(0);
  el.classList.add('v3d-live');
  el.v3d = { flyTo, spots: SPOTS, view };   // handy for previews and tests
  requestAnimationFrame(loop);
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
