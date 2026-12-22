"""The cast. One unit is one cell; everybody faces -Y, which is towards the camera."""
import math
from kit import *

def kettle(age=0.0, tag=''):
    root = empty('kettle' + tag); C = copper('copper' + tag, age); iron = metal('iron' + tag, (0.05, 0.05, 0.055), 0.5, 0.5); brass = metal('brass' + tag, (0.80, 0.52, 0.20) if age < 0.5 else (0.25, 0.42, 0.30), 0.32, 0.15)
    grip = wood('grip' + tag, (0.10, 0.035, 0.015), (0.30, 0.12, 0.05), 3, 0.35); black = plain('bead' + tag, (0.006, 0.005, 0.008), 0.08)
    body = empty('body' + tag, (0, 0, 0.17), root)
    prof = [(0, 0), (0.26, 0.0), (0.325, 0.012), (0.352, 0.045), (0.36, 0.085), (0.352, 0.14), (0.325, 0.215), (0.285, 0.285), (0.235, 0.345), (0.195, 0.378), (0.18, 0.392), (0.18, 0.41), (0.19, 0.418), (0.186, 0.428), (0.165, 0.425), (0.155, 0.40), (0.15, 0.33), (0.12, 0.28), (0, 0.27)]
    pot = lathe('pot' + tag, [(max(0, p.x), p.y) for p in catmull([(r, z, 0) for r, z in prof], 5)], 128, C, body, 0.012, 3.1)
    # A seam where the base is folded on.
    lathe('seam' + tag, [(0.357, 0.052), (0.368, 0.058), (0.368, 0.07), (0.359, 0.076)], 96, C, body, 0.012, 3.1)
    sp = catmull([(0, -0.27, 0.10), (0, -0.40, 0.13), (0, -0.475, 0.235), (0, -0.50, 0.345), (0, -0.575, 0.415)], 9); n = len(sp)
    tube('spout' + tag, sp, [0.098 - 0.056 * (i / (n - 1)) ** 0.75 + (0.012 if i > n - 3 else 0) for i in range(n)], 32, C, body)
    ball('mouth' + tag, 0.036, tuple(sp[-1] + Vector((0, -0.004, 0.003))), (1, 0.35, 1), black, body).rotation_euler = (-0.95, 0, 0)
    for s in (-1, 1):
        ball(f'eye{"LR"[s > 0]}' + tag, 0.041, (s * 0.146, -0.262, 0.262), (1, 0.8, 1.12), black, body)
        # The bail hangs from an ear on each side.
        ball('ear' + tag, 0.036, (s * 0.262, 0, 0.318), (0.7, 1, 1.25), brass, body, 3); ball('rivet' + tag, 0.017, (s * 0.292, 0, 0.318), mat=iron, parent=body, sub=3)
    lid = empty('lid' + tag, (0, 0, 0.42), body)
    lathe('dome' + tag, [(p.x, p.y) for p in catmull([(0.0, 0.0, 0), (0.15, 0.0, 0), (0.192, 0.004, 0), (0.194, 0.016, 0), (0.165, 0.03, 0), (0.11, 0.062, 0), (0.05, 0.08, 0), (0, 0.084, 0)], 5)], 96, C, lid, 0.006, 8)
    lathe('knob' + tag, [(0, 0.078), (0.022, 0.08), (0.017, 0.096), (0.03, 0.112), (0.043, 0.132), (0.04, 0.153), (0.022, 0.166), (0, 0.169)], 40, brass, lid)
    bail = empty('bail' + tag, (0, 0, 0.318), body); arch = catmull([(-0.283, 0, 0), (-0.305, 0, 0.12), (-0.25, 0, 0.27), (-0.12, 0, 0.35), (0, 0, 0.368), (0.12, 0, 0.35), (0.25, 0, 0.27), (0.305, 0, 0.12), (0.283, 0, 0)], 7)
    tube('wire' + tag, arch, 0.0165, 16, iron, bail); g = [p for p in arch if abs(p.x) < 0.145]; k = len(g)
    tube('grip' + tag, g, [0.028 + 0.018 * math.sin(math.pi * i / (k - 1)) ** 0.6 for i in range(k)], 24, grip, bail)
    for s in (-1, 1):
        leg = empty(f'leg{"LR"[s > 0]}' + tag, (s * 0.155, 0, 0.185), root)
        tube('shin' + tag, catmull([(0, 0, 0.02), (s * 0.03, 0.012, -0.07), (s * 0.02, 0, -0.155)], 5), 0.017, 12, iron, leg)
        ball('foot' + tag, 0.066, (s * 0.025, -0.03, -0.155), (0.95, 1.35, 0.5), iron, leg)
    return root

