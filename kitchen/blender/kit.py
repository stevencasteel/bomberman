"""Materials and modelling helpers for the kitchen. Everything is built from numbers here, then path traced or baked."""
import bpy, bmesh, math, random
from mathutils import Vector, noise

#: 1 for stills. The baked, real-time cast uses fewer facets and lets the normal map do the rest.
LOD = 1.0
def facets(n, least=8): return max(least, int(round(n * LOD / 2)) * 2)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'
    s.view_settings.view_transform = 'AgX'
    return s

def link(o, parent=None):
    bpy.context.scene.collection.objects.link(o)
    if parent: o.parent = parent
    return o

def empty(name, at=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None); o.location = at
    return link(o, parent)

def smooth(o, angle=40):
    for p in o.data.polygons: p.use_smooth = True
    return o

def from_bm(name, bm, mat=None, parent=None, sharp=None):
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me), parent)
    if mat: me.materials.append(mat)
    return smooth(o)

def catmull(pts, n):
    """Round off a polyline: n points per span."""
    out = []; P = [Vector(p) for p in pts]; n = max(2, round(n * LOD))
    for i in range(len(P) - 1):
        a, b, c, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [P[-1]]

def lathe(name, profile, seg=96, mat=None, parent=None, dent=0.0, seed=0, close=False):
    """Spin (radius, height) points round Z. `dent` knocks it about a bit, as a life in a kitchen would."""
    bm = bmesh.new(); rings = []; seg = facets(seg, 12)
    for r, z in profile:
        if r < 1e-5: rings.append([bm.verts.new((0, 0, z))]); continue
        ring = []
        for i in range(seg):
            a = math.tau * i / seg; v = Vector((math.cos(a) * r, math.sin(a) * r, z))
            if dent:
                q = noise.noise(v * 2.6 + Vector((seed, 0, 0))) + 0.5 * noise.noise(v * 6 + Vector((0, seed, 0)))
                v.x += math.cos(a) * q * dent; v.y += math.sin(a) * q * dent
            ring.append(bm.verts.new(v))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1: continue
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1: bm.faces.new((a[0], b[j], b[i]))
            elif len(b) == 1: bm.faces.new((a[i], a[j], b[0]))
            else: bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bm(name, bm, mat, parent)

def tube(name, pts, radii, seg=24, mat=None, parent=None, caps=True):
    """A pipe of changing width along a path."""
    P = [Vector(p) for p in pts]; bm = bmesh.new(); rings = []; up = Vector((1, 0, 0)); seg = facets(seg, 6)
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        if abs(d.dot(up)) > 0.95: up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((0, 1, 0))
        n = (up - d * up.dot(d)).normalized(); b = d.cross(n); up = n
        r = radii[i] if hasattr(radii, '__len__') else radii
        rings.append([bm.verts.new(p + n * math.cos(math.tau * k / seg) * r + b * math.sin(math.tau * k / seg) * r) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg): bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    if caps: bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bm(name, bm, mat, parent)

def ball(name, r, at=(0, 0, 0), scale=(1, 1, 1), mat=None, parent=None, sub=4):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=max(1, sub - (LOD < 1)), radius=r)
    for v in bm.verts: v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
    o = from_bm(name, bm, mat, parent); o.location = at
    return o

def block(name, size, at=(0, 0, 0), bevel=0.01, mat=None, parent=None, seg=3, wobble=0.0, seed=0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    rnd = random.Random(seed)
    for v in bm.verts: v.co = Vector((v.co.x * size[0] + rnd.uniform(-1, 1) * wobble, v.co.y * size[1] + rnd.uniform(-1, 1) * wobble, v.co.z * size[2] + rnd.uniform(-1, 1) * wobble))
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, profile=0.6, affect='EDGES')
    o = from_bm(name, bm, mat, parent); o.location = at
    return o

# --- Materials ----------------------------------------------------------------------------------

