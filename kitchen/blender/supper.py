"""What breakfast needs besides the cast: the bowl on the table and the four treats hidden in the sugar.
  python bake.py supper <out dir> 1024
Every empty at the top level is one thing, standing on its own origin; the game puts them where they belong."""
from kit import *

#: The bowl, outside then inside: (radius, height). The painted line is where a serving is done; corn.ts knows the same numbers.
BOWL_OUT = [(0, 0.0), (0.40, 0.0), (0.42, 0.03), (0.40, 0.07), (0.52, 0.11), (0.68, 0.24), (0.79, 0.42), (0.85, 0.60), (0.91, 0.64), (0.93, 0.665)]
BOWL_IN = [(0.93, 0.665), (0.905, 0.675), (0.83, 0.625), (0.76, 0.44), (0.65, 0.27), (0.50, 0.15), (0.34, 0.10), (0, 0.09)]
LINE = 0.47

def lined(name, color, paint, z, wide):
    """Enamel with a stripe of another colour painted round it, by hand, so not quite level."""
    mat = enamel(name, color, 0.25, 0, (0.05, 0.05, 0.07), stain=0.25); t = mat.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); src = b.inputs['Base Color'].links[0].from_socket
    m = Nodes.__new__(Nodes); m.mat, m.t, m.b = mat, t, b; m.obj = m.add('ShaderNodeTexCoord').outputs['Object']; h = m.math('ADD', m.height(), m.math('MULTIPLY', m.math('SUBTRACT', m.noise(2.2, 2), 0.5), 0.02))
    m.put(b.inputs['Base Color'], m.mix(m.ramp(m.math('ABSOLUTE', m.math('SUBTRACT', h, z)), wide * 0.85, wide, 1, 0), src, paint)); return mat

def bent(o, f):
    for v in o.data.vertices: v.co = Vector(f(v.co))
    return o

