"""Build editable apartment scenes from the shared layout, in metres."""
import json
from math import atan2, cos, hypot, pi, radians, sin
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
FLOORS = dict(wood="#d7b38c", tile="#dcdedc", bath="#686f74",
              balcony="#a7a39b", rug="#998577")
WOOD, WHITE, DARK, LINEN = "#926949", "#faf7ef", "#353c43", "#dbd2c5"
GLASS = "#9ad9e6"


def read_units():
    for base in (HERE.parent, Path.cwd()):
        path = base / "data/layout.json"
        if path.is_file():
            print("Layout:", path)
            units = json.loads(path.read_text(encoding="utf-8"))["units"]
            return {key: units[key] for key in ("A3", "A1")}
    raise FileNotFoundError("Missing data/layout.json")


def material(color):
    name = "Manting " + color
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    rgb = [v / 255 for v in bytes.fromhex(color.lstrip("#"))]
    linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in rgb]
    alpha = .28 if color == GLASS else 1
    mat.diffuse_color = (*linear, alpha)
    shader.inputs["Base Color"].default_value = (*linear, 1)
    shader.inputs["Alpha"].default_value = alpha
    shader.inputs["Roughness"].default_value = .12 if alpha < 1 else .64
    if alpha < 1:
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
        else:
            mat.blend_method = "BLEND"
    return mat


def frame(collection, label, x, z, angle=0, base_y=0):
    """Local X east, Y north. The vertical coordinate is the part's bottom."""
    c, s = cos(angle), sin(angle)

    def part(w, d, h, color, u=0, v=0, bottom=0, shape="box", turn=0):
        if min(w, d, h) <= 0:
            raise ValueError(f"{label}: invalid dimensions {(w, d, h)}")
        mesh = bpy.ops.mesh
        if shape == "ball":
            mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=.5)
        elif shape in ("disc", "wheel"):
            mesh.primitive_cylinder_add(vertices=32, radius=.5, depth=1)
        else:
            mesh.primitive_cube_add(size=1)
        obj = bpy.context.object
        obj.name = label
        obj.location = (x + c*u - s*v, -z + s*u + c*v, bottom + h/2)
        wheel = shape == "wheel"
        obj.location.z += base_y
        obj.rotation_euler = (pi/2 if wheel else 0, 0, angle + turn)
        obj.scale = (w, h, d) if wheel else (w, d, h)
        obj.data.materials.append(material(color))
        for old in list(obj.users_collection):
            old.objects.unlink(obj)
        collection.objects.link(obj)
    return part


def wall(collection, row, ceiling):
    x, z = row["x1"], row["z1"]
    dx, dz = row["x2"] - x, row["z2"] - z
    length = hypot(dx, dz)
    kind = row.get("kind", "wall")
    h = row.get("h", 1.1 if kind == "low" else ceiling)
    t = row.get("t", .15)
    add = frame(collection, kind, x+dx/2, z+dz/2, atan2(-dz, dx))
    if kind not in ("window", "glass"):
        add(length, t, h, "#efeae1", bottom=row.get("y0", 0))
        return
    sill, lintel = (.9, .35) if kind == "window" else (0, 0)
    if sill:
        add(length, t, sill, WHITE)
        add(length, t, lintel, WHITE, bottom=h-lintel)
    span = h-sill-lintel
    rail = min(.045, length/4, span/4)
    add(length-2*rail, .012, span-2*rail, GLASS, bottom=sill+rail)
    for side in (-1, 1):
        add(rail, t*.68, span, DARK, side*(length-rail)/2, bottom=sill)
        add(length, t*.68, rail, DARK, bottom=sill+(span-rail)*(side+1)/2)


