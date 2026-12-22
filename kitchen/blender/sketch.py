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

# --- Tea ------------------------------------------------------------------------------------------

TRUNK = [(0, -0.46, 0.22), (0, -0.84, 0.14), (0, -1.12, 0.32), (0, -1.12, 0.68), (0, -1.22, 0.98), (0, -1.50, 1.10)]
def trunk(spout=TRUNK, lean=(0, 0), squash=1.0, lid=(0, 0, 0), tilt=(0, 0), sway=0.5, feet=((-0.34, -0.08, 0, 0), (0.34, -0.08, 0, 0)), z=0.24, look=0.0):
    """H1. A squat copper onion with a spout like a trunk and a handle like swept-back hair."""
    C, blue, black = copper('copper', 0.0), gloss('blue', (0.02, 0.07, 0.33)), BEAD(); root, body = whole(lean, squash, z)
    spun('pot', [(0, 0), (0.40, 0.0), (0.58, 0.03), (0.67, 0.13), (0.67, 0.27), (0.59, 0.43), (0.45, 0.56), (0.35, 0.63), (0.325, 0.66), (0.345, 0.695), (0.31, 0.69), (0.28, 0.58), (0.2, 0.42), (0, 0.36)], C, body, 128, 0.012)
    sp = curve(spout, 10); n = len(sp); tube('spout', sp, [0.29 - 0.17 * min(1, (i / (n - 1)) * 1.3) ** 0.8 + 0.09 * max(0, (i / (n - 1) - 0.86) / 0.14) ** 2 for i in range(n)], 36, C, body); d = (sp[-1] - sp[-3]).normalized()
    m = ball('mouth', 0.17, tuple(sp[-1] + d * 0.002), (1, 1, 0.12), black, body); m.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    for s in (-1, 1): ball('eye', 0.10, (s * 0.31 + look * 0.03, -0.50, 0.45), (1, 0.85, 1.12), black, body)
    L = empty('lid', (lid[0], lid[1], 0.685 + lid[2]), body); L.rotation_euler = (tilt[0], tilt[1], 0)
    spun('dome', [(0, 0), (0.30, 0), (0.365, 0.01), (0.365, 0.045), (0.28, 0.10), (0.12, 0.155), (0, 0.165)], C, L); tube('stalk', [(0, 0, 0.15), (0, 0, 0.23)], 0.045, 16, C, L); ball('knob', 0.12, (0, 0, 0.32), (1, 1, 0.92), blue, L)
    for s in (-1, 1): ball('ear', 0.075, (s * 0.53, 0.06, 0.50), (0.7, 1, 1), C, body)
    B = empty('bail', (0, 0.06, 0.50), body); B.rotation_euler[0] = -sway; A = curve([(-0.56, 0, 0), (-0.62, 0, 0.34), (-0.50, 0, 0.80), (-0.22, 0, 1.06), (0.22, 0, 1.06), (0.50, 0, 0.80), (0.62, 0, 0.34), (0.56, 0, 0)], 8)
    tube('wire', A, 0.036, 16, IRON(), B); g = [p for p in A if abs(p.x) < 0.30]; k = len(g); tube('grip', g, [0.06 + 0.05 * math.sin(math.pi * i / (k - 1)) ** 0.6 for i in range(k)], 24, blue, B)
    boots(root, z, IRON(), feet); return root

