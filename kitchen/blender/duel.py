"""The two who fight over the stacked trays, cut into parts the game can move, and the trays themselves.
  python bake.py hero|rival <out dir> 2048        the cast
  python duel.py <out dir> <width> <samples>      the set
Eyes, lids and the kettle's mouth are made in the game, because they never keep still; here they are only empties."""
import sys, os, math, json, time
sys.path.insert(0, os.path.dirname(__file__))
from kit import *; import sketch as K
from mathutils import Vector

#: Things that sit too close together for clean baking: (object, rotation, location) to go back to afterwards.
APART = []
def apart(o, turn=None, at=None):
    APART.append((o, o.rotation_euler.copy(), o.location.copy()))
    if turn: o.rotation_euler = turn
    if at: o.location = at

def beaten():
    """Copper that somebody hammered out by hand and has been polishing, not very well, ever since."""
    m = Nodes('beaten'); big, mid, fine = m.noise(1.7, 6, 0.62, 0.8), m.noise(5.5, 7, 0.66), m.noise(34, 5, 0.75); scratch = m.noise(18, 3, 0.8, 0, m.map((1, 1, 13), (0.6, 0.4, 0))); hammer = m.cells(7.5, None, 'SMOOTH_F1')
    base = m.mix(m.ramp(big, 0.34, 0.66), (0.90, 0.40, 0.19), (0.48, 0.17, 0.075)); base = m.mix(m.ramp(mid, 0.48, 0.70, 0, 0.75), base, (0.17, 0.060, 0.030)); base = m.mix(m.ramp(scratch, 0.60, 0.70, 0, 0.55), base, (1.0, 0.62, 0.38)); base = m.mix(m.ramp(hammer, 0.02, 0.16, 0.30, 0), base, (1.0, 0.58, 0.32))
    dirt = m.ramp(m.crease(0.14), 0.35, 0.95, 1, 0); base = m.mix(m.math('MULTIPLY', dirt, 0.85), base, (0.055, 0.026, 0.018)); green = m.ramp(m.math('ADD', m.math('MULTIPLY', dirt, 0.55), m.math('MULTIPLY', mid, 0.75)), 0.60, 0.78, 0, 0.85); base = m.mix(green, base, m.mix(fine, (0.08, 0.26, 0.21), (0.24, 0.50, 0.40)))
    worn = m.ramp(m.edge(), 0.51, 0.57, 0, 0.6); base = m.mix(worn, base, (1.0, 0.60, 0.34)); n = m.bump(hammer, 0.85, 0.030); n = m.bump(m.noise(3.2, 2, 0.4), 0.5, 0.05, n); n = m.bump(scratch, 0.16, 0.006, n); n = m.bump(fine, 0.18, 0.006, n)
    m.set(Base_Color=base, Metallic=m.math('SUBTRACT', 1.0, m.math('MULTIPLY', green, 0.85)), Roughness=m.math('ADD', m.ramp(mid, 0.35, 0.7, 0.20, 0.48), m.math('MULTIPLY', green, 0.35)), Normal=n); return m.mat

