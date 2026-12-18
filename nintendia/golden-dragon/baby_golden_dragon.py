# BABY GOLDEN DRAGON — Blender-skript (Blender 3.x / 4.x)
# 1) Velg ALLE dragedelene (kropp, hode, vinger, bein, horn, pigger) — IKKE sokkelen.
# 2) Scripting-fanen > New > lim inn > Run Script (▶).
# 3) Trykk Mellomrom i 3D-vinduet for å spille av animasjonen.
#
# Gjør tre ting (kan slås av under):
#   GULL   : lilla -> blankt gull, gamle gulldetaljer -> antikk-gull, turkis -> glødende krystall
#   BABY   : stort hode, små vinger/horn/pigger, korte tykke bein, hele dragen mindre
#   ANIMASJON (loop): vingeslag, pust/svev, krystaller som roterer og svever
# Alt kan angres med Ctrl+Z (eller lagre en kopi av .blend først).

import bpy, colorsys, math
from mathutils import Vector, Matrix

GJOR_GULL, GJOR_BABY, GJOR_ANIM = True, True, True

# ---------- Innstillinger ----------
GULL, ANTIKK_GULL, TURKIS = (1.0, 0.72, 0.22, 1), (0.62, 0.38, 0.08, 1), (0.05, 0.85, 0.80, 1)
GLOD_STYRKE, GULL_RUHET = 3.0, 0.22
BABY_STORRELSE = 0.6        # hele dragen
HODE, VINGE, HORN, BEIN_LENGDE = 1.5, 0.55, 0.5, 0.65
LOOP_FRAMES = 48            # 2 sek ved 24 fps
VINGE_GRADER = 28           # hvor mye vingene slår
VINGE_AKSE = 'Y'            # bytt til 'X' hvis vingene vrir feil vei
# Navneord som brukes til å kjenne igjen delene (norsk + engelsk)
ORD = {
    'head':  ['head', 'hode', 'skull', 'jaw', 'kjeve', 'snout'],
    'wing':  ['wing', 'vinge'],
    'leg':   ['leg', 'bein', 'foot', 'fot', 'arm', 'claw', 'klo'],
    'horn':  ['horn', 'spike', 'pigg', 'spine', 'ryggpigg'],
}
# -----------------------------------

def kind_by_name(o):
    n = o.name.lower()
    for k, words in ORD.items():
        if any(w in n for w in words):
            return k
    return None

def principled(mat):
    if mat and mat.use_nodes:
        for n in mat.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                return n
    return None

def base_color(mat):
    if mat is None: return None
    p = principled(mat)
    return tuple(p.inputs['Base Color'].default_value) if p else tuple(mat.diffuse_color)

def classify(rgba):
    if rgba is None: return 'gold'
    h, s, v = colorsys.rgb_to_hsv(*rgba[:3])
    if s < 0.15: return 'skip'
    if 0.42 <= h <= 0.58: return 'crystal'
    if 0.06 <= h <= 0.18: return 'accent'
    return 'gold'

def set_input(node, names, value):
    for n in names:
        if n in node.inputs:
            node.inputs[n].default_value = value; return