PINK = (0.70, 0.045, 0.16)
def imp(hat=0, tag=''):
    root = empty('imp' + tag); E = enamel('raspberry' + tag, PINK, 0.42, 0, stain=0.5); iron = metal('impiron' + tag, (0.06, 0.06, 0.065), 0.5, 0.5); bone = plain('bone' + tag, (0.80, 0.68, 0.48), 0.35, Subsurface_Weight=0.2, Subsurface_Radius=(0.03, 0.02, 0.01)); brass = metal('impbrass' + tag, (0.80, 0.52, 0.20), 0.3, 0.2)
    lidm = enamel('eyelid' + tag, (0.50, 0.028, 0.11), 0.3, 0, stain=0.6); dark = plain('gob' + tag, (0.02, 0.004, 0.008), 0.6)
    body = empty('ibody' + tag, (0, 0, 0.05), root)
    prof = [(0, 0), (0.24, 0), (0.32, 0.03), (0.352, 0.10), (0.345, 0.20), (0.30, 0.31), (0.21, 0.385), (0.10, 0.415), (0, 0.42)]
    lathe('gut' + tag, [(max(0, p.x), p.y) for p in catmull([(r, z, 0) for r, z in prof], 7)], 112, E, body, 0.016, 21)
    lathe('band' + tag, [(0.346, 0.052), (0.362, 0.058), (0.364, 0.088), (0.35, 0.096)], 96, iron, body, 0.016, 21)
    for i in range(12):
        a = math.tau * (i + 0.5) / 12; ball('stud' + tag, 0.014, (math.cos(a) * 0.366, math.sin(a) * 0.366, 0.073), mat=iron, parent=body, sub=2)
    # One big eye, shut: a pan-lid eyelid over it.
    eye = empty('ieye' + tag, (0, -0.262, 0.262), body); eye.rotation_euler = (-0.55, 0, 0)
    ball('ball' + tag, 0.122, (0, 0.0, 0), (1, 0.7, 1), plain('white' + tag, (0.85, 0.80, 0.70), 0.12), eye); ball('pupil' + tag, 0.05, (0, -0.07, -0.015), (1, 0.42, 1.1), plain('pupil' + tag, (0.01, 0.006, 0.01), 0.1), eye, 3)
    ball('shut' + tag, 0.134, (0, -0.002, 0.004), (1, 0.72, 1), lidm, eye); tube('lash' + tag, [(math.sin(a) * 0.118, -0.018 - 0.066 * math.cos(a), -0.03 - 0.045 * math.cos(a)) for a in [x / 12 * 2.5 - 1.25 for x in range(13)]], 0.0085, 8, dark, eye)
    mouth = empty('mouth' + tag, (0, -0.349, 0.12), body)
    tube('lip' + tag, [(x / 10 * 0.13, 0.006 + abs(x / 10) ** 2 * 0.035, -0.012 + 0.018 * math.cos(x / 10 * 2.2)) for x in range(-10, 11)], 0.012, 8, dark, mouth)
    for s in (-1, 1):
        t = lathe('tusk' + tag, [(0, 0), (0.02, 0), (0.018, 0.028), (0.008, 0.055), (0, 0.062)], 20, bone, mouth); t.location = (s * 0.062, -0.004, -0.005); t.rotation_euler = (0.1, s * 0.12, 0)
        h = catmull([(s * 0.18, 0, 0.32), (s * 0.27, -0.005, 0.40), (s * 0.30, -0.02, 0.50), (s * 0.27, -0.03, 0.585)], 7); tube('horn' + tag, h, [0.052 * (1 - i / (len(h) - 1)) ** 0.7 + 0.002 for i in range(len(h))], 24, bone, body)
        ball('ifoot' + tag, 0.075, (s * 0.16, -0.10, -0.022), (1, 1.35, 0.5), iron, body)
    if hat is None: pass
    elif hat:
        cap = empty('hat' + tag, (0, 0.01, 0.30), body); cap.rotation_euler = (-0.12, 0.05, 0); H = metal('hatiron' + tag, (0.17, 0.18, 0.20), 0.38, 0.6, 0.35)
        lathe('helm' + tag, [(p.x, p.y) for p in catmull([(0.33, -0.012, 0), (0.352, 0.0, 0), (0.335, 0.018, 0), (0.29, 0.03, 0), (0.272, 0.10, 0), (0.235, 0.19, 0), (0.15, 0.255, 0), (0.05, 0.275, 0), (0, 0.277, 0)], 6)], 96, H, cap, 0.018, 5)
        t = bpy.data.curves.new('num' + tag, 'FONT'); t.body = str(hat); t.size = 0.24; t.extrude = 0.012; t.bevel_depth = 0.006; t.align_x = 'CENTER'; t.align_y = 'CENTER'; o = link(bpy.data.objects.new('num' + tag, t), cap); t.materials.append(brass); o.location = (0, -0.262, 0.125); o.rotation_euler = (math.radians(74), 0, 0)
    else:
        tap = empty('tap' + tag, (0, 0.02, 0.41), body); lathe('stem' + tag, [(0.03, 0), (0.024, 0.05), (0.03, 0.055), (0, 0.07)], 24, brass, tap)
        ring = [(math.cos(math.tau * i / 40) * 0.092, math.sin(math.tau * i / 40) * 0.092, 0.062) for i in range(41)]; tube('wheel' + tag, ring, 0.0155, 12, brass, tap, False)
        for i in range(5): a = math.tau * i / 5; tube('spoke' + tag, [(0, 0, 0.058), (math.cos(a) * 0.09, math.sin(a) * 0.09, 0.062)], 0.0095, 8, brass, tap)
    return root