def hero():
    root = empty('hero'); C = beaten(); blue = enamel('blue', (0.012, 0.065, 0.42), 0.12, 0, (0.40, 0.17, 0.08), stain=0.3); boot = metal('boot', (0.028, 0.026, 0.028), 0.42, 0.5); brass = metal('brass', (0.80, 0.50, 0.17), 0.3, 0.3); dark = plain('inside', (0.012, 0.006, 0.004), 0.9); iron = metal('iron', (0.045, 0.043, 0.045), 0.5, 0.5)
    body = empty('body', (0, 0, 0), root); K.spun('pot', K.PEAR, C, body, 150, 0.018)
    base = Vector((0, -0.50, 0.66)); rel = lambda P: [tuple(Vector(p) - base) for p in P]; S = empty('snoot', tuple(base), body); K.nose(rel(K.SNOOT), S, C, 0.30, 0.135, 0.12)
    for o in S.children:
        if o.name.startswith('lip'): o.data.materials.clear(); o.data.materials.append(brass)
    B = empty('burst', tuple(base), body); sp = K.curve(rel([(0, -0.52, 0.66), (0, -0.90, 0.60), (0, -1.12, 0.76)]), 10); n = len(sp); tube('stump', sp, [0.30 - 0.11 * i / (n - 1) for i in range(n)], 40, C, B); d = (sp[-1] - sp[-4]).normalized(); hold = empty('hold', tuple(sp[-1]), B); hold.rotation_mode = 'QUATERNION'; hold.rotation_quaternion = d.to_track_quat('Z', 'Y'); ball('hole', 0.17, (0, 0, 0), (1, 1, 0.12), dark, hold)
    for i in range(7):
        a = math.tau * i / 7; bm = bmesh.new(); R = []
        for j in range(11): t = j / 10; r, h, w = 0.185 + 0.40 * t ** 1.5, 0.34 * math.sin(t * 2.5) * (1 + 0.25 * math.sin(i * 2.3)), 0.088 * (1 - t ** 3) + 0.004; R.append([bm.verts.new((math.cos(a) * r - math.sin(a) * w * q, math.sin(a) * r + math.cos(a) * w * q, h)) for q in (-1, 0, 1)])
        for x, y in zip(R, R[1:]):
            for q in (0, 1): bm.faces.new((x[q], x[q + 1], y[q + 1], y[q]))
        o = from_bm('petal', bm, C, hold); m = o.modifiers.new('t', 'SOLIDIFY'); m.thickness = 0.03
    apart(B, at=(4, 0, 0))
    L = K.topper(body, (0, 0.06, 1.11), 0.37, C, blue); apart(L, at=(0, 0, 3))
    tube('collar', [(math.cos(a) * 0.075, math.sin(a) * 0.075, 0.245) for a in [math.tau * i / 24 for i in range(25)]], 0.028, 10, brass, L, False)
    H = empty('bail', (0, 0.16, 0.86), body); w, h = 0.60, 0.74; A = K.curve([(-w, 0, 0), (-w * 1.12, 0, h * 0.40), (-w * 0.80, 0, h * 0.86), (-w * 0.35, 0, h * 1.03), (w * 0.35, 0, h * 1.03), (w * 0.80, 0, h * 0.86), (w * 1.12, 0, h * 0.40), (w, 0, 0)], 10); tube('wire', A, 0.046, 16, iron, H); g = [p for p in A if abs(p.x) < w * 0.66]; k = len(g); tube('grip', g, [0.085 + 0.07 * math.sin(math.pi * i / (k - 1)) ** 0.5 for i in range(k)], 26, blue, H); apart(H, turn=(-0.2, 0, 0))
    for s in (-1, 1): ball('hinge', 0.095, (s * 0.585, 0.16, 0.86), (0.6, 1, 1), brass, body)
    for s, q in ((-1, 'L'), (1, 'R')):
        empty('eye' + q, (s * 0.255, -0.44, 1.00), body); b = empty('boot' + q, (s * 0.34, -0.06, 0.0), root); ball('toe', 0.175, (0, -0.06, 0.12), (1.0, 1.35, 0.80), boot, b); ball('heel', 0.125, (0, 0.12, 0.10), (1, 1, 0.92), boot, b)
    return root

def alu():
    """Cast aluminium that has made a great deal of coffee."""
    m = Nodes('alu'); a, b = m.noise(5, 7, 0.65), m.noise(50, 4, 0.7); worn = m.ramp(m.edge(), 0.51, 0.57); base = m.mix(m.ramp(m.crease(0.10), 0.35, 0.95, 0.9, 0), (0.66, 0.66, 0.68), (0.09, 0.06, 0.045)); base = m.mix(m.ramp(a, 0.35, 0.75, 0, 0.55), base, (0.40, 0.38, 0.36)); base = m.mix(m.math('MULTIPLY', worn, 0.7), base, (0.95, 0.94, 0.92))
    ring = m.math('MULTIPLY', m.ramp(m.math('ABSOLUTE', m.math('SUBTRACT', m.noise(2.6, 2, 0.4), 0.5)), 0.004, 0.012, 1, 0), m.ramp(m.noise(1.4, 2), 0.5, 0.62)); base = m.mix(m.math('MULTIPLY', ring, 0.75), base, (0.24, 0.11, 0.035)); scratch = m.noise(26, 3, 0.8, 0, m.map((1, 1, 14), (0.5, 0.35, 0)))
    m.set(Base_Color=base, Metallic=m.math('SUBTRACT', 1.0, m.math('MULTIPLY', ring, 0.5)), Roughness=m.ramp(a, 0.3, 0.7, 0.22, 0.42), Normal=m.bump(scratch, 0.12, 0.005, m.bump(b, 0.25, 0.006, m.bump(m.noise(4, 2), 0.35, 0.03)))); return m.mat

