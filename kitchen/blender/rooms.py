"""Path traces a room from the game's own camera, empty, ready for the cast to walk about in.
python rooms.py <rooms.json> <index> <out dir> <width> <samples>"""
import sys, os, json, math, time
sys.path.insert(0, os.path.dirname(__file__))
from kit import *; import shot, room, numpy as np, OpenEXR
from PIL import Image
src, index, out, width, spp = sys.argv[1], int(sys.argv[2]), sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
L = json.load(open(src))[index]; OVER, ASPECT = 1.34, 1.6
os.makedirs(out, exist_ok=True); s = reset(); plan = room.Plan(L['map']); a, b = room.tray_mats(L['act'], plan); T = room.tray(plan, a, b); room.table(plan, index); room.props(plan, index + 3)
shot.mood(plan); shot.world(shot.HDR + 'workshop.exr', 0.05, 0.6); at, to, fov = shot.frame(plan, OVER, ASPECT)
s.render.resolution_x, s.render.resolution_y = width, round(width / ASPECT); s.cycles.samples = spp; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPENIMAGEDENOISE'; s.cycles.max_bounces = 6; s.cycles.adaptive_threshold = 0.03; s.cycles.sample_clamp_indirect = 4
s.render.image_settings.file_format = 'OPEN_EXR'; s.render.image_settings.color_depth = '16'
name = f'room{index + 1}'; exr = os.path.join(os.environ.get('TMP_DIR', '/tmp'), name + '.exr'); t = time.time()
def shoot(path): s.render.filepath = path; bpy.ops.render.render(write_still=True); ch = OpenEXR.File(path, separate_channels=True).channels(); return np.stack([ch[c].pixels for c in 'RGB'], -1).astype(np.float32)
lit = shoot(exr)
# Light is kept in a gentle curve with room above white, so lamps can still bloom.
TOP, GAMMA = 4.0, 2.6; enc = np.clip(lit / TOP, 0, 1) ** (1 / GAMMA)
im = lambda a: Image.fromarray((a * 255 + 0.5).astype(np.uint8)); im(enc).save(os.path.join(out, name + '.webp'), quality=90, method=6); # What the copper sees.
if '--sky' in sys.argv:
    c = bpy.data.cameras.new('pano'); c.type = 'PANO'; c.panorama_type = 'EQUIRECTANGULAR'; o = link(bpy.data.objects.new('pano', c)); o.location = (0, 0, 0.45); o.rotation_euler = (math.pi / 2, 0, math.pi); s.camera = o
    s.render.resolution_x, s.render.resolution_y = 512, 256; s.cycles.samples = 96; s.render.image_settings.media_type = 'IMAGE'; s.render.image_settings.file_format = 'HDR'; s.render.filepath = os.path.join(out, f'sky{L["act"]}.hdr'); bpy.ops.render.render(write_still=True)
# The same view in bare paint, for lights that turn up later to fall on.
for m in [m for m in bpy.data.materials if m.use_nodes]:
    n = m.node_tree; b = next((x for x in n.nodes if x.type == 'BSDF_PRINCIPLED'), None); o = next((x for x in n.nodes if x.type == 'OUTPUT_MATERIAL'), None)
    if not b: continue
    e = n.nodes.new('ShaderNodeEmission'); i = b.inputs['Base Color']; e.inputs[0].default_value = i.default_value
    if i.is_linked: n.links.new(i.links[0].from_socket, e.inputs[0])
    n.links.new(e.outputs[0], o.inputs[0])
s.camera = bpy.data.objects['cam']; s.render.resolution_x, s.render.resolution_y = width // 2, round(width / ASPECT) // 2; s.cycles.samples = 12; s.render.image_settings.media_type = 'IMAGE'; s.render.image_settings.file_format = 'OPEN_EXR'
im(np.clip(shoot(exr), 0, 1) ** (1 / 2.2)).save(os.path.join(out, name + '-paint.webp'), quality=82, method=6)
bpy.ops.object.select_all(action='DESELECT'); T.select_set(True); bpy.context.view_layer.objects.active = T; T.data.materials.clear(); d = T.modifiers.new('d', 'DECIMATE'); d.ratio = 0.35
bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True, export_apply=True, export_materials='NONE', export_texcoords=False, export_animations=False)
lamp = bpy.data.objects['pendant']; moon = bpy.data.objects['moon']
json.dump({'at': list(at), 'to': list(to), 'fov': math.degrees(fov), 'aspect': ASPECT, 'cx': plan.cx, 'cy': plan.cy, 'w': plan.w, 'h': plan.h, 'top': TOP, 'gamma': GAMMA, 'lamp': list(lamp.location), 'moon': list(moon.location.normalized())}, open(os.path.join(out, name + '.json'), 'w'))
print('room', index + 1, L['name'], round(time.time() - t, 1), 's', {f: os.path.getsize(os.path.join(out, f)) // 1024 for f in os.listdir(out) if f.startswith(name)})