class Nodes:
    """Just enough sugar to write a shader on one screen."""
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name); self.mat.use_nodes = True
        self.t = self.mat.node_tree; self.t.nodes.clear()
        self.out = self.t.nodes.new('ShaderNodeOutputMaterial'); self.b = self.t.nodes.new('ShaderNodeBsdfPrincipled')
        self.t.links.new(self.b.outputs[0], self.out.inputs[0])
        self.obj = self.add('ShaderNodeTexCoord').outputs['Object']
    def add(self, kind, **kw):
        n = self.t.nodes.new(kind)
        for k, v in kw.items(): setattr(n, k, v)
        return n
    def put(self, socket, v):
        if isinstance(v, bpy.types.NodeSocket): self.t.links.new(v, socket)
        elif isinstance(v, (tuple, list)) and len(v) == 3 and socket.type == 'RGBA': socket.default_value = (*v, 1)
        elif socket.type == 'RGBA': socket.default_value = (v, v, v, 1)
        else: socket.default_value = v
    def set(self, **kw):
        for k, v in kw.items(): self.put(self.b.inputs[k.replace('_', ' ')], v)
        return self
    def map(self, scale=(1, 1, 1), rot=(0, 0, 0), at=(0, 0, 0), src=None):
        n = self.add('ShaderNodeMapping'); self.put(n.inputs['Vector'], src or self.obj)
        n.inputs['Scale'].default_value = scale; n.inputs['Rotation'].default_value = rot; n.inputs['Location'].default_value = at
        return n.outputs[0]
    def noise(self, scale=5, detail=6, rough=0.55, dist=0.0, vec=None):
        n = self.add('ShaderNodeTexNoise'); self.put(n.inputs['Vector'], vec or self.obj)
        n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough; n.inputs['Distortion'].default_value = dist
        return n.outputs[0]
    def cells(self, scale=5, vec=None, feature='F1', out='Distance', rand=1.0):
        n = self.add('ShaderNodeTexVoronoi', feature=feature); self.put(n.inputs['Vector'], vec or self.obj); n.inputs['Scale'].default_value = scale; n.inputs['Randomness'].default_value = rand
        return n.outputs[out]
    def ramp(self, v, lo, hi, a=0.0, b=1.0):
        n = self.add('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP'); self.put(n.inputs[0], v)
        for i, x in enumerate((lo, hi, a, b)): self.put(n.inputs[i + 1], x)
        return n.outputs[0]
    def math(self, op, a, b=0.0):
        n = self.add('ShaderNodeMath', operation=op, use_clamp=False); self.put(n.inputs[0], a); self.put(n.inputs[1], b)
        return n.outputs[0]
    def mix(self, f, a, b):
        n = self.add('ShaderNodeMix', data_type='RGBA'); self.put(n.inputs[0], f); self.put(n.inputs[6], a); self.put(n.inputs[7], b)
        return n.outputs[2]
    def bump(self, h, strength=0.3, dist=0.01, prev=None):
        n = self.add('ShaderNodeBump'); n.inputs['Strength'].default_value = strength; n.inputs['Distance'].default_value = dist; self.put(n.inputs['Height'], h)
        if prev: self.put(n.inputs['Normal'], prev)
        return n.outputs[0]
    def edge(self):
        """1 on worn outer edges, 0.5 on flats, 0 in creases."""
        return self.add('ShaderNodeNewGeometry').outputs['Pointiness']
    def crease(self, dist=0.08):
        n = self.add('ShaderNodeAmbientOcclusion', samples=8); n.inputs['Distance'].default_value = dist
        return n.outputs['AO']
    def height(self):
        s = self.add('ShaderNodeSeparateXYZ'); self.put(s.inputs[0], self.obj); return s.outputs[2]

