# NINTENDIA DRAGER — Unreal Engine 5 (Python Editor Script)
# Bygger tre originale Nintendia-drager av Unreals egne grunnformer,
# lager gull/lilla/krystall-materialer, og en Level Sequence der dragene
# flyr i ring rundt den glødende Nintendia-sfæren med vingeslag, pust og halesving.
#
# Slik kjører du: Tools > Execute Python Script...  (eller File > Execute Python Script)
# Kjør gjerne igjen når du har endret noe: gamle drager slettes og bygges på nytt.
#
# Dragene:
#   GULLUNGE  – baby golden dragon (stort hode, små vinger, gull + turkis krystall)
#   AKKANI    – stor kosmisk lilla drage med gulldetaljer
#   ZYNOXIOUS – rask turkis krystalldrage som flyr motsatt vei

import math
import unreal

# ---------------- Innstillinger ----------------
SENTER      = unreal.Vector(0, 0, 400)  # hvor sfæren og dragene er (cm)
SFAERE_STR  = 2.4                       # størrelse på Nintendia-sfæren (1 = 1 meter)
FPS         = 30
LOOP_SEK    = 20                         # én runde rundt sfæren
VINGESLAG_FRAMES = 30                    # ett vingeslag (opp + ned)
MAPPE       = "/Game/NintendiaDrager"
OUTLINER    = "Nintendia_Drager"
LAGE_ANIMASJON = True

# navn, radius(cm), høyde, retning(+1/-1), runder per loop, skala, baby, kropp, detalj, øye/krystall
DRAGER = [
    ("Gullunge",  520,  60, +1, 1, 0.65, True,  "Gull",       "Krystall",   "Krystall"),
    ("Akkani",    800, 180, +1, 1, 1.25, False, "Lilla",      "Gull",       "Gull_Glod"),
    ("ZynoXiouS", 650, -80, -1, 2, 0.90, False, "Krystall",   "Gull",       "Lilla_Glod"),
]

# farge(RGB 0-1), metallic, roughness, glød-styrke
MATERIALER = {
    "Gull":       ((1.00, 0.70, 0.20), 1.0, 0.22, 0.0),
    "Lilla":      ((0.36, 0.12, 0.75), 0.4, 0.35, 0.0),
    "Krystall":   ((0.05, 0.85, 0.80), 0.2, 0.08, 4.0),
    "Gull_Glod":  ((1.00, 0.72, 0.25), 1.0, 0.20, 6.0),
    "Lilla_Glod": ((0.60, 0.25, 1.00), 0.2, 0.10, 6.0),
    "Sfaere":     ((0.55, 0.30, 1.00), 0.0, 0.05, 12.0),
    "Ring":       ((1.00, 0.75, 0.30), 1.0, 0.15, 8.0),
}
# -----------------------------------------------

SPHERE   = "/Engine/BasicShapes/Sphere.Sphere"
CUBE     = "/Engine/BasicShapes/Cube.Cube"
CYLINDER = "/Engine/BasicShapes/Cylinder.Cylinder"
CONE     = "/Engine/BasicShapes/Cone.Cone"

actors_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
MEL = unreal.MaterialEditingLibrary
EAL = unreal.EditorAssetLibrary


def V(x, y, z):
    return unreal.Vector(x, y, z)


def R(pitch=0, yaw=0, roll=0):
    return unreal.Rotator(roll=roll, pitch=pitch, yaw=yaw)


