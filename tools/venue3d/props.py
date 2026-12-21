"""Solid 3D props for the venue model, modelled with Sculta (github.com/wrong-nebula/sculta, npm sculta-3d).

python tools/venue3d/props.py weymouth        -> venues/<v>/3d/walls.bin (+ walls-sculta.png, a studio render, in tools/venue3d/cache)
Needs `npm install` in tools/venue3d once (sculta-3d is a build tool only: the meshes ship, the GPL engine does not).

Breakwaters: meta.json 'walls' are OSM footprint polygons (~30 m wide). Round 3 drew each outline edge as a flat
26 m strip with two flat colours. Here each footprint becomes a rubble-mound solid: the same polygon lofted through four
levels (toe below the water, waterline, shoulder, crest), offset outwards at each level so the sides slope like real
rock armour and the far-off walls still read. Sculta checks every part is watertight and manifold (strict mode), gives
smooth normals on the rounded heads, and exports one GLB. This script reads the GLB back, bakes light from the NW (same
sun as the hillshade in build.py) into vertex colours, and writes a compact binary the viewer draws in one call:

  walls.bin  u32 nVert, u32 nIdx, then nVert x (i16 x m, i16 y m (south), i16 h dm, i8 nx ny nz pad, u8 r g b a), u16 idx
             h is world metres (land exaggeration already applied); the viewer only divides by 1000.
"""
import json, math, os, struct, subprocess, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', '..', 'autumn-training-series')
SCULTA = os.path.join(HERE, 'node_modules', 'sculta-3d', 'bin', 'sculta.mjs')
CACHE = os.path.join(HERE, 'cache')

CREST_REAL = 5.0          # m above water, as round 3
# (height as a fraction of the crest, or metres below water when negative; outward offset of the footprint, m)
LEVELS = [(-6.0, 15.0), (0.0, 9.0), (0.62, 3.5), (1.0, 0.0)]


def rdp(pts, tol):
    """Douglas-Peucker on an open polyline."""
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0], float), np.array(pts[-1], float)
    ab = b - a; L = np.hypot(*ab) or 1.0
    d = [abs(ab[0] * (p[1] - a[1]) - ab[1] * (p[0] - a[0])) / L for p in pts[1:-1]]
    k = int(np.argmax(d)) + 1
    if d[k - 1] <= tol:
        return [pts[0], pts[-1]]
    return rdp(pts[:k + 1], tol)[:-1] + rdp(pts[k:], tol)


def simplify_ring(ring, tol=3.0):
    r = [tuple(map(float, p)) for p in ring]
    if r[0] == r[-1]:
        r = r[:-1]
    # split at the point farthest from the first, so the closed ring keeps its two extremes
    far = max(range(len(r)), key=lambda k: math.dist(r[0], r[k]))
    out = rdp(r[:far + 1], tol)[:-1] + rdp(r[far:] + [r[0]], tol)[:-1]
    # drop near-duplicate points (< 2 m) that make slivers once offset
    clean = []
    for p in out:
        if not clean or math.dist(clean[-1], p) > 2.0:
            clean.append(p)
    if math.dist(clean[0], clean[-1]) < 2.0:
        clean.pop()
    return clean


def area(r):
    return sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))) / 2


def offset(r, d):
    """Mitre offset of a CCW ring (x east, y north) by d metres outwards; mitre limited to 2.2 d."""
    n = len(r); out = []
    for i in range(n):
        p0, p1, p2 = np.array(r[i - 1]), np.array(r[i]), np.array(r[(i + 1) % n])
        e1 = (p1 - p0) / np.linalg.norm(p1 - p0); e2 = (p2 - p1) / np.linalg.norm(p2 - p1)
        n1 = np.array([e1[1], -e1[0]]); n2 = np.array([e2[1], -e2[0]])   # right-hand normals = outwards for CCW
        m = n1 + n2; ml = np.linalg.norm(m)
        if ml < 1e-6:
            m = n1; s = d
        else:
            m = m / ml; s = d / max(np.dot(m, n1), 1 / 2.2)
        out.append(tuple(p1 + m * s))
    return out