def copper(name='copper', age=0.0):
    """age 0 = polished this morning, 1 = green with the years."""
    m = Nodes(name)
    smear, fine = m.noise(3.2, 8, 0.6, 0.6), m.noise(38, 5, 0.7)
    scratch = m.noise(26, 3, 0.8, 0, m.map((1, 1, 14), (0.5, 0.35, 0)))
    warm = m.mix(m.ramp(smear, 0.3, 0.72), (0.93, 0.44, 0.23), (0.66, 0.24, 0.11))
    dirt = m.ramp(m.crease(0.1), 0.45, 0.95, 1, 0)
    soot = m.math('MULTIPLY', m.ramp(m.math('ADD', m.height(), m.math('MULTIPLY', smear, 0.16)), 0.2, 0.34, 1, 0), 0.75)
    base = m.mix(m.math('MULTIPLY', dirt, 0.8), warm, (0.10, 0.045, 0.03))
    base = m.mix(soot, base, (0.055, 0.03, 0.026))
    green = m.mix(m.ramp(m.noise(9, 7, 0.65), 0.35, 0.7), (0.13, 0.47, 0.38), (0.36, 0.74, 0.60))
    spread = m.math('ADD', m.math('MULTIPLY', smear, 0.75), m.math('ADD', m.math('MULTIPLY', dirt, 0.4), m.math('MULTIPLY', fine, 0.25)))
    patina = m.ramp(spread, 1.02 - age * 0.86, 1.16 - age * 0.72)
    hammered = m.cells(15, m.map((1, 1, 1.1)), 'SMOOTH_F1')
    n = m.bump(hammered, 0.32, 0.012); n = m.bump(scratch, 0.08, 0.004, n); n = m.bump(m.math('MULTIPLY', patina, fine), 0.5, 0.012, n)
    rough = m.math('ADD', m.ramp(smear, 0.25, 0.75, 0.2, 0.42), m.ramp(scratch, 0.5, 0.75, 0.0, 0.12))
    m.set(Base_Color=m.mix(patina, base, green), Metallic=m.math('MULTIPLY', m.math('SUBTRACT', 1.0, patina), m.math('SUBTRACT', 1.0, m.math('MULTIPLY', soot, 0.7))),
          Roughness=m.mix(patina, rough, 0.86), Normal=n)
    return m.mat

def metal(name, color, rough=0.35, pits=0.3, rust=0.0):
    m = Nodes(name); a, b = m.noise(6, 7, 0.65), m.noise(60, 4, 0.7)
    worn = m.ramp(m.edge(), 0.51, 0.56)
    base = m.mix(m.ramp(m.crease(0.06), 0.4, 0.95, 0.85, 0), color, tuple(c * 0.12 for c in color))
    base = m.mix(m.math('MULTIPLY', worn, 0.5), base, tuple(min(1, c * 1.6 + 0.08) for c in color))
    met = 1.0
    if rust:
        r = m.ramp(a, 0.62 - rust * 0.2, 0.7 - rust * 0.1); base = m.mix(r, base, m.mix(b, (0.23, 0.08, 0.03), (0.42, 0.17, 0.06))); met = m.math('SUBTRACT', 1.0, r)
    m.set(Base_Color=base, Metallic=met, Roughness=m.ramp(a, 0.3, 0.7, rough * 0.75, min(1, rough * 1.5)), Normal=m.bump(b, pits, 0.006))
    return m.mat