# ---------------- Materialer ----------------
def lag_master():
    path = MAPPE + "/M_Drage"
    if EAL.does_asset_exist(path):
        return unreal.load_asset(path)
    m = asset_tools.create_asset("M_Drage", MAPPE, unreal.Material, unreal.MaterialFactoryNew())

    farge = MEL.create_material_expression(m, unreal.MaterialExpressionVectorParameter, -600, -200)
    farge.set_editor_property("parameter_name", "Farge")
    farge.set_editor_property("default_value", unreal.LinearColor(1, 0.7, 0.2, 1))
    MEL.connect_material_property(farge, "", unreal.MaterialProperty.MP_BASE_COLOR)

    for navn, prop, y, val in (("Metall", unreal.MaterialProperty.MP_METALLIC, 0, 1.0),
                               ("Ruhet", unreal.MaterialProperty.MP_ROUGHNESS, 100, 0.25)):
        s = MEL.create_material_expression(m, unreal.MaterialExpressionScalarParameter, -600, y)
        s.set_editor_property("parameter_name", navn)
        s.set_editor_property("default_value", val)
        MEL.connect_material_property(s, "", prop)

    glod = MEL.create_material_expression(m, unreal.MaterialExpressionScalarParameter, -600, 250)
    glod.set_editor_property("parameter_name", "Glod")
    glod.set_editor_property("default_value", 0.0)
    gange = MEL.create_material_expression(m, unreal.MaterialExpressionMultiply, -300, 200)
    MEL.connect_material_expressions(farge, "", gange, "A")
    MEL.connect_material_expressions(glod, "", gange, "B")
    MEL.connect_material_property(gange, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    return m


def lag_materialer():
    master = lag_master()
    ut = {}
    for navn, (rgb, metall, ruhet, glod) in MATERIALER.items():
        path = MAPPE + "/MI_" + navn
        if EAL.does_asset_exist(path):
            mi = unreal.load_asset(path)
        else:
            mi = asset_tools.create_asset("MI_" + navn, MAPPE, unreal.MaterialInstanceConstant,
                                          unreal.MaterialInstanceConstantFactoryNew())
        MEL.set_material_instance_parent(mi, master)
        MEL.set_material_instance_vector_parameter_value(mi, "Farge", unreal.LinearColor(rgb[0], rgb[1], rgb[2], 1))
        MEL.set_material_instance_scalar_parameter_value(mi, "Metall", metall)
        MEL.set_material_instance_scalar_parameter_value(mi, "Ruhet", ruhet)
        MEL.set_material_instance_scalar_parameter_value(mi, "Glod", glod)
        MEL.update_material_instance(mi)
        EAL.save_loaded_asset(mi)
        ut[navn] = mi
    return ut


# ---------------- Bygging ----------------
MESHES = {}


def mesh(path):
    if path not in MESHES:
        MESHES[path] = unreal.load_asset(path)
    return MESHES[path]


def spawn(label, loc, rot=None, scale=None, mesh_path=None, mat=None, parent=None, folder=OUTLINER):
    a = actors_sub.spawn_actor_from_class(unreal.StaticMeshActor, loc, rot or R())
    a.set_actor_label(label)
    smc = a.static_mesh_component
    smc.set_mobility(unreal.ComponentMobility.MOVABLE)
    if mesh_path:
        smc.set_static_mesh(mesh(mesh_path))
        if mat:
            smc.set_material(0, mat)
    else:
        smc.set_editor_property("hidden_in_game", True)
    if scale:
        a.set_actor_scale3d(scale)
    if parent:
        a.attach_to_actor(parent, "", unreal.AttachmentRule.KEEP_WORLD,
                          unreal.AttachmentRule.KEEP_WORLD, unreal.AttachmentRule.KEEP_WORLD, False)
    a.set_folder_path(folder)
    return a


def bygg_drage(navn, rot_world, baby, kropp, detalj, oye, mats, folder):
    """Bygger dragen med nesen mot +X rundt punktet rot_world. Returnerer (root, deler-til-animasjon)."""
    O = rot_world
    K, D, E = mats[kropp], mats[detalj], mats[oye]
    root = spawn(navn, O, folder=folder)

    def p(label, x, y, z, sx, sy, sz, m, rot=None, mat=K, parent=None):
        return spawn(f"{navn}_{label}", O + V(x, y, z), rot, V(sx, sy, sz), m, mat, parent or root, folder)

    hode_s = 1.35 if baby else 1.0
    vinge_s = 0.65 if baby else 1.0

    # kropp + mage
    p("Kropp", 0, 0, 0, 2.2, 1.15, 1.05, SPHERE)
    p("Mage", 15, 0, -18, 1.7, 0.9, 0.7, SPHERE, mat=D)
    # hals
    p("Hals", 105, 0, 55, 0.42, 0.42, 1.1, CYLINDER, R(pitch=-45))
    # hode-gruppe (pivot for nikking)
    hode = spawn(f"{navn}_HodePivot", O + V(140, 0, 95), parent=root, folder=folder)
    hx, hz = 165, 105
    h = hode_s
    p("Hode", hx, 0, hz, 0.95 * h, 0.8 * h, 0.72 * h, SPHERE, parent=hode)
    p("Snute", hx + 50 * h, 0, hz - 12 * h, 0.75 * h, 0.5 * h, 0.4 * h, SPHERE, parent=hode)
    p("Nesebor", hx + 80 * h, 0, hz - 6 * h, 0.12 * h, 0.3 * h, 0.1 * h, SPHERE, mat=D, parent=hode)
    for side in (-1, 1):
        p(f"Oye{side}", hx + 28 * h, side * 30 * h, hz + 12 * h, 0.18 * h, 0.14 * h, 0.2 * h, SPHERE, mat=E, parent=hode)
        p(f"Horn{side}", hx - 25 * h, side * 22 * h, hz + 42 * h, 0.18, 0.18, 0.65 * (0.6 if baby else 1.0),
          CONE, R(pitch=55, roll=-side * 15), mat=D, parent=hode)
    # rygg-pigger
    for i, x in enumerate((70, 30, -10, -50, -90)):
        s = (0.32 if baby else 0.45) * (1 - i * 0.08)
        p(f"Pigg{i}", x, 0, 55 - i * 3, s * 0.5, s * 0.3, s, CONE, R(pitch=25), mat=D)
    # bein
    for i, (x, side) in enumerate(((60, -1), (60, 1), (-60, -1), (-60, 1))):
        lengde = 0.45 if baby else 0.7
        p(f"Bein{i}", x, side * 42, -55 - lengde * 30, 0.3, 0.3, lengde, CYLINDER)
        p(f"Klo{i}", x + 12, side * 42, -60 - lengde * 60, 0.35, 0.28, 0.15, SPHERE, mat=D)
    # hale (pivot for sving)
    hale = spawn(f"{navn}_HalePivot", O + V(-100, 0, 0), parent=root, folder=folder)
    for i in range(5):
        s = 0.75 * (1 - i * 0.15)
        p(f"Hale{i}", -125 - i * 55, 0, -i * 8, s, s, s * 0.9, SPHERE, parent=hale)
    p("HaleTupp", -125 - 5 * 55, 0, -38, 0.3, 0.3, 0.6, CONE, R(pitch=90), mat=D, parent=hale)
    # vinger (pivot i skulderen, slår opp og ned)
    vinger = []
    for side in (-1, 1):
        piv = spawn(f"{navn}_Vinge{side}Pivot", O + V(25, side * 45, 45), parent=root, folder=folder)
        w = vinge_s
        p(f"Vinge{side}_Bein", 25, side * (45 + 110 * w), 50, 0.12, 0.12, 2.2 * w, CYLINDER,
          R(roll=90), mat=D, parent=piv)
        p(f"Vinge{side}_Hud", -15, side * (45 + 100 * w), 45, 1.0 * w, 2.0 * w, 0.03, CUBE,
          R(yaw=-side * 18), parent=piv)
        p(f"Vinge{side}_Hud2", -70 * w, side * (45 + 70 * w), 45, 0.9 * w, 1.3 * w, 0.03, CUBE,
          R(yaw=-side * 35), parent=piv)
        p(f"Vinge{side}_Klo", 25, side * (45 + 225 * w), 50, 0.1, 0.1, 0.25, CONE, R(roll=-side * 90),
          mat=D, parent=piv)
        vinger.append((piv, side))
    return root, hode, hale, vinger


def slett_gamle():
    for a in actors_sub.get_all_level_actors():
        try:
            if str(a.get_folder_path()).startswith(OUTLINER):
                actors_sub.destroy_actor(a)
        except Exception:
            pass


# ---------------- Animasjon (Level Sequence) ----------------
def kanaler_med_default(seq, actor, ende):
    binding = seq.add_possessable(actor)
    track = binding.add_track(unreal.MovieScene3DTransformTrack)
    sec = track.add_section()
    sec.set_range(0, ende)
    ch = sec.get_all_channels()
    rc = actor.root_component
    loc = rc.get_editor_property("relative_location")
    rot = rc.get_editor_property("relative_rotation")
    sc = rc.get_editor_property("relative_scale3d")
    for c, v in zip(ch, (loc.x, loc.y, loc.z, rot.roll, rot.pitch, rot.yaw, sc.x, sc.y, sc.z)):
        c.set_default(v)
    return ch, (loc.x, loc.y, loc.z, rot.roll, rot.pitch, rot.yaw)


def key_sin(channel, base, amp, periode, ende, fase=0.0):
    steg = max(1, periode // 4)
    f = 0
    while f <= ende:
        channel.add_key(unreal.FrameNumber(f), base + amp * math.sin(2 * math.pi * (f / periode) + fase))
        f += steg


def key_lineaer(channel, start, slutt, ende):
    lin = unreal.MovieSceneKeyInterpolation.LINEAR
    channel.add_key(unreal.FrameNumber(0), start, interpolation=lin)
    channel.add_key(unreal.FrameNumber(ende), slutt, interpolation=lin)


def lag_sekvens(orbiter, drager):
    path = MAPPE + "/LS_DrageFlukt"
    if EAL.does_asset_exist(path):
        EAL.delete_asset(path)
    seq = asset_tools.create_asset("LS_DrageFlukt", MAPPE, unreal.LevelSequence, unreal.LevelSequenceFactoryNew())
    ende = FPS * LOOP_SEK
    seq.set_display_rate(unreal.FrameRate(FPS, 1))
    seq.set_playback_start(0)
    seq.set_playback_end(ende)

    for orb, retning, runder in orbiter:
        ch, base = kanaler_med_default(seq, orb, ende)
        key_lineaer(ch[5], base[5], base[5] + retning * 360 * runder, ende)

    for i, (root, hode, hale, vinger) in enumerate(drager):
        ch, b = kanaler_med_default(seq, root, ende)
        key_sin(ch[2], b[2], 35, VINGESLAG_FRAMES * 2, ende, fase=i)          # svev opp/ned
        ch, b = kanaler_med_default(seq, hode, ende)
        key_sin(ch[4], b[4], 6, VINGESLAG_FRAMES * 4, ende, fase=i)            # nikk
        ch, b = kanaler_med_default(seq, hale, ende)
        key_sin(ch[5], b[5], 14, VINGESLAG_FRAMES * 3, ende, fase=i)           # halesving
        for piv, side in vinger:
            ch, b = kanaler_med_default(seq, piv, ende)
            key_sin(ch[3], b[3], side * 32, VINGESLAG_FRAMES, ende, fase=i)    # vingeslag

    EAL.save_loaded_asset(seq)

    spiller = actors_sub.spawn_actor_from_class(unreal.LevelSequenceActor, SENTER)
    spiller.set_actor_label("Drage_Sekvens")
    spiller.set_folder_path(OUTLINER)
    spiller.set_sequence(seq)
    try:
        s = spiller.get_editor_property("playback_settings")
        loop = unreal.MovieSceneSequenceLoopCount()
        loop.set_editor_property("value", -1)
        s.set_editor_property("loop_count", loop)
        try:
            s.set_editor_property("auto_play", True)
        except Exception:
            spiller.set_editor_property("auto_play", True)
        spiller.set_editor_property("playback_settings", s)
    except Exception as e:
        unreal.log_warning(f"Fikk ikke satt autoplay/loop automatisk ({e}). Sett det i Details på Drage_Sekvens.")
    return seq


# ---------------- Kjør ----------------
def main():
    with unreal.ScopedEditorTransaction("Nintendia Drager"):
        slett_gamle()
        mats = lag_materialer()

        # Nintendia-sfæren med gullringer og lys
        sfaere = spawn("Nintendia_Sfaere", SENTER, scale=V(SFAERE_STR, SFAERE_STR, SFAERE_STR),
                       mesh_path=SPHERE, mat=mats["Sfaere"])
        # tre skrå gullringer av glødende perler rundt sfæren
        r = SFAERE_STR * 85
        for i, (tilt_x, tilt_y) in enumerate(((0, 0), (60, 0), (0, 60))):
            tx, ty = math.radians(tilt_x), math.radians(tilt_y)
            for k in range(36):
                a = 2 * math.pi * k / 36
                x, y, z = r * math.cos(a), r * math.sin(a), 0.0
                y, z = y * math.cos(tx) - z * math.sin(tx), y * math.sin(tx) + z * math.cos(tx)
                x, z = x * math.cos(ty) + z * math.sin(ty), -x * math.sin(ty) + z * math.cos(ty)
                spawn(f"Nintendia_Ring{i}_{k}", SENTER + V(x, y, z), scale=V(0.09, 0.09, 0.09),
                      mesh_path=SPHERE, mat=mats["Ring"], parent=sfaere)
        lys = actors_sub.spawn_actor_from_class(unreal.PointLight, SENTER)
        lys.set_actor_label("Nintendia_Lys")
        lys.set_folder_path(OUTLINER)
        lc = lys.get_component_by_class(unreal.PointLightComponent)
        lc.set_editor_property("intensity", 80000.0)
        lc.set_editor_property("attenuation_radius", 3000.0)
        lc.set_editor_property("light_color", unreal.Color(r=255, g=200, b=140, a=255))

        orbiter, drager = [], []
        for nr, (navn, radius, hoyde, retning, runder, skala, baby, kropp, detalj, oye) in enumerate(DRAGER):
            folder = f"{OUTLINER}/{navn}"
            start = 120 * nr  # sprer dragene rundt sfæren
            orb = spawn(f"{navn}_Bane", SENTER, R(yaw=start), folder=folder)
            vinkel = math.radians(start)
            byggepunkt = SENTER + V(radius * math.cos(vinkel), radius * math.sin(vinkel), hoyde)
            root, hode, hale, vinger = bygg_drage(navn, byggepunkt, baby, kropp, detalj, oye, mats, folder)
            root.set_actor_scale3d(V(skala, skala, skala))
            root.set_actor_rotation(R(yaw=start + 90 * retning, roll=-12 * retning), False)
            root.attach_to_actor(orb, "", unreal.AttachmentRule.KEEP_WORLD,
                                 unreal.AttachmentRule.KEEP_WORLD, unreal.AttachmentRule.KEEP_WORLD, False)
            orbiter.append((orb, retning, runder))
            drager.append((root, hode, hale, vinger))

        if LAGE_ANIMASJON:
            try:
                lag_sekvens(orbiter, drager)
            except Exception as e:
                unreal.log_error(f"Animasjonen feilet, men dragene er bygget: {e}")

    unreal.log("Nintendia-dragene er klare! Trykk Play (Alt+P) for å se dem fly.")


main()