def simple(r):
    """True if the ring does not cross itself."""
    n = len(r)
    def cross(a, b, c, d):
        o = lambda p, q, s: (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0])
        return o(a, b, c) * o(a, b, d) < 0 and o(c, d, a) * o(c, d, b) < 0
    for i in range(n):
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            if cross(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n]):
                return False
    return True


def prep(w, tol):
    """Footprint -> CCW ring in Sculta's frame (x east, y north), with corners that would flip once offset removed."""
    r = simplify_ring(w, tol)
    r = [(x, -y) for x, y in r]                    # local y is south; Sculta is Z-up with y north
    if area(r) < 0:
        r = r[::-1]
    # an edge between concave corners that is short next to the offset flips direction once offset, and the loft
    # then folds through itself (Sculta's strict check catches it): drop such corners until no edge flips
    dmax = max(d for _, d in LEVELS)
    for _ in range(len(r)):
        o = offset(r, dmax); bad = None
        for i in range(len(r)):
            j = (i + 1) % len(r)
            e0 = np.subtract(r[j], r[i]); e1 = np.subtract(o[j], o[i])
            if np.dot(e0, e1) < .25 * np.dot(e0, e0):
                a0 = np.subtract(r[i], r[i - 1])
                bad = i if a0[0] * e0[1] - a0[1] * e0[0] < 0 else j   # drop the concave end
                break
        if bad is None or len(r) <= 4:
            break
        r.pop(bad)
    return r


def script(walls, ex):
    crest = CREST_REAL * ex.get('walls', ex['land'])   # 17 Dec: walls pinned, land can grow
    lines, kept = ['# Portland Harbour + Weymouth breakwaters, generated by tools/venue3d/props.py'], []
    for k, w in enumerate(walls):
        if abs(area(w[:-1])) < 600:                # tiny pier heads / beacons: not worth a solid
            continue
        done = None
        # Sculta is the judge: each wall alone in strict mode; simplify harder (notchy quays) and narrow the slope
        # until it is watertight and never passes through itself
        for tol in (3.0, 7.0, 12.0):
            r = prep(w, tol)
            for grow in (1.0, .8, .6, .45, .3):
                lv = [(z if z < 0 else z * crest, offset(r, d * grow)) for z, d in LEVELS]
                if not all(simple(p) for _, p in lv):
                    continue
                body = ', '.join('(%.2f, [%s])' % (z, ', '.join('(%.1f,%.1f)' % p for p in pts)) for z, pts in lv)
                line = f'wall{k} = loft([{body}]) | smooth(angle=50)'
                if subprocess.run(['node', SCULTA, 'eval', '--strict', '-'], input=line + '\n', capture_output=True,
                                  text=True, encoding='utf-8').returncode == 0:
                    done = line; print(f'wall{k}: {len(r)} corners (simplified {tol:g} m), slope x{grow}'); break
            if done:
                break
        if done:
            lines.append(done); kept.append(k)
        else:
            print(f'wall{k}: no clean solid, skipped')
    return '\n'.join(lines) + '\n', kept


def read_glb(path):
    b = open(path, 'rb').read()
    jl = struct.unpack_from('<I', b, 12)[0]; js = json.loads(b[20:20 + jl]); bin0 = 20 + jl + 8
    def acc(i, dt):
        a = js['accessors'][i]; v = js['bufferViews'][a['bufferView']]
        n = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'VEC2': 2}[a['type']]
        off = bin0 + v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(b, dtype=dt, count=a['count'] * n, offset=off).reshape(a['count'], n)
    P, N, I = [], [], []
    base = 0
    for node in js['nodes']:   # node transforms: Sculta writes translation only (if any)
        if 'mesh' not in node:
            continue
        t = np.array(node.get('translation', [0, 0, 0]), float)
        for pr in js['meshes'][node['mesh']]['primitives']:
            p = acc(pr['attributes']['POSITION'], '<f4').astype(float) + t
            nn = acc(pr['attributes']['NORMAL'], '<f4').astype(float)
            ia = js['accessors'][pr['indices']]
            ii = acc(pr['indices'], {5123: '<u2', 5125: '<u4'}[ia['componentType']]).ravel().astype(np.int64)
            P.append(p); N.append(nn); I.append(ii + base); base += len(p)
    return np.vstack(P), np.vstack(N), np.concatenate(I)


