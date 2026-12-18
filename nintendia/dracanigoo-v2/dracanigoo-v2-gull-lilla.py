# DracanigoO v2 - Gull & Lilla (basert pa dracanigoo.py, originalen er urort)
# Kjor: blender -b -P dracanigoo-v2-gull-lilla.py -- --out . --render
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()

def mat(name, rgb, metal=0.2, rough=0.35, emit=0.0, scales=0.0, glass=False):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if scales > 0:
        # Scale pattern: Voronoi distance drives a bump on the normal
        vor = nt.nodes.new("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = scales
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.35
        nt.links.new(vor.outputs["Distance"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
        # Roughness variation from noise
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 6
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = rough * 0.6
        mr.inputs["To Max"].default_value = rough * 1.6
        nt.links.new(noise.outputs["Fac"], mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], b.inputs["Roughness"])
    if glass:
        tkey = "Transmission Weight" if "Transmission Weight" in b.inputs else "Transmission"
        b.inputs[tkey].default_value = 1.0
        b.inputs["IOR"].default_value = 2.0
    if emit > 0:
        key = "Emission Color" if "Emission Color" in b.inputs else "Emission"
        b.inputs[key].default_value = (*rgb, 1)
        b.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*rgb, 1)
    return m

M = {}
def materials():
    # v2 Gull & Lilla: gold scales, amethyst belly/wings, violet glow
    M["body"]  = mat("DR2_Gull_Kropp",  (1.00, 0.74, 0.30), 1.0, 0.20, scales=55)
    M["belly"] = mat("DR2_Lilla_Buk",   (0.36, 0.10, 0.62), 0.85, 0.28, scales=25)
    M["gold"]  = mat("DR2_Gull_Blank",  (1.00, 0.82, 0.42), 1.0, 0.06)
    M["wing"]  = mat("DR2_Ametyst_Vinge", (0.28, 0.06, 0.58), 0.7, 0.26, emit=0.25, scales=12)
    M["eye"]   = mat("DR2_Oye",         (0.78, 0.35, 1.00), 0.0, 0.2, emit=30)
    M["cryst"] = mat("DR2_Ametyst",     (0.72, 0.40, 1.00), 0.0, 0.02, glass=True)
    M["base"]  = mat("DR2_Sokkel",      (0.06, 0.02, 0.10), 0.3, 0.15)
    M["ring"]  = mat("DR2_Gloderinger", (1.00, 0.62, 0.15), 1.0, 0.1, emit=2.5)

PARTS = {k: [] for k in ("body", "belly", "gold", "wing", "eye", "cryst", "base", "ring")}
def add_mesh(key, verts, faces):
    PARTS[key].append((verts, faces))

def frame(d):
    d = d.normalized()
    up = Vector((0, 0, 1)) if abs(d.z) < 0.95 else Vector((1, 0, 0))
    x = d.cross(up).normalized()
    y = x.cross(d).normalized()
    return x, y

def tube(key, pts, radii, sides=6, squash=1.0, cap=True):
    verts, faces = [], []
    n = len(pts)
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])
        x, y = frame(d)
        r = radii[i]
        for s in range(sides):
            a = 2 * math.pi * s / sides + (math.pi / sides if i % 2 else 0)
            verts.append(tuple(p + x * math.cos(a) * r + y * math.sin(a) * r * squash))
    for i in range(n - 1):
        for s in range(sides):
            a, b = i * sides + s, i * sides + (s + 1) % sides
            c, d_ = a + sides, b + sides
            faces += [(a, b, d_), (a, d_, c)]
    if cap:
        verts.append(tuple(pts[0]));  c0 = len(verts) - 1
        verts.append(tuple(pts[-1])); c1 = len(verts) - 1
        last = (n - 1) * sides
        for s in range(sides):
            faces.append((c0, (s + 1) % sides, s))
            faces.append((c1, last + s, last + (s + 1) % sides))
    add_mesh(key, verts, faces)

def spike(key, base, tip, r, sides=4):
    x, y = frame(tip - base)
    verts = [tuple(base + x * math.cos(2 * math.pi * s / sides) * r + y * math.sin(2 * math.pi * s / sides) * r)
             for s in range(sides)] + [tuple(tip), tuple(base)]
    t, b = sides, sides + 1
    faces = [(s, (s + 1) % sides, t) for s in range(sides)] + [((s + 1) % sides, s, b) for s in range(sides)]
    add_mesh(key, verts, faces)

def crystal(key, c, h, r, tilt=(0, 0)):
    rot = Matrix.Rotation(tilt[0], 3, "X") @ Matrix.Rotation(tilt[1], 3, "Y")
    up = rot @ Vector((0, 0, 1))
    spike(key, c, c + up * h * 0.75, r, 6)
    spike(key, c, c - up * h * 0.25, r, 6)

