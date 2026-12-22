"""Coloured block-outs for the image models: python blockout.py <outDir> [ids...]   SCALE=1 SPP=48 HDR=<folder>/"""
import sys, os, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shot import *; from sketch import *
from PIL import Image
from bpy_extras.object_utils import world_to_camera_view
import room
from shapely.geometry import box as Box, Point as Pt
SHOTS, SCALE, SPP = {}, float(os.environ.get('SCALE', 1)), int(os.environ.get('SPP', 48))
def shot_(name, w=1536, h=1536):
    def keep(f): SHOTS[name] = (f, w, h); return f
    return keep
def studio(to=(0, 0, 0.6), size=2.5, turn=0.62, up=0.30, lens=85, k=1.0):
    """Even light on nothing, for one object. turn is how far the camera walks round to its left."""
    world(HDR + 'studio.exr', 0.55 * k, 0.4); d = size * lens / 36 * 1.02; to = Vector(to); at = to + Vector((-math.sin(turn) * math.cos(up), -math.cos(turn) * math.cos(up), math.sin(up))) * d
    c = camera(at, to, lens); c.data.sensor_fit = 'HORIZONTAL'; r = Vector((math.cos(turn), -math.sin(turn), 0)); f = (to - at).normalized()
    lamp('AREA', to + r * -3 - f * 3 + Vector((0, 0, 4)), to, (1.0, 0.93, 0.84), 330 * k, 2.4); lamp('AREA', to + r * 4 + f * 2 + Vector((0, 0, 2)), to, (0.75, 0.85, 1.0), 190 * k, 2.0); bpy.context.scene.render.film_transparent = True