def helmet(gape=0.34, lean=(0, 0), squash=1.0):
    """H2. A low cream bowl under a lid that is far too big, with two eyes looking out from the gap."""
    cream, navy, red, dark = enamel('cream', (0.80, 0.72, 0.56), 0.42), gloss('navy', (0.02, 0.04, 0.13)), gloss('red', (0.55, 0.03, 0.02)), plain('dark', (0.004, 0.003, 0.003), 0.9); root, body = whole(lean, squash, 0.15)
    spun('bowl', [(0, 0), (0.50, 0.0), (0.70, 0.05), (0.80, 0.19), (0.80, 0.33), (0.74, 0.44), (0.70, 0.45), (0.66, 0.40), (0.60, 0.20), (0, 0.14)], cream, body, 128, 0.01); tube('rim', [(math.cos(a) * 0.745, math.sin(a) * 0.745, 0.445) for a in [math.tau * i / 64 for i in range(65)]], 0.038, 12, navy, body, False); ball('inside', 0.70, (0, 0, 0.42), (1, 1, 0.26), dark, body)
    for s in (-1, 1): ball('eye', 0.135, (s * 0.225, -0.60, 0.585), (1, 0.8, 1), plain('ivory', (0.85, 0.80, 0.68), 0.12), body); ball('pupil', 0.062, (s * 0.205, -0.70, 0.575), (1, 0.6, 1), BEAD(), body)
    H = empty('hinge', (0, 0.80, 0.47), body); H.rotation_euler[0] = -gape; L = empty('lid', (0, -0.80, 0), H)
    spun('dome', [(0, 0.60), (0.22, 0.585), (0.52, 0.47), (0.76, 0.24), (0.87, 0.04), (0.885, -0.02), (0.85, -0.03), (0.80, 0.03), (0.6, 0.30), (0, 0.50)], cream, L, 128, 0.01); tube('band', [(math.cos(a) * 0.875, math.sin(a) * 0.875, 0.0) for a in [math.tau * i / 64 for i in range(65)]], 0.042, 12, navy, L, False); tube('stalk', [(0, 0, 0.58), (0, 0, 0.68)], 0.06, 16, red, L); ball('knob', 0.15, (0, 0, 0.78), (1, 1, 0.85), red, L)
    sp = curve([(0, -0.70, 0.17), (0, -0.98, 0.20), (0, -1.16, 0.34)], 8); n = len(sp); tube('snout', sp, [0.24 - 0.10 * (i / (n - 1)) + 0.06 * max(0, i / (n - 1) - 0.8) / 0.2 for i in range(n)], 32, cream, body); d = (sp[-1] - sp[-3]).normalized(); ball('mouth', 0.17, tuple(sp[-1]), (1, 1, 0.1), dark, body).rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    tube('tail', curve([(0, 0.74, 0.36), (0, 1.12, 0.52), (0, 1.26, 0.28), (0, 1.02, 0.08), (0, 0.76, 0.12)], 8), 0.07, 18, navy, body); boots(root, 0.15, navy, ((-0.36, 0, 0, 0), (0.36, 0, 0, 0)), 0.16, 0.34); return root

def whistler(flop=0.75, beak=0.35, lean=(0, 0), squash=1.0):
    """H3. A round camping kettle with a whistle for a beak and a floppy hoop bigger than itself."""
    green, red, iron = enamel('green', (0.02, 0.13, 0.085), 0.35, 1.5, rim=(0.75, 0.75, 0.66)), gloss('red', (0.60, 0.05, 0.02)), IRON(); root, body = whole(lean, squash, 0.14)
    spun('ball', [(0, 0), (0.30, 0.0), (0.50, 0.08), (0.655, 0.32), (0.68, 0.58), (0.60, 0.86), (0.42, 1.05), (0.24, 1.12), (0, 1.13)], green, body, 128, 0.02); spun('cap', [(0, 1.17), (0.15, 1.17), (0.27, 1.14), (0.285, 1.10), (0.27, 1.07)], iron, body)
    tube('loop', curve([(-0.07, 0, 1.15), (-0.09, 0, 1.27), (0, 0, 1.33), (0.09, 0, 1.27), (0.07, 0, 1.15)], 5), 0.028, 12, iron, body)
    P = empty('neck', (0, -0.56, 0.72), body); P.rotation_euler[0] = math.radians(62); tube('spout', [(0, 0, -0.1), (0, 0, 0.12), (0, 0, 0.30)], [0.22, 0.185, 0.17], 32, green, P); tube('collar', [(0, 0, 0.27), (0, 0, 0.36)], 0.20, 32, red, P)
    for s, a in ((1, -beak), (-1, beak * 0.55)):
        J = empty('jaw', (0, s * 0.10, 0.36), P); J.rotation_euler[0] = a; bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(0, -s, 0), clear_outer=True); bmesh.ops.holes_fill(bm, edges=bm.edges)
        for v in bm.verts: v.co = Vector((v.co.x * 0.20 * (1 - 0.35 * max(0, v.co.z)), v.co.y * 0.17, v.co.z * (0.40 if s > 0 else 0.30)))
        from_bm('beak', bm, red, J).location = (0, -s * 0.10, 0)
    for s in (-1, 1): ball('eye', 0.092, (s * 0.36, -0.515, 0.80), (1, 0.85, 1.12), BEAD(), body)
    B = empty('bail', (0, 0, 0.92), body); B.rotation_euler[1] = flop; A = curve([(0, -0.58, 0), (0, -0.88, 0.40), (0, -0.70, 0.98), (0, -0.25, 1.24), (0, 0.25, 1.24), (0, 0.70, 0.98), (0, 0.88, 0.40), (0, 0.58, 0)], 8); tube('hoop', A, 0.034, 16, iron, B); g = [p for p in A if abs(p.y) < 0.34]; k = len(g); tube('grip', g, [0.055 + 0.045 * math.sin(math.pi * i / (k - 1)) ** 0.6 for i in range(k)], 24, wood('grip', (0.20, 0.09, 0.03), (0.50, 0.26, 0.10), 3, 0.35), B)
    boots(root, 0.14, iron, ((-0.26, 0, 0, 0), (0.26, 0, 0, 0)), 0.16, 0.24); return root