def furniture(collection, row):
    kind = row["type"]
    w, d, h = (row[k] for k in ("w", "d", "h"))
    color = row.get("color") or (WHITE if kind in {
        "fridge", "washer", "sink", "bath", "toilet"} else LINEN)
    add = frame(collection, row.get("label") or kind, row["x"], row["z"], row.get("rot", 0), row.get("baseY", 0))

    # Fractions of the furniture envelope. Front faces local south.
    def p(width, depth, height, paint=color, x=0, y=0, base=0, shape="box"):
        add(width*w, depth*d, height*h, paint, x*w, y*d, base*h, shape)

    sides = (-1, 1)
    if kind == "bed":
        p(1, 1, .39, WOOD)
        p(1, .94, .31, WHITE, y=-.03, base=.39)
        p(1, .06, 1, WOOD, y=.47)
        p(1, .64, .08, base=.70, y=-.18)
        for side in sides:
            p(.43, .22, .2, LINEN, side*.235, .29, .7, "ball")
    elif kind == "sofa":
        p(1, 1, .36)
        p(1, .19, .64, y=.405, base=.36)
        for side in sides:
            p(.11, .81, .39, x=side*.445, y=-.095, base=.36)
            p(.38, .79, .18, x=side*.195, y=-.095, base=.36)
    elif kind in ("table", "desk", "chair"):
        seat = .46 if kind == "chair" else .91
        p(1, 1, .09, base=seat)
        for a in sides:
            for b in sides:
                p(.075, .085, seat, WOOD, a*.43, b*.42)
        if kind == "chair":
            p(1, .09, .45, y=.455, base=.55)
        elif kind == "desk":
            p(.31, .89, .27, WOOD, .31, 0, .64)
    elif kind in ("wardrobe", "fridge", "washer", "counter", "island", "stove"):
        p(1, .94, .93, y=.03)
        p(1, 1, .07, WHITE if kind in ("counter", "island") else color, base=.93)
        if kind == "washer":
            p(.72, .06, .63, DARK, y=-.47, base=.12, shape="wheel")
            p(.55, .02, .47, "#668393", y=-.51, base=.20, shape="wheel")
        elif kind == "stove":
            for side in sides:
                p(.36, .58, .025, DARK, side*.24, base=1, shape="disc")
        elif kind == "fridge":
            p(1, .03, .012, DARK, y=-.45, base=.68)
            p(.04, .05, .32, DARK, .39, -.465, .3)
        else:
            for side in sides:
                p(.49, .03, .88, x=side*.25, y=-.455, base=.035)
                p(.025, .03, .15, DARK, side*.05, -.485, .56)
    elif kind == "shelf":
        for side in sides:
            p(.05, 1, 1, x=side*.475)
        for i in range(5):
            p(.9, 1, .035, base=i*.965/4)
    elif kind == "tv":
        p(1, .4, .87, DARK, base=.13)
        p(.95, .05, .79, "#162435", y=-.225, base=.17)
        p(.09, .35, .13, DARK)
        p(.5, 1, .04, DARK)
    elif kind in ("bath", "sink"):
        base = .69 if kind == "sink" else .22
        p(1, 1, base)
        for side in sides:
            p(.09, 1, 1-base, WHITE, side*.455, base=base)
            p(.82, .1, 1-base, WHITE, y=side*.45, base=base)
        p(.05, .06, .13, DARK, y=.45, base=1)
        p(.05, .2, .04, DARK, y=.37, base=1.13)
    elif kind == "toilet":
        p(.9, .28, 1, y=.36)
        p(.59, .55, .35, y=-.07, shape="disc")
        p(1, .72, .37, y=-.14, base=.21, shape="ball")
        p(.94, .69, .06, WHITE, y=-.14, base=.54, shape="disc")
    elif kind == "shower":
        p(1, 1, .035, WHITE)
        p(.018, 1, .965, GLASS, x=.49, base=.035)
        p(.65, .018, .965, GLASS, .16, -.49, .035)
        p(.025, .025, 1, DARK, .485, -.485)
        p(.03, .03, .75, DARK, y=.42, base=.2)
        p(.2, .2, .025, DARK, y=.33, base=.93, shape="disc")
    elif kind == "plant":
        p(.62, .62, .39, shape="disc")
        p(1, 1, .66, "#538457", base=.34, shape="ball")
    elif kind == "rug":
        p(1, 1, min(.015/h, 1))
    elif kind == "door":
        # Hinge at the west end of the closed leaf.
        turn = -pi/4
        add(w, min(d, .045), h, color, (cos(turn)-1)*w/2, sin(turn)*w/2, turn=turn)
    else:
        print("Unknown furniture, using box:", kind)
        p(1, 1, 1)


def build(scene, key, unit):
    scene.name = key
    scene.unit_settings.system = "METRIC"
    collection = bpy.data.collections.new(key)
    scene.collection.children.link(collection)
    for floor in unit["floors"]:
        w, d = floor["w"], floor["d"]
        mat = floor["mat"]
        add = frame(collection, floor.get("label") or mat, floor["x"]+w/2, floor["z"]+d/2)
        if mat == "rug":
            add(w, d, .012, FLOORS[mat])
        else:
            add(w, d, .08, FLOORS[mat], bottom=-.08)
    for row in unit["walls"]:
        wall(collection, row, unit["ceiling"])
    for row in unit["furniture"]:
        furniture(collection, row)

    world = bpy.data.worlds.new(key)
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes.get("Background").inputs["Color"].default_value = (.78, .83, .9, 1)
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = .8
    sun = bpy.data.lights.new(key+" Sun", "SUN")
    sun.energy = 2.3
    sun.angle = radians(12)
    light = bpy.data.objects.new(sun.name, sun)
    collection.objects.link(light)
    light.rotation_euler = (radians(25), radians(-30), 0)
    camera = bpy.data.cameras.new(key+" Plan")
    camera.type = "ORTHO"
    w, d = unit["width"], unit["depth"]
    camera.ortho_scale = max(w, d)*1.12
    scene.render.resolution_x = scene.render.resolution_y = 1600
    scene.camera = bpy.data.objects.new(camera.name, camera)
    collection.objects.link(scene.camera)
    scene.camera.location = (w/2, -d/2, unit["ceiling"]+10)
    print(f"{key}: {len(collection.objects)} objects")


def main():
    units = read_units()
    OUT.mkdir(exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    window = bpy.context.window
    first = window.scene
    for key, unit in units.items():
        scene = first if key == "A3" else bpy.data.scenes.new(key)
        window.scene = scene
        build(scene, key, unit)
        result = bpy.ops.export_scene.gltf(
            filepath=str(OUT / f"{key}.glb"), export_format="GLB",
            use_active_scene=True, export_cameras=True, export_lights=True)
        if "FINISHED" not in result:
            raise RuntimeError(f"{key} export failed")
    window.scene = first
    if "FINISHED" not in bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "manting.blend")):
        raise RuntimeError("Blend save failed")


if __name__ == "__main__":
    main()