def bez(ctrl, t):
    p = list(ctrl)
    while len(p) > 1:
        p = [p[i].lerp(p[i + 1], t) for i in range(len(p) - 1)]
    return p[0]

def build_dragon():
    V = Vector
    ctrl = [V((-5.2, 1.4, 0.5)), V((-4.0, -1.2, 0.4)), V((-2.2, 0.4, 1.2)),
            V((-0.6, 0, 1.7)), V((0.9, 0, 1.9)), V((1.7, 0, 3.0)), V((2.2, 0, 3.9))]
    N = 34
    spine = [bez(ctrl, i / (N - 1)) for i in range(N)]
    def rad(t):
        if t < 0.45: return 0.06 + 0.62 * (t / 0.45) ** 1.4
        if t < 0.70: return 0.68 + 0.08 * math.sin((t - 0.45) / 0.25 * math.pi)
        return 0.68 - 0.36 * ((t - 0.70) / 0.30)
    radii = [rad(i / (N - 1)) for i in range(N)]
    tube("body", spine, radii, sides=10, squash=0.85)
    belly = [p + V((0, 0, -0.22 * r / 0.7)) for p, r in zip(spine, radii)]
    tube("belly", belly[9:30], [r * 0.78 for r in radii[9:30]], sides=7, squash=0.7)
    for i in range(6, N - 2, 2):
        p, r = spine[i], radii[i]
        d = (spine[i + 1] - spine[i - 1]).normalized()
        upv = V((0, 0, 1)) - d * d.z
        spike("gold", p + upv.normalized() * r * 0.8, p + upv.normalized() * (r * 0.8 + 0.18 + r * 0.45) - d * 0.15, 0.09 + r * 0.08)
    neck = spine[-1]
    hd = V((1, 0, 0.35)).normalized()
    snout = [neck + hd * k for k in (0.0, 0.35, 0.75, 1.15, 1.45)]
    tube("body", snout, [0.36, 0.40, 0.33, 0.24, 0.12], sides=6, squash=0.75)
    jaw = [neck + V((0.1, 0, -0.22)) + V((1, 0, 0.05)).normalized() * k for k in (0, 0.5, 1.0, 1.25)]
    tube("belly", jaw, [0.22, 0.2, 0.14, 0.06], sides=5, squash=0.6)
    for side in (1, -1):
        e = neck + hd * 0.55 + V((0, 0.26 * side, 0.18))
        crystal("eye", e, 0.16, 0.07, (math.pi / 2 * side, 0))
        h0 = neck + hd * 0.2 + V((0, 0.2 * side, 0.25))
        hornpts = [h0 + V((-0.35 * k, 0.12 * side * k, 0.55 * k - 0.12 * k * k)) for k in (0, 0.5, 1.0, 1.5, 2.0)]
        tube("gold", hornpts, [0.11, 0.09, 0.07, 0.04, 0.005], sides=5)
        spike("gold", h0 + V((0.05, 0.05 * side, -0.05)), h0 + V((-0.6, 0.45 * side, -0.05)), 0.05)
        for k in (0.5, 0.8, 1.05):
            tb = jaw[0] + V((1, 0, 0.05)).normalized() * k + V((0, 0.12 * side, 0.08))
            spike("gold", tb, tb + V((0.02, 0, 0.13)), 0.025, 3)
    for side in (1, -1):
        for hip_i, fw in ((20, 1), (12, -1)):
            hip = spine[hip_i] + V((0, 0.45 * side, -0.15))
            knee = hip + V((0.35 * fw, 0.35 * side, -0.75))
            foot = V((knee.x + 0.15 * fw, knee.y + 0.05 * side, 0.12))
            tube("body", [hip, knee, foot], [0.28, 0.17, 0.13], sides=5)
            for c in (-0.12, 0, 0.12):
                spike("gold", foot + V((0.05, c, -0.05)), foot + V((0.35, c * 1.6, -0.1)), 0.04, 3)
    shoulder_i = 22
    for side in (1, -1):
        s = spine[shoulder_i] + V((0, 0.5 * side, 0.45))
        elbow = s + V((-0.4, 1.7 * side, 1.4))
        wrist = elbow + V((-0.9, 1.6 * side, 0.9))
        tube("body", [s, elbow, wrist], [0.17, 0.12, 0.08], sides=5)
        tips = [wrist + V((0.6, 1.4 * side, 0.6)), wrist + V((-0.4, 2.0 * side, -0.4)),
                wrist + V((-1.5, 1.7 * side, -1.4)), wrist + V((-2.4, 0.9 * side, -2.1))]
        anchors = [wrist] + tips + [spine[11] + V((0, 0.55 * side, 0.3))]
        for t in tips:
            tube("gold", [wrist, t], [0.05, 0.01], sides=4, cap=False)
            spike("gold", t, t + (t - wrist).normalized() * 0.35, 0.04, 3)
        verts = [tuple(s), tuple(elbow), tuple(wrist)] + [tuple(t) for t in tips] + [tuple(anchors[-1])]
        f = [(0, 1, 2), (2, 3, 4), (2, 4, 5), (2, 5, 6), (2, 6, 7), (0, 2, 7)]
        if side < 0:
            f = [tuple(reversed(x)) for x in f]
        vv = [Vector(v) for v in verts]
        nf = []
        for a, b, c in f:
            m = (vv[a] + vv[b] + vv[c]) / 3 + V((0, 0, -0.25))
            vv.append(m); mi = len(vv) - 1
            nf += [(a, b, mi), (b, c, mi), (c, a, mi)]
        add_mesh("wing", [tuple(v) for v in vv], nf)
    tip = spine[0]
    tdir = (spine[0] - spine[2]).normalized()
    crystal("cryst", tip + tdir * 0.25, 0.9, 0.16, (0.0, -math.pi / 2 + 0.3))
    crystal("cryst", tip + tdir * 0.1 + V((0, 0.15, 0.1)), 0.55, 0.1, (0.6, -1.2))
    crystal("cryst", tip + tdir * 0.1 + V((0, -0.15, 0.1)), 0.55, 0.1, (-0.6, -1.2))
    chest = spine[25] + V((0.35, 0, -0.35))
    crystal("cryst", chest, 0.55, 0.18, (0, 0.9))
    R = 4.2
    hexv = [(R * math.cos(math.pi / 3 * k), R * math.sin(math.pi / 3 * k), 0) for k in range(6)]
    hexv += [(x * 1.06, y * 1.06, -0.35) for x, y, _ in hexv]
    hexf = [(0, 1, 2, 3, 4, 5)] + [(k, k + 6, (k + 1) % 6 + 6, (k + 1) % 6) for k in range(6)]
    PARTS["base"].append((hexv, hexf))
    for k in range(7):
        a = 2 * math.pi * k / 7
        rr = R * 0.95 if k == 0 else R * 0.5
        cx, cy = (0, 0) if k == 0 else (rr * math.cos(a), rr * math.sin(a))
        ring = [V((cx + rr * math.cos(2 * math.pi * j / 48), cy + rr * math.sin(2 * math.pi * j / 48), 0.03)) for j in range(49)]
        for j in range(48):
            tube("ring", [ring[j], ring[j + 1]], [0.03, 0.03], sides=4, cap=False)
    for k in range(9):
        a = 2 * math.pi * k / 9 + 0.3
        crystal("cryst", V((5.3 * math.cos(a), 5.3 * math.sin(a), 1.2 + 1.4 * math.sin(k * 1.7))),
                0.7 + 0.25 * (k % 3), 0.18, (0.3 * math.sin(k), 0.3 * math.cos(k)))