# --- Coffee ---------------------------------------------------------------------------------------

ALU = lambda: bright('alu', (0.70, 0.71, 0.74), 0.3)
BAKE = lambda: plain('bakelite', (0.010, 0.009, 0.010), 0.22)
def duke(lean=(0, 0), squash=1.0, gape=0.08, twist=0.0, lift=0.0, z=0.0, elbow=1.0, puddle=False):
    """M1. A tall moka pot pinched at the waist, one hand on its hip, looking down its nose."""
    A, K, steel = ALU(), BAKE(), bright('collar', (0.33, 0.33, 0.36), 0.35); root, body = whole(lean, squash, z)
    oct_('base', [(0, 0), (0.47, 0), (0.51, 0.05), (0.385, 0.66), (0.33, 0.70), (0, 0.70)], A, body); tube('screw', [(0, 0, 0.66), (0, 0, 0.84 + lift)], 0.315, 48, steel, body)
    for k in range(3): tube('thread', [(math.cos(a) * 0.32, math.sin(a) * 0.32, 0.715 + k * 0.042) for a in [math.tau * i / 48 for i in range(49)]], 0.014, 8, steel, body, False)
    U = empty('upper', (0, 0, lift), body); U.rotation_euler[2] = twist
    oct_('jug', [(0, 0.82), (0.335, 0.82), (0.365, 0.87), (0.59, 1.62), (0.555, 1.63), (0.40, 1.1), (0, 1.0)], A, U); f = 0.545
    solid('beak', [(-0.17, -f + 0.06, 1.625), (0.17, -f + 0.06, 1.625), (0, -0.36, 1.08), (-0.02, -1.12, 1.63), (0.02, -1.12, 1.63), (0, -1.10, 1.57)], A, U)
    for s in (-1, 1): ball('eye', 0.088, (s * 0.215, -0.505, 1.475), (1, 0.6, 1.1), BEAD(), U)
    H = empty('hinge', (0, 0.54, 1.635), U); H.rotation_euler[0] = -gape; oct_('lid', [(0, 0), (0.60, 0), (0.60, 0.05), (0.25, 0.19), (0, 0.21)], A, H).location = (0, -0.54, 0); oct_('knob', [(0, 0.19), (0.08, 0.20), (0.065, 0.27), (0.145, 0.36), (0.13, 0.48), (0, 0.50)], K, H).location = (0, -0.54, 0); block('hinge', (0.22, 0.12, 0.16), (0, 0.56, 1.64), 0.03, K, U)
    e = elbow; bar('arm', [(0, 0.50, 1.50), (0, 0.72, 1.56), (0, 1.02 * e + 0.05, 1.50), (0, 1.12 * e, 1.30), (0, 0.84, 0.76), (0, 0.78, 0.68)], [0.09, 0.09, 0.10, 0.10, 0.08, 0.05], K, U); return root

def bruiser(lean=(0, 0), squash=1.0, gape=0.16):
    """M2. Six cups wide: a chest like a wardrobe on a tiny base."""
    A, K, red = ALU(), BAKE(), gloss('burgundy', (0.23, 0.012, 0.022)); root, body = whole(lean, squash)
    oct_('base', [(0, 0), (0.36, 0), (0.39, 0.04), (0.30, 0.42), (0, 0.44)], A, body); tube('screw', [(0, 0, 0.40), (0, 0, 0.56)], 0.27, 48, bright('collar', (0.33, 0.33, 0.36), 0.35), body)
    oct_('jug', [(0, 0.54), (0.32, 0.54), (0.52, 0.66), (0.88, 1.24), (0.86, 1.34), (0, 1.3)], red, body); solid('chin', [(-0.36, -0.70, 1.30), (0.36, -0.70, 1.30), (0.20, -0.45, 0.74), (-0.20, -0.45, 0.74), (-0.20, -1.22, 1.24), (0.20, -1.22, 1.24), (0.14, -1.16, 1.02), (-0.14, -1.16, 1.02)], red, body, 0.03)
    for s in (-1, 1): ball('eye', 0.088, (s * 0.50, -0.70, 1.22), (1, 0.7, 0.9), BEAD(), body)
    H = empty('hinge', (0, 0.80, 1.35), body); H.rotation_euler[0] = -gape; oct_('lid', [(0, 0), (0.90, 0), (0.90, 0.08), (0.4, 0.22), (0, 0.24)], A, H).location = (0, -0.80, 0); oct_('knob', [(0, 0.22), (0.10, 0.23), (0.17, 0.32), (0.15, 0.40), (0, 0.42)], K, H).location = (0, -0.80, 0)
    for s in (-1, 1): bar('arm', [(s * 0.78, 0.1, 1.18), (s * 1.16, 0.1, 1.26), (s * 1.30, 0.06, 1.0), (s * 1.12, 0.0, 0.60)], [0.12, 0.14, 0.15, 0.10], K, body)
    return root

