/* Weymouth guide: the loading picture draws itself (22 Dec 2026). First light. MapDraw(canvas, {pic, dat, crop}) -> {draw(p, t, idea, w, h, side, strip)}.
   pic = the opening view (guide-top), dat = guide-draw.webp (coast distance, height, spread). p = 0..1; at 1 it is exactly the picture. Runs on the page or in a worker. */
(g => {
  "use strict";
  const PATH = [[1.0227,0.235],[1.015,0.2402],[1.0073,0.2456],[0.9997,0.2511],[0.992,0.2569],[0.9844,0.2628],[0.9768,0.2688],[0.9692,0.2749],[0.9617,0.281],[0.9541,0.2873],[0.9466,0.2936],[0.939,0.2999],[0.9315,0.3063],[0.9239,0.3126],[0.9164,0.3189],[0.9088,0.3252],[0.9013,0.3314],[0.8937,0.3375],[0.8861,0.3436],[0.8785,0.3495],[0.8709,0.3552],[0.8632,0.3608],[0.8555,0.3663],[0.8478,0.3715],[0.8401,0.3765],[0.8323,0.3813],[0.8245,0.3859],[0.8167,0.3901],[0.8088,0.3941],[0.8009,0.3977],[0.793,0.401],[0.785,0.4039],[0.777,0.4066],[0.769,0.4089],[0.761,0.4109],[0.753,0.4126],[0.7449,0.4141],[0.7369,0.4153],[0.7288,0.4162],[0.7207,0.417],[0.7127,0.4175],[0.7046,0.4179],[0.6965,0.4181],[0.6885,0.4181],[0.6804,0.418],[0.6723,0.4177],[0.6643,0.4173],[0.6562,0.4168],[0.6481,0.4162],[0.6401,0.4155],[0.632,0.4148],[0.6239,0.414],[0.6159,0.4131],[0.6078,0.4123],[0.5997,0.4114],[0.5917,0.4105],[0.5836,0.4096],[0.5756,0.4088],[0.5675,0.4079],[0.5594,0.4071],[0.5514,0.4059],[0.5434,0.4041],[0.5354,0.4011],[0.5276,0.3967],[0.5201,0.3901],[0.5132,0.381],[0.5071,0.3694],[0.5017,0.3562],[0.497,0.3418],[0.4928,0.3266],[0.4889,0.3111],[0.4852,0.2953],[0.4812,0.2799],[0.4761,0.2661],[0.4695,0.2561],[0.4617,0.2523],[0.4537,0.2541],[0.4466,0.2621],[0.4423,0.2769],[0.4406,0.2943],[0.4401,0.312],[0.44,0.3297],[0.4398,0.3475],[0.4395,0.3652],[0.4395,0.383],[0.44,0.4007],[0.4416,0.4181],[0.4444,0.4347],[0.4482,0.4503],[0.4525,0.4653],[0.457,0.4801],[0.4614,0.4951],[0.4655,0.5103],[0.4698,0.5253],[0.4747,0.5395],[0.4807,0.5512],[0.4882,0.5574],[0.4962,0.5586],[0.5043,0.5584],[0.5124,0.5595],[0.5202,0.5641],[0.5271,0.5728],[0.5322,0.5865],[0.5339,0.6037],[0.5331,0.6213],[0.5302,0.6379],[0.5257,0.6525],[0.5199,0.665],[0.5134,0.6754],[0.5063,0.684],[0.499,0.6913],[0.4914,0.6977],[0.4838,0.7035],[0.4762,0.7093],[0.4686,0.7152],[0.461,0.7213],[0.4535,0.7277],[0.446,0.7345],[0.4386,0.7416],[0.4313,0.7491],[0.4241,0.757],[0.4169,0.7652],[0.4098,0.7737],[0.4028,0.7825],[0.3959,0.7916],[0.3891,0.8011],[0.3823,0.8107],[0.3756,0.8206],[0.369,0.8308],[0.3624,0.8411],[0.3559,0.8515],[0.3493,0.8619],[0.3427,0.8722],[0.3361,0.8823],[0.3294,0.8921],[0.3225,0.9014],[0.3155,0.9104],[0.3085,0.9189],[0.3013,0.927],[0.294,0.9348],[0.2867,0.9421],[0.2793,0.9491],[0.2718,0.9558],[0.2642,0.9622],[0.2567,0.9683],[0.249,0.9741],[0.2414,0.9797],[0.2337,0.985],[0.2259,0.9901],[0.2182,0.995]], ROUTE = 2.6457, FAR = 1.5207;   /* the boat's route, its length, the last corner's arrival (tools/venue3d/guide/draw_data.py) */
  const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D pic, dat, noi, lit; uniform vec3 av; uniform vec4 fr; uniform vec2 res, pr; uniform float P, T, px; uniform vec4 boat; out vec4 o;
/* uv = 0..1 over the opening view picture (2.2 : 1), y down. A point in "map units" = uv * (2.2, 1) */
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h2(vec2 p){ float n = h1(p); return vec2(n, h1(p + n + 7.1)); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return texture(noi, (i + f + .5) / 256.).r; }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * ns(p); p = mat2(1.6,1.2,-1.2,1.6) * p + 3.1; a *= .5; } return s; }
vec3 real(vec2 u){ return texture(pic, vec2((u.x - pr.x) / pr.y, u.y)).rgb; }
float sdf(vec2 u){ float r = texture(dat, u).r * 255. - 128.; return sign(r) * pow(abs(r) / 127., 1.6667) * .9; }   /* map units: + land, - sea */
float hgt(vec2 u){ float g = texture(dat, u).g * 255.; return g > 128. ? pow(clamp((g - 130.) / 125., 0., 1.), 1.43) : -pow(clamp((126. - g) / 126., 0., 1.), 1.25); }   /* 0..1 up to 180 m, 0..-1 down to 45 m */
float hS(vec2 u){ vec2 e = vec2(.6 / 1100., .6 / 500.); return .25 * (hgt(u + e) + hgt(u - e) + hgt(u + vec2(e.x, -e.y)) + hgt(u + vec2(-e.x, e.y))); }
float sS(vec2 u){ float s = -sdf(u), r = .003 + max(s, 0.) * .045, a = 0.; for (int i = 0; i < 8; i++) { float t = float(i) * .7854; a += -sdf(clamp(u + r * vec2(cos(t) / 2.2, sin(t)), .001, .999)); } return a / 8.; }   /* smooth distance out to sea, for the rings */
float arr(vec2 u){ return (texture(dat, u).b - av.x) / (av.y - av.x); }   /* 0 where the shore enters the frame .. 1 the last corner; the shore ends at av.z */
vec3 sat(vec3 c, float k){ float l = dot(c, vec3(.3,.59,.11)); return clamp(mix(vec3(l), c, k), 0., 1.); }
vec3 ramp5(float x, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e){ x = clamp(x, 0., 1.) * 4.; return x < 1. ? mix(a,b,x) : x < 2. ? mix(b,c,x-1.) : x < 3. ? mix(c,d,x-2.) : mix(d,e,x-3.); }
const vec3 NAVY = vec3(.012,.075,.18);
float line(float d, float w){ return 1. - smoothstep(w - px, w + px, abs(d)); }