def assemble():
    root = bpy.data.objects.new("DracanigoO", None)  # v2
    bpy.context.collection.objects.link(root)
    for key, chunks in PARTS.items():
        if not chunks:
            continue
        verts, faces = [], []
        for v, f in chunks:
            o = len(verts)
            verts += v
            faces += [tuple(i + o for i in fc) for fc in f]
        me = bpy.data.meshes.new("DR_" + key)
        me.from_pydata(verts, [], faces)
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if key not in ("wing",)])
        bm.to_mesh(me); bm.free()
        me.update()
        smooth = key in ("body", "belly", "wing")
        for p in me.polygons:
            p.use_smooth = smooth
        me.materials.append(M[key])
        ob = bpy.data.objects.new("DracanigoO_" + key, me)
        ob.parent = root
        bpy.context.collection.objects.link(ob)
        if key in ("body", "belly"):
            sub = ob.modifiers.new("Glatt", "SUBSURF")
            sub.levels = 2
            sub.render_levels = 3
    return root

def stage():
    sc = bpy.context.scene
    w = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.05, 0.02, 0.08, 1)
    bg.inputs[1].default_value = 1.0
    try:
        # Vertical studio gradient behind the dragon
        wn = w.node_tree.nodes
        tc = wn.new("ShaderNodeTexCoord")
        mp = wn.new("ShaderNodeMapping")
        mp.inputs["Rotation"].default_value = (0, math.pi / 2, 0)
        gr = wn.new("ShaderNodeTexGradient")
        cr = wn.new("ShaderNodeValToRGB")
        cr.color_ramp.elements[0].color = (0.012, 0.004, 0.025, 1)
        cr.color_ramp.elements[1].position = 0.45
        cr.color_ramp.elements[1].color = (0.30, 0.12, 0.48, 1)
        wl = w.node_tree.links
        wl.new(tc.outputs["Generated"], mp.inputs["Vector"])
        wl.new(mp.outputs["Vector"], gr.inputs["Vector"])
        wl.new(gr.outputs["Color"], cr.inputs["Fac"])
        wl.new(cr.outputs["Color"], bg.inputs[0])
    except Exception as e:
        print("Gradient skipped:", e)
    def light(name, kind, loc, energy, col, size=None):
        ld = bpy.data.lights.new(name, kind); ld.energy = energy; ld.color = col
        if size: ld.size = size
        lo = bpy.data.objects.new(name, ld); lo.location = loc
        sc.collection.objects.link(lo)
        return lo
    light("Key", "AREA", (6, -6, 9), 3500, (1.0, 0.86, 0.62), 6)
    light("Rim", "AREA", (-7, 5, 6), 4200, (0.62, 0.30, 1.0), 5)
    light("Fill", "AREA", (8, 6, 2), 1400, (0.80, 0.55, 1.0), 6)
    light("Top", "AREA", (0, 0, 12), 1500, (1.0, 1.0, 1.0), 8)
    # Area lights point down -Z by default; aim key/rim/fill at the dragon
    for n in ("Key", "Rim", "Fill"):
        lo = bpy.data.objects[n]
        tc_ = lo.constraints.new("TRACK_TO")
        tc_.target = None
    tgt_l = bpy.data.objects.new("LightTarget", None); tgt_l.location = (0, 0, 1.5)
    sc.collection.objects.link(tgt_l)
    for n in ("Key", "Rim", "Fill"):
        bpy.data.objects[n].constraints[-1].target = tgt_l
    cd = bpy.data.cameras.new("Cam"); cd.lens = 40
    cam = bpy.data.objects.new("Cam", cd)
    cam.location = (11.5, -11.5, 6.5)
    sc.collection.objects.link(cam)
    tgt = bpy.data.objects.new("CamTarget", None); tgt.location = (-0.4, 0, 2.0)
    sc.collection.objects.link(tgt)
    c = cam.constraints.new("TRACK_TO"); c.target = tgt
    sc.camera = cam
    root = bpy.data.objects["DracanigoO"]
    sc.frame_start, sc.frame_end = 1, 240
    root.rotation_euler = (0, 0, 0); root.keyframe_insert("rotation_euler", frame=1)
    root.rotation_euler = (0, 0, 2 * math.pi); root.keyframe_insert("rotation_euler", frame=241)
    try:
        for fc in root.animation_data.action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"
    except Exception:
        pass
    sc.frame_set(1)

