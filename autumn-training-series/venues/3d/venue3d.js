/* 3D venue model (three.js). Usage:
     <div class="v3d" data-venue3d="/venues/weymouth/3d/" data-mode="day|night">
       <img class="v3d-still" src="/venues/weymouth/3d/still-day.webp" alt="">
     </div>
     <script type="module" src="/venues/3d/venue3d.js"></script>
   Loads three.js + the baked data only when the block comes near the screen. Reduced motion or no WebGL:
   the still image stays. Day renders only while the camera moves; night runs while on screen (the light).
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
  const tex = await new THREE.TextureLoader().loadAsync(base + (night ? 'night' : 'day') + (PHONE ? '-1024.jpg' : '-2048.jpg'));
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
    map: { value: tex }, fogCol: { value: navy }, fogNear: { value: 12 }, fogFar: { value: 30 },
    night: { value: night ? 1 : 0 }, time: { value: 0 }, rot: { value: 0 }, lightPos: { value: LP },
    edge: { value: new THREE.Vector2(.16, .14) },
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

  // renderer + camera
  const ren = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  ren.setPixelRatio(Math.min(devicePixelRatio, PHONE ? 1.75 : 2));
  tex.anisotropy = ren.capabilities.getMaxAnisotropy();
  ren.domElement.className = 'v3d-canvas'; ren.domElement.setAttribute('aria-hidden', 'true');
  const cam = new THREE.PerspectiveCamera(30, 1, .05, 80);
  const target = toW(-250, 1300, 0);
  let wid = 0, hei = 0, yaw = 0, pitch = 0, tYaw = 0, tPitch = 0, scrollP = .5, moving = true, onScreen = true;
  const fit = () => {
    wid = el.clientWidth; hei = el.clientHeight; ren.setSize(wid, hei, false);
    cam.aspect = wid / hei;
    // tall frames (phones): copy sits on top, so drop the model into the lower part of the frame
    if (cam.aspect < 1) cam.setViewOffset(wid, hei, 0, -hei * .13, wid, hei); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    labels.forEach(l => { l.s.style.fontSize = (wid < 500 ? 10 : 11.5) + 'px'; l.w = 0; });
    moving = true;
  };
  const place = () => {
    // viewer in the north over Weymouth, looking south to Portland; phones stand further back
    const dist = 12.5 / Math.min(1, Math.pow(cam.aspect / 1.55, cam.aspect < 1 ? .5 : .7)) * (1.04 - .08 * scrollP);
    const az = Math.PI + .2 + yaw + (scrollP - .5) * .32, el2 = .68 + pitch - (scrollP - .5) * .06;
    cam.position.set(target.x + Math.sin(az) * Math.cos(el2) * dist, target.y + Math.sin(el2) * dist, target.z + Math.cos(az) * Math.cos(el2) * dist);
    cam.lookAt(target);
  };
  const v = new THREE.Vector3();
  const draw = t => {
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
  el.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const r = el.getBoundingClientRect();
    tYaw = ((e.clientX - r.left) / r.width - .5) * .22; tPitch = ((e.clientY - r.top) / r.height - .5) * -.08; moving = true;
  });
  el.addEventListener('pointerleave', () => { tYaw = tPitch = 0; moving = true; });
  const onScroll = () => {
    const r = el.getBoundingClientRect();
    scrollP = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height))); moving = true;
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  new IntersectionObserver(es => { onScreen = es[0].isIntersecting; if (onScreen) { moving = true; requestAnimationFrame(loop); } }).observe(el);
  let last = performance.now(), sp = scrollP;
  function loop(now) {
    if (!onScreen) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    const k = 1 - Math.pow(.02, dt);
    yaw += (tYaw - yaw) * k; pitch += (tPitch - pitch) * k;
    const still = Math.abs(tYaw - yaw) < 1e-4 && Math.abs(tPitch - pitch) < 1e-4 && sp === scrollP;
    sp = scrollP;
    if (night || moving || !still) { draw(now / 1000); moving = !still; }
    requestAnimationFrame(loop);
  }
  draw(0);
  el.classList.add('v3d-live');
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