/* 5. First light: night on the bay, the lighthouse, then the sun comes up over the sea and the shadows shorten */
vec3 dawn(vec2 u, vec2 m){
  vec3 r = real(u); float l = dot(r, vec3(.3,.59,.11)), d = sdf(u), h = hgt(u), land = smoothstep(-.0015, .0015, d); vec2 E = normalize(vec2(-.242, .191)); vec2 mc = m - vec2(1.1, .5);
  float e = dot(mc, E), sweep = (P - .16) / .66 * 2.5 - .85 + (fbm(m * 2.5) - .5) * .22, x = sweep - (.75 - e);                       /* <0 night, 0..1 dawn, >1 day */
  vec3 night = mix(vec3(.018,.05,.17) + vec3(.03,.11,.30) * pow(l, 1.2) * 1.3, vec3(.035,.06,.17) + vec3(.10,.15,.34) * l, land);
  float draw = smoothstep(0., .02, clamp(P / .26, 0., 1.) * (av.z + .03) - arr(u)); night += (vec3(.35,.62,1.) * line(d, .0014) + vec3(.10,.28,.75) * exp(-abs(d) * 55.) * .6) * draw;
  /* street lamps where they really are (guide-lights.webp, from the OpenStreetMap streets): they come on patch by patch, then twinkle */
  vec3 lp = texture(lit, u).rgb; float on = smoothstep(0., .10, P - .02 - .16 * ns(m * 9. + 3.)), tw = .80 + .20 * sin(T * (1.5 + 3. * ns(m * 310.)) + 40. * ns(m * 420. + 9.));
  night += vec3(1.,.46,.10) * lp.g * .55 * on; night = mix(night, mix(vec3(.90,.95,1.), vec3(1.,.74,.34), lp.b), clamp(lp.r * tw * 1.5, 0., 1.) * on);
  vec2 lh = m - vec2(1.0086, .2945); float an = atan(lh.y, lh.x), ld = length(lh), bm = 0.; for (int i = 0; i < 2; i++) { float da = abs(mod(an - T * 1.1 - float(i) * 3.14159 + 3.14159, 6.28318) - 3.14159); bm += exp(-da * da * 260.) + .25 * exp(-da * da * 30.); }
  night += vec3(1.,.93,.70) * (bm * .55 * exp(-ld * 3.2) * smoothstep(0., .03, ld) + exp(-ld * 95.) * 1.6 + exp(-ld * 18.) * .2) * smoothstep(.04, .14, P);
  /* long shadows from the real heights, shorter as the sun climbs */
  float up = clamp(x, .04, 1.4), sh = 0.; for (int i = 1; i <= 8; i++) { float s = float(i) * .0055; sh = max(sh, hgt(clamp((m + E * s) / vec2(2.2, 1.), .002, .998)) - max(h, 0.) - s * (3. + up * 34.)); } sh = smoothstep(0., .05, sh) * land;
  float slope = (hgt(u) - hgt(u + E * .006 / vec2(2.2, 1.))) * land;
  vec3 sky = ramp5(x / 1.05, vec3(.20,.12,.46), vec3(.76,.20,.55), vec3(1.,.42,.36), vec3(1.,.70,.28), vec3(1.,.93,.70));
  vec3 lt = mix(mix(sky * (.42 + 1.3 * l), r, smoothstep(.72, 1.25, x)), mix(sky * (.20 + 1.15 * l), r * (sky * 1.15 + .12), smoothstep(.3, .95, x)), land); lt += sky * clamp(slope * 7., 0., .5); lt *= 1. - .62 * sh * (1. - smoothstep(.8, 1.5, x));
  float glint = smoothstep(.62, .95, ns(m * vec2(230., 520.) + vec2(T * 1.6, -T)) * (.45 + ns(m * 60. - T * .4))) * (1. - land) * exp(-pow((x - .5) * 2.2, 2.)); lt += sky * (glint * .5 + .12 * (1. - land) * exp(-pow((x - .55) * 2.6, 2.)));
  vec3 c = mix(night, lt, smoothstep(-.10, .30, x)); c = mix(c, r, smoothstep(.95, 1.6, x)); return mix(c, r, smoothstep(.88, 1., P));
}
void main(){ vec2 f = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y), u = vec2((f.x - fr.x) / fr.z, (f.y - fr.y) / fr.w); vec2 m = u * vec2(2.2, 1.); vec2 uc = clamp(u, .001, .999);
  vec3 c = LOOK(uc, m);
  o = vec4(mix(c, real(uc), smoothstep(.985, 1., P)), 1.); }
