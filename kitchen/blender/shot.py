"""Lights, table and camera for stills: python shot.py cast|room <out.png> [samples]"""
import sys, os, math, time, json
sys.path.insert(0, os.path.dirname(__file__))
from kit import *; import cast

def world(hdr, strength=0.25, turn=0.0):
    w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True; t = w.node_tree
    e = t.nodes.new('ShaderNodeTexEnvironment'); e.image = bpy.data.images.load(hdr); c = t.nodes.new('ShaderNodeTexCoord'); m = t.nodes.new('ShaderNodeMapping'); m.inputs['Rotation'].default_value = (0, 0, turn)
    t.links.new(c.outputs['Generated'], m.inputs[0]); t.links.new(m.outputs[0], e.inputs[0]); t.links.new(e.outputs[0], t.nodes['Background'].inputs[0]); t.nodes['Background'].inputs[1].default_value = strength

def lamp(kind, at, to, color, power, size=1.0, name='lamp'):
    d = bpy.data.lights.new(name, kind); d.color = color; d.energy = power
    if kind == 'AREA': d.size = size
    elif kind == 'SPOT': d.shadow_soft_size = size; d.spot_size = math.radians(60)
    elif kind == 'SUN': d.angle = size
    else: d.shadow_soft_size = size
    o = link(bpy.data.objects.new(name, d)); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    return o

def camera(at, to, lens=70, fstop=0.0, focus=None):
    c = bpy.data.cameras.new('cam'); c.lens = lens; o = link(bpy.data.objects.new('cam', c)); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    if fstop: c.dof.use_dof = True; c.dof.aperture_fstop = fstop; c.dof.focus_distance = (Vector(focus or to) - Vector(at)).length
    bpy.context.scene.camera = o; return o

def render(out, w, h, spp):
    s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y = w, h; s.cycles.samples = spp; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.cycles.max_bounces = 6; s.cycles.use_adaptive_sampling = True; s.cycles.adaptive_threshold = 0.03; s.render.filepath = os.path.abspath(out); s.render.image_settings.file_format = 'PNG'; s.view_settings.look = 'AgX - Medium High Contrast' if s.view_settings.view_transform == 'AgX' else 'None'
    t = time.time(); bpy.ops.render.render(write_still=True); print('rendered', out, round(time.time() - t, 1), 's')

def mood(plan):
    """A lamp over the table and a window behind it."""
    W = max(plan.w, plan.h * 1.6)
    lamp('SPOT', (-W * 0.42, W * 0.16, W * 0.95), (-W * 0.02, -0.1, 0), (1.0, 0.66, 0.36), 95 * W * W * 0.86, 0.28, 'pendant').data.spot_blend = 0.9
    # Moonlight, cut into panes.
    sun = lamp('SUN', (W * 0.9, W * 0.95, W * 0.95), (0, 0, 0), (0.36, 0.55, 1.0), 2.6, 0.012, 'moon'); d = (sun.location).normalized(); black = plain('blind', (0, 0, 0), 1)
    q = d.to_track_quat('Z', 'Y'); c = d * W * 1.5 + Vector((W * 0.16, W * 0.02, 0)); s = W * 0.17
    def pane(x, y, w, h):
        o = block('blind', (w, h, 0.02), (0, 0, 0), 0, black); o.location = c + q @ Vector((x, y, 0)); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = q; o.visible_camera = o.visible_glossy = o.visible_diffuse = False
    for k in (-1, 1): pane(k * (s * 1.08 + 30), 0, 60, 120); pane(0, k * (s * 1.5 + 30), 120, 60)
    pane(0, 0, s * 0.13, s * 3.2)
    for k in (-0.5, 0.5): pane(0, k * s, s * 2.4, s * 0.11)

# How the game frames a room; kitchen/src reads the same numbers back out of the room's json.
TILT, FOV = math.radians(54), math.radians(24)
def frame(plan, over=1.0, aspect=1.6, dof=True):
    need = max(plan.h * math.sin(TILT) + 2.9, (plan.w + 1.9) / aspect); dist = need / 2 / math.tan(FOV / 2); to = Vector((0, -0.12, 0.1)); at = to + Vector((0, -math.cos(TILT), math.sin(TILT))) * dist
    c = camera(at, to, 50, 1.0 if dof else 0); c.data.sensor_fit = 'VERTICAL'; fov = 2 * math.atan(math.tan(FOV / 2) * over); c.data.angle_y = fov
    if dof: c.data.dof.aperture_fstop = 0.16 * 24 / dist * (c.data.lens / 100)
    return at, to, fov

HDR = os.environ.get('HDR', '')
if __name__ == '__main__':
    what, out, spp = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 48
    reset(); world(HDR + 'workshop.exr', 0.22, 0.6)
    if what == 'cast':
        T = wood('table', (0.055, 0.022, 0.012), (0.17, 0.075, 0.035), 0.5, 0.35); block('table', (30, 30, 0.4), (0, 0, -0.2), 0, T)
        k = cast.kettle(0); k.location = (-1.75, 0, 0); k.rotation_euler[2] = 0.5
        k = cast.kettle(0, 'side'); k.location = (-0.55, 0.15, 0); k.rotation_euler[2] = 1.5
        k = cast.kettle(0.8, 'old'); k.location = (0.5, 0.0, 0); k.rotation_euler[2] = 0.35
        i = cast.imp(0); i.location = (1.55, 0, 0); i.rotation_euler[2] = -0.15
        i = cast.imp(3, 'h'); i.location = (2.6, 0.1, 0); i.rotation_euler[2] = -0.3
        c = cast.chest(); c.location = (-2.9, 0.15, 0); c.rotation_euler[2] = 0.2
        lamp('AREA', (-4, -2.5, 5), (0, 0, 0.3), (1.0, 0.72, 0.45), 420, 1.2); lamp('AREA', (5, 4, 4), (0, 0, 0.3), (0.42, 0.58, 1.0), 260, 1.5)
        camera((0, -7.6, 5.0), (-0.1, 0, 0.3), 52, 2.8, (0, -0.1, 0.4)); render(out, 1400, 640, spp)

    if what == 'room':
        import room; rows = json.load(open(sys.argv[4]))['map'] if len(sys.argv) > 4 else ['###########', '#.....#####', '#.@...::o##', '#.....#####', '###########']
        plan = room.Plan(rows); a, b = room.tray_mats(1, plan); room.tray(plan, a, b); room.table(plan); room.props(plan); mood(plan); world(HDR + 'workshop.exr', 0.05, 0.6)
        def put(o, x, y, turn=0.0, z=0): X, Y = plan.at(x, y); o.location = (X, Y, z); o.rotation_euler[2] = turn
        for n, (kind, x, y, turn, arg) in enumerate(json.loads(sys.argv[5]) if len(sys.argv) > 5 else [['kettle', 5, 2, 1.2, 0], ['kettle', 3, 2, 0.9, 0.8], ['imp', 8, 2, -0.3, 0]]): put(getattr(cast, kind)(arg, str(n)) if kind != 'chest' else cast.chest(str(n)), x, y, turn)
        frame(plan); render(out, 1280, 800, spp)
