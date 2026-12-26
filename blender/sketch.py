"""Rough coloured models of the next cast: big shapes and poses, no finish. Everybody faces -Y. blockout.py lights and frames them."""
from kit import *

BEAD = lambda: plain('bead', (0.006, 0.005, 0.008), 0.08)
IRON = lambda: plain('iron', (0.018, 0.018, 0.022), 0.45)
def gloss(name, color): return plain(name, color, 0.18, Coat_Weight=0.6, Coat_Roughness=0.06)
def bright(name, color, rough): return plain(name, color, rough, 1.0)
def curve(pts, n=8): return catmull(pts, n)
def spun(name, pts, mat, parent, seg=96, dent=0.0, n=5): return lathe(name, [(max(0, p.x), p.y) for p in catmull([(r, z, 0) for r, z in pts], n)], seg, mat, parent, dent, 3)
def bevel(o, w=0.018, seg=3):
    m = o.modifiers.new('b', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(18); m.harden_normals = False
    for p in o.data.polygons: p.use_smooth = False
    return o
def oct_(name, prof, mat, parent, n=8, w=0.018):
    """Like lathe, but with flat sides, one of them facing front."""
    bm = bmesh.new(); rings = []
    for r, z in prof: rings.append([bm.verts.new((0, 0, z))] if r < 1e-5 else [bm.verts.new((math.cos(math.tau * (i + 0.5) / n) * r, math.sin(math.tau * (i + 0.5) / n) * r, z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n; bm.faces.new((a[0], b[j], b[i]) if len(a) == 1 else (a[i], a[j], b[0]) if len(b) == 1 else (a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bevel(from_bm(name, bm, mat, parent), w)
def solid(name, verts, mat, parent, w=0.02):
    """The tightest skin round some points."""
    bm = bmesh.new(); V = [bm.verts.new(v) for v in verts]; r = bmesh.ops.convex_hull(bm, input=V); bmesh.ops.delete(bm, geom=[v for v in r['geom_interior'] if isinstance(v, bmesh.types.BMVert)], context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=0.02, verts=bm.verts, edges=bm.edges); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bevel(from_bm(name, bm, mat, parent), w)
def bar(name, pts, size, mat, parent):
    """An angular handle: a square rod along a polyline."""
    o = tube(name, pts, [size] * len(pts) if not hasattr(size, '__len__') else size, 6, mat, parent); return bevel(o, 0.02)
def whole(lean, squash, z=0.0):
    root = empty('root'); body = empty('body', (0, 0, z), root); body.rotation_euler = (lean[0], lean[1], 0); w = 1 / math.sqrt(squash); body.scale = (w, w, squash); return root, body
def boots(root, body_z, mat, at, r=0.15, hip=0.26):
    for i, (x, y, z, pitch) in enumerate(at):
        s = -1 if i == 0 else 1; tube('leg', curve([(s * hip, 0, body_z + 0.08), ((s * hip + x) / 2, y * 0.4, (body_z + z) / 2 + 0.05), (x, y + 0.02, z + 0.06)], 5), 0.045, 12, mat, root); b = ball('boot', r, (x, y - 0.05, z + r * 0.5), (0.95, 1.4, 0.62), mat, root); b.rotation_euler[0] = pitch

# --- Eyes -----------------------------------------------------------------------------------------

def cap(name, r, d, half, mat, parent):
    """The part of a sphere within `half` radians of direction d."""
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=96, radius=r); k = math.cos(half); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().normalized().z < k], context='FACES')
    o = from_bm(name, bm, mat, parent); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector(d).normalized().to_track_quat('Z', 'Y'); return o
def eyes(parent, at, r=0.22, gap=0.44, gaze=(0, 0), lid=0.35, cross=0.0, pupil=0.62, skin=None, rim=None, wrap=0.20, sizes=(1, 1), low=0.0, tall=1.0):
    """Two glazed domes set in rims like dials, with lids of whatever the body is made of. gaze: right, up. lid: 0 wide, 1 shut. cross: + angry, - worried."""
    ivory, black, spark = plain('ivory', (0.90, 0.87, 0.79), 0.10, Coat_Weight=1.0), BEAD(), plain('spark', (1, 1, 1), 0.3, emit=1.6)
    for s, k in zip((-1, 1), sizes):
        q = r * k; e = empty('eye', (at[0] + s * gap / 2, at[1], at[2]), parent); e.rotation_euler = (0, 0, s * wrap); e.scale = (1, 1, tall); ball('white', q, (0, 0, 0), mat=ivory, parent=e, sub=5); w = s * wrap; g = (gaze[0] * math.cos(w) - math.sin(w) * 0.0, -1.0, gaze[1])
        cap('pupil', q * 1.012, g, pupil, black, e); cap('glint', q * 1.03, (g[0] - 0.20, -1.0, g[1] + 0.30), pupil * 0.27, spark, e)
        if rim: o = tube('rim', [(math.cos(a) * q * 1.03, 0, math.sin(a) * q * 1.03) for a in [math.tau * i / 48 for i in range(49)]], q * 0.10, 12, rim, e, False); o.location.y = q * 0.10
        if skin:
            for up, amount in ((1, lid), (-1, low)):
                if amount <= 0: continue
                # A half shell, tipped back until only `amount` of the eye is covered.
                b = bmesh.new(); bmesh.ops.create_uvsphere(b, u_segments=48, v_segments=48, radius=q * 1.075); bmesh.ops.delete(b, geom=[f for f in b.faces if f.calc_center_median().z * up < 0], context='FACES'); h = from_bm('lid', b, skin, e); m = h.modifiers.new('t', 'SOLIDIFY'); m.thickness = q * 0.09; h.rotation_euler = (up * -(1 - 2 * amount) * 1.15, s * cross * -1.0 * up, 0); edge = tube('edge', [(math.cos(a) * q * 1.075, math.sin(a) * q * 1.075, 0) for a in [math.tau * i / 48 for i in range(49)]], q * (0.075 if amount > 0.75 else 0.045), 10, BEAD() if amount > 0.75 else skin, h, False)

# --- Tea ------------------------------------------------------------------------------------------

TRUNK = [(0, -0.50, 0.30), (0, -0.90, 0.16), (0, -1.22, 0.30), (0, -1.28, 0.62), (0, -1.44, 0.86), (0, -1.70, 0.86)]
def nose(sp, body, mat, fat=0.31, thin=0.135, flare=0.10):
    sp = curve(sp, 10); n = len(sp); tube('spout', sp, [fat - (fat - thin) * min(1, (i / (n - 1)) * 1.25) ** 0.85 + flare * max(0, (i / (n - 1) - 0.84) / 0.16) ** 2 for i in range(n)], 40, mat, body); d = (sp[-1] - sp[-3]).normalized(); q = d.to_track_quat('Z', 'Y').to_euler()
    ring = tube('lip', [(math.cos(a) * (thin + flare), math.sin(a) * (thin + flare), 0) for a in [math.tau * i / 40 for i in range(41)]], 0.035, 12, mat, body, False); ring.location = sp[-1]; ring.rotation_euler = q; m = ball('mouth', thin + flare, tuple(sp[-1] - d * 0.012), (1, 1, 0.10), plain('inside', (0.02, 0.008, 0.004), 0.8), body); m.rotation_euler = q
def shoes(root, z, mat, at, r=0.17, hip=0.24):
    for i, (x, y, zz, pitch) in enumerate(at):
        s = -1 if i == 0 else 1; tube('leg', curve([(s * hip, 0, z + 0.10), ((s * hip + x) / 2, y * 0.4, (z + zz) / 2 + 0.06), (x, y + 0.02, zz + 0.10)], 5), 0.062, 14, mat, root); b = empty('shoe', (x, y - 0.05, zz + r * 0.62), root); b.rotation_euler = (pitch, 0, s * 0.30); ball('toe', r, (0, -0.05, 0), (1.0, 1.35, 0.80), mat, b); ball('heel', r * 0.70, (0, 0.13, 0), (1, 1, 0.92), mat, b)
def trunk(spout=TRUNK, lean=(0, 0), squash=1.0, lid=(0, 0, 0), tilt=(0.06, 0.16), sway=0.42, feet=((-0.32, -0.04, 0, 0), (0.32, -0.04, 0, 0)), z=0.26, look=(0.15, 0.12), lids=0.24, cross=-0.10, pupil=0.62, style='toddler'):
    """The hero. A fat little copper kettle with a trunk, eyes far too big for it, and a lid like a borrowed hat."""
    C, blue = copper('copper', 0.0), gloss('blue', (0.015, 0.075, 0.40)); warm = plain('lidcopper', (0.62, 0.25, 0.12), 0.32, 1.0); root, body = whole(lean, squash, z); eye = dict(gaze=look, lid=lids, cross=cross, pupil=pupil, skin=warm, rim=warm)
    if style == 'nose':
        spun('pot', [(0, 0), (0.30, 0.0), (0.46, 0.05), (0.54, 0.20), (0.54, 0.38), (0.45, 0.58), (0.31, 0.71), (0.24, 0.74), (0.25, 0.78), (0.20, 0.77), (0, 0.6)], C, body, 128, 0.012); nose(spout, body, C, 0.40, 0.20, 0.13); eyes(body, (0, -0.50, 0.72), 0.235, 0.42, sizes=(1.12, 0.92), **eye); top, r = 0.77, 0.27
    else:
        spun('pot', [(0, 0), (0.36, 0.0), (0.56, 0.04), (0.69, 0.20), (0.71, 0.42), (0.62, 0.66), (0.45, 0.82), (0.335, 0.875), (0.32, 0.90), (0.335, 0.935), (0.30, 0.93), (0.2, 0.7), (0, 0.6)], C, body, 128, 0.014); nose(spout, body, C); eyes(body, (0, -0.535, 0.70), 0.250, 0.46, **eye); top, r = 0.925, 0.355
    L = empty('lid', (lid[0], lid[1] + 0.03, top + lid[2]), body); L.rotation_euler = (tilt[0], tilt[1], 0); spun('dome', [(0, 0), (r * 0.85, 0), (r, 0.015), (r, 0.05), (r * 0.80, 0.13), (r * 0.42, 0.20), (0, 0.215)], C, L); tube('stalk', [(0, 0, 0.18), (0, 0, 0.27)], 0.05, 16, C, L); ball('knob', 0.13, (0, 0, 0.36), (1, 1, 0.94), blue, L)
    if style == 'ears':
        # Two round pot handles where an elephant keeps its ears.
        for s in (-1, 1):
            E = empty('ear', (s * 0.60, 0.10, 0.62), body); E.rotation_euler = (0.05, s * 0.22, s * -0.42); tube('loop', [(s * (0.27 - math.cos(a) * 0.31), 0, 0.06 + math.sin(a) * 0.36) for a in [math.tau * i / 48 for i in range(49)]], 0.062, 16, C, E, False); ball('pad', 0.27, (s * 0.27, 0, 0.06), (0.95, 0.13, 1.12), blue, E, 5)
        tube('tail', curve([(0, 0.66, 0.34), (0, 0.90, 0.46), (0, 0.98, 0.68), (0, 0.84, 0.76)], 7), 0.045, 14, C, body); ball('bobble', 0.085, (0, 0.82, 0.76), mat=blue, parent=body)
    else:
        w = 0.60 if style != 'nose' else 0.46; h = 0.72 if style != 'nose' else 0.55; y0 = 0.10
        for s in (-1, 1): ball('hinge', 0.085, (s * w * 0.95, y0, 0.62), (0.7, 1, 1), C, body)
        B = empty('bail', (0, y0, 0.62), body); B.rotation_euler[0] = -sway; A = curve([(-w, 0, 0), (-w * 1.12, 0, h * 0.40), (-w * 0.80, 0, h * 0.86), (-w * 0.35, 0, h * 1.03), (w * 0.35, 0, h * 1.03), (w * 0.80, 0, h * 0.86), (w * 1.12, 0, h * 0.40), (w, 0, 0)], 8); tube('wire', A, 0.046, 16, IRON(), B); g = [p for p in A if abs(p.x) < w * 0.62]; k = len(g); tube('grip', g, [0.075 + 0.07 * math.sin(math.pi * i / (k - 1)) ** 0.6 for i in range(k)], 24, blue, B)
    shoes(root, z, IRON(), feet); return root

# --- Mouths: everything here opens where a pot could open --------------------------------------------

def radius(prof, z):
    q = [(p.y, p.x) for p in catmull([(r, h, 0) for r, h in prof], 6)]
    return max([a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]) for a, b in zip(q, q[1:]) if b[0] > a[0] and a[0] <= z <= b[0]] or [0.3])
def ember(glow=2.2): m = Nodes('ember'); m.set(Base_Color=(0.04, 0.006, 0.0), Roughness=0.7, Emission_Color=(1.0, 0.17, 0.008), Emission_Strength=m.ramp(m.noise(2.2, 4, 0.6), 0.35, 0.72, 0.10, glow)); return m.mat
def grin(parent, prof, z=0.34, half=1.02, curl=0.20, open=0.24, lip=None, inside=None, teeth=True, fat=0.036):
    """A smile wrapped round the belly: corners up on the cheeks, a row of enamel along the top."""
    N, M = 44, 8; T = [-1 + 2 * i / N for i in range(N + 1)]; hi = lambda t: z + curl * abs(t) ** 2.2; lo = lambda t: hi(t) - open * max(0.0, 1 - abs(t) ** 2.6) ** 0.62
    at = lambda t, h, k=1.02: Vector((math.sin(t * half) * radius(prof, h) * k, -math.cos(t * half) * radius(prof, h) * k, h))
    def skin(name, a, b, k, mat):
        bm = bmesh.new(); G = [[bm.verts.new(at(t, a(t) + (b(t) - a(t)) * j / M, k)) for j in range(M + 1)] for t in T]
        for i in range(N):
            for j in range(M): bm.faces.new((G[i][j], G[i + 1][j], G[i + 1][j + 1], G[i][j + 1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return from_bm(name, bm, mat, parent)
    skin('gob', hi, lo, 1.02, inside or ember())
    if teeth: skin('teeth', hi, lambda t: hi(t) - (hi(t) - lo(t)) * 0.36, 1.035, plain('enamel', (0.90, 0.87, 0.79), 0.12, Coat_Weight=1.0))
    if lip: edge = [at(t, hi(t), 1.03) for t in T] + [at(t, lo(t), 1.03) for t in T[-2:0:-1]]; tube('lips', edge + edge[:1], fat, 14, lip, parent, False)
PEAR = [(0, 0), (0.40, 0.0), (0.63, 0.05), (0.77, 0.24), (0.77, 0.48), (0.68, 0.74), (0.53, 0.95), (0.40, 1.04), (0.335, 1.07), (0.32, 1.09), (0.335, 1.125), (0.30, 1.12), (0.2, 0.9), (0, 0.8)]
SNOOT = [(0, -0.52, 0.66), (0, -0.92, 0.60), (0, -1.22, 0.74), (0, -1.32, 1.04), (0, -1.50, 1.26), (0, -1.74, 1.26)]
def topper(parent, at, r, C, blue, tilt=(0, 0), lift=0.0):
    L = empty('lid', (at[0], at[1], at[2] + lift), parent); L.rotation_euler = (tilt[0], tilt[1], 0); spun('dome', [(0, 0), (r * 0.85, 0), (r, 0.015), (r, 0.05), (r * 0.80, 0.13), (r * 0.42, 0.20), (0, 0.215)], C, L); tube('stalk', [(0, 0, 0.18), (0, 0, 0.27)], 0.05, 16, C, L); ball('knob', 0.13, (0, 0, 0.36), (1, 1, 0.94), blue, L); return L
def bail(parent, w, h, at, sway, blue):
    B = empty('bail', at, parent); B.rotation_euler[0] = -sway; A = curve([(-w, 0, 0), (-w * 1.12, 0, h * 0.40), (-w * 0.80, 0, h * 0.86), (-w * 0.35, 0, h * 1.03), (w * 0.35, 0, h * 1.03), (w * 0.80, 0, h * 0.86), (w * 1.12, 0, h * 0.40), (w, 0, 0)], 8); tube('wire', A, 0.046, 16, IRON(), B); g = [p for p in A if abs(p.x) < w * 0.62]; k = len(g); tube('grip', g, [0.075 + 0.07 * math.sin(math.pi * i / (k - 1)) ** 0.6 for i in range(k)], 24, blue, B)
def kettle(lean=(0, 0), squash=1.0, z=0.26, spout=SNOOT, feet=((-0.34, -0.04, 0, 0), (0.34, -0.04, 0, 0)), look=(0.10, 0.10), lids=0.18, cross=-0.15, pupil=0.62, low=0.0, beads=False, smile=dict(), tilt=(0.05, 0.14), lift=0.0, sway=0.55, soot=False, peel=False):
    """The hero with a mouth: trunk from between the eyes, grin underneath it."""
    C = plain('soot', (0.022, 0.017, 0.015), 0.62, 0.3) if soot else copper('copper', 0.0); blue = gloss('blue', (0.015, 0.075, 0.40)) if not soot else plain('sootblue', (0.018, 0.024, 0.055), 0.6); warm = plain('lidcopper', (0.62, 0.25, 0.12), 0.32, 1.0) if not soot else C; root, body = whole(lean, squash, z)
    spun('pot', PEAR, C, body, 128, 0.014)
    if peel:
        # The end of the spout has burst open like a banana skin.
        sp = curve([(0, -0.52, 0.66), (0, -0.90, 0.60), (0, -1.12, 0.76)], 10); n = len(sp); tube('spout', sp, [0.29 - 0.10 * i / (n - 1) for i in range(n)], 40, C, body); e = sp[-1]; d = (sp[-1] - sp[-4]).normalized(); hold = empty('burst', tuple(e), body); hold.rotation_mode = 'QUATERNION'; hold.rotation_quaternion = d.to_track_quat('Z', 'Y'); ball('mouth', 0.17, (0, 0, 0.0), (1, 1, 0.12), plain('inside', (0.01, 0.006, 0.004), 0.9), hold)
        for i in range(7):
            a = math.tau * i / 7; bm = bmesh.new(); R = []
            for j in range(13): t = j / 12; r, h, w = 0.185 + 0.40 * t ** 1.5, 0.34 * math.sin(t * 2.5) * (1 + 0.25 * math.sin(i * 2.3)), 0.088 * (1 - t ** 3) + 0.004; R.append([bm.verts.new((math.cos(a) * r - math.sin(a) * w * q, math.sin(a) * r + math.cos(a) * w * q, h)) for q in (-1, 0, 1)])
            for x, y in zip(R, R[1:]):
                for q in (0, 1): bm.faces.new((x[q], x[q + 1], y[q + 1], y[q]))
            o = from_bm('petal', bm, C, hold); m = o.modifiers.new('t', 'SOLIDIFY'); m.thickness = 0.03
    else: nose(spout, body, C, 0.29, 0.135, 0.11)
    if beads: eyes(body, (0, -0.545, 0.98), 0.125, 0.42, look, lids, cross, 1.55, warm, warm, 0.22)
    else: eyes(body, (0, -0.44, 1.00), 0.275, 0.50, look, lids, cross, pupil, warm, warm, low=low)
    if smile is not None: grin(body, PEAR, lip=warm, **smile)
    topper(body, (0, 0.06, 1.11), 0.355, C, blue, tilt, lift); bail(body, 0.56, 0.74, (0, 0.16, 0.86), sway, blue)
    for s in (-1, 1): ball('hinge', 0.085, (s * 0.56, 0.16, 0.86), (0.7, 1, 1), C, body)
    shoes(root, z, IRON(), feet); return root
def gob(gape=0.62, lean=(0, 0), squash=1.0, z=0.26, look=(0.05, 0.25), lids=0.16, cross=-0.25, pupil=0.66, feet=((-0.36, -0.04, 0, 0), (0.36, -0.04, 0, 0)), sway=0.7):
    """The hero as one big mouth: the top half lifts off the bottom half when it laughs."""
    C, blue = copper('copper', 0.0), gloss('blue', (0.015, 0.075, 0.40)); warm = plain('lidcopper', (0.62, 0.25, 0.12), 0.32, 1.0); root, body = whole(lean, squash, z); ring = lambda r, h, par, m, w: tube('rim', [(math.cos(a) * r, math.sin(a) * r, h) for a in [math.tau * i / 64 for i in range(65)]], w, 14, m, par, False)
    spun('bowl', [(0, 0), (0.40, 0), (0.62, 0.05), (0.76, 0.22), (0.785, 0.42), (0.74, 0.425), (0.70, 0.24), (0.4, 0.10), (0, 0.08)], C, body, 128, 0.012); ring(0.765, 0.43, body, warm, 0.040); ball('fire', 0.70, (0, 0, 0.26), (1, 1, 0.20), ember(2.6), body)
    H = empty('hinge', (0, 0.76, 0.46), body); H.rotation_euler[0] = -gape; U = empty('upper', (0, -0.76, 0), H); spun('top', [(0.72, 0.0), (0.785, 0.0), (0.78, 0.10), (0.70, 0.34), (0.54, 0.54), (0.40, 0.62), (0.335, 0.65), (0.335, 0.70), (0.30, 0.69), (0.36, 0.56), (0.62, 0.32), (0.72, 0.0)], C, U, 128, 0.012); ring(0.765, 0.0, U, warm, 0.040); ball('roof', 0.70, (0, 0, 0.02), (1, 1, 0.55), plain('dark', (0.03, 0.008, 0.004), 0.8), U)
    nose([(0, -0.54, 0.26), (0, -0.92, 0.22), (0, -1.20, 0.38), (0, -1.28, 0.68), (0, -1.46, 0.90), (0, -1.70, 0.90)], U, C, 0.28, 0.13, 0.11); eyes(U, (0, -0.42, 0.60), 0.275, 0.50, look, lids, cross, pupil, warm, warm); topper(U, (0, 0.06, 0.69), 0.355, C, blue, (0.05, 0.16)); bail(U, 0.58, 0.72, (0, 0.18, 0.42), sway, blue); shoes(root, z, IRON(), feet); return root

# --- Coffee ---------------------------------------------------------------------------------------

ALU = lambda: bright('alu', (0.70, 0.71, 0.74), 0.27)
BAKE = lambda: gloss('bakelite', (0.010, 0.009, 0.010))
def beak(parent, f, z0, z1, long, half, mat, droop=0.0, w=0.03): return solid('beak', [(-half, -f + 0.08, z1), (half, -f + 0.08, z1), (0, -f * 0.62, z0), (-0.035, -f - long, z1 - droop), (0.035, -f - long, z1 - droop), (0, -f - long * 0.96, z1 - droop - 0.09), (-half * 0.62, -f - long * 0.42, z1 + 0.03), (half * 0.62, -f - long * 0.42, z1 + 0.03)], mat, parent, w)
def rings(parent, r, z0, z1, n, steel):
    for k in range(n): tube('thread', [(math.cos(a) * r, math.sin(a) * r, z0 + (z1 - z0) * (k + 0.5) / n) for a in [math.tau * i / 48 for i in range(49)]], (z1 - z0) / n * 0.42, 10, steel, parent, False)
def hat(parent, r, back, z, gape, A, K, knob=1.0, tip=(0, 0)):
    H = empty('hinge', (0, back, z), parent); H.rotation_euler = (-gape, tip[0], 0); oct_('lid', [(0, 0), (r, 0), (r * 1.02, 0.07), (r * 0.42, 0.24), (0, 0.27)], A, H, 8, 0.03).location = (0, -back, 0); k = knob; oct_('knob', [(0, 0.22), (0.10 * k, 0.24), (0.075 * k, 0.24 + 0.08 * k), (0.19 * k, 0.24 + 0.19 * k), (0.17 * k, 0.24 + 0.35 * k), (0, 0.24 + 0.38 * k)], K, H, 8, 0.02).location = (0, -back, 0)
def duke(lean=(0, 0), squash=1.0, gape=0.07, twist=0.0, lift=0.0, z=0.0, elbow=1.0, look=(0.30, -0.25), lids=0.56, cross=0.10, pupil=0.50):
    """The rival. All chest and no waist, with its lid down over its eyes and its beak in the air."""
    A, K, steel = ALU(), BAKE(), bright('collar', (0.40, 0.40, 0.43), 0.26); root, body = whole(lean, squash, z)
    oct_('base', [(0, 0), (0.42, 0), (0.46, 0.05), (0.30, 0.52), (0.24, 0.56), (0, 0.56)], A, body, 8, 0.03); tube('screw', [(0, 0, 0.52), (0, 0, 0.74 + lift)], 0.215, 40, steel, body); rings(body, 0.225, 0.56, 0.72, 3, steel)
    U = empty('upper', (0, 0, lift), body); U.rotation_euler[2] = twist; oct_('jug', [(0, 0.72), (0.27, 0.72), (0.34, 0.78), (0.69, 1.42), (0.71, 1.56), (0.66, 1.58), (0.45, 1.2), (0, 1.1)], A, U, 8, 0.035); beak(U, 0.62, 0.98, 1.40, 0.86, 0.17, A, -0.10); eyes(U, (0, -0.585, 1.36), 0.205, 0.56, look, lids, cross, pupil, A, steel, 0.24)
    hat(U, 0.74, 0.64, 1.585, gape, A, K, 1.0); block('hinge', (0.24, 0.14, 0.16), (0, 0.68, 1.58), 0.03, K, U); e = elbow; bar('arm', [(0, 0.60, 1.44), (0, 0.86, 1.52), (0, 1.20 * e, 1.46), (0, 1.34 * e, 1.18), (0, 0.96, 0.64), (0, 0.80, 0.50)], [0.12, 0.13, 0.145, 0.145, 0.12, 0.08], K, U); return root
def cackle(gape=0.55, lean=(0, 0), squash=1.0, z=0.0, look=(0.35, -0.10), lids=0.50, cross=0.12, pupil=0.48, twist=0.0):
    """The rival with a mouth: the lid has a beak of its own, and its eyes ride on top where you can see them."""
    A, K, steel = ALU(), BAKE(), bright('collar', (0.40, 0.40, 0.43), 0.26); root, body = whole(lean, squash, z); oct_('base', [(0, 0), (0.40, 0), (0.44, 0.05), (0.27, 0.46), (0.22, 0.50), (0, 0.50)], A, body, 8, 0.03); tube('screw', [(0, 0, 0.46), (0, 0, 0.68)], 0.205, 40, steel, body); rings(body, 0.215, 0.50, 0.66, 3, steel)
    U = empty('upper', (0, 0, 0), body); U.rotation_euler[2] = twist; oct_('jug', [(0, 0.66), (0.26, 0.66), (0.33, 0.72), (0.68, 1.26), (0.70, 1.38), (0.63, 1.385), (0.60, 1.24), (0, 1.20)], A, U, 8, 0.03); lathe('brew', [(0, 1.27), (0.60, 1.27)], 8, coffee(), U).rotation_euler[2] = math.pi / 8
    solid('jaw', [(-0.24, -0.52, 1.36), (0.24, -0.52, 1.36), (0, -0.40, 0.92), (-0.03, -1.40, 1.44), (0.03, -1.40, 1.44), (0, -1.34, 1.36), (-0.17, -0.95, 1.40), (0.17, -0.95, 1.40)], A, U, 0.03)
    H = empty('hinge', (0, 0.64, 1.41), U); H.rotation_euler = (-gape, 0.0, 0); L = empty('lid', (0, -0.64, 0), H); oct_('cap', [(0, 0), (0.70, 0), (0.72, 0.08), (0.56, 0.26), (0.24, 0.40), (0, 0.42)], A, L, 8, 0.03); solid('bill', [(-0.27, -0.50, 0.0), (0.27, -0.50, 0.0), (-0.24, -0.50, 0.20), (0.24, -0.50, 0.20), (-0.17, -1.05, 0.02), (0.17, -1.05, 0.02), (0, -1.05, 0.19), (-0.03, -1.62, -0.02), (0.03, -1.62, -0.02), (0, -1.60, 0.06), (0, -1.66, -0.12)], A, L, 0.03)
    eyes(L, (0, -0.44, 0.35), 0.245, 0.47, look, lids, cross, pupil, A, steel, 0.16); T = empty('quiff', (0, 0.12, 0.38), L); T.rotation_euler = (-0.55, 0.12, 0); oct_('knob', [(0, 0), (0.09, 0.02), (0.07, 0.12), (0.17, 0.24), (0.20, 0.42), (0.07, 0.62), (0, 0.64)], K, T, 8, 0.02)
    bar('arm', [(0, 0.60, 1.26), (0, 0.98, 1.44), (0, 1.36, 1.22), (0, 1.04, 0.98), (0, 1.40, 0.66)], [0.11, 0.13, 0.145, 0.125, 0.09], K, U); return root
def tyrant(lean=(-0.06, 0.0), squash=1.0):
    """The rival, one cup size. Half as tall and twice as cross."""
    A, K, steel = ALU(), BAKE(), bright('collar', (0.40, 0.40, 0.43), 0.26); root, body = whole(lean, squash); oct_('base', [(0, 0), (0.48, 0), (0.53, 0.05), (0.40, 0.26), (0.35, 0.29), (0, 0.29)], A, body, 8, 0.03); rings(body, 0.33, 0.28, 0.40, 2, steel)
    oct_('jug', [(0, 0.38), (0.36, 0.38), (0.44, 0.44), (0.66, 0.92), (0.67, 1.02), (0, 1.02)], A, body, 8, 0.035); beak(body, 0.60, 0.46, 0.80, 0.80, 0.20, A, -0.16); eyes(body, (0, -0.575, 0.86), 0.255, 0.60, (0.0, -0.05), 0.42, 0.42, 0.34, A, steel, 0.20)
    H = empty('tip', (0, -0.02, 1.03), body); H.rotation_euler = (0.16, 0, 0); hat(H, 0.80, 0.70, 0, 0.0, A, K, 1.25); bar('arm', [(0, 0.56, 0.90), (0, 0.86, 0.96), (0, 1.06, 1.18), (0, 1.02, 1.46)], [0.10, 0.12, 0.13, 0.15], K, body); return root
def vulture(lean=(0, 0), squash=1.0):
    """The rival with a neck: it can look round corners."""
    A, K, steel = ALU(), BAKE(), bright('collar', (0.40, 0.40, 0.43), 0.26); root, body = whole(lean, squash); oct_('base', [(0, 0), (0.50, 0), (0.55, 0.06), (0.36, 0.72), (0.29, 0.77), (0, 0.77)], A, body, 8, 0.03); N = curve([(0, 0.02, 0.74), (0, 0.24, 1.04), (0, 0.22, 1.40), (0, -0.10, 1.66)], 9)
    for i, p in enumerate(N):
        d = (N[min(i + 1, len(N) - 1)] - N[max(0, i - 1)]).normalized(); r = 0.235 - 0.05 * math.sin(math.pi * i / (len(N) - 1)); g = tube('rib', [(math.cos(a) * r, math.sin(a) * r, 0) for a in [math.tau * q / 40 for q in range(41)]], 0.036, 10, steel, body, False); g.location = p; g.rotation_mode = 'QUATERNION'; g.rotation_quaternion = d.to_track_quat('Z', 'Y'); ball('core', r * 1.0, tuple(p), (1, 1, 1), steel, body, 3)
    U = empty('head', (0, -0.16, 1.60), body); U.rotation_euler = (0.42, 0.10, -0.25); oct_('jug', [(0, -0.10), (0.28, -0.10), (0.35, -0.03), (0.60, 0.42), (0.60, 0.52), (0, 0.52)], A, U, 8, 0.035); beak(U, 0.52, 0.04, 0.34, 1.02, 0.17, A, 0.16); eyes(U, (0, -0.50, 0.36), 0.215, 0.52, (0.45, -0.10), 0.44, 0.24, 0.42, A, steel, 0.22); hat(U, 0.66, 0.56, 0.53, 0.05, A, K, 0.9); bar('arm', [(0, 0.44, -0.1 + 0.55), (0, 0.80, 0.42), (0, 0.98, 0.10), (0, 0.80, -0.50)], [0.09, 0.115, 0.12, 0.08], K, U); return root

# --- Out of the drawer ----------------------------------------------------------------------------

def twist(lean=(0.06, 0.20), turn=0.5, z=0.0, gape=0.36, look=(0.0, 0.0), pupil=0.40):
    """A round-bottomed egg timer. The dial is its brow: it slams down when it's cross, which is always."""
    white, yellow, black = gloss('white', (0.82, 0.80, 0.74)), gloss('butter', (0.92, 0.47, 0.02)), BEAD(); dark = plain('dark', (0.006, 0.004, 0.003), 0.9); root, body = whole(lean, 1.0, z)
    spun('bottom', [(0, 0), (0.20, 0.012), (0.44, 0.12), (0.60, 0.34), (0.63, 0.50), (0.60, 0.54), (0, 0.54)], white, body); ball('inside', 0.54, (0, 0.03, 0.54), (1, 1, 0.42), dark, body); eyes(body, (0, -0.37, 0.60), 0.225, 0.43, look, 0, 0, pupil, None, None, 0.16)
    H = empty('hinge', (0, 0.58, 0.58), body); H.rotation_euler[0] = -gape; D = empty('dial', (0, -0.58, 0.0), H); D.rotation_euler[2] = turn; spun('top', [(0.60, 0.02), (0.665, 0.0), (0.68, 0.07), (0.62, 0.22), (0.40, 0.38), (0, 0.43)], yellow, D)
    for i in range(12): a = math.tau * i / 12; b = block('tick', (0.045, 0.03, 0.15 if i % 3 == 0 else 0.085), (math.cos(a) * 0.652, math.sin(a) * 0.652, 0.13), 0.006, black, D); b.rotation_euler = (0.32, 0, a + math.pi / 2)
    block('fin', (0.78, 0.20, 0.30), (0, 0, 0.49), 0.09, white, D, 5); block('arrow', (0.12, 0.12, 0.06), (0.31, 0, 0.65), 0.02, gloss('red', (0.6, 0.03, 0.02)), D); return root
def sand(lean=(0.0, 0.42), z=0.10, left=0.35):
    """An hourglass that tumbles end over end. Its eyes roll about on the sand inside."""
    teal, glass, pink = gloss('teal', (0.02, 0.27, 0.27)), Nodes('glass'), plain('sand', (0.90, 0.26, 0.24), 0.9); glass.set(Base_Color=(0.96, 0.99, 1.0), Roughness=0.02, Transmission_Weight=1.0, IOR=1.12); root, body = whole(lean, 1.0, z)
    for h in (0, 1.30): spun('end', [(0, h), (0.56, h), (0.62, h + 0.05), (0.62, h + 0.13), (0.56, h + 0.18), (0, h + 0.18)], teal, body)
    for i in range(3): a = math.tau * (i + 0.75) / 3; a += math.pi; tube('post', curve([(math.cos(a) * 0.50, math.sin(a) * 0.50, 0.1), (math.cos(a) * 0.50, math.sin(a) * 0.50, 0.75), (math.cos(a) * 0.50, math.sin(a) * 0.50, 1.4)], 12), [0.05 + 0.03 * math.sin(k / 24 * math.pi) for k in range(25)], 16, teal, body)
    spun('bulbs', [(0, 0.17), (0.28, 0.175), (0.44, 0.32), (0.43, 0.50), (0.20, 0.68), (0.07, 0.76), (0.18, 0.86), (0.36, 1.02), (0.37, 1.17), (0.24, 1.305), (0, 1.31)], glass.mat, body)
    spun('heap', [(0, 0.19), (0.27, 0.195), (0.41, 0.31), (0.39, 0.38), (0.20, 0.44), (0, 0.47)], pink, body); spun('left', [(0, 0.79), (0.06, 0.80), (0.16, 0.89), (0.24, 0.95), (0, 0.93)], pink, body); tube('stream', [(0, 0, 0.45), (0, 0, 0.8)], 0.020, 8, pink, body)
    for s, g, r in ((-1, (-0.35, -0.35), 0.185), (1, (0.45, 0.5), 0.16)): E = empty('loose', (s * 0.165, -0.215, 0.515), body); E.rotation_euler = (0, s * -0.3, 0); eyes(E, (s * 0.0, 0, 0), r, 0.0, g, 0, 0, 0.50, sizes=(1, 0.01), wrap=0)
    return root
def corkscrew(arms=1.05, lean=(0.0, 0.0), z=0.62):
    """A winged corkscrew. It drills into the tray with its arms going up, and comes out somewhere else."""
    chrome, red = bright('chrome', (0.64, 0.65, 0.69), 0.24), gloss('red', (0.62, 0.03, 0.02)); root, body = whole(lean, 1.0, z)
    spun('bell', [(0.36, 0.0), (0.45, 0.01), (0.47, 0.08), (0.43, 0.18), (0.37, 0.44), (0.32, 0.70), (0.30, 0.80), (0.22, 0.87), (0, 0.89)], chrome, body); tube('stem', [(0, 0, 0.8), (0, 0, 1.14)], 0.075, 16, chrome, body); rings(body, 0.085, 0.88, 1.10, 4, chrome); tube('key', [(math.sin(a) * 0.27, 0, 1.38 - math.cos(a) * 0.24) for a in [math.tau * i / 48 for i in range(49)]], 0.078, 20, red, body, False)
    for s in (-1, 1): J = empty('joint', (s * 0.33, 0, 0.70), body); J.rotation_euler[1] = s * (math.pi / 2 - arms); ball('cog', 0.14, (0, 0, 0), (1, 0.7, 1), chrome, J); tube('arm', curve([(0, 0, 0.02), (0, 0, 0.32), (s * 0.03, 0, 0.56)], 6), [0.065 + 0.0035 * i for i in range(13)], 16, chrome, J); ball('hand', 0.165, (s * 0.04, 0, 0.68), (0.80, 0.62, 1.25), red, J)
    eyes(body, (0, -0.335, 0.50), 0.205, 0.38, (0.0, 0.28), 0.10, 0, 0.34, chrome, chrome, 0.18, (1.1, 0.95)); H = [Vector((math.cos(a) * r, math.sin(a) * r, 0.05 - t * 0.66)) for i in range(121) for t in [i / 120] for a in [t * math.tau * 3.2] for r in [0.13 * min(1, (1 - t) * 6)]]; tube('worm', H, [0.046 * min(1, (1 - i / 120) * 7 + 0.1) for i in range(121)], 10, chrome, body); return root

# --- Everything else is awake too -------------------------------------------------------------------

def shakers(salt=((0.62, 0.12), 0.30, -0.12, 0.52), pepper=((-0.60, -0.15), 0.42, 0.08, 0.52)):
    """Salt and pepper, who have seen it all and have opinions. Each: gaze, lid, cross, pupil."""
    china, chrome, mill = gloss('china', (0.84, 0.82, 0.76)), bright('chrome', (0.66, 0.67, 0.70), 0.24), wood('mill', (0.10, 0.03, 0.012), (0.30, 0.11, 0.045), 2.4, 0.25); root = empty('root'); a = empty('salt', (-0.52, 0, 0), root); a.rotation_euler = (0, 0.13, 0.35)
    spun('pot', [(0, 0), (0.36, 0), (0.50, 0.08), (0.54, 0.34), (0.44, 0.66), (0.33, 0.80), (0, 0.80)], china, a); spun('cap', [(0.35, 0.76), (0.37, 0.80), (0.36, 0.90), (0.25, 1.04), (0, 1.09)], chrome, a); eyes(a, (0, -0.455, 0.47), 0.20, 0.36, *salt, china, chrome, 0.2)
    for i in range(6): ball('hole', 0.030, (math.cos(i * math.tau / 6) * 0.15, math.sin(i * math.tau / 6) * 0.15, 1.045), (1, 1, 0.5), BEAD(), a, 2)
    b = empty('pepper', (0.50, 0.08, 0), root); b.rotation_euler = (0, -0.12, -0.28); spun('body', [(0, 0), (0.42, 0), (0.45, 0.05), (0.44, 0.12), (0.30, 0.30), (0.27, 0.55), (0.36, 0.84), (0.33, 0.92), (0, 0.92)], mill, b); spun('head', [(0.10, 0.94), (0.30, 0.95), (0.44, 1.10), (0.45, 1.30), (0.32, 1.52), (0, 1.60)], mill, b); ball('nut', 0.085, (0, 0, 1.66), mat=chrome, parent=b); eyes(b, (0, -0.375, 1.22), 0.175, 0.33, *pepper, mill, chrome, 0.2); return root
def teacup(shut=0.86, look=(0, -0.2)):
    """A teacup who was up very late."""
    c = Nodes('china'); band = c.ramp(c.math('ABSOLUTE', c.math('SUBTRACT', c.height(), 0.93)), 0.030, 0.034, 1, 0); c.set(Base_Color=c.mix(band, (0.84, 0.82, 0.76), (0.03, 0.09, 0.30)), Roughness=0.14, Coat_Weight=1.0); china, lids, blue = c.mat, gloss('lidchina', (0.60, 0.68, 0.76)), gloss('blue', (0.03, 0.09, 0.30)); root = empty('root'); body = empty('cup', (0, 0, 0.10), root); body.rotation_euler = (0.04, 0.10, 0)
    spun('saucer', [(0, 0.02), (0.45, 0.02), (0.70, 0.06), (1.05, 0.17), (1.08, 0.20), (1.02, 0.21), (0.68, 0.12), (0, 0.10)], china, root); spun('bowl', [(0, 0), (0.34, 0), (0.38, 0.05), (0.60, 0.24), (0.72, 0.56), (0.76, 1.02), (0.735, 1.05), (0.70, 1.02), (0.64, 0.56), (0.4, 0.2), (0, 0.15)], china, body); lathe('tea', [(0, 0.90), (0.70, 0.90)], 64, plain('tea', (0.16, 0.045, 0.010), 0.05), body); tube('ear', curve([(0.66, 0.04, 0.82), (1.00, 0.04, 0.92), (1.12, 0.04, 0.62), (0.92, 0.04, 0.34), (0.62, 0.04, 0.36)], 8), 0.060, 16, blue, body)
    eyes(body, (0, -0.60, 0.56), 0.215, 0.50, look, shut, -0.10, 0.6, lids, blue, 0.26)
    for i in range(4): puff((0.05 + 0.09 * math.sin(i * 2.1), 0.05, 1.32 + i * 0.20), 0.09 + 0.028 * i, 1.0, root, i)
    return root
def nervous():
    """A jar of jam in a bonnet, who would rather not be used as a wall."""
    root = empty('root'); jam((0, 0, 0), 1.35, root); eyes(root, (0, -0.51, 0.50), 0.225, 0.43, (0.30, 0.42), 0.12, -0.42, 0.34, gloss('lidjam', (0.40, 0.012, 0.020)), bright('gold', (0.90, 0.60, 0.22), 0.26), 0.16); return root
def cooker(gaze=(0.10, -0.50), lids=0.30, cross=0.16, grin=0.0, pupil=0.44):
    """The last boss, who has been in the background of every level."""
    cream, dark, black = gloss('cooker', (0.80, 0.74, 0.58)), plain('hob', (0.02, 0.02, 0.024), 0.3), plain('iron', (0.012, 0.012, 0.014), 0.55); chrome = bright('chrome', (0.7, 0.71, 0.74), 0.24); root = empty('cooker'); P = dict(parent=root)
    block('body', (13, 7.0, 9.0), (0, 0.6, -4.65), 0.75, cream, root, 6); block('hob', (12.0, 5.6, 0.10), (0, 0.35, -0.12), 0.05, dark, root); block('back', (12.6, 1.1, 4.6), (0, 4.0, 1.9), 0.52, cream, root, 6)
    eyes(root, (0, 3.35, 2.15), 1.22, 4.1, gaze, lids, cross, pupil, cream, chrome, 0.0, tall=1.0); flame = plain('flame', (0.10, 0.30, 1.0), 0.5, emit=3.2)
    for x, y in ((-3.6, 1.55), (3.6, 1.55), (-3.6, -1.2), (3.6, -1.2)):
        o = lathe('burner', [(0, 0.14), (0.62, 0.14), (0.70, 0.08), (0.74, 0), (0, 0)], 48, black, root); o.location = (x, y, -0.06)
        for i in range(18): a = math.tau * i / 18; ball('jet', 0.085, (x + math.cos(a) * 0.86, y + math.sin(a) * 0.86, 0.17), (1, 1, 2.1), flame, root, 2)
        for i in range(4): a = math.tau * (i + 0.5) / 4; bar('grate', [(x + math.cos(a) * 1.55, y + math.sin(a) * 1.55, -0.06), (x + math.cos(a) * 1.5, y + math.sin(a) * 1.5, 0.40), (x + math.cos(a) * 0.35, y + math.sin(a) * 0.35, 0.40)], 0.09, black, root)
    for i in range(6): K = empty('knob', ((i - 2.5) * 1.75, -3.0, -1.05), root); K.rotation_euler[0] = math.pi / 2; lathe('dialk', [(0, 0.42), (0.40, 0.40), (0.50, 0.10), (0.52, 0)], 48, gloss('red', (0.55, 0.03, 0.02)) if i in (1, 4) else gloss('ivoryk', (0.85, 0.80, 0.66)), K); block('grip', (0.14, 0.90, 0.16), (0, 0, 0.44), 0.05, black, K).rotation_euler[2] = (0.4, -0.3, 0.9, -0.6, 0.2, 1.2)[i]
    block('door', (10.6, 0.3, 4.6), (0, -3.0, -4.35), 0.30, cream, root, 5); glow = Nodes('fire'); glow.set(Base_Color=(0.05, 0.01, 0.0), Emission_Color=(1.0, 0.20, 0.008), Emission_Strength=glow.ramp(glow.noise(0.8, 4, 0.6), 0.3, 0.75, 0.25, 2.4))
    # The window is a grin: a fat crescent when it's enjoying itself, a slot when it isn't.
    N = 40; up = lambda t: -3.35 - grin * 0.55 * math.cos(t * math.pi / 2); lo = lambda t: -3.35 - (2.05 + grin * 0.45) * max(0.0, 1 - abs(t) ** (6 - 3.4 * grin)) ** (1 / 2.2) - grin * 0.0; bm = bmesh.new(); T = [bm.verts.new((4.35 * t, -3.17, up(t) + grin * 0.35)) for t in [-1 + 2 * i / N for i in range(N + 1)]]; B = [bm.verts.new((4.35 * t, -3.17, min(lo(t), up(t) + grin * 0.35 - 0.02))) for t in [-1 + 2 * i / N for i in range(N + 1)]]
    for i in range(N): bm.faces.new((T[i], T[i + 1], B[i + 1], B[i]))
    from_bm('mouth', bm, glow.mat, root); edge = [Vector(v) for v in [(4.35 * t, -3.18, up(t) + grin * 0.35) for t in [-1 + 2 * i / N for i in range(N + 1)]] + [(4.35 * t, -3.18, min(lo(t), up(t) + grin * 0.35 - 0.02)) for t in [1 - 2 * i / N for i in range(N + 1)]]]; tube('lips', edge + edge[:1], 0.13, 14, chrome, root, False)
    for z in ((-4.05, -4.75) if grin > 0.3 else (-3.95, -4.65)): w = 3.75 if z > -4.5 else 3.0; tube('shelf', [(-w, -3.26, z), (w, -3.26, z)], 0.055, 10, black, root)
    tube('rail', curve([(-4.9, -3.1, -2.15), (-4.8, -3.55, -2.15), (0, -3.62, -2.15), (4.8, -3.55, -2.15), (4.9, -3.1, -2.15)], 8), 0.13, 20, chrome, root); return root

# --- Things ---------------------------------------------------------------------------------------

def teaball(at=(0, 0, 0), r=0.42, chain=True, hot=0.0, parent=None):
    """The kettle's bomb: a tea infuser on its chain. hot makes the holes glow."""
    root = empty('teaball', at, parent); steel = Nodes('mesh'); sep = steel.cells(11 * 0.42 / r, None, 'F1', rand=0.0); hole = steel.ramp(sep, 0.26, 0.22, 0, 1)
    steel.set(Base_Color=steel.mix(hole, (0.72, 0.73, 0.76), (1.0, 0.25, 0.03) if hot else (0.03, 0.012, 0.005)), Metallic=steel.math('SUBTRACT', 1.0, hole), Roughness=0.26, Emission_Color=(1.0, 0.22, 0.02), Emission_Strength=steel.math('MULTIPLY', hole, hot))
    ball('ball', r, (0, 0, r), mat=steel.mat, parent=root, sub=5); tube('seam', [(math.cos(a) * r * 1.02, math.sin(a) * r * 1.02, r) for a in [math.tau * i / 48 for i in range(49)]], r * 0.06, 10, bright('chrome', (0.66, 0.67, 0.70), 0.24), root, False)
    c = bright('chain', (0.62, 0.62, 0.64), 0.26); block('latch', (r * 0.3, r * 0.22, r * 0.34), (0, -r * 1.05, r), r * 0.05, c, root)
    if chain:
        P = curve([(0, 0, 2.0 * r), (0.35 * r, -0.1 * r, 2.5 * r), (1.1 * r, -0.4 * r, 2.2 * r), (1.55 * r, -0.8 * r, 1.0 * r), (1.75 * r, -1.1 * r, 0.12 * r), (2.5 * r, -1.0 * r, 0.10 * r)], 5)
        for i in range(len(P) - 1): L = empty('link', tuple((P[i] + P[i + 1]) / 2), root); L.rotation_mode = 'QUATERNION'; L.rotation_quaternion = (P[i + 1] - P[i]).to_track_quat('X', 'Z'); l = (P[i + 1] - P[i]).length * 0.72; k = empty('t', (0, 0, 0), L); k.rotation_euler[0] = math.pi / 2 * (i % 2); tube('ring', [(math.cos(a) * l, math.sin(a) * l * 0.55, 0) for a in [math.tau * q / 20 for q in range(21)]], r * 0.045, 8, c, k, False)
    return root
def pod(at=(0, 0, 0), k=1.0, hot=0.0, parent=None):
    """The moka pot's bomb: a foil coffee pod, lid upwards."""
    root = empty('pod', at, parent); root.scale = (k, k, k); foil, gold = bright('foil', (0.30, 0.03, 0.05), 0.24), bright('gold', (0.90, 0.60, 0.22), 0.26); bm = bmesh.new(); rings = []; n = 72
    for r, z, f in ((0.22, 0, 0), (0.27, 0.02, 0), (0.31, 0.10, 0.02), (0.42, 0.62, 0.028), (0.44, 0.68, 0)): rings.append([bm.verts.new((math.cos(math.tau * i / n) * (r + f * math.cos(math.tau * i / 6)), math.sin(math.tau * i / n) * (r + f * math.cos(math.tau * i / 6)), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(rings[0][::-1]); from_bm('cup', bm, foil, root); spun('lip', [(0, 0.67), (0.44, 0.67), (0.56, 0.675), (0.57, 0.70), (0.56, 0.725), (0.46, 0.72), (0.36, 0.78 + 0.10 * bool(hot)), (0, 0.80 + 0.18 * bool(hot))], gold, root); return root
SUGAR = None
def sugar(at, k=0.5, turn=0.0, parent=None, seed=1):
    m = Nodes('sugar'); m.set(Base_Color=(0.88, 0.86, 0.82), Roughness=0.6, Subsurface_Weight=0.4, Subsurface_Radius=(0.05, 0.05, 0.05), Normal=m.bump(m.noise(40, 3, 0.8), 0.9, 0.02)); o = block('sugar', (k, k, k), (at[0], at[1], at[2] + k / 2), k * 0.07, m.mat, parent, wobble=0.012, seed=seed); o.rotation_euler[2] = turn; return o
def biscuit(at, turn=0.0, parent=None, size=(1.0, 0.42, 0.22)):
    root = empty('biscuit', at, parent); root.rotation_euler[2] = turn; m = Nodes('short'); m.set(Base_Color=m.mix(m.ramp(m.edge(), 0.5, 0.58), (0.78, 0.50, 0.22), (0.50, 0.24, 0.07)), Roughness=0.8, Normal=m.bump(m.noise(30, 4, 0.7), 0.5, 0.02)); block('finger', size, (0, 0, size[2] / 2), 0.05, m.mat, root, wobble=0.01)
    for i in range(4):
        for j in (-1, 1): ball('dock', 0.028, ((i - 1.5) * size[0] * 0.23, j * size[1] * 0.2, size[2]), (1, 1, 0.3), plain('dock', (0.25, 0.11, 0.03), 0.9), root, 2)
    return root
def jam(at=(0, 0, 0), k=1.0, parent=None, color=(0.36, 0.008, 0.015)):
    root = empty('jam', at, parent); root.scale = (k, k, k); g = Nodes('jar'); g.set(Base_Color=(0.95, 0.98, 1.0), Roughness=0.03, Transmission_Weight=1.0, IOR=1.15); spun('jar', [(0, 0), (0.36, 0.0), (0.42, 0.05), (0.42, 0.62), (0.34, 0.74), (0.34, 0.80), (0, 0.80)], g.mat, root); spun('jam', [(0, 0.03), (0.34, 0.03), (0.39, 0.07), (0.39, 0.55), (0, 0.55)], gloss('jam', color), root)
    c = Nodes('check'); sep = c.add('ShaderNodeSeparateXYZ'); c.put(sep.inputs[0], c.map((9, 9, 9))); b = lambda v: c.ramp(c.math('PINGPONG', v, 0.5), 0.24, 0.26); c.set(Base_Color=c.mix(c.math('MULTIPLY', c.math('ADD', b(sep.outputs[0]), b(sep.outputs[1])), 0.5), (0.85, 0.80, 0.70), (0.45, 0.02, 0.02)), Roughness=0.9)
    bm = bmesh.new(); rings = []; n = 96
    for r, z, f in ((0.0, 0.90, 0), (0.30, 0.90, 0), (0.37, 0.86, 0), (0.36, 0.76, 0), (0.50, 0.64, 0.05)): rings.append([bm.verts.new((0, 0, z))] if r == 0 else [bm.verts.new((math.cos(math.tau * i / n) * (r + f * math.sin(i * 0.72)), math.sin(math.tau * i / n) * (r + f * math.sin(i * 0.72)), z + f * 0.6 * math.cos(i * 0.72))) for i in range(n)])
    for a, b2 in zip(rings, rings[1:]):
        for i in range(n): bm.faces.new((a[0], b2[i], b2[(i + 1) % n]) if len(a) == 1 else (a[i], b2[i], b2[(i + 1) % n], a[(i + 1) % n]))
    from_bm('cloth', bm, c.mat, root); tube('string', [(math.cos(a) * 0.375, math.sin(a) * 0.375, 0.77) for a in [math.tau * i / 48 for i in range(49)]], 0.025, 10, plain('string', (0.6, 0.42, 0.22), 0.9), root, False); return root
def book(size, at, color, turn=0.0, parent=None, band=None):
    """Lying down, spine towards us."""
    w, d, h = size; root = empty('book', at, parent); root.rotation_euler[2] = turn; c = plain('cover', color, 0.55); pages = Nodes('pages'); pages.set(Base_Color=pages.mix(pages.noise(3, 3, 0.5, 0, pages.map((0.4, 0.4, 60))), (0.75, 0.66, 0.48), (0.45, 0.36, 0.22)), Roughness=0.95)
    for z in (0.03, h - 0.03): block('board', (w, d, 0.06), (0, 0, z), 0.015, c, root)
    block('spine', (w, 0.10, h), (0, -d / 2 + 0.03, h / 2), 0.035, c, root); block('pages', (w - 0.12, d - 0.10, h - 0.10), (0, -0.01, h / 2), 0.01, pages.mat, root)
    if band: block('label', (w * 0.46, 0.02, h * 0.42), (0, -d / 2 - 0.025, h / 2), 0.004, plain('band', band, 0.5), root)
    return root
def tin(at=(0, 0, 0), r=1.3, h=1.0, color=(0.04, 0.16, 0.22), parent=None):
    root = empty('tin', at, parent); body, gold = gloss('tin', color), plain('gold', (0.75, 0.50, 0.16), 0.35, 0.6); lathe('box', [(0, 0), (r * 0.97, 0), (r, 0.04), (r, h * 0.70), (0, h * 0.7)], 96, body, root); lathe('lid', [(r, h * 0.61), (r * 1.03, h * 0.62), (r * 1.04, h * 0.66), (r * 1.04, h * 0.93), (r * 1.02, h * 0.98), (r * 0.98, h), (r * 0.92, h * 0.98), (0, h * 0.98)], 96, body, root)
    for z in (h * 0.10, h * 0.52): tube('line', [(math.cos(a) * r * 1.001, math.sin(a) * r * 1.001, z) for a in [math.tau * i / 72 for i in range(73)]], 0.022, 8, gold, root, False)
    for i in range(14): a = math.tau * i / 14; b = ball('motif', 0.14, (math.cos(a) * r, math.sin(a) * r, h * 0.31), (1, 0.12, 1), plain('cream', (0.85, 0.76, 0.56), 0.4), root, 3); b.rotation_euler[2] = a + math.pi / 2
    return root
def stand(at=(0, 0, 0), r=1.5, h=1.1, parent=None, color=(0.42, 0.60, 0.58)):
    root = empty('stand', at, parent); m = gloss('china', color); spun('foot', [(0, 0), (r * 0.52, 0), (r * 0.55, 0.05), (r * 0.40, 0.14), (0.16, 0.34), (0.13, h * 0.5), (0.20, h * 0.8), (r * 0.45, h * 0.93), (0, h * 0.95)], m, root); bm = bmesh.new(); rings = []; n = 144
    for q, z, f in ((0, h, 0), (r * 0.93, h, 0), (r, h + 0.05, 0.03), (r * 1.03, h - 0.12, 0.05), (r * 0.96, h - 0.10, 0.03), (r * 0.9, h - 0.05, 0), (0, h - 0.05, 0)): rings.append([bm.verts.new((0, 0, z))] if q == 0 else [bm.verts.new((math.cos(math.tau * i / n) * (q + f * math.cos(math.tau * i / 8)), math.sin(math.tau * i / n) * (q + f * math.cos(math.tau * i / 8)), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n): j = (i + 1) % n; bm.faces.new((a[0], b[i], b[j]) if len(a) == 1 else (a[i], a[j], b[0]) if len(b) == 1 else (a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); from_bm('plate', bm, m, root); return root
def spoon(a, b, parent=None, r=0.16):
    """A wooden spoon laid from a to b, bowl at a."""
    a, b = Vector(a), Vector(b); L = (b - a).length; root = empty('woodspoon', tuple(a), parent); root.rotation_mode = 'QUATERNION'; root.rotation_quaternion = (b - a).to_track_quat('X', 'Z'); m = wood('beech', (0.42, 0.22, 0.09), (0.74, 0.48, 0.24), 2.2, 0.5); ball('bowl', 0.52, (0.45, 0, 0.02), (1.25, 0.95, 0.20), m, root, 5); block('stem', (L - 0.7, r * 3.2, 0.11), (L / 2 + 0.35, 0, 0.05), 0.05, m, root); return root
def pool(path, width, mat, parent=None, z=0.012, h=0.055, drops=0, seed=1):
    """A line of spilled liquid with a rounded edge."""
    from shapely.geometry import LineString, Point, Polygon; from shapely.ops import unary_union; from mathutils.geometry import delaunay_2d_cdt
    rnd = random.Random(seed); P = [(p.x, p.y) for p in curve([(x, y, 0) for x, y in path], 10)]; shape = unary_union([Point(p).buffer(width * (0.82 + 0.34 * noise.noise(Vector((p[0] * 1.3, p[1] * 1.3, seed)))), 12) for p in LineString(P).segmentize(0.06).coords]).buffer(0.05).buffer(-0.05)
    bits = [shape] + [Point(p[0] + rnd.choice((-1, 1)) * width * rnd.uniform(1.5, 2.6), p[1] + rnd.uniform(-0.3, 0.3)).buffer(rnd.uniform(0.03, 0.08), 10) for p in rnd.sample(P, min(drops, len(P)))]; objs = []
    for g in [q for s_ in bits for q in ([s_] if s_.geom_type == 'Polygon' else s_.geoms)]:
        v, e = [], []
        for ring in [g.exterior, *g.interiors]:
            c = list(ring.segmentize(0.05).coords)[:-1]; k = len(v); v += [Vector(q[:2]) for q in c]; e += [(k + i, k + (i + 1) % len(c)) for i in range(len(c))]
        x0, y0, x1, y1 = g.bounds; st = 0.05 if width < 0.6 else 0.12; q = x0
        while q < x1:
            w = y0
            while w < y1:
                if g.contains(Point(q, w)) and g.boundary.distance(Point(q, w)) > st * 0.4: v.append(Vector((q, w)))
                w += st
            q += st
        V, _, F, *_ = delaunay_2d_cdt(v, e, [], 3, 1e-6); bm = bmesh.new(); W = [bm.verts.new((p.x, p.y, z + h * math.sqrt(min(1, g.boundary.distance(Point(p.x, p.y)) / (width * 0.55))))) for p in V]
        for f in F:
            try: bm.faces.new([W[i] for i in f])
            except ValueError: pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o = from_bm('pool', bm, mat, parent); objs.append(o)
        if sum(p.normal.z for p in o.data.polygons) < 0: o.data.flip_normals()
    return objs
def water(): m = Nodes('water'); m.set(Base_Color=(0.30, 0.66, 0.95), Roughness=0.03, Transmission_Weight=0.55, IOR=1.33, Coat_Weight=1.0, Coat_Roughness=0.02); return m.mat
def coffee(): return plain('coffee', (0.045, 0.014, 0.005), 0.04, Coat_Weight=1.0)
HEAT = [(0.0, (1.0, 0.84, 0.40), 2.4), (0.25, (1.0, 0.60, 0.01), 0.85), (0.5, (1.0, 0.24, 0.001), 0.72), (0.72, (0.62, 0.035, 0.001), 0.5), (0.86, (0.72, 0.68, 0.64), 0.0), (1.0, (0.66, 0.64, 0.63), 0.0)]
_heat = {}
def puff(at, r, age, parent=None, seed=0):
    """One ball of cotton wool. age 0 is white hot, 1 is cold steam."""
    k = min(range(len(HEAT)), key=lambda i: abs(HEAT[i][0] - age)); name = f'wool{k}'; mat = bpy.data.materials.get(name)
    if not mat:
        m = Nodes(name); c, e = HEAT[k][1], HEAT[k][2]; m.set(Base_Color=tuple(v * 0.22 for v in c) if e else c, Roughness=0.95, Normal=m.bump(m.noise(14, 6, 0.7), 0.7, 0.03), Emission_Color=c, Emission_Strength=m.math('MULTIPLY', m.ramp(m.noise(4, 4, 0.6), 0.25, 0.75, 0.35, 1.3), e)); mat = m.mat
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=5, radius=1)
    for v in bm.verts:
        q = v.co * 1.5 + Vector((seed * 7.3, seed * 3.1, 0)); b = 1 - abs(noise.noise(q)) * 1.7 + (1 - abs(noise.noise(q * 2.7)) * 2) * 0.2; v.co *= r * (0.78 + 0.26 * b)
    o = from_bm('puff', bm, mat, parent); o.location = at; return o
def cloud(path, parent=None, r=0.42, head=0.0, tail=1.0, n=26, spread=0.35, rise=0.35, seed=1):
    """Blast along a path: hot at its start, wool at its end."""
    rnd = random.Random(seed); P = curve(path, 12); L = len(P) - 1
    for i in range(n): t = (i + 0.5) / n; p = P[int(t * L)]; a = head + (tail - head) * t; k = r * (0.65 + 0.7 * rnd.random()) * (0.75 + 0.5 * t); puff((p.x + rnd.uniform(-1, 1) * spread, p.y + rnd.uniform(-1, 1) * spread, p.z + k * 0.6 + rnd.random() * rise * (0.4 + t)), k, min(1, max(0, a + rnd.uniform(-0.1, 0.1))), parent, i + seed * 31)
def ribbon(path, width, mat, parent=None, thick=0.045):
    """A falling sheet of liquid, wide across X."""
    P = curve(path, 10); bm = bmesh.new(); rows = []; n = 24
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(0, i - 1)]).normalized(); up = Vector((1, 0, 0)).cross(d).normalized(); w = width * (1 - 0.35 * math.sin(math.pi * min(1, i / len(P) * 1.1)) ** 2); rows.append([bm.verts.new(p + Vector((math.cos(math.tau * k / n) * w / 2, 0, 0)) + up * math.sin(math.tau * k / n) * thick * (1 + 0.8 * noise.noise(Vector((math.cos(math.tau * k / n) * 4, i * 0.25, 2))))) for k in range(n)])
    for a, b in zip(rows, rows[1:]):
        for k in range(n): bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return from_bm('fall', bm, mat, parent)