def percolator(lean=(0.0, 0.10), squash=1.0):
    """M3. A thin, nervy percolator. The glass bubble on top shows the coffee coming to the boil."""
    chrome, K = bright('chrome', (0.66, 0.67, 0.70), 0.24), gloss('black', (0.012, 0.012, 0.018)); root, body = whole(lean, squash)
    spun('foot', [(0, 0), (0.40, 0), (0.46, 0.03), (0.46, 0.09), (0.40, 0.14), (0.385, 0.2), (0, 0.2)], K, body); spun('tower', [(0, 0.16), (0.385, 0.16), (0.40, 0.24), (0.36, 0.9), (0.30, 1.62), (0.31, 1.68), (0, 1.68)], chrome, body, 128); spun('collar', [(0, 1.60), (0.33, 1.62), (0.36, 1.68), (0.33, 1.74), (0.22, 1.84), (0.19, 1.90), (0, 1.90)], K, body)
    glass = Nodes('glass'); glass.set(Base_Color=(0.95, 0.97, 1.0), Roughness=0.02, Transmission_Weight=1.0, IOR=1.2); spun('bubble', [(0.19, 1.88), (0.27, 2.00), (0.28, 2.16), (0.18, 2.32), (0, 2.37)], glass.mat, body)
    for x, y, zz, r in ((0, 0, 2.02, 0.17), (0.08, -0.05, 2.17, 0.075), (-0.09, -0.06, 2.15, 0.055), (0.0, 0.05, 2.24, 0.045)): ball('coffee', r, (x, y, zz), (1, 1, 0.8), plain('coffee', (0.12, 0.035, 0.008), 0.08), body)
    sp = curve([(0, -0.34, 0.40), (0, -0.62, 0.56), (0, -0.78, 1.0), (0, -0.84, 1.40), (0, -1.08, 1.60)], 9); n = len(sp); tube('sabre', sp, [0.125 - 0.075 * (i / (n - 1)) for i in range(n)], 24, chrome, body)
    for s in (-1, 1): ball('eye', 0.082, (s * 0.15, -0.285, 1.40), (1, 0.7, 1.15), BEAD(), body)
    bar('arm', [(0, 0.30, 1.52), (0, 0.66, 1.60), (0, 0.80, 1.40), (0, 0.72, 0.62), (0, 0.58, 0.42)], [0.06, 0.075, 0.085, 0.075, 0.05], K, body); return root

# --- Out of the drawer ----------------------------------------------------------------------------

def twist(lean=(0.10, 0.20), turn=0.5, z=0.0):
    """E1. A wind-up egg timer with a round bottom. It rocks after you, ticking, and rings before it goes off."""
    white, yellow, black = gloss('white', (0.82, 0.80, 0.74)), gloss('butter', (0.85, 0.50, 0.05)), BEAD(); root, body = whole(lean, 1.0, z)
    spun('bottom', [(0, 0), (0.18, 0.012), (0.40, 0.12), (0.54, 0.34), (0.565, 0.50), (0, 0.50)], white, body); D = empty('dial', (0, 0, 0.53), body); D.rotation_euler[2] = turn
    spun('top', [(0, 0), (0.60, 0), (0.615, 0.06), (0.56, 0.20), (0.36, 0.35), (0, 0.40)], yellow, D)
    for i in range(12): a = math.tau * i / 12; b = block('tick', (0.036, 0.03, 0.15 if i % 3 == 0 else 0.085), (math.cos(a) * 0.588, math.sin(a) * 0.588, 0.13), 0.006, black, D); b.rotation_euler = (0.32, 0, a + math.pi / 2)
    block('fin', (0.74, 0.17, 0.28), (0, 0, 0.45), 0.07, white, D, 5); block('arrow', (0.10, 0.10, 0.05), (0.31, 0, 0.60), 0.015, plain('red', (0.6, 0.03, 0.02), 0.3), D)
    for s in (-1, 1): ball('eye', 0.075, (s * 0.17, -0.525, 0.39), (1, 0.7, 1.12), black, body)
    return root