def supper():
    red, cream = lined('bowlred', (0.52, 0.030, 0.018), (0.86, 0.78, 0.60), 0.33, 0.05), lined('bowlcream', (0.80, 0.72, 0.55), (0.62, 0.035, 0.02), LINE, 0.022); navy = enamel('rim', (0.030, 0.065, 0.19), 0.62, 0, stain=0.2, knocked=True)
    B = empty('bowl'); lathe('out', [(p.x, p.z) for p in catmull([(r, 0, z) for r, z in BOWL_OUT], 5)], 110, red, B, 0.012); lathe('in', [(p.x, p.z) for p in catmull([(r, 0, z) for r, z in BOWL_IN], 5)], 110, cream, B, 0.010)
    tube('lip', [(math.cos(a) * 0.925, math.sin(a) * 0.925, 0.665) for a in [math.tau * i / 72 for i in range(73)]], 0.032, 14, navy, B, False)
    for s in (-1, 1): tube('ear', catmull([(s * 0.84, -0.17, 0.55), (s * 1.00, -0.15, 0.56), (s * 1.05, 0, 0.56), (s * 1.00, 0.15, 0.56), (s * 0.84, 0.17, 0.55)], 8), 0.036, 14, navy, B)

    # A little milk jug, for a bigger tank.
    J = empty('jug', (3, 0, 0)); blue = enamel('jugblue', (0.02, 0.13, 0.55), 0.35, 0, (0.8, 0.8, 0.8), stain=0.2); white = enamel('jugwhite', (0.80, 0.80, 0.76), 0.3, 0, stain=0.15); water = plain('water', (0.10, 0.45, 0.75), 0.04)
    body = lathe('belly', [(p.x, p.z) for p in catmull([(0, 0, 0), (0.15, 0, 0), (0.20, 0, 0.03), (0.235, 0, 0.14), (0.20, 0, 0.27), (0.145, 0, 0.36), (0.175, 0, 0.46), (0.155, 0, 0.455), (0.125, 0, 0.36), (0, 0, 0.35)], 6)], 64, blue, J, 0.004)
    bent(body, lambda p: (p.x - (0.10 * max(0, (p.z - 0.36) / 0.10) * max(0, -p.x / 0.17) ** 2), p.y, p.z)); ball('fill', 0.137, (0, 0, 0.405), (1, 1, 0.10), water, J); tube('band', [(math.cos(a) * 0.232, math.sin(a) * 0.232, 0.15) for a in [math.tau * i / 40 for i in range(41)]], 0.014, 8, white, J, False)
    tube('handle', catmull([(0.15, 0, 0.42), (0.28, 0, 0.44), (0.33, 0, 0.32), (0.27, 0, 0.17), (0.20, 0, 0.12)], 8), 0.028, 12, white, J)

    # Rubber boots, for going faster.
    W = empty('boots', (6, 0, 0)); rubber = plain('rubber', (0.72, 0.045, 0.02), 0.22, Coat_Weight=0.6, Coat_Roughness=0.12); sole = plain('sole', (0.80, 0.72, 0.55), 0.5); lining = plain('lining', (0.03, 0.02, 0.02), 0.9)
    for s in (-1, 1):
        E = empty('b', (0, 0, 0)); a = 0.10 + s * 0.16; P = [tube('leg', [(0, 0, 0.09), (0, 0.005, 0.20), (0, 0.01, 0.33), (0, 0.01, 0.40)], [0.088, 0.092, 0.105, 0.112], 28, rubber), tube('cuff', [(0, 0.01, 0.385), (0, 0.01, 0.42)], 0.122, 28, sole), ball('hole', 0.105, (0, 0.01, 0.421), (1, 1, 0.05), lining), ball('foot', 0.125, (0, -0.10, 0.095), (0.92, 1.35, 0.78), rubber), ball('heel', 0.105, (0, 0.02, 0.09), (1, 1, 0.9), rubber), block('sole', (0.215, 0.37, 0.045), (0, -0.075, 0.022), 0.02, sole)]
        for o in P: o.parent = W; o.location = Vector((s * 0.145 + o.location.x * math.cos(a) - o.location.y * math.sin(a), o.location.x * math.sin(a) + o.location.y * math.cos(a) + s * 0.03, o.location.z)); o.rotation_euler = (0, 0, a)
        bpy.data.objects.remove(E)

    # A tea infuser on its chain, for one more bomb.
    I = empty('ball', (9, 0, 0)); steel, dark, gold = metal('steel', (0.80, 0.81, 0.84), 0.2, 0.1), plain('dark', (0.03, 0.008, 0.004), 0.8), metal('gold', (0.90, 0.55, 0.15), 0.22, 0.1); ball('shell', 0.21, (0, 0, 0.21), (1, 1, 1), steel, I, 5)
    tube('seam', [(math.cos(a) * 0.212, math.sin(a) * 0.212, 0.21) for a in [math.tau * i / 40 for i in range(41)]], 0.020, 8, gold, I, False)
    for i in range(130):
        y = 1 - 2 * (i + 0.5) / 130; a = i * 2.39996; q = math.sqrt(1 - y * y)
        if abs(y) > 0.14: bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, radius=0.015, segments=8); d = Vector((math.cos(a) * q, math.sin(a) * q, y)); h = from_bm('h', bm, dark, I); h.location = d * 0.2125 + Vector((0, 0, 0.21)); h.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    for i in range(6):
        t = i / 5; o = tube('link', [(math.cos(a) * 0.036, 0, math.sin(a) * 0.046) for a in [math.tau * k / 14 for k in range(15)]], 0.012, 6, gold, I, False); o.location = (0.03 + math.sin(t * 2.2) * 0.16, 0, 0.45 + math.sin(t * 3.14) * 0.09 - t * t * 0.13); o.rotation_euler = (0, t * 2, 1.57 * (i % 2) + 0.3)

    # Butter, on its paper, with one slice off.
    U = empty('butter', (12, 0, 0)); fat = Nodes('fat'); fat.set(Base_Color=fat.mix(fat.ramp(fat.noise(3, 3), 0.35, 0.7), (0.95, 0.62, 0.13), (0.98, 0.72, 0.24)), Roughness=0.24, Normal=fat.bump(fat.noise(5, 3), 0.25, 0.03), Coat_Weight=0.5); paper = plain('paper', (0.86, 0.84, 0.76), 0.5)
    block('pat', (0.40, 0.26, 0.20), (0.05, 0, 0.13), 0.022, fat.mat, U, 3, 0.012, 3); o = block('slice', (0.055, 0.26, 0.20), (-0.23, -0.01, 0.105), 0.016, fat.mat, U, 3, 0.012, 5); o.rotation_euler = (0, -0.42, 0.05)
    p = block('sheet', (0.72, 0.46, 0.012), (0, 0, 0.012), 0, paper, U); bpy.context.view_layer.objects.active = p; q = p.modifiers.new('s', 'SUBSURF'); q.subdivision_type = 'SIMPLE'; q.levels = q.render_levels = 4; bpy.ops.object.modifier_apply(modifier='s'); bent(p, lambda v: (v.x * (1 - 0.10 * abs(v.y)), v.y, v.z + 0.9 * max(0, abs(v.x) - 0.25) ** 1.4 + 0.9 * max(0, abs(v.y) - 0.14) ** 1.3 + 0.006 * math.sin(v.x * 31 + v.y * 17)))
    return B
