"""Turns a room's text map into an enamel tray on a kitchen table."""
import json, math, random
from kit import *
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
from shapely.geometry import Polygon, box, Point, LinearRing
from shapely.ops import unary_union

def cells(rows, f): return [(x, y) for y, r in enumerate(rows) for x, ch in enumerate(r) if f(ch)]

class Plan:
    """The room's shape on the table. Cell (x, y) sits at (x - cx, cy - y)."""
    def __init__(self, rows, centre=None):
        self.rows = rows; open_ = cells(rows, lambda c: c not in '# '); xs, ys = [c[0] for c in open_], [c[1] for c in open_]
        self.cx, self.cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2; self.w, self.h = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
        if centre: self.cx, self.cy = centre
        sq = lambda c, g=0.0: box(*self.at(*c, -0.5 - g), *self.at(*c, 0.5 + g, True))
        p = unary_union([sq(c, 1e-4) for c in open_])
        self.floor = p.buffer(-0.3, quad_segs=14).buffer(0.3, quad_segs=14).buffer(0.34, quad_segs=14).buffer(-0.34, quad_segs=14)
        g = cells(rows, lambda c: c == ':'); self.grate = unary_union([sq(c, 1e-4) for c in g]).buffer(-0.07, join_style=2).buffer(-0.05).buffer(0.05) if g else None
    def at(self, x, y, d=0.0, hi=False): return (x - self.cx + d, self.cy - y + d)
    def rings(self): return polys(self.floor)

def polys(g): return [g] if g.geom_type == 'Polygon' else list(g.geoms)

def sample(ring, step=0.045):
    """Evenly spaced points with the direction pointing out of the room."""
    r = LinearRing(ring); L = r.length; n = max(24, int(L / step)); ccw = r.is_ccw; out = []
    P = [r.interpolate(i * L / n) for i in range(n)]
    for i in range(n):
        a, b = P[i - 1], P[(i + 1) % n]; d = Vector((b.x - a.x, b.y - a.y)).normalized(); k = Vector((d.y, -d.x)) if ccw else Vector((-d.y, d.x))
        out.append((Vector((P[i].x, P[i].y)), k))
    return out

def fill(bm, loops, z, mat=0):
    """Flat faces between closed loops of (x, y)."""
    pts, edges = [], []
    for l in loops:
        s = len(pts); pts += [Vector(p) for p in l]; edges += [(s + i, s + (i + 1) % len(l)) for i in range(len(l))]
    v, _, f, *_ = delaunay_2d_cdt(pts, edges, [], 3, 1e-6); V = [bm.verts.new((p.x, p.y, z)) for p in v]
    for t in f:
        try: q = bm.faces.new([V[i] for i in t]); q.material_index = mat
        except ValueError: pass

RIM = 0.40
def tray(plan, body, rim):
    prof = [(-0.13, 0.0), (-0.07, 0.006), (-0.02, 0.03), (0.012, 0.075), (0.028, 0.14), (0.05, 0.26), (0.07, RIM - 0.045)]
    roll = [(0.13 + 0.062 * math.cos(math.radians(a)), RIM + 0.062 * math.sin(math.radians(a))) for a in range(200, -70, -18)]
    outer = [(0.15, RIM - 0.10), (0.12, 0.12), (0.10, 0.0), (0.06, -0.04)]
    bm = bmesh.new(); inner = []
    for poly in plan.rings():
        loops = []
        for k, ring in enumerate([poly.exterior, *poly.interiors]):
            S = sample(ring.coords); hole = k > 0; rows = []
            for d, z in prof + roll + outer:
                # For an island, "out of the room" is towards its middle.
                rows.append([bm.verts.new((*(p + (n if not hole else -n) * d if not hole else p - n * d), z)) for p, n in S])
            for j, (a, b) in enumerate(zip(rows, rows[1:])):
                for i in range(len(S)):
                    f = bm.faces.new((a[i], a[(i + 1) % len(S)], b[(i + 1) % len(S)], b[i])); f.material_index = 1 if len(prof) - 1 <= j < len(prof) + len(roll) else 0
            loops.append([(v.co.x, v.co.y) for v in rows[0]])
        inner += loops
    bm2loops = inner
    if plan.grate: bm2loops = inner + [[(x, y) for x, y in g.exterior.coords[:-1]] for g in polys(plan.grate)]
    tmp = bmesh.new(); fill(tmp, bm2loops, 0.0)
    for f in tmp.faces:
        c = f.calc_center_median(); q = Point(c.x, c.y)
        if plan.floor.contains(q) and not (plan.grate and plan.grate.contains(q)): bm.faces.new([bm.verts.new(v.co) for v in f.verts])
    tmp.free(); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.z for f in bm.faces if abs(f.calc_center_median().z) < 1e-5) < 0:
        for f in bm.faces: f.normal_flip()
    me = bpy.data.meshes.new('tray'); bm.to_mesh(me); bm.free(); o = link(bpy.data.objects.new('tray', me)); me.materials.append(body); me.materials.append(rim)
    return smooth(o)