def fit(margin=0.035):
    """Slide and zoom, without moving the camera, until everything just fills the frame."""
    s, c = bpy.context.scene, bpy.context.scene.camera; bpy.context.view_layer.update(); g = bpy.context.evaluated_depsgraph_get(); X, Y = [], []
    for o in s.objects:
        if o.type != 'MESH' or o.name.startswith('blind'): continue
        m = o.evaluated_get(g).to_mesh(); n = len(m.vertices); st = max(1, n // 1500)
        for i in range(0, n, st): p = world_to_camera_view(s, c, o.matrix_world @ m.vertices[i].co); X.append(p.x); Y.append(p.y)
    asp = s.render.resolution_y / s.render.resolution_x; w, h = max(X) - min(X), (max(Y) - min(Y)); k = max(w, h) / (1 - 2 * margin); cx, cy = (max(X) + min(X)) / 2 - 0.5, (max(Y) + min(Y)) / 2 - 0.5
    c.data.lens /= k; c.data.shift_x = cx / k; c.data.shift_y = cy / k * asp

# Trunk shapes and moods that several pictures share.
UP = [(0, -0.50, 0.30), (0, -0.88, 0.24), (0, -1.10, 0.52), (0, -1.06, 1.00), (0, -1.14, 1.50), (0, -1.06, 1.92)]
DOWN = [(0, -0.50, 0.30), (0, -0.90, 0.34), (0, -1.18, 0.32), (0, -1.36, 0.12), (0, -1.40, -0.12)]
JOY = dict(look=(0.05, 0.55), lids=0.10, cross=-0.35, pupil=0.72)
SLY = dict(look=(0.62, 0.05), lids=0.46, cross=0.0, pupil=0.50)
FEAR = dict(look=(0.0, -0.45), lids=0.0, cross=0.0, pupil=0.27)

@shot_('H1')
def _(): trunk(); studio((0, -0.36, 0.80), 2.75, 0.72, 0.20)
@shot_('H2')
def _(): trunk([(0, -0.50, 0.30), (0, -0.90, 0.14), (0, -1.16, 0.32), (0, -1.12, 0.66), (0, -1.26, 0.92), (0, -1.50, 0.98)], style='ears', look=(-0.15, 0.30), lids=0.12, cross=-0.25, lean=(0.0, 0.10), tilt=(0.0, -0.30)); studio((0, -0.36, 0.80), 2.75, 0.48, 0.18)
@shot_('H3')
def _(): trunk([(0, -0.34, 0.34), (0, -0.86, 0.22), (0, -1.36, 0.36), (0, -1.56, 0.82), (0, -1.34, 1.20), (0, -1.02, 1.14)], style='nose', look=(0.35, 0.05), lids=0.34, cross=-0.05, lean=(-0.10, 0.0), sway=0.6); studio((0, -0.36, 0.80), 2.75, 0.86, 0.16)
@shot_('M1', 1254, 1536)
def _(): duke((-0.06, 0)); studio((0, -0.02, 1.02), 2.45, 0.70, 0.08)
@shot_('M2')
def _(): tyrant(); studio((0, -0.1, 0.86), 2.95, 0.50, 0.14)
@shot_('M3', 1254, 1536)
def _(): vulture(); studio((0.05, -0.1, 1.17), 2.62, 0.95, 0.10)
@shot_('E1')
def _(): twist(); studio((0.08, 0, 0.5), 1.62, 0.32, 0.08)
@shot_('E2')
def _(): sand(); studio((0.30, 0, 0.72), 2.05, 0.18, 0.12)
@shot_('E3')
def _(): corkscrew(); studio((0, 0, 1.08), 2.45, 0.22, 0.10)
@shot_('T1')
def _(): shakers(); studio((0, 0, 0.8), 2.4, 0.0, 0.12)
@shot_('T2')
def _(): teacup(); studio((0, 0, 0.8), 2.4, 0.30, 0.22)
@shot_('T3')
def _(): nervous(); studio((0, 0, 0.6), 2.0, 0.28, 0.10)
@shot_('C1')
def _(): cooker((0.10, -0.42), 0.26, 0.14, 1.0); studio((0, 0, -2.0), 17, 0.30, 0.16); bpy.data.objects
@shot_('T4', 1672, 941)
def _():
    """The crockery dozes until a fuse is lit. Then every eye on the table is on it."""
    night(9.0, 4.9); A = tray(soft(9.0, 4.9), CREAM, NAVY); on(A, teaball((0, 0, 0)), 0.55, -0.55, 0.5, 1.0); pool([(0.25, -0.62), (-0.7, -0.95), (-1.7, -0.55), (-2.35, -0.05)], 0.16, water(), A, 0.012, 0.05, 4)
    on(A, shakers(((0.0, 0.10), 0, 0, 0.36), ((0.05, 0.05), 0.0, 0, 0.36)), 0.35, 1.45, 0.05, 0.86); on(A, teacup(0.0, (-0.55, 0.12)), 2.75, 0.75, -0.55, 0.82); on(A, nervous(), -1.55, 1.35, 0.35, 0.86); on(A, trunk(look=(-0.34, -0.12), lids=0.0, pupil=0.32, tilt=(-0.30, 0.10), lid=(0, 0.05, 0.10)), -3.15, -0.35, 1.15, 0.86); on(A, twist((0.05, 0.1), look=(-0.6, 0.0)), 2.9, -1.25, -1.0, 0.74)
    for i in range(3): puff((0.72 + 0.05 * i, -0.40, 0.95 + 0.17 * i), 0.09 + 0.03 * i, 1.0, None, i)
    look((0.0, 0.10, 0.55), 15.6, 38)
@shot_('S3')
def _():
    swatch(plain('wool', (0.62, 0.61, 0.58), 1.0)); rnd = random.Random(3)
    for i in range(70): puff((rnd.uniform(-1.3, 1.3), rnd.uniform(-1.3, 1.3), 0.0), rnd.uniform(0.18, 0.34), 1.0, None, i)
def swatch(m): block('swatch', (6, 6, 0.1), (0, 0, -0.05), 0, m); world(HDR + 'studio.exr', 0.45, 0.4); c = camera((0, 0, 8), (0, 0, 0), 50); c.data.type = 'ORTHO'; c.data.ortho_scale = 2.4; lamp('SUN', (-6, 5, 6), (0, 0, 0), (1, 1, 1), 1.1, 1.2)
@shot_('P1')
def _(): teaball((-0.72, 0, 0)); o = pod((0.98, 0.0, 0), 1.18); o.rotation_euler = (0.42, 0.10, 0); studio((0.16, 0, 0.50), 2.5, 0.12, 0.30)
@shot_('P2')
def _():
    for x, y, z, t in ((-1.62, 0, 0, 0.1), (-1.08, 0.05, 0, -0.12), (-1.36, 0, 0.5, 0.35), (-1.30, 0.55, 0, 0.0)): sugar((x, y, z), 0.5, t, seed=int(x * 9))
    for i, (x, t) in enumerate(((0, 0.1), (0.04, -0.14), (-0.03, 0.05), (0.02, 0.4))): biscuit((x, 0, i * 0.22), t)
    jam((1.35, 0, 0), 1.12); studio((-0.05, 0, 0.46), 3.75, 0.10, 0.34)
@shot_('P3', 1672, 941)
def _():
    for i, (sz, c, t, b) in enumerate((((2.6, 1.9, 0.42), (0.35, 0.03, 0.025), 0.06, (0.8, 0.68, 0.44)), ((2.3, 1.7, 0.30), (0.05, 0.17, 0.13), -0.10, (0.75, 0.55, 0.2)), ((2.45, 1.75, 0.36), (0.55, 0.33, 0.06), 0.03, (0.12, 0.05, 0.03)))): book(sz, (-3.1, 0, (0, 0.42, 0.72)[i]), c, t, band=b)
    tin((0, 0, 0), 1.2, 1.15); stand((3.0, 0, 0), 1.35, 1.12); studio((-0.05, 0, 0.45), 8.9, 0.06, 0.26)

# --- Tables ---------------------------------------------------------------------------------------

class Slab:
    """Stands in for a room's plan: just a shape."""
    rows, grate = [], None
    def __init__(self, floor): self.floor = floor; x0, y0, x1, y1 = floor.bounds; self.w, self.h = x1 - x0, y1 - y0
    def rings(self): return room.polys(self.floor)
def soft(w, h, r=0.4): return Box(-w / 2, -h / 2, w / 2, h / 2).buffer(-r, quad_segs=14).buffer(r, quad_segs=14)
def tray(shape, color, trim, at=(0, 0, 0), turn=0.0, speck=0.0):
    e = empty('tray', at); e.rotation_euler[2] = turn; o = room.tray(Slab(shape), enamel('tray', color, 0.3, speck, stain=0.3), enamel('trim', trim, 0.5, 0, stain=0.3, knocked=True)); o.parent = e; return e
def on(e, o, x, y, turn=0.0, k=0.62, z=0.0): o.parent = e; o.location = (x, y, z); o.rotation_euler[2] = turn; o.scale = (k, k, k); return o
CREAM, TEAL, NAVY, SAND = (0.80, 0.70, 0.52), (0.06, 0.30, 0.32), (0.035, 0.07, 0.17), (0.74, 0.64, 0.46)
def look(to, dist, tilt, fov=24, turn=0.0, blur=0.0):
    to = Vector(to); t, y = math.radians(tilt), math.radians(turn); at = to + Vector((-math.sin(y) * math.cos(t), -math.cos(y) * math.cos(t), math.sin(t))) * dist; c = camera(at, to, 50, 1.0 if blur else 0); c.data.sensor_fit = 'VERTICAL'; c.data.angle_y = math.radians(fov)
    if blur: c.data.dof.aperture_fstop = blur
def night(w, h):
    p = Slab(soft(w, h)); room.table(p); room.props(p); mood(p); world(HDR + 'workshop.exr', 0.07, 0.6)
def pile(x, y, turn=0.0, k=1.0, n=3):
    z = 0
    for i, (sz, c, t, b) in enumerate((((4.2, 2.9, 0.50), (0.33, 0.03, 0.025), 0.05, (0.8, 0.68, 0.44)), ((3.7, 2.6, 0.32), (0.05, 0.17, 0.13), -0.08, (0.75, 0.55, 0.2)), ((3.9, 2.7, 0.40), (0.55, 0.33, 0.06), 0.04, (0.12, 0.05, 0.03)))[:n]): book((sz[0] * k, sz[1] * k, sz[2]), (x, y, z - 0.04), c, turn + t, band=b); z += sz[2]
    return z

@shot_('G1', 1672, 941)
def _():
    night(12.6, 7.4); W = water(); A = tray(soft(8.6, 4.2), CREAM, NAVY, (-1.6, -2.0, 0)); z = pile(3.9, 1.6); B = tray(soft(5.6, 3.6), TEAL, SAND, (3.8, 1.6, z), 0.0, 1.0); tin((-3.0, 2.9, 0), 1.75, 1.95); C = tray(Pt(0, 0).buffer(1.85, quad_segs=48), (0.62, 0.10, 0.045), CREAM, (-3.0, 2.9, 1.97))
    spoon((-1.0, -0.7, 0.10), (2.0, 1.7, z + 0.42)); k = empty('knife', (-1.45, 2.75, 2.42)); k.rotation_mode = 'QUATERNION'; k.rotation_quaternion = (Vector((1.75, 2.3, z + 0.44)) - Vector((-1.45, 2.75, 2.42))).to_track_quat('X', 'Z'); block('blade', (2.5, 0.46, 0.05), (1.3, 0, 0), 0.024, bright('steel', (0.7, 0.71, 0.74), 0.25), k); block('haft', (1.1, 0.36, 0.2), (2.9, 0, 0), 0.08, plain('ivory', (0.75, 0.66, 0.48), 0.3), k)
    on(A, teaball((0, 0, 0)), -3.1, 0.6, 0.6, 0.95); pool([(-2.8, 0.5), (-1.9, 0.75), (-1.0, 0.15), (-1.5, -0.9), (-0.4, -1.25), (0.8, -0.95), (1.75, -1.15)], 0.15, W, A, 0.012, 0.05, 6); on(A, trunk(DOWN, (0.06, 0), sway=0.75, look=(0.35, 0.25), lids=0.10), 2.35, -1.05, 1.45, 0.66)
    on(A, twist((0.1, 0.25), 0.4), -0.55, -0.45, 0.4, 0.72); on(A, twist((0.05, -0.2), 1.4), -2.3, -1.1, -0.5, 0.72)
    for x, y, t in ((-3.55, -1.35, 0.1), (-3.0, -1.45, -0.2), (3.3, 0.95, 0.1), (3.35, 0.35, 0.4), (0.35, 1.3, 0.2)): sugar((x, y, 0), 0.5, t, A, int(x * 7))
    sugar((-3.3, -1.4, 0.5), 0.5, 0.5, A); biscuit((1.7, 1.15, 0), 0.5, A, (0.95, 0.42, 0.2)); biscuit((1.75, 1.15, 0.2), -0.2, A, (0.95, 0.42, 0.2))
    on(B, duke((-0.08, 0), gape=0.14), 0.4, 0.2, -0.75, 0.66); pool([(-0.15, 0.0), (-0.9, 0.5), (-1.75, 0.35), (-1.6, -0.55), (-1.0, -0.95)], 0.15, coffee(), B, 0.012, 0.05, 4); on(B, pod(), -0.75, -1.05, 0, 0.95); jam((1.95, 0.9, 0), 0.95, B); sugar((1.9, -1.0, 0), 0.5, 0.2, B); sugar((1.35, -1.15, 0), 0.5, -0.2, B)
    on(C, corkscrew(0.95), 0.1, 0.35, 0.2, 0.74); on(C, sand((0, 0.35), 0.1), -0.95, -0.2, 0.2, 0.55); look((0.42, 0.18, 0.62), 21.6, 47)

@shot_('G2', 1672, 941)
def _():
    night(8.6, 4.8); A = tray(soft(8.6, 4.8), CREAM, NAVY); W = water(); loop = [(2.9, 1.15), (1.6, 1.55), (0.1, 1.35), (-0.75, 0.45), (-0.35, -0.75), (0.95, -1.15), (2.05, -0.55), (1.85, 0.25)]
    pool([(-0.75, 0.35), (-0.35, -0.75), (0.95, -1.15), (2.05, -0.55), (1.80, 0.20)], 0.17, W, A, 0.012, 0.05, 5); pool([(-0.62, 0.15), (-1.3, -0.35), (-1.75, -0.95)], 0.15, W, A, 0.012, 0.05, 3); cloud([(-0.62, 0.60, 0), (0.0, 1.30, 0), (1.5, 1.60, 0.1), (3.0, 1.2, 0.35)], A, 0.42, 0.0, 1.0, 30, 0.22, 0.55, 2)
    on(A, twist((0.18, 0.25), 0.2, look=(0.4, 0.4), pupil=0.24, gape=0.55), 0.15, 0.30, 0.6, 0.72); on(A, twist((-0.05, -0.3), 1.2, look=(-0.4, 0.4), pupil=0.24, gape=0.55), 1.18, -0.42, -0.5, 0.72); on(A, trunk(UP, (-0.10, 0.06), 1.1, (0.06, 0.05, 0.36), (0.35, -0.42), -0.2, ((-0.5, -0.02, 0.06, 0.5), (0.5, -0.25, 0.0, -0.4)), 0.36, **JOY), -2.75, -1.05, 1.25, 0.82)
    for i in range(7): puff((-1.95 + 0.07 * i, -1.25 + 0.08 * math.sin(i * 2), 2.0 + 0.17 * i), 0.13 + 0.035 * i, 1.0, seed=i)
    sugar((-3.6, 1.5, 0), 0.52, 0.2, A); sugar((-3.05, 1.6, 0), 0.52, -0.1, A); sugar((-3.35, 1.55, 0.52), 0.52, 0.5, A); biscuit((3.5, -1.5, 0), 0.9, A); look((0.0, 0.15, 0.55), 15.4, 42)

@shot_('G3', 1672, 941)
def _():
    night(9.4, 7.2); W = water(); A = tray(soft(9.0, 4.0), CREAM, NAVY, (0, -2.0, 0)); z = pile(0.6, 1.9, 0, 1.25); z = z + 0.9; tin((-1.3, 2.0, 1.2), 1.2, 0.92); tin((2.5, 2.0, 1.2), 1.2, 0.92, (0.45, 0.10, 0.05)); B = tray(soft(7.2, 3.0), TEAL, SAND, (0.6, 1.75, z), 0.0, 1.0); y0, zt = 1.75 - 1.5 - 0.15, z + 0.46
    on(B, teaball((0, 0, 0)), -2.7, 0.7, 0.5, 0.95); pool([(-2.4, 0.6), (-1.6, 0.75), (-0.9, 0.1), (-0.75, -0.8), (-0.75, -1.38)], 0.20, W, B, 0.012, 0.05, 4); on(B, trunk(UP, (-0.12, 0.0), 1.1, (0.06, 0.05, 0.30), (0.3, -0.42), 0.4, ((-0.55, -0.1, 0.10, 0.5), (0.5, -0.35, 0.02, -0.4)), 0.42, **JOY), 1.9, 0.1, -0.6, 0.80)
    X = 0.6 - 0.75; ribbon([(X, y0 + 0.35, zt - 0.10), (X, y0 + 0.02, zt + 0.05), (X, y0 - 0.38, zt - 0.35), (X, y0 - 0.55, zt - 1.2), (X, y0 - 0.60, 0.05)], 1.0, W, None, 0.06); pool([(X, 1.25), (X - 0.4, 0.6), (X - 1.5, 0.2), (X - 2.2, -0.35)], 0.36, W, A, 0.012, 0.06, 8)
    cloud([(X, y0 - 0.55, 1.35), (X, y0 - 0.40, zt - 0.5), (X, y0 + 0.2, zt + 0.2), (X - 0.3, 1.9, zt + 0.1), (X - 1.6, 2.4, zt + 0.2)], None, 0.42, 0.0, 0.95, 26, 0.24, 0.35, 4)
    on(A, duke((-0.20, 0.12), gape=0.5, lift=0.06, look=(0.2, 0.6), lids=0.0, cross=0, pupil=0.25), -2.75, -0.55, 0.5, 0.80); pool([(-3.2, -0.9), (-3.6, -0.3), (-3.5, 0.6)], 0.15, coffee(), A, 0.012, 0.05, 3); on(A, twist((0.1, -0.25)), 1.7, -0.6, -0.3, 0.75); sugar((3.5, 0.7, 0), 0.52, 0.2, A); sugar((3.6, 0.1, 0), 0.52, 0.5, A); biscuit((3.2, -1.1, 0), 0.3, A); look((0.25, -0.25, 1.50), 20.0, 28)

@shot_('W1', 1672, 941)
def _():
    """Breakfast."""
    c = Nodes('linen'); sep = c.add('ShaderNodeSeparateXYZ'); c.put(sep.inputs[0], c.obj); st = c.ramp(c.math('PINGPONG', c.math('MULTIPLY', sep.outputs[0], 0.42), 0.5), 0.40, 0.42); c.set(Base_Color=c.mix(st, (0.84, 0.82, 0.76), (0.18, 0.34, 0.60)), Roughness=0.95, Normal=c.bump(c.noise(60, 3), 0.2, 0.01)); block('cloth', (60, 40, 0.1), (0, 0, -0.1), 0, c.mat)
    A = tray(soft(8.4, 4.2), (0.86, 0.62, 0.20), (0.80, 0.78, 0.70), (-1.5, -1.8, 0)); china = gloss('china', (0.80, 0.82, 0.84))
    for i in range(7): lathe('plate', [(0, 0.02), (1.1, 0.02), (1.75, 0.12), (1.78, 0.15), (1.72, 0.17), (1.1, 0.08), (0, 0.08)], 96, china).location = (3.9, 1.9, i * 0.17 - 0.04)
    B = tray(Pt(0, 0).buffer(2.3, quad_segs=48), (0.55, 0.75, 0.70), (0.80, 0.78, 0.70), (3.9, 1.9, 1.32)); spoon((-0.9, -0.7, 0.10), (2.3, 1.1, 1.74))
    # A toast rack makes a fence; eggs in cups make pillars.
    wire = bright('wire', (0.72, 0.72, 0.74), 0.24); T = empty('rack', (-3.6, 2.4, -0.04)); T.rotation_euler[2] = 0.12
    for i in range(6): tube('arch', curve([((i - 2.5) * 0.6, -0.8, 0), ((i - 2.5) * 0.6, -0.85, 1.0), ((i - 2.5) * 0.6, 0, 1.55), ((i - 2.5) * 0.6, 0.85, 1.0), ((i - 2.5) * 0.6, 0.8, 0)], 8), 0.05, 12, wire, T)
    toast = plain('toast', (0.62, 0.34, 0.12), 0.95); crust = plain('crust', (0.30, 0.13, 0.04), 0.9)
    for i in range(5): block('slice', (0.30, 1.55, 1.5), ((i - 2) * 0.6, 0, 0.85), 0.14, toast if i % 2 else crust, T).rotation_euler[1] = 0.06
    for x, y in ((0.2, 2.9), (1.0, 4.3)): spun('cup', [(0, 0), (0.42, 0), (0.42, 0.06), (0.16, 0.20), (0.16, 0.36), (0.44, 0.62), (0.48, 0.90), (0.42, 0.90), (0, 0.6)], gloss('blue', (0.03, 0.12, 0.40)), empty('e', (x, y, -0.04))); ball('egg', 0.44, (x, y, 1.02), (1, 1, 1.28), plain('egg', (0.78, 0.52, 0.34), 0.5))
    jam((-6.6, 0.6, -0.04), 1.7); jam((-6.9, -1.3, -0.04), 1.5, None, (0.75, 0.28, 0.01)); on(A, trunk(sway=0.7), -2.4, -0.3, 1.1, 0.70); pool([(-2.7, -0.25), (-3.4, 0.4), (-3.3, 1.3)], 0.15, water(), A, 0.012, 0.05, 3); on(B, duke(gape=0.1), 0.2, 0.3, -0.7, 0.70); on(A, sand((0, 0.35)), 0.4, 0.5, 0.2, 0.62); on(A, corkscrew(0.8), 2.6, -0.9, 0.1, 0.74)
    for i, (x, y) in enumerate(((1.4, 1.3), (1.95, 1.25), (-0.9, -1.2), (3.4, 0.9), (-0.38, -1.25), (3.45, 0.38), (-3.4, -1.4))): sugar((x, y, 0), 0.5, i, A, i)
    biscuit((1.2, -1.25, 0), 0.2, A); biscuit((1.2, -1.25, 0.22), -0.3, A); teaball((-3.3, 1.3, 0), 0.40, parent=A)
    lamp('SUN', (9, 8, 9), (0, 0, 0), (1.0, 0.86, 0.62), 4.6, 0.01); world(HDR + 'apartment.exr', 0.55, 0.6); look((0.25, 0.35, 0.55), 23.0, 44)

@shot_('W2', 1672, 941)
def _():
    """Washing up."""
    m = Nodes('drainer'); sep = m.add('ShaderNodeSeparateXYZ'); m.put(sep.inputs[0], m.obj); m.set(Base_Color=(0.52, 0.55, 0.58), Metallic=1.0, Roughness=0.30, Normal=m.bump(m.ramp(m.math('PINGPONG', m.math('DIVIDE', sep.outputs[0], 1.1), 0.5), 0.30, 0.42), 1.0, 0.10)); block('drainer', (60, 40, 0.1), (0, 0, -0.1), 0, m.mat)
    roast, blue = tray(soft(8.2, 4.0, 0.7), (0.10, 0.13, 0.17), (0.75, 0.75, 0.72), (-1.6, -1.9, 0), 0.0, 1.4), None; china = [gloss('p1', (0.80, 0.80, 0.76)), gloss('p2', (0.20, 0.42, 0.62)), gloss('p3', (0.80, 0.46, 0.36))]; wire = plain('coated', (0.80, 0.78, 0.72), 0.35)
    # A plate rack stands at the back; its plates are a wall with gaps in it.
    for i in range(9): R = lathe('plate', [(0, 0), (1.15, 0), (1.75, 0.16), (1.78, 0.19), (1.72, 0.20), (1.1, 0.06), (0, 0.06)], 72, china[(i * 2) % 3]); R.location = (-5.6 + i * 0.95, 3.4, 1.72); R.rotation_euler = (0, math.radians(78), 0)
    for y in (2.4, 4.4):
        tube('rail', [(-6.6, y, 0.75), (3.0, y, 0.75)], 0.07, 12, wire)
        for i in range(11): tube('peg', [(-6.5 + i * 0.93, y, -0.05), (-6.5 + i * 0.93, y, 1.35)], 0.05, 10, wire)
    bowl = lathe('bowl', [(0, 1.9), (0.9, 1.9), (1.9, 1.3), (2.35, 0.25), (2.4, 0.0), (2.3, 0.0), (0, 0.3)], 96, china[1]); bowl.location = (4.3, 1.5, -0.04); B = tray(soft(4.6, 3.4, 0.6), (0.78, 0.80, 0.78), (0.55, 0.05, 0.04), (4.3, 1.5, 1.92)); spoon((0.6, -0.6, 0.10), (2.9, 0.9, 2.30))
    foam = Nodes('suds'); foam.set(Base_Color=(0.95, 0.97, 1.0), Roughness=0.08, Transmission_Weight=0.35, IOR=1.1, Subsurface_Weight=0.3, Coat_Weight=1.0); rnd = random.Random(5)
    for cx, cy, n, sp in ((-6.0, -3.0, 60, 1.0), (-4.9, -0.9, 30, 0.5), (6.6, -2.2, 80, 1.2)):
        for i in range(n): a, q = rnd.uniform(0, 6.3), sp * math.sqrt(rnd.random()); r = rnd.uniform(0.10, 0.34); ball('bubble', r, (cx + math.cos(a) * q, cy + math.sin(a) * q * 0.8, max(0.05, 0.75 * sp * (1 - q / sp)) * rnd.random() + r * 0.4), mat=foam.mat, sub=3)
    W = water(); on(roast, trunk(sway=0.7), -0.9, -0.7, 1.3, 0.70); pool([(-1.2, -0.65), (-2.0, 0.2), (-1.3, 1.1), (0.4, 1.2)], 0.15, W, roast, 0.012, 0.05, 4); on(B, duke(gape=0.12), 0.2, 0.0, -0.6, 0.70); on(roast, twist((0.1, 0.2)), 1.3, 0.3, -0.3, 0.75); on(roast, corkscrew(1.0), 2.9, -0.7, 0, 0.74)
    lamp('AREA', (-7, 9, 9), (0, 0, 0), (0.66, 0.82, 1.0), 2600, 6); lamp('AREA', (9, -3, 8), (0, 0, 0), (1.0, 0.78, 0.55), 500, 3); world(HDR + 'apartment.exr', 0.22, 2.4); look((0.2, 0.2, 0.75), 23.5, 42)

@shot_('W3', 1672, 941)
def _():
    """The cooker: its hob is the last tray, and it has been watching all along."""
    cooker((0.12, -0.55), 0.22, 0.16, 0.8, 0.46); black = plain('iron', (0.012, 0.012, 0.014), 0.55)
    A = tray(soft(4.6, 3.6, 0.5), CREAM, NAVY, (0, -0.55, 0.05)); P = empty('pan', (-3.6, 1.55, 0.46)); lathe('pan', [(0, 0), (1.25, 0), (1.45, 0.42), (1.52, 0.46), (1.50, 0.50), (1.38, 0.42), (1.18, 0.07), (0, 0.07)], 96, black, P); bar('panarm', [(-1.45, 0, 0.42), (-2.0, 0, 0.55), (-3.2, 0, 0.60)], [0.10, 0.14, 0.17], black, P); Q = empty('griddle', (3.6, -1.2, 0.46)); G = room.tray(Slab(soft(2.5, 2.1, 0.35)), black, black); G.parent = Q; G.scale = (1, 1, 0.7)
    on(A, trunk(sway=0.7, lean=(-0.1, 0)), -0.9, -0.5, 2.6, 0.74); on(A, duke((-0.1, 0.05), gape=0.2), 1.0, 0.1, 3.5, 0.74); pool([(-0.7, -0.8), (0.3, -1.2), (1.5, -0.8)], 0.14, water(), A, 0.012, 0.05, 3)
    lamp('SPOT', (-6, -9, 13), (0, 0, -0.5), (1.0, 0.72, 0.42), 9000, 0.5).data.spot_blend = 0.8; lamp('AREA', (9, 6, 9), (0, 0, 0), (0.36, 0.55, 1.0), 900, 4); world(HDR + 'workshop.exr', 0.10, 0.6); look((0, 0.0, -0.75), 28.5, 24)

# --- Acting ---------------------------------------------------------------------------------------

@shot_('A1', 1254, 1536)
def _():
    trunk(UP, (-0.10, 0.06), 1.10, (0.06, 0.05, 0.42), (0.35, -0.42), -0.35, ((-0.62, -0.02, 0.10, 0.5), (0.60, -0.30, 0.02, -0.5)), 0.52, **JOY)
    for i in range(6): puff((0.10 + 0.05 * math.sin(i * 2), -1.16 - 0.05 * i + 0.16 * math.cos(i * 2.4), 2.50 + i * 0.11), 0.13 + 0.035 * i, 1.0, seed=i)
    for i in range(5): puff((0.25 * math.cos(i * 1.3), 0.10 + 0.25 * math.sin(i * 1.3), 1.62 + 0.03 * i), 0.13, 1.0, seed=20 + i)
    studio((0, -0.4, 1.6), 4.2, 0.80, 0.10)
@shot_('A2')
def _():
    trunk(DOWN, (0.18, -0.05), 0.90, (0.03, -0.03, 0.05), (0.20, 0.14), 0.85, ((-0.32, -0.50, 0.12, 0.7), (0.34, 0.34, 0.0, -0.6)), 0.44, **SLY)
    pool([(0.02, -1.46), (0.02, -0.9), (0.12, 0.0), (0.0, 0.8), (0.30, 1.5)], 0.23, water(), None, 0.0, 0.07, 3); studio((0, 0, 0.6), 4.2, 0.86, 0.22)
@shot_('A3', 1672, 941)
def _():
    trunk([(0, -0.50, 0.32), (0, -0.88, 0.44), (0, -1.10, 0.84), (0, -1.02, 1.28), (0, -0.86, 1.60)], (-0.34, 0.0), 1.10, (0, 0.10, 0.34), (-0.55, 0.12), 0.85, ((-0.36, -0.30, 0.0, -0.5), (0.36, -0.12, 0.12, -0.7)), 0.42, **FEAR)
    pool([(0.02, -0.25), (0.0, -1.0), (0.3, -1.9), (-0.15, -2.9), (0.2, -3.7)], 0.22, water(), None, 0.0, 0.07, 5); cloud([(0.15, -2.75, 0), (0.05, -3.5, 0), (0.45, -4.3, 0.1)], None, 0.34, 0.0, 0.95, 16, 0.22, 0.45, 5); studio((0, -1.8, 0.7), 6.2, 1.02, 0.24)
@shot_('B1')
def _():
    duke((-0.17, 0.05), 1.0, 0.14, 0.30, elbow=1.12, look=(-0.60, -0.10), lids=0.62, cross=-0.08); pool([(0.40, -1.32), (0.95, -1.45), (1.55, -0.9), (1.9, 0.0)], 0.26, coffee(), None, 0.0, 0.08, 4)
    P = curve([(0.42, -1.12, 1.66), (0.46, -1.32, 1.48), (0.48, -1.40, 0.9), (0.48, -1.42, 0.04)], 8); tube('stream', P, [0.07 - 0.02 * i / len(P) for i in range(len(P))], 16, coffee(), None); studio((0.4, -0.2, 0.9), 3.2, 0.62, 0.16)
@shot_('B2', 1254, 1536)
def _():
    duke((0.05, 0.15), 1.08, 0.62, -0.22, 0.20, 0.10, 0.95, look=(0.10, -0.35), lids=0.0, cross=0, pupil=0.24)
    for i in range(22): a = i * 2.4; r = 0.46 + 0.042 * i; puff((math.cos(a) * r + 0.12, math.sin(a) * r, 1.0 + 0.10 * math.sin(i * 1.7)), 0.075 + 0.0075 * i, 1.0, seed=i)
    for i in range(6): puff((0.45 + 0.14 * math.sin(i * 2.2), -0.55 - 0.06 * i, 2.25 + 0.15 * i), 0.11 + 0.03 * i, 1.0, seed=40 + i)
    studio((0, 0, 1.2), 3.2, 0.62, 0.08)
@shot_('B3', 1672, 941)
def _():
    r = duke((0, 0), 1.0, 1.75, -0.75, elbow=1.0, look=(0.10, -0.62), lids=0.34, cross=-0.25, pupil=0.36); r.rotation_euler = (math.radians(-86), 0, 0); r.location = (0, 0, 0.60); r.rotation_euler[2] = 0
    pool([(0.55, 1.5), (0.35, 2.0), (-0.3, 2.4), (-0.5, 3.1)], 0.46, coffee(), None, 0.0, 0.07, 6); puff((0.1, 2.6, 0.9), 0.14, 1.0, seed=1); puff((0.0, 2.8, 1.25), 0.18, 1.0, seed=2); puff((0.12, 2.95, 1.65), 0.13, 1.0, seed=3); studio((0, 1.4, 0.4), 4.6, 1.05, 0.42)

# --- Batch 2: smiles, and cartoon physics -----------------------------------------------------------

@shot_('H4')
def _(): kettle(lean=(-0.05, 0.05)); studio((0, -0.36, 0.9), 2.75, 0.50, 0.14)
@shot_('H5')
def _(): gob(0.36, lean=(0.06, 0.05), look=(-0.05, 0.02), lids=0.12); studio((0, -0.36, 0.9), 2.75, 0.55, 0.12)
@shot_('H6')
def _(): kettle(lean=(-0.05, 0.05), beads=True, lids=0.30, cross=-0.20, look=(0.05, 0.15)); studio((0, -0.36, 0.9), 2.75, 0.50, 0.14)
@shot_('M4')
def _(): cackle(0.30, lean=(0.05, 0.05), look=(-0.15, -0.12)); studio((0, -0.1, 1.0), 2.9, 0.62, 0.16)
@shot_('A4', 1672, 941)
def _():
    """One hop, five drawings: gather, launch, hang, drop, splat."""
    CURL = [(0, -0.52, 0.66), (0, -0.92, 0.50), (0, -1.14, 0.30), (0, -1.02, 0.08), (0, -0.84, 0.10)]; TRAIL = [(0, -0.52, 0.66), (0, -0.86, 0.80), (0, -0.98, 1.16), (0, -0.92, 1.56), (0, -0.98, 1.86)]; DRAG = [(0, -0.52, 0.66), (0, -0.92, 0.62), (0, -1.16, 0.46), (0, -1.36, 0.12), (0, -1.44, -0.22)]
    P = [(-3.75, 0.0, dict(squash=0.60, z=0.10, lean=(0.10, 0), spout=CURL, look=(-0.1, 0.35), lids=0.34, cross=0.10, smile=dict(open=0.05, curl=0.10), sway=1.0, feet=((-0.46, -0.05, 0, 0), (0.46, -0.05, 0, 0)))),
         (-2.15, 1.05, dict(squash=1.42, z=0.34, lean=(0.42, 0), spout=DRAG, look=(-0.1, 0.40), lids=0.0, smile=dict(open=0.16), sway=1.25, feet=((-0.26, 0.55, -0.42, -1.1), (0.26, 0.72, -0.34, -1.2)))),
         (0.0, 2.55, dict(squash=0.94, z=0.26, lean=(0.02, 0.08), look=(-0.1, 0.10), lids=0.0, pupil=0.72, smile=dict(open=0.32, curl=0.26), lift=0.38, tilt=(-0.15, 0.25), sway=0.1, feet=((-0.52, -0.40, 0.06, 0.9), (0.52, -0.40, 0.06, 0.9)))),
         (2.25, 1.15, dict(squash=1.40, z=0.34, lean=(-0.34, 0), spout=TRAIL, look=(-0.1, -0.40), lids=0.0, pupil=0.32, smile=dict(open=0.20, curl=-0.10, z=0.42), lift=0.30, sway=-0.10, feet=((-0.28, -0.42, -0.42, 0.7), (0.28, -0.30, -0.46, 0.6)))),
         (3.95, 0.0, dict(squash=0.52, z=0.06, spout=[(0, -0.52, 0.66), (0, -0.96, 0.62), (0, -1.16, 1.00), (0, -1.42, 0.84), (0, -1.60, 1.16)], look=(-0.2, 0.1), lids=0.66, cross=0.30, smile=dict(open=0.10, curl=0.02), tilt=(0.10, -0.12), sway=1.1, feet=((-0.66, 0.05, 0, 0), (0.66, 0.05, 0, 0))))]
    for x, h, k in P: r = kettle(**k); r.location = (x, 0, h); r.rotation_euler[2] = 0.95
    for i in range(9): a = math.tau * i / 9; puff((3.95 + math.cos(a) * 1.35, math.sin(a) * 0.95, 0.10), 0.17 + 0.05 * (i % 3), 1.0, None, i)
    studio((0, 0, 1.8), 9.6, 0.0, 0.06)
@shot_('A5')
def _():
    """Kaboom. The smoke has cleared, and it is still standing there."""
    kettle(soot=True, peel=True, look=(-0.10, 0.0), lids=0.0, pupil=0.22, smile=dict(open=0.07, curl=-0.05, z=0.33), lift=0.62, tilt=(-0.50, 0.42), sway=-0.35, lean=(0.0, 0.02))
    for i, (x, y, z, r) in enumerate(((0.30, -1.55, 1.20, 0.15), (0.38, -1.62, 1.48, 0.12), (0.32, -1.66, 1.70, 0.08), (-0.1, 0.1, 1.42, 0.17), (0.12, 0.05, 1.52, 0.12), (-0.62, 0.3, 0.02, 0.20), (0.62, 0.35, 0.02, 0.22), (0.95, -0.1, 0.0, 0.15), (-0.95, -0.2, 0.0, 0.16))): puff((x, y, z), r, 1.0, None, i)
    studio((0, -0.36, 0.95), 3.0, 0.50, 0.14)

# --- The eyes: one pair, eight feelings -------------------------------------------------------------

MOODS = ((0.24, -0.10, 0.62, (0.0, 0.05), 0), (0.10, -0.35, 0.74, (0.0, 0.42), 0), (0.46, 0.0, 0.50, (0.62, 0.0), 0), (0.0, 0.0, 0.25, (0.0, -0.10), 0), (0.40, 0.45, 0.46, (0.0, -0.10), 0), (0.34, -0.45, 0.62, (0.0, 0.38), 0), (0.62, 0.0, 0.50, (0.35, -0.15), 0), (0.90, -0.15, 0.6, (0, 0), 0))
@shot_('X1', 1672, 941)
def _():
    m = plain('lidcopper', (0.62, 0.25, 0.12), 0.32, 1.0)
    for i, (l, c, p, g, low) in enumerate(MOODS): e = empty('mood', ((i % 4 - 1.5) * 1.30, 0, (0.5 - i // 4) * 0.98)); eyes(e, (0, 0, 0), 0.30, 0.56, g, l, c, p, m, m, 0.10, low=low)
    studio((0, 0, 0), 5.4, 0.0, 0.0)

# --- Turnarounds: six exact views, three across and two down ----------------------------------------

def grid(makers, views, cell, mids):
    for i, (make, v) in enumerate(zip(makers, views)):
        X, Z = (i % 3 - 1) * cell * 1.185, (0.5 - i // 3) * cell; mid = mids[i % len(mids)]; o = make(); hold = empty('hold', (X, 0, Z)); turn = empty('turn', (0, 0, 0), hold); o.parent = turn; o.location = (-mid[0], -mid[1], -mid[2]); turn.rotation_euler = (math.radians(v[1]), 0, math.radians(v[0])); turn.rotation_mode = 'ZXY'
    world(HDR + 'studio.exr', 0.6, 0.4); c = camera((0, -40, 0), (0, 0, 0), 50); c.data.type = 'ORTHO'; c.data.ortho_scale = cell * 2 * 16 / 9; c.data.sensor_fit = 'HORIZONTAL'; lamp('SUN', (-6, -9, 9), (0, 0, 0), (1.0, 0.95, 0.88), 2.6, 0.3); lamp('SUN', (8, -5, 2), (0, 0, 0), (0.8, 0.88, 1.0), 1.1, 0.3); bpy.context.scene.render.film_transparent = True
SIX = ((0, 0), (45, 0), (90, 0), (180, 0), (225, 0), (0, 90))
@shot_('N1', 1920, 1080)
def _(): grid([trunk] * 6, SIX, 2.90, [(0, -0.52, 0.80)])
@shot_('N2', 1920, 1080)
def _(): grid([duke] * 6, SIX, 2.42, [(0, 0, 1.07)])
@shot_('N3', 1920, 1080)
def _(): grid([lambda: twist((0, 0), 0.5), lambda: sand((0, 0)), lambda: corkscrew(0.75)] * 2, ((0, 0),) * 3 + ((90, 0),) * 3, 2.56, [(0, 0, 0.52), (0, 0, 0.88), (0, 0, 1.11)])

def flatten(path, grey=(132, 132, 132)):
    a = Image.open(path)
    if a.mode == 'RGBA': b = Image.new('RGBA', a.size, (*grey, 255)); b.alpha_composite(a); a = b
    a.convert('RGB').save(path[:-4] + '.jpg', quality=93, subsampling=0); os.remove(path)
if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    for name in sys.argv[2:] or SHOTS:
        f, w, h = SHOTS[name]; reset(); s = bpy.context.scene; s.view_settings.view_transform = 'Khronos PBR Neutral'; s.render.resolution_x, s.render.resolution_y = w, h; f(); s.render.film_transparent and not s.camera.data.type == 'ORTHO' and fit(); s.render.image_settings.color_mode = 'RGBA' if s.render.film_transparent else 'RGB'; p = os.path.join(out, name + '.png'); render(p, int(w * SCALE), int(h * SCALE), SPP); flatten(p)
