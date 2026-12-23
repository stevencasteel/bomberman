"""Bakes one of the cast to a real-time model: python bake.py kettle|old|imp|hat|chest|hero|rival|supper <out dir> [texture size]"""
import sys, os, math, time
sys.path.insert(0, os.path.dirname(__file__))
import kit; kit.LOD = 0.55
from kit import *; import cast, duel, supper, numpy as np

who, out, size = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1024
t0 = time.time(); s = reset(); s.cycles.samples = 12; s.cycles.use_denoising = False
root = {'kettle': lambda: cast.kettle(0), 'old': lambda: cast.kettle(0.8), 'imp': lambda: cast.imp(0), 'hat': lambda: cast.hat(), 'chest': lambda: cast.chest(), 'hero': duel.hero, 'rival': duel.rival, 'supper': supper.supper}[who]()
bpy.context.view_layer.update()
def pick(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
texts = [o for o in s.objects if o.type == 'FONT']
if texts: pick(texts); bpy.ops.object.convert(target='MESH')
M = [o for o in s.objects if o.type == 'MESH']
pick(M); bpy.ops.object.convert(target='MESH') # Bevels and thicknesses become real.
for o in M:
    if not o.data.uv_layers: o.data.uv_layers.new(name='UVMap')
pick(M); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.004, area_weight=0.4); bpy.ops.object.mode_set(mode='OBJECT')

mats = {m for o in M for m in o.data.materials if m}
def image(name, colour):
    i = bpy.data.images.new(name, size, size, float_buffer=True); i.colorspace_settings.name = 'Linear Rec.709' if colour else 'Non-Color'; return i
def aim(img):
    for m in mats:
        t = m.node_tree; n = t.nodes.get('BAKE') or t.nodes.new('ShaderNodeTexImage'); n.name = 'BAKE'; n.image = img; t.nodes.active = n
def through(make):
    """Send one of the shader's inputs straight to the film, and hand back a way to undo it."""
    undo = []
    for m in mats:
        t = m.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); o = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'); e = t.nodes.new('ShaderNodeEmission'); make(t, b, e.inputs[0]); t.links.new(e.outputs[0], o.inputs[0]); undo.append((t, b, o, e))
    return lambda: [(t.links.new(b.outputs[0], o.inputs[0]), t.nodes.remove(e)) for t, b, o, e in undo]
def feed(t, src, dst):
    if src.is_linked: t.links.new(src.links[0].from_socket, dst)
    else: v = src.default_value; dst.default_value = tuple(v) if hasattr(v, '__len__') else ((v, v, v, 1) if dst.type == 'RGBA' else v)
def orm(t, b, dst):
    c = t.nodes.new('ShaderNodeCombineColor'); c.inputs[0].default_value = 1; feed(t, b.inputs['Roughness'], c.inputs[1]); feed(t, b.inputs['Metallic'], c.inputs[2]); t.links.new(c.outputs[0], dst)
opt = dict(use_clear=False, margin=4, margin_type='EXTEND')
def bake(kind, img, **kw): aim(img); bpy.ops.object.bake(type=kind, **opt, **kw)
B, O, N, A = image('base', True), image('orm', False), image('normal', False), image('ao', False); N.generated_color = (0.5, 0.5, 1, 1)
u = through(lambda t, b, d: feed(t, b.inputs['Base Color'], d)); bake('EMIT', B); u()
u = through(orm); bake('EMIT', O); u()
s.cycles.samples = 4; bake('NORMAL', N); s.cycles.samples = 24; w = bpy.data.worlds.new('w'); s.world = w; bake('AO', A)
from PIL import Image, ImageFilter
def arr(i): a = np.empty(size * size * 4, np.float32); i.pixels.foreach_get(a); return a.reshape(size, size, 4)[::-1, :, :3]
srgb = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 1e-6, None) ** (1 / 2.4) - 0.055)
os.makedirs(out, exist_ok=True); tmp = os.path.join(out, '_' + who); os.makedirs(tmp, exist_ok=True)
save = lambda a, n: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(tmp, n))
o = arr(O).copy(); ao = np.asarray(Image.fromarray((np.clip(arr(A)[..., 0], 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255; o[..., 0] = ao
save(srgb(np.clip(arr(B), 0, 1)), 'base.png'); save(o, 'orm.png'); save(arr(N), 'normal.png')

g = bpy.data.materials.new(who); g.use_nodes = True; t = g.node_tree; p = t.nodes['Principled BSDF']
def tex(f, data): n = t.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(os.path.join(tmp, f)); n.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return n
t.links.new(tex('base.png', 0).outputs[0], p.inputs['Base Color']); q = tex('orm.png', 1); c = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(q.outputs[0], c.inputs[0]); t.links.new(c.outputs[1], p.inputs['Roughness']); t.links.new(c.outputs[2], p.inputs['Metallic'])
nm = t.nodes.new('ShaderNodeNormalMap'); t.links.new(tex('normal.png', 1).outputs[0], nm.inputs[1]); t.links.new(nm.outputs[0], p.inputs['Normal'])
# The exporter looks for occlusion on a group with this name.
grp = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree'); grp.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat'); gn = t.nodes.new('ShaderNodeGroup'); gn.node_tree = grp; t.links.new(c.outputs[0], gn.inputs[0])
for o_, turn, at in duel.APART: o_.rotation_euler, o_.location = turn, at
for m in M: m.data.materials.clear(); m.data.materials.append(g)
# One mesh per moving part keeps the draw calls down.
for e in [x for x in s.objects if x.type == 'EMPTY']:
    kids = [k for k in e.children if k.type == 'MESH' and not k.name.startswith(('num', 'shut', 'lash'))]
    if len(kids) > 1: pick(kids); bpy.ops.object.join()
bpy.ops.object.select_all(action='SELECT'); path = os.path.join(out, who + '.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_image_format='WEBP', export_image_quality=88, export_animations=False, export_apply=False)
print('baked', who, os.path.getsize(path) // 1024, 'KB', sum(len(o.data.polygons) for o in s.objects if o.type == 'MESH'), 'faces', round(time.time() - t0, 1), 's', [o.name for o in s.objects])