def main():
    clear_scene()
    materials()
    build_dragon()
    assemble()
    stage()
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if "--out" in argv:
        out = argv[argv.index("--out") + 1]
        os.makedirs(out, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "dracanigoo-v2-gull-lilla.blend"))
        bpy.ops.export_scene.gltf(filepath=os.path.join(out, "dracanigoo-v2-gull-lilla.glb"),
                                  export_format="GLB", export_animations=False, export_lights=False,
                                  export_cameras=False)
        if "--render" in argv:
            sc = bpy.context.scene
            sc.render.engine = "CYCLES"
            sc.cycles.samples = 128
            sc.cycles.use_denoising = True
            try:
                sc.view_settings.view_transform = "AgX"
                sc.view_settings.look = "AgX - Punchy"
            except Exception as e:
                print("Color look skipped:", e)
            try:
                prefs = bpy.context.preferences.addons["cycles"].preferences
                for dev_type in ("OPTIX", "CUDA", "HIP"):
                    try:
                        prefs.compute_device_type = dev_type
                        prefs.get_devices()
                        gpus = [d for d in prefs.devices if d.type == dev_type]
                        if gpus:
                            for d in prefs.devices:
                                d.use = d.type == dev_type
                            sc.cycles.device = "GPU"
                            print("GPU render:", dev_type)
                            break
                    except Exception:
                        continue
            except Exception as e:
                print("GPU setup skipped:", e)
            sc.render.resolution_x, sc.render.resolution_y = 1600, 1000
            sc.render.filepath = os.path.join(out, "dracanigoo-v2-gull-lilla.png")
            bpy.ops.render.render(write_still=True)
    print("DracanigoO v2 Gull & Lilla ferdig!")

main()