def rival():
    root = empty('rival'); A, G, steel, brew = alu(), enamel('bakelite', (0.012, 0.010, 0.010), 0.45, 0, (0.30, 0.20, 0.11), stain=0.2), metal('collar', (0.45, 0.45, 0.48), 0.25, 0.2), plain('brew', (0.030, 0.009, 0.003), 0.05)
    foot = empty('foot', (0, 0, 0), root); K.oct_('base', [(0, 0), (0.42, 0), (0.46, 0.05), (0.29, 0.46), (0.24, 0.50), (0, 0.50)], A, foot, 8, 0.03)
    neck = empty('neck', (0, 0, 0.50), root); tube('screw', [(0, 0, -0.04), (0, 0, 0.18)], 0.205, 40, steel, neck); K.rings(neck, 0.215, 0.0, 0.16, 3, steel)
    U = empty('upper', (0, 0, 0.66), root); z = 0.66; K.oct_('jug', [(0, 0), (0.26, 0), (0.33, 0.06), (0.68, 0.60), (0.70, 0.72), (0.63, 0.725), (0.60, 0.58), (0, 0.54)], A, U, 8, 0.03); lathe('coffee', [(0, 0.64), (0.62, 0.64)], 48, brew, U)
    v = lambda x, y, zz: (x, y, zz - z); K.solid('jaw', [v(-0.24, -0.52, 1.36), v(0.24, -0.52, 1.36), v(0, -0.40, 0.92), v(-0.03, -1.40, 1.44), v(0.03, -1.40, 1.44), v(0, -1.34, 1.36), v(-0.17, -0.95, 1.40), v(0.17, -0.95, 1.40)], A, U, 0.03)
    K.bar('arm', [v(0, 0.60, 1.26), v(0, 0.98, 1.44), v(0, 1.36, 1.22), v(0, 1.04, 0.98), v(0, 1.40, 0.66)], [0.11, 0.13, 0.145, 0.125, 0.09], G, U)
    L = empty('lid', (0, 0.64, 0.75), U); D = -0.64; sh = lambda o: setattr(o, 'location', (0, D, 0)); sh(K.oct_('cap', [(0, 0), (0.70, 0), (0.72, 0.08), (0.56, 0.26), (0.24, 0.40), (0, 0.42)], A, L, 8, 0.03)); sh(K.solid('bill', [(-0.27, -0.50, 0.0), (0.27, -0.50, 0.0), (-0.24, -0.50, 0.20), (0.24, -0.50, 0.20), (-0.17, -1.05, 0.02), (0.17, -1.05, 0.02), (0, -1.05, 0.19), (-0.03, -1.62, -0.02), (0.03, -1.62, -0.02), (0, -1.60, 0.06), (0, -1.66, -0.12)], A, L, 0.03))
    T = empty('quiff', (0, 0.12 + D, 0.38), L); T.rotation_euler = (-0.55, 0.12, 0); K.oct_('knob', [(0, 0), (0.09, 0.02), (0.07, 0.12), (0.17, 0.24), (0.20, 0.42), (0.07, 0.62), (0, 0.64)], G, T, 8, 0.02)
    for s, q in ((-1, 'L'), (1, 'R')): empty('eye' + q, (s * 0.235, -0.44 + D, 0.37), L)
    apart(L, turn=(-1.3, 0, 0)); return root

# --- The set ------------------------------------------------------------------------------------------

#: One letter a cell. u upper tray, l lower, r ramp, m a mould standing on the tray (M on the upper one).
MAP = [' uuuuuuuuu ',
       ' uuuuMuuuu ',
       ' uuuuuuuuu ',
       '  r     r  ',
       'llrlllllrll',
       'lllllllllll',
       'lllmlllmlll',
       'lllllllllll']