def sand(lean=(0.0, 0.42), z=0.10, left=0.35):
    """E2. An hourglass that tumbles end over end. Its eyes are two beads lying on the sand inside."""
    teal, glass, pink = gloss('teal', (0.02, 0.27, 0.27)), Nodes('glass'), plain('sand', (0.90, 0.26, 0.24), 0.9); glass.set(Base_Color=(0.96, 0.99, 1.0), Roughness=0.02, Transmission_Weight=1.0, IOR=1.12); root, body = whole(lean, 1.0, z)
    for h in (0, 1.36): oct_('end', [(0, h), (0.52, h), (0.55, h + 0.03), (0.55, h + 0.12), (0.52, h + 0.15), (0, h + 0.15)], teal, body, 8, 0.03)
    for i in range(4): a = math.tau * (i + 0.5) / 4; tube('post', curve([(math.cos(a) * 0.44, math.sin(a) * 0.44, 0.1), (math.cos(a) * 0.41, math.sin(a) * 0.41, 0.75), (math.cos(a) * 0.44, math.sin(a) * 0.44, 1.4)], 6), [0.035 + 0.02 * abs(math.sin(k * 0.8)) for k in range(13)], 14, teal, body)
    spun('bulbs', [(0, 0.15), (0.22, 0.155), (0.34, 0.28), (0.33, 0.45), (0.16, 0.64), (0.055, 0.75), (0.16, 0.87), (0.33, 1.06), (0.34, 1.22), (0.22, 1.355), (0, 1.36)], glass.mat, body)
    spun('heap', [(0, 0.17), (0.21, 0.175), (0.315, 0.28), (0.30, 0.36), (0.15, 0.46), (0, 0.52)], pink, body); spun('left', [(0, 0.79), (0.05, 0.80), (0.14, 0.89), (0.235, 0.985), (0, 0.97)], pink, body); tube('stream', [(0, 0, 0.5), (0, 0, 0.8)], 0.016, 8, pink, body)
    for s in (-1, 1): ball('eye', 0.088, (s * 0.115, -0.235, 0.475), (1, 1, 1), BEAD(), body)
    return root

def corkscrew(arms=1.05, lean=(0.0, 0.0), z=0.62):
    """E3. A winged corkscrew. It drills into the tray with its arms going up, and comes out somewhere else."""
    chrome, red = bright('chrome', (0.64, 0.65, 0.69), 0.24), gloss('red', (0.62, 0.03, 0.02)); root, body = whole(lean, 1.0, z)
    spun('bell', [(0.30, 0.0), (0.36, 0.01), (0.37, 0.07), (0.33, 0.16), (0.27, 0.40), (0.23, 0.62), (0.25, 0.70), (0.20, 0.76), (0, 0.78)], chrome, body); tube('stem', [(0, 0, 0.7), (0, 0, 1.16)], 0.06, 16, chrome, body)
    for k in range(5): tube('groove', [(math.cos(a) * 0.066, math.sin(a) * 0.066, 0.84 + k * 0.055) for a in [math.tau * i / 24 for i in range(25)]], 0.014, 8, chrome, body, False)
    tube('key', [(math.sin(a) * 0.24, 0, 1.38 - math.cos(a) * 0.22) for a in [math.tau * i / 48 for i in range(49)]], 0.062, 20, red, body, False)
    for s in (-1, 1):
        J = empty('joint', (s * 0.25, 0, 0.62), body); J.rotation_euler[1] = s * (math.pi / 2 - arms); ball('cog', 0.125, (0, 0, 0), (1, 0.6, 1), chrome, J)
        tube('arm', curve([(0, 0, 0.02), (0, 0, 0.35), (s * 0.03, 0, 0.62)], 6), [0.055 + 0.0035 * i for i in range(13)], 16, chrome, J); ball('hand', 0.135, (s * 0.04, 0, 0.74), (0.75, 0.55, 1.35), red, J)
        ball('eye', 0.085, (s * 0.125, -0.262, 0.42), (1, 0.7, 1.12), BEAD(), body)
    H = [Vector((math.cos(a) * r, math.sin(a) * r, 0.05 - t * 0.66)) for i in range(121) for t in [i / 120] for a in [t * math.tau * 4.0] for r in [0.105 * min(1, (1 - t) * 6)]]; tube('worm', H, [0.034 * min(1, (1 - i / 120) * 7 + 0.1) for i in range(121)], 10, chrome, body); return root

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