def make_mat(name, color, metallic, rough, emit=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (300, 0)
    p = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(p.outputs['BSDF'], out.inputs['Surface'])
    p.inputs['Base Color'].default_value = color
    p.inputs['Metallic'].default_value = metallic
    p.inputs['Roughness'].default_value = rough
    if emit > 0:
        set_input(p, ['Emission Color', 'Emission'], color)
        set_input(p, ['Emission Strength'], emit)
    mat.diffuse_color, mat.metallic, mat.roughness = color, metallic, rough
    return mat

def is_crystal(o):
    return any(s.material and (s.material.name == 'GD_TurkisGlod' or classify(base_color(s.material)) == 'crystal')
               for s in o.material_slots)

def world_verts(o):
    return [o.matrix_world @ v.co for v in o.data.vertices]

def set_origin_world(o, p_world):
    """Flytter objektets origin til p_world uten å flytte geometrien."""
    if o.type != 'MESH' or o.data.users > 1: return
    local = o.matrix_world.inverted() @ p_world
    o.data.transform(Matrix.Translation(-local))
    o.matrix_world.translation = p_world

scene = bpy.context.scene
dragon = [o for o in bpy.context.selected_objects if o.type in {'MESH', 'CURVE'}]
if not dragon:
    raise Exception("Velg dragedelene først (klikk dem, Shift-klikk for flere), og kjør igjen.")
dragon_mesh = [o for o in dragon if o.type == 'MESH' and not is_crystal(o)]
print("Valgte objekter:", [o.name for o in dragon])

# ---------- 1. GULL ----------
if GJOR_GULL:
    MATS = {'gold': make_mat('GD_Gull', GULL, 1.0, GULL_RUHET),
            'accent': make_mat('GD_AntikkGull', ANTIKK_GULL, 1.0, 0.35),
            'crystal': make_mat('GD_TurkisGlod', TURKIS, 0.0, 0.05, GLOD_STYRKE)}
    alle = set(dragon) | {o for o in scene.objects if o.type == 'MESH' and is_crystal(o)}
    for o in alle:
        if not o.material_slots:
            k = classify(tuple(o.color))
            if k != 'skip': o.data.materials.append(MATS[k])
            continue
        for s in o.material_slots:
            if s.material and s.material.name.startswith('GD_'): continue
            k = classify(base_color(s.material))
            if k != 'skip': s.material = MATS[k]
    w = scene.world
    if w and w.use_nodes and w.node_tree.nodes.get('Background'):
        bg = w.node_tree.nodes['Background'].inputs['Strength']
        bg.default_value = max(bg.default_value, 1.5)
    if hasattr(getattr(scene, 'eevee', None), 'use_bloom'):
        scene.eevee.use_bloom = True

# Senter og bunn av dragen (verdenskoordinater)
pts = [p for o in dragon_mesh for p in world_verts(o)]
center = sum(pts, Vector()) / len(pts)
bunn_for = min(p.z for p in pts)

# ---------- 2. BABY ----------
funnet = {k: [] for k in ORD}
for o in dragon_mesh:
    k = kind_by_name(o)
    if k: funnet[k].append(o)
print("Gjenkjent:", {k: [o.name for o in v] for k, v in funnet.items()})

if GJOR_BABY:
    def naermest_kropp(o):
        vs = world_verts(o)
        return min(vs, key=lambda p: (p - center).length)
    for o in funnet['head']:
        set_origin_world(o, naermest_kropp(o)); o.scale *= HODE
    for o in funnet['wing']:
        set_origin_world(o, naermest_kropp(o)); o.scale *= VINGE
    for o in funnet['horn']:
        set_origin_world(o, naermest_kropp(o)); o.scale *= HORN
    for o in funnet['leg']:
        vs = world_verts(o); topp = max(vs, key=lambda p: p.z)
        set_origin_world(o, topp)
        o.scale = (o.scale.x * 1.25, o.scale.y * 1.25, o.scale.z * BEIN_LENGDE)
    if not any(funnet.values()):
        print("Fant ingen deler med navn som head/wing/leg/horn. Hele dragen blir bare mindre. "
              "Gi delene navn (f.eks. 'Head', 'Wing.L') og kjør igjen for babyform.")

# Rigg: en tom 'BabyDragon' som alt henger i
rig = bpy.data.objects.get('BabyDragon_Rig')
if rig is None:
    rig = bpy.data.objects.new('BabyDragon_Rig', None)
    scene.collection.objects.link(rig)
    rig.location = (center.x, center.y, bunn_for)
    for o in dragon:
        if o.parent is None or o.parent not in dragon:
            mw = o.matrix_world.copy(); o.parent = rig; o.matrix_world = mw
if GJOR_BABY:
    rig.scale = (BABY_STORRELSE,) * 3
    bpy.context.view_layer.update()
    # sett føttene ned på bakken igjen
    ny_bunn = min(p.z for o in dragon_mesh for p in world_verts(o))
    rig.location.z += bunn_for - ny_bunn
    bpy.context.view_layer.update()

# ---------- 3. ANIMASJON ----------
def get_fc(obj, path, index):
    act = obj.animation_data.action
    if hasattr(act, 'fcurves'):            # Blender 3.x - 4.x
        return act.fcurves.find(path, index=index)
    from bpy_extras import anim_utils      # Blender 5.x
    cb = anim_utils.action_get_channelbag_for_slot(act, obj.animation_data.action_slot)
    return cb.fcurves.find(path, index=index)

def loop(fc):
    for k in fc.keyframe_points: k.interpolation = 'BEZIER'
    if not any(m.type == 'CYCLES' for m in fc.modifiers): fc.modifiers.new('CYCLES')

def key_sine(obj, path, index, base, amp, phase=0.0, steps=8):
    for i in range(steps + 1):
        f = 1 + LOOP_FRAMES * i / steps
        val = base + amp * math.sin(2 * math.pi * i / steps + phase)
        getattr(obj, path)[index] = val
        obj.keyframe_insert(path, index=index, frame=f)
    loop(get_fc(obj, path, index))

if GJOR_ANIM:
    scene.frame_start, scene.frame_end = 1, LOOP_FRAMES
    if scene.render.fps not in (24, 25, 30): scene.render.fps = 24
    # pust / svev for hele babyen
    key_sine(rig, 'location', 2, rig.location.z, 0.06 * BABY_STORRELSE)
    key_sine(rig, 'rotation_euler', 0, 0.0, math.radians(2), phase=math.pi / 2)
    # vingeslag (venstre/høyre speilvendt)
    ax = 'XYZ'.index(VINGE_AKSE)
    for o in funnet['wing']:
        side = 1 if (o.matrix_world.translation.x >= center.x) else -1
        o.rotation_mode = 'XYZ'
        key_sine(o, 'rotation_euler', ax, o.rotation_euler[ax], side * math.radians(VINGE_GRADER))
    # hodet nikker litt
    for o in funnet['head']:
        key_sine(o, 'rotation_euler', 0, o.rotation_euler[0], math.radians(4), phase=math.pi)
    # krystaller: roterer og svever
    for i, o in enumerate(o for o in scene.objects if o.type == 'MESH' and is_crystal(o) and o not in dragon_mesh):
        z0, r0 = o.location.z, o.rotation_euler[2]
        for f, a in ((1, 0), (1 + LOOP_FRAMES, 2 * math.pi)):
            o.rotation_euler[2] = r0 + a; o.keyframe_insert('rotation_euler', index=2, frame=f)
        fc = get_fc(o, 'rotation_euler', 2)
        for k in fc.keyframe_points: k.interpolation = 'LINEAR'
        fc.modifiers.new('CYCLES')  # roterer evig
        o.rotation_euler[2] = r0
        key_sine(o, 'location', 2, z0, 0.08, phase=i * 0.9)

for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        area.spaces[0].shading.type = 'MATERIAL'
scene.frame_set(1)
print("Baby Golden Dragon ferdig! Trykk Mellomrom i 3D-vinduet for å spille av.")