HIGH, TOP, FOOT = 1.10, 2.70, 4.50
if __name__ == '__main__':
    import room, shot, numpy as np, OpenEXR; from PIL import Image
    out, width, spp = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); ASPECT, OVER = 1.6, 1.30; os.makedirs(out, exist_ok=True); s = reset(); t0 = time.time()
    centre = (5.0, 3.5); only = lambda keep: [''.join('.' if c in keep else ' ' for c in r) for r in MAP]
    up, low, whole = room.Plan(only('uM'), centre), room.Plan([r if y != 3 else ' ' * 11 for y, r in enumerate(only('lrm'))], centre), room.Plan(['...........'] * 8, centre); X = lambda c: c - centre[0]; Y = lambda r: centre[1] - r
    holes = ((centre[0] + 0.5) % 1, (centre[1] + 0.5) % 1, 0)
    a = room.tray(low, enamel('mint', (0.36, 0.56, 0.50), 0.34, 0, stain=0.42, holes=True, holes_at=holes), enamel('minttrim', (0.80, 0.72, 0.55), 0.62, 0, stain=0.3, knocked=True))
    b = room.tray(up, enamel('cream', (0.80, 0.70, 0.52), 0.34, 0, stain=0.42, holes=True, holes_at=holes), enamel('navytrim', (0.030, 0.065, 0.19), 0.62, 0, stain=0.3, knocked=True)); b.location.z = HIGH
    for v in b.data.vertices:
        # The rim dips like a pouring lip where a ramp leaves.
        if v.co.y < Y(2.5) + 0.2 and v.co.z > 0:
            d = min(abs(v.co.x - X(c)) for c in (2, 8)); k = min(1, max(0, (d - 0.50) / 0.34)); v.co.z *= k * k * (3 - 2 * k)
    beech = wood('beech', (0.40, 0.20, 0.08), (0.78, 0.52, 0.27), 1.6, 0.34, axis=1); solid_ = [a, b]; next(n for n in beech.node_tree.nodes if n.type == 'MAPPING').inputs['Scale'].default_value = (15, 0.9, 0.9)
    for c in (2, 8):
        # The handle of a very big wooden spoon, with its edges turned up.
        bm = bmesh.new(); R = []; P = [(2.30, HIGH + 0.012), (2.55, HIGH + 0.016), (2.70, HIGH + 0.014)] + [(TOP + (FOOT - TOP) * i / 16, HIGH * (1 - i / 16) + 0.03) for i in range(1, 16)] + [(4.50, 0.028), (4.68, 0.016), (4.80, 0.012)]
        for i, (y, z) in enumerate(P):
            t = i / (len(P) - 1); e = min(1, min(t, 1 - t) * 9 + 0.15) ** 0.5; w = (0.47 + 0.03 * math.cos(t * math.tau)) * e; lip = 0.10 * min(1, max(0, math.sin(math.pi * t)) * 2.2)
            R.append([bm.verts.new((X(c) + q * w, Y(y), z + lip * max(0, (abs(q) - 0.80) / 0.20) ** 1.6)) for q in [-1, -0.97, -0.92, -0.86, -0.8, -0.5, 0, 0.5, 0.8, 0.86, 0.92, 0.97, 1]])
        for p, q in zip(R, R[1:]):
            for i in range(len(p) - 1): bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o = from_bm('ramp', bm, beech); m = o.modifiers.new('t', 'SOLIDIFY'); m.thickness = 0.03; m.offset = 0; solid_.append(o)
    tinned = metal('mould', (0.72, 0.70, 0.66), 0.18, 0.35)
    for y, r in enumerate(MAP):
        for x, ch in enumerate(r):
            if ch not in 'mM': continue
            bm = bmesh.new(); rings = []; n = 120
            for q, z, f in ((0.47, 0.0, 0), (0.48, 0.03, 0), (0.455, 0.05, 0), (0.435, 0.07, 0.03), (0.40, 0.30, 0.045), (0.33, 0.47, 0.045), (0.255, 0.50, 0.03), (0.24, 0.52, 0.02), (0.225, 0.66, 0.025), (0.17, 0.73, 0.02), (0.08, 0.755, 0), (0.0, 0.74, 0)): rings.append([bm.verts.new((0, 0, z))] if q == 0 else [bm.verts.new((math.cos(math.tau * i / n) * (q + f * (abs(math.cos(math.tau * i / n * 5)) * 2 - 1)), math.sin(math.tau * i / n) * (q + f * (abs(math.cos(math.tau * i / n * 5)) * 2 - 1)), z)) for i in range(n)])
            for p, q in zip(rings, rings[1:]):
                for i in range(n): bm.faces.new((p[i], p[(i + 1) % n], q[0]) if len(q) == 1 else (p[i], p[(i + 1) % n], q[(i + 1) % n], q[i]))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o = from_bm('mould', bm, tinned); o.location = (X(x), Y(y), HIGH if ch == 'M' else 0); o.rotation_euler[2] = x * 0.7; solid_.append(o)
    prior = set(s.objects); K.book((8.3, 2.7, HIGH), (0.0, Y(1) + 0.02, -0.045), (0.30, 0.035, 0.03), 0, None, (0.80, 0.62, 0.30)); solid_ += [o for o in s.objects if o not in prior and o.type == 'MESH']
    room.table(whole, 1); room.props(whole, 6); shot.mood(whole); shot.world(shot.HDR + 'workshop.exr', 0.06, 0.6); tilt, need = math.radians(47), 8.5
    FOV = shot.FOV; dist = need / 2 / math.tan(FOV / 2); to = Vector((0, 0.18, 0.45)); at = to + Vector((0, -math.cos(tilt), math.sin(tilt))) * dist; cam = shot.camera(at, to, 50, 1.0); cam.data.sensor_fit = 'VERTICAL'; fov = 2 * math.atan(math.tan(FOV / 2) * OVER); cam.data.angle_y = fov; cam.data.dof.aperture_fstop = 0.30 * 24 / dist * (cam.data.lens / 100)
    s.render.resolution_x, s.render.resolution_y = width, round(width / ASPECT); s.cycles.samples = spp; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPENIMAGEDENOISE'; s.cycles.max_bounces = 6; s.cycles.adaptive_threshold = 0.03; s.cycles.sample_clamp_indirect = 4; s.render.image_settings.file_format = 'OPEN_EXR'; s.render.image_settings.color_depth = '16'; exr = os.path.join(os.environ.get('TMP_DIR', '/tmp'), 'trays.exr')
    def shoot(path): s.render.filepath = path; bpy.ops.render.render(write_still=True); ch = OpenEXR.File(path, separate_channels=True).channels(); return np.stack([ch[c].pixels for c in 'RGB'], -1).astype(np.float32)
    LIT, GAMMA = 4.0, 2.6; im = lambda q: Image.fromarray((q * 255 + 0.5).astype(np.uint8)); im(np.clip(shoot(exr) / LIT, 0, 1) ** (1 / GAMMA)).save(os.path.join(out, 'set.webp'), quality=90, method=6)
    lamp, moon = bpy.data.objects['pendant'], bpy.data.objects['moon']
    json.dump({'at': list(at), 'to': list(to), 'fov': math.degrees(fov), 'aspect': ASPECT, 'need': need, 'top': LIT, 'gamma': GAMMA, 'lamp': list(lamp.location), 'moon': list(moon.location.normalized()), 'map': MAP, 'high': HIGH, 'ramp': [TOP, FOOT], 'cx': centre[0], 'cy': centre[1]}, open(os.path.join(out, 'set.json'), 'w'))
    if '--draft' in sys.argv: print('draft', round(time.time() - t0)); sys.exit()
    c = bpy.data.cameras.new('pano'); c.type = 'PANO'; c.panorama_type = 'EQUIRECTANGULAR'; o = link(bpy.data.objects.new('pano', c)); o.location = (0, -1.5, 0.7); o.rotation_euler = (math.pi / 2, 0, math.pi); s.camera = o; s.render.resolution_x, s.render.resolution_y = 512, 256; s.cycles.samples = 96; s.render.image_settings.media_type = 'IMAGE'; s.render.image_settings.file_format = 'HDR'; s.render.filepath = os.path.join(out, 'sky.hdr'); bpy.ops.render.render(write_still=True)
    for m in [m for m in bpy.data.materials if m.use_nodes]:
        n = m.node_tree; q = next((x for x in n.nodes if x.type == 'BSDF_PRINCIPLED'), None); o = next((x for x in n.nodes if x.type == 'OUTPUT_MATERIAL'), None)
        if not q: continue
        e = n.nodes.new('ShaderNodeEmission'); i = q.inputs['Base Color']; e.inputs[0].default_value = i.default_value
        if i.is_linked: n.links.new(i.links[0].from_socket, e.inputs[0])
        n.links.new(e.outputs[0], o.inputs[0])
    s.camera = cam; s.render.resolution_x, s.render.resolution_y = width // 2, round(width / ASPECT) // 2; s.cycles.samples = 12; s.render.image_settings.file_format = 'OPEN_EXR'; im(np.clip(shoot(exr), 0, 1) ** (1 / 2.2)).save(os.path.join(out, 'set-paint.webp'), quality=82, method=6)
    for o in solid_: o.data.materials.clear()
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in solid_]; bpy.context.view_layer.objects.active = a; bpy.ops.object.convert(target='MESH'); bpy.ops.object.join(); d = a.modifiers.new('d', 'DECIMATE'); d.ratio = 0.35
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'set.glb'), export_format='GLB', use_selection=True, export_apply=True, export_materials='NONE', export_texcoords=False, export_animations=False); print('set', round(time.time() - t0), 's', {f: os.path.getsize(os.path.join(out, f)) // 1024 for f in os.listdir(out)})