def chest(tag=''):
    """A tea chest: thin ply, tin edges, tacks."""
    root = empty('chest' + tag); ply = wood('ply' + tag, (0.34, 0.17, 0.065), (0.62, 0.37, 0.16), 1.6, 0.62); tin = metal('tin' + tag, (0.42, 0.42, 0.42), 0.42, 0.5, 0.5); tack = metal('tack' + tag, (0.12, 0.11, 0.1), 0.4)
    s, h = 0.76, 0.66; block('box' + tag, (s, s, h), (0, 0, h / 2), 0.008, ply, root, 2, 0.006, 4)
    for a in (-1, 1):
        for b in (-1, 1):
            block('edge' + tag, (0.07, 0.07, h + 0.012), (a * (s / 2 - 0.028), b * (s / 2 - 0.028), h / 2), 0.012, tin, root, 2, 0.003, a * 3 + b)
            block('edge' + tag, (s + 0.012, 0.07, 0.07), (0, a * (s / 2 - 0.028), h / 2 + b * (h / 2 - 0.028)), 0.012, tin, root, 2, 0.003, a * 5 + b); block('edge' + tag, (0.07, s + 0.012, 0.07), (a * (s / 2 - 0.028), 0, h / 2 + b * (h / 2 - 0.028)), 0.012, tin, root, 2, 0.003, a * 7 + b)
            for k in (-0.2, 0, 0.2): ball('tk' + tag, 0.011, (k, a * (s / 2 + 0.008), h / 2 + b * (h / 2 - 0.03)), mat=tack, parent=root, sub=2)
    ink = plain('ink' + tag, (0.03, 0.018, 0.012), 0.8); t = bpy.data.curves.new('tea' + tag, 'FONT'); t.body = 'TEA'; t.size = 0.27; t.align_x = 'CENTER'; t.align_y = 'CENTER'; t.extrude = 0.0008; t.offset = 0; o = link(bpy.data.objects.new('tea' + tag, t), root); t.materials.append(ink); o.location = (0, -s / 2 - 0.012, h / 2 - 0.005); o.rotation_euler = (math.radians(90), 0, 0)
    t2 = t.copy(); o2 = link(bpy.data.objects.new('teatop' + tag, t2), root); o2.location = (0, 0, h + 0.012)
    return root

def hat(number=0, tag=''):
    """The iron hat by itself, with a brass number riveted on."""
    root = empty('cap' + tag); H = metal('hatiron' + tag, (0.17, 0.18, 0.20), 0.38, 0.6, 0.35); brass = metal('hatbrass' + tag, (0.85, 0.56, 0.20), 0.28, 0.15)
    lathe('helm' + tag, [(p.x, p.y) for p in catmull([(0.33, -0.012, 0), (0.352, 0.0, 0), (0.335, 0.018, 0), (0.29, 0.03, 0), (0.272, 0.10, 0), (0.235, 0.19, 0), (0.15, 0.255, 0), (0.05, 0.275, 0), (0, 0.277, 0)], 6)], 96, H, root, 0.018, 5)
    for i in range(8): a = math.tau * (i + 0.5) / 8; ball('hatstud' + tag, 0.013, (math.cos(a) * 0.287, math.sin(a) * 0.287, 0.05), mat=brass, parent=root, sub=2)
    for n in ([number] if number else range(2, 7)):
        t = bpy.data.curves.new(f'num{n}' + tag, 'FONT'); t.body = str(n); t.size = 0.30; t.extrude = 0.014; t.bevel_depth = 0.007; t.resolution_u = 4; t.align_x = 'CENTER'; t.align_y = 'CENTER'; o = link(bpy.data.objects.new(f'num{n}' + tag, t), root); t.materials.append(brass); o.location = (0, -0.225, 0.175); o.rotation_euler = (math.radians(52), 0, 0)
    return root