`;
  g.MapDraw = (canvas, { pic, dat, lit, crop, look }) => {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" }); if (!gl) return null;
    const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const vs = mk(gl.VERTEX_SHADER, "#version 300 es\nvoid main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }"), LOOKS = ["", "gouache", "paperCut", "windPaint", "lap", "dawn"], made = {};
    let u = null;
    const use = n => { if (!made[n]) {   /* one program per look: together they would all be worked out for every pixel */
      const pg = gl.createProgram(); gl.attachShader(pg, vs); gl.attachShader(pg, mk(gl.FRAGMENT_SHADER, FRAG.replace("precision highp float;", "precision highp float;\n#define LOOK " + LOOKS[n] + "\n"))); gl.linkProgram(pg); gl.useProgram(pg);
      const q = made[n] = Object.fromEntries(["pic", "dat", "noi", "lit", "av", "fr", "res", "pr", "P", "T", "px", "boat"].map(k => [k, gl.getUniformLocation(pg, k)])); q.pg = pg;
      gl.uniform1i(q.pic, 0); gl.uniform1i(q.dat, 1); gl.uniform1i(q.noi, 2); gl.uniform1i(q.lit, 3); gl.uniform2f(q.pr, crop ? 600 / 2200 : 0, crop ? 1000 / 2200 : 1); } u = made[n]; gl.useProgram(u.pg); };
    if (look) use(look);   /* have it ready before the pictures arrive */
    const load = (pic, dat, lit) => [pic, dat, null, lit].forEach((im, i) => { if (!im) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); });
    if (pic) load(pic, dat, lit);
    const N = new Uint8Array(65536); let r = 7; for (let i = 0; i < 65536; i++) { r = (r * 16807) % 2147483647; N[i] = r >> 8; }   /* smooth noise, looked up instead of worked out: several times faster */
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, N); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const arc = PATH.map((q, i) => i / (PATH.length - 1) * ROUTE);
    const AR = (x, y) => Math.min(...PATH.map((q, i) => arc[i] * .35 + Math.hypot(x - q[0] * 2.2, y - q[1])));   /* same sum as data.py */
    let key = "", win = null;
    const see = (x, y, W, H, w, h) => { const K = [x, y, W, H, w, h].join(); if (K === key) return win; key = K;
      const l = -x / W, rr = (w - x) / W, t = -y / H, b = (h - y) / H, on = PATH.map((q, i) => q[0] > l && q[0] < rr && q[1] > t && q[1] < b ? i : -1).filter(i => i >= 0), i0 = on[0] || 0, i1 = on.length ? on[on.length - 1] : PATH.length - 1;
      const lo = arc[i0] * .35, hi = Math.max(...[[l, t], [rr, t], [l, b], [rr, b]].map(([a, c]) => AR(Math.max(0, Math.min(1, a)) * 2.2, Math.max(0, Math.min(1, c))))), M = FAR;
      return win = { i0, i1, av: [lo / M, hi / M, (arc[i1] * .35 - lo) / (hi - lo)] }; };
    return { gl, load, draw(p, t, idea, w, h, side = 0, strip = 0, at4 = null) { use(idea);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } gl.viewport(0, 0, w, h);
      const H = at4 ? at4.H : (h - strip) * 1.4, W = H * 2.2, x = at4 ? at4.x : (w + side) / 2 - W / 2, y = at4 ? at4.y : (h - strip) / 2 - H / 2;   /* at4 = where the picture sits, else worked out as guide3d.css does */
      const v = see(x, y, W, H, w, h); gl.uniform3f(u.av, ...v.av); const s = v.i0 + Math.min(1, p / .7) * (v.i1 - v.i0 - .001), i = Math.floor(s), q = s - i, at = j => PATH[Math.max(0, Math.min(PATH.length - 1, j))], a = at(i), b = at(i + 1), a2 = at(i - 2), b2 = at(i + 3);
      const X = (a[0] + (b[0] - a[0]) * q) * 2.2, Y = a[1] + (b[1] - a[1]) * q, ang = Math.atan2(b2[1] - a2[1], (b2[0] - a2[0]) * 2.2);
      gl.uniform4f(u.fr, x, y, W, H); gl.uniform2f(u.res, w, h); gl.uniform1f(u.P, p); gl.uniform1f(u.T, t); gl.uniform1f(u.px, .75 / H); gl.uniform4f(u.boat, X, Y, ang, .024); gl.drawArrays(gl.TRIANGLES, 0, 3);
    } };
  };
  /* In a worker the drawing keeps moving while the page is busy building the map. In: {canvas, pic, dat, crop, look}, then {w, h, at}, {p}, {end} */
  if (typeof WorkerGlobalScope !== "undefined") {
    let D = null, look = 1, S = null, p = 0, goal = .06, end = 0, v = 0, p0 = 0, v0 = 0, pt = 0, t0 = 0, told = false;
    const bmp = async u => createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const tick = t => {
      const dt = Math.min(.06, (t - pt) / 1000 || 0), was = p; pt = t; if (!t0) t0 = t;
      if (end < 0) { end = t; p0 = p; v0 = Math.min(v, .5); }
      /* the finish: about a second whatever is left, one curve that leaves at the speed it was going and settles gently on the map */
      const s = end ? Math.min(1, (t - end) / 1000) : 0, s2 = s * s, s3 = s2 * s;
      p = end ? (s < 1 ? Math.max(p, Math.min(1, p0 * (2 * s3 - 3 * s2 + 1) + v0 * (s3 - 2 * s2 + s) + 3 * s2 - 2 * s3)) : 1) : Math.max(p, Math.min(.9, p + Math.min(dt * .34, Math.max(0, goal - p) * dt * 1.5 + dt * .012)));
      if (dt && !end) v += ((p - was) / dt - v) * Math.min(1, dt * 8);
      if (S) { D.draw(p, (t - t0) / 1000, look, S.w, S.h, 0, 0, S.at); if (!told) { told = true; postMessage("on"); } }
      if (p >= 1) { postMessage("done"); return; } requestAnimationFrame(tick);
    };
    onmessage = async e => { const m = e.data;
      if (m.w) S = m; if (m.p) goal = m.p; if (m.end && !end) end = -1;
      if (m.canvas) { look = m.look; try { const got = Promise.all([bmp(m.pic), bmp(m.dat), m.lit ? bmp(m.lit) : null]); D = g.MapDraw(m.canvas, { crop: m.crop, look }); if (!D) throw 0; D.load(...await got); requestAnimationFrame(tick); } catch (x) { postMessage("fail"); } } };
  }
})(self);