def bake(P, N, crest):
    """glTF is Y-up: (x, h, -y_north) = (x east, h, y south) = the viewer's local frame. Light from the NW, 50 deg up."""
    sun = np.array([-.55, .77, -.55]); sun /= np.linalg.norm(sun)
    lam = np.clip(N @ sun, 0, 1)
    h = P[:, 1]
    stone = np.array([.80, .78, .72])            # Portland stone armour
    top = np.array([.93, .92, .88])              # the crest road / capping
    wet = np.array([.42, .47, .50])              # the wet band at the waterline
    under = np.array([.30, .45, .55])            # under water: melts into the sea colour
    flat = (N[:, 1] > .92) & (h > crest * .98)
    col = np.where(flat[:, None], top, stone) * (.74 + .32 * lam)[:, None]
    w = np.clip(1 - (h - 0) / (crest * .22), 0, 1)[:, None] * .7   # darker towards the water
    col = col * (1 - w) + wet * (.85 + .25 * lam[:, None]) * w
    u = np.clip(-h / 6.0, 0, 1)[:, None]
    col = col * (1 - u) + under * u
    return np.clip(col, 0, 1)


def main(name):
    vdir = os.path.join(SITE, 'venues', name, '3d')
    meta = json.load(open(os.path.join(vdir, 'meta.json'), encoding='utf-8'))
    os.makedirs(CACHE, exist_ok=True)
    src, kept = script(meta['walls'], meta['exaggerate'])
    sp = os.path.join(CACHE, f'{name}-walls.sculta'); glb = os.path.join(CACHE, f'{name}-walls.glb')
    png = os.path.join(CACHE, f'{name}-walls-sculta.png')
    open(sp, 'w', encoding='utf-8').write(src)
    r = subprocess.run(['node', SCULTA, 'eval', '--strict', '--scene', '--critique', '--out', glb, '--render', png,
                        '--size', '900', '--view', 'iso', sp], capture_output=True, text=True, encoding='utf-8')
    print(r.stdout.strip()); print(r.stderr.strip())
    if r.returncode:
        sys.exit(f'sculta failed ({r.returncode})')
    P, N, I = read_glb(glb)
    crest = CREST_REAL * meta['exaggerate'].get('walls', meta['exaggerate']['land'])
    C = bake(P, N, crest)
    assert len(P) < 65536
    out = bytearray(struct.pack('<II', len(P), len(I)))
    for p, n, c in zip(P, N, C):
        out += struct.pack('<hhh', int(round(p[0])), int(round(p[2])), int(round(p[1] * 10)))
        out += struct.pack('<bbbb', *(int(round(v * 127)) for v in n), 0)
        out += struct.pack('<BBBB', *(int(round(v * 255)) for v in c), 255)
    out += np.asarray(I, '<u2').tobytes()
    dst = os.path.join(vdir, 'walls.bin')
    open(dst, 'wb').write(out)
    print(f'walls: {len(kept)} solids, {len(P)} verts, {len(I) // 3} tris, {len(out) / 1024:.1f} KB -> {dst}')
    print('bbox x', P[:, 0].min().round(), P[:, 0].max().round(), 'y(south)', P[:, 2].min().round(), P[:, 2].max().round(),
          'h', P[:, 1].min().round(1), P[:, 1].max().round(1))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'weymouth')