def enamel(name, color, chips=0.5, speck=0.0, rim=(0.05, 0.055, 0.07), stain=0.35, holes=False, holes_at=(0, 0, 0), knocked=False):
    """Glassy paint over iron: thick, slightly wavy, chipped black wherever it has been knocked."""
    m = Nodes(name)
    big, mid, small = m.noise(1.3, 5, 0.6, 0.4), m.noise(7, 7, 0.6), m.noise(30, 5, 0.7)
    # A rim gets knocked along its whole length, not just where the mesh happens to be sharp.
    edge = m.ramp(m.noise(1.9, 4, 0.65), 0.56, 0.74, 0.5, 0.585) if knocked else None
    wear = m.math('ADD', m.ramp(edge or m.edge(), 0.505, 0.57, 0, 0.62), m.math('MULTIPLY', mid, 0.52))
    chip = m.ramp(wear, 0.78 - chips * 0.18, 0.80 - chips * 0.18)
    halo = m.ramp(wear, 0.66 - chips * 0.18, 0.80 - chips * 0.18)
    base = m.mix(m.ramp(big, 0.35, 0.7, 0, 0.6), color, tuple(c * 0.72 for c in color))
    grime = m.ramp(m.crease(0.25), 0.35, 1.0, stain * 2, 0)
    base = m.mix(grime, base, (0.10, 0.055, 0.03))
    if speck:
        base = m.mix(m.ramp(m.cells(9, None, 'F1'), 0.13 * speck, 0.11 * speck), base, rim)
    base = m.mix(m.math('MULTIPLY', halo, 0.55), base, (0.32, 0.14, 0.05)); base = m.mix(chip, base, m.mix(small, rim, (0.16, 0.07, 0.035)))
    pierced = None
    if holes:
        # Punched like a steamer tray: one small hole at every cell corner, which is all the grid you get.
        sep = m.add('ShaderNodeSeparateXYZ'); m.put(sep.inputs[0], m.map(at=holes_at)); d = [m.math('PINGPONG', sep.outputs[i], 0.5) for i in (0, 1)]
        far = m.math('SQRT', m.math('ADD', m.math('MULTIPLY', d[0], d[0]), m.math('MULTIPLY', d[1], d[1])))
        flat = m.ramp(m.math('ABSOLUTE', m.height()), 0.002, 0.012, 1, 0)
        pierced = m.math('MULTIPLY', m.ramp(far, 0.026, 0.032, 1, 0), flat); lip = m.math('MULTIPLY', m.ramp(far, 0.03, 0.06, 1, 0), flat)
        base = m.mix(m.math('MULTIPLY', lip, 0.45), base, (0.16, 0.08, 0.04)); base = m.mix(pierced, base, (0.004, 0.003, 0.003))
    n = m.bump(m.noise(3.4, 2, 0.4), 0.16, 0.03); n = m.bump(m.math('SUBTRACT', 1.0, chip), 0.9, 0.012, n); n = m.bump(m.math('MULTIPLY', chip, small), 0.6, 0.01, n)
    dull = m.math('MAXIMUM', chip, pierced) if pierced else chip
    m.set(Base_Color=base, Roughness=m.mix(dull, m.ramp(mid, 0.3, 0.7, 0.16, 0.36), 0.8), Normal=n, Coat_Weight=m.math('MULTIPLY', m.math('SUBTRACT', 1.0, dull), 0.7), Coat_Roughness=0.1)
    return m.mat

def wood(name, dark, light, scale=1.0, gloss=0.5, axis=0, boards=0.0):
    m = Nodes(name); s = [9 * scale] * 3; s[axis] = 0.55 * scale
    vec = m.map(tuple(s)); grain = m.noise(1.4, 9, 0.62, 1.1, vec); ring = m.noise(7, 4, 0.7, 0.2, vec); stain = m.noise(0.6 * scale, 5, 0.6, 0.5)
    base = m.mix(m.ramp(grain, 0.3, 0.72), dark, light); base = m.mix(m.ramp(ring, 0.55, 0.8, 0, 0.5), base, tuple(c * 0.35 for c in dark)); base = m.mix(m.ramp(stain, 0.45, 0.75, 0, 0.55), base, tuple(c * 0.5 for c in dark)); h = m.bump(ring, 0.25, 0.01, m.bump(grain, 0.35, 0.02))
    if boards:
        sep = m.add('ShaderNodeSeparateXYZ'); m.put(sep.inputs[0], m.obj); y = m.math('DIVIDE', m.math('ADD', sep.outputs[1], m.math('MULTIPLY', m.noise(0.4, 2), 0.05)), boards)
        gap = m.ramp(m.math('PINGPONG', y, 0.5), 0.006, 0.016, 1, 0); tone = m.add('ShaderNodeTexWhiteNoise', noise_dimensions='1D'); m.put(tone.inputs['W'], m.math('ROUND', y))
        base = m.mix(m.math('MULTIPLY', tone.outputs[0], 0.45), base, tuple(c * 0.55 for c in dark)); base = m.mix(gap, base, (0.004, 0.002, 0.002)); h = m.bump(m.math('SUBTRACT', 1.0, gap), 0.8, 0.05, h)
    m.set(Base_Color=base, Roughness=m.ramp(stain, 0.3, 0.7, gloss, min(1, gloss + 0.3)), Normal=h)
    return m.mat

def plain(name, color, rough=0.4, metallic=0.0, emit=0.0, **kw):
    m = Nodes(name); m.set(Base_Color=color, Roughness=rough, Metallic=metallic, **kw)
    if emit: m.set(Emission_Color=color, Emission_Strength=emit)
    return m.mat