def tray_mats(act, plan):
    base, trim, speck = {1: ((0.80, 0.70, 0.52), (0.035, 0.07, 0.17), 0), 2: ((0.15, 0.36, 0.50), (0.74, 0.64, 0.46), 1.0), 3: ((0.30, 0.045, 0.03), (0.02, 0.018, 0.02), 0)}[act]
    a = enamel('enamel', base, 0.34, speck, stain=0.42, holes=True, holes_at=((plan.w % 2) / 2, (plan.h % 2) / 2, 0)); return a, enamel('trim', trim, 0.62, 0, stain=0.3, knocked=True)

def table(plan, seed=1):
    T = wood('tabletop', (0.040, 0.017, 0.010), (0.150, 0.066, 0.032), 0.7, 0.26, boards=2.7); big = box(-40, -30, 40, 30); bm = bmesh.new(); loops = [list(big.exterior.coords)[:-1]]
    pit = plan.grate.buffer(0.02) if plan.grate else None
    if pit: loops += [list(g.exterior.coords)[:-1] for g in polys(pit)]
    fill(bm, loops, -0.045)
    for f in list(bm.faces):
        c = f.calc_center_median()
        if pit and pit.contains(Point(c.x, c.y)): bm.faces.remove(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.faces and next(iter(bm.faces)).normal.z < 0:
        for f in bm.faces: f.normal_flip()
    from_bm('table', bm, T)
    if not pit: return
    steel = metal('steel', (0.30, 0.30, 0.31), 0.35, 0.5, 0.35); coal = Nodes('coal'); k = coal.noise(5, 6, 0.7); coal.set(Base_Color=(0.01, 0.008, 0.008), Roughness=0.9, Emission_Color=(1.0, 0.16, 0.02), Emission_Strength=coal.ramp(k, 0.56, 0.72, 0, 5))
    for g in polys(pit):
        x0, y0, x1, y1 = g.bounds; block('pit', (x1 - x0 + 0.1, y1 - y0 + 0.1, 0.05), ((x0 + x1) / 2, (y0 + y1) / 2, -0.5), 0, coal.mat); bm = bmesh.new(); P = list(g.exterior.coords)[:-1]
        lo, hi = [bm.verts.new((x, y, -0.5)) for x, y in P], [bm.verts.new((x, y, 0.0)) for x, y in P]
        for i in range(len(P)): bm.faces.new((lo[i], lo[(i + 1) % len(P)], hi[(i + 1) % len(P)], hi[i]))
        from_bm('shaft', bm, metal('shaft', (0.03, 0.03, 0.035), 0.6))
    for (x, y) in cells(plan.rows, lambda c: c == ':'):
        X, Y = plan.at(x, y)
        for i in range(6): t = (i + 0.5) / 6 - 0.5; tube('bar', [(X + t, Y - 0.5, -0.02), (X + t, Y + 0.5, -0.02)], 0.022, 12, steel)
        for t in (-0.27, 0.27): tube('rail', [(X - 0.5, Y + t, -0.05), (X + 0.5, Y + t, -0.05)], 0.018, 10, steel)

def props(plan, seed=1):
    """What was left out on the table. All of it keeps clear of the tray."""
    rnd = random.Random(seed); W, H = plan.w / 2, plan.h / 2; hull = plan.floor
    leaf, sugar = plain('leaf', (0.016, 0.010, 0.006), 0.9), Nodes('sugar'); sugar.set(Base_Color=(0.86, 0.84, 0.80), Roughness=0.6, Subsurface_Weight=0.4, Subsurface_Radius=(0.05, 0.05, 0.05), Normal=sugar.bump(sugar.noise(70, 3, 0.8), 0.9, 0.02))
    clear = lambda x, y, d: hull.distance(Point(x, y)) > d
    n = 0
    while n < 260:
        a, r = rnd.uniform(0, math.tau), rnd.expovariate(1.5); cx, cy = (W + 1.1, H * 0.2) if n % 3 else (-W * 0.55, -H - 0.75); x, y = cx + math.cos(a) * r, cy + math.sin(a) * r; n += 1
        if clear(x, y, 0.3): ball('leaf', rnd.uniform(0.012, 0.03), (x, y, -0.035), (rnd.uniform(1, 2.4), 0.7, 0.45), leaf, sub=1).rotation_euler[2] = rnd.uniform(0, 6)
    for (x, y, z, r) in ((-W - 0.95, H * 0.15, 0, 0.3), (-W - 1.25, H * 0.15 - 0.42, 0, 1.0), (-W - 1.02, H * 0.15 - 0.16, 1, 0.7)):
        if clear(x, y, 0.35): block('sugar', (0.27, 0.27, 0.27), (x, y, 0.09 + z * 0.27), 0.022, sugar.mat, wobble=0.01, seed=int(x * 90)).rotation_euler[2] = r
    silver = metal('silver', (0.62, 0.60, 0.56), 0.2, 0.15); sp = empty('spoon', (W * 0.35, -H - 0.95, -0.045)); sp.rotation_euler[2] = 0.14
    ball('bowl', 0.3, (-1.15, 0, 0.055), (1.35, 0.9, 0.2), silver, sp); P = catmull([(-0.8, 0, 0.07), (-0.55, 0, 0.12), (0.2, 0, 0.09), (0.95, 0, 0.04)], 8); tube('stem', P, [0.04 + 0.045 * (i / len(P)) ** 3 for i in range(len(P))], 16, silver, sp)
    cup = Nodes('china'); blue = cup.ramp(cup.math('ABSOLUTE', cup.math('SUBTRACT', cup.height(), 1.32)), 0.05, 0.055, 1, 0); cup.set(Base_Color=cup.mix(blue, (0.78, 0.74, 0.66), (0.04, 0.09, 0.22)), Roughness=0.12, Coat_Weight=1.0); china = cup.mat
    at = (W + 1.9, H + 1.7, -0.045); u = empty('cup', at)
    lathe('saucer', [(p.x, p.y) for p in catmull([(0, 0.03, 0), (0.7, 0.03, 0), (1.05, 0.1, 0), (1.6, 0.26, 0), (1.66, 0.3, 0), (1.58, 0.32, 0), (1.0, 0.17, 0), (0, 0.13, 0)], 5)], 96, china, u)
    lathe('mug', [(p.x, p.y) for p in catmull([(0, 0.16, 0), (0.45, 0.16, 0), (0.52, 0.26, 0), (0.86, 0.6, 0), (1.02, 1.1, 0), (1.08, 1.46, 0), (1.05, 1.5, 0), (1.01, 1.46, 0), (0.94, 1.0, 0), (0.6, 0.5, 0), (0, 0.4, 0)], 6)], 96, china, u); lathe('tea', [(0, 1.22), (1.0, 1.22)], 64, plain('tea', (0.10, 0.03, 0.008), 0.05), u)
    # A gingham cloth, thrown down under one corner.
    c = Nodes('gingham'); m = c.map((2.2, 2.2, 1)); sep = c.add('ShaderNodeSeparateXYZ'); c.put(sep.inputs[0], m)
    band = lambda s: c.ramp(c.math('PINGPONG', s, 0.5), 0.24, 0.26); f = c.math('MULTIPLY', c.math('ADD', band(sep.outputs[0]), band(sep.outputs[1])), 0.5)
    weave = c.add('ShaderNodeTexWave', wave_type='BANDS'); c.put(weave.inputs['Vector'], c.obj); weave.inputs['Scale'].default_value = 34
    c.set(Base_Color=c.mix(f, (0.66, 0.60, 0.50), (0.36, 0.035, 0.03)), Roughness=0.95, Sheen_Weight=0.4, Normal=c.bump(c.math('ADD', weave.outputs[1], c.noise(60, 3)), 0.35, 0.01))
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=150, y_segments=110, size=1); ang = -0.24
    for v in bm.verts:
        x, y = v.co.x * 4.4, v.co.y * 3.0; q = noise.noise(Vector((x * 0.55, y * 0.8, 3.3))) * 0.16 + abs(noise.noise(Vector((x * 1.5, y * 0.4, 9)))) * 0.10
        v.co = Vector((x + noise.noise(Vector((y * 0.6, 0, 1))) * 0.3, y + noise.noise(Vector((x * 0.6, 4, 1))) * 0.3, max(0.0, q) + 0.004))
    o = from_bm('cloth', bm, c.mat); o.location = (-W - 1.6, -H - 0.9, -0.044); o.rotation_euler[2] = ang
    # Flatten it where the tray sits on top.
    inv = o.rotation_euler.to_matrix(); reach = plan.floor.buffer(0.34)
    for v in o.data.vertices:
        w = inv @ v.co + o.location; d = reach.distance(Point(w.x, w.y)); v.co.z = 0.002 + (v.co.z - 0.002) * min(1, d / 0.7)
    mt, red = wood('match', (0.45, 0.28, 0.13), (0.72, 0.52, 0.30), 6, 0.7), plain('tip', (0.05, 0.012, 0.01), 0.9)
    for (x, y, r) in ((W * 0.9, -H - 1.15, 0.9), (W * 0.98, -H - 1.35, 0.35), (-W * 0.2, H + 1.0, 2.7)):
        if clear(x, y, 0.7): e = empty('m', (x, y, -0.02)); e.rotation_euler[2] = r; block('stick', (0.62, 0.035, 0.035), (0, 0, 0), 0.003, mt, e); ball('head', 0.036, (0.32, 0, 0), (1.5, 1, 1), red, e, 2)
